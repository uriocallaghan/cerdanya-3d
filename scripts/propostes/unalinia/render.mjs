// Step 1 of the bake: render an oblique bird's-eye G-buffer of the real valley
// (DEM ×1.8) with a tiny software rasteriser. Output: per pixel ground position,
// elevation, normal-based light, depth, land-cover hints — information only.
import { mosaic, decodeDem, lngLatToPx } from './lib.mjs';

export const VIEW = {
  W: 1400, H: 1500,
  exag: 1.8,
  mPerPx: 56.4,            // z11 ground resolution at 42.45°N
};

export async function renderGBuffer(cam) {
  const { W, H, exag, mPerPx } = VIEW;
  const demM = await mosaic('dem', 11);
  const insetM = await mosaic('inset', 11);
  const dem = decodeDem(demM), inset = decodeDem(insetM);
  const GW = demM.W, GH = demM.H;
  const zs = exag / mPerPx; // metres -> ground px units, exaggerated

  // smooth DEM a touch for nicer normals
  const elev = new Float32Array(GW * GH);
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = Math.min(GW - 1, Math.max(0, x + dx)), yy = Math.min(GH - 1, Math.max(0, y + dy));
      const v = dem[yy * GW + xx]; if (v > 10) { s += v; n++; }
    }
    elev[y * GW + x] = n ? s / n : 0;
  }
  const inside = new Uint8Array(GW * GH);
  for (let i = 0; i < GW * GH; i++) inside[i] = inset[i] > 10 ? 1 : 0;

  // camera
  const [tx, ty] = lngLatToPx(cam.target[0], cam.target[1]);
  const T = [tx, -ty, cam.targetZ * zs];
  const az = (cam.az * Math.PI) / 180, p = (cam.pitch * Math.PI) / 180;
  const f = [Math.sin(az) * Math.cos(p), Math.cos(az) * Math.cos(p), -Math.sin(p)];
  const r = [Math.cos(az), -Math.sin(az), 0];
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const C = [T[0] - f[0] * cam.dist, T[1] - f[1] * cam.dist, T[2] - f[2] * cam.dist];
  const focal = cam.focal, cx = W / 2 + (cam.dx || 0), cy = H * cam.cy;

  const project = (gx, gy, z, out) => {
    const X = gx - C[0], Y = -gy - C[1], Z = z - C[2];
    const zc = X * f[0] + Y * f[1] + Z * f[2];
    const xc = X * r[0] + Y * r[1] + Z * r[2];
    const yc = X * u[0] + Y * u[1] + Z * u[2];
    out[0] = cx + (focal * xc) / zc; out[1] = cy - (focal * yc) / zc; out[2] = zc;
    return out;
  };

  // project every grid vertex (land = elevation; outside = skipped)
  const PX = new Float32Array(GW * GH), PY = new Float32Array(GW * GH), PZ = new Float32Array(GW * GH);
  const tmp = [0, 0, 0];
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    const i = y * GW + x;
    project(x, y, elev[i] * zs, tmp);
    PX[i] = tmp[0]; PY[i] = tmp[1]; PZ[i] = tmp[2];
  }

  const N = W * H;
  const depth = new Float32Array(N).fill(Infinity);
  const gxB = new Float32Array(N), gyB = new Float32Array(N);
  // rasterise triangles with barycentric interpolation of ground coords
  const tri = (a, b, c, ga, gb, gc) => {
    const ax = PX[a], ay = PY[a], bx = PX[b], by = PY[b], cx2 = PX[c], cy2 = PY[c];
    const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx2))), maxX = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx2)));
    const minY = Math.max(0, Math.floor(Math.min(ay, by, cy2))), maxY = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy2)));
    if (minX > maxX || minY > maxY) return;
    if (maxX - minX > 60 || maxY - minY > 60 || PZ[a] < 1 || PZ[b] < 1 || PZ[c] < 1) return;
    const den = (by - cy2) * (ax - cx2) + (cx2 - bx) * (ay - cy2);
    if (Math.abs(den) < 1e-9) return;
    for (let py = minY; py <= maxY; py++) for (let px = minX; px <= maxX; px++) {
      const sx = px + 0.5, sy = py + 0.5;
      const w0 = ((by - cy2) * (sx - cx2) + (cx2 - bx) * (sy - cy2)) / den;
      const w1 = ((cy2 - ay) * (sx - cx2) + (ax - cx2) * (sy - cy2)) / den;
      const w2 = 1 - w0 - w1;
      if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
      const z = w0 * PZ[a] + w1 * PZ[b] + w2 * PZ[c];
      const k = py * W + px;
      if (z < depth[k]) {
        depth[k] = z;
        gxB[k] = w0 * ga[0] + w1 * gb[0] + w2 * gc[0];
        gyB[k] = w0 * ga[1] + w1 * gb[1] + w2 * gc[1];
      }
    }
  };
  for (let y = 0; y < GH - 1; y++) for (let x = 0; x < GW - 1; x++) {
    const i = y * GW + x;
    if (!(inside[i] | inside[i + 1] | inside[i + GW] | inside[i + GW + 1])) continue;
    tri(i, i + 1, i + GW, [x, y], [x + 1, y], [x, y + 1]);
    tri(i + 1, i + GW + 1, i + GW, [x + 1, y], [x + 1, y + 1], [x, y + 1]);
  }

  const sample = (arr, x, y) => {
    x = Math.min(GW - 1.001, Math.max(0, x)); y = Math.min(GH - 1.001, Math.max(0, y));
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * GW + x0;
    return arr[i] * (1 - fx) * (1 - fy) + arr[i + 1] * fx * (1 - fy) + arr[i + GW] * (1 - fx) * fy + arr[i + GW + 1] * fx * fy;
  };
  return { W, H, depth, gxB, gyB, elev, inside, GW, GH, sample, project, zs, cam, f, r, u, C };
}
