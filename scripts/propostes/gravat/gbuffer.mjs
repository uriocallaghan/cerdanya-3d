// Screen-space G-buffer of the plate: what surface each pixel sees, its light,
// land cover, and the principal directions of the surface projected on screen.
import { makeCamera, raycast, makeSampler } from './terrain.mjs';

export const SUN = (() => {
  const az = (246 * Math.PI) / 180, el = (30 * Math.PI) / 180;
  return { x: Math.sin(az) * Math.cos(el), y: -Math.cos(az) * Math.cos(el), z: Math.sin(el), el };
})();

// normals + cast shadow on the DEM grid
export function demLight(T, ve = 1.5) {
  const { w, h, e, mpp } = T;
  const nx = new Float32Array(w * h), ny = new Float32Array(w * h), nz = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const xa = Math.max(0, x - 1), xb = Math.min(w - 1, x + 1), ya = Math.max(0, y - 1), yb = Math.min(h - 1, y + 1);
    const gx = (e[y * w + xb] - e[y * w + xa]) / ((xb - xa) * mpp);
    const gy = (e[yb * w + x] - e[ya * w + x]) / ((yb - ya) * mpp);
    nx[i] = gx; ny[i] = gy; nz[i] = 1; // raw gradient stored, normalised later with ve
  }
  const shadow = new Float32Array(w * h);
  const tanEl = Math.tan(SUN.el) / ve;
  const hl = Math.hypot(SUN.x, SUN.y), sx = SUN.x / hl, sy = SUN.y / hl;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const h0 = e[y * w + x];
    let sh = 0;
    for (let t = 1.5; t < 90; t += t < 10 ? 0.75 : 1.5) {
      const px = x + sx * t, py = y + sy * t;
      if (px < 0 || py < 0 || px >= w - 1 || py >= h - 1) break;
      const xi = px | 0, yi = py | 0, xf = px - xi, yf = py - yi, j = yi * w + xi;
      const hh = e[j] * (1 - xf) * (1 - yf) + e[j + 1] * xf * (1 - yf) + e[j + w] * (1 - xf) * yf + e[j + w + 1] * xf * yf;
      const over = hh - (h0 + t * mpp * tanEl);
      if (over > 0) { sh = Math.max(sh, Math.min(1, over / 40)); if (sh >= 1) break; }
    }
    shadow[y * w + x] = sh;
  }
  return { gx: nx, gy: ny, shadow };
}

export function buildGBuffer(T, lc, view, W, H) {
  const height = makeSampler(T);
  const cam = makeCamera(T, height, { ...view, W, H });
  const g = raycast(cam, height);
  const L = demLight(T);
  const samp = (arr, X, Y) => {
    let x = X / T.mpp - 0.5, y = Y / T.mpp - 0.5;
    if (x < 0) x = 0; if (y < 0) y = 0; if (x > T.w - 1.001) x = T.w - 1.001; if (y > T.h - 1.001) y = T.h - 1.001;
    const xi = x | 0, yi = y | 0, xf = x - xi, yf = y - yi, i = yi * T.w + xi;
    const a = arr[i], b = arr[i + 1], c = arr[i + T.w], d = arr[i + T.w + 1];
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  };
  const N = W * H;
  const out = {
    W, H, cam, height, ...g,
    lam: new Float32Array(N), shade: new Float32Array(N), slope: new Float32Array(N),
    forest: new Float32Array(N), water: new Float32Array(N), inside: new Uint8Array(N),
    cdx: new Float32Array(N), cdy: new Float32Array(N), cw: new Float32Array(N), // contour dir on screen, confidence
    fdx: new Float32Array(N), fdy: new Float32Array(N), // fall line on screen (downhill)
    gxw: new Float32Array(N), gyw: new Float32Array(N),
  };
  for (let i = 0; i < N; i++) {
    const d = g.dist[i];
    if (d === 0) continue;
    const X = g.wx[i], Y = g.wy[i];
    const ve = cam.veAt(d);
    const gx = samp(L.gx, X, Y), gy = samp(L.gy, X, Y);
    out.gxw[i] = gx; out.gyw[i] = gy;
    // normal in (X east, Y south, Z up); gy is d/dY(south)
    let nx = -gx * ve, ny = -gy * ve, nz = 1;
    const nn = Math.hypot(nx, ny, nz); nx /= nn; ny /= nn; nz /= nn;
    let lam = nx * SUN.x + ny * SUN.y + nz * SUN.z;
    const sh = samp(L.shadow, X, Y);
    out.shade[i] = sh;
    out.lam[i] = Math.max(0, lam) * (1 - 0.75 * sh);
    out.slope[i] = Math.atan(Math.hypot(gx, gy) * ve);
    out.forest[i] = lc.sample(lc.forest, X, Y);
    out.water[i] = lc.sample(lc.water, X, Y);
    const tx = T.mpp, xi = Math.floor(X / tx), yi = Math.floor(Y / tx);
    out.inside[i] = xi >= 0 && yi >= 0 && xi < T.w && yi < T.h ? T.inside[yi * T.w + xi] : 0;
    // screen directions by projecting a small world step
    const z = g.wz[i];
    const gl = Math.hypot(gx, gy) + 1e-9;
    const eps = Math.max(2, d * 0.004);
    const p0 = cam.project(X, Y, z);
    // contour (level) direction
    const tX = -gy / gl, tY = gx / gl;
    const p1 = cam.project(X + tX * eps, Y + tY * eps, z);
    let dx = p1[0] - p0[0], dy = p1[1] - p0[1], l = Math.hypot(dx, dy) + 1e-9;
    out.cdx[i] = dx / l; out.cdy[i] = dy / l;
    out.cw[i] = Math.min(1, gl / 0.08);
    // fall line (downhill), moving along the surface
    const fX = -gx / gl, fY = -gy / gl;
    const p2 = cam.project(X + fX * eps, Y + fY * eps, z - gl * eps);
    dx = p2[0] - p0[0]; dy = p2[1] - p0[1]; l = Math.hypot(dx, dy) + 1e-9;
    out.fdx[i] = dx / l; out.fdy[i] = dy / l;
  }
  return out;
}
