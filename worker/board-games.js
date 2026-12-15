function createBoardGames(Chess) {
  const positionKey = fen => fen.split(' ').slice(0, 4).join(' ');
  const side = turn => turn === 0 ? 1 : -1;
  const distance = (point, turn) => turn === 0 ? point + 1 : 24 - point;

  function start(kind) {
    const common = {kind, turn:0, winner:null, last:null};
    if (kind === 'chess') {
      const fen = new Chess().fen();
      return {...common, fen, log:[], positions:[positionKey(fen)]};
    }
    const points = Array(24).fill(0);
    if (kind === 'mahbousa') {
      points[23] = 15;
      points[0] = -15;
    } else {
      for (const [point, count] of [[23,2],[12,5],[7,3],[5,5]]) {
        points[point] = count;
        points[23-point] = -count;
      }
    }
    return {...common, points, pins:Array(24).fill(0), bar:[0,0], off:[0,0],
      opening:true, roll:[], dice:[], passed:false};
  }

  function chessMove(state, move) {
    const chess = new Chess(state.fen);
    const legal = chess.moves({verbose:true}).find(candidate =>
      candidate.from === move.from && candidate.to === move.to && candidate.promotion === move.promotion);
    if (!legal) return null;
    chess.move(legal);
    const fen = chess.fen();
    const key = positionKey(fen);
    const positions = fen.split(' ')[4] === '0' ? [key] : [...state.positions,key];
    const next = {...state, fen, positions, turn:1-state.turn, check:chess.isCheck(),
      log:[...state.log.slice(-99),legal.san], last:{from:legal.from,to:legal.to}};
    if (chess.isCheckmate()) return {...next, winner:state.turn, reason:'mate'};
    if (chess.isDraw() || positions.filter(p => p === key).length >= 3) {
      return {...next, winner:'draw', reason:chess.isStalemate() ? 'stalemate' : 'draw'};
    }
    return next;
  }

  function singleMoves(state, die) {
    const {turn, points, pins, bar, kind} = state;
    const sign = side(turn);
    function open(to) {
      const count = points[to] * sign;
      return count >= 0 || (count === -1 && (kind === 'regular' || !pins[to]));
    }
    if (bar[turn]) {
      const to = turn === 0 ? 24-die : die-1;
      return open(to) ? [{from:'bar',to,die}] : [];
    }
    let farthest = 0;
    const sources = [];
    for (let i = 0; i < 24; i++) {
      if (points[i]*sign > 0) sources.push(i);
      if (points[i]*sign > 0 || pins[i] === sign) farthest = Math.max(farthest, distance(i,turn));
    }
    const available = [];
    for (const from of sources) {
      const to = from - sign*die;
      if (to >= 0 && to < 24) {
        if (open(to)) available.push({from,to,die});
      } else if (farthest <= 6 && (distance(from,turn) === die || farthest === distance(from,turn))) {
        available.push({from,to:'off',die});
      }
    }
    return available;
  }

  function step(state, {from,to,die}) {
    const {turn,kind} = state;
    const points = state.points.slice();
    const pins = state.pins.slice();
    const bar = state.bar.slice();
    const off = state.off.slice();
    const dice = state.dice.slice();
    dice.splice(dice.indexOf(die),1);
    const sign = side(turn);
    if (from === 'bar') bar[turn]--;
    else {
      points[from] -= sign;
      if (!points[from] && pins[from]) {
        points[from] = pins[from];
        pins[from] = 0;
      }
    }
    if (to === 'off') off[turn]++;
    else {
      if (points[to] === -sign) {
        if (kind === 'regular') bar[1-turn]++;
        else pins[to] = -sign;
        points[to] = 0;
      }
      points[to] += sign;
    }
    return {...state, points, pins, bar, off, dice, last:{from,to,die}};
  }

  // Count the dice usable after each first move, stopping once all can be played.
  function maxUsage(state) {
    let best = 0;
    for (const die of new Set(state.dice)) {
      for (const move of singleMoves(state,die)) {
        best = Math.max(best,1+maxUsage(step(state,move)));
        if (best === state.dice.length) return best;
      }
    }
    return best;
  }

  function moves(state) {
    if (state.winner !== null) return [];
    if (state.kind === 'chess') return new Chess(state.fen).moves({verbose:true});
    const choices = [];
    let best = 0;
    for (const die of new Set(state.dice)) {
      for (const move of singleMoves(state,die)) {
        const count = 1 + maxUsage(step(state,move));
        if (count > best) {
          best = count;
          choices.length = 0;
        }
        if (count === best) choices.push(move);
      }
    }
    if (best !== 1) return choices;
    const high = Math.max(...choices.map(m => m.die));
    return choices.filter(m => m.die === high);
  }

  function randomDie() {
    let byte;
    do { byte = crypto.getRandomValues(new Uint8Array(1))[0]; } while (byte >= 252);
    return byte % 6 + 1;
  }

  function lockedBoard(state) {
    if (state.kind !== 'mahbousa') return false;
    return [0,1].every(turn => {
      const player = {...state,turn};
      for (let die = 1; die <= 6; die++) {
        if (singleMoves(player,die).length) return false;
      }
      return true;
    });
  }

  function play(state, move, die = randomDie) {
    if (!move || state.winner !== null) return null;
    if (state.kind === 'chess') return chessMove(state,move);
    if (move.roll === true) {
      if (state.dice.length) return null;
      const a = die();
      let b = die();
      while (state.opening && b === a) b = die();
      const turn = state.opening ? (a > b ? 0 : 1) : state.turn;
      const dice = a === b ? [a,a,a,a] : [a,b];
      const next = {...state,turn,opening:false,roll:[a,b],dice,passed:false,last:null};
      if (!moves(next).length) return {...next,turn:1-turn,dice:[],passed:true};
      return next;
    }
    const match = moves(state).find(m => m.from === move.from && m.to === move.to &&
      (move.die === undefined || move.die === m.die));
    if (!match) return null;
    const next = step(state,match);
    if (next.off[state.turn] === 15) return {...next,winner:state.turn,reason:'off',dice:[]};
    if (lockedBoard(next)) return {...next,winner:'draw',reason:'locked',dice:[]};
    if (!moves(next).length) return {...next,turn:1-state.turn,dice:[]};
    return next;
  }

  const values = {p:100,n:320,b:330,r:500,q:900,k:0};
  function chessScore(chess, move) {
    if (move.san.endsWith('#')) return 100000;
    const gain = (values[move.captured] || 0) + (move.promotion ? values[move.promotion]-100 : 0);
    const file = move.to.charCodeAt(0)-97;
    const center = 7 - Math.abs(file-3.5) - Math.abs(Number(move.to[1])-4.5);
    chess.move(move);
    let risk = 0;
    for (const reply of chess.moves({verbose:true})) {
      const loss = (values[reply.captured] || 0) + (reply.promotion ? values[reply.promotion]-100 : 0);
      const defended = chess.isAttacked(reply.to,move.color);
      risk = Math.max(risk,reply.san.endsWith('#') ? 100000 : loss - (defended ? values[reply.piece] : 0));
    }
    chess.undo();
    const castle = move.san.startsWith('O-O') ? 50 : 0;
    const develop = 'nb'.includes(move.piece) && '18'.includes(move.from[1]) ? 16 : 0;
    return gain - risk + center*4 + castle + develop + (move.san.endsWith('+') ? 10 : 0);
  }

  function checkerScore(state, move) {
    const sign = side(state.turn);
    let score = move.to === 'off' ? 15 : 0;
    if (state.points[move.to] === -sign) score += 12;
    if (state.points[move.to] === sign) score += 6;
    if (state.points[move.from] === sign*2) score -= 5;
    if (state.pins[move.from] && state.points[move.from] === sign) score -= 10;
    return score;
  }

  function bot(state) {
    if (state.winner !== null) return null;
    const chess = state.kind === 'chess' ? new Chess(state.fen) : null;
    if (!chess && !state.dice.length) return {roll:true};
    let best = -Infinity;
    let choice = null;
    for (const move of moves(state)) {
      const score = (chess ? chessScore(chess,move) : checkerScore(state,move)) + Math.random()*4;
      if (score > best) {
        choice = move;
        best = score;
      }
    }
    return choice;
  }
  return {start,moves,play,bot,board: state => new Chess(state.fen).board()};
}
