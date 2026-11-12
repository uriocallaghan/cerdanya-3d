// Offline preprocessing for «Nit d'estiu».
// Packs the z11 DEM, an outline distance field and land cover (from the orthophoto + DEM,
// used only as information) into one lossless WebP: public/propostes/nit/terrain.webp
//   rows    0..1023  : R,G = height*20 (16 bit)   B = signed distance to outline (128 = edge, 8/px)
//   rows 1024..2047  : R = forest   G = water (rivers+lakes)   B = rock / bare
//   rows 2048..3071  : R = field tone (ortho lightness)  G = curvature (128 + 0.5*m)   B = moon shadow
// Run from the repo root: node scripts/propostes/nit/build.mjs [debugDir]
import { createCanvas, loadImage } from '@napi-rs/canvas';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const PUB = path.join(ROOT, 'public');
const OUT = path.join(PUB, 'propostes/nit/terrain.webp');
const DBG = process.argv[2] || null;
const X0 = 1032, Y0 = 755, NX = 5, NY = 4, W = NX * 256, H = NY * 256, N = W * H;
const Z = 11;

const gx = (lng, z) => ((lng + 180) / 360) * 256 * 2 ** z;
const gy = (lat, z) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** z; };

async function mosaic(dir, z, x0, y0, nx, ny) {
  const c = createCanvas(nx * 256, ny * 256), g = c.getContext('2d');
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const f = path.join(PUB, `tiles/v2/${dir}/${z}/${x0 + i}/${y0 + j}.webp`);
    if (!fs.existsSync(f)) continue;
    const buf = await sharp(f).png().toBuffer();
    g.drawImage(await loadImage(buf), i * 256, j * 256);
  }
  return g.getImageData(0, 0, nx * 256, ny * 256).data;
}

console.time('load');
const demPx = await mosaic('dem', Z, X0, Y0, NX, NY);
const insPx = await mosaic('inset', Z, X0, Y0, NX, NY);
const elev = new Float32Array(N), inside = new Uint8Array(N);
for (let i = 0; i < N; i++) {
  const r = demPx[i * 4], g = demPx[i * 4 + 1], b = demPx[i * 4 + 2];
  elev[i] = Math.max(0, r * 256 + g + b / 256 - 32768);
  const ri = insPx[i * 4], gi = insPx[i * 4 + 1], bi = insPx[i * 4 + 2];
  inside[i] = ri * 256 + gi + bi / 256 - 32768 > 1 ? 1 : 0;
}
// imagery at z12 (2x)
const IX0 = X0 * 2, IY0 = Y0 * 2, IW = W * 2, IH = H * 2;
const img = await mosaic('imagery', 12, IX0, IY0, NX * 2, NY * 2);
console.timeEnd('load');

// ---- side raster (baixa = ICGC, alta = IGN) at z12 resolution
const muni = JSON.parse(fs.readFileSync(path.join(PUB, 'data/municipalities.geojson'), 'utf8'));
const sc = createCanvas(IW, IH), sg = sc.getContext('2d');
sg.fillStyle = '#000'; sg.fillRect(0, 0, IW, IH);
for (const f of muni.features) {
  sg.fillStyle = f.properties.sector === 'baixa' ? '#fff' : '#000';
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  sg.beginPath();
  for (const poly of polys) for (const ring of poly) {
    ring.forEach(([lng, lat], k) => { const x = gx(lng, 12) - IX0 * 256, y = gy(lat, 12) - IY0 * 256; k ? sg.lineTo(x, y) : sg.moveTo(x, y); });
    sg.closePath();
  }
  sg.fill('evenodd');
}
const side = sg.getImageData(0, 0, IW, IH).data;

// ---- per-side colour normalisation
const st = [0, 1].map(() => ({ n: 0, s: [0, 0, 0], q: [0, 0, 0] }));
for (let i = 0; i < IW * IH; i++) {
  if (img[i * 4 + 3] < 250) continue;
  const S = st[side[i * 4] > 127 ? 1 : 0]; S.n++;
  for (let c = 0; c < 3; c++) { const v = img[i * 4 + c] / 255; S.s[c] += v; S.q[c] += v * v; }
}
for (const S of st) { S.m = S.s.map((v) => v / S.n); S.d = S.q.map((v, c) => Math.sqrt(v / S.n - S.m[c] ** 2)); }
const ref = st[1];
console.log('side stats', st.map((S) => ({ n: S.n, m: S.m.map((v) => v.toFixed(3)), d: S.d.map((v) => v.toFixed(3)) })));

