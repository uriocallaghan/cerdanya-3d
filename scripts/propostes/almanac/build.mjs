// Almanac de pagès — offline preprocessing.
// For each month's real viewpoint, ray-casts the DEM into an oblique view raster (distance band + surface
// tone: meadow / forest / rock / snow, lit or shaded), then vectorises every band/tone region with
// marching squares into flat-colour shapes for the SVG plates. Also projects villages and summits, and
// builds the inset map (territory outline + rivers).
// usage (from repo root): node scripts/propostes/almanac/build.mjs [debugDir]
import { createCanvas } from '@napi-rs/canvas';
import fs from 'fs';
import { loadGrids, makeSampler, hydrology, boxBlur, DEM_Z, DEM_X0, DEM_Y0, pxToLng, pxToLat } from './grids.mjs';
import { SCENES, PEAKS } from './scenes.mjs';

const OUT = 'public/propostes/almanac/data';
const DEBUG = process.argv[2];
fs.mkdirSync(OUT, { recursive: true });

const RW = 450, RH = 392, UNIT = 1.2; // raster → frame units (540 × 470)
const BANDS = [0, 1100, 2300, 4200, 7000, 11000, 17000, 26000, 70000];
const NB = BANDS.length - 1;
const T = { MEADOW: 0, MEADOW_S: 1, FOREST: 2, FOREST_S: 3, ROCK: 4, ROCK_S: 5, SNOW: 6, SNOW_S: 7 };

const G = await loadGrids();
const S = makeSampler(G);
const places = JSON.parse(fs.readFileSync('public/data/places.geojson', 'utf8')).features;

const hash = (x, y) => { let h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); };
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y) => vnoise(x, y) * 0.6 + vnoise(x * 2.3, y * 2.3) * 0.3 + vnoise(x * 5.1, y * 5.1) * 0.1;

const M_LAT = 110574, mLng = (lat) => 111320 * Math.cos((lat * Math.PI) / 180);

function snapPeak(p) {
  let best = p, bz = S.demAt(p.lng, p.lat);
  for (let dy = -0.02; dy <= 0.02; dy += 0.0015) for (let dx = -0.025; dx <= 0.025; dx += 0.0015) {
    const z = S.demAt(p.lng + dx, p.lat + dy);
    if (z > bz) { bz = z; best = { ...p, lng: p.lng + dx, lat: p.lat + dy }; }
  }
  return { ...best, alt: Math.round(bz) };
}
const peaks = PEAKS.map(snapPeak).filter((p) => p.alt > 1500);

