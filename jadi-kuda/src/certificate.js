// Menulis nama ke template sertifikat (public/sertifikat.png) dan mengembalikan PNG.
const NAME_BOX = { cx: 527, y: 798, maxW: 680 }; // area kotak "Dengan ini menyatakan bahwa:" di template 1054x1492

export const cleanName = (v) => v.replace(/[^\p{L}]/gu, '').slice(0, 14);
export const prettyName = (v) => (v ? v[0].toUpperCase() + v.slice(1).toLowerCase() : v);

export async function makeCertificate(raw) {
  const name = prettyName(raw);
  const img = new Image();
  img.src = './sertifikat.png';
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const k = c.width / 1054;
  let size = 66 * k;
  const font = (s) => `800 ${s}px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif`;
  g.font = font(size);
  while (g.measureText(name).width > NAME_BOX.maxW * k && size > 24) {
    size -= 2;
    g.font = font(size);
  }
  g.fillStyle = '#2b1a0e';
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillText(name, NAME_BOX.cx * k, NAME_BOX.y * k);
  return new Promise((res) => c.toBlob(res, 'image/png'));
}

export async function saveCertificate(name) {
  const blob = await makeCertificate(name);
  const file = new File([blob], `Sertifikat-Kuda-${prettyName(name)}.png`, { type: 'image/png' });
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Sertifikat Layak Menjadi Kuda' });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
