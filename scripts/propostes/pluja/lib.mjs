// Shared helpers for the «Xàfec d'estiu» offline bake.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'node:fs';

export const ROOT = 'public/tiles/v2';
export const TX0 = 1032, TY0 = 755; // z11 tile origin
export const WORLD = 2048 * 256;    // z11 world size in px

export function lngLatToZ11(lng, lat) {
  const x = ((lng + 180) / 360) * WORLD - TX0 * 256;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD - TY0 * 256;
  return [x, y];
}

export async function stitch(layer, z, x0, x1, y0, y1) {
  const W = (x1 - x0 + 1) * 256, H = (y1 - y0 + 1) * 256;
  const c = createCanvas(W, H), g = c.getContext('2d');
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const p = `${ROOT}/${layer}/${z}/${x}/${y}.webp`;
    if (!fs.existsSync(p)) continue;
    g.drawImage(await loadImage(p), (x - x0) * 256, (y - y0) * 256);
  }
  return { W, H, data: g.getImageData(0, 0, W, H).data };
}

export async function loadDem(layer) {
  const { W, H, data } = await stitch(layer, 11, TX0, TX0 + 4, TY0, TY0 + 3);
  const e = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const m = r * 256 + g + b / 256 - 32768;
    e[i] = m > 1 ? m : 0;
  }
  return { W, H, e };
}

// Deterministic PRNG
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

// Value noise (smooth), tileless
function hash2(x, y, s) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function vnoise(x, y, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, oct = 4, s = 0) {
  let a = 0.5, f = 1, t = 0, n = 0;
  for (let i = 0; i < oct; i++) { t += a * vnoise(x * f, y * f, s + i * 17); n += a; a *= 0.5; f *= 2.03; }
  return t / n;
}

// Separable box blur (repeated = ~gaussian) on Float32Array
export function blur(src, W, H, r, passes = 2) {
  let a = Float32Array.from(src), b = new Float32Array(W * H);
  const n = 2 * r + 1;
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < H; y++) {
      let acc = 0; const o = y * W;
      for (let x = -r; x <= r; x++) acc += a[o + Math.min(W - 1, Math.max(0, x))];
      for (let x = 0; x < W; x++) {
        b[o + x] = acc / n;
        acc += a[o + Math.min(W - 1, x + r + 1)] - a[o + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < W; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += b[Math.min(H - 1, Math.max(0, y)) * W + x];
      for (let y = 0; y < H; y++) {
        a[y * W + x] = acc / n;
        acc += b[Math.min(H - 1, y + r + 1) * W + x] - b[Math.max(0, y - r) * W + x];
      }
    }
  }
  return a;
}

export function savePng(path, W, H, rgba) {
  const c = createCanvas(W, H), g = c.getContext('2d');
  const id = g.createImageData(W, H); id.data.set(rgba); g.putImageData(id, 0, 0);
  fs.writeFileSync(path, c.toBuffer('image/png'));
}
