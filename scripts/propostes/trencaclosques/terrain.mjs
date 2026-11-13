// Terrain model for the «Trencaclosques» bake: DEM mosaic (z11), land-cover hints from the orthophoto (z12),
// a filled surrounding (procedural mountains outside the territory), rivers by flow accumulation.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'fs';

export const Z = 11, X0 = 1032, Y0 = 755, GW = 1280, GH = 1024;
const LAT0 = 42.45;
export const MPP = (156543.034 * Math.cos((LAT0 * Math.PI) / 180)) / 2 ** Z; // metres per DEM px

export function lngLatToGrid(lng, lat) {
  const n = 256 * 2 ** Z;
  const gx = ((lng + 180) / 360) * n;
  const s = Math.sin((lat * Math.PI) / 180);
  const gy = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  return [gx - X0 * 256, gy - Y0 * 256];
}

// ---------- noise ----------
function hash2(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, oct = 5) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f + i * 17.3, y * f - i * 9.1); n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}
export function ridged(x, y, oct = 5) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { const v = 1 - Math.abs(vnoise(x * f + i * 31.7, y * f + i * 7.7) * 2 - 1); s += a * v * v; n += a; a *= 0.5; f *= 2.1; }
  return s / n;
}
export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

async function mosaic(dir, z, x0, y0, nx, ny) {
  const c = createCanvas(nx * 256, ny * 256), g = c.getContext('2d');
  for (let x = 0; x < nx; x++) for (let y = 0; y < ny; y++) {
    const p = `${dir}/${z}/${x0 + x}/${y0 + y}.webp`;
    if (fs.existsSync(p)) g.drawImage(await loadImage(fs.readFileSync(p)), x * 256, y * 256);
  }
  return g.getImageData(0, 0, nx * 256, ny * 256).data;
}

function blur(src, w, h, r, passes = 3) {
  let a = Float32Array.from(src), b = new Float32Array(w * h);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) { let acc = 0; const row = y * w; for (let x = -r; x <= r; x++) acc += a[row + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) { b[row + x] = acc / (2 * r + 1); acc += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)]; } }
    for (let x = 0; x < w; x++) { let acc = 0; for (let y = -r; y <= r; y++) acc += b[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) { a[y * w + x] = acc / (2 * r + 1); acc += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x]; } }
  }
  return a;
}
export { blur };

export async function loadTerrain() {
  const R = 'public/tiles/v2';
  const dem = await mosaic(`${R}/dem`, 11, X0, Y0, 5, 4);
  const ins = await mosaic(`${R}/inset`, 11, X0, Y0, 5, 4);
  const N = GW * GH;
  const E = new Float32Array(N), inside = new Uint8Array(N), hasData = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const m = dem[i * 4] * 256 + dem[i * 4 + 1] + dem[i * 4 + 2] / 256 - 32768;
    const mi = ins[i * 4] * 256 + ins[i * 4 + 1] + ins[i * 4 + 2] / 256 - 32768;
    E[i] = m; hasData[i] = m > 100 ? 1 : 0; inside[i] = mi > 100 ? 1 : 0;
  }
  // --- fill outside: pull-push the known border, then blend to procedural mountains by distance ---
  // erode the data mask: the outermost margin pixels are resampled towards 0
  const known = new Uint8Array(N);
  { const tmp = new Uint8Array(N);
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { let ok = 1; for (let k = -4; k <= 4 && ok; k++) { const xx = x + k; if (xx < 0 || xx >= GW || !hasData[y * GW + xx]) ok = 0; } tmp[y * GW + x] = ok; }
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { let ok = 1; for (let k = -4; k <= 4 && ok; k++) { const yy = y + k; if (yy < 0 || yy >= GH || !tmp[yy * GW + x]) ok = 0; } known[y * GW + x] = ok; } }
  let fillV = new Float32Array(N), fillW = new Float32Array(N);
  for (let i = 0; i < N; i++) if (known[i]) { fillV[i] = E[i]; fillW[i] = 1; }
  // nearest-known value propagation (two-pass chamfer carrying the value) → continuous at the edge
  const dist = new Float32Array(N).fill(1e9), nv = new Float32Array(N);
  for (let i = 0; i < N; i++) if (known[i]) { dist[i] = 0; nv[i] = E[i]; }
  const relax = (i, j, c) => { if (dist[j] + c < dist[i]) { dist[i] = dist[j] + c; nv[i] = nv[j]; } };
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const i = y * GW + x;
    if (x > 0) relax(i, i - 1, 1); if (y > 0) relax(i, i - GW, 1);
    if (x > 0 && y > 0) relax(i, i - GW - 1, 1.414); if (x < GW - 1 && y > 0) relax(i, i - GW + 1, 1.414); }
  for (let y = GH - 1; y >= 0; y--) for (let x = GW - 1; x >= 0; x--) { const i = y * GW + x;
    if (x < GW - 1) relax(i, i + 1, 1); if (y < GH - 1) relax(i, i + GW, 1);
    if (x < GW - 1 && y < GH - 1) relax(i, i + GW + 1, 1.414); if (x > 0 && y < GH - 1) relax(i, i + GW - 1, 1.414); }
  const nvs = blur(nv, GW, GH, 6, 2), nvb = blur(nv, GW, GH, 30, 2);
  const terrain = { E, inside, hasData, dist };
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    const i = y * GW + x; if (known[i]) continue;
    const d = dist[i];
    const k = Math.min(1, d / 8);
    const base = nv[i] * (1 - k) + (nvs[i] * (1 - Math.min(1, d / 40)) + nvb[i] * Math.min(1, d / 40)) * k;
    const p = proc(x, y);
    const ramp = Math.min(1, d / 30);
    const w = Math.min(1, Math.max(0, (d - 30) / 80));
    E[i] = (base + (p - 1900) * 0.6 * ramp) * (1 - w) + p * w;
  }
  terrain.E = E;
  return terrain;
}

// procedural surrounding mountains, in grid px units (works anywhere)
export function proc(x, y) {
  const r = ridged(x / 200, y / 200, 5);
  const m = fbm(x / 600 + 3.1, y / 600 - 1.7, 3);
  // higher ranges to the north (the main Pyrenean chain), lower hills to the south
  const north = Math.min(1, Math.max(0, (250 - y) / 700));
  const peaks = ridged(x / 90 + 5, y / 90, 4);
  return 1100 + r * (1300 + north * 1200) + m * 600 + north * (700 + peaks * 900);
}

export function sampler(t) {
  const { E } = t;
  return (gx, gy) => {
    if (gx < 0 || gy < 0 || gx >= GW - 1 || gy >= GH - 1) {
      // beyond the mosaic: blend edge value into procedural terrain
      const cx = Math.min(GW - 2, Math.max(0, gx)), cy = Math.min(GH - 2, Math.max(0, gy));
      const xi = cx | 0, yi = cy | 0;
      const e = E[yi * GW + xi];
      const d = Math.hypot(gx - cx, gy - cy);
      const w = Math.min(1, d / 60);
      return e * (1 - w) + proc(gx, gy) * w;
    }
    const xi = gx | 0, yi = gy | 0, fx = gx - xi, fy = gy - yi, i = yi * GW + xi;
    const a = E[i], b = E[i + 1], c = E[i + GW], d = E[i + GW + 1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

export async function loadCover() {
  // orthophoto z12 mosaic (2x the DEM grid): luma/greenness, normalised per sector
  const R = 'public/tiles/v2/imagery';
  const W2 = GW * 2, H2 = GH * 2;
  const img = await mosaic(R, 12, X0 * 2, Y0 * 2, 10, 8);
  return { img, W2, H2 };
}
