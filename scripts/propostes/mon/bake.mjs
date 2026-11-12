// «Món» bake: turns the z11 DEM + z12 orthophoto + places into what the page loads:
//   data/ground.webp  the flat painted ground plane (gouache masses, field patchwork, rivers, baked sprite shadows)
//   data/info.png     R = land mask, G = elevation (m/12) — 1 px per 2 world units
//   data/things.bin   where every standing sprite goes (mountains, trees, villages, flocks…), 8 bytes each
//   data/world.json   world frame, sprite kind names, places, the trail graph
// The orthophoto is only read as information (dark = forest, flat + open = fields). Nothing of it is shown.
// usage: node scripts/propostes/mon/bake.mjs [debugDir]
import sharp from 'sharp';
import { createCanvas } from '@napi-rs/canvas';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { ROOT, OUT, mosaic, elevations, MW, MH, lngToPx, latToPx, rng, hash2, vnoise, fbm, blur as blurWH, hex, mix, clamp, smooth } from './lib.mjs';
import { KINDS, kindId } from './kinds.mjs';

const DEBUG = process.argv[2];
mkdirSync(OUT, { recursive: true });
const KM = 0.0564;      // km per z11 pixel at 42.45° N
const TEX = 4;          // ground texture pixels per world unit (= per z11 pixel)
const MARGIN = 40;
const idx = (x, y) => y * MW + x;
const blur = (f, r, w) => blurWH(f, MW, MH, r, w);
const R = rng(20261112);

// ───────────────────────── rasters ─────────────────────────
console.time('load');
const demRaw = elevations(await mosaic('dem'));
const insRaw = elevations(await mosaic('inset'));
const photo12 = await mosaic('imagery', 12);
console.timeEnd('load');

const inside = new Uint8Array(MW * MH);
{
  const out = new Uint8Array(MW * MH), stack = [];
  for (let x = 0; x < MW; x++) stack.push(idx(x, 0), idx(x, MH - 1));
  for (let y = 0; y < MH; y++) stack.push(idx(0, y), idx(MW - 1, y));
  while (stack.length) {
    const i = stack.pop();
    if (out[i] || insRaw[i] > 0) continue;
    out[i] = 1;
    const x = i % MW, y = (i / MW) | 0;
    if (x > 0) stack.push(i - 1); if (x < MW - 1) stack.push(i + 1);
    if (y > 0) stack.push(i - MW); if (y < MH - 1) stack.push(i + MW);
  }
  for (let i = 0; i < MW * MH; i++) inside[i] = out[i] ? 0 : 1;
}
const dem = Float32Array.from(demRaw);
for (let pass = 0; pass < 60; pass++) { // fill holes and grow the relief outwards a little
  for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) {
    const i = idx(x, y);
    if (dem[i] > 0) continue;
    let s = 0, n = 0;
    for (const j of [i - 1, i + 1, i - MW, i + MW]) if (dem[j] > 0) { s += dem[j]; n++; }
    if (n) dem[i] = -s / n;
  }
  for (let i = 0; i < dem.length; i++) if (dem[i] < 0) dem[i] = -dem[i];
}
const bil = (f, x, y) => {
  x = Math.min(MW - 1.001, Math.max(0, x)); y = Math.min(MH - 1.001, Math.max(0, y));
  const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, i = yi * MW + xi;
  return f[i] * (1 - fx) * (1 - fy) + f[i + 1] * fx * (1 - fy) + f[i + MW] * (1 - fx) * fy + f[i + MW + 1] * fx * fy;
};
const hasDem = Float32Array.from(dem, (v) => (v > 0 ? 1 : 0));
const insideF32 = Float32Array.from(inside);
const demS = blur(dem, 2, hasDem);
const demL = blur(dem, 5, hasDem);
const demXL = blur(dem, 12, hasDem);
const slope = new Float32Array(MW * MH);
const shade = new Float32Array(MW * MH);   // 0 (in shadow) … 1 (facing the sun)
{
  const L = [-0.72, 0.42, 0.55], ll = Math.hypot(...L);
  for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) {
    const i = idx(x, y), dx = (demS[i + 1] - demS[i - 1]) / (2 * KM * 1000), dy = (demS[i + MW] - demS[i - MW]) / (2 * KM * 1000);
    slope[i] = (Math.atan(Math.hypot(dx, dy)) * 180) / Math.PI;
    const k = 2.2, nx = -dx * k, ny = -dy * k, nl = Math.hypot(nx, ny, 1);
    shade[i] = clamp(((nx * L[0] + ny * L[1] + L[2]) / (nl * ll)) * 0.5 + 0.5 + 0.02);
  }
}
const slopeS = blur(slope, 2);
const shadeS = blur(shade, 1);

const lum = new Float32Array(MW * MH), warm = new Float32Array(MW * MH);
for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
    const p = ((y * 2 + dy) * photo12.w + x * 2 + dx) * 4;
    if (photo12.data[p + 3] < 200) continue;
    r += photo12.data[p]; g += photo12.data[p + 1]; b += photo12.data[p + 2]; n++;
  }
  if (!n) continue;
  lum[idx(x, y)] = (0.3 * r + 0.59 * g + 0.11 * b) / n;
  warm[idx(x, y)] = (r - b) / n;
}
const lumWide = blur(lum, 40, insideF32);
const lumS = blur(lum, 1, insideF32);

// lakes: flat water in the raw relief
const lake = new Uint8Array(MW * MH);
{
  const flat = new Uint8Array(MW * MH);
  for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) {
    const i = idx(x, y); if (!inside[i]) continue;
    let m = 0; for (const j of [i - 1, i + 1, i - MW, i + MW, i - MW - 1, i - MW + 1, i + MW - 1, i + MW + 1]) m = Math.max(m, Math.abs(demRaw[j] - demRaw[i]));
    flat[i] = m < 0.35 && demRaw[i] > 1400 && lum[i] < 70 ? 1 : 0;
  }
  const seen = new Uint8Array(MW * MH);
  for (let i = 0; i < flat.length; i++) {
    if (!flat[i] || seen[i]) continue;
    const comp = [i]; seen[i] = 1;
    for (let k = 0; k < comp.length; k++) { const c = comp[k]; for (const j of [c - 1, c + 1, c - MW, c + MW]) if (flat[j] && !seen[j]) { seen[j] = 1; comp.push(j); } }
    if (comp.length >= 14) for (const c of comp) lake[c] = 1;
  }
}

