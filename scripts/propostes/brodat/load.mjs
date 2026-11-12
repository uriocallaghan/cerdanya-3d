// Reads the valley's source tiles (elevation, inside mask, orthophoto) into
// z11 mosaic pixel space: 1280 x 1024 px, north up, ~56 m per pixel.
import sharp from 'sharp';
import fs from 'node:fs';

export const ROOT = new URL('../../../', import.meta.url).pathname;
export const Z = 11, TX0 = 1032, TY0 = 755, MW = 1280, MH = 1024;
export const lngToPx = (lng) => (((lng + 180) / 360) * 2 ** Z - TX0) * 256;
export const latToPy = (lat) => {
  const r = (lat * Math.PI) / 180;
  return (((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** Z - TY0) * 256;
};

async function mosaic(kind, channels) {
  const data = new Uint8Array(MW * MH * channels);
  for (let tx = 0; tx < 5; tx++) for (let ty = 0; ty < 4; ty++) {
    const p = `${ROOT}public/tiles/v2/${kind}/${Z}/${TX0 + tx}/${TY0 + ty}.webp`;
    if (!fs.existsSync(p)) continue;
    let img = sharp(p);
    img = channels === 4 ? img.ensureAlpha() : img.removeAlpha();
    const { data: px, info } = await img.raw().toBuffer({ resolveWithObject: true });
    if (info.width !== 256 || info.channels !== channels) throw new Error('unexpected tile ' + p);
    for (let r = 0; r < 256; r++) data.set(px.subarray(r * 256 * channels, (r + 1) * 256 * channels), ((ty * 256 + r) * MW + tx * 256) * channels);
  }
  return data;
}

export async function loadGround() {
  const dem = await mosaic('dem', 3), ins = await mosaic('inset', 3), img = await mosaic('imagery', 4);
  const N = MW * MH;
  const height = new Float32Array(N), inside = new Uint8Array(N), known = new Uint8Array(N), photo = new Uint8Array(N * 3);
  for (let i = 0; i < N; i++) {
    height[i] = dem[i * 3] * 256 + dem[i * 3 + 1] + dem[i * 3 + 2] / 256 - 32768;
    const hin = ins[i * 3] * 256 + ins[i * 3 + 1] + ins[i * 3 + 2] / 256 - 32768;
    inside[i] = hin > 1 ? 1 : 0; known[i] = img[i * 4 + 3] > 128 ? 1 : 0;
    photo[i * 3] = img[i * 4]; photo[i * 3 + 1] = img[i * 4 + 1]; photo[i * 3 + 2] = img[i * 4 + 2];
  }
  return { height, inside, known, photo };
}