function mulberry(a) { return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function renderView(sc) {
  const lat0 = sc.lat, lng0 = sc.lng, mx = mLng(lat0);
  const camZ = S.demAt(lng0, lat0) + sc.h;
  const f = RW / 2 / Math.tan((sc.hfov * Math.PI) / 360);
  const hy = RH * sc.hz, vex = sc.vex;
  const head = (sc.heading * Math.PI) / 180;
  const band = new Int8Array(RW * RH).fill(-1), tone = new Uint8Array(RW * RH), depth = new Float32Array(RW * RH).fill(1e9);
  const sa = (sc.sun[0] * Math.PI) / 180, se = (sc.sun[1] * Math.PI) / 180;
  const sun = [Math.sin(sa) * Math.cos(se), Math.cos(sa) * Math.cos(se), Math.sin(se)];
  const flat = sun[2];
  const proj = (lng, lat, z) => {
    const ex = (lng - lng0) * mx, ny = (lat - lat0) * M_LAT;
    const fwd = ex * Math.sin(head) + ny * Math.cos(head), right = ex * Math.cos(head) - ny * Math.sin(head);
    if (fwd < 10) return null;
    const zc = z - (fwd * fwd) / (2 * 6371000) * 0.87;
    return { x: RW / 2 + (f * right) / fwd, y: hy - (f * vex * (zc - camZ)) / fwd, d: fwd };
  };
  for (let col = 0; col < RW; col++) {
    const a = head + Math.atan((col + 0.5 - RW / 2) / f);
    const ca = Math.cos(a - head);
    const dx = Math.sin(a), dy = Math.cos(a);
    let ytop = RH, t = 120;
    while (t < 62000) {
      const step = Math.max(12, t * 0.0055);
      t += step;
      const ex = dx * t, ny = dy * t;
      const lng = lng0 + ex / mx, lat = lat0 + ny / M_LAT;
      const z = S.demAt(lng, lat);
      if (z <= 0) continue;
      const fwd = t * ca;
      const zc = z - (fwd * fwd) / (2 * 6371000) * 0.87;
      const y = hy - (f * vex * (zc - camZ)) / fwd;
      if (y >= ytop) continue;
      // surface attributes
      const e = 45;
      const zx = (S.demAt(lng + e / mx, lat) - S.demAt(lng - e / mx, lat)) / (2 * e);
      const zy = (S.demAt(lng, lat + e / M_LAT) - S.demAt(lng, lat - e / M_LAT)) / (2 * e);
      const slope = Math.hypot(zx, zy);
      const nl = 1 / Math.sqrt(zx * zx + zy * zy + 1);
      const ndl = (-zx * sun[0] - zy * sun[1] + sun[2]) * nl;
      const shade = ndl < flat * 0.72 || ndl < 0.08;
      const nz = fbm(lng * 90, lat * 90);
      let tn;
      const forest = S.forestAt(lng, lat), rocky = S.rockyAt(lng, lat);
      if (sc.snow != null && z > sc.snow + (nz - 0.5) * 300 && slope < 1.25) tn = shade ? T.SNOW_S : T.SNOW;
      else if (slope > 1.15 || (z > 2280 + nz * 200 && !forest && (rocky || slope > 0.62))) tn = shade ? T.ROCK_S : T.ROCK;
      else if (forest) tn = shade ? T.FOREST_S : T.FOREST;
      else tn = shade ? T.MEADOW_S : T.MEADOW;
      let b = 0; while (b < NB - 1 && t > BANDS[b + 1]) b++;
      if (tn === T.MEADOW && slope < 0.1 && b >= 1 && b <= 5) {
        // patchwork of fields on the plain (rotated grid in world metres)
        const X = lng * mx, Y = lat * M_LAT, u = X * 0.866 + Y * 0.5, v = -X * 0.5 + Y * 0.866;
        const cu = Math.floor(u / 260), cv = Math.floor(v / 150 + (hash(cu, 7) - 0.5));
        const hh = hash(cu * 3.1, cv * 1.7);
        if (hh > 0.3) tn = hh < 0.55 ? 8 : hh < 0.78 ? 9 : 10;
      }
      const y0 = Math.max(0, Math.ceil(y)), y1 = Math.min(RH, ytop);
      for (let r = y0; r < y1; r++) { const i = r * RW + col; band[i] = b; tone[i] = tn; depth[i] = fwd; }
      ytop = Math.min(ytop, Math.max(0, Math.ceil(y)));
      if (ytop <= 0) break;
    }
  }
  return { band, tone, depth, proj, camZ };
}

// ---- marching squares on a scalar field (W+pad), iso 0.5, inside on the left -------------
function contours(field, W, H) {
  // field is (W x H); returns rings of [x,y] in field coordinates
  const iso = 0.5, V = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : field[y * W + x]);
  const next = new Map(), pts = new Map();
  const ekey = (x, y, dir) => ((y + 1) * (W + 3) + (x + 1)) * 2 + dir; // dir 0 = horizontal edge at (x,y)-(x+1,y), 1 = vertical (x,y)-(x,y+1)
  const lerp = (a, b) => (iso - a) / (b - a);
  for (let y = -1; y < H; y++) for (let x = -1; x < W; x++) {
    const v0 = V(x, y), v1 = V(x + 1, y), v2 = V(x + 1, y + 1), v3 = V(x, y + 1);
    const c = (v0 >= iso ? 1 : 0) | (v1 >= iso ? 2 : 0) | (v2 >= iso ? 4 : 0) | (v3 >= iso ? 8 : 0);
    if (c === 0 || c === 15) continue;
    const E = {
      T: () => { const k = ekey(x, y, 0); pts.set(k, [x + lerp(v0, v1), y]); return k; },
      B: () => { const k = ekey(x, y + 1, 0); pts.set(k, [x + lerp(v3, v2), y + 1]); return k; },
      L: () => { const k = ekey(x, y, 1); pts.set(k, [x, y + lerp(v0, v3)]); return k; },
      R: () => { const k = ekey(x + 1, y, 1); pts.set(k, [x + 1, y + lerp(v1, v2)]); return k; },
    };
    const seg = (a, b) => next.set(E[a](), E[b]());
    const mid = (v0 + v1 + v2 + v3) / 4 >= iso;
    switch (c) {
      case 1: seg('L', 'T'); break; case 2: seg('T', 'R'); break; case 4: seg('R', 'B'); break; case 8: seg('B', 'L'); break;
      case 3: seg('L', 'R'); break; case 6: seg('T', 'B'); break; case 12: seg('R', 'L'); break; case 9: seg('B', 'T'); break;
      case 7: seg('L', 'B'); break; case 11: seg('B', 'R'); break; case 13: seg('R', 'T'); break; case 14: seg('T', 'L'); break;
      case 5: if (mid) { seg('R', 'T'); seg('L', 'B'); } else { seg('L', 'T'); seg('R', 'B'); } break;
      case 10: if (mid) { seg('T', 'L'); seg('B', 'R'); } else { seg('T', 'R'); seg('B', 'L'); } break;
    }
  }
  const rings = [], used = new Set();
  for (const k0 of next.keys()) {
    if (used.has(k0)) continue;
    const ring = []; let k = k0, guard = 0;
    while (k !== undefined && !used.has(k) && guard++ < 1e6) { used.add(k); ring.push(pts.get(k)); k = next.get(k); }
    if (ring.length >= 4) rings.push(ring);
  }
  return rings;
}
function ringArea(r) { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }
function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9; let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L; if (d > md) { md = d; mi = i; } }
    if (md > eps) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function rdpClosed(r, eps) {
  let k = 0, md = -1;
  for (let i = 1; i < r.length; i++) { const d = Math.hypot(r[i][0] - r[0][0], r[i][1] - r[0][1]); if (d > md) { md = d; k = i; } }
  const a = rdp(r.slice(0, k + 1), eps), b = rdp([...r.slice(k), r[0]], eps);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}
