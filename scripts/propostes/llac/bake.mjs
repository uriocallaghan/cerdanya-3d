// «Reflex» — offline baker for the painted lakeside panoramas.
// Ray-casts the real z11 DEM from a lakeside viewpoint (one column per azimuth, front-to-back
// "y-buffer" marching with curvature + refraction), splits the scene into three depth layers
// (near shore / mid slopes / far ridges) for parallax, and paints every pixel in flat gouache
// masses: land cover read from the orthophoto (forest vs meadow vs rock), elevation-driven snow,
// banded lambert light with violet shade, aerial perspective, rim light on ridges, brush grain,
// then stamps fir trees, villages, bell towers and the shepherd's hut as little painted sprites.
// Output: public/propostes/llac/pano/<view>-{far,mid,near}.webp + views.json (labels, metadata).
// Run from the repo root:  node scripts/propostes/llac/bake.mjs [viewId]
import { createCanvas, ImageData } from '@napi-rs/canvas';
import fs from 'node:fs';
import { loadDEM, loadMosaic, lngToPx, latToPy, pxToLng, pyToLat, W, H, MPP } from './dem.mjs';

const ROOT = 'public';
const OUT = 'public/propostes/llac/pano';
fs.mkdirSync(OUT, { recursive: true });
const ONLY = process.argv[2];

// ---------------------------------------------------------------- views
const VIEWS = [
  { id: 'bulloses', name: 'Estany de les Bulloses', sub: 'Carlit · 2000 m', lng: 1.9990, lat: 42.5655, lake: 2000, az: 290, span: 150,
    shoreMin: 420, shoreMax: 1500, trees: 'fir', hut: { az: 262 }, start: 274, farLift: 2.2, lily: 0.35, exagTarget: 470, sun: [195, 46], gam: 0.7 },
  { id: 'puigcerda', name: 'Estany de Puigcerdà', sub: 'Puigcerdà · 1214 m', lng: 1.9262, lat: 42.4377, lake: 1214, az: 178, span: 150,
    shoreMin: 150, shoreMax: 420, trees: 'park', hut: null, farLift: 0.5, lily: 1, exagTarget: 430, sun: [228, 50], gam: 0.7, tower: { lng: 1.9285, lat: 42.4316 } },
  { id: 'lanos', name: 'Estany de Lanós', sub: 'Carlit · 2200 m', lng: 1.9125, lat: 42.5960, lake: 2200, az: 210, span: 150,
    shoreMin: 380, shoreMax: 2400, trees: 'sparse', hut: { az: 196 }, start: 222, farLift: 1.2, snow: 2500, lily: 0.15, exagTarget: 480, sun: [160, 50], gam: 0.72 },
];
const PEAKS = [
  { name: 'Puig Carlit', lng: 1.9315, lat: 42.5708, alt: 2921, desc: 'El sostre de la Cerdanya, de granit, envoltat d\'una corona d\'estanys.' },
  { name: 'Puigmal', lng: 2.1169, lat: 42.3834, alt: 2913, desc: 'La gran esquena arrodonida que tanca la vall per llevant.' },
  { name: 'Tossa Plana de Lles', lng: 1.6775, lat: 42.4746, alt: 2916, desc: 'Cim ample i pelat sobre els prats d\'estiu de Lles.' },
  { name: "la Tosa d'Alp", lng: 1.8931, lat: 42.3210, alt: 2536, desc: 'La punta de llevant de la serra del Moixeró, sobre Alp i la Molina.' },
  { name: 'Serra del Cadí', lng: 1.7269, lat: 42.2834, alt: 2647, desc: 'La gran muralla calcària que tanca la Cerdanya pel sud.' },
  { name: "Cambra d'Ase", lng: 2.1465, lat: 42.4341, alt: 2750, desc: 'Cim pelat sobre Eina i Sant Pere dels Forcats.' },
];

const PPD = 28;            // panorama pixels per degree (horizontal)
const HP = 760;            // panorama band height (horizon = bottom row)
const LAYERS = [
  { id: 'near', d0: 0, d1: 2600 },
  { id: 'mid', d0: 2600, d1: 9500 },
  { id: 'far', d0: 9500, d1: 90000 },
];

// ---------------------------------------------------------------- noise
function hash(x, y) { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, o = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; } return s / (1 - Math.pow(0.5, o)); }
let seed = 1;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (A, B, t) => [mix(A[0], B[0], t), mix(A[1], B[1], t), mix(A[2], B[2], t)];
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

