// «Rotlle de seda» — painter worker.
// Builds terrain fields from the real DEM once, then paints tiles of the handscroll on demand:
// a push-broom oblique ray-march (one column = one position along the valley, looking NNW),
// a G-buffer of ground points, blue-green mineral shading, vector brushwork (contours with gold,
// texture strokes, pines, rivers, villages, figures), mist, and finally the silk itself.
import {
  GW, GH, X0, Y0, KM, AX, AY, NX, NY, XL0, LW, LEN, D_NEAR, D_FAR,
  lon2gx, lat2gy, gridToUV, uvToGrid, Yd, Kd, screenY, hash2, vnoise, fbm, smooth,
} from './shape.js';

const N = GW * GH;
let E, HXG, HYG, NZG, RDG, LO, HI, DIST, LF, LR, LWt, INSIDE; // fields
let U0, U1, VREF, VR0, VRS; // valley axis table
let RIVERS = [], PLACES = [], ROAD = [], FIGS = [], READY = null;

// ---------------------------------------------------------------- loading
async function decode(url) {
  const r = await fetch(url); if (!r.ok) throw new Error(url);
  const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bmp, 0, 0); return x.getImageData(0, 0, bmp.width, bmp.height).data;
}
async function loadGrid(kind) {
  const g = new Float32Array(N); const jobs = [];
  for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 5; tx++) jobs.push(decode(`/tiles/v2/${kind}/11/${X0 + tx}/${Y0 + ty}.webp`).then((d) => {
    for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) { const k = (j * 256 + i) * 4; g[(ty * 256 + j) * GW + tx * 256 + i] = d[k] * 256 + d[k + 1] + d[k + 2] / 256 - 32768; }
  }));
  await Promise.all(jobs); return g;
}
function boxBlur(src, r, passes = 1) {
  let a = src; for (let p = 0; p < passes; p++) {
    const tmp = new Float32Array(N), dst = new Float32Array(N), k = 1 / (2 * r + 1);
    for (let y = 0; y < GH; y++) { const o = y * GW; let s = 0; for (let x = -r; x <= r; x++) s += a[o + Math.min(GW - 1, Math.max(0, x))]; for (let x = 0; x < GW; x++) { tmp[o + x] = s * k; s += a[o + Math.min(GW - 1, x + r + 1)] - a[o + Math.max(0, x - r)]; } }
    for (let x = 0; x < GW; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[Math.min(GH - 1, Math.max(0, y)) * GW + x]; for (let y = 0; y < GH; y++) { dst[y * GW + x] = s * k; s += tmp[Math.min(GH - 1, y + r + 1) * GW + x] - tmp[Math.max(0, y - r) * GW + x]; } }
    a = dst;
  } return a;
}
function minmaxFilter(src, r, isMax) {
  const tmp = new Float32Array(N), dst = new Float32Array(N), f = isMax ? Math.max : Math.min;
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { let m = src[y * GW + x]; for (let k = Math.max(0, x - r); k <= Math.min(GW - 1, x + r); k += 2) m = f(m, src[y * GW + k]); tmp[y * GW + x] = m; }
  for (let x = 0; x < GW; x++) for (let y = 0; y < GH; y++) { let m = tmp[y * GW + x]; for (let k = Math.max(0, y - r); k <= Math.min(GH - 1, y + r); k += 2) m = f(m, tmp[k * GW + x]); dst[y * GW + x] = m; }
  return dst;
}
function pushPull(val, wt) {
  // membrane fill of unknown cells (wt=0) from known ones
  const levels = [{ w: GW, h: GH, v: val, m: wt }];
  while (levels[levels.length - 1].w > 2) {
    const L = levels[levels.length - 1], w = Math.ceil(L.w / 2), h = Math.ceil(L.h / 2);
    const v = new Float32Array(w * h), m = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sv = 0, sm = 0;
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const xx = Math.min(L.w - 1, 2 * x + i), yy = Math.min(L.h - 1, 2 * y + j), q = yy * L.w + xx; sv += L.v[q] * L.m[q]; sm += L.m[q]; }
      m[y * w + x] = Math.min(1, sm); v[y * w + x] = sm > 0 ? sv / sm : 0;
    }
    levels.push({ w, h, v, m });
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const L = levels[l], C = levels[l + 1];
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const q = y * L.w + x; if (L.m[q] >= 1) continue;
      const cx = Math.min(C.w - 1.001, Math.max(0, x / 2 - 0.25)), cy = Math.min(C.h - 1.001, Math.max(0, y / 2 - 0.25));
      const ix = cx | 0, iy = cy | 0, fx = cx - ix, fy = cy - iy, i1 = Math.min(C.w - 1, ix + 1), j1 = Math.min(C.h - 1, iy + 1);
      const c = (C.v[iy * C.w + ix] * (1 - fx) + C.v[iy * C.w + i1] * fx) * (1 - fy) + (C.v[j1 * C.w + ix] * (1 - fx) + C.v[j1 * C.w + i1] * fx) * fy;
      L.v[q] = L.v[q] * L.m[q] + c * (1 - L.m[q]); L.m[q] = 1;
    }
  }
  return levels[0].v;
}
function chamfer(inside) {
  const d = new Float32Array(N); for (let i = 0; i < N; i++) d[i] = inside[i] ? 0 : 1e9;
  const a = 1, b = Math.SQRT2;
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const i = y * GW + x; let v = d[i]; if (x > 0) v = Math.min(v, d[i - 1] + a); if (y > 0) { v = Math.min(v, d[i - GW] + a); if (x > 0) v = Math.min(v, d[i - GW - 1] + b); if (x < GW - 1) v = Math.min(v, d[i - GW + 1] + b); } d[i] = v; }
  for (let y = GH - 1; y >= 0; y--) for (let x = GW - 1; x >= 0; x--) { const i = y * GW + x; let v = d[i]; if (x < GW - 1) v = Math.min(v, d[i + 1] + a); if (y < GH - 1) { v = Math.min(v, d[i + GW] + a); if (x < GW - 1) v = Math.min(v, d[i + GW + 1] + b); if (x > 0) v = Math.min(v, d[i + GW - 1] + b); } d[i] = v; }
  return d;
}
function gnoise(x, y) {
  // gradient noise (Perlin-style), range about [-0.7, 0.7]
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const g = (ix, iy, dx, dy) => { const a = hash2(ix, iy) * 6.2831853; return Math.cos(a) * dx + Math.sin(a) * dy; };
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
  const n00 = g(xi, yi, xf, yf), n10 = g(xi + 1, yi, xf - 1, yf), n01 = g(xi, yi + 1, xf, yf - 1), n11 = g(xi + 1, yi + 1, xf - 1, yf - 1);
  return (n00 + (n10 - n00) * u) + ((n01 + (n11 - n01) * u) - (n00 + (n10 - n00) * u)) * v;
}
function ridged(x, y) {
  let s = 0, a = 1, n = 0, px = x, py = y;
  for (let o = 0; o < 5; o++) { const v = 1 - Math.abs(gnoise(px, py) * 1.4); s += a * v * v; n += a; a *= 0.5; const qx = px * 1.6 - py * 1.2, qy = px * 1.2 + py * 1.6; px = qx + 13.7; py = qy - 5.3; }
  return s / n;
}

