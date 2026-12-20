const cafeItems = Object.freeze({
  cafe: { group: 'theme', label: 'القهوة المصرية الكلاسيكية', cost: 0 },
  navy: { group: 'theme', label: 'الكحلي المودرن', cost: 150 },
  khan: { group: 'theme', label: 'خان الخليلي · عنابي وذهبي', cost: 300 },
  vip: { group: 'theme', label: 'صالون VIP · أسود وذهبي', cost: 650 },
  ivory: { group: 'skin', label: 'العاج الكلاسيكي', cost: 0 },
  noir: { group: 'skin', label: 'أبيض وأسود لامع', cost: 120 },
  emerald: { group: 'skin', label: 'الزمردي الملكي', cost: 280 },
  gold: { group: 'skin', label: 'الذهبي الملكي', cost: 500 },
  crystal: { group: 'skin', label: 'الألماسي المضيء', cost: 750 },
  char_afandi: { group: 'avatar', avatarId: 'afandi', label: 'الأفندي', cost: 100 },
  char_mansour: { group: 'avatar', avatarId: 'mansour', label: 'القبطان', cost: 150 },
  char_gaber: { group: 'avatar', avatarId: 'gaber', label: 'الصعيدي', cost: 200 },
  char_fouad: { group: 'avatar', avatarId: 'fouad', label: 'الحاج فؤاد', cost: 250 },
  char_pasha: { group: 'avatar', avatarId: 'pasha', label: 'الباشا', cost: 450 },
  char_moallema: { group: 'avatar', avatarId: 'moallema', label: 'المعلمة توحة', cost: 500 },
  char_khawaga: { group: 'avatar', avatarId: 'khawaga', label: 'الخواجة', cost: 600 },
  char_king: { group: 'avatar', avatarId: 'king', label: 'ملك الترابيزة', cost: 800 },
  throw_shibshib: { group: 'throw', throwKey: 'shibshib', label: 'شبشب القهوة', cost: 150 },
  throw_coffee: { group: 'throw', throwKey: 'coffee', label: 'قهوة مظبوط', cost: 200 },
  throw_bomb: { group: 'throw', throwKey: 'bomb', label: 'قنبلة إكس', cost: 350 },
  victory_classic: { group: 'victory', label: 'الاحتفال العادي', cost: 0 },
  victory_confetti: { group: 'victory', label: 'كونفيتي القهوة', cost: 180 },
  victory_coins: { group: 'victory', label: 'مطر الكوينز الذهبي', cost: 350 },
  victory_fireworks: { group: 'victory', label: 'ألعاب نارية ملكية', cost: 650 }
});
const cafeThrows = Object.freeze({
  laugh: ['😂','ضحك',0], angry: ['😠','زعلان',0], clap: ['👏','عفارم',0], shock: ['😲','يا نهار أبيض',0], wink: ['😉','غمزة',0],
  tea: ['🫖','كوباية شاي',2], tomato: ['🍅','طماطم',2], rose: ['🌹','وردة',2], tarboosh: ['🧢','طربوش',3], applause: ['👏','تصفيق',3],
  shibshib: ['🩴','شبشب القهوة',3,'throw_shibshib'], coffee: ['☕','قهوة مظبوط',3,'throw_coffee'], bomb: ['💥','قنبلة إكس',5,'throw_bomb']
});
function cafeAvatarShopId(charId) {
  const key = 'char_' + charId;
  return Object.hasOwn(cafeItems, key) ? key : null;
}
const cafeBoardBotRewards = Object.freeze({ easy: 4, medium: 6, professional: 8 });
const cafeBoardBotDailyCap = 10;
function cafeBoardBotReward(level) {
  return cafeBoardBotRewards[level] ?? cafeBoardBotRewards.medium;
}
function cafeAwards(engine, seat, solo = false) {
  const result = engine.roundSummary;
  if (!result) return 0;
  const roundPts = solo ? 3 : 5;
  const matchPts = solo ? 7 : 15;
  if (engine.variant) {
    const wonRound = result.finisherSeat === seat || (engine.classicScoring === 'pairs' &&
      result.finisherSeat != null && (result.finisherSeat + 2) % 4 === seat);
    return (wonRound ? roundPts : 0) + (engine.matchOver && engine.scores[seat] === Math.max(...engine.scores) ? matchPts : 0);
  }
  const wonRound = result.finisherSeat != null ? result.finisherSeat === seat :
    result.roundDeltas[seat] === Math.min(...result.roundDeltas);
  return (wonRound ? roundPts : 0) + (engine.matchOver && xKingSeat(engine.balaaSeat, engine.scores.length) === seat ? matchPts : 0);
}
