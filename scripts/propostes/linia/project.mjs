// Stage B — oblique bird's-eye projection. A vertical shear: every source column
// stays a screen column; each cell moves up the page by its elevation.
//   X = gx,   Y = gy·K − (h − H0)·E + TOP
// Painted back (north) to front (south) per column, so near slopes hide far ones.
import { GW, GH } from './source.mjs';
import { sampleBil } from './lib.mjs';

export const K = 0.62, E = 0.112, H0 = 1000, TOP = 240;

export function project(hG) {
  let minBottom = 1e9;
  for (let x = 0; x < GW; x++) minBottom = Math.min(minBottom, (GH - 1) * K - (hG[(GH - 1) * GW + x] - H0) * E + TOP);
  const SH = Math.floor(minBottom) - 1, SW = GW;
  const src = new Float32Array(SW * SH).fill(-1);
  const ys = new Float32Array(GH);
  for (let x = 0; x < GW; x++) {
    for (let r = 0; r < GH; r++) ys[r] = r * K - (hG[r * GW + x] - H0) * E + TOP;
    for (let r = 0; r < GH - 1; r++) {
      const y0 = ys[r], y1 = ys[r + 1]; if (y1 <= y0) continue;
      let py = Math.max(0, Math.ceil(y0 - 0.5)); const pe = Math.min(SH - 1, Math.ceil(y1 - 0.5) - 1), inv = 1 / (y1 - y0);
      for (; py <= pe; py++) src[py * SW + x] = r + (py + 0.5 - y0) * inv;
    }
  }
  const Y = (gx, gy) => gy * K - (sampleBil(hG, GW, GH, gx, gy) - H0) * E + TOP;
  // is the ground point (gx,gy) visible (not hidden behind nearer relief)?
  const visible = (gx, gy, tol = 3) => { const y = Math.round(Y(gx, gy) - 0.5), x = Math.round(gx - 0.5); if (x < 0 || x >= SW || y < 0 || y >= SH) return false; const s = src[y * SW + x]; return s >= 0 && Math.abs(s - gy) < tol; };
  return { SW, SH, src, Y, visible };
}

// pull a source-space Uint8 map through the projection (nearest)
export function toScreen(P, map, skyVal = 0) {
  const { SW, SH, src } = P, out = new Uint8Array(SW * SH);
  for (let i = 0; i < SW * SH; i++) { const s = src[i]; out[i] = s < 0 ? skyVal : map[Math.min(GH - 1, Math.round(s)) * GW + (i % SW)]; }
  return out;
}
