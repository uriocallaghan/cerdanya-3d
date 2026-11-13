// Land-cover classification at 2x the z11 grid, from z12 orthophoto (information only) + DEM.
// Writes a class raster + helper fields to scratch for the painter.
// usage: node scripts/propostes/pluja/classify.mjs <scratchDir>
import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { stitch, blur, savePng, lngLatToZ11 } from './lib.mjs';

const SCR = process.argv[2];
const meta = JSON.parse(fs.readFileSync('public/propostes/pluja/data/meta.json', 'utf8'));
const { x0, y0, W, H } = meta;
const N = W * H;
const raw = fs.readFileSync(`${SCR}/hydro.bin`);
const E = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + N * 4));
const LA = new Float32Array(raw.buffer.slice(raw.byteOffset + N * 4, raw.byteOffset + N * 8));
const IN = new Uint8Array(raw.buffer.slice(raw.byteOffset + N * 8, raw.byteOffset + N * 9));
const DOM = new Uint8Array(raw.buffer.slice(raw.byteOffset + N * 9, raw.byteOffset + N * 10));

const S = 2, W2 = W * S, H2 = H * S, N2 = W2 * H2;
// bilinear upsample helper
function up(a) {
  const o = new Float32Array(N2);
  for (let y = 0; y < H2; y++) {
    const fy = Math.min(H - 1.001, Math.max(0, (y + 0.5) / S - 0.5)), iy = fy | 0, ty = fy - iy;
    for (let x = 0; x < W2; x++) {
      const fx = Math.min(W - 1.001, Math.max(0, (x + 0.5) / S - 0.5)), ix = fx | 0, tx = fx - ix;
      const i = iy * W + ix;
      o[y * W2 + x] = (a[i] * (1 - tx) + a[i + 1] * tx) * (1 - ty) + (a[i + W] * (1 - tx) + a[i + W + 1] * tx) * ty;
    }
  }
  return o;
}
const E2 = up(E), LA2 = up(LA), IN2 = up(Float32Array.from(IN)), DOM2 = up(Float32Array.from(DOM));

// imagery
const tx0 = 2064 + Math.floor((2 * x0) / 256), ty0 = 1510 + Math.floor((2 * y0) / 256);
const tx1 = 2064 + Math.floor((2 * (x0 + W) - 1) / 256), ty1 = 1510 + Math.floor((2 * (y0 + H) - 1) / 256);
const im = await stitch('imagery', 12, tx0, tx1, ty0, ty1);
const ox = 2 * x0 - (tx0 - 2064) * 256, oy = 2 * y0 - (ty0 - 1510) * 256;
const R = new Float32Array(N2), G = new Float32Array(N2), B = new Float32Array(N2), AL = new Uint8Array(N2);
for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
  const sx = x + ox, sy = y + oy; if (sx >= im.W || sy >= im.H) continue;
  const s = (sy * im.W + sx) * 4, i = y * W2 + x;
  R[i] = im.data[s]; G[i] = im.data[s + 1]; B[i] = im.data[s + 2]; AL[i] = im.data[s + 3];
}

// side mask: rasterise 'baixa' municipalities (ICGC imagery) at 2x
const mun = JSON.parse(fs.readFileSync('public/data/municipalities.geojson', 'utf8'));
const cv = createCanvas(W2, H2), g = cv.getContext('2d');
g.fillStyle = '#fff';
for (const f of mun.features) {
  if (f.properties.sector !== 'baixa') continue;
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  g.beginPath();
  for (const poly of polys) for (const ring of poly) {
    ring.forEach(([lng, lat], k) => { const [px, py] = lngLatToZ11(lng, lat); const X = (px - x0) * S, Y = (py - y0) * S; k ? g.lineTo(X, Y) : g.moveTo(X, Y); });
    g.closePath();
  }
  g.fill('evenodd');
}
const sideImg = g.getImageData(0, 0, W2, H2).data;
const SIDE = new Uint8Array(N2); for (let i = 0; i < N2; i++) SIDE[i] = sideImg[i * 4] > 127 ? 1 : 0;

