function initGameHall() {
  const hall = document.getElementById('game-hall');
  const club = document.getElementById('club-home');
  const back = document.getElementById('back-to-games');
  const params = new URLSearchParams(location.search);
  const nativeMode = document.documentElement.dataset.androidMode;
  const nativeHall = nativeMode==='hall';
  const resumeKey = 'x-board-room';
  const botLevelKey = 'x-board-bot-level';
  const readBotLevel = () => {
    const saved = localStorage.getItem(botLevelKey);
    return ['easy','medium','professional'].includes(saved) ? saved : 'medium';
  };
  let botLevel = readBotLevel();
  let botMatchId = null;
  let kind, mode, state, room, selected, promotion, timer;
  let busy = false;
  let generation = 0;
  const title = () => ({
    domino:tr('دومينو','Dominoes'), chess:tr('شطرنج','Chess'), tawla:tr('طاولة','Backgammon'),
    regular:tr('طاولة عادية','Backgammon'), mahbousa:tr('طاولة محبوسة','Mahbousa')
  });
  const color = seat => seat ? tr('الأسود','Black') : tr('الأبيض','White');
  const active = () => state && state.winner===null && (!room || room.ready);
  const myTurn = () => active() && (mode==='local' || state.turn===(room?.seat??0));
  const backLabel = () => tr('رجوع','Back');
  const name = seat => mode==='local' ? color(seat) : (seat===(room?.seat??0) ?
    tr('أنت','You') : mode==='bot' ? tr('الكمبيوتر','Computer') : tr('المنافس','Opponent'));

  function reset() {
    generation++;
    clearTimeout(timer);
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
    const connect = `<button class="hall-btn gold" data-action="create">${tr('افتح غرفة','Create room')}</button>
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
        state.reason==='resign' ? tr('انسحاب','Resignation') : tr('خروج كل الأحجار','All checkers off');
      return `${reason} · ${tr('الفائز','Winner')} ${name(state.winner)}`;
    }
    if (state.opening) return tr('رمية البداية · الأعلى يبدأ','Opening roll · highest starts');
    const prefix = state.check ? tr('كش · ','Check · ') : state.passed ? tr('عدّى الدور · ','Turn passed · ') : '';
    return prefix+(myTurn() && mode!=='local' ? tr('دورك','Your turn') : tr('دور ','To move · ')+name(state.turn));
  }

  function player(seat) {
    const score = state.kind==='chess' ? color(seat) :
      `${state.off[seat]} / 15`+(state.bar[seat]?` · ${tr('برّه','Bar')} ${state.bar[seat]}`:'');
    return `<div class="hall-player ${state.turn===seat&&active()?'current':''}">
      <i class="counter ${seat?'ebony':'pearl'}"></i><b>${name(seat)}</b>
      <small dir="ltr">${mode==='local' && state.kind==='chess'?'':score}</small></div>`;
  }

  function render() {
    const chess = kind==='chess';
    const seat = room?.seat??0;
    const legal = myTurn() ? BoardGames.moves(state) : [];
    const board = boardViewMarkup(state,selected,legal,seat===1,promotion);
    const waiting = room && !room.ready;
    const ended = state.winner!==null;
    const code = room ? `<button class="hall-code" data-action="copy">${tr('كود الغرفة','Room code')} <bdi>${room.code}</bdi> ⧉</button>` : '';
    let controls = '';
    if (ended) controls = `<button class="hall-btn gold" data-action="again">${tr('لعبة جديدة','New game')}</button>`;
    else if (!waiting && chess) {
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
        ${code}
        <div class="hall-players">${player(1-seat)}${player(seat)}</div>
        <div class="hall-status" role="status">${status()}</div>
        <div class="hall-controls">${controls}</div>
        <p class="hall-note" role="status"></p>
      </aside></section>`;
  }

  function update(next, onlineRoom=null) {
    clearTimeout(timer);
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
    document.body.classList.add('board-playing');
    if (room) {
      if (state.winner === null) localStorage.setItem(resumeKey,room.code);
      else localStorage.removeItem(resumeKey);
    }
    render();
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

  function schedule() {
    clearTimeout(timer);
    if (room && state.winner===null) {
      timer = setTimeout(poll,document.hidden?4000:myTurn()?2400:850);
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

  async function request(code,body,since) {
    let key = localStorage.getItem('x-domino-player-key');
    if (!key) {
      key = clientUUID();
      localStorage.setItem('x-domino-player-key',key);
    }
    const url = '/api/boards'+(code?'/'+code:'')+(since?'?since='+since:'');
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

  async function connect(code, resume=false) {
    if (busy) return;
    if (code!==null && !/^[A-HJ-NP-Z2-9]{8}$/.test(code)) {
      note(tr('راجع كود الغرفة','Check the room code'));
      return;
    }
    busy = true;
    const session = generation;
    note(tr('جاري الاتصال…','Connecting…'));
    try {
      const data = await request(code,resume?null:code?{action:'join'}:{action:'create',kind});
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
      const data = await request(room.code,null,room.revision);
      if (session!==generation || busy || current!==room) return;
      if (data) update(data.state,data);
      else note('');
    } catch (error) {
      if (session===generation && !busy && current===room) networkError(error);
    } finally {
      if (session===generation && !busy && current===room) schedule();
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
    if (state.winner!==null) return showHall();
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
    const {game,mode:choice,square,promote,action,level} = button.dataset;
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
    setup(params.get('board'),true);
  } else if (!dominoLink) showHall();
}
