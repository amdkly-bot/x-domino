import assert from 'node:assert/strict';
import { createHash, createHmac, pbkdf2Sync } from 'node:crypto';
import test from 'node:test';
import worker from '../dist/server/index.js';
import { localDatabase } from '../scripts/local-database.mjs';

function fixture(t, available = true, provider = 'resend') {
  const { env, sqlite } = localDatabase();
  t.after(() => sqlite.close());
  const origin = 'https://play.x-domino.com';
  const requestOrigin = 'https://request.example.test';
  const emails = [];
  const useBrevo = provider === 'brevo';
  if (available) Object.assign(env, {
    DOMINO_RECOVERY_ORIGIN: origin,
    DOMINO_RECOVERY_FROM: useBrevo ? 'mail@example.test' : 'X Domino <mail@example.test>',
    [useBrevo ? 'DOMINO_BREVO_API_KEY' : 'DOMINO_RESEND_API_KEY']: 'test-sender-key'
  });
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.redirect, 'manual');
    const payload = JSON.parse(options.body);
    if (useBrevo) {
      assert.equal(url, 'https://api.brevo.com/v3/smtp/email');
      assert.equal(options.headers['api-key'], 'test-sender-key');
      assert.equal(options.headers.Authorization, undefined);
      assert.deepEqual(payload.sender, { name: 'إكس دومينو', email: 'mail@example.test' });
    } else {
      assert.equal(url, 'https://api.resend.com/emails');
      assert.equal(options.headers.Authorization, 'Bearer test-sender-key');
      assert.equal(payload.from, 'X Domino <mail@example.test>');
    }
    const link = new URL((useBrevo ? payload.textContent : payload.text).split('\n\n')[1]);
    assert.equal(link.origin, origin);
    const fields = new URLSearchParams(link.hash.slice(1));
    emails.push({ email: useBrevo ? payload.to[0].email : payload.to[0], url: link, token: fields.get('token'), kind: fields.get('account') });
    return Response.json(useBrevo ? { messageId: 'sample-delivery' } : { id: 'sample-delivery' }, { status: useBrevo ? 201 : 200 });
  });
  function client() {
    let cookie = '';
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
  async function register(player, username, email, password) {
    const count = emails.length;
    assert.deepEqual((await player('registerStart', { email })).data, { requested: true });
    assert.equal(emails.length, count + 1);
    const { token, kind } = emails.at(-1);
    assert.equal(kind, 'signup');
    const result = await player('registerFinish', { username, password, token });
    assert.equal(result.status, 200);
    return result;
  }
  return { client, register, emails, env, sqlite };
}

test('direct signup requires at least eight characters and still works with mail disabled', async t => {
  const { client, emails, sqlite } = fixture(t, false);
  const account = client();
  const email = 'player@example.test';
  const username = 'regular_player';
  const credentials = { email, username, password: '12345678', passwordConfirm: '12345678' };
  assert.equal((await account()).data.recoveryAvailable, false);
  assert.equal((await account('register', { username, password: '1234' })).status, 400);
  assert.equal((await account('register', { ...credentials, password: '1234567', passwordConfirm: '1234567' })).status, 400);
  assert.equal((await account('register', { ...credentials, passwordConfirm: '12345679' })).status, 400);
  assert.equal((await account()).data.account, null);
  assert.equal((await account('registerStart', { email })).status, 503);
  const signedUp = await account('register', credentials);
  assert.equal(signedUp.status, 200);
  assert.match(signedUp.issued, /HttpOnly/);
  assert.equal((await account()).data.account.username, username);
  assert.equal((await client()('login', { email, password: credentials.password })).status, 200);
  assert.equal((await client()('register', { ...credentials, username: 'another_player' })).status, 409);
  assert.equal((await client()('register', { ...credentials, email: 'another@example.test' })).status, 409);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM accounts').get().count, 1);
  assert.equal((await account('passwordResetRequest', { email })).status, 503);
  assert.equal(emails.length, 0);
});

