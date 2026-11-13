// Offline prep for «Multiplà»: filled heightmap, territory mask, land cover (from the
// orthophoto, as information only), rivers from flow accumulation. Writes raw rasters to a cache dir.
// usage (from repo root): node scripts/propostes/multipla/prep.mjs <cacheDir>
import fs from 'node:fs';
import { loadDEM, loadImagery, W, H, Z, X0, Y0, ROOT, lngLatToPx, createCanvas, fbm, clamp } from './data.mjs';

const OUT = process.argv[2];
fs.mkdirSync(OUT, { recursive: true });

const dem = await loadDEM('dem');
const inset = await loadDEM('inset');
const inside = new Uint8Array(W * H);
for (let i = 0; i < W * H; i++) inside[i] = inset[i] > 10 ? 1 : 0;

// --- fill outside the outline: push-pull diffusion of the known heights, then add mountain noise
const known = new Uint8Array(W * H);
for (let i = 0; i < W * H; i++) known[i] = dem[i] > 700 ? 1 : 0;
function pushPull(val, w, wd, ht) {
  if (wd <= 2 || ht <= 2) { // coarsest: average
    let s = 0, n = 0; for (let i = 0; i < wd * ht; i++) { s += val[i] * w[i]; n += w[i]; }
    const m = n ? s / n : 0; const o = new Float32Array(wd * ht).fill(m); return o;
  }
  const w2 = Math.ceil(wd / 2), h2 = Math.ceil(ht / 2);
  const v2 = new Float32Array(w2 * h2), k2 = new Float32Array(w2 * h2);
  for (let y = 0; y < ht; y++) for (let x = 0; x < wd; x++) {
    const i = y * wd + x, j = (y >> 1) * w2 + (x >> 1);
    v2[j] += val[i] * w[i]; k2[j] += w[i];
  }
  for (let j = 0; j < w2 * h2; j++) { if (k2[j] > 0) v2[j] /= k2[j]; k2[j] = Math.min(1, k2[j]); }
  const c = pushPull(v2, k2, w2, h2);
  const o = new Float32Array(wd * ht);
  for (let y = 0; y < ht; y++) for (let x = 0; x < wd; x++) {
    // bilinear upsample of coarse
    const fx = Math.min(w2 - 1, Math.max(0, (x - 0.5) / 2)), fy = Math.min(h2 - 1, Math.max(0, (y - 0.5) / 2));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(w2 - 1, x0 + 1), y1 = Math.min(h2 - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
    const cv = (c[y0 * w2 + x0] * (1 - tx) + c[y0 * w2 + x1] * tx) * (1 - ty) + (c[y1 * w2 + x0] * (1 - tx) + c[y1 * w2 + x1] * tx) * ty;
    const i = y * wd + x; o[i] = w[i] >= 1 ? val[i] : w[i] * val[i] + (1 - w[i]) * cv;
  }
  return o;
}
const wk = new Float32Array(W * H); for (let i = 0; i < W * H; i++) wk[i] = known[i];
const filled = pushPull(dem, wk, W, H);
// distance from the known area (chamfer)
const dist = new Float32Array(W * H).fill(1e9);
for (let i = 0; i < W * H; i++) if (known[i]) dist[i] = 0;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (x > 0) dist[i] = Math.min(dist[i], dist[i - 1] + 1); if (y > 0) dist[i] = Math.min(dist[i], dist[i - W] + 1); if (x > 0 && y > 0) dist[i] = Math.min(dist[i], dist[i - W - 1] + 1.41); if (x < W - 1 && y > 0) dist[i] = Math.min(dist[i], dist[i - W + 1] + 1.41); }
for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (x < W - 1) dist[i] = Math.min(dist[i], dist[i + 1] + 1); if (y < H - 1) dist[i] = Math.min(dist[i], dist[i + W] + 1); if (x < W - 1 && y < H - 1) dist[i] = Math.min(dist[i], dist[i + W + 1] + 1.41); if (x > 0 && y < H - 1) dist[i] = Math.min(dist[i], dist[i + W - 1] + 1.41); }
const hgt = new Float32Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x;
  if (known[i]) { hgt[i] = dem[i]; continue; }
  const d = dist[i], k = clamp(d / 25, 0, 1);
  // ridged noise mountains around the outline, gently fading to the filled level
  const n = fbm(x / 60, y / 60, 5), r = 1 - Math.abs(fbm(x / 34 + 9, y / 34 + 3, 4) * 2 - 1);
  hgt[i] = Math.max(900, filled[i] + k * ((n - 0.5) * 700 + r * r * 380 - 120));
}
fs.writeFileSync(`${OUT}/hgt.bin`, Buffer.from(hgt.buffer));
fs.writeFileSync(`${OUT}/inside.bin`, Buffer.from(inside.buffer));

