// Shared data loading for the «Una sola línia» bake.
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = process.cwd();
const PUB = path.join(ROOT, 'public');

async function rawTile(file) {
  if (!fs.existsSync(file)) return null;
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

// Mosaic of XYZ tiles at zoom z covering the z11 range x 1032..1036, y 755..758.
export async function mosaic(layer, z) {
  const k = 1 << (z - 11);
  const x0 = 1032 * k, y0 = 755 * k, nx = 5 * k, ny = 4 * k;
  const W = nx * 256, H = ny * 256;
  const out = new Uint8ClampedArray(W * H * 4);
  for (let ty = 0; ty < ny; ty++) for (let tx = 0; tx < nx; tx++) {
    const t = await rawTile(path.join(PUB, 'tiles/v2', layer, String(z), String(x0 + tx), `${y0 + ty}.webp`));
    if (!t) continue;
    for (let y = 0; y < 256; y++) {
      const src = y * 256 * 4, dst = ((ty * 256 + y) * W + tx * 256) * 4;
      out.set(t.data.subarray(src, src + 256 * 4), dst);
    }
  }
  return { data: out, W, H, z, x0, y0 };
}

export function decodeDem(m) {
  const { W, H, data } = m;
  const e = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) e[i] = data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768;
  return e;
}

// lng/lat -> fractional pixel in the z11 mosaic (1280×1024)
export function lngLatToPx(lng, lat, z = 11) {
  const n = 2 ** z;
  const x = ((lng + 180) / 360) * n;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  const k = 1 << (z - 11);
  return [(x - 1032 * k) * 256, (y - 755 * k) * 256];
}

export function savePng(file, W, H, rgba) {
  return sharp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), { raw: { width: W, height: H, channels: 4 } }).png().toFile(file);
}
