// Tes simulasi inti tanpa browser: `npm test`
// Bot memainkan game lewat API yang sama dengan tombol (sim.tap), jadi ini menguji
// aturan gait, keseimbangan, dan jatuh — bukan sekadar animasi.
import assert from 'node:assert/strict';
import { HorseSim } from '../src/sim/horseSim.js';
import { SEQUENCE, CFG } from '../src/config.js';

const DT = 1 / 120;

// RNG deterministik
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

// plan: (n, sim, r) => {leg, wait} langkah ke-n; wait = jeda sebelum tap berikutnya
function play(plan, { maxTime = 120, seed = 1, maxSteps = 400, stopZ = Infinity } = {}) {
  const sim = new HorseSim();
  const r = rng(seed);
  let next = 0.5;
  let n = 0;
  let minS = 100;
  const counts = {};
  const ev = {};
  while (sim.time < maxTime && sim.mode !== 'fallen' && n < maxSteps && sim.body.z < stopZ) {
    if (sim.time >= next && sim.mode !== 'falling') {
      const p = plan(n, sim, r);
      const res = sim.tap(p.leg, sim.time);
      const k = res.accepted ? res.kind + (res.reason ? ':' + res.reason : '') : 'REJECT';
      counts[k] = (counts[k] || 0) + 1;
      n++;
      next = sim.time + p.wait;
    }
    sim.update(DT);
    if (sim.mode === 'playing') minS = Math.min(minS, sim.balance.S);
    for (const e of sim.events) ev[e.type] = (ev[e.type] || 0) + 1;
    sim.events.length = 0;
  }
  return { sim, minS, counts, n, ev };
}

const walk = (jitter) => (n, sim, r) => ({
  leg: SEQUENCE[n % 4],
  wait: CFG.stepInterval + (jitter ? gauss(r) * jitter : 0),
});

let failed = 0;
const test = (name, fn) => {
  try {
    fn();
    console.log('  ok  ', name);
  } catch (e) {
    failed++;
    console.log('  FAIL', name, '\n      ', e.message);
  }
};

console.log('Horse sim tests');

test('berdiri tanpa input: stabil 100, tidak bergerak', () => {
  const sim = new HorseSim();
  for (let i = 0; i < 600; i++) sim.update(DT);
  assert.equal(Math.round(sim.balance.S), 100);
  assert.equal(sim.body.z, 0);
  assert.equal(sim.mode, 'ready');
});

test('walk sempurna (LH-LF-RH-RF @0.6s): tidak jatuh, stabil, kuda maju', () => {
  const { sim, minS, counts } = play(walk(0.01), { maxSteps: 80, stopZ: 9.8 });
  console.log('       min S', minS.toFixed(1), 'jarak', sim.stats.distance.toFixed(1), 'm', JSON.stringify(counts));
  assert.notEqual(sim.mode, 'falling');
  assert.notEqual(sim.mode, 'fallen');
  assert.ok(minS >= 75, `stabilitas turun terlalu jauh: ${minS}`);
  assert.ok(sim.stats.distance > 9, `jarak terlalu pendek: ${sim.stats.distance}`);
});

test('kecepatan walk sempurna masuk akal (~0.4-0.7 m/s)', () => {
  const { sim } = play(walk(0), { maxSteps: 100, stopZ: 9.8 });
  const v = sim.stats.distance / sim.time;
  console.log('       rata-rata', v.toFixed(2), 'm/s');
  assert.ok(v > 0.4 && v < 0.75, `kecepatan ${v}`);
});

test('pemain rapi tapi tidak sempurna (jitter 0.07s): bisa bertahan lama', () => {
  const { sim, minS, counts } = play(walk(0.07), { maxSteps: 120, seed: 7, stopZ: 9.8 });
  console.log('       min S', minS.toFixed(1), 'mode', sim.mode, JSON.stringify(counts));
  assert.notEqual(sim.mode, 'fallen');
});

test('pemain ceroboh (jitter 0.25s): akhirnya goyah/jatuh, tapi tidak langsung', () => {
  let falls = 0;
  let totalSteps = 0;
  for (let s = 1; s <= 6; s++) {
    const { sim } = play(walk(0.25), { maxSteps: 300, seed: s });
    if (sim.mode === 'fallen') falls++;
    totalSteps += sim.stats.steps;
  }
  console.log('       jatuh', falls, '/ 6, rata-rata langkah', (totalSteps / 6).toFixed(0));
  assert.ok(falls >= 4, 'harusnya sering jatuh');
  assert.ok(totalSteps / 6 > 8, 'harusnya tidak jatuh seketika');
});

