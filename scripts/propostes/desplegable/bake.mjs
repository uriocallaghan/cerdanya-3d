// Bakes the small data files the pop-up book needs, from the repo's own tiles:
//   data/terrain.webp  half-resolution DEM of the territory (R,G = metres/2 as 16 bit, B = inside mask), lossless
//   data/ortho.webp    half-resolution orthophoto, only used as information (forest / field / rock)
//   data/book.json     skyline profiles of the east–west bands, rivers from flow accumulation, places
// usage: node scripts/propostes/desplegable/bake.mjs [debugDir]
import sharp from 'sharp';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const pub = path.join(root, 'public');
const out = path.join(pub, 'propostes/desplegable/data');
const dbg = process.argv[2];
await mkdir(out, { recursive: true });

const Z = 11, X0 = 1032, X1 = 1036, Y0 = 755, Y1 = 758, T = 256;
const MW = (X1 - X0 + 1) * T, MH = (Y1 - Y0 + 1) * T;
const B = { w: 1.55, s: 42.25, e: 2.19, n: 42.65 };
const n2 = 2 ** Z;
const lngToPx = (lng) => ((lng + 180) / 360) * n2 * T - X0 * T;
const latToPx = (lat) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n2 * T - Y0 * T; };

async function mosaic(kind, channels) {
  const buf = new Uint8Array(MW * MH * channels);
  for (let ty = Y0; ty <= Y1; ty++) for (let tx = X0; tx <= X1; tx++) {
    const f = path.join(pub, `tiles/v2/${kind}/${Z}/${tx}/${ty}.webp`);
    let raw;
    try { raw = await sharp(f).ensureAlpha().raw().toBuffer(); } catch { continue; }
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      const s = (y * T + x) * 4, d = ((ty - Y0) * T + y) * MW * channels + ((tx - X0) * T + x) * channels;
      for (let c = 0; c < channels; c++) buf[d + c] = raw[s + c];
    }
  }
  return buf;
}
const demRaw = await mosaic('dem', 3), insRaw = await mosaic('inset', 3), ortRaw = await mosaic('imagery', 4);

// crop to the territory bounds (+ a 2 px rim)
const cx0 = Math.floor(lngToPx(B.w)) - 2, cx1 = Math.ceil(lngToPx(B.e)) + 2;
const cy0 = Math.floor(latToPx(B.n)) - 2, cy1 = Math.ceil(latToPx(B.s)) + 2;
const W = cx1 - cx0, H = cy1 - cy0;
const elev = new Float32Array(W * H), inside = new Uint8Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const s = ((y + cy0) * MW + x + cx0) * 3;
  elev[y * W + x] = demRaw[s] * 256 + demRaw[s + 1] + demRaw[s + 2] / 256 - 32768;
  inside[y * W + x] = insRaw[s] * 256 + insRaw[s + 1] - 32768 > 100 ? 1 : 0;
}
console.log('crop', W, H, 'px; origin', cx0, cy0);
// small no-data holes inside the territory: reach the true outside by flood fill, inpaint what is left
{
  const outside = new Uint8Array(W * H), st = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x === 0 || y === 0 || x === W - 1 || y === H - 1) && elev[y * W + x] < 100) { outside[y * W + x] = 1; st.push(y * W + x); }
  while (st.length) { const i = st.pop(), x = i % W, y = (i / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const j = ny * W + nx; if (!outside[j] && elev[j] < 100) { outside[j] = 1; st.push(j); } } }
  let holes = 0;
  for (let pass = 0; pass < 40; pass++) for (let i = 0; i < W * H; i++) if (elev[i] < 100 && !outside[i]) {
    let s = 0, n = 0; for (const d of [-1, 1, -W, W]) if (elev[i + d] >= 100) { s += elev[i + d]; n++; }
    if (n) { elev[i] = s / n; holes++; }
  }
  // the inset mask: fill its holes the same way (inside = not reachable from outside through non-inside cells)
  const out2 = new Uint8Array(W * H); const st2 = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x === 0 || y === 0 || x === W - 1 || y === H - 1) && !inside[y * W + x]) { out2[y * W + x] = 1; st2.push(y * W + x); }
  while (st2.length) { const i = st2.pop(), x = i % W, y = (i / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const j = ny * W + nx; if (!out2[j] && !inside[j]) { out2[j] = 1; st2.push(j); } } }
  for (let i = 0; i < W * H; i++) if (!out2[i] && elev[i] >= 100) inside[i] = 1;
  console.log('inpainted hole cells', holes);
}
// page coordinates: x in [-5, 5] west→east, z north→south, same scale
const U = 10 / W, ZH = H * U;
const toPage = (lng, lat) => [(lngToPx(lng) - cx0) * U - 5, (latToPx(lat) - cy0) * U - ZH / 2];

