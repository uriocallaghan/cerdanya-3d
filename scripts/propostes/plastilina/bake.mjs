// Plastilina — offline bake. Run from the repo root:
//   node scripts/propostes/plastilina/bake.mjs [debugDir]
// Reads the shared DEM / orthophoto / places (as information only) and writes
// public/propostes/plastilina/data/{field.webp,cover.webp,scene.json}.
//   field.webp  (lossless) R,G = smoothed height (m*16, 16 bit), B = signed distance to the
//               rounded territory outline (128 + d*6, texels), A = 255.
//   cover.webp  (lossless) R = forest, G = cultivated plain, B = built-up density.
//   scene.json  grid meta, outline ring, rivers, lakes, tree / flock / bale positions.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const PUB = path.join(ROOT, 'public');
const OUT = path.join(PUB, 'propostes/plastilina/data');
const DBG = process.argv[2] || null;
fs.mkdirSync(OUT, { recursive: true });
if (DBG) fs.mkdirSync(DBG, { recursive: true });

const Z = 11, TX0 = 1032, TY0 = 755, NTX = 5, NTY = 4;
const W = NTX * 256, H = NTY * 256; // z11 mosaic
const STEP = 2; // data texel = 2 z11 px
const lat0 = 42.45;
const MPP = (156543.03392 * Math.cos((lat0 * Math.PI) / 180)) / 2 ** Z; // metres per z11 px
const UNIT = 100; // metres per world unit (horizontal)

// ---------- tiny helpers ----------
let rngS = 1234567;
const rnd = () => ((rngS = (rngS * 1664525 + 1013904223) >>> 0) / 4294967296);
async function mosaic(dir, z, x0, y0, nx, ny) {
  const c = createCanvas(nx * 256, ny * 256), g = c.getContext('2d');
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const f = path.join(PUB, `tiles/v2/${dir}/${z}/${x0 + i}/${y0 + j}.webp`);
    if (!fs.existsSync(f)) continue;
    g.drawImage(await loadImage(fs.readFileSync(f)), i * 256, j * 256);
  }
  return g.getImageData(0, 0, nx * 256, ny * 256).data;
}
function blur(src, w, h, r, passes = 3) { // box blur ×passes ≈ gaussian
  let a = Float32Array.from(src), b = new Float32Array(w * h);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) { let s = 0; const o = y * w;
      for (let x = -r; x <= r; x++) s += a[o + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) { b[o + x] = s / (2 * r + 1); s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)]; } }
    for (let x = 0; x < w; x++) { let s = 0;
      for (let y = -r; y <= r; y++) s += b[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) { a[y * w + x] = s / (2 * r + 1); s += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x]; } }
  }
  return a;
}
function edt(mask, w, h) { // exact-ish euclidean distance (to nearest 0) via two-pass chamfer 3-4 /3
  const d = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) d[i] = mask[i] ? 1e9 : 0;
  const A = 1, B = Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!d[i]) continue; let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + A); if (y > 0) { v = Math.min(v, d[i - w] + A); if (x > 0) v = Math.min(v, d[i - w - 1] + B); if (x < w - 1) v = Math.min(v, d[i - w + 1] + B); } d[i] = v; }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (!d[i]) continue; let v = d[i];
    if (x < w - 1) v = Math.min(v, d[i + 1] + A); if (y < h - 1) { v = Math.min(v, d[i + w] + A); if (x < w - 1) v = Math.min(v, d[i + w + 1] + B); if (x > 0) v = Math.min(v, d[i + w - 1] + B); } d[i] = v; }
  return d;
}
function savePNG(file, w, h, fn) {
  const c = createCanvas(w, h), g = c.getContext('2d'), im = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 4, v = fn(x, y); im.data[o] = v[0]; im.data[o + 1] = v[1]; im.data[o + 2] = v[2]; im.data[o + 3] = 255; }
  g.putImageData(im, 0, 0); fs.writeFileSync(file, c.toBuffer('image/png'));
}

