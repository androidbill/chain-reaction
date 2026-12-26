// Bots score every legal move by looking at every five-space line it touches. They
// only see what a player would (the board and their own hand) and go through the
// same act() as everyone else.
import { isCorner, isTwoEyedJack, isOneEyedJack, boardIndicesFor, isJack } from './cards.js';
import { WINDOWS_BY_CELL, sharedCount } from './rules.js';
import { options } from './engine.js';

// noise: randomness in judgement. attack/defense: what it cares about. plan: whether
// it values lines its other cards can continue. blunder: chance of a random move.
export const LEVELS = {
  easy: { noise: 80, attack: 0.9, defense: 0.45, plan: 0, blunder: 0.45 },
  medium: { noise: 20, attack: 1, defense: 0.75, plan: 0.4, blunder: 0.18 },
  hard: { noise: 1, attack: 1.05, defense: 1, plan: 1, blunder: 0 },
};

const BUILD = [1, 5, 22, 110, 20000];
const BLOCK = [0, 3, 14, 140, 6000];
const BOT_NAMES = ['Ada', 'Bram', 'Cleo', 'Dex', 'Etta', 'Finch', 'Gus', 'Hazel', 'Ivo', 'Juno', 'Kit', 'Lark'];

export function botName(used, rng = Math.random) {
  const pool = BOT_NAMES.filter((n) => !used.includes(n));
  return pool.length ? pool[Math.floor(rng() * pool.length)] : `Bot ${used.length + 1}`;
}

function read(board, window, team) {
  let mine = 0;
  let theirs = 0;
  let their = null;
  let mixed = false;
  for (const i of window) {
    if (isCorner(i)) continue;
    const v = board[i];
    if (v == null) continue;
    if (v === team) mine++;
    else {
      if (their != null && their !== v) mixed = true;
      their = v;
      theirs++;
    }
  }
  const corners = window.filter(isCorner).length;
  return { mine: mine + corners, theirs: theirs + corners, raw: { mine, theirs }, their, mixed };
}

function usable(sequences, team, window) {
  return sequences.every((s) => s.team !== team || sharedCount(s.cells, window) <= 1);
}

function placeValue(game, index, team, cfg, handSpots) {
  let build = 0;
  let block = 0;
  for (const w of WINDOWS_BY_CELL[index]) {
    const r = read(game.board, w, team);
    if (r.raw.theirs === 0 && usable(game.sequences, team, w)) {
      const n = Math.min(4, r.mine);
      let v = BUILD[n];
      if (cfg.plan && n < 4) {
        const follow = w.filter((i) => i !== index && handSpots.has(i)).length;
        v *= 1 + cfg.plan * 0.35 * follow;
      }
      build += v;
    }
    if (r.raw.mine === 0 && r.raw.theirs > 0 && !r.mixed && usable(game.sequences, r.their, w)) {
      block += BLOCK[Math.min(4, r.theirs)];
    }
  }
  return build * cfg.attack + block * cfg.defense;
}

function removeValue(game, index, team, cfg) {
  const owner = game.board[index];
  let v = 0;
  for (const w of WINDOWS_BY_CELL[index]) {
    const r = read(game.board, w, team);
    if (r.raw.mine === 0 && !r.mixed && usable(game.sequences, owner, w)) {
      v += BLOCK[Math.min(4, r.theirs)] * cfg.defense;
    } else if (r.raw.theirs === 1) {
      v += BUILD[Math.min(3, r.mine)] * 0.5 * cfg.attack; // reopens one of our lines
    }
  }
  return v;
}

/** Returns an action for act(). */
export function chooseAction(game, team, pid, cfg = LEVELS.medium, rng = Math.random) {
  const hand = game.hands[pid] || [];
  const opts = options(game, team, hand);
  if (opts.canSwap) return { type: 'swap', card: opts.cards.find((c) => c.dead).id };
  if (!opts.canPlay) return { type: 'pass' };

  if (rng() < cfg.blunder) {
    const plain = opts.cards.filter((c) => !isJack(c.code) && c.targets.length);
    if (plain.length) {
      const c = plain[Math.floor(rng() * plain.length)];
      return { type: 'play', card: c.id, index: c.targets[Math.floor(rng() * c.targets.length)] };
    }
  }

  const handSpots = new Set();
  for (const c of opts.cards) {
    if (!isJack(c.code)) for (const i of boardIndicesFor(c.code)) if (game.board[i] == null) handSpots.add(i);
  }

  let best = null;
  let bestScore = -Infinity;
  for (const c of opts.cards) {
    for (const index of c.targets) {
      let score = c.action === 'remove'
        ? removeValue(game, index, team, cfg) - 45
        : placeValue(game, index, team, cfg, handSpots);
      // Hold jacks back unless they're worth much more than an ordinary card.
      if (isTwoEyedJack(c.code)) score -= 160;
      else if (isOneEyedJack(c.code)) score -= 30;
      score += rng() * cfg.noise;
      if (score > bestScore) { bestScore = score; best = { type: 'play', card: c.id, index }; }
    }
  }
  return best;
}
