// The valley as an oblique pictorial view on the cloth's weave grid.
// Plan position comes from web-mercator, turned so the valley runs up the
// cloth (we look north-east, up the Segre), squashed a little, and every
// point is lifted by its elevation so the mountains stand up. Columns are
// filled front to back, which gives proper overlaps for free.
import { MW, MH, lngToPx, latToPy, ROOT } from './load.mjs';
import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';

export const PXM = 56.4; // metres per mosaic pixel at this latitude
export const AZ = (55 * Math.PI) / 180; // compass bearing that points up the cloth
const CA = Math.cos(AZ), SA = Math.sin(AZ);
export const NONE = 0, FIELD = 1, MEADOW = 2, FOREST = 3, ROCK = 4, SNOW = 5, WATER = 6;

export const hash = (x, y, s = 0) => {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 974711)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export const vnoise = (x, y, s = 0) => {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
};

function maskedBlur(src, mask, r, passes = 2) {
  let a = Float32Array.from(src);
  const tmp = new Float32Array(MW * MH);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      let s = 0, n = 0;
      for (let d = -r; d <= r; d++) { const xx = x + d; if (xx < 0 || xx >= MW) continue; const i = y * MW + xx; if (mask[i]) { s += a[i]; n++; } }
      tmp[y * MW + x] = n ? s / n : 0;
    }
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      let s = 0, n = 0;
      for (let d = -r; d <= r; d++) { const yy = y + d; if (yy < 0 || yy >= MH) continue; const i = yy * MW + x; if (mask[i]) { s += tmp[i]; n++; } }
      a[y * MW + x] = n ? s / n : 0;
    }
  }
  return a;
}

export function prepare(ground) {
  const { height, inside, known, photo } = ground;
  const N = MW * MH;
  const hs = maskedBlur(height, inside, 1, 1);
  const hb = maskedBlur(height, inside, 2, 2);
  // --- forest from the orthophoto, normalised per side of the border (the two
  // national photo sets have very different colour casts)
  const muni = JSON.parse(fs.readFileSync(ROOT + 'public/data/municipalities.geojson'));
  const cv = createCanvas(MW, MH), cx = cv.getContext('2d');
  cx.fillStyle = '#000'; cx.fillRect(0, 0, MW, MH); cx.fillStyle = '#fff';
  for (const f of muni.features) {
    if (f.properties.sector !== 'alta') continue;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) {
      cx.beginPath();
      for (const ring of poly) { ring.forEach(([lng, lat], i) => (i ? cx.lineTo(lngToPx(lng), latToPy(lat)) : cx.moveTo(lngToPx(lng), latToPy(lat)))); cx.closePath(); }
      cx.fill('evenodd');
    }
  }
  const alta = cx.getImageData(0, 0, MW, MH).data;
  const st = [new Float64Array(7), new Float64Array(7)];
  for (let i = 0; i < N; i++) {
    if (!inside[i] || !known[i]) continue;
    const s = st[alta[i * 4] > 128 ? 1 : 0]; s[0]++;
    for (let c = 0; c < 3; c++) { const v = photo[i * 3 + c]; s[1 + c] += v; s[4 + c] += v * v; }
  }
  const stats = st.map((s) => ({ mean: [1, 2, 3].map((c) => s[c] / s[0]), sd: [1, 2, 3].map((c) => Math.sqrt(s[3 + c] / s[0] - (s[c] / s[0]) ** 2)) }));
  const dark = new Float32Array(N), warm = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    if (!inside[i] || !known[i]) continue;
    const s = stats[alta[i * 4] > 128 ? 1 : 0];
    const n = [0, 1, 2].map((c) => (photo[i * 3 + c] - s.mean[c]) / s.sd[c]);
    dark[i] = (n[0] + n[1] + n[2]) / 3 < -0.5 ? 1 : 0;
    warm[i] = n[0] - n[1]; // redder than usual = ripe or ploughed field
  }
  const forest = maskedBlur(dark, inside, 1, 2), warmB = maskedBlur(warm, inside, 2, 1);
  // --- lakes: dead-flat patches of the elevation model
  const lake = new Uint8Array(N), seen = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (seen[i] || !inside[i]) continue;
    const h = height[i], st2 = [i], cells = [];
    seen[i] = 1;
    while (st2.length) {
      const j = st2.pop(); cells.push(j);
      for (const d of [1, -1, MW, -MW]) { const k = j + d; if (k < 0 || k >= N || seen[k] || !inside[k]) continue; if (Math.abs(height[k] - h) < 0.05) { seen[k] = 1; st2.push(k); } }
    }
    if (cells.length >= 25 && h > 1500) for (const j of cells) lake[j] = 1;
  }
  { // the lake of Puigcerdà is too small for the model: draw it in
    const lx = lngToPx(1.9287), ly = latToPy(42.4352);
    for (let y = Math.floor(ly - 3); y <= ly + 3; y++) for (let x = Math.floor(lx - 3); x <= lx + 3; x++) if (Math.hypot(x + 0.5 - lx, y + 0.5 - ly) < 2.6) lake[y * MW + x] = 1;
  }
  // --- light and slope
  const shade = new Float32Array(N), rise = new Float32Array(N), slope = new Float32Array(N);
  const right = [CA, SA], up = [SA, -CA];
  let lx = 0.9 * right[0] + 0.45 * up[0], ly = 0.9 * right[1] + 0.45 * up[1];
  const ll = Math.hypot(lx, ly); lx /= ll; ly /= ll;
  const el = (38 * Math.PI) / 180, L = [lx * Math.cos(el), ly * Math.cos(el), Math.sin(el)];
  for (let y = 2; y < MH - 2; y++) for (let x = 2; x < MW - 2; x++) {
    const i = y * MW + x;
    if (!inside[i]) continue;
    const ok = (j) => (inside[j] ? hb[j] : hb[i]);
    const gx = (ok(i + 2) - ok(i - 2)) / (4 * PXM), gy = (ok(i + 2 * MW) - ok(i - 2 * MW)) / (4 * PXM);
    const zx = 1.5, nx = -gx * zx, ny = -gy * zx, nl = Math.hypot(nx, ny, 1);
    shade[i] = (nx * L[0] + ny * L[1] + L[2]) / nl;
    rise[i] = gx * CA + gy * SA;
    slope[i] = Math.hypot(gx, gy);
  }
  return { height, inside, hs, hb, forest, warm: warmB, lake, shade, rise, slope };
}

