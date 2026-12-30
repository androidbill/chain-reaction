import { APP_VERSION } from './version.js';
import { initPwa, refreshApp, applyWhenSafe, canOfferInstall, promptInstall, offerInstall, snoozeInstall } from './pwa.js';
import { instanceCode, isJack, isTwoEyedJack, isOneEyedJack, mulberry32, isCorner } from './cards.js';
import { lineCounts, threatCells, linesToWin } from './rules.js';
import { PUZZLE_COUNT, puzzleKind, makePuzzle, puzzleRoom } from './puzzles.js';
import { quip, EMOTES } from './drama.js';
import { act, createGame, options, turnOrder } from './engine.js';
import { chooseAction, botName, LEVELS } from './bot.js';
import { BoardView } from './board-view.js';
import { cardSvg, emblemSvg, medallion, chipSprite, THEMES, CHIPS, TEAM_DEFAULT_COLORS, TEAM_SWATCHES, COLOR_NAMES, inkOn } from './art.js';
import { Sky } from './fx.js';
import { sfx, setAudio, buzz } from './audio.js';
import {
  RIVALS, ACHIEVEMENTS, loadProfile, saveProfile, levelInfo, recordMatch, todayKey, daySeed,
  todaysQuests, QUEST_XP, dailyNumber, dailyRules, dailyStreak, shareText, solvePuzzle, recordRivalry,
} from './profile.js';

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SAVE_KEY = 'cr_match';

const profile = loadProfile();
let playerId = localStorage.getItem('cr_player_id');
if (!playerId) {
  playerId = crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random());
  localStorage.setItem('cr_player_id', playerId);
}
let playerName = localStorage.getItem('cr_player_name') || '';

const sky = new Sky($('#sky'));
const board = new BoardView($('#board'), { onTap: onBoardTap, onImpact: () => { sfx.thud(); haptic(18); } });

let screen = 'home';
let match = null; // {kind:'local'|'online', room, meta, code, unsub}
let net = null;
const setup = { format: 'duel', level: 'medium', onlineTeams: 2 };
const ui = { selected: null, sending: false, modal: null };
// What the screen currently shows, which can trail match.room while animating.
let shown = { gameKey: null, moveNo: 0, turnNo: 0, finished: false };
let pumping = false;
let botTimer = null;
let botPending = null;
let clock = { key: null, deadline: 0, total: 0, sent: false };

function haptic(p) { if (profile.settings.haptics) buzz(p); }

// ---------------- look and settings ----------------
function theme() { return THEMES.find((t) => t.id === profile.theme) || THEMES[0]; }
function teamColors() { return match?.room?.settings?.teamColors || TEAM_DEFAULT_COLORS; }
const teamName = (t) => COLOR_NAMES[teamColors()[t]];
function applyLook() {
  const t = theme();
  const s = document.documentElement.style;
  s.setProperty('--bg1', t.bg1);
  s.setProperty('--bg2', t.bg2);
  s.setProperty('--trim', t.trim);
  s.setProperty('--accent', t.accent);
  document.querySelector('meta[name=theme-color]').content = t.bg2;
  const gold = t.id !== 'neon';
  s.setProperty('--cta1', gold ? '#ffeaa8' : '#ff8fd0');
  s.setProperty('--cta2', gold ? '#f0bd4f' : '#ff2e93');
  s.setProperty('--cta3', gold ? '#c98d24' : '#b3127a');
  s.setProperty('--cta-ink', gold ? '#2a1c02' : '#ffffff');
  sky.color = t.accent;
  sky.calm = profile.settings.calm;
  board.calm = profile.settings.calm;
  board.setLook(t, profile.chip, teamColors());
  document.body.classList.toggle('calm', profile.settings.calm);
  setAudio(profile.settings);
}

// ---------------- toasts, banners, modals ----------------
let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

let bannerTimer;
function banner(title, sub = '', color = '', ms = 1300) {
  const el = $('#banner');
  el.innerHTML = `<div class="banner-inner" style="--c:${color || 'var(--accent)'}"><b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div>`;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => el.classList.remove('show'), ms);
}

function openModal(name, html) {
  ui.modal = name;
  const el = $('#modal');
  el.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  el.hidden = false;
}
function closeModal() {
  if (!ui.modal) return;
  const was = ui.modal;
  ui.modal = null;
  $('#modal').hidden = true;
  applyWhenSafe();
  if (match && (was === 'menu' || was === 'settings' || was === 'howto')) { clock.key = null; pump(); }
}

// ---------------- screens ----------------
function show(name) {
  screen = name;
  const inGame = name === 'game';
  $('#game').hidden = !inGame;
  $('#view').hidden = inGame;
  if (inGame) board.start();
  else {
    board.stop();
    $('#results').hidden = true;
    $('#view').innerHTML = SCREENS[name]();
    $('#view').scrollTop = 0;
  }
  offerInstall(name === 'home');
  applyWhenSafe();
}
const rerender = () => { if (screen !== 'game') $('#view').innerHTML = SCREENS[screen](); };

const header = (title, back = 'home') => `
  <header class="bar"><button class="icon-btn" data-act="go" data-to="${back}" aria-label="Back">‹</button><h2>${title}</h2><span class="bar-space"></span></header>`;

const seg = (name, value, items) => `<div class="seg">${items.map(([v, label]) =>
  `<button data-act="pick" data-key="${name}" data-val="${v}" class="${String(value) === String(v) ? 'on' : ''}">${label}</button>`).join('')}</div>`;

const stars = (n) => `<span class="stars">${[1, 2, 3].map((i) => `<i class="${i <= n ? 'on' : ''}">★</i>`).join('')}</span>`;

