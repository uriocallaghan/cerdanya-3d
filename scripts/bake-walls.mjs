// The terrain's elevation tiles, rebuilt so the floating territory has clean
// sides and a flat bottom. Run after `bake-map.mjs` and before
// `bake-relief.mjs`; needs `cwebp` on the PATH. Writes to /tiles/v3: the
// v2 relief stays as it was for the proposals under /propostes/.
//
// MapLibre draws the territory's sides from the terrain mesh, but colours
// them from the `edge` source pixel by pixel. When the relief fell straight
// from the rim to sea level, the mesh triangles of the wall straddled the
// last coloured pixel at random heights, and the sides hung from the rim in
// ragged spikes. The anti-aliased outline also mixed the bytes of real
// heights with sea level, which spiked the rim itself.
//
// Here the outline is hard, a narrow apron beyond it continues the rim's own
// height (never the mountains outside), a thin foot one metre above the
// floor keeps every wall triangle coloured all the way down, and everything
// else lies flat at FLOOR, where the `edge` ramp turns clear. Coarser tiles
// keep any pixel whose block holds wall or ground, so the colour never
// shrinks inside the mesh as the map zooms out.
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createCanvas, loadImage, ImageData } from '@napi-rs/canvas';
const run = promisify(execFile);

/** Must match `FLOOR` in lib/looks.ts. */
const FLOOR = 700;
/** Pixels at z11 beyond the outline that keep the rim's height. */
const APRON = 3;
/** Pixels at z11 beyond the apron that stand just above the floor. */
const FOOT = 2;
const TOP = 11;

const data = JSON.parse(await fs.readFile('public/data/municipalities.geojson', 'utf8'));
const mercator = ([lng, lat]) => [
  (lng + 180) / 360,
  0.5 -
    Math.log((1 + Math.sin((lat * Math.PI) / 180)) / (1 - Math.sin((lat * Math.PI) / 180))) /
      (4 * Math.PI),
];
const polygons = data.features
  .flatMap((f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates))
  .map((p) => p.map((r) => r.map(mercator)));
const WEST = 1.55,
  SOUTH = 42.25,
  EAST = 2.19,
  NORTH = 42.65;
const bounds = (z) => {
  const n = 2 ** z,
    a = mercator([WEST, NORTH]),
    b = mercator([EAST, SOUTH]);
  return [Math.floor(a[0] * n), Math.floor(a[1] * n), Math.floor(b[0] * n), Math.floor(b[1] * n)];
};

// The raw z12 relief, averaged down to z11: the level the mesh reads.
const b12 = bounds(12);
const ox = Math.floor(b12[0] / 2),
  oy = Math.floor(b12[1] / 2);
const W = (Math.floor(b12[2] / 2) - ox + 1) * 256,
  H = (Math.floor(b12[3] / 2) - oy + 1) * 256;
const fine = new Float32Array(W * 2 * H * 2).fill(NaN);
for (let x = b12[0]; x <= b12[2]; x++)
  for (let y = b12[1]; y <= b12[3]; y++) {
    let image;
    try {
      image = await loadImage(await fs.readFile(`work/upstream/dem/12/${x}/${y}`));
    } catch {
      continue;
    }
    const c = createCanvas(256, 256),
      ctx = c.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const d = ctx.getImageData(0, 0, 256, 256).data;
    const fx = (x - ox * 2) * 256,
      fy = (y - oy * 2) * 256;
    for (let j = 0; j < 256; j++)
      for (let i = 0; i < 256; i++) {
        const k = (j * 256 + i) * 4;
        fine[(fy + j) * W * 2 + fx + i] = d[k] * 256 + d[k + 1] + d[k + 2] / 256 - 32768;
      }
  }
const height = new Float32Array(W * H);
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
    let sum = 0,
      n = 0;
    for (let dy = 0; dy < 2; dy++)
      for (let dx = 0; dx < 2; dx++) {
        const v = fine[(y * 2 + dy) * W * 2 + x * 2 + dx];
        if (!Number.isNaN(v)) (sum += v), n++;
      }
    height[y * W + x] = n ? sum / n : NaN;
  }

// A hard outline at z11.
const maskCanvas = createCanvas(W, H),
  mc = maskCanvas.getContext('2d');
