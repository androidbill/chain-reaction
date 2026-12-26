// Local player profile: settings, XP, unlocks, journey progress, records.

const KEY = 'cr_profile_v2';

export const RIVALS = [
  { id: 'pip', name: 'Pip', title: 'The Newcomer', glyph: 'sprout', color: '#3f9d6a', teams: 2,
    line: 'First game? Mine too!', ai: { noise: 70, attack: 0.8, defense: 0.25, plan: 0, blunder: 0.6 } },
  { id: 'marlow', name: 'Marlow', title: 'The Wanderer', glyph: 'compass', color: '#3f79b8', teams: 2,
    line: 'I go where the cards take me.', ai: { noise: 45, attack: 1, defense: 0.45, plan: 0, blunder: 0.48 } },
  { id: 'juniper', name: 'Juniper', title: 'The Trickster', glyph: 'fox', color: '#c96a2c', teams: 2,
    line: 'Careful. I like taking chips.', ai: { noise: 25, attack: 0.9, defense: 1.1, plan: 0.2, blunder: 0.34 } },
  { id: 'bastion', name: 'Bastion', title: 'The Wall', glyph: 'shield', color: '#6f7f99', teams: 2,
    line: 'You will not get five.', ai: { noise: 10, attack: 0.6, defense: 1.6, plan: 0.2, blunder: 0.24 } },
  { id: 'volta', name: 'Volta', title: 'The Sprinter', glyph: 'bolt', color: '#c7a021', teams: 2,
    line: 'Blink and I have a line.', ai: { noise: 8, attack: 1.5, defense: 0.7, plan: 0.9, blunder: 0.16 } },
  { id: 'twins', name: 'Sable & Orin', title: 'The Pincer', glyph: 'eye', color: '#8a4fc4', teams: 3,
    line: 'Two of us. One of you.', ai: { noise: 8, attack: 1, defense: 1, plan: 0.7, blunder: 0.14 } },
  { id: 'nyx', name: 'Nyx', title: 'The Night Player', glyph: 'moon', color: '#3a3f8f', teams: 2,
    line: 'I have been waiting for you.', ai: { noise: 3, attack: 1.1, defense: 1.05, plan: 1, blunder: 0.05 } },
  { id: 'architect', name: 'The Architect', title: 'Grand Champion', glyph: 'crown', color: '#a8323f', teams: 2,
    line: 'Every line on this table is mine.', ai: { noise: 0, attack: 1.15, defense: 1.15, plan: 1.4, blunder: 0 } },
];

export const ACHIEVEMENTS = [
  { id: 'first-link', name: 'First Link', text: 'Complete your first line', test: (p) => p.totals.lines >= 1 },
  { id: 'first-win', name: 'Spark', text: 'Win a match', test: (p) => p.totals.wins >= 1 },
  { id: 'streak3', name: 'On a Roll', text: 'Win 3 in a row', test: (p) => p.totals.bestStreak >= 3 },
  { id: 'streak7', name: 'Unstoppable', text: 'Win 7 in a row', test: (p) => p.totals.bestStreak >= 7 },
  { id: 'clean', name: 'Clean Sweep', text: 'Win without the other side completing a line', test: (p, m) => !!m && m.won && m.opponentLines === 0 },
  { id: 'purist', name: 'No Jacks Needed', text: 'Win without playing a jack', test: (p, m) => !!m && m.won && m.wilds === 0 && m.cuts === 0 },
  { id: 'surgeon', name: 'Surgeon', text: 'Cut 25 chips', test: (p) => p.totals.cuts >= 25 },
  { id: 'quick', name: 'Lightning', text: 'Win using 12 cards or fewer', test: (p, m) => !!m && m.won && m.cards <= 12 },
  { id: 'daily', name: 'Regular', text: 'Win 5 Daily Deals', test: (p) => p.totals.dailyWins >= 5 },
  { id: 'social', name: 'Table Talk', text: 'Finish a game with friends', test: (p) => p.totals.online >= 1 },
  { id: 'champion', name: 'Champion', text: 'Defeat The Architect', test: (p) => (p.journey.architect || 0) > 0 },
  { id: 'perfect', name: 'Constellation', text: 'Earn every star in the Journey', test: (p) => RIVALS.every((r) => p.journey[r.id] === 3) },
];

