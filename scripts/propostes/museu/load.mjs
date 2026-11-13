// Shared loaders for the museu preprocessing (z11 DEM grid + imagery mosaics).
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'node:fs';
import path from 'node:path';
export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
export const PUB = path.join(ROOT, 'public');
export const X0 = 1032, Y0 = 755, NX = 5, NY = 4; // z11 tiles
export const W = NX * 256, H = NY * 256;
export async function mosaic(kind, z, scale = 1) {
  const w = W * scale, h = H * scale, c = createCanvas(w, h), g = c.getContext('2d');
  for (let ty = 0; ty < NY * scale; ty++) for (let tx = 0; tx < NX * scale; tx++) {
    const f = path.join(PUB, 'tiles/v2', kind, String(z), String(X0 * scale + tx), `${Y0 * scale + ty}.webp`);
    if (!fs.existsSync(f)) continue;
    const im = await loadImage(fs.readFileSync(f));
    g.drawImage(im, tx * 256, ty * 256);
  }
  return g.getImageData(0, 0, w, h);
}
export async function dem(kind = 'dem') {
  const im = await mosaic(kind, 11), d = im.data, out = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) { const r = d[i * 4], gg = d[i * 4 + 1], b = d[i * 4 + 2]; const m = r * 256 + gg + b / 256 - 32768; out[i] = m < 1 ? 0 : m; }
  return out;
}
// lng/lat -> z11 global-mosaic pixel coords
export function ll2px(lng, lat) {
  const n = 2 ** 11 * 256;
  const x = ((lng + 180) / 360) * n - X0 * 256;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - Y0 * 256;
  return [x, y];
}
export function savePNG(file, w, h, fill) {
  const c = createCanvas(w, h), g = c.getContext('2d'), im = g.createImageData(w, h);
  fill(im.data); g.putImageData(im, 0, 0); fs.writeFileSync(file, c.toBuffer('image/png'));
}