// places
const places = JSON.parse(readFileSync(path.join(ROOT, 'public/data/places.geojson'), 'utf8')).features
  .map((f) => ({ ...f.properties, px: lngToPx(f.geometry.coordinates[0]), py: latToPx(f.geometry.coordinates[1]) }))
  .sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name));
const puig = places.find((p) => p.name === 'Puigcerdà');
const lakeF = blur(Float32Array.from(lake), 1);

// forest: dark in the photo, below the tree line
const forestRaw = new Float32Array(MW * MH);
for (let i = 0; i < MW * MH; i++) {
  if (!inside[i]) continue;
  const e = demS[i];
  const flatFloor = slopeS[i] < 7 && e < 1400;
  const dark = lumS[i] < (flatFloor ? Math.min(60, lumWide[i] * 0.74) : Math.min(78, lumWide[i] * 0.97 + 2));
  forestRaw[i] = dark && e < 2330 && e > 0 && !lake[i] ? 1 : 0;
}
const forestF = blur(forestRaw, 2);
// fields: the open, flat valley floor
const fieldRaw = new Float32Array(MW * MH);
for (let i = 0; i < MW * MH; i++) if (inside[i]) fieldRaw[i] = slopeS[i] < 6.5 && demS[i] < 1560 && forestF[i] < 0.45 ? 1 : 0;
const fieldF = blur(fieldRaw, 3);
const landF = blur(insideF32, 3);

// ───────────────────────── rivers (flow accumulation) ─────────────────────────
console.time('rivers');
const rivers = []; // polylines of [x, y, width] in mosaic pixels
const riverD = new Float32Array(MW * MH); // widths rasterised (for exclusion)
{
  const N = MW * MH, filled = new Float32Array(N), done = new Uint8Array(N);
  const hk = [], hv = [];
  const push = (e, i) => { hk.push(e); hv.push(i); let k = hk.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (hk[p] <= hk[k]) break; [hk[p], hk[k]] = [hk[k], hk[p]]; [hv[p], hv[k]] = [hv[k], hv[p]]; k = p; } };
  const pop = () => { const e = hk[0], v = hv[0], le = hk.pop(), lv = hv.pop(); if (hk.length) { hk[0] = le; hv[0] = lv; let k = 0; for (;;) { const l = k * 2 + 1, r = l + 1; let m = k; if (l < hk.length && hk[l] < hk[m]) m = l; if (r < hk.length && hk[r] < hk[m]) m = r; if (m === k) break; [hk[m], hk[k]] = [hk[k], hk[m]]; [hv[m], hv[k]] = [hv[k], hv[m]]; k = m; } } return [e, v]; };
  const NB = [-1, 1, -MW, MW, -MW - 1, -MW + 1, MW - 1, MW + 1];
  const down = new Int32Array(N).fill(-1);
  for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) {
    const i = idx(x, y); if (!inside[i]) continue;
    for (const d of NB) if (!inside[i + d]) { filled[i] = dem[i]; done[i] = 1; push(dem[i], i); break; }
  }
  const order = [];
  while (hk.length) {
    const [e, i] = pop(); order.push(i);
    for (const d of NB) { const j = i + d; if (!inside[j] || done[j]) continue; done[j] = 1; filled[j] = Math.max(dem[j], e + 0.01); down[j] = i; push(filled[j], j); }
  }
  const acc = new Float32Array(N).fill(1);
  for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; if (down[i] >= 0) acc[down[i]] += acc[i]; }
  const T = 3400, isR = (i) => acc[i] > T;
  const visited = new Uint8Array(N), hasUp = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (isR(i) && down[i] >= 0) hasUp[down[i]] = 1;
  const heads = []; for (let i = 0; i < N; i++) if (isR(i) && !hasUp[i]) heads.push(i);
  heads.sort((a, b) => acc[a] - acc[b]);
  for (const h of heads) {
    const line = []; let i = h;
    while (i >= 0) { line.push([i % MW, (i / MW) | 0, Math.min(2.9, 0.34 + Math.pow(acc[i] / T, 0.42) * 0.36)]); if (visited[i]) break; visited[i] = 1; i = down[i]; }
    if (line.length < 6) continue;
    for (let it = 0; it < 5; it++) for (let k = 1; k < line.length - 1; k++) { line[k][0] = (line[k - 1][0] + line[k][0] * 2 + line[k + 1][0]) / 4; line[k][1] = (line[k - 1][1] + line[k][1] * 2 + line[k + 1][1]) / 4; }
    rivers.push(line);
  }
  for (const line of rivers) for (const [x, y, w] of line) riverD[idx(Math.round(x), Math.round(y))] = w;
}
const riverNear = blur(Float32Array.from(riverD, (v) => (v > 0 ? 1 : 0)), 1);
console.timeEnd('rivers');

// ───────────────────────── world frame ─────────────────────────
let bx0 = MW, by0 = MH, bx1 = 0, by1 = 0;
for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (inside[idx(x, y)]) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
const cx0 = bx0 - MARGIN, cy0 = by0 - MARGIN, cw = bx1 - bx0 + 1 + 2 * MARGIN, ch = by1 - by0 + 1 + 2 * MARGIN;
console.log({ cx0, cy0, cw, ch, tex: [cw * TEX, ch * TEX] });
for (const p of places) { p.x = p.px - cx0; p.z = p.py - cy0; p.elev = Math.round(bil(dem, p.px, p.py)); }

