import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import vm from 'node:vm';

test('the Android shell loads one copy of each game asset without embedded media or APKs', async () => {
  const assets = new URL('../out/assets/', import.meta.url);
  const html = await readFile(new URL('game.html', assets), 'utf8');
  const engine = await readFile(new URL('engine.js', assets), 'utf8');
  assert.doesNotMatch(html, /data:video\/mp4;base64,|X-Domino-[\d.]+\.apk/);
  assert.doesNotMatch(engine, /data:video\/mp4;base64,|<!DOCTYPE html>/i);
  const script = html.match(/src="\/(assets\/game\.[a-f\d]+\.js)"/)[1];
  const style = html.match(/href="\/(assets\/game\.[a-f\d]+\.css)"/)[1];
  const module = await readFile(new URL(script, assets), 'utf8');
  const css = await readFile(new URL(style, assets), 'utf8');
  assert.match(html, /id="game-hall"/);
  const covers = css.match(/url\("\/(assets\/games\.[a-f\d]+\.jpg)"\)/)[1];
  assert.ok((await readFile(new URL(covers, assets))).length > 0);
  assert.match(css, /#timer-pill/);
  const videos = [...new Set([...module.matchAll(/\/(assets\/[\w.-]+\.mp4)/g)].map(match => match[1]))];
  assert.ok(videos.length >= 3);
  for (const path of videos) {
    const file = await readFile(new URL(path, assets));
    assert.equal(file.toString('ascii', 4, 8), 'ftyp');
  }
});

test('the Android games entrance runs locally and routes only online boards or dominoes to the shell', async () => {
  const source = await readFile(new URL('../web/android-client.js', import.meta.url),'utf8');
  const document = {documentElement:{dataset:{}}};
  const location = new URL('https://appassets.androidplatform.net/?mode=hall');
  const window = {};
  vm.runInNewContext(source,{document,location,window,URL,URLSearchParams,Response});
  assert.equal(document.documentElement.dataset.androidMode,'hall');
  const main = await readFile(new URL('../src/com/hammadali/xdomino/MainActivity.java', import.meta.url),'utf8');
  assert.match(main,/onCreate\(Bundle state\)[^}]+showGames\(\)/);
  assert.match(main,/GameAssets\.ORIGIN \+ "\/\?mode=hall"/);
  assert.match(main,/checkForAppUpdate\(\)/);
  assert.match(main,/ONLINE \+ "api\/version"/);
  assert.match(main,/clearCacheOnVersionChange\(game\)/);
  const buildScript = await readFile(new URL('../build.ps1', import.meta.url), 'utf8');
  assert.match(buildScript, /fix-apk-slashes\.mjs/);
});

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
  const { roomCode: classicPairs } = await room(host, '', 'create', { variant:'classic', classicScoring:'pairs' }, 201);
  await room(guest, classicPairs, 'join');
  for (const key of [host, guest]) await room(key, classicPairs, 'lobbyReady', {ready:true});
  const startedPairs = await room(host, classicPairs, 'start', {gameRevision:0});
  assert.equal(startedPairs.engineState.classicScoring, 'pairs');
  assert.equal(startedPairs.engineState.numPlayers, 4);
  assert.equal(startedPairs.engineState.stockCount, 0);

  const { roomCode: classicIndiv } = await room(host, '', 'create', { variant:'classic', classicScoring:'individual' }, 201);
  await room(guest, classicIndiv, 'join');
  for (const key of [host, guest]) await room(key, classicIndiv, 'lobbyReady', {ready:true});
  const startedIndiv = await room(host, classicIndiv, 'start', {gameRevision:0});
  assert.equal(startedIndiv.engineState.classicScoring, 'individual');
  assert.equal(startedIndiv.engineState.numPlayers, 2);
  assert.equal(startedIndiv.engineState.stockCount, 14);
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
