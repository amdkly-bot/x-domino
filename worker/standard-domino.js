const dominoVariants = ['x', 'classic', 'fives'];
const fivesMatchLimit = 51;
const resolveFivesMatchLimit = value => Number.isSafeInteger(value) && value > 0 ? value : fivesMatchLimit;
const fivesArms = ['left', 'right', 'top', 'bottom'];
const dominoVariant = value => dominoVariants.includes(value) ? value : 'x';
const normalizeClassicScoring = value => value === 'individual' ? 'individual' : 'pairs';

const normalizeBotDifficulty = value => value === 'easy' ? 'easy' : value === 'medium' ? 'medium' : 'professional';

function createDominoEngine(config) {
  return dominoVariant(config.variant) === 'x' ? new XDominoEngine(config) : new StandardDominoEngine(config);
}

function xKingSeat(balaaSeat, seatCount) {
  // Fixed seats run bottom, right, top, left. The right-hand Balaa crowns bottom.
  return (balaaSeat + seatCount - 1) % seatCount;
}

function rankDominoMatch(engine, scores) {
  if (engine.variant) return rankMatch(scores.map(score => -score));
  const king = xKingSeat(engine.balaaSeat, scores.length);
  return rankMatch(scores.map((score, seat) => seat === king ? -Infinity : score));
}

function openingTileRank(tile) {
  return tile.a === tile.b ? 13 + tile.a : tile.a + tile.b;
}

class StandardDominoEngine extends XDominoEngine {
  constructor(config) {
    const classicScoring = config.variant === 'classic' ? normalizeClassicScoring(config.classicScoring) : null;
    super({ ...config, numPlayers: classicScoring === 'individual' ? 2 : 4 });
    this.variant = config.variant;
    this.botDifficulty = normalizeBotDifficulty(config.botDifficulty);
    if (classicScoring) this.classicScoring = classicScoring;
    if (this.variant === 'fives') this.targetLimit = resolveFivesMatchLimit(config.targetLimit);
  }

  startRound() {
    const stock = XDominoEngine.createFullDeck();
    const priority = this.openingPriorityPlayer;
    const requiresDouble = this.usesFourArms && priority !== null;
    const first = requiresDouble ? priority * 7 : 0;
    const hasOpeningDouble = () => stock.slice(first, first + 7).some(XDominoEngine.isDouble);
    for (let attempt = 0; attempt < 32; attempt++) {
      for (let i = stock.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [stock[i], stock[j]] = [stock[j], stock[i]];
      }
      if (!requiresDouble || hasOpeningDouble()) break;
    }
    if (requiresDouble && !hasOpeningDouble()) {
      const doubleIndex = stock.findIndex(XDominoEngine.isDouble);
      [stock[first], stock[doubleIndex]] = [stock[doubleIndex], stock[first]];
    }
    this.hands = Array.from({length: this.numPlayers}, () => stock.splice(0, 7));
    this.stock = stock;
    this.stockCount = stock.length;
    this.board = {center: null, arms: Object.fromEntries(
      ['top', 'right', 'bottom', 'left'].map(arm => [arm, {openValue: null, sealed: false, tiles: []}])
    )};
    let opener = 0;
    let best = -1;
    this.hands.forEach((hand, seat) => {
      const value = Math.max(...hand.map(openingTileRank));
      if (value > best) { best = value; opener = seat; }
    });
    if ((this.variant === 'classic' || this.usesFourArms) && priority !== null) opener = priority;
    this.actualOpenerPlayer = this.currentTurn = opener;
    this.mustOpenWithDash = false;
    this.roundNumber++;
    this.turnState = 'OPENING';
    this.publicEvents = [];
    this.roundDeltas = Array(this.numPlayers).fill(0);
    this.receivedTiles = Array.from({length: this.numPlayers}, () => []);
    this.roundSummary = this.lastMove = this.blockedPlayer = this.prevDecisionPlayer = null;
    this.consecutivePasses = 0;
    this.allowExtraOpeningArm = false;
  }

  get usesFourArms() {
    return this.variant === 'fives';
  }

  get usesPartners() {
    return this.variant === 'classic' && this.classicScoring === 'pairs';
  }

  getAllowedArms(seat = this.currentTurn) {
    if (!this.board.center) return ['center'];
    if (!this.usesFourArms) return ['left', 'right'];
    const free = fivesArms.filter(arm => !this.board.arms[arm].tiles.length);
    if (!free.length) return fivesArms;
    const hasOpenedArm = fivesArms.some(arm => this.board.arms[arm].tiles[0]?.player === seat);
    return hasOpenedArm && !this.allowExtraOpeningArm ? [] : free;
  }

