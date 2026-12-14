import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import worker from '../dist/server/index.js';
import { localDatabase } from '../scripts/local-database.mjs';

const directions = ['bottom', 'right', 'top', 'left'];
const clock = Date.UTC(2026, 10, 30, 12);
const cafeView = readFileSync(new URL('../worker/table-view.js', import.meta.url), 'utf8');

function tableContext(globals = {}) {
  const context = vm.createContext(globals);
  vm.runInContext(cafeView, context);
  return context;
}

function fixture(t) {
  t.mock.timers.enable({ apis: ['Date'], now: clock });
  const { sqlite, env } = localDatabase();
  t.after(() => sqlite.close());
  function client() {
    const key = randomUUID();
    return async (path, body, headers = {}) => {
      const result = await worker.fetch(new Request('https://domino.test/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'X-Player-Key': key, ...headers },
        body: body ? JSON.stringify(body) : undefined
      }), env);
      return { status: result.status, data: await result.json() };
    };
  }
  return { sqlite, client };
}

async function startTable(t) {
  const { sqlite, client } = fixture(t);
  const members = Array.from({ length: 4 }, client);
  const { data, status } = await members[0]('rooms', { action: 'create' });
  assert.equal(status, 201);
  const code = data.roomCode;
  const path = 'rooms/' + code;
  for (const member of members.slice(1)) assert.equal((await member(path, { action: 'join' })).status, 200);
  for (const member of members) assert.equal((await member(path, { action: 'lobbyReady', ready: true })).status, 200);
  assert.equal((await members[0](path, { action: 'start', gameRevision: 0 })).status, 200);
  function seed(change) {
    const room = JSON.parse(sqlite.prepare('SELECT payload FROM rooms WHERE code=?').get(code).payload);
    change(room);
    sqlite.prepare('UPDATE rooms SET payload=? WHERE code=?').run(JSON.stringify(room), code);
    return room;
  }
  return { path, members, sqlite, seed, client };
}

function playerMove(room, tileId, arm) {
  return {
    action: 'play', moveId: randomUUID(), roomId: room.roomCode,
    roundNumber: room.engine.roundNumber, turnVersion: room.gameRevision, tileId, arm
  };
}

function setOpenBoard(room, seat) {
  room.engine.board.center = { tile: { a: 6, b: 6, id: 'opening' }, player: (seat + 3) % 4 };
  for (const arm of Object.values(room.engine.board.arms)) Object.assign(arm, { openValue: 6, tiles: [], sealed: false });
  room.engine.currentTurn = seat;
  room.engine.turnState = 'NORMAL';
  room.clockSeat = seat;
  room.turnDueAt = clock + 20000;
  room.botDueAt = null;
  room.engine.hands = directions.map((_, i) => [
    { id: 'six-' + i, a: 6, b: i }, { id: 'other-' + i, a: 5, b: i + 1 }
  ]);
}

test('server accepts only the facing first arm for each of the four fixed seats', async t => {
  const { path, seed, members } = await startTable(t);
  for (const [seat, facing] of directions.entries()) {
    const seeded = seed(room => setOpenBoard(room, seat));
    for (const wrong of directions.filter(arm => arm !== facing)) {
      assert.equal((await members[seat](path, playerMove(seeded, 'six-' + seat, wrong))).status, 409);
    }
    const play = await members[seat](path, playerMove(seeded, 'six-' + seat, facing));
    assert.equal(play.status, 200);
    assert.equal(play.data.engineState.board.arms[facing].tiles.at(-1).player, seat);
  }
});

test('each viewer sees their own arm south and native touch coordinates keep their axes', () => {
  const context = tableContext();
  for (let viewer = 0; viewer < 4; viewer++) {
    for (const [index, arm] of directions.entries()) {
      assert.equal(context.cafeArm(arm, viewer), directions[(index - viewer + 4) % 4]);
    }
  }
  for (const [x,y] of [[0,0],[842,389],[240,91],[73,310]]) {
    assert.deepEqual({...context.cafeViewportPoint(x,y)}, {x,y});
  }
});

test('entering a portrait table stays native and only a fullscreen tap requests landscape', async () => {
  const calls=[];
  const document={body:{classList:{toggle(){}}},documentElement:{
    async requestFullscreen(){ calls.push('fullscreen'); document.fullscreenElement=this; }
  }};
  const context=tableContext({document,CafeAudio:{active(){}},requestAnimationFrame(){},
    screen:{orientation:{async lock(mode){calls.push(mode)},unlock(){calls.push('unlock')}}},
    matchMedia:()=>({matches:true})});
  context.cafeActive(true);
  assert.deepEqual(calls,[]);
  await context.cafeFullscreenLandscape();
  assert.deepEqual(calls,['fullscreen','landscape','unlock']);
});

