#!/usr/bin/env node
// Gouache painter for the Cerdanya valley.
//
// The browser never paints anything: this script turns the orthophoto and
// the relief into one big gouache painting and cuts it into XYZ tiles.
//
//   node scripts/propostes/gouache/paint.mjs            # paint + write tiles
//   node scripts/propostes/gouache/paint.mjs --preview <dir> [--no-tiles]
//
// Reads  public/tiles/v2/imagery, public/propostes/gouache/dem (z12, from
//        surround.mjs: run that first), public/data/*.geojson
// Writes public/propostes/gouache/tiles/{z}/{x}/{y}.webp
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { createCanvas } from '@napi-rs/canvas';
import {
  clamp,
  smooth,
  hex,
  mix,
  rng,
  mosaic,
  box,
  blur,
  resample,
  noise,
  kuwahara,
  saveJpeg,
} from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const PUB = path.join(ROOT, 'public');
const OUT = path.join(PUB, 'propostes/gouache/tiles');
const argv = process.argv.slice(2);
const PREVIEW = argv.includes('--preview') ? argv[argv.indexOf('--preview') + 1] : null;
const NO_TILES = argv.includes('--no-tiles');
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

// ───────────────────────────────────────────────────────── geometry
// Painted at z14 (≈7 m a pixel), so the closest views stay crisp on dense
// screens. Every size below that is in pixels is written for z13 and × S.
const Z = 14,
  S = 2 ** (Z - 13),
  X0 = 8262,
  X1 = 8291,
  Y0 = 6042,
  Y1 = 6067;
const W = (X1 - X0 + 1) * 256,
  H = (Y1 - Y0 + 1) * 256,
  N = W * H;
/** lng/lat → mosaic pixel */
const px = ([lng, lat]) => [
  ((lng + 180) / 360) * 2 ** Z * 256 - X0 * 256,
  (0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)) * 2 ** Z * 256 -
    Y0 * 256,
];
const METRES = (40075016.686 * Math.cos((42.45 * Math.PI) / 180)) / (2 ** Z * 256); // ≈7 m per pixel

// ───────────────────────────────────────────────────────── the palette
// Hand-picked gouache colours. Four light steps each: [deep shade, shade, mid, sunlit].
const P = {
  meadow: ['#35806f', '#4f9f6e', '#93cb5b', '#c4de6c'].map(hex),
  alp: ['#4a8088', '#69a67f', '#aecd6e', '#dde189'].map(hex),
  forest: ['#1c4a52', '#215a49', '#2f6f50', '#43895a'].map(hex),
  rock: ['#6d6fa8', '#9390c2', '#c6bfd8', '#ece4ea'].map(hex),
  snow: ['#a7b6ea', '#c7d5f6', '#f1f5ff', '#ffffff'].map(hex),
  water: ['#2c7fcf', '#3f98de', '#55b4ea', '#8fd3f4'].map(hex),
};
// Valley-floor patchwork, from ripe gold to deep hay green.
const FIELDS = {
  gold: ['#f6e59c', '#f1d778', '#e9c764', '#f8ecb4', '#eed08a'].map(hex),
  pale: ['#dfe38a', '#e6da86', '#cfe07c', '#d8d27a'].map(hex),
  green: ['#c6df70', '#acd762', '#92cc5b', '#78c059', '#5fb058'].map(hex), // light → deep
};
const ROOF = ['#cf5a3c', '#b84a34', '#de7447', '#c4533f'].map(hex);
const WALL = hex('#f8ecd0');

// ───────────────────────────────────────────────────────── inputs
log('loading orthophoto mosaic', W, '×', H);
const photo = await mosaic(path.join(PUB, 'tiles/v2/imagery'), Z, X0, X1, Y0, Y1);
const A = new Uint8Array(N);
let pr = new Float32Array(N),
  pg = new Float32Array(N),
  pb = new Float32Array(N);
for (let i = 0; i < N; i++) {
  pr[i] = photo.data[i * 4] / 255;
  pg[i] = photo.data[i * 4 + 1] / 255;
  pb[i] = photo.data[i * 4 + 2] / 255;
  A[i] = photo.data[i * 4 + 3];
}
photo.data = null;
// denoise the lossy tiles a little
pr = box(box(pr, W, H, 1), W, H, 1);
pg = box(box(pg, W, H, 1), W, H, 1);
pb = box(box(pb, W, H, 1), W, H, 1);

// Which orthophoto is which: France (IGN) is pale, Catalonia (ICGC) is dark and brown.
const muni = JSON.parse(fs.readFileSync(path.join(PUB, 'data/municipalities.geojson'), 'utf8'));
const places = JSON.parse(fs.readFileSync(path.join(PUB, 'data/places.geojson'), 'utf8'));
const IGN = new Float32Array(N);
{
  const c = createCanvas(W, H),
    ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  for (const f of muni.features) {
    if (f.properties.sector !== 'alta') continue;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const p of polys) {
      ctx.beginPath();
      for (const r of p) {
        r.forEach((pt, i) => {
          const [x, y] = px(pt);
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        });
        ctx.closePath();
      }
      ctx.fill('evenodd');
    }
  }
  const d = ctx.getImageData(0, 0, W, H).data;
  for (let i = 0; i < N; i++) IGN[i] = d[i * 4] / 255;
}

log('relief');
// z12 relief (real ground all round, see surround.mjs), one relief pixel per 4×4 painting pixels
const DZ = Z - 2,
  DW = W / 4,
  DH = H / 4,
  DN = DW * DH;
const dem = new Float32Array(DN);
const insideD = new Uint8Array(DN); // 1 inside the territory's outline
{
  const dx0 = Math.floor(X0 / 4),
    dy0 = Math.floor(Y0 / 4);
  const m = await mosaic(path.join(PUB, 'propostes/gouache/dem'), DZ, dx0, Math.floor(X1 / 4), dy0, Math.floor(Y1 / 4));
  const ox = (X0 - dx0 * 4) * 64,
    oy = (Y0 - dy0 * 4) * 64;
  for (let y = 0; y < DH; y++)
    for (let x = 0; x < DW; x++) {
      const j = ((y + oy) * m.W + x + ox) * 4;
      dem[y * DW + x] = m.data[j] * 256 + m.data[j + 1] + m.data[j + 2] / 256 - 32768;
      // the photo's alpha has pinholes: go by the majority, not by every pixel
      let k = 0;
      for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) if (A[(y * 4 + dy) * W + x * 4 + dx] > 128) k++;
      insideD[y * DW + x] = k >= 12 ? 1 : 0;
    }
}
const DW2 = DW / 2,
  DH2 = DH / 2,
  dem2 = new Float32Array(DW2 * DH2),
  inside2 = new Uint8Array(DW2 * DH2);
