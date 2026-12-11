const cafeItems = Object.freeze({
  cafe: { group: 'theme', label: 'القهوة المصرية الكلاسيكية', cost: 0 },
  navy: { group: 'theme', label: 'الكحلي المودرن', cost: 20 },
  ivory: { group: 'skin', label: 'العاج الكلاسيكي', cost: 0 },
  noir: { group: 'skin', label: 'أبيض وأسود لامع', cost: 0 },
  gold: { group: 'skin', label: 'الذهبي الملكي', cost: 30 }
});
const cafeThrows = Object.freeze({
  laugh: ['😂','ضحك',0], angry: ['😠','زعلان',0], clap: ['👏','عفارم',0], shock: ['😲','يا نهار أبيض',0], wink: ['😉','غمزة',0],
  tea: ['🫖','كوباية شاي',2], tomato: ['🍅','طماطم',2], rose: ['🌹','وردة',2], tarboosh: ['🧢','طربوش',3], applause: ['👏','تصفيق',3]
});
function cafeAwards(engine, seat) {
  const result = engine.roundSummary;
  if (!result) return 0;
  if (engine.variant) {
    const wonRound = result.finisherSeat === seat || (engine.classicScoring === 'pairs' &&
      result.finisherSeat != null && (result.finisherSeat + 2) % 4 === seat);
    return (wonRound ? 5 : 0) + (engine.matchOver && engine.scores[seat] === Math.max(...engine.scores) ? 15 : 0);
  }
  const wonRound = result.finisherSeat != null ? result.finisherSeat === seat :
    result.roundDeltas[seat] === Math.min(...result.roundDeltas);
  return (wonRound ? 5 : 0) + (engine.matchOver && xKingSeat(engine.balaaSeat, engine.scores.length) === seat ? 15 : 0);
}
