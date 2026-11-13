// Land-cover classes from the orthophoto (z12, ~28 m/px), normalised per source
// (ICGC south / IGN north) using the municipality sector as the source mask.
// Classes: 0 none, 1 meadow, 2 field (golden crops/hay), 3 forest, 4 rock/scree, 5 water, 6 village
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { PUB, loadImagery, lng2x, lat2y } from './geo.mjs';

export const CL = { NONE: 0, MEADOW: 1, FIELD: 2, FOREST: 3, ROCK: 4, WATER: 5, TOWN: 6 };

export async function landcover(dem) {
  const cacheF = process.env.LC_CACHE;
  if (cacheF && fs.existsSync(cacheF)) {
    const W = 2560, H = 2048, cls = new Uint8Array(fs.readFileSync(cacheF));
    const z = 12, x0 = 2064, y0 = 1510;
    const px = (lng) => (lng2x(lng, z) - x0) * 256, py = (lat) => (lat2y(lat, z) - y0) * 256;
    return { W, H, cls, px, py, at(lng, lat) { const x = Math.round(px(lng) - 0.5), y = Math.round(py(lat) - 0.5); return x < 0 || y < 0 || x >= W || y >= H ? 0 : cls[y * W + x]; } };
  }
  const im = await loadImagery(12);
  const { W, H, data } = im;
  // sector mask: 1 = alta (IGN), 0 = baixa (ICGC)
  const cv = createCanvas(W, H), cx = cv.getContext('2d');
  cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H);
  const mun = JSON.parse(fs.readFileSync(path.join(PUB, 'data/municipalities.geojson')));
  for (const f of mun.features) {
    if (f.properties.sector !== 'alta') continue;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    cx.fillStyle = '#fff'; cx.beginPath();
    for (const p of polys) for (const ring of p) ring.forEach(([lng, lat], i) => (i ? cx.lineTo : cx.moveTo).call(cx, im.px(lng), im.py(lat)));
    cx.fill('evenodd');
  }
  const sec = cx.getImageData(0, 0, W, H).data;
  // per-sector stats
  const st = [0, 1].map(() => ({ n: 0, s: [0, 0, 0], q: [0, 0, 0] }));
  for (let i = 0; i < W * H; i++) {
    if (data[i * 4 + 3] < 200) continue;
    const s = st[sec[i * 4] > 127 ? 1 : 0]; s.n++;
    for (let c = 0; c < 3; c++) { const v = data[i * 4 + c]; s.s[c] += v; s.q[c] += v * v; }
  }
  for (const s of st) { s.m = s.s.map((v) => v / s.n); s.sd = s.q.map((v, c) => Math.sqrt(v / s.n - s.m[c] ** 2)); }
  const cls = new Uint8Array(W * H);
  // elevation/slope from DEM at this pixel
  const z = 12, scale = 2 ** (z - dem.z);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (data[i * 4 + 3] < 200) continue;
    const s = st[sec[i * 4] > 127 ? 1 : 0];
    const r = (data[i * 4] - s.m[0]) / s.sd[0], g = (data[i * 4 + 1] - s.m[1]) / s.sd[1], b = (data[i * 4 + 2] - s.m[2]) / s.sd[2];
    const L = (r + g + b) / 3;
    const dx = Math.min(dem.W - 2, Math.max(1, Math.round(x / scale))), dy = Math.min(dem.H - 2, Math.max(1, Math.round(y / scale)));
    const e = dem.h[dy * dem.W + dx];
    const sl = Math.hypot(dem.h[dy * dem.W + dx + 1] - dem.h[dy * dem.W + dx - 1], dem.h[(dy + 1) * dem.W + dx] - dem.h[(dy - 1) * dem.W + dx]) / 120;
    const raw = data.subarray(i * 4, i * 4 + 3);
    let c = CL.MEADOW;
    if (L < -0.9 && sl < 0.06 && raw[2] + 6 >= raw[1] && e > 1150) c = CL.WATER;
    else if (L < -0.38) c = CL.FOREST;
    else if (e > 2050 && L > 0.25) c = CL.ROCK;
    else if (e < 1450 && sl < 0.14 && L > 0.15 && r - b > 0.1) c = CL.FIELD;
    cls[i] = c;
  }
  // two passes of 3×3 majority filter for stencil-friendly patches
  const tmp = new Uint8Array(W * H), cnt = new Uint16Array(8);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x; if (!cls[i]) { tmp[i] = 0; continue; }
      cnt.fill(0);
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) cnt[cls[i + oy * W + ox]]++;
      let best = cls[i], bn = 0;
      for (let k = 1; k < 8; k++) if (cnt[k] > bn || (cnt[k] === bn && k === cls[i])) { bn = cnt[k]; best = k; }
      tmp[i] = best;
    }
    cls.set(tmp);
  }
  if (cacheF) fs.writeFileSync(cacheF, cls);
  return { W, H, cls, px: im.px, py: im.py,
    at(lng, lat) { const x = Math.round(im.px(lng) - 0.5), y = Math.round(im.py(lat) - 0.5); return x < 0 || y < 0 || x >= W || y >= H ? 0 : cls[y * W + x]; } };
}
