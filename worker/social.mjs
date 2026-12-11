const clubPresenceWriteMs = 45000;
const clubPresenceOnlineMs = 120000;

function isRoomCode(code) {
  return typeof code === 'string' && /^[A-HJ-NP-Z2-9]{8}$/.test(code);
}

function hasLiveSeat(room, accountId, now) {
  return room.seats.some(seat => !seat.isBot && !seat.away && seat.accountId === accountId
    && now - seat.lastSeenAt < disconnectMs);
}

function friendIsInGame(room, accountId, now) {
  return room?.status === 'PLAYING' && !room.solo && !room.engine?.matchOver && hasLiveSeat(room, accountId, now);
}

async function friendsLeaderboard(db, me) {
  const rows = await db.prepare(`
    SELECT a.id, a.nickname, a.avatar, COUNT(r.match_id) AS matches,
      COALESCE(SUM(r.place = 1), 0) AS wins, COALESCE(SUM(r.level_points), 0) AS levelPoints
    FROM accounts a
    LEFT JOIN match_results r ON r.account_id = a.id AND EXISTS (
      SELECT 1 FROM match_details d WHERE d.account_id = r.account_id AND d.match_id = r.match_id
        AND d.mode = 'online' AND d.ranked = 1
    )
    WHERE a.id = ? OR a.id IN (SELECT friend_id FROM friendships WHERE owner_id = ?)
    GROUP BY a.id ORDER BY matches > 0 DESC, wins DESC, levelPoints DESC, a.nickname, a.id
  `).bind(me.id, me.id).all();
  let place = 0;
  return rows.results.map((row, index) => {
    const previous = rows.results[index - 1];
    if (!previous || row.wins !== previous.wins || row.levelPoints !== previous.levelPoints) place = index + 1;
    const { id, ...stats } = row;
    return { ...stats, uid: 'u_' + id, mine: id === me.id, level: 1 + row.wins, place: row.matches ? place : null };
  });
}

async function clubBadges(db, accountId, now) {
  return db.prepare(`
    SELECT
      (SELECT count(*) FROM friend_requests WHERE recipient_id = ?) +
      (SELECT count(*) FROM game_invites i JOIN rooms r ON r.code = i.room_code
        WHERE i.recipient_id = ? AND i.expires_at > ? AND r.expires_at > ?) AS count,
      (SELECT count(*) FROM friendships f JOIN club_presence p ON p.account_id = f.friend_id
        WHERE f.owner_id = ? AND p.seen_at > ?) AS onlineCount
  `).bind(accountId, accountId, now, now, accountId, now - clubPresenceOnlineMs).first();
}

async function noteClubPresence(db, me, code, now) {
  const row = await db.prepare(`
    SELECT code, payload FROM rooms WHERE expires_at > ?
    AND code = COALESCE(?, (SELECT room_code FROM club_presence WHERE account_id = ?))
  `).bind(now, isRoomCode(code) ? code : null, me.id).first();
  const room = row ? JSON.parse(row.payload) : null;
  const playing = room?.status === 'PLAYING' && hasLiveSeat(room, me.id, now);
  const roomCode = playing && !room.solo ? row.code : null;
  await db.prepare(`
    INSERT INTO club_presence(account_id, seen_at, playing, room_code) VALUES (?, ?, ?, ?)
    ON CONFLICT(account_id) DO UPDATE SET seen_at = excluded.seen_at, playing = excluded.playing, room_code = excluded.room_code
    WHERE club_presence.seen_at <= excluded.seen_at - ${clubPresenceWriteMs} OR club_presence.playing <> excluded.playing
      OR club_presence.room_code IS NOT excluded.room_code
  `).bind(me.id, now, Number(Boolean(playing)), roomCode).run();
}

