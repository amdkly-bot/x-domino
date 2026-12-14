import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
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
