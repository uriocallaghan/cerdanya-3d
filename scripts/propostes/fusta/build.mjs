// Offline preprocessing for «Joguines de fusta» (public/propostes/fusta).
// Reads the shared z11 DEM / inset tiles and z12 orthophoto (as information only) and writes:
//   data/relief.webp  (lossless) R,G = height in metres (hi/lo byte), B = inside-mask (soft, 128 = outline)
//   data/cover.webp   (lossless) R = forest, G = bare rock / scree, B = water (lakes + river strip)
//   data/meta.json    grid geometry + traced river polylines (grid px)
// run from repo root: node scripts/propostes/fusta/build.mjs
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const OUT = 'public/propostes/fusta/data';
fs.mkdirSync(OUT, { recursive: true });
const [W, S, E, N] = [1.55, 42.25, 2.19, 42.65];
const Z = 11, TS = 256;
const mx = (lng, z) => ((lng + 180) / 360) * TS * 2 ** z;
const my = (lat, z) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TS * 2 ** z; };
const X0 = Math.floor(mx(W, Z)), X1 = Math.ceil(mx(E, Z)), Y0 = Math.floor(my(N, Z)), Y1 = Math.ceil(my(S, Z));
const GW = X1 - X0, GH = Y1 - Y0;
console.log('grid', GW, GH, X0, Y0);

async function mosaic(dir, z, scale) {
  const x0 = X0 * scale, y0 = Y0 * scale, w = GW * scale, h = GH * scale;
  const c = createCanvas(w, h), g = c.getContext('2d');
  for (let tx = Math.floor(x0 / TS); tx <= Math.floor((x0 + w) / TS); tx++)
    for (let ty = Math.floor(y0 / TS); ty <= Math.floor((y0 + h) / TS); ty++) {
      const f = `public/tiles/v2/${dir}/${z}/${tx}/${ty}.webp`;
      if (fs.existsSync(f)) g.drawImage(await loadImage(f), tx * TS - x0, ty * TS - y0);
    }
  return g.getImageData(0, 0, w, h).data;
}
const dem = await mosaic('dem', Z, 1), inset = await mosaic('inset', Z, 1);
const H = new Float32Array(GW * GH), M = new Float32Array(GW * GH);
for (let i = 0; i < GW * GH; i++) {
  const r = dem[i * 4], g = dem[i * 4 + 1], b = dem[i * 4 + 2];
  H[i] = r * 256 + g + b / 256 - 32768;
  const ri = inset[i * 4], gi = inset[i * 4 + 1], bi = inset[i * 4 + 2];
  M[i] = (ri * 256 + gi + bi / 256 - 32768) > 1 ? 1 : 0;
}
// fill outside with nearest inside height (iterative dilation) so blurs don't drag the rim down
{
  let filled = M.slice();
  for (let it = 0; it < 80; it++) {
    const nf = filled.slice(); let changed = 0;
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const i = y * GW + x; if (filled[i]) continue;
      let s = 0, n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= GW || Y >= GH) continue;
        const j = Y * GW + X; if (filled[j]) { s += H[j]; n++; }
      }
      if (n) { H[i] = s / n; nf[i] = 1; changed++; }
    }
    filled = nf; if (!changed) break;
  }
}
function blur(src, w, h, sigma) {
  const r = Math.ceil(sigma * 3), k = []; let ks = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(v); ks += v; }
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let i = -r; i <= r; i++) s += src[y * w + Math.min(w - 1, Math.max(0, x + i))] * k[i + r]; tmp[y * w + x] = s / ks; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let i = -r; i <= r; i++) s += tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x] * k[i + r]; out[y * w + x] = s / ks; }
  return out;
}
const Hs = blur(H, GW, GH, 1.0);
const Ms = blur(M, GW, GH, 1.6);

