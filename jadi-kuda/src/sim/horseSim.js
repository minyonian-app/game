import { CFG, COURSE, GEO, LEG_IDS, SEQUENCE, zoneAt } from '../config.js';
import { Leg } from './leg.js';
import { GaitJudge } from './gait.js';
import { Balance, levelOf } from './balance.js';
import { clamp, lerp, smoothstep } from './mathutil.js';

// Batas "kaki tertinggal" (m, relatif posisi home di frame badan)
const SOFT_LIMIT = 0.62; // badan tidak boleh maju lebih jauh dari ini selama ada kaki menapak yang tertinggal
const COMFORT = 0.47; // lewat dari ini = kaki dianggap tertinggal / terlalu teregang
const HARD_LIMIT = 0.66; // kaki yang masih menapak diseret supaya tidak melewati batas jangkauan sendi
const TROT_ADV = 0.23; // maju per tap saat trot (satu pasangan = 0.46 m)
const TROT_REACH = 1.15;
const WARMUP = [0.45, 0.45, 0.45, 0.7, 0.85]; // 4 langkah pertama: kaki belum "berbaris", badan maju pelan
const STUMBLE_T = 0.9;
const TIP_POINT = 18; // keseimbangan menetap di bawah ini = sudah lewat titik jatuh, langkah tidak bisa memulihkan
const ROLL_MAX = 1.3; // sudut badan saat sudah rebah ke samping
const FLOOR_Y = 0.46; // tinggi pusat badan saat rebah

const QUALITY = {
  PERFECT: { adv: 1, reach: 1, hit: 0, boost: 7, points: 100 },
  GOOD: { adv: 0.92, reach: 0.95, hit: 0, boost: 4, points: 60 },
  timing: { adv: 0.55, reach: 0.8, hit: 16, boost: 0, points: -20 },
  order: { adv: 0.35, reach: 0.55, hit: 24, boost: 0, points: -30 },
};

export const CAUSE_TEXT = {
  order: 'Urutan kakimu kurang pas, kamu kehilangan keseimbangan.',
  timing: 'Timing langkah meleset dari ritme jalan.',
  overlap: 'Terlalu banyak kaki terangkat bersamaan.',
  lag: 'Ada kaki yang tertinggal terlalu jauh di belakang badan.',
  com: 'Titik berat badan keluar dari kaki penopang.',
  neglectHind: 'Kaki belakangmu kelamaan tidak melangkah, kamu tersungkur ke depan.',
  neglectFore: 'Kaki depanmu kelamaan tidak melangkah, kamu terjungkal ke belakang.',
};

const defaultPose = () => ({
  bodyX: 0,
  bodyY: GEO.bodyY,
  roll: 0,
  pitch: 0,
  yawOff: 0,
  chestRoll: 0,
  chestYaw: 0,
  hipRoll: 0,
  hipYaw: 0,
  neckPitch: 0,
  neckYaw: 0,
  headPitch: 0,
  headYaw: 0,
  fold: 0,
  stumbleEnv: 0,
  wobble: 0,
  breath: 0,
});

export class HorseSim {
  constructor() {
    this.legs = {};
    for (const id of LEG_IDS) this.legs[id] = new Leg(id);
    this.judge = new GaitJudge();
    this.balance = new Balance();
    this.events = [];
    this.reset();
  }

  reset() {
    for (const id of LEG_IDS) this.legs[id].reset();
    this.judge.reset();
    this.balance.reset();
    this.events.length = 0;

    this.mode = 'ready'; // ready -> playing -> falling -> fallen | finished
    this.zone = zoneAt(0);
    this.milestone = 0; // berapa milestone jarak yang sudah terlewati
    this.finishT = 0;
    this.judge.setGait(this.zone.gait, this.zone.interval);
    this.balance.trot = false;
    this.time = 0;
    this.body = { x: 0, z: 0, yaw: 0, yawVel: 0, pending: 0, speed: 0 };
    this.stats = { steps: 0, okSteps: 0, perfect: 0, good: 0, bad: 0, distance: 0, score: 0, streak: 0, bestStreak: 0 };
    this.recentMistakes = 0;
    this.cause = { order: 0, timing: 0, overlap: 0, lag: 0, com: 0 };
    this.run = { group: null, n: 0 }; // berapa langkah beruntun hanya oleh kaki depan / hanya kaki belakang
    this.stumble = { active: false, t: 0, leg: null, prevP: 0, cool: 0 };
    this.fall = null;
    this.result = null;
    this.lastResult = null;
    this.pose = defaultPose();
    this.bob = 0;
    this.bobVel = 0;
    this.nod = 0;
    this.nodVel = 0;
    this.prevS = 100;
    this.computeFrames();
  }

