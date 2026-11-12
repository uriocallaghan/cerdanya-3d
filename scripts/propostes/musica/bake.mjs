// «Caixa de música» offline bake.
// Run from the repo root:  node scripts/propostes/musica/bake.mjs [debugDir]
// Writes public/propostes/musica/data/{height.bin, paint.webp, scene.json}
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createCanvas } from '@napi-rs/canvas';
import { PUB, OUT, CX11, CY11, R11, lngLatToUV, lngToPx, latToPx, mosaic, demFromMosaic, rng, makeNoise } from './common.mjs';
import { buildHeights, heightAt } from './heights.mjs';

const DBG = process.argv[2];
fs.mkdirSync(OUT, { recursive: true });
const t0 = Date.now();
const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a);

const F = await buildHeights();
log('heights');

// ---------- 1. height.bin (mesh source) ----------
const HN = 256, HEXT = 1.02; // grid covers [-HEXT, HEXT]^2 in disk coords
{
  const buf = new Uint16Array(HN * HN);
  for (let j = 0; j < HN; j++) for (let i = 0; i < HN; i++) {
    const u = -HEXT + (2 * HEXT * i) / (HN - 1), v = -HEXT + (2 * HEXT * j) / (HN - 1);
    // light smoothing: average a 3x3 neighbourhood of ~1.5 px
    let s = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += heightAt(F, u + dx * 0.004, v + dy * 0.004);
    buf[j * HN + i] = Math.round(s / 9);
  }
  fs.writeFileSync(path.join(OUT, 'height.bin'), Buffer.from(buf.buffer));
}
log('height.bin');

// ---------- 2. side mask (ICGC vs IGN imagery) from municipality sectors ----------
const munis = JSON.parse(fs.readFileSync(path.join(PUB, 'data/municipalities.geojson'), 'utf8'));
const TS = 2048; // paint texture size; covers [-1,1]^2
const K = TS / 1024; // scale for texel-based constants
function rasterSide() {
  const cv = createCanvas(TS, TS), ctx = cv.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, TS, TS);
  for (const f of munis.features) {
    ctx.fillStyle = f.properties.sector === 'alta' ? '#fff' : '#000';
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    ctx.beginPath();
    for (const poly of polys) for (const ring of poly) ring.forEach(([lng, lat], k) => {
      const [u, v] = lngLatToUV(lng, lat);
      const x = ((u + 1) / 2) * TS, y = ((v + 1) / 2) * TS;
      k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.fill('evenodd');
  }
  const d = ctx.getImageData(0, 0, TS, TS).data, m = new Uint8Array(TS * TS);
  for (let i = 0; i < m.length; i++) m[i] = d[i * 4] > 127 ? 1 : 0;
  return m;
}
const side = rasterSide();

// ---------- 3. per-texel attributes ----------
const ortho = await mosaic('imagery', 12);
log('ortho');
const N2 = TS * TS;
const A = {
  h: new Float32Array(N2), slope: new Float32Array(N2), inside: new Uint8Array(N2),
  L: new Float32Array(N2), G: new Float32Array(N2), B: new Float32Array(N2), a: new Uint8Array(N2),
  gx: new Float32Array(N2), gy: new Float32Array(N2), curv: new Float32Array(N2),
};
const PX = (2 * R11) / TS; // z11 px per texel
for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
  const i = y * TS + x;
  const u = (x + 0.5) / TS * 2 - 1, v = (y + 0.5) / TS * 2 - 1;
  A.h[i] = heightAt(F, u, v);
  const gxp = CX11 + u * R11 - F.x0, gyp = CY11 + v * R11 - F.y0;
  const fi = Math.round(gyp) * F.w + Math.round(gxp);
  A.inside[i] = F.inside[fi] || 0;
  // ortho sample (z12 = 2x)
  const ox = Math.round((CX11 + u * R11) * 2 - ortho.x0), oy = Math.round((CY11 + v * R11) * 2 - ortho.y0);
  if (ox >= 0 && oy >= 0 && ox < ortho.w && oy < ortho.h) {
    const k = (oy * ortho.w + ox) * 4;
    const r = ortho.data[k], g = ortho.data[k + 1], b = ortho.data[k + 2];
    A.a[i] = ortho.data[k + 3];
    A.L[i] = 0.3 * r + 0.55 * g + 0.15 * b; A.G[i] = g - (r + b) / 2; A.B[i] = b - r;
  }
}
const M = 56.4; // metres per z11 px
const G3 = 3 * K;
for (let y = G3; y < TS - G3; y++) for (let x = G3; x < TS - G3; x++) {
  const i = y * TS + x;
  const dx = (A.h[i + G3] - A.h[i - G3]) / (2 * G3 * PX * M), dy = (A.h[i + G3 * TS] - A.h[i - G3 * TS]) / (2 * G3 * PX * M);
  A.gx[i] = dx; A.gy[i] = dy; A.slope[i] = Math.hypot(dx, dy);
}
// curvature at a broad scale (valley < 0 < ridge)
{
  const r = 6 * K;
  for (let y = r; y < TS - r; y++) for (let x = r; x < TS - r; x++) {
    const i = y * TS + x;
    const m = (A.h[i - r] + A.h[i + r] + A.h[i - r * TS] + A.h[i + r * TS] + A.h[i - r - r * TS] + A.h[i + r + r * TS] + A.h[i + r - r * TS] + A.h[i - r + r * TS]) / 8;
    A.curv[i] = A.h[i] - m;
  }
}
// per-side rank normalisation of luminance and greenness
function rankNorm(arr) {
  const out = new Float32Array(N2);
  for (const s of [0, 1]) {
    const vals = [];
    for (let i = 0; i < N2; i++) if (A.a[i] > 200 && A.inside[i] && side[i] === s) vals.push(arr[i]);
    vals.sort((a, b) => a - b);
    const q = (t) => vals[Math.floor(t * (vals.length - 1))];
    const Q = Array.from({ length: 101 }, (_, k) => q(k / 100));
    for (let i = 0; i < N2; i++) {
      if (side[i] !== s) continue;
      const val = arr[i]; let lo = 0, hi = 100;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (Q[mid] <= val) lo = mid; else hi = mid; }
      out[i] = lo / 100;
    }
  }
  return out;
}
const Lr = rankNorm(A.L), Gr = rankNorm(A.G);
log('attributes');

