// Bakes the teacher's chalk drawing of the Cerdanya into a compact stroke file.
// usage (from repo root): node scripts/propostes/pissarra/build.mjs
import fs from 'fs';
import { loadTerrain, landCover, slopeAspect, rivers, lonLatToGrid, bilinear, blur, W, H, MPP } from './terrain.mjs';
import { makeCamera, rasterize } from './project.mjs';
import { layout } from '../../../public/propostes/pissarra/font.js';

const OUT = 'public/propostes/pissarra/data';
fs.mkdirSync(OUT, { recursive: true });

// ---------- palette ----------
export const PAL = {
  white: '#f3efe2', bright: '#ffffff', yellow: '#f7df72', cream: '#fff0b8', ochre: '#eab35f', orange: '#f39a55',
  red: '#ec6450', pink: '#f3a3b5', sky: '#a6d6f4', blue: '#62a8ea', violet: '#a397e6', lilac: '#c4bbe2',
  ygreen: '#d2e77f', green: '#96d474', mgreen: '#63bc78', forest: '#3f8f6d', fir: '#76cf8d', brown: '#b5805a',
  charcoal: '#25221e', halo: '#2f4a3d', teal: '#58b3a0', paleblue: '#d5ecfa',
};
const PN = Object.keys(PAL), C = Object.fromEntries(PN.map((k, i) => [k, i]));
const KIND = { line: 0, side: 1, smudge: 2, ghost: 3, halo: 4 };

// ---------- rng ----------
const vn2 = (x, y) => { const h = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  return (h(xi, yi) * (1 - sx) + h(xi + 1, yi) * sx) * (1 - sy) + (h(xi, yi + 1) * (1 - sx) + h(xi + 1, yi + 1) * sx) * sy; };
let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const rr = (a, b) => a + (b - a) * rnd();
const pick = (arr) => arr[(rnd() * arr.length) | 0];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------- terrain ----------
console.time('terrain');
const T = await loadTerrain();
const LC = landCover(T);
const forestG = blur(LC.forest, W, H, 4, 2);
const slopeG = (() => { const a = new Float32Array(W * H); return a; })();
const SA = slopeAspect(T.elev);
const RV = rivers(T);
console.timeEnd('terrain');
const cam = makeCamera({ azimuth: 192, phi: 44, exag: 5.5, h0: 1100, cx: 690, cy: 470 });
console.time('raster');
const S = 2;
const R = rasterize(T, cam, S);
console.timeEnd('raster');
const { RW, RH } = R;
// world coords: raster px / S, origin at raster top-left
const toWorld = (sx, sy) => [sx - R.sxMin, sy - R.syMin];
const projW = (gx, gy, h) => { const [sx, sy, d] = cam.project(gx, gy, h); return [sx - R.sxMin, sy - R.syMin, d]; };
const ri = (wx, wy) => { const x = Math.round(wx * S), y = Math.round(wy * S); return x < 0 || y < 0 || x >= RW || y >= RH ? -1 : y * RW + x; };

// sun (direction towards the sun in grid coords x east, y south, z up)
const sunAz = (292 * Math.PI) / 180, sunEl = (36 * Math.PI) / 180;
const SUN = [Math.sin(sunAz) * Math.cos(sunEl), -Math.cos(sunAz) * Math.cos(sunEl), Math.sin(sunEl)];

// per-raster attributes
const N = RW * RH;
const A = { valid: new Uint8Array(N), h: new Float32Array(N), forest: new Float32Array(N), lit: new Float32Array(N), slope: new Float32Array(N), edge: new Float32Array(N), field: new Float32Array(N), rel: new Float32Array(N) };
for (let i = 0; i < N; i++) {
  if (isNaN(R.gx[i])) continue;
  const x = R.gx[i], y = R.gy[i];
  A.valid[i] = 1; A.h[i] = R.hh[i];
  A.forest[i] = bilinear(forestG, x, y);
  const sx = bilinear(SA.sx, x, y) * 2.6, sy = bilinear(SA.sy, x, y) * 2.6; // exaggerated for bold modelling
  const nl = Math.hypot(sx, sy, 1);
  A.lit[i] = clamp((-sx * SUN[0] - sy * SUN[1] + SUN[2]) / nl, 0, 1);
  A.slope[i] = Math.hypot(sx, sy) / 2.6;
  A.edge[i] = bilinear(T.dist, x, y);
  A.field[i] = bilinear(LC.fieldness, x, y);
  A.rel[i] = bilinear(LC.rel, x, y);
}
// smoothed copies used for region decisions (avoid salt & pepper)
const forestS = A.forest;
const hS = A.h;

// ---------- class map ----------
const CL = { none: 0, meadow: 1, field: 2, forest: 3, rock: 4, snow: 5, water: 6, alpine: 7 };
const cls = new Uint8Array(N);
const snowNoise = (x, y) => Math.sin(x * 0.11) * Math.cos(y * 0.13) * 60 + Math.sin(x * 0.031 + y * 0.027) * 50;
// Voronoi field cells on the ground
const FCELL = 11; const fieldSeeds = new Map();
function fieldCell(gx, gy) {
  const cx = Math.floor(gx / FCELL), cy = Math.floor(gy / FCELL);
  let d1 = 1e9, d2 = 1e9, best = null;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const key = (cx + i) * 10000 + (cy + j);
    let s = fieldSeeds.get(key);
    if (!s) {
      const h = Math.sin(key * 12.9898) * 43758.5453, h2 = Math.sin(key * 78.233) * 12543.123, h3 = Math.sin(key * 39.425) * 9631.77;
      const f = (v) => v - Math.floor(v);
      s = { x: (cx + i + 0.15 + 0.7 * f(h)) * FCELL, y: (cy + j + 0.15 + 0.7 * f(h2)) * FCELL, id: key, r: f(h3), r2: f(h * 1.7) };
      fieldSeeds.set(key, s);
    }
    const d = Math.hypot(gx - s.x, gy - s.y);
    if (d < d1) { d2 = d1; d1 = d; best = s; } else if (d < d2) d2 = d;
  }
  return { s: best, border: d2 - d1 };
}
for (let i = 0; i < N; i++) {
  if (!A.valid[i]) continue;
  const h = hS[i], gx = R.gx[i], gy = R.gy[i];
  const sl = A.slope[i];
  if (h > 2360 + snowNoise(gx, gy) && sl < 1.5) cls[i] = CL.snow;
  else if (h > 2200 && (sl > 0.8 || A.rel[i] > 1.15)) cls[i] = CL.rock;
  else if (forestS[i] > 0.4 && h < 2300) cls[i] = CL.forest;
  else if (h > 2050) cls[i] = CL.alpine;
  else if (h < 1260 && sl < 0.14) cls[i] = CL.field;
  else cls[i] = CL.meadow;
}
// lakes: very dark, flat cells of the orthophoto
const lakeMask = new Uint8Array(W * H);
for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
  const i = y * W + x;
  if (!T.inside[i]) continue;
  const sl = Math.hypot(SA.sx[i], SA.sy[i]);
  if (LC.rel[i] < 0.5 && sl < 0.06 && T.elev[i] > 1500) lakeMask[i] = 1;
}
for (let i = 0; i < N; i++) {
  if (!A.valid[i]) continue;
  const gx = Math.round(R.gx[i]), gy = Math.round(R.gy[i]);
  if (lakeMask[gy * W + gx]) cls[i] = CL.water;
}

// screen-space contour direction (perpendicular to the screen gradient of height)
function contourDir(wx, wy) {
  const i = ri(wx, wy); if (i < 0) return [1, 0];
  const l = ri(wx - 2, wy), r = ri(wx + 2, wy), u = ri(wx, wy - 2), d = ri(wx, wy + 2);
  const hv = (k) => (k >= 0 && A.valid[k] && Math.abs(R.dep[k] - R.dep[i]) < 6 ? A.h[k] : A.h[i]);
  const gxh = hv(r) - hv(l), gyh = hv(d) - hv(u);
  const m = Math.hypot(gxh, gyh);
  if (m < 4) return [1, 0.06];
  let dx = -gyh / m, dy = gxh / m;
  if (dx < 0) { dx = -dx; dy = -dy; }
  // keep strokes from going too vertical (reads as hatching otherwise)
  const a = Math.atan2(dy, dx), lim = 0.9; const aa = clamp(a, -lim, lim);
  return [Math.cos(aa), Math.sin(aa)];
}
const sameSurface = (i, j) => j >= 0 && A.valid[j] && Math.abs(R.dep[i] - R.dep[j]) < 5;

