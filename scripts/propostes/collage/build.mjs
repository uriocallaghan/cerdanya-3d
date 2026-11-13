// Offline preprocessing for the «Collage» proposal.
// Reads the z11 DEM, inset mask, orthophoto and municipalities and writes, at half
// resolution (640×512, ~113 m per cell, same web-mercator frame as z11 x1032..1036,
// y755..758):
//   public/propostes/collage/data/terrain.webp  R,G = elevation (m, extended outside
//                                               the outline), B = forest density
//   public/propostes/collage/data/cover.webp    R = inside mask, G = rock, B = water
//   public/propostes/collage/data/rivers.json   river polylines (grid coords) + widths
// Run from the repo root:  node scripts/propostes/collage/build.mjs [debugDir]
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'fs';
import { execSync } from 'child_process';

const DBG = process.argv[2];
const X0 = 1032, Y0 = 755, NX = 5, NY = 4, W = NX * 256, H = NY * 256;
const w = W / 2, h = H / 2;
const lng2px = (l) => ((l + 180) / 360 * 2048 - X0) * 256;
const lat2px = (la) => { const s = Math.sin(la * Math.PI / 180); return ((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2048 - Y0) * 256; };

async function mosaic(layer) {
  const c = createCanvas(W, H), g = c.getContext('2d');
  for (let x = 0; x < NX; x++) for (let y = 0; y < NY; y++) {
    const im = await loadImage(`public/tiles/v2/${layer}/11/${X0 + x}/${Y0 + y}.webp`);
    g.drawImage(im, x * 256, y * 256);
  }
  return g.getImageData(0, 0, W, H).data;
}
const terr = (d, i) => d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;

const demRGBA = await mosaic('dem');
const insetRGBA = await mosaic('inset');
const img = await mosaic('imagery');

const dem = new Float32Array(W * H), inside = new Uint8Array(W * H);
for (let i = 0; i < W * H; i++) { const e = terr(demRGBA, i); dem[i] = e > 1 ? e : 0; inside[i] = terr(insetRGBA, i) > 1 ? 1 : 0; }

// French / Spanish imagery source mask from municipalities (codes 66xxx are French).
const muni = JSON.parse(fs.readFileSync('public/data/municipalities.geojson'));
const fc = createCanvas(W, H), fg = fc.getContext('2d');
fg.fillStyle = '#000'; fg.fillRect(0, 0, W, H); fg.fillStyle = '#fff';
for (const f of muni.features) {
  if (!String(f.properties.code).startsWith('66')) continue;
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  fg.beginPath();
  for (const p of polys) for (const ring of p) ring.forEach(([lo, la], j) => (j ? fg.lineTo : fg.moveTo).call(fg, lng2px(lo), lat2px(la)));
  fg.fill('evenodd');
}
const frD = fg.getImageData(0, 0, W, H).data;

// ---- landcover classification at full res, normalised per source ----
const L = new Float32Array(W * H), S = new Float32Array(W * H);
const stats = [[0, 0, 0], [0, 0, 0]];
for (let i = 0; i < W * H; i++) {
  if (img[i * 4 + 3] < 200) continue;
  const r = img[i * 4], g = img[i * 4 + 1], b = img[i * 4 + 2];
  L[i] = 0.3 * r + 0.59 * g + 0.11 * b;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b); S[i] = mx ? (mx - mn) / mx : 0;
  const s = frD[i * 4] > 127 ? 1 : 0; stats[s][0]++; stats[s][1] += L[i]; stats[s][2] += L[i] * L[i];
}
const norm = stats.map(([n, s, s2]) => { const m = s / n; return [m, Math.sqrt(s2 / n - m * m)]; });
console.log('source stats ES/FR', norm);
// local mean of normalised luminance (box blur) for adaptive forest threshold
const Z = new Float32Array(W * H), V = new Uint8Array(W * H);
for (let i = 0; i < W * H; i++) { if (img[i * 4 + 3] < 200) continue; V[i] = 1; const [m, sd] = norm[frD[i * 4] > 127 ? 1 : 0]; Z[i] = (L[i] - m) / sd; }
function boxBlur(src, valid, R, ww = W, hh = H) {
  const out = new Float32Array(ww * hh), tmp = new Float32Array(ww * hh), tw = new Float32Array(ww * hh), ow = new Float32Array(ww * hh);
  for (let y = 0; y < hh; y++) { let s = 0, c = 0; for (let x = -R; x < ww + R; x++) { const xa = x + R, xr = x - R - 1; if (xa < ww && xa >= 0) { const i = y * ww + xa; if (!valid || valid[i]) { s += src[i]; c++; } } if (xr >= 0 && xr < ww) { const i = y * ww + xr; if (!valid || valid[i]) { s -= src[i]; c--; } } if (x >= 0 && x < ww) { tmp[y * ww + x] = s; tw[y * ww + x] = c; } } }
  for (let x = 0; x < ww; x++) { let s = 0, c = 0; for (let y = -R; y < hh + R; y++) { const ya = y + R, yr = y - R - 1; if (ya < hh && ya >= 0) { s += tmp[ya * ww + x]; c += tw[ya * ww + x]; } if (yr >= 0 && yr < hh) { s -= tmp[yr * ww + x]; c -= tw[yr * ww + x]; } if (y >= 0 && y < hh) { out[y * ww + x] = c ? s / c : 0; ow[y * ww + x] = c; } } }
  return out;
}
const Zloc = boxBlur(Z, V, 12);
const forest = new Uint8Array(W * H), rock = new Uint8Array(W * H), water = new Uint8Array(W * H);
for (let i = 0; i < W * H; i++) {
  if (!V[i]) continue;
  const r = img[i * 4], g = img[i * 4 + 1], b = img[i * 4 + 2], e = dem[i];
  const dark = Z[i] < -0.45 || (Z[i] < 0.0 && Z[i] < Zloc[i] - 0.55);
  if (Z[i] < -1.9 && b >= r - 4 && e > 1100) water[i] = 1;
  else if (dark && e < 2350) forest[i] = 1;
  else if (Z[i] > 0.5 && S[i] < 0.28 && e > 1950) rock[i] = 1;
}

