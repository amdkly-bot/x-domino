const walletSum = 'SELECT COALESCE(SUM(amount),0) FROM cafe_ledger WHERE owner = ?';

async function cafeWallet(db, uid) {
  const balance = await db.prepare('SELECT (' + walletSum + ') AS coins').bind(uid).first();
  const purchased = await db.prepare("SELECT receipt FROM cafe_ledger WHERE owner = ? AND receipt LIKE 'shop:%'").bind(uid).all();
  const style = await db.prepare('SELECT theme,skin FROM cafe_style WHERE owner = ?').bind(uid).first();
  return { coins: balance.coins, owned: purchased.results.map(row => row.receipt.slice(5)), theme: style?.theme || 'cafe', skin: style?.skin || 'ivory' };
}

async function handleCafe(request, env) {
  const { uid } = await roomPlayer(request, env.DB);
  if (request.method === 'POST') {
    const { item } = await readBody(request);
    check(typeof item === 'string' && Object.hasOwn(cafeItems,item), 400, 'اختيار غير متاح.');
    const { cost, group } = cafeItems[item];
    if (cost) {
      await env.DB.prepare('INSERT OR IGNORE INTO cafe_ledger(owner,receipt,amount) SELECT ?,?,? WHERE (' + walletSum + ') >= ?')
        .bind(uid,'shop:' + item,-cost,uid,cost).run();
      check(await env.DB.prepare('SELECT 1 FROM cafe_ledger WHERE owner=? AND receipt=?').bind(uid,'shop:'+item).first(),409,'رصيدك مش كفاية.');
    }
    await env.DB.prepare('INSERT INTO cafe_style(owner,' + group + ') VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET ' + group + '=excluded.' + group)
      .bind(uid,item).run();
  } else check(request.method === 'GET',405,'طلب غير متاح.');
  return json(await cafeWallet(env.DB,uid));
}

function addCafeRewards(statements, db, previous, room, revision, payload) {
  if (room.engine?.turnState !== 'ROUND_OVER' || previous.engine?.turnState === 'ROUND_OVER') return;
  room.seats.forEach((seat,index) => {
    if (!seat.uid || seat.isBot) return;
    const amount = cafeAwards(room.engine,index);
    if (amount) statements.push(db.prepare('INSERT OR IGNORE INTO cafe_ledger(owner,receipt,amount) SELECT ?,?,? FROM rooms WHERE code=? AND revision=? AND payload=?')
      .bind(seat.uid,'win:'+room.roundKey,amount,room.roomCode,revision,payload));
  });
}