// ---------- 4. rivers by D8 flow accumulation on the z11 field ----------
function flow() {
  const { w, h, HF } = F;
  const Z = new Float32Array(HF);
  // priority-flood fill (simple binary heap)
  const done = new Uint8Array(w * h);
  const heap = []; const push = (i) => { heap.push(i); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (Z[heap[p]] <= Z[heap[c]]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let c = 0; for (;;) { const a = 2 * c + 1, b = a + 1; let m = c; if (a < heap.length && Z[heap[a]] < Z[heap[m]]) m = a; if (b < heap.length && Z[heap[b]] < Z[heap[m]]) m = b; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return t; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!F.inside[i] || x === 0 || y === 0 || x === w - 1 || y === h - 1) { done[i] = 1; push(i); }
  }
  const order = [];
  while (heap.length) {
    const i = pop(); order.push(i);
    const x = i % w, y = (i / w) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue; const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const j = yy * w + xx;
      if (done[j]) continue; done[j] = 1; if (Z[j] <= Z[i]) Z[j] = Z[i] + 1e-3; push(j);
    }
  }
  const acc = new Float32Array(w * h).fill(1), down = new Int32Array(w * h).fill(-1);
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k], x = i % w, y = (i / w) | 0; let best = -1, bd = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue; const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const j = yy * w + xx;
      const d = (Z[i] - Z[j]) / (dx && dy ? 1.414 : 1); if (d > bd) { bd = d; best = j; }
    }
    down[i] = best; if (best >= 0) acc[best] += acc[i];
  }
  return { acc, down };
}
const FL = flow();
log('flow');
// trace river polylines (in disk coords) for cells with acc > T, inside the disk
function riverLines(T) {
  const { w } = F; const seen = new Uint8Array(FL.acc.length); const lines = [];
  const idx = [];
  for (let i = 0; i < FL.acc.length; i++) if (FL.acc[i] > T) idx.push(i);
  idx.sort((a, b) => FL.acc[a] - FL.acc[b]); // start from sources
  for (const s of idx) {
    if (seen[s]) continue;
    const pts = []; let i = s;
    while (i >= 0) {
      const x = i % w, y = (i / w) | 0;
      const u = (x + F.x0 - CX11) / R11, v = (y + F.y0 - CY11) / R11;
      pts.push([u, v, FL.acc[i]]);
      if (seen[i] || !F.inside[i]) break; seen[i] = 1; i = FL.down[i];
      if (Math.hypot(u, v) > 1.0) break;
    }
    if (pts.length > 3) lines.push(pts);
  }
  return lines;
}
const rivers = riverLines(2500).filter((l) => l.some(([u, v]) => {
  const x = Math.round((u + 1) / 2 * TS), y = Math.round((v + 1) / 2 * TS);
  return x >= 0 && y >= 0 && x < TS && y < TS && A.inside[y * TS + x];
}));
log('rivers', rivers.length);

