// Hero-view terrain renderer: a pinhole camera above the Cadí looking across the plain.
// Column "voxel-space" march: each image column is a vertical plane through the camera,
// so we march the ground along that plane near→far and fill rows bottom→top.
import fs from 'node:fs';
import { W, H, MPP, lngLatToPx } from './data.mjs';

export function loadCache(dir) {
  const meta = JSON.parse(fs.readFileSync(`${dir}/meta.json`, 'utf8'));
  const f32 = (n) => new Float32Array(fs.readFileSync(`${dir}/${n}`).buffer.slice(0));
  const u8 = (n) => new Uint8Array(fs.readFileSync(`${dir}/${n}`));
  return { meta, hgt: f32('hgt.bin'), acc: f32('acc.bin'), inside: u8('inside.bin'), forest: u8('forest.bin'), water: u8('water.bin'), bright: u8('bright.bin') };
}

export function sampler(arr, w, h) {
  return (x, y) => {
    x = Math.min(w - 1.001, Math.max(0, x)); y = Math.min(h - 1.001, Math.max(0, y));
    const x0 = x | 0, y0 = y | 0, tx = x - x0, ty = y - y0, i = y0 * w + x0;
    return (arr[i] * (1 - tx) + arr[i + 1] * tx) * (1 - ty) + (arr[i + w] * (1 - tx) + arr[i + w + 1] * tx) * ty;
  };
}

// camera: { lng, lat, alt, yaw (deg from north, clockwise), pitch (deg, negative = down), f, w, h, cx, cy }
export function makeCamera(c) {
  const [px, py] = lngLatToPx(c.lng, c.lat);
  const yaw = (c.yaw * Math.PI) / 180, pitch = (c.pitch * Math.PI) / 180;
  // world: x east (grid px), y south (grid px), z up (metres) — keep horizontal in grid px
  const fh = [Math.sin(yaw), -Math.cos(yaw)]; // forward horizontal (grid)
  const rt = [Math.cos(yaw), Math.sin(yaw)]; // right horizontal
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  return { ...c, px, py, fh, rt, cp, sp,
    hdist(x, y) { return Math.hypot(x - px, y - py) * MPP; },
    // project a world point (grid px x,y, metres z) → [u, v, depth(m)]
    project(x, y, z) {
      const dx = (x - px) * MPP, dy = (y - py) * MPP, dz = z - c.alt;
      const a = dx * fh[0] + dy * fh[1], r = dx * rt[0] + dy * rt[1];
      const fwd = a * cp + dz * sp, up = -a * sp + dz * cp;
      return [c.cx + (r / fwd) * c.f, c.cy - (up / fwd) * c.f, fwd];
    },
  };
}

// Render. start: ground distance (m) where marching begins (0 = full view).
// Returns per pixel: dist (m, horizontal; 0 = sky), wx, wy (grid px), wz (m). Rows below the
// first projected row (when start>0) are marked under=1.
// artistic vertical exaggeration growing with distance (telephoto-like towering far range)
export function exagg(cam, t) { const e = cam.ex || [1, 1, 15000, 40000]; const k = Math.min(1, Math.max(0, (t - e[2]) / (e[3] - e[2]))); return e[0] + (e[1] - e[0]) * k * k * (3 - 2 * k); }
export function exz(cam, z, t) { return 1000 + (z - 1000) * exagg(cam, t) - (t * t) / (2 * 6371000) * 0.87; }
export function render(cam, hgtS, start = 0, maxDist = 75000) {
  const { w, h } = cam;
  const dist = new Float32Array(w * h), wx = new Float32Array(w * h), wy = new Float32Array(w * h), wz = new Float32Array(w * h);
  const under = new Uint8Array(w * h);
  for (let u = 0; u < w; u++) {
    const s = (u - cam.cx) / cam.f;
    let dx = cam.fh[0] + s * cam.cp * cam.rt[0], dy = cam.fh[1] + s * cam.cp * cam.rt[1];
    const L = Math.hypot(dx, dy); dx /= L; dy /= L;
    let ybuf = h; let prev = null;
    let t = Math.max(30, start);
    let first = true;
    while (t < maxDist && ybuf > 0) {
      const gx = cam.px + (dx * t) / MPP, gy = cam.py + (dy * t) / MPP;
      const gz = hgtS(gx, gy);
      // earth curvature + refraction drop
      const zc = exz(cam, gz, t);
      const [, v] = cam.project(gx, gy, zc);
      if (first) {
        first = false;
        if (start > 0 && v < h) { // rows below: "under" — continue as a flat ground at this level
          const r0 = Math.max(0, Math.ceil(v));
          for (let r = r0; r < h; r++) {
            const q = -(r - cam.cy) / cam.f;
            const vz = cam.sp + q * cam.cp, hz = cam.cp - q * cam.sp; // vertical, forward-horizontal comps
            const i = r * w + u; under[i] = 1;
            if (vz >= -1e-4) { dist[i] = t; wx[i] = gx; wy[i] = gy; wz[i] = gz; continue; }
            const k = (zc - cam.alt) / vz; // ray parameter
            const hx = (cam.fh[0] * hz + cam.rt[0] * s) * k, hy = (cam.fh[1] * hz + cam.rt[1] * s) * k;
            dist[i] = Math.hypot(hx, hy); wx[i] = cam.px + hx / MPP; wy[i] = cam.py + hy / MPP; wz[i] = gz;
          }
          ybuf = r0;
        }
        prev = [v, t, gx, gy, gz];
      }
      if (v < ybuf) {
        const r0 = Math.max(0, Math.ceil(v));
        const [pv, pt, pgx, pgy, pgz] = prev;
        for (let r = ybuf - 1; r >= r0; r--) {
          // interpolate between previous sample and this one by row
          const k = pv > v ? Math.min(1, Math.max(0, (pv - r) / (pv - v))) : 1;
          const i = r * w + u;
          dist[i] = pt + (t - pt) * k; wx[i] = pgx + (gx - pgx) * k; wy[i] = pgy + (gy - pgy) * k; wz[i] = pgz + (gz - pgz) * k;
        }
        ybuf = r0;
      }
      prev = [v, t, gx, gy, gz];
      t += Math.max(8, t * 0.0025);
    }
  }
  return { dist, wx, wy, wz, under };
}
