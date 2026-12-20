const dailyCoreChallenges = Object.freeze([
  { id: 'play_1', metric: 'matches', target: 1, reward: 10, kind: 'daily' },
  { id: 'points_15', metric: 'points', target: 15, reward: 25, kind: 'daily' }
]);
const dailyMatchRotation = Object.freeze([
  { id: 'win_1', metric: 'wins', target: 1, reward: 20, kind: 'daily' },
  { id: 'play_3', metric: 'matches', target: 3, reward: 30, kind: 'daily' },
  { id: 'online_1', metric: 'onlineMatches', target: 1, reward: 25, kind: 'daily' }
]);
const dailyModeRotation = Object.freeze([
  { id: 'mode_classic', metric: 'classicMatches', target: 1, reward: 20, kind: 'daily' },
  { id: 'mode_x', metric: 'xMatches', target: 1, reward: 20, kind: 'daily' },
  { id: 'mode_fives', metric: 'fivesMatches', target: 1, reward: 20, kind: 'daily' }
]);
const dailySkillRotation = Object.freeze([
  { id: 'skill_x_finish', metric: 'x_finish', target: 1, reward: 35, kind: 'skill' },
  { id: 'skill_block_win', metric: 'block_win', target: 1, reward: 35, kind: 'skill' },
  { id: 'skill_clean_x', metric: 'clean_x', target: 1, reward: 40, kind: 'skill' }
]);
const dailyChestDef = Object.freeze({ id: 'daily_chest', target: 4, reward: 40 });
const dailyStreakRewards = Object.freeze([5, 10, 15, 20, 25, 35, 50]);
const ratingTiers = Object.freeze([
  { id: 'king', min: 1550, icon: '👑', ar: 'ملك الترابيزة', en: 'Table King' },
  { id: 'pasha', min: 1400, icon: '💎', ar: 'باشا', en: 'Pasha' },
  { id: 'osta', min: 1250, icon: '🔥', ar: 'أسطى', en: 'Osta' },
  { id: 'master', min: 1100, icon: '🎯', ar: 'معلم', en: 'Master' },
  { id: 'regular', min: 950, icon: '☕', ar: 'هاوي', en: 'Regular' },
  { id: 'rookie', min: 0, icon: '🪵', ar: 'مبتدئ', en: 'Rookie' }
]);

function ratingTier(rating = 1000) {
  const value = Number.isFinite(rating) ? rating : 1000;
  return ratingTiers.find(tier => value >= tier.min) || ratingTiers[ratingTiers.length - 1];
}

function utcYesterdayKey(now) {
  const { dayStart } = utcDayBounds(now);
  return new Date(dayStart - 86400000).toISOString().slice(0, 10);
}

async function queryDailyStreak(db, accountId, now) {
  const { dayKey } = utcDayBounds(now);
  if (!accountId) {
    return {
      dayKey,
      streakDay: 0,
      nextDay: 1,
      nextReward: dailyStreakRewards[0],
      claimedToday: false,
      rewards: dailyStreakRewards
    };
  }
  const owner = 'u_' + accountId;
  const [row, claim] = await Promise.all([
    db.prepare('SELECT current_day AS currentDay, last_day_key AS lastDayKey FROM login_streaks WHERE account_id = ?').bind(accountId).first(),
    db.prepare('SELECT 1 AS ok FROM cafe_ledger WHERE owner = ? AND receipt = ?').bind(owner, 'streak:' + dayKey).first()
  ]);
  const claimedToday = Boolean(claim?.ok);
  const yesterdayKey = utcYesterdayKey(now);
  let streakDay = 0;
  if (row) {
    if (row.lastDayKey === dayKey || row.lastDayKey === yesterdayKey) streakDay = row.currentDay || 0;
  }
  const nextDay = claimedToday ? streakDay : ((streakDay % 7) + 1);
  return {
    dayKey,
    streakDay,
    nextDay,
    nextReward: dailyStreakRewards[nextDay - 1],
    claimedToday,
    rewards: dailyStreakRewards
  };
}

function utcDayBounds(now) {
  const date = new Date(now);
  const dayKey = date.toISOString().slice(0, 10);
  const dayStart = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const dayNumber = Math.floor(dayStart / 86400000);
  return { dayKey, dayStart, resetsAt: dayStart + 86400000, dayNumber };
}

function dailyChallengesForDay(dayNumber) {
  return [
    ...dailyCoreChallenges,
    dailyMatchRotation[dayNumber % dailyMatchRotation.length],
    dailyModeRotation[dayNumber % dailyModeRotation.length],
    dailySkillRotation[dayNumber % dailySkillRotation.length]
  ];
}