test('manual portrait takes effect only when requested and returns to automatic rotation', async () => {
  const calls = [];
  const message = {};
  const buttons = ['auto', 'portrait'].map(orientation => ({
    dataset: { orientation },
    setAttribute(name, value) { this[name] = value; }
  }));
  const document = {
    fullscreenEnabled: true,
    fullscreenElement: null,
    documentElement: {
      async requestFullscreen() {
        calls.push('fullscreen');
        document.fullscreenElement = this;
      }
    },
    async exitFullscreen() {
      calls.push('exit');
      this.fullscreenElement = null;
    },
    getElementById: id => id === 'table-orientation-status' ? message : { querySelectorAll: () => buttons }
  };
  const orientation = {
    async lock(mode) { calls.push(mode); },
    unlock() { calls.push('unlock'); }
  };
  const context = tableContext({ document, screen: { orientation }, requestAnimationFrame() {}, matchMedia: () => ({ matches: false }) });
  vm.runInContext('cafeTableActive = true', context);
  await context.cafeSelectOrientation(true);
  assert.deepEqual(calls, ['fullscreen', 'portrait']);
  assert.equal(buttons[1]['aria-pressed'], 'true');
  await context.cafeSelectOrientation(false);
  assert.deepEqual(calls, ['fullscreen', 'portrait', 'unlock', 'exit']);
  assert.equal(buttons[0]['aria-pressed'], 'true');
  assert.equal(buttons[1].disabled, false);
  orientation.lock = async () => { throw Error('Unsupported'); };
  await context.cafeSelectOrientation(true);
  assert.equal(document.fullscreenElement, null);
  assert.equal(buttons[0]['aria-pressed'], 'true');
  assert.match(message.textContent, /التدوير التلقائي/);
});