async function sendGameInvite(db, me, target, code, now) {
  check(isRoomCode(code), 400, 'افتح قعدة الأول عشان تبعت دعوة.');
  const row = await db.prepare('SELECT payload FROM rooms WHERE code = ? AND expires_at > ?').bind(code, now).first();
  const room = row ? JSON.parse(row.payload) : null;
  check(room && !room.solo && room.seats.some(seat => seat.accountId === me.id && !seat.away), 403, 'ادخل القعدة الأول.');
  check(!room.seats.some(seat => seat.accountId === target), 409, 'صاحبك موجود في القعدة.');
  check(room.seats.some(seat => seat.isBot), 409, 'القعدة مفيهاش مكان فاضي.');
  const relationship = await db.prepare('SELECT 1 AS friend FROM friendships WHERE owner_id = ? AND friend_id = ?')
    .bind(me.id, target).first();
  check(relationship?.friend, 403, 'الدعوات متاحة لأصحابك.');
  const result = await db.prepare(`
    INSERT INTO game_invites(recipient_id, room_code, sender_id, expires_at)
    SELECT ?, ?, ?, ? WHERE
      (SELECT count(*) FROM game_invites WHERE recipient_id = ? AND expires_at > ?) < 12
    ON CONFLICT(recipient_id, room_code) DO UPDATE SET sender_id = excluded.sender_id, expires_at = excluded.expires_at
  `).bind(target, code, me.id, now + 300000, target, now).run();
  check(result.meta.changes, 409, 'فيه دعوات كتير معلقة لصاحبك. جرّب بعد شوية.');
}

async function friendsOverview(db, me, status) {
  const now = Date.now();
  const [players, incoming, outgoing, presence, invites] = await Promise.all([
    friendsLeaderboard(db, me),
    db.prepare(`
      SELECT a.id, a.username, a.nickname, a.avatar FROM friend_requests f
      JOIN accounts a ON a.id = f.sender_id WHERE f.recipient_id = ?
      ORDER BY f.created_at DESC, a.id
    `).bind(me.id).all(),
    db.prepare(`
      SELECT a.id, a.username, a.nickname, a.avatar FROM friend_requests f
      JOIN accounts a ON a.id = f.recipient_id WHERE f.sender_id = ?
      ORDER BY f.created_at DESC, a.id
    `).bind(me.id).all(),
    db.prepare(`
      SELECT p.account_id, p.playing, p.room_code AS roomCode, r.payload
      FROM friendships f JOIN club_presence p ON p.account_id = f.friend_id
      LEFT JOIN rooms r ON r.code = p.room_code AND r.expires_at > ?
      WHERE f.owner_id = ? AND p.seen_at > ?
    `).bind(now, me.id, now - clubPresenceOnlineMs).all(),
    db.prepare(`
      SELECT i.room_code AS roomCode, a.nickname FROM game_invites i JOIN accounts a ON a.id = i.sender_id
      JOIN rooms r ON r.code = i.room_code
      WHERE i.recipient_id = ? AND i.expires_at > ? AND r.expires_at > ? ORDER BY i.expires_at DESC LIMIT 12
    `).bind(me.id, now, now).all()
  ]);
  const active = new Map(presence.results.map(entry => {
    const room = entry.payload ? JSON.parse(entry.payload) : null;
    const playing = entry.roomCode ? friendIsInGame(room, entry.account_id, now) : Boolean(entry.playing);
    const atTable = playing && room && !room.seats.some(seat => seat.accountId === me.id);
    const activity = atTable ? {
      canJoin: room.seats.some(seat => seat.isBot),
      canWatch: Boolean(room.spectatorKey),
      approval: room.admission === 'approval'
    } : null;
    return ['u_' + entry.account_id, { presence: playing ? 'playing' : 'online', activity }];
  }));
  const asRequests = ({ results }) => results.map(({ id, ...profile }) => ({ ...profile, uid: 'u_' + id }));
  return { players: players.map(entry => ({ ...entry, presence: 'offline', ...active.get(entry.uid) })),
    incoming: asRequests(incoming), outgoing: asRequests(outgoing), invites: invites.results, onlineCount: active.size, status };
}

function friendAccountId(uid) {
  check(typeof uid === 'string' && /^u_[a-f0-9-]{36}$/.test(uid), 400, 'اختار لاعب مسجّل في اللعبة.');
  return uid.slice(2);
}

