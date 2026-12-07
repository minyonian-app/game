import { LEG_IDS } from './config.js';

const svg = (inner) => `<svg viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;
const ICON = {
  pause: svg('<path d="M9 5v14M15 5v14"/>'),
  play: svg('<path d="M8 5.5l10.5 6.5L8 18.5z"/>'),
  restart: svg('<path d="M4.5 12a7.5 7.5 0 1 0 2.6-5.7"/><path d="M4 4.5V9h4.5"/>'),
  sound: svg('<path d="M4 9.5v5h3.5l5 3.8V5.7l-5 3.8z"/><path d="M16 9a4 4 0 0 1 0 6"/><path d="M18.6 6.5a7.5 7.5 0 0 1 0 11"/>'),
  mute: svg('<path d="M4 9.5v5h3.5l5 3.8V5.7l-5 3.8z"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5"/>'),
};

const KEYS = { q: 'LF', w: 'RF', a: 'LH', s: 'RH' };
const FILL = [
  [80, '#7bdc6a'],
  [60, '#c9e04f'],
  [40, '#ffc044'],
  [20, '#ff8a3d'],
  [0, '#ff4d4d'],
];
const BEST_KEY = 'hs4l.best';

// Peringkat dari jarak sebelum jatuh
export function rankOf(distance) {
  if (distance > 10) return 'Kamu siap jadi Kuda!';
  if (distance >= 5) return 'Kamu mulai terbiasa jadi kuda!';
  return 'Kamu belom siap jadi kuda!';
}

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

    this.setIcons();
    this.bind();
  }

  // ---------- Setup ----------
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

    // --- tombol kaki: tahan = angkat, lepas = napak. Pointer events + pointer capture,
    // jadi lepas jari di luar tombol tetap terhitung dan banyak jari bisa menahan beberapa kaki.
    this.holding = new Map(); // leg id -> pointerId / 'key'
    const down = (id, src) => {
      if (this.holding.has(id)) return;
      this.legBtn[id].classList.add('pressed');
      if (h.press(id)) this.holding.set(id, src);
      else setTimeout(() => this.legBtn[id].classList.remove('pressed'), 90);
    };
    const up = (id, src) => {
      if (this.holding.get(id) !== src) return;
      this.holding.delete(id);
      this.legBtn[id].classList.remove('pressed');
      h.release(id);
    };
    this.releaseAll = () => {
      for (const [id, src] of [...this.holding]) up(id, src);
      for (const id of LEG_IDS) this.legBtn[id].classList.remove('pressed');
    };
    for (const id of LEG_IDS) {
      const b = this.legBtn[id];
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try {
          b.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        down(id, e.pointerId);
      });
      const end = (e) => up(id, e.pointerId);
      b.addEventListener('pointerup', end);
      b.addEventListener('pointercancel', end);
      b.addEventListener('lostpointercapture', end);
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
        down(KEYS[k], 'key');
      } else if (k === 'p' || k === 'escape') h.togglePause();
      else if (k === 'r') h.restart();
      else if (k === 'm') h.toggleMute();
    });
    window.addEventListener('keyup', (e) => {
      const k = e.key.toLowerCase();
      if (KEYS[k]) {
        this.keysDown.delete(k);
        up(KEYS[k], 'key');
      }
    });
    window.addEventListener('blur', () => {
      this.releaseAll();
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
    $('o-rank').textContent = rankOf(r.distance);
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
    for (const id of LEG_IDS) {
      const leg = sim.legs[id];
      const busy = dead || !leg.isGrounded;
      if (this.prev['b' + id] !== busy) {
        this.prev['b' + id] = busy;
        this.legBtn[id].classList.toggle('busy', busy);
      }
    }
  }
}