test('round and match wins credit once, retrying a purchase never spends twice, and profiles are isolated', async t => {
  const { path, members, seed, sqlite } = await startTable(t);
  const [winner, loser] = members;
  const nearEnd = seed(room => {
    setOpenBoard(room, 0);
    room.engine.scores = [0, 100, 0, 0];
    room.engine.hands[0].pop();
  });
  const move = playerMove(nearEnd, 'six-0', 'bottom');
  const results = await Promise.all([winner(path, move), winner(path, move)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal(results.find(r => r.status === 200).data.engineState.matchOver, true);
  assert.equal((await winner('cafe')).data.coins, 20);
  assert.equal((await loser('cafe')).data.coins, 0);
  assert.equal((await winner('cafe', { item: 'gold', cost: 0 })).status, 409);
  const winnerUid = (await winner(path)).data.seats[0].uid;
  sqlite.prepare('INSERT INTO cafe_ledger(owner,receipt,amount) VALUES (?,?,?)').run(winnerUid, 'fixture-topup', 130);
  const purchased = await Promise.all([winner('cafe', { item: 'navy' }), winner('cafe', { item: 'navy' })]);
  assert.ok(purchased.every(r => r.status === 200));
  const wallet = (await winner('cafe')).data;
  assert.deepEqual(wallet.owned, ['navy']);
  assert.equal(wallet.theme, 'navy');
  assert.equal(wallet.victory, 'victory_classic');
  assert.equal(wallet.coins, 0);
  assert.equal((await loser('cafe')).data.theme, 'cafe');

  // Exclusive shop items: victory effect, character, and gated throwable
  sqlite.prepare('INSERT INTO cafe_ledger(owner,receipt,amount) VALUES (?,?,?)').run(winnerUid, 'fixture-shop-pack', 1500);
  assert.equal((await winner(path, { action: 'throw', key: 'bomb', target: 1, eventId: randomUUID() })).status, 403);
  assert.equal((await winner('cafe', { item: 'throw_bomb' })).status, 200);
  assert.equal((await winner('cafe', { item: 'char_pasha' })).status, 200);
  assert.equal((await winner('cafe', { item: 'victory_fireworks' })).status, 200);
  const upgraded = (await winner('cafe')).data;
  assert.equal(upgraded.victory, 'victory_fireworks');
  assert.ok(upgraded.owned.includes('throw_bomb'));
  assert.ok(upgraded.owned.includes('char_pasha'));
  assert.equal(upgraded.coins, 50);
  assert.equal((await winner(path, { action: 'throw', key: 'bomb', target: 1, eventId: randomUUID() })).status, 200);
});

test('targeted and broadcast reactions validate balance, direction, replay and cooldown', async t => {
  const { path, members, sqlite } = await startTable(t);
  const [sender, observer] = members;
  const room = (await sender(path)).data;
  const uid = room.seats[0].uid;
  const send = (key, target, eventId = randomUUID()) => sender(path, { action: 'throw', key, target, eventId });
  assert.equal((await send('tea', 1)).status, 409);
  assert.equal((await send('laugh', 0)).status, 400);
  assert.equal((await send('wink', 4)).status, 400);
  sqlite.prepare('INSERT INTO cafe_ledger(owner,receipt,amount) VALUES (?,?,?)').run(uid, 'fixture', 2);
  const eventId = randomUUID();
  const repeated = await Promise.all([send('tea', 1, eventId), send('tea', 1, eventId)]);
  assert.equal(repeated.filter(r => r.status === 200).length, 1);
  const chat = (await observer(path)).data.chat;
  assert.equal(chat.filter(m => m.reaction?.id === eventId).length, 1);
  assert.deepEqual(chat.at(-1).reaction, { id: eventId, kind: 'throw', key: 'tea', target: 1 });
  assert.equal(chat.at(-1).senderUid, uid);
  assert.equal((await sender('cafe')).data.coins, 0);
  t.mock.timers.tick(2499);
  assert.equal((await send('clap', 'all')).status, 429);
  t.mock.timers.tick(1);
  assert.equal((await send('tea', 1, eventId)).status, 409);
  assert.equal((await send('clap', 'all')).status, 200);
  assert.equal((await observer(path)).data.chat.at(-1).reaction.target, 'all');
  assert.equal((await sender('cafe')).data.coins, 0);
});

for (const choice of ['swap', 'keep', 'timeout']) {
  test('completed match waits for readers then resolves loser seat choice: ' + choice, async t => {
    const { path, members, seed } = await startTable(t);
    const nearEnd = seed(room => {
      setOpenBoard(room, 0);
      room.engine.scores = [0, 100, 0, 0];
      room.engine.hands[0].pop();
    });
    const { data: finished } = await members[0](path, playerMove(nearEnd, 'six-0', 'bottom'));
    assert.equal(finished.engineState.balaaSeat, 1);
    t.mock.timers.tick(10000);
    const choose = target => ({ action: 'cafeSwap', roundKey: finished.roundKey, target });
    const ready = { action: 'next', roundKey: finished.roundKey };
    for (const p of members.slice(0, 3)) assert.equal((await p(path, ready)).status, 200);
    assert.equal((await members[1](path, choose(2))).status, 409);
    const { data: prompt } = await members[3](path, ready);
    assert.equal(prompt.swapEndsAt, clock + 20000);
    assert.equal((await members[0](path, choose(2))).status, 409);
    assert.equal((await members[1](path, choose(1))).status, 400);
    t.mock.timers.tick(9999);
    assert.equal((await members[1](path)).data.engineState.matchOver, true);
    if (choice === 'timeout') t.mock.timers.tick(1);
    else assert.equal((await members[1](path, choose(choice === 'swap' ? 2 : null))).status, 200);
    const resumed = (await members[1](path)).data;
    assert.equal(resumed.engineState.matchOver, false);
    assert.notEqual(resumed.roundKey, finished.roundKey);
    assert.equal(resumed.mySeat, choice === 'swap' ? 2 : 1);
    assert.equal((await members[2](path)).data.mySeat, choice === 'swap' ? 1 : 2);
    if (choice === 'swap') {
      assert.equal(resumed.swapEvent.from, 1);
      assert.equal(resumed.swapEvent.to, 2);
      assert.deepEqual((await members[0](path)).data.swapEvent, resumed.swapEvent);
    }
    assert.equal((await members[1](path, choose(3))).status, 409);
  });
}

test('native arm hit rectangles match the logical finger and drag ghost at each edge', () => {
  const context = tableContext({window:{innerWidth:390}});
  const el={getBoundingClientRect:()=>({left:240,top:315,right:300,bottom:365,width:60,height:50})};
  const r=context.cafeRect(el);
  assert.deepEqual({...r},el.getBoundingClientRect());
  for(const [x,y,inside] of [[270,340,true],[300,315,true],[239,340,false],[270,366,false]]) {
    const finger=context.cafeViewportPoint(x,y);
    assert.equal(finger.x>=r.left && finger.x<=r.right && finger.y>=r.top && finger.y<=r.bottom,inside);
  }
});

test('a portrait pointer sequence drags a playable tile to the projected legal arm', () => {
  const html=readFileSync(new URL('../worker/game.html',import.meta.url),'utf8');
  const start=html.indexOf('function attachTileInteractions');
  const handlers={}, landed=[], ghosts=[], moves=[], frames=[];
  const classList={add(){},remove(){},toggle(){}};
  const target={classList,dataset:{arm:'right'},getBoundingClientRect:()=>({left:200,right:242,top:310,bottom:350,width:42,height:40})};
  const context=tableContext({window:{innerWidth:390,addEventListener(type,fn){handlers[type]=fn;},removeEventListener(){}},
    document:{querySelectorAll:()=>[target]}, onlineState:{}, setTimeout,clearTimeout, dragState:{},reorderMode:false,
    isHumanActingTurn:()=>true,createDragGhost:(_tile,x,y)=>ghosts.push([x,y]),moveDragGhost:(x,y)=>moves.push([x,y]),removeDragGhost(){},
    requestAnimationFrame:fn=>frames.push(fn),cancelAnimationFrame(){},
    renderBoard(){},handleTargetClick:arm=>landed.push(arm)});
  const targets = html.slice(html.indexOf('function closestBoardTarget'),html.indexOf('function renderBoard'));
  vm.runInContext('let cancelTileGesture,selectedTileId;'+targets+html.slice(start,html.indexOf('function handleTileClick',start)),context);
  context.attachTileInteractions({firstElementChild:{classList},addEventListener(type,fn){handlers[type]=fn;}},{id:'1-2'},0,true,false);
  handlers.pointerdown({clientX:220,clientY:520});
  handlers.pointermove({clientX:220,clientY:330});
  handlers.pointermove({clientX:216,clientY:330});
  handlers.pointermove({clientX:224,clientY:333});
  assert.equal(frames.length,1);
  frames[0]();
  assert.deepEqual(moves,[[224,333]]);
  handlers.pointerup({clientX:220,clientY:330});
  assert.deepEqual(ghosts,[[220,330]]);
  assert.deepEqual(landed,['right']);
});

test('changing a portrait updates only the authenticated seat and leaves the turn and hands intact',async t=>{
  const {members,path}=await startTable(t);
  const before=(await members[0](path)).data;
  for(const charId of ['nawal','osta','am_said','moallem']){
    assert.equal((await members[1](path,{action:'avatar',charId})).status,200);
    const after=(await members[0](path)).data;
    assert.equal(after.seats[1].charId,charId);
    assert.equal(after.turnVersion,before.turnVersion);
    assert.deepEqual(after.engineState,before.engineState);
  }
  assert.equal((await members[1](path,{action:'avatar',charId:'unknown'})).status,400);
});

test('speech queues free messages per seat, fades after four seconds, and keeps the reaction card outside the tile layer',()=>{
  const timers=[],shown=[];
  const dom={body:{clientWidth:800,clientHeight:360,append:el=>shown.push(el)},createElement:()=>({dataset:{},style:{},offsetWidth:50,offsetHeight:42,remove(){this.removed=true;}}),
    getElementById:id=>id==="app"?dom.body:({left:70,right:730,top:54,bottom:282})};
  const context=tableContext({document:dom,setTimeout:(fn,delay)=>timers.push({fn,delay}),onlineState:{active:false}});
  vm.runInContext("cafeAvatar=()=>({left:750,right:780,top:105,bottom:135});cafeRect=e=>e",context);
  context.cafeBubble(1,'يا عم');context.cafeBubble(1,'عفارم');
  assert.equal(shown.length,1);assert.equal(shown[0].textContent,'يا عم');
  assert.ok(parseFloat(shown[0].style.left)>=730);
  assert.equal(timers[0].delay,4000);timers[0].fn();
  assert.equal(shown[1].textContent,'عفارم');assert.equal(shown[0].removed,true);
  const card={dataset:{kind:'meme'},offsetWidth:60,offsetHeight:56,style:{}};
  context.cafeAnchor(card,1);assert.ok(parseFloat(card.style.left)>=730);
});

test('audio controls persist independently and adjust only their own gain buses',()=>{
  const saved=new Map(),levels={};
  const context=vm.createContext({clearTimeout,localStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)}});
  vm.runInContext(readFileSync(new URL('../worker/audio-manager.js',import.meta.url),'utf8'),context);
  const audio=vm.runInContext('CafeAudio',context);
  audio.context={currentTime:0};
  for(const channel of ['ambience','effects']) audio.buses[channel]={gain:{setTargetAtTime:v=>levels[channel]=v}};
  audio.set('effects',{volume:0.5}); audio.set('ambience',{muted:true});
  assert.equal(levels.effects,0.25);assert.equal(levels.ambience,0);
  audio.set('effects',{muted:true});audio.set('ambience',{muted:false,volume:0.4});
  assert.equal(levels.effects,0);assert.ok(levels.ambience>0);
  const restored=vm.runInContext('new AudioManager()',context);
  assert.equal(restored.get('effects').muted,true);assert.equal(restored.get('ambience').volume,0.4);
});

