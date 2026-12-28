// Recorded cues (sounds/*.mp3) plus small synthesized ones and an optional ambient
// score, all through one AudioContext that unlocks on the first tap.

let ctx = null;
let sfxBus = null;
let musicBus = null;
let soundOn = true;
let musicOn = false;
let musicTimer = null;
const buffers = new Map();

const FILES = {
  turn: './sounds/turn-sound.mp3',
  cardLay: './sounds/card-lay-sound.mp3',
  wild: './sounds/wild-card-sound.mp3',
  remove: './sounds/remove-card-sound.mp3',
  sequence: './sounds/sequence-sound.mp3',
  win: './sounds/win-sound.mp3',
};

function load(url) {
  if (!buffers.has(url)) {
    buffers.set(url, fetch(url).then((r) => r.arrayBuffer()).then((d) => ctx.decodeAudioData(d)).catch(() => null));
  }
  return buffers.get(url);
}

export function unlock() {
  try {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      sfxBus = ctx.createGain();
      sfxBus.gain.value = 0.85;
      sfxBus.connect(ctx.destination);
      musicBus = ctx.createGain();
      musicBus.gain.value = 0.16;
      musicBus.connect(ctx.destination);
      for (const url of Object.values(FILES)) load(url);
      if (musicOn) startMusic();
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  } catch { /* silence is fine */ }
}
document.addEventListener('pointerdown', unlock, { passive: true });
document.addEventListener('keydown', unlock);
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.visibilityState === 'visible') ctx.resume().catch(() => {});
  else ctx.suspend().catch(() => {});
});

export function setAudio({ sound, music }) {
  soundOn = sound;
  musicOn = music;
  if (music && ctx) startMusic();
  else stopMusic();
}

function sample(url, vol = 1) {
  if (!soundOn || !ctx) return;
  const play = () => load(url).then((buffer) => {
    if (!buffer) return;
    const src = ctx.createBufferSource();
    const g = ctx.createGain();
    g.gain.value = vol;
    src.buffer = buffer;
    src.connect(g).connect(sfxBus);
    src.start();
  });
  if (ctx.state === 'running') play();
  else ctx.resume().then(play, () => {});
}

function tone(freq, { at = 0, dur = 0.12, vol = 0.2, type = 'sine', to = null, bus = sfxBus, attack = 0.005 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(bus);
  o.start(t);
  o.stop(t + dur + 0.05);
}
const synth = (fn) => () => { if (soundOn && ctx) fn(); };

export const sfx = {
  tap: synth(() => tone(620, { dur: 0.06, vol: 0.1, type: 'triangle', to: 900 })),
  select: synth(() => { tone(520, { dur: 0.07, vol: 0.12, type: 'triangle' }); tone(780, { at: 0.04, dur: 0.09, vol: 0.1, type: 'triangle' }); }),
  nope: synth(() => tone(180, { dur: 0.16, vol: 0.18, type: 'sawtooth', to: 120 })),
  thud: synth(() => { tone(190, { dur: 0.16, vol: 0.45, to: 55 }); tone(1400, { dur: 0.04, vol: 0.06, type: 'square' }); }),
  deal: synth(() => { for (let i = 0; i < 6; i++) tone(900 + i * 60, { at: i * 0.07, dur: 0.05, vol: 0.06, type: 'triangle' }); }),
  chain: synth(() => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, { at: i * 0.13, dur: 0.5, vol: 0.16, type: 'triangle' }))),
  warn: synth(() => { tone(330, { dur: 0.14, vol: 0.14, type: 'square' }); tone(311, { at: 0.16, dur: 0.18, vol: 0.14, type: 'square' }); }),
  tick: synth(() => tone(1200, { dur: 0.04, vol: 0.09, type: 'square' })),
  lose: synth(() => [392, 330, 262, 196].forEach((f, i) => tone(f, { at: i * 0.18, dur: 0.5, vol: 0.18, type: 'triangle' }))),
  boom: synth(() => { tone(130, { dur: 0.55, vol: 0.6, to: 30 }); tone(90, { dur: 0.4, vol: 0.3, type: 'sawtooth', to: 25 }); tone(2400, { dur: 0.18, vol: 0.05, type: 'square', to: 200 }); }),
  heartbeat: synth(() => { tone(62, { dur: 0.16, vol: 0.5 }); tone(55, { at: 0.24, dur: 0.2, vol: 0.38 }); }),
  slow: synth(() => tone(520, { dur: 1.1, vol: 0.16, type: 'sine', to: 90 })),
  levelUp: synth(() => [523, 659, 784, 1047, 784, 1319].forEach((f, i) => tone(f, { at: i * 0.09, dur: 0.35, vol: 0.18, type: 'triangle' }))),
  turn: () => sample(FILES.turn, 0.8),
  cardLay: () => sample(FILES.cardLay, 0.8),
  wild: () => sample(FILES.wild, 0.85),
  remove: () => sample(FILES.remove, 0.85),
  sequence: () => sample(FILES.sequence, 0.9),
  win: () => sample(FILES.win, 1),
};

// A slow four-chord pad with a sparse bell line.
const CHORDS = [[220, 261.6, 329.6], [174.6, 220, 261.6], [261.6, 329.6, 392], [196, 246.9, 293.7]];
let bar = 0;
function playBar() {
  if (!ctx || !musicOn) return;
  const chord = CHORDS[bar % CHORDS.length];
  for (const f of chord) {
    tone(f / 2, { dur: 4.6, vol: 0.22, bus: musicBus, attack: 1.4 });
    tone(f * 1.003, { dur: 4.4, vol: 0.09, type: 'triangle', bus: musicBus, attack: 1.8 });
  }
  for (let i = 0; i < 3; i++) {
    if (Math.random() < 0.7) tone(chord[Math.floor(Math.random() * 3)] * 4, { at: 0.6 + i * 1.3, dur: 1.4, vol: 0.07, bus: musicBus });
  }
  bar++;
}
function startMusic() {
  if (musicTimer) return;
  playBar();
  musicTimer = setInterval(playBar, 4000);
}
function stopMusic() {
  clearInterval(musicTimer);
  musicTimer = null;
}

export function buzz(pattern) {
  try { if (navigator.vibrate) navigator.vibrate(pattern); } catch { /* unsupported */ }
}
