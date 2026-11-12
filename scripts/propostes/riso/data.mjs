// Shared data loading for the risograph proposal (offline, Node).
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
export const PUB = path.join(ROOT, 'public');

// DEM grid: z11, tiles x 1032..1036, y 755..758  -> 1280 x 1024 px
export const Z = 11, TX0 = 1032, TY0 = 755, NTX = 5, NTY = 4;
export const DW = NTX * 256, DH = NTY * 256;

export function lngToX(lng, z = Z) { return ((lng + 180) / 360) * Math.pow(2, z) * 256; }
export function latToY(lat, z = Z) {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * Math.pow(2, z) * 256;
}
export function yToLat(y, z = Z) {
  const n = Math.PI - (2 * Math.PI * y) / (Math.pow(2, z) * 256);
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}
export function xToLng(x, z = Z) { return (x / (Math.pow(2, z) * 256)) * 360 - 180; }
// local DEM pixel coords
export const lx = (lng) => lngToX(lng) - TX0 * 256;
export const ly = (lat) => latToY(lat) - TY0 * 256;

async function decode(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

export async function loadMosaic(kind, z, tx0, ty0, ntx, nty) {
  const W = ntx * 256, H = nty * 256;
  const out = new Uint8ClampedArray(W * H * 4);
  for (let ty = 0; ty < nty; ty++) for (let tx = 0; tx < ntx; tx++) {
    const f = path.join(PUB, 'tiles/v2', kind, String(z), String(tx0 + tx), `${ty0 + ty}.webp`);
    if (!fs.existsSync(f)) continue;
    const { data } = await decode(f);
    for (let y = 0; y < 256; y++) {
      const o = ((ty * 256 + y) * W + tx * 256) * 4;
      out.set(data.subarray(y * 256 * 4, (y + 1) * 256 * 4), o);
    }
  }
  return { data: out, w: W, h: H };
}

export async function loadDEM(kind = 'dem') {
  const m = await loadMosaic(kind, Z, TX0, TY0, NTX, NTY);
  const e = new Float32Array(DW * DH);
  for (let i = 0; i < DW * DH; i++) {
    const r = m.data[i * 4], g = m.data[i * 4 + 1], b = m.data[i * 4 + 2];
    e[i] = r * 256 + g + b / 256 - 32768;
  }
  return e;
}

export function loadJSON(rel) { return JSON.parse(fs.readFileSync(path.join(PUB, rel), 'utf8')); }

export async function savePNG(file, rgba, w, h) {
  await sharp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), { raw: { width: w, height: h, channels: 4 } }).png().toFile(file);
}
