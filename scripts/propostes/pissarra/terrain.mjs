// Loads the shared DEM / inset / imagery tiles (z11) and derives the grids the
// chalk drawing is made from: elevation, inside-mask, land cover, rivers, and
// an oblique "voxel" projection raster (camera on the French side, looking south
// at the Cadí wall).
import { loadImage, createCanvas } from '@napi-rs/canvas';
import fs from 'fs';

export const Z = 11, X0 = 1032, Y0 = 755, NX = 5, NY = 4, W = 1280, H = 1024;
const lat0 = 42.45;
export const MPP = (40075016.686 * Math.cos((lat0 * Math.PI) / 180)) / (2048 * 256);

async function mosaic(kind) {
  const c = createCanvas(W, H), g = c.getContext('2d');
  for (let x = 0; x < NX; x++) for (let y = 0; y < NY; y++) {
    const f = `public/tiles/v2/${kind}/${Z}/${X0 + x}/${Y0 + y}.webp`;
    if (!fs.existsSync(f)) continue;
    g.drawImage(await loadImage(fs.readFileSync(f)), x * 256, y * 256);
  }
  return g.getImageData(0, 0, W, H).data;
}

export function lonLatToGrid(lon, lat) {
  const n = 2 ** Z * 256;
  const x = ((lon + 180) / 360) * n - X0 * 256;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - Y0 * 256;
  return [x, y];
}

export async function loadTerrain() {
  const dem = await mosaic('dem'), ins = await mosaic('inset'), img = await mosaic('imagery');
  const elev = new Float32Array(W * H), inside = new Uint8Array(W * H);
  const rgb = new Float32Array(W * H * 3), alpha = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const m = dem[i * 4] * 256 + dem[i * 4 + 1] + dem[i * 4 + 2] / 256 - 32768;
    elev[i] = m;
    const mi = ins[i * 4] * 256 + ins[i * 4 + 1] + ins[i * 4 + 2] / 256 - 32768;
    inside[i] = mi > 100 ? 1 : 0;
    rgb[i * 3] = img[i * 4]; rgb[i * 3 + 1] = img[i * 4 + 1]; rgb[i * 3 + 2] = img[i * 4 + 2];
    alpha[i] = img[i * 4 + 3];
  }
  // soft inside mask (distance to border), used to fade the drawing out loosely
  const dist = distanceInside(inside);
  return { elev, inside, rgb, alpha, dist };
}

function distanceInside(inside) {
  // two-pass chamfer distance (px) to the outside
  const d = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) d[i] = inside[i] ? 1e6 : 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (!d[i]) continue;
    let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + 1);
    if (y > 0) v = Math.min(v, d[i - W] + 1);
    if (x > 0 && y > 0) v = Math.min(v, d[i - W - 1] + 1.414);
    if (x < W - 1 && y > 0) v = Math.min(v, d[i - W + 1] + 1.414);
    d[i] = v;
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x; if (!d[i]) continue;
    let v = d[i];
    if (x < W - 1) v = Math.min(v, d[i + 1] + 1);
    if (y < H - 1) v = Math.min(v, d[i + W] + 1);
    if (x < W - 1 && y < H - 1) v = Math.min(v, d[i + W + 1] + 1.414);
    if (x > 0 && y < H - 1) v = Math.min(v, d[i + W - 1] + 1.414);
    d[i] = v;
  }
  return d;
}

