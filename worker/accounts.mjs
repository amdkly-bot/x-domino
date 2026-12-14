const encoder = new TextEncoder();
const sessionOwner = '__Host-domino_session';
const sessionSeconds = 90 * 24 * 60 * 60;
const defaultAvatar = 'moallem';
const avatars = new Set([defaultAvatar, 'osta', 'afandi', 'am_said', 'nawal', 'mansour', 'gaber', 'fouad', 'pasha', 'moallema', 'khawaga', 'king']);
const attemptsWindow = 15 * 60 * 1000;

function hex(bytes) {
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

function randomHex(length) {
  return hex(crypto.getRandomValues(new Uint8Array(length)));
}

async function hashToken(token) {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(token)));
}

async function signWithPepper(value, pepper) {
  check(typeof pepper === 'string' && pepper.length >= 32, 503, 'تسجيل الحسابات غير متاح مؤقتًا.');
  const key = await crypto.subtle.importKey('raw', encoder.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', key, encoder.encode(value));
}

async function hashPassword(password, salt, pepper) {
  const prehash = await signWithPepper('password:' + password, pepper);
  const key = await crypto.subtle.importKey('raw', prehash, 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({
    name: 'PBKDF2', salt: encoder.encode(salt), iterations: 100000, hash: 'SHA-512'
  }, key, 256));
}

function equalHashes(got, expected) {
  let difference = got.length ^ expected.length;
  for (let i = 0; i < got.length; i++) difference |= got.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}

function sessionToken(request) {
  const prefix = sessionOwner + '=';
  const token = request.headers.get('Cookie')?.split(/;\s*/).find(part => part.startsWith(prefix))?.slice(prefix.length);
  return /^[a-f0-9]{64}$/.test(token || '') ? token : null;
}

function sessionCookie(token, maxAge = sessionSeconds) {
  return `${sessionOwner}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

const accountSessionLookup = `
  SELECT a.id, a.username, a.nickname, a.avatar
  FROM account_sessions s JOIN accounts a ON a.id = s.account_id
  WHERE s.secret_hash = ? AND s.expires_at > ?
`;

async function authenticatedAccount(request, db) {
  const token = sessionToken(request);
  if (!token) return null;
  return await db.prepare(accountSessionLookup).bind(await hashToken(token), Date.now()).first();
}

async function accountStats(db, account) {
  if (!account) return null;
  const results = await db.prepare(`
      SELECT r.variant, COUNT(*) AS matches, SUM(r.place = 1) AS wins,
        SUM(CASE WHEN d.mode = 'online' AND d.ranked = 1 THEN r.level_points ELSE 0 END) AS levelPoints,
        SUM(CASE WHEN d.mode = 'online' AND d.ranked = 1 THEN 1 ELSE 0 END) AS rankedMatches,
        SUM(CASE WHEN d.mode = 'online' AND d.ranked = 1 AND r.place = 1 THEN 1 ELSE 0 END) AS rankedWins,
        SUM(CASE WHEN d.mode = 'solo' THEN 1 ELSE 0 END) AS soloMatches,
        SUM(CASE WHEN d.mode = 'solo' AND r.place = 1 THEN 1 ELSE 0 END) AS soloWins,
        SUM(CASE WHEN r.variant = 'x' AND r.level_points = 0 THEN 1 ELSE 0 END) AS balaa
      FROM match_results r LEFT JOIN match_details d USING(account_id, match_id)
      WHERE r.account_id = ? GROUP BY r.variant
  `).bind(account.id).all();
  const totals = Object.fromEntries(['matches','wins','levelPoints','rankedMatches','rankedWins','soloMatches','soloWins','balaa'].map(key => [key, 0]));
  const byVariant = dominoVariants.map(variant => results.results.find(row => row.variant === variant) ?? {variant, ...totals});
  for (const row of byVariant) for (const key of Object.keys(totals)) totals[key] += row[key];
  return { username: account.username, nickname: account.nickname, avatar: account.avatar,
    ...totals, byVariant, level: 1 + totals.rankedWins };
}

async function accountHistory(db, account) {
  const [totals, recent] = await Promise.all([
    db.prepare(`
      WITH ordered AS (
        SELECT r.variant, COALESCE(d.mode, 'unknown') AS mode,
          CASE WHEN d.mode = 'online' AND d.ranked = 1 THEN 1 ELSE 0 END AS ranked,
          r.place = 1 AS won, r.variant = 'x' AND r.level_points = 0 AS balaa,
          SUM(r.place <> 1) OVER (
            PARTITION BY r.variant, d.mode ORDER BY r.finished_at, r.match_id ROWS UNBOUNDED PRECEDING
          ) AS streak
        FROM match_results r LEFT JOIN match_details d USING(account_id, match_id)
        WHERE r.account_id = ?
      ), runs AS (
        SELECT variant, mode, COUNT(*) AS matches, SUM(won) AS wins, SUM(ranked) AS ranked, SUM(ranked * won) AS rankedWins, SUM(balaa) AS balaa
        FROM ordered GROUP BY variant, mode, streak
      )
      SELECT variant, mode, SUM(matches) AS matches, SUM(wins) AS wins, SUM(ranked) AS ranked,
        SUM(rankedWins) AS rankedWins, SUM(balaa) AS balaa, MAX(wins) AS longestStreak
      FROM runs GROUP BY variant, mode
    `).bind(account.id).all(),
    db.prepare(`
      WITH recent AS (
        SELECT r.variant, COALESCE(d.mode, 'unknown') AS mode,
          CASE WHEN d.mode = 'online' AND d.ranked = 1 THEN 1 ELSE 0 END AS ranked,
          d.score, d.target_limit AS targetLimit, r.place,
          r.level_points AS levelPoints, r.finished_at AS finishedAt,
          ROW_NUMBER() OVER (PARTITION BY r.variant, d.mode ORDER BY r.finished_at DESC, r.match_id DESC) AS position
        FROM match_results r LEFT JOIN match_details d USING(account_id, match_id)
        WHERE r.account_id = ?
      )
      SELECT variant, mode, ranked, score, targetLimit, place, levelPoints, finishedAt
      FROM recent WHERE position <= 10 ORDER BY variant, mode, position
    `).bind(account.id).all()
  ]);
  return { totals: totals.results, recent: recent.results };
}

const accountAttemptSql = `
    INSERT INTO account_attempts(bucket, window_start, attempts) VALUES (?, ?, 1)
    ON CONFLICT (bucket) DO UPDATE SET attempts = CASE
      WHEN window_start = excluded.window_start THEN attempts + 1 ELSE 1 END,
      window_start = excluded.window_start
    RETURNING attempts
  `;

async function throttleAccount(db, request, action, username, pepper) {
  const now = Date.now();
  const start = Math.floor(now / attemptsWindow) * attemptsWindow;
  const address = request.headers.get('CF-Connecting-IP') || 'unknown';
  const registering = action === 'register';
  const addressKey = hex(await signWithPepper((registering ? 'register-rate:' : 'rate:') + address, pepper));
  const userKey = hex(await signWithPepper(action + ':' + username, pepper));
  const [byUser, byAddress] = await db.batch([
    db.prepare(accountAttemptSql).bind(action + ':' + userKey, start),
    db.prepare(accountAttemptSql).bind('address:' + addressKey, start),
    db.prepare('DELETE FROM account_attempts WHERE bucket IN (SELECT bucket FROM account_attempts WHERE window_start < ? LIMIT 25)')
      .bind(now - attemptsWindow)
  ]);
  check(byUser.results[0].attempts <= (registering ? 5 : 12) && byAddress.results[0].attempts <= (registering ? 25 : 40), 429,
    'محاولات كتير. استنى شوية وجرب تاني.');
}

function sameSiteJSON(request) {
  const origin = request.headers.get('Origin');
  check(!origin || origin === new URL(request.url).origin, 403, 'افتح اللعبة من رابطها.');
  check(request.headers.get('Content-Type')?.split(';')[0] === 'application/json', 415, 'الطلب غير صالح.');
}

async function readBody(request) {
  sameSiteJSON(request);
  check(Number(request.headers.get('Content-Length') || 0) <= 4096, 413, 'الطلب طويل زيادة.');
  const reader = request.body?.getReader();
  check(reader, 400, 'الطلب غير صالح.');
  const decoder = new TextDecoder();
  let data = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 4096) {
      await reader.cancel();
      throw new RequestError(413, 'الطلب طويل زيادة.');
    }
    data += decoder.decode(value, { stream: true });
  }
  const body = JSON.parse(data + decoder.decode());
  check(body && typeof body === 'object' && !Array.isArray(body), 400, 'الطلب غير صالح.');
  return body;
}

function readUsername(value) {
  const username = typeof value === 'string' ? value.trim().normalize('NFKC').toLowerCase() : '';
  check(/^[\p{L}\p{M}\p{N}_.-]{3,24}$/u.test(username), 400, 'اسم المستخدم من ٣ لـ٢٤ حرف أو رقم، من غير مسافات.');
  return username;
}

function readPassword(value, { legacy = false } = {}) {
  const password = typeof value === 'string' ? value : '';
  check(Array.from(password).length >= (legacy ? 4 : 8) && password.length <= 128, 400,
    legacy ? 'كلمة المرور الحالية غير صالحة.' : 'كلمة المرور لازم تكون ٨ خانات أو أكتر، بحد أقصى ١٢٨.', 'PASSWORD_LENGTH');
  return password;
}

async function handleAccount(request, env) {
  const db = env.DB;
  if (request.method === 'GET') {
    const account = await authenticatedAccount(request, db);
    if (new URL(request.url).searchParams.get('history') === '1') {
      check(account, 401, 'سجّل دخولك عشان تشوف نتائجك.');
      return json({ history: await accountHistory(db, account) });
    }
    return json({ account: await accountStats(db, account) });
  }
  check(request.method === 'POST', 405, 'الطلب غير صالح.');
  const body = await readBody(request);

  if (body.action === 'logout') {
    const token = sessionToken(request);
    if (token) await db.prepare('DELETE FROM account_sessions WHERE secret_hash = ?').bind(await hashToken(token)).run();
    return json({ account: null }, 200, { 'Set-Cookie': sessionCookie('', 0) });
  }

  if (body.action === 'profile') {
    const account = await authenticatedAccount(request, db);
    check(account, 401, 'سجّل دخولك عشان تحفظ ملفك.');
    const nickname = typeof body.nickname === 'string' ? body.nickname.trim().slice(0, 24) : '';
    check(nickname && avatars.has(body.avatar), 400, 'اختار اسم القعدة والأفاتار.');
    const avatarShop = cafeAvatarShopId(body.avatar);
    if (avatarShop && body.avatar !== account.avatar) {
      const owned = await db.prepare('SELECT 1 FROM cafe_ledger WHERE owner = ? AND receipt = ?')
        .bind('u_' + account.id, 'shop:' + avatarShop).first();
      check(owned, 403, 'افتح الشخصية دي من المتجر الأول.');
    }
    await db.prepare('UPDATE accounts SET nickname = ?, avatar = ? WHERE id = ?').bind(nickname, body.avatar, account.id).run();
    return json({ account: await accountStats(db, { ...account, nickname, avatar: body.avatar }) });
  }

  const { action } = body;
  check(action === 'register' || action === 'login', 400, 'الطلب غير صالح.');
  const username = readUsername(body.username);
  const password = readPassword(body.password, { legacy: action === 'login' });
  if (action === 'register') check(password === body.passwordConfirm, 400, 'كلمتا المرور مش متطابقتين.');
  await throttleAccount(db, request, action, username, env.DOMINO_PASSWORD_PEPPER);

  let account;
  if (action === 'register') {
    const id = crypto.randomUUID();
    const salt = randomHex(16);
    const hash = await hashPassword(password, salt, env.DOMINO_PASSWORD_PEPPER);
    const saved = await db.prepare(`
      INSERT INTO accounts(id, username, password_salt, password_hash, nickname, avatar, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(username) DO NOTHING
    `).bind(id, username, salt, hash, username, defaultAvatar, Date.now()).run();
    check(saved.meta.changes, 409, 'اسم المستخدم مستخدم بالفعل.');
    account = { id, username, nickname: username, avatar: defaultAvatar, password_hash: hash, password_salt: salt };
  } else {
    account = await db.prepare(`
      SELECT id, username, nickname, avatar, password_salt, password_hash FROM accounts WHERE username = ?
    `).bind(username).first();
    const hash = await hashPassword(password, account?.password_salt || '00000000000000000000000000000000', env.DOMINO_PASSWORD_PEPPER);
    const matches = equalHashes(hash, account?.password_hash || '0'.repeat(64));
    check(account && matches, 401, 'اسم المستخدم أو كلمة المرور غلط.');
  }

  const token = randomHex(32);
  const tokenHash = await hashToken(token);
  const previous = sessionToken(request);
  const changes = [
    db.prepare(`
      INSERT INTO account_sessions(secret_hash, account_id, expires_at)
      SELECT ?, id, ? FROM accounts WHERE id = ? AND password_hash = ? AND password_salt = ?
    `).bind(tokenHash, Date.now() + sessionSeconds * 1000, account.id, account.password_hash, account.password_salt)
  ];
  if (previous) changes.push(db.prepare(`
    DELETE FROM account_sessions WHERE secret_hash = ? AND EXISTS (SELECT 1 FROM account_sessions WHERE secret_hash = ?)
  `).bind(await hashToken(previous), tokenHash));
  const [created] = await db.batch(changes);
  check(created.meta.changes, 401, 'كلمة السر اتغيّرت. سجّل دخولك تاني.');
  return json({ account: await accountStats(db, account) }, 200, { 'Set-Cookie': sessionCookie(token) });
}
