// Marqueteria — offline bake: cuts the Cerdanya into veneer pieces.
// Run from the repo root:  node scripts/propostes/marqueteria/bake.mjs [cacheDir] [debugDir]
// Outputs to public/propostes/marqueteria/data/
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import * as L from './load.mjs';
import { blur, edt, components, removeSmall, modeFilter, rng } from './util.mjs';

const { W, H } = L;
const N = W * H;
const CACHE = process.argv[2] || null;
const DBG = process.argv[3] || null;
const OUT = path.join(L.PUB, 'propostes/marqueteria/data');
fs.mkdirSync(OUT, { recursive: true });

async function cached(name, fn, Type) {
  const f = CACHE && path.join(CACHE, name + '.bin');
  if (f && fs.existsSync(f)) { const b = fs.readFileSync(f); return new Type(b.buffer, b.byteOffset, b.byteLength / Type.BYTES_PER_ELEMENT); }
  const v = await fn();
  if (f) fs.writeFileSync(f, Buffer.from(v.buffer, v.byteOffset, v.byteLength));
  return v;
}
const dbg = async (name, rgba) => { if (DBG) await L.savePNG(path.join(DBG, name + '.png'), rgba); };

console.time('load');
const dem = await cached('dem', () => L.loadDEM('dem'), Float32Array);
const ins = await cached('ins', () => L.loadDEM('inset'), Float32Array);
const img = await cached('img13', () => L.loadImagery(13), Uint8Array);
const sec = await cached('sec', () => L.loadMunicipalities(), Uint8Array);
console.timeEnd('load');

// ---------- territory mask & outline distance ----------
const insideRaw = new Float32Array(N);
for (let i = 0; i < N; i++) insideRaw[i] = ins[i] > 0 ? 1 : 0;
// grow back the 3 px inset a little and round the outline
const insB = blur(insideRaw, W, H, 2.2);
const inside = new Uint8Array(N);
for (let i = 0; i < N; i++) inside[i] = insB[i] > 0.36 ? 1 : 0;
{ // keep the largest component only (drop slivers)
  const { comp, n, sizes } = components(inside, W, H);
  let best = 1; for (let c = 1; c <= n; c++) if (sizes[c] > sizes[best]) best = c;
  for (let i = 0; i < N; i++) if (inside[i] && comp[i] !== best) inside[i] = 0;
  // fill holes
  const inv = new Uint8Array(N); for (let i = 0; i < N; i++) inv[i] = inside[i] ? 0 : 1;
  const c2 = components(inv, W, H); const outerId = c2.comp[0];
  for (let i = 0; i < N; i++) if (!inside[i] && c2.comp[i] !== outerId) inside[i] = 1;
}
const outEdt = edt(inside, W, H); // distance (outside) to nearest inside pixel
const inv = new Uint8Array(N); for (let i = 0; i < N; i++) inv[i] = inside[i] ? 0 : 1;
const inEdt = edt(inv, W, H);
const outlineSD = new Float32Array(N); // + inside, in texels
for (let i = 0; i < N; i++) outlineSD[i] = inside[i] ? inEdt[i] - 0.5 : -(outEdt[i] - 0.5);

// ---------- terrain derivatives ----------
const demS = blur(dem, W, H, 1.5), demB = blur(dem, W, H, 6), demBB = blur(dem, W, H, 14);
const PX = 30; // metres per texel (approx, ground)
const slope = new Float32Array(N), gx = new Float32Array(N), gy = new Float32Array(N);
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
  const i = y * W + x;
  const dx = (demS[i + 1] - demS[i - 1]) / (2 * PX), dy = (demS[i + W] - demS[i - W]) / (2 * PX);
  slope[i] = Math.hypot(dx, dy);
  const ex = (demB[i + 1] - demB[i - 1]) / (2 * PX), ey = (demB[i + W] - demB[i - W]) / (2 * PX);
  gx[i] = ex; gy[i] = ey;
}