test('legacy passwords still sign in and a direct-signup address must be verified before reset', async t => {
  const { client, emails, sqlite, env } = fixture(t);
  const player = client();
  const recovery = client();
  const email = 'direct@example.test';
  const password = 'abcd';
  const salt = 'legacy-test-salt';
  const prehash = createHmac('sha256', env.DOMINO_PASSWORD_PEPPER).update('password:' + password).digest();
  const hash = pbkdf2Sync(prehash, salt, 100000, 32, 'sha512').toString('hex');
  sqlite.prepare('INSERT INTO accounts(id,username,nickname,avatar,password_salt,password_hash) VALUES (?,?,?,?,?,?)')
    .run('legacy-test','direct_player','Direct','moallem',salt,hash);
  sqlite.prepare('INSERT INTO account_recovery_addresses VALUES (?,?,0)').run('legacy-test',email);
  assert.equal((await player('login', {email,password})).status, 200);
  assert.equal((await player()).data.account.recoveryEmailVerified, false);
  assert.equal(sqlite.prepare('SELECT verified_at FROM account_recovery_addresses').get().verified_at, 0);
  assert.equal(emails.length, 0);
  assert.deepEqual((await recovery('passwordResetRequest', { email })).data, { requested: true });
  assert.equal(emails.length, 0);
  const oldToken = 'a'.repeat(64);
  sqlite.prepare("INSERT INTO account_recovery_tokens(token_hash,account_id,kind,email,expires_at) VALUES (?,?,'reset',?,?)")
    .run(createHash('sha256').update(oldToken).digest('hex'),'legacy-test',email,Date.now()+100000);
  assert.equal((await recovery('passwordResetFinish', {token:oldToken,password:'new-pass-1'})).status, 400);
  assert.deepEqual((await player('emailVerifyStart', {email,password})).data, {sent:true});
  assert.equal(emails[0].kind, 'verify');
  assert.equal((await recovery('emailVerifyConfirm', {token:emails[0].token})).status, 200);
  assert.equal((await player()).data.account.recoveryEmailVerified, true);
  assert.deepEqual((await recovery('passwordResetRequest', {email})).data, {requested:true});
  assert.equal(emails[1].kind, 'reset');
  assert.equal((await recovery('passwordResetFinish', {token:emails[1].token,password:'1234567'})).status, 400);
  assert.equal((await recovery('passwordResetFinish', {token:emails[1].token,password:'12345678'})).status, 200);
  assert.equal((await player()).data.account, null);
  assert.equal((await recovery('login', { email, password })).status, 401);
  assert.equal((await recovery('login', { email, password: '12345678' })).status, 200);
});

test('verified signup creates a private email login and consumes competing signup links', async t => {
  const { client, emails, sqlite } = fixture(t);
  const visitor = client();
  const password = 'example password 123';
  const email = 'player@example.test';
  const username = 'signup_player';
  assert.equal((await visitor('registerFinish', { username, password, token: '0'.repeat(64) })).status, 400);
  const roomCode = 'TEST2345';
  assert.deepEqual((await visitor('registerStart', { email: ' Player@Example.Test ', roomCode })).data, { requested: true });
  assert.equal(emails[0].url.searchParams.get('room'), roomCode);
  assert.equal((await visitor()).data.account, null);
  assert.equal((await visitor('login', { email, password })).status, 401);
  const expired = emails[0].token;
  sqlite.prepare('UPDATE account_signup_tokens SET expires_at = ?').run(Date.now() - 1);
  assert.equal((await visitor('registerFinish', { username, password, token: expired })).status, 400);
  await visitor('registerStart', { email, roomCode: 'https://other.example' });
  assert.equal(emails[1].url.searchParams.has('room'), false);
  await visitor('registerStart', { email });
  const attempts = await Promise.all(emails.slice(1).map(({ token }, i) =>
    client()('registerFinish', { token, username: username + i, password })));
  assert.equal(attempts.filter(result => result.status === 200).length, 1);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM accounts').get().count, 1);
  const login = await visitor('login', { email: ' PLAYER@example.test ', password });
  assert.equal(login.status, 200);
  assert.equal(login.data.account.recoveryEmail, email);
  for (const avatar of ['nawal', 'mansour', 'gaber', 'fouad']) {
    const changed = await visitor('profile', { nickname: 'لاعب تجريبي', avatar });
    assert.equal(changed.status, 200);
    assert.equal((await visitor()).data.account.avatar, avatar);
  }
  assert.equal((await client()('login', { username, password })).status, 400);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM account_signup_tokens').get().count, 0);
  const duplicate = await client()('registerStart', { email });
  assert.equal(duplicate.status, 429);
  assert.equal(emails.length, 3);
});