const SCREENS = {
  home() {
    const lv = levelInfo(profile.xp);
    const saved = readSave();
    const daily = profile.daily[todayKey()];
    const beaten = RIVALS.filter((r) => profile.journey[r.id]).length;
    const next = RIVALS.find((r) => !profile.journey[r.id]) || RIVALS[RIVALS.length - 1];
    return `
    <div class="home">
      <div class="logo">
        <img src="icons/logo.webp" width="600" height="600" alt="Chain Reaction">
        <p>Five in a row. Then watch it light up.</p>
      </div>
      <button class="profile-card" data-act="go" data-to="records">
        <div class="level-badge">${lv.level}</div>
        <div class="profile-main">
          <b>${esc(playerName || 'Player')}</b>
          <div class="xp"><i style="width:${Math.round(lv.pct * 100)}%"></i></div>
          <small>${lv.into} / ${lv.span} XP</small>
        </div>
        <div class="streak"><b>${profile.totals.streak}</b><small>streak</small></div>
      </button>
      ${saved ? `<button class="btn gold wide pulse" data-act="resume">Resume match</button>` : ''}
      <button class="tile hero" data-act="go" data-to="journey">
        ${medallion(next.glyph, next.color, 62)}
        <span><b>Journey</b><small>${beaten}/${RIVALS.length} rivals beaten · next: ${next.name}</small></span>
      </button>
      <div class="panel quests"><h3>Today's quests</h3>${todaysQuests(profile).map((q) => `
        <div class="quest ${q.have >= q.goal ? 'done' : ''}"><span>${q.text}<div class="xp"><i style="width:${(q.have / q.goal) * 100}%"></i></div></span>
        <b>${q.have >= q.goal ? '✓' : `${q.have}/${q.goal}`}</b><em>+${QUEST_XP}</em></div>`).join('')}</div>
      <div class="tiles">
        <button class="tile" data-act="go" data-to="quick"><em>⚡</em><b>Quick Match</b><small>Play the bots</small></button>
        <button class="tile" data-act="go" data-to="friends"><em>👥</em><b>With Friends</b><small>Play with a room word</small></button>
        <button class="tile ${daily ? '' : 'fresh'}" data-act="go" data-to="daily"><em>📅</em><b>Daily Deal</b><small>${dailyStreak(profile) ? `🔥 ${dailyStreak(profile)} day streak · ` : ''}${daily ? 'played' : 'new today'}</small></button>
        <button class="tile" data-act="go" data-to="puzzles"><em>🧩</em><b>Puzzles</b><small>${Object.keys(profile.puzzles).length}/${PUZZLE_COUNT} solved</small></button>
        <button class="tile" data-act="go" data-to="collection"><em>🎨</em><b>Collection</b><small>Tables and chips</small></button>
      </div>
      <div class="home-links">
        <button data-act="howto">How to play</button>
        <button data-act="settings">Settings</button>
        <button data-act="share">Share</button>
        ${canOfferInstall() ? '<button data-act="install">Install app</button>' : ''}
        <button data-act="refresh">Refresh</button>
      </div>
      <p class="version">Created by Bill Parsons</p>
    </div>`;
  },

  daily() {
    const key = todayKey();
    const [y, m] = key.split('-').map(Number);
    const first = new Date(y, m - 1, 1).getDay();
    const days = new Date(y, m, 0).getDate();
    const cells = Array.from({ length: first }, () => '<i></i>');
    for (let d = 1; d <= days; d++) {
      const k = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const r = profile.daily[k];
      const won = r === 'win' || r?.won;
      cells.push(`<i class="${r ? (won ? 'won' : 'lost') : ''} ${k === key ? 'today' : ''}">${d}</i>`);
    }
    const played = profile.daily[key];
    return `${header('Daily Deal')}
    <div class="page">
      <div class="panel daily-head"><b>#${dailyNumber(key)}</b><small>Everyone gets the same cards today.${dailyRules(key) === 'blast' ? ' It’s the weekend: 💥 Blast rules.' : ''}</small>
        <span class="flame">🔥 ${dailyStreak(profile)}<small>day streak</small></span></div>
      <div class="panel"><h3>${new Date(y, m - 1, 1).toLocaleString(undefined, { month: 'long', year: 'numeric' })}</h3>
        <div class="calendar">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => `<b>${d}</b>`).join('')}${cells.join('')}</div></div>
      <button class="btn gold wide big" data-act="daily">${played ? 'Play again (practice)' : 'Play today’s deal'}</button>
      ${played ? '<button class="btn wide" data-act="share-daily">Share result</button>' : ''}
    </div>`;
  },

  puzzles() {
    let next = 1;
    while (next < PUZZLE_COUNT && profile.puzzles[next]) next++;
    const groups = [...new Set(Array.from({ length: PUZZLE_COUNT }, (_, i) => (i < 28 ? puzzleKind(i + 1).name : 'Master class')))];
    return `${header('Puzzles')}
    <div class="page">
      <p class="note">Make the line in the moves given. No opponent, no timer.</p>
      ${groups.map((g) => `<div class="panel"><h3>${g}</h3><div class="puzzle-grid">${Array.from({ length: PUZZLE_COUNT }, (_, i) => i + 1)
        .filter((n) => (n <= 28 ? puzzleKind(n).name : 'Master class') === g)
        .map((n) => `<button data-act="puzzle" data-n="${n}" class="${profile.puzzles[n] ? 'solved' : ''} ${n === next ? 'next' : ''}" ${n > next && !profile.puzzles[n] ? 'disabled' : ''}>${profile.puzzles[n] ? '★' : n}</button>`).join('')}</div></div>`).join('')}
    </div>`;
  },

  journey() {
    return `${header('Journey')}
    <div class="page journey">
      ${RIVALS.map((r, i) => {
        const open = i === 0 || profile.journey[RIVALS[i - 1].id];
        const got = profile.journey[r.id] || 0;
        return `<button class="rival ${open ? '' : 'locked'} ${open && !got ? 'current' : ''}" data-act="rival" data-id="${r.id}" ${open ? '' : 'disabled'}>
          ${medallion(r.glyph, r.color, 58)}
          <span><b>${r.name}</b><small>${r.title}${r.teams === 3 ? ' · 2 opponents' : ''}</small><q>${open ? r.line : 'Beat the previous rival to unlock'}</q></span>
          ${open ? stars(got) : '<em class="lock">🔒</em>'}
        </button>`;
      }).join('<div class="link"></div>')}
      <p class="note">★ win &nbsp; ★ keep them from completing a line &nbsp; ★ win within 22 cards</p>
    </div>`;
  },

  quick() {
    return `${header('Quick Match')}
    <div class="page">
      <div class="panel"><h3>Table</h3>${seg('format', setup.format, [['duel', '1 v 1'], ['pairs', '2 v 2'], ['three', '3-way']])}
        <small>${{ duel: 'You against one bot.', pairs: 'You and a bot partner against two bots.', three: 'You against two bots.' }[setup.format]} ${(setup.format === 'three' ? 1 : 2) + (profile.rules === 'blast' ? 1 : 0) === 1 ? 'First line wins.' : `First to ${(setup.format === 'three' ? 1 : 2) + (profile.rules === 'blast' ? 1 : 0)} lines.`}</small></div>
      <div class="panel"><h3>Rules</h3>${seg('rules', profile.rules, [['classic', 'Classic'], ['blast', '💥 Blast']])}
        <small>${profile.rules === 'blast' ? 'A finished line blows away opponent chips around it and shoves your own, which can set off another. One extra line needed to win.' : 'The original game.'}</small></div>
      <div class="panel"><h3>Difficulty</h3>${seg('level', setup.level, [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']])}</div>
      <div class="panel"><h3>Turn timer</h3>${seg('soloTimer', profile.settings.soloTimer, [[0, 'Off'], [30, '30s'], [60, '60s']])}</div>
      <button class="btn gold wide big" data-act="quick-start">Deal me in</button>
    </div>`;
  },

  friends() {
    const code = new URLSearchParams(location.search).get('room') || '';
    return `${header('With Friends')}
    <div class="page">
      <div class="panel"><h3>Your name</h3><input id="name" maxlength="20" placeholder="Enter your name" value="${esc(playerName)}" autocomplete="nickname"></div>
      <div class="panel"><h3>Join a table</h3>
        <input id="code" class="code-input" maxlength="5" placeholder="WORD" value="${esc(code.toUpperCase())}" autocapitalize="characters" autocomplete="off">
        <button class="btn gold wide" data-act="join">Join game</button></div>
      <div class="panel"><h3>Host a table</h3>${seg('onlineTeams', setup.onlineTeams, [[2, '2 teams'], [3, '3 teams']])}
        <button class="btn wide" data-act="create">Create game</button></div>
    </div>`;
  },

  lobby() {
    const room = match.room;
    const isHost = room.hostId === playerId;
    const { teamCount } = room.settings;
    const colors = teamColors();
    const all = Object.entries(room.players).sort((x, y) => x[1].joinedAt - y[1].joinedAt);
    const mine = room.players[playerId].team;
    const picking = mine < 0;
    const unpicked = all.filter(([, p]) => p.team < 0);
    const host = room.players[room.hostId]?.name || 'the host';
    const seat = ([id, p]) => {
      const score = profile.friends[id];
      const inner = `${esc(p.name)}<i>${[id === playerId && 'you', id === room.hostId && 'host', p.isBot && 'bot', score && `you ${score.w} · ${score.l} them`].filter(Boolean).join(' · ')}</i>`;
      return isHost ? `<button class="seat" data-act="seat" data-id="${id}">${inner}<em>⇄</em></button>` : `<div class="seat">${inner}</div>`;
    };
    return `
    <header class="bar"><button class="icon-btn" data-act="leave" aria-label="Leave">‹</button><h2>Lobby</h2><span class="bar-space"></span></header>
    <div class="page">
      <button class="room-code" data-act="share"><small>Room word · tap to invite</small><b>${esc(match.code)}</b></button>
      ${picking ? `<div class="pick-title"><b>Which color do you want?</b><small>${esc(host)}’s table</small></div>` : ''}
      <div class="teams">${Array.from({ length: teamCount }, (_, t) => {
        const members = all.filter(([, p]) => p.team === t);
        return `
        <div class="team ${mine === t ? 'mine' : ''}" style="--c:${colors[t]};--ink:${inkOn(colors[t])}">
          ${mine === t
            ? `<button class="team-head" data-act="team-color" data-team="${t}">${emblemSvg(t, colors[t], 30)}<b>${teamName(t)}</b><small>Change color</small></button>`
            : `<div class="team-head">${emblemSvg(t, colors[t], 30)}<b>${teamName(t)}</b></div>`}
          ${members.map(seat).join('') || '<p class="empty">Nobody yet</p>'}
          <span class="grow"></span>
          ${mine === t ? '<p class="here">Your color</p>' : `<button class="btn ${picking ? 'join' : 'small ghost'}" data-act="join-team" data-team="${t}">${picking ? `Join ${teamName(t)}` : 'Switch here'}</button>`}
          ${isHost && all.length < 12 ? `<button class="btn small ghost" data-act="add-bot" data-team="${t}">+ Bot</button>` : ''}
        </div>`;
      }).join('')}</div>
      ${unpicked.length && !(picking && unpicked.length === 1) ? `<div class="panel"><h3>Choosing a color</h3><div class="choosing">${unpicked.map(seat).join('')}</div></div>` : ''}
      <div class="panel"><h3>Rules</h3>${isHost
        ? seg('netRules', room.settings.rules || 'classic', [['classic', 'Classic'], ['blast', '💥 Blast']])
        : `<small>${room.settings.rules === 'blast' ? '💥 Blast' : 'Classic'}</small>`}</div>
      <div class="panel"><h3>Turn timer</h3>${isHost
        ? seg('turnSeconds', room.settings.turnSeconds, [[0, 'Off'], [30, '30s'], [45, '45s'], [90, '90s']])
        : `<small>${room.settings.turnSeconds ? `${room.settings.turnSeconds} seconds` : 'Off'}</small>`}</div>
      ${isHost ? '<button class="btn gold wide big" data-act="start">Start game</button>' : `<p class="note">Waiting for ${esc(host)} to start…</p>`}
    </div>`;
  },

  collection() {
    const lv = levelInfo(profile.xp).level;
    return `${header('Collection')}
    <div class="page">
      <div class="panel"><h3>Tables</h3><div class="swatches">${THEMES.map((t) => `
        <button class="swatch ${profile.theme === t.id ? 'on' : ''}" data-act="theme" data-id="${t.id}" ${lv < t.level ? 'disabled' : ''}>
          <i style="background:radial-gradient(circle at 50% 30%,${t.felt1},${t.bg2});border-color:${t.trim}"></i>
          <b>${t.name}</b><small>${lv < t.level ? `Level ${t.level}` : profile.theme === t.id ? 'In use' : 'Owned'}</small></button>`).join('')}</div></div>
      <div class="panel"><h3>Chips</h3><div class="swatches">${CHIPS.map((c) => `
        <button class="swatch ${profile.chip === c.id ? 'on' : ''}" data-act="chip" data-id="${c.id}" ${lv < c.level ? 'disabled' : ''}>
          <img alt="" src="${chipSprite(TEAM_DEFAULT_COLORS[0], 0, c.id, 40).toDataURL()}">
          <b>${c.name}</b><small>${lv < c.level ? `Level ${c.level}` : profile.chip === c.id ? 'In use' : 'Owned'}</small></button>`).join('')}</div></div>
      <p class="note">Earn XP in any mode to unlock more.</p>
    </div>`;
  },

  records() {
    const t = profile.totals;
    const stat = (v, l) => `<div class="stat"><b>${v}</b><small>${l}</small></div>`;
    return `${header('Records')}
    <div class="page">
      <div class="panel"><h3>Your name</h3><input id="name" maxlength="20" placeholder="Enter your name" value="${esc(playerName)}"></div>
      <div class="stat-grid">${stat(t.games, 'matches')}${stat(t.wins, 'wins')}${stat(t.games ? `${Math.round((t.wins / t.games) * 100)}%` : '–', 'win rate')}
        ${stat(t.bestStreak, 'best streak')}${stat(t.lines, 'lines')}${stat(t.cuts, 'cuts')}</div>
      <div class="panel"><h3>Achievements ${Object.keys(profile.achievements).length}/${ACHIEVEMENTS.length}</h3>
        ${ACHIEVEMENTS.map((a) => `<div class="ach ${profile.achievements[a.id] ? 'on' : ''}"><em>${profile.achievements[a.id] ? '🏆' : '○'}</em><span><b>${a.name}</b><small>${a.text}</small></span></div>`).join('')}</div>
    </div>`;
  },
};

