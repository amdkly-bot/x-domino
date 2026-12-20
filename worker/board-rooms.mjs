const boardTurnPresets = Object.freeze({
  chess: [30, 60, 120],
  regular: [20, 30, 45],
  mahbousa: [20, 30, 45]
});
const boardWinCoins = 15;

function boardKeysEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

function boardTurnSeconds(kind, value) {
  const options = boardTurnPresets[kind] || boardTurnPresets.regular;
  return options.includes(Number(value)) ? Number(value) : options[1];
}

function boardProfile(body, { uid, account }) {
  if (account) return { name: account.nickname, avatar: account.avatar || 'moallem', registered: true };
  const raw = typeof body?.name === 'string' ? body.name.trim().slice(0, 24) : '';
  const avatar = typeof body?.charId === 'string' && avatars.has(body.charId) ? body.charId : 'moallem';
  return { name: raw || 'ضيف القهوة', avatar, registered: false };
}

function boardSeriesForView(room) {
  if (!room.series || room.players.length < 2) return [0, 0];
  return [room.series[room.players[0]] || 0, room.series[room.players[1]] || 0];
}

function boardView(room, seat, revision, { now = Date.now(), spectator = false } = {}) {
  const ready = room.players.length === 2;
  const profiles = room.profiles || room.players.map((_, idx) => ({ name: idx ? 'اللاعب ٢' : 'اللاعب ١', avatar: 'moallem', registered: false }));
  const turnInMs = ready && room.state.winner === null && room.turnDueAt ? Math.max(0, room.turnDueAt - now) : null;
  const rematchVotes = Array.isArray(room.rematch) ? room.rematch : [];
  const lastReward = !spectator && seat >= 0 && room.lastReward?.seat === seat && room.lastReward?.round === (room.roundNumber || 1)
    ? room.lastReward.amount : 0;
  return json({
    code: room.code,
    seat: spectator ? null : seat,
    spectator,
    revision,
    state: room.state,
    ready,
    profiles,
    series: boardSeriesForView(room),
    roundNumber: room.roundNumber || 1,
    turnSeconds: room.turnSeconds || boardTurnSeconds(room.state.kind),
    turnInMs,
    serverNow: now,
    rematchRequested: rematchVotes.includes(seat),
    opponentRematch: rematchVotes.includes(1 - seat),
    watchKey: spectator ? undefined : (room.watchKey || null),
    reward: lastReward
  });
}

function recordBoardResult(statements, db, room, now) {
  const winner = room.state.winner;
  if (winner !== 0 && winner !== 1) return;
  const winnerUid = room.players[winner];
  if (!winnerUid) return;
  room.series = room.series || {};
  room.series[winnerUid] = (room.series[winnerUid] || 0) + 1;
  // Require a real completed game (or at least 2 actions before resign/timeout) and a signed-in account.
  const naturalEnd = room.state.reason === 'mate' || room.state.reason === 'off';
  const eligible = winnerUid.startsWith('u_') && (naturalEnd || (room.moves || 0) >= 2);
  if (!eligible) return;
  const receipt = 'boardwin:' + room.code + ':' + (room.roundNumber || 1);
  room.lastReward = { seat: winner, round: room.roundNumber || 1, amount: boardWinCoins };
  statements.push(db.prepare('INSERT OR IGNORE INTO cafe_ledger(owner,receipt,amount) VALUES (?,?,?)')
    .bind(winnerUid, receipt, boardWinCoins));
}

