import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import worker from '../dist/server/index.js';
import { localDatabase } from '../scripts/local-database.mjs';

const origin = 'https://domino.test';
const rooms = '/api/rooms';
const startTime = Date.UTC(2026, 10, 30, 12);

function fixture(t) {
  t.mock.timers.enable({ apis: ['Date'], now: startTime });
  const { sqlite, env } = localDatabase();
  t.after(() => sqlite.close());
  function client() {
    const key = randomUUID();
    return async (path, action, fields = {}, headers = {}) => {
      const response = await worker.fetch(new Request(origin + path, {
        method: action ? 'POST' : 'GET',
        headers: { 'X-Player-Key': key, 'Content-Type': 'application/json', ...headers },
        body: action ? JSON.stringify({ action, ...fields }) : undefined
      }), env);
      const text = await response.text();
      return { status: response.status, data: text ? JSON.parse(text) : null, size: Buffer.byteLength(text), timing: response.headers.get('Server-Timing') };
    };
  }
  return { sqlite, env, client };
}

async function playingRoom(client) {
  const players = Array.from({ length: 4 }, client);
  const { status, data } = await players[0](rooms, 'create', { spectators: true });
  assert.equal(status, 201);
  const path = rooms + '/' + data.roomCode;
  for (const guest of players.slice(1)) assert.equal((await guest(path, 'join')).status, 200);
  for (const seated of players) assert.equal((await seated(path, 'lobbyReady', { ready: true })).status, 200);
  const { status: started, data: state } = await players[0](path, 'start', { gameRevision: 0 });
  assert.equal(started, 200);
  const shooter = players[state.engineState.currentTurn];
  const shot = (await shooter(path)).data;
  const dash = shot.engineState.hands[shot.mySeat].find(tile => tile.a === 6 && tile.b === 6);
  assert.ok(dash);
  return {
    path, players, shooter, shot, dash, watchKey: state.spectatorKey,
    other: players[(shot.mySeat + 1) % 4],
    move: {
      roomId: data.roomCode, roundNumber: shot.engineState.roundNumber,
      turnVersion: shot.turnVersion, moveId: randomUUID(), tileId: dash.id, arm: 'center'
    }
  };
}

function since(path, state) {
  return path + `?since=${state.revision}&turnVersion=${state.turnVersion}`;
}

test('two concurrent copies of the same move commit once, and other turns and arms are rejected', async t => {
  const { client, sqlite } = fixture(t);
  const { path, other, shooter, shot, move } = await playingRoom(client);
  assert.equal((await shooter(path, 'play', { ...move, roomId: 'AAAAAAAA' })).data.code, 'MOVE_ENVELOPE');
  assert.equal((await other(path, 'play', move)).data.code, 'OUT_OF_TURN');
  assert.equal((await shooter(path, 'play', { ...move, turnVersion: move.turnVersion - 1 })).data.code, 'STALE_TURN');
  assert.equal((await shooter(path, 'play', { ...move, arm: 'top' })).status, 409);
  assert.equal((await shooter(path, 'play', { ...move, tileId: 'not-a-tile' })).status, 409);

  const double = await Promise.all([shooter(path, 'play', move), shooter(path, 'play', move)]);
  assert.deepEqual(double.map(result => result.status).sort(), [200, 409]);
  assert.equal(double.find(result => result.status === 409).data.code, 'DUPLICATE_MOVE');
  const settled = (await shooter(path)).data;
  assert.equal(settled.turnVersion, shot.turnVersion + 1);
  assert.equal(settled.engineState.board.center.tile.id, move.tileId);
  assert.equal(settled.engineState.hands[shot.mySeat].length, shot.engineState.hands[shot.mySeat].length - 1);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM room_moves').get().count, 1);
});