  // ---------- Input ----------
  // now = waktu simulasi (detik) saat tap terjadi. Return hasil evaluasi untuk UI/audio.
  tap(id, now = this.time) {
    if (this.mode === 'ready') this.mode = 'playing';
    if (this.mode !== 'playing') return { accepted: false, reason: 'inactive', leg: id };

    const leg = this.legs[id];
    if (!leg.isGrounded) {
      this.events.push({ type: 'reject', leg: id });
      return { accepted: false, reason: 'busy', leg: id };
    }
    this.events.push({ type: 'lift', leg: id });

    const r = this.judge.evaluate(id, now);
    const grp = leg.fore ? 'fore' : 'hind';
    this.run = this.run.group === grp && !r.free ? { group: grp, n: this.run.n + 1 } : { group: grp, n: 1 };
    const qKey = r.kind === 'BAD' ? r.reason : r.kind;
    const q = QUALITY[qKey];
    const st = this.stats;
    const b = this.body;

    // --- efek ke stabilitas & penilaian ---
    const mult = (1 + 0.35 * this.recentMistakes) * CFG.penaltyScale;
    if (r.kind === 'BAD') {
      const hit = q.hit * mult;
      this.balance.hit(hit);
      this.cause[r.reason] += hit;
      this.recentMistakes += r.reason === 'order' ? 1 : 0.6;
      st.bad++;
      st.streak = 0;
      const jitter = 0.75 + 0.5 * Math.abs(Math.sin(this.time * 12.9898 + st.steps * 4.1));
      if (r.reason === 'order') {
        // langkah salah: badan terlempar ke samping & kuda mulai berjalan miring
        b.yawVel += leg.side * 0.38 * jitter;
        this.balance.kick(-leg.side * 0.45, 0);
      } else {
        b.yawVel += leg.side * (r.early ? 1 : -1) * 0.12 * jitter;
        this.balance.kick(0, (r.early ? -1 : 1) * 0.1);
      }
      this.nodVel += r.early ? -1.1 : 1.1;
    } else {
      this.balance.boost(q.boost * this.recoveryFactor());
      st.okSteps++;
      st.streak++;
      st.bestStreak = Math.max(st.bestStreak, st.streak);
      if (r.kind === 'PERFECT') st.perfect++;
      else st.good++;
    }
    const mul = 1 + 0.25 * Math.min(8, Math.floor(st.streak / 4));
    st.score = Math.max(0, st.score + q.points * (q.points > 0 ? mul : 1));

    // --- maju: hanya sebesar langkah yang valid, dibatasi kaki yang tertinggal ---
    const trot = this.judge.gait === 'trot';
    const warm = trot ? 1 : WARMUP[Math.min(st.steps, WARMUP.length)] ?? 1;
    const a = trot ? TROT_ADV : (2 * CFG.reach) / 3; // jarak maju badan per langkah (walk: 4 langkah = 1 stride, trot: 2 langkah = 1 pasangan)
    const want = a * q.adv * warm;
    const adv = clamp(want, 0, Math.max(0, this.advanceSlack(leg)));
    b.pending += adv;

    // --- target pendaratan hoof (relatif posisi badan yang akan dicapai) ---
    const side = leg.side;
    const lateral = r.reason === 'order' ? -side * 0.1 : 0; // salah urutan: kaki mendarat menyilang ke dalam
    const lx = leg.home.x + lateral;
    const lz = leg.home.z + CFG.reach * (trot ? TROT_REACH : 1) * q.reach;
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    const px = b.x + s * b.pending;
    const pz = b.z + c * b.pending;
    leg.startStep({ x: px + lx * c + lz * s, z: pz - lx * s + lz * c }, b.yaw);

    st.steps++;
    this.nodVel += leg.fore ? 0.9 : 0.35;
    const out = { accepted: true, leg: id, ...r, advance: adv, label: r.kind === 'BAD' ? 'BAD STEP' : `${r.kind} STEP` };
    this.lastResult = out;
    this.events.push({ type: 'step', ...out });
    // satu pasang kaki dibiarkan sementara pasangan lainnya sudah melangkah 4 kali berturut-turut:
    // kaki depan saja = badan terdorong maju, tersungkur; kaki belakang saja = terjungkal ke belakang
    if (this.run.n >= 4) this.startFall(this.run.group === 'fore' ? 'neglectHind' : 'neglectFore', this.run.group === 'fore' ? 'forward' : 'backward');
    return out;
  }

