// Painter: turns DEM + land-cover classes into a soft watercolour-gouache plan view (2x z11 grid),
// with painted rivers, tree dabs, poplars, red-roofed villages and flocks. Output: base.webp
// usage: node scripts/propostes/pluja/paint.mjs <scratchDir>
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createCanvas } from '@napi-rs/canvas';
import { blur, fbm, vnoise, rng, savePng, lngLatToZ11 } from './lib.mjs';

const SCR = process.argv[2];
const OUT = 'public/propostes/pluja/data';
const meta = JSON.parse(fs.readFileSync(`${OUT}/meta.json`, 'utf8'));
const { x0, y0, W, H } = meta;
const S = 2, W2 = W * S, H2 = H * S, N2 = W2 * H2;
const raw = fs.readFileSync(`${SCR}/class.bin`);
let off = raw.byteOffset;
const take = (T, n) => { const a = new T(raw.buffer.slice(off, off + n * T.BYTES_PER_ELEMENT)); off += n * T.BYTES_PER_ELEMENT; return a; };
const CL = take(Uint8Array, N2), VAR = take(Float32Array, N2), E2 = take(Float32Array, N2), LA2 = take(Float32Array, N2);
const IN2 = take(Float32Array, N2), DOM2 = take(Float32Array, N2), SL = take(Float32Array, N2);
const rand = rng(20260913);
const T0 = Date.now(); const lap = (m) => console.log(`[${((Date.now() - T0) / 1000).toFixed(1)}s] ${m}`);

const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
function ramp(stops, t) {
  t = Math.max(0, Math.min(1, t));
  for (let k = 1; k < stops.length; k++) if (t <= stops[k][0]) {
    const [t0, c0] = stops[k - 1], [t1, c1] = stops[k]; const u = (t - t0) / (t1 - t0);
    return [c0[0] + (c1[0] - c0[0]) * u, c0[1] + (c1[1] - c0[1]) * u, c0[2] + (c1[2] - c0[2]) * u];
  }
  return stops[stops.length - 1][1];
}
const P = {
  field: [[0, hex('#6aa852')], [0.3, hex('#8fc65a')], [0.55, hex('#b4d468')], [0.78, hex('#d3d785')], [1, hex('#e8d592')]],
  meadow: [[0, hex('#5fa456')], [0.45, hex('#88c25c')], [0.8, hex('#acd36a')], [1, hex('#c2da78')]],
  forest: [[0, hex('#1d5045')], [0.6, hex('#285f4b')], [1, hex('#356f50')]],
  alpine: [[0, hex('#9cbd68')], [0.5, hex('#bcc878')], [0.85, hex('#cfc488')], [1, hex('#d9c99a')]],
  rock: [[0, hex('#a79fb4')], [0.6, hex('#c7bcc0')], [1, hex('#ddd2cc')]],
  lake: [[0, hex('#3d84c4')], [1, hex('#5ea2d6')]],
};

