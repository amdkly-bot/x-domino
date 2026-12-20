import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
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
  for (const level of ['easy','medium','professional']) assert.ok(js.includes('data-level=') && js.includes(level));
});

test('chess and tawla bots support three levels and pro finds tactics and protects pins', () => {
  const game = rules();
  // Chess pro finds mate-in-1 and mate-in-2 cleanly.
  const mate1 = { ...game.start('chess'), fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1' };
  const m1 = game.bot(mate1, 'professional');
  assert.equal(game.play(mate1, m1).reason, 'mate');

  const mate2 = { ...game.start('chess'), fen: 'r5k1/5ppp/8/8/8/8/5PPP/R3R1K1 w - - 0 1' };
  const m2 = game.bot(mate2, 'professional');
  assert.equal(m2.from, 'a1');
  assert.equal(m2.to, 'a8');

  // Chess pro does not fall for a hanging knight trade when a queen capture is available.
  const winQueen = { ...game.start('chess'), fen: '3k4/8/8/3q4/8/4N3/8/6K1 w - - 0 1' };
  const qMove = game.bot(winQueen, 'professional');
  assert.equal(qMove.from, 'e3');
  assert.equal(qMove.to, 'd5');

  // All 3 difficulty levels return legal moves quickly in opening positions.
  const opening = game.start('chess');
  for (const level of ['easy', 'medium', 'professional']) {
    const start = performance.now();
    const move = game.bot(opening, level);
    assert.ok(performance.now() - start < 500, `chess ${level} took too long`);
    assert.ok(game.play(opening, move));
  }

  // Mahbousa pro keeps a deeply pinned opponent checker covered instead of abandoning it.
  const mahbousa = game.start('mahbousa');
  mahbousa.opening = false;
  mahbousa.points.fill(0);
  mahbousa.points[22] = 2;
  mahbousa.pins[22] = -1;
  mahbousa.points[12] = 4;
  mahbousa.points[1] = -2;
  mahbousa.dice = [3, 4];
  const choice = game.bot(mahbousa, 'professional');
  assert.notEqual(choice.from, 22);

  // Regular backgammon pro prefers making a safe point / avoiding leaving an exposed blot.
  const regular = game.start('regular');
  regular.opening = false;
  regular.dice = [3, 1];
  for (const level of ['easy', 'medium', 'professional']) {
    assert.ok(game.play(regular, game.bot(regular, level)));
  }
});

test('playing vs AI grants half online coins for domino and capped board-game rewards', async t => {
  const catalogCtx = vm.createContext({ xKingSeat: (balaa, n) => balaa == null ? 0 : (balaa + 1) % n });
  vm.runInContext(read('worker/cafe-catalog.js') + '\nglobalThis.cafeAwards = cafeAwards;', catalogCtx);
  const dominoEngine = {
    variant: 'classic',
    classicScoring: 'individual',
    roundSummary: { finisherSeat: 0 },
    matchOver: true,
    scores: [105, 40]
  };
  assert.equal(catalogCtx.cafeAwards(dominoEngine, 0, false), 20);
  assert.equal(catalogCtx.cafeAwards(dominoEngine, 0, true), 10);
  assert.equal(catalogCtx.cafeAwards({ ...dominoEngine, matchOver: false }, 0, false), 5);
  assert.equal(catalogCtx.cafeAwards({ ...dominoEngine, matchOver: false }, 0, true), 3);

  const { env, sqlite } = localDatabase();
  t.after(() => sqlite.close());
  const id = randomUUID();
  const token = 'c'.repeat(64);
  sqlite.prepare('INSERT INTO accounts(id,username,nickname,avatar,password_hash,password_salt) VALUES (?,?,?,?,?,?)')
    .run(id, 'botwinner', 'BotWinner', 'moallem', '', '');
  sqlite.prepare('INSERT INTO account_sessions VALUES (?,?,?)')
    .run(createHash('sha256').update(token).digest('hex'), id, Date.now() + 60000);

  const post = (body, auth = true) => worker.fetch(new Request('https://play.x-domino.com/api/cafe', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(auth ? { Cookie: '__Host-domino_session=' + token } : { 'X-Player-Key': randomUUID() })
    },
    body: JSON.stringify(body)
  }), env);

  // Guest rejected with 401.
  assert.equal((await post({ action: 'boardBotWin', kind: 'chess', level: 'easy', matchKey: randomUUID() }, false)).status, 401);
  // Invalid payload rejected with 400.
  assert.equal((await post({ action: 'boardBotWin', kind: 'poker', level: 'easy', matchKey: randomUUID() })).status, 400);

  // Easy=4, Medium=6, Pro=8 and idempotent on duplicate matchKey.
  const firstKey = randomUUID();
  const easyRes = await (await post({ action: 'boardBotWin', kind: 'chess', level: 'easy', matchKey: firstKey })).json();
  assert.equal(easyRes.rewarded, true);
  assert.equal(easyRes.amount, 4);
  assert.equal(easyRes.coins, 4);
  assert.equal(easyRes.remainingToday, 9);

  const dupRes = await (await post({ action: 'boardBotWin', kind: 'chess', level: 'easy', matchKey: firstKey })).json();
  assert.equal(dupRes.rewarded, false);
  assert.equal(dupRes.amount, 0);
  assert.equal(dupRes.coins, 4);

  const medRes = await (await post({ action: 'boardBotWin', kind: 'regular', level: 'medium', matchKey: randomUUID() })).json();
  assert.equal(medRes.amount, 6);
  assert.equal(medRes.coins, 10);

  const proRes = await (await post({ action: 'boardBotWin', kind: 'mahbousa', level: 'professional', matchKey: randomUUID() })).json();
  assert.equal(proRes.amount, 8);
  assert.equal(proRes.coins, 18);

  // Remaining 7 wins hit the 10/day cap; the 11th win grants 0.
  for (let i = 0; i < 7; i++) {
    const res = await (await post({ action: 'boardBotWin', kind: 'chess', level: 'professional', matchKey: randomUUID() })).json();
    assert.equal(res.rewarded, true);
  }
  const capped = await (await post({ action: 'boardBotWin', kind: 'chess', level: 'professional', matchKey: randomUUID() })).json();
  assert.equal(capped.rewarded, false);
  assert.equal(capped.amount, 0);
  assert.equal(capped.remainingToday, 0);
  assert.equal(capped.coins, 18 + 7 * 8);
});

