import { loadGrid, toPx, toLngLat, W, H, sample } from './dem.mjs';
import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
const root = process.cwd();
const g = await loadGrid(root);
const c = createCanvas(W, H), ctx = c.getContext('2d'); const im = ctx.createImageData(W, H);
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
  const e = g[y * W + x]; const i = (y * W + x) * 4;
  if (e <= 1) { im.data[i + 3] = 255; im.data[i]=im.data[i+1]=im.data[i+2]=40; continue; }
  const dx = g[y * W + x + 1] - g[y * W + x - 1], dy = g[(y + 1) * W + x] - g[(y - 1) * W + x];
  const sh = Math.max(0, Math.min(1, 0.6 + (-dx - dy) / 300));
  const t = (e - 950) / 2000;
  im.data[i] = (80 + 175 * t) * sh; im.data[i + 1] = (150 + 80 * t) * sh; im.data[i + 2] = (80 + 150 * t) * sh; im.data[i + 3] = 255;
}
ctx.putImageData(im, 0, 0);
const peaks = { Carlit: [1.931, 42.571], Puigmal: [2.117, 42.383], TosaAlp: [1.886, 42.322], Vulturo: [1.66, 42.28], TossaPlana: [1.67, 42.5], PuigPedros: [1.78, 42.52], Moixero:[1.80,42.30], CanalBaridana:[1.70,42.28], Campcardos:[1.75,42.52], Cambradase:[2.03,42.52], Peric:[2.035,42.54],Comabona:[1.72,42.29]};
for (const [n, [lng, lat]] of Object.entries(peaks)) {
  const [px, py] = toPx(lng, lat); let best = -1, bx = 0, by = 0;
  for (let dy = -40; dy <= 40; dy++) for (let dx = -40; dx <= 40; dx++) { const x = Math.round(px + dx), y = Math.round(py + dy); if (x < 0 || y < 0 || x >= W || y >= H) continue; if (g[y * W + x] > best) { best = g[y * W + x]; bx = x; by = y; } }
  console.log(n, best.toFixed(0), toLngLat(bx, by).map(v => v.toFixed(4)).join(','));
  ctx.fillStyle = 'red'; ctx.fillRect(bx - 3, by - 3, 6, 6); ctx.font = '14px sans-serif'; ctx.fillText(n, bx + 5, by);
}
const pl = JSON.parse(fs.readFileSync('public/data/places.geojson'));
for (const f of pl.features) { if (f.properties.priority < 2) continue; const [x, y] = toPx(...f.geometry.coordinates); ctx.fillStyle = 'yellow'; ctx.fillRect(x - 2, y - 2, 4, 4); ctx.fillStyle='white'; ctx.font = '11px sans-serif'; ctx.fillText(f.properties.name, x + 4, y + 3); }
// lat/lng grid
ctx.strokeStyle='rgba(255,255,255,.3)';
for (let lng=1.55;lng<2.2;lng+=0.05){const [x]=toPx(lng,42.4);ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();ctx.fillText(lng.toFixed(2),x+2,12)}
for (let lat=42.25;lat<2.7+42;lat+=0.05){const [,y]=toPx(1.8,lat);ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();ctx.fillText(lat.toFixed(2),2,y-2)}
fs.writeFileSync(process.argv[2], c.toBuffer('image/png'));