// ---------- load ----------
const demPx = await mosaic('dem', Z, TX0, TY0, NTX, NTY);
const insPx = await mosaic('inset', Z, TX0, TY0, NTX, NTY);
const dem = new Float32Array(W * H), inside = new Uint8Array(W * H);
for (let i = 0; i < W * H; i++) {
  const r = demPx[i * 4], g = demPx[i * 4 + 1], b = demPx[i * 4 + 2];
  dem[i] = r * 256 + g + b / 256 - 32768;
  const ir = insPx[i * 4], ig = insPx[i * 4 + 1], ib = insPx[i * 4 + 2];
  inside[i] = ir * 256 + ig + ib / 256 - 32768 > 100 ? 1 : 0;
}
// ortho z12 mosaic (2x the z11 grid)
const orthoPx = await mosaic('imagery', 12, TX0 * 2, TY0 * 2, NTX * 2, NTY * 2);
const OW = W * 2, OH = H * 2;

// ---------- territory mask -> rounded signed distance (z11 px) ----------
// the inset mask is 3 px inside the outline: grow it back by 3 px, then round it (clay can't hold corners)
const dIn = edt(inside, W, H); // distance to outside, for inside px
const outside = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) outside[i] = inside[i] ? 0 : 1;
const dOut = edt(outside, W, H);
let sd = new Float32Array(W * H);
for (let i = 0; i < W * H; i++) sd[i] = (inside[i] ? dIn[i] - 0.5 : -(dOut[i] - 0.5)) + 3; // + = inside
// rounding: blur the clamped sdf (open/close effect) and re-distance
const sdB = blur(sd.map((v) => Math.max(-12, Math.min(12, v))), W, H, 3, 3);
const in2 = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) in2[i] = sdB[i] > 0 ? 1 : 0;
// keep only the largest connected component
{
  const lab = new Int32Array(W * H).fill(-1); let best = -1, bestN = 0, id = 0; const st = [];
  for (let s = 0; s < W * H; s++) { if (!in2[s] || lab[s] >= 0) continue; let n = 0; st.push(s); lab[s] = id;
    while (st.length) { const i = st.pop(); n++; const x = i % W, y = (i / W) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) if (j >= 0 && in2[j] && lab[j] < 0) { lab[j] = id; st.push(j); } }
    if (n > bestN) { bestN = n; best = id; } id++; }
  for (let i = 0; i < W * H; i++) in2[i] = lab[i] === best ? 1 : 0;
}
{
  const a = edt(in2, W, H), o2 = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) o2[i] = in2[i] ? 0 : 1; const b = edt(o2, W, H);
  for (let i = 0; i < W * H; i++) sd[i] = in2[i] ? a[i] - 0.5 : -(b[i] - 0.5);
}

// crop box (z11 px) around the territory + margin
let bx0 = W, by0 = H, bx1 = 0, by1 = 0;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (sd[y * W + x] > -1) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
const M = 16; bx0 = Math.max(0, bx0 - M) & ~1; by0 = Math.max(0, by0 - M) & ~1; bx1 = Math.min(W - 1, bx1 + M); by1 = Math.min(H - 1, by1 + M);
const GW = Math.floor((bx1 - bx0) / STEP) + 1, GH = Math.floor((by1 - by0) / STEP) + 1;
console.log('crop', bx0, by0, bx1, by1, 'grid', GW, GH, 'MPP', MPP.toFixed(2));

// ---------- height: extrapolate outward, heavy smoothing ----------
const hFill = Float32Array.from(dem);
{ // nearest-inside fill by iterative dilation
  const known = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) known[i] = sd[i] > -4 && dem[i] > 300 ? 1 : 0;
  let frontier = true, it = 0;
  while (frontier && it < 400) { frontier = false; it++; const add = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (known[i]) continue; let s = 0, n = 0;
      if (x > 0 && known[i - 1]) { s += hFill[i - 1]; n++; } if (x < W - 1 && known[i + 1]) { s += hFill[i + 1]; n++; }
      if (y > 0 && known[i - W]) { s += hFill[i - W]; n++; } if (y < H - 1 && known[i + W]) { s += hFill[i + W]; n++; }
      if (n) add.push(i, s / n); }
    for (let k = 0; k < add.length; k += 2) { hFill[add[k]] = add[k + 1]; known[add[k]] = 1; frontier = true; } }
}
const hS = blur(hFill, W, H, 2, 3); // sigma ≈ 2.4 px ≈ 135 m: rounded clay
// gentle extra rounding of the highest crests (clay can't hold sharp ridges)
const hS2 = blur(hFill, W, H, 4, 3);
const hClay = new Float32Array(W * H);
for (let i = 0; i < W * H; i++) { const ridge = Math.max(0, hS[i] - hS2[i]); hClay[i] = hS[i] - ridge * 0.35; }

