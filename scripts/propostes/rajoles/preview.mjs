import { loadWorld, makeCamera, render, heightAt, project, MPP } from './gbuf.mjs';
import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
const [dir, json, out] = process.argv.slice(2);
const P = JSON.parse(json); const world = loadWorld(dir);
const GW = P.gw || 256, GH = Math.round(GW / P.aspect);
const cam = makeCamera(world, P); const g = render(world, cam, GW, GH);
const c = createCanvas(GW, GH), ctx = c.getContext('2d'), im = ctx.createImageData(GW, GH);
const pal = [[200, 200, 220], [170, 210, 100], [30, 90, 70], [160, 140, 130], [30, 60, 200], [220, 80, 40]];
for (let i = 0; i < GW * GH; i++) {
  let col = [150, 190, 240];
  if (g.T[i] > 0) { const x = g.WX[i], y = g.WY[i]; const xi = Math.round(x), yi = Math.round(y), k = yi * world.W + xi; const nx = heightAt(world, x - 1, y, P.ex) - heightAt(world, x + 1, y, P.ex), ny = heightAt(world, x, y - 1, P.ex) - heightAt(world, x, y + 1, P.ex); const sh = Math.max(0.3, Math.min(1.3, 0.85 + (nx * 0.6 + ny * -0.3) * 0.5)); const p = pal[world.cls[k] || 0]; const fog = Math.min(1, g.T[i] / 1500); col = p.map((v, j) => v * sh * (1 - fog * 0.6) + [190, 210, 240][j] * fog * 0.6); }
  im.data[i * 4] = col[0]; im.data[i * 4 + 1] = col[1]; im.data[i * 4 + 2] = col[2]; im.data[i * 4 + 3] = 255;
}
ctx.putImageData(im, 0, 0);
const pl = JSON.parse(fs.readFileSync(new URL('../../../public/data/places.geojson', import.meta.url))).features.filter(f => f.properties.priority >= 2);
ctx.fillStyle = '#000'; ctx.font = '9px sans-serif';
const { ll2px } = await import('./load.mjs');
for (const f of pl) { const [x, y] = ll2px(...f.geometry.coordinates); const X = x + world.PAD, Y = y + world.PAD; const s = project(cam, X, Y, heightAt(world, X, Y, P.ex)); ctx.fillRect(s[0] * GW - 1, s[1] * GH - 1, 3, 3); if (f.properties.priority >= 2) ctx.fillText(f.properties.name.slice(0, 10), s[0] * GW + 2, s[1] * GH); }
fs.writeFileSync(out, await c.encode('png'));