// ---------------------------------------------------------------- terrain
console.log('loading DEM…');
const E = await loadDEM(ROOT);
const valid = new Uint8Array(W * H);
for (let i = 0; i < W * H; i++) valid[i] = E[i] > 1 ? 1 : 0;
// Fill outside the territory: push-pull average of the edge, then sink with distance + fractal relief
{
  const levels = [{ w: W, h: H, v: Float32Array.from(E), m: Float32Array.from(valid) }];
  while (levels[levels.length - 1].w > 8) {
    const p = levels[levels.length - 1], w = p.w >> 1, h = p.h >> 1, v = new Float32Array(w * h), m = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let k = 0; k < 4; k++) { const i = (2 * y + (k >> 1)) * p.w + 2 * x + (k & 1); s += p.v[i] * p.m[i]; n += p.m[i]; }
      v[y * w + x] = n ? s / n : 0; m[y * w + x] = n ? 1 : 0;
    }
    levels.push({ w, h, v, m });
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const p = levels[l], c = levels[l + 1];
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const i = y * p.w + x; if (p.m[i]) continue;
      const cx = Math.min(c.w - 1, x >> 1), cy = Math.min(c.h - 1, y >> 1);
      p.v[i] = c.v[cy * c.w + cx]; p.m[i] = 1;
    }
  }
  // distance to valid (chamfer)
  const dist = new Float32Array(W * H).fill(1e9);
  for (let i = 0; i < W * H; i++) if (valid[i]) dist[i] = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (x) dist[i] = Math.min(dist[i], dist[i - 1] + 1); if (y) dist[i] = Math.min(dist[i], dist[i - W] + 1); if (x && y) dist[i] = Math.min(dist[i], dist[i - W - 1] + 1.414); if (y && x < W - 1) dist[i] = Math.min(dist[i], dist[i - W + 1] + 1.414); }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (x < W - 1) dist[i] = Math.min(dist[i], dist[i + 1] + 1); if (y < H - 1) dist[i] = Math.min(dist[i], dist[i + W] + 1); if (x < W - 1 && y < H - 1) dist[i] = Math.min(dist[i], dist[i + W + 1] + 1.414); if (y < H - 1 && x) dist[i] = Math.min(dist[i], dist[i + W - 1] + 1.414); }
  }
  const lv = levels[0].v;
  // smooth the push-pull result a little (it is blocky)
  const tmp = Float32Array.from(lv);
  for (let it = 0; it < 6; it++) for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (!valid[i]) tmp[i] = (lv[i - 1] + lv[i + 1] + lv[i - W] + lv[i + W]) * 0.25; }
  for (let i = 0; i < W * H; i++) {
    if (valid[i]) continue;
    const dk = dist[i] * MPP / 1000, x = i % W, y = (i / W) | 0;
    const relief = (fbm(x / 60, y / 60, 5) - 0.5) * 900 * smooth(0, 6, dk);
    E[i] = Math.max(700, tmp[i] - 55 * dk + relief);
  }
}
const elev = (x, y) => {
  x = clamp(x, 0, W - 1.001); y = clamp(y, 0, H - 1.001);
  const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, i = yi * W + xi;
  return (E[i] * (1 - fx) + E[i + 1] * fx) * (1 - fy) + (E[i + W] * (1 - fx) + E[i + W + 1] * fx) * fy;
};
// normals (unit, z up, x east, y north)
const NRM = new Float32Array(W * H * 3);
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
  const i = y * W + x;
  const dx = (E[i + 1] - E[i - 1]) / (2 * MPP), dy = (E[i - W] - E[i + W]) / (2 * MPP);
  const l = Math.hypot(dx, dy, 1);
  NRM[i * 3] = -dx / l; NRM[i * 3 + 1] = -dy / l; NRM[i * 3 + 2] = 1 / l;
}
const sampleN = (x, y, out) => {
  x = clamp(x, 1, W - 2.001); y = clamp(y, 1, H - 2.001);
  const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, i = yi * W + xi;
  for (let k = 0; k < 3; k++) out[k] = (NRM[i * 3 + k] * (1 - fx) + NRM[(i + 1) * 3 + k] * fx) * (1 - fy) + (NRM[(i + W) * 3 + k] * (1 - fx) + NRM[(i + W + 1) * 3 + k] * fx) * fy;
  const l = Math.hypot(out[0], out[1], out[2]) || 1; out[0] /= l; out[1] /= l; out[2] /= l;
};

// ---------------------------------------------------------------- land cover from the orthophoto (z12)
console.log('classifying orthophoto…');
const IM = await loadMosaic(ROOT, 'imagery', 12, 2064, 1510, 10, 8);
const CW = 2560, CH = 2048;
const FOREST = new Float32Array(CW * CH), ROCK = new Float32Array(CW * CH);
{
  const L = new Float32Array(CW * CH), A = new Uint8Array(CW * CH), S = new Float32Array(CW * CH);
  for (let i = 0; i < CW * CH; i++) {
    const r = IM.data[i * 4] / 255, g = IM.data[i * 4 + 1] / 255, b = IM.data[i * 4 + 2] / 255;
    L[i] = 0.3 * r + 0.55 * g + 0.15 * b; A[i] = IM.data[i * 4 + 3] > 128 ? 1 : 0;
    S[i] = Math.max(r, g, b) - Math.min(r, g, b);
  }
  // local mean luminance (box blur via integral image), only over valid pixels
  const R = 28, I = new Float64Array((CW + 1) * (CH + 1)), N = new Float64Array((CW + 1) * (CH + 1));
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
    const j = (y + 1) * (CW + 1) + x + 1, i = y * CW + x;
    I[j] = L[i] * A[i] + I[j - 1] + I[j - CW - 1] - I[j - CW - 2];
    N[j] = A[i] + N[j - 1] + N[j - CW - 1] - N[j - CW - 2];
  }
  const box = (T, x0, y0, x1, y1) => T[y1 * (CW + 1) + x1] - T[y0 * (CW + 1) + x1] - T[y1 * (CW + 1) + x0] + T[y0 * (CW + 1) + x0];
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
    const i = y * CW + x;
    const x0 = Math.max(0, x - R), y0 = Math.max(0, y - R), x1 = Math.min(CW, x + R + 1), y1 = Math.min(CH, y + R + 1);
    const n = box(N, x0, y0, x1, y1);
    const ex = x / 2, ey = y / 2, el = elev(ex, ey);
    if (!A[i] || n < 20) {
      // outside: plausible ecology from elevation
      const f = smooth(1250, 1500, el) * (1 - smooth(2050, 2300, el)) * smooth(0.42, 0.58, fbm(x / 90, y / 90, 4));
      FOREST[i] = f; ROCK[i] = smooth(2350, 2650, el) * smooth(0.35, 0.6, fbm(x / 50 + 9, y / 50, 3));
      continue;
    }
    const mean = box(I, x0, y0, x1, y1) / n, rel = L[i] / Math.max(0.05, mean);
    let f = smooth(0.92, 0.66, rel) * smooth(0.36, 0.2, L[i]);
    f *= 1 - smooth(2250, 2450, el);
    FOREST[i] = f;
    ROCK[i] = smooth(1.08, 1.3, rel) * smooth(0.3, 0.45, L[i]) * smooth(0.22, 0.08, S[i]) * smooth(1700, 2200, el)
      + smooth(2500, 2750, el) * 0.6 * smooth(0.95, 1.2, rel);
  }
  // soften both maps (blobby painted masses rather than pixel noise)
  for (const M of [FOREST, ROCK]) {
    const t = new Float32Array(CW * CH);
    for (let pass = 0; pass < 3; pass++) {
      for (let y = 0; y < CH; y++) { let s = 0; for (let x = -3; x < CW; x++) { if (x + 3 < CW) s += M[y * CW + x + 3]; if (x - 4 >= 0) s -= M[y * CW + x - 4]; if (x >= 0) t[y * CW + x] = s / 7; } }
      for (let x = 0; x < CW; x++) { let s = 0; for (let y = -3; y < CH; y++) { if (y + 3 < CH) s += t[(y + 3) * CW + x]; if (y - 4 >= 0) s -= t[(y - 4) * CW + x]; if (y >= 0) M[y * CW + x] = s / 7; } }
    }
  }
}
const cover = (M, x, y) => { // x,y in DEM px
  const cx = clamp(x * 2, 0, CW - 1.001), cy = clamp(y * 2, 0, CH - 1.001);
  const xi = cx | 0, yi = cy | 0, fx = cx - xi, fy = cy - yi, i = yi * CW + xi;
  return (M[i] * (1 - fx) + M[i + 1] * fx) * (1 - fy) + (M[i + CW] * (1 - fx) + M[i + CW + 1] * fx) * fy;
};

