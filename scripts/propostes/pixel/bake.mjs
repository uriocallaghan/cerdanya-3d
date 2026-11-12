// Paints the whole Cerdanya as one pixel-art overworld and writes the sheets
// the viewer shows: art.png (the valley), artb.png (the pixels that change on
// the second animation frame), sky.png (a tiling strip of sky and cloud sea),
// clouds.png (drifting cumulus and their shadow shapes) and data.json.
//
// usage: node scripts/propostes/pixel/bake.mjs [cacheDir]
//
// The picture is a 3/4 top-down view: north is up, and every piece of ground
// is drawn shifted up by its height, so south-facing slopes show a front face
// and the valley sits like a model floating over a sea of clouds.
// Everything is drawn with the 32 colours of palette.js, no blending.
import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { loadGround, GW, GH, lngToGx, latToGy, ROOT } from './load.mjs';
import { PALETTE, INDEX, rgbOf } from '../../../public/propostes/pixel/palette.js';
import { drawText, textWidth } from '../../../public/propostes/pixel/font.js';
import * as SPR from './sprites.mjs';
import { encodeIndexedPNG } from './png.mjs';

const OUT = ROOT + 'public/propostes/pixel/';
const cacheDir = process.argv[2];
const N = GW * GH;
const K = INDEX; // colour key -> palette index

// ---------- small tools ----------
const hash = (x, y, s = 0) => { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 974711)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const smooth = (t) => t * t * (3 - 2 * t);
const vnoise = (x, y, s = 0) => { const x0 = Math.floor(x), y0 = Math.floor(y), fx = smooth(x - x0), fy = smooth(y - y0); const a = hash(x0, y0, s), b = hash(x0 + 1, y0, s), c = hash(x0, y0 + 1, s), d = hash(x0 + 1, y0 + 1, s); return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy; };
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bay = (x, y) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------- 1. the ground ----------
const ground = await loadGround(cacheDir);
const photo = ground.photo;
const inside = Uint8Array.from(ground.inside);
{ // close the enclave holes of the outline
  const seen = new Uint8Array(N), stack = [];
  for (let x = 0; x < GW; x++) stack.push(x, (GH - 1) * GW + x);
  for (let y = 0; y < GH; y++) stack.push(y * GW, y * GW + GW - 1);
  while (stack.length) { const i = stack.pop(); if (seen[i] || inside[i]) continue; seen[i] = 1; const x = i % GW, y = (i / GW) | 0; if (x > 0) stack.push(i - 1); if (x < GW - 1) stack.push(i + 1); if (y > 0) stack.push(i - GW); if (y < GH - 1) stack.push(i + GW); }
  for (let i = 0; i < N; i++) if (!inside[i] && !seen[i]) inside[i] = 1;
}
const rawH = Float32Array.from(ground.height);
for (let pass = 0; pass < 40; pass++) { // heights missing inside (holes): grow them in from their neighbours
  let bad = 0;
  for (let i = 0; i < N; i++) { if (!inside[i] || rawH[i] > 300) continue; let s = 0, n = 0; for (const d of [-1, 1, -GW, GW]) { const j = i + d; if (j >= 0 && j < N && inside[j] && rawH[j] > 300) { s += rawH[j]; n++; } } if (n) rawH[i] = s / n; else bad++; }
  if (!bad) break;
}
function blur(src, passes) {
  let a = Float32Array.from(src), b = new Float32Array(N);
  for (let p = 0; p < passes; p++) for (const step of [1, GW]) {
    for (let i = 0; i < N; i++) { if (!inside[i]) continue; const l = i - step, r = i + step; const vl = l >= 0 && inside[l] ? a[l] : a[i], vr = r < N && inside[r] ? a[r] : a[i]; b[i] = (vl + 2 * a[i] + vr) / 4; }
    [a, b] = [b, a];
  }
  return a;
}
const Hs = blur(rawH, 2); // gently smoothed heights: cleaner bands
const at = (arr, x, y, i) => { const j = y * GW + x; return x >= 0 && y >= 0 && x < GW && y < GH && inside[j] ? arr[j] : arr[i]; };
const CELL = 58; // metres per ground cell
const shade = new Float32Array(N), slope = new Float32Array(N), northness = new Float32Array(N);
{
  const Ht = blur(rawH, 4);
  const lx = -0.6, ly = -0.48, lz = 0.64, ll = Math.hypot(lx, ly, lz);
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    const i = y * GW + x; if (!inside[i]) continue;
    const dx = (at(Ht, x + 1, y, i) - at(Ht, x - 1, y, i)) / (2 * CELL), dy = (at(Ht, x, y + 1, i) - at(Ht, x, y - 1, i)) / (2 * CELL);
    const ex = 1.9, nx = -dx * ex, ny = -dy * ex, nl = Math.hypot(nx, ny, 1);
    shade[i] = Math.max(0, (nx * lx + ny * ly + lz) / (nl * ll));
    slope[i] = (Math.atan(Math.hypot(dx, dy)) * 180) / Math.PI;
    northness[i] = dy / (Math.hypot(dx, dy) + 0.02); // +1 = faces north
  }
}

// ---------- 2. water: where the rain would run ----------
const acc = new Float32Array(N), down = new Int32Array(N).fill(-1);
{
  const filled = new Float32Array(N), done = new Uint8Array(N), order = [];
  const heap = []; // binary heap of [height, index]
  const push = (h, i) => { heap.push([h, i]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let p = 0; for (;;) { let c = p * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; p = c; } } return top; };
  const nb = [-1, 1, -GW, GW, -GW - 1, -GW + 1, GW - 1, GW + 1];
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const i = y * GW + x; if (!inside[i]) continue; let edge = x === 0 || y === 0 || x === GW - 1 || y === GH - 1; if (!edge) for (const d of nb) if (!inside[i + d]) { edge = true; break; } if (edge) { filled[i] = Hs[i]; done[i] = 1; push(Hs[i], i); } }
  while (heap.length) {
    const [h, i] = pop(); order.push(i);
    const x = i % GW;
    for (const d of nb) { const j = i + d; if (j < 0 || j >= N || !inside[j] || done[j]) continue; const jx = j % GW; if (Math.abs(jx - x) > 1) continue; done[j] = 1; filled[j] = Math.max(Hs[j], h + 0.01); down[j] = i; push(filled[j], j); }
  }
  for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; acc[i] += 1; if (down[i] >= 0) acc[down[i]] += acc[i]; }
}