async function queryDailyProgress(db, accountId, now) {
  const { dayKey, dayStart, resetsAt, dayNumber } = utcDayBounds(now);
  const defs = dailyChallengesForDay(dayNumber);
  if (!accountId) {
    return {
      dayKey,
      resetsAt,
      items: defs.map(def => ({
        id: def.id,
        kind: def.kind,
        progress: 0,
        target: def.target,
        reward: def.reward,
        completed: false,
        claimed: false
      })),
      chest: {
        id: dailyChestDef.id,
        progress: 0,
        target: dailyChestDef.target,
        reward: dailyChestDef.reward,
        completed: false,
        claimed: false
      }
    };
  }
  const owner = 'u_' + accountId;
  const [statsRow, skillRows, claims] = await Promise.all([
    db.prepare(`
      SELECT COUNT(*) AS matches,
        COALESCE(SUM(r.place = 1), 0) AS wins,
        COALESCE(SUM(CASE WHEN d.mode = 'online' AND d.ranked = 1 THEN r.level_points ELSE 0 END), 0) AS points,
        COALESCE(SUM(d.mode = 'online' AND d.ranked = 1), 0) AS onlineMatches,
        COALESCE(SUM(r.variant = 'x'), 0) AS xMatches,
        COALESCE(SUM(r.variant = 'classic'), 0) AS classicMatches,
        COALESCE(SUM(r.variant = 'fives'), 0) AS fivesMatches
      FROM match_results r
      JOIN match_details d USING(account_id, match_id)
      WHERE r.account_id = ? AND r.finished_at >= ? AND r.finished_at < ?
    `).bind(accountId, dayStart, resetsAt).first(),
    db.prepare(`
      SELECT skill, COUNT(*) AS count FROM daily_skill_events
      WHERE account_id = ? AND day_key = ?
      GROUP BY skill
    `).bind(accountId, dayKey).all(),
    db.prepare(`
      SELECT receipt FROM cafe_ledger WHERE owner = ? AND receipt LIKE ?
    `).bind(owner, 'daily:' + dayKey + ':%').all()
  ]);
  const claimedSet = new Set(claims.results.map(row => row.receipt));
  const skillCounts = Object.fromEntries(skillRows.results.map(row => [row.skill, row.count || 0]));
  const metrics = {
    matches: statsRow?.matches || 0,
    wins: statsRow?.wins || 0,
    points: statsRow?.points || 0,
    onlineMatches: statsRow?.onlineMatches || 0,
    xMatches: statsRow?.xMatches || 0,
    classicMatches: statsRow?.classicMatches || 0,
    fivesMatches: statsRow?.fivesMatches || 0,
    x_finish: skillCounts.x_finish || 0,
    block_win: skillCounts.block_win || 0,
    clean_x: skillCounts.clean_x || 0
  };
  const items = defs.map(def => {
    const value = metrics[def.metric] || 0;
    const claimed = claimedSet.has('daily:' + dayKey + ':' + def.id);
    const completed = claimed || value >= def.target;
    return {
      id: def.id,
      kind: def.kind,
      progress: claimed ? def.target : Math.min(value, def.target),
      rawProgress: value,
      target: def.target,
      reward: def.reward,
      completed,
      claimed
    };
  });
  const completedCount = items.filter(item => item.completed).length;
  const chestClaimed = claimedSet.has('daily:' + dayKey + ':' + dailyChestDef.id);
  const chestCompleted = chestClaimed || completedCount >= dailyChestDef.target;
  return {
    dayKey,
    resetsAt,
    items,
    chest: {
      id: dailyChestDef.id,
      progress: chestClaimed ? dailyChestDef.target : Math.min(completedCount, dailyChestDef.target),
      target: dailyChestDef.target,
      reward: dailyChestDef.reward,
      completed: chestCompleted,
      claimed: chestClaimed
    }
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
    SELECT a.nickname, a.avatar, COUNT(*) AS matches, SUM(r.place = 1) AS wins, SUM(r.level_points) AS levelPoints,
      COALESCE(pr.rating, 1000) AS rating, COALESCE(pr.peak_rating, 1000) AS peakRating
    FROM accounts a JOIN match_results r ON r.account_id = a.id
    JOIN match_details d ON d.account_id = r.account_id AND d.match_id = r.match_id
      AND d.mode = 'online' AND d.ranked = 1
    LEFT JOIN player_ratings pr ON pr.account_id = a.id AND pr.variant = r.variant
    WHERE a.id = ? AND r.variant = ? AND r.finished_at <= ?
    GROUP BY a.id
  `).bind(id, variant, now).first();
  check(player, 404, 'اللاعب مش موجود في ترتيب اللعبة دي.');
  return { ...player, tier: ratingTier(player.rating) };
}

async function queryGlobalLeaderboard(db, currentAccountId, now, variant, season) {
  const rows = await db.prepare(`
    SELECT a.id, a.nickname, a.avatar,
      COUNT(r.match_id) AS matches,
      COALESCE(SUM(r.place = 1), 0) AS wins,
      COALESCE(SUM(r.level_points), 0) AS levelPoints,
      COALESCE(pr.rating, 1000) AS rating,
      p.seen_at AS seenAt,
      p.playing AS playing
    FROM accounts a
    JOIN match_results r ON r.account_id = a.id AND r.variant = ?
    JOIN match_details d ON d.account_id = r.account_id AND d.match_id = r.match_id
      AND d.mode = 'online' AND d.ranked = 1
    LEFT JOIN player_ratings pr ON pr.account_id = a.id AND pr.variant = r.variant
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
      rating: row.rating,
      tier: ratingTier(row.rating),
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
    const [leaderboard, rooms, daily, dailyStreak] = await Promise.all([
      queryGlobalLeaderboard(db, account?.id || null, now, variant, season),
      queryPublicRooms(db, now),
      queryDailyProgress(db, account?.id || null, now),
      queryDailyStreak(db, account?.id || null, now)
    ]);
    return json({
      leaderboard, season, rooms,
      challenges: daily.items,
      dailyChest: daily.chest,
      dailyStreak,
      dayKey: daily.dayKey,
      resetsAt: daily.resetsAt
    });
  }
  check(request.method === 'POST', 405, 'الطلب غير صالح.');
  check(account, 401, 'سجّل دخولك الأول عشان تستلم مكافأة التحدي.');
  const body = await readBody(request);
  const owner = 'u_' + account.id;
  if (body.action === 'claimStreak') {
    const streak = await queryDailyStreak(db, account.id, now);
    check(!streak.claimedToday, 409, 'استلمت مكافأة الدخول اليومي النهاردة بالفعل.');
    const reward = streak.nextReward;
    const receipt = 'streak:' + streak.dayKey;
    const [, inserted] = await db.batch([
      db.prepare(`
        INSERT INTO login_streaks(account_id, current_day, last_day_key, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(account_id) DO UPDATE SET current_day = excluded.current_day, last_day_key = excluded.last_day_key, updated_at = excluded.updated_at
        WHERE login_streaks.last_day_key <> excluded.last_day_key
      `).bind(account.id, streak.nextDay, streak.dayKey, now),
      db.prepare('INSERT OR IGNORE INTO cafe_ledger(owner, receipt, amount) VALUES (?, ?, ?)')
        .bind(owner, receipt, reward)
    ]);
    const claimedCoins = inserted.meta.changes ? reward : 0;
    const [updatedStreak, wallet] = await Promise.all([
      queryDailyStreak(db, account.id, now),
      cafeWallet(db, owner, account)
    ]);
    return json({ dailyStreak: updatedStreak, claimedCoins, wallet });
  }
  check(body.action === 'claimDaily' || body.action === 'claimAllDaily', 400, 'الطلب غير صالح.');
  const daily = await queryDailyProgress(db, account.id, now);
  let claimedCoins = 0;

  if (body.action === 'claimAllDaily') {
    const claimable = [
      ...daily.items.filter(item => item.completed && !item.claimed),
      ...(daily.chest.completed && !daily.chest.claimed ? [daily.chest] : [])
    ];
    check(claimable.length > 0, 409, 'مفيش مكافآت جاهزة للاستلام دلوقتي.');
    await db.batch(claimable.map(entry =>
      db.prepare('INSERT OR IGNORE INTO cafe_ledger(owner, receipt, amount) VALUES (?, ?, ?)')
        .bind(owner, 'daily:' + daily.dayKey + ':' + entry.id, entry.reward)
    ));
    claimedCoins = claimable.reduce((sum, entry) => sum + entry.reward, 0);
  } else {
    const targetEntry = body.challengeId === dailyChestDef.id
      ? daily.chest
      : daily.items.find(item => item.id === body.challengeId);
    check(targetEntry, 400, 'التحدي غير معروف.');
    check(targetEntry.completed, 409, 'لسه ما كملتش التحدي ده النهاردة.');
    const receipt = 'daily:' + daily.dayKey + ':' + targetEntry.id;
    const inserted = await db.prepare('INSERT OR IGNORE INTO cafe_ledger(owner, receipt, amount) VALUES (?, ?, ?)')
      .bind(owner, receipt, targetEntry.reward).run();
    if (inserted.meta.changes) claimedCoins = targetEntry.reward;
  }

  const [updatedDaily, wallet] = await Promise.all([
    queryDailyProgress(db, account.id, now),
    cafeWallet(db, owner, account)
  ]);
  return json({
    challenges: updatedDaily.items,
    dailyChest: updatedDaily.chest,
    dayKey: updatedDaily.dayKey,
    resetsAt: updatedDaily.resetsAt,
    claimedCoins,
    wallet
  });
}
