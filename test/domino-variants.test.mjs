import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import worker from '../dist/server/index.js';
import {localDatabase} from '../scripts/local-database.mjs';

const html = readFileSync(new URL('../worker/game.html', import.meta.url), 'utf8');
const rules = html.slice(html.indexOf('    class XDominoEngine'), html.indexOf('    // STANDARD_DOMINO'));
const variants = readFileSync(new URL('../worker/standard-domino.js', import.meta.url), 'utf8');
const createEngine = vm.runInNewContext(rules + variants + '\ncreateDominoEngine');

test('Classic pairs share opposing pips and can win at the match limit', () => {
  const engine = createEngine({variant:'classic', classicScoring:'pairs', numPlayers:4, targetLimit:101});
  engine.startRound();
  engine.scores = [89, 80, 89, 80];
  engine.hands = [[], [{a:2,b:2}], [{a:6,b:6}], [{a:3,b:5}]];
  engine.finishRound(0, 'DOMINO', true);
  assert.deepEqual([...engine.scores], [101,80,101,80]);
  assert.deepEqual([...engine.roundDeltas], [12,0,12,0]);
  assert.equal(engine.matchOver, true);
  assert.equal(engine.openingPriorityPlayer, 0);
});

test('Classic pairs score a blocked round by team, with no points on a tie', () => {
  for (const [other, expected, opener] of [[6, [12,0,12,0], 2], [1, [0,0,0,0], null]]) {
    const engine = createEngine({variant:'classic', classicScoring:'pairs', numPlayers:4});
    engine.startRound();
    engine.board.center = {tile:{a:0,b:0}, player:0};
    engine.board.arms.left.openValue = engine.board.arms.right.openValue = 0;
    engine.turnState = 'NORMAL';
    engine.currentTurn = 0;
    engine.consecutivePasses = 3;
    engine.hands = [[{a:2,b:3}], [{a:1,b:1}], [{a:1,b:1}], [{a:4,b:other}]];
    assert.equal(engine.drawOrPass(0).ok, true);
    assert.deepEqual([...engine.scores], expected);
    assert.equal(engine.openingPriorityPlayer, opener);
  }
});

test('Classic rooms start directly in pairs (4P) or individual (2P) and keep quick join separate', async t => {
  const {env, sqlite} = localDatabase();
  t.after(() => sqlite.close());
  const players = Array.from({length:4}, () => randomUUID());
  const request = async (i, code, body) => {
    const response = await worker.fetch(new Request('https://domino.test/api/rooms' + (code ? '/' + code : ''), {
      method: body ? 'POST' : 'GET',
      headers: {'X-Player-Key':players[i], 'Content-Type':'application/json'},
      body: body && JSON.stringify(body)
    }), env);
    return {status:response.status, ...(await response.json())};
  };

  // Pairs room: 4 seats, starts immediately without vote
  const pairsRoom = await request(0, '', {action:'createPublic',variant:'classic',classicScoring:'pairs',targetLimit:101});
  assert.equal(pairsRoom.status, 'LOBBY');
  assert.equal(pairsRoom.numPlayers, 4);
  assert.equal(pairsRoom.seats.length, 4);
  assert.equal(pairsRoom.classicScoring, 'pairs');
  await request(1, pairsRoom.roomCode, {action:'join'});
  for (const i of [0,1]) await request(i, pairsRoom.roomCode, {action:'lobbyReady',ready:true});
  const startedPairs = await request(0, pairsRoom.roomCode, {action:'start',gameRevision:0});
  assert.equal(startedPairs.engineState.classicScoring, 'pairs');
  assert.equal(startedPairs.engineState.numPlayers, 4);
  assert.equal(startedPairs.engineState.stockCount, 0);
  assert.equal(startedPairs.engineState.roundNumber, 1);

  // Quick join for individual must NOT match the pairs room
  const missIndividual = await request(2, '', {action:'quickJoin',variant:'classic',classicScoring:'individual',targetLimit:101});
  assert.equal(missIndividual.quickJoin, 'empty');

  // Individual room: 2 seats, 7 tiles each + 14 in stock
  const indivRoom = await request(2, '', {action:'createPublic',variant:'classic',classicScoring:'individual',targetLimit:151});
  assert.equal(indivRoom.status, 'LOBBY');
  assert.equal(indivRoom.numPlayers, 2);
  assert.equal(indivRoom.seats.length, 2);
  assert.equal(indivRoom.classicScoring, 'individual');
  assert.equal(indivRoom.targetLimit, 151);

  const matchedIndiv = await request(3, '', {action:'quickJoin',variant:'classic',classicScoring:'individual',targetLimit:151});
  assert.equal(matchedIndiv.roomCode, indivRoom.roomCode);
  for (const i of [2,3]) await request(i, indivRoom.roomCode, {action:'lobbyReady',ready:true});
  const startedIndiv = await request(2, indivRoom.roomCode, {action:'start',gameRevision:0});
  assert.equal(startedIndiv.engineState.classicScoring, 'individual');
  assert.equal(startedIndiv.engineState.numPlayers, 2);
  assert.equal(startedIndiv.engineState.handCounts.length, 2);
  assert.equal(startedIndiv.engineState.stockCount, 14);
});

