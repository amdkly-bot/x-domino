import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import worker from '../dist/server/index.js';
import { localDatabase } from '../scripts/local-database.mjs';

function fixture(t) {
  const { sqlite, env } = localDatabase();
  t.after(() => sqlite.close());
  function player(username = '') {
    const headers = { 'X-Player-Key': randomUUID(), 'Content-Type': 'application/json' };
    let id = null;
    if (username) {
      id = randomUUID();
      const token = randomBytes(32).toString('hex');
      const hash = createHash('sha256').update(token).digest('hex');
      sqlite.prepare('INSERT INTO accounts(id, username, password_salt, password_hash, nickname, avatar) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, username, '', '', username, 'moallem');
      sqlite.prepare('INSERT INTO account_sessions VALUES (?, ?, ?)').run(hash, id, Date.now() + 300000);
      headers.Cookie = '__Host-domino_session=' + token;
    }
    return {
      id,
      async call(path, action, fields = {}, extraHeaders = {}) {
        const response = await worker.fetch(new Request('https://domino.test/api/' + path, {
          method: action ? 'POST' : 'GET', headers: { ...headers, ...extraHeaders },
          body: action ? JSON.stringify({ action, ...fields }) : undefined
        }), env);
        return { status: response.status, data: response.status === 204 ? null : await response.json() };
      }
    };
  }
  return { player, sqlite };
}

function linkFriends(sqlite, left, right) {
  const now = Date.now();
  sqlite.prepare('INSERT INTO friendships VALUES (?, ?, ?), (?, ?, ?)')
    .run(left.id, right.id, now, right.id, left.id, now);
}

async function startTable(host, settings) {
  const { data } = await host.call('rooms', 'create', settings);
  const path = 'rooms/' + data.roomCode;
  await host.call(path, 'lobbyReady', { ready: true });
  const { status } = await host.call(path, 'start', { gameRevision: 0 });
  assert.equal(status, 200);
  await host.call('friends?count=1&room=' + data.roomCode);
  return { code: data.roomCode, path, uid: 'u_' + host.id };
}

test('players send fixed reactions in a quick-chat room with a per-player cooldown', async t => {
  const { player } = fixture(t);
  const host = player('reaction-host');
  const guest = player('reaction-guest');
  const table = await startTable(host, { chatMode: 'quick', spectators: true });
  assert.equal((await guest.call(table.path, 'reaction', { kind: 'meme', key: 'swallow' })).status, 403);
  assert.equal((await guest.call(table.path, 'join')).status, 200);
  assert.equal((await host.call(table.path, 'reaction', { kind: 'meme', key: 'unknown' })).status, 400);
  assert.equal((await host.call(table.path, 'reaction', { kind: 'meme', key: 'swallow' })).status, 200);
  const sent = (await guest.call(table.path)).data.chat.at(-1);
  assert.equal(sent.text, 'ابلع');
  assert.equal(sent.reaction.kind, 'meme');
  assert.equal(sent.reaction.key, 'swallow');
  assert.match(sent.reaction.id, /^[a-f0-9]{16}$/);
  assert.equal((await host.call(table.path, 'reaction', { kind: 'clip', key: 'gift' })).status, 429);
  const other = await guest.call(table.path, 'reaction', { kind: 'clip', key: 'laugh' });
  assert.equal(other.status, 200);
  assert.equal(other.data.chat.at(-1).reaction.kind, 'clip');
  assert.equal(Object.hasOwn(other.data.seats[other.data.mySeat], 'lastReactionAt'), false);
});

test('identical chat messages have distinct IDs across room polls and history rollover', async t => {
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,11,11,12)});
  const { player } = fixture(t);
  const host = player('chat-host');
  const guest = player('chat-guest');
  const {data:room} = await host.call('rooms','create');
  const path = 'rooms/' + room.roomCode;
  assert.equal((await guest.call(path, 'join')).status, 200);
  for (let i = 0; i < 40; i++) {
    if (i > 0 && i % 6 === 0) t.mock.timers.tick(10000);
    assert.equal((await host.call(path, 'chat', { message: 'أهلاً' })).status, 200);
  }
  const before = (await guest.call(path)).data.chat;
  assert.equal(before.length, 40);
  assert.equal(new Set(before.map(message => message.id)).size, 40);
  assert.equal((await host.call(path, 'chat', { message: 'أهلاً' })).status, 200);
  const next = (await guest.call(path)).data.chat;
  assert.equal(next.length, 40);
  assert.deepEqual(next.slice(0, -1), before.slice(1));
  assert.notEqual(next.at(-1).id, before.at(-1).id);
  assert.equal(next.at(-1).senderUid, 'u_' + host.id);
});

