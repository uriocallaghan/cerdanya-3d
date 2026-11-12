// Kamishibai — offline land-cover map for the card painter.
// Run from the repo root:  node scripts/propostes/kamishibai/build.mjs [debugDir]
// Reads the z12 orthophoto (as information only), the z11 DEM and the municipality
// polygons; writes public/propostes/kamishibai/cover.png: a 2560×2048 grey image on
// the z11 grid (2 px per z11 pixel) whose value is a class id:
//   0 outside · 1 meadow · 2 forest · 3 rock · 4 village · 5 water · 6 hay field · 7 dark meadow
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'fs';

const DBG = process.argv[2];
const W = 2560, H = 2048, X0 = 2064, Y0 = 1510; // z12 tile origin (= z11 1032,755)
const out = 'public/propostes/kamishibai/cover.png';

// ---------- imagery ----------
const ic = createCanvas(W, H), ig = ic.getContext('2d');
for (let tx = 0; tx < 10; tx++) for (let ty = 0; ty < 8; ty++) {
  const p = `public/tiles/v2/imagery/12/${X0 + tx}/${Y0 + ty}.webp`;
  if (fs.existsSync(p)) ig.drawImage(await loadImage(p), tx * 256, ty * 256);
}
const img = ig.getImageData(0, 0, W, H).data;

// ---------- DEM (z11, upsampled ×2 bilinear) ----------
const dc = createCanvas(1280, 1024), dg = dc.getContext('2d');
for (let tx = 0; tx < 5; tx++) for (let ty = 0; ty < 4; ty++)
  dg.drawImage(await loadImage(`public/tiles/v2/dem/11/${1032 + tx}/${755 + ty}.webp`), tx * 256, ty * 256);
const dd = dg.getImageData(0, 0, 1280, 1024).data;
const dem = new Float32Array(1280 * 1024);
for (let i = 0; i < dem.length; i++) {
  const h = dd[i * 4] * 256 + dd[i * 4 + 1] + dd[i * 4 + 2] / 256 - 32768;
  dem[i] = h > 1 ? h : 0;
}
const demAt = (x, y) => { // x,y in z12 px
  const fx = Math.min(1278.999, Math.max(0, x / 2 - 0.25)), fy = Math.min(1022.999, Math.max(0, y / 2 - 0.25));
  const ix = fx | 0, iy = fy | 0, ax = fx - ix, ay = fy - iy, i = iy * 1280 + ix;
  return (dem[i] * (1 - ax) + dem[i + 1] * ax) * (1 - ay) + (dem[i + 1280] * (1 - ax) + dem[i + 1281] * ax) * ay;
};

// ---------- source mask: Spanish (ICGC) vs French (IGN) orthophoto ----------
const lon2x = (lon) => ((lon + 180) / 360) * 4096 * 256 - X0 * 256;
const lat2y = (lat) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 4096 * 256 - Y0 * 256; };
const mc = createCanvas(W, H), mg = mc.getContext('2d');
mg.fillStyle = '#000'; mg.fillRect(0, 0, W, H);
const muni = JSON.parse(fs.readFileSync('public/data/municipalities.geojson', 'utf8'));
for (const f of muni.features) {
  mg.fillStyle = f.properties.code.startsWith('66') ? '#f00' : '#0f0';
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  mg.beginPath();
  for (const poly of polys) for (const ring of poly) ring.forEach(([lo, la], k) => (k ? mg.lineTo : mg.moveTo).call(mg, lon2x(lo), lat2y(la)));
  mg.fill('evenodd');
}
const msk = mg.getImageData(0, 0, W, H).data;

