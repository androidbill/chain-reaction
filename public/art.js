// All of the game's artwork, drawn as vectors so it stays sharp at any size.
import { cardRank, cardSuit, isTwoEyedJack, isOneEyedJack } from './cards.js';

export const SUIT_PATHS = {
  S: 'M50 5C50 5 8 39 8 62C8 76 18 85 29 85C37 85 43 81 47 74C46 84 42 90 34 95H66C58 90 54 84 53 74C57 81 63 85 71 85C82 85 92 76 92 62C92 39 50 5 50 5Z',
  H: 'M50 93C50 93 6 63 6 33C6 18 17 8 30 8C39 8 46 13 50 21C54 13 61 8 70 8C83 8 94 18 94 33C94 63 50 93 50 93Z',
  D: 'M50 3C61 22 73 37 88 50C73 63 61 78 50 97C39 78 27 63 12 50C27 37 39 22 50 3Z',
  C: 'M50 6C62 6 71 15 71 27C71 32 69 37 66 40C68 39 71 38 74 38C86 38 95 47 95 59C95 71 86 80 74 80C65 80 57 75 54 68C54 81 58 89 67 95H33C42 89 46 81 46 68C43 75 35 80 26 80C14 80 5 71 5 59C5 47 14 38 26 38C29 38 32 39 34 40C31 37 29 32 29 27C29 15 38 6 50 6Z',
};

export const TEAM_DEFAULT_COLORS = ['#9d4dff', '#ffd21f', '#2fd08a'];
export const TEAM_SWATCHES = ['#9d4dff', '#ffd21f', '#2196ff', '#ff2e93', '#2fd08a', '#ff4d4d', '#ff8a1c'];
/** A side is called by its color, so the name always matches what's on screen. */
export const COLOR_NAMES = {
  '#9d4dff': 'Purple', '#ffd21f': 'Yellow', '#2196ff': 'Blue', '#ff2e93': 'Pink',
  '#2fd08a': 'Green', '#ff4d4d': 'Red', '#ff8a1c': 'Orange',
};
/** Text color that stays readable on top of a side's color. */
export const inkOn = (color) => (['#ffd21f', '#2fd08a', '#ff8a1c'].includes(color) ? '#1d1400' : '#fff');
// Each team also has its own emblem, so teams never depend on color alone.
export const EMBLEMS = [
  'M50 4C64 27 81 46 81 65C81 83 67 96 50 96C33 96 19 83 19 65C19 46 36 27 50 4Z',
  'M52 4C58 24 80 34 80 62C80 82 66 96 50 96C34 96 20 83 20 65C20 52 27 43 34 37C34 49 40 53 45 54C40 36 44 18 52 4Z',
  'M86 10C92 58 74 88 42 88C34 88 28 85 25 81L14 94L9 89L21 76C12 60 16 40 32 29C47 19 68 22 86 10ZM30 72C40 56 54 45 68 38C52 40 36 52 27 66Z',
];

export const THEMES = [
  { id: 'neon', name: 'Neon Nights', level: 1, bg1: '#1c1148', bg2: '#04030c', felt1: '#1b1552', felt2: '#090720', trim: '#b455ff', accent: '#ff5fc0' },
  { id: 'midnight', name: 'Midnight', level: 2, bg1: '#161b3a', bg2: '#05060f', felt1: '#232a55', felt2: '#10132b', trim: '#d9b36a', accent: '#f4c86a' },
  { id: 'emerald', name: 'Emerald Club', level: 3, bg1: '#0f3b30', bg2: '#030f0c', felt1: '#14503f', felt2: '#082a21', trim: '#e2c27a', accent: '#f1d27f' },
  { id: 'velvet', name: 'Crimson Velvet', level: 6, bg1: '#41121f', bg2: '#100307', felt1: '#5b1a2b', felt2: '#2b0a13', trim: '#e9bd83', accent: '#ffcf8a' },
  { id: 'aurora', name: 'Aurora', level: 10, bg1: '#123a52', bg2: '#0b0620', felt1: '#1d3f66', felt2: '#1b1140', trim: '#8ff0d8', accent: '#8ff0d8' },
  { id: 'obsidian', name: 'Obsidian Gold', level: 15, bg1: '#24201a', bg2: '#050504', felt1: '#1d1a15', felt2: '#0b0a08', trim: '#ffcf5c', accent: '#ffcf5c' },
];

export const CHIPS = [
  { id: 'classic', name: 'Casino', level: 1 },
  { id: 'metal', name: 'Minted', level: 4 },
  { id: 'gem', name: 'Jewel', level: 8 },
  { id: 'neon', name: 'Neon', level: 12 },
];

export function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