// ---------- 5. classes & base colour ----------
const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const C = {
  plainSun: hex('#b4d65e'), meadow: hex('#86c452'), fresh: hex('#5aab52'), alp: hex('#9cc760'), alpDry: hex('#c2c070'),
  rock: hex('#a2988f'), rockDark: hex('#857c90'), snow: hex('#f5f7ff'), forest: hex('#2c654d'), forestDeep: hex('#1f5546'),
  fieldA: hex('#cfdc7c'), fieldB: hex('#e5d283'), fieldC: hex('#9fcb5f'), fieldD: hex('#d8b980'), fieldE: hex('#7fbb58'), fieldF: hex('#bfd773'),
  village: hex('#d8c8a4'),
};
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const NZ = makeNoise(11);
const forest = new Float32Array(N2), field = new Uint8Array(N2), water = new Uint8Array(N2);
const base = new Float32Array(N2 * 3);

// field parcels: irregular rectangles in strips along the valley axis (NE–SW),
// coloured from the real ortho brightness inside each parcel
const R = rng(3);
const CA = Math.cos(-0.58), SA = Math.sin(-0.58);
const stripEdges = [-2000 * K]; while (stripEdges[stripEdges.length - 1] < 2000 * K) stripEdges.push(stripEdges[stripEdges.length - 1] + (7 + R() * 16) * K);
const segEdges = stripEdges.map((_, si) => { const r2 = rng(1000 + si); const e = [(-2000 + r2() * 30) * K]; while (e[e.length - 1] < 2600 * K) e.push(e[e.length - 1] + (14 + r2() * 40) * K); return e; });
const bsearch = (arr, v) => { let lo = 0, hi = arr.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (arr[m] <= v) lo = m; else hi = m; } return lo; };
function nearestParcel(x, y) {
  const a = x * CA + y * SA, b = -x * SA + y * CA;
  const si = bsearch(stripEdges, b);
  const se = segEdges[si]; const ap = a + (si % 37) * 13.7 * K;
  const gi = bsearch(se, ap);
  const e = Math.min(b - stripEdges[si], stripEdges[si + 1] - b, ap - se[gi], se[gi + 1] - ap);
  return [(si * 977 + gi * 131) % 9000, e];
}
const parcels = Array.from({ length: 9000 }, () => [0, 0, R()]);
const pSum = new Float32Array(parcels.length), pN = new Float32Array(parcels.length), pG = new Float32Array(parcels.length);
const parcelOf = new Int32Array(N2), edge = new Float32Array(N2);
for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
  const i = y * TS + x; const [k, e] = nearestParcel(x, y); parcelOf[i] = k; edge[i] = e;
  if (A.a[i] > 200) { pSum[k] += Lr[i]; pG[k] += Gr[i]; pN[k]++; }
}
const fieldPal = [C.fieldE, C.fieldC, C.fieldF, C.fieldA, C.fieldB, C.fieldD];

