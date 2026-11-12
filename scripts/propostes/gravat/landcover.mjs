// Land cover from the orthophoto (information only): forest probability, urban, water,
// on the z12 grid; plus helpers to sample it at world positions.
import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
import path from 'node:path';
import { mosaic, lng2x, lat2y, PUB } from './data.mjs';

function blur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  const n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -r; x <= r; x++) s += src[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = s / n;
      s += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s / n;
      s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}
export { blur };

export async function landcover(T) {
  const z = 12;
  const m = await mosaic('imagery', z);
  const { w, h } = m;
  // source mask: rasterise municipalities ('baixa' = ICGC side)
  const cv = createCanvas(w, h), ctx = cv.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  const muni = JSON.parse(fs.readFileSync(path.join(PUB, 'data/municipalities.geojson'), 'utf8')).features;
  for (const f of muni) {
    ctx.fillStyle = f.properties.sector === 'baixa' ? '#f00' : '#0f0';
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    ctx.beginPath();
    for (const poly of polys) for (const ring of poly) {
      ring.forEach(([lng, lat], k) => { const x = lng2x(lng, z) - m.x0, y = lat2y(lat, z) - m.y0; k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.closePath();
    }
    ctx.fill('evenodd');
  }
  const sm = ctx.getImageData(0, 0, w, h).data;
  const src = new Uint8Array(w * h); // 0 none, 1 ICGC, 2 IGN
  for (let i = 0; i < w * h; i++) src[i] = sm[i * 4] > 128 ? 1 : sm[i * 4 + 1] > 128 ? 2 : 0;
  // elevation on this grid (from T, z11 -> z12 = 2x)
  const elev = (x, y) => {
    const X = ((x + m.x0) / 2 - T.x0), Y = ((y + m.y0) / 2 - T.y0);
    const xi = Math.max(0, Math.min(T.w - 1, X | 0)), yi = Math.max(0, Math.min(T.h - 1, Y | 0));
    return T.e[yi * T.w + xi];
  };
  const L = new Float32Array(w * h), G = new Float32Array(w * h);
  const stats = [null, { s: 0, s2: 0, n: 0, g: 0, g2: 0 }, { s: 0, s2: 0, n: 0, g: 0, g2: 0 }];
  for (let i = 0; i < w * h; i++) {
    const a = m.data[i * 4 + 3];
    if (a < 200 || !src[i]) continue;
    const r = m.data[i * 4], g = m.data[i * 4 + 1], b = m.data[i * 4 + 2];
    const l = 0.3 * r + 0.59 * g + 0.11 * b;
    const gr = (g - (r + b) / 2) / (l + 20);
    L[i] = l; G[i] = gr;
    const st = stats[src[i]]; st.s += l; st.s2 += l * l; st.n++; st.g += gr; st.g2 += gr * gr;
  }
  for (const st of stats.slice(1)) { st.m = st.s / st.n; st.sd = Math.sqrt(st.s2 / st.n - st.m * st.m); st.gm = st.g / st.n; st.gsd = Math.sqrt(st.g2 / st.n - st.gm * st.gm); }
  const zL = new Float32Array(w * h), zG = new Float32Array(w * h), valid = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (!src[i] || m.data[i * 4 + 3] < 200) continue;
    const st = stats[src[i]];
    zL[i] = (L[i] - st.m) / st.sd; zG[i] = (G[i] - st.gm) / st.gsd; valid[i] = 1;
  }
  // local relative darkness (remove the broad hillshade): compare with a wide blur
  const wide = blur(zL, w, h, 12);
  const forest = new Float32Array(w * h), urban = new Float32Array(w * h), water = new Float32Array(w * h);
  // local variance for urban detection
  const zl2 = zL.map((v) => v * v);
  const mean3 = blur(zL, w, h, 1), mean3sq = blur(zl2, w, h, 1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!valid[i]) continue;
    const e = elev(x, y);
    const dark = -(zL[i] * 0.65 + (zL[i] - wide[i]) * 0.55);
    let f = (dark - 0.35) * 1.6 + zG[i] * 0.25;
    if (e > 2250) f -= (e - 2250) / 150;
    f = Math.max(0, Math.min(1, f));
    forest[i] = f;
    const varl = mean3sq[i] - mean3[i] * mean3[i];
    let u = (zL[i] - 0.6) * 0.8 + (varl - 0.5) * 0.5 - Math.abs(zG[i]) * 0.2;
    if (e > 1500) u -= 2;
    urban[i] = Math.max(0, Math.min(1, u));
    const r = m.data[i * 4], g = m.data[i * 4 + 1], b = m.data[i * 4 + 2];
    water[i] = (b > r + 8 && b > g - 4 && zL[i] < -0.4) ? 1 : 0;
  }
  const forestS = blur(forest, w, h, 1);
  return {
    w, h, x0: m.x0, y0: m.y0, forest: forestS, urban: blur(urban, w, h, 1), water, valid, rgb: m.data,
    // world metres -> grid coordinate
    sample(arr, X, Y) {
      let x = (X / T.mpp + T.x0) * 2 - this.x0 - 0.5, y = (Y / T.mpp + T.y0) * 2 - this.y0 - 0.5;
      if (x < 0) x = 0; if (y < 0) y = 0; if (x > w - 1.001) x = w - 1.001; if (y > h - 1.001) y = h - 1.001;
      const xi = x | 0, yi = y | 0, xf = x - xi, yf = y - yi, i = yi * w + xi;
      const a = arr[i], b = arr[i + 1], c = arr[i + w], d = arr[i + w + 1];
      return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
    },
  };
}
