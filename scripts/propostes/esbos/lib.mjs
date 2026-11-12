// Shared helpers for the Esbós bake scripts: tile mosaics and small image ops.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const PUBLIC = path.join(ROOT, 'public');
export const BOUNDS = { west: 1.55, south: 42.25, east: 2.19, north: 42.65 };

export const lngToX = (lng, z) => ((lng + 180) / 360) * 2 ** z * 256;
export const latToY = (lat, z) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z * 256;
};

/** Mosaic of a tile set at zoom z over the z11 tile range 1032..1036 × 755..758. Returns RGBA ImageData. */
export async function mosaic(kind, z) {
  const f = 2 ** (z - 11);
  const x0 = 1032 * f, x1 = 1037 * f, y0 = 755 * f, y1 = 759 * f;
  const w = (x1 - x0) * 256, h = (y1 - y0) * 256;
  const cv = createCanvas(w, h), ctx = cv.getContext('2d');
  for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) {
    const p = path.join(PUBLIC, 'tiles/v2', kind, String(z), String(x), `${y}.webp`);
    if (!fs.existsSync(p)) continue;
    ctx.drawImage(await loadImage(p), (x - x0) * 256, (y - y0) * 256);
  }
  return ctx.getImageData(0, 0, w, h);
}

export const terrarium = (d, i) => d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;

/** Separable box blur of a Float32Array field, repeated `passes` times (≈ gaussian). */
export function blur(src, w, h, r, passes = 2) {
  let a = Float32Array.from(src), b = new Float32Array(src.length);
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

export function savePng(file, w, h, fill) {
  const cv = createCanvas(w, h), ctx = cv.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const c = fill(i);
    img.data[i * 4] = c[0]; img.data[i * 4 + 1] = c[1]; img.data[i * 4 + 2] = c[2]; img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  fs.writeFileSync(file, cv.toBuffer('image/png'));
}