// ---------- 3. what grows where ----------
const OUTSIDE = 0, MEADOW = 1, FIELD = 2, FOREST = 3, ROCK = 4, SNOW = 5, LAKE = 6, PASTURE = 7;
const cls = new Uint8Array(N);
const baixa = new Uint8Array(N); // which orthophoto covers the cell (they differ in season and colour)
{
  const geo = JSON.parse(fs.readFileSync(ROOT + 'public/data/municipalities.geojson', 'utf8'));
  const cv = createCanvas(GW, GH), ctx = cv.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, GW, GH); ctx.fillStyle = '#fff';
  for (const f of geo.features) { if (f.properties.sector !== 'baixa') continue; const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates; for (const poly of polys) { ctx.beginPath(); for (const ring of poly) { ring.forEach(([lng, lat], i) => (i ? ctx.lineTo(lngToGx(lng), latToGy(lat)) : ctx.moveTo(lngToGx(lng), latToGy(lat)))); ctx.closePath(); } ctx.fill('evenodd'); } }
  const d = ctx.getImageData(0, 0, GW, GH).data;
  for (let i = 0; i < N; i++) baixa[i] = d[i * 4] > 128 ? 1 : 0;
}
const lum = new Float32Array(N), warm = new Uint8Array(N);
for (let i = 0; i < N; i++) { const r = photo[i * 3], g = photo[i * 3 + 1], b = photo[i * 3 + 2]; lum[i] = 0.3 * r + 0.59 * g + 0.11 * b; warm[i] = baixa[i] ? (r > g * 1.16 ? 1 : 0) : (lum[i] > 122 ? 1 : 0); }
const slopeWide = blur(slope, 3);
{
  // forest: dark in the photo, below the tree line
  let forest = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (inside[i]) { const r = photo[i * 3], g = photo[i * 3 + 1]; forest[i] = (baixa[i] ? lum[i] < 63 && r < g * 1.12 : lum[i] < 80) ? 1 : 0; }
  for (let pass = 0; pass < 2; pass++) { // majority filter: forests as clean masses
    const out = new Uint8Array(N);
    for (let y = 1; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) { const i = y * GW + x; let n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) n += forest[i + dy * GW + dx]; out[i] = n >= 5 ? 1 : 0; }
    forest = out;
  }
  // lakes: dead-flat patches of the elevation model, up in the mountains
  const flat = new Uint8Array(N);
  for (let y = 1; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) { const i = y * GW + x; if (inside[i] && rawH[i] > 1500 && Math.abs(rawH[i + 1] - rawH[i - 1]) + Math.abs(rawH[i + GW] - rawH[i - GW]) < 0.5) flat[i] = 1; }
  const comp = new Int32Array(N).fill(-1); const sizes = [];
  for (let i = 0; i < N; i++) { if (!flat[i] || comp[i] >= 0) continue; const id = sizes.length; let n = 0; const st = [i]; comp[i] = id; while (st.length) { const j = st.pop(); n++; for (const d of [-1, 1, -GW, GW]) { const k = j + d; if (flat[k] && comp[k] < 0) { comp[k] = id; st.push(k); } } } sizes.push(n); }
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    const i = y * GW + x; if (!inside[i]) continue;
    const h = Hs[i], wob = vnoise(x / 23, y / 23, 3) - 0.5, wob2 = vnoise(x / 7, y / 7, 5) - 0.5;
    let c = h > 1880 + wob * 160 ? PASTURE : MEADOW;
    if (slopeWide[i] < 7.2 && slope[i] < 11 && h < 1700) c = FIELD;
    if (forest[i] && h < 2330 + wob * 120) c = FOREST;
    if ((h > 2230 + wob * 200 && (slope[i] > 25 + wob2 * 8 || (lum[i] > 105 && !warm[i]))) || h > 2480 + wob * 160 || slope[i] > 38) c = ROCK;
    if (h + northness[i] * 90 + wob * 170 + wob2 * 60 > 2610) c = SNOW;
    if (flat[i] && sizes[comp[i]] >= 9) c = LAKE;
    cls[i] = c;
  }
  // fields only where they form a real plain, not on stray flat shoulders
  const seen = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) { if (cls[i] !== FIELD || seen[i] >= 0) continue; const cells = [i]; seen[i] = i; for (let q = 0; q < cells.length; q++) for (const d of [-1, 1, -GW, GW]) { const k = cells[q] + d; if (k >= 0 && k < N && cls[k] === FIELD && seen[k] < 0) { seen[k] = i; cells.push(k); } } if (cells.length < 500) for (const k of cells) cls[k] = Hs[k] > 1880 ? PASTURE : MEADOW; }
  const count = new Array(8).fill(0); let tot = 0; for (let i = 0; i < N; i++) if (inside[i]) { count[cls[i]]++; tot++; }
  console.log('classes %: meadow', pc(count[MEADOW]), 'field', pc(count[FIELD]), 'forest', pc(count[FOREST]), 'rock', pc(count[ROCK]), 'snow', pc(count[SNOW]), 'lake', pc(count[LAKE]), 'pasture', pc(count[PASTURE]));
  function pc(n) { return ((n / tot) * 100).toFixed(1); }
}
const forestDensity = blur(Float32Array.from(cls, (c) => (c === FOREST ? 1 : 0)), 2);

// ---------- 4. projection: shift every cell up by its height ----------
const H0 = 900, KZ = 30; // one pixel of lift per 30 m above 900 m
let minGx = GW, maxGx = 0, minGy = GH, maxGy = 0, maxLift = 0;
for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const i = y * GW + x; if (!inside[i]) continue; if (x < minGx) minGx = x; if (x > maxGx) maxGx = x; if (y < minGy) minGy = y; if (y > maxGy) maxGy = y; maxLift = Math.max(maxLift, (Hs[i] - H0) / KZ); }
const MARGIN_X = 40, MARGIN_TOP = 22, MARGIN_BOTTOM = 62;
const W = maxGx - minGx + 1 + MARGIN_X * 2, H = MARGIN_TOP + Math.ceil(maxLift) + (maxGy - minGy + 1) + MARGIN_BOTTOM;
const OX = MARGIN_X - minGx, OY = MARGIN_TOP + Math.ceil(maxLift) - minGy;
const scrX = (gx) => gx + OX;
const scrY = (i) => Math.round(((i / GW) | 0) - (Hs[i] - H0) / KZ) + OY;
const keel = (gx) => Math.round(6 + 10 * vnoise(gx * 0.045, 0, 7) + 5 * vnoise(gx * 0.21, 0, 9)); // thickness of the island under its edge
const S_gi = new Int32Array(W * H).fill(-1), S_k = new Uint8Array(W * H), S_under = new Uint8Array(W * H);
for (let gx = minGx; gx <= maxGx; gx++) {
  const x = scrX(gx);
  for (let gy = maxGy; gy >= minGy; gy--) {
    const i = gy * GW + gx; if (!inside[i]) continue;
    const ytop = scrY(i), south = gy + 1 < GH && inside[i + GW];
    const ybot = south ? Math.max(ytop, scrY(i + GW) - 1) : gy + OY + keel(gx);
    for (let y = Math.max(0, ytop); y <= ybot && y < H; y++) { const p = y * W + x; if (S_gi[p] >= 0) continue; S_gi[p] = i; S_k[p] = Math.min(255, y - ytop); S_under[p] = !south && y > ytop ? 1 : 0; }
  }
}
console.log('art', W, 'x', H, 'offset', OX, OY, 'max lift', maxLift.toFixed(1));

