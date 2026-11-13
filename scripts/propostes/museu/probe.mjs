import { dem, mosaic, ll2px, W, H, savePNG } from './load.mjs';
const S = process.argv[2];
const h = await dem('dem'), ins = await dem('inset');
let minx = 1e9, maxx = 0, miny = 1e9, maxy = 0, mn = 1e9, mx = 0;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = ins[y * W + x]; if (v > 0) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); mn = Math.min(mn, v); mx = Math.max(mx, v); } }
console.log('inset bbox', minx, maxx, miny, maxy, 'elev', mn, mx);
console.log('bounds px', ll2px(1.55, 42.65), ll2px(2.19, 42.25));
const im = await mosaic('imagery', 12, 2);
savePNG(S + '/ortho12.png', W * 2, H * 2, (d) => d.set(im.data));
savePNG(S + '/dem.png', W, H, (d) => { for (let i = 0; i < W * H; i++) { const v = h[i] ? (h[i] - 900) / 2100 * 255 : 0; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; if (ins[i] > 0) d[i * 4] = Math.min(255, v + 40); } });
