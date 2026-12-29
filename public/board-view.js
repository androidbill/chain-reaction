// The animated canvas board.
import { BOARD_LAYOUT, cardRank, cardSuit, isCorner } from './cards.js';
import { SUIT_PATHS, THEMES, drawPath, roundRect, chipSprite, rgba, shade, path2d, EMBLEMS } from './art.js';
import { Particles } from './fx.js';

const DROP_MS = 420;
const REMOVE_MS = 380;
const CHAIN_MS = 1100;
const easeOutBounce = (t) => {
  const n = 7.5625;
  const d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
};
const clamp01 = (v) => Math.max(0, Math.min(1, v));

export class BoardView {
  constructor(canvas, { onTap, onImpact } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onTap = onTap || (() => {});
    this.onImpact = onImpact || (() => {});
    this.theme = THEMES[0];
    this.chipStyle = 'classic';
    this.colors = ['#9d4dff', '#ffd21f', '#2fd08a'];
    this.board = new Array(100).fill(null);
    this.sequences = [];
    this.targets = new Set();
    this.targetKind = 'place';
    this.threats = new Map();
    this.lastIndex = null;
    this.calm = false;
    this.particles = new Particles();
    this.drops = new Map(); // index -> { at, ms }
    this.slides = new Map(); // index -> { from, at }
    this.zoom = null;
    this.ghosts = []; // removed chips shattering
    this.chains = new Map(); // sequence key -> start time
    this.shake = 0;
    this.introAt = 0;
    this.peek = null;
    this.hover = null;
    this.running = false;
    this.static = document.createElement('canvas');

    canvas.addEventListener('pointerdown', (e) => this._down(e));
    canvas.addEventListener('pointermove', (e) => this._move(e));
    canvas.addEventListener('pointerup', (e) => this._up(e));
    canvas.addEventListener('pointercancel', () => this._cancel());
    canvas.addEventListener('pointerleave', () => { this.hover = null; this._cancel(); });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    if (document.fonts) document.fonts.ready.then(() => this.resize());
  }

