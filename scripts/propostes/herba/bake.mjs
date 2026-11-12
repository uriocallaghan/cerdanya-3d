// Herba al vent — offline bake of the land-cover map.
// Reads the z12 orthophoto + z11 DEM tiles and writes public/propostes/herba/cover.webp:
// a greyscale strip of three panels side by side (forest | tone | bare), cropped to the
// territory, at z12 resolution (~28 m/px). The orthophoto is used as information only.
//   node scripts/propostes/herba/bake.mjs [previewDir]
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const outDir = path.join(root, 'public/propostes/herba');
const previewDir = process.argv[2];
const W = 2560, H = 2048;            // z12 mosaic (x 2064..2073, y 1510..1517)
const DW = 1280, DH = 1024;          // z11 mosaic (x 1032..1036, y 755..758)

async function mosaic(kind, z, x0, x1, y0, y1, channels) {
  const comps = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const p = path.join(root, `public/tiles/v2/${kind}/${z}/${x}/${y}.webp`);
    if (fs.existsSync(p)) comps.push({ input: p, left: (x - x0) * 256, top: (y - y0) * 256 });
  }
  const w = (x1 - x0 + 1) * 256, h = (y1 - y0 + 1) * 256;
  return sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(comps).raw().toBuffer();
}
const blur = async (src, w, h, sigma) => {
  // gaussian ≈ three box blurs (running sums), float precision
  const r = Math.max(1, Math.round(Math.sqrt(sigma * sigma * 4 + 1) / 2 - 0.5));
  let a = Float32Array.from(src), b = new Float32Array(w * h);
  const pass = (s, d, len, stride, lines, lineStride) => {
    for (let l = 0; l < lines; l++) {
      const o = l * lineStride; let acc = 0;
      for (let k = -r; k <= r; k++) acc += s[o + Math.max(0, Math.min(len - 1, k)) * stride];
      for (let k = 0; k < len; k++) {
        d[o + k * stride] = acc / (2 * r + 1);
        acc += s[o + Math.min(len - 1, k + r + 1) * stride] - s[o + Math.max(0, k - r) * stride];
      }
    }
  };
  for (let it = 0; it < 3; it++) { pass(a, b, w, 1, h, w); pass(b, a, h, w, w, 1); }
  return a;
};
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const img = await mosaic('imagery', 12, 2064, 2073, 1510, 1517);
const demRaw = await mosaic('dem', 11, 1032, 1036, 755, 758);
const dem = new Float32Array(DW * DH);
for (let i = 0; i < dem.length; i++) dem[i] = Math.max(0, demRaw[i * 4] * 256 + demRaw[i * 4 + 1] + demRaw[i * 4 + 2] / 256 - 32768);
const hAt = (x, y) => { // bilinear, z12 px → metres
  const fx = Math.max(0, Math.min(DW - 1.001, x / 2 - 0.25)), fy = Math.max(0, Math.min(DH - 1.001, y / 2 - 0.25));
  const ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy, i = iy * DW + ix;
  return (dem[i] * (1 - tx) + dem[i + 1] * tx) * (1 - ty) + (dem[i + DW] * (1 - tx) + dem[i + DW + 1] * tx) * ty;
};

const n = W * H;
const luma = new Float32Array(n), warm = new Float32Array(n), sat = new Float32Array(n), inside = new Float32Array(n);
let bx0 = W, by0 = H, bx1 = 0, by1 = 0;
for (let i = 0; i < n; i++) {
  const r = img[i * 4] / 255, g = img[i * 4 + 1] / 255, b = img[i * 4 + 2] / 255, a = img[i * 4 + 3];
  if (a < 128) continue;
  inside[i] = 1;
  const x = i % W, y = (i / W) | 0;
  if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  luma[i] = 0.3 * r + 0.59 * g + 0.11 * b;
  sat[i] = mx > 0 ? (mx - mn) / mx : 0;
  warm[i] = (r - b) / (r + g + b + 1e-3) + 0.5 * (r - g) / (r + g + b + 1e-3);
}
// fill outside with the average so blurs do not bleed black into the edges
const fillOutside = async (f) => {
  const num = await blur(f, W, H, 6), den = await blur(inside, W, H, 6);
  for (let i = 0; i < n; i++) if (!inside[i]) f[i] = den[i] > 0.002 ? num[i] / den[i] : 0.3;
};
await fillOutside(luma); await fillOutside(warm); await fillOutside(sat);

const lumaS = await blur(luma, W, H, 1.2), lumaL = await blur(luma, W, H, 40), lumaM = await blur(luma, W, H, 3.5);
const warmS = await blur(warm, W, H, 1.0);
const satS = await blur(sat, W, H, 1.0);