test('a new local-player turn minimizes chat without losing its draft or closing it again on a poll', () => {
  const html = readFileSync(new URL('../worker/game.html', import.meta.url), 'utf8');
  const clock = html.slice(html.indexOf('function setTurnClock('), html.indexOf('function stopTurnTimer('));
  const drawer = html.slice(html.indexOf('function toggleChatDrawer('), html.indexOf('function setChatUnread('));
  let hidden = false;
  let blurred = 0;
  const nodes = {
    'chat-drawer': { classList: { contains: () => hidden, toggle: () => { hidden = !hidden; } } },
    'input-chat-msg': { value: 'Draft', blur: () => { blurred++; } },
    'chat-messages-list': { scrollHeight: 0 },
    'timer-pill': { classList: { remove() {}, toggle() {} } }
  };
  const context = vm.createContext({
    cafeId: id => nodes[id], document: { getElementById: id => nodes[id], querySelector: () => null },
    tr: ar => ar, stopTurnTimer() {}, setInterval() {}, setChatUnread() {}, SoundFX: { playYourTurn() {} },
    performance: { now: () => 0 }, onlineState: {}, engine: {}, localTurnSeconds: 20
  });
  vm.runInContext('let turnClock, timerInterval;' + clock + drawer, context);
  context.setTurnClock(1, 20000, false);
  assert.equal(hidden, false);
  context.setTurnClock(2, 20000, true);
  assert.equal(hidden, true);
  assert.equal(blurred, 1);
  assert.equal(nodes['input-chat-msg'].value, 'Draft');
  context.toggleChatDrawer();
  context.setTurnClock(2, 19000, true);
  assert.equal(hidden, false);
});

test('a regular round advances at ten seconds even when readers have not pressed Next', async t => {
  const {path,members,seed}=await startTable(t);
  const nearEnd=seed(room=>{
    setOpenBoard(room,0);
    room.engine.hands[0].pop();
  });
  const finished=(await members[0](path,playerMove(nearEnd,'six-0','bottom'))).data;
  assert.equal(finished.engineState.matchOver,false);
  assert.equal(finished.roundReadyAt,clock+10000);
  await members[1](path,{action:'next',roundKey:finished.roundKey});
  t.mock.timers.tick(9999);
  assert.equal((await members[0](path)).data.roundKey,finished.roundKey);
  t.mock.timers.tick(1);
  const next=(await members[0](path)).data;
  assert.equal(next.engineState.roundNumber,2);
  assert.equal(next.roundReadyAt,undefined);
  assert.ok(next.seats.every(seat=>!seat.ready));
});

