// Offline preview of the painter: node scripts/propostes/pastel/harness.mjs out.png [k rx ry rw rh] [--gbuf]
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'node:fs';
import path from 'node:path';
import { PUB } from './lib.mjs';
const P = await import(path.join(PUB, 'propostes/pastel/paint.js'));
const args = process.argv.slice(2);
const out = args[0];
const gb = args.includes('--gbuf');
const nums = args.slice(1).filter((a) => !a.startsWith('--')).map(Number);
async function rgba(file) {
  const img = await loadImage(fs.readFileSync(file));
  const cv = createCanvas(img.width, img.height); const ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, img.width, img.height).data;
}
const D = path.join(PUB, 'propostes/pastel/data');
const world = P.createWorld({ height: await rgba(path.join(D, 'height.webp')), ground: await rgba(path.join(D, 'ground.webp')),
  rivers: JSON.parse(fs.readFileSync(path.join(D, 'rivers.json'))), places: JSON.parse(fs.readFileSync(path.join(PUB, 'data/places.geojson'))).features });
const [k = 0, rx = 0, ry = 0, rw = P.SHEET_W, rh = P.SHEET_H] = nums;
let px;
console.time('paint');
if (gb) {
  const { GX, GY } = P.groundBuffer(world, k, rx, ry, rw, rh);
  px = new Uint8ClampedArray(rw * rh * 4);
  for (let i = 0; i < rw * rh; i++) {
    if (GX[i] !== GX[i]) { px[i * 4] = 170; px[i * 4 + 1] = 200; px[i * 4 + 2] = 240; px[i * 4 + 3] = 255; continue; }
    const a = world.attr(GX[i], GY[i]);
    const pal = [[0, 0, 0], [140, 200, 90], [30, 85, 70], [190, 170, 150], [200, 70, 60], [40, 90, 200], [190, 200, 120], [230, 200, 100], [250, 240, 250]][a.cls];
    const l = 0.35 + 0.65 * a.lit; const f = a.out > 0.5 ? 0.4 : 1;
    px[i * 4] = pal[0] * l * f; px[i * 4 + 1] = pal[1] * l * f; px[i * 4 + 2] = pal[2] * l * f; px[i * 4 + 3] = 255;
  }
} else {
  const T = P.makeTooth();
  px = P.paintRegion(world, T, k, rx, ry, rw, rh);
}
console.timeEnd('paint'); console.log('cpu ms', Math.round(process.cpuUsage().user / 1000));
const cv = createCanvas(rw, rh); const ctx = cv.getContext('2d');
const id = ctx.createImageData(rw, rh); id.data.set(px); ctx.putImageData(id, 0, 0);
if (k === 0 && rx === 0) {
  ctx.fillStyle = '#c00'; ctx.font = '14px sans-serif';
  for (const p of world.places) if (p.pri >= 2) { ctx.fillRect(p.x - 2, p.y - 2, 4, 4); ctx.fillText(p.name, p.x + 4, p.y - 4); }
}
fs.writeFileSync(out, cv.toBuffer('image/png'));
