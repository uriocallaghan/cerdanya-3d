// Shared loaders for the «cartell» offline baker: DEM (z11) and orthophoto (z13) mosaics.
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(new URL('../../../', import.meta.url).pathname);
export const PUB = path.join(ROOT, 'public');

export const lng2x = (lng, z) => ((lng + 180) / 360) * 2 ** z;
export const lat2y = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
};
export const x2lng = (x, z) => (x / 2 ** z) * 360 - 180;
export const y2lat = (y, z) => {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
};

async function mosaic(dir, z, x0, x1, y0, y1, decode) {
  const W = (x1 - x0 + 1) * 256, H = (y1 - y0 + 1) * 256;
  const out = Buffer.alloc(W * H * 4);
  for (let tx = x0; tx <= x1; tx++) for (let ty = y0; ty <= y1; ty++) {
    const f = path.join(PUB, 'tiles/v2', dir, String(z), String(tx), `${ty}.webp`);
    if (!fs.existsSync(f)) continue;
    const { data } = await sharp(f).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let r = 0; r < 256; r++) data.copy(out, (((ty - y0) * 256 + r) * W + (tx - x0) * 256) * 4, r * 1024, r * 1024 + 1024);
  }
  return { W, H, data: out };
}

export async function loadDEM() {
  const z = 11, x0 = 1032, y0 = 755;
  const m = await mosaic('dem', z, 1032, 1036, 755, 758);
  const h = new Float32Array(m.W * m.H);
  for (let i = 0; i < h.length; i++) {
    const r = m.data[i * 4], g = m.data[i * 4 + 1], b = m.data[i * 4 + 2];
    h[i] = r * 256 + g + b / 256 - 32768;
  }
  for (let i = 0; i < h.length; i++) if (h[i] < 100) h[i] = 0;
  const px = (lng) => (lng2x(lng, z) - x0) * 256;
  const py = (lat) => (lat2y(lat, z) - y0) * 256;
  const sample = (lng, lat) => {
    const fx = px(lng) - 0.5, fy = py(lat) - 0.5;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    if (ix < 0 || iy < 0 || ix >= m.W - 1 || iy >= m.H - 1) return 0;
    const ax = fx - ix, ay = fy - iy, i = iy * m.W + ix;
    return (h[i] * (1 - ax) + h[i + 1] * ax) * (1 - ay) + (h[i + m.W] * (1 - ax) + h[i + m.W + 1] * ax) * ay;
  };
  return { W: m.W, H: m.H, h, z, x0, y0, px, py, sample };
}

export async function loadImagery(z = 13) {
  const s = 2 ** (z - 11);
  const x0 = 1032 * s, y0 = 755 * s, x1 = 1037 * s - 1, y1 = 759 * s - 1;
  const m = await mosaic('imagery', z, x0, x1, y0, y1);
  return { ...m, z, x0, y0, px: (lng) => (lng2x(lng, z) - x0) * 256, py: (lat) => (lat2y(lat, z) - y0) * 256 };
}