// ---------- stroke store ----------
const strokes = [];
const groups = {};
function add(group, s) { (groups[group] ||= []).push(s); strokes.push(s); return s; }
function smooth(pts, n = 1) {
  for (let k = 0; k < n; k++) {
    if (pts.length < 3) return pts;
    const o = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) o.push([(pts[i - 1][0] + 2 * pts[i][0] + pts[i + 1][0]) / 4, (pts[i - 1][1] + 2 * pts[i][1] + pts[i + 1][1]) / 4]);
    o.push(pts[pts.length - 1]); pts = o;
  }
  return pts;
}
function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  let dm = 0, im = 0; const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1e-6;
  for (let i = 1; i < pts.length - 1; i++) { const d = Math.abs((pts[i][0] - a[0]) * dy - (pts[i][1] - a[1]) * dx) / L; if (d > dm) { dm = d; im = i; } }
  if (dm < eps) return [a, b];
  return [...rdp(pts.slice(0, im + 1), eps).slice(0, -1), ...rdp(pts.slice(im), eps)];
}
const plen = (p) => { let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L; };
const S_ = (k, c, w, p, pts, extra = {}) => ({ k: KIND[k], c: C[c], w, p, pts, ...extra });

// ---------- 1. silhouettes ----------
console.time('silhouettes');
const edge = new Float32Array(N);
for (let x = 0; x < RW; x++) {
  let top = true;
  for (let y = 1; y < RH; y++) {
    const i = y * RW + x;
    if (!A.valid[i]) { top = true; continue; }
    const up = i - RW;
    if (top) { // skyline / first terrain pixel in column
      if (A.edge[i] > 3) edge[i] = 60;
      top = false; continue;
    }
    const jump = R.dep[up] - R.dep[i];
    if (jump > 7 && A.edge[i] > 5) edge[i] = jump;
  }
}
// chain the edge pixels column by column
const chains = []; let active = [];
for (let x = 0; x < RW; x++) {
  const col = [];
  for (let y = 0; y < RH; y++) if (edge[y * RW + x] > 0) col.push(y);
  const next = [];
  const used = new Set();
  for (const ch of active) {
    const last = ch.pts[ch.pts.length - 1];
    let best = -1, bd = 1e9;
    for (const y of col) { if (used.has(y)) continue; const d = Math.abs(y - last[1]); if (d < bd && d <= 9) { bd = d; best = y; } }
    if (best >= 0) { used.add(best); ch.pts.push([x, best]); ch.str.push(edge[best * RW + x]); ch.miss = 0; next.push(ch); }
    else if (++ch.miss <= 3) next.push(ch); else chains.push(ch);
  }
  for (const y of col) if (!used.has(y)) { const ch = { pts: [[x, y]], str: [edge[y * RW + x]], miss: 0 }; next.push(ch); }
  active = next;
}
chains.push(...active);
let silCount = 0;
for (const ch of chains) {
  if (ch.pts.length < 14) continue;
  const strength = ch.str.reduce((a, b) => a + b, 0) / ch.str.length;
  let pts = ch.pts.map(([x, y]) => [x / S, y / S]);
  pts = smooth(pts, 3);
  const L = plen(pts);
  if (L < 9 || (strength < 16 && L < 18)) continue;
  pts = rdp(pts, 0.25);
  const sky = strength >= 60;
  const yAvg = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  // split into hand-length pieces with a little overlap
  const pieces = [];
  let cur = [pts[0]], acc = 0, target = rr(45, 90);
  for (let i = 1; i < pts.length; i++) {
    cur.push(pts[i]); acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (acc > target && i < pts.length - 3) { pieces.push(cur); cur = [pts[i - 1], pts[i]]; acc = 0; target = rr(45, 90); }
  }
  pieces.push(cur);
  for (const pc of pieces) {
    const col = sky ? (rnd() < 0.8 ? 'white' : 'lilac') : strength > 30 ? (rnd() < 0.6 ? 'white' : 'lilac') : rnd() < 0.5 ? 'lilac' : 'sky';
    add('sil', S_('line', col, sky ? rr(3.2, 3.8) : strength > 30 ? rr(2.6, 3.1) : rr(2.0, 2.5), sky ? 0.97 : clamp(0.6 + strength / 70, 0.6, 0.95), pc, { order: yAvg, sky }));
    silCount++;
  }
}
console.timeEnd('silhouettes'); console.log('silhouette strokes', silCount);



// ---------- 1c. the skyline: one confident outline along the top of the mountains ----------
{
  const col = [];
  for (let x = 0; x < RW; x += 2) {
    let y = -1; for (let r = 0; r < RH; r++) if (A.valid[r * RW + x]) { y = r; break; }
    col.push(y >= 0 ? [x / S, y / S] : null);
  }
  let run = [];
  const flushRun = () => {
    if (run.length > 6) {
      let pts = rdp(smooth(run, 2), 0.3);
      // split into hand-length pieces
      let cur = [pts[0]], acc = 0, target = rr(60, 110);
      for (let i = 1; i < pts.length; i++) {
        cur.push(pts[i]); acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        if (acc > target && i < pts.length - 2) { add('sil', S_('line', 'bright', rr(3.4, 4), 0.98, cur, { order: cur[0][1] - 1000 })); cur = [pts[i]]; acc = 0; target = rr(60, 110); }
      }
      if (cur.length > 1) add('sil', S_('line', 'bright', rr(3.4, 4), 0.98, cur, { order: cur[0][1] - 1000 }));
    }
    run = [];
  };
  for (const p of col) {
    if (!p) { flushRun(); continue; }
    if (run.length && Math.abs(p[1] - run[run.length - 1][1]) > 14) flushRun();
    run.push(p);
  }
  flushRun();
}
// ---------- 1b. ridge lines (drainage network of the inverted relief) ----------
console.time('ridges');
{
  const neg = new Float32Array(W * H); for (let i = 0; i < W * H; i++) neg[i] = -T.elev[i];
  const RG = rivers({ elev: neg, inside: T.inside });
  const ups2 = new Map();
  const MINR = 520;
  const heads = [];
  for (let i = 0; i < W * H; i++) if (RG.acc[i] >= MINR && RG.dir[i] >= 0) { const d = RG.dir[i]; if (!ups2.has(d)) ups2.set(d, 0); if (RG.acc[i] >= MINR) ups2.set(d, ups2.get(d) + 1); }
  for (let i = 0; i < W * H; i++) if (RG.acc[i] >= MINR && !ups2.get(i)) heads.push(i);
  const seen = new Set();
  let nR = 0;
  for (const h0 of heads) {
    const line = []; let i = h0;
    while (i >= 0) { line.push(i); if (seen.has(i)) break; seen.add(i); i = RG.dir[i]; }
    if (line.length < 8) continue;
    // project, keep visible runs
    let cur = [];
    const flush = () => {
      if (cur.length > 5) {
        let pts = smooth(cur.map((q) => [q[0], q[1]]), 3);
        if (plen(pts) > 12) {
          pts = rdp(pts, 0.35);
          const hAvg = cur.reduce((a, q) => a + q[2], 0) / cur.length, accM = Math.max(...cur.map((q) => q[3]));
          const col = hAvg > 2300 ? 'bright' : hAvg > 1900 ? (rnd() < 0.5 ? 'white' : 'lilac') : 'lilac';
          const w = accM > 900 ? 2.8 : accM > 400 ? 2.3 : 1.9;
          add('ridge', S_('line', col, w * rr(0.9, 1.1), clamp(0.55 + Math.log10(accM) * 0.14, 0.55, 0.95), pts, { order: -cur[0][1] }));
          nR++;
        }
      }
      cur = [];
    };
    for (const c of line) {
      const gx = c % W, gy = (c / W) | 0;
      if (!T.inside[c] || T.dist[c] < 3) { flush(); continue; }
      const h = T.elev[c];
      if (h < 1750) { flush(); continue; }
      const [wx, wy, d] = projW(gx, gy, h);
      const k = ri(wx, wy);
      const vis = k >= 0 && A.valid[k] && Math.abs(R.dep[k] - d) < 3;
      if (!vis) { flush(); continue; }
      cur.push([wx, wy, h, RG.acc[c]]);
    }
    flush();
  }
  console.log('ridge strokes', nR);
}
console.timeEnd('ridges');
// ---------- 2. region fills ----------
console.time('fills');
const bboxW = RW / S, bboxH = RH / S;
// majority filter on the class map so the regions read as bold, simple shapes
{
  const tmp = new Uint8Array(cls), rad = 3, cnt = new Int32Array(8);
  for (let y = rad; y < RH - rad; y += 1) for (let x = rad; x < RW - rad; x += 1) {
    const i = y * RW + x; if (!A.valid[i] || cls[i] === CL.water) continue;
    cnt.fill(0);
    for (let j = -rad; j <= rad; j += 1) for (let k = -rad; k <= rad; k += 1) cnt[cls[i + j * RW + k]]++;
    let best = tmp[i], bc = 0; for (let c = 1; c < 8; c++) if (c !== CL.water && cnt[c] > bc) { bc = cnt[c]; best = c; }
    tmp[i] = best;
  }
  cls.set(tmp);
}
function growStroke(x0, y0, dirFn, okFn, maxLen, step = 2) {
  const fwd = [], back = [];
  const i0 = ri(x0, y0);
  for (const [arr, sg] of [[fwd, 1], [back, -1]]) {
    let x = x0, y = y0, L = 0, pd = null;
    while (L < maxLen / 2) {
      let [dx, dy] = dirFn(x, y);
      if (pd && dx * pd[0] + dy * pd[1] < 0) { dx = -dx; dy = -dy; }
      pd = [dx, dy];
      const nx = x + dx * step * sg, ny = y + dy * step * sg;
      const j = ri(nx, ny);
      if (j < 0 || !okFn(j) || !sameSurface(i0, j)) break;
      x = nx; y = ny; L += step; arr.push([x, y]);
    }
  }
  return [...back.reverse(), [x0, y0], ...fwd];
}
function edgeFade(i) { return sstep(0.5, 7, A.edge[i]); }
// direction: contour on gentle ground, down the fall line on steep slopes
function slopeDir(x, y) {
  const i = ri(x, y); if (i < 0) return [1, 0];
  if (A.slope[i] < 0.42) return contourDir(x, y);
  const [a, b] = contourDir(x, y);
  // perpendicular to the contour, pointing down the screen, blended a little towards it
  let fx = -b, fy = a; if (fy < 0) { fx = -fx; fy = -fy; }
  const m = Math.hypot(fx * 0.85 + a * 0.15, fy * 0.85 + b * 0.15);
  return [(fx * 0.85 + a * 0.15) / m, (fy * 0.85 + b * 0.15) / m];
}