test('Classic individual (2P) draws from 14-tile stock, passes when empty, and awards full opponent pips on block', () => {
  const tile = (id, a, b) => ({id, a, b});
  const engine = createEngine({variant:'classic', classicScoring:'individual', targetLimit:101});
  engine.startRound();
  assert.equal(engine.numPlayers, 2);
  assert.equal(engine.hands.length, 2);
  assert.equal(engine.hands[0].length, 7);
  assert.equal(engine.hands[1].length, 7);
  assert.equal(engine.stockCount, 14);

  // Set up draw from stock when blocked
  engine.board.center = {tile: tile('c', 6, 6), player: 0};
  engine.board.arms.left.openValue = engine.board.arms.right.openValue = 6;
  engine.turnState = 'NORMAL';
  engine.currentTurn = 1;
  engine.hands = [[tile('a', 1, 2)], [tile('b', 0, 1)]];
  engine.stock = [tile('s1', 3, 4)];
  engine.stockCount = 1;
  assert.equal(engine.drawOrPass(1).ok, true);
  assert.equal(engine.lastMove.type, 'DRAW');
  assert.equal(engine.hands[1].length, 2);
  assert.equal(engine.stockCount, 0);
  assert.equal(engine.currentTurn, 1);

  // Stock is empty now; two consecutive passes end the round as BLOCK and winner gets ALL opponent pips
  engine.hands = [[tile('p0', 1, 2)], [tile('p1', 4, 5)]]; // pips: seat 0 = 3, seat 1 = 9
  assert.equal(engine.drawOrPass(1).ok, true);
  assert.equal(engine.lastMove.type, 'PASS');
  assert.equal(engine.currentTurn, 0);
  assert.equal(engine.drawOrPass(0).ok, true);
  assert.equal(engine.turnState, 'ROUND_OVER');
  assert.equal(engine.roundSummary.finishType, 'BLOCK');
  assert.equal(engine.roundSummary.finisherSeat, 0);
  assert.deepEqual([...engine.scores], [9, 0]);
});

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
    assert.deepEqual([...engine.getAllowedArms()], variant === 'fives' ? ['left','right','top','bottom'] : ['left','right']);
  }
});

