// All tile geometry, overlays and animation endpoints share logical table coordinates.
function cafeArm(absoluteArm, viewer) {
  const directions = ['bottom','right','top','left'];
  const index = directions.indexOf(absoluteArm);
  return index < 0 ? absoluteArm : directions[(index - viewer + 4) % 4];
}
const cafeId = id => document.getElementById(id);
const cafePortraits = { moallem:'captain', osta:'beats', afandi:'afandi', am_said:'uncle', nawal:'layla', mansour:'sailor', gaber:'saidi', fouad:'bald', pasha:'pasha', moallema:'moallema', khawaga:'khawaga', king:'king' };
let cafeShopTab = 'theme';
let cafeTableActive = false;
let cafeOwnsPortraitFullscreen = false;
let cafePortraitLocked = false;
let cafePortraitInFullscreen = false;
let cafeOrientationRequest = 0;
let cafeSwapTimer;
let localSwapEnd = 0;
let cafeLastThrow = 0;
let cafeStyleUser;
let cafeStyleSerial = 0;
let cafeWalletState = { theme:'cafe',skin:'ivory',coins:0,owned:[] };
const practiceKey = 'x-domino-practice-wallet';
function cafePractice() {
  try { return JSON.parse(localStorage.getItem(practiceKey)) || { theme:'cafe',skin:'ivory',coins:0,owned:[] }; }
  catch { return { theme:'cafe',skin:'ivory',coins:0,owned:[] }; }
}
function cafePracticeMode() { return !onlineState.active && (Boolean(engine) || !navigator.onLine); }
function cafeViewportPoint(x,y) { return {x,y}; }
function cafeRect(el) { return el.getBoundingClientRect(); }
function cafeBindOrientation() {
  window.addEventListener('resize', cafeOrientation);
  window.addEventListener('orientationchange', cafeOrientation);
  screen.orientation?.addEventListener?.('change', cafeOrientation);
  document.addEventListener('fullscreenchange', cafeOrientation);
}

async function cafeFullscreenLandscape() {
  if (document.fullscreenElement) {
    await cafeResetOrientation();
    if (document.fullscreenElement) await document.exitFullscreen?.().catch(() => {});
    return;
  }
  if (!document.documentElement.requestFullscreen) return;
  const request = ++cafeOrientationRequest;
  try {
    await document.documentElement.requestFullscreen();
    if (request !== cafeOrientationRequest || !cafeTableActive) {
      if (!cafeTableActive && document.fullscreenElement) await document.exitFullscreen();
      return;
    }
    cafeOwnsPortraitFullscreen = true;
    if (matchMedia('(pointer: coarse), (hover: none)').matches && screen.orientation?.lock) {
      await screen.orientation.lock('landscape');
      // Release after the switch so subsequent physical rotations remain available.
      if (request === cafeOrientationRequest || !cafeTableActive) screen.orientation.unlock?.();
    }
  } catch {
    // Fullscreen and orientation requests are optional browser capabilities.
  }
}
function cafeOrientation() {
  if (!document.fullscreenElement) {
    cafeOwnsPortraitFullscreen = false;
    if (cafePortraitInFullscreen) {
      void cafeResetOrientation();
      cafeShowOrientationMode('اتجاه اللعب بيتغيّر مع اتجاه الموبايل.');
    }
  }
  requestAnimationFrame(() => { if (engine && cafeTableActive) {
    renderBoard(); renderHand(); cafeReanchor();
  } });
}

async function cafeResetOrientation() {
  cafeOrientationRequest++;
  cafePortraitLocked = false;
  cafePortraitInFullscreen = false;
  try { screen.orientation?.unlock?.(); } catch {}
  if (cafeOwnsPortraitFullscreen && document.fullscreenElement) {
    cafeOwnsPortraitFullscreen = false;
    try { await document.exitFullscreen(); } catch {}
  }
}

function cafeShowOrientationMode(message) {
  cafeId('table-orientation-status').textContent = message;
  for (const button of cafeId('table-orientation-options').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String((button.dataset.orientation === 'portrait') === cafePortraitLocked));
  }
}