// ---------- sector raster (alta = France / IGN, baixa = Spain / ICGC) for ortho normalisation ----------
const muni = JSON.parse(fs.readFileSync(path.join(PUB, 'data/municipalities.geojson'), 'utf8'));
const toPx = (lng, lat, z) => { const n = 2 ** z * 256; const x = ((lng + 180) / 360) * n; const s = Math.sin((lat * Math.PI) / 180); const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n; return [x, y]; };
const secC = createCanvas(OW, OH), sg = secC.getContext('2d'); sg.fillStyle = '#000'; sg.fillRect(0, 0, OW, OH);
for (const f of muni.features) {
  sg.fillStyle = f.properties.sector === 'alta' ? '#f00' : '#0f0';
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const poly of polys) { sg.beginPath(); for (const ring of poly) ring.forEach(([lng, lat], k) => { const [x, y] = toPx(lng, lat, 12); k ? sg.lineTo(x - TX0 * 512, y - TY0 * 512) : sg.moveTo(x - TX0 * 512, y - TY0 * 512); }); sg.fill('evenodd'); }
}
const secPx = sg.getImageData(0, 0, OW, OH).data;

// per-sector colour stats -> normalised features
const feat = { r: new Float32Array(OW * OH), g: new Float32Array(OW * OH), b: new Float32Array(OW * OH), ok: new Uint8Array(OW * OH), sec: new Uint8Array(OW * OH) };
const st = [0, 1].map(() => ({ n: 0, r: 0, g: 0, b: 0, rr: 0, gg: 0, bb: 0 }));
for (let i = 0; i < OW * OH; i++) {
  if (orthoPx[i * 4 + 3] < 200) continue; const s = secPx[i * 4] > 128 ? 0 : secPx[i * 4 + 1] > 128 ? 1 : -1; if (s < 0) continue;
  const r = orthoPx[i * 4], g = orthoPx[i * 4 + 1], b = orthoPx[i * 4 + 2];
  feat.ok[i] = 1; feat.sec[i] = s; const S = st[s]; S.n++; S.r += r; S.g += g; S.b += b; S.rr += r * r; S.gg += g * g; S.bb += b * b;
}
for (const S of st) { for (const k of ['r', 'g', 'b']) { S[k] /= S.n; S[k + k] = Math.sqrt(S[k + k] / S.n - S[k] * S[k]); } }
console.log('sector stats', st.map((S) => [S.r, S.g, S.b, S.rr, S.gg, S.bb].map((v) => v.toFixed(1)).join(' ')));
const REF = { r: 110, g: 115, b: 95, rr: 38, gg: 34, bb: 32 };
for (let i = 0; i < OW * OH; i++) { if (!feat.ok[i]) continue; const S = st[feat.sec[i]];
  feat.r[i] = ((orthoPx[i * 4] - S.r) / S.rr) * REF.rr + REF.r; feat.g[i] = ((orthoPx[i * 4 + 1] - S.g) / S.gg) * REF.gg + REF.g; feat.b[i] = ((orthoPx[i * 4 + 2] - S.b) / S.bb) * REF.bb + REF.b; }

