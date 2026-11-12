// Preview of the oblique projection (scratch output). usage: node proto.mjs <out.png> az k e W H
import sharp from 'sharp';
import path from 'node:path';
import { decodeTerrain, buildView, unproject, bilinear, boxBlur } from '../../../public/propostes/aquarella/projeccio.js';
const DATA = path.resolve(import.meta.dirname, '../../../public/propostes/aquarella/data');
const [out, az = '245', k = '0.75', e = '0.03', GW = '700', GH = '1000'] = process.argv.slice(2);
const { data, info } = await sharp(path.join(DATA, 'terreny.webp')).raw().toBuffer({ resolveWithObject: true });
const rgba = info.channels === 4 ? data : (() => { const b = Buffer.alloc(info.width * info.height * 4); for (let i = 0; i < info.width * info.height; i++) { b[i * 4] = data[i * 3]; b[i * 4 + 1] = data[i * 3 + 1]; b[i * 4 + 2] = data[i * 3 + 2]; b[i * 4 + 3] = 255; } return b; })();
const T = decodeTerrain(rgba, info.width, info.height);
const orto = await sharp(path.join(DATA, 'orto.webp')).raw().toBuffer({ resolveWithObject: true });
const W = +GW, H = +GH;
const t0 = performance.now();
const view = buildView(T, { az: +az, k: +k, e: +e, width: W, height: H, box: { x0: W * 0.04, x1: W * 0.96, y0: H * 0.3, y1: H * 0.93 } });
console.log('project ms', (performance.now() - t0).toFixed(0), 'scale', view.s.toFixed(3), 'top', view.top.toFixed(0));
const img = Buffer.alloc(W * H * 3, 245);
const sm = boxBlur(T.elev, T.w, T.h, 1);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const d = view.depth[y * W + x]; if (Number.isNaN(d)) continue;
  const m = unproject(view, x, d);
  const zx = bilinear(sm, T.w, T.h, m.x + 1, m.y) - bilinear(sm, T.w, T.h, m.x - 1, m.y), zy = bilinear(sm, T.w, T.h, m.x, m.y + 1) - bilinear(sm, T.w, T.h, m.x, m.y - 1);
  const nx = -zx / 113, ny = -zy / 113, nz = 1, nl = Math.hypot(nx, ny, nz);
  // sun from the south-south-west, 35° up
  const sa = (205 * Math.PI) / 180, se = (38 * Math.PI) / 180; const lx = Math.sin(sa) * Math.cos(se), ly = -Math.cos(sa) * Math.cos(se), lz = Math.sin(se);
  const sh = Math.max(0, (nx * lx + ny * ly + nz * lz) / nl);
  const oi = (Math.round(m.y) * orto.info.width + Math.round(m.x)) * orto.info.channels;
  const o = y * W * 3 + x * 3; const f = 0.35 + 0.9 * sh;
  for (let c = 0; c < 3; c++) img[o + c] = Math.min(255, orto.data[oi + c] * 1.6 * f + 20);
  if (view.ridge[y * W + x] > 0) { img[o] = 40; img[o + 1] = 30; img[o + 2] = 60; }
}
await sharp(img, { raw: { width: W, height: H, channels: 3 } }).png().toFile(out);