// ---- 1. colour field ----
const col = new Float32Array(N2 * 3);
for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
  const i = y * W2 + x; const c = CL[i] || 2; const e = E2[i];
  const n1 = fbm(x / 70, y / 70, 3, 1), n2 = vnoise(x / 9, y / 9, 7);
  let v = VAR[i] * 0.8 + n1 * 0.2 + 0.02 + (n2 - 0.5) * 0.05;
  let rgb;
  if (c === 1) rgb = ramp(P.field, v);
  else if (c === 2) rgb = ramp(P.meadow, v + (e - 1500) / 2500);
  else if (c === 3) rgb = ramp(P.forest, v);
  else if (c === 4) rgb = ramp(P.alpine, v * 0.8 + (e - 2200) / 1400);
  else if (c === 5) rgb = ramp(P.rock, v);
  else rgb = ramp(P.lake, v);
  col[i * 3] = rgb[0]; col[i * 3 + 1] = rgb[1]; col[i * 3 + 2] = rgb[2];
}
// ---- 1b. the plain as a patchwork of parcels (meadows, hay, stubble) with hedgerows ----
const VB = blur(VAR, W2, H2, 3, 1);
const HEDGE = new Float32Array(N2);
const parcelC = ['#6fae55', '#86c05a', '#9bcb62', '#b3d46a', '#c6da7e', '#d5d58a', '#e2cf8e', '#a9cf6a', '#7cb858'].map(hex);
for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
  const i = y * W2 + x; const c = CL[i];
  if (!(c === 1 || (c === 2 && E2[i] < 1650 && SL[i] < 0.2))) continue;
  // orientation districts (their seams read as lanes); a gentle warp keeps the parcels organic
  const zn = fbm(x / 260, y / 260, 2, 77), zone = zn < 0.42 ? 0 : zn < 0.58 ? 1 : 2;
  const a = [0.42, -0.55, 1.15][zone], CU = [19, 23, 17][zone], CV = [10, 12, 9][zone];
  const ca = Math.cos(a), sa = Math.sin(a);
  const wx = x + (fbm(x / 90, y / 90, 2, 31) - 0.5) * 22, wy = y + (fbm(x / 90, y / 90, 2, 37) - 0.5) * 22;
  const u = (wx * ca + wy * sa) / CU, v = (-wx * sa + wy * ca) / CV;
  const iu = Math.floor(u), iv = Math.floor(v);
  let d1 = 1e9, d2 = 1e9, id = 0;
  for (let dv = -1; dv <= 1; dv++) for (let du = -1; du <= 1; du++) {
    const cu = iu + du, cv = iv + dv;
    const pu = cu + 0.1 + vnoise(cu, cv, 1) * 0.8, pv = cv + 0.1 + vnoise(cu, cv, 2) * 0.8;
    const d = Math.hypot((u - pu) * CU, (v - pv) * CV);
    if (d < d1) { d2 = d1; d1 = d; id = cu * 7919 + cv * 104729 + zone * 15485863; } else if (d < d2) d2 = d;
  }
  const h = vnoise(id % 10007, (id / 10007) | 0, 3);
  const t = Math.max(0, Math.min(0.999, VB[i] * 0.35 + h * 0.85 - 0.12 + (E2[i] - 1300) / 2500));
  const k = t * (parcelC.length - 1), k0 = Math.floor(k), f = k - k0;
  const c0 = parcelC[k0], c1 = parcelC[Math.min(parcelC.length - 1, k0 + 1)];
  let r = c0[0] + (c1[0] - c0[0]) * f, g = c0[1] + (c1[1] - c0[1]) * f, b = c0[2] + (c1[2] - c0[2]) * f;
  // mowing stripes on some parcels, a gentle wash inside each
  const stripe = h > 0.55 ? Math.sin(u * CU * 1.3) * 0.025 : 0;
  const wash = (vnoise(x / 6, y / 6, 13) - 0.5) * 0.04;
  r *= 1 + stripe + wash; g *= 1 + stripe + wash; b *= 1 + stripe + wash;
  const edge = Math.max(0, Math.min(1, 1.3 - (d2 - d1) / 1.3)); // close to a parcel border
  HEDGE[i] = vnoise(Math.abs(id) % 3001, 7, 21) > 0.5 ? edge : 0;
  col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b;
}
// soften class boundaries (wet-in-wet), then pigment-rim accent (unsharp at wash scale)
function blur3(a, r, p) {
  const out = new Float32Array(N2 * 3);
  for (let ch = 0; ch < 3; ch++) {
    const t = new Float32Array(N2); for (let i = 0; i < N2; i++) t[i] = a[i * 3 + ch];
    const b = blur(t, W2, H2, r, p); for (let i = 0; i < N2; i++) out[i * 3 + ch] = b[i];
  }
  return out;
}
let soft = blur3(col, 1, 1);
const wide = blur3(soft, 4, 2);
for (let i = 0; i < N2 * 3; i++) col[i] = soft[i] + (soft[i] - wide[i]) * 0.55;
for (let i = 0; i < N2; i++) if (HEDGE[i] > 0) { // hedgerows: deeper green lines between parcels
  const k = HEDGE[i] * 0.42;
  col[i * 3] += (0.20 - col[i * 3]) * k; col[i * 3 + 1] += (0.44 - col[i * 3 + 1]) * k; col[i * 3 + 2] += (0.22 - col[i * 3 + 2]) * k;
}

