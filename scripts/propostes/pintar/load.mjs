// Shared loaders for the «Per pintar» preprocessing (run from the repo root).
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'node:fs';

export const ROOT = 'public/tiles/v2';
export const X0 = 1032, Y0 = 755, NX = 5, NY = 4; // z11 tile window

async function mosaic(layer, z, x0, y0, nx, ny) {
  const W = nx * 256, H = ny * 256;
  const c = createCanvas(W, H), ctx = c.getContext('2d');
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const p = `${ROOT}/${layer}/${z}/${x0 + i}/${y0 + j}.webp`;
    if (!fs.existsSync(p)) continue;
    const img = await loadImage(fs.readFileSync(p));
    ctx.drawImage(img, i * 256, j * 256);
  }
  return { W, H, data: ctx.getImageData(0, 0, W, H).data };
}

// elevation (m) on the z11 grid 1280x1024
export async function loadDEM(layer = 'dem') {
  const { W, H, data } = await mosaic(layer, 11, X0, Y0, NX, NY);
  const e = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const v = data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768;
    e[i] = v < -100 ? 0 : v;
  }
  return { W, H, e };
}

// RGBA orthophoto at z12 (2x the DEM grid)
export async function loadOrtho(z = 12) {
  const f = 2 ** (z - 11);
  return mosaic('imagery', z, X0 * f, Y0 * f, NX * f, NY * f);
}

// lng/lat -> z11 pixel coords inside our window
export function lngLatToPx(lng, lat) {
  const n = 2 ** 11 * 256;
  const x = ((lng + 180) / 360) * n;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  return [x - X0 * 256, y - Y0 * 256];
}

export function savePNG(path, W, H, fill) {
  const c = createCanvas(W, H), ctx = c.getContext('2d');
  const im = ctx.createImageData(W, H);
  fill(im.data);
  ctx.putImageData(im, 0, 0);
  fs.writeFileSync(path, c.toBuffer('image/png'));
}
