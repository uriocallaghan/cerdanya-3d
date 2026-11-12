// Stage A — source-space analysis on the working grid G (z12 resolution, ~28 m/px):
// elevation (with an invented, faded "outland" beyond the territory), landform
// classes, forest, shadow side, plain mask.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { PUB, loadMosaic, terrarium, lngLatToPx, boxBlur, upsample2, fbm, despeckle } from './lib.mjs';

// crop of the z11 mosaic (DEM px) and the working grid
export const CX0 = 222, CY0 = 92, CW = 912, CH = 745;
export const GW = CW * 2, GH = CH * 2;
export const toG = (lng, lat) => { const [x, y] = lngLatToPx(lng, lat); return [(x - CX0) * 2, (y - CY0) * 2]; };

// class ids, in stacking order (layer i = union of classes ≥ i)
export const C = { SKY: 0, OUT_LO: 1, OUT_HI: 2, PLAIN: 3, FOOT: 4, MONT: 5, ALP: 6, ROCK: 7, SNOW: 8 };

function crop(a, W) { const o = new Float32Array(CW * CH); for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) o[y * CW + x] = a[(y + CY0) * W + x + CX0]; return o; }

function chamfer(mask, W, H) { // distance (px) to nearest mask!=0 pixel
  const d = new Float32Array(W * H).fill(1e9); const a = 1, b = 1.4142;
  for (let i = 0; i < W * H; i++) if (mask[i]) d[i] = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + a); if (y > 0) { v = Math.min(v, d[i - W] + a); if (x > 0) v = Math.min(v, d[i - W - 1] + b); if (x < W - 1) v = Math.min(v, d[i - W + 1] + b); } d[i] = v; }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; let v = d[i];
    if (x < W - 1) v = Math.min(v, d[i + 1] + a); if (y < H - 1) { v = Math.min(v, d[i + W] + a); if (x < W - 1) v = Math.min(v, d[i + W + 1] + b); if (x > 0) v = Math.min(v, d[i + W - 1] + b); } d[i] = v; }
  return d;
}

