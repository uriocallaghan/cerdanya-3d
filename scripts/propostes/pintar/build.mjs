// «Per pintar» — offline build of the colouring-book line art and the region mask.
// Run from the repo root:  node scripts/propostes/pintar/build.mjs [debugDir]
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createCanvas } from '@napi-rs/canvas';
import { classify, majority, boxBlur, C, fbm, vnoise } from './classify.mjs';
import { VIEW, toWorld, bilinear, projectRaster, depthOf } from './project.mjs';
import { traceCracks, simplify, chaikin, smoothAvg, polyLen } from './trace.mjs';
import { lngLatToPx, loadOrtho } from './load.mjs';
import * as INK from '../../../public/propostes/pintar/ink.js';

const DBG = process.argv[2];
const OUT = 'public/propostes/pintar/data';
fs.mkdirSync(OUT, { recursive: true });
const T0 = Date.now(); const log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(1) + 's', ...a);

// ---------------------------------------------------------------- land cover
const cl = await classify();
const { W, H, e, inside } = cl;
log('classified');
// fill interior holes of `inside`
{
  const out = new Uint8Array(W * H); const st = [];
  for (let x = 0; x < W; x++) st.push(x, (H - 1) * W + x); for (let y = 0; y < H; y++) st.push(y * W, y * W + W - 1);
  while (st.length) { const i = st.pop(); if (out[i] || inside[i]) continue; out[i] = 1; const x = i % W; if (x > 0) st.push(i - 1); if (x < W - 1) st.push(i + 1); if (i >= W) st.push(i - W); if (i < W * H - W) st.push(i + W); }
  for (let i = 0; i < W * H; i++) if (!out[i] && !inside[i]) { inside[i] = 1; cl.cls[i] = C.MEADOW; }
}
let cls = majority(majority(cl.cls, W, H, 2), W, H, 2);

// lakes from the orthophoto (z13), high + flat + very dark
{
  const o = await loadOrtho(13); const OW = o.W;
  const m = new Uint8Array(OW * o.H);
  for (let i = 0; i < OW * o.H; i++) { const r = o.data[i * 4], g = o.data[i * 4 + 1], b = o.data[i * 4 + 2]; if (o.data[i * 4 + 3] < 250) continue; const L = 0.3 * r + 0.59 * g + 0.11 * b; if (L < 45 && b >= g - 4 && b >= r) m[i] = 1; }
  const seen = new Uint8Array(OW * o.H);
  for (let i = 0; i < m.length; i++) {
    if (!m[i] || seen[i]) continue; const st = [i], px = []; seen[i] = 1;
    while (st.length) { const j = st.pop(); px.push(j); for (const d of [1, -1, OW, -OW]) { const k = j + d; if (k >= 0 && k < m.length && m[k] && !seen[k]) { seen[k] = 1; st.push(k); } } }
    if (px.length < 1500) continue;
    let se = 0, ss = 0; for (const j of px) { const x = (j % OW) / 4, y = Math.floor(j / OW) / 4; se += bilinear(e, W, H, x, y); ss += cl.slope[(y | 0) * W + (x | 0)]; }
    se /= px.length; ss /= px.length;
    if (se < 1900 || ss > 14) continue;
    log('lake', px.length, se.toFixed(0), ss.toFixed(1));
    const cnt = new Uint16Array(W * H);
    for (const j of px) cnt[Math.floor(Math.floor(j / OW) / 4) * W + Math.floor((j % OW) / 4)]++;
    for (let k = 0; k < W * H; k++) if (cnt[k] >= 8) cls[k] = C.WATER;
  }
  // Estany de Puigcerdà (small, by the town) — slightly enlarged so it reads
  const [lx, ly] = lngLatToPx(1.9262, 42.4355);
  for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if ((x / 2.2) ** 2 + (y / 1.6) ** 2 <= 1) cls[Math.round(ly + y) * W + Math.round(lx + x)] = C.WATER;
}

// blurred class indicators for smooth boundaries
const NCL = 7;
const ind = [];
for (let c = 0; c < NCL; c++) { const f = new Float32Array(W * H); for (let i = 0; i < W * H; i++) f[i] = cls[i] === c ? 1 : 0; ind.push(c === 0 ? f : boxBlur(f, W, H, 1)); }

// ---------------------------------------------------------------- projection
const PW = Math.ceil(((VIEW.MX0 + 0) ? (1115 - VIEW.MX0) * VIEW.K + 2 * VIEW.PADX : 0) / VIEW.PX);
let maxY = 0;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inside[y * W + x]) maxY = Math.max(maxY, toWorld(x, y, e[y * W + x])[1]);
const PH = Math.ceil((maxY + 300) / VIEW.PX);
const WW = PW * VIEW.PX, WH = PH * VIEW.PX;
log('paint grid', PW, PH, 'world', WW, WH);
const pr = projectRaster({ W, H, e }, inside, PW, PH);
log('projected');