lap('colour field');
// ---- 2. relief light: warm sun from the south-west-ish top-left, blue-violet shade ----
const EX = 1.7, PX = 30;
let L = [-0.55, -0.62, 0.72]; { const l = Math.hypot(...L); L = L.map((v) => v / l); }
const flatD = L[2];
const Es = blur(E2, W2, H2, 1, 1);
const SH = new Float32Array(N2), GXa = new Float32Array(N2), GYa = new Float32Array(N2);
for (let y = 1; y < H2 - 1; y++) for (let x = 1; x < W2 - 1; x++) {
  const i = y * W2 + x;
  const dx = (Es[i + 1] - Es[i - 1]) / (2 * PX) * EX, dy = (Es[i + W2] - Es[i - W2]) / (2 * PX) * EX;
  const nl = Math.hypot(dx, dy, 1); GXa[i] = dx; GYa[i] = dy;
  SH[i] = (-dx * L[0] - dy * L[1] + L[2]) / nl / flatD;
}
const SHs = blur(SH, W2, H2, 1, 1);
const warm = hex('#fff3c4'), cool = hex('#5a5fae');
for (let i = 0; i < N2; i++) {
  const s = SHs[i];
  let r = col[i * 3], g = col[i * 3 + 1], b = col[i * 3 + 2];
  if (s < 1) {
    const k = Math.min(1, (1 - s) * 1.05);
    // multiply toward blue-violet (never grey)
    r = r * (1 - k * 0.62) + cool[0] * r * k * 0.5; g = g * (1 - k * 0.55) + cool[1] * g * k * 0.45; b = b * (1 - k * 0.25) + cool[2] * k * 0.12;
  } else {
    const k = Math.min(0.5, (s - 1) * 0.9);
    r = r + (warm[0] - r) * k; g = g + (warm[1] - g) * k; b = b + (warm[2] - b) * k * 0.7;
  }
  // snow on the highest, shaded faces
  const e = E2[i];
  if (e > 2700) {
    const sn = (e - 2700) / 180 + (1 - s) * 1.2 + (vnoise(i % W2 / 5, i / W2 / 5, 3) - 0.5) * 1.1 - 0.9;
    if (sn > 0) { const t = Math.min(1, sn * 2.5); const sc = s < 1 ? [0.82, 0.86, 0.98] : [0.99, 0.99, 1]; r += (sc[0] - r) * t; g += (sc[1] - g) * t; b += (sc[2] - b) * t; }
  }
  col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b;
}

lap('relief');
// ---- 3. watercolour washes, granulation ----
for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
  const i = y * W2 + x;
  const w = (fbm(x / 160, y / 160, 3, 11) - 0.5) * 0.16;   // big wash variation
  const bloom = Math.max(0, fbm(x / 38, y / 38, 3, 23) - 0.62) * 0.5; // backrun blooms lighten
  const gr = (vnoise(x / 1.4, y / 1.4, 31) - 0.5) * 0.05 * (1.4 - Math.min(1.2, SHs[i]));
  const hue = (fbm(x / 220, y / 220, 2, 41) - 0.5) * 0.08; // warm/cool drift
  let brush = 0;
  if (CL[i] !== 3 && CL[i] !== 6) { // brush strokes laid along the contour lines
    const gl = Math.hypot(GXa[i], GYa[i]);
    if (gl > 0.04) { const cx = -GYa[i] / gl, cy = GXa[i] / gl; brush = (vnoise((x * cx + y * cy) / 16, (-x * cy + y * cx) / 2.2, 91) - 0.5) * 0.09 * Math.min(1, gl * 3); }
  }
  { // soften toward the warm light: a little less saturation, a little cream
    const l = 0.3 * col[i * 3] + 0.59 * col[i * 3 + 1] + 0.11 * col[i * 3 + 2];
    for (let ch = 0; ch < 3; ch++) col[i * 3 + ch] = (l + (col[i * 3 + ch] - l) * 0.86) * 0.93 + warm[ch] * 0.07;
  }
  let r = col[i * 3], g = col[i * 3 + 1], b = col[i * 3 + 2];
  const m = 1 + w - gr + brush;
  r = r * m + bloom * (1 - r) + hue * 0.6; g = g * m + bloom * (1 - g); b = b * m + bloom * (1 - b) - hue * 0.4;
  col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b;
}

lap('washes');
// ---- 4. put into canvas, then paint strokes ----
const cv = createCanvas(W2, H2), g = cv.getContext('2d');
{
  const id = g.createImageData(W2, H2);
  for (let i = 0; i < N2; i++) {
    id.data[i * 4] = Math.max(0, Math.min(255, col[i * 3] * 255));
    id.data[i * 4 + 1] = Math.max(0, Math.min(255, col[i * 3 + 1] * 255));
    id.data[i * 4 + 2] = Math.max(0, Math.min(255, col[i * 3 + 2] * 255));
    id.data[i * 4 + 3] = 255;
  }
  g.putImageData(id, 0, 0);
}
const at = (x, y) => { const xi = Math.max(0, Math.min(W2 - 1, x | 0)), yi = Math.max(0, Math.min(H2 - 1, y | 0)); return yi * W2 + xi; };