for (let y = 0; y < DH2; y++)
  for (let x = 0; x < DW2; x++) {
    const i = y * 2 * DW + x * 2;
    dem2[y * DW2 + x] = (dem[i] + dem[i + 1] + dem[i + DW] + dem[i + DW + 1]) / 4;
    inside2[y * DW2 + x] = insideD[i] + insideD[i + 1] + insideD[i + DW] + insideD[i + DW + 1] >= 3 ? 1 : 0;
  }
// Streams: where the water would run on this relief (priority-flood, every
// cell drains to the cell it was reached from), kept where the catchment is
// big enough to carry a river. Returned as chains of mosaic points.
// Traced on the relief at half its resolution (≈60 m): the finer grid splits
// the water into parallel threads and loses half the streams.
function traceRivers() {
  const DW = DW2,
    DH = DH2,
    DN = DW * DH,
    dem = dem2,
    insideD = inside2,
    F = (W / DW) | 0;
  const filled = Float32Array.from(dem),
    seen = new Uint8Array(DN),
    to = new Int32Array(DN).fill(-1),
    order = new Int32Array(DN);
  // binary heap of cell indices keyed by filled height
  const heap = new Int32Array(DN + 1);
  let hn = 0;
  const push = (c) => {
    let i = ++hn;
    heap[i] = c;
    while (i > 1 && filled[heap[i >> 1]] > filled[heap[i]]) {
      const t = heap[i >> 1];
      heap[i >> 1] = heap[i];
      heap[i] = t;
      i >>= 1;
    }
  };
  const pop = () => {
    const top = heap[1];
    heap[1] = heap[hn--];
    let i = 1;
    for (;;) {
      let m = i;
      const l = i * 2,
        r = l + 1;
      if (l <= hn && filled[heap[l]] < filled[heap[m]]) m = l;
      if (r <= hn && filled[heap[r]] < filled[heap[m]]) m = r;
      if (m === i) break;
      const t = heap[m];
      heap[m] = heap[i];
      heap[i] = t;
      i = m;
    }
    return top;
  };
  // the water leaves through the outline: seed with the ground just outside it
  for (let y = 0; y < DH; y++)
    for (let x = 0; x < DW; x++) {
      const i = y * DW + x;
      if (insideD[i]) continue;
      seen[i] = 1;
      let edge = 0;
      for (let dy = -1; dy <= 1 && !edge; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx,
            yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < DW && yy < DH && insideD[yy * DW + xx]) edge = 1;
        }
      if (edge) push(i);
    }
  let n = 0;
  while (hn) {
    const c = pop(),
      cx = c % DW,
      cy = (c / DW) | 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const xx = cx + dx,
          yy = cy + dy;
        if (xx < 0 || yy < 0 || xx >= DW || yy >= DH) continue;
        const j = yy * DW + xx;
        if (seen[j]) continue;
        seen[j] = 1;
        filled[j] = Math.max(dem[j], filled[c] + (dx && dy ? 0.014 : 0.01));
        to[j] = c;
        order[n++] = j;
        push(j);
      }
  }
  const acc = new Float32Array(DN);
  for (let k = n - 1; k >= 0; k--) {
    const j = order[k];
    acc[j] += 1;
    if (to[j] >= 0) acc[to[j]] += acc[j];
  }
  const MIN = 1700; // cells ≈ 5 km² of catchment
  const river = (i) => i >= 0 && insideD[i] && acc[i] >= MIN;
  const ups = new Uint8Array(DN);
  for (let i = 0; i < DN; i++) if (river(i) && river(to[i])) ups[to[i]]++;
  const chains = [];
  for (let i = 0; i < DN; i++) {
    if (!river(i) || ups[i] === 1) continue; // start at springs and confluences
    const pts = [],
      a0 = acc[i];
    let c = i,
      a1 = a0;
    for (;;) {
      pts.push([(c % DW) * F + F / 2, ((c / DW) | 0) * F + F / 2]);
      a1 = acc[c];
      const d = to[c];
      if (!river(d)) break;
      c = d;
      if (ups[c] !== 1) {
        pts.push([(c % DW) * F + F / 2, ((c / DW) | 0) * F + F / 2]);
        break;
      }
    }
    if (pts.length > 2) chains.push({ pts, size: Math.log2(((a0 + a1) / 2 / MIN) * 2) });
  }
  return chains;
}
const DM = METRES * 4; // metres per relief pixel
const demS = blur(dem, DW, DH, 2); // broad forms for the light (finer relief than z11: more modelling)
const elev = resample(box(dem, DW, DH, 1), DW, DH, W, H);

// ───────────────────────────────────────────────────────── painted light
// Late-afternoon sun from the west-southwest. The result is a 0..1 value that
// is later cut into three or four flat tones, never a grey hillshade.
const SUN_AZ = (252 * Math.PI) / 180,
  SUN_ALT = (36 * Math.PI) / 180,
  RELIEF = 2.3;
const sun = [
  Math.sin(SUN_AZ) * Math.cos(SUN_ALT),
  -Math.cos(SUN_AZ) * Math.cos(SUN_ALT), // image y points south
  Math.sin(SUN_ALT),
];
const lightD = new Float32Array(DN),
  slopeD = new Float32Array(DN),
  northD = new Float32Array(DN);
