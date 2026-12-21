const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const lifetime = 24 * 60 * 60 * 1000;
const lobbyLifetime = 15 * 60 * 1000;
const finishedLifetime = 10 * 60 * 1000;
const cleanupInterval = 30 * 1000;
const cleanupRuns = new WeakMap();
const roomCreationWindow = 60 * 1000;
const roomCreationPerPlayer = 5;
const roomCreationPerSource = 30;
const roomCreationWithoutSource = 120;
const crossZoneWorkerAddress = '2a06:98c0:3600::103';
const actionBudgets = {
  chat: {window:10000, limit:6, code:'CHAT_RATE_LIMIT', message:'استنى شوية قبل ما تبعت رسالة تانية.'},
  friendSearch: {window:60000, limit:10, code:'FRIEND_SEARCH_RATE_LIMIT', message:'وصلت لحد البحث عن الأصدقاء. جرّب بعد شوية.'},
  quickJoin: {window:60000, limit:8, code:'QUICK_JOIN_RATE_LIMIT', message:'وصلت لحد البحث عن طاولات. جرّب بعد شوية.'}
};

class RequestError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function check(condition, status, message, code) {
  if (!condition) throw new RequestError(status, message, code);
}

function json(value, status = 200, headers = {}) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

async function roomPlayer(request, db) {
  return roomIdentity(request, await authenticatedAccount(request, db));
}

async function roomIdentity(request, account) {
  if (account) return { uid: 'u_' + account.id, account };
  const key = request.headers.get('X-Player-Key');
  check(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(key || ''), 401, 'افتح اللعبة مرة تانية عشان تحدد مقعدك.');
  return { uid: await hashToken(key), account: null };
}

function player(body, { uid, account }) {
  if (account) return { uid, accountId: account.id, name: account.nickname, charId: account.avatar, isBot: false };
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 24) : '';
  return { uid, name: name || 'المعلم', charId: avatars.has(body.charId) ? body.charId : '', isBot: false };
}

function bot(index) {
  return { uid: null, name: ['المعلم', 'أبو حميد', 'الأسطى', 'عم سعيد'][index], charId: '', isBot: true };
}

function addMessage(room, sender, text, senderUid, reaction) {
  const message = { id: randomHex(8), sender, text, senderUid };
  if (reaction) message.reaction = reaction;
  room.chat = [...room.chat, message].slice(-40);
}

function restoreEngine(room) {
  return Object.assign(createDominoEngine(room), room.engine);
}

const heartbeatMs = 4000;
const disconnectMs = 15000;

function computerSeat(seat) {
  return seat.isBot || seat.away;
}

function tracksSeatHeartbeat(room) {
  return !room.solo && !room.engine?.matchOver && (room.status === 'PLAYING' || room.visibility === 'public');
}

function refreshHumanHeartbeats(room, now) {
  for (const seat of room.seats) {
    if (!computerSeat(seat)) seat.lastSeenAt = now;
  }
}

function syncClock(room, now, restart = false) {
  const inTurn = room.engine && room.engine.turnState !== 'ROUND_OVER';
  const seat = inTurn ? room.engine.currentTurn : null;
  const automated = seat !== null && computerSeat(room.seats[seat]);
  const previous = automated ? room.botDueAt : room.turnDueAt;
  const unchanged = room.clockSeat === seat && (seat === null || Boolean(previous));
  if (!restart && unchanged) return false;

  // A disconnect cannot postpone a turn that is already about to expire.
  const botDue = room.clockSeat === seat && room.turnDueAt
    ? Math.min(now + botDelayMs, room.turnDueAt)
    : now + botDelayMs;
  room.clockSeat = seat;
  room.clockId = (room.clockId || 0) + 1;
  room.turnDueAt = seat !== null && !automated ? now + matchTurnSeconds(room.turnSeconds) * 1000 : null;
  room.botDueAt = automated ? botDue : null;
  return true;
}

function updateEngine(room, engine, now, restartClock = false) {
  if (engine.turnState === 'ROUND_OVER' && room.engine?.turnState !== 'ROUND_OVER') {
    room.roundReadyAt = now + 10000;
    for (const [index, seat] of room.seats.entries()) {
      if (room.solo || !seat.away || seat.fullAwayRound !== engine.roundNumber) continue;
      seat.fullAwayRounds = (seat.fullAwayRounds || 0) + 1;
      if (seat.fullAwayRounds < 3) continue;
      (room.forfeitedSeats ??= {})[seat.uid] = index;
      room.seats[index] = { ...bot(index), vacated: true };
      engine.playerNames[index] = room.seats[index].name;
      room.readyUids = room.readyUids.filter(uid => uid !== seat.uid);
      if (room.hostUid === seat.uid) {
        room.hostUid = (room.seats.find(member => !computerSeat(member)) ||
          room.seats.find(member => !member.isBot))?.uid ?? room.hostUid;
      }
      addMessage(room, 'القهوجي ☕', `${seat.name} خسر العشرة بعد غياب ٣ جولات كاملة.`);
    }
  }
  if (engine.matchOver && !room.engine?.matchOver) {
    room.finishedAt = now;
    room.cafeRematch = !engine.variant;
    room.balaaUid = room.seats[engine.balaaSeat]?.uid ?? null;
  }
  if (!engine.matchOver) delete room.finishedAt;
  delete engine.historyLog;
  room.engine = engine;
  room.gameRevision++;
  syncClock(room, now, restartClock);
}

function startRound(room, engine, now) {
  engine.startRound();
  if (engine.roundNumber === 1) {
    delete room.forfeitedSeats;
  }
  for (const seat of room.seats) {
    if (seat.away) seat.fullAwayRound = engine.roundNumber;
  }
  room.roundKey = crypto.randomUUID();
  room.readyUids = [];
  delete room.roundReadyAt;
  room.lastEventNote = `بدأت الجولة ${engine.roundNumber}`;
  updateEngine(room, engine, now, true);
}

function upgradeThreeSeatRoom(room) {
  if (room.numPlayers !== 3) return false;
  room.numPlayers = 4;
  room.seats.push(bot(3));
  return true;
}

function startMatch(room, now) {
  upgradeThreeSeatRoom(room);
  refreshHumanHeartbeats(room, now);
  const engine = createDominoEngine({ ...room, playerNames: room.seats.map(member => member.name) });
  room.matchId = crypto.randomUUID();
  captureRankedPlayers(room);
  room.status = 'PLAYING';
  startRound(room, engine, now);
  room.lastEventNote = room.variant === 'classic'
    ? (room.classicScoring === 'individual' ? 'بدأت عشرة فردي 🎲' : 'بدأت عشرة زوجي 🎲')
    : 'بدأت المباراة! 🎲';
}

function captureRankedPlayers(room) {
  const humans = room.seats.filter(seat => !computerSeat(seat));
  room.rankedAccountIds = !room.solo && humans.length >= 2
    ? humans.flatMap(seat => seat.accountId ? [seat.accountId] : [])
    : [];
}

function seatSwapTargets(room, uid) {
  if (room.cafeRematch || room.solo || !room.engine?.matchOver || room.balaaUid !== uid || room.seatSwapTarget ||
      room.readyUids?.includes(uid) || !room.seats.some(seat => seat.uid === uid && !computerSeat(seat))) return [];
  return room.seats.filter(seat => seat.uid !== uid && !computerSeat(seat)).map(seat => seat.uid);
}