for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
  const i = y * TS + x, h = A.h[i], s = A.slope[i];
  const u = (x + 0.5) / TS * 2 - 1, v = (y + 0.5) / TS * 2 - 1;
  const n1 = NZ.fbm(x / (40 * K), y / (40 * K)), n2 = NZ.fbm(x / (9 * K) + 50, y / (9 * K));
  const ins = A.inside[i] && A.a[i] > 200;
  // forest probability
  let fp;
  if (ins) fp = ss(0.42, 0.22, Lr[i] + (n2 - 0.5) * 0.12) * (1 - ss(2150, 2400, h + n1 * 150));
  else fp = ss(0.36, 0.52, n1 + (s * 0.25)) * (1 - ss(2000, 2300, h + n1 * 200)) * ss(1150, 1400, h);
  // keep the open plain mostly open
  fp *= ss(1080, 1300, h + (n1 - 0.5) * 260) * 0.75 + 0.25;
  forest[i] = fp;
  // meadow colour by elevation
  let c = mix(C.plainSun, C.meadow, ss(1150, 1500, h + (n1 - 0.5) * 200));
  c = mix(c, C.fresh, ss(1500, 1900, h + (n1 - 0.5) * 200) * 0.7);
  c = mix(c, mix(C.alp, C.alpDry, n2), ss(1950, 2250, h + (n1 - 0.5) * 220));
  const rockT = ss(2350, 2650, h + (n1 - 0.5) * 240) * ss(0.3, 0.7, s + n2 * 0.25) + ss(1.0, 1.4, s) * 0.5;
  c = mix(c, mix(C.rock, C.rockDark, ss(0.6, 1.0, s)), Math.min(1, rockT));
  // snow on the highest, north-facing shoulders
  const north = -A.gy[i] / (s + 1e-3); // gy>0 means rising southward: north-facing when terrain falls to north
  const snowT = (A.inside[i] ? 1 : 0) * ss(2700, 2860, h + north * 120 + (n2 - 0.5) * 160) * (1 - ss(0.9, 1.3, s));
  c = mix(c, C.snow, snowT);
  // patchwork fields on the plain
  const plain = ss(1330, 1220, h + (n1 - 0.5) * 120) * ss(0.16, 0.07, s);
  if (plain > 0.02) {
    const k = parcelOf[i];
    const val = pN[k] ? pSum[k] / pN[k] : 0.5, gr = pN[k] ? pG[k] / pN[k] : 0.5;
    const idx = Math.max(0, Math.min(5, Math.floor((val * 0.7 + (1 - gr) * 0.3) * 6 + (parcels[k][2] - 0.5) * 1.5)));
    let fc = fieldPal[idx];
    fc = mix(fc, [fc[0] * 1.06, fc[1] * 1.06, fc[2] * 1.02], ss(0.5, 0.9, NZ.n(x / (3 * K), y / (3 * K))) * 0.4);
    // hedgerow seams between parcels
    const hedge = ss(1.3 * K, 0.3 * K, edge[i]);
    fc = mix(fc, [70, 120, 70], hedge * 0.75);
    c = mix(c, fc, plain);
    field[i] = plain > 0.5 ? 1 : 0;
    forest[i] *= 1 - plain * 0.85;
    if (hedge > 0.5 && plain > 0.5 && R() < 0.05) forest[i] = Math.max(forest[i], 0.55); // trees in hedges
  }
  // forest floor colour
  c = mix(c, mix(C.forest, C.forestDeep, n2), ss(0.25, 0.7, forest[i]) * 0.92);
  // water: dark, flat, bluish in the ortho
  if (ins && A.L[i] < 70 && s < 0.05 && A.B[i] > -8 && h > 1150) water[i] = 1;
  // broad curvature shading: valleys cool, ridges warm & light
  const cv = Math.max(-1, Math.min(1, A.curv[i] / 120));
  if (cv < 0) c = mix(c, [c[0] * 0.78, c[1] * 0.86, c[2] * 1.02], -cv * 0.55);
  else c = mix(c, [Math.min(255, c[0] * 1.08 + 10), Math.min(255, c[1] * 1.05 + 8), c[2] * 0.97], cv * 0.5);
  base[i * 3] = c[0]; base[i * 3 + 1] = c[1]; base[i * 3 + 2] = c[2];
}
log('classes');

