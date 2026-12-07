import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, damp } from './sim/mathutil.js';
import { COURSE } from './config.js';

const CHUNK_LEN = 30;
const CHUNKS = 8;
const FOG_COLOR = 0xd3eaf5;

function rngFrom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeGrassTexture() {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#5aa13f';
  g.fillRect(0, 0, S, S);
  const rnd = rngFrom(11);
  const wrapDraw = (x, y, r, fill) => {
    g.fillStyle = fill;
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        g.beginPath();
        g.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        g.fill();
      }
    }
  };
  for (let i = 0; i < 70; i++) {
    const l = 30 + rnd() * 14;
    wrapDraw(rnd() * S, rnd() * S, 24 + rnd() * 50, `hsla(${88 + rnd() * 18}, 46%, ${l}%, 0.20)`);
  }
  for (let i = 0; i < 4500; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    g.strokeStyle = `hsla(${85 + rnd() * 25}, 50%, ${24 + rnd() * 26}%, 0.35)`;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rnd() - 0.5) * 3, y - 3 - rnd() * 6);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeLaneTexture(kind) {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  const rnd = rngFrom(kind === 'mud' ? 91 : 53);
  if (kind === 'track') {
    g.fillStyle = '#dcc08a';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 1400; i++) {
      g.fillStyle = `hsla(${34 + rnd() * 8}, ${35 + rnd() * 20}%, ${48 + rnd() * 30}%, 0.35)`;
      g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 2.5, 1 + rnd() * 2.5);
    }
    // panah ke depan (arah +Z = atas tekstur setelah rotasi plane)
    g.fillStyle = 'rgba(255,248,225,0.55)';
    for (const cx of [S * 0.32, S * 0.68]) {
      g.beginPath();
      g.moveTo(cx, S * 0.18);
      g.lineTo(cx + 26, S * 0.46);
      g.lineTo(cx + 12, S * 0.46);
      g.lineTo(cx, S * 0.34);
      g.lineTo(cx - 12, S * 0.46);
      g.lineTo(cx - 26, S * 0.46);
      g.closePath();
      g.fill();
    }
    g.fillStyle = 'rgba(255,248,225,0.4)';
    g.fillRect(S * 0.05, 0, 5, S);
    g.fillRect(S * 0.95 - 5, 0, 5, S);
  } else {
    g.fillStyle = '#5d4326';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `hsla(${24 + rnd() * 8}, ${35 + rnd() * 15}%, ${16 + rnd() * 14}%, 0.5)`;
      g.beginPath();
      g.arc(rnd() * S, rnd() * S, 1 + rnd() * 4, 0, 6.3);
      g.fill();
    }
    for (let i = 0; i < 9; i++) {
      const x = rnd() * S;
      const y = rnd() * S;
      const rx = 14 + rnd() * 30;
      const ry = 8 + rnd() * 14;
      const grad = g.createRadialGradient(x, y, 2, x, y, rx);
      grad.addColorStop(0, 'rgba(120,98,70,0.9)');
      grad.addColorStop(1, 'rgba(70,50,28,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(x, y, rx, ry, 0, 0, 6.3);
      g.fill();
    }
    // jejak tapal kuda
    g.fillStyle = 'rgba(30,18,8,0.45)';
    for (let i = 0; i < 8; i++) {
      g.beginPath();
      g.ellipse(rnd() * S, rnd() * S, 7, 5, rnd() * 3, 0, 6.3);
      g.fill();
    }
  }
  // tepi kiri/kanan memudar ke rumput
  g.globalCompositeOperation = 'destination-in';
  const grad = g.createLinearGradient(0, 0, S, 0);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.1, 'rgba(0,0,0,1)');
  grad.addColorStop(0.9, 'rgba(0,0,0,1)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeBannerTexture(text, finish) {
  const w = finish ? 1024 : 512;
  const h = finish ? 190 : 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = finish ? '#1f1f2b' : '#ffb703';
  g.fillRect(0, 0, w, h);
  if (finish) {
    const n = 8;
    const cell = 24;
    for (let i = 0; i < w / cell; i++) {
      for (let j = 0; j < n; j++) {
        if ((i + j) % 2) continue;
        g.fillStyle = '#fff';
        if (j === 0) g.fillRect(i * cell, 0, cell, 14);
        if (j === 1) g.fillRect(i * cell, h - 14, cell, 14);
      }
    }
  }
  g.fillStyle = finish ? '#ffe066' : '#3a2a00';
  g.font = `800 ${finish ? 110 : 76}px "Plus Jakarta Sans", system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeCheckerTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  for (let i = 0; i < 16; i++) {
    for (let j = 0; j < 4; j++) {
      g.fillStyle = (i + j) % 2 ? '#fff' : '#222';
      g.fillRect(i * 16, j * 16, 16, 16);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class World {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(FOG_COLOR, 38, 190);

    this.camera = new THREE.PerspectiveCamera(42, 9 / 11, 0.1, 700);
    this.cam = {
      az: -0.75,
      el: 0.17,
      dist: 8.6,
      pos: new THREE.Vector3(),
      yaw: 0,
      look: new THREE.Vector3(),
      shake: 0,
    };
    this.camLimits = { el: [0.07, 0.55], dist: [4.6, 11] };

    this.buildSky();
    this.buildLights();
    this.buildGround();
    this.buildFar();
    this.buildChunks();
    this.buildCourse();
    this.buildPuffs();
  }

  // ---------- Build ----------
  buildSky() {
    const geo = new THREE.SphereGeometry(500, 24, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: new THREE.Color(0x3f93de) }, mid: { value: new THREE.Color(0x8cc6ee) }, bottom: { value: new THREE.Color(FOG_COLOR) } },
      vertexShader: `
        varying float vY;
        void main() {
          vY = normalize(position).y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 top;
        uniform vec3 mid;
        uniform vec3 bottom;
        varying float vY;
        void main() {
          float t = clamp(vY, 0.0, 1.0);
          vec3 c = mix(bottom, mid, smoothstep(0.0, 0.18, t));
          c = mix(c, top, smoothstep(0.15, 0.8, t));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);

    // awan
    this.clouds = new THREE.Group();
    const cmat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, transparent: true, opacity: 0.92 });
    const rnd = rngFrom(5);
    for (let i = 0; i < 9; i++) {
      const c = new THREE.Group();
      const n = 3 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(6 + rnd() * 6, 10, 8), cmat);
        s.position.set(k * 9 - n * 4, rnd() * 3, rnd() * 5);
        s.scale.y = 0.5;
        c.add(s);
      }
      const ang = rnd() * Math.PI * 2;
      const r = 160 + rnd() * 120;
      c.position.set(Math.cos(ang) * r, 70 + rnd() * 40, Math.sin(ang) * r);
      this.clouds.add(c);
    }
    this.scene.add(this.clouds);
  }

  buildLights() {
    this.scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x6c8f4c, 1.05));
    const sun = new THREE.DirectionalLight(0xfff0d2, 2.6);
    sun.castShadow = true;
    const m = matchMedia('(pointer: coarse)').matches ? 1024 : 2048;
    sun.shadow.mapSize.set(m, m);
    const sc = sun.shadow.camera;
    sc.left = -4.5;
    sc.right = 4.5;
    sc.top = 4.5;
    sc.bottom = -4.5;
    sc.near = 1;
    sc.far = 40;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    this.sun = sun;
    this.sunOffset = new THREE.Vector3(-5, 12, -4);
    this.scene.add(sun, sun.target);
  }

  buildGround() {
    const tex = makeGrassTexture();
    tex.repeat.set(30, 30);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 });
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), mat);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
  }

  buildFar() {
    this.far = new THREE.Group();
    const rnd = rngFrom(21);
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2 + rnd() * 0.3;
      const r = 270 + rnd() * 40;
      const size = 50 + rnd() * 60;
      const hill = new THREE.Mesh(
        new THREE.SphereGeometry(size, 14, 8),
        new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(0.38 + rnd() * 0.04, 0.3, 0.62 + rnd() * 0.06), fog: false }),
      );
      hill.scale.y = 0.38 + rnd() * 0.25;
      hill.position.set(Math.cos(ang) * r, -size * hill.scale.y * 0.35, Math.sin(ang) * r);
      this.far.add(hill);
    }
    this.scene.add(this.far);
  }

  buildChunks() {
    this.chunks = [];
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.32, 2.4, 6);
    trunkGeo.translate(0, 1.2, 0);
    const foliageGeo = new THREE.IcosahedronGeometry(1.5, 0);
    const pineGeo = new THREE.ConeGeometry(1.5, 3.4, 7);
    pineGeo.translate(0, 1.7, 0);
    const blades = [];
    for (let i = 0; i < 6; i++) {
      const bl = new THREE.ConeGeometry(0.022, 0.2 + (i % 3) * 0.06, 3);
      bl.translate(0, 0.1 + (i % 3) * 0.03, 0);
      bl.rotateZ((i % 2 ? 1 : -1) * (0.12 + (i % 3) * 0.1));
      bl.rotateY(i * 1.05);
      bl.translate(Math.cos(i * 1.7) * 0.03, 0, Math.sin(i * 1.7) * 0.03);
      blades.push(bl);
    }
    const tuftGeo = mergeGeometries(blades);
    const flowerGeo = new THREE.SphereGeometry(0.06, 6, 5);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 1 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
    const tuftMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, side: THREE.DoubleSide });
    const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 });

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    const palette = [0x3d8a3a, 0x4a9a42, 0x2f7a3a, 0x58a845];
    const flowerCols = [0xffffff, 0xffe27a, 0xff9ec2, 0xc9b6ff];

    for (let ci = 0; ci < CHUNKS; ci++) {
      const rnd = rngFrom(1000 + ci * 77);
      const g = new THREE.Group();

      const nTrees = 9;
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, nTrees);
      const leaves = new THREE.InstancedMesh(foliageGeo, leafMat, nTrees);
      const pines = new THREE.InstancedMesh(pineGeo, leafMat, nTrees);
      trunks.castShadow = false;
      for (let i = 0; i < nTrees; i++) {
        const side = rnd() > 0.5 ? 1 : -1;
        const x = side * (9 + rnd() * 34);
        const z = rnd() * CHUNK_LEN;
        const s = 0.9 + rnd() * 1.1;
        dummy.rotation.set(0, rnd() * 6, 0);
        dummy.position.set(x, 0, z);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);
        const pine = rnd() > 0.55;
        dummy.position.set(x, pine ? 1.4 * s : 3.0 * s, z);
        dummy.scale.set(s * (0.9 + rnd() * 0.3), s * (pine ? 1 : 0.85 + rnd() * 0.3), s * (0.9 + rnd() * 0.3));
        dummy.updateMatrix();
        (pine ? pines : leaves).setMatrixAt(i, dummy.matrix);
        // yang tidak terpakai dikecilkan
        const other = pine ? leaves : pines;
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        other.setMatrixAt(i, dummy.matrix);
        col.setHex(palette[Math.floor(rnd() * palette.length)]);
        leaves.setColorAt(i, col);
        pines.setColorAt(i, col);
      }
      g.add(trunks, leaves, pines);

      const nT = 420;
      const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, nT);
      for (let i = 0; i < nT; i++) {
        let tx = (rnd() - 0.5) * 36;
        if (Math.abs(tx) < 3.4) tx += Math.sign(tx || 1) * 3.4;
        dummy.position.set(tx, 0, rnd() * CHUNK_LEN);
        dummy.rotation.set((rnd() - 0.5) * 0.4, rnd() * 6, (rnd() - 0.5) * 0.4);
        const s = 0.7 + rnd() * 1.1;
        dummy.scale.set(s, s * (0.8 + rnd() * 0.8), s);
        dummy.updateMatrix();
        tufts.setMatrixAt(i, dummy.matrix);
        col.setHSL(0.24 + rnd() * 0.07, 0.5, 0.26 + rnd() * 0.14);
        tufts.setColorAt(i, col);
      }
      g.add(tufts);

      const nF = 120;
      const flowers = new THREE.InstancedMesh(flowerGeo, flowerMat, nF);
      for (let i = 0; i < nF; i++) {
        let fx = (rnd() - 0.5) * 30;
        if (Math.abs(fx) < 3.4) fx += Math.sign(fx || 1) * 3.4;
        dummy.position.set(fx, 0.06, rnd() * CHUNK_LEN);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(0.8 + rnd() * 0.6);
        dummy.updateMatrix();
        flowers.setMatrixAt(i, dummy.matrix);
        col.setHex(flowerCols[Math.floor(rnd() * flowerCols.length)]);
        flowers.setColorAt(i, col);
      }
      g.add(flowers);

      g.position.z = ci * CHUNK_LEN - 60;
      this.scene.add(g);
      this.chunks.push(g);
    }
  }

  // ---------- Lintasan: medan, gerbang jarak, finish ----------
  buildCourse() {
    this.course = new THREE.Group();
    const W = 8; // lebar jalur (m)
    const mats = {
      track: makeLaneTexture('track'),
      mud: makeLaneTexture('mud'),
    };
    for (const z of COURSE.zones) {
      if (z.terrain === 'grass') continue;
      const len = Math.min(z.to, COURSE.finish + 1.5) - z.from;
      const tex = mats[z.terrain].clone();
      tex.needsUpdate = true;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1, len / 2);
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(W, len),
        new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: z.terrain === 'mud' ? 0.55 : 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      );
      m.rotation.x = -Math.PI / 2;
      m.position.set(0, 0.012, z.from + len / 2);
      m.receiveShadow = true;
      this.course.add(m);
    }
    const postMat = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.8 });
    const gate = (zPos, label, { finish = false } = {}) => {
      const g = new THREE.Group();
      // posisi tiang di luar jalur & di luar jangkauan kamera supaya tidak menghalangi kuda
      const half = finish ? 7.2 : 6.6;
      const h = finish ? 5.4 : 2.7;
      const bw = finish ? half * 2 + 0.3 : 2.6;
      const bh = finish ? 1.3 : 1.0;
      const sides = finish ? [0] : [-1, 1];
      for (const sx of finish ? [-1, 1] : sides) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, h, 0.24), postMat);
        post.position.set(sx * half, h / 2, 0.14);
        post.castShadow = true;
        g.add(post);
      }
      const mat = new THREE.MeshStandardMaterial({ map: makeBannerTexture(label, finish), roughness: 0.9, side: THREE.DoubleSide });
      for (const sx of sides) {
        const banner = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), mat);
        banner.rotation.y = Math.PI; // menghadap pemain (datang dari z negatif)
        banner.position.set(sx * half, finish ? h - bh / 2 - 0.05 : h - bh / 2 - 0.2, 0);
        banner.castShadow = true;
        g.add(banner);
      }
      // garis di tanah
      const lw = finish ? 8 : 8;
      const line = new THREE.Mesh(
        new THREE.PlaneGeometry(lw, finish ? 0.5 : 0.22),
        new THREE.MeshStandardMaterial({ map: finish ? makeCheckerTexture() : null, color: finish ? 0xffffff : 0xfff3c4, roughness: 1, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
      );
      line.rotation.x = -Math.PI / 2;
      line.position.y = 0.02;
      g.add(line);
      g.position.z = zPos;
      this.course.add(g);
    };
    for (const m of COURSE.milestones) gate(m, `${m} METER`);
    gate(COURSE.finish, 'FINISH', { finish: true });
    this.scene.add(this.course);
  }

  buildPuffs() {
    this.puffs = [];
    const geo = new THREE.SphereGeometry(1, 8, 6);
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xcfd6a6, transparent: true, opacity: 0, depthWrite: false });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      this.scene.add(m);
      this.puffs.push({ mesh: m, life: 0, max: 0.55, x: 0, z: 0, power: 1 });
    }
    this._puffI = 0;
  }

  // ---------- Efek & kontrol kamera ----------
  puff(x, z, power = 1) {
    for (let k = 0; k < 2; k++) {
      const p = this.puffs[this._puffI++ % this.puffs.length];
      p.life = p.max;
      p.x = x + (Math.random() - 0.5) * 0.12;
      p.z = z + (Math.random() - 0.5) * 0.12;
      p.power = power * (k ? 0.7 : 1);
      p.mesh.visible = true;
    }
  }

  shake(a) {
    this.cam.shake = Math.max(this.cam.shake, a);
  }

  orbit(dAz, dEl) {
    const c = this.cam;
    c.az += dAz; // putar bebas 360°
    c.el = clamp(c.el + dEl, ...this.camLimits.el);
  }

  zoom(factor) {
    this.cam.dist = clamp(this.cam.dist * factor, ...this.camLimits.dist);
  }

  resize(w, h, shiftUp = 0) {
    this.camera.aspect = w / h;
    if (Math.abs(shiftUp) > 0.5) this.camera.setViewOffset(w, h, 0, shiftUp, w, h);
    else this.camera.clearViewOffset();
    // layar lebih sempit -> FOV vertikal lebih besar supaya kuda tetap utuh terlihat
    this.camera.fov = this.camera.aspect < 0.8 ? 46 : 42;
    this.camera.updateProjectionMatrix();
  }

  snapCamera(horse) {
    this.cam.pos.set(horse.x, 0, horse.z);
    this.cam.yaw = horse.yaw;
    this.updateCamera(0.0001, horse, true);
  }

  // ---------- Per-frame ----------
  update(dt, horse, t) {
    this.updateCamera(dt, horse, false);
    const hx = horse.x;
    const hz = horse.z;

    this.ground.position.set(Math.round(hx / 10) * 10, 0, Math.round(hz / 10) * 10);
    this.sky.position.copy(this.camera.position);
    this.far.position.set(hx, 0, hz);
    this.clouds.position.set(hx, 0, hz);
    this.clouds.rotation.y = t * 0.004;

    // daur ulang chunk yang sudah di belakang ke depan
    for (const c of this.chunks) {
      if (c.position.z + CHUNK_LEN < hz - 45) c.position.z += CHUNK_LEN * CHUNKS;
    }
    this.chunkX(hx);

    // matahari & bayangan mengikuti kuda
    this.sun.position.set(hx + this.sunOffset.x, this.sunOffset.y, hz + this.sunOffset.z);
    this.sun.target.position.set(hx, 0, hz);

    for (const p of this.puffs) {
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      p.life -= dt;
      const k = 1 - p.life / p.max;
      p.mesh.position.set(p.x, 0.04 + k * 0.14, p.z);
      p.mesh.scale.setScalar((0.05 + k * 0.2) * p.power);
      p.mesh.material.opacity = (1 - k) * 0.45 * Math.min(1, p.power);
    }
  }

  chunkX(hx) {
    // supaya pohon tetap ada kalau kuda melenceng jauh ke samping, geser chunk per 40 m
    const off = Math.round(hx / 40) * 40;
    for (const c of this.chunks) c.position.x = off;
  }

  updateCamera(dt, horse, snap) {
    const c = this.cam;
    const k = snap ? 1 : 1 - Math.exp(-3.2 * dt);
    c.pos.x += (horse.x - c.pos.x) * k;
    c.pos.z += (horse.z - c.pos.z) * k;
    // yaw kamera mengikuti arah kuda pelan-pelan, tidak berputar mendadak
    let dy = horse.yaw - c.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    c.yaw += dy * (snap ? 1 : 1 - Math.exp(-1.2 * dt));

    // posisi bola: az 0 = tepat di belakang kuda, positif ke sisi kiri (+X), negatif ke sisi kanan
    const ce = Math.cos(c.el);
    const lx = Math.sin(c.az) * ce * c.dist;
    const ly = Math.sin(c.el) * c.dist;
    const lz = -Math.cos(c.az) * ce * c.dist;
    const cy = Math.cos(c.yaw);
    const sy = Math.sin(c.yaw);
    const px = c.pos.x + lx * cy + lz * sy;
    const pz = c.pos.z - lx * sy + lz * cy;
    let py = Math.max(0.45, ly + 0.9);

    c.shake = damp(c.shake, 0, 6, dt);
    const sh = c.shake * 0.06;
    this.camera.position.set(px + (Math.random() - 0.5) * sh, py + (Math.random() - 0.5) * sh, pz + (Math.random() - 0.5) * sh);
    // titik pandang di sekitar tengah badan, sedikit di depan
    const fx = c.pos.x + Math.sin(c.yaw) * 0.25;
    const fz = c.pos.z + Math.cos(c.yaw) * 0.25;
    this.camera.lookAt(fx, 1.22, fz);
  }
}
