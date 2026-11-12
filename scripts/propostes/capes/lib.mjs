// Shared helpers for the «Paper retallat» bake: tile mosaics, web-mercator maths, small raster tools.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const TILES = path.join(ROOT, 'public/tiles/v2');
export const OUT = path.join(ROOT, 'public/propostes/capes');
export const X0 = 1032, Y0 = 755, NX = 5, NY = 4; // z11 tile range
export const MW = NX * 256, MH = NY * 256; // 1280 x 1024
const WORLD = 256 * 2048;

export const lngToPx = (lng) => ((lng + 180) / 360) * WORLD - X0 * 256;
export const latToPx = (lat) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * WORLD - Y0 * 256;
};

/** RGBA mosaic of a tile set at zoom z covering the z11 range. */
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

/** Float32 elevations (metres) from a terrarium mosaic; 0 where there is no data. */
export function elevations({ w, h, data }) {
  const e = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = data[i * 4 + 3];
    e[i] = a === 0 ? 0 : data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768;
  }
  return e;
}

/** Separable gaussian blur of a Float32 field. */
export function blur(src, w, h, sigma) {
  const r = Math.max(1, Math.ceil(sigma * 3));
  const k = new Float32Array(2 * r + 1);
  let s = 0;
  for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma)); s += k[i + r]; }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 0;
    for (let i = -r; i <= r; i++) { const xx = Math.min(w - 1, Math.max(0, x + i)); a += src[y * w + xx] * k[i + r]; }
    tmp[y * w + x] = a;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 0;
    for (let i = -r; i <= r; i++) { const yy = Math.min(h - 1, Math.max(0, y + i)); a += tmp[yy * w + x] * k[i + r]; }
    out[y * w + x] = a;
  }
  return out;
}

/** Deterministic RNG. */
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

/** Write an RGBA buffer as PNG (debugging and textures). */
export async function writePng(file, w, h, rgba) {
  const { default: sharp } = await import('sharp');
  await sharp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), { raw: { width: w, height: h, channels: 4 } }).png().toFile(file);
}