// Flow accumulation: drain every cell towards the territory edge through the
// lowest path (priority flood), then count what passes through each cell.
export function rivers(t, threshold) {
  const { height, inside } = t;
  const N = MW * MH, to = new Int32Array(N).fill(-2), order = [];
  const heap = []; // binary heap of [prio, idx]
  const push = (p, i) => { heap.push([p, i]); let k = heap.length - 1; while (k > 0) { const q = (k - 1) >> 1; if (heap[q][0] <= heap[k][0]) break; [heap[q], heap[k]] = [heap[k], heap[q]]; k = q; } };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) { heap[0] = last; let k = 0; for (;;) { let m = k; const a = 2 * k + 1, b = a + 1; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (b < heap.length && heap[b][0] < heap[m][0]) m = b; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } }
    return top;
  };
  const nb = [-1, 1, -MW, MW, -MW - 1, -MW + 1, MW - 1, MW + 1];
  for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) {
    const i = y * MW + x;
    if (!inside[i]) continue;
    if (!inside[i - 1] || !inside[i + 1] || !inside[i - MW] || !inside[i + MW]) { to[i] = -1; push(height[i], i); }
  }
  while (heap.length) {
    const [p, i] = pop(); order.push(i);
    for (const d of nb) { const j = i + d; if (!inside[j] || to[j] !== -2) continue; to[j] = i; push(Math.max(height[j], p), j); }
  }
  const acc = new Float32Array(N).fill(1);
  for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; if (to[i] >= 0) acc[to[i]] += acc[i]; }
  // channels, traced upstream from each outlet along the biggest branch
  const ins = new Map();
  for (const i of order) if (acc[i] >= threshold && to[i] >= 0 && acc[to[i]] >= threshold) { if (!ins.has(to[i])) ins.set(to[i], []); ins.get(to[i]).push(i); }
  const lines = [], stack = [];
  for (const i of order) if (acc[i] >= threshold && to[i] === -1) stack.push([i, null]);
  while (stack.length) {
    const [start, from] = stack.pop();
    const line = from === null ? [] : [from];
    let i = start;
    for (;;) {
      line.push(i);
      const up = (ins.get(i) || []).sort((a, b) => acc[b] - acc[a]);
      if (!up.length) break;
      for (let k = 1; k < up.length; k++) stack.push([up[k], i]);
      i = up[0];
    }
    if (line.length > 6) lines.push(line.map((j) => ({ x: (j % MW) + 0.5, y: Math.floor(j / MW) + 0.5, acc: acc[j] })));
  }
  return lines;
}

