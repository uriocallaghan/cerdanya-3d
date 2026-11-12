// «Ceres» — bakes the *information* the crayon drawing needs (never pictures):
//   public/propostes/ceres/grid.png   640×512, R = elevation, G = forest density, B = field warmth
//   public/propostes/ceres/data.json  peaks, rivers, lakes, places (all in z11 mosaic pixels)
// usage: node scripts/propostes/ceres/bake.mjs [debugDir]
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const PUB = path.join(ROOT, 'public');
const OUT = path.join(PUB, 'propostes/ceres');
const DBG = process.argv[2];
const W = 1280, H = 1024, X0 = 1032, Y0 = 755;

async function mosaic(dir, z, x0, x1, y0, y1) {
  const w = (x1 - x0 + 1) * 256, h = (y1 - y0 + 1) * 256;
  const c = createCanvas(w, h), g = c.getContext('2d');
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const f = path.join(PUB, 'tiles/v2', dir, String(z), String(x), `${y}.webp`);
    if (existsSync(f)) g.drawImage(await loadImage(readFileSync(f)), (x - x0) * 256, (y - y0) * 256);
  }
  return g.getImageData(0, 0, w, h);
}
const terrarium = (img) => {
  const n = img.width * img.height, out = new Float32Array(n), d = img.data;
  for (let i = 0; i < n; i++) out[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
  return out;
};
const lngLatToPx = (lng, lat) => {
  const r = (lat * Math.PI) / 180;
  return [(((lng + 180) / 360) * 2048 - X0) * 256, (((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2048 - Y0) * 256];
};

const dem = terrarium(await mosaic('dem', 11, X0, 1036, Y0, 758));
const inset = terrarium(await mosaic('inset', 11, X0, 1036, Y0, 758));
const photo = await mosaic('imagery', 12, 2064, 2073, 1510, 1517); // 2560×2048, 2 px per z11 px
const inside = new Uint8Array(W * H);
for (let i = 0; i < W * H; i++) inside[i] = inset[i] > 1 ? 1 : 0;

// ---------- land cover from the orthophoto (information only) ----------
const forestPx = new Float32Array(W * H), warmPx = new Float32Array(W * H);
{
  const p = photo.data, PW = photo.width;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let f = 0, wsum = 0, n = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const j = ((y * 2 + dy) * PW + x * 2 + dx) * 4;
      if (p[j + 3] < 128) continue;
      const r = p[j], g = p[j + 1], b = p[j + 2];
      const lum = 0.3 * r + 0.59 * g + 0.11 * b;
      // forest: dark and not reddish (two photo sources: the south is warmer, the north cooler)
      if (lum < 62 && g >= r - 6 && g >= b - 4) f++;
      // warmth of open ground: ripe/ochre fields vs green pasture
      wsum += Math.max(0, Math.min(1, (r - g + 8) / 40)) * Math.max(0, Math.min(1, (lum - 70) / 50));
      n++;
    }
    if (n) { forestPx[y * W + x] = f / n; warmPx[y * W + x] = wsum / n; }
  }
}

// ---------- 640×512 information grid ----------
const GW = 640, GH = 512;
{
  const c = createCanvas(GW, GH), g = c.getContext('2d'), im = g.createImageData(GW, GH);
  // forest: box blur a little so clumps are solid
  const blur = (src, rad) => {
    const out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let s = 0, n = 0;
      for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H || !inside[yy * W + xx]) continue;
        s += src[yy * W + xx]; n++;
      }
      out[y * W + x] = n ? s / n : 0;
    }
    return out;
  };
  const fb = blur(forestPx, 2), wb = blur(warmPx, 3);
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    let e = 0, n = 0, f = 0, w = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const i = (y * 2 + dy) * W + x * 2 + dx;
      if (!inside[i]) continue;
      e += dem[i]; f += fb[i]; w += wb[i]; n++;
    }
    const j = (y * GW + x) * 4;
    if (n >= 2) {
      im.data[j] = Math.max(1, Math.min(255, Math.round((e / n - 880) / 8)));
      im.data[j + 1] = Math.round(Math.min(1, f / n) * 255);
      im.data[j + 2] = Math.round(Math.min(1, w / n) * 255);
    }
    im.data[j + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  writeFileSync(path.join(OUT, 'grid.png'), c.toBuffer('image/png'));
  if (DBG) writeFileSync(path.join(DBG, 'grid.png'), c.toBuffer('image/png'));
}

