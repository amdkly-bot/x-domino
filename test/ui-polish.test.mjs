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

test('compact table HUD keeps the clock and touch actions in the same single-row header', () => {
  const table = source('table-view.css');
  const header = html.match(/<header id="table-hud"[^>]*>([\s\S]*?)<\/header>/)?.[1];
  assert.ok(header);
  const status = header.slice(header.indexOf('id="turn-banner"'), header.indexOf('id="table-hud-actions"'));
  assert.match(status, /id="turn-status-text"[\s\S]*id="timer-pill"/);
  const actions = header.slice(header.indexOf('id="table-hud-actions"'));
  for (const id of ['btn-menu', 'btn-mute', 'btn-reactions', 'btn-chat-toggle', 'chat-unread-count', 'btn-table-exit']) {
    assert.ok(actions.includes('id="' + id + '"'), id);
  }
  assert.match(header, /id="table-hud-zoom"[\s\S]*UI\.adjustTileScale/);
  const compact = table.slice(table.indexOf('@media (max-width: 700px), (max-height: 520px)'));
  assert.match(compact, /#table-hud\s*\{[^}]*grid-template-columns:\s*auto minmax\(0, 1fr\) auto/);
  assert.match(compact, /#table-hud-actions\s*\{[^}]*flex-wrap:\s*nowrap/);
  assert.match(compact, /#table-hud-actions\s*>\s*button\s*\{[^}]*inline-size:\s*40px[^}]*block-size:\s*40px/);
  assert.doesNotMatch(compact, /#table-hud-zoom[^{}]*\{[^}]*display:\s*none/);
  assert.match(html, /id="input-tile-scale"[^>]*oninput="UI\.setTileScale/);
  assert.match(html, /id="menu-table-fullscreen"[^>]*data-setup="settings"[^>]*onclick="UI\.toggleFullscreenLandscape/);
  assert.match(html, /<main id="arena" class="flex-1/);
  assert.doesNotMatch(table, /#turn-banner\s*\{[^}]*flex:\s*1 1 100%/);
});

test('chat HUD keeps the unread badge and an accessible label in both languages', () => {
  let english = false;
  const values = {};
  const button = {setAttribute: (key, value) => { values[key] = value; }};
  const context = vm.createContext({
    onlineState: {},
    t: () => english ? 'Table Chat' : 'دردشة القعدة',
    tr: (ar, en) => english ? en : ar,
    document: {getElementById: id => { assert.equal(id,'btn-chat-toggle'); return button; }},
    setNotificationCount: (id, value) => { values[id] = value; }
  });
  vm.runInContext(html.slice(html.indexOf('function setChatUnread('), html.indexOf('function countNewChatMessages(')), context);
  context.setChatUnread(3);
  assert.equal(values['chat-unread-count'],3);
  assert.match(values['aria-label'], /رسائل جديدة.*3/);
  english = true;
  context.setChatUnread(3);
  assert.equal(values['aria-label'],'Table Chat, 3 unread messages');
  context.setChatUnread(0);
  assert.equal(values['chat-unread-count'],0);
  assert.equal(values['aria-label'],'Table Chat');
});

test('hand action highlights distinguish legal moves from dimmed tiles', () => {
  assert.match(html, /extraClass \+= ' unplayable'/);
  assert.match(source('table-view.css'), /\.domino-tile\.unplayable\s*\{[^}]*brightness\(0\./);
  assert.match(source('table-view.css'), /\.domino-tile\.playable\s*\{[^}]*brightness\(1\./);
});

test('online exit dialog selects the ten-loss action only in multiplayer', () => {
  const method = html.slice(html.indexOf('exitTable() {'), html.indexOf('confirmTableExit() {'));
  const button = {dataset:{}};
  const context = vm.createContext({onlineState:{active:true,roomData:{}}, engine:{matchOver:false,turnState:'ROUND_OVER'}, t:key=>key,
    document:{getElementById:id=>id==='table-exit-dialog'?{showModal(){}}:button}});
  vm.runInContext('const ui = {' + method + '}; ui.exitTable()', context);
  assert.equal(button.dataset.i18n, 'onlineExitBtn');
  assert.match(source('i18n.js'), /onlineExitBtn: \{ ar: 'هتبلع العشرة'/);
  context.onlineState.active = false;
  vm.runInContext('ui.exitTable()', context);
  assert.equal(button.dataset.i18n, 'confirmExitBtn');
});

test('waiting for a human opponent checks for moves promptly without accelerating idle rooms or retries', () => {
  const session = {roomData:{status:'PLAYING', mySeat:0, timerKind:'player', engineState:{currentTurn:1}}, nextActionAt:20000};
  let delay;
  const context = vm.createContext({onlineState:session, document:{hidden:false}, navigator:{onLine:true},
    pollTimer:null, performance:{now:()=>1000}, clearTimeout(){}, setTimeout:(_,ms)=>{delay=ms;}});
  vm.runInContext(html.slice(html.indexOf('function scheduleRoomPoll('),html.indexOf('function syncState(')),context);
  context.scheduleRoomPoll(session);
  assert.ok(delay <= 260, 'remote turn detection delay was ' + delay);
  session.lastPollStartedAt = 700;
  context.scheduleRoomPoll(session);
  assert.ok(delay >= 120 && delay <= 160, 'slow responses should not add the full polling interval');
  session.roomData.timerKind = 'bot';
  session.nextActionAt = 1240;
  context.scheduleRoomPoll(session);
  assert.ok(delay >= 240 && delay <= 330);
  session.roomData.timerKind = 'player';
  session.nextActionAt = 20000;
  session.roomData.engineState.currentTurn = 0;
  context.scheduleRoomPoll(session);
  assert.ok(delay >= 900);
  session.connectionLost = true;
  session.pollFailures = 3;
  context.scheduleRoomPoll(session);
  assert.ok(delay >= 4000);
});

test('a confirmed online play paints the authoritative table only once with input unlocked', async () => {
  const session = {active:true,roomCode:'ABCD',revision:1,roomData:{engineState:{roundNumber:1},turnVersion:1}};
  let paints = 0;
  let lockedAtApply;
  const context = vm.createContext({onlineState:session, onlineBusy:false, networkMoveActions:new Set(['play']),
    isHumanActingTurn:()=>true, performanceReport:null, selectedTileId:'tile', clientUUID:()=> 'move',
    document:{hidden:false}, renderBoard(){},renderHand(){},updateDecisionBar(){},updateStatusHeader(){},
    renderAll(){paints++;},roomRequest:async()=>({revision:2,turnVersion:2}),
    applyRoom(data){lockedAtApply=Boolean(session.pendingMove);session.revision=data.revision;paints++;},scheduleRoomPoll(){}});
  vm.runInContext(html.slice(html.indexOf('async function onlineAction('),html.indexOf('function toAbsoluteSeat(')),context);
  assert.equal(await context.onlineAction('play',{tileId:'tile'}),true);
  assert.equal(lockedAtApply,false);
  assert.equal(paints,1);
});

test('finished matches leave immediately through the common exit control', () => {
  const method = html.slice(html.indexOf('exitTable() {'), html.indexOf('confirmTableExit() {'));
  for (const active of [true,false]) {
    const calls = [];
    const context = vm.createContext({engine:{matchOver:true},onlineState:{active},
      leaveOnlineRoom:()=>calls.push('online'), leaveLocalMatch:()=>calls.push('local')});
    vm.runInContext('const ui = {' + method + '}; ui.exitTable()',context);
    assert.deepEqual(calls,[active?'online':'local']);
  }
});

test('both final result views offer exit during the new-match countdown', () => {
  const exits = [{hidden:true},{hidden:true}];
  const next = {};
  const context = vm.createContext({engine:{turnState:'ROUND_OVER',matchOver:true},
    onlineState:{active:true,mySeat:0,roomData:{seats:[{}],roundReadyAt:Date.now()+10000}},
    document:{querySelectorAll:()=>exits},cafeId:()=>next,tr:ar=>ar});
  vm.runInContext(html.slice(html.indexOf('function refreshRoundCountdown('),html.indexOf('function renderRoundReadiness(')),context);
  context.refreshRoundCountdown();
  assert.deepEqual(exits.map(exit=>exit.hidden),[false,false]);
  assert.equal(next.disabled,true);
});


test('a board target commits a touch on release, keeps click support, and ignores a drag onto the target', () => {
  const played = [];
  const target = {dataset:{arm:'center'}};
  const context = vm.createContext({handleTargetClick:arm=>played.push(arm),
    closestBoardTarget:()=>target, document:{elementFromPoint:()=>target}});
  const start = html.indexOf('function bindBoardTarget(');
  assert.ok(start >= 0);
  vm.runInContext(html.slice(start,html.indexOf('function renderBoard(',start)),context);
  context.bindBoardTarget(target,[target]);
  const touch = {isPrimary:true,button:0,pointerType:'touch',pointerId:1,clientX:5,clientY:5};
  target.onpointerup(touch);
  assert.deepEqual(played,[]);
  target.onpointerdown(touch);
  target.onpointerup(touch);
  target.onclick({...touch,detail:1});
  assert.deepEqual(played,['center']);
  target.onpointerdown({...touch,pointerType:'mouse'});
  target.onclick({detail:1,pointerType:'mouse'});
  assert.deepEqual(played,['center','center']);
});


test('a pending move paints a separate tile and disappears when the server advances the turn', () => {
  const tile={id:'tile',a:6,b:6};
  const session={mySeat:0,roomData:{turnVersion:5},pendingPlay:{tileId:'tile',arm:'center',turnVersion:5}};
  const board={center:null};
  const children=[];
  const context=vm.createContext({onlineState:session,engine:{board,hands:[[tile]]},boardPreview:undefined,
    document:{createElement:()=>({dataset:{},style:{},setAttribute(){}})},
    createTileHTML:move=>move.id});
  const start=html.indexOf('function renderPendingBoardTile(');
  assert.ok(start>=0);
  vm.runInContext(html.slice(start,html.indexOf('function renderBoard(',start)),context);
  const layer={appendChild:node=>children.push(node)};
  context.renderPendingBoardTile(layer,{cx:100,cy:120,preferredSize:18});
  assert.equal(children[0].dataset.pendingBoardTile,'tile');
  assert.equal(children[0].dataset.boardTile,undefined);
  assert.equal(board.center,null);
  assert.equal(children[0].style.top,'120px');
  session.roomData.turnVersion=6;
  context.renderPendingBoardTile(layer,{cx:100,cy:120,preferredSize:18});
  assert.equal(children.length,1);
});

test('a mobile online turn handoff keeps the opponent tile visible and skips flight geometry', async () => {
  const ui = source('club-ui.js');
  const start = ui.indexOf('function skipMobileTurnHandoffAnimation(');
  assert.ok(start >= 0);
  const tile = {classList:{add:()=>assert.fail('The board tile must stay visible')}};
  const caption = {classList:{remove(){}},textContent:''};
  let paints = 0;
  const context = vm.createContext({
    onlineState:{active:true,mySeat:0}, engine:{currentTurn:0,turnState:'NORMAL',playerNames:['Me','Right','Top','Left']},
    matchMedia:query=>({matches:query==='(any-pointer: coarse)'}), Element:{prototype:{animate(){}}},
    seatElement:()=>null, centerOf:()=>assert.fail('No flight geometry on a mobile handoff'),
    document:{hidden:false,querySelector:()=>tile,getElementById:()=>caption}, CSS:{escape:id=>id},
    moveSequence:1, setTimeout(){}, CafeAudio:{play(){paints++;}}
  });
  vm.runInContext(ui.slice(start,ui.indexOf('function queueRoundResult(',start)),context);
  const event={type:'PLAY',player:3,tile:{id:'left-tile',a:2,b:5}};
  await context.showMove(event);
  assert.match(caption.textContent,/2\/5/);
  assert.equal(paints,1);
  assert.equal(context.skipMobileTurnHandoffAnimation(3),true);
  assert.equal(context.skipMobileTurnHandoffAnimation(0),false);
  context.engine.currentTurn=1;
  assert.equal(context.skipMobileTurnHandoffAnimation(3),false);
  context.engine.currentTurn=0;
  context.onlineState.active=false;
  assert.equal(context.skipMobileTurnHandoffAnimation(3),false);
});


test('peer catch-up queues only the newest animation and uses short flight and landing timings', () => {
  const ui = source('club-ui.js');
  const events = Array.from({length:3}, (_, id) => ({type:'PLAY',id}));
  const context = vm.createContext({
    onlineState:{active:true,roomData:{roundKey:'round'}}, engine:{publicEvents:events},
    document:{hidden:false}, isBoardMove:event=>event.type==='PLAY',
    moveRound:'round', movesSeen:0, moveSequence:0, moveQueue:[{type:'PLAY',id:-1}],
    moveRunning:false, playMoveQueue(){}, resetMoveDisplay(){},
  });
  vm.runInContext(ui.slice(ui.indexOf('const giftFlightDuration'),ui.indexOf('function seatElement(')),context);
  assert.equal(context.replayMoves(),80);
  assert.deepEqual(Array.from(context.moveQueue,event=>event.id),[2]);
  assert.equal(vm.runInContext("moveDuration({type:'GIVE'})",context),150);
  assert.match(source('table-view.css'), /animation: tileLandPop 0\.1s\b/);
  assert.match(ui,/tile\.firstElementChild\.classList\.remove\('tile-just-placed'\);[\s\S]*?tile\.classList\.add\('board-flight-hidden'\)/);
});
