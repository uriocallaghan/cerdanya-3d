// Debug only: draws a baked mesh from above (class colour × a simple light) so the facets can be judged by eye.
// usage: node scripts/propostes/origami/preview.mjs <outDir> [s|m|l]
import sharp from 'sharp';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { OUT, KM_PER_PX } from './mosaic.mjs';
const dir = process.argv[2], lv = process.argv[3] ?? 's';
const buf = readFileSync(path.join(OUT, `mesh-${lv}.bin`)), ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), dv = new DataView(ab);
const nV = dv.getUint32(4, true), nT = dv.getUint32(8, true), tOff = dv.getUint32(12, true);
const v = new Uint16Array(ab, 16, nV * 3), tri = new Uint16Array(ab, tOff, nT * 3), at = new Uint8Array(ab, tOff + nT * 6, nT * 6);
const pal = [[214, 222, 120], [160, 208, 100], [44, 106, 80], [184, 178, 204], [255, 255, 255], [70, 130, 220]];
const S = 2; let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${880 * S}" height="${700 * S}" viewBox="240 110 880 700"><rect x="0" y="0" width="1300" height="1100" fill="#dfe8f2"/>`;
const L = [-0.5, -0.6, 0.62];
for (let t = 0; t < nT; t++) {
  const [a, b, c] = [tri[t * 3], tri[t * 3 + 1], tri[t * 3 + 2]];
  const P = [a, b, c].map((i) => [v[i * 3], v[i * 3 + 1], (v[i * 3 + 2] / 10000) * 2 / KM_PER_PX]);
  const ux = P[1][0] - P[0][0], uy = P[1][1] - P[0][1], uz = P[1][2] - P[0][2], wx = P[2][0] - P[0][0], wy = P[2][1] - P[0][1], wz = P[2][2] - P[0][2];
  let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
  const l = Math.hypot(nx, ny, nz), d = Math.max(0, (nx * L[0] + ny * L[1] + nz * L[2]) / l), k = 0.45 + 0.75 * d;
  const col = pal[at[t * 6]].map((x) => Math.min(255, Math.round(x * k)));
  svg += `<polygon points="${P.map((p) => p[0] + ',' + p[1]).join(' ')}" fill="rgb(${col})" stroke="rgb(${col})" stroke-width="0.15"/>`;
}
svg += '</svg>';
await sharp(Buffer.from(svg)).png().toFile(path.join(dir, `tin-${lv}.png`));
console.log(nV, nT);
