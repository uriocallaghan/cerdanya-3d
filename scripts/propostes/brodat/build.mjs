// Designs the sampler: every cross-stitch cell and every free stitch of the
// embroidered map, written to public/propostes/brodat/sampler.bin.
//   node scripts/propostes/brodat/build.mjs [previewDir]
import { loadGround, MW, MH, lngToPx, latToPy, ROOT } from './load.mjs';
import { prepare, project, rivers, hash, vnoise, FIELD, MEADOW, FOREST, ROCK, SNOW, WATER } from './terrain.mjs';
import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
import { stitchText, textWidth, textPolys, PIX } from '../../../public/propostes/brodat/font.js';

const PREVIEW = process.argv[2];

// ---------------------------------------------------------------- threads
const PAL = [
  ['none', '#000000'],
  // sunny greens
  ['lime', '#d2e283'], ['sun', '#b8d66a'], ['leaf', '#a3cf62'], ['fresh', '#8fc65a'], ['grass', '#74b858'], ['mid', '#5fae5a'], ['cool', '#4a9a55'],
  // firs
  ['firLight', '#3f8160'], ['fir', '#2f6b4f'], ['firDark', '#1f5546'], ['firDeep', '#17443a'],
  // golds
  ['straw', '#f7e7a6'], ['wheat', '#f2d675'], ['gold', '#e6bd4f'], ['ochre', '#d69e3a'],
  // rock, shade
  ['rockLight', '#f1ebe0'], ['rock', '#dcd6e0'], ['lilacPale', '#c9c3dc'], ['lilac', '#a9a3c8'], ['lilacDeep', '#8a86b4'], ['violet', '#6e6c9c'],
  // whites
  ['white', '#ffffff'], ['cream', '#fff5d6'], ['snowShade', '#e1e8f6'],
  // blues
  ['azure', '#3f8fe0'], ['sky', '#6fb1ea'], ['skyPale', '#a9d0f0'], ['gentian', '#2f66b0'], ['navy', '#1f4a86'],
  // reds
  ['roof', '#c8452f'], ['roofDark', '#a5341f'], ['terracotta', '#e2725b'], ['pink', '#ee9fb0'],
  // browns
  ['tan', '#b98a5a'], ['brown', '#7a4a2c'], ['ink', '#3b2a20'],
  // extras
  ['orange', '#f0a23c'], ['purple', '#8a62b0'],
];
const C = {}; PAL.forEach(([n], i) => (C[n] = i));

// ---------------------------------------------------------------- layout
const W = 270, BORDER = 13, LX = 19, LW = W - 2 * LX;
const F = 0.88, EX = 2.3, E0 = 920;
const t = prepare(await loadGround());
const P = project(t, LW, F, EX, E0);
const { LH } = P;
const LY = 82; // cloth row of the highest peak
const BOTTOM = 104;
const H = LY + LH + BOTTOM;
console.log('land', LW, LH, 'cloth', W, H, 'cell', (P.s * 56.4).toFixed(0), 'm');

const grid = new Uint8Array(W * H); // cross-stitch colour per cell
const mdir = new Uint8Array(W * H), mcol = new Uint8Array(W * H); // long-stitch cells: 1 "/", 2 "\"
const free = []; // x0,y0,x1,y1,width,colour,kind,layer
const UNDER = 0, OVER = 2, NAMES = 3, SMALL = 4;
const st = (x0, y0, x1, y1, w, c, layer = OVER, kind = 0) => { free.push(x0, y0, x1, y1, w, c, kind, layer); };
const knot = (x, y, w, c, layer = OVER) => { free.push(x, y, x, y, w, c, 2, layer); };
const occ = new Uint8Array(W * H); // cells taken by houses, names, rivers… (bit flags)
const wall = new Uint8Array(W * H); // cells under a building: the river must not be stitched across them
let riverFrom = 0, riverTo = 0;

// ---------------------------------------------------------------- the land
const cls = new Uint8Array(LW * LH), tone = new Uint8Array(LW * LH), face = new Uint8Array(LW * LH), elev = new Float32Array(LW * LH);
{
  const top = new Int16Array(LW).fill(-1);
  for (let c = 0; c < LW; c++) for (let r = 0; r < LH; r++) if (P.cK[r * LW + c]) { top[c] = r; break; }
  for (let r = 0; r < LH; r++) for (let c = 0; c < LW; c++) {
    const i = r * LW + c, kind = P.cK[i];
    if (!kind) continue;
    const e = P.cE[i], pi = Math.floor(P.cY[i]) * MW + Math.floor(P.cX[i]);
    elev[i] = e;
    const nz = vnoise(c * 0.11, r * 0.11, 7) - 0.5;
    if (kind === 1) {
      const sh = t.shade[pi];
      cls[i] = t.lake[pi] ? WATER
        : e > 2500 + 110 * nz ? SNOW
        : e > 2270 + 140 * nz || (t.slope[pi] > 0.9 && e > 1900) ? ROCK
        : t.forest[pi] > 0.6 && e < 2330 && e > 1080 ? FOREST
        : e < 1400 && t.slope[pi] < 0.16 ? FIELD : MEADOW;
      tone[i] = sh > 0.8 ? 0 : sh > 0.62 ? 1 : sh > 0.4 ? 2 : 3;
      if (t.rise[pi] > 0) tone[i] |= 4; // rises to the right: stitch "/"
    } else {
      // the cut edge of the territory, dressed as a mountain front
      face[i] = 1;
      const spur = vnoise(c * 0.16, r * 0.07, 5), band = vnoise(c * 0.08, 2.5, 11);
      cls[i] = e > 2500 + 110 * nz ? SNOW : e > 2250 + 140 * nz ? ROCK : e > 1380 + 260 * band && e < 2120 && vnoise(c * 0.2, r * 0.2, 3) > 0.3 ? FOREST : MEADOW;
      const l = Math.max(0, c - 3), rr = Math.min(LW - 1, c + 3);
      const rising = top[rr] >= 0 && top[l] >= 0 ? top[rr] < top[l] : spur > 0.5;
      tone[i] = (rising ? 3 : 2) | (rising ? 4 : 0);
    }
  }
  // tidy: single stray cells take the class of their surroundings
  for (let pass = 0; pass < 2; pass++) {
    const src = cls.slice();
    for (let r = 1; r < LH - 1; r++) for (let c = 1; c < LW - 1; c++) {
      const i = r * LW + c;
      if (!src[i] || src[i] === WATER) continue;
      const n = new Uint8Array(8);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) n[src[i + dy * LW + dx]]++;
      if (n[src[i]] <= 3) { let b = src[i]; for (let k = 1; k < 6; k++) if (n[k] > n[b]) b = k; if (n[b] >= 5) cls[i] = b; }
    }
  }
}
const at = (c, r) => (c < 0 || r < 0 || c >= LW || r >= LH ? 0 : cls[r * LW + c]);

// patchwork fields: blocky cells around jittered seeds
const fieldColour = (() => {
  const GX = 7, GY = 5, cache = new Map();
  const greens = [C.lime, C.sun, C.leaf, C.fresh, C.grass, C.sun, C.leaf], golds = [C.straw, C.wheat, C.gold, C.ochre, C.wheat];
  return (c, r) => {
    const gi = Math.floor(c / GX), gj = Math.floor(r / GY);
    let best = 1e9, bi = 0, bj = 0, bx = 0, by = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const sx = (gi + di + 0.15 + 0.7 * hash(gi + di, gj + dj, 21)) * GX, sy = (gj + dj + 0.15 + 0.7 * hash(gi + di, gj + dj, 22)) * GY;
      const d = Math.max(Math.abs(c + 0.5 - sx) / 1.5, Math.abs(r + 0.5 - sy)) + 0.1 * Math.min(Math.abs(c + 0.5 - sx), Math.abs(r + 0.5 - sy));
      if (d < best) { best = d; bi = gi + di; bj = gj + dj; bx = sx; by = sy; }
    }
    const key = bi * 4096 + bj;
    let col = cache.get(key);
    if (col === undefined) {
      const sc = Math.max(0, Math.min(LW - 1, Math.floor(bx))), sr = Math.max(0, Math.min(LH - 1, Math.floor(by))), j = sr * LW + sc;
      const warm = P.cK[j] === 1 ? t.warm[Math.floor(P.cY[j]) * MW + Math.floor(P.cX[j])] : 0;
      const pGold = Math.max(0.2, Math.min(0.8, 0.42 + 0.45 * warm));
      col = hash(bi, bj, 31) < pGold ? golds[Math.floor(hash(bi, bj, 32) * golds.length)] : greens[Math.floor(hash(bi, bj, 33) * greens.length)];
      cache.set(key, col);
    }
    return col;
  };
})();