  getLegalMovesForPlayer(seat) {
    if (this.turnState === 'ROUND_OVER') return [];
    const hand = this.hands[seat].filter(Boolean);
    const openingRank = this.board.center ? null : Math.max(...hand.map(openingTileRank));
    const openingWithPriority = !this.board.center && this.openingPriorityPlayer === seat &&
      (this.variant === 'classic' || this.usesFourArms);
    return hand.flatMap(tile => this.getAllowedArms(seat).flatMap(arm => {
      const end = this.board.arms[arm]?.openValue;
      const valid = arm === 'center'
        ? (openingWithPriority ? (this.variant === 'classic' || XDominoEngine.isDouble(tile)) : openingTileRank(tile) === openingRank)
        : tile.a === end || tile.b === end;
      return valid ? [{tileId: tile.id, arm}] : [];
    }));
  }

  playTile(seat, tileId, arm) {
    if (seat !== this.currentTurn || !this.getLegalMovesForPlayer(seat).some(move => move.tileId === tileId && move.arm === arm)) {
      return {ok: false, error: 'الكارت أو الطرف غير صالح.'};
    }
    const hand = this.hands[seat];
    const [tile] = hand.splice(hand.findIndex(item => item.id === tileId), 1);
    if (arm === 'center') {
      this.board.center = {tile, player: seat};
      this.board.arms.left.openValue = tile.a;
      this.board.arms.right.openValue = tile.b;
      if (this.usesFourArms) {
        this.board.arms.top.openValue = this.board.arms.bottom.openValue = tile.a;
      }
    } else {
      const end = this.board.arms[arm];
      const inward = end.openValue;
      const outward = tile.a === inward ? tile.b : tile.a;
      end.tiles.push({tile, player: seat, inward, outward, isDouble: tile.a === tile.b});
      end.openValue = outward;
    }
    const points = this.scoreOpenEnds(seat);
    this.lastMove = {type: 'PLAY', player: seat, tile, arm};
    if (points) this.lastMove.points = points;
    this.publicEvents.push(this.lastMove);
    this.consecutivePasses = 0;
    this.turnState = 'NORMAL';
    if (!hand.length || (!this.usesFourArms && this.scores[seat] >= this.targetLimit)) {
      this.finishRound(seat, 'DOMINO', !hand.length);
    } else {
      this.currentTurn = this.nextSeat(seat);
      if ((this.variant === 'classic' && !this.stock.length) || this.usesFourArms) {
        const placement = this.lastMove;
        while (this.turnState !== 'ROUND_OVER' && !this.getLegalMovesForPlayer(this.currentTurn).length) {
          this.drawOrPass(this.currentTurn);
        }
        this.lastMove = placement;
      }
    }
    return {ok: true};
  }

  openEnds(move, tile) {
    const arms = this.usesFourArms ? fivesArms : ['left', 'right'];
    return arms.map(arm => {
      const end = this.board.arms[arm];
      if (move?.arm === 'center') {
        return { pip: arm === 'right' ? tile.b : tile.a, played: false, double: false };
      }
      if (move?.arm === arm) {
        return { pip: tile.a === end.openValue ? tile.b : tile.a, played: true, double: tile.a === tile.b };
      }
      return { pip: end.openValue, played: Boolean(end.tiles.length), double: end.tiles.at(-1)?.isDouble };
    });
  }

  openEndPoints(ends) {
    if (this.variant !== 'fives' || (this.usesFourArms && ends.some(end => !end.played))) return 0;
    const pips = ends.reduce((sum, end) => sum + end.pip * (end.double ? 2 : 1), 0);
    return pips > 0 && pips % 5 === 0 ? (this.usesFourArms ? pips / 5 : pips) : 0;
  }

  scoreOpenEnds(seat) {
    const points = this.openEndPoints(this.openEnds());
    if (points) this.award(seat, points);
    return points;
  }