// ---------- features ----------
const N = W * H;
const L = new Float32Array(N), G = new Float32Array(N), Sat = new Float32Array(N), B = new Float32Array(N);
const src = new Uint8Array(N); // 0 none, 1 es, 2 fr
for (let i = 0; i < N; i++) {
  const a = img[i * 4 + 3];
  src[i] = a < 128 ? 0 : msk[i * 4] > 128 ? 2 : msk[i * 4 + 1] > 128 ? 1 : (msk[i * 4 + 0] + msk[i * 4 + 1] > 0 ? 1 : 2);
  const r = img[i * 4] / 255, g = img[i * 4 + 1] / 255, b = img[i * 4 + 2] / 255;
  L[i] = 0.3 * r + 0.55 * g + 0.15 * b;
  G[i] = g - (r + b) / 2;
  B[i] = b - (r + g) / 2;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  Sat[i] = mx > 0 ? (mx - mn) / mx : 0;
}
function blur(a, r) { // box blur ×2
  const t = new Float32Array(N), o = new Float32Array(N);
  for (let pass = 0; pass < 2; pass++) {
    const s = pass ? o : a;
    for (let y = 0; y < H; y++) { let acc = 0; const row = y * W;
      for (let x = -r; x < W; x++) { if (x + r < W) acc += s[row + x + r]; if (x - r - 1 >= 0) acc -= s[row + x - r - 1]; if (x >= 0) t[row + x] = acc / (2 * r + 1); } }
    for (let x = 0; x < W; x++) { let acc = 0;
      for (let y = -r; y < H; y++) { if (y + r < H) acc += t[(y + r) * W + x]; if (y - r - 1 >= 0) acc -= t[(y - r - 1) * W + x]; if (y >= 0) o[y * W + x] = acc / (2 * r + 1); } }
    if (!pass) a = o.slice();
  }
  return o;
}
const Lb = blur(L, 2), Lloc = blur(L, 24), Gb = blur(G, 2), Sb = blur(Sat, 2), Bb = blur(B, 2);
const tex = new Float32Array(N); for (let i = 0; i < N; i++) tex[i] = Math.abs(L[i] - Lb[i]);
const texb = blur(tex, 3);

// per-source percentiles of luminance
function pct(sel, arr, qs) {
  const v = []; for (let i = 0; i < N; i += 7) if (sel(i)) v.push(arr[i]);
  v.sort((a, b) => a - b); return qs.map((q) => v[Math.floor(q * (v.length - 1))]);
}
const P = {};
for (const s of [1, 2]) P[s] = pct((i) => src[i] === s, Lb, [0.05, 0.25, 0.32, 0.5, 0.75, 0.92]);
console.log('luminance percentiles', P);

const cls = new Uint8Array(N);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x, s = src[i];
  if (!s) { cls[i] = 0; continue; }
  const [p05, p25, p32, p50, p75, p92] = P[s];
  const l = Lb[i], h = demAt(x, y);
  const rel = (l - p50) / (p75 - p25 + 1e-6);
  let c = 1;
  const dark = l < (s === 1 ? p32 : p25) && l < Lloc[i] * 1.02;
  if (dark) c = 2;
  if (s === 1 && rel < -0.2 && Gb[i] > 0.0) c = 2;
  if (h > 2250 && l > p50 && Sb[i] < 0.28) c = 3;
  if (h > 2450 && l > p32 && Sb[i] < 0.33) c = 3;
  if (s === 1 && h < 1300 && c === 1 && rel > 0.35 && Sb[i] > 0.25) c = 6; // dry/mown fields on the plain
  if (s === 2 && h < 1500 && c === 1 && rel > 0.55 && Sb[i] < 0.3 && texb[i] < 0.03) c = 6;
  if (c === 1 && l < p50 && s === 2) c = 7;
  cls[i] = c;
}

// lakes: also flat & dark at altitude (Bulloses, Lanós…) — check DEM flatness
for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
  const i = y * W + x; if (!src[i]) continue;
  const h = demAt(x, y); if (h < 1500) continue;
  const g = Math.abs(demAt(x + 2, y) - demAt(x - 2, y)) + Math.abs(demAt(x, y + 2) - demAt(x, y - 2));
  if (y < 800 && g < 1.5 && Lb[i] < P[src[i]][1] && Bb[i] > -0.04) cls[i] = 5;
}

// ---------- rivers from DEM flow accumulation (z11) ----------
const DW = 1280, DH = 1024;
// priority-flood fill so flow never stalls
const filled = Float32Array.from(dem);
const done = new Uint8Array(DW * DH);
class Heap { constructor() { this.k = []; this.v = []; } push(k, v) { const a = this.k, b = this.v; let i = a.length; a.push(k); b.push(v); while (i) { const p = (i - 1) >> 1; if (a[p] <= k) break; a[i] = a[p]; b[i] = b[p]; i = p; } a[i] = k; b[i] = v; }
  pop() { const a = this.k, b = this.v, top = b[0], lk = a.pop(), lv = b.pop(); if (a.length) { let i = 0; for (;;) { let l = 2 * i + 1, r = l + 1, m = i, mk = lk; if (l < a.length && a[l] < mk) { m = l; mk = a[l]; } if (r < a.length && a[r] < mk) { m = r; } if (m === i) break; a[i] = a[m]; b[i] = b[m]; i = m; } a[i] = lk; b[i] = lv; } return top; } get size() { return this.k.length; } }
const hp = new Heap();
for (let i = 0; i < DW * DH; i++) { const x = i % DW, y = (i / DW) | 0;
  if (dem[i] <= 0) { done[i] = 1; continue; }
  let edge = x === 0 || y === 0 || x === DW - 1 || y === DH - 1;
  if (!edge) for (const d of [-1, 1, -DW, DW]) if (dem[i + d] <= 0) edge = true;
  if (edge) { done[i] = 1; hp.push(dem[i], i); } }