// ---------- rivers: priority-flood fill + D8 flow accumulation ----------
const N = W * H;
const filled = new Float32Array(N), done = new Uint8Array(N), dir = new Int32Array(N).fill(-1);
class Heap { constructor() { this.k = []; this.v = []; }
  push(k, v) { const K = this.k, V = this.v; let i = K.length; K.push(k); V.push(v); while (i > 0) { const p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; } K[i] = k; V[i] = v; }
  pop() { const K = this.k, V = this.v, v0 = V[0], k = K.pop(), v = V.pop(), n = K.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; V[i] = V[c]; i = c; } K[i] = k; V[i] = v; } return v0; }
  get size() { return this.k.length; } }
const land = new Uint8Array(N);
for (let i = 0; i < N; i++) land[i] = elev[i] > 100 ? 1 : 0;
const heap = new Heap();
const NB = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x;
  if (!land[i]) { done[i] = 1; continue; }
  let edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
  if (!edge) for (const [dx, dy] of NB) if (!land[i + dx + dy * W]) { edge = true; break; }
  if (edge) { filled[i] = elev[i]; done[i] = 1; heap.push(elev[i], i); }
}
const order = [];
while (heap.size) {
  const i = heap.pop(); order.push(i);
  const x = i % W, y = (i / W) | 0;
  for (const [dx, dy] of NB) {
    const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
    const j = ny * W + nx; if (done[j]) continue;
    done[j] = 1; filled[j] = Math.max(elev[j], filled[i] + 0.01); dir[j] = i; heap.push(filled[j], j);
  }
}
const acc = new Float32Array(N).fill(1);
for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; if (dir[i] >= 0) acc[dir[i]] += acc[i]; }
// trace streams: start at cells whose accumulation crosses the threshold, walk downstream
const TH = 520;
const isStream = (i) => acc[i] >= TH && inside[i];
const hasUp = new Uint8Array(N);
for (let i = 0; i < N; i++) if (isStream(i) && dir[i] >= 0 && isStream(dir[i])) hasUp[dir[i]] = 1;
const seen = new Uint8Array(N), rivers = [];
const sources = []; for (let i = 0; i < N; i++) if (isStream(i) && !hasUp[i]) sources.push(i);
sources.sort((a, b) => acc[b] - acc[a]);
// longest-first: trace every source to the sea, stop when joining an already traced reach
const lenTo = (i) => { let n = 0; while (i >= 0 && isStream(i)) { n++; i = dir[i]; } return n; };
sources.sort((a, b) => lenTo(b) - lenTo(a));
for (const s of sources) {
  const pts = []; let i = s;
  while (i >= 0 && isStream(i)) { pts.push(i); if (seen[i]) break; seen[i] = 1; i = dir[i]; }
  if (pts.length < 8) continue;
  // simplify: keep every 3rd point
  const line = [];
  for (let k = 0; k < pts.length; k++) if (k % 3 === 0 || k === pts.length - 1) {
    const p = pts[k]; line.push(+(((p % W) + 0.5) * U - 5).toFixed(3), +((((p / W) | 0) + 0.5) * U - ZH / 2).toFixed(3), Math.round(Math.sqrt(acc[p])));
  }
  rivers.push(line);
}
console.log('rivers', rivers.length, 'max acc', acc.reduce((a, b) => Math.max(a, b), 0));