// features
const Y = new Float32Array(N2), SAT = new Float32Array(N2), GR = new Float32Array(N2);
for (let i = 0; i < N2; i++) {
  const r = R[i], gg = G[i], b = B[i];
  Y[i] = 0.3 * r + 0.59 * gg + 0.11 * b;
  const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
  SAT[i] = mx > 0 ? (mx - mn) / mx : 0;
  GR[i] = gg - (r + b) / 2;
}
const Ys = blur(Y, W2, H2, 2, 2);
const Yl = blur(Y, W2, H2, 12, 2); // local context
// slope at 2x (m/m)
const SL = new Float32Array(N2);
for (let y = 1; y < H2 - 1; y++) for (let x = 1; x < W2 - 1; x++) {
  const i = y * W2 + x;
  SL[i] = Math.hypot(E2[i + 1] - E2[i - 1], E2[i + W2] - E2[i - W2]) / 60;
}
// per-side percentiles
function pct(side, test, p) {
  const v = [];
  for (let i = 0; i < N2; i += 3) if (IN2[i] > 0.5 && SIDE[i] === side && test(i)) v.push(Ys[i]);
  v.sort((a, b) => a - b); return v[Math.floor(v.length * p)];
}
const thr = [0, 1].map((s) => ({
  forest: pct(s, (i) => E2[i] < 2250, 0.36),
  rock: pct(s, (i) => E2[i] > 2000, 0.72),
  med: pct(s, () => true, 0.5),
}));
console.log('thresholds', thr);

// classes: 0 out, 1 field(plain), 2 meadow, 3 forest, 4 alpine pasture, 5 rock/scree, 6 water(lake), 7 town
const CL = new Uint8Array(N2);
const VAR = new Float32Array(N2); // within-class tonal variation 0..1 (from imagery, normalised per side)
for (let i = 0; i < N2; i++) {
  if (DOM2[i] < 0.5) { CL[i] = 0; continue; }
  const s = SIDE[i], t = thr[s], e = E2[i];
  const yy = Ys[i];
  let c;
  const lake = SL[i] < 0.02 && Y[i] < 45 && B[i] >= R[i] - 4 && e > 1100;
  if (lake) c = 6;
  else if (e > 2050 && yy > t.rock && SAT[i] < 0.28) c = 5;
  else if (yy < t.forest && e < 2350) c = 3;
  else if (e > 2150) c = 4;
  else if (SL[i] < 0.10 && e < 1380) c = 1;
  else c = 2;
  CL[i] = c;
  VAR[i] = Math.max(0, Math.min(1, 0.5 + (yy - Yl[i]) / 60));
}
// clean speckle: majority filter 5x5 twice (except lakes)
for (let pass = 0; pass < 2; pass++) {
  const src = Uint8Array.from(CL);
  const cnt = new Int32Array(8);
  for (let y = 2; y < H2 - 2; y++) for (let x = 2; x < W2 - 2; x++) {
    const i = y * W2 + x; if (!src[i] || src[i] === 6) continue;
    cnt.fill(0);
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) cnt[src[i + dy * W2 + dx]]++;
    let best = src[i], bc = 0; for (let k = 1; k < 8; k++) if (k !== 6 && cnt[k] > bc) { bc = cnt[k]; best = k; }
    if (bc >= 13) CL[i] = best;
  }
}
// lake cleanup: require a reasonably sized connected blob
{
  const seen = new Uint8Array(N2); const stack = [];
  for (let i = 0; i < N2; i++) if (CL[i] === 6 && !seen[i]) {
    const comp = []; stack.push(i); seen[i] = 1;
    while (stack.length) { const j = stack.pop(); comp.push(j); for (const d of [1, -1, W2, -W2]) { const k = j + d; if (k >= 0 && k < N2 && !seen[k] && CL[k] === 6) { seen[k] = 1; stack.push(k); } } }
    if (comp.length < 60) for (const j of comp) CL[j] = E2[j] > 2150 ? 4 : 2;
  }
}
fs.writeFileSync(`${SCR}/class.bin`, Buffer.concat([Buffer.from(CL.buffer), Buffer.from(VAR.buffer), Buffer.from(E2.buffer), Buffer.from(LA2.buffer), Buffer.from(IN2.buffer), Buffer.from(DOM2.buffer), Buffer.from(SL.buffer)]));
const pal = [[30, 30, 30], [220, 200, 110], [140, 200, 90], [30, 90, 70], [190, 200, 120], [170, 160, 170], [40, 90, 200], [200, 60, 50]];
const pv = new Uint8ClampedArray(N2 * 4);
for (let i = 0; i < N2; i++) { const c = pal[CL[i]]; const v = 0.75 + VAR[i] * 0.5; pv[i * 4] = c[0] * v; pv[i * 4 + 1] = c[1] * v; pv[i * 4 + 2] = c[2] * v; pv[i * 4 + 3] = 255; }
savePng(`${SCR}/class-prev.png`, W2, H2, pv);
console.log('ok', W2, H2);