// ───────────────────────── trails: least-cost paths between neighbouring places ─────────────────────────
console.time('trails');
const trailMask = new Float32Array(MW * MH);
const edges = [];
{
  const N = places.length, pairs = new Map();
  const d2 = (a, b) => Math.hypot(a.px - b.px, a.py - b.py);
  const addPair = (i, j) => { if (i === j) return; const k = i < j ? i * 1000 + j : j * 1000 + i; if (!pairs.has(k)) pairs.set(k, [Math.min(i, j), Math.max(i, j)]); };
  for (let i = 0; i < N; i++) {
    const near = places.map((p, j) => [d2(places[i], p), j]).filter(([d, j]) => j !== i && d < 75).sort((a, b) => a[0] - b[0]);
    // nearest neighbours, skipping ones that lie behind an already chosen one (relative-neighbourhood flavour)
    const chosen = [];
    for (const [d, j] of near) {
      if (chosen.length >= 3) break;
      if (chosen.some((c) => d2(places[c], places[j]) < d * 0.8)) continue;
      chosen.push(j); addPair(i, j);
    }
  }
  // connect the components
  const parent = places.map((_, i) => i), find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (const [a, b] of pairs.values()) parent[find(a)] = find(b);
  for (;;) {
    let best = null;
    for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) if (find(i) !== find(j)) { const d = d2(places[i], places[j]); if (!best || d < best[0]) best = [d, i, j]; }
    if (!best) break;
    addPair(best[1], best[2]); parent[find(best[1])] = find(best[2]);
  }
  const list = [...pairs.values()].sort((a, b) => (places[b[0]].priority + places[b[1]].priority) - (places[a[0]].priority + places[a[1]].priority) || d2(places[a[0]], places[a[1]]) - d2(places[b[0]], places[b[1]]));
  // A*
  const NN = MW * MH, g = new Float32Array(NN), from = new Int32Array(NN), stamp = new Int32Array(NN); let tick = 0;
  const stepCost = (i) => { const s = slopeS[i]; return (1 + (s / 11) * (s / 11) + (demS[i] > 2250 ? 3 : 0) + riverNear[i] * 0.8 + (lake[i] ? 30 : 0)) * (0.55 + 1.5 * vnoise((i % MW) / 4.3, ((i / MW) | 0) / 4.3, 91)) * (trailMask[i] > 0 ? 0.3 : 1); };
  const NB = [[-1, 0, 1], [1, 0, 1], [0, -1, 1], [0, 1, 1], [-1, -1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [1, 1, 1.414]];
  for (const [a, b] of list) {
    const A = places[a], B = places[b];
    const sx = Math.round(A.px), sy = Math.round(A.py), tx = Math.round(B.px), ty = Math.round(B.py), s = idx(sx, sy), t = idx(tx, ty);
    tick++;
    const hk = [], hv = [];
    const push = (e, i) => { hk.push(e); hv.push(i); let k = hk.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (hk[p] <= hk[k]) break; [hk[p], hk[k]] = [hk[k], hk[p]]; [hv[p], hv[k]] = [hv[k], hv[p]]; k = p; } };
    const pop = () => { const v = hv[0], le = hk.pop(), lv = hv.pop(); if (hk.length) { hk[0] = le; hv[0] = lv; let k = 0; for (;;) { const l = k * 2 + 1, r = l + 1; let m = k; if (l < hk.length && hk[l] < hk[m]) m = l; if (r < hk.length && hk[r] < hk[m]) m = r; if (m === k) break; [hk[m], hk[k]] = [hk[k], hk[m]]; [hv[m], hv[k]] = [hv[k], hv[m]]; k = m; } } return v; };
    g[s] = 0; stamp[s] = tick; from[s] = -1; push(0, s);
    let found = false;
    while (hk.length) {
      const i = pop(); if (i === t) { found = true; break; }
      const x = i % MW, y = (i / MW) | 0;
      for (const [dx, dy, dl] of NB) {
        const j = idx(x + dx, y + dy); if (!inside[j] && j !== t) continue;
        const c = g[i] + dl * stepCost(j);
        if (stamp[j] === tick && g[j] <= c) continue;
        g[j] = c; stamp[j] = tick; from[j] = i;
        push(c + Math.hypot(x + dx - tx, y + dy - ty) * 0.3, j);
      }
    }
    if (!found) continue;
    let line = []; for (let i = t; i >= 0; i = from[i]) line.push([i % MW, (i / MW) | 0]);
    line.reverse();
    for (const [x, y] of line) trailMask[idx(x, y)] = 1;
    line[0] = [A.px, A.py]; line[line.length - 1] = [B.px, B.py];
    for (let it = 0; it < 14; it++) for (let k = 1; k < line.length - 1; k++) { line[k] = [(line[k - 1][0] + line[k][0] * 2 + line[k + 1][0]) / 4, (line[k - 1][1] + line[k][1] * 2 + line[k + 1][1]) / 4]; }
    // thin to ~1.5 px steps
    const thin = [line[0]]; for (let k = 1; k < line.length - 1; k++) if (k % 2 === 0) thin.push(line[k]); thin.push(line[line.length - 1]);
    edges.push({ a, b, pts: thin });
  }
}
const trailNear = blur(trailMask, 1);
console.timeEnd('trails');
console.log('trail edges', edges.length);

// ───────────────────────── where things stand ─────────────────────────
console.time('place');
const things = []; // [px, py, kind, heightUnits, lod, flags]
const add = (px, py, name, h, flags = 0) => things.push([px, py, kindId(name), h, (R() * 256) | 0, flags]);
const occ = new Float32Array(MW * MH); // 1 where something low already stands (villages, lakes)
const mark = (px, py, r) => { for (let y = Math.floor(py - r); y <= py + r; y++) for (let x = Math.floor(px - r); x <= px + r; x++) if (Math.hypot(x - px, y - py) <= r && x >= 0 && y >= 0 && x < MW && y < MH) occ[idx(x, y)] = 1; };

// villages
for (const p of places) {
  let name, h;
  if (p.name === 'Puigcerdà') { name = 'puigcerda'; h = 13; }
  else if (p.priority >= 3) { name = 'town' + ((R() * 2) | 0); h = 9.5; }
  else if (p.priority === 2 || p.kind === 'village') { name = 'village' + ((R() * 3) | 0); h = p.priority === 2 ? 7.4 : 6.2; }
  else if (p.kind === 'isolated_dwelling') { name = 'chapel'; h = 4.2; }
  else { name = (R() < 0.18 ? 'chapel' : 'hamlet' + ((R() * 3) | 0)); h = 4.4 + R() * 0.6; }
  p.sprite = name; p.h = h;
  add(p.px, p.py, name, h);
  mark(p.px, p.py, h * 0.62);
}
for (let i = 0; i < MW * MH; i++) if (lake[i]) occ[i] = 1;