async function cafeSelectOrientation(portrait) {
  if (!cafeTableActive) return;
  const buttons = cafeId('table-orientation-options').querySelectorAll('button');
  for (const button of buttons) button.disabled = true;
  const request = ++cafeOrientationRequest;
  try {
    if (!portrait) {
      await cafeResetOrientation();
      cafeShowOrientationMode('اتجاه اللعب بيتغيّر مع اتجاه الموبايل.');
      return;
    }
    if (!screen.orientation?.lock) throw Error('Orientation lock unavailable');
    if (!document.fullscreenElement && document.fullscreenEnabled) {
      await document.documentElement.requestFullscreen();
      cafeOwnsPortraitFullscreen = Boolean(document.fullscreenElement);
    }
    if (request !== cafeOrientationRequest) {
      await cafeResetOrientation();
      return;
    }
    await screen.orientation.lock('portrait');
    if (request !== cafeOrientationRequest) {
      await cafeResetOrientation();
      return;
    }
    cafePortraitLocked = true;
    cafePortraitInFullscreen = Boolean(document.fullscreenElement);
    cafeShowOrientationMode('الوضع الرأسي شغّال.');
  } catch {
    await cafeResetOrientation();
    if (!cafeTableActive) return;
    if (matchMedia('(orientation: portrait)').matches) {
      cafeShowOrientationMode('أنت في الوضع الرأسي. اتجاه اللعبة بيتابع اتجاه الموبايل.');
    } else {
      cafeShowOrientationMode('فعّل التدوير التلقائي من إعدادات الموبايل ولفّه بالطول.');
    }
  } finally {
    for (const button of buttons) button.disabled = false;
    cafeOrientation();
  }
}
function cafeActive(active) {
  if (active === cafeTableActive) return;
  cafeTableActive = active;
  document.body.classList.toggle('at-table',active);
  CafeAudio.active(active);
  if (!active) {
    clearInterval(cafeSwapTimer);
    cafeSpeech.clear();
    localSwapEnd = 0;
    if (cafeId('cafe-rematch').open) cafeId('cafe-rematch').close();
    cafeId('moment-clip').hidden = true;
    document.querySelectorAll('.cafe-bubble,.cafe-flight').forEach(el => el.remove());
    void cafeResetOrientation();
    cafeShowOrientationMode('');
  }
  cafeOrientation();
}
function cafeButton(label, action, className='') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  button.onclick = action;
  return button;
}
function cafeApplyWallet(wallet) {
  cafeWalletState = wallet;
  document.documentElement.dataset.cafeTheme = wallet.theme || 'cafe';
  document.documentElement.dataset.cafeSkin = wallet.skin || 'ivory';
  document.documentElement.dataset.cafeVictory = wallet.victory || 'victory_classic';
  const topCoins = document.getElementById?.('club-top-coins');
  if (topCoins) topCoins.textContent = String(wallet.coins ?? 0);
  if (typeof refreshAppearanceOwned === 'function') refreshAppearanceOwned();
  if (typeof initAvatarPicker === 'function') initAvatarPicker();
}
async function cafeWalletRequest(item) {
  const serial = ++cafeStyleSerial;
  const owner = account?.username || '';
  if (cafePracticeMode()) {
    const wallet = cafePractice();
    wallet.victory ||= 'victory_classic';
    if (item) {
      const entry = cafeItems[item];
      if (entry.cost && !wallet.owned.includes(item)) {
        if (wallet.coins < entry.cost) throw Error('رصيد التدريب مش كفاية.');
        wallet.coins -= entry.cost;
        wallet.owned.push(item);
      }
      if (entry.group === 'theme' || entry.group === 'skin' || entry.group === 'victory') wallet[entry.group] = item;
      localStorage.setItem(practiceKey,JSON.stringify(wallet));
    }
    cafeApplyWallet(wallet);
    return;
  }
  let key = localStorage.getItem('x-domino-player-key');
  if (!key) { key = clientUUID(); localStorage.setItem('x-domino-player-key',key); }
  const options = { method:item ? 'POST':'GET', headers:{'X-Player-Key':key}, cache:'no-store' };
  if (item) { options.headers['Content-Type']='application/json'; options.body=JSON.stringify({item}); }
  const response = await fetch('/api/cafe',options);
  const wallet = await response.json();
  if (!response.ok) throw Error(wallet.error || 'تعذّر فتح المتجر.');
  if (serial !== cafeStyleSerial || owner !== (account?.username || '')) return;
  cafeApplyWallet(wallet);
}
function cafeLoadProfile() {
  const owner = account?.username || 'guest';
  if (owner === cafeStyleUser) return;
  cafeStyleUser = owner;
  cafeApplyWallet({theme:'cafe',skin:'ivory',victory:'victory_classic',coins:0,owned:[]});
  cafeWalletRequest().catch(()=>{});
}
function cafeDialog(title, compact=false) {
  const dialog = cafeId('cafe-dialog');
  dialog.classList.toggle('social-popover',compact);
  cafeId('cafe-dialog-title').textContent = title;
  cafeId('cafe-dialog-body').replaceChildren();
  cafeId('cafe-dialog-status').textContent = '';
  if (!dialog.open) dialog.showModal();
  return cafeId('cafe-dialog-body');
}
function cafeGroup(root,label) {
  const section = document.createElement('section');
  const heading = document.createElement('h3');
  heading.textContent = label;
  const row = document.createElement('div');
  row.className = 'cafe-options';
  section.append(heading,row); root.append(section);
  return row;
}
function cafeCelebrateWin(effect = cafeWalletState?.victory) {
  if (!effect || effect === 'victory_classic' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const host = cafeId('app');
  if (!host) return;
  const layer = document.createElement('div');
  layer.className = 'cafe-victory-layer';
  layer.setAttribute('aria-hidden', 'true');
  const count = effect === 'victory_fireworks' ? 36 : 28;
  const palette = effect === 'victory_coins'
    ? ['#fde047', '#f59e0b', '#fbbf24']
    : ['#fde047', '#34d399', '#f43f5e', '#38bdf8', '#fb923c'];
  for (let i = 0; i < count; i++) {
    const piece = document.createElement('span');
    piece.className = 'cafe-victory-piece';
    if (effect === 'victory_coins') {
      piece.textContent = '🪙';
      piece.style.fontSize = (18 + (i % 4) * 5) + 'px';
      piece.style.left = ((i * 37) % 94 + 3) + '%';
      piece.style.top = '-24px';
      piece.animate([
        { transform: 'translateY(0) rotate(0deg) scale(0.9)', opacity: 1 },
        { transform: `translateY(${85 + (i % 5) * 8}dvh) rotate(${360 + (i % 3) * 180}deg) scale(1.05)`, opacity: 0.1 }
      ], { duration: 1500 + (i % 6) * 260, delay: (i % 8) * 90, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' });
    } else if (effect === 'victory_fireworks') {
      const burst = i % 3;
      const angle = ((i - burst) / 3) * (Math.PI * 2 / 12);
      const radius = 58 + (i % 4) * 18;
      piece.style.width = '10px';
      piece.style.height = '10px';
      piece.style.borderRadius = '999px';
      piece.style.background = palette[i % palette.length];
      piece.style.boxShadow = `0 0 12px ${palette[i % palette.length]}`;
      piece.style.left = [28, 50, 72][burst] + '%';
      piece.style.top = [34, 24, 38][burst] + '%';
      piece.animate([
        { transform: 'translate(-50%, -50%) scale(0.3)', opacity: 1 },
        { transform: `translate(calc(-50% + ${Math.cos(angle) * radius}px), calc(-50% + ${Math.sin(angle) * radius}px)) scale(1.15)`, opacity: 1, offset: 0.65 },
        { transform: `translate(calc(-50% + ${Math.cos(angle) * radius * 1.25}px), calc(-50% + ${Math.sin(angle) * radius * 1.25 + 24}px)) scale(0.2)`, opacity: 0 }
      ], { duration: 1050, delay: burst * 280, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
    } else {
      piece.style.width = (7 + (i % 4) * 2) + 'px';
      piece.style.height = (12 + (i % 3) * 3) + 'px';
      piece.style.borderRadius = '3px';
      piece.style.background = palette[i % palette.length];
      piece.style.left = ((i * 29) % 94 + 3) + '%';
      piece.style.top = '-18px';
      piece.animate([
        { transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
        { transform: `translate(${(i % 2 ? 1 : -1) * (18 + (i % 4) * 10)}px, 92dvh) rotate(${240 + i * 25}deg)`, opacity: 0.15 }
      ], { duration: 1700 + (i % 5) * 260, delay: (i % 7) * 95, easing: 'ease-out' });
    }
    layer.append(piece);
  }
  host.append(layer);
  setTimeout(() => layer.remove(), 2900);
}

async function cafeShop(requestedTab = null) {
  if (requestedTab) cafeShopTab = requestedTab;
  const en = typeof isEn === 'function' && isEn();
  const shopTitle = en ? 'Shop & Customize' : 'تخصيص ومتجر';
  const root = cafeDialog(shopTitle);
  const status = cafeId('cafe-dialog-status');
  try { await cafeWalletRequest(); } catch (error) { status.textContent=error.message; return; }
  if (!cafeId('cafe-dialog').open || cafeId('cafe-dialog-title').textContent !== shopTitle) return;

  let previewTheme = cafeWalletState.theme || 'cafe';
  let previewSkin = cafeWalletState.skin || 'ivory';

  function renderShopBody() {
    root.replaceChildren();
    status.textContent = '';
    const balance = document.createElement('p');
    balance.className = 'cafe-coins';
    balance.textContent = (cafePracticeMode()
      ? (en ? 'Practice Balance' : 'رصيد التدريب')
      : (en ? 'Club Balance' : 'رصيد القعدة')) + ' · 🪙 ' + cafeWalletState.coins;
    root.append(balance);

    const tabs = [
      ['theme', en ? 'Tables' : 'الطاولات'],
      ['skin', en ? 'Tiles' : 'الأحجار'],
      ['avatar', en ? 'Avatars' : 'الشخصيات'],
      ['throw', en ? 'Throws' : 'الرميات'],
      ['victory', en ? 'Victory' : 'الفوز']
    ];
    const tabBar = document.createElement('div');
    tabBar.className = 'cafe-shop-tabs';
    tabBar.setAttribute('role', 'tablist');
    for (const [id, label] of tabs) {
      const tabBtn = cafeButton(label, () => {
        cafeShopTab = id;
        renderShopBody();
      }, 'cafe-shop-tab');
      tabBtn.setAttribute('role', 'tab');
      tabBtn.setAttribute('aria-selected', String(cafeShopTab === id));
      tabBar.append(tabBtn);
    }
    root.append(tabBar);

    const buyOrEquip = async (id, btn) => {
      btn.disabled = true;
      status.textContent = '';
      try {
        await cafeWalletRequest(id);
        previewTheme = cafeWalletState.theme || previewTheme;
        previewSkin = cafeWalletState.skin || previewSkin;
        renderShopBody();
      } catch (error) {
        status.textContent = error.message;
        btn.disabled = false;
      }
    };

    const applyCardState = (btn, priceEl, selected, owned) => {
      const state = selected ? 'selected' : owned ? 'owned' : 'locked';
      btn.classList.add('is-' + state);
      priceEl.classList.add('cafe-shop-badge--' + state);
    };

    if (cafeShopTab === 'theme' || cafeShopTab === 'skin') {
      const stage = document.createElement('div');
      stage.id = 'shop-live-preview';
      stage.className = 'cafe-shop-live-stage';
      stage.dataset.previewTheme = previewTheme;
      const tilesRow = document.createElement('div');
      tilesRow.className = 'cafe-shop-live-tiles';
      for (const sampleTile of [{ a: 6, b: 6, ori: 'vertical' }, { a: 3, b: 5, ori: 'horizontal' }]) {
        const holder = document.createElement('span');
        holder.className = 'shop-tile-preview';
        holder.dataset.cafeSkin = previewSkin;
        holder.innerHTML = createTileHTML({ a: sampleTile.a, b: sampleTile.b }, { orientation: sampleTile.ori, halfSize: 15 });
        tilesRow.append(holder);
      }
      const caption = document.createElement('span');
      caption.className = 'cafe-shop-live-caption';
      const themeName = typeof cafeItemLabel === 'function' ? cafeItemLabel(previewTheme, cafeItems[previewTheme]?.label || previewTheme) : (cafeItems[previewTheme]?.label || previewTheme);
      const skinName = typeof cafeItemLabel === 'function' ? cafeItemLabel(previewSkin, cafeItems[previewSkin]?.label || previewSkin) : (cafeItems[previewSkin]?.label || previewSkin);
      caption.textContent = `${themeName} · ${skinName}`;
      stage.append(tilesRow, caption);
      root.append(stage);

      const grid = document.createElement('div');
      grid.className = 'cafe-options cafe-shop-grid-2';
      for (const [id, item] of Object.entries(cafeItems).filter(([, entry]) => entry.group === cafeShopTab)) {
        const owned = !item.cost || cafeWalletState.owned.includes(id);
        const selected = cafeWalletState[cafeShopTab] === id;
        const isPreviewed = (cafeShopTab === 'theme' ? previewTheme : previewSkin) === id;
        const itemTitle = typeof cafeItemLabel === 'function' ? cafeItemLabel(id, item.label) : item.label;
        const badge = selected ? (en ? 'Selected ✓' : 'مُختار ✓') : owned ? (en ? 'Owned' : 'مملوك') : `🔒 ${item.cost} 🪙`;
        const wrap = document.createElement('div');
        wrap.className = 'cafe-shop-card-wrap';
        const button = cafeButton('', () => buyOrEquip(id, button), 'cafe-shop-card');
        if (cafeShopTab === 'skin') {
          const sample = document.createElement('span');
          sample.className = 'shop-tile-preview';
          sample.dataset.cafeSkin = id;
          sample.innerHTML = createTileHTML({ a: 2, b: 5 }, { orientation: 'horizontal', halfSize: 14 });
          button.append(sample);
        }
        const nameEl = document.createElement('strong');
        nameEl.textContent = itemTitle;
        const priceEl = document.createElement('small');
        priceEl.className = 'cafe-shop-price';
        priceEl.textContent = badge;
        applyCardState(button, priceEl, selected, owned);
        button.append(nameEl, priceEl);
        button.dataset.sample = id;
        button.setAttribute('aria-pressed', String(selected));
        wrap.append(button);
        if (!selected) {
          const previewBtn = cafeButton(
            isPreviewed ? (en ? 'Previewing 👁' : 'قيد المعاينة 👁') : (en ? 'Preview 👁' : 'معاينة 👁'),
            () => {
              if (cafeShopTab === 'theme') previewTheme = id;
              else previewSkin = id;
              renderShopBody();
            },
            'cafe-shop-preview-btn'
          );
          previewBtn.setAttribute('aria-pressed', String(isPreviewed));
          wrap.append(previewBtn);
        }
        grid.append(wrap);
      }
      root.append(grid);
      return;
    }

    if (cafeShopTab === 'avatar') {
      const grid = document.createElement('div');
      grid.className = 'cafe-options cafe-shop-grid-3';
      const currentAvatar = account?.avatar || config.selectedCharId;
      for (const char of CHARACTERS.filter(c => cafePortraits[c.id])) {
        const shopId = typeof cafeAvatarShopId === 'function' ? cafeAvatarShopId(char.id) : null;
        const item = shopId ? cafeItems[shopId] : null;
        const owned = !item || !item.cost || cafeWalletState.owned.includes(shopId) || currentAvatar === char.id;
        const selected = currentAvatar === char.id;
        const label = typeof charName === 'function' ? charName(char) : char.name;
        const badge = selected ? (en ? 'Selected ✓' : 'مُختار ✓') : owned ? (item ? (en ? 'Owned' : 'مملوك') : (en ? 'Free' : 'مجاني')) : `🔒 ${item.cost} 🪙`;
        const button = cafeButton('', async () => {
          button.disabled = true;
          status.textContent = '';
          try {
            if (onlineState.watchKey) throw Error(en ? 'Customization is for seated players.' : 'التخصيص للاعبين على الطاولة.');
            if (!owned && shopId) await cafeWalletRequest(shopId);
            if (onlineState.active && !await onlineAction('avatar', { charId: char.id })) throw Error(en ? 'Could not update avatar.' : 'تعذّر تحديث الشخصية على الطاولة.');
            if (engine && !onlineState.active) { seatCharacters[0] = char; renderSeats(); }
            if (account) { account = await accountRequest('profile', { nickname: account.nickname, avatar: char.id }); renderAccount(true); }
            else { selectCharacter(char.id); localStorage.setItem('cafe-guest-avatar', char.id); }
            renderShopBody();
          } catch (error) {
            status.textContent = error.message;
            button.disabled = false;
          }
        }, 'cafe-shop-card cafe-shop-avatar-card');
        button.insertAdjacentHTML('afterbegin', renderAvatarSVG(char, 52));
        const nameEl = document.createElement('strong');
        nameEl.textContent = label;
        const priceEl = document.createElement('small');
        priceEl.className = 'cafe-shop-price';
        priceEl.textContent = badge;
        applyCardState(button, priceEl, selected, owned);
        button.append(nameEl, priceEl);
        button.setAttribute('aria-pressed', String(selected));
        grid.append(button);
      }
      root.append(grid);
      return;
    }

    if (cafeShopTab === 'throw') {
      const grid = document.createElement('div');
      grid.className = 'cafe-options cafe-shop-grid-3';
      for (const [id, item] of Object.entries(cafeItems).filter(([, entry]) => entry.group === 'throw')) {
        const owned = cafeWalletState.owned.includes(id);
        const throwMeta = cafeThrows[item.throwKey];
        const title = typeof cafeItemLabel === 'function' ? cafeItemLabel(id, item.label) : item.label;
        const button = cafeButton('', () => owned ? null : buyOrEquip(id, button), 'cafe-shop-card');
        const icon = document.createElement('span');
        icon.className = 'cafe-shop-big-icon';
        icon.textContent = throwMeta?.[0] || '🎁';
        const nameEl = document.createElement('strong');
        nameEl.textContent = title;
        const priceEl = document.createElement('small');
        priceEl.className = 'cafe-shop-price';
        priceEl.textContent = owned ? (en ? 'Unlocked ✓' : 'مفتوحة ✓') : `🔒 ${item.cost} 🪙`;
        applyCardState(button, priceEl, owned, owned);
        button.append(icon, nameEl, priceEl);
        button.setAttribute('aria-pressed', String(owned));
        grid.append(button);
      }
      root.append(grid);
      return;
    }

    if (cafeShopTab === 'victory') {
      const grid = document.createElement('div');
      grid.className = 'cafe-options cafe-shop-grid-2';
      const icons = { victory_classic: '🏆', victory_confetti: '🎊', victory_coins: '🪙', victory_fireworks: '🎆' };
      for (const [id, item] of Object.entries(cafeItems).filter(([, entry]) => entry.group === 'victory')) {
        const owned = !item.cost || cafeWalletState.owned.includes(id);
        const selected = (cafeWalletState.victory || 'victory_classic') === id;
        const title = typeof cafeItemLabel === 'function' ? cafeItemLabel(id, item.label) : item.label;
        const badge = selected ? (en ? 'Selected ✓' : 'مُختار ✓') : owned ? (en ? 'Owned' : 'مملوك') : `🔒 ${item.cost} 🪙`;
        const wrap = document.createElement('div');
        wrap.className = 'cafe-victory-item';
        const button = cafeButton('', () => buyOrEquip(id, button), 'cafe-shop-card');
        const icon = document.createElement('span');
        icon.className = 'cafe-shop-big-icon';
        icon.textContent = icons[id] || '✨';
        const nameEl = document.createElement('strong');
        nameEl.textContent = title;
        const priceEl = document.createElement('small');
        priceEl.className = 'cafe-shop-price';
        priceEl.textContent = badge;
        applyCardState(button, priceEl, selected, owned);
        button.append(icon, nameEl, priceEl);
        button.setAttribute('aria-pressed', String(selected));
        wrap.append(button);
        if (id !== 'victory_classic') {
          const previewBtn = cafeButton(en ? 'Preview ✨' : 'معاينة ✨', () => cafeCelebrateWin(id), 'cafe-shop-preview-btn');
          wrap.append(previewBtn);
        }
        grid.append(wrap);
      }
      root.append(grid);
    }
  }
  renderShopBody();
}
function cafeSoundMenu() {
  const en = typeof isEn === 'function' && isEn();
  const root=cafeDialog(en ? 'Audio Settings' : 'صوت القعدة');
  const channels = en
    ? [['ambience','Cafe Ambience & Oud'],['effects','Tile Sound Effects']]
    : [['ambience','أجواء القهوة والعود'],['effects','مؤثرات اللعب']];
  for (const [channel,label] of channels) {
    const row=cafeGroup(root,label);
    const settings=CafeAudio.get(channel);
    const muteText = muted => muted ? (en ? 'Unmute' : 'تشغيل') : (en ? 'Mute' : 'كتم');
    const toggle=cafeButton(muteText(settings.muted),()=>{
      const muted=!CafeAudio.get(channel).muted;
      CafeAudio.set(channel,{muted}); toggle.textContent=muteText(muted);
      toggle.setAttribute('aria-pressed',String(muted));
    });
    toggle.setAttribute('aria-pressed',String(settings.muted));
    const volume=document.createElement('input');
    Object.assign(volume,{type:'range',min:0,max:1,step:0.01,value:settings.volume});
    volume.setAttribute('aria-label',(en ? 'Volume: ' : 'مستوى ')+label);
    volume.oninput=()=>CafeAudio.set(channel,{volume:Number(volume.value)});
    row.append(toggle,volume);
  }
}
function cafeIdentitySeat() { return onlineState.active?onlineState.mySeat:0; }
function cafeAvatar(seat) { return seatElement(seat)?.querySelector('.club-seat-avatar') || seatElement(seat); }
function cafeThrowArt(key) {
  if (key!=='tea' && key!=='tarboosh') return document.createTextNode(cafeThrows[key][0]);
  const icon=document.createElement('span');
  icon.className='cafe-throw-art';
  const drawing=key==='tea'
    ? '<path d="M9 6h18l-3 23H12z" fill="#ffdda3" stroke="#fff8de"/><path d="M11 13h14l-2 14H13z" fill="#aa480b"/><path d="M13 9l2 16" stroke="#fff4c4" stroke-width="2"/><ellipse cx="18" cy="30" rx="12" ry="2" fill="#c69a5c"/>'
    : '<path d="M6 28l4-19q8-5 16 0l4 19q-12 5-24 0" fill="#be303a" stroke="#692235"/><ellipse cx="18" cy="9" rx="8" ry="3" fill="#e76360"/><path d="M18 8q8-4 10 3l2 10" fill="none" stroke="#282235" stroke-width="2.5"/>';
  icon.innerHTML='<svg viewBox="0 0 36 36" aria-hidden="true">'+drawing+'</svg>';
  return icon;
}
function cafeFlight(from,to,key) {
  if (!engine) return;
  const start=centerOf(cafeAvatar(from));
  if (!start) return;
  const destinations=to==='all'?[0,1,2,3].filter(i=>i!==from):[to];
  function impact(node,receiver) {
    const avatar=cafeAvatar(node);
    if(!avatar) return;
    avatar.querySelector('.cafe-emoji-impact')?.remove();
    const mark=document.createElement('span');
    mark.className='cafe-emoji-impact'+(receiver?' receiver':' sender');
    mark.append(cafeThrowArt(key));
    avatar.append(mark);
    setTimeout(()=>mark.remove(),2000);
  }
  impact(from,false);
  let sounded=false;
  for (const seat of destinations) {
    const end=centerOf(cafeAvatar(seat));
    if (!end) continue;
    const el=document.createElement('span');
    el.className='cafe-flight'; el.append(cafeThrowArt(key));
    Object.assign(el.style,{left:start.x+'px',top:start.y+'px'});
    cafeId('app').append(el);
    const dx=end.x-start.x,dy=end.y-start.y;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    const arc=Math.min(86,Math.abs(dx)*.24+22);
    const spin=dx>=0?14:-14;
    const frames=(reduced?[1]:[0,.2,.4,.6,.8,1]).map(t=>({
      opacity:t<0.9?1:0.92,
      transform:'translate(-50%,-50%) translate('+dx*t+'px,'+(dy*t-4*t*(1-t)*arc)+'px) scale('+(1+Math.sin(Math.PI*t)*.42)+') rotate('+(Math.sin(Math.PI*t)*spin)+'deg)'
    }));
    el.animate(frames,{duration:reduced?80:640,easing:'cubic-bezier(0.22, 0.68, 0.32, 1)',fill:'forwards'}).finished.then(()=>{
      el.remove();
      if (!cafeTableActive) return;
      impact(seat,true);
      if (!sounded) { CafeAudio.play(cafeThrows[key][2]?key:'pick'); sounded=true; }
      if (cafeThrows[key][2] && !reduced) {
        const sparks=key==='bomb'?16:8;
        for (let k=0;k<sparks;k++) {
          const angle=(Math.PI*2*k)/sparks;
          const dist=(key==='bomb'?34:24)+(k%2)*8;
          const spark=document.createElement('i'); spark.className='cafe-spark';
          Object.assign(spark.style,{left:end.x+'px',top:end.y+'px'});cafeId('app').append(spark);
          spark.animate([
            {transform:'translate(-50%,-50%) scale(1.1)',opacity:1},
            {transform:'translate(calc(-50% + '+Math.cos(angle)*dist+'px),calc(-50% + '+Math.sin(angle)*dist+'px)) scale(0.3)',opacity:0}
          ],{duration:420,easing:'cubic-bezier(0.16, 1, 0.3, 1)'}).finished.finally(()=>spark.remove());
        }
      }
    }).catch(()=>el.remove());
  }
}
function cafeInteract(seat) {
  if (onlineState.watchKey || seat===cafeIdentitySeat()) return;
  const root=cafeDialog(engine.playerNames[seat],true);
  const dialog=cafeId('cafe-dialog');
  const n=typeof engine!=='undefined'&&engine?.numPlayers||4;
  const rel=(seat-cafeIdentitySeat()+n)%n;
  dialog.dataset.position=n===2?(rel===0?'bottom':'top'):['bottom','right','top','left'][rel];
  const address=cafeGroup(root,tr('إرسال إلى', 'Send to'));
  let target=seat;
  const choices=[seat,'all'].map(value=>cafeButton(value==='all'?tr('الكل', 'Everyone'):engine.playerNames[seat],()=>{
    target=value;choices.forEach((b,i)=>b.setAttribute('aria-pressed',String([seat,'all'][i]===target)));
  }));
  choices[0].setAttribute('aria-pressed','true'); address.append(...choices);
  for (const paid of [false,true]) {
    const row=cafeGroup(root,paid?tr('رميات القهوة', 'Cafe throwables'):tr('إيموجي', 'Emoji'));
    row.classList.add('cafe-throw-grid');
    const english = { laugh:'Laugh', angry:'Angry', clap:'Clap', shock:'Surprised', wink:'Wink', tea:'Tea glass', tomato:'Tomato', rose:'Rose', tarboosh:'Tarboosh', applause:'Applause', shibshib:'Cafe Slipper', coffee:'Egyptian Coffee', bomb:'X Bomb' };
    for (const [key,[glyph,label,cost,shopItem]] of Object.entries(cafeThrows).filter(([,v])=>Boolean(v[2])===paid)) {
      if (shopItem && !cafeWalletState.owned.includes(shopItem)) continue;
      const name=tr(label, english[key]);
      const button=cafeButton('',async()=>{
        const status=cafeId('cafe-dialog-status');
        if (Date.now()-cafeLastThrow<2500) { status.textContent=tr('استنى شوية بين الرميات.', 'Wait a moment between throws.'); return; }
        cafeLastThrow=Date.now();
        if (onlineState.active) {
          if (!await onlineAction('throw',{key,target,eventId:clientUUID()})) {status.textContent=cafeId('setup-online-status').textContent || tr('تعذّر إرسال الرمية.', 'Could not send the reaction.'); return;}
        } else {
          const wallet=cafePractice();
          if (cost>wallet.coins) {status.textContent=tr('رصيد التدريب مش كفاية.', 'Not enough practice coins.');return;}
          wallet.coins-=cost;localStorage.setItem(practiceKey,JSON.stringify(wallet));cafeFlight(0,target,key);
        }
        cafeId('cafe-dialog').close();
      });
      button.classList.add('cafe-throw-tile');
      button.title=name;
      button.setAttribute('aria-label',name);
      button.append(cafeThrowArt(key));row.append(button);
    }
  }
  if (onlineState.roomData?.seats[seat]?.registered) root.append(cafeButton(tr('حساب اللاعب', 'Player profile'),()=>{cafeId('cafe-dialog').close();openPlayer(seat);}));
}
function cafeAnchor(el,seat) {
  const node=cafeAvatar(seat);
  if(!node)return;
  const r=cafeRect(node),board=cafeRect(cafeId('board-tiles-layer'));
  const {clientWidth:w,clientHeight:h}=cafeId('app');
  const n=typeof engine!=='undefined'&&engine?.numPlayers||4;
  const rel=(seat-cafeIdentitySeat()+n)%n;
  const side=n===2?(rel===0?'bottom':'top'):['bottom','right','top','left'][rel];
  const across=side==='bottom'||side==='top';
  const space=across?w:(side==='right'?w-board.right:board.left);
  el.dataset.side=side;
  el.style.maxWidth=Math.max(1,space-4)+'px';
  el.style.maxHeight=Math.max(1,(across?(side==='bottom'?h-board.bottom:board.top):h)-3)+'px';
  const width=el.offsetWidth,height=el.offsetHeight;
  const x=across?r.right+5:side==='right'?board.right+2:board.left-width-2;
  const y=across?(side==='bottom'?Math.max(board.bottom+2,r.top):Math.min(board.top-height-2,r.top)):r.bottom+4;
  el.style.left=Math.max(1,Math.min(w-width-1,x))+'px';
  el.style.top=Math.max(1,Math.min(h-height-1,y))+'px';
}
const cafeSpeech=new Map();
function cafeBubble(seat,text) {
  if(cafeSpeech.has(seat)){cafeSpeech.get(seat).push(text);return;}
  const queue=[text];cafeSpeech.set(seat,queue);
  function next(){
    if(cafeSpeech.get(seat)!==queue)return;
    const el=document.createElement('span');el.className='cafe-bubble';el.dataset.seat=seat;el.textContent=queue.shift();
    cafeId('app').append(el);cafeAnchor(el,seat);
    setTimeout(()=>{el.remove();if(cafeSpeech.get(seat)!==queue)return;if(queue.length)next();else cafeSpeech.delete(seat);},4000);
  }
  next();
}
function cafeReanchor(){
  if(!engine)return;
  for(const el of document.querySelectorAll('.cafe-bubble'))cafeAnchor(el,Number(el.dataset.seat));
}
function cafeMessages(previous,messages) {
  const seen=new Set(previous.map(m=>m.id));
  for(const m of messages) {
    if(seen.has(m.id)||!m.senderUid||mutedPlayers.has(m.senderUid))continue;
    const seat=onlineState.roomData.seats.findIndex(s=>s.uid===m.senderUid);
    if(seat<0||!engine)continue;
    if(m.reaction?.kind==='throw') cafeFlight(seat,m.reaction.target,m.reaction.key);
    else if(m.reaction) showReaction(m.reaction.kind,m.reaction.key,m.text,m.sender||onlineState.roomData.seats[seat]?.name||'');
    else cafeBubble(seat,m.text);
  }
}

function cafeRematch(data, choose = target => onlineAction('cafeSwap',{target}), timeout = null) {
  const dialog=cafeId('cafe-rematch');
  if (!data.swapEndsAt || data.spectator || data.mySeat!==data.engineState?.balaaSeat) {
    clearInterval(cafeSwapTimer); if(dialog.open)dialog.close();return;
  }
  if(dialog.open)return;
  const row=dialog.querySelector('.cafe-options');row.replaceChildren();
  data.seats.forEach((seat,index)=>{
    if(index===data.mySeat)return;
    const button=cafeButton(seat.name,()=>choose(index));
    const character = CHARACTERS.find(c => c.id === seat.charId) || CHARACTERS[index];
    button.insertAdjacentHTML('afterbegin',renderAvatarSVG(character,42));
    row.append(button);
  });
  row.append(cafeButton(tr('استمر مكاني', 'Keep my seat'),()=>choose(null)));
  const deadline=performance.now()+data.swapEndsAt-data.serverNow;
  const tick=()=>{
    const left=Math.max(0,Math.ceil((deadline-performance.now())/1000));
    cafeId('cafe-remaining').textContent=tr(left+' ث', left+'s');
    if (!left && timeout) timeout();
  };
  tick();clearInterval(cafeSwapTimer);cafeSwapTimer=setInterval(tick,250);dialog.showModal();
}

function cafeAnimateSwap(from,to) {
  const ends=[seatElement(from),seatElement(to)];
  ends.forEach((end,i)=>{
    const avatar=end?.querySelector('.club-seat-avatar');
    const a=centerOf(ends[1-i]), b=centerOf(end);
    if (!avatar || !a || !b || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const copy=avatar.cloneNode(true);
    copy.removeAttribute('data-clock-seat');
    copy.className='cafe-swap-flight';
    Object.assign(copy.style,{left:b.x+'px',top:b.y+'px'});
    cafeId('cafe-swap').append(copy);
    copy.animate([{transform:'translate(-50%,-50%) translate('+(a.x-b.x)+'px,'+(a.y-b.y)+'px)'},{transform:'translate(-50%,-50%)'}],{duration:650,easing:'ease-in-out'}).finished.finally(()=>copy.remove());
  });
  CafeAudio.play('swap');
  showBoardToast(tr('البالع غيّر الكرسي عشان العتب!', 'New seat, new luck for the Balaa!'));
}

function cafeLocalRematch() {
  const now=Date.now();
  function begin(target) {
    if (!engine?.matchOver) return;
    clearInterval(cafeSwapTimer);
    if (cafeId('cafe-rematch').open) cafeId('cafe-rematch').close();
    if (Number.isInteger(target)) {
      // The local player's camera always faces south after the physical seat swap.
      for (const list of [engine.playerNames,seatCharacters]) {
        [list[0],list[target]]=[list[target],list[0]];
        list.push(...list.splice(0,target));
      }
    }
    engine.resetMatch();
    engine.startRound();
    selectedTileId=null;
    updateHandOrderControls(false);
    onEngineStateChanged();
    if (Number.isInteger(target)) cafeAnimateSwap(0,(4-target)%4);
  }
  if (engine.balaaSeat!==0) return begin(null);
  cafeRematch({swapEndsAt:now+10000,serverNow:now,mySeat:0,engineState:engine,
    seats:seatCharacters.map((c,i)=>({charId:c.id,name:engine.playerNames[i]}))},begin,()=>begin(null));
}

const creditedPracticeRounds = new WeakSet();
function cafePracticeReward() {
  const result=engine?.roundSummary;
  if (onlineState.active || engine?.turnState!=='ROUND_OVER' || !result || creditedPracticeRounds.has(result)) return;
  creditedPracticeRounds.add(result);
  const wallet=cafePractice();
  wallet.coins+=cafeAwards(engine,0,true);
  localStorage.setItem(practiceKey,JSON.stringify(wallet));
}

function installBoardCredit() {
  const board=cafeId('felt-board');
  let pending, tip, x, y;
  const cancel=()=>clearTimeout(pending);
  board.addEventListener('pointerdown', event=>{
    const tile=event.target.closest('[data-played-by]');
    if(!tile || event.button!==0) return;
    cancel();
    ({clientX:x,clientY:y}=event);
    const name=engine?.playerNames[Number(tile.dataset.playedBy)];
    if (!name) return;
    pending=setTimeout(()=>{
      tip?.remove();
      if(!tile.isConnected) return;
      const bubble=document.createElement('span');
      bubble.className='played-by-bubble';
      bubble.textContent=name;
      // Anchor to the tile from the board's stacking context, above tile effects.
      board.append(bubble);
      const field = board.getBoundingClientRect();
      const card = tile.getBoundingClientRect();
      const gap = 6;
      const left = card.left - field.left - board.clientLeft + (card.width - bubble.offsetWidth) / 2;
      const above = card.top - field.top - board.clientTop - bubble.offsetHeight - gap;
      const top = above >= gap ? above : card.bottom - field.top - board.clientTop + gap;
      bubble.style.left = Math.max(gap, Math.min(left, board.clientWidth - bubble.offsetWidth - gap)) + 'px';
      bubble.style.top = Math.max(gap, Math.min(top, board.clientHeight - bubble.offsetHeight - gap)) + 'px';
      tip=bubble;
      setTimeout(()=>bubble.remove(),2200);
    },500);
  });
  board.addEventListener('pointermove',e=>{if(Math.hypot(e.clientX-x,e.clientY-y)>9)cancel();});
  for(const event of ['pointerup','pointercancel','pointerleave']) board.addEventListener(event,cancel);
  board.addEventListener('contextmenu',e=>{if(e.target.closest('[data-played-by]'))e.preventDefault();});
}

const CafeFeel = (() => {
  let trauma = 0;
  let rafId = null;
  let lastFrameAt = 0;
  let phase = 0;
  let lastFlashAt = 0;
  let lastRoundCueKey = null;
  const seenTileCues = new Set();

  function reducedMotion() {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function nowMs() {
    return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
  }

  function haptic(tier) {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const patterns = {
      tick: 6,
      tap: 9,
      small: 12,
      medium: [16, 22, 18],
      large: [24, 28, 36]
    };
    const pattern = patterns[tier];
    if (!pattern) return;
    try { navigator.vibrate(pattern); } catch {}
  }

  function stepShake(timestamp) {
    const target = typeof document !== 'undefined' ? document.getElementById('wooden-table') : null;
    if (!target || reducedMotion()) {
      trauma = 0;
      rafId = null;
      if (target) target.style.transform = '';
      return;
    }
    const dt = lastFrameAt ? Math.min(0.05, Math.max(0.001, (timestamp - lastFrameAt) / 1000)) : 1 / 60;
    lastFrameAt = timestamp;
    trauma = Math.max(0, trauma - 2.9 * dt);
    if (trauma <= 0.001) {
      trauma = 0;
      rafId = null;
      target.style.transform = '';
      return;
    }
    if (typeof dragState !== 'undefined' && dragState?.active) {
      target.style.transform = '';
    } else {
      phase += dt;
      const intensity = trauma * trauma;
      const ox = (Math.sin(phase * 57) * 0.65 + Math.sin(phase * 93) * 0.35) * 13 * intensity;
      const oy = (Math.cos(phase * 63) * 0.65 + Math.cos(phase * 99) * 0.35) * 11 * intensity;
      const rot = Math.sin(phase * 49) * 1.4 * intensity;
      target.style.transform = `translate3d(${ox.toFixed(2)}px, ${oy.toFixed(2)}px, 0) rotate(${rot.toFixed(2)}deg)`;
    }
    rafId = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(stepShake) : null;
  }

  function addTrauma(amount) {
    if (reducedMotion() || !Number.isFinite(amount) || amount <= 0) return trauma;
    trauma = Math.min(1, trauma + amount);
    if (!rafId && typeof requestAnimationFrame === 'function') {
      lastFrameAt = 0;
      rafId = requestAnimationFrame(stepShake);
    }
    return trauma;
  }

  function resetShake() {
    trauma = 0;
    if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
    rafId = null;
    const target = typeof document !== 'undefined' ? document.getElementById('wooden-table') : null;
    if (target) target.style.transform = '';
  }

  function tileImpact(tileEl, tier = 'small') {
    if (reducedMotion() || !tileEl || typeof document === 'undefined') return;
    const layer = document.getElementById('board-tiles-layer');
    if (!layer || !tileEl.isConnected) return;
    const layerRect = layer.getBoundingClientRect();
    const tileRect = tileEl.getBoundingClientRect();
    if (!tileRect.width || !tileRect.height) return;
    const ring = document.createElement('span');
    ring.className = 'tile-impact-ring' + (tier !== 'small' ? ` tile-impact-ring--${tier}` : '');
    ring.setAttribute('aria-hidden', 'true');
    ring.style.left = (tileRect.left - layerRect.left + tileRect.width / 2) + 'px';
    ring.style.top = (tileRect.top - layerRect.top + tileRect.height / 2) + 'px';
    layer.append(ring);
    const cleanup = () => ring.remove();
    ring.addEventListener('animationend', cleanup, { once: true });
    setTimeout(cleanup, 540);
  }

  function floatCallout(anchorEl, text, variant = 'double') {
    if (reducedMotion() || !text || typeof document === 'undefined') return;
    const board = document.getElementById('felt-board');
    if (!board) return;
    const badge = document.createElement('span');
    badge.className = 'cafe-float-callout' + (variant ? ` cafe-float-callout--${variant}` : '');
    badge.setAttribute('aria-hidden', 'true');
    badge.textContent = text;
    if (anchorEl && anchorEl.isConnected && typeof board.getBoundingClientRect === 'function') {
      const boardRect = board.getBoundingClientRect();
      const rect = anchorEl.getBoundingClientRect();
      if (boardRect.width && rect.width) {
        const x = Math.max(48, Math.min(boardRect.width - 48, rect.left - boardRect.left + rect.width / 2));
        const y = Math.max(36, Math.min(boardRect.height - 32, rect.top - boardRect.top + rect.height / 2));
        badge.style.left = x + 'px';
        badge.style.top = y + 'px';
      }
    }
    board.append(badge);
    const cleanup = () => badge.remove();
    badge.addEventListener('animationend', cleanup, { once: true });
    setTimeout(cleanup, 1150);
  }

  function flashFelt() {
    if (reducedMotion() || typeof document === 'undefined') return;
    const now = nowMs();
    if (now - lastFlashAt < 600) return;
    lastFlashAt = now;
    const board = document.getElementById('felt-board');
    if (!board) return;
    board.classList.remove('cafe-felt-flash');
    void board.offsetWidth;
    board.classList.add('cafe-felt-flash');
    setTimeout(() => board.classList.remove('cafe-felt-flash'), 440);
  }

  function label(ar, en) {
    return typeof tr === 'function' ? tr(ar, en) : ar;
  }

  function classifyMove(event) {
    if (!event) return 'small';
    if (event.points >= 15) return 'large';
    const isDouble = event.tile && event.tile.a === event.tile.b;
    if (isDouble || event.points > 0 || event.type === 'SUBSTITUTE') return 'medium';
    return 'small';
  }

  function doubleCallout(val) {
    const arNames = ['بلاطة! 🔥', 'هابيك! 🔥', 'دبارة! 🔥', 'دوسة! 🔥', 'دورجي! 🔥', 'دبش! 🔥', 'دش! 🔥'];
    const enNames = ['Blank Double! 🔥', 'Double 1! 🔥', 'Double 2! 🔥', 'Double 3! 🔥', 'Double 4! 🔥', 'Double 5! 🔥', 'Double 6! 🔥'];
    return label(arNames[val] || 'دش! 🔥', enNames[val] || 'Double! 🔥');
  }

  function onTileLand(event, tileEl, roundKey = '') {
    if (!event || !event.tile) return false;
    const cueKey = `${roundKey}:${event.tile.id}:${event.type || 'PLAY'}`;
    if (seenTileCues.has(cueKey)) return false;
    seenTileCues.add(cueKey);
    if (seenTileCues.size > 48) {
      const oldest = seenTileCues.values().next().value;
      if (oldest !== undefined) seenTileCues.delete(oldest);
    }
    const tier = classifyMove(event);
    const isDouble = event.tile.a === event.tile.b;
    tileImpact(tileEl, tier);
    if (event.points > 0) {
      floatCallout(tileEl, `+${event.points} ⭐`, event.points >= 15 ? 'epic' : 'score');
    } else if (isDouble) {
      floatCallout(tileEl, doubleCallout(event.tile.a), 'double');
    } else if (event.type === 'SUBSTITUTE') {
      floatCallout(tileEl, label('بديل! 🔄', 'Sub! 🔄'), 'accent');
    }
    if (tier === 'large') {
      addTrauma(0.88);
      haptic('large');
      flashFelt();
    } else if (tier === 'medium') {
      addTrauma(0.62);
      haptic('medium');
      if (isDouble || event.points > 0) flashFelt();
    } else {
      addTrauma(0.38);
      haptic('small');
    }
    return tier;
  }

  let giftPhraseIdx = 0;

  function onGift(recipientEl) {
    const phrases = [
      ['البس يا معلم! 🎁😂', 'Take that! 🎁😂'],
      ['على حسابي! 🎁🔥', 'On the house! 🎁🔥'],
      ['خد ده وادعيلي! 🎁😉', "Here's a gift! 🎁😉"],
      ['هدية القهوة! ☕🎁', 'Cafe special! ☕🎁']
    ];
    const [ar, en] = phrases[giftPhraseIdx++ % phrases.length];
    floatCallout(recipientEl, label(ar, en), 'gift');
  }

  function onBlocked() {
    addTrauma(0.54);
    haptic('medium');
    floatCallout(null, label('قفلة! 🚫', 'Blocked! 🚫'), 'warn');
  }

  function onRoundOver(summary, roundKey = '') {
    if (!summary) return false;
    const key = `${roundKey}:${summary.finishType || 'END'}`;
    if (lastRoundCueKey === key) return false;
    lastRoundCueKey = key;
    const hasBalaa = Array.isArray(summary.balaaSeats) && summary.balaaSeats.length > 0;
    const highDrama = summary.finishType === 'X' || hasBalaa;
    addTrauma(highDrama ? 0.92 : 0.68);
    haptic(highDrama ? 'large' : 'medium');
    flashFelt();
    if (summary.finishType === 'X') {
      floatCallout(null, label('إكس -25! ⚡', 'X Finish -25! ⚡'), 'epic');
    } else if (hasBalaa) {
      floatCallout(null, label('بلع العشرة! 💥', 'Balaa! 💥'), 'warn');
    } else if (summary.finishType === 'BLOCK') {
      floatCallout(null, label('قفلة! 🔒', 'Locked! 🔒'), 'accent');
    } else if (summary.finishType === 'DOMINO') {
      floatCallout(null, label('دومينو! 🏆', 'Domino! 🏆'), 'score');
    }
    return true;
  }

  function resetRound() {
    seenTileCues.clear();
    lastRoundCueKey = null;
    resetShake();
  }

  return {
    addTrauma,
    resetShake,
    haptic,
    tileImpact,
    floatCallout,
    flashFelt,
    classifyMove,
    onTileLand,
    onGift,
    onBlocked,
    onRoundOver,
    resetRound,
    getTrauma: () => trauma,
    stepShakeForTest: stepShake
  };
})();
