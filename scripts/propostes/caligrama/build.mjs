// Cal·ligrama — offline preprocessing.
// Reads the z11 DEM + orthophoto (information only) and produces, in an oblique
// bird's-eye projection (camera to the south, mountains standing up):
//   public/propostes/caligrama/field.webp  (lossless) R = class, G = light, B = line direction
//   public/propostes/caligrama/meta.json   projection, silhouette, places, peaks, rivers, lakes, flocks
// Run from the repo root:  node scripts/propostes/caligrama/build.mjs [debugDir]
import sharp from 'sharp';
import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';

const OUT = 'public/propostes/caligrama/';
const DBG = process.argv[2] || null;
const TX0 = 1032, TY0 = 755, NX = 5, NY = 4, GW = NX * 256, GH = NY * 256;
const Z = 11, WORLD = 256 * 2 ** Z;

const lng2px = (l) => ((l + 180) / 360) * WORLD - TX0 * 256;
const lat2px = (la) => { const s = Math.sin((la * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD - TY0 * 256; };

async function mosaic(layer) {
  const buf = new Uint8Array(GW * GH * 4);
  for (let tx = 0; tx < NX; tx++) for (let ty = 0; ty < NY; ty++) {
    const f = `public/tiles/v2/${layer}/${Z}/${TX0 + tx}/${TY0 + ty}.webp`;
    if (!fs.existsSync(f)) continue;
    const { data, info } = await sharp(f).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const s = (y * info.width + x) * 4, d = ((ty * 256 + y) * GW + tx * 256 + x) * 4;
      buf[d] = data[s]; buf[d + 1] = data[s + 1]; buf[d + 2] = data[s + 2]; buf[d + 3] = data[s + 3];
    }
  }
  return buf;
}
const N = GW * GH;
const idx = (x, y) => y * GW + x;

async function dbg(name, w, h, fn) {
  if (!DBG) return;
  const b = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, bl] = fn(x, y); const i = (y * w + x) * 3; b[i] = r; b[i + 1] = g; b[i + 2] = bl; }
  await sharp(b, { raw: { width: w, height: h, channels: 3 } }).png().toFile(DBG + '/' + name + '.png');
}

// ---------------------------------------------------------------- inputs
const demB = await mosaic('dem'), insB = await mosaic('inset'), orB = await mosaic('imagery');
const elev = new Float32Array(N), inside = new Uint8Array(N);
for (let i = 0; i < N; i++) {
  const h = demB[i * 4] * 256 + demB[i * 4 + 1] + demB[i * 4 + 2] / 256 - 32768;
  elev[i] = h;
  const hi = insB[i * 4] * 256 + insB[i * 4 + 1] + insB[i * 4 + 2] / 256 - 32768;
  inside[i] = hi > 100 ? 1 : 0;
}
// a slightly wider "has terrain" mask (dem is valid 6 px outside the outline)
const terr = new Uint8Array(N);
for (let i = 0; i < N; i++) terr[i] = elev[i] > 100 ? 1 : 0;

// side mask (alta = IGN imagery, baixa = ICGC imagery) by rasterising municipalities
const muni = JSON.parse(fs.readFileSync('public/data/municipalities.geojson', 'utf8'));
const sc = createCanvas(GW, GH), sx = sc.getContext('2d');
for (const f of muni.features) {
  sx.fillStyle = f.properties.sector === 'alta' ? '#ff0000' : '#00ff00';
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  sx.beginPath();
  for (const p of polys) for (const ring of p) { ring.forEach(([l, la], k) => (k ? sx.lineTo(lng2px(l), lat2px(la)) : sx.moveTo(lng2px(l), lat2px(la)))); sx.closePath(); }
  sx.fill('evenodd');
}
const sideImg = sx.getImageData(0, 0, GW, GH).data;
const side = new Uint8Array(N); // 1 = alta (north, IGN), 2 = baixa
for (let i = 0; i < N; i++) side[i] = sideImg[i * 4] > 128 ? 1 : sideImg[i * 4 + 1] > 128 ? 2 : 0;
// fill unknown side by nearest known (simple dilation passes)
for (let pass = 0; pass < 12; pass++) for (let y = 1; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) {
  const i = idx(x, y); if (side[i]) continue;
  const n = side[i - 1] || side[i + 1] || side[i - GW] || side[i + GW]; if (n) side[i] = n;
}