// mountains: greedy from the highest summit down, along the ridges
const mountains = [];
{
  const cand = [];
  for (let y = 4; y < MH - 4; y++) for (let x = 4; x < MW - 4; x++) {
    const i = idx(x, y); if (!inside[i] || landF[i] < 0.93) continue;
    const e = demS[i], rel = e - demXL[i];
    if (e < 1480 || rel < 22 + (e < 1900 ? 14 : 0)) continue;
    cand.push([e + rel * 1.5 + hash2(x, y, 7) * 30, x, y, e, rel]);
  }
  cand.sort((a, b) => b[0] - a[0]);
  const cell = 16, gw = Math.ceil(MW / cell), grid = Array.from({ length: gw * Math.ceil(MH / cell) }, () => []);
  for (const [, x, y, e, rel] of cand) {
    const h = (9 + ((e - 1400) / 1500) * 50) * (0.9 + hash2(x, y, 3) * 0.22) * (0.85 + clamp(rel / 160) * 0.3);
    const r = Math.max(6, h * (e < 1760 ? 0.62 : 0.44));
    let ok = true;
    const gx = (x / cell) | 0, gy = (y / cell) | 0;
    for (let yy = gy - 2; yy <= gy + 2 && ok; yy++) for (let xx = gx - 2; xx <= gx + 2 && ok; xx++) {
      const c = grid[yy * gw + xx]; if (!c) continue;
      for (const m of c) if (Math.hypot(m[0] - x, m[1] - y) < Math.max(r, m[3]) * (0.9 + hash2(x, y, 5) * 0.3)) { ok = false; break; }
    }
    if (!ok) continue;
    // keep the village plazas clear
    if (places.some((p) => Math.hypot(p.px - x, p.py - y) < p.h * 0.8 + h * 0.45)) continue;
    const m = [x, y, h, r, e]; grid[gy * gw + gx].push(m); mountains.push(m);
  }
  for (const [x, y, h, , e] of mountains) {
    const v = (hash2(x, y, 11) * 6) | 0;
    const name = e >= 2480 ? 'm2' + v : e >= 2080 ? 'm1' + v : e >= 1760 ? 'm0' + v : 'hill' + (v % 4);
    add(x + hash2(x, y, 1) - 0.5, y + hash2(x, y, 2) - 0.5, name, name.startsWith('hill') ? h * 0.62 : Math.min(62, h));
  }
}
// trees
let nFir = 0, nLeaf = 0;
{
  const g = 2.15;
  for (let y = 0; y < MH; y += g) for (let x = 0; x < MW; x += g) {
    const px = x + hash2(x * 7.1, y * 7.3, 21) * g, py = y + hash2(x * 7.7, y * 7.9, 22) * g, i = idx(px | 0, py | 0);
    if (!inside[i] || landF[i] < 0.9 || occ[i]) continue;
    const f = bil(forestF, px, py), e = demS[i];
    if (f > 0.42 + hash2(x * 3.3, y * 3.7, 23) * 0.3 && trailNear[i] < 0.3 && riverNear[i] < 0.5) {
      const low = e < 1250 && slopeS[i] < 9; // riverside woods on the plain are broadleaf
      if (low && hash2(x, y, 24) < 0.75) { add(px, py, 'leaf' + ((hash2(x, y, 25) * 2) | 0), 2.5 + hash2(x, y, 26) * 1.0, 1); nLeaf++; }
      else { add(px, py, 'fir' + ((hash2(x, y, 25) * 3) | 0), (3.3 + hash2(x, y, 26) * 1.9) * (e > 2100 ? 0.8 : 1), 1); nFir++; }
    } else if (f > 0.1 && f <= 0.42 && hash2(x * 1.3, y * 1.7, 27) < 0.07 && e < 2250 && trailNear[i] < 0.3) { // stragglers at the forest edge
      add(px, py, e < 1300 ? 'leaf' + ((hash2(x, y, 25) * 2) | 0) : 'fir' + ((hash2(x, y, 25) * 3) | 0), 3 + hash2(x, y, 26) * 1.4, 1); nFir++;
    }
  }
  // plain: round trees dotted between the fields, poplars along the rivers
  for (let y = 0; y < MH; y += 5) for (let x = 0; x < MW; x += 5) {
    const px = x + hash2(x, y, 31) * 5, py = y + hash2(x, y, 32) * 5, i = idx(px | 0, py | 0);
    if (!inside[i] || occ[i] || fieldF[i] < 0.6 || riverNear[i] > 0.3 || trailNear[i] > 0.3) continue;
    if (hash2(x, y, 33) < 0.2) { add(px, py, hash2(x, y, 34) < 0.25 ? 'bush' : 'leaf' + ((hash2(x, y, 35) * 2) | 0), hash2(x, y, 34) < 0.25 ? 1.3 : 2.3 + hash2(x, y, 36) * 0.9, 1); nLeaf++; }
  }
  for (const line of rivers) for (let k = 2; k < line.length - 2; k += 2) {
    const [x, y, w] = line[k], i = idx(Math.round(x), Math.round(y));
    if (demS[i] > 1420 || slopeS[i] > 9 || !inside[i]) continue;
    for (const side of [-1, 1]) {
      if (hash2(k, side + 2, (x * 13) | 0) > 0.34) continue;
      const tx = line[k + 1][0] - line[k - 1][0], ty = line[k + 1][1] - line[k - 1][1], tl = Math.hypot(tx, ty) || 1;
      const px = x + (-ty / tl) * side * (w * 0.5 + 1.1 + hash2(k, 5, side + 3) * 0.8), py = y + (tx / tl) * side * (w * 0.5 + 1.1 + hash2(k, 6, side + 3) * 0.8);
      const j = idx(Math.round(px), Math.round(py)); if (!inside[j] || occ[j] || trailNear[j] > 0.4) continue;
      add(px, py, hash2(k, 8, side + 3) < 0.7 ? 'poplar0' : 'poplar1', 3.6 + hash2(k, 9, side + 3) * 1.4, 1); nLeaf++;
    }
  }
}
// flocks, herds, haystacks, boulders
let nLife = 0;
for (let y = 0; y < MH; y += 9) for (let x = 0; x < MW; x += 9) {
  const px = x + hash2(x, y, 41) * 9, py = y + hash2(x, y, 42) * 9, i = idx(px | 0, py | 0);
  if (!inside[i] || landF[i] < 0.95 || occ[i] || riverNear[i] > 0.2 || trailNear[i] > 0.5 || forestF[i] > 0.25) continue;
  const e = demS[i], s = slopeS[i], r = hash2(x, y, 43);
  if (fieldF[i] > 0.7) {
    if (r < 0.2) { add(px, py, 'cows' + ((hash2(x, y, 44) * 2) | 0), 2.3); nLife++; }
    else if (r < 0.36) { add(px, py, 'hay' + ((hash2(x, y, 44) * 2) | 0), 1.9); nLife++; }
    else if (r < 0.43) { add(px, py, 'sheep' + ((hash2(x, y, 44) * 2) | 0), 1.9); nLife++; }
  } else if (e > 1350 && e < 2350 && s < 22) {
    if (r < 0.1) { add(px, py, 'sheep' + ((hash2(x, y, 44) * 2) | 0), 1.9); nLife++; }
    else if (r < 0.16 && e < 2000) { add(px, py, 'cows' + ((hash2(x, y, 44) * 2) | 0), 2.3); nLife++; }
    else if (r < 0.34 && e > 1900) { add(px, py, 'rock' + ((hash2(x, y, 44) * 2) | 0), 1.6 + hash2(x, y, 45) * 1.6); nLife++; }
  } else if (e >= 2350 && r < 0.3) { add(px, py, 'rock' + ((hash2(x, y, 44) * 2) | 0), 1.8 + hash2(x, y, 45) * 2); nLife++; }
}
// signposts where the bigger villages meet their trails
for (const p of places) if (p.priority >= 2) {
  const e = edges.find((e) => e.a === places.indexOf(p) || e.b === places.indexOf(p)); if (!e) continue;
  const pts = e.a === places.indexOf(p) ? e.pts : [...e.pts].reverse();
  const q = pts[Math.min(pts.length - 1, Math.ceil(p.h * 0.75 / 1.5) + 1)];
  add(q[0] + 0.9, q[1] + 0.5, 'sign', 2.1);
}
// a ring of mist puffs just outside the border
let nMist = 0;
for (let y = 2; y < MH - 2; y += 7) for (let x = 2; x < MW - 2; x += 7) {
  const px = x + hash2(x, y, 51) * 7, py = y + hash2(x, y, 52) * 7, l = bil(landF, px, py);
  if (l > 0.03 && l < 0.42 && hash2(x, y, 53) < 0.8) { add(px, py, 'mist' + ((hash2(x, y, 54) * 2) | 0), 7 + hash2(x, y, 55) * 9); nMist++; }
}
console.timeEnd('place');
console.log({ mountains: mountains.length, nFir, nLeaf, nLife, nMist, total: things.length });