// ---- orthophoto (z12, 2x) → per-side normalised classification
const SC = 2, OW = GW * SC, OH = GH * SC;
const img = await mosaic('imagery', Z + 1, SC);
// side mask from municipalities (baixa = ICGC south, alta = IGN north)
const mun = JSON.parse(fs.readFileSync('public/data/municipalities.geojson', 'utf8'));
const sc = createCanvas(OW, OH), sg = sc.getContext('2d');
sg.fillStyle = '#000'; sg.fillRect(0, 0, OW, OH);
for (const f of mun.features) {
  sg.fillStyle = f.properties.sector === 'baixa' ? '#fff' : '#000';
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  sg.beginPath();
  for (const p of polys) for (const ring of p) ring.forEach(([lng, lat], i) => { const x = mx(lng, Z + 1) - X0 * SC, y = my(lat, Z + 1) - Y0 * SC; i ? sg.lineTo(x, y) : sg.moveTo(x, y); });
  sg.fill('evenodd');
}
const side = sg.getImageData(0, 0, OW, OH).data;
// stats per side
const st = [0, 1].map(() => ({ n: 0, L: 0, L2: 0, g: 0, g2: 0 }));
const Lr = new Float32Array(OW * OH), Gr = new Float32Array(OW * OH), Sr = new Float32Array(OW * OH), A = new Uint8Array(OW * OH);
for (let i = 0; i < OW * OH; i++) {
  const a = img[i * 4 + 3]; if (a < 200) continue; A[i] = 1;
  const r = img[i * 4] / 255, g = img[i * 4 + 1] / 255, b = img[i * 4 + 2] / 255;
  const L = 0.3 * r + 0.55 * g + 0.15 * b, gr = g - (r + b) / 2, mxx = Math.max(r, g, b), mn = Math.min(r, g, b);
  Lr[i] = L; Gr[i] = gr; Sr[i] = mxx > 0 ? (mxx - mn) / mxx : 0;
  const s = st[side[i * 4] > 127 ? 1 : 0]; s.n++; s.L += L; s.L2 += L * L; s.g += gr; s.g2 += gr * gr;
}
for (const s of st) { s.L /= s.n; s.Ls = Math.sqrt(s.L2 / s.n - s.L * s.L); s.g /= s.n; s.gs = Math.sqrt(s.g2 / s.n - s.g * s.g); }
console.log(st);
const forestO = new Float32Array(OW * OH), rockO = new Float32Array(OW * OH), waterO = new Float32Array(OW * OH);
const hAt = (ox, oy) => Hs[Math.min(GH - 1, oy >> 1) * GW + Math.min(GW - 1, ox >> 1)];
for (let y = 0; y < OH; y++) for (let x = 0; x < OW; x++) {
  const i = y * OW + x; if (!A[i]) continue;
  const s = st[side[i * 4] > 127 ? 1 : 0];
  const zl = (Lr[i] - s.L) / s.Ls, zg = (Gr[i] - s.g) / s.gs;
  const h = hAt(x, y);
  // forest: darker than usual, not desaturated grey rock; trees stop around 2300 m
  let f = Math.min(1, Math.max(0, (-zl - 0.45) / 0.8)) * Math.min(1, Math.max(0.35, 0.6 + zg * 0.4)) * Math.min(1, Math.max(0, (2350 - h) / 250));
  forestO[i] = f;
  // bare rock / scree: bright, low saturation, high
  rockO[i] = Math.min(1, Math.max(0, (zl - 0.4) / 1.0)) * Math.min(1, Math.max(0, (h - 1900) / 300)) * (1 - Math.min(1, Sr[i] * 2.5));
  // water: very dark and bluish, not shadowed forest (blue >= green)
  const r = img[i * 4], g = img[i * 4 + 1], b = img[i * 4 + 2];
  waterO[i] = (zl < -1.7 && b >= g - 4 && b > r) ? 1 : 0;
}
const down = (src) => { const o = new Float32Array(GW * GH); for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { let s = 0; for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) s += src[(y * 2 + dy) * OW + x * 2 + dx]; o[y * GW + x] = s / 4; } return o; };
let forest = blur(down(forestO), GW, GH, 1.2), rock = blur(down(rockO), GW, GH, 1.5), water = blur(down(waterO), GW, GH, 0.8);

