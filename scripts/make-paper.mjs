// The paper grain laid over the painted looks: a tileable 256 px texture of
// fine tooth and soft watercolour mottling, near white so that, multiplied
// over the map, it only darkens where the paper would.
import fs from 'node:fs/promises';
import { createCanvas } from '@napi-rs/canvas';
const N = 256;
let seed = 7;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
/** Tileable value noise: a lattice that wraps at the tile's edge. */
const lattice = (cells) => {
  const g = Array.from({ length: cells * cells }, random);
  return (x, y) => {
    const fx = (x / N) * cells,
      fy = (y / N) * cells;
    const x0 = Math.floor(fx),
      y0 = Math.floor(fy);
    const tx = fx - x0,
      ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx),
      sy = ty * ty * (3 - 2 * ty);
    const at = (i, j) => g[((j % cells) * cells + (i % cells)) % g.length];
    const a = at(x0, y0),
      b = at(x0 + 1, y0),
      c = at(x0, y0 + 1),
      d = at(x0 + 1, y0 + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
};
const mottle = lattice(4),
  wash = lattice(8),
  tooth = lattice(64);
const canvas = createCanvas(N, N),
  ctx = canvas.getContext('2d'),
  image = ctx.createImageData(N, N);
for (let y = 0; y < N; y++)
  for (let x = 0; x < N; x++) {
    const blotch = mottle(x, y) * 0.6 + wash(x, y) * 0.4;
    const grain = tooth(x, y) * 0.5 + random() * 0.5;
    // 255 is untouched paper; the darkest tooth stays above 200.
    const v = 255 - 22 * Math.pow(blotch, 1.6) - 26 * Math.pow(grain, 2.2);
    const i = (y * N + x) * 4;
    image.data[i] = v;
    image.data[i + 1] = v - 1;
    image.data[i + 2] = v - 4;
    image.data[i + 3] = 255;
  }
ctx.putImageData(image, 0, 0);
await fs.writeFile('public/paper.webp', await canvas.encode('webp', 82));
console.log('public/paper.webp');
