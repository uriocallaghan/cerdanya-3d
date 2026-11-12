// Shared data loading for the «Manuscrit» bake: DEM (z11), orthophoto (z12, as information only), places.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const PUB = path.join(ROOT, 'public');

export const DEM_Z = 11, DEM_X0 = 1032, DEM_Y0 = 755, DEM_W = 1280, DEM_H = 1024;

export function lonLatToPx(lon, lat, z) {
  const n = 256 * 2 ** z;
  const x = ((lon + 180) / 360) * n;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  return [x, y];
}
// DEM pixel coordinates (z11, relative to the 5×4 tile block)
export function lonLatToDem(lon, lat) {
  const [x, y] = lonLatToPx(lon, lat, DEM_Z);
  return [x - DEM_X0 * 256, y - DEM_Y0 * 256];
}
// metres per DEM pixel on the ground at this latitude
export const M_PER_PX = (40075016.7 / (256 * 2 ** DEM_Z)) * Math.cos((42.42 * Math.PI) / 180);

async function rawTile(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

async function mosaic(kind, z, x0, y0, nx, ny) {
  const W = nx * 256, H = ny * 256;
  const out = new Uint8ClampedArray(W * H * 4);
  for (let ty = 0; ty < ny; ty++) for (let tx = 0; tx < nx; tx++) {
    const f = path.join(PUB, 'tiles/v2', kind, String(z), String(x0 + tx), `${y0 + ty}.webp`);
    if (!fs.existsSync(f)) continue;
    const t = await rawTile(f);
    for (let y = 0; y < 256; y++) {
      const src = y * 256 * 4, dst = ((ty * 256 + y) * W + tx * 256) * 4;
      out.set(t.data.subarray(src, src + 256 * 4), dst);
    }
  }
  return { data: out, w: W, h: H };
}

export async function loadDem(kind = 'dem') {
  const m = await mosaic(kind, DEM_Z, DEM_X0, DEM_Y0, 5, 4);
  const h = new Float32Array(DEM_W * DEM_H);
  for (let i = 0; i < h.length; i++) {
    const r = m.data[i * 4], g = m.data[i * 4 + 1], b = m.data[i * 4 + 2];
    const v = r * 256 + g + b / 256 - 32768;
    h[i] = v < 100 ? 0 : v;
  }
  return h;
}

// Orthophoto at z12 → resampled to the DEM grid ×2 (2560×2048). RGBA, alpha 0 outside.
export async function loadImagery() {
  return mosaic('imagery', 12, DEM_X0 * 2, DEM_Y0 * 2, 10, 8);
}

export function loadPlaces() {
  const g = JSON.parse(fs.readFileSync(path.join(PUB, 'data/places.geojson'), 'utf8'));
  return g.features.map((f) => {
    const [lon, lat] = f.geometry.coordinates;
    const [dx, dy] = lonLatToDem(lon, lat);
    return { ...f.properties, lon, lat, dx, dy };
  });
}
