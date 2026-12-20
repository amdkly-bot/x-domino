import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash, randomBytes, randomUUID} from 'node:crypto';
import test from 'node:test';
import worker from '../dist/server/index.js';
import {localDatabase} from '../scripts/local-database.mjs';

test('all three variants count toward progress while only ranked online results count toward ranking', async t => {
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,11,11,12)});
  const {env,sqlite} = localDatabase();
  t.after(() => sqlite.close());
  const addAccount = sqlite.prepare('INSERT INTO accounts(id,username,nickname,avatar,password_hash,password_salt) VALUES (?,?,?,?,?,?)');
  for (const id of ['alice','bob','solo']) addAccount.run(id,id,id,'moallem','','');
  sqlite.prepare('INSERT INTO friendships(owner_id,friend_id,created_at) VALUES (?,?,?)').run('alice','bob',Date.now());
  const result = sqlite.prepare('INSERT INTO match_results (account_id,match_id,place,level_points,finished_at,variant) VALUES (?,?,?,?,?,?)');
  const detail = sqlite.prepare('INSERT INTO match_details VALUES (?,?,?,?,?,?)');
  const seed = (user,id,variant,place,points,mode,ranked=0) => {
    result.run(user,id,place,points,Date.now()-10,variant);
    if (mode) detail.run(user,id,mode,ranked,51,variant==='fives'?51:101);
  };
  seed('alice','x-classified','x',4,0,'online',1);
  seed('alice','classic-win','classic',1,8,'online',1);
  seed('alice','fives-win','fives',1,8,'online',1);
  seed('alice','practice-win','classic',1,30,'solo');
  seed('alice','old-win','x',1,20,null);
  seed('alice','false-ranked-solo','fives',1,25,'solo',1);
  seed('alice','fives-last','fives',4,0,'online',0);
  seed('bob','practice-win','classic',1,100,'solo');
  seed('bob','competitive-loss','classic',2,2,'online',1);
  seed('solo','practice-win','classic',1,100,'solo');
  const token = randomBytes(32).toString('hex');
  sqlite.prepare('INSERT INTO account_sessions VALUES (?,?,?)').run(createHash('sha256').update(token).digest('hex'),'alice',Date.now()+600000);
  const call = async (path,body) => {
    const response = await worker.fetch(new Request('https://domino.test/api/'+path,{
      method:body?'POST':'GET',headers:{Cookie:'__Host-domino_session='+token,'Content-Type':'application/json'},body:body&&JSON.stringify(body)
    }),env);
    assert.equal(response.status,200);
    return response.json();
  };
  const {account} = await call('account');
  assert.equal(account.matches,7);
  assert.equal(account.wins,5);
  assert.equal(account.level,3);
  assert.equal(account.levelPoints,16);
  assert.equal(account.byVariant.find(row=>row.variant==='fives').soloMatches,1);
  const {history} = await call('account?history=1');
  assert.ok(history.recent.some(row=>row.variant==='x'&&row.mode==='unknown'&&row.ranked===0));
  assert.ok(history.totals.some(row=>row.variant==='fives'&&row.balaa===0));
  sqlite.prepare('INSERT INTO daily_skill_events(account_id,day_key,skill,ref_id) VALUES (?,?,?,?)')
    .run('alice', '2026-12-11', 'clean_x', 'clean-match-1');
  const {leaderboard,challenges,dailyChest,resetsAt} = await call('lobby?variant=classic');
  assert.deepEqual(leaderboard.map(row=>[row.nickname,row.levelPoints]),[['alice',8],['bob',2]]);
  assert.deepEqual(Object.fromEntries(challenges.map(row=>[row.id,row.rawProgress])),{
    play_1:6, points_15:16, online_1:3, mode_fives:3, skill_clean_x:1
  });
  assert.equal(dailyChest.completed, true);
  assert.equal(dailyChest.progress, 4);
  assert.equal(dailyChest.reward, 40);
  assert.equal(resetsAt, Date.UTC(2026,11,12));
  const {players} = await call('friends');
  assert.deepEqual(players.map(row=>[row.nickname,row.levelPoints]),[['alice',16],['bob',2]]);
  const receipts = await Promise.all([call('lobby',{action:'claimDaily',challengeId:'points_15'}),call('lobby',{action:'claimDaily',challengeId:'points_15'})]);
  assert.deepEqual(receipts.map(row=>row.wallet.coins),[25,25]);
  const bulk = await call('lobby',{action:'claimAllDaily'});
  // Remaining: play_1 (10) + online_1 (25) + mode_fives (20) + skill_clean_x (40) + daily_chest (40) = 135; total = 25 + 135 = 160
  assert.equal(bulk.claimedCoins, 135);
  assert.equal(bulk.wallet.coins, 160);
  assert.equal(bulk.dailyChest.claimed, true);
});