// ---------- peaks: local maxima of a lightly smoothed DEM ----------
const smooth = new Float32Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  let s = 0, n = 0;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const xx = x + dx, yy = y + dy;
    if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
    const v = dem[yy * W + xx]; if (v > 1) { s += v; n++; }
  }
  smooth[y * W + x] = n ? s / n : 0;
}
const peaks = [];
const PR = 5;
for (let y = PR; y < H - PR; y++) for (let x = PR; x < W - PR; x++) {
  const v = smooth[y * W + x];
  if (v < 1380 || dem[y * W + x] < 1) continue;
  let top = true, lo = v;
  for (let dy = -PR; dy <= PR && top; dy++) for (let dx = -PR; dx <= PR; dx++) {
    const u = smooth[(y + dy) * W + x + dx];
    if (u > v || (u === v && (dy < 0 || (dy === 0 && dx < 0)))) { top = false; break; }
    if (u > 1 && u < lo) lo = u;
  }
  if (top && v - lo > 45) peaks.push([x, y, Math.round(dem[y * W + x]), Math.round(v - lo)]);
}
peaks.sort((a, b) => b[2] - a[2]);

// ---------- rivers: priority-flood + D8 flow accumulation ----------
const filled = new Float32Array(W * H).fill(Infinity);
const dir = new Int32Array(W * H).fill(-1);
{
  // min-heap of [elev, idx]
  const he = [], hi = [];
  const push = (e, i) => { let k = he.length; he.push(e); hi.push(i); while (k > 0) { const p = (k - 1) >> 1; if (he[p] <= e) break; he[k] = he[p]; hi[k] = hi[p]; k = p; } he[k] = e; hi[k] = i; };
  const pop = () => { const e0 = he[0], i0 = hi[0], e = he.pop(), i = hi.pop(), n = he.length; if (n) { let k = 0; for (;;) { let c = 2 * k + 1; if (c >= n) break; if (c + 1 < n && he[c + 1] < he[c]) c++; if (he[c] >= e) break; he[k] = he[c]; hi[k] = hi[c]; k = c; } he[k] = e; hi[k] = i; } return [e0, i0]; };
  const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  // seeds: inside cells that touch the outside (the map edge is the outlet)
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x; if (!inside[i]) continue;
    if (!inside[i - 1] || !inside[i + 1] || !inside[i - W] || !inside[i + W]) { filled[i] = dem[i]; push(dem[i], i); }
  }
  while (he.length) {
    const [e, i] = pop(); const x = i % W, y = (i / W) | 0;
    for (const [dx, dy] of NB) {
      const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const j = yy * W + xx; if (!inside[j] || filled[j] !== Infinity) continue;
      filled[j] = Math.max(dem[j], e + 0.001); dir[j] = i; push(filled[j], j);
    }
  }
}
const acc = new Float32Array(W * H);
{
  const order = []; for (let i = 0; i < W * H; i++) if (inside[i]) order.push(i);
  order.sort((a, b) => filled[b] - filled[a]);
  for (const i of order) { acc[i] += 1; if (dir[i] >= 0) acc[dir[i]] += acc[i]; }
}
// trace channels: from each channel head downstream until joining an already traced channel
const TH = 900; // cells (≈ 3 km²)
const taken = new Uint8Array(W * H);
const heads = [];
for (let i = 0; i < W * H; i++) if (acc[i] >= TH) heads.push(i);
// sort by accumulation at the *mouth*: trace longest first → start from cells with the smallest acc ≥ TH that have no upstream channel
const hasUp = new Uint8Array(W * H);
for (const i of heads) if (dir[i] >= 0) hasUp[dir[i]] = 1;
const sources = heads.filter((i) => !hasUp[i]);
const lengthFrom = (i) => { let n = 0; while (i >= 0) { n++; i = dir[i]; } return n; };
sources.sort((a, b) => lengthFrom(b) - lengthFrom(a));
const rivers = [];
for (const s of sources) {
  const pts = []; let i = s;
  while (i >= 0) { pts.push([i % W, (i / W) | 0, acc[i]]); if (taken[i]) break; taken[i] = 1; i = dir[i]; }
  if (pts.length < 14) continue;
  // simplify (every ~5 cells, keep ends)
  const out = [];
  for (let k = 0; k < pts.length; k += 5) out.push(pts[k]);
  if (out[out.length - 1] !== pts[pts.length - 1]) out.push(pts[pts.length - 1]);
  rivers.push(out.map(([x, y, a]) => [x, y, Math.round(a)]));
}

