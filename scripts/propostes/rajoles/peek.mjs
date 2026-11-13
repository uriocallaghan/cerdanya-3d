import { dem, mosaic } from './load.mjs';
import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
const OUT = process.argv[2];
const d = await dem('dem'), ins = await dem('inset');
let mn = 1e9, mx = -1e9; for (const v of d.h) if (v > 0) { mn = Math.min(mn, v); mx = Math.max(mx, v); }
console.log(d.W, d.H, mn, mx);
const c = createCanvas(d.W, d.H), g = c.getContext('2d'), im = g.createImageData(d.W, d.H);
for (let y = 1; y < d.H - 1; y++) for (let x = 1; x < d.W - 1; x++) {
  const i = y * d.W + x; const dx = d.h[i + 1] - d.h[i - 1], dy = d.h[i + d.W] - d.h[i - d.W];
  const sh = Math.max(0, Math.min(1, 0.6 + (-dx - dy) / 200));
  const e = (d.h[i] - 900) / 2100;
  im.data[i * 4] = 255 * sh * (0.4 + e * 0.6); im.data[i * 4 + 1] = 255 * sh * 0.8; im.data[i * 4 + 2] = ins.h[i] > 0 ? 255 * sh * 0.5 : 255; im.data[i * 4 + 3] = 255;
}
g.putImageData(im, 0, 0); fs.writeFileSync(OUT + '/hill.png', await c.encode('png'));
const ph = await mosaic('imagery', 11);
const c2 = createCanvas(ph.W, ph.H); const im2 = c2.getContext('2d').createImageData(ph.W, ph.H); im2.data.set(ph.data); c2.getContext('2d').putImageData(im2, 0, 0);
fs.writeFileSync(OUT + '/ortho.png', await c2.encode('png'));