for (let r = 0; r < LH; r++) for (let c = 0; c < LW; c++) {
  const i = r * LW + c, k = cls[i];
  if (!k) continue;
  const g = (LY + r) * W + LX + c, tn = tone[i] & 3, dir = tone[i] & 4 ? 1 : 2, e = elev[i];
  if (k === FIELD) grid[g] = fieldColour(c, r);
  else if (k === MEADOW) grid[g] = e > 1900 + 150 * (vnoise(c * 0.1, r * 0.1, 9) - 0.5) ? [C.lime, C.sun, C.fresh, C.grass][tn] : [C.sun, C.leaf, C.grass, C.cool][tn];
  else if (k === FOREST) grid[g] = tn <= 1 ? C.fir : C.firDark;
  else if (k === WATER) grid[g] = C.azure;
  else if (k === ROCK) { mdir[g] = dir; mcol[g] = [C.rockLight, C.rock, C.lilac, C.lilacDeep][tn]; }
  else if (k === SNOW) { mdir[g] = dir; mcol[g] = [C.white, C.white, C.snowShade, C.lilacPale][tn]; }
}

// fir trees: the classic sampler motif, in staggered rows, nearer ones over farther ones
const FIR_S = ['..#..', '.###.', '.###.', '#####', '..T..'];
const FIR_M = ['...#...', '..###..', '.#####.', '..###..', '.#####.', '#######', '...T...'];
function stampFir(bx, by, shape, lit) {
  const hgt = shape.length, wid = shape[0].length, half = (wid - 1) / 2;
  for (let j = 0; j < hgt; j++) {
    const row = shape[j], y = by - (hgt - 1 - j);
    const first = row.indexOf('#'), last = row.lastIndexOf('#');
    for (let q = 0; q < wid; q++) {
      const ch = row[q], x = bx - half + q;
      if (ch === '.' || x < 0 || y < 0 || x >= W || y >= H) continue;
      const g = y * W + x;
      mdir[g] = 0;
      if (ch === 'T') { if (!grid[g] && !mdir[g]) grid[g] = C.brown; continue; }
      const sunny = q > half + 0.2 || (q === last && last > first);
      grid[g] = lit ? (sunny ? C.mid : q === first && last - first >= 4 ? C.fir : C.firLight) : sunny ? C.firLight : q === first && last - first >= 4 ? C.firDeep : C.firDark;
    }
  }
}
for (let r = 0; r < LH; r++) {
  if (r % 3 !== 1) continue;
  const j = (r - 1) / 3;
  for (let c = 1 + (j % 2) * 2; c < LW - 1; c += 4) {
    const cc = c + (hash(c, r, 41) < 0.25 ? 1 : 0);
    if (at(cc, r) !== FOREST) continue;
    const big = hash(c, r, 42) < 0.14;
    stampFir(LX + cc, LY + r, big ? FIR_M : FIR_S, (tone[r * LW + cc] & 3) <= 1);
  }
}

// long stitches down the mountain sides: two threads to a cell, laid in bricks
function longStitches() {
  for (const dir of [1, 2]) {
    for (let m = dir === 1 ? 0 : -2 * H; m <= (dir === 1 ? 2 * (W + H) : 2 * W); m++) {
      let run = 0, start = 0, col = 0, want = 3 + Math.floor(hash(m, dir, 51) * 4);
      const flush = (tEnd) => {
        if (run > 0) {
          const y = (tt) => (dir === 1 ? m / 2 - tt : tt - m / 2);
          const a = start - 0.06, b = tEnd + 0.06, jt = (hash(m, start * 2, 52) - 0.5) * 0.08;
          st(a, y(a) + jt, b, y(b) + jt, 0.43, col, UNDER);
        }
        run = 0;
      };
      for (let tt = 0; tt < W; tt += 0.5) {
        const xm = tt + 0.25, ym = dir === 1 ? m / 2 - tt - 0.25 : tt - m / 2 + 0.25;
        const cx = Math.floor(xm), cy = Math.floor(ym);
        const on = cy >= 0 && cy < H && mdir[cy * W + cx] === dir;
        const c2 = on ? mcol[cy * W + cx] : 0;
        if (!on || (run > 0 && (c2 !== col && run >= 2)) || run >= want) { flush(tt); want = 3 + Math.floor(hash(m, tt * 2, 53) * 4); }
        if (on) { if (run === 0) { start = tt; col = c2; } run++; }
      }
      flush(W);
    }
  }
}
longStitches();

// ridge lines in backstitch where a nearer slope hides a farther one, and along the skyline
{
  const marks = Array.from({ length: LW }, () => []);
  for (let c = 0; c < LW; c++) {
    let seenTop = false;
    for (let r = 0; r < LH; r++) {
      const i = r * LW + c;
      if (!P.cK[i]) { seenTop = false; continue; }
      if (!seenTop) { marks[c].push([r, cls[i], 1]); seenTop = true; continue; }
      const j = i - LW;
      if (P.cK[i] === 1 && P.cK[j] === 1) {
        const d = Math.hypot(P.cX[i] - P.cX[j], P.cY[i] - P.cY[j]);
        if (d > 3.4 * P.s) marks[c].push([r, cls[i], 0]);
      }
    }
  }
  for (let c = 0; c + 1 < LW; c++) for (const [r, k, sky] of marks[c]) {
    let best = null;
    for (const [r2] of marks[c + 1]) if (Math.abs(r2 - r) <= 2 && (best === null || Math.abs(r2 - r) < Math.abs(best - r))) best = r2;
    const col = k === ROCK || k === SNOW ? C.violet : k === FOREST ? C.firDeep : C.fir;
    if (best === null) { // the skyline steps: follow it down (or up) the step
      if (!sky) continue;
      const nxt = marks[c + 1].filter((m) => m[2] === 1).sort((a, b) => Math.abs(a[0] - r) - Math.abs(b[0] - r))[0];
      if (nxt && Math.abs(nxt[0] - r) <= 16) backstitch([[LX + c + 0.5, LY + r + 0.05], [LX + c + 1, LY + r + 0.05], [LX + c + 1, LY + nxt[0] + 0.05], [LX + c + 1.5, LY + nxt[0] + 0.05]], 0.3, col, OVER, 1.3);
      continue;
    }
    st(LX + c + 0.5, LY + r + 0.05, LX + c + 1.5, LY + best + 0.05, 0.3, col, OVER);
  }
}