// ---- downsample to 640×512 ----
const E = new Float32Array(w * h), valid = new Uint8Array(w * h), IN = new Float32Array(w * h), FO = new Float32Array(w * h), RO = new Float32Array(w * h), WA = new Float32Array(w * h);
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  let s = 0, n = 0, ins = 0, fo = 0, ro = 0, wa = 0;
  for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
    const i = (y * 2 + dy) * W + x * 2 + dx;
    if (dem[i] > 0) { s += dem[i]; n++; }
    ins += inside[i]; fo += forest[i]; ro += rock[i]; wa += water[i];
  }
  const j = y * w + x;
  if (n === 4) { E[j] = s / 4; valid[j] = 1; }
  IN[j] = ins / 4; FO[j] = fo / 4; RO[j] = ro / 4; WA[j] = wa / 4;
}

// ---- extend elevation outside the data with a push-pull fill + decay ----
function pushPull(val, wt, ww, hh) {
  if (ww <= 2 || hh <= 2) { let s = 0, c = 0; for (let i = 0; i < ww * hh; i++) { s += val[i] * wt[i]; c += wt[i]; } const m = c ? s / c : 1200; return new Float32Array(ww * hh).fill(m); }
  const w2 = Math.ceil(ww / 2), h2 = Math.ceil(hh / 2), v2 = new Float32Array(w2 * h2), t2 = new Float32Array(w2 * h2);
  for (let y = 0; y < hh; y++) for (let x = 0; x < ww; x++) { const i = y * ww + x, j = (y >> 1) * w2 + (x >> 1); v2[j] += val[i] * wt[i]; t2[j] += wt[i]; }
  for (let j = 0; j < w2 * h2; j++) { if (t2[j] > 0) v2[j] /= t2[j]; t2[j] = Math.min(1, t2[j]); }
  const c = pushPull(v2, t2, w2, h2), out = new Float32Array(ww * hh);
  for (let y = 0; y < hh; y++) for (let x = 0; x < ww; x++) {
    const fx = Math.min(w2 - 1, Math.max(0, (x - 0.5) / 2)), fy = Math.min(h2 - 1, Math.max(0, (y - 0.5) / 2));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(w2 - 1, x0 + 1), y1 = Math.min(h2 - 1, y0 + 1), ax = fx - x0, ay = fy - y0;
    const cv = (c[y0 * w2 + x0] * (1 - ax) + c[y0 * w2 + x1] * ax) * (1 - ay) + (c[y1 * w2 + x0] * (1 - ax) + c[y1 * w2 + x1] * ax) * ay;
    const i = y * ww + x; out[i] = wt[i] * val[i] + (1 - wt[i]) * cv;
  }
  return out;
}
const wt0 = new Float32Array(w * h); for (let i = 0; i < w * h; i++) wt0[i] = valid[i];
const filled = pushPull(E, wt0, w, h);
// distance (cells) from valid data, chamfer
const dist = new Float32Array(w * h).fill(1e9);
for (let i = 0; i < w * h; i++) if (valid[i]) dist[i] = 0;
for (let pass = 0; pass < 2; pass++) {
  const ys = pass ? [h - 1, -1, -1] : [0, h, 1], xs = pass ? [w - 1, -1, -1] : [0, w, 1];
  for (let y = ys[0]; y !== ys[1]; y += ys[2]) for (let x = xs[0]; x !== xs[1]; x += xs[2]) {
    const i = y * w + x; let d = dist[i];
    const nb = pass ? [[1, 0, 1], [0, 1, 1], [1, 1, 1.414], [-1, 1, 1.414]] : [[-1, 0, 1], [0, -1, 1], [-1, -1, 1.414], [1, -1, 1.414]];
    for (const [dx, dy, c] of nb) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; d = Math.min(d, dist[yy * w + xx] + c); }
    dist[i] = d;
  }
}
// value noise for gentle outside hills
const hash = (x, y) => { let n = x * 374761393 + y * 668265263; n = (n ^ (n >>> 13)) * 1274126177; return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
const vnoise = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy); const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1); return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy; };
const elev = new Float32Array(w * h);
// southmost valid row per column (the Cadí crest); beyond it the page shows low foreground hills
const southY = new Float32Array(w).fill(-1);
for (let x = 0; x < w; x++) for (let y = h - 1; y >= 0; y--) if (valid[y * w + x]) { southY[x] = y; break; }
{ let last = -1; for (let x = 0; x < w; x++) { if (southY[x] >= 0) last = southY[x]; else if (last >= 0) southY[x] = last; } last = -1; for (let x = w - 1; x >= 0; x--) { if (southY[x] >= 0 && last < 0) last = southY[x]; if (southY[x] < 0) southY[x] = last; } }
const sm = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const grad = (ix, iy, x, y) => { const a = hash(ix, iy) * 6.2832; return Math.cos(a) * (x - ix) + Math.sin(a) * (y - iy); };
const perlin = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10), sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10); const a = grad(xi, yi, x, y), b = grad(xi + 1, yi, x, y), c = grad(xi, yi + 1, x, y), d = grad(xi + 1, yi + 1, x, y); return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy; };
const ridge = (x, y) => 1 - Math.abs(perlin(x, y)) * 1.6;
// first valid row per column (the northern ridge)
const northY = new Float32Array(w).fill(-1);
for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (valid[y * w + x]) { northY[x] = y; break; }
{ let first = -1, last = -1; for (let x = 0; x < w; x++) if (northY[x] >= 0) { if (first < 0) first = x; last = x; }
  for (let x = 0; x < first; x++) northY[x] = northY[first] + 9 * perlin((first - x) / 14, 0.3) + 4 * perlin((first - x) / 5, 7.7); for (let x = last + 1; x < w; x++) northY[x] = northY[last] + 9 * perlin((x - last) / 14, 2.3) + 4 * perlin((x - last) / 5, 3.1); }