test('leaderboard seasons count only ranked games inside UTC calendar periods and expose safe profiles', async t => {
  const now = Date.UTC(2026,11,11,12);
  t.mock.timers.enable({apis:['Date'],now});
  const {sqlite,env} = localDatabase();
  t.after(() => sqlite.close());
  const alice = 'f0000000-0000-4000-8000-000000000001';
  const bob = 'f0000000-0000-4000-8000-000000000002';
  const solo = 'f0000000-0000-4000-8000-000000000003';
  const add = sqlite.prepare('INSERT INTO accounts(id,username,nickname,avatar,password_hash,password_salt) VALUES (?,?,?,?,?,?)');
  for (const [id,name] of [[alice,'alice'],[bob,'bob'],[solo,'solo']]) add.run(id,name,name.toUpperCase(),'moallem','private','private');
  const result = sqlite.prepare('INSERT INTO match_results VALUES (?,?,?,?,?,?)');
  const details = sqlite.prepare('INSERT INTO match_details VALUES (?,?,?,?,?,?)');
  const seed = (id, match, when, points, mode='online', variant='classic') => {
    result.run(id,match,1,points,when,variant);
    details.run(id,match,mode,1,100,101);
  };
  seed(bob,'old',Date.UTC(2026,10,30,23,59,59,999),40);
  seed(bob,'month-start',Date.UTC(2026,11,1),9);
  seed(bob,'pre-week',Date.UTC(2026,11,6,23,59,59,999),3);
  seed(bob,'week-start',Date.UTC(2026,11,7),5);
  seed(bob,'future',now+1,100);
  seed(bob,'other-mode',now,80,'online','x');
  seed(solo,'training-only',now,90,'solo');
  const session = randomBytes(32).toString('hex');
  sqlite.prepare('INSERT INTO account_sessions VALUES (?,?,?)').run(createHash('sha256').update(session).digest('hex'),alice,now+60000);
  const call = (path, body, signedIn=true) => worker.fetch(new Request('https://domino.test/api/'+path,{
    method:body?'POST':'GET',
    headers:{'Content-Type':'application/json',Cookie:signedIn?'__Host-domino_session='+session:''},
    body:body&&JSON.stringify(body)
  }),env);
  for (const [season, points] of [['all',57],['weekly',5],['monthly',17]]) {
    const {leaderboard} = await (await call('lobby?variant=classic&season='+season)).json();
    assert.deepEqual(leaderboard.map(row=>[row.uid,row.levelPoints]),[['u_'+bob,points]]);
    assert.equal(Object.hasOwn(leaderboard[0],'username'),false);
  }
  const profile = await call('lobby?variant=classic&profile=u_'+bob, undefined, false);
  assert.equal(profile.status,200);
  const {player} = await profile.json();
  assert.equal(player.nickname,'BOB');
  assert.equal(player.matches,4);
  assert.equal(player.levelPoints,57);
  assert.equal(Object.hasOwn(player,'username'),false);
  assert.equal(Object.hasOwn(player,'password_hash'),false);
  assert.equal((await call('lobby?variant=classic&profile=u_'+solo)).status,404);
  assert.equal((await call('friends',{action:'requestRanked',uid:'u_'+bob,variant:'classic'},false)).status,401);
  assert.equal((await call('friends',{action:'requestRanked',uid:'u_'+solo,variant:'classic'})).status,404);
  const added = await call('friends',{action:'requestRanked',uid:'u_'+bob,variant:'classic'});
  assert.equal(added.status,200);
  assert.equal((await added.json()).status,'sent');
  assert.equal(sqlite.prepare('SELECT count(*) AS count FROM friend_requests').get().count,1);
});

