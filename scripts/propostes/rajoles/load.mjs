// Assemble DEM / inset / imagery tiles into flat arrays covering the z11 extent.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'node:fs';
const ROOT = new URL('../../../public/tiles/v2/', import.meta.url).pathname;
export const X0 = 1032, Y0 = 755, NX = 5, NY = 4;
export async function mosaic(kind, z) {
  const s = 2 ** (z - 11), W = NX * 256 * s, H = NY * 256 * s;
  const c = createCanvas(W, H), g = c.getContext('2d');
  for (let ty = 0; ty < NY * s; ty++) for (let tx = 0; tx < NX * s; tx++) {
    const f = `${ROOT}${kind}/${z}/${X0 * s + tx}/${Y0 * s + ty}.webp`;
    if (!fs.existsSync(f)) continue;
    g.drawImage(await loadImage(fs.readFileSync(f)), tx * 256, ty * 256);
  }
  return { W, H, data: g.getImageData(0, 0, W, H).data };
}
export async function dem(kind = 'dem') {
  const m = await mosaic(kind, 11), n = m.W * m.H, h = new Float32Array(n);
  for (let i = 0; i < n; i++) { const r = m.data[i * 4], gg = m.data[i * 4 + 1], b = m.data[i * 4 + 2]; h[i] = r * 256 + gg + b / 256 - 32768; }
  return { W: m.W, H: m.H, h };
}
// lng/lat <-> pixel in z11 mosaic
export function ll2px(lng, lat, z = 11) {
  const n = 256 * 2 ** z;
  const x = (lng + 180) / 360 * n;
  const s = Math.sin(lat * Math.PI / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  const k = 2 ** (z - 11);
  return [x - X0 * 256 * k, y - Y0 * 256 * k];
}
