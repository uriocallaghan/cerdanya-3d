// Puntillisme — offline bake.
//
//   node scripts/propostes/puntets/bake.mjs [debugDir]
//
// Reads the shared tiles (z11 elevation + inset mask, z12 orthophoto) and the
// places, and writes four small files into public/propostes/puntets/:
//
//   alt.webp      1280×1024 lossless. R,G = elevation (metres*8, 16 bit),
//                 B = 255 inside the territory. ~56 m per pixel.
//   cover.png     2560×2048, 8 bit. One land-cover "recipe" id per pixel
//                 (0 = outside). ~28 m per pixel. The orthophoto is only used
//                 as information to decide these ids; it is never shipped.
//   to.webp       1280×1024 lossy grey: local tone of the orthophoto relative
//                 to its land cover (128 = typical). Gives the painter the
//                 small shapes: gullies, clumps of trees, furrows.
//   llocs.json    the places, compact, and the centre lines of the main rivers.
//
// The dots themselves are generated in the browser (worker.js) from these.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { createCanvas } from '@napi-rs/canvas';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const PUB = path.join(ROOT, 'public');
const OUT = path.join(PUB, 'propostes/puntets');
const DEBUG = process.argv[2] || null;

// ── geometry of the mosaics ────────────────────────────────────────────────
const Z1 = 11, X0 = 1032, X1 = 1036, Y0 = 755, Y1 = 758;
const W1 = (X1 - X0 + 1) * 256, H1 = (Y1 - Y0 + 1) * 256; // 1280×1024
const W2 = W1 * 2, H2 = H1 * 2; // z12
const lon2px = (lon, z) => ((lon + 180) / 360) * 2 ** z * 256 - X0 * 2 ** (z - Z1) * 256;
const lat2py = (lat, z) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z * 256 - Y0 * 2 ** (z - Z1) * 256;
};
const M_PX1 = (40075016.686 * Math.cos((42.45 * Math.PI) / 180)) / (2 ** Z1 * 256); // ≈56.4 m

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash2 = (x, y) => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y) => 0.5 * vnoise(x, y) + 0.3 * vnoise(x * 2.1 + 7, y * 2.1 + 3) + 0.2 * vnoise(x * 4.3 + 1, y * 4.3 + 9);

async function mosaic(dir, z, x0, x1, y0, y1) {
  const W = (x1 - x0 + 1) * 256, H = (y1 - y0 + 1) * 256, comps = [];
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++) {
      const p = path.join(dir, String(z), String(x), `${y}.webp`);
      if (fs.existsSync(p)) comps.push({ input: p, left: (x - x0) * 256, top: (y - y0) * 256 });
    }
  const data = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(comps).raw().toBuffer();
  return data;
}
function box(src, W, H, r) {
  const tmp = new Float32Array(W * H), out = new Float32Array(W * H), n = 2 * r + 1;
  for (let y = 0; y < H; y++) {
    const o = y * W; let s = 0;
    for (let k = -r; k <= r; k++) s += src[o + clamp(k, 0, W - 1)];
    for (let x = 0; x < W; x++) { tmp[o + x] = s / n; s += src[o + Math.min(W - 1, x + r + 1)] - src[o + Math.max(0, x - r)]; }
  }
  for (let x = 0; x < W; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[clamp(k, 0, H - 1) * W + x];
    for (let y = 0; y < H; y++) { out[y * W + x] = s / n; s += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x]; }
  }
  return out;
}
/** Bilinear sample of a z11 plane at z12 pixel centre. */
function up2(src) {
  const out = new Float32Array(W2 * H2);
  for (let y = 0; y < H2; y++) {
    const sy = clamp((y + 0.5) / 2 - 0.5, 0, H1 - 1), y0 = Math.floor(sy), y1 = Math.min(H1 - 1, y0 + 1), fy = sy - y0;
    for (let x = 0; x < W2; x++) {
      const sx = clamp((x + 0.5) / 2 - 0.5, 0, W1 - 1), x0 = Math.floor(sx), x1 = Math.min(W1 - 1, x0 + 1), fx = sx - x0;
      const a = src[y0 * W1 + x0], b = src[y0 * W1 + x1], c = src[y1 * W1 + x0], d = src[y1 * W1 + x1];
      out[y * W2 + x] = a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    }
  }
  return out;
}