const forest = new Float32Array(n), tone = new Float32Array(n), bare = new Float32Array(n);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x;
  const h = hAt(x, y);
  const hx = hAt(x + 2, y) - hAt(x - 2, y), hy = hAt(x, y + 2) - hAt(x, y - 2);
  const slope = Math.hypot(hx, hy) / (4 * 28.2);
  const north = -hy / (4 * 28.2);               // >0 when the ground falls towards the north (north-facing)
  // the two orthophoto sources differ in exposure: judge darkness against the regional mean too
  const rel = lumaS[i] / Math.max(0.12, lumaL[i]);
  const dark = 0.55 * ss(0.36, 0.2, lumaM[i]) + 0.45 * ss(1.0, 0.72, rel);
  const hills = ss(0.05, 0.16, slope);          // on the flat plain dark green is lush meadow, not forest
  const tree = ss(900, 1050, h) * ss(2420, 2180, h);
  let f = dark * (0.25 + 0.75 * hills) * tree;
  f += 0.22 * ss(0.05, 0.35, north) * ss(0.12, 0.3, slope) * tree * ss(1250, 1500, h); // obaga prior
  // riverside / hedge trees on the plain: very dark thin features
  f = Math.max(f, (1 - hills) * ss(0.2, 0.12, lumaS[i]) * 0.9 * tree);
  forest[i] = Math.min(1, f);
  // tone: 0 lush deep green … 1 gold stubble. Brightness + warmth of the photo.
  const t = 0.62 * ss(0.2, 0.62, lumaS[i]) + 0.38 * ss(0.02, 0.3, warmS[i]);
  tone[i] = t;
  bare[i] = ss(0.5, 0.72, lumaS[i]) * ss(0.28, 0.1, satS[i]);
}
const forestS = await blur(forest, W, H, 1.6);
const toneS = tone;   // kept crisp: the patchwork of fields must stay a patchwork
const bareS = await blur(bare, W, H, 1.0);

// crop to territory (+ margin, multiple of 4)
const m = 24;
bx0 = Math.max(0, (bx0 - m) & ~3); by0 = Math.max(0, (by0 - m) & ~3);
bx1 = Math.min(W, (bx1 + m + 3) & ~3); by1 = Math.min(H, (by1 + m + 3) & ~3);
const cw = bx1 - bx0, ch = by1 - by0;
const strip = Buffer.alloc(cw * 3 * ch);
for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
  const i = (y + by0) * W + x + bx0, o = y * cw * 3 + x;
  strip[o] = Math.round(forestS[i] * 255); strip[o + cw] = Math.round(toneS[i] * 255); strip[o + 2 * cw] = Math.round(bareS[i] * 255);
}
fs.mkdirSync(outDir, { recursive: true });
await sharp(strip, { raw: { width: cw * 3, height: ch, channels: 1 } }).webp({ quality: 82, effort: 6 }).toFile(path.join(outDir, 'cover.webp'));
fs.writeFileSync(path.join(outDir, 'cover.json'), JSON.stringify({ x0: bx0, y0: by0, w: cw, h: ch, note: 'crop in z12 mosaic px (origin tile 2064/1510); panels: forest|tone|bare' }));
console.log('cover', cw, ch, 'crop', bx0, by0, (fs.statSync(path.join(outDir, 'cover.webp')).size / 1024).toFixed(0) + ' KB');
if (previewDir) {
  const rgb = Buffer.alloc(cw * ch * 3);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const i = (y + by0) * W + x + bx0, o = (y * cw + x) * 3;
    const f = forestS[i], t = toneS[i];
    // quick false-colour preview: meadow ramp green→gold, forest dark
    const mr = 70 + 150 * t, mg = 150 + 60 * t, mb = 70 + 30 * t;
    const k = ss(0.4, 0.55, f);
    rgb[o] = mr * (1 - k) + 30 * k; rgb[o + 1] = mg * (1 - k) + 85 * k; rgb[o + 2] = mb * (1 - k) + 70 * k;
    if (bareS[i] > 0.5) { rgb[o] = 200; rgb[o + 1] = 195; rgb[o + 2] = 215; }
    if (!inside[i]) { rgb[o] *= 0.4; rgb[o + 1] *= 0.4; rgb[o + 2] *= 0.4; }
  }
  await sharp(rgb, { raw: { width: cw, height: ch, channels: 3 } }).png().toFile(path.join(previewDir, 'cover_preview.png'));
}