// ---------------- how to play / settings ----------------
const HOWTO = [
  ['Make a line of five', 'Play a card, then your chip lands on the matching space. Five in a row, any direction, completes a line. Two lines win (one line in a 3-team game).', '<div class="demo-line"><i></i><i></i><i></i><i></i><i></i></div>'],
  ['Every card has two spaces', 'Each card appears twice on the board. Tap a card to see where it can go, then tap a glowing space. The four linked corners are free for everyone.', () => `<div class="demo-cards">${cardSvg('QH')}${cardSvg('7S')}</div>`],
  ['Two kinds of jack', 'WILD puts your chip on any open space. CUT removes one opponent chip. Select the jack first, then tap. Chips in a completed line are safe.', () => `<div class="demo-cards">${cardSvg('JD')}${cardSvg('JS')}</div>`],
  ['Blast mode', 'Finish a line and it explodes: opponent chips touching it are destroyed, and your loose chips are shoved outward. Shove one into a new line and it explodes again.', '<div class="demo-ring blasty"></div>'],
  ['Dead cards and warnings', 'If both spaces for a card are covered, select it and swap it, once per turn, then keep playing. A dashed ring marks a space that would finish someone’s line. Press and hold any chip to see the card under it.', '<div class="demo-ring"></div>'],
];
function howto(page = 0) {
  const [title, text, art] = HOWTO[page];
  openModal('howto', `
    <div class="howto"><div class="howto-art">${typeof art === 'function' ? art() : art}</div><h3>${title}</h3><p>${text}</p>
    <div class="dots">${HOWTO.map((_, i) => `<i class="${i === page ? 'on' : ''}"></i>`).join('')}</div>
    <div class="row">${page ? `<button class="btn" data-act="howto-page" data-page="${page - 1}">Back</button>` : ''}
    <button class="btn gold" data-act="${page < HOWTO.length - 1 ? 'howto-page' : 'close'}" data-page="${page + 1}">${page < HOWTO.length - 1 ? 'Next' : 'Got it'}</button></div></div>`);
}

function settingsModal() {
  const s = profile.settings;
  const toggle = (key, label) => `<button class="toggle ${s[key] ? 'on' : ''}" data-act="toggle" data-key="${key}" role="switch" aria-checked="${!!s[key]}"><span>${label}</span><i></i></button>`;
  openModal('settings', `<h3>Settings</h3>
    ${toggle('sound', 'Sound effects')}${toggle('music', 'Ambient music')}${toggle('haptics', 'Vibration')}
    ${toggle('alerts', 'Line warnings')}${toggle('calm', 'Reduced motion')}
    <button class="btn wide ghost" data-act="refresh">Refresh app</button>
    <button class="btn gold wide" data-act="close">Done</button>`);
}

// ---------------- match lifecycle ----------------
const me = () => match?.room?.players?.[playerId];
const current = () => match?.room?.players?.[match.room.game?.currentPlayerId];
const myTurn = () => !!match?.room?.game && match.room.state === 'playing' && !match.room.paused && match.room.game.currentPlayerId === playerId;

function readSave() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY));
    return s && (s.kind === 'online' ? s.code : s.room?.state === 'playing') ? s : null;
  } catch { return null; }
}
function writeSave() {
  if (!match || match.meta.mode === 'puzzle') return;
  const data = match.kind === 'online' ? { kind: 'online', code: match.code } : { kind: 'local', room: match.room, meta: match.meta };
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch { /* ignore */ }
}

function dropMatch({ keepSave = false } = {}) {
  clearTimeout(botTimer);
  botPending = null;
  match?.unsub?.();
  match = null;
  ui.selected = null;
  ui.sending = false;
  setTension(false);
  pointsCalled = new Set();
  document.querySelectorAll('.bubble').forEach((b) => b.remove());
  clock = { key: null, deadline: 0, total: 0, sent: false };
  shown = { gameKey: null, moveNo: 0, turnNo: 0, finished: false };
  $('#results').hidden = true;
  $('#banner').classList.remove('show');
  if (!keepSave) localStorage.removeItem(SAVE_KEY);
  applyLook();
}

function localMatch(meta, players, teamCount, { seed, order } = {}) {
  dropMatch();
  const seats = order || turnOrder(players);
  const room = {
    hostId: playerId, state: 'playing', paused: false, players, order: seats,
    settings: { teamCount, rules: meta.rules || 'classic', turnSeconds: meta.mode === 'quick' ? Number(profile.settings.soloTimer) : 0 },
    game: createGame(seats, seed), startedAt: Date.now(),
  };
  match = { kind: 'local', room, meta };
  writeSave();
  show('game');
  pump();
}

const human = (team = 0) => ({ name: playerName || 'You', team, joinedAt: 0 });

function startQuick() {
  const { format, level } = setup;
  const players = { [playerId]: human() };
  const teams = format === 'pairs' ? [1, 0, 1] : format === 'three' ? [1, 2] : [1];
  teams.forEach((team, i) => {
    const name = botName(Object.values(players).map((p) => p.name));
    players[`bot-${i + 1}`] = { name, team, joinedAt: i + 1, isBot: true, level };
  });
  localMatch({ mode: 'quick', level, rules: profile.rules }, players, format === 'three' ? 3 : 2);
}

function startRival(id) {
  const rival = RIVALS.find((r) => r.id === id);
  const players = { [playerId]: human() };
  const names = rival.teams === 3 ? rival.name.split(' & ') : [rival.name];
  names.forEach((name, i) => {
    players[`bot-${i + 1}`] = { name, team: i + 1, joinedAt: i + 1, isBot: true, ai: rival.ai };
  });
  const index = RIVALS.indexOf(rival);
  localMatch({ mode: 'journey', rivalId: id, level: index < 3 ? 'easy' : index < 6 ? 'medium' : 'hard' }, players, rival.teams);
}

function startDaily() {
  const dayKey = todayKey();
  const players = {
    [playerId]: human(),
    'bot-1': { name: 'The Dealer', team: 1, joinedAt: 1, isBot: true, level: 'medium' },
  };
  localMatch({ mode: 'daily', level: 'medium', dayKey, rules: dailyRules(dayKey) }, players, 2, { seed: daySeed(dayKey), order: [playerId, 'bot-1'] });
}

