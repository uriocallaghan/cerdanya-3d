// Source rasters for the «Planeta» bake: z11 elevation + inside mask, z12 orthophoto (information only),
// and the azimuthal-equidistant projection centred on Puigcerdà that the little planet is wrapped with.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const PUB = path.join(ROOT, 'public');
export const OUT = path.join(PUB, 'propostes/planeta');
export const CENTER = [1.9278693, 42.4317966]; // Puigcerdà
export const N = 1280;       // raster size (px)
export const S = 36;         // half-span of the raster in km
const RE = 6371.0088, D2R = Math.PI / 180;

async function mosaic(dir, z, x0, x1, y0, y1) {
  const w = (x1 - x0 + 1) * 256, h = (y1 - y0 + 1) * 256;
  const c = createCanvas(w, h), g = c.getContext('2d');
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const f = path.join(PUB, 'tiles/v2', dir, String(z), String(x), `${y}.webp`);
    if (existsSync(f)) g.drawImage(await loadImage(readFileSync(f)), (x - x0) * 256, (y - y0) * 256);
  }
  return g.getImageData(0, 0, w, h);
}
const terrarium = (img) => {
  const n = img.width * img.height, out = new Float32Array(n), d = img.data;
  for (let i = 0; i < n; i++) out[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
  return out;
};

// plane km (x east, y north) → lng/lat (inverse azimuthal equidistant on a spherical Earth)
export function unproject(x, y) {
  const d = Math.hypot(x, y); if (d < 1e-9) return CENTER;
  const c = d / RE, p0 = CENTER[1] * D2R, sc = Math.sin(c), cc = Math.cos(c);
  const lat = Math.asin(cc * Math.sin(p0) + (y * sc * Math.cos(p0)) / d);
  const lng = CENTER[0] * D2R + Math.atan2(x * sc, d * Math.cos(p0) * cc - y * Math.sin(p0) * sc);
  return [lng / D2R, lat / D2R];
}
export function project(lng, lat) {
  const p0 = CENTER[1] * D2R, p = lat * D2R, dl = (lng - CENTER[0]) * D2R;
  const cosc = Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(dl);
  const c = Math.acos(Math.min(1, cosc)), k = c < 1e-9 ? 1 : c / Math.sin(c);
  return [RE * k * Math.cos(p) * Math.sin(dl), RE * k * (Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(dl))];
}
// lng/lat → fractional pixel in a z-level mosaic whose top-left tile is (tx0, ty0)
const mercPx = (lng, lat, z, tx0, ty0) => {
  const n = 256 * 2 ** z, s = Math.sin(lat * D2R);
  return [((lng + 180) / 360) * n - tx0 * 256, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - ty0 * 256];
};
export const px2km = (i, j) => [((i + 0.5) / N) * 2 * S - S, S - ((j + 0.5) / N) * 2 * S];
export const km2px = (x, y) => [((x + S) / (2 * S)) * N - 0.5, ((S - y) / (2 * S)) * N - 0.5];

export async function loadSources() {
  const DW = 1280, DH = 1024;
  const dem = terrarium(await mosaic('dem', 11, 1032, 1036, 755, 758));
  const inset = terrarium(await mosaic('inset', 11, 1032, 1036, 755, 758));
  const photo = await mosaic('imagery', 12, 2064, 2073, 1510, 1517); // 2560×2048
  const PW = photo.width, PH = photo.height;
  const h = new Float32Array(N * N), valid = new Uint8Array(N * N), inside = new Uint8Array(N * N);
  const rgb = new Float32Array(N * N * 3), pa = new Float32Array(N * N);
  const bil = (a, w, hh, x, y) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const g = (xx, yy) => a[Math.min(hh - 1, Math.max(0, yy)) * w + Math.min(w - 1, Math.max(0, xx))];
    return (g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx) * (1 - fy) + (g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx) * fy;
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const [x, y] = px2km(i, j), [lng, lat] = unproject(x, y), o = j * N + i;
    const [mx, my] = mercPx(lng, lat, 11, 1032, 755);
    const fx = mx - 0.5, fy = my - 0.5;
    if (fx < 1 || fy < 1 || fx > DW - 2 || fy > DH - 2) continue;
    // valid only where all four DEM neighbours carry data
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const a = dem[y0 * DW + x0], b = dem[y0 * DW + x0 + 1], c = dem[(y0 + 1) * DW + x0], d = dem[(y0 + 1) * DW + x0 + 1];
    if (a > 100 && b > 100 && c > 100 && d > 100) { valid[o] = 1; h[o] = bil(dem, DW, DH, fx, fy); }
    if (inset[Math.round(fy) * DW + Math.round(fx)] > 100) inside[o] = 1;
    const [qx, qy] = mercPx(lng, lat, 12, 2064, 1510);
    const gx = Math.min(PW - 2, Math.max(0, qx - 0.5)), gy = Math.min(PH - 2, Math.max(0, qy - 0.5));
    const X = Math.floor(gx), Y = Math.floor(gy), u = gx - X, v = gy - Y, P = photo.data;
    for (let k = 0; k < 4; k++) {
      const s = (xx, yy) => P[(yy * PW + xx) * 4 + k];
      const val = (s(X, Y) * (1 - u) + s(X + 1, Y) * u) * (1 - v) + (s(X, Y + 1) * (1 - u) + s(X + 1, Y + 1) * u) * v;
      if (k < 3) rgb[o * 3 + k] = val / 255; else pa[o] = val / 255;
    }
  }
  return { h, valid, inside, rgb, pa };
}