function fill(group, { classes, spacing, len, width, color, press, dir, minLen = 4, jit = 0.9, prob = 1 }) {
  for (let y = spacing / 2; y < bboxH; y += spacing * 0.866) {
    for (let x = spacing / 2 + ((y / spacing) % 2) * spacing * 0.5; x < bboxW; x += spacing) {
      const px = x + (rnd() - 0.5) * spacing * jit, py = y + (rnd() - 0.5) * spacing * jit;
      const i = ri(px, py);
      if (i < 0 || !A.valid[i] || !classes.includes(cls[i])) continue;
      const ef = edgeFade(i);
      if (rnd() > ef * prob) continue;
      const pts = growStroke(px, py, dir, (j) => classes.includes(cls[j]), len * rr(0.6, 1.2));
      if (plen(pts) < minLen) continue;
      const c = color(i, px, py);
      if (!c) continue;
      add(group, S_('side', c, width * rr(0.85, 1.15), clamp(press(i) * (0.5 + 0.5 * ef), 0.1, 1), rdp(smooth(pts, 2), 0.4), { order: px }));
    }
  }
}
let dMin = 1e9, dMax = -1e9; for (let i = 0; i < N; i++) if (A.valid[i]) { dMin = Math.min(dMin, R.dep[i]); dMax = Math.max(dMax, R.dep[i]); }
const far = (i) => (R.dep[i] - dMin) / (dMax - dMin); // 0 near → 1 far

// meadows: sunny yellow-greens, fresher green in shade, bluer far away
fill('meadow', {
  classes: [CL.meadow], spacing: 6.2, len: 40, width: 12, dir: slopeDir,
  color: (i) => { const l = A.lit[i], f = far(i), r = rnd();
    if (f > 0.85 && r < 0.2) return 'teal';
    if (l > 0.82) return r < 0.55 ? 'ygreen' : r < 0.85 ? 'yellow' : 'cream';
    if (l > 0.62) return r < 0.55 ? 'ygreen' : r < 0.9 ? 'green' : 'yellow';
    if (l > 0.4) return r < 0.6 ? 'green' : 'mgreen';
    return r < 0.45 ? 'mgreen' : r < 0.8 ? 'teal' : 'blue'; },
  press: (i) => 0.3 + 0.7 * Math.pow(A.lit[i], 1.3) - 0.1 * far(i),
});
// alpine pastures: lighter, a little ochre
fill('meadow', {
  classes: [CL.alpine], spacing: 6.5, len: 32, width: 11, dir: slopeDir,
  color: (i) => { const r = rnd(), l = A.lit[i]; return l > 0.7 ? (r < 0.5 ? 'ygreen' : r < 0.8 ? 'ochre' : 'cream') : l > 0.4 ? (r < 0.6 ? 'green' : 'lilac') : r < 0.5 ? 'violet' : 'teal'; },
  press: (i) => 0.3 + 0.65 * Math.pow(A.lit[i], 1.2),
});
// fields: patchwork of the plain, furrows following each parcel's own direction
const FIELD_COLS = ['yellow', 'yellow', 'ochre', 'ygreen', 'ygreen', 'green', 'cream', 'orange', 'ygreen', 'yellow'];
const fieldDir = (x, y) => {
  const i = ri(x, y); if (i < 0) return [1, 0];
  const { s } = fieldCell(R.gx[i], R.gy[i]);
  const a = s.r * Math.PI; const v = [Math.cos(a), Math.sin(a)];
  let dx = v[0] * cam.r[0] + v[1] * cam.r[1], dy = -(v[0] * cam.d[0] + v[1] * cam.d[1]) * cam.sp;
  const m = Math.hypot(dx, dy) || 1; return [dx / m, dy / m];
};
{
  const sp = 3.6;
  for (let y = sp / 2; y < bboxH; y += sp * 0.9) for (let x = sp / 2; x < bboxW; x += sp) {
    const px = x + (rnd() - 0.5) * sp, py = y + (rnd() - 0.5) * sp;
    const i = ri(px, py);
    if (i < 0 || !A.valid[i] || cls[i] !== CL.field) continue;
    const fc = fieldCell(R.gx[i], R.gy[i]);
    if (fc.border < 1.3) continue; // leave the hedgerow gaps between parcels dark
    const ef = edgeFade(i); if (rnd() > ef) continue;
    const id = fc.s.id;
    const pts = growStroke(px, py, fieldDir, (j) => cls[j] === CL.field && (() => { const f = fieldCell(R.gx[j], R.gy[j]); return f.s.id === id && f.border > 1.3; })(), rr(14, 30), 1.5);
    if (plen(pts) < 3) continue;
    const col = FIELD_COLS[(fc.s.r2 * FIELD_COLS.length) | 0];
    add('field', S_('side', col, rr(5, 6.5), clamp((0.62 + 0.3 * fc.s.r) * (0.5 + 0.5 * ef), 0.2, 0.95), rdp(pts, 0.3), { order: px }));
  }
}
// forest base: deep blue-green
fill('forestbase', {
  classes: [CL.forest], spacing: 6.5, len: 30, width: 11.5, dir: slopeDir,
  color: (i) => { const l = A.lit[i], r = rnd(); return l > 0.72 ? (r < 0.6 ? 'mgreen' : r < 0.85 ? 'fir' : 'forest') : l > 0.4 ? (r < 0.7 ? 'forest' : 'mgreen') : r < 0.5 ? 'teal' : r < 0.8 ? 'blue' : 'violet'; },
  press: (i) => 0.3 + 0.6 * A.lit[i],
});
// rock: lilac & grey, strokes down the fall line
fill('rock', {
  classes: [CL.rock], spacing: 5.5, len: 18, width: 8, dir: slopeDir,
  color: () => pick(['lilac', 'lilac', 'violet', 'white', 'cream']),
  press: (i) => 0.5 + 0.35 * clamp(A.lit[i], 0, 1),
});
// snow: the brightest white, pressed hard where the sun hits
fill('snow', {
  classes: [CL.snow], spacing: 4.6, len: 26, width: 10, dir: slopeDir,
  color: (i) => (A.lit[i] > 0.5 ? (rnd() < 0.88 ? 'bright' : 'cream') : rnd() < 0.5 ? 'paleblue' : rnd() < 0.6 ? 'sky' : 'lilac'),
  press: (i) => 0.55 + 0.45 * A.lit[i],
});
// lakes
fill('water', {
  classes: [CL.water], spacing: 2.2, len: 16, width: 3.6, dir: () => [1, 0.02], minLen: 1,
  color: () => pick(['blue', 'sky', 'sky', 'bright']), press: () => 0.9,
});
console.timeEnd('fills');

// ---------- 3. shade hatching (blue / violet chalk) ----------
console.time('hatch');
{
  const sp = 5.6;
  for (let y = 0; y < bboxH; y += sp) for (let x = 0; x < bboxW; x += sp * 0.7) {
    const px = x + (rnd() - 0.5) * sp * 0.5, py = y + (rnd() - 0.5) * sp * 0.5;
    const i = ri(px, py);
    if (i < 0 || !A.valid[i]) continue;
    const c = cls[i];
    if (c === CL.water || c === CL.field) continue;
    const shade = 0.4 - A.lit[i];
    if (shade < 0.04 || A.slope[i] < 0.45) continue;
    if (rnd() > edgeFade(i) * clamp(shade * 4, 0, 1) * 0.85) continue;
    const L = rr(12, 22) * (0.7 + shade);
    let [dx, dy] = slopeDir(px, py); if (A.slope[i] < 0.6) { const a = Math.atan2(dy, dx) * 0.5 + (60 * Math.PI) / 180 * 0.5; dx = Math.cos(a); dy = Math.sin(a); }
    const pts = [];
    for (let s = -L / 2; s <= L / 2; s += 1.5) {
      const qx = px + dx * s, qy = py + dy * s, j = ri(qx, qy);
      if (j < 0 || !sameSurface(i, j) || 0.4 - A.lit[j] < 0) { if (s < 0) { pts.length = 0; continue; } break; }
      pts.push([qx, qy]);
    }
    if (pts.length < 4) continue;
    const col = c === CL.snow ? 'sky' : rnd() < 0.6 ? 'violet' : 'blue';
    add('hatch', S_('line', col, rr(1.6, 2.1), clamp(0.5 + shade * 1.2, 0.5, 0.95), [pts[0], pts[pts.length - 1]], { order: px - py }));
  }
}
console.timeEnd('hatch');


