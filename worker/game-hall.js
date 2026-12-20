function initGameHall() {
  const hall = document.getElementById('game-hall');
  const club = document.getElementById('club-home');
  const back = document.getElementById('back-to-games');
  const params = new URLSearchParams(location.search);
  const nativeMode = document.documentElement.dataset.androidMode;
  const nativeHall = nativeMode==='hall';
  const resumeKey = 'x-board-room';
  const botLevelKey = 'x-board-bot-level';
  const boardTurnPresets = { chess: [30, 60, 120], regular: [20, 30, 45], mahbousa: [20, 30, 45] };
  const readBotLevel = () => {
    const saved = localStorage.getItem(botLevelKey);
    return ['easy','medium','professional'].includes(saved) ? saved : 'medium';
  };
  let botLevel = readBotLevel();
  let botMatchId = null;
  let selectedTurnSec = null;
  let watchKey = null;
  let turnEndsAt = 0;
  let clockTimer = null;
  let lastRewardedKey = null;
  let ws = null;
  let wsConnected = false;
  let wsRetryTimer = null;
  let wsPingTimer = null;
  let wsRetries = 0;
  let kind, mode, state, room, selected, promotion, timer;
  let busy = false;
  let generation = 0;
  const escapeText = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const avatarUrl = id => {
    if (typeof cafeArt === 'undefined' || typeof cafePortraits === 'undefined') return '';
    return cafeArt[cafePortraits[id]] || cafeArt[cafePortraits.moallem] || '';
  };
  const guestIdentity = () => {
    try {
      const cfg = JSON.parse(localStorage.getItem('x-domino-config') || '{}');
      return {
        name: typeof cfg.playerName === 'string' ? cfg.playerName.trim().slice(0, 24) : '',
        charId: typeof cfg.selectedCharId === 'string' ? cfg.selectedCharId : 'moallem'
      };
    } catch { return { name: '', charId: 'moallem' }; }
  };
  const title = () => ({
    domino:tr('دومينو','Dominoes'), chess:tr('شطرنج','Chess'), tawla:tr('طاولة','Backgammon'),
    regular:tr('طاولة عادية','Backgammon'), mahbousa:tr('طاولة محبوسة','Mahbousa')
  });
  const color = seat => seat ? tr('الأسود','Black') : tr('الأبيض','White');
  const active = () => state && state.winner===null && (!room || room.ready);
  const mySeat = () => room?.spectator ? null : (room?.seat ?? 0);
  const myTurn = () => active() && !room?.spectator && (mode==='local' || state.turn===(room?.seat??0));
  const backLabel = () => tr('رجوع','Back');
  const name = seat => {
    if (room?.profiles?.[seat]?.name) return room.profiles[seat].name;
    if (mode==='local') return color(seat);
    return seat===(room?.seat??0) ? tr('أنت','You') : mode==='bot' ? tr('الكمبيوتر','Computer') : tr('المنافس','Opponent');
  };
  const boardShareUrl = (withWatch = false) => {
    if (!room) return '';
    const u = new URL('/', location.origin);
    u.searchParams.set('board', kind);
    u.searchParams.set('room', room.code);
    if (withWatch && room.watchKey) u.searchParams.set('watch', room.watchKey);
    return u.href;
  };

  function reset() {
    generation++;
    clearTimeout(timer);
    clearInterval(clockTimer);
    clearTimeout(wsRetryTimer);
    clearInterval(wsPingTimer);
    if (ws) { try { ws.close(); } catch {} }
    ws = null;
    wsConnected = false;
    wsRetryTimer = wsPingTimer = null;
    wsRetries = 0;
    clockTimer = null;
    turnEndsAt = 0;
    watchKey = null;
    state = room = mode = selected = promotion = botMatchId = null;
    busy = false;
    document.body.classList.remove('board-playing');
  }

  function openDomino() {
    if (nativeHall) {
      location.href = '/?play=domino';
      return;
    }
    reset();
    hall.hidden = true;
    hall.replaceChildren();
    back.textContent = tr('كل الألعاب','All games');
    showHome(true);
    if (params.get('section')==='online') showOnlineHome();
  }

  function showHall() {
    reset();
    kind = null;
    club.hidden = true;
    hall.hidden = false;
    hall.dir = isEn() ? 'ltr' : 'rtl';
    const labels = title();
    const canInstall = !nativeMode && !window.AndroidApp;
    const resume = localStorage.getItem(resumeKey);
    hall.innerHTML = `<div class="hall-page">
      <div class="hall-top">
        <div class="hall-brand" dir="ltr"><i>X</i> DOMINO</div>
        <div class="hall-tools">${canInstall ? `<button data-action="install">${tr('تحميل التطبيق','Install app')}</button>`:''}
        <button data-action="language">${tr('EN','عربي')}</button></div>
      </div>
      <div class="hall-main">
        <h1 class="hall-title">${tr('اختار لعبتك','Choose your game')}</h1>
        <div class="hall-games" dir="rtl">
          <button data-game="domino" class="hall-card"><span>${labels.domino}</span></button>
          <button data-game="chess" class="hall-card"><span>${labels.chess}</span></button>
          <button data-game="tawla" class="hall-card"><span>${labels.tawla}</span></button>
        </div>
        ${!nativeMode && /^[A-HJ-NP-Z2-9]{8}$/.test(resume) ? `<button class="hall-btn" data-action="resume">${tr('ارجع للغرفة','Resume room')} ${resume}</button>`:''}
        <p class="hall-note" role="status"></p>
      </div></div>`;
    window.dispatchEvent(new Event('x-domino-home'));
  }

  function setup(game, online=false) {
    reset();
    kind = game;
    const labels = title();
    const levelLabel = {easy:tr('سهل','Easy'),medium:tr('متوسط','Medium'),professional:tr('محترف','Pro')};
    const levelPicker = game!=='tawla' ? `<div class="hall-level" role="group" aria-label="${tr('مستوى الكمبيوتر','Bot difficulty')}">
      ${['easy','medium','professional'].map(level =>
        `<button type="button" data-level="${level}" aria-pressed="${botLevel===level}">${levelLabel[level]}</button>`).join('')}</div>` : '';
    const choose = `${levelPicker}<button class="hall-btn gold" data-mode="bot">${tr('ضد الكمبيوتر','Play computer')}</button>
      <button class="hall-btn" data-mode="local">${tr('اتنين على نفس الجهاز','Two on this device')}</button>
      ${nativeMode && !nativeHall?'':`<button class="hall-btn" data-mode="online">${tr('أونلاين بكود غرفة','Online with a room code')}</button>`}`;
    const presets = boardTurnPresets[game] || boardTurnPresets.regular;
    if (!presets.includes(selectedTurnSec)) selectedTurnSec = presets[1];
    const clockPicker = `<div class="hall-level" role="group" aria-label="${tr('وقت الدور','Turn timer')}">
      ${presets.map(sec => `<button type="button" data-seconds="${sec}" aria-pressed="${selectedTurnSec===sec}">${sec} ${tr('ث','s')}</button>`).join('')}</div>`;
    const connect = `${clockPicker}<button class="hall-btn gold" data-action="create">${tr('افتح غرفة','Create room')}</button>
      <form class="hall-join"><input aria-label="${tr('كود الغرفة','Room code')}" required maxlength="8" minlength="8"
        dir="ltr" autocomplete="off" placeholder="${tr('كود الغرفة','Room code')}">
        <button class="hall-btn">${tr('انضم','Join')}</button></form>`;
    const tawla = `<button class="hall-btn gold" data-game="regular">${labels.regular}</button>
      <button class="hall-btn" data-game="mahbousa">${labels.mahbousa}</button>`;
    const parent = online ? game : ['regular','mahbousa'].includes(game) ? 'tawla' : 'home';
    hall.innerHTML = `<section class="hall-setup">
      <div class="hall-art" data-cover="${game==='chess'?'chess':'tawla'}"></div>
      <div class="hall-options"><h1>${labels[game]}</h1>
      ${online ? connect : game==='tawla'?tawla:choose}
      ${online && localStorage.getItem(resumeKey) ? `<button class="hall-btn" data-action="resume">${tr('ارجع للغرفة','Resume room')}</button>` : ''}
      <button class="hall-back" data-game="${parent}">${backLabel()}</button>
      <p class="hall-note" role="status"></p></div></section>`;
  }

  function status() {
    if (room && !room.ready) return tr('في انتظار صاحبك','Waiting for your friend');
    if (state.reason==='locked') return tr('تعادل · الطاولة مقفولة','Draw · both sides blocked');
    if (state.winner==='draw') return state.reason==='stalemate' ? tr('تعادل بالخنق','Stalemate') : tr('تعادل','Draw');
    if (state.winner!==null) {
      const reason = state.reason==='mate' ? tr('كش مات','Checkmate') :
        state.reason==='resign' ? tr('انسحاب','Resignation') :
        state.reason==='timeout' ? tr('انتهاء الوقت','Time out') : tr('خروج كل الأحجار','All checkers off');
      return `${reason} · ${tr('الفائز','Winner')} ${name(state.winner)}`;
    }
    if (state.opening) return tr('رمية البداية · الأعلى يبدأ','Opening roll · highest starts');
    const prefix = state.check ? tr('كش · ','Check · ') : state.passed ? tr('عدّى الدور · ','Turn passed · ') : '';
    return prefix+(myTurn() && mode!=='local' ? tr('دورك','Your turn') : tr('دور ','To move · ')+name(state.turn));
  }

  function player(seat) {
    const profile = room?.profiles?.[seat];
    const imgSrc = profile?.avatar ? avatarUrl(profile.avatar) : '';
    const avatar = imgSrc ? `<img class="hall-avatar" src="${imgSrc}" alt="">` : `<i class="counter ${seat?'ebony':'pearl'}"></i>`;
    const series = room?.series;
    const wins = series && (series[0] + series[1] > 0) ? ` · <b class="hall-wins">${series[seat]||0}</b>` : '';
    const score = state.kind==='chess' ? color(seat) :
      `${state.off[seat]} / 15`+(state.bar[seat]?` · ${tr('برّه','Bar')} ${state.bar[seat]}`:'');
    const isCurrent = state.turn===seat && active();
    return `<div class="hall-player ${isCurrent?'current':''}">
      ${avatar}<b>${escapeText(name(seat))}${wins}</b>
      <small dir="ltr">${mode==='local' && state.kind==='chess'?'':score}</small></div>`;
  }

  function renderClock() {
    const el = hall.querySelector('.hall-clock');
    if (!el) return;
    if (!room || !room.ready || state.winner !== null || !turnEndsAt) {
      el.hidden = true;
      return;
    }
    const left = Math.max(0, Math.ceil((turnEndsAt - Date.now()) / 1000));
    el.hidden = false;
    el.textContent = `⏱ ${left}${tr('ث','s')}`;
    el.classList.toggle('danger', left <= 10);
    if (left === 0 && !busy) poll();
  }

  function render() {
    const chess = kind==='chess';
    const spectator = Boolean(room?.spectator);
    const viewSeat = room?.spectator ? 0 : (room?.seat??0);
    const legal = myTurn() ? BoardGames.moves(state) : [];
    const board = boardViewMarkup(state,selected,legal,viewSeat===1,promotion);
    const waiting = room && !room.ready;
    const ended = state.winner!==null;
    const watchBadge = spectator ? `<div class="hall-watch-badge">👁 ${tr('وضع المشاهدة','Spectator Mode')}</div>` : '';
    const clock = room && room.ready && !ended ? `<div class="hall-clock" hidden></div>` : '';
    const code = room && !spectator ? `<div class="hall-share-row">
      <button class="hall-code" data-action="copy">${tr('كود الغرفة','Room code')} <bdi>${room.code}</bdi> ⧉</button>
      <button class="hall-mini" data-action="copy-link" title="${tr('نسخ رابط الدعوة','Copy invite link')}">🔗</button>
      <button class="hall-mini" data-action="whatsapp" title="${tr('مشاركة على واتساب','Share on WhatsApp')}">💬</button>
      ${room.watchKey ? `<button class="hall-mini" data-action="copy-watch" title="${tr('نسخ رابط المشاهدة','Copy watch link')}">👁</button>` : ''}
    </div>` : '';
    let controls = '';
    if (ended) {
      if (spectator) controls = `<button class="hall-btn" data-action="exit">${tr('خروج','Exit')}</button>`;
      else if (room) {
        if (room.rematchRequested) {
          controls = `<button class="hall-btn" disabled>${tr('في انتظار موافقة المنافس…','Waiting for opponent…')}</button>`;
        } else if (room.opponentRematch) {
          controls = `<button class="hall-btn gold" data-action="rematch">${tr('المنافس طالب ثأر · وافق!','Accept Rematch!')}</button>`;
        } else {
          controls = `<button class="hall-btn gold" data-action="rematch">${tr('العب تاني (ثأر)','Rematch')}</button>`;
        }
        controls += `<button class="hall-btn" data-action="new-room">${tr('غرفة جديدة','New room')}</button>`;
      } else {
        controls = `<button class="hall-btn gold" data-action="again">${tr('لعبة جديدة','New game')}</button>`;
      }
    } else if (!waiting && chess) {
      controls = `<div class="ch-log" dir="ltr">${state.log.slice(-8).map(m=>`<span>${m}</span>`).join('')}</div>`;
    } else if (!waiting) {
      controls = diceMarkup(state);
      if (myTurn() && !state.dice.length) controls += `<button class="hall-btn gold" data-action="roll">${tr('ارمي الزهر','Roll dice')}</button>`;
      if (legal.some(m => m.to==='off')) controls += `<button class="hall-btn gold" data-square="off" ${legal.some(m=>m.from===selected&&m.to==='off')?'':'disabled'}>${tr('طلّع الحجر','Bear off')}</button>`;
    }
    hall.innerHTML = `<section class="hall-match ${chess?'ch-match':'bg-match'}">
      <div class="hall-board">${board}</div>
      <aside class="hall-panel">
        <div class="hall-heading"><h1>${title()[kind]}</h1><button class="hall-back" data-action="exit">${tr('خروج','Exit')}</button></div>
        ${watchBadge}${code}${clock}
        <div class="hall-players">${player(1-viewSeat)}${player(viewSeat)}</div>
        <div class="hall-status" role="status">${status()}</div>
        <div class="hall-controls">${controls}</div>
        <p class="hall-note" role="status"></p>
      </aside></section>`;
    renderClock();
  }

  function update(next, onlineRoom=null) {
    clearTimeout(timer);
    clearInterval(clockTimer);
    clockTimer = null;
    const movement = state && next.last && next.reason!=='resign';
    const pieceSelector = ':is(.ch-piece,.counter:last-of-type)';
    const source = movement && hall.querySelector(`[data-square="${next.last.from}"] ${pieceSelector}`)?.getBoundingClientRect();
    if (state && next.winner!==null && state.winner===null) {
      CafeAudio.play('win');
      if (mode==='bot' && next.winner===0 && botMatchId && !nativeMode) claimBotReward(next.kind,botLevel,botMatchId,generation);
    }
    else if (state && next.last && onlineRoom?.revision!==room?.revision) CafeAudio.play('tile');
    state = next;
    room = onlineRoom;
    kind = state.kind;
    selected = promotion = null;
    turnEndsAt = room && room.ready && state.winner === null && typeof room.turnInMs === 'number'
      ? Date.now() + room.turnInMs : 0;
    if (turnEndsAt) clockTimer = setInterval(renderClock, 500);
    document.body.classList.add('board-playing');
    if (room && !room.spectator) {
      if (state.winner === null) localStorage.setItem(resumeKey,room.code);
      else localStorage.removeItem(resumeKey);
    }
    if (room && !room.spectator && room.ready && next.winner === null && next.turn === room.seat && typeof CafeNotify !== 'undefined') {
      CafeNotify.turn(room.code + ':' + room.revision, title()[kind]);
    }
    render();
    if (room?.reward > 0) {
      const rewardKey = room.code + ':' + (room.roundNumber || 1);
      if (rewardKey !== lastRewardedKey) {
        lastRewardedKey = rewardKey;
        note(tr(`+${room.reward} كوينز مكافأة الفوز!`, `+${room.reward} coins for winning!`));
      }
    }
    if (source && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const piece = hall.querySelector(`[data-square="${next.last.to}"] ${pieceSelector}`);
      if (piece?.animate) {
        const end = piece.getBoundingClientRect();
        const x = source.left + source.width/2 - end.left - end.width/2;
        const y = source.top + source.height/2 - end.top - end.height/2;
        piece.animate([{transform:`translate(${x}px,${y}px)`},{transform:'none'}],
          {duration:170,easing:'ease-out'});
      }
    }
    schedule();
  }

  function connectBoardSocket() {
    if (typeof WebSocket === 'undefined' || !room || nativeMode || location.hostname === 'appassets.androidplatform.net') return;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    clearTimeout(wsRetryTimer);
    clearInterval(wsPingTimer);
    const session = generation;
    const code = room.code;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    let socket;
    try {
      socket = new WebSocket(`${proto}//${location.host}/api/boards/${code}/ws`);
    } catch { return; }
    ws = socket;
    socket.addEventListener('open', () => {
      if (session !== generation || ws !== socket) { try { socket.close(); } catch {} return; }
      wsConnected = true;
      wsRetries = 0;
      wsPingTimer = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) { try { socket.send('ping'); } catch {} }
      }, 25000);
      schedule();
    });
    socket.addEventListener('message', event => {
      if (session !== generation || ws !== socket || event.data === 'pong') return;
      try {
        const msg = JSON.parse(event.data);
        if (msg?.type === 'sync' && (!msg.revision || msg.revision > (room?.revision || 0))) {
          clearTimeout(timer);
          timer = setTimeout(poll, 0);
        }
      } catch {}
    });
    const down = () => {
      if (ws !== socket) return;
      wsConnected = false;
      ws = null;
      clearInterval(wsPingTimer);
      if (session === generation && room) {
        schedule();
        const attempt = ++wsRetries;
        wsRetryTimer = setTimeout(connectBoardSocket, Math.min(15000, 2000 * (2 ** Math.min(3, attempt - 1))));
      }
    };
    socket.addEventListener('close', down);
    socket.addEventListener('error', down);
  }

  function schedule() {
    clearTimeout(timer);
    if (room && (state.winner===null || !room.spectator)) {
      connectBoardSocket();
      const base = wsConnected ? 8000 : state.winner!==null ? 1400 : myTurn() ? 2200 : 850;
      timer = setTimeout(poll, document.hidden ? 6000 : base);
    } else if (mode==='bot' && active() && !myTurn()) {
      timer = setTimeout(()=>submit(BoardGames.bot(state,botLevel)),kind==='chess'?320:480);
    }
  }

  async function claimBotReward(gameKind, level, matchKey, session) {
    try {
      const response = await fetch('/api/cafe',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'boardBotWin',kind:gameKind,level,matchKey}),
        signal:AbortSignal.timeout(6000)
      });
      if (!response.ok || session!==generation) return;
      const data = await response.json();
      if (session!==generation) return;
      if (data.rewarded && data.amount > 0) {
        note(tr(`+${data.amount} كوينز مكافأة الفوز على الكمبيوتر (باقي لك ${data.remainingToday} النهاردة)`,`+${data.amount} coins for beating the computer (${data.remainingToday} left today)`));
      } else if (data.remainingToday === 0) {
        note(tr('وصلت للحد اليومي لمكافآت الكمبيوتر. العب أونلاين لمكافآت كاملة!','Daily AI reward limit reached. Play online for full rewards!'));
      }
    } catch {}
  }

  function note(message) {
    const line = hall.querySelector('.hall-note');
    if (line) line.textContent = message;
  }

  async function request(code,body,since,watch) {
    let key = localStorage.getItem('x-domino-player-key');
    if (!key) {
      key = clientUUID();
      localStorage.setItem('x-domino-player-key',key);
    }
    const qs = new URLSearchParams();
    if (since) qs.set('since', String(since));
    if (watch) qs.set('watch', watch);
    const query = qs.toString();
    const url = '/api/boards'+(code?'/'+code:'')+(query?'?'+query:'');
    const response = await fetch(url,{
      method:body?'POST':'GET',headers:{'X-Player-Key':key,'Content-Type':'application/json'},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(9000)
    });
    if (response.status===204) return null;
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error),{status:response.status});
    return data;
  }

  function networkError(error) {
    if (error.status===403 || error.status===404) {
      if (room) showHall();
      localStorage.removeItem(resumeKey);
      hall.querySelector('[data-action="resume"]')?.remove();
    }
    const english = {403:'Seat unavailable',404:'Room not found',409:'Room full or position changed',429:'Please wait before creating a room'};
    note(error.status ? tr(error.message,english[error.status]||'Unable to complete this action') :
      tr('الاتصال اتقطع، جرّب تاني','Connection lost, try again'));
  }

  async function connect(code, resume=false, watch=null) {
    if (busy) return;
    if (code!==null && !/^[A-HJ-NP-Z2-9]{8}$/.test(code)) {
      note(tr('راجع كود الغرفة','Check the room code'));
      return;
    }
    busy = true;
    const session = generation;
    watchKey = watch;
    note(tr('جاري الاتصال…','Connecting…'));
    try {
      const payload = resume || watch ? null : code
        ? {action:'join', ...guestIdentity()}
        : {action:'create', kind, turnSeconds: selectedTurnSec, ...guestIdentity()};
      const data = await request(code, payload, undefined, watch);
      if (session!==generation) return;
      mode = 'online';
      update(data.state,data);
    } catch (error) {
      if (session===generation) networkError(error);
    } finally {
      if (session===generation) busy = false;
    }
  }

  async function poll() {
    if (busy || !room) return;
    const session = generation;
    const current = room;
    try {
      const data = await request(room.code,null,room.revision,watchKey);
      if (session!==generation || busy || current!==room) return;
      if (data) update(data.state,data);
      else note('');
    } catch (error) {
      if (session===generation && !busy && current===room) networkError(error);
    } finally {
      if (session===generation && !busy && current===room) schedule();
    }
  }

  async function requestRematch() {
    if (busy || !room || room.spectator) return;
    const session = generation;
    busy = true;
    clearTimeout(timer);
    try {
      const data = await request(room.code,{action:'rematch',revision:room.revision});
      if (session!==generation) return;
      update(data.state,data);
    } catch (error) {
      if (session===generation) networkError(error);
    } finally {
      if (session===generation) {
        busy = false;
        schedule();
      }
    }
  }

  async function submit(move, resign=false) {
    if (busy) return;
    if (!room) {
      const next = BoardGames.play(state,move);
      if (next) {
        CafeAudio.play(move.roll?'knock':'tile');
        update(next);
      }
      return;
    }
    const session = generation;
    busy = true;
    clearTimeout(timer);
    try {
      const data = await request(room.code,{action:resign?'resign':'play',revision:room.revision,move});
      if (session!==generation) return;
      if (resign) {
        localStorage.removeItem(resumeKey);
        showHall();
      } else update(data.state,data);
    } catch (error) {
      if (session===generation) networkError(error);
    } finally {
      if (session===generation) {
        busy = false;
        schedule();
      }
    }
  }

  function pick(square) {
    if (!myTurn() || promotion) return;
    const point = /^\d+$/.test(square)?Number(square):square;
    const moves = BoardGames.moves(state);
    const matches = moves.filter(m=>m.from===selected && m.to===point);
    if (matches.length && matches[0].promotion) promotion = matches;
    else if (matches.length) {
      const {from,to,die} = matches[0];
      submit({from,to,die});
      return;
    } else {
      selected = selected!==point && moves.some(m=>m.from===point) ? point : null;
      if (selected!==null) CafeAudio.play('pick');
    }
    render();
  }

  function exitMatch() {
    if (state.winner!==null || room?.spectator) return showHall();
    const message = room?.ready ? tr('تنسحب من المباراة؟ المنافس هيكسب.','Resign this game? Your opponent will win.') :
      room ? tr('تقفل الغرفة؟','Close this room?') : tr('تخرج من اللعبة؟','Leave this game?');
    const dialog = document.createElement('dialog');
    dialog.className = 'hall-confirm';
    dialog.innerHTML = `<p>${message}</p><form method="dialog">
      <button class="hall-btn gold" value="stay">${tr('كمّل اللعب','Keep playing')}</button>
      <button class="hall-btn" value="exit">${tr('خروج','Exit')}</button></form>`;
    document.body.append(dialog);
    const session = generation;
    dialog.onclose = () => {
      dialog.remove();
      if (session!==generation || dialog.returnValue!=='exit') return;
      if (room && state.winner===null) submit(undefined,true);
      else showHall();
    };
    dialog.showModal();
  }

  hall.addEventListener('submit',event=>{
    event.preventDefault();
    connect(event.target.querySelector('input').value.trim().toUpperCase());
  });
  hall.addEventListener('click',async event=>{
    const button = event.target.closest('button');
    if (!button || busy) return;
    const {game,mode:choice,square,promote,action,level,seconds} = button.dataset;
    if (seconds) {
      selectedTurnSec = Number(seconds);
      hall.querySelectorAll('[data-seconds]').forEach(el => el.setAttribute('aria-pressed',String(Number(el.dataset.seconds)===selectedTurnSec)));
      return;
    }
    if (level && ['easy','medium','professional'].includes(level)) {
      botLevel = level;
      localStorage.setItem(botLevelKey,level);
      hall.querySelectorAll('[data-level]').forEach(el => el.setAttribute('aria-pressed',String(el.dataset.level===level)));
      return;
    }
    if (game==='home') return showHall();
    if (game==='domino') return openDomino();
    if (game) return setup(game);
    if (choice==='online') {
      if (nativeHall) location.href = '/?play='+kind;
      else setup(kind,true);
      return;
    }
    if (choice) {
      mode = choice;
      botMatchId = choice==='bot' ? clientUUID() : null;
      update(BoardGames.start(kind));
      return;
    }
    if (square!==undefined) return pick(square);
    if (promote) return submit({from:selected,to:promotion[0].to,promotion:promote});
    switch (action) {
      case 'cancel': promotion = null; render(); break;
      case 'language': toggleSiteLanguage(); showHall(); break;
      case 'install': document.getElementById('club-install-btn').click(); break;
      case 'create': connect(null); break;
      case 'resume': connect(localStorage.getItem(resumeKey),true); break;
      case 'roll': submit({roll:true}); break;
      case 'exit': exitMatch(); break;
      case 'rematch': requestRematch(); break;
      case 'new-room': setup(kind,true); break;
      case 'again':
        if (room) setup(kind,true);
        else {
          botMatchId = mode==='bot' ? clientUUID() : null;
          update(BoardGames.start(kind));
        }
        break;
      case 'copy':
        try {
          await navigator.clipboard.writeText(room.code);
          note(tr('الكود اتنسخ','Room code copied'));
        } catch { note(room.code); }
        break;
      case 'copy-link': {
        const url = boardShareUrl(false);
        try {
          await navigator.clipboard.writeText(url);
          note(tr('رابط الدعوة اتنسخ','Invite link copied'));
        } catch { note(url); }
        break;
      }
      case 'copy-watch': {
        const url = boardShareUrl(true);
        try {
          await navigator.clipboard.writeText(url);
          note(tr('رابط المشاهدة اتنسخ','Watch link copied'));
        } catch { note(url); }
        break;
      }
      case 'whatsapp': {
        const text = `${tr('تعالى نلعب','Join my game of')} ${title()[kind]} — ${boardShareUrl(false)}`;
        window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener,noreferrer');
        break;
      }
    }
  });
  back.addEventListener('click',showHall);
  back.textContent = tr('كل الألعاب','All games');
  back.hidden = Boolean(nativeMode);
  const dominoLink = roomInviteCode() || params.has('section') || params.has('perf') ||
    location.hash.includes('watch=') || nativeMode || localStorage.getItem(lastSeatStorage);
  if (nativeHall) {
    window.boardBack = () => {
      if (!kind) return false;
      if (document.querySelector('.hall-confirm')) document.querySelector('.hall-confirm').close();
      else if (state) exitMatch();
      else showHall();
      return true;
    };
    showHall();
  } else if (!roomInviteCode() && ['regular','mahbousa','chess'].includes(params.get('board'))) {
    showHall();
    const boardCode = (params.get('room') || '').trim().toUpperCase();
    const boardWatch = (params.get('watch') || '').trim();
    if (/^[A-HJ-NP-Z2-9]{8}$/.test(boardCode)) {
      kind = params.get('board');
      connect(boardCode, false, boardWatch || null);
    } else setup(params.get('board'),true);
  } else if (!dominoLink) showHall();
}