// ---------- classify at z12 ----------
const hAt12 = (x, y) => { const X = Math.min(W - 1, x >> 1), Y = Math.min(H - 1, y >> 1); return dem[Y * W + X]; };
const slopeAt = new Float32Array(W * H);
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; const gx = (hS[i + 1] - hS[i - 1]) / (2 * MPP), gy = (hS[i + W] - hS[i - W]) / (2 * MPP); slopeAt[i] = Math.hypot(gx, gy); }
const lum = new Float32Array(OW * OH);
for (let i = 0; i < OW * OH; i++) lum[i] = 0.3 * feat.r[i] + 0.59 * feat.g[i] + 0.11 * feat.b[i];
const lumB = blur(lum, OW, OH, 2, 2); // local mean
const tex = new Float32Array(OW * OH); for (let i = 0; i < OW * OH; i++) tex[i] = Math.abs(lum[i] - lumB[i]);
const texB = blur(tex, OW, OH, 2, 2);
const forest = new Float32Array(OW * OH), field = new Float32Array(OW * OH), urban = new Float32Array(OW * OH), water = new Float32Array(OW * OH), rock = new Float32Array(OW * OH);
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
for (let y = 0; y < OH; y++) for (let x = 0; x < OW; x++) {
  const i = y * OW + x; if (!feat.ok[i]) continue;
  const r = feat.r[i], g = feat.g[i], b = feat.b[i], L = lumB[i];
  const exg = (2 * g - r - b) / (r + g + b + 1);
  const h = hAt12(x, y), sl = slopeAt[Math.min(H - 1, y >> 1) * W + Math.min(W - 1, x >> 1)];
  // forest: dark, green-ish, textured canopy
  forest[i] = sm(106, 84, L) * sm(-0.08, 0.0, exg) * sm(2500, 2250, h);
  // water: dark, bluish, very smooth, flat
  water[i] = sm(72, 52, L) * sm(-0.04, 0.03, (b - g) / (r + g + b + 1) + 0.04) * sm(4.5, 2, texB[i]) * sm(1500, 1700, h);
  // built-up: bright, low green, textured, low altitude
  urban[i] = sm(125, 160, L) * sm(0.02, -0.04, exg) * sm(6, 14, texB[i]) * sm(1800, 1500, h);
  // cultivated plain: flat lowland, not forest
  field[i] = sm(0.12, 0.05, sl) * sm(1450, 1300, h) * (1 - forest[i]);
  rock[i] = sm(0.0, -0.06, exg) * sm(1900, 2300, h);
}
if (DBG) {
  savePNG(path.join(DBG, 'ortho_norm.png'), OW / 2, OH / 2, (x, y) => { const i = (y * 2) * OW + x * 2; return [feat.r[i], feat.g[i], feat.b[i]]; });
  savePNG(path.join(DBG, 'classes.png'), OW / 2, OH / 2, (x, y) => { const i = (y * 2) * OW + x * 2; return [urban[i] * 255 + rock[i] * 120, forest[i] * 200 + field[i] * 120, water[i] * 255 + rock[i] * 120]; });
}

// ---------- write field + cover at the data grid ----------
const field_ = Buffer.alloc(GW * GH * 4), cover = Buffer.alloc(GW * GH * 4);
const hGrid = new Float32Array(GW * GH), sdGrid = new Float32Array(GW * GH);
const avg12 = (arr, cx, cy, r) => { let s = 0, n = 0; for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) { if (x < 0 || y < 0 || x >= OW || y >= OH) continue; s += arr[y * OW + x]; n++; } return n ? s / n : 0; };
for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
  const x = bx0 + gx * STEP, y = by0 + gy * STEP, i = Math.min(H - 1, y) * W + Math.min(W - 1, x), o = (gy * GW + gx) * 4;
  const hq = Math.round(Math.max(0, hClay[i]) * 16); hGrid[gy * GW + gx] = hClay[i]; sdGrid[gy * GW + gx] = sd[i] / STEP;
  field_[o] = hq >> 8; field_[o + 1] = hq & 255; field_[o + 2] = Math.max(0, Math.min(255, Math.round(128 + (sd[i] / STEP) * 6))); field_[o + 3] = 255;
  const cx = x * 2 + 1, cy = y * 2 + 1;
  cover[o] = Math.round(avg12(forest, cx, cy, 2) * 255); cover[o + 1] = Math.round(avg12(field, cx, cy, 2) * 255); cover[o + 2] = Math.round(Math.min(1, avg12(urban, cx, cy, 2) * 1.6) * 255); cover[o + 3] = 255;
}
function writeWebpLossless(file, w, h, buf) {
  const c = createCanvas(w, h), g = c.getContext('2d'), im = g.createImageData(w, h); im.data.set(buf); g.putImageData(im, 0, 0);
  const tmp = file + '.png'; fs.writeFileSync(tmp, c.toBuffer('image/png'));
  execFileSync('cwebp', ['-quiet', '-lossless', '-exact', '-z', '9', tmp, '-o', file]); fs.unlinkSync(tmp);
}
writeWebpLossless(path.join(OUT, 'field.webp'), GW, GH, field_);
// cover: blur a touch so the clay patches are soft blobs
{ const ch = [0, 1, 2].map((c) => blur(Float32Array.from({ length: GW * GH }, (_, k) => cover[k * 4 + c]), GW, GH, 1, 2));
  for (let k = 0; k < GW * GH; k++) for (let c = 0; c < 3; c++) cover[k * 4 + c] = Math.round(ch[c][k]); }