// ───────────────────────── ground painting ─────────────────────────
console.time('paint');
const W = cw * TEX, H = ch * TEX;
const P = {
  meadowLit: hex('#bcd96a'), meadow: hex('#93c95b'), meadowSh: hex('#5fae5a'), meadowDeep: hex('#4a9468'),
  alpLit: hex('#d3dc86'), alp: hex('#aeca72'), alpSh: hex('#7fa888'),
  forestLit: hex('#3f8556'), forest: hex('#2f6b4f'), forestSh: hex('#1f5546'),
  rockLit: hex('#efe6e2'), rock: hex('#cbbfd8'), rockSh: hex('#948fc4'),
  snowLit: hex('#ffffff'), snow: hex('#e9effc'), snowSh: hex('#bccbf2'),
  hedge: hex('#4f9a55'), mist: hex('#f3f6fb'), mistSh: hex('#d3def3'),
};
const FIELDS = [
  ['#a8cf5f', 10], ['#8fc65a', 10], ['#7dbb55', 8], ['#b8d66a', 9], ['#6fb257', 6], ['#9ccc60', 8],
  ['#cfdc74', 7], ['#c4d86e', 6], ['#e6d27a', 8], ['#dcc165', 6], ['#ecd98b', 6], ['#d2b06a', 3], ['#dfe6a0', 4], ['#c9a264', 2],
].map(([c, w]) => [hex(c), w]);
const fieldTotal = FIELDS.reduce((s, f) => s + f[1], 0);
const fieldColour = (h) => { let t = h * fieldTotal; for (const [c, w] of FIELDS) { if ((t -= w) <= 0) return c; } return FIELDS[0][0]; };

// strip-field patchwork: coarse regions each with their own orientation, split in rows of varying strips
function fieldAt(mx, my) {
  const wx = mx + (fbm(mx / 23, my / 23, 61) - 0.5) * 7, wy = my + (fbm(mx / 23, my / 23, 62) - 0.5) * 7;
  const C = 34, cxi = Math.floor(wx / C), cyi = Math.floor(wy / C);
  let best = 1e9, rid = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const sx = (cxi + i + hash2(cxi + i, cyi + j, 63)) * C, sy = (cyi + j + hash2(cxi + i, cyi + j, 64)) * C, d = (sx - wx) ** 2 + (sy - wy) ** 2;
    if (d < best) { best = d; rid = (cxi + i) * 131 + (cyi + j) * 17; }
  }
  const th = -0.5 + (hash2(rid, 1, 65) - 0.5) * 1.5, c = Math.cos(th), s = Math.sin(th);
  const u = wx * c + wy * s, v = -wx * s + wy * c;
  const rowH = 3.1 + hash2(rid, 2, 66) * 2.2, row = Math.floor(v / rowH), fv = v / rowH - row;
  const colW = 6 + hash2(rid + row * 7, 3, 67) * 8, uo = u + hash2(rid + row * 7, 4, 68) * 40, col = Math.floor(uo / colW), fu = uo / colW - col;
  const id = hash2(rid * 31 + row, col, 69);
  const edge = Math.min(Math.min(fv, 1 - fv) * rowH, Math.min(fu, 1 - fu) * colW); // px to the nearest border
  return { id, edge, th, v, u: uo };
}