function cafeSwapSeats(room, from, to, now) {
  [room.seats[from],room.seats[to]] = [room.seats[to],room.seats[from]];
  room.swapEvent = { from, to, at: now, id: randomHex(8) };
}
function advanceIfReady(room, now) {
  if (room.engine?.turnState !== 'ROUND_OVER') return false;
  const humans = room.seats.filter(seat => !computerSeat(seat));
  const ready = humans.length && humans.every(seat => room.readyUids.includes(seat.uid));
  if (room.engine.matchOver && room.roundReadyAt > now) return false;
  if (!ready && (room.engine.matchOver || !room.roundReadyAt || now < room.roundReadyAt)) return false;

  const engine = restoreEngine(room);
  if (engine.matchOver) {
    if (room.cafeRematch) {
      const loser = room.seats[engine.balaaSeat];
      if (loser && !computerSeat(loser) && !room.swapDecision) {
        if (!room.swapEndsAt) {
          room.swapEndsAt = now + 10000;
          return true;
        }
        if (now < room.swapEndsAt) return false;
      }
      if (Number.isInteger(room.swapDecision?.target)) cafeSwapSeats(room, engine.balaaSeat, room.swapDecision.target, now);
      delete room.cafeRematch;
      delete room.swapEndsAt;
      delete room.swapDecision;
    } else if (room.seatSwapTarget) {
      const from = room.seats.findIndex(seat => !seat.isBot && seat.uid === room.balaaUid);
      const to = room.seats.findIndex(seat => !seat.isBot && seat.uid === room.seatSwapTarget);
      if (from >= 0 && to >= 0) [room.seats[from], room.seats[to]] = [room.seats[to], room.seats[from]];
    }
    delete room.balaaUid;
    delete room.seatSwapTarget;
    if (room.numPlayers === 3) {
      startMatch(room, now);
      return true;
    }
    engine.resetMatch();
    engine.playerNames = room.seats.map(seat => seat.name);
    room.matchId = crypto.randomUUID();
    refreshHumanHeartbeats(room, now);
    captureRankedPlayers(room);
  }
  startRound(room, engine, now);
  return true;
}

function updatePresence(room, uid, now) {
  let stateChanged = false;
  let heartbeatChanged = false;
  const trackPresence = tracksSeatHeartbeat(room);
  for (const [index, seat] of room.seats.entries()) {
    if (computerSeat(seat)) continue;
    if (trackPresence && seat.uid !== uid && seat.lastSeenAt != null && now - seat.lastSeenAt >= disconnectMs && room.status === 'PLAYING') {
      seat.away = true;
      if (index === room.engine?.currentTurn && room.engine.turnState !== 'ROUND_OVER') {
        syncClock(room, now, true);
        room.botDueAt = now;
      }
      stateChanged = true;
    } else if (trackPresence && (seat.lastSeenAt == null || (seat.uid === uid && now - seat.lastSeenAt >= heartbeatMs))) {
      seat.lastSeenAt = now;
      heartbeatChanged = true;
    }
  }
  if (room.engine && !room.roundKey) {
    room.roundKey = crypto.randomUUID();
    room.readyUids = [];
    stateChanged = true;
  }
  if (room.engine && syncClock(room, now)) stateChanged = true;
  return stateChanged ? 'state' : heartbeatChanged ? 'heartbeat' : false;
}

function resumeSeat(room, uid, now) {
  const index = room.seats.findIndex(seat => seat.uid === uid);
  const seat = room.seats[index];
  if (!seat?.away) return false;
  seat.away = false;
  delete seat.fullAwayRound;
  delete seat.fullAwayRounds;
  seat.lastSeenAt = now;
  addMessage(room, 'القهوجي ☕', `${seat.name} رجع لمكانه.`);
  if (room.engine?.currentTurn === index && room.engine.turnState !== 'ROUND_OVER') syncClock(room, now, true);
  return true;
}

function resumeAfterStoredGift(room, now) {
  if (room.engine?.turnState !== 'PREV_DECISION') return false;
  const lastAction = room.engine.publicEvents?.findLast(event =>
    event.type === 'PLAY' || event.type === 'SUBSTITUTE' || event.type === 'GIVE');
  if (lastAction?.type !== 'GIVE') return false;

  const engine = restoreEngine(room);
  engine.advanceToNextTurn(engine.nextSeat(lastAction.to), { skipBlocked: true });
  updateEngine(room, engine, now, true);
  return true;
}

function advanceExpiredTurn(room, now) {
  if (!room.engine || room.engine.turnState === 'ROUND_OVER') return false;
  const seat = room.engine.currentTurn;
  const member = room.seats[seat];
  const dueAt = room.botDueAt ?? room.turnDueAt;
  if (!dueAt || now < dueAt) return false;
  const engine = restoreEngine(room);
  const played = member.isBot
    ? playAutomaticAction(engine, seat, false)
    : playAutomaticTurn(engine, seat, true);
  if (!played) return false;
  if (!member.isBot) {
    member.away = true;
  }
  room.lastEventNote = member.isBot ? '' : `الكمبيوتر لعب بدل ${member.name}.`;
  updateEngine(room, engine, now, true);
  return true;
}


function canClaimAwaySeat(room, seat) {
  return Boolean(seat?.isBot && seat.vacated &&
    room.status === 'PLAYING' && room.engine && !room.engine.matchOver &&
    !room.solo && room.admission !== 'approval' && room.spectatorKey);
}

function claimAwaySeat(room, body, identity, now) {
  const index = body.seat;
  const previous = Number.isInteger(index) && room.seats[index];
  check(previous && previous.uid === body.expectedUid && canClaimAwaySeat(room, previous),
    409, 'المقعد مبقاش متاح للاستلام.');
  checkEligibleForMatch(room, identity.uid);
  const member = player(body, identity);
  room.seats[index] = { ...member, lastSeenAt: now, lobbyReady: true };
  room.readyUids = (room.readyUids ?? []).filter(uid => uid !== previous.uid);
  if (room.hostUid === previous.uid) {
    room.hostUid = room.seats.find(seat => seat.uid !== member.uid && !computerSeat(seat))?.uid ?? member.uid;
  }
  const engine = restoreEngine(room);
  engine.playerNames[index] = member.name;
  updateEngine(room, engine, now, engine.currentTurn === index);
  addMessage(room, 'القهوجي ☕', `${member.name} استلم مكان ${previous.name}.`);
}

function publicRoom(room, uid, revision, spectator = false, now = Date.now()) {
  const {
    engine, seats, matchId, botDueAt, turnDueAt, clockSeat, readyUids, turnTimer,
    admission, chatMode, joinRequests, watchRequests, spectatorKey, chat, rankedAccountIds,
    forfeitedSeats, balaaUid, seatSwapTarget, syncFrames, committedMoveId, finishedAt, expiryVersion, classicVote, creatorUid, ...data
  } = room;
  const mySeat = spectator ? 0 : seats.findIndex(seat => seat.uid === uid);
  const roundOver = engine?.turnState === 'ROUND_OVER';
  const view = engine ? {
    ...(engine.variant ? { variant: engine.variant, stockCount: engine.stockCount } : {}),
    ...(engine.classicScoring ? { classicScoring: engine.classicScoring } : {}),
    ...(engine.usesFourArms ? {allowExtraOpeningArm: Boolean(engine.allowExtraOpeningArm)} : {}),
    numPlayers: engine.numPlayers,
    targetLimit: engine.targetLimit,
    playerNames: engine.playerNames,
    scores: engine.scores,
    roundNumber: engine.roundNumber,
    matchOver: engine.matchOver,
    balaaSeat: engine.balaaSeat,
    inTieBreaker: engine.inTieBreaker,
    openingPriorityPlayer: engine.openingPriorityPlayer,
    actualOpenerPlayer: engine.actualOpenerPlayer,
    mustOpenWithDash: engine.mustOpenWithDash,
    board: engine.board,
    currentTurn: engine.currentTurn,
    turnState: engine.turnState,
    blockedPlayer: engine.blockedPlayer,
    prevDecisionPlayer: engine.prevDecisionPlayer,
    publicEvents: engine.publicEvents,
    lastMove: engine.lastMove?.type === 'GIVE'
      ? { type: 'GIVE', from: engine.lastMove.from, to: engine.lastMove.to, tile: null }
      : engine.lastMove,
    roundSummary: roundOver ? engine.roundSummary : null,
    handCounts: engine.hands.map(hand => hand.length),
    hands: engine.hands.map((hand, index) => {
      if (roundOver || (!spectator && index === mySeat)) return hand;
      return spectator ? [] : Array(hand.length).fill(null);
    })
  } : null;
  return {
    ...data,
    turnSeconds: matchTurnSeconds(room.turnSeconds),
    ...lobbyPolicy(room, uid, now),
    spectator,
    swapTargets: spectator ? [] : seatSwapTargets(room, uid),
    swapTarget: !spectator && balaaUid === uid ? seatSwapTarget ?? null : null,
    chat: spectator ? [] : chat,
    seats: seats.map(({ accountId, lastSeenAt, lastReactionAt, lastAutomaticRound, automaticRounds, fullAwayRound, fullAwayRounds, ...seat }) => ({
      ...seat,
      registered: Boolean(accountId),
      ready: Boolean(readyUids?.includes(seat.uid)),
      botControlled: computerSeat(seat) === true,
      canClaim: spectator ? canClaimAwaySeat(room, seat) : undefined
    })),
    revision,
    turnVersion: room.gameRevision,
    mySeat,
    rankedPlayer: !spectator && Boolean(matchId && rankedAccountIds?.includes(seats[mySeat]?.accountId)),
    serverNow: now,
    timerEndsAt: botDueAt ?? turnDueAt ?? null,
    timerKind: botDueAt != null ? 'bot' : turnDueAt != null ? 'player' : null,
    botInMs: botDueAt != null ? Math.max(0, botDueAt - now) : null,
    turnInMs: turnDueAt != null ? Math.max(0, turnDueAt - now) : null,
    receivedTileIds: spectator ? [] : engine?.receivedTiles?.[mySeat] ?? [],
    engineState: view
  };
}