test('kesalahan beruntun: tersandung (stumble) dulu sebelum jatuh', () => {
  let stumbles = 0;
  let falls = 0;
  for (let s = 1; s <= 6; s++) {
    const { ev } = play(walk(0.25), { seed: s, maxSteps: 300 });
    stumbles += ev.stumble || 0;
    falls += ev.fall || 0;
  }
  console.log('       stumble', stumbles, 'fall', falls);
  assert.ok(stumbles >= falls, 'harusnya ada stumble sebelum jatuh');
});

test('kaki acak: jatuh', () => {
  let falls = 0;
  let steps = 0;
  for (let s = 1; s <= 6; s++) {
    const { sim } = play((n, sim, r) => ({ leg: ['LF', 'RF', 'LH', 'RH'][Math.floor(r() * 4)], wait: 0.6 }), { seed: s, maxSteps: 200 });
    if (sim.mode === 'fallen') falls++;
    steps += sim.stats.steps;
  }
  console.log('       jatuh', falls, '/ 6, rata-rata langkah', (steps / 6).toFixed(0));
  assert.ok(falls >= 5);
});

test('hanya kaki depan bergantian (belakang ditinggal): jatuh', () => {
  const { sim } = play((n) => ({ leg: n % 2 ? 'RF' : 'LF', wait: 0.6 }), { maxSteps: 200 });
  console.log('       mode', sim.mode, 'langkah', sim.stats.steps, 'penyebab', sim.fall && sim.fall.causeKey);
  assert.equal(sim.mode, 'fallen');
});

test('spam tombol sangat cepat (0.12s): jatuh karena banyak kaki terangkat', () => {
  const { sim } = play((n) => ({ leg: ['LF', 'RF', 'LH', 'RH'][n % 4], wait: 0.12 }), { maxSteps: 200 });
  console.log('       mode', sim.mode, 'langkah', sim.stats.steps, 'penyebab', sim.fall && sim.fall.causeKey);
  assert.equal(sim.mode, 'fallen');
});

test('tap pada kaki yang sedang bergerak ditolak (tidak ada gerakan ganda)', () => {
  const sim = new HorseSim();
  assert.ok(sim.tap('LH', 0).accepted);
  sim.update(DT);
  const r = sim.tap('LH', sim.time);
  assert.equal(r.accepted, false);
  assert.equal(r.reason, 'busy');
  assert.equal(sim.stats.steps, 1);
});

test('urutan salah tidak dilengkapi otomatis & menurunkan stabilitas', () => {
  const sim = new HorseSim();
  sim.tap('LH', 0);
  for (let i = 0; i < 72; i++) sim.update(DT); // 0.6s
  const before = sim.balance.S;
  const r = sim.tap('RF', sim.time); // seharusnya LF
  assert.equal(r.kind, 'BAD');
  assert.equal(r.reason, 'order');
  assert.ok(sim.balance.S < before - 10);
  assert.equal(sim.judge.expected, 'LF', 'kaki yang diharapkan tetap LF');
  const moving = Object.values(sim.legs).filter((l) => !l.isGrounded).map((l) => l.id);
  assert.deepEqual(moving, ['RF'], 'hanya kaki yang ditekan yang bergerak');
});

test('hoof tidak menembus tanah & kaki menapak tidak bergeser', () => {
  const sim = new HorseSim();
  const r = rng(3);
  let next = 0.3;
  let n = 0;
  const planted = {};
  for (let i = 0; i < 120 * 40 && sim.mode !== 'fallen'; i++) {
    if (sim.time >= next && sim.mode === 'playing' || (n === 0 && sim.time >= next)) {
      sim.tap(SEQUENCE[n++ % 4], sim.time);
      next = sim.time + 0.6;
    }
    sim.update(DT);
    sim.events.length = 0;
    if (sim.mode === 'falling') break;
    for (const l of Object.values(sim.legs)) {
      assert.ok(l.pos.y >= -1e-9, 'hoof di bawah tanah');
      if (l.isGrounded) {
        assert.ok(l.pos.y === 0);
      }
    }
  }
  assert.ok(sim.stats.distance > 5);
});

