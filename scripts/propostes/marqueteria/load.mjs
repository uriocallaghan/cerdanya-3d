// Load the shared rasters (DEM, inset mask, orthophoto, municipality sectors) on the bake grid.
// Bake grid = web-mercator z12 pixels (≈ 22 m E-W, ≈ 30 m on the ground here), cropped to the territory.
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';

export const ROOT = process.cwd();
export const PUB = path.join(ROOT, 'public');
export const Z = 12;
export const GX0 = 528780, GY0 = 386664; // grid origin in z12 global pixels
export const W = 1920, H = 1632;

const N12 = 256 * 2 ** Z;
export const lngToX = (l) => (l + 180) / 360 * N12 - GX0;
export const latToY = (la) => { const s = Math.sin(la * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N12 - GY0; };

async function tileRGBA(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

// mosaic of tiles at zoom z resampled onto the grid (scale = 2^(12-z))
async function mosaic(kind, z, fill) {
  const s = 2 ** (Z - z);
  const tx0 = Math.floor(GX0 / s / 256), tx1 = Math.floor((GX0 + W - 1) / s / 256);
  const ty0 = Math.floor(GY0 / s / 256), ty1 = Math.floor((GY0 + H - 1) / s / 256);
  const mw = (tx1 - tx0 + 1) * 256, mh = (ty1 - ty0 + 1) * 256;
  const m = new Uint8Array(mw * mh * 4);
  for (let tx = tx0; tx <= tx1; tx++) for (let ty = ty0; ty <= ty1; ty++) {
    const f = path.join(PUB, 'tiles/v2', kind, String(z), String(tx), ty + '.webp');
    if (!fs.existsSync(f)) continue;
    const t = await tileRGBA(f);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const si = (y * 256 + x) * 4, di = (((ty - ty0) * 256 + y) * mw + (tx - tx0) * 256 + x) * 4;
      m[di] = t.data[si]; m[di + 1] = t.data[si + 1]; m[di + 2] = t.data[si + 2]; m[di + 3] = t.data[si + 3];
    }
  }
  return { m, mw, mh, ox: tx0 * 256 * s, oy: ty0 * 256 * s, s };
}

export async function loadDEM(kind = 'dem') {
  const { m, mw, mh, ox, oy, s } = await mosaic(kind, 11);
  const e = new Float32Array(mw * mh);
  for (let i = 0; i < mw * mh; i++) e[i] = m[i * 4] * 256 + m[i * 4 + 1] + m[i * 4 + 2] / 256 - 32768;
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fx = (GX0 + x + 0.5 - ox) / s - 0.5, fy = (GY0 + y + 0.5 - oy) / s - 0.5;
    const x0 = Math.max(0, Math.min(mw - 2, Math.floor(fx))), y0 = Math.max(0, Math.min(mh - 2, Math.floor(fy)));
    const ax = Math.min(1, Math.max(0, fx - x0)), ay = Math.min(1, Math.max(0, fy - y0));
    const a = e[y0 * mw + x0], b = e[y0 * mw + x0 + 1], c = e[(y0 + 1) * mw + x0], d = e[(y0 + 1) * mw + x0 + 1];
    out[y * W + x] = (a * (1 - ax) + b * ax) * (1 - ay) + (c * (1 - ax) + d * ax) * ay;
  }
  return out;
}

export async function loadImagery(z = 12) {
  const { m, mw, ox, oy, s } = await mosaic('imagery', z);
  // z12 → 1:1, z13 → average 2x2
  const out = new Uint8Array(W * H * 4);
  const k = 1 / s; // s = 0.5 for z13
  const n = Math.round(k);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const mx = (GX0 + x - ox) * n + i, my = (GY0 + y - oy) * n + j;
      const si = (my * mw + mx) * 4;
      r += m[si]; g += m[si + 1]; b += m[si + 2]; a += m[si + 3];
    }
    const q = n * n, di = (y * W + x) * 4;
    out[di] = r / q; out[di + 1] = g / q; out[di + 2] = b / q; out[di + 3] = a / q;
  }
  return out;
}

// raster of municipality index (+1) and sector (1 = alta/France, 2 = baixa/Spain)
export function loadMunicipalities() {
  const gj = JSON.parse(fs.readFileSync(path.join(PUB, 'data/municipalities.geojson')));
  const c = createCanvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  for (const f of gj.features) {
    const col = f.properties.sector === 'alta' ? '#010000' : '#020000';
    g.fillStyle = col; g.beginPath();
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const p of polys) for (const ring of p) ring.forEach(([lng, lat], i) => i ? g.lineTo(lngToX(lng), latToY(lat)) : g.moveTo(lngToX(lng), latToY(lat)));
    g.fill('evenodd');
  }
  const d = g.getImageData(0, 0, W, H).data, sec = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) sec[i] = d[i * 4];
  return sec;
}

export function places() {
  const gj = JSON.parse(fs.readFileSync(path.join(PUB, 'data/places.geojson')));
  return gj.features.map((f) => ({ ...f.properties, x: lngToX(f.geometry.coordinates[0]), y: latToY(f.geometry.coordinates[1]) }));
}

export async function savePNG(file, rgba, w = W, h = H, ch = 4) {
  await sharp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), { raw: { width: w, height: h, channels: ch } }).png().toFile(file);
}