// ---------------------------------------------------------------- places
const places = JSON.parse(fs.readFileSync(`${ROOT}/data/places.geojson`, 'utf8')).features;

// ---------------------------------------------------------------- palette
const C = {
  meadowLo: hex('#8fc65a'), meadowHi: hex('#c2d470'), meadowWarm: hex('#d7d27a'), pasture: hex('#a9c862'),
  forest: hex('#2f6b4f'), forestDeep: hex('#1f5546'), forestLit: hex('#4f8e55'),
  rock: hex('#b9a9ad'), rockShade: hex('#7d7397'), snow: hex('#f7f6ff'), snowShade: hex('#b9c0ea'),
  shade: hex('#5a5fa8'), light: hex('#fff3c4'), haze: hex('#a9c3ea'), hazeFar: hex('#b4b3e0'), hazeHigh: hex('#c9d6f2'),
};

function bakeView(V) {
  console.log(`\n== ${V.id}`);
  seed = 7 + V.id.length * 131;
  const ox = lngToPx(V.lng), oy = latToPy(V.lat);
  const eye = V.lake + 1.2;
  const WP = Math.round(V.span * PPD);
  const azOf = (i) => V.az - V.span / 2 + (i + 0.5) / WP * V.span;
  const sunAz = V.sun[0] * Math.PI / 180, sunEl = V.sun[1] * Math.PI / 180;
  const SUN = [Math.sin(sunAz) * Math.cos(sunEl), Math.cos(sunAz) * Math.cos(sunEl), Math.sin(sunEl)];
  // sun direction in screen terms: is the sun to the right of the view direction? (+1 yes)
  const sunSide = Math.sin((V.sun[0] - V.az) * Math.PI / 180) >= 0 ? 1 : -1;

  // shore distance per column (real lake shape where the DEM has it, clamped, smoothed)
  const shore = new Float32Array(WP);
  for (let i = 0; i < WP; i++) {
    const a = azOf(i) * Math.PI / 180, sx = Math.sin(a), sy = -Math.cos(a);
    let d = 30;
    for (; d < V.shoreMax; d += 10) { if (elev(ox + sx * d / MPP, oy + sy * d / MPP) > V.lake + 1.5) break; }
    shore[i] = clamp(d, V.shoreMin, V.shoreMax);
  }
  { const t = Float32Array.from(shore), R = Math.round(6 * PPD); for (let i = 0; i < WP; i++) { let s = 0, n = 0; for (let k = -R; k <= R; k++) { const j = clamp(i + k, 0, WP - 1); s += t[j]; n++; } shore[i] = s / n; } }

  // vertical scale: find the max skyline angle first
  // painter's licence: distant mountains are lifted (distance-dependent vertical exaggeration)
  const angle = (e, d) => { const a = Math.atan2(e - eye - 0.87 * d * d / (2 * 6371000), d) * 180 / Math.PI; return a > -0.05 ? (a + 0.05) * (1 + (V.farLift ?? 1) * smooth(900, 9000, d) + (V.farLift2 ?? 0) * smooth(9000, 32000, d)) - 0.05 : a; };
  let maxAng = 0;
  for (let i = 0; i < WP; i += 4) {
    const a = azOf(i) * Math.PI / 180, sx = Math.sin(a), sy = -Math.cos(a);
    for (let d = shore[i]; d < 60000; d += Math.max(30, d * 0.004)) maxAng = Math.max(maxAng, angle(elev(ox + sx * d / MPP, oy + sy * d / MPP), d));
  }
  // compress the angle non-linearly so near steep slopes don't dwarf the far ridges
  const GAM = V.gam;
  const vscale = V.exagTarget * (HP / 600) / Math.pow(maxAng, GAM);
  const yOf = (ang) => HP - (ang > 0 ? vscale * Math.pow(ang, GAM) : ang * vscale * 0.5);
  console.log('maxAng', maxAng.toFixed(2), 'vscale', vscale.toFixed(1));

  const meta = { id: V.id, name: V.name, sub: V.sub, start: V.start ?? null, sun: V.sun, lily: V.lily ?? 0.5, trees: V.trees, width: WP, height: HP, ppd: PPD, span: V.span, az: V.az, layers: {}, places: [], shore: [] };
  for (let i = 0; i < WP; i += 22) meta.shore.push(Math.round(shore[i]));

  // full-scene depth (all layers) for visibility tests and the near-shore band
  const depthAll = new Float32Array(WP * HP).fill(1e9);
  const layerImgs = {};
  const N3 = [0, 0, 0];

  for (const LY of LAYERS) {
    const D = new Float32Array(WP * HP).fill(0); // distance
    const PX = new Float32Array(WP * HP), PY = new Float32Array(WP * HP);
    const RIM = new Uint8Array(WP * HP), FM = new Uint8Array(WP * HP), NS = new Float32Array(WP * HP);
    for (let i = 0; i < WP; i++) {
      const a = azOf(i) * Math.PI / 180, sx = Math.sin(a), sy = -Math.cos(a);
      let ybuf = HP, dPrev = -1, yPrev = HP, first = true;
      let d = Math.max(LY.d0, shore[i]);
      if (d >= LY.d1) continue;
      for (; d < LY.d1; d += Math.max(6, d * 0.0028)) {
        const x = ox + sx * d / MPP, y = oy + sy * d / MPP;
        const yy = yOf(angle(elev(x, y), d));
        if (first) {
          // fill below the first sample down to the horizon (no holes when layers slide)
          const yt = Math.max(0, Math.ceil(yy));
          for (let py = yt; py < HP; py++) { const k = py * WP + i; D[k] = d; PX[k] = x; PY[k] = y; }
          ybuf = Math.min(ybuf, yt); first = false; dPrev = d; yPrev = yy; continue;
        }
        if (yy < ybuf) {
          const top = Math.max(0, Math.ceil(yy));
          const occludedBefore = yPrev > ybuf + 0.5; // we were hidden and now emerge => ridge edge behind
          for (let py = top; py < ybuf; py++) {
            const t = clamp((py - yPrev) / ((yy - yPrev) || 1e-6), 0, 1);
            const dd = dPrev + (d - dPrev) * t;
            const k = py * WP + i; D[k] = dd; PX[k] = ox + sx * dd / MPP; PY[k] = oy + sy * dd / MPP;
          }
          if (occludedBefore && ybuf - top >= 0) for (let py = Math.max(0, ybuf - 1); py < Math.min(HP, ybuf + 1); py++) RIM[py * WP + i] = 2; // contact under a farther ridge
          ybuf = top;
        }
        dPrev = d; yPrev = yy;
        if (ybuf <= 0) break;
      }
      // top-of-silhouette rim (sunlit ridge line)
      if (ybuf < HP) for (let py = ybuf; py < Math.min(HP, ybuf + 2); py++) RIM[py * WP + i] = 1;
    }
    // shading
    const img = new ImageData(WP, HP);
    const P = img.data;
    for (let py = 0; py < HP; py++) for (let i = 0; i < WP; i++) {
      const k = py * WP + i, d = D[k];
      if (!d) continue;
      if (d < depthAll[k]) depthAll[k] = d;
      const x = PX[k], y = PY[k];
      const el = elev(x, y);
      sampleN(x, y, N3);
      const wx = x * MPP / 40, wy = y * MPP / 40; // ~40 m world noise units
      // fine relief the 56 m DEM can't hold: crags and gullies from a world-space fbm, strongest up high
      const hiF = smooth(1800, 2600, el);
      const e1 = fbm(wx / 2.2, wy / 2.2, 4), ex = fbm((wx + 0.1) / 2.2, wy / 2.2, 4), ey = fbm(wx / 2.2, (wy + 0.1) / 2.2, 4);
      const amp = (0.25 + 0.75 * hiF) * 0.9;
      let nx = N3[0] - (ex - e1) * 10 * amp, ny = N3[1] + (ey - e1) * 10 * amp, nz = N3[2];
      { const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l; }
      const cav = el - (elev(x + 1.5, y) + elev(x - 1.5, y) + elev(x, y + 1.5) + elev(x, y - 1.5)) / 4 + (e1 - 0.5) * 30 * hiF;
      let lam = nx * SUN[0] + ny * SUN[1] + nz * SUN[2];
      const slope = 1 - N3[2];
      const brush = fbm(i / 7 + py / 23, py / 3.2, 3);
      const brush2 = fbm(i / 30, py / 9, 3);
      lam += (brush - 0.5) * 0.14 + clamp(cav / 30, -0.22, 0.16);
      const f = cover(FOREST, x, y), r = cover(ROCK, x, y);
      // base colours
      const hiT = smooth(1300, 2300, el);
      const n1 = fbm(wx / 9, wy / 9, 3), n2 = fbm(wx / 2.5 + 7, wy / 2.5, 3);
      let meadow = mix3(C.meadowLo, C.meadowHi, hiT * 0.85);
      meadow = mix3(meadow, C.meadowWarm, smooth(0.56, 0.78, n1) * 0.55);
      meadow = mix3(meadow, hex('#6fae58'), smooth(0.55, 0.75, n2) * 0.45 * (1 - hiT * 0.5));
      let col = meadow;
      const fN = f + (fbm(wx / 3, wy / 3, 3) - 0.5) * 0.35;
      const isForest = fN > 0.42;
      FM[k] = isForest ? 1 : 0; NS[k] = nx * Math.cos(azOf(i) * Math.PI / 180) - ny * Math.sin(azOf(i) * Math.PI / 180);
      if (isForest) col = mix3(C.forest, C.forestDeep, smooth(0.4, 0.75, fbm(wx / 4 + 3, wy / 4, 3)));
      const rN = r + slope * 1.1 * smooth(1900, 2400, el) + (fbm(wx / 2 + 5, wy / 2, 3) - 0.5) * 0.35 + clamp(cav / 40, -0.1, 0.25) * hiF;
      const isRock = !isForest && rN > 0.55;
      if (isRock) col = mix3(hex('#c4b4ab'), hex('#cdbba2'), fbm(wx, wy, 2));
      // snow: summer patches lingering in couloirs and on the north side of the highest ground
      const snowLine = (V.snow ?? 2620) - N3[1] * 220 + (fbm(wx / 1.5, wy / 1.5, 4) - 0.5) * 300 + slope * 380 + clamp(cav, -20, 20) * 9;
      const isSnow = el > snowLine;
      if (isSnow) col = C.snow;
      // gouache bands: shade / body / light (+ a glint band on snow and rock)
      const t1 = 0.40, t2 = 0.70;
      if (lam < t1) {
        const sh = isSnow ? C.snowShade : isForest ? mix3(C.forestDeep, C.shade, 0.3) : isRock ? C.rockShade : mix3(mix3(col, hex('#4f8b7a'), 0.45), C.shade, 0.3);
        col = isSnow || isRock ? sh : mix3(col, sh, 0.9);
      } else if (lam < t2) {
        col = isSnow ? hex('#e2e6fa') : isRock ? mix3(col, hex('#a99cae'), 0.35) : isForest ? mix3(col, C.forestLit, 0.12) : mix3(col, hex('#7fb05e'), 0.18);
      } else {
        col = isSnow ? [255, 253, 246] : isForest ? mix3(col, C.forestLit, 0.5) : mix3(col, C.light, isRock ? 0.38 : 0.2);
        if (lam > 0.9 && (isRock || isSnow)) col = mix3(col, [255, 250, 236], 0.4);
      }
      // brush grain
      const g = (brush2 - 0.5) * 14;
      col = [col[0] + g, col[1] + g, col[2] + g * 0.6];
      // rims
      if (RIM[k] === 1 && !isForest) col = mix3(col, isSnow ? [255, 255, 255] : C.light, 0.35);
      if (RIM[k] === 2) col = mix3(col, C.shade, 0.18);
      // aerial perspective (blue-lilac with distance, paler near the horizon line)
      const t = 1 - Math.exp(-d / 19000);
      const hz = mix3(C.haze, C.hazeFar, smooth(0.45, 1, t));
      col = mix3(col, hz, Math.min(0.86, t * 0.95));
      const low = smooth(HP - 60, HP, py) * smooth(4000, 25000, d) * 0.25;
      col = mix3(col, C.hazeHigh, low);
      P[k * 4] = clamp(col[0], 0, 255); P[k * 4 + 1] = clamp(col[1], 0, 255); P[k * 4 + 2] = clamp(col[2], 0, 255); P[k * 4 + 3] = 255;
    }
    const cv = createCanvas(WP, HP), g = cv.getContext('2d');
    g.putImageData(img, 0, 0);
    layerImgs[LY.id] = { cv, g, D, PX, PY, FM, NS, img };
  }

  // ------------------------------------------------ painted sprites (trees, villages, hut)
  const hazeCol = (col, d) => { const t = 1 - Math.exp(-d / 21000); return mix3(col, mix3(C.haze, C.hazeFar, smooth(0.5, 1, t)), Math.min(0.86, t * 0.95)); };
  const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const pxPerM = (d) => PPD * (180 / Math.PI) / d; // horizontal pixels per metre at distance d

  function fir(g, x, y, h, d, ls = 1) {
    const w = h * (0.44 + rnd() * 0.16);
    const tone = rnd();
    const dark = hazeCol(mix3(hex('#1c4a42'), hex('#24524a'), tone), d), mid = hazeCol(mix3(C.forest, hex('#2c6a50'), tone), d);
    const lit = hazeCol(mix3(C.forestLit, hex('#6fa35a'), rnd() * 0.5), d), hi = hazeCol(hex('#a9cf72'), d);
    // soft cast shadow on the grass, away from the sun
    if (h > 5 && d < 6000) { g.fillStyle = 'rgba(52,64,120,0.16)'; g.beginPath(); g.ellipse(x - ls * w * 0.7, y + 0.5, w * 0.95, Math.max(1, w * 0.16), 0, 0, 6.283); g.fill(); }
    if (h < 6) {
      g.fillStyle = css(mid); g.beginPath(); g.moveTo(x, y - h); g.lineTo(x + w / 2, y); g.lineTo(x - w / 2, y); g.closePath(); g.fill();
      g.fillStyle = css(lit, 0.85); g.beginPath(); g.moveTo(x, y - h); g.lineTo(x + w / 2 * ls, y); g.lineTo(x, y - h * 0.1); g.closePath(); g.fill();
      return;
    }
    const n = clamp(Math.round(h / 4.5), 4, 10);
    const tiers = [];
    for (let t = 0; t < n; t++) {
      const f0 = t / n, f1 = (t + 1) / n;
      const yT = y - h + h * Math.pow(f0, 0.95), yB = y - h + h * Math.pow(f1, 0.95) - (t === n - 1 ? h * 0.06 : 0);
      const ww = w / 2 * Math.pow(f1, 0.8) * (0.8 + rnd() * 0.4);
      tiers.push([yT, yB, ww, (rnd() - 0.5) * ww * 0.25]);
    }
    const half = (side, inner) => {
      g.beginPath(); g.moveTo(x, y - h - 1);
      for (const [yT, yB, ww, jj] of tiers) {
        g.lineTo(x + side * ww * 0.35, yT + (yB - yT) * 0.35);
        g.quadraticCurveTo(x + side * ww * 0.8 + jj, yB - (yB - yT) * 0.25, x + side * (ww + jj * 0.5), yB + (yB - yT) * 0.12);
        g.lineTo(x + side * ww * 0.3, yB - (yB - yT) * 0.12);
      }
      g.lineTo(x + side * w * 0.06, y); g.lineTo(x + inner, y); g.lineTo(x + inner, y - h); g.closePath();
    };
    g.fillStyle = css(dark); half(-ls, 0); g.fill(); half(ls, 0); g.fill();
    g.fillStyle = css(mid); half(ls, -ls * w * 0.04); g.fill();
    // lit dabs along the sunny tier edges, a few bright specks on the tips
    for (const [yT, yB, ww] of tiers) {
      g.fillStyle = css(lit, 0.92);
      g.beginPath(); g.moveTo(x + ls * ww * 0.2, yT + (yB - yT) * 0.5);
      g.quadraticCurveTo(x + ls * ww * 0.75, yB - (yB - yT) * 0.2, x + ls * ww * 0.98, yB + (yB - yT) * 0.08);
      g.lineTo(x + ls * ww * 0.45, yB - (yB - yT) * 0.08); g.closePath(); g.fill();
      if (h > 16 && rnd() < 0.6) { g.fillStyle = css(hi, 0.8); g.beginPath(); g.ellipse(x + ls * ww * 0.72, yB - (yB - yT) * 0.12, Math.max(0.7, ww * 0.16), Math.max(0.5, (yB - yT) * 0.12), 0.4 * ls, 0, 6.283); g.fill(); }
    }
    if (h > 12) { g.fillStyle = css(hazeCol(hex('#5b4a52'), d)); g.fillRect(x - Math.max(0.6, w * 0.04), y - h * 0.07, Math.max(1.2, w * 0.08), h * 0.08); }
  }
  function shrub(g, x, y, s, d, ls = 1) {
    const dark = hazeCol(hex('#2f5f45'), d), lit = hazeCol(hex('#5f9550'), d);
    g.fillStyle = 'rgba(52,64,120,0.14)'; g.beginPath(); g.ellipse(x - ls * s * 0.5, y + 0.5, s * 1.1, s * 0.22, 0, 0, 6.283); g.fill();
    g.fillStyle = css(dark); for (let k = 0; k < 3; k++) { g.beginPath(); g.ellipse(x + (k - 1) * s * 0.45, y - s * 0.32, s * 0.5, s * 0.36, 0, 0, 6.283); g.fill(); }
    g.fillStyle = css(lit, 0.9); g.beginPath(); g.ellipse(x + ls * s * 0.3, y - s * 0.45, s * 0.36, s * 0.22, 0, 0, 6.283); g.fill();
  }
  function roundTree(g, x, y, h, d, ls = 1) {
    const poplar = rnd() < 0.3;
    const rx = h * (poplar ? 0.16 : 0.34), ry = h * (poplar ? 0.42 : 0.33), cy = y - h + ry * 1.05;
    const dark = hazeCol(mix3(hex('#2f6a49'), hex('#3a7448'), rnd()), d), mid = hazeCol(mix3(hex('#5c9a4e'), hex('#6aa651'), rnd()), d);
    const lit = hazeCol(hex('#9cc95f'), d), hi = hazeCol(hex('#cfe38a'), d);
    if (d < 6000) { g.fillStyle = 'rgba(52,64,120,0.16)'; g.beginPath(); g.ellipse(x - ls * rx * 0.8, y + 0.5, rx * 1.3, Math.max(1, rx * 0.22), 0, 0, 6.283); g.fill(); }
    g.fillStyle = css(hazeCol(hex('#5b4a52'), d)); g.fillRect(x - Math.max(0.6, rx * 0.07), cy, Math.max(1.2, rx * 0.14), y - cy);
    const dabs = (n, col, f) => {
      g.fillStyle = css(col);
      for (let k = 0; k < n; k++) {
        let u = rnd() * 2 - 1, v = rnd() * 2 - 1; if (u * u + v * v > 1) { k--; continue; }
        const light = u * ls * 0.6 - v * 0.8; // toward the sun and up
        if (light < f) { continue; }
        const rr = Math.max(0.7, rx * (0.22 + rnd() * 0.16));
        g.beginPath(); g.ellipse(x + u * rx * 0.92, cy + v * ry * 0.95, rr, rr * (poplar ? 1.4 : 0.85), rnd() * 3, 0, 6.283); g.fill();
      }
    };
    dabs(26, dark, -9); dabs(30, mid, -0.35); dabs(22, lit, 0.25); dabs(6, hi, 0.65);
  }
  function house(g, x, y, s, d, roof, tower = false) {
    const wall = hazeCol(mix3(hex('#efe2c6'), hex('#d9c4a0'), rnd()), d), wallSh = hazeCol(hex('#a99bb8'), d), rf = hazeCol(roof, d);
    const w = s * (1 + rnd() * 0.6), h = s * (0.6 + rnd() * 0.25);
    if (tower) {
      const tw = s * 0.75, th = s * 3.2;
      g.fillStyle = css(wall); g.fillRect(x - tw / 2, y - th, tw, th);
      g.fillStyle = css(wallSh); g.fillRect(x - tw / 2, y - th, tw * 0.4, th);
      g.fillStyle = css(rf); g.beginPath(); g.moveTo(x - tw * 0.6, y - th); g.lineTo(x, y - th - tw * 1.3); g.lineTo(x + tw * 0.6, y - th); g.closePath(); g.fill();
      if (s > 4) { g.fillStyle = css(hazeCol(hex('#3a3550'), d)); g.fillRect(x - tw * 0.15, y - th * 0.85, tw * 0.3, th * 0.12); }
      return;
    }
    g.fillStyle = css(wall); g.fillRect(x - w / 2, y - h, w, h);
    g.fillStyle = css(wallSh); g.fillRect(x - w / 2, y - h, w * 0.35, h);
    g.fillStyle = css(rf); g.beginPath(); g.moveTo(x - w * 0.6, y - h); g.lineTo(x - w * 0.1, y - h - s * 0.55); g.lineTo(x + w * 0.6, y - h); g.closePath(); g.fill();
    if (s > 5) { g.fillStyle = css(hazeCol(hex('#4a4560'), d)); g.fillRect(x + w * 0.1, y - h * 0.7, Math.max(1, s * 0.16), Math.max(1, s * 0.2)); }
  }
  // project a world point (DEM px coords + elevation) into the panorama
  function project(x, y, el) {
    const dx = (x - ox) * MPP, dy = (oy - y) * MPP, d = Math.hypot(dx, dy);
    let az = Math.atan2(dx, dy) * 180 / Math.PI; if (az < 0) az += 360;
    let rel = az - (V.az - V.span / 2); rel = ((rel % 360) + 360) % 360;
    if (rel > V.span) return null;
    return { px: rel / V.span * WP, py: yOf(angle(el, d)), d };
  }
  const layerOf = (d) => d < LAYERS[0].d1 ? 'near' : d < LAYERS[1].d1 ? 'mid' : 'far';
  const visible = (p) => { // ground point visible in the composite scene?
    const i = Math.round(p.px), j = Math.round(p.py) + 1;
    if (i < 0 || i >= WP || j < 0 || p.py > HP - 1.5) return false;
    const jj = Math.min(HP - 1, j);
    return depthAll[jj * WP + i] > p.d * 0.93;
  };

  // villages (houses + towers), drawn before trees of the same layer so trees can overlap a little
  const sprites = { near: [], mid: [], far: [] };
  const feats = places.concat(PEAKS.map(k => ({ geometry: { coordinates: [k.lng, k.lat] }, properties: { name: k.name, altitude: k.alt, priority: 3, kind: 'peak', description: k.desc, municipality: '' } })));
  for (const f of feats) {
    const [lng, lat] = f.geometry.coordinates, p0 = f.properties;
    const x = lngToPx(lng), y = latToPy(lat), el = elev(x, y);
    const p = project(x, y, el);
    if (!p || p.d < 120) continue;
    let vis = visible(p);
    if (!vis && p.d < 2500 && p.py > HP - 1.5 && p.px > 0 && p.px < WP) { vis = true; p.py = HP - 6; }
    if (vis) {
      meta.places.push({ name: p0.name, alt: Math.round(p0.altitude ?? el), d: Math.round(p.d), x: +p.px.toFixed(1), y: +p.py.toFixed(1), pr: p0.priority, kind: p0.kind, desc: p0.description, muni: p0.municipality });
    }
    // houses scattered around the place centre
    if (p0.kind === 'peak') continue;
    const n = p0.kind === 'town' ? 70 : p0.kind === 'village' ? 14 : p0.kind === 'neighbourhood' ? 8 : 5;
    const rad = p0.kind === 'town' ? 300 : p0.kind === 'village' ? 120 : 60;
    for (let k = 0; k < n; k++) {
      const a = rnd() * 6.283, rr = Math.sqrt(rnd()) * rad / MPP;
      const hx = x + Math.cos(a) * rr, hy = y + Math.sin(a) * rr, he = elev(hx, hy);
      const q = project(hx, hy, he); if (!q || !(visible(q) || q.d < 2500)) continue;
      const s = clamp(11 * pxPerM(q.d) * 1.6, 1.2, 26);
      const roof = rnd() < 0.72 ? hex('#5d6680') : hex('#b5553c');
      sprites[layerOf(q.d)].push({ d: q.d, draw: (g) => house(g, q.px, q.py + 0.5, s, q.d, roof) });
    }
    if (p0.kind === 'town' || p0.kind === 'village') {
      const q = project(x, y, el); if (q && (visible(q) || q.d < 2500)) {
        const s = clamp(11 * pxPerM(q.d) * 1.6, 1.4, 26) * (p0.kind === 'town' ? 1.6 : 1.1);
        sprites[layerOf(q.d)].push({ d: q.d - 1, draw: (g) => house(g, q.px, q.py + 0.5, s, q.d, hex('#5d6680'), true) });
      }
    }
  }
  if (V.tower) {
    const tx = lngToPx(V.tower.lng), ty = latToPy(V.tower.lat), q = project(tx, ty, elev(tx, ty));
    if (q) sprites[layerOf(q.d)].push({ d: q.d - 5, draw: (g) => {
      const s = 34 * pxPerM(q.d) * 1.25, w = s * 0.32, x = q.px, y = Math.min(HP + 4, q.py);
      const stone = hex('#e7d7b6'), sh = hex('#a99bb8'), dk = hex('#3d3550');
      g.fillStyle = css(stone); g.fillRect(x - w / 2, y - s, w, s);
      g.fillStyle = css(sh); g.fillRect(x - w / 2, y - s, w * 0.42, s);
      g.fillStyle = css(mix3(stone, [255, 250, 230], 0.4)); g.fillRect(x - w * 0.62, y - s - w * 0.12, w * 1.24, w * 0.16);
      g.fillStyle = css(dk); for (const f of [0.18, 0.42]) { g.fillRect(x - w * 0.1, y - s * (1 - f), w * 0.2, w * 0.38); g.fillRect(x + w * 0.18, y - s * (1 - f) + 1, w * 0.12, w * 0.3); }
      g.fillStyle = css(hex('#5d6680')); g.beginPath(); g.moveTo(x - w * 0.42, y - s - w * 0.12); g.lineTo(x, y - s - w * 0.95); g.lineTo(x + w * 0.42, y - s - w * 0.12); g.closePath(); g.fill();
    } });
  }
  // the shepherd's stone hut on the far shore
  if (V.hut) {
    const i = Math.round((V.hut.az - (V.az - V.span / 2)) / V.span * WP);
    const d = shore[clamp(i, 0, WP - 1)] + 40;
    const s = clamp(6 * pxPerM(d) * 1.4, 6, 40);
    sprites.near.push({ d, hut: true, draw: (g) => {
      const x = i, y = HP - 2;
      const stone = hex('#cbbba2'), sh = hex('#8f86a6'), roof = hex('#57607a');
      g.fillStyle = css(sh); g.fillRect(x - s * 0.9, y - s * 0.75, s * 1.8, s * 0.75);
      g.fillStyle = css(stone); g.fillRect(x - s * 0.25, y - s * 0.75, s * 1.15, s * 0.75);
      // stones
      for (let k = 0; k < 26; k++) { g.fillStyle = css(mix3(stone, sh, rnd() * 0.6), 0.7); g.fillRect(x - s * 0.85 + rnd() * s * 1.7, y - s * 0.72 + rnd() * s * 0.68, s * 0.18, s * 0.09); }
      g.fillStyle = css(roof); g.beginPath(); g.moveTo(x - s * 1.05, y - s * 0.72); g.lineTo(x - s * 0.2, y - s * 1.35); g.lineTo(x + s * 1.05, y - s * 0.72); g.closePath(); g.fill();
      g.fillStyle = css(hex('#7d88a3')); g.beginPath(); g.moveTo(x - s * 0.2, y - s * 1.35); g.lineTo(x + s * 1.05, y - s * 0.72); g.lineTo(x + s * 0.5, y - s * 0.72); g.closePath(); g.fill();
      g.fillStyle = css(hex('#3d3550')); g.fillRect(x + s * 0.3, y - s * 0.5, s * 0.25, s * 0.5);
      // chimney + a wisp of smoke
      g.fillStyle = css(sh); g.fillRect(x + s * 0.45, y - s * 1.25, s * 0.16, s * 0.35);
      g.strokeStyle = 'rgba(255,250,240,0.55)'; g.lineWidth = s * 0.12; g.beginPath(); g.moveTo(x + s * 0.53, y - s * 1.3);
      g.bezierCurveTo(x + s * 0.3, y - s * 1.8, x + s * 1.0, y - s * 2.1, x + s * 0.7, y - s * 2.7); g.stroke();
    } });
  }
  const towerPx = V.tower ? (project(lngToPx(V.tower.lng), latToPy(V.tower.lat), V.lake) || { px: -1e9 }).px : -1e9;
  // trees: screen-space scatter over forest pixels, per layer
  for (const LY of LAYERS) {
    const { D, PX, PY } = layerImgs[LY.id];
    const list = sprites[LY.id];
    for (let py = 2; py < HP; py += 2) for (let i = 0; i < WP; i += 2) {
      const k = py * WP + i, d = D[k];
      if (!d || d > 14000) continue;
      const th = clamp(18 * pxPerM(d) * 1.7, 0, 70);
      if (th < 3.2) continue;
      // spacing proportional to tree size
      const sp = Math.max(2, th * 0.42);
      if (hash(i, py * 7 + 3) > (4 / (sp * sp)) * 1.6) continue;
      const x = PX[k], y = PY[k];
      const fN = cover(FOREST, x, y) + (fbm(x * MPP / 120, y * MPP / 120, 3) - 0.5) * 0.35;
      if (fN < 0.3 && d < 5000 && !layerImgs[LY.id].FM[k] && elev(x, y) < 2350) {
        const hr = hash(i * 17 + 5, py * 13 + 1);
        if (hr < 0.035) { const hh2 = th * (0.8 + hash(i, py + 9) * 0.6); list.push({ d, draw: (g) => fir(g, i, py + 1, hh2, d, sunSide) }); continue; }
        if (hr < 0.055 && d < 2500 && V.trees !== 'park') { const s2 = th * 0.22; list.push({ d, draw: (g) => shrub(g, i, py + 1, s2, d, sunSide) }); continue; }
      }
      const nearShore = LY.id === 'near' && d < shore[i] + 160;
      const FMk = layerImgs[LY.id].FM;
      const up = Math.max(0, py - Math.max(2, Math.round(th * 0.5)));
      const edge = !FMk[up * WP + i] || !D[up * WP + i] || D[up * WP + i] > d * 1.25;
      if (!edge && !nearShore && hash(i * 7, py * 3) > 0.22) continue;
      const pf = V.trees === 'sparse' ? 0.62 : 0.42;
      if (!(fN > pf || (nearShore && V.trees !== 'park' && hash(i * 3, py) < (V.trees === 'sparse' ? 0.25 : 0.55)))) continue;
      if (V.trees === 'sparse' && d > 3000 && fN < 0.7) continue;
      const el = elev(x, y); if (el > 2450) continue;
      const hh = th * (0.6 + Math.pow(hash(i + 11, py), 2) * 0.9);
      const xx = i + (hash(i, py + 1) - 0.5) * 2, yy = py + 1;
      const park = V.trees === 'park' && d < 1500;
      list.push({ d, draw: (g) => park ? roundTree(g, xx, yy, hh * 1.1, d, sunSide) : fir(g, xx, yy, hh, d, sunSide) });
    }
    // shore fringe: a continuous band of trees + reeds along the waterline (near layer)
    if (LY.id === 'near') {
      for (let i = 0; i < WP; i += 1) {
        const d = shore[i] + 15;
        const n = fbm(i / 90, 3.3, 3);
        const th = clamp(18 * pxPerM(d) * 1.5, 4, 70);
        if (V.trees === 'park') {
          if (V.tower && Math.abs(i - towerPx) < 5 * PPD) continue;
          if (hash(i, 77) < 0.035 && n > 0.5) list.push({ d, draw: (g) => roundTree(g, i, HP - 1, th * (1 + hash(i, 5) * 0.6), d, sunSide) });
        } else if (n > (V.trees === 'sparse' ? 0.6 : 0.42) && hash(i, 91) < 0.9 / Math.max(1, th * 0.38)) {
          list.push({ d, draw: (g) => fir(g, i, HP - 1 - hash(i, 3) * 3, th * (0.6 + hash(i, 4) * 0.8), d, sunSide) });
        }
      }
    }
  }
  for (const LY of LAYERS) {
    const { cv, g } = layerImgs[LY.id];
    // shore line: pale lit stones / grass lip right on the waterline
    if (LY.id === 'near') {
      for (let i = 0; i < WP; i++) {
        const n = fbm(i / 14, 1.7, 3);
        g.fillStyle = css(mix3(hex('#d8cfb4'), hex('#9c93b0'), n), 0.95);
        g.fillRect(i, HP - 1 - Math.round(n * 2), 1, 2 + Math.round(n * 2));
      }
    }
    // gouache brushwork: re-paint the flat masses with short loaded strokes that follow the slope,
    // clipped to the painted area so silhouettes stay crisp
    {
      const { D, NS, img } = layerImgs[LY.id], P = img.data;
      g.save(); g.globalCompositeOperation = 'source-atop';
      let n = 0;
      for (let py = 0; py < HP; py += 2) for (let i = 0; i < WP; i += 2) {
        const k = py * WP + i, d = D[k]; if (!d) continue;
        const sz = clamp(14 * pxPerM(d), 1.6, 7);
        if (hash(i * 13 + 1, py * 5 + 2) > 4.2 / (sz * sz)) continue;
        const jx = i + (hash(i, py * 3) - 0.5) * sz, jy = py + (hash(i * 5, py) - 0.5) * sz;
        const kk = (clamp(Math.round(jy), 0, HP - 1)) * WP + clamp(Math.round(jx), 0, WP - 1);
        if (!P[kk * 4 + 3]) continue;
        const j = (hash(i * 3, py * 11) - 0.5) * 16;
        const ang = clamp(NS[kk] * 0.9, -0.7, 0.7) + (hash(i, py * 17) - 0.5) * 0.35;
        g.fillStyle = `rgba(${clamp(P[kk * 4] + j, 0, 255) | 0},${clamp(P[kk * 4 + 1] + j, 0, 255) | 0},${clamp(P[kk * 4 + 2] + j * 0.7, 0, 255) | 0},0.62)`;
        g.beginPath(); g.ellipse(jx, jy, sz * 1.5, sz * 0.5, ang, 0, 6.283); g.fill(); n++;
      }
      g.restore();
      console.log(LY.id, 'strokes', n);
    }
    const list = sprites[LY.id].sort((a, b) => b.d - a.d);
    for (const s of list) s.draw(g);
    const buf = cv.encodeSync('webp', 86);
    fs.writeFileSync(`${OUT}/${V.id}-${LY.id}.webp`, buf);
    meta.layers[LY.id] = `${V.id}-${LY.id}.webp`;
    console.log(LY.id, (buf.length / 1024).toFixed(0) + ' KB', sprites[LY.id].length, 'sprites');
    if (process.env.DEBUG) fs.writeFileSync(`${process.env.DEBUG}/${V.id}-${LY.id}.png`, cv.encodeSync('png'));
  }
  // dedupe/sort places by priority for the runtime
  meta.places.sort((a, b) => b.pr - a.pr || a.d - b.d);
  console.log('visible places', meta.places.length, meta.places.slice(0, 12).map(p => p.name).join(', '));
  return meta;
}

const metaPath = `${OUT}/views.json`;
const old = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : [];
const out = [];
for (const V of VIEWS) {
  if (ONLY && V.id !== ONLY) { const o = old.find(m => m.id === V.id); if (o) out.push(o); continue; }
  out.push(bakeView(V));
}
fs.writeFileSync(metaPath, JSON.stringify(out));
console.log('wrote', metaPath);