// ---------------------------------------------------------------- stitch helpers
const rnd = (() => { let s = 20261112; return () => { s = (s + 0x6d2b79f5) | 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; })();
const isLand = (x, y) => { const c = Math.floor(x), r = Math.floor(y); return c >= 0 && r >= 0 && c < W && r < H && (grid[r * W + c] || mdir[r * W + c]); };
function backstitch(pts, w, col, layer = OVER, maxLen = 1.1) {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1], n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / maxLen));
    for (let k = 0; k < n; k++) st(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n, ax + ((bx - ax) * (k + 1)) / n, ay + ((by - ay) * (k + 1)) / n, w, col, layer);
  }
}
function resample(pts, step) {
  const out = [pts[0].slice()];
  let need = step;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let pos = 0;
    while (l - pos >= need) { pos += need; const f = pos / l; out.push(a.map((v, k) => v + (b[k] - v) * f)); need = step; }
    need -= l - pos;
  }
  return out;
}
// stem stitch: every stitch starts half-way back along the one before, slightly aslant, like a rope
function stem(pts, w, col, layer = OVER) {
  for (let i = 0; i + 2 < pts.length; i++) {
    const a = pts[i], b = pts[i + 2], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = (-dy / l) * w * 0.3, ny = (dx / l) * w * 0.3;
    st(a[0] + nx, a[1] + ny, b[0] - nx, b[1] - ny, w, col, layer);
  }
}
// satin stitch: parallel threads across a polygon
function satin(poly, angDeg, spacing, w, col, layer = OVER, kind = 0) {
  const a = (angDeg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  // rotate so stitches run along +y'
  const rot = poly.map(([x, y]) => [x * sa - y * ca, x * ca + y * sa]);
  let x0 = 1e9, x1 = -1e9;
  for (const [x] of rot) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  const n = Math.max(1, Math.round((x1 - x0) / spacing));
  for (let k = 0; k < n; k++) {
    const x = x0 + ((k + 0.5) * (x1 - x0)) / n, ys = [];
    for (let i = 0; i < rot.length; i++) {
      const p = rot[i], q = rot[(i + 1) % rot.length];
      if ((p[0] <= x && q[0] > x) || (q[0] <= x && p[0] > x)) ys.push(p[1] + ((x - p[0]) / (q[0] - p[0])) * (q[1] - p[1]));
    }
    ys.sort((m, o) => m - o);
    for (let i = 0; i + 1 < ys.length; i += 2) {
      if (ys[i + 1] - ys[i] < 0.12) continue;
      const jx = (rnd() - 0.5) * 0.05, ya = ys[i] + (rnd() - 0.5) * 0.06, yb = ys[i + 1] + (rnd() - 0.5) * 0.06;
      st((x + jx) * sa + ya * ca, -(x + jx) * ca + ya * sa, (x + jx) * sa + yb * ca, -(x + jx) * ca + yb * sa, w, col, layer, kind);
    }
  }
}
const circle = (cx, cy, r, n = 28, a0 = 0, a1 = Math.PI * 2) => Array.from({ length: n + 1 }, (_, i) => [cx + r * Math.cos(a0 + ((a1 - a0) * i) / n), cy + r * Math.sin(a0 + ((a1 - a0) * i) / n)]);
function stamp(rows, x, y, map) {
  rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== '.' && map[ch] !== undefined) { const g = (y + j) * W + x + i; grid[g] = map[ch]; mdir[g] = 0; } }));
}

// ---------------------------------------------------------------- water
{
  riverFrom = free.length;
  const lines = rivers(t, 2600);
  const draw = (run) => {
    const pts = resample(run, 0.55);
    if (pts.length < 4) return;
    for (const p of pts) { const c = Math.floor(p[0]), r = Math.floor(p[1]); if (c >= 0 && r >= 0 && c < W && r < H) occ[r * W + c] |= 8; }
    const big = pts[Math.floor(pts.length / 2)][2] > 45000;
    const wOf = (a) => 0.34 + 0.3 * Math.max(0, Math.min(1, Math.log10(a / 2600) / 1.6));
    if (!big) { stem(pts, wOf(pts[Math.floor(pts.length / 2)][2]), C.azure); return; }
    const off = (d) => pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [p[0] - (dy / l) * d, p[1] + (dx / l) * d]; });
    stem(off(-0.27), 0.52, C.azure); stem(off(0.27), 0.52, C.sky);
  };
  for (const line of lines) {
    const sm = line.map((p, i) => { let x = 0, y = 0, n = 0; for (let d = -3; d <= 3; d++) { const q = line[i + d]; if (q) { x += q.x; y += q.y; n++; } } return { x: x / n, y: y / n, acc: p.acc }; });
    let run = [];
    for (const p of sm) {
      const e = P.bil(t.hs, p.x, p.y), [cx, cy] = P.toCell(p.x, p.y, e), c = Math.floor(cx), r = Math.floor(cy), i = r * LW + c;
      const vis = c >= 0 && c < LW && r >= 0 && r < LH && P.cK[i] === 1 && Math.hypot(P.cX[i] - p.x, P.cY[i] - p.y) < 3.2 * P.s;
      if (vis) run.push([LX + cx, LY + cy, p.acc]); else { if (run.length > 3) draw(run); run = []; }
    }
    if (run.length > 3) draw(run);
  }
  riverTo = free.length;
  // lakes: a few light ripples over the blue crosses
  for (let r = 0; r < LH; r++) for (let c = 0; c < LW; c++) if (cls[r * LW + c] === WATER) {
    occ[(LY + r) * W + LX + c] |= 8;
    if ((c + r) % 2 === 0) st(LX + c + 0.1, LY + r + 0.5, LX + c + 0.9, LY + r + 0.5, 0.26, C.skyPale);
  }
}

