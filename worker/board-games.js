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

  const values = {p:100,n:320,b:330,r:500,q:900,k:20000};
  const pst = {
    p: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5, 0,0,0,22,22,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
    n: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
    b: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
    r: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
    q: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
    k: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20]
  };
  const kingEndPst = [-50,-40,-30,-20,-20,-30,-40,-50, -30,-20,-10,0,0,-10,-20,-30, -30,-10,20,30,30,20,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,20,30,30,20,-10,-30, -30,-30,0,0,0,0,-30,-30, -50,-30,-30,-30,-30,-30,-30,-50];

  function evaluateChess(chess) {
    const board = chess.board();
    let score = 0;
    let wBishops = 0;
    let bBishops = 0;
    let materialNoKing = 0;
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const piece = board[r][f];
        if (!piece) continue;
        if (piece.type !== 'k') materialNoKing += values[piece.type];
        if (piece.type === 'b') piece.color === 'w' ? wBishops++ : bBishops++;
      }
    }
    const endgame = materialNoKing <= 2400;
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const piece = board[r][f];
        if (!piece) continue;
        const idx = piece.color === 'w' ? r * 8 + f : (7 - r) * 8 + f;
        const table = piece.type === 'k' && endgame ? kingEndPst : pst[piece.type];
        const value = values[piece.type] + (table ? table[idx] : 0);
        score += piece.color === 'w' ? value : -value;
      }
    }
    if (wBishops >= 2) score += 28;
    if (bBishops >= 2) score -= 28;
    return chess.turn() === 'w' ? score : -score;
  }

  function orderMoves(list) {
    return list.sort((a, b) => {
      const sa = (a.captured ? values[a.captured] * 10 - values[a.piece] : 0) +
        (a.promotion ? values[a.promotion] * 8 : 0) +
        (a.san.endsWith('#') ? 100000 : a.san.endsWith('+') ? 250 : 0) +
        (a.san.startsWith('O-O') ? 120 : 0);
      const sb = (b.captured ? values[b.captured] * 10 - values[b.piece] : 0) +
        (b.promotion ? values[b.promotion] * 8 : 0) +
        (b.san.endsWith('#') ? 100000 : b.san.endsWith('+') ? 250 : 0) +
        (b.san.startsWith('O-O') ? 120 : 0);
      return sb - sa;
    });
  }

  function quiesce(chess, alpha, beta, depth, budget) {
    budget.nodes++;
    const standPat = evaluateChess(chess);
    if (standPat >= beta) return beta;
    if (standPat > alpha) alpha = standPat;
    if (depth <= 0 || budget.nodes >= budget.limit || Date.now() >= budget.deadline) return alpha;
    const captures = orderMoves(chess.moves({verbose:true}).filter(m => m.captured || m.promotion));
    for (const move of captures) {
      if (budget.nodes >= budget.limit || Date.now() >= budget.deadline) break;
      chess.move(move);
      const score = -quiesce(chess, -beta, -alpha, depth - 1, budget);
      chess.undo();
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  function negamax(chess, depth, alpha, beta, ply, budget, useQuiesce) {
    budget.nodes++;
    if (chess.isCheckmate()) return -90000 + ply;
    if (chess.isDraw()) return 0;
    if (depth <= 0 || budget.nodes >= budget.limit || Date.now() >= budget.deadline) {
      return useQuiesce ? quiesce(chess, alpha, beta, 1, budget) : evaluateChess(chess);
    }
    const legal = orderMoves(chess.moves({verbose:true}));
    if (!legal.length) return 0;
    for (const move of legal) {
      if (budget.nodes >= budget.limit || Date.now() >= budget.deadline) break;
      chess.move(move);
      const score = -negamax(chess, depth - 1, -beta, -alpha, ply + 1, budget, useQuiesce);
      chess.undo();
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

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

  function chooseChessMove(chess, level) {
    const legal = orderMoves(chess.moves({verbose:true}));
    if (legal.length <= 1) return legal[0] ?? null;
    if (level === 'easy') {
      return legal.reduce((best, move) => {
        const s = chessScore(chess, move) + Math.random() * 45;
        return s > best.score ? { move, score: s } : best;
      }, { move: legal[0], score: -Infinity }).move;
    }
    const isPro = level === 'professional';
    const maxDepth = isPro ? 3 : 2;
    const deadline = Date.now() + (isPro ? 190 : 85);
    const budget = { nodes: 0, limit: isPro ? 1600 : 500, deadline };
    let bestMove = legal[0];
    for (const move of legal) if (move.san.endsWith('#')) return move;

    // Iterative deepening keeps the UI responsive and searches the previous best move first.
    for (let depth = 1; depth <= maxDepth; depth++) {
      const ordered = bestMove === legal[0] ? legal : [bestMove, ...legal.filter(m => m !== bestMove)];
      let iterBest = ordered[0];
      let iterScore = -Infinity;
      let alpha = -Infinity;
      let completed = true;
      for (const move of ordered) {
        if (depth > 1 && (budget.nodes >= budget.limit || Date.now() >= budget.deadline)) {
          completed = false;
          break;
        }
        chess.move(move);
        const score = -negamax(chess, depth - 1, -Infinity, -alpha, 1, budget, isPro && depth >= 2);
        chess.undo();
        if (depth > 1 && (budget.nodes >= budget.limit || Date.now() >= budget.deadline)) {
          if (score > iterScore) { iterScore = score; iterBest = move; }
          completed = false;
          break;
        }
        if (score > iterScore) {
          iterScore = score;
          iterBest = move;
        }
        if (score > alpha) alpha = score;
      }
      if (completed || depth === 1) bestMove = iterBest;
      if (iterScore >= 89000 || Date.now() >= budget.deadline) break;
    }
    return bestMove;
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

  function evaluateCheckers(state, forTurn) {
    if (state.off[forTurn] === 15) return 10000;
    if (state.off[1 - forTurn] === 15) return -10000;
    const sign = side(forTurn);
    const oppSign = -sign;
    let score = (state.off[forTurn] - state.off[1 - forTurn]) * 42;
    let myPips = 0;
    let oppPips = 0;
    let myRun = 0;
    let oppRun = 0;
    let myHomeMade = 0;
    let oppHomeMade = 0;
    let myFarthest = 0;
    let oppFarthest = 0;

    for (let i = 0; i < 24; i++) {
      const count = state.points[i];
      const d = distance(i, forTurn);
      const od = distance(i, 1 - forTurn);
      if (count * sign > 0) {
        myFarthest = Math.max(myFarthest, d);
        myPips += Math.abs(count) * d;
      } else if (count * oppSign > 0) {
        oppFarthest = Math.max(oppFarthest, od);
        oppPips += Math.abs(count) * od;
      }
      if (state.pins[i] === sign) {
        // Having our own checker pinned hurts badly; deeper pins hurt more.
        score -= 22 + d * 0.9;
        myFarthest = Math.max(myFarthest, d);
      } else if (state.pins[i] === oppSign) {
        score += 24 + od * 1.1;
        oppFarthest = Math.max(oppFarthest, od);
      }
    }

    const barFactor = state.kind === 'regular' ? 1 : 0;
    const inContact = barFactor ? (myFarthest + oppFarthest > 24 || state.bar[forTurn] > 0 || state.bar[1 - forTurn] > 0) : true;
    score += (oppPips - myPips) * (inContact ? 0.55 : 1.15);
    score += (state.bar[1 - forTurn] * 26 - state.bar[forTurn] * 28);

    for (let i = 0; i < 24; i++) {
      const mine = state.points[i] * sign;
      const theirs = state.points[i] * oppSign;
      const inMyHome = distance(i, forTurn) <= 6;
      const inOppHome = distance(i, 1 - forTurn) <= 6;

      if (mine >= 2) {
        myRun++;
        score += 8 + (inMyHome ? 6 : 0) + (myRun >= 2 ? 7 * myRun : 0);
        if (inMyHome) myHomeMade++;
        if (mine > 4) score -= (mine - 4) * 2.2;
      } else {
        myRun = 0;
        if (mine === 1) {
          // Check whether an opponent checker or bar entry can hit/pin this blot.
          let threat = 0;
          if (state.kind === 'regular' && state.bar[1 - forTurn] > 0 && distance(i, 1 - forTurn) >= 19) threat = 6;
          for (let die = 1; die <= 6; die++) {
            const src = i + sign * die;
            if (src >= 0 && src < 24 && state.points[src] * oppSign > 0) threat++;
          }
          const d = distance(i, forTurn);
          score -= threat > 0 ? (10 + threat * 2.6 + (24 - d) * 0.45) : (state.kind === 'mahbousa' ? 3.5 : 2.0);
        }
      }

      if (theirs >= 2) {
        oppRun++;
        score -= 4 + (inOppHome ? 3 : 0) + (oppRun >= 2 ? 3 * oppRun : 0);
        if (inOppHome) oppHomeMade++;
      } else {
        oppRun = 0;
      }
    }

    if (state.bar[1 - forTurn] > 0) score += myHomeMade * 8;
    if (state.bar[forTurn] > 0) score -= oppHomeMade * 8;
    return score;
  }

  function checkerStateKey(state) {
    return state.points.join(',') + '|' + state.pins.join(',') + '|' + state.bar[0] + ',' + state.bar[1] + '|' + state.off[0] + ',' + state.off[1];
  }

  function chooseCheckerMove(state, level) {
    const legal = moves(state);
    if (legal.length <= 1) return legal[0] ?? null;
    if (level === 'easy') {
      return legal.reduce((best, move) => {
        const s = checkerScore(state, move) + Math.random() * 8;
        return s > best.score ? { move, score: s } : best;
      }, { move: legal[0], score: -Infinity }).move;
    }

    const forTurn = state.turn;
    if (level === 'medium') {
      return legal.reduce((best, move) => {
        const s = evaluateCheckers(step(state, move), forTurn) + Math.random() * 2;
        return s > best.score ? { move, score: s } : best;
      }, { move: legal[0], score: -Infinity }).move;
    }

    // Pro: evaluate complete move sequences across the remaining dice (deduped & capped).
    const seen = new Set();
    let nodes = 0;
    const limit = 72;
    function bestFollow(curState) {
      nodes++;
      if (!curState.dice.length || curState.off[forTurn] === 15 || nodes >= limit) {
        return evaluateCheckers(curState, forTurn);
      }
      const key = checkerStateKey(curState) + '|' + curState.dice.join('');
      if (seen.has(key)) return -Infinity;
      seen.add(key);
      const nextMoves = [];
      for (const die of new Set(curState.dice)) {
        for (const m of singleMoves(curState, die)) nextMoves.push(m);
      }
      if (!nextMoves.length) return evaluateCheckers(curState, forTurn);
      let best = -Infinity;
      for (const m of nextMoves) {
        const val = bestFollow(step(curState, m));
        if (val > best) best = val;
        if (nodes >= limit) break;
      }
      return best === -Infinity ? evaluateCheckers(curState, forTurn) : best;
    }

    let bestMove = legal[0];
    let bestVal = -Infinity;
    for (const move of legal) {
      const next = step(state, move);
      const val = (next.dice.length ? bestFollow(next) : evaluateCheckers(next, forTurn)) + Math.random() * 0.5;
      if (val > bestVal) {
        bestVal = val;
        bestMove = move;
      }
      if (nodes >= limit) break;
    }
    return bestMove;
  }

  function bot(state, level = 'professional') {
    if (state.winner !== null) return null;
    const normalized = level === 'easy' ? 'easy' : level === 'medium' ? 'medium' : 'professional';
    if (state.kind === 'chess') return chooseChessMove(new Chess(state.fen), normalized);
    if (!state.dice.length) return {roll:true};
    return chooseCheckerMove(state, normalized);
  }
  return {start,moves,play,bot,board: state => new Chess(state.fen).board()};
}
