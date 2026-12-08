import { CFG, COURSE, SEQUENCE, DIAGONAL } from '../config.js';

// Menilai tap pemain terhadap four-beat walk: LH -> LF -> RH -> RF -> ulang.
// Hanya menilai — tidak pernah menekan tombol atau melengkapi urutan untuk pemain.
export class GaitJudge {
  constructor() {
    this.reset();
  }

  // Ganti gaya jalan (dipanggil saat masuk zona baru). Tap berikutnya dianggap awal ritme baru.
  setGait(gait, interval) {
    this.gait = gait;
    this.interval = interval;
    this.idx = null;
    this.lastTime = null;
    this.open = null;
    this.pairStart = null;
    this.nextPair = null;
  }

  reset() {
    this.gait = 'walk';
    this.interval = CFG.stepInterval;
    this.open = null; // trot: kaki pertama pasangan yang menunggu pasangan diagonalnya
    this.pairStart = null; // waktu tap pertama pasangan sebelumnya (untuk ritme)
    this.nextPair = null; // kaki yang dianggap anggota pasangan berikutnya
    this.idx = null; // indeks urutan yang diharapkan berikutnya (null = belum mulai)
    this.lastTime = null;
    this.wrongLeg = null; // kaki dari tap terakhir yang salah urutan
    this.history = []; // {kind, reason, leg}
  }

  get expected() {
    return this.idx === null ? null : SEQUENCE[this.idx];
  }

  // Trot: sepasang kaki diagonal (LF+RH, RF+LH) ditap hampir bersamaan, lalu pasangan lainnya.
  // Mengembalikan true sekali kalau tap pertama sebuah pasangan tidak dilengkapi tepat waktu.
  pairExpired(now) {
    if (this.open && now - this.open.time > COURSE.pairWindow + 0.06) {
      this.open = null;
      return true;
    }
    return false;
  }

  evaluateTrot(legId, now) {
    let res;
    const o = this.open;
    if (o && now - o.time <= COURSE.pairWindow) {
      if (legId === DIAGONAL[o.leg]) {
        const d = now - o.time;
        res = { kind: d <= COURSE.pairPerfect ? 'PERFECT' : 'GOOD', reason: null, free: false, partner: true, orderOK: true, dt: d, err: 0 };
        this.open = null;
      } else {
        res = { kind: 'BAD', reason: 'order', free: false, partner: true, orderOK: false, dt: now - o.time, err: 0, early: true };
      }
    } else {
      if (o) this.open = null;
      const dt = this.pairStart === null ? null : now - this.pairStart;
      const fresh = dt === null || dt > CFG.restartGap;
      let kind = 'GOOD';
      let reason = null;
      let early = false;
      let err = 0;
      if (!fresh) {
        const expectedOK = !this.nextPair || legId === this.nextPair || legId === DIAGONAL[this.nextPair];
        err = Math.abs(dt - this.interval);
        early = dt < this.interval;
        if (!expectedOK) {
          kind = 'BAD';
          reason = 'order';
        } else if (err <= CFG.perfectWindow) kind = 'PERFECT';
        else if (err <= CFG.tolerance) kind = 'GOOD';
        else {
          kind = 'BAD';
          reason = 'timing';
        }
      }
      res = { kind, reason, free: fresh, partner: false, orderOK: reason !== 'order', dt, err, early };
      this.pairStart = now;
      this.open = { leg: legId, time: now };
      // pasangan berikutnya = diagonal yang lain
      this.nextPair = legId === 'LF' || legId === 'RH' ? 'RF' : 'LF';
    }
    this.lastTime = now;
    res.leg = legId;
    this.history.push({ kind: res.kind, reason: res.reason, leg: legId, time: now });
    if (this.history.length > 8) this.history.shift();
    return res;
  }

  evaluate(legId, now) {
    if (this.gait === 'trot') return this.evaluateTrot(legId, now);
    const dt = this.lastTime === null ? null : now - this.lastTime;
    const fresh = this.idx === null || dt === null || dt > CFG.restartGap;
    let res;

    if (fresh) {
      // Langkah pertama / ritme dimulai ulang setelah berhenti: kaki mana pun boleh,
      // kaki ini menentukan fase siklus. Timing tidak dinilai.
      res = { kind: 'GOOD', reason: null, free: true, dt, err: 0, orderOK: true, expected: this.expected };
      this.idx = (SEQUENCE.indexOf(legId) + 1) % SEQUENCE.length;
      this.wrongLeg = null;
    } else {
      let orderOK = legId === this.expected;
      // Salah urutan cuma dihukum sekali: kalau pemain lanjut dari kaki yang tadi salah mengikuti pola
      // yang benar (kaki berikutnya dalam siklus), ritmenya dianggap pindah fase, bukan salah lagi.
      if (!orderOK && this.wrongLeg && legId === SEQUENCE[(SEQUENCE.indexOf(this.wrongLeg) + 1) % SEQUENCE.length]) {
        orderOK = true;
        this.idx = SEQUENCE.indexOf(legId);
      }
      const err = Math.abs(dt - this.interval);
      let kind;
      let reason = null;
      if (!orderOK) {
        kind = 'BAD';
        reason = 'order';
      } else if (err <= CFG.perfectWindow) {
        kind = 'PERFECT';
      } else if (err <= CFG.tolerance) {
        kind = 'GOOD';
      } else {
        kind = 'BAD';
        reason = 'timing';
      }
      res = { kind, reason, free: false, dt, err, orderOK, expected: this.expected, early: dt < this.interval };
      // Urutan yang salah TIDAK dilengkapi otomatis: kaki yang seharusnya tetap ditunggu.
      if (orderOK) this.idx = (this.idx + 1) % SEQUENCE.length;
      this.wrongLeg = orderOK ? null : legId;
    }

    this.lastTime = now;
    res.leg = legId;
    this.history.push({ kind: res.kind, reason: res.reason, leg: legId, time: now });
    if (this.history.length > 8) this.history.shift();
    return res;
  }

  // Label gait untuk HUD.
  label(now) {
    const h = this.history;
    if (!h.length || now - this.lastTime > CFG.restartGap + 0.8) return 'BERDIRI';
    const last = h.slice(-4);
    if (last.length < 3) return 'MEMULAI';
    return last.every((e) => e.kind !== 'BAD') ? (this.gait === 'trot' ? 'TROT' : 'FOUR-BEAT WALK') : 'TIDAK TERATUR';
  }
}