// ── recipe ids (must match RECIPES in worker.js) ──────────────────────────
export const C = {
  OUT: 0,
  MEADOW: 1, // slope meadow, fresh green
  ALPINE: 2, // high pasture, yellower
  DRY: 3, // sunny dry slope: golden green
  FIR: 4, // dark conifer forest
  WOOD: 5, // lighter woodland, riverside trees
  ROCK: 6,
  SNOW: 7,
  WATER: 8,
  ROOF: 9, // village
  SCREE: 10, // rock mixed with grass
  FIELD: 16, // 16.. : 5 field kinds × 3 variants
};
const FIELD_KINDS = 5; // 0 lush green, 1 yellow-green, 2 gold, 3 straw, 4 earth
const FIELD_VARIANTS = 3;

console.time('bake');
// ── 1. elevation, mask ─────────────────────────────────────────────────────
const demRaw = await mosaic(path.join(PUB, 'tiles/v2/dem'), Z1, X0, X1, Y0, Y1);
const insRaw = await mosaic(path.join(PUB, 'tiles/v2/inset'), Z1, X0, X1, Y0, Y1);
const N1 = W1 * H1, N2 = W2 * H2;
const h1 = new Float32Array(N1), in1 = new Uint8Array(N1);
for (let i = 0; i < N1; i++) {
  const e = demRaw[i * 4] * 256 + demRaw[i * 4 + 1] + demRaw[i * 4 + 2] / 256 - 32768;
  h1[i] = demRaw[i * 4 + 3] ? Math.max(0, e) : 0;
  const m = insRaw[i * 4] * 256 + insRaw[i * 4 + 1] + insRaw[i * 4 + 2] / 256 - 32768;
  in1[i] = insRaw[i * 4 + 3] && m > 1 ? 1 : 0;
}
// small holes in the outline (enclaves, slivers) are filled: flood the outside from the frame
{
  const seen = new Uint8Array(N1), q = new Int32Array(N1); let qa = 0, qb = 0;
  for (let x = 0; x < W1; x++) { q[qb++] = x; q[qb++] = (H1 - 1) * W1 + x; }
  for (let y = 0; y < H1; y++) { q[qb++] = y * W1; q[qb++] = y * W1 + W1 - 1; }
  for (let k = 0; k < qb; k++) seen[q[k]] = 1;
  while (qa < qb) {
    const i = q[qa++], x = i % W1, y = (i / W1) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W1 || Y >= H1) continue;
      const j = Y * W1 + X; if (seen[j] || in1[j]) continue; seen[j] = 1; q[qb++] = j;
    }
  }
  let holes = 0;
  for (let i = 0; i < N1; i++) if (!in1[i] && !seen[i]) { in1[i] = 1; holes++; }
  // elevation inside the holes may be missing (0 m): diffuse it in from around
  for (let it = 0; it < 60; it++) {
    let bad = 0;
    for (let y = 1; y < H1 - 1; y++) for (let x = 1; x < W1 - 1; x++) {
      const i = y * W1 + x; if (!in1[i] || h1[i] > 300) continue;
      let s = 0, n = 0; for (const d of [-1, 1, -W1, W1]) if (h1[i + d] > 300) { s += h1[i + d]; n++; }
      if (n) h1[i] = s / n; else bad++;
    }
    if (!bad) break;
  }
  console.log('filled hole pixels:', holes);
}
let hmin = 1e9, hmax = 0, inside = 0;
for (let i = 0; i < N1; i++) if (in1[i]) { inside++; if (h1[i] < hmin) hmin = h1[i]; if (h1[i] > hmax) hmax = h1[i]; }
console.log(`inside ${inside} px = ${((inside * M_PX1 * M_PX1) / 1e6).toFixed(0)} km², elevation ${hmin.toFixed(0)}..${hmax.toFixed(0)} m, ${M_PX1.toFixed(1)} m/px`);

