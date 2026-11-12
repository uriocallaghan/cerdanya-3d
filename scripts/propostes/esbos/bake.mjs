// Esbós — bakes the two small "information" maps the sketch renderer reads.
//
//   node scripts/propostes/esbos/bake.mjs
//
// Output (public/propostes/esbos/), both on the same grid as the cropped z11 DEM
// (960×816 px starting at mosaic pixel 196,52; ≈56 m per pixel):
//   cover.png  R = forest density   (dark canopy in the orthophoto, smoothed)
//              G = cultivated plain (flat valley floor, from the DEM)
//              B = village          (soft blobs at the places of places.geojson)
//   aigua.png  R = river            (flow accumulation on the DEM, as a ridge field around the channel)
//              G = lake             (dead-flat DEM patches)
//              B = ripe field       (tan/gold ground in the orthophoto → wheat-coloured patches)
// Nothing of the orthophoto is shipped: it is only read to decide what grows where.
import fs from 'node:fs';
import path from 'node:path';
import { mosaic, terrarium, blur, savePng, lngToX, latToY, PUBLIC } from './lib.mjs';

export const CROP = { x: 196, y: 52, w: 960, h: 816 };
const OUT = path.join(PUBLIC, 'propostes/esbos');
const { x: CX, y: CY, w: W, h: H } = CROP;
const N = W * H;

// ---- elevation, mask ---------------------------------------------------------------------------------------------
const demIm = await mosaic('dem', 11), insIm = await mosaic('inset', 11);
const elev = new Float32Array(N), inside = new Uint8Array(N);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const k = ((y + CY) * demIm.width + x + CX) * 4;
  elev[y * W + x] = terrarium(demIm.data, k);
  inside[y * W + x] = terrarium(insIm.data, k) > 1 ? 1 : 0;
}
// The outline has a few pin-holes where municipal polygons do not quite meet: only what connects to the
// border of the image is really "outside".
{
  const out = new Uint8Array(N), stack = [];
  for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
  while (stack.length) {
    const i = stack.pop();
    if (out[i] || inside[i]) continue;
    out[i] = 1; const x = i % W;
    if (x > 0) stack.push(i - 1); if (x < W - 1) stack.push(i + 1); if (i >= W) stack.push(i - W); if (i < N - W) stack.push(i + W);
  }
  for (let i = 0; i < N; i++) inside[i] = out[i] ? 0 : 1;
}
const PX = 76.437 * Math.cos((42.45 * Math.PI) / 180); // ground metres per pixel
const smooth = blur(elev, W, H, 3, 2);
const slope = new Float32Array(N); // degrees, of the smoothed surface
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
  const i = y * W + x;
  const gx = (smooth[i + 1] - smooth[i - 1]) / (2 * PX), gy = (smooth[i + W] - smooth[i - W]) / (2 * PX);
  slope[i] = (Math.atan(Math.hypot(gx, gy)) * 180) / Math.PI;
}

// ---- orthophoto → forest, ripe fields ------------------------------------------------------------------------------
const or = await mosaic('imagery', 12); // 2× the DEM grid
const luma = new Float32Array(N), warm = new Float32Array(N);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
    const k = (((y + CY) * 2 + dy) * or.width + (x + CX) * 2 + dx) * 4;
    if (or.data[k + 3] < 200) continue;
    r += or.data[k]; g += or.data[k + 1]; b += or.data[k + 2]; n++;
  }
  const i = y * W + x;
  if (!n) { luma[i] = 255; continue; }
  r /= n; g /= n; b /= n;
  luma[i] = 0.3 * r + 0.55 * g + 0.15 * b;
  warm[i] = Math.max(0, Math.min(1, (r - g - 6) / 30)) * Math.max(0, Math.min(1, (luma[i] - 95) / 40));
}
// Forest: darker than its wide surroundings and dark in absolute terms. The relative test keeps the two
// orthophoto sources (warm-brown south, grey-green north) from needing separate thresholds.
const lumaWide = blur(luma, W, H, 40, 2);
const forestRaw = new Float32Array(N);
for (let i = 0; i < N; i++) {
  if (!inside[i]) continue;
  const dark = 1 - smoothstep(58, 84, luma[i]);
  const rel = smoothstep(0.02, 0.2, (lumaWide[i] - luma[i]) / Math.max(40, lumaWide[i]) + 0.12);
  const alt = 1 - smoothstep(2250, 2420, elev[i]);
  forestRaw[i] = dark * rel * alt;
}
const forest = blur(forestRaw, W, H, 3, 2);

// Cultivated plain: flat and low.
const plainRaw = new Float32Array(N);
for (let i = 0; i < N; i++) plainRaw[i] = inside[i] ? (1 - smoothstep(4.5, 8.5, slope[i])) * (1 - smoothstep(1330, 1460, smooth[i])) : 0;
const plain = blur(plainRaw, W, H, 3, 2);
const ripe = blur(warm, W, H, 2, 2);

