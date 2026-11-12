// Llana — offline bake. Turns the z11 DEM / inset / orthophoto mosaics into the
// small set of maps the felt renderer needs:
//   data/relief.webp  (lossless, half res)  R,G = softened height (16 bit), B = signed distance to the outline
//   data/cover.webp   (full res)            R = forest, G = dry/gold, B = valley-floor patchwork weight
//   data/light.webp   (half res)            R = ambient occlusion, G = soft sun shadow, B = shadow cast on the base
//   data/set.json                           geometry of the crop, river strands (flow accumulation), places
// usage: node scripts/propostes/llana/bake.mjs [debugDir]
import { createCanvas, loadImage } from '@napi-rs/canvas';
import sharp from 'sharp';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TILES = path.join(ROOT, 'public/tiles/v2');
const OUT = path.join(ROOT, 'public/propostes/llana/data');
const DEBUG = process.argv[2];
mkdirSync(OUT, { recursive: true });
if (DEBUG) mkdirSync(DEBUG, { recursive: true });

const X0 = 1032, Y0 = 755, NX = 5, NY = 4, MW = NX * 256, MH = NY * 256, WORLD = 256 * 2048;
const lngToPx = (lng) => ((lng + 180) / 360) * WORLD - X0 * 256;
const latToPx = (lat) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * WORLD - Y0 * 256; };
const KM_PER_PX = (40075.016686 * Math.cos((42.45 * Math.PI) / 180)) / WORLD; // ≈ 0.0564 km

async function mosaic(kind) {
  const canvas = createCanvas(MW, MH), ctx = canvas.getContext('2d');
  for (let ty = 0; ty < NY; ty++) for (let tx = 0; tx < NX; tx++) {
    const f = path.join(TILES, kind, '11', String(X0 + tx), `${Y0 + ty}.webp`);
    if (existsSync(f)) ctx.drawImage(await loadImage(f), tx * 256, ty * 256);
  }
  return ctx.getImageData(0, 0, MW, MH).data;
}
const elevOf = (d) => { const o = new Float32Array(MW * MH); for (let i = 0; i < o.length; i++) o[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768; return o; };

// separable gaussian on a float field
function blur(src, w, h, sigma) {
  const r = Math.max(1, Math.ceil(sigma * 3)), k = new Float32Array(2 * r + 1); let s = 0;
  for (let i = -r; i <= r; i++) s += k[i + r] = Math.exp((-i * i) / (2 * sigma * sigma));
  for (let i = 0; i < k.length; i++) k[i] /= s;
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let a = 0; for (let i = -r; i <= r; i++) a += src[y * w + Math.min(w - 1, Math.max(0, x + i))] * k[i + r]; tmp[y * w + x] = a; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let a = 0; for (let i = -r; i <= r; i++) a += tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x] * k[i + r]; out[y * w + x] = a; }
  return out;
}
// exact squared euclidean distance transform (Felzenszwalb)
function edt(inside, w, h) {
  const INF = 1e20, f = new Float64Array(Math.max(w, h)), d = new Float64Array(Math.max(w, h)), v = new Int32Array(Math.max(w, h)), z = new Float64Array(Math.max(w, h) + 1);
  const g = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = inside[i] ? 0 : INF;
  const pass = (n) => { let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < n; q++) { let s; do { const p = v[k]; s = (f[q] + q * q - (f[p] + p * p)) / (2 * q - 2 * p); } while (s <= z[k] && --k >= 0); k++; v[k] = q; z[k] = s; z[k + 1] = INF; }
    k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const p = v[k]; d[q] = (q - p) * (q - p) + f[p]; } };
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = g[y * w + x]; pass(h); for (let y = 0; y < h; y++) g[y * w + x] = d[y]; }
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = g[y * w + x]; pass(w); for (let x = 0; x < w; x++) g[y * w + x] = d[x]; }
  return g;
}

console.time('bake');
const demRaw = elevOf(await mosaic('dem')), insetRaw = elevOf(await mosaic('inset')), ortho = await mosaic('imagery');