// ---------- orthophoto normalisation per source side ----------
function quantileMap(side) {
  // per channel: map side's quantiles onto a common target (mean 0, sd 1 via ranks)
  const maps = [];
  for (let c = 0; c < 3; c++) {
    const hist = new Float64Array(256); let tot = 0;
    for (let i = 0; i < N; i += 3) if (sec[i] === side && inside[i]) { hist[img[i * 4 + c]]++; tot++; }
    const m = new Float32Array(256); let acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; m[v] = (acc - hist[v] / 2) / Math.max(1, tot); }
    maps.push(m);
  }
  return maps;
}
const qm = { 1: quantileMap(1), 2: quantileMap(2) };
// normalised channels in 0..1 rank space, then blurred a bit
const nr = new Float32Array(N), ng = new Float32Array(N), nb = new Float32Array(N), nl = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const s = sec[i] || (i % W > 1000 ? 1 : 2), m = qm[s];
  nr[i] = m[0][img[i * 4]]; ng[i] = m[1][img[i * 4 + 1]]; nb[i] = m[2][img[i * 4 + 2]];
}
const nrB = blur(nr, W, H, 1.2), ngB = blur(ng, W, H, 1.2), nbB = blur(nb, W, H, 1.2);
for (let i = 0; i < N; i++) nl[i] = (nrB[i] + ngB[i] + nbB[i]) / 3;
// local texture (forest canopy is speckled)
const raw = new Float32Array(N);
for (let i = 0; i < N; i++) raw[i] = (nr[i] + ng[i] + nb[i]) / 3;
const rawB = blur(raw, W, H, 1.5);
const tex = new Float32Array(N);
for (let i = 0; i < N; i++) tex[i] = Math.abs(raw[i] - rawB[i]);
const texB = blur(tex, W, H, 2);
const nlB = blur(nl, W, H, 3);

// ---------- land cover classes ----------
const C = { OUT: 0, MEADOW: 1, FIELD: 2, FOREST: 3, ROCK: 4, SNOW: 5, WATER: 6 };
const scores = Array.from({ length: 7 }, () => new Float32Array(N));
for (let i = 0; i < N; i++) {
  if (!inside[i]) continue;
  const e = demS[i], sl = slope[i], l = nlB[i], t = texB[i];
  const warm = nrB[i] - nbB[i], green = ngB[i] - (nrB[i] + nbB[i]) / 2;
  // forest: dark, textured
  let f = (0.42 - l) * 6 + (t - 0.08) * 8 + (e > 2350 ? -(e - 2350) / 120 : 0);
  // rock / scree: bright & high or steep & bright
  let r = (l - 0.62) * 6 + Math.max(0, e - 2100) / 250 + (sl - 0.45) * 2 - 0.6;
  // field: plain, low slope, mid-bright, not too textured
  let fd = (1320 - e) / 70 + (0.18 - sl) * 14 + (l - 0.45) * 3 - 1.2;
  if (e > 1500) fd = -9;
  // meadow: default
  let m = 0.6;
  scores[C.FOREST][i] = f; scores[C.ROCK][i] = r; scores[C.FIELD][i] = fd; scores[C.MEADOW][i] = m;
  // water: dark, smooth, very flat (lakes)
  const flat = sl < 0.06 ? 1 : 0;
  scores[C.WATER][i] = flat && l < 0.12 && t < 0.05 && e > 1500 ? 3 : -9;
}
// smooth scores to get rounded cut-able shapes
const cls = new Int32Array(N);
const sm = scores.map((s, k) => (k === 0 ? s : blur(s, W, H, k === C.WATER ? 1.2 : 2.6)));
for (let i = 0; i < N; i++) {
  if (!inside[i]) continue;
  let best = 1, bv = -1e9;
  for (let k = 1; k <= 6; k++) if (sm[k][i] > bv) { bv = sm[k][i]; best = k; }
  cls[i] = best;
}
// snow: highest, north-facing, smooth
{
  for (let i = 0; i < N; i++) {
    if (!inside[i]) continue;
    const north = -gy[i]; // gy>0 means elevation increases southwards → slope faces north
    const sScore = (demB[i] - 2700) / 80 + gy[i] * 3;
    if (sScore > 0 && cls[i] !== C.WATER) cls[i] = C.SNOW;
    void north;
  }
}

const clsCol = [[0, 0, 0], [170, 200, 100], [220, 190, 120], [40, 90, 70], [150, 150, 150], [250, 250, 250], [60, 110, 200]];
async function dumpClasses(name, lab) {
  const o = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) { const c = clsCol[lab[i]] || [255, 0, 255]; o[i * 4] = c[0]; o[i * 4 + 1] = c[1]; o[i * 4 + 2] = c[2]; o[i * 4 + 3] = 255; }
  await dbg(name, o);
}
removeSmall(cls, W, H, 60);
await dumpClasses('classes', cls);