test('resuming by touching the hand restores the same seat without playing another tile', async t => {
  const {path,members,seed}=await startTable(t);
  const room=seed(room=>{
    setOpenBoard(room,0);
    room.seats[1].away=true;
  });
  const result=await members[1](path,{action:'resume'});
  assert.equal(result.status,200);
  assert.equal(result.data.mySeat,1);
  assert.equal(result.data.seats[1].away,false);
  assert.equal(result.data.turnVersion,room.gameRevision);
  assert.deepEqual(result.data.engineState.hands[1],room.engine.hands[1]);
});

test('tapping a gift candidate selects it and the confirm button sends it only once', () => {
  const html=readFileSync(new URL('../worker/game.html',import.meta.url),'utf8');
  const tap=html.slice(html.indexOf('function handleTileClick'),html.indexOf('function handleTargetClick'));
  const confirm=html.slice(html.indexOf('function humanConfirmGive'),html.indexOf('function updateStatusHeader'));
  const gifts=[];
  const state={turnState:'PREV_DECISION',getPrevDecisionOptions:()=>({canGive:true,giveableTileIds:['gift']})};
  const context=vm.createContext({
    engine:state,isHumanActingTurn:()=>true,renderHand(){},renderBoard(){},updateDecisionBar(){},updateStatusHeader(){},
    executeHumanGive:id=>{gifts.push(id);vm.runInContext('selectedTileId=null',context);}
  });
  vm.runInContext('let selectedTileId;' + tap + confirm,context);
  context.handleTileClick({id:'gift'},false,true);
  assert.deepEqual(gifts,[]);
  context.humanConfirmGive();
  context.humanConfirmGive();
  assert.deepEqual(gifts,['gift']);
});

test('account entry routes signed-in players to their profile and guests to the login form', async () => {
  const home=readFileSync(new URL('../worker/club-home.js',import.meta.url),'utf8');
  const accountEntry=home.slice(home.indexOf('async function openClubAccount'),home.indexOf('function clearPublicSuggestion'));
  const events=[];
  const context=vm.createContext({
    accountReady:Promise.resolve(),
    account:{username:'member'},
    cafeId:()=>({classList:{add:value=>events.push(value)}}),
    openMyProfile:()=>events.push('profile'),
    openSetupModal:mode=>events.push(mode),
    openAccountForm:mode=>events.push(mode)
  });
  vm.runInContext(accountEntry,context);
  await context.openClubAccount();
  assert.deepEqual(events.splice(0),['hidden','profile']);
  context.account=null;
  await context.openClubAccount();
  assert.deepEqual(events,['account','login']);
});

test('signup password fields show and clear live length and confirmation errors', () => {
  const html = readFileSync(new URL('../worker/game.html', import.meta.url), 'utf8');
  const formLogic = html.slice(html.indexOf('function openAccountForm('), html.indexOf('async function submitAccount('));
  const nodes = new Map();
  const node = id => {
    if (!nodes.has(id)) {
      nodes.set(id, {
        value: '',
        attributes: {},
        classList: { toggle() {} },
        closest() { return this; },
        focus() {},
        setCustomValidity(message) { this.validationMessage = message; },
        setAttribute(name, value) { this.attributes[name] = value; },
        addEventListener(name, listener) { this[name] = listener; }
      });
    }
    return nodes.get(id);
  };
  const context = vm.createContext({
    document: { getElementById: node },
    onlineState: { active: false },
    accountMode: null,
    tr: ar => ar,
    accountStatus() {}
  });
  vm.runInContext(formLogic, context);
  const password = node('account-password');
  const confirm = node('account-password-confirm');
  const hint = node('account-password-hint');

  context.openAccountForm('login');
  assert.doesNotMatch(html, /id="(?:account-email|account-recovery-dialog|account-forgot-password|profile-recovery-settings)"/);
  assert.notEqual(node('account-username').disabled, true);
  assert.match(html, /id="account-username"[^>]* required/);
  assert.equal(confirm.disabled, true);
  password.value = '1234';
  assert.equal(context.validateAccountPassword(), true);
  context.openAccountForm('register');
  assert.equal(confirm.required, true);
  assert.equal(password.autocomplete, 'new-password');

  password.value = '1234567';
  password.input();
  assert.equal(password.attributes['aria-invalid'], 'true');
  assert.equal(hint.hidden, false);
  assert.match(hint.textContent, /٨ خانات/);

  password.value = '12345678';
  confirm.value = '12345679';
  confirm.input();
  assert.equal(password.attributes['aria-invalid'], 'false');
  assert.equal(confirm.attributes['aria-invalid'], 'true');
  assert.match(hint.textContent, /مش متطابقتين/);

  confirm.value = '12345678';
  confirm.input();
  assert.equal(confirm.attributes['aria-invalid'], 'false');
  assert.equal(confirm.validationMessage, '');
  assert.equal(hint.hidden, true);
});