test('signed-in moves load identity and room together and avoid sending the room again for the receipt', async t => {
  const { client, sqlite, env } = fixture(t);
  const sessions = sqlite.prepare('INSERT INTO account_sessions VALUES (?, ?, ?)');
  const accounts = sqlite.prepare('INSERT INTO accounts(id, username, password_salt, password_hash, nickname, avatar) VALUES (?, ?, ?, ?, ?, ?)');
  let playerIndex = 0;
  const accountClient = () => {
    const name = 'read_path_' + playerIndex++;
    const token = randomBytes(32).toString('hex');
    accounts.run(name, name, '', '', name, 'moallem');
    sessions.run(createHash('sha256').update(token).digest('hex'), name, startTime + 60_000);
    const send = client();
    return (path, action, fields, headers) =>
      send(path, action, fields, { Cookie: '__Host-domino_session=' + token, ...headers });
  };
  const { path, shooter, shot, move, other } = await playingRoom(accountClient);
  const dbCalls = [];
  const prepare = env.DB.prepare.bind(env.DB);
  const batch = env.DB.batch.bind(env.DB);
  env.DB.prepare = sql => ({
    bind(...args) {
      const bound = prepare(sql).bind(...args);
      return {
        ...bound, sql, args,
        first() { dbCalls.push('read'); return bound.first(); },
        run() { dbCalls.push('write'); return bound.run(); },
        execute() { return bound.execute(); }
      };
    }
  });
  env.DB.batch = statements => {
    dbCalls.push(statements);
    return batch(statements);
  };

  const accepted = await shooter(path, 'play', move);
  assert.equal(accepted.status, 200);
  assert.equal(accepted.data.turnVersion, shot.turnVersion + 1);
  assert.equal(dbCalls.length, 2);
  assert.equal(dbCalls[0], 'read');
  const receipt = dbCalls[1].find(statement => statement.sql.includes('INSERT OR IGNORE INTO room_moves'));
  assert.ok(receipt.args.includes(move.moveId));
  assert.ok(receipt.args.every(arg => typeof arg !== 'string' || !arg.startsWith('{')),
    'the receipt must not resend the full room payload');

  dbCalls.length = 0;
  const repeated = await shooter(path, 'play', move);
  assert.equal(repeated.data.code, 'DUPLICATE_MOVE');
  assert.deepEqual(dbCalls, ['read']);
  const state = (await other(path)).data;
  assert.equal(state.engineState.board.center.tile.id, move.tileId);
  assert.equal(state.turnVersion, accepted.data.turnVersion);
  assert.equal(Object.hasOwn(state, 'committedMoveId'), false);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM room_moves').get().count, 1);
});

test('competing move IDs cannot record a receipt for the losing write', async t => {
  const { client, sqlite } = fixture(t);
  const { path, shooter, shot, move } = await playingRoom(client);
  const requests = [move, { ...move, moveId: randomUUID() }];
  const results = await Promise.all(requests.map(body => shooter(path, 'play', body)));
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
  const winner = requests[results.findIndex(result => result.status === 200)];
  const receipts = sqlite.prepare('SELECT move_id FROM room_moves').all();
  assert.deepEqual(receipts.map(row => row.move_id), [winner.moveId]);
  const { data } = await shooter(path);
  assert.equal(data.turnVersion, shot.turnVersion + 1);
  assert.equal(data.engineState.board.center.tile.id, move.tileId);
});

test('move timing is opt-in and separates room reads from committed writes', async t => {
  const { client, env } = fixture(t);
  const { path, shooter, shot, move } = await playingRoom(client);
  const headers = { 'X-Domino-Timing': '1' };

  const read = env.DB.prepare.bind(env.DB);
  env.DB.prepare = sql => {
    const statement = read(sql);
    if (!sql.startsWith('SELECT revision, expires_at, payload')) return statement;
    return { bind: (...args) => {
      const bound = statement.bind(...args);
      return { ...bound, first: async () => {
        await new Promise(resolve => setTimeout(resolve, 20));
        return bound.first();
      }};
    }};
  };
  const batch = env.DB.batch.bind(env.DB);
  env.DB.batch = async statements => {
    await new Promise(resolve => setTimeout(resolve, 35));
    return batch(statements);
  };

  assert.equal((await shooter(path, null, {}, headers)).timing, null);
  const accepted = await shooter(since(path, shot), 'play', move, headers);
  assert.equal(accepted.status, 200);
  const phases = Object.fromEntries(accepted.timing.split(', ').map(entry => {
    const [name, duration] = entry.split(';dur=');
    return [name, Number(duration)];
  }));
  assert.deepEqual(Object.keys(phases), ['room_setup', 'room_read', 'rules', 'room_commit', 'room_response', 'room_total']);
  assert.ok(Object.values(phases).every(value => Number.isFinite(value) && value >= 0));
  assert.ok(phases.room_read >= 15, JSON.stringify(phases));
  assert.ok(phases.room_commit >= 30, JSON.stringify(phases));
  assert.ok(phases.room_total >= 50, JSON.stringify(phases));
  const repeated = await shooter(path, 'play', move, headers);
  assert.equal(repeated.data.code, 'DUPLICATE_MOVE');
  assert.equal(repeated.timing, null);

  const ordinary = await playingRoom(client);
  assert.equal((await ordinary.shooter(ordinary.path, 'play', ordinary.move)).timing, null);
});