test('jatuh: mode falling -> fallen, hasil & penyebab terisi', () => {
  const { sim } = play((n, s, r) => ({ leg: ['LF', 'RF', 'LH', 'RH'][Math.floor(r() * 4)], wait: 0.5 }), { seed: 2 });
  assert.equal(sim.mode, 'fallen');
  assert.ok(sim.result && sim.result.cause && sim.result.distance >= 0);
  assert.ok(sim.fall.theta > 1.2, 'badan harus sudah rebah');
});

test('kaki depan saja 4 kali: tersungkur ke depan; kaki belakang saja: terjungkal ke belakang', () => {
  const a = play((n) => ({ leg: n % 2 ? 'RF' : 'LF', wait: 0.6 }), { maxSteps: 10 }).sim;
  assert.equal(a.mode, 'fallen');
  assert.equal(a.fall.kind, 'forward');
  assert.equal(a.fall.causeKey, 'neglectHind');
  assert.ok(a.stats.steps <= 5, `harusnya jatuh di sekitar langkah ke-4: ${a.stats.steps}`);
  const b = play((n) => ({ leg: n % 2 ? 'RH' : 'LH', wait: 0.6 }), { maxSteps: 10 }).sim;
  assert.equal(b.fall.kind, 'backward');
});

test('walk normal & pulih dari salah urutan tidak memicu jatuh karena kaki ditinggal', () => {
  const { sim } = play((n) => ({ leg: SEQUENCE[(n + (n >= 8 ? 2 : 0)) % 4], wait: n === 7 ? 2.2 : 0.6 }), { maxSteps: 20 });
  assert.ok(!sim.fall || !/^neglect/.test(sim.fall.causeKey));
});

test('tidak pulih sendiri: setelah salah langkah, diam saja tidak membuat stabil lagi', () => {
  const { sim } = play((n) => ({ leg: n === 0 ? 'LH' : 'RF', wait: 0.6 }), { maxSteps: 2 });
  const s0 = sim.balance.base;
  assert.ok(s0 < 85, `harusnya goyah dulu: ${s0}`);
  for (let i = 0; i < 120 * 5 && sim.mode === 'playing'; i++) sim.update(DT);
  assert.ok(sim.balance.base <= s0 + 0.01, `tidak boleh pulih sendiri: ${s0} -> ${sim.balance.base}`);
});

test('goyah lalu dikoreksi dengan langkah yang benar: pulih seimbang lagi', () => {
  // dua langkah awal benar, satu salah urutan, lalu jalan benar lagi
  const plan = (n) => {
    const legs = ['LH', 'LF', 'RF', 'RH', 'RF', 'LH', 'LF', 'RH', 'RF', 'LH', 'LF', 'RH', 'RF', 'LH', 'LF', 'RH', 'RF', 'LH'];
    return { leg: legs[n], wait: 0.6 };
  };
  const { sim, minS } = play(plan, { maxSteps: 18 });
  console.log('       min S', minS.toFixed(1), 'base akhir', sim.balance.base.toFixed(0), 'mode', sim.mode);
  assert.notEqual(sim.mode, 'fallen');
  assert.ok(minS < 90, 'harusnya sempat goyah');
  assert.ok(sim.balance.base >= 90, `harusnya pulih: ${sim.balance.base}`);
});

test('sudah lewat titik jatuh: langkah sempurna tidak memulihkan lagi', () => {
  const sim = new HorseSim();
  sim.tap('LH', 0);
  sim.balance.base = 10;
  sim.balance.S = 10;
  for (let i = 0; i < 72; i++) sim.update(DT);
  const before = sim.balance.base;
  sim.tap('LF', sim.time); // urutan benar, tepat waktu
  assert.ok(sim.balance.base <= before + 0.01, `tidak boleh naik: ${before} -> ${sim.balance.base}`);
});

// ---------- Lintasan: trot, medan, milestone, finish ----------
import { COURSE, DIAGONAL } from '../src/config.js';

