// Stage A: terrain analysis on the z11 grid (1280×1024, ~56 m/px).
// Produces a filled DEM (extrapolated outside the territory), a land-cover class map
// derived from the orthophoto (used as information only), rivers and lakes.
import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { loadAll, W, H, lngToPx, latToPx } from './load.mjs';

export const C = { OUT: 0, FOREST: 1, MEADOW: 2, FIELD: 3, ALPINE: 4, ROCK: 5, SNOW: 6, WATER: 7, LAKE: 8 };

// deterministic hash noise
export function hash2(x, y, s = 0) {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function vnoise(x, y, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, s = 0, o = 4) {
  let a = 0, f = 1, w = 0.5, t = 0;
  for (let i = 0; i < o; i++) { a += w * vnoise(x * f, y * f, s + i * 17); t += w; f *= 2.03; w *= 0.5; }
  return a / t;
}

function boxBlur(src, w, h, r, passes = 2) {
  let a = Float32Array.from(src), b = new Float32Array(w * h);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      let acc = 0; const row = y * w;
      for (let x = -r; x <= r; x++) acc += a[row + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        b[row + x] = acc / (2 * r + 1);
        acc += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += b[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = acc / (2 * r + 1);
        acc += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
      }
    }
  }
  return a;
}
export { boxBlur };

// push-pull fill of unknown cells
function pushPull(val, known, w, h) {
  if (w <= 2 || h <= 2) {
    let s = 0, n = 0;
    for (let i = 0; i < w * h; i++) if (known[i]) { s += val[i]; n++; }
    const out = new Float32Array(w * h).fill(n ? s / n : 0);
    for (let i = 0; i < w * h; i++) if (known[i]) out[i] = val[i];
    return out;
  }
  const w2 = Math.ceil(w / 2), h2 = Math.ceil(h / 2);
  const v2 = new Float32Array(w2 * h2), k2 = new Uint8Array(w2 * h2);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
    let s = 0, n = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const xx = x * 2 + dx, yy = y * 2 + dy;
      if (xx < w && yy < h && known[yy * w + xx]) { s += val[yy * w + xx]; n++; }
    }
    if (n) { v2[y * w2 + x] = s / n; k2[y * w2 + x] = 1; }
  }
  const f2 = pushPull(v2, k2, w2, h2);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (known[i]) { out[i] = val[i]; continue; }
    // bilinear upsample
    const fx = Math.min(w2 - 1, Math.max(0, (x - 0.5) / 2)), fy = Math.min(h2 - 1, Math.max(0, (y - 0.5) / 2));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(w2 - 1, x0 + 1), y1 = Math.min(h2 - 1, y0 + 1);
    const tx = fx - x0, ty = fy - y0;
    out[i] = (f2[y0 * w2 + x0] * (1 - tx) + f2[y0 * w2 + x1] * tx) * (1 - ty) + (f2[y1 * w2 + x0] * (1 - tx) + f2[y1 * w2 + x1] * tx) * ty;
  }
  return out;
}

// distance transform (two-pass chamfer, good enough here)
export function chamfer(mask, w, h) {
  const d = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) d[i] = mask[i] ? 0 : 1e9;
  const a = 1, b = Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + a);
    if (y > 0) { v = Math.min(v, d[i - w] + a); if (x > 0) v = Math.min(v, d[i - w - 1] + b); if (x < w - 1) v = Math.min(v, d[i - w + 1] + b); }
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x; let v = d[i];
    if (x < w - 1) v = Math.min(v, d[i + 1] + a);
    if (y < h - 1) { v = Math.min(v, d[i + w] + a); if (x < w - 1) v = Math.min(v, d[i + w + 1] + b); if (x > 0) v = Math.min(v, d[i + w - 1] + b); }
    d[i] = v;
  }
  return d;
}

