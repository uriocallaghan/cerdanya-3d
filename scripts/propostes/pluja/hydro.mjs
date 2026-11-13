// Hydrology bake: priority-flood fill, D8 directions, flow accumulation, smoothed
// look-ahead flow vectors. Writes flow + terrain data textures for the runtime sim.
// usage (from repo root), in order:
//   node scripts/propostes/pluja/hydro.mjs <scratchDir>
//   node scripts/propostes/pluja/classify.mjs <scratchDir>
//   node scripts/propostes/pluja/paint.mjs <scratchDir>
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { loadDem, blur, savePng, lngLatToZ11 } from './lib.mjs';

const OUT = 'public/propostes/pluja/data';
const SCR = process.argv[2] || '/tmp';
fs.mkdirSync(OUT, { recursive: true });

const dem = await loadDem('dem');
const ins = await loadDem('inset');
const FW = dem.W, FH = dem.H;

// crop window = bbox of the domain (+ margin)
let x0 = FW, y0 = FH, x1 = 0, y1 = 0;
for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) if (dem.e[y * FW + x] > 0) {
  if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
}
const M = 24;
x0 = Math.max(0, x0 - M) & ~1; y0 = Math.max(0, y0 - M) & ~1;
x1 = Math.min(FW - 1, x1 + M); y1 = Math.min(FH - 1, y1 + M);
const W = ((x1 - x0 + 1) + 3) & ~3, H = ((y1 - y0 + 1) + 3) & ~3;
console.log('crop', { x0, y0, W, H });
const N = W * H;

const E = new Float64Array(W * H), IN = new Uint8Array(W * H), DOM = new Uint8Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const gx = x + x0, gy = y + y0;
  if (gx >= FW || gy >= FH) continue;
  const v = dem.e[gy * FW + gx];
  E[y * W + x] = v; DOM[y * W + x] = v > 0 ? 1 : 0; IN[y * W + x] = ins.e[gy * FW + gx] > 0 ? 1 : 0;
}

// fill interior holes (nodata pockets) in both masks: anything not reachable from the border is inside
function fillHoles(m) {
  const out = new Uint8Array(N); const st = [];
  for (let x = 0; x < W; x++) { st.push(x, (H - 1) * W + x); }
  for (let y = 0; y < H; y++) { st.push(y * W, y * W + W - 1); }
  while (st.length) { const i = st.pop(); if (out[i] || m[i]) continue; out[i] = 1; const x = i % W, y = (i / W) | 0;
    if (x > 0) st.push(i - 1); if (x < W - 1) st.push(i + 1); if (y > 0) st.push(i - W); if (y < H - 1) st.push(i + W); }
  let n = 0; for (let i = 0; i < N; i++) if (!out[i] && !m[i]) { m[i] = 1; n++; }
  return n;
}
console.log('holes filled', fillHoles(DOM), fillHoles(IN));
for (let i = 0; i < N; i++) if (DOM[i] && E[i] <= 0) { // interpolate elevation into filled holes
  let s = 0, c = 0; const x = i % W, y = (i / W) | 0;
  for (let r = 1; r < 40 && !c; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const v = E[yy * W + xx]; if (v > 0) { s += v; c++; } }
  E[i] = c ? s / c : 1000;
}
// ---- priority flood (epsilon) ----
const DX = [1, 1, 0, -1, -1, -1, 0, 1], DY = [0, 1, 1, 1, 0, -1, -1, -1];
const DL = [1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2];
const heapK = new Float64Array(N), heapV = new Int32Array(N); let hn = 0;
function push(k, v) {
  let i = hn++;
  while (i > 0) { const p = (i - 1) >> 1; if (heapK[p] <= k) break; heapK[i] = heapK[p]; heapV[i] = heapV[p]; i = p; }
  heapK[i] = k; heapV[i] = v;
}
function pop() {
  const v = heapV[0], k = heapK[--hn], kv = heapV[hn];
  let i = 0;
  for (;;) {
    let c = 2 * i + 1; if (c >= hn) break;
    if (c + 1 < hn && heapK[c + 1] < heapK[c]) c++;
    if (heapK[c] >= k) break;
    heapK[i] = heapK[c]; heapV[i] = heapV[c]; i = c;
  }
  heapK[i] = k; heapV[i] = kv; return v;
}
const F = new Float64Array(N); const done = new Uint8Array(N);
const dir = new Int8Array(N).fill(-1);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x; if (!DOM[i]) continue;
  let edge = -1;
  for (let k = 0; k < 8; k++) {
    const nx = x + DX[k], ny = y + DY[k];
    if (nx < 0 || ny < 0 || nx >= W || ny >= H || !DOM[ny * W + nx]) { edge = k; break; }
  }
  if (edge >= 0) { F[i] = E[i]; done[i] = 1; dir[i] = edge; push(F[i], i); }
}
const EPS = 2e-3;
while (hn > 0) {
  const i = pop(); const x = i % W, y = (i / W) | 0;
  for (let k = 0; k < 8; k++) {
    const nx = x + DX[k], ny = y + DY[k];
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
    const j = ny * W + nx; if (!DOM[j] || done[j]) continue;
    done[j] = 1; F[j] = Math.max(E[j], F[i] + EPS);
    dir[j] = (k + 4) & 7; // flows back toward i (guaranteed descending path)
    push(F[j], j);
  }
}
// Prefer steepest descent where it exists on the filled surface (keeps hillslopes natural)
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x; if (!DOM[i]) continue;
  let best = -1, bs = 0;
  for (let k = 0; k < 8; k++) {
    const nx = x + DX[k], ny = y + DY[k];
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
    const j = ny * W + nx; if (!DOM[j]) continue;
    const s = (F[i] - F[j]) / DL[k];
    if (s > bs) { bs = s; best = k; }
  }
  if (best >= 0 && bs > 0.05) dir[i] = best;
}
const down = new Int32Array(N).fill(-1);
for (let i = 0; i < N; i++) if (DOM[i] && dir[i] >= 0) {
  const x = i % W, y = (i / W) | 0, nx = x + DX[dir[i]], ny = y + DY[dir[i]];
  down[i] = (nx < 0 || ny < 0 || nx >= W || ny >= H || !DOM[ny * W + nx]) ? -1 : ny * W + nx;
}
// accumulation (sort by filled elevation desc)
const order = Int32Array.from({ length: N }, (_, i) => i).filter((i) => DOM[i]);
order.sort((a, b) => F[b] - F[a]);
const A = new Float64Array(N);
for (const i of order) { A[i] += 1; if (down[i] >= 0) A[down[i]] += A[i]; }
let amax = 0; for (let i = 0; i < N; i++) if (A[i] > amax) amax = A[i];
console.log('max accumulation', amax);