// ---- elevation helpers at z11
const E = (x, y) => elev[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
const slope = new Float32Array(N);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const dx = (E(x + 1, y) - E(x - 1, y)) / (2 * 56.4), dy = (E(x, y + 1) - E(x, y - 1)) / (2 * 56.4);
  slope[y * W + x] = Math.sqrt(dx * dx + dy * dy);
}

// ---- per-side luminance quantiles (forest = darkest share, rock = brightest high ground)
const qs = [0, 1].map(() => []);
for (let i = 0; i < IW * IH; i += 7) {
  if (img[i * 4 + 3] < 250) continue;
  const S = st[side[i * 4] > 127 ? 1 : 0];
  const c = [0, 1, 2].map((k) => ((img[i * 4 + k] / 255 - S.m[k]) / S.d[k]) * ref.d[k] + ref.m[k]);
  qs[side[i * 4] > 127 ? 1 : 0].push(0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2]);
}
for (const [k, a] of qs.entries()) { a.sort((x, y) => x - y); st[k].q30 = a[(a.length * 0.3) | 0]; st[k].q42 = a[(a.length * 0.42) | 0]; st[k].q80 = a[(a.length * 0.8) | 0]; st[k].q95 = a[(a.length * 0.95) | 0]; }
console.log('quantiles', st.map((S) => [S.q30, S.q42, S.q80, S.q95].map((v) => v.toFixed(3))));
// ---- classify imagery (z12) and accumulate into z11 cells
const forest = new Float32Array(N), rock = new Float32Array(N), wat = new Float32Array(N), tone = new Float32Array(N), urb = new Float32Array(N), cnt = new Float32Array(N);
for (let y = 0; y < IH; y++) for (let x = 0; x < IW; x++) {
  const i = y * IW + x;
  if (img[i * 4 + 3] < 200) continue;
  const S = st[side[i * 4] > 127 ? 1 : 0];
  const c = [0, 1, 2].map((k) => ((img[i * 4 + k] / 255 - S.m[k]) / S.d[k]) * ref.d[k] + ref.m[k]);
  const [r, g, b] = c;
  const lum = 0.3 * r + 0.55 * g + 0.15 * b;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx > 0 ? (mx - mn) / mx : 0;
  const j = (y >> 1) * W + (x >> 1);
  const e = elev[j], sl = slope[j];
  const greenish = g - (r + b) / 2;
  // forest: dark, greenish/blue-green, textured
  let fo = Math.min(1, Math.max(0, (S.q42 - lum) / (S.q42 - S.q30))) * (e > 2350 ? 0.2 : 1);
  // rock / bare: light, low saturation, high or steep
  let ro = Math.min(1, Math.max(0, (lum - S.q80) / (S.q95 - S.q80))) * Math.min(1, Math.max(0, (e - 1900) / 300) + Math.max(0, sl - 0.7));
  // water: dark, bluish or very dark & flat
  let wa = (lum < 0.2 && b >= g - 0.01 && sl < 0.08 ? 1 : 0);
  // settlement: low sat greyish / reddish roofs on the plain, mid lum
  let ur = (e < 1500 && sl < 0.25 && sat < 0.22 && lum > 0.42 && lum < 0.75) ? 1 : 0;
  forest[j] += fo; rock[j] += ro; wat[j] += wa; tone[j] += lum; urb[j] += ur; cnt[j]++;
}
for (let j = 0; j < N; j++) if (cnt[j]) { forest[j] /= cnt[j]; rock[j] /= cnt[j]; wat[j] /= cnt[j]; tone[j] /= cnt[j]; urb[j] /= cnt[j]; }

// ---- lakes: keep connected water components that are flat and big enough
{
  const lab = new Int32Array(N).fill(-1), comps = [];
  for (let s = 0; s < N; s++) {
    if (wat[s] < 0.5 || lab[s] >= 0) continue;
    const q = [s]; lab[s] = comps.length; let k = 0;
    while (k < q.length) { const i = q[k++], x = i % W, y = (i / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const n = yy * W + xx; if (lab[n] < 0 && wat[n] >= 0.5) { lab[n] = comps.length; q.push(n); } } }
    let emin = 1e9, emax = -1e9; for (const i of q) { emin = Math.min(emin, elev[i]); emax = Math.max(emax, elev[i]); }
    comps.push({ keep: q.length >= 4 && emax - emin < 40 && inside[q[0]], size: q.length });
  }
  for (let j = 0; j < N; j++) wat[j] = lab[j] >= 0 && comps[lab[j]].keep ? 1 : 0;
  // small lakes the orthophoto classifier can miss: the Estany de Puigcerdà
  for (const [lng, lat, r] of [[1.9262, 42.4337, 1.5]]) {
    const cx = gx(lng, Z) - X0 * 256, cy = gy(lat, Z) - Y0 * 256;
    for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) if (Math.hypot(x - cx, (y - cy) * 1.3) <= r) wat[y * W + x] = 1;
  }
  console.log('lakes kept', comps.filter((c) => c.keep).map((c) => c.size));
}

