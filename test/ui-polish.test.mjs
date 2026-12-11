import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import worker from '../dist/server/index.js';
import {localAssets} from '../scripts/local-assets.mjs';

const source = name => readFileSync(new URL(`../worker/${name}`, import.meta.url), 'utf8');
const html = source('game.html');
const css = source('club-home.css');

test('the active turn timer is visible and turns red at five seconds without leaking into the next turn', () => {
  let now = 0;
  let tick;
  const classes = new Set(['hidden']);
  const pill = {classList:{add: key => classes.add(key), remove: (...keys) => keys.forEach(key => classes.delete(key)),
    toggle: (key, value) => value ? classes.add(key) : classes.delete(key)}};
  const context = vm.createContext({
    turnClock: null, timerInterval: null, onlineState: {}, engine: {currentTurn:0}, localTurnSeconds:20,
    performance: {now: () => now}, setInterval: fn => {tick = fn;}, clearInterval() {}, tr: (_, en) => en,
    document: {hidden:false, getElementById: () => pill, querySelector: () => null, querySelectorAll: () => []}
  });
  vm.runInContext(html.slice(html.indexOf('function setTurnClock('), html.indexOf('function handleLocalTimeout(')), context);
  context.setTurnClock('one', 20000, false);
  assert.equal(classes.has('hidden'), false);
  assert.equal(pill.textContent, '20s');
  now = 14000;
  tick();
  assert.equal(classes.has('timer-urgent'), false);
  now = 15000;
  tick();
  assert.equal(classes.has('timer-urgent'), true);
  context.stopTurnTimer();
  assert.ok(classes.has('hidden') && !classes.has('timer-urgent'));
});

test('decision controls sit outside the arena and hand, and touch sizes are isolated from tile skins', () => {
  assert.match(html, /<\/main>\s*<div id="decision-bar"[^>]+>[^]*?<footer/);
  assert.doesNotMatch(css, /#decision-bar\s*\{[^}]*top:\s*50%/);
  assert.doesNotMatch(html, /#dcfbb8/i);
  assert.match(css, /@media \(any-pointer: coarse\)[^]*?min-block-size:\s*40px/);
});

test('an invite response includes OpenGraph title, description and a served absolute image', async () => {
  const response = await worker.fetch(new Request('https://play.x-domino.com/?room=ABCDEFGH'));
  assert.equal(response.status, 200);
  const head = (await response.text()).split('</head>')[0];
  for (const key of ['title', 'description', 'image']) assert.match(head, new RegExp(`property="og:${key}" content="[^\"]+"`));
  const image = new URL(head.match(/property="og:image" content="([^"]+)"/)[1]);
  assert.equal(image.origin, 'https://play.x-domino.com');
  const artwork = await worker.fetch(new Request(image), {ASSETS:localAssets});
  assert.equal(artwork.status, 200);
  assert.match(artwork.headers.get('Content-Type'), /^image\//);
});

test('all declarative UI labels have nonempty Arabic and English translations', () => {
  const context = vm.createContext({window: {}, localStorage: {getItem: () => null}});
  vm.runInContext(source('i18n.js') + '\nglobalThis.strings = i18nStrings;', context);
  const keys = new Set([...html.matchAll(/data-i18n(?:-placeholder|-title|-aria)?="([\w]+)"/g)].map(match => match[1]));
  const missing = [...keys].filter(key => !context.strings[key]?.ar || !context.strings[key]?.en);
  assert.deepEqual(missing, []);
});

test('the friends drawer reports a missing username in the selected language', async () => {
  let english = false;
  const context = vm.createContext({
    URL, AbortSignal, onlineState: {}, location: new URL('https://play.x-domino.com'),
    tr: (ar, en) => english ? en : ar,
    fetch: async () => ({ok:false, status:404, json:async () => ({error:'مفيش حساب باليوزر نيم ده.'})})
  });
  const ui = source('club-ui.js');
  vm.runInContext(ui.slice(ui.indexOf('async function friendsRequest('), ui.indexOf('function setNotificationCount(')), context);
  await assert.rejects(context.friendsRequest('request', {username:'missing'}), /مفيش حساب باليوزر نيم ده/);
  english = true;
  await assert.rejects(context.friendsRequest('request', {username:'missing'}), /No account found with that username/);
});

test('leaderboard controls expose three translated seasons and ranked player actions', () => {
  const html = readFileSync(new URL('../worker/game.html', import.meta.url), 'utf8');
  const home = readFileSync(new URL('../worker/club-home.js', import.meta.url), 'utf8');
  const social = readFileSync(new URL('../worker/club-ui.js', import.meta.url), 'utf8');
  for (const season of ['all','weekly','monthly']) {
    assert.match(html, new RegExp('data-leaderboard-season="'+season+'"'));
  }
  assert.match(home, /searchParams|URLSearchParams/);
  assert.match(home, /UI\.openRankedPlayer\(this\.dataset\.player\)/);
  assert.match(social, /profile\.variant[\s\S]{0,120}friendsRequest\('requestRanked'/);
  assert.match(html, /id="bot-difficulty"[\s\S]*value="easy"[\s\S]*value="professional"/);
});