// 1. flat colour masses at half resolution
const BW = W >> 1, BH = H >> 1, base = new Uint8ClampedArray(BW * BH * 4), klass = new Uint8Array(BW * BH);
for (let by = 0; by < BH; by++) for (let bx = 0; bx < BW; bx++) {
  const u = (bx + 0.5) * 2 / TEX, v = (by + 0.5) * 2 / TEX; // world units
  const wob = 2.2, mx = cx0 + u + (fbm(u / 9, v / 9, 71) - 0.5) * wob, my = cy0 + v + (fbm(u / 9, v / 9, 72) - 0.5) * wob;
  const land = bil(landF, mx, my);
  const o = (by * BW + bx) * 4;
  let c, k = 0;
  if (land < 0.5) { c = P.mist; k = 9; }
  else {
    const e = bil(demS, mx, my) + (fbm(u / 6, v / 6, 73) - 0.5) * 170, sh = bil(shadeS, mx, my) + (fbm(u / 4, v / 4, 74) - 0.5) * 0.12;
    const sl = bil(slopeS, mx, my), fo = bil(forestF, mx, my) + (fbm(u / 3, v / 3, 75) - 0.5) * 0.25, fi = bil(fieldF, mx, my);
    const band = sh > 0.6 ? 2 : sh > 0.43 ? 1 : 0;
    if (e > 2640 && (band > 0 || e > 2760)) { c = [P.snowSh, P.snow, P.snowLit][band]; k = 5; }
    else if (e > 2330 || (sl > 34 && e > 2000)) { c = [P.rockSh, P.rock, P.rockLit][band]; k = 4; }
    else if (fo > 0.5) { c = [P.forestSh, P.forest, P.forestLit][band]; k = 3; }
    else if (fi > 0.55) {
      c = band === 0 ? P.meadowSh : P.meadow; k = 2;
    }
    else if (e > 1980) { c = [P.alpSh, P.alp, P.alpLit][band]; k = 1; }
    else { c = [sh < 0.3 ? P.meadowDeep : P.meadowSh, P.meadow, P.meadowLit][band]; k = 1; }
    // big soft tonal variation so large meadows are not one flat fill
    const t = fbm(u / 31, v / 31, 76);
    if (k === 1) c = mix(c, t > 0.5 ? [214, 226, 120] : [96, 176, 96], Math.abs(t - 0.5) * 0.5);
  }
  base[o] = c[0]; base[o + 1] = c[1]; base[o + 2] = c[2]; base[o + 3] = 255; klass[by * BW + bx] = k;
}
const cv = createCanvas(W, H), ctx = cv.getContext('2d');
{
  const b = createCanvas(BW, BH); b.getContext('2d').putImageData(new (await import('@napi-rs/canvas')).ImageData(base, BW, BH), 0, 0);
  ctx.imageSmoothingEnabled = true; ctx.drawImage(b, 0, 0, W, H);
}
const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const baseAt = (x, y) => { const o = (clamp(y >> 1, 0, BH - 1) * BW + clamp(x >> 1, 0, BW - 1)) * 4; return [base[o], base[o + 1], base[o + 2]]; };
const klassAt = (x, y) => klass[clamp(y >> 1, 0, BH - 1) * BW + clamp(x >> 1, 0, BW - 1)];

// 2. brush strokes that carry the masses' colours, following the contours
ctx.lineCap = 'round';
function strokes(step, len, wid, alpha, jitter, seed) {
  for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) {
    const px = x + hash2(x, y, seed) * step, py = y + hash2(x, y, seed + 1) * step;
    const k = klassAt(px | 0, py | 0); if (k === 9) continue;
    let c = baseAt(px | 0, py | 0);
    const mx = cx0 + px / TEX, my = cy0 + py / TEX;
    let ang;
    {
      const gx = bil(demL, mx + 1.5, my) - bil(demL, mx - 1.5, my), gy = bil(demL, mx, my + 1.5) - bil(demL, mx, my - 1.5);
      ang = Math.hypot(gx, gy) > 12 ? Math.atan2(gy, gx) + (k === 3 || k === 1 ? Math.PI / 2 : 0) + (hash2(x, y, seed + 2) - 0.5) * 0.7 : -0.45 + (hash2(x, y, seed + 2) - 0.5) * 1.1;
    }
    const j = (hash2(x, y, seed + 3) - 0.5) * jitter ;
    c = j > 0 ? mix(c, [255, 246, 200], j) : mix(c, [40, 70, 120], -j * 0.8);
    const l = len * (0.6 + hash2(x, y, seed + 4) * 0.8) , dx = Math.cos(ang) * l * 0.5, dy = Math.sin(ang) * l * 0.5;
    ctx.strokeStyle = rgb(c, alpha); ctx.lineWidth = wid * (0.7 + hash2(x, y, seed + 5) * 0.6);
    ctx.beginPath(); ctx.moveTo(px - dx, py - dy); ctx.lineTo(px + dx, py + dy); ctx.stroke();
  }
}
strokes(11, 30, 13, 0.9, 0.1, 100);
strokes(6, 15, 6, 0.85, 0.16, 110);