// ---------- rivers from flow accumulation ----------
console.time('flow');
const dir = new Int32Array(N).fill(-1); // downstream index
{
  // priority-flood (min-heap) from the territory edge
  const filled = new Float32Array(N), done = new Uint8Array(N);
  const heap = []; // [elev, idx] binary heap
  const push = (e, i) => { heap.push([e, i]); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  for (let i = 0; i < N; i++) {
    if (!inside[i]) continue;
    const x = i % W, y = (i - x) / W;
    let edge = false;
    for (const j of [i - 1, i + 1, i - W, i + W]) if (!inside[j]) edge = true;
    if (edge) { done[i] = 1; filled[i] = demS[i]; push(demS[i], i); }
  }
  const nb8 = [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1];
  let eps = 0;
  while (heap.length) {
    const [e, i] = pop();
    for (const o of nb8) {
      const j = i + o; if (j < 0 || j >= N || done[j] || !inside[j]) continue;
      done[j] = 1; eps += 1e-6;
      filled[j] = Math.max(demS[j], e + 1e-4);
      dir[j] = i; // flows toward the cell it was reached from
      push(filled[j], j);
    }
  }
}
const acc = new Float32Array(N);
{
  // accumulate: process cells in order of decreasing filled elevation → use topological order via indegree
  const indeg = new Int32Array(N);
  for (let i = 0; i < N; i++) if (dir[i] >= 0) indeg[dir[i]]++;
  const q = new Int32Array(N); let qh = 0, qt = 0;
  for (let i = 0; i < N; i++) if (inside[i]) { acc[i] = 1; if (!indeg[i]) q[qt++] = i; }
  while (qh < qt) { const i = q[qh++]; const d = dir[i]; if (d >= 0) { acc[d] += acc[i]; if (--indeg[d] === 0) q[qt++] = d; } }
}
console.timeEnd('flow');
// trace river polylines
const RIVER_T = 22000; // px (~15 km²)
const isRiv = (i) => inside[i] && acc[i] > RIVER_T;
const used = new Uint8Array(N);
const rivers = [];
{
  // heads: river cells with no river upstream neighbour
  const hasUp = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (isRiv(i) && dir[i] >= 0) hasUp[dir[i]] = 1;
  const heads = [];
  for (let i = 0; i < N; i++) if (isRiv(i) && !hasUp[i]) heads.push(i);
  heads.sort((a, b) => acc[b] - acc[a]);
  // trace from the largest final stem: start at heads sorted by path length → simpler: trace each head until used
  for (const h of heads) {
    const pts = []; let i = h, joined = -1;
    while (i >= 0 && inside[i]) {
      pts.push(i);
      if (used[i]) { joined = i; break; }
      used[i] = 1;
      i = dir[i];
    }
    if (pts.length > 6) rivers.push({ pts: pts.map((k) => [k % W, Math.floor(k / W), acc[k]]), joined });
  }
}
// smooth polylines (keep ends) and resample every ~2 px
function smoothLine(p, it = 4) {
  let a = p.map((q) => q.slice());
  for (let k = 0; k < it; k++) {
    const b = [a[0]];
    for (let i = 1; i < a.length - 1; i++) b.push([(a[i - 1][0] + 2 * a[i][0] + a[i + 1][0]) / 4, (a[i - 1][1] + 2 * a[i][1] + a[i + 1][1]) / 4, a[i][2]]);
    b.push(a[a.length - 1]); a = b;
  }
  return a;
}
for (const r of rivers) r.pts = smoothLine(r.pts, 10);
console.log('rivers', rivers.length, 'max acc', acc.reduce((a, b) => Math.max(a, b), 0));

// ---------- piece labelling ----------
// piece key: class | band | aspect, then connected components → piece ids
const LIGHT = [-0.75, -0.55]; // light comes from the west-north-west (towards -x, -y)
const llen = Math.hypot(...LIGHT); LIGHT[0] /= llen; LIGHT[1] /= llen;
const gxs = blur(gx, W, H, 6), gys = blur(gy, W, H, 6);
const sub = new Int32Array(N); // sub-key
const BANDH = 300;
for (let i = 0; i < N; i++) {
  if (!inside[i]) continue;
  const c = cls[i];
  const band = Math.max(0, Math.floor((demBB[i] - 950) / BANDH));
  const illum = -(gxs[i] * LIGHT[0] + gys[i] * LIGHT[1]); // >0: slope faces light
  const lit = illum > -0.02 ? 1 : 0;
  if (c === C.MEADOW || c === C.FOREST || c === C.ROCK) sub[i] = c * 1000 + band * 10 + lit;
  else sub[i] = c * 1000;
}
// fields → parcels by anisotropic voronoi
const R = rng(7);
const parcels = [];
{
  // jittered seeds on a rotated lattice (valley axis ~ ENE), cell ≈ 16 × 34 px
  const ang = -0.38, ca = Math.cos(ang), sa = Math.sin(ang);
  const A = 15, B = 30;
  for (let v = -80; v < 120; v++) for (let u = -40; u < 160; u++) {
    const lu = (u + 0.5 + (R() - 0.5) * 0.7) * B, lv = (v + 0.5 + (R() - 0.5) * 0.6) * A + (u % 2) * A * 0.5;
    const x = lu * ca - lv * sa, y = lu * sa + lv * ca;
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const i = Math.floor(y) * W + Math.floor(x);
    if (cls[i] !== C.FIELD) continue;
    const a2 = ang + (R() - 0.5) * 0.5;
    parcels.push({ x, y, c: Math.cos(a2), s: Math.sin(a2), sx: 1 / (B * (0.8 + R() * 0.5)), sy: 1 / (A * (0.8 + R() * 0.5)) });
  }
  // grid accel
  const G = 48, gw = Math.ceil(W / G), gh = Math.ceil(H / G), grid = Array.from({ length: gw * gh }, () => []);
  parcels.forEach((p, k) => grid[Math.floor(p.y / G) * gw + Math.floor(p.x / G)].push(k));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (cls[i] !== C.FIELD) continue;
    const cx = Math.floor(x / G), cy = Math.floor(y / G); let best = 1e9, bk = 0;
    for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) {
      const gx2 = cx + k, gy2 = cy + j; if (gx2 < 0 || gy2 < 0 || gx2 >= gw || gy2 >= gh) continue;
      for (const pk of grid[gy2 * gw + gx2]) {
        const p = parcels[pk], dx = x - p.x, dy = y - p.y;
        const u = (dx * p.c + dy * p.s) * p.sx, v = (-dx * p.s + dy * p.c) * p.sy;
        const d = u * u + v * v; if (d < best) { best = d; bk = pk; }
      }
    }
    sub[i] = C.FIELD * 1000 + 100000 + bk;
  }
}
// lakes: Estany de Puigcerdà (tiny, so slightly exaggerated)
{
  const lx = L.lngToX(1.9262), ly = L.latToY(42.4350);
  for (let y = -12; y <= 12; y++) for (let x = -12; x <= 12; x++) {
    const u = x / 7.5, v = y / 5; if (u * u + v * v > 1) continue;
    sub[Math.round(ly + y) * W + Math.round(lx + x)] = C.WATER * 1000;
  }
}
// rivers: width by accumulation, cut into segments, painted on top
const riverSeg = [];
{
  let segId = 0;
  for (const r of rivers) {
    const p = r.pts; let start = 0;
    for (let k = 1; k < p.length; k++) {
      let len = 0; for (let j = start + 1; j <= k; j++) len += Math.hypot(p[j][0] - p[j - 1][0], p[j][1] - p[j - 1][1]);
      if (len < 34 && k < p.length - 1) continue;
      const seg = p.slice(start, k + 1); start = k;
      const id = 900000 + segId++;
      const a = seg[0], b = seg[seg.length - 1];
      riverSeg.push({ id, ang: Math.atan2(b[1] - a[1], b[0] - a[0]) });
      for (let j = 1; j < seg.length; j++) {
        const [x0, y0, a0] = seg[j - 1], [x1, y1] = seg[j];
        const w = Math.min(3.6, 1.15 + 0.62 * Math.log10(a0 / RIVER_T + 1) * 3.2);
        const minx = Math.floor(Math.min(x0, x1) - w - 1), maxx = Math.ceil(Math.max(x0, x1) + w + 1);
        const miny = Math.floor(Math.min(y0, y1) - w - 1), maxy = Math.ceil(Math.max(y0, y1) + w + 1);
        for (let y = miny; y <= maxy; y++) for (let x = minx; x <= maxx; x++) {
          const i = y * W + x; if (x < 0 || y < 0 || x >= W || y >= H || !inside[i]) continue;
          const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1;
          const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / l2));
          const d = Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy));
          if (d <= w) sub[i] = id;
        }
      }
    }
  }
}
// clean up: majority filter on sub labels and remove crumbs
let lab = modeFilter(sub, W, H, 1);
// do not let rivers be eaten: restore river cells
for (let i = 0; i < N; i++) if (sub[i] >= 900000) lab[i] = sub[i];
const isRiverKey = (k) => k >= 900000;
removeSmall(lab, W, H, 70, isRiverKey);
// connected components → final piece ids
const { comp, n: nComp, sizes } = components(lab, W, H);
console.log('pieces', nComp);