function startPuzzle(n) {
  const puzzle = makePuzzle(n);
  if (!puzzle) return;
  dropMatch({ keepSave: true }); // a puzzle never replaces your saved match
  match = { kind: 'local', room: { ...puzzleRoom(puzzle, playerId, playerName || 'You'), startedAt: Date.now() }, meta: { mode: 'puzzle', n, rules: puzzle.rules } };
  show('game');
  pump();
}

async function getNet() {
  if (!net) net = await import('./net.js');
  return net;
}

async function enterOnline(code) {
  dropMatch({ keepSave: true });
  const mine = { kind: 'online', code, room: null, meta: { mode: 'online' } };
  match = mine;
  writeSave();
  const api = await getNet();
  const unsub = await api.watch(code, (room) => {
    if (match !== mine) return;
    if (room.v !== api.PROTOCOL || !room.players[playerId]) { gone('You are no longer in that room.'); return; }
    mine.room = room;
    const emote = room.emote;
    if (mine.emoteSeen !== undefined && emote && emote.n !== mine.emoteSeen) setTimeout(() => speak(emote.pid, emote.e, true), 50);
    mine.emoteSeen = emote ? emote.n : null;
    applyLook();
    if (room.state === 'lobby') {
      shown.gameKey = null;
      show('lobby');
    } else {
      if (screen !== 'game') { shown.gameKey = null; show('game'); }
      pump();
    }
  }, () => { if (match === mine) gone('That room no longer exists.'); }, () => toast('Lost connection to the room'));
  if (match !== mine) unsub();
  else mine.unsub = unsub;
}

function gone(msg) {
  dropMatch();
  show('home');
  toast(msg);
}

function leave() {
  if (match?.kind === 'online' && match.room?.state === 'lobby') {
    net.leaveLobby(match.code, playerId).catch(() => {});
  } else if (match?.kind === 'online' && match.room) {
    net.update(match.code, { [`players.${playerId}.left`]: true }).catch(() => {});
  }
  dropMatch();
  closeModal();
  show('home');
}

/** Send an action for `pid` (me, or a bot the host is running). */
async function dispatch(pid, action, guard) {
  const m = match;
  if (!m) return;
  if (m.kind === 'local') {
    const res = act(m.room, pid, action);
    if (!res.ok) return;
    m.room = { ...m.room, game: res.game, state: res.finished ? 'finished' : 'playing', finishedAt: res.finished ? Date.now() : null };
    writeSave();
    pump();
    return;
  }
  const mine = pid === playerId;
  if (mine) { ui.sending = true; renderHand(); }
  try {
    const ok = await net.send(m.code, pid, action, guard);
    if (!ok && mine) toast('The board changed. Try again.');
  } catch (e) {
    if (mine) toast(e.message || 'Move did not go through');
  } finally {
    if (mine && match === m) { ui.sending = false; renderHand(); }
  }
}

// ---------------- the animation pump ----------------
const gameKey = (room) => `${room.game.seed}:${room.startedAt}`;

async function pump() {
  if (pumping || !match?.room?.game) return;
  pumping = true;
  try {
    let again = true;
    while (again && match?.room?.game && screen === 'game') {
      const room = match.room;
      const game = room.game;
      const key = gameKey(room);
      if (shown.gameKey !== key) {
        await intro(room);
      } else if (game.moveNo === shown.moveNo + 1 && game.lastMove) {
        shown.moveNo = game.moveNo;
        await animateMove(room, game.lastMove);
      } else {
        shown.moveNo = game.moveNo;
      }
      again = !!match?.room?.game && (gameKey(match.room) !== shown.gameKey || match.room.game.moveNo !== shown.moveNo);
    }
  } catch (e) {
    console.error(e);
  } finally {
    pumping = false;
  }
  // After the lock is released, so highlights and taps are live.
  if (match?.room?.game && screen === 'game') settle();
}

async function intro(room) {
  shown = { gameKey: gameKey(room), moveNo: room.game.moveNo, turnNo: 0, finished: false };
  ui.selected = null;
  clock.key = null;
  $('#results').hidden = true;
  $('#hand').innerHTML = '';
  board.reset();
  board.setLook(theme(), profile.chip, teamColors());
  board.sync(room.game.board, room.game.sequences);
  renderHud();
  board.resize();
  if (room.game.moveNo === 0 && match.meta.mode === 'puzzle') {
    const k = puzzleKind(match.meta.n);
    sfx.deal();
    banner(`Puzzle ${match.meta.n}`, `${k.lines} line${k.lines > 1 ? 's' : ''} in ${k.moves} move${k.moves > 1 ? 's' : ''}`);
    renderHand();
    await wait(profile.settings.calm ? 200 : 700);
  } else if (room.game.moveNo === 0) {
    sfx.deal();
    const rival = match.meta.mode === 'journey' && RIVALS.find((r) => r.id === match.meta.rivalId);
    if (rival) banner(rival.name, `“${rival.line}”`, rival.color, 1900);
    else {
      const need = linesToWin(room.settings);
      const title = match.meta.mode === 'daily' ? 'Daily Deal' : room.settings.rules === 'blast' ? '💥 Blast' : 'Game on';
      banner(title, `First to ${need} line${need > 1 ? 's' : ''}`);
    }
    renderHand();
    await wait(profile.settings.calm ? 200 : 900);
  }
}

function flyCard(code, from, to, { hold = 0, caption = '' } = {}) {
  if (profile.settings.calm) return wait(150);
  const el = document.createElement('div');
  el.className = 'fly';
  el.innerHTML = cardSvg(code) + (caption ? `<span>${esc(caption)}</span>` : '');
  document.body.appendChild(el);
  const w = 90;
  const h = 126;
  const at = (x, y, s, r = 0) => `translate(${x - w / 2}px, ${y - h / 2}px) scale(${s}) rotate(${r}deg)`;
  const cx = window.innerWidth / 2;
  const cy = window.innerHeight * 0.42;
  const total = hold ? 640 + hold : 430;
  const frames = hold
    ? [
      { transform: at(from[0], from[1], 0.4, -20), opacity: 0.3, offset: 0 },
      { transform: at(cx, cy, 1.7), opacity: 1, offset: 300 / total },
      { transform: at(cx, cy, 1.75), opacity: 1, offset: (300 + hold) / total },
      { transform: at(to[0], to[1], 0.28, 12), opacity: 0.2, offset: 1 },
    ]
    : [
      { transform: at(from[0], from[1], 0.85), opacity: 1 },
      { transform: at((from[0] + to[0]) / 2, Math.min(from[1], to[1]) - 30, 1.15, -8), opacity: 1 },
      { transform: at(to[0], to[1], 0.3, 6), opacity: 0.3 },
    ];
  const anim = el.animate(frames, { duration: total, easing: 'cubic-bezier(.35,.1,.25,1)', fill: 'forwards' });
  // Never let a throttled background tab stall the game on an animation.
  return Promise.race([anim.finished.catch(() => {}), wait(total + 250)]).then(() => el.remove());
}

const centerOf = (el) => {
  const r = el.getBoundingClientRect();
  return [r.left + r.width / 2, r.top + r.height / 2];
};

async function animateMove(room, move) {
  const player = room.players[move.pid];
  const mine = move.pid === playerId;
  const name = mine ? 'You' : player?.name || 'Player';
  const color = teamColors()[move.team];
  board.targets = new Set();
  board.threats = new Map();

  if (move.type === 'play') {
    const handEl = mine && $(`#hand [data-card^="${move.code}#"]`);
    const panel = $(`[data-player="${CSS.escape(move.pid)}"]`);
    const from = handEl ? centerOf(handEl) : panel ? centerOf(panel) : [window.innerWidth / 2, 0];
    if (handEl) handEl.style.visibility = 'hidden';
    if (isTwoEyedJack(move.code)) { sfx.wild(); banner('Wild!', mine ? '' : name, color, 900); }
    else if (isOneEyedJack(move.code)) { sfx.remove(); banner('Cut!', mine ? '' : name, color, 900); }
    await flyCard(move.code, from, board.clientPoint(move.index), mine ? {} : { hold: 520, caption: name });
    if (match?.room !== room && gameKey(match?.room || room) !== shown.gameKey) return;
    // The chip that wins the match falls in slow motion.
    const final = room.state === 'finished' && move.lines > 0 && room.game.winnerTeam === move.team;
    if (move.action === 'remove') {
      board.remove(move.index, move.removed);
      haptic([20, 30, 40]);
      await wait(250);
    } else {
      sfx.cardLay();
      if (final) sfx.slow();
      board.drop(move.index, move.team, final ? 3.2 : 1);
      await wait(profile.settings.calm ? 100 : final ? 1500 : 420);
    }
    react(move, mine);
    if (move.blocked && !move.lines) { banner('Blocked!', mine ? '' : name, color, 850); sfx.warn(); }
    if (move.lines) {
      const all = room.game.sequences.slice(-(move.total || move.lines));
      let at = move.lines;
      let made = all.slice(0, at);
      for (const seq of made) board.chain(seq);
      sfx.sequence();
      sfx.chain();
      haptic([40, 60, 40, 60, 90]);
      const counts = lineCounts(room.game.sequences, room.settings.teamCount);
      const left = linesToWin(room.settings) - counts[move.team];
      banner('Chain!', left > 0 ? `${name} — ${left} more to win` : `${name} finished it`, color, 1600);
      renderHud();
      await wait(1400);
      let links = 1;
      for (const wave of move.waves || []) {
        if (!wave.removed.length && !wave.moved.length) continue;
        for (const seq of made) board.shockwave(seq);
        sfx.boom();
        haptic([80, 40, 120]);
        for (const r of wave.removed) board.remove(r.i, r.team);
        for (const m of wave.moved) board.shove(m.from, m.to, move.team);
        await wait(700);
        made = all.slice(at, at + wave.lines);
        at += wave.lines;
        if (!made.length) continue;
        for (const seq of made) board.chain(seq);
        sfx.sequence();
        sfx.chain();
        banner(`Chain reaction x${++links}!`, name, color, 1600);
        await wait(1400);
      }
    }
  } else if (move.type === 'swap') {
    if (!mine) toast(`${name} swapped a dead card`);
  } else if (move.type === 'timeout') {
    sfx.nope();
    banner('Time!', mine ? 'You ran out of time' : `${name} ran out of time`, color);
    await wait(700);
  } else {
    toast(mine ? 'You passed' : `${name} passed`);
  }
  if (match?.room) board.sync(match.room.game.board, match.room.game.sequences);
}

