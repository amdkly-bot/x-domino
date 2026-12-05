import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import worker from '../dist/server/index.js';

const roomCode = 'TABLE234';
const roomUrl = 'https://domino.test/api/rooms/' + roomCode;
const dealtHands = [
  [{ id: 'private-seat-zero', a: 0, b: 0 }],
  [{ id: 'private-gift', a: 2, b: 5 }, { id: 'private-seat-one', a: 3, b: 5 }],
  [{ id: 'private-seat-two', a: 3, b: 6 }],
  [{ id: 'private-seat-three', a: 4, b: 4 }],
];
const playedTile = { id: 'public-opening', a: 6, b: 6 };

function roomFixture() {
  const now = Date.now();
  const hostKey = randomUUID();
  const guestKey = randomUUID();
  const watchKey = randomUUID().replaceAll('-', '');
  const uid = key => createHash('sha256').update(key).digest('hex');
  const room = {
    roomCode,
    hostUid: uid(hostKey),
    spectatorKey: watchKey,
    status: 'PLAYING',
    seats: [
      { uid: uid(hostKey), name: 'Host', lastSeenAt: now },
      { uid: uid(guestKey), name: 'Guest', lastSeenAt: now },
      { uid: null, name: 'Bot A', isBot: true },
      { uid: null, name: 'Bot B', isBot: true },
    ],
    roundKey: randomUUID(),
    readyUids: [],
    chat: [],
    clockSeat: 1,
    turnDueAt: now + 60000,
    engine: {
      numPlayers: 4,
      playerNames: ['Host', 'Guest', 'Bot A', 'Bot B'],
      hands: dealtHands,
      receivedTiles: [[], ['private-gift'], [], []],
      board: { center: { tile: playedTile, player: 0 } },
      turnState: 'NORMAL',
      currentTurn: 1,
      publicEvents: [
        { type: 'PLAY', player: 0, tile: playedTile, arm: 'center' },
        { type: 'GIVE', from: 0, to: 1 },
      ],
      lastMove: { type: 'GIVE', from: 0, to: 1, tile: dealtHands[1][0] },
      // Private engine fields and a retained summary must stay out of an active response.
      historyLog: [{ type: 'GIVE', tile: dealtHands[1][0] }],
      internalDealDetails: dealtHands,
      roundSummary: { hands: dealtHands },
    },
  };
  let revision = 1;
  const DB = {
    batch() { return []; },
    prepare(query) {
      if (query.startsWith('DELETE FROM ')) return { bind() {} };
      assert.match(query, /SELECT revision, (?:expires_at, )?payload FROM rooms/);
      return {
        bind(code) {
          assert.equal(code, roomCode);
          return { first: () => ({ revision, expires_at: now + 24 * 60 * 60 * 1000, payload: JSON.stringify(room) }) };
        },
      };
    },
  };

  async function read(headers, since = null) {
    const url = new URL(roomUrl);
    if (since !== null) url.searchParams.set('since', since);
    const response = await worker.fetch(new Request(url, { headers }), { DB });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    return response.json();
  }

  return {
    watch: since => read({ 'X-Spectator-Key': watchKey }, since),
    readAsHost: () => read({ 'X-Player-Key': hostKey }),
    readAsGuest: () => read({ 'X-Player-Key': guestKey }),
    finishRound() {
      room.engine.turnState = 'ROUND_OVER';
      room.clockSeat = null;
      room.turnDueAt = null;
      revision++;
    },
    startNextRound() {
      room.roundKey = randomUUID();
      room.engine.turnState = 'OPENING';
      room.engine.hands = [[{ id: 'private-new-deal', a: 6, b: 6 }], [], [], []];
      room.engine.board = { center: null };
      room.engine.publicEvents = [];
      room.engine.lastMove = null;
      room.engine.roundSummary = null;
      revision++;
    },
  };
}

test('spectators see the board and hand counts until each round ends', async () => {
  const fixture = roomFixture();
  const live = await fixture.watch();
  assert.equal(live.spectator, true);
  assert.deepEqual(live.engineState.hands, [[], [], [], []]);
  assert.deepEqual(live.engineState.handCounts, [1, 2, 1, 1]);
  assert.deepEqual(live.engineState.board.center.tile, playedTile);
  assert.equal(live.engineState.roundSummary, null);
  assert.deepEqual(live.receivedTileIds, []);
  assert.deepEqual(live.engineState.lastMove, { type: 'GIVE', from: 0, to: 1, tile: null });
  assert.doesNotMatch(JSON.stringify(live), /private-(seat|gift)|historyLog|internalDealDetails/);

  fixture.finishRound();
  const finished = await fixture.watch(live.revision);
  assert.deepEqual(finished.engineState.hands, dealtHands);
  assert.deepEqual(finished.engineState.roundSummary.hands, dealtHands);

  fixture.startNextRound();
  const next = await fixture.watch(finished.revision);
  assert.deepEqual(next.engineState.hands, [[], [], [], []]);
  assert.deepEqual(next.engineState.handCounts, [1, 0, 0, 0]);
  assert.doesNotMatch(JSON.stringify(next), /private-new-deal|private-gift/);
});

test('seated players receive only their own tiles and gifts during play', async () => {
  const fixture = roomFixture();
  const host = await fixture.readAsHost();
  assert.equal(host.mySeat, 0);
  assert.deepEqual(host.engineState.hands, [dealtHands[0], [null, null], [null], [null]]);
  assert.deepEqual(host.receivedTileIds, []);
  assert.doesNotMatch(JSON.stringify(host), /private-(gift|seat-one|seat-two|seat-three)/);

  const guest = await fixture.readAsGuest();
  assert.equal(guest.mySeat, 1);
  assert.deepEqual(guest.engineState.hands, [[null], dealtHands[1], [null], [null]]);
  assert.deepEqual(guest.receivedTileIds, ['private-gift']);
  assert.doesNotMatch(JSON.stringify(guest), /private-seat-(zero|two|three)/);

  fixture.finishRound();
  assert.deepEqual((await fixture.readAsGuest()).engineState.hands, dealtHands);
});