// ---------------------------------------------------------------- villages
function house(x, yb, w, h, roofCol = C.roof) {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const g = (yb - j) * W + x + i; grid[g] = C.cream; mdir[g] = 0; wall[g] = 1; }
  for (let j = h; j < h + 2; j++) for (let i = 0; i < w; i++) wall[(yb - j) * W + x + i] = 1;
  grid[yb * W + x + (w > 2 ? 1 : 0)] = C.brown;
  if (w >= 3) grid[(yb - h + 1) * W + x + w - 1] = C.navy;
  const top = yb - h + 1, rh = w >= 3 ? 1.9 : 1.6, sl = Math.min(0.95, w * 0.3);
  satin([[x - 0.5, top + 0.12], [x + w + 0.5, top + 0.12], [x + w + 0.5 - sl, top - rh], [x - 0.5 + sl, top - rh]], 84, 0.3, 0.36, roofCol);
  backstitch([[x - 0.55, top + 0.15], [x + w + 0.55, top + 0.15]], 0.24, C.roofDark);
  backstitch([[x, top + 0.2], [x, yb + 1], [x + w, yb + 1], [x + w, top + 0.2]], 0.2, C.brown);
}
function church(x, yb, th) {
  house(x + 2, yb, 3, 2);
  for (let j = 0; j < th + 2; j++) for (let i = 0; i < 2; i++) { const g = (yb - j) * W + x + i; if (j < th) { grid[g] = C.cream; mdir[g] = 0; } wall[g] = 1; }
  grid[(yb - th + 2) * W + x] = C.navy; grid[yb * W + x + 1] = C.brown;
  const top = yb - th + 1;
  satin([[x - 0.45, top + 0.12], [x + 2.45, top + 0.12], [x + 1, top - 2.7]], 88, 0.28, 0.34, C.roofDark);
  backstitch([[x, top + 0.2], [x, yb + 1], [x + 2, yb + 1], [x + 2, top + 0.2]], 0.2, C.brown);
  st(x + 1, top - 2.5, x + 1, top - 4.3, 0.3, C.ink); st(x + 0.35, top - 3.6, x + 1.65, top - 3.6, 0.3, C.ink);
}
const TEMPLATES = {
  1: { parts: [['h', -1, 0, 2, 2]], x0: -1, x1: 1, top: 4 },
  2: { parts: [['h', -3, 0, 3, 2], ['h', 1, 0, 2, 2]], x0: -3, x1: 3, top: 4.2 },
  3: { parts: [['h', -6, 0, 3, 2], ['c', -2, 0, 5], ['h', 4, 0, 2, 2]], x0: -6, x1: 6, top: 9.5 },
  4: { parts: [['h', -6, -3, 3, 2], ['h', 3, -3, 3, 2], ['h', -9, 0, 3, 2], ['h', -5, 0, 2, 2], ['c', -2, 0, 6], ['h', 4, 0, 3, 2], ['h', 8, 0, 2, 2]], x0: -9, x1: 10, top: 10.5 },
};
const places = [];
for (const f of JSON.parse(fs.readFileSync(ROOT + 'public/data/places.geojson')).features) {
  const [lng, lat] = f.geometry.coordinates, x = lngToPx(lng), y = latToPy(lat), pr = f.properties;
  if (!t.inside[Math.floor(y) * MW + Math.floor(x)]) { console.log('outside the cloth:', pr.name); continue; }
  const e = P.bil(t.hs, x, y), [cx, cy] = P.toCell(x, y, e);
  places.push({ name: pr.name, p: pr.priority, alt: Math.round(pr.altitude ?? e), X: LX + cx, Y: LY + cy });
}
places.sort((a, b) => b.p - a.p || a.Y - b.Y);
const rectFree = (x0, y0, x1, y1, bits) => {
  for (let r = Math.floor(y0); r <= Math.ceil(y1) - 1; r++) for (let c = Math.floor(x0); c <= Math.ceil(x1) - 1; c++) {
    if (c < BORDER + 2 || r < BORDER + 2 || c >= W - BORDER - 2 || r >= H - BORDER - 2) return false;
    if (occ[r * W + c] & bits) return false;
  }
  return true;
};
const rectMark = (x0, y0, x1, y1, bit) => { for (let r = Math.floor(y0); r <= Math.ceil(y1) - 1; r++) for (let c = Math.floor(x0); c <= Math.ceil(x1) - 1; c++) if (c >= 0 && r >= 0 && c < W && r < H) occ[r * W + c] |= bit; };
const spiral = [];
for (let d = -4; d <= 4; d++) for (let e2 = -4; e2 <= 4; e2++) spiral.push([d, e2]);
spiral.sort((a, b) => Math.hypot(a[0], a[1] * 1.3) - Math.hypot(b[0], b[1] * 1.3));
const buildJobs = [];
function settle(pl) {
  const T = TEMPLATES[pl.p], ax0 = Math.round(pl.X), ay0 = Math.round(pl.Y);
  pl.house = null;
  for (const [dx, dy] of spiral) {
    if (pl.p === 1 && Math.hypot(dx, dy) > 2.9) break;
    const ax = ax0 + dx, ay = ay0 + dy;
    if (!isLand(ax, ay) || !isLand(ax + T.x0, ay) || !isLand(ax + T.x1, ay)) continue;
    if (!rectFree(ax + T.x0 - 1, ay - T.top, ax + T.x1 + 2, ay + 1, 1 | 2 | 4)) continue;
    rectMark(ax + T.x0 - 1, ay - T.top, ax + T.x1 + 2, ay + 1, 1);
    pl.house = [ax + T.x0 - 0.6, ay - T.top + 0.6, ax + T.x1 + 1.6, ay + 1];
    pl.hx = ax + 0.5; pl.hy = ay - 0.5;
    buildJobs.push([ay, () => { for (const [k, dx2, dy2, w, h] of T.parts) k === 'h' ? house(ax + dx2, ay + dy2, w, h) : church(ax + dx2, ay + dy2, w); }]);
    return;
  }
  // no room: a single red knot marks the spot
  pl.hx = pl.X; pl.hy = pl.Y; pl.house = [pl.X - 0.7, pl.Y - 0.7, pl.X + 0.7, pl.Y + 0.7]; pl.dot = true;
  rectMark(pl.X - 0.5, pl.Y - 0.5, pl.X + 0.5, pl.Y + 0.5, 1);
}
// ---------------------------------------------------------------- names
const DARK = new Set([C.firLight, C.fir, C.firDark, C.firDeep, C.lilacDeep, C.violet, C.cool, C.gentian, C.azure]);
function splitName(name) {
  if (name.length <= 11 || !name.includes(' ')) return [name];
  let best = -1;
  for (let i = 0; i < name.length; i++) if (name[i] === ' ' && (best < 0 || Math.abs(i - name.length / 2) < Math.abs(best - name.length / 2))) best = i;
  return [name.slice(0, best), name.slice(best + 1)];
}
function placeName(pl, unit, width, layer, bit, avoid) {
  const lines = splitName(pl.name), ws = lines.map((l) => textWidth(l) * unit), w = Math.max(...ws);
  const asc = 5.9 * unit, desc = 2.1 * unit, lh = 7.6 * unit, h = asc + desc + (lines.length - 1) * lh;
  const [hx0, hy0, hx1, hy1] = pl.house, cx = (hx0 + hx1) / 2, cy = (hy0 + hy1) / 2;
  const cands = [];
  for (const k of [0, 1, 2, 3, 4, 5]) {
    const g = 1.4 + k * 2.4, pen = k * 2.5;
    cands.push([hx1 + g, cy - h / 2 + 0.5, 0 + pen], [hx0 - g - w, cy - h / 2 + 0.5, 0.6 + pen], [cx - w / 2, hy1 + g, 0.3 + pen], [cx - w / 2, hy0 - g - h, 1.2 + pen],
      [hx1 + g, hy1 - h * 0.25, 1.4 + pen], [hx1 + g, hy0 - h * 0.75, 1.6 + pen], [hx0 - g - w, hy1 - h * 0.25, 1.8 + pen], [hx0 - g - w, hy0 - h * 0.75, 2 + pen],
      [hx0, hy1 + g, 1 + pen], [hx1 - w, hy1 + g, 1.1 + pen], [hx0, hy0 - g - h, 1.9 + pen], [hx1 - w, hy0 - g - h, 2 + pen]);
  }
  let best = null;
  for (const [x, y, base] of cands) {
    if (!rectFree(x - 0.4, y - 0.2, x + w + 0.4, y + h + 0.2, avoid)) continue;
    let dark = 0, water = 0, n = 0, off = 0;
    for (let r = Math.floor(y); r < y + h; r++) for (let c = Math.floor(x); c < x + w; c++) { n++; const g = r * W + c; if (DARK.has(grid[g]) || DARK.has(mcol[g] * (mdir[g] ? 1 : 0))) dark++; if (occ[g] & 8) water++; if (!grid[g] && !mdir[g]) off++; }
    const d = dark / n, cost = base + 7 * Math.min(d, 1 - d) + (d > 0.5 ? 2 : 0) + 5 * (water / n) + 1.5 * (off / n);
    if (!best || cost < best.cost) best = { x, y, cost, d };
  }
  if (!best) return false;
  rectMark(best.x - 0.5, best.y, best.x + w + 0.5, best.y + h, bit);
  const col = best.d > 0.5 ? C.cream : C.ink;
  lines.forEach((line, i) => stitchText(line, best.x + (w - ws[i]) / 2, best.y + asc + i * lh, unit, Math.max(0.8, unit * 1.05), (a, b, c, d) => st(a, b, c, d, width, col, layer)));
  pl.label = [best.x, best.y, best.x + w, best.y + h];
  pl.layer = layer;
  return true;
}
for (const pl of places) if (pl.p > 1) settle(pl);
for (const pl of places) {
  if (pl.p === 1) continue;
  const sizes = pl.p === 4 ? [[2.0, 0.62], [1.7, 0.56]] : pl.p === 3 ? [[1.55, 0.56], [1.35, 0.5]] : [[1.2, 0.5], [1.05, 0.45], [0.92, 0.4]];
  let ok = false;
  for (const [u, wd] of sizes) if ((ok = placeName(pl, u, wd, NAMES, 2, 1 | 2))) break;
  if (!ok) console.log('no room for the name of', pl.name);
}
let dots = 0;
for (const pl of places) if (pl.p === 1) { settle(pl); if (pl.dot) dots++; }
buildJobs.sort((a, b) => a[0] - b[0]).forEach(([, job]) => job());
for (const pl of places) if (pl.dot) knot(pl.hx, pl.hy, 0.75, C.roof);
console.log('hamlets marked with a knot only:', dots);
for (const pl of places) {
  if (pl.label) continue;
  if (!placeName(pl, 0.8, 0.34, SMALL, 4, 1 | 2 | 4) && !placeName(pl, 0.66, 0.3, SMALL, 4, 1 | 2 | 4) && !placeName(pl, 0.54, 0.26, SMALL, 4, 1 | 2 | 4)) console.log('no room for the small name of', pl.name);
}

