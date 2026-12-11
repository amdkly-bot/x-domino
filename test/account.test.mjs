import assert from 'node:assert/strict';
import { createHash, createHmac, pbkdf2Sync } from 'node:crypto';
import test from 'node:test';
import worker from '../dist/server/index.js';
import { localDatabase } from '../scripts/local-database.mjs';

function fixture(t) {
  const { env, sqlite } = localDatabase();
  t.after(() => sqlite.close());
  env.DOMINO_PUBLIC_ORIGIN = 'https://play.x-domino.com';
  const requestOrigin = 'https://request.example.test';
  function client(cookie = '') {
    return async (action = null, body = {}, path = '/api/account') => {
      const headers = { Cookie: cookie, Origin: requestOrigin, 'Content-Type': 'application/json' };
      const jobs = [];
      const response = await worker.fetch(new Request(requestOrigin + path, {
        method: action ? 'POST' : 'GET', headers,
        body: action ? JSON.stringify({ ...body, action }) : undefined
      }), env, { waitUntil(job) { jobs.push(job); } });
      await Promise.all(jobs);
      const issued = response.headers.get('Set-Cookie');
      if (issued) cookie = issued.split(';')[0];
      return { status: response.status, data: await response.json(), issued };
    };
  }
  return { client, env, sqlite };
}

const credentials = { username: 'Regular_Player', password: '12345678', passwordConfirm: '12345678' };

test('registration and sign-in require only username and password, with eight characters for new passwords', async t => {
  const { client, sqlite } = fixture(t);
  const player = client();
  const short = await player('register', { ...credentials, password: '1234567', passwordConfirm: '1234567' });
  assert.equal(short.status, 400);
  assert.equal(short.data.code, 'PASSWORD_LENGTH');
  assert.equal((await player('register', { ...credentials, passwordConfirm: '87654321' })).status, 400);
  const registered = await player('register', credentials);
  assert.equal(registered.status, 200);
  assert.match(registered.issued, /^__Host-domino_session=[a-f0-9]{64};/);
  assert.equal(registered.data.account.username, 'regular_player');
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM account_recovery_addresses').get().count, 0);
  assert.equal((await client()('register', { ...credentials, username: ' regular_player ' })).status, 409);
  assert.equal((await player()).data.account.username, 'regular_player');
  assert.equal((await player('logout')).status, 200);
  assert.equal((await player()).data.account, null);
  assert.equal((await player('login', { username: credentials.username, password: 'incorrect' })).status, 401);
  assert.equal((await player('login', { username: credentials.username, password: credentials.password })).data.account.username, 'regular_player');
});

test('existing sessions and four-character passwords work on accounts with legacy email data', async t => {
  const { client, env, sqlite } = fixture(t);
  const salt = 'legacy-salt';
  const prehash = createHmac('sha256', env.DOMINO_PASSWORD_PEPPER).update('password:1234').digest();
  const passwordHash = pbkdf2Sync(prehash, salt, 100000, 32, 'sha512').toString('hex');
  sqlite.prepare('INSERT INTO accounts (id, username, nickname, avatar, password_salt, password_hash) VALUES (?, ?, ?, ?, ?, ?)')
    .run('legacy-id', 'legacy_user', 'Old Nickname', 'osta', salt, passwordHash);
  sqlite.prepare('INSERT INTO account_recovery_addresses VALUES (?, ?, ?)').run('legacy-id', 'legacy@example.test', Date.now());
  const secret = 'a'.repeat(64);
  sqlite.prepare('INSERT INTO account_sessions VALUES (?, ?, ?)')
    .run(createHash('sha256').update(secret).digest('hex'), 'legacy-id', Date.now() + 60_000);
  const existing = await client('__Host-domino_session=' + secret)();
  assert.equal(existing.data.account.username, 'legacy_user');
  assert.equal(existing.data.account.nickname, 'Old Nickname');
  assert.equal(Object.hasOwn(existing.data.account, 'recoveryEmail'), false);
  assert.equal(Object.hasOwn(existing.data, 'recoveryAvailable'), false);
  const signedIn = await client()('login', { username: 'legacy_user', password: '1234' });
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.data.account.avatar, 'osta');
  assert.equal((await client()('login', { email: 'legacy@example.test', password: '1234' })).status, 400);
});

