// Shared helpers for the «Línia clara» bake: tile loading, raster filters,
// region tracing (marching squares on pixel corners), simplification, smoothing.
import sharp from 'sharp';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const PUB = path.join(REPO, 'public');

// z11 mosaic: tiles x 1032..1036, y 755..758
export const Z11 = { x0: 1032, y0: 755, nx: 5, ny: 4 };

export async function loadMosaic(kind, z) {
  const f = 2 ** (z - 11);
  const x0 = Z11.x0 * f, y0 = Z11.y0 * f, nx = Z11.nx * f, ny = Z11.ny * f;
  const W = nx * 256, H = ny * 256;
  const out = new Uint8Array(W * H * 4);
  for (let ty = 0; ty < ny; ty++) for (let tx = 0; tx < nx; tx++) {
    const p = path.join(PUB, 'tiles/v2', kind, String(z), String(x0 + tx), `${y0 + ty}.webp`);
    if (!existsSync(p)) continue;
    const { data, info } = await sharp(p).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (info.width !== 256 || info.height !== 256) throw new Error('tile size ' + p);
    for (let y = 0; y < 256; y++) out.set(data.subarray(y * 1024, y * 1024 + 1024), ((ty * 256 + y) * W + tx * 256) * 4);
  }
  return { W, H, data: out };
}

export function terrarium(m) {
  const n = m.W * m.H, h = new Float32Array(n);
  for (let i = 0; i < n; i++) h[i] = m.data[i * 4] * 256 + m.data[i * 4 + 1] + m.data[i * 4 + 2] / 256 - 32768;
  return h;
}

// lng/lat → z11 mosaic pixel coordinates (float)
export function lngLatToPx(lng, lat) {
  const n = 2048 * 256;
  const x = ((lng + 180) / 360) * n - Z11.x0 * 256;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - Z11.y0 * 256;
  return [x, y];
}

export async function savePng(file, W, H, rgba) {
  await sharp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), { raw: { width: W, height: H, channels: 4 } }).png().toFile(file);
}

// ---------- raster filters ----------
export function boxBlur(src, W, H, r, passes = 3) {
  let a = Float32Array.from(src), b = new Float32Array(W * H);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < H; y++) { // horizontal
      let s = 0; const o = y * W;
      for (let x = -r; x <= r; x++) s += a[o + Math.min(W - 1, Math.max(0, x))];
      for (let x = 0; x < W; x++) {
        b[o + x] = s / (2 * r + 1);
        s += a[o + Math.min(W - 1, x + r + 1)] - a[o + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < W; x++) { // vertical
      let s = 0;
      for (let y = -r; y <= r; y++) s += b[Math.min(H - 1, Math.max(0, y)) * W + x];
      for (let y = 0; y < H; y++) {
        a[y * W + x] = s / (2 * r + 1);
        s += b[Math.min(H - 1, y + r + 1) * W + x] - b[Math.max(0, y - r) * W + x];
      }
    }
  }
  return a;
}

export function upsample2(src, W, H) { // bilinear ×2 (pixel-centre aligned)
  const W2 = W * 2, H2 = H * 2, out = new Float32Array(W2 * H2);
  for (let y = 0; y < H2; y++) {
    const fy = (y + 0.5) / 2 - 0.5, y0 = Math.max(0, Math.floor(fy)), y1 = Math.min(H - 1, y0 + 1), ty = Math.min(1, Math.max(0, fy - y0));
    for (let x = 0; x < W2; x++) {
      const fx = (x + 0.5) / 2 - 0.5, x0 = Math.max(0, Math.floor(fx)), x1 = Math.min(W - 1, x0 + 1), tx = Math.min(1, Math.max(0, fx - x0));
      out[y * W2 + x] = (src[y0 * W + x0] * (1 - tx) + src[y0 * W + x1] * tx) * (1 - ty) + (src[y1 * W + x0] * (1 - tx) + src[y1 * W + x1] * tx) * ty;
    }
  }
  return out;
}

export function sampleBil(a, W, H, x, y) {
  x = Math.min(W - 1.001, Math.max(0, x)); y = Math.min(H - 1.001, Math.max(0, y));
  const x0 = x | 0, y0 = y | 0, tx = x - x0, ty = y - y0, i = y0 * W + x0;
  return (a[i] * (1 - tx) + a[i + 1] * tx) * (1 - ty) + (a[i + W] * (1 - tx) + a[i + W + 1] * tx) * ty;
}

