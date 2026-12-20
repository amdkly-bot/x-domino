import assert from 'node:assert/strict';
import {readFileSync, statSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import worker from '../dist/server/index.js';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');

test('the web Worker stays below 500 KB and shares its build token with the offline cache', async () => {
  const {size} = statSync(new URL('dist/server/index.js', root));
  assert.ok(size < 500_000, `Worker is ${size} bytes`);
  const request = new Request('https://play.x-domino.com/');
  const page = await worker.fetch(request);
  const build = page.headers.get('X-Domino-Build');
  assert.match(build, /^[a-f0-9]{12}$/);
  assert.ok((await page.text()).includes(`name="x-domino-build" content="${build}"`));
  assert.ok(read('dist/public/sw.js').includes(`const buildVersion = "${build}"`));
  const assets = await import('../scripts/local-assets.mjs');
  const html = await (await worker.fetch(request)).text();
  const download = html.match(/href="(\/assets\/X-Domino-[^\"]+\.apk)"/)[1];
  for (const path of [download, '/assets/X-Domino-0.15.9396ea8b614daba7e8df.apk']) {
    const result = await worker.fetch(new Request(new URL(path, request.url)), {ASSETS:assets.localAssets});
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('Content-Type'), 'application/vnd.android.package-archive');
  }
});

test('a Worker waits for explicit activation and retains the existing cache until then', async () => {
  const listeners = {};
  const cacheNames = [];
  let activations = 0;
  const self = {addEventListener: (name, callback) => {listeners[name] = callback;}, skipWaiting: async () => {activations++;}};
  const caches = {open: async name => {
    cacheNames.push(name);
    return {add: async () => {}};
  }};
  const Request = class {};
  const source = read('worker/pwa/sw.js').replace('/* BUILD_VERSION */ null', '"a12345678901"');
  vm.runInNewContext(source, {self, caches, Request});
  const emit = async (name, fields = {}) => {
    let work;
    listeners[name]({ ...fields, waitUntil: promise => {work = promise;} });
    await work;
  };
  await emit('install');
  assert.deepEqual(cacheNames, ['x-domino-offline-a12345678901']);
  assert.equal(activations, 0);
  await emit('message', {data:{type:'ACTIVATE_UPDATE'}});
  assert.equal(activations, 1);
});

test('video range requests work with an asset binding that supplies a whole file', async () => {
  const html = await (await worker.fetch(new Request('https://play.x-domino.com/'))).text();
  const js = html.match(/src="(\/assets\/game\.[a-f0-9]+\.js)"/)[1];
  const clip = read('dist/public' + js).match(/\/assets\/gift\.[a-f0-9]+\.mp4/)[0];
  const bytes = readFileSync(new URL('dist/public' + clip, root));
  const result = await worker.fetch(new Request('https://play.x-domino.com' + clip, {headers:{Range:'bytes=3-11'}}), {
    ASSETS: {fetch: async () => new Response(bytes)}
  });
  assert.equal(result.status, 206);
  assert.equal(result.headers.get('Content-Range'), `bytes 3-11/${bytes.length}`);
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), bytes.subarray(3, 12));
});

test('the update prompt waits for home and never reloads without a click', async () => {
  let table = true;
  let reloads = 0;
  const listeners = {};
  const handlers = {};
  const notice = {hidden:true};
  const nodes = {
    'app-update-notice': notice,
    'app-update-now': {addEventListener: (_, callback) => {handlers.update = callback;}},
    'app-update-later': {addEventListener: (_, callback) => {handlers.later = callback;}}
  };
  const document = {
    documentElement:{lang:'en'}, body:{classList:{contains: () => table}},
    getElementById: id => nodes[id], querySelector: () => ({content:'previous'})
  };
  const window = {isSecureContext:true, addEventListener: (type, callback) => {listeners[type] = callback;}};
  vm.runInNewContext(read('worker/pwa/install-ui.js'), {
    window, document, navigator:{onLine:true}, URL, location:{origin:'https://play.x-domino.com', reload: () => {reloads++;}},
    matchMedia: () => ({matches:false}), fetch: async () => new Response(null, {headers:{'X-Domino-Build':'new'}})
  });
  listeners.DOMContentLoaded();
  await new Promise(setImmediate);
  assert.equal(notice.hidden, true);
  assert.equal(reloads, 0);
  table = false;
  listeners['x-domino-home']();
  assert.equal(notice.hidden, false);
  assert.equal(reloads, 0);
  await handlers.update();
  assert.equal(reloads, 1);
  handlers.later();
  assert.equal(notice.hidden, true);
});