async function sendFriendRequest(db, me, body) {
  let target;
  if (body.action === 'requestRanked') {
    target = friendAccountId(body.uid);
    await queryRankedPlayer(db, target, dominoVariant(body.variant), Date.now());
  } else if (body.username !== undefined) {
    const account = await db.prepare('SELECT id FROM accounts WHERE username = ?').bind(readUsername(body.username)).first();
    check(account, 404, 'مفيش حساب باليوزر نيم ده.');
    target = account.id;
  } else {
    target = friendAccountId(body.uid);
    check(isRoomCode(body.roomCode), 400, 'اختار لاعب من القعدة.');
    const row = await db.prepare('SELECT payload FROM rooms WHERE code = ? AND expires_at > ?').bind(body.roomCode, Date.now()).first();
    const seats = row && JSON.parse(row.payload).seats;
    check(seats?.some(seat => seat.accountId === me.id) && seats.some(seat => seat.accountId === target),
      403, 'لازم تكونوا في نفس القعدة عشان تبعت الطلب من الطاولة.');
  }
  check(target !== me.id, 400, 'ده حسابك.');
  await db.prepare(`
    INSERT INTO friend_requests(sender_id, recipient_id, created_at)
    SELECT ?, ?, ?
    WHERE NOT EXISTS (SELECT 1 FROM friendships WHERE owner_id = ? AND friend_id = ?)
      AND (SELECT COUNT(*) FROM friend_requests WHERE sender_id = ?) < 50
      AND (SELECT COUNT(*) FROM friend_requests WHERE recipient_id = ?) < 50
    ON CONFLICT DO NOTHING
  `).bind(me.id, target, Date.now(), me.id, target, me.id, target).run();
  const result = await db.prepare(`
    SELECT CASE
      WHEN EXISTS (SELECT 1 FROM friendships WHERE owner_id = ? AND friend_id = ?) THEN 'friends'
      WHEN EXISTS (SELECT 1 FROM friend_requests WHERE sender_id = ? AND recipient_id = ?) THEN 'sent'
      WHEN EXISTS (SELECT 1 FROM friend_requests WHERE sender_id = ? AND recipient_id = ?) THEN 'incoming'
    END AS status
  `).bind(me.id, target, me.id, target, target, me.id).first();
  check(result.status, 409, 'عدد طلبات الصداقة وصل للحد الأقصى.');
  return result.status;
}

async function acceptFriendRequest(db, sender, recipient) {
  const now = Date.now();
  const [saved, removed] = await db.batch([
    db.prepare(`
      WITH pending AS (
        SELECT sender_id, recipient_id FROM friend_requests
        WHERE sender_id = ? AND recipient_id = ?
          AND (EXISTS (SELECT 1 FROM friendships WHERE owner_id = sender_id AND friend_id = recipient_id)
            OR (SELECT COUNT(*) FROM friendships WHERE owner_id = sender_id) < 200)
          AND (EXISTS (SELECT 1 FROM friendships WHERE owner_id = recipient_id AND friend_id = sender_id)
            OR (SELECT COUNT(*) FROM friendships WHERE owner_id = recipient_id) < 200)
      )
      INSERT OR IGNORE INTO friendships(owner_id, friend_id, created_at)
      SELECT sender_id, recipient_id, ? FROM pending
      UNION ALL
      SELECT recipient_id, sender_id, ? FROM pending
    `).bind(sender, recipient, now, now),
    db.prepare(`
      DELETE FROM friend_requests WHERE sender_id = ? AND recipient_id = ?
        AND EXISTS (SELECT 1 FROM friendships WHERE owner_id = ? AND friend_id = ?)
        AND EXISTS (SELECT 1 FROM friendships WHERE owner_id = ? AND friend_id = ?)
    `).bind(sender, recipient, sender, recipient, recipient, sender)
  ]);
  if (saved.meta.changes || removed.meta.changes) return;
  const pending = await db.prepare('SELECT 1 FROM friend_requests WHERE sender_id = ? AND recipient_id = ?')
    .bind(sender, recipient).first();
  check(!pending, 409, 'قائمة الأصدقاء وصلت للحد الأقصى عند واحد منكم.');
  throw new RequestError(404, 'طلب الصداقة مش موجود.');
}

