// Shared helpers for the «Pinzellades» bake: tile mosaics, web-mercator maths, small image ops.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const TILES = path.join(ROOT, 'public/tiles/v2');
export const OUT = path.join(ROOT, 'public/propostes/tracos');
export const X0 = 1032, Y0 = 755, NX = 5, NY = 4; // z11 tile range
export const MW = NX * 256, MH = NY * 256;        // 1280 x 1024
const WORLD = 256 * 2048;                          // z11 world size in px

export const lngToPx = (lng) => ((lng + 180) / 360) * WORLD - X0 * 256;
export const latToPx = (lat) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * WORLD - Y0 * 256;
};

/** RGBA mosaic of a tile set at zoom z, covering the z11 range. */
export async function mosaic(kind, z = 11) {
  const k = 2 ** (z - 11);
  const w = MW * k, h = MH * k;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  for (let ty = 0; ty < NY * k; ty++) for (let tx = 0; tx < NX * k; tx++) {
    const f = path.join(TILES, kind, String(z), String(X0 * k + tx), `${Y0 * k + ty}.webp`);
    if (!existsSync(f)) continue;
    ctx.drawImage(await loadImage(f), tx * 256, ty * 256);
  }
  return { w, h, data: ctx.getImageData(0, 0, w, h).data };
}

export function elevations({ w, h, data }) {
  const e = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = data[i * 4 + 3];
    e[i] = a === 0 ? 0 : data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768;
  }
  return e;
}

/** Separable box blur, `r` px radius, `n` passes (≈ gaussian). */
export function blur(src, w, h, r, n = 2) {
  let a = Float32Array.from(src), b = new Float32Array(w * h);
  for (let p = 0; p < n; p++) {
    for (let y = 0; y < h; y++) {
      let s = 0; const o = y * w;
      for (let x = -r; x <= r; x++) s += a[o + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        b[o + x] = s / (2 * r + 1);
        s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let y = -r; y <= r; y++) s += b[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = s / (2 * r + 1);
        s += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
      }
    }
  }
  return a;
}

/** Bilinear sample of a Float32 grid. */
export function bil(a, w, h, x, y) {
  x = Math.min(w - 1.001, Math.max(0, x)); y = Math.min(h - 1.001, Math.max(0, y));
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0;
  return (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + w] * (1 - fx) + a[i + w + 1] * fx) * fy;
}

/** Deterministic PRNG (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Write an RGB(A) debug PNG. */
export async function png(file, w, h, rgba) {
  const sharp = (await import('sharp')).default;
  await sharp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), { raw: { width: w, height: h, channels: 4 } }).png().toFile(file);
}
