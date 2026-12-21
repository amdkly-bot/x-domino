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
  assert.match(status, /id="hud-target-limit"[\s\S]*id="turn-status-text"[\s\S]*id="timer-pill"/);
  const actions = header.slice(header.indexOf('id="table-hud-actions"'));
  for (const id of ['btn-menu', 'btn-mute', 'btn-reactions', 'btn-chat-toggle', 'chat-unread-count', 'btn-table-exit']) {
    assert.ok(actions.includes('id="' + id + '"'), id);
  }
  assert.match(header, /id="table-hud-zoom"[\s\S]*UI\.adjustTileScale/);
  const compact = table.slice(table.indexOf('@media (max-width: 700px), (max-height: 520px)'));
  assert.match(compact, /#table-hud\s*\{[^}]*grid-template-columns:\s*auto minmax\(0, 1fr\) auto/);
  assert.match(compact, /#table-hud-actions\s*\{[^}]*flex-wrap:\s*nowrap/);
  assert.match(compact, /#table-hud-actions\s*>\s*button\s*\{[^}]*inline-size:\s*34px[^}]*block-size:\s*34px/);
  assert.match(table, /#table-hud :is\(#turn-indicator-dot, #turn-status-text, #timer-pill\)\s*\{\s*display:\s*none !important;\s*\}/);
  assert.match(source('club-home.css'), /\.moment-clip\s*\{[\s\S]*?width:\s*118px;[\s\S]*?\.moment-clip \.reaction-face\s*\{[\s\S]*?object-fit:\s*contain;/);
  assert.match(compact, /#table-hud-zoom\s*\{[^}]*grid-column:\s*2;[^}]*grid-row:\s*1;[^}]*justify-self:\s*center;[^}]*display:\s*inline-flex;/);
  assert.match(table, /#move-caption\s*\{\s*display:\s*none !important;\s*\}/);
  assert.match(html, /data-setup="settings table"[\s\S]*?id="input-tile-scale"[^>]*oninput="UI\.setTileScale/);
  assert.match(html, /id="menu-table-fullscreen"[^>]*data-setup="settings table"[^>]*onclick="UI\.toggleFullscreenLandscape/);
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

test('two-player table keeps the wooden board pinned to the center grid track', () => {
  const css = source('table-view.css');
  assert.match(css, /body\.at-table #table-row > #seat-left\s*\{\s*grid-column:\s*1;\s*\}/);
  assert.match(css, /body\.at-table #table-row > #seat-right\s*\{\s*grid-column:\s*3;\s*\}/);
  assert.match(css, /body\.at-table #wooden-table\s*\{[\s\S]*?grid-column:\s*2;/);
});

test('friends list sorts active tables first and shows a direct labeled Join Table button', () => {
  const ui = source('club-ui.js');
  const slice = ui.slice(ui.indexOf('function filterClubFriends()'), ui.indexOf('async function followClubFriend('));
  const list = { innerHTML: '', querySelector() { return null; } };
  const context = vm.createContext({
    clubFriendsData: {
      players: [
        { uid: 'u_off', nickname: 'Offline', avatar: 'a', level: 5, wins: 4, place: 1, presence: 'offline' },
        { uid: 'u_play', nickname: 'Playing', avatar: 'a', level: 2, wins: 1, place: 2, presence: 'playing', activity: { canJoin: true, canWatch: false, approval: false } },
        { uid: 'u_on', nickname: 'Online', avatar: 'a', level: 3, wins: 2, place: 3, presence: 'online' }
      ]
    },
    onlineState: { active: false },
    CHARACTERS: [{ id: 'a' }],
    document: {
      getElementById(id) {
        if (id === 'club-friends-search') return { value: '' };
        if (id === 'friends-list') return list;
        return null;
      }
    },
    isEn: () => false,
    tr: ar => ar,
    renderAvatarSVG: () => '<svg></svg>',
    escapeHTML: value => value,
    friendActionButton: () => ''
  });
  vm.runInContext(slice + '\nfilterClubFriends();', context);
  assert.ok(list.innerHTML.indexOf('u_play') < list.innerHTML.indexOf('u_on'));
  assert.ok(list.innerHTML.indexOf('u_on') < list.innerHTML.indexOf('u_off'));
  assert.match(list.innerHTML, /class="club-table-join-btn"[^>]*>انضم للطاولة<\/button>/);
});

test('speech bubble tail stays behind text in RTL and chat renders optimistically on send', async () => {
  const css = source('table-view.css');
  assert.match(css, /\.cafe-bubble\s*\{[\s\S]*?isolation:\s*isolate;/);
  assert.match(css, /\.cafe-bubble::before\s*\{[\s\S]*?z-index:\s*-1;[\s\S]*?left:\s*40%;[\s\S]*?right:\s*auto;/);
  assert.match(css, /\.cafe-bubble:is\(\[data-side="top"\], \[data-side="bottom"\]\)::before\s*\{[\s\S]*?left:\s*-5px;[\s\S]*?right:\s*auto;/);

  const html = source('game.html');
  const slice = html.slice(html.indexOf('function renderChatMessages('), html.indexOf('function renderAvatarPicker('));
  const list = { innerHTML: '', scrollTop: 0, scrollHeight: 50 };
  const input = { value: 'عم سعيد الحلواني' };
  let resolveSend;
  const context = vm.createContext({
    onlineState: { active: true, watchKey: null, mySeat: 0, roomData: { seats: [{ uid: 'u1', name: 'علي' }], chat: [] } },
    onlineBusy: false,
    mutedPlayers: new Set(),
    account: null,
    config: { playerName: 'علي' },
    tr: ar => ar,
    escapeHTML: value => value,
    document: {
      getElementById(id) {
        if (id === 'chat-messages-list') return list;
        if (id === 'input-chat-msg') return input;
        return { textContent: '', classList: { toggle() {} } };
      }
    },
    onlineAction() {
      return new Promise(resolve => { resolveSend = resolve; });
    }
  });
  vm.runInContext(slice, context);
  const pending = context.sendChatForm({ preventDefault() {} });
  assert.equal(input.value, '');
  assert.match(list.innerHTML, /عم سعيد الحلواني/);
  assert.match(list.innerHTML, /opacity-70/);
  resolveSend(true);
  await pending;
});

test('in-game menu shows only compact table controls and routes leave through exit confirmation', () => {
  const html = source('game.html');
  assert.match(html, /id="table-orientation"[\s\S]*?|data-setup="settings table" id="table-orientation"/);
  assert.match(html, /id="menu-table-fullscreen" data-setup="settings table"/);
  assert.match(html, /data-setup="appearance settings table"/);
  assert.match(html, /data-setup="settings table" id="setup-host-watch"/);
  assert.match(html, /id="menu-copy-room-link" data-setup="table"[^>]*onclick="UI\.copyRoomInvite\(\)"/);
  assert.match(html, /document\.getElementById\('setup-tile-color-group'\)\.hidden = false;/);
  assert.match(html, /id="leave-current-room"[^>]*onclick="UI\.requestTableExitFromMenu\(\)"/);
  assert.match(html, /if \(mode === 'settings' && \(engine \|\| onlineState\.active\)\) mode = 'table';/);
  assert.match(source('i18n.js'), /continuePlayBtn:\s*\{\s*ar:\s*'هتكمل'/);
});

test('emoji and cafe throwables picker renders a clean 5-column icon-only grid without labels or coins', () => {
  const js = source('table-view.js');
  const css = source('table-view.css');
  assert.match(js, /row\.classList\.add\('cafe-throw-grid'\)/);
  assert.match(js, /button\.classList\.add\('cafe-throw-tile'\)/);
  assert.doesNotMatch(js, /cost\s*\?\s*' · '\s*\+\s*cost\s*\+\s*' 🪙'/);
  assert.match(css, /\.cafe-options\.cafe-throw-grid\s*\{[^}]*grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /button\.cafe-throw-tile\s*\{[^}]*font-size:\s*28px/);
});

test('decision bar stacks above the wooden table apron on desktop viewports', () => {
  const css = source('table-view.css');
  assert.match(css, /body\.at-table #decision-bar\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*35;/);
});

test('CafeFeel applies trauma-based shake that decays to rest, yields during drag, respects reduced motion, and deduplicates tile cues', () => {
  const tableJs = source('table-view.js');
  const slice = tableJs.slice(tableJs.indexOf('const CafeFeel = (() => {'));
  let reduced = false;
  let rafCallback = null;
  const tableEl = { style: { transform: '' } };
  const vibrations = [];
  const dragState = { active: false };
  const context = vm.createContext({
    dragState,
    matchMedia: () => ({ matches: reduced }),
    navigator: { vibrate: pattern => vibrations.push(pattern) },
    performance: { now: () => 1000 },
    requestAnimationFrame: cb => { rafCallback = cb; return 1; },
    cancelAnimationFrame: () => { rafCallback = null; },
    setTimeout,
    clearTimeout,
    document: { hidden: false, getElementById: id => (id === 'wooden-table' ? tableEl : null) }
  });
  vm.runInContext(slice + '\nglobalThis.CafeFeel = CafeFeel;', context);

  // Regular vs double vs large classification & duplicate suppression
  const firstTier = context.CafeFeel.onTileLand({ tile: { id: '6-6', a: 6, b: 6 }, type: 'PLAY', points: 0 }, null, 'r1');
  assert.equal(firstTier, 'medium');
  assert.equal(context.CafeFeel.onTileLand({ tile: { id: '6-6', a: 6, b: 6 }, type: 'PLAY', points: 0 }, null, 'r1'), false);
  assert.equal(vibrations.length, 1);

  // Trauma shakes table visually, yields during drag, then snaps cleanly to '' at rest
  assert.ok(context.CafeFeel.getTrauma() > 0.3);
  rafCallback(16);
  assert.match(tableEl.style.transform, /translate3d\(/);
  dragState.active = true;
  rafCallback(32);
  assert.equal(tableEl.style.transform, '');
  dragState.active = false;
  for (let t = 48; t <= 1200 && rafCallback; t += 48) {
    const fn = rafCallback;
    rafCallback = null;
    fn(t);
  }
  assert.equal(context.CafeFeel.getTrauma(), 0);
  assert.equal(tableEl.style.transform, '');

  // Reduced motion disables shake completely
  reduced = true;
  context.CafeFeel.addTrauma(0.8);
  assert.equal(context.CafeFeel.getTrauma(), 0);
});

test('turn input buffer queues an early tile tap and consumes it when the human turn opens within 180ms', () => {
  const start = html.indexOf('const TURN_INPUT_BUFFER_MS = 180;');
  const end = html.indexOf('function handleTargetClick(');
  let now = 1000;
  let acting = false;
  const context = vm.createContext({
    performance: { now: () => now },
    setTimeout: () => 1,
    clearTimeout() {},
    onlineState: { active: false, watchKey: null, mySeat: 0 },
    reorderMode: false,
    selectedTileId: null,
    engine: {
      turnState: 'PLAYING',
      hands: [[{ id: '3-5', a: 3, b: 5 }]],
      getLegalMovesForPlayer: () => [{ tileId: '3-5', arm: 'right' }]
    },
    isHumanActingTurn: () => acting,
    updateDecisionBar() {},
    renderHand() {},
    renderBoard() {},
    updateStatusHeader() {},
    showBoardToast() {},
    document: { querySelectorAll: () => [], querySelector: () => null }
  });
  vm.runInContext(html.slice(start, end), context);

  // Tap slightly before turn unlocks -> buffered, not selected yet
  context.handleTileClick({ id: '3-5', a: 3, b: 5 }, true, false);
  assert.equal(context.selectedTileId, null);

  // Turn opens 100ms later -> buffer consumed and tile selected automatically
  now = 1100;
  acting = true;
  assert.equal(context.consumeTurnInputBuffer(), true);
  assert.equal(context.selectedTileId, '3-5');

  // Expired buffer (>180ms) is ignored
  acting = false;
  context.selectedTileId = null;
  context.handleTileClick({ id: '3-5', a: 3, b: 5 }, true, false);
  now = 1350;
  acting = true;
  assert.equal(context.consumeTurnInputBuffer(), false);
  assert.equal(context.selectedTileId, null);
});

test('table visuals define per-theme spotlight lighting, smart tile contrast, safe areas, and live shop preview', () => {
  const tableCss = source('table-view.css');
  const tableJs = source('table-view.js');
  // Per-theme lighting & smart tile contrast
  assert.match(tableCss, /--felt-spotlight:/);
  assert.match(tableCss, /html\[data-cafe-theme="khan"\][\s\S]*--felt-spotlight:/);
  assert.match(tableCss, /html\[data-cafe-theme="vip"\][\s\S]*--felt-spotlight:/);
  assert.match(tableCss, /html\[data-cafe-skin="emerald"\] body\.at-table #board-tiles-layer \.domino-tile:not\(\.last-played\)/);
  // HUD active-turn shape/label + side seat clamp + safe areas
  assert.match(tableCss, /\.compact-seat-badge \.seat-turn-label::before\s*\{[^}]*content:\s*"▸"/);
  assert.match(tableCss, /:is\(#seat-left,\s*#seat-right\) \.truncate\s*\{[^}]*-webkit-line-clamp:\s*2/);
  assert.match(tableCss, /body\.at-table #decision-bar\s*\{[^}]*env\(safe-area-inset-left\)/);
  // Shop live mini-table preview & clear state badges
  assert.match(tableJs, /stage\.id = 'shop-live-preview'/);
  assert.match(tableJs, /cafe-shop-badge--/);
  assert.match(tableCss, /\.cafe-shop-live-stage\[data-preview-theme="vip"\]/);
  assert.match(tableCss, /\.cafe-shop-badge--locked/);
});

test('AudioManager routes through a master limiter, ducks ambience independently of player volume, applies tension hysteresis, and plays custom SFX', async () => {
  const audioSrc = source('audio-manager.js');
  const connections = [];
  const duckTargets = [];
  let releaseCb = null;
  let nowMs = 1000;
  let startedNodes = 0;

  const makeParam = (onTarget) => ({
    value: 0,
    setValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime(v) { onTarget?.(v); }
  });

  class FakeAudioContext {
    state = 'running';
    currentTime = 1;
    sampleRate = 8000;
    destination = { kind: 'destination' };
    createGain() {
      const node = { kind: 'gain', gain: makeParam(v => node._onTarget?.(v)), connect(dest) { connections.push([node, dest]); }, disconnect() {} };
      return node;
    }
    createDynamicsCompressor() {
      const comp = {
        kind: 'limiter',
        threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 },
        attack: { value: 0 }, release: { value: 0 },
        connect(dest) { connections.push([comp, dest]); }
      };
      return comp;
    }
    createBuffer() { return { getChannelData: () => new Float32Array(16) }; }
    createOscillator() {
      return {
        type: 'sine', frequency: makeParam(),
        connect() {}, disconnect() {},
        start() { startedNodes++; }, stop() {}
      };
    }
    createBufferSource() {
      return {
        buffer: null, loop: false,
        connect() {}, disconnect() {},
        start() { startedNodes++; }, stop() {}
      };
    }
    createBiquadFilter() {
      return { type: 'bandpass', Q: { value: 1 }, frequency: { value: 1000 }, connect() {}, disconnect() {} };
    }
    async resume() {}
  }

  const context = vm.createContext({
    window: { AudioContext: FakeAudioContext },
    document: { hidden: false, addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {} },
    performance: { now: () => nowMs },
    setTimeout: (fn) => { releaseCb = fn; return 1; },
    clearTimeout() {}
  });
  vm.runInContext(audioSrc, context);
  const audio = vm.runInContext('CafeAudio', context);
  await audio.unlock();

  // Verify bus routing: ambience -> ambienceDuck -> master -> limiter -> destination
  assert.ok(audio.master && audio.limiter && audio.ambienceDuck);
  assert.ok(connections.some(([a, b]) => a === audio.buses.ambience && b === audio.ambienceDuck));
  assert.ok(connections.some(([a, b]) => a === audio.ambienceDuck && b === audio.master));
  assert.ok(connections.some(([a, b]) => a === audio.buses.effects && b === audio.master));
  assert.ok(connections.some(([a, b]) => a === audio.master && b === audio.limiter));
  assert.ok(connections.some(([a, b]) => a === audio.limiter && b === audio.context.destination));

  // Ducking dips ambienceDuck without modifying player's ambience channel setting
  audio.ambienceDuck._onTarget = v => duckTargets.push(v);
  const beforeVol = audio.get('ambience').volume;
  audio.play('double');
  assert.equal(audio.get('ambience').volume, beforeVol);
  assert.ok(duckTargets.some(v => v < 0.7));
  releaseCb();
  assert.equal(duckTargets.at(-1), 1);

  // Custom SFX + hover cooldown
  const beforeBomb = startedNodes;
  audio.play('bomb');
  audio.play('shibshib');
  audio.play('coffee');
  audio.play('score');
  assert.ok(startedNodes > beforeBomb + 6);

  const beforeHover = startedNodes;
  audio.play('hover');
  audio.play('hover'); // suppressed by cooldown
  assert.equal(startedNodes - beforeHover, 2);
  nowMs += 80;
  audio.play('hover');
  assert.equal(startedNodes - beforeHover, 4);

  // Tension hysteresis
  assert.equal(audio.setTension(0.65), 0);
  assert.equal(audio.setTension(0.75), 1);
  assert.equal(audio.setTension(0.65), 1);
  assert.equal(audio.setTension(0.55), 0);
});

test('performance budget: cached tile SVG rendering, bot AI, throttled turn clock, drag rect cache, and GPU-composited halo stay under 16.67ms', () => {
  const tableCss = source('table-view.css');

  // 1. GPU-composited turn halo (no box-shadow keyframe animation) + CSS contain on hot layers
  const haloBlock = tableCss.match(/@keyframes seatTurnHalo\s*\{[\s\S]*?\n\}/)?.[0] || '';
  assert.ok(haloBlock.includes('opacity') && haloBlock.includes('transform'));
  assert.doesNotMatch(haloBlock, /box-shadow/);
  assert.match(tableCss, /#board-targets-layer\s*\{[^}]*contain:\s*layout style/);
  assert.match(tableCss, /\.compact-seat-badge\s*\{[^}]*contain:\s*layout style/);
  assert.match(tableCss, /#player-hand-container\s*\{[^}]*contain:\s*layout style/);

  // 2. Drag preview caches target rects once per drag instead of querying DOM every frame
  assert.match(html, /const cacheDragTargets = \(\) =>/);
  assert.match(html, /renderBoard\(\);\s*cacheDragTargets\(\);/);

  // 3. Turn clock skips redundant DOM writes when the integer second has not changed
  let now = 0;
  let tick;
  let writes = 0;
  const pill = {
    set textContent(v) { writes++; this._t = v; },
    get textContent() { return this._t; },
    classList: { add() {}, remove() {}, toggle() {} }
  };
  const clockCtx = vm.createContext({
    turnClock: null, timerInterval: null, onlineState: {}, engine: { currentTurn: 0 }, localTurnSeconds: 20,
    performance: { now: () => now }, setInterval: fn => { tick = fn; }, clearInterval() {}, tr: (_, en) => en,
    document: { hidden: false, getElementById: () => pill, querySelector: () => null, querySelectorAll: () => [] }
  });
  vm.runInContext(html.slice(html.indexOf('function setTurnClock('), html.indexOf('function handleLocalTimeout(')), clockCtx);
  clockCtx.setTurnClock('perf', 20000, false);
  assert.equal(writes, 1);
  for (const ms of [100, 200, 400, 600, 800]) { now = ms; tick(); }
  assert.equal(writes, 1); // still 20s -> zero redundant DOM writes
  now = 1100;
  tick();
  assert.equal(writes, 2); // changed to 19s -> updated once

  // 4. Cached pip SVG rendering + AI decision frame-budget check (< 16.67ms for 100 tiles + 20 AI decisions)
  const tileSlice = html.slice(html.indexOf('const pipDotsCache = (() => {'), html.indexOf('function computeOrientedVisualTile('));
  const tileCtx = vm.createContext({});
  vm.runInContext(tileSlice + '\nglobalThis.createTileHTML = createTileHTML;', tileCtx);
  const t0 = performance.now();
  for (let i = 0; i < 100; i++) {
    const out = tileCtx.createTileHTML({ a: i % 7, b: (i * 3) % 7 }, { halfSize: 24 });
    assert.ok(out.includes('domino-tile'));
  }
  const tileMs = performance.now() - t0;
  assert.ok(tileMs < 16.67, `100 tile renders took ${tileMs.toFixed(2)}ms (budget < 16.67ms)`);

  const rules = source('x-domino-engine.js');
  const aiCtx = vm.createContext({});
  const { XDominoEngine, XDominoAI } = vm.runInContext(rules + '\n({ XDominoEngine, XDominoAI })', aiCtx);
  const eng = new XDominoEngine({ numPlayers: 4 });
  eng.startRound();
  const aiStart = performance.now();
  for (let i = 0; i < 20; i++) XDominoAI.chooseMove(eng, eng.currentTurn);
  const aiMs = performance.now() - aiStart;
  assert.ok(aiMs < 16.67, `20 AI decisions took ${aiMs.toFixed(2)}ms (budget < 16.67ms)`);
});

test('mobile portrait expands the table with floating side seats, removes hand-order button, and auto-centers asymmetric chains', () => {
  const tableCss = source('table-view.css');
  assert.doesNotMatch(html, /id="hand-order-btn"/);
  assert.match(tableCss, /@media \(orientation: portrait\)[\s\S]*--seat-gutter:\s*4px/);
  assert.match(tableCss, /@media \(orientation: portrait\)[\s\S]*#table-row > :is\(#seat-left,\s*#seat-right\)\s*\{[^}]*position:\s*absolute/);

  const slice = html.slice(html.indexOf('function computeOrientedVisualTile('), html.indexOf('let boardPreview;'));
  const ctx = vm.createContext({});
  vm.runInContext(slice + '\nglobalThis.layoutBoard = layoutBoard;', ctx);

  // A full double-six set growing from 6–6 on a 360px phone at 115%.
  const paths = { top: '655446', right: '6352433226', bottom: '6150413', left: '60011203' };
  const growing = Object.fromEntries(Object.keys(paths).map(dir => [dir, { tiles: [] }]));
  const seats = [{ x1: 0, y1: 0, x2: 54, y2: 142 }, { x1: 274, y1: 0, x2: 328, y2: 142 }];
  let count = 1;
  for (let i = 1; i < 10; i++) {
    for (const [dir, path] of Object.entries(paths)) {
      if (i >= path.length) continue;
      const inward = Number(path[i - 1]), outward = Number(path[i]);
      growing[dir].tiles.push({ inward, outward, isDouble: inward === outward });
      const board = ctx.layoutBoard(growing, 328, 520, 28, false, seats);
      assert.equal(board.halfSize * board.scale, 28);
      const boxes = [board.center, ...Object.values(board.placed).flat()];
      assert.equal(boxes.length, ++count);
      assert.equal(Object.keys(board.targets).length, count === 28 ? 0 : 4);
      boxes.push(...Object.values(board.targets));
      boxes.forEach(({ cx, cy, w, h }, index) => {
        assert.ok(cx >= w / 2 && cx <= 328 - w / 2 && cy >= h / 2 && cy <= 520 - h / 2);
        assert.ok(cy - h / 2 >= 142 || (cx - w / 2 >= 54 && cx + w / 2 <= 274));
        for (const other of boxes.slice(0, index)) {
          assert.ok(Math.abs(cx - other.cx) >= (w + other.w) / 2 ||
            Math.abs(cy - other.cy) >= (h + other.h) / 2);
        }
      });
    }
  }
  assert.equal(count, 28);

  // Asymmetric chain: 4 tiles on right arm, 0 on left arm, inside a 360x500 mobile board
  const arms = {
    right: { tiles: [
      { inward: 6, outward: 5, isDouble: false },
      { inward: 5, outward: 4, isDouble: false },
      { inward: 4, outward: 3, isDouble: false },
      { inward: 3, outward: 2, isDouble: false }
    ] },
    left: { tiles: [] },
    top: { tiles: [] },
    bottom: { tiles: [] }
  };
  const layout = ctx.layoutBoard(arms, 360, 500, 26, false);
  assert.ok(layout.halfSize >= 20, `expected large auto-centered tiles, got halfSize=${layout.halfSize}`);
  // Center tile shifts left of geometric center (180) to utilize empty left space!
  assert.ok(layout.center.cx < 160, `expected center to shift left into empty space, got cx=${layout.center.cx}`);

  // Long 7-tile left arm on portrait turns vertical after ~3 tiles instead of stretching horizontally and shrinking tiles
  const longLeftArms = {
    left: { tiles: [
      { inward: 5, outward: 4, isDouble: false },
      { inward: 4, outward: 4, isDouble: true },
      { inward: 4, outward: 2, isDouble: false },
      { inward: 2, outward: 2, isDouble: true },
      { inward: 2, outward: 6, isDouble: false },
      { inward: 6, outward: 4, isDouble: false },
      { inward: 4, outward: 1, isDouble: false }
    ] },
    right: { tiles: [{ inward: 5, outward: 2, isDouble: false }] },
    top: { tiles: [{ inward: 5, outward: 1, isDouble: false }] },
    bottom: { tiles: [{ inward: 5, outward: 6, isDouble: false }] }
  };
  const portraitLayout = ctx.layoutBoard(longLeftArms, 365, 620, 26, false);
  assert.ok(portraitLayout.halfSize >= 22, `expected big tiles after vertical bend, got halfSize=${portraitLayout.halfSize}`);
  const turnedVertical = portraitLayout.placed.left.some(tile => tile.dy !== 0);
  assert.equal(turnedVertical, true);

  // Long 6-tile bottom arm on portrait also bends horizontally after ~3-4 tiles instead of pushing into the top edge
  const longBottomArms = {
    bottom: { tiles: [
      { inward: 3, outward: 4, isDouble: false },
      { inward: 4, outward: 2, isDouble: false },
      { inward: 2, outward: 2, isDouble: true },
      { inward: 2, outward: 5, isDouble: false },
      { inward: 5, outward: 4, isDouble: false },
      { inward: 4, outward: 6, isDouble: false }
    ] },
    top: { tiles: [{ inward: 3, outward: 1, isDouble: false }, { inward: 1, outward: 4, isDouble: false }] },
    left: { tiles: [{ inward: 3, outward: 1, isDouble: false }] },
    right: { tiles: [{ inward: 3, outward: 6, isDouble: false }] }
  };
  const verticalFoldLayout = ctx.layoutBoard(longBottomArms, 365, 620, 26, false);
  assert.ok(verticalFoldLayout.halfSize >= 22, `expected big tiles after horizontal fold, got halfSize=${verticalFoldLayout.halfSize}`);
  assert.equal(verticalFoldLayout.placed.bottom.some(tile => tile.dx !== 0), true);

  // Hard exclusion zones: NO tile and NO drop target may ever overlap floating #seat-left or #seat-right corners!
  const blockedRects = [
    { x1: 0, y1: 0, x2: 64, y2: 146 },
    { x1: 301, y1: 0, x2: 365, y2: 146 }
  ];
  const crowdedArms = {
    top: { tiles: [
      { inward: 6, outward: 4, isDouble: false },
      { inward: 4, outward: 2, isDouble: false },
      { inward: 2, outward: 5, isDouble: false },
      { inward: 5, outward: 3, isDouble: false },
      { inward: 3, outward: 1, isDouble: false }
    ] },
    left: { tiles: [
      { inward: 6, outward: 1, isDouble: false },
      { inward: 1, outward: 4, isDouble: false },
      { inward: 4, outward: 3, isDouble: false },
      { inward: 3, outward: 5, isDouble: false }
    ] },
    right: { tiles: [
      { inward: 6, outward: 2, isDouble: false },
      { inward: 2, outward: 1, isDouble: false },
      { inward: 1, outward: 5, isDouble: false }
    ] },
    bottom: { tiles: [
      { inward: 6, outward: 5, isDouble: false },
      { inward: 5, outward: 0, isDouble: false },
      { inward: 0, outward: 2, isDouble: false }
    ] }
  };
  const safeLayout = ctx.layoutBoard(crowdedArms, 365, 620, 26, false, blockedRects);
  assert.ok(safeLayout);
  const allBoxes = [
    safeLayout.center,
    ...Object.values(safeLayout.placed).flat(),
    ...Object.values(safeLayout.targets)
  ];
  for (const box of allBoxes) {
    const cx = box.cx * safeLayout.scale;
    const cy = box.cy * safeLayout.scale;
    const hw = (box.w * safeLayout.scale) / 2;
    const hh = (box.h * safeLayout.scale) / 2;
    for (const z of blockedRects) {
      const overlaps = (cx + hw > z.x1 + 0.5) && (cx - hw < z.x2 - 0.5) && (cy + hh > z.y1 + 0.5) && (cy - hh < z.y2 - 0.5);
      assert.equal(overlaps, false, `tile/target overlapped corner seat zone: ${JSON.stringify({ cx, cy, hw, hh, z })}`);
    }
  }
});