export function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

const pathCache = new Map();
export function path2d(d) {
  if (!pathCache.has(d)) pathCache.set(d, new Path2D(d));
  return pathCache.get(d);
}

/** Draw a 100x100 path centred on (x, y) at the given size. */
export function drawPath(ctx, d, x, y, size, fill) {
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(size / 100, size / 100);
  ctx.fillStyle = fill;
  ctx.fill(path2d(d));
  ctx.restore();
}

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// ---------------- Chips (canvas) ----------------
const chipCache = new Map();

/** A pre-rendered chip sprite. The canvas has padding for the shadow/glow. */
export function chipSprite(color, team, style, radius) {
  const r = Math.max(4, Math.round(radius));
  const key = `${color}|${team}|${style}|${r}`;
  let c = chipCache.get(key);
  if (c) return c;
  const size = Math.ceil(r * 2.8);
  c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const m = size / 2;

  // shadow and thickness
  g.save();
  g.shadowColor = style === 'neon' ? color : 'rgba(0,0,0,.55)';
  g.shadowBlur = style === 'neon' ? r * 0.6 : r * 0.3;
  g.shadowOffsetY = style === 'neon' ? 0 : r * 0.18;
  g.fillStyle = shade(color, -0.45);
  g.beginPath(); g.arc(m, m + r * 0.08, r, 0, Math.PI * 2); g.fill();
  g.restore();

  const face = g.createRadialGradient(m - r * 0.35, m - r * 0.45, r * 0.05, m, m, r * 1.1);
  if (style === 'neon') {
    face.addColorStop(0, shade(color, -0.6));
    face.addColorStop(1, '#07070d');
  } else {
    face.addColorStop(0, shade(color, 0.45));
    face.addColorStop(0.55, color);
    face.addColorStop(1, shade(color, -0.3));
  }
  g.fillStyle = face;
  g.beginPath(); g.arc(m, m, r, 0, Math.PI * 2); g.fill();

  if (style === 'classic') {
    g.strokeStyle = 'rgba(255,255,255,.92)';
    g.lineWidth = r * 0.2;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 - 0.2;
      g.beginPath(); g.arc(m, m, r * 0.86, a, a + 0.4); g.stroke();
    }
    g.lineWidth = r * 0.07;
    g.strokeStyle = 'rgba(255,255,255,.55)';
    g.beginPath(); g.arc(m, m, r * 0.6, 0, Math.PI * 2); g.stroke();
  } else if (style === 'metal') {
    g.strokeStyle = '#f6dc9a';
    g.lineWidth = r * 0.14;
    g.beginPath(); g.arc(m, m, r * 0.9, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#fff1c4';
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      g.beginPath(); g.arc(m + Math.cos(a) * r * 0.72, m + Math.sin(a) * r * 0.72, r * 0.045, 0, Math.PI * 2); g.fill();
    }
  } else if (style === 'gem') {
    const pts = Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      return [m + Math.cos(a) * r * 0.66, m + Math.sin(a) * r * 0.66, a];
    });
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % 8];
      g.beginPath();
      g.moveTo(p[0], p[1]);
      g.lineTo(q[0], q[1]);
      g.lineTo(m + Math.cos(q[2]) * r * 0.98, m + Math.sin(q[2]) * r * 0.98);
      g.lineTo(m + Math.cos(p[2]) * r * 0.98, m + Math.sin(p[2]) * r * 0.98);
      g.closePath();
      g.fillStyle = `rgba(${i > 3 && i < 7 ? '255,255,255' : '0,0,0'},${0.1 + (i % 3) * 0.08})`;
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,.35)';
      g.lineWidth = Math.max(0.5, r * 0.03);
      g.stroke();
    });
  } else {
    g.strokeStyle = color;
    g.lineWidth = r * 0.14;
    g.beginPath(); g.arc(m, m, r * 0.86, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,.8)';
    g.lineWidth = r * 0.04;
    g.beginPath(); g.arc(m, m, r * 0.86, 0, Math.PI * 2); g.stroke();
  }

  g.save();
  g.shadowColor = 'rgba(0,0,0,.45)';
  g.shadowOffsetY = r * 0.05;
  g.shadowBlur = r * 0.06;
  drawPath(g, EMBLEMS[team] || EMBLEMS[0], m, m, r * 0.82,
    style === 'metal' ? '#fff1c4' : style === 'neon' ? shade(color, 0.35) : '#fff');
  g.restore();

  // glass highlight
  const gloss = g.createLinearGradient(0, m - r, 0, m);
  gloss.addColorStop(0, 'rgba(255,255,255,.42)');
  gloss.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gloss;
  g.beginPath(); g.ellipse(m, m - r * 0.45, r * 0.68, r * 0.42, 0, 0, Math.PI * 2); g.fill();

  if (chipCache.size > 120) chipCache.clear();
  chipCache.set(key, c);
  return c;
}