// --- rivers: priority-flood pit filling, then D8 flow accumulation (inside only)
const fz = new Float32Array(W * H), done = new Uint8Array(W * H);
const heapI = new Int32Array(W * H + 8); const heapV = new Float32Array(W * H + 8); let hn = 0;
const push = (i, v) => { let c = hn++; heapI[c] = i; heapV[c] = v; while (c > 0) { const p = (c - 1) >> 1; if (heapV[p] <= heapV[c]) break; [heapI[p], heapI[c]] = [heapI[c], heapI[p]]; [heapV[p], heapV[c]] = [heapV[c], heapV[p]]; c = p; } };
const pop = () => { const r = heapI[0]; hn--; heapI[0] = heapI[hn]; heapV[0] = heapV[hn]; let c = 0; for (;;) { const l = 2 * c + 1, rr = l + 1; let m = c; if (l < hn && heapV[l] < heapV[m]) m = l; if (rr < hn && heapV[rr] < heapV[m]) m = rr; if (m === c) break; [heapI[m], heapI[c]] = [heapI[c], heapI[m]]; [heapV[m], heapV[c]] = [heapV[c], heapV[m]]; c = m; } return r; };
const DX = [-1, 0, 1, -1, 1, -1, 0, 1], DY = [-1, -1, -1, 0, 0, 1, 1, 1];
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x; if (!inside[i]) continue;
  let edge = false; for (let k = 0; k < 8; k++) { const xx = x + DX[k], yy = y + DY[k]; if (xx < 0 || yy < 0 || xx >= W || yy >= H || !inside[yy * W + xx]) { edge = true; break; } }
  if (edge) { fz[i] = dem[i]; done[i] = 1; push(i, dem[i]); }
}
const order = [];
while (hn > 0) {
  const i = pop(); order.push(i); const x = i % W, y = (i / W) | 0;
  for (let k = 0; k < 8; k++) { const xx = x + DX[k], yy = y + DY[k]; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const j = yy * W + xx; if (!inside[j] || done[j]) continue; done[j] = 1; fz[j] = Math.max(dem[j], fz[i] + 0.01); push(j, fz[j]); }
}
order.reverse(); // highest first
const acc = new Float32Array(W * H);
for (const i of order) acc[i] += 1;
for (const i of order) {
  const x = i % W, y = (i / W) | 0; let best = -1, bs = 0;
  for (let k = 0; k < 8; k++) {
    const xx = x + DX[k], yy = y + DY[k]; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
    const j = yy * W + xx; if (!inside[j]) continue; const s = (fz[i] - fz[j]) / (DX[k] && DY[k] ? 1.414 : 1);
    if (s > bs) { bs = s; best = j; }
  }
  if (best >= 0) acc[best] += acc[i];
}
fs.writeFileSync(`${OUT}/acc.bin`, Buffer.from(acc.buffer));
fs.writeFileSync(`${OUT}/fz.bin`, Buffer.from(fz.buffer));

