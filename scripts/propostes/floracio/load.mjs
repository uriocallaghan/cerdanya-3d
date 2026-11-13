// Shared loaders for the Floració bake (own code).
import { loadImage, createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
export const ROOT = new URL('../../../public/', import.meta.url).pathname;
export const X0 = 1032, Y0 = 755, NX = 5, NY = 4; // z11
export const W = NX * 256, H = NY * 256;
export async function mosaic(layer, z, x0, y0, nx, ny) {
  const c = createCanvas(nx * 256, ny * 256), g = c.getContext('2d');
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const p = `${ROOT}tiles/v2/${layer}/${z}/${x0 + i}/${y0 + j}.webp`;
    if (!fs.existsSync(p)) continue;
    g.drawImage(await loadImage(fs.readFileSync(p)), i * 256, j * 256);
  }
  return g.getImageData(0, 0, nx * 256, ny * 256);
}
export async function dem(layer = 'dem') {
  const im = await mosaic(layer, 11, X0, Y0, NX, NY), d = im.data, e = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) e[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
  return e;
}
// lng/lat -> world (z11 pixel within mosaic)
export function project(lng, lat) {
  const n = 2 ** 11 * 256;
  const x = ((lng + 180) / 360) * n;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  return [x - X0 * 256, y - Y0 * 256];
}