// seeded rng + value noise
export function mulberry(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function h2(x, y, s) { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }
export function vnoise(x, y, s = 1) {
  const x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  return (h2(x0, y0, s) * (1 - sx) + h2(x0 + 1, y0, s) * sx) * (1 - sy) + (h2(x0, y0 + 1, s) * (1 - sx) + h2(x0 + 1, y0 + 1, s) * sx) * sy;
}
export function fbm(x, y, oct = 4, s = 1) { let a = 0, amp = 0.5, f = 1; for (let i = 0; i < oct; i++) { a += amp * vnoise(x * f, y * f, s + i); amp *= 0.5; f *= 2; } return a; }

// ---------- binary mask clean-up ----------
// remove connected components (4-conn) smaller than minArea in a Uint8 mask (both polarities if `both`)
export function despeckle(mask, W, H, minArea, both = true) {
  const lab = new Int32Array(W * H).fill(-1), stack = new Int32Array(W * H);
  for (let i0 = 0; i0 < W * H; i0++) {
    if (lab[i0] !== -1) continue;
    const v = mask[i0]; if (!both && !v) { lab[i0] = 0; continue; }
    let sp = 0, n = 0; stack[sp++] = i0; lab[i0] = i0; const members = [];
    while (sp) {
      const i = stack[--sp]; n++; if (n <= minArea) members.push(i);
      const x = i % W;
      if (x > 0 && lab[i - 1] === -1 && mask[i - 1] === v) { lab[i - 1] = i0; stack[sp++] = i - 1; }
      if (x < W - 1 && lab[i + 1] === -1 && mask[i + 1] === v) { lab[i + 1] = i0; stack[sp++] = i + 1; }
      if (i >= W && lab[i - W] === -1 && mask[i - W] === v) { lab[i - W] = i0; stack[sp++] = i - W; }
      if (i < W * H - W && lab[i + W] === -1 && mask[i + W] === v) { lab[i + W] = i0; stack[sp++] = i + W; }
    }
    if (n < minArea) for (const i of members) mask[i] = v ? 0 : 1;
  }
  return mask;
}

// ---------- region tracing ----------
// Trace the boundaries of a binary mask along pixel edges. Returns closed rings
// (arrays of [x,y] corner coords); outer rings and holes both come out, with
// interior on the left... orientation is irrelevant for even-odd / nonzero since
// holes are traced in the opposite direction.
export function traceMask(mask, W, H) {
  // directed edges with the "inside" pixel on the right hand side
  // For each inside pixel, emit its 4 edges where neighbour is outside.
  const at = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? mask[y * W + x] : 0);
  const next = new Map(); // key: start corner id*4+dir → handled via arrays
  const CW = W + 1;
  // edge store: for each corner, up to 2 outgoing edges (dir 0:+x 1:+y 2:-x 3:-y)
  const out = new Uint8Array(CW * (H + 1)); // bitmask of outgoing dirs
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!mask[y * W + x]) continue;
    if (!at(x, y - 1)) out[y * CW + x] |= 1; // top edge: (x,y)→(x+1,y)
    if (!at(x + 1, y)) out[y * CW + x + 1] |= 2; // right edge: (x+1,y)→(x+1,y+1)
    if (!at(x, y + 1)) out[(y + 1) * CW + x + 1] |= 4; // bottom: (x+1,y+1)→(x,y+1)
    if (!at(x - 1, y)) out[(y + 1) * CW + x] |= 8; // left: (x,y+1)→(x,y)
  }
  const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
  const rings = [];
  for (let c0 = 0; c0 < out.length; c0++) {
    while (out[c0]) {
      let d = out[c0] & 1 ? 0 : out[c0] & 2 ? 1 : out[c0] & 4 ? 2 : 3;
      let cx = c0 % CW, cy = (c0 / CW) | 0; const ring = []; let pd = -1;
      for (;;) {
        const c = cy * CW + cx;
        if (!(out[c] & (1 << d))) break;
        out[c] &= ~(1 << d);
        if (d !== pd) ring.push([cx, cy]);
        pd = d; cx += DX[d]; cy += DY[d];
        const m = out[cy * CW + cx];
        if (!m) break;
        // prefer right turn (keeps diagonal-touching pixels separate), then straight, then left
        const r = (d + 1) & 3, l = (d + 3) & 3;
        d = m & (1 << r) ? r : m & (1 << d) ? d : m & (1 << l) ? l : -1;
        if (d < 0) break;
      }
      if (ring.length >= 4) rings.push(ring);
    }
  }
  return rings;
}