// ---- rivers: priority-flood fill + D8 flow accumulation
console.time('flow');
const filled = Float64Array.from(elev);
{
  const done = new Uint8Array(N);
  // binary heap of indices keyed by filled height
  const heap = new Int32Array(N); let hn = 0;
  const less = (a, b) => filled[a] < filled[b];
  const push = (i) => { let k = hn++; heap[k] = i; while (k > 0) { const p = (k - 1) >> 1; if (less(heap[k], heap[p])) { [heap[k], heap[p]] = [heap[p], heap[k]]; k = p; } else break; } };
  const pop = () => { const top = heap[0]; heap[0] = heap[--hn]; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < hn && less(heap[l], heap[m])) m = l; if (r < hn && less(heap[r], heap[m])) m = r; if (m === k) break; [heap[k], heap[m]] = [heap[m], heap[k]]; k = m; } return top; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x === 0 || y === 0 || x === W - 1 || y === H - 1 || !inside[y * W + x]) { const i = y * W + x; done[i] = 1; push(i); }
  while (hn) {
    const i = pop(), x = i % W, y = (i / W) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue; const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const n = yy * W + xx; if (done[n]) continue; done[n] = 1;
      if (filled[n] <= filled[i]) filled[n] = filled[i] + 1e-3; push(n);
    }
  }
}
const order = new Int32Array(N); for (let i = 0; i < N; i++) order[i] = i;
order.sort((a, b) => filled[b] - filled[a]);
const acc = new Float32Array(N).fill(1);
for (const i of order) {
  if (!inside[i]) continue;
  const x = i % W, y = (i / W) | 0; let best = -1, bd = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue; const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
    const n = yy * W + xx, d = (filled[i] - filled[n]) / Math.hypot(dx, dy); if (d > bd) { bd = d; best = n; }
  }
  if (best >= 0) acc[best] += acc[i];
}
console.timeEnd('flow');
const river = new Float32Array(N);
const A0 = 1800, A1 = 160000;
for (let i = 0; i < N; i++) {
  if (!inside[i] || acc[i] < A0) continue;
  const s = Math.min(1, Math.log(acc[i] / A0) / Math.log(A1 / A0));
  const x = i % W, y = (i / W) | 0, r = 0.36 + 0.62 * s * s;
  const R = Math.ceil(r);
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
    const d = Math.hypot(dx, dy); if (d > r + 0.5) continue;
    const v = (0.35 + 0.65 * s) * Math.min(1, r + 0.5 - d);
    const n = yy * W + xx; if (v > river[n]) river[n] = v;
  }
}

// ---- signed distance to the outline (chamfer), positive inside
function dist(maskVal) {
  const d = new Float32Array(N); const INF = 1e6;
  for (let i = 0; i < N; i++) d[i] = inside[i] === maskVal ? INF : 0;
  const a = 1, b = Math.SQRT2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (!d[i]) continue; let v = d[i]; if (x) v = Math.min(v, d[i - 1] + a); if (y) { v = Math.min(v, d[i - W] + a); if (x) v = Math.min(v, d[i - W - 1] + b); if (x < W - 1) v = Math.min(v, d[i - W + 1] + b); } d[i] = v; }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (!d[i]) continue; let v = d[i]; if (x < W - 1) v = Math.min(v, d[i + 1] + a); if (y < H - 1) { v = Math.min(v, d[i + W] + a); if (x < W - 1) v = Math.min(v, d[i + W + 1] + b); if (x) v = Math.min(v, d[i + W - 1] + b); } d[i] = v; }
  return d;
}
const dIn = dist(1), dOut = dist(0);