export async function buildSource() {
  const dem = await loadMosaic('dem', 11), ins = await loadMosaic('inset', 11);
  const h0 = crop(terrarium(dem), dem.W), hin = crop(terrarium(ins), ins.W);
  const n = CW * CH;
  const valid = new Uint8Array(n), inside = new Uint8Array(n);
  for (let i = 0; i < n; i++) { valid[i] = h0[i] > 0 ? 1 : 0; inside[i] = hin[i] > 0 ? 1 : 0; }
  despeckle(valid, CW, CH, 400); despeckle(inside, CW, CH, 400);
  // patch voids inside the territory
  let mean = 0, cnt = 0; for (let i = 0; i < n; i++) if (valid[i] && h0[i] > 0) { mean += h0[i]; cnt++; } mean /= cnt;
  const known = new Uint8Array(n); for (let i = 0; i < n; i++) known[i] = h0[i] > 0 ? 1 : 0;
  // smooth extension outwards: repeated blur with pinned known values
  let f = new Float32Array(n); for (let i = 0; i < n; i++) f[i] = known[i] ? h0[i] : mean;
  for (const r of [80, 48, 28, 16, 9, 5, 3, 2, 1]) { f = boxBlur(f, CW, CH, r, 2); for (let i = 0; i < n; i++) if (known[i]) f[i] = h0[i]; }
  const dist = chamfer(valid, CW, CH);
  const h = new Float32Array(n);
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
    const i = y * CW + x;
    if (valid[i]) { h[i] = f[i]; continue; }
    const d = dist[i], s = Math.min(1, d / 90), ss = s * s * (3 - 2 * s);
    // invented outland: falls away from the boundary into rolling ridged hills
    const rid = 1 - Math.abs(fbm(x / 46, y / 46, 4, 7) * 2 - 1); // ridged
    const south = Math.max(0, (y - CH * 0.72) / (CH * 0.28)); // foreground sinks so it never hides the map
    const base = f[i] * (1 - 0.42 * ss) - south * 260 * ss;
    h[i] = Math.max(620, base + (rid - 0.55) * 520 * Math.min(1, d / 26));
  }
  // working grid
  let hG = upsample2(h, CW, CH);
  hG = boxBlur(hG, GW, GH, 1, 2);
  const N = GW * GH;
  const inF = upsample2(Float32Array.from(inside), CW, CH), inG = new Uint8Array(N);
  for (let i = 0; i < N; i++) inG[i] = inF[i] > 0.5 ? 1 : 0;

  // ---- orthophoto (z12 = G resolution) ----
  const or = await loadMosaic('imagery', 12);
  const R = new Float32Array(N), Gc = new Float32Array(N), B = new Float32Array(N);
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const j = ((y + CY0 * 2) * or.W + x + CX0 * 2) * 4, i = y * GW + x; R[i] = or.data[j]; Gc[i] = or.data[j + 1]; B[i] = or.data[j + 2]; }

  // ---- Spanish / French side (the two orthophotos are graded very differently) ----
  const muni = JSON.parse(readFileSync(path.join(PUB, 'data/municipalities.geojson'), 'utf8'));
  const cv = createCanvas(GW, GH), cx = cv.getContext('2d'); cx.fillStyle = '#fff';
  for (const ft of muni.features) { if (ft.properties.sector !== 'baixa') continue; const polys = ft.geometry.type === 'Polygon' ? [ft.geometry.coordinates] : ft.geometry.coordinates;
    for (const poly of polys) { cx.beginPath(); for (const ring of poly) { ring.forEach((c, k) => { const [gx, gy] = toG(c[0], c[1]); k ? cx.lineTo(gx, gy) : cx.moveTo(gx, gy); }); cx.closePath(); } cx.fill('evenodd'); } }
  const esImg = cx.getImageData(0, 0, GW, GH).data, es = new Uint8Array(N); for (let i = 0; i < N; i++) es[i] = esImg[i * 4] > 127 ? 1 : 0;

  // ---- derived terrain fields ----
  const hS = boxBlur(hG, GW, GH, 5, 2); // gently smoothed
  const hL = boxBlur(hG, GW, GH, 14, 3); // landform scale
  const slope = new Float32Array(N), lit = new Float32Array(N), slopeL = new Float32Array(N), aspS = new Float32Array(N);
  const PX = 28; // metres per G px (approx)
  // sun: afternoon light from the west-south-west, seen from the south
  const L = [-0.78, 0.36, 0.52]; { const m = Math.hypot(...L); L[0] /= m; L[1] /= m; L[2] /= m; }
  for (let y = 1; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) {
    const i = y * GW + x;
    let dx = (hS[i + 1] - hS[i - 1]) / (2 * PX), dy = (hS[i + GW] - hS[i - GW]) / (2 * PX);
    slope[i] = Math.hypot(dx, dy);
    dx = (hL[i + 1] - hL[i - 1]) / (2 * PX); dy = (hL[i + GW] - hL[i - GW]) / (2 * PX);
    slopeL[i] = Math.hypot(dx, dy);
    const z = 1.6; const nx = -dx * z, ny = -dy * z, nl = Math.hypot(nx, ny, 1);
    lit[i] = (nx * L[0] + ny * L[1] + L[2]) / nl;
    aspS[i] = ny / (Math.hypot(nx, ny) + 1e-6); // +1 = south facing
  }

  // ---- forest from the orthophoto: dark, not reddish ----
  const lum = new Float32Array(N), red = new Float32Array(N);
  for (let i = 0; i < N; i++) { lum[i] = 0.3 * R[i] + 0.59 * Gc[i] + 0.11 * B[i]; red[i] = R[i] - Gc[i]; }
  const lumB = boxBlur(lum, GW, GH, 3, 2), redB = boxBlur(red, GW, GH, 3, 2);
  const forest = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (!inG[i]) continue;
    const el = hG[i];
    const dark = es[i] ? lumB[i] < 62 && redB[i] < 9 : lumB[i] < 74;
    forest[i] = dark && el > 1020 && el < 2380 && slopeL[i] > 0.035 ? 1 : 0;
  }
  // tidy: majority smoothing then drop specks
  { const fb = boxBlur(Float32Array.from(forest), GW, GH, 4, 2); for (let i = 0; i < N; i++) forest[i] = fb[i] > 0.5 ? 1 : 0; despeckle(forest, GW, GH, 500); }

  // ---- plain: gentle ground on the valley floor ----
  const plain = new Uint8Array(N);
  for (let i = 0; i < N; i++) plain[i] = inG[i] && hG[i] < 1420 && slopeL[i] < 0.105 && hL[i] < 1400 ? 1 : 0;
  { const pb = boxBlur(Float32Array.from(plain), GW, GH, 5, 2); for (let i = 0; i < N; i++) plain[i] = pb[i] > 0.5 ? 1 : 0; despeckle(plain, GW, GH, 2500); }

  // ---- landform classes ----
  const cls = new Uint8Array(N);
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    const i = y * GW + x, el = hS[i];
    const wob = (fbm(x / 60, y / 60, 3, 3) - 0.5) * 110 + (fbm(x / 17, y / 17, 2, 5) - 0.5) * 40;
    if (!inG[i]) { cls[i] = hL[i] > 1900 ? C.OUT_HI : C.OUT_LO; continue; }
    const e2 = el + wob - aspS[i] * 60; // north faces read "higher"
    let c;
    if (plain[i]) c = C.PLAIN;
    else if (e2 < 1560) c = C.FOOT;
    else if (e2 < 2060) c = C.MONT;
    else if (e2 < 2330 - Math.max(0, slope[i] - 0.5) * 500) c = C.ALP;
    else if (el + wob * 0.4 - aspS[i] * 70 < 2610) c = C.ROCK;
    else c = C.SNOW;
    cls[i] = c;
  }

  // ---- shadow side (one hard-edged shape per mass) ----
  const shadow = new Uint8Array(N);
  for (let i = 0; i < N; i++) shadow[i] = lit[i] < 0.44 && slopeL[i] > 0.07 ? 1 : 0;
  { const sb = boxBlur(Float32Array.from(shadow), GW, GH, 4, 2); for (let i = 0; i < N; i++) shadow[i] = sb[i] > 0.5 ? 1 : 0; despeckle(shadow, GW, GH, 700); }

  // outland: keep only the shadows of slopes that continue the real relief
  const distG = upsample2(dist, CW, CH);

  // ---- lakes: dead-flat patches of the DEM ----
  const flat = new Uint8Array(n);
  for (let y = 1; y < CH - 1; y++) for (let x = 1; x < CW - 1; x++) { const i = y * CW + x; if (!inside[i] || h0[i] < 1500) continue; let mn = 1e9, mx = -1e9; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const v = h0[i + dy * CW + dx]; mn = Math.min(mn, v); mx = Math.max(mx, v); } flat[i] = mx - mn < 0.6 ? 1 : 0; }
  despeckle(flat, CW, CH, 14, false);
  const lakeF = boxBlur(upsample2(Float32Array.from(flat), CW, CH), GW, GH, 1, 1), lake = new Uint8Array(N);
  for (let i = 0; i < N; i++) lake[i] = lakeF[i] > 0.45 ? 1 : 0;

  return { lake, distG, h, valid, inside, hG, hS, hL, inG, R, Gc, B, es, slope, slopeL, lit, aspS, forest, plain, cls, shadow, lumB, redB };
}