// ---------- 5. base colours: clean bands, a checker fringe only where two tones meet ----------
const P = new Uint8Array(W * H); // the painting, palette indices
const RAMP = {
  [MEADOW]: ['d', 'c', 'b', 'a'], [FIELD]: ['c', 'b', 'b', 'b'], [PASTURE]: ['d', 'c', 'b', 'a'],
  [FOREST]: ['h', 'g', 'g', 'f'], [ROCK]: ['4', '3', '2', '1'], [SNOW]: ['L', 's', 'W', 'W'], [LAKE]: ['v', 'v', 'v', 'v'],
};
const DARKER = { [MEADOW]: 'e', [FIELD]: 'd', [PASTURE]: 'e', [FOREST]: 'h', [ROCK]: '4', [SNOW]: '3', [LAKE]: 'w' };
const BIAS = { [PASTURE]: 0.04, [SNOW]: 0.06 };
const toneOf = (i) => { const v = shade[i] + (BIAS[cls[i]] || 0); if (cls[i] === ROCK) return v < 0.25 ? 0 : v < 0.55 ? 1 : v < 0.72 ? 2 : 3; return v < 0.27 ? 0 : v < 0.47 ? 1 : v < 0.7 ? 2 : 3; };
let S_tone = new Uint8Array(W * H);
const isLand = (p) => S_gi[p] >= 0 && !S_under[p];
for (let p = 0; p < W * H; p++) { if (!isLand(p)) continue; const i = S_gi[p]; let t = toneOf(i); if (S_k[p] >= 2 && t > 0 && cls[i] !== SNOW) t--; S_tone[p] = t; } // steep front faces sit one tone down
for (let pass = 0; pass < 2; pass++) { // tidy the bands into clean clusters: every pixel takes the commonest tone around it
  const out = Uint8Array.from(S_tone), n = [0, 0, 0, 0];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const p = y * W + x; if (!isLand(p)) continue;
    n[0] = n[1] = n[2] = n[3] = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const q = p + dy * W + dx; if (isLand(q)) n[S_tone[q]]++; }
    let best = S_tone[p]; for (let t = 0; t < 4; t++) if (n[t] > n[best]) best = t;
    out[p] = best;
  }
  S_tone = out;
}
{ // crisp aretes and gullies in the high rock: ridges catch the light, hollows lose it
  const R2 = [[-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [2, -2], [-2, 2], [2, 2]];
  for (let p = 0; p < W * H; p++) {
    if (!isLand(p)) continue; const i = S_gi[p], c = cls[i]; if (c !== ROCK && c !== SNOW) continue;
    const gx = i % GW, gy = (i / GW) | 0; let sum = 0;
    for (const [dx, dy] of R2) sum += at(Hs, gx + dx, gy + dy, i);
    const ridge = Hs[i] - sum / 8;
    if (ridge > 7 && S_tone[p] < 3) S_tone[p]++; else if (ridge < -8 && S_tone[p] > 0) S_tone[p]--;
  }
}
{ // the fringe: along each band edge, every other pixel of the lighter side takes the darker tone
  const out = Uint8Array.from(S_tone);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const p = y * W + x; if (!isLand(p) || ((x + y) & 1)) continue;
    const t = S_tone[p]; if (!t) continue;
    for (const q of [p - 1, p + 1, p - W, p + W]) if (isLand(q) && S_tone[q] === t - 1 && cls[S_gi[q]] === cls[S_gi[p]]) { out[p] = t - 1; break; }
  }
  S_tone = out;
}
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const p = y * W + x, i = S_gi[p]; if (i < 0) continue;
  const c = cls[i];
  if (S_under[p]) { // the cut face of the island: strata of violet rock in shade
    const d = S_k[p];
    let key;
    if (d <= 1) key = DARKER[c];
    else if (d <= 3 && (c === MEADOW || c === FIELD)) key = d === 2 ? 'n' : 'm';
    else { // thick wavy strata, each with a lit ledge on top
      const e2 = Hs[i] - d * KZ + 70 * vnoise(x / 41, 0, 11) + 30 * vnoise(x / 9, 0, 12), band = Math.floor(e2 / 250), topOfBand = Math.floor((e2 + KZ) / 250) !== band;
      key = band & 1 ? '4' : '3';
      if (topOfBand && hash(x >> 1, band, 21) < 0.8) key = band & 1 ? '3' : '2';
      else if (hash(x >> 1, (y / 3) | 0, 22) < 0.05) key = band & 1 ? '5' : '4'; // a crack
      if (e2 < H0 - 60 - bay(x, y) * 150) key = key === '2' ? '3' : key === '3' ? '4' : '5';
    }
    if (y + 1 >= H || S_gi[p + W] < 0) key = '5';
    P[p] = K[key]; continue;
  }
  // thin woods get a meadow floor; only dense forest is dark underfoot
  P[p] = K[c === FOREST && forestDensity[i] < 0.72 ? RAMP[MEADOW][Math.max(0, S_tone[p] - 1)] : RAMP[c][S_tone[p]]];
}
// one-pixel darker line along every crest (where the ground behind is far away, or sky)
for (let y = 1; y < H; y++) for (let x = 0; x < W; x++) {
  const p = y * W + x, i = S_gi[p]; if (i < 0 || S_under[p]) continue;
  const up = S_gi[p - W], c = cls[i];
  if (c === LAKE || c === FIELD) continue;
  const jump = up < 0 ? 99 : ((i / GW) | 0) - ((up / GW) | 0);
  if (jump >= 5 && !(c === SNOW && up < 0)) P[p] = K[c === SNOW ? 's' : DARKER[c]];
  else if (up < 0 && c === SNOW) P[p] = K['W'];
}

