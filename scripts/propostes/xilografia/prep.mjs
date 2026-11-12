// Xilografia — offline preprocessing (run from the repo root):
//   node scripts/propostes/xilografia/prep.mjs
// Reads the shared DEM + orthophoto tiles and writes, into public/propostes/xilografia/data/:
//   land.webp   1280×1024 lossless, aligned with the z11 DEM mosaic (x 1032..1036, y 755..758)
//               R = forest, G = dry/ochre ground, B = open water   (smoothed, 0..255; no alpha, to survive premultiplication)
//   rivers.json stream polylines from D8 flow accumulation, in mosaic pixels, with accumulation
// The orthophoto is used only as information to carve the colour blocks; it is never shown.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import sharp from 'sharp';
import fs from 'fs';

const OUT = 'public/propostes/xilografia/data';
fs.mkdirSync(OUT, { recursive: true });
const W = 1280, H = 1024, X0 = 1032, Y0 = 755;

async function mosaic(kind, z, scale) {
  const n = 2 ** (z - 11);
  const c = createCanvas(W * n, H * n), g = c.getContext('2d');
  for (let x = X0 * n; x < (X0 + 5) * n; x++) for (let y = Y0 * n; y < (Y0 + 4) * n; y++) {
    const p = `public/tiles/v2/${kind}/${z}/${x}/${y}.webp`;
    if (fs.existsSync(p)) g.drawImage(await loadImage(p), (x - X0 * n) * 256, (y - Y0 * n) * 256);
  }
  return g.getImageData(0, 0, W * n, H * n).data;
}

// ---------- heights ----------
const dem = await mosaic('dem', 11);
const inset = await mosaic('inset', 11);
const hgt = new Float32Array(W * H), inside = new Uint8Array(W * H);
for (let i = 0; i < W * H; i++) {
  const m = dem[i * 4] * 256 + dem[i * 4 + 1] + dem[i * 4 + 2] / 256 - 32768;
  hgt[i] = m > 1 ? m : 0;
  const mi = inset[i * 4] * 256 + inset[i * 4 + 1] + inset[i * 4 + 2] / 256 - 32768;
  inside[i] = mi > 1 ? 1 : 0;
}

// ---------- side of the border (two orthophoto sources) ----------
const muni = JSON.parse(fs.readFileSync('public/data/municipalities.geojson', 'utf8'));
const lng2px = (l) => ((l + 180) / 360 * 2048 - X0) * 256;
const lat2px = (la) => { const r = la * Math.PI / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2048 - Y0) * 256; };
const sideC = createCanvas(W * 2, H * 2), sg = sideC.getContext('2d');
sg.fillStyle = '#000'; sg.fillRect(0, 0, W * 2, H * 2);
for (const f of muni.features) {
  const fr = /IGN|gouv/.test(f.properties.source || '') ;
  sg.fillStyle = fr ? '#fff' : '#000';
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  sg.beginPath();
  for (const poly of polys) for (const ring of poly) ring.forEach(([lo, la], k) => (k ? sg.lineTo : sg.moveTo).call(sg, lng2px(lo) * 2, lat2px(la) * 2));
  sg.fill('evenodd');
}
const side = sg.getImageData(0, 0, W * 2, H * 2).data;