/** Bring everything up to date once no animation is pending. */
function settle() {
  const room = match.room;
  const game = room.game;
  board.sync(game.board, game.sequences);
  renderHud();
  renderHand();

  const puzzle = match.meta.mode === 'puzzle';
  if (puzzle && room.state === 'playing' && (game.stats[playerId]?.cards || 0) >= puzzleKind(match.meta.n).moves) {
    if (!shown.finished) { shown.finished = true; sfx.lose(); showPuzzleResult(false); }
    return;
  }
  checkMatchPoint(room);
  if (room.state === 'finished') {
    clearTimeout(botTimer);
    clock.key = null;
    if (!shown.finished) { shown.finished = true; finishMatch(room); }
    else if (!puzzle && !$('#results').hidden) showResults(); // vote count changed
    return;
  }
  shown.finished = false;
  $('#results').hidden = true;

  if (!room.paused && shown.turnNo !== game.turnNo) {
    const first = shown.turnNo === 0 && game.moveNo === 0;
    shown.turnNo = game.turnNo;
    ui.selected = null;
    if (myTurn() && !puzzle) {
      if (!first) {
        sfx.turn();
        haptic(30);
        // Online you may be looking away; against bots the glowing tray is enough.
        if (match.kind === 'online') banner('Your turn', '', teamColors()[me().team], 800);
      }
      const threats = profile.settings.alerts ? [...threatCells(game.board, game.sequences, room.settings.teamCount).values()] : [];
      if (threats.some((t) => t !== me().team)) sfx.warn();
    }
    renderHand();
  }

  // turn clock
  const secs = room.settings.turnSeconds;
  const key = secs && !room.paused ? `${shown.gameKey}:${game.turnNo}` : null;
  if (key !== clock.key) clock = { key, total: secs * 1000, deadline: performance.now() + secs * 1000, sent: false };

  scheduleBot();
}

function scheduleBot() {
  const room = match?.room;
  if (!room || room.state !== 'playing' || room.paused || room.hostId !== playerId) return;
  if (match.kind === 'local' && ui.modal) return;
  const player = current();
  if (!player?.isBot) return;
  const { game } = room;
  const tag = `${shown.gameKey}:${game.moveNo}`;
  if (botPending === tag) return;
  botPending = tag;
  clearTimeout(botTimer);
  botTimer = setTimeout(() => {
    botPending = null;
    const r = match?.room;
    if (!r || r.state !== 'playing' || r.paused || r.game.moveNo !== game.moveNo) return;
    if (match.kind === 'local' && ui.modal) return;
    const pid = r.game.currentPlayerId;
    const cfg = player.ai || LEVELS[player.level] || LEVELS.medium;
    const rng = match.meta.mode === 'daily' ? mulberry32(r.game.seed + r.game.moveNo * 977) : Math.random;
    dispatch(pid, chooseAction(r.game, player.team, pid, cfg, rng), r.game.moveNo);
  }, 650 + Math.random() * 650);
}

setInterval(() => {
  const ring = $('#clock');
  const room = match?.room;
  if (!clock.key || !room || room.state !== 'playing' || screen !== 'game') { ring.hidden = true; return; }
  if (match.kind === 'local' && ui.modal) return;
  const left = clock.deadline - performance.now();
  const secs = Math.max(0, Math.ceil(left / 1000));
  ring.hidden = false;
  ring.style.setProperty('--p', Math.max(0, left / clock.total));
  if (ring.dataset.s !== String(secs)) {
    ring.dataset.s = secs;
    ring.querySelector('b').textContent = secs;
    if (secs > 0 && secs <= 5 && myTurn()) sfx.tick();
  }
  ring.classList.toggle('low', secs <= 8);
  if (left > 0 || pumping) return;
  const pid = room.game.currentPlayerId;
  // Your own device calls your timeout; others step in if it has gone quiet.
  const grace = pid === playerId ? 0 : room.hostId === playerId ? 8000 : 16000;
  if (left < -grace && !clock.sent) {
    clock.sent = true;
    dispatch(pid, { type: 'timeout' }, room.game.moveNo);
  }
}, 250);

// ---------------- game screen ----------------
function renderHud() {
  const room = match.room;
  const { teamCount } = room.settings;
  const counts = lineCounts(room.game.sequences, teamCount);
  const need = linesToWin(room.settings);
  const colors = teamColors();
  $('#hud').innerHTML = Array.from({ length: teamCount }, (_, t) => {
    const members = room.order.filter((id) => room.players[id]?.team === t);
    if (!members.length) return '';
    const active = room.state === 'playing' && room.players[room.game.currentPlayerId]?.team === t;
    const canColor = me()?.team === t; // tap your own box to change your color
    return `<div class="side ${active ? 'active' : ''}" style="--c:${colors[t]}" ${canColor ? `data-act="team-color" data-team="${t}" role="button" aria-label="Change ${teamName(t)} color"` : ''}>
      <div class="side-head">${emblemSvg(t, colors[t], 20)}<span class="pips">${Array.from({ length: need }, (_, i) => `<i class="${i < counts[t] ? 'on' : ''}"></i>`).join('')}</span></div>
      <div class="side-names">${members.map((id) => `<span data-player="${esc(id)}" class="${id === room.game.currentPlayerId ? 'turn' : ''}">${esc(id === playerId ? 'You' : room.players[id].name)}</span>`).join('')}</div>
    </div>`;
  }).join('');
}

function renderHand() {
  const room = match?.room;
  if (!room?.game || screen !== 'game') return;
  const game = room.game;
  const team = me()?.team ?? 0;
  const hand = game.hands[playerId] || [];
  const opts = options(game, team, hand);
  const turn = myTurn() && !pumping && !ui.sending;
  if (ui.selected && !hand.includes(ui.selected)) ui.selected = null;

  const el = $('#hand');
  const known = new Map([...el.children].map((c) => [c.dataset.card, c]));
  const fresh = !el.children.length;
  hand.forEach((id, i) => {
    let card = known.get(id);
    if (!card) {
      card = document.createElement('button');
      card.dataset.card = id;
      card.dataset.act = 'card';
      card.setAttribute('aria-label', instanceCode(id));
      card.innerHTML = cardSvg(instanceCode(id));
      card.style.animationDelay = fresh ? `${i * 70}ms` : '0ms';
      card.className = 'card dealt';
      setTimeout(() => card.classList.remove('dealt'), 900);
    }
    known.delete(id);
    const info = opts.cards[i];
    card.style.visibility = '';
    card.style.setProperty('--i', i - (hand.length - 1) / 2);
    card.classList.toggle('selected', ui.selected === id);
    card.classList.toggle('dead', info.dead);
    card.classList.toggle('jack', isJack(info.code));
    if (el.children[i] !== card) el.insertBefore(card, el.children[i] || null);
  });
  for (const stale of known.values()) stale.remove();
  el.style.setProperty('--n', Math.max(hand.length, 1));
  el.classList.toggle('waiting', !myTurn());
  $('#tray').classList.toggle('my-turn', myTurn());

  const sel = opts.cards.find((c) => c.id === ui.selected);
  let hint = '';
  let button = '';
  const puzzle = match.meta.mode === 'puzzle' && puzzleKind(match.meta.n);
  const spent = puzzle && (game.stats[playerId]?.cards || 0) >= puzzle.moves;
  if (spent && room.state !== 'finished') { hint = 'Out of moves'; button = '<button class="btn small gold" data-act="puzzle-retry">Try again</button>'; }
  else if (room.state === 'finished') { hint = puzzle ? 'Solved!' : 'Match over'; button = '<button class="btn small gold" data-act="results">Results</button>'; }
  else if (room.paused) hint = 'Paused';
  else if (ui.sending) hint = 'Sending…';
  else if (!myTurn()) hint = `${current()?.name || 'Waiting'} is thinking…`;
  else if (sel?.dead) {
    hint = game.swapped ? 'Already swapped this turn' : 'Both spaces are covered';
    if (!game.swapped) button = '<button class="btn small gold" data-act="swap">Swap dead card</button>';
  } else if (sel && !sel.targets.length) hint = isOneEyedJack(sel.code) ? 'No chips can be cut yet' : 'Nowhere to play that';
  else if (sel) hint = isOneEyedJack(sel.code) ? 'Tap a chip to cut it' : isTwoEyedJack(sel.code) ? 'Tap any open space' : 'Tap a glowing space';
  else if (opts.mustPass) { hint = 'No moves available'; button = '<button class="btn small gold" data-act="pass">Pass turn</button>'; }
  else if (opts.canSwap) hint = 'Your turn · a greyed card can be swapped';
  else if (puzzle) {
    const left = puzzle.moves - (game.stats[playerId]?.cards || 0);
    hint = `Make ${puzzle.lines} line${puzzle.lines > 1 ? 's' : ''} · ${left} move${left > 1 ? 's' : ''} left`;
  } else hint = 'Your turn · pick a card or a glowing space';
  $('#hint').textContent = hint;
  $('#emotes').hidden = match.kind !== 'online';
  $('#action').innerHTML = button;

  // board highlights
  let targets = new Set();
  let kind = 'place';
  if (turn && !spent) {
    if (sel) { targets = new Set(sel.targets); kind = sel.action; }
    else for (const c of opts.cards) if (!isJack(c.code)) for (const t of c.targets) targets.add(t);
  }
  board.targets = targets;
  board.targetKind = kind;
  board.threats = profile.settings.alerts && !puzzle && room.state === 'playing' && !pumping
    ? threatCells(game.board, game.sequences, room.settings.teamCount) : new Map();
}

