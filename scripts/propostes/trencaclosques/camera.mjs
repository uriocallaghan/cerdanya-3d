// Oblique perspective camera from the south over the DEM grid, and a column ray-marcher (voxel-space style)
// that fills a per-pixel G-buffer (forward distance, grid position, elevation) for the painter.
import { GW, GH, MPP, lngLatToGrid } from './terrain.mjs';

export const W = 2048, H = 1536;
export const EXAG = 2.1;

export function makeCamera(opts = {}) {
  const az = ((opts.az ?? 6) * Math.PI) / 180; // look direction, degrees east of north
  const [tx, ty] = lngLatToGrid(opts.tlng ?? 1.885, opts.tlat ?? 42.44);
  const L = (opts.L ?? 52000) / MPP; // horizontal distance camera→target (grid px)
  const Hc = opts.Hc ?? 30000; // camera height (m)
  const F = [Math.sin(az), -Math.cos(az)]; // forward in grid coords (north = -y)
  const Rt = [Math.cos(az), Math.sin(az)];
  const C = [tx - F[0] * L, ty - F[1] * L];
  const f = opts.f ?? 2300; // focal length px
  const tz = (opts.tz ?? 1150) * EXAG;
  const cy = opts.cy ?? H * 0.6;
  const hy = cy - ((Hc - tz) * f) / (L * MPP); // horizon y
  const t0 = (opts.t0 ?? 1.0) * L, R = (opts.R ?? 30000) / MPP;
  return { az, F, Rt, C, L, Hc, f, hy, cx: W / 2, t0, R };
}

// project a grid point with elevation (m) → [sx, sy, t]
// panorama curvature: the far land bends away so the north is seen in profile against the sky
export function drop(cam, t) { const d = t - cam.t0; return d > 0 ? (d * d * MPP) / (2 * cam.R) : 0; }

export function project(cam, gx, gy, elev) {
  const dx = gx - cam.C[0], dy = gy - cam.C[1];
  const t = dx * cam.F[0] + dy * cam.F[1]; // forward (grid px)
  const r = dx * cam.Rt[0] + dy * cam.Rt[1];
  const sx = cam.cx + (r / t) * cam.f;
  const sy = cam.hy + ((cam.Hc - elev * EXAG + drop(cam, t)) * cam.f) / (t * MPP);
  return [sx, sy, t];
}

export function raymarch(cam, sample) {
  const N = W * H;
  const T = new Float32Array(N).fill(0); // 0 = sky
  const GX = new Float32Array(N), GY = new Float32Array(N), EL = new Float32Array(N);
  const tNear = cam.L * 0.35, tFar = cam.L * 4.5;
  for (let sx = 0; sx < W; sx++) {
    const u = (sx - cam.cx) / cam.f;
    const Dx = cam.F[0] + u * cam.Rt[0], Dy = cam.F[1] + u * cam.Rt[1];
    let ybuf = H; // lowest unfilled pixel boundary
    let t = tNear, pt = t, psy = 1e9;
    while (t < tFar && ybuf > 0) {
      const gx = cam.C[0] + t * Dx, gy = cam.C[1] + t * Dy;
      const e = sample(gx, gy);
      const sy = cam.hy + ((cam.Hc - e * EXAG + drop(cam, t)) * cam.f) / (t * MPP);
      if (sy < ybuf) {
        const y0 = Math.max(0, Math.ceil(sy)), y1 = Math.min(H, ybuf);
        for (let y = y0; y < y1; y++) {
          // interpolate between previous and current sample for smoother attributes
          let k = 1;
          if (psy < 1e8 && psy !== sy) k = Math.min(1, Math.max(0, (psy - y) / (psy - sy)));
          const tt = pt + (t - pt) * k;
          const i = y * W + sx;
          T[i] = tt; GX[i] = cam.C[0] + tt * Dx; GY[i] = cam.C[1] + tt * Dy; EL[i] = sample(GX[i], GY[i]);
        }
        ybuf = Math.min(ybuf, Math.max(0, Math.ceil(sy)));
      }
      pt = t; psy = sy;
      t += Math.max(0.25, t * 0.0011);
    }
  }
  return { T, GX, GY, EL };
}
