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

test('Classic room votes before every multiplayer match, breaks ties by creator and expires', async t => {
  const {env, sqlite} = localDatabase();
  t.after(() => sqlite.close());
  const players = Array.from({length:3}, () => randomUUID());
  const request = async (i, code, body) => {
    const response = await worker.fetch(new Request('https://domino.test/api/rooms' + (code ? '/' + code : ''), {
      method: body ? 'POST' : 'GET',
      headers: {'X-Player-Key':players[i], 'Content-Type':'application/json'},
      body: body && JSON.stringify(body)
    }), env);
    return {status:response.status, ...(await response.json())};
  };
  const {roomCode:code} = await request(0, '', {action:'create',variant:'classic'});
  await request(1, code, {action:'join'});
  for (const i of [0,1]) await request(i, code, {action:'lobbyReady',ready:true});
  const first = await request(0, code, {action:'start',gameRevision:0});
  assert.equal(first.engineState, null);
  assert.equal(first.classicVote.total, 2);
  assert.equal((await request(2, code, {action:'join'})).status, 409);
  const cast = (i, poll, choice) => request(i, code, {action:'classicVote',voteId:poll.id,choice});
  assert.equal((await cast(0, first.classicVote, 'pairs')).classicVote.choice, 'pairs');
  assert.equal((await cast(0, first.classicVote, 'individual')).status, 409);
  assert.equal((await request(1, code)).classicVote.choice, null);
  const started = await cast(1, first.classicVote, 'individual');
  assert.equal(started.engineState.classicScoring, 'pairs');
  assert.equal(started.engineState.roundNumber, 1);
  assert.equal(started.classicVote, null);
  const edit = change => {
    const {payload} = sqlite.prepare('SELECT payload FROM rooms WHERE code=?').get(code);
    const room = JSON.parse(payload);
    change(room);
    sqlite.prepare('UPDATE rooms SET payload=? WHERE code=?').run(JSON.stringify(room),code);
  };
  edit(room => {
    room.engine.matchOver = true;
    room.engine.turnState = 'ROUND_OVER';
    room.roundReadyAt = Date.now() - 1;
  });
  for (const i of [0,1]) await request(i, code, {action:'next',roundKey:started.roundKey});
  const rematch = await request(0, code);
  assert.notEqual(rematch.classicVote.id, first.classicVote.id);
  assert.equal(rematch.engineState.matchOver, true);
  assert.equal((await cast(0, first.classicVote, 'pairs')).status, 409);
  edit(room => { room.classicVote.endsAt = Date.now() - 1; });
  const timed = await request(0, code);
  assert.equal(timed.classicVote, null);
  assert.equal(timed.engineState.classicScoring, 'individual');
  assert.equal(timed.engineState.matchOver, false);

  const {roomCode:soloCode} = await request(2, '', {action:'create',variant:'classic'});
  await request(2, soloCode, {action:'lobbyReady',ready:true});
  const solo = await request(2, soloCode, {action:'start',gameRevision:0});
  assert.equal(solo.classicVote, null);
  assert.equal(solo.engineState.classicScoring, 'individual');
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
  assert.equal(engine.targetLimit,51);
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
  const {body: room} = await players[0]('', {action:'createPublic', variant:'fives', targetLimit:151, turnSeconds:40});
  assert.equal(room.variant, 'fives');
  assert.equal(room.targetLimit, 51);
  assert.equal(room.turnSeconds, 40);
  const classic = await client()('', {action:'quickJoin', variant:'classic'});
  assert.equal(classic.body.quickJoin, 'empty');
  const path = '/' + room.roomCode;
  for (const member of players.slice(1)) assert.equal((await member(path, {action:'join'})).body.variant, 'fives');
  for (const member of players) assert.equal((await member(path, {action:'lobbyReady', ready:true})).status, 200);
  const {body: started} = await players[0](path, {action:'start', gameRevision:0});
  assert.equal(started.engineState.variant, 'fives');
  assert.equal(started.engineState.targetLimit, 51);
  assert.equal(started.turnSeconds, 40);
  assert.ok(started.timerEndsAt - started.serverNow > 39000);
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
  assert.deepEqual([...engine.getLegalMovesForPlayer(2)].map(move=>move.tileId),['small-double','large-double']);
  engine.hands[2] = [tile('small',1,2),tile('mixed',5,6)];
  assert.deepEqual([...engine.getLegalMovesForPlayer(2)].map(move=>move.tileId),['small','mixed']);
});

test('reaching 51 waits for a player to empty their hand before deciding the match', () => {
  const engine = createEngine({variant:'fives'});
  engine.startRound();
  engine.board.center = {tile:{a:6,b:6},player:0};
  for (const arm of Object.values(engine.board.arms)) {
    arm.openValue = 5;
    arm.tiles = [{isDouble:false}];
  }
  engine.turnState = 'NORMAL';
  engine.currentTurn = 1;
  engine.scores[1] = 46;
  engine.hands[1] = [{id:'double',a:5,b:5},{id:'spare',a:0,b:1}];
  engine.hands[2] = [{id:'last-five',a:0,b:5}];
  assert.equal(engine.playTile(1,'double','left').ok,true);
  assert.equal(engine.scores[1],51);
  assert.equal(engine.hands[1].length,1);
  assert.equal(engine.turnState,'NORMAL');
  assert.equal(engine.matchOver,false);
  assert.equal(engine.currentTurn,2);
  assert.equal(engine.playTile(2,'last-five','right').ok,true);
  assert.equal(engine.roundSummary.finisherSeat,2);
  assert.equal(engine.matchOver,true);
  assert.equal(engine.scores[1],51);
});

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

test('a blocked American round ends without a winner or match finish', () => {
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
  assert.equal(engine.matchOver,false);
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

test('training rooms retain the requested bot difficulty in the engine', async t => {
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
    body:JSON.stringify({action:'solo',variant:'fives',botDifficulty:'easy'})
  }),env);
  assert.equal(response.status, 201);
  const room = await response.json();
  assert.equal(room.botDifficulty, 'easy');
  assert.equal(JSON.parse(sqlite.prepare('SELECT payload FROM rooms').get().payload).engine.botDifficulty, 'easy');
});