writeWebpLossless(path.join(OUT, 'cover.webp'), GW, GH, cover);

// ---------- world mapping ----------
// world x = (z11px - cx) * MPP/UNIT ; world z = (z11py - cy) * MPP/UNIT  (north = -z)
const cxp = bx0 + ((GW - 1) * STEP) / 2, cyp = by0 + ((GH - 1) * STEP) / 2;
const S = MPP / UNIT;
const toWorld = (px, py) => [+((px - cxp) * S).toFixed(2), +((py - cyp) * S).toFixed(2)];

// outline ring (marching squares on the data-grid sdf, largest ring)
function contour(sdg, w, h) {
  const segs = [];
  const v = (x, y) => sdg[y * w + x];
  const lerp = (x0, y0, x1, y1) => { const a = v(x0, y0), b = v(x1, y1), t = a / (a - b); return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]; };
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const c = (v(x, y) > 0 ? 8 : 0) | (v(x + 1, y) > 0 ? 4 : 0) | (v(x + 1, y + 1) > 0 ? 2 : 0) | (v(x, y + 1) > 0 ? 1 : 0);
    if (c === 0 || c === 15) continue;
    const T = () => lerp(x, y, x + 1, y), R = () => lerp(x + 1, y, x + 1, y + 1), B = () => lerp(x, y + 1, x + 1, y + 1), L = () => lerp(x, y, x, y + 1);
    const tab = { 1: [[L, B]], 2: [[B, R]], 3: [[L, R]], 4: [[T, R]], 5: [[L, T], [B, R]], 6: [[T, B]], 7: [[L, T]], 8: [[L, T]], 9: [[T, B]], 10: [[T, R], [L, B]], 11: [[T, R]], 12: [[L, R]], 13: [[B, R]], 14: [[L, B]] };
    for (const [a, b] of tab[c]) segs.push([a(), b()]);
  }
  const key = (p) => p[0].toFixed(4) + ',' + p[1].toFixed(4);
  const adj = new Map(); segs.forEach((s, k) => { for (const e of [0, 1]) { const kk = key(s[e]); if (!adj.has(kk)) adj.set(kk, []); adj.get(kk).push(k); } });
  const used = new Uint8Array(segs.length); const rings = [];
  for (let s0 = 0; s0 < segs.length; s0++) { if (used[s0]) continue; used[s0] = 1; const ring = [segs[s0][0], segs[s0][1]];
    for (;;) { const last = ring[ring.length - 1]; const cand = (adj.get(key(last)) || []).find((k) => !used[k]); if (cand === undefined) break; used[cand] = 1; const sg2 = segs[cand]; ring.push(key(sg2[0]) === key(last) ? sg2[1] : sg2[0]); }
    rings.push(ring); }
  rings.sort((a, b) => b.length - a.length); return rings[0];
}
const ringG = contour(sdGrid, GW, GH);
// resample uniformly (~1 world unit) & smooth
function resample(ring, step) {
  const pts = ring.map(([gx, gy]) => toWorld(bx0 + gx * STEP, by0 + gy * STEP)); const out = []; let acc = 0;
  out.push(pts[0]);
  for (let i = 1; i < pts.length; i++) { const [ax, az] = pts[i - 1], [bx, bz] = pts[i]; let d = Math.hypot(bx - ax, bz - az), t0 = 0;
    while (acc + d * (1 - t0) >= step) { const need = step - acc; const t = t0 + need / d; out.push([ax + (bx - ax) * t, az + (bz - az) * t]); t0 = t; acc = 0; }
    acc += d * (1 - t0); }
  for (let it = 0; it < 3; it++) { const n = out.length, cp = out.map((p) => p.slice()); for (let i = 0; i < n; i++) { const a = cp[(i - 1 + n) % n], b = cp[(i + 1) % n]; out[i][0] = (a[0] + 2 * cp[i][0] + b[0]) / 4; out[i][1] = (a[1] + 2 * cp[i][1] + b[1]) / 4; } }
  return out.map(([x, z]) => [+x.toFixed(2), +z.toFixed(2)]);
}
const outline = resample(ringG, 1.2);

