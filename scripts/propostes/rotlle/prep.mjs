// Offline preprocessing for «Rotlle de seda».
// Run from the repo root:  node scripts/propostes/rotlle/prep.mjs
// Produces, on the z11 DEM pixel grid (x 1032..1036, y 755..758 → 1280×1024 px):
//   public/propostes/rotlle/data/land.webp   R = forest density, G = bare rock / scree, B = water, A = 255
//   public/propostes/rotlle/data/rivers.json polylines [[x,y,acc],...] in z11 grid pixels (main streams only)
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'fs';
import { execFileSync } from 'child_process';

const root = process.cwd() + '/public';
const out = root + '/propostes/rotlle/data';
fs.mkdirSync(out, { recursive: true });
const W = 1280, H = 1024, X0 = 1032, Y0 = 755, Z = 11;

const dem = new Float32Array(W * H), inset = new Float32Array(W * H);
const rgb = new Uint8ClampedArray(W * H * 4);
async function tileData(path) {
  const im = await loadImage(path); const c = createCanvas(256, 256), x = c.getContext('2d'); x.drawImage(im, 0, 0);
  return x.getImageData(0, 0, 256, 256).data;
}
for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 5; tx++) {
  const d = await tileData(`${root}/tiles/v2/dem/11/${X0 + tx}/${Y0 + ty}.webp`);
  const di = await tileData(`${root}/tiles/v2/inset/11/${X0 + tx}/${Y0 + ty}.webp`);
  const im = await tileData(`${root}/tiles/v2/imagery/11/${X0 + tx}/${Y0 + ty}.webp`);
  for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
    const k = (j * 256 + i) * 4, g = (ty * 256 + j) * W + tx * 256 + i;
    dem[g] = d[k] * 256 + d[k + 1] + d[k + 2] / 256 - 32768;
    inset[g] = di[k] * 256 + di[k + 1] + di[k + 2] / 256 - 32768;
    rgb[g * 4] = im[k]; rgb[g * 4 + 1] = im[k + 1]; rgb[g * 4 + 2] = im[k + 2]; rgb[g * 4 + 3] = im[k + 3];
  }
}
const inside = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) inside[i] = inset[i] > 100 ? 1 : 0;

// --- sector mask (alta = IGN imagery, baixa = ICGC imagery) ---
const lon2x = (lon) => ((lon + 180) / 360 * (1 << Z) - X0) * 256;
const lat2y = (lat) => { const r = lat * Math.PI / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * (1 << Z) - Y0) * 256; };
const mun = JSON.parse(fs.readFileSync(root + '/data/municipalities.geojson'));
const mc = createCanvas(W, H), mx = mc.getContext('2d');
mx.fillStyle = '#000'; mx.fillRect(0, 0, W, H);
for (const f of mun.features) {
  mx.fillStyle = f.properties.sector === 'alta' ? '#f00' : '#0f0';
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  mx.beginPath();
  for (const p of polys) for (const ring of p) ring.forEach(([lo, la], i) => i ? mx.lineTo(lon2x(lo), lat2y(la)) : mx.moveTo(lon2x(lo), lat2y(la)));
  mx.fill('evenodd');
}
const md = mx.getImageData(0, 0, W, H).data;
const alta = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) alta[i] = md[i * 4] > 128 ? 1 : 0;

