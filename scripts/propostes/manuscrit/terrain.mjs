// Terrain preparation for the miniature: DEM fill outside the territory, land classes from the
// orthophoto (information only), rivers by flow accumulation, and the oblique "miniaturist" projection.
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { loadDem, loadImagery, DEM_W, DEM_H, M_PER_PX, lonLatToDem, ROOT } from './data.mjs';
import { fbm, ridged, clamp, smooth } from './noise.mjs';

const W = DEM_W, H = DEM_H;

function sideMask() {
  const g = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/municipalities.geojson'), 'utf8'));
  const c = createCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
  for (const f of g.features) {
    if (f.properties.sector !== 'alta') continue;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    x.fillStyle = '#fff'; x.beginPath();
    for (const p of polys) for (const ring of p) ring.forEach(([lo, la], i) => { const [px, py] = lonLatToDem(lo, la); i ? x.lineTo(px, py) : x.moveTo(px, py); });
    x.fill('evenodd');
  }
  const d = x.getImageData(0, 0, W, H).data, m = new Uint8Array(W * H);
  for (let i = 0; i < m.length; i++) m[i] = d[i * 4] > 127 ? 1 : 0;
  return m;
}

// Pyramid (push-pull) fill of the holes, then invented mountains outside the territory.
function fillDem(h) {
  const inside = new Uint8Array(W * H);
  for (let i = 0; i < h.length; i++) inside[i] = h[i] > 0 ? 1 : 0;
  const levels = [{ w: W, h: H, v: Float32Array.from(h), m: Float32Array.from(inside) }];
  while (levels.at(-1).w > 2) {
    const L = levels.at(-1), w = Math.ceil(L.w / 2), hh = Math.ceil(L.h / 2);
    const v = new Float32Array(w * hh), m = new Float32Array(w * hh);
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
        const xx = Math.min(L.w - 1, x * 2 + i), yy = Math.min(L.h - 1, y * 2 + j), k = yy * L.w + xx;
        s += L.v[k] * L.m[k]; n += L.m[k];
      }
      v[y * w + x] = n > 0 ? s / n : 0; m[y * w + x] = n > 0 ? 1 : 0;
    }
    levels.push({ w, h: hh, v, m });
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const L = levels[l], C = levels[l + 1];
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const k = y * L.w + x; if (L.m[k] > 0) continue;
      const fx = clamp((x + 0.5) / 2 - 0.5, 0, C.w - 1), fy = clamp((y + 0.5) / 2 - 0.5, 0, C.h - 1);
      const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(C.w - 1, x0 + 1), y1 = Math.min(C.h - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
      L.v[k] = (C.v[y0 * C.w + x0] * (1 - tx) + C.v[y0 * C.w + x1] * tx) * (1 - ty) + (C.v[y1 * C.w + x0] * (1 - tx) + C.v[y1 * C.w + x1] * tx) * ty;
      L.m[k] = 1;
    }
  }
  const out = levels[0].v;
  // chamfer distance (px) from the territory
  const dist = new Float32Array(W * H);
  for (let i = 0; i < dist.length; i++) dist[i] = inside[i] ? 0 : 1e9;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x; let d = dist[k];
    if (x > 0) d = Math.min(d, dist[k - 1] + 1);
    if (y > 0) { d = Math.min(d, dist[k - W] + 1); if (x > 0) d = Math.min(d, dist[k - W - 1] + 1.414); if (x < W - 1) d = Math.min(d, dist[k - W + 1] + 1.414); }
    dist[k] = d;
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const k = y * W + x; let d = dist[k];
    if (x < W - 1) d = Math.min(d, dist[k + 1] + 1);
    if (y < H - 1) { d = Math.min(d, dist[k + W] + 1); if (x < W - 1) d = Math.min(d, dist[k + W + 1] + 1.414); if (x > 0) d = Math.min(d, dist[k + W - 1] + 1.414); }
    dist[k] = d;
  }
  // smooth the membrane a little and add invented mountains outside
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x; if (inside[k]) continue;
    const t = smooth(0, 70, dist[k]);
    const r = 1350 + ridged(x / 130, y / 130, 5, 7) * 1100 + fbm(x / 50, y / 50, 4, 3) * 250;
    out[k] = out[k] * (1 - t) + r * t;
  }
  return { h: out, inside, dist };
}

// slope & normal helpers
export function sampleH(h, x, y) {
  x = clamp(x, 0, W - 1.001); y = clamp(y, 0, H - 1.001);
  const x0 = x | 0, y0 = y | 0, tx = x - x0, ty = y - y0, k = y0 * W + x0;
  return (h[k] * (1 - tx) + h[k + 1] * tx) * (1 - ty) + (h[k + W] * (1 - tx) + h[k + W + 1] * tx) * ty;
}