for (let y = 0; y < DH; y++)
  for (let x = 0; x < DW; x++) {
    const i = y * DW + x,
      xl = Math.max(0, x - 1),
      xr = Math.min(DW - 1, x + 1),
      yu = Math.max(0, y - 1),
      yd = Math.min(DH - 1, y + 1);
    const gx = (demS[y * DW + xr] - demS[y * DW + xl]) / ((xr - xl) * DM),
      gy = (demS[yd * DW + x] - demS[yu * DW + x]) / ((yd - yu) * DM);
    const nx = -gx * RELIEF,
      ny = -gy * RELIEF,
      l = Math.hypot(nx, ny, 1);
    lightD[i] = Math.max(0, (nx * sun[0] + ny * sun[1] + sun[2]) / l);
    const g = Math.hypot(gx, gy);
    slopeD[i] = (Math.atan(g) * 180) / Math.PI;
    northD[i] = g > 1e-4 ? (gy / g) * Math.min(1, g * 4) : 0; // +1: faces north
  }
// cast shadows: march towards the sun over the relief
{
  const step = 1,
    rise = Math.tan(SUN_ALT) * DM * step,
    dx = sun[0] / Math.hypot(sun[0], sun[1]),
    dy = sun[1] / Math.hypot(sun[0], sun[1]);
  const shade = new Float32Array(DN);
  for (let y = 0; y < DH; y++)
    for (let x = 0; x < DW; x++) {
      const e0 = dem[y * DW + x] * 1.25; // a little drama
      let hit = 0;
      for (let k = 2; k < 90 * S; k++) {
        const xx = Math.round(x + dx * k),
          yy = Math.round(y + dy * k);
        if (xx < 0 || yy < 0 || xx >= DW || yy >= DH) break;
        if (dem[yy * DW + xx] * 1.25 > e0 + rise * k + 12) {
          hit = 1;
          break;
        }
      }
      shade[y * DW + x] = hit;
    }
  const soft = blur(shade, DW, DH, 1);
  for (let i = 0; i < DN; i++) lightD[i] *= 1 - 0.8 * smooth(0.35, 0.65, soft[i]);
}
// ridges catch a little more light and hollows sit in their own shade, so
// gullies, terraces and the river cuts read as forms and not just as colour
{
  const wide = blur(dem, DW, DH, 6);
  for (let i = 0; i < DN; i++) lightD[i] = Math.max(0, lightD[i] + clamp((dem[i] - wide[i]) / 70, -1, 1) * 0.16);
}
const light = resample(box(lightD, DW, DH, 1), DW, DH, W, H);
const slope = resample(slopeD, DW, DH, W, H);
const north = resample(box(northD, DW, DH, 2), DW, DH, W, H);
const FLAT = Math.sin(SUN_ALT); // light value of level ground

// ───────────────────────────────────────────────────────── reading the photo
log('reading the photo');
const lum = new Float32Array(N),
  green = new Float32Array(N), // 0..1 how green the photo is, per source
  dark = new Float32Array(N), //  0..1 how dark (forest-like)
  bright = new Float32Array(N), // 0..1 how bright (bare, ripe or rock)
  warm = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const r = pr[i],
    g = pg[i],
    b = pb[i],
    y = 0.299 * r + 0.587 * g + 0.114 * b,
    s = r + g + b + 1e-3,
    exg = (2 * g - r - b) / s,
    q = IGN[i];
  lum[i] = y;
  green[i] = q > 0.5 ? smooth(0.02, 0.12, exg) : smooth(0.03, 0.2, exg);
  dark[i] = q > 0.5 ? smooth(0.3, 0.18, y) : smooth(0.22, 0.11, y);
  bright[i] = q > 0.5 ? smooth(0.38, 0.6, y) : smooth(0.3, 0.56, y);
  warm[i] = (r - b) / s;
}
const lumWide = blur(lum, W, H, 20 * S);
// roughness of the photo: villages and woods are mottled, fields are smooth
const rough = new Float32Array(N);
{
  const m = box(lum, W, H, 2 * S),
    sq = new Float32Array(N);
  for (let i = 0; i < N; i++) sq[i] = lum[i] * lum[i];
  const m2 = box(sq, W, H, 2 * S);
  for (let i = 0; i < N; i++) rough[i] = Math.sqrt(Math.max(0, m2[i] - m[i] * m[i]));
}
const mood = noise(W, H, 70 * S, 23, 2), // where the painter mixed the green warmer or cooler
  wob = noise(W, H, 90 * S, 7, 3), // slow wobble for hand-drawn boundaries
  wob2 = noise(W, H, 22 * S, 11, 2), //  brush-sized wobble
  grain = noise(W, H, 5 * S, 13, 2); //   dab-sized grain

// ───────────────────────────────────────────────────────── land cover
log('classifying');
const C = { MEADOW: 0, FIELD: 1, FOREST: 2, ROCK: 3, SNOW: 4, WATER: 5, BUILT: 6 };
const cls = new Uint8Array(N);
// soft scores, smoothed so that masses come out brush-sized instead of pixel-noisy
const forestS = new Float32Array(N),
  rockS = new Float32Array(N),
  waterS = new Float32Array(N),
  plainS = new Float32Array(N),
  builtS = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const e = elev[i],
    sl = slope[i];
  // forest: dark in the photo, below the tree line; shady north slopes help
  forestS[i] =
    dark[i] * smooth(2420, 2200, e + wob[i] * 90) * (0.85 + 0.25 * Math.max(0, north[i])) -
    0.25 * bright[i];
  // rock: high, steep, pale and not green
  rockS[i] =
    (e - 2330 + wob[i] * 140) / 260 +
    Math.max(0, sl - 30) / 12 +
    (bright[i] - 0.45) * 1.1 -
    green[i] * 1.2 -
    smooth(1900, 1500, e) * 3;
  // lakes: nearly black, level, up in the mountains
  waterS[i] =
    (IGN[i] > 0.5 ? smooth(0.17, 0.1, lum[i]) : smooth(0.1, 0.05, lum[i])) *
    smooth(5, 2, sl) *
    smooth(1500, 1750, e) *
    (pb[i] > pr[i] * 0.95 ? 1 : 0);
  plainS[i] = smooth(11, 6, sl) * smooth(1680, 1560, e);
}
const forestM = blur(forestS, W, H, 3 * S),
  rockM = blur(rockS, W, H, 3 * S),
  waterM = blur(waterS, W, H, 2 * S),
  plainM = blur(plainS, W, H, 6 * S);

