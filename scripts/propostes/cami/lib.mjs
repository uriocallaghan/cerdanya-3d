// Shared helpers for the «Camí» offline bake: tile mosaics, DEM access, mercator maths.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const PUBLIC = path.join(ROOT, 'public');
export const TILES = path.join(PUBLIC, 'tiles/v2');
export const OUT = path.join(PUBLIC, 'propostes/cami');

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);

export async function mosaic(layer, z, x0, x1, y0, y1) {
  const W = (x1 - x0 + 1) * 256, H = (y1 - y0 + 1) * 256, comps = [];
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++) {
      const p = path.join(TILES, layer, String(z), String(x), `${y}.webp`);
      if (fs.existsSync(p)) comps.push({ input: p, left: (x - x0) * 256, top: (y - y0) * 256 });
    }
  const data = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(comps).raw().toBuffer();
  return { data, W, H };
}

export const Z = 11, TX0 = 1032, TX1 = 1036, TY0 = 755, TY1 = 758;
export const GW = (TX1 - TX0 + 1) * 256, GH = (TY1 - TY0 + 1) * 256;
const WORLD = 256 * 2 ** Z;
export function toPx(lng, lat) {
  const x = ((lng + 180) / 360) * WORLD - TX0 * 256;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD - TY0 * 256;
  return [x, y];
}
export function toLngLat(px, py) {
  const lng = ((px + TX0 * 256) / WORLD) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * (py + TY0 * 256)) / WORLD;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return [lng, lat];
}
export const LAT0 = 42.45;
/** Ground metres per z11 pixel. */
export const MPP = (40075016.686 * Math.cos((LAT0 * Math.PI) / 180)) / WORLD;

export async function loadDem() {
  const { data, W, H } = await mosaic('dem', Z, TX0, TX1, TY0, TY1);
  const dem = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const m = data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768;
    dem[i] = m < 1 ? 0 : m;
  }
  return { dem, W, H };
}
export async function loadOrtho() {
  return mosaic('imagery', Z, TX0, TX1, TY0, TY1);
}

export function bilinear(a, W, H, x, y) {
  if (x < 0) x = 0; else if (x > W - 1.001) x = W - 1.001;
  if (y < 0) y = 0; else if (y > H - 1.001) y = H - 1.001;
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * W + x0;
  return (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + W] * (1 - fx) + a[i + W + 1] * fx) * fy;
}

/** Binary min-heap of [key, value] pairs stored in two parallel arrays. */
export class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, top = v[0], lk = k.pop(), lv = v.pop(), n = k.length;
    if (n) {
      let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}
