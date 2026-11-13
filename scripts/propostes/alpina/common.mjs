// Shared loaders for the alpina preprocessing (run from repo root).
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'fs';
export const TX0 = 1032, TY0 = 755, NTX = 5, NTY = 4, W = NTX * 256, H = NTY * 256; // z11 grid
export function lonToX(lon, z = 11) { return ((lon + 180) / 360 * 2 ** z - TX0 * 2 ** (z - 11)) * 256; }
export function latToY(lat, z = 11) { const s = Math.sin(lat * Math.PI / 180); return ((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z - TY0 * 2 ** (z - 11)) * 256; }
export async function loadGrid(kind, z = 11) {
  const f = 2 ** (z - 11), w = W * f, h = H * f;
  const c = createCanvas(w, h), g = c.getContext('2d');
  for (let x = 0; x < NTX * f; x++) for (let y = 0; y < NTY * f; y++) {
    const p = `public/tiles/v2/${kind}/${z}/${TX0 * f + x}/${TY0 * f + y}.webp`;
    if (!fs.existsSync(p)) continue;
    g.drawImage(await loadImage(p), x * 256, y * 256);
  }
  return { w, h, data: g.getImageData(0, 0, w, h).data, canvas: c };
}
export async function loadDEM(kind = 'dem') {
  const { w, h, data } = await loadGrid(kind, 11);
  const e = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) e[i] = data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768;
  return e;
}
export function savePNG(path, w, h, rgba) {
  const c = createCanvas(w, h), g = c.getContext('2d'); const im = g.createImageData(w, h); im.data.set(rgba); g.putImageData(im, 0, 0);
  fs.writeFileSync(path, c.toBuffer('image/png'));
}
export { createCanvas, loadImage, fs };