// villages: pale, un-green ground close to a named place
{
  const near = new Float32Array(N);
  for (const f of places.features) {
    const [cx, cy] = px(f.geometry.coordinates),
      k = f.properties.kind,
      rad = (k === 'town' ? 900 : k === 'village' ? 420 : 260) / METRES;
    for (let y = Math.max(0, Math.floor(cy - rad)); y <= Math.min(H - 1, cy + rad); y++)
      for (let x = Math.max(0, Math.floor(cx - rad)); x <= Math.min(W - 1, cx + rad); x++) {
        const d = Math.hypot(x - cx, y - cy) / rad;
        if (d < 1) near[y * W + x] = Math.max(near[y * W + x], 1 - d * d);
      }
  }
  for (let i = 0; i < N; i++)
    builtS[i] =
      near[i] > 0
        ? smooth(0.0, 0.35, near[i]) *
          (1 - green[i]) *
          smooth(0.25, 0.4, lum[i]) *
          smooth(0.025, 0.06, rough[i]) *
          (IGN[i] > 0.5 ? smooth(0.075, 0.04, warm[i]) : smooth(0.17, 0.1, warm[i]))
        : 0;
}
const builtM = blur(builtS, W, H, 3 * S);

for (let i = 0; i < N; i++) {
  if (!A[i]) continue;
  const e = elev[i];
  let c = C.MEADOW;
  if (plainM[i] > 0.5) c = C.FIELD;
  if (forestM[i] > (c === C.FIELD ? 0.62 : 0.42)) c = C.FOREST;
  if (rockM[i] > 0) c = C.ROCK;
  // snow: procedural caps on the highest ground, leaning to north faces
  if (e + wob[i] * 110 + wob2[i] * 50 + north[i] * 130 - Math.max(0, slope[i] - 35) * 6 > 2690) c = C.SNOW;
  if (waterM[i] > 0.4) c = C.WATER;
  if (builtM[i] > 0.22 && e < 2000) c = C.BUILT;
  cls[i] = c;
}

// ───────────────────────────────────────────────────────── the valley patchwork
// The photo, flattened into field-sized masses, says which field is ripe and
// which is green. A jittered Voronoi mesh adds the parcel lines the photo is
// too soft to show, so every parcel gets its own flat colour.
log('patchwork');
const [kr, kg, kb] = kuwahara(pr, pg, pb, W, H, 5 * S);
const CELL = 19 * S,
  GW = Math.ceil(W / CELL) + 2,
  GH = Math.ceil(H / CELL) + 2;
const seedX = new Float32Array(GW * GH),
  seedY = new Float32Array(GW * GH),
  cellRnd = new Float32Array(GW * GH),
  cellDir = new Float32Array(GW * GH);
{
  const r = rng(2024);
  for (let gy = 0; gy < GH; gy++)
    for (let gx = 0; gx < GW; gx++) {
      const k = gy * GW + gx;
      seedX[k] = (gx - 1 + 0.15 + r() * 0.7) * CELL;
      seedY[k] = (gy - 1 + 0.15 + r() * 0.7) * CELL;
      cellRnd[k] = r();
      cellDir[k] = r() * Math.PI;
    }
}
const cell = new Int32Array(N);
const fieldType = new Uint8Array(N); // 1 gold, 2 pale, 3 green
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (cls[i] !== C.FIELD) continue;
    const gx = Math.floor(x / CELL) + 1,
      gy = Math.floor(y / CELL) + 1;
    let best = 1e9,
      bk = 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const k = (gy + dy) * GW + gx + dx,
          d = (seedX[k] - x) ** 2 + (seedY[k] - y) ** 2;
        if (d < best) {
          best = d;
          bk = k;
        }
      }
    cell[i] = bk;
  }

// ───────────────────────────────────────────────────────── laying in colour
log('laying in colour');
let R = new Float32Array(N),
  G = new Float32Array(N),
  B = new Float32Array(N);
const tone4 = (pal, v) => pal[v < 0.2 ? 0 : v < 0.46 ? 1 : v < 0.74 ? 2 : 3];
const sdx = sun[0] / Math.hypot(sun[0], sun[1]),
  sdy = sun[1] / Math.hypot(sun[0], sun[1]);
const at = (x, y) => cls[clamp(Math.round(y), 0, H - 1) * W + clamp(Math.round(x), 0, W - 1)];
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!A[i]) continue;
    const c = cls[i],
      e = elev[i],
      hp = lum[i] - lumWide[i]; // local light/dark shapes of the photo
    // tone value: painted light, nudged by the photo's own shapes and a wobble
    let v = light[i] + clamp(hp * 0.9, -0.13, 0.13) + wob2[i] * 0.05;
    let col;
    if (c === C.FOREST) {
      // woods are little volumes: a sunlit rim towards the sun, a dark foot away from it
      if (at(x + sdx * 3 * S, y + sdy * 3 * S) !== C.FOREST) v += 0.24;
      else if (at(x - sdx * 3 * S, y - sdy * 3 * S) !== C.FOREST) v -= 0.3;
      col = tone4(P.forest, v + 0.06);
    } else {
      // shadow that the woods throw on the grass
      if (at(x + sdx * 2.5 * S, y + sdy * 2.5 * S) === C.FOREST) v -= 0.34;
      if (c === C.ROCK) col = tone4(P.rock, v + 0.05);
      else if (c === C.SNOW) col = tone4(P.snow, v + 0.12);
      else if (c === C.WATER) col = P.water[2];
      else if (c === C.BUILT) col = WALL;
      else if (c === C.FIELD) {
        const r = kr[i],
          g = kg[i],
          b = kb[i],
          yy = 0.299 * r + 0.587 * g + 0.114 * b,
          exg = (2 * g - r - b) / (r + g + b + 1e-3),
          q = IGN[i] > 0.5,
          gr = q ? smooth(0.02, 0.1, exg) : smooth(0.03, 0.2, exg),
          br = q ? smooth(0.4, 0.58, yy) : smooth(0.3, 0.52, yy),
          ripe = br * (1 - gr),
          k = cell[i],
          rnd = cellRnd[k];
        if (ripe > 0.5) {
          col = FIELDS.gold[Math.floor(rnd * 5)];
          fieldType[i] = 1;
        } else if (ripe > 0.22 && gr < 0.4) {
          col = FIELDS.pale[Math.floor(rnd * 4)];
          fieldType[i] = 2;
        } else {
          const deep = 1 - (q ? smooth(0.2, 0.42, yy) : smooth(0.14, 0.36, yy));
          col = FIELDS.green[clamp(Math.round(deep * 3 + rnd * 2 - 0.5), 0, 4)];
          fieldType[i] = 3;
        }
        if (v < 0.36) col = mix(col, P.meadow[1], 0.65);
      } else {
        const a = smooth(1750, 2150, e + wob[i] * 120);
        col = mix(tone4(P.meadow, v), tone4(P.alp, v), a);
        // colour blocking: patches mixed a touch warmer or cooler
        const m = mood[i] + wob2[i] * 0.15;
        if (m > 0.2) col = [col[0] * 1.03, col[1] * 1.0, col[2] * 0.87];
        else if (m < -0.22) col = [col[0] * 0.9, col[1] * 0.985, col[2] * 1.12];
      }
    }
    R[i] = col[0];
    G[i] = col[1];
    B[i] = col[2];
  }