function onBoardTap(index) {
  if (!myTurn() || pumping || ui.sending) return;
  if (match.meta.mode === 'puzzle' && (match.room.game.stats[playerId]?.cards || 0) >= puzzleKind(match.meta.n).moves) return;
  const game = match.room.game;
  const opts = options(game, me().team, game.hands[playerId]);
  const sel = opts.cards.find((c) => c.id === ui.selected);
  const card = sel
    ? (sel.targets.includes(index) ? sel : null)
    // Without a selection only ordinary cards play, so a jack is never spent by accident.
    : opts.cards.find((c) => !isJack(c.code) && c.targets.includes(index));
  if (card) {
    ui.selected = null;
    board.targets = new Set();
    dispatch(playerId, { type: 'play', card: card.id, index }, game.moveNo);
    return;
  }
  if (sel) { ui.selected = null; renderHand(); return; }
  const jack = opts.cards.find((c) => isJack(c.code) && c.targets.includes(index));
  if (jack) {
    sfx.nope();
    toast(isOneEyedJack(jack.code) ? 'Select your CUT jack first' : 'Select your WILD jack first');
    $(`#hand [data-card="${CSS.escape(jack.id)}"]`)?.animate(
      [{ translate: '0 0' }, { translate: '0 -22px' }, { translate: '0 0' }], { duration: 420, iterations: 2 });
  }
}

// ---------------- results ----------------
function finishMatch(room) {
  if (match.meta.mode === 'puzzle') { finishPuzzle(); return; }
  const game = room.game;
  const mine = me();
  const won = !game.draw && game.winnerTeam === mine.team;
  setTension(false);
  const myLines = game.sequences.filter((q) => q.by === playerId);
  const s = game.stats[playerId] || { cards: 0, wilds: 0, cuts: 0, lines: 0 };
  const counts = lineCounts(game.sequences, room.settings.teamCount);
  const key = gameKey(room);
  let reward = null;
  if (profile.lastRecorded !== key) {
    profile.lastRecorded = key;
    reward = recordMatch(profile, {
      won, draw: !!game.draw, lines: s.lines, cards: s.cards, wilds: s.wilds, cuts: s.cuts,
      opponentLines: counts.reduce((sum, n, t) => sum + (t === mine.team ? 0 : n), 0),
      mode: match.meta.mode, rivalId: match.meta.rivalId, level: match.meta.level, dayKey: match.meta.dayKey,
      rules: room.settings.rules, blocks: s.blocks || 0, blasted: s.blasted || 0,
      teamLines: counts[mine.team],
      chain: game.lastMove?.pid === playerId ? (game.lastMove.waves || []).filter((w) => w.lines).length : 0,
      diagonal: myLines.some((q) => q.cells[0] % 10 !== q.cells[4] % 10 && Math.floor(q.cells[0] / 10) !== Math.floor(q.cells[4] / 10)) ? 1 : 0,
      corner: myLines.some((q) => q.cells.some(isCorner)) ? 1 : 0,
    });
    if (match.kind === 'online' && !game.draw) {
      for (const [id, p] of Object.entries(room.players)) {
        if (id !== playerId && !p.isBot && p.team !== mine.team && (won || p.team === game.winnerTeam)) recordRivalry(profile, id, p.name, won);
      }
    }
  }
  match.result = { won, reward, key };
  if (match.kind === 'local') localStorage.removeItem(SAVE_KEY);

  if (game.draw) { banner('Draw', 'No moves left'); }
  else {
    board.celebrate(game.winnerTeam);
    banner(won ? 'Victory!' : `${teamName(game.winnerTeam)} wins`, '', teamColors()[game.winnerTeam], 2000);
    react({ type: 'end', won }, false);
    if (won) { sfx.win(); haptic([60, 40, 60, 40, 140]); sky.confetti([teamColors()[mine.team], '#ffe08a', '#ffffff']); }
    else sfx.lose();
  }
  setTimeout(() => { if (match?.result?.key === key && match.room.state === 'finished') showResults(); }, 2300);
}

function showResults() {
  const room = match.room;
  const game = room.game;
  const { won, reward } = match.result || {};
  const colors = teamColors();
  const winners = room.order.filter((id) => room.players[id]?.team === game.winnerTeam).map((id) => (id === playerId ? 'You' : room.players[id].name));
  const rows = room.order.filter((id) => room.players[id]).map((id) => {
    const p = room.players[id];
    const s = game.stats[id] || { cards: 0, wilds: 0, cuts: 0, lines: 0 };
    return `<tr><th>${emblemSvg(p.team, colors[p.team], 13)} ${esc(id === playerId ? 'You' : p.name)}</th><td>${s.lines}</td><td>${s.cards}</td><td>${s.wilds}</td><td>${s.cuts}</td></tr>`;
  }).join('');

  const votes = game.playAgainVotes || {};
  const voted = !!votes[playerId];
  let primary = `<button class="btn gold wide big" data-act="rematch" ${voted ? 'disabled' : ''}>${voted ? 'Waiting for others…' : 'Play again'}</button>`;
  const { mode, rivalId } = match.meta;
  if (mode === 'journey') {
    const next = RIVALS[RIVALS.findIndex((r) => r.id === rivalId) + 1];
    if (won && next) primary = `<button class="btn gold wide big" data-act="rival" data-id="${next.id}">Next: ${next.name}</button><button class="btn wide" data-act="rematch">Play again</button>`;
  }

  const rivals = match.kind === 'online'
    ? Object.entries(room.players).filter(([id, p]) => !p.isBot && p.team !== me().team && profile.friends[id])
      .map(([id, p]) => `<p class="rivalry">You <b>${profile.friends[id].w}</b> · <b>${profile.friends[id].l}</b> ${esc(p.name)}</p>`).join('')
    : '';
  const waiting = Object.keys(votes).filter((id) => id !== playerId && room.players[id]).map((id) => room.players[id].name);
  const call = !voted && waiting.length ? `<p class="rivalry">${esc(waiting.join(' & '))} wants a rematch!</p>` : '';
  if (mode === 'daily') primary = '<button class="btn gold wide big" data-act="share-daily">Share result</button><button class="btn wide" data-act="rematch">Practice again</button>';

  let rewardHtml = '';
  if (reward) {
    const lv = levelInfo(reward.xpAfter);
    const from = reward.levelAfter > reward.levelBefore ? 0 : levelInfo(reward.xpBefore).pct;
    const unlocks = [...THEMES, ...CHIPS].filter((x) => x.level > reward.levelBefore && x.level <= reward.levelAfter);
    rewardHtml = `
      ${mode === 'journey' ? `<div class="big-stars">${stars(reward.stars)}</div>` : ''}
      <div class="panel rewards">
        ${reward.gains.map(([label, xp], i) => `<div class="gain" style="animation-delay:${0.15 + i * 0.12}s"><span>${esc(label)}</span><b>+${xp}</b></div>`).join('')}
        <div class="xp-row"><em>Level ${lv.level}</em><div class="xp"><i style="--from:${from * 100}%;width:${lv.pct * 100}%"></i></div></div>
        ${reward.levelAfter > reward.levelBefore ? `<div class="levelup">Level up!${unlocks.length ? ` Unlocked: ${unlocks.map((u) => u.name).join(', ')}` : ''}</div>` : ''}
      </div>`;
    if (reward.levelAfter > reward.levelBefore) setTimeout(() => sfx.levelUp(), 700);
    match.result.reward = null; // only animate once
    match.result.html = rewardHtml;
  } else rewardHtml = match.result?.html || '';

  const el = $('#results');
  el.innerHTML = `<div class="results-inner">
    <h2 class="${won ? 'win' : ''}">${game.draw ? 'Draw' : won ? 'Victory' : 'Defeat'}</h2>
    <p>${game.draw ? 'Nobody could move.' : `${esc(winners.join(' & '))} · ${teamName(game.winnerTeam)} team`}</p>
    ${rivals}${call}
    ${rewardHtml}
    <table><thead><tr><th></th><td>Lines</td><td>Cards</td><td>Wild</td><td>Cut</td></tr></thead><tbody>${rows}</tbody></table>
    ${primary}
    <div class="row"><button class="btn ghost" data-act="peek">View board</button><button class="btn ghost" data-act="leave">Menu</button></div>
  </div>`;
  el.hidden = false;
}

