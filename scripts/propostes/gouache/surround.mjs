#!/usr/bin/env node
// Gouache, the world around the valley: relief and a grisaille painting of it.
//
// The coloured painting (paint.mjs) only covers the Cerdanya. Around it the
// real mountains carry on, painted in greys, out to where the haze takes them.
// Each zoom level covers a wider box than the one above it, so the near ground
// is detailed and the far ground costs a handful of small tiles.
//
//   node scripts/propostes/gouache/surround.mjs
//
// Reads  Mapzen Terrain Tiles (terrarium, SRTM), cached in work/upstream/terrarium
// Writes public/propostes/gouache/dem/{z}/{x}/{y}.webp    relief, terrarium, z6–z12
//        public/propostes/gouache/grey/{z}/{x}/{y}.webp   grisaille, z6–z12
//        public/propostes/gouache/grey/index.js           which tiles exist
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { clamp, smooth, blur, noise } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CACHE = path.join(ROOT, 'work/upstream/terrarium');
const OUT = path.join(ROOT, 'public/propostes/gouache');
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

// west, south, east, north per zoom: the closer the level, the tighter the box
const BOXES = {
  12: [1.38, 42.14, 2.36, 42.76],
  11: [1.1, 41.95, 2.65, 42.95],
  10: [0.6, 41.6, 3.15, 43.25],
  9: [-0.6, 40.9, 4.4, 44.0],
  8: [-3.0, 39.6, 6.8, 45.2],
  7: [-8.5, 37.0, 12.5, 48.0],
  6: [-14, 33, 20, 51],
};
export const DEM_BOUNDS = BOXES[6];
const tx = (lng, z) => Math.floor(((lng + 180) / 360) * 2 ** z);
const ty = (lat, z) =>
  Math.floor(((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * 2 ** z);

async function terrarium(z, x, y) {
  const f = path.join(CACHE, String(z), String(x), `${y}.png`);
  if (!fs.existsSync(f)) {
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
    for (let k = 0; ; k++) {
      try {
        const r = await fetch(url, { headers: { 'user-agent': 'relief-baker' } });
        if (!r.ok) throw new Error(`${r.status} ${url}`);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
        break;
      } catch (e) {
        if (k > 3) throw e;
        await new Promise((s) => setTimeout(s, 500 * (k + 1)));
      }
    }
  }
  return f;
}

// Late-afternoon sun from the west-southwest, the same as the coloured painting.
const SUN_AZ = (252 * Math.PI) / 180,
  SUN_ALT = (36 * Math.PI) / 180;
const sun = [Math.sin(SUN_AZ) * Math.cos(SUN_ALT), -Math.cos(SUN_AZ) * Math.cos(SUN_ALT), Math.sin(SUN_ALT)];
const sdx = sun[0] / Math.hypot(sun[0], sun[1]),
  sdy = sun[1] / Math.hypot(sun[0], sun[1]);

// Grey gouache: five flat values from deep shade to sunlit snow.
// Kept light and close together: the colour is the picture, the greys only set the stage.
const TONES = [128, 150, 172, 194, 214, 232];
fs.rmSync(path.join(OUT, 'dem'), { recursive: true, force: true });
fs.rmSync(path.join(OUT, 'grey'), { recursive: true, force: true });
const have = [];
let demBytes = 0,
  greyBytes = 0;
for (const z of Object.keys(BOXES).map(Number).sort((a, b) => b - a)) {
  const [w, s, e, n] = BOXES[z];
  // one tile of margin all round, so light and shadows run on across tile edges
  const x0 = tx(w, z) - 1,
    x1 = tx(e, z) + 1,
    y0 = ty(n, z) - 1,
    y1 = ty(s, z) + 1,
    W = (x1 - x0 + 1) * 256,
    H = (y1 - y0 + 1) * 256,
    N = W * H;
  log(`z${z}: ${(x1 - x0 + 1) * (y1 - y0 + 1)} tiles`);
  const comps = [];
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++) comps.push({ input: await terrarium(z, x, y), left: (x - x0) * 256, top: (y - y0) * 256 });
  const raw = await sharp({ create: { width: W, height: H, channels: 3, background: '#000' } })
    .composite(comps)
    .removeAlpha()
    .raw()
    .toBuffer();
  const dem = new Float32Array(N),
    sea = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const h = raw[i * 3] * 256 + raw[i * 3 + 1] + raw[i * 3 + 2] / 256 - 32768;
    dem[i] = Math.max(0, h);
    if (h <= 0.5) sea[i] = 1;
  }

  // ── relief tiles (the sea is flat at 0 m; fractions dropped: they only cost bytes)
  const step = z >= 11 ? 1 : z >= 9 ? 2 : 4; // metres
  for (let x = x0 + 1; x < x1; x++)
    for (let y = y0 + 1; y < y1; y++) {
      const t = Buffer.alloc(256 * 256 * 3);
      for (let py = 0; py < 256; py++)
        for (let px = 0; px < 256; px++) {
          const i = ((y - y0) * 256 + py) * W + (x - x0) * 256 + px,
            h = Math.round(dem[i] / step) * step + 32768,
            o = (py * 256 + px) * 3;
          t[o] = h >> 8;
          t[o + 1] = h & 255;
        }
      const dir = path.join(OUT, 'dem', String(z), String(x));
      fs.mkdirSync(dir, { recursive: true });
      const buf = await sharp(t, { raw: { width: 256, height: 256, channels: 3 } }).webp({ lossless: true, effort: 6 }).toBuffer();
      fs.writeFileSync(path.join(dir, `${y}.webp`), buf);
      demBytes += buf.length;
    }

  // ── grisaille
  const lat = (w + e) / 2,
    m = (40075016.686 * Math.cos((((s + n) / 2) * Math.PI) / 180)) / (256 * 2 ** z); // metres per pixel
  // the further out, the more the relief is pushed, or the far ranges go flat
  const RELIEF = 1.4 * ((12 - z) * 0.3 + 1);
  const demS = blur(dem, W, H, z >= 11 ? 2 : 1); // broad forms near by: no gravelly texture
  const light = new Float32Array(N),
    slope = new Float32Array(N);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x,
        xl = Math.max(0, x - 1),
        xr = Math.min(W - 1, x + 1),
        yu = Math.max(0, y - 1),
        yd = Math.min(H - 1, y + 1);
      const gx = (demS[y * W + xr] - demS[y * W + xl]) / ((xr - xl) * m),
        gy = (demS[yd * W + x] - demS[yu * W + x]) / ((yd - yu) * m);
      const nx = -gx * RELIEF,
        ny = -gy * RELIEF,
        l = Math.hypot(nx, ny, 1);
      light[i] = Math.max(0, (nx * sun[0] + ny * sun[1] + sun[2]) / l);
      slope[i] = (Math.atan(Math.hypot(gx, gy)) * 180) / Math.PI;
    }
  // cast shadows: march towards the sun
  {
    const rise = Math.tan(SUN_ALT) * m,
      reach = Math.min(160, Math.ceil(6000 / m)),
      shade = new Float32Array(N);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const e0 = dem[y * W + x] * 1.25;
        for (let k = 2; k < reach; k++) {
          const xx = Math.round(x + sdx * k),
            yy = Math.round(y + sdy * k);
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) break;
          if (dem[yy * W + xx] * 1.25 > e0 + rise * k + 12) {
            shade[y * W + x] = 1;
            break;
          }
        }
      }
    const soft = blur(shade, W, H, 1);
    for (let i = 0; i < N; i++) light[i] *= 1 - 0.55 * smooth(0.3, 0.7, soft[i]);
  }
  const wob = noise(W, H, 40, 5 + z, 3),
    grain = noise(W, H, 3, 9 + z, 2),
    seaS = blur(Float32Array.from(sea), W, H, 2);
  const flat = Math.sin(SUN_ALT);
  const img = Buffer.alloc(N);
  for (let i = 0; i < N; i++) {
    // value: the light, a little wobble so the tone edges are hand-cut
    let v = light[i] / flat - 1 + wob[i] * 0.08;
    // high ground is paler (snow and bare rock), valleys a touch darker
    v += smooth(2300, 2900, dem[i]) * 0.35 + smooth(28, 45, slope[i]) * 0.08;
    // cut into flat values with soft (wet) edges
    const t = clamp(v * 1.8 + 3.0, 0, TONES.length - 1.001),
      k = Math.floor(t),
      f = smooth(0.38, 0.62, t - k);
    let g = TONES[k] + (TONES[k + 1] - TONES[k]) * f;
    // the sea: one calm wash
    g = g + (204 - g) * smooth(0.3, 0.7, seaS[i]);
    img[i] = clamp(g * (1 + grain[i] * 0.035), 0, 255);
  }
  for (let x = x0 + 1; x < x1; x++)
    for (let y = y0 + 1; y < y1; y++) {
      const t = Buffer.alloc(256 * 256);
      for (let py = 0; py < 256; py++) {
        const o = ((y - y0) * 256 + py) * W + (x - x0) * 256;
        img.copy(t, py * 256, o, o + 256);
      }
      const dir = path.join(OUT, 'grey', String(z), String(x));
      fs.mkdirSync(dir, { recursive: true });
      const buf = await sharp(t, { raw: { width: 256, height: 256, channels: 1 } })
        .webp({ quality: z >= 11 ? 70 : 62, effort: 5 })
        .toBuffer();
      fs.writeFileSync(path.join(dir, `${y}.webp`), buf);
      greyBytes += buf.length;
      have.push(`${z}/${x}/${y}`);
    }
  log(`  relief ${(demBytes / 1e6).toFixed(2)} MB, grisaille ${(greyBytes / 1e6).toFixed(2)} MB so far`);
}
fs.writeFileSync(
  path.join(OUT, 'grey/index.js'),
  `// written by surround.mjs\nexport const bounds = ${JSON.stringify(DEM_BOUNDS)}; // west, south, east, north\n` +
    `export const boxes = ${JSON.stringify(BOXES)};\n`,
);
log('done', have.length, 'grisaille tiles');