// Let the colours run a little past the outline, so that the filters and the
// dabs never pull the empty outside into the picture's edge.
{
  let front = [];
  const filled = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (A[i] > 200) filled[i] = 1;
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (filled[i] && !(filled[i - 1] && filled[i + 1] && filled[i - W] && filled[i + W])) front.push(i);
    }
  for (let step = 0; step < 24 * S && front.length; step++) {
    const next = [];
    for (const i of front) {
      const x = i % W,
        y = (i / W) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
        if (j < 0 || filled[j]) continue;
        filled[j] = 1;
        R[j] = R[i];
        G[j] = G[i];
        B[j] = B[i];
        cls[j] = cls[i];
        next.push(j);
      }
    }
    front = next;
  }
}

// brush-sized masses: broad on the mountains, finer on the plain so parcels survive
log('kuwahara');
{
  let [aR, aG, aB] = kuwahara(R, G, B, W, H, 8 * S);
  [aR, aG, aB] = kuwahara(aR, aG, aB, W, H, 5 * S);
  const [bR, bG, bB] = kuwahara(R, G, B, W, H, 2 * S);
  for (let i = 0; i < N; i++)
    if (cls[i] !== C.FIELD && cls[i] !== C.BUILT) {
      R[i] = aR[i];
      G[i] = aG[i];
      B[i] = aB[i];
    } else {
      R[i] = bR[i];
      G[i] = bG[i];
      B[i] = bB[i];
    }
}