const N = PW * PH;
const lab = new Uint8Array(N);
for (let i = 0; i < N; i++) {
  if (pr.mx[i] < 0) continue;
  let b = 1, bv = -1;
  for (let c = 1; c < NCL; c++) { const v = bilinear(ind[c], W, H, pr.mx[i], pr.my[i]); if (v > bv) { bv = v; b = c; } }
  lab[i] = b;
}
// screen-space clean-up: majority + remove specks
function cleanLabels(L, r) {
  const o = new Uint8Array(L); const cnt = new Int32Array(16);
  for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
    const i = y * PW + x; if (!L[i]) continue; cnt.fill(0);
    for (let j = -r; j <= r; j++) for (let k = -r; k <= r; k++) { const yy = y + j, xx = x + k; if (yy < 0 || xx < 0 || yy >= PH || xx >= PW) continue; const c = L[yy * PW + xx]; if (c) cnt[c]++; }
    let b = L[i], bc = 0; for (let c = 1; c < 16; c++) if (cnt[c] > bc) { bc = cnt[c]; b = c; } o[i] = b;
  }
  return o;
}
function removeSpecks(L, minArea, protect = []) {
  const seen = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (seen[i] || !L[i]) continue; const c = L[i]; const st = [i], px = []; seen[i] = 1;
    while (st.length) { const j = st.pop(); px.push(j); const x = j % PW; for (const k of [x > 0 ? j - 1 : -1, x < PW - 1 ? j + 1 : -1, j - PW, j + PW]) if (k >= 0 && k < N && !seen[k] && L[k] === c) { seen[k] = 1; st.push(k); } }
    if (px.length >= (typeof minArea === 'function' ? minArea(c) : minArea) || protect.includes(c)) continue;
    // replace with most common neighbour label
    const cnt = new Int32Array(16);
    for (const j of px) { const x = j % PW; for (const k of [x > 0 ? j - 1 : -1, x < PW - 1 ? j + 1 : -1, j - PW, j + PW]) if (k >= 0 && k < N && L[k] && L[k] !== c) cnt[L[k]]++; }
    let b = c, bc = 0; for (let q = 1; q < 16; q++) if (cnt[q] > bc) { bc = cnt[q]; b = q; }
    for (const j of px) L[j] = b;
  }
}
let L2 = cleanLabels(lab, 2);
removeSpecks(L2, 90, [C.WATER]);
L2 = cleanLabels(L2, 1);
removeSpecks(L2, (c) => (c === C.FOREST ? 320 : c === C.MEADOW ? 220 : 140), [C.WATER]);
L2 = cleanLabels(L2, 1);
log('labels');

// depth (map y) jumps -> silhouettes
const sil = new Uint8Array(N); // crack below pixel i is a silhouette
for (let y = 0; y < PH - 1; y++) for (let x = 0; x < PW; x++) {
  const i = y * PW + x, j = i + PW;
  if (pr.mx[i] < 0 || pr.mx[j] < 0) continue;
  if (pr.dp[i] - pr.dp[j] > 13) sil[i] = 1;
}
// also horizontal neighbours (steep side silhouettes)
const silV = new Uint8Array(N);
for (let y = 0; y < PH; y++) for (let x = 0; x < PW - 1; x++) {
  const i = y * PW + x, j = i + 1;
  if (pr.mx[i] < 0 || pr.mx[j] < 0) continue;
  if (Math.abs(pr.dp[j] - pr.dp[i]) > 9) silV[i] = 1;
}

// ---------------------------------------------------------------- trace lines
const lines = []; // {c: class, p: [world coords]}
function addTraced(raw, cls, opts = {}) {
  for (const r of raw) {
    let p = r.map((v) => v * VIEW.PX);
    const closed = !!r.closed;
    if (polyLen(p) < (opts.minLen ?? 10)) continue;
    p = smoothAvg(p, opts.smooth ?? 3, closed);
    p = simplify(p, opts.eps ?? 0.9);
    p = chaikin(p, 2, closed);
    lines.push({ c: cls, p, closed });
  }
}
// silhouettes
addTraced(traceCracks(PW, PH, (x, y) => silV[y * PW + x] === 1, (x, y) => sil[y * PW + x] === 1), 'sil', { minLen: 60 });
// territory outline
addTraced(traceCracks(PW, PH, (x, y) => (L2[y * PW + x] > 0) !== (L2[y * PW + x + 1] > 0), (x, y) => (L2[y * PW + x] > 0) !== (L2[(y + 1) * PW + x] > 0)), 'edge', { minLen: 4, smooth: 2 });
// region boundaries (not where a silhouette already is)
const regionCrack = (i, j, isSil) => L2[i] && L2[j] && L2[i] !== L2[j] && !isSil;
addTraced(traceCracks(PW, PH, (x, y) => regionCrack(y * PW + x, y * PW + x + 1, silV[y * PW + x]), (x, y) => regionCrack(y * PW + x, (y + 1) * PW + x, sil[y * PW + x])), 'reg', { minLen: 12 });
log('traced', lines.length, 'lines');

