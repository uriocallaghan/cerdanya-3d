// Elevation tiles for colouring and shading by height, cut exactly at the
// territory's outline. Run after `bake-map.mjs`; needs `cwebp` on the PATH.
//
// The terrain's own tiles keep six pixels of relief beyond the outline, so
// the fall to sea level -- the wall around the territory -- lands outside
// the photography and shows only the plain ground colour. Colouring or
// shading those six pixels paints that wall in streaks; these tiles drop to
// 0 m right at the outline instead, so the wall takes neither. What remains
// is a fine rim along the edge, where the shading meets the fall.
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createCanvas, loadImage } from '@napi-rs/canvas';
const run = promisify(execFile);
const data = JSON.parse(
  await fs.readFile('public/data/municipalities.geojson', 'utf8'),
);
const mercator = ([lng, lat]) => [
  (lng + 180) / 360,
  0.5 -
    Math.log(
      (1 + Math.sin((lat * Math.PI) / 180)) /
        (1 - Math.sin((lat * Math.PI) / 180)),
    ) /
      (4 * Math.PI),
];
const polygons = data.features
  .flatMap((f) =>
    f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates,
  )
  .map((p) => p.map((r) => r.map(mercator)));
const source = 'public/tiles/v2/dem',
  target = 'public/tiles/v2/relief',
  scratch = 'work/bake/relief';
await fs.mkdir(scratch, { recursive: true });
let count = 0;
for (const z of await fs.readdir(source)) {
  for (const x of await fs.readdir(path.join(source, z))) {
    for (const file of await fs.readdir(path.join(source, z, x))) {
      const y = Number(file.replace('.webp', '')),
        n = 2 ** Number(z),
        scale = n * 256,
        x0 = Number(x) / n,
        y0 = y / n;
      const image = await loadImage(await fs.readFile(path.join(source, z, x, file)));
      const canvas = createCanvas(256, 256),
        ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const mask = createCanvas(256, 256),
        mc = mask.getContext('2d');
      mc.fillStyle = '#000';
      for (const polygon of polygons) {
        mc.beginPath();
        for (const ring of polygon)
          ring.forEach(([px, py], i) => {
            const tx = (px - x0) * scale,
              ty = (py - y0) * scale;
            if (i) mc.lineTo(tx, ty);
            else mc.moveTo(tx, ty);
          });
        mc.closePath();
        mc.fill('evenodd');
      }
      const pixels = ctx.getImageData(0, 0, 256, 256),
        inside = mc.getImageData(0, 0, 256, 256).data;
      for (let i = 0; i < inside.length; i += 4)
        if (inside[i + 3] < 128) {
          // Terrarium: (R * 256 + G + B / 256) - 32768 = 0 m.
          pixels.data[i] = 128;
          pixels.data[i + 1] = 0;
          pixels.data[i + 2] = 0;
          pixels.data[i + 3] = 255;
        }
      ctx.putImageData(pixels, 0, 0);
      const png = path.join(scratch, `${z}-${x}-${y}.png`),
        out = path.join(target, z, x, `${y}.webp`);
      await fs.writeFile(png, await canvas.encode('png'));
      await fs.mkdir(path.dirname(out), { recursive: true });
      await run('cwebp', ['-quiet', '-lossless', '-exact', '-z', '9', png, '-o', out]);
      count++;
    }
  }
}
console.log(`${count} relief tiles in ${target}`);