// slope (degrees) and aspect at z11, on a lightly smoothed surface
const hs = box(h1, W1, H1, 1);
const slope1 = new Float32Array(N1), north1 = new Float32Array(N1);
for (let y = 1; y < H1 - 1; y++)
  for (let x = 1; x < W1 - 1; x++) {
    const i = y * W1 + x;
    const dx = (hs[i + 1] - hs[i - 1]) / (2 * M_PX1), dy = (hs[i + W1] - hs[i - W1]) / (2 * M_PX1);
    slope1[i] = (Math.atan(Math.hypot(dx, dy)) * 180) / Math.PI;
    // downhill direction is (-dx,-dy); y grows to the south → north-facing when dy > 0
    north1[i] = dy / (Math.hypot(dx, dy) + 1e-6);
  }
const broadSlope1 = box(slope1, W1, H1, 3);

// ── 2. rivers: priority-flood + D8 flow accumulation ───────────────────────
const riverW = new Float32Array(N1); // 0 none, else line width in z12 px
const down = new Int32Array(N1).fill(-1);
{
  const filled = new Float32Array(N1), done = new Uint8Array(N1);
  // binary heap of cell indices keyed by filled height
  const heap = new Int32Array(N1 + 1); let hn = 0;
  const push = (i) => { let k = ++hn; heap[k] = i; while (k > 1 && filled[heap[k >> 1]] > filled[heap[k]]) { const t = heap[k]; heap[k] = heap[k >> 1]; heap[k >> 1] = t; k >>= 1; } };
  const pop = () => { const top = heap[1]; heap[1] = heap[hn--]; let k = 1; for (;;) { let m = k; const l = k * 2, r = l + 1; if (l <= hn && filled[heap[l]] < filled[heap[m]]) m = l; if (r <= hn && filled[heap[r]] < filled[heap[m]]) m = r; if (m === k) break; const t = heap[k]; heap[k] = heap[m]; heap[m] = t; k = m; } return top; };
  const NB = [-1, 1, -W1, W1, -W1 - 1, -W1 + 1, W1 - 1, W1 + 1];
  // seeds: inside cells that touch the outside
  for (let y = 1; y < H1 - 1; y++) for (let x = 1; x < W1 - 1; x++) {
    const i = y * W1 + x; if (!in1[i]) continue;
    if (!in1[i - 1] || !in1[i + 1] || !in1[i - W1] || !in1[i + W1]) { filled[i] = h1[i]; done[i] = 1; push(i); }
  }
  const order = [];
  while (hn) {
    const i = pop(); order.push(i);
    for (const d of NB) {
      const j = i + d; if (!in1[j] || done[j]) continue;
      filled[j] = Math.max(h1[j], filled[i] + 0.01); done[j] = 1; down[j] = i; push(j);
    }
  }
  const acc = new Float32Array(N1).fill(1);
  for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; if (down[i] >= 0) acc[down[i]] += acc[i]; }
  const km2 = (c) => (c * M_PX1 * M_PX1) / 1e6;
  for (let i = 0; i < N1; i++) {
    if (!in1[i]) continue;
    const a = km2(acc[i]);
    if (a > 22 && h1[i] < 2000) riverW[i] = a > 420 ? 3.4 : a > 150 ? 2.6 : a > 60 ? 1.9 : 1.3;
  }
}
// draw the rivers at z12 as smooth-ish polylines
const rivCan = createCanvas(W2, H2), rctx = rivCan.getContext('2d');
rctx.lineCap = 'round'; rctx.strokeStyle = '#fff';
for (let i = 0; i < N1; i++) {
  if (!riverW[i] || down[i] < 0) continue;
  const j = down[i];
  rctx.lineWidth = riverW[i];
  rctx.beginPath();
  rctx.moveTo((i % W1) * 2 + 1, Math.floor(i / W1) * 2 + 1);
  rctx.lineTo((j % W1) * 2 + 1, Math.floor(j / W1) * 2 + 1);
  rctx.stroke();
}
const rivPix = rctx.getImageData(0, 0, W2, H2).data;