test('email signup, verification and password recovery actions are retired', async t => {
  const { client, env } = fixture(t);
  env.DOMINO_RESEND_API_KEY = 'retired-test-key';
  env.DOMINO_RECOVERY_FROM = 'mail@example.test';
  const send = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected mail'); });
  for (const action of ['registerStart', 'registerFinish', 'emailVerifyStart', 'emailVerifyConfirm', 'passwordResetRequest', 'passwordResetFinish']) {
    const result = await client()(action, { ...credentials, email: 'test@example.test', token: 'a'.repeat(64) });
    assert.equal(result.status, 400, action);
  }
  assert.equal(send.mock.callCount(), 0);
});

test('account history includes the full longest streak and up to ten results for each mode', async t => {
  const { client, sqlite } = fixture(t);
  const account = client();
  const username = 'history_player';
  assert.equal((await account('register', { ...credentials, username })).status, 200);
  const { id } = sqlite.prepare('SELECT id FROM accounts WHERE username = ?').get(username);
  const result = sqlite.prepare('INSERT INTO match_results(account_id,match_id,place,level_points,finished_at) VALUES (?, ?, ?, ?, ?)');
  const details = sqlite.prepare('INSERT INTO match_details VALUES (?, ?, ?, ?, ?, ?)');
  const now = Date.now();
  const online = [1, 1, 1, 3, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2];
  for (const [i, place] of online.entries()) {
    result.run(id, 'online-' + i, place, place === 1 ? 3 : 1, now + i * 2);
    details.run(id, 'online-' + i, 'online', 1, i + 4, 101);
  }
  for (const i of [1, 3]) {
    result.run(id, 'solo-' + i, 1, 3, now - i);
    details.run(id, 'solo-' + i, 'solo', 0, 30, 151);
  }
  const { history } = (await account(null, {}, '/api/account?history=1')).data;
  assert.equal(history.totals.find(row => row.mode === 'online').longestStreak, 3);
  assert.equal(history.totals.find(row => row.mode === 'solo').longestStreak, 2);
  assert.equal(history.recent.filter(row => row.mode === 'solo').length, 2);
  assert.equal(history.recent.filter(row => row.mode === 'online').length, 10);
  const latest = history.recent.find(row => row.mode === 'online');
  assert.deepEqual(latest, { variant:'x', mode: 'online', ranked: 1, score: 17, targetLimit: 101, place: 2, levelPoints: 1, finishedAt: now + 26 });
});

test('the old public address redirects to the configured game domain and keeps the invitation query', async t => {
  const { env } = fixture(t);
  const old = 'https://x-domino-friends.autumnalforum16.chatgpt.site';
  const redirected = await worker.fetch(new Request(old + '/?room=TEST2345'), env);
  assert.equal(redirected.status, 302);
  assert.equal(redirected.headers.get('Location'), 'https://play.x-domino.com/?room=TEST2345');
  assert.equal((await worker.fetch(new Request(old + '/api/account'), env)).status, 200);
  assert.equal((await worker.fetch(new Request('https://play.x-domino.com/'), env)).status, 200);
});

test('lobby ranks stored results and credits each daily reward once', async t => {
  const { client, sqlite } = fixture(t);
  const player = client();
  const lobby = '/api/lobby';
  const credentials = {
    username: 'lobby_player',
    password: '12345678', passwordConfirm: '12345678'
  };
  assert.equal((await player('register', credentials)).status, 200);
  assert.equal((await client()('claimDaily', { challengeId: 'play_1' }, lobby)).status, 401);
  assert.equal((await player('claimDaily', { challengeId: 'play_1' }, lobby)).status, 409);

  const { id } = sqlite.prepare('SELECT id FROM accounts WHERE username = ?').get(credentials.username);
  sqlite.prepare('INSERT INTO match_results(account_id,match_id,place,level_points,finished_at) VALUES (?, ?, ?, ?, ?)').run(id, 'lobby-match', 1, 18, Date.now());
  sqlite.prepare('INSERT INTO match_details VALUES (?,?,?,?,?,?)').run(id,'lobby-match','online',1,14,101);
  const { data } = await player(null, {}, lobby);
  assert.equal(data.leaderboard[0].levelPoints, 18);
  assert.equal(data.leaderboard[0].rank, 1);
  assert.equal(Object.hasOwn(data.leaderboard[0], 'username'), false);
  assert.equal(data.challenges.find(item => item.id === 'play_1').completed, true);

  const claims = await Promise.all([
    player('claimDaily', { challengeId: 'play_1' }, lobby),
    player('claimDaily', { challengeId: 'play_1' }, lobby)
  ]);
  for (const claim of claims) {
    assert.equal(claim.status, 200);
    assert.equal(claim.data.wallet.coins, 10);
    assert.equal(claim.data.challenges.find(item => item.id === 'play_1').claimed, true);
  }
});
