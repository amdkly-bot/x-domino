import assert from 'node:assert/strict';
import {createHash, randomBytes, randomUUID} from 'node:crypto';
import test from 'node:test';
import worker from '../dist/server/index.js';
import {localDatabase} from '../scripts/local-database.mjs';

function fixture(t) {
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,11,11,12)});
  const {env,sqlite} = localDatabase();
  t.after(() => sqlite.close());
  function client(name, address) {
    const headers = {'X-Player-Key':randomUUID(),'Content-Type':'application/json'};
    if (address) headers['CF-Connecting-IP'] = address;
    if (name) {
      const token = randomBytes(32).toString('hex');
      const fingerprint = createHash('sha256').update(token).digest('hex');
      sqlite.prepare('INSERT INTO accounts (id,username,nickname,avatar,password_hash,password_salt) VALUES (?,?,?,?,?,?)')
        .run(name,name,name,'moallem','','');
      sqlite.prepare('INSERT INTO account_sessions VALUES (?,?,?)').run(fingerprint,name,Date.now()+600000);
      headers.Cookie = '__Host-domino_session=' + token;
    }
    return (path, body) => worker.fetch(new Request('https://domino.test/api/'+path, {
      method:body ? 'POST' : 'GET',headers,body:body && JSON.stringify(body)
    }),env);
  }
  return {client};
}

test('chat reserves only one remaining slot under concurrency and room sync continues', async t => {
  const {client} = fixture(t);
  const host = client();
  const guest = client();
  const {roomCode} = await (await host('rooms',{action:'create'})).json();
  const path = 'rooms/'+roomCode;
  await guest(path,{action:'join'});
  const send = who => who(path,{action:'chat',message:'أهلا'});
  for (let i=0;i<5;i++) assert.equal((await send(host)).status,200);
  const responses = await Promise.all([send(host),send(host),send(host)]);
  assert.deepEqual(responses.map(response => response.status).sort(),[200,429,429]);
  for (const response of responses.filter(response => response.status === 429)) {
    assert.equal(response.headers.get('Retry-After'),'10');
    assert.equal((await response.json()).code,'CHAT_RATE_LIMIT');
  }
  assert.equal((await guest(path)).status,200);
  assert.equal((await send(guest)).status,200);
  t.mock.timers.tick(10000);
  assert.equal((await send(host)).status,200);
});

test('quickJoin also limits requests from one trusted source across guest identities', async t => {
  const {client} = fixture(t);
  const search = who => who('rooms',{action:'quickJoin',variant:'fives'});
  for (let i=0;i<60;i++) assert.equal((await search(client(null,'192.0.2.14'))).status,200);
  const blocked = await search(client(null,'192.0.2.14'));
  assert.equal(blocked.status,429);
  assert.equal(blocked.headers.get('Retry-After'),'60');
  assert.equal((await search(client(null,'192.0.2.15'))).status,200);
});

test('friend username and quickJoin use independent rate limits and miss responses consume a slot', async t => {
  const {client} = fixture(t);
  const alice = client('alice');
  const bob = client('bob');
  const search = who => who('friends',{action:'request',username:'nickname_missing'});
  const quick = who => who('rooms',{action:'quickJoin',variant:'classic'});
  for(let i=0;i<10;i++) assert.equal((await search(alice)).status,404);
  const friendLimit = await search(alice);
  assert.equal(friendLimit.status,429);
  assert.equal(friendLimit.headers.get('Retry-After'),'60');
  assert.equal((await friendLimit.json()).code,'FRIEND_SEARCH_RATE_LIMIT');
  assert.equal((await alice('friends?count=1')).status,200);
  assert.equal((await search(bob)).status,404);
  for(let i=0;i<8;i++) assert.equal((await quick(alice)).status,200);
  const quickLimit = await quick(alice);
  assert.equal(quickLimit.status,429);
  assert.equal((await quickLimit.json()).code,'QUICK_JOIN_RATE_LIMIT');
  assert.equal((await quick(bob)).status,200);
  t.mock.timers.tick(60000);
  assert.equal((await quick(alice)).status,200);
  assert.equal((await search(alice)).status,404);
});
