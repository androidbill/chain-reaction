// Local player profile: settings, XP, unlocks, journey progress, records.

import { mulberry32, seededShuffle } from './cards.js';

const KEY = 'cr_profile_v2';

const QUEST_POOL = [
  { id: 'win', text: 'Win a match', goal: 1, measure: (m) => (m.won ? 1 : 0) },
  { id: 'win2', text: 'Win 2 matches', goal: 2, measure: (m) => (m.won ? 1 : 0) },
  { id: 'play3', text: 'Play 3 matches', goal: 3, measure: () => 1 },
  { id: 'lines', text: 'Complete 3 lines', goal: 3, measure: (m) => m.lines },
  { id: 'cuts', text: 'Cut 2 chips', goal: 2, measure: (m) => m.cuts },
  { id: 'wilds', text: 'Play 2 wild jacks', goal: 2, measure: (m) => m.wilds },
  { id: 'blocks', text: 'Block 2 opponent lines', goal: 2, measure: (m) => m.blocks },
  { id: 'diagonal', text: 'Complete a diagonal line', goal: 1, measure: (m) => m.diagonal },
  { id: 'corner', text: 'Complete a line using a corner', goal: 1, measure: (m) => m.corner },
  { id: 'blast', text: 'Play a Blast match', goal: 1, measure: (m) => (m.rules === 'blast' ? 1 : 0) },
  { id: 'blasted', text: 'Blast away 6 chips', goal: 6, measure: (m) => m.blasted },
];
export const QUEST_XP = 60;

/** Today's three quests, with progress. Resets when the date changes. */
export function todaysQuests(p) {
  const day = todayKey();
  if (p.quests?.day !== day) p.quests = { day, progress: {} };
  return seededShuffle(QUEST_POOL, daySeed(day)).slice(0, 3)
    .map((q) => ({ ...q, have: Math.min(q.goal, p.quests.progress[q.id] || 0) }));
}

const keyTime = (key) => { const [y, m, d] = key.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const dailyNumber = (key) => Math.round((keyTime(key) - Date.UTC(2026, 11, 1)) / 864e5) + 1;
/** Weekend deals are played in Blast mode. */
export const dailyRules = (key) => ([0, 6].includes(new Date(keyTime(key)).getUTCDay()) ? 'blast' : 'classic');

/** Consecutive days with a Daily Deal played, ending today (or yesterday). */
export function dailyStreak(p, today = todayKey()) {
  const at = (t) => new Date(t).toISOString().slice(0, 10);
  let t = keyTime(today);
  if (!p.daily[at(t)]) t -= 864e5;
  let n = 0;
  while (p.daily[at(t)]) { n++; t -= 864e5; }
  return n;
}

export function shareText(p, key, url) {
  const r = p.daily[key];
  const won = r === 'win' || r?.won;
  const bits = [`Chain Reaction Daily #${dailyNumber(key)}${dailyRules(key) === 'blast' ? ' 💥' : ''}`];
  if (r && typeof r === 'object') {
    bits.push(`${won ? 'Won' : 'Lost'} in ${r.cards} cards`);
    bits.push(`${'💙'.repeat(r.lines)}${r.lines && r.opp ? ' vs ' : ''}${'🩷'.repeat(r.opp)}`);
  } else bits.push(won ? 'Won' : 'Played');
  bits.push(`🔥 ${dailyStreak(p, key)} day streak`, url);
  return bits.filter(Boolean).join('\n');
}

/** A puzzle pays out the first time it's solved. */
export function solvePuzzle(p, n) {
  if (p.puzzles[n]) return 0;
  const xp = 25 + Math.ceil(n / 10) * 10;
  p.puzzles[n] = true;
  p.xp += xp;
  saveProfile(p);
  return xp;
}

/** Running score against a friend. */
export function recordRivalry(p, id, name, won) {
  const f = p.friends[id] || { w: 0, l: 0 };
  p.friends[id] = { name, w: f.w + (won ? 1 : 0), l: f.l + (won ? 0 : 1) };
  saveProfile(p);
}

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
  { id: 'reaction', name: 'Chain Reaction', text: 'Set off a second blast', test: (p, m) => !!m && m.chain > 0 },
  { id: 'puzzler', name: 'Puzzler', text: 'Solve 20 puzzles', test: (p) => Object.keys(p.puzzles).length >= 20 },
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
    quests: null,
    puzzles: {},
    friends: {},
    rules: 'classic',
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
    p.daily[match.dayKey] = { won: match.won, cards: match.cards, lines: match.teamLines, opp: match.opponentLines };
    if (match.won) { t.dailyWins++; gains.push(['Daily Deal', 120]); }
  }

  const quests = todaysQuests(p);
  let finished = 0;
  for (const q of quests) {
    const now = Math.min(q.goal, q.have + q.measure(match));
    p.quests.progress[q.id] = now;
    if (now >= q.goal && q.have < q.goal) { gains.push([`Quest: ${q.text}`, QUEST_XP]); finished++; }
  }
  if (finished && todaysQuests(p).every((q) => q.have >= q.goal)) gains.push(['All quests done', 100]);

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
