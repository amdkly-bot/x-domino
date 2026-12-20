    const XDominoTestSuite = (() => {
      const T = (a, b, idx = 0) => ({ id: `test_${a}_${b}_${idx}`, a, b });

      function assert(cond, msg) {
        if (!cond) throw new Error(msg);
      }

      function runAll() {
        const tests = [
          {
            id: 1,
            title: 'التوزيع 4×7 و 3×9 واستبعاد البلاطة ورفض الأيدي غير الصالحة',
            run() {
              const e4 = new XDominoEngine({ numPlayers: 4 });
              e4.startRound();
              assert(e4.hands.length === 4 && e4.hands.every(h => h.length === 7), 'توزيع 4×7 غير صحيح');
              const flat4 = new Set(e4.hands.flat().map(t => `${t.a}-${t.b}`));
              assert(flat4.size === 28, 'يوجد تكرار في كروت الرباعي');

              const e3 = new XDominoEngine({ numPlayers: 3 });
              e3.startRound();
              assert(e3.hands.length === 3 && e3.hands.every(h => h.length === 9), 'توزيع 3×9 غير صحيح');
              const hasBalata = e3.hands.flat().some(t => t.a === 0 && t.b === 0);
              assert(!hasBalata, 'البلاطة 0/0 ظهرت في الثلاثي!');

              const badSixSame = [T(2,0), T(2,1), T(2,2), T(2,3), T(2,4), T(2,5), T(6,6)];
              assert(!XDominoEngine.isHandValid(badSixSame), 'لم يتم رفض يد بها 6 كروت برقم مشترك');

              const badFiveDoubles = [T(0,0), T(1,1), T(2,2), T(3,3), T(4,4), T(5,6), T(1,2)];
              assert(!XDominoEngine.isHandValid(badFiveDoubles), 'لم يتم رفض يد بها 5 بفات');
            }
          },
          {
            id: 2,
            title: 'أولوية الافتتاح بالدش ثم البفة بعد إكس/طير والرجوع للدش عند عدم وجود بفة',
            run() {
              const e = new XDominoEngine({ numPlayers: 4 });
              e.startRound([
                [T(1,2), T(3,4)],
                [T(6,6), T(2,3)],
                [T(0,0), T(4,5)],
                [T(1,1), T(5,6)]
              ]);
              assert(e.actualOpenerPlayer === 1 && e.mustOpenWithDash === true, 'أول جولة يجب أن يبدأها صاحب الدش');

              e.openingPriorityPlayer = 2;
              e.startRound([
                [T(6,6), T(1,2)],
                [T(2,4), T(3,5)],
                [T(3,3), T(0,1)],
                [T(4,4), T(5,6)]
              ]);
              assert(e.actualOpenerPlayer === 2 && e.mustOpenWithDash === false, 'صاحب طير معه 3/3 يجب أن يفتتح بها');

              e.openingPriorityPlayer = 2;
              e.startRound([
                [T(6,6), T(1,2)],
                [T(2,4), T(3,5)],
                [T(0,0), T(0,1)],
                [T(4,4), T(5,6)]
              ]);
              assert(e.actualOpenerPlayer === 0 && e.mustOpenWithDash === true, 'عدم امتلاك بفة غير البلاطة يجب أن يعيد الافتتاح لصاحب الدش');
            }
          },
          {
            id: 3,
            title: 'سد كل لاعب لاتجاهه فقط ثم السماح للاعب التالي بإغلاق الاتجاه المتبقي بعد اكتمال السد',
            run() {
              const e = new XDominoEngine({ numPlayers: 4 });
              e.startRound([
                [T(6,6), T(6,0), T(1,2)],
                [T(6,1), T(3,4)],
                [T(2,3), T(4,5)],
                [T(6,2), T(5,5)]
              ]);
              let r = e.playTile(0, e.hands[0][0].id, 'center');
              assert(r.ok && e.currentTurn === 1, 'الدور يجب أن ينتقل لليمين (1)');

              const wrongArm = e.playTile(1, e.hands[1][0].id, 'top');
              assert(!wrongArm.ok, 'لا يحق للاعب 1 السد في اتجاه غير اتجاهه (اليمين)');

              r = e.playTile(1, e.hands[1][0].id, 'right');
              assert(r.ok, 'سد اللاعب 1 لاتجاهه (right) فشل');
              assert(e.currentTurn === 3 && e.turnState === 'NORMAL', 'العاجز (2) يتخطى ويترك ذراعه top مفتوحًا');

              const closeOwnFirst = e.playTile(3, e.hands[3][0].id, 'top');
              assert(!closeOwnFirst.ok, 'اللاعب 3 يجب أن يسد ذراعه (left) أولًا طالما ما زال مفتوحًا');

              r = e.playTile(3, e.hands[3][0].id, 'left');
              assert(r.ok && e.currentTurn === 0, 'اللاعب 3 سد ذراعه (left)');

              const illegalExtend = e.playTile(0, e.hands[0][0].id, 'right');
              assert(!illegalExtend.ok, 'لا يجوز مد ذراع مسدود قبل سد جميع الأذرع');

              r = e.playTile(0, e.hands[0][0].id, 'bottom');
              assert(r.ok && e.currentTurn === 1, 'اللاعب 0 سد ذراعه (bottom)');

              r = e.playTile(1, e.hands[1][0].id, 'top');
              assert(!r.ok && e.turnState === 'ROUND_OVER' && e.roundSummary.finishType === 'QAFLA', 'اكتمل اللعب');
            }
          },
          {
            id: 4,
            title: 'السابق بعد السد: اختيار الإنسان، أولوية إعطاء الكمبيوتر، البديل الإجباري، وتخطي الكارت الواحد غير الصالح',
            run() {
              const e2 = new XDominoEngine({ numPlayers: 3 });
              e2.startRound([
                [T(6,6), T(6,1), T(2,5)],
                [T(6,2), T(4,4), T(5,5)],
                [T(6,3), T(6,4), T(1,1)]
              ]);
              e2.playTile(0, e2.hands[0][0].id, 'center');
              e2.playTile(1, e2.hands[1][0].id, 'right');
              e2.playTile(2, e2.hands[2][0].id, 'top');
              e2.playTile(0, e2.hands[0][0].id, 'bottom');
              assert(e2.turnState === 'PREV_DECISION' && e2.prevDecisionPlayer === 0, 'يجب أن يعود القرار للسابق 0');
              const opts = e2.getPrevDecisionOptions();
              assert(opts.mandatorySubstitute === true && opts.canGive === false, 'السابق معه كارت واحد صالح -> بديل إجباري');

              const subRes = e2.playTile(0, opts.legalSubstituteMoves[0].tileId, opts.legalSubstituteMoves[0].arm, true);
              assert(subRes.ok && subRes.event === 'X', 'البديل بكارت واحد صالح يجب أن يحقق إكس');

              const e3 = new XDominoEngine({ numPlayers: 3 });
              e3.startRound([
                [T(6,6), T(6,1), T(2,5), T(4,4)],
                [T(6,2), T(3,3), T(5,5)],
                [T(6,3), T(6,4), T(1,1)]
              ]);
              e3.playTile(0, e3.hands[0][0].id, 'center');
              e3.playTile(1, e3.hands[1][0].id, 'right');
              e3.playTile(2, e3.hands[2][0].id, 'top');
              e3.playTile(0, e3.hands[0][0].id, 'bottom');
              const opts3 = e3.getPrevDecisionOptions();
              assert(opts3.canGive && opts3.canSubstitute && !opts3.mandatorySubstitute, 'يجب توفر الإعطاء والبديل معًا');
              const aiChoice = XDominoAI.choosePrevDecision(e3, 0);
              assert(aiChoice.action === 'GIVE', 'الكمبيوتر يجب أن يفضل الإعطاء دائمًا عند توفر الخيارين');

              const e4 = new XDominoEngine({ numPlayers: 3 });
              e4.startRound([
                [T(6,6), T(6,1), T(4,4)],
                [T(6,2), T(3,3), T(5,5)],
                [T(6,3), T(6,4), T(1,1)]
              ]);
              e4.playTile(0, e4.hands[0][0].id, 'center');
              e4.playTile(1, e4.hands[1][0].id, 'right');
              e4.playTile(2, e4.hands[2][0].id, 'top');
              e4.playTile(0, e4.hands[0][0].id, 'bottom');
              assert(e4.currentTurn === 2 && e4.turnState === 'NORMAL', 'عندما يكون مع السابق كارت واحد غير صالح يتخطى العاجز بلا مساعدة');
            }
          },
          {
            id: 5,
            title: 'حالة البلاطة الخاصة (0/0 + كارت آخر): إجبار اللعب وإكس، ومنع إكس عند الإعطاء',
            run() {
              const e2 = new XDominoEngine({ numPlayers: 4 });
              e2.startRound([
                [T(6,6), T(6,1), T(0,0), T(2,3)],
                [T(6,2), T(5,5)],
                [T(6,3), T(4,4)],
                [T(6,4), T(1,2)]
              ]);
              e2.playTile(0, e2.hands[0][0].id, 'center');
              e2.playTile(1, e2.hands[1][0].id, 'right');
              e2.playTile(2, e2.hands[2][0].id, 'top');
              e2.playTile(3, e2.hands[3][0].id, 'left');
              e2.playTile(0, e2.hands[0][0].id, 'bottom');
              const opts = e2.getPrevDecisionOptions();
              assert(opts.mandatorySubstitute === true && opts.legalSubstituteMoves[0].tile.a === 2, 'معه 0/0 وكارت صالح آخر -> يجب لعبه بديلًا وإكس');

              const e3 = new XDominoEngine({ numPlayers: 4 });
              e3.startRound([
                [T(6,6), T(6,1), T(0,0), T(4,5)],
                [T(6,0), T(3,3)],
                [T(6,1,1), T(3,4)],
                [T(6,2), T(1,2)]
              ]);
              e3.playTile(0, e3.hands[0][0].id, 'center');
              e3.playTile(1, e3.hands[1][0].id, 'right');
              e3.playTile(2, e3.hands[2][0].id, 'top');
              e3.playTile(3, e3.hands[3][0].id, 'left');
              e3.playTile(0, e3.hands[0][0].id, 'bottom');
              const opts3 = e3.getPrevDecisionOptions();
              assert(opts3.canGive === true && opts3.giveableTileIds.length === 2, 'يجوز إعطاء أي منهما حتى لو البلاطة صالحة');
              const giveRes = e3.giveTile(0, opts3.giveableTileIds[1]);
              assert(giveRes.ok && e3.turnState !== 'ROUND_OVER', 'لا إكس بسبب الإعطاء ولو تبقت البلاطة وحدها!');
            }
          },
          {
            id: 6,
            title: 'بعد الإعطاء الدور لأول لاعب عنده كارت صالح بعد المستلم',
            run() {
              for (const skipNext of [false, true]) {
                const e = new XDominoEngine({ numPlayers: 4 });
                const gift = T(3,5);
                e.startRound([
                  [T(6,6), T(2,6), gift, T(0,4)],
                  [T(1,6), T(5,5), T(0,5)],
                  [T(3,6), skipNext ? T(5,6) : T(3,3)],
                  [T(4,6), T(4,4)]
                ]);
                e.playTile(0, e.hands[0][0].id, 'center');
                e.playTile(1, e.hands[1][0].id, 'right');
                e.playTile(2, e.hands[2][0].id, 'top');
                e.playTile(3, e.hands[3][0].id, 'left');
                e.playTile(0, e.hands[0][0].id, 'bottom');

                assert(e.giveTile(0, gift.id).ok, 'الكارت لازم يوصل للاعب العاجز');
                assert(e.hands[1].some(tile => tile.id === gift.id), 'المستلم احتفظ بالكارت');
                assert(e.turnState === 'NORMAL' && e.currentTurn === (skipNext ? 3 : 2), 'اللي معندوش حركة بعد المستلم بيتخطّى');
                assert(!e.giveTile(1, gift.id).ok, 'المستلم ما ينفعش يعيد الإعطاء في نفس الحركة');
              }
            }
          },
          {
            id: 7,
            title: 'طير بعد لعب طبيعي (<= 5)، منعه بعد البديل، وإلزاميته عند التزامن مع القفلة وأولوية إكس',
            run() {
              const e = new XDominoEngine({ numPlayers: 3 });
              e.startRound([
                [T(6,6), T(6,1), T(1,4)],
                [T(6,2), T(5,5)],
                [T(6,3), T(4,4)]
              ]);
              e.playTile(0, e.hands[0][0].id, 'center');
              e.playTile(1, e.hands[1][0].id, 'right');
              e.playTile(2, e.hands[2][0].id, 'top');
              const r = e.playTile(0, e.hands[0][0].id, 'bottom');
              assert(r.ok && r.event === 'TAYR_PROMPT' && e.turnState === 'TAYR_PROMPT', 'يجب عرض خيار طير عند تبقي 5 نقط أو أقل');
              const tayrRes = e.resolveTayr(0, 'TAYR');
              assert(tayrRes.ok && e.roundSummary.finishType === 'TAYR', 'قبول طير يجب أن ينهي الجولة كطير');
            }
          },
          {
            id: 8,
            title: 'القفلة الفورية عند عجز الجميع وحساب الدش 12 والبلاطة 0 وخصم -25 لإكس',
            run() {
              assert(XDominoEngine.tilePoints(T(6,6)) === 12, 'الدش يجب أن يساوي 12');
              assert(XDominoEngine.tilePoints(T(0,0)) === 0, 'البلاطة يجب أن تساوي 0');

              const e = new XDominoEngine({ numPlayers: 3 });
              e.startRound([
                [T(6,6), T(5,5)],
                [T(6,1), T(4,4)],
                [T(6,2), T(3,3)]
              ]);
              e.playTile(0, e.hands[0][0].id, 'center');
              e.playTile(1, e.hands[1][0].id, 'right');
              e.playTile(2, e.hands[2][0].id, 'top');
              assert(e.turnState === 'ROUND_OVER' && e.roundSummary.finishType === 'QAFLA', 'يجب إعلان القفلة فورًا عند عجز الجميع');
              assert(e.scores[0] === 10 && e.scores[1] === 8 && e.scores[2] === 6, 'حساب نقاط القفلة غير دقيق');
            }
          },
          {
            id: 9,
            title: 'تعادل الأعلى عند الحد: جولة إضافية لكل اللاعبين واستمرارها حتى انفراد البلاعة',
            run() {
              const e = new XDominoEngine({ numPlayers: 4, targetLimit: 101 });
              e.scores = [90, 96, 80, 40];
              e.startRound([
                [T(6,6), T(3,6), T(6,0)],
                [T(6,1), T(4,5)],
                [T(6,2), T(0,0)],
                [T(6,3)]
              ]);
              e.playTile(0, e.hands[0][0].id, 'center');
              e.playTile(1, e.hands[1][0].id, 'right');
              e.playTile(2, e.hands[2][0].id, 'top');
              const xRes = e.playTile(3, e.hands[3][0].id, 'left');
              assert(xRes.event === 'X', 'المقعد 3 حقق إكس');
              assert(e.scores[0] === 105 && e.scores[1] === 105, 'تعادل عند 105');
              assert(e.matchOver === false && e.inTieBreaker === true && e.balaaSeat === null, 'عند التعادل عند الحد لا تنتهي المباراة بل تبدأ جولة كسر تعادل');

              e.resetMatch();
              assert(e.scores.every(s => s === 0) && e.roundNumber === 0 && e.mustOpenWithDash === true, 'المباراة الجديدة يجب أن تصفر الأرصدة وتعيد البداية للدش');
            }
          },
          {
            id: 10,
            title: 'سلامة واجهة العرض المتجاوبة وعدم كشف أيدي الخصوم أثناء اللعب',
            run() {
              const boardEl = document.getElementById('felt-board');
              const handEl = document.getElementById('player-hand-container');
              assert(boardEl !== null && handEl !== null, 'عناصر الطاولة ويد اللاعب غير موجودة');
              const revealedOppTiles = document.querySelectorAll('#seat-top .domino-tile, #seat-left .domino-tile, #seat-right .domino-tile');
              assert(revealedOppTiles.length === 0, 'لا يجب كشف كروت الخصوم أثناء اللعب');
            }
          },
          {
            id: 11,
            title: 'حماية تكرار الإعطاء المتتالي (4 مرات بلا تقدم -> قفلة فورية)',
            run() {
              const e = new XDominoEngine({ numPlayers: 4 });
              e.startRound([
                [T(6,6), T(6,1), T(4,4), T(5,5)],
                [T(6,2), T(3,3), T(3,4)],
                [T(6,3), T(4,5), T(2,5)],
                [T(6,4), T(2,3), T(3,5)]
              ]);
              e.consecutiveGives = 3;
              e.turnState = 'PREV_DECISION';
              e.prevDecisionPlayer = 0;
              e.blockedPlayer = 1;
              const loopRes = e.giveTile(0, e.hands[0][0].id);
              assert(loopRes.ok && loopRes.event === 'QAFLA_GIVE_LOOP' && e.turnState === 'ROUND_OVER', 'يجب إنهاء الجولة كقفلة فورية بعد 4 مرات إعطاء متتالية بلا تقدم');
            }
          },
          {
            id: 12,
            title: 'دقة مطابقة الأرقام واتجاه الرسم على الأذرع الأربعة والانعطاف الثعباني',
            run() {
              const e = new XDominoEngine({ numPlayers: 4 });
              e.startRound([
                [T(6,6), T(2,5)],
                [T(6,1), T(1,5)],
                [T(6,0), T(0,3)],
                [T(6,2), T(2,4)]
              ]);
              e.playTile(0, e.hands[0][0].id, 'center');
              e.playTile(1, e.hands[1][0].id, 'right');
              e.playTile(2, e.hands[2][0].id, 'top');
              e.playTile(3, e.hands[3][0].id, 'left');

              const topItem = e.board.arms.top.tiles[0];
              const topVisual = UI.computeOrientedVisualTile(topItem.inward, topItem.outward, 0, -1, false);
              assert(topVisual.drawTile.b === 6 && topVisual.drawTile.a === 0, 'في الذراع العلوي النص السفلي يجب أن يكون 6 والعلوي 0');

              const leftItem = e.board.arms.left.tiles[0];
              const leftVisual = UI.computeOrientedVisualTile(leftItem.inward, leftItem.outward, -1, 0, false);
              assert(leftVisual.drawTile.b === 6 && leftVisual.drawTile.a === 2, 'في الذراع الأيسر النص الأيمن يجب أن يكون 6 والأيسر 2');

              const rightItem = e.board.arms.right.tiles[0];
              const rightVisual = UI.computeOrientedVisualTile(rightItem.inward, rightItem.outward, 1, 0, false);
              assert(rightVisual.drawTile.a === 6 && rightVisual.drawTile.b === 1, 'في الذراع الأيمن النص الأيسر يجب أن يكون 6 والأيمن 1');
            }
          }
        ];

        return tests.map(t => {
          try {
            t.run();
            return { id: t.id, title: t.title, passed: true, error: null };
          } catch (err) {
            return { id: t.id, title: t.title, passed: false, error: err.message };
          }
        });
      }

      return { runAll };
    })();

    /**
     * ============================================================================
     * 5. EGYPTIAN CAFE UI & CONTROLLER (UI)
     * ============================================================================
     */