  drawOrPass(seat) {
    if (seat !== this.currentTurn || this.turnState === 'ROUND_OVER' || this.getLegalMovesForPlayer(seat).length) {
      return {ok: false, error: 'اسحب أو عدّي فقط لما ما يكونش عندك نقلة.'};
    }
    if (this.stock.length) {
      this.hands[seat].push(this.stock.pop());
      this.stockCount = this.stock.length;
      this.lastMove = {type: 'DRAW', player: seat};
    } else {
      const ends = this.openEnds();
      const revealPass = !this.usesFourArms || ends.every(end => end.played);
      this.lastMove = revealPass
        ? {type: 'PASS', player: seat, openPips: [...new Set(ends.map(end => end.pip))]}
        : {type: 'PASS', player: seat};
      this.currentTurn = this.nextSeat(seat);
      if (++this.consecutivePasses === this.numPlayers) {
        const openingStalled = this.usesFourArms && !this.allowExtraOpeningArm &&
          fivesArms.some(arm => !this.board.arms[arm].tiles.length);
        if (openingStalled) {
          this.allowExtraOpeningArm = true;
          this.consecutivePasses = 0;
          this.publicEvents.push(this.lastMove);
          return {ok: true};
        }
        const pips = this.hands.map(XDominoEngine.handPoints);
        let winner = null;
        if (this.usesPartners) {
          const even = pips[0] + pips[2];
          const odd = pips[1] + pips[3];
          if (even !== odd) {
            const team = even < odd ? 0 : 1;
            const partner = team + 2;
            winner = pips[team] <= pips[partner] ? team : partner;
          }
        } else if (!this.usesFourArms) {
          const best = Math.min(...pips);
          const winners = pips.flatMap((points, index) => points === best ? [index] : []);
          if (winners.length === 1) winner = winners[0];
        }
        this.finishRound(winner, 'BLOCK', winner !== null);
      }
    }
    this.publicEvents.push(this.lastMove);
    return {ok: true};
  }

  chooseBotMove(seat) {
    const moves = this.getLegalMovesForPlayer(seat);
    if (moves.length <= 1) return moves[0] ?? null;
    const hand = this.hands[seat];
    const byId = new Map(hand.map(tile => [tile.id, tile]));
    const pips = move => XDominoEngine.tilePoints(byId.get(move.tileId));
    if (this.botDifficulty === 'easy') {
      return moves.reduce((best, move) => pips(move) > pips(best) ? move : best);
    }

    if (hand.length === 1) {
      return moves.reduce((best, move) =>
        this.openEndPoints(this.openEnds(move, hand[0])) > this.openEndPoints(this.openEnds(best, hand[0]))
          ? move : best);
    }

    if (this.botDifficulty === 'medium') {
      const mediumScore = move => {
        const ends = this.openEnds(move, byId.get(move.tileId));
        const values = [...new Set(ends.map(end => end.pip))];
        const follows = hand.filter(tile => tile.id !== move.tileId && (values.includes(tile.a) || values.includes(tile.b))).length;
        return 10 * this.openEndPoints(ends) + pips(move) * 0.8 + follows * 2.2;
      };
      return moves.reduce((best, move) => mediumScore(move) > mediumScore(best) ? move : best);
    }

    const tileKey = tile => Math.min(tile.a, tile.b) * 7 + Math.max(tile.a, tile.b);
    const seen = new Set(hand.map(tileKey));
    if (this.board.center) seen.add(tileKey(this.board.center.tile));
    for (const arm of Object.values(this.board.arms)) {
      for (const placement of arm.tiles) seen.add(tileKey(placement.tile));
    }
    const unseen = XDominoEngine.createFullDeck().filter(tile => !seen.has(tileKey(tile)));
    const previousEnds = this.openEnds();
    const previousPips = previousEnds.map(end => end.pip);
    const passedPipsBySeat = Array.from({length: this.numPlayers}, () => new Set());

    // Full-round Blackboard memory: remember every pip a player passed on across the whole round.
    for (const ev of this.publicEvents) {
      if (!ev || ev.player == null || !passedPipsBySeat[ev.player]) continue;
      if (ev.type === 'DRAW') {
        passedPipsBySeat[ev.player].clear();
      } else if (ev.type === 'PLAY' && ev.tile) {
        passedPipsBySeat[ev.player].delete(ev.tile.a);
        passedPipsBySeat[ev.player].delete(ev.tile.b);
      } else if (ev.type === 'PASS' && Array.isArray(ev.openPips)) {
        for (const pip of ev.openPips) passedPipsBySeat[ev.player].add(pip);
      }
    }
    // Compatibility fallback for trailing passes without recorded openPips (e.g. synthetic states).
    if (!this.usesFourArms || previousEnds.every(end => end.played)) {
      for (let i = this.publicEvents.length - 1; i >= 0 && this.publicEvents[i].type === 'PASS'; i--) {
        const ev = this.publicEvents[i];
        if (!Array.isArray(ev.openPips) && passedPipsBySeat[ev.player]) {
          for (const pip of previousPips) passedPipsBySeat[ev.player].add(pip);
        }
      }
    }

    const next = this.nextSeat(seat);
    const partner = this.usesPartners ? this.nextSeat(next) : null;
    const otherOpponent = this.usesPartners ? this.nextSeat(partner) : null;

    const score = move => {
      const ends = this.openEnds(move, byId.get(move.tileId));
      const values = [...new Set(ends.map(end => end.pip))];
      const follows = hand.filter(tile => tile.id !== move.tileId && (values.includes(tile.a) || values.includes(tile.b))).length;
      const support = player => {
        const missing = passedPipsBySeat[player];
        const available = missing && missing.size ? values.filter(value => !missing.has(value)) : values;
        return unseen.filter(tile => available.includes(tile.a) || available.includes(tile.b)).length;
      };
      const nextMissing = passedPipsBySeat[next];
      const nextOptions = support(next);
      const opponentPressure = this.hands[next].length <= 2 ? 2.6 : 0.65;
      const nextFullTrap = nextMissing.size > 0 && values.every(v => nextMissing.has(v)) ? (this.hands[next].length <= 2 ? 6.5 : 3.0) : 0;

      let partnerBonus = 0;
      if (partner !== null) {
        const partnerMissing = passedPipsBySeat[partner];
        const pSupport = support(partner);
        partnerBonus = pSupport * (this.hands[partner].length <= 2 ? 1.4 : 0.4);
        if (partnerMissing.size > 0 && values.every(v => partnerMissing.has(v))) {
          partnerBonus -= 4.0;
        } else if (partnerMissing.size > 0 && values.some(v => !partnerMissing.has(v))) {
          partnerBonus += 1.2;
        }
      }

      let otherOppPressure = 0;
      if (otherOpponent !== null) {
        const otherMissing = passedPipsBySeat[otherOpponent];
        if (otherMissing.size > 0 && values.every(v => otherMissing.has(v))) {
          otherOppPressure += this.hands[otherOpponent].length <= 2 ? 3.5 : 1.5;
        }
      }

      const block = nextOptions === 0 && (follows || partnerBonus > 0) ? 5 : 0;
      return 12 * this.openEndPoints(ends) + pips(move) * 0.5 + follows * 2
        - nextOptions * opponentPressure + nextFullTrap + partnerBonus + otherOppPressure + block;
    };
    let best = moves[0];
    let bestScore = score(best);
    for (const move of moves.slice(1)) {
      const value = score(move);
      if (value > bestScore) { best = move; bestScore = value; }
    }
    return best;
  }