// ── 3. orthophoto features ─────────────────────────────────────────────────
const ortho = await mosaic(path.join(PUB, 'tiles/v2/imagery'), 12, X0 * 2, X1 * 2 + 1, Y0 * 2, Y1 * 2 + 1);
// sector raster: 1 = Spanish orthophoto (ICGC), 2 = French (IGN)
const places = JSON.parse(fs.readFileSync(path.join(PUB, 'data/places.geojson'), 'utf8')).features;
const munis = JSON.parse(fs.readFileSync(path.join(PUB, 'data/municipalities.geojson'), 'utf8')).features;
const secCan = createCanvas(W2, H2), sctx = secCan.getContext('2d');
sctx.fillStyle = '#000'; sctx.fillRect(0, 0, W2, H2);
const SPANISH = new Set(munis.filter((f) => /idescat|icgc|Catalunya|municat/i.test(JSON.stringify(f.properties)) || f.properties.sector === 'baixa').map((f) => f.properties.name));
for (const pass of [2, 1])
  for (const f of munis) {
    const sec = SPANISH.has(f.properties.name) ? 1 : 2;
    if (sec !== pass) continue;
    sctx.fillStyle = sec === 1 ? '#f00' : '#00f';
    sctx.strokeStyle = sctx.fillStyle; sctx.lineWidth = 6;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) {
      sctx.beginPath();
      for (const ring of poly) { ring.forEach(([lo, la], k) => (k ? sctx.lineTo(lon2px(lo, 12), lat2py(la, 12)) : sctx.moveTo(lon2px(lo, 12), lat2py(la, 12)))); sctx.closePath(); }
      sctx.fill('evenodd');
      if (pass === 2) sctx.stroke(); // grow France under the gaps; Spain is painted on top, exact
    }
  }
const secPix = sctx.getImageData(0, 0, W2, H2).data;

const h2 = up2(h1), slope2 = up2(slope1), bslope2 = up2(broadSlope1), north2 = up2(north1);
const in2 = new Uint8Array(N2), sec2 = new Uint8Array(N2);
const L = new Float32Array(N2), G = new Float32Array(N2), Wm = new Float32Array(N2);
for (let y = 0; y < H2; y++)
  for (let x = 0; x < W2; x++) {
    const i = y * W2 + x, o = i * 4;
    in2[i] = in1[(y >> 1) * W1 + (x >> 1)];
    if (!in2[i]) continue;
    sec2[i] = secPix[o] > 128 ? 1 : 2;
    let r = ortho[o], g = ortho[o + 1], b = ortho[o + 2];
    if (ortho[o + 3] < 200) { r = g = b = 90; }
    const s = r + g + b + 1;
    L[i] = s / 3;
    G[i] = (2 * g - r - b) / s; // greenness, chromatic
    Wm[i] = (r - b) / s; // warmth
  }
// per-sector normalisation: make the two photo sources comparable
function pct(arr, sel, qs) {
  const v = []; for (let i = 0; i < N2; i += 7) if (sel(i)) v.push(arr[i]);
  v.sort((a, b) => a - b); return qs.map((q) => v[Math.floor(q * (v.length - 1))]);
}
const stat = {};
for (const s of [1, 2]) {
  const sel = (i) => sec2[i] === s;
  stat[s] = { L: pct(L, sel, [0.05, 0.5, 0.95]), G: pct(G, sel, [0.05, 0.5, 0.95]), W: pct(Wm, sel, [0.05, 0.5, 0.95]) };
  console.log('sector', s, JSON.stringify(stat[s], (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v)));
}
const Ln = new Float32Array(N2), Gn = new Float32Array(N2), Wn = new Float32Array(N2);
for (let i = 0; i < N2; i++) {
  if (!in2[i]) continue;
  const st = stat[sec2[i]];
  Ln[i] = (L[i] - st.L[0]) / (st.L[2] - st.L[0]); // 0 = dark 5 %, 1 = bright 95 %
  Gn[i] = (G[i] - st.G[1]) / (st.G[2] - st.G[0]);
  Wn[i] = (Wm[i] - st.W[1]) / (st.W[2] - st.W[0]);
}
const Lb = box(Ln, W2, H2, 2), Gb = box(Gn, W2, H2, 2), Lwide = box(Ln, W2, H2, 12);

