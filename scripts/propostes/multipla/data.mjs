// Shared data loading for the «Multiplà» bake: DEM heightmap (z11), territory mask,
// orthophoto mosaic (z12, used only as land-cover information) and places.
import { loadImage, createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(process.cwd(), 'public');
export const Z = 11, X0 = 1032, Y0 = 755, NX = 5, NY = 4;
export const W = NX * 256, H = NY * 256;
// metres per DEM pixel at the valley latitude (web-mercator scale at 42.42°N)
export const MPP = (156543.034 / 2 ** Z) * Math.cos((42.42 * Math.PI) / 180);

export function lngLatToPx(lng, lat, z = Z) {
  const n = 256 * 2 ** z;
  const x = ((lng + 180) / 360) * n;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  const k = 2 ** (z - Z);
  return [x - X0 * 256 * k, y - Y0 * 256 * k];
}

async function decodeTile(file) {
  const img = await loadImage(fs.readFileSync(file));
  const c = createCanvas(img.width, img.height);
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  return g.getImageData(0, 0, img.width, img.height).data;
}

export async function loadDEM(kind = 'dem') {
  const h = new Float32Array(W * H);
  for (let ty = 0; ty < NY; ty++) for (let tx = 0; tx < NX; tx++) {
    const d = await decodeTile(`${ROOT}/tiles/v2/${kind}/${Z}/${X0 + tx}/${Y0 + ty}.webp`);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4;
      h[(ty * 256 + y) * W + tx * 256 + x] = d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;
    }
  }
  return h;
}

// orthophoto mosaic at zoom z (only as information)
export async function loadImagery(z = 12) {
  const k = 2 ** (z - Z), w = W * k, hh = H * k;
  const c = createCanvas(w, hh), g = c.getContext('2d');
  for (let ty = 0; ty < NY * k; ty++) for (let tx = 0; tx < NX * k; tx++) {
    const f = `${ROOT}/tiles/v2/imagery/${z}/${X0 * k + tx}/${Y0 * k + ty}.webp`;
    if (!fs.existsSync(f)) continue;
    g.drawImage(await loadImage(fs.readFileSync(f)), tx * 256, ty * 256);
  }
  return { w, h: hh, data: g.getImageData(0, 0, w, hh).data, k };
}

export function loadPlaces() {
  const j = JSON.parse(fs.readFileSync(`${ROOT}/data/places.geojson`, 'utf8'));
  return j.features.map((f) => {
    const p = f.properties, [lng, lat] = f.geometry.coordinates;
    const [px, py] = lngLatToPx(lng, lat);
    return { name: p.name, kind: p.kind, priority: p.priority, altitude: p.altitude, description: p.description, municipality: p.municipality, lng, lat, px, py };
  });
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// deterministic PRNG
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// value noise 2D (hash-based) and fbm
function hash2(x, y) { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
export function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, oct = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; } return s; }
export { hash2 };
export { createCanvas, loadImage } from '@napi-rs/canvas';