// ---------- per piece stats ----------
const P = Array.from({ length: nComp + 1 }, () => ({ n: 0, sx: 0, sy: 0, sxx: 0, syy: 0, sxy: 0, gx: 0, gy: 0, e: 0, r: 0, g: 0, b: 0, key: 0 }));
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x, c = comp[i]; if (!c) continue;
  const p = P[c]; p.n++; p.sx += x; p.sy += y; p.sxx += x * x; p.syy += y * y; p.sxy += x * y;
  p.gx += gxs[i]; p.gy += gys[i]; p.e += demS[i]; p.r += nrB[i]; p.g += ngB[i]; p.b += nbB[i]; p.key = lab[i];
}
// species ids (must match the shader table)
const SP = {
  MEADOW_SUN: 1, MEADOW_SHADE: 2, ALP_SUN: 3, ALP_SHADE: 4, HAY: 5, PEAR: 6, CHERRY: 7, LIME: 8,
  POPLAR_SUN: 9, POPLAR_SHADE: 10, WALNUT: 11, ROCK_SUN: 12, ROCK_SHADE: 13, SNOW: 14, WATER: 15, LAKE: 16,
};
const segAng = new Map(riverSeg.map((s) => [s.id, s.ang]));
const table = new Uint8Array((nComp + 1) * 4);
const R2 = rng(99);
for (let c = 1; c <= nComp; c++) {
  const p = P[c]; if (!p.n) continue;
  const k = p.key, cl = Math.floor((k >= 900000 ? C.WATER * 1000 : k >= 100000 ? C.FIELD * 1000 : k) / 1000);
  const mx = p.sx / p.n, my = p.sy / p.n, e = p.e / p.n;
  const cxx = p.sxx / p.n - mx * mx, cyy = p.syy / p.n - my * my, cxy = p.sxy / p.n - mx * my;
  const tr = cxx + cyy, det = cxx * cyy - cxy * cxy, l1 = tr / 2 + Math.sqrt(Math.max(0, tr * tr / 4 - det)), l2 = tr / 2 - Math.sqrt(Math.max(0, tr * tr / 4 - det));
  const pca = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  const contour = Math.atan2(p.gx, -p.gy); // perpendicular to gradient
  let ang = l1 > 2.2 * Math.max(l2, 1) ? pca : (Math.hypot(p.gx, p.gy) / p.n > 0.03 ? contour : pca);
  const lit = k % 10 === 1;
  let sp = SP.MEADOW_SUN;
  const r = p.r / p.n, g = p.g / p.n, b = p.b / p.n;
  if (cl === C.MEADOW) sp = e > 1850 ? (lit ? SP.ALP_SUN : SP.ALP_SHADE) : (lit ? SP.MEADOW_SUN : SP.MEADOW_SHADE);
  else if (cl === C.FOREST) sp = lit ? SP.POPLAR_SUN : (e < 1500 && R2() < 0.55 ? SP.WALNUT : SP.POPLAR_SHADE);
  else if (cl === C.ROCK) sp = lit ? SP.ROCK_SUN : SP.ROCK_SHADE;
  else if (cl === C.SNOW) sp = SP.SNOW;
  else if (cl === C.WATER) { sp = k >= 900000 ? SP.WATER : SP.LAKE; if (segAng.has(k)) ang = segAng.get(k); }
  else if (cl === C.FIELD) {
    const green = g - (r + b) / 2, l = (r + g + b) / 3, warm = r - b;
    const roll = R2();
    if (green > 0.035 || roll < 0.18) sp = roll < 0.5 ? SP.MEADOW_SUN : SP.LIME;
    else if (l > 0.62) sp = SP.HAY;
    else if (warm > 0.06) sp = roll < 0.6 ? SP.PEAR : SP.CHERRY;
    else sp = roll < 0.5 ? SP.HAY : SP.PEAR;
  }
  let a = ((ang % Math.PI) + Math.PI) % Math.PI;
  table[c * 4] = sp;
  table[c * 4 + 1] = Math.round(a / Math.PI * 255) & 255;
  table[c * 4 + 2] = Math.round(R2() * 255);
  table[c * 4 + 3] = Math.round(R2() * 255);
}