const order = [];
while (hp.size) { const i = hp.pop(); order.push(i); const x = i % DW, y = (i / DW) | 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= DW || yy >= DH) continue; const j = yy * DW + xx; if (done[j]) continue; done[j] = 1; filled[j] = Math.max(filled[j], filled[i] + 0.01); hp.push(filled[j], j); } }
const acc = new Float32Array(DW * DH).fill(1);
for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; const x = i % DW, y = (i / DW) | 0; let best = -1, bd = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= DW || yy >= DH) continue; const j = yy * DW + xx; if (dem[j] <= 0) continue; const d = (filled[i] - filled[j]) / Math.hypot(dx, dy); if (d > bd) { bd = d; best = j; } }
  if (best >= 0) acc[best] += acc[i]; }
// paint rivers into the class map (width grows with flow)
let nr = 0;
const riv = createCanvas(W, H), rg = riv.getContext('2d');
rg.fillStyle = '#000'; rg.fillRect(0, 0, W, H); rg.strokeStyle = '#fff'; rg.lineCap = 'round';
for (let i = 0; i < DW * DH; i++) {
  if (acc[i] < 4000 || dem[i] <= 0) continue; nr++;
  const x = i % DW, y = (i / DW) | 0;
  let best = -1, bd = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const j = (y + dy) * DW + x + dx; if (dem[j] <= 0) continue; const d = (filled[i] - filled[j]) / Math.hypot(dx, dy); if (d > bd) { bd = d; best = j; } }
  if (best < 0) continue;
  rg.lineWidth = acc[i] > 60000 ? 3.2 : acc[i] > 15000 ? 2.4 : 1.6;
  rg.beginPath(); rg.moveTo(x * 2 + 1, y * 2 + 1); rg.lineTo((best % DW) * 2 + 1, ((best / DW) | 0) * 2 + 1); rg.stroke();
}
const rd = rg.getImageData(0, 0, W, H).data;
for (let i = 0; i < N; i++) if (rd[i * 4] > 110 && src[i]) cls[i] = 5;
console.log('river cells', nr);

// small clean-up: majority filter 3×3 (keeps masses chunky, gouache-like)
const cl2 = cls.slice();
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
  const i = y * W + x; if (!cls[i] || cls[i] === 5) continue;
  const cnt = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) cnt[cls[i + dy * W + dx]]++;
  let m = cls[i], mc2 = cnt[m];
  for (let k = 1; k < 8; k++) if (k !== 5 && cnt[k] > mc2) { m = k; mc2 = cnt[k]; }
  cl2[i] = m;
}

const oc = createCanvas(W, H), og = oc.getContext('2d'), od = og.createImageData(W, H);
for (let i = 0; i < N; i++) { const v = cl2[i] * 32; od.data[i * 4] = od.data[i * 4 + 1] = od.data[i * 4 + 2] = v; od.data[i * 4 + 3] = 255; }
og.putImageData(od, 0, 0);
fs.writeFileSync(out, oc.toBuffer('image/png'));
console.log('wrote', out, fs.statSync(out).size);

if (DBG) {
  const pal = [[0, 0, 0], [150, 200, 90], [30, 85, 70], [170, 160, 170], [210, 80, 60], [60, 120, 220], [230, 200, 100], [110, 160, 80]];
  const vc = createCanvas(W, H), vg = vc.getContext('2d'), vd = vg.createImageData(W, H);
  for (let i = 0; i < N; i++) { const p = pal[cl2[i]]; vd.data[i * 4] = p[0]; vd.data[i * 4 + 1] = p[1]; vd.data[i * 4 + 2] = p[2]; vd.data[i * 4 + 3] = 255; }
  vg.putImageData(vd, 0, 0);
  const sc = createCanvas(1280, 1024); sc.getContext('2d').drawImage(vc, 0, 0, 1280, 1024);
  fs.writeFileSync(DBG + '/cover_dbg.png', sc.toBuffer('image/png'));
  const cr = createCanvas(1000, 800); cr.getContext('2d').drawImage(vc, 1100, 900, 1000, 800, 0, 0, 1000, 800);
  fs.writeFileSync(DBG + '/cover_crop.png', cr.toBuffer('image/png'));
  const cr2 = createCanvas(1000, 800); cr2.getContext('2d').drawImage(ic, 1100, 900, 1000, 800, 0, 0, 1000, 800);
  fs.writeFileSync(DBG + '/img_crop.png', cr2.toBuffer('image/png'));
}