async function init() {
  const [dem, ins, land, rivers, places] = await Promise.all([
    loadGrid('dem'), loadGrid('inset'), decode('./data/land.webp'),
    fetch('./data/rivers.json').then((r) => r.json()), fetch('/data/places.geojson').then((r) => r.json()),
  ]);
  INSIDE = new Uint8Array(N); for (let i = 0; i < N; i++) INSIDE[i] = ins[i] > 50 ? 1 : 0;
  const near = new Float32Array(N); for (let i = 0; i < N; i++) near[i] = INSIDE[i]; // trusted heights (inset is cut inside the outline)
  DIST = chamfer(INSIDE);
  // extend the terrain outside the outline: membrane fill + distant ridged ranges, sinking slowly
  const fill = pushPull(Float32Array.from(dem, (h, i) => (near[i] ? h : 0)), near.slice());
  const fillB = boxBlur(fill, 6, 2);
  E = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    if (near[i]) { E[i] = dem[i]; continue; }
    const x = i % GW, y = (i / GW) | 0, dk = DIST[i] * KM;
    const t = smooth(0, 4, dk);
    const base = fill[i] * (1 - t) + fillB[i] * t;
    const rn = ridged(x / 42, y / 42) - 0.5;
    E[i] = base + rn * 650 * smooth(0, 6, dk) - dk * 12;
  }
  for (let i = 0; i < N; i++) { const x = i % GW, y = (i / GW) | 0, ed = Math.min(x, y, GW - 1 - x, GH - 1 - y); if (ed < 90) E[i] = 850 + (E[i] - 850) * smooth(0, 90, ed); }
  HXG = new Float32Array(N); HYG = new Float32Array(N);
  for (let y = 1; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) { const i = y * GW + x; HXG[i] = (E[i + 1] - E[i - 1]) / (2 * 56.4); HYG[i] = (E[i + GW] - E[i - GW]) / (2 * 56.4); }
  NZG = new Float32Array(N); for (let i = 0; i < N; i++) NZG[i] = fbm((i % GW) * 0.11, ((i / GW) | 0) * 0.11, 3);
  const Eb = boxBlur(E, 2);
  { const Ew = boxBlur(E, 9, 2); RDG = new Float32Array(N); for (let i = 0; i < N; i++) RDG[i] = Math.max(-1, Math.min(1, (Eb[i] - Ew[i]) / 110)); }
  LO = boxBlur(minmaxFilter(Eb, 22, false), 10, 2);
  HI = boxBlur(minmaxFilter(Eb, 16, true), 8, 2);
  LF = new Float32Array(N); LR = new Float32Array(N); LWt = new Float32Array(N);
  for (let i = 0; i < N; i++) { LF[i] = land[i * 4] / 255; LR[i] = land[i * 4 + 1] / 255; LWt[i] = land[i * 4 + 2] / 255; }
  LF = boxBlur(LF, 1); LR = boxBlur(LR, 1);

  // valley axis: per 0.5 km bin of u, the depth of the valley floor, smoothed
  U0 = 1e9; U1 = -1e9; let vmin = 1e9, vmax = -1e9;
  for (let i = 0; i < N; i++) if (INSIDE[i]) { const [u, v] = gridToUV(i % GW, (i / GW) | 0); if (u < U0) U0 = u; if (u > U1) U1 = u; }
  U0 += 1.0; U1 -= 1.0;
  VR0 = U0 - 20; VRS = 0.5; const nb = Math.ceil((U1 - U0 + 40) / VRS);
  const bmin = new Float32Array(nb).fill(1e9);
  for (let i = 0; i < N; i++) if (INSIDE[i]) { const [u] = gridToUV(i % GW, (i / GW) | 0); const b = Math.floor((u - VR0) / VRS); bmin[b] = Math.min(bmin[b], dem[i]); }
  const sw = new Float32Array(nb), sv = new Float32Array(nb);
  for (let i = 0; i < N; i++) if (INSIDE[i]) {
    const [u, v] = gridToUV(i % GW, (i / GW) | 0); const b = Math.floor((u - VR0) / VRS);
    const w = Math.exp(-(dem[i] - bmin[b]) / 45); sw[b] += w; sv[b] += w * v;
  }
  let raw = new Float32Array(nb), last = 0;
  for (let b = 0; b < nb; b++) if (sw[b] > 0) { raw[b] = sv[b] / sw[b]; last = raw[b]; }
  let first = raw.findIndex((v, b) => sw[b] > 0); for (let b = 0; b < first; b++) raw[b] = raw[first];
  for (let b = 0; b < nb; b++) if (sw[b] > 0) last = raw[b]; else raw[b] = last;
  VREF = new Float32Array(nb); const sig = 5.5 / VRS;
  for (let b = 0; b < nb; b++) { let s = 0, w = 0; for (let k = -3 * sig; k <= 3 * sig; k++) { const q = Math.min(nb - 1, Math.max(0, Math.round(b + k))); const g = Math.exp(-k * k / (2 * sig * sig)); s += raw[q] * g; w += g; } VREF[b] = s / w; }

  // rivers (Chaikin-smoothed)
  RIVERS = rivers.map((l) => { let p = l; for (let it = 0; it < 2; it++) { const q = [p[0]]; for (let k = 0; k < p.length - 1; k++) { const a = p[k], b = p[k + 1]; q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2]], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, b[2]]); } q.push(p[p.length - 1]); p = q; } return p; });
  // places with screen anchors
  PLACES = places.features.map((f, id) => {
    const [lon, lat] = f.geometry.coordinates, gx = lon2gx(lon), gy = lat2gy(lat);
    const h = sampleE(gx, gy), [u, v] = gridToUV(gx, gy), d = v - vref(u);
    const p = f.properties;
    return { id, name: p.name, kind: p.kind, priority: p.priority, alt: p.altitude ?? Math.round(h / 5) * 5, desc: p.description, muni: p.municipality, gx, gy, h, u, d, xs: u2x(u), ys: screenY(d, h) };
  }).filter((p) => p.xs > XL0 - 0.2 && p.xs < XL0 + LW + 0.2);
  // visibility of each place: march its column and see whether nearer ground rises above it
  for (const p of PLACES) {
    let top = -9, u = p.u, vr = vref(u);
    for (let d = D_NEAR; d < p.d - 0.35; d += 0.02) { const [gx, gy] = uvToGrid(u, vr + d); top = Math.max(top, screenY(d, sampleE(gx, gy))); }
    p.hidden = Math.max(0, top - p.ys); // how far below the occluding ridge (scroll units)
  }
  // the old road: through the valley villages, west → east
  const roadNames = ['Martinet', 'Bellver de Cerdanya', 'Isòvol', 'Ger', 'Bolvir', 'Puigcerdà', 'la Guingueta d\'Ix', 'Sallagosa', 'Llo', 'Eina', 'Sant Pere dels Forcats', 'Montlluís'];
  ROAD = roadNames.map((n) => PLACES.find((p) => p.name === n)).filter(Boolean).sort((a, b) => a.u - b.u).map((p) => [p.gx, p.gy]);
  // densify road with gentle meanders
  const rd = []; for (let k = 0; k < ROAD.length - 1; k++) { const [ax, ay] = ROAD[k], [bx, by] = ROAD[k + 1]; const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 1.5); for (let i = 0; i < n; i++) { const t = i / n, w = Math.sin(t * Math.PI) * (hash2(k, 7) - 0.5) * 18; const nx = -(by - ay), ny = bx - ax, nl = Math.hypot(nx, ny) || 1; rd.push([ax + (bx - ax) * t + nx / nl * w * Math.sin(t * Math.PI * 2 + k), ay + (by - ay) * t + ny / nl * w * Math.sin(t * Math.PI * 2 + k)]); } }
  rd.push(ROAD[ROAD.length - 1]); ROAD = rd;
  // pastoral life: flocks, herds, haystacks on the open meadows; travellers along the old road
  FIGS = [];
  for (let gy = 2; gy < GH - 2; gy += 5) for (let gx = 2; gx < GW - 2; gx += 5) {
    const jx = gx + hash2(gx, gy) * 5, jy = gy + hash2(gy + 3, gx + 1) * 5, i = (jy | 0) * GW + (jx | 0);
    if (!INSIDE[i]) continue;
    const sl = Math.hypot(HXG[i], HYG[i]), h = E[i], f = LF[i], w = LWt[i];
    if (sl > 0.16 || f > 0.25 || w > 0.3 || h > 2200) continue;
    if (PLACES.some((p) => p.priority >= 2 && Math.abs(p.gx - jx) < 6 && Math.abs(p.gy - jy) < 6)) continue;
    const r = hash2(jx * 7 | 0, jy * 13 | 0);
    const meadow = sl < 0.1 && h < 1500;
    let type = null;
    if (r < 0.05) type = 'flock'; else if (r < 0.085) type = 'herd'; else if (meadow && r < 0.15) type = 'hay'; else if (h > 1600 && r < 0.11) type = 'flock';
    if (type) FIGS.push({ gx: jx, gy: jy, type, seed: hash2(jx | 0, 77 + (jy | 0)) });
  }
  let acc = 0;
  for (let k = 1; k < ROAD.length; k++) {
    acc += Math.hypot(ROAD[k][0] - ROAD[k - 1][0], ROAD[k][1] - ROAD[k - 1][1]);
    if (acc > 16 + hash2(k, 3) * 14) { acc = 0; const r = hash2(k, 9); FIGS.push({ gx: ROAD[k][0], gy: ROAD[k][1], type: r < 0.3 ? 'cart' : r < 0.55 ? 'rider' : r < 0.8 ? 'walkers' : 'mule', seed: hash2(k, 11), road: true }); }
  }
  READY = true;
}
function vref(u) { const q = (u - VR0) / VRS; const i = Math.max(0, Math.min(VREF.length - 2, Math.floor(q))), f = Math.max(0, Math.min(1, q - i)); return VREF[i] * (1 - f) + VREF[i + 1] * f; }
const SUN = [XL0 + 5.05, 0.865, 0.034];
const SEPS = [XL0 + 1.45, XL0 + 3.75, XL0 + 6.1, XL0 + 7.55];
const u2x = (u) => XL0 + (u - U0) / (U1 - U0) * LW;
const x2u = (x) => U0 + (x - XL0) / LW * (U1 - U0);
function sampleF(F, gx, gy) {
  if (gx < 0) gx = 0; else if (gx > GW - 1.001) gx = GW - 1.001; if (gy < 0) gy = 0; else if (gy > GH - 1.001) gy = GH - 1.001;
  const ix = gx | 0, iy = gy | 0, fx = gx - ix, fy = gy - iy, i = iy * GW + ix;
  return (F[i] * (1 - fx) + F[i + 1] * fx) * (1 - fy) + (F[i + GW] * (1 - fx) + F[i + GW + 1] * fx) * fy;
}
const sampleE = (gx, gy) => sampleF(E, gx, gy);

