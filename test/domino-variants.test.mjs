import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import worker from '../dist/server/index.js';
import {localDatabase} from '../scripts/local-database.mjs';

const html = readFileSync(new URL('../worker/game.html', import.meta.url), 'utf8');
const rules = html.slice(html.indexOf('    class XDominoEngine'), html.indexOf('    // STANDARD_DOMINO'));
const variants = readFileSync(new URL('../worker/standard-domino.js', import.meta.url), 'utf8');
const createEngine = vm.runInNewContext(rules + variants + '\ncreateDominoEngine');

test('Classic and All Fives deal all 28 tiles across four hands', () => {
  for (const variant of ['classic', 'fives']) {
    const engine = createEngine({variant});
    engine.startRound();
    assert.equal(engine.hands.length, 4);
    assert.ok(engine.hands.every(hand => hand.length === 7));
    assert.equal(engine.stockCount, 0);
    const dealt = [...engine.hands.flat(), ...engine.stock].map(tile => tile.id);
    assert.equal(new Set(dealt).size, 28);
    assert.equal(engine.drawOrPass(engine.currentTurn).ok, false);
    const opener = engine.currentTurn;
    const opening = engine.getLegalMovesForPlayer(opener)[0];
    assert.equal(engine.playTile(opener, opening.tileId, 'top').ok, false);
    assert.equal(engine.playTile(opener, opening.tileId, 'center').ok, true);
    assert.deepEqual([...engine.getAllowedArms()], ['left', 'right']);
  }
});

test('All Fives scores open ends immediately and a draw reveals no tile in public events', () => {
  const tile = (id, a, b) => ({id, a, b});
  const engine = createEngine({variant:'fives'});
  engine.startRound();
  engine.currentTurn = 0;
  engine.hands[0] = [tile('opening', 2, 3), tile('small', 0, 1)];
  engine.hands[1] = [tile('held', 0, 0)];
  engine.stock = [tile('drawn', 1, 3)];
  assert.equal(engine.playTile(0, 'opening', 'center').ok, true);
  assert.equal(engine.scores[0], 5);
  assert.equal(engine.drawOrPass(1).ok, true);
  assert.equal(engine.currentTurn, 1);
  assert.equal(engine.stockCount, 0);
  assert.equal(engine.hands[1].at(-1).id, 'drawn');
  assert.equal(Object.hasOwn(engine.lastMove, 'tile'), false);
  assert.equal(engine.drawOrPass(1).ok, false);
});

test('room picks preserve the game type, separate quick matching, and keep the stock private', async t => {
  const {env, sqlite} = localDatabase();
  t.after(() => sqlite.close());
  const client = () => {
    const key = randomUUID();
    return async (path = '', body) => {
      const response = await worker.fetch(new Request('https://domino.test/api/rooms' + path, {
        method: body ? 'POST' : 'GET',
        headers: {'X-Player-Key':key, 'Content-Type':'application/json'},
        body: body ? JSON.stringify(body) : undefined
      }), env);
      return {status: response.status, body: await response.json()};
    };
  };
  const players = Array.from({length:4}, client);
  const {body: room} = await players[0]('', {action:'createPublic', variant:'fives'});
  assert.equal(room.variant, 'fives');
  const classic = await client()('', {action:'quickJoin', variant:'classic'});
  assert.equal(classic.body.quickJoin, 'empty');
  const path = '/' + room.roomCode;
  for (const member of players.slice(1)) assert.equal((await member(path, {action:'join'})).body.variant, 'fives');
  for (const member of players) assert.equal((await member(path, {action:'lobbyReady', ready:true})).status, 200);
  const {body: started} = await players[0](path, {action:'start', gameRevision:0});
  assert.equal(started.engineState.variant, 'fives');
  assert.equal(started.engineState.stockCount, 0);
  assert.equal(Object.hasOwn(started.engineState, 'stock'), false);
  assert.ok(started.engineState.hands[1].every(tile => tile === null));
  const seat = started.engineState.currentTurn;
  const shooter = players[seat];
  const {body: view} = await shooter(path);
  const rank = item => item.a === item.b ? 13 + item.a : item.a + item.b;
  const tile = view.engineState.hands[seat].sort((a,b)=>rank(b)-rank(a))[0];
  assert.ok(tile);
  const moved = await shooter(path,{action:'play', roomId:room.roomCode, roundNumber:1,
    turnVersion:view.turnVersion, moveId:randomUUID(), tileId:tile.id, arm:'center'});
  assert.equal(moved.status, 200);
  assert.equal(moved.body.engineState.board.center.tile.id, tile.id);
});

test('four automatic players can finish a round without running out of valid actions', () => {
  for (const variant of ['classic', 'fives']) {
    const engine = createEngine({variant});
    engine.startRound();
    for (let i = 0; i < 40 && engine.turnState !== 'ROUND_OVER'; i++) {
      assert.equal(engine.playBotAction(engine.currentTurn), true);
    }
    assert.equal(engine.turnState, 'ROUND_OVER');
    assert.equal(engine.roundSummary.hands.length, 4);
  }
});

test('a blocked player passes when all seven-tile hands have been dealt', () => {
  const engine = createEngine({variant:'classic'});
  engine.startRound();
  engine.currentTurn = 0;
  engine.board.center = {tile: {id:'center', a:6, b:6}, player: 3};
  engine.board.arms.left.openValue = engine.board.arms.right.openValue = 6;
  engine.hands[0] = [{id:'blocked', a:1, b:2}];
  assert.equal(engine.drawOrPass(0).ok,true);
  assert.equal(engine.currentTurn,1);
  assert.equal(engine.hands[0].length,1);
  assert.equal(engine.lastMove.type,'PASS');
});
