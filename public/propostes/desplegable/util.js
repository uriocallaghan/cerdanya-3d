// Small shared helpers: seeded random, value noise, canvas shortcuts and the book's dimensions.
export const PW = 5.42;          // page width (gutter → fore-edge), world units; the map is 10 units wide
export const ZN = -4.66;         // far (north) edge of the pages; the map itself is centred on z = 0
export const ZS = 6.3;           // near (south) edge: the band below the map carries the title and a few lines of text
export const PD = ZS - ZN;       // page depth
export const BLOCK = 0.17;       // thickness of each half of the page block
export const COVER_T = 0.045;    // cover board thickness
export const OVER = 0.13;        // how far the cover sticks out around the pages
export const YH = BLOCK + COVER_T; // height of the page surface (and of the hinge) above the table
export const DIP = 0.05;         // how far the pages sink into the gutter
export const K = 0.00074;        // world units per metre of relief on the pop-up sheets (≈ 3.4× exaggeration)
export const OFF = 190;          // metres above the valley floor where a sheet starts
export const SUN = [-6, 5, 5.5]; // direction towards the light

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const pageY = (x) => -DIP * Math.exp(-Math.abs(x) / 0.24);

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function hash2(x, y) { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
export function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export const fbm = (x, y) => 0.5 * vnoise(x, y) + 0.3 * vnoise(x * 2.1 + 7.3, y * 2.1 - 3.1) + 0.2 * vnoise(x * 4.3 - 1.7, y * 4.3 + 9.2);

export function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
export const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// a tiling paper-grain canvas, used as a multiply/overlay pattern
export function grain(size, seed, strength = 26, mean = 128) {
  const c = canvas(size, size), g = c.getContext('2d'), im = g.createImageData(size, size), r = rng(seed);
  for (let i = 0; i < size * size; i++) { const v = mean + (r() - 0.5) * strength * 2 + (r() < 0.012 ? -strength : 0); im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
  g.putImageData(im, 0, 0); return c;
}

export async function imageData(url) {
  const blob = await (await fetch(url)).blob();
  let bmp; try { bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); } catch { bmp = await createImageBitmap(blob); }
  const c = canvas(bmp.width, bmp.height), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0); return g.getImageData(0, 0, bmp.width, bmp.height);
}