// ---- blur helpers for soft cover maps
function blur(a, r) {
  const t = new Float32Array(N), o = new Float32Array(N), k = 2 * r + 1;
  for (let y = 0; y < H; y++) { let s = 0; for (let x = -r; x <= r; x++) s += a[y * W + Math.min(W - 1, Math.max(0, x))]; for (let x = 0; x < W; x++) { t[y * W + x] = s / k; s += a[y * W + Math.min(W - 1, x + r + 1)] - a[y * W + Math.max(0, x - r)]; } }
  for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[Math.min(H - 1, Math.max(0, y)) * W + x]; for (let y = 0; y < H; y++) { o[y * W + x] = s / k; s += t[Math.min(H - 1, y + r + 1) * W + x] - t[Math.max(0, y - r) * W + x]; } }
  return o;
}
const forestS = blur(forest, 1), rockS = blur(rock, 1), urbS = blur(urb, 1);

// ---- curvature (ridge +, valley -) and moon shadows (light from azimuth MOON_AZ, elevation MOON_EL)
const MOON_AZ = 210, MOON_EL = 30;
const hb = blur(blur(elev, 6), 6);
const curv = new Float32Array(N); for (let i = 0; i < N; i++) curv[i] = elev[i] - hb[i];
console.time('shadow');
const shadow = new Float32Array(N);
{
  const az = (MOON_AZ * Math.PI) / 180, tanEl = Math.tan((MOON_EL * Math.PI) / 180);
  const dx = Math.sin(az), dy = -Math.cos(az), PX = 56.4, EX = 1.8;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (elev[i] <= 0) continue;
    const h0 = elev[i] * EX; let worst = -1e9;
    for (let t = 1; t < 420; t += t < 40 ? 1 : 2) {
      const xx = Math.round(x + dx * t), yy = Math.round(y + dy * t); if (xx < 0 || yy < 0 || xx >= W || yy >= H) break;
      const rise = elev[yy * W + xx] * EX - h0 - t * PX * tanEl;
      if (rise > worst) worst = rise;
      if (h0 + t * PX * tanEl > 2950 * EX) break;
    }
    shadow[i] = Math.min(1, Math.max(0, (worst + 30) / 120));
  }
}
console.timeEnd('shadow');
const shadowS = blur(shadow, 1);

const out = Buffer.alloc(W * H * 3 * 4);
const put = (row, x, c, v) => { out[((row * W) + x) * 4 + c] = Math.max(0, Math.min(255, Math.round(v))); };
let tmin = 1, tmax = 0; for (let j = 0; j < N; j++) if (inside[j]) { tmin = Math.min(tmin, tone[j]); tmax = Math.max(tmax, tone[j]); }
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x, h = Math.round(elev[i] * 20);
  put(y, x, 0, h >> 8); put(y, x, 1, h & 255);
  const sd = inside[i] ? dIn[i] : -dOut[i];
  put(y, x, 2, 128 + sd * 8); put(y, x, 3, 255);
  const w = Math.max(river[i], wat[i]);
  put(H + y, x, 0, forestS[i] * 255 * (1 - w)); put(H + y, x, 1, w * 255); put(H + y, x, 2, rockS[i] * 255); put(H + y, x, 3, 255);
  put(2 * H + y, x, 0, ((tone[i] - 0.15) / 0.55) * 255); put(2 * H + y, x, 1, 128 + curv[i] * 0.5); put(2 * H + y, x, 2, shadowS[i] * 255); put(2 * H + y, x, 3, 255);
}
await sharp(out, { raw: { width: W, height: H * 3, channels: 4 } }).removeAlpha().webp({ lossless: true, effort: 6 }).toFile(OUT);
console.log('wrote', OUT, fs.statSync(OUT).size);
if (DBG) {
  fs.mkdirSync(DBG, { recursive: true });
  const dbg = Buffer.alloc(N * 3);
  for (let i = 0; i < N; i++) { dbg[i * 3] = rockS[i] * 255; dbg[i * 3 + 1] = forestS[i] * 255; dbg[i * 3 + 2] = Math.max(river[i], wat[i]) * 255; }
  const d2 = Buffer.alloc(N); for (let i = 0; i < N; i++) d2[i] = (1 - shadowS[i]) * 200 + Math.max(-50, Math.min(50, curv[i] * 0.5));
  await sharp(d2, { raw: { width: W, height: H, channels: 1 } }).png().toFile(path.join(DBG, 'shadow.png'));
  await sharp(dbg, { raw: { width: W, height: H, channels: 3 } }).png().toFile(path.join(DBG, 'cover.png'));
  const ib = Buffer.from(img.buffer, img.byteOffset, img.length);
  await sharp(ib, { raw: { width: IW, height: IH, channels: 4 } }).resize(W, H).png().toFile(path.join(DBG, 'ortho.png'));
}
