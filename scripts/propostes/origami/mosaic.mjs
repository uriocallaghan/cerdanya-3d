// Shared helpers for the Origami bake: z11 tile mosaics (decoded exactly with sharp) and web-mercator maths.
import sharp from 'sharp';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const TILES = path.join(ROOT, 'public/tiles/v2');
export const OUT = path.join(ROOT, 'public/propostes/origami/data');
export const X0 = 1032, Y0 = 755, NX = 5, NY = 4; // z11 tile range
export const MW = NX * 256, MH = NY * 256;        // 1280 x 1024
const WORLD = 256 * 2048;                          // z11 world size in px
/** Kilometres per z11 pixel at the latitude of the valley (42.45° N). */
export const KM_PER_PX = (40075.016686 * Math.cos((42.45 * Math.PI) / 180)) / WORLD;

export const lngToPx = (lng) => ((lng + 180) / 360) * WORLD - X0 * 256;
export const latToPx = (lat) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * WORLD - Y0 * 256;
};

/** RGBA mosaic of a tile set at z11. */
export async function mosaic(kind) {
  const data = new Uint8Array(MW * MH * 4);
  for (let ty = 0; ty < NY; ty++) for (let tx = 0; tx < NX; tx++) {
    const f = path.join(TILES, kind, '11', String(X0 + tx), `${Y0 + ty}.webp`);
    if (!existsSync(f)) continue;
    const { data: px, info } = await sharp(f).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (info.width !== 256 || info.height !== 256) throw new Error(`unexpected tile size ${f}`);
    for (let y = 0; y < 256; y++) data.set(px.subarray(y * 1024, y * 1024 + 1024), ((ty * 256 + y) * MW + tx * 256) * 4);
  }
  return data;
}

/** Float32 elevations (metres) from a terrarium mosaic; 0 where there is no data. */
export function elevations(data) {
  const e = new Float32Array(MW * MH);
  for (let i = 0; i < MW * MH; i++) {
    const v = data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768;
    e[i] = data[i * 4 + 3] === 0 || v < 1 ? 0 : v;
  }
  return e;
}

/** Separable gaussian blur of a Float32 field, normalised by a validity mask so the edge does not sink. */
export function blurMasked(src, valid, sigma) {
  const r = Math.ceil(sigma * 3), k = new Float32Array(2 * r + 1);
  for (let i = -r; i <= r; i++) k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma));
  const pass = (a, dx, dy) => {
    const o = new Float32Array(a.length);
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) {
        const xx = Math.min(MW - 1, Math.max(0, x + i * dx)), yy = Math.min(MH - 1, Math.max(0, y + i * dy));
        s += a[yy * MW + xx] * k[i + r];
      }
      o[y * MW + x] = s;
    }
    return o;
  };
  const num = new Float32Array(src.length), den = new Float32Array(src.length);
  for (let i = 0; i < src.length; i++) { den[i] = valid[i] ? 1 : 0; num[i] = valid[i] ? src[i] : 0; }
  const n2 = pass(pass(num, 1, 0), 0, 1), d2 = pass(pass(den, 1, 0), 0, 1);
  const o = new Float32Array(src.length);
  for (let i = 0; i < src.length; i++) o[i] = d2[i] > 1e-4 ? n2[i] / d2[i] : 0;
  return o;
}
