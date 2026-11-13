// Shared terrain grids for the almanac preprocessing (run from the repo root).
// DEM z11 (terrarium), orthophoto z12 (only as information: forest / open / rock),
// municipality sector mask, forest classification, hydrology.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'fs';

const ROOT = 'public';
export const DEM_Z = 11, DEM_X0 = 1032, DEM_Y0 = 755, DEM_NX = 5, DEM_NY = 4;
export const IMG_Z = 12, IMG_X0 = 2065, IMG_Y0 = 1510, IMG_NX = 8, IMG_NY = 7;

export const lngToPx = (lng, z) => ((lng + 180) / 360) * 256 * 2 ** z;
export const latToPx = (lat, z) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** z;
};
export const pxToLng = (x, z) => (x / (256 * 2 ** z)) * 360 - 180;
export const pxToLat = (y, z) => {
  const n = Math.PI - (2 * Math.PI * y) / (256 * 2 ** z);
  return (180 / Math.PI) * Math.atan(Math.sinh(n));
};

async function stitch(dir, z, x0, y0, nx, ny) {
  const c = createCanvas(nx * 256, ny * 256), g = c.getContext('2d');
  for (let x = 0; x < nx; x++) for (let y = 0; y < ny; y++) {
    const p = `${ROOT}/tiles/v2/${dir}/${z}/${x0 + x}/${y0 + y}.webp`;
    if (fs.existsSync(p)) g.drawImage(await loadImage(p), x * 256, y * 256);
  }
  return g.getImageData(0, 0, c.width, c.height);
}

export async function loadGrids() {
  const dimg = await stitch('dem', DEM_Z, DEM_X0, DEM_Y0, DEM_NX, DEM_NY);
  const W = dimg.width, H = dimg.height;
  const dem = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const r = dimg.data[i * 4], g = dimg.data[i * 4 + 1], b = dimg.data[i * 4 + 2];
    const m = r * 256 + g + b / 256 - 32768;
    dem[i] = m < 1 ? 0 : m;
  }
  const iimg = await stitch('inset', DEM_Z, DEM_X0, DEM_Y0, DEM_NX, DEM_NY);
  const inside = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const r = iimg.data[i * 4], g = iimg.data[i * 4 + 1], b = iimg.data[i * 4 + 2];
    inside[i] = r * 256 + g + b / 256 - 32768 > 1 ? 1 : 0;
  }
  // orthophoto
  const oimg = await stitch('imagery', IMG_Z, IMG_X0, IMG_Y0, IMG_NX, IMG_NY);
  const OW = oimg.width, OH = oimg.height;
  // sector mask (alta = IGN imagery, baixa = ICGC imagery)
  const mc = createCanvas(OW, OH), mg = mc.getContext('2d');
  const muni = JSON.parse(fs.readFileSync(`${ROOT}/data/municipalities.geojson`, 'utf8'));
  for (const f of muni.features) {
    mg.fillStyle = f.properties.sector === 'alta' ? '#ff0000' : '#0000ff';
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    mg.beginPath();
    for (const poly of polys) for (const ring of poly) {
      ring.forEach(([lng, lat], k) => {
        const x = lngToPx(lng, IMG_Z) - IMG_X0 * 256, y = latToPx(lat, IMG_Z) - IMG_Y0 * 256;
        k ? mg.lineTo(x, y) : mg.moveTo(x, y);
      });
      mg.closePath();
    }
    mg.fill('evenodd');
  }
  const sec = mg.getImageData(0, 0, OW, OH).data;
  // forest classification per source: dark + not too red relative to the source's statistics
  const lum = new Float32Array(OW * OH), alpha = new Uint8Array(OW * OH), src = new Uint8Array(OW * OH);
  const hist = [new Float64Array(256), new Float64Array(256)];
  for (let i = 0; i < OW * OH; i++) {
    const r = oimg.data[i * 4], g = oimg.data[i * 4 + 1], b = oimg.data[i * 4 + 2], a = oimg.data[i * 4 + 3];
    alpha[i] = a > 200 ? 1 : 0;
    src[i] = sec[i * 4] > sec[i * 4 + 2] ? 1 : 0;
    lum[i] = 0.3 * r + 0.55 * g + 0.15 * b;
    if (alpha[i]) hist[src[i]][Math.min(255, lum[i] | 0)]++;
  }
  const pct = (h, p) => { let tot = 0; for (const v of h) tot += v; let acc = 0; for (let k = 0; k < 256; k++) { acc += h[k]; if (acc >= tot * p) return k; } return 255; };
  const thr = [pct(hist[0], 0.36), pct(hist[1], 0.36)];
  const bright = [pct(hist[0], 0.93), pct(hist[1], 0.93)];
  // box-smooth luminance a little (forest is textured)
  const sl = boxBlur(lum, OW, OH, 1);
  const forest = new Uint8Array(OW * OH), rocky = new Uint8Array(OW * OH);
  for (let i = 0; i < OW * OH; i++) {
    if (!alpha[i]) continue;
    const r = oimg.data[i * 4], g = oimg.data[i * 4 + 1];
    forest[i] = sl[i] < thr[src[i]] && g >= r * 0.82 ? 1 : 0;
    rocky[i] = sl[i] > bright[src[i]] ? 1 : 0;
  }
  // clean forest map: majority filter
  const fsm = boxBlur(Float32Array.from(forest), OW, OH, 2);
  for (let i = 0; i < OW * OH; i++) forest[i] = fsm[i] > 0.45 ? 1 : 0;
  return { W, H, dem, inside, OW, OH, forest, rocky, thr };
}