// --- land cover from the orthophoto at z12 (information only)
const im = await loadImagery(12);
const k = im.k, CW = im.w, CH = im.h;
// source mask (alta = IGN / France, baixa = ICGC) rasterised from municipalities
const mun = JSON.parse(fs.readFileSync(`${ROOT}/data/municipalities.geojson`, 'utf8'));
const mc = createCanvas(CW, CH), mg = mc.getContext('2d');
mg.fillStyle = '#000'; mg.fillRect(0, 0, CW, CH);
for (const f of mun.features) {
  mg.fillStyle = f.properties.sector === 'alta' ? '#fff' : '#000';
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  mg.beginPath();
  for (const poly of polys) for (const ring of poly) ring.forEach(([lng, lat], j) => { const [x, y] = lngLatToPx(lng, lat, 12); j ? mg.lineTo(x, y) : mg.moveTo(x, y); });
  mg.fill('evenodd');
}
const srcMask = mg.getImageData(0, 0, CW, CH).data;
// per-source luminance stats
const stats = [[], []];
for (let i = 0; i < CW * CH; i += 7) { if (im.data[i * 4 + 3] < 250) continue; const s = srcMask[i * 4] > 127 ? 1 : 0; const L = 0.3 * im.data[i * 4] + 0.59 * im.data[i * 4 + 1] + 0.11 * im.data[i * 4 + 2]; stats[s].push(L); }
const pct = stats.map((a) => { a.sort((x, y) => x - y); return (p) => a[Math.floor(p * (a.length - 1))]; });
console.log('L p20/p50/p80', pct.map((p) => [p(0.2), p(0.5), p(0.8)].map(Math.round)));
const forest = new Uint8Array(CW * CH), water = new Uint8Array(CW * CH), bright = new Uint8Array(CW * CH);
for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
  const i = y * CW + x; if (im.data[i * 4 + 3] < 128) continue;
  const s = srcMask[i * 4] > 127 ? 1 : 0, p = pct[s];
  const r = im.data[i * 4], g = im.data[i * 4 + 1], b = im.data[i * 4 + 2];
  const L = 0.3 * r + 0.59 * g + 0.11 * b;
  const lo = p(0.12), mid = p(0.42), hi = p(0.9);
  const dark = clamp((mid - L) / (mid - lo), 0, 1);
  forest[i] = Math.round(255 * dark);
  bright[i] = Math.round(255 * clamp((L - p(0.75)) / (hi - p(0.75) + 1), 0, 1));
  // water: dark and blue-dominant
  water[i] = b > r + 6 && b >= g - 2 && L < mid ? 255 : 0;
}
fs.writeFileSync(`${OUT}/forest.bin`, forest); fs.writeFileSync(`${OUT}/water.bin`, water); fs.writeFileSync(`${OUT}/bright.bin`, bright);
fs.writeFileSync(`${OUT}/meta.json`, JSON.stringify({ W, H, CW, CH, k }));
// previews
const pc = createCanvas(CW, CH), pg = pc.getContext('2d'), pd = pg.createImageData(CW, CH);
for (let i = 0; i < CW * CH; i++) { pd.data[i * 4] = bright[i]; pd.data[i * 4 + 1] = 255 - forest[i]; pd.data[i * 4 + 2] = water[i]; pd.data[i * 4 + 3] = 255; }
pg.putImageData(pd, 0, 0); fs.writeFileSync(`${OUT}/cover.png`, pc.toBuffer('image/png'));
const rc = createCanvas(W, H), rg = rc.getContext('2d'), rd = rg.createImageData(W, H);
for (let i = 0; i < W * H; i++) { const v = (hgt[i] - 900) / 2100 * 200; rd.data[i * 4] = v; rd.data[i * 4 + 1] = v; rd.data[i * 4 + 2] = acc[i] > 3000 ? 255 : v; rd.data[i * 4 + 3] = 255; }
rg.putImageData(rd, 0, 0); fs.writeFileSync(`${OUT}/hgt.png`, rc.toBuffer('image/png'));
console.log('done');