// ---------- 6. the patchwork plain ----------
// parcels are laid out on lines that climb gently to the right, like the valley does
const shear = (x) => { const gx = x - OX; return Math.floor(Math.min(gx, 560) / 2) + Math.floor(Math.max(0, gx - 560) / 3); };
const parcel = new Uint8Array(W * H); // 0 none, else field kind + 1
const hayspots = [], hedgeTrees = [];
{
  const R = rng(20261112);
  const isPlain = (x, y) => { if (x < 0 || y < 0 || x >= W || y >= H) return false; const i = S_gi[y * W + x]; return i >= 0 && cls[i] === FIELD && !S_under[y * W + x]; };
  let vmin = Infinity, vmax = -Infinity, umin = W, umax = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (isPlain(x, y)) { const v = y + shear(x); if (v < vmin) vmin = v; if (v > vmax) vmax = v; if (x < umin) umin = x; if (x > umax) umax = x; }
  const KINDS = [
    { base: 'o', line: 'y', every: 3 }, // 0 wheat
    { base: 'y', line: 'o', every: 4 }, // 1 straw
    { base: 'k', line: 'n', every: 2 }, // 2 ploughed
    { base: 'a', line: 'b', every: 3 }, // 3 pale pasture
    { base: 'c', line: 'd', every: 3 }, // 4 green crop
    { base: 'b', line: 'c', every: 4 }, // 5 meadow
    { base: 'd', line: 'e', every: 3 }, // 6 deep green
  ];
  function paintParcel(u0, v0, u1, v1, alongU) {
    let n = 0, ok = 0, warmN = 0;
    for (let u = u0; u < u1; u++) for (let v = v0; v < v1; v++) { n++; const y = v - shear(u); if (isPlain(u, y)) { ok++; warmN += warm[S_gi[y * W + u]]; } }
    if (ok / n < 0.86) return;
    const isWarm = warmN / ok > 0.45, r = R();
    let kind;
    if (isWarm) kind = r < 0.42 ? 0 : r < 0.72 ? 1 : r < 0.8 ? 2 : r < 0.9 ? 3 : 4;
    else kind = r < 0.3 ? 4 : r < 0.52 ? 3 : r < 0.72 ? 5 : r < 0.8 ? 6 : r < 0.92 ? 0 : 1;
    const k = KINDS[kind], hedge = R() < 0.7;
    for (let u = u0; u < u1; u++) for (let v = v0; v < v1; v++) {
      const y = v - shear(u); if (!isPlain(u, y)) continue; const p = y * W + u;
      const border = u === u1 - 1 || v === v1 - 1;
      let key;
      if (border) { key = hedge ? (hash(u, v, 31) < 0.3 ? 'e' : 'd') : k.line; if (hedge && hash(u, v, 33) < 0.035) hedgeTrees.push([u, y]); }
      else key = (alongU ? v - v0 : u - u0) % k.every === k.every - 1 ? k.line : k.base;
      P[p] = K[key]; parcel[p] = kind + 1;
    }
    if ((kind === 1 || kind === 0) && R() < 0.5 && u1 - u0 >= 5 && v1 - v0 >= 5) { const m = 1 + Math.floor(R() * 3); for (let j = 0; j < m; j++) { const u = u0 + 2 + Math.floor(R() * (u1 - u0 - 4)), v = v0 + 2 + Math.floor(R() * (v1 - v0 - 4)); hayspots.push([u, v - shear(u), kind]); } }
  }
  function block(u0, v0, u1, v1) {
    const w = u1 - u0, h = v1 - v0;
    if (w > 30 || h > 22) { // split the bigger side
      if (w / 30 > h / 22) { const m = u0 + Math.round(w * (0.38 + R() * 0.24)); block(u0, v0, m, v1); block(m, v0, u1, v1); }
      else { const m = v0 + Math.round(h * (0.38 + R() * 0.24)); block(u0, v0, u1, m); block(u0, m, u1, v1); }
      return;
    }
    const alongU = R() < 0.62; // strips running with the valley
    if (alongU) { let v = v0; while (v < v1) { let s = 4 + Math.floor(R() * 4); if (v1 - v - s < 4) s = v1 - v; if (R() < 0.45 && w > 16) { const m = u0 + Math.round(w * (0.35 + R() * 0.3)); paintParcel(u0, v, m, v + s, true); paintParcel(m, v, u1, v + s, true); } else paintParcel(u0, v, u1, v + s, true); v += s; } }
    else { let u = u0; while (u < u1) { let s = 5 + Math.floor(R() * 5); if (u1 - u - s < 5) s = u1 - u; if (R() < 0.4 && h > 12) { const m = v0 + Math.round(h * (0.35 + R() * 0.3)); paintParcel(u, v0, u + s, m, false); paintParcel(u, m, u + s, v1, false); } else paintParcel(u, v0, u + s, v1, false); u += s; } }
  }
  block(umin, vmin, umax + 1, vmax + 1);
}

// ---------- 7. small things on the ground: tufts, flowers, scree ----------
{
  for (let cy = 0; cy < H; cy += 4) for (let cx = 0; cx < W; cx += 5) {
    const x = cx + Math.floor(hash(cx, cy, 41) * 5), y = cy + Math.floor(hash(cx, cy, 42) * 4);
    if (x < 1 || x >= W - 2 || y < 1 || y >= H - 1) continue;
    const p = y * W + x, i = S_gi[p]; if (i < 0 || S_under[p] || parcel[p]) continue;
    const c = cls[i], t = S_tone[p], r = hash(cx, cy, 43);
    const same = (q) => S_gi[q] >= 0 && cls[S_gi[q]] === c && !S_under[q] && !parcel[q] && S_tone[q] === t;
    if (c === MEADOW || c === PASTURE || c === FIELD) {
      const flowery = vnoise(x / 26, y / 26, 51) > 0.52;
      if (flowery && t >= 2 && r < 0.62) { // flowers: one or two pixels
        const kind = hash(cx, cy, 44); const key = kind < 0.42 ? 'W' : kind < 0.72 ? 'C' : kind < 0.9 ? 'P' : 'L';
        P[p] = K[key]; if (hash(cx, cy, 45) < 0.25 && same(p + 1)) P[p + 1] = K[key];
      } else if (r < 0.5 && same(p + 1) && same(p - W + 1)) { // a tuft of grass, one tone down
        const key = RAMP[c][Math.max(0, t - 1)]; P[p] = K[key]; P[p - W + 1] = K[key];
        if (c === PASTURE && r < 0.12) P[p] = K['y'];
      }
    } else if (c === ROCK) {
      if (r < 0.3 && same(p + 1) && same(p + W)) { const key = t >= 2 ? RAMP[ROCK][t - 1] : '5'; P[p] = K[key]; if (same(p + W + 1)) P[p + W + 1] = K[key]; }
      else if (r > 0.86 && t === 2) P[p] = K['1'];
    } else if (c === SNOW) {
      if (r < 0.08 && t >= 2 && same(p + 1)) { P[p] = K['s']; P[p + 1] = K['s']; }
    }
  }
}