// ---------------------------------------------------------------- helpers in map space
const visible = (x, y, tol = 1.6) => {
  const h = bilinear(e, W, H, x, y); const [wx, wy] = toWorld(x, y, h);
  const X = Math.floor(wx / VIEW.PX), Y = Math.floor(wy / VIEW.PX);
  if (X < 0 || Y < 0 || X >= PW || Y >= PH) return null;
  if (tol > 5) { // rivers: visible if the ground seen around this spot lies at about this depth
    const d0 = depthOf(y, H);
    for (let r = Math.max(0, Y - 9); r <= Math.min(PH - 1, Y + 4); r++) { const k = r * PW + X; if (pr.mx[k] >= 0 && Math.abs(pr.dp[k] - d0) < 7) return [wx, wy]; }
    return null;
  }
  const i = Y * PW + X; if (pr.mx[i] < 0) return null;
  if (pr.dp[i] < depthOf(y, H) - tol) return null;
  return [wx, wy];
};
// project a map polyline, splitting where hidden; returns world polylines
function projectPoly(mp, extra, tol) {
  const out = []; let cur = [], curE = [];
  for (let i = 0; i < mp.length; i += 2) {
    const v = visible(mp[i], mp[i + 1], tol);
    if (v) { cur.push(v[0], v[1]); if (extra) curE.push(extra[i / 2]); }
    else { if (cur.length >= 4) out.push({ p: cur, e: curE }); cur = []; curE = []; }
  }
  if (cur.length >= 4) out.push({ p: cur, e: curE });
  return out;
}
function chains(val, T, recv, minElev = -1) {
  const big = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (val[i] >= T && recv[i] >= 0) big[recv[i]] = 1;
  const seen = new Uint8Array(W * H), res = [];
  for (let i = 0; i < W * H; i++) {
    if (val[i] < T || big[i] || !inside[i] || e[i] < minElev) continue;
    const pts = [], acc = []; let j = i;
    while (j >= 0 && val[j] >= T) {
      pts.push(j % W + 0.5, Math.floor(j / W) + 0.5); acc.push(val[j]);
      if (seen[j]) break; seen[j] = 1; j = recv[j];
      if (j >= 0 && e[j] < minElev) break;
    }
    if (pts.length >= 6) res.push({ pts, acc });
  }
  // continue from junction pixels that started inside (no head) — already covered via heads
  return res;
}
const normalAt = (p, i) => { const n = p.length / 2; const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); let dx = p[b * 2] - p[a * 2], dy = p[b * 2 + 1] - p[a * 2 + 1]; const L = Math.hypot(dx, dy) || 1; return [-dy / L, dx / L]; };

// ---------------------------------------------------------------- rivers
const rivers = []; // {p: world centerline, w: [widths]}
{
  const ch = chains(cl.acc, 2100, cl.recv);
  for (const c of ch) {
    let mp = smoothAvg(c.pts, 4);
    for (const seg of projectPoly(mp, c.acc, 9)) {
      const n = seg.p.length / 2; if (n < 4) continue;
      let p = seg.p, wds = seg.e.map((a) => Math.min(13, 3.2 + (a > 4000 ? 2.4 * Math.log2(a / 4000) : 0)));
      // resample-smooth
      p = smoothAvg(p, 3);
      rivers.push({ p, w: smoothAvg(wds.flatMap((v) => [v, 0]), 3).filter((_, k) => k % 2 === 0) });
    }
  }
  log('rivers', rivers.length);
}

// ---------------------------------------------------------------- ridges (inverted drainage)
const ridgeLines = [], ridgeMap = [];
{
  const order = [...Array(W * H).keys()].filter((i) => inside[i]).sort((a, b) => e[a] - e[b]);
  const acc = new Float32Array(W * H), recv = new Int32Array(W * H).fill(-1);
  for (const i of order) {
    acc[i] += 1; const x = i % W, y = (i / W) | 0; let best = -1, bd = 0;
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { if (!j && !k) continue; const n = (y + j) * W + x + k; if (!inside[n]) continue; const d = (e[n] - e[i]) / Math.hypot(j, k); if (d > bd) { bd = d; best = n; } }
    if (best >= 0) { acc[best] += acc[i]; recv[i] = best; }
  }
  const ch = chains(acc, 140, recv, 1650);
  // silhouette proximity mask (paint px), dilated
  const near = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (sil[i] || silV[i]) { const x = i % PW, y = (i / PW) | 0; for (let j = -3; j <= 3; j++) for (let k = -3; k <= 3; k++) { const yy = y + j, xx = x + k; if (yy >= 0 && xx >= 0 && yy < PH && xx < PW) near[yy * PW + xx] = 1; } }
  for (const c of ch) {
    const mp = smoothAvg(c.pts, 3); ridgeMap.push(mp);
    for (const seg of projectPoly(mp)) {
      // drop points close to silhouettes
      let cur = [];
      const flush = () => { if (cur.length >= 8 && polyLen(cur) > 46) ridgeLines.push(chaikin(simplify(smoothAvg(cur, 3), 0.7), 2)); cur = []; };
      for (let i = 0; i < seg.p.length; i += 2) { const X = Math.floor(seg.p[i] / VIEW.PX), Y = Math.floor(seg.p[i + 1] / VIEW.PX); if (near[Y * PW + X]) flush(); else cur.push(seg.p[i], seg.p[i + 1]); }
      flush();
    }
  }
  log('ridges', ridgeLines.length);
}