// ---------- land cover from z12 orthophoto ----------
const ort = await mosaic('imagery', 12);
const W2 = W * 2, H2 = H * 2;
// per-side colour statistics (inside the outline only)
const st = [0, 1].map(() => ({ n: 0, s: [0, 0, 0], q: [0, 0, 0] }));
for (let i = 0; i < W2 * H2; i++) {
  if (ort[i * 4 + 3] < 250) continue;
  const s = st[side[i * 4] > 127 ? 1 : 0]; s.n++;
  for (let k = 0; k < 3; k++) { const v = ort[i * 4 + k]; s.s[k] += v; s.q[k] += v * v; }
}
const stat = st.map((s) => ({ m: s.s.map((v) => v / s.n), d: s.q.map((v, k) => Math.sqrt(v / s.n - (s.s[k] / s.n) ** 2)) }));
console.log('side stats', JSON.stringify(stat));
const ref = stat[0];
const cls = new Float32Array(W2 * H2 * 4);
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
  const i = y * W2 + x;
  if (ort[i * 4 + 3] < 250) continue;
  const s = stat[side[i * 4] > 127 ? 1 : 0];
  // normalise this side's colours to the reference side
  const c = [0, 1, 2].map((k) => ref.m[k] + (ort[i * 4 + k] - s.m[k]) / s.d[k] * ref.d[k]);
  const [r, g, b] = c;
  const L = 0.3 * r + 0.55 * g + 0.15 * b;
  const h = hgt[(y >> 1) * W + (x >> 1)];
  const zL = (L - (0.3 * ref.m[0] + 0.55 * ref.m[1] + 0.15 * ref.m[2])) / 40;
  const sat = Math.max(r, g, b) - Math.min(r, g, b);
  // forest: dark, not blue; fades out above the treeline
  let forest = sm(-0.15, -0.85, zL) * (1 - sm(2250, 2450, h)) * (1 - sm(8, -14, g - b));
  // water: bluish and dark
  const water = sm(4, 18, b - r) * sm(0.1, -0.8, zL) * sm(-6, 6, b - g);
  forest *= 1 - water;
  // dry ochre ground: warm and fairly bright
  const ochre = sm(14, 40, r - b) * sm(-0.4, 0.5, zL) * (1 - forest);
  // bare rock / scree: bright, unsaturated, high
  const rock = sm(0.3, 1.2, zL) * sm(40, 10, sat) * sm(1700, 2200, h);
  cls[i * 4] = forest; cls[i * 4 + 1] = ochre; cls[i * 4 + 2] = rock; cls[i * 4 + 3] = water;
}
// downsample 2× and blur (separable box ×3 ≈ gaussian)
const land = new Float32Array(W * H * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 4; k++) {
  let v = 0; for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) v += cls[((y * 2 + dy) * W2 + x * 2 + dx) * 4 + k];
  land[(y * W + x) * 4 + k] = v / 4;
}
function blur(a, r, ch) {
  const t = new Float32Array(W * H);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < H; y++) { let acc = 0; for (let x = -r; x <= r; x++) acc += a[(y * W + Math.min(W - 1, Math.max(0, x))) * 4 + ch];
      for (let x = 0; x < W; x++) { t[y * W + x] = acc / (2 * r + 1); acc += a[(y * W + Math.min(W - 1, x + r + 1)) * 4 + ch] - a[(y * W + Math.max(0, x - r)) * 4 + ch]; } }
    for (let x = 0; x < W; x++) { let acc = 0; for (let y = -r; y <= r; y++) acc += t[Math.min(H - 1, Math.max(0, y)) * W + x];
      for (let y = 0; y < H; y++) { a[(y * W + x) * 4 + ch] = acc / (2 * r + 1); acc += t[Math.min(H - 1, y + r + 1) * W + x] - t[Math.max(0, y - r) * W + x]; } }
  }
}
blur(land, 1, 0); blur(land, 1, 1); blur(land, 1, 2); blur(land, 1, 3);
const outPx = Buffer.alloc(W * H * 3);
const q = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255);
for (let i = 0; i < W * H; i++) { outPx[i * 3] = q(land[i * 4]); outPx[i * 3 + 1] = q(land[i * 4 + 1]); outPx[i * 3 + 2] = q(land[i * 4 + 3]); }
await sharp(outPx, { raw: { width: W, height: H, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(`${OUT}/land.webp`);

// ---------- rivers: priority-flood + D8 accumulation ----------
const N = W * H;
const fill = Float32Array.from(hgt);
const done = new Uint8Array(N);
// min-heap
const heap = []; const push = (i) => { heap.push(i); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (fill[heap[p]] <= fill[heap[k]]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && fill[heap[l]] < fill[heap[m]]) m = l; if (r < heap.length && fill[heap[r]] < fill[heap[m]]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
for (let i = 0; i < N; i++) if (inside[i]) { const x = i % W, y = (i / W) | 0; let edge = false; for (let d = 0; d < 8 && !edge; d++) { const nx = x + [1, -1, 0, 0, 1, 1, -1, -1][d], ny = y + [0, 0, 1, -1, 1, -1, 1, -1][d]; if (!inside[ny * W + nx]) edge = true; } if (edge) { done[i] = 1; push(i); } }
const order = [];
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1];
const dir = new Int32Array(N).fill(-1);
while (heap.length) {
  const i = pop(); order.push(i); const x = i % W, y = (i / W) | 0;
  for (let d = 0; d < 8; d++) { const j = (y + DY[d]) * W + x + DX[d]; if (!inside[j] || done[j]) continue; done[j] = 1; if (fill[j] <= fill[i]) fill[j] = fill[i] + 1e-3; dir[j] = i; push(j); }
}
// flow to lowest neighbour on the filled surface (dir from flood gives a valid tree; refine with steepest descent)
for (const i of order) { const x = i % W, y = (i / W) | 0; let best = dir[i], bs = 0; for (let d = 0; d < 8; d++) { const j = (y + DY[d]) * W + x + DX[d]; if (!inside[j]) continue; const s = (fill[i] - fill[j]) / (d < 4 ? 1 : 1.414); if (s > bs) { bs = s; best = j; } } dir[i] = best; }
const acc = new Float32Array(N); for (const i of order) acc[i] = inside[i] ? 1 : 0;
for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; if (dir[i] >= 0) acc[dir[i]] += acc[i]; }
const THR = 900; // cells (~2.9 km²)
const isS = (i) => inside[i] && acc[i] >= THR;
const hasUp = new Uint8Array(N); for (let i = 0; i < N; i++) if (isS(i) && dir[i] >= 0) hasUp[dir[i]] = 1;
const used = new Uint8Array(N); const lines = [];
const heads = []; for (let i = 0; i < N; i++) if (isS(i) && !hasUp[i]) heads.push(i);
heads.sort((a, b) => fill[b] - fill[a]);
// trace longest-first: sort heads by eventual length is costly; trace mainstem first by descending outlet acc
for (const h0 of heads) {
  const pts = []; let i = h0;
  while (i >= 0 && inside[i]) { pts.push([i % W, (i / W) | 0, Math.round(acc[i])]); if (used[i]) break; used[i] = 1; i = dir[i]; }
  if (pts.length > 3 && pts[pts.length - 1][2] >= 6000) lines.push(pts);
}
fs.writeFileSync(`${OUT}/rivers.json`, JSON.stringify(lines));
console.log('rivers', lines.length, 'max acc', acc.reduce((a, b) => Math.max(a, b), 0));