async function reserveRoomCreation(request, env, uid, now) {
  const address = request.headers.get('CF-Connecting-IP')?.trim().toLowerCase();
  const pepper = env.DOMINO_PASSWORD_PEPPER;
  const useSource = address && address !== crossZoneWorkerAddress && typeof pepper === 'string' && pepper.length >= 32;
  const source = useSource
    ? 'ip:' + hex(await signWithPepper('room-creation:' + address, pepper))
    : 'ip:unavailable';
  const sourceLimit = useSource ? roomCreationPerSource : roomCreationWithoutSource;
  const windowEnd = now - now % roomCreationWindow + roomCreationWindow;
  // Reserve both counters in one write. A rejected request consumes neither.
  const result = await env.DB.prepare(`
    WITH limits(bucket, ceiling) AS (VALUES (?, ?), (?, ?)),
    available AS MATERIALIZED (
      SELECT limits.bucket FROM limits
      LEFT JOIN room_creation_limits AS usage ON usage.bucket = limits.bucket AND usage.window_end = ?
      WHERE COALESCE(usage.attempts, 0) < limits.ceiling
    )
    INSERT INTO room_creation_limits(bucket, window_end, attempts)
    SELECT bucket, ?, 1 FROM available
    WHERE (SELECT COUNT(*) FROM available) = 2
    ON CONFLICT(bucket, window_end) DO UPDATE SET attempts = attempts + 1
  `).bind('player:' + uid, roomCreationPerPlayer, source, sourceLimit, windowEnd, windowEnd).run();
  return result.meta.changes === 2 ? 0 : Math.max(1, Math.ceil((windowEnd - Date.now()) / 1000));
}

async function limitAction(db, action, key, now, sourceKey) {
  const {window, limit, code, message} = actionBudgets[action];
  const end = now - now % window + window;
  const buckets = [[`${action}:${key}`, limit]];
  if (sourceKey) buckets.push([`${action}:ip:${sourceKey}`, 60]);
  const values = buckets.map(() => '(?, ?)').join(', ');
  const result = await db.prepare(`
    WITH limits(bucket, ceiling) AS (VALUES ${values}),
    available AS MATERIALIZED (
      SELECT limits.bucket FROM limits
      LEFT JOIN action_rate_limits usage ON usage.bucket = limits.bucket AND usage.window_end = ?
      WHERE COALESCE(usage.attempts, 0) < limits.ceiling
    )
    INSERT INTO action_rate_limits(bucket, window_end, attempts)
    SELECT bucket, ?, 1 FROM available WHERE (SELECT COUNT(*) FROM available) = ?
    ON CONFLICT(bucket, window_end) DO UPDATE SET attempts = attempts + 1
  `).bind(...buckets.flat(), end, end, buckets.length).run();
  if (result.meta.changes === buckets.length) return null;
  const retryAfter = Math.max(1, Math.ceil((end - now) / 1000));
  return json({error:message, code, retryAfter}, 429, {'Retry-After':String(retryAfter)});
}

async function createRoom(request, env, body, identity) {
  const db = env.DB;
  const { uid, account } = identity;
  const solo = body.action === 'solo';
  check(!solo || account, 401, 'سجّل دخولك عشان تحفظ نتيجتك.');
  const now = Date.now();
  const retryAfter = await reserveRoomCreation(request, env, uid, now);
  if (retryAfter) {
    return json({
      error: `وصلت لحد إنشاء الغرف. جرّب تاني بعد ${retryAfter} ثانية.`,
      retryAfter
    }, 429, { 'Retry-After': String(retryAfter) });
  }
  const variant = dominoVariant(body.variant);
  const classicScoring = variant === 'classic' ? normalizeClassicScoring(body.classicScoring) : null;
  const numPlayers = classicScoring === 'individual' ? 2 : 4;
  const targetLimit = variant === 'fives' ? resolveFivesMatchLimit(body.targetLimit) : resolveMatchSetting(body.targetLimit, matchLimits, 101);
  const turnSeconds = resolveRoomTurnSeconds(body.turnSeconds, variant);
  const host = { ...player(body, identity), lastSeenAt: now, lobbyReady: true };
  for (let attempt = 0; attempt < 3; attempt++) {
    const roomCode = Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => alphabet[byte & 31]).join('');
    const room = {
      roomCode,
      hostUid: uid,
      creatorUid: uid,
      numPlayers,
      variant,
      ...(classicScoring ? { classicScoring } : {}),
      targetLimit,
      turnSeconds,
      ...(solo ? { botDifficulty: normalizeBotDifficulty(body.botDifficulty) } : {}),
      status: 'LOBBY',
      visibility: body.action === 'createPublic' ? 'public' : 'private',
      admission: body.action !== 'createPublic' && body.admission === 'approval' ? 'approval' : 'open',
      chatMode: body.chatMode === 'quick' ? 'quick' : 'open',
      spectatorKey: !solo && body.spectators === true ? randomHex(16) : null,
      solo,
      seats: Array.from({ length: numPlayers }, (_, index) => index ? bot(index) : host),
      engine: null,
      gameRevision: 0,
      expiryVersion: 1,
      chat: [],
      lastEventNote: ''
    };
    if (solo) startMatch(room, Date.now());
    addMessage(room, 'القهوجي ☕', `أهلاً بيك يا ${host.name}!`);
    const result = await db.prepare('INSERT OR IGNORE INTO rooms VALUES (?, ?, ?, ?)').bind(
      roomCode, 1, now + (solo ? lifetime : lobbyLifetime), JSON.stringify(room)
    ).run();
    if (result.meta.changes) return json(publicRoom(room, uid, 1), 201);
  }
  throw new RequestError(503, 'حصل خطأ أثناء إنشاء الغرفة. جرب تاني.');
}