test('selecting and dragging tiles keeps the rendered board and recomputes targets', () => {
  const html=readFileSync(new URL('../worker/game.html',import.meta.url),'utf8');
  const render=html.slice(html.indexOf('let boardPreview;'),html.indexOf('function renderSeats('));
  const node=()=>({dataset:{},style:{},children:[],replaceChildren(...items){this.children=items;},appendChild(item){this.children.push(item);}});
  const tiles=node(), targets=node();
  const layers={'felt-board':node(),'board-tiles-layer':tiles,'board-targets-layer':targets};
  const board={center:{tile:{id:'opening'},player:0},arms:{right:{tiles:[]}}};
  let layouts=0, width=300;
  const context=vm.createContext({
    document:{getElementById:id=>layers[id],createElement:node,createDocumentFragment:node},
    engine:{board,turnState:'NORMAL',getLegalMovesForPlayer:()=>[{tileId:'selected',arm:'right'}]},
    cafeRect:()=>({width,height:240}), cafeArm:arm=>arm, config:{tileScale:1},
    layoutBoard:()=>{layouts++;return {scale:1,halfSize:18,placed:{},targets:{right:{cx:100,cy:100,w:20,h:40}}};},
    latestBoardTile:()=>board.center.tile.id, createTileHTML:()=>'', onlineState:{active:false},
    dragState:{}, isHumanActingTurn:()=>true
  });
  vm.runInContext('let selectedTileId;'+render,context);
  context.renderBoard();
  const first=tiles.children[0];
  vm.runInContext('selectedTileId = "selected"',context);
  context.renderBoard();
  assert.equal(tiles.children[0],first);
  assert.equal(layouts,1);
  assert.equal(targets.children[0].dataset.arm,'right');
  assert.equal(targets.children[0].style.width,'48px');
  assert.equal(targets.children[0].style.height,'52px');
  width=320;
  context.renderBoard();
  assert.equal(layouts,2);
  board.center=null;
  context.renderBoard();
  assert.equal(tiles.children.length,0);
});

