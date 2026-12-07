// Efek suara sintetis (Web Audio API) — tanpa file aset.
// Suara hoof dipicu event landing tiap kaki, bukan loop acak.
const KEY = 'hs4l.mute';

export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noise = null;
    this.muted = false;
    try {
      this.muted = localStorage.getItem(KEY) === '1';
    } catch {
      /* private mode */
    }
  }

  // Harus dipanggil dari gesture pengguna (iOS). Aman dipanggil berulang.
  unlock() {
    // iOS: tombol silent/ring menyenyapkan Web Audio. Tandai sesi audio sebagai "playback"
    // dan putar elemen <audio> senyap supaya suara tetap keluar.
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    } catch {
      /* ignore */
    }
    this._keepAlive();
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.ctx.onstatechange = () => {
        if (this.ctx.state !== 'running') this._armed = false;
      };
    }
    if (this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
      this._armed = false;
    }
    // bunyikan buffer senyap di dalam gesture: syarat iOS supaya audio benar-benar terbuka
    if (!this._armed) {
      const b = this.ctx.createBuffer(1, 1, 22050);
      const src = this.ctx.createBufferSource();
      src.buffer = b;
      src.connect(this.ctx.destination);
      src.start(0);
      this._armed = this.ctx.state === 'running';
    }
  }

  _keepAlive() {
    if (this._el) {
      if (this._el.paused) this._el.play().catch(() => {});
      return;
    }
    try {
      // WAV senyap 0,5 dtk (mono, 8 kHz, 8-bit) dibuat di tempat
      const n = 4000;
      const buf = new Uint8Array(44 + n);
      const dv = new DataView(buf.buffer);
      const w = (o, t) => [...t].forEach((c, i) => buf.set([c.charCodeAt(0)], o + i));
      w(0, 'RIFF');
      dv.setUint32(4, 36 + n, true);
      w(8, 'WAVEfmt ');
      dv.setUint32(16, 16, true);
      dv.setUint16(20, 1, true);
      dv.setUint16(22, 1, true);
      dv.setUint32(24, 8000, true);
      dv.setUint32(28, 8000, true);
      dv.setUint16(32, 1, true);
      dv.setUint16(34, 8, true);
      w(36, 'data');
      dv.setUint32(40, n, true);
      buf.fill(128, 44);
      const el = new Audio(URL.createObjectURL(new Blob([buf], { type: 'audio/wav' })));
      el.loop = true;
      el.volume = 0.01;
      el.setAttribute('playsinline', '');
      this._el = el;
      el.play().catch(() => {});
    } catch {
      /* ignore */
    }
  }

  setMuted(m) {
    this.muted = m;
    try {
      localStorage.setItem(KEY, m ? '1' : '0');
    } catch {
      /* ignore */
    }
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.02);
  }

  get ready() {
    return !!this.ctx && !this.muted && this.ctx.state === 'running';
  }

  // --- blok bangunan ---
  _out(pan) {
    const g = this.ctx.createGain();
    let tail = g;
    if (this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = pan || 0;
      g.connect(p);
      tail = p;
    }
    tail.connect(this.master);
    return g;
  }

  _burst({ t, dur, gain, type, f0, f1, q = 1, pan = 0, lp = 0 }) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(f0, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    f.Q.value = q;
    const g = this._out(pan);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    let node = f;
    if (lp) {
      const l = c.createBiquadFilter();
      l.type = 'lowpass';
      l.frequency.value = lp;
      f.connect(l);
      node = l;
    }
    node.connect(g);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  _tone({ t, dur, gain, type = 'sine', f0, f1, pan = 0 }) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = this._out(pan);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  // --- suara game ---
  hoof(id, power = 1) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const fore = id[1] === 'F';
    const pan = (id[0] === 'L' ? -1 : 1) * 0.35 * -1; // kuda menghadap +Z: kiri kuda = kiri layar dari belakang
    const v = 0.5 + 0.5 * power;
    this._tone({ t, dur: 0.11, gain: 0.5 * v, f0: fore ? 140 : 105, f1: 55, pan });
    this._burst({ t, dur: 0.07, gain: 0.5 * v, type: 'bandpass', f0: fore ? 1100 : 800, q: 1.1, pan, lp: 2600 });
    this._burst({ t: t + 0.012, dur: 0.12, gain: 0.16 * v, type: 'lowpass', f0: 1800, f1: 400, pan }); // rumput
  }

  lift(id) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this._burst({ t, dur: 0.09, gain: 0.05, type: 'highpass', f0: 3200, pan: (id[0] === 'L' ? -1 : 1) * -0.3 });
  }

  step(kind) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    if (kind === 'PERFECT') this._tone({ t, dur: 0.08, gain: 0.06, type: 'triangle', f0: 1320 });
    else if (kind === 'BAD') this._tone({ t, dur: 0.12, gain: 0.07, type: 'square', f0: 160, f1: 110 });
  }

  reject() {
    if (!this.ready) return;
    this._tone({ t: this.ctx.currentTime, dur: 0.04, gain: 0.05, type: 'square', f0: 240 });
  }

  snort() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this._burst({ t, dur: 0.38, gain: 0.35, type: 'bandpass', f0: 500, f1: 1500, q: 0.9, lp: 2200 });
    this._burst({ t: t + 0.05, dur: 0.3, gain: 0.18, type: 'bandpass', f0: 900, f1: 380, q: 2, lp: 1800 });
    this._tone({ t, dur: 0.28, gain: 0.05, type: 'sawtooth', f0: 190, f1: 130 });
  }

  recover() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this._tone({ t, dur: 0.18, gain: 0.08, type: 'triangle', f0: 523 });
    this._tone({ t: t + 0.09, dur: 0.24, gain: 0.08, type: 'triangle', f0: 784 });
    this.snort();
  }

  // fanfare pendek untuk milestone / finish
  cheer(big = false) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const notes = big ? [523, 659, 784, 1047, 1319] : [659, 880, 1175];
    notes.forEach((f, i) => this._tone({ t: t + i * 0.09, dur: 0.28, gain: 0.09, type: 'triangle', f0: f }));
    this._burst({ t, dur: 0.5, gain: 0.12, type: 'highpass', f0: 3000, f1: 6000, q: 0.7, lp: 9000 });
  }

  stumble() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this._tone({ t, dur: 0.16, gain: 0.5, f0: 120, f1: 50 });
    this._burst({ t, dur: 0.3, gain: 0.35, type: 'lowpass', f0: 900, f1: 250 });
    this._tone({ t: t + 0.04, dur: 0.3, gain: 0.07, type: 'sawtooth', f0: 330, f1: 150 });
  }

  impact(power = 1) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this._tone({ t, dur: 0.5, gain: 0.8 * Math.min(1, power + 0.2), f0: 85, f1: 30 });
    this._burst({ t, dur: 0.55, gain: 0.45 * power, type: 'lowpass', f0: 700, f1: 120 });
  }

  fall() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this._tone({ t, dur: 0.5, gain: 0.07, type: 'sawtooth', f0: 420, f1: 110 }); // ringkikan kaget
    this._burst({ t: t + 0.1, dur: 0.5, gain: 0.2, type: 'lowpass', f0: 1200, f1: 200 });
  }
}
