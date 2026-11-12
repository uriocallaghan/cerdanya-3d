// Bake the voxel world for the «Blocs» proposal.
//   node scripts/propostes/blocs/bake.mjs [columnsAcrossTheTerritory=280] [debugDir]
// Reads the z11 DEM + inset mask, the z12 orthophoto (as information only) and the municipalities, resamples them to a
// grid of square (web-mercator) columns and writes
//   public/propostes/blocs/world.bin   header + elevation (u16 m, 0 = outside) + cover (u8) + tone (u8)
//   public/propostes/blocs/places.json slim list of villages in grid coordinates
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const PUB = path.join(ROOT, 'public');
const OUT = path.join(PUB, 'propostes/blocs');
const COLS = Number(process.argv[2] || 280); // columns across the territory's bounding box
const DEBUG = process.argv[3];

const B = { west: 1.55, south: 42.25, east: 2.19, north: 42.65 };
const Z = 11, X0 = 1032, X1 = 1036, Y0 = 755, Y1 = 758;
const MW = (X1 - X0 + 1) * 256, MH = (Y1 - Y0 + 1) * 256;
const worldPx = 256 * 2 ** Z;
const lngPx = (lng) => ((lng + 180) / 360) * worldPx - X0 * 256;
const latPx = (lat) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * worldPx - Y0 * 256; };

async function mosaic(kind, z, channels) {
  const k = 2 ** (z - Z), x0 = X0 * k, x1 = (X1 + 1) * k - 1, y0 = Y0 * k, y1 = (Y1 + 1) * k - 1;
  const w = (x1 - x0 + 1) * 256, h = (y1 - y0 + 1) * 256, out = new Uint8Array(w * h * 4);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const f = path.join(PUB, `tiles/v2/${kind}/${z}/${x}/${y}.webp`);
    if (!fs.existsSync(f)) continue;
    const { data } = await sharp(f).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let r = 0; r < 256; r++) out.set(data.subarray(r * 1024, r * 1024 + 1024), (((y - y0) * 256 + r) * w + (x - x0) * 256) * 4);
  }
  return { w, h, data: out, k };
}

const dem = await mosaic('dem', Z), inset = await mosaic('inset', Z), img = await mosaic('imagery', 12);
const metres = (m, i) => m.data[i * 4] * 256 + m.data[i * 4 + 1] + m.data[i * 4 + 2] / 256 - 32768;

// bounding box of the inset mask in mosaic pixels, plus a margin of 2 columns
let bx0 = MW, bx1 = 0, by0 = MH, by1 = 0;
for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (metres(inset, y * MW + x) > 1) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
const cell = (bx1 + 1 - bx0) / COLS, W = COLS + 4, pxW = bx0 - 2 * cell, pyN = by0 - 2 * cell, D = Math.ceil((by1 + 1 - by0) / cell) + 4;
const N = W * D;
console.log(`grid ${W}×${D}, cell ${cell.toFixed(2)} px ≈ ${(cell * 156543.03 * Math.cos((42.45 * Math.PI) / 180) / 2 ** Z).toFixed(0)} m`);

const elev = new Float32Array(N), inside = new Uint8Array(N), slope = new Float32Array(N), rgb = new Float32Array(N * 3), rough = new Float32Array(N);
for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
  const xa = Math.floor(pxW + i * cell), xb = Math.max(xa + 1, Math.floor(pxW + (i + 1) * cell));
  const ya = Math.floor(pyN + j * cell), yb = Math.max(ya + 1, Math.floor(pyN + (j + 1) * cell));
  let s = 0, n = 0, ins = 0, g = 0;
  for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) {
    if (x < 1 || y < 1 || x >= MW - 1 || y >= MH - 1) { n++; continue; }
    const p = y * MW + x, e = metres(dem, p);
    n++;
    if (metres(inset, p) > 1) { ins++; s += e; g += Math.hypot(metres(dem, p + 1) - metres(dem, p - 1), metres(dem, p + MW) - metres(dem, p - MW)) / 2; }
  }
  const c = j * W + i;
  if (ins / n > 0.5) { inside[c] = 1; elev[c] = s / ins; slope[c] = g / ins / 60; }
  // orthophoto: mean colour + luminance variance over the cell (z12 = 2× the DEM resolution)
  let r = 0, gg = 0, b = 0, m = 0, l2 = 0, l1 = 0;
  for (let y = ya * 2; y < yb * 2; y++) for (let x = xa * 2; x < xb * 2; x++) {
    if (x < 0 || y < 0 || x >= img.w || y >= img.h) continue;
    const p = (y * img.w + x) * 4; if (img.data[p + 3] < 200) continue;
    const R = img.data[p], G = img.data[p + 1], Bc = img.data[p + 2], L = 0.3 * R + 0.59 * G + 0.11 * Bc;
    r += R; gg += G; b += Bc; l1 += L; l2 += L * L; m++;
  }
  if (m) { rgb[c * 3] = r / m; rgb[c * 3 + 1] = gg / m; rgb[c * 3 + 2] = b / m; rough[c] = Math.sqrt(Math.max(0, l2 / m - (l1 / m) ** 2)); }
}


