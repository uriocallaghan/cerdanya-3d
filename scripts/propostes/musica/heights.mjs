// Build a gap-free height field for the round diorama (z11 resolution), filling the world
// outside the territory with a diffused, gently ridged continuation of its border mountains.
import { mosaic, demFromMosaic, CX11, CY11, R11, makeNoise } from './common.mjs';

function down(h, k, w, ht) {
  const w2 = Math.ceil(w / 2), h2 = Math.ceil(ht / 2);
  const H = new Float32Array(w2 * h2), K = new Uint8Array(w2 * h2);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
    let s = 0, n = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const xx = 2 * x + dx, yy = 2 * y + dy;
      if (xx < w && yy < ht && k[yy * w + xx]) { s += h[yy * w + xx]; n++; }
    }
    if (n) { H[y * w2 + x] = s / n; K[y * w2 + x] = 1; }
  }
  return { H, K, w: w2, h: h2 };
}

function relax(H, K, w, h, iters) {
  const T = new Float32Array(H);
  for (let it = 0; it < iters; it++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (K[i]) continue;
      let s = 0, n = 0;
      if (x > 0) { s += H[i - 1]; n++; } if (x < w - 1) { s += H[i + 1]; n++; }
      if (y > 0) { s += H[i - w]; n++; } if (y < h - 1) { s += H[i + w]; n++; }
      T[i] = s / n;
    }
    for (let i = 0; i < H.length; i++) if (!K[i]) H[i] = T[i];
  }
}

function fill(H, K, w, h) {
  if (w <= 8 || h <= 8) {
    let s = 0, n = 0; for (let i = 0; i < H.length; i++) if (K[i]) { s += H[i]; n++; }
    for (let i = 0; i < H.length; i++) if (!K[i]) H[i] = n ? s / n : 1500;
    relax(H, K, w, h, 50); return;
  }
  const d = down(H, K, w, h);
  fill(d.H, d.K, d.w, d.h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!K[i]) H[i] = d.H[(y >> 1) * d.w + (x >> 1)];
  }
  relax(H, K, w, h, 60);
}

export async function buildHeights() {
  const dm = await mosaic('dem', 11);
  const im = await mosaic('inset', 11);
  const dem = demFromMosaic(dm), inset = demFromMosaic(im);
  const { w, h, x0, y0 } = dm;
  const K = new Uint8Array(w * h), inside = new Uint8Array(w * h);
  const H = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (inset[i] > 300) { K[i] = 1; H[i] = dem[i]; inside[i] = 1; }
  }
  fill(H, K, w, h);
  // distance (in px) from the known area, by a cheap two-pass chamfer
  const D = new Float32Array(w * h).fill(1e9);
  for (let i = 0; i < w * h; i++) if (K[i]) D[i] = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (x > 0) D[i] = Math.min(D[i], D[i - 1] + 1); if (y > 0) D[i] = Math.min(D[i], D[i - w] + 1);
    if (x > 0 && y > 0) D[i] = Math.min(D[i], D[i - w - 1] + 1.414); if (x < w - 1 && y > 0) D[i] = Math.min(D[i], D[i - w + 1] + 1.414);
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (x < w - 1) D[i] = Math.min(D[i], D[i + 1] + 1); if (y < h - 1) D[i] = Math.min(D[i], D[i + w] + 1);
    if (x < w - 1 && y < h - 1) D[i] = Math.min(D[i], D[i + w + 1] + 1.414); if (x > 0 && y < h - 1) D[i] = Math.min(D[i], D[i + w - 1] + 1.414);
  }
  // ridged continuation outside
  const { n } = makeNoise(7);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (K[i]) continue;
    const t = Math.min(1, D[i] / 40);
    const gx = (x + x0) / 38, gy = (y + y0) / 38;
    let r = 0, a = 1, f = 1;
    for (let o = 0; o < 4; o++) { r += a * (1 - Math.abs(2 * n(gx * f + 3.1 * o, gy * f) - 1)) ** 2; a *= 0.5; f *= 2.1; }
    H[i] += t * (r * 420 - 160);
    // invented country stays below the real summits: soft cap and a gentle settle with distance
    const cap = 2150 + 180 * n(gx * 0.5 + 9, gy * 0.5);
    if (H[i] > cap) H[i] = cap + (H[i] - cap) * 0.25;
    H[i] -= Math.min(1, D[i] / 160) * 220;
  }
  // soften the invented terrain (value-noise blockiness) with a masked box blur
  const T = new Float32Array(H);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 3; y < h - 3; y++) for (let x = 3; x < w - 3; x++) {
      const i = y * w + x; if (K[i]) continue;
      let s = 0; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) s += H[i + dy * w + dx];
      T[i] = s / 49;
    }
    for (let i = 0; i < w * h; i++) if (!K[i]) H[i] = T[i];
  }
  // a hint of smooth jitter so that flats drain naturally (for the flow routing only)
  const HF = new Float32Array(H);
  for (let pass = 0; pass < 2; pass++) {
    const T2 = new Float32Array(HF);
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const i = y * w + x; let s = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) s += HF[i + dy * w + dx];
      T2[i] = s / 25;
    }
    HF.set(T2);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) HF[y * w + x] += n((x + x0) / 6, (y + y0) / 6) * 3;
  return { H, HF, inside, w, h, x0, y0, D };
}

// Sample at disk coords (u,v), bilinear, global px
export function heightAt(F, u, v) {
  const x = CX11 + u * R11 - F.x0, y = CY11 + v * R11 - F.y0;
  const xx = Math.max(0, Math.min(F.w - 1.001, x)), yy = Math.max(0, Math.min(F.h - 1.001, y));
  const ix = Math.floor(xx), iy = Math.floor(yy), fx = xx - ix, fy = yy - iy, i = iy * F.w + ix, A = F.H;
  return (A[i] * (1 - fx) + A[i + 1] * fx) * (1 - fy) + (A[i + F.w] * (1 - fx) + A[i + F.w + 1] * fx) * fy;
}