// ---------- 3b. sunlight: warm side-chalk highlights on the slopes facing the sun ----------
{
  const sp = 7;
  for (let y = 0; y < bboxH; y += sp * 0.8) for (let x = 0; x < bboxW; x += sp) {
    const px = x + (rnd() - 0.5) * sp, py = y + (rnd() - 0.5) * sp;
    const i = ri(px, py);
    if (i < 0 || !A.valid[i]) continue;
    const c = cls[i];
    if (c === CL.water || c === CL.field || c === CL.snow) continue;
    if (A.lit[i] < 0.8 || A.slope[i] < 0.25) continue;
    if (rnd() > edgeFade(i) * (A.lit[i] - 0.78) * 4) continue;
    const pts = growStroke(px, py, slopeDir, (j) => A.lit[j] > 0.72 && cls[j] !== CL.water, rr(10, 20));
    if (plen(pts) < 5) continue;
    const colr = c === CL.forest ? (rnd() < 0.6 ? 'ygreen' : 'green') : rnd() < 0.55 ? 'yellow' : 'cream';
    add('light', S_('side', colr, rr(5, 7), rr(0.55, 0.8), rdp(pts, 0.3), { order: px }));
  }
}
// ---------- 4. fir trees ----------
console.time('firs');
const firs = [];
{
  const sp = 15;
  for (let y = 0; y < bboxH; y += sp * 0.62) for (let x = 0; x < bboxW; x += sp) {
    const px = x + (rnd() - 0.5) * sp * 0.8 + ((y / sp) % 2) * sp * 0.5, py = y + (rnd() - 0.5) * sp * 0.4;
    const i = ri(px, py);
    if (i < 0 || !A.valid[i] || cls[i] !== CL.forest) continue;
    if (rnd() > edgeFade(i) * clamp((forestS[i] - 0.38) * 3, 0, 1) * 0.8) continue;
    firs.push([px, py, i]);
  }
  firs.sort((a, b) => a[1] - b[1]);
  for (const [px, py, i] of firs) {
    const f = far(i), sc = (1.15 - 0.35 * f) * rr(0.85, 1.15);
    const h = 15 * sc, w = 8.5 * sc;
    const lit = A.lit[i];
    const col = lit > 0.62 ? (rnd() < 0.7 ? 'fir' : 'ygreen') : lit > 0.35 ? 'mgreen' : rnd() < 0.5 ? 'teal' : 'blue';
    // zigzag from the tip down, widening
    const pts = [[px, py - h]];
    const n = 3;
    for (let k = 1; k <= n; k++) {
      const yy = py - h + (h * 0.9 * k) / n, ww = (w / 2) * (0.38 + (0.62 * k) / n);
      pts.push([px - ww, yy - h * 0.05], [px + ww * 0.95, yy - h * 0.11 + (k === n ? h * 0.1 : 0)]);
      if (k < n) pts.push([px - ww * 0.25, yy - h * 0.02]);
    }
    // a little side-of-chalk body behind the zigzag
    add('fir', S_('side', lit > 0.62 ? 'mgreen' : 'forest', w * 0.62, 0.6, [[px, py - h * 0.78], [px, py - h * 0.08]], { order: px }));
    add('fir', S_('line', col, rr(1.7, 2.1) * sc, rr(0.82, 0.97), pts, { order: px + 0.01 }));
    add('fir', S_('line', 'brown', 1.6 * sc, 0.85, [[px, py - h * 0.06], [px, py + h * 0.16]], { order: px + 0.02 }));
    if (lit > 0.7 && rnd() < 0.6) add('fir', S_('line', 'ygreen', 1.6 * sc, 0.8, [[px + w * 0.1, py - h * 0.66], [px + w * 0.3, py - h * 0.32]], { order: px + 0.03 }));
  }
}
console.timeEnd('firs'); console.log('firs', firs.length);

// ---------- 5. rivers ----------
console.time('rivers');
const places = JSON.parse(fs.readFileSync('public/data/places.geojson', 'utf8')).features;
const placeGrid = (name) => { const f = places.find((p) => p.properties.name === name); return lonLatToGrid(...f.geometry.coordinates); };
const ups = new Map();
for (let i = 0; i < W * H; i++) if (RV.dir[i] >= 0) { const d = RV.dir[i]; if (!ups.has(d)) ups.set(d, []); ups.get(d).push(i); }
function nearestRiverCell(gx, gy, minAcc, rad = 12) {
  let best = -1, bd = 1e9;
  for (let y = Math.round(gy) - rad; y <= gy + rad; y++) for (let x = Math.round(gx) - rad; x <= gx + rad; x++) {
    const i = y * W + x; if (RV.acc[i] < minAcc) continue; const d = Math.hypot(x - gx, y - gy) - Math.log(RV.acc[i]) * 0.5; if (d < bd) { bd = d; best = i; }
  }
  return best;
}
function downstream(i) { const p = []; while (i >= 0) { p.push(i); i = RV.dir[i]; } return p; }
function upstreamMax(i, minAcc) { const p = []; for (;;) { const u = ups.get(i); if (!u) break; let b = -1, ba = 0; for (const j of u) if (RV.acc[j] > ba) { ba = RV.acc[j]; b = j; } if (b < 0 || ba < minAcc) break; p.push(b); i = b; } return p.reverse(); }
const [lgx, lgy] = placeGrid('Llívia');
const lliviaCell = nearestRiverCell(lgx, lgy, 2000, 14);
const segreCells = [...upstreamMax(lliviaCell, 400), ...downstream(lliviaCell)];
const onSegre = new Set(segreCells);
// tributaries
const TRIB = 1800;
const tribLines = [];
{
  const seen = new Set(segreCells);
  const heads = [];
  for (let i = 0; i < W * H; i++) { if (RV.acc[i] < TRIB || seen.has(i)) continue; const u = ups.get(i); if (!u || !u.some((j) => RV.acc[j] >= TRIB)) heads.push(i); }
  for (const h of heads) {
    const line = []; let i = h;
    while (i >= 0) { line.push(i); if (seen.has(i)) break; seen.add(i); i = RV.dir[i]; }
    if (line.length > 12) tribLines.push(line);
  }
}
function projectRiver(cells) {
  // project + split where hidden behind relief
  const parts = []; let cur = [];
  for (const c of cells) {
    const gx = c % W, gy = (c / W) | 0;
    if (!T.inside[c]) { if (cur.length > 2) parts.push(cur); cur = []; continue; }
    const [wx, wy, d] = projW(gx, gy, T.elev[c]);
    const i = ri(wx, wy);
    const vis = i >= 0 && A.valid[i] && Math.abs(R.dep[i] - d) < 4 && A.edge[i] > 2;
    if (!vis) { if (cur.length > 2) parts.push(cur); cur = []; continue; }
    cur.push([wx, wy]);
  }
  if (cur.length > 2) parts.push(cur);
  return parts.map((p) => smooth(p, 4));
}
const segreParts = projectRiver(segreCells);
const segrePath = [];
for (const part of segreParts) {
  const p = rdp(part, 0.3);
  // two banks + light water in between
  const off = (pts, o) => pts.map((q, k) => { const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)]; const dx = b[0] - a[0], dy = b[1] - a[1], m = Math.hypot(dx, dy) || 1; return [q[0] - (dy / m) * o, q[1] + (dx / m) * o]; });
  add('river', S_('side', 'sky', 5.2, 0.85, p, { order: 0 }));
  add('river', S_('line', 'blue', 1.9, 0.97, off(p, 2.7), { order: 1 }));
  add('river', S_('line', 'blue', 1.9, 0.97, off(p, -2.7), { order: 2 }));
  segrePath.push(...p);
  // flow arrows (little chevrons pointing downstream)
  let acc = 20;
  for (let k = 1; k < p.length; k++) {
    acc += Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]);
    if (acc > 70 && k < p.length - 1) {
      acc = 0;
      const [x, y] = p[k], dx = p[k + 1][0] - p[k - 1][0], dy = p[k + 1][1] - p[k - 1][1], m = Math.hypot(dx, dy) || 1, ux = dx / m, uy = dy / m;
      const s = 4.6;
      add('arrows', S_('line', 'bright', 1.5, 0.95, [[x - ux * s - uy * s * 0.8, y - uy * s + ux * s * 0.8], [x, y], [x - ux * s + uy * s * 0.8, y - uy * s - ux * s * 0.8]], { order: x }));
    }
  }
}
for (const line of tribLines) {
  const acc = RV.acc[line[line.length - 1]];
  for (const part of projectRiver(line)) {
    const p = rdp(part, 0.3);
    if (plen(p) < 6) continue;
    add('trib', S_('line', acc > 6000 ? 'blue' : 'sky', acc > 6000 ? 2.1 : 1.6, 0.9, p, { order: p[0][0] }));
  }
}
console.timeEnd('rivers'); console.log('segre parts', segreParts.length, 'tribs', tribLines.length);