function vectorise(mask, W, H, blur, minArea, eps) {
  let f = Float32Array.from(mask);
  if (blur > 0) { f = boxBlur(f, W, H, blur); f = boxBlur(f, W, H, Math.max(1, blur - 1)); }
  const rings = contours(f, W, H).filter((r) => Math.abs(ringArea(r)) >= minArea);
  return rings.map((r) => {
    const s = rdpClosed(r, eps);
    return s.map(([x, y]) => [Math.round(x * UNIT * 10) / 10, Math.round(y * UNIT * 10) / 10]);
  }).filter((r) => r.length >= 3);
}
const enc = (rings) => rings.map((r) => r.map((p) => p.join(',')).join(' '));

function buildScene(sc) {
  const V = renderView(sc);
  const { band, tone, depth, proj } = V;
  const layers = [];
  const toneCount = (b) => { const c = new Array(11).fill(0); for (let i = 0; i < band.length; i++) if (band[i] === b) c[tone[i]]++; return c; };
  for (let b = NB - 1; b >= 0; b--) {
    const cnt = toneCount(b); const total = cnt.reduce((a, c) => a + c, 0);
    if (!total) continue;
    const base = cnt.indexOf(Math.max(...cnt));
    const far = b >= 5;
    const mask = new Uint8Array(RW * RH);
    for (let i = 0; i < mask.length; i++) mask[i] = band[i] >= 0 && band[i] <= b ? 1 : 0;
    layers.push({ b, t: base, base: 1, d: enc(vectorise(mask, RW, RH, 1, 6, 0.45)) });
    // tone overlays (merge forest into meadow for the farthest bands)
    const tmap = (t) => (b >= 6 && (t === T.FOREST || t === T.FOREST_S) ? t - 2 : t);
    for (let t = 0; t < 11; t++) {
      if (t === base) continue;
      const m2 = new Uint8Array(RW * RH); let n = 0;
      for (let i = 0; i < m2.length; i++) if (band[i] === b && tmap(tone[i]) === t) { m2[i] = 1; n++; }
      if (n < 30) continue;
      // dilate into nearer bands (they will be painted over)
      const m3 = Uint8Array.from(m2);
      for (let y = 1; y < RH - 1; y++) for (let x = 1; x < RW - 1; x++) { const i = y * RW + x; if (!m2[i] && band[i] >= 0 && band[i] < b && (m2[i - 1] || m2[i + 1] || m2[i - RW])) m3[i] = 1; }
      const rings = vectorise(m3, RW, RH, far ? 2 : 1, far ? 14 : 8, far ? 0.6 : 0.45);
      if (rings.length) layers.push({ b, t, d: enc(rings) });
    }
    // little tree stamps on the forests of the nearer bands
    if (b >= 1 && b <= 4) {
      const step = [0, 7, 5.5, 4.2, 3.2][b], rr = mulberry(b * 31 + sc.m);
      const trees = [];
      for (let y = step; y < RH - 1; y += step * 0.8) for (let x = 0; x < RW; x += step) {
        const px = Math.round(x + rr() * step), py = Math.round(y + rr() * step * 0.6);
        if (px >= RW || py >= RH) continue;
        const i = py * RW + px;
        if (band[i] !== b || (tone[i] !== T.FOREST && tone[i] !== T.FOREST_S)) continue;
        trees.push([Math.round(px * UNIT * 10) / 10, Math.round(py * UNIT * 10) / 10, Math.round(step * UNIT * (0.9 + rr() * 0.5) * 10) / 10, tone[i] === T.FOREST ? 1 : 0].join(','));
      }
      if (trees.length) layers.push({ b, trees: trees.join(' ') });
    }
  }
  // places
  const W = RW * UNIT, H = RH * UNIT;
  const vis = (p) => {
    const q = proj(p.lng, p.lat, p.z + 4);
    if (!q) return null;
    const x = q.x, y = q.y;
    if (x < 4 || x > RW - 4 || y < 2 || y > RH - 2) return null;
    const i = Math.min(RH - 1, Math.max(0, Math.round(y) + 1)) * RW + Math.round(x);
    const ok = depth[i] > q.d * 0.93 || Math.abs(depth[i] - q.d) < 350;
    return ok ? { x: Math.round(x * UNIT * 10) / 10, y: Math.round(y * UNIT * 10) / 10, dist: Math.round(q.d) } : null;
  };
  const pl = [];
  for (const f of places) {
    const [lng, lat] = f.geometry.coordinates, pr = f.properties;
    const z = S.demAt(lng, lat); if (!z) continue;
    const v = vis({ lng, lat, z });
    if (v) pl.push({ n: pr.name, p: pr.priority, k: pr.kind, ...v });
  }
  const pk = [];
  for (const p of peaks) {
    const q = proj(p.lng, p.lat, p.alt);
    if (!q) continue;
    if (q.x < 10 || q.x > RW - 10 || q.y < 6 || q.y > RH) continue;
    const i = Math.max(0, Math.round(q.y) + 2) * RW + Math.round(q.x);
    if (i >= depth.length || depth[i] < q.d * 0.9) continue;
    pk.push({ n: p.name, x: Math.round(q.x * UNIT * 10) / 10, y: Math.round(q.y * UNIT * 10) / 10, dist: Math.round(q.d) });
  }
  // skyline (top of terrain per column) for the browser (cloud / label placement)
  const sky = [];
  for (let x = 0; x < RW; x += 3) { let y = 0; while (y < RH && band[y * RW + x] < 0) y++; sky.push(Math.round(y * UNIT)); }
  if (DEBUG) debugPng(sc, band, tone, pl, pk);
  return { key: sc.key, hz: Math.round(sc.hz * H), layers, places: pl, peaks: pk, sky };
}

