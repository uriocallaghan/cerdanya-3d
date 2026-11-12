// Shared helpers for the Diorama bake: tile mosaics and web-mercator maths.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const TILES = path.join(ROOT, 'public/tiles/v2');
export const X0 = 1032, Y0 = 755, NX = 5, NY = 4; // z11 tile range
export const MW = NX * 256, MH = NY * 256;        // 1280 x 1024
const WORLD = 256 * 2048;                          // z11 world size in px

export const lngToPx = (lng) => ((lng + 180) / 360) * WORLD - X0 * 256;
export const latToPx = (lat) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * WORLD - Y0 * 256;
};
export const pxToLng = (px) => ((px + X0 * 256) / WORLD) * 360 - 180;
export const pxToLat = (py) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * (py + Y0 * 256)) / WORLD))) * 180) / Math.PI;

/** RGBA mosaic of a tile set at zoom z (11, 12, 13…), covering the z11 range. */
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