test('only the balaa can schedule one seat swap, applied in the next match', async t => {
  const { player, sqlite } = fixture(t);
  const host = player('swap-host');
  const balaa = player('swap-balaa');
  const target = player('swap-target');
  const table = await startTable(host);
  assert.equal((await balaa.call(table.path, 'join')).data.mySeat, 1);
  assert.equal((await target.call(table.path, 'join')).data.mySeat, 2);
  const find = sqlite.prepare('SELECT payload FROM rooms WHERE code = ?');
  const room = JSON.parse(find.get(table.code).payload);
  room.engine.matchOver = true;
  room.engine.turnState = 'ROUND_OVER';
  room.engine.balaaSeat = 1;
  room.balaaUid = 'u_' + balaa.id;
  sqlite.prepare('UPDATE rooms SET payload = ? WHERE code = ?').run(JSON.stringify(room), table.code);
  const swap = { roundKey: room.roundKey, targetUid: 'u_' + target.id };
  assert.equal((await host.call(table.path, 'swapSeat', swap)).status, 409);
  assert.equal((await balaa.call(table.path, 'swapSeat', { ...swap, roundKey: 'different-round' })).status, 409);
  assert.equal((await balaa.call(table.path, 'swapSeat', { ...swap, targetUid: 'u_' + balaa.id })).status, 409);
  assert.deepEqual((await balaa.call(table.path)).data.swapTargets, ['u_' + host.id, 'u_' + target.id]);
  const queued = await balaa.call(table.path, 'swapSeat', swap);
  assert.equal(queued.status, 200);
  assert.equal(queued.data.swapTarget, swap.targetUid);
  assert.equal(queued.data.mySeat, 1);
  assert.equal((await balaa.call(table.path, 'swapSeat', { ...swap, targetUid: 'u_' + host.id })).status, 409);
  for (const member of [host, target, balaa]) {
    assert.equal((await member.call(table.path, 'next', { roundKey: room.roundKey })).status, 200);
  }
  const rematch = await balaa.call(table.path);
  assert.equal(rematch.data.mySeat, 2);
  assert.equal(rematch.data.swapTarget, null);
  assert.deepEqual(rematch.data.engineState.playerNames.slice(0, 3), ['swap-host', 'swap-target', 'swap-balaa']);
  assert.equal(rematch.data.engineState.matchOver, false);
});

test('quick join treats All independently for the score limit and turn timer', async t => {
  const { player } = fixture(t);
  const host = player('all-host');
  const { data: table } = await host.call('rooms', 'createPublic', { targetLimit: 151, turnSeconds: 25 });
  const cases = [
    { targetLimit: 'all', turnSeconds: 'all' },
    { targetLimit: 'all', turnSeconds: 25 },
    { targetLimit: 151, turnSeconds: 'all' }
  ];
  const alternate = await player().call('rooms', 'quickJoin', { targetLimit: 'all', turnSeconds: 15 });
  assert.deepEqual(alternate.data, { quickJoin: 'alternate', targetLimit: 151, turnSeconds: 25 });
  for (const filters of cases) {
    const joined = await player().call('rooms', 'quickJoin', filters);
    assert.equal(joined.status, 200);
    assert.equal(joined.data.roomCode, table.roomCode);
    assert.equal(joined.data.targetLimit, 151);
    assert.equal(joined.data.turnSeconds, 25);
  }
});

