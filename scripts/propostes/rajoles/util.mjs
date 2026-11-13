export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function hash(x, y, s = 0) { let n = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s, 1442695041)) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); n ^= n >>> 16; n = Math.imul(n, 2246822519); return ((n ^ (n >>> 13)) >>> 0) / 4294967295; }
function grad(ix, iy, x, y, s) { const a = hash(ix, iy, s) * Math.PI * 2; return Math.cos(a) * (x - ix) + Math.sin(a) * (y - iy); }
export function noise(x, y, s = 0) { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi; const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10); return 0.5 + 0.75 * ((grad(xi, yi, x, y, s) * (1 - u) + grad(xi + 1, yi, x, y, s) * u) * (1 - v) + (grad(xi, yi + 1, x, y, s) * (1 - u) + grad(xi + 1, yi + 1, x, y, s) * u) * v); }
export function fbm(x, y, o = 4, s = 0) { let t = 0, a = 0.5, f = 1, n = 0; for (let i = 0; i < o; i++) { t += a * noise(x * f, y * f, s + i); n += a; a *= 0.5; f *= 2.02; } return t / n; }
export const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
