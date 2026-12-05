      const setupTitles = { online: 'Online', offline: 'Offline', join: 'Join', quick: 'انضمام سريع', private: 'غرفة أصحاب', invite: 'دعوة للغرفة', solo: 'العب ضد الكمبيوتر', account: 'حسابك', appearance: 'شكل القعدة', settings: 'إعدادات اللعب', friendWait: 'متابعة طلبك' };
      const appearanceKey = 'x-domino-appearance';
      const appearanceChoices = {
        tableColor: { green: 'أخضر', navy: 'كحلي', burgundy: 'عنابي', petrol: 'بترولي' },
        tileColor: { ivory: 'عاجي', ice: 'ثلجي', sand: 'رملي', graphite: 'فحمي' }
      };
      let suggestedRoom = null;
      let clubHistory = null;

      function showHome(visible) {
        cafeActive(!visible);
        const home = document.getElementById('club-home');
        home.hidden = !visible;
        document.getElementById('app').inert = visible;
      }

      function initClubHome() {
        initAppearance();
        const faces = [[6, 6], [3, 6], [2, 3]];
        document.getElementById('club-scene-tiles').innerHTML = faces.map(([a, b], index) =>
          `<div class="club-display-tile club-display-tile-${index}">${createTileHTML({ a, b }, { halfSize: 47 })}</div>`).join('');
        showHome(true);
      }

      function initAppearance() {
        let saved;
        try { saved = JSON.parse(localStorage.getItem(appearanceKey)); } catch {}
        const toggle = document.getElementById('appearance-clips');
        toggle.checked = saved?.clips !== false;
        const appearance = { clips: toggle.checked };
        function save() {
          try { localStorage.setItem(appearanceKey, JSON.stringify(appearance)); } catch {}
        }
        toggle.addEventListener('change', () => {
          appearance.clips = toggle.checked;
          if (!toggle.checked) stopMomentClip();
          save();
        });
        for (const [key, choices] of Object.entries(appearanceChoices)) {
          const group = document.getElementById('appearance-' + key);
          const tile = key === 'tileColor';
          const preview = tile ? createTileHTML({ a: 4, b: 6 }, { orientation: 'horizontal', halfSize: 15 }) : '';
          const attribute = tile ? 'data-tile-color' : 'data-table-color';
          group.innerHTML = Object.entries(choices).map(([color, label]) =>
            `<button type="button" class="appearance-option" data-color="${color}">
              <span class="appearance-sample" ${attribute}="${color}" aria-hidden="true">${preview}</span>${label}
            </button>`).join('');
          const buttons = group.querySelectorAll('button');
          function apply(color) {
            appearance[key] = color;
            document.documentElement.dataset[key] = color;
            for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.color === color));
          }
          apply(Object.hasOwn(choices, saved?.[key]) ? saved[key] : Object.keys(choices)[0]);
          group.addEventListener('click', event => {
            const color = event.target.closest('button')?.dataset.color;
            if (!Object.hasOwn(choices, color)) return;
            apply(color);
            save();
          });
        }
      }

      function showOnlineHome(online=true) {
        cafeId('club-entry-actions').hidden = online;
        cafeId('club-online-actions').hidden = !online;
        cafeId('club-online-back').hidden = !online;
      }

      async function openClubAccount() {
        await accountReady;
        if (account) {
          cafeId('setup-modal').classList.add('hidden');
          openMyProfile();
        } else {
          openSetupModal('account');
          openAccountForm('login');
        }
      }

      function clearPublicSuggestion() {
        suggestedRoom = null;
        document.getElementById('public-room-suggestion').classList.add('hidden');
      }

      async function findPublicRoom(filters = null) {
        await accountReady;
        if (onlineBusy || accountBusy) return;
        if (onlineState.active) {
          roomStatus('غادر القعدة الحالية الأول.');
          return;
        }
        if (pendingJoin) {
          await cancelPendingRequest();
          if (pendingJoin || onlineState.active) return;
        }
        onlineBusy = true;
        clearPublicSuggestion();
        try {
          roomStatus('بندوّر على طاولة مناسبة…');
          const data = await roomRequest('', 'quickJoin', {
            targetLimit: config.targetLimit, turnSeconds: config.turnSeconds,
            name: document.getElementById('input-player-name').value.trim(), charId: config.selectedCharId,
            ...filters
          });
          if (!data.quickJoin) {
            attachRoom(data);
            return;
          }
          roomStatus('');
          suggestedRoom = data.quickJoin === 'alternate'
            ? { targetLimit: data.targetLimit, turnSeconds: data.turnSeconds } : null;
          document.getElementById('public-room-message').textContent = suggestedRoom
            ? `أقرب طاولة متاحة بتلعب على ${data.targetLimit}، ووقت الدور ${data.turnSeconds} ثانية.`
            : 'مفيش طاولة عامة متاحة دلوقتي.';
          document.getElementById('public-room-alternate').classList.toggle('hidden', !suggestedRoom);
          document.getElementById('public-room-suggestion').classList.remove('hidden');
        } catch (error) {
          roomStatus(error.status ? error.message : 'تعذر البحث عن طاولة. جرّب تاني.');
        } finally {
          onlineBusy = false;
        }
      }

      function acceptPublicRoom() {
        if (suggestedRoom) return findPublicRoom(suggestedRoom);
      }

      function createPublicRoom() {
        return connectRoom(true, false, true);
      }

      function roomInviteCode() {
        const code = new URLSearchParams(location.search).get('room')?.trim().toUpperCase();
        return /^[A-HJ-NP-Z2-9]{8}$/.test(code || '') ? code : null;
      }

      async function restoreOnlineSeat(code) {
        let saved;
        try {
          saved = JSON.parse(localStorage.getItem(lastSeatStorage));
        } catch {
          localStorage.removeItem(lastSeatStorage);
        }
        if (/^[A-HJ-NP-Z2-9]{8}$/.test(saved?.roomId || '') && (!code || code === saved.roomId)) {
          await accountReady;
          try {
            const data = await roomRequest(saved.roomId, null, null, null, { resume: true });
            attachRoom(data);
            return;
          } catch (error) {
            if (error.status === 403 || error.status === 404) localStorage.removeItem(lastSeatStorage);
          }
        }
        if (code) openRoomInvite();
      }

      function roomInviteIsOpen(code = roomInviteCode()) {
        const modal = document.getElementById('setup-modal');
        return Boolean(code && roomInviteCode() === code && modal.dataset.mode === 'invite' && !modal.classList.contains('hidden'));
      }

      function showRoomInviteActions(show) {
        const join = document.getElementById('invite-join');
        join.classList.toggle('hidden', !show);
        join.textContent = account ? 'جرّب الانضمام تاني' : 'ادخل كضيف';
        document.getElementById('setup-account-panel').hidden = !show || Boolean(account);
        document.getElementById('guest-profile').hidden = !show || Boolean(account);
      }

      async function openRoomInvite() {
        const code = roomInviteCode();
        openSetupModal('invite');
        openAccountForm(null);
        showRoomInviteActions(false);
        document.getElementById('invite-room-number').classList.toggle('hidden', !code);
        document.getElementById('invite-room-code').textContent = code || '';
        if (!code) {
          roomStatus('رابط الغرفة غير صالح.');
          return;
        }
        document.getElementById('input-join-code').value = code;
        roomStatus('جاري فتح الغرفة…');
        await accountReady;
        if (!roomInviteIsOpen(code)) return;
        if (account) return joinInvitedRoom();

        try {
          const { joined, pending } = await roomRequest(code, null, null, null, { invite: true });
          if (!roomInviteIsOpen(code)) return;
          if (joined) return joinInvitedRoom();
          if (pending) beginJoinWait(code);
          else {
            roomStatus('');
            showRoomInviteActions(true);
          }
        } catch (error) {
          if (!roomInviteIsOpen(code)) return;
          roomStatus(error.status ? error.message : 'تعذّر فتح الغرفة. جرّب تاني.');
          if (!error.status || error.status >= 500) showRoomInviteActions(true);
        }
      }

      async function joinInvitedRoom() {
        const code = roomInviteCode();
        if (!roomInviteIsOpen(code) || accountBusy || onlineBusy || pendingJoin) return;
        showRoomInviteActions(false);
        await connectRoom(false);
        if (roomInviteIsOpen(code) && !pendingJoin && !onlineState.active) showRoomInviteActions(true);
      }

      function shareRoomWhatsApp() {
        if (!onlineState.roomCode || onlineState.watchKey) return;
        const invite = new URL('/', location.origin);
        invite.searchParams.set('room', onlineState.roomCode);
        const address = new URL('https://wa.me/');
        address.searchParams.set('text', 'تعالى نلعب إكس دومينو ' + invite.href);
        window.open(address.href, '_blank', 'noopener,noreferrer');
      }

      async function loadClubStats() {
        const panel = document.getElementById('club-profile-stats');
        clubHistory = null;
        panel.textContent = 'جاري تحميل الإحصائيات…';
        try {
          const response = await fetch('/api/account?history=1', { signal: AbortSignal.timeout(8000) });
          if (!response.ok) throw new Error();
          clubHistory = (await response.json()).history;
          showClubStats();
        } catch {
          panel.textContent = 'تعذر تحميل الإحصائيات.';
        }
      }

      function showClubStats() {
        if (!clubHistory) return;
        const total = clubHistory.totals.reduce((sum,row)=>({
          matches:sum.matches+row.matches, wins:sum.wins+row.wins, balaa:sum.balaa+(row.balaa||0)
        }),{matches:0,wins:0,balaa:0});
        const rate=count=>total.matches?Math.round(count*100/total.matches):0;
        cafeId('club-profile-stats').innerHTML=`<div class="club-stat-grid">
          <span aria-label="الفوز"><span class="score-crown" aria-hidden="true"></span><strong>${total.wins}</strong>${rate(total.wins)}٪</span>
          <span aria-label="البلاعة"><span class="score-drain" aria-hidden="true"></span><strong>${total.balaa}</strong>${rate(total.balaa)}٪</span>
        </div>`;
      }