// 2b. the plain's patchwork of strip fields, crisp, at full resolution
{
  const x0 = 0, y0 = 0, fw = W, fh = H, im = ctx.getImageData(x0, y0, fw, fh), d = im.data;
  for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
    const u = (x + 0.5) / TEX, v = (y + 0.5) / TEX;
    const mx0 = cx0 + u, my0 = cy0 + v;
    if (fieldF[idx(mx0 | 0, my0 | 0)] < 0.3) continue;
    const mx = mx0 + (fbm(u / 2.1, v / 2.1, 77) - 0.5) * 0.9, my = my0 + (fbm(u / 2.1, v / 2.1, 78) - 0.5) * 0.9;
    const fi = bil(fieldF, mx, my) + (fbm(u / 5, v / 5, 79) - 0.5) * 0.2, fo = bil(forestF, mx, my);
    if (fi < 0.55 || fo > 0.5 || bil(landF, mx, my) < 0.5) continue;
    const f = fieldAt(mx, my);
    let c = fieldColour(f.id);
    const grain = hash2(x >> 1, y >> 1, 80);
    if (f.edge < 0.3) c = mix(c, P.hedge, 0.8);
    else {
      if (hash2((f.id * 9999) | 0, 3, 81) < 0.5 && ((f.v * 1.9) % 1 + 1) % 1 < 0.34) c = mix(c, [255, 252, 205], 0.2); // mowing stripes
      c = mix(c, grain < 0.5 ? [255, 250, 210] : [70, 130, 90], Math.abs(fbm(f.u * 1.3, f.v * 4.1, 82) - 0.5) * 0.22);
      if (f.edge < 0.6) c = mix(c, [255, 252, 220], 0.12);
    }
    if (bil(shadeS, mx, my) < 0.43) c = mix(c, P.meadowSh, 0.3);
    const o = (y * fw + x) * 4; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2];
  }
  ctx.putImageData(im, x0, y0);
}

// 3. accents
const dab = (x, y, rx, ry, rot, c, a) => { ctx.fillStyle = rgb(c, a); ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); ctx.fill(); };
for (let y = 0; y < H; y += 5) for (let x = 0; x < W; x += 5) {
  const px = x + hash2(x, y, 120) * 5, py = y + hash2(x, y, 121) * 5, k = klassAt(px | 0, py | 0), r = hash2(x, y, 122), r2 = hash2(x, y, 123);
  if (k === 3) { // forest: round crowns, light on the sunny (left/low) side
    if (r < 0.5) dab(px, py, 3 + r2 * 3, 2.4 + r2 * 2.2, 0, r2 < 0.5 ? hex('#4f9a60') : hex('#17483f'), 0.55);
    else if (r < 0.62) dab(px - 1.5, py - 1.5, 2.2, 1.7, 0, hex('#7dbb6a'), 0.5);
  } else if (k === 1) { // meadow: tufts and flowers
    if (r < 0.13) dab(px, py, 3.5 + r2 * 4, 1.3, -0.5 + r2, r2 < 0.5 ? hex('#d8e486') : hex('#4f9f5a'), 0.4);
    else if (r < 0.165) { const fc = [hex('#ffffff'), hex('#fff2a0'), hex('#ffc6d9'), hex('#fff6d8')][(r2 * 4) | 0]; for (let n = 0; n < 4; n++) dab(px + hash2(x + n, y, 124) * 9 - 4, py + hash2(x, y + n, 125) * 7 - 3, 1.05, 1.05, 0, fc, 0.95); }
  } else if (k === 4) { // rock: scree streaks
    if (r < 0.2) dab(px, py, 5 + r2 * 5, 1.4, 1.2 + r2 * 0.6, r2 < 0.5 ? hex('#ffffff') : hex('#7f7ab8'), 0.32);
  } else if (k === 5) { if (r < 0.12) dab(px, py, 6 + r2 * 6, 2, -0.4, hex('#a9bdf0'), 0.35); }
  
}

// 4. water
const TX = (px) => (px - cx0) * TEX, TY = (py) => (py - cy0) * TEX;
function riverStroke(line, mul, add, colour, alpha, dash) {
  ctx.strokeStyle = rgb(colour, alpha); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  if (dash) ctx.setLineDash(dash); else ctx.setLineDash([]);
  for (let k = 0; k < line.length - 1; k += 3) { // short pieces so the width can grow downstream
    const e = Math.min(line.length - 1, k + 3);
    ctx.lineWidth = line[k][2] * TEX * mul + add;
    ctx.beginPath(); ctx.moveTo(TX(line[k][0]), TY(line[k][1]));
    for (let q = k + 1; q <= e; q++) ctx.lineTo(TX(line[q][0]), TY(line[q][1]));
    ctx.stroke();
  }
  ctx.setLineDash([]);
}
for (const line of rivers) riverStroke(line, 1.0, 5.5, hex('#3f8f6a'), 0.5);
for (const line of rivers) riverStroke(line, 1.0, 2.2, hex('#4f9fd8'), 1);
for (const line of rivers) riverStroke(line, 0.62, 0.6, hex('#86cdf3'), 1);
for (const line of rivers) riverStroke(line, 0.12, 0.5, hex('#eefaff'), 0.85, [5, 23]);
// lakes
{
  const lk = createCanvas(W, H), lc = lk.getContext('2d');
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (lake[idx(x, y)]) {
    const X = TX(x + 0.5), Y = TY(y + 0.5);
    lc.fillStyle = '#000'; lc.beginPath(); lc.arc(X, Y, TEX * 0.95, 0, 7); lc.fill();
  }
  ctx.save(); ctx.shadowColor = 'rgba(50,110,110,0.7)'; ctx.shadowBlur = 0;
  // bank
  ctx.globalAlpha = 0.5; ctx.filter = 'none';
  ctx.restore();
  lc.globalCompositeOperation = 'source-in';
  const gr = lc.createLinearGradient(0, 0, W * 0.2, H); gr.addColorStop(0, '#4c9be0'); gr.addColorStop(1, '#58aee6');
  lc.fillStyle = gr; lc.fillRect(0, 0, W, H);
  lc.globalCompositeOperation = 'source-atop';
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (lake[idx(x, y)] && hash2(x, y, 130) < 0.5) {
    lc.strokeStyle = 'rgba(225,245,255,0.75)'; lc.lineWidth = 1.2; lc.beginPath(); const X = TX(x + hash2(x, y, 131)), Y = TY(y + hash2(x, y, 132)); lc.moveTo(X - 4, Y); lc.lineTo(X + 4, Y); lc.stroke();
  }
  ctx.save(); ctx.shadowColor = 'rgba(40,100,105,0.9)'; ctx.shadowBlur = 5; ctx.drawImage(lk, 0, 0); ctx.restore();
}