// ---- crop to the territory -------------------------------------------------------------------
let bx0 = MW, by0 = MH, bx1 = 0, by1 = 0;
for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (insetRaw[y * MW + x] > 0) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
const MARGIN = 30;
bx0 = (bx0 - MARGIN) & ~1; by0 = (by0 - MARGIN) & ~1;
const W = ((bx1 + MARGIN - bx0) + 3) & ~3, H = ((by1 + MARGIN - by0) + 3) & ~3;
const crop = (src) => { const o = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const sx = x + bx0, sy = y + by0; o[y * W + x] = sx >= 0 && sy >= 0 && sx < MW && sy < MH ? src[sy * MW + sx] : 0; } return o; };
const dem = crop(demRaw), inset = crop(insetRaw);
const N = W * H;
const inside = new Uint8Array(N); for (let i = 0; i < N; i++) inside[i] = inset[i] > 0 ? 1 : 0;
console.log('crop', { bx0, by0, W, H }, 'km', (W * KM_PER_PX).toFixed(1), (H * KM_PER_PX).toFixed(1));

// ---- signed distance to the outline (px, + inside) ---------------------------------------------
const outside = inside.map((v) => 1 - v);
const dOut = edt(inside, W, H), dIn = edt(outside, W, H);
let sdf = new Float32Array(N);
for (let i = 0; i < N; i++) sdf[i] = inside[i] ? Math.sqrt(dIn[i]) - 0.5 : -(Math.sqrt(dOut[i]) - 0.5);
sdf = blur(sdf, W, H, 1.6); // round the municipal zig-zags a little: felt is cut with scissors

// ---- softened height ---------------------------------------------------------------------------
// normalised convolution so the 0 m outside never bleeds in, and heights extend past the outline
const valid = new Float32Array(N), hv = new Float32Array(N);
for (let i = 0; i < N; i++) { const ok = dem[i] > 1 ? 1 : 0; valid[i] = ok; hv[i] = dem[i] * ok; }
const soften = (sigma) => { const a = blur(hv, W, H, sigma), b = blur(valid, W, H, sigma), o = new Float32Array(N); for (let i = 0; i < N; i++) o[i] = b[i] > 1e-4 ? a[i] / b[i] : 0; return o; };
const s1 = soften(2.6), s2 = soften(7), far = soften(22);
const soft = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const v = valid[i] ? s1[i] * 0.55 + s2[i] * 0.45 : (s2[i] || far[i]);
  soft[i] = v || far[i] || 1000;
}

