// Per-pixel land cover for the Origami bake, read from the z11 orthophoto, elevation and slope.
// The photo is information only: it is never shipped, only reduced to a few classes per paper facet.
import { MW, MH, KM_PER_PX, blurMasked } from './mosaic.mjs';

export const FIELD = 0, MEADOW = 1, FOREST = 2, ROCK = 3, SNOW = 4, WATER = 5;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** @returns {{cls:Uint8Array, forest:Float32Array, gold:Float32Array, lum:Float32Array}} */
export function landcover(img, elev, mask) {
  const n = MW * MH;
  const lum = new Float32Array(n), grn = new Float32Array(n), sat = new Float32Array(n), warm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = img[i * 4], g = img[i * 4 + 1], b = img[i * 4 + 2];
    lum[i] = 0.3 * r + 0.59 * g + 0.11 * b;
    grn[i] = g - (r + b) / 2;
    sat[i] = Math.max(r, g, b) - Math.min(r, g, b);
    warm[i] = r - b;
  }
  // The French and Spanish flights have different exposure: compare each pixel with its neighbourhood.
  const lumWide = blurMasked(lum, mask, 28), lumNear = blurMasked(lum, mask, 1.2);
  const cls = new Uint8Array(n), forest = new Float32Array(n), gold = new Float32Array(n);
  const cell = KM_PER_PX * 1000;
  for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) {
    const i = y * MW + x;
    if (!mask[i]) continue;
    const e = elev[i];
    const dx = (elev[i + 1] - elev[i - 1]) / (2 * cell), dy = (elev[i + MW] - elev[i - MW]) / (2 * cell);
    const slope = (Math.atan(Math.hypot(dx, dy)) * 180) / Math.PI;
    const north = dy > 0 ? Math.min(1, dy / 0.25) : 0; // dy > 0: ground rises to the south, so it faces north
    const rel = lumNear[i] / Math.max(1, lumWide[i]);
    // Dark, not grey, below the tree line: fir and mountain pine.
    let f = smooth(1.02, 0.74, rel) * smooth(2380, 2180, e) * smooth(940, 1080, e);
    f *= 0.55 + 0.45 * smooth(4, 14, slope);          // the flat plain is farmland, even where it is dark
    f = Math.min(1, f * (1 + 0.5 * north));            // the shady side of the valley is where the firs are
    if (lumNear[i] < 26 && slope < 2.5) f = 0;         // a lake, not a wood
    forest[i] = f;
    gold[i] = smooth(8, 60, warm[i]) * smooth(70, 150, lum[i]);
    let c = MEADOW;
    if (lumNear[i] < 30 && slope < 2 && e > 1500) c = WATER;
    else if (e > 2640 - 110 * north - 2.2 * Math.max(0, 28 - slope)) c = e > 2700 - 90 * north ? SNOW : ROCK;
    else if (e > 2330 + 60 * (1 - north) - 4 * Math.max(0, slope - 20)) c = ROCK;
    else if (slope > 37 && e > 1700) c = ROCK;
    else if (f > 0.5) c = FOREST;
    else if (e < 1380 && slope < 8) c = FIELD;
    cls[i] = c;
  }
  return { cls, forest, gold, lum };
}