// ---------- 6. lake outlines (incl. the Estany de Puigcerdà) ----------
{
  const seen = new Uint8Array(W * H);
  const lakes = [];
  for (let i = 0; i < W * H; i++) {
    if (!lakeMask[i] || seen[i]) continue;
    const q = [i], cells = []; seen[i] = 1;
    while (q.length) { const c = q.pop(); cells.push(c); for (const d of [-1, 1, -W, W]) { const j = c + d; if (lakeMask[j] && !seen[j]) { seen[j] = 1; q.push(j); } } }
    if (cells.length >= 4) lakes.push(cells);
  }
  const [pgx, pgy] = lonLatToGrid(1.9262, 42.4352);
  lakes.push([Math.round(pgy) * W + Math.round(pgx)]);
  for (const cells of lakes) {
    const pts = cells.map((c) => projW(c % W, (c / W) | 0, T.elev[c]));
    const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    let sxx = 0, syy = 0, sxy = 0; for (const [x, y] of pts) { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); }
    sxx /= pts.length; syy /= pts.length; sxy /= pts.length;
    const tr = sxx + syy, det = sxx * syy - sxy * sxy, l1 = tr / 2 + Math.sqrt(Math.max(0, tr * tr / 4 - det)), l2 = tr / 2 - Math.sqrt(Math.max(0, tr * tr / 4 - det));
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const a = Math.max(2.2, 2 * Math.sqrt(l1) + 1.2), b = Math.max(1.3, 2 * Math.sqrt(Math.max(0, l2)) + 0.8);
    const loop = [];
    const a0 = rr(0, 6.28);
    for (let k = 0; k <= 26; k++) { const t = a0 + (k / 24) * Math.PI * 2; const ex = Math.cos(t) * a, ey = Math.sin(t) * b; loop.push([mx + ex * Math.cos(ang) - ey * Math.sin(ang), my + ex * Math.sin(ang) + ey * Math.cos(ang)]); }
    if (cells.length === 1) add('water', S_('side', 'sky', 2.6, 0.9, [[mx - 1.6, my], [mx + 1.6, my]], { order: mx }));
    add('lakeline', S_('line', 'blue', 1.7, 0.97, loop, { order: mx }));
  }
}

// ---------- 7. villages ----------
console.time('villages');
const placeOut = [];
const houseStrokes = [];
for (const f of places) {
  const p = f.properties;
  const [gx, gy] = lonLatToGrid(...f.geometry.coordinates);
  if (gx < 1 || gy < 1 || gx >= W - 1 || gy >= H - 1) continue;
  const h = bilinear(T.elev, gx, gy);
  const [wx, wy, d] = projW(gx, gy, h);
  const i = ri(wx, wy);
  const visible = i >= 0 && A.valid[i] && Math.abs(R.dep[i] - d) < 6;
  placeOut.push({ name: p.name, pr: p.priority, kind: p.kind, alt: p.altitude ?? Math.round(h / 5) * 5, altDem: p.altitude == null, desc: p.description, muni: p.municipality, x: +wx.toFixed(2), y: +wy.toFixed(2), vis: visible });
}
function house(x, y, s, roof = 'red') {
  const w = 5.2 * s, hh = 3.8 * s, rh = 2.8 * s;
  // walls (one stroke: left wall down, floor, right wall up)
  houseStrokes.push(S_('side', 'cream', 1.6 * s, 0.55, [[x - w / 2 + 0.8 * s, y - hh / 2], [x + w / 2 - 0.8 * s, y - hh / 2]], { order: y }));
  houseStrokes.push(S_('line', 'white', 1.0 * s, 0.95, [[x - w / 2, y - hh], [x - w / 2, y], [x + w / 2, y], [x + w / 2, y - hh]], { order: y + 0.01 }));
  // roof: filled red with the side of the chalk, then the gable outline
  houseStrokes.push(S_('side', roof, 1.9 * s, 0.95, [[x - w / 2 + 1, y - hh - rh * 0.3], [x, y - hh - rh * 0.8], [x + w / 2 - 1, y - hh - rh * 0.3]], { order: y + 0.02 }));
  houseStrokes.push(S_('line', roof, 1.0 * s, 1, [[x - w / 2 - 0.9 * s, y - hh + 0.2], [x, y - hh - rh], [x + w / 2 + 0.9 * s, y - hh + 0.2]], { order: y + 0.03 }));
  // a lit window / door
  houseStrokes.push(S_('line', rnd() < 0.5 ? 'yellow' : 'ochre', 1.0 * s, 1, [[x + w * 0.12, y - hh * 0.55], [x + w * 0.16, y - hh * 0.35]], { order: y + 0.04 }));
}
function church(x, y, s) {
  const w = 3.4 * s, th = 11 * s;
  houseStrokes.push(S_('line', 'white', 1.05 * s, 1, [[x - w / 2, y - th * 0.62], [x - w / 2, y], [x + w / 2, y], [x + w / 2, y - th * 0.62]], { order: y + 0.05 }));
  houseStrokes.push(S_('line', 'ochre', 1.0 * s, 1, [[x - w / 2 - 0.6, y - th * 0.6], [x, y - th], [x + w / 2 + 0.6, y - th * 0.6]], { order: y + 0.06 }));
  houseStrokes.push(S_('line', 'yellow', 0.9 * s, 1, [[x, y - th * 0.48], [x, y - th * 0.36]], { order: y + 0.07 }));
  houseStrokes.push(S_('line', 'white', 0.8 * s, 1, [[x, y - th], [x, y - th - 2.4 * s]], { order: y + 0.07 }));
  houseStrokes.push(S_('line', 'white', 0.8 * s, 1, [[x - 1.0 * s, y - th - 1.6 * s], [x + 1.0 * s, y - th - 1.6 * s]], { order: y + 0.07 }));
}
for (const pl of placeOut) {
  const n = pl.pr >= 4 ? 9 : pl.pr === 3 ? 5 : pl.pr === 2 ? 3 : pl.kind === 'neighbourhood' ? 0 : 1;
  if (!n) continue;
  const base = pl.pr >= 3 ? 1.75 : pl.pr === 2 ? 1.55 : 1.2;
  const items = [];
  const rad = pl.pr >= 4 ? 15 : pl.pr === 3 ? 10 : 6;
  for (let k = 0; k < n; k++) {
    const a = k * 2.399 + rnd() * 0.5, r = k === 0 ? 0 : rad * Math.sqrt(k / n) * rr(0.8, 1.15);
    items.push([pl.x + Math.cos(a) * r * 1.3, pl.y + Math.sin(a) * r * 0.55, base * rr(0.85, 1.1)]);
  }
  items.sort((a, b) => a[1] - b[1]);
  const churchAt = pl.pr >= 2 ? (items.length / 2) | 0 : -1;
  items.forEach(([x, y, s], k) => (k === churchAt ? church(x, y, s * (pl.pr >= 4 ? 1.35 : 1)) : house(x, y, s, rnd() < 0.85 ? 'red' : 'orange')));
}
houseStrokes.sort((a, b) => a.order - b.order);
for (const s of houseStrokes) add('village', s);
console.timeEnd('villages');