test('a partial absence plus three full rounds forfeits once and opens the seat for a watcher', async t => {
  const { path, members, seed, client, sqlite } = await startTable(t);
  sqlite.prepare("INSERT INTO accounts(id,username,nickname,avatar,password_hash,password_salt) VALUES ('away','away','Away','moallem','','')").run();
  const watchKey = randomUUID().replaceAll('-', '');
  const headers = { 'X-Spectator-Key': watchKey };
  const [watcher, otherWatcher] = [client(), client()];
  const seat = 1;
  const target = seed(room => { room.spectatorKey = watchKey; room.seats[seat].accountId = 'away'; }).seats[seat];
  const claim = { action: 'claimAwaySeat', seat, expectedUid: target.uid, name: 'Replacement' };
  assert.equal((await watcher(path, claim)).status, 403);
  assert.equal((await watcher(path, claim, { 'X-Spectator-Key': 'a'.repeat(32) })).status, 403);

  for (let round = 1; round <= 4; round++) {
    seed(room => {
      setOpenBoard(room, seat);
      room.engine.roundNumber = round;
      room.engine.scores = [0, 0, 0, 0];
      room.engine.hands[seat].pop();
      room.turnDueAt = clock;
      room.botDueAt = clock;
      room.seats[seat].away = true;
      delete room.roundReadyAt;
    });
    const ended = await members[0](path);
    assert.equal(ended.data.engineState.turnState, 'ROUND_OVER');
    const watched = await watcher(path, null, headers);
    assert.equal(watched.data.seats[seat].canClaim, round === 4);
    assert.equal(watched.data.seats[seat].isBot, round === 4);
    if (round < 4) {
      assert.equal((await watcher(path, claim, headers)).status, 409);
      t.mock.timers.tick(10000);
      assert.equal((await members[0](path)).data.engineState.roundNumber, round + 1);
      seed(room => room.seats.forEach((s,i) => { if (i !== seat) s.lastSeenAt = Date.now(); }));
    }

  }

  assert.equal((await members[seat](path)).status, 403);
  assert.equal((await members[seat](path, {action:'join'})).status, 403);
  assert.deepEqual(sqlite.prepare("SELECT place,level_points FROM match_results WHERE account_id='away'").all().map(Object.values), [[4,0]]);
  claim.expectedUid = null;
  const live = seed(room => {
    setOpenBoard(room, 0);
    room.engine.roundNumber = 4;
    room.admission = 'approval';
  });
  assert.equal((await watcher(path, claim, headers)).status, 409);
  seed(room => { room.admission = 'open'; });
  const seen = await watcher(path, null, headers);
  assert.deepEqual(seen.data.engineState.hands, [[], [], [], []]);
  assert.equal(seen.data.seats[seat].canClaim, true);
  assert.equal((await watcher(path, { ...claim, expectedUid: 'stale' }, headers)).status, 409);
  const results = await Promise.all([watcher(path, claim, headers), otherWatcher(path, claim, headers)]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
  const { data } = results.find(result => result.status === 200);
  assert.equal(data.spectator, false);
  assert.equal(data.mySeat, seat);
  assert.equal(data.seats[seat].away, undefined);
  assert.deepEqual(data.engineState.hands[seat], live.engine.hands[seat]);
  assert.deepEqual(data.engineState.hands[0], [null, null]);
  assert.deepEqual(data.engineState.scores, live.engine.scores);
  assert.equal((await members[seat](path)).status, 403);
});

test('nickname stays read-only until editing and cancel restores the saved name', () => {
  const html = readFileSync(new URL('../worker/game.html', import.meta.url), 'utf8');
  const logic = html.slice(html.indexOf('function editMyProfileName('), html.indexOf('function selectProfileAvatar('));
  const nodes = new Map();
  const context = vm.createContext({
    account: { nickname: 'علي' }, accountBusy: false,
    cafeId(id) {
      if (!nodes.has(id)) nodes.set(id, { focus() {}, select() {}, setAttribute() {} });
      return nodes.get(id);
    }
  });
  vm.runInContext(logic, context);
  context.editMyProfileName(false, false);
  const input = nodes.get('my-profile-nickname');
  assert.equal(input.disabled, true);
  assert.equal(nodes.get('my-profile-name-editor').hidden, true);
  context.editMyProfileName(true);
  assert.equal(input.disabled, false);
  assert.equal(nodes.get('my-profile-name-row').hidden, true);
  input.value = 'غير محفوظ';
  context.editMyProfileName(false);
  assert.equal(input.value, 'علي');
  assert.equal(input.disabled, true);
  assert.equal(nodes.get('my-profile-name-row').hidden, false);
});

test('players in the lobby can move into open seats while occupied seats and started matches reject moves', async t => {
  const { client } = fixture(t);
  const host = client();
  const guest = client();
  const created = await host('rooms', { action: 'create', name: 'المضيف' });
  assert.equal(created.status, 201);
  const path = 'rooms/' + created.data.roomCode;
  assert.equal((await guest(path, { action: 'join', name: 'الضيف' })).status, 200);

  // Guest (at seat 1) cannot take host's occupied seat 0, but can move to open seat 3.
  assert.equal((await guest(path, { action: 'lobbySeat', seat: 0 })).status, 409);
  const movedGuest = await guest(path, { action: 'lobbySeat', seat: 3 });
  assert.equal(movedGuest.status, 200);
  assert.equal(movedGuest.data.mySeat, 3);
  assert.equal(movedGuest.data.seats[1].isBot, true);
  assert.equal(movedGuest.data.seats[3].name, 'الضيف');

  // Host (at seat 0) marks ready, moves to open seat 2, keeps ready & host privileges, and starts match.
  assert.equal((await host(path, { action: 'lobbyReady', ready: true })).status, 200);
  assert.equal((await guest(path, { action: 'lobbyReady', ready: true })).status, 200);
  const movedHost = await host(path, { action: 'lobbySeat', seat: 2 });
  assert.equal(movedHost.status, 200);
  assert.equal(movedHost.data.mySeat, 2);
  assert.equal(movedHost.data.seats[2].lobbyReady, true);
  assert.equal(movedHost.data.seats[0].isBot, true);

  const started = await host(path, { action: 'start', gameRevision: 0 });
  assert.equal(started.status, 200);
  assert.equal((await guest(path, { action: 'lobbySeat', seat: 0 })).status, 409);
});

test('a second tap plays only when the selected tile has one legal arm', () => {
  const html = readFileSync(new URL('../worker/game.html', import.meta.url), 'utf8');
  const tap = html.slice(html.indexOf('function handleTileClick'), html.indexOf('function handleTargetClick'));
  const played = [];
  let arms = ['center'];
  const context = vm.createContext({
    engine: {turnState:'OPENING', getLegalMovesForPlayer: () => arms.map(arm => ({tileId:'tile', arm}))},
    onlineState:{active:false}, isHumanActingTurn:()=>true, renderHand(){}, renderBoard(){}, updateDecisionBar(){}, updateStatusHeader(){},
    handleTargetClick: arm => played.push(arm)
  });
  vm.runInContext('let selectedTileId = null;'+tap,context);
  context.handleTileClick({id:'tile'},true,false);
  assert.deepEqual(played,[]);
  context.handleTileClick({id:'tile'},true,false);
  assert.deepEqual(played,['center']);
  arms = ['left','right'];
  context.handleTileClick({id:'tile'},true,false);
  assert.deepEqual(played,['center']);
});

test('online placement shows pending feedback before confirmation and clears it on success or rejection', async () => {
  const html = readFileSync(new URL('../worker/game.html', import.meta.url), 'utf8');
  const action = html.slice(html.indexOf('async function onlineAction('), html.indexOf('function toAbsoluteSeat('));
  for (const accepted of [true, false]) {
    let resolve, reject;
    const response = new Promise((ok, fail) => { resolve = ok; reject = fail; });
    const session = {active:true, roomCode:'TABLE', revision:1, roomData:{engineState:{roundNumber:1}, turnVersion:2}};
    const rendered = [], frames = [], toasts = [];
    let requests = 0, now = 0;
    const report = {confirmed:0};
    const context = vm.createContext({
      onlineState:session, networkMoveActions:new Set(['play']), performanceReport:report,
      performance:{now:()=>++now}, document:{hidden:false}, requestAnimationFrame:fn=>frames.push(fn),
      paintPerformanceReport(){}, isHumanActingTurn:()=>true, clientUUID:()=> 'move-id',
      roomRequest:()=>{ requests++; return response; },
      renderHand:()=>rendered.push(session.pendingPlay?.tileId ?? null), renderBoard(){}, updateDecisionBar(){}, updateStatusHeader(){},
      renderAll:()=>rendered.push(session.pendingPlay?.tileId ?? null),
      applyRoom(){assert.equal(session.pendingPlay,null);}, scheduleRoomPoll(){}, roomStatus(){}, showBoardToast:text=>toasts.push(text), syncState(){}
    });
    vm.runInContext("let onlineBusy=false, selectedTileId='tile';" + action,context);
    const play = context.onlineAction('play',{tileId:'tile',arm:'center'});
    await context.onlineAction('play',{tileId:'tile',arm:'center'});
    assert.equal(requests,1);
    assert.deepEqual(rendered,['tile']);
    assert.equal(session.pendingPlay.arm,'center');
    assert.equal(session.pendingPlay.turnVersion,2);
    assert.equal(report.confirmed,0);
    frames.shift()();
    frames.shift()();
    assert.ok(report.lastMoveFeedback > 0);
    if (accepted) resolve({revision:2,turnVersion:3});
    else reject(Object.assign(new Error('رفضت النقلة'),{status:409}));
    await play;
    assert.equal(session.pendingPlay?.tileId ?? null,null);
    assert.equal(report.confirmed,accepted ? 1 : 0);
    assert.deepEqual(toasts, accepted ? [] : ['رفضت النقلة']);
  }
});

test('X king follows the explicit right-to-you and you-to-left examples in all rotations', () => {
  const html = readFileSync(new URL('../worker/game.html', import.meta.url), 'utf8');
  const context = vm.createContext({});
  vm.runInContext(html.slice(html.indexOf('function rankMatch('), html.indexOf('// STANDARD_DOMINO')),context);
  for (const file of ['standard-domino.js','cafe-catalog.js']) {
    vm.runInContext(readFileSync(new URL('../worker/'+file,import.meta.url),'utf8').split('class StandardDominoEngine')[0],context);
  }
  for (const [balaaSeat,king] of [[1,0],[0,3],[3,2],[2,1]]) {
    const scores = [0,0,0,0];
    scores[king] = 80;
    scores[balaaSeat] = 101;
    const engine = {scores,balaaSeat,matchOver:true,roundSummary:{finisherSeat:balaaSeat}};
    assert.equal(context.rankDominoMatch(engine,scores)[king].place,1);
    assert.equal(context.cafeAwards(engine,king),15);
  }
});

test('a returning player can reclaim the seat before the third full round ends', async t => {
  const {path,members,seed} = await startTable(t);
  seed(room => {
    setOpenBoard(room, 1);
    room.seats[1].away = true;
    room.seats[1].fullAwayRounds = 2;
    room.seats[1].fullAwayRound = room.engine.roundNumber;
    room.engine.hands[1].pop();
    room.turnDueAt = null;
    room.botDueAt = clock;
  });
  const restored = await members[1](path + '?resume=1');
  assert.equal(restored.status, 200);
  assert.equal(restored.data.mySeat, 1);
  assert.equal(restored.data.engineState.turnState, 'NORMAL');
  assert.equal(restored.data.seats[1].away, false);
});

test('the crown marker identifies the king even when another seat has fewer points', () => {
  const source = readFileSync(new URL('../worker/club-ui.js',import.meta.url),'utf8');
  const engine = {balaaSeat:1,matchOver:true,scores:[80,101,4,25]};
  const context = vm.createContext({engine,tr:ar=>ar});
  vm.runInContext(readFileSync(new URL('../worker/standard-domino.js',import.meta.url),'utf8').split('class StandardDominoEngine')[0],context);
  vm.runInContext(source.slice(source.indexOf('function scoreMarker('),source.indexOf('function playerDisplay(')),context);
  assert.match(context.scoreMarker(0),/score-crown/);
  assert.doesNotMatch(context.scoreMarker(2),/score-crown/);
});

test('audio initialization retries with a fresh context after setup fails', async () => {
  const source = readFileSync(new URL('../worker/audio-manager.js',import.meta.url),'utf8');
  let attempts = 0;
  let closed = 0;
  class AudioContext {
    constructor() { this.attempt = ++attempts; }
    state = 'running';
    createGain() {
      if (this.attempt === 1) throw new Error('gain unavailable');
      return {gain:{setTargetAtTime(){}},connect(){}};
    }
    createBuffer() { return {getChannelData:()=>new Float32Array(1)}; }
    async close() { closed++; }
  }
  const context = vm.createContext({window:{AudioContext},document:{hidden:false,addEventListener(){}},
    localStorage:{getItem:()=>null},clearTimeout});
  vm.runInContext(source,context);
  const audio = vm.runInContext('CafeAudio',context);
  await audio.unlock();
  assert.equal(audio.unlocked,false);
  assert.equal(closed,1);
  await audio.unlock();
  assert.equal(attempts,2);
  assert.equal(audio.unlocked,true);
});
