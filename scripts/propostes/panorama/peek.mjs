// Debug: dump the orthophoto mosaic and a hillshade so the classifier can be tuned by eye.
import sharp from 'sharp';
import { mosaic, loadDem, MPP } from './lib.mjs';
const out = process.argv[2];
const o = await mosaic('imagery', 12, 2065, 2072, 1510, 1516);
console.log(o.W, o.H);
await sharp(o.data, { raw: { width: o.W, height: o.H, channels: 4 } }).flatten({ background: '#000' }).jpeg({ quality: 80 }).toFile(out + '/ortho12.jpg');
const { dem, inside, W, H } = await loadDem();
let mn = 1e9, mx = 0, n = 0;
for (let i = 0; i < W * H; i++) if (dem[i] > 0) { n++; mn = Math.min(mn, dem[i]); mx = Math.max(mx, dem[i]); }
console.log('dem', W, H, mn, mx, n, 'MPP', MPP);
const buf = Buffer.alloc(W * H);
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
  const i = y * W + x; if (!dem[i]) continue;
  const dx = (dem[i + 1] - dem[i - 1]) / (2 * MPP), dy = (dem[i + W] - dem[i - W]) / (2 * MPP);
  const l = (-dx * -0.6 + -dy * -0.6 + 0.5) / Math.hypot(dx, dy, 1);
  buf[i] = Math.max(0, Math.min(255, 40 + l * 200 + (dem[i] - 1000) / 20));
}
await sharp(buf, { raw: { width: W, height: H, channels: 1 } }).png().toFile(out + '/hill.png');