// ---------------------------------------------------------------- palette
const C = {
  ochre: [200, 152, 88], ochreD: [150, 96, 56], olive: [168, 172, 98], malL: [150, 196, 128], mal: [62, 146, 110], malD: [30, 94, 78],
  azL: [120, 160, 206], az: [56, 102, 172], azD: [33, 66, 136], white: [246, 241, 226], haze: [200, 208, 196],
  silk: [221, 189, 128], ink: [44, 40, 34], gold: [214, 168, 72], goldL: [246, 220, 140], vermilion: [196, 70, 44], cinnabar: [192, 52, 40],
  fields: [[184, 210, 112], [150, 202, 116], [126, 192, 122], [206, 200, 118], [168, 210, 128], [140, 200, 138], [214, 208, 134], [112, 182, 118], [196, 214, 140]],
};
const RAMP = [[0, [208, 178, 106]], [0.14, [178, 192, 106]], [0.3, [126, 188, 122]], [0.5, [50, 150, 118]], [0.68, [40, 120, 150]], [0.84, [44, 92, 172]], [1, [30, 62, 140]]];
function ramp(t, out) {
  if (t <= 0) { out[0] = RAMP[0][1][0]; out[1] = RAMP[0][1][1]; out[2] = RAMP[0][1][2]; return; }
  for (let k = 1; k < RAMP.length; k++) if (t <= RAMP[k][0] || k === RAMP.length - 1) {
    const a = RAMP[k - 1], b = RAMP[k], f = Math.min(1, (t - a[0]) / (b[0] - a[0])), g = f * f * (3 - 2 * f);
    out[0] = a[1][0] + (b[1][0] - a[1][0]) * g; out[1] = a[1][1] + (b[1][1] - a[1][1]) * g; out[2] = a[1][2] + (b[1][2] - a[1][2]) * g; return;
  }
}