// 5. trails, faint (the page lays crisp dabs on top when close)
ctx.strokeStyle = 'rgba(255,240,196,0.5)'; ctx.lineWidth = 2.2; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
for (const e of edges) { ctx.beginPath(); e.pts.forEach(([x, y], k) => (k ? ctx.lineTo(TX(x), TY(y)) : ctx.moveTo(TX(x), TY(y)))); ctx.stroke(); }

// 6. village ground + contact shadows of every standing thing (light comes from the west-south-west)
for (const p of places) {
  const X = TX(p.px), Y = TY(p.py), r = p.h * 0.5 * TEX;
  const g = ctx.createRadialGradient(X, Y, r * 0.2, X, Y, r * 1.25); g.addColorStop(0, 'rgba(246,230,184,0.95)'); g.addColorStop(0.7, 'rgba(242,226,176,0.6)'); g.addColorStop(1, 'rgba(240,222,170,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(X, Y, r * 1.3, r * 0.9, 0, 0, 7); ctx.fill();
}
ctx.globalCompositeOperation = 'multiply';
const shadow = (X, Y, rx, ry, a) => {
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, `rgba(84,96,170,${a})`); g.addColorStop(0.6, `rgba(84,96,170,${a * 0.7})`); g.addColorStop(1, 'rgba(84,96,170,0)');
  ctx.save(); ctx.translate(X, Y); ctx.rotate(-0.25); ctx.scale(rx, ry); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 1, 0, 7); ctx.fill(); ctx.restore();
};
const KN = KINDS;
for (const [px, py, kind, h] of things) {
  const n = KN[kind], X = TX(px), Y = TY(py), s = h * TEX;
  if (n.startsWith('mist')) continue;
  if (/^m\d/.test(n)) shadow(X + s * 0.2, Y - s * 0.03, s * 0.5, s * 0.17, 0.34);
  else if (n.startsWith('hill')) shadow(X + s * 0.2, Y - s * 0.03, s * 0.6, s * 0.2, 0.3);
  else if (n.startsWith('fir') || n.startsWith('poplar')) shadow(X + s * 0.16, Y - s * 0.03, s * 0.3, s * 0.13, 0.5);
  else if (n.startsWith('leaf') || n === 'bush') shadow(X + s * 0.2, Y - s * 0.03, s * 0.42, s * 0.17, 0.5);
  else if (/^(hamlet|village|town|puig|chapel)/.test(n)) shadow(X + s * 0.25, Y - s * 0.04, s * 0.8, s * 0.24, 0.3);
  else shadow(X + s * 0.2, Y - s * 0.02, s * 0.6, s * 0.2, 0.45);
}
ctx.globalCompositeOperation = 'source-over';
console.timeEnd('paint');

console.time('write');
const img = ctx.getImageData(0, 0, W, H);
await sharp(Buffer.from(img.data.buffer), { raw: { width: W, height: H, channels: 4 } }).removeAlpha().webp({ quality: 78, effort: 5, smartSubsample: true }).toFile(path.join(OUT, 'ground.webp'));
if (DEBUG) await sharp(Buffer.from(img.data.buffer), { raw: { width: W, height: H, channels: 4 } }).removeAlpha().resize(1840).png().toFile(path.join(DEBUG, 'ground.png'));
if (DEBUG) await sharp(Buffer.from(img.data.buffer), { raw: { width: W, height: H, channels: 4 } }).removeAlpha().extract({ left: Math.round(TX(puig.px) - 700), top: Math.round(TY(puig.py) - 500), width: 1400, height: 1000 }).png().toFile(path.join(DEBUG, 'ground-crop.png'));

// info.png (half resolution: a smooth mask and gentle elevations need no more)
{
  const iw = Math.ceil(cw / 2), ih = Math.ceil(ch / 2), buf = Buffer.alloc(iw * ih * 3);
  for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) {
    const mx = cx0 + x * 2 + 1, my = cy0 + y * 2 + 1, o = (y * iw + x) * 3;
    buf[o] = Math.round(bil(landF, mx, my) * 255); buf[o + 1] = bil(landF, mx, my) > 0.02 ? Math.round(clamp(bil(demS, mx, my) / 12, 0, 255)) : 0; buf[o + 2] = 0;
  }
  await sharp(buf, { raw: { width: iw, height: ih, channels: 3 } }).png({ compressionLevel: 9 }).toFile(path.join(OUT, 'info.png'));
}
// things.bin: x*64 (u16), z*64 (u16), kind (u8), height*4 (u8), lod (u8), flags (u8)
{
  const buf = Buffer.alloc(things.length * 8);
  things.forEach(([px, py, kind, h, lod, flags], n) => {
    buf.writeUInt16LE(Math.round(clamp(px - cx0, 0, 1023) * 64), n * 8); buf.writeUInt16LE(Math.round(clamp(py - cy0, 0, 1023) * 64), n * 8 + 2);
    buf[n * 8 + 4] = kind; buf[n * 8 + 5] = Math.round(clamp(h * 4, 1, 255)); buf[n * 8 + 6] = lod; buf[n * 8 + 7] = flags;
  });
  writeFileSync(path.join(OUT, 'things.bin'), buf);
}
const r1 = (v) => Math.round(v * 10) / 10;
writeFileSync(path.join(OUT, 'world.json'), JSON.stringify({
  w: cw, h: ch, tex: TEX, km: KM, kinds: KINDS, count: things.length,
  places: places.map((p) => ({ name: p.name, x: r1(p.x), z: r1(p.z), alt: p.altitude ?? p.elev, pr: p.priority, kind: p.kind, mun: p.municipality, sector: p.sector, h: r1(p.h), desc: p.description })),
  trails: edges.map((e) => ({ a: e.a, b: e.b, pts: e.pts.flatMap(([x, y]) => [r1(x - cx0), r1(y - cy0)]) })),
}));
console.timeEnd('write');
