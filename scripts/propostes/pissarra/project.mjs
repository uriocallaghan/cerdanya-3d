// Oblique "voxel space" projection of the heightfield into a screen raster.
import { W, H, MPP, bilinear } from './terrain.mjs';

export function makeCamera({ azimuth = 180, phi = 32, exag = 2.4, h0 = 1100, cx = 640, cy = 480 }) {
  const th = (azimuth * Math.PI) / 180, ph = (phi * Math.PI) / 180;
  const d = [Math.sin(th), -Math.cos(th)], r = [Math.cos(th), Math.sin(th)];
  const sp = Math.sin(ph), cp = Math.cos(ph);
  const k = (exag * cp) / MPP;
  return {
    azimuth, phi, exag, h0, d, r, sp, cp, k, C: [cx, cy],
    // grid (gx, gy) + elevation → world screen units
    project(gx, gy, h) {
      const px = gx - cx, py = gy - cy;
      const sx = px * r[0] + py * r[1], depth = px * d[0] + py * d[1];
      return [sx, -depth * sp - (h - h0) * k, depth];
    },
    ground(sx, depth) { return [cx + r[0] * sx + d[0] * depth, cy + r[1] * sx + d[1] * depth]; },
  };
}

export function rasterize(T, cam, S = 2) {
  const { elev, inside } = T;
  // bounds of the territory in screen space
  let sxMin = 1e9, sxMax = -1e9, syMin = 1e9, syMax = -1e9, dMin = 1e9, dMax = -1e9;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
    const i = y * W + x; if (!inside[i]) continue;
    const [sx, sy, dp] = cam.project(x, y, elev[i]);
    sxMin = Math.min(sxMin, sx); sxMax = Math.max(sxMax, sx); syMin = Math.min(syMin, sy); syMax = Math.max(syMax, sy);
    dMin = Math.min(dMin, dp); dMax = Math.max(dMax, dp);
  }
  sxMin = Math.floor(sxMin) - 4; sxMax = Math.ceil(sxMax) + 4; syMin = Math.floor(syMin) - 8; syMax = Math.ceil(syMax) + 4;
  const RW = Math.ceil((sxMax - sxMin) * S), RH = Math.ceil((syMax - syMin) * S);
  const gx = new Float32Array(RW * RH).fill(NaN), gy = new Float32Array(RW * RH).fill(NaN), dep = new Float32Array(RW * RH).fill(NaN);
  const hh = new Float32Array(RW * RH).fill(NaN);
  const step = 0.35 / S;
  for (let c = 0; c < RW; c++) {
    const sx = sxMin + (c + 0.5) / S;
    let ybuf = RH, wasIn = false;
    for (let depth = dMin - 2; depth <= dMax + 2; depth += step) {
      const [x, y] = cam.ground(sx, depth);
      if (x < 1 || y < 1 || x > W - 2 || y > H - 2) { wasIn = false; continue; }
      const ins = bilinear(inside, x, y);
      if (ins < 0.5) { wasIn = false; continue; }
      const h = bilinear(elev, x, y);
      const sy = -depth * cam.sp - (h - cam.h0) * cam.k;
      const ry = Math.ceil((sy - syMin) * S);
      if (!wasIn) { wasIn = true; ybuf = Math.min(ybuf, Math.max(0, ry)); continue; }
      if (ry < ybuf) {
        for (let r = Math.max(0, ry); r < ybuf; r++) { const o = r * RW + c; gx[o] = x; gy[o] = y; dep[o] = depth; hh[o] = h; }
        ybuf = Math.max(0, ry);
      }
    }
  }
  return { S, RW, RH, sxMin, syMin, sxMax, syMax, gx, gy, dep, hh };
}