  // Langkah yang benar memulihkan keseimbangan hanya kalau posisinya masih bisa diselamatkan.
  // Sudah lewat titik jatuh, titik berat di luar kaki penopang, badan jalan serong, atau kaki
  // teregang jauh: koreksi tidak banyak menolong.
  recoveryFactor() {
    const bal = this.balance;
    if (bal.base < TIP_POINT) return 0;
    let f = 1;
    if (bal.margin < 0) f *= 0.35;
    if (Math.abs(this.body.yaw) > 0.3) f *= 0.35;
    if (bal.penOver > 15) f *= 0.5;
    return f;
  }

  advanceSlack(exceptLeg) {
    let slack = Infinity;
    for (const id of LEG_IDS) {
      const l = this.legs[id];
      if (l === exceptLeg || !l.isGrounded) continue;
      slack = Math.min(slack, l.rel.z - this.body.pending + SOFT_LIMIT);
    }
    return slack;
  }

  // ---------- Simulasi (dipanggil dengan fixed timestep) ----------
  update(dt) {
    this.time += dt;

    if (this.mode === 'falling' || this.mode === 'fallen') {
      for (const id of LEG_IDS) if (!this.legs[id].isGrounded) this.legs[id].update(dt);
      this.advanceBody(dt, false);
      this.computeFrames();
      this.updateFall(dt);
      this.updatePose(dt);
      return;
    }

    // kaki
    for (const id of LEG_IDS) {
      const leg = this.legs[id];
      const impact = leg.update(dt);
      if (impact > 0) {
        this.events.push({ type: 'landing', leg: id, power: clamp(impact / 1.8, 0.3, 1.4) });
        this.bobVel -= leg.fore ? 0.13 : 0.16;
        this.nodVel += leg.fore ? 0.4 : 0.1;
        this.balance.kick(0, leg.fore ? 0.05 : -0.05);
      }
    }

    if (this.mode === 'playing' || this.mode === 'finished') this.advanceBody(dt, this.mode === 'playing');
    this.computeFrames();
    this.constrainFeet();

    // keseimbangan
    this.recentMistakes *= Math.exp(-dt / 3);
    for (const k in this.cause) this.cause[k] *= Math.exp(-dt / 4);
    const feet = LEG_IDS.map((id) => {
      const l = this.legs[id];
      return { id, contact: l.contact, x: l.local.x, z: l.local.z, over: l.over };
    });
    this.balance.update(dt, feet, this.body.speed);
    this.cause.overlap += this.balance.penAir * dt;
    this.cause.lag += this.balance.penOver * dt;
    this.cause.com += this.balance.penCom * dt;

    if (this.mode === 'finished') {
      this.finishT += dt;
      if (this.finishT > 1.8 && !this.result) this.finishRun(true);
    }

    if (this.mode === 'playing') {
      this.updateCourse();
      const S = this.balance.S;
      if (this.stumble.cool > 0) this.stumble.cool -= dt;
      if (S < 40 && this.prevS >= 40 && !this.stumble.active && this.stumble.cool <= 0) this.startStumble();
      if (this.stumble.active) this.updateStumble(dt);
      if (S >= 80 && this.body.speed > 0.05) this.stats.score += dt * 3;
      if (S <= 0) this.startFall();
      this.prevS = this.balance.S; // dibandingkan di update berikutnya, jadi penurunan akibat tap (event) juga terdeteksi
    }
    this.updatePose(dt);
  }

