      const setupTitles = {
        online: 'Online',
        offline: 'Offline',
        join: 'Join',
        quick: 'انضمام سريع',
        private: 'غرفة أصحاب',
        invite: 'دعوة للغرفة',
        solo: 'العب ضد الكمبيوتر',
        account: 'حسابك',
        appearance: 'شكل القعدة',
        settings: 'إعدادات اللعب',
        friendWait: 'متابعة طلبك'
      };
      const setupTitlesEn = {
        online: 'Online',
        offline: 'Offline Play',
        join: 'Join Room',
        quick: 'Quick Match',
        private: 'Friends Room',
        invite: 'Room Invite',
        solo: 'Solo vs AI',
        account: 'Your Account',
        appearance: 'Table Appearance',
        settings: 'Game Settings',
        friendWait: 'Join Request'
      };
      const appearanceKey = 'x-domino-appearance';
      const presenceOfflineKey = 'x-domino-presence-offline';
      const appearanceChoices = {
        tableColor: { cafe: 'أخضر', navy: 'كحلي', khan: 'عنابي', vip: 'VIP' },
        tileColor: { ivory: 'عاجي', noir: 'أسود', emerald: 'زمردي', gold: 'ذهبي', crystal: 'ألماسي' }
      };
      const appearanceChoicesEn = {
        tableColor: { cafe: 'Green', navy: 'Navy', khan: 'Burgundy', vip: 'VIP' },
        tileColor: { ivory: 'Ivory', noir: 'Noir', emerald: 'Emerald', gold: 'Gold', crystal: 'Crystal' }
      };
      const challengeCatalogText = {
        play_1: {
          icon: '🎲',
          ar: { title: 'العب عشرة اليوم', desc: 'أكمل مباراة واحدة اليوم في أي وضع وأنت مسجّل الدخول.' },
          en: { title: 'Play 1 Match Today', desc: 'Complete 1 full match today while signed in.' }
        },
        win_1: {
          icon: '🏆',
          ar: { title: 'اكسب عشرة اليوم', desc: 'اكسب مباراة كاملة النهاردة في إكس أو العادي أو الأمريكاني.' },
          en: { title: 'Win 1 Match Today', desc: 'Win a full match in X, Classic, or All Fives today.' }
        },
        play_3: {
          icon: '🔥',
          ar: { title: 'العب ٣ عشرات النهاردة', desc: 'أكمل ٣ مباريات اليوم في أي وضع لربح مكافأة أكبر.' },
          en: { title: 'Play 3 Matches Today', desc: 'Complete 3 full matches today in any mode.' }
        },
        points_15: {
          icon: '⭐',
          ar: { title: 'اجمع ١٥ نقطة مستوى', desc: 'احصد ١٥ نقطة مستوى من المباريات الأونلاين المصنّفة النهاردة.' },
          en: { title: 'Earn 15+ Level Points', desc: 'Earn 15 level points in ranked online matches today.' }
        },
        online_1: {
          icon: '🌐',
          ar: { title: 'ماتش أونلاين مصنّف', desc: 'أكمل مباراة مصنّفة النهاردة في إكس أو العادي أو الأمريكاني.' },
          en: { title: 'Complete 1 Ranked Match', desc: 'Finish a ranked match in X, Classic, or All Fives today.' }
        },
        mode_classic: {
          icon: '🎯',
          ar: { title: 'جولة دومينو عادي', desc: 'أكمل عشرة في الدومينو العادي (زوجي أو فردي) النهاردة.' },
          en: { title: 'Classic Domino Match', desc: 'Finish 1 Classic Dominoes match (Pairs or 1v1) today.' }
        },
        mode_x: {
          icon: '⚡',
          ar: { title: 'جولة إكس دومينو', desc: 'أكمل عشرة كاملة في إكس دومينو النهاردة.' },
          en: { title: 'X Domino Match', desc: 'Finish 1 full X Domino match today.' }
        },
        mode_fives: {
          icon: '5️⃣',
          ar: { title: 'جولة دومينو أمريكاني', desc: 'أكمل عشرة في الدومينو الأمريكاني (All Fives) النهاردة.' },
          en: { title: 'American Domino Match', desc: 'Finish 1 American Dominoes (All Fives) match today.' }
        },
        skill_x_finish: {
          icon: '⚡',
          ar: { title: 'قفلها إكس!', desc: 'تحدي مهارة: اقفل جولة بإكس (-٢٥ نقطة) في إكس دومينو.' },
          en: { title: 'Finish with X!', desc: 'Skill Quest: Win a round with an X finish (-25 pts) in X Domino.' }
        },
        skill_block_win: {
          icon: '🔒',
          ar: { title: 'ملك القفلة', desc: 'تحدي مهارة: اكسب جولة بالقفلة في الدومينو العادي.' },
          en: { title: 'Block Master', desc: 'Skill Quest: Win a blocked round in Classic Dominoes.' }
        },
        skill_clean_x: {
          icon: '🧼',
          ar: { title: 'عشرة نظيفة', desc: 'تحدي مهارة: أنهِ عشرة إكس بمجموع ٢٥ نقطة أو أقل (بدون ما تبلع).' },
          en: { title: 'Clean Sweep', desc: 'Skill Quest: Finish an X Domino match with 25 points or fewer.' }
        }
      };

      let suggestedRoom = null;
      let clubHistory = null;
      let clubHistoryUser = null;
      let activeClubSection = 'home';
      let leaderboardSeason = 'all';
      let clubLobbyState = { leaderboard: [], rooms: [], challenges: [], dailyChest: null, dailyStreak: null, dayKey: '', resetsAt: 0 };
      let clubLobbyBusy = false;
      let clubLobbyPollTimer = null;
      let clubCountdownTimer = null;

      function getSetupTitle(mode) {
        return (typeof isEn === 'function' && isEn() ? setupTitlesEn[mode] : setupTitles[mode]) || setupTitles[mode] || '';
      }

      function isPresenceOffline() {
        try { return localStorage.getItem(presenceOfflineKey) === '1'; } catch { return false; }
      }

      async function togglePresenceMode() {
        const nextOffline = !isPresenceOffline();
        try { localStorage.setItem(presenceOfflineKey, nextOffline ? '1' : '0'); } catch {}
        renderHeaderUser();
        renderPresenceControls();
        if (account && navigator.onLine) {
          try {
            await friendsRequest('presence', { offline: nextOffline });
            refreshClubLobby(false);
          } catch {}
        }
      }

      function renderPresenceControls() {
        const btn = document.getElementById('club-presence-toggle-btn');
        const label = document.getElementById('club-presence-toggle-label');
        const desc = document.getElementById('club-presence-desc');
        if (!btn || !label) return;
        const offline = isPresenceOffline();
        const online = !offline && navigator.onLine !== false;
        btn.setAttribute('aria-pressed', String(online));
        btn.dataset.online = String(online);
        label.textContent = online ? tr('أونلاين (متاح)', 'Online (Visible)') : tr('أوفلاين (مخفي)', 'Offline (Hidden)');
        if (desc) {
          desc.textContent = online
            ? tr('أصحابك يشوفوك متصل ويقدروا يدخلوا طاولتك أو يبعتولك دعوة.', 'Friends can see you online and join or invite you.')
            : tr('أنت مخفي حالياً عن قائمة المتصلين عند أصحابك.', 'You currently appear offline to friends.');
        }
      }

      function showHome(visible) {
        cafeActive(!visible);
        const home = document.getElementById('club-home');
        home.hidden = !visible;
        document.getElementById('app').inert = visible;
        if (!visible) document.getElementById('club-hub-dialog')?.close();
        if (visible) {
          window.dispatchEvent(new Event('x-domino-home'));
          updateLobbyTopBalances();
          refreshClubLobby(false);
        }
      }

      function selectClubSection(section = 'home') {
        const hubDialog = document.getElementById('club-hub-dialog');
        if (hubDialog && !hubDialog.dataset.backdropBound) {
          hubDialog.dataset.backdropBound = '1';
          hubDialog.addEventListener('click', event => {
            if (event.target === hubDialog) hubDialog.close();
          });
        }
        const valid = ['rooms', 'leaderboard', 'challenges', 'profile'];
        if (!valid.includes(section)) {
          activeClubSection = 'home';
          if (hubDialog?.open) hubDialog.close();
          return;
        }
        activeClubSection = section;
        for (const btn of document.querySelectorAll('[data-club-nav]')) {
          btn.setAttribute('aria-pressed', String(btn.dataset.clubNav === activeClubSection));
        }
        for (const panel of document.querySelectorAll('[data-club-panel]')) {
          panel.hidden = panel.dataset.clubPanel !== activeClubSection;
        }
        if (hubDialog && !hubDialog.open) hubDialog.showModal();
        if (activeClubSection === 'profile') {
          renderPresenceControls();
          renderProfileHubPanel();
          if (account) loadClubStats();
        } else {
          refreshClubLobby(false);
        }
      }

      function initClubHome() {
        initAppearance();
        const faces = [[6, 6], [3, 6], [2, 3]];
        document.getElementById('club-scene-tiles').innerHTML = faces.map(([a, b], index) =>
          `<div class="club-display-tile club-display-tile-${index}">${createTileHTML({ a, b }, { halfSize: 47 })}</div>`).join('');
        selectClubSection('home');
        showHome(true);
        clearInterval(clubLobbyPollTimer);
        clubLobbyPollTimer = setInterval(() => {
          const home = document.getElementById('club-home');
          if (home && !home.hidden && !document.hidden) refreshClubLobby(false);
        }, 15000);
      }

      function refreshAppearanceOwned() {
        const owned = new Set(cafeWalletState?.owned || []);
        const selected = { tableColor: cafeWalletState?.theme || 'cafe', tileColor: cafeWalletState?.skin || 'ivory' };
        for (const [key, choices] of Object.entries(appearanceChoices)) {
          const group = document.getElementById('appearance-' + key);
          if (!group) continue;
          const dict = isEn() ? appearanceChoicesEn[key] : choices;
          for (const btn of group.querySelectorAll('button[data-color]')) {
            const id = btn.dataset.color;
            const item = cafeItems[id];
            const unlocked = !item?.cost || owned.has(id);
            const sample = btn.querySelector('.appearance-sample');
            const labelText = (dict[id] || choices[id]) + (unlocked ? '' : ' 🔒');
            btn.replaceChildren();
            if (sample) btn.append(sample);
            btn.append(document.createTextNode(labelText));
            btn.setAttribute('aria-pressed', String(selected[key] === id));
            btn.dataset.locked = String(!unlocked);
          }
        }
      }

      function refreshAppearanceLabels() {
        refreshAppearanceOwned();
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
        delete document.documentElement.dataset.tableColor;
        delete document.documentElement.dataset.tileColor;
        const sampleColors = { cafe: 'green', navy: 'navy', khan: 'burgundy', vip: 'petrol' };
        for (const [key, choices] of Object.entries(appearanceChoices)) {
          const group = document.getElementById('appearance-' + key);
          const tile = key === 'tileColor';
          group.innerHTML = Object.entries(choices).map(([id, label]) => {
            const preview = tile
              ? `<span class="appearance-sample shop-tile-preview" data-cafe-skin="${id}" aria-hidden="true">${createTileHTML({ a: 4, b: 6 }, { orientation: 'horizontal', halfSize: 13 })}</span>`
              : `<span class="appearance-sample" data-table-color="${sampleColors[id] || 'green'}" aria-hidden="true"></span>`;
            return `<button type="button" class="appearance-option" data-color="${id}">${preview}${label}</button>`;
          }).join('');
          group.addEventListener('click', event => {
            const id = event.target.closest('button')?.dataset.color;
            if (!Object.hasOwn(choices, id)) return;
            const item = cafeItems[id];
            const unlocked = !item?.cost || (cafeWalletState?.owned || []).includes(id);
            if (!unlocked) {
              document.getElementById('setup-modal')?.classList.add('hidden');
              cafeShop(tile ? 'skin' : 'theme');
              return;
            }
            cafeWalletRequest(id).catch(() => {});
          });
        }
        refreshAppearanceOwned();
      }

      function updateLobbyTopBalances() {
        const coinsEl = document.getElementById('club-top-coins');
        const levelEl = document.getElementById('club-top-level');
        const pointsEl = document.getElementById('club-top-points');
        if (coinsEl) coinsEl.textContent = String(cafeWalletState?.coins ?? 0);
        if (levelEl) levelEl.textContent = `lvl ${account?.level || 1}`;
        if (pointsEl) {
          const pts = account?.levelPoints || 0;
          pointsEl.textContent = isEn() ? `${pts} pts` : `${pts} نقطة`;
        }
      }

      async function refreshClubLobby(manual = false) {
        if (clubLobbyBusy || !navigator.onLine || location.hostname === 'appassets.androidplatform.net') {
          renderClubLobbyHub();
          return;
        }
        clubLobbyBusy = true;
        const variant = selectedVariant || 'x';
        const season = leaderboardSeason;
        const params = new URLSearchParams({ variant, season });
        try {
          const response = await fetch('/api/lobby?' + params, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
          if (response.ok) {
            const data = await response.json();
            if (variant !== (selectedVariant || 'x') || season !== leaderboardSeason) return;
            clubLobbyState = {
              leaderboard: Array.isArray(data.leaderboard) ? data.leaderboard : [],
              rooms: Array.isArray(data.rooms) ? data.rooms : [],
              challenges: Array.isArray(data.challenges) ? data.challenges : [],
              dailyChest: data.dailyChest || null,
              dailyStreak: data.dailyStreak || null,
              dayKey: data.dayKey || '',
              resetsAt: Number(data.resetsAt) || 0
            };
          }
        } catch {
          if (manual) {
            const chStatus = document.getElementById('club-challenges-status');
            if (chStatus) chStatus.textContent = tr('تعذّر تحديث البيانات دلوقتي.', 'Could not refresh lobby data right now.');
          }
        } finally {
          clubLobbyBusy = false;
          renderClubLobbyHub();
          if (variant !== (selectedVariant || 'x') || season !== leaderboardSeason) void refreshClubLobby();
        }
      }

      function renderClubLobbyHub() {
        updateLobbyTopBalances();
        renderPresenceControls();
        const roomsCount = clubLobbyState.rooms.length;
        const claimableCount = clubLobbyState.challenges.filter(c => c.completed && !c.claimed).length
          + (clubLobbyState.dailyChest?.completed && !clubLobbyState.dailyChest?.claimed ? 1 : 0)
          + (account && clubLobbyState.dailyStreak && !clubLobbyState.dailyStreak.claimedToday ? 1 : 0);

        const topRooms = document.getElementById('club-top-rooms-count');
        if (topRooms) topRooms.textContent = String(roomsCount);

        const navRooms = document.getElementById('nav-rooms-badge');
        if (navRooms) {
          navRooms.textContent = String(roomsCount);
          navRooms.hidden = roomsCount === 0;
        }
        const navChallenges = document.getElementById('nav-challenges-badge');
        if (navChallenges) {
          navChallenges.textContent = String(claimableCount);
          navChallenges.hidden = claimableCount === 0;
        }

        renderDailyMiniPreview();
        renderOnlineRoomsList();
        renderGlobalLeaderboard();
        renderDailyChallengesList();
        renderProfileHubPanel();
        renderXTutorial();
      }

      function renderDailyMiniPreview() {
        const box = document.getElementById('club-daily-mini');
        if (!box) return;
        const items = clubLobbyState.challenges.length
          ? clubLobbyState.challenges.slice(0, 2)
          : [
              { id: 'play_1', progress: 0, target: 1, reward: 10, completed: false, claimed: false },
              { id: 'win_1', progress: 0, target: 1, reward: 20, completed: false, claimed: false }
            ];
        box.innerHTML = items.map(item => {
          const copy = challengeCatalogText[item.id]?.[siteLang] || challengeCatalogText.play_1.ar;
          const pct = Math.min(100, Math.round((item.progress / item.target) * 100));
          const stateBadge = item.claimed
            ? `<span class="club-mini-tag club-mini-claimed">✓</span>`
            : `<span class="club-mini-tag">+${item.reward} 🪙</span>`;
          return `<div class="club-daily-mini-item">
            <div class="club-daily-mini-row">
              <span>${escapeHTML(copy.title)}</span>
              ${stateBadge}
            </div>
            <div class="club-progress-track"><span style="width:${pct}%"></span></div>
          </div>`;
        }).join('');
      }

      function renderOnlineRoomsList() {
        const list = document.getElementById('club-rooms-list');
        if (!list) return;
        const rooms = clubLobbyState.rooms.filter(room =>
          (!selectedVariant || dominoVariant(room.variant) === selectedVariant) &&
          (selectedVariant !== 'classic' || !selectedClassicScoring || normalizeClassicScoring(room.classicScoring) === selectedClassicScoring)
        );
        if (!rooms.length) {
          list.innerHTML = `<div class="club-empty-box">
            <p>${tr('مفيش طاولات عامة مفتوحة حالياً — ابدأ أول طاولة عامة دلوقتي!', 'No open public tables right now — start the first public table!')}</p>
            <div class="flex flex-wrap justify-center gap-2 mt-3">
              <button type="button" class="club-button club-primary" onclick="UI.closeClubDialog('club-hub-dialog'); UI.openSetupModal('quick')">${tr('انضمام سريع / فتح طاولة', 'Quick Match / Host Table')}</button>
              <button type="button" class="club-button club-outline" onclick="UI.closeClubDialog('club-hub-dialog'); UI.openSetupModal('private')">${tr('إنشاء غرفة خاصة بكود', 'Create Private Room')}</button>
            </div>
          </div>`;
          return;
        }
        list.innerHTML = rooms.map(room => {
          const isPlaying = room.status === 'PLAYING';
          const statusLabel = isPlaying ? tr('جارية الآن', 'In Progress') : tr('في الانتظار', 'Waiting in Lobby');
          const modeLabel = isEn()
            ? `Limit ${room.targetLimit} • ${room.turnSeconds}s`
            : `الحد ${room.targetLimit} • ${room.turnSeconds} ث`;
          const chatLabel = room.chatMode === 'quick' ? tr('شات سريع', 'Quick Chat') : tr('شات مفتوح', 'Open Chat');
          const actionBtn = room.canJoin
            ? `<button type="button" class="primary-action" onclick="UI.joinPublicLobbyRoom('${room.roomCode}')">${tr('انضم للطاولة', 'Join Table')}</button>`
            : `<span class="club-room-full">${tr('مكتملة', 'Full')}</span>`;
          return `<article class="club-room-card">
            <div class="club-room-card-top">
              <span class="club-room-status" data-status="${room.status}">${statusLabel}</span>
              <bdi class="club-room-code" dir="ltr">#${escapeHTML(room.roomCode)}</bdi>
            </div>
            <div class="club-room-meta">
              <span>${dominoVariantName(dominoVariant(room.variant), room.classicScoring)}</span>
              <strong>${escapeHTML(room.hostName)}</strong>
              <p>${modeLabel} · ${chatLabel}</p>
            </div>
            <div class="club-room-footer">
              <span class="club-room-seats">👥 ${room.players}/${room.maxPlayers}</span>
              ${actionBtn}
            </div>
          </article>`;
        }).join('');
      }

      function selectLeaderboardSeason(season) {
        if (season === leaderboardSeason || !['all', 'weekly', 'monthly'].includes(season)) return;
        leaderboardSeason = season;
        clubLobbyState.leaderboard = [];
        for (const button of document.querySelectorAll('[data-leaderboard-season]')) {
          button.setAttribute('aria-pressed', String(button.dataset.leaderboardSeason === season));
        }
        void refreshClubLobby();
        renderGlobalLeaderboard();
      }

      function renderGlobalLeaderboard() {
        const list = document.getElementById('club-leaderboard-list');
        if (!list) return;
        if (!clubLobbyState.leaderboard.length) {
          list.innerHTML = `<div class="club-empty-box"><p>${clubLobbyBusy ? tr('جاري تحميل الترتيب…', 'Loading rankings…') : tr('لا توجد نتائج مصنفة في الفترة دي.', 'No ranked results for this period.')}</p></div>`;
          return;
        }
        const statusLabels = isEn()
          ? { online: 'Online', playing: 'Playing', offline: 'Offline' }
          : { online: 'أونلاين', playing: 'بيلعب', offline: 'أوفلاين' };
        list.innerHTML = clubLobbyState.leaderboard.map(entry => {
          const char = CHARACTERS.find(c => c.id === entry.avatar) || CHARACTERS[0];
          const medal = entry.rank === 1 ? '🥇' : entry.rank === 2 ? '🥈' : entry.rank === 3 ? '🥉' : `#${entry.rank}`;
          return `<button type="button" data-player="${escapeHTML(entry.uid)}" onclick="UI.openRankedPlayer(this.dataset.player)" class="club-leader-row ${entry.mine ? 'club-leader-mine' : ''}" data-rank="${entry.rank}">
            <span class="club-leader-rank">${medal}</span>
            <span class="club-leader-user">
              ${renderAvatarSVG(char, 38)}
              <span class="min-w-0">
                <span class="flex items-center gap-1.5">
                  <strong class="truncate">${escapeHTML(entry.nickname)}</strong>
                  ${entry.mine ? `<span class="club-you-pill">${tr('أنت', 'You')}</span>` : ''}
                </span>
                <small>${leaderboardSeason === 'all' ? `<bdi dir="ltr">lvl ${entry.level}</bdi> · ` : ''}${entry.wins} ${tr('فوز', 'wins')}${entry.tier ? ` · <span class="club-tier-badge">${entry.tier.icon} ${escapeHTML(isEn() ? entry.tier.en : entry.tier.ar)}</span>` : ''}</small>
              </span>
            </span>
            <span class="club-leader-score">
              <span class="club-friend-status" data-presence="${entry.presence}"><span class="club-status-dot" aria-hidden="true"></span>${statusLabels[entry.presence] || statusLabels.offline}</span>
              <strong class="club-points-pill">${entry.levelPoints} ${tr('نقطة', 'pts')}</strong>
              ${Number.isFinite(entry.rating) ? `<small class="club-elo-pill" dir="ltr">${entry.rating} Elo</small>` : ''}
            </span>
          </button>`;
        }).join('');
      }

      function formatResetCountdown(resetsAt) {
        const target = resetsAt || (Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 1));
        const diff = Math.max(0, Math.floor((target - Date.now()) / 1000));
        const h = String(Math.floor(diff / 3600)).padStart(2, '0');
        const m = String(Math.floor((diff % 3600) / 60)).padStart(2, '0');
        const s = String(diff % 60).padStart(2, '0');
        return isEn() ? `Resets in ${h}:${m}:${s}` : `يتجدد بعد ${h}:${m}:${s}`;
      }

      function syncChallengesCountdown() {
        const dayEl = document.getElementById('club-challenges-day');
        if (!dayEl) return;
        dayEl.textContent = formatResetCountdown(clubLobbyState.resetsAt);
        clearInterval(clubCountdownTimer);
        if (document.getElementById('club-hub-dialog')?.open && activeClubSection === 'challenges') {
          clubCountdownTimer = setInterval(() => {
            if (!document.getElementById('club-hub-dialog')?.open) { clearInterval(clubCountdownTimer); return; }
            dayEl.textContent = formatResetCountdown(clubLobbyState.resetsAt);
          }, 1000);
        }
      }

      function renderDailyStreakCard() {
        const box = document.getElementById('club-challenges-streak');
        if (!box) return;
        const streak = clubLobbyState.dailyStreak || {
          streakDay: 0, nextDay: 1, nextReward: 5, claimedToday: false, rewards: [5, 10, 15, 20, 25, 35, 50]
        };
        const rewards = Array.isArray(streak.rewards) ? streak.rewards : [5, 10, 15, 20, 25, 35, 50];
        const daysHTML = rewards.map((amt, idx) => {
          const day = idx + 1;
          const done = streak.claimedToday ? day <= streak.streakDay : day < streak.nextDay;
          const current = !streak.claimedToday && day === streak.nextDay;
          return `<div class="club-streak-day ${done ? 'is-done' : ''} ${current ? 'is-next' : ''}">
            <small>${tr('يوم', 'D')}${day}</small>
            <strong>${done ? '✓' : '+' + amt}</strong>
          </div>`;
        }).join('');
        let actionHTML = '';
        if (!account) {
          actionHTML = `<button type="button" class="secondary-action" onclick="UI.closeClubDialog('club-hub-dialog'); UI.openClubAccount()">${tr('سجّل الدخول', 'Sign in')}</button>`;
        } else if (streak.claimedToday) {
          actionHTML = `<span class="club-claimed-pill">✓ ${tr(`يوم ${streak.streakDay}`, `Day ${streak.streakDay}`)}</span>`;
        } else {
          actionHTML = `<button type="button" class="primary-action" onclick="UI.claimDailyStreak(this)">${tr(`استلم يوم ${streak.nextDay}`, `Claim Day ${streak.nextDay}`)} (+${streak.nextReward} 🪙)</button>`;
        }
        box.innerHTML = `<article class="club-streak-card ${!streak.claimedToday && account ? 'is-ready' : ''}">
          <div class="club-challenge-head">
            <div class="club-challenge-title-wrap">
              <span class="club-challenge-icon" aria-hidden="true">🔥</span>
              <div>
                <h3>${tr('مكافأة الدخول المتتالي (٧ أيام)', '7-Day Login Streak')}</h3>
                <p>${tr('افتح اللعبة يومياً واجمع حتى ١٦٠ كوينز في الأسبوع.', 'Log in daily and collect up to 160 coins every week.')}</p>
              </div>
            </div>
            ${actionHTML}
          </div>
          <div class="club-streak-days">${daysHTML}</div>
        </article>`;
      }

      async function claimDailyStreak(button) {
        if (!account) { openClubAccount(); return; }
        const statusEl = document.getElementById('club-challenges-status');
        if (button) button.disabled = true;
        try {
          const res = await fetch('/api/lobby', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'claimStreak' })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || tr('تعذّر استلام المكافأة.', 'Could not claim streak.'));
          if (data.wallet) cafeApplyWallet(data.wallet);
          if (data.dailyStreak) clubLobbyState.dailyStreak = data.dailyStreak;
          renderClubLobbyHub();
          if (typeof cafeCelebrateWin === 'function') cafeCelebrateWin('victory_coins');
          if (statusEl) statusEl.textContent = tr(`تمت إضافة +${data.claimedCoins} كوينز مكافأة الدخول! 🔥`, `Added +${data.claimedCoins} daily streak coins! 🔥`);
        } catch (error) {
          if (statusEl) statusEl.textContent = error.message;
          if (button) button.disabled = false;
        }
      }

      let xTutorialIndex = 0;
      const xTutorialSteps = [
        {
          tiles: ['0|0'],
          ar: { title: '١. إكس (-٢٥ نقطة)', body: 'لو خلّصت كروتك أو سيبت البلاطة 0/0 لوحدها بعد نقلة سليمة، بتعمل «إكس» ويتخصم ٢٥ نقطة من رصيدك!' },
          en: { title: '1. X Finish (-25 pts)', body: 'Empty your hand or leave only the 0/0 tile after a legal move to trigger X and deduct 25 points!' }
        },
        {
          tiles: ['6|6', '6|3'],
          ar: { title: '٢. الإعطاء والبديل', body: 'بعد قفل أذرع الدش الـ ٤، لو اللاعب اللي بعدك اتعطّل لازم تدّيله كارت أو تلعب مكانه بديل.' },
          en: { title: '2. Give or Substitute', body: 'After the 4 arms are sealed, if the next player is blocked, you must Give a tile or play a Substitute.' }
        },
        {
          tiles: ['0|2', '0|3'],
          ar: { title: '٣. طير والبلاعة والملك', body: 'لو إيدك ٥ بونط أو أقل بعد نقلة عادية تقدر تقول «طير». وأعلى لاعب منفرد فوق الحد هو «البلاعة»، واللي على شماله «ملك العشرة»!' },
          en: { title: '3. Tayr, Balaa & King', body: 'With 5 pips or fewer remaining you can call Tayr. The sole highest player over the limit is the Balaa; the seat to their left is King!' }
        }
      ];

      function renderXTutorial() {
        const box = document.getElementById('x-quick-tutorial');
        if (!box) return;
        const step = xTutorialSteps[xTutorialIndex] || xTutorialSteps[0];
        const copy = step[siteLang] || step.ar;
        const tilesHTML = step.tiles.map(t => `<span class="x-tut-tile" dir="ltr">${t}</span>`).join('');
        box.innerHTML = `<div class="x-tutorial-card">
          <div class="x-tut-head">
            <strong>${tr('شرح سريع لإكس دومينو', 'Quick X Domino Guide')}</strong>
            <span dir="ltr">${xTutorialIndex + 1} / ${xTutorialSteps.length}</span>
          </div>
          <div class="x-tut-tiles">${tilesHTML}</div>
          <h3>${escapeHTML(copy.title)}</h3>
          <p>${escapeHTML(copy.body)}</p>
          <div class="x-tut-actions">
            <button type="button" class="secondary-action" onclick="UI.setTutorialStep(-1)" ${xTutorialIndex === 0 ? 'disabled' : ''}>${tr('السابق', 'Prev')}</button>
            <button type="button" class="primary-action" onclick="UI.setTutorialStep(1)" ${xTutorialIndex === xTutorialSteps.length - 1 ? 'disabled' : ''}>${tr('التالي', 'Next')}</button>
          </div>
        </div>`;
      }

      function setTutorialStep(delta) {
        xTutorialIndex = Math.max(0, Math.min(xTutorialSteps.length - 1, xTutorialIndex + delta));
        renderXTutorial();
      }

      async function shareMatchSummary() {
        if (!engine || !engine.roundSummary) return;
        const modeLabel = dominoVariantName(dominoVariant(engine.variant), engine.classicScoring);
        const rounds = engine.roundSummary.roundNumber || engine.roundNumber || 1;
        const seat = typeof cafeIdentitySeat === 'function' ? cafeIdentitySeat() : 0;
        const myScore = engine.scores?.[seat] ?? 0;
        const board = engine.playerNames.map((n, i) => `${n}: ${engine.scores?.[i] ?? 0}`).join(' | ');
        const text = isEn()
          ? `X DOMINO · ${modeLabel} (${rounds} rounds)\nMy score: ${myScore}\n${board}\nPlay at https://play.x-domino.com/`
          : `إكس دومينو · ${modeLabel} (${rounds} جولات)\nرصيدي: ${myScore}\n${board}\nالعب معايا: https://play.x-domino.com/`;
        try {
          if (navigator.share) {
            await navigator.share({ title: 'X DOMINO', text });
          } else {
            await navigator.clipboard.writeText(text);
          }
          const note = document.getElementById('round-ready-status');
          if (note) note.textContent = tr('تم نسخ ملخص العشرة للمشاركة! 📤', 'Match summary copied to share! 📤');
        } catch {}
      }

      function renderDailyChallengesList() {
        renderDailyStreakCard();
        const list = document.getElementById('club-challenges-list');
        const chestBox = document.getElementById('club-challenges-chest');
        syncChallengesCountdown();
        if (!list) return;
        const items = clubLobbyState.challenges.length
          ? clubLobbyState.challenges
          : [
              { id: 'play_1', kind: 'daily', progress: 0, target: 1, reward: 10, completed: false, claimed: false },
              { id: 'points_15', kind: 'daily', progress: 0, target: 15, reward: 25, completed: false, claimed: false },
              { id: 'win_1', kind: 'daily', progress: 0, target: 1, reward: 20, completed: false, claimed: false },
              { id: 'mode_classic', kind: 'daily', progress: 0, target: 1, reward: 20, completed: false, claimed: false },
              { id: 'skill_x_finish', kind: 'skill', progress: 0, target: 1, reward: 35, completed: false, claimed: false }
            ];
        const chest = clubLobbyState.dailyChest || { id: 'daily_chest', progress: 0, target: 4, reward: 40, completed: false, claimed: false };
        const claimableItems = items.filter(c => c.completed && !c.claimed);
        const totalClaimableCoins = claimableItems.reduce((sum, c) => sum + c.reward, 0) + (chest.completed && !chest.claimed ? chest.reward : 0);

        if (chestBox) {
          const chestPct = Math.min(100, Math.round((chest.progress / chest.target) * 100));
          let chestAction = '';
          if (!account) {
            chestAction = `<span class="club-reward-pill">+${chest.reward} 🪙</span>`;
          } else if (chest.claimed) {
            chestAction = `<span class="club-claimed-pill">✓ ${tr('تم فتح الصندوق', 'Chest Claimed')}</span>`;
          } else if (chest.completed) {
            chestAction = `<button type="button" class="primary-action" onclick="UI.claimDailyChallenge('daily_chest', this)">${tr('افتح الصندوق 🎁', 'Open Chest 🎁')} (+${chest.reward} 🪙)</button>`;
          } else {
            chestAction = `<span class="club-reward-pill">+${chest.reward} 🪙</span>`;
          }
          const claimAllHTML = account && totalClaimableCoins > 0 && (claimableItems.length + (chest.completed && !chest.claimed ? 1 : 0)) >= 2
            ? `<button type="button" class="club-claim-all-btn" onclick="UI.claimAllDailyChallenges(this)">${tr('استلام الكل دفعة واحدة', 'Claim All Rewards')} (+${totalClaimableCoins} 🪙)</button>`
            : '';
          chestBox.innerHTML = `
            ${claimAllHTML}
            <article class="club-chest-card ${chest.completed && !chest.claimed ? 'is-ready' : ''}">
              <div class="club-challenge-head">
                <div class="club-challenge-title-wrap">
                  <span class="club-challenge-icon" aria-hidden="true">🎁</span>
                  <div>
                    <h3>${tr('صندوق القهوة اليومي', 'Daily Cafe Chest')}</h3>
                    <p>${tr(`أكمل ${chest.target} تحديات اليوم لفتح الصندوق الإضافي.`, `Complete ${chest.target} daily quests to unlock the bonus chest.`)}</p>
                  </div>
                </div>
                ${chestAction}
              </div>
              <div class="club-challenge-progress">
                <div class="club-progress-track"><span style="width:${chestPct}%"></span></div>
                <small dir="ltr">${chest.progress} / ${chest.target}</small>
              </div>
            </article>
          `;
        }

        list.innerHTML = items.map(item => {
          const meta = challengeCatalogText[item.id] || challengeCatalogText.play_1;
          const copy = meta[siteLang] || meta.ar;
          const pct = Math.min(100, Math.round((item.progress / item.target) * 100));
          const isSkill = item.kind === 'skill';
          let actionHTML = '';
          if (!account) {
            actionHTML = `<button type="button" class="secondary-action" onclick="UI.closeClubDialog('club-hub-dialog'); UI.openClubAccount()">${tr('سجّل الدخول', 'Sign in')}</button>`;
          } else if (item.claimed) {
            actionHTML = `<span class="club-claimed-pill">✓ ${tr('تم الاستلام', 'Claimed')}</span>`;
          } else if (item.completed) {
            actionHTML = `<button type="button" class="primary-action" onclick="UI.claimDailyChallenge('${item.id}', this)">${tr('استلم', 'Claim')} (+${item.reward} 🪙)</button>`;
          } else {
            actionHTML = `<span class="club-reward-pill">+${item.reward} 🪙</span>`;
          }
          return `<article class="club-challenge-card ${item.completed ? 'is-complete' : ''} ${isSkill ? 'is-skill' : ''}">
            <div class="club-challenge-head">
              <div class="club-challenge-title-wrap">
                <span class="club-challenge-icon" aria-hidden="true">${meta.icon || '🎯'}</span>
                <div>
                  ${isSkill ? `<span class="club-skill-badge">${tr('⚡ تحدي المهارة', '⚡ Skill Quest')}</span>` : ''}
                  <h3>${escapeHTML(copy.title)}</h3>
                  <p>${escapeHTML(copy.desc)}</p>
                </div>
              </div>
              ${actionHTML}
            </div>
            <div class="club-challenge-progress">
              <div class="club-progress-track"><span style="width:${pct}%"></span></div>
              <small dir="ltr">${item.progress} / ${item.target}</small>
            </div>
          </article>`;
        }).join('');
      }

      async function claimDailyChallenge(challengeId, button) {
        if (!account) {
          openClubAccount();
          return;
        }
        const statusEl = document.getElementById('club-challenges-status');
        if (button) button.disabled = true;
        if (statusEl) statusEl.textContent = tr('جاري إضافة المكافأة لمحفظتك…', 'Crediting reward to your wallet…');
        try {
          const res = await fetch('/api/lobby', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'claimDaily', challengeId })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || tr('تعذّر استلام المكافأة.', 'Could not claim reward.'));
          if (data.wallet) cafeApplyWallet(data.wallet);
          if (Array.isArray(data.challenges)) clubLobbyState.challenges = data.challenges;
          if (data.dailyChest) clubLobbyState.dailyChest = data.dailyChest;
          if (data.resetsAt) clubLobbyState.resetsAt = data.resetsAt;
          renderClubLobbyHub();
          if (typeof cafeCelebrateWin === 'function') cafeCelebrateWin('victory_coins');
          if (statusEl) statusEl.textContent = tr('تمت إضافة العملات لرصيدك بنجاح! 🪙', 'Coins added to your wallet! 🪙');
        } catch (error) {
          if (statusEl) statusEl.textContent = error.message;
          if (button) button.disabled = false;
        }
      }

      async function claimAllDailyChallenges(button) {
        if (!account) {
          openClubAccount();
          return;
        }
        const statusEl = document.getElementById('club-challenges-status');
        if (button) button.disabled = true;
        if (statusEl) statusEl.textContent = tr('جاري استلام جميع المكافآت…', 'Claiming all ready rewards…');
        try {
          const res = await fetch('/api/lobby', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'claimAllDaily' })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || tr('تعذّر استلام المكافآت.', 'Could not claim rewards.'));
          if (data.wallet) cafeApplyWallet(data.wallet);
          if (Array.isArray(data.challenges)) clubLobbyState.challenges = data.challenges;
          if (data.dailyChest) clubLobbyState.dailyChest = data.dailyChest;
          if (data.resetsAt) clubLobbyState.resetsAt = data.resetsAt;
          renderClubLobbyHub();
          if (typeof cafeCelebrateWin === 'function') cafeCelebrateWin('victory_coins');
          if (statusEl) statusEl.textContent = data.claimedCoins
            ? tr(`تم استلام +${data.claimedCoins} كوين بنجاح! 🪙`, `Claimed +${data.claimedCoins} coins! 🪙`)
            : tr('تمت إضافة العملات لرصيدك بنجاح! 🪙', 'Coins added to your wallet! 🪙');
        } catch (error) {
          if (statusEl) statusEl.textContent = error.message;
          if (button) button.disabled = false;
        }
      }

      function renderProfileHubPanel() {
        const container = document.getElementById('club-hub-profile-card');
        if (!container) return;
        const avatarId = account?.avatar || config.selectedCharId || 'moallem';
        const char = CHARACTERS.find(c => c.id === avatarId) || CHARACTERS[0];
        if (!account) {
          const guestName = localStorage.getItem('cafe-guest-name') || charName(char);
          container.innerHTML = `<div class="club-profile-guest-box">
            <div class="flex items-center gap-3">
              ${renderAvatarSVG(char, 58, 'happy')}
              <div>
                <h3 class="text-lg font-black text-amber-200">${escapeHTML(guestName)}</h3>
                <p class="text-sm text-amber-100/80">${tr('أنت تلعب حالياً كضيف. سجّل دخولك لحفظ مستواك ونقاطك وعملات القهوة والأصدقاء في قاعدة البيانات.', 'Playing as guest. Sign in to save your level, points, coins, and friends in the database.')}</p>
              </div>
            </div>
            <div class="flex flex-wrap gap-2 mt-4">
              <button type="button" class="club-button club-primary" onclick="UI.closeClubDialog('club-hub-dialog'); UI.openClubAccount()">${tr('تسجيل الدخول / حساب جديد', 'Sign In / Create Account')}</button>
              <button type="button" class="club-button club-outline" onclick="UI.closeClubDialog('club-hub-dialog'); UI.cafeShop()">${tr('تخصيص الشخصية والطاولة', 'Customize Avatar & Table')}</button>
            </div>
          </div>`;
          return;
        }
        const streak = clubHistoryUser === account.username
          ? Math.max(0, ...(clubHistory?.totals || []).map(row => row.longestStreak || 0)) : 0;
        const matchesCount = account.matches || 0;
        const winsCount = account.wins || 0;
        const winRate = matchesCount ? Math.round((winsCount * 100) / matchesCount) : 0;

        container.innerHTML = `<div class="club-profile-overview">
          <div class="club-profile-identity">
            ${renderAvatarSVG(char, 62, 'happy')}
            <div class="min-w-0">
              <h3>${escapeHTML(account.nickname)}</h3>
              <p><bdi dir="ltr">@${escapeHTML(account.username)}</bdi> · <bdi dir="ltr">lvl ${account.level}</bdi></p>
            </div>
          </div>
          <div class="club-kpi-grid">
            <div class="club-kpi-card"><span>${tr('نقاط المستوى', 'Level Points')}</span><strong>${account.levelPoints || 0}</strong></div>
            <div class="club-kpi-card"><span>${tr('الانتصارات', 'Wins')}</span><strong>${winsCount} (${winRate}%)</strong></div>
            <div class="club-kpi-card"><span>${tr('المباريات الكاملة', 'Matches')}</span><strong>${matchesCount}</strong></div>
            <div class="club-kpi-card"><span>${tr('عملات القهوة', 'Cafe Coins')}</span><strong>🪙 ${cafeWalletState?.coins ?? 0}</strong></div>
            <div class="club-kpi-card"><span>${tr('أطول سلسلة فوز', 'Best Streak')}</span><strong>🔥 ${streak}</strong></div>
            <div class="club-kpi-card"><span>${tr('مرات البلاعة في إكس', 'X Domino Balaa Losses')}</span><strong>🚰 ${account.balaa || 0}</strong></div>
          </div>
          ${profileVariantStats(account)}
          <div class="flex flex-wrap gap-2 mt-3">
            <button type="button" class="secondary-action" onclick="UI.closeClubDialog('club-hub-dialog'); UI.openFriends()">${tr('قائمة الأصدقاء', 'Friends Drawer')}</button>
            <button type="button" class="secondary-action" onclick="UI.closeClubDialog('club-hub-dialog'); UI.cafeShop()">${tr('المتجر والمقتنيات', 'Shop & Items')}</button>
            <button type="button" class="secondary-action" onclick="UI.closeClubDialog('club-hub-dialog'); UI.logoutAccount()">${t('logoutBtn')}</button>
          </div>
        </div>`;
      }

      function profileVariantStats(profile) {
        if (!profile?.byVariant?.length) return '';
        const record = (wins, matches) => tr(`${wins} فوز من ${matches}`, `${wins} wins in ${matches} matches`);
        return `<ul class="grid gap-2 mt-2">${profile.byVariant.map(row => `
          <li class="rounded-xl border border-amber-800/60 px-3 py-2 text-sm">
            <strong>${dominoVariantName(row.variant)}</strong>
            <div>${tr('الإجمالي', 'Total')} · ${record(row.wins, row.matches)}</div>
            <div>${tr('أونلاين مصنّف', 'Ranked online')} · ${record(row.rankedWins, row.rankedMatches)}</div>
            <div>${tr('تدريب مسجّل', 'Saved practice')} · ${record(row.soloWins, row.soloMatches)}</div>
          </li>`).join('')}</ul>`;
      }

      function renderMyProfileStats() {
        document.getElementById('my-profile-match-stats').innerHTML = profileVariantStats(account);
      }

      async function joinPublicLobbyRoom(code) {
        if (!/^[A-HJ-NP-Z2-9]{8}$/.test(code || '') || onlineBusy) return;
        document.getElementById('club-hub-dialog')?.close();
        document.getElementById('input-join-code').value = code;
        await connectRoom(false);
      }

      async function quickJoinByCode(event) {
        event.preventDefault();
        const input = document.getElementById('club-quick-code');
        const code = (input?.value || '').trim().toUpperCase();
        document.getElementById('club-hub-dialog')?.close();
        if (!/^[A-HJ-NP-Z2-9]{8}$/.test(code)) {
          openSetupModal('private');
          if (code) document.getElementById('input-join-code').value = code;
          roomStatus(tr('اكتب كود غرفة صحيح مكوّن من ٨ حروف/أرقام.', 'Enter a valid 8-character room code.'));
          return;
        }
        document.getElementById('input-join-code').value = code;
        openSetupModal('private');
        await connectRoom(false);
      }

      let selectedVariant = null;
      let selectedClassicScoring = null;
      function selectDominoVariant(variant) {
        selectedVariant = variant;
        selectedClassicScoring = null;
        cafeId('club-game-choices').hidden = Boolean(variant);
        cafeId('club-classic-modes').hidden = variant !== 'classic';
        cafeId('club-variant-back').hidden = !variant;
        const label = cafeId('selected-domino-variant');
        label.hidden = !variant;
        label.textContent = variant ? dominoVariantName(variant) : '';
        clearPublicSuggestion();
        showOnlineHome(false);
        clubLobbyState.leaderboard = [];
        void refreshClubLobby();
      }

      function selectClassicMode(mode) {
        selectedVariant = 'classic';
        selectedClassicScoring = normalizeClassicScoring(mode);
        cafeId('club-game-choices').hidden = true;
        cafeId('club-classic-modes').hidden = true;
        cafeId('club-variant-back').hidden = false;
        const label = cafeId('selected-domino-variant');
        label.hidden = false;
        label.textContent = dominoVariantName('classic', selectedClassicScoring);
        clearPublicSuggestion();
        showOnlineHome(false);
        void refreshClubLobby();
      }

      function dominoVariantName(variant, classicScoring = null) {
        if (variant === 'classic') {
          if (classicScoring === 'pairs') return tr('الدومينو العادية · زوجي (4 لاعبين)', 'Classic Dominoes · Pairs (4P)');
          if (classicScoring === 'individual') return tr('الدومينو العادية · فردي (لاعبين)', 'Classic Dominoes · 1v1 (2P)');
          return tr('الدومينو العادية', 'Classic Dominoes');
        }
        if (variant === 'fives') return tr('الدومينو الأمريكاني', 'American Dominoes · All Fives');
        return tr('إكس دومينو', 'X Domino');
      }

      function showOnlineHome(online=true) {
        const ready = Boolean(selectedVariant && (selectedVariant !== 'classic' || selectedClassicScoring));
        cafeId('club-entry-actions').hidden = online || !ready;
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
          roomStatus(tr('غادر القعدة الحالية الأول.', 'Leave your current room first.'));
          return;
        }
        if (pendingJoin) {
          await cancelPendingRequest();
          if (pendingJoin || onlineState.active) return;
        }
        onlineBusy = true;
        clearPublicSuggestion();
        try {
          roomStatus(tr('بندوّر على طاولة مناسبة…', 'Searching for a matching table…'));
          const data = await roomRequest('', 'quickJoin', {
            variant: selectedVariant || 'x',
            ...(selectedVariant === 'classic' ? { classicScoring: normalizeClassicScoring(selectedClassicScoring) } : {}),
            targetLimit: configuredTargetLimit(selectedVariant), turnSeconds: configuredTurnSeconds(selectedVariant),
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
            ? (isEn()
                ? `Closest open table plays to ${data.targetLimit} with ${data.turnSeconds}s turn timer.`
                : `أقرب طاولة متاحة بتلعب على ${data.targetLimit}، ووقت الدور ${data.turnSeconds} ثانية.`)
            : tr('مفيش طاولة عامة متاحة دلوقتي.', 'No open public table right now.');
          document.getElementById('public-room-alternate').classList.toggle('hidden', !suggestedRoom);
          document.getElementById('public-room-suggestion').classList.remove('hidden');
          if (cafeId('setup-modal').classList.contains('hidden')) openSetupModal('quick');
        } catch (error) {
          roomStatus(error.status ? error.message : tr('تعذر البحث عن طاولة. جرّب تاني.', 'Could not search for a table. Try again.'));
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
        join.textContent = account ? tr('جرّب الانضمام تاني', 'Retry Joining') : tr('ادخل كضيف', 'Join as Guest');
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
          roomStatus(tr('رابط الغرفة غير صالح.', 'Invalid room link.'));
          return;
        }
        document.getElementById('input-join-code').value = code;
        roomStatus(tr('جاري فتح الغرفة…', 'Opening room…'));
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
          roomStatus(error.status ? error.message : tr('تعذّر فتح الغرفة. جرّب تاني.', 'Could not open room. Try again.'));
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
        address.searchParams.set('text', (isEn() ? 'Come play X Domino with me: ' : 'تعالى نلعب إكس دومينو ') + invite.href);
        window.open(address.href, '_blank', 'noopener,noreferrer');
      }

      async function loadClubStats() {
        const currentAccount = account;
        try {
          const response = await fetch('/api/account?history=1', { signal: AbortSignal.timeout(8000) });
          if (!response.ok) return;
          const { history } = await response.json();
          if (account !== currentAccount) return;
          clubHistory = history;
          clubHistoryUser = currentAccount?.username;
          renderProfileHubPanel();
        } catch {
          // Keep the profile's account summary available if history cannot be loaded.
        }
      }