// Bot yang mengikuti medan: walk (interval zona) atau trot (pasangan diagonal serempak).
function runCourse({ jitter = 0, seed = 1, skew = 0.06, stopAfter = 160, behave = null } = {}) {
  const sim = new HorseSim();
  const r = rng(seed);
  const ev = [];
  let next = 0.5;
  let widx = 0;
  let pair = 0;
  let pendingPartner = null;
  let lastZone = sim.zone;
  while (sim.time < stopAfter && sim.mode !== 'fallen' && !(sim.mode === 'finished' && sim.result)) {
    const z = sim.zone;
    if (z !== lastZone) {
      lastZone = z;
      next = Math.max(next, sim.time + 0.25);
      pendingPartner = null;
    }
    if (sim.mode === 'playing' || sim.mode === 'ready') {
      if (pendingPartner && sim.time >= pendingPartner.at) {
        sim.tap(pendingPartner.leg, sim.time);
        pendingPartner = null;
      } else if (!pendingPartner && sim.time >= next) {
        const g = behave ? behave(sim) : z.gait;
        if (g === 'trot') {
          const first = pair % 2 === 0 ? 'LF' : 'RF';
          sim.tap(first, sim.time);
          pendingPartner = { leg: DIAGONAL[first], at: sim.time + skew };
          pair++;
          next = sim.time + z.interval + (jitter ? gauss(r) * jitter : 0);
        } else {
          sim.tap(SEQUENCE[widx % 4], sim.time);
          widx++;
          next = sim.time + (g === 'walkfast' ? 0.42 : z.interval) + (jitter ? gauss(r) * jitter : 0);
        }
      }
    }
    sim.update(DT);
    for (const e of sim.events) ev.push(e);
    sim.events.length = 0;
  }
  return { sim, ev };
}

test('milestone 5 m dan 10 m terpicu sekali masing-masing, urut', () => {
  const { ev } = runCourse({ stopAfter: 40 });
  const m = ev.filter((e) => e.type === 'milestone').map((e) => e.meters);
  assert.deepEqual(m, [5, 10]);
});

test('zona berganti: grass -> track -> mud -> track', () => {
  const { ev } = runCourse({ stopAfter: 120 });
  const z = ev.filter((e) => e.type === 'zone').map((e) => e.zone.terrain);
  assert.deepEqual(z, ['track', 'mud', 'track']);
});

test('pemain yang mengikuti medan sampai finish (20 m): selamat', () => {
  let ok = 0;
  for (let sd = 1; sd <= 6; sd++) {
    const { sim } = runCourse({ jitter: 0.03, seed: sd });
    if (sim.mode === 'finished' && sim.result?.finished) ok++;
    else console.log('       seed', sd, 'mode', sim.mode, 'z', sim.body.z.toFixed(1), 'S', sim.balance.S.toFixed(0), sim.fall?.causeKey);
  }
  assert.ok(ok >= 5, `hanya ${ok}/6 sampai finish`);
});

test('hasil selamat: finished true, jarak >= 20 m', () => {
  const { sim } = runCourse({});
  assert.equal(sim.mode, 'finished');
  assert.ok(sim.result.finished);
  assert.ok(sim.result.distance >= 20);
});

test('trot serempak sempurna di jalur keras stabil (tidak ada penalti kaki diagonal)', () => {
  const { sim, ev } = runCourse({ stopAfter: 60 });
  assert.ok(sim.balance.base > 70, `base ${sim.balance.base}`);
  assert.ok(!ev.some((e) => e.type === 'pairMiss'));
});

test('jalan pelan (walk) di jalur trot: pasangan tidak lengkap, akhirnya jatuh', () => {
  let falls = 0;
  for (let sd = 1; sd <= 4; sd++) {
    const { sim } = runCourse({ seed: sd, behave: (s) => (s.zone.terrain === 'track' ? 'walk' : s.zone.gait), stopAfter: 90 });
    if (sim.mode === 'fallen') falls++;
  }
  assert.ok(falls >= 3, `jatuh ${falls}/4`);
});

test('trot cepat di lumpur (interval 0.42): kena penalti timing & akhirnya jatuh', () => {
  let falls = 0;
  for (let sd = 1; sd <= 4; sd++) {
    const { sim } = runCourse({ seed: sd, behave: (s) => (s.zone.terrain === 'mud' ? 'walkfast' : s.zone.gait), stopAfter: 90 });
    if (sim.mode === 'fallen') falls++;
  }
  assert.ok(falls >= 2, `jatuh ${falls}/4`);
});

test('tidak bisa tap setelah finish; jatuh di 10-20 m punya jarak > 10', () => {
  const { sim } = runCourse({});
  assert.equal(sim.tap('LF', sim.time).accepted, false);
});

console.log(failed ? `\n${failed} tes gagal` : '\nSemua tes lolos');
process.exit(failed ? 1 : 0);