test('/api/version reports the active build token and latest Android APK release', async () => {
  const manifest = read('android/AndroidManifest.xml');
  const expectedCode = Number(manifest.match(/android:versionCode="(\d+)"/)[1]);
  const expectedName = manifest.match(/android:versionName="([^"]+)"/)[1];
  const res = await worker.fetch(new Request('https://play.x-domino.com/api/version'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-cache');
  const buildHeader = res.headers.get('X-Domino-Build');
  assert.match(buildHeader, /^[a-f0-9]{12}$/);
  const data = await res.json();
  assert.equal(data.build, buildHeader);
  assert.equal(data.android?.versionCode, expectedCode);
  assert.equal(data.android?.versionName, expectedName);
  assert.match(data.android?.url, new RegExp(`^/assets/X-Domino-${expectedName.replaceAll('.', '\\.')}\\.[a-f0-9]{20}\\.apk$`));
  const head = await worker.fetch(new Request('https://play.x-domino.com/api/version', { method: 'HEAD' }));
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('X-Domino-Build'), buildHeader);
  assert.equal(await head.text(), '');
});

test('CafeNotify alerts turns and invites only when backgrounded and sw.js handles notificationclick and push', async () => {
  const shown = [];
  let hidden = true;
  const listeners = {};
  const storage = new Map();
  const document = {
    title: 'X DOMINO',
    hidden,
    documentElement: { lang: 'en' },
    addEventListener: (name, cb) => { listeners[name] = cb; }
  };
  Object.defineProperty(document, 'hidden', { get: () => hidden });
  const Notification = Object.assign(function FakeNotice(title, opts) {
    shown.push({ title, opts });
    this.close = () => {};
  }, { permission: 'granted', requestPermission: async () => 'granted' });
  const window = { isSecureContext: true, Notification, addEventListener: () => {}, focus: () => {} };
  const ctx = vm.createContext({
    window, document, Notification,
    location: { pathname: '/', search: '?room=ABCD2345' },
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    navigator: { serviceWorker: { getRegistration: async () => ({ showNotification: async (t, o) => shown.push({ title: t, opts: o }) }) } }
  });
  vm.runInContext(read('worker/notifications.js') + '\nglobalThis.CafeNotify = CafeNotify;', ctx);

  await ctx.CafeNotify.setEnabled(true);
  assert.equal(ctx.CafeNotify.isEnabled(), true);
  ctx.CafeNotify.turn('ABCD2345:1', 'X Domino');
  await new Promise(setImmediate);
  assert.equal(shown.length, 1);
  assert.equal(shown[0].opts.tag, 'x-domino-turn');
  assert.match(document.title, /Your turn!/);

  hidden = false;
  listeners.visibilitychange();
  assert.equal(document.title, 'X DOMINO');
  ctx.CafeNotify.turn('ABCD2345:2', 'X Domino');
  await new Promise(setImmediate);
  assert.equal(shown.length, 1);

  hidden = true;
  ctx.CafeNotify.invite('ABCD2345:Ali', 'Ali', 'ABCD2345');
  await new Promise(setImmediate);
  assert.equal(shown.length, 2);
  assert.equal(shown[1].opts.tag, 'x-domino-invite');

  // Verify sw.js wires notificationclick and push handlers cleanly.
  const swSource = read('worker/pwa/sw.js');
  assert.match(swSource, /addEventListener\('notificationclick'/);
  assert.match(swSource, /addEventListener\('push'/);

  // Verify game.html stays modular with XDominoEngine extracted into its own module.
  assert.ok(statSync(new URL('worker/game.html', root)).size < 250_000);
  assert.ok(statSync(new URL('worker/x-domino-engine.js', root)).size > 20_000);
});
