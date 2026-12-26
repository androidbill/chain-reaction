// Particles, and a full-screen layer for confetti and ambient motes.

export class Particles {
  constructor() { this.list = []; }

  burst(x, y, color, { count = 24, speed = 160, size = 4, gravity = 300, life = 0.8, shape = 'spark' } = {}) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random() * 0.9);
      this.list.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.25, g: gravity,
        size: size * (0.5 + Math.random()), color, age: 0, life: life * (0.6 + Math.random() * 0.7),
        shape, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12,
      });
    }
  }

  step(ctx, dt) {
    for (const p of this.list) {
      p.age += dt;
      p.vy += p.g * dt;
      p.vx *= 1 - 1.4 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      const k = 1 - p.age / p.life;
      if (k <= 0) continue;
      ctx.globalAlpha = Math.min(1, k * 1.6);
      ctx.fillStyle = p.color;
      if (p.shape === 'spark') {
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * k, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-p.size, -p.size * 0.55, p.size * 2, p.size * 1.1 * Math.abs(Math.cos(p.rot * 1.7)) + 1);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
    this.list = this.list.filter((p) => p.age < p.life);
  }
}

export class Sky {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.particles = new Particles();
    this.color = '#f4c86a';
    this.calm = false;
    this.motes = Array.from({ length: 34 }, () => ({
      x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.8, s: 0.004 + Math.random() * 0.012, p: Math.random() * 6,
    }));
    this.last = performance.now();
    window.addEventListener('resize', () => this.resize());
    this.resize();
    const loop = (t) => { this.frame(t); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = this.w * dpr;
    this.canvas.height = this.h * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  frame(t) {
    const dt = Math.min(0.05, (t - this.last) / 1000);
    this.last = t;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.w, this.h);
    if (!this.calm) {
      ctx.fillStyle = this.color;
      for (const m of this.motes) {
        m.y -= m.s * dt * 2;
        if (m.y < -0.02) { m.y = 1.02; m.x = Math.random(); }
        ctx.globalAlpha = 0.12 + 0.18 * (0.5 + 0.5 * Math.sin(t / 900 + m.p));
        ctx.beginPath(); ctx.arc(m.x * this.w, m.y * this.h, m.r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    this.particles.step(ctx, dt);
  }

  confetti(colors) {
    if (this.calm) return;
    for (let i = 0; i < 9; i++) {
      setTimeout(() => {
        const color = colors[i % colors.length];
        this.particles.burst(this.w * (0.15 + Math.random() * 0.7), this.h * (0.15 + Math.random() * 0.3), color,
          { count: 45, speed: 330, size: 6, gravity: 420, life: 2.2, shape: 'paper' });
      }, i * 170);
    }
  }
}
