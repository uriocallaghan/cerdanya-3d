// Tren Groc — offline preprocessing.
// Builds two small lossless grids in a local metric frame (equirectangular around 1.87E 42.45N):
//   dem.webp  : elevation every 50 m (R*256+G = metres*4), outside the territory extrapolated so ridges never drop to 0.
//   land.webp : land information every 25 m: R = class, G = equalised orthophoto luminance (16 levels). The orthophoto is only used as information.
// Run from the repo root:  node scripts/propostes/tren/build.mjs
import sharp from 'sharp';
import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';

const OUT = 'public/propostes/tren/data';
fs.mkdirSync(OUT, { recursive: true });
const LNG0 = 1.87, LAT0 = 42.45, KX = 82287, KY = 111083;
const B = { w: 1.55, s: 42.25, e: 2.19, n: 42.65 };
const X0 = (B.w - LNG0) * KX, X1 = (B.e - LNG0) * KX, Y0 = (B.s - LAT0) * KY, Y1 = (B.n - LAT0) * KY;

const merc = (lng, lat, z) => {
  const n = 256 * 2 ** z, r = (lat * Math.PI) / 180;
  return [((lng + 180) / 360) * n, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n];
};

async function mosaic(kind, z) {
  const dir = `public/tiles/v2/${kind}/${z}`;
  const xs = fs.readdirSync(dir).map(Number).filter((v) => !isNaN(v)).sort((a, b) => a - b);
  let ys = new Set();
  for (const x of xs) for (const f of fs.readdirSync(`${dir}/${x}`)) ys.add(parseInt(f));
  ys = [...ys].sort((a, b) => a - b);
  const tx0 = xs[0], ty0 = ys[0], W = (xs.at(-1) - tx0 + 1) * 256, H = (ys.at(-1) - ty0 + 1) * 256;
  const buf = new Uint8Array(W * H * 4);
  for (const x of xs) for (const f of fs.readdirSync(`${dir}/${x}`)) {
    const y = parseInt(f);
    const { data } = await sharp(`${dir}/${x}/${f}`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const ox = (x - tx0) * 256, oy = (y - ty0) * 256;
    for (let r = 0; r < 256; r++) buf.set(data.subarray(r * 1024, r * 1024 + 1024), ((oy + r) * W + ox) * 4);
  }
  return { buf, W, H, ox: tx0 * 256, oy: ty0 * 256, z };
}

// ---------- DEM in metric grid ----------
const DC = 50;
const DW = Math.ceil((X1 - X0) / DC) + 1, DH = Math.ceil((Y1 - Y0) / DC) + 1;
const demM = await mosaic('dem', 11);
const decodeH = (m, px, py) => {
  const x = Math.max(0, Math.min(m.W - 2, px - m.ox)), y = Math.max(0, Math.min(m.H - 2, py - m.oy));
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const h = (i, j) => { const k = (j * m.W + i) * 4, b = m.buf; return b[k] * 256 + b[k + 1] + b[k + 2] / 256 - 32768; };
  const a = h(ix, iy), b = h(ix + 1, iy), c = h(ix, iy + 1), d = h(ix + 1, iy + 1);
  if (a < 1 || b < 1 || c < 1 || d < 1) {
    let s = 0, n = 0; for (const v of [a, b, c, d]) if (v >= 1) { s += v; n++; }
    return n ? s / n : 0;
  }
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
};
const dem = new Float32Array(DW * DH);
for (let j = 0; j < DH; j++) for (let i = 0; i < DW; i++) {
  const x = X0 + i * DC, y = Y1 - j * DC; // row 0 = north
  const [px, py] = merc(LNG0 + x / KX, LAT0 + y / KY, 11);
  dem[j * DW + i] = decodeH(demM, px, py);
}
// extrapolate outside: BFS from known cells, gently dropping and smoothing
{
  const known = new Uint8Array(DW * DH);
  let q = [];
  for (let k = 0; k < dem.length; k++) if (dem[k] > 1) known[k] = 1;
  for (let k = 0; k < dem.length; k++) if (!known[k]) {
    const i = k % DW, j = (k / DW) | 0;
    if ((i > 0 && known[k - 1]) || (i < DW - 1 && known[k + 1]) || (j > 0 && known[k - DW]) || (j < DH - 1 && known[k + DW])) q.push(k);
  }
  let gen = 1;
  while (q.length) {
    const next = [], vals = new Float32Array(q.length);
    q.forEach((k, n) => {
      const i = k % DW, j = (k / DW) | 0; let s = 0, c = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= DW || jj >= DH) continue;
        const kk = jj * DW + ii; if (known[kk] && known[kk] < gen + 1) { s += dem[kk]; c++; }
      }
      vals[n] = c ? s / c - 2.5 : 0;
    });
    gen++;
    q.forEach((k, n) => { dem[k] = vals[n]; known[k] = gen; });
    for (const k of q) {
      const i = k % DW, j = (k / DW) | 0;
      for (const kk of [i > 0 ? k - 1 : -1, i < DW - 1 ? k + 1 : -1, j > 0 ? k - DW : -1, j < DH - 1 ? k + DW : -1])
        if (kk >= 0 && !known[kk]) { known[kk] = 255; next.push(kk); }
    }
    for (const kk of next) known[kk] = 0;
    q = next;
  }
}
{
  const px = Buffer.alloc(DW * DH * 3);
  for (let k = 0; k < dem.length; k++) { const v = Math.max(0, Math.min(65535, Math.round(dem[k] * 4))); px[k * 3] = v >> 8; px[k * 3 + 1] = v & 255; }
  await sharp(px, { raw: { width: DW, height: DH, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(`${OUT}/dem.webp`);
}
console.log('dem', DW, DH);

// ---------- land information (25 m) ----------
const LC = 25;
const LW = Math.ceil((X1 - X0) / LC) + 1, LH = Math.ceil((Y1 - Y0) / LC) + 1;
const img = await mosaic('imagery', 13);
// sector raster (alta = French side, baixa = Spanish side) to normalise the two orthophoto sources
const munis = JSON.parse(fs.readFileSync('public/data/municipalities.geojson'));
const cv = createCanvas(LW, LH), cx = cv.getContext('2d');
cx.fillStyle = '#000'; cx.fillRect(0, 0, LW, LH);
for (const f of munis.features) {
  cx.fillStyle = f.properties.sector === 'alta' ? '#010000' : '#020000';
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  cx.beginPath();
  for (const poly of polys) for (const ring of poly) ring.forEach(([lng, lat], n) => {
    const i = ((lng - LNG0) * KX - X0) / LC, j = (Y1 - (lat - LAT0) * KY) / LC;
    n ? cx.lineTo(i, j) : cx.moveTo(i, j);
  });
  cx.fill('evenodd');
}
const sec = cx.getImageData(0, 0, LW, LH).data;
const N = LW * LH;
const R = new Float32Array(N), G = new Float32Array(N), Bb = new Float32Array(N), A = new Uint8Array(N), S = new Uint8Array(N), H = new Float32Array(N);
const demAt = (x, y) => {
  const fi = (x - X0) / DC, fj = (Y1 - y) / DC; const i = Math.max(0, Math.min(DW - 2, Math.floor(fi))), j = Math.max(0, Math.min(DH - 2, Math.floor(fj)));
  const u = fi - i, v = fj - j, k = j * DW + i;
  return (dem[k] * (1 - u) + dem[k + 1] * u) * (1 - v) + (dem[k + DW] * (1 - u) + dem[k + DW + 1] * u) * v;
};
for (let j = 0; j < LH; j++) for (let i = 0; i < LW; i++) {
  const k = j * LW + i, x = X0 + i * LC, y = Y1 - j * LC;
  H[k] = demAt(x, y);
  S[k] = sec[k * 4];
  const [px, py] = merc(LNG0 + x / KX, LAT0 + y / KY, 13);
  let r = 0, g = 0, b = 0, a = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const ix = Math.round(px - img.ox + dx * 0.7), iy = Math.round(py - img.oy + dy * 0.7);
    if (ix < 0 || iy < 0 || ix >= img.W || iy >= img.H) continue;
    const q = (iy * img.W + ix) * 4; if (img.buf[q + 3] < 128) continue;
    r += img.buf[q]; g += img.buf[q + 1]; b += img.buf[q + 2]; a++;
  }
  if (a) { R[k] = r / a; G[k] = g / a; Bb[k] = b / a; A[k] = 1; }
}
// per-sector histogram equalisation of luminance and greenness
const L = new Float32Array(N), Gr = new Float32Array(N), Ln = new Float32Array(N), Gn = new Float32Array(N);
for (let k = 0; k < N; k++) { L[k] = 0.3 * R[k] + 0.59 * G[k] + 0.11 * Bb[k]; Gr[k] = (G[k] - (R[k] + Bb[k]) / 2) / (L[k] + 20) * 100; }
for (const s of [1, 2]) {
  for (const [src, dst] of [[L, Ln], [Gr, Gn]]) {
    const idx = []; for (let k = 0; k < N; k++) if (A[k] && S[k] === s) idx.push(k);
    idx.sort((a, b) => src[a] - src[b]);
    idx.forEach((k, n) => { dst[k] = n / idx.length; });
  }
}
// places → built-up footprints
const places = JSON.parse(fs.readFileSync('public/data/places.geojson')).features;
const built = new Float32Array(N);
for (const p of places) {
  const [lng, lat] = p.geometry.coordinates; const pr = p.properties.priority;
  const rad = p.properties.name === 'Puigcerdà' ? 650 : pr >= 3 ? 330 : pr === 2 ? 210 : p.properties.kind === 'isolated_dwelling' ? 50 : 110;
  const ci = ((lng - LNG0) * KX - X0) / LC, cj = (Y1 - (lat - LAT0) * KY) / LC, rc = rad / LC;
  for (let j = Math.floor(cj - rc); j <= cj + rc; j++) for (let i = Math.floor(ci - rc); i <= ci + rc; i++) {
    if (i < 0 || j < 0 || i >= LW || j >= LH) continue;
    const d = Math.hypot(i - ci, j - cj) / rc; if (d < 1) built[j * LW + i] = Math.max(built[j * LW + i], 1 - d);
  }
}
// rivers: D8 flow accumulation on the 50 m DEM
const acc = new Float32Array(DW * DH).fill(1);
{
  const order = Array.from({ length: DW * DH }, (_, k) => k).sort((a, b) => dem[b] - dem[a]);
  for (const k of order) {
    const i = k % DW, j = (k / DW) | 0; let best = -1, bd = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue; const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= DW || jj >= DH) continue;
      const kk = jj * DW + ii, drop = (dem[k] - dem[kk]) / Math.hypot(di, dj); if (drop > bd) { bd = drop; best = kk; }
    }
    if (best >= 0) acc[best] += acc[k];
  }
}
const accAt = (x, y) => { const i = Math.round((x - X0) / DC), j = Math.round((Y1 - y) / DC); return acc[Math.max(0, Math.min(DH - 1, j)) * DW + Math.max(0, Math.min(DW - 1, i))]; };