test('new private, public and solo rooms resolve All to fixed supported settings', async t => {
  const { player } = fixture(t);
  for (const action of ['create', 'createPublic', 'solo']) {
    const host = player('all-' + action.toLowerCase());
    const { status, data } = await host.call('rooms', action, { targetLimit: 'all', turnSeconds: 'all' });
    assert.equal(status, 201);
    assert.ok([101, 151].includes(data.targetLimit));
    assert.ok([15, 20, 25].includes(data.turnSeconds));
    const room = await host.call('rooms/' + data.roomCode);
    assert.equal(room.data.targetLimit, data.targetLimit);
    assert.equal(room.data.turnSeconds, data.turnSeconds);
  }
});

test('quick join keeps private rooms out and requires confirmation of alternate settings', async t => {
  const { player, sqlite } = fixture(t);
  const host = player('host-test');
  const friend = player('friend-test');
  const newcomer = player('newcomer');
  const privateRoom = await host.call('rooms', 'create');
  assert.equal(privateRoom.data.turnSeconds, 20);
  assert.equal((await friend.call('rooms', 'quickJoin')).data.quickJoin, 'empty');

  const open = await host.call('rooms', 'createPublic', { targetLimit: 151, turnSeconds: 25 });
  assert.equal(open.status, 201);
  const path = 'rooms/' + open.data.roomCode;
  const alternative = await friend.call('rooms', 'quickJoin', { targetLimit: 101, turnSeconds: 20 });
  assert.deepEqual(alternative.data, { quickJoin: 'alternate', targetLimit: 151, turnSeconds: 25 });
  assert.equal((await host.call(path)).data.seats.filter(seat => !seat.isBot).length, 1);
  const join = await friend.call('rooms', 'quickJoin', { targetLimit: 151, turnSeconds: 25 });
  assert.equal(join.data.mySeat, 1);
  for (const member of [host, friend]) assert.equal((await member.call(path, 'lobbyReady', { ready: true })).status, 200);
  const start = await host.call(path, 'start', { gameRevision: 0 });
  assert.equal(start.data.status, 'PLAYING');
  assert.equal(start.data.rankedPlayer, true);

  const snapshot = JSON.parse(sqlite.prepare('SELECT payload FROM rooms WHERE code = ?').get(open.data.roomCode).payload);
  snapshot.engine.scores[2] = 9;
  sqlite.prepare('UPDATE rooms SET payload = ? WHERE code = ?').run(JSON.stringify(snapshot), open.data.roomCode);
  const takeover = await newcomer.call('rooms', 'quickJoin', { targetLimit: 151, turnSeconds: 25 });
  assert.equal(takeover.data.mySeat, 2);
  assert.equal(takeover.data.rankedPlayer, false);
  assert.equal(takeover.data.engineState.scores[2], 9);
  assert.deepEqual(takeover.data.engineState.hands[2], snapshot.engine.hands[2]);
  assert.ok(takeover.data.engineState.hands[0].every(tile => tile === null));
});

test('private active rooms still honor approval, and game invitations are scoped to friends', async t => {
  const { player, sqlite } = fixture(t);
  const host = player('invite-host');
  const friend = player('invite-friend');
  const stranger = player('invite-stranger');
  linkFriends(sqlite, host, friend);
  const created = await host.call('rooms', 'create', { admission: 'approval' });
  const roomCode = created.data.roomCode;
  const path = 'rooms/' + roomCode;
  await host.call(path, 'lobbyReady', { ready: true });
  assert.equal((await host.call(path, 'start', { gameRevision: 0 })).data.rankedPlayer, false);
  assert.equal((await host.call('friends', 'invite', { uid: 'u_' + stranger.id, roomCode })).status, 403);
  assert.equal((await host.call('friends', 'invite', { uid: 'u_' + friend.id, roomCode })).status, 200);
  assert.equal((await friend.call('friends?count=1')).data.count, 1);
  assert.equal((await stranger.call('friends')).data.invites.length, 0);
  assert.deepEqual((await friend.call(path + '?invite=1')).data, { joined: false, pending: false });
  assert.equal((await host.call(path)).data.requests.length, 0);
  assert.equal((await friend.call(path, 'join')).status, 202);
  assert.deepEqual((await friend.call(path + '?invite=1')).data, { joined: false, pending: true });
  const pending = await host.call(path);
  assert.equal(pending.data.requests.length, 1);
  assert.equal((await host.call(path, 'admit', { requestId: pending.data.requests[0].id })).status, 200);
  const admitted = await friend.call(path + '?pending=1');
  assert.equal(admitted.data.mySeat, 1);
  assert.equal(admitted.data.rankedPlayer, false);
  assert.deepEqual((await friend.call(path + '?invite=1')).data, { joined: true, pending: false });
});

