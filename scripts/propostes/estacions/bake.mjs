// Estacions — offline bake: DEM + outline SDF + rivers + land cover (from orthophoto, information only)
// Run from repo root:  node scripts/propostes/estacions/bake.mjs [debugDir]
// Writes public/propostes/estacions/data/{terrain.webp,cover.webp,meta.json}
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'fs';
import { execFileSync } from 'child_process';

const OUT = 'public/propostes/estacions/data';
const DBG = process.argv[2] || null;
fs.mkdirSync(OUT, { recursive: true });

const Z = 11, TX0 = 1032, TY0 = 755, NTX = 5, NTY = 4;
const FW = NTX * 256, FH = NTY * 256;

async function readTile(path) {
  if (!fs.existsSync(path)) return null;
  const im = await loadImage(fs.readFileSync(path));
  const c = createCanvas(im.width, im.height), g = c.getContext('2d');
  g.drawImage(im, 0, 0);
  return g.getImageData(0, 0, im.width, im.height).data;
}

// ---------- DEM + inset ----------
const demF = new Float32Array(FW * FH);
const inset = new Uint8Array(FW * FH);
for (let tx = 0; tx < NTX; tx++) for (let ty = 0; ty < NTY; ty++) {
  const d = await readTile(`public/tiles/v2/dem/${Z}/${TX0 + tx}/${TY0 + ty}.webp`);
  const s = await readTile(`public/tiles/v2/inset/${Z}/${TX0 + tx}/${TY0 + ty}.webp`);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const i = (y * 256 + x) * 4, o = (ty * 256 + y) * FW + tx * 256 + x;
    if (d) demF[o] = Math.max(0, d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768);
    if (s) inset[o] = (s[i] * 256 + s[i + 1] + s[i + 2] / 256 - 32768) > 1 ? 1 : 0;
  }
}
let bx0 = FW, by0 = FH, bx1 = 0, by1 = 0;
for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) if (inset[y * FW + x]) {
  bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y);
}
const PAD = 14;
const CX0 = bx0 - PAD, CY0 = by0 - PAD;
let W = bx1 - bx0 + 1 + PAD * 2, H = by1 - by0 + 1 + PAD * 2;
W = Math.ceil(W / 4) * 4; H = Math.ceil(H / 4) * 4;
console.log('crop', CX0, CY0, W, H);

// ---------- outline mask at 4x from municipalities, signed distance ----------
const geo = JSON.parse(fs.readFileSync('public/data/municipalities.geojson', 'utf8'));
const SS = 4;
const lng2px = (lng) => ((lng + 180) / 360) * 256 * 2 ** Z - TX0 * 256 - CX0;
const lat2px = (lat) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** Z - TY0 * 256 - CY0; };
function rasterPolys(filter, scale, w, h) {
  const c = createCanvas(w, h), g = c.getContext('2d');
  g.fillStyle = '#fff';
  for (const f of geo.features) {
    if (!filter(f)) continue;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) {
      g.beginPath();
      for (const ring of poly) ring.forEach(([lo, la], k) => { const X = lng2px(lo) * scale, Y = lat2px(la) * scale; k ? g.lineTo(X, Y) : g.moveTo(X, Y); });
      g.fill('evenodd');
    }
  }
  return g.getImageData(0, 0, w, h).data;
}
const W4 = W * SS, H4 = H * SS;
const m4 = rasterPolys(() => true, SS, W4, H4);
// 1D squared EDT (Felzenszwalb)
function edt1(f, n, d, v, z) {
  let k = 0; v[0] = 0; z[0] = -1e20; z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = 1e20;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) ** 2 + f[v[k]]; }
}
function edt(inside, w, h) { // distance from each pixel to nearest pixel where inside==1
  const INF = 1e20, g = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = inside[i] ? 0 : INF;
  const n = Math.max(w, h), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = g[y * w + x]; edt1(f, h, d, v, z); for (let y = 0; y < h; y++) g[y * w + x] = d[y]; }
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = g[y * w + x]; edt1(f, w, d, v, z); for (let x = 0; x < w; x++) g[y * w + x] = Math.sqrt(d[x]); }
  return g;
}
const in4 = new Uint8Array(W4 * H4), out4 = new Uint8Array(W4 * H4);
for (let i = 0; i < W4 * H4; i++) in4[i] = m4[i * 4 + 3] > 127 ? 1 : 0;
{ // fill slivers between municipalities: outside = only what is reachable from the border
  const seen = new Uint8Array(W4 * H4), stack = [];
  for (let x = 0; x < W4; x++) { stack.push(x, (H4 - 1) * W4 + x); }
  for (let y = 0; y < H4; y++) { stack.push(y * W4, y * W4 + W4 - 1); }
  while (stack.length) {
    const i = stack.pop(); if (seen[i] || in4[i]) continue; seen[i] = 1;
    const x = i % W4, y = (i / W4) | 0;
    if (x > 0) stack.push(i - 1); if (x < W4 - 1) stack.push(i + 1); if (y > 0) stack.push(i - W4); if (y < H4 - 1) stack.push(i + W4);
  }
  for (let i = 0; i < W4 * H4; i++) { if (!seen[i]) in4[i] = 1; out4[i] = in4[i] ? 0 : 1; }
}
const dOut = edt(in4, W4, H4), dIn = edt(out4, W4, H4);
const sdf = new Float32Array(W * H); // px at 1x, positive inside
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  let s = 0;
  for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) { const k = (y * SS + j) * W4 + x * SS + i; s += in4[k] ? dIn[k] : -dOut[k]; }
  sdf[y * W + x] = s / (SS * SS) / SS;
}
// French side mask (IGN ortho)
const fr4 = rasterPolys((f) => String(f.properties.code).startsWith('66'), 1, W, H);
const french = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) french[i] = fr4[i * 4 + 3] > 127 ? 1 : 0;