async function quickJoinRoom(db, body, identity) {
  const variant = dominoVariant(body.variant);
  const classicScoring = variant === 'classic' ? normalizeClassicScoring(body.classicScoring) : null;
  const targetLimit = variant === 'fives' ? resolveFivesMatchLimit(body.targetLimit)
    : body.targetLimit === 'all' ? null : resolveMatchSetting(body.targetLimit, matchLimits, 101);
  const turnSeconds = body.turnSeconds === 'all' && variant !== 'fives' ? null : resolveRoomTurnSeconds(body.turnSeconds, variant);
  const now = Date.now();
  const rows = await db.prepare(`
    SELECT revision, expires_at, payload FROM rooms
    WHERE json_extract(payload, '$.visibility') = 'public' AND expires_at > ?
    ORDER BY expires_at DESC LIMIT 60
  `).bind(now).all();
  const options = rows.results.flatMap(row => {
    const room = JSON.parse(row.payload);
    if (effectiveRoomExpiry(room, row.expires_at) <= now || dominoVariant(room.variant) !== variant) return [];
    if (variant === 'classic' && normalizeClassicScoring(room.classicScoring) !== classicScoring) return [];
    if (Object.hasOwn(room.forfeitedSeats ?? {}, identity.uid)) return [];
    const mine = room.seats.some(seat => seat.uid === identity.uid);
    const live = room.seats.some(seat => !seat.isBot && !seat.away && now - seat.lastSeenAt < disconnectMs);
    if (!live || room.admission !== 'open' || room.solo ||
        (!mine && (room.engine?.matchOver || !room.seats.some(seat => seat.isBot)))) return [];
    const limitDistance = targetLimit === null || room.targetLimit === targetLimit ? 0 : 30;
    const turnDistance = turnSeconds === null ? 0 : Math.abs(room.turnSeconds - turnSeconds);
    return [{ row, room, mine, distance: limitDistance + turnDistance }];
  }).sort((a, b) => a.distance - b.distance || Number(b.mine) - Number(a.mine)
    || Number(a.room.status !== 'LOBBY') - Number(b.room.status !== 'LOBBY'));
  for (const option of options) {
    const { row, room, distance, mine } = option;
    if (distance !== 0) {
      return json({ quickJoin: 'alternate', targetLimit: room.targetLimit, turnSeconds: room.turnSeconds });
    }
    if (mine && !room.seats.find(seat => seat.uid === identity.uid).away) {
      return json(publicRoom(room, identity.uid, row.revision));
    }
    applyAction(room, { ...body, action: 'join' }, identity, now);
    if (await commitRoom(db, room, row, now)) return json(publicRoom(room, identity.uid, row.revision + 1));
  }
  return json({ quickJoin: 'empty' });
}

function checkEligibleForMatch(room, uid) {
  check(!Object.hasOwn(room.forfeitedSeats ?? {}, uid), 403, 'خسرت العشرة دي بعد غياب ٣ جولات.');
}

function checkRoomCanJoin(room) {
  check(!room.solo, 403, 'دي مباراة فردية.');
  const canUpgradeLobby = room.status === 'LOBBY' && room.numPlayers === 3;
  check(canUpgradeLobby || room.seats.some(member => member.isBot), 409, 'الغرفة اكتمل عددها.');
}

function applyAction(room, body, identity, now) {
  const { uid } = identity;
  let seat = room.seats.findIndex(member => member.uid === uid);
  if (body.action === 'join') {
    checkEligibleForMatch(room, uid);
    if (seat >= 0) {
      resumeSeat(room, uid, now);
      return;
    }
    checkRoomCanJoin(room);
    if (room.admission === 'approval') requestToJoin(room, identity, body, now);
    else placeGuest(room, player(body, identity), now);
    return;
  }

  if (body.action === 'cancelJoin' && seat < 0) {
    room.joinRequests = currentJoinRequests(room, now).filter(entry => entry.member.uid !== uid);
    return;
  }
  check(seat >= 0, 403, 'انضم للغرفة الأول.');
  if (!room.seats[seat].away && body.action !== 'leave') room.seats[seat].lastSeenAt = now;
  if (body.action === 'cancelJoin') return;
  if (body.action === 'resume') {
    resumeSeat(room,uid,now);
    if (!room.seats[seat].away) room.seats[seat].lastSeenAt = now;
    return;
  }
  if (body.action === 'leave') {
    const name = room.seats[seat].name;
    room.seats[seat] = bot(seat);
    room.readyUids = room.readyUids?.filter(value => value !== uid);
    if (room.hostUid === uid) room.hostUid = room.seats.find(member => !member.isBot)?.uid ?? null;
    addMessage(room, 'القهوجي ☕', `${name} خرج من القعدة.`);
    if (room.engine && room.hostUid) {
      const engine = restoreEngine(room);
      engine.playerNames[seat] = `${name} (بوت)`;
      updateEngine(room, engine, now);
    }
    return;
  }

  if (body.action === 'next' && room.engine?.turnState === 'ROUND_OVER') resumeSeat(room,uid,now);
  check(!room.seats[seat].away, 409, 'المس كروتك عشان ترجع لمكانك.');
  if (body.action === 'lobbyReady') {
    check(room.status === 'LOBBY', 409, 'العشرة بدأت.');
    room.seats[seat].lobbyReady = body.ready === true;
    return;
  }
  if (body.action === 'lobbySeat') {
    check(room.status === 'LOBBY' && !room.solo, 409, 'اختيار الكرسي مش متاح دلوقتي.');
    const target = body.seat;
    check(Number.isInteger(target) && target >= 0 && target < room.seats.length, 400, 'المقعد غير متاح.');
    if (target === seat) return;
    check(room.seats[target]?.isBot, 409, 'المقعد ده اتاخد خلاص.');
    const member = room.seats[seat];
    room.seats[seat] = bot(seat);
    room.seats[target] = { ...member, lastSeenAt: now };
    return;
  }
  if (body.action === 'admit' || body.action === 'deny') {
    check(room.hostUid === uid && !room.solo, 403, 'صاحب الغرفة هو اللي بيراجع الطلبات.');
    resolveJoinRequest(room, body, now);
    return;
  }
  if (body.action === 'watchAdmit' || body.action === 'watchDeny') {
    check(room.hostUid === uid && !room.solo, 403, 'صاحب الغرفة هو اللي بيراجع طلبات المشاهدة.');
    resolveWatchRequest(room, body, now);
    return;
  }
  if (body.action === 'spectators') {
    check(room.hostUid === uid && !room.solo, 403, 'صاحب الغرفة هو اللي بيتحكم بالمشاهدة.');
    room.spectatorKey = body.enabled === true ? room.spectatorKey || randomHex(16) : null;
    if (!room.spectatorKey) room.watchRequests = [];
    return;
  }
  if (body.action === 'avatar') {
    check(avatars.has(body.charId),400,'الشخصية غير متاحة.');
    room.seats[seat].charId=body.charId;
    return;
  }
  if (body.action === 'chat') {
    const message = typeof body.message === 'string' ? body.message.trim().slice(0, 160) : '';
    check(message, 400, 'اكتب الرسالة الأول.');
    check(room.chatMode !== 'quick' || quickPhrases.includes(message), 403, 'الغرفة بتستخدم الرسائل السريعة بس.');
    addMessage(room, room.seats[seat].name, message, uid);
    return;
  }

  if (body.action === 'cafeSwap') {
    check(room.swapEndsAt > now && room.cafeRematch && room.balaaUid === uid && !room.swapDecision &&
      body.roundKey === room.roundKey,409,'وقت اختيار الكرسي انتهى.');
    check(body.target === null || (Number.isInteger(body.target) && body.target >= 0 && body.target < room.seats.length && body.target !== seat),400,'اختار كرسي تاني.');
    room.swapDecision = { target: body.target };
    return;
  }
  if (body.action === 'throw') {
    check(room.engine && Object.hasOwn(cafeThrows,body.key),400,'الرميّة غير متاحة.');
    check(body.target === 'all' || (Number.isInteger(body.target) && body.target >= 0 && body.target < room.seats.length && body.target !== seat),400,'اختار كرسي تاني.');
    const member = room.seats[seat];
    check(now - (member.lastReactionAt || 0) >= 2500,429,'استنى شوية بين الرميات.');
    check(typeof body.eventId === 'string' && /^[a-f0-9-]{36}$/.test(body.eventId),400,'طلب غير صالح.');
    check(!room.chat.some(m => m.reaction?.id === body.eventId),409,'الرميّة اتبعتت بالفعل.');
    member.lastReactionAt = now;
    addMessage(room,member.name,cafeThrows[body.key][1],uid,{id:body.eventId,kind:'throw',key:body.key,target:body.target});
    return;
  }
  if (body.action === 'swapSeat') {
    check(body.roundKey && body.roundKey === room.roundKey && seatSwapTargets(room, uid).includes(body.targetUid),
      409, 'تبديل المكان متاح مرة واحدة للبلاعة قبل ما يضغط عشرة جديدة.');
    room.seatSwapTarget = body.targetUid;
    return;
  }

  if (body.action === 'reaction') {
    check(room.engine && !room.solo, 409, 'التفاعلات بتتبعت بعد بداية القعدة.');
    const { kind, key } = body;
    const options = typeof kind === 'string' && Object.hasOwn(roomReactions, kind) ? roomReactions[kind] : null;
    check(options && typeof key === 'string' && Object.hasOwn(options, key), 400, 'التفاعل ده غير متاح.');
    const member = room.seats[seat];
    check(now - (member.lastReactionAt ?? 0) >= 2500, 429, 'استنى شوية قبل ما تبعت تفاعل تاني.');
    member.lastReactionAt = now;
    addMessage(room, member.name, options[key].caption, uid, { id: randomHex(8), kind, key });
    return;
  }

  if (body.action === 'next') {
    if (room.engine?.matchOver && room.roundReadyAt > now) return;
    // A delayed click for the last round must not ready the next one.
    if (room.engine?.turnState !== 'ROUND_OVER') return;
    if (body.roundKey ? body.roundKey !== room.roundKey : body.gameRevision !== room.gameRevision) return;
    if (!room.readyUids.includes(uid)) room.readyUids.push(uid);
    return;
  }

  if (body.action === 'start') {
    check(body.gameRevision === room.gameRevision, 409, 'اللعبة اتحدّثت. جرّب دورك مرة تانية.');
    check(room.hostUid === uid && room.status === 'LOBBY', 409, 'صاحب الغرفة هو اللي بيبدأ المباراة.');
    startMatch(room, now);
    return;
  }

  check(room.engine, 409, 'المباراة لسه ما بدأتش.');
  const engine = restoreEngine(room);
  check(engine.currentTurn === seat && engine.turnState !== 'ROUND_OVER', 409, 'استنى دورك.', 'OUT_OF_TURN');
  let result;
  room.lastEventNote = '';
  if (body.action === 'play') {
    result = engine.playTile(seat, body.tileId, body.arm, engine.turnState === 'PREV_DECISION');
  } else if (body.action === 'drawPass' && engine.variant) {
    result = engine.drawOrPass(seat);
  } else if (body.action === 'give' && !engine.variant) {
    const recipient = engine.playerNames[engine.blockedPlayer];
    result = engine.giveTile(seat, body.tileId);
    room.lastEventNote = `${engine.playerNames[seat]} أعطى كارتًا لـ ${recipient}`;
  } else if (body.action === 'tayr' && !engine.variant) {
    check(['TAYR', 'CONTINUE'].includes(body.choice), 400, 'اختيار غير متاح.');
    result = engine.resolveTayr(seat, body.choice);
  } else {
    throw new RequestError(400, 'الحركة دي غير متاحة.');
  }
  check(result.ok, 409, result.error);
  updateEngine(room, engine, now);
}