// ---------------------------------------------------------------- terrain derivatives
function blur(src, r) {
  const tmp = new Float32Array(N), out = new Float32Array(N);
  for (let y = 0; y < GH; y++) { let acc = 0, n = 0; const row = y * GW;
    for (let x = -r; x < GW; x++) { if (x + r < GW) { acc += src[row + x + r]; n++; } if (x - r - 1 >= 0) { acc -= src[row + x - r - 1]; n--; } if (x >= 0) tmp[row + x] = acc / n; } }
  for (let x = 0; x < GW; x++) { let acc = 0, n = 0;
    for (let y = -r; y < GH; y++) { if (y + r < GH) { acc += tmp[(y + r) * GW + x]; n++; } if (y - r - 1 >= 0) { acc -= tmp[(y - r - 1) * GW + x]; n--; } if (y >= 0) out[y * GW + x] = acc / n; } }
  return out;
}
// extend terrain outward so blurs near the edge don't sink to 0
const elevX = Float32Array.from(elev);
{ const known = Uint8Array.from(terr);
  for (let pass = 0; pass < 40; pass++) { let changed = 0;
    for (let y = 1; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) { const i = idx(x, y); if (known[i]) continue;
      let s = 0, n = 0; for (const j of [i - 1, i + 1, i - GW, i + GW]) if (known[j] === 1) { s += elevX[j]; n++; }
      if (n) { elevX[i] = s / n; known[i] = 2; changed++; } }
    for (let i = 0; i < N; i++) if (known[i] === 2) known[i] = 1;
    if (!changed) break; }
  for (let i = 0; i < N; i++) if (!known[i]) elevX[i] = 1100; }
const e1 = blur(blur(elevX, 1), 1);
const e4 = blur(blur(blur(elevX, 4), 4), 4);
const MPP = 56.4; // metres per DEM pixel at this latitude
const slope = new Float32Array(N), light = new Float32Array(N), gxA = new Float32Array(N), gyA = new Float32Array(N);
const SUN = (() => { const v = [-0.72, 0.18, 0.62]; const l = Math.hypot(...v); return v.map((c) => c / l); })();
for (let y = 1; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) {
  const i = idx(x, y);
  const gx = (e1[i + 1] - e1[i - 1]) / (2 * MPP), gy = (e1[i + GW] - e1[i - GW]) / (2 * MPP);
  slope[i] = Math.atan(Math.hypot(gx, gy)) * 180 / Math.PI;
  const nl = Math.hypot(gx, gy, 1), nx = -gx / nl, ny = -gy / nl, nz = 1 / nl;
  light[i] = Math.max(0, nx * SUN[0] + ny * SUN[1] + nz * SUN[2]);
  gxA[i] = (e4[i + 1] - e4[i - 1]) / (2 * MPP); gyA[i] = (e4[i + GW] - e4[i - GW]) / (2 * MPP);
}

// ---------------------------------------------------------------- landcover from the orthophoto (information only)
const lum = new Float32Array(N), grn = new Float32Array(N);
for (let i = 0; i < N; i++) { const r = orB[i * 4], g = orB[i * 4 + 1], b = orB[i * 4 + 2]; lum[i] = 0.3 * r + 0.55 * g + 0.15 * b; grn[i] = g - (r + b) / 2; }
const lumS = blur(lum, 1), grnS = blur(grn, 1);
function pct(arr, mask, p) { const v = []; for (let i = 0; i < N; i++) if (mask(i)) v.push(arr[i]); v.sort((a, b) => a - b); return v[Math.floor(p * (v.length - 1))]; }
const stats = {};
for (const s of [1, 2]) {
  const m = (i) => inside[i] && side[i] === s && elev[i] < 2300;
  stats[s] = { l10: pct(lumS, m, 0.08), l50: pct(lumS, m, 0.5), l90: pct(lumS, m, 0.92) };
}
console.log('lum stats', stats);
const lumN = new Float32Array(N);
for (let i = 0; i < N; i++) { const st = stats[side[i] || 2]; lumN[i] = (lumS[i] - st.l10) / (st.l90 - st.l10); }

