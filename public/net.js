// Online rooms on Firestore. Loaded only when someone plays with friends, so the
// rest of the game starts instantly and works offline.
import { firebaseConfig } from './firebase-config.js';
import { act, createGame, turnOrder } from './engine.js';
import { ROOM_WORDS } from './words.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
export const MAX_PLAYERS = 12;
export const PROTOCOL = 5; // 5: sides can change color

let fs = null;
let db = null;

export async function connect() {
  if (db) return;
  const [app, store] = await Promise.all([import(`${SDK}firebase-app.js`), import(`${SDK}firebase-firestore.js`)]);
  fs = store;
  // Long polling over XHR: iOS Safari stalls the default stream on cold starts.
  db = store.initializeFirestore(app.initializeApp(firebaseConfig), {
    experimentalAutoDetectLongPolling: true,
    useFetchStreams: false,
  });
}

const ref = (code) => fs.doc(db, 'rooms', code);
const within = (promise, ms = 12000) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error('The server did not answer. Check your connection.')), ms)),
]);

function makeCode() {
  return ROOM_WORDS[Math.floor(Math.random() * ROOM_WORDS.length)];
}

export async function createRoom(player, teamCount) {
  await within(connect());
  for (let i = 0; i < 20; i++) {
    const code = makeCode();
    // Words are reused once a day-old room has expired.
    const taken = await within(fs.getDoc(ref(code)));
    if (taken.exists() && taken.data().expiresAt > Date.now()) continue;
    await within(fs.setDoc(ref(code), {
      v: PROTOCOL,
      code,
      createdAt: Date.now(),
      expiresAt: Date.now() + 24 * 3600 * 1000,
      hostId: player.id,
      state: 'lobby',
      paused: false,
      settings: { teamCount, rules: 'classic', turnSeconds: 45 },
      players: { [player.id]: { name: player.name, team: 0, joinedAt: Date.now() } },
      order: [],
      game: null,
    }));
    return code;
  }
  throw new Error('Could not create a room. Try again.');
}

/** Change a side's color, unless another side already has it. */
export function setColor(code, team, color, defaults) {
  return transact(code, (room) => {
    const colors = [...(room.settings.teamColors || defaults.slice(0, room.settings.teamCount))];
    if (colors.includes(color)) return null;
    colors[team] = color;
    return { 'settings.teamColors': colors };
  });
}

export function smallestTeam(players, teamCount) {
  const counts = new Array(teamCount).fill(0);
  for (const p of Object.values(players)) if (p.team >= 0 && p.team < teamCount) counts[p.team]++;
  return counts.indexOf(Math.min(...counts));
}

/** Runs `fn(room)` in a transaction; fn returns a patch, or null to do nothing. */
async function transact(code, fn) {
  return within(fs.runTransaction(db, async (tx) => {
    const snap = await tx.get(ref(code));
    if (!snap.exists()) throw new Error('That room no longer exists.');
    const patch = fn(snap.data());
    if (patch) tx.update(ref(code), patch);
    return !!patch;
  }));
}

export async function joinRoom(code, player) {
  await within(connect());
  await transact(code, (room) => {
    if (room.v !== PROTOCOL) throw new Error('That room was made with an older version. Ask the host to refresh and make a new one.');
    if (room.players[player.id]) return room.players[player.id].left ? { [`players.${player.id}.left`]: false } : null;
    if (room.state !== 'lobby') throw new Error('That game already started.');
    if (Object.keys(room.players).length >= MAX_PLAYERS) throw new Error(`Room is full (max ${MAX_PLAYERS}).`);
    return {
      [`players.${player.id}`]: { name: player.name, team: -1, joinedAt: Date.now() },
    };
  });
}

export async function watch(code, onRoom, onGone, onError) {
  await within(connect());
  return fs.onSnapshot(ref(code), { includeMetadataChanges: true }, (snap) => {
    if (snap.exists()) onRoom(snap.data());
    else if (!snap.metadata.fromCache) onGone();
  }, onError);
}

export const update = (code, patch) => within(fs.updateDoc(ref(code), patch));

export function leaveLobby(code, pid) {
  return transact(code, (room) => {
    if (room.state !== 'lobby' || !room.players[pid]) return null;
    const patch = { [`players.${pid}`]: fs.deleteField() };
    if (room.hostId === pid) {
      const next = Object.keys(room.players).find((id) => id !== pid && !room.players[id].isBot);
      if (next) patch.hostId = next;
    }
    return patch;
  });
}

function dealPatch(room, order) {
  return {
    state: 'playing', paused: false, pausedBy: null, order,
    game: createGame(order), startedAt: Date.now(), finishedAt: null,
  };
}

export function start(code) {
  return transact(code, (room) => {
    if (room.state !== 'lobby') return null;
    // Anyone who hasn't picked a color fills the emptiest side.
    const players = { ...room.players };
    const moved = {};
    for (const [id, p] of Object.entries(players)) {
      if (p.team >= 0) continue;
      const team = smallestTeam(players, room.settings.teamCount);
      players[id] = { ...p, team };
      moved[`players.${id}.team`] = team;
    }
    const teams = new Set(Object.values(players).map((p) => p.team));
    if (teams.size < room.settings.teamCount) throw new Error('Each color needs at least one player.');
    return { ...moved, ...dealPatch({ ...room, players }, turnOrder(players)) };
  });
}

export function restart(code) {
  return transact(code, (room) => dealPatch(room, turnOrder(room.players, { shuffle: true })));
}

/** `guard` pins the move to the turn it was decided on, so stale sends are no-ops. */
export function send(code, pid, action, guard) {
  return transact(code, (room) => {
    if (guard != null && room.game?.moveNo !== guard) return null;
    const res = act(room, pid, action);
    if (!res.ok) return null;
    return res.finished ? { game: res.game, state: 'finished', finishedAt: Date.now() } : { game: res.game };
  });
}

/** A rematch starts once every human still at the table has voted. */
export function voteRematch(code, pid) {
  return transact(code, (room) => {
    if (room.state !== 'finished') return null;
    const votes = { ...room.game.playAgainVotes, [pid]: true };
    const humans = Object.keys(room.players).filter((id) => !room.players[id].isBot && !room.players[id].left);
    if (humans.every((id) => votes[id])) return dealPatch(room, turnOrder(room.players, { shuffle: true }));
    return { [`game.playAgainVotes.${pid}`]: true, [`players.${pid}.left`]: false };
  });
}

export const removeField = () => fs.deleteField();