async function handleBoardRoom(request, env, code, context) {
  check(['GET','POST'].includes(request.method),405,'طلب غير صالح.');
  const url = new URL(request.url);
  const body = request.method === 'POST' ? await readBody(request) : null;
  const watchParam = url.searchParams.get('watch');
  const isWatchGet = request.method === 'GET' && Boolean(watchParam) && Boolean(code);
  const identity = isWatchGet ? { uid: null, account: null } : await roomPlayer(request,env.DB);
  const { uid } = identity;
  const now = Date.now();
  if (!code) {
    check(body?.action === 'create' && ['chess','regular','mahbousa'].includes(body.kind),400,'اختار اللعبة.');
    const wait = await reserveRoomCreation(request,env,uid,now);
    check(!wait,429,'استنى دقيقة قبل فتح غرفة جديدة.');
    const state = BoardGames.start(body.kind);
    const turnSeconds = boardTurnSeconds(body.kind, body.turnSeconds);
    const hostProfile = boardProfile(body, identity);
    for (let attempt = 0; attempt < 3; attempt++) {
      const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => alphabet[byte & 31]).join('');
      const room = {
        code: id,
        players: [uid],
        profiles: [hostProfile],
        state,
        turnSeconds,
        turnDueAt: null,
        roundNumber: 1,
        moves: 0,
        series: {},
        rematch: [],
        watchKey: randomHex(12),
        lastReward: null
      };
      const result = await env.DB.prepare(
        'INSERT OR IGNORE INTO board_rooms(code,revision,expires_at,payload) VALUES (?,1,?,?)'
      ).bind(id,now+lobbyLifetime,JSON.stringify(room)).run();
      if (result.meta.changes) return boardView(room,0,1,{now});
    }
    throw new RequestError(503,'جرّب تفتح الغرفة تاني.');
  }

  const row = await env.DB.prepare(
    'SELECT payload,revision FROM board_rooms WHERE code = ? AND expires_at > ?'
  ).bind(code,now).first();
  check(row,404,'كود الغرفة غير صحيح أو الغرفة انتهت.');
  const room = JSON.parse(row.payload);
  room.profiles = room.profiles || room.players.map((_, idx) => ({ name: idx ? 'اللاعب ٢' : 'اللاعب ١', avatar: 'moallem', registered: false }));
  room.turnSeconds = room.turnSeconds || boardTurnSeconds(room.state.kind);
  room.roundNumber = room.roundNumber || 1;
  room.moves = room.moves || 0;
  room.rematch = Array.isArray(room.rematch) ? room.rematch : [];

  const statements = [];
  let timedOut = false;
  if (room.players.length === 2 && room.state.winner === null && room.turnDueAt && now >= room.turnDueAt) {
    room.state.winner = 1 - room.state.turn;
    room.state.reason = 'timeout';
    room.turnDueAt = null;
    recordBoardResult(statements, env.DB, room, now);
    timedOut = true;
  }

  if (isWatchGet) {
    check(room.watchKey && boardKeysEqual(watchParam, room.watchKey), 403, 'رابط المشاهدة غير صالح.');
    if (timedOut) {
      const expires = now + finishedLifetime;
      statements.unshift(env.DB.prepare(
        'UPDATE board_rooms SET revision = revision + 1, payload = ?, expires_at = ? WHERE code = ? AND revision = ?'
      ).bind(JSON.stringify(room), expires, code, row.revision));
      const res = await env.DB.batch(statements);
      if (res[0].meta.changes) {
        notifyRoomHub(env, context, 'board', code, row.revision + 1);
        return boardView(room, null, row.revision + 1, { now, spectator: true });
      }
    }
    if (!timedOut && url.searchParams.get('since') === String(row.revision)) return unchangedRoom();
    return boardView(room, null, row.revision, { now, spectator: true });
  }

  let seat = room.players.indexOf(uid);
  if (body?.action === 'join') {
    if (seat >= 0) {
      const refreshed = boardProfile(body, identity);
      const changed = (identity.account && (room.profiles[seat]?.name !== refreshed.name || room.profiles[seat]?.avatar !== refreshed.avatar));
      if (!changed && !timedOut) return boardView(room,seat,row.revision,{now});
      if (changed) room.profiles[seat] = refreshed;
    } else {
      check(room.players.length === 1 && room.state.winner === null,409,'الغرفة مكتملة أو انتهت.');
      seat = room.players.push(uid)-1;
      room.profiles.push(boardProfile(body, identity));
      room.turnDueAt = now + room.turnSeconds * 1000;
    }
  } else {
    check(seat >= 0,403,'انضم للغرفة الأول.');
    if (!body) {
      if (timedOut) {
        const expires = now + finishedLifetime;
        statements.unshift(env.DB.prepare(
          'UPDATE board_rooms SET revision = revision + 1, payload = ?, expires_at = ? WHERE code = ? AND revision = ?'
        ).bind(JSON.stringify(room), expires, code, row.revision));
        const res = await env.DB.batch(statements);
        if (res[0].meta.changes) {
          notifyRoomHub(env, context, 'board', code, row.revision + 1);
          return boardView(room, seat, row.revision + 1, { now });
        }
      }
      if (url.searchParams.get('since') === String(row.revision)) return unchangedRoom();
      return boardView(room,seat,row.revision,{now});
    }
    if (timedOut) {
      const expires = now + finishedLifetime;
      statements.unshift(env.DB.prepare(
        'UPDATE board_rooms SET revision = revision + 1, payload = ?, expires_at = ? WHERE code = ? AND revision = ?'
      ).bind(JSON.stringify(room), expires, code, row.revision));
      const res = await env.DB.batch(statements);
      check(res[0].meta.changes, 409, 'حالة اللعبة اتغيرت.');
      notifyRoomHub(env, context, 'board', code, row.revision + 1);
      return boardView(room, seat, row.revision + 1, { now });
    }
    check(body.revision === row.revision,409,'حالة اللعبة اتغيرت.');
    if (body.action === 'rematch') {
      check(room.state.winner !== null && room.players.length === 2, 409, 'استنى نهاية المباراة الأول.');
      if (!room.rematch.includes(seat)) room.rematch.push(seat);
      if (room.rematch.length >= 2) {
        room.players.reverse();
        room.profiles.reverse();
        room.state = BoardGames.start(room.state.kind);
        room.roundNumber += 1;
        room.moves = 0;
        room.rematch = [];
        room.lastReward = null;
        room.turnDueAt = now + room.turnSeconds * 1000;
        seat = room.players.indexOf(uid);
      }
    } else {
      check(room.state.winner === null,409,'حالة اللعبة اتغيرت.');
      if (body.action === 'resign') {
        room.state.winner = 1-seat;
        room.state.reason = 'resign';
        room.turnDueAt = null;
        recordBoardResult(statements, env.DB, room, now);
      } else {
        check(body.action === 'play',400,'طلب غير صالح.');
        check(room.players.length === 2 && room.state.turn === seat,409,'استنى دورك.');
        const next = BoardGames.play(room.state,body.move);
        check(next,400,'النقلة دي غير متاحة.');
        room.state = next;
        room.moves += 1;
        if (room.state.winner !== null) {
          room.turnDueAt = null;
          recordBoardResult(statements, env.DB, room, now);
        } else {
          room.turnDueAt = now + room.turnSeconds * 1000;
        }
      }
    }
  }
  const expires = now + (room.state.winner === null ? lifetime : finishedLifetime);
  statements.unshift(env.DB.prepare(
    'UPDATE board_rooms SET revision = revision + 1, payload = ?, expires_at = ? WHERE code = ? AND revision = ?'
  ).bind(JSON.stringify(room),expires,code,row.revision));
  const saved = await env.DB.batch(statements);
  check(saved[0].meta.changes,409,'حالة اللعبة اتغيرت.');
  notifyRoomHub(env, context, 'board', code, row.revision + 1);
  return boardView(room,seat,row.revision+1,{now});
}