// Projects the territory onto LW columns of cells. Returns per-cell plan
// position/elevation, or a "face" where the cut edge of the territory shows.
export function project(t, LW, F, EX, E0) {
  const { inside, hs } = t;
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    if (!inside[y * MW + x]) continue;
    const u = x * CA + y * SA, v = -x * SA + y * CA;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  u1 += 0.01;
  const s = (u1 - u0) / LW, k = EX / (PXM * s);
  const RO = 90, RA = Math.ceil(((v1 - v0) / s) * F) + RO + 30;
  const cX = new Float32Array(LW * RA), cY = new Float32Array(LW * RA), cE = new Float32Array(LW * RA), cK = new Uint8Array(LW * RA);
  const bil = (a, x, y) => {
    const xi = Math.floor(x - 0.5), yi = Math.floor(y - 0.5), fx = x - 0.5 - xi, fy = y - 0.5 - yi, i = yi * MW + xi;
    const w = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy], id = [i, i + 1, i + MW, i + MW + 1];
    let sum = 0, n = 0;
    for (let q = 0; q < 4; q++) if (inside[id[q]]) { sum += a[id[q]] * w[q]; n += w[q]; }
    return n ? sum / n : 0;
  };
  for (let c = 0; c < LW; c++) {
    const u = u0 + (c + 0.5) * s;
    let next = RA - 1, was = false;
    for (let v = v1 + 2; v >= v0 - 2; v -= 0.3) {
      const x = u * CA - v * SA, y = u * SA + v * CA;
      const xi = Math.floor(x), yi = Math.floor(y);
      if (xi < 1 || yi < 1 || xi >= MW - 1 || yi >= MH - 1 || !inside[yi * MW + xi]) { was = false; continue; }
      const e = bil(hs, x, y), base = ((v - v0) / s) * F + RO, sy = base - (e - E0) * k;
      if (!was) {
        next = Math.min(next, Math.floor(base - 0.5));
        while (next + 0.5 >= sy && next >= 0) { const i = next * LW + c; cK[i] = 2; cX[i] = x; cY[i] = y; cE[i] = E0 + (base - (next + 0.5)) / k; next--; }
      } else {
        while (next + 0.5 >= sy && next >= 0) { const i = next * LW + c; cK[i] = 1; cX[i] = x; cY[i] = y; cE[i] = e; next--; }
      }
      was = true;
    }
  }
  let r0 = RA, r1 = 0;
  for (let r = 0; r < RA; r++) for (let c = 0; c < LW; c++) if (cK[r * LW + c]) { r0 = Math.min(r0, r); r1 = Math.max(r1, r); }
  const LH = r1 - r0 + 1, cut = (a) => a.slice(r0 * LW, (r1 + 1) * LW);
  // plan (mosaic px, elevation) -> land-local cell coordinates
  const toCell = (x, y, e) => { const u = x * CA + y * SA, v = -x * SA + y * CA; return [(u - u0) / s, ((v - v0) / s) * F + RO - (e - E0) * k - r0]; };
  return { LW, LH, s, k, cX: cut(cX), cY: cut(cY), cE: cut(cE), cK: cut(cK), toCell, bil: (a, x, y) => bil(a, x, y) };
}
