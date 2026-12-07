import * as THREE from 'three';
import { GEO, LEG_IDS, LEG_INFO } from './config.js';
import { clamp, damp } from './sim/mathutil.js';

// Kuda procedural dengan rig sendiri (tanpa file GLB).
// Setiap kaki = rantai sendi independen: pangkal (bahu/pinggul) -> siku/hock -> carpus/fetlock -> hoof.
// Posisi hoof dihitung dengan 2-bone inverse kinematics dari posisi hoof di dunia (hasil simulasi),
// jadi kaki yang menapak selalu menempel di tanah sementara badan bergerak, dan sendi atas/bawah menekuk sendiri.

const DOWN = new THREE.Vector3(0, -1, 0);
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _e = new THREE.Euler();

function makeCoatTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#8a5a34';
  g.fillRect(0, 0, 256, 256);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2600; i++) {
    const l = rnd() > 0.5;
    g.strokeStyle = l ? 'rgba(190,130,80,0.10)' : 'rgba(60,32,16,0.10)';
    g.lineWidth = 1 + rnd() * 1.5;
    const x = rnd() * 256;
    const y = rnd() * 256;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rnd() - 0.5) * 10, y + rnd() * 14);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

export class HorseModel {
  constructor() {
    this.root = new THREE.Group();
    this.legs = {};
    this.tail = { sway: 0, s1: 0, s2: 0, s3: 0, prevRoll: 0, prevX: 0 };
    this.mats = {};
    this.build();
  }

