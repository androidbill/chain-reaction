// Puzzles are generated from their number, so everyone gets the same one, and a
// solver checks each: it must be solvable in exactly the allowed moves, with very
// few ways to do it.
import { BOARD_LAYOUT, mulberry32, isCorner, row, col, indexAt, seededShuffle, NONJACK_CODES } from './cards.js';
import { WINDOWS, newSequences, sharedCount } from './rules.js';
import { act, options } from './engine.js';

export const PUZZLE_COUNT = 40;

export function puzzleKind(n) {
  if (n <= 8) return { name: 'Finisher', moves: 1, lines: 1, type: 'finish' };
  if (n <= 18) return { name: 'Set-up', moves: 2, lines: 1, type: 'build' };
  if (n <= 28) return { name: 'Cut and strike', moves: 2, lines: 1, type: 'cut' };
  return n % 2
    ? { name: 'Double', moves: 2, lines: 2, type: 'double' }
    : { name: 'Chain reaction', moves: 1, lines: 2, type: 'blast' };
}

export function puzzleRoom(puzzle, pid, name) {
  return {
    hostId: pid, state: 'playing', paused: false, order: [pid], startedAt: 0,
    players: { [pid]: { name, team: 0, joinedAt: 0 } },
    settings: { teamCount: 2, turnSeconds: 0, need: puzzle.lines, rules: puzzle.rules },
    game: {
      seed: puzzle.n, board: puzzle.board.slice(), hands: { [pid]: puzzle.hand.slice() },
      deck: [], discard: [], sequences: [], turnIndex: 0, turnNo: 1, moveNo: 0,
      currentPlayerId: pid, swapped: false, passes: 0, winnerTeam: null, draw: false,
      lastMove: null, stats: {}, playAgainVotes: {},
    },
  };
}

/** Every way of reaching the goal within `depth` plays, as sets of target cells. */
export function solutions(room, pid, depth, found = new Set(), path = []) {
  if (found.size > 3 || depth === 0) return found;
  const seen = new Set();
  for (const card of options(room.game, 0, room.game.hands[pid]).cards) {
    for (const index of card.targets) {
      const tag = `${card.code}:${index}`;
      if (seen.has(tag)) continue;
      seen.add(tag);
      const res = act(room, pid, { type: 'play', card: card.id, index });
      if (!res.ok) continue;
      const next = [...path, `${card.action}${index}`];
      if (res.game.winnerTeam === 0) found.add(next.slice().sort().join(' '));
      else solutions({ ...room, game: res.game }, pid, depth - 1, found, next);
    }
  }
  return found;
}

function attempt(n, rng) {
  const kind = puzzleKind(n);
  const board = new Array(100).fill(null);
  const pick = (list) => list[Math.floor(rng() * list.length)];
  const shuffle = (list) => seededShuffle(list, (rng() * 2 ** 32) >>> 0);
  const inner = WINDOWS.filter((w) => w.every((i) => !isCorner(i)));
  const hand = [];
  const give = (code) => hand.push(`${code}#${hand.filter((c) => c.startsWith(`${code}#`)).length}`);
  const keepEmpty = new Set();

  /** Fill a line except for `gaps` spaces; returns the gaps. */
  const prepare = (window, gaps) => {
    const open = shuffle(window).slice(0, gaps);
    for (const i of window) if (!open.includes(i)) board[i] = 0;
    for (const i of open) keepEmpty.add(i);
    return open;
  };

  if (kind.type === 'finish' || kind.type === 'build') {
    for (const gap of prepare(pick(inner), kind.moves)) give(BOARD_LAYOUT[gap]);
  } else if (kind.type === 'cut') {
    const [gap] = prepare(pick(inner), 1);
    board[gap] = 1;
    give(BOARD_LAYOUT[gap]);
    give(pick(['JS', 'JC']));
  } else if (kind.type === 'double') {
    const a = pick(inner);
    const b = pick(inner.filter((w) => sharedCount(w, a) === 0));
    const [ga] = prepare(a, 1);
    const [gb] = prepare(b, 1);
    give(BOARD_LAYOUT[ga]);
    give(BOARD_LAYOUT[gb]);
  } else {
    // A line whose shockwave shoves one of your chips into a second line.
    const a = pick(inner);
    const cell = pick(a);
    const [dr, dc] = pick([[-1, 0], [1, 0], [0, -1], [0, 1]]);
    const loose = indexAt(row(cell) + dr, col(cell) + dc);
    const landing = loose === -1 ? -1 : indexAt(row(loose) + dr, col(loose) + dc);
    if (loose === -1 || landing === -1 || isCorner(loose) || isCorner(landing) || a.includes(loose) || a.includes(landing)) return null;
    const b = pick(inner.filter((w) => w.includes(landing) && !w.includes(loose) && sharedCount(w, a) === 0));
    if (!b) return null;
    for (const i of b) if (i !== landing) board[i] = 0;
    board[loose] = 0;
    keepEmpty.add(landing);
    const [gap] = prepare(a, 1);
    give(BOARD_LAYOUT[gap]);
  }

  // Scatter other chips and spare cards so the answer doesn't jump out.
  const free = shuffle(board.map((v, i) => i).filter((i) => !isCorner(i) && board[i] == null && !keepEmpty.has(i)));
  for (const i of free.slice(0, 10 + Math.floor(rng() * 8))) board[i] = 1;
  for (const i of free.slice(20, 24 + Math.floor(rng() * 6))) board[i] = 0;
  while (hand.length < 5) give(pick(NONJACK_CODES));

  // No line may already be finished.
  for (const w of WINDOWS) if (w.every((i) => isCorner(i) || board[i] === 0)) return null;

  const puzzle = {
    n, ...kind, board, hand: shuffle(hand),
    rules: kind.type === 'blast' ? 'blast' : 'classic',
  };
  const room = puzzleRoom(puzzle, 'solver', '');
  if (kind.moves > 1 && solutions(room, 'solver', kind.moves - 1).size) return null;
  const answers = solutions(room, 'solver', kind.moves);
  if (!answers.size || answers.size > 2) return null;
  return puzzle;
}

export function makePuzzle(n) {
  const rng = mulberry32(n * 7919 + 13);
  for (let tries = 0; tries < 4000; tries++) {
    const puzzle = attempt(n, rng);
    if (puzzle) return puzzle;
  }
  return null;
}