// ---- villages ------------------------------------------------------------------------------------------------------
const places = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data/places.geojson'), 'utf8')).features;
const village = new Float32Array(N);
for (const f of places) {
  const p = f.properties, [lng, lat] = f.geometry.coordinates;
  const px = lngToX(lng, 11) - 1032 * 256 - CX, py = latToY(lat, 11) - 755 * 256 - CY;
  const radius = (p.priority >= 4 ? 950 : p.priority === 3 ? 620 : p.priority === 2 ? 420 : p.kind === 'neighbourhood' ? 200 : 260) / PX;
  const R = Math.ceil(radius * 2);
  for (let y = Math.max(0, Math.floor(py - R)); y <= Math.min(H - 1, Math.ceil(py + R)); y++)
    for (let x = Math.max(0, Math.floor(px - R)); x <= Math.min(W - 1, Math.ceil(px + R)); x++) {
      const d = Math.hypot(x - px, y - py) / radius;
      const v = Math.exp(-d * d * 0.69); // 0.5 at d = 1 → the shader thresholds near 0.5
      if (v > village[y * W + x]) village[y * W + x] = v;
    }
}

// ---- rivers: priority-flood + D8 flow accumulation -------------------------------------------------------------------
const filled = Float32Array.from(smooth), done = new Uint8Array(N), order = [];
{
  // tiny binary heap of [elevation, index]
  const heap = []; const push = (e, i) => { heap.push([e, i]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let p = 0; for (;;) { let c = p * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; p = c; } } return top; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const edge = !inside[i] || x === 0 || y === 0 || x === W - 1 || y === H - 1;
    if (edge) { done[i] = 1; continue; }
  }
  // seeds: inside cells touching the outside
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (done[i]) continue;
    if (done[i - 1] === 1 || done[i + 1] === 1 || done[i - W] === 1 || done[i + W] === 1) { push(filled[i], i); done[i] = 2; }
  }
  while (heap.length) {
    const [e, i] = pop(); order.push(i);
    const x = i % W;
    for (const j of [i - 1, i + 1, i - W, i + W, i - W - 1, i - W + 1, i + W - 1, i + W + 1]) {
      if (j < 0 || j >= N || done[j] || Math.abs((j % W) - x) > 1) continue;
      done[j] = 2; if (filled[j] < e + 0.01) filled[j] = e + 0.01; push(filled[j], j);
    }
  }
}
const acc = new Float32Array(N).fill(1);
for (let k = order.length - 1; k >= 0; k--) { // highest first
  const i = order[k], x = i % W; let best = -1, drop = 0;
  for (const j of [i - 1, i + 1, i - W, i + W, i - W - 1, i - W + 1, i + W - 1, i + W + 1]) {
    if (j < 0 || j >= N || Math.abs((j % W) - x) > 1 || done[j] !== 2) continue;
    const d = (filled[i] - filled[j]) / (Math.abs(j - i) === 1 || Math.abs(j - i) === W ? 1 : 1.414);
    if (d > drop) { drop = d; best = j; }
  }
  if (best >= 0) acc[best] += acc[i];
}
// River as a ridge field: 0.9…1 on the channel (more for the main stem), falling 0.1 per pixel away from it.
// The shader thresholds it, so the painted stroke keeps a steady width on screen at any zoom.
const river = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const km2 = (acc[i] * PX * PX) / 1e6;
  if (inside[i] && km2 > 22) river[i] = 0.9 + 0.1 * smoothstep(40, 400, km2);
}
for (let pass = 0; pass < 2; pass++) {
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; river[i] = Math.max(river[i], river[i - 1] - 0.1, river[i - W] - 0.1, river[i - W - 1] - 0.1414, river[i - W + 1] - 0.1414); }
  for (let y = H - 2; y > 0; y--) for (let x = W - 2; x > 0; x--) { const i = y * W + x; river[i] = Math.max(river[i], river[i + 1] - 0.1, river[i + W] - 0.1, river[i + W + 1] - 0.1414, river[i + W - 1] - 0.1414); }
}

// ---- lakes: dead-flat patches of the raw DEM ------------------------------------------------------------------------
const flat = new Uint8Array(N);
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
  const i = y * W + x; if (!inside[i] || elev[i] < 1500) continue;
  let ok = 1; for (const j of [i - 1, i + 1, i - W, i + W, i - W - 1, i - W + 1, i + W - 1, i + W + 1]) if (Math.abs(elev[j] - elev[i]) > 0.6) ok = 0;
  flat[i] = ok;
}
const lakeRaw = new Float32Array(N), seen = new Uint8Array(N);
let lakes = 0;
for (let s = 0; s < N; s++) {
  if (!flat[s] || seen[s]) continue;
  const comp = [s]; seen[s] = 1;
  for (let q = 0; q < comp.length; q++) { const i = comp[q]; for (const j of [i - 1, i + 1, i - W, i + W]) if (flat[j] && !seen[j]) { seen[j] = 1; comp.push(j); } }
  if (comp.length >= 10) { lakes++; for (const i of comp) for (const j of [i, i - 1, i + 1, i - W, i + W]) lakeRaw[j] = 1; }
}
const lake = blur(lakeRaw, W, H, 1, 1);

function smoothstep(a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
const q = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255);
fs.mkdirSync(OUT, { recursive: true });
savePng(path.join(OUT, 'cover.png'), W, H, (i) => [q(forest[i]), q(plain[i]), q(village[i])]);
savePng(path.join(OUT, 'aigua.png'), W, H, (i) => [q(river[i]), q(lake[i]), q(ripe[i])]);
console.log('lakes', lakes, 'cover', fs.statSync(path.join(OUT, 'cover.png')).size, 'aigua', fs.statSync(path.join(OUT, 'aigua.png')).size);