// ---------------------------------------------------------------- tile painting
const LX = -0.62, LY = 0.18, LZ = 0.76; // light (grid frame: x east, y south, z up), from the WSW / upper left
function paintTile(job) {
  const { S, level, x0, y0, tw, th } = job; // tile pixel rect in painting px at scale S (px per unit)
  // the G-buffer extends above and below the tile so that layer effects (crest colour, foot mist) are seamless
  const pad = 28, EXT_T = Math.ceil(0.17 * S), EXT_B = Math.ceil(0.12 * S);
  const W = tw + 2 * pad, Hh = th + 2 * pad + EXT_T + EXT_B, px0 = x0 - pad, py0 = y0 - pad - EXT_T;
  const J0 = EXT_T, J1 = Hh - EXT_B; // rows actually painted
  const M = W * Hh;
  const GX = new Float32Array(M), GY = new Float32Array(M), HB = new Float32Array(M), DB = new Float32Array(M).fill(1e9);
  const edges = []; // per column arrays [row, d]
  const sc = S / 1380; // brush scale relative to a phone at level 0
  // ---- march
  for (let i = 0; i < W; i++) {
    const xs = (px0 + i + 0.5) / S, u = x2u(xs), vr = vref(u);
    const [bx, by] = uvToGrid(u, vr), ex = []; edges.push(ex);
    let top = 1e9, prevR = 1e9, prevD = D_NEAR, prevH = 0, prevGX = 0, prevGY = 0, prevVis = false, lastVisD = D_NEAR, lastVisH = 0;
    let d = D_NEAR;
    while (d < D_FAR) {
      const gx = bx + d * NX / KM, gy = by + d * NY / KM, h = 850 + (sampleE(gx, gy) - 850) * smooth(D_FAR, D_FAR - 12, d) * smooth(D_NEAR, D_NEAR + 3, d);
      const ys = Yd(d) + (h - 1100) * 0.001 * Kd(d), r = (1 - ys) * S - py0;
      if (r < top) {
        if (!prevVis && top < 1e8 && d - lastVisD > 0.06) ex.push(top, lastVisD, d - lastVisD);
        const jA = Math.max(0, Math.ceil(r - 0.5)), jB = Math.min(Hh - 1, Math.ceil(top - 0.5) - 1);
        const span = prevR - r;
        for (let j = jB; j >= jA; j--) {
          const t = span > 1e-6 ? Math.min(1, Math.max(0, (prevR - (j + 0.5)) / span)) : 1, q = j * W + i;
          GX[q] = prevGX + (gx - prevGX) * t; GY[q] = prevGY + (gy - prevGY) * t; HB[q] = prevH + (h - prevH) * t; DB[q] = prevD + (d - prevD) * t;
        }
        top = r; prevVis = true; lastVisD = d; lastVisH = h;
        if (top <= 0) break;
      } else prevVis = false;
      prevR = r; prevD = d; prevH = h; prevGX = gx; prevGY = gy;
      const dy = Yd.d(d) * S; d += Math.min(0.05, Math.max(0.0025, 0.55 / dy));
    }
    if (top > 0 && top < 1e8) ex.push(top, lastVisD, -1); // skyline
  }
  // ---- layers: per column, a running 'crest' weight that decays below every depth jump (the outline of a
  // range against something farther or the sky) and a 'foot mist' weight that decays above every jump to a
  // much nearer ridge. Pixel-based, so it stays continuous from column to column.
  const CREST = new Float32Array(M), FOOT = new Float32Array(M);
  const kc = 1 / (0.095 * S);
  for (let i = 0; i < W; i++) {
    const xs = (px0 + i + 0.5) / S, mwBase = 0.022 + 0.085 * Math.pow(fbm(xs * 1.6, 4.4, 3), 1.6);
    let c = 0;
    for (let j = 1; j < Hh; j++) {
      const q = j * W + i, d = DB[q]; if (d > 1e8) { c = 0; continue; }
      let da = DB[q - W]; if (j > 3) da = Math.max(da, DB[q - 2 * W], DB[q - 3 * W]);
      const sj = da > 1e8 ? 1 : smooth(0.15, 2.0, da - d);
      c = Math.max(c - kc, sj); CREST[q] = c * c * (3 - 2 * c);
    }
    let f = 0;
    for (let j = Hh - 2; j >= 0; j--) {
      const q = j * W + i, d = DB[q]; if (d > 1e8) { f = 0; continue; }
      const db = DB[q + W], sj = db > 1e8 ? 0 : smooth(0.6, 3.2, d - db);
      f = Math.max(f - 1 / (mwBase * S * (0.6 + 0.6 * smooth(1, 12, d))), sj); FOOT[q] = f * f * (3 - 2 * f);
    }
  }
  // soften column-to-column flicker (thin slivers of far ground) with a horizontal box filter
  {
    const r = Math.max(2, Math.round(0.011 * S)), tmp = new Float32Array(W);
    for (const F of [CREST, FOOT]) for (let j = 0; j < Hh; j++) {
      const o = j * W; let acc = 0, n = 0;
      for (let i = -r; i < W + r; i++) {
        if (i + r < W) { acc += F[o + i + r]; n++; }
        if (i - r - 1 >= 0) { acc -= F[o + i - r - 1]; n--; }
        if (i >= 0 && i < W) tmp[i] = acc / n;
      }
      for (let i = 0; i < W; i++) { const v = DB[o + i] > 1e8 ? 0 : tmp[i]; F[o + i] = F === CREST ? v * v * (3 - 2 * v) : v; }
    }
  }
  // ---- per-pixel shading
  const img = new ImageData(W, Hh), P = img.data, MIST = new Float32Array(M), PA = new Float32Array(M), THK = new Float32Array(M);
  // low-frequency scroll-space noises, evaluated on a coarse lattice and interpolated
  const CS = 8, CW = Math.ceil(W / CS) + 2, CH = Math.ceil(Hh / CS) + 2;
  const BAND = new Float32Array(CW * CH), MOT = new Float32Array(CW * CH);
  for (let b = 0; b < CH; b++) for (let a = 0; a < CW; a++) { const xs = (px0 + a * CS) / S, ys = 1 - (py0 + b * CS) / S; BAND[b * CW + a] = fbm(xs * 2.4, ys * 9 + 3.1, 4); MOT[b * CW + a] = fbm(xs * 3.1, ys * 3.1, 3); }
  const coarse = (F, i, j) => { const fx = i / CS, fy = j / CS, a = fx | 0, b = fy | 0, u = fx - a, v = fy - b, o = b * CW + a; return (F[o] * (1 - u) + F[o + 1] * u) * (1 - v) + (F[o + CW] * (1 - u) + F[o + CW + 1] * u) * v; };
  const col = [0, 0, 0];
  for (let j = J0; j < J1; j++) {
    const ysP = 1 - (py0 + j + 0.5) / S;
    for (let i = 0; i < W; i++) {
      const q = j * W + i, xs = (px0 + i + 0.5) / S;
      const env = smooth(XL0 - 0.22, XL0 + 0.18, xs) * smooth(XL0 + LW + 0.22, XL0 + LW - 0.18, xs);
      if (DB[q] > 1e8 || xs < XL0 - 0.32 || xs > XL0 + LW + 0.32) {
        // sky: bare silk with a faint warm wash, paler toward the horizon, and a low cinnabar sun
        let a = 0, R = 250, G = 236, B = 200;
        if (DB[q] > 1e8 && xs > XL0 - 0.22 && xs < XL0 + LW + 0.22) {
          a = 0.16 * smooth(0.82, 0.5, ysP) * env;
          const sd = Math.hypot(xs - SUN[0], ysP - SUN[1]);
          if (sd < SUN[2] * 3) {
            const halo = 0.3 * (1 - smooth(SUN[2], SUN[2] * 3, sd)), disc = smooth(SUN[2] + 1.2 / S, SUN[2] - 0.6 / S, sd);
            a = Math.max(a, halo); R = 250 - 50 * disc; G = 236 - 160 * disc; B = 200 - 148 * disc; a = a + (0.78 - a) * disc;
          }
        }
        PA[q] = a; P[q * 4] = R; P[q * 4 + 1] = G; P[q * 4 + 2] = B; P[q * 4 + 3] = 255; continue;
      }
      const gx = GX[q], gy = GY[q], h = HB[q], d = DB[q];
      // normal
      const hx = sampleF(HXG, gx, gy), hy = sampleF(HYG, gx, gy);
      const nl = 1 / Math.hypot(hx, hy, 1), nx = -hx * nl, ny = -hy * nl, nz = nl;
      const slope = Math.hypot(hx, hy);
      const lam = Math.max(0, nx * LX + ny * LY + nz * LZ);
      const lo = sampleF(LO, gx, gy), hi = sampleF(HI, gx, gy);
      const rr = Math.min(1, Math.max(0, (h - lo) / (hi - lo + 140)));
      const dist = DIST[(Math.min(GH - 1, Math.max(0, gy | 0))) * GW + Math.min(GW - 1, Math.max(0, gx | 0))] * KM;
      const nz1 = sampleF(NZG, gx, gy);
      // mountain mineral ramp: ochre feet, malachite slopes, azurite crowns
      const crest = CREST[q] * (0.25 + 0.75 * smooth(-6, -0.5, d));
      const rdg = sampleF(RDG, gx, gy);
      let t = 0.1 + 0.36 * rr + 0.3 * rdg + 0.72 * crest + 0.22 * smooth(1500, 2700, h) - 0.28 * (1 - smooth(1120, 1400, h)) + (nz1 - 0.5) * 0.12;
      t += (0.55 - lam) * 0.16; // shade side bluer
      ramp(t, col);
      let R = col[0], G = col[1], B = col[2];
      // light: lit faces glow pale, shadow faces deepen
      const li = 0.92 + 0.26 * (lam - 0.55) + (nz1 - 0.5) * 0.06 + 0.06 * crest;
      R *= li; G *= li; B *= li * 0.9 + 0.1;
      // plain: patchwork of fields
      const plain = smooth(0.13, 0.045, slope) * smooth(1580, 1330, h) * (1 - smooth(0.4, 0.9, sampleF(LF, gx, gy)));
      if (plain > 0.01) {
        const fx = gx / 3.2, fy = gy / 2.6, cx = Math.floor(fx), cy = Math.floor(fy); let b1 = 9, b2 = 9, cid = 0;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) { const ax = cx + ox + hash2(cx + ox, cy + oy) * 0.9, ay = cy + oy + hash2(cy + oy + 91, cx + ox + 37) * 0.9; const dd = (ax - fx) * (ax - fx) + (ay - fy) * (ay - fy); if (dd < b1) { b2 = b1; b1 = dd; cid = hash2(cx + ox + 5, cy + oy + 11); } else if (dd < b2) b2 = dd; }
        const fc = C.fields[Math.floor(cid * C.fields.length)], edge = smooth(0.0, 0.06 / Math.max(0.6, sc), Math.sqrt(b2) - Math.sqrt(b1));
        const fl = 0.95 + 0.1 * (lam - 0.6) + (vnoise(xs * 220, ysP * 220) - 0.5) * 0.06;
        const fr = fc[0] * fl * (0.86 + 0.14 * edge), fg = fc[1] * fl * (0.88 + 0.12 * edge), fb = fc[2] * fl * (0.9 + 0.1 * edge);
        R += (fr - R) * plain; G += (fg - G) * plain; B += (fb - B) * plain;
      }
      // forest ground: deep malachite under the pines
      const fo = sampleF(LF, gx, gy) * (1 - plain * 0.6);
      if (fo > 0.05) { const k = smooth(0.05, 0.8, fo) * 0.86; R += (C.malD[0] * (0.85 + lam * 0.3) - R) * k; G += (C.malD[1] * (0.85 + lam * 0.3) - G) * k; B += (C.malD[2] * (0.85 + lam * 0.3) - B) * k; }
      // bare rock & scree high up: pale azurite-grey with ochre
      const ro = sampleF(LR, gx, gy);
      if (ro > 0.05) { const k = smooth(0.05, 0.9, ro) * 0.45; R += (162 * li - R) * k; G += (176 * li - G) * k; B += (196 * li - B) * k; }
      // snow / shell-white on the highest crowns
      const sn = smooth(2620, 2860, h + (nz1 - 0.5) * 220) * smooth(0.15, 0.5, lam);
      if (sn > 0) { R += (C.white[0] - R) * sn * 0.8; G += (C.white[1] - G) * sn * 0.8; B += (C.white[2] - B) * sn * 0.8; }
      // water
      const wa = sampleF(LWt, gx, gy);
      if (wa > 0.35) { const k = smooth(0.35, 0.7, wa); const rip = 0.94 + 0.06 * Math.sin(ysP * S * 0.9 + vnoise(xs * 400, ysP * 60) * 6); R += (196 * rip - R) * k; G += (214 * rip - G) * k; B += (206 * rip - B) * k; }
      // mineral grain
      const gr = (hash2(i + px0 * 7, j + py0 * 13) - 0.5) * 14;
      R += gr; G += gr; B += gr;
      // atmospheric distance: far and beyond-the-border ranges go pale, bluish, thin
      const far = Math.max(smooth(11, 34, d) * 0.62, smooth(0.5, 7, dist) * 0.72);
      R += (C.haze[0] - R) * far; G += (C.haze[1] - G) * far; B += (C.haze[2] - B) * far;
      let alpha = (0.93 - 0.18 * plain) * (1 - 0.45 * far);
      // mist: lies in the hollows at the foot of each range, thicker with distance, and closes the scroll ends
      const foot = smooth(260, 20, h - lo);
      const md = 0.25 + 0.75 * smooth(1.5, 7, d);
      const band = coarse(BAND, i, j);
      let mist = foot * md * smooth(0.36, 0.62, band + 0.12 * smooth(4, 14, d)) * 0.7;
      mist = Math.max(mist, FOOT[q] * (0.6 + 0.4 * smooth(1, 8, d)));
      // cloud banks that separate the scenes, and low mist along the foot of the northern ranges
      if (d > 1) {
        const sep = SEPS.reduce((m, x) => Math.max(m, Math.exp(-(((xs - x) / 0.22) ** 2))), 0);
        if (sep > 0.01) {
          const yB = 0.3 + 0.05 * (band - 0.5), yT = 0.56 + 0.08 * (coarse(MOT, i, j) - 0.5);
          mist = Math.max(mist, sep * smooth(yB, yB + 0.06, ysP) * smooth(yT, yT - 0.07, ysP) * smooth(0.22, 0.48, band + 0.15 * sep) * smooth(1, 3, d));
        }
        mist = Math.max(mist, smooth(170, 25, h - lo) * smooth(2.5, 5, d) * smooth(0.42, 0.62, band) * 0.85);
        mist = Math.max(mist, smooth(-0.25, -0.6, rdg) * smooth(0.45, 0.7, band) * smooth(2, 6, d) * 0.7);
      }
      mist = Math.max(mist, 1 - env);
      MIST[q] = Math.min(1, mist); PA[q] = alpha; THK[q] = smooth(0.42, 0.7, t) * (1 - plain) * (1 - far);
      P[q * 4] = R; P[q * 4 + 1] = G; P[q * 4 + 2] = B; P[q * 4 + 3] = 255;
    }
  }
  // composite paint over the silk colour (silk texture comes last)
  for (let q = 0; q < M; q++) {
    const a = PA[q], s0 = C.silk;
    P[q * 4] = s0[0] + (P[q * 4] - s0[0]) * a; P[q * 4 + 1] = s0[1] + (P[q * 4 + 1] - s0[1]) * a; P[q * 4 + 2] = s0[2] + (P[q * 4 + 2] - s0[2]) * a; P[q * 4 + 3] = 255;
  }
  const cv = new OffscreenCanvas(W, Hh), cx = cv.getContext('2d', { willReadFrequently: true });
  cx.putImageData(img, 0, 0);
  const vis = (i, j, d, tol) => { if (i < 0 || j < 0 || i >= W || j >= Hh) return false; const dd = DB[(j | 0) * W + (i | 0)]; return dd < 1e8 && Math.abs(dd - d) < tol; };
  const envAt = (xs) => smooth(XL0 - 0.15, XL0 + 0.22, xs) * smooth(XL0 + LW + 0.15, XL0 + LW - 0.22, xs);
  const toPx = (xs, ys) => [xs * S - px0, (1 - ys) * S - py0];

  // ---- texture strokes (cun): hemp-fibre lines that follow the real fall lines of the slopes
  {
    const sp = 0.0046 / Math.pow(2, level * 0.65), cs = Math.floor(px0 / S / sp) - 1, ce = Math.ceil((px0 + W) / S / sp) + 1, rs = Math.floor((py0 + J0 - 10) / S / sp), re = Math.ceil((py0 + J1 + 30) / S / sp);
    const stepG = 0.3 / Math.pow(2, level * 0.5);
    cx.lineCap = 'round'; cx.lineJoin = 'round';
    for (let a = cs; a <= ce; a++) for (let b = rs; b <= re; b++) {
      const r1 = hash2(a * 3 + 1, b * 7 + 2);
      const x0 = (a + hash2(a, b)) * sp * S - px0, y0 = (b + hash2(b + 9, a + 3)) * sp * S - py0;
      if (x0 < 1 || y0 < 1 || x0 >= W - 1 || y0 >= Hh - 1) continue;
      const q0 = (y0 | 0) * W + (x0 | 0); if (DB[q0] > 1e8) continue;
      let gx = GX[q0], gy = GY[q0];
      const hx0 = sampleF(HXG, gx, gy), hy0 = sampleF(HYG, gx, gy), slope = Math.hypot(hx0, hy0);
      const ev = envAt((px0 + x0) / S);
      const dens = smooth(0.22, 0.55, slope) * (0.35 + 0.65 * CREST[q0]) + 0.25 * smooth(0.45, 0.8, slope);
      if (r1 > dens || MIST[q0] > 0.45 || ev < 0.15) continue;
      const far = smooth(8, 26, DB[q0]);
      const pr = P[q0 * 4], pg = P[q0 * 4 + 1], pb = P[q0 * 4 + 2];
      const nSteps = Math.round((10 + 14 * r1) * (1 - 0.5 * far));
      cx.beginPath(); cx.moveTo(x0, y0); let n = 0, lx = x0, ly = y0;
      for (let k = 0; k < nSteps; k++) {
        const hx = sampleF(HXG, gx, gy), hy = sampleF(HYG, gx, gy), l = Math.hypot(hx, hy); if (l < 0.08) break;
        gx -= hx / l * stepG; gy -= hy / l * stepG;
        const [u, v] = gridToUV(gx, gy), dd = v - vref(u), [x, y] = toPx(u2x(u), screenY(dd, sampleE(gx, gy)));
        if (!vis(x, y, dd, 0.35)) break;
        cx.lineTo(x, y); lx = x; ly = y; n++;
      }
      if (n < 3) continue;
      const k = (0.42 + 0.3 * CREST[q0]) * (1 - far * 0.7) * ev;
      cx.strokeStyle = `rgba(${pr * 0.42 | 0},${pg * 0.48 | 0},${pb * 0.6 | 0},${k.toFixed(3)})`;
      cx.lineWidth = Math.max(0.55, 0.8 * sc * (0.6 + r1) * Math.pow(2, level * 0.3)); cx.stroke();
    }
  }
  // ---- rivers: pale meandering bands with fine ink banks
  {
    cx.lineJoin = 'round'; cx.lineCap = 'round';
    for (const l of RIVERS) {
      const acc = l[l.length - 1][2]; const w = (0.8 + 1.5 * Math.log10(acc / 800)) * sc * Math.pow(2, level * 0.5);
      const pts = l.map(([gx, gy]) => { const [u, v] = gridToUV(gx, gy), dd = v - vref(u), h = sampleE(gx, gy) + 4; const [x, y] = toPx(u2x(u), screenY(dd, h)); return [x, y, dd, vis(x, y + 1.5, dd, 0.5) && envAt(u2x(u)) > 0.3]; });
      for (let pass = 0; pass < 2; pass++) {
        cx.beginPath(); let on = false;
        for (const [x, y, dd, ok] of pts) { if (!ok) { on = false; continue; } if (!on) { cx.moveTo(x, y); on = true; } else cx.lineTo(x, y); }
        const far = 1 - 0.5 * smooth(8, 25, pts[0][2]);
        if (pass === 0) { cx.strokeStyle = `rgba(52,72,86,${0.55 * far})`; cx.lineWidth = w * far + 1.2 * sc; }
        else { cx.strokeStyle = `rgba(226,234,222,${0.95 * far})`; cx.lineWidth = w * far; }
        cx.stroke();
      }
    }
  }
  // ---- the old road (ochre track) between the valley villages
  {
    cx.beginPath(); let on = false;
    for (const [gx, gy] of ROAD) { const [u, v] = gridToUV(gx, gy), dd = v - vref(u), h = sampleE(gx, gy) + 2; const [x, y] = toPx(u2x(u), screenY(dd, h)); if (!vis(x, y + 1, dd, 0.6)) { on = false; continue; } if (!on) { cx.moveTo(x, y); on = true; } else cx.lineTo(x, y); }
    cx.setLineDash([3 * sc, 2 * sc]); cx.strokeStyle = 'rgba(150,104,60,0.55)'; cx.lineWidth = 1.4 * sc * Math.pow(2, level * 0.5); cx.stroke(); cx.setLineDash([]);
  }
  // ---- contour outlines of the ranges: ink with a gold-leaf lining
  {
    const chains = []; let active = [];
    for (let i = 0; i < W; i++) {
      const ex = edges[i], next = [];
      for (let k = 0; k < ex.length; k += 3) {
        const row = ex[k], d = ex[k + 1], sky = ex[k + 2] < 0;
        if (row < -6 || row > Hh + 6 || (!sky && ex[k + 2] < 0.25)) continue;
        let best = null, bd = 1e9;
        for (const c of active) { const L = c[c.length - 1]; const dr = Math.abs(L[1] - row), ddp = Math.abs(L[2] - d); if (dr < 3 + 2 * sc && ddp < 1.2 && dr + ddp < bd && !c.taken) { bd = dr + ddp; best = c; } }
        if (best) { best.push([i, row, d, sky]); best.taken = true; next.push(best); } else { const c = [[i, row, d, sky]]; c.taken = true; chains.push(c); next.push(c); }
      }
      for (const c of next) c.taken = false; active = next;
    }
    cx.lineCap = 'round'; cx.lineJoin = 'round';
    for (const c of chains) {
      if (c.length < 5) continue;
      // smooth rows
      const sm = c.map((p, k) => { let s = 0, n = 0; for (let o = -2; o <= 2; o++) { const q = c[k + o]; if (q) { s += q[1]; n++; } } return [p[0], s / n, p[2], p[3]]; });
      const far = smooth(10, 32, c[0][2]);
      const env = envAt((px0 + c[0][0]) / S);
      if (env < 0.05) continue;
      // gold lining just inside the ridge (lit side stronger)
      for (let k = 1; k < sm.length; k++) {
        const a = sm[k - 1], b = sm[k], xs = (px0 + b[0]) / S;
        const wv = 0.55 + 0.9 * vnoise(xs * 60, 3.3), gw = (1.1 + 1.6 * wv) * sc * (1 - far * 0.6) * Math.pow(2, level * 0.3);
        const gl = 0.5 + 0.5 * vnoise(xs * 140, 9.1);
        cx.strokeStyle = `rgba(${Math.round(206 + 40 * gl)},${Math.round(160 + 58 * gl)},${Math.round(64 + 70 * gl)},${((0.85 - far * 0.6) * env).toFixed(3)})`;
        cx.lineWidth = gw; cx.beginPath(); cx.moveTo(a[0], a[1] + gw * 0.55); cx.lineTo(b[0], b[1] + gw * 0.55); cx.stroke();
      }
      for (let k = 1; k < sm.length; k++) {
        const a = sm[k - 1], b = sm[k], xs = (px0 + b[0]) / S;
        const wv = vnoise(xs * 45, 1.7), iw = (0.5 + 1.1 * wv * wv) * sc * (1 - far * 0.55) * Math.pow(2, level * 0.25);
        cx.strokeStyle = `rgba(${b[3] ? '38,52,84' : '30,44,62'},${((0.85 - far * 0.55) * env).toFixed(3)})`;
        cx.lineWidth = iw; cx.beginPath(); cx.moveTo(a[0], a[1]); cx.lineTo(b[0], b[1]); cx.stroke();
      }
    }
  }
  // ---- pines: tiny ink clusters on wooded ground
  {
    const sp = 0.0042 / Math.pow(2, level * 0.5);
    const cs = Math.floor(px0 / S / sp) - 2, ce = Math.ceil((px0 + W) / S / sp) + 2, rs = Math.floor((py0 + J0 - 10) / S / sp), re = Math.ceil((py0 + J1 + 40) / S / sp);
    const trees = [];
    for (let b = rs; b <= re; b++) for (let a = cs; a <= ce; a++) {
      const x = (a + hash2(a + 11, b)) * sp * S - px0, y = (b + hash2(b + 5, a - 3)) * sp * S - py0;
      if (x < -10 || y < 0 || x >= W + 10 || y >= Hh) continue;
      const q = (y | 0) * W + Math.min(W - 1, Math.max(0, x | 0)); if (DB[q] > 1e8) continue;
      const f = sampleF(LF, GX[q], GY[q]); const r = hash2(a * 13 + 7, b * 17 + 3);
      // a few lone pines also on the open slopes
      const lone = 0.035 * smooth(1300, 1700, HB[q]) * (1 - smooth(2200, 2400, HB[q]));
      const ev = envAt((px0 + x) / S);
      if (r > f * 0.95 + lone || MIST[q] > 0.6 || ev < 0.2) continue;
      trees.push([x, y, DB[q], r, 1 - (1 - MIST[q]) * ev]);
    }
    trees.sort((p, q) => p[1] - q[1]);
    for (const [x, y, d, r, mi] of trees) {
      const far = smooth(4, 28, d), s = (0.0105 * S / Math.pow(2, level * 0.3)) * (1 - 0.55 * far) * (0.75 + 0.5 * r);
      if (s < 2.2) { cx.fillStyle = `rgba(22,58,52,${0.7 * (1 - far * 0.6)})`; cx.fillRect(x - 0.6, y - s, 1.2, s); continue; }
      const a = (1 - far * 0.65) * (1 - mi);
      // trunk
      cx.strokeStyle = `rgba(52,38,30,${0.8 * a})`; cx.lineWidth = Math.max(0.5, s * 0.07); cx.beginPath(); cx.moveTo(x, y + s * 0.1); cx.lineTo(x + (r - 0.5) * s * 0.1, y - s * 0.95); cx.stroke();
      // tiers of needles: deep malachite masses with a lit dab, ink-ticked
      const tiers = 3 + (r * 2 | 0);
      for (let k = 0; k < tiers; k++) {
        const ty = y - s * (0.25 + 0.72 * k / tiers), tw = s * (0.42 - 0.3 * k / tiers) * (0.85 + 0.3 * hash2(k, r * 1e4));
        cx.fillStyle = `rgba(${18 + k * 4},${70 + k * 6},${58 + k * 3},${0.92 * a})`;
        cx.beginPath(); cx.ellipse(x, ty, tw, s * 0.11, 0, 0, Math.PI * 2); cx.fill();
        cx.fillStyle = `rgba(110,170,120,${0.55 * a})`;
        cx.beginPath(); cx.ellipse(x - tw * 0.35, ty - s * 0.03, tw * 0.45, s * 0.05, 0, 0, Math.PI * 2); cx.fill();
      }
    }
  }
  // ---- tiny pastoral life
  drawFigures(cx, S, level, W, Hh, DB, MIST, sc, toPx, vis, envAt);
  // ---- villages: white walls, red roofs, a bell tower
  drawVillages(cx, S, level, px0, py0, W, Hh, DB, sc, toPx);
  // ---- sky: auspicious clouds, a low sun, wild geese
  drawSky(cx, S, level, px0, py0, W, Hh, sc);

  // ---- final: mist veils and the silk itself (weave, craquelure, age)
  const out = cx.getImageData(0, J0, W, J1 - J0), O = out.data;
  const thread = 0.0015 * S / Math.max(1, Math.pow(2, level) * 0.75); // thread pitch in px
  for (let j = J0; j < J1; j++) {
    const ysP = 1 - (py0 + j + 0.5) / S; const yp = py0 + j;
    const rowT = hash2(Math.floor(yp / thread), 77);
    const edgeAge = smooth(0.06, 0, ysP) + smooth(0.94, 1, ysP);
    for (let i = 0; i < W; i++) {
      const q = j * W + i, o = ((j - J0) * W + i) * 4, xp = px0 + i, xs = (xp + 0.5) / S;
      let R = O[o], G = O[o + 1], B = O[o + 2];
      const mi = MIST[q];
      if (mi > 0) { const k = mi * 0.92; R += (C.white[0] - R) * k; G += (C.white[1] - G) * k; B += (C.white[2] - B) * k; }
      const fade = smooth(XL0 - 0.32, XL0 - 0.08, xs) * smooth(XL0 + LW + 0.32, XL0 + LW + 0.08, xs);
      if (fade < 1 && (PA[q] > 0 || mi > 0)) { R = C.silk[0] + (R - C.silk[0]) * fade; G = C.silk[1] + (G - C.silk[1]) * fade; B = C.silk[2] + (B - C.silk[2]) * fade; }
      // weave: warp & weft threads with slub variations
      const colT = hash2(Math.floor(xp / thread), 31);
      const wx = Math.sin(xp / thread * Math.PI * 2), wy = Math.sin(yp / thread * Math.PI * 2);
      const weave = 1 + 0.035 * wx * wy + 0.025 * (colT - 0.5) + 0.025 * (rowT - 0.5);
      // aged silk: warm mottling & foxing, darker toward the mounted edges
      const mot = coarse(MOT, i, j);
      const age = 1 - 0.06 * mot - 0.08 * edgeAge - 0.035 * smooth(0.66, 0.85, vnoise(xs * 9 + 40, ysP * 9));
      // craquelure in the thick mineral paint
      let crack = 1;
      if (THK[q] > 0.05 && mi < 0.6) {
        const cx2 = xs * 120, cy2 = ysP * 120, ix = Math.floor(cx2), iy = Math.floor(cy2); let f1 = 9, f2 = 9;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) { const ax = ix + ox + hash2(ix + ox, iy + oy), ay = iy + oy + hash2(iy + oy + 50, ix + ox + 20); const dd = (ax - cx2) ** 2 + (ay - cy2) ** 2; if (dd < f1) { f2 = f1; f1 = dd; } else if (dd < f2) f2 = dd; }
        const w = Math.sqrt(f2) - Math.sqrt(f1); crack = 1 - 0.12 * smooth(1.1 / S * 120, 0.0, w) * THK[q] * (1 - mi);
      }
      const k = weave * age * crack;
      O[o] = R * k; O[o + 1] = G * k * 0.995; O[o + 2] = B * k * 0.985;
    }
  }
  cx.putImageData(out, 0, J0);
  // ---- colophon & seals: ink and cinnabar sink into the silk (multiply)
  cx.globalCompositeOperation = 'multiply'; drawColophon(cx, S, px0, py0, sc); cx.globalCompositeOperation = 'source-over';
  const res = new OffscreenCanvas(tw, th); res.getContext('2d').drawImage(cv, -pad, -pad - EXT_T);
  return res.transferToImageBitmap();
}

