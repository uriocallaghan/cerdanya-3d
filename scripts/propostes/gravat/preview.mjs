// Quick composition preview: shaded raycast + projected places.
import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
import { loadTerrain, makeSampler, makeCamera, raycast, lngLatToWorld } from './terrain.mjs';
import { places } from './data.mjs';
import { VIEW } from './view.mjs';

const out = process.argv[2];
const over = process.argv[3] ? JSON.parse(process.argv[3]) : {};
const T = await loadTerrain();
const height = makeSampler(T);
const W = 600, H = 900;
const cam = makeCamera(T, height, { ...VIEW, ...over, W, H });
const g = raycast(cam, height);
const cv = createCanvas(W, H), ctx = cv.getContext('2d');
const im = ctx.createImageData(W, H);
const L = [0.45, -0.55, 0.7]; const ln = Math.hypot(...L); L[0] /= ln; L[1] /= ln; L[2] /= ln;
for (let i = 0; i < W * H; i++) {
  let r, gg, b;
  if (g.dist[i] === 0) { r = 170; gg = 200; b = 240; }
  else {
    const X = g.wx[i], Y = g.wy[i], e = 30;
    const hx = (height(X + e, Y) - height(X - e, Y)) / (2 * e) * cam.veAt(g.dist[i]), hy = (height(X, Y - e) - height(X, Y + e)) / (2 * e) * cam.veAt(g.dist[i]);
    let nx = -hx, ny = -hy, nz = 1; const nn = Math.hypot(nx, ny, nz); nx /= nn; ny /= nn; nz /= nn;
    const sh = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
    const fog = Math.min(1, g.dist[i] / 45000);
    const z = g.wz[i];
    let base = z > 2500 ? [240, 240, 240] : z > 2100 ? [150, 140, 120] : [110, 160, 80];
    r = base[0] * (0.35 + 0.65 * sh); gg = base[1] * (0.35 + 0.65 * sh); b = base[2] * (0.35 + 0.65 * sh);
    r = r * (1 - fog) + 200 * fog; gg = gg * (1 - fog) + 215 * fog; b = b * (1 - fog) + 235 * fog;
  }
  im.data[i * 4] = r; im.data[i * 4 + 1] = gg; im.data[i * 4 + 2] = b; im.data[i * 4 + 3] = 255;
}
ctx.putImageData(im, 0, 0);
ctx.font = '11px sans-serif';
for (const f of places()) {
  const p = f.properties; if (p.priority < 2) continue;
  const [X, Y] = lngLatToWorld(T, ...f.geometry.coordinates);
  const z = height(X, Y);
  const [sx, sy, d] = cam.project(X, Y, z);
  if (sx < 0 || sx > W || sy < 0 || sy > H) continue;
  const vis = Math.abs(g.dist[(Math.round(sy) * W + Math.round(sx))] - d) < d * 0.08;
  ctx.fillStyle = vis ? '#c00' : '#888';
  ctx.fillRect(sx - 2, sy - 2, 4, 4);
  ctx.fillText(p.name, sx + 3, sy - 3);
}
fs.writeFileSync(out, cv.toBuffer('image/png'));
console.log('eye', cam.eye.toFixed(0), 'ground', cam.ground.toFixed(0));