async function handleFriends(request, db) {
  const me = await authenticatedAccount(request, db);
  check(me, 401, 'سجّل دخولك عشان تضيف أصحابك وتشوف ترتيبهم.');
  if (request.method === 'GET') {
    const now = Date.now();
    const params = new URL(request.url).searchParams;
    if (params.get('offline') === '1') {
      await db.prepare('DELETE FROM club_presence WHERE account_id = ?').bind(me.id).run();
    } else {
      await noteClubPresence(db, me, params.get('room'), now);
    }
    if (params.get('count') === '1') return json(await clubBadges(db, me.id, now));
    return json(await friendsOverview(db, me));
  }
  check(request.method === 'POST', 405, 'الطلب غير صالح.');
  const body = await readBody(request);
  if (body.action === 'presence') {
    const offline = Boolean(body.offline);
    if (offline) await db.prepare('DELETE FROM club_presence WHERE account_id = ?').bind(me.id).run();
    else await noteClubPresence(db, me, body.roomCode || null, Date.now());
    return json({ offline });
  }
  if (body.action === 'dismissInvite') {
    check(isRoomCode(body.roomCode), 400, 'رابط الدعوة غير صالح.');
    await db.prepare('DELETE FROM game_invites WHERE recipient_id = ? AND room_code = ?')
      .bind(me.id, body.roomCode).run();
    return json(await friendsOverview(db, me));
  }
  if (['request', 'add', 'requestRanked'].includes(body.action)) {
    if (body.username !== undefined || body.action === 'requestRanked') {
      const limited = await limitAction(db, 'friendSearch', me.id, Date.now());
      if (limited) return limited;
    }
    const status = await sendFriendRequest(db, me, body);
    return json(await friendsOverview(db, me, status));
  }
  const target = friendAccountId(body.uid);
  check(target !== me.id, 400, 'ده حسابك.');
  if (['follow', 'followStatus', 'cancelFollow'].includes(body.action)) {
    return friendRoomAction(db, me, target, body);
  } else if (body.action === 'invite') {
    await sendGameInvite(db, me, target, body.roomCode, Date.now());
  } else if (body.action === 'accept') {
    await acceptFriendRequest(db, target, me.id);
  } else if (body.action === 'decline' || body.action === 'cancel') {
    const pair = body.action === 'decline' ? [target, me.id] : [me.id, target];
    await db.prepare('DELETE FROM friend_requests WHERE sender_id = ? AND recipient_id = ?').bind(...pair).run();
  } else if (body.action === 'remove') {
    await db.prepare(`
      WITH my_friend AS MATERIALIZED (
        SELECT 1 FROM friendships WHERE owner_id = ? AND friend_id = ?
      )
      DELETE FROM friendships
      WHERE ((owner_id = ? AND friend_id = ?) OR (owner_id = ? AND friend_id = ?))
        AND EXISTS (SELECT 1 FROM my_friend)
    `).bind(me.id, target, me.id, target, target, me.id).run();
  } else {
    throw new RequestError(400, 'الطلب غير صالح.');
  }
  return json(await friendsOverview(db, me));
}

const joinRequestLifetime = 5 * 60 * 1000;
const friendWatchLifetime = 2 * 60 * 60 * 1000;

async function findFriendRoom(db, accountId, target, now) {
  const row = await db.prepare(`
    SELECT r.revision, r.expires_at, r.payload FROM friendships f
    JOIN club_presence p ON p.account_id = f.friend_id
    JOIN rooms r ON r.code = p.room_code
    WHERE f.owner_id = ? AND f.friend_id = ? AND p.seen_at > ? AND r.expires_at > ?
  `).bind(accountId, target, now - clubPresenceOnlineMs, now).first();
  if (!row) return null;
  const room = JSON.parse(row.payload);
  return friendIsInGame(room, target, now) ? { row, room } : null;
}

