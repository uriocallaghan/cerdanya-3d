// Shared DEM loader for the «Làmina d'escola» preprocessing (z11 terrarium tiles → Float32 grid).
import sharp from 'sharp';
import path from 'node:path';

export const Z = 11, X0 = 1032, Y0 = 755, NX = 5, NY = 4, W = NX * 256, H = NY * 256;

export async function loadGrid(root, layer = 'dem') {
  const g = new Float32Array(W * H);
  for (let ty = 0; ty < NY; ty++) for (let tx = 0; tx < NX; tx++) {
    const f = path.join(root, `public/tiles/v2/${layer}/${Z}/${X0 + tx}/${Y0 + ty}.webp`);
    const { data, info } = await sharp(f).raw().toBuffer({ resolveWithObject: true });
    const ch = info.channels;
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * ch;
      const m = data[i] * 256 + data[i + 1] + data[i + 2] / 256 - 32768;
      g[(ty * 256 + y) * W + tx * 256 + x] = m;
    }
  }
  return g;
}

// lng/lat → grid pixel (float)
export function toPx(lng, lat) {
  const n = 2 ** Z * 256;
  const x = ((lng + 180) / 360) * n;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  return [x - X0 * 256, y - Y0 * 256];
}
export function toLngLat(px, py) {
  const n = 2 ** Z * 256;
  const lng = ((px + X0 * 256) / n) * 360 - 180;
  const yy = 0.5 - (py + Y0 * 256) / n;
  const lat = 90 - (360 * Math.atan(Math.exp(-yy * 2 * Math.PI))) / Math.PI;
  return [lng, lat];
}
export function sample(g, x, y) {
  x = Math.max(0, Math.min(W - 1.001, x)); y = Math.max(0, Math.min(H - 1.001, y));
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const a = g[y0 * W + x0], b = g[y0 * W + x0 + 1], c = g[(y0 + 1) * W + x0], d = g[(y0 + 1) * W + x0 + 1];
  return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
}
// metres per grid px at latitude
export const mPerPx = (lat) => (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (2 ** Z * 256);
// metric distance between two lng/lat
export function distM(a, b) {
  const R = 6371000, la = (a[1] * Math.PI) / 180, lb = (b[1] * Math.PI) / 180;
  const dl = lb - la, dg = ((b[0] - a[0]) * Math.PI) / 180;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(la) * Math.cos(lb) * Math.sin(dg / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