function classify(im, h, inside, side) {
  // im is 2× the DEM grid. Normalise per orthophoto source (alta = IGN, baixa = ICGC).
  const IW = im.w, IH = im.h, d = im.data;
  const stats = [0, 1].map(() => ({ n: 0, L: 0, L2: 0, g: 0, g2: 0 }));
  const Lr = new Float32Array(IW * IH), Gr = new Float32Array(IW * IH);
  for (let y = 0; y < IH; y++) for (let x = 0; x < IW; x++) {
    const k = y * IW + x; if (d[k * 4 + 3] < 200) { Lr[k] = NaN; continue; }
    const r = d[k * 4], g = d[k * 4 + 1], b = d[k * 4 + 2];
    const L = 0.3 * r + 0.55 * g + 0.15 * b, gr = g - (r + b) / 2;
    Lr[k] = L; Gr[k] = gr;
    const s = stats[side[(y >> 1) * W + (x >> 1)]];
    s.n++; s.L += L; s.L2 += L * L; s.g += gr; s.g2 += gr * gr;
  }
  for (const s of stats) { s.L /= s.n; s.g /= s.n; s.Ls = Math.sqrt(s.L2 / s.n - s.L * s.L); s.gs = Math.sqrt(s.g2 / s.n - s.g * s.g); }
  // forest density at 2× resolution, blurred
  const forest = new Float32Array(IW * IH), bright = new Float32Array(IW * IH);
  for (let y = 0; y < IH; y++) for (let x = 0; x < IW; x++) {
    const k = y * IW + x; if (Number.isNaN(Lr[k])) { forest[k] = -1; continue; }
    const s = stats[side[(y >> 1) * W + (x >> 1)]];
    const zl = (Lr[k] - s.L) / s.Ls, zg = (Gr[k] - s.g) / s.gs;
    forest[k] = clamp(-zl * 0.9 + zg * 0.25 - 0.15);
    bright[k] = zl;
  }
  const blur = (a, r) => {
    const t = new Float32Array(a.length);
    for (let y = 0; y < IH; y++) { let s = 0, n = 0; for (let x = -r; x < IW + r; x++) { const xa = x + r, xr = x - r - 1; if (xa < IW && a[y * IW + xa] >= 0) { s += a[y * IW + xa]; n++; } if (xr >= 0 && a[y * IW + xr] >= 0) { s -= a[y * IW + xr]; n--; } if (x >= 0 && x < IW) t[y * IW + x] = n ? s / n : -1; } }
    const o = new Float32Array(a.length);
    for (let x = 0; x < IW; x++) { let s = 0, n = 0; for (let y = -r; y < IH + r; y++) { const ya = y + r, yr = y - r - 1; if (ya < IH && t[ya * IW + x] >= 0) { s += t[ya * IW + x]; n++; } if (yr >= 0 && t[yr * IW + x] >= 0) { s -= t[yr * IW + x]; n--; } if (y >= 0 && y < IH) o[y * IW + x] = n ? s / n : -1; } }
    return o;
  };
  const forestB = blur(forest, 2);
  const brightB = blur(bright.map((v, i) => (forest[i] < 0 ? -1 : v + 5)), 2).map((v) => (v < 0 ? 0 : v - 5));
  // outside the territory invent forests on mid slopes
  for (let y = 0; y < IH; y++) for (let x = 0; x < IW; x++) {
    const k = y * IW + x; if (forestB[k] >= 0) continue;
    const hh = h[(y >> 1) * W + (x >> 1)];
    forestB[k] = clamp(fbm(x / 70, y / 70, 4, 11) * 1.6 - 0.45) * (1 - smooth(2000, 2300, hh));
  }
  return { forest: forestB, bright: brightB, IW, IH };
}