// ---- rivers: priority-flood drainage + flow accumulation on the raw DEM ---------------------------
function rivers() {
  const z = new Float32Array(N), dir = new Int32Array(N).fill(-1), seen = new Uint8Array(N), order = new Int32Array(N); let no = 0;
  for (let i = 0; i < N; i++) z[i] = inside[i] ? inset[i] : 0;
  // binary heap of cell indices keyed by z
  const heap = []; const push = (i) => { heap.push(i); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (z[heap[p]] <= z[heap[c]]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let p = 0; for (;;) { let l = 2 * p + 1, r = l + 1, m = p; if (l < heap.length && z[heap[l]] < z[heap[m]]) m = l; if (r < heap.length && z[heap[r]] < z[heap[m]]) m = r; if (m === p) break; [heap[p], heap[m]] = [heap[m], heap[p]]; p = m; } } return top; };
  const nb = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (!inside[i]) continue; if (!inside[i - 1] || !inside[i + 1] || !inside[i - W] || !inside[i + W]) { seen[i] = 1; push(i); } }
  while (heap.length) {
    const c = pop(); order[no++] = c; const cx = c % W, cy = (c / W) | 0;
    for (const [dx, dy] of nb) { const n = (cy + dy) * W + cx + dx; if (!inside[n] || seen[n]) continue; seen[n] = 1; dir[n] = c; if (z[n] <= z[c]) z[n] = z[c] + 0.01; push(n); }
  }
  const acc = new Float32Array(N).fill(1);
  for (let k = no - 1; k >= 0; k--) { const c = order[k]; if (dir[c] >= 0) acc[dir[c]] += acc[c]; }
  const cellKm2 = KM_PER_PX * KM_PER_PX, T = 14 / cellKm2; // streams draining > 14 km²
  const kids = new Map();
  for (let i = 0; i < N; i++) if (inside[i] && acc[i] >= T && dir[i] >= 0 && acc[dir[i]] >= T) { if (!kids.has(dir[i])) kids.set(dir[i], []); kids.get(dir[i]).push(i); }
  const strands = [];
  const walk = (start, from) => {
    const pts = from != null ? [from] : []; let c = start;
    for (;;) { pts.push(c); const k = kids.get(c); if (!k) break; k.sort((a, b) => acc[b] - acc[a]); for (let j = 1; j < k.length; j++) walk(k[j], c); c = k[0]; }
    if (pts.length > 14) strands.push(pts);
  };
  for (let i = 0; i < N; i++) if (inside[i] && acc[i] >= T && (dir[i] < 0 || acc[dir[i]] < T)) walk(i, null);
  return { acc, strands: strands.map((pts) => ({ km2: acc[pts[Math.min(pts.length - 1, 3)]] * cellKm2, pts: pts.map((c) => [c % W, (c / W) | 0, acc[c] * cellKm2]) })) };
}
const riv = rivers();
riv.strands.sort((a, b) => b.km2 - a.km2);
console.log('river strands', riv.strands.length, riv.strands.slice(0, 6).map((s) => `${s.km2.toFixed(0)}km² ×${s.pts.length}`).join(', '));
// thin + smooth each strand
const strandsOut = riv.strands.map((s) => {
  let p = s.pts.filter((_, i) => i % 4 === 0 || i === s.pts.length - 1);
  for (let it = 0; it < 3; it++) p = p.map((q, i) => (i === 0 || i === p.length - 1 ? q : [(p[i - 1][0] + 2 * q[0] + p[i + 1][0]) / 4, (p[i - 1][1] + 2 * q[1] + p[i + 1][1]) / 4, q[2]]));
  return p.map((q) => [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10, Math.round(q[2])]);
});

// ---- land cover from the orthophoto (information only) --------------------------------------------
const lum = new Float32Array(N), grn = new Float32Array(N), warm = new Float32Array(N);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x, sx = x + bx0, sy = y + by0; if (sx < 0 || sy < 0 || sx >= MW || sy >= MH) continue;
  const j = (sy * MW + sx) * 4, r = ortho[j] / 255, g = ortho[j + 1] / 255, b = ortho[j + 2] / 255;
  lum[i] = 0.3 * r + 0.59 * g + 0.11 * b; grn[i] = g - (r + b) / 2; warm[i] = r - b;
}
const maskF = Float32Array.from(inside);
const nblur = (f, sigma) => { const m = new Float32Array(N); for (let i = 0; i < N; i++) m[i] = f[i] * maskF[i]; const a = blur(m, W, H, sigma), b = blur(maskF, W, H, sigma); for (let i = 0; i < N; i++) a[i] = b[i] > 1e-3 ? a[i] / b[i] : 0; return a; };
const lumWide = nblur(lum, 70), lumS = nblur(lum, 1.2), warmS = nblur(warm, 2), grnS = nblur(grn, 1.2);
// slope of the softened surface (m per m)
const slope = new Float32Array(N), aspectS = new Float32Array(N);
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, gx = (soft[i + 1] - soft[i - 1]) / (2 * KM_PER_PX * 1000), gy = (soft[i + W] - soft[i - W]) / (2 * KM_PER_PX * 1000); slope[i] = Math.hypot(gx, gy); aspectS[i] = gy; /* + = faces north (downhill to the north) */ }
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
let forest = new Float32Array(N), dry = new Float32Array(N), plain = new Float32Array(N);
for (let i = 0; i < N; i++) {
  if (!inside[i]) continue;
  const e = soft[i], rel = lumS[i] / Math.max(0.05, lumWide[i]);
  // forest: darker than its surroundings and dark in absolute terms, between the plain and the tree line
  let f = sstep(0.34, 0.19, lumS[i]) * 0.55 + sstep(0.98, 0.72, rel) * 0.5;
  f += sstep(0.1, 0.45, aspectS[i]) * 0.2; // obagues: north faces carry the fir woods
  plain[i] = sstep(0.19, 0.08, slope[i]) * sstep(1500, 1340, e);
  f *= sstep(2330, 2080, e) * (1 - plain[i] * 0.85);
  forest[i] = Math.min(1, f);
  dry[i] = sstep(0.06, 0.2, warmS[i]) * sstep(0.22, 0.38, lumS[i]) * (1 - sstep(0.02, 0.08, grnS[i]));
}
forest = nblur(forest, 3.4); dry = nblur(dry, 3); plain = nblur(plain, 5);
let fc = 0, ic = 0;
for (let i = 0; i < N; i++) { forest[i] = sstep(0.4, 0.66, forest[i]); plain[i] = sstep(0.3, 0.6, plain[i]); if (inside[i]) { ic++; fc += forest[i]; } }
forest = nblur(forest, 1.4);
console.log('forest cover', (fc / ic).toFixed(2));

