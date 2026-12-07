import { CFG, GEO } from '../config.js';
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
const AIR_PENALTY = [0, 0, 45, 85, 100]; // berapa kaki terangkat -> penalti plafon stabilitas
const OMEGA = 9; // kekakuan "pergeseran badan" menuju titik tumpu
const ZETA = 0.75;

// Stabilitas 0..100 dari: jumlah kaki menopang, support polygon vs pusat massa,
// kaki tertinggal terlalu jauh, momentum badan, dan kesalahan koordinasi (event).
export class Balance {
  constructor() {
    this.reset();
  }

  reset() {
    this.S = 100;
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
    this.S = clamp(this.S - amount, -5, 100);
  }

  boost(amount) {
    this.S = clamp(this.S + amount, -5, 100);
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
    this.penAir = AIR_PENALTY[Math.min(this.air, 4)];
    this.penOver = Math.min(60, over * 150);
    this.penCom = this.air <= 1 ? clamp((0.03 - this.margin) / 0.1, 0, 1) * 40 : 0;
    this.ceiling = clamp(100 - (this.penAir + this.penOver + this.penCom), 0, 100);

    if (this.S > this.ceiling) {
      const drop = Math.max((this.S - this.ceiling) * Math.min(1, 7 * dt), 3 * dt);
      this.S = Math.max(this.ceiling, this.S - drop);
    } else if (this.S < this.ceiling) {
      this.S = Math.min(this.ceiling, this.S + CFG.recoverRate * dt);
    }
  }
}