  // ---------- Build ----------
  build() {
    const coatTex = makeCoatTexture();
    const coat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: coatTex, roughness: 0.82, metalness: 0 });
    const coatLight = new THREE.MeshStandardMaterial({ color: 0xa8714a, roughness: 0.85 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x24160f, roughness: 0.9 });
    const hoofMat = new THREE.MeshStandardMaterial({ color: 0x1b1613, roughness: 0.45, metalness: 0.05 });
    const white = new THREE.MeshStandardMaterial({ color: 0xf4ece0, roughness: 0.85 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x0b0806, roughness: 0.15, metalness: 0.2 });
    const legLower = new THREE.MeshStandardMaterial({ color: 0x5d3a22, roughness: 0.85 });
    this.mats = { coat, dark, hoofMat };

    const add = (parent, geo, mat, x = 0, y = 0, z = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = false;
      parent.add(m);
      return m;
    };
    const sphere = (r, ws = 20, hs = 14) => new THREE.SphereGeometry(r, ws, hs);

    // --- badan ---
    this.body = new THREE.Group();
    this.body.rotation.order = 'ZXY';
    this.root.add(this.body);

    const barrelGeo = new THREE.CapsuleGeometry(0.34, 1.0, 8, 20);
    barrelGeo.rotateX(Math.PI / 2);
    const barrel = add(this.body, barrelGeo, coat);
    barrel.scale.set(1, 1.15, 1);
    // perut agak terang
    const belly = add(this.body, sphere(0.3), coatLight, 0, -0.2, 0);
    belly.scale.set(0.9, 0.55, 2.3);

    this.chest = new THREE.Group();
    this.chest.position.set(0, 0, 0.55);
    this.chest.rotation.order = 'YXZ';
    this.body.add(this.chest);
    const chestMesh = add(this.chest, sphere(0.38, 24, 16), coat, 0, 0.0, 0.1);
    chestMesh.scale.set(0.95, 1.12, 1.05);
    const withers = add(this.chest, sphere(0.2), coat, 0, 0.37, -0.12);
    withers.scale.set(0.8, 0.8, 1.5);

    this.hipG = new THREE.Group();
    this.hipG.position.set(0, 0, -0.58);
    this.hipG.rotation.order = 'YXZ';
    this.body.add(this.hipG);
    const rump = add(this.hipG, sphere(0.4, 24, 16), coat, 0, 0.03, -0.1);
    rump.scale.set(0.92, 1.02, 1.0);

    // --- leher & kepala ---
    this.neck = new THREE.Group();
    this.neck.position.set(0, 0.2, 0.22);
    this.neck.rotation.order = 'YXZ';
    this.chest.add(this.neck);
    const neckGeo = new THREE.CylinderGeometry(0.1, 0.2, 0.78, 16);
    neckGeo.translate(0, 0.39, 0);
    add(this.neck, neckGeo, coat);
    add(this.neck, sphere(0.2), coat, 0, 0, 0);
    add(this.neck, sphere(0.105), coat, 0, 0.77, 0);
    // surai di sepanjang tengkuk leher
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      const y = 0.05 + t * 0.74;
      const rad = 0.2 - (0.2 - 0.1) * t;
      const tuft = add(this.neck, new THREE.CapsuleGeometry(0.028, 0.1, 4, 6), dark, 0, y, -rad - 0.015);
      tuft.rotation.set(0.5 + (i % 2) * 0.12, 0, ((i % 3) - 1) * 0.08);
      tuft.userData.baseZ = tuft.rotation.z;
      (this.mane ||= []).push(tuft);
    }

    this.head = new THREE.Group(); // frame sejajar badan: +Z depan, +Y atas
    this.head.position.set(0, 0.77, 0);
    this.neck.add(this.head);
    const skullGeo = new THREE.CapsuleGeometry(0.14, 0.2, 6, 14);
    skullGeo.rotateX(Math.PI / 2);
    const skull = add(this.head, skullGeo, coat, 0, 0.0, 0.14);
    skull.scale.set(0.85, 1.0, 1.0);
    const muzzleGeo = new THREE.CapsuleGeometry(0.095, 0.16, 6, 12);
    muzzleGeo.rotateX(Math.PI / 2);
    add(this.head, muzzleGeo, coat, 0, -0.035, 0.37);
    add(this.head, sphere(0.095), coatLight, 0, -0.045, 0.47).scale.set(0.95, 0.85, 0.7);
    const jaw = add(this.head, sphere(0.1), coat, 0, -0.1, 0.2);
    jaw.scale.set(0.85, 0.9, 1.3);
    const blazeGeo = new THREE.CapsuleGeometry(0.03, 0.34, 4, 8);
    blazeGeo.rotateX(Math.PI / 2);
    const blaze = add(this.head, blazeGeo, white, 0, 0.098, 0.3);
    blaze.scale.set(1, 0.5, 1);
    blaze.rotation.x = 0.08;
    for (const s of [-1, 1]) {
      add(this.head, sphere(0.03, 12, 10), eyeMat, s * 0.108, 0.04, 0.1);
      add(this.head, sphere(0.018, 8, 8), dark, s * 0.045, -0.04, 0.52);
      const ear = add(this.head, new THREE.ConeGeometry(0.04, 0.17, 10), coat, s * 0.07, 0.15, -0.0);
      ear.rotation.set(-0.35, 0, -s * 0.22);
      (this.ears ||= []).push(ear);
    }
    const forelock = add(this.head, new THREE.CapsuleGeometry(0.03, 0.1, 4, 6), dark, 0, 0.13, 0.1);
    forelock.rotation.x = 0.9;

    // --- ekor (3 segmen) ---
    this.tailRoot = new THREE.Group();
    this.tailRoot.position.set(0, 0.22, -0.53);
    this.hipG.add(this.tailRoot);
    this.tailSegs = [];
    let parent = this.tailRoot;
    const lens = [0.46, 0.4, 0.36];
    const rads = [0.075, 0.062, 0.045, 0.012]; // radius atas tiap segmen (bawah = radius atas segmen berikutnya)
    for (let i = 0; i < 3; i++) {
      const seg = new THREE.Group();
      seg.rotation.order = 'ZXY';
      if (i > 0) seg.position.y = -lens[i - 1];
      parent.add(seg);
      const g = new THREE.CylinderGeometry(rads[i], rads[i + 1], lens[i], 10);
      g.translate(0, -lens[i] / 2, 0);
      add(seg, g, dark);
      add(seg, sphere(rads[i + 1] * 1.05, 8, 6), dark, 0, -lens[i], 0);
      this.tailSegs.push(seg);
      parent = seg;
    }
    // ekor mulai dari pangkal, turun ke belakang
    this.tailSegs[0].userData.base = 0.55;
    this.tailSegs[1].userData.base = 0.2;
    this.tailSegs[2].userData.base = 0.12;

    // --- kaki ---
    for (const id of LEG_IDS) this.buildLeg(id, { coat, coatLight, dark, hoofMat, legLower, add, sphere });
  }

  buildLeg(id, { coat, dark, hoofMat, legLower, add, sphere }) {
    const info = LEG_INFO[id];
    const group = info.fore ? this.chest : this.hipG;
    const gz = info.fore ? 0.55 : -0.58;
    const homeZ = info.fore ? GEO.foreZ : GEO.hindZ;

    const hip = new THREE.Group();
    hip.position.set(info.side * GEO.footX, -GEO.hipDrop, homeZ - gz);
    group.add(hip);

    const upper = new THREE.Group();
    hip.add(upper);
    const thick = info.fore ? [0.135, 0.085] : [0.17, 0.09];
    const upperGeo = new THREE.CylinderGeometry(thick[0], thick[1], GEO.L1, 14);
    upperGeo.translate(0, -GEO.L1 / 2, 0);
    add(upper, upperGeo, coat);
    add(hip, sphere(info.fore ? 0.19 : 0.22, 16, 12), coat); // bahu / pinggul

    const knee = new THREE.Group();
    knee.position.y = -GEO.L1;
    upper.add(knee);
    add(knee, sphere(0.09, 14, 10), legLower);
    const lowerGeo = new THREE.CylinderGeometry(0.07, 0.05, GEO.L2, 12);
    lowerGeo.translate(0, -GEO.L2 / 2, 0);
    add(knee, lowerGeo, legLower);
    // pita warna pengenal kaki (sama dengan warna tombolnya)
    const bandMat = new THREE.MeshStandardMaterial({ color: info.color, roughness: 0.5, emissive: info.color, emissiveIntensity: 0.18 });
    add(knee, new THREE.CylinderGeometry(0.063, 0.063, 0.06, 14), bandMat, 0, -GEO.L2 * 0.66, 0);

    const fet = new THREE.Group();
    fet.position.y = -GEO.L2;
    knee.add(fet);
    add(fet, sphere(0.06, 12, 10), legLower);
    const pastern = add(fet, new THREE.CapsuleGeometry(0.045, 0.07, 4, 8), legLower, 0, -0.045, 0.03);
    pastern.rotation.x = 0.5;
    const hoofGeo = new THREE.CylinderGeometry(0.062, 0.085, 0.075, 14);
    const hoof = add(fet, hoofGeo, hoofMat, 0, -GEO.hoofH + 0.0375, GEO.hoofFwd);
    hoof.rotation.x = 0.0;

    this.legs[id] = { id, hip, upper, knee, fet, group, fore: info.fore, side: info.side, baseHip: hip.position.clone(), band: bandMat };
  }

  // ---------- Per-frame ----------
  update(sim, dt) {
    const b = sim.body;
    const P = sim.pose;

    this.root.position.set(b.x, 0, b.z);
    this.root.rotation.y = b.yaw + P.yawOff;

    this.body.position.set(P.bodyX, P.bodyY, 0);
    this.body.rotation.set(P.pitch, 0, P.roll);
    this.chest.rotation.set(0, P.chestYaw, P.chestRoll);
    this.hipG.rotation.set(0, P.hipYaw, P.hipRoll);
    const br = 1 + 0.01 * P.breath;
    this.chest.scale.set(br, br, 1);

    // leher: miring ke depan ~54 derajat, ditambah gerak nod/mencari keseimbangan
    const neckTilt = 0.95 + P.neckPitch;
    this.neck.rotation.set(neckTilt, P.neckYaw, 0);
    // kepala: kerangka sejajar badan, lalu diturunkan membentuk sudut wajah
    _e.set(0.95 + P.headPitch, P.headYaw, 0, 'YXZ');
    _q1.setFromEuler(_e);
    _q2.copy(this.neck.quaternion).invert();
    this.head.quaternion.copy(_q2).multiply(_q1);

    // telinga & surai bergerak mengikuti keseimbangan
    const t = performance.now() * 0.001;
    if (this.ears) {
      this.ears[0].rotation.z = 0.22 + Math.sin(t * 0.9) * 0.03 + P.wobble * 0.3 * Math.sin(t * 6);
      this.ears[1].rotation.z = -0.22 + Math.sin(t * 1.1 + 1) * 0.03 - P.wobble * 0.3 * Math.sin(t * 5);
    }
    for (let i = 0; i < this.mane.length; i++) {
      const m = this.mane[i];
      m.rotation.z = m.userData.baseZ + Math.sin(t * 2 + i * 0.7) * 0.04 + P.roll * 0.5;
    }

    this.updateTail(sim, dt);
    this.root.updateMatrixWorld(true);
    for (const id of LEG_IDS) this.solveLeg(sim.legs[id], this.legs[id], P, sim);
  }

  updateTail(sim, dt) {
    const T = this.tail;
    const P = sim.pose;
    const t = sim.time;
    // tekanan ke samping dari gerak badan: roll berubah / badan bergeser / jalan miring
    const rollVel = (P.roll - T.prevRoll) / Math.max(dt, 1e-3);
    T.prevRoll = P.roll;
    const target = clamp(-rollVel * 0.12 + Math.sin(t * 1.3) * 0.1 + sim.body.yawVel * 0.4 + Math.sin(t * 6.3) * 0.25 * P.wobble, -0.8, 0.8);
    T.sway = damp(T.sway, target, 9, dt);
    T.s1 = damp(T.s1, T.sway, 10, dt);
    T.s2 = damp(T.s2, T.s1, 8, dt);
    T.s3 = damp(T.s3, T.s2, 6, dt);
    const lift = P.fold * 0.2;
    const s = [T.s1, T.s2, T.s3];
    for (let i = 0; i < 3; i++) {
      const seg = this.tailSegs[i];
      seg.rotation.set(seg.userData.base - lift + sim.body.speed * 0.15 * (i === 0 ? 1 : 0.3), 0, s[i] * (0.5 + i * 0.35));
    }
  }

  // 2-bone IK dalam frame group (chest/hip). target = fetlock di dunia.
  solveLeg(leg, rig, P, sim) {
    const group = rig.group;
    const { hip, upper, knee, fet } = rig;

    // bahu/pinggul ikut maju-mundur mengikuti hoof (gerak scapula) supaya sendi tidak teregang
    const slide = clamp(0.45 * leg.rel.z, -0.24, 0.24);
    hip.position.z = rig.baseHip.z + slide;

    // posisi fetlock di dunia dari posisi telapak hoof
    const sy = Math.sin(leg.yaw);
    const cy = Math.cos(leg.yaw);
    _v1.set(leg.pos.x - sy * GEO.hoofFwd, leg.pos.y + GEO.hoofH, leg.pos.z - cy * GEO.hoofFwd);
    _m.copy(group.matrixWorld).invert();
    const target = _v1.applyMatrix4(_m); // frame group

    const hipP = _v2.copy(hip.position);

    if (P.fold > 0) {
      // jatuh: kaki terlipat ke bawah badan
      const fx = rig.side * 0.1;
      const fy = hipP.y - 0.5;
      const fz = hipP.z + (rig.fore ? 0.32 : 0.12);
      target.x += (fx - target.x) * P.fold;
      target.y += (fy - target.y) * P.fold;
      target.z += (fz - target.z) * P.fold;
    }

    const L1 = GEO.L1;
    const L2 = GEO.L2;
    const d = _v3.copy(target).sub(hipP);
    let dist = d.length();
    const maxD = L1 + L2 - 0.005;
    const minD = Math.abs(L1 - L2) + 0.02;
    dist = clamp(dist, minD, maxD);
    d.normalize();
    const a = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist);
    const h = Math.sqrt(Math.max(L1 * L1 - a * a, 0));
    // arah tekukan: siku depan menekuk ke depan, hock belakang menekuk ke belakang
    const pole = new THREE.Vector3(rig.side * 0.12, 0, rig.fore ? 1 : -1);
    pole.addScaledVector(d, -pole.dot(d)).normalize();
    const kneeP = new THREE.Vector3().copy(hipP).addScaledVector(d, a).addScaledVector(pole, h);
    const fetP = new THREE.Vector3().copy(hipP).addScaledVector(d, dist);

    // segmen atas
    _v3.copy(kneeP).sub(hipP).normalize();
    const qU = _q1.setFromUnitVectors(DOWN, _v3);
    upper.quaternion.copy(qU);
    // segmen bawah (relatif segmen atas)
    _v3.copy(fetP).sub(kneeP).normalize();
    const q2 = _q2.setFromUnitVectors(DOWN, _v3);
    knee.quaternion.copy(_q3.copy(qU).invert().multiply(q2));

    // hoof: telapak tetap sejajar tanah saat menapak, ujung turun saat terangkat
    const swing = leg.isGrounded ? 0 : Math.sin(Math.PI * leg.u);
    const pitch = 0.75 * swing + P.fold * 0.5 + (sim.stumble.active && sim.stumble.leg === leg.id ? 0.4 * P.stumbleEnv : 0);
    _e.set(pitch, leg.yaw, 0, 'YXZ');
    const qHw = new THREE.Quaternion().setFromEuler(_e);
    const qG = group.getWorldQuaternion(new THREE.Quaternion());
    const qHg = qG.invert().multiply(qHw);
    fet.quaternion.copy(q2.invert().multiply(qHg));
  }
}