// ---------- 8. water ----------
const water = new Uint8Array(W * H); // 1 thin stream, 2 river, 3 lake
{
  const visible = (x, y, gy) => { if (x < 0 || y < 0 || x >= W || y >= H) return false; const p = y * W + x, i = S_gi[p]; return i >= 0 && !S_under[p] && Math.abs(((i / GW) | 0) - gy) <= 3; };
  const T1 = 2000, T2 = 9000, T3 = 42000;
  for (let i = 0; i < N; i++) {
    if (!inside[i] || acc[i] < T1 || down[i] < 0 || cls[i] === LAKE) continue;
    const j = down[i], wdt = acc[i] >= T3 ? 3 : acc[i] >= T2 ? 2 : 1;
    let x0 = scrX(i % GW), y0 = scrY(i), x1 = scrX(j % GW), y1 = scrY(j);
    const gy = (i / GW) | 0, steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    if (steps > 14) continue; // a waterfall hidden behind a crest
    for (let s = 0; s <= steps; s++) {
      const x = Math.round(x0 + ((x1 - x0) * s) / steps), y = Math.round(y0 + ((y1 - y0) * s) / steps);
      for (let dy = 0; dy < (wdt === 3 ? 3 : wdt); dy++) for (let dx = 0; dx < (wdt >= 2 ? 2 : 1); dx++) { if (!visible(x + dx, y + dy, gy)) continue; const p = (y + dy) * W + x + dx; water[p] = Math.max(water[p], wdt >= 2 ? 2 : 1); }
    }
  }
  for (let p = 0; p < W * H; p++) { const i = S_gi[p]; if (i >= 0 && cls[i] === LAKE && !S_under[p]) water[p] = 3; }
}
const lakeSpots = []; // extra hand-placed water (the lake of the capital), filled in step 9
const waterColour = (p, frame) => {
  const x = p % W, y = (p / W) | 0, kind = water[p];
  if (kind === 1) return K[(x + y * 2 + frame * 2) % 5 === 0 ? 'u' : 'v'];
  const top = y > 0 && !water[p - W], bottom = y + 1 < H && !water[p + W];
  if (top) return K['u'];
  if ((x + y * 3 + frame * 3) % 7 === 0 && !bottom) return K['u'];
  if (kind === 3 && bottom) return K['w'];
  return K['v'];
};

