// dev: paint the miniature alone and save a flat preview (gold shown as yellow)
import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { terrain } from './cache.mjs';
import { loadPlaces } from './data.mjs';
import { paintMiniature } from './miniature.mjs';
import { rng } from './noise.mjs';
import { MINI_OPTS } from './config.mjs';
Math.random = rng(42);
const T = await terrain();
const t0 = Date.now();
const P = JSON.parse(process.argv[3] || '{}');
const o = { ...MINI_OPTS, view: { ...MINI_OPTS.view, ...P } };
const { L, anchors } = paintMiniature(T, loadPlaces(), o);
console.log('paint ms', Date.now() - t0);
const c = createCanvas(o.MW, o.MH), x = c.getContext('2d');
x.drawImage(L.cA, 0, 0);
const a = x.getImageData(0, 0, o.MW, o.MH), g = L.G.getImageData(0, 0, o.MW, o.MH).data, s = L.S.getImageData(0, 0, o.MW, o.MH).data;
for (let i = 0; i < a.data.length; i += 4) { const t = Math.max(g[i], s[i] * 0.8) / 255; a.data[i] = a.data[i] * (1 - t) + 236 * t; a.data[i + 1] = a.data[i + 1] * (1 - t) + 190 * t; a.data[i + 2] = a.data[i + 2] * (1 - t) + 80 * t; }
x.putImageData(a, 0, 0);
x.font = '13px sans-serif'; x.fillStyle = '#000';
for (const an of anchors) if (an.priority >= 2 && an.visible) x.fillText(an.name, an.X + 4, an.Y - 30);
fs.writeFileSync(process.argv[2], c.toBuffer('image/png'));