mc.fillStyle = '#000';
for (const polygon of polygons) {
  mc.beginPath();
  for (const ring of polygon)
    ring.forEach(([px, py], i) => {
      const tx = px * 2 ** TOP * 256 - ox * 256,
        ty = py * 2 ** TOP * 256 - oy * 256;
      if (i) mc.lineTo(tx, ty);
      else mc.moveTo(tx, ty);
    });
  mc.closePath();
  mc.fill('evenodd');
}
const alpha = mc.getImageData(0, 0, W, H).data;
const out = new Float32Array(W * H).fill(FLOOR);
const filled = new Uint8Array(W * H);
let lowest = Infinity;
for (let i = 0; i < W * H; i++)
  if (alpha[i * 4 + 3] >= 128) {
    if (Number.isNaN(height[i])) throw Error(`no relief inside the outline at pixel ${i}`);
    out[i] = height[i];
    filled[i] = 1;
    lowest = Math.min(lowest, height[i]);
  }
if (lowest < FLOOR + 100) throw Error(`the valley reaches ${lowest} m, too near FLOOR ${FLOOR}`);
console.log(`lowest ground ${Math.round(lowest)} m, floor ${FLOOR} m`);

// The apron, one ring at a time, each pixel the mean of the rim beside it.
for (let ring = 0; ring < APRON; ring++) {
  const next = [];
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (filled[i]) continue;
      let sum = 0,
        n = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const j = i + dy * W + dx;
          if (filled[j]) (sum += out[j]), n++;
        }
      if (n) next.push([i, sum / n]);
    }
  for (const [i, v] of next) (out[i] = v), (filled[i] = 1);
}
// The foot: a round brush of FOOT pixels around the wall.
const solid = filled.slice();
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (solid[i]) continue;
    let near = false;
    for (let dy = -FOOT; !near && dy <= FOOT; dy++)
      for (let dx = -FOOT; !near && dx <= FOOT; dx++) {
        const nx = x + dx,
          ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        if (dx * dx + dy * dy <= FOOT * FOOT + 1 && solid[ny * W + nx]) near = true;
      }
    if (near) (out[i] = FLOOR + 1), (filled[i] = 1);
  }

const scratch = 'work/bake/walls';
await fs.rm(scratch, { recursive: true, force: true });
await fs.mkdir(scratch, { recursive: true });
let count = 0;
for (let z = TOP; z >= 0; z--) {
  const f = 2 ** (TOP - z),
    b = bounds(z);
  for (let tx = b[0]; tx <= b[2]; tx++)
    for (let ty = b[1]; ty <= b[3]; ty++) {
      const pixels = new Uint8ClampedArray(256 * 256 * 4);
      for (let py = 0; py < 256; py++)
        for (let px = 0; px < 256; px++) {
          // The block of z11 pixels under this one.
          const gx = (tx * 256 + px) * f - ox * 256,
            gy = (ty * 256 + py) * f - oy * 256;
          let sum = 0,
            n = 0;
          for (let dy = 0; dy < f; dy++)
            for (let dx = 0; dx < f; dx++) {
              const x = gx + dx,
                y = gy + dy;
              if (x < 0 || y < 0 || x >= W || y >= H) continue;
              const i = y * W + x;
              if (filled[i]) (sum += out[i]), n++;
            }
          const h = Math.round((n ? sum / n : FLOOR) + 32768),
            k = (py * 256 + px) * 4;
          pixels[k] = h >> 8;
          pixels[k + 1] = h & 255;
          pixels[k + 2] = 0;
          pixels[k + 3] = 255;
        }
      const canvas = createCanvas(256, 256);
      canvas.getContext('2d').putImageData(new ImageData(pixels, 256, 256), 0, 0);
      const png = path.join(scratch, `${z}-${tx}-${ty}.png`),
        file = path.join('public/tiles/v3/dem', String(z), String(tx), `${ty}.webp`);
      await fs.writeFile(png, await canvas.encode('png'));
      await fs.mkdir(path.dirname(file), { recursive: true });
      await run('cwebp', ['-quiet', '-lossless', '-exact', '-z', '9', png, '-o', file]);
      count++;
    }
}
console.log(`${count} tiles in public/tiles/v3/dem`);