// classes
const C = { NONE: 0, EDGE: 1, WATER: 2, MEADOW: 3, FOREST: 4, ALPINE: 5, ROCK: 6, SNOW: 7, SCRUB: 8, FIELD: 16 };
const ground = new Uint8Array(N);
const forestScore = new Float32Array(N);
for (let i = 0; i < N; i++) {
  if (!terr[i]) continue;
  const h = elev[i];
  let f = (0.42 - lumN[i]) * 3; // dark = forest
  if (h > 2250) f -= (h - 2250) / 150;
  forestScore[i] = f;
}
const fS = blur(forestScore, 1);
for (let i = 0; i < N; i++) {
  if (!terr[i]) { ground[i] = C.NONE; continue; }
  const h = elev[i], s = slope[i];
  let c;
  if (fS[i] > 0.05 && h < 2350) c = C.FOREST;
  else if (h > 2780 || (h > 2620 && light[i] < 0.62)) c = C.SNOW;
  else if (h > 2400 || (s > 34 && h > 1900) || (lumN[i] > 1.05 && h > 2150)) c = C.ROCK;
  else if (h > 2120) c = C.ALPINE;
  else if (h > 1700 && lumN[i] > 0.7) c = C.SCRUB;
  else c = C.MEADOW;
  ground[i] = c;
}
// clean the classes: majority filter, then dissolve small patches (they would only punch holes in the text)
function majority(src, r) {
  const out = Uint8Array.from(src); const cnt = new Int32Array(32);
  for (let y = r; y < GH - r; y++) for (let x = r; x < GW - r; x++) { const i = idx(x, y); if (!terr[i]) continue;
    cnt.fill(0); let best = src[i], bc = 0;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const c = src[i + dy * GW + dx]; if (!c) continue; const k = ++cnt[c]; if (k > bc) { bc = k; best = c; } }
    out[i] = best; }
  return out;
}
{ let g2 = majority(ground, 2); g2 = majority(g2, 1); ground.set(g2); }
function dissolve(minSize) {
  const lab = new Int32Array(N).fill(-1); let nl = 0;
  for (let i = 0; i < N; i++) {
    if (lab[i] >= 0 || !terr[i]) continue;
    const c = ground[i]; const st = [i]; const comp = []; lab[i] = nl;
    while (st.length) { const q = st.pop(); comp.push(q); for (const d of [-1, 1, -GW, GW]) { const j = q + d; if (j < 0 || j >= N || lab[j] >= 0 || !terr[j] || ground[j] !== c) continue; lab[j] = nl; st.push(j); } }
    if (comp.length < minSize) { // take the most common neighbour class
      const cnt = {}; for (const q of comp) for (const d of [-1, 1, -GW, GW]) { const j = q + d; if (j >= 0 && j < N && terr[j] && ground[j] !== c) cnt[ground[j]] = (cnt[ground[j]] || 0) + 1; }
      let best = c, bc = 0; for (const k in cnt) if (cnt[k] > bc) { bc = cnt[k]; best = +k; }
      for (const q of comp) ground[q] = best;
    }
    nl++;
  }
}
dissolve(45); dissolve(45);
// lakes: dark, flat, high or known
const lakes = [];
for (let i = 0; i < N; i++) {
  if (!terr[i]) continue;
  const r = orB[i * 4], g = orB[i * 4 + 1], b = orB[i * 4 + 2];
  if (slope[i] < 4 && elev[i] > 1550 && lumS[i] < 45 && b >= r - 4) ground[i] = C.WATER;
}

