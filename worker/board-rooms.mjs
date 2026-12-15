function boardView(room, seat, revision) {
  return json({code:room.code, seat, revision, state:room.state, ready:room.players.length === 2});
}

async function handleBoardRoom(request, env, code) {
  check(['GET','POST'].includes(request.method),405,'طلب غير صالح.');
  const body = request.method === 'POST' ? await readBody(request) : null;
  const {uid} = await roomPlayer(request,env.DB);
  const now = Date.now();
  if (!code) {
    check(body?.action === 'create' && ['chess','regular','mahbousa'].includes(body.kind),400,'اختار اللعبة.');
    const wait = await reserveRoomCreation(request,env,uid,now);
    check(!wait,429,'استنى دقيقة قبل فتح غرفة جديدة.');
    const state = BoardGames.start(body.kind);
    for (let attempt = 0; attempt < 3; attempt++) {
      const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => alphabet[byte & 31]).join('');
      const room = {code:id, players:[uid], state};
      const result = await env.DB.prepare(
        'INSERT OR IGNORE INTO board_rooms(code,revision,expires_at,payload) VALUES (?,1,?,?)'
      ).bind(id,now+lobbyLifetime,JSON.stringify(room)).run();
      if (result.meta.changes) return boardView(room,0,1);
    }
    throw new RequestError(503,'جرّب تفتح الغرفة تاني.');
  }

  const row = await env.DB.prepare(
    'SELECT payload,revision FROM board_rooms WHERE code = ? AND expires_at > ?'
  ).bind(code,now).first();
  check(row,404,'كود الغرفة غير صحيح أو الغرفة انتهت.');
  const room = JSON.parse(row.payload);
  let seat = room.players.indexOf(uid);
  if (body?.action === 'join') {
    if (seat >= 0) return boardView(room,seat,row.revision);
    check(room.players.length === 1 && room.state.winner === null,409,'الغرفة مكتملة أو انتهت.');
    seat = room.players.push(uid)-1;
  } else {
    check(seat >= 0,403,'انضم للغرفة الأول.');
    if (!body) {
      if (new URL(request.url).searchParams.get('since') === String(row.revision)) return unchangedRoom();
      return boardView(room,seat,row.revision);
    }
    check(body.revision === row.revision && room.state.winner === null,409,'حالة اللعبة اتغيرت.');
    if (body.action === 'resign') {
      room.state.winner = 1-seat;
      room.state.reason = 'resign';
    } else {
      check(body.action === 'play',400,'طلب غير صالح.');
      check(room.players.length === 2 && room.state.turn === seat,409,'استنى دورك.');
      const next = BoardGames.play(room.state,body.move);
      check(next,400,'النقلة دي غير متاحة.');
      room.state = next;
    }
  }
  const expires = now + (room.state.winner === null ? lifetime : finishedLifetime);
  const saved = await env.DB.prepare(
    'UPDATE board_rooms SET revision = revision + 1, payload = ?, expires_at = ? WHERE code = ? AND revision = ?'
  ).bind(JSON.stringify(room),expires,code,row.revision).run();
  check(saved.meta.changes,409,'حالة اللعبة اتغيرت.');
  return boardView(room,seat,row.revision+1);
}
