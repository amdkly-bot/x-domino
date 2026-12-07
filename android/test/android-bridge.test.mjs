import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import vm from 'node:vm';

test('Android host processes a two-player room through the bundled engine and SQL bridge', async t => {
  const db = new DatabaseSync(':memory:');
  const schema = JSON.parse(await readFile(new URL('../out/assets/schema.json', import.meta.url)));
  for (const sql of schema) db.exec(sql);
  t.after(() => db.close());

  globalThis.location = new URL('https://appassets.androidplatform.net/');
  globalThis.window = {};
  const replies = new Map();
  let ready = false;
  globalThis.AndroidDatabase = {
    ready() { ready = true; },
    reply(id, content) { replies.set(id, JSON.parse(content)); },
    execute(raw, batch) {
      if (batch) db.exec('BEGIN');
      try {
        const results = JSON.parse(raw).map(({sql, args, kind}) => {
          const stmt = db.prepare(sql);
          return kind === 'run' ? { meta: { changes: stmt.run(...args).changes } } : { results: stmt.all(...args) };
        });
        if (batch) db.exec('COMMIT');
        return JSON.stringify({ results });
      } catch (error) {
        if (batch) db.exec('ROLLBACK');
        return JSON.stringify({ error: error.message });
      }
    }
  };
  t.after(() => {
    delete globalThis.location;
    delete globalThis.window;
    delete globalThis.AndroidDatabase;
  });
  await import('../out/assets/android-host.js');
  assert.ok(ready);

  async function room(key, code, action, fields = {}, status = 200) {
    const id = randomUUID();
    await window.dispatchDomino(id, JSON.stringify({
      method: action ? 'POST' : 'GET',
      path: '/api/rooms' + (code ? '/' + code : ''),
      headers: { 'X-Player-Key': key, 'Content-Type': 'application/json' },
      body: action ? JSON.stringify({ ...fields, action }) : null
    }));
    const response = replies.get(id);
    assert.equal(response.status, status, response.body);
    return JSON.parse(response.body);
  }
  const host = randomUUID();
  const guest = randomUUID();
  const { roomCode } = await room(host, '', 'create', { targetLimit: 101, turnSeconds: 20 }, 201);
  assert.equal((await room(guest, roomCode, 'join')).mySeat, 1);
  await room(host, roomCode, 'lobbyReady', { ready: true });
  await room(guest, roomCode, 'lobbyReady', { ready: true });
  const opening = await room(host, roomCode, 'start', { gameRevision: 0 });
  assert.equal(opening.status, 'PLAYING');
  assert.equal(opening.turnSeconds, 20);
  assert.equal(opening.rankedPlayer, false);
  assert.equal(opening.seats.filter(seat => seat.isBot).length, 2);
  for (const [key, seat] of [[host, 0], [guest, 1]]) {
    const { engineState } = await room(key, roomCode);
    assert.equal(engineState.hands[seat].length, 7);
    assert.ok(engineState.hands[seat].every(Boolean));
    assert.ok(engineState.hands.every((hand, index) => index === seat || hand.every(tile => tile === null)));
  }
  const { roomCode: classic } = await room(host, '', 'create', { variant:'classic' }, 201);
  await room(guest, classic, 'join');
  for (const key of [host, guest]) await room(key, classic, 'lobbyReady', {ready:true});
  const poll = await room(host, classic, 'start', {gameRevision:0});
  assert.equal(poll.classicVote.total, 2);
  assert.equal(poll.engineState, null);
  await room(host, classic, 'classicVote', {voteId:poll.classicVote.id, choice:'pairs'});
  const started = await room(guest, classic, 'classicVote', {voteId:poll.classicVote.id, choice:'individual'});
  assert.equal(started.engineState.classicScoring, 'pairs');
});

test('Android client sends room requests through the native transport and handles an unchanged room', async () => {
  const source = await readFile(new URL('../web/android-client.js', import.meta.url), 'utf8');
  const request = [];
  const bridge = {
    request(id, envelope) {
      request.push(JSON.parse(envelope));
      context.window.receiveDomino(id, 204, '');
    }
  };
  const context = {
    document: { documentElement: { dataset: {} } },
    addEventListener() {},
    window: { AndroidGame: bridge, fetch: () => { throw new Error('An offline request tried to use the internet'); } },
    AndroidGame: bridge, Request, Response, URL, URLSearchParams,
    location: new URL('https://appassets.androidplatform.net/?mode=join')
  };
  vm.runInNewContext(source, context);
  assert.deepEqual(await (await context.window.fetch('/api/account')).json(), { account: null });
  const response = await context.window.fetch('/api/rooms/TABLE234?since=1', { headers: { 'X-Player-Key': 'local-test' } });
  assert.equal(response.status, 204);
  assert.deepEqual(request, [{
    method: 'GET',
    path: '/api/rooms/TABLE234?since=1',
    headers: { 'X-Player-Key': 'local-test' },
    body: null
  }]);
});