// ---------- cropped DEM, filled outside by nearest ----------
const hgt = new Float32Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const fx = x + CX0, fy = y + CY0;
  hgt[y * W + x] = (fx >= 0 && fy >= 0 && fx < FW && fy < FH) ? demF[fy * FW + fx] : 0;
}
{ // fill zeros by iterative dilation
  let todo = true, it = 0;
  while (todo && it < 400) {
    todo = false; it++;
    const src = hgt.slice();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (src[i] > 1) continue;
      let s = 0, n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H && src[Y * W + X] > 1) { s += src[Y * W + X]; n++; } }
      if (n) hgt[i] = s / n; else todo = true;
    }
  }
}
// light smoothing to kill SRTM speckle on the plain (keeps ridges)
function blur(a, w, h, r) {
  const t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const X = Math.min(w - 1, Math.max(0, x + k)); s += a[y * w + X]; n++; } t[y * w + x] = s / n; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const Y = Math.min(h - 1, Math.max(0, y + k)); s += t[Y * w + x]; n++; } o[y * w + x] = s / n; }
  return o;
}
const hb = blur(hgt, W, H, 1);
for (let i = 0; i < W * H; i++) hgt[i] = hgt[i] * 0.55 + hb[i] * 0.45;

// slope (degrees) at 56 m/px
const MPX = 156543.03 / 2 ** Z * Math.cos((42.42 * Math.PI) / 180);
const slope = new Float32Array(W * H);
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
  const i = y * W + x;
  const gx = (hgt[i + 1] - hgt[i - 1]) / (2 * MPX), gy = (hgt[i + W] - hgt[i - W]) / (2 * MPX);
  slope[i] = (Math.atan(Math.hypot(gx, gy)) * 180) / Math.PI;
}

