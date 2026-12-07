const dominoVariants = ['x', 'classic', 'fives'];
const dominoVariant = value => dominoVariants.includes(value) ? value : 'x';

function createDominoEngine(config) {
  return dominoVariant(config.variant) === 'x' ? new XDominoEngine(config) : new StandardDominoEngine(config);
}

function rankDominoMatch(engine, scores) {
  return rankMatch(engine.variant ? scores.map(score => -score) : scores);
}

function openingTileRank(tile) {
  return tile.a === tile.b ? 13 + tile.a : tile.a + tile.b;
}

class StandardDominoEngine extends XDominoEngine {
  constructor(config) {
    super(config);
    this.variant = config.variant;
  }

  startRound() {
    const stock = XDominoEngine.createFullDeck();
    for (let i = stock.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [stock[i], stock[j]] = [stock[j], stock[i]];
    }
    this.hands = Array.from({length: 4}, () => stock.splice(0, 7));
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
    this.actualOpenerPlayer = this.currentTurn = opener;
    this.mustOpenWithDash = false;
    this.roundNumber++;
    this.turnState = 'OPENING';
    this.publicEvents = [];
    this.roundDeltas = Array(4).fill(0);
    this.receivedTiles = Array.from({length: 4}, () => []);
    this.roundSummary = this.lastMove = this.blockedPlayer = this.prevDecisionPlayer = null;
    this.consecutivePasses = 0;
  }

  getAllowedArms() {
    return this.board.center ? ['left', 'right'] : ['center'];
  }

  getLegalMovesForPlayer(seat) {
    if (this.turnState === 'ROUND_OVER') return [];
    const hand = this.hands[seat].filter(Boolean);
    const openingRank = this.board.center ? null : Math.max(...hand.map(openingTileRank));
    return hand.flatMap(tile => this.getAllowedArms().flatMap(arm => {
      const end = this.board.arms[arm]?.openValue;
      return (arm === 'center' ? openingTileRank(tile) === openingRank : tile.a === end || tile.b === end) ? [{tileId: tile.id, arm}] : [];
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
    } else {
      const end = this.board.arms[arm];
      const inward = end.openValue;
      const outward = tile.a === inward ? tile.b : tile.a;
      end.tiles.push({tile, player: seat, inward, outward, isDouble: tile.a === tile.b});
      end.openValue = outward;
    }
    const exposedPips = ['left', 'right'].reduce((sum, side) => {
      const end = this.board.arms[side];
      return sum + end.openValue * (end.tiles.at(-1)?.isDouble ? 2 : 1);
    }, 0);
    if (this.variant === 'fives' && exposedPips > 0 && exposedPips % 5 === 0) this.award(seat, exposedPips);
    this.lastMove = {type: 'PLAY', player: seat, tile, arm};
    this.publicEvents.push(this.lastMove);
    this.consecutivePasses = 0;
    this.turnState = 'NORMAL';
    if (!hand.length || this.scores[seat] >= this.targetLimit) this.finishRound(seat, 'DOMINO', !hand.length);
    else this.currentTurn = this.nextSeat(seat);
    return {ok: true};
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
      this.lastMove = {type: 'PASS', player: seat};
      this.currentTurn = this.nextSeat(seat);
      if (++this.consecutivePasses === 4) {
        const pips = this.hands.map(XDominoEngine.handPoints);
        const best = Math.min(...pips);
        const winners = pips.flatMap((points, index) => points === best ? [index] : []);
        this.finishRound(winners.length === 1 ? winners[0] : null, 'BLOCK', true);
      }
    }
    this.publicEvents.push(this.lastMove);
    return {ok: true};
  }

  playBotAction(seat) {
    const moves = this.getLegalMovesForPlayer(seat);
    if (!moves.length) return this.drawOrPass(seat).ok;
    const move = moves.reduce((best, candidate) => {
      const points = option => XDominoEngine.tilePoints(this.hands[seat].find(tile => tile.id === option.tileId));
      return points(candidate) > points(best) ? candidate : best;
    });
    return this.playTile(seat, move.tileId, move.arm).ok;
  }

  award(seat, points) {
    this.scores[seat] += points;
    this.roundDeltas[seat] += points;
  }

  finishRound(winner, finishType, bonus) {
    if (bonus && winner !== null) {
      const pips = this.hands.map(XDominoEngine.handPoints);
      const remainder = Math.max(0, pips.reduce((sum, points) => sum + points, 0) - 2 * pips[winner]);
      this.award(winner, this.variant === 'fives' ? 5 * Math.round(remainder / 5) : remainder);
    }
    const top = Math.max(...this.scores);
    this.matchOver = top >= this.targetLimit && this.scores.filter(points => points === top).length === 1;
    this.turnState = 'ROUND_OVER';
    this.roundSummary = {
      finishType, finisherSeat: winner, roundNumber: this.roundNumber, hands: this.hands,
      roundDeltas: this.roundDeltas, cumulativeScores: [...this.scores], matchOver: this.matchOver,
      balaaSeat: null, inTieBreaker: top >= this.targetLimit && !this.matchOver
    };
  }
}
