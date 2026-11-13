// Stage 2: perspective ray-cast of the extended heightfield into a G-buffer.
import fs from 'node:fs';
import { ll2px } from './load.mjs';
export const MPP = 56.39;
export function loadWorld(dir) {
  const b = fs.readFileSync(dir + '/world.bin');
  const [W, H, PAD] = new Int32Array(b.buffer.slice(b.byteOffset, b.byteOffset + 12));
  let o = b.byteOffset + 12;
  const h = new Float32Array(b.buffer.slice(o, o + W * H * 4)); o += W * H * 4;
  const cls = new Uint8Array(b.buffer.slice(o, o + W * H)); o += W * H;
  const known = new Uint8Array(b.buffer.slice(o, o + W * H)); o += W * H;
  const photo = new Uint8Array(b.buffer.slice(o, o + W * H * 3));
  return { W, H, PAD, h, cls, known, photo };
}
export function makeCamera(world, P) {
  const [mx, my] = ll2px(P.lng, P.lat); // camera ground anchor
  const az = P.az * Math.PI / 180, pit = P.pitch * Math.PI / 180;
  const f = [Math.cos(pit) * Math.sin(az), -Math.cos(pit) * Math.cos(az), -Math.sin(pit)];
  const r = [Math.cos(az), Math.sin(az), 0];
  const u = [-(r[1] * f[2] - r[2] * f[1]), -(r[2] * f[0] - r[0] * f[2]), -(r[0] * f[1] - r[1] * f[0])];
  const tz = 1100 / MPP * P.ex, D = P.dist * 1000 / MPP;
  const pos = [mx + world.PAD - f[0] * D, my + world.PAD - f[1] * D, tz - f[2] * D];
  // vertical shift of the principal point (look a bit above target)

  const tanv = Math.tan(P.fov * Math.PI / 360);
  return { pos, f, r, u, tanv, ex: P.ex, aspect: P.aspect, shift: (P.shift || 0) * tanv };
}
export function project(cam, x, y, z) { // world grid coords (z in grid units already exaggerated) -> [sx, sy (0..1, top=0), depth]
  const d = [x - cam.pos[0], y - cam.pos[1], z - cam.pos[2]];
  const zf = d[0] * cam.f[0] + d[1] * cam.f[1] + d[2] * cam.f[2];
  const xr = d[0] * cam.r[0] + d[1] * cam.r[1] + d[2] * cam.r[2];
  const yu = d[0] * cam.u[0] + d[1] * cam.u[1] + d[2] * cam.u[2];
  return [0.5 + xr / zf / (2 * cam.tanv * cam.aspect), 0.5 - (yu / zf - cam.shift) / (2 * cam.tanv), zf];
}
export function heightAt(world, x, y, ex) {
  const { W, H, h } = world;
  if (x < 0 || y < 0 || x >= W - 1 || y >= H - 1) return 1200 / MPP * ex;
  const x0 = Math.floor(x), y0 = Math.floor(y), ax = x - x0, ay = y - y0, i = y0 * W + x0;
  return ((h[i] * (1 - ax) + h[i + 1] * ax) * (1 - ay) + (h[i + W] * (1 - ax) + h[i + W + 1] * ax) * ay) / MPP * ex;
}
export function render(world, cam, GW, GH) {
  const T = new Float32Array(GW * GH).fill(-1), WX = new Float32Array(GW * GH), WY = new Float32Array(GW * GH);
  for (let py = 0; py < GH; py++) for (let px = 0; px < GW; px++) {
    const sx = ((px + 0.5) / GW - 0.5) * 2 * cam.tanv * cam.aspect, sy = (0.5 - (py + 0.5) / GH) * 2 * cam.tanv + cam.shift;
    let dx = cam.f[0] + cam.r[0] * sx + cam.u[0] * sy, dy = cam.f[1] + cam.r[1] * sx + cam.u[1] * sy, dz = cam.f[2] + cam.r[2] * sx + cam.u[2] * sy;
    const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
    let t = 1, prev = 0, hit = -1;
    while (t < 2600) {
      const x = cam.pos[0] + dx * t, y = cam.pos[1] + dy * t, z = cam.pos[2] + dz * t;
      if (x < 0 || y < 0 || x >= world.W - 1 || y >= world.H - 1) break;
      if (z < heightAt(world, x, y, cam.ex)) { // refine
        let a = prev, b = t; for (let k = 0; k < 10; k++) { const m = (a + b) / 2; if (cam.pos[2] + dz * m < heightAt(world, cam.pos[0] + dx * m, cam.pos[1] + dy * m, cam.ex)) b = m; else a = m; }
        hit = b; break;
      }
      if (z > 3400 / MPP * cam.ex && dz > 0) break;
      prev = t; t += Math.max(0.25, t * 0.0035);
    }
    const i = py * GW + px; T[i] = hit;
    if (hit > 0) { WX[i] = cam.pos[0] + dx * hit; WY[i] = cam.pos[1] + dy * hit; }
  }
  return { GW, GH, T, WX, WY };
}