// ---------------------------------------------------------------- flocks, hay, flowers
const landCls = (x, y) => at(Math.floor(x) - LX, Math.floor(y) - LY);
const clear = (x, y, rad) => rectFree(x - rad, y - rad, x + rad, y + rad, 1 | 2 | 4 | 8 | 16);
function sheep(x, y, flip, z = 1) {
  const f = (flip ? -1 : 1) * z;
  if (z > 1.3) for (const [dx, dy] of [[-0.55, -0.25], [0.0, -0.4], [0.5, -0.3], [-0.2, 0.15], [0.3, 0.2]]) knot(x + dx * f, y + dy * z, 0.56 * z, C.white);
  knot(x - 0.42 * f, y, 0.66 * z, C.white); knot(x + 0.12 * f, y - 0.1 * z, 0.7 * z, C.white); knot(x + 0.5 * f, y + 0.02 * z, 0.62 * z, C.cream);
  knot(x + 0.98 * f, y - 0.28 * z, 0.42 * z, C.ink);
  st(x - 0.4 * f, y + 0.3 * z, x - 0.42 * f, y + 0.78 * z, 0.17 * Math.sqrt(z) * 1.2, C.ink); st(x + 0.45 * f, y + 0.3 * z, x + 0.47 * f, y + 0.78 * z, 0.17 * Math.sqrt(z) * 1.2, C.ink);
}
function cow(x, y, flip, col, z = 1) {
  const f = (flip ? -1 : 1) * z, rows = Math.round(3 * z);
  for (let k = 0; k < rows; k++) st(x - 1.0 * f, y + (-0.3 + (k * 0.6) / (rows - 1)) * z, x + 0.9 * f, y + (-0.3 + (k * 0.6) / (rows - 1)) * z, 0.34, col);
  knot(x - 0.25 * f, y - 0.05 * z, 0.5 * z, C.cream); knot(x + 1.25 * f, y - 0.35 * z, 0.56 * z, col);
  if (z > 1.3) { knot(x + 0.35 * f, y + 0.1 * z, 0.36 * z, C.cream); st(x + 1.1 * f, y - 0.7 * z, x + 1.0 * f, y - 0.95 * z, 0.2, C.ink); st(x + 1.4 * f, y - 0.7 * z, x + 1.5 * f, y - 0.95 * z, 0.2, C.ink); }
  for (const lx of [-0.85, -0.45, 0.45, 0.8]) st(x + lx * f, y + 0.35 * z, x + lx * f, y + 0.95 * z, 0.18 * Math.sqrt(z) * 1.2, C.ink);
}
function haystack(x, y, z = 1) {
  const pts = [];
  for (let i = 0; i <= 10; i++) { const a = Math.PI + (Math.PI * i) / 10; pts.push([x + Math.cos(a) * 1.0 * z, y + Math.sin(a) * 1.7 * z]); }
  satin(pts, 90, 0.3, 0.36, C.gold);
  backstitch(pts, 0.2, C.ochre, OVER, 0.8);
  st(x - 1.05 * z, y + 0.02, x + 1.05 * z, y + 0.02, 0.22, C.ochre);
}
{
  let flocks = 0, herds = 0, hay = 0;
  for (let tries = 0; tries < 6000 && (flocks < 16 || herds < 11 || hay < 22); tries++) {
    const x = LX + 4 + rnd() * (LW - 8), y = LY + 6 + rnd() * (LH - 10), k = landCls(x, y), i = (Math.floor(y) - LY) * LW + Math.floor(x) - LX;
    if (face[i]) continue;
    if (k === MEADOW && flocks < 16 && elev[i] > 1250 && elev[i] < 2250 && clear(x, y, 3.2)) {
      const n = 4 + Math.floor(rnd() * 4);
      for (let q = 0; q < n; q++) { const sx = x + (rnd() - 0.5) * 5, sy = y + (rnd() - 0.5) * 3.6; if (landCls(sx, sy) === MEADOW || landCls(sx, sy) === FIELD) sheep(sx, sy, rnd() < 0.5); }
      rectMark(x - 3, y - 2.4, x + 3, y + 2.4, 16); flocks++;
    } else if (k === FIELD && herds < 11 && rnd() < 0.3 && clear(x, y, 3)) {
      const col = rnd() < 0.5 ? C.brown : C.tan;
      for (let q = 0; q < 3; q++) cow(x + (q - 1) * 2.6 + (rnd() - 0.5), y + (rnd() - 0.5) * 2.4, rnd() < 0.5, col);
      rectMark(x - 4.2, y - 2, x + 4.2, y + 2, 16); herds++;
    } else if (k === FIELD && hay < 22 && [C.straw, C.wheat, C.gold, C.ochre].includes(grid[Math.floor(y) * W + Math.floor(x)]) && clear(x, y, 1.6)) {
      haystack(x, y + 0.6); if (rnd() < 0.5 && clear(x + 2.4, y, 1)) haystack(x + 2.4, y + 0.9);
      rectMark(x - 1.4, y - 1.6, x + 3.6, y + 1.4, 16); hay++;
    }
  }
  // flower knots, thicker in some meadows than in others
  const FL = [C.white, C.white, C.pink, C.roof, C.wheat, C.purple, C.gentian, C.cream, C.pink];
  for (let r = 0; r < LH; r++) for (let c = 0; c < LW; c++) {
    const k = cls[r * LW + c], g = (LY + r) * W + LX + c;
    if ((k !== MEADOW && k !== FIELD) || occ[g] || face[r * LW + c] || DARK.has(grid[g]) || grid[g] === C.cream) continue;
    const dens = k === MEADOW ? 0.02 + 0.17 * Math.max(0, vnoise(c * 0.07, r * 0.07, 61) - 0.42) : 0.012;
    if (hash(c, r, 62) > dens) continue;
    const patch = Math.floor(vnoise(c * 0.05, r * 0.05, 63) * 3);
    knot(LX + c + 0.2 + 0.6 * hash(c, r, 64), LY + r + 0.2 + 0.6 * hash(c, r, 65), 0.5 + 0.12 * hash(c, r, 66), FL[(patch * 3 + Math.floor(hash(c, r, 67) * 3)) % FL.length]);
  }
}