function debugPng(sc, band, tone, pl, pk) {
  const c = createCanvas(RW, RH), g = c.getContext('2d'), im = g.createImageData(RW, RH);
  const col = [[150, 200, 90], [100, 150, 90], [40, 110, 70], [25, 70, 60], [180, 170, 150], [120, 110, 120], [250, 250, 250], [170, 190, 230]];
  for (let i = 0; i < band.length; i++) {
    const b = band[i]; let c3 = [140, 190, 240];
    if (b >= 0) { const k = col[tone[i]], fog = b / NB; c3 = k.map((v, j) => v * (1 - fog * 0.7) + [170, 200, 235][j] * fog * 0.7); }
    im.data.set([...c3, 255], i * 4);
  }
  g.putImageData(im, 0, 0);
  g.font = '9px sans-serif';
  for (const p of pl) if (p.p >= 2) { g.fillStyle = '#c00'; g.fillRect(p.x / UNIT - 1, p.y / UNIT - 1, 3, 3); g.fillText(p.n, p.x / UNIT + 2, p.y / UNIT - 2); }
  for (const p of pk) { g.fillStyle = '#000'; g.fillText('▲' + p.n, p.x / UNIT - 4, p.y / UNIT - 3); }
  fs.writeFileSync(`${DEBUG}/view-${sc.key}.png`, c.toBuffer('image/png'));
}