// ---------- 6. paint with brush strokes ----------
const S = 2; // paint at 2x then downsample? keep 1x but with sub-pixel strokes
const cv = createCanvas(TS, TS), ctx = cv.getContext('2d');
{
  const id = ctx.createImageData(TS, TS);
  for (let i = 0; i < N2; i++) { id.data[i * 4] = base[i * 3]; id.data[i * 4 + 1] = base[i * 3 + 1]; id.data[i * 4 + 2] = base[i * 3 + 2]; id.data[i * 4 + 3] = 255; }
  ctx.putImageData(id, 0, 0);
}
const rs = rng(19);
const col = (r, g, b, a) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
function stroke(x, y, len, wid, ang, c, a) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  ctx.fillStyle = col(c[0], c[1], c[2], a);
  ctx.beginPath(); ctx.ellipse(0, 0, len, wid, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
}
for (let k = 0; k < 170000 * K * K; k++) {
  const x = rs() * TS, y = rs() * TS, i = (y | 0) * TS + (x | 0);
  const f = forest[i];
  let ang = Math.atan2(A.gy[i], A.gx[i]) + Math.PI / 2; // along contours
  if (field[i]) ang = -0.58 + (rs() - 0.5) * 0.2;
  const j = (rs() - 0.5) * 22, jl = 1 + (rs() - 0.5) * 0.12;
  const c = [base[i * 3] * jl + j * 0.6, base[i * 3 + 1] * jl + j, base[i * 3 + 2] * jl + j * 0.3];
  if (f > 0.5) { stroke(x, y, (1.6 + rs() * 1.6) * K, (1.2 + rs()) * K, rs() * 3, c, 0.55); continue; }
  stroke(x, y, (2.2 + rs() * 3.5) * K, (0.8 + rs() * 0.9) * K, ang + (rs() - 0.5) * 0.4, c, 0.42);
}
// sunny highlights on meadows: tiny warm dabs
for (let k = 0; k < 26000 * K * K; k++) {
  const x = rs() * TS, y = rs() * TS, i = (y | 0) * TS + (x | 0);
  if (forest[i] > 0.4 || A.h[i] > 2300) continue;
  stroke(x, y, (1.4 + rs() * 1.5) * K, 0.6 * K, Math.atan2(A.gy[i], A.gx[i]) + Math.PI / 2, [235, 240, 160], 0.18);
}
log('strokes');

// lakes: open the raw mask (erode twice, dilate twice) to drop specks
{
  const er = (m) => { const o = new Uint8Array(N2); for (let y = 1; y < TS - 1; y++) for (let x = 1; x < TS - 1; x++) { const i = y * TS + x; o[i] = m[i] & m[i - 1] & m[i + 1] & m[i - TS] & m[i + TS]; } return o; };
  const di = (m) => { const o = new Uint8Array(N2); for (let y = 1; y < TS - 1; y++) for (let x = 1; x < TS - 1; x++) { const i = y * TS + x; o[i] = m[i] | m[i - 1] | m[i + 1] | m[i - TS] | m[i + TS]; } return o; };
  water.set(di(di(di(er(er(er(water)))))));
}
{
  const id = ctx.getImageData(0, 0, TS, TS);
  for (let y = 1; y < TS - 1; y++) for (let x = 1; x < TS - 1; x++) {
    const i = y * TS + x; if (!water[i]) continue;
    const nb = water[i - 1] + water[i + 1] + water[i - TS] + water[i + TS];
    if (nb < 2) continue;
    const e = nb < 4 ? 1 : 0;
    const c = e ? [205, 232, 240] : mix([86, 160, 214], [60, 128, 196], NZ.n(x / 4, y / 4));
    id.data[i * 4] = c[0]; id.data[i * 4 + 1] = c[1]; id.data[i * 4 + 2] = c[2];
  }
  ctx.putImageData(id, 0, 0);
}
// rivers: smooth polylines, pale banks then blue core
const toPx = ([u, v]) => [(u + 1) / 2 * TS, (v + 1) / 2 * TS];
function smoothLine(pts) {
  const out = pts.map(toPx);
  for (let it = 0; it < 6; it++) for (let k = 1; k < out.length - 1; k++) {
    out[k] = [(out[k - 1][0] + 2 * out[k][0] + out[k + 1][0]) / 4, (out[k - 1][1] + 2 * out[k][1] + out[k + 1][1]) / 4];
  }
  return out;
}
ctx.lineCap = 'round'; ctx.lineJoin = 'round';
for (const pass of [0, 1, 2]) for (const l of rivers) {
  const p = smoothLine(l);
  for (let k = 1; k < p.length; k++) {
    const acc = l[k][2]; const w = Math.min(3.4, 0.5 + Math.log10(acc / 2500) * 1.25) * K;
    ctx.strokeStyle = pass === 0 ? 'rgba(232,236,196,0.75)' : pass === 1 ? 'rgba(78,150,205,0.95)' : 'rgba(170,215,240,0.6)';
    ctx.lineWidth = pass === 0 ? w + 1.6 * K : pass === 1 ? w : w * 0.35;
    ctx.beginPath(); ctx.moveTo(p[k - 1][0], p[k - 1][1]); ctx.lineTo(p[k][0], p[k][1]); ctx.stroke();
  }
}
log('rivers drawn');