test('turn deadline runs the bot and a reconnect keeps the same identity, score and post-move hand', async t => {
  const { client } = fixture(t);
  const { path, players, shooter, shot, other, move } = await playingRoom(client);
  for (let tick = 0; tick < 3; tick++) {
    t.mock.timers.tick(5000);
    for (const seated of players) assert.equal((await seated(path)).data.turnVersion, shot.turnVersion);
  }
  t.mock.timers.tick(5000);
  const late = await shooter(path, 'play', move);
  assert.equal(late.status, 409);
  assert.equal(late.data.code, 'STALE_TURN');
  const onTable = (await other(path)).data;
  assert.equal(onTable.seats[shot.mySeat].botControlled, true);
  assert.equal(onTable.turnVersion, shot.turnVersion + 1);
  assert.equal(onTable.engineState.board.center.tile.id, move.tileId);
  const privateState = (await shooter(path)).data;
  assert.equal((await client()(path + '?resume=1')).status, 403);
  const restored = (await shooter(path + '?resume=1')).data;
  assert.equal(restored.mySeat, shot.mySeat);
  assert.equal(restored.seats[shot.mySeat].uid, shot.seats[shot.mySeat].uid);
  assert.equal(restored.seats[shot.mySeat].botControlled, false);
  assert.deepEqual(restored.engineState.hands, privateState.engineState.hands);
  assert.deepEqual(restored.engineState.scores, privateState.engineState.scores);
});

test('bot only takes over after the full configured turn timer expires, never on missed heartbeats', async t => {
  const { client } = fixture(t);
  const { path, shooter, shot, other, players } = await playingRoom(client);
  // Silent for 15s on a 20s turn: bot must NOT take over.
  t.mock.timers.tick(15000);
  for (const seated of players.filter(player => player !== shooter)) {
    const seen = (await seated(path)).data;
    assert.equal(seen.seats[shot.mySeat].botControlled, false);
    assert.equal(seen.turnVersion, shot.turnVersion);
  }
  // Still inside the 20s turn at 19s: still the player's turn.
  t.mock.timers.tick(4000);
  const justBefore = (await other(path)).data;
  assert.equal(justBefore.seats[shot.mySeat].botControlled, false);
  assert.equal(justBefore.turnVersion, shot.turnVersion);
  // Full 20s elapsed: now the bot plays and marks the seat away until the player resumes.
  t.mock.timers.tick(1000);
  const current = (await other(path)).data;
  assert.equal(current.seats[shot.mySeat].botControlled, true);
  assert.equal(current.engineState.board.center.tile.a, 6);
  assert.equal(current.turnVersion, shot.turnVersion + 1);
  const back = (await shooter(path + '?resume=1')).data;
  assert.equal(back.mySeat, shot.mySeat);
  assert.equal(back.seats[shot.mySeat].botControlled, false);
});

test('custom 25s turn timer gives the full 25s before bot takeover', async t => {
  const { client } = fixture(t);
  const host = client();
  const created = await host('/api/rooms', 'create', { targetLimit: 101, turnSeconds: 25 });
  const path = '/api/rooms/' + created.data.roomCode;
  const members = [host, client(), client(), client()];
  for (const guest of members.slice(1)) await guest(path, 'join');
  for (const seated of members) await seated(path, 'lobbyReady', { ready: true });
  const started = (await host(path, 'start', { gameRevision: 0 })).data;
  const shooter = members[started.engineState.currentTurn];
  const other = members.find(member => member !== shooter);
  const turn = started.engineState.currentTurn;
  t.mock.timers.tick(24000);
  assert.equal((await other(path)).data.seats[turn].botControlled, false);
  assert.equal((await other(path)).data.turnVersion, started.turnVersion);
  t.mock.timers.tick(1000);
  assert.equal((await other(path)).data.seats[turn].botControlled, true);
  assert.equal((await other(path)).data.turnVersion, started.turnVersion + 1);
});

