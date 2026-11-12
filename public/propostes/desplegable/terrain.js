// Decodes the baked rasters and derives the few fields the painters ask for (forest, plain, slope).
import { clamp, imageData } from './util.js';

function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += src[y * w + clamp(x, 0, w - 1)]; for (let x = 0; x < w; x++) { tmp[y * w + x] = s / n; s += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[clamp(y, 0, h - 1) * w + x]; for (let y = 0; y < h; y++) { out[y * w + x] = s / n; s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; } }
  return out;
}

export async function loadTerrain(book, base) {
  const [ter, ort] = await Promise.all([imageData(base + 'terrain.webp'), imageData(base + 'ortho.webp')]);
  const w = ter.width, h = ter.height, n = w * h;
  const elev = new Float32Array(n), mask = new Float32Array(n), lum = new Float32Array(n), warm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    elev[i] = (ter.data[i * 4] * 256 + ter.data[i * 4 + 1]) * 2; mask[i] = ter.data[i * 4 + 2] > 127 ? 1 : 0;
    const r = ort.data[i * 4], g = ort.data[i * 4 + 1], b = ort.data[i * 4 + 2];
    lum[i] = 0.3 * r + 0.59 * g + 0.11 * b; warm[i] = r - g;
  }
  // outside the territory: extend the nearest inside elevation a little, so gradients at the rim stay sane
  for (let pass = 0; pass < 3; pass++) for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (elev[i] > 0) continue; let s = 0, c = 0; for (const d of [-1, 1, -w, w]) if (elev[i + d] > 0) { s += elev[i + d]; c++; } if (c) elev[i] = s / c; }
  // forest: darker than its surroundings and dark in absolute terms (the two countries' photos differ in tone)
  const mean = boxBlur(lum, w, h, 16), floorAt = (x) => book.floor[clamp(Math.round(x * 2), 0, book.w - 1)];
  const forest = new Float32Array(n), slope = new Float32Array(n), plain = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!mask[i]) continue;
    const e = elev[i], rel = lum[i] / Math.max(1, mean[i]);
    const xl = Math.max(0, x - 1), xr = Math.min(w - 1, x + 1), yu = Math.max(0, y - 1), yd = Math.min(h - 1, y + 1);
    const dx = (elev[y * w + xr] - elev[y * w + xl]) / 226, dy = (elev[yd * w + x] - elev[yu * w + x]) / 226;
    slope[i] = Math.hypot(dx, dy);
    forest[i] = clamp((1.03 - rel) / 0.13) * clamp((118 - lum[i]) / 34) * clamp((2380 - e) / 160) * clamp((e - floorAt(x) - 30) / 120);
    plain[i] = clamp((floorAt(x) + 250 - e) / 90) * clamp((0.2 - slope[i]) / 0.09);
  }
  const T = { w, h, elev, mask, lum, warm, slope, forest: boxBlur(forest, w, h, 1), plain: boxBlur(plain, w, h, 1), maskSoft: boxBlur(mask, w, h, 1), maskWide: boxBlur(mask, w, h, 7), unit: book.unit * 2, zh: book.zh };
  // sampling in page units (x west→east in [-5,5], z north→south)
  T.ix = (x) => clamp(((x + 5) / T.unit - 0.5) | 0, 0, w - 1);
  T.iy = (z) => clamp(((z + T.zh / 2) / T.unit - 0.5) | 0, 0, h - 1);
  T.at = (f, x, z) => f[T.iy(z) * w + T.ix(x)];
  T.bil = (f, x, z) => {
    const fx = clamp((x + 5) / T.unit - 0.5, 0, w - 1.001), fy = clamp((z + T.zh / 2) / T.unit - 0.5, 0, h - 1.001), x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0, i = y0 * w + x0;
    return (f[i] * (1 - tx) + f[i + 1] * tx) * (1 - ty) + (f[i + w] * (1 - tx) + f[i + w + 1] * tx) * ty;
  };
  T.inside = (x, z) => Math.abs(x) < 5 && Math.abs(z) < T.zh / 2 && T.at(mask, x, z) > 0;
  return T;
}