  advanceBody(dt, drive) {
    const b = this.body;
    const move = b.pending * (1 - Math.exp(-dt / 0.28));
    b.pending -= move;
    b.speed = move / dt;
    b.x += Math.sin(b.yaw) * move;
    b.z += Math.cos(b.yaw) * move;
    this.stats.distance = Math.max(this.stats.distance, b.z);
    if (drive) this.stats.score += move * 10;
    // arah jalan kembali lurus pelan-pelan setelah langkah yang tidak sinkron
    b.yawVel += (-3.0 * b.yaw - 2.4 * b.yawVel) * dt;
    b.yaw += b.yawVel * dt;
  }

  // Posisi tiap kaki di frame badan + seberapa jauh melewati zona nyaman.
  computeFrames() {
    const b = this.body;
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    for (const id of LEG_IDS) {
      const l = this.legs[id];
      const dx = l.pos.x - b.x;
      const dz = l.pos.z - b.z;
      l.local.x = dx * c - dz * s;
      l.local.z = dx * s + dz * c;
      l.rel.x = l.local.x - l.home.x;
      l.rel.z = l.local.z - l.home.z;
      l.over = l.isGrounded ? Math.max(0, Math.abs(l.rel.z) - COMFORT) : 0;
    }
  }

  // Foot planting: hoof menapak tidak bergeser, kecuali diseret kalau melewati jangkauan sendi.
  constrainFeet() {
    const b = this.body;
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    for (const id of LEG_IDS) {
      const l = this.legs[id];
      if (!l.isGrounded) continue;
      const cz = clamp(l.rel.z, -HARD_LIMIT, HARD_LIMIT);
      const cx = clamp(l.rel.x, -0.3, 0.3);
      if (cz !== l.rel.z || cx !== l.rel.x) {
        const lx = l.home.x + cx;
        const lz = l.home.z + cz;
        l.pos.x = b.x + lx * c + lz * s;
        l.pos.z = b.z - lx * s + lz * c;
        l.rel.x = cx;
        l.rel.z = cz;
        l.local.x = lx;
        l.local.z = lz;
      }
      l.pos.y = 0;
    }
  }

  // ---------- Lintasan: milestone, medan, finish ----------
  updateCourse() {
    const z = this.body.z;
    const zone = zoneAt(z);
    if (zone !== this.zone) {
      this.zone = zone;
      this.judge.setGait(zone.gait, zone.interval);
      this.balance.trot = zone.gait === 'trot';
      this.run = { group: null, n: 0 };
      this.events.push({ type: 'zone', zone });
    }
    while (this.milestone < COURSE.milestones.length && z >= COURSE.milestones[this.milestone]) {
      this.events.push({ type: 'milestone', meters: COURSE.milestones[this.milestone] });
      this.milestone++;
    }
    // trot: tap pertama sebuah pasangan tidak disusul pasangan diagonalnya
    if (this.judge.pairExpired(this.time)) {
      const hit = 14 * (1 + 0.35 * this.recentMistakes) * CFG.penaltyScale;
      this.balance.hit(hit);
      this.cause.timing += hit;
      this.recentMistakes += 0.6;
      this.stats.bad++;
      this.stats.streak = 0;
      this.stats.score = Math.max(0, this.stats.score - 20);
      this.body.yawVel += (Math.sin(this.time * 17.3) > 0 ? 1 : -1) * 0.1;
      this.nodVel += 1.0;
      this.events.push({ type: 'pairMiss' });
    }
    if (z >= COURSE.finish) {
      this.mode = 'finished';
      this.finishT = 0;
      this.stumble.active = false;
      this.balance.boost(100);
      this.events.push({ type: 'finish' });
    }
  }

  // ---------- Stumble ----------
  startStumble() {
    let pick = null;
    let best = -1;
    for (const id of LEG_IDS) {
      const l = this.legs[id];
      if (!l.isGrounded) continue;
      const score = l.over * 2 + (l.fore ? 0.15 : 0) + Math.abs(Math.sin(this.time * 31 + id.charCodeAt(0))) * 0.1;
      if (score > best) {
        best = score;
        pick = id;
      }
    }
    this.stumble = { active: true, t: 0, leg: pick, prevP: 0, cool: 1.6 };
    this.balance.hit(4);
    this.balance.kick(0, 0.4);
    this.events.push({ type: 'stumble', leg: pick });
  }

