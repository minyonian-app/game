// Semua parameter gameplay ada di sini. Bisa di-override lewat URL, mis. ?tol=0.3&swing=0.4
// supaya gampang tuning tanpa ubah kode (angka awal sesuai spec).
const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams('');
const num = (key, def) => {
  const v = parseFloat(params.get(key));
  return Number.isFinite(v) ? v : def;
};

const cycleTime = num('cycle', 2.4); // satu siklus walk (4 langkah)

export const CFG = {
  cycleTime,
  stepInterval: num('interval', cycleTime / 4), // jarak ideal antar tap (0.6 s)
  swingDuration: num('swing', 0.35), // lift -> swing -> landing satu kaki
  tolerance: num('tol', 0.2), // toleransi timing (GOOD)
  perfectWindow: num('perfect', 0.07), // PERFECT STEP
  restartGap: num('gap', 1.6), // jeda lebih lama dari ini = ritme dimulai ulang

  // Geometri langkah (meter)
  reach: 0.45, // kaki mendarat segini di depan posisi "home" -> bergeser mundur selama stance
  // Keseimbangan
  recoverRate: num('recover', 0), // pemulihan stabilitas per detik saat diam (0 = tidak pulih sendiri)
  driftBelow: num('driftbelow', 65), // di bawah ini miringnya makin parah kalau tidak dikoreksi
  driftRate: num('drift', 0.07), // laju memburuk per detik, proporsional dengan seberapa jauh di bawah batas
  penaltyScale: num('penalty', 1), // pengali semua penalti event (1 = normal)

  debug: params.has('debug'),
};

export const SEQUENCE = ['LH', 'LF', 'RH', 'RF']; // four-beat walk

export const LEG_INFO = {
  LF: { fore: true, side: +1, name: 'Depan Kiri', color: '#ff6b57' },
  RF: { fore: true, side: -1, name: 'Depan Kanan', color: '#2ec4b6' },
  LH: { fore: false, side: +1, name: 'Belakang Kiri', color: '#ffb703' },
  RH: { fore: false, side: -1, name: 'Belakang Kanan', color: '#8b7bff' },
};

// Lintasan: medan menentukan gaya jalan. grass/mud = walk four-beat (mud lebih lambat), track = trot (pasangan diagonal).
export const COURSE = {
  milestones: [5, 10],
  finish: 20,
  zones: [
    { from: 0, to: 10, gait: 'walk', interval: CFG.stepInterval, terrain: 'grass' },
    { from: 10, to: 13.5, gait: 'trot', interval: 0.42, terrain: 'track' },
    { from: 13.5, to: 16.5, gait: 'walk', interval: 0.85, terrain: 'mud' },
    { from: 16.5, to: 21, gait: 'trot', interval: 0.42, terrain: 'track' },
  ],
  pairWindow: 0.24, // pasangan diagonal harus ditap dalam jeda segini
  pairPerfect: 0.11,
};
export const zoneAt = (z) => COURSE.zones.find((q) => z >= q.from && z < q.to) || COURSE.zones[COURSE.zones.length - 1];

export const DIAGONAL = { LF: 'RH', RH: 'LF', RF: 'LH', LH: 'RF' };

export const LEG_IDS = ['LF', 'RF', 'LH', 'RH'];

// Geometri badan (dipakai sim + model). Kuda menghadap +Z, kiri = +X.
export const GEO = {
  footX: 0.2, // jarak lateral kaki dari tengah badan
  foreZ: 0.58,
  hindZ: -0.64,
  bodyY: 1.26, // tinggi pusat badan saat berdiri
  hipDrop: 0.1, // sendi pangkal kaki berada segini di bawah pusat badan
  hoofH: 0.13, // fetlock -> permukaan tanah
  hoofFwd: 0.05, // pusat telapak hoof di depan sumbu fetlock
  L1: 0.6, // segmen atas (siku/lutut -> carpus/hock)
  L2: 0.54, // segmen bawah (cannon)
};