// --- land cover from imagery, normalised per source ---
const lum = new Float32Array(W * H), grn = new Float32Array(W * H), blu = new Float32Array(W * H);
for (let i = 0; i < W * H; i++) { const r = rgb[i * 4], g = rgb[i * 4 + 1], b = rgb[i * 4 + 2]; lum[i] = 0.3 * r + 0.55 * g + 0.15 * b; grn[i] = g - (r + b) / 2; blu[i] = b - r; }
function pct(sel, arr, q) { const v = []; for (let i = 0; i < W * H; i++) if (inside[i] && sel(i)) v.push(arr[i]); v.sort((a, b) => a - b); return v[Math.floor(q * (v.length - 1))]; }
const stats = {};
for (const s of [0, 1]) { const sel = (i) => alta[i] === s; stats[s] = { lo: pct(sel, lum, 0.05), md: pct(sel, lum, 0.5), hi: pct(sel, lum, 0.97) }; }
console.log('lum stats', stats);
// local mean of luminance (box blur) to separate forest from shadow-free fields
function boxBlur(src, r) {
  const tmp = new Float32Array(W * H), dst = new Float32Array(W * H);
  for (let y = 0; y < H; y++) { let s = 0; for (let x = -r; x <= r; x++) s += src[y * W + Math.min(W - 1, Math.max(0, x))]; for (let x = 0; x < W; x++) { tmp[y * W + x] = s / (2 * r + 1); s += src[y * W + Math.min(W - 1, x + r + 1)] - src[y * W + Math.max(0, x - r)]; } }
  for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[Math.min(H - 1, Math.max(0, y)) * W + x]; for (let y = 0; y < H; y++) { dst[y * W + x] = s / (2 * r + 1); s += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x]; } }
  return dst;
}
const slope = new Float32Array(W * H);
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; slope[i] = Math.hypot(dem[i + 1] - dem[i - 1], dem[i + W] - dem[i - W]) / (2 * 56.4); }
const land = new Uint8ClampedArray(W * H * 4);
const forestRaw = new Float32Array(W * H), rockRaw = new Float32Array(W * H), waterRaw = new Float32Array(W * H);
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
for (let i = 0; i < W * H; i++) {
  if (!inside[i] && dem[i] < 100) continue;
  const s = stats[alta[i]];
  const n = (lum[i] - s.lo) / (s.hi - s.lo); // 0 dark … 1 bright
  // forest: dark, not blue-water, below the treeline
  const tl = 1 - ss(2250, 2450, dem[i]);
  const warm = rgb[i * 4] - rgb[i * 4 + 1];
  forestRaw[i] = ss(0.30, 0.13, n) * ss(16, 4, warm) * tl * (blu[i] > 18 && slope[i] < 0.05 ? 0 : 1);
  rockRaw[i] = ss(0.62, 0.85, n) * ss(1900, 2300, dem[i]) + ss(0.7, 0.95, n) * ss(0.6, 1.0, slope[i]) * 0.6;
  waterRaw[i] = (n < 0.22 && slope[i] < 0.06 && blu[i] > -5) ? 1 : 0;
}
// water: keep only clusters of flat dark pixels with a flat local surface (lakes)
const fBl = boxBlur(forestRaw, 1), rBl = boxBlur(rockRaw, 1), wBl = boxBlur(waterRaw, 1);
for (let i = 0; i < W * H; i++) {
  land[i * 4] = Math.round(fBl[i] * 255);
  land[i * 4 + 1] = Math.round(Math.min(1, rBl[i]) * 255);
  land[i * 4 + 2] = wBl[i] > 0.6 ? 255 : 0;
  land[i * 4 + 3] = 255;
}
{
  const c = createCanvas(W, H), x = c.getContext('2d'); const id = x.createImageData(W, H); id.data.set(land); x.putImageData(id, 0, 0);
  fs.writeFileSync(out + '/land.png', await c.encode('png'));
  execFileSync('cwebp', ['-quiet', '-lossless', '-z', '9', out + '/land.png', '-o', out + '/land.webp']);
  fs.unlinkSync(out + '/land.png');
}