// look-ahead flow vectors (k steps downstream) -> smooth, convergent
const LA = 5;
const vx = new Float32Array(N), vy = new Float32Array(N), slope = new Float32Array(N);
for (let i = 0; i < N; i++) {
  if (!DOM[i]) continue;
  const x = i % W, y = (i / W) | 0;
  let j = i, steps = 0, ex = x, ey = y;
  for (; steps < LA; steps++) {
    if (down[j] < 0) { // exits: extrapolate along last dir
      ex += DX[dir[j]] * (LA - steps); ey += DY[dir[j]] * (LA - steps); break;
    }
    j = down[j]; ex = j % W; ey = (j / W) | 0;
  }
  let dx = ex - x, dy = ey - y; const l = Math.hypot(dx, dy) || 1;
  vx[i] = dx / l; vy[i] = dy / l;
  slope[i] = Math.max(0, (E[i] - E[j]) / (l * 60)); // m/m along path (raw DEM)
}
// slight smoothing of vectors (keeps rivulets fluid between cells)
const svx = blur(vx, W, H, 1, 1), svy = blur(vy, W, H, 1, 1);

// channel potential (blurred log accumulation) for attraction
const LA2 = new Float32Array(N);
for (let i = 0; i < N; i++) LA2[i] = DOM[i] ? Math.log(A[i] + 1) / Math.log(amax + 1) : 0;
const pot = blur(LA2, W, H, 2, 2);