test('an active player polling under WebSocket cadence stays online past 15 seconds', async t => {
  const { client } = fixture(t);
  const { path, shooter, shot, other } = await playingRoom(client);
  // Simulate WS-mode polling (~3.5s) across the 15s disconnect threshold.
  for (let i = 0; i < 5; i++) {
    t.mock.timers.tick(3500);
    const mine = (await shooter(path)).data;
    assert.equal(mine.seats[shot.mySeat].botControlled, false);
    assert.equal(mine.turnVersion, shot.turnVersion);
  }
  const seen = (await other(path)).data;
  assert.equal(seen.seats[shot.mySeat].botControlled, false);
  assert.equal(seen.turnVersion, shot.turnVersion);
});

test('a player polling right after a 15s lag spike refreshes presence instead of marking themselves away', async t => {
  const { client } = fixture(t);
  const { path, shooter, shot, other } = await playingRoom(client);
  t.mock.timers.tick(15500);
  const mine = (await shooter(path)).data;
  assert.equal(Boolean(mine.seats[shot.mySeat].away), false);
  assert.equal(mine.seats[shot.mySeat].botControlled, false);
  assert.equal(mine.turnVersion, shot.turnVersion);
  const seen = (await other(path)).data;
  assert.equal(seen.seats[shot.mySeat].botControlled, false);
});

test('finished and idle rooms expire at the configured thresholds and clean up receipts and presence', async t => {
  const { client, sqlite, env } = fixture(t);
  const lobby = await client()(rooms, 'create');
  const { path, shot, shooter, other, move, dash } = await playingRoom(client);
  const roomId = shot.roomCode;
  const row = sqlite.prepare('SELECT payload FROM rooms WHERE code = ?').get(roomId);
  const seeded = JSON.parse(row.payload);
  // Exercise expiry after a definite finish, independent of the shuffled hands and target.
  const trailingSeat = (shot.mySeat + 1) % 4;
  seeded.engine.scores = [0, 0, 0, 0];
  seeded.engine.scores[trailingSeat] = seeded.engine.targetLimit - 1;
  seeded.engine.hands[shot.mySeat] = [dash];
  sqlite.prepare('UPDATE rooms SET payload = ? WHERE code = ?').run(JSON.stringify(seeded), roomId);
  const finished = await shooter(path, 'play', move);
  assert.equal(finished.status, 200);
  assert.equal(finished.data.engineState.matchOver, true);
  const expiry = id => sqlite.prepare('SELECT expires_at FROM rooms WHERE code = ?').get(id)?.expires_at;
  assert.equal(expiry(roomId), startTime + 10 * 60000);
  assert.equal(expiry(lobby.data.roomCode), startTime + 15 * 60000);
  sqlite.prepare(`
    INSERT INTO rooms VALUES ('OLDLOBBY', 1, ?, json_object('status', 'LOBBY'))
  `).run(startTime + 24 * 60 * 60000);
  t.mock.timers.tick(10 * 60000 - 1);
  assert.equal((await other(path)).status, 200);
  assert.equal(expiry(roomId), startTime + 10 * 60000);
  const account = randomUUID();
  sqlite.prepare('INSERT INTO accounts(id, username, nickname, avatar, password_salt, password_hash) VALUES (?, ?, ?, ?, ?, ?)')
    .run(account, 'presence-fixture', 'Presence', 'moallem', '', '');
  sqlite.prepare('INSERT INTO club_presence(account_id, seen_at, room_code, playing) VALUES (?, ?, ?, 1)').run(account, Date.now(), roomId);
  t.mock.timers.tick(1);
  await worker.scheduled({}, env);
  assert.equal(expiry(roomId), undefined);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM room_moves').get().count, 0);
  assert.deepEqual({ ...sqlite.prepare('SELECT room_code, playing FROM club_presence WHERE account_id = ?').get(account) },
    { room_code: null, playing: 0 });
  assert.equal((await other(path)).status, 404);
  t.mock.timers.tick(5 * 60000);
  await worker.scheduled({}, env);
  assert.equal(expiry(lobby.data.roomCode), undefined);
  assert.equal(expiry('OLDLOBBY'), undefined);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM club_presence').get().count, 0);
});

