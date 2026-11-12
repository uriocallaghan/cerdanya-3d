// Loads the source rasters for the «Mapa de conte» bake: z11 elevation mosaic, the inside mask
// and the z12 orthophoto (used only as land-cover information).
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const PUB = path.join(ROOT, 'public');
export const DW = 1280, DH = 1024;            // z11 mosaic, tiles x 1032..1036, y 755..758
const X0 = 1032, Y0 = 755;

async function mosaic(dir, z, x0, x1, y0, y1) {
  const w = (x1 - x0 + 1) * 256, h = (y1 - y0 + 1) * 256;
  const c = createCanvas(w, h), g = c.getContext('2d');
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const f = path.join(PUB, 'tiles/v2', dir, String(z), String(x), `${y}.webp`);
    if (!existsSync(f)) continue;
    g.drawImage(await loadImage(readFileSync(f)), (x - x0) * 256, (y - y0) * 256);
  }
  return g.getImageData(0, 0, w, h);
}

function terrarium(img) {
  const n = img.width * img.height, out = new Float32Array(n), d = img.data;
  for (let i = 0; i < n; i++) out[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
  return out;
}

export async function loadSources() {
  const dem = terrarium(await mosaic('dem', 11, X0, 1036, Y0, 758));
  const inset = terrarium(await mosaic('inset', 11, X0, 1036, Y0, 758));
  // z12 imagery: tiles x 2065..2072, y 1510..1516 → placed on a 2560×2048 grid (2 px per z11 px)
  const PW = DW * 2, PH = DH * 2;
  const pc = createCanvas(PW, PH), pg = pc.getContext('2d');
  for (let x = 2065; x <= 2072; x++) for (let y = 1510; y <= 1516; y++) {
    const f = path.join(PUB, 'tiles/v2/imagery/12', String(x), `${y}.webp`);
    if (!existsSync(f)) continue;
    pg.drawImage(await loadImage(readFileSync(f)), (x - 2064) * 256, (y - 1510) * 256);
  }
  const photo = pg.getImageData(0, 0, PW, PH);
  return { dem, inset, photo, PW, PH };
}

// lng/lat → z11 mosaic pixel
export function lngLatToPx(lng, lat) {
  const n = 2048;
  const x = ((lng + 180) / 360) * n;
  const r = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  return [(x - X0) * 256, (y - Y0) * 256];
}