// ---------------------------------------------------------------- flow accumulation (priority flood)
const filled = Float32Array.from(e1);
const dirTo = new Int32Array(N).fill(-1);
{
  const done = new Uint8Array(N);
  // binary heap
  const hk = [], hv = [];
  const push = (k, v) => { hk.push(k); hv.push(v); let c = hk.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (hv[p] <= hv[c]) break; [hk[p], hk[c]] = [hk[c], hk[p]]; [hv[p], hv[c]] = [hv[c], hv[p]]; c = p; } };
  const pop = () => { const k = hk[0]; const lk = hk.pop(), lv = hv.pop(); if (hk.length) { hk[0] = lk; hv[0] = lv; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < hk.length && hv[l] < hv[m]) m = l; if (r < hk.length && hv[r] < hv[m]) m = r; if (m === c) break; [hk[m], hk[c]] = [hk[c], hk[m]]; [hv[m], hv[c]] = [hv[c], hv[m]]; c = m; } } return k; };
  for (let y = 1; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) { const i = idx(x, y); if (!inside[i]) continue;
    if (!inside[i - 1] || !inside[i + 1] || !inside[i - GW] || !inside[i + GW]) { done[i] = 1; push(i, filled[i]); } }
  const nb = [-1, 1, -GW, GW, -GW - 1, -GW + 1, GW - 1, GW + 1];
  while (hk.length) {
    const i = pop();
    for (const d of nb) { const j = i + d; if (j < 0 || j >= N || done[j] || !inside[j]) continue;
      done[j] = 1; if (filled[j] <= filled[i]) filled[j] = filled[i] + 0.001; dirTo[j] = i; push(j, filled[j]); }
  }
}
const order = [];
for (let i = 0; i < N; i++) if (inside[i]) order.push(i);
order.sort((a, b) => filled[b] - filled[a]);
const acc = new Float32Array(N);
for (const i of order) { acc[i] += 1; if (dirTo[i] >= 0) acc[dirTo[i]] += acc[i]; }
// main outlet = inside cell with no downstream and max accumulation
let outlet = -1; for (const i of order) if (dirTo[i] < 0 && (outlet < 0 || acc[i] > acc[outlet])) outlet = i;
console.log('outlet', outlet % GW, Math.floor(outlet / GW), acc[outlet]);
// upstream lists
const ups = new Map();
for (const i of order) { const j = dirTo[i]; if (j >= 0) { if (!ups.has(j)) ups.set(j, []); ups.get(j).push(i); } }
function traceUp(start, minAcc) {
  const path = [start]; let c = start;
  for (;;) { const u = ups.get(c); if (!u) break; let best = -1; for (const k of u) if (best < 0 || acc[k] > acc[best]) best = k; if (best < 0 || acc[best] < minAcc) break; path.push(best); c = best; }
  return path; // downstream -> upstream
}
const segre = traceUp(outlet, 40).reverse(); // upstream -> downstream
const onMain = new Set(segre);
// tributaries: confluences on the Segre with a big side branch
const tribs = [];
const claimed = new Set(segre);
function addTribs(stem, minAcc, depth) {
  for (const c of stem) { const u = ups.get(c); if (!u) continue;
    for (const k of u) { if (claimed.has(k) || acc[k] < minAcc) continue;
      const p = traceUp(k, 25); p.forEach((q) => claimed.add(q)); const pr = [c, ...p].reverse(); if (pr.length > 25) { tribs.push({ path: pr, acc: acc[k], depth }); if (depth < 1) addTribs(p, minAcc * 1.6, depth + 1); } } }
}
addTribs(segre, 2600, 0);
tribs.sort((a, b) => b.acc - a.acc);
console.log('segre len', segre.length, 'tribs', tribs.length, tribs.slice(0, 12).map((t) => Math.round(t.acc)));