test('the additional D1 indexes can be applied twice and cover the new lookup paths', t => {
  const {sqlite} = localDatabase();
  t.after(() => sqlite.close());
  const routes = [
    ['game_invites','game_invites_recipient_expiry',['recipient_id','expires_at']],
    ['game_invites','game_invites_room',['room_code']],
    ['game_invites','game_invites_sender',['sender_id']],
    ['account_sessions','account_sessions_account',['account_id']],
    ['match_results','match_results_variant_finished',['variant','finished_at']],
    ['match_results','match_results_account_finished',['account_id','finished_at']]
  ];
  for (const [table,index,columns] of routes) {
    assert.ok(sqlite.prepare('SELECT name FROM pragma_index_list(?) WHERE name = ?').get(table,index),index);
    assert.deepEqual(sqlite.prepare('SELECT name FROM pragma_index_info(?) ORDER BY seqno').all(index).map(row=>row.name),columns);
  }
  const migration = readFileSync(new URL('../drizzle/0014_competition_indexes.sql',import.meta.url),'utf8');
  sqlite.exec(migration);
});

test('daily login streak escalates across days, prevents duplicate claims, and resets after a missed day', async t => {
  const { env, sqlite } = localDatabase();
  t.after(() => sqlite.close());
  const id = randomUUID();
  const token = 'd'.repeat(64);
  sqlite.prepare('INSERT INTO accounts(id,username,nickname,avatar,password_hash,password_salt) VALUES (?,?,?,?,?,?)')
    .run(id, 'streaker', 'Streaker', 'moallem', '', '');
  sqlite.prepare('INSERT INTO account_sessions VALUES (?,?,?)')
    .run(createHash('sha256').update(token).digest('hex'), id, Date.now() + 60000);

  const req = (method, body, auth = true) => worker.fetch(new Request('https://play.x-domino.com/api/lobby', {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(auth ? { Cookie: '__Host-domino_session=' + token } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  }), env);

  assert.equal((await req('POST', { action: 'claimStreak' }, false)).status, 401);

  const day1 = await (await req('POST', { action: 'claimStreak' })).json();
  assert.equal(day1.claimedCoins, 5);
  assert.equal(day1.dailyStreak.streakDay, 1);
  assert.equal(day1.dailyStreak.claimedToday, true);
  assert.equal(day1.wallet.coins, 5);

  // Duplicate claim on the same day is rejected.
  assert.equal((await req('POST', { action: 'claimStreak' })).status, 409);

  // Simulate yesterday claim -> Day 2 gives +10 coins.
  const todayStart = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
  const yesterdayKey = new Date(todayStart - 86400000).toISOString().slice(0, 10);
  const twoDaysAgoKey = new Date(todayStart - 2 * 86400000).toISOString().slice(0, 10);
  const todayKey = new Date(todayStart).toISOString().slice(0, 10);
  sqlite.prepare('DELETE FROM cafe_ledger WHERE owner = ? AND receipt = ?').run('u_' + id, 'streak:' + todayKey);
  sqlite.prepare('UPDATE login_streaks SET current_day = 1, last_day_key = ? WHERE account_id = ?').run(yesterdayKey, id);
  const day2 = await (await req('POST', { action: 'claimStreak' })).json();
  assert.equal(day2.claimedCoins, 10);
  assert.equal(day2.dailyStreak.streakDay, 2);

  // Simulate missed day -> resets to Day 1 (+5 coins).
  sqlite.prepare('DELETE FROM cafe_ledger WHERE owner = ? AND receipt = ?').run('u_' + id, 'streak:' + todayKey);
  sqlite.prepare('UPDATE login_streaks SET current_day = 4, last_day_key = ? WHERE account_id = ?').run(twoDaysAgoKey, id);
  const reset = await (await req('POST', { action: 'claimStreak' })).json();
  assert.equal(reset.claimedCoins, 5);
  assert.equal(reset.dailyStreak.streakDay, 1);
});

test('ranked match completion updates Elo ratings and exposes tier badges in leaderboard and profile', async t => {
  const { env, sqlite } = localDatabase();
  t.after(() => sqlite.close());
  const makePlayer = (username, nickname, fill) => {
    const id = randomUUID();
    const token = fill.repeat(64);
    sqlite.prepare('INSERT INTO accounts(id,username,nickname,avatar,password_hash,password_salt) VALUES (?,?,?,?,?,?)')
      .run(id, username, nickname, 'moallem', '', '');
    sqlite.prepare('INSERT INTO account_sessions VALUES (?,?,?)')
      .run(createHash('sha256').update(token).digest('hex'), id, Date.now() + 60000);
    return { id, token };
  };
  const winner = makePlayer('elo_win', 'WinMaster', 'e');
  const loser = makePlayer('elo_lose', 'LoseChallenger', 'f');

  const api = (token, path, body) => worker.fetch(new Request('https://play.x-domino.com' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Cookie: '__Host-domino_session=' + token },
    body: body ? JSON.stringify(body) : undefined
  }), env).then(res => res.json());

  const created = await api(winner.token, '/api/rooms', { action: 'create', variant: 'classic', classicScoring: 'individual', targetLimit: 101 });
  const joined = await api(loser.token, '/api/rooms/' + created.roomCode, { action: 'join' });
  await api(winner.token, '/api/rooms/' + created.roomCode, { action: 'lobbyReady', ready: true });
  await api(loser.token, '/api/rooms/' + created.roomCode, { action: 'lobbyReady', ready: true });
  await api(winner.token, '/api/rooms/' + created.roomCode, { action: 'start', gameRevision: 0 });

  // Finish the match quickly by giving seat 0 a 1-tile winning play.
  const stored = JSON.parse(sqlite.prepare('SELECT payload FROM rooms WHERE code = ?').get(created.roomCode).payload);
  stored.engine.board.center = { tile: { id: 'c', a: 6, b: 6 }, player: 0 };
  stored.engine.board.arms.left = { openValue: 6, tiles: [], sealed: true };
  stored.engine.board.arms.right = { openValue: 6, tiles: [], sealed: true };
  stored.engine.board.arms.top = { openValue: 6, tiles: [], sealed: true };
  stored.engine.board.arms.bottom = { openValue: 6, tiles: [], sealed: true };
  stored.engine.hands = [[{ id: 'win_tile', a: 6, b: 5 }], [{ id: 'opp_tile', a: 4, b: 3 }]];
  stored.engine.scores = [100, 10];
  stored.engine.currentTurn = 0;
  stored.engine.turnState = 'NORMAL';
  sqlite.prepare('UPDATE rooms SET payload = ? WHERE code = ?').run(JSON.stringify(stored), created.roomCode);

  const finished = await api(winner.token, '/api/rooms/' + created.roomCode, {
    action: 'play',
    roomId: created.roomCode,
    roundNumber: stored.engine.roundNumber,
    turnVersion: stored.gameRevision,
    moveId: randomUUID(),
    tileId: 'win_tile',
    arm: 'right'
  });
  assert.equal(finished.engineState.matchOver, true);

  const wRating = sqlite.prepare('SELECT rating, peak_rating, ranked_games FROM player_ratings WHERE account_id = ? AND variant = ?').get(winner.id, 'classic');
  const lRating = sqlite.prepare('SELECT rating, ranked_games FROM player_ratings WHERE account_id = ? AND variant = ?').get(loser.id, 'classic');
  assert.ok(wRating.rating > 1000, `expected winner rating > 1000, got ${wRating.rating}`);
  assert.equal(wRating.peak_rating, wRating.rating);
  assert.equal(wRating.ranked_games, 1);
  assert.ok(lRating.rating < 1000, `expected loser rating < 1000, got ${lRating.rating}`);
  assert.equal(lRating.ranked_games, 1);

  const lobby = await api(winner.token, '/api/lobby?variant=classic&season=all');
  const winEntry = lobby.leaderboard.find(row => row.mine);
  assert.equal(winEntry.rating, wRating.rating);
  assert.ok(winEntry.tier?.ar && winEntry.tier?.en);

  const prof = await api(winner.token, '/api/lobby?variant=classic&profile=u_' + winner.id);
  assert.equal(prof.player.rating, wRating.rating);
  assert.equal(prof.player.peakRating, wRating.rating);
  assert.ok(prof.player.tier?.icon);

  // Verify Phase 4 UI anchors are shipped in the built HTML/JS.
  const html = await (await worker.fetch(new Request('https://play.x-domino.com/'))).text();
  for (const id of ['club-challenges-streak', 'match-summary-bar', 'x-quick-tutorial']) {
    assert.ok(html.includes(id), `missing UI element ${id}`);
  }
});