// ---- half-res lighting: AO + soft sun shadow on the exaggerated, softened relief ------------------
const hw = W / 2, hh = H / 2, HN = hw * hh, EX = 2.1;
const half = (f) => { const o = new Float32Array(HN); for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) { const i = (y * 2) * W + x * 2; o[y * hw + x] = (f[i] + f[i + 1] + f[i + W] + f[i + W + 1]) / 4; } return o; };
const hSoft = half(soft), hSdf = half(sdf), cell = KM_PER_PX * 2 * 1000; // m
const SUN = (() => { const v = [-0.62, 0.6, 0.5]; const l = Math.hypot(...v); return v.map((c) => c / l); })(); // from the south-west, x east, y up, z south
const hAt = (x, y) => { x = Math.min(hw - 1.001, Math.max(0, x)); y = Math.min(hh - 1.001, Math.max(0, y)); const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * hw + x0; return (hSoft[i] * (1 - fx) + hSoft[i + 1] * fx) * (1 - fy) + (hSoft[i + hw] * (1 - fx) + hSoft[i + hw + 1] * fx) * fy; };
const insAt = (x, y) => { x = Math.round(x); y = Math.round(y); return x >= 0 && y >= 0 && x < hw && y < hh && hSdf[y * hw + x] > 0; };
const ao = new Float32Array(HN), sun = new Float32Array(HN);
const sl = Math.hypot(SUN[0], SUN[2]), sdx = SUN[0] / sl, sdy = SUN[2] / sl, tanSun = SUN[1] / sl;
for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) {
  const i = y * hw + x, h0 = hSoft[i] * EX;
  let mt = -1e9;
  for (let s = 1; s < 70; s++) { const px = x + sdx * s, py = y + sdy * s; if (!insAt(px, py)) { if (s > 2) break; continue; } const t = (hAt(px, py) * EX - h0) / (s * cell); if (t > mt) mt = t; }
  sun[i] = Math.min(1, Math.max(0, (tanSun - mt) / 0.34 + 0.35));
  let occ = 0;
  for (let d = 0; d < 8; d++) { const a = (d / 8) * Math.PI * 2 + 0.2, dx = Math.cos(a), dy = Math.sin(a); let m = 0; for (let s = 1; s < 22; s += 1.5) { const px = x + dx * s, py = y + dy * s; if (!insAt(px, py)) break; const t = (hAt(px, py) * EX - h0) / (s * cell); if (t > m) m = t; } occ += m / Math.sqrt(1 + m * m); }
  ao[i] = 1 - occ / 8;
}
const aoS = blur(ao, hw, hh, 1.2), sunS = blur(sun, hw, hh, 1.4);
// shadow the whole felt slab drops on its base: the outline, shifted away from the lamp and blurred
const shifted = new Float32Array(HN);
for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) { const sx = Math.round(x + sdx * 5), sy = Math.round(y + sdy * 5); shifted[y * hw + x] = sx >= 0 && sy >= 0 && sx < hw && sy < hh && hSdf[sy * hw + sx] > 0 ? 1 : 0; }
const ground = blur(shifted, hw, hh, 4.5);

