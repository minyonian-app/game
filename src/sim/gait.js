import { CFG, SEQUENCE } from '../config.js';

// Menilai tap pemain terhadap four-beat walk: LH -> LF -> RH -> RF -> ulang.
// Hanya menilai — tidak pernah menekan tombol atau melengkapi urutan untuk pemain.
export class GaitJudge {
  constructor() {
    this.reset();
  }

  reset() {
    this.idx = null; // indeks urutan yang diharapkan berikutnya (null = belum mulai)
    this.lastTime = null;
    this.history = []; // {kind, reason, leg}
  }

  get expected() {
    return this.idx === null ? null : SEQUENCE[this.idx];
  }

  evaluate(legId, now) {
    const dt = this.lastTime === null ? null : now - this.lastTime;
    const fresh = this.idx === null || dt === null || dt > CFG.restartGap;
    let res;

    if (fresh) {
      // Langkah pertama / ritme dimulai ulang setelah berhenti: kaki mana pun boleh,
      // kaki ini menentukan fase siklus. Timing tidak dinilai.
      res = { kind: 'GOOD', reason: null, free: true, dt, err: 0, orderOK: true, expected: this.expected };
      this.idx = (SEQUENCE.indexOf(legId) + 1) % SEQUENCE.length;
    } else {
      const orderOK = legId === this.expected;
      const err = Math.abs(dt - CFG.stepInterval);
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
      res = { kind, reason, free: false, dt, err, orderOK, expected: this.expected, early: dt < CFG.stepInterval };
      // Urutan yang salah TIDAK dilengkapi otomatis: kaki yang seharusnya tetap ditunggu.
      if (orderOK) this.idx = (this.idx + 1) % SEQUENCE.length;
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
    return last.every((e) => e.kind !== 'BAD') ? 'FOUR-BEAT WALK' : 'TIDAK TERATUR';
  }
}