  // ---------------- layout ----------------
  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    this.w = rect.width;
    this.h = rect.height;
    this.dpr = dpr;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    // Cells stretch between square and playing-card shaped to fill the space.
    const frame = Math.max(7, Math.min(this.w, this.h) * 0.022);
    let cw = (this.w - frame * 2 - 4) / 10;
    let ch = (this.h - frame * 2 - 4) / 10;
    ch = Math.min(ch, cw * 1.42);
    cw = Math.min(cw, ch * 1.05);
    this.cw = cw;
    this.ch = ch;
    this.frame = frame;
    this.ox = (this.w - cw * 10) / 2;
    this.oy = (this.h - ch * 10) / 2;
    this._paintStatic();
    this._draw(performance.now(), 0);
  }

  cellRect(i) {
    return [this.ox + (i % 10) * this.cw, this.oy + Math.floor(i / 10) * this.ch, this.cw, this.ch];
  }
  center(i) {
    const [x, y, w, h] = this.cellRect(i);
    return [x + w / 2, y + h / 2];
  }
  clientPoint(i) {
    const r = this.canvas.getBoundingClientRect();
    const [x, y] = this.center(i);
    return [r.left + x, r.top + y];
  }
  indexAt(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const c = Math.floor((clientX - r.left - this.ox) / this.cw);
    const row = Math.floor((clientY - r.top - this.oy) / this.ch);
    return c < 0 || c > 9 || row < 0 || row > 9 ? -1 : row * 10 + c;
  }

  setLook(theme, chipStyle, colors) {
    const changed = theme !== this.theme;
    this.theme = theme;
    this.chipStyle = chipStyle;
    if (colors) this.colors = colors;
    if (changed && this.w) this._paintStatic();
  }

  _paintStatic() {
    const { static: cv, dpr, theme: t, cw, ch, ox, oy, frame } = this;
    cv.width = this.canvas.width;
    cv.height = this.canvas.height;
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = cw * 10;
    const H = ch * 10;

    g.save();
    g.shadowColor = 'rgba(0,0,0,.65)';
    g.shadowBlur = 30;
    g.shadowOffsetY = 12;
    const rim = g.createLinearGradient(ox - frame, oy - frame, ox + W + frame, oy + H + frame);
    rim.addColorStop(0, shade(t.trim, 0.35));
    rim.addColorStop(0.3, shade(t.trim, -0.35));
    rim.addColorStop(0.55, t.trim);
    rim.addColorStop(1, shade(t.trim, -0.55));
    g.fillStyle = rim;
    roundRect(g, ox - frame, oy - frame, W + frame * 2, H + frame * 2, frame * 1.8);
    g.fill();
    g.restore();

    const felt = g.createRadialGradient(ox + W / 2, oy + H * 0.4, 10, ox + W / 2, oy + H / 2, Math.max(W, H) * 0.75);
    felt.addColorStop(0, t.felt1);
    felt.addColorStop(1, t.felt2);
    g.fillStyle = felt;
    roundRect(g, ox - frame * 0.45, oy - frame * 0.45, W + frame * 0.9, H + frame * 0.9, frame);
    g.fill();

    const gap = Math.max(1, cw * 0.045);
    const radius = cw * 0.14;
    for (let i = 0; i < 100; i++) {
      const [x0, y0] = this.cellRect(i);
      const x = x0 + gap;
      const y = y0 + gap;
      const w = cw - gap * 2;
      const h = ch - gap * 2;
      g.fillStyle = 'rgba(0,0,0,.35)';
      roundRect(g, x, y + gap, w, h, radius);
      g.fill();
      if (isCorner(i)) {
        const wild = g.createLinearGradient(x, y, x + w, y + h);
        wild.addColorStop(0, shade(t.trim, 0.3));
        wild.addColorStop(1, shade(t.trim, -0.45));
        g.fillStyle = wild;
        roundRect(g, x, y, w, h, radius);
        g.fill();
        g.strokeStyle = t.felt2;
        g.lineWidth = Math.max(1.5, w * 0.07);
        g.lineCap = 'round';
        // interlocked links: the wild corner
        g.save();
        g.translate(x + w / 2, y + h / 2);
        g.rotate(-0.7);
        for (const dx of [-w * 0.13, w * 0.13]) {
          roundRect(g, dx - w * 0.2, -w * 0.12, w * 0.4, w * 0.24, w * 0.12);
          g.stroke();
        }
        g.restore();
        continue;
      }
      const code = BOARD_LAYOUT[i];
      const suit = cardSuit(code);
      const rank = cardRank(code);
      const ink = suit === 'H' || suit === 'D' ? '#bd2338' : '#171c33';
      const paper = g.createLinearGradient(x, y, x + w * 0.4, y + h);
      paper.addColorStop(0, '#fffcf2');
      paper.addColorStop(1, '#e6d9bb');
      g.fillStyle = paper;
      roundRect(g, x, y, w, h, radius);
      g.fill();
      g.strokeStyle = 'rgba(150,115,45,.45)';
      g.lineWidth = 1;
      roundRect(g, x + 1.5, y + 1.5, w - 3, h - 3, radius * 0.8);
      g.stroke();
      g.fillStyle = ink;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `800 ${Math.min(w * (rank === '10' ? 0.56 : 0.64), h * 0.46)}px Outfit, system-ui, sans-serif`;
      g.fillText(rank, x + w / 2, y + h * 0.3);
      drawPath(g, SUIT_PATHS[suit], x + w / 2, y + h * 0.72, Math.min(w * 0.55, h * 0.4), ink);
    }
  }

  // ---------------- state ----------------
  sync(board, sequences) {
    this.board = board.slice();
    this.sequences = sequences.map((s) => ({ ...s }));
  }

  reset() {
    this.drops.clear();
    this.slides.clear();
    this.zoom = null;
    this.chains.clear();
    this.ghosts = [];
    this.particles.list = [];
    this.lastIndex = null;
    this.targets = new Set();
    this.threats = new Map();
    this.introAt = this.calm ? 0 : performance.now();
  }

  /** Blast wave: a ring from each new line's middle. */
  shockwave(sequence) {
    if (this.calm) return;
    const [x, y] = this.center(sequence.cells[2]);
    this.ghosts.push({ kind: 'wave', x, y, color: this.colors[sequence.team], at: performance.now() });
    this.shake = Math.max(this.shake, 16);
  }

  shove(from, to, team) {
    this.board[from] = null;
    this.board[to] = team;
    if (!this.calm) this.slides.set(to, { from: this.center(from), at: performance.now() });
  }

  drop(index, team, slow = 1) {
    this.board[index] = team;
    this.lastIndex = index;
    if (this.calm) return;
    const now = performance.now();
    this.drops.set(index, { at: now, ms: DROP_MS * slow });
    if (slow > 1) this.zoom = { index, at: now, ms: DROP_MS * slow + 500 };
    setTimeout(() => {
      const [x, y] = this.center(index);
      this.particles.burst(x, y, this.colors[team], { count: 26, speed: 150, size: 3.2 });
      this.particles.burst(x, y, '#fff3c4', { count: 10, speed: 110, size: 2.2 });
      this.ghosts.push({ kind: 'ring', x, y, color: this.colors[team], at: performance.now() });
      this.shake = Math.max(this.shake, 4);
      this.onImpact();
    }, DROP_MS * slow * 0.38);
  }

  remove(index, team) {
    this.board[index] = null;
    this.lastIndex = index;
    if (this.calm) return;
    const [x, y] = this.center(index);
    this.ghosts.push({ kind: 'chip', x, y, team, at: performance.now() });
    this.particles.burst(x, y, this.colors[team], { count: 30, speed: 240, size: 5, gravity: 520, shape: 'paper' });
    this.shake = Math.max(this.shake, 7);
  }

  /** Lights up each new line space by space. */
  chain(sequence) {
    const key = sequence.cells.join(',');
    this.sequences.push(sequence);
    if (this.calm) return;
    const at = performance.now();
    this.chains.set(key, at);
    sequence.cells.forEach((cell, i) => setTimeout(() => {
      const [x, y] = this.center(cell);
      this.particles.burst(x, y, this.colors[sequence.team], { count: 34, speed: 230, size: 4, life: 1.1 });
      this.particles.burst(x, y, '#ffffff', { count: 8, speed: 170, size: 2.4 });
      this.shake = Math.max(this.shake, 6);
    }, 130 * i));
  }

  celebrate(team) {
    if (this.calm) return;
    const cells = this.sequences.filter((s) => s.team === team).flatMap((s) => s.cells);
    cells.forEach((cell, i) => setTimeout(() => {
      const [x, y] = this.center(cell);
      this.particles.burst(x, y, i % 2 ? this.colors[team] : '#ffe08a', { count: 30, speed: 280, size: 5, gravity: 260, life: 1.4, shape: 'paper' });
    }, 70 * i));
  }

  // ---------------- loop ----------------
  start() {
    if (this.running) return;
    this.running = true;
    this.resize();
    let last = performance.now();
    const loop = (now) => {
      if (!this.running) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this._draw(now, dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  stop() { this.running = false; }

  _draw(now, dt) {
    if (!this.w) return;
    const { ctx, cw, ch, dpr } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.shake *= Math.pow(0.002, dt);
    if (this.shake > 0.3) ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    const intro = this.introAt ? clamp01((now - this.introAt) / 700) : 1;
    ctx.globalAlpha = intro;
    ctx.save();
    if (intro < 1) {
      const s = 0.93 + 0.07 * (1 - (1 - intro) ** 3);
      ctx.translate(this.w / 2, this.h / 2);
      ctx.scale(s, s);
      ctx.translate(-this.w / 2, -this.h / 2);
    }
    if (this.zoom) {
      const k = (now - this.zoom.at) / this.zoom.ms;
      if (k >= 1) this.zoom = null;
      else {
        const s = 1 + 0.35 * Math.sin(Math.PI * k);
        const [zx, zy] = this.center(this.zoom.index);
        ctx.translate(zx, zy);
        ctx.scale(s, s);
        ctx.translate(-zx, -zy);
      }
    }
    ctx.drawImage(this.static, 0, 0, this.w, this.h);

    const pulse = this.calm ? 0.8 : 0.5 + 0.5 * Math.sin(now / 260);
    const gap = Math.max(1, cw * 0.045);
    const radius = cw * 0.14;

    // where the selected card(s) can go
    for (const i of this.targets) {
      const [x, y] = this.cellRect(i);
      const color = this.targetKind === 'remove' ? '#ff3b4e' : '#ffc93c';
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 8 + 10 * pulse;
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(2, cw * 0.075);
      roundRect(ctx, x + gap, y + gap, cw - gap * 2, ch - gap * 2, radius);
      ctx.stroke();
      ctx.restore();
      if (this.board[i] == null && this.targets.size < 30) {
        ctx.fillStyle = rgba(color, 0.14 + 0.16 * pulse);
        roundRect(ctx, x + gap, y + gap, cw - gap * 2, ch - gap * 2, radius);
        ctx.fill();
      }
    }

    // one chip short of a line
    for (const [i, team] of this.threats) {
      const [x, y] = this.center(i);
      ctx.save();
      ctx.strokeStyle = this.colors[team];
      ctx.globalAlpha = 0.45 + 0.5 * pulse;
      ctx.lineWidth = Math.max(1.5, cw * 0.06);
      ctx.setLineDash([cw * 0.14, cw * 0.1]);
      ctx.lineDashOffset = this.calm ? 0 : -now / 60;
      ctx.beginPath();
      ctx.arc(x, y, Math.min(cw, ch) * 0.4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // completed line beams, under the chips
    for (const seq of this.sequences) this._beam(ctx, seq, now);

    const r = Math.min(cw, ch) * 0.42;
    const locked = new Set(this.sequences.flatMap((s) => s.cells));
    for (let i = 0; i < 100; i++) {
      const team = this.board[i];
      if (team == null) continue;
      const sprite = chipSprite(this.colors[team], team, this.chipStyle, r * dpr);
      const size = sprite.width / dpr;
      let [x, y] = this.center(i);
      let scale = 1;
      const slide = this.slides.get(i);
      if (slide) {
        const k = clamp01((now - slide.at) / 420);
        const e = 1 - (1 - k) ** 3;
        x = slide.from[0] + (x - slide.from[0]) * e;
        y = slide.from[1] + (y - slide.from[1]) * e;
        if (k >= 1) this.slides.delete(i);
      }
      const falling = this.drops.get(i);
      if (falling) {
        const k = clamp01((now - falling.at) / falling.ms);
        y -= (1 - easeOutBounce(k)) * ch * 2.2;
        scale = 1 + (1 - k) * 0.55;
        if (k >= 1) this.drops.delete(i);
      }
      if (this.peek === i) ctx.globalAlpha = 0.12;
      ctx.drawImage(sprite, x - (size * scale) / 2, y - (size * scale) / 2, size * scale, size * scale);
      ctx.globalAlpha = intro;
      if (locked.has(i)) {
        ctx.strokeStyle = '#ffe9a6';
        ctx.lineWidth = Math.max(1.5, r * 0.13);
        ctx.beginPath();
        ctx.arc(x, y, r * 1.04, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    if (this.lastIndex != null) {
      const [x, y] = this.center(this.lastIndex);
      ctx.save();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = Math.max(1.5, cw * 0.05);
      ctx.shadowColor = '#fff';
      ctx.shadowBlur = 8;
      const spin = this.calm ? 0 : now / 900;
      for (let k = 0; k < 4; k++) {
        ctx.beginPath();
        ctx.arc(x, y, r * 1.2, spin + k * 1.571, spin + k * 1.571 + 0.6);
        ctx.stroke();
      }
      ctx.restore();
    }

    this.ghosts = this.ghosts.filter((gh) => {
      const k = (now - gh.at) / (gh.kind === 'ring' ? 450 : gh.kind === 'wave' ? 650 : REMOVE_MS);
      if (k >= 1) return false;
      if (gh.kind === 'wave') {
        ctx.strokeStyle = gh.color;
        ctx.globalAlpha = 1 - k;
        ctx.lineWidth = cw * 0.7 * (1 - k) + 2;
        ctx.beginPath();
        ctx.arc(gh.x, gh.y, cw * (1 + k * 6), 0, Math.PI * 2);
        ctx.stroke();
      } else if (gh.kind === 'ring') {
        ctx.strokeStyle = gh.color;
        ctx.globalAlpha = 1 - k;
        ctx.lineWidth = 4 * (1 - k) + 1;
        ctx.beginPath();
        ctx.arc(gh.x, gh.y, r * (1 + k * 1.8), 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const sprite = chipSprite(this.colors[gh.team], gh.team, this.chipStyle, r * dpr);
        const size = (sprite.width / dpr) * (1 + k * 0.8);
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.translate(gh.x, gh.y);
        ctx.rotate(k * 2);
        ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
        ctx.restore();
      }
      ctx.globalAlpha = intro;
      return true;
    });

    // desktop hover
    if (this.hover != null && this.targets.has(this.hover)) {
      const [x, y] = this.cellRect(this.hover);
      ctx.fillStyle = 'rgba(255,255,255,.3)';
      roundRect(ctx, x + gap, y + gap, cw - gap * 2, ch - gap * 2, radius);
      ctx.fill();
    }

    this.particles.step(ctx, dt);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  _beam(ctx, seq, now) {
    const at = this.chains.get(seq.cells.join(','));
    const k = at == null ? 1 : clamp01((now - at) / (CHAIN_MS * 0.6));
    const [x0, y0] = this.center(seq.cells[0]);
    const [x1, y1] = this.center(seq.cells[4]);
    const ex = x0 + (x1 - x0) * k;
    const ey = y0 + (y1 - y0) * k;
    const color = this.colors[seq.team];
    const thick = Math.min(this.cw, this.ch) * 0.34;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.shadowColor = color;
    ctx.shadowBlur = 18;
    ctx.strokeStyle = rgba(color, 0.92);
    ctx.lineWidth = thick;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#fff1bd';
    ctx.lineWidth = thick * 0.2;
    ctx.setLineDash([thick * 0.5, thick * 0.55]);
    ctx.lineDashOffset = this.calm ? 0 : -now / 45;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.restore();
  }

  // ---------------- input ----------------
  _down(e) {
    const i = this.indexAt(e.clientX, e.clientY);
    this.press = { i, x: e.clientX, y: e.clientY };
    clearTimeout(this.peekTimer);
    // Press and hold a covered space to see the card underneath. Never on a space
    // you can play, so a slow or firm tap still counts as a move.
    if (i >= 0 && this.board[i] != null && !this.targets.has(i)) {
      this.peekTimer = setTimeout(() => { this.peek = i; this.press = null; }, 450);
    }
  }
  _move(e) {
    if (e.pointerType === 'mouse') {
      this.hover = this.indexAt(e.clientX, e.clientY);
      this.canvas.style.cursor = this.targets.has(this.hover) ? 'pointer' : 'default';
    }
    if (this.press && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > 14) this._cancel();
  }
  _up(e) {
    const press = this.press;
    this._cancel();
    if (press && press.i >= 0 && this.indexAt(e.clientX, e.clientY) === press.i) this.onTap(press.i);
  }
  _cancel() {
    clearTimeout(this.peekTimer);
    this.peek = null;
    this.press = null;
  }
}

export { DROP_MS, CHAIN_MS, path2d, EMBLEMS };
