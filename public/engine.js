// Game state transitions. Solo, bots and online all go through act(), so the rules
// only live in one place. Everything here is plain JSON (safe for Firestore).
import {
  buildShuffledDeck, seededShuffle, instanceCode, handSizeForPlayerCount,
  isTwoEyedJack, isOneEyedJack,
} from './cards.js';
import {
  legalTargets, isDeadCard, lockedSet, newSequences, winnerFrom, linesToWin, blast, threatCells,
} from './rules.js';

/** Alternate teams around the table. */
export function turnOrder(players, { shuffle = false, rng = Math.random } = {}) {
  const byTeam = new Map();
  const ids = Object.keys(players).sort((a, b) => players[a].joinedAt - players[b].joinedAt);
  for (const id of ids) {
    const t = players[id].team;
    if (!byTeam.has(t)) byTeam.set(t, []);
    byTeam.get(t).push(id);
  }
  if (shuffle) {
    for (const list of byTeam.values()) {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
    }
  }
  const teams = [...byTeam.keys()].sort((a, b) => a - b);
  const order = [];
  for (let i = 0; order.length < ids.length; i++) {
    for (const t of teams) if (i < byTeam.get(t).length) order.push(byTeam.get(t)[i]);
  }
  return order;
}

export function createGame(order, seed = (Math.random() * 2 ** 32) >>> 0) {
  const deck = buildShuffledDeck(seed);
  const size = handSizeForPlayerCount(order.length);
  const hands = {};
  for (const id of order) hands[id] = deck.splice(0, size);
  return {
    seed,
    board: new Array(100).fill(null),
    hands,
    deck,
    discard: [],
    sequences: [],
    turnIndex: 0,
    turnNo: 1,
    moveNo: 0,
    currentPlayerId: order[0],
    swapped: false,
    passes: 0,
    winnerTeam: null,
    draw: false,
    lastMove: null,
    stats: {},
    playAgainVotes: {},
  };
}

/** What the player holding `hand` can do right now. */
export function options(game, team, hand) {
  const locked = lockedSet(game.sequences);
  const cards = (hand || []).map((id) => {
    const code = instanceCode(id);
    const { action, targets } = legalTargets(game.board, code, team, locked);
    return { id, code, action, targets, dead: isDeadCard(game.board, code) };
  });
  const canPlay = cards.some((c) => c.targets.length > 0);
  const canSwap = !game.swapped && cards.some((c) => c.dead);
  return { cards, canPlay, canSwap, mustPass: !canPlay && !canSwap };
}

function draw(game, hand) {
  if (game.deck.length === 0 && game.discard.length > 0) {
    game.deck = seededShuffle(game.discard, (game.seed + game.moveNo) >>> 0);
    game.discard = [];
  }
  if (game.deck.length > 0) hand.push(game.deck.shift());
}

function endTurn(game, order) {
  game.turnIndex = (game.turnIndex + 1) % order.length;
  game.currentPlayerId = order[game.turnIndex];
  game.turnNo++;
  game.swapped = false;
}

function bump(game, pid, key, by = 1) {
  const s = game.stats[pid] || { cards: 0, wilds: 0, cuts: 0, lines: 0 };
  game.stats = { ...game.stats, [pid]: { ...s, [key]: (s[key] || 0) + by } };
}

/**
 * action: {type:'play', card, index} | {type:'swap', card} | {type:'pass'} | {type:'timeout'}
 * Returns {ok:false, reason} or {ok:true, game, finished}. Never mutates the input.
 */
export function act(room, pid, action) {
  const prev = room.game;
  if (!prev || room.state !== 'playing' || room.paused) return { ok: false, reason: 'not-playing' };
  if (prev.currentPlayerId !== pid) return { ok: false, reason: 'not-your-turn' };
  const game = JSON.parse(JSON.stringify(prev));
  const team = room.players[pid].team;
  const teamCount = room.settings.teamCount;
  const hand = game.hands[pid] || [];
  const move = { type: action.type, pid, team };
  game.moveNo++;

  if (action.type === 'play') {
    if (!hand.includes(action.card)) return { ok: false, reason: 'card-not-in-hand' };
    const code = instanceCode(action.card);
    const { action: kind, targets } = legalTargets(game.board, code, team, lockedSet(game.sequences));
    const index = action.index;
    if (!targets.includes(index)) return { ok: false, reason: 'illegal-target' };
    move.code = code;
    move.action = kind;
    move.index = index;
    move.removed = kind === 'remove' ? game.board[index] : null;
    // Taking the space an opponent needed counts as a block.
    const threat = kind === 'place' ? threatCells(game.board, game.sequences, teamCount).get(index) : undefined;
    move.blocked = threat !== undefined && threat !== team;
    if (move.blocked) bump(game, pid, 'blocks');
    game.board[index] = kind === 'place' ? team : null;
    hand.splice(hand.indexOf(action.card), 1);
    game.discard.push(action.card);
    draw(game, hand);
    bump(game, pid, 'cards');
    if (isTwoEyedJack(code)) bump(game, pid, 'wilds');
    if (isOneEyedJack(code)) bump(game, pid, 'cuts');
    const made = kind === 'place' ? newSequences(game.board, game.sequences, team, index) : [];
    move.lines = made.length;
    move.waves = [];
    if (made.length) {
      const before = game.sequences.length;
      game.sequences = game.sequences.concat(made);
      if (room.settings.rules === 'blast') move.waves = blast(game.board, game.sequences, made, team);
      for (let i = before; i < game.sequences.length; i++) game.sequences[i] = { ...game.sequences[i], by: pid };
      move.total = game.sequences.length - before;
      bump(game, pid, 'lines', move.total);
      const hit = move.waves.reduce((n, w) => n + w.removed.length, 0);
      if (hit) bump(game, pid, 'blasted', hit);
    }
    game.passes = 0;
    game.winnerTeam = winnerFrom(game.sequences, teamCount, linesToWin(room.settings));
    if (game.winnerTeam == null) endTurn(game, room.order);
  } else if (action.type === 'swap') {
    if (game.swapped) return { ok: false, reason: 'already-swapped' };
    if (!hand.includes(action.card)) return { ok: false, reason: 'card-not-in-hand' };
    if (!isDeadCard(game.board, instanceCode(action.card))) return { ok: false, reason: 'not-dead' };
    move.code = instanceCode(action.card);
    hand.splice(hand.indexOf(action.card), 1);
    game.discard.push(action.card);
    draw(game, hand);
    game.swapped = true; // the turn continues
  } else if (action.type === 'pass' || action.type === 'timeout') {
    if (action.type === 'pass' && !options(prev, team, hand).mustPass) return { ok: false, reason: 'can-still-play' };
    game.passes++;
    // Two full silent rounds means nobody can (or will) move again.
    if (game.passes >= room.order.length * 2) game.draw = true;
    else endTurn(game, room.order);
  } else {
    return { ok: false, reason: 'unknown-action' };
  }

  game.hands[pid] = hand;
  move.no = game.moveNo;
  game.lastMove = move;
  return { ok: true, game, finished: game.winnerTeam != null || game.draw };
}
