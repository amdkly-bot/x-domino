const recoveryActions = new Set(['emailVerifyStart', 'emailVerifyConfirm', 'passwordResetRequest', 'passwordResetFinish']);
const verificationLifetime = 24 * 60 * 60 * 1000;
const resetLifetime = 30 * 60 * 1000;
const signupLifetime = 30 * 60 * 1000;

function configuredGameOrigin(env) {
  let origin;
  try {
    origin = new URL(env.DOMINO_RECOVERY_ORIGIN);
  } catch { return null; }
  if (origin.protocol !== 'https:' || origin.username || origin.password
    || origin.pathname !== '/' || origin.search || origin.hash) return null;
  return origin.origin;
}

function recoveryMailSettings(env) {
  const brevoKey = typeof env.DOMINO_BREVO_API_KEY === 'string' ? env.DOMINO_BREVO_API_KEY.trim() : '';
  const resendKey = typeof env.DOMINO_RESEND_API_KEY === 'string' ? env.DOMINO_RESEND_API_KEY.trim() : '';
  const apiKey = brevoKey || resendKey;
  let from = typeof env.DOMINO_RECOVERY_FROM === 'string' ? env.DOMINO_RECOVERY_FROM.trim() : '';
  const origin = configuredGameOrigin(env);
  if (!apiKey || !from || !origin) return null;
  try {
    if (brevoKey) from = readAccountEmail(from);
  } catch { return null; }
  return { apiKey, from, origin, provider: brevoKey ? 'brevo' : 'resend' };
}

function readAccountEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  const [local, domain, extra] = email.split('@');
  const validLocal = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}$/.test(local) && !/^\.|\.$|\.\./.test(local);
  const validDomain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(domain || '');
  check(email.length <= 254 && extra === undefined && validLocal && validDomain, 400, 'اكتب عنوان إيميل صحيح.');
  return email;
}

async function throttleRecovery(db, request, scope, subject, pepper, maximum) {
  const now = Date.now();
  const window = Math.floor(now / attemptsWindow) * attemptsWindow;
  const keyed = async value => 'recovery:' + hex(await signWithPepper(scope + ':' + value, pepper));
  const source = await keyed('source:' + (request.headers.get('CF-Connecting-IP') || 'unknown'));
  const [bySource] = await db.batch([db.prepare(accountAttemptSql).bind(source, window)]);
  const problem = 'طلبات كتير. استنى شوية وجرّب تاني.';
  check(bySource.results[0].attempts <= 25, 429, problem);
  const target = await keyed('target:' + subject);
  const [byTarget] = await db.batch([
    db.prepare(accountAttemptSql).bind(target, window),
    db.prepare('DELETE FROM account_attempts WHERE bucket IN (SELECT bucket FROM account_attempts WHERE window_start < ? LIMIT 25)')
      .bind(now - attemptsWindow)
  ]);
  check(byTarget.results[0].attempts <= maximum, 429, problem);
}

