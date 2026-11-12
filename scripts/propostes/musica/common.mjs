// Shared helpers for the «Caixa de música» bake: tile mosaics in disk coordinates.
import { loadImage, createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(new URL('../../../', import.meta.url).pathname);
export const PUB = path.join(ROOT, 'public');
export const OUT = path.join(PUB, 'propostes/musica/data');

// The diorama: a disk centred between Bellver and Llívia, radius in z11 pixels.
export const CENTER = { lng: 1.915, lat: 42.447 };
export const R11 = 400; // ≈ 22.5 km

export const lngToPx = (lng, z) => ((lng + 180) / 360) * 256 * 2 ** z;
export const latToPx = (lat, z) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** z;
};
export const CX11 = lngToPx(CENTER.lng, 11);
export const CY11 = latToPx(CENTER.lat, 11);

// disk coords: u,v in [-1,1], u east, v south (image down)
export const lngLatToUV = (lng, lat) => [
  (lngToPx(lng, 11) - CX11) / R11,
  (latToPx(lat, 11) - CY11) / R11,
];

// Load a mosaic of tiles at zoom z covering the disk; returns { w, h, data(RGBA), x0, y0 } in global px.
export async function mosaic(kind, z, ext = 'webp') {
  const s = 2 ** (z - 11);
  const x0 = Math.floor((CX11 - R11 - 4) * s), y0 = Math.floor((CY11 - R11 - 4) * s);
  const x1 = Math.ceil((CX11 + R11 + 4) * s), y1 = Math.ceil((CY11 + R11 + 4) * s);
  const w = x1 - x0, h = y1 - y0;
  const cv = createCanvas(w, h);
  const ctx = cv.getContext('2d');
  for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y1 - 1) / 256); ty++) {
    for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x1 - 1) / 256); tx++) {
      const f = path.join(PUB, `tiles/v2/${kind}/${z}/${tx}/${ty}.${ext}`);
      if (!fs.existsSync(f)) continue;
      const img = await loadImage(fs.readFileSync(f));
      ctx.drawImage(img, tx * 256 - x0, ty * 256 - y0);
    }
  }
  const data = ctx.getImageData(0, 0, w, h).data;
  return { w, h, data, x0, y0, s };
}

export function demFromMosaic(m) {
  const out = new Float32Array(m.w * m.h);
  for (let i = 0; i < out.length; i++) {
    const r = m.data[i * 4], g = m.data[i * 4 + 1], b = m.data[i * 4 + 2];
    const v = r * 256 + g + b / 256 - 32768;
    out[i] = v < -100 ? 0 : v;
  }
  return out;
}

// bilinear sample of a float grid at global px coords
export function sampleF(arr, w, h, x, y) {
  x = Math.max(0, Math.min(w - 1.001, x)); y = Math.max(0, Math.min(h - 1.001, y));
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const i = iy * w + ix;
  return (arr[i] * (1 - fx) + arr[i + 1] * fx) * (1 - fy) + (arr[i + w] * (1 - fx) + arr[i + w + 1] * fx) * fy;
}

// deterministic PRNG
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// value noise
export function makeNoise(seed) {
  const r = rng(seed);
  const P = new Float32Array(512 * 512);
  for (let i = 0; i < P.length; i++) P[i] = r();
  const n = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    let fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = P[((iy & 511) << 9) | (ix & 511)], b = P[((iy & 511) << 9) | ((ix + 1) & 511)];
    const c = P[(((iy + 1) & 511) << 9) | (ix & 511)], d = P[(((iy + 1) & 511) << 9) | ((ix + 1) & 511)];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  };
  const fbm = (x, y, o = 4) => {
    let v = 0, a = 0.5, f = 1;
    for (let i = 0; i < o; i++) { v += a * n(x * f, y * f); a *= 0.5; f *= 2.03; }
    return v;
  };
  return { n, fbm };
}
