// Shared helpers for the «Pastel» offline preprocessing.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
export const PUB = path.join(ROOT, 'public');
export const OUT = path.join(PUB, 'propostes/pastel/data');

// z11 DEM grid: x 1032..1036, y 755..758  → 1280×1024
export const X0 = 1032, Y0 = 755, NX = 5, NY = 4;
export const W11 = NX * 256, H11 = NY * 256;

export async function mosaic(kind, z, opts = {}) {
  const f = 2 ** (z - 11);
  const W = W11 * f, H = H11 * f;
  const cv = createCanvas(W, H);
  const ctx = cv.getContext('2d');
  for (let ty = Y0 * f; ty < (Y0 + NY) * f; ty++) {
    for (let tx = X0 * f; tx < (X0 + NX) * f; tx++) {
      const p = path.join(PUB, `tiles/v2/${kind}/${z}/${tx}/${ty}.webp`);
      if (!fs.existsSync(p)) continue;
      const img = await loadImage(fs.readFileSync(p));
      ctx.drawImage(img, (tx - X0 * f) * 256, (ty - Y0 * f) * 256);
    }
  }
  return { W, H, data: ctx.getImageData(0, 0, W, H).data };
}

export function terrarium(m) {
  const { W, H, data } = m;
  const h = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2], a = data[i * 4 + 3];
    h[i] = a === 0 ? 0 : r * 256 + g + b / 256 - 32768;
  }
  return h;
}

// lng/lat → fractional z11 pixel inside our grid
export function lngLatToPx(lng, lat, z = 11) {
  const n = 2 ** z;
  const x = ((lng + 180) / 360) * n;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  const f = 2 ** (z - 11);
  return [(x - X0 * f) * 256, (y - Y0 * f) * 256];
}

export function savePNG(file, W, H, rgba) {
  const cv = createCanvas(W, H);
  const ctx = cv.getContext('2d');
  const id = ctx.createImageData(W, H);
  id.data.set(rgba);
  ctx.putImageData(id, 0, 0);
  fs.writeFileSync(file, cv.toBuffer('image/png'));
}

export function fillPoly(ctx, geom, toPx) {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  ctx.beginPath();
  for (const poly of polys) for (const ring of poly) {
    ring.forEach(([lng, lat], i) => { const [x, y] = toPx(lng, lat); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.closePath();
  }
  ctx.fill('evenodd');
}