// crest height per column: the highest of the last valid rows (smoothed along x)
const crest0 = new Float32Array(w);
for (let x = 0; x < w; x++) { const sy = Math.round(southY[x]); let m = 0; for (let y = Math.max(0, sy - 14); y <= sy && y < h; y++) { const xi = x; const j = y * w + xi; if (valid[j]) m = Math.max(m, E[j]); } crest0[x] = m; }
{ let lastv = 0; for (let x = 0; x < w; x++) { if (crest0[x] > 0) lastv = crest0[x]; else crest0[x] = lastv; } lastv = 0; for (let x = w - 1; x >= 0; x--) { if (crest0[x] > 0 && !lastv) lastv = crest0[x]; if (!crest0[x]) crest0[x] = lastv; } }
const crest = new Float32Array(w);
const southS = new Float32Array(w);
for (let x = 0; x < w; x++) { let s = 0, n = 0, t = 0; for (let d = -16; d <= 16; d++) { const xx = Math.max(0, Math.min(w - 1, x + d)), wt = 1 - Math.abs(d) / 17; s += crest0[xx] * wt; t += southY[xx] * wt; n += wt; } crest[x] = s / n; southS[x] = Math.max(southY[x], t / n); }
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  const i = y * w + x;
  if (valid[i]) { elev[i] = E[i]; continue; }
  const d = dist[i], k = Math.exp(-d / (14 + 30 * sm(southY[x] - 4, southY[x] + 6, y)));
  // gentle rolling hills all around (the mountains beyond are painted as stand-up ranges)
  const T = 1180 + 260 * (perlin(x / 40 + 4.4, y / 30) + 0.45 * perlin(x / 16, y / 16 + 3.3)) + 260 * (1 - sm(southY[x] - 10, southY[x] + 30, y));
  elev[i] = T + (filled[i] - T) * k;
  // south of the Cadí crest: the wall carries on and only slowly comes down towards the
  // foreground, so the Cadí reads as the big mountain wall closing the valley
  if (y > southY[x]) { const dy = y - southS[x], c = crest[x], f = Math.exp(-Math.max(0, dy - 3) / 26); const v = T + (c - T) * f, bl = sm(-4, 6, dy); elev[i] = elev[i] * (1 - bl) + v * bl; }
}
// north of the territory's own northern ridge there is no paper: that ridge is the
// horizon of the land, and the painted ranges stand behind it. The other three page
// borders flatten to the base sheet.
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  const i = y * w + x; if (valid[i]) continue;
  const n = sm(northY[x] - 6, northY[x] - 1, y); elev[i] = 500 + (elev[i] - 500) * n;
  const side = Math.min(sm(0, 16, x), sm(w - 1, w - 17, x), sm(h - 1, h - 17, y));
  if (side < 1) elev[i] = Math.min(elev[i], 960 + (elev[i] - 960) * side);
}
// light smoothing of the seam
const elevS = boxBlur(elev, null, 2, w, h);
for (let i = 0; i < w * h; i++) if (!valid[i] && dist[i] >= 1 && elev[i] > 640) elev[i] = Math.max(elevS[i], 660);

