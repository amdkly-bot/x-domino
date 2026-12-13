const dailyChallengeDefs = Object.freeze([
  { id: 'play_1', metric: 'matches', target: 1, reward: 10 },
  { id: 'win_1', metric: 'wins', target: 1, reward: 20 },
  { id: 'points_15', metric: 'points', target: 15, reward: 25 },
  { id: 'online_1', metric: 'onlineMatches', target: 1, reward: 25 }
]);

function utcDayBounds(now) {
  const date = new Date(now);
  const dayKey = date.toISOString().slice(0, 10);
  const dayStart = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return { dayKey, dayStart };
}

async function queryDailyProgress(db, accountId, now) {
  const { dayKey, dayStart } = utcDayBounds(now);
  if (!accountId) {
    return {
      dayKey,
      items: dailyChallengeDefs.map(def => ({
        id: def.id,
        progress: 0,
        target: def.target,
        reward: def.reward,
        completed: false,
        claimed: false
      }))
    };
  }
  const owner = 'u_' + accountId;
  const [statsRow, claims] = await Promise.all([
    db.prepare(`
      SELECT COUNT(*) AS matches,
        COALESCE(SUM(r.place = 1), 0) AS wins,
        COALESCE(SUM(CASE WHEN d.mode = 'online' AND d.ranked = 1 THEN r.level_points ELSE 0 END), 0) AS points,
        COALESCE(SUM(d.mode = 'online' AND d.ranked = 1), 0) AS onlineMatches
      FROM match_results r
      JOIN match_details d USING(account_id, match_id)
      WHERE r.account_id = ? AND r.finished_at >= ? AND r.finished_at < ?
    `).bind(accountId, dayStart, dayStart + 86400000).first(),
    db.prepare(`
      SELECT receipt FROM cafe_ledger WHERE owner = ? AND receipt LIKE ?
    `).bind(owner, 'daily:' + dayKey + ':%').all()
  ]);
  const claimedSet = new Set(claims.results.map(row => row.receipt));
  const metrics = {
    matches: statsRow?.matches || 0,
    wins: statsRow?.wins || 0,
    points: statsRow?.points || 0,
    onlineMatches: statsRow?.onlineMatches || 0
  };
  return {
    dayKey,
    items: dailyChallengeDefs.map(def => {
      const value = metrics[def.metric] || 0;
      const claimed = claimedSet.has('daily:' + dayKey + ':' + def.id);
      const completed = claimed || value >= def.target;
      return {
        id: def.id,
        progress: claimed ? def.target : Math.min(value, def.target),
        rawProgress: value,
        target: def.target,
        reward: def.reward,
        completed,
        claimed
      };
    })
  };
}

function leaderboardStart(season, now) {
  const date = new Date(now);
  if (season === 'monthly') return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  if (season === 'weekly') {
    const { dayStart } = utcDayBounds(now);
    return dayStart - ((date.getUTCDay() + 6) % 7) * 86400000;
  }
  return 0;
}

async function queryRankedPlayer(db, id, variant, now) {
  const player = await db.prepare(`
    SELECT a.nickname, a.avatar, COUNT(*) AS matches, SUM(r.place = 1) AS wins, SUM(r.level_points) AS levelPoints
    FROM accounts a JOIN match_results r ON r.account_id = a.id
    JOIN match_details d ON d.account_id = r.account_id AND d.match_id = r.match_id
      AND d.mode = 'online' AND d.ranked = 1
    WHERE a.id = ? AND r.variant = ? AND r.finished_at <= ?
    GROUP BY a.id
  `).bind(id, variant, now).first();
  check(player, 404, 'اللاعب مش موجود في ترتيب اللعبة دي.');
  return player;
}

async function queryGlobalLeaderboard(db, currentAccountId, now, variant, season) {
  const rows = await db.prepare(`
    SELECT a.id, a.nickname, a.avatar,
      COUNT(r.match_id) AS matches,
      COALESCE(SUM(r.place = 1), 0) AS wins,
      COALESCE(SUM(r.level_points), 0) AS levelPoints,
      p.seen_at AS seenAt,
      p.playing AS playing
    FROM accounts a
    JOIN match_results r ON r.account_id = a.id AND r.variant = ?
    JOIN match_details d ON d.account_id = r.account_id AND d.match_id = r.match_id
      AND d.mode = 'online' AND d.ranked = 1
    LEFT JOIN club_presence p ON p.account_id = a.id
    WHERE r.finished_at BETWEEN ? AND ?
    GROUP BY a.id
    ORDER BY levelPoints DESC, wins DESC, matches DESC, a.nickname, a.id
    LIMIT 30
  `).bind(variant, leaderboardStart(season, now), now).all();
  let rank = 0;
  return rows.results.map((row, index) => {
    const prev = rows.results[index - 1];
    if (!prev || prev.levelPoints !== row.levelPoints || prev.wins !== row.wins) {
      rank = index + 1;
    }
    const online = Boolean(row.seenAt && row.seenAt > now - clubPresenceOnlineMs);
    return {
      rank,
      uid: 'u_' + row.id,
      nickname: row.nickname,
      avatar: row.avatar,
      matches: row.matches,
      wins: row.wins,
      level: 1 + row.wins,
      levelPoints: row.levelPoints,
      presence: online ? (row.playing ? 'playing' : 'online') : 'offline',
      mine: Boolean(currentAccountId && row.id === currentAccountId)
    };
  });
}