// villages first known (to keep trees out of them)
const places = JSON.parse(fs.readFileSync('public/data/places.geojson', 'utf8')).features;
const vill = [];
for (const f of places) {
  const p = f.properties; if (!['village', 'town', 'hamlet', 'neighbourhood', 'isolated_dwelling'].includes(p.kind)) continue;
  const [gx, gy] = lngLatToZ11(...f.geometry.coordinates);
  const X = (gx - x0) * S, Y = (gy - y0) * S;
  const n = p.priority >= 4 ? 120 : p.priority === 3 ? 44 : p.priority === 2 ? 20 : p.kind === 'neighbourhood' ? 9 : 7;
  vill.push({ X, Y, n, r: 1.9 * Math.sqrt(n) + 2, p });
}
const nearVillage = (x, y, pad = 1) => vill.some((v) => (x - v.X) ** 2 + (y - v.Y) ** 2 < (v.r * pad) ** 2);

// rivers
const rivers = JSON.parse(fs.readFileSync(`${SCR}/rivers.json`, 'utf8'));
function chaikin(pts, it) {
  for (let k = 0; k < it; k++) {
    const o = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2] * 0.75 + b[2] * 0.25]);
      o.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, a[2] * 0.25 + b[2] * 0.75]);
    }
    o.push(pts[pts.length - 1]); pts = o;
  }
  return pts;
}
const rl = rivers.map((l) => chaikin(l.map(([x, y, a]) => [x * S, y * S, a]), 2));
const width = (a) => Math.max(0, 0.35 + 1.05 * Math.log10(a / 120) + Math.max(0, Math.log10(a / 20000)) * 1.3);
g.lineCap = 'round'; g.lineJoin = 'round';
function strokeRivers(colour, wmul, wadd, minA, alphaFn) {
  const buckets = new Map();
  for (const line of rl) for (let i = 0; i < line.length - 1; i++) {
    const a = line[i][2]; if (a < minA) continue;
    const w = Math.round((width(a) * wmul + wadd) * 4) / 4; if (w <= 0) continue;
    const al = Math.round(alphaFn(a) * 20) / 20;
    const key = w + '|' + al; if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(line[i], line[i + 1]);
  }
  g.strokeStyle = colour;
  for (const [key, segs] of buckets) {
    const [w, al] = key.split('|').map(Number);
    g.globalAlpha = al; g.lineWidth = w; g.beginPath();
    for (let k = 0; k < segs.length; k += 2) { g.moveTo(segs[k][0], segs[k][1]); g.lineTo(segs[k + 1][0], segs[k + 1][1]); }
    g.stroke();
  }
  g.globalAlpha = 1;
}
// riparian lushness, then the water itself (delicate for brooks, a light core for the big rivers)
strokeRivers('#86c463', 1, 4.5, 2500, (a) => Math.min(0.3, 0.1 + Math.log10(a / 2500) * 0.1));
strokeRivers('#4a92cf', 0.95, 0.15, 300, (a) => Math.min(0.92, 0.32 + Math.log10(a / 300) * 0.3));
strokeRivers('#a9d8f2', 0.42, 0, 6000, () => 0.6);
lap('rivers stroked');
// lakes: Estany de Puigcerdà (too small to be classified)
{
  const [gx, gy] = lngLatToZ11(1.9255, 42.4358); const X = (gx - x0) * S, Y = (gy - y0) * S;
  g.fillStyle = '#3f86c6'; g.beginPath(); g.ellipse(X, Y, 3.2, 2.2, -0.4, 0, 7); g.fill();
  g.fillStyle = '#9fd0ee'; g.beginPath(); g.ellipse(X - 0.8, Y - 0.6, 1.4, 0.8, -0.4, 0, 7); g.fill();
}
// lake rims (light shore + dark pigment edge)
{
  const id = g.getImageData(0, 0, W2, H2);
  for (let y = 1; y < H2 - 1; y++) for (let x = 1; x < W2 - 1; x++) {
    const i = y * W2 + x; if (CL[i] !== 6) continue;
    const edge = CL[i - 1] !== 6 || CL[i + 1] !== 6 || CL[i - W2] !== 6 || CL[i + W2] !== 6;
    const k = i * 4;
    if (edge) { id.data[k] = 150; id.data[k + 1] = 205; id.data[k + 2] = 230; }
    else { const s = Math.sin(x * 0.5 + y * 0.2) * 0.5 + 0.5; id.data[k] += s * 14; id.data[k + 1] += s * 16; id.data[k + 2] += s * 10; }
  }
  g.putImageData(id, 0, 0);
}