  updateStumble(dt) {
    const sb = this.stumble;
    sb.t += dt;
    const p = smoothstep(0, 1, Math.min(1, sb.t / STUMBLE_T));
    const leg = sb.leg && this.legs[sb.leg];
    if (leg && leg.isGrounded) {
      // hoof tergelincir/terseret ke depan lalu menapak lagi di titik baru
      const d = 0.16 * (p - sb.prevP);
      leg.nudge(Math.sin(this.body.yaw) * d, Math.cos(this.body.yaw) * d);
    }
    sb.prevP = p;
    if (sb.t >= STUMBLE_T) sb.active = false;
  }

  // ---------- Fall ----------
  startFall(force = null, kind = 'side') {
    const biggest = Object.entries(this.cause).sort((a, b) => b[1] - a[1])[0];
    const causeKey = force || (biggest && biggest[1] > 1 ? biggest[0] : 'order');
    // Kuda rebah ke sisi kiri (negatif roll = sisi kanan naik). Kamera default ada di sisi kanan,
    // jadi perut dan kaki yang terlipat tetap terlihat saat kuda tergeletak.
    const rs = -1;
    for (const id of LEG_IDS) {
      const l = this.legs[id];
      if (l.phase === 'up') l.beginDown({ x: l.pos.x, z: l.pos.z }, l.yaw); // kaki yang masih terangkat turun saja
    }
    this.fall = { kind, t: 0, rs, theta: 0, omega: 0.5, bounces: 0, settled: false, settledT: 0, fold: 0, causeKey };
    this.mode = 'falling';
    this.stumble.active = false;
    this.body.pending *= 0.5;
    this.result = null;
    this.events.push({ type: 'fall', cause: causeKey });
  }

  updateFall(dt) {
    const f = this.fall;
    if (!f) return;
    f.t += dt;
    if (!f.settled) {
      f.omega += 6.5 * dt;
      f.theta += f.omega * dt;
      if (f.theta >= ROLL_MAX) {
        f.theta = ROLL_MAX;
        this.events.push({ type: 'impact', power: clamp(f.omega / 3, 0.2, 1.2) });
        if (f.omega > 0.8 && f.bounces < 2) {
          f.omega = -0.22 * f.omega;
          f.bounces++;
        } else {
          f.omega = 0;
          f.settled = true;
          f.settledT = 0;
        }
      }
    } else {
      f.settledT += dt;
      if (this.mode === 'falling' && f.settledT > 1.1) {
        this.mode = 'fallen';
        this.finishRun();
      }
    }
    // kaki terlipat: mulai menekuk, lalu penuh saat badan sudah di tanah
    const target = f.theta > 0.55 * ROLL_MAX ? 1 : 0.5;
    f.fold = Math.min(target, f.fold + dt * (target > f.fold ? 1.6 : 0));
    this.body.speed = 0;
  }

  finishRun(won = false) {
    const st = this.stats;
    this.result = {
      finished: won,
      score: Math.round(st.score),
      steps: st.okSteps,
      totalSteps: st.steps,
      distance: st.distance,
      cause: won ? 'Kamu berhasil melewati semua medan sampai garis finish.' : CAUSE_TEXT[this.fall.causeKey],
      causeKey: won ? null : this.fall.causeKey,
      bestStreak: st.bestStreak,
      perfect: st.perfect,
    };
    this.events.push({ type: 'gameover', result: this.result });
  }