// ---------- lakes: flat, connected, high DEM surfaces ----------
const lakes = [];
{
  const flat = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x; if (!inside[i]) continue;
    const v = dem[i];
    if (Math.abs(dem[i - 1] - v) < 0.6 && Math.abs(dem[i + 1] - v) < 0.6 && Math.abs(dem[i - W] - v) < 0.6 && Math.abs(dem[i + W] - v) < 0.6) flat[i] = 1;
  }
  const seen = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (!flat[i] || seen[i]) continue;
    const q = [i]; seen[i] = 1; let sx = 0, sy = 0, n = 0, minx = 1e9, maxx = 0, miny = 1e9, maxy = 0;
    while (q.length) {
      const j = q.pop(), x = j % W, y = (j / W) | 0; sx += x; sy += y; n++;
      minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y);
      for (const k of [j - 1, j + 1, j - W, j + W]) if (flat[k] && !seen[k]) { seen[k] = 1; q.push(k); }
    }
    if (n >= 12) lakes.push([+(sx / n).toFixed(1), +(sy / n).toFixed(1), maxx - minx + 3, maxy - miny + 3, Math.round(dem[i]), n]);
  }
  lakes.sort((a, b) => b[5] - a[5]);
}

// ---------- places ----------
const gj = JSON.parse(readFileSync(path.join(PUB, 'data/places.geojson'), 'utf8'));
const places = gj.features.map((f) => {
  const p = f.properties, [x, y] = lngLatToPx(...f.geometry.coordinates);
  const e = dem[Math.round(y) * W + Math.round(x)];
  return { n: p.name, p: p.priority, k: p.kind, s: p.sector, a: p.altitude != null ? Math.round(p.altitude) : (e > 1 ? Math.round(e) : null), x: +x.toFixed(1), y: +y.toFixed(1) };
});

// ---------- outline (coarse, for fitting the map on the sheet) ----------
const hull = [];
for (let y = 0; y < H; y += 8) { let a = -1, b = -1; for (let x = 0; x < W; x++) if (inside[y * W + x]) { if (a < 0) a = x; b = x; } if (a >= 0) hull.push([a, y], [b, y]); }

writeFileSync(path.join(OUT, 'data.json'), JSON.stringify({ w: W, h: H, peaks, rivers, lakes: lakes.slice(0, 12), places, hull }));
console.log('peaks', peaks.length, 'rivers', rivers.length, 'lakes', lakes.length, lakes.slice(0, 12));
console.log('top peaks', peaks.slice(0, 8));

if (DBG) {
  const c = createCanvas(W, H), g = c.getContext('2d'), im = g.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    const e = dem[i], f = forestPx[i], w = warmPx[i];
    let r = 20, gg = 20, b = 20;
    if (inside[i]) { r = 120 + w * 135; gg = 200 - f * 120; b = 90 - f * 60; if (e > 2300) { r = 170; gg = 160; b = 200; } if (e > 2700) { r = gg = b = 255; } if (f > 0.5) { r = 30; gg = 90; b = 60; } }
    im.data[i * 4] = r; im.data[i * 4 + 1] = gg; im.data[i * 4 + 2] = b; im.data[i * 4 + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  g.strokeStyle = '#06f'; for (const r of rivers) { g.lineWidth = Math.min(5, 0.8 + Math.sqrt(r[r.length - 1][2]) / 60); g.beginPath(); r.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }
  g.fillStyle = '#f0f'; for (const [x, y, e] of peaks) { g.beginPath(); g.arc(x, y, e > 2400 ? 4 : 2, 0, 7); g.fill(); }
  g.strokeStyle = '#0ff'; g.lineWidth = 2; for (const [x, y, w, h] of lakes.slice(0, 12)) g.strokeRect(x - w / 2, y - h / 2, w, h);
  g.fillStyle = '#f00'; g.font = '10px sans-serif'; for (const p of places) if (p.p >= 2) { g.fillRect(p.x - 2, p.y - 2, 4, 4); g.fillText(p.n, p.x + 4, p.y + 3); }
  writeFileSync(path.join(DBG, 'bake.png'), c.toBuffer('image/png'));
}