// ───────────────────────────────────────────────────────── brushwork
// From here on the picture is on a canvas and gets real dabs of paint.
log('brushwork');
const canvas = createCanvas(W, H),
  ctx = canvas.getContext('2d');
{
  const img = ctx.createImageData(W, H),
    d = img.data;
  for (let i = 0; i < N; i++) {
    d[i * 4] = R[i];
    d[i * 4 + 1] = G[i];
    d[i * 4 + 2] = B[i];
    d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}
const rnd = rng(77);
const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const jitterCol = (c, amt) => {
  const k = 1 + (rnd() - 0.5) * 2 * amt,
    w = (rnd() - 0.5) * amt * 90; // warm/cool drift
  return [clamp(c[0] * k + w, 0, 255), clamp(c[1] * k + w * 0.4, 0, 255), clamp(c[2] * k - w, 0, 255)];
};
// contour direction (along the slope's level line) at full resolution
const contour = (x, y) => {
  const xl = Math.max(0, x - 6 * S),
    xr = Math.min(W - 1, x + 6 * S),
    yu = Math.max(0, y - 6 * S),
    yd = Math.min(H - 1, y + 6 * S);
  const gx = elev[y * W + xr] - elev[y * W + xl],
    gy = elev[yd * W + x] - elev[yu * W + x];
  return Math.atan2(gx, -gy); // perpendicular to the gradient
};
/** Lay dabs on a jittered grid. Each takes the colour under its centre and stops at colour edges. */
function dabs({ spacing, len, width, amt, alpha, pick, angle }) {
  spacing *= S;
  len *= S;
  width *= S;
  ctx.lineCap = 'round';
  for (let gy = 0; gy < H; gy += spacing)
    for (let gx = 0; gx < W; gx += spacing) {
      const x = Math.min(W - 1, Math.floor(gx + rnd() * spacing)),
        y = Math.min(H - 1, Math.floor(gy + rnd() * spacing)),
        i = y * W + x;
      if (!A[i] || !pick(i)) continue;
      const a = angle(x, y, i) + (rnd() - 0.5) * 0.7,
        dx = Math.cos(a),
        dy = Math.sin(a),
        L = len * (0.6 + rnd() * 0.8) * 0.5,
        c0 = [R[i], G[i], B[i]];
      let l0 = 0,
        l1 = 0;
      for (let s = 1; s <= L; s++) {
        const j = clamp(Math.round(y + dy * s), 0, H - 1) * W + clamp(Math.round(x + dx * s), 0, W - 1);
        if (Math.abs(R[j] - c0[0]) + Math.abs(G[j] - c0[1]) + Math.abs(B[j] - c0[2]) > 40) break;
        l1 = s;
      }
      for (let s = 1; s <= L; s++) {
        const j = clamp(Math.round(y - dy * s), 0, H - 1) * W + clamp(Math.round(x - dx * s), 0, W - 1);
        if (Math.abs(R[j] - c0[0]) + Math.abs(G[j] - c0[1]) + Math.abs(B[j] - c0[2]) > 40) break;
        l0 = s;
      }
      ctx.strokeStyle = css(jitterCol(c0, amt), alpha);
      ctx.lineWidth = width * (0.7 + rnd() * 0.6);
      ctx.beginPath();
      ctx.moveTo(x - dx * l0, y - dy * l0);
      ctx.lineTo(x + dx * l1 + 0.01, y + dy * l1 + 0.01);
      ctx.stroke();
    }
}
const hill = (i) => cls[i] === C.MEADOW || cls[i] === C.ROCK || cls[i] === C.SNOW || cls[i] === C.FOREST;
// broad scumbles on the mountains, following the level lines
dabs({ spacing: 13, len: 34, width: 9, amt: 0.05, alpha: 0.9, pick: hill, angle: contour });
dabs({ spacing: 7, len: 16, width: 4.5, amt: 0.055, alpha: 0.9, pick: hill, angle: contour });
// furrows: every parcel is combed in its own direction
dabs({
  spacing: 4,
  len: 12,
  width: 2.2,
  amt: 0.035,
  alpha: 0.85,
  pick: (i) => cls[i] === C.FIELD,
  angle: (x, y, i) => cellDir[cell[i]],
});

// rivers: a darker bed, a light ribbon on top, alders along the banks
const riverTrees = [];
{
  const chains = traceRivers();
  log('rivers:', chains.length, 'reaches');
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const path = (pts) => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let k = 1; k < pts.length - 1; k++) {
      const mx = (pts[k][0] + pts[k + 1][0]) / 2,
        my = (pts[k][1] + pts[k + 1][1]) / 2;
      ctx.quadraticCurveTo(pts[k][0], pts[k][1], mx, my);
    }
    const l = pts[pts.length - 1];
    ctx.lineTo(l[0], l[1]);
  };
  chains.sort((a, b) => a.size - b.size);
  // Each river is cut into the ground: a sunlit bank on the far side, the near
  // bank's shadow on the water, a dark bed, the ribbon, and a glint along it.
  const shift = (pts, d) => pts.map(([x, y]) => [x + sdx * d, y + sdy * d]);
  for (const pass of [0, 1, 2, 3, 4])
    for (const c of chains) {
      const w = clamp(1.1 + c.size * 0.42, 1.1, 4.4) * S;
      // thin the staircase of the grid, keep both ends
      const pts = c.pts.filter((p, k) => k === 0 || k === c.pts.length - 1 || k % 2 === 0);
      if (pass === 0) {
        path(shift(pts, -w * 0.55)); // the bank that faces the sun
        ctx.strokeStyle = 'rgba(232,236,170,0.55)';
        ctx.lineWidth = w + 3.2 * S;
      } else if (pass === 1) {
        path(shift(pts, w * 0.5)); // the bank that throws its shadow
        ctx.strokeStyle = 'rgba(28,70,82,0.55)';
        ctx.lineWidth = w + 2.6 * S;
      } else if (pass === 2) {
        path(pts);
        ctx.strokeStyle = 'rgba(46,112,182,0.95)';
        ctx.lineWidth = w + 1.5 * S;
      } else if (pass === 3) {
        path(shift(pts, -w * 0.12));
        ctx.strokeStyle = css(mix(hex('#7cc4ee'), hex('#b6e2f8'), rnd() * 0.5));
        ctx.lineWidth = w * 0.85;
      } else {
        if (w < 1.8 * S) continue;
        path(shift(pts, -w * 0.25));
        ctx.strokeStyle = 'rgba(240,250,255,0.7)';
        ctx.lineWidth = Math.max(0.6 * S, w * 0.22);
      }
      ctx.stroke();
      if (pass === 2)
        for (const [x, y] of c.pts) {
          const i = clamp(Math.round(y), 0, H - 1) * W + clamp(Math.round(x), 0, W - 1);
          if (elev[i] > 1500 || cls[i] === C.BUILT) continue;
          for (let k = 0; k < 2; k++)
            if (rnd() < 0.55) {
              const a = rnd() * 7,
                d = w / 2 + (2.5 + rnd() * 4) * S;
              riverTrees.push([x + Math.cos(a) * d, y + Math.sin(a) * d]);
            }
        }
    }
}

// hedgerows: dotted lines of bushes along some of the parcel borders
const hedgeTrees = [];
for (let y = 2 * S; y < H - 2 * S; y += 2 * S)
  for (let x = 2 * S; x < W - 2 * S; x += 2 * S) {
    const i = y * W + x,
      e = 2 * S;
    if (cls[i] !== C.FIELD) continue;
    const a = cell[i],
      b = cls[i + e] === C.FIELD && cell[i + e] !== a ? cell[i + e] : cls[i + e * W] === C.FIELD && cell[i + e * W] !== a ? cell[i + e * W] : -1;
    if (b < 0) continue;
    if (((Math.min(a, b) * 31 + Math.max(a, b) * 17) >>> 0) % 100 < 36 && rnd() < 0.5) hedgeTrees.push([x + rnd() * e, y + rnd() * e]);
  }