// ---------- distance to piece edge ----------
const bnd = new Uint8Array(N);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x, c = comp[i];
  if ((x > 0 && comp[i - 1] !== c) || (x < W - 1 && comp[i + 1] !== c) || (y > 0 && comp[i - W] !== c) || (y < H - 1 && comp[i + W] !== c)) bnd[i] = 1;
}
const dEdge = edt(bnd, W, H);
// smooth the staircase: blur each texel's own-signed distance field (consistent across two-piece borders)
const dSm = new Float32Array(N);
{
  const r = 2, sg = 1.15, wts = [];
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) wts.push([i, j, Math.exp(-(i * i + j * j) / (2 * sg * sg))]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = y * W + x, c = comp[t];
    if (dEdge[t] > 3) { dSm[t] = dEdge[t] + 0.5; continue; }
    let a = 0, ws = 0;
    for (const [i, j, w] of wts) {
      const xx = Math.min(W - 1, Math.max(0, x + i)), yy = Math.min(H - 1, Math.max(0, y + j)), k = yy * W + xx;
      const d = dEdge[k] + 0.5;
      a += w * (comp[k] === c ? d : -d); ws += w;
    }
    dSm[t] = Math.max(0.02, a / ws);
  }
}

// ---------- encode ----------
const ids = new Uint8Array(N * 3);
for (let i = 0; i < N; i++) {
  const c = comp[i];
  ids[i * 3] = c & 255; ids[i * 3 + 1] = c >> 8;
  ids[i * 3 + 2] = Math.min(255, Math.round(dSm[i] * 8));
}
await sharp(Buffer.from(ids), { raw: { width: W, height: H, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(path.join(OUT, 'pieces.webp'));
fs.writeFileSync(path.join(OUT, 'table.bin'), table);
// aux (half res): outline signed distance, elevation 16-bit
const HW = W / 2, HH = H / 2;
const aux = new Uint8Array(HW * HH * 3);
// elevation extrapolated outwards (normalised convolution) so the relief normals stay calm at the outline
const eIn = new Float32Array(N), mIn = new Float32Array(N);
for (let i = 0; i < N; i++) if (inside[i]) { eIn[i] = demS[i]; mIn[i] = 1; }
const demX = new Float32Array(demS);
for (const sg of [40, 12, 4]) {
  const a = blur(eIn, W, H, sg), b = blur(mIn, W, H, sg);
  for (let i = 0; i < N; i++) if (!inside[i] && b[i] > 1e-4) demX[i] = a[i] / b[i];
}
for (let y = 0; y < HH; y++) for (let x = 0; x < HW; x++) {
  const i = (2 * y) * W + 2 * x, j = y * HW + x;
  const sd = (outlineSD[i] + outlineSD[i + 1] + outlineSD[i + W] + outlineSD[i + W + 1]) / 4 + 0.5;
  aux[j * 3] = Math.max(0, Math.min(255, Math.round(128 + sd * 4)));
  const e = (demX[i] + demX[i + 1] + demX[i + W] + demX[i + W + 1]) / 4;
  const q = Math.max(0, Math.min(65535, Math.round(e * 16)));
  aux[j * 3 + 1] = q >> 8; aux[j * 3 + 2] = q & 255;
}
await sharp(Buffer.from(aux), { raw: { width: HW, height: HH, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(path.join(OUT, 'aux.webp'));

// debug: species map
if (DBG) {
  const pal = [[0, 0, 0], [184, 198, 106], [143, 174, 88], [168, 176, 112], [140, 150, 100], [224, 194, 122], [217, 163, 131], [184, 113, 74], [194, 207, 120], [63, 117, 80], [47, 94, 72], [90, 63, 44], [170, 165, 156], [130, 132, 146], [241, 236, 224], [111, 156, 192], [79, 127, 174]];
  const o = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    const c = comp[i], sp = table[c * 4], col = pal[sp] || [0, 0, 0];
    const edge = dEdge[i] < 0.6 ? 0.55 : 1;
    o[i * 4] = col[0] * edge; o[i * 4 + 1] = col[1] * edge; o[i * 4 + 2] = col[2] * edge; o[i * 4 + 3] = 255;
  }
  await dbg('species', o);
}