function effectiveRoomExpiry(room, storedExpiry) {
  if (room.expiryVersion) return storedExpiry;
  if (room.status === 'LOBBY') return storedExpiry - lifetime + lobbyLifetime;
  if (room.engine?.matchOver) return storedExpiry - lifetime + finishedLifetime;
  return storedExpiry;
}

function roomExpiry(room, previous, expiresAt, now) {
  if (room.status === 'LOBBY') {
    const target = now + lobbyLifetime;
    return previous.status === 'LOBBY' && previous.expiryVersion && expiresAt > now && target - expiresAt < 2 * 60 * 1000
      ? expiresAt : target;
  }
  if (!room.engine?.matchOver) {
    const target = now + lifetime;
    return previous.status === 'PLAYING' && !previous.engine?.matchOver && previous.expiryVersion && expiresAt > now && target - expiresAt < 60 * 60 * 1000
      ? expiresAt : target;
  }
  if (room.finishedAt) return room.finishedAt + finishedLifetime;
  if (previous.engine?.matchOver) return effectiveRoomExpiry(previous, expiresAt);
  return now + finishedLifetime;
}

async function cleanupRooms(db, now) {
  await db.batch([
    db.prepare('DELETE FROM board_rooms WHERE code IN (SELECT code FROM board_rooms WHERE expires_at <= ? ORDER BY expires_at LIMIT 100)').bind(now),
    db.prepare('DELETE FROM rooms WHERE code IN (SELECT code FROM rooms WHERE expires_at <= ? ORDER BY expires_at LIMIT 100)').bind(now),
    db.prepare(`
      DELETE FROM rooms WHERE code IN (
        SELECT code FROM rooms WHERE expires_at <= ?
        AND json_extract(payload, '$.expiryVersion') IS NULL AND
          (json_extract(payload, '$.status') = 'LOBBY' OR json_extract(payload, '$.engine.matchOver') = 1)
        AND expires_at <= CASE WHEN json_extract(payload, '$.status') = 'LOBBY' THEN ? ELSE ? END
        ORDER BY expires_at LIMIT 100
      )
    `.trim()).bind(now + lifetime - finishedLifetime, now + lifetime - lobbyLifetime, now + lifetime - finishedLifetime),
    db.prepare('DELETE FROM club_presence WHERE account_id IN (SELECT account_id FROM club_presence WHERE seen_at <= ? ORDER BY seen_at LIMIT 100)').bind(now - clubPresenceOnlineMs),
    db.prepare('DELETE FROM room_creation_limits WHERE rowid IN (SELECT rowid FROM room_creation_limits WHERE window_end <= ? ORDER BY window_end LIMIT 100)').bind(now),
    db.prepare('DELETE FROM action_rate_limits WHERE rowid IN (SELECT rowid FROM action_rate_limits WHERE window_end <= ? ORDER BY window_end LIMIT 200)').bind(now)
  ]);
}

async function runRoomCleanup(db, now, context) {
  if (now < (cleanupRuns.get(db) ?? 0)) return;
  cleanupRuns.set(db, now - now % cleanupInterval + cleanupInterval);
  const cleanup = cleanupRooms(db, now).catch(error => {
    cleanupRuns.delete(db);
    console.error(error);
  });
  if (context?.waitUntil) context.waitUntil(cleanup);
  else await cleanup;
}

async function commitHeartbeat(db, room, row, now) {
  const previous = JSON.parse(row.payload);
  room.expiryVersion = 1;
  const nextExpiry = roomExpiry(room, previous, row.expires_at, now);
  const updated = await db.prepare(
    'UPDATE rooms SET expires_at = ?, payload = ? WHERE code = ? AND revision = ?'
  ).bind(nextExpiry, JSON.stringify(room), room.roomCode, row.revision).run();
  return updated.meta.changes;
}

