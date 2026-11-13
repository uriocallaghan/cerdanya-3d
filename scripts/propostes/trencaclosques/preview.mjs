import { createCanvas } from '@napi-rs/canvas';
import fs from 'fs';
import { loadTerrain, sampler, lngLatToGrid, GW, MPP } from './terrain.mjs';
import { makeCamera, raymarch, project, W, H } from './camera.mjs';
const opts = JSON.parse(process.argv[3] || '{}');
const t0 = Date.now();
const ter = await loadTerrain(); const S = sampler(ter);
const cam = makeCamera(opts); const G = raymarch(cam, S);
console.log('march', Date.now() - t0);
const c = createCanvas(W, H), g = c.getContext('2d'), id = g.createImageData(W, H), d = id.data;
for (let i = 0; i < W * H; i++) {
  if (!G.T[i]) { d[i*4]=120;d[i*4+1]=170;d[i*4+2]=230;d[i*4+3]=255; continue; }
  const x = G.GX[i], y = G.GY[i];
  const ex = (S(x + 1, y) - S(x - 1, y)) / (2 * MPP), ey = (S(x, y + 1) - S(x, y - 1)) / (2 * MPP);
  const l = Math.max(0, (-ex * -0.6 + -ey * 0.5 + 0.6) / Math.hypot(ex, ey, 1) / 1.0);
  const xi = Math.round(x), yi = Math.round(y); const ins = xi >= 0 && yi >= 0 && xi < 1280 && yi < 1024 && ter.inside[yi * GW + xi];
  const fog = Math.min(1, G.T[i] / (cam.L * 3));
  const base = ins ? [120, 190, 90] : [150, 150, 160];
  for (let k = 0; k < 3; k++) d[i*4+k] = base[k] * (0.35 + 0.8 * l) * (1 - fog * 0.5) + 200 * fog * 0.5;
  d[i*4+3]=255;
}
g.putImageData(id, 0, 0);
const P = JSON.parse(fs.readFileSync('public/data/places.geojson'));
g.font = '20px sans-serif'; g.fillStyle = '#c00';
for (const f of P.features) { const p = f.properties; if (p.priority < 2) continue; const [gx, gy] = lngLatToGrid(...f.geometry.coordinates);
  const [sx, sy] = project(cam, gx, gy, S(gx, gy)); g.fillRect(sx - 3, sy - 3, 6, 6); if (p.priority >= 3) g.fillText(p.name, sx + 5, sy); }
fs.writeFileSync(process.argv[2], c.toBuffer('image/png'));
