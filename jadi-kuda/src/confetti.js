// Confetti 2D di atas kanvas 3D. Tidak menahan input (pointer-events: none) dan berhenti sendiri.
const COLORS = ['#ff6b57', '#2ec4b6', '#ffb703', '#8b7bff', '#ffe066', '#ff9ec2', '#ffffff'];

export class Confetti {
  constructor(host) {
    this.canvas = document.createElement('canvas');
    Object.assign(this.canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '20' });
    host.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.parts = [];
    this.running = false;
    this.last = 0;
    this.tick = this.tick.bind(this);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.dpr = dpr;
    this.w = w;
    this.h = h;
  }

  // big = hujan confetti dari atas + semburan dari dua sisi
  burst(big = false) {
    this.resize();
    const n = big ? 170 : 90;
    for (let i = 0; i < n; i++) {
      const fromSide = big ? i % 3 : 2;
      let x;
      let y;
      let vx;
      let vy;
      if (fromSide === 0 || fromSide === 1) {
        x = fromSide === 0 ? -10 : this.w + 10;
        y = this.h * (0.55 + Math.random() * 0.15);
        vx = (fromSide === 0 ? 1 : -1) * (260 + Math.random() * 380);
        vy = -(420 + Math.random() * 520);
      } else {
        x = this.w * (0.15 + Math.random() * 0.7);
        y = this.h * (0.18 + Math.random() * 0.1);
        vx = (Math.random() - 0.5) * 520;
        vy = -(120 + Math.random() * 380);
      }
      this.parts.push({
        x, y, vx, vy,
        w: 6 + Math.random() * 6,
        h: 9 + Math.random() * 7,
        rot: Math.random() * 6.28,
        vr: (Math.random() - 0.5) * 14,
        flip: Math.random() * 6.28,
        color: COLORS[(Math.random() * COLORS.length) | 0],
        life: 2.6 + Math.random() * 1.4,
      });
    }
    if (!this.running) {
      this.running = true;
      this.last = performance.now();
      requestAnimationFrame(this.tick);
    }
  }

  clear() {
    this.parts.length = 0;
    this.ctx?.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  tick(now) {
    const dt = Math.min((now - this.last) / 1000, 0.05);
    this.last = now;
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.w, this.h);
    for (const p of this.parts) {
      p.vy += 900 * dt;
      p.vx *= 1 - 1.4 * dt;
      p.vy *= 1 - 0.9 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      p.flip += 9 * dt;
      p.life -= dt;
      c.save();
      c.translate(p.x, p.y);
      c.rotate(p.rot);
      c.globalAlpha = Math.max(0, Math.min(1, p.life));
      c.fillStyle = p.color;
      c.fillRect(-p.w / 2, (-p.h / 2) * Math.cos(p.flip), p.w, p.h * Math.cos(p.flip));
      c.restore();
    }
    this.parts = this.parts.filter((p) => p.life > 0 && p.y < this.h + 40);
    if (this.parts.length) requestAnimationFrame(this.tick);
    else {
      this.running = false;
      c.clearRect(0, 0, this.w, this.h);
    }
  }
}