async function commitRoom(db, room, row, now, { moveId, departingAccount, charge } = {}) {
  if (!room.hostUid) {
    const deleted = await db.prepare('DELETE FROM rooms WHERE code = ? AND revision = ?').bind(room.roomCode, row.revision).run();
    return deleted.meta.changes;
  }

  const previous = JSON.parse(row.payload);
  const revision = row.revision + 1;
  room.expiryVersion = 1;
  // Tie the receipt to the winning write without binding the room JSON twice.
  if (moveId) room.committedMoveId = moveId;
  else delete room.committedMoveId;
  roomSyncFrame(previous, room, revision, now);
  const payload = JSON.stringify(room);
  const update = 'UPDATE rooms SET revision = ?, expires_at = ?, payload = ? WHERE code = ? AND revision = ?';
  const fields = [revision, roomExpiry(room, previous, row.expires_at, now), payload, room.roomCode, row.revision];
  const statements = [moveId
    ? db.prepare(update + ' AND NOT EXISTS (SELECT 1 FROM room_moves WHERE room_code = ? AND move_id = ?)').bind(...fields, room.roomCode, moveId)
    : db.prepare(update).bind(...fields)];
  if (charge?.cost || charge?.unlockReceipt) {
    const receipt = 'throw:' + charge.id;
    const conditions = [];
    const extraBinds = [];
    if (charge.unlockReceipt) {
      conditions.push('EXISTS (SELECT 1 FROM cafe_ledger WHERE owner=? AND receipt=?)');
      extraBinds.push(charge.uid, charge.unlockReceipt);
    }
    if (charge.cost) {
      conditions.push('(' + walletSum + ') >= ? AND NOT EXISTS (SELECT 1 FROM cafe_ledger WHERE owner=? AND receipt=?)');
      extraBinds.push(charge.uid, charge.cost, charge.uid, receipt);
    }
    statements[0] = db.prepare(update + ' AND ' + conditions.join(' AND ')).bind(...fields, ...extraBinds);
    if (charge.cost) {
      statements.push(db.prepare('INSERT OR IGNORE INTO cafe_ledger(owner,receipt,amount) SELECT ?,?,? FROM rooms WHERE code=? AND revision=? AND payload=?')
        .bind(charge.uid, receipt, -charge.cost, room.roomCode, revision, payload));
    }
  }
  addCafeRewards(statements, db, previous, room, revision, payload);
  if (moveId) {
    statements.push(db.prepare(`
      INSERT OR IGNORE INTO room_moves (room_code, move_id)
      SELECT code, ? FROM rooms WHERE code = ? AND revision = ?
        AND json_extract(payload, '$.committedMoveId') = ?
    `).bind(moveId, room.roomCode, revision, moveId));
  }
  const departures = new Set(departingAccount ? [departingAccount] : []);
  const results = [];
  for (const [uid, index] of Object.entries(room.forfeitedSeats ?? {})) {
    if (Object.hasOwn(previous.forfeitedSeats ?? {}, uid)) continue;
    const accountId = previous.seats[index].accountId;
    if (accountId) {
      departures.add(accountId);
      results.push({accountId, index, place: room.numPlayers, points: 0});
    }
  }
  for (const accountId of departures) {
    statements.push(db.prepare(`
      UPDATE club_presence SET playing = 0, room_code = NULL WHERE account_id = ? AND room_code = ?
        AND EXISTS (SELECT 1 FROM rooms WHERE code = ? AND revision = ? AND payload = ?)
    `).bind(accountId, room.roomCode, room.roomCode, revision, payload));
  }
  if (room.engine?.turnState === 'ROUND_OVER' && previous.engine?.turnState !== 'ROUND_OVER') {
    const dayKey = new Date(now).toISOString().slice(0, 10);
    const sum = room.engine.roundSummary;
    const skillInserts = [];
    if (!room.engine.variant && sum?.finishType === 'X' && Number.isInteger(sum.finisherSeat)) {
      const accountId = room.seats[sum.finisherSeat]?.accountId;
      if (accountId) skillInserts.push([accountId, 'x_finish', room.roundKey || room.matchId || String(now)]);
    }
    if (room.engine.variant === 'classic' && sum?.finishType === 'BLOCK' && Number.isInteger(sum.finisherSeat)) {
      const winners = room.engine.usesPartners
        ? [sum.finisherSeat, (sum.finisherSeat + 2) % room.seats.length]
        : [sum.finisherSeat];
      for (const seatIdx of winners) {
        const accountId = room.seats[seatIdx]?.accountId;
        if (accountId) skillInserts.push([accountId, 'block_win', room.roundKey || room.matchId || String(now)]);
      }
    }
    if (!room.engine.variant && room.engine.matchOver && room.matchId) {
      room.seats.forEach((seat, index) => {
        if (seat.accountId && index !== room.engine.balaaSeat && room.engine.scores[index] <= 25) {
          skillInserts.push([seat.accountId, 'clean_x', room.matchId]);
        }
      });
    }
    for (const [accountId, skill, refId] of skillInserts) {
      statements.push(db.prepare(`
        INSERT OR IGNORE INTO daily_skill_events(account_id, day_key, skill, ref_id)
        SELECT ?, ?, ?, ? FROM rooms WHERE code = ? AND revision = ? AND payload = ?
      `).bind(accountId, dayKey, skill, refId, room.roomCode, revision, payload));
    }
  }
  if (room.matchId && room.engine?.matchOver && !previous.engine?.matchOver) {
    const ranks = rankDominoMatch(room.engine, room.engine.scores);
    room.seats.forEach((seat, index) => {
      if (seat.accountId) results.push({accountId: seat.accountId, index, ...ranks[index]});
    });
    const rankedParticipants = results.filter(entry => room.rankedAccountIds?.includes(entry.accountId));
    if (rankedParticipants.length >= 2) {
      const variant = dominoVariant(room.variant);
      const ids = rankedParticipants.map(entry => entry.accountId);
      const placeholders = ids.map(() => '?').join(',');
      const ratingRows = await db.prepare(
        `SELECT account_id AS accountId, rating, peak_rating AS peakRating, ranked_games AS rankedGames FROM player_ratings WHERE variant = ? AND account_id IN (${placeholders})`
      ).bind(variant, ...ids).all();
      const byId = new Map(ratingRows.results.map(r => [r.accountId, r]));
      const deltas = new Map(ids.map(id => [id, 0]));
      for (let i = 0; i < rankedParticipants.length; i++) {
        for (let j = i + 1; j < rankedParticipants.length; j++) {
          const a = rankedParticipants[i];
          const b = rankedParticipants[j];
          const ra = byId.get(a.accountId)?.rating ?? 1000;
          const rb = byId.get(b.accountId)?.rating ?? 1000;
          const expectedA = 1 / (1 + 10 ** ((rb - ra) / 400));
          const actualA = a.place < b.place ? 1 : a.place > b.place ? 0 : 0.5;
          const kA = (byId.get(a.accountId)?.rankedGames ?? 0) < 10 ? 32 : 24;
          const kB = (byId.get(b.accountId)?.rankedGames ?? 0) < 10 ? 32 : 24;
          const scale = rankedParticipants.length - 1;
          deltas.set(a.accountId, deltas.get(a.accountId) + ((kA / scale) * (actualA - expectedA)));
          deltas.set(b.accountId, deltas.get(b.accountId) + ((kB / scale) * ((1 - actualA) - (1 - expectedA))));
        }
      }
      for (const participant of rankedParticipants) {
        const prev = byId.get(participant.accountId);
        const oldRating = prev?.rating ?? 1000;
        const nextRating = Math.max(100, Math.round(oldRating + (deltas.get(participant.accountId) || 0)));
        const peak = Math.max(prev?.peakRating ?? 1000, nextRating);
        const games = (prev?.rankedGames ?? 0) + 1;
        statements.push(db.prepare(`
          INSERT INTO player_ratings(account_id, variant, rating, peak_rating, ranked_games, updated_at)
          SELECT ?, ?, ?, ?, ?, ? FROM rooms WHERE code = ? AND revision = ? AND payload = ?
          ON CONFLICT(account_id, variant) DO UPDATE SET
            rating = excluded.rating, peak_rating = MAX(player_ratings.peak_rating, excluded.peak_rating),
            ranked_games = excluded.ranked_games, updated_at = excluded.updated_at
        `).bind(participant.accountId, variant, nextRating, peak, games, now, room.roomCode, revision, payload));
      }
    }
  }
  for (const { accountId, index, place, points } of results) {
    statements.push(db.prepare(`
      INSERT OR IGNORE INTO match_results(account_id, match_id, place, level_points, finished_at, variant)
      SELECT ?, ?, ?, ?, ?, ? FROM rooms WHERE code = ? AND revision = ? AND payload = ?
    `).bind(accountId, room.matchId, place, points, now, dominoVariant(room.variant), room.roomCode, revision, payload));
    statements.push(db.prepare(`
      INSERT OR IGNORE INTO match_details(account_id, match_id, mode, ranked, score, target_limit)
      SELECT ?, ?, ?, ?, ?, ? FROM rooms WHERE code = ? AND revision = ? AND payload = ?
    `).bind(accountId, room.matchId, room.solo ? 'solo' : 'online',
      Number(room.rankedAccountIds?.includes(accountId) ?? false), room.engine.scores[index],
      room.targetLimit, room.roomCode, revision, payload));
  }
  if (statements.length === 1) return (await statements[0].run()).meta.changes;
  const [updated] = await db.batch(statements);
  return updated.meta.changes;
}

