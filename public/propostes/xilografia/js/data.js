// Loads the shared terrain data and prepares a filled heightfield in z11 mosaic pixels.
import { fbm, smooth } from './noise.js';

export const W = 1280, H = 1024, X0 = 1032, Y0 = 755;
export const MPP = 56.45; // metres per mosaic pixel at the valley's latitude

export const lng2px = (l) => ((l + 180) / 360 * 2048 - X0) * 256;
export const lat2px = (la) => { const r = la * Math.PI / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2048 - Y0) * 256; };

async function bitmap(url) {
  const r = await fetch(url);
  if (!r.ok) return null;
  return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}

async function mosaic(kind) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  const jobs = [];
  for (let x = 0; x < 5; x++) for (let y = 0; y < 4; y++) {
    jobs.push(bitmap(`/tiles/v2/${kind}/11/${X0 + x}/${Y0 + y}.webp`).then((b) => { if (b) { g.drawImage(b, x * 256, y * 256); b.close?.(); } }).catch(() => {}));
  }
  await Promise.all(jobs);
  return g.getImageData(0, 0, W, H).data;
}

export async function loadData() {
  const [dem, inset, landBmp, rivers, places] = await Promise.all([
    mosaic('dem'), mosaic('inset'),
    bitmap('./data/land.webp'),
    fetch('./data/rivers.json').then((r) => r.json()),
    fetch('/data/places.geojson').then((r) => r.json()),
  ]);
  const N = W * H;
  const hgt = new Float32Array(N), has = new Uint8Array(N), inside = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const m = dem[i * 4] * 256 + dem[i * 4 + 1] + dem[i * 4 + 2] / 256 - 32768;
    if (m > 1) { hgt[i] = m; has[i] = 1; }
    const mi = inset[i * 4] * 256 + inset[i * 4 + 1] + inset[i * 4 + 2] / 256 - 32768;
    inside[i] = mi > 1 ? 1 : 0;
  }
  fillHoles(hgt, has);

  // land cover (R forest, G ochre, B water) — opaque, so no premultiplication loss
  const lc = document.createElement('canvas'); lc.width = W; lc.height = H;
  const lg = lc.getContext('2d', { willReadFrequently: true }); lg.drawImage(landBmp, 0, 0);
  const ld = lg.getImageData(0, 0, W, H).data;
  const forest = new Uint8Array(N), ochre = new Uint8Array(N);
  for (let i = 0; i < N; i++) { forest[i] = ld[i * 4]; ochre[i] = ld[i * 4 + 1]; }

  const lakes = new Uint8Array(N);
  floodLake(hgt, lakes, 731, 178, 2.5, 4000);
  floodLake(hgt, lakes, 863, 231, 2.5, 3000);
  // the small Estany de Puigcerdà, next to the town
  for (let y = -3; y <= 3; y++) for (let x = -4; x <= 4; x++) if ((x / 3.6) ** 2 + (y / 2.4) ** 2 < 1) lakes[(489 + y) * W + 752 + x] = 1;

  const pl = places.features.map((f) => {
    const [lo, la] = f.geometry.coordinates; const p = f.properties;
    return { ...p, px: lng2px(lo), py: lat2px(la) };
  });
  return { hgt, inside, forest, ochre, lakes, rivers, places: pl };
}

// push-pull membrane fill of the zero area, then gentle invented relief that grows away from the data
function fillHoles(h, has) {
  const levels = [{ w: W, h: H, v: h, m: Float32Array.from(has) }];
  while (levels[levels.length - 1].w > 4) {
    const p = levels[levels.length - 1], w = Math.ceil(p.w / 2), hh = Math.ceil(p.h / 2);
    const v = new Float32Array(w * hh), m = new Float32Array(w * hh);
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
      let sv = 0, sm = 0;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const X = Math.min(p.w - 1, x * 2 + dx), Y = Math.min(p.h - 1, y * 2 + dy), k = Y * p.w + X;
        sv += p.v[k] * p.m[k]; sm += p.m[k];
      }
      v[y * w + x] = sm > 0 ? sv / sm : 0; m[y * w + x] = Math.min(1, sm);
    }
    levels.push({ w, h: hh, v, m });
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const p = levels[l], q = levels[l + 1];
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const k = y * p.w + x; if (p.m[k] >= 1) continue;
      const fx = Math.min(q.w - 1.001, Math.max(0, x / 2 - 0.25)), fy = Math.min(q.h - 1.001, Math.max(0, y / 2 - 0.25));
      const x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0, x1 = Math.min(q.w - 1, x0 + 1), y1 = Math.min(q.h - 1, y0 + 1);
      const up = (q.v[y0 * q.w + x0] * (1 - tx) + q.v[y0 * q.w + x1] * tx) * (1 - ty) + (q.v[y1 * q.w + x0] * (1 - tx) + q.v[y1 * q.w + x1] * tx) * ty;
      p.v[k] = p.v[k] * p.m[k] + up * (1 - p.m[k]);
      p.m[k] = 1;
    }
  }
  // distance from real data (two-pass chamfer)
  const d = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) d[i] = has[i] ? 0 : 1e9;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (x) d[i] = Math.min(d[i], d[i - 1] + 1); if (y) d[i] = Math.min(d[i], d[i - W] + 1); if (x && y) d[i] = Math.min(d[i], d[i - W - 1] + 1.414); if (y && x < W - 1) d[i] = Math.min(d[i], d[i - W + 1] + 1.414); }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (x < W - 1) d[i] = Math.min(d[i], d[i + 1] + 1); if (y < H - 1) d[i] = Math.min(d[i], d[i + W] + 1); if (x < W - 1 && y < H - 1) d[i] = Math.min(d[i], d[i + W + 1] + 1.414); if (y < H - 1 && x) d[i] = Math.min(d[i], d[i + W - 1] + 1.414); }
  // ridged-ish invented relief so the land beyond the outline still reads as mountains (noise at ¼ resolution)
  const w4 = (W >> 2) + 1, h4 = (H >> 2) + 1, rel = new Float32Array(w4 * h4);
  for (let y = 0; y < h4; y++) for (let x = 0; x < w4; x++) { const X = x * 4, Y = y * 4; const r = 1 - Math.abs(fbm(X / 55, Y / 55, 4) * 2 - 1); rel[y * w4 + x] = (r - 0.55) * 800 + (fbm(X / 14, Y / 14, 2) - 0.5) * 120; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (has[i]) continue;
    const t = smooth(0, 18, d[i]);
    const fx = x / 4, fy = y / 4, xi = fx | 0, yi = fy | 0, tx = fx - xi, ty = fy - yi, k = yi * w4 + xi;
    const r = (rel[k] * (1 - tx) + rel[k + 1] * tx) * (1 - ty) + (rel[k + w4] * (1 - tx) + rel[k + w4 + 1] * tx) * ty;
    h[i] += t * r - Math.min(d[i], 80) * 2.5;
  }
}

function floodLake(h, out, sx, sy, tol, max) {
  const h0 = h[sy * W + sx]; const st = [sy * W + sx]; let n = 0;
  while (st.length && n < max) {
    const i = st.pop(); if (out[i] || Math.abs(h[i] - h0) > tol) continue;
    out[i] = 1; n++;
    st.push(i + 1, i - 1, i + W, i - W);
  }
}