async function friendRoomAction(db, me, target, body) {
  const watching = body.kind === 'watch';
  const starting = body.action === 'follow';
  const cancel = body.action === 'cancelFollow';
  const uid = 'u_' + me.id;
  check(watching || body.kind === 'join', 400, 'اختار الانضمام أو المشاهدة.');
  check(starting || (typeof body.requestId === 'string' && /^[a-f0-9]{24}$/.test(body.requestId)),
    400, 'الطلب غير صالح.');

  for (let attempt = 0; attempt < 4; attempt++) {
    const now = Date.now();
    const found = await findFriendRoom(db, me.id, target, now);
    if (!found) {
      check(!starting, 404, 'صاحبك مفيش له ماتش متاح دلوقتي.');
      return json({ closed: true });
    }
    const { row, room } = found;
    const seat = room.seats.find(member => member.uid === uid);
    if (!watching && seat && !starting) return json(publicRoom(room, uid, row.revision));
    if (watching && (seat || !room.spectatorKey)) {
      check(!starting, 409, seat ? 'أنت لاعب في الماتش ده.' : 'المشاهدة مقفولة في الغرفة دي.');
      return json({ closed: true });
    }

    const entries = watching ? currentWatchRequests(room, now) : currentJoinRequests(room, now);
    const request = entries.find(entry => entry.member.uid === uid && (starting || entry.id === body.requestId));
    if (!starting && !request) return json({ closed: true });
    if (cancel) {
      room[watching ? 'watchRequests' : 'joinRequests'] = entries.filter(entry => entry !== request);
      if (await commitRoom(db, room, row, now)) return json({ closed: true });
      continue;
    }
    if (request?.denied) {
      check(!starting, 409, watching ? 'المضيف رفض طلب المشاهدة.' : 'المضيف رفض طلب الدخول.');
      return json({ denied: true });
    }
    if (watching && request?.approvedUntil) return json({ roomCode: room.roomCode, watchKey: request.watchKey });
    if (request) return json({ pending: true, requestId: request.id }, 202);

    const identity = { uid, account: me };
    let pending;
    if (watching) {
      check(entries.length < 36 && entries.filter(entry => !entry.approvedUntil && !entry.denied).length < 12,
        409, 'فيه طلبات مشاهدة كتير. جرّب بعد شوية.');
      pending = { id: randomHex(12), member: player({}, identity), friendId: target, requestedAt: now };
      room.watchRequests = [...entries, pending];
    } else {
      check(seat || room.seats.some(member => member.isBot), 409, 'مفيش كرسي بوت متاح دلوقتي.');
      if (!seat && room.admission === 'approval') pending = requestToJoin(room, identity, {}, now, target);
      else applyAction(room, { action: 'join' }, identity, now);
    }
    if (await commitRoom(db, room, row, now)) {
      return pending ? json({ pending: true, requestId: pending.id }, 202) : json(publicRoom(room, uid, row.revision + 1));
    }
  }
  throw new RequestError(409, 'الغرفة اتحدّثت. جرّب تاني.');
}

function currentJoinRequests(room, now) {
  return (room.joinRequests || []).filter(entry => now - entry.requestedAt < joinRequestLifetime);
}

function requestToJoin(room, identity, body, now, friendId) {
  room.joinRequests = currentJoinRequests(room, now);
  const existing = room.joinRequests.find(entry => entry.member.uid === identity.uid && !entry.denied);
  if (existing) return existing;
  room.joinRequests = room.joinRequests.filter(entry => entry.member.uid !== identity.uid);
  check(room.joinRequests.filter(entry => !entry.denied).length < 12, 409, 'فيه طلبات دخول كتير. جرّب بعد شوية.');
  if (room.joinRequests.length >= 36) room.joinRequests.splice(room.joinRequests.findIndex(entry => entry.denied), 1);
  const entry = { id: randomHex(12), member: player(body, identity), requestedAt: now, friendId };
  room.joinRequests.push(entry);
  return entry;
}

function currentWatchRequests(room, now) {
  return (room.watchRequests || []).filter(entry => (entry.approvedUntil || entry.requestedAt + joinRequestLifetime) > now);
}

function placeGuest(room, member, now) {
  checkEligibleForMatch(room, member.uid);
  check(!room.classicVote, 409, 'استنى التصويت يخلص وبعدين انضم.');
  const seat = room.seats.findIndex(entry => entry.isBot);
  check(seat >= 0, 409, 'الغرفة اكتمل عددها.');
  room.seats[seat] = { ...member, lastSeenAt: now, lobbyReady: false };
  if (room.engine) {
    const engine = restoreEngine(room);
    engine.playerNames[seat] = member.name;
    if (engine.turnState === 'ROUND_OVER') room.readyUids.push(member.uid);
    updateEngine(room, engine, now, engine.currentTurn === seat);
  }
  addMessage(room, 'القهوجي ☕', room.engine ? `${member.name} دخل مكان الكمبيوتر.` : `${member.name} دخل القعدة!`);
}