function unchangedRoom() {
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}

function validateMoveEnvelope(body, code) {
  check(body.roomId === code && Number.isSafeInteger(body.roundNumber) && body.roundNumber > 0 &&
    Number.isSafeInteger(body.turnVersion) && body.turnVersion >= 0 &&
    typeof body.moveId === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(body.moveId),
  400, 'بيانات الحركة ناقصة. حدّث اللعبة وجرّب تاني.', 'MOVE_ENVELOPE');
}

async function rejectRepeatedMove(db, roomCode, moveId) {
  const existing = await db.prepare('SELECT 1 FROM room_moves WHERE room_code = ? AND move_id = ?').bind(roomCode, moveId).first();
  check(!existing, 409, 'الحركة دي اتسجلت قبل كده.', 'DUPLICATE_MOVE');
}

const roomReadColumns = 'SELECT revision, expires_at, payload';
const repeatedMoveColumn = `, EXISTS (
  SELECT 1 FROM room_moves WHERE room_code = rooms.code AND move_id = ?
) AS repeated_move`;

function readRoomRow(db, code, now, moveId, accountHash) {
  if (accountHash) {
    // The outer row also preserves account lookup when the room does not exist.
    return db.prepare(`${roomReadColumns}${repeatedMoveColumn},
        account.id AS account_id, account.username, account.nickname, account.avatar
      FROM (SELECT 1)
      LEFT JOIN rooms ON rooms.code = ? AND rooms.expires_at > ?
      LEFT JOIN (${accountSessionLookup}) AS account ON 1 = 1
    `).bind(moveId, code, now, accountHash, now).first();
  }
  const hasMove = moveId !== undefined;
  const columns = hasMove ? roomReadColumns + repeatedMoveColumn : roomReadColumns;
  const statement = db.prepare(columns + ' FROM rooms WHERE code = ? AND expires_at > ?');
  return (hasMove ? statement.bind(moveId, code, now) : statement.bind(code, now)).first();
}

async function handleRoom(request, env, code, context) {
  const db = env.DB;
  const timingStarted = request.method === 'POST' && request.headers.get('X-Domino-Timing') === '1'
    ? performance.now() : null;
  const watchKey = request.headers.get('X-Spectator-Key');
  if (watchKey && request.method === 'GET') return watchRoom(request, db, code, watchKey);
  check(['GET', 'POST'].includes(request.method), 405, 'الطلب غير صالح.');
  const body = request.method === 'POST' ? await readBody(request).catch(async error => {
    await roomPlayer(request, db);
    throw error;
  }) : null;
  const move = Boolean(code && moveActions.has(body?.action));
  const token = move ? sessionToken(request) : null;
  const accountHash = token ? await hashToken(token) : null;
  let identity = accountHash ? null : await roomPlayer(request, db);
  const claim = body?.action === 'claimAwaySeat';
  if (watchKey || claim) {
    check(claim && isRoomCode(code) && /^[a-f0-9]{32}$/.test(watchKey || ''), 403, 'رابط المشاهدة غير متاح.');
  }
  if (!code) {
    const { uid } = identity;
    check(body && ['create', 'createPublic', 'solo', 'quickJoin'].includes(body.action), 400, 'الطلب غير صالح.');
    if (body.action === 'quickJoin') {
      const address = request.headers.get('CF-Connecting-IP')?.trim().toLowerCase();
      const pepper = env.DOMINO_PASSWORD_PEPPER;
      const sourceKey = address && address !== crossZoneWorkerAddress && typeof pepper === 'string' && pepper.length >= 32
        ? hex(await signWithPepper('quick-join:' + address, pepper)) : null;
      const limited = await limitAction(db, 'quickJoin', uid, Date.now(), sourceKey);
      return limited ?? quickJoinRoom(db, body, identity);
    }
    return createRoom(request, env, body, identity);
  }
  const params = new URL(request.url).searchParams;
  if (move && identity) validateMoveEnvelope(body, code);
  let lookupMoveId;
  if (move) lookupMoveId = typeof body.moveId === 'string' ? body.moveId : null;
  // In production Workers, the clock advances at I/O boundaries. Synchronous rules can measure zero.
  const timing = move && timingStarted !== null
    ? { room_setup: performance.now() - timingStarted, room_read: 0, rules: 0, room_commit: 0 }
    : null;
  let chatReserved = false;

  for (let attempt = 0; attempt < 4; attempt++) {
    const now = Date.now();
    let phaseStarted = timing ? performance.now() : 0;
    const row = await readRoomRow(db, code, now, lookupMoveId, identity ? null : accountHash);
    if (timing) {
      const readCompleted = performance.now();
      timing.room_read += readCompleted - phaseStarted;
      phaseStarted = readCompleted;
    }
    if (!identity) {
      const account = row.account_id
        ? { id: row.account_id, username: row.username, nickname: row.nickname, avatar: row.avatar }
        : null;
      identity = await roomIdentity(request, account);
      validateMoveEnvelope(body, code);
    }
    const { uid } = identity;
    check(row?.payload != null, 404, 'كود الغرفة غير صحيح أو الغرفة انتهت.');
    const room = JSON.parse(row.payload);
    check(effectiveRoomExpiry(room, row.expires_at) > now, 404, 'الغرفة انتهت.');
    if (room.variant === 'classic') room.creatorUid ??= room.hostUid;
    const joined = room.seats.some(seat => seat.uid === uid);
    if (body?.action === 'chat' && !chatReserved) {
      check(joined, 403, 'انضم للغرفة الأول.');
      const limited = await limitAction(db, 'chat', code + ':' + uid, now);
      if (limited) return limited;
      chatReserved = true;
    }
    if (claim) {
      checkWatchAccess(room, watchKey, uid, identity.account, now);
      claimAwaySeat(room, body, identity, now);
      if (await commitRoom(db, room, row, now)) {
        notifyRoomHub(env, context, 'domino', code, row.revision + 1);
        return json(publicRoom(room, uid, row.revision + 1, false, now));
      }
      continue;
    }
    if (!body && params.get('invite') === '1') {
      const pending = !joined && currentJoinRequests(room, now).some(entry => entry.member.uid === uid && !entry.denied);
      if (!joined && !pending) checkRoomCanJoin(room);
      return json({ joined, pending });
    }
    if (!body && !joined && params.get('pending') === '1') return pendingJoinResponse(room, uid, now);
    if (!joined) checkEligibleForMatch(room, uid);
    if (!body || move) check(joined, 403, 'انضم للغرفة الأول.');
    check(!row.repeated_move, 409, 'الحركة دي اتسجلت قبل كده.', 'DUPLICATE_MOVE');
    const upgraded = Boolean((joined || body?.action === 'join') && room.status === 'LOBBY' && upgradeThreeSeatRoom(room));
    const presenceChange = joined ? updatePresence(room, uid, now) : false;
    let changed = presenceChange === 'state';
    const heartbeatOnly = presenceChange === 'heartbeat';
    const returning = body?.action === 'resume' || body?.action === 'join' || (!body && params.get('resume') === '1');
    if (joined && returning && resumeSeat(room, uid, now)) changed = true;
    const resumed = joined && resumeAfterStoredGift(room, now);
    const autoPlayed = joined && advanceExpiredTurn(room, now);
    const expiredMove = move && (resumed || autoPlayed);
    if (body && !expiredMove) {
      if (move && (body.turnVersion !== room.gameRevision || body.roundNumber !== room.engine?.roundNumber)) {
        throw new RequestError(409, 'الدور اتغيّر. انتظر مزامنة الطاولة.', 'STALE_TURN');
      }
      applyAction(room, body, identity, now);
      changed = true;
    }
    const advanced = advanceIfReady(room, now);
    if (!upgraded && !changed && !resumed && !autoPlayed && !advanced) {
      if (heartbeatOnly && !(await commitHeartbeat(db, room, row, now))) continue;
      return syncRoomResponse(room, uid, row.revision, params, now);
    }

    if (timing) {
      const rulesCompleted = performance.now();
      timing.rules += rulesCompleted - phaseStarted;
      phaseStarted = rulesCompleted;
    }
    const committed = await commitRoom(db, room, row, now, {
      moveId: move && !expiredMove ? body.moveId : null,
      charge: body?.action === 'throw' ? {
        uid,
        id: body.eventId,
        cost: cafeThrows[body.key][2],
        unlockReceipt: cafeThrows[body.key][3] ? 'shop:' + cafeThrows[body.key][3] : null
      } : null,
      departingAccount: body?.action === 'leave' ? identity.account?.id : null
    });
    if (timing) timing.room_commit += performance.now() - phaseStarted;
    if (committed) {
      notifyRoomHub(env, context, 'domino', code, row.revision + 1);
      if (expiredMove) {
        throw new RequestError(409, 'الدور انتهى. الكمبيوتر كمّل اللعب.', 'STALE_TURN');
      }
      if (body?.action === 'leave') return json({});
      if (!room.seats.some(seat => seat.uid === uid)) return pendingJoinResponse(room, uid, now);
      const responseStarted = timing ? performance.now() : 0;
      const response = syncRoomResponse(room, uid, row.revision + 1, params, now);
      if (timing) {
        const finished = performance.now();
        timing.room_response = finished - responseStarted;
        timing.room_total = finished - timingStarted;
        response.headers.set('Server-Timing', Object.entries(timing)
          .map(([phase, ms]) => `${phase};dur=${ms.toFixed(2)}`).join(', '));
      }
      return response;
    }
    if (body?.action === 'throw' && (cafeThrows[body.key][2] || cafeThrows[body.key][3])) {
      const wallet = await cafeWallet(db, uid, identity.account);
      if (cafeThrows[body.key][3]) check(wallet.owned.includes(cafeThrows[body.key][3]), 403, 'افتح الرمية دي من المتجر الأول.');
      if (cafeThrows[body.key][2]) check(wallet.coins >= cafeThrows[body.key][2], 409, 'رصيدك مش كفاية.');
    }
  }
  if (move) await rejectRepeatedMove(db, code, body.moveId);
  throw new RequestError(409, 'الغرفة اتحدّثت. جرب تاني.');
}