  playBotAction(seat) {
    const move = this.chooseBotMove(seat);
    return move ? this.playTile(seat, move.tileId, move.arm).ok : this.drawOrPass(seat).ok;
  }

  award(seat, points) {
    this.scores[seat] += points;
    this.roundDeltas[seat] += points;
  }

  finishRound(winner, finishType, bonus) {
    if (this.usesPartners && bonus && winner !== null) {
      const opponent = (winner + 1) % 2;
      const points = XDominoEngine.handPoints(this.hands[opponent]) + XDominoEngine.handPoints(this.hands[opponent + 2]);
      this.award(winner, points);
      this.award((winner + 2) % 4, points);
    } else if (this.variant === 'classic' && bonus && winner !== null) {
      const points = this.hands.reduce((sum, hand, seat) => seat === winner ? sum : sum + XDominoEngine.handPoints(hand), 0);
      this.award(winner, points);
    } else if (this.usesFourArms && finishType === 'DOMINO' && bonus) {
      this.hands.forEach((hand, seat) => {
        const penalty = Math.floor(XDominoEngine.handPoints(hand) / 5);
        if (seat !== winner && penalty) this.award(seat, -penalty);
      });
    } else if (bonus && winner !== null) {
      const pips = this.hands.map(XDominoEngine.handPoints);
      const remainder = Math.max(0, pips.reduce((sum, points) => sum + points, 0) - 2 * pips[winner]);
      const fivesPoints = Math.round(remainder / 5);
      this.award(winner, this.variant === 'classic' ? remainder : fivesPoints * (this.usesFourArms ? 1 : 5));
    }
    if (this.variant === 'classic' || (this.usesFourArms && finishType === 'DOMINO')) this.openingPriorityPlayer = winner;
    const top = Math.max(...this.scores);
    const reachedLimit = top >= this.targetLimit;
    this.matchOver = reachedLimit && (this.usesPartners
      ? this.scores[0] !== this.scores[1]
      : this.scores.filter(points => points === top).length === 1);
    this.turnState = 'ROUND_OVER';
    this.roundSummary = {
      finishType, finisherSeat: winner, roundNumber: this.roundNumber, hands: this.hands,
      roundDeltas: this.roundDeltas, cumulativeScores: [...this.scores], matchOver: this.matchOver,
      balaaSeat: null, inTieBreaker: reachedLimit && !this.matchOver
    };
  }
}