// ---------------- Cards (SVG, for the hand and flying cards) ----------------
export const suitSvg = (suit, x, y, size, fill) =>
  `<path transform="translate(${x - size / 2} ${y - size / 2}) scale(${size / 100})" fill="${fill}" d="${SUIT_PATHS[suit]}"/>`;

export const emblemSvg = (team, color, size = 16) =>
  `<svg class="emblem" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true"><path fill="${color}" d="${EMBLEMS[team] || EMBLEMS[0]}"/></svg>`;

const PIPS = {
  2: [[1, 0], [1, 6]], 3: [[1, 0], [1, 3], [1, 6]], 4: [[0, 0], [2, 0], [0, 6], [2, 6]],
  5: [[0, 0], [2, 0], [1, 3], [0, 6], [2, 6]], 6: [[0, 0], [2, 0], [0, 3], [2, 3], [0, 6], [2, 6]],
  7: [[0, 0], [2, 0], [1, 1.5], [0, 3], [2, 3], [0, 6], [2, 6]],
  8: [[0, 0], [2, 0], [1, 1.5], [0, 3], [2, 3], [1, 4.5], [0, 6], [2, 6]],
  9: [[0, 0], [2, 0], [0, 2], [2, 2], [1, 3], [0, 4], [2, 4], [0, 6], [2, 6]],
  10: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2], [0, 4], [2, 4], [1, 5], [0, 6], [2, 6]],
};

const FONT = "Outfit, system-ui, sans-serif";

function jackSvg(code) {
  const wild = isTwoEyedJack(code);
  const [c1, c2, hi] = wild ? ['#3b2a8c', '#0e0a2e', '#8fd8ff'] : ['#7d1630', '#22040d', '#ffb08a'];
  const rays = Array.from({ length: 16 }, (_, i) =>
    `<path d="M70 92L${70 + Math.cos(i / 16 * 6.283) * 90} ${92 + Math.sin(i / 16 * 6.283) * 90}L${70 + Math.cos((i + 0.45) / 16 * 6.283) * 90} ${92 + Math.sin((i + 0.45) / 16 * 6.283) * 90}Z" fill="${hi}" opacity=".09"/>`).join('');
  const art = wild
    ? `<path d="M70 48L80 80L112 92L80 104L70 136L60 104L28 92L60 80Z" fill="url(#gold-${code})" stroke="#fff6d5" stroke-width="1.5"/>
       <path d="M70 66L76 86L96 92L76 98L70 118L64 98L44 92L64 86Z" fill="#fff" opacity=".75"/>`
    : `<g fill="none" stroke="url(#gold-${code})" stroke-width="9" stroke-linecap="round">
        <path d="M66 84L54 72a17 17 0 0 0-24 24l13 13a17 17 0 0 0 22 2"/>
        <path d="M74 100l12 12a17 17 0 0 0 24-24L97 75a17 17 0 0 0-22-2"/></g>
       <g stroke="#fff" stroke-width="4" stroke-linecap="round"><path d="M76 56l-3 12M92 64l-9 8M64 128l3-12M48 120l9-8"/></g>`;
  return `<defs><linearGradient id="bg-${code}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
    <linearGradient id="gold-${code}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff0b8"/><stop offset=".5" stop-color="#e9b44c"/><stop offset="1" stop-color="#b9791f"/></linearGradient>
    <clipPath id="clip-${code}"><rect x="2" y="2" width="136" height="192" rx="13"/></clipPath></defs>
    <rect x="2" y="2" width="136" height="192" rx="13" fill="url(#bg-${code})"/>
    <g clip-path="url(#clip-${code})">${rays}</g>
    <rect x="8" y="8" width="124" height="180" rx="9" fill="none" stroke="url(#gold-${code})" stroke-width="2.5"/>
    <text x="23" y="38" font-family="${FONT}" font-size="28" font-weight="900" text-anchor="middle" fill="#ffe7a8">J</text>
    ${suitSvg(cardSuit(code), 23, 52, 18, '#ffe7a8')}
    ${art}
    <text x="70" y="172" font-family="${FONT}" font-size="25" font-weight="900" text-anchor="middle" letter-spacing="3" fill="#ffe7a8">${wild ? 'WILD' : 'CUT'}</text>`;
}

