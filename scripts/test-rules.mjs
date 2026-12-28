// Plain-Node tests for the rules, engine and bots.
import assert from 'node:assert/strict';
import { boardIndicesFor, handSizeForPlayerCount, BOARD_LAYOUT, mulberry32 } from '../public/cards.js';
import { legalTargets, isDeadCard, newSequences, lockedSet, winnerFrom, threatCells, blast, linesToWin } from '../public/rules.js';
import { act, createGame, options, turnOrder } from '../public/engine.js';
import { chooseAction, LEVELS } from '../public/bot.js';
import { RIVALS } from '../public/profile.js';

const empty = () => new Array(100).fill(null);
const room = (players, teamCount = 2, seed = 1) => {
  const order = turnOrder(players);
  return { state: 'playing', paused: false, players, order, settings: { teamCount }, game: createGame(order, seed) };
};
const two = { a: { team: 0, joinedAt: 0 }, b: { team: 1, joinedAt: 1 } };

assert.deepEqual([2, 3, 4, 6, 8, 10, 12].map(handSizeForPlayerCount), [7, 6, 6, 5, 4, 3, 3]);

// targets: normal, wild, cut (never own or locked chips)
{
  const b = empty();
  assert.deepEqual(legalTargets(b, '7H', 0).targets, boardIndicesFor('7H'));
  assert.equal(legalTargets(b, 'JH', 0).targets.length, 96);
  b[15] = 0; b[16] = 1; b[17] = 1;
  assert.deepEqual(legalTargets(b, 'JS', 0, new Set([17])), { action: 'remove', targets: [16] });
}

// dead cards are covered non-jacks only
{
  const b = empty();
  for (const i of boardIndicesFor('3D')) b[i] = 0;
  assert.equal(isDeadCard(b, '3D'), true);
  assert.equal(isDeadCard(b, 'JS'), false);
}

// lines: corners are wild, six in a row is one line, nine is two, shared space allowed once
{
  const b = empty();
  for (const i of [1, 2, 3, 4]) b[i] = 0;
  const first = newSequences(b, [], 0, 4);
  assert.equal(first.length, 1);
  b[5] = 0;
  assert.equal(newSequences(b, first, 0, 5).length, 0);
  assert.deepEqual([...lockedSet(first)].sort((x, y) => x - y), [1, 2, 3, 4]);

  const nine = empty();
  for (let c = 0; c < 9; c++) nine[50 + c] = 0;
  assert.equal(newSequences(nine, [], 0, 54).length, 2);

  const cross = empty();
  for (const i of [1, 2, 3, 4]) cross[i] = 0;
  const row = newSequences(cross, [], 0, 1);
  for (const i of [11, 21, 31, 41]) cross[i] = 0;
  const col = newSequences(cross, row, 0, 41);
  assert.equal(col.length, 1);
  assert.equal(winnerFrom([...row, ...col], 2), 0);
  assert.equal(winnerFrom(row, 3), 0);
}

// threats
{
  const b = empty();
  for (const i of [52, 53, 54, 55]) b[i] = 1;
  assert.deepEqual([...threatCells(b, [], 2).keys()].sort(), [51, 56]);
}

// engine: play, draw, turn passes; input is not mutated; wrong player rejected
{
  const r = room(two);
  const before = JSON.stringify(r);
  const { cards } = options(r.game, 0, r.game.hands.a);
  const c = cards.find((x) => x.targets.length);
  assert.equal(act(r, 'b', { type: 'play', card: c.id, index: c.targets[0] }).ok, false);
  assert.equal(act(r, 'a', { type: 'play', card: c.id, index: 0 }).ok, false);
  const res = act(r, 'a', { type: 'play', card: c.id, index: c.targets[0] });
  assert.ok(res.ok);
  assert.equal(res.game.currentPlayerId, 'b');
  assert.equal(res.game.hands.a.length, 7);
  assert.equal(JSON.stringify(r), before);
}

// engine: a dead card swap keeps the turn, once
{
  const r = room(two);
  const code = BOARD_LAYOUT[1];
  r.game.hands.a = [`${code}#0`, `${code}#1`];
  for (const i of boardIndicesFor(code)) r.game.board[i] = 1;
  const res = act(r, 'a', { type: 'swap', card: `${code}#0` });
  assert.ok(res.ok);
  assert.equal(res.game.currentPlayerId, 'a');
  assert.equal(act({ ...r, game: res.game }, 'a', { type: 'swap', card: `${code}#1` }).ok, false);
}

