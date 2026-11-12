// Elevation tiles for colouring and shading by height, cut just inside the
// territory's outline. Run after `bake-map.mjs`; needs `cwebp` on the PATH.
//
// The terrain's own tiles keep six pixels of relief beyond the outline, so
// the fall to sea level -- the wall around the territory -- lands outside
// the photography. Colouring or shading those pixels paints the wall in
// streaks. Shading also reads each slope from the neighbouring pixels, so
// even a fall right at the outline would shade the first pixels outside it.
// These tiles fall to 0 m ERODE pixels inside the outline instead, so the
// colour, the shading and the fall that causes it all stay on the
// territory, and the wall keeps the one colour the map gives it.
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createCanvas, loadImage, ImageData } from '@napi-rs/canvas';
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
  scratch = 'work/bake/relief';
const ERODE = 3;
/** Pixels whose whole neighbourhood of radius `r` is inside. Beyond the
 * tile's own edge the neighbourhood is taken as inside, so tiles never cut
 * their own borders. */
const erode = (inside, r) => {
  const out = new Uint8Array(256 * 256);
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 256; x++) {
      let keep = inside[y * 256 + x];
      for (let dy = -r; keep && dy <= r; dy++)
        for (let dx = -r; keep && dx <= r; dx++) {
          const nx = x + dx,
            ny = y + dy;
          if (nx < 0 || ny < 0 || nx > 255 || ny > 255) continue;
          if (dx * dx + dy * dy <= r * r && !inside[ny * 256 + nx]) keep = 0;
        }
      out[y * 256 + x] = keep;
    }
  return out;
};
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
      const original = ctx.getImageData(0, 0, 256, 256),
        alpha = mc.getImageData(0, 0, 256, 256).data,
        inside = new Uint8Array(256 * 256);
      for (let i = 0; i < inside.length; i++) inside[i] = alpha[i * 4 + 3] >= 128 ? 1 : 0;
      for (const [name, keep] of [['inset', erode(inside, ERODE)]]) {
        const pixels = new Uint8ClampedArray(original.data);
        for (let i = 0; i < keep.length; i++)
          if (!keep[i]) {
            // Terrarium: (R * 256 + G + B / 256) - 32768 = 0 m.
            pixels[i * 4] = 128;
            pixels[i * 4 + 1] = 0;
            pixels[i * 4 + 2] = 0;
            pixels[i * 4 + 3] = 255;
          }
        ctx.putImageData(new ImageData(pixels, 256, 256), 0, 0);
        const png = path.join(scratch, `${name}-${z}-${x}-${y}.png`),
          out = path.join('public/tiles/v2', name, z, x, `${y}.webp`);
        await fs.writeFile(png, await canvas.encode('png'));
        await fs.mkdir(path.dirname(out), { recursive: true });
        await run('cwebp', ['-quiet', '-lossless', '-exact', '-z', '9', png, '-o', out]);
      }
      count++;
    }
  }
}
console.log(`${count} tiles in public/tiles/v2/inset`);