// ---------------------------------------------------------------- hillshade on the map grid
const hs = new Float32Array(W * H);
{
  const l = VIEW.FLIP ? [-0.49, -0.59, 0.64] : [-0.72, 0.26, 0.64]; const k = VIEW.EXAG / VIEW.MPP;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x; const dx = (e[i + 1] - e[i - 1]) * 0.5 * k, dy = (e[i + W] - e[i - W]) * 0.5 * k;
    const nx = -dx, ny = -dy, nz = 1, L = Math.hypot(nx, ny, nz);
    hs[i] = Math.max(0, (nx * l[0] + ny * l[1] + nz * l[2]) / L);
  }
}
const hsB = boxBlur(hs, W, H, 1);

// ---------------------------------------------------------------- hachures: a fringe of short strokes under crests
const hach = [];
{
  const rr = (() => { let s = 12345; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();
  const crest = [];
  for (const c of ridgeMap) { const p = smoothAvg(c, 3); let acc = 0; for (let i = 2; i < p.length; i += 2) { acc += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); if (acc > 1.7) { acc = 0; crest.push(p[i], p[i + 1]); } } }
  for (let Y = 1; Y < PH - 1; Y++) for (let X = 0; X < PW; X += 3) { const i = Y * PW + X; if (sil[i]) { const j = i + PW; crest.push(pr.mx[j], pr.my[j] + (VIEW.FLIP ? -0.6 : 0.6)); } }
  const E = (x, y) => bilinear(e, W, H, x, y);
  let k = 0;
  for (let c = 0; c < crest.length; c += 2) {
    const x = crest[c], y = crest[c + 1]; const i = (y | 0) * W + (x | 0);
    if (!inside[i] || e[i] < 1450) continue;
    let best = null, bs = 0; const e0 = E(x, y);
    for (let a = 0; a < 8; a++) {
      const dx = Math.cos((a / 8) * Math.PI * 2), dy = Math.sin((a / 8) * Math.PI * 2);
      const qx = x + dx * 1.4, qy = y + dy * 1.4; const drop = e0 - E(qx, qy); if (drop <= 0) continue;
      const h = bilinear(hsB, W, H, qx, qy); const sc = drop * (1.25 - h) * ((VIEW.FLIP ? -dy : dy) > -0.3 ? 1.3 : 0.6);
      if (sc > bs) { bs = sc; best = [qx, qy, h, drop]; }
    }
    if (!best || best[2] > 0.62 || best[3] < 25) continue;
    k++;
    const len = (k % 3 === 0 ? 4.2 : k % 3 === 1 ? 2.6 : 3.3) * (0.8 + rr() * 0.4) * Math.min(1.3, 0.6 + best[3] / 160);
    const mp = [x + (best[0] - x) * 0.35, y + (best[1] - y) * 0.35]; let cx = best[0], cy = best[1]; mp.push(cx, cy);
    for (let s = 0; s < len; s += 0.5) {
      const ex = E(cx + 0.5, cy) - E(cx - 0.5, cy), ey = E(cx, cy + 0.5) - E(cx, cy - 0.5);
      const g = Math.hypot(ex, ey) || 1; cx -= (ex / g) * 0.5; cy -= (ey / g) * 0.5; mp.push(cx, cy);
    }
    const seg = projectPoly(mp);
    if (seg.length === 1 && seg[0].p.length >= mp.length - 2 && polyLen(seg[0].p) > 6) hach.push(simplify(smoothAvg(seg[0].p, 2), 0.35));
  }
  log('hachures', hach.length);
}

// ---------------------------------------------------------------- field parcels
const parcel = new Int32Array(N).fill(-1);
const pvar = new Float32Array(N);
{
  const ang = (-15 * Math.PI) / 180, ca = Math.cos(ang), sa = Math.sin(ang);
  for (let Y = 0; Y < PH; Y++) for (let X = 0; X < PW; X++) {
    const i = Y * PW + X; if (L2[i] !== C.FIELD) continue;
    const wx = X * VIEW.PX, wy = Y * VIEW.PX;
    const u = wx * ca + wy * sa, v = -wx * sa + wy * ca;
    const vw = v + (fbm(wx / 160, wy / 160) - 0.5) * 30;
    const row = Math.floor(vw / 30);
    const uw = u + (fbm(wx / 120 + 9, wy / 120) - 0.5) * 40 + row * 37;
    const col = Math.floor(uw / (58 + ((row * 7919) % 5) * 7));
    const id = ((row * 73856093) ^ (col * 19349663)) & 0x7fffffff;
    parcel[i] = id; pvar[i] = (id % 1000) / 1000;
  }
}
const parcelCrack = (i, j) => parcel[i] >= 0 && parcel[j] >= 0 && parcel[i] !== parcel[j];
const parcelRaw = traceCracks(PW, PH, (x, y) => parcelCrack(y * PW + x, y * PW + x + 1), (x, y) => parcelCrack(y * PW + x, (y + 1) * PW + x));
for (const r of parcelRaw) { let p = r.map((v) => v * VIEW.PX); if (polyLen(p) < 8) continue; p = chaikin(simplify(smoothAvg(p, 3), 1.2), 2); lines.push({ c: 'parcel', p }); }
log('parcels');

// ---------------------------------------------------------------- instances
const rand = (() => { let s = 987654; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();
const labAt = (wx, wy) => { const X = Math.floor(wx / VIEW.PX), Y = Math.floor(wy / VIEW.PX); if (X < 0 || Y < 0 || X >= PW || Y >= PH) return 0; return L2[Y * PW + X]; };
const elAt = (wx, wy) => { const X = Math.floor(wx / VIEW.PX), Y = Math.floor(wy / VIEW.PX); if (X < 0 || Y < 0 || X >= PW || Y >= PH) return 0; return pr.el[Y * PW + X]; };
const places = JSON.parse(fs.readFileSync('public/data/places.geojson')).features;
const houses = [], placeOut = [];
const occupied = []; // [x,y,r]
for (const f of places) {
  const p = f.properties; const [lng, lat] = f.geometry.coordinates;
  const [mx, my] = lngLatToPx(lng, lat);
  const h = bilinear(e, W, H, mx, my); const [wx, wy] = toWorld(mx, my, h);
  const desc = (p.description || '').split(/(?<=\.)\s/)[0];
  placeOut.push({ n: p.name, x: Math.round(wx), y: Math.round(wy), a: p.altitude ?? Math.round(h / 5) * 5, p: p.priority, d: desc, k: p.kind });
  const nH = p.kind === 'town' ? 9 : p.priority >= 3 ? 6 : p.priority === 2 ? 3 : p.kind === 'neighbourhood' ? 1 : p.kind === 'isolated_dwelling' ? 1 : 1 + (rand() < 0.5 ? 1 : 0);
  const s = p.kind === 'town' ? 1.25 : p.priority >= 3 ? 1.15 : p.priority === 2 ? 1.05 : 0.95;
  const church = p.priority >= 2 || (p.kind === 'hamlet' && rand() < 0.22);
  const spots = [];
  if (church) spots.push(['church', 0, -4]);
  for (let k = 0; k < nH; k++) {
    // golden-angle spiral, squashed by the oblique view
    const a = k * 2.39996 + rand() * 0.5, r = (church ? 22 : 4) * s + Math.sqrt(k + 1) * 11 * s + rand() * 4;
    spots.push(['house', Math.cos(a) * r * 1.25, Math.sin(a) * r * 0.62]);
  }
  for (const [kind, dx, dy] of spots) houses.push([kind, wx + dx, wy + dy, s * (kind === 'church' ? 1 : 0.88 + rand() * 0.2), rand(), rand() < 0.5 ? -1 : 1]);
  occupied.push([wx, wy - 10, 22 * s + Math.sqrt(nH) * 13 * s]);
}
const nearOcc = (x, y, pad = 0) => occupied.some(([ox, oy, r]) => (x - ox) ** 2 / 1.3 + (y - oy) ** 2 * 1.6 < (r + pad) ** 2);
const nearRiver = (() => {
  const m = new Uint8Array(N);
  for (const rv of rivers) for (let i = 0; i < rv.p.length; i += 2) { const X = Math.floor(rv.p[i] / VIEW.PX), Y = Math.floor(rv.p[i + 1] / VIEW.PX); const rr = Math.ceil(rv.w[i / 2] / 2 / VIEW.PX) + 3; for (let j = -rr; j <= rr; j++) for (let k = -rr; k <= rr; k++) { const yy = Y + j, xx = X + k; if (yy >= 0 && xx >= 0 && yy < PH && xx < PW) m[yy * PW + xx] = 1; } }
  return (x, y) => m[Math.floor(y / VIEW.PX) * PW + Math.floor(x / VIEW.PX)] === 1;
})();
// trees
const trees = [];
for (let gy = 0, row = 0; gy < WH; gy += 8.5, row++) for (let gx = (row % 2) * 6; gx < WW; gx += 12.5) {
  const x = gx + (rand() - 0.5) * 6, y = gy + (rand() - 0.5) * 4;
  if (labAt(x, y) !== C.FOREST) continue;
  if (labAt(x, y - 14) !== C.FOREST || labAt(x, y + 1) !== C.FOREST) continue;
  if (nearOcc(x, y, 6) || nearRiver(x, y)) continue;
  if (rand() < 0.04) continue;
  const el = elAt(x, y); const s = 0.78 + rand() * 0.3;
  trees.push([el < 1320 && rand() < 0.45 ? 'broad' : 'fir', +x.toFixed(1), +y.toFixed(1), +s.toFixed(2), +rand().toFixed(3)]);
}
// riverside poplars on the plain
for (const rv of rivers) {
  const n = rv.p.length / 2; if (rv.w[0] < 4 && rv.w[n - 1] < 5) continue;
  for (let i = 2; i < n - 2; i += 1) {
    if (rand() > 0.16) continue;
    const [nx, ny] = normalAt(rv.p, i); const side = rand() < 0.5 ? -1 : 1; const off = rv.w[i] / 2 + 7 + rand() * 6;
    const x = rv.p[i * 2] + nx * off * side, y = rv.p[i * 2 + 1] + ny * off * side + 4;
    const lb = labAt(x, y); if (!(lb === C.MEADOW || lb === C.FIELD) || elAt(x, y) > 1400 || nearOcc(x, y, 4) || nearRiver(x, y - 4)) continue;
    trees.push(['broad', +x.toFixed(1), +y.toFixed(1), +(0.7 + rand() * 0.2).toFixed(2), +rand().toFixed(3)]);
  }
}
log('trees', trees.length);
// flowers in low meadows
const doodles = [];
for (let gy = 0; gy < WH; gy += 34) for (let gx = 0; gx < WW; gx += 46) {
  const x = gx + rand() * 40, y = gy + rand() * 28;
  if (labAt(x, y) !== C.MEADOW || elAt(x, y) > 1900 || rand() < 0.45 || nearOcc(x, y, 8) || nearRiver(x, y)) continue;
  if (labAt(x, y - 10) !== C.MEADOW || labAt(x + 8, y) !== C.MEADOW || labAt(x - 8, y) !== C.MEADOW) continue;
  const k = 1 + Math.floor(rand() * 3);
  for (let j = 0; j < k; j++) doodles.push(['flower', +(x + j * 6 + rand() * 3).toFixed(1), +(y + (rand() - 0.5) * 4).toFixed(1), +(0.8 + rand() * 0.3).toFixed(2), +rand().toFixed(3)]);
}
// grass tufts in meadows, boulders on rock
for (let gy = 0, row = 0; gy < WH; gy += 26, row++) for (let gx = (row % 2) * 20; gx < WW; gx += 40) {
  const x = gx + (rand() - 0.5) * 26, y = gy + (rand() - 0.5) * 14; const lb = labAt(x, y);
  if (lb === C.MEADOW) {
    if (rand() < (elAt(x, y) > 1700 ? 0.15 : 0.45) || nearOcc(x, y, 4) || nearRiver(x, y)) continue;
    if (labAt(x - 8, y) !== C.MEADOW || labAt(x + 8, y) !== C.MEADOW || labAt(x, y - 8) !== C.MEADOW) continue;
    doodles.push(['tuft', +x.toFixed(1), +y.toFixed(1), +(0.8 + rand() * 0.4).toFixed(2), +rand().toFixed(3)]);
  } else if (lb === C.ROCK) {
    if (rand() < 0.35 || labAt(x - 8, y) !== C.ROCK || labAt(x + 8, y) !== C.ROCK || labAt(x, y - 8) !== C.ROCK) continue;
    doodles.push(['stone', +x.toFixed(1), +y.toFixed(1), +(0.7 + rand() * 0.6).toFixed(2), +rand().toFixed(3)]);
  }
}
// flocks
const animals = [];
function flock(cx, cy, kind, n, s) {
  for (let k = 0; k < n; k++) {
    const x = cx + (rand() - 0.5) * 48, y = cy + (rand() - 0.5) * 18;
    const lb = labAt(x, y);
    if (lb !== C.MEADOW || labAt(x, y - 10) !== C.MEADOW || nearOcc(x, y, 2) || nearRiver(x, y)) continue;
    if (animals.some((a) => Math.abs(a[1] - x) < 13 * s && Math.abs(a[2] - y) < 8 * s)) continue;
    animals.push([kind, +x.toFixed(1), +y.toFixed(1), s, +rand().toFixed(3), rand() < 0.5 ? -1 : 1]);
  }
}
for (const pl of placeOut) {
  if (rand() < (pl.p >= 2 ? 0.25 : 0.65)) continue;
  for (let tries = 0; tries < 6; tries++) {
    const a = rand() * Math.PI * 2, r = 70 + rand() * 60; const x = pl.x + Math.cos(a) * r, y = pl.y + Math.sin(a) * r * 0.5;
    if (labAt(x, y) === C.MEADOW && !nearOcc(x, y, 10)) { rand() < 0.35 ? flock(x, y, 'cow', 3, 1) : flock(x, y, 'sheep', 6, 1); break; }
  }
}
for (let k = 0; k < 400 && animals.length < 220; k++) { // high pastures
  const x = rand() * WW, y = rand() * WH; const el = elAt(x, y);
  if (labAt(x, y) === C.MEADOW && el > 1700 && el < 2350) flock(x, y, rand() < 0.25 ? 'cow' : 'sheep', 5, 1);
}
log('animals', animals.length, 'houses', houses.length, 'doodles', doodles.length);

// sky: land top line per column, clouds, sun, birds
const landTop = new Float32Array(PW).fill(PH);
for (let X = 0; X < PW; X++) for (let Y = 0; Y < PH; Y++) if (L2[Y * PW + X]) { landTop[X] = Y; break; }
const landTopRaw = Array.from(landTop, (v) => Math.round(v));
// columns without land (page margins) take the horizon of the nearest land column
{ let first = landTop.findIndex((v) => v < PH), last = PW - 1; while (landTop[last] >= PH) last--; for (let X = 0; X < first; X++) landTop[X] = landTop[first]; for (let X = last + 1; X < PW; X++) landTop[X] = landTop[last]; }
const topAt = (wx) => landTop[Math.max(0, Math.min(PW - 1, Math.floor(wx / VIEW.PX)))] * VIEW.PX;
const sky = [];
sky.push(['sun', WW - 300, 190, 1.05, 0.5]);
// towering cumulus behind the mountains (their feet are hidden by the land), and a few small ones
const cloudSpots = [[230, 70, 1.5], [800, 40, 1.8], [1350, 90, 1.4], [1850, 60, 1.9], [2400, 110, 1.6], [2950, 70, 1.8], [3350, 120, 1.3]];
for (const [x, up, s] of cloudSpots) { const yy = Math.min(topAt(x - 60 * s), topAt(x), topAt(x + 60 * s)) + 24 * s; sky.push(['cloud', x, yy, s, rand()]); }
for (const [x, y, s] of [[520, 150, 0.8], [1500, 120, 0.7], [2560, 150, 0.75], [1050, 250, 0.55]]) sky.push(['cloud', x, y, s, rand()]);
for (let k = 0; k < 9; k++) sky.push(['bird', 600 + rand() * 1800, 120 + rand() * 160, 0.9 + rand() * 0.5, 0]);

// ---------------------------------------------------------------- region mask raster
const RID = new Uint8Array(N), SH = new Uint8Array(N), VAR = new Uint8Array(N);
for (let i = 0; i < N; i++) {
  RID[i] = L2[i]; const v = fbm((i % PW) / 60, Math.floor(i / PW) / 60);
  VAR[i] = Math.round(255 * (L2[i] === C.FIELD && parcel[i] >= 0 ? pvar[i] : v));
  if (L2[i]) SH[i] = Math.round(255 * Math.min(1, bilinear(hsB, W, H, pr.mx[i], pr.my[i]) * 1.05));
  else { const X = i % PW, Y = Math.floor(i / PW); SH[i] = Y > landTop[X] ? 0 : Math.max(10, Math.round(255 * Math.max(0, Math.min(1, 1 - (landTop[X] - Y) / 220)))); }
}
const fc = createCanvas(PW, PH), fx = fc.getContext('2d');
function rasterFill(pts, id, shade, vr, onlySky = false) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let i = 0; i < pts.length; i += 2) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]); }
  const X0 = Math.max(0, Math.floor(x0 / VIEW.PX) - 1), Y0 = Math.max(0, Math.floor(y0 / VIEW.PX) - 1), X1 = Math.min(PW, Math.ceil(x1 / VIEW.PX) + 1), Y1 = Math.min(PH, Math.ceil(y1 / VIEW.PX) + 1);
  if (X1 <= X0 || Y1 <= Y0) return;
  fx.clearRect(X0, Y0, X1 - X0, Y1 - Y0);
  fx.fillStyle = '#fff'; fx.beginPath(); INK.pathPts(fx, pts.map((v) => v / VIEW.PX), true); fx.fill();
  const d = fx.getImageData(X0, Y0, X1 - X0, Y1 - Y0).data;
  const cyTop = y0, cyH = Math.max(1, y1 - y0);
  for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
    if (d[((y - Y0) * (X1 - X0) + x - X0) * 4 + 3] < 110) continue;
    const i = y * PW + x; if (onlySky && L2[i]) continue; RID[i] = id; VAR[i] = vr;
    SH[i] = Math.round(255 * (shade === 'v' ? Math.max(0.15, 1 - ((y * VIEW.PX - cyTop) / cyH) * 0.95) : shade));
  }
}
// rivers + streams as water
fx.lineCap = fx.lineJoin = 'round';
{
  const wc = createCanvas(PW, PH), wx = wc.getContext('2d'); wx.lineCap = wx.lineJoin = 'round'; wx.strokeStyle = '#fff';
  for (const rv of rivers) for (let i = 2; i < rv.p.length; i += 2) { wx.lineWidth = rv.w[i / 2] / VIEW.PX; wx.beginPath(); wx.moveTo(rv.p[i - 2] / VIEW.PX, rv.p[i - 1] / VIEW.PX); wx.lineTo(rv.p[i] / VIEW.PX, rv.p[i + 1] / VIEW.PX); wx.stroke(); }
  const d = wx.getImageData(0, 0, PW, PH).data;
  for (let i = 0; i < N; i++) if (d[i * 4 + 3] > 100 && RID[i]) { RID[i] = C.WATER; SH[i] = 200; }
}
const allInst = [...trees, ...houses, ...animals, ...doodles].sort((a, b) => a[2] - b[2]);
for (const inst of [...allInst, ...sky]) {
  const sh = INK.build(inst); const vr = Math.floor(rand() * 255);
  for (const f of sh.fills) rasterFill(f.pts, f.r, inst[0] === 'cloud' ? 'v' : f.shade ?? 0.7, f.r === INK.R.FOREST || f.r === INK.R.BROAD ? Math.floor(inst[4] * 255) : vr, inst[0] === 'cloud');
}
log('fills');