// ---------- rivers: D8 flow accumulation on the smoothed DEM inside ----------
const fw = W, fh = H; const acc = new Float32Array(fw * fh); const order = [];
// priority-flood depression filling so the flat plain drains continuously
const hF = Float32Array.from(hS);
{
  const heap = []; const done = new Uint8Array(fw * fh);
  const push = (i) => { heap.push(i); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (hF[heap[p]] <= hF[heap[k]]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && hF[heap[l]] < hF[heap[m]]) m = l; if (r < heap.length && hF[heap[r]] < hF[heap[m]]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  for (let i = 0; i < fw * fh; i++) { if (sd[i] <= 0) continue; const x = i % fw, y = (i / fw) | 0; if (sd[i - 1] <= 0 || sd[i + 1] <= 0 || sd[i - fw] <= 0 || sd[i + fw] <= 0) { done[i] = 1; push(i); } }
  while (heap.length) { const i = pop(); const x = i % fw, y = (i / fw) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const j = (y + dy) * fw + x + dx; if (done[j] || sd[j] <= 0) continue; done[j] = 1; hF[j] = Math.max(hF[j], hF[i] + 0.01); push(j); } }
}
for (let i = 0; i < fw * fh; i++) if (sd[i] > 0) order.push(i);
order.sort((a, b) => hF[b] - hF[a]);
const down = new Int32Array(fw * fh).fill(-1);
for (const i of order) { const x = i % fw, y = (i / fw) | 0; let best = -1, bd = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const j = (y + dy) * fw + x + dx; if (x + dx < 0 || y + dy < 0 || x + dx >= fw || y + dy >= fh) continue; if (sd[j] <= 0) continue; const drop = (hF[i] - hF[j]) / Math.hypot(dx, dy); if (drop > bd) { bd = drop; best = j; } }
  down[i] = best; }
for (const i of order) { acc[i] += 1; if (down[i] >= 0) acc[down[i]] += acc[i]; }
// trace rivers: start from cells whose accumulation crosses threshold
const RIV_T = 4200; // cells (~8 km²)
const taken = new Uint8Array(fw * fh); const rivers = [];
const heads = order.filter((i) => acc[i] >= RIV_T && (() => { const x = i % fw, y = (i / fw) | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const j = (y + dy) * fw + x + dx; if (j !== i && down[j] === i && acc[j] >= RIV_T) return false; } return true; })());
heads.sort((a, b) => hF[b] - hF[a]);
// trace from each head downstream until joining a taken cell or leaving
const segsR = [];
for (const h0 of heads) { const pts = []; let i = h0, guard = 0; while (i >= 0 && guard++ < 5000) { pts.push(i); if (taken[i]) break; taken[i] = 1; i = down[i]; } if (pts.length > 6) segsR.push(pts); }
for (const s of segsR) {
  const pts = s.map((i) => { const x = i % fw, y = (i / fw) | 0; return toWorld(x, y); });
  // smooth
  for (let it = 0; it < 4; it++) for (let k = 1; k < pts.length - 1; k++) { pts[k] = [(pts[k - 1][0] + 2 * pts[k][0] + pts[k + 1][0]) / 4, (pts[k - 1][1] + 2 * pts[k][1] + pts[k + 1][1]) / 4]; }
  const simp = pts.filter((_, k) => k % 3 === 0 || k === pts.length - 1).map(([x, z]) => [+x.toFixed(1), +z.toFixed(1)]);
  const accEnd = Math.max(...s.slice(0, -1).map((i) => acc[i]));
  rivers.push({ w: +Math.max(0.3, Math.min(1, Math.sqrt(accEnd / 200000))).toFixed(2), p: simp });
}
console.log('rivers', rivers.length, rivers.map((r) => r.p.length + '/' + r.w).join(' '));

