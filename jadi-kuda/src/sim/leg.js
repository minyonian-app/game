import { CFG, GEO, LEG_INFO } from '../config.js';
import { smoothstep } from './mathutil.js';

export const LegState = Object.freeze({
  GROUNDED: 'GROUNDED',
  LIFTING: 'LIFTING',
  SWINGING: 'SWINGING',
  LANDING: 'LANDING',
});

export const LIFT_PEAK = 0.24; // tinggi maksimum hoof saat swing (m)
const LIFT_END = 0.28; // fraksi swing: akhir fase LIFTING
const LAND_START = 0.72; // fraksi swing: awal fase LANDING

// Satu kaki = satu state machine sendiri.
// pos = pusat telapak hoof dalam koordinat dunia (y = 0 saat menapak).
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
    this.t = 0;
    this.u = 0; // progres swing 0..1
    this.pos = { x: this.home.x, y: 0, z: this.home.z };
    this.start = { x: this.home.x, z: this.home.z };
    this.target = { x: this.home.x, z: this.home.z };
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
    return this.state === LegState.GROUNDED;
  }

  // target = {x,z} dunia, tempat hoof akan mendarat.
  startStep(target, targetYaw) {
    this.state = LegState.LIFTING;
    this.t = 0;
    this.u = 0;
    this.start = { x: this.pos.x, z: this.pos.z };
    this.startYaw = this.yaw;
    this.target = { x: target.x, z: target.z };
    this.targetYaw = targetYaw;
  }

  // Dorong posisi hoof menapak (dipakai efek tersandung).
  nudge(dx, dz) {
    this.pos.x += dx;
    this.pos.z += dz;
  }

  // Return impact speed (m/s) kalau baru mendarat pada update ini, selain itu 0.
  update(dt) {
    if (this.state === LegState.GROUNDED) {
      this.vel.x = this.vel.y = this.vel.z = 0;
      return 0;
    }
    const T = CFG.swingDuration;
    this.t += dt;
    let landedSpeed = 0;
    if (this.t >= T) {
      this.t = T;
    }
    const u = this.t / T;
    this.u = u;

    const px = this.pos.x;
    const pz = this.pos.z;
    const h = smoothstep(0.08, 0.92, u);
    this.pos.x = this.start.x + (this.target.x - this.start.x) * h;
    this.pos.z = this.start.z + (this.target.z - this.start.z) * h;
    this.pos.y = LIFT_PEAK * Math.sin(Math.PI * Math.pow(u, 0.85));
    this.yaw = this.startYaw + (this.targetYaw - this.startYaw) * h;
    this.lift = this.pos.y / LIFT_PEAK;
    this.vel.x = (this.pos.x - px) / dt;
    this.vel.z = (this.pos.z - pz) / dt;
    this.vel.y = LIFT_PEAK * Math.PI * 0.85 * Math.pow(u, -0.15) * Math.cos(Math.PI * Math.pow(u, 0.85)) / T;

    this.state = u < LIFT_END ? LegState.LIFTING : u < LAND_START ? LegState.SWINGING : LegState.LANDING;

    if (this.t >= T) {
      this.state = LegState.GROUNDED;
      this.pos.y = 0;
      this.lift = 0;
      landedSpeed = Math.max(0.4, Math.abs(this.vel.y));
      this.vel.x = this.vel.y = this.vel.z = 0;
    }
    this.contact = this.state === LegState.GROUNDED || this.pos.y < 0.02;
    return landedSpeed;
  }
}