// ---------- 8. animals ----------
const animals = [];
function findSpot(test, avoid, minDist) {
  for (let t = 0; t < 4000; t++) {
    const x = rr(0, bboxW), y = rr(0, bboxH), i = ri(x, y);
    if (i < 0 || !A.valid[i] || !test(i)) continue;
    if (avoid.some(([ax, ay]) => Math.hypot(ax - x, ay - y) < minDist)) continue;
    if (placeOut.some((p) => p.pr >= 2 && Math.hypot(p.x - x, p.y - y) < 22)) continue;
    return [x, y];
  }
  return null;
}
const flockSpots = [];
for (let k = 0; k < 6; k++) {
  const sp = findSpot((i) => (cls[i] === CL.meadow || cls[i] === CL.alpine) && A.h[i] > 1550 && A.h[i] < 2250 && A.slope[i] < 0.45 && A.lit[i] > 0.6 && A.edge[i] > 18, flockSpots, 90);
  if (sp) flockSpots.push(sp);
}
function sheep(x, y, s, flip) {
  s *= 1.7;
  const body = [];
  for (let k = 0; k <= 14; k++) { const t = (k / 14) * Math.PI * 2.4; body.push([x + Math.cos(t) * 1.9 * s, y - 1.6 * s + Math.sin(t) * 1.05 * s]); }
  animals.push(S_('side', 'bright', 2.1 * s, 1, body, { order: y }));
  const hx = x + (flip ? -2.4 : 2.4) * s;
  animals.push(S_('line', 'charcoal', 1.25 * s, 1, [[hx, y - 2.0 * s], [hx + (flip ? -0.5 : 0.5) * s, y - 1.5 * s]], { order: y + 0.01 }));
  animals.push(S_('line', 'charcoal', 0.6 * s, 1, [[x - 1.0 * s, y - 0.7 * s], [x - 1.0 * s, y + 0.5 * s]], { order: y + 0.02 }));
  animals.push(S_('line', 'charcoal', 0.6 * s, 1, [[x + 1.0 * s, y - 0.7 * s], [x + 1.0 * s, y + 0.5 * s]], { order: y + 0.02 }));
}
const flocks = [];
for (const [fx, fy] of flockSpots) {
  const n = 5 + ((rnd() * 5) | 0);
  const fl = [];
  for (let k = 0; k < n; k++) fl.push([fx + rr(-16, 16), fy + rr(-6, 6)]);
  fl.sort((a, b) => a[1] - b[1]);
  for (const [x, y] of fl) sheep(x, y, rr(0.85, 1.05), rnd() < 0.4);
  flocks.push([fx, fy]);
}
// cows on the plain meadows
function cow(x, y, s, flip) {
  s *= 1.7;
  const f = flip ? -1 : 1;
  animals.push(S_('side', 'bright', 2.4 * s, 1, [[x - 2.2 * s, y - 2.2 * s], [x + 2.2 * s, y - 2.3 * s]], { order: y }));
  animals.push(S_('line', 'brown', 1.5 * s, 1, [[x - 0.6 * s, y - 2.6 * s], [x + 0.4 * s, y - 2.0 * s]], { order: y + 0.01 }));
  animals.push(S_('line', 'white', 1.3 * s, 1, [[x + f * 2.6 * s, y - 2.6 * s], [x + f * 3.6 * s, y - 2.1 * s]], { order: y + 0.01 }));
  for (const lx of [-1.8, -0.8, 1.0, 1.9]) animals.push(S_('line', 'charcoal', 0.6 * s, 1, [[x + lx * s, y - 1.3 * s], [x + lx * s, y + 0.2 * s]], { order: y + 0.02 }));
  animals.push(S_('line', 'yellow', 0.9 * s, 1, [[x + f * 2.6 * s, y - 1.6 * s], [x + f * 2.65 * s, y - 1.3 * s]], { order: y + 0.03 }));
}
const herdSpots = [];
for (let k = 0; k < 4; k++) {
  const sp = findSpot((i) => (cls[i] === CL.meadow || cls[i] === CL.field) && A.h[i] < 1350 && A.slope[i] < 0.2 && A.edge[i] > 14, herdSpots, 80);
  if (sp) herdSpots.push(sp);
}
for (const [hx, hy] of herdSpots) {
  const n = 2 + ((rnd() * 3) | 0);
  for (let k = 0; k < n; k++) cow(hx + rr(-15, 15), hy + rr(-5, 5), rr(0.85, 1.0), rnd() < 0.5);
}
animals.sort((a, b) => a.order - b.order);
for (const s of animals) add('animals', s);

// ---------- 9. sky ----------
let skyTop = 1e9; // highest terrain point (min y)
const skyline = new Float32Array(Math.ceil(bboxW));
for (let x = 0; x < skyline.length; x++) {
  skyline[x] = 1e9;
  for (let y = 0; y < RH; y++) if (A.valid[y * RW + x * S]) { skyline[x] = y / S; break; }
  skyTop = Math.min(skyTop, skyline[x]);
}
const skyAt = (x) => { const v = skyline[clamp(Math.round(x), 0, skyline.length - 1)]; return v > 1e8 ? skyTop + 90 : v; };
const BOARD = { x0: -520, y0: Math.floor(skyTop) - 330, x1: Math.ceil(bboxW) + 520, y1: Math.ceil(bboxH) + 200 };
const PC = (() => { const f = places.find((p) => p.properties.name === 'Puigcerdà'); const [gx, gy] = lonLatToGrid(...f.geometry.coordinates); return projW(gx, gy, bilinear(T.elev, gx, gy)); })();
const sky = [], skyBack = [];
const SKY_Y0 = BOARD.y0 + 16;
const midX = (BOARD.x0 + BOARD.x1) / 2;
const sun = { x: PC[0] + 172, y: skyTop - 228, r: 30 };
// finger-smudged sky: blue at the top, pale and warm at the horizon
for (let y = SKY_Y0; y < skyTop + 110; y += rr(10, 15)) {
  const t = clamp((y - SKY_Y0) / (skyTop + 60 - SKY_Y0), 0, 1);
  for (let x = BOARD.x0 + rr(-30, 10); x < BOARD.x1 + 30; x += rr(40, 70)) {
    const L = rr(40, 90), yy = y + rr(-4, 4);
    // the haze thins out towards the bottom of the board beyond the mountains
    if (yy > skyTop - 20 && (x + L < 0 || x > bboxW) && rnd() < clamp((yy - skyTop + 20) / 110, 0, 1)) continue;
    if (vn2(x * 0.006, yy * 0.012) < 0.33) continue; // patchy, like a real smudge
    let ok = true; for (let q = x - 10; q <= x + L + 10; q += 6) if (yy + 13 > skyAt(q)) { ok = false; break; }
    if (!ok) continue;
    const dSun = Math.hypot(x + L / 2 - sun.x, yy - sun.y);
    let c;
    if (dSun < 110 && rnd() < 0.7) c = rnd() < 0.6 ? 'cream' : 'yellow';
    else if (t < 0.3) c = rnd() < 0.6 ? 'blue' : 'sky';
    else if (t < 0.65) c = rnd() < 0.7 ? 'sky' : 'paleblue';
    else c = rnd() < 0.5 ? 'cream' : rnd() < 0.6 ? 'paleblue' : 'sky';
    skyBack.push(S_('smudge', c, rr(30, 44), (t < 0.3 ? 0.34 : t < 0.65 ? 0.27 : 0.22) * rr(0.75, 1.15), [[x, yy], [x + L / 2, yy + rr(-3, 3)], [x + L, yy + rr(-3, 3)]], { order: y }));
  }
}
// a few real strokes of blue chalk on top of the smudge so the sky keeps its grain
for (let k = 0; k < 60; k++) {
  const x = rr(BOARD.x0, BOARD.x1), y = rr(SKY_Y0, skyTop - 60), L = rr(24, 50);
  let ok = true; for (let q = x; q <= x + L; q += 8) if (y + 10 > skyAt(q)) { ok = false; break; }
  if (!ok || Math.hypot(x - sun.x, y - sun.y) < 80) continue;
  const t = (y - SKY_Y0) / (skyTop - SKY_Y0);
  skyBack.push(S_('side', t < 0.45 ? 'sky' : 'paleblue', rr(9, 13), rr(0.18, 0.3), [[x, y], [x + L, y + rr(-2, 2)]], { order: 1e4 + y }));
}
// sun with a smudged halo, spiral fill and rays
sky.push(S_('smudge', 'yellow', 125, 0.28, [[sun.x - 2, sun.y], [sun.x + 2, sun.y]], { order: 1e5 }));
{
  const sp = [];
  for (let k = 0; k <= 70; k++) { const t = k / 70, a = t * Math.PI * 2 * 3.0, r = sun.r * (1 - t * 0.9); sp.push([sun.x + Math.cos(a) * r, sun.y + Math.sin(a) * r]); }
  sky.push(S_('side', 'yellow', 10, 0.95, sp, { order: 1e5 + 1 }));
  const ring = []; for (let k = 0; k <= 40; k++) { const a = (k / 38) * Math.PI * 2 + 0.3; ring.push([sun.x + Math.cos(a) * sun.r, sun.y + Math.sin(a) * sun.r]); }
  sky.push(S_('line', 'orange', 3, 1, ring, { order: 1e5 + 2 }));
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2 + 0.1, r0 = sun.r + 9, r1 = sun.r + (k % 2 ? 22 : 36);
    sky.push(S_('line', k % 2 ? 'orange' : 'yellow', 3, 0.97, [[sun.x + Math.cos(a) * r0, sun.y + Math.sin(a) * r0], [sun.x + Math.cos(a) * r1, sun.y + Math.sin(a) * r1]], { order: 1e5 + 3 }));
  }
}
// cumulus: rows of puffs → scalloped outline, spiral side-chalk body, smudge, lilac belly
function cloud(cx, cy, w, hgt) {
  const k0 = hgt / 90, puffs = [];
  const nb = Math.max(3, Math.round(w / 32));
  for (let k = 0; k < nb; k++) { const t = k / (nb - 1), r = rr(14, 19) * k0; puffs.push({ x: cx - w / 2 + r + t * (w - 2 * r), y: cy - r * 0.62, r }); }
  const nm = Math.max(2, nb - 2);
  for (let k = 0; k < nm; k++) { const t = nm === 1 ? 0.5 : k / (nm - 1), r = rr(21, 27) * k0; puffs.push({ x: cx - w * 0.28 + t * w * 0.56 + rr(-6, 6), y: cy - hgt * 0.42, r }); }
  puffs.push({ x: cx + rr(-w * 0.1, w * 0.1), y: cy - hgt * 0.7, r: rr(25, 31) * k0 });
  const top = (x) => { let m = Infinity; for (const p of puffs) { const d = x - p.x; if (Math.abs(d) < p.r) m = Math.min(m, p.y - Math.sqrt(p.r * p.r - d * d)); } return m; };
  const xs0 = Math.min(...puffs.map((p) => p.x - p.r)) + 1, xs1 = Math.max(...puffs.map((p) => p.x + p.r)) - 1;
  const bottom = cy;
  // body: a spiral of side-chalk inside every puff, clipped at the flat base
  for (const p of puffs.slice().sort((a, b) => b.y - a.y)) {
    const pts = [];
    const seg = () => { if (pts.length > 2) sky.push(S_('side', p.y > cy - hgt * 0.3 ? 'paleblue' : 'bright', 9 * k0 + 3, rr(0.42, 0.58), pts.slice(), { order: 2e5 + cx })); pts.length = 0; };
    for (let j = 0; j <= 70; j++) {
      const t = j / 70, a = t * Math.PI * 2 * 3.4 + rr(0, 0.2), r = p.r * (0.9 - t * 0.75);
      const x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r * 0.9;
      if (y > bottom - 3) seg(); else pts.push([x, y]);
    }
    seg();
  }
  for (const p of puffs) sky.push(S_('smudge', 'bright', p.r * 1.8, 0.34, [[p.x - p.r * 0.15, p.y + p.r * 0.05], [p.x + p.r * 0.15, p.y]], { order: 2e5 + cx + 0.5 }));
  sky.push(S_('smudge', 'lilac', 18 * k0 + 6, 0.45, [[xs0 + 8, bottom - 6], [xs1 - 8, bottom - 6]], { order: 2e5 + cx + 1 }));
  // outline: one confident stroke along the scalloped top
  const out = [[xs0 + 6, bottom]];
  for (let x = xs0; x <= xs1; x += 1.5) { const y = top(x); if (isFinite(y) && y < bottom) out.push([x, y]); }
  out.push([xs1 - 6, bottom]);
  sky.push(S_('line', 'bright', 2.8, 0.96, rdp(out, 0.25), { order: 2e5 + cx + 2 }));
  sky.push(S_('line', 'lilac', 2.6, 0.92, [[xs0 + 4, bottom + 1], [cx, bottom + 2.5], [xs1 - 4, bottom + 1]], { order: 2e5 + cx + 3 }));
  sky.push(S_('line', 'violet', 2.2, 0.7, [[cx - w * 0.3, bottom - 4], [cx + w * 0.2, bottom - 3]], { order: 2e5 + cx + 3 }));
}
cloud(PC[0] - 95, skyAt(PC[0] - 95) - 26, 190, 118);
cloud(PC[0] - 380, skyTop - 90, 130, 80);
cloud(PC[0] + 420, skyTop - 150, 150, 84);
cloud(PC[0] - 640, skyTop - 210, 120, 70);
cloud(PC[0] + 660, skyTop - 20, 140, 80);
cloud(PC[0] - 60, skyTop - 62, 110, 60);
// birds
for (let k = 0; k < 5; k++) {
  const bx = PC[0] + rr(70, 150), by = skyTop - rr(95, 150), s = rr(4, 6);
  sky.push(S_('line', 'white', 1.8, 0.92, [[bx - s, by - s * 0.2], [bx - s * 0.5, by - s * 0.65], [bx, by], [bx + s * 0.5, by - s * 0.65], [bx + s, by - s * 0.2]], { order: 3e5 + k }));
}
for (const s of skyBack) add('skyback', s);
for (const s of sky) add('sky', s);