const slopeAt = (k) => { const i = k % LW, j = (k / LW) | 0; if (i < 2 || j < 2 || i >= LW - 2 || j >= LH - 2) return 1; return Math.hypot(H[k + 2] - H[k - 2], H[k + 2 * LW] - H[k - 2 * LW]) / (4 * LC); };
// classes: 0 outside, 1 open (meadow/field), 2 forest, 3 rock/scree, 4 water, 5 built, 6 river
const cls = new Uint8Array(N);
for (let k = 0; k < N; k++) {
  if (!A[k]) { cls[k] = 0; continue; }
  const h = H[k], ln = Ln[k], gn = Gn[k];
  let c = 1;
  if (ln < 0.30 + (h > 1900 ? 0.05 : 0)) c = 2;
  if (h > 2150 && gn < 0.45 && ln > 0.35) c = 3;
  if (h > 2450 && ln > 0.25) c = 3;
  if (Bb[k] > G[k] + 4 && Bb[k] > R[k] + 4 && L[k] < 90 && slopeAt(k) < 0.06) c = 4;
  if (built[k] > 0.15 && c !== 4 && ln > 0.28) { const i = k % LW, j = (k / LW) | 0; if (((i * 7 + j * 13) % 5) < 4 || built[k] > 0.5) c = 5; }
  cls[k] = c;
}
for (let j = 0; j < LH; j++) for (let i = 0; i < LW; i++) {
  const k = j * LW + i; if (!A[k] || cls[k] === 4) continue;
  const a = accAt(X0 + i * LC, Y1 - j * LC);
  if (a > 2500 && H[k] < 1500) cls[k] = 6;
}
const out = Buffer.alloc(N * 3);
for (let k = 0; k < N; k++) { out[k * 3] = cls[k]; out[k * 3 + 1] = Math.round(Ln[k] * 15) * 17; out[k * 3 + 2] = 0; }
await sharp(out, { raw: { width: LW, height: LH, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(`${OUT}/land.webp`);
// debug preview of classes
const dbg = Buffer.alloc(N * 3), pal = [[0, 0, 0], [170, 200, 90], [30, 80, 60], [150, 140, 150], [40, 90, 200], [200, 90, 60], [60, 140, 230]];
for (let k = 0; k < N; k++) { const p = pal[cls[k]], s = 0.7 + Ln[k] * 0.5; dbg[k * 3] = Math.min(255, p[0] * s); dbg[k * 3 + 1] = Math.min(255, p[1] * s); dbg[k * 3 + 2] = Math.min(255, p[2] * s); }
await sharp(dbg, { raw: { width: LW, height: LH, channels: 3 } }).png().toFile(process.argv[2] || '/tmp/tren-classes.png');
fs.writeFileSync(`${OUT}/grid.json`, JSON.stringify({ LNG0, LAT0, KX, KY, X0, X1, Y0, Y1, DC, DW, DH, LC, LW, LH }));
console.log('land', LW, LH);