const hash = (a, b, k = 0) => { let h = (a * 374761393 + b * 668265263 + k * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const at = (i, j) => (i < 0 || j < 0 || i >= W || j >= D ? -1 : j * W + i);
const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];

// ---- fill pin-holes of the mask (anything outside that cannot reach the grid border)
{
  const seen = new Uint8Array(N), q = [];
  for (let i = 0; i < W; i++) q.push(i, (D - 1) * W + i);
  for (let j = 0; j < D; j++) q.push(j * W, j * W + W - 1);
  for (const c of q) seen[c] = 1;
  while (q.length) { const c = q.pop(), i = c % W, j = (c / W) | 0; for (let k = 0; k < 4; k++) { const n = at(i + NB[k][0], j + NB[k][1]); if (n >= 0 && !seen[n] && !inside[n]) { seen[n] = 1; q.push(n); } } }
  for (let pass = 0; pass < 6; pass++) for (let c = 0; c < N; c++) if (!inside[c] && !seen[c]) {
    let s = 0, n = 0, sl = 0; const i = c % W, j = (c / W) | 0;
    for (const [dx, dy] of NB) { const m = at(i + dx, j + dy); if (m >= 0 && inside[m]) { s += elev[m]; sl += slope[m]; n++; } }
    if (n) { inside[c] = 1; elev[c] = s / n; slope[c] = sl / n; }
  }
}

// ---- which orthophoto is under each cell? (the two national mosaics have very different casts)
const lum = new Float32Array(N), warm = new Float32Array(N), sat = new Float32Array(N);
for (let c = 0; c < N; c++) { const r = rgb[c * 3], g = rgb[c * 3 + 1], b = rgb[c * 3 + 2]; lum[c] = 0.3 * r + 0.59 * g + 0.11 * b; warm[c] = r - b; sat[c] = Math.max(r, g, b) - Math.min(r, g, b); }
const blur = (src, rad) => { const o = new Float32Array(N); for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) { let s = 0, n = 0; for (let y = -rad; y <= rad; y++) for (let x = -rad; x <= rad; x++) { const m = at(i + x, j + y); if (m >= 0 && inside[m]) { s += src[m]; n++; } } o[j * W + i] = n ? s / n : 0; } return o; };
const side = new Uint8Array(N); // 1 = southern mosaic (Baixa Cerdanya), 0 = northern mosaic (Alta Cerdanya)
{
  const munis = JSON.parse(fs.readFileSync(path.join(PUB, 'data/municipalities.geojson'), 'utf8')).features.filter((f) => f.properties.sector === 'baixa');
  const rings = [];
  for (const f of munis) for (const poly of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) rings.push(poly[0].map(([lng, lat]) => [(lngPx(lng) - pxW) / cell, (latPx(lat) - pyN) / cell]));
  const boxes = rings.map((r) => [Math.min(...r.map((p) => p[0])), Math.max(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[1]))]);
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
    const x = i + 0.5, y = j + 0.5;
    for (let r = 0; r < rings.length && !side[j * W + i]; r++) {
      const bb = boxes[r]; if (x < bb[0] || x > bb[1] || y < bb[2] || y > bb[3]) continue;
      const ring = rings[r]; let inn = false;
      for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) { const [xa, ya] = ring[a], [xb, yb] = ring[b]; if ((ya > y) !== (yb > y) && x < ((xb - xa) * (y - ya)) / (yb - ya) + xa) inn = !inn; }
      if (inn) side[j * W + i] = 1;
    }
  }
}
// darkness rank of each cell inside its own mosaic (0 = darkest)
const rank = new Float32Array(N);
for (const sd of [0, 1]) { const ids = []; for (let c = 0; c < N; c++) if (inside[c] && side[c] === sd) ids.push(c); ids.sort((a, b) => lum[a] - lum[b]); ids.forEach((c, k) => { rank[c] = k / ids.length; }); }
const lumS = blur(lum, 1), rankS = blur(rank, 1);

