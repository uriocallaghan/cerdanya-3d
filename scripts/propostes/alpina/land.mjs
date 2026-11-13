// Land-cover classification from the orthophoto (information only) + DEM.
// Output: public/propostes/alpina/data/land.webp (z12 grid 2560x2048):
//   R = forest (0..255 soft), G = rock (0..255 soft), B = water: 0 dry, else 100 + distance-to-shore (z12 px *8, capped)
//   A = inside territory (255 in, 0 out)
import { W, H, loadGrid, loadDEM, lonToX, latToY, savePNG, createCanvas, fs } from './common.mjs';
const DBG = process.argv[2];
const Z = 12, w = W * 2, h = H * 2, N = w * h;
const img = (await loadGrid('imagery', Z)).data;
const dem11 = await loadDEM('dem'), ins11 = await loadDEM('inset');
function up(src) { const o = new Float32Array(N); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const fx = Math.min(W - 1.001, Math.max(0, (x + 0.5) / 2 - 0.5)), fy = Math.min(H - 1.001, Math.max(0, (y + 0.5) / 2 - 0.5)); const ix = fx | 0, iy = fy | 0, ax = fx - ix, ay = fy - iy, i = iy * W + ix; o[y * w + x] = (src[i] * (1 - ax) + src[i + 1] * ax) * (1 - ay) + (src[i + W] * (1 - ax) + src[i + W + 1] * ax) * ay; } return o; }
const dem = up(dem11), ins = up(ins11);
// side mask: 1 = alta (France / IGN), 0 = baixa
const mc = createCanvas(w, h), mg = mc.getContext('2d');
const muni = JSON.parse(fs.readFileSync('public/data/municipalities.geojson', 'utf8'));
mg.fillStyle = '#fff';
for (const f of muni.features) {
  if (f.properties.sector !== 'alta') continue;
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  mg.beginPath();
  for (const p of polys) for (const ring of p) { ring.forEach(([lo, la], k) => { const x = lonToX(lo, Z), y = latToY(la, Z); k ? mg.lineTo(x, y) : mg.moveTo(x, y); }); mg.closePath(); }
  mg.fill('evenodd');
}
const md = mg.getImageData(0, 0, w, h).data; const side = new Uint8Array(N); for (let i = 0; i < N; i++) side[i] = md[i * 4] > 127 ? 1 : 0;
// exact territory: union of all municipality polygons
const uc = createCanvas(w, h), ug = uc.getContext('2d'); ug.fillStyle = '#fff';
for (const f of muni.features) { const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates; ug.beginPath(); for (const p of polys) for (const ring of p) { ring.forEach(([lo, la], k) => { const x = lonToX(lo, Z), y = latToY(la, Z); k ? ug.lineTo(x, y) : ug.moveTo(x, y); }); ug.closePath(); } ug.fill('evenodd'); }
const ud = ug.getImageData(0, 0, w, h).data; const terr = new Uint8Array(N); for (let i = 0; i < N; i++) terr[i] = ud[i * 4] > 127 ? 1 : 0;
// slope & aspect (z12 px = ~28 m)
const px = 156543.03 / 2 ** Z * Math.cos(42.45 * Math.PI / 180);
const nx = new Float32Array(N), ny = new Float32Array(N), slope = new Float32Array(N);
for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; const dx = (dem[i + 1] - dem[i - 1]) / (2 * px), dy = (dem[i + w] - dem[i - w]) / (2 * px); nx[i] = dx; ny[i] = dy; slope[i] = Math.hypot(dx, dy); }
const inside = (i) => terr[i] && img[i * 4 + 3] > 200;
const L = new Float32Array(N), sat = new Float32Array(N), grn = new Float32Array(N), blu = new Float32Array(N);
for (let i = 0; i < N; i++) { const r = img[i * 4], g = img[i * 4 + 1], b = img[i * 4 + 2]; L[i] = 0.3 * r + 0.55 * g + 0.15 * b; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); sat[i] = mx ? (mx - mn) / mx : 0; grn[i] = (g - (r + b) / 2); blu[i] = b - (r + g) / 2; }
// fit illumination per side: L ~ a + b*shade(az,alt); pick best az/alt
function shadeAt(i, az, alt) { const sx = Math.sin(az) * Math.cos(alt), sy = -Math.cos(az) * Math.cos(alt), sz = Math.sin(alt); const ax = -nx[i], ay = -ny[i]; const n = Math.hypot(ax, ay, 1); return Math.max(0, (ax * sx + ay * sy + sz) / n); }
const fits = [];
for (const s of [0, 1]) {
  let best = null;
  for (let azd = 90; azd <= 270; azd += 15) for (const altd of [20, 30, 40, 55]) {
    const az = azd * Math.PI / 180, alt = altd * Math.PI / 180; let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
    for (let i = 0; i < N; i += 7) { if (!inside(i) || side[i] !== s) continue; const a = shadeAt(i, az, alt), b = L[i]; n++; sx += a; sy += b; sxx += a * a; sxy += a * b; syy += b * b; }
    const cov = sxy / n - sx / n * sy / n, va = sxx / n - (sx / n) ** 2, vb = syy / n - (sy / n) ** 2; const r = cov / Math.sqrt(va * vb);
    if (!best || r > best.r) best = { r, az, alt, slope: cov / va, icpt: sy / n - cov / va * sx / n, azd, altd };
  }
  fits[s] = best; console.log('side', s, best.azd, best.altd, best.r.toFixed(3), best.slope.toFixed(1), best.icpt.toFixed(1));
}
// relative brightness after removing terrain shading
const R = new Float32Array(N);
for (let i = 0; i < N; i++) { if (!inside(i)) continue; const f = fits[side[i]]; const pred = f.icpt + f.slope * shadeAt(i, f.az, f.alt); R[i] = L[i] / Math.max(12, pred); }
// per-side quantiles of R
function quant(arr, s, q) { const v = []; for (let i = 0; i < N; i += 3) if (inside(i) && side[i] === s) v.push(arr[i]); v.sort((a, b) => a - b); return q.map((t) => v[Math.floor(t * (v.length - 1))]); }
const qR = [0, 1].map((s) => quant(R, s, [0.1, 0.3, 0.5, 0.7, 0.9])), qG = [0, 1].map((s) => quant(grn, s, [0.1, 0.5, 0.9]));
console.log(qR, qG);
const forest = new Float32Array(N), rock = new Float32Array(N), water = new Uint8Array(N);
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
for (let i = 0; i < N; i++) {
  if (!inside(i)) continue; const s = side[i], q = qR[s], e = dem[i], sl = slope[i];
  const dark = 1 - sm(q[0], q[2], R[i]);           // relatively dark
  const greenish = sm(qG[s][0], qG[s][1], grn[i]) * 0.5 + 0.5;
  let f = dark * greenish;
  f *= 1 - sm(2250, 2450, e);                       // treeline
  f *= 0.35 + 0.65 * sm(0.03, 0.12, sl);            // the flat plain is mostly fields
  forest[i] = f;
  const bright = sm(q[2], q[4], R[i]) * (1 - sm(0.25, 0.5, sat[i]));
  let r = bright * sm(1900, 2300, e) + sm(0.75, 1.2, sl) * 0.9 + bright * sm(0.5, 0.9, sl) * 0.6;
  rock[i] = Math.min(1, r);
  // water: flat, dark, bluish
  if (sl < 0.03 && R[i] < q[0] * 0.95 && blu[i] > -12 && e > 1100) water[i] = 1;
}
// blur helpers
function blur(a, r) { const t = new Float32Array(N), o = new Float32Array(N); for (let y = 0; y < h; y++) { let acc = 0; for (let x = -r; x < w + r; x++) { if (x + r < w) acc += a[y * w + Math.min(w - 1, x + r)]; if (x - r - 1 >= 0) acc -= a[y * w + x - r - 1]; if (x >= 0 && x < w) t[y * w + x] = acc / (2 * r + 1); } } for (let x = 0; x < w; x++) { let acc = 0; for (let y = -r; y < h + r; y++) { if (y + r < h) acc += t[Math.min(h - 1, y + r) * w + x]; if (y - r - 1 >= 0) acc -= t[(y - r - 1) * w + x]; if (y >= 0 && y < h) o[y * w + x] = acc / (2 * r + 1); } } return o; }
let fb = blur(blur(forest, 3), 3), rb = blur(blur(rock, 1), 1);
// water: keep connected blobs >= 6 px, compute distance to shore inside
const wl = new Int32Array(N).fill(-1); const keep = new Uint8Array(N);
for (let i = 0; i < N; i++) if (water[i] && wl[i] < 0) { const st = [i], comp = []; wl[i] = i; while (st.length) { const j = st.pop(); comp.push(j); for (const k of [j - 1, j + 1, j - w, j + w]) if (k >= 0 && k < N && water[k] && wl[k] < 0) { wl[k] = i; st.push(k); } } if (comp.length >= 10) for (const j of comp) keep[j] = 1; }
const dist = new Float32Array(N).fill(1e9); for (let i = 0; i < N; i++) if (!keep[i]) dist[i] = 0;
for (let y = 1; y < h; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; dist[i] = Math.min(dist[i], dist[i - w] + 1, dist[i - 1] + 1, dist[i - w - 1] + 1.414, dist[i - w + 1] + 1.414); }
for (let y = h - 2; y >= 0; y--) for (let x = w - 2; x > 0; x--) { const i = y * w + x; dist[i] = Math.min(dist[i], dist[i + w] + 1, dist[i + 1] + 1, dist[i + w + 1] + 1.414, dist[i + w - 1] + 1.414); }
const out = new Uint8ClampedArray(N * 4);
for (let i = 0; i < N; i++) { const inn = terr[i] === 1; out[i * 4] = inn ? fb[i] * 255 : 0; out[i * 4 + 1] = inn ? rb[i] * 255 : 0; out[i * 4 + 2] = keep[i] ? Math.min(255, 100 + dist[i] * 8) : 0; out[i * 4 + 3] = 255; }
// pack inside mask into alpha? keep alpha opaque to avoid premultiply loss; store inside in a separate bit: B==0 && R==0 && G==0 outside is ambiguous -> use R LSB? Use alpha-free: write inside as G channel min 1.
for (let i = 0; i < N; i++) if (terr[i] && out[i * 4 + 1] === 0) out[i * 4 + 1] = 1;
fs.mkdirSync('public/propostes/alpina/data', { recursive: true });
savePNG(process.env.TMPDIR_ALPINA + '/land.png', w, h, out);
if (DBG) { const d = new Uint8ClampedArray(N * 4); for (let i = 0; i < N; i++) { d[i * 4] = 230 - fb[i] * 150 + rb[i] * 0; d[i * 4 + 1] = 225 - fb[i] * 90 - rb[i] * 60; d[i * 4 + 2] = 190 - fb[i] * 100 + (keep[i] ? 60 : 0) + rb[i] * 20; if (keep[i]) { d[i * 4] = 60; d[i * 4 + 1] = 110; d[i * 4 + 2] = 220; } if (!terr[i]) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 40; } d[i * 4 + 3] = 255; } savePNG(DBG, w, h, d); }