function gameMenu() {
  const room = match.room;
  const online = match.kind === 'online';
  const host = room.hostId === playerId;
  openModal('menu', `<h3>${online ? `Room ${esc(match.code)}` : 'Paused'}</h3>
    <button class="btn gold wide" data-act="close">Back to the game</button>
    ${online && room.state === 'playing' ? `<button class="btn wide" data-act="pause">${room.paused ? 'Resume for everyone' : 'Pause for everyone'}</button>` : ''}
    ${(!online || host) && !['daily', 'puzzle'].includes(match.meta.mode) ? '<button class="btn wide" data-act="restart">Restart with a fresh deal</button>' : ''}
    ${online ? '<button class="btn wide" data-act="share">Invite link</button>' : ''}
    <button class="btn wide" data-act="howto">How to play</button>
    <button class="btn wide" data-act="settings">Settings</button>
    <button class="btn wide" data-act="refresh">Refresh app</button>
    <button class="btn wide ghost" data-act="leave">${online ? 'Leave game' : 'Quit to menu'}</button>`);
}

async function share() {
  const base = location.origin + location.pathname;
  const code = match?.kind === 'online' ? match.code : null;
  const url = code ? `${base}?room=${code}` : base;
  const text = code ? `Join my Chain Reaction game — the room word is ${code}` : 'Play Chain Reaction with me!';
  try {
    if (navigator.share) { await navigator.share({ title: 'Chain Reaction', text, url }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(`${text} ${url}`); toast('Invite copied'); }
  catch { toast(code ? `Room code: ${code}` : url); }
}

// ---------------- actions ----------------
async function shareDaily() {
  const key = todayKey();
  if (!profile.daily[key]) return;
  const text = shareText(profile, key, location.origin + location.pathname);
  try {
    if (navigator.share) { await navigator.share({ text }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text); toast('Result copied'); }
  catch { toast('Could not share'); }
}

// ---------------- drama ----------------
function speak(pid, text, big = false) {
  const anchor = screen === 'game' && $(`[data-player="${CSS.escape(pid)}"]`);
  if (!anchor) return;
  const box = anchor.getBoundingClientRect();
  document.querySelector(`.bubble[data-for="${CSS.escape(pid)}"]`)?.remove();
  const el = document.createElement('div');
  el.className = `bubble ${big ? 'big' : ''}`;
  el.dataset.for = pid;
  el.textContent = text;
  el.style.left = `${Math.max(8, Math.min(window.innerWidth - 190, box.left))}px`;
  el.style.top = `${box.bottom + 10}px`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

/** Bots have something to say about what just happened. */
function react(move, mine) {
  const room = match?.room;
  if (!room || match.meta.mode === 'puzzle') return;
  const bots = room.order.filter((id) => room.players[id]?.isBot);
  if (!bots.length) return;
  const who = match.meta.rivalId || 'bot';
  const say = (pid, event, chance = 1) => { if (Math.random() < chance) speak(pid, quip(who, event)); };
  const foe = bots.find((id) => room.players[id].team !== me().team);
  if (move.type === 'end') { if (foe) say(foe, move.won ? 'lose' : 'win'); return; }
  if (!mine && room.players[move.pid]?.isBot) {
    if (move.lines) say(move.pid, 'line');
    else if (move.action === 'remove') say(move.pid, 'cut', 0.6);
    else if (move.blocked) say(move.pid, 'block', 0.6);
  } else if (move.lines && foe && room.players[foe].team !== move.team) say(foe, 'hit');
}

let tensionTimer = null;
let pointsCalled = new Set();
function setTension(on) {
  if (on && !tensionTimer) tensionTimer = setInterval(() => { if (screen === 'game' && !ui.modal) sfx.heartbeat(); }, 1300);
  if (!on) { clearInterval(tensionTimer); tensionTimer = null; }
  document.body.classList.toggle('tense', on);
}

/** A heartbeat while anyone is a single chip from winning. */
function checkMatchPoint(room) {
  if (room.state !== 'playing' || match.meta.mode === 'puzzle') { setTension(false); return; }
  const { game, settings } = room;
  const counts = lineCounts(game.sequences, settings.teamCount);
  const need = linesToWin(settings);
  const close = [...new Set(threatCells(game.board, game.sequences, settings.teamCount).values())].filter((t) => counts[t] === need - 1);
  for (const t of close) {
    if (pointsCalled.has(t)) continue;
    pointsCalled.add(t);
    banner('Match point', `${t === me().team ? 'You are' : `${teamName(t)} is`} one chip away`, teamColors()[t], 1400);
  }
  setTension(close.length > 0);
}

// ---------------- puzzles ----------------
function finishPuzzle() {
  const n = match.meta.n;
  const xp = solvePuzzle(profile, n);
  board.celebrate(0);
  sfx.win();
  haptic([60, 40, 140]);
  sky.confetti([teamColors()[0], '#ffe08a', '#ffffff']);
  banner('Solved!', '', teamColors()[0], 1500);
  const mine = match;
  setTimeout(() => { if (match === mine) showPuzzleResult(true, xp); }, 1900);
}

function showPuzzleResult(solved, xp = 0) {
  const n = match.meta.n;
  const el = $('#results');
  el.innerHTML = `<div class="results-inner puzzle-result">
    <h2 class="${solved ? 'win' : ''}">${solved ? 'Solved' : 'Not yet'}</h2>
    <p>Puzzle ${n} · ${puzzleKind(n).name}${xp ? ` · +${xp} XP` : ''}</p>
    ${solved && n < PUZZLE_COUNT ? `<button class="btn gold wide big" data-act="puzzle" data-n="${n + 1}">Next puzzle</button>` : ''}
    <button class="btn wide ${solved ? '' : 'gold big'}" data-act="puzzle-retry">${solved ? 'Play it again' : 'Try again'}</button>
    <div class="row"><button class="btn ghost" data-act="peek">View board</button><button class="btn ghost" data-act="puzzle-list">All puzzles</button></div>
  </div>`;
  el.hidden = false;
}

async function busy(el, fn) {
  el.disabled = true;
  try { await fn(); }
  catch (e) { toast(e.message || 'Something went wrong'); if (match && !match.room) { dropMatch(); show('friends'); } }
  finally { el.disabled = false; }
}

function needName() {
  if (playerName) return false;
  toast('Enter your name first');
  $('#name')?.focus();
  return true;
}

const ACTIONS = {
  go: (el) => show(el.dataset.to),
  close: () => closeModal(),
  howto: () => howto(0),
  'howto-page': (el) => howto(Number(el.dataset.page)),
  settings: () => settingsModal(),
  share,
  refresh: () => refreshApp(),
  install: () => promptInstall(),
  'install-later': snoozeInstall,
  toggle(el) {
    profile.settings[el.dataset.key] = !profile.settings[el.dataset.key];
    saveProfile(profile);
    applyLook();
    settingsModal();
    renderHand();
  },
  pick(el) {
    const { key, val } = el.dataset;
    if (key === 'netRules') { net.update(match.code, { 'settings.rules': val }).catch((e) => toast(e.message)); return; }
    if (key === 'turnSeconds') { net.update(match.code, { 'settings.turnSeconds': Number(val) }).catch((e) => toast(e.message)); return; }
    if (key === 'soloTimer') { profile.settings.soloTimer = Number(val); saveProfile(profile); }
    else if (key === 'rules') { profile.rules = val; saveProfile(profile); }
    else setup[key] = key === 'onlineTeams' ? Number(val) : val;
    const code = $('#code')?.value;
    rerender();
    if (code) $('#code').value = code;
  },
  rival: (el) => startRival(el.dataset.id),
  'quick-start': startQuick,
  daily: startDaily,
  'share-daily': shareDaily,
  puzzle: (el) => startPuzzle(Number(el.dataset.n)),
  'puzzle-retry': () => startPuzzle(match.meta.n),
  'puzzle-list': () => { leave(); show('puzzles'); },
  emote(el) {
    const now = Date.now();
    if (now - (ui.emotedAt || 0) < 1500) return;
    ui.emotedAt = now;
    net.update(match.code, { emote: { pid: playerId, e: EMOTES[Number(el.dataset.i)], n: now } }).catch(() => {});
  },
  resume() {
    const save = readSave();
    if (!save) { show('home'); return; }
    if (save.kind === 'online') { enterOnline(save.code).catch((e) => gone(e.message)); return; }
    dropMatch({ keepSave: true });
    match = { kind: 'local', room: save.room, meta: save.meta };
    show('game');
    pump();
  },
  create: (el) => needName() || busy(el, async () => {
    const api = await getNet();
    const code = await api.createRoom({ id: playerId, name: playerName }, setup.onlineTeams);
    await enterOnline(code);
  }),
  join: (el) => needName() || busy(el, async () => {
    const code = $('#code').value.trim().toUpperCase();
    if (code.length < 5) { toast('Enter the 5-letter room word'); return; }
    const api = await getNet();
    await api.joinRoom(code, { id: playerId, name: playerName });
    history.replaceState(null, '', location.pathname);
    await enterOnline(code);
  }),
  'join-team': (el) => net.update(match.code, { [`players.${playerId}.team`]: Number(el.dataset.team) }).catch((e) => toast(e.message)),
  'add-bot': (el) => {
    const used = Object.values(match.room.players).map((p) => p.name);
    const id = `bot-${Math.random().toString(36).slice(2, 8)}`;
    net.update(match.code, { [`players.${id}`]: { name: botName(used), team: Number(el.dataset.team), joinedAt: Date.now(), isBot: true, level: 'medium' } }).catch((e) => toast(e.message));
  },
  'remove-bot': (el) => closeModal() || net.update(match.code, { [`players.${el.dataset.id}`]: net.removeField() }).catch((e) => toast(e.message)),
  'team-color'(el) {
    const t = Number(el.dataset.team);
    if (me()?.team !== t) return; // each team picks only its own color
    const used = teamColors().slice(0, match.room.settings.teamCount);
    openModal('color', `<h3>Your team’s color</h3><div class="colors">${TEAM_SWATCHES.map((c) => {
      const owner = used.indexOf(c);
      const note = owner === t ? 'Yours' : owner >= 0 ? 'Taken' : '';
      return `<button class="${note ? note.toLowerCase() : ''}" data-act="set-color" data-team="${t}" data-color="${c}"><i style="background:${c}"></i><b>${COLOR_NAMES[c]}</b><small>${note}</small></button>`;
    }).join('')}</div>
      <button class="btn wide ghost" data-act="close">Cancel</button>`);
  },
  'set-color'(el) {
    const team = Number(el.dataset.team);
    const owner = teamColors().slice(0, match.room.settings.teamCount).indexOf(el.dataset.color);
    if (owner >= 0 && owner !== team) { toast(`${COLOR_NAMES[el.dataset.color]} is the other team’s color`); return; }
    closeModal();
    if (owner === team) return;
    if (match.kind === 'online') {
      net.setColor(match.code, team, el.dataset.color, TEAM_DEFAULT_COLORS).catch((e) => toast(e.message));
      return;
    }
    const colors = [...teamColors()];
    colors[team] = el.dataset.color;
    match.room.settings.teamColors = colors;
    writeSave();
    applyLook();
    renderHud();
    renderHand();
  },
  seat(el) {
    const id = el.dataset.id;
    const p = match.room.players[id];
    if (!p) return;
    const colors = teamColors();
    openModal('seat', `<h3>${esc(id === playerId ? 'You' : p.name)}</h3>
      <div class="rename"><input id="rename" maxlength="20" value="${esc(p.name)}" aria-label="Name" autocomplete="off"><button class="btn" data-act="rename" data-id="${id}">Rename</button></div>
      ${Array.from({ length: match.room.settings.teamCount }, (_, t) => (p.team === t ? '' : `<button class="btn wide join" style="--c:${colors[t]};--ink:${inkOn(colors[t])}" data-act="move" data-id="${id}" data-team="${t}">To ${teamName(t)}</button>`)).join('')}
      ${p.isBot ? `<button class="btn wide" data-act="remove-bot" data-id="${id}">Remove bot</button>` : ''}
      <button class="btn wide ghost" data-act="close">Cancel</button>`);
  },
  rename(el) {
    const { id } = el.dataset;
    const name = $('#rename').value.trim();
    if (!name) { toast('Enter a name'); return; }
    closeModal();
    if (!match.room.players[id]) return; // they left meanwhile
    net.update(match.code, { [`players.${id}.name`]: name }).catch((e) => toast(e.message));
  },
  move(el) {
    closeModal();
    if (!match.room.players[el.dataset.id]) return; // they left meanwhile
    net.update(match.code, { [`players.${el.dataset.id}.team`]: Number(el.dataset.team) }).catch((e) => toast(e.message));
  },
  start: (el) => busy(el, () => net.start(match.code)),
  leave,
  theme(el) { profile.theme = el.dataset.id; saveProfile(profile); applyLook(); rerender(); },
  chip(el) { profile.chip = el.dataset.id; saveProfile(profile); applyLook(); rerender(); },
  'game-menu': gameMenu,
  card(el) {
    const id = el.dataset.card;
    ui.selected = ui.selected === id ? null : id;
    sfx.select();
    renderHand();
  },
  swap() {
    const card = ui.selected;
    ui.selected = null;
    sfx.deal();
    dispatch(playerId, { type: 'swap', card }, match.room.game.moveNo);
  },
  pass: () => dispatch(playerId, { type: 'pass' }, match.room.game.moveNo),
  pause() {
    net.update(match.code, { paused: !match.room.paused }).catch((e) => toast(e.message));
    closeModal();
  },
  restart() {
    closeModal();
    if (match.kind === 'online') { net.restart(match.code).catch((e) => toast(e.message)); return; }
    rematch();
  },
  rematch(el) {
    if (match.kind === 'online') { busy(el, () => net.voteRematch(match.code, playerId)); return; }
    rematch();
  },
  results: () => showResults(),
  peek: () => { $('#results').hidden = true; },
};

function rematch() {
  const { meta, room } = match;
  if (meta.mode === 'journey') startRival(meta.rivalId);
  else if (meta.mode === 'daily') startDaily();
  else if (meta.mode === 'puzzle') startPuzzle(meta.n);
  else localMatch(meta, room.players, room.settings.teamCount, { order: turnOrder(room.players, { shuffle: true }) });
}

document.addEventListener('click', (e) => {
  if (e.target === $('#modal')) { closeModal(); return; }
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  if (el.dataset.act !== 'card') sfx.tap();
  ACTIONS[el.dataset.act]?.(el);
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'name') {
    playerName = e.target.value.trim();
    localStorage.setItem('cr_player_name', playerName);
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (ui.modal) closeModal();
    else if (screen === 'game') { if (ui.selected) { ui.selected = null; renderHand(); } else gameMenu(); }
  }
  if (e.key === 'Enter' && e.target.id === 'code') $('[data-act=join]').click();
  if (e.key === 'Enter' && e.target.id === 'rename') $('[data-act=rename]').click();
  if (screen === 'game' && !ui.modal && /^[1-7]$/.test(e.key)) $('#hand').children[Number(e.key) - 1]?.click();
});

// ---------------- boot ----------------
$('#version').textContent = `v${APP_VERSION}`;
$('#emotes').innerHTML = EMOTES.map((e, i) => `<button data-act="emote" data-i="${i}" aria-label="React">${e}</button>`).join('');
applyLook();
localStorage.removeItem('cr_solo'); // saves from the previous version can't be resumed
localStorage.removeItem('cr_room');
const invited = new URLSearchParams(location.search).get('room');
const saved = readSave();
if (invited) show('friends');
else if (saved?.kind === 'online') { show('home'); enterOnline(saved.code).catch((e) => gone(e.message)); }
else show('home');
if (!profile.seenHowTo) {
  howto(0);
  profile.seenHowTo = true;
  saveProfile(profile);
}
initPwa({
  // Never reload under someone's thumbs: a match in play waits until they leave it.
  canReload: () => screen !== 'game' && !ui.modal,
  beforeReload: () => { if (screen === 'game' && match) sessionStorage.setItem('cr_resume', '1'); },
  onInstallChange: () => { if (screen === 'home') rerender(); },
  toast,
});
// A manual refresh during a match drops you straight back into it.
if (sessionStorage.getItem('cr_resume')) {
  sessionStorage.removeItem('cr_resume');
  if (saved?.kind === 'local') ACTIONS.resume();
}