// aspect: northness in -1..1 (1 = faces north) from the grid elevations
const north = new Float32Array(N), smoothE = blur(elev, 2), relief = new Float32Array(N);
for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) { const c = j * W + i; if (!inside[c]) continue; const e = (di, dj) => { const m = at(i + di, j + dj); return m >= 0 && inside[m] ? elev[m] : elev[c]; }; const gx = e(1, 0) - e(-1, 0), gy = e(0, 1) - e(0, -1), g = Math.hypot(gx, gy) + 1e-3; north[c] = gy / g * Math.min(1, g / 60); relief[c] = Math.abs(elev[c] - smoothE[c]); }

// ---- cover classes
const C = { OUT: 0, MEADOW: 1, FIELD: 2, FOREST: 3, ALPINE: 4, ROCK: 5, SNOW: 6, WATER: 7, RIVER: 8 };
const cover = new Uint8Array(N), tone = new Uint8Array(N);
const slopeS = blur(slope, 2);
for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
  const c = j * W + i; if (!inside[c]) continue;
  const e = elev[c], sl = slope[c], h = hash(i, j), h2 = hash(i >> 1, j >> 1, 7);
  const dark = 1 - rankS[c];                       // 0..1, 1 = darkest of its mosaic
  let k;
  if (e > 2640 + (h2 - 0.5) * 140 - north[c] * 90) k = C.SNOW;
  else if (e > 2330 + (h2 - 0.5) * 120 + north[c] * 40 || (sl > 0.72 && e > 1500) || (e > 2050 && sl > 0.5 && dark < 0.45)) k = C.ROCK;
  else {
    // fir forest: dark in the photo, on the slopes, more willingly on the shady side
    const band = Math.min(1, Math.max(0, (e - 1180) / 160)) * Math.min(1, Math.max(0, (2320 - e) / 140));
    const fs = (dark - 0.5) * 2.2 + north[c] * 0.35 + Math.min(0.3, slopeS[c] * 0.6) - 0.1;
    if (band * (fs + 0.55) > 0.5 + (h - 0.5) * 0.12) k = C.FOREST;
    else if (e > 1880 + (h2 - 0.5) * 100) k = C.ALPINE;
    else if (e < 1330 && slopeS[c] < 0.13 && sl < 0.2) k = C.FIELD;
    else k = C.MEADOW;
  }
  cover[c] = k;
}
// lakes: flat and dark-blue in the photo, above the plain
for (let c = 0; c < N; c++) if (inside[c] && slope[c] < 0.035 && elev[c] > 1500 && lum[c] < (side[c] ? 60 : 62) && rgb[c * 3 + 2] > rgb[c * 3] - 4) cover[c] = C.WATER;
// majority filter (keeps water, snow) to get painterly masses instead of speckle
for (let pass = 0; pass < 2; pass++) { const src = cover.slice(); for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) { const c = j * W + i; if (!inside[c] || src[c] === C.WATER) continue; const cnt = new Uint8Array(9); for (const [dx, dy] of NB) { const m = at(i + dx, j + dy); if (m >= 0 && inside[m]) cnt[src[m]]++; } if (cnt[src[c]] <= 1) { let b = src[c], bn = 0; for (let k = 1; k < 9; k++) if (k !== C.WATER && cnt[k] > bn) { bn = cnt[k]; b = k; } if (bn >= 4) cover[c] = b; } } }