// ---------- 7. scene: villages, trees, flocks, train path, mill, hut ----------
const places = JSON.parse(fs.readFileSync(path.join(PUB, 'data/places.geojson'), 'utf8')).features;
const villages = [];
for (const f of places) {
  const p = f.properties; const [lng, lat] = f.geometry.coordinates;
  const [u, v] = lngLatToUV(lng, lat);
  if (Math.hypot(u, v) > 0.97) continue;
  const h = heightAt(F, u, v);
  villages.push({ name: p.name, u: +u.toFixed(4), v: +v.toFixed(4), pr: p.priority, alt: p.altitude ?? Math.round(h / 5) * 5, altSampled: p.altitude == null, kind: p.kind, muni: p.municipality, desc: p.description });
}
// village grounds: soften colour under houses
for (const vl of villages) {
  const [x, y] = toPx([vl.u, vl.v]); const r = [0, 3, 5, 7, 10][vl.pr] * K;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, 'rgba(222,206,160,0.85)'); g.addColorStop(1, 'rgba(222,206,160,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}
// little yellow train line (Latour-de-Carol → Bourg-Madame → Sallagosa → Font-romeu → Montlluís)
const byName = Object.fromEntries(villages.map((v) => [v.name, v]));
const trainStops = ['la Tor de Querol', 'Enveig', 'Ur', "la Guingueta d'Ix", 'Santa Llocaia', 'Er', 'Sallagosa', 'Font-romeu', 'Bolquera', 'Montlluís'];
let trainCtl = trainStops.map((n) => byName[n]).filter(Boolean).map((v) => [v.u, v.v]);
// Catmull-Rom densify
function catmull(P, n = 10) {
  const out = [];
  for (let k = 0; k < P.length - 1; k++) {
    const p0 = P[Math.max(0, k - 1)], p1 = P[k], p2 = P[k + 1], p3 = P[Math.min(P.length - 1, k + 2)];
    for (let s = 0; s < n; s++) {
      const t = s / n, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((d) => 0.5 * (2 * p1[d] + (-p0[d] + p2[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2 + (-p0[d] + 3 * p1[d] - 3 * p2[d] + p3[d]) * t3)));
    }
  }
  out.push(P[P.length - 1]);
  return out;
}
const trainPath = catmull(trainCtl, 12).map(([u, v]) => [+u.toFixed(4), +v.toFixed(4)]);
ctx.strokeStyle = 'rgba(120,96,70,0.8)'; ctx.lineWidth = 1.6 * K; ctx.setLineDash([]);
ctx.beginPath(); trainPath.forEach((p, k) => { const [x, y] = toPx(p); k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
ctx.strokeStyle = 'rgba(240,226,190,0.6)'; ctx.lineWidth = 0.5 * K;
ctx.beginPath(); trainPath.forEach((p, k) => { const [x, y] = toPx(p); k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();

// trees: jittered grid over forest
const trees = [];
const rt = rng(5); const SP = 9 * K;
for (let gy = 0; gy < TS; gy += SP) for (let gx = 0; gx < TS; gx += SP) {
  for (let rep = 0; rep < 2; rep++) {
    const x = gx + rt() * SP, y = gy + rt() * SP, i = (y | 0) * TS + (x | 0);
    const u = x / TS * 2 - 1, v = y / TS * 2 - 1;
    if (Math.hypot(u, v) > 0.955) continue;
    const f = forest[i];
    if (f < 0.45 || rt() > (f - 0.35) * 1.4) continue;
    if (water[i]) continue;
    let near = false; for (const vl of villages) if (Math.hypot(vl.u - u, vl.v - v) < [0, 0.008, 0.014, 0.02, 0.03][vl.pr]) { near = true; break; }
    if (near) continue;
    trees.push(+u.toFixed(4), +v.toFixed(4), +(0.75 + rt() * 0.5).toFixed(2));
  }
}
log('trees', trees.length / 3);
// flocks (sheep) on open mid/high pastures, cows on the plain near villages
function findSpots(test, n, minDist, seed) {
  const r = rng(seed); const out = [];
  for (let k = 0; k < 40000 && out.length < n; k++) {
    const u = r() * 1.8 - 0.9, v = r() * 1.8 - 0.9; if (Math.hypot(u, v) > 0.88) continue;
    const x = ((u + 1) / 2 * TS) | 0, y = ((v + 1) / 2 * TS) | 0, i = y * TS + x;
    if (!test(i)) continue;
    if (out.some((o) => Math.hypot(o[0] - u, o[1] - v) < minDist)) continue;
    out.push([+u.toFixed(4), +v.toFixed(4)]);
  }
  return out;
}
const flocks = findSpots((i) => A.inside[i] && forest[i] < 0.15 && A.h[i] > 1500 && A.h[i] < 2250 && A.slope[i] < 0.35 && !water[i], 9, 0.22, 8);
const cows = findSpots((i) => A.inside[i] && forest[i] < 0.15 && field[i] && A.slope[i] < 0.1, 7, 0.18, 9);
// mill on the Segre: the river cell with large accumulation closest to a chosen point near Isòvol/All
function riverNear(u0, v0, minAcc) {
  let best = null, bd = 1e9;
  for (const l of rivers) for (const [u, v, acc] of l) if (acc > minAcc) { const d = Math.hypot(u - u0, v - v0); if (d < bd) { bd = d; best = [u, v]; } }
  return best;
}
const mill = riverNear(...lngLatToUV(1.86, 42.398), 20000);
const millDir = (() => { // river direction at mill
  for (const l of rivers) for (let k = 1; k < l.length - 1; k++) if (l[k][0] === mill[0] && l[k][1] === mill[1]) return Math.atan2(l[k + 1][1] - l[k - 1][1], l[k + 1][0] - l[k - 1][0]);
  return 0;
})();
const hut = findSpots((i) => A.inside[i] && forest[i] < 0.1 && A.h[i] > 1800 && A.h[i] < 2100 && A.slope[i] < 0.2, 1, 0, 21)[0];

// the plain's field pattern on a ring around Puigcerdà (drives the accompaniment):
// for each of the 96 steps of the tune, mean brightness and number of parcel/hedge crossings
const fieldRing = [], fieldEdges = [];
for (let k = 0; k < 96; k++) {
  let sum = 0, n = 0, edges = 0, prev = -1;
  for (let j = 0; j < 16; j++) {
    const a = Math.PI / 2 + (2 * Math.PI * (k + j / 16)) / 96;
    const u = 0.04 + 0.2 * Math.cos(a), v = 0.03 + 0.2 * Math.sin(a);
    const x = Math.round((u + 1) / 2 * TS), y = Math.round((v + 1) / 2 * TS), i = y * TS + x;
    sum += Lr[i]; n++;
    const id = field[i] ? parcelOf[i] : (forest[i] > 0.5 ? -2 : -3);
    if (prev !== -1 && id !== prev) edges++;
    prev = id;
  }
  fieldRing.push(+(sum / n).toFixed(3)); fieldEdges.push(edges);
}
const scene = {
  fieldRing, fieldEdges,
  center: [1.915, 42.447], radiusKm: +(R11 * 56.4 / 1000).toFixed(2), hn: HN, hext: HEXT,
  villages, trees, flocks, cows, trainPath, mill: [...mill, +millDir.toFixed(3)], hut,
  rivers: rivers.filter((l) => l[l.length - 1][2] > 15000).map((l) => l.filter((_, k) => k % 3 === 0).map(([u, v, a]) => [+u.toFixed(4), +v.toFixed(4), Math.round(a)])),
};
fs.writeFileSync(path.join(OUT, 'scene.json'), JSON.stringify(scene));

// ---------- 8. write texture ----------
const png = path.join(DBG || OUT, 'paint.png');
fs.writeFileSync(png, cv.toBuffer('image/png'));
execFileSync('cwebp', ['-q', '86', '-m', '6', '-quiet', png, '-o', path.join(OUT, 'paint.webp')]);
if (!DBG) fs.unlinkSync(png);
log('done', fs.statSync(path.join(OUT, 'paint.webp')).size, fs.statSync(path.join(OUT, 'scene.json')).size);
