// Load the shared tiles of the repo as mosaics (offline, Node).
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
export const PUB = path.join(ROOT, 'public');
export const BOUNDS = { w: 1.55, s: 42.25, e: 2.19, n: 42.65 };

export const lng2x = (lng, z) => ((lng + 180) / 360) * 256 * 2 ** z;
export const lat2y = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 256 * 2 ** z;
};

// Returns { w, h, data(Uint8ClampedArray RGBA), x0, y0 (global pixel of top-left), z }
export async function mosaic(layer, z) {
  const x0 = Math.floor(lng2x(BOUNDS.w, z) / 256), x1 = Math.floor(lng2x(BOUNDS.e, z) / 256);
  const y0 = Math.floor(lat2y(BOUNDS.n, z) / 256), y1 = Math.floor(lat2y(BOUNDS.s, z) / 256);
  const w = (x1 - x0 + 1) * 256, h = (y1 - y0 + 1) * 256;
  const cv = createCanvas(w, h), ctx = cv.getContext('2d');
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const f = path.join(PUB, 'tiles/v2', layer, String(z), String(x), `${y}.webp`);
    if (!fs.existsSync(f)) continue;
    const img = await loadImage(fs.readFileSync(f));
    ctx.drawImage(img, (x - x0) * 256, (y - y0) * 256);
  }
  const data = ctx.getImageData(0, 0, w, h).data;
  return { w, h, data, x0: x0 * 256, y0: y0 * 256, z };
}

export async function dem(layer = 'dem') {
  const m = await mosaic(layer, 11);
  const e = new Float32Array(m.w * m.h);
  for (let i = 0; i < e.length; i++) {
    const r = m.data[i * 4], g = m.data[i * 4 + 1], b = m.data[i * 4 + 2];
    e[i] = r * 256 + g + b / 256 - 32768;
  }
  return { ...m, e };
}

export function places() {
  return JSON.parse(fs.readFileSync(path.join(PUB, 'data/places.geojson'), 'utf8')).features;
}