lap('lakes');
// From here on we paint straight into the pixel buffer (much faster than thousands of canvas paths).
const PIX = g.getImageData(0, 0, W2, H2);
const PD = PIX.data;
const rgbOf = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
function disc(x, y, r, c, al) {
  const xa = Math.max(0, Math.floor(x - r - 1)), xb = Math.min(W2 - 1, Math.ceil(x + r + 1));
  const ya = Math.max(0, Math.floor(y - r - 1)), yb = Math.min(H2 - 1, Math.ceil(y + r + 1));
  for (let py = ya; py <= yb; py++) for (let px = xa; px <= xb; px++) {
    const d = Math.hypot(px + 0.5 - x, py + 0.5 - y); const cov = Math.max(0, Math.min(1, r - d + 0.5));
    if (cov <= 0) continue; const k = (py * W2 + px) * 4, a = cov * al;
    PD[k] += (c[0] - PD[k]) * a; PD[k + 1] += (c[1] - PD[k + 1]) * a; PD[k + 2] += (c[2] - PD[k + 2]) * a;
  }
}
function quad(pts, c, al) { // convex quad (rotated rect) with ~AA by 2x2 supersampling
  let xa = 1e9, xb = -1e9, ya = 1e9, yb = -1e9;
  for (const [x, y] of pts) { xa = Math.min(xa, x); xb = Math.max(xb, x); ya = Math.min(ya, y); yb = Math.max(yb, y); }
  xa = Math.max(0, Math.floor(xa)); ya = Math.max(0, Math.floor(ya)); xb = Math.min(W2 - 1, Math.ceil(xb)); yb = Math.min(H2 - 1, Math.ceil(yb));
  const inside = (x, y) => { let sgn = 0; for (let k = 0; k < pts.length; k++) { const [ax, ay] = pts[k], [bx, by] = pts[(k + 1) % pts.length]; const cr = (bx - ax) * (y - ay) - (by - ay) * (x - ax); if (cr === 0) continue; const sg = cr > 0 ? 1 : -1; if (!sgn) sgn = sg; else if (sg !== sgn) return 0; } return 1; };
  for (let py = ya; py <= yb; py++) for (let px = xa; px <= xb; px++) {
    const cov = (inside(px + 0.25, py + 0.25) + inside(px + 0.75, py + 0.25) + inside(px + 0.25, py + 0.75) + inside(px + 0.75, py + 0.75)) / 4;
    if (!cov) continue; const k = (py * W2 + px) * 4, a = cov * al;
    PD[k] += (c[0] - PD[k]) * a; PD[k + 1] += (c[1] - PD[k + 1]) * a; PD[k + 2] += (c[2] - PD[k + 2]) * a;
  }
}
// ---- trees: forest dabs (bucketed paths for speed) ----
const shadowP = [], crownP = [[], [], [], [], []], hiP = [[], [], [], []];
const crownC = ['#1b4a40', '#215546', '#28604b', '#2f6b4f', '#366f4c'];
const hiC = ['#3f7f55', '#4f8f5a', '#64a35f', '#7bb565'];
function tree(x, y, r, bright) {
  shadowP.push([x + r * 0.7, y + r * 0.75, r * 1.05]);
  const ci = Math.max(0, Math.min(4, Math.floor(bright * 5)));
  crownP[ci].push([x, y, r]);
  const hi = Math.max(0, Math.min(3, Math.floor(bright * 4 + rand() * 0.9 - 0.2)));
  hiP[hi].push([x - r * 0.35, y - r * 0.38, r * 0.52]);
}
for (let y = 2; y < H2 - 2; y += 1) for (let x = 2; x < W2 - 2; x += 1) {
  const i = y * W2 + x; const c = CL[i];
  let dens = c === 3 ? 0.16 : c === 2 ? 0.00035 : c === 1 ? 0.0001 : c === 4 ? 0.00012 : 0;
  if (HEDGE[i] > 0.7 && c !== 3) dens = 0.045;
  if (IN2[i] < 0.3) dens = 0;
  if (!dens || rand() > dens) continue;
  const jx = x + rand() - 0.5, jy = y + rand() - 0.5;
  if (c !== 3 && nearVillage(jx, jy, 0.9)) continue;
  if (c === 3 && nearVillage(jx, jy, 0.7)) continue;
  const s = SHs[i];
  const n = c === 3 || HEDGE[i] > 0.7 ? 1 : 3 + Math.floor(rand() * 5); // meadow trees grow in little copses
  for (let k = 0; k < n; k++) {
    const r = (c === 3 ? 1.25 : 1.05) + rand() * 0.75;
    const tx = jx + (k ? (rand() - 0.5) * 6 : 0), ty = jy + (k ? (rand() - 0.5) * 5 : 0);
    tree(tx, ty, r, Math.max(0, Math.min(0.99, (s - 0.55) * 0.9 + rand() * 0.35)));
  }
}
// poplars along the bigger rivers on the plain (rows on both banks)
for (const line of rl) for (let i = 0; i < line.length - 1; i++) {
  const [ax, ay, a] = line[i]; if (a < 3000) continue;
  if (E2[at(ax, ay)] > 1400) continue;
  const [bx, by] = line[i + 1]; const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1;
  const nx = -dy / l, ny = dx / l, w = width(a) / 2 + 1.8;
  for (const side of [-1, 1]) {
    if (rand() < 0.72 || Math.sin(i * 0.45 + side) < -0.2) continue;
    const px = ax + nx * w * side + (rand() - 0.5) * 0.8, py = ay + ny * w * side + (rand() - 0.5) * 0.8;
    // poplar: slim, long SE shadow
    shadowP.push([px + 1.6, py + 1.8, 1.0], [px + 2.6, py + 2.9, 0.8]);
    crownP[3 + (rand() < 0.5 ? 1 : 0)].push([px, py, 0.95 + rand() * 0.25]);
    hiP[3].push([px - 0.35, py - 0.4, 0.45]);
  }
}
function fillCircles(list, style, alpha = 1) { const c = rgbOf(style); for (const [x, y, r] of list) disc(x, y, r, c, alpha); }
fillCircles(shadowP, '#2b2f6e', 0.22);
crownP.forEach((l, k) => fillCircles(l, crownC[k], 0.92));
hiP.forEach((l, k) => fillCircles(l, hiC[k], 0.75));
console.log('trees', crownP.reduce((s, l) => s + l.length, 0));