// engine: can't pass while a move exists; timeouts rotate
{
  const r = room(two);
  assert.equal(act(r, 'a', { type: 'pass' }).ok, false);
  assert.equal(act(r, 'a', { type: 'timeout' }).game.currentPlayerId, 'b');
}

// every table size and every bot finishes real games
{
  const configs = [[2, 2], [3, 3], [4, 2], [6, 3], [12, 2], [12, 3]];
  const ais = [...Object.values(LEVELS), ...RIVALS.map((x) => x.ai)];
  let n = 0;
  for (const [count, teams] of configs) {
    for (let g = 0; g < 12; g++) {
      const players = Object.fromEntries(Array.from({ length: count }, (_, i) => [`p${i}`, { team: i % teams, joinedAt: i }]));
      let r = room(players, teams, 1000 + n);
      let steps = 0;
      while (r.state === 'playing') {
        const pid = r.game.currentPlayerId;
        const action = chooseAction(r.game, players[pid].team, pid, ais[(n + players[pid].team) % ais.length]);
        const res = act(r, pid, action);
        assert.ok(res.ok, `${res.reason} ${JSON.stringify(action)}`);
        r = { ...r, game: res.game, state: res.finished ? 'finished' : 'playing' };
        assert.ok(++steps < 1500, 'game never ends');
      }
      n++;
    }
  }
}

// hard should comfortably beat easy
{
  let wins = 0;
  const rng = mulberry32(42); // seeded, so the result doesn't vary run to run
  for (let g = 0; g < 80; g++) {
    const hardTeam = g % 2;
    let r = room(two, 2, 5000 + g);
    while (r.state === 'playing') {
      const pid = r.game.currentPlayerId;
      const team = two[pid].team;
      const res = act(r, pid, chooseAction(r.game, team, pid, team === hardTeam ? LEVELS.hard : LEVELS.easy, rng));
      r = { ...r, game: res.game, state: res.finished ? 'finished' : 'playing' };
    }
    if (r.game.winnerTeam === hardTeam) wins++;
  }
  console.log(`hard beat easy ${wins}/80`);
  assert.ok(wins >= 46);
}

// blast mode: opponents destroyed, own chips shoved, a shove can chain
{
  const b = empty();
  for (const i of [52, 53, 54, 55, 56]) b[i] = 0;
  b[43] = 1; // opponent touching the line
  b[44] = 0; // ours, shoved up to 34, finishing row 3
  for (const i of [30, 31, 32, 33]) b[i] = 0;
  const seqs = newSequences(b, [], 0, 52);
  const made = seqs.slice();
  const waves = blast(b, seqs, made, 0);
  assert.equal(b[43], null);
  assert.equal(b[34], 0);
  assert.equal(seqs.length, 2);
  assert.equal(waves[0].lines, 1);
}
{
  assert.equal(linesToWin({ teamCount: 2 }), 2);
  assert.equal(linesToWin({ teamCount: 2, rules: 'blast' }), 3);
  let chains = 0; let hits = 0; let moves = 0;
  for (let g = 0; g < 120; g++) {
    let r = room(two, 2, 9000 + g);
    r.settings.rules = 'blast';
    let steps = 0;
    while (r.state === 'playing') {
      const pid = r.game.currentPlayerId;
      const res = act(r, pid, chooseAction(r.game, two[pid].team, pid, LEVELS.medium));
      assert.ok(res.ok, res.reason);
      const w = res.game.lastMove.waves || [];
      chains += w.filter((x) => x.lines).length;
      hits += w.reduce((n, x) => n + x.removed.length, 0);
      r = { ...r, game: res.game, state: res.finished ? 'finished' : 'playing' };
      assert.ok(++steps < 2000, 'blast game never ends');
    }
    moves += r.game.moveNo;
  }
  console.log(`blast: ${Math.round(moves / 120)} moves a game, ${(hits / 120).toFixed(1)} chips blasted, ${chains}/120 chain reactions`);
}

console.log('All tests passed.');