// ---- write textures (RGB, alpha 255) ----
const flow = new Uint8ClampedArray(N * 4), terr = new Uint8ClampedArray(N * 4);
for (let i = 0; i < N; i++) {
  let ux = svx[i], uy = svy[i]; const l = Math.hypot(ux, uy) || 1;
  if (!DOM[i]) { ux = 0; uy = 0; } else { ux /= l; uy /= l; }
  flow[i * 4] = Math.round(127.5 + ux * 127);
  flow[i * 4 + 1] = Math.round(127.5 + uy * 127);
  flow[i * 4 + 2] = Math.round(LA2[i] * 255);
  flow[i * 4 + 3] = 255;
  const dm = Math.round(E[i] * 10);
  terr[i * 4] = dm >> 8; terr[i * 4 + 1] = dm & 255;
  // B: bit7 = inside territory (inset), bits0..6 = slope (0..1.27)
  terr[i * 4 + 2] = (IN[i] ? 128 : 0) | Math.min(127, Math.round(slope[i] * 100));
  terr[i * 4 + 3] = 255;
}
// pot goes into a 3rd small texture? pack in flow alpha is unsafe -> separate R channel image
const potI = new Uint8ClampedArray(N * 4);
for (let i = 0; i < N; i++) { const v = Math.round(pot[i] * 255); potI[i * 4] = v; potI[i * 4 + 1] = DOM[i] * 255; potI[i * 4 + 2] = Math.min(255, Math.round(slope[i] * 200)); potI[i * 4 + 3] = 255; }
savePng(`${SCR}/flow.png`, W, H, flow);
savePng(`${SCR}/terr.png`, W, H, terr);
savePng(`${SCR}/pot.png`, W, H, potI);
for (const f of ['flow', 'pot']) execFileSync('cwebp', ['-quiet', '-lossless', '-exact', '-z', '6', `${SCR}/${f}.png`, '-o', `${OUT}/${f}.webp`]);
// altitudes of the places (for the village cards), sampled from the DEM where the gazetteer has none
{
  const pl = JSON.parse(fs.readFileSync('public/data/places.geojson', 'utf8')).features;
  const alt = {};
  for (const f of pl) {
    const [gx, gy] = lngLatToZ11(...f.geometry.coordinates);
    const x = Math.round(gx - x0), y = Math.round(gy - y0);
    const e = x >= 0 && y >= 0 && x < W && y < H ? E[y * W + x] : 0;
    alt[f.properties.name] = f.properties.altitude ?? Math.round(e / 5) * 5;
  }
  fs.writeFileSync(`${OUT}/alt.json`, JSON.stringify(alt));
}
fs.writeFileSync(`${OUT}/meta.json`, JSON.stringify({ x0, y0, W, H, tx0: 1032, ty0: 755, z: 11, amax }));

// raw arrays for the painter
fs.writeFileSync(`${SCR}/hydro.bin`, Buffer.concat([
  Buffer.from(new Float32Array(E).buffer), Buffer.from(new Float32Array(LA2).buffer),
  Buffer.from(IN.buffer), Buffer.from(DOM.buffer)]));

// river polylines (for the painter): cells with accumulation >= AMIN
const AMIN = 120;
const ups = new Int32Array(N);
for (let i = 0; i < N; i++) if (A[i] >= AMIN && down[i] >= 0 && A[down[i]] >= AMIN) ups[down[i]]++;
const vis = new Uint8Array(N); const rivers = [];
const srcs = order.filter((i) => A[i] >= AMIN && ups[i] === 0);
for (const s0 of srcs) {
  const line = []; let j = s0;
  for (;;) {
    line.push([(j % W) + 0.5, ((j / W) | 0) + 0.5, A[j]]);
    if (vis[j]) break; vis[j] = 1;
    const d = down[j];
    if (d < 0) { const x = j % W, y = (j / W) | 0; line.push([x + DX[dir[j]] * 3 + 0.5, y + DY[dir[j]] * 3 + 0.5, A[j]]); break; }
    j = d;
  }
  if (line.length > 2) rivers.push(line);
}
fs.writeFileSync(`${SCR}/rivers.json`, JSON.stringify(rivers));
console.log('river lines', rivers.length);

// preview: hillshade + rivers
const prev = new Uint8ClampedArray(N * 4);
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
  const i = y * W + x;
  const gx = (E[i + 1] - E[i - 1]) / 120, gy = (E[i + W] - E[i - W]) / 120;
  const sh = Math.max(0, Math.min(1, 0.6 + (-gx * 0.7 - gy * 0.7) * 0.9));
  let r = 200 * sh, g = 205 * sh, b = 190 * sh;
  const a = LA2[i];
  if (a > 0.45) { const t = Math.min(1, (a - 0.45) * 4); r = r * (1 - t) + 30 * t; g = g * (1 - t) + 90 * t; b = b * (1 - t) + 230 * t; }
  if (!DOM[i]) { r = g = b = 40; }
  prev[i * 4] = r; prev[i * 4 + 1] = g; prev[i * 4 + 2] = b; prev[i * 4 + 3] = 255;
}
savePng(`${SCR}/hydro-prev.png`, W, H, prev);
console.log('ok');