// woods: every tree a little ball standing on the ground. Its shadow is laid
// first for the whole wood (long, away from the low sun), then the crowns from
// the back to the front, each with a dark underside, its colour and a lit cap.
const SHADOW = 1.5 / Math.tan(SUN_ALT); // shadow length per crown radius
const trees = [];
const tree = (x, y, r, c0, lit) => trees.push([x, y, r * S, c0, lit]);
for (const [x, y] of hedgeTrees) tree(x, y, 1.1 + rnd() * 0.7, P.forest[2 + (rnd() < 0.5 ? 1 : 0)], 0.6);
for (const [x, y] of riverTrees) {
  const i = clamp(Math.round(y), 0, H - 1) * W + clamp(Math.round(x), 0, W - 1);
  if (A[i] && cls[i] !== C.BUILT && cls[i] !== C.WATER) tree(x, y, 1.6 + rnd() * 1.2, P.forest[2 + (rnd() < 0.4 ? 1 : 0)], 0.6);
}
{
  const SP = 4.6 * S;
  for (let gy = 0; gy < H; gy += SP)
    for (let gx = 0; gx < W; gx += SP) {
      const x = Math.min(W - 1, Math.floor(gx + rnd() * SP)),
        y = Math.min(H - 1, Math.floor(gy + rnd() * SP)),
        i = y * W + x;
      if (!A[i] || cls[i] !== C.FOREST) continue;
      const c0 = tone4(P.forest, light[i] + 0.06 + (rnd() - 0.5) * 0.12);
      tree(x, y, 1.9 + rnd() * 1.3, c0, light[i]);
    }
}
// shadows: an ellipse stretched away from the sun, in one transparent pass so
// overlapping shadows do not stack into black
{
  const sh = createCanvas(W, H),
    sc = sh.getContext('2d'),
    ang = Math.atan2(-sdy, -sdx);
  sc.fillStyle = '#000';
  for (const [x, y, r] of trees) {
    const L = r * SHADOW * 0.5;
    sc.beginPath();
    sc.ellipse(x - sdx * L, y - sdy * L + r * 0.3, r * 0.95 + L, r * 0.85, ang, 0, 7);
    sc.fill();
  }
  ctx.save();
  ctx.globalAlpha = 0.42;
  ctx.globalCompositeOperation = 'multiply';
  // the shadow colour: a cool deep green-blue
  const tint = createCanvas(W, H),
    tc = tint.getContext('2d');
  tc.drawImage(sh, 0, 0);
  tc.globalCompositeOperation = 'source-in';
  tc.fillStyle = '#16424f';
  tc.fillRect(0, 0, W, H);
  ctx.drawImage(tint, 0, 0);
  ctx.restore();
}
// back to front: crowns further north are drawn first, so the nearer ones overlap them
trees.sort((a, b) => a[1] - b[1]);
for (const [x, y, r, c0, lit] of trees) {
  ctx.fillStyle = css(mix(c0, P.forest[0], 0.8), 0.95);
  ctx.beginPath();
  ctx.arc(x - sdx * r * 0.35, y - sdy * r * 0.35 + r * 0.25, r, 0, 7);
  ctx.fill();
  ctx.fillStyle = css(jitterCol(c0, 0.07));
  ctx.beginPath();
  ctx.arc(x + sdx * r * 0.12, y + sdy * r * 0.12 - r * 0.12, r * 0.86, 0, 7);
  ctx.fill();
  if (lit > 0.25) {
    ctx.fillStyle = css(jitterCol(mix(c0, hex('#86c15f'), lit > 0.55 ? 0.65 : 0.4), 0.05), 0.95);
    ctx.beginPath();
    ctx.arc(x + sdx * r * 0.42, y + sdy * r * 0.42 - r * 0.3, r * 0.46, 0, 7);
    ctx.fill();
  }
  if (lit > 0.5 && r > 1.6 * S) {
    ctx.fillStyle = css(mix(c0, hex('#e6f2a0'), 0.55), 0.8);
    ctx.beginPath();
    ctx.arc(x + sdx * r * 0.55, y + sdy * r * 0.55 - r * 0.4, r * 0.2, 0, 7);
    ctx.fill();
  }
}

// flowers: tiny clustered dots on the sunny grass
{
  const FL = ['#ffffff', '#fff6b0', '#ffe66a', '#f9b7d0', '#ffffff', '#e8d6ff'].map(hex),
    patch = noise(W, H, 34 * S, 5, 2);
  for (let k = 0; k < N / 26 / S; k++) {
    const x = Math.floor(rnd() * W),
      y = Math.floor(rnd() * H),
      i = y * W + x;
    if (!A[i]) continue;
    const c = cls[i];
    if (!(c === C.MEADOW || (c === C.FIELD && fieldType[i] === 3))) continue;
    if (light[i] < 0.5 || patch[i] < 0.12 || elev[i] > 2500) continue;
    ctx.fillStyle = css(FL[Math.floor(rnd() * FL.length)], 0.9);
    ctx.beginPath();
    ctx.arc(x + rnd() * S, y + rnd() * S, (0.55 + rnd() * 0.5) * S * 0.75, 0, 7);
    ctx.fill();
  }
}

// villages: little houses, red roofs, cream walls
function house(x, y, a, s) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  const w = 5.2 * s * S,
    h = 3.8 * s * S;
  ctx.fillStyle = 'rgba(60,74,120,0.5)';
  ctx.fillRect(-w / 2 + 1.6 * S, -h / 2 + 1.4 * S, w, h);
  ctx.fillStyle = css(jitterCol(WALL, 0.03));
  ctx.fillRect(-w / 2, -h / 2, w, h);
  const roof = ROOF[Math.floor(rnd() * ROOF.length)];
  ctx.fillStyle = css(jitterCol(roof, 0.06));
  ctx.fillRect(-w / 2, -h / 2, w, h * 0.72);
  ctx.fillStyle = css(mix(roof, [255, 220, 170], 0.35));
  ctx.fillRect(-w / 2, -h / 2, w, h * 0.3);
  ctx.restore();
}
{
  const SP = 6.5 * S;
  for (let gy = 0; gy < H; gy += SP)
    for (let gx = 0; gx < W; gx += SP) {
      const x = Math.min(W - 1, Math.floor(gx + rnd() * SP)),
        y = Math.min(H - 1, Math.floor(gy + rnd() * SP)),
        i = y * W + x;
      if (!A[i] || cls[i] !== C.BUILT) continue;
      house(x, y, (rnd() < 0.5 ? 0 : Math.PI / 2) + (rnd() - 0.5) * 0.9, 0.85 + rnd() * 0.4);
    }
  // every named place gets at least a few houses, even where the photo shows none
  for (const f of places.features) {
    const [cx, cy] = px(f.geometry.coordinates);
    if (cx < 4 * S || cy < 4 * S || cx > W - 4 * S || cy > H - 4 * S || !A[Math.round(cy) * W + Math.round(cx)]) continue;
    const n = f.properties.kind === 'hamlet' || f.properties.kind === 'isolated_dwelling' ? 3 : 5;
    for (let k = 0; k < n; k++) {
      const a = rnd() * 7,
        d = k ? (3 + rnd() * 6) * S : 0;
      house(cx + Math.cos(a) * d, cy + Math.sin(a) * d, (rnd() - 0.5) * 1.2, 1 + rnd() * 0.3);
    }
  }
}

// ───────────────────────────────────────────────────────── paper and cut-out
log('finishing');
const out = Buffer.from(ctx.getImageData(0, 0, W, H).data.buffer);
for (let i = 0; i < N; i++) {
  const k = 1 + grain[i] * 0.03 + wob2[i] * 0.02;
  out[i * 4] = clamp(out[i * 4] * k, 0, 255);
  out[i * 4 + 1] = clamp(out[i * 4 + 1] * k, 0, 255);
  out[i * 4 + 2] = clamp(out[i * 4 + 2] * k, 0, 255);
  out[i * 4 + 3] = A[i];
}