lap('trees');
// ---- villages: red roofs, white walls, a church tower ----
const roofs = { shadow: [], wall: [], lit: [[], [], []], shade: [[], [], []], tower: [], garden: [] };
const roofLit = ['#dd6a4a', '#e07d52', '#cf5b45'], roofShade = ['#a9443b', '#b4523f', '#9a3d3a'];
function rect(list, x, y, w, h, a) {
  const c = Math.cos(a), s = Math.sin(a);
  const pts = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([u, v]) => [x + u * c - v * s, y + u * s + v * c]);
  list.push(pts);
}
for (const v of vill) {
  const placed = [];
  const ang = rand() * Math.PI;
  const big = v.p.priority >= 3;
  roofs.garden.push([v.X, v.Y, v.r * 1.1]);
  let tries = 0;
  while (placed.length < v.n && tries++ < v.n * 30) {
    const rr = v.r * Math.sqrt(rand()) * (placed.length < 3 ? 0.3 : 1);
    const th = rand() * Math.PI * 2;
    const x = v.X + Math.cos(th) * rr, y = v.Y + Math.sin(th) * rr * 0.85;
    const i = at(x, y); if (SL[i] > 0.45 || CL[i] === 6 || DOM2[i] < 0.5) continue;
    const w = (big ? 2.6 : 2.3) + rand() * 1.4, h = 1.7 + rand() * 0.7;
    if (placed.some((q) => (q[0] - x) ** 2 + (q[1] - y) ** 2 < 7.5)) continue;
    placed.push([x, y]);
    const a = ang + (rand() < 0.5 ? 0 : Math.PI / 2) + (rand() - 0.5) * 0.25;
    rect(roofs.shadow, x + 0.9, y + 1.0, w + 0.3, h + 0.3, a);
    rect(roofs.wall, x + 0.15, y + 0.75, w, h, a);
    const k = Math.floor(rand() * 3);
    rect(roofs.shade[k], x, y, w, h, a);
    const c = Math.cos(a + Math.PI / 2), s = Math.sin(a + Math.PI / 2);
    rect(roofs.lit[k], x - c * h * 0.25, y - s * h * 0.25, w, h * 0.5, a);
  }
  if (placed.length) { const [x, y] = placed[0]; roofs.tower.push([x + 1.5, y - 1.2]); }
}
function fillPolys(list, style, alpha = 1) { const c = rgbOf(style); for (const p of list) quad(p, c, alpha); }
fillCircles(roofs.garden, '#e2d79a', 0.16);
fillPolys(roofs.shadow, '#3a3478', 0.3);
fillPolys(roofs.wall, '#f3ead6', 0.95);
roofs.shade.forEach((l, k) => fillPolys(l, roofShade[k]));
roofs.lit.forEach((l, k) => fillPolys(l, roofLit[k]));
for (const [x, y] of roofs.tower) {
  quad([[x + 0.6, y + 0.6], [x + 3.8, y + 0.6], [x + 3.8, y + 2.2], [x + 0.6, y + 2.2]], [58, 52, 120], 0.35);
  quad([[x - 1, y - 1], [x + 1, y - 1], [x + 1, y + 1], [x - 1, y + 1]], [239, 228, 203], 1);
  quad([[x - 1.2, y - 1], [x, y - 2.4], [x + 1.2, y - 1], [x, y - 1]], [124, 74, 90], 1);
}