test('room links report a full or expired table without changing who is seated', async t => {
  const { player, sqlite } = fixture(t);
  const host = player();
  const visitor = player();
  const { data: room } = await host.call('rooms', 'create');
  const path = 'rooms/' + room.roomCode;
  assert.deepEqual((await visitor.call(path + '?invite=1')).data, { joined: false, pending: false });
  assert.equal((await host.call(path)).data.seats.filter(seat => !seat.isBot).length, 1);
  for (let other = 0; other < 3; other++) assert.equal((await player().call(path, 'join')).status, 200);
  assert.equal((await visitor.call(path + '?invite=1')).status, 409);
  assert.deepEqual((await host.call(path + '?invite=1')).data, { joined: true, pending: false });
  const readRoom = sqlite.prepare('SELECT payload FROM rooms WHERE code = ?');
  const legacy = JSON.parse(readRoom.get(room.roomCode).payload);
  legacy.numPlayers = 3;
  legacy.seats.pop();
  sqlite.prepare('UPDATE rooms SET payload = ? WHERE code = ?').run(JSON.stringify(legacy), room.roomCode);
  assert.deepEqual((await visitor.call(path + '?invite=1')).data, { joined: false, pending: false });
  assert.equal(JSON.parse(readRoom.get(room.roomCode).payload).numPlayers, 3);
  assert.equal((await visitor.call(path, 'join')).data.mySeat, 3);
  sqlite.prepare('UPDATE rooms SET expires_at = 0 WHERE code = ?').run(room.roomCode);
  assert.equal((await visitor.call(path + '?invite=1')).status, 404);
});

test('friends discover only an active table and take a bot seat under the existing admission settings', async t => {
  const { player, sqlite } = fixture(t);
  const host = player('follow-host');
  const friend = player('follow-friend');
  const otherFriend = player('follow-other-friend');
  const stranger = player('follow-stranger');
  for (const member of [friend, otherFriend]) linkFriends(sqlite, host, member);

  const open = await startTable(host);
  const active = (await friend.call('friends')).data.players.find(entry => entry.uid === open.uid);
  assert.equal(active.presence, 'playing');
  assert.deepEqual(active.activity, { canJoin: true, canWatch: false, approval: false });
  assert.equal(JSON.stringify(active).includes(open.code), false);
  const join = table => ({ uid: table.uid, kind: 'join' });
  assert.equal((await stranger.call('friends', 'follow', join(open))).status, 404);
  const joined = await friend.call('friends', 'follow', join(open));
  assert.equal(joined.data.roomCode, open.code);
  assert.equal(joined.data.mySeat, 1);
  assert.ok(joined.data.engineState.hands[1].every(Boolean));
  assert.ok(joined.data.engineState.hands[0].every(tile => tile === null));

  const privateTable = await startTable(host, { admission: 'approval' });
  const asked = await otherFriend.call('friends', 'follow', join(privateTable));
  assert.equal(asked.status, 202);
  assert.deepEqual(Object.keys(asked.data).sort(), ['pending', 'requestId']);
  const request = { ...join(privateTable), requestId: asked.data.requestId };
  assert.equal((await otherFriend.call('friends', 'followStatus', request)).status, 202);
  assert.deepEqual((await friend.call('friends', 'followStatus', request)).data, { closed: true });
  const waiting = (await host.call(privateTable.path)).data;
  assert.deepEqual(waiting.requests.map(entry => entry.kind), ['join']);
  assert.equal(waiting.seats.filter(seat => !seat.isBot).length, 1);
  assert.equal((await host.call(privateTable.path, 'admit', { requestId: request.requestId })).status, 200);
  const admitted = (await otherFriend.call('friends', 'followStatus', request)).data;
  assert.equal(admitted.roomCode, privateTable.code);
  assert.equal(admitted.mySeat, 1);
});

