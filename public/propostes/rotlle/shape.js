// Shared geometry of the handscroll (used by the page and by the painter workers).
// Scroll space: the painting is 1 unit tall; x runs from 0 (start of the silk) to LEN.
// y is measured UP from the bottom edge of the painting (0) to its top edge (1).
// Ground coordinates: z11 DEM grid pixels (gx, gy), 1280×1024, ~56.4 m per pixel.

export const GW = 1280, GH = 1024, X0 = 1032, Y0 = 755, ZG = 11;
export const KM = 0.0564;               // km per grid pixel
export const ALPHA = 24 * Math.PI / 180; // valley axis, north of east
export const AX = Math.cos(ALPHA), AY = -Math.sin(ALPHA); // axis (grid, y down)
export const NX = -Math.sin(ALPHA), NY = -Math.cos(ALPHA); // depth, looking NNW
export const OX = 640, OY = 512;

// layout along the scroll
export const XL0 = 0.32;  // landscape begins (after the colophon)
export const LW = 8.2;    // landscape length (scroll units)
export const LEN = XL0 + LW + 0.34; // whole silk
export const D_NEAR = -12, D_FAR = 42;

export const lon2gx = (lon) => ((lon + 180) / 360 * (1 << ZG) - X0) * 256;
export const lat2gy = (lat) => { const r = lat * Math.PI / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * (1 << ZG) - Y0) * 256; };

// ground (u along axis, v depth) in km <-> grid
export const gridToUV = (gx, gy) => [((gx - OX) * AX + (gy - OY) * AY) * KM, ((gx - OX) * NX + (gy - OY) * NY) * KM];
export const uvToGrid = (u, v) => [OX + (u * AX + v * NX) / KM, OY + (u * AY + v * NY) / KM];

// Vertical layout: ground at depth d (km from the valley axis) and height h (m)
// lands at y = Yd(d) + (h - 1100)/1000 * Kd(d). Near ground is flattened, far mountains tower.
const YD = [[-12, -0.20], [-8, -0.075], [-4, 0.06], [0, 0.2], [3, 0.28], [7, 0.35], [12, 0.41], [20, 0.465], [30, 0.5], [42, 0.53]];
const KD = [[-12, 0.10], [-8, 0.115], [-4, 0.13], [0, 0.165], [4, 0.2], [9, 0.24], [16, 0.27], [42, 0.28]];
function mkInterp(pts) {
  // monotone cubic (Fritsch–Carlson)
  const n = pts.length, xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const dl = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) dl.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = dl[0]; m[n - 1] = dl[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = dl[i - 1] * dl[i] <= 0 ? 0 : (dl[i - 1] + dl[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (dl[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / dl[i], b = m[i + 1] / dl[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * dl[i]; m[i + 1] = t * b * dl[i]; }
  }
  // tabulate for speed
  const lo = xs[0], hi = xs[n - 1], N = 2048, tab = new Float32Array(N + 1), dtab = new Float32Array(N + 1);
  for (let k = 0; k <= N; k++) {
    const x = lo + (hi - lo) * k / N; let i = 0; while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    tab[k] = (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  }
  for (let k = 0; k <= N; k++) dtab[k] = (tab[Math.min(N, k + 1)] - tab[Math.max(0, k - 1)]) / ((Math.min(N, k + 1) - Math.max(0, k - 1)) * (hi - lo) / N);
  const f = (x) => { let q = (x - lo) / (hi - lo) * N; if (q <= 0) return tab[0] + (x - lo) * dtab[0]; if (q >= N) return tab[N] + (x - hi) * dtab[N]; const k = q | 0, fr = q - k; return tab[k] + (tab[k + 1] - tab[k]) * fr; };
  f.d = (x) => { let q = Math.max(0, Math.min(N, (x - lo) / (hi - lo) * N)); return dtab[q | 0]; };
  return f;
}
export const Yd = mkInterp(YD);
export const Kd = mkInterp(KD);
export const screenY = (d, h) => Yd(d) + (h - 1100) * 0.001 * Kd(d);

// hash / noise helpers shared by both sides
export function hash2(x, y) { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
export function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, o = 4) { let s = 0, a = 0.5, f = 1, n = 0; for (let i = 0; i < o; i++) { s += a * vnoise(x * f + i * 17.3, y * f - i * 9.1); n += a; a *= 0.5; f *= 2.03; } return s / n; }
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