// ---------------------------------------------------------------- barrier raster (lines at paint res)
const bc = createCanvas(PW, PH), bx = bc.getContext('2d');
bx.scale(1 / VIEW.PX, 1 / VIEW.PX); bx.lineCap = bx.lineJoin = 'round'; bx.strokeStyle = '#fff';
const BW = { edge: 4.5, sil: 3.6, reg: 3.6, parcel: 3.0, ridge: 1.4, hach: 0, river: 2.6 };
for (const l of lines) { bx.lineWidth = BW[l.c]; bx.beginPath(); INK.pathPts(bx, l.p, l.closed); bx.stroke(); }
for (const l of ridgeLines) { bx.globalAlpha = 0.5; bx.lineWidth = 3; bx.beginPath(); INK.pathPts(bx, l, false); bx.stroke(); }
bx.globalAlpha = 1;
const riverSides = [];
for (const rv of rivers) {
  const n = rv.p.length / 2; const a = [], b = [];
  for (let i = 0; i < n; i++) { const [nx, ny] = normalAt(rv.p, i); const h = rv.w[i] / 2; a.push(rv.p[i * 2] + nx * h, rv.p[i * 2 + 1] + ny * h); b.push(rv.p[i * 2] - nx * h, rv.p[i * 2 + 1] - ny * h); }
  const A = chaikin(simplify(a, 0.5), 2), B = chaikin(simplify(b, 0.5), 2);
  riverSides.push(A, B);
  for (const q of [A, B]) { bx.lineWidth = 3; bx.beginPath(); INK.pathPts(bx, q, false); bx.stroke(); }
}
for (const inst of allInst) {
  const sh = INK.build(inst);
  bx.globalAlpha = inst[0] === 'fir' || inst[0] === 'broad' ? 0.3 : inst[0] === 'flower' ? 0 : 0.85;
  bx.lineWidth = 2.6; bx.beginPath(); for (const f of sh.fills) INK.pathPts(bx, f.pts, true); bx.stroke();
}
bx.globalAlpha = 1;
for (const inst of sky) { const sh = INK.build(inst); bx.lineWidth = 3; bx.beginPath(); for (const f of sh.fills) INK.pathPts(bx, f.pts, true); bx.stroke(); }
// (cloud outlines behind the land are hidden by the land in the page too; harmless in the barrier)
const bar = bx.getImageData(0, 0, PW, PH).data;
log('barrier');