// ---- write ------------------------------------------------------------------------------------------
const H_MIN = 800, H_RANGE = 2400; // metres → 16 bit
const relief = Buffer.alloc(HN * 3);
let hmin = 1e9, hmax = -1e9;
for (let i = 0; i < HN; i++) {
  if (hSdf[i] > 0) { hmin = Math.min(hmin, hSoft[i]); hmax = Math.max(hmax, hSoft[i]); }
  const v = Math.round(Math.min(1, Math.max(0, (hSoft[i] - H_MIN) / H_RANGE)) * 65535);
  relief[i * 3] = v >> 8; relief[i * 3 + 1] = v & 255; relief[i * 3 + 2] = Math.min(255, Math.max(0, Math.round(128 + hSdf[i] * 6)));
}
console.log('softened height range inside', hmin.toFixed(0), hmax.toFixed(0));
await sharp(relief, { raw: { width: hw, height: hh, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(path.join(OUT, 'relief.webp'));
const rgb = (w, h, a, b, c) => { const o = Buffer.alloc(w * h * 3); for (let i = 0; i < w * h; i++) { o[i * 3] = Math.round(Math.min(1, Math.max(0, a[i])) * 255); o[i * 3 + 1] = Math.round(Math.min(1, Math.max(0, b[i])) * 255); o[i * 3 + 2] = Math.round(Math.min(1, Math.max(0, c[i])) * 255); } return o; };
await sharp(rgb(W, H, forest, dry, plain), { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 90, smartSubsample: true, effort: 6 }).toFile(path.join(OUT, 'cover.webp'));
await sharp(rgb(hw, hh, aoS, sunS, ground), { raw: { width: hw, height: hh, channels: 3 } }).webp({ quality: 90, smartSubsample: true, effort: 6 }).toFile(path.join(OUT, 'light.webp'));

// places → crop px, with an altitude for every one of them
const places = JSON.parse(readFileSync(path.join(ROOT, 'public/data/places.geojson'), 'utf8')).features.map((f) => {
  const [lng, lat] = f.geometry.coordinates, x = lngToPx(lng) - bx0, y = latToPx(lat) - by0, p = f.properties;
  const i = Math.round(y) * W + Math.round(x);
  return { n: p.name, p: p.priority, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, a: Math.round(p.altitude ?? dem[i]), k: p.kind === 'town' ? 1 : 0 };
});
const set = { w: W, h: H, kmPerPx: Math.round(KM_PER_PX * 1e6) / 1e6, hMin: H_MIN, hRange: H_RANGE, ex: EX, sun: SUN.map((v) => Math.round(v * 1e4) / 1e4), sdfScale: 6 / 2, rivers: strandsOut, places };
writeFileSync(path.join(OUT, 'set.json'), JSON.stringify(set));
console.timeEnd('bake');

if (DEBUG) {
  const dbg = async (name, w, h, a, b, c) => sharp(rgb(w, h, a, b, c), { raw: { width: w, height: h, channels: 3 } }).png().toFile(path.join(DEBUG, name));
  const hn = soft.map((v) => (v - 800) / 2200), msk = maskF;
  await dbg('bake-height.png', W, H, hn, hn, hn);
  const rv = new Float32Array(N); for (const s of strandsOut) for (const [x, y, k] of s) { const r = k > 150 ? 2 : 1; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) rv[Math.round(y + dy) * W + Math.round(x + dx)] = 1; }
  await dbg('bake-cover.png', W, H, forest.map((v, i) => Math.max(rv[i], dry[i])), forest.map((v, i) => (plain[i] * 0.6 + 0.25 * msk[i]) * (1 - v * 0.7)), rv.map((v, i) => Math.max(v, forest[i] * 0.5)));
  await dbg('bake-light.png', hw, hh, aoS, sunS, ground);
}