export function boxBlur(a, W, H, r) {
  const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    let s = 0, n = 0;
    for (let x = -r; x < W + r; x++) {
      if (x + r < W) { s += a[y * W + x + r]; n++; }
      if (x - r - 1 >= 0) { s -= a[y * W + x - r - 1]; n--; }
      if (x >= 0) tmp[y * W + x] = s / n;
    }
  }
  for (let x = 0; x < W; x++) {
    let s = 0, n = 0;
    for (let y = -r; y < H + r; y++) {
      if (y + r < H) { s += tmp[(y + r) * W + x]; n++; }
      if (y - r - 1 >= 0) { s -= tmp[(y - r - 1) * W + x]; n--; }
      if (y >= 0) out[y * W + x] = s / n;
    }
  }
  return out;
}

// Sampling helpers in lng/lat
export function makeSampler(G) {
  const { W, H, dem, OW, OH, forest, rocky } = G;
  const demAt = (lng, lat) => {
    const x = lngToPx(lng, DEM_Z) - DEM_X0 * 256 - 0.5, y = latToPx(lat, DEM_Z) - DEM_Y0 * 256 - 0.5;
    if (x < 0 || y < 0 || x >= W - 1 || y >= H - 1) return 0;
    const ix = x | 0, iy = y | 0, fx = x - ix, fy = y - iy, i = iy * W + ix;
    const a = dem[i], b = dem[i + 1], c = dem[i + W], d = dem[i + W + 1];
    if (!a || !b || !c || !d) return 0;
    return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
  };
  const mapAt = (arr, lng, lat) => {
    const x = Math.round(lngToPx(lng, IMG_Z) - IMG_X0 * 256 - 0.5), y = Math.round(latToPx(lat, IMG_Z) - IMG_Y0 * 256 - 0.5);
    if (x < 0 || y < 0 || x >= OW || y >= OH) return 0;
    return arr[y * OW + x];
  };
  return { demAt, forestAt: (lng, lat) => mapAt(forest, lng, lat), rockyAt: (lng, lat) => mapAt(rocky, lng, lat) };
}

// Priority-flood fill + D8 flow accumulation on the DEM grid; returns stream polylines in lng/lat.
export function hydrology(G, threshold = 900) {
  const { W, H, dem } = G;
  const N = W * H, filled = new Float32Array(dem), done = new Uint8Array(N);
  // simple binary heap
  const heap = [], push = (i) => { heap.push(i); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (filled[heap[p]] <= filled[heap[k]]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && filled[heap[l]] < filled[heap[m]]) m = l; if (r < heap.length && filled[heap[r]] < filled[heap[m]]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  for (let i = 0; i < N; i++) { const x = i % W, y = (i / W) | 0; if (dem[i] <= 0) { done[i] = 1; continue; } let edge = x === 0 || y === 0 || x === W - 1 || y === H - 1; if (!edge) for (const d of [-1, 1, -W, W]) if (dem[i + d] <= 0) edge = true; if (edge) { done[i] = 1; push(i); } }
  const order = [];
  const nb = [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1];
  while (heap.length) {
    const i = pop(); order.push(i);
    const x = i % W;
    for (const d of nb) {
      const j = i + d; if (j < 0 || j >= N) continue; const xj = j % W; if (Math.abs(xj - x) > 1) continue;
      if (done[j]) continue; done[j] = 1; filled[j] = Math.max(filled[j], filled[i] + 0.01); push(j);
    }
  }
  // flow direction: steepest descent on filled
  const to = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) {
    if (dem[i] <= 0) continue; const x = i % W; let best = -1, bs = 0;
    for (const d of nb) { const j = i + d; if (j < 0 || j >= N) continue; if (Math.abs((j % W) - x) > 1) continue; const dist = (d === 1 || d === -1 || d === W || d === -W) ? 1 : 1.414; const s = (filled[i] - filled[j]) / dist; if (s > bs) { bs = s; best = j; } }
    to[i] = best;
  }
  const acc = new Float32Array(N).fill(1);
  for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; if (to[i] >= 0) acc[to[i]] += acc[i]; }
  // trace streams from heads (cells above threshold whose upstream neighbours are all below)
  const isStream = (i) => acc[i] >= threshold && dem[i] > 0;
  const hasUp = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (isStream(i) && to[i] >= 0) hasUp[to[i]] = 1;
  const visited = new Uint8Array(N), lines = [];
  for (let i = 0; i < N; i++) {
    if (!isStream(i) || hasUp[i]) continue;
    const pts = []; let j = i, guard = 0;
    while (j >= 0 && guard++ < 5000) {
      pts.push([pxToLng((j % W) + 0.5 + DEM_X0 * 256, DEM_Z), pxToLat(((j / W) | 0) + 0.5 + DEM_Y0 * 256, DEM_Z), acc[j]]);
      if (visited[j]) break; visited[j] = 1; j = to[j];
    }
    if (pts.length > 3) lines.push(pts);
  }
  return { acc, lines };
}
