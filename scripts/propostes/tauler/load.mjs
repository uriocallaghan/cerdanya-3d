// Source rasters for the «Tauler» bake: z11 elevation mosaic, the inside mask and the z11 orthophoto
// (the photo is only ever used as information: where is forest / field / rock).
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const PUB = path.join(ROOT, 'public');
export const DW = 1280, DH = 1024;            // z11 mosaic, tiles x 1032..1036, y 755..758
const X0 = 1032, Y0 = 755;

async function mosaic(dir) {
  const c = createCanvas(DW, DH), g = c.getContext('2d');
  for (let x = X0; x <= 1036; x++) for (let y = Y0; y <= 758; y++) {
    const f = path.join(PUB, 'tiles/v2', dir, '11', String(x), `${y}.webp`);
    if (!existsSync(f)) continue;
    g.drawImage(await loadImage(readFileSync(f)), (x - X0) * 256, (y - Y0) * 256);
  }
  return g.getImageData(0, 0, DW, DH);
}

function terrarium(img) {
  const n = img.width * img.height, out = new Float32Array(n), d = img.data;
  for (let i = 0; i < n; i++) out[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
  return out;
}

export async function loadSources() {
  const dem = terrarium(await mosaic('dem'));
  const inset = terrarium(await mosaic('inset'));
  const photo = (await mosaic('imagery')).data;
  return { dem, inset, photo };
}

// lng/lat → z11 mosaic pixel
export function lngLatToPx(lng, lat) {
  const n = 2048;
  const x = ((lng + 180) / 360) * n;
  const r = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  return [(x - X0) * 256, (y - Y0) * 256];
}