// Priority-flood + D8 flow accumulation for rivers
function rivers(h, inside) {
  const N = W * H, filled = Float32Array.from(h), done = new Uint8Array(N);
  const heap = [], push = (k) => { heap.push(k); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (filled[heap[p]] <= filled[heap[i]]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && filled[heap[l]] < filled[heap[m]]) m = l; if (r < heap.length && filled[heap[r]] < filled[heap[m]]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); done[x] = done[(H - 1) * W + x] = 1; }
  for (let y = 1; y < H - 1; y++) { push(y * W); push(y * W + W - 1); done[y * W] = done[y * W + W - 1] = 1; }
  const order = [];
  while (heap.length) {
    const k = pop(); order.push(k);
    const x = k % W, y = (k / W) | 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const xx = x + i, yy = y + j; if ((!i && !j) || xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const n = yy * W + xx; if (done[n]) continue; done[n] = 1;
      if (filled[n] <= filled[k]) filled[n] = filled[k] + 0.01;
      push(n);
    }
  }
  const acc = new Float32Array(N).fill(1), to = new Int32Array(N).fill(-1);
  for (let o = order.length - 1; o >= 0; o--) {
    const k = order[o], x = k % W, y = (k / W) | 0;
    let best = -1, bh = filled[k];
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const xx = x + i, yy = y + j; if ((!i && !j) || xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const n = yy * W + xx, dh = (filled[k] - filled[n]) / (i && j ? 1.414 : 1);
      if (filled[n] < filled[k] && (best < 0 || filled[n] < bh)) { best = n; bh = filled[n]; }
    }
    to[k] = best;
    if (best >= 0) acc[best] += acc[k] * (inside[k] ? 1 : 0.0);
  }
  return { acc, to };
}

export async function prepareTerrain() {
  const raw = await loadDem();
  const side = sideMask();
  const { h, inside, dist } = fillDem(raw);
  const im = await loadImagery();
  const cls = classify(im, h, inside, side);
  const riv = rivers(raw, inside);
  return { h, inside, dist, side, cls, riv, W, H, mpp: M_PER_PX };
}

// ---------------------------------------------------------------------------------------------
// Oblique miniaturist projection. Ground (gx, gy) in DEM px. View from the south, rotated by beta.
export function makeView(o) {
  const cb = Math.cos(o.beta), sb = Math.sin(o.beta);
  const v = {
    ...o,
    // ground → (u right, f forward)
    uf(gx, gy) { const e = gx - o.cx, n = -(gy - o.cy); return [e * cb - n * sb, e * sb + n * cb]; },
    ground(u, f) { const e = u * cb + f * sb, n = -u * sb + f * cb; return [o.cx + e, o.cy - n]; },
    // depth curve: near ground seen more from above, far ground rising as a backdrop
    fy(f) { return f > 0 ? f * o.kv + o.curve * f * f : f * (o.kvNear ?? o.kv); },
    exf(f) { return f < 0 ? o.ex + ((o.exNear ?? o.ex) - o.ex) * smooth(0, o.fmin, f) : o.ex + (o.exFar - o.ex) * smooth(0, o.fmax, f); },
    Y(f, hm) { return o.Y0 - o.s * v.fy(f) - ((hm - o.hbase) / o.mpp) * v.exf(f) * o.s; },
    screen(gx, gy, hm) { const [u, f] = v.uf(gx, gy); return [o.X0 + u * o.s, v.Y(f, hm)]; },
  };
  return v;
}

// Raster the heightfield: per screen pixel, the ground position it shows.
export function rasterTerrain(T, view, MW, MH) {
  const N = MW * MH;
  const gxA = new Float32Array(N).fill(NaN), gyA = new Float32Array(N), hA = new Float32Array(N), fA = new Float32Array(N);
  const ybufTop = new Float32Array(MW);
  const step = 0.35;
  for (let X = 0; X < MW; X++) {
    const u = (X + 0.5 - view.X0) / view.s;
    let ytop = MH; // first free row above (exclusive)
    let prevY = null;
    for (let f = view.fmin; f <= view.fmax; f += step) {
      const [gx, gy] = view.ground(u, f);
      const hm = sampleH(T.h, gx, gy);
      const Y = view.Y(f, hm);
      if (Y < ytop) {
        const y0 = Math.max(0, Math.ceil(Y)), y1 = Math.min(MH, Math.ceil(ytop));
        for (let y = y0; y < y1; y++) {
          const k = y * MW + X;
          // interpolate ground along the step for smooth fill
          let t = 1;
          if (prevY !== null && prevY > Y) t = clamp((prevY - (y + 0.5)) / (prevY - Y));
          const ff = f - step * (1 - t);
          const [ggx, ggy] = view.ground(u, ff);
          gxA[k] = ggx; gyA[k] = ggy; hA[k] = sampleH(T.h, ggx, ggy); fA[k] = ff;
        }
        ytop = Y;
      }
      prevY = Y;
      if (ytop < 0) break;
    }
    ybufTop[X] = ytop;
  }
  return { gx: gxA, gy: gyA, h: hA, f: fA, horizon: ybufTop, MW, MH };
}