async function scriptAsset(env) {
  const page = await worker.fetch(new Request(origin + '/'), env);
  const html = await page.text();
  const match = html.match(/<script type="module" src="([^"]+)"><\/script>/);
  assert.ok(match);
  const asset = await worker.fetch(new Request(origin + match[1]), env);
  return { html, page, script: await asset.text(), asset };
}

test('small move deltas reconstruct the board and carry only recipient-authorized hands', async t => {
  // Use a deal with a playable next seat so this test isolates the opening move delta.
  let seed = 345678;
  t.mock.method(Math, 'random', () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296));
  const { client, env } = fixture(t);
  const { path, shooter, other, shot, move, watchKey } = await playingRoom(client);
  const spectate = client();
  const headers = { 'X-Spectator-Key': watchKey };
  const viewerBefore = (await spectate(path, null, {}, headers)).data;
  const otherBefore = (await other(path)).data;
  const sent = await shooter(since(path, shot), 'play', move);
  const peer = await other(since(path, otherBefore));
  const viewer = await spectate(since(path, viewerBefore), null, {}, headers);
  const { script } = await scriptAsset(env);
  const code = script.slice(script.indexOf('function mergeRoomDelta('), script.indexOf('function applyRoom('));
  const merge = vm.runInNewContext(code + '\nmergeRoomDelta', { structuredClone });
  for (const [before, message] of [[shot, sent], [otherBefore, peer], [viewerBefore, viewer]]) {
    assert.equal(message.status, 200);
    assert.ok(message.size < 2048, `delta length: ${message.size}`);
    assert.equal(message.data.baseRevision, before.revision);
    assert.equal(message.data.turnVersion, shot.turnVersion + 1);
    assert.equal(message.data.arm, 'center');
    assert.equal(message.data.tile.id, move.tileId);
    assert.equal(Object.hasOwn(message.data, 'engineState'), false);
    assert.equal(merge(before, message.data).engineState.board.center.tile.id, move.tileId);
  }
  assert.deepEqual(merge(otherBefore, peer.data).engineState.hands[shot.mySeat], Array(6).fill(null));
  assert.deepEqual(merge(viewerBefore, viewer.data).engineState.hands, [[], [], [], []]);
  const ahead = await other(path + '?since=' + peer.data.revision + '&turnVersion=0');
  assert.ok(ahead.data.engineState);
  assert.equal((await other(since(path, ahead.data))).status, 204);
});