function drawVillages(cx, S, level, px0, py0, W, Hh, DB, sc, toPx) {
  const counts = { 4: 34, 3: 18, 2: 9, 1: 3 };
  const unit = 0.0074 * S / Math.pow(2, level * 0.12);
  for (const p of PLACES) {
    if (p.hidden > 0.004 || p.xs < XL0 - 0.1 || p.xs > XL0 + LW + 0.1) continue;
    const [x, y] = toPx(p.xs, p.ys); if (x < -80 * sc * (1 + level) || x > W + 80 * sc * (1 + level) || y < -60 || y > Hh + 60) continue;
    const n = counts[p.priority] || 2, far = smooth(6, 26, p.d), s = unit * (1 - 0.45 * far);
    const houses = [];
    for (let k = 0; k < n; k++) {
      const a = hash2(p.id * 31 + k, 5) * Math.PI * 2, rr = Math.sqrt(hash2(p.id * 17 + k, 9)) * s * (1.1 + Math.sqrt(n) * 0.9);
      const hx = x + Math.cos(a) * rr * 1.5, hy = y + Math.sin(a) * rr * 0.45;
      const q = (hy | 0) * W + (hx | 0);
      if (hx >= 0 && hy >= 0 && hx < W && hy < Hh && (DB[q] > 1e8 || Math.abs(DB[q] - p.d) > 1.2)) continue;
      houses.push([hx, hy, hash2(p.id, k * 3 + 1)]);
    }
    houses.sort((a, b) => a[1] - b[1]);
    const tower = p.priority >= 2 ? Math.floor(houses.length * 0.4) : -1;
    houses.forEach(([hx, hy, r], k) => {
      const w = s * (0.75 + 0.5 * r), h = s * (0.5 + 0.25 * r);
      cx.lineWidth = Math.max(0.5, 0.45 * sc);
      if (k === tower) {
        const tw = s * 0.45, th = s * 1.6;
        cx.fillStyle = '#efe7d2'; cx.fillRect(hx - tw / 2, hy - th, tw, th);
        cx.strokeStyle = 'rgba(50,40,32,0.8)'; cx.strokeRect(hx - tw / 2, hy - th, tw, th);
        cx.fillStyle = '#7c8a96'; cx.beginPath(); cx.moveTo(hx - tw * 0.65, hy - th); cx.lineTo(hx, hy - th - s * 0.7); cx.lineTo(hx + tw * 0.65, hy - th); cx.closePath(); cx.fill(); cx.stroke();
        return;
      }
      cx.fillStyle = '#f2ead6'; cx.fillRect(hx - w / 2, hy - h, w, h);
      cx.strokeStyle = 'rgba(56,44,34,0.75)'; cx.strokeRect(hx - w / 2, hy - h, w, h);
      cx.fillStyle = r > 0.3 ? '#c4502e' : '#8a5a48';
      cx.beginPath(); cx.moveTo(hx - w * 0.62, hy - h); cx.lineTo(hx - w * 0.3, hy - h - s * 0.42); cx.lineTo(hx + w * 0.3, hy - h - s * 0.42); cx.lineTo(hx + w * 0.62, hy - h); cx.closePath(); cx.fill(); cx.stroke();
      if (s > 7) { cx.fillStyle = 'rgba(60,44,36,0.8)'; cx.fillRect(hx - w * 0.1, hy - h * 0.55, w * 0.18, h * 0.55); }
    });
  }
}