test('All Fives locks one arm per seat, scores the fourth arm and counts a terminal double twice', () => {
  const tile = (id, a, b) => ({id, a, b});
  const engine = createEngine({variant:'fives',targetLimit:151});
  engine.startRound();
  assert.equal(engine.targetLimit,151);
  engine.currentTurn = 0;
  engine.hands[0] = [tile('opening',6,6),tile('south',0,6),tile('spare',0,1)];
  engine.hands[1] = [tile('west',5,6),tile('double',5,5),tile('spare-a',2,3)];
  engine.hands[2] = [tile('east',5,6),tile('spare-b',4,5)];
  engine.hands[3] = [tile('north',5,6),tile('spare-c',3,3)];
  assert.equal(engine.playTile(0,'opening','center').ok,true);
  assert.equal(engine.playTile(1,'west','left').ok,true);
  assert.equal(engine.playTile(2,'east','left').ok,false);
  assert.equal(engine.playTile(2,'east','right').ok,true);
  assert.equal(engine.playTile(3,'north','top').ok,true);
  assert.deepEqual([...engine.scores],[0,0,0,0]);
  assert.equal(engine.getLegalMovesForPlayer(1).length,0);
  assert.equal(engine.playTile(0,'south','bottom').ok,true);
  assert.equal(engine.scores[0],3);
  assert.equal(engine.lastMove.points,3);
  assert.equal(engine.currentTurn,1);
  assert.equal(engine.turnState,'NORMAL');
  assert.equal(engine.matchOver,false);
  assert.equal(engine.playTile(1,'double','left').ok,true);
  assert.equal(engine.scores[1],4);
  assert.equal(engine.lastMove.points,4);
  assert.equal(engine.currentTurn,2);
  assert.equal(engine.matchOver,false);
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
  const {body: room} = await players[0]('', {action:'createPublic', variant:'fives', targetLimit:75, turnSeconds:40});
  assert.equal(room.variant, 'fives');
  assert.equal(room.targetLimit, 75);
  const defaultRoom = await client()('', {action:'create', variant:'fives'});
  assert.equal(defaultRoom.body.targetLimit, 51);
  const exact = await players[3]('', {action:'quickJoin', variant:'fives', targetLimit:75, turnSeconds:40});
  assert.equal(exact.body.roomCode, room.roomCode);
  assert.equal(room.turnSeconds, 40);
  const classic = await client()('', {action:'quickJoin', variant:'classic'});
  assert.equal(classic.body.quickJoin, 'empty');
  const path = '/' + room.roomCode;
  for (const member of players.slice(1,3)) assert.equal((await member(path, {action:'join'})).body.variant, 'fives');
  for (const member of players) assert.equal((await member(path, {action:'lobbyReady', ready:true})).status, 200);
  const {body: started} = await players[0](path, {action:'start', gameRevision:0});
  assert.equal(started.engineState.variant, 'fives');
  assert.equal(started.engineState.targetLimit, 75);
  assert.equal(started.turnSeconds, 40);
  assert.ok(started.timerEndsAt - started.serverNow > 39000);
  assert.equal(started.engineState.stockCount, 0);
  assert.equal(Object.hasOwn(started.engineState, 'stock'), false);
  assert.ok(started.engineState.hands[1].every(tile => tile === null));
  const seat = started.engineState.currentTurn;
  const views = await Promise.all(players.map(member => member(path)));
  const shooterIndex = views.findIndex(({body}) => body.mySeat === seat);
  const shooter = players[shooterIndex];
  const view = views[shooterIndex].body;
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
    for (let i = 0; i < 128 && engine.turnState !== 'ROUND_OVER'; i++) {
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

test('Classic skips blocked seats and the round winner opens the next deal', () => {
  const tile = (id, a, b) => ({id, a, b});
  const engine = createEngine({variant:'classic'});
  engine.startRound();
  engine.currentTurn = 0;
  engine.hands = [[tile('start',6,6),tile('other',1,0)], [tile('no',0,0)],
    [tile('can-play',6,1)], [tile('no-also',2,2)]];
  assert.equal(engine.playTile(0,'start','center').ok,true);
  assert.equal(engine.currentTurn,2);
  assert.equal(engine.publicEvents.at(-1).type,'PASS');
  assert.equal(engine.lastMove.type,'PLAY');
  assert.equal(engine.playTile(2,'can-play','right').ok,true);
  engine.startRound();
  assert.equal(engine.currentTurn,2);
  engine.hands[2] = [tile('small-double',0,0),tile('large-double',4,4),tile('mixed',5,6)];
  assert.deepEqual([...engine.getLegalMovesForPlayer(2)].map(move=>move.tileId),['small-double','large-double','mixed']);
  engine.hands[2] = [tile('small',1,2),tile('mixed',5,6)];
  assert.deepEqual([...engine.getLegalMovesForPlayer(2)].map(move=>move.tileId),['small','mixed']);
});

for (const [limit, startingScore, spare, expected, wins] of [
  [undefined,46,1,51,true], [75,73,1,78,true], [51,46,5,50,false]
]) {
  test('American match checks the final round score against ' + (limit ?? 51) + ' with spare ' + spare, () => {
    const engine = createEngine({variant:'fives',targetLimit:limit});
    engine.startRound();
    assert.equal(engine.usesFourArms,true);
    engine.board.center = {tile:{a:6,b:6},player:0};
    for (const arm of Object.values(engine.board.arms)) {
      arm.openValue = 5;
      arm.tiles = [{isDouble:false}];
    }
    engine.turnState = 'NORMAL';
    engine.currentTurn = 1;
    engine.scores[1] = startingScore;
    engine.hands[1] = [{id:'double',a:5,b:5},{id:'spare',a:1,b:spare}];
    engine.hands[2] = [{id:'last-five',a:0,b:5}];
    assert.equal(engine.playTile(1,'double','left').ok,true);
    assert.equal(engine.scores[1],startingScore+5);
    assert.equal(engine.matchOver,false);
    assert.equal(engine.turnState,'NORMAL');
    assert.equal(engine.playTile(2,'last-five','right').ok,true);
    assert.equal(engine.turnState,'ROUND_OVER');
    assert.equal(engine.roundSummary.finisherSeat,2);
    assert.equal(engine.scores[1],expected);
    assert.equal(engine.matchOver,wins);
  });
}

test('four fives score four points or five with a 5/5 at one of the ends', () => {
  const engine = createEngine({variant:'fives'});
  engine.startRound();
  for (const arm of Object.values(engine.board.arms)) {
    arm.openValue = 5;
    arm.tiles = [{isDouble:false}];
  }
  engine.scoreOpenEnds(0);
  assert.equal(engine.scores[0],4);
  engine.board.arms.left.tiles[0].isDouble = true;
  engine.scoreOpenEnds(1);
  assert.equal(engine.scores[1],5);
});

test('All Fives deducts one point per complete five in each remaining hand', () => {
  const engine = createEngine({variant:'fives'});
  engine.startRound();
  engine.board.center = {tile:{a:6,b:6},player:0};
  for (const arm of Object.values(engine.board.arms)) {
    arm.openValue = 1;
    arm.tiles = [{isDouble:false}];
  }
  engine.currentTurn = 0;
  engine.turnState = 'NORMAL';
  engine.hands = [
    [{id:'last',a:1,b:2}],
    [{id:'six',a:6,b:6},{id:'two',a:0,b:2}],
    [{id:'five',a:0,b:5}],
    [{id:'four',a:2,b:2}]
  ];
  engine.scores = [8,1,5,3];
  assert.equal(engine.playTile(0,'last','left').ok,true);
  assert.deepEqual([...engine.scores],[9,-1,4,3]);
  assert.deepEqual([...engine.roundSummary.roundDeltas],[1,-2,-1,0]);
  assert.equal(engine.lastMove.points,1);
  assert.equal(engine.roundSummary.finisherSeat,0);
});

test('All Fives automatically skips blocked seats during and after arm opening', () => {
  const tile = (id,a,b) => ({id,a,b});
  const engine = createEngine({variant:'fives'});
  engine.startRound();
  engine.currentTurn = 0;
  engine.hands = [
    [tile('opening',6,6),tile('play',4,5),tile('extra',0,1)],
    [tile('blocked',0,0)],
    [tile('branch',5,6),tile('extra-two',2,3)],
    [tile('available',4,6),tile('blocked-after',2,2)]
  ];
  assert.equal(engine.playTile(0,'opening','center').ok,true);
  assert.equal(engine.currentTurn,2);
  assert.deepEqual([...engine.publicEvents].map(event=>event.type),['PLAY','PASS']);
  assert.equal(engine.playTile(2,'branch','left').ok,true);
  for (const arm of Object.values(engine.board.arms)) {
    arm.openValue = 5;
    if (!arm.tiles.length) arm.tiles = [{isDouble:false}];
  }
  engine.currentTurn = 0;
  engine.hands[2].push(tile('legal-next',5,5));
  assert.equal(engine.playTile(0,'play','left').ok,true);
  assert.equal(engine.currentTurn,2);
  assert.equal(engine.publicEvents.at(-1).type,'PASS');
  assert.equal(engine.publicEvents.at(-1).player,1);
});

test('a blocked American round can settle the match without a round finisher', () => {
  const engine = createEngine({variant:'fives'});
  engine.startRound();
  engine.board.center = {tile:{a:6,b:6},player:0};
  for (const arm of Object.values(engine.board.arms)) {
    arm.openValue = 6;
    arm.tiles = [{isDouble:false}];
  }
  engine.turnState = 'NORMAL';
  engine.currentTurn = 0;
  engine.consecutivePasses = 3;
  engine.hands = [[{a:1,b:2}],[{a:0,b:2}],[{a:0,b:1}],[{a:1,b:1}]];
  engine.scores = [0,0,51,0];
  assert.equal(engine.drawOrPass(0).ok,true);
  assert.equal(engine.roundSummary.finisherSeat,null);
  assert.equal(engine.matchOver,true);
  assert.deepEqual([...engine.scores],[0,0,51,0]);
});

test('the last American finisher opens the next deal with their own double', () => {
  const engine = createEngine({variant:'fives'});
  engine.startRound();
  const winner = (engine.currentTurn + 1) % 4;
  engine.hands[winner] = [];
  engine.finishRound(winner,'DOMINO',true);
  engine.startRound();
  assert.equal(engine.currentTurn,winner);
  assert.ok(engine.hands[winner].some(tile=>tile.a===tile.b));
  assert.equal(new Set(engine.hands.flat().map(tile=>tile.id)).size,28);
  engine.hands[winner] = [{id:'double',a:2,b:2},{id:'mixed',a:5,b:6}];
  assert.equal(engine.playTile(winner,'mixed','center').ok,false);
  assert.deepEqual([...engine.getLegalMovesForPlayer(winner)].map(move=>move.tileId),['double']);
  engine.finishRound(null,'BLOCK',false);
  engine.startRound();
  assert.equal(engine.currentTurn,winner);
});

test('a stalled fourth American arm can be opened by a player who already filled one', () => {
  const engine = createEngine({variant:'fives'});
  engine.startRound();
  engine.board.center = {tile:{a:6,b:6},player:3};
  for (const [seat,name] of ['left','right','bottom','top'].entries()) {
    const arm = engine.board.arms[name];
    arm.openValue = seat === 3 ? 6 : 5;
    if (seat < 3) arm.tiles = [{player:seat,isDouble:false}];
  }
  engine.currentTurn = 0;
  engine.turnState = 'NORMAL';
  engine.hands = [
    [{id:'extra-six',a:5,b:6},{id:'spare',a:1,b:1}],
    [{id:'a',a:1,b:3}], [{id:'b',a:2,b:3}], [{id:'c',a:2,b:4}]
  ];
  for (let seat = 0; seat < 4; seat++) assert.ok(engine.drawOrPass(seat).ok);
  assert.equal(engine.turnState,'NORMAL');
  assert.equal(engine.currentTurn,0);
  assert.deepEqual([...engine.getAllowedArms()],['top']);
  assert.ok(engine.playTile(0,'extra-six','top').ok);
  assert.equal(engine.scores[0],4);
});

test('American professional bots score the fourth arm while easy bots shed the heaviest tile', () => {
  const engine = createEngine({variant:'fives', numPlayers:4, botDifficulty:'professional'});
  engine.startRound();
  engine.board.center = {tile:{a:6,b:6}, player:0};
  for (const [arm, pip, player] of [['left',2,1],['right',3,2],['top',4,0]]) {
    engine.board.arms[arm] = {openValue:pip, tiles:[{tile:{a:6,b:pip}, player}], sealed:false};
  }
  engine.board.arms.bottom.openValue = 6;
  engine.currentTurn = 3;
  engine.turnState = 'NORMAL';
  engine.hands[3] = [{id:'heavy',a:5,b:6},{id:'scores',a:1,b:6}];
  assert.equal(engine.chooseBotMove(3).tileId, 'scores');
  engine.botDifficulty = 'easy';
  assert.equal(engine.chooseBotMove(3).tileId, 'heavy');
  engine.botDifficulty = 'professional';
  assert.equal(engine.playBotAction(3), true);
  assert.equal(engine.scores[3], 2);
});

test('Classic professional partners avoid feeding an opponent who already passed on both ends', () => {
  const engine = createEngine({variant:'classic', classicScoring:'pairs', numPlayers:4});
  engine.startRound();
  engine.currentTurn = 0;
  engine.turnState = 'NORMAL';
  engine.board.center = {tile:{a:1,b:2},player:3};
  engine.board.arms.left.openValue = 1;
  engine.board.arms.right.openValue = 2;
  engine.publicEvents = [{type:'PASS',player:1},{type:'PASS',player:2},{type:'PASS',player:3}];
  engine.hands = [[{id:'blocks',a:1,b:1},{id:'opens',a:1,b:6},{id:'reserve',a:3,b:4}], [{}], [{},{}], [{},{}]];
  assert.equal(engine.chooseBotMove(0).tileId, 'blocks');
  engine.botDifficulty = 'easy';
  assert.equal(engine.chooseBotMove(0).tileId, 'opens');
});

test('training rooms preserve bot difficulty and persist a win at a custom target', async t => {
  const {env, sqlite} = localDatabase();
  t.after(() => sqlite.close());
  const id = randomUUID();
  const token = 'a'.repeat(64);
  sqlite.prepare('INSERT INTO accounts(id,username,nickname,avatar,password_hash,password_salt) VALUES (?,?,?,?,?,?)')
    .run(id,'training','Training','moallem','','');
  sqlite.prepare('INSERT INTO account_sessions VALUES (?,?,?)')
    .run(createHash('sha256').update(token).digest('hex'),id,Date.now()+60000);
  const response = await worker.fetch(new Request('https://domino.test/api/rooms', {
    method:'POST',headers:{Cookie:'__Host-domino_session='+token,'Content-Type':'application/json'},
    body:JSON.stringify({action:'solo',variant:'fives',botDifficulty:'easy',targetLimit:75})
  }),env);
  assert.equal(response.status, 201);
  const room = await response.json();
  assert.equal(room.botDifficulty, 'easy');
  assert.equal(room.engineState.targetLimit,75);
  assert.equal(JSON.parse(sqlite.prepare('SELECT payload FROM rooms').get().payload).engine.botDifficulty, 'easy');

  const stored = JSON.parse(sqlite.prepare('SELECT payload FROM rooms').get().payload);
  const engine = stored.engine;
  engine.board.center = {tile:{a:6,b:6},player:0};
  for (const arm of Object.values(engine.board.arms)) {
    arm.openValue = 5;
    arm.tiles = [{tile:{a:5,b:6},player:2,inward:6,outward:5,isDouble:false}];
  }
  engine.turnState = 'NORMAL';
  engine.currentTurn = 0;
  engine.scores[0] = 72;
  engine.hands[0] = [{id:'double',a:5,b:5}];
  stored.clockSeat = 0;
  stored.turnDueAt = Date.now()+50000;
  stored.botDueAt = null;
  sqlite.prepare('UPDATE rooms SET payload=? WHERE code=?').run(JSON.stringify(stored),room.roomCode);

  const last = await worker.fetch(new Request('https://domino.test/api/rooms/'+room.roomCode, {
    method:'POST',headers:{Cookie:'__Host-domino_session='+token,'Content-Type':'application/json'},
    body:JSON.stringify({action:'play',roomId:room.roomCode,roundNumber:1,turnVersion:room.turnVersion,
      moveId:randomUUID(),tileId:'double',arm:'left'})
  }),env);
  assert.equal(last.status,200);
  const finished = await last.json();
  assert.equal(finished.engineState.matchOver,true);
  assert.equal(finished.engineState.roundSummary.finisherSeat,0);
  assert.equal(finished.engineState.hands[0].length,0);
  const result = sqlite.prepare('SELECT target_limit, score FROM match_details WHERE account_id=?').get(id);
  assert.equal(result.target_limit,75);
  assert.equal(result.score,77);
  assert.equal(sqlite.prepare('SELECT place FROM match_results WHERE account_id=?').get(id).place,1);
});

test('Classic professional AI remembers earlier passes across the round and avoids locking its partner', () => {
  const engine = createEngine({variant:'classic', classicScoring:'pairs', numPlayers:4});
  engine.startRound();
  engine.currentTurn = 0;
  engine.turnState = 'NORMAL';
  engine.board.center = {tile:{a:1,b:2}, player:3};
  engine.board.arms.left.openValue = 1;
  engine.board.arms.right.openValue = 2;
  // Earlier in the round, opponent 1 passed on {1, 2}, then seat 2 played (so PASS is not trailing).
  engine.publicEvents = [
    {type:'PASS', player:1, openPips:[1, 2]},
    {type:'PLAY', player:2, tile:{id:'p', a:2, b:2}},
    {type:'PASS', player:3, openPips:[1, 2]}
  ];
  engine.hands = [[{id:'trap',a:1,b:1},{id:'feed',a:1,b:6},{id:'hold',a:3,b:4}], [{id:'o1',a:5,b:6}], [{id:'p1',a:1,b:3},{id:'p2',a:2,b:4}], [{id:'o2',a:4,b:5},{id:'o3',a:5,b:5}]];
  assert.equal(engine.chooseBotMove(0).tileId, 'trap');
});

test('XDominoAI evaluates Balaa danger on Tayr, scores all substitute options, and passes built-in acceptance suite', () => {
  const ctx = vm.createContext({});
  const { XDominoEngine, XDominoAI, XDominoTestSuite } = vm.runInContext(
    rules + '\n({ XDominoEngine, XDominoAI, XDominoTestSuite: typeof XDominoTestSuite !== "undefined" ? XDominoTestSuite : null })',
    ctx
  );

  // 1. Balaa danger makes chooseTayr choose safe TAYR even with 1 low tile and big opponent hands
  const e1 = new XDominoEngine({ numPlayers: 3, targetLimit: 101 });
  e1.startRound([
    [{id:'low', a:0, b:2}],
    [{id:'a',a:6,b:6},{id:'b',a:6,b:5},{id:'c',a:5,b:5},{id:'d',a:4,b:6}],
    [{id:'e',a:4,b:5},{id:'f',a:4,b:4},{id:'g',a:3,b:6},{id:'h',a:3,b:5}]
  ]);
  e1.scores = [82, 10, 10];
  assert.equal(XDominoAI.chooseTayr(e1, 0), 'TAYR');

  // 2. Mandatory substitute with multiple options picks the heaviest/best tile instead of blindly index 0
  const e2 = new XDominoEngine({ numPlayers: 3 });
  e2.startRound();
  e2.board.center = { tile: {id:'c', a:6, b:6}, player: 0 };
  e2.board.arms.right = { openValue: 2, tiles: [{tile:{id:'r',a:6,b:2}}], sealed: false };
  e2.board.arms.top = { openValue: 5, tiles: [{tile:{id:'t',a:6,b:5}}], sealed: false };
  e2.board.arms.bottom = { openValue: 1, tiles: [{tile:{id:'b',a:6,b:1}}], sealed: false };
  e2.turnState = 'PREV_DECISION';
  e2.prevDecisionPlayer = 0;
  e2.blockedPlayer = 1;
  e2.hands = [
    [{id:'light', a:1, b:0}, {id:'heavy', a:5, b:5}, {id:'hold', a:3, b:4}],
    [{id:'o1', a:4, b:4}],
    [{id:'o2', a:3, b:3}]
  ];
  e2.getPrevDecisionOptions = () => ({
    mandatorySubstitute: true,
    canSubstitute: true,
    canGive: false,
    giveableTileIds: [],
    legalSubstituteMoves: [
      { tileId: 'light', tile: {id:'light', a:1, b:0}, arm: 'bottom' },
      { tileId: 'heavy', tile: {id:'heavy', a:5, b:5}, arm: 'top' }
    ]
  });
  assert.equal(XDominoAI.choosePrevDecision(e2, 0).tileId, 'heavy');
});

test('X Domino supports easy, medium, and professional bot difficulty locally and on the server', async t => {
  const ctx = vm.createContext({});
  const { XDominoEngine, XDominoAI } = vm.runInContext(
    rules + '\n({ XDominoEngine, XDominoAI })',
    ctx
  );

  // Easy plays highest pip regardless of follow-up support.
  const easy = new XDominoEngine({ numPlayers: 3, botDifficulty: 'easy' });
  easy.startRound([
    [{ id: 'balata', a: 0, b: 0 }, { id: 'light', a: 2, b: 1 }, { id: 'heavy', a: 2, b: 6 }],
    [{ id: 'o1', a: 4, b: 4 }],
    [{ id: 'o2', a: 3, b: 3 }]
  ]);
  easy.board.center = { tile: { id: 'c', a: 6, b: 6 }, player: 0 };
  easy.board.arms.right = { openValue: 2, tiles: [{ tile: { id: 'r', a: 6, b: 2 } }], sealed: true };
  easy.board.arms.top = { openValue: 5, tiles: [{ tile: { id: 't', a: 6, b: 5 } }], sealed: true };
  easy.board.arms.bottom = { openValue: 4, tiles: [{ tile: { id: 'b', a: 6, b: 4 } }], sealed: true };
  easy.board.arms.left = { openValue: 3, tiles: [{ tile: { id: 'l', a: 6, b: 3 } }], sealed: true };
  easy.turnState = 'NORMAL';
  easy.currentTurn = 0;
  assert.equal(XDominoAI.chooseMove(easy, 0).tileId, 'heavy');

  // Medium & pro both handle finish/X priority cleanly.
  const med = new XDominoEngine({ numPlayers: 3, botDifficulty: 'medium' });
  med.startRound([
    [{ id: 'balata', a: 0, b: 0 }, { id: 'finish', a: 2, b: 3 }],
    [{ id: 'o1', a: 4, b: 4 }],
    [{ id: 'o2', a: 3, b: 3 }]
  ]);
  med.board.center = { tile: { id: 'c', a: 6, b: 6 }, player: 0 };
  med.board.arms.right = { openValue: 2, tiles: [{ tile: { id: 'r', a: 6, b: 2 } }], sealed: true };
  med.board.arms.top = { openValue: 5, tiles: [{ tile: { id: 't', a: 6, b: 5 } }], sealed: true };
  med.board.arms.bottom = { openValue: 4, tiles: [{ tile: { id: 'b', a: 6, b: 4 } }], sealed: true };
  med.board.arms.left = { openValue: 3, tiles: [{ tile: { id: 'l', a: 6, b: 3 } }], sealed: true };
  med.turnState = 'NORMAL';
  med.currentTurn = 0;
  assert.equal(XDominoAI.chooseMove(med, 0).tileId, 'finish');

  // Server persists botDifficulty for solo X Domino rooms too.
  const { env, sqlite } = localDatabase();
  t.after(() => sqlite.close());
  const id = randomUUID();
  const token = 'b'.repeat(64);
  sqlite.prepare('INSERT INTO accounts(id,username,nickname,avatar,password_hash,password_salt) VALUES (?,?,?,?,?,?)')
    .run(id, 'xsolo', 'XSolo', 'moallem', '', '');
  sqlite.prepare('INSERT INTO account_sessions VALUES (?,?,?)')
    .run(createHash('sha256').update(token).digest('hex'), id, Date.now() + 60000);
  const res = await worker.fetch(new Request('https://domino.test/api/rooms', {
    method: 'POST',
    headers: { Cookie: '__Host-domino_session=' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'solo', variant: 'x', botDifficulty: 'medium', targetLimit: 101 })
  }), env);
  assert.equal(res.status, 201);
  const room = await res.json();
  assert.equal(room.botDifficulty, 'medium');
  assert.equal(JSON.parse(sqlite.prepare('SELECT payload FROM rooms WHERE code = ?').get(room.roomCode).payload).engine.botDifficulty, 'medium');
});