// ---------- rivers: priority-flood + D8 accumulation ----------
const filled = hgt.slice();
const N = W * H;
const inside = (i) => sdf[i] > -1;
{
  // binary heap priority flood from the territory edge
  const heap = [], done = new Uint8Array(N);
  const push = (i) => { heap.push(i); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (filled[heap[p]] <= filled[heap[k]]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && filled[heap[l]] < filled[heap[m]]) m = l; if (r < heap.length && filled[heap[r]] < filled[heap[m]]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  for (let i = 0; i < N; i++) if (!inside(i)) { done[i] = 1; }
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x; if (done[i]) continue;
    if (!inside(i - 1) || !inside(i + 1) || !inside(i - W) || !inside(i + W)) { done[i] = 1; push(i); }
  }
  while (heap.length) {
    const i = pop(), x = i % W, y = (i / W) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue; const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const j = Y * W + X; if (done[j]) continue; done[j] = 1;
      if (filled[j] <= filled[i]) filled[j] = filled[i] + 0.01;
      push(j);
    }
  }
}
const recv = new Int32Array(N).fill(-1);
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
  const i = y * W + x; if (!inside(i)) continue;
  let best = -1, bd = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue; const j = (y + dy) * W + x + dx;
    const drop = (filled[i] - filled[j]) / Math.hypot(dx, dy);
    if (drop > bd) { bd = drop; best = j; }
  }
  recv[i] = best;
}
const order = Array.from({ length: N }, (_, i) => i).filter(inside).sort((a, b) => filled[b] - filled[a]);
const acc = new Float32Array(N);
for (const i of order) { acc[i] += 1; if (recv[i] >= 0) acc[recv[i]] += acc[i]; }
// river half-width (px) per river pixel
const RTH = 2200;
const rw = new Float32Array(N);
for (let i = 0; i < N; i++) if (acc[i] > RTH && sdf[i] > 0) rw[i] = 0.3 + 0.26 * Math.log10(acc[i] / RTH);
// draw rivers as segments i -> recv[i] into a distance field (normalised by half-width)
const rdn = new Float32Array(N).fill(9);
const rsz = new Float32Array(N);
for (let i = 0; i < N; i++) {
  if (!rw[i]) continue; const j = recv[i]; if (j < 0) continue;
  const ax = i % W + 0.5, ay = ((i / W) | 0) + 0.5, bx = j % W + 0.5, by = ((j / W) | 0) + 0.5;
  const w0 = rw[i], R = 6;
  for (let y = Math.floor(Math.min(ay, by) - R); y <= Math.ceil(Math.max(ay, by) + R); y++) for (let x = Math.floor(Math.min(ax, bx) - R); x <= Math.ceil(Math.max(ax, bx) + R); x++) {
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const px = x + 0.5, py = y + 0.5, vx = bx - ax, vy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy)));
    const d = Math.hypot(px - ax - vx * t, py - ay - vy * t) / w0;
    const k = y * W + x; if (d < rdn[k]) { rdn[k] = d; rsz[k] = Math.log10(acc[i] / RTH); }
  }
}

// ---------- orthophoto z12 → 1x colour + texture ----------
const OW = W * 2, OH = H * 2;
const ortho = new Float32Array(OW * OH * 4);
for (let tx = 2064; tx <= 2073; tx++) for (let ty = 1510; ty <= 1517; ty++) {
  const d = await readTile(`public/tiles/v2/imagery/12/${tx}/${ty}.webp`); if (!d) continue;
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const X = (tx - 2064) * 256 + x - CX0 * 2 - TX0 * 0, Y = (ty - 1510) * 256 + y - CY0 * 2;
    if (X < 0 || Y < 0 || X >= OW || Y >= OH) continue;
    const i = (y * 256 + x) * 4, o = (Y * OW + X) * 4;
    ortho[o] = d[i]; ortho[o + 1] = d[i + 1]; ortho[o + 2] = d[i + 2]; ortho[o + 3] = d[i + 3];
  }
}
const col = new Float32Array(N * 3), tex = new Float32Array(N), okc = new Uint8Array(N);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  let r = 0, g = 0, b = 0, a = 0, l2 = 0, l1 = 0, n = 0;
  for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) {
    const o = ((y * 2 + j) * OW + x * 2 + k) * 4; if (ortho[o + 3] < 200) continue;
    r += ortho[o]; g += ortho[o + 1]; b += ortho[o + 2]; const L = 0.3 * ortho[o] + 0.59 * ortho[o + 1] + 0.11 * ortho[o + 2]; l1 += L; l2 += L * L; n++;
  }
  const i = y * W + x; if (n < 3) continue;
  okc[i] = 1; col[i * 3] = r / n; col[i * 3 + 1] = g / n; col[i * 3 + 2] = b / n; tex[i] = Math.sqrt(Math.max(0, l2 / n - (l1 / n) ** 2));
}
// per-side normalisation of luminance & greenness
const feat = { L: new Float32Array(N), G: new Float32Array(N), S: new Float32Array(N) };
for (let i = 0; i < N; i++) { if (!okc[i]) continue; const r = col[i * 3], g = col[i * 3 + 1], b = col[i * 3 + 2]; feat.L[i] = 0.3 * r + 0.59 * g + 0.11 * b; feat.G[i] = g - (r + b) / 2; feat.S[i] = Math.max(r, g, b) - Math.min(r, g, b); }
for (const side of [0, 1]) for (const k of ['L', 'G', 'S']) {
  let s = 0, s2 = 0, n = 0; const a = feat[k];
  for (let i = 0; i < N; i++) if (okc[i] && french[i] === side && sdf[i] > 2) { s += a[i]; s2 += a[i] * a[i]; n++; }
  const m = s / n, sd = Math.sqrt(s2 / n - m * m);
  for (let i = 0; i < N; i++) if (okc[i] && french[i] === side) a[i] = (a[i] - m) / sd;
}
// ---------- classification (soft) ----------
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const forest = new Float32Array(N), field = new Float32Array(N), rock = new Float32Array(N), water = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const h = hgt[i], sl = slope[i];
  if (!okc[i]) { field[i] = 0; continue; }
  const L = feat.L[i], G = feat.G[i];
  forest[i] = sm(-0.15, -0.75, L + 0.15 * G) * (1 - sm(2350, 2550, h));
  rock[i] = Math.min(1, Math.max(sm(1.1, 1.9, L - 0.4 * G) * sm(2050, 2350, h), sm(32, 44, sl) * sm(1750, 2150, h)) + sm(2550, 2800, h) * 0.7 * sm(14, 30, sl)) * (1 - forest[i]);
  water[i] = sm(-1.4, -2.0, L) * (1 - sm(1.5, 4, sl)) * sm(1550, 1700, h);
  field[i] = sm(1420, 1250, h) * sm(7, 3, sl) * (1 - forest[i] * 0.85);
}
// lakes: reinforce flat dark pockets; add the Estany de Puigcerdà
{
  const ex = lng2px(1.9255), ey = lat2px(42.4335);
  for (let y = Math.floor(ey - 3); y <= ey + 3; y++) for (let x = Math.floor(ex - 3); x <= ex + 3; x++) {
    const d = Math.hypot((x + 0.5 - ex) / 1.6, (y + 0.5 - ey) / 1.1); const i = y * W + x; water[i] = Math.max(water[i], sm(1.0, 0.6, d)); forest[i] *= 1 - water[i];
  }
}
const fb = blur(forest, W, H, 1);
for (let i = 0; i < N; i++) forest[i] = Math.max(0, Math.min(1, forest[i] * 0.6 + fb[i] * 0.4));

