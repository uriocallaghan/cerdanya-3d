// Small shared helpers: seeded random, value noise, geodesy for the z11 DEM grid.
export const X0 = 1032, Y0 = 755, GW = 1280, GH = 1024;
export const MPP = 56.36; // metres per grid pixel at ~42.45°N
export const lngToX = (lng) => ((lng + 180) / 360 * 2048 - X0) * 256;
export const latToY = (lat) => { const s = Math.sin(lat * Math.PI / 180); return ((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2048 - Y0) * 256; };

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function hash2(x, y) { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

// tileable 256x256 value-noise table, smooth-interpolated lookups
const NT = new Float32Array(256 * 256);
{ const r = rng(7); for (let i = 0; i < NT.length; i++) NT[i] = r(); }
export function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const x0 = xi & 255, y0 = yi & 255, x1 = (x0 + 1) & 255, y1 = (y0 + 1) & 255;
  const a = NT[y0 * 256 + x0], b = NT[y0 * 256 + x1], c = NT[y1 * 256 + x0], d = NT[y1 * 256 + x1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
export function fbm(x, y, o = 4) { let s = 0, a = 0.5, f = 1, n = 0; for (let k = 0; k < o; k++) { s += a * noise(x * f + k * 31.7, y * f - k * 17.3); n += a; f *= 2.07; a *= 0.5; } return s / n; }
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;

export const mkCanvas = (w, h) => { if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h); const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