test('Brevo can carry signup and password reset messages when selected', async t => {
  const { client, register, emails } = fixture(t, true, 'brevo');
  const player = client();
  const visitor = client();
  const password = 'example password 123';
  const email = 'player@example.test';
  assert.equal((await player()).data.recoveryAvailable, true);
  await register(player, 'brevo_player', email, password);
  assert.deepEqual((await visitor('passwordResetRequest', { email })).data, { requested: true });
  assert.deepEqual(emails.map(item => [item.email, item.kind]), [[email, 'signup'], [email, 'reset']]);
});

test('verified recovery requires the current password and consumes an expiring, single-use reset', async t => {
  const { client, register, emails, sqlite } = fixture(t);
  const main = client();
  const secondDevice = client();
  const anonymous = client();
  const username = 'recovery_player';
  const password = 'old password 123';
  const originalEmail = 'original@example.test';
  const oldEmail = 'older@example.test';
  const email = 'player@example.test';
  assert.equal((await main()).data.recoveryAvailable, true);
  await register(main, username, originalEmail, password);
  emails.length = 0;
  assert.equal((await secondDevice('login', { email: originalEmail, password })).status, 200);
  const generic = await anonymous('passwordResetRequest', { email: 'missing@example.test' });
  assert.deepEqual(generic.data, { requested: true });
  assert.equal(emails.length, 0);
  assert.equal((await main('emailVerifyStart', { email, password: 'wrong password' })).status, 401);
  assert.equal(emails.length, 0);
  assert.deepEqual((await main('emailVerifyStart', { email: oldEmail, password })).data, { sent: true });
  assert.deepEqual((await main('emailVerifyStart', { email: ' Player@Example.Test ', password })).data, { sent: true });
  const [replaced, confirmation] = emails;
  assert.equal(confirmation.email, email);
  assert.equal(confirmation.kind, 'verify');
  assert.equal(sqlite.prepare('SELECT token_hash FROM account_recovery_tokens').get().token_hash,
    createHash('sha256').update(confirmation.token).digest('hex'));
  assert.equal((await main()).data.account.recoveryEmail, originalEmail);
  assert.equal((await anonymous('emailVerifyConfirm', { token: replaced.token })).status, 400);
  assert.deepEqual((await anonymous('passwordResetRequest', { email })).data, generic.data);
  assert.equal(emails.length, 2);
  const confirmed = await anonymous('emailVerifyConfirm', { token: confirmation.token });
  assert.deepEqual(confirmed.data, { verified: true });
  assert.equal(confirmed.issued, null);
  assert.equal((await main()).data.account.recoveryEmail, email);
  assert.equal((await anonymous('login', { email: originalEmail, password })).status, 401);
  assert.equal((await anonymous('emailVerifyConfirm', { token: confirmation.token })).status, 400);

  assert.deepEqual((await anonymous('passwordResetRequest', { email })).data, generic.data);
  const expired = emails.at(-1);
  sqlite.prepare("UPDATE account_recovery_tokens SET expires_at = ? WHERE kind = 'reset'").run(Date.now() - 1);
  assert.equal((await anonymous('passwordResetFinish', { token: expired.token, password: 'new password number 1' })).status, 400);
  await anonymous('passwordResetRequest', { email });
  const { kind, token } = emails.at(-1);
  assert.equal(kind, 'reset');
  const choices = ['new password number 1', 'new password number 2'];
  const resets = await Promise.all(choices.map(candidate => anonymous('passwordResetFinish', { token, password: candidate })));
  assert.deepEqual(resets.map(reset => reset.status).sort(), [200, 400]);
  assert.equal((await main()).data.account, null);
  assert.equal((await secondDevice()).data.account, null);
  assert.equal((await anonymous('login', { email, password })).status, 401);
  const chosen = choices[resets.findIndex(reset => reset.status === 200)];
  assert.equal((await anonymous('login', { email, password: chosen })).data.account.recoveryEmail, email);
  assert.equal(sqlite.prepare('SELECT count(*) AS count FROM account_recovery_tokens').get().count, 0);
});

test('account history includes the full longest streak and up to ten results for each mode', async t => {
  const { client, register, sqlite } = fixture(t);
  const account = client();
  const username = 'history_player';
  await register(account, username, 'history@example.test', 'old password 123');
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
  const { client, sqlite } = fixture(t, false);
  const player = client();
  const lobby = '/api/lobby';
  const credentials = {
    username: 'lobby_player', email: 'lobby@example.test',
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
