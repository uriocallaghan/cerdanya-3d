// Land cover on the z11 DEM grid (1280x1024), from DEM + orthophoto (information only).
// Classes: 0 outside, 1 meadow, 2 field, 3 forest, 4 rock, 5 snow, 6 water
import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
import { loadDEM, loadOrtho, lngLatToPx } from './load.mjs';

export const C = { OUT: 0, MEADOW: 1, FIELD: 2, FOREST: 3, ROCK: 4, SNOW: 5, WATER: 6 };

function hash(x, y) { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
export function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, o = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; } return s; }

function boxBlur(src, W, H, r) {
  const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) { let s = 0; for (let x = -r; x <= r; x++) s += src[y * W + Math.min(W - 1, Math.max(0, x))]; for (let x = 0; x < W; x++) { tmp[y * W + x] = s / (2 * r + 1); s += src[y * W + Math.min(W - 1, x + r + 1)] - src[y * W + Math.max(0, x - r)]; } }
  for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[Math.min(H - 1, Math.max(0, y)) * W + x]; for (let y = 0; y < H; y++) { out[y * W + x] = s / (2 * r + 1); s += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x]; } }
  return out;
}
export { boxBlur };

export async function classify() {
  const dem = await loadDEM('dem'), ins = await loadDEM('inset');
  const { W, H } = dem, e = dem.e;
  const inside = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) inside[i] = ins.e[i] > 0 ? 1 : 0;
  // sector raster (alta = French/IGN, baixa = Spanish/ICGC)
  const mun = JSON.parse(fs.readFileSync('public/data/municipalities.geojson'));
  const sc = createCanvas(W, H), sx = sc.getContext('2d');
  sx.fillStyle = '#000'; sx.fillRect(0, 0, W, H);
  for (const f of mun.features) {
    sx.fillStyle = f.properties.sector === 'alta' ? '#fff' : '#000';
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    sx.beginPath();
    for (const p of polys) for (const ring of p) ring.forEach(([lng, lat], k) => { const [x, y] = lngLatToPx(lng, lat); k ? sx.lineTo(x, y) : sx.moveTo(x, y); });
    sx.fill('evenodd');
  }
  const secD = sx.getImageData(0, 0, W, H).data;
  const alta = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) alta[i] = secD[i * 4] > 127 ? 1 : 0;

  // ortho z12 averaged to z11 grid
  const o = await loadOrtho(12);
  const R = new Float32Array(W * H), G = new Float32Array(W * H), B = new Float32Array(W * H), A = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const k = ((y * 2 + j) * o.W + x * 2 + i) * 4; r += o.data[k]; g += o.data[k + 1]; b += o.data[k + 2]; a += o.data[k + 3]; }
    const i = y * W + x; R[i] = r / 4; G[i] = g / 4; B[i] = b / 4; A[i] = a / 4;
  }
  // slope + aspect
  const mpp = 56.4;
  const slope = new Float32Array(W * H), nx = new Float32Array(W * H), ny = new Float32Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    const dx = (e[i + 1] - e[i - 1]) / (2 * mpp), dy = (e[i + W] - e[i - W]) / (2 * mpp);
    slope[i] = Math.atan(Math.hypot(dx, dy)) * 180 / Math.PI; nx[i] = dx; ny[i] = dy;
  }
  // per-sector normalisation of luminance and greenness
  const L = new Float32Array(W * H), X = new Float32Array(W * H), Rd = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) { L[i] = 0.3 * R[i] + 0.59 * G[i] + 0.11 * B[i]; X[i] = (2 * G[i] - R[i] - B[i]) / (L[i] + 20); Rd[i] = (R[i] - B[i]) / (L[i] + 20); }
  for (const s of [0, 1]) for (const F of [L, X, Rd]) {
    let n = 0, m = 0, m2 = 0;
    for (let i = 0; i < W * H; i++) if (inside[i] && alta[i] === s && A[i] > 200) { n++; m += F[i]; m2 += F[i] * F[i]; }
    m /= n; const sd = Math.sqrt(m2 / n - m * m);
    for (let i = 0; i < W * H; i++) if (alta[i] === s) F[i] = (F[i] - m) / sd;
  }
  // flow accumulation for water, on a depression-filled DEM (priority flood with a tiny gradient)
  const ef = new Float32Array(e);
  {
    const done = new Uint8Array(W * H); const heap = []; // [elev, idx]
    const push = (v, i) => { heap.push([v, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
    const pop = () => { const top = heap[0]; const last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
    for (let i = 0; i < W * H; i++) { if (!inside[i]) continue; const x = i % W; if (x === 0 || x === W - 1 || i < W || i >= W * H - W || !inside[i - 1] || !inside[i + 1] || !inside[i - W] || !inside[i + W]) { done[i] = 1; push(ef[i], i); } }
    while (heap.length) {
      const [v, i] = pop(); const x = i % W;
      for (const n of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
        if (n < 0 || n >= W * H || done[n] || !inside[n]) continue; done[n] = 1;
        if (ef[n] <= v) ef[n] = v + 0.01; push(ef[n], n);
      }
    }
  }
  const order = [...Array(W * H).keys()].filter((i) => inside[i]).sort((a, b) => ef[b] - ef[a]);
  const acc = new Float32Array(W * H);
  const recv = new Int32Array(W * H).fill(-1);
  for (const i of order) {
    acc[i] += 1;
    const x = i % W, y = (i / W) | 0; let best = -1, bd = 0;
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      if (!j && !k) continue; const n = (y + j) * W + x + k; if (n < 0 || n >= W * H || !inside[n]) continue;
      const d = (ef[i] - ef[n]) / Math.hypot(j, k); if (d > bd) { bd = d; best = n; }
    }
    if (best >= 0) { acc[best] += acc[i]; recv[i] = best; }
  }

  const cls = new Uint8Array(W * H);
  const Ls = boxBlur(L, W, H, 1), Xs = boxBlur(X, W, H, 1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (!inside[i]) continue;
    const el = e[i], n = fbm(x / 40, y / 40);
    // hill shading of the ortho: sun from S-SE at mid-morning → south-facing brighter
    const shadeCorr = -ny[i] * 2.2 + nx[i] * 0.5; // dy<0 => facing north (y grows south)
    const Lc = Ls[i] - shadeCorr;
    let c = C.MEADOW;
    const treeline = 2150 + (n - 0.5) * 300;
    if (Lc < -0.45 && el < treeline && Xs[i] > -1.2) c = C.FOREST;
    else if (el > 2050 + (n - 0.5) * 250 && (slope[i] > 32 || (Xs[i] < -0.4 && Lc > 0.3))) c = C.ROCK;
    else if (el < 1330 && slope[i] < 7 && (Rd[i] > 0.2 || Lc > 0.55) && Xs[i] < 0.7) c = C.FIELD;
    if (el > 2620 + (n - 0.5) * 220 + (ny[i] < 0 ? -80 : 60)) c = C.SNOW;
    cls[i] = c;
  }
  return { W, H, e, inside, cls, slope, acc, recv, alta, L, X };
}

// majority filter over classes in radius r (square)
export function majority(cls, W, H, r, keep = []) {
  const out = new Uint8Array(cls);
  const cnt = new Int32Array(8);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (!cls[i] || keep.includes(cls[i])) continue;
    cnt.fill(0);
    for (let j = -r; j <= r; j++) for (let k = -r; k <= r; k++) {
      if (j * j + k * k > r * r + r) continue;
      const yy = y + j, xx = x + k; if (yy < 0 || xx < 0 || yy >= H || xx >= W) continue; const c = cls[yy * W + xx]; if (c && !keep.includes(c)) cnt[c]++;
    }
    let b = cls[i], bc = 0; for (let c = 1; c < 8; c++) if (cnt[c] > bc) { bc = cnt[c]; b = c; }
    out[i] = b;
  }
  return out;
}