lap('villages');
// ---- flocks: sheep on high pastures, cows on the plain ----
const sheep = [], sheepSh = [], cows = [], cowSh = [];
let flocks = 0, herds = 0, guard = 0;
while ((flocks < 60 || herds < 40) && guard++ < 200000) {
  const x = 4 + rand() * (W2 - 8), y = 4 + rand() * (H2 - 8); const i = at(x, y);
  if (IN2[i] < 0.9 || SL[i] > 0.4) continue;
  if (flocks < 60 && (CL[i] === 4 || (CL[i] === 2 && E2[i] > 1500))) {
    flocks++; const n = 6 + Math.floor(rand() * 16), sp = 2 + rand() * 3;
    for (let k = 0; k < n; k++) { const sx = x + (rand() - 0.5) * sp * 2, sy = y + (rand() - 0.5) * sp; sheep.push([sx, sy, 0.62]); sheepSh.push([sx + 0.45, sy + 0.5, 0.65]); }
  } else if (herds < 40 && (CL[i] === 1 || CL[i] === 2) && E2[i] < 1350 && !nearVillage(x, y, 1.2)) {
    herds++; const n = 3 + Math.floor(rand() * 6);
    for (let k = 0; k < n; k++) { const sx = x + (rand() - 0.5) * 6, sy = y + (rand() - 0.5) * 3; cows.push([sx, sy, 0.7]); cowSh.push([sx + 0.5, sy + 0.55, 0.75]); }
  }
}
fillCircles(sheepSh, '#3a3b7a', 0.3); fillCircles(sheep, '#fffdf3');
fillCircles(cowSh, '#3a3b7a', 0.3); fillCircles(cows, '#8a5a3c');
fillCircles(cows.map(([x, y]) => [x + 0.25, y - 0.2, 0.32]), '#f6efe0');

lap('flocks');
// ---- 5. territory edge: irregular wet edge with pigment rim ----
const id = PIX;
const INb = blur(IN2, W2, H2, 3, 2);
for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
  const i = y * W2 + x;
  const n = (fbm(x / 26, y / 26, 3, 51) - 0.5) * 0.5 + (vnoise(x / 4, y / 4, 61) - 0.5) * 0.12;
  const t = INb[i] + n;
  const a = Math.max(0, Math.min(1, (t - 0.38) / 0.18));
  const rim = Math.max(0, 1 - Math.abs(t - 0.6) / 0.16) * 0.22;
  const k = i * 4;
  id.data[k] *= 1 - rim; id.data[k + 1] *= 1 - rim * 0.8; id.data[k + 2] *= 1 - rim * 0.5;
  id.data[k + 3] = Math.round(a * 255);
}
const png = `${SCR}/base.png`;
savePng(png, W2, H2, id.data);
execFileSync('cwebp', ['-q', '86', '-alpha_q', '90', '-m', '6', '-sharp_yuv', png, '-o', `${OUT}/base.webp`], { stdio: 'inherit' });
console.log('done');