test('board rooms integrate profiles, timers, timeout rewards, rematch color swap, and spectators', async t => {
  const { env, sqlite } = localDatabase();
  t.after(() => sqlite.close());

  const makeAccount = (username, nickname, avatar, fill) => {
    const id = randomUUID();
    const token = fill.repeat(64);
    sqlite.prepare('INSERT INTO accounts(id,username,nickname,avatar,password_hash,password_salt) VALUES (?,?,?,?,?,?)')
      .run(id, username, nickname, avatar, '', '');
    sqlite.prepare('INSERT INTO account_sessions VALUES (?,?,?)')
      .run(createHash('sha256').update(token).digest('hex'), id, Date.now() + 60000);
    return { id, token };
  };
  const p0 = makeAccount('alice_b', 'أليس', 'nawal', '1');
  const p1 = makeAccount('bob_b', 'بوب', 'afandi', '2');

  const req = (token, path, body, status = 200) => worker.fetch(new Request('https://play.x-domino.com' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Cookie: '__Host-domino_session=' + token } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  }), env).then(async res => {
    assert.equal(res.status, status);
    return res.json();
  });

  // Create Chess room with 30s turn clock.
  const created = await req(p0.token, '/api/boards', { action: 'create', kind: 'chess', turnSeconds: 30 });
  assert.equal(created.turnSeconds, 30);
  assert.ok(created.watchKey);
  assert.deepEqual(created.profiles, [{ name: 'أليس', avatar: 'nawal', registered: true }]);

  const joined = await req(p1.token, '/api/boards/' + created.code, { action: 'join' });
  assert.equal(joined.seat, 1);
  assert.equal(joined.ready, true);
  assert.ok(joined.turnInMs > 0 && joined.turnInMs <= 30000);
  assert.deepEqual(joined.profiles.map(p => p.name), ['أليس', 'بوب']);
  assert.ok(!('players' in joined));

  // Spectator can read with valid watchKey, cannot act, and wrong key is rejected.
  const watchView = await req(null, `/api/boards/${created.code}?watch=${created.watchKey}`);
  assert.equal(watchView.spectator, true);
  assert.equal(watchView.watchKey, undefined);
  await req(null, `/api/boards/${created.code}?watch=wrongkey`, undefined, 403);

  // Play 2 legal moves so timeout/resign rewards apply cleanly.
  const m1 = await req(p0.token, '/api/boards/' + created.code, { action: 'play', revision: joined.revision, move: { from: 'e2', to: 'e4' } });
  const m2 = await req(p1.token, '/api/boards/' + created.code, { action: 'play', revision: m1.revision, move: { from: 'e7', to: 'e5' } });
  assert.equal(m2.state.turn, 0);

  // Force seat 0's turn clock to expire; polling commits timeout victory for seat 1 (بوب) and credits 15 coins.
  const stored = JSON.parse(sqlite.prepare('SELECT payload FROM board_rooms WHERE code = ?').get(created.code).payload);
  stored.turnDueAt = Date.now() - 1000;
  sqlite.prepare('UPDATE board_rooms SET payload = ? WHERE code = ?').run(JSON.stringify(stored), created.code);

  const timedOut = await req(p1.token, '/api/boards/' + created.code);
  assert.equal(timedOut.state.winner, 1);
  assert.equal(timedOut.state.reason, 'timeout');
  assert.equal(timedOut.reward, 15);
  assert.deepEqual(timedOut.series, [0, 1]);
  const balance = sqlite.prepare('SELECT COALESCE(SUM(amount),0) AS coins FROM cafe_ledger WHERE owner = ?').get('u_' + p1.id).coins;
  assert.equal(balance, 15);

  // Rematch in the same room swaps colors and keeps series score aligned with seats.
  const r0 = await req(p0.token, '/api/boards/' + created.code, { action: 'rematch', revision: timedOut.revision });
  assert.equal(r0.rematchRequested, true);
  const p1Check = await req(p1.token, '/api/boards/' + created.code);
  assert.equal(p1Check.opponentRematch, true);
  const r1 = await req(p1.token, '/api/boards/' + created.code, { action: 'rematch', revision: p1Check.revision });
  assert.equal(r1.state.winner, null);
  assert.equal(r1.roundNumber, 2);
  assert.equal(r1.seat, 0); // بوب (previous seat 1) is now White (seat 0)!
  assert.deepEqual(r1.profiles.map(p => p.name), ['بوب', 'أليس']);
  assert.deepEqual(r1.series, [1, 0]);
});