// ---- inset map: outline + rivers in a local projected frame ----------------------------
function insetMap() {
  const { W, H, inside } = G, s = 2, w = W / s, h = H / s;
  const m = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let a = 0; for (let k = 0; k < s; k++) for (let l = 0; l < s; l++) a += inside[(y * s + k) * W + x * s + l]; m[y * w + x] = a / (s * s); }
  const rings = contours(boxBlur(m, w, h, 1), w, h).filter((r) => Math.abs(ringArea(r)) > 50);
  const toLL = ([x, y]) => [pxToLng(x * s + DEM_X0 * 256, DEM_Z), pxToLat(y * s + DEM_Y0 * 256, DEM_Z)];
  const outline = rings.map((r) => rdpClosed(r, 0.8).map(toLL).map(([a, b]) => [+a.toFixed(4), +b.toFixed(4)]));
  const hy = hydrology(G, 700);
  const rivers = hy.lines.map((l) => {
    const pts = rdp(l.map(([a, b]) => [a, b]), 0.0008);
    const accEnd = l[l.length - 1][2];
    return { w: accEnd, p: pts.map(([a, b]) => [+a.toFixed(4), +b.toFixed(4)]) };
  });
  return { outline, rivers };
}

const t0 = Date.now();
const out = { frame: [RW * UNIT, RH * UNIT], bands: NB, scenes: [] };
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const OVR = process.env.OVR ? JSON.parse(process.env.OVR) : {};
for (const sc0 of SCENES) {
  if (ONLY && !ONLY.includes(sc0.key)) continue;
  const sc = { ...sc0, ...(OVR[sc0.key] || {}) };
  const r = buildScene(sc);
  out.scenes.push(r);
  console.log(sc.key, 'layers', r.layers.length, 'places', r.places.length, 'peaks', r.peaks.map((p) => p.n).join(','), ((Date.now() - t0) / 1000).toFixed(1) + 's');
}
if (ONLY) process.exit(0);
out.inset = insetMap();
out.cams = SCENES.map((s) => ({ place: s.place, lng: s.lng, lat: s.lat, heading: s.heading, hfov: s.hfov }));
out.towns = places.filter((f) => f.properties.priority >= 3).map((f) => ({ n: f.properties.name, lng: +f.geometry.coordinates[0].toFixed(4), lat: +f.geometry.coordinates[1].toFixed(4) }));
out.alt = Object.fromEntries(places.map((f) => [f.properties.name, Math.round(S.demAt(...f.geometry.coordinates))]).filter(([, a]) => a > 0));
out.peaks = peaks.map((p) => ({ n: p.name, alt: p.alt, d: p.d, lng: +p.lng.toFixed(4), lat: +p.lat.toFixed(4) }));
const json = JSON.stringify(out);
fs.writeFileSync(`${OUT}/scenes.json`, json);
console.log('scenes.json', (json.length / 1024).toFixed(0), 'KB');