// ---------- skylines of east–west bands ----------
// band edges as latitudes, south → north. Thin where the relief changes fast, a little wider in the plain.
const edges = [42.25, 42.292, 42.325, 42.355, 42.39, 42.425, 42.458, 42.49, 42.52, 42.55, 42.582, 42.615, 42.652];
const bands = [];
for (let b = 0; b < edges.length - 1; b++) {
  const yS = Math.min(H, Math.round(latToPx(edges[b]) - cy0)), yN = Math.max(0, Math.round(latToPx(edges[b + 1]) - cy0));
  const sky = new Array(W).fill(0), low = new Array(W).fill(0), forest = new Array(W).fill(0);
  let zsum = 0, zw = 0;
  for (let x = 0; x < W; x++) {
    let m = 0, my = -1, mn = 1e9;
    for (let y = yN; y < yS; y++) { const i = y * W + x; if (!inside[i]) continue; if (elev[i] > m) { m = elev[i]; my = y; } if (elev[i] < mn) mn = elev[i]; }
    sky[x] = Math.round(m); low[x] = m ? Math.round(mn) : 0;
    if (my >= 0 && m > 1500) { zsum += my * (m - 1400); zw += m - 1400; }
  }
  // forest fraction per column from the orthophoto (dark, green-dominant pixels)
  for (let x = 0; x < W; x++) {
    let f = 0, n = 0;
    for (let y = yN; y < yS; y++) { const i = y * W + x; if (!inside[i]) continue; const s = ((y + cy0) * MW + x + cx0) * 4; const r = ortRaw[s], g = ortRaw[s + 1], bl = ortRaw[s + 2]; const lum = 0.3 * r + 0.59 * g + 0.11 * bl; n++; if (lum < 78 && g >= r - 4 && elev[i] < 2350) f++; }
    forest[x] = n ? Math.round((f / n) * 9) : 0;
  }
  const zc = ((yS + yN) / 2) * U - ZH / 2, zr = zw ? (zsum / zw) * U - ZH / 2 : zc;
  bands.push({ lat: [edges[b], edges[b + 1]], zS: +(yS * U - ZH / 2).toFixed(3), zN: +(yN * U - ZH / 2).toFixed(3), zRidge: +zr.toFixed(3), sky, low, forest: forest.join('') });
  console.log('band', b, edges[b], 'max', Math.max(...sky), 'zc', zc.toFixed(2), 'zRidge', zr.toFixed(2));
}

// valley-floor level along the longitude: lowest inside cell of every column, widely smoothed
const colMin = new Float32Array(W);
for (let x = 0; x < W; x++) { let mn = 1e9; for (let y = 0; y < H; y++) { const i = y * W + x; if (inside[i] && elev[i] < mn) mn = elev[i]; } colMin[x] = mn; }
for (let x = 0; x < W; x++) if (colMin[x] > 1e8) colMin[x] = colMin[Math.max(0, x - 1)] > 1e8 ? 1200 : colMin[x - 1];
const floor = new Array(W);
for (let x = 0; x < W; x++) { let s = 0, w = 0; for (let d = -140; d <= 140; d++) { const xx = Math.min(W - 1, Math.max(0, x + d)), g = Math.exp(-(d * d) / (2 * 55 * 55)); s += colMin[xx] * g; w += g; } floor[x] = Math.round(s / w); }
console.log('floor', floor[0], floor[W >> 2], floor[W >> 1], floor[(3 * W) >> 2], floor[W - 1]);
// ---------- places ----------
const gj = JSON.parse(await readFile(path.join(pub, 'data/places.geojson'), 'utf8'));
const places = gj.features.map((f) => {
  const [lng, lat] = f.geometry.coordinates, [x, z] = toPage(lng, lat);
  const px = Math.round(lngToPx(lng) - cx0), py = Math.round(latToPx(lat) - cy0);
  const d = elev[Math.min(H - 1, Math.max(0, py)) * W + Math.min(W - 1, Math.max(0, px))];
  const p = f.properties;
  return { n: p.name, m: p.municipality, p: p.priority, k: p.kind, a: p.altitude ?? null, d: Math.round(d), x: +x.toFixed(3), z: +z.toFixed(3) };
}).sort((a, b) => b.p - a.p || a.n.localeCompare(b.n, 'ca'));
console.log('places', places.length, places.filter((p) => p.a == null).length, 'without altitude');