// ---------- 10. notes (teacher's chalk notes, arrows, underlines) ----------
function text(group, str, x, y, size, color, { under = false, width = 0.15, press = 0.95, alignC = false } = {}) {
  const L = layout(str);
  const ox = alignC ? x - (L.width * size) / 2 : x;
  for (const st of L.strokes) add(group, S_('halo', 'halo', size * 0.95, 0.75, st.map(([a, b]) => [ox + a * size, y + b * size]), { order: ox - 0.5 }));
  for (const st of L.strokes) add(group, S_('line', color, Math.max(0.9, size * width), press, st.map(([a, b]) => [ox + a * size, y + b * size]), { order: ox }));
  if (under) add(group, S_('line', color, Math.max(0.9, size * width * 0.9), press, [[ox - size * 0.1, y + size * 0.42], [ox + L.width * size * 0.5, y + size * 0.5], [ox + L.width * size + size * 0.2, y + size * 0.38]], { order: ox + 1e4 }));
  return { x0: ox, x1: ox + L.width * size, y };
}
function arrow(group, pts, color, w = 1.4) {
  const p = smooth(pts, 2);
  add(group, S_('line', color, w, 0.95, p, { order: p[0][0] }));
  const n = p.length, [x, y] = p[n - 1], dx = x - p[n - 2][0], dy = y - p[n - 2][1], m = Math.hypot(dx, dy) || 1, ux = dx / m, uy = dy / m, s = 4.5;
  add(group, S_('line', color, w, 0.95, [[x - ux * s - uy * s * 0.6, y - uy * s + ux * s * 0.6], [x, y], [x - ux * s + uy * s * 0.6, y - uy * s - ux * s * 0.6]], { order: x }));
}
const notes = { anchors: {} };
// highest visible snowy peak areas: Puigmal (east) and Carlit (north)
function peakNear(lon, lat, rad = 30, grid = null) {
  const [gx, gy] = grid || lonLatToGrid(lon, lat); let best = null, bh = 0;
  for (let y = gy - rad; y < gy + rad; y++) for (let x = gx - rad; x < gx + rad; x++) { const i = Math.round(y) * W + Math.round(x); if (T.inside[i] && T.elev[i] > bh) { bh = T.elev[i]; best = [Math.round(x), Math.round(y)]; } }
  const [wx, wy] = projW(best[0], best[1], bh); return { x: wx, y: wy, h: bh };
}
const puigmal = peakNear(2.1167, 42.3833, 20), carlit = peakNear(1.931, 42.571, 20), puigpedros = peakNear(0, 0, 10, [518, 385]);
const vulturo = peakNear(1.68, 42.29, 40);
notes.anchors = { puigmal, carlit, puigpedros, cadi: vulturo };
console.log('peaks', puigmal, carlit, puigpedros, vulturo);
// «aquí neva!» pointing at the Puigmal snow
{
  const p = carlit; const t = text('notes', 'aquí neva!', p.x + 16, p.y + 66, 11, 'bright', { under: true });
  arrow('notes', [[t.x0 + 10, t.y - 14], [p.x + 16, p.y + 30], [p.x + 6, p.y + 8]], 'bright', 2);
}
// Puigmal & Carlit names with altitude
text('notes', `Puigmal`, puigmal.x - 10, puigmal.y - 14, 8.5, 'cream');
text('notes', `Carlit`, carlit.x - 22, carlit.y - 14, 9, 'sky');
text('notes', `Puigpedrós`, puigpedros.x - 30, puigpedros.y - 14, 8.5, 'sky');
function fmtAlt(h) { const v = Math.round(h); return `${Math.floor(v / 1000)}.${String(v % 1000).padStart(3, '0')} m`; }
// Serra del Cadí lettered above the wall, with an arrow down to it
{
  const cx = PC[0] + 150;
  const t = text('notes', 'Serra del Cadí', cx - 120, skyAt(cx) - 46, 13, 'cream', { under: true });
  notes.anchors.cadiText = t;
  arrow('notes', [[t.x1 + 4, t.y - 8], [cx + 12, t.y - 2], [cx + 4, skyAt(cx + 4) - 4]], 'cream', 2.2);
}
// «el Segre ➝» along the river, downstream of Puigcerdà
{
  const k = Math.floor(segrePath.length * 0.62);
  const [x, y] = segrePath[k];
  const t = text('notes', 'el Segre', x + 10, y + 30, 10, 'sky', { under: true });
  const k2 = Math.min(segrePath.length - 1, k + 14);
  arrow('notes', [[t.x1 + 4, t.y - 5], [t.x1 + 20, t.y - 9], [segrePath[k2][0] + 4, segrePath[k2][1] + 6]], 'sky', 1.9);
}
// «ovelles» next to the most visible flock
if (flocks.length) {
  const [fx, fy] = flocks.slice().sort((a, b) => b[1] - a[1])[0];
  const t = text('notes', 'ovelles', fx + 26, fy + 24, 9, 'bright', { under: true });
  arrow('notes', [[t.x0 - 3, t.y - 6], [fx + 16, fy + 3]], 'bright', 1.7);
}
// «vaques» next to a herd
if (herdSpots.length) {
  const [hx, hy] = herdSpots[0];
  const t = text('notes', 'vaques', hx - 52, hy + 22, 8.5, 'bright', { under: false });
  arrow('notes', [[t.x1 + 3, t.y - 6], [hx - 14, hy - 1]], 'bright', 1.6);
}
// compass: north points towards the viewer (we look south-west)
{
  const cx = PC[0] + 205, cy = bboxH + 30, r = 26;
  // screen direction of north in the drawing
  const nd = [-1 * 0, -1]; // ground north vector (0,-1) in grid coords
  let dx = nd[0] * cam.r[0] + nd[1] * cam.r[1], dy = -(nd[0] * cam.d[0] + nd[1] * cam.d[1]) * cam.sp; const m = Math.hypot(dx, dy); dx /= m; dy /= m;
  arrow('notes', [[cx - dx * r, cy - dy * r], [cx, cy], [cx + dx * r, cy + dy * r]], 'yellow', 2.6);
  add('notes', S_('line', 'yellow', 2, 0.9, [[cx + dy * 11, cy - dx * 11], [cx - dy * 11, cy + dx * 11]], { order: cx }));
  text('notes', 'N', cx + dx * (r + 16) - 6, cy + dy * (r + 16) + 7, 12, 'yellow');
  notes.compass = { x: cx, y: cy };
}

