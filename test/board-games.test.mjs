import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import worker from '../dist/server/index.js';
import { localDatabase } from '../scripts/local-database.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
function rules() {
  const { Chess } = createRequire(import.meta.url)('../worker/vendor/chess.cjs');
  return vm.runInThisContext('(' + read('worker/board-games.js') + ')')(Chess);
}

test('chess accepts legal moves, detects mate, and stops play', () => {
  const game = rules();
  let state = game.start('chess');
  assert.equal(game.moves(state).length, 20);
  assert.equal(game.play(state, {from:'e2',to:'e5'}), null);
  for (const [from,to] of [['f2','f3'],['e7','e5'],['g2','g4'],['d8','h4']]) {
    state = game.play(state, {from,to});
  }
  assert.equal(state.winner, 1);
  assert.equal(state.reason, 'mate');
  assert.equal(game.moves(state).length, 0);
});

test('chess handles castling, promotion, en passant and repeated positions', () => {
  const game = rules();
  const setup = fen => ({...game.start('chess'),fen});
  const castle = game.play(setup('4k3/8/8/8/8/8/8/4K2R w K - 0 1'), {from:'e1',to:'g1'});
  assert.match(castle.fen, /5RK1/);
  const promote = setup('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
  assert.equal(game.moves(promote).filter(m => m.from === 'a7').length, 4);
  assert.match(game.play(promote,{from:'a7',to:'a8',promotion:'n'}).fen, /^N/);
  const ep = setup('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2');
  assert.match(game.play(ep,{from:'e5',to:'d6'}).fen, /3P4\/8/);
  let state = game.start('chess');
  for (const move of ['g1f3','g8f6','f3g1','f6g8'].concat(['g1f3','g8f6','f3g1','f6g8'])) {
    state = game.play(state, {from:move.slice(0,2),to:move.slice(2)});
  }
  assert.equal(state.winner, 'draw');
});

test('regular hits require re-entry, while mahbousa pins, covers and releases', () => {
  const game = rules();
  for (const kind of ['regular','mahbousa']) {
    const state = game.start(kind);
    assert.equal(state.points.reduce((n,p) => n+Math.abs(p), 0), 30);
    if (kind==='mahbousa') assert.deepEqual([state.points[23],state.points[0]],[15,-15]);
    state.points.fill(0);
    state.points[8]=2;
    state.points[6]=-1;
    state.points[5]=-2;
    state.dice=[2,2,2,2];
    const hit = game.play(state, {from:8,to:6});
    assert.equal(hit.points[6],1);
    assert.equal(hit.bar[1],kind==='regular'?1:0);
    if (kind==='regular') {
      const back = {...hit,turn:1,dice:[2]};
      assert.ok(game.moves(back).every(m=>m.from==='bar'));
      assert.equal(game.play(back,{from:'bar',to:1}).bar[1],0);
    } else {
      assert.equal(hit.pins[6],-1);
      const covered = game.play(hit,{from:8,to:6});
      const once = game.play(covered,{from:6,to:4});
      assert.equal(once.points[6],1);
      assert.equal(game.play(once,{from:6,to:4}).points[6],-1);
    }
  }
});

test('dice force maximum use and higher single die, legal bearing off ends the game', () => {
  const game=rules();
  const state=game.start('regular');
  state.points.fill(0);
  state.points[6]=1;
  state.points[3]=-2;
  state.dice=[1,2];
  assert.deepEqual(game.moves(state).map(m=>m.to), [4]);
  state.points[3]=0;
  state.points[4]=-2;
  assert.deepEqual(game.moves(state).map(m=>m.to), [5]);
  state.points.fill(0);
  state.points[5]=1;
  state.points[1]=1;
  state.off[0]=13;
  state.dice=[6,6];
  assert.equal(game.play(state,{from:1,to:'off'}),null);
  const one=game.play(state,{from:5,to:'off'});
  assert.equal(game.play(one,{from:1,to:'off'}).winner,0);
});

test('rolls expand doubles and skip fully blocked turns, bots submit legal moves', () => {
  const game=rules();
  for (const kind of ['chess','regular','mahbousa']) {
    let state=game.start(kind);
    if(kind!=='chess') {
      state.opening=false;
      state=game.play(state,{roll:true},()=>3);
      assert.deepEqual(state.dice,[3,3,3,3]);
      assert.equal(game.play(state,{roll:true}),null);
    }
    assert.ok(game.play(state,game.bot(state)));
  }
  const stuck=game.start('regular');
  stuck.opening=false;
  stuck.bar[0]=1;
  stuck.points.fill(-2,18);
  const skip=game.play(stuck,{roll:true},()=>1);
  assert.equal(skip.turn,1);
  assert.equal(skip.passed,true);
});

test('mutual permanent pins end in a draw while a temporary block only passes', () => {
  const game = rules();
  const state = game.start('mahbousa');
  state.opening = false;
  state.points[0] = 13;
  state.points[2] = 1;
  state.points[23] = -14;
  state.pins[0] = -1;
  state.pins[23] = 1;
  state.dice = [2];
  assert.equal(game.play(state,{from:2,to:0}).winner,'draw');
  state.pins[23] = 0;
  state.points[8] = 1;
  assert.equal(game.play(state,{from:2,to:0}).winner,null);
});

test('private two-player rooms isolate seats, reject stale or illegal moves and resume by key', async () => {
  const {env}=localDatabase();
  const keys=Array.from({length:3},()=>crypto.randomUUID());
  let path='/api/boards';
  async function call(seat,body,status=200) {
    const res=await worker.fetch(new Request('https://play.x-domino.com'+path,{
      headers:{'Content-Type':'application/json','X-Player-Key':keys[seat]},
      method:body?'POST':'GET',body:body&&JSON.stringify(body)
    }),env);
    assert.equal(res.status,status);
    return res.json();
  }
  for (const kind of ['chess','regular','mahbousa']) {
    path='/api/boards';
    const room=await call(0,{action:'create',kind});
    path+='/'+room.code;
    const guest=await call(1,{action:'join'});
    assert.equal(guest.seat,1);
    assert.equal(guest.state.kind,kind);
    assert.ok(!('players' in guest));
    await call(2,undefined,403);
    await call(2,{action:'join'},409);
    const move={action:'play',revision:guest.revision,move:kind==='chess'?{from:'e2',to:'e4'}:{roll:true,dice:[6,6]}};
    await call(1,move,409);
    await call(0,{...move,move:{from:'e2',to:'e8'}},400);
    const result=await call(0,move);
    await call(0,move,409);
    assert.deepEqual((await call(1)).state,result.state);
    if(kind!=='chess') assert.notEqual(result.state.roll[0],result.state.roll[1]);
    const ended=await call(1,{action:'resign',revision:result.revision});
    assert.equal(ended.state.winner,0);
    assert.equal((await call(0)).state.reason,'resign');
  }
});

test('the three-game entrance and original domino home ship together',async()=>{
  const html=await (await worker.fetch(new Request('https://play.x-domino.com/'))).text();
  assert.match(html,/id="game-hall"/);
  assert.match(html,/id="club-home"/);
  const js=read('dist/public'+html.match(/src="(\/assets\/game\.[a-f0-9]+\.js)"/)[1]);
  for (const id of ['domino','chess','regular','mahbousa','bot','local','online']) assert.ok(js.includes('data-game="'+id+'"')||js.includes('data-mode="'+id+'"'));
});
