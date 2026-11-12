// Debug: paint the land-cover classification as a flat map.
import sharp from 'sharp';
import { buildTerrain } from './terrain.mjs';
const out = process.argv[2];
const t = await buildTerrain();
const pal = [[0,0,0],[150,205,95],[190,190,110],[35,95,70],[190,180,200],[255,255,255],[230,90,70],[60,130,230],[235,205,110],[95,170,80],[185,220,120],[170,120,80],[150,150,70]];
const buf = Buffer.alloc(t.CW * t.CH * 3);
for (let i = 0; i < t.CW * t.CH; i++) {
  const p = pal[t.cover[i]], x = i % t.CW, y = (i / t.CW) | 0, s = 0.45 + 0.75 * t.shade[(y >> 1) * t.W + (x >> 1)];
  buf[i * 3] = Math.min(255, p[0] * s); buf[i * 3 + 1] = Math.min(255, p[1] * s); buf[i * 3 + 2] = Math.min(255, p[2] * s);
}
await sharp(buf, { raw: { width: t.CW, height: t.CH, channels: 3 } }).extract({ left: 440, top: 180, width: 1800, height: 1500 }).png().toFile(out + '/cover.png');
const cnt = new Array(13).fill(0); for (const c of t.cover) cnt[c]++; console.log(cnt.join(' '));
