// Shared helpers for the offline panorama bake: tile mosaics, DEM access,
// mercator maths. Everything works on flat typed arrays over the whole
// territory (z11 DEM: 1280×1024 px, ~60 m/px).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const PUBLIC = path.join(ROOT, 'public');
export const TILES = path.join(PUBLIC, 'tiles/v2');
export const OUT = path.join(PUBLIC, 'propostes/panorama/pano');

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Mosaic of XYZ tiles as raw RGBA. Missing tiles stay transparent. */
export async function mosaic(layer, z, x0, x1, y0, y1) {
  const W = (x1 - x0 + 1) * 256, H = (y1 - y0 + 1) * 256, comps = [];
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++) {
      const p = path.join(TILES, layer, String(z), String(x), `${y}.webp`);
      if (fs.existsSync(p)) comps.push({ input: p, left: (x - x0) * 256, top: (y - y0) * 256 });
    }
  const data = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(comps).raw().toBuffer();
  return { data, W, H };
}

// z11 pixel grid of the territory: tiles x 1032..1036, y 755..758.
export const Z = 11, TX0 = 1032, TX1 = 1036, TY0 = 755, TY1 = 758;
export const GW = (TX1 - TX0 + 1) * 256, GH = (TY1 - TY0 + 1) * 256;
const WORLD = 256 * 2 ** Z;
/** lng/lat → fractional pixel in the z11 mosaic. */
export function toPx(lng, lat) {
  const x = ((lng + 180) / 360) * WORLD - TX0 * 256;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD - TY0 * 256;
  return [x, y];
}
export function toLngLat(px, py) {
  const lng = ((px + TX0 * 256) / WORLD) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * (py + TY0 * 256)) / WORLD;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return [lng, lat];
}
/** Ground metres per z11 pixel at the territory's latitude (≈ 42.45°). */
export const LAT0 = 42.45;
export const MPP = (40075016.686 * Math.cos((LAT0 * Math.PI) / 180)) / WORLD;

export async function loadDem() {
  const { data, W, H } = await mosaic('dem', Z, TX0, TX1, TY0, TY1);
  const dem = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const m = data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768;
    dem[i] = m < 1 ? 0 : m;
  }
  const ins = await mosaic('inset', Z, TX0, TX1, TY0, TY1);
  const inside = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const m = ins.data[i * 4] * 256 + ins.data[i * 4 + 1] + ins.data[i * 4 + 2] / 256 - 32768;
    inside[i] = m > 1 ? 1 : 0;
  }
  return { dem, inside, W, H };
}

/** Bilinear sample of a W×H plane. */
export function bilinear(a, W, H, x, y) {
  if (x < 0) x = 0; else if (x > W - 1.001) x = W - 1.001;
  if (y < 0) y = 0; else if (y > H - 1.001) y = H - 1.001;
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * W + x0;
  return (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + W] * (1 - fx) + a[i + W + 1] * fx) * fy;
}

/** Separable box blur, radius r, edges clamped. */
export function box(src, W, H, r) {
  const out = new Float32Array(W * H), tmp = new Float32Array(W * H), n = 2 * r + 1;
  for (let y = 0; y < H; y++) {
    const o = y * W; let s = 0;
    for (let k = -r; k <= r; k++) s += src[o + clamp(k, 0, W - 1)];
    for (let x = 0; x < W; x++) {
      tmp[o + x] = s / n;
      s += src[o + Math.min(W - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < W; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[clamp(k, 0, H - 1) * W + x];
    for (let y = 0; y < H; y++) {
      out[y * W + x] = s / n;
      s += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x];
    }
  }
  return out;
}

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