async function servePwaAsset(path, request, env) {
  if (!env?.ASSETS) return new Response('Asset binding unavailable', {status:503});
  const asset = await env.ASSETS.fetch(request);
  if (asset.status !== 304 && !asset.ok && asset.status !== 416) return asset;
  const { type, immutable } = pwaAssets[path];
  const headers = new Headers(asset.headers);
  headers.set('Content-Type', type);
  headers.set('Cache-Control', immutable && asset.status !== 416 ? 'public, max-age=31536000, immutable' : 'no-cache');
  headers.set('X-Content-Type-Options', 'nosniff');
  if (type.startsWith('video/')) {
    headers.set('Accept-Ranges', 'bytes');
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') ?? '');
    const ifRange = request.headers.get('If-Range');
    if (request.method === 'GET' && asset.status === 200 && range && (range[1] || range[2]) &&
        (!ifRange || ifRange === headers.get('ETag'))) {
      const bytes = new Uint8Array(await asset.arrayBuffer());
      const start = range[1] ? Number(range[1]) : Math.max(0, bytes.length - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(bytes.length - 1, Number(range[2])) : bytes.length - 1;
      if (start > end) {
        headers.set('Cache-Control', 'no-cache');
        headers.set('Content-Range', 'bytes */' + bytes.length);
        headers.delete('Content-Length');
        return new Response(null, {status:416, headers});
      }
      headers.set('Content-Range', `bytes ${start}-${end}/${bytes.length}`);
      headers.set('Content-Length', String(end - start + 1));
      return new Response(bytes.subarray(start, end + 1), {status:206, headers});
    }
  }
  return new Response(asset.body, { status: asset.status, headers });
}

function configuredGameOrigin(env) {
  let origin;
  try {
    origin = new URL(env.DOMINO_PUBLIC_ORIGIN ?? env.DOMINO_RECOVERY_ORIGIN);
  } catch { return null; }
  if (origin.protocol !== 'https:' || origin.username || origin.password
    || origin.pathname !== '/' || origin.search || origin.hash) return null;
  return origin.origin;
}

export default {
  async scheduled(_event, env) {
    await cleanupRooms(env.DB, Date.now());
  },
  async fetch(request, env, context) {
    const url = new URL(request.url);
    const { pathname } = url;
    if (Object.hasOwn(pwaAssets, pathname) && ['GET', 'HEAD'].includes(request.method)) {
      return servePwaAsset(pathname, request, env);
    }
    if (['/', '/index.html'].includes(pathname) && ['GET', 'HEAD'].includes(request.method)) {
      const publicOrigin = configuredGameOrigin(env);
      if (url.hostname === 'x-domino-friends.autumnalforum16.chatgpt.site' && publicOrigin && publicOrigin !== url.origin) {
        return Response.redirect(new URL(url.pathname + url.search, publicOrigin), 302);
      }
      const unchanged = request.headers.get('If-None-Match') === gameEtag;
      return new Response(request.method === 'HEAD' || unchanged ? null : gameHTML, {
        status: unchanged ? 304 : 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
          ETag: gameEtag,
          'X-Domino-Build': buildVersion,
          'Referrer-Policy': 'no-referrer',
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'DENY',
          'Content-Security-Policy': "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; media-src 'self' data:; connect-src 'self' wss:; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
        }
      });
    }

    if (pathname === '/api/version' && ['GET', 'HEAD'].includes(request.method)) {
      const data = { build: buildVersion, android: releaseInfo?.android ?? null };
      if (request.method === 'HEAD') {
        return new Response(null, { status: 200, headers: { 'Cache-Control': 'no-cache', 'X-Domino-Build': buildVersion } });
      }
      return json(data, 200, { 'Cache-Control': 'no-cache', 'X-Domino-Build': buildVersion });
    }
    const wsRoute = pathname.match(/^\/api\/(rooms|boards)\/([A-HJ-NP-Z2-9]{8})\/ws$/);
    if (wsRoute) {
      return upgradeRoomSocket(request, env, wsRoute[1] === 'boards' ? 'board' : 'domino', wsRoute[2]);
    }
    const route = pathname.match(/^\/api\/rooms(?:\/([A-HJ-NP-Z2-9]{8}))?$/);
    try {
      const boardRoute = pathname.match(/^\/api\/boards(?:\/([A-HJ-NP-Z2-9]{8}))?$/);
      if (boardRoute) return await handleBoardRoom(request,env,boardRoute[1],context);
      if (pathname === '/api/cafe') return await handleCafe(request,env);
      if (pathname === '/api/account') return await handleAccount(request, env);
      if (pathname === '/api/lobby') {
        await runRoomCleanup(env.DB, Date.now(), context);
        return await handleLobby(request, env);
      }
      if (pathname === '/api/friends') {
        await runRoomCleanup(env.DB, Date.now(), context);
        return await handleFriends(request, env.DB);
      }
      if (!route) return new Response('Not found', { status: 404 });
      await runRoomCleanup(env.DB, Date.now(), context);
      return await handleRoom(request, env, route[1], context);
    } catch (error) {
      if (error instanceof RequestError) return json({ error: error.message, code: error.code }, error.status);
      if (error instanceof SyntaxError) return json({ error: 'الطلب غير صالح.' }, 400);
      console.error(error);
      return json({ error: 'حصل خطأ في الاتصال. جرب تاني.' }, 500);
    }
  }
};