// ---------- lakes: connected water components ----------
const wat = new Uint8Array(OW * OH); for (let i = 0; i < OW * OH; i++) wat[i] = water[i] > 0.5 ? 1 : 0;
const lakes = [];
{ const lab = new Int32Array(OW * OH).fill(-1); let id = 0; const stk = [];
  for (let s = 0; s < OW * OH; s++) { if (!wat[s] || lab[s] >= 0) continue; const px = []; stk.push(s); lab[s] = id;
    while (stk.length) { const i = stk.pop(); px.push(i); const x = i % OW, y = (i / OW) | 0; for (const j of [x > 0 ? i - 1 : -1, x < OW - 1 ? i + 1 : -1, y > 0 ? i - OW : -1, y < OH - 1 ? i + OW : -1]) if (j >= 0 && wat[j] && lab[j] < 0) { lab[j] = id; stk.push(j); } }
    id++;
    if (px.length < 22) continue;
    // flatness check
    const hs = px.map((i) => hAt12(i % OW, (i / OW) | 0)); const hmin = Math.min(...hs), hmax = Math.max(...hs); if (hmax - hmin > 40) continue;
    let mx = 0, my = 0; for (const i of px) { mx += i % OW; my += (i / OW) | 0; } mx /= px.length; my /= px.length;
    let cxx = 0, cyy = 0, cxy = 0; for (const i of px) { const dx = (i % OW) - mx, dy = ((i / OW) | 0) - my; cxx += dx * dx; cyy += dy * dy; cxy += dx * dy; } cxx /= px.length; cyy /= px.length; cxy /= px.length;
    const tr = cxx + cyy, det = cxx * cyy - cxy * cxy, l1 = tr / 2 + Math.sqrt(tr * tr / 4 - det), l2 = tr / 2 - Math.sqrt(tr * tr / 4 - det); const ang = Math.atan2(l1 - cxx, cxy);
    const [wx, wz] = toWorld(mx / 2, my / 2);
    lakes.push({ x: wx, z: wz, a: +(Math.sqrt(l1) * 2 * S / 2).toFixed(2), b: +(Math.sqrt(Math.max(0.1, l2)) * 2 * S / 2).toFixed(2), r: +ang.toFixed(2), n: px.length, h: Math.round(hmin) });
  } }
console.log('lakes', lakes.length, lakes.map((l) => `${l.x},${l.z} n${l.n} h${l.h}`).join(' | '));

// ---------- vegetation & pasture placements ----------
const firs = [], balls = [];
const sdAt = (x, y) => sd[Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))];
const hAt = (x, y) => hClay[Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))];
const TREE_STEP = 4.7; // z11 px between candidate trees (~200 m)
for (let y = by0; y < by1; y += TREE_STEP) for (let x = bx0; x < bx1; x += TREE_STEP) {
  const jx = x + (rnd() - 0.5) * TREE_STEP * 0.9, jy = y + (rnd() - 0.5) * TREE_STEP * 0.9;
  if (sdAt(jx, jy) < 2.5) continue;
  const f = avg12(forest, Math.round(jx * 2), Math.round(jy * 2), 3);
  const h = hAt(jx, jy);
  if (rnd() > f * 1.25) continue;
  const [wx, wz] = toWorld(jx, jy);
  if (h < 1250 && rnd() < 0.55) balls.push([wx, wz, +(0.8 + rnd() * 0.5).toFixed(2)]);
  else firs.push([wx, wz, +(0.75 + rnd() * 0.55 - Math.max(0, h - 2000) / 1500).toFixed(2)]);
}
// riparian rows of round trees along lower rivers
for (const r of rivers) { if (r.w < 0.25) continue; for (let k = 1; k < r.p.length; k++) { if (rnd() > 0.55) continue; const [ax, az] = r.p[k - 1], [bx, bz] = r.p[k]; const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1; const side = rnd() < 0.5 ? -1 : 1; const off = 2.2 + rnd() * 1.5; balls.push([+(ax + (-dz / L) * off * side).toFixed(2), +(az + (dx / L) * off * side).toFixed(2), +(0.7 + rnd() * 0.4).toFixed(2)]); } }
console.log('firs', firs.length, 'balls', balls.length);