export function ringArea(r) { let a = 0; for (let i = 0, n = r.length; i < n; i++) { const p = r[i], q = r[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }

// Douglas–Peucker on an open polyline
export function dp(pts, tol) {
  const n = pts.length; if (n < 3) return pts.slice();
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const st = [[0, n - 1]]; const t2 = tol * tol;
  while (st.length) {
    const [a, b] = st.pop(); const ax = pts[a][0], ay = pts[a][1], bx = pts[b][0] - ax, by = pts[b][1] - ay, L = bx * bx + by * by;
    let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0] - ax, py = pts[i][1] - ay; let d;
      if (L === 0) d = px * px + py * py; else { const t = Math.max(0, Math.min(1, (px * bx + py * by) / L)); const ex = px - t * bx, ey = py - t * by; d = ex * ex + ey * ey; }
      if (d > md) { md = d; mi = i; }
    }
    if (md > t2) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  const o = []; for (let i = 0; i < n; i++) if (keep[i]) o.push(pts[i]); return o;
}

// simplify a closed ring: split at two far-apart vertices and DP both halves
export function dpRing(ring, tol) {
  const n = ring.length; if (n < 8) return ring;
  let j = 0, md = -1; for (let i = 1; i < n; i++) { const d = (ring[i][0] - ring[0][0]) ** 2 + (ring[i][1] - ring[0][1]) ** 2; if (d > md) { md = d; j = i; } }
  const a = dp(ring.slice(0, j + 1), tol), b = dp(ring.slice(j).concat([ring[0]]), tol);
  return a.slice(0, -1).concat(b.slice(0, -1));
}

// smooth a closed ring of pixel-corner staircase points: moving average, then DP
export function smoothRing(ring, win, tol) {
  // resample staircase at unit steps first so the window is uniform
  const pts = [];
  for (let i = 0, n = ring.length; i < n; i++) {
    const p = ring[i], q = ring[(i + 1) % n]; const L = Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]);
    for (let s = 0; s < L; s++) pts.push([p[0] + ((q[0] - p[0]) * s) / L, p[1] + ((q[1] - p[1]) * s) / L]);
  }
  const n = pts.length; if (n < 2 * win + 3) win = Math.max(1, (n / 4) | 0);
  const out = new Array(n);
  let sx = 0, sy = 0;
  for (let k = -win; k <= win; k++) { const p = pts[(k + n) % n]; sx += p[0]; sy += p[1]; }
  for (let i = 0; i < n; i++) {
    out[i] = [sx / (2 * win + 1), sy / (2 * win + 1)];
    const a = pts[(i + win + 1) % n], b = pts[(i - win + n) % n]; sx += a[0] - b[0]; sy += a[1] - b[1];
  }
  return dpRing(out, tol);
}

export function smoothLine(pts, win, tol) {
  const n = pts.length; if (n < 3) return pts;
  const out = [];
  for (let i = 0; i < n; i++) {
    const w = Math.min(win, i, n - 1 - i); let sx = 0, sy = 0;
    for (let k = -w; k <= w; k++) { sx += pts[i + k][0]; sy += pts[i + k][1]; }
    out.push([sx / (2 * w + 1), sy / (2 * w + 1)]);
  }
  return dp(out, tol);
}

// trace + smooth a mask into simplified rings, dropping tiny ones
export function vectorise(mask, W, H, { win = 4, tol = 0.6, minArea = 30 } = {}) {
  const rings = traceMask(mask, W, H), out = [];
  for (const r of rings) {
    if (Math.abs(ringArea(r)) < minArea) continue;
    const s = smoothRing(r, win, tol);
    if (s.length >= 3) out.push(s);
  }
  return out;
}

// quantised, delta-encoded flat int array for a ring/polyline (units: 1/Q px)
export function enc(pts, Q = 4) {
  const o = []; let px = 0, py = 0;
  for (const p of pts) { const x = Math.round(p[0] * Q), y = Math.round(p[1] * Q); if (o.length && x === px && y === py) continue; o.push(x - px, y - py); px = x; py = y; }
  return o;
}