export function cardSvg(code) {
  if (isTwoEyedJack(code) || isOneEyedJack(code)) {
    return `<svg viewBox="0 0 140 196" class="card-art">${jackSvg(code)}</svg>`;
  }
  const rank = cardRank(code);
  const suit = cardSuit(code);
  const red = suit === 'H' || suit === 'D';
  const ink = red ? '#c32b3d' : '#1b2038';
  // The index is oversized on purpose: it has to read in a phone-sized fanned hand.
  const corner = `<text x="27" y="43" font-family="${FONT}" font-size="${rank === '10' ? 36 : 42}" font-weight="900" text-anchor="middle" letter-spacing="${rank === '10' ? -4 : 0}" fill="${ink}">${rank}</text>${suitSvg(suit, 27, 65, 30, ink)}`;
  let centre;
  if (PIPS[rank]) {
    centre = PIPS[rank].map(([cx, cy]) => suitSvg(suit, 62 + cx * 24, 62 + cy * 18, 21, ink)).join('');
  } else if (rank === 'A') {
    centre = `<circle cx="78" cy="118" r="50" fill="none" stroke="#c9a45c" stroke-width="2.5"/><circle cx="78" cy="118" r="43" fill="none" stroke="#c9a45c" stroke-width="1" stroke-dasharray="3 4"/>${suitSvg(suit, 78, 118, 62, ink)}`;
  } else {
    const crown = rank === 'K'
      ? 'M48 104L44 70L63 86L78 58L93 86L112 70L108 104Z'
      : 'M50 104C46 92 44 80 46 72L60 88C64 74 70 64 78 60C86 64 92 74 96 88L110 72C112 80 110 92 106 104Z';
    centre = `<path d="${crown}" fill="#e3b04b" stroke="#8a5d14" stroke-width="2.5" stroke-linejoin="round"/>
      <rect x="49" y="108" width="58" height="9" rx="3" fill="#e3b04b" stroke="#8a5d14" stroke-width="2"/>
      ${suitSvg(suit, 78, 146, 44, ink)}`;
  }
  return `<svg viewBox="0 0 140 196" class="card-art">
    <defs><linearGradient id="paper-${code}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fffdf6"/><stop offset="1" stop-color="#eadfc6"/></linearGradient></defs>
    <rect x="2" y="2" width="136" height="192" rx="13" fill="url(#paper-${code})"/>
    <rect x="7" y="7" width="126" height="182" rx="9" fill="none" stroke="#cdb273" stroke-width="1.5"/>
    ${corner}${centre}</svg>`;
}

// ---------------- Rival medallions (SVG) ----------------
const GLYPHS = {
  sprout: '<path d="M50 80V50M50 56C50 38 36 30 22 32C22 48 34 58 50 56ZM50 48C50 30 62 20 80 22C80 40 68 50 50 48Z"/>',
  compass: '<circle cx="50" cy="50" r="30" fill="none"/><path d="M62 34L55 56L38 66L45 44Z"/>',
  fox: '<path d="M18 22L38 36H62L82 22L78 55L50 82L22 55ZM36 50l6 4M64 50l-6 4M46 68h8"/>',
  shield: '<path d="M50 18L78 28V50C78 68 66 78 50 84C34 78 22 68 22 50V28Z"/><path d="M50 32V68M36 46H64" fill="none"/>',
  bolt: '<path d="M58 14L26 56H46L40 86L74 42H54Z"/>',
  eye: '<path d="M14 50C26 30 38 24 50 24S74 30 86 50C74 70 62 76 50 76S26 70 14 50Z" fill="none"/><circle cx="50" cy="50" r="13"/>',
  moon: '<path d="M62 18C44 22 34 36 34 52C34 70 50 84 68 80C58 92 28 90 18 64C8 36 34 10 62 18Z"/><path d="M70 30L73 40L83 43L73 46L70 56L67 46L57 43L67 40Z"/>',
  crown: '<path d="M22 70L16 30L36 46L50 20L64 46L84 30L78 70ZM22 80H78"/>',
};

export function medallion(glyph, color, size = 64) {
  const id = `med-${glyph}-${color.slice(1)}`;
  return `<svg class="medallion" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">
    <defs><radialGradient id="${id}" cx=".35" cy=".25" r="1"><stop stop-color="${shade(color, 0.35)}"/><stop offset="1" stop-color="${shade(color, -0.6)}"/></radialGradient></defs>
    <circle cx="50" cy="50" r="48" fill="url(#${id})" stroke="#e9c57a" stroke-width="3"/>
    <circle cx="50" cy="50" r="41" fill="none" stroke="#e9c57a" stroke-width=".8" opacity=".6"/>
    <g transform="translate(14 14) scale(.72)" fill="#fff5db" stroke="#fff5db" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">${GLYPHS[glyph] || GLYPHS.bolt}</g></svg>`;
}