// ---------------------------------------------------------------- fields on the plain
// The cultivated plain: low, gentle, not forest. Parcels: a brick grid rotated along the valley axis.
const AX = (-32 * Math.PI) / 180; // valley axis (screen-ish: from NE to SW)
const ca = Math.cos(AX), sa = Math.sin(AX);
const CROPS = 7;
function hash(a, b) { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
const parcelOf = new Int32Array(N).fill(-1), parcelAng = new Float32Array(N);
const plainLimit = (i) => (side[i] === 1 ? 1290 : 1250);
for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
  const i = idx(x, y); if (!inside[i]) continue;
  const g = ground[i];
  if (g !== C.MEADOW && g !== C.SCRUB) continue;
  if (elev[i] > plainLimit(i) || slope[i] > 7.5) continue;
  // rotated coords, cells ~ 4.2 x 2.6 px (~240 x 150 m)
  const ru = x * ca - y * sa, rv = x * sa + y * ca;
  const rowH = 13, row = Math.floor(rv / rowH);
  const colW = 17 + 15 * hash(row, 7), off = hash(row, 3) * colW;
  const col = Math.floor((ru + off) / colW);
  const id = (row & 0xffff) * 65536 + (col & 0xffff);
  const fu = (ru + off) / colW - col, fv = rv / rowH - row;
  const edge = fu * colW < 0.55 || fv * rowH < 0.55;
  const hsh = hash(row * 31 + 5, col * 17 + 11);
  let crop = Math.floor(hsh * CROPS);
  parcelOf[i] = edge ? -2 : crop;
  { const hh = hash(col, row); parcelAng[i] = (hh < 0.45 ? AX : hh < 0.85 ? 0 : AX + Math.PI / 2) + (hash(row, col * 3) - 0.5) * 0.12; }
}