export function blur(src, w, h, r, passes = 2) {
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

export function bilinear(arr, x, y) {
  if (x < 0 || y < 0 || x > W - 1.001 || y > H - 1.001) return 0;
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * W + x0;
  return (arr[i] * (1 - fx) + arr[i + 1] * fx) * (1 - fy) + (arr[i + W] * (1 - fx) + arr[i + W + 1] * fx) * fy;
}

// ---------- land cover ----------
export function landCover(T) {
  const { elev, inside, rgb, alpha } = T;
  const lum = new Float32Array(W * H), grn = new Float32Array(W * H), red = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2];
    lum[i] = alpha[i] > 10 ? 0.3 * r + 0.55 * g + 0.15 * b : 0;
    grn[i] = g - (r + b) / 2;
    red[i] = r - g;
  }
  // normalise per neighbourhood (two orthophoto sources with different colour)
  const lumB = blur(lum, W, H, 30), w8 = blur(Float32Array.from(alpha, (a) => (a > 10 ? 1 : 0)), W, H, 30);
  const redB = blur(red, W, H, 30);
  const rel = new Float32Array(W * H), forest = new Float32Array(W * H), fieldness = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const m = lumB[i] / Math.max(0.05, w8[i]);
    rel[i] = m > 1 ? lum[i] / m : 1;
    const e = elev[i];
    forest[i] = inside[i] && e < 2350 && rel[i] < 0.86 ? Math.min(1, (0.86 - rel[i]) * 6) : 0;
    const rb = redB[i] / Math.max(0.05, w8[i]);
    fieldness[i] = red[i] - rb; // browner than surroundings → ploughed field / stubble
  }
  return { rel, forest: blur(forest, W, H, 2, 1), fieldness: blur(fieldness, W, H, 1, 1) };
}

export function slopeAspect(elev) {
  const sx = new Float32Array(W * H), sy = new Float32Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    sx[i] = (elev[i + 1] - elev[i - 1]) / (2 * MPP);
    sy[i] = (elev[i + W] - elev[i - W]) / (2 * MPP);
  }
  return { sx, sy };
}

// ---------- rivers: priority-flood + D8 accumulation ----------
export function rivers(T) {
  const { elev, inside } = T;
  const filled = new Float32Array(W * H), done = new Uint8Array(W * H), dir = new Int32Array(W * H).fill(-1);
  // simple binary heap
  const heapI = [], heapV = [];
  const push = (i, v) => { heapI.push(i); heapV.push(v); let k = heapI.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heapV[p] <= heapV[k]) break; [heapI[p], heapI[k]] = [heapI[k], heapI[p]]; [heapV[p], heapV[k]] = [heapV[k], heapV[p]]; k = p; } };
  const pop = () => { const i = heapI[0], v = heapV[0]; const li = heapI.pop(), lv = heapV.pop(); if (heapI.length) { heapI[0] = li; heapV[0] = lv; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heapI.length && heapV[l] < heapV[m]) m = l; if (r < heapI.length && heapV[r] < heapV[m]) m = r; if (m === k) break; [heapI[m], heapI[k]] = [heapI[k], heapI[m]]; [heapV[m], heapV[k]] = [heapV[k], heapV[m]]; k = m; } } return [i, v]; };
  const N8 = [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!inside[i]) continue;
    let edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
    if (!edge) for (const d of N8) if (!inside[i + d]) { edge = true; break; }
    if (edge) { filled[i] = elev[i]; done[i] = 1; push(i, elev[i]); }
  }
  const order = [];
  while (heapI.length) {
    const [i] = pop(); order.push(i);
    const x = i % W;
    for (const d of N8) {
      const j = i + d; if (j < 0 || j >= W * H || done[j] || !inside[j]) continue;
      const jx = j % W; if (Math.abs(jx - x) > 1) continue;
      done[j] = 1; filled[j] = Math.max(elev[j], filled[i] + 0.01); dir[j] = i; push(j, filled[j]);
    }
  }
  const acc = new Float32Array(W * H);
  for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; acc[i] += 1; if (dir[i] >= 0) acc[dir[i]] += acc[i]; }
  return { acc, dir, order };
}

export function traceRivers(R, minAcc) {
  // Build polylines downstream from each "head" (cell with acc>=minAcc whose upstream cells are all < minAcc)
  const { acc, dir } = R;
  const isRiver = (i) => acc[i] >= minAcc;
  const upCount = new Int32Array(W * H);
  for (let i = 0; i < W * H; i++) if (isRiver(i) && dir[i] >= 0 && isRiver(dir[i])) upCount[dir[i]]++;
  const lines = [];
  const visited = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (!isRiver(i) || upCount[i] !== 0) continue;
    // walk down until we meet a visited cell (junction) or the edge
    const pts = []; let j = i;
    while (j >= 0) {
      pts.push([j % W, (j / W) | 0, acc[j]]);
      if (visited[j]) break;
      visited[j] = 1; j = dir[j];
    }
    lines.push(pts);
  }
  return lines;
}