test('entry point revalidates and versioned assets are immutable and stay out of the initial HTML', async t => {
  const { env } = fixture(t);
  const { html, page, script, asset } = await scriptAsset(env);
  assert.equal(page.headers.get('Cache-Control'), 'no-cache');
  assert.doesNotMatch(html, /data:video\/mp4/);
  assert.equal(asset.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');
  const repeat = await worker.fetch(new Request(origin + '/index.html', {
    headers: { 'If-None-Match': page.headers.get('ETag') }
  }), env);
  assert.equal(repeat.status, 304);
  for (const path of [
    html.match(/href="(\/assets\/game\.[a-f\d]+\.css)"/)[1],
    html.match(/href="(\/assets\/app-icon-192\.[a-f\d]+\.png)"/)[1]
  ]) {
    const response = await worker.fetch(new Request(origin + path), env);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');
  }
  const video = script.match(/\/assets\/gift\.[a-f\d]+\.mp4/)[0];
  const partial = await worker.fetch(new Request(origin + video, { headers: { Range: 'bytes=0-31' } }), env);
  assert.equal(partial.status, 206);
  assert.equal((await partial.arrayBuffer()).byteLength, 32);
});


test('room sync sends one current snapshot when a partial delta would require another network trip', async () => {
  const room = {roomCode:'TESTROOM',gameRevision:3,syncFrames:[
    {revision:2,baseTurnVersion:1,turnVersion:2,views:{peer:[[['gameRevision'],2]]}},
    {revision:3,baseTurnVersion:2,turnVersion:3,views:{peer:[[['chat'], 'x'.repeat(2200)]]}}
  ]};
  const context = vm.createContext({Response,TextEncoder,
    publicRoom:(_,uid,revision)=>({uid,revision,engineState:{currentTurn:1}}),
    json:Response.json.bind(Response)});
  vm.runInContext(readFileSync(new URL('../worker/room-sync.mjs',import.meta.url),'utf8'),context);
  const reply = since => context.syncRoomResponse(room,'peer',3,new URLSearchParams(since),Date.now());
  const current = await reply('since=1&turnVersion=1').json();
  assert.equal(current.revision,3);
  assert.equal(current.uid,'peer');

  room.syncFrames[1].views.peer = [[['gameRevision'],3]];
  const delta = await reply('since=1&turnVersion=1').json();
  assert.equal(delta.revision,3);
  assert.equal(delta.baseRevision,1);
  assert.equal(delta.more,false);
  assert.equal(delta.changes.length,2);
});

test('RoomHub Durable Object exports cleanly, broadcasts sync events, and falls back when absent', async t => {
  const { RoomHub } = await import('../dist/server/index.js');
  assert.equal(typeof RoomHub, 'function');

  // Verify RoomHub broadcast sends sync payload to all active hibernatable sockets and replies pong to ping.
  const sent = [];
  const hub = new RoomHub({
    getWebSockets: () => [{ send: msg => sent.push(msg), close() {} }]
  }, {});
  const broadcastRes = await hub.fetch(new Request('https://room-hub/broadcast', {
    method: 'POST',
    body: JSON.stringify({ type: 'sync', channel: 'domino', revision: 4 })
  }));
  assert.equal(broadcastRes.status, 204);
  assert.deepEqual(JSON.parse(sent[0]), { type: 'sync', channel: 'domino', revision: 4 });
  const pongSent = [];
  hub.webSocketMessage({ send: msg => pongSent.push(msg) }, 'ping');
  assert.deepEqual(pongSent, ['pong']);

  // Without ROOM_HUB binding (e.g. offline/Android hotspot), WS endpoints return 501 gracefully.
  const { env, sqlite } = localDatabase();
  t.after(() => sqlite.close());
  assert.equal((await worker.fetch(new Request('https://play.x-domino.com/api/rooms/ABCD2345/ws'), env)).status, 501);
  assert.equal((await worker.fetch(new Request('https://play.x-domino.com/api/boards/ABCD2345/ws'), env)).status, 501);

  // With ROOM_HUB binding, non-upgrade requests return 426 and room mutations notify the deterministic DO name.
  const broadcasts = [];
  const waited = [];
  const hubEnv = {
    ...env,
    ROOM_HUB: {
      idFromName: name => name,
      get: name => ({
        fetch: async req => {
          broadcasts.push({ name, url: req.url, body: req.method === 'POST' ? await req.json() : null });
          return new Response(null, { status: 204 });
        }
      })
    }
  };
  const ctx = { waitUntil: p => waited.push(p) };
  assert.equal((await worker.fetch(new Request('https://play.x-domino.com/api/rooms/ABCD2345/ws'), hubEnv, ctx)).status, 426);

  const key0 = randomUUID();
  const key1 = randomUUID();
  const boardRes = await (await worker.fetch(new Request('https://play.x-domino.com/api/boards', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Player-Key': key0 },
    body: JSON.stringify({ action: 'create', kind: 'chess' })
  }), hubEnv, ctx)).json();
  await worker.fetch(new Request('https://play.x-domino.com/api/boards/' + boardRes.code, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Player-Key': key1 },
    body: JSON.stringify({ action: 'join' })
  }), hubEnv, ctx);
  await Promise.all(waited);
  assert.ok(broadcasts.some(b => b.name === 'board:' + boardRes.code && b.body?.type === 'sync' && b.body?.revision === 2));

  // Verify CSP allows wss: for WebSocket connections on iOS Safari and older Android WebViews.
  const page = await worker.fetch(new Request('https://play.x-domino.com/'), hubEnv, ctx);
  assert.match(page.headers.get('Content-Security-Policy'), /connect-src 'self' wss:/);
});