// flocks (sheep on high pasture), herds (cows on the plain meadows), bales on the fields
const flocks = [], herds = [], bales = [];
for (let tries = 0; tries < 40000 && (flocks.length < 16 || herds.length < 16 || bales.length < 70); tries++) {
  const x = bx0 + rnd() * (bx1 - bx0), y = by0 + rnd() * (by1 - by0); if (sdAt(x, y) < 8) continue;
  const f = avg12(forest, Math.round(x * 2), Math.round(y * 2), 3), fi = avg12(field, Math.round(x * 2), Math.round(y * 2), 3), u = avg12(urban, Math.round(x * 2), Math.round(y * 2), 3), ro = avg12(rock, Math.round(x * 2), Math.round(y * 2), 3);
  const h = hAt(x, y), sl = slopeAt[Math.round(y) * W + Math.round(x)];
  const [wx, wz] = toWorld(x, y);
  const far = (arr, d) => arr.every((p) => Math.hypot(p[0] - wx, p[1] - wz) > d);
  if (f < 0.15 && ro < 0.3 && u < 0.1 && h > 1650 && h < 2350 && sl < 0.35 && flocks.length < 16 && far(flocks, 30)) flocks.push([wx, wz]);
  else if (f < 0.1 && u < 0.1 && h < 1350 && sl < 0.1 && herds.length < 16 && far(herds, 22)) herds.push([wx, wz]);
  else if (fi > 0.6 && f < 0.1 && u < 0.05 && h < 1300 && bales.length < 70 && far(bales, 6)) bales.push([wx, wz]);
}
console.log('flocks', flocks.length, 'herds', herds.length, 'bales', bales.length);

const scene = {
  grid: { w: GW, h: GH, step: STEP, x0: bx0, y0: by0, cx: cxp, cy: cyp, mpp: +MPP.toFixed(4), unit: UNIT, z: Z, tx0: TX0, ty0: TY0 },
  outline, rivers, lakes, firs, balls, flocks, herds, bales,
};
fs.writeFileSync(path.join(OUT, 'scene.json'), JSON.stringify(scene));
console.log('sizes', ['field.webp', 'cover.webp', 'scene.json'].map((f) => f + ' ' + fs.statSync(path.join(OUT, f)).size).join(', '));

if (DBG) {
  savePNG(path.join(DBG, 'height.png'), GW, GH, (x, y) => { const h = hGrid[y * GW + x], s = sdGrid[y * GW + x]; const v = Math.max(0, Math.min(255, (h - 900) / 8)); return s > 0 ? [v, v, v] : [v * 0.3, 0, 60]; });
  const c = createCanvas(GW * 2, GH * 2), g = c.getContext('2d'); g.fillStyle = '#222'; g.fillRect(0, 0, GW * 2, GH * 2);
  const P = ([x, z]) => [((x / S) + cxp - bx0) / STEP * 2, ((z / S) + cyp - by0) / STEP * 2];
  g.strokeStyle = '#fff'; g.beginPath(); outline.forEach((p, k) => { const [a, b] = P(p); k ? g.lineTo(a, b) : g.moveTo(a, b); }); g.closePath(); g.stroke();
  g.fillStyle = '#2a6'; for (const t of firs) { const [a, b] = P(t); g.fillRect(a, b, 1.5, 1.5); }
  g.fillStyle = '#9d4'; for (const t of balls) { const [a, b] = P(t); g.fillRect(a, b, 1.5, 1.5); }
  g.strokeStyle = '#4af'; for (const r of rivers) { g.lineWidth = 1 + r.w * 3; g.beginPath(); r.p.forEach((p, k) => { const [a, b] = P(p); k ? g.lineTo(a, b) : g.moveTo(a, b); }); g.stroke(); }
  g.fillStyle = '#0ff'; for (const l of lakes) { const [a, b] = P([l.x, l.z]); g.beginPath(); g.arc(a, b, 4, 0, 7); g.fill(); }
  g.fillStyle = '#fff'; for (const f of flocks) { const [a, b] = P(f); g.fillRect(a - 2, b - 2, 4, 4); }
  g.fillStyle = '#f80'; for (const f of herds) { const [a, b] = P(f); g.fillRect(a - 2, b - 2, 4, 4); }
  g.fillStyle = '#ff0'; for (const f of bales) { const [a, b] = P(f); g.fillRect(a - 1, b - 1, 2, 2); }
  fs.writeFileSync(path.join(DBG, 'scene.png'), c.toBuffer('image/png'));
}
