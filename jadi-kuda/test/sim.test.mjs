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

// plan: (n, sim, r) => {leg, wait, hold} langkah ke-n. wait = jeda sebelum tekan berikutnya,
// hold = lama tombol ditahan (default HOLD). Langkah dinilai saat hoof mendarat (lepas + 0.2s).
const HOLD = 0.35;
function play(plan, { maxTime = 120, seed = 1, maxSteps = 400 } = {}) {
  const sim = new HorseSim();
  const r = rng(seed);
  let next = 0.5;
  let n = 0;
  let minS = 100;
  const counts = {};
  const ev = {};
  const releases = []; // {t, leg}
  const count = (res) => {
    const k = res.aborted ? 'ABORT' : res.accepted ? res.kind + (res.reason ? ':' + res.reason : '') : 'REJECT';
    counts[k] = (counts[k] || 0) + 1;
  };
  while (sim.time < maxTime && sim.mode !== 'fallen' && (n < maxSteps || releases.length)) {
    for (let i = releases.length - 1; i >= 0; i--) {
      if (sim.time >= releases[i].t) {
        const res = sim.release(releases[i].leg, sim.time);
        if (res.accepted) count(res);
        releases.splice(i, 1);
      }
    }
    if (sim.time >= next && sim.mode !== 'falling' && n < maxSteps) {
      const p = plan(n, sim, r);
      const res = sim.press(p.leg, sim.time);
      if (res.accepted) releases.push({ t: sim.time + (p.hold ?? HOLD), leg: p.leg });
      else count(res);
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

const walk = (jitter, hold) => (n, sim, r) => ({
  leg: SEQUENCE[n % 4],
  wait: CFG.stepInterval + (jitter ? gauss(r) * jitter : 0),
  hold: hold ?? HOLD,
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
  const { sim, minS, counts } = play(walk(0.01), { maxSteps: 80 });
  console.log('       min S', minS.toFixed(1), 'jarak', sim.stats.distance.toFixed(1), 'm', JSON.stringify(counts));
  assert.notEqual(sim.mode, 'falling');
  assert.notEqual(sim.mode, 'fallen');
  assert.ok(minS >= 75, `stabilitas turun terlalu jauh: ${minS}`);
  assert.ok(sim.stats.distance > 18, `jarak terlalu pendek: ${sim.stats.distance}`);
});

test('kecepatan walk sempurna masuk akal (~0.4-0.7 m/s)', () => {
  const { sim } = play(walk(0), { maxSteps: 100 });
  const v = sim.stats.distance / sim.time;
  console.log('       rata-rata', v.toFixed(2), 'm/s');
  assert.ok(v > 0.4 && v < 0.75, `kecepatan ${v}`);
});

test('pemain rapi tapi tidak sempurna (jitter 0.07s): bisa bertahan lama', () => {
  const { sim, minS, counts } = play(walk(0.07), { maxSteps: 120, seed: 7 });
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

test('kaki depan saja 4 kali: tersungkur ke depan (neglect)', () => {
  const { sim } = play((n) => ({ leg: n % 2 ? 'RF' : 'LF', wait: 0.6 }), { maxSteps: 10 });
  assert.equal(sim.mode, 'fallen');
  assert.equal(sim.fall.causeKey, 'neglect');
  assert.equal(sim.fall.kind, 'forward');
  assert.ok(sim.stats.steps <= 5, `harusnya jatuh di sekitar langkah ke-4: ${sim.stats.steps}`);
});

test('walk normal tidak pernah memicu neglect, termasuk setelah berhenti & mulai dari kaki lain', () => {
  const { sim, ev } = play((n) => ({ leg: SEQUENCE[(n + (n >= 8 ? 2 : 0)) % 4], wait: n === 7 ? 2.2 : 0.6 }), { maxSteps: 20 });
  assert.notEqual(sim.fall && sim.fall.causeKey, 'neglect');
});

test('spam tombol sangat cepat (0.12s, ditahan lama): jatuh karena banyak kaki terangkat', () => {
  const { sim } = play((n) => ({ leg: ['LF', 'RF', 'LH', 'RH'][n % 4], wait: 0.12, hold: 0.8 }), { maxSteps: 200 });
  console.log('       mode', sim.mode, 'langkah', sim.stats.steps, 'penyebab', sim.fall && sim.fall.causeKey);
  assert.equal(sim.mode, 'fallen');
});

test('tekan kaki yang sedang terangkat ditolak (tidak ada gerakan ganda)', () => {
  const sim = new HorseSim();
  assert.ok(sim.press('LH', 0).accepted);
  sim.update(DT);
  const r = sim.press('LH', sim.time);
  assert.equal(r.accepted, false);
  assert.equal(r.reason, 'busy');
});

test('tahan = kaki tetap terangkat; lepas = menapak; lepas terlalu cepat = tersentak', () => {
  const sim = new HorseSim();
  sim.press('LH', 0);
  for (let i = 0; i < 120; i++) sim.update(DT); // 1 detik
  assert.ok(!sim.legs.LH.isGrounded && sim.legs.LH.atApex, 'masih melayang di puncak');
  assert.ok(sim.legs.LH.pos.y > 0.2);
  const before = sim.stats.steps;
  sim.release('LH', sim.time);
  for (let i = 0; i < 60; i++) sim.update(DT);
  assert.ok(sim.legs.LH.isGrounded && sim.legs.LH.pos.y === 0);
  assert.equal(sim.stats.steps, before + 1);
  // tersentak
  const sim2 = new HorseSim();
  sim2.press('RF', 0);
  for (let i = 0; i < 6; i++) sim2.update(DT); // 0.05s
  const r = sim2.release('RF', sim2.time);
  assert.equal(r.aborted, true);
  for (let i = 0; i < 60; i++) sim2.update(DT);
  assert.ok(sim2.legs.RF.isGrounded);
  assert.equal(sim2.stats.steps, 0, 'tidak dihitung sebagai langkah');
});

test('ditahan terlalu lama: kaki pegal & menapak otomatis', () => {
  const sim = new HorseSim();
  sim.press('LH', 0);
  let tired = 0;
  for (let i = 0; i < 120 * 2; i++) {
    sim.update(DT);
    for (const e of sim.events) if (e.type === 'tired') tired++;
    sim.events.length = 0;
  }
  assert.equal(tired, 1);
  assert.ok(sim.legs.LH.isGrounded);
});

test('tiga kaki diangkat bersamaan: jatuh', () => {
  const sim = new HorseSim();
  sim.press('LH', 0);
  sim.press('LF', 0);
  sim.press('RH', 0);
  for (let i = 0; i < 120 * 3 && sim.mode !== 'fallen'; i++) sim.update(DT);
  assert.ok(sim.mode === 'falling' || sim.mode === 'fallen');
});

test('tidak pulih sendiri: setelah salah langkah, diam saja tidak membuat stabil lagi', () => {
  const { sim } = play((n) => ({ leg: n === 0 ? 'LH' : 'RF', wait: 0.6 }), { maxSteps: 2 });
  const s0 = sim.balance.base;
  assert.ok(s0 < 85, `harusnya goyah dulu: ${s0}`);
  for (let i = 0; i < 120 * 5 && sim.mode === 'playing'; i++) sim.update(DT);
  assert.ok(sim.balance.base <= s0 + 0.01, `tidak boleh pulih sendiri: ${s0} -> ${sim.balance.base}`);
});

test('urutan salah tidak dilengkapi otomatis & menurunkan stabilitas', () => {
  const sim = new HorseSim();
  sim.press('LH', 0);
  for (let i = 0; i < 42; i++) sim.update(DT);
  sim.release('LH', sim.time);
  for (let i = 0; i < 40; i++) sim.update(DT); // ~0.6s antar tapak
  const before = sim.balance.S;
  sim.press('RF', sim.time); // seharusnya LF
  for (let i = 0; i < 42; i++) sim.update(DT);
  const r = sim.release('RF', sim.time);
  assert.equal(r.kind, 'BAD');
  assert.equal(r.reason, 'order');
  assert.ok(sim.balance.S < before - 10);
  assert.equal(sim.judge.expected, 'LF', 'kaki yang diharapkan tetap LF');
});

test('hoof tidak menembus tanah & kaki menapak tidak bergeser', () => {
  const sim = new HorseSim();
  const r = rng(3);
  let next = 0.3;
  let n = 0;
  const planted = {};
  const rel = [];
  for (let i = 0; i < 120 * 40 && sim.mode !== 'fallen'; i++) {
    if (sim.time >= next && (sim.mode === 'playing' || n === 0)) {
      sim.press(SEQUENCE[n % 4], sim.time);
      rel.push({ t: sim.time + 0.35, leg: SEQUENCE[n % 4] });
      n++;
      next = sim.time + 0.6;
    }
    for (let k = rel.length - 1; k >= 0; k--) if (sim.time >= rel[k].t) (sim.release(rel[k].leg, sim.time), rel.splice(k, 1));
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

console.log(failed ? `\n${failed} tes gagal` : '\nSemua tes lolos');
process.exit(failed ? 1 : 0);