// ---------------------------------------------------------------- sky
function cloud(cx, base, sc, circles) {
  const cs = circles.map(([dx, dy, r]) => [cx + dx * sc, base + dy * sc, r * sc]);
  const inC = (x, y, grow = 0) => y <= base && cs.some(([a, b, r]) => (x - a) ** 2 + (y - b) ** 2 <= (r + grow) ** 2);
  let x0 = 1e9, x1 = -1e9, y0 = 1e9;
  for (const [a, b, r] of cs) { x0 = Math.min(x0, a - r); x1 = Math.max(x1, a + r); y0 = Math.min(y0, b - r); }
  let col = 0;
  for (let x = x0 + 0.2; x < x1; x += 0.37, col++) {
    let y = y0, inside = false, ya = 0, n = 0;
    const lay = (a, b) => {
      let p = a, first = true;
      while (p < b - 0.25) {
        const len = first ? (col % 2 ? 1.15 : 2.0) + rnd() * 0.3 : 1.7 + rnd() * 0.7, q = Math.min(b, p + len), mid = (p + q) / 2, d = base - mid;
        const wob = vnoise(x * 0.3, mid * 0.3, 71) * 1.2, hgt = base - y0;
        const c = d < hgt * 0.06 + wob * 0.5 ? C.lilacPale : d < hgt * 0.2 + wob * 1.3 ? C.snowShade : C.white;
        const lean = (rnd() - 0.5) * 0.12;
        if (!isLand(x, p) && !isLand(x, q) && !isLand(x, mid)) st(x + lean, p - 0.05, x - lean, q + 0.05, 0.46, c, UNDER, 1);
        p = q; first = false; n++;
      }
    };
    for (; y <= base + 0.05; y += 0.1) { const now = inC(x, y); if (now && !inside) ya = y; if (!now && inside) lay(ya, y); inside = now; }
    if (inside) lay(ya, base);
  }
  // outline and a few inner scallops, in pale blue backstitch
  for (const [a, b, r] of cs) {
    const n = Math.max(8, Math.round((2 * Math.PI * r) / 0.95));
    let prev = null;
    for (let i = 0; i <= n; i++) {
      const an = (2 * Math.PI * i) / n, x = a + Math.cos(an) * r, y = b + Math.sin(an) * r;
      const outer = y <= base && !cs.some(([a2, b2, r2]) => (a2 !== a || b2 !== b) && (x - a2) ** 2 + (y - b2) ** 2 < (r2 - 0.05) ** 2);
      const inner = !outer && y <= base - 1 && Math.sin(an) < -0.25 && Math.cos(an) > -0.6 && inC(x, y, -1.2);
      const cur = outer ? [x, y, 0] : inner ? [x, y, 1] : null;
      if (cur && prev && prev[2] === cur[2] && !isLand(x, y) && !isLand(prev[0], prev[1])) st(prev[0], prev[1], x, y, cur[2] ? 0.26 : 0.32, cur[2] ? C.skyPale : C.sky, OVER);
      prev = cur;
    }
  }
  let bx0 = 1e9, bx1 = -1e9;
  for (let x = x0; x <= x1; x += 0.1) if (inC(x, base - 0.05)) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); }
  const pts = [];
  for (let x = bx0; x < bx1; x += 1) pts.push([x, base + 0.1]); pts.push([bx1, base + 0.1]);
  for (let i = 0; i + 1 < pts.length; i++) if (!isLand(pts[i][0], pts[i][1]) && !isLand(pts[i + 1][0], pts[i + 1][1])) st(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 0.32, C.sky, OVER);
}
function sun(cx, cy, R) {
  satin(circle(cx, cy, R, 40), 62, 0.33, 0.4, C.wheat, UNDER);
  satin(circle(cx, cy, R * 0.62, 30), 62, 0.33, 0.4, C.gold, UNDER);
  backstitch(circle(cx, cy, R + 0.15, 40), 0.36, C.orange, OVER, 1.2);
  for (let i = 0; i < 16; i++) {
    const a = (Math.PI * 2 * i) / 16 + 0.1, long = i % 2 === 0, r0 = R + 1.6, r1 = R + (long ? 7.5 : 4.4), dx = Math.cos(a), dy = Math.sin(a);
    for (const o of long ? [-0.34, 0, 0.34] : [-0.18, 0.18]) {
      const s0 = r0 + Math.abs(o) * 0.8, s1 = r1 - Math.abs(o) * 2.4;
      if (!isLand(cx + dx * s1, cy + dy * s1)) st(cx + dx * s0 - dy * o, cy + dy * s0 + dx * o, cx + dx * s1 - dy * o * 0.3, cy + dy * s1 + dx * o * 0.3, 0.36, long ? C.gold : C.orange, OVER);
    }
  }
}
function bird(x, y, s) { st(x - s, y - s * 0.55, x, y, 0.24, C.ink); st(x, y, x + s * 1.1, y - s * 0.5, 0.24, C.ink); }
const CUMULUS = [[-11, -3.2, 4.2], [-6.5, -6, 5.6], [0, -9, 7.5], [7, -6.5, 6], [12.5, -3, 4], [0, -3.5, 6.5], [-3.5, -12.5, 4.6], [4.5, -13, 4]];
const CUMULUS2 = [[-8, -3, 4], [-3, -6.5, 5.5], [3.5, -5.5, 5], [8.5, -2.6, 3.4], [0, -3, 5]];
cloud(72, 103, 2.3, CUMULUS);
cloud(204, 98, 1.45, CUMULUS2);
cloud(137, 64, 0.85, CUMULUS2);
sun(228, 61, 8.2);
for (const [x, y, s] of [[158, 72, 1.5], [165, 68, 1.2], [154, 77, 1.1], [190, 54, 1.3], [184, 58, 1.0], [106, 52, 1.2], [101, 56, 0.9], [30, 62, 1.1]]) bird(x, y, s);