// ── 4. land cover ──────────────────────────────────────────────────────────
const cls = new Uint8Array(N2), fieldKind = new Int8Array(N2).fill(-1);
for (let y = 0; y < H2; y++)
  for (let x = 0; x < W2; x++) {
    const i = y * W2 + x;
    if (!in2[i]) continue;
    const e = h2[i], sl = slope2[i], bsl = bslope2[i], nf = north2[i], l = Lb[i], g = Gb[i], fr = sec2[i] === 2;
    const n1 = fbm(x / 23, y / 23), n2 = fbm(x / 7 + 40, y / 7 + 11);
    let c;
    const snowLine = 2690 - 140 * nf + (n1 - 0.5) * 260 + (n2 - 0.5) * 120;
    const dark = l < (fr ? 0.34 : 0.3) + (n2 - 0.5) * 0.06;
    const plain = bsl < (fr ? 7.5 : 8.5) && e < (fr ? 1720 : 1420);
    if (e > snowLine && sl < 50) c = C.SNOW;
    else if (L[i] < 34 && sl < 4 && e > 1500 && l < 0.12) c = C.WATER;
    else if (e > 2250 + (n1 - 0.5) * 300 && (sl > 31 || l > 0.78)) c = C.ROCK;
    else if (sl > 41 && e > 1500) c = C.ROCK;
    else if (e > 2380 + (n1 - 0.5) * 240) c = sl > 22 || n2 > 0.56 ? C.SCREE : C.ALPINE;
    else if (dark && e < 2420 + (n1 - 0.5) * 160) c = e > 1450 || nf > 0.25 ? C.FIR : C.WOOD;
    else if (plain) {
      // field kinds from tone and greenness of the photograph
      c = C.FIELD;
    } else if (e > 1950 + (n1 - 0.5) * 200) c = C.ALPINE;
    else if (nf < -0.15 && l > 0.52 && e < 1900) c = C.DRY;
    else c = C.MEADOW;
    cls[i] = c;
  }

// field kinds by rank inside each photo source: the real pattern of pale and dark parcels is kept,
// but the proportions are the painter's (a green valley with gold patches, whatever the season of the flight)
{
  const QS = [0.4, 0.66, 0.84, 0.93]; // lush | yellow-green | gold | straw | earth(special)
  for (const s of [1, 2]) {
    const sc = []; for (let i = 0; i < N2; i += 3) if (cls[i] === C.FIELD && sec2[i] === s) sc.push(Lb[i] - 0.55 * Gb[i]);
    sc.sort((a, b) => a - b);
    const th = QS.map((q) => sc[Math.floor(q * (sc.length - 1))]);
    for (let i = 0; i < N2; i++) {
      if (cls[i] !== C.FIELD || sec2[i] !== s) continue;
      const v = Lb[i] - 0.55 * Gb[i];
      fieldKind[i] = v < th[0] ? 0 : v < th[1] ? 1 : v < th[2] ? 2 : v < th[3] ? (Wn[i] > 0.08 ? 4 : 2) : 3;
    }
  }
}
// majority filter, twice: confident masses, no salt and pepper
function majority(src, r, keep) {
  const out = new Uint8Array(src), cnt = new Uint16Array(64);
  for (let y = r; y < H2 - r; y++)
    for (let x = r; x < W2 - r; x++) {
      const i = y * W2 + x; if (!src[i] || (keep && keep(src[i]))) continue;
      cnt.fill(0); let best = src[i], bn = 0;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const v = src[i + dy * W2 + dx]; if (v) cnt[v]++; }
      cnt[src[i]] += 1; // inertia
      for (let v = 1; v < 64; v++) if (cnt[v] > bn) { bn = cnt[v]; best = v; }
      out[i] = best;
    }
  return out;
}
let c2 = majority(majority(cls, 1), 1);
// field kinds: smooth separately so that fields become clean patches
{
  const fk = new Uint8Array(N2); for (let i = 0; i < N2; i++) fk[i] = c2[i] === C.FIELD && fieldKind[i] >= 0 ? fieldKind[i] + 1 : 0;
  // pixels that became FIELD through the majority filter get the nearest kind
  let f2 = majority(majority(fk, 1), 1);
  // split big same-kind regions into parcels with a jittered grid of seeds (a Voronoi patchwork)
  const CELL = 13; // ≈ 370 m
  const seed = (cx, cy) => [cx * CELL + hash2(cx, cy) * CELL, cy * CELL + hash2(cy + 91, cx - 17) * CELL];
  for (let y = 0; y < H2; y++)
    for (let x = 0; x < W2; x++) {
      const i = y * W2 + x; if (c2[i] !== C.FIELD) continue;
      let k = f2[i] ? f2[i] - 1 : fieldKind[i] >= 0 ? fieldKind[i] : 0;
      // nearest seed, slightly anisotropic so parcels are elongated along the valley (ENE)
      const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
      let bd = 1e9, bx = 0, by = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const [sx, sy] = seed(cx + dx, cy + dy);
        const ux = (x - sx) * 0.92 + (y - sy) * -0.39, uy = (x - sx) * 0.39 + (y - sy) * 0.92;
        const d = ux * ux * 0.55 + uy * uy * 1.5;
        if (d < bd) { bd = d; bx = cx + dx; by = cy + dy; }
      }
      const hv = hash2(bx * 7 + 3, by * 13 + 5);
      // some parcels change kind entirely (the patchwork must read even where the photo is bland)
      const hk = hash2(bx * 31 + 1, by * 17 + 9);
      if (hk < 0.14) k = k === 0 ? 1 : k === 1 ? 2 : k === 2 ? 1 : k === 3 ? 2 : 1;
      else if (hk > 0.9) k = k <= 1 ? 0 : k === 2 ? 3 : 1;
      c2[i] = C.FIELD + k * FIELD_VARIANTS + Math.floor(hv * FIELD_VARIANTS);
    }
}
// rivers and villages go on top, after the smoothing (they are thin)
for (let i = 0; i < N2; i++) if (in2[i] && rivPix[i * 4] > 110 && c2[i] !== C.SNOW && c2[i] !== C.ROCK) c2[i] = C.WATER;