// ---------------------------------------------------------------- projection to the world raster
const U0 = 236, U1 = 1124, V0 = 112, V1 = 812;
const R = 1.5, CY = 0.62, HK = 1.9, HREF = 1000;
const W = Math.round((U1 - U0) * R);
const projY = (v, h) => R * ((v - V0) * CY - ((h - HREF) / MPP) * HK);
// find min Y to offset
let minY = 1e9, maxY = -1e9;
for (let v = V0; v <= V1; v++) for (let u = U0; u <= U1; u++) { const i = idx(u, v); if (!inside[i]) continue; const y = projY(v, elev[i]); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
const OFFY = -minY + 4;
const H = Math.ceil(maxY + OFFY + 6);
console.log('world', W, H);
function bil(arr, u, v) { const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0, i = idx(x0, y0);
  return arr[i] * (1 - fx) * (1 - fy) + arr[i + 1] * fx * (1 - fy) + arr[i + GW] * (1 - fx) * fy + arr[i + GW + 1] * fx * fy; }
const cls = new Uint8Array(W * H), lit = new Uint8Array(W * H), dir = new Uint8Array(W * H);
const gu = new Float32Array(W * H).fill(-1), gv = new Float32Array(W * H).fill(-1);
const silhouette = new Float32Array(W).fill(H);
for (let x = 0; x < W; x++) {
  const u = U0 + (x + 0.5) / R;
  let ymin = H; let vPrev = V1 + 10; let wasIn = false;
  for (let v = V1; v >= V0; v -= 0.15) {
    const i = idx(Math.round(u), Math.round(v));
    if (!inside[i]) { wasIn = false; continue; }
    const h = bil(elevX, u, v);
    const y = projY(v, h) + OFFY;
    const entering = !wasIn; wasIn = true;
    if (entering) { if (y < ymin) { const y0 = Math.max(0, Math.ceil(y)), y1 = Math.min(H, Math.ceil(Math.min(ymin, y + 1.2))); for (let yy = y0; yy < y1; yy++) { const k = yy * W + x; gu[k] = u; gv[k] = v; } ymin = y; vPrev = v; } continue; }
    if (y < ymin) {
      const y0 = Math.max(0, Math.ceil(y)), y1 = Math.min(H, Math.ceil(ymin));
      const jump = vPrev - v > 2.2 && ymin < H;
      for (let yy = y0; yy < y1; yy++) { const k = yy * W + x; gu[k] = u; gv[k] = v; if (jump && yy >= y1 - 2) cls[k] = C.EDGE; }
      ymin = y; vPrev = v;
    } else if (y - ymin < 0.6) vPrev = v;
  }
  silhouette[x] = ymin;
}
// fill classes
const angOf = (a) => { let t = a % Math.PI; if (t < 0) t += Math.PI; return Math.round((t / Math.PI) * 255) & 255; };
for (let k = 0; k < W * H; k++) {
  if (gu[k] < 0) continue;
  const u = gu[k], v = gv[k], i = idx(Math.round(u), Math.round(v));
  if (!inside[i]) continue;
  const L = bil(light, u, v);
  lit[k] = Math.max(1, Math.min(255, Math.round(L * 255)));
  if (cls[k] === C.EDGE) continue;
  let c = ground[i];
  const p = parcelOf[i];
  if (p === -2) c = C.EDGE;
  else if (p >= 0) c = C.FIELD + p;
  cls[k] = c;
  // direction: contour on the ground projected; flat areas fall back to horizontal
  let a;
  if (p >= 0) { const t = parcelAng[i]; a = Math.atan2(Math.sin(t) * CY, Math.cos(t)); }
  else if (c === C.WATER) a = 0;
  else {
    const gx = bil(gxA, u, v), gy = bil(gyA, u, v); const m = Math.hypot(gx, gy);
    // contour tangent on ground: (-gy, gx); projected: (tu, tv*CY) (no height change along a contour)
    let tu = -gy, tv = gx; if (tu < 0) { tu = -tu; tv = -tv; }
    const w = Math.min(1, m / 0.06);
    tu = tu / (m || 1) * w + (1 - w); tv = tv / (m || 1) * w;
    a = Math.atan2(tv * CY, tu);
  }
  dir[k] = angOf(a);
}
// smooth the line-direction field in doubled-angle space over the natural classes (not the parcels)
{
  const nat = (c) => c >= 2 && c < 16 && c !== C.EDGE;
  let cx2 = new Float32Array(W * H), sy2 = new Float32Array(W * H);
  for (let k = 0; k < W * H; k++) { if (!nat(cls[k])) continue; const a = (dir[k] / 255) * Math.PI; cx2[k] = Math.cos(2 * a); sy2[k] = Math.sin(2 * a); }
  const R2 = 3;
  for (let pass = 0; pass < 3; pass++) {
    for (const [arr] of [[cx2], [sy2]]) {
      const tmp = new Float32Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = y * W + x; if (!nat(cls[k])) continue; let a = 0, n = 0; for (let d = -R2; d <= R2; d++) { const xx = x + d; if (xx < 0 || xx >= W) continue; const j = k + d; if (!nat(cls[j])) continue; a += arr[j]; n++; } tmp[k] = a / n; }
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = y * W + x; if (!nat(cls[k])) continue; let a = 0, n = 0; for (let d = -R2; d <= R2; d++) { const yy = y + d; if (yy < 0 || yy >= H) continue; const j = k + d * W; if (!nat(cls[j])) continue; a += tmp[j]; n++; } arr[k] = a / n; }
    }
  }
  for (let k = 0; k < W * H; k++) { if (!nat(cls[k])) continue; let a = Math.atan2(sy2[k], cx2[k]) / 2; dir[k] = angOf(a); }
}
// clean: classes with isolated single pixels -> majority (light pass)
const field = Buffer.alloc(W * H * 3);
for (let k = 0; k < W * H; k++) { field[k * 3] = cls[k]; field[k * 3 + 1] = lit[k]; field[k * 3 + 2] = dir[k]; }
await sharp(field, { raw: { width: W, height: H, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(OUT + 'field.webp');

// ---------------------------------------------------------------- vector features in world coordinates
const toWorld = (u, v) => { const h = bil(elevX, u, v); return [ (u - U0) * R, projY(v, h) + OFFY ]; };
function smoothPath(cells, step, iters = 6) {
  let pts = cells.map((i) => [i % GW + 0.5, Math.floor(i / GW) + 0.5]);
  for (let it = 0; it < iters; it++) pts = pts.map((p, k) => (k === 0 || k === pts.length - 1 ? p : [(pts[k - 1][0] + 2 * p[0] + pts[k + 1][0]) / 4, (pts[k - 1][1] + 2 * p[1] + pts[k + 1][1]) / 4]));
  const w = pts.map(([u, v]) => toWorld(u, v));
  // resample
  const out = [w[0]]; let acc = 0;
  for (let k = 1; k < w.length; k++) { const d = Math.hypot(w[k][0] - w[k - 1][0], w[k][1] - w[k - 1][1]); acc += d; if (acc >= step) { out.push(w[k]); acc = 0; } }
  out.push(w[w.length - 1]);
  return out.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
}
const rivers = [{ name: 'Segre', main: true, pts: smoothPath(segre, 3, 160) }];
for (const t of tribs.slice(0, 26)) rivers.push({ main: false, acc: Math.round(t.acc), pts: smoothPath(t.path, 3, 50) });

const places = JSON.parse(fs.readFileSync('public/data/places.geojson', 'utf8')).features.map((f) => {
  const [l, la] = f.geometry.coordinates; const u = lng2px(l), v = lat2px(la);
  const [x, y] = toWorld(u, v); const p = f.properties;
  const i = idx(Math.round(u), Math.round(v));
  return { name: p.name, kind: p.kind, pr: p.priority, alt: p.altitude ?? Math.round(elev[i] / 5) * 5, altKnown: p.altitude != null, desc: p.description, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, sector: p.sector };
});

// peaks: approximate positions snapped to the local DEM maximum
const PEAKS = [
  ['Carlit', 42.5708, 1.9315, 2921], ['Puigmal', 42.3833, 2.1167, 2913], ['Puigpedrós', 42.4878, 1.7619, 2914],
  ['Tossa Plana de Lles', 42.4746, 1.6775, 2916], ['Cambra d\'Ase', 42.4513, 2.1313, 2750], ['Tosa d\'Alp', 42.3218, 1.8876, 2536],
  ['Puigllançada', 42.3144, 1.8494, 0], ['Comabona', 42.2908, 1.7469, 0], ['Moixeró', 42.3080, 1.7880, 0],
];
const peaks = [];
for (const [name, la, l, alt] of PEAKS) {
  let u = lng2px(l), v = lat2px(la); let best = -1, bh = -1;
  for (let dy = -8; dy <= 8; dy++) for (let dx = -8; dx <= 8; dx++) { const x = Math.round(u + dx), y = Math.round(v + dy); if (x < 0 || y < 0 || x >= GW || y >= GH) continue; const i = idx(x, y); if (!inside[i]) continue; if (dx * dx + dy * dy > 64) continue; if (elev[i] > bh) { bh = elev[i]; best = i; } }
  if (best < 0) { console.log('peak out', name); continue; }
  const [x, y] = toWorld(best % GW, Math.floor(best / GW));
  peaks.push({ name, alt, h: Math.round(bh), x: Math.round(x), y: Math.round(y) });
}
console.log(peaks.map((p) => `${p.name} ${p.alt}/${p.h}`).join(', '));

{ const cand = [];
  for (let y = 3; y < GH - 3; y++) for (let x = 3; x < GW - 3; x++) { const i = idx(x, y); if (!inside[i] || elev[i] < 2200) continue; let mx = true;
    for (let dy = -12; dy <= 12 && mx; dy++) for (let dx = -12; dx <= 12; dx++) { const j = idx(Math.min(GW - 1, Math.max(0, x + dx)), Math.min(GH - 1, Math.max(0, y + dy))); if (elev[j] > elev[i]) { mx = false; break; } }
    if (mx) cand.push([elev[i], x, y]); }
  cand.sort((a, b) => b[0] - a[0]);
  const px2lng = (x) => ((x + TX0 * 256) / WORLD) * 360 - 180; const px2lat = (y) => { const n = Math.PI - (2 * Math.PI * (y + TY0 * 256)) / WORLD; return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))); };
  console.log('local maxima:'); for (const [h, x, y] of cand.slice(0, 40)) console.log(Math.round(h), px2lat(y).toFixed(4), px2lng(x).toFixed(4)); }