// ---------------------------------------------------------------- border, title, alphabet
const MOTIFS = {
  heart: ['.RR...RR.', 'RpRR.RRRR', 'RpRRRRRRR', 'RRRRRRRRR', '.RRRRRRR.', '..RRRRR..', '...RRR...', '....R....'],
  fir: ['....G....', '...GGG...', '..GGGGG..', '...GGG...', '..GGGGG..', '.GGGGGGG.', '..GGGGG..', '.GGGGGGG.', '....T....'],
  gentian: ['.B..B..B.', '.BB.B.BB.', '.BBBBBBB.', '..BBYBB..', '...BBB...', '....g....', '.g..g..g.', '..g.g.g..', '...ggg...'],
  edelweiss: ['....W....', '.W..W..W.', '..W.W.W..', '...WYW...', 'WWWYYYWWW', '...WYW...', '..W.W.W..', '.W..W..W.', '....W....'],
  sheep: ['.........', '..WWWW...', '.WWWWWW.K', 'WWWWWWWKK', 'WWWWWWWK.', '.WWWWWW..', '.K....K..', '.K....K..', '.........'],
  house: ['....R....', '...RRR...', '..RRRRR..', '.RRRRRRR.', 'RRRRRRRRR', '.wwwwwww.', '.wNwwDDw.', '.wwwwDDw.', '.........'],
  star: ['.....B.....', '.....B.....', '..B..B..B..', '...B.B.B...', '....BYB....', 'BBBBYYYBBBB', '....BYB....', '...B.B.B...', '..B..B..B..', '.....B.....', '.....B.....'],
};
const MAP = { R: C.roof, p: C.terracotta, G: C.fir, g: C.mid, T: C.brown, B: C.gentian, Y: C.gold, W: C.white, K: C.ink, N: C.navy, D: C.brown, w: C.cream };
{
  const seq = ['heart', 'fir', 'gentian', 'sheep', 'edelweiss', 'house'];
  const put = (name, x, y) => { const m = MOTIFS[name]; stamp(m, x + Math.floor((9 - m[0].length) / 2), y + Math.floor((9 - m.length) / 2), MAP); };
  // rules
  for (let x = 0; x < W; x++) { grid[0 * W + x] = C.roof; grid[(H - 1) * W + x] = C.roof; }
  for (let y = 0; y < H; y++) { grid[y * W] = C.roof; grid[y * W + W - 1] = C.roof; }
  for (let x = BORDER - 1; x <= W - BORDER; x++) { if (x % 2 === 0) { grid[(BORDER - 1) * W + x] = C.gentian; grid[(H - BORDER) * W + x] = C.gentian; } }
  for (let y = BORDER - 1; y <= H - BORDER; y++) { if (y % 2 === 0) { grid[y * W + BORDER - 1] = C.gentian; grid[y * W + W - BORDER] = C.gentian; } }
  // corners
  for (const [x, y] of [[1, 1], [W - 12, 1], [1, H - 12], [W - 12, H - 12]]) stamp(MOTIFS.star, x, y, MAP);
  const run = (len) => { const n = Math.floor((len + 3) / 12); return { n, off: (len - (n * 12 - 3)) / 2 }; };
  const hz = run(W - 2 * BORDER), vt = run(H - 2 * BORDER);
  for (let i = 0; i < hz.n; i++) {
    const x = BORDER + Math.round(hz.off) + i * 12;
    put(seq[i % seq.length], x, 2); put(seq[(i + 3) % seq.length], x, H - 11);
    if (i + 1 < hz.n) for (const y of [6, H - 7]) knot(x + 10.5, y + 0.5, 0.8, C.gold);
  }
  for (let i = 0; i < vt.n; i++) {
    const y = BORDER + Math.round(vt.off) + i * 12;
    put(seq[(i + 1) % seq.length], 2, y); put(seq[(i + 4) % seq.length], W - 11, y);
    if (i + 1 < vt.n) for (const x of [6, W - 7]) knot(x + 0.5, y + 10.5, 0.8, C.gold);
  }
}
function bigText(str, cx, top, U, pw, ph, col, gapU) {
  const chars = [...str].map((ch) => textPolys(ch)), total = chars.reduce((w, c) => w + c.width + gapU, -gapU);
  let pen = cx / U - total / 2;
  for (const { polys, width } of chars) {
    for (const poly of polys) for (let i = 0; i + 1 < poly.length; i++) {
      const [ax, ay] = poly[i], [bx, by] = poly[i + 1], n = Math.ceil(Math.hypot(bx - ax, by - ay) * U * 5);
      for (let k = 0; k <= n; k++) {
        const px = (pen + ax + ((bx - ax) * k) / n) * U, py = top + (5 - (ay + ((by - ay) * k) / n)) * U;
        for (let dy = 0; dy < ph; dy++) for (let dx = 0; dx < pw; dx++) { const c = Math.floor(px - pw / 2 + dx + 0.5), r = Math.floor(py - ph / 2 + dy + 0.5); if (c > BORDER && c < W - BORDER - 1 && r > BORDER) grid[r * W + c] = col; }
      }
    }
    pen += width + gapU;
  }
}
function pixText(str, cx, top, gap, cols) {
  const wid = [...str].reduce((a, ch) => a + (ch === ' ' ? 3 : 5) + gap, -gap);
  let x = Math.round(cx - wid / 2), n = 0;
  for (const ch of str) {
    if (ch === ' ') { x += 3 + gap; continue; }
    stamp(PIX[ch].split('|'), x, top, { '#': cols[n++ % cols.length] });
    x += 5 + gap;
  }
}
function zigzag(x0, x1, y, col, dotCol) {
  for (let x = x0; x <= x1; x++) { const k = (x - x0) % 4; grid[(y + (k === 0 ? 1 : k === 2 ? -1 : 0)) * W + x] = col; if (dotCol && k === 2) knot(x + 0.5, y + 1.6, 0.6, dotCol); }
}
const LB = LY + LH;
bigText('LA CERDANYA', W / 2, 20, 3.5, 3, 2, C.roof, 1.8);
zigzag(W / 2 - 74, W / 2 + 74, 43, C.gentian, C.gold);
for (const x of [W / 2 - 83, W / 2 + 77]) stamp(['.R.R.', 'RRRRR', 'RRRRR', '.RRR.', '..R..'], Math.round(x), 41, MAP);

// compass: north is up-left on this cloth, because we look up the valley
{
  const cx = 223, cy = LB - 27, R = 13, AZ = (55 * Math.PI) / 180;
  const dir = (bearing) => { const a = (bearing * Math.PI) / 180 - AZ; return [Math.sin(a), -Math.cos(a)]; };
  backstitch(circle(cx, cy, R * 0.62, 30), 0.26, C.brown, OVER, 1.0);
  for (let i = 0; i < 4; i++) { // minor points first
    const [dx, dy] = dir(45 + i * 90), [lx, ly] = dir(i * 90), [rx, ry] = dir(90 + i * 90), tip = [cx + dx * R * 0.58, cy + dy * R * 0.58];
    satin([[cx, cy], [cx + lx * R * 0.2, cy + ly * R * 0.2], tip], Math.atan2(dy, dx) * 57.3, 0.3, 0.34, C.roof);
    satin([[cx, cy], tip, [cx + rx * R * 0.2, cy + ry * R * 0.2]], Math.atan2(dy, dx) * 57.3, 0.3, 0.34, C.terracotta);
  }
  for (let i = 0; i < 4; i++) {
    const [dx, dy] = dir(i * 90), [lx, ly] = dir(i * 90 - 45), [rx, ry] = dir(i * 90 + 45), len = i === 0 ? R * 1.08 : R * 0.9, tip = [cx + dx * len, cy + dy * len];
    satin([[cx, cy], [cx + lx * R * 0.24, cy + ly * R * 0.24], tip], Math.atan2(dy, dx) * 57.3, 0.3, 0.34, C.navy);
    satin([[cx, cy], tip, [cx + rx * R * 0.24, cy + ry * R * 0.24]], Math.atan2(dy, dx) * 57.3, 0.3, 0.34, C.wheat);
    backstitch([[cx + lx * R * 0.24, cy + ly * R * 0.24], tip, [cx + rx * R * 0.24, cy + ry * R * 0.24]], 0.2, C.navy, OVER, 1.3);
  }
  knot(cx, cy, 1.0, C.gold);
  const [nx, ny] = dir(0);
  stitchText('N', cx + nx * (R + 4.6) - 2.2, cy + ny * (R + 4.6) + 3.6, 1.45, 1.2, (a, b, c, d) => st(a, b, c, d, 0.46, C.navy, OVER));
}

// the year, bottom left
pixText('2026', 46, LB - 30, 2, [C.fir]);
stamp(MOTIFS.heart, 26, LB - 18, MAP); stamp(MOTIFS.fir, 40, LB - 19, MAP); stamp(MOTIFS.heart, 54, LB - 18, MAP);

// alphabet band
zigzag(LX + 6, W - LX - 7, LB + 5, C.roof, null);
pixText('ABCÇDEFGHIJKLMNOPQRSTUVWXYZ', W / 2, LB + 11, 3, [C.gentian, C.roof, C.fir]);
zigzag(LX + 6, W - LX - 7, LB + 24, C.roof, null);
{ // a verse, as tradition demands
  const lines = ['Prats, avets i neu al cim,', 'i el Segre que baixa cantant.'], u = 1.5;
  lines.forEach((line, i) => { const w = textWidth(line) * u; stitchText(line, W / 2 - w / 2, LB + 38 + i * 12.5, u, 1.3, (a, b, c, d) => st(a, b, c, d, 0.5, i ? C.gentian : C.fir, OVER)); });
  for (const x of [LX + 12, W - LX - 21]) stamp(MOTIFS.gentian, x, LB + 33, MAP);
}