test('friend watching requires host approval and stays scoped to the requester until watching is closed', async t => {
  const { player, sqlite } = fixture(t);
  const host = player('watch-host');
  const sponsor = player('watch-sponsor');
  const friend = player('watch-friend');
  const stranger = player('watch-stranger');
  const guest = player();
  linkFriends(sqlite, sponsor, friend);

  const table = await startTable(host);
  assert.equal((await sponsor.call(table.path, 'join')).data.mySeat, 1);
  await sponsor.call('friends?count=1&room=' + table.code);
  const action = { uid: 'u_' + sponsor.id, kind: 'watch' };
  assert.equal((await friend.call('friends', 'follow', action)).status, 409);
  await host.call(table.path, 'spectators', { enabled: true });
  assert.equal((await stranger.call('friends', 'follow', action)).status, 404);
  const active = (await friend.call('friends')).data.players.find(entry => entry.uid === action.uid);
  assert.deepEqual(active.activity, { canJoin: true, canWatch: true, approval: false });

  const pending = await friend.call('friends', 'follow', action);
  assert.equal(pending.status, 202);
  assert.deepEqual(Object.keys(pending.data).sort(), ['pending', 'requestId']);
  const canceled = { ...action, requestId: pending.data.requestId };
  assert.deepEqual((await friend.call('friends', 'cancelFollow', canceled)).data, { closed: true });
  assert.deepEqual((await host.call(table.path)).data.requests, []);
  const replacement = await friend.call('friends', 'follow', action);
  const state = { ...action, requestId: replacement.data.requestId };
  assert.equal((await friend.call('friends', 'followStatus', state)).status, 202);
  assert.equal((await sponsor.call(table.path, 'watchAdmit', { requestId: state.requestId })).status, 403);
  assert.deepEqual((await sponsor.call(table.path)).data.requests, []);

  const hostView = (await host.call(table.path)).data;
  assert.deepEqual(hostView.requests.map(entry => entry.kind), ['watch']);
  assert.equal((await host.call(table.path, 'watchAdmit', { requestId: state.requestId })).status, 200);
  const grant = (await friend.call('friends', 'followStatus', state)).data;
  assert.equal(grant.roomCode, table.code);
  assert.notEqual(grant.watchKey, hostView.spectatorKey);
  assert.notEqual(grant.watchKey, state.requestId);
  const watch = key => ({ 'X-Spectator-Key': key });
  assert.equal((await stranger.call(table.path, undefined, undefined, watch(grant.watchKey))).status, 403);
  assert.equal((await guest.call(table.path, undefined, undefined, watch(hostView.spectatorKey))).status, 200);
  const watched = (await friend.call(table.path, undefined, undefined, watch(grant.watchKey))).data;
  assert.equal(watched.spectator, true);
  assert.equal(watched.spectatorKey, undefined);
  assert.equal(watched.watchRequests, undefined);
  assert.ok(watched.engineState.hands.every(hand => hand.length === 0));
  assert.equal(watched.seats.filter(seat => !seat.isBot).length, 2);

  await host.call(table.path, 'spectators', { enabled: false });
  await host.call(table.path, 'spectators', { enabled: true });
  assert.equal((await friend.call(table.path, undefined, undefined, watch(grant.watchKey))).status, 403);
  assert.deepEqual((await friend.call('friends', 'followStatus', state)).data, { closed: true });
  const fresh = await friend.call('friends', 'follow', action);
  const denied = { ...action, requestId: fresh.data.requestId };
  assert.equal((await host.call(table.path, 'watchDeny', { requestId: denied.requestId })).status, 200);
  assert.deepEqual((await friend.call('friends', 'followStatus', denied)).data, { denied: true });
});
