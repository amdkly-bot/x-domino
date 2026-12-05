import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import worker from '../dist/server/index.js';

const roomsUrl = 'https://domino.test/api/rooms';
const source = '192.0.2.10';

function setup(t) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2030, 0, 1, 0, 0, 15) });
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  const migrations = new URL('../drizzle/', import.meta.url);
  for (const name of readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(new URL(name, migrations), 'utf8'));
  }
  const DB = {
    prepare(query) {
      const statement = sqlite.prepare(query);
      return {
        bind(...args) {
          return {
            first: () => statement.get(...args),
            run: () => ({ meta: statement.run(...args) }),
          };
        },
      };
    },
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map(statement => statement.run());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const env = { DB, DOMINO_PASSWORD_PEPPER: 'local-test-only-room-limiter-secret' };

  function accountCookie(username) {
    const id = randomUUID();
    const token = randomBytes(32).toString('hex');
    const secretHash = createHash('sha256').update(token).digest('hex');
    sqlite.prepare('INSERT INTO accounts(id, username, password_salt, password_hash, nickname, avatar) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, username, '', '', username, 'moallem');
    sqlite.prepare('INSERT INTO account_sessions VALUES (?, ?, ?)').run(secretHash, id, Date.now() + 3600000);
    return '__Host-domino_session=' + token;
  }

  async function create({ action = 'create', key = randomUUID(), address, cookie } = {}) {
    const headers = { 'Content-Type': 'application/json', 'X-Player-Key': key };
    if (address) headers['CF-Connecting-IP'] = address;
    if (cookie) headers.Cookie = cookie;
    return worker.fetch(new Request(roomsUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action }),
    }), env);
  }

  return { sqlite, env, create, accountCookie };
}

test('a guest can create rooms again after the wait and can still poll an existing room', async t => {
  const { create, env, sqlite } = setup(t);
  const key = randomUUID();
  const first = await create({ address: source, key });
  assert.equal(first.status, 201);
  const { roomCode } = await first.json();
  for (let i = 0; i < 4; i++) assert.equal((await create({ address: source, key })).status, 201);

  const blocked = await create({ address: source, key });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get('Retry-After'), '45');
  const data = await blocked.json();
  assert.equal(data.retryAfter, 45);
  assert.match(data.error, /45 ثانية/);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM rooms').get().n, 5);

  const lobby = await worker.fetch(new Request(roomsUrl + '/' + roomCode, {
    headers: { 'X-Player-Key': key },
  }), env);
  assert.equal(lobby.status, 200);

  t.mock.timers.tick(44000);
  assert.equal((await create({ address: source, key })).headers.get('Retry-After'), '1');
  t.mock.timers.tick(1000);
  assert.equal((await create({ address: source, key })).status, 201);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM room_creation_limits WHERE window_end <= ?').get(Date.now()).n, 0);
});

test('the account limit applies across sources and counts both online and solo room creation', async t => {
  const { create, accountCookie } = setup(t);
  const cookie = accountCookie('test-player');
  const signedOutSolo = await create({ action: 'solo', address: source });
  assert.equal(signedOutSolo.status, 401);
  assert.equal((await create({ action: 'solo', address: source, cookie })).status, 201);
  for (let i = 0; i < 4; i++) assert.equal((await create({ address: source, cookie })).status, 201);

  assert.equal((await create({ address: '198.51.100.11', cookie })).status, 429);
  assert.equal((await create({ address: source, cookie: accountCookie('another-player') })).status, 201);
});

test('concurrent requests share the source budget and leave no extra rooms or quota entries', async t => {
  const { create, sqlite } = setup(t);
  const responses = await Promise.all(Array.from({ length: 32 }, () => create({ address: source })));
  assert.equal(responses.filter(response => response.status === 201).length, 30);
  assert.equal(responses.filter(response => response.status === 429).length, 2);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM rooms').get().n, 30);
  const counters = sqlite.prepare('SELECT bucket, attempts FROM room_creation_limits').all();
  assert.equal(counters.length, 31);
  const sourceCounter = counters.find(counter => counter.bucket.startsWith('ip:'));
  assert.match(sourceCounter.bucket, /^ip:[a-f0-9]{64}$/);
  assert.equal(sourceCounter.attempts, 30);
  assert.equal((await create({ address: '198.51.100.11' })).status, 201);
});

test('requests without a usable visitor address share a separate fallback limit', async t => {
  const { create, sqlite, env } = setup(t);
  sqlite.prepare('INSERT INTO room_creation_limits VALUES (?, ?, ?)')
    .run('ip:unavailable', Date.now() + 45000, 119);
  assert.equal((await create()).status, 201);
  assert.equal((await create({ address: '2a06:98c0:3600::103' })).status, 429);
  assert.equal((await create({ address: source })).status, 201);
  delete env.DOMINO_PASSWORD_PEPPER;
  assert.equal((await create({ address: source })).status, 429);
});