  // ---------- Pose (parameter gerak badan untuk renderer) ----------
  updatePose(dt) {
    const P = this.pose;
    const t = this.time;
    const S = this.balance.S;
    const com = this.balance.com;
    const lg = this.legs;

    this.bobVel += (-180 * this.bob - 14 * this.bobVel) * dt;
    this.bob += this.bobVel * dt;
    this.nodVel += (-90 * this.nod - 9 * this.nodVel) * dt;
    this.nod += this.nodVel * dt;

    const w = this.fall ? 0 : clamp((80 - S) / 70, 0, 1);
    const env = this.stumble.active ? Math.sin((Math.PI * this.stumble.t) / STUMBLE_T) : 0;
    const w1 = Math.sin(t * 5.3) * 0.8 + Math.sin(t * 8.9 + 1.3) * 0.35;
    const w2 = Math.sin(t * 4.1 + 0.7);
    const sw = (l) => (l.isGrounded ? 0 : Math.sin(Math.PI * l.u));

    P.wobble = w;
    P.stumbleEnv = env;
    P.breath = Math.sin(t * 1.7);
    P.bodyX = com.x * 0.5 + w1 * 0.02 * w;
    P.roll = -com.x * 0.9 + w1 * 0.1 * w;
    P.pitch = com.z * 0.35 + w2 * 0.035 * w + env * 0.17;
    P.yawOff = w2 * 0.05 * w;
    P.bodyY = GEO.bodyY + this.bob + P.breath * 0.004 - 0.012 * this.balance.air - env * 0.08 - w * 0.03;
    P.chestRoll = 0.035 * (lg.LF.lift - lg.RF.lift);
    P.hipRoll = 0.045 * (lg.LH.lift - lg.RH.lift);
    P.chestYaw = -0.03 * sw(lg.LF) + 0.03 * sw(lg.RF);
    P.hipYaw = -0.04 * sw(lg.LH) + 0.04 * sw(lg.RH);
    P.neckPitch = 0.04 * Math.sin(t * 0.9) + this.nod * 0.5 + env * 0.5 + w * (w2 * 0.12 - 0.05);
    P.neckYaw = Math.sin(t * 4.3 + 0.4) * 0.22 * w;
    P.headPitch = this.nod * 1.0 + env * 0.45 + w * Math.sin(t * 6.1) * 0.12;
    P.headYaw = Math.sin(t * 4.3 + 1.2) * 0.3 * w + (this.stumble.active ? -0.12 * env : 0);
    P.fold = 0;

    if (this.fall) {
      const f = this.fall;
      const k = f.theta / ROLL_MAX;
      P.chestRoll = P.hipRoll = P.chestYaw = P.hipYaw = 0;
      P.fold = f.fold;
      if (f.kind === 'forward' || f.kind === 'backward') {
        // tersungkur: dada turun, hidung ke depan / terjungkal: pantat turun, sedikit miring supaya tidak persis dari samping
        const dir = f.kind === 'forward' ? 1 : -1;
        P.roll = f.rs * 0.22 * k;
        P.bodyY = lerp(f.kind === 'forward' ? 0.72 : 0.8, GEO.bodyY, Math.pow(Math.cos(k * Math.PI * 0.5), 1.2)) + this.bob * 0.3;
        P.pitch = dir * 0.5 * smoothstep(0, 1, k);
        P.bodyX = f.rs * -0.04 * k;
        P.neckPitch = dir > 0 ? 0.1 + 0.5 * k : -0.2 * k;
        P.headPitch = 0.3 + 0.3 * k * dir;
        P.neckYaw = f.rs * 0.15 * k;
        P.headYaw = f.rs * 0.1 * k;
      } else {
        P.roll = f.rs * f.theta;
        P.bodyY = lerp(FLOOR_Y, GEO.bodyY, Math.pow(Math.cos(k * Math.PI * 0.5), 1.2)) + this.bob * 0.3;
        P.pitch = 0.16 * smoothstep(0, 1, k);
        P.bodyX = f.rs * -0.08 * k; // badan bergeser sedikit saat rebah
        P.neckPitch = 0.2 + 0.6 * k;
        P.headPitch = 0.25 + 0.35 * k;
        P.neckYaw = f.rs * 0.25 * k;
        P.headYaw = f.rs * 0.2 * k;
      }
    }
  }

  // ---------- Info untuk UI ----------
  get level() {
    return levelOf(this.balance.S);
  }

  get gaitLabel() {
    if (this.fall) return 'JATUH';
    return this.judge.label(this.time);
  }

  get expectedLeg() {
    return this.judge.expected ?? SEQUENCE[0];
  }
}