// ---- rivers: priority-flood + D8 flow accumulation on the grid
{
  const filled = new Float32Array(N).fill(Infinity), done = new Uint8Array(N), dir = new Int32Array(N).fill(-1);
  const heap = []; const push = (c, v) => { heap.push([v, c]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { let a = k * 2 + 1, b = a + 1, m = k; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (b < heap.length && heap[b][0] < heap[m][0]) m = b; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) { const c = j * W + i; if (!inside[c]) continue; let rim = false; for (let k = 0; k < 4; k++) { const m = at(i + NB[k][0], j + NB[k][1]); if (m < 0 || !inside[m]) rim = true; } if (rim) { filled[c] = elev[c]; done[c] = 1; push(c, elev[c]); } }
  const order = [];
  while (heap.length) { const [v, c] = pop(); order.push(c); const i = c % W, j = (c / W) | 0; for (const [dx, dy] of NB) { const m = at(i + dx, j + dy); if (m < 0 || !inside[m] || done[m]) continue; done[m] = 1; filled[m] = Math.max(elev[m], v + 0.01); dir[m] = c; push(m, filled[m]); } }
  const acc = new Float32Array(N).fill(1);
  for (let k = order.length - 1; k >= 0; k--) { const c = order[k]; if (dir[c] >= 0) acc[dir[c]] += acc[c]; }
  const cellKm2 = (cell * 56.4 / 1000) ** 2; // ≈ km² per column
  for (let c = 0; c < N; c++) if (inside[c] && cover[c] !== C.WATER && acc[c] * cellKm2 > 95 && elev[c] < 1700) cover[c] = C.RIVER;
}

// ---- tone: field patch id for fields, sunniness/brightness for the rest
for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
  const c = j * W + i; if (!inside[c]) continue;
  if (cover[c] === C.FIELD) {
    // brick-like patchwork, two scales mixed, slightly skewed like the real parcels of the plain
    const u = i + j * 0.35, v = j - i * 0.2, row = Math.floor(v / 3), col = Math.floor((u + (row % 2) * 2.5 + hash(row, 3) * 3) / (3 + hash(row, 9) * 3));
    tone[c] = Math.floor(hash(col, row, 5) * 255);
  } else tone[c] = Math.max(0, Math.min(255, Math.round(128 - north[c] * 90 + (lumS[c] - 90) * 0.5)));
}

// ---- write
const head = new Uint16Array([0x4c42, 1, W, D]);
const elevU = new Uint16Array(N); for (let c = 0; c < N; c++) elevU[c] = inside[c] ? Math.max(1, Math.round(elev[c])) : 0;
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'world.bin'), Buffer.concat([Buffer.from(head.buffer), Buffer.from(elevU.buffer), Buffer.from(cover.buffer), Buffer.from(tone.buffer)]));

const places = JSON.parse(fs.readFileSync(path.join(PUB, 'data/places.geojson'), 'utf8')).features.map((f) => {
  const [lng, lat] = f.geometry.coordinates, x = (lngPx(lng) - pxW) / cell, y = (latPx(lat) - pyN) / cell;
  const c = at(Math.floor(x), Math.floor(y));
  return { n: f.properties.name, x: +x.toFixed(2), y: +y.toFixed(2), p: f.properties.priority, a: f.properties.altitude ?? (c >= 0 && inside[c] ? Math.round(elev[c] / 5) * 5 : null), k: f.properties.kind, in: c >= 0 && inside[c] ? 1 : 0 };
});
console.log('places outside mask:', places.filter((p) => !p.in).map((p) => p.n).join(', ') || 'none');
// the lake of Puigcerdà (Estany de Puigcerdà), too small for the photo test above
const lake = { x: +((lngPx(1.9287) - pxW) / cell).toFixed(2), y: +((latPx(42.4358) - pyN) / cell).toFixed(2) };
fs.writeFileSync(path.join(OUT, 'places.json'), JSON.stringify({ w: W, d: D, cellMetres: Math.round(cell * 156543.03 * Math.cos((42.45 * Math.PI) / 180) / 2 ** Z), lake, places: places.map(({ in: _, ...p }) => p) }));
const count = {}; for (let c = 0; c < N; c++) count[cover[c]] = (count[cover[c]] || 0) + 1; console.log('cover', count);

if (DEBUG) {
  fs.mkdirSync(DEBUG, { recursive: true });
  const PAL = [[40, 40, 40], [150, 200, 90], [220, 200, 110], [30, 90, 70], [190, 205, 120], [160, 150, 180], [255, 255, 255], [60, 120, 230], [80, 160, 255]];
  const o = Buffer.alloc(N * 3); for (let c = 0; c < N; c++) for (let k = 0; k < 3; k++) o[c * 3 + k] = cover[c] === C.FIELD ? PAL[2][k] * (0.6 + tone[c] / 600) : PAL[cover[c]][k];
  for (const p of places) { const c = at(Math.floor(p.x), Math.floor(p.y)); if (c >= 0) { o[c * 3] = 255; o[c * 3 + 1] = 40; o[c * 3 + 2] = 40; } }
  await sharp(o, { raw: { width: W, height: D, channels: 3 } }).resize(W * 3, D * 3, { kernel: 'nearest' }).png().toFile(path.join(DEBUG, 'cover.png'));
  const o2 = Buffer.alloc(N * 3); for (let c = 0; c < N; c++) { o2[c * 3] = side[c] * 200; o2[c * 3 + 1] = inside[c] ? rank[c] * 255 : 0; o2[c * 3 + 2] = 0; }
  await sharp(o2, { raw: { width: W, height: D, channels: 3 } }).resize(W * 3, D * 3, { kernel: 'nearest' }).png().toFile(path.join(DEBUG, 'side.png'));
}