function resolveJoinRequest(room, body, now) {
  room.joinRequests = currentJoinRequests(room, now);
  const entry = room.joinRequests.find(request => request.id === body.requestId && !request.denied);
  check(entry, 404, 'طلب الدخول انتهى.');
  if (body.action === 'admit') {
    check(!entry.friendId || friendIsInGame(room, entry.friendId, now), 409, 'صاحب اللاعب مبقاش موجود في الماتش.');
    if (!room.seats.some(seat => seat.uid === entry.member.uid)) placeGuest(room, entry.member, now);
    room.joinRequests = room.joinRequests.filter(request => request !== entry);
  } else {
    entry.denied = true;
  }
}

function resolveWatchRequest(room, body, now) {
  check(room.spectatorKey, 409, 'المشاهدة مقفولة في الغرفة دي.');
  room.watchRequests = currentWatchRequests(room, now);
  const entry = room.watchRequests.find(request => request.id === body.requestId && !request.denied && !request.approvedUntil);
  check(entry, 404, 'طلب المشاهدة انتهى.');
  if (body.action === 'watchAdmit') {
    check(friendIsInGame(room, entry.friendId, now), 409, 'صاحب المتفرج مبقاش موجود في الماتش.');
    check(!room.seats.some(seat => seat.uid === entry.member.uid), 409, 'اللاعب ده موجود في الماتش.');
    entry.watchKey = randomHex(16);
    entry.approvedUntil = now + friendWatchLifetime;
  } else entry.denied = true;
}

function pendingJoinResponse(room, uid, now) {
  const entry = currentJoinRequests(room, now).find(request => request.member.uid === uid);
  if (entry?.denied) return json({ denied: true });
  if (!entry) return json({ closed: true });
  return json({ pending: true }, 202);
}

function lobbyPolicy(room, uid, now) {
  const host = room.hostUid === uid && !room.solo;
  const join = host ? currentJoinRequests(room, now).filter(entry => !entry.denied
    && (!entry.friendId || friendIsInGame(room, entry.friendId, now))) : [];
  const watch = host && room.spectatorKey ? currentWatchRequests(room, now).filter(entry => !entry.denied
    && !entry.approvedUntil && friendIsInGame(room, entry.friendId, now)) : [];
  return {
    admission: room.admission === 'approval' ? 'approval' : 'open',
    chatMode: room.chatMode === 'quick' ? 'quick' : 'open',
    spectatorsEnabled: Boolean(room.spectatorKey),
    spectatorKey: room.hostUid === uid ? room.spectatorKey : undefined,
    requests: [
      ...join.map(({ id, member }) => ({ id, name: member.name, kind: 'join' })),
      ...watch.map(({ id, member }) => ({ id, name: member.name, kind: 'watch' }))
    ]
  };
}

function checkWatchAccess(room, key, uid, account, now) {
  check(room.spectatorKey, 403, 'المشاهدة اتقفلت أو الرابط اتغيّر.');
  const approved = account && currentWatchRequests(room, now).some(entry =>
    entry.watchKey === key && entry.member.uid === uid && entry.approvedUntil);
  check(room.spectatorKey === key || approved, 403, 'المشاهدة اتقفلت أو الرابط اتغيّر.');
  check(!uid || !room.seats.some(seat => seat.uid === uid), 403, 'أنت لاعب في الغرفة. افتح رابط اللعب عشان تكمل.');
}

async function watchRoom(request, db, code, key) {
  const now = Date.now();
  check(request.method === 'GET' && isRoomCode(code) && /^[a-f0-9]{32}$/.test(key), 403, 'رابط المشاهدة غير متاح.');
  const row = await db.prepare('SELECT revision, expires_at, payload FROM rooms WHERE code = ? AND expires_at > ?').bind(code, now).first();
  check(row, 404, 'الغرفة انتهت.');
  const room = JSON.parse(row.payload);
  check(effectiveRoomExpiry(room, row.expires_at) > now, 404, 'الغرفة انتهت.');
  const account = await authenticatedAccount(request, db);
  const playerKey = request.headers.get('X-Player-Key');
  const uid = account ? 'u_' + account.id : playerKey ? await hashToken(playerKey) : null;
  checkWatchAccess(room, key, uid, account, now);
  return syncRoomResponse(room, null, row.revision, new URL(request.url).searchParams, now, true);
}
