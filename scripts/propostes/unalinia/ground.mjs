// Ground-space information layers (z11 grid, 1280×1024): land cover from the
// orthophoto (normalised per source side), slope, rivers by priority-flood D8.
import fs from 'node:fs';
import { mosaic, decodeDem, lngLatToPx } from './lib.mjs';

const GW = 1280, GH = 1024;

function blur(src, W, H, r, passes = 2) {
  let a = Float32Array.from(src), b = new Float32Array(W * H);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < H; y++) { // horizontal
      let s = 0; const row = y * W;
      for (let x = -r; x <= r; x++) s += a[row + Math.min(W - 1, Math.max(0, x))];
      for (let x = 0; x < W; x++) {
        b[row + x] = s / (2 * r + 1);
        s += a[row + Math.min(W - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < W; x++) { // vertical
      let s = 0;
      for (let y = -r; y <= r; y++) s += b[Math.min(H - 1, Math.max(0, y)) * W + x];
      for (let y = 0; y < H; y++) {
        a[y * W + x] = s / (2 * r + 1);
        s += b[Math.min(H - 1, y + r + 1) * W + x] - b[Math.max(0, y - r) * W + x];
      }
    }
  }
  return a;
}
export { blur };

function fillPolys(features, pred) {
  const m = new Uint8Array(GW * GH);
  for (const f of features) {
    if (!pred(f)) continue;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) {
      const rings = poly.map((ring) => ring.map(([lng, lat]) => lngLatToPx(lng, lat)));
      let y0 = Infinity, y1 = -Infinity;
      for (const [, y] of rings[0]) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(GH - 1, Math.ceil(y1)); y++) {
        const sy = y + 0.5, xs = [];
        for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [xa, ya] = ring[i], [xb, yb] = ring[j];
          if ((ya > sy) !== (yb > sy)) xs.push(xa + ((sy - ya) / (yb - ya)) * (xb - xa));
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2)
          for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= Math.min(GW - 1, Math.floor(xs[k + 1] - 0.5)); x++) m[y * GW + x] = 1;
      }
    }
  }
  return m;
}

