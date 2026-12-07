import { CFG, GEO, LEG_INFO } from '../config.js';
import { smoothstep } from './mathutil.js';

export const LegState = Object.freeze({
  GROUNDED: 'GROUNDED',
  LIFTING: 'LIFTING',
  SWINGING: 'SWINGING',
  LANDING: 'LANDING',
});

export const LIFT_PEAK = 0.24; // tinggi maksimum hoof saat diangkat (m)
export const RISE_T = 0.2; // detik dari tekan sampai hoof di puncak; lepas sebelum ini = langkah batal
export const DOWN_T = 0.2; // detik dari lepas sampai hoof menapak
export const MAX_HOLD = 1.2; // kaki pegal: otomatis menapak kalau ditahan selama ini
const HOVER = 0.34; // seberapa jauh hoof maju ke depan selama diangkat (m): kaki terayun maju pelan-pelan

// Satu kaki = satu state machine sendiri. Tahan tombol = kaki naik lalu melayang di puncak,
// lepas = kaki turun & menapak. pos = pusat telapak hoof dalam koordinat dunia (y = 0 saat menapak).
export class Leg {
  constructor(id) {
    const info = LEG_INFO[id];
    this.id = id;
    this.fore = info.fore;
    this.side = info.side;
    this.home = { x: info.side * GEO.footX, z: info.fore ? GEO.foreZ : GEO.hindZ };
    this.reset();
  }

  reset() {
    this.state = LegState.GROUNDED;
    this.phase = 'ground'; // ground | up | hold | down
    this.t = 0; // waktu di fase ini
    this.held = 0; // lama sejak ditekan
    this.u = 0; // progres udara 0..1 (0.5 = puncak), dipakai model untuk ayunan
    this.aborted = false;
    this.pos = { x: this.home.x, y: 0, z: this.home.z };
    this.start = { x: this.home.x, z: this.home.z };
    this.from = { x: this.home.x, y: 0, z: this.home.z };
    this.target = { x: this.home.x, z: this.home.z };
    this.dir = { x: 0, z: 1 };
    this.yaw = 0;
    this.startYaw = 0;
    this.targetYaw = 0;
    this.vel = { x: 0, y: 0, z: 0 };
    this.contact = true;
    this.lift = 0; // 0..1 (tinggi relatif puncak)
    this.local = { x: this.home.x, z: this.home.z }; // posisi di frame badan
    this.rel = { x: 0, z: 0 }; // relatif terhadap home
    this.over = 0; // seberapa jauh melewati zona nyaman
    this.scuffPrev = 0;
  }

  get isGrounded() {
    return this.phase === 'ground';
  }

  // true selama tombol masih boleh dilepas jadi langkah (sudah di puncak, belum turun)
  get isHeld() {
    return this.phase === 'up' || this.phase === 'hold';
  }

  get atApex() {
    return this.phase === 'hold';
  }

  // Tombol ditekan: mulai angkat. dir = arah maju badan (vektor dunia).
  startLift(dirX, dirZ, yaw) {
    this.phase = 'up';
    this.state = LegState.LIFTING;
    this.t = 0;
    this.held = 0;
    this.u = 0;
    this.aborted = false;
    this.start = { x: this.pos.x, z: this.pos.z };
    this.startYaw = this.yaw;
    this.targetYaw = yaw;
    this.dir = { x: dirX, z: dirZ };
  }

  // Tombol dilepas setelah puncak: turun menuju target dunia {x,z}.
  release(target, targetYaw) {
    this.beginDown(target, targetYaw);
  }

  // Dilepas terlalu cepat: kaki turun lagi ke titik semula, tidak jadi langkah.
  abort() {
    this.aborted = true;
    this.beginDown({ x: this.start.x, z: this.start.z }, this.yaw);
  }

  beginDown(target, targetYaw) {
    this.phase = 'down';
    this.state = LegState.LANDING;
    this.t = 0;
    this.from = { x: this.pos.x, y: this.pos.y, z: this.pos.z };
    this.startYaw = this.yaw;
    this.target = { x: target.x, z: target.z };
    this.targetYaw = targetYaw;
  }

  // Badan maju: kaki yang sedang diangkat ikut terbawa (hoof melayang di dekat badan, bukan tertinggal di dunia).
  carry(dx, dz) {
    if (this.phase === 'up' || this.phase === 'hold') {
      this.start.x += dx;
      this.start.z += dz;
    }
  }

  // Dorong posisi hoof menapak (dipakai efek tersandung).
  nudge(dx, dz) {
    this.pos.x += dx;
    this.pos.z += dz;
  }

  // Return impact speed (m/s) kalau baru mendarat pada update ini, selain itu 0.
  update(dt) {
    if (this.phase === 'ground') {
      this.vel.x = this.vel.y = this.vel.z = 0;
      return 0;
    }
    const px = this.pos.x;
    const py = this.pos.y;
    const pz = this.pos.z;
    let landedSpeed = 0;
    this.held += dt;
    this.t += dt;

    if (this.phase === 'up') {
      const s = Math.min(1, this.t / RISE_T);
      const e = smoothstep(0, 1, s);
      this.pos.y = LIFT_PEAK * Math.sin((Math.PI / 2) * e);
      this.pos.x = this.start.x + this.dir.x * HOVER * 0.5 * e;
      this.pos.z = this.start.z + this.dir.z * HOVER * 0.5 * e;
      this.u = 0.5 * s;
      this.state = s < 0.45 ? LegState.LIFTING : LegState.SWINGING;
      if (s >= 1) {
        this.phase = 'hold';
        this.t = 0;
      }
    } else if (this.phase === 'hold') {
      // melayang di puncak, pelan-pelan terus maju sedikit
      const e = 0.5 + 0.5 * (1 - Math.exp(-this.t / 0.45));
      this.pos.y = LIFT_PEAK;
      this.pos.x = this.start.x + this.dir.x * HOVER * e;
      this.pos.z = this.start.z + this.dir.z * HOVER * e;
      this.u = 0.5;
      this.state = LegState.SWINGING;
    } else {
      const s = Math.min(1, this.t / DOWN_T);
      const h = smoothstep(0, 1, s);
      this.pos.x = this.from.x + (this.target.x - this.from.x) * h;
      this.pos.z = this.from.z + (this.target.z - this.from.z) * h;
      this.pos.y = this.from.y * Math.cos((Math.PI / 2) * s);
      this.u = 0.5 + 0.5 * s;
      this.state = LegState.LANDING;
      if (s >= 1) {
        landedSpeed = Math.max(0.4, (this.from.y * (Math.PI / 2)) / DOWN_T);
        this.phase = 'ground';
        this.state = LegState.GROUNDED;
        this.pos.y = 0;
        this.u = 0;
      }
    }
    const k = this.targetYaw - this.startYaw;
    this.yaw = this.phase === 'down' ? this.startYaw + k * smoothstep(0, 1, Math.min(1, this.t / DOWN_T)) : this.yaw;
    this.lift = this.pos.y / LIFT_PEAK;
    this.vel.x = (this.pos.x - px) / dt;
    this.vel.z = (this.pos.z - pz) / dt;
    this.vel.y = (this.pos.y - py) / dt;
    if (this.phase === 'ground') this.vel.x = this.vel.y = this.vel.z = 0;
    this.contact = this.phase === 'ground' || this.pos.y < 0.02;
    return landedSpeed;
  }
}