// lakes: connected water components
const seen = new Uint8Array(N);
for (let i = 0; i < N; i++) {
  if (ground[i] !== C.WATER || seen[i]) continue;
  const st = [i]; seen[i] = 1; let n = 0, su = 0, sv = 0;
  while (st.length) { const c = st.pop(); n++; su += c % GW; sv += Math.floor(c / GW); for (const d of [-1, 1, -GW, GW]) { const j = c + d; if (ground[j] === C.WATER && !seen[j]) { seen[j] = 1; st.push(j); } } }
  if (n >= 4) { const [x, y] = toWorld(su / n, sv / n); lakes.push({ x: Math.round(x), y: Math.round(y), n }); }
}
// Estany de Puigcerdà (too small for z11)
{ const [x, y] = toWorld(lng2px(1.9262), lat2px(42.4355)); lakes.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, n: 3, name: 'Estany de Puigcerdà', small: true }); }
console.log('lakes', lakes.length);

// flocks: gentle meadows / alpine pastures, spread out
const flocks = [];
{ const cand = [];
  for (let v = V0; v < V1; v += 3) for (let u = U0; u < U1; u += 3) { const i = idx(u, v); if (!inside[i]) continue;
    const g = ground[i]; if (parcelOf[i] !== -1) continue;
    if ((g === C.ALPINE || g === C.MEADOW || g === C.SCRUB) && slope[i] < 16 && elev[i] > 1350) cand.push([u, v, hash(u, v), g]); }
  cand.sort((a, b) => a[2] - b[2]);
  for (const [u, v, , g] of cand) { const [x, y] = toWorld(u, v);
    if (flocks.some((f) => Math.hypot(f.x - x, f.y - y) < 80)) continue;
    flocks.push({ x: Math.round(x), y: Math.round(y), kind: g === C.ALPINE ? 'ovelles' : (hash(v, u) < 0.5 ? 'vaques' : 'ovelles') });
    if (flocks.length >= 22) break; }
}
const sil = Array.from(silhouette, (s) => Math.round(s * 10) / 10);
const meta = { W, H, R, CY, HK, U0, V0, OFFY: Math.round(OFFY * 100) / 100, HREF, MPP, classes: C, crops: CROPS, silhouette: sil, places, peaks, rivers, lakes, flocks };
fs.writeFileSync(OUT + 'meta.json', JSON.stringify(meta));
console.log('meta bytes', fs.statSync(OUT + 'meta.json').size, 'field bytes', fs.statSync(OUT + 'field.webp').size);

// ---------------------------------------------------------------- debug views
const PAL = { 0: [250, 247, 240], 1: [255, 255, 255], 2: [60, 120, 210], 3: [110, 180, 80], 4: [30, 85, 70], 5: [190, 200, 100], 6: [150, 130, 120], 7: [220, 230, 250], 8: [140, 150, 80] };
const CP = [[220, 180, 60], [200, 190, 110], [100, 170, 80], [120, 130, 60], [210, 170, 90], [140, 190, 90], [190, 150, 110]];
await dbg('world', W, H, (x, y) => { const k = y * W + x, c = cls[k]; let col = c >= 16 ? CP[c - 16] : PAL[c] || [255, 0, 255]; const l = lit[k] / 255; return c > 1 ? col.map((v) => Math.min(255, v * (0.5 + 0.7 * l))) : col; });
await dbg('ground', GW, GH, (x, y) => { const i = idx(x, y); if (onMain.has(i)) return [0, 0, 255]; if (claimed.has(i) && acc[i] > 300) return [80, 140, 255]; const c = ground[i]; const p = parcelOf[i]; return p >= 0 ? CP[p] : p === -2 ? [255, 255, 255] : PAL[c] || [255, 0, 255]; });
