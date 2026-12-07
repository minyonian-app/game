# Jadi Kuda (Four Legs Challenge)

Game browser 3D: kamu adalah kuda dan mengatur keempat kakimu satu-satu. Tap tombol kaki = satu langkah penuh. Salah urutan atau meleset dari ritme, kamu oleng, tersandung, lalu jatuh. Tidak ada petunjuk di layar, pemain eksplor sendiri.

Portrait 9:16, mobile first (iPhone/Android), tetap jalan di desktop.

## Cara main

- Tombol besar di bawah: **LF** depan kiri, **RF** depan kanan, **LH** belakang kiri, **RH** belakang kanan.
- Pola jalan kuda (four-beat walk): **LH → LF → RH → RF**, sekitar tiap **0,6 detik**.
- Kaki pertama bebas (kaki itu nentuin fase siklus), setelahnya harus ngikutin urutan.
- Indikator urutan dan bar **RITME** cuma petunjuk, nggak pernah nekan tombol buat lo.
- Keyboard: `Q W` / `A S` = LF RF / LH RH. `P` jeda, `R` ulang, `M` mute.
- Kamera: geser buat orbit (terbatas), pinch atau scroll buat zoom.

## Jalanin

```bash
npm install
npm run dev      # dev server
npm run build    # build ke dist/ (base ./, siap GitHub Pages)
npm test         # tes simulasi pakai bot, tanpa browser
```

## Struktur

```
src/sim/        simulasi murni (tanpa Three.js, bisa dites di node)
  leg.js        state machine per kaki: GROUNDED, LIFTING, SWINGING, LANDING
  gait.js       penilai urutan + timing four-beat (PERFECT / GOOD / BAD)
  balance.js    stabilitas 0-100: support polygon, pusat massa, kaki tertinggal
  horseSim.js   badan, langkah, stumble, jatuh, skor, pose
src/horseModel.js   kuda procedural + rig kaki 2-bone IK + hoof
src/world.js        lapangan, langit, pohon, bayangan, kamera follow
src/audio.js        efek suara Web Audio (hoof ikut event landing per kaki)
src/ui.js           HUD, 4 tombol (pointer events), anti-zoom iOS
src/config.js       semua parameter gameplay
```

## Tuning

Semua parameter ada di `src/config.js` dan bisa di-override lewat URL:

| Parameter | Default | URL |
|---|---|---|
| Siklus walk | 2,4 s | `?cycle=2.4` |
| Interval langkah | 0,6 s | `?interval=0.6` |
| Durasi swing | 0,35 s | `?swing=0.35` |
| Toleransi timing | 0,20 s | `?tol=0.2` |
| Jendela PERFECT | 0,07 s | `?perfect=0.07` |
| Pemulihan stabilitas saat diam | 0 /detik (tidak pulih sendiri) | `?recover=0` |
| Miring makin parah di bawah | 65 (laju 0,07) | `?driftbelow=65&drift=0.07` |
| Pengali penalti | 1 | `?penalty=1` |

Contoh bikin lebih santai: `?tol=0.3&penalty=0.7`. Tambah `?debug` buat expose `window.__game`.

## Soal model kuda (GLB)

Kuda dibangun procedural dengan rig sendiri, bukan file GLB. Tiap kaki rantai sendi independen (bahu/pinggul → siku/hock → carpus → fetlock → hoof) dan posisi hoof dihitung dengan inverse kinematics dari simulasi, jadi kontrol independen benar-benar jalan. `public/models/` disiapkan kalau nanti mau ganti ke model GLB berskeleton: yang perlu dipetakan cuma `solveLeg()` di `src/horseModel.js`.

## Catatan teknis

- Simulasi fixed timestep 120 Hz, rendering requestAnimationFrame.
- Tap diproses lewat `pointerdown` (tanpa delay 300 ms), `touch-action` dan handler gesture mencegah zoom iOS.


## Lintasan 20 m

- 0-10 m: rumput, jalan four-beat walk.
- 5 m dan 10 m: gerbang + confetti + info jarak.
- 10-13.5 m jalur pasir (trot: sepasang kaki diagonal LF+RH, lalu RF+LH, ditap hampir bersamaan), 13.5-16.5 m lumpur (walk pelan, interval ~0.85 s), 16.5-20 m jalur pasir lagi. Medan jadi satu-satunya petunjuk gaya jalan.
- 20 m: garis finish, layar "SELAMAT - Kamu siap jadi Kuda!". Jatuh di 10-20 m: "Kamu hampir siap jadi Kuda!".
- Tuning ada di `COURSE` di `src/config.js` (zona, interval, jendela pasangan).