export async function buildGround() {
  const dem = decodeDem(await mosaic('dem', 11));
  const inset = decodeDem(await mosaic('inset', 11));
  const inside = new Uint8Array(GW * GH);
  for (let i = 0; i < GW * GH; i++) inside[i] = inset[i] > 10 ? 1 : 0;
  const elev = blur(dem.map((v) => (v > 10 ? v : 900)), GW, GH, 1, 1);

  // slope (metres per metre)
  const slope = new Float32Array(GW * GH);
  for (let y = 1; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) {
    const i = y * GW + x;
    slope[i] = Math.hypot(elev[i + 1] - elev[i - 1], elev[i + GW] - elev[i - GW]) / (2 * 56.4);
  }

  // orthophoto z12 -> z11 average
  const im = await mosaic('imagery', 12);
  const R = new Float32Array(GW * GH), G = new Float32Array(GW * GH), B = new Float32Array(GW * GH), A = new Float32Array(GW * GH);
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const k = ((y * 2 + dy) * im.W + x * 2 + dx) * 4;
      r += im.data[k]; g += im.data[k + 1]; b += im.data[k + 2]; a += im.data[k + 3];
    }
    const i = y * GW + x; R[i] = r / 4; G[i] = g / 4; B[i] = b / 4; A[i] = a / 4;
  }
  const munis = JSON.parse(fs.readFileSync('public/data/municipalities.geojson', 'utf8')).features;
  const alta = fillPolys(munis, (f) => f.properties.sector === 'alta');

  // per-side normalisation of luminance and warmth
  const lum = new Float32Array(GW * GH), warm = new Float32Array(GW * GH);
  for (let i = 0; i < GW * GH; i++) { lum[i] = 0.3 * R[i] + 0.59 * G[i] + 0.11 * B[i]; warm[i] = (R[i] - G[i]) / (lum[i] + 8); }
  const stats = [0, 1].map((s) => {
    const vals = [], wv = [];
    for (let i = 0; i < GW * GH; i++) if (inside[i] && alta[i] === s && A[i] > 200) { vals.push(lum[i]); wv.push(warm[i]); }
    vals.sort((a, b) => a - b); wv.sort((a, b) => a - b);
    const q = (arr, p) => arr[Math.floor(p * (arr.length - 1))];
    return { p20: q(vals, 0.2), p50: q(vals, 0.5), p80: q(vals, 0.8), w50: q(wv, 0.5), w80: q(wv, 0.8), w20: q(wv, 0.2) };
  });
  console.log('side stats', JSON.stringify(stats));
  const zl = new Float32Array(GW * GH), zw = new Float32Array(GW * GH);
  for (let i = 0; i < GW * GH; i++) {
    const s = stats[alta[i]];
    zl[i] = (lum[i] - s.p50) / (s.p80 - s.p20);
    zw[i] = (warm[i] - s.w50) / (s.w80 - s.w20);
  }
  const zls = blur(zl, GW, GH, 1, 1), zws = blur(zw, GW, GH, 1, 1);

  // land cover scores 0..1
  const forest = new Float32Array(GW * GH), field = new Float32Array(GW * GH), rock = new Float32Array(GW * GH), water = new Float32Array(GW * GH);
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < GW * GH; i++) {
    if (!inside[i]) continue;
    const e = elev[i];
    const treeLine = 1 - ss(2150, 2450, e);
    forest[i] = ss(0.05, -0.55, zls[i]) * treeLine * (1 - ss(0.2, 0.9, zws[i]) * 0.6);
    const plain = 1 - ss(1250, 1450, e);
    field[i] = plain * ss(0.0, 0.6, zls[i]) * (1 - forest[i]) * (1 - ss(0.12, 0.3, slope[i]));
    rock[i] = ss(2250, 2700, e) * ss(0.2, 0.8, zls[i]) + ss(0.7, 1.2, slope[i]) * 0.5;
    const dark = lum[i] < (alta[i] ? 55 : 45) ? 1 : 0;
    water[i] = dark * (slope[i] < 0.06 ? 1 : 0) * (A[i] > 200 ? 1 : 0);
  }
  // clean water: keep blobs that are reasonably big (lakes), via blur threshold
  const wb = blur(water, GW, GH, 1, 1);
  for (let i = 0; i < GW * GH; i++) water[i] = wb[i] > 0.55 ? 1 : 0;
  const forestS = blur(forest, GW, GH, 1, 1);

  // rivers: priority-flood from the outline, parent pointers = flow tree
  const parent = new Int32Array(GW * GH).fill(-1);
  const done = new Uint8Array(GW * GH);
  const order = new Int32Array(GW * GH); let no = 0;
  const heapI = new Int32Array(GW * GH * 2), heapV = new Float32Array(GW * GH * 2); let hn = 0;
  const push = (i, v) => { let k = hn++; while (k > 0) { const p = (k - 1) >> 1; if (heapV[p] <= v) break; heapI[k] = heapI[p]; heapV[k] = heapV[p]; k = p; } heapI[k] = i; heapV[k] = v; };
  const pop = () => { const top = heapI[0], tv = heapV[0]; const li = heapI[--hn], lv = heapV[hn]; let k = 0; for (;;) { let c = 2 * k + 1; if (c >= hn) break; if (c + 1 < hn && heapV[c + 1] < heapV[c]) c++; if (heapV[c] >= lv) break; heapI[k] = heapI[c]; heapV[k] = heapV[c]; k = c; } heapI[k] = li; heapV[k] = lv; return [top, tv]; };
  const filled = new Float32Array(GW * GH);
  for (let y = 1; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) {
    const i = y * GW + x; if (!inside[i]) continue;
    if (!inside[i - 1] || !inside[i + 1] || !inside[i - GW] || !inside[i + GW]) { push(i, elev[i]); done[i] = 1; filled[i] = elev[i]; }
  }
  const nb = [-1, 1, -GW, GW, -GW - 1, -GW + 1, GW - 1, GW + 1];
  while (hn) {
    const [i, v] = pop(); order[no++] = i;
    for (const d of nb) {
      const n = i + d; if (done[n] || !inside[n]) continue;
      done[n] = 1; parent[n] = i;
      filled[n] = Math.max(elev[n], v + 0.01); push(n, filled[n]);
    }
  }
  const acc = new Float32Array(GW * GH);
  for (let k = no - 1; k >= 0; k--) { const i = order[k]; acc[i] += 1; if (parent[i] >= 0) acc[parent[i]] += acc[i]; }

  return { GW, GH, elev, inside, slope, forest: forestS, field, rock, water, acc, parent, alta, zl: zls, zw: zws };
}

// Extract river polylines (ground px) with accumulation above `thr`; main stems first.
export function riverLines(gr, thr) {
  const { GW, GH, acc, parent } = gr;
  const children = new Map();
  for (let i = 0; i < GW * GH; i++) if (acc[i] >= thr && parent[i] >= 0) {
    const p = parent[i]; if (!children.has(p)) children.set(p, []); children.get(p).push(i);
  }
  // outlets: river cells whose parent is -1 (boundary) — take the biggest few
  const lines = [];
  const used = new Uint8Array(GW * GH);
  const trace = (start) => { // go upstream along max-acc child
    const pts = [start]; let c = start; used[c] = 1;
    for (;;) {
      const ch = children.get(c); if (!ch) break;
      let best = -1, bv = 0; for (const k of ch) if (!used[k] && acc[k] > bv) { bv = acc[k]; best = k; }
      if (best < 0) break; used[best] = 1; pts.push(best); c = best;
    }
    return pts;
  };
  const outlets = [];
  for (let i = 0; i < GW * GH; i++) if (acc[i] >= thr && parent[i] < 0) outlets.push(i);
  outlets.sort((a, b) => acc[b] - acc[a]);
  const queue = outlets.slice(0, 6).map((i) => ({ i, rank: 0 }));
  while (queue.length) {
    queue.sort((a, b) => acc[b.i] - acc[a.i]);
    const { i } = queue.shift(); if (used[i] && lines.length) { /* already part */ }
    const pts = trace(i); if (parent[i] >= 0) pts.unshift(parent[i]);
    if (pts.length > 6) lines.push({ cells: pts, acc: acc[i] });
    for (const c of pts) { const ch = children.get(c); if (ch) for (const k of ch) if (!used[k] && acc[k] >= thr) queue.push({ i: k }); }
  }
  return lines.map((l) => ({ acc: l.acc, pts: l.cells.map((c) => [c % GW + 0.5, Math.floor(c / GW) + 0.5]) }));
}
