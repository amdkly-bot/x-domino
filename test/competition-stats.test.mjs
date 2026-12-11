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
  const {leaderboard,challenges} = await call('lobby?variant=classic');
  assert.deepEqual(leaderboard.map(row=>[row.nickname,row.levelPoints]),[['alice',8],['bob',2]]);
  assert.deepEqual(Object.fromEntries(challenges.map(row=>[row.id,row.rawProgress])),{play_1:6,win_1:4,points_15:16,online_1:3});
  const {players} = await call('friends');
  assert.deepEqual(players.map(row=>[row.nickname,row.levelPoints]),[['alice',16],['bob',2]]);
  const receipts = await Promise.all([call('lobby',{action:'claimDaily',challengeId:'points_15'}),call('lobby',{action:'claimDaily',challengeId:'points_15'})]);
  assert.deepEqual(receipts.map(row=>row.wallet.coins),[25,25]);
});