const llocs = [];
const R = rng(20261112);
for (const f of places) {
  const p = f.properties, [lon, lat] = f.geometry.coordinates;
  const x = lon2px(lon, 12), y = lat2py(lat, 12);
  const xi = Math.round(x), yi = Math.round(y);
  const ok = xi > 2 && yi > 2 && xi < W2 - 2 && yi < H2 - 2 && in2[yi * W2 + xi];
  const alt = p.altitude ?? (ok ? Math.round(h2[yi * W2 + xi]) : null);
  // footprint radius in metres
  const rad = p.kind === 'town' ? 720 : p.priority >= 3 ? 430 : p.kind === 'village' ? (p.priority >= 2 ? 260 : 200) : p.kind === 'neighbourhood' ? 170 : p.kind === 'hamlet' ? 135 : 70;
  llocs.push({ n: p.name, lon: +lon.toFixed(5), lat: +lat.toFixed(5), a: alt, p: p.priority, k: p.kind[0], r: rad, m: p.municipality });
  if (!ok) continue;
  const rp = rad / (M_PX1 / 2), ext = Math.ceil(rp * 1.5), ph = R() * 50;
  for (let dy = -ext; dy <= ext; dy++)
    for (let dx = -ext; dx <= ext; dx++) {
      const X = xi + dx, Y = yi + dy; if (X < 0 || Y < 0 || X >= W2 || Y >= H2) continue;
      const i = Y * W2 + X; if (!in2[i] || c2[i] === C.WATER) continue;
      const d = Math.hypot(dx, dy) / rp;
      const lim = 0.62 + 0.75 * vnoise(X / 3.1 + ph, Y / 3.1 - ph); // ragged footprint
      // built-up pixels in the photograph are bright and not green: let them push the edge out
      const built = Ln[i] > 0.7 && Gn[i] < 0 ? 0.25 : 0;
      if (d < lim + built && (d < 0.45 || hash2(X, Y) < 0.82)) c2[i] = C.ROOF;
    }
}

// ── 5. tone: what the photograph adds inside each cover ───────────────────
const tone1 = new Float32Array(N1);
{
  const rel = new Float32Array(N2);
  for (let i = 0; i < N2; i++) rel[i] = in2[i] ? Ln[i] - Lwide[i] : 0;
  const relb = box(rel, W2, H2, 1);
  for (let y = 0; y < H1; y++) for (let x = 0; x < W1; x++) {
    const i = y * W1 + x, j = y * 2 * W2 + x * 2;
    const v = (relb[j] + relb[j + 1] + relb[j + W2] + relb[j + W2 + 1]) / 4;
    tone1[i] = clamp(128 + v * 330, 0, 255);
  }
}

