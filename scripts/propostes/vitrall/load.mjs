// Load the z11 DEM, inset mask and orthophoto into flat arrays (1280×1024).
import sharp from 'sharp';
import path from 'node:path';
export const Z = 11, X0 = 1032, Y0 = 755, NX = 5, NY = 4, W = NX * 256, H = NY * 256;
const root = path.resolve('public/tiles/v2');
async function raw(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}
export function lngToPx(lng) { return ((lng + 180) / 360) * (1 << Z) * 256 - X0 * 256; }
export function latToPx(lat) {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * (1 << Z) * 256 - Y0 * 256;
}
export async function loadAll() {
  const dem = new Float32Array(W * H), inset = new Uint8Array(W * H), img = new Uint8Array(W * H * 4);
  for (let tx = 0; tx < NX; tx++) for (let ty = 0; ty < NY; ty++) {
    const d = await raw(`${root}/dem/11/${X0 + tx}/${Y0 + ty}.webp`);
    const s = await raw(`${root}/inset/11/${X0 + tx}/${Y0 + ty}.webp`);
    let im = null;
    try { im = await raw(`${root}/imagery/11/${X0 + tx}/${Y0 + ty}.webp`); } catch {}
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4, o = (ty * 256 + y) * W + tx * 256 + x;
      dem[o] = d.data[i] * 256 + d.data[i + 1] + d.data[i + 2] / 256 - 32768;
      const si = s.data[i] * 256 + s.data[i + 1] + s.data[i + 2] / 256 - 32768;
      inset[o] = si > 100 ? 1 : 0;
      if (im) for (let c = 0; c < 4; c++) img[o * 4 + c] = im.data[i + c];
    }
  }
  return { dem, inset, img };
}