if (PREVIEW) {
  fs.mkdirSync(PREVIEW, { recursive: true });
  log('previews');
  const flat = sharp(out, { raw: { width: W, height: H, channels: 4 } }).flatten({ background: '#6ea8e6' });
  await flat.clone().resize(1600).jpeg({ quality: 90 }).toFile(path.join(PREVIEW, 'overview.jpg'));
  for (const [n, lng, lat] of [
    ['puig', 1.9278, 42.4318],
    ['bellver', 1.7745, 42.3702],
    ['carlit', 1.93, 42.57],
    ['cadi', 1.75, 42.3],
  ]) {
    const [cx, cy] = px([lng, lat]);
    await flat
      .clone()
      .extract({
        left: clamp(Math.round(cx - 300), 0, W - 600),
        top: clamp(Math.round(cy - 240), 0, H - 480),
        width: 600,
        height: 480,
      })
      .resize(1200, 960, { kernel: 'cubic' })
      .jpeg({ quality: 90 })
      .toFile(path.join(PREVIEW, `${n}.jpg`));
  }
}

// ───────────────────────────────────────────────────────── tiles
if (!NO_TILES) {
  log('cutting tiles');
  fs.rmSync(OUT, { recursive: true, force: true });
  let count = 0,
    bytes = 0;
  const MINZ = 8,
    MAXZ = argv.includes('--maxzoom') ? Number(argv[argv.indexOf('--maxzoom') + 1]) : Z,
    QUALITY = argv.includes('--quality') ? Number(argv[argv.indexOf('--quality') + 1]) : 73;
  for (let z = MAXZ; z >= MINZ; z--) {
    const f = 2 ** (Z - z),
      padL = (X0 % f) * 256,
      padT = (Y0 % f) * 256,
      PW = Math.ceil((padL + W) / (256 * f)) * 256 * f,
      PH = Math.ceil((padT + H) / (256 * f)) * 256 * f;
    // shrink first, then pad to whole tiles (padding first would make the low
    // levels billions of pixels)
    const small = f === 1 ? sharp(out, { raw: { width: W, height: H, channels: 4 } }) : sharp(
      await sharp(out, { raw: { width: W, height: H, channels: 4 } })
        .resize(W / f, H / f, { kernel: 'lanczos3' })
        .raw()
        .toBuffer(),
      { raw: { width: W / f, height: H / f, channels: 4 } },
    );
    const level = await small
      .extend({
        left: padL / f,
        top: padT / f,
        right: (PW - padL - W) / f,
        bottom: (PH - padT - H) / f,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .raw()
      .toBuffer();
    const lw = PW / f,
      lh = PH / f,
      tx0 = Math.floor(X0 / f),
      ty0 = Math.floor(Y0 / f);
    for (let ty = 0; ty < lh / 256; ty++)
      for (let tx = 0; tx < lw / 256; tx++) {
        const tile = Buffer.alloc(256 * 256 * 4);
        let any = 0;
        for (let y = 0; y < 256; y++) {
          const o = ((ty * 256 + y) * lw + tx * 256) * 4;
          level.copy(tile, y * 1024, o, o + 1024);
        }
        for (let i = 3; i < tile.length; i += 4)
          if (tile[i] > 8) {
            any = 1;
            break;
          }
        if (!any) continue;
        const dir = path.join(OUT, String(z), String(tx0 + tx));
        fs.mkdirSync(dir, { recursive: true });
        const buf = await sharp(tile, { raw: { width: 256, height: 256, channels: 4 } })
          .webp({ quality: QUALITY, alphaQuality: 90, effort: 5, smartSubsample: true })
          .toBuffer();
        fs.writeFileSync(path.join(dir, `${ty0 + ty}.webp`), buf);
        count++;
        bytes += buf.length;
      }
    log(`z${z}: running total ${count} tiles, ${(bytes / 1e6).toFixed(2)} MB`);
  }
  // which tiles exist, so the page never asks for the empty ones
  const have = [];
  for (const z of fs.readdirSync(OUT))
    for (const x of fs.readdirSync(path.join(OUT, z)))
      for (const y of fs.readdirSync(path.join(OUT, z, x))) have.push(`${z}/${x}/${y.replace('.webp', '')}`);
  // the painting's extent (lng/lat) and a small silhouette of the land: the
  // page uses them to keep the drifting cloud shadows on the ground
  const lng = (x) => (x / 2 ** Z) * 360 - 180,
    lat = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** Z))) * 180) / Math.PI;
  const extent = [lng(X0), lat(Y1 + 1), lng(X1 + 1), lat(Y0)].map((v) => +v.toFixed(6));
  fs.writeFileSync(
    path.join(OUT, 'index.js'),
    `// written by paint.mjs\nexport const painted = new Set(${JSON.stringify(have.join(' '))}.split(' '));\nexport const extent = ${JSON.stringify(extent)}; // west, south, east, north\n`,
  );
  {
    const b = 8 * S,
      mw = W / b,
      mh = H / b,
      m = Buffer.alloc(mw * mh * 4);
    for (let y = 0; y < mh; y++)
      for (let x = 0; x < mw; x++) {
        let s = 0;
        for (let dy = 0; dy < b; dy += b / 4) for (let dx = 0; dx < b; dx += b / 4) s += A[(y * b + dy) * W + x * b + dx] > 128 ? 1 : 0;
        const o = (y * mw + x) * 4;
        m[o] = m[o + 1] = m[o + 2] = 255;
        m[o + 3] = clamp((s / 16 - 0.55) * 2.6, 0, 1) * 255; // a hair inside the outline
      }
    await sharp(m, { raw: { width: mw, height: mh, channels: 4 } })
      .webp({ lossless: true })
      .toFile(path.join(OUT, 'mask.webp'));
  }
  await sharp({ create: { width: 256, height: 256, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .webp({ lossless: true })
    .toFile(path.join(OUT, 'blank.webp'));
}
log('done');