// ---------- 9. sprites: villages, animals, hay, trees ----------
const sprites = []; // { x, y, frames: [a, b], z }
const solid = new Uint8Array(W * H); // pixels that later sprites must keep clear
const put = (frames, x, y, mark = 1, zBias = 0) => { const s = frames[0]; sprites.push({ x, y, frames, z: y + s.h + zBias }); if (mark) for (let yy = 0; yy < s.h; yy++) for (let xx = 0; xx < s.w; xx++) if (s.px[yy * s.w + xx]) { const X = x + xx, Y = y + yy; if (X >= 0 && Y >= 0 && X < W && Y < H) solid[Y * W + X] = mark; } };
const clear = (s, x, y, allowWater = false) => { for (let yy = 0; yy < s.h; yy++) for (let xx = 0; xx < s.w; xx++) { if (!s.px[yy * s.w + xx]) continue; const X = x + xx, Y = y + yy; if (X < 0 || Y < 0 || X >= W || Y >= H) return false; const p = Y * W + X; if (solid[p] || (!allowWater && water[p])) return false; } return true; };
const onLand = (x, y) => x >= 0 && y >= 0 && x < W && y < H && S_gi[y * W + x] >= 0 && !S_under[y * W + x];
const places = [];
{
  const R = rng(1206);
  const geo = JSON.parse(fs.readFileSync(ROOT + 'public/data/places.geojson', 'utf8'));
  const list = geo.features.map((f) => {
    const [lng, lat] = f.geometry.coordinates, gx = Math.round(lngToGx(lng)), gy = Math.round(latToGy(lat)), i = gy * GW + gx, pr = f.properties;
    return { name: pr.name, kind: pr.kind, p: pr.priority, muni: pr.municipality, alt: pr.altitude ?? Math.round(rawH[i]), x: scrX(gx), y: scrY(i), i };
  }).filter((pl) => inside[pl.i]).sort((a, b) => b.p - a.p || a.y - b.y);
  const LAYOUT = {
    1: [[0, 0]], 2: [[-4, 0], [4, 1]], 3: [[-5, 1], [3, 2], [-1, -4]], 4: [[-6, 1], [2, 2], [-3, -4], [5, -3]],
    5: [[-8, 1], [0, 2], [8, 1], [-4, -4], [4, -4]], 7: [[-9, 1], [-1, 2], [7, 1], [-5, -4], [3, -4], [11, -3], [-13, -3]],
    town: [[-11, -10], [-3, -11], [5, -10], [13, -9], [-15, -5], [-7, -5], [9, -4], [17, -4], [-12, 1], [-4, 2], [4, 2], [12, 1], [-8, 6], [1, 7], [9, 6]],
  };
  for (const pl of list) {
    const town = pl.kind === 'town';
    const n = town ? 'town' : pl.p >= 3 ? 7 : pl.p === 2 ? (R() < 0.35 ? 5 : 4) : pl.kind === 'village' ? 3 : pl.kind === 'isolated_dwelling' ? 1 : R() < 0.3 ? 1 : 2;
    let top = pl.y, placed = 0;
    if (town) { // the lake, north of the town
      const cx = pl.x - 4, cy = pl.y - 21, rx = 9, ry = 4;
      for (let y = -ry; y <= ry; y++) for (let x = -rx; x <= rx; x++) { const e = (x * x) / (rx * rx + 2) + (y * y) / (ry * ry + 1); if (e > 1) continue; const p = (cy + y) * W + cx + x; water[p] = 3; solid[p] = 0; }
      lakeSpots.push([cx, cy]);
      put(SPR.boat, cx + 2, cy - 2, 2, 3);
    }
    LAYOUT[n].forEach(([dx, dy], k) => {
      let spr = SPR.houses[Math.floor(R() * 4)];
      if (pl.p <= 1 && R() < 0.5) spr = SPR.houses[3 + Math.floor(R() * 2)];
      if (R() < 0.12) spr = SPR.slateHouses[Math.floor(R() * 2)];
      if (pl.p >= 3 && !town && k === 4) spr = SPR.church;
      if (town && k === 5) spr = SPR.church;
      if (town && k === 6) spr = SPR.tower;
      if (pl.p === 1 && k === 1 && R() < 0.25) spr = SPR.barn;
      for (const [jx, jy] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [4, 1], [-4, 1], [3, -3], [-3, 3]]) {
        const x = pl.x + dx + jx - (spr.w >> 1), y = pl.y + dy + jy - spr.h + 1;
        if (!onLand(x + (spr.w >> 1), y + spr.h - 1)) continue;
        // houses may overlap a little (a row behind another) but not sit on water
        let hit = 0, wet = 0, area = 0; for (let yy = 0; yy < spr.h; yy++) for (let xx = 0; xx < spr.w; xx++) { const p = (y + yy) * W + x + xx; area++; if (solid[p]) hit++; if (water[p]) wet++; }
        if (hit / area > 0.34 || wet) continue;
        put([spr, spr], x, y, 2); placed++; top = Math.min(top, y);
        if (spr !== SPR.barn && spr !== SPR.tower && R() < 0.3) put(SPR.smoke, x + spr.w - 3, y - 4, 0, spr.h + 5);
        break;
      }
    });
    places.push({ n: pl.name, x: pl.x, y: pl.y, top, alt: pl.alt, p: pl.p, k: pl.kind, m: pl.muni });
  }
  // keep a little breathing room around buildings
  const near = new Uint8Array(W * H);
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) if (solid[y * W + x] === 2) for (let dy = -2; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) near[(y + dy) * W + x + dx] = 1;
  for (let p = 0; p < W * H; p++) if (near[p] && !solid[p]) solid[p] = 3;

  // hay on the stubble
  for (const [x, y, kind] of hayspots) { const s = kind === 1 && R() < 0.6 ? SPR.haystack : SPR.bale; const X = x - (s.w >> 1), Y = y - s.h + 1; if (clear(s, X, Y)) put([s, s], X, Y, 4); }
  // sheep on the high pastures, cows lower down
  const tryHerd = (frames, count, spread, okCls, hMin, hMax) => {
    const cx = Math.floor(R() * W), cy = Math.floor(R() * H); if (!onLand(cx, cy)) return 0;
    const i = S_gi[cy * W + cx]; if (!okCls.includes(cls[i]) || Hs[i] < hMin || Hs[i] > hMax || slope[i] > 22 || S_tone[cy * W + cx] < 2 || parcel[cy * W + cx]) return 0;
    let n = 0;
    for (let k = 0; k < count * 3 && n < count; k++) {
      const x = cx + Math.round((R() - 0.5) * spread * 2), y = cy + Math.round((R() - 0.5) * spread);
      if (!onLand(x, y) || !onLand(x + 5, y + 3)) continue; const j = S_gi[y * W + x]; if (!okCls.includes(cls[j]) || parcel[y * W + x]) continue;
      const s = frames[0]; let free = clear(s, x - 1, y - 1) && clear(s, x + 1, y + 1);
      if (!free) continue;
      const flip = R() < 0.5 ? frames : [frames[1], frames[0]];
      put(flip, x, y, 4); n++;
    }
    return n;
  };
  let flocks = 0, herds = 0;
  for (let k = 0; k < 6000 && flocks < 70; k++) if (tryHerd(SPR.sheep, 3 + Math.floor(R() * 5), 9, [PASTURE, MEADOW], 1350, 2450) >= 3) flocks++;
  for (let k = 0; k < 6000 && herds < 55; k++) if (tryHerd(R() < 0.6 ? SPR.cowBrown : SPR.cowWhite, 2 + Math.floor(R() * 3), 9, [MEADOW, FIELD], 950, 1900) >= 2) herds++;
  console.log('flocks', flocks, 'herds', herds, 'places', places.length, 'hay spots', hayspots.length);

  // boulders in the rock and on the high pastures
  for (let k = 0; k < 2600; k++) { const x = Math.floor(R() * W), y = Math.floor(R() * H); if (!onLand(x, y)) continue; const i = S_gi[y * W + x]; const c = cls[i]; if (!(c === ROCK || (c === PASTURE && R() < 0.25))) continue; const s = SPR.boulders[Math.floor(R() * 3)]; if (clear(s, x, y - s.h + 1)) put([s, s], x, y - s.h + 1, 4); }

  // trees. firs on a jittered brick grid wherever the photo shows forest, drawn back to front
  const treeAt = (s, bx, by) => { const x = bx - (s.w >> 1), y = by - s.h + 1; if (y < 0 || !clear(s, x, y)) return false; put([s, s], x, y, 0); return true; };
  for (const [x, y] of hedgeTrees) { const s = SPR.trees[1 + Math.floor(R() * 3)]; treeAt(s, x, y); }
  for (let row = 0, y0 = 0; y0 < H; row++, y0 += 3) for (let x0 = (row & 1) * 2; x0 < W; x0 += 5) {
    const x = x0 + Math.floor(hash(x0, y0, 61) * 3) - 1, y = y0 + Math.floor(hash(x0, y0, 62) * 2);
    if (!onLand(x, y)) continue;
    const p = y * W + x, i = S_gi[p], c = cls[i], r = hash(x0, y0, 63), r2 = hash(x0, y0, 64);
    if (parcel[p]) continue;
    const t = S_tone[p];
    if (c === FOREST) {
      const dens = forestDensity[i];
      if (dens < 0.75 && r > dens * 1.25) continue;
      const tone = t >= 3 ? 2 : t === 2 ? (r2 < 0.22 ? 2 : 1) : r2 < 0.25 ? 1 : 0;
      const high = Hs[i] > 2150;
      const shape = high ? (r < 0.5 ? 1 : 4) : dens < 0.8 ? (r2 < 0.5 ? 1 : 3) : r2 < 0.38 ? 0 : r2 < 0.62 ? 2 : r2 < 0.84 ? 3 : 1;
      if (Hs[i] < 1230 && r2 < 0.55) treeAt(SPR.trees[Math.floor(r * 3)], x, y); // broadleaf woods on the valley floor
      else treeAt(SPR.firs[tone][shape], x, y);
    } else if (c === MEADOW || c === PASTURE || c === FIELD) {
      const nearForest = forestDensity[i] > 0.12;
      const chance = c === PASTURE ? (nearForest ? 0.08 : 0.012) : c === FIELD ? 0.012 : nearForest ? 0.12 : 0.022;
      if (r > chance) continue;
      if (Hs[i] < 1450 && r2 < 0.75) treeAt(SPR.trees[Math.floor(r2 * 4) % 3], x, y);
      else treeAt(SPR.firs[t >= 2 ? 2 : 1][c === PASTURE ? 4 : r2 < 0.5 ? 1 : 3], x, y);
    }
  }
  // alders and poplars along the rivers of the plain
  for (let y = 4; y < H - 1; y++) for (let x = 3; x < W - 3; x++) {
    const p = y * W + x; if (water[p] !== 2 || water[p - W]) continue;
    const i = S_gi[p]; if (i < 0 || Hs[i] > 1400 || hash(x, y, 71) > 0.2) continue;
    const s = SPR.trees[1 + Math.floor(hash(x, y, 72) * 3)];
    treeAt(s, x + Math.floor(hash(x, y, 73) * 3) - 1, y - 1 - Math.floor(hash(x, y, 74) * 2));
  }
  sprites.sort((a, b) => a.z - b.z || a.x - b.x);
}