// a few summits, checked against the DEM (highest cell within ~1.2 km of the nominal position)
const summits = [['Carlit', 1.9319, 42.5705], ['Puigmal', 2.1173, 42.3831], ['Puigpedrós', 1.7623, 42.4875], ['Tossa Plana', 1.6572, 42.4678], ['Tosa d’Alp', 1.8939, 42.3206], ['Serra del Cadí', 1.70, 42.288]];
const peaks = [];
for (const [name, lng, lat] of summits) {
  const px = Math.round(lngToPx(lng) - cx0), py = Math.round(latToPx(lat) - cy0); let best = 0, bx = px, by = py;
  for (let y = py - 3; y <= py + 3; y++) for (let x = px - 3; x <= px + 3; x++) { if (x < 0 || y < 0 || x >= W || y >= H) continue; const e = elev[y * W + x]; if (e > best) { best = e; bx = x; by = y; } }
  console.log('peak', name, 'nominal', Math.round(elev[py * W + px] ?? 0), 'near max', Math.round(best), 'offset', bx - px, by - py);
  peaks.push({ n: name, x: +((bx + 0.5) * U - 5).toFixed(3), z: +((by + 0.5) * U - ZH / 2).toFixed(3), e: Math.round(best) });
}

await writeFile(path.join(out, 'book.json'), JSON.stringify({ w: W, h: H, unit: +U.toFixed(6), zh: +ZH.toFixed(4), floor, bands, rivers, places, peaks }));

// ---------- half-resolution rasters ----------
const hw = W >> 1, hh = H >> 1;
const ter = Buffer.alloc(hw * hh * 3), ort = Buffer.alloc(hw * hh * 3);
for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) {
  let e = 0, m = 0, r = 0, g = 0, b = 0, a = 0;
  for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
    const i = (y * 2 + dy) * W + x * 2 + dx; if (inside[i]) { e += elev[i]; m++; }
    const s = ((y * 2 + dy + cy0) * MW + x * 2 + dx + cx0) * 4; const al = ortRaw[s + 3] / 255; r += ortRaw[s] * al; g += ortRaw[s + 1] * al; b += ortRaw[s + 2] * al; a += al;
  }
  const v = m >= 2 ? Math.round(e / m / 2) : 0, d = (y * hw + x) * 3;
  ter[d] = v >> 8; ter[d + 1] = v & 255; ter[d + 2] = m >= 2 ? 255 : 0;
  ort[d] = a ? r / a : 0; ort[d + 1] = a ? g / a : 0; ort[d + 2] = a ? b / a : 0;
}
await sharp(ter, { raw: { width: hw, height: hh, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(path.join(out, 'terrain.webp'));
await sharp(ort, { raw: { width: hw, height: hh, channels: 3 } }).webp({ quality: 72, effort: 6 }).toFile(path.join(out, 'ortho.webp'));

if (dbg) {
  await mkdir(dbg, { recursive: true });
  await sharp(ort, { raw: { width: hw, height: hh, channels: 3 } }).png().toFile(path.join(dbg, 'ortho.png'));
  const img = Buffer.alloc(N * 3);
  for (let i = 0; i < N; i++) { const v = inside[i] ? Math.min(255, Math.max(0, ((elev[i] - 900) / 2100) * 255)) : 0; img[i * 3] = img[i * 3 + 1] = img[i * 3 + 2] = v; if (isStream(i)) { img[i * 3] = 60; img[i * 3 + 1] = 140; img[i * 3 + 2] = 255; } }
  for (const b of bands) { const y = Math.round((b.zS + ZH / 2) / U); if (y < H) for (let x = 0; x < W; x++) { img[(y * W + x) * 3] = 255; } }
  for (const p of places) if (p.p >= 2) { const x = Math.round((p.x + 5) / U), y = Math.round((p.z + ZH / 2) / U); for (let d = -2; d <= 2; d++) for (let e = -2; e <= 2; e++) { const i = ((y + d) * W + x + e) * 3; img[i] = 255; img[i + 1] = p.p >= 3 ? 60 : 220; img[i + 2] = 40; } }
  await sharp(img, { raw: { width: W, height: H, channels: 3 } }).png().toFile(path.join(dbg, 'dem.png'));
}