// ---------------------------------------------------------------- write outputs
{
  const c = createCanvas(PW, PH), x = c.getContext('2d'); const im = x.createImageData(PW, PH);
  for (let i = 0; i < N; i++) { const b = Math.round(bar[i * 4 + 3] / 17); im.data[i * 4] = RID[i] * 16 + Math.min(15, b); im.data[i * 4 + 1] = SH[i]; im.data[i * 4 + 2] = VAR[i]; im.data[i * 4 + 3] = 255; }
  x.putImageData(im, 0, 0);
  const tmp = OUT + '/.mask.png';
  fs.writeFileSync(tmp, c.toBuffer('image/png'));
  execFileSync('cwebp', ['-quiet', '-lossless', '-z', '6', '-exact', tmp, '-o', OUT + '/mask.webp']);
  fs.unlinkSync(tmp);
}
const q = (p) => { const o = new Array(p.length); let px = 0, py = 0; for (let i = 0; i < p.length; i += 2) { const X = Math.round(p[i] * 2), Y = Math.round(p[i + 1] * 2); o[i] = X - px; o[i + 1] = Y - py; px = X; py = Y; } return o; };
const art = {
  W: WW, H: WH, PW, PH, PX: VIEW.PX,
  lines: lines.map((l) => [l.c, l.closed ? 1 : 0, q(l.p)]),
  ridges: ridgeLines.map(q), hach: hach.map(q), rivers: riverSides.map(q),
  inst: allInst, sky,
  places: placeOut,
  landTop: landTopRaw,
  deco: { title: [Math.round(WW * 0.5), Math.round(maxY + 175)], rose: [Math.round(WW - 230), Math.round(maxY + 150)], flip: VIEW.FLIP },
};
fs.writeFileSync(OUT + '/art.json', JSON.stringify(art));
log('art.json', (fs.statSync(OUT + '/art.json').size / 1e6).toFixed(2), 'MB');