function defaults() {
  const calm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  return {
    xp: 0,
    theme: 'neon',
    chip: 'classic',
    settings: { sound: true, music: false, haptics: true, alerts: true, calm, soloTimer: 0 },
    totals: { games: 0, wins: 0, lines: 0, cuts: 0, wilds: 0, streak: 0, bestStreak: 0, dailyWins: 0, online: 0 },
    journey: {},
    achievements: {},
    daily: {},
    seenHowTo: false,
  };
}

export function loadProfile() {
  const base = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    return {
      ...base, ...saved,
      settings: { ...base.settings, ...saved.settings },
      totals: { ...base.totals, ...saved.totals },
    };
  } catch {
    return base;
  }
}

export function saveProfile(p) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage unavailable */ }
}

export const xpForLevel = (level) => 100 * (level - 1) + 40 * (level - 1) * (level - 2);
export function levelInfo(xp) {
  let level = 1;
  while (xp >= xpForLevel(level + 1)) level++;
  const from = xpForLevel(level);
  const to = xpForLevel(level + 1);
  return { level, into: xp - from, span: to - from, pct: (xp - from) / (to - from) };
}

export function todayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function daySeed(key) {
  let h = 2166136261;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function starsFor(match) {
  if (!match.won) return 0;
  return 1 + (match.opponentLines === 0 ? 1 : 0) + (match.cards <= 22 ? 1 : 0);
}

/**
 * match: {won, draw, lines, opponentLines, cards, wilds, cuts, mode, rivalId, level, dayKey}
 * Mutates the profile and returns what was earned.
 */
export function recordMatch(p, match) {
  const before = levelInfo(p.xp).level;
  const t = p.totals;
  t.games++;
  t.lines += match.lines;
  t.cuts += match.cuts;
  t.wilds += match.wilds;
  if (match.won) {
    t.wins++;
    t.streak++;
    t.bestStreak = Math.max(t.bestStreak, t.streak);
  } else if (!match.draw) {
    t.streak = 0;
  }
  if (match.mode === 'online') t.online++;

  const gains = [['Match played', 30]];
  if (match.won) gains.push(['Victory', match.level === 'hard' ? 110 : match.level === 'easy' ? 60 : 85]);
  if (match.lines) gains.push([`${match.lines} line${match.lines > 1 ? 's' : ''}`, match.lines * 20]);
  if (match.won && t.streak > 1) gains.push([`${t.streak} win streak`, Math.min(50, t.streak * 10)]);

  let stars = 0;
  if (match.mode === 'journey') {
    stars = starsFor(match);
    const had = p.journey[match.rivalId] || 0;
    if (stars > had) {
      gains.push([`${stars - had} new star${stars - had > 1 ? 's' : ''}`, (stars - had) * 60]);
      p.journey[match.rivalId] = stars;
    }
  }
  if (match.mode === 'daily' && !p.daily[match.dayKey]) {
    p.daily[match.dayKey] = match.won ? 'win' : 'loss';
    if (match.won) { t.dailyWins++; gains.push(['Daily Deal', 120]); }
  }

  const unlocked = [];
  for (const a of ACHIEVEMENTS) {
    if (!p.achievements[a.id] && a.test(p, match)) {
      p.achievements[a.id] = Date.now();
      unlocked.push(a);
      gains.push([a.name, 75]);
    }
  }

  const xpBefore = p.xp;
  p.xp += gains.reduce((sum, g) => sum + g[1], 0);
  saveProfile(p);
  return { gains, unlocked, stars, xpBefore, xpAfter: p.xp, levelBefore: before, levelAfter: levelInfo(p.xp).level };
}
