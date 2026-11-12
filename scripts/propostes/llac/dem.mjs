// Shared DEM / imagery loaders for the «Reflex» panorama baker.
import { loadImage, createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
export const Z = 11, X0 = 1032, Y0 = 755, NX = 5, NY = 4, W = NX * 256, H = NY * 256;
const WORLD = 256 * 2 ** Z;
export function lngToPx(lng) { return (lng + 180) / 360 * WORLD - X0 * 256; }
export function latToPy(lat) { const s = Math.sin(lat * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD - Y0 * 256; }
export function pxToLng(px) { return (px + X0 * 256) / WORLD * 360 - 180; }
export function pyToLat(py) { const n = Math.PI - 2 * Math.PI * (py + Y0 * 256) / WORLD; return 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))); }
// metres per pixel at ~42.45N
export const MPP = 40075016.686 * Math.cos(42.45 * Math.PI / 180) / WORLD;
export async function loadMosaic(root, kind, z = 11, x0 = X0, y0 = Y0, nx = NX, ny = NY) {
  const c = createCanvas(nx * 256, ny * 256), g = c.getContext('2d');
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const p = `${root}/tiles/v2/${kind}/${z}/${x0 + i}/${y0 + j}.webp`;
    if (!fs.existsSync(p)) continue;
    g.drawImage(await loadImage(fs.readFileSync(p)), i * 256, j * 256);
  }
  return g.getImageData(0, 0, nx * 256, ny * 256);
}
export async function loadDEM(root) {
  const im = await loadMosaic(root, 'dem');
  const e = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) { const r = im.data[i * 4], g = im.data[i * 4 + 1], b = im.data[i * 4 + 2]; e[i] = r * 256 + g + b / 256 - 32768; }
  return e;
}