async function sendRecoveryMail(settings, email, kind, token, roomCode) {
  const link = new URL('/', settings.origin);
  if (isRoomCode(roomCode)) link.searchParams.set('room', roomCode);
  link.hash = new URLSearchParams({ account: kind, token }).toString();
  const subjects = {
    signup: 'أكّد إيميلك عشان تعمل حساب في إكس دومينو',
    verify: 'تأكيد إيميل الحساب في إكس دومينو',
    reset: 'تغيير كلمة السر في إكس دومينو'
  };
  const subject = subjects[kind];
  const lifetime = kind === 'verify' ? '٢٤ ساعة' : '٣٠ دقيقة';
  const text = [subject, link.href, 'الرابط صالح لمدة ' + lifetime + ' ويُستخدم مرة واحدة.', 'لو مش إنت اللي طلبت ده، تجاهل الرسالة.'].join('\n\n');
  const useBrevo = settings.provider === 'brevo';
  const url = useBrevo ? 'https://api.brevo.com/v3/smtp/email' : 'https://api.resend.com/emails';
  const authorization = useBrevo ? { 'api-key': settings.apiKey } : { Authorization: 'Bearer ' + settings.apiKey };
  const message = useBrevo
    ? { sender: { name: 'إكس دومينو', email: settings.from }, to: [{ email }], subject, textContent: text }
    : { from: settings.from, to: [email], subject, text };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      method: 'POST', redirect: 'manual', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', ...authorization },
      body: JSON.stringify(message)
    });
    if (!response.ok) console.error('Email provider rejected request', { provider: settings.provider, status: response.status });
    return response.ok;
  } catch (error) {
    console.error('Email provider request failed', { provider: settings.provider, name: error?.name || 'Error' });
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

async function sendRegistrationLink(db, settings, email, roomCode) {
  if (await db.prepare('SELECT 1 FROM account_recovery_addresses WHERE email = ?').bind(email).first()) return;
  const token = randomHex(32);
  const now = Date.now();
  await db.batch([
    db.prepare('INSERT INTO account_signup_tokens(token_hash, email, expires_at) VALUES (?, ?, ?)')
      .bind(await hashToken(token), email, now + signupLifetime),
    db.prepare(`
      DELETE FROM account_signup_tokens WHERE token_hash IN (
        SELECT token_hash FROM account_signup_tokens WHERE expires_at <= ? LIMIT 50
      )
    `).bind(now)
  ]);
  if (!await sendRecoveryMail(settings, email, 'signup', token, roomCode)) throw new Error('Mail delivery failed');
}

async function startEmailRegistration(request, env, body, context) {
  const settings = recoveryMailSettings(env);
  check(settings, 503, 'إنشاء الحسابات بالإيميل غير متاح حاليًا.');
  const email = readAccountEmail(body.email);
  await throttleRecovery(env.DB, request, 'signup', email, env.DOMINO_PASSWORD_PEPPER, 3);
  const job = sendRegistrationLink(env.DB, settings, email, body.roomCode)
    .catch(() => console.error('Account signup email delivery failed'));
  if (context?.waitUntil) context.waitUntil(job);
  else await job;
  return json({ requested: true });
}

async function registerAccount(request, env, body, password) {
  const db = env.DB;
  const email = readAccountEmail(body.email);
  const username = readUsername(body.username);
  check(password === body.passwordConfirm, 400, 'كلمتا المرور مش متطابقتين.');
  await throttleRecovery(db, request, 'direct-signup', email, env.DOMINO_PASSWORD_PEPPER, 5);

  const id = crypto.randomUUID();
  const salt = randomHex(16);
  const hash = await hashPassword(password, salt, env.DOMINO_PASSWORD_PEPPER);
  const [saved] = await db.batch([
    db.prepare(`
      INSERT INTO accounts(id, username, password_salt, password_hash, nickname, avatar, created_at)
      SELECT ?, ?, ?, ?, ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM account_recovery_addresses WHERE email = ?)
      ON CONFLICT(username) DO NOTHING
    `).bind(id, username, salt, hash, username, defaultAvatar, Date.now(), email),
    db.prepare(`
      INSERT INTO account_recovery_addresses(account_id, email, verified_at)
      SELECT id, ?, 0 FROM accounts WHERE id = ?
    `).bind(email, id),
    db.prepare(`
      DELETE FROM account_signup_tokens
      WHERE email = ? AND EXISTS (SELECT 1 FROM accounts WHERE id = ?)
    `).bind(email, id)
  ]);
  check(saved.meta.changes, 409, 'الإيميل أو اسم المستخدم مستخدم بالفعل.');
  return { id, username, nickname: username, avatar: defaultAvatar, password_hash: hash, password_salt: salt };
}

async function finishEmailRegistration(env, body, password) {
  const db = env.DB;
  const username = readUsername(body.username);
  const tokenHash = await hashMailToken(body.token);
  const available = await db.prepare(`
    SELECT 1 FROM account_signup_tokens WHERE token_hash = ? AND expires_at > ?
  `).bind(tokenHash, Date.now()).first();
  check(available, 400, 'الرابط غير صالح أو انتهى.');
  const id = crypto.randomUUID();
  const salt = randomHex(16);
  const hash = await hashPassword(password, salt, env.DOMINO_PASSWORD_PEPPER);
  const now = Date.now();
  const [saved] = await db.batch([
    db.prepare(`
      INSERT INTO accounts(id, username, password_salt, password_hash, nickname, avatar, created_at)
      SELECT ?, ?, ?, ?, ?, ?, ? FROM account_signup_tokens t
      WHERE t.token_hash = ? AND t.expires_at > ?
        AND NOT EXISTS (SELECT 1 FROM account_recovery_addresses WHERE email = t.email)
      ON CONFLICT(username) DO NOTHING
    `).bind(id, username, salt, hash, username, defaultAvatar, now, tokenHash, now),
    db.prepare(`
      INSERT INTO account_recovery_addresses(account_id, email, verified_at)
      SELECT a.id, t.email, ? FROM account_signup_tokens t JOIN accounts a ON a.id = ?
      WHERE t.token_hash = ?
    `).bind(now, id, tokenHash),
    db.prepare(`
      DELETE FROM account_signup_tokens WHERE email = (
        SELECT email FROM account_recovery_addresses WHERE account_id = ?
      )
    `).bind(id)
  ]);
  check(saved.meta.changes, 409, 'اسم المستخدم مستخدم أو الرابط انتهى. جرّب اسم تاني أو اطلب رابط جديد.');
  return { id, username, nickname: username, avatar: defaultAvatar, password_hash: hash, password_salt: salt };
}

async function startEmailVerification(request, env, body, settings) {
  const db = env.DB;
  const account = await authenticatedAccount(request, db);
  check(account, 401, 'سجّل دخولك عشان تضيف إيميل الاسترجاع.');
  const password = readPassword(body.password, { legacy: true });
  const email = readAccountEmail(body.email);
  await throttleRecovery(db, request, 'verify', account.id, env.DOMINO_PASSWORD_PEPPER, 4);
  const credentials = await db.prepare(`
    SELECT a.password_salt, a.password_hash, r.email, r.verified_at
    FROM accounts a LEFT JOIN account_recovery_addresses r ON r.account_id = a.id WHERE a.id = ?
  `).bind(account.id).first();
  check(credentials, 401, 'سجّل الدخول تاني.');
  const hash = await hashPassword(password, credentials.password_salt, env.DOMINO_PASSWORD_PEPPER);
  check(equalHashes(hash, credentials.password_hash), 401, 'كلمة السر الحالية غلط.');
  if (credentials.email === email && credentials.verified_at > 0) return json({ alreadyVerified: true });
  await throttleRecovery(db, request, 'verify-email', email, env.DOMINO_PASSWORD_PEPPER, 3);

  const token = randomHex(32);
  const stored = await db.prepare(`
    INSERT INTO account_recovery_tokens(token_hash, account_id, kind, email, expires_at)
    SELECT ?, id, 'verify', ?, ? FROM accounts WHERE id = ? AND password_hash = ? AND password_salt = ?
    ON CONFLICT(account_id) WHERE kind = 'verify' DO UPDATE SET
      token_hash = excluded.token_hash, email = excluded.email, expires_at = excluded.expires_at
  `).bind(await hashToken(token), email, Date.now() + verificationLifetime, account.id, hash, credentials.password_salt).run();
  check(stored.meta.changes, 409, 'الحساب اتحدّث. سجّل دخولك وجرّب تاني.');
  const sent = await sendRecoveryMail(settings, email, 'verify', token).catch(() => false);
  check(sent, 503, 'تعذّر إرسال رابط التأكيد. جرّب بعد شوية.');
  return json({ sent: true });
}

async function sendPasswordReset(db, settings, email, roomCode) {
  const address = await db.prepare('SELECT account_id FROM account_recovery_addresses WHERE email = ? AND verified_at > 0').bind(email).first();
  if (!address) return;
  const token = randomHex(32);
  const now = Date.now();
  const [stored] = await db.batch([
    db.prepare(`
      INSERT INTO account_recovery_tokens(token_hash, account_id, kind, email, expires_at)
      SELECT ?, account_id, 'reset', email, ? FROM account_recovery_addresses
      WHERE account_id = ? AND email = ? AND verified_at > 0
    `).bind(await hashToken(token), now + resetLifetime, address.account_id, email),
    db.prepare(`
      DELETE FROM account_recovery_tokens WHERE token_hash IN
        (SELECT token_hash FROM account_recovery_tokens WHERE expires_at <= ? LIMIT 50)
    `).bind(now)
  ]);
  if (stored.meta.changes && !await sendRecoveryMail(settings, email, 'reset', token, roomCode)) throw new Error('Mail delivery failed');
}

async function hashMailToken(token) {
  check(typeof token === 'string' && /^[a-f0-9]{64}$/.test(token), 400, 'الرابط غير صالح أو انتهى.');
  return hashToken(token);
}

async function findRecoveryToken(db, kind, token) {
  const row = await db.prepare(`
    SELECT token_hash, account_id, email FROM account_recovery_tokens
    WHERE token_hash = ? AND kind = ? AND expires_at > ?
  `).bind(await hashMailToken(token), kind, Date.now()).first();
  check(row, 400, 'الرابط غير صالح أو انتهى.');
  return row;
}

async function confirmRecoveryEmail(db, value) {
  const token = await findRecoveryToken(db, 'verify', value);
  const now = Date.now();
  const [verified] = await db.batch([
    db.prepare(`
      INSERT INTO account_recovery_addresses(account_id, email, verified_at)
      SELECT t.account_id, t.email, ? FROM account_recovery_tokens t
      WHERE t.token_hash = ? AND t.kind = 'verify' AND t.expires_at > ?
        AND NOT EXISTS (SELECT 1 FROM account_recovery_addresses a WHERE a.email = t.email AND a.account_id <> t.account_id)
      ON CONFLICT(account_id) DO UPDATE SET email = excluded.email, verified_at = excluded.verified_at
    `).bind(now, token.token_hash, now),
    db.prepare(`
      DELETE FROM account_recovery_tokens WHERE account_id = ? AND EXISTS (
        SELECT 1 FROM account_recovery_tokens t JOIN account_recovery_addresses a ON a.account_id = t.account_id
        WHERE t.token_hash = ? AND t.kind = 'verify' AND t.expires_at > ?
          AND a.email = t.email AND a.verified_at = ?
      )
    `).bind(token.account_id, token.token_hash, now, now)
  ]);
  check(verified.meta.changes, 409, 'الرابط انتهى أو الإيميل مرتبط بحساب تاني.');
  return json({ verified: true });
}

async function finishPasswordReset(env, body) {
  const db = env.DB;
  const password = readPassword(body.password);
  const token = await findRecoveryToken(db, 'reset', body.token);
  const salt = randomHex(16);
  const hash = await hashPassword(password, salt, env.DOMINO_PASSWORD_PEPPER);
  const changed = 'SELECT 1 FROM accounts WHERE id = ? AND password_hash = ? AND password_salt = ?';
  const now = Date.now();
  const [updated] = await db.batch([
    db.prepare(`
      UPDATE accounts SET password_hash = ?, password_salt = ? WHERE id = ? AND EXISTS (
        SELECT 1 FROM account_recovery_tokens t JOIN account_recovery_addresses a ON a.account_id = t.account_id
        WHERE t.token_hash = ? AND t.kind = 'reset' AND t.expires_at > ? AND a.email = t.email AND a.verified_at > 0
      )
    `).bind(hash, salt, token.account_id, token.token_hash, now),
    db.prepare(`DELETE FROM account_sessions WHERE account_id = ? AND EXISTS (${changed})`)
      .bind(token.account_id, token.account_id, hash, salt),
    db.prepare(`DELETE FROM account_recovery_tokens WHERE account_id = ? AND EXISTS (${changed})`)
      .bind(token.account_id, token.account_id, hash, salt)
  ]);
  check(updated.meta.changes, 400, 'الرابط غير صالح أو انتهى.');
  return json({ reset: true });
}

async function handleRecovery(request, env, body, context) {
  if (body.action === 'emailVerifyConfirm') return confirmRecoveryEmail(env.DB, body.token);
  if (body.action === 'passwordResetFinish') return finishPasswordReset(env, body);
  const settings = recoveryMailSettings(env);
  check(settings, 503, 'الإرسال بالإيميل غير متاح حاليًا.');
  if (body.action === 'emailVerifyStart') return startEmailVerification(request, env, body, settings);
  const email = readAccountEmail(body.email);
  await throttleRecovery(env.DB, request, 'reset', email, env.DOMINO_PASSWORD_PEPPER, 3);
  const job = sendPasswordReset(env.DB, settings, email, body.roomCode)
    .catch(() => console.error('Account recovery email delivery failed'));
  if (context?.waitUntil) context.waitUntil(job);
  else await job;
  return json({ requested: true });
}