if (DBG) {
  const c = createCanvas(WW / 2, WH / 2), x = c.getContext('2d');
  const im = x.createImageData(PW, PH);
  const pal = [[255, 255, 255], [190, 225, 140], [240, 215, 140], [80, 140, 110], [190, 180, 205], [235, 242, 255], [120, 185, 230]];
  for (let i = 0; i < N; i++) { const q = pal[L2[i]] || [255, 0, 255]; im.data.set([q[0], q[1], q[2], 255], i * 4); }
  x.putImageData(im, 0, 0);
  x.scale(0.5, 0.5); x.lineJoin = x.lineCap = 'round'; x.strokeStyle = '#222';
  for (const l of lines) { x.lineWidth = l.c === 'sil' ? 3 : l.c === 'edge' ? 4 : 1.6; x.beginPath(); for (let i = 0; i < l.p.length; i += 2) i ? x.lineTo(l.p[i], l.p[i + 1]) : x.moveTo(l.p[i], l.p[i + 1]); if (l.closed) x.closePath(); x.stroke(); }
  x.lineWidth = 2; for (const l of ridgeLines) { x.beginPath(); INK.pathPts(x, l, false); x.stroke(); }
  x.lineWidth = 1; for (const l of hach) { x.beginPath(); INK.pathPts(x, l, false); x.stroke(); }
  x.lineWidth = 1.4; for (const l of riverSides) { x.beginPath(); INK.pathPts(x, l, false); x.stroke(); }
  x.lineWidth = 1.2; x.strokeStyle = '#222'; for (const inst of [...allInst, ...sky]) INK.inkInstance(x, INK.build(inst), 1.2);
  fs.writeFileSync(DBG + '/lines.png', c.toBuffer('image/png'));
  log('debug written');
}
