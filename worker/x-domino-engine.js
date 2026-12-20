    class XDominoEngine {
      constructor(config = {}) {
        this.numPlayers = config.numPlayers === 2 ? 2 : config.numPlayers === 3 ? 3 : 4;
        this.targetLimit = config.targetLimit === 151 ? 151 : 101;
        this.playerNames = (config.playerNames || ['المعلم', 'أبو حميد', 'الأسطى', 'عم سعيد']).slice(0, this.numPlayers);
        this.botDifficulty = config.botDifficulty === 'easy' ? 'easy' : config.botDifficulty === 'medium' ? 'medium' : 'professional';
        this.resetMatch();
      }

      static createFullDeck(includeBalata = true) {
        const deck = [];
        let id = 0;
        for (let a = 0; a <= 6; a++) {
          for (let b = a; b <= 6; b++) {
            if (!includeBalata && a === 0 && b === 0) continue;
            deck.push({ id: `t_${a}_${b}_${id++}`, a, b });
          }
        }
        return deck;
      }

      static isDouble(tile) { return tile.a === tile.b; }
      static isDash(tile) { return tile.a === 6 && tile.b === 6; }
      static isBalata(tile) { return tile.a === 0 && tile.b === 0; }
      static tilePoints(tile) { return tile.a + tile.b; }
      static handPoints(hand) { return hand.reduce((sum, t) => sum + XDominoEngine.tilePoints(t), 0); }

      static isHandValid(hand) {
        const doubleCount = hand.filter(t => t.a === t.b).length;
        if (doubleCount >= 5) return false;
        for (let num = 0; num <= 6; num++) {
          let count = 0;
          for (const t of hand) {
            if (t.a === num || t.b === num) count++;
          }
          if (count >= 6) return false;
        }
        return true;
      }

      resetMatch() {
        this.scores = Array(this.numPlayers).fill(0);
        this.roundNumber = 0;
        this.matchOver = false;
        this.balaaSeat = null;
        this.inTieBreaker = false;
        this.openingPriorityPlayer = null;
        this.actualOpenerPlayer = null;
        this.mustOpenWithDash = true;
        this.historyLog = [];
      }

      startRound(customHands = null) {
        if (this.matchOver) return;
        this.roundNumber += 1;

        const includeBalata = this.numPlayers === 4;
        const tilesPerPlayer = this.numPlayers === 4 ? 7 : 9;

        if (customHands) {
          this.hands = customHands.map(h => h.map(t => ({ ...t })));
        } else {
          let validDeal = false;
          let attempts = 0;
          while (!validDeal && attempts < 500) {
            attempts++;
            const deck = XDominoEngine.createFullDeck(includeBalata);
            for (let i = deck.length - 1; i > 0; i--) {
              const j = Math.floor(Math.random() * (i + 1));
              [deck[i], deck[j]] = [deck[j], deck[i]];
            }
            const candidateHands = [];
            for (let p = 0; p < this.numPlayers; p++) {
              candidateHands.push(deck.slice(p * tilesPerPlayer, (p + 1) * tilesPerPlayer));
            }
            validDeal = candidateHands.every(h => XDominoEngine.isHandValid(h));
            if (validDeal) {
              this.hands = candidateHands;
            }
          }
        }

        const dashHolder = this.findDashHolder();
        if (this.roundNumber === 1 || this.openingPriorityPlayer === null) {
          this.actualOpenerPlayer = dashHolder;
          this.mustOpenWithDash = true;
        } else {
          const prioHand = this.hands[this.openingPriorityPlayer];
          const validDoubles = prioHand.filter(t => XDominoEngine.isDouble(t) && !XDominoEngine.isBalata(t));
          if (validDoubles.length > 0) {
            this.actualOpenerPlayer = this.openingPriorityPlayer;
            this.mustOpenWithDash = false;
          } else {
            this.actualOpenerPlayer = dashHolder;
            this.mustOpenWithDash = true;
          }
        }

        this.board = {
          center: null,
          arms: {
            top: { openValue: null, sealed: false, tiles: [] },
            right: { openValue: null, sealed: false, tiles: [] },
            bottom: { openValue: null, sealed: false, tiles: [] },
            left: { openValue: null, sealed: false, tiles: [] }
          }
        };

        this.currentTurn = this.actualOpenerPlayer;
        this.turnState = 'OPENING';
        this.blockedPlayer = null;
        this.prevDecisionPlayer = null;
        this.consecutiveGives = 0;
        this.lastMove = null;
        this.roundSummary = null;
        this.publicEvents = [];
        this.receivedTiles = Array.from({ length: this.numPlayers }, () => []);

        this.logEvent('ROUND_START', {
          round: this.roundNumber,
          priorityPlayer: this.openingPriorityPlayer,
          actualOpener: this.actualOpenerPlayer,
          mustOpenWithDash: this.mustOpenWithDash
        });

        return this.getSnapshot();
      }

      nextSeat(seat) {
        return (seat + 1) % this.numPlayers;
      }

      previousSeat(seat) {
        return (seat + this.numPlayers - 1) % this.numPlayers;
      }

      findDashHolder() {
        for (let p = 0; p < this.numPlayers; p++) {
          if (this.hands[p].some(t => XDominoEngine.isDash(t))) return p;
        }
        return 0;
      }

      isSealingComplete() {
        if (!this.board.center) return false;
        return ['top', 'right', 'bottom', 'left'].every(dir => this.board.arms[dir].sealed);
      }

      getSeatHomeArm(playerIdx) {
        const seatArms = ['bottom', 'right', 'top', 'left'];
        return seatArms[playerIdx % 4];
      }

      getAllowedArms(playerIdx = this.currentTurn) {
        if (!this.board.center) return ['center'];
        const dirs = ['top', 'right', 'bottom', 'left'];
        if (!this.isSealingComplete()) {
          const unsealed = dirs.filter(d => !this.board.arms[d].sealed);
          if (playerIdx !== null && playerIdx !== undefined) {
            const homeArm = this.getSeatHomeArm(playerIdx);
            if (unsealed.includes(homeArm)) {
              return [homeArm];
            }
          }
          return unsealed;
        }
        return dirs;
      }

      getLegalMovesForPlayer(playerIdx) {
        const hand = this.hands[playerIdx];
        if (!hand || hand.length === 0) return [];

        if (!this.board.center) {
          if (playerIdx !== this.actualOpenerPlayer) return [];
          const moves = [];
          for (const tile of hand) {
            if (this.mustOpenWithDash) {
              if (XDominoEngine.isDash(tile)) {
                moves.push({ tileId: tile.id, tile, arm: 'center' });
              }
            } else {
              if (XDominoEngine.isDouble(tile) && !XDominoEngine.isBalata(tile)) {
                moves.push({ tileId: tile.id, tile, arm: 'center' });
              }
            }
          }
          return moves;
        }

        let candidateTiles = hand;
        if (hand.length === 2) {
          const balata = hand.find(t => XDominoEngine.isBalata(t));
          const other = hand.find(t => !XDominoEngine.isBalata(t));
          if (balata && other) {
            const otherMoves = this._findTileMovesOnAllowedArms(other, playerIdx);
            if (otherMoves.length > 0) {
              candidateTiles = [other];
            }
          }
        }

        const moves = [];
        for (const tile of candidateTiles) {
          moves.push(...this._findTileMovesOnAllowedArms(tile, playerIdx));
        }
        return moves;
      }

      _findTileMovesOnAllowedArms(tile, playerIdx = this.currentTurn) {
        const allowedArms = this.getAllowedArms(playerIdx);
        const res = [];
        for (const arm of allowedArms) {
          if (arm === 'center') continue;
          const openVal = this.board.arms[arm].openValue;
          if (tile.a === openVal || tile.b === openVal) {
            res.push({ tileId: tile.id, tile, arm });
          }
        }
        return res;
      }

      isBoardQafla() {
        if (!this.board.center) return false;
        for (let p = 0; p < this.numPlayers; p++) {
          if (this.getLegalMovesForPlayer(p).length > 0) return false;
        }
        return true;
      }

      playTile(actingPlayer, tileId, arm, isSubstitute = false) {
        if (this.turnState === 'ROUND_OVER' || this.matchOver) {
          return { ok: false, error: 'الجولة منتهية بالفعل' };
        }

        if (!isSubstitute) {
          if (this.turnState !== 'OPENING' && this.turnState !== 'NORMAL') {
            return { ok: false, error: 'ليس دور اللعب الطبيعي الآن' };
          }
          if (actingPlayer !== this.currentTurn) {
            return { ok: false, error: 'ليس دورك' };
          }
        } else {
          if (this.turnState !== 'PREV_DECISION' || actingPlayer !== this.prevDecisionPlayer) {
            return { ok: false, error: 'غير مسموح بالبديل الآن' };
          }
        }

        const legalMoves = this.getLegalMovesForPlayer(actingPlayer);
        const chosenMove = legalMoves.find(m => m.tileId === tileId && m.arm === arm);
        if (!chosenMove) {
          return { ok: false, error: 'حركة غير قانونية حسب قواعد إكس دومينو' };
        }

        const idx = this.hands[actingPlayer].findIndex(t => t.id === tileId);
        const [tile] = this.hands[actingPlayer].splice(idx, 1);

        if (arm === 'center') {
          this.board.center = { tile, player: actingPlayer };
          ['top', 'right', 'bottom', 'left'].forEach(dir => {
            this.board.arms[dir].openValue = tile.a;
            this.board.arms[dir].sealed = false;
            this.board.arms[dir].tiles = [];
          });
        } else {
          const armObj = this.board.arms[arm];
          const matchVal = armObj.openValue;
          const inward = tile.a === matchVal ? tile.a : tile.b;
          const outward = tile.a === matchVal ? tile.b : tile.a;
          armObj.tiles.push({
            tile,
            inward,
            outward,
            isDouble: XDominoEngine.isDouble(tile),
            player: actingPlayer,
            isSubstitute
          });
          armObj.openValue = outward;
          if (!armObj.sealed) {
            armObj.sealed = true;
          }
        }

        this.consecutiveGives = 0;
        this.lastMove = {
          type: isSubstitute ? 'SUBSTITUTE' : 'PLAY',
          player: actingPlayer,
          onBehalfOf: isSubstitute ? this.blockedPlayer : actingPlayer,
          tile,
          arm
        };

        this.publicEvents.push({
          type: isSubstitute ? 'SUBSTITUTE' : 'PLAY',
          player: actingPlayer,
          tile,
          arm
        });

        this.logEvent(isSubstitute ? 'SUBSTITUTE_PLAY' : 'TILE_PLAY', this.lastMove);

        // 1) Check X FIRST
        const remainingHand = this.hands[actingPlayer];
        const achievedX =
          remainingHand.length === 0 ||
          (remainingHand.length === 1 && XDominoEngine.isBalata(remainingHand[0]));

        if (achievedX) {
          this._finishRound('X', actingPlayer);
          return { ok: true, event: 'X', snapshot: this.getSnapshot() };
        }

        // 2) Check Tayr SECOND
        const qaflaNow = this.isBoardQafla();
        if (!isSubstitute) {
          const remPoints = XDominoEngine.handPoints(remainingHand);
          if (remPoints <= 5) {
            if (qaflaNow) {
              this._finishRound('TAYR', actingPlayer, true);
              return { ok: true, event: 'TAYR_MANDATORY', snapshot: this.getSnapshot() };
            } else {
              this.turnState = 'TAYR_PROMPT';
              this.currentTurn = actingPlayer;
              return { ok: true, event: 'TAYR_PROMPT', snapshot: this.getSnapshot() };
            }
          }
        }

        // 3) Check Qafla THIRD
        if (qaflaNow) {
          this._finishRound('QAFLA', null);
          return { ok: true, event: 'QAFLA', snapshot: this.getSnapshot() };
        }

        // 4) Advance Turn
        const pivotSeat = isSubstitute ? this.blockedPlayer : actingPlayer;
        this.blockedPlayer = null;
        this.prevDecisionPlayer = null;
        this.turnState = 'NORMAL';
        this.advanceToNextTurn(this.nextSeat(pivotSeat));

        return { ok: true, event: 'MOVED', snapshot: this.getSnapshot() };
      }

      resolveTayr(playerIdx, choice) {
        if (this.turnState !== 'TAYR_PROMPT' || playerIdx !== this.currentTurn) {
          return { ok: false, error: 'لا يوجد خيار طير متاح حاليًا' };
        }
        if (choice === 'TAYR') {
          this._finishRound('TAYR', playerIdx, false);
          return { ok: true, event: 'TAYR', snapshot: this.getSnapshot() };
        } else {
          if (this.isBoardQafla()) {
            this._finishRound('QAFLA', null);
            return { ok: true, event: 'QAFLA', snapshot: this.getSnapshot() };
          }
          this.turnState = 'NORMAL';
          this.advanceToNextTurn(this.nextSeat(playerIdx));
          return { ok: true, event: 'CONTINUE', snapshot: this.getSnapshot() };
        }
      }

      advanceToNextTurn(nextSeat, { skipBlocked = false } = {}) {
        let guard = 0;
        let seat = nextSeat;

        while (guard < this.numPlayers + 2) {
          guard++;
          if (this.isBoardQafla()) {
            this._finishRound('QAFLA', null);
            return;
          }

          const legal = this.getLegalMovesForPlayer(seat);
          if (legal.length > 0) {
            this.currentTurn = seat;
            this.turnState = 'NORMAL';
            this.blockedPlayer = null;
            this.prevDecisionPlayer = null;
            return;
          }

          this.publicEvents.push({
            type: 'BLOCKED',
            player: seat,
            allowedArms: this.getAllowedArms(seat),
            openValues: this.getAllowedArms(seat).map(a => a === 'center' ? null : this.board.arms[a].openValue)
          });

          if (skipBlocked) {
            this.logEvent('SKIP_AFTER_GIVE', { player: seat });
            seat = this.nextSeat(seat);
            continue;
          }

          if (!this.isSealingComplete()) {
            this.lastMove = { type: 'SKIP_SEALING', player: seat };
            this.logEvent('SKIP_SEALING', { player: seat });
            seat = this.nextSeat(seat);
            continue;
          }

          const prev = this.previousSeat(seat);
          const prevHand = this.hands[prev];
          const prevLegal = this.getLegalMovesForPlayer(prev);

          if (prevHand.length === 1 && prevLegal.length === 0) {
            this.lastMove = { type: 'SKIP_NO_HELP', player: seat, prev };
            this.logEvent('SKIP_NO_HELP', { player: seat, prev });
            seat = this.nextSeat(seat);
            continue;
          }

          this.blockedPlayer = seat;
          this.prevDecisionPlayer = prev;
          this.currentTurn = prev;
          this.turnState = 'PREV_DECISION';
          return;
        }

        this._finishRound('QAFLA', null);
      }

      getPrevDecisionOptions() {
        if (this.turnState !== 'PREV_DECISION') return null;
        const prev = this.prevDecisionPlayer;
        const prevHand = this.hands[prev];
        const prevLegal = this.getLegalMovesForPlayer(prev);

        if (prevHand.length === 1 && prevLegal.length > 0) {
          return {
            canGive: false,
            canSubstitute: true,
            mandatorySubstitute: true,
            legalSubstituteMoves: prevLegal,
            giveableTileIds: []
          };
        }

        if (prevHand.length === 2) {
          const balata = prevHand.find(t => XDominoEngine.isBalata(t));
          const other = prevHand.find(t => !XDominoEngine.isBalata(t));
          if (balata && other) {
            const otherMoves = this._findTileMovesOnAllowedArms(other, prev);
            if (otherMoves.length > 0) {
              return {
                canGive: false,
                canSubstitute: true,
                mandatorySubstitute: true,
                legalSubstituteMoves: otherMoves,
                giveableTileIds: []
              };
            }
          }
        }

        if (prevHand.length > 1 && prevLegal.length === 0) {
          return {
            canGive: true,
            canSubstitute: false,
            mandatorySubstitute: false,
            legalSubstituteMoves: [],
            giveableTileIds: prevHand.map(t => t.id)
          };
        }

        return {
          canGive: true,
          canSubstitute: true,
          mandatorySubstitute: false,
          legalSubstituteMoves: prevLegal,
          giveableTileIds: prevHand.map(t => t.id)
        };
      }

      giveTile(actingPlayer, tileId) {
        if (this.turnState !== 'PREV_DECISION' || actingPlayer !== this.prevDecisionPlayer) {
          return { ok: false, error: 'ليس وقت الإعطاء الآن' };
        }
        const opts = this.getPrevDecisionOptions();
        if (!opts || !opts.canGive || !opts.giveableTileIds.includes(tileId)) {
          return { ok: false, error: 'الإعطاء غير مسموح به هنا' };
        }

        const idx = this.hands[actingPlayer].findIndex(t => t.id === tileId);
        const [tile] = this.hands[actingPlayer].splice(idx, 1);
        const recipient = this.blockedPlayer;
        this.hands[recipient].push(tile);
        this.receivedTiles ??= Array.from({ length: this.numPlayers }, () => []);
        this.receivedTiles[recipient].push(tile.id);

        this.consecutiveGives += 1;
        this.lastMove = {
          type: 'GIVE',
          from: actingPlayer,
          to: recipient,
          tile
        };
        this.publicEvents.push({
          type: 'GIVE',
          from: actingPlayer,
          to: recipient
        });
        this.logEvent('GIVE', { from: actingPlayer, to: recipient, tile });

        if (this.consecutiveGives >= 4) {
          this._finishRound('QAFLA', null, false, 'تكرار الإعطاء بلا تقدم على الطاولة');
          return { ok: true, event: 'QAFLA_GIVE_LOOP', snapshot: this.getSnapshot() };
        }

        this.blockedPlayer = null;
        this.prevDecisionPlayer = null;
        this.turnState = 'NORMAL';
        this.advanceToNextTurn(this.nextSeat(recipient), { skipBlocked: true });

        return { ok: true, event: 'GIVEN', snapshot: this.getSnapshot() };
      }

      reorderHand(playerIdx, fromIndex, toIndex) {
        const hand = this.hands[playerIdx];
        if (!hand) return false;
        if (fromIndex < 0 || fromIndex >= hand.length || toIndex < 0 || toIndex >= hand.length) return false;
        const [moved] = hand.splice(fromIndex, 1);
        hand.splice(toIndex, 0, moved);
        return true;
      }

      _finishRound(finishType, finisherSeat, mandatoryTayr = false, customReason = null) {
        this.turnState = 'ROUND_OVER';
        this.blockedPlayer = null;
        this.prevDecisionPlayer = null;

        const roundDeltas = Array(this.numPlayers).fill(0);
        const remainingPips = this.hands.map(h => XDominoEngine.handPoints(h));

        if (finishType === 'X') {
          for (let p = 0; p < this.numPlayers; p++) {
            roundDeltas[p] = (p === finisherSeat) ? -25 : remainingPips[p];
          }
          this.openingPriorityPlayer = finisherSeat;
        } else if (finishType === 'TAYR') {
          for (let p = 0; p < this.numPlayers; p++) {
            roundDeltas[p] = remainingPips[p];
          }
          this.openingPriorityPlayer = finisherSeat;
        } else {
          for (let p = 0; p < this.numPlayers; p++) {
            roundDeltas[p] = remainingPips[p];
          }
          this.openingPriorityPlayer = null;
        }

        for (let p = 0; p < this.numPlayers; p++) {
          this.scores[p] += roundDeltas[p];
        }

        const maxScore = Math.max(...this.scores);
        const topPlayers = [];
        for (let p = 0; p < this.numPlayers; p++) {
          if (this.scores[p] === maxScore) topPlayers.push(p);
        }

        if (maxScore >= this.targetLimit || this.inTieBreaker) {
          if (topPlayers.length === 1) {
            this.matchOver = true;
            this.balaaSeat = topPlayers[0];
          } else {
            this.inTieBreaker = true;
          }
        }

        this.roundSummary = {
          roundNumber: this.roundNumber,
          finishType,
          finisherSeat,
          mandatoryTayr,
          customReason,
          hands: this.hands.map(h => h.map(t => ({ ...t }))),
          remainingPips,
          roundDeltas,
          cumulativeScores: [...this.scores],
          matchOver: this.matchOver,
          balaaSeat: this.balaaSeat,
          inTieBreaker: this.inTieBreaker
        };

        this.logEvent('ROUND_END', this.roundSummary);
      }

      logEvent(type, payload) {
        this.historyLog.push({ ts: Date.now(), type, payload });
      }

      getSnapshot() {
        return {
          numPlayers: this.numPlayers,
          targetLimit: this.targetLimit,
          roundNumber: this.roundNumber,
          scores: [...this.scores],
          hands: this.hands.map(h => h.map(t => ({ ...t }))),
          board: JSON.parse(JSON.stringify(this.board)),
          sealingComplete: this.isSealingComplete(),
          allowedArms: this.getAllowedArms(),
          currentTurn: this.currentTurn,
          turnState: this.turnState,
          blockedPlayer: this.blockedPlayer,
          prevDecisionPlayer: this.prevDecisionPlayer,
          actualOpenerPlayer: this.actualOpenerPlayer,
          mustOpenWithDash: this.mustOpenWithDash,
          lastMove: this.lastMove,
          roundSummary: this.roundSummary,
          matchOver: this.matchOver,
          balaaSeat: this.balaaSeat,
          inTieBreaker: this.inTieBreaker
        };
      }
    }

    /**
     * ============================================================================
     * 3. HARD AI MODULE (XDominoAI)
     * ============================================================================
     */
    const XDominoAI = (() => {
      const clamp01 = v => Math.max(0, Math.min(1, v));

      function getUnseenNumbersCount(engine, mySeat) {
        const seenCounts = Array(7).fill(0);
        const markTile = (t) => {
          seenCounts[t.a]++;
          if (t.b !== t.a) seenCounts[t.b]++;
        };

        for (const t of engine.hands[mySeat]) markTile(t);
        if (engine.board.center) markTile(engine.board.center.tile);
        for (const dir of ['top', 'right', 'bottom', 'left']) {
          for (const item of engine.board.arms[dir].tiles) markTile(item.tile);
        }

        const unseen = Array(7).fill(0);
        for (let n = 0; n <= 6; n++) {
          const totalInDeck = (engine.numPlayers === 3 && n === 0) ? 6 : 7;
          unseen[n] = Math.max(0, totalInDeck - seenCounts[n]);
        }
        return unseen;
      }

      function getInferredWeakNumbersForSeat(engine, targetSeat) {
        const weakNums = new Set();
        for (const ev of engine.publicEvents) {
          if (ev.type === 'BLOCKED' && ev.player === targetSeat) {
            for (const v of ev.openValues || []) {
              if (v !== null && v !== undefined) weakNums.add(v);
            }
          } else if (ev.type === 'GIVE' && ev.to === targetSeat) {
            // Receiving a gift may supply previously missing values.
            weakNums.clear();
          } else if ((ev.type === 'PLAY' || ev.type === 'SUBSTITUTE') && ev.player === targetSeat && ev.tile) {
            weakNums.delete(ev.tile.a);
            weakNums.delete(ev.tile.b);
          }
        }
        return weakNums;
      }

      function getOpenArmValues(engine) {
        const vals = [];
        if (!engine.board?.center) return vals;
        for (const dir of ['top', 'right', 'bottom', 'left']) {
          const v = engine.board.arms[dir]?.openValue;
          if (v !== null && v !== undefined) vals.push(v);
        }
        return vals;
      }

      function buildBlackboard(engine, aiSeat) {
        const myHand = engine.hands[aiSeat] || [];
        const targetLimit = Math.max(1, Number(engine.targetLimit) || 101);
        const myScore = Number(engine.scores?.[aiSeat]) || 0;
        const balaaDanger = clamp01(myScore / targetLimit);
        const nextSeat = engine.nextSeat(aiSeat);
        const nextHandLen = engine.hands[nextSeat]?.length ?? 7;
        let minOppHandLen = 7;
        for (let p = 0; p < engine.numPlayers; p++) {
          if (p !== aiSeat && engine.hands[p]) {
            minOppHandLen = Math.min(minOppHandLen, engine.hands[p].length);
          }
        }
        return {
          engine,
          aiSeat,
          myHand,
          myScore,
          targetLimit,
          balaaDanger,
          unseen: getUnseenNumbersCount(engine, aiSeat),
          nextSeat,
          nextHandLen,
          minOppHandLen,
          nextWeakNums: getInferredWeakNumbersForSeat(engine, nextSeat),
          openValues: getOpenArmValues(engine)
        };
      }

      function scoreMove(bb, move) {
        const { engine, myHand, balaaDanger, unseen, nextHandLen, minOppHandLen, nextWeakNums, openValues } = bb;
        const t = move.tile;
        const remHand = myHand.filter(x => x.id !== t.id);

        // Immediate round finish or X finish (0-0 Balata only left) always wins priority.
        if (remHand.length === 0 || (remHand.length === 1 && XDominoEngine.isBalata(remHand[0]))) {
          return 1000 + XDominoEngine.tilePoints(t);
        }

        const urgency = Math.max(balaaDanger, minOppHandLen <= 2 ? 0.85 : 0);
        const pip01 = XDominoEngine.tilePoints(t) / 12;
        let score = pip01 * (28.8 + 14 * urgency);

        // Shed heavy doubles early before they become unplayable traps.
        if (XDominoEngine.isDouble(t)) {
          const scarcity = clamp01((7 - unseen[t.a]) / 7);
          score += (t.a * 1.9) + 4.5 + scarcity * 3.5;
        }

        let newEndVal = t.a;
        const nextOpenValues = openValues.slice();
        if (move.arm !== 'center') {
          const currentOpen = engine.board.arms[move.arm].openValue;
          newEndVal = (t.a === currentOpen) ? t.b : t.a;
          const idx = nextOpenValues.indexOf(currentOpen);
          if (idx >= 0) nextOpenValues[idx] = newEndVal;
        } else {
          nextOpenValues.push(t.a, t.b);
        }

        // Self-continuity: keep follow-ups on the opened end and broad suit coverage.
        const mySupport = remHand.filter(x => x.a === newEndVal || x.b === newEndVal).length;
        const playableFollowUps = remHand.filter(x =>
          nextOpenValues.some(v => x.a === v || x.b === v)
        ).length;
        score += mySupport * 5.5 + Math.min(3, playableFollowUps) * 2.2;

        // Pressure the next player: exploit inferred missing pips and exhausted numbers.
        const nextThreat = nextHandLen <= 1 ? 1.85 : nextHandLen <= 2 ? 1.35 : 1.0;
        if (nextWeakNums.has(newEndVal)) score += 9.5 * nextThreat;
        if (unseen[newEndVal] === 0 && playableFollowUps > 0) score += 6.0 * nextThreat;
        score += (7 - unseen[newEndVal]) * 1.15;

        // Potential full-board block on the next seat -> triggers free gift / X setup.
        if (nextOpenValues.length > 0 && nextWeakNums.size > 0 && nextOpenValues.every(v => nextWeakNums.has(v))) {
          score += 11.0 * nextThreat;
        }

        // Keep Balata (0-0) protected as a late-game X finisher when possible.
        if (XDominoEngine.isBalata(t) && remHand.length >= 2) {
          score -= 7.5;
        }

        const remPts = XDominoEngine.handPoints(remHand);
        if (remPts <= 5) score += 10 + 4 * balaaDanger;
        return score;
      }

      function difficultyOf(engine) {
        return engine?.botDifficulty === 'easy' ? 'easy' : engine?.botDifficulty === 'medium' ? 'medium' : 'professional';
      }

      function chooseMove(engine, aiSeat) {
        const legalMoves = engine.getLegalMovesForPlayer(aiSeat);
        if (legalMoves.length === 0) return null;
        if (legalMoves.length === 1) return legalMoves[0];

        const bb = buildBlackboard(engine, aiSeat);
        const diff = difficultyOf(engine);
        if (diff === 'easy') {
          let best = legalMoves[0];
          let bestPts = XDominoEngine.tilePoints(best.tile);
          for (let i = 1; i < legalMoves.length; i++) {
            const pts = XDominoEngine.tilePoints(legalMoves[i].tile);
            if (pts > bestPts) {
              bestPts = pts;
              best = legalMoves[i];
            }
          }
          return best;
        }
        let bestMove = legalMoves[0];
        let bestScore = -Infinity;

        for (const move of legalMoves) {
          let score;
          if (diff === 'medium') {
            const t = move.tile;
            const remHand = bb.myHand.filter(x => x.id !== t.id);
            if (remHand.length === 0 || (remHand.length === 1 && XDominoEngine.isBalata(remHand[0]))) {
              score = 1000 + XDominoEngine.tilePoints(t);
            } else {
              let endVal = t.a;
              if (move.arm !== 'center') {
                const open = engine.board.arms[move.arm].openValue;
                endVal = t.a === open ? t.b : t.a;
              }
              const support = remHand.filter(x => x.a === endVal || x.b === endVal).length;
              score = XDominoEngine.tilePoints(t) * 2.2 + (XDominoEngine.isDouble(t) ? 5 : 0) + support * 4;
            }
          } else {
            score = scoreMove(bb, move);
          }
          if (score > bestScore) {
            bestScore = score;
            bestMove = move;
          }
        }
        return bestMove;
      }

      function choosePrevDecision(engine, aiSeat) {
        const opts = engine.getPrevDecisionOptions();
        if (!opts) return null;

        const bb = buildBlackboard(engine, aiSeat);
        let bestSub = null;
        let bestSubScore = -Infinity;
        for (const move of opts.legalSubstituteMoves || []) {
          const s = difficultyOf(engine) === 'easy' ? XDominoEngine.tilePoints(move.tile) : scoreMove(bb, move);
          if (s > bestSubScore) {
            bestSubScore = s;
            bestSub = move;
          }
        }

        if (opts.mandatorySubstitute && bestSub) {
          return { action: 'SUBSTITUTE', tileId: bestSub.tileId, arm: bestSub.arm };
        }

        const myHand = bb.myHand;
        const giveableTiles = myHand.filter(t => opts.giveableTileIds.includes(t.id));
        const diff = difficultyOf(engine);
        if (diff === 'easy') {
          const pick = giveableTiles.reduce((best, t) =>
            XDominoEngine.tilePoints(t) < XDominoEngine.tilePoints(best) ? t : best
          );
          return { action: 'GIVE', tileId: pick.id };
        }
        const blockedSeat = engine.blockedPlayer;
        const blockedHandLen = engine.hands[blockedSeat]?.length ?? 7;
        const blockedWeak = difficultyOf(engine) === 'medium' ? new Set() : getInferredWeakNumbersForSeat(engine, blockedSeat);
        const openSet = new Set(bb.openValues);

        let bestTile = giveableTiles[0];
        let bestGiftScore = -Infinity;

        for (const t of giveableTiles) {
          let score = XDominoEngine.tilePoints(t) * (3.0 + (difficultyOf(engine) === 'medium' ? 0 : 1.5 * bb.balaaDanger));
          if (XDominoEngine.isDouble(t) && !XDominoEngine.isBalata(t)) score += 6.5;
          if (blockedWeak.has(t.a) && blockedWeak.has(t.b)) score += 7.5;
          // Avoid gifting a tile that matches an open arm and immediately frees the blocked seat.
          const feedsOpenEnd = openSet.has(t.a) || openSet.has(t.b);
          if (feedsOpenEnd) score -= (difficultyOf(engine) === 'medium' ? 2.5 : blockedHandLen <= 2 ? 9.0 : 4.5);
          if (XDominoEngine.isBalata(t)) score -= 12;
          if (score > bestGiftScore) {
            bestGiftScore = score;
            bestTile = t;
          }
        }

        // Play optional substitute if it finishes the round (or X) or prevents handing a 1-tile opponent an instant win.
        if (bestSub) {
          const bestGiftFeedsFinisher = difficultyOf(engine) === 'professional' && blockedHandLen <= 1 && bestTile && (openSet.has(bestTile.a) || openSet.has(bestTile.b));
          if (bestSubScore >= 1000 || (bestGiftFeedsFinisher && bestSubScore > 20)) {
            return { action: 'SUBSTITUTE', tileId: bestSub.tileId, arm: bestSub.arm };
          }
        }

        return { action: 'GIVE', tileId: bestTile.id };
      }

      function chooseTayr(engine, aiSeat) {
        if (difficultyOf(engine) !== 'professional') return 'TAYR';
        const bb = buildBlackboard(engine, aiSeat);
        const remHand = bb.myHand;
        const myPts = XDominoEngine.handPoints(remHand);
        if (myPts === 0) return 'TAYR';

        // If close to Balaa, lock in a safe low Tayr instead of gambling for more points.
        if (bb.balaaDanger >= 0.72 && bb.myScore + myPts < bb.targetLimit) {
          return 'TAYR';
        }

        const unseen = bb.unseen;
        let totalUnseenPips = 0;
        let totalUnseenTiles = 0;
        for (let n = 0; n <= 6; n++) {
          totalUnseenPips += n * unseen[n];
          totalUnseenTiles += unseen[n];
        }
        const avgPipPerTile = totalUnseenTiles > 0 ? (totalUnseenPips / totalUnseenTiles) : 3;

        let minEstimatedOppPts = Infinity;
        for (let p = 0; p < engine.numPlayers; p++) {
          if (p === aiSeat) continue;
          const est = engine.hands[p].length * avgPipPerTile;
          if (est < minEstimatedOppPts) minEstimatedOppPts = est;
        }

        if (remHand.length === 1 && minEstimatedOppPts >= 14 && myPts <= 3) {
          return 'CONTINUE';
        }
        return 'TAYR';
      }

      return { chooseMove, choosePrevDecision, chooseTayr };
    })();

    /**
     * ============================================================================
     * 4. AUTOMATED ACCEPTANCE TEST SUITE (XDominoTestSuite)
     * ============================================================================
     */
    const defaultTurnSeconds = 20;
    const matchLimits = [101, 151];
    const matchDurations = [15, 20, 25];
    const fivesDurations = [30, 40, 50];

    function resolveMatchSetting(value, options, fallback) {
      if (value === 'all') return options[Math.floor(Math.random() * options.length)];
      return options.includes(value) ? value : fallback;
    }
    const quickPhrases = ['العب يا معلم! 🎲', 'إكس ولا إيه؟ ⚡', 'يا ساتر قفلت! 🔒', 'تسلم إيدك 👏'];
    const botDelayMs = 2000;

    function matchTurnSeconds(value) {
      return [10, 15, 20, 25, 30, 40, 50].includes(value) ? value : defaultTurnSeconds;
    }

    function resolveRoomTurnSeconds(value, variant) {
      if (variant === 'fives') return fivesDurations.includes(value) ? value : fivesDurations[0];
      return resolveMatchSetting(value, matchDurations, defaultTurnSeconds);
    }

    function finishWithX(hand, tileId) {
      const remaining = hand.filter(tile => tile.id !== tileId);
      return remaining.length === 0 || (remaining.length === 1 && XDominoEngine.isBalata(remaining[0]));
    }

    function playAutomaticAction(engine, seat, prioritizeFinish) {
      if (engine.variant) return engine.playBotAction(seat);
      const hands = engine.hands[seat];
      if (engine.turnState === 'TAYR_PROMPT') {
        const choice = prioritizeFinish ? 'TAYR' : XDominoAI.chooseTayr(engine, seat);
        return engine.resolveTayr(seat, choice).ok;
      }
      if (engine.turnState === 'PREV_DECISION') {
        const options = engine.getPrevDecisionOptions();
        const finish = prioritizeFinish && options.legalSubstituteMoves.find(move => finishWithX(hands, move.tileId));
        if (finish) return engine.playTile(seat, finish.tileId, finish.arm, true).ok;
        const decision = XDominoAI.choosePrevDecision(engine, seat);
        if (!decision) return false;
        return decision.action === 'GIVE'
          ? engine.giveTile(seat, decision.tileId).ok
          : engine.playTile(seat, decision.tileId, decision.arm, true).ok;
      }
      let move;
      if (prioritizeFinish) {
        const legal = engine.getLegalMovesForPlayer(seat);
        move = legal.find(option => finishWithX(hands, option.tileId)) || legal.find(option =>
          XDominoEngine.handPoints(hands.filter(tile => tile.id !== option.tileId)) <= 5
        );
      }
      move ||= XDominoAI.chooseMove(engine, seat);
      if (move) return engine.playTile(seat, move.tileId, move.arm).ok;
      engine.advanceToNextTurn(engine.nextSeat(seat));
      return true;
    }

    function playAutomaticTurn(engine, seat, prioritizeFinish) {
      let played = false;
      // An action can leave the seat holding a follow-up decision.
      for (let i = 0; i < 30 && engine.currentTurn === seat && engine.turnState !== 'ROUND_OVER'; i++) {
        if (!playAutomaticAction(engine, seat, prioritizeFinish)) break;
        played = true;
      }
      return played;
    }


    function rankMatch(scores) {
      return scores.map(score => {
        const place = 1 + scores.filter(other => other < score).length;
        return { place, points: scores.length - place };
      });
    }

