// Shared helpers for the «Món» bake: tile mosaics, web-mercator maths, noise, blur.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const TILES = path.join(ROOT, 'public/tiles/v2');
export const OUT = path.join(ROOT, 'public/propostes/mon/data');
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

/** Float32 elevations (metres) from a terrarium mosaic. */
export function elevations({ w, h, data }) {
  const e = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = data[i * 4 + 3];
    e[i] = a === 0 ? 0 : data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768;
  }
  return e;
}

// seeded random + value noise
export function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0), ((s ^ (s >>> 13)) >>> 0) / 4294967296); }
export const hash2 = (x, y, s = 0) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s + 1, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const fade = (t) => t * t * (3 - 2 * t);
export function vnoise(x, y, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = fade(x - xi), fy = fade(y - yi);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
export const fbm = (x, y, s = 0) => (vnoise(x, y, s) * 4 + vnoise(x * 2.03, y * 2.03, s + 1) * 2 + vnoise(x * 4.1, y * 4.1, s + 2)) / 7;

/** separable box blur ×3 ≈ gaussian on a w×h float field; optional normalising weight */
export function blur(src, w, h, r, weight) {
  const a = Float32Array.from(src), wt = weight ? Float32Array.from(weight) : null, tmp = new Float32Array(a.length);
  const pass = (buf) => {
    for (let it = 0; it < 3; it++) {
      for (let y = 0; y < h; y++) { let s = 0; const row = y * w;
        for (let x = -r; x < w; x++) { if (x + r < w) s += buf[row + x + r]; if (x - r - 1 >= 0) s -= buf[row + x - r - 1]; if (x >= 0) tmp[row + x] = s / (2 * r + 1); } }
      for (let x = 0; x < w; x++) { let s = 0;
        for (let y = -r; y < h; y++) { if (y + r < h) s += tmp[(y + r) * w + x]; if (y - r - 1 >= 0) s -= tmp[(y - r - 1) * w + x]; if (y >= 0) buf[y * w + x] = s / (2 * r + 1); } }
    }
  };
  if (wt) { for (let i = 0; i < a.length; i++) a[i] *= wt[i]; pass(a); pass(wt); for (let i = 0; i < a.length; i++) a[i] = wt[i] > 1e-4 ? a[i] / wt[i] : 0; } else pass(a);
  return a;
}
export const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
