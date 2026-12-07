import { CFG, LEG_IDS, LEG_INFO, SEQUENCE } from './config.js';
import { clamp } from './sim/mathutil.js';

const svg = (inner) => `<svg viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;
const ICON = {
  pause: svg('<path d="M9 5v14M15 5v14"/>'),
  play: svg('<path d="M8 5.5l10.5 6.5L8 18.5z"/>'),
  restart: svg('<path d="M4.5 12a7.5 7.5 0 1 0 2.6-5.7"/><path d="M4 4.5V9h4.5"/>'),
  sound: svg('<path d="M4 9.5v5h3.5l5 3.8V5.7l-5 3.8z"/><path d="M16 9a4 4 0 0 1 0 6"/><path d="M18.6 6.5a7.5 7.5 0 0 1 0 11"/>'),
  mute: svg('<path d="M4 9.5v5h3.5l5 3.8V5.7l-5 3.8z"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5"/>'),
  arrow: svg('<path d="M5 12h13M13 6.5l5.5 5.5-5.5 5.5"/>'),
};

const STATE_TEXT = { GROUNDED: 'SIAP', LIFTING: 'TERANGKAT', SWINGING: 'BERGERAK', LANDING: 'MENDARAT' };
const KEYS = { q: 'LF', w: 'RF', a: 'LH', s: 'RH' };
const FILL = [
  [80, '#7bdc6a'],
  [60, '#c9e04f'],
  [40, '#ffc044'],
  [20, '#ff8a3d'],
  [0, '#ff4d4d'],
];
const BEST_KEY = 'hs4l.best';

export function loadBest() {
  try {
    return { score: 0, distance: 0, ...JSON.parse(localStorage.getItem(BEST_KEY) || '{}') };
  } catch {
    return { score: 0, distance: 0 };
  }
}
function saveBest(b) {
  try {
    localStorage.setItem(BEST_KEY, JSON.stringify(b));
  } catch {
    /* ignore */
  }
}

export class UI {
  constructor(h) {
    this.h = h;
    const $ = (id) => document.getElementById(id);
    this.el = {
      dist: $('v-dist'),
      steps: $('v-steps'),
      score: $('v-score'),
      gait: $('v-gait'),
      stab: $('v-stab'),
      level: $('v-level'),
      fill: $('v-fill'),
      toast: $('toast'),
      toastT: $('toast-t'),
      toastS: $('toast-s'),
      seq: $('seq'),
      mark: $('r-mark'),
      zGood: $('z-good'),
      zPerfect: $('z-perfect'),
      pause: $('b-pause'),
      restart: $('b-restart'),
      mute: $('b-mute'),
      intro: $('intro'),
      pauseOv: $('pause'),
      over: $('over'),
    };
    this.legBtn = {};
    document.querySelectorAll('.leg').forEach((b) => (this.legBtn[b.dataset.leg] = b));
    this.prev = {};
    this.keysDown = new Set();

    this.buildSeq();
    this.buildRhythm();
    this.setIcons();
    this.bind();
  }

  // ---------- Setup ----------
  buildSeq() {
    this.chips = {};
    const frag = document.createDocumentFragment();
    SEQUENCE.forEach((id, i) => {
      if (i) {
        const a = document.createElement('span');
        a.innerHTML = ICON.arrow;
        frag.appendChild(a.firstChild);
      }
      const c = document.createElement('span');
      c.className = 'chip';
      c.style.setProperty('--c', LEG_INFO[id].color);
      c.innerHTML = `<i></i>${id}`;
      this.chips[id] = c;
      frag.appendChild(c);
    });
    this.el.seq.appendChild(frag);
  }

  buildRhythm() {
    // zona timing: GOOD = interval ± toleransi, PERFECT = interval ± jendela perfect. Skala 0..1.2 detik.
    this.rhythmMax = CFG.stepInterval * 2;
    const pct = (s) => `${(clamp(s / this.rhythmMax, 0, 1) * 100).toFixed(2)}%`;
    const place = (el, from, to) => {
      el.style.left = pct(from);
      el.style.width = `${((to - from) / this.rhythmMax) * 100}%`;
    };
    place(this.el.zGood, CFG.stepInterval - CFG.tolerance, CFG.stepInterval + CFG.tolerance);
    place(this.el.zPerfect, CFG.stepInterval - CFG.perfectWindow, CFG.stepInterval + CFG.perfectWindow);
  }

  setIcons() {
    this.el.pause.innerHTML = ICON.pause;
    this.el.restart.innerHTML = ICON.restart;
    this.setMuteIcon(this.h.isMuted());
  }

  setMuteIcon(m) {
    this.el.mute.innerHTML = m ? ICON.mute : ICON.sound;
  }

  bind() {
    const h = this.h;

    // --- tombol kaki: pointer events (mouse + touch + pen), tanpa delay 300ms ---
    for (const id of LEG_IDS) {
      const b = this.legBtn[id];
      const release = () => b.classList.remove('pressed');
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        b.classList.add('pressed');
        h.tap(id);
      });
      b.addEventListener('pointerup', release);
      b.addEventListener('pointercancel', release);
      b.addEventListener('pointerleave', release);
      b.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    // --- anti-zoom iOS: double-tap, pinch, gesture ---
    let lastEnd = 0;
    document.addEventListener(
      'touchend',
      (e) => {
        const now = Date.now();
        if (now - lastEnd < 350) e.preventDefault();
        lastEnd = now;
      },
      { passive: false },
    );
    document.addEventListener('touchmove', (e) => e.touches.length > 1 && e.preventDefault(), { passive: false });
    for (const ev of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick', 'contextmenu']) {
      document.addEventListener(ev, (e) => e.preventDefault());
    }

    // --- keyboard ---
    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (KEYS[k]) {
        e.preventDefault();
        this.keysDown.add(k);
        this.legBtn[KEYS[k]].classList.add('pressed');
        h.tap(KEYS[k]);
      } else if (k === 'p' || k === 'escape') h.togglePause();
      else if (k === 'r') h.restart();
      else if (k === 'm') h.toggleMute();
    });
    window.addEventListener('keyup', (e) => {
      const k = e.key.toLowerCase();
      if (KEYS[k]) {
        this.keysDown.delete(k);
        this.legBtn[KEYS[k]].classList.remove('pressed');
      }
    });
    window.addEventListener('blur', () => {
      for (const id of LEG_IDS) this.legBtn[id].classList.remove('pressed');
      this.keysDown.clear();
    });

    // --- tombol UI ---
    const click = (el, fn) => el.addEventListener('click', fn);
    click(this.el.pause, () => h.togglePause());
    click(this.el.restart, () => h.restart());
    click(this.el.mute, () => h.toggleMute());
    click(document.getElementById('b-start'), () => h.start());
    click(document.getElementById('b-resume'), () => h.togglePause());
    click(document.getElementById('b-restart2'), () => h.restart());
    click(document.getElementById('b-retry'), () => h.restart());
  }

  // ---------- Feedback ----------
  toast(kind, title, sub = '') {
    const t = this.el.toast;
    this.el.toastT.textContent = title;
    this.el.toastS.textContent = sub;
    t.className = `k-${kind}`;
    void t.offsetWidth; // restart animasi
    t.classList.add('show');
  }

  reject(id) {
    const b = this.legBtn[id];
    b.classList.remove('reject');
    void b.offsetWidth;
    b.classList.add('reject');
  }

  flash(id) {
    const b = this.legBtn[id];
    b.classList.remove('flash');
    void b.offsetWidth;
    b.classList.add('flash');
  }

  setPaused(p) {
    this.el.pauseOv.classList.toggle('hidden', !p);
    this.el.pause.innerHTML = p ? ICON.play : ICON.pause;
  }

  hideIntro() {
    this.el.intro.classList.add('hidden');
  }

  hideResult() {
    this.el.over.classList.remove('show');
  }

  showResult(r) {
    const best = loadBest();
    const newScore = r.score > best.score;
    const newDist = r.distance > best.distance + 0.05;
    if (newScore) best.score = r.score;
    if (newDist) best.distance = r.distance;
    if (newScore || newDist) saveBest(best);
    const $ = (id) => document.getElementById(id);
    $('o-cause').textContent = r.cause;
    $('o-score').textContent = r.score.toLocaleString('id-ID');
    $('o-dist').textContent = `${r.distance.toFixed(1)} m`;
    $('o-steps').textContent = r.steps;
    $('o-streak').textContent = r.bestStreak;
    $('o-score-best').textContent = newScore ? 'Rekor baru!' : `Terbaik ${best.score.toLocaleString('id-ID')}`;
    $('o-dist-best').textContent = newDist ? 'Rekor baru!' : `Terbaik ${best.distance.toFixed(1)} m`;
    this.el.over.classList.add('show');
  }

  // ---------- Per-frame ----------
  set(key, el, value, prop = 'textContent') {
    if (this.prev[key] !== value) {
      this.prev[key] = value;
      el[prop] = value;
    }
  }

  update(sim) {
    const st = sim.stats;
    const e = this.el;
    this.set('dist', e.dist, `${st.distance.toFixed(1)} m`);
    this.set('steps', e.steps, String(st.okSteps));
    this.set('score', e.score, Math.round(st.score).toLocaleString('id-ID'));

    const S = Math.max(0, sim.balance.S);
    const lvl = sim.level;
    this.set('stab', e.stab, String(Math.round(S)));
    this.set('level', e.level, sim.fall ? 'JATUH' : lvl.label);
    this.set('gait', e.gait, sim.gaitLabel);
    if (this.prev.S !== Math.round(S * 2)) {
      this.prev.S = Math.round(S * 2);
      e.fill.style.transform = `scaleX(${(S / 100).toFixed(3)})`;
      e.fill.style.backgroundColor = (FILL.find((f) => S >= f[0]) || FILL[4])[1];
    }

    const dead = sim.mode === 'falling' || sim.mode === 'fallen';
    const next = sim.expectedLeg;
    for (const id of LEG_IDS) {
      const leg = sim.legs[id];
      const b = this.legBtn[id];
      const text = dead ? 'JATUH' : STATE_TEXT[leg.state];
      const cls = dead ? 'st-DEAD busy' : `st-${leg.state}${leg.isGrounded ? '' : ' busy'}`;
      if (this.prev['s' + id] !== text) {
        this.prev['s' + id] = text;
        b.querySelector('.state').textContent = text;
      }
      if (this.prev['c' + id] !== cls + (next === id && !dead)) {
        this.prev['c' + id] = cls + (next === id && !dead);
        // ganti hanya kelas status supaya kelas pressed/reject tidak terhapus
        b.classList.remove('st-GROUNDED', 'st-LIFTING', 'st-SWINGING', 'st-LANDING', 'st-DEAD', 'busy', 'next');
        for (const c of cls.split(' ')) b.classList.add(c);
        if (next === id && !dead) b.classList.add('next');
      }
    }
    for (const id of SEQUENCE) {
      const on = id === next && !dead;
      if (this.prev['k' + id] !== on) {
        this.prev['k' + id] = on;
        this.chips[id].classList.toggle('on', on);
      }
    }

    // indikator ritme: waktu sejak langkah terakhir
    const j = sim.judge;
    let live = false;
    let x = 0;
    if (j.lastTime !== null && sim.mode === 'playing') {
      const since = sim.time - j.lastTime;
      if (since < CFG.restartGap) {
        live = true;
        x = clamp(since / this.rhythmMax, 0, 1);
      }
    }
    e.mark.style.left = `${(x * 100).toFixed(2)}%`;
    if (this.prev.live !== live) {
      this.prev.live = live;
      e.mark.classList.toggle('live', live);
    }
  }
}