async function queryPublicRooms(db, now) {
  const rows = await db.prepare(`
    SELECT code, expires_at, payload FROM rooms
    WHERE json_extract(payload, '$.visibility') = 'public' AND expires_at > ?
    ORDER BY expires_at DESC LIMIT 40
  `).bind(now).all();
  return rows.results.flatMap(row => {
    let room;
    try { room = JSON.parse(row.payload); } catch { return []; }
    if (!room || room.solo || room.visibility !== 'public') return [];
    if (effectiveRoomExpiry(room, row.expires_at) <= now || room.engine?.matchOver) return [];
    const live = room.seats?.some(seat => !seat.isBot && !seat.away && now - seat.lastSeenAt < disconnectMs);
    if (!live) return [];
    const humans = room.seats.filter(seat => !seat.isBot).length;
    const hostSeat = room.seats.find(seat => seat.uid === room.hostUid) || room.seats[0];
    const variant = dominoVariant(room.variant);
    return [{
      roomCode: room.roomCode,
      status: room.status === 'PLAYING' ? 'PLAYING' : 'LOBBY',
      variant,
      ...(variant === 'classic' ? { classicScoring: normalizeClassicScoring(room.classicScoring) } : {}),
      targetLimit: room.targetLimit,
      turnSeconds: room.turnSeconds,
      chatMode: room.chatMode === 'quick' ? 'quick' : 'open',
      players: humans,
      maxPlayers: room.seats.length,
      hostName: hostSeat?.name || '',
      canJoin: room.admission === 'open' && room.seats.some(seat => seat.isBot)
    }];
  });
}

async function handleLobby(request, env) {
  const db = env.DB;
  const now = Date.now();
  const account = await authenticatedAccount(request, db);
  if (request.method === 'GET') {
    const params = new URL(request.url).searchParams;
    const variant = dominoVariant(params.get('variant'));
    if (params.has('profile')) {
      const id = friendAccountId(params.get('profile'));
      const player = await queryRankedPlayer(db, id, variant, now);
      return json({ player: { ...player, mine: account?.id === id } });
    }
    const requestedSeason = params.get('season');
    const season = ['weekly', 'monthly'].includes(requestedSeason) ? requestedSeason : 'all';
    const [leaderboard, rooms, daily] = await Promise.all([
      queryGlobalLeaderboard(db, account?.id || null, now, variant, season),
      queryPublicRooms(db, now),
      queryDailyProgress(db, account?.id || null, now)
    ]);
    return json({ leaderboard, season, rooms, challenges: daily.items, dayKey: daily.dayKey });
  }
  check(request.method === 'POST', 405, 'الطلب غير صالح.');
  check(account, 401, 'سجّل دخولك الأول عشان تستلم مكافأة التحدي.');
  const body = await readBody(request);
  check(body.action === 'claimDaily', 400, 'الطلب غير صالح.');
  const challenge = dailyChallengeDefs.find(item => item.id === body.challengeId);
  check(challenge, 400, 'التحدي غير معروف.');
  const daily = await queryDailyProgress(db, account.id, now);
  const current = daily.items.find(item => item.id === challenge.id);
  check(current?.completed, 409, 'لسه ما كملتش التحدي ده النهاردة.');
  const owner = 'u_' + account.id;
  const receipt = 'daily:' + daily.dayKey + ':' + challenge.id;
  await db.prepare('INSERT OR IGNORE INTO cafe_ledger(owner, receipt, amount) VALUES (?, ?, ?)')
    .bind(owner, receipt, challenge.reward).run();
  const [updatedDaily, wallet] = await Promise.all([
    queryDailyProgress(db, account.id, now),
    cafeWallet(db, owner)
  ]);
  return json({ challenges: updatedDaily.items, dayKey: updatedDaily.dayKey, wallet });
}