// ---------- pack & write ----------
import sharp from 'sharp';
async function writeWebp(name, w, h, fn) { // RGB only (no alpha: avoids premultiplication anywhere)
  const buf = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) { const v = fn(i); buf[i * 3] = v[0]; buf[i * 3 + 1] = v[1]; buf[i * 3 + 2] = v[2]; }
  const png = `${DBG || '/tmp'}/_${name}.png`;
  await sharp(buf, { raw: { width: w, height: h, channels: 3 } }).png().toFile(png);
  if (!name.startsWith('dbg')) execFileSync('cwebp', ['-quiet', '-lossless', '-exact', '-z', '9', png, '-o', `${OUT}/${name}.webp`]);
  return png;
}
let hmin = 1e9, hmax = 0; for (let i = 0; i < N; i++) if (sdf[i] > 0) { hmin = Math.min(hmin, hgt[i]); hmax = Math.max(hmax, hgt[i]); }
const HS = 20; // height units: h*20
await writeWebp('terrain', W, H, (i) => {
  const q = Math.max(0, Math.min(65535, Math.round(hgt[i] * HS)));
  return [q >> 8, q & 255, Math.max(0, Math.min(255, Math.round(128 + sdf[i] * 12)))];
});
const q8 = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
await writeWebp('cover', W, H, (i) => [q8(forest[i]), q8(field[i]), q8(rock[i])]);
await writeWebp('water', W, H, (i) => [Math.max(0, Math.min(255, Math.round(rdn[i] * 28))), q8(water[i]), Math.max(0, Math.min(255, Math.round(rsz[i] * 85)))]);
const meta = { W, H, cropX: CX0 + TX0 * 256, cropY: CY0 + TY0 * 256, zoom: Z, mpx: MPX, heightScale: HS, hmin, hmax, sdfScale: 12, riverScale: 28 };
fs.writeFileSync(`${OUT}/meta.json`, JSON.stringify(meta));
console.log(meta);
if (DBG) {
  const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
  await writeWebp('dbg_cover', W, H, (i) => {
    if (sdf[i] < 0) return [60, 60, 70];
    let c = [150, 200, 90];
    c = mix(c, [230, 200, 90], field[i]); c = mix(c, [30, 80, 60], forest[i]); c = mix(c, [150, 140, 150], rock[i]); c = mix(c, [40, 90, 200], water[i]);
    if (rdn[i] < 1) c = [40, 120, 230];
    return c.map(Math.round);
  });
}