// ---------- 10. the two frames ----------
function renderFrame(frame) {
  const out = Uint8Array.from(P);
  for (let p = 0; p < W * H; p++) if (water[p]) out[p] = waterColour(p, frame);
  for (const [cx, cy] of lakeSpots) { // a rim of reeds around the town lake
    for (let y = cy - 6; y <= cy + 6; y++) for (let x = cx - 11; x <= cx + 11; x++) { const p = y * W + x; if (water[p] || !(water[p - 1] || water[p + 1] || water[p + W])) continue; if (S_gi[p] >= 0) out[p] = K[water[p + W] ? 'd' : 'e']; }
  }
  for (const s of sprites) { const f = s.frames[frame]; for (let yy = 0; yy < f.h; yy++) for (let xx = 0; xx < f.w; xx++) { const c = f.px[yy * f.w + xx]; if (!c) continue; const X = s.x + xx, Y = s.y + yy; if (X >= 0 && Y >= 0 && X < W && Y < H) out[Y * W + X] = c; } }
  return out;
}
const frameA = renderFrame(0), frameB = renderFrame(1);

// ---------- 11. title banner ----------
function stamp(buf, bw, spr, x, y) { for (let yy = 0; yy < spr.h; yy++) for (let xx = 0; xx < spr.w; xx++) { const c = spr.px[yy * spr.w + xx]; if (c) buf[(y + yy) * bw + x + xx] = c; } }
function makeBanner(text) {
  const tw = textWidth(text) * 2, padX = 9, bodyW = tw + padX * 2, tail = 11, bh = 27, w = bodyW + tail * 2, h = bh + 6;
  const px = new Uint8Array(w * h), set = (x, y, k) => { if (x >= 0 && y >= 0 && x < w && y < h) px[y * w + x] = K[k]; };
  // tails, folded behind the ribbon and hanging a little lower
  for (const side of [0, 1]) for (let y = 0; y < bh - 4; y++) for (let x = 0; x < tail + 3; x++) {
    const notch = Math.abs(y - (bh - 5) / 2) < (tail - x) * 0.55 && x < 5; if (notch) continue;
    const X = side ? w - 1 - x : x, Y = y + 9;
    const edge = y === 0 || y === bh - 5 || x === 0 || (Math.abs(y - (bh - 5) / 2) < (tail - (x - 1)) * 0.55 && x - 1 < 5);
    set(X, Y, edge ? 'm' : y < 3 ? 'r' : 'R');
  }
  for (let y = 0; y < bh; y++) for (let x = 0; x < bodyW; x++) {
    const edge = x === 0 || y === 0 || x === bodyW - 1 || y === bh - 1;
    set(tail + x, y, edge ? 'm' : y === 1 ? 'P' : y >= bh - 4 ? 'R' : 'r');
  }
  for (const [dx, dy, k] of [[1, 2, 'R'], [0, 2, 'R'], [1, 0, 'R'], [0, 0, 'C']]) drawText(text, tail + padX + dx, 2 + dy - 2, (x, y) => set(x, y, k), 2);
  // re-ink the top highlight of the letters in white for a little shine
  drawText(text, tail + padX, 0, (x, y) => { if (y % 2 === 0 && px[(y - 1) * w + x] !== K['C']) set(x, y, 'W'); }, 2);
  return { w, h, px };
}
const banner = makeBanner('La Cerdanya');

// ---------- 12. clouds ----------
function makeCloud(w, h, seed, levels = 2) {
  // a heap of round puffs: a wide row on a flat base, then narrower rows piled on top
  const R = rng(seed), puffs = [], base = h - 2, step = (h - 4) / (levels + 0.55);
  let mid = w / 2;
  for (let l = 0; l < levels; l++) {
    const r0 = step * (l === 0 ? 0.78 : 0.86), hw = Math.max(step * 0.7, (w / 2 - r0 * 1.25) * (1 - l / levels) ** 0.8);
    mid += (R() - 0.5) * hw * 0.5; mid = Math.max(hw + r0 * 1.2, Math.min(w - hw - r0 * 1.2, mid));
    const n = Math.max(1, Math.round((2 * hw) / (r0 * 1.15)));
    for (let k = 0; k < n; k++) {
      const r = r0 * (0.78 + R() * 0.42), cx = Math.max(r + 0.5, Math.min(w - r - 0.5, mid - hw + ((k + 0.5) / n) * 2 * hw + (R() - 0.5) * r0 * 0.5));
      puffs.push([cx, Math.max(r + 0.5, base - r * 0.55 - l * step + (R() - 0.5) * step * 0.3), r]);
    }
  }
  const px = new Uint8Array(w * h), mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (y > base) continue; let best = -9, inAny = false;
    for (const [cx, cy, r] of puffs) { const dx = x + 0.5 - cx, dy = y + 0.5 - cy; if (dx * dx + dy * dy > r * r) continue; inAny = true; const v = (-dx * 0.5 - dy * 0.86) / r; if (v > best) best = v; }
    if (!inAny) continue;
    mask[y * w + x] = 1;
    const v = best * 0.75 + ((base - y) / h) * 0.55 + (bay(x, y) - 0.5) * 0.16;
    px[y * w + x] = K[v > 0.3 ? 'W' : v > -0.02 ? 's' : 'L'];
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = y * w + x; if (!mask[p]) continue; if (y === 0 || !mask[p - w]) px[p] = K['W']; else if (y + 1 >= h || !mask[p + w]) px[p] = K['L']; }
  // the shape its shadow takes on the ground: flattened, with a dithered rim
  const sh = Math.max(6, Math.round(h * 0.75)), spx = new Uint8Array(w * sh);
  const m = (x, y) => x >= 0 && y >= 0 && x < w && y < sh && mask[Math.min(h - 1, Math.round((y / sh) * h)) * w + x];
  for (let y = 0; y < sh; y++) for (let x = 0; x < w; x++) { if (!m(x, y)) continue; const core = m(x - 2, y) && m(x + 2, y) && m(x, y - 2) && m(x, y + 2) && m(x - 1, y - 1) && m(x + 1, y + 1); if (core || ((x + y) & 1) === 0) spx[y * w + x] = K['5']; }
  return { w, h, px, shadow: { w, h: sh, px: spx } };
}