// ---------- 11. ghost lessons (half-erased, always on the board) ----------
const ghost = [];
function ghostText(str, x, y, size, a = 0.16) {
  const L = layout(str, { seed: x * 7 + y });
  for (const st of L.strokes) ghost.push(S_('ghost', 'white', size * 0.16, a * rr(0.7, 1.2), st.map(([p, q]) => [x + p * size, y + q * size])));
}
const GX = PC[0], GY = bboxH;
ghostText('a b c d e f g h i j k l m n o p q r s t u v x y z', GX - 330, GY + 150, 15, 0.22);
ghostText('A B C D E F G H I J K L M', GX - 300, GY + 108, 13, 0.15);
ghostText('3 × 4 = 12', GX - 300, GY + 40, 16, 0.2);
ghostText('7 × 8 = 56', GX - 300, GY + 72, 16, 0.15);
ghostText('125 + 38 = 163', GX + 60, GY + 70, 14, 0.17);
ghostText('Dilluns', GX - 640, skyTop - 280, 18, 0.15);
ghostText('deures: pàg. 34, ex. 1, 2 i 5', GX - 700, GY + 40, 13, 0.14);
ghostText('el riu neix a la muntanya', GX + 560, GY - 60, 13, 0.14);
ghostText('les estacions de l\'any', GX + 520, skyTop - 280, 14, 0.12);
ghostText('2 + 2 = 4', GX + 600, GY + 60, 14, 0.14);
ghostText('la vaca fa mu', GX - 720, GY - 120, 13, 0.12);
// an old long-division and a faded house drawing
ghostText('144 : 12 = 12', GX + 40, GY + 130, 13, 0.15);
{
  const hx = GX + 330, hy = GY + 160;
  ghost.push(S_('ghost', 'white', 2, 0.14, [[hx - 20, hy - 26], [hx - 20, hy], [hx + 20, hy], [hx + 20, hy - 26]]));
  ghost.push(S_('ghost', 'white', 2, 0.14, [[hx - 26, hy - 24], [hx, hy - 44], [hx + 26, hy - 24]]));
  ghost.push(S_('ghost', 'white', 2, 0.12, [[hx - 6, hy], [hx - 6, hy - 12], [hx + 4, hy - 12], [hx + 4, hy]]));
}
// years of damp-cloth arcs
for (let k = 0; k < 26; k++) {
  const cx = rr(BOARD.x0, BOARD.x1), cy = rr(BOARD.y0, BOARD.y1), r = rr(60, 160), a0 = rr(0, 6.28), da = rr(1.2, 2.4);
  const pts = []; for (let j = 0; j <= 16; j++) { const a = a0 + (da * j) / 16; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.8]); }
  ghost.push(S_('smudge', 'white', rr(30, 55), rr(0.025, 0.05), pts));
}

// ---------- timing ----------
// Each group draws within a window (seconds); inside the window strokes sweep in `order`.
const SPEED = 520; // world units per second for a line stroke
const plan = [
  ['sil', 0.0, 1.9], ['ridge', 0.3, 2.0], ['river', 1.6, 2.6], ['trib', 1.8, 2.8], ['lakeline', 2.0, 2.6],
  ['field', 2.4, 4.4], ['meadow', 2.6, 5.0], ['forestbase', 3.4, 5.2], ['rock', 3.6, 4.8], ['snow', 3.9, 5.0], ['water', 2.4, 2.9],
  ['hatch', 4.8, 6.0], ['light', 5.0, 6.0], ['fir', 4.6, 6.4], ['arrows', 5.6, 6.2], ['village', 5.9, 6.9], ['skyback', 6.2, 7.0], ['sky', 6.6, 7.6], ['animals', 6.8, 7.5], ['notes', 7.3, 8.6],
];
const layerOrder = ['skyback', 'field', 'meadow', 'forestbase', 'rock', 'snow', 'water', 'light', 'hatch', 'trib', 'river', 'lakeline', 'arrows', 'ridge', 'sil', 'fir', 'village', 'animals', 'sky', 'notes'];
for (const [g, a, b] of plan) {
  const arr = groups[g]; if (!arr) continue;
  const sorted = arr.slice().sort((p, q) => p.order - q.order);
  const n = sorted.length;
  sorted.forEach((s, k) => {
    const L = plen(s.pts);
    const dur = clamp(L / (s.k === KIND.side ? SPEED * 1.6 : s.k === KIND.smudge ? SPEED * 1.2 : SPEED), 0.02, g === 'sil' ? 0.3 : 0.4);
    const t0 = a + ((b - a - dur) * k) / Math.max(1, n - 1) + (rnd() - 0.5) * 0.05;
    s.t0 = Math.max(0, t0); s.dur = dur;
  });
}
for (const s of ghost) { s.t0 = 0; s.dur = 0; s.ghost = true; }

// ---------- write binary ----------
const all = [...ghost.filter((s) => s.k === KIND.smudge), ...ghost.filter((s) => s.k !== KIND.smudge)];
for (const g of layerOrder) if (groups[g]) all.push(...groups[g]);
let bytes = 0; for (const s of all) bytes += 12 + s.pts.length * 4;
const buf = Buffer.alloc(bytes); let o = 0;
const Q = 8; // fixed point
let maxAbs = 0;
for (const s of all) {
  buf.writeUInt8(s.k, o); buf.writeUInt8(s.c, o + 1);
  buf.writeUInt16LE(Math.round(clamp(s.w, 0, 255) * 100) & 0xffff, o + 2);
  buf.writeUInt8(Math.round(clamp(s.p, 0, 1) * 255), o + 4); buf.writeUInt8(s.ghost ? 1 : 0, o + 5);
  buf.writeUInt16LE(Math.round(s.t0 * 1000), o + 6); buf.writeUInt16LE(Math.round(s.dur * 1000), o + 8);
  buf.writeUInt16LE(s.pts.length, o + 10); o += 12;
  for (const [x, y] of s.pts) { maxAbs = Math.max(maxAbs, Math.abs(x * Q), Math.abs(y * Q)); buf.writeInt16LE(Math.round(x * Q), o); buf.writeInt16LE(Math.round(y * Q), o + 2); o += 4; }
}
if (maxAbs > 32767) throw new Error('coordinate overflow ' + maxAbs);
fs.writeFileSync(`${OUT}/strokes.bin`, buf);
const meta = {
  palette: PN.map((k) => PAL[k]), paletteNames: PN, Q, board: BOARD, terrain: { w: bboxW, h: bboxH, skyTop },
  sun, title: { x: PC[0] - 188, y: skyTop - 205 }, notes, puigcerda: placeOut.find((p) => p.name === 'Puigcerdà'),
  places: placeOut, segre: segrePath.filter((_, k) => k % 4 === 0).map(([x, y]) => [+x.toFixed(1), +y.toFixed(1)]),
  skyline: Array.from(skyline, (v) => (v > 1e8 ? null : +v.toFixed(1))).filter((_, k) => k % 4 === 0),
  count: all.length, duration: 8.6,
};
fs.writeFileSync(`${OUT}/meta.json`, JSON.stringify(meta));
console.log('strokes', all.length, 'bytes', bytes, Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.length])));