// a farmhouse scene, as on every sampler worth its linen
function tallFir(x, base, tiers) {
  let y = base - 2 - tiers * 3 + 1;
  for (let k = 0; k < tiers; k++) for (let j = 0; j < 3; j++, y++) {
    const half = k + j;
    for (let i = -half; i <= half; i++) grid[y * W + x + i] = i >= half - (half > 1 ? 1 : 0) && half > 0 ? C.mid : i === -half && half > 1 ? C.firDark : i > 0 ? C.firLight : C.fir;
  }
  grid[(base - 1) * W + x] = C.brown; grid[base * W + x] = C.brown;
}
{
  const gy = LB + 76; // ground row
  for (let x = LX + 4; x < W - LX - 4; x++) {
    const n = vnoise(x * 0.13, 1.7, 81);
    grid[gy * W + x] = n > 0.55 ? C.fresh : C.sun; grid[(gy + 1) * W + x] = n > 0.45 ? C.grass : C.fresh;
    if (hash(x, 3, 82) < 0.3) grid[(gy - 1) * W + x] = C.sun;
    if (hash(x, 5, 83) < 0.2) knot(x + 0.5, gy - 0.7 - hash(x, 6, 84) * 1.5, 0.62, [C.white, C.pink, C.roof, C.wheat, C.purple, C.gentian][Math.floor(hash(x, 7, 85) * 6)]);
  }
  // the masia
  const mw = 20, mh = 8, mx = Math.round(W / 2 - mw / 2), mb = gy - 1, top = mb - mh + 1;
  for (let j = 0; j < mh; j++) for (let i = 0; i < mw; i++) grid[(mb - j) * W + mx + i] = C.cream;
  for (const [i, j] of [[3, 5], [8, 5], [14, 5], [3, 1], [14, 1]]) for (let a = 0; a < 2; a++) for (let b2 = 0; b2 < 2; b2++) grid[(mb - j - b2) * W + mx + i + a] = C.navy;
  for (let j = 0; j < 4; j++) for (let i = 9; i < 12; i++) grid[(mb - j) * W + mx + i] = j === 3 && i !== 10 ? C.cream : C.brown;
  for (const [i, j] of [[3, 5], [8, 5], [14, 5], [3, 1], [14, 1]]) { st(mx + i + 1, mb - j - 1, mx + i + 1, mb - j + 1, 0.2, C.cream); st(mx + i, mb - j, mx + i + 2, mb - j, 0.2, C.cream); }
  satin([[mx + 14.6, top - 2.2], [mx + 16.8, top - 2.2], [mx + 16.8, top - 8], [mx + 14.6, top - 8]], 0, 0.3, 0.36, C.terracotta);
  satin([[mx - 2.2, top + 0.15], [mx + mw + 2.2, top + 0.15], [mx + mw / 2, top - 8.4]], 90, 0.3, 0.37, C.roof);
  backstitch([[mx - 2.3, top + 0.2], [mx + mw / 2, top - 8.5], [mx + mw + 2.3, top + 0.2], [mx - 2.3, top + 0.2]], 0.28, C.roofDark, OVER, 1.2);
  backstitch([[mx, top + 0.2], [mx, mb + 1], [mx + mw, mb + 1], [mx + mw, top + 0.2]], 0.24, C.brown);
  for (const [dx, n] of [[-8, 4], [-17, 3], [-24, 5], [mw + 7, 5], [mw + 15, 3], [mw + 23, 4], [-92, 4], [-84, 3], [mw + 86, 3], [mw + 93, 4], [-56, 2], [mw + 54, 2]]) tallFir(mx + dx, gy - 1, n);
  haystack(mx - 34, gy - 0.1, 2.1); haystack(mx - 40, gy + 0.1, 1.7);
  cow(mx - 50, gy - 2.6, false, C.brown, 2.2); cow(mx - 65, gy - 2.4, true, C.tan, 2.2); cow(mx - 75, gy - 2.6, false, C.brown, 1.8);
  for (const [dx, f] of [[mw + 36, false], [mw + 42, true], [mw + 48, false], [mw + 61, true], [mw + 67, false], [mw + 73, false]]) sheep(mx + dx, gy - 1.9, f, 2);
  for (let x = mx + mw + 28; x <= mx + mw + 80; x += 4) st(x, gy - 4.2, x, gy - 0.1, 0.3, C.brown);
  for (const y of [gy - 3.4, gy - 1.8]) backstitch([[mx + mw + 27.2, y], [mx + mw + 80.8, y]], 0.24, C.tan, OVER, 2.0);
}
{
  const sig = 'brodat a mà, amb fil i paciència', u = 1.1, w = textWidth(sig) * u;
  stitchText(sig, W / 2 - w / 2, LB + 87, u, 1.1, (a, b, c, d) => st(a, b, c, d, 0.38, C.brown, OVER));
}
// ---------------------------------------------------------------- output
{ // the river goes behind the houses, not over them
  const keep = [];
  for (let i = 0; i < free.length; i += 8) {
    if (i >= riverFrom && i < riverTo) {
      const hit = (x, y) => wall[Math.floor(y) * W + Math.floor(x)];
      if (hit(free[i], free[i + 1]) || hit(free[i + 2], free[i + 3]) || hit((free[i] + free[i + 2]) / 2, (free[i + 1] + free[i + 3]) / 2)) continue;
    }
    for (let k = 0; k < 8; k++) keep.push(free[i + k]);
  }
  free.length = 0; for (const v of keep) free.push(v);
}
{
  const n = free.length / 8, rec = new DataView(new ArrayBuffer(n * 12));
  const q = (v) => Math.max(0, Math.min(65535, Math.round(v * 64)));
  for (let i = 0; i < n; i++) {
    const o = i * 12, f = i * 8;
    rec.setUint16(o, q(free[f]), true); rec.setUint16(o + 2, q(free[f + 1]), true); rec.setUint16(o + 4, q(free[f + 2]), true); rec.setUint16(o + 6, q(free[f + 3]), true);
    rec.setUint8(o + 8, Math.round(free[f + 4] * 200)); rec.setUint8(o + 9, free[f + 5]); rec.setUint8(o + 10, free[f + 6]); rec.setUint8(o + 11, free[f + 7]);
  }
  const r1 = (v) => Math.round(v * 10) / 10;
  const head = Buffer.from(JSON.stringify({
    w: W, h: H, palette: PAL.map(([, hex]) => hex), free: n, land: [LX, LY, LX + LW, LY + LH],
    places: places.map((p) => ({ n: p.name, p: p.p, a: p.alt, x: r1(p.hx), y: r1(p.hy), b: p.house.map(r1), l: p.label ? p.label.map(r1) : null, s: p.layer === SMALL ? 1 : 0 })),
  }));
  const pad = (4 - ((4 + head.length) % 4)) % 4, len = Buffer.alloc(4);
  len.writeUInt32LE(head.length + pad);
  const out = Buffer.concat([len, head, Buffer.alloc(pad, 32), Buffer.from(grid.buffer), Buffer.from(rec.buffer)]);
  fs.writeFileSync(ROOT + 'public/propostes/brodat/sampler.bin', out);
  console.log('sampler.bin', (out.length / 1024).toFixed(0), 'kB');
}
function preview(file, ppc = 5) {
  const cv = createCanvas(W * ppc, H * ppc), x = cv.getContext('2d');
  x.fillStyle = '#d9cdb3'; x.fillRect(0, 0, cv.width, cv.height);
  x.lineCap = 'round';
  const drawFree = (layer) => {
    for (let i = 0; i < free.length; i += 8) {
      if (free[i + 7] !== layer) continue;
      x.strokeStyle = x.fillStyle = PAL[free[i + 5]][1];
      if (free[i + 6] === 2) { x.beginPath(); x.arc(free[i] * ppc, free[i + 1] * ppc, free[i + 4] * ppc * 0.5, 0, 7); x.fill(); continue; }
      x.lineWidth = free[i + 4] * ppc;
      x.beginPath(); x.moveTo(free[i] * ppc, free[i + 1] * ppc); x.lineTo(free[i + 2] * ppc, free[i + 3] * ppc); x.stroke();
    }
  };
  drawFree(0);
  x.lineWidth = 0.4 * ppc;
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const k = grid[r * W + c];
    if (!k) continue;
    x.strokeStyle = PAL[k][1];
    x.beginPath(); x.moveTo(c * ppc, (r + 1) * ppc); x.lineTo((c + 1) * ppc, r * ppc); x.moveTo(c * ppc, r * ppc); x.lineTo((c + 1) * ppc, (r + 1) * ppc); x.stroke();
  }
  drawFree(2); drawFree(3); drawFree(4);
  fs.writeFileSync(file, cv.toBuffer('image/png'));
}
if (PREVIEW) preview(PREVIEW + '/design.png');
console.log('cross cells', grid.reduce((a, b) => a + (b ? 1 : 0), 0), 'free stitches', free.length / 8);