// outside: a few big round woods, no rock (high peaks get snow sheets instead)
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  const i = y * w + x; if (valid[i]) continue;
  const n = vnoise(x / 16 + 50, y / 13 + 20) * 0.75 + vnoise(x / 6, y / 6) * 0.25;
  const f = elev[i] < 1950 && elev[i] > 1000 ? (n > 0.64 ? 1 : n > 0.6 ? 0.5 : 0) : 0;
  FO[i] = FO[i] * Math.min(1, dist[i] < 3 ? 1 : 0) + f * (dist[i] < 3 ? 0 : 1);
  RO[i] = 0;
}
const FOs = boxBlur(FO, null, 1, w, h), ROs = boxBlur(RO, null, 1, w, h), WAs = boxBlur(WA, null, 1, w, h);

// ---- rivers: priority-flood + D8 accumulation on the 640 grid ----
const N = w * h, fil = new Float32Array(N), done = new Uint8Array(N);
for (let i = 0; i < N; i++) fil[i] = valid[i] ? E[i] : 0;
// binary heap
const heap = [], push = (i) => { heap.push(i); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (fil[heap[p]] <= fil[heap[k]]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && fil[heap[l]] < fil[heap[m]]) m = l; if (r < heap.length && fil[heap[r]] < fil[heap[m]]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
for (let i = 0; i < N; i++) { const x = i % w, y = (i / w) | 0; if (!valid[i] || x === 0 || y === 0 || x === w - 1 || y === h - 1) { push(i); done[i] = 1; } }
const order = [];
const D8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
while (heap.length) {
  const i = pop(); order.push(i); const x = i % w, y = (i / w) | 0;
  for (const [dx, dy] of D8) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const j = yy * w + xx; if (done[j]) continue; done[j] = 1; if (fil[j] <= fil[i]) fil[j] = fil[i] + 0.01; push(j); }
}
const down = new Int32Array(N).fill(-1);
for (let i = 0; i < N; i++) {
  const x = i % w, y = (i / w) | 0; let best = -1, bs = 0;
  for (const [dx, dy] of D8) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const j = yy * w + xx; const s = (fil[i] - fil[j]) / Math.hypot(dx, dy); if (s > bs) { bs = s; best = j; } }
  down[i] = best;
}
const acc = new Float32Array(N).fill(1);
for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; if (down[i] >= 0) acc[down[i]] += acc[i]; }
const cellKm2 = 0.1128 * 0.1128, TH = 22 / cellKm2; // 22 km² catchment
const isRiv = (i) => acc[i] > TH && IN[i] > 0.5;
const upCount = new Uint8Array(N);
for (let i = 0; i < N; i++) if (isRiv(i) && down[i] >= 0 && isRiv(down[i])) upCount[down[i]]++;
const seen = new Uint8Array(N), rivers = [];
for (let i = 0; i < N; i++) {
  if (!isRiv(i) || upCount[i] !== 0) continue;
  let j = i; const pts = [];
  while (j >= 0 && isRiv(j)) {
    pts.push([+(j % w + 0.5).toFixed(1), +(((j / w) | 0) + 0.5).toFixed(1), Math.round(acc[j] * cellKm2)]);
    if (seen[j]) break; seen[j] = 1; j = down[j];
  }
  if (pts.length > 3) rivers.push(pts);
}
// continue the trunk a bit outside so it does not stop dead at the border
console.log('rivers', rivers.length, rivers.map((r) => r.length + ':' + r[r.length - 1][2]).join(' '));

