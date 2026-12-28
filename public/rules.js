// Pure rules — no DOM, no Firebase. Unit-tested in plain Node.
import {
  BOARD_SIZE, BOARD_LAYOUT, isCorner, isOneEyedJack, isTwoEyedJack, isJack,
  boardIndicesFor, indexAt, row, col, sequencesNeededToWin,
} from './cards.js';

const DIRECTIONS = [[0, 1], [1, 0], [1, 1], [1, -1]];

/** Every possible run of five cells on the board. */
export const WINDOWS = (() => {
  const out = [];
  for (let i = 0; i < BOARD_SIZE * BOARD_SIZE; i++) {
    for (const [dr, dc] of DIRECTIONS) {
      const cells = [];
      for (let k = 0; k < 5; k++) {
        const idx = indexAt(row(i) + dr * k, col(i) + dc * k);
        if (idx === -1) break;
        cells.push(idx);
      }
      if (cells.length === 5) out.push(cells);
    }
  }
  return out;
})();

export const WINDOWS_BY_CELL = (() => {
  const out = Array.from({ length: BOARD_SIZE * BOARD_SIZE }, () => []);
  for (const w of WINDOWS) for (const i of w) out[i].push(w);
  return out;
})();

/** Chips that belong to a completed line can never be removed. */
export function lockedSet(sequences) {
  const set = new Set();
  for (const s of sequences || []) for (const i of s.cells) if (!isCorner(i)) set.add(i);
  return set;
}

export function legalTargets(board, code, team, locked = new Set()) {
  if (isTwoEyedJack(code)) {
    const targets = [];
    for (let i = 0; i < board.length; i++) if (!isCorner(i) && board[i] == null) targets.push(i);
    return { action: 'place', targets };
  }
  if (isOneEyedJack(code)) {
    const targets = [];
    for (let i = 0; i < board.length; i++) {
      if (board[i] != null && board[i] !== team && !locked.has(i)) targets.push(i);
    }
    return { action: 'remove', targets };
  }
  return { action: 'place', targets: boardIndicesFor(code).filter((i) => board[i] == null) };
}

/** A dead card is a non-jack whose two spaces are both covered. */
export function isDeadCard(board, code) {
  return !isJack(code) && boardIndicesFor(code).every((i) => board[i] != null);
}

export function sharedCount(a, b) {
  let n = 0;
  for (const x of a) if (b.includes(x)) n++;
  return n;
}

/**
 * Lines newly completed by `team` putting a chip on `index`. Lines already on the
 * books are never re-derived, so a completed line (and its locked chips) is
 * permanent. A new line may reuse at most one space from each of the team's others.
 */
export function newSequences(board, existing, team, index) {
  const mine = (existing || []).filter((s) => s.team === team).map((s) => s.cells);
  const candidates = WINDOWS_BY_CELL[index].filter((w) =>
    w.every((i) => isCorner(i) || board[i] === team) && mine.every((m) => sharedCount(m, w) <= 1));
  // A single chip can finish two lines at once (nine in a row). Try each
  // candidate as the first pick and keep the largest compatible set.
  let best = [];
  for (let start = 0; start < candidates.length; start++) {
    const chosen = [candidates[start]];
    for (const c of candidates) {
      if (chosen.every((x) => sharedCount(x, c) <= 1)) chosen.push(c);
    }
    if (chosen.length > best.length) best = chosen;
  }
  return best.map((cells) => ({ team, cells: cells.slice() }));
}

export function lineCounts(sequences, teamCount) {
  const counts = new Array(teamCount).fill(0);
  for (const s of sequences || []) counts[s.team]++;
  return counts;
}

/** Lines needed to win. Blast mode asks for one more, since lines come faster. */
export function linesToWin(settings) {
  if (settings.need) return settings.need; // puzzles
  return sequencesNeededToWin(settings.teamCount) + (settings.rules === 'blast' ? 1 : 0);
}

export function winnerFrom(sequences, teamCount, need = sequencesNeededToWin(teamCount)) {
  const i = lineCounts(sequences, teamCount).findIndex((c) => c >= need);
  return i === -1 ? null : i;
}

/** Cells where some team needs exactly one more chip to finish a line. */
export function threatCells(board, sequences, teamCount) {
  const out = new Map();
  for (let team = 0; team < teamCount; team++) {
    const mine = (sequences || []).filter((s) => s.team === team).map((s) => s.cells);
    for (const w of WINDOWS) {
      let have = 0;
      let gap = -1;
      let gaps = 0;
      for (const i of w) {
        if (isCorner(i) || board[i] === team) have++;
        else if (board[i] == null) { gap = i; gaps++; }
      }
      if (have === 4 && gaps === 1 && mine.every((m) => sharedCount(m, w) <= 1)) out.set(gap, team);
    }
  }
  return out;
}

const ORTHOGONAL = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const DIAGONAL = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

/**
 * Blast mode. Each new line sends out a shockwave: opponent chips touching it
 * are destroyed, and the mover's own loose chips touching it are shoved one
 * space outward. A shoved chip that completes a line blasts again. Chips already
 * in a line are never affected. Mutates board and sequences; returns the waves.
 */
export function blast(board, sequences, made, team) {
  const waves = [];
  let fresh = made;
  while (fresh.length) {
    const locked = lockedSet(sequences);
    const removed = [];
    const pushes = [];
    const seen = new Set();
    // Straight neighbours first, so chips fly directly away from the line.
    for (const offsets of [ORTHOGONAL, DIAGONAL]) {
      for (const seq of fresh) {
        for (const cell of seq.cells) {
          for (const [dr, dc] of offsets) {
            const n = indexAt(row(cell) + dr, col(cell) + dc);
            if (n === -1 || seen.has(n) || locked.has(n) || isCorner(n) || board[n] == null) continue;
            seen.add(n);
            if (board[n] !== team) removed.push({ i: n, team: board[n] });
            else pushes.push({ from: n, dr, dc });
          }
        }
      }
    }
    for (const r of removed) board[r.i] = null;
    const moved = [];
    for (const p of pushes) {
      const to = indexAt(row(p.from) + p.dr, col(p.from) + p.dc);
      if (to === -1 || isCorner(to) || board[to] != null) continue;
      board[to] = team;
      board[p.from] = null;
      moved.push({ from: p.from, to });
    }
    const next = [];
    for (const m of moved) {
      for (const s of newSequences(board, sequences.concat(next), team, m.to)) next.push(s);
    }
    sequences.push(...next);
    waves.push({ removed, moved, lines: next.length });
    fresh = next;
  }
  return waves;
}

export { BOARD_LAYOUT, sequencesNeededToWin };
