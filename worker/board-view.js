function boardViewMarkup(state, selected, legal, flipped, promotion) {
  const chess = state.kind === 'chess';
  const mark = point => {
    if (selected === point) return ' chosen';
    if (legal.some(m => m.from === selected && m.to === point)) return ' target';
    if (legal.some(m => m.from === point)) return ' movable';
    return '';
  };
  const last = point => state.last && [state.last.from,state.last.to].includes(point) ? ' recent' : '';
  if (chess) {
    const names = {k:tr('ملك','King'), q:tr('وزير','Queen'), b:tr('فيل','Bishop'),
      n:tr('حصان','Knight'), r:tr('طابية','Rook'), p:tr('عسكري','Pawn')};
    const tiles = BoardGames.board(state).flat();
    if (flipped) tiles.reverse();
    const squares = tiles.map((piece,i) => {
      const index = flipped ? 63-i : i;
      const file = 'abcdefgh'[index%8];
      const rank = 8 - Math.floor(index/8);
      const id = file + rank;
      const dark = (index%8 + rank)%2;
      const check = piece?.type === 'k' && state.check && piece.color === (state.turn ? 'b' : 'w');
      const label = piece ? (piece.color==='w'?tr('أبيض','White'):tr('أسود','Black'))+' '+names[piece.type] : '';
      return `<button class="ch-square ${dark?'dark':''}${mark(id)}${last(id)}${check?' checked':''}"
        data-square="${id}" aria-label="${id} ${label}">
        ${i%8===0?`<small>${rank}</small>`:''}${i>=56?`<small class="file">${file}</small>`:''}
        ${piece ? chessPiece(piece.type,piece.color) : ''}</button>`;
    }).join('');
    const picker = promotion ? `<div class="ch-promotion"><b>${tr('رقّي العسكري','Promote pawn')}</b>
      ${promotion.map(m=>`<button data-promote="${m.promotion}" aria-label="${names[m.promotion]}">${chessPiece(m.promotion,m.color)}</button>`).join('')}
      <button data-action="cancel">×</button></div>` : '';
    return `<div class="ch-frame"><div class="ch-grid" dir="ltr">${squares}</div>${picker}</div>`;
  }

  function pointButton(index) {
    const point = flipped ? 23-index : index;
    const count = state.points[point];
    const pin = state.pins[point];
    const token = value => `<i class="counter ${value>0?'pearl':'ebony'}"></i>`;
    const visible = Math.min(Math.abs(count),pin?4:5);
    const stack = (pin?token(pin):'') + token(count).repeat(visible);
    const number = Math.abs(count)>visible ? `<b>${Math.abs(count)}</b>` : '';
    const label = count>0 ? tr('أبيض','White') : tr('أسود','Black');
    return `<button class="bg-point${mark(point)}${last(point)}" data-square="${point}"
      aria-label="${point+1} ${count?label+' '+Math.abs(count):''} ${pin?tr('محبوس','Pinned'):''}">
      <span class="bg-stack ${pin?'pinned':''}">${stack}${number}</span><small>${point+1}</small></button>`;
  }
  const row = (start, delta) => Array.from({length:12},(_,i)=>pointButton(start+i*delta)).join('');
  const center = [flipped?0:1,flipped?1:0].map(seat =>
    `<span class="${seat?'ebony':'pearl'}">${state.bar[seat]||''}</span>`).join('');
  return `<div class="bg-frame" dir="ltr">
    <div class="bg-row">${row(12,1)}</div><div class="bg-row lower">${row(11,-1)}</div>
    <button class="bg-bar${mark('bar')}" data-square="bar" aria-label="${tr('دخول حجر','Re-enter checker')}">${center}</button>
    </div>`;
}

function chessPiece(type,color) {
  const base = '<path d="M12 48H52L56 55Q56 58 53 58H11Q8 58 8 55Z"/><path d="M15 43H49L52 48H12Z"/>';
  const stem = '<path d="M22 27Q23 39 16 43H48Q41 39 42 27Z"/><rect x="18" y="25" width="28" height="5" rx="2"/>';
  const shapes = {
    p:'<path d="M22 46Q29 34 26 28A10 10 0 1 1 38 28Q35 34 42 46Z"/><rect x="21" y="27" width="22" height="4" rx="2"/><path d="M19 44H45L51 54Q52 58 49 58H15Q12 58 13 54Z"/>',
    r:base+'<path d="M20 23H44L46 43H18Z"/><path d="M12 11H20V18H28V11H36V18H44V11H52V22L45 27H19L12 22Z"/><path d="M13 22H51"/>',
    k:base+stem+'<path d="M29 18V11H24V6H29V2H35V6H40V11H35V18Z"/><path d="M18 26C1 15 17 7 32 19C47 7 63 15 46 26Z"/><path d="M32 19V26"/>',
    b:base+stem+'<path d="M20 25Q13 18 32 6Q51 18 44 25Z"/><path d="M25 11L34 21"/><circle cx="32" cy="6" r="3"/>',
    q:base+stem+'<path d="M17 26L8 11L22 20L21 7L32 20L43 7L42 20L56 11L47 26Z"/>'+[[8,11],[21,7],[43,7],[56,11]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="3"/>`).join(''),
    n:base+'<path d="M17 43C18 36 32 32 31 23L19 31Q9 34 8 26L19 13L17 5L26 10L32 4L34 10Q50 13 50 43Z"/><path d="M34 10Q46 20 44 39M10 26L14 25"/><circle cx="23" cy="17" r="1.6" class="eye"/>'
  };
  return `<svg class="ch-piece ${color}" viewBox="0 0 64 64" aria-hidden="true" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round">${shapes[type]}</svg>`;
}

function diceMarkup(state) {
  const pips = [[],[4],[0,8],[0,4,8],[0,2,6,8],[0,2,4,6,8],[0,2,3,5,6,8]];
  const dice = state.dice.length ? state.dice : state.roll;
  return `<div class="bg-dice ${state.dice.length?'':'spent'}">${dice.map(value =>
    `<span aria-label="${value}" class="bg-die">${pips[value].map(i =>
      `<i style="grid-area:${Math.floor(i/3)+1}/${i%3+1}"></i>`).join('')}</span>`).join('')}</div>`;
}