// ---- write ----
const tc = createCanvas(w, h), tg = tc.getContext('2d'), td = tg.createImageData(w, h);
const cc = createCanvas(w, h), cg = cc.getContext('2d'), cd = cg.createImageData(w, h);
for (let i = 0; i < N; i++) {
  const e = Math.max(0, Math.min(65535, Math.round(elev[i])));
  td.data[i * 4] = e >> 8; td.data[i * 4 + 1] = e & 255; td.data[i * 4 + 2] = Math.round(Math.min(1, FOs[i]) * 255); td.data[i * 4 + 3] = 255;
  cd.data[i * 4] = Math.round(IN[i] * 255); cd.data[i * 4 + 1] = Math.round(Math.min(1, ROs[i]) * 255); cd.data[i * 4 + 2] = Math.round(Math.min(1, WAs[i] * 1.5) * 255); cd.data[i * 4 + 3] = 255;
}
tg.putImageData(td, 0, 0); cg.putImageData(cd, 0, 0);
const OUT = 'public/propostes/collage/data';
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(OUT + '/terrain.png', tc.toBuffer('image/png'));
fs.writeFileSync(OUT + '/cover.png', cc.toBuffer('image/png'));
for (const f of ['terrain', 'cover']) { execSync(`cwebp -quiet -lossless -z 9 -exact ${OUT}/${f}.png -o ${OUT}/${f}.webp`); fs.unlinkSync(`${OUT}/${f}.png`); }
fs.writeFileSync(OUT + '/rivers.json', JSON.stringify({ w, h, rivers }));
if (DBG) {
  const dc = createCanvas(W, H), dg = dc.getContext('2d'), dd = dg.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    const c = water[i] ? [40, 80, 220] : forest[i] ? [20, 90, 50] : rock[i] ? [170, 150, 190] : V[i] ? [200, 220, 120] : [0, 0, 0];
    dd.data.set([...c, 255], i * 4);
  }
  dg.putImageData(dd, 0, 0);
  const oc = createCanvas(W, H), og = oc.getContext('2d'), od = og.createImageData(W, H); od.data.set(img); og.putImageData(od, 0, 0);
  og.strokeStyle = '#0cf'; og.lineWidth = 1.5;
  for (const r of rivers) { og.beginPath(); r.forEach(([x, y], k) => (k ? og.lineTo : og.moveTo).call(og, x * 2, y * 2)); og.stroke(); }
  fs.writeFileSync(DBG + '/rivers.png', oc.toBuffer('image/png'));
  dg.strokeStyle = '#06f'; dg.lineWidth = 2;
  for (const r of rivers) { dg.beginPath(); r.forEach(([x, y], k) => (k ? dg.lineTo : dg.moveTo).call(dg, x * 2, y * 2)); dg.stroke(); }
  fs.writeFileSync(DBG + '/classes.png', dc.toBuffer('image/png'));
  const ec = createCanvas(w, h), eg = ec.getContext('2d'), ed = eg.createImageData(w, h);
  for (let i = 0; i < N; i++) { const v = Math.max(0, Math.min(255, (elev[i] - 900) / 2000 * 255)); ed.data.set([v, v, valid[i] ? v : v * 0.6, 255], i * 4); }
  eg.putImageData(ed, 0, 0); fs.writeFileSync(DBG + '/elev.png', ec.toBuffer('image/png'));
}