// ── 6. write ───────────────────────────────────────────────────────────────
fs.mkdirSync(OUT, { recursive: true });
{
  const buf = Buffer.alloc(N1 * 3);
  for (let i = 0; i < N1; i++) {
    const q = Math.round(clamp(h1[i], 0, 8000) * 8);
    buf[i * 3] = q >> 8; buf[i * 3 + 1] = q & 255; buf[i * 3 + 2] = in1[i] ? 255 : 0;
  }
  await sharp(buf, { raw: { width: W1, height: H1, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(path.join(OUT, 'alt.webp'));
}
await sharp(Buffer.from(c2.buffer), { raw: { width: W2, height: H2, channels: 1 } }).png({ compressionLevel: 9, palette: false }).toFile(path.join(OUT, 'cover.png'));
{
  const t = Buffer.alloc(N1); for (let i = 0; i < N1; i++) t[i] = in1[i] ? Math.round(tone1[i]) : 128;
  await sharp(t, { raw: { width: W1, height: H1, channels: 1 } }).webp({ quality: 55, effort: 6 }).toFile(path.join(OUT, 'to.webp'));
}
// river centre lines (z11 pixel centres, ×2 → integers) of the main streams, so the painter can string
// beads of water along them even where a dot is far wider than the river
const rius = [];
for (let i = 0; i < N1; i++) if (riverW[i] >= 1.9) rius.push((i % W1) * 2 + 1, Math.floor(i / W1) * 2 + 1, riverW[i] >= 3.4 ? 3 : riverW[i] >= 2.6 ? 2 : 1);
fs.writeFileSync(path.join(OUT, 'llocs.json'), JSON.stringify({ llocs, rius }));
for (const f of ['alt.webp', 'cover.png', 'to.webp', 'llocs.json']) console.log(f, (fs.statSync(path.join(OUT, f)).size / 1024).toFixed(0) + ' KB');

// class histogram
const hist = {}; for (let i = 0; i < N2; i++) if (c2[i]) hist[c2[i]] = (hist[c2[i]] || 0) + 1;
const tot = Object.values(hist).reduce((a, b) => a + b, 0);
console.log(Object.entries(hist).map(([k, v]) => `${k}:${((v / tot) * 100).toFixed(1)}%`).join(' '));

if (DEBUG) {
  const COL = { 1: [120, 190, 80], 2: [190, 205, 100], 3: [215, 190, 90], 4: [25, 85, 70], 5: [60, 140, 70], 6: [170, 160, 185], 7: [255, 255, 255], 8: [40, 110, 230], 9: [235, 80, 40], 10: [160, 175, 150] };
  const FK = [[80, 175, 70], [165, 205, 80], [235, 200, 80], [240, 225, 150], [190, 140, 90]];
  const buf = Buffer.alloc(N2 * 3);
  for (let i = 0; i < N2; i++) {
    const c = c2[i]; let col = [255, 0, 255];
    if (c >= C.FIELD) { const k = Math.floor((c - C.FIELD) / FIELD_VARIANTS), v = (c - C.FIELD) % FIELD_VARIANTS; col = FK[k].map((q) => q * (0.86 + 0.09 * v)); } else if (c) col = COL[c];
    buf[i * 3] = col[0]; buf[i * 3 + 1] = col[1]; buf[i * 3 + 2] = col[2];
  }
  await sharp(buf, { raw: { width: W2, height: H2, channels: 3 } }).extract({ left: 500, top: 200, width: 1760, height: 1420 }).png().toFile(path.join(DEBUG, 'cover_debug.png'));
  await sharp(path.join(DEBUG, 'cover_debug.png')).resize(1200).jpeg({ quality: 88 }).toFile(path.join(DEBUG, 'cover_debug_small.jpg'));
  await sharp(path.join(DEBUG, 'cover_debug.png')).extract({ left: 560, top: 560, width: 800, height: 620 }).jpeg({ quality: 90 }).toFile(path.join(DEBUG, 'cover_debug_crop.jpg'));
}
console.timeEnd('bake');