// --- rivers: priority-flood fill + D8 flow accumulation (inside the territory) ---
const filled = new Float32Array(W * H); for (let i = 0; i < W * H; i++) filled[i] = inside[i] ? dem[i] : -1;
// heap
const heapK = new Float32Array(W * H), heapI = new Int32Array(W * H); let hn = 0;
const push = (k, i) => { let j = hn++; while (j > 0) { const p = (j - 1) >> 1; if (heapK[p] <= k) break; heapK[j] = heapK[p]; heapI[j] = heapI[p]; j = p; } heapK[j] = k; heapI[j] = i; };
const pop = () => { const r = heapI[0], k = heapK[--hn], ii = heapI[hn]; let j = 0; for (;;) { let c = 2 * j + 1; if (c >= hn) break; if (c + 1 < hn && heapK[c + 1] < heapK[c]) c++; if (heapK[c] >= k) break; heapK[j] = heapK[c]; heapI[j] = heapI[c]; j = c; } heapK[j] = k; heapI[j] = ii; return r; };
const done = new Uint8Array(W * H);
const NB = [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1];
for (let i = 0; i < W * H; i++) { if (!inside[i]) continue; const x = i % W, y = (i / W) | 0; let edge = false; for (const o of NB) { const j = i + o; if (j < 0 || j >= W * H || !inside[j]) edge = true; } if (edge || x === 0 || y === 0 || x === W - 1 || y === H - 1) { push(filled[i], i); done[i] = 1; } }
const order = []; const recv = new Int32Array(W * H).fill(-1);
while (hn) {
  const i = pop(); order.push(i);
  for (const o of NB) { const j = i + o; if (j < 0 || j >= W * H || done[j] || !inside[j]) continue; if (Math.abs((j % W) - (i % W)) > 1) continue; done[j] = 1; if (filled[j] <= filled[i]) filled[j] = filled[i] + 1e-3; push(filled[j], j); }
}
// receivers: steepest descent on filled surface
for (const i of order) {
  let best = -1, bs = 0; const x = i % W;
  for (const o of NB) { const j = i + o; if (j < 0 || j >= W * H || !inside[j]) continue; if (Math.abs((j % W) - x) > 1) continue; const dd = (o === -1 || o === 1 || o === W || o === -W) ? 1 : Math.SQRT2; const s = (filled[i] - filled[j]) / dd; if (s > bs) { bs = s; best = j; } }
  recv[i] = best;
}
const acc = new Float32Array(W * H); for (let i = 0; i < W * H; i++) if (inside[i]) acc[i] = 1;
for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; if (recv[i] >= 0) acc[recv[i]] += acc[i]; }
// extract streams with acc > T as polylines (walk downstream from channel heads)
const T = 900; // ~2.9 km²
const isCh = (i) => acc[i] > T;
const nUp = new Int32Array(W * H);
for (let i = 0; i < W * H; i++) if (isCh(i) && recv[i] >= 0 && isCh(recv[i])) nUp[recv[i]]++;
const used = new Uint8Array(W * H);
const lines = [];
// heads: channel cells with no channel upstream
const heads = []; for (let i = 0; i < W * H; i++) if (isCh(i) && nUp[i] === 0) heads.push(i);
heads.sort((a, b) => acc[b] - acc[a]);
// process by starting at heads; each walk stops after joining an existing line (include the join point)
for (const h of heads) {
  const pts = []; let i = h;
  while (i >= 0 && isCh(i)) { pts.push([i % W, (i / W) | 0, Math.round(acc[i])]); if (used[i]) break; used[i] = 1; i = recv[i]; }
  if (pts.length > 6) lines.push(pts);
}
// simplify (keep every 2nd point + endpoints), round
const simp = lines.map((l) => l.filter((p, k) => k === 0 || k === l.length - 1 || k % 2 === 0));
fs.writeFileSync(out + '/rivers.json', JSON.stringify(simp));
console.log('rivers', simp.length, 'points', simp.reduce((s, l) => s + l.length, 0), 'max acc', acc.reduce((a,b)=>Math.max(a,b),0));
// debug picture
{
  const c = createCanvas(W, H), x = c.getContext('2d'); const id = x.createImageData(W, H);
  for (let i = 0; i < W * H; i++) { id.data[i * 4] = land[i * 4]; id.data[i * 4 + 1] = land[i * 4 + 1]; id.data[i * 4 + 2] = land[i * 4 + 2]; id.data[i * 4 + 3] = 255; if (!inside[i]) { id.data[i * 4 + 2] = 60; } }
  x.putImageData(id, 0, 0); x.strokeStyle = '#0ff';
  for (const l of simp) { x.lineWidth = Math.max(0.5, Math.log10(l[l.length - 1][2]) - 2); x.beginPath(); l.forEach((p, k) => k ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.stroke(); }
  if (process.argv[2]) fs.writeFileSync(process.argv[2] + '/prep-debug.png', await c.encode('png'));
}
