      let pendingJoin = null;
      let moveRound = null;
      let movesSeen = 0;
      let moveQueue = [];
      let moveRunning = false;
      let moveSequence = 0;
      let revealTimer;
      let movePointsTimer;
      let momentTimer;
      let momentSequence = 0;
      const momentClips = /* GAME_MOMENT_CLIPS */ {};
      const reactionCatalog = /* GAME_REACTIONS */ {};
      const memeArtwork = /* GAME_MEME_ARTWORK */ {};
      let trial = null;
      const mutedPlayers = new Set();
      let selectedProfile = null;
      let friendsBusy = false;
      let friendsView = 0;
      let friendsSnapshot = '';
      let friendBadgeRequest = 0;
      let clubFriendsData = null;
      let clubFriendTab = 'friends';

      function roomOptions() {
        return {
          admission: document.querySelector('input[name="room-admission"]:checked').value,
          chatMode: document.querySelector('input[name="room-chat-mode"]:checked').value,
          spectators: document.getElementById('setup-spectators').checked
        };
      }

      function attachRoom(data, watchKey) {
        cancelJoinWait(false);
        clearTimeout(pollTimer);
        onlineState.pollAbort?.abort();
        clearTimeout(aiTimeout);
        stopTurnTimer();
        resetMoveDisplay();
        engine = null;
        selectedTileId = null;
        onlineState = { active: true, roomCode: data.roomCode, revision: 0, watchKey, pollFailures: 0 };
        setChatUnread(0);
        document.getElementById('chat-drawer').classList.add('hidden');
        const url = new URL(location.href);
        url.searchParams.set('room', data.roomCode);
        url.hash = watchKey ? 'watch=' + watchKey : lanBrowserToken ? 'lan='+lanBrowserToken : '';
        history.replaceState({}, '', url);
        document.getElementById('setup-modal').classList.add('hidden');
        showHome(false);
        document.getElementById('close-setup-btn').classList.remove('hidden');
        document.getElementById('badge-room').classList.toggle('hidden', Boolean(data.solo || watchKey));
        document.getElementById('badge-room-code').textContent = data.roomCode;
        document.getElementById('btn-chat-toggle').classList.toggle('hidden', Boolean(data.solo || watchKey));
        document.getElementById('result-modal').classList.add('hidden');
        document.getElementById('spectator-controls').classList.toggle('hidden', !watchKey);
        document.getElementById('player-hand-strip').classList.toggle('hidden', Boolean(watchKey));
        roomStatus('');
        applyRoom(data);
        if (data.status === 'PLAYING' && !watchKey) refreshFriendBadge();
        scheduleRoomPoll(onlineState);
      }

      function beginJoinWait(code, activity = null) {
        cancelJoinWait(false);
        const wait = { code, activity };
        const subject = activity?.kind === 'watch' ? 'المشاهدة' : 'الدخول';
        pendingJoin = wait;
        document.getElementById('cancel-join-wait').classList.remove('hidden');
        roomStatus(`اترسل طلب ${subject}. مستني موافقة المضيف…`);
        async function checkRequest() {
          if (pendingJoin !== wait) return;
          try {
            const data = activity
              ? await friendsRequest('followStatus', activity)
              : await roomRequest(code, null, null, null, { pending: true });
            if (pendingJoin !== wait) return;
            if (!data.pending) {
              if (data.denied || data.closed) {
                cancelJoinWait(false);
                roomStatus(data.denied ? `المضيف رفض طلب ${subject}.` : `طلب ${subject} انتهى أو الغرفة مبقتش متاحة.`);
              } else if (data.watchKey) {
                const watched = await roomRequest(data.roomCode, null, null, null, { watchKey: data.watchKey });
                if (pendingJoin === wait) attachRoom(watched, data.watchKey);
              } else {
                attachRoom(data);
              }
              return;
            }
          } catch (error) {
            if (pendingJoin !== wait) return;
            if ([401, 403, 404].includes(error.status)) {
              cancelJoinWait(false);
              roomStatus(error.message || 'الغرفة مبقتش متاحة.');
              return;
            }
            roomStatus(`الاتصال اتقطع مؤقتًا. جاري متابعة طلب ${subject}…`);
          }
          if (pendingJoin === wait) wait.timer = setTimeout(checkRequest, 1300);
        }
        wait.timer = setTimeout(checkRequest, 1000);
      }

      function cancelJoinWait(clearMessage = true) {
        const roomCode = pendingJoin?.code;
        clearTimeout(pendingJoin?.timer);
        pendingJoin = null;
        document.getElementById('cancel-join-wait').classList.add('hidden');
        if (roomCode && roomInviteIsOpen(roomCode)) showRoomInviteActions(true);
        if (clearMessage) roomStatus('');
      }

      async function cancelPendingRequest() {
        const wait = pendingJoin;
        if (!wait || onlineBusy) return;
        onlineBusy = true;
        try {
          const data = wait.activity ? await friendsRequest('cancelFollow', wait.activity) : await roomRequest(wait.code, 'cancelJoin');
          if (pendingJoin !== wait) return;
          if (data.roomCode) attachRoom(data);
          else {
            cancelJoinWait(false);
            roomStatus('اتلغى الطلب.');
          }
        } catch (error) {
          roomStatus(error.status ? error.message : 'تعذر إلغاء الطلب. جرّب تاني.');
        } finally {
          onlineBusy = false;
        }
      }

      async function openWatchInvite(code, key) {
        if (!/^[A-HJ-NP-Z2-9]{8}$/.test(code || '') || !/^[a-f0-9]{32}$/.test(key || '')) return;
        if (onlineBusy) return;
        onlineBusy = true;
        try {
          roomStatus('جاري فتح المشاهدة…');
          attachRoom(await roomRequest(code, null, null, null, { watchKey: key }), key);
        } catch (error) {
          roomStatus(error.status ? error.message : 'تعذر فتح المشاهدة.');
        } finally {
          onlineBusy = false;
        }
      }

      function toggleLobbyReady() {
        return onlineAction('lobbyReady', { ready: !onlineState.roomData?.seats[onlineState.mySeat]?.lobbyReady });
      }

      function chooseLobbySeat(seat) {
        if (!onlineState.active || onlineState.watchKey || onlineState.roomData?.status !== 'LOBBY') return;
        if (seat === onlineState.mySeat || !onlineState.roomData?.seats[seat]?.isBot) return;
        return onlineAction('lobbySeat', { seat });
      }

      function admitPlayer(requestId, accepted, kind) {
        const action = kind === 'watch' ? (accepted ? 'watchAdmit' : 'watchDeny') : (accepted ? 'admit' : 'deny');
        return onlineAction(action, { requestId });
      }

      function toggleSpectatorInvites() {
        return onlineAction('spectators', { enabled: !onlineState.roomData?.spectatorsEnabled });
      }

      async function copySpectatorInvite() {
        const data = onlineState.roomData;
        if (!data?.spectatorKey) return;
        const link = new URL('/', location.origin);
        link.searchParams.set('room', data.roomCode);
        link.hash = 'watch=' + data.spectatorKey;
        const inLobby = !document.getElementById('lobby-modal').classList.contains('hidden');
        const panel = document.getElementById(inLobby ? 'lobby-host-watch' : 'setup-host-watch');
        const field = panel.querySelector('[data-watch-url]');
        field.value = link.href;
        field.classList.remove('hidden');
        try {
          await navigator.clipboard.writeText(link.href);
          roomStatus(tr('اتنسخ رابط المشاهدة. الكروت بتظهر للمتفرج بعد نهاية الجولة.', 'Spectator link copied. Hands are revealed at the end of the round.'));
        } catch {
          field.focus();
          field.select();
          roomStatus(tr('رابط المشاهدة ظاهر وجاهز للنسخ.', 'The spectator link is ready to copy.'));
        }
      }

      function updateWatchControls() {
        const data = onlineState.roomData;
        const visible = Boolean(data && onlineState.isHost && !data.solo);
        for (const id of ['setup-host-watch', 'lobby-host-watch']) {
          const panel = document.getElementById(id);
          panel.classList.toggle('hidden', !visible);
          panel.querySelector('[data-watch-toggle]').textContent = data?.spectatorsEnabled ? tr('إقفال المشاهدة', 'Disable spectating') : tr('تفعيل المشاهدة', 'Enable spectating');
          panel.querySelector('[data-watch-copy]').classList.toggle('hidden', !data?.spectatorKey);
          const field = panel.querySelector('[data-watch-url]');
          if (!visible || !data?.spectatorKey || !field.value.endsWith('#watch=' + data.spectatorKey)) {
            field.value = '';
            field.classList.add('hidden');
          }
        }
      }

      function renderLobbyControls(data) {
        const active = data.seats.filter(seat => !seat.isBot && !seat.away);
        const watchers = data.spectatorsEnabled ? tr(' · المشاهدة مفعّلة والكروت بتظهر بعد نهاية الجولة.', ' · Spectating is on. Hands are revealed after each round.') : '';
        document.getElementById('lobby-privacy-note').textContent = data.spectator
          ? tr('أنت متفرج. هتشوف الطاولة أثناء اللعب والكروت بعد نهاية الجولة.', 'You’re spectating. Watch the table live and see the hands after each round.')
          : (data.admission === 'approval' ? tr('الدخول بموافقة المضيف', 'Host approval required') : tr('الدخول بالرابط أو الكود', 'Join by link or code')) + watchers;
        document.getElementById('lobby-ready-controls').classList.add('hidden');
        document.getElementById('lobby-start-btn').disabled = !active.length;
        renderHostJoinRequests(data, document.getElementById('lobby-join-requests'));
        document.getElementById('lobby-invite').classList.toggle('hidden', data.spectator);
        updateWatchControls();
      }

      function renderHostJoinRequests(data, list) {
        const requests = data.requests.map(entry => ({ ...entry, kind: entry.kind === 'watch' ? 'watch' : 'join' }));
        const snapshot = JSON.stringify([isEn(), requests]);
        if (list.dataset.requests === snapshot) return;
        list.dataset.requests = snapshot;
        list.classList.toggle('hidden', !requests.length);
        list.innerHTML = requests.map(entry => `
          <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-800/60 p-2">
            <span class="text-sm font-bold">${escapeHTML(entry.name)} ${entry.kind === 'watch' ? tr('عايز يتفرّج', 'wants to spectate') : tr('عايز ينضم', 'wants to join')}</span>
            <div class="flex gap-2">
              <button type="button" class="primary-action" onclick="UI.admitPlayer('${entry.id}', true, '${entry.kind}')">${tr('قبول', 'Accept')}</button>
              <button type="button" class="secondary-action" onclick="UI.admitPlayer('${entry.id}', false, '${entry.kind}')">${tr('رفض', 'Decline')}</button>
            </div>
          </div>
        `).join('');
      }

      async function claimSpectatorSeat(seat) {
        const session = onlineState;
        const target = session.roomData?.seats[seat];
        if (!session.watchKey || !target?.canClaim || onlineBusy) return;
        onlineBusy = true;
        session.claimingSeat = true;
        clearTimeout(pollTimer);
        session.pollAbort?.abort();
        try {
          const data = await roomRequest(session.roomCode, 'claimAwaySeat', {
            seat, expectedUid: target.uid,
            name: document.getElementById('input-player-name').value,
            charId: config.selectedCharId
          }, null, { watchKey: session.watchKey });
          if (onlineState === session) attachRoom(data);
        } catch (error) {
          if (onlineState !== session) return;
          // The server may have committed the seat before a connection failure.
          if (!error.status) {
            const recovered = await roomRequest(session.roomCode).catch(() => null);
            if (recovered && onlineState === session) {
              attachRoom(recovered);
              return;
            }
          }
          if (onlineState === session) roomStatus(error.status ? error.message : 'تعذّر استلام المقعد. جرّب تاني.');
        } finally {
          onlineBusy = false;
          delete session.claimingSeat;
          if (onlineState === session) scheduleRoomPoll(session);
        }
      }

      function renderSpectatorHands() {
        const tray = document.getElementById('spectator-hands');
        tray.classList.toggle('hidden', !onlineState.watchKey);
        if (!onlineState.watchKey || !engine) return;
        const roundOver = engine.turnState === 'ROUND_OVER';
        document.getElementById('spectator-hand-status').textContent = roundOver
          ? tr('وضع المشاهدة · كروت الجولة مكشوفة', 'Spectating · Hands revealed')
          : t('spectatorStatus');
        tray.innerHTML = engine.hands.map((hand, seat) => `
          <section class="spectator-hand" id="spectator-seat-${seat}" data-active="${engine.currentTurn === seat && !roundOver}">
            <p class="truncate text-xs font-bold text-amber-100">${playerDisplay(seat, engine.playerNames[seat])} · ${engine.scores[seat]} ${tr('ن', 'pts')}</p>
            ${roundOver
              ? `<div class="mt-1 flex flex-wrap gap-0.5" dir="ltr">${hand.map(tile =>
                createTileHTML(tile, { orientation: 'vertical', halfSize: 11 })
              ).join('')}</div>`
              : `<p class="text-xs text-amber-200/80">${tr('عدد الكروت', 'Tiles left')} ${engine.handCounts?.[seat] ?? hand.length}</p>`}
            ${onlineState.roomData?.seats[seat]?.canClaim
              ? `<button type="button" class="primary-action mt-1" onclick="UI.claimSpectatorSeat(${seat})">${tr('العب مكانه', 'Take this seat')}</button>`
              : ''}
          </section>
        `).join('');
      }

      function scoreMarker(seat) {
        if (!engine || engine.variant) return '';
        const scores = engine.scores;
        const high = Math.max(...scores);
        const leaders = scores.flatMap((score, index) => score === high ? [index] : []);
        if (leaders.length !== 1) return '';
        const balaa = leaders[0];
        const king = xKingSeat(balaa, scores.length);
        const label = seat === king ? tr('ملك العشرة', 'Match king')
          : seat === balaa ? tr('أعلى بونط: البلاعة', 'Highest score: Balaa') : '';
        return label ? `<span class="score-joke ${seat === king ? 'score-crown' : 'score-drain'}" role="img" aria-label="${label}" title="${label}"></span>` : '';
      }

      function playerDisplay(seat, name, interactive = true) {
        const label = `<span class="truncate">${escapeHTML(name)}</span>`;
        const marker = scoreMarker(seat);
        const member = onlineState.roomData?.seats[seat];
        const canOpen = interactive && member && !member.isBot && !onlineState.watchKey && seat !== onlineState.mySeat;
        return `<span class="score-name">${canOpen ? `<button type="button" class="player-name-button truncate" onclick="UI.openPlayer(${seat})">${label}</button>` : label}${marker}</span>`;
      }

      function closeClubDialog(id) {
        const dialog = document.getElementById(id);
        if (!dialog) return;
        dialog.close();
        if (id === 'friends-dialog') {
          document.getElementById('club-header-user')?.setAttribute('aria-expanded', 'false');
        }
      }

      async function friendsRequest(action, fields, countOnly = false) {
        const options = { signal: AbortSignal.timeout(8000) };
        if (action) {
          options.method = 'POST';
          options.headers = { 'Content-Type': 'application/json' };
          options.body = JSON.stringify({ action, ...fields });
        }
        const url = new URL('/api/friends', location.origin);
        if (countOnly) url.searchParams.set('count', '1');
        if (!action && typeof isPresenceOffline === 'function' && isPresenceOffline()) {
          url.searchParams.set('offline', '1');
        }
        if (onlineState.roomCode && !onlineState.watchKey) url.searchParams.set('room', onlineState.roomCode);
        const response = await fetch(url, options);
        const data = await response.json();
        if (!response.ok) {
          if (data.code === 'FRIEND_SEARCH_RATE_LIMIT') {
            throw Object.assign(new Error(rateLimitMessage(data.retryAfter)), {status:response.status});
          }
          const english = {
            'سجّل دخولك عشان تضيف أصحابك وتشوف ترتيبهم.': 'Sign in to add friends and see their ranking.',
            'مفيش حساب باليوزر نيم ده.': 'No account found with that username.',
            'ده حسابك.': 'That is your own account.',
            'عدد طلبات الصداقة وصل للحد الأقصى.': 'The friend request limit has been reached.',
            'قائمة الأصدقاء وصلت للحد الأقصى عند واحد منكم.': 'One of your friends lists is full.',
            'طلب الصداقة مش موجود.': 'That friend request no longer exists.',
            'صاحبك موجود في القعدة.': 'Your friend is already at the table.',
            'القعدة مفيهاش مكان فاضي.': 'The table is full.',
            'فيه دعوات كتير معلقة لصاحبك. جرّب بعد شوية.': 'Your friend has too many pending invites. Try again later.',
            'الدعوات متاحة لأصحابك.': 'You can only invite friends.',
            'ادخل القعدة الأول.': 'Join the table first.',
            'صاحبك مفيش له ماتش متاح دلوقتي.': 'Your friend has no match available right now.',
            'المشاهدة مقفولة في الغرفة دي.': 'Spectating is disabled for this room.',
            'المضيف رفض طلب المشاهدة.': 'The host declined your request to spectate.',
            'المضيف رفض طلب الدخول.': 'The host declined your request to join.',
            'مفيش كرسي بوت متاح دلوقتي.': 'No bot seat is available right now.'
          };
          throw Object.assign(new Error(tr(data.error, english[data.error] || 'Could not complete the request.')), { status: response.status });
        }
        return data;
      }

      function setNotificationCount(id, count) {
        const badge = document.getElementById(id);
        badge.textContent = count > 99 ? '99+' : count || '';
        badge.classList.toggle('hidden', !count);
      }

      function renderFriendBadge(count, onlineCount = 0) {
        friendBadgeRequest++;
        const description = count ? tr(`طلبات ودعوات جديدة (${count})`, `New requests & invites (${count})`) : '';
        document.getElementById('club-online-count').textContent = account
          ? (isEn() ? `${onlineCount} online` : `${onlineCount} متصل`) : '';
        for (const id of ['friends-count', 'menu-friend-count', 'club-friend-count', 'header-friend-count']) {
          setNotificationCount(id, count);
        }
        const alert = document.getElementById('friends-alert');
        if (alert.textContent !== description) alert.textContent = description;
      }

      async function refreshFriendBadge() {
        if (!account || document.hidden || friendsBusy) return;
        const requestId = ++friendBadgeRequest;
        const username = account.username;
        const dialog = document.getElementById('friends-dialog');
        const view = friendsView;
        const countOnly = !dialog.open;
        try {
          const data = await friendsRequest(null, null, countOnly);
          if (requestId !== friendBadgeRequest || account?.username !== username) return;
          if (countOnly) {
            renderFriendBadge(data.count, data.onlineCount);
            if (data.count > 0 && typeof CafeNotify !== 'undefined') CafeNotify.invite('count:' + data.count);
          } else if (dialog.open && view === friendsView) {
            renderFriends(data);
            const firstInvite = data.invites?.[0];
            if (firstInvite && typeof CafeNotify !== 'undefined') {
              CafeNotify.invite(firstInvite.roomCode + ':' + (firstInvite.nickname || ''), firstInvite.nickname, firstInvite.roomCode);
            }
          }
        } catch {
          // The friends panel reports errors on a manual open or action.
        }
      }

      function openPlayer(seat) {
        const member = onlineState.roomData?.seats[seat];
        if (!member || member.isBot || onlineState.watchKey || seat === onlineState.mySeat) return;
        selectedProfile = { ...member, roomCode: onlineState.roomCode };
        const character = CHARACTERS.find(item => item.id === member.charId) || CHARACTERS[0];
        const subtitle = !account ? tr('سجّل دخولك عشان تضيفه للأصدقاء.', 'Sign in to add this player as a friend.')
          : !member.registered ? tr('اللاعب ده داخل كضيف.', 'This player is a guest.') : '';
        document.getElementById('player-card-status').textContent = subtitle;
        document.getElementById('player-card').innerHTML = `
          <div class="flex items-center gap-3">${renderAvatarSVG(character, 48, 'happy')}<strong>${escapeHTML(member.name)}</strong></div>
          <div class="flex flex-wrap gap-2">
            ${account && member.registered ? `<button id="add-friend-btn" type="button" class="primary-action" onclick="UI.addSelectedFriend()">${tr('ابعت طلب صداقة', 'Send friend request')}</button>` : ''}
            ${onlineState.roomData.chatMode === 'open' ? '<button id="mute-player-btn" type="button" class="secondary-action" onclick="UI.togglePlayerMute()"></button>' : ''}
          </div>`;
        updateMuteButton();
        const dialog = document.getElementById('player-dialog');
        if (!dialog.open) dialog.showModal();
      }

      async function openRankedPlayer(uid) {
        const profile = { uid, variant: selectedVariant || 'x' };
        selectedProfile = profile;
        const dialog = document.getElementById('player-dialog');
        const card = document.getElementById('player-card');
        const status = document.getElementById('player-card-status');
        card.replaceChildren();
        status.textContent = tr('جاري تحميل إحصائيات اللاعب…', 'Loading player stats…');
        if (!dialog.open) dialog.showModal();
        try {
          const params = new URLSearchParams({ profile: uid, variant: profile.variant });
          const response = await fetch('/api/lobby?' + params, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
          if (!response.ok) throw new Error('Profile unavailable');
          const { player } = await response.json();
          if (selectedProfile !== profile || !dialog.open) return;
          const character = CHARACTERS.find(item => item.id === player.avatar) || CHARACTERS[0];
          const winRate = Math.round(100 * player.wins / player.matches);
          status.textContent = account || player.mine ? '' : tr('سجّل دخولك عشان تضيفه للأصدقاء.', 'Sign in to add this player as a friend.');
          card.innerHTML = `
            <div class="flex items-center gap-3">${renderAvatarSVG(character, 48)}<strong>${escapeHTML(player.nickname)}</strong></div>
            <p>${dominoVariantName(profile.variant)} · ${tr('كل الوقت', 'All time')}</p>
            <dl class="club-kpi-grid">
              <div class="club-kpi-card"><dt>${tr('مباريات مصنفة', 'Ranked matches')}</dt><dd>${player.matches}</dd></div>
              <div class="club-kpi-card"><dt>${tr('الفوز', 'Wins')}</dt><dd>${player.wins} · ${winRate}%</dd></div>
              <div class="club-kpi-card"><dt>${tr('نقاط المستوى', 'Level points')}</dt><dd>${player.levelPoints}</dd></div>
            </dl>
            ${account && !player.mine ? `<button id="add-friend-btn" type="button" class="primary-action" onclick="UI.addSelectedFriend()">${tr('ابعت طلب صداقة', 'Send friend request')}</button>` : ''}`;
        } catch {
          if (selectedProfile === profile && dialog.open) {
            status.textContent = tr('تعذّر تحميل إحصائيات اللاعب.', 'Could not load player stats.');
          }
        }
      }

      function updateMuteButton() {
        const button = document.getElementById('mute-player-btn');
        if (button) button.textContent = mutedPlayers.has(selectedProfile?.uid) ? tr('إلغاء كتم الدردشة', 'Unmute chat') : tr('كتم الدردشة', 'Mute chat');
      }

      function togglePlayerMute() {
        if (!selectedProfile) return;
        const uid = selectedProfile.uid;
        if (mutedPlayers.has(uid)) mutedPlayers.delete(uid);
        else mutedPlayers.add(uid);
        updateMuteButton();
        renderChatMessages(onlineState.roomData?.chat || []);
      }

      async function addSelectedFriend() {
        const profile = selectedProfile;
        if (!profile) return;
        const status = document.getElementById('player-card-status');
        const button = document.getElementById('add-friend-btn');
        if (!button || button.disabled) return;
        button.disabled = true;
        try {
          const data = profile.variant
            ? await friendsRequest('requestRanked', { uid: profile.uid, variant: profile.variant })
            : await friendsRequest('request', { uid: profile.uid, roomCode: profile.roomCode });
          renderFriendBadge(data.incoming.length + data.invites.length, data.onlineCount);
          if (selectedProfile === profile) status.textContent = friendRequestMessage(data.status);
        } catch (error) {
          if (selectedProfile === profile) status.textContent = error.message || tr('تعذر إرسال الطلب.', 'Could not send the friend request.');
          button.disabled = false;
        }
      }

      function friendRequestMessage(status) {
        if (status === 'friends') return tr('اللاعب ده موجود في قائمة أصحابك.', 'This player is already your friend.');
        if (status === 'incoming') return tr('عندك طلب منه. افتح «أصحابي والترتيب» عشان تقبله.', 'Open Requests to accept this player’s friend request.');
        return tr('طلب الصداقة اتبعت. مستني موافقة صاحبك.', 'Friend request sent.');
      }

      function friendActionButton(action, uid, label, primary = false) {
        return `<button type="button" class="${primary ? 'primary-action' : 'secondary-action'}" onclick="UI.actOnFriend('${action}', '${uid}', this)">${label}</button>`;
      }

      function renderFriendRequests(entries, incoming) {
        const section = incoming ? 'incoming-friends' : 'outgoing-friends';
        document.getElementById(section + '-section').classList.toggle('hidden', entries.length === 0);
        document.getElementById(section).innerHTML = entries.map(entry => {
          const avatar = CHARACTERS.find(character => character.id === entry.avatar) || CHARACTERS[0];
          const buttons = incoming
            ? friendActionButton('accept', entry.uid, tr('قبول', 'Accept'), true) + friendActionButton('decline', entry.uid, tr('رفض', 'Decline'))
            : friendActionButton('cancel', entry.uid, tr('إلغاء الطلب', 'Cancel request'));
          return `<div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-800/60 bg-stone-950/75 p-2">
            <div class="flex min-w-0 items-center gap-2">
              ${renderAvatarSVG(avatar, 32)}
              <div class="min-w-0"><p class="truncate font-bold">${escapeHTML(entry.nickname)}</p>
              ${entry.nickname === entry.username ? '' : `<p class="truncate text-xs text-amber-100/80"><bdi>${escapeHTML(entry.username)}</bdi></p>`}</div>
            </div>
            <div class="flex gap-2">${buttons}</div>
          </div>`;
        }).join('');
      }

      function renderFriends(data) {
        const { players, incoming, outgoing, invites, onlineCount } = data;
        clubFriendsData = data;
        renderFriendBadge(incoming.length + invites.length, onlineCount);
        setNotificationCount('friend-requests-count', incoming.length);
        setNotificationCount('friend-invites-count', invites.length);
        const snapshot = JSON.stringify([players, incoming, outgoing, invites, onlineState.roomCode, onlineState.watchKey, siteLang]);
        if (snapshot === friendsSnapshot) return;
        friendsSnapshot = snapshot;
        document.getElementById('friends-overview').classList.remove('hidden');
        renderFriendRequests(incoming, true);
        renderFriendRequests(outgoing, false);
        document.getElementById('club-invites-panel').innerHTML = invites.length
          ? invites.map(invite => `<article class="club-invite-row"><p>${tr(escapeHTML(invite.nickname) + ' دعاك للقعدة.', escapeHTML(invite.nickname) + ' invited you to play.')}</p>
            <button type="button" class="primary-action" onclick="UI.answerClubInvite('${invite.roomCode}', true, this)">${tr('انضم', 'Join')}</button>
            <button type="button" class="secondary-action" onclick="UI.answerClubInvite('${invite.roomCode}', false, this)">${tr('رفض', 'Decline')}</button></article>`).join('')
          : `<p>${tr('معندكش دعوات لعب جديدة.', 'No new game invitations.')}</p>`;
        showFriendTab(clubFriendTab);
        filterClubFriends();
      }

      function showFriendTab(tab) {
        clubFriendTab = tab;
        for (const name of ['friends', 'requests', 'invites']) {
          document.getElementById(`club-${name}-panel`).classList.toggle('hidden', name !== tab);
          document.querySelector(`[data-friend-tab="${name}"]`).setAttribute('aria-pressed', String(name === tab));
        }
        document.getElementById('friend-request-form').classList.toggle('hidden', !account || tab !== 'requests');
      }

      function filterClubFriends() {
        const term = document.getElementById('club-friends-search').value.trim().toLowerCase();
        const presenceRank = { playing: 0, online: 1, offline: 2 };
        const players = (clubFriendsData?.players || [])
          .filter(entry => !entry.mine && entry.nickname.toLowerCase().includes(term))
          .sort((a, b) => (presenceRank[a.presence] ?? 2) - (presenceRank[b.presence] ?? 2));
        const labels = isEn()
          ? { online: 'Online', playing: 'In Table', offline: 'Offline' }
          : { online: 'أونلاين', playing: 'في طاولة', offline: 'أوفلاين' };
        const list = document.getElementById('friends-list');
        const selected = list.querySelector('details[open]')?.dataset.friend;
        const currentRoomInvite = onlineState.active && !onlineState.watchKey && !onlineState.roomData?.solo;
        list.innerHTML = players.length ? players.map(entry => {
          const avatar = CHARACTERS.find(character => character.id === entry.avatar) || CHARACTERS[0];
          const room = entry.activity;
          const joinLabel = room?.approval ? tr('اطلب الانضمام', 'Request Join') : tr('انضم للطاولة', 'Join Table');
          const quickActionBtn = room?.canJoin && !onlineState.active
            ? `<button type="button" class="club-table-join-btn" onclick="event.preventDefault(); event.stopPropagation(); UI.followClubFriend('${entry.uid}', 'join', this)">${joinLabel}</button>`
            : room?.canWatch && !onlineState.active
              ? `<button type="button" class="club-table-join-btn club-table-watch-btn" onclick="event.preventDefault(); event.stopPropagation(); UI.followClubFriend('${entry.uid}', 'watch', this)">${tr('مشاهدة', 'Watch')}</button>`
              : '';
          return `<details class="club-friend-card rounded-xl border border-amber-800/60 bg-stone-950/75" name="club-friends" data-friend="${entry.uid}" data-presence="${entry.presence}" ${entry.uid === selected ? 'open' : ''}>
            <summary class="club-friend-summary">
            <div class="flex min-w-0 items-center gap-2">
              <span class="text-sm font-black text-amber-300">${entry.place ?? '—'}</span>${renderAvatarSVG(avatar, 32)}
              <div class="min-w-0"><p class="truncate font-bold">${escapeHTML(entry.nickname)}</p>
              <p class="text-xs text-amber-100/80"><bdi dir="ltr">lvl ${entry.level}</bdi> · ${entry.wins} ${tr('فوز', 'wins')}</p></div>
            </div>
            <div class="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
              ${quickActionBtn}
              <span class="club-friend-status" data-presence="${entry.presence}"><span class="club-status-dot" aria-hidden="true"></span>${labels[entry.presence] || labels.offline}</span>
            </div>
            </summary>
            <div class="club-friend-actions">
              ${room?.canJoin && !onlineState.active ? `<button type="button" class="primary-action" onclick="UI.followClubFriend('${entry.uid}', 'join', this)">${room.approval ? tr('اطلب الانضمام', 'Request Join') : tr('انضم للطاولة', 'Join Table')}</button>` : ''}
              ${room?.canWatch && !onlineState.active ? `<button type="button" class="secondary-action" onclick="UI.followClubFriend('${entry.uid}', 'watch', this)">${tr('اطلب المشاهدة', 'Watch Match')}</button>` : ''}
              ${room && !room.canJoin && !onlineState.active ? `<small>${tr('الطاولة مكتملة', 'Table Full')}</small>` : ''}
              ${room && !room.canWatch && !onlineState.active ? `<small>${tr('المشاهدة مقفولة', 'Spectating Off')}</small>` : ''}
              ${currentRoomInvite ? friendActionButton('invite', entry.uid, tr('ادعُ للقعدة', 'Invite to Table'), true) : ''}
              ${friendActionButton('remove', entry.uid, tr('إزالة', 'Remove'))}
            </div>
          </details>`;
        }).join('') : `<p>${term ? tr('مفيش أصحاب بالاسم ده.', 'No friends match your search.') : tr('معندكش أصحاب هنا لسه. افتح «الطلبات» عشان تضيف صاحب باليوزر نيم.', 'No friends added yet. Open "Requests" to add friends by username.')}</p>`;
      }

      async function followClubFriend(uid, kind, button) {
        if (onlineBusy || friendsBusy) return;
        const status = document.getElementById('friends-status');
        if (onlineState.active || engine) {
          status.textContent = tr('اخرج من القعدة الحالية الأول.', 'Leave the current table first.');
          return;
        }
        if (pendingJoin) {
          await cancelPendingRequest();
          if (pendingJoin || onlineState.active) return;
        }
        onlineBusy = true;
        friendsBusy = true;
        button.disabled = true;
        status.textContent = tr('جاري فتح الماتش…', 'Opening match…');
        try {
          const data = await friendsRequest('follow', { uid, kind });
          if (data.pending) {
            closeClubDialog('friends-dialog');
            openSetupModal('friendWait');
            beginJoinWait(null, { uid, kind, requestId: data.requestId });
          } else if (data.watchKey) {
            const watched = await roomRequest(data.roomCode, null, null, null, { watchKey: data.watchKey });
            closeClubDialog('friends-dialog');
            attachRoom(watched, data.watchKey);
          } else {
            closeClubDialog('friends-dialog');
            attachRoom(data);
          }
        } catch (error) {
          status.textContent = error.message || tr('تعذّر فتح الماتش. جرّب تاني.', 'Could not open the match. Try again.');
        } finally {
          onlineBusy = false;
          friendsBusy = false;
          button.disabled = false;
          refreshFriendBadge();
        }
      }

      async function answerClubInvite(code, join, button) {
        if (!join) {
          await updateFriendship('dismissInvite', { roomCode: code }, button);
          return;
        }
        if (onlineState.active) {
          document.getElementById('friends-status').textContent = tr('غادر القعدة الحالية الأول.', 'Leave the current table first.');
          return;
        }
        closeClubDialog('friends-dialog');
        document.getElementById('input-join-code').value = code;
        openSetupModal('private');
        await connectRoom(false);
        if (onlineState.roomCode === code || pendingJoin?.code === code) {
          await friendsRequest('dismissInvite', { roomCode: code }).catch(() => {});
          refreshFriendBadge();
        }
      }

      async function openFriends(initialTab = 'friends') {
        const dialog = document.getElementById('friends-dialog');
        if (!dialog.dataset.drawerBound) {
          dialog.dataset.drawerBound = '1';
          dialog.addEventListener('click', event => {
            const sheet = dialog.querySelector('.club-drawer-sheet');
            if (sheet && !sheet.contains(event.target)) closeClubDialog('friends-dialog');
          });
          dialog.addEventListener('close', () => {
            document.getElementById('club-header-user')?.setAttribute('aria-expanded', 'false');
          });
        }
        if (dialog.open) return;
        const view = ++friendsView;
        const status = document.getElementById('friends-status');
        const form = document.getElementById('friend-request-form');
        friendsSnapshot = '';
        clubFriendTab = initialTab;
        document.getElementById('club-friends-search').value = '';
        document.getElementById('friends-overview').classList.add('hidden');
        form.classList.add('hidden');
        form.reset();
        status.textContent = tr('جاري التحميل…', 'Loading…');
        dialog.showModal();
        document.getElementById('club-header-user')?.setAttribute('aria-expanded', 'true');
        await accountReady;
        if (!dialog.open || view !== friendsView) return;
        if (!account) {
          status.innerHTML = isEn()
            ? 'Sign in to view online friends and join their live tables. <button type="button" class="secondary-action ml-2" onclick="UI.closeClubDialog(\'friends-dialog\'); UI.openClubAccount();">Sign In</button>'
            : 'سجّل دخولك عشان تشوف أصحابك الأونلاين وتنضم لطاولاتهم. <button type="button" class="secondary-action mr-2" onclick="UI.closeClubDialog(\'friends-dialog\'); UI.openClubAccount();">تسجيل الدخول</button>';
          return;
        }
        try {
          const data = await friendsRequest();
          if (!dialog.open || view !== friendsView) return;
          renderFriends(data);
          status.textContent = '';
        } catch (error) {
          status.textContent = error.message || tr('تعذر تحميل أصحابك.', 'Could not load friends.');
        }
      }

      async function updateFriendship(action, details, button) {
        if (friendsBusy) return;
        friendsBusy = true;
        friendBadgeRequest++;
        const view = friendsView;
        const dialog = document.getElementById('friends-dialog');
        const status = document.getElementById('friends-status');
        const outcome = {
          accept: tr('تم قبول طلب الصداقة.', 'Friend request accepted.'),
          decline: tr('تم رفض الطلب.', 'Friend request declined.'),
          cancel: tr('اتلغى الطلب.', 'Friend request canceled.'),
          remove: tr('اتشال من قائمة أصحابك.', 'Removed from your friends list.'),
          invite: tr('دعوة اللعب اتبعتت.', 'Game invite sent.'),
          dismissInvite: tr('تم رفض الدعوة.', 'Game invite declined.')
        };
        button.disabled = true;
        try {
          const data = await friendsRequest(action, details);
          if (!dialog.open || view !== friendsView) {
            renderFriendBadge(data.incoming.length + data.invites.length, data.onlineCount);
            return;
          }
          renderFriends(data);
          status.textContent = action === 'request' ? friendRequestMessage(data.status) : outcome[action];
          if (action === 'request' && data.status === 'sent') document.getElementById('friend-request-form').reset();
        } catch (error) {
          if (dialog.open && view === friendsView) status.textContent = error.message || tr('تعذر تحديث قائمة الأصدقاء.', 'Could not refresh friends.');
        } finally {
          friendsBusy = false;
          button.disabled = false;
        }
      }

      function sendFriendByUsername(event) {
        event.preventDefault();
        const username = document.getElementById('friend-username').value.trim();
        updateFriendship('request', { username }, event.submitter || event.currentTarget.querySelector('button'));
      }

      function actOnFriend(action, uid, button) {
        updateFriendship(action, action === 'invite' ? { uid, roomCode: onlineState.roomCode } : { uid }, button);
      }

      function isBoardMove(event) {
        return event.type === 'PLAY' || event.type === 'SUBSTITUTE';
      }

      function latestBoardTile() {
        const events = engine?.publicEvents || [];
        for (let i = events.length - 1; i >= 0; i--) if (isBoardMove(events[i])) return events[i].tile.id;
        return null;
      }

      function resetMoveDisplay() {
        clearTimeout(revealTimer);
        clearTimeout(movePointsTimer);
        document.getElementById('move-points-callout').hidden = true;
        stopMomentClip();
        moveRound = null;
        movesSeen = 0;
        moveQueue = [];
        moveSequence++;
        moveRunning = false;
        document.getElementById('move-caption').classList.add('hidden');
        for (const flight of document.querySelectorAll('.move-flight')) flight.remove();
        for (const landed of document.querySelectorAll('.board-flight-hidden')) landed.classList.remove('board-flight-hidden');
        for (const player of document.querySelectorAll('.played-this-move')) player.classList.remove('played-this-move');
      }

      function stopMomentClip() {
        clearTimeout(momentTimer);
        momentSequence++;
        const panel = document.getElementById('moment-clip');
        if (panel.hidden) return;
        panel.hidden = true;
        document.getElementById('moment-enable-audio').hidden = true;
        const video = document.getElementById('moment-video');
        if (video.hasAttribute('src')) {
          video.onended = null;
          video.pause();
          video.removeAttribute('src');
          video.load();
        }
        document.getElementById('moment-meme').replaceChildren();
        const senderEl = document.getElementById('moment-sender');
        if (senderEl) {
          senderEl.textContent = '';
          senderEl.hidden = true;
        }
      }

      function enableMomentAudio() {
        const video = document.getElementById('moment-video');
        const effects = CafeAudio.get('effects');
        if (effects.muted || !effects.volume) return;
        video.volume = effects.volume;
        video.muted = false;
        const sequence = momentSequence;
        void video.play().then(() => {
          if (sequence === momentSequence) document.getElementById('moment-enable-audio').hidden = true;
        }).catch(() => {
          if (sequence === momentSequence) video.muted = true;
        });
      }

      function showMomentClip(kind, text, sender = '') {
        if (!momentClips[kind] || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches ||
            !document.getElementById('appearance-clips').checked) return;
        stopMomentClip();
        const sequence = momentSequence;
        const video = document.getElementById('moment-video');
        document.getElementById('moment-caption').textContent = reactionCaption('clip', kind, text);
        const senderEl = document.getElementById('moment-sender');
        if (senderEl) {
          senderEl.textContent = sender ? (isEn() ? `From: ${sender}` : `من: ${sender}`) : '';
          senderEl.hidden = !sender;
        }
        const panel = document.getElementById('moment-clip');
        panel.dataset.kind = 'clip';
        panel.hidden = false;
        const finish = () => { if (momentSequence === sequence) stopMomentClip(); };
        const effects = CafeAudio.get('effects');
        const withAudio = kind === 'laugh' && !effects.muted && effects.volume > 0;
        const soundButton = document.getElementById('moment-enable-audio');
        soundButton.textContent = tr('تشغيل الصوت', 'Play sound');
        video.volume = effects.volume;
        video.muted = !withAudio;
        video.playsInline = true;
        video.loop = false;
        video.src = momentClips[kind];
        video.onended = finish;
        momentTimer = setTimeout(finish, 15000);
        void (async () => {
          try {
            try {
              await video.play();
            } catch (error) {
              if (sequence !== momentSequence) return;
              if (!withAudio || error.name !== 'NotAllowedError') throw error;
              video.muted = true;
              await video.play();
              if (sequence === momentSequence) soundButton.hidden = false;
            }
            if (sequence !== momentSequence) return;
            clearTimeout(momentTimer);
            const duration = Number.isFinite(video.duration) ? video.duration : 10;
            momentTimer = setTimeout(finish, duration * 1000 + 1000);
          } catch {
            finish();
          }
        })();
      }

      function reactionChoice(kind, key) {
        if (!Object.hasOwn(reactionCatalog, kind) || !Object.hasOwn(reactionCatalog[kind], key)) return null;
        return reactionCatalog[kind][key];
      }

      function showReaction(kind, key, text, sender = '') {
        const item = reactionChoice(kind, key);
        if (!item || document.hidden) return;
        const localizedCaption = reactionCaption(kind, key, text);
        if (kind === 'clip') {
          showMomentClip(key, localizedCaption, sender);
          return;
        }
        stopMomentClip();
        const panel = document.getElementById('moment-clip');
        const face = document.createElement('img');
        face.className = 'reaction-face';
        face.alt = '';
        face.src = memeArtwork[item.face];
        face.dataset.motion = item.motion;
        document.getElementById('moment-meme').append(face);
        const senderEl = document.getElementById('moment-sender');
        if (senderEl) {
          senderEl.textContent = sender ? (isEn() ? `From: ${sender}` : `من: ${sender}`) : '';
          senderEl.hidden = !sender;
        }
        document.getElementById('moment-caption').textContent = localizedCaption;
        panel.dataset.kind = 'meme';
        panel.hidden = false;
        momentTimer = setTimeout(stopMomentClip, 3500);
      }

      function showNewRoomReaction(previous, messages) {
        const shown = new Set(previous?.map(message => message.reaction?.id));
        const next = messages.findLast(message => message.reaction &&
          !shown.has(message.reaction.id) && !mutedPlayers.has(message.senderUid));
        if (next) showReaction(next.reaction.kind, next.reaction.key, next.text, next.sender);
      }

      function showReactionTab(kind) {
        if (!Object.hasOwn(reactionCatalog, kind)) return;
        for (const button of document.querySelectorAll('[data-reaction-tab]')) {
          button.setAttribute('aria-pressed', String(button.dataset.reactionTab === kind));
        }
        const choices = document.getElementById('reaction-choices');
        choices.dataset.kind = kind;
        choices.innerHTML = Object.entries(reactionCatalog[kind]).map(([key, item]) => {
          const art = kind === 'meme'
            ? `<img class="reaction-face" src="${memeArtwork[item.face]}" alt="">`
            : `<span class="reaction-clip-icon" aria-hidden="true">${item.glyph}</span>`;
          return `<button type="button" class="reaction-choice" onclick="UI.chooseReaction('${kind}', '${key}')">${art}<span>${reactionCaption(kind, key, item.caption)}</span></button>`;
        }).join('');
        document.getElementById('reactions-status').textContent = '';
      }

      function openReactions() {
        const dialog = document.getElementById('reactions-dialog');
        if (!engine || onlineState.watchKey || dialog.open) return;
        showReactionTab('meme');
        dialog.showModal();
      }

      async function chooseReaction(kind, key) {
        const item = reactionChoice(kind, key);
        if (!item || !engine || onlineBusy || onlineState.watchKey) return;
        if (kind === 'clip' && !document.getElementById('appearance-clips').checked) {
          document.getElementById('reactions-status').textContent = 'المقاطع مقفولة من إعدادات شكل القعدة.';
          return;
        }
        closeClubDialog('reactions-dialog');
        if (onlineState.active && !onlineState.roomData?.solo) await onlineAction('reaction', { kind, key });
        else showReaction(kind, key, reactionCaption(kind, key, item.caption), account?.nickname || localStorage.getItem('cafe-guest-name') || tr('أنت', 'You'));
      }

      const giftFlightDuration = 150;
      const moveDuration = event => event.type === 'GIVE' ? giftFlightDuration : 80;

      function replayMoves(animate = true) {
        const round = onlineState.active ? onlineState.roomData?.roundKey : engine.roundNumber;
        if (moveRound !== round) {
          resetMoveDisplay();
          if (typeof CafeFeel !== 'undefined') CafeFeel.resetRound();
          moveRound = round;
        }
        const events = engine.publicEvents || [];
        const fresh = events.slice(movesSeen);
        if (animate && !document.hidden && fresh.some(e=>e.type==='BLOCKED')) {
          SoundFX.playSkip();
          if (typeof CafeFeel !== 'undefined') CafeFeel.onBlocked();
        }
        const added = fresh.filter(event => isBoardMove(event) || event.type === 'GIVE');
        movesSeen = events.length;
        if (!animate || !added.length || document.hidden) return moveRunning ? giftFlightDuration : 0;
        if (onlineState.active) {
          // All received moves are already on the board. Only animate the latest.
          moveQueue = [added.at(-1)];
        } else {
          moveQueue.push(...added.slice(-3));
          if (moveQueue.length > 4) moveQueue = moveQueue.slice(-4);
        }
        const wait = moveQueue.reduce((ms, event) => ms + moveDuration(event), moveRunning ? giftFlightDuration : 0);
        if (!moveRunning) playMoveQueue(moveSequence);
        return wait;
      }

      function seatElement(seat) {
        const mine = onlineState.active ? onlineState.mySeat : 0;
        if (seat === mine) {
          return document.getElementById(onlineState.watchKey ? 'spectator-seat-' + seat : 'local-seat-badge');
        }
        const rel = (seat - mine + engine.numPlayers) % engine.numPlayers;
        const position = engine.numPlayers === 2 ? 'top' : rel === 1 ? 'right' : rel === 2 && engine.numPlayers === 4 ? 'top' : 'left';
        return document.getElementById('seat-' + position);
      }

      function centerOf(element) {
        const rect = element && cafeRect(element);
        return rect && rect.width && rect.height ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null;
      }

      async function playMoveQueue(sequence) {
        moveRunning = true;
        try {
          while (moveQueue.length && sequence === moveSequence) {
            const event = moveQueue.shift();
            await showMove(event);
          }
        } finally {
          if (sequence === moveSequence) moveRunning = false;
        }
      }

      function skipMobileTurnHandoffAnimation(playedBy) {
        return onlineState.active && !onlineState.watchKey && playedBy !== onlineState.mySeat &&
          engine.currentTurn === onlineState.mySeat && engine.turnState !== 'ROUND_OVER' &&
          matchMedia('(any-pointer: coarse)').matches;
      }

      async function showMove(event) {
        if (event.points > 0) {
          const callout = document.getElementById('move-points-callout');
          const scorer = engine.playerNames[event.player];
          callout.textContent = tr(`${scorer} كسب +${event.points}`, `${scorer} scored +${event.points}`);
          callout.hidden = false;
          clearTimeout(movePointsTimer);
          movePointsTimer = setTimeout(() => { callout.hidden = true; }, 2200);
        }
        const gift = event.type === 'GIVE';
        const seat = gift ? event.from : event.player;
        const origin = seatElement(seat);
        const tile = gift ? null : document.querySelector('#board-tiles-layer [data-board-tile="' + CSS.escape(event.tile.id) + '"]');
        const caption = document.getElementById('move-caption');
        const name = engine.playerNames[seat];
        const sequence = moveSequence;
        caption.textContent = gift
          ? `${name} أعطى كارت لـ${engine.playerNames[event.to]} 🎁`
          : `${name} ${event.type === 'SUBSTITUTE' ? 'لعب بديل' : 'لعب'} ${event.tile.a}/${event.tile.b}`;
        caption.classList.remove('hidden');
        if (gift) showMomentClip('gift', `${engine.playerNames[event.to]} خد كارت!`);
        origin?.classList.add('played-this-move');
        const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

        const mySeat = onlineState.active ? onlineState.mySeat : 0;
        const ownPlacement = !gift && seat === mySeat && !onlineState.watchKey;
        const canFly = !ownPlacement && !reduced && (gift || !skipMobileTurnHandoffAnimation(seat)) &&
          typeof Element.prototype.animate === 'function';
        const start = canFly ? centerOf(origin) : null;
        const end = start ? centerOf(gift ? seatElement(event.to) : tile) : null;
        if (start && end) {
          const flight = document.createElement('div');
          flight.className = 'move-flight';
          if (gift) {
            flight.innerHTML = '<span class="gift-flight-back" aria-hidden="true">🎁</span>';
          } else {
            const copy = tile.firstElementChild.cloneNode(true);
            copy.classList.remove('tile-just-placed');
            const rect = cafeRect(tile);
            copy.style.width = rect.width + 'px';
            copy.style.height = rect.height + 'px';
            flight.append(copy);
            tile.firstElementChild.classList.remove('tile-just-placed');
            tile.classList.add('board-flight-hidden');
          }
          flight.style.left = end.x + 'px';
          flight.style.top = end.y + 'px';
          cafeId('app').append(flight);
          const dx = start.x - end.x;
          const dy = start.y - end.y;
          const animation = flight.animate([
            { transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px) scale(.82)`, opacity: .85 },
            { transform: `translate(-50%, -50%) translate(${dx * .35}px, ${dy * .35 - (gift ? 28 : 9)}px) scale(1.025)`, opacity: 1, offset: .67 },
            { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 }
          ], { duration: moveDuration(event), easing: 'cubic-bezier(.22,.65,.28,1)', fill: 'both' });
          await animation.finished.catch(() => {});
          flight.remove();
          tile?.classList.remove('board-flight-hidden');
        }
        if (sequence !== moveSequence) return;
        if (!document.hidden) {
          const isDouble = !gift && event.tile && event.tile.a === event.tile.b;
          CafeAudio.play(gift ? 'give' : isDouble ? 'double' : 'slap');
          if (!gift && event.points > 0) CafeAudio.play('score');
          if (typeof CafeFeel !== 'undefined') {
            if (gift) CafeFeel.onGift(seatElement(event.to));
            else CafeFeel.onTileLand(event, tile, String(moveRound ?? ''));
          }
        }
        origin?.classList.remove('played-this-move');
        setTimeout(() => {
          if (!moveRunning && sequence === moveSequence && caption.textContent.includes(name)) caption.classList.add('hidden');
        }, 1000);
      }

      function queueRoundResult(delay, preserveView = false, showScore = true) {
        clearTimeout(revealTimer);
        const reviewed = engine;
        revealTimer = setTimeout(() => {
          if (engine !== reviewed || engine.turnState !== 'ROUND_OVER') return;
          showResultModal(preserveView);
          if (showScore) {
            const deltas = engine.roundSummary.roundDeltas;
            const points = Math.max(...deltas);
            if (points >= 25) showMomentClip('score', `${engine.playerNames[deltas.indexOf(points)]} +${points} بونط!`);
          }
        }, delay);
      }

      function openRules() {
        document.getElementById('rules-dialog').showModal();
      }

      function openTraining() {
        document.getElementById('training-dialog').showModal();
        selectTrial('give');
      }

      function selectTrial(type) {
        const tile = (a, b) => ({ id: `trial-${a}-${b}`, a, b });
        const dash = tile(6, 6);
        const engine = new XDominoEngine({ numPlayers: 4, playerNames: ['أنت', 'سيد', 'زكي', 'سعيد'] });
        const hand = type === 'tayr' ? [dash, tile(0, 2), tile(1, 1)] : [
          dash, tile(2, 6), tile(3, 5), type === 'substitute' ? tile(0, 0) : tile(0, 4)
        ];
        engine.startRound([
          hand, [tile(1, 6), tile(5, 5), tile(0, 5)],
          [tile(3, 6), tile(3, 3)], [tile(4, 6), tile(4, 4)]
        ]);
        engine.playTile(0, dash.id, 'center');
        if (type !== 'tayr') {
          engine.playTile(1, 'trial-1-6', 'right');
          engine.playTile(2, 'trial-3-6', 'top');
          engine.playTile(3, 'trial-4-6', 'left');
          engine.playTile(0, 'trial-2-6', 'bottom');
        }
        trial = { type, engine, finished: false };
        document.getElementById('training-feedback').textContent = '';
        renderTrial();
      }

      function renderTrial() {
        const { type, engine, finished } = trial;
        const titles = {
          give: 'سيد اتعطّل بعد السد. اختار كارت من إيدك واديهوله بالإعطاء.',
          substitute: 'معاك البلاطة وكارت ينفع يتلعب على الطرف ٣. دوس على الكارت المناسب عشان تلعب البديل وتعمل إكس.',
          tayr: 'فضل في إيدك ٤ بونط بعد ما لعبت الدش. تقدر تعلن طير وتنهي الجولة على البونط الحالي.'
        };
        const pips = Object.values(engine.board.arms).map(arm => arm.openValue).join(' · ');
        document.getElementById('training-stage').innerHTML = `
          <p class="font-bold text-amber-100">${titles[type]}</p>
          <p class="mt-2 text-sm text-emerald-100">الأطراف المفتوحة: ${pips}</p>
          <div dir="ltr" class="mt-3 flex flex-wrap gap-2">${engine.hands[0].map(tile => `
            <button type="button" aria-label="كارت ${tile.a} على ${tile.b}"
              ${type === 'tayr' || finished ? 'disabled' : ''} onclick="UI.tryTrainingMove('${tile.id}')">
              ${createTileHTML(tile, { halfSize: 24 })}
            </button>`).join('')}</div>
          ${type === 'tayr' && !finished ? `<div class="mt-3 flex gap-2">
            <button type="button" class="primary-action" onclick="UI.tryTrainingMove('TAYR')">طير</button>
            <button type="button" class="secondary-action" onclick="UI.tryTrainingMove('CONTINUE')">استكمال</button>
          </div>` : ''}
          ${finished ? `<button type="button" class="secondary-action mt-3" onclick="UI.selectTrial('${type}')">جرّب تاني</button>` : ''}`;
      }

      function tryTrainingMove(choice) {
        if (!trial || trial.finished) return;
        const { engine, type } = trial;
        let result;
        if (type === 'give') result = engine.giveTile(0, choice);
        else if (type === 'substitute') result = engine.playTile(0, choice, 'top', true);
        else result = engine.resolveTayr(0, choice);
        const feedback = document.getElementById('training-feedback');
        if (!result.ok) {
          feedback.textContent = type === 'substitute' ? 'جرّب الكارت اللي فيه ٣. البلاطة ما تنفعش على الطرف ده.' : result.error;
          return;
        }
        trial.finished = true;
        feedback.textContent = type === 'give' ? 'تمام، الكارت راح لسيد. الدور يكمل لأول لاعب بعده عنده حركة صالحة.' :
          type === 'substitute' ? 'إكس! لعبت بديل وسِبت البلاطة وحدها، فاتخصم منك ٢٥ بونط.' :
          choice === 'TAYR' ? 'أعلنت طير. انتهت الجولة واتحسب البونط اللي في الإيد.' :
            'اخترت الاستكمال. الدور كمل للاعب اللي بعدك، وتقدر تعلن طير لو ظهر لك الاختيار تاني.';
        renderTrial();
      }