function drawFigures(cx, S, level, W, Hh, DB, MIST, sc, toPx, vis, envAt) {
  const u0 = 0.0062 * S / Math.pow(2, level * 0.1);
  const list = [];
  for (const f of FIGS) {
    const [u, v] = gridToUV(f.gx, f.gy), d = v - vref(u), xs = u2x(u);
    const [x, y] = toPx(xs, screenY(d, sampleE(f.gx, f.gy)));
    if (x < -60 || x > W + 60 || y < 0 || y > Hh + 20) continue;
    if (!vis(x, y + 1, d, 0.5) || envAt(xs) < 0.5) continue;
    const q = Math.min(Hh - 1, y | 0) * W + Math.max(0, Math.min(W - 1, x | 0)); if (MIST[q] > 0.5) continue;
    list.push([x, y, d, f]);
  }
  list.sort((a, b) => a[1] - b[1]);
  const ink = 'rgba(40,32,26,0.85)';
  const person = (x, y, s, robe, staff, hat) => {
    cx.lineWidth = Math.max(0.5, s * 0.08); cx.strokeStyle = ink;
    cx.beginPath(); cx.moveTo(x - s * 0.08, y); cx.lineTo(x - s * 0.02, y - s * 0.35); cx.moveTo(x + s * 0.1, y); cx.lineTo(x + s * 0.03, y - s * 0.35); cx.stroke();
    cx.fillStyle = robe; cx.beginPath(); cx.moveTo(x - s * 0.17, y - s * 0.3); cx.lineTo(x - s * 0.08, y - s * 0.78); cx.lineTo(x + s * 0.08, y - s * 0.78); cx.lineTo(x + s * 0.17, y - s * 0.3); cx.closePath(); cx.fill(); cx.stroke();
    cx.fillStyle = '#e8c8a0'; cx.beginPath(); cx.arc(x, y - s * 0.88, s * 0.1, 0, Math.PI * 2); cx.fill();
    if (hat) { cx.fillStyle = '#d8b060'; cx.beginPath(); cx.ellipse(x, y - s * 0.95, s * 0.19, s * 0.06, 0, 0, Math.PI * 2); cx.fill(); cx.stroke(); }
    if (staff) { cx.beginPath(); cx.moveTo(x + s * 0.25, y + s * 0.02); cx.lineTo(x + s * 0.18, y - s * 1.05); cx.stroke(); }
  };
  const beast = (x, y, s, body, dir, horns) => {
    cx.lineWidth = Math.max(0.5, s * 0.06); cx.strokeStyle = ink;
    cx.beginPath(); for (const lx of [-0.28, -0.16, 0.16, 0.28]) { cx.moveTo(x + lx * s, y - s * 0.28); cx.lineTo(x + lx * s, y); } cx.stroke();
    cx.fillStyle = body; cx.beginPath(); cx.ellipse(x, y - s * 0.38, s * 0.38, s * 0.16, 0, 0, Math.PI * 2); cx.fill(); cx.stroke();
    cx.beginPath(); cx.ellipse(x + dir * s * 0.42, y - s * 0.48, s * 0.11, s * 0.08, dir * 0.4, 0, Math.PI * 2); cx.fill(); cx.stroke();
    if (horns) { cx.beginPath(); cx.moveTo(x + dir * s * 0.44, y - s * 0.55); cx.quadraticCurveTo(x + dir * s * 0.5, y - s * 0.68, x + dir * s * 0.58, y - s * 0.62); cx.stroke(); }
  };
  for (const [x, y, d, f] of list) {
    const s = u0 * (1 - 0.5 * smooth(2, 22, d)), r = f.seed;
    if (s < 2.5) { cx.fillStyle = f.type === 'hay' ? 'rgba(200,160,70,0.8)' : 'rgba(245,240,226,0.9)'; cx.fillRect(x - 1, y - 1, 2, 1.5); continue; }
    if (f.type === 'flock') {
      const n = 7 + (r * 14 | 0);
      for (let k = 0; k < n; k++) {
        const a = hash2(k, r * 1e5) * Math.PI * 2, rr = Math.sqrt(hash2(k + 9, r * 1e5)) * s * 1.6;
        const sx = x + Math.cos(a) * rr * 1.7, sy = y + Math.sin(a) * rr * 0.5, ss = s * 0.34;
        cx.fillStyle = '#f6f1e2'; cx.strokeStyle = 'rgba(60,50,40,0.7)'; cx.lineWidth = Math.max(0.4, ss * 0.1);
        cx.beginPath(); cx.ellipse(sx, sy - ss * 0.3, ss * 0.5, ss * 0.32, 0, 0, Math.PI * 2); cx.fill(); cx.stroke();
        cx.fillStyle = '#3a3028'; cx.beginPath(); cx.arc(sx + (k % 2 ? 1 : -1) * ss * 0.5, sy - ss * 0.38, ss * 0.13, 0, Math.PI * 2); cx.fill();
      }
      person(x + s * 2.2, y + s * 0.1, s, r > 0.5 ? '#3d66a8' : '#b8452e', true, true);
    } else if (f.type === 'herd') {
      const n = 2 + (r * 4 | 0);
      for (let k = 0; k < n; k++) { const sx = x + (hash2(k, r * 1e4) - 0.5) * s * 4, sy = y + (hash2(k + 3, r * 1e4) - 0.5) * s * 0.9; beast(sx, sy, s * 0.8, k % 3 === 0 ? '#f0e8d8' : '#9a6440', hash2(k, 5) > 0.5 ? 1 : -1, true); }
    } else if (f.type === 'hay') {
      const n = 2 + (r * 3 | 0);
      for (let k = 0; k < n; k++) {
        const sx = x + (k - n / 2) * s * 0.9, sy = y + (hash2(k, r * 1e3) - 0.5) * s * 0.3, hs = s * 0.55;
        cx.fillStyle = '#d9b25a'; cx.strokeStyle = 'rgba(90,64,30,0.8)'; cx.lineWidth = Math.max(0.4, hs * 0.08);
        cx.beginPath(); cx.moveTo(sx - hs * 0.45, sy); cx.quadraticCurveTo(sx - hs * 0.4, sy - hs * 1.0, sx, sy - hs * 1.05); cx.quadraticCurveTo(sx + hs * 0.4, sy - hs * 1.0, sx + hs * 0.45, sy); cx.closePath(); cx.fill(); cx.stroke();
      }
    } else if (f.type === 'cart') {
      beast(x + s * 0.55, y, s * 0.85, '#6e4a30', 1, true);
      cx.fillStyle = '#b98a4c'; cx.strokeStyle = ink; cx.lineWidth = Math.max(0.5, s * 0.06);
      cx.fillRect(x - s * 0.75, y - s * 0.62, s * 0.8, s * 0.3); cx.strokeRect(x - s * 0.75, y - s * 0.62, s * 0.8, s * 0.3);
      cx.fillStyle = '#d9b25a'; cx.beginPath(); cx.ellipse(x - s * 0.35, y - s * 0.66, s * 0.38, s * 0.14, 0, Math.PI, 0); cx.fill();
      cx.beginPath(); cx.arc(x - s * 0.35, y - s * 0.22, s * 0.22, 0, Math.PI * 2); cx.stroke();
      cx.beginPath(); cx.moveTo(x - s * 0.35, y - s * 0.44); cx.lineTo(x - s * 0.35, y); cx.moveTo(x - s * 0.57, y - s * 0.22); cx.lineTo(x - s * 0.13, y - s * 0.22); cx.stroke();
      person(x + s * 1.15, y + s * 0.05, s * 0.9, '#4f7a5c', true, true);
    } else if (f.type === 'rider') {
      beast(x, y, s * 1.05, '#7a4e32', 1, false);
      person(x - s * 0.05, y - s * 0.42, s * 0.75, '#b8452e', false, true);
    } else if (f.type === 'walkers') {
      person(x, y, s, '#3d66a8', true, true); person(x + s * 0.5, y + s * 0.05, s * 0.92, '#c8a050', false, false);
    } else if (f.type === 'mule') {
      beast(x, y, s * 0.8, '#8a7a6a', 1, false); cx.fillStyle = '#c49a58'; cx.fillRect(x - s * 0.22, y - s * 0.62, s * 0.4, s * 0.16);
      person(x - s * 0.6, y, s * 0.95, '#5a5f9a', true, true);
    }
  }
}
function cloudLobes(x, y, w, seed) {
  const n = 3 + (seed * 3 | 0), L = [];
  for (let k = 0; k < n; k++) {
    const t = n === 1 ? 0.5 : k / (n - 1), r = w * (0.13 + 0.08 * Math.sin(t * Math.PI) + 0.03 * hash2(k, seed * 1e4));
    L.push([x - w * 0.36 + t * w * 0.72, y - r * 0.55 - Math.sin(t * Math.PI) * w * 0.05, r]);
  }
  return L;
}
function drawCloud(cx, x, y, w, seed, lw) {
  // an auspicious cloud: overlapping lobes with curled hearts and a trailing ribbon tail, white with gold edges
  const L = cloudLobes(x, y, w, seed), dir = seed > 0.5 ? 1 : -1;
  const path = () => {
    cx.beginPath();
    for (const [lx, ly, r] of L) { cx.moveTo(lx + r, ly); cx.arc(lx, ly, r, 0, Math.PI * 2); }
    // tail
    const [tx, ty, tr] = dir > 0 ? L[0] : L[L.length - 1];
    cx.moveTo(tx, ty + tr * 0.9);
    cx.bezierCurveTo(tx - dir * w * 0.25, ty + tr * 1.0, tx - dir * w * 0.45, ty + tr * 0.2, tx - dir * w * 0.62, ty + tr * 0.35);
    cx.bezierCurveTo(tx - dir * w * 0.45, ty + tr * 0.55, tx - dir * w * 0.25, ty + tr * 0.45, tx, ty + tr * 0.2);
    cx.closePath();
  };
  path(); cx.lineWidth = lw * 2.2; cx.strokeStyle = 'rgba(184,138,58,0.9)'; cx.stroke();
  cx.fillStyle = 'rgb(247,242,228)'; cx.fill();
  // curls in each lobe
  cx.lineWidth = lw * 0.9; cx.strokeStyle = 'rgba(184,138,58,0.85)';
  for (const [lx, ly, r] of L) {
    cx.beginPath();
    for (let k = 0; k <= 40; k++) { const a = Math.PI * 0.95 + k / 40 * Math.PI * 1.7, rr = r * (0.62 - 0.38 * k / 40); const px = lx + Math.cos(a) * rr, py = ly + r * 0.08 + Math.sin(a) * rr; k ? cx.lineTo(px, py) : cx.moveTo(px, py); }
    cx.stroke();
  }
  // a breath of blue-lilac under the belly
  cx.save(); path(); cx.clip();
  const g = cx.createLinearGradient(0, y - w * 0.12, 0, y + w * 0.05); g.addColorStop(0, 'rgba(160,176,214,0)'); g.addColorStop(1, 'rgba(160,176,214,0.35)');
  cx.fillStyle = g; cx.fillRect(x - w, y - w * 0.4, w * 2, w * 0.6); cx.restore();
}
function drawSky(cx, S, level, px0, py0, W, Hh, sc) {
  const X = (xs) => xs * S - px0, Yp = (ys) => (1 - ys) * S - py0;
  // clouds
  for (let k = 0; k < 16; k++) {
    const xs = XL0 + 0.7 + k * 0.5 + hash2(k, 41) * 0.25, ys = 0.8 + hash2(k, 42) * 0.12, w = (0.12 + hash2(k, 43) * 0.12) * S;
    const x = X(xs), y = Yp(ys); if (x < -w || x > W + w || y < -w || y > Hh + w) continue;
    drawCloud(cx, x, y, w, hash2(k, 44), Math.max(0.7, 1.0 * sc * Math.pow(2, level * 0.4)));
  }
  // wild geese in loose chevrons
  for (let k = 0; k < 6; k++) {
    const xs = XL0 + 0.9 + k * 1.4 + hash2(k, 51) * 0.4, ys = 0.7 + hash2(k, 52) * 0.14;
    const x = X(xs), y = Yp(ys), n = 5 + (hash2(k, 53) * 6 | 0), b = 0.006 * S;
    if (x < -b * 20 || x > W + b * 20) continue;
    cx.strokeStyle = 'rgba(40,34,30,0.75)'; cx.lineWidth = Math.max(0.6, 0.7 * sc); cx.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1, row = Math.ceil(i / 2), bx = x - row * b * 2.2, by = y + side * row * b * 1.2 + (hash2(i, k) - 0.5) * b;
      cx.beginPath(); cx.moveTo(bx - b * 0.8, by - b * 0.3); cx.quadraticCurveTo(bx - b * 0.3, by - b * 0.5, bx, by); cx.quadraticCurveTo(bx + b * 0.3, by - b * 0.5, bx + b * 0.8, by - b * 0.3); cx.stroke();
    }
  }
}
function drawColophon(cx, S, px0, py0, sc) {
  const X = (xs) => xs * S - px0, Yp = (ys) => (1 - ys) * S - py0;
  const rot = (text, xs, ys0, size, color) => {
    cx.save(); cx.translate(X(xs), Yp(ys0)); cx.rotate(Math.PI / 2); cx.fillStyle = color; cx.textAlign = 'left'; cx.textBaseline = 'middle';
    cx.font = `italic ${size * S}px "Iowan Old Style","Palatino","Book Antiqua",Georgia,serif`; cx.fillText(text, 0, 0); cx.restore();
  };
  const col = (text, xs, ys0, size, color, gap = 1.12) => {
    cx.fillStyle = color; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.font = `${size * S}px "Iowan Old Style","Palatino","Book Antiqua",Georgia,serif`;
    let y = ys0; for (const ch of text) { if (ch !== ' ') cx.fillText(ch, X(xs), Yp(y)); y -= size * gap * (ch === ' ' ? 0.6 : 1); }
  };
  if (X(0.5) > -50 && X(0) < cx.canvas.width + 50) {
    // inscription in the sky of the first scene: title in stacked capitals, then the subtitle, then seals
    col('LA CERDANYA', 0.085, 0.935, 0.034, 'rgb(52,44,38)');
    rot('de ponent a llevant', 0.145, 0.93, 0.026, 'rgb(70,60,50)');
    seal(cx, X(0.145), Yp(0.6), 0.04 * S, ['L', 'C'], true);
    seal(cx, X(0.085), Yp(0.47), 0.028 * S, ['PL'], false);
  }
  const xe = XL0 + LW; // end of landscape
  if (X(xe + 0.4) > -50 && X(xe - 0.4) < cx.canvas.width + 50) {
    rot('del Segre al Carlit,', xe + 0.19, 0.93, 0.026, 'rgb(70,60,50)');
    rot('pintat sobre seda', xe + 0.25, 0.86, 0.022, 'rgb(80,70,58)');
    seal(cx, X(xe + 0.19), Yp(0.52), 0.04 * S, ['R', 'S'], true);
    seal(cx, X(xe + 0.25), Yp(0.44), 0.028 * S, ['CE'], false);
  }
}
function seal(cx0, x, y, s, lines, intaglio) {
  // carved square seal: cinnabar paste, slightly irregular, with worn spots (painted off-canvas, then pressed)
  const n = Math.ceil(s * 1.3), oc = new OffscreenCanvas(n, n), cx = oc.getContext('2d');
  cx.translate(n / 2, n / 2); cx.rotate((hash2(x | 0, y | 0) - 0.5) * 0.05);
  const r = s / 2, red = 'rgb(196,62,48)';
  cx.beginPath(); cx.moveTo(-r, -r + s * 0.04); cx.lineTo(r - s * 0.03, -r); cx.lineTo(r, r - s * 0.02); cx.lineTo(-r + s * 0.02, r); cx.closePath();
  if (intaglio) { cx.fillStyle = red; cx.fill(); } else { cx.lineWidth = s * 0.08; cx.strokeStyle = red; cx.stroke(); }
  cx.textAlign = 'center'; cx.textBaseline = 'middle';
  const fs = s * (lines.length > 1 ? 0.38 : 0.6);
  cx.font = `600 ${fs}px "Iowan Old Style","Palatino",Georgia,serif`;
  cx.globalCompositeOperation = intaglio ? 'destination-out' : 'source-over'; cx.fillStyle = red;
  lines.forEach((t, k) => cx.fillText(t, 0, (k - (lines.length - 1) / 2) * fs * 1.0 + fs * 0.05));
  cx.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < 46; k++) { const a = hash2(k, n), b = hash2(n, k * 3); cx.fillStyle = `rgba(0,0,0,${0.25 + 0.6 * hash2(k, 99)})`; cx.fillRect(-r + a * s, -r + b * s, s * 0.015 + hash2(k, 5) * s * 0.035, s * 0.012 + hash2(k, 6) * s * 0.02); }
  cx0.drawImage(oc, x - n / 2, y - n / 2);
}

// ---------------------------------------------------------------- preview (low-res whole scroll)
function preview(S) {
  const tw = Math.ceil(LEN * S), th = Math.ceil(S);
  return paintTile({ S, level: -3, x0: 0, y0: 0, tw, th });
}

let initP = null;
self.onmessage = async (e) => {
  const m = e.data;
  try { await handle(m); } catch (err) { console.error('painter error', err && err.stack || err); throw err; }
};
async function handle(m) {
  if (m.type === 'init') {
    initP = initP || init();
    await initP;
    if (m.wantMeta) self.postMessage({ type: 'meta', U0, U1, places: PLACES.map(({ id, name, kind, priority, alt, desc, muni, xs, ys, d, hidden }) => ({ id, name, kind, priority, alt, desc, muni, xs, ys, d, hidden })) });
    self.postMessage({ type: 'inited' });
  } else if (m.type === 'tile') {
    await initP;
    const t0 = performance.now();
    const bmp = paintTile(m);
    self.postMessage({ type: 'tile', key: m.key, bmp, ms: performance.now() - t0 }, [bmp]);
  } else if (m.type === 'preview') {
    await initP;
    const bmp = preview(m.S);
    self.postMessage({ type: 'preview', bmp }, [bmp]);
  }
}