// ---- rivers: D8 flow accumulation on the smoothed DEM inside the territory
const Hr = blur(H, GW, GH, 2.0);
// priority-flood pit filling (outlets = territory rim) so flow never stalls in hollows
{
  const heap = []; const done = new Uint8Array(GW * GH);
  const push = (i, h) => { heap.push([h, i]); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let k = 0; for (;;) { const a = 2 * k + 1, b = a + 1; let m = k; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (b < heap.length && heap[b][0] < heap[m][0]) m = b; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return t; };
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const i = y * GW + x; if (!M[i]) continue; let rim = false; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= GW || Y >= GH || !M[Y * GW + X]) rim = true; } if (rim) { done[i] = 1; push(i, Hr[i]); } }
  while (heap.length) { const [h, i] = pop(); const x = i % GW, y = (i / GW) | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= GW || Y >= GH) continue; const j = Y * GW + X; if (done[j] || !M[j]) continue; done[j] = 1; if (Hr[j] <= h) Hr[j] = h + 0.01; push(j, Hr[j]); } }
}
const idx = [...Array(GW * GH).keys()].filter((i) => M[i]).sort((a, b) => Hr[b] - Hr[a]);
const acc = new Float32Array(GW * GH), down8 = new Int32Array(GW * GH).fill(-1);
for (const i of idx) {
  acc[i] += 1; const x = i % GW, y = (i / GW) | 0; let best = -1, bd = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue; const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= GW || Y >= GH) continue;
    const j = Y * GW + X; const d = (Hr[i] - Hr[j]) / Math.hypot(dx, dy); if (d > bd) { bd = d; best = j; }
  }
  down8[i] = best; if (best >= 0 && M[best]) acc[best] += acc[i];
}
// trace the river tree from the outlet(s): main stem = follow max-accumulation upstream
const up = new Map(); for (const i of idx) { const d = down8[i]; if (d >= 0) { if (!up.has(d)) up.set(d, []); up.get(d).push(i); } }
const TH = 1800; // cells (~9 km²)
const rivers = [];
function trace(start) {
  const line = [start]; let cur = start;
  for (;;) {
    const ups = (up.get(cur) || []).filter((j) => acc[j] > TH).sort((a, b) => acc[b] - acc[a]);
    if (!ups.length) break;
    for (const t of ups.slice(1)) if (acc[t] > TH * 3.5) rivers.push(trace(t));
    cur = ups[0]; line.push(cur);
  }
  return line;
}
let outlet = 0; for (const i of idx) if (acc[i] > acc[outlet]) outlet = i;
rivers.unshift(trace(outlet));
const polylines = rivers.filter((l) => l.length > 25).map((l) => {
  const pts = l.map((i) => [i % GW, (i / GW) | 0]);
  // smooth + decimate
  const sm = pts.map((p, k) => { let sx = 0, sy = 0, n = 0; for (let d = -4; d <= 4; d++) { const q = pts[Math.min(pts.length - 1, Math.max(0, k + d))]; sx += q[0]; sy += q[1]; n++; } return [+(sx / n).toFixed(1), +(sy / n).toFixed(1)]; });
  return sm.filter((_, k) => k % 3 === 0 || k === sm.length - 1).map((p, k) => [p[0], p[1], Math.round(acc[l[Math.min(l.length - 1, k * 3)]])]);
});
console.log('rivers', polylines.length, polylines.map((p) => p.length));
// river strip into water channel
{
  const c = createCanvas(GW, GH), g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, GW, GH);
  g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineJoin = 'round';
  polylines.forEach((pl, n) => { g.lineWidth = n === 0 ? 4.5 : 2.6; g.beginPath(); pl.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); });
  const d = g.getImageData(0, 0, GW, GH).data; for (let i = 0; i < GW * GH; i++) water[i] = Math.max(water[i], d[i * 4] / 255);
}
function writeWebp(name, fill) {
  const c = createCanvas(GW, GH), g = c.getContext('2d'), id = g.createImageData(GW, GH);
  for (let i = 0; i < GW * GH; i++) { const [r, gg, b] = fill(i); id.data[i * 4] = r; id.data[i * 4 + 1] = gg; id.data[i * 4 + 2] = b; id.data[i * 4 + 3] = 255; }
  g.putImageData(id, 0, 0);
  const png = `${OUT}/${name}.png`; fs.writeFileSync(png, c.toBuffer('image/png'));
  execFileSync('cwebp', ['-quiet', '-lossless', '-z', '9', png, '-o', `${OUT}/${name}.webp`]); fs.unlinkSync(png);
}
const cl = (v) => Math.max(0, Math.min(255, Math.round(v)));
writeWebp('relief', (i) => { const h = Math.max(0, Math.round(Hs[i])); return [h >> 8, h & 255, cl(Ms[i] * 255)]; });
writeWebp('cover', (i) => [cl(forest[i] * 255 * M[i]), cl(rock[i] * 255 * M[i]), cl(water[i] * 255 * M[i])]);
fs.writeFileSync(`${OUT}/meta.json`, JSON.stringify({ z: Z, x0: X0, y0: Y0, w: GW, h: GH, rivers: polylines }));
console.log('done');
