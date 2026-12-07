import { CFG, GEO, DIAGONAL } from '../config.js';
import { clamp, supportMargin } from './mathutil.js';

export const LEVELS = [
  { key: 'stable', min: 80, label: 'STABIL' },
  { key: 'wobble', min: 60, label: 'SEDIKIT GOYAH' },
  { key: 'unstable', min: 40, label: 'TIDAK STABIL' },
  { key: 'stumble', min: 20, label: 'HAMPIR TERSANDUNG' },
  { key: 'critical', min: 0, label: 'RISIKO JATUH SANGAT TINGGI' },
];
export const levelOf = (s) => LEVELS.find((l) => s >= l.min) || LEVELS[LEVELS.length - 1];

const REST = { x: 0, z: (2 * GEO.foreZ + 2 * GEO.hindZ) / 4 }; // centroid keempat kaki saat berdiri
const AIR_PENALTY = [0, 0, 25, 100, 100]; // berapa kaki terangkat -> penalti plafon stabilitas
const OMEGA = 9; // kekakuan "pergeseran badan" menuju titik tumpu
const ZETA = 0.75;
const TRANSIENT_RECOVER = 30; // penalti sesaat hilang cepat begitu kaki mendarat lagi

// Stabilitas 0..100 dari: jumlah kaki menopang, support polygon vs pusat massa,
// kaki tertinggal terlalu jauh, momentum badan, dan kesalahan koordinasi (event).
export class Balance {
  constructor() {
    this.reset();
  }

  reset() {
    this.trot = false; // trot: dua kaki diagonal di udara itu normal
    this.S = 100; // yang tampil: min(base, plafon sesaat)
    this.base = 100; // kondisi keseimbangan yang menetap: turun karena salah langkah, naik hanya karena langkah bagus
    this.com = { x: 0, z: 0, vx: 0, vz: 0 }; // pergeseran pusat massa relatif posisi diam
    this.margin = 1;
    this.ceiling = 100;
    this.air = 0;
    this.penAir = 0;
    this.penOver = 0;
    this.penCom = 0;
  }

  // Dorongan mendadak pada pusat massa (m/s).
  kick(vx, vz) {
    this.com.vx += vx;
    this.com.vz += vz;
  }

  hit(amount) {
    this.base = clamp(this.base - amount, -5, 100);
    this.S = clamp(this.S - amount, -5, 100);
  }

  boost(amount) {
    this.base = clamp(this.base + amount, -5, 100);
    this.S = clamp(this.S + amount, -5, Math.min(100, this.ceiling));
  }

  // feet: [{contact, x, z, over}] dalam frame badan. speed: kecepatan maju badan (m/s).
  update(dt, feet, speed) {
    const support = feet.filter((f) => f.contact);
    this.air = feet.length - support.length;

    // Badan bergeser ke arah titik tumpu (centroid kaki yang menapak) + condong ke depan karena momentum.
    let tx = 0;
    let tz = 0;
    if (support.length) {
      let cx = 0;
      let cz = 0;
      for (const f of support) {
        cx += f.x;
        cz += f.z;
      }
      tx = cx / support.length - REST.x;
      tz = cz / support.length - REST.z;
    }
    tz += 0.1 * speed;

    const c = this.com;
    c.vx += (OMEGA * OMEGA * (tx - c.x) - 2 * ZETA * OMEGA * c.vx) * dt;
    c.vz += (OMEGA * OMEGA * (tz - c.z) - 2 * ZETA * OMEGA * c.vz) * dt;
    c.x += c.vx * dt;
    c.z += c.vz * dt;

    this.margin = supportMargin({ x: c.x, z: c.z }, support);

    let over = 0;
    for (const f of feet) over += f.over;
    const air = feet.filter((f) => !f.contact);
    const diag = this.trot && air.length === 2 && DIAGONAL[air[0].id] === air[1].id;
    this.penAir = diag ? 0 : AIR_PENALTY[Math.min(this.air, 4)];
    this.penOver = Math.min(60, over * 150);
    this.penCom = diag ? 0 : this.air <= 2 ? clamp((0.03 - this.margin) / 0.1, 0, 1) * (this.air === 2 ? 25 : 40) : 0;
    this.ceiling = clamp(100 - (this.penAir + this.penOver + this.penCom), 0, 100);

    // kondisi menetap tidak pulih sendiri (recoverRate default 0): berdiri diam tidak memperbaiki
    // keseimbangan, hanya langkah yang bagus (boost). Kalau sudah goyah, miringnya pelan-pelan makin parah.
    this.base = Math.min(100, this.base + CFG.recoverRate * dt);
    if (this.base < CFG.driftBelow) this.base = Math.max(0, this.base - (CFG.driftBelow - this.base) * CFG.driftRate * dt);

    // penalti sesaat (kaki terangkat, kaki tertinggal, titik berat) hanya menekan sementara
    const target = Math.min(this.base, this.ceiling);
    if (this.S > target) {
      const drop = Math.max((this.S - target) * Math.min(1, 7 * dt), 3 * dt);
      this.S = Math.max(target, this.S - drop);
    } else if (this.S < target) {
      this.S = Math.min(target, this.S + TRANSIENT_RECOVER * dt);
    }
  }
}