function countryMask() {
  const g = JSON.parse(fs.readFileSync('public/data/municipalities.geojson', 'utf8'));
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  for (const f of g.features) {
    const fr = String(f.properties.code).startsWith('66');
    ctx.fillStyle = fr ? '#ff0000' : '#00ff00';
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    ctx.beginPath();
    for (const poly of polys) for (const ring of poly) {
      ring.forEach(([lng, lat], i) => { const x = lngToPx(lng), y = latToPx(lat); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.closePath();
    }
    ctx.fill('evenodd');
  }
  const d = ctx.getImageData(0, 0, W, H).data, m = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) m[i] = d[i * 4] > 128 ? 1 : d[i * 4 + 1] > 128 ? 2 : 0; // 1 FR, 2 ES
  return m;
}

export async function analyse() {
  const { dem, inset, img } = await loadAll();
  const N = W * H;
  const country = countryMask();
  const inside = new Uint8Array(N);
  for (let i = 0; i < N; i++) inside[i] = dem[i] > 100 && img[i * 4 + 3] > 200 ? 1 : 0;

  // --- fill DEM outside: push-pull + mountains rising with distance
  const known = new Uint8Array(N);
  for (let i = 0; i < N; i++) known[i] = inset[i] ? 1 : 0;
  let filled = pushPull(dem, known, W, H);
  const dist = chamfer(known, W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (known[i]) continue;
    const d = dist[i];
    const n = (fbm(x / 22, y / 22, 3, 4) - 0.5) * Math.min(d, 40) * 14;
    filled[i] = Math.max(700, filled[i] - d * 16 + n);
  }
  // soften the seam
  const blurred = boxBlur(filled, W, H, 2, 2);
  for (let i = 0; i < N; i++) if (!known[i] || dist[i] < 4) filled[i] = known[i] && dist[i] === 0 && !inside[i] ? blurred[i] : known[i] ? filled[i] : blurred[i];
  for (let i = 0; i < N; i++) if (!known[i]) { const e = filled[i]; if (e > 2600) filled[i] = 2600; }
  const elev = boxBlur(filled, W, H, 2, 2);

  // --- slope (deg) and aspect
  const slope = new Float32Array(N);
  const px = 56; // metres per pixel (approx at 42.4°)
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    const dx = (elev[i + 1] - elev[i - 1]) / (2 * px), dy = (elev[i + W] - elev[i - W]) / (2 * px);
    slope[i] = (Math.atan(Math.hypot(dx, dy)) * 180) / Math.PI;
  }

  // --- orthophoto stats per country
  const lum = new Float32Array(N), exg = new Float32Array(N), blue = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const r = img[i * 4], g = img[i * 4 + 1], b = img[i * 4 + 2];
    lum[i] = 0.3 * r + 0.59 * g + 0.11 * b; exg[i] = 2 * g - r - b; blue[i] = b - (r + g) / 2;
  }
  const lumS = boxBlur(lum, W, H, 1, 1), exgS = boxBlur(exg, W, H, 1, 1);
  const rank = new Float32Array(N), grank = new Float32Array(N);
  for (const c of [1, 2]) {
    const idx = []; for (let i = 0; i < N; i++) if (inside[i] && country[i] === c) idx.push(i);
    const byL = idx.slice().sort((a, b) => lumS[a] - lumS[b]);
    byL.forEach((i, k) => { rank[i] = k / byL.length; });
    const byG = idx.slice().sort((a, b) => exgS[a] - exgS[b]);
    byG.forEach((i, k) => { grank[i] = k / byG.length; });
  }
  for (let i = 0; i < N; i++) if (inside[i] && !country[i]) { rank[i] = 0.5; grank[i] = 0.5; }

  // --- classes
  let cls = new Uint8Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, e = elev[i], s = slope[i];
    const n1 = fbm(x / 9, y / 9, 41, 3);
    let c;
    if (inside[i]) {
      if (lumS[i] < 40 && blue[i] > -2 && s < 4 && e > 1500) c = C.LAKE;
      else if (e > 2600 + (n1 - 0.5) * 200) c = C.SNOW;
      else if (e > 2150 && (rank[i] > 0.62 || s > 33)) c = C.ROCK;
      else if (rank[i] < (e < 1300 ? 0.2 : 0.36) && e < 2350) c = C.FOREST;
      else if (e > 1850) c = C.ALPINE;
      else if (e < 1330 && s < 8) c = C.FIELD;
      else c = C.MEADOW;
    } else {
      const n2 = fbm(x / 30, y / 30, 77, 3);
      if (e > 2280 && s > 24) c = C.ROCK;
      else if (e > 1350 && e < 2150 && n2 > 0.47) c = C.FOREST;
      else if (e > 1900) c = C.ALPINE;
      else c = C.MEADOW;
    }
    cls[i] = c;
  }
  // majority filter (radius 2) to remove speckle, twice
  for (let pass = 0; pass < 4; pass++) {
    const out = new Uint8Array(N); const cnt = new Int32Array(9);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      cnt.fill(0);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = Math.min(W - 1, Math.max(0, x + dx)), yy = Math.min(H - 1, Math.max(0, y + dy));
        cnt[cls[yy * W + xx]]++;
      }
      let best = cls[y * W + x], bn = cnt[best];
      for (let c = 0; c < 9; c++) if (cnt[c] > bn) { bn = cnt[c]; best = c; }
      out[y * W + x] = best;
    }
    cls = out;
  }

  // --- rivers: priority-flood fill then D8 accumulation
  const fillE = Float32Array.from(elev);
  {
    const done = new Uint8Array(N);
    // binary heap
    const heap = []; const push = (i) => { heap.push(i); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (fillE[heap[p]] <= fillE[heap[k]]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && fillE[heap[l]] < fillE[heap[m]]) m = l; if (r < heap.length && fillE[heap[r]] < fillE[heap[m]]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
    for (let i = 0; i < N; i++) {
      const x = i % W, y = (i / W) | 0;
      if (!inset[i] || x === 0 || y === 0 || x === W - 1 || y === H - 1) { done[i] = 1; fillE[i] = inset[i] ? fillE[i] : -1; }
    }
    for (let i = 0; i < N; i++) if (done[i]) { const x = i % W, y = (i / W) | 0; let edge = false; for (let k = 0; k < 4 && !edge; k++) { const xx = x + [1, -1, 0, 0][k], yy = y + [0, 0, 1, -1][k]; if (xx >= 0 && yy >= 0 && xx < W && yy < H && !done[yy * W + xx]) edge = true; } if (edge) push(i); }
    while (heap.length) {
      const i = pop(), x = i % W, y = (i / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue; const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const j = yy * W + xx;
        if (done[j]) continue; done[j] = 1;
        if (fillE[j] <= fillE[i]) fillE[j] = fillE[i] + 0.01;
        push(j);
      }
    }
  }
  const order = new Int32Array(N); for (let i = 0; i < N; i++) order[i] = i;
  order.sort((a, b) => fillE[b] - fillE[a]);
  const acc = new Float32Array(N).fill(1), down = new Int32Array(N).fill(-1);
  for (const i of order) {
    const x = i % W, y = (i / W) | 0; let best = -1, bd = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue; const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const j = yy * W + xx;
      const drop = (fillE[i] - fillE[j]) / Math.hypot(dx, dy);
      if (drop > bd) { bd = drop; best = j; }
    }
    down[i] = best; if (best >= 0) acc[best] += acc[i];
  }
  // distance to the territory; distS only counts cells south of it (foreground filler)
  const distT = chamfer(inside, W, H);
  const distS = new Float32Array(N).fill(1e9);
  for (let x = 0; x < W; x++) { let seen = -1; for (let y = 0; y < H; y++) { const i = y * W + x; if (inside[i]) seen = y; else if (seen >= 0) distS[i] = y - seen; } }
  return { dist: distT, distS, dem, elev, slope, cls, inside, inset, country, acc, down, img, rank };
}