// ---------- 13. sky strip: azure bands and a far sea of clouds ----------
const SKY_W = 480, SKY_H = H;
const sky = new Uint8Array(SKY_W * SKY_H);
{
  const stops = [[0.0, '6'], [0.3, '7'], [0.6, '8']]; // where each band begins (fraction of height)
  const bandH = 40 / SKY_H;
  for (let y = 0; y < SKY_H; y++) for (let x = 0; x < SKY_W; x++) {
    const t = y / SKY_H; let key = stops[0][1];
    for (let k = 1; k < stops.length; k++) { const edge = stops[k][0]; if (t > edge - bandH + bandH * bay(x, y >> 1)) key = stops[k][1]; }
    sky[y * SKY_W + x] = K[key];
  }
  const wrapStamp = (c, x, y, remap) => { for (let yy = 0; yy < c.h; yy++) for (let xx = 0; xx < c.w; xx++) { let v = c.px[yy * c.w + xx]; if (!v) continue; if (remap) v = remap[v] ?? v; const Y = y + yy; if (Y < 0 || Y >= SKY_H) continue; sky[Y * SKY_W + ((((x + xx) % SKY_W) + SKY_W) % SKY_W)] = v; } };
  const R = rng(77);
  // far towers of cumulus standing on the horizon, a little dimmed by distance
  const far = { [K['W']]: K['s'], [K['s']]: K['L'], [K['L']]: K['8'] };
  const towers = [[30, 96, 120], [150, 70, 78], [232, 120, 150], [372, 84, 96], [440, 60, 64]];
  for (const [x, w, h] of towers) wrapStamp(makeCloud(w, h, 500 + x, Math.round(h / 22)), x, SKY_H - 44 - h, far);
  // haze where the far clouds meet the sea
  for (let y = SKY_H - 58; y < SKY_H; y++) for (let x = 0; x < SKY_W; x++) if (y > SKY_H - 46 - 12 * bay(x, y)) sky[y * SKY_W + x] = K['s'];
  // the near row, wrapping around the strip
  for (let k = 0; k < 8; k++) { const w = 72 + Math.floor(R() * 56), h = 30 + Math.floor(R() * 16); wrapStamp(makeCloud(w, h, 600 + k), Math.round((k / 8) * SKY_W + R() * 24), SKY_H - 20 - h + Math.floor(R() * 10)); }
  for (let y = SKY_H - 20; y < SKY_H; y++) for (let x = 0; x < SKY_W; x++) { const p = y * SKY_W + x; if (y > SKY_H - 9 - 7 * bay(x, y)) sky[p] = K['W']; else if (sky[p] === K['s'] || sky[p] === K['8']) sky[p] = K['W']; }
}

// ---------- 14. write everything ----------
const colours = PALETTE.map((c) => rgbOf(c.hex));
const bannerPos = { x: Math.min(W - banner.w - 12, OX + 618), y: H - banner.h - 22 };
// towering cumulus standing behind the mountains: they fill only what the land leaves empty
const behind = new Uint8Array(W * H);
for (const [x, y, w, h, seed] of [[366, 44, 150, 150, 31], [668, 62, 150, 124, 32], [70, 196, 176, 136, 36], [806, 440, 120, 150, 34]]) stamp(behind, W, makeCloud(w, h, seed, Math.round(h / 24)), x, y);
for (const f of [frameA, frameB]) { for (let p = 0; p < W * H; p++) if (!f[p]) f[p] = behind[p]; stamp(f, W, banner, bannerPos.x, bannerPos.y); }
const diff = new Uint8Array(W * H); let changed = 0;
for (let p = 0; p < W * H; p++) if (frameB[p] !== frameA[p]) { diff[p] = frameB[p]; changed++; }
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(OUT + 'art.png', encodeIndexedPNG(frameA, W, H, colours));
fs.writeFileSync(OUT + 'artb.png', encodeIndexedPNG(diff, W, H, colours));
fs.writeFileSync(OUT + 'sky.png', encodeIndexedPNG(sky, SKY_W, SKY_H, colours));
// cloud sheet: each cloud with its shadow shape under it
const cloudSpecs = [[104, 50, 11], [78, 38, 12], [124, 58, 13], [64, 32, 14], [92, 46, 15]];
const clouds = cloudSpecs.map(([w, h, seed]) => makeCloud(w, h, seed));
// one sheet, sprites stacked in a column: each cloud with its shadow shape, then balloons and birds
const stack = []; for (const c of clouds) stack.push(c, c.shadow); stack.push(...SPR.balloons, SPR.balloonShadow, ...SPR.birds);
const sheetW = Math.max(...stack.map((c) => c.w)), sheetH = stack.reduce((sum, c) => sum + c.h + 1, 0);
const sheet = new Uint8Array(sheetW * sheetH); const sheetY = new Map();
{ let y = 0; for (const c of stack) { stamp(sheet, sheetW, c, 0, y); sheetY.set(c, y); y += c.h + 1; } }
const rect = (c) => ({ y: sheetY.get(c), w: c.w, h: c.h });
const cloudRects = clouds.map((c) => ({ w: c.w, h: c.h, y: sheetY.get(c), sy: sheetY.get(c.shadow), sh: c.shadow.h }));
fs.writeFileSync(OUT + 'clouds.png', encodeIndexedPNG(sheet, sheetW, sheetH, colours));
const puig = places.find((p) => p.k === 'town');
fs.writeFileSync(OUT + 'data.json', JSON.stringify({
  w: W, h: H, skyW: SKY_W, skyTop: PALETTE[INDEX['6'] - 1].hex, skyBottom: PALETTE[INDEX['W'] - 1].hex,
  home: { x: puig.x, y: puig.y }, balloons: SPR.balloons.map(rect), balloonShadow: rect(SPR.balloonShadow), birds: SPR.birds.map(rect), banner: { x: bannerPos.x, y: bannerPos.y, w: banner.w, h: banner.h }, clouds: cloudRects, places,
}));
const size = (f) => (fs.statSync(OUT + f).size / 1024).toFixed(0) + ' KB';
console.log('art.png', size('art.png'), '| artb.png', size('artb.png'), `(${changed} px change)`, '| sky.png', size('sky.png'), '| clouds.png', size('clouds.png'), '| data.json', size('data.json'));
