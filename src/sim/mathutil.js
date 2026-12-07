export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const damp = (cur, target, rate, dt) => lerp(cur, target, 1 - Math.exp(-rate * dt));

// Convex hull (monotone chain) untuk support polygon.
export function convexHull(points) {
  const pts = points.slice().sort((p, q) => p.x - q.x || p.z - q.z);
  if (pts.length <= 2) return pts;
  const cross = (o, a, b) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper); // counter-clockwise
}

export function distToSegment(p, a, b) {
  const abx = b.x - a.x;
  const abz = b.z - a.z;
  const len2 = abx * abx + abz * abz;
  let t = len2 > 1e-9 ? ((p.x - a.x) * abx + (p.z - a.z) * abz) / len2 : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(p.x - (a.x + abx * t), p.z - (a.z + abz * t));
}

// Margin pusat massa terhadap support polygon.
// > 0  : di dalam polygon (jarak ke sisi terdekat)
// <= 0 : di luar / polygon degenerate (jarak ke polygon, negatif)
export function supportMargin(p, feet) {
  const n = feet.length;
  if (n === 0) return -1;
  if (n === 1) return -Math.hypot(p.x - feet[0].x, p.z - feet[0].z);
  const hull = convexHull(feet);
  if (hull.length === 2) return -distToSegment(p, hull[0], hull[1]);
  let margin = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const len = Math.hypot(ex, ez) || 1;
    // CCW hull -> bagian dalam ada di sisi kiri edge
    const d = (ex * (p.z - a.z) - ez * (p.x - a.x)) / len;
    margin = Math.min(margin, d);
  }
  return margin;
}
