// Terrain data → collage geometry: elevation sheets (contour cut-outs), forest / rock /
// lake / field pieces, rivers and the upright things that stand on the paper
// (trees, villages, flocks), all in grid coordinates of the 640×512 half-z11 grid.
import { rng, newCanvas } from './paper.js';

export const GW = 640, GH = 512;
export const TILT = 0.55;           // page y per grid y (oblique bird's-eye)
export const LIFT = 2.4 / 112.8;     // page y per metre of height (×2.4 exaggeration)
export const E0 = 1000;
export const LEVELS = [650, 1150, 1400, 1650, 1900, 2150, 2400, 2620, 2820];
export const lift = (lvl) => (LEVELS[lvl] - E0) * LIFT;
// the northern massifs are lifted more than the Cadí in front (picture-book cheat that
// keeps the plain visible behind the Cadí while the far peaks tower)
export const NORTH_BOOST = 0.85;
export const F = (gy) => { const t = Math.max(0, Math.min(1, (300 - gy) / 170)); return 1 + NORTH_BOOST * t * t * (3 - 2 * t); };
export const proj = (gy, lvl) => gy * TILT - lift(lvl) * F(gy);

export const lng2g = (l) => ((l + 180) / 360 * 2048 - 1032) * 128;
export const lat2g = (la) => { const s = Math.sin(la * Math.PI / 180); return ((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2048 - 755) * 128; };

async function pixels(url) {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = newCanvas(bmp.width, bmp.height);
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
  return g.getImageData(0, 0, c.width, c.height).data;
}

function blur(src, w, h, R, passes = 1) {
  let a = src, b = new Float32Array(w * h);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) { let s = 0; const o = y * w; for (let x = -R; x <= R; x++) s += a[o + Math.max(0, Math.min(w - 1, x))]; for (let x = 0; x < w; x++) { b[o + x] = s / (2 * R + 1); s += a[o + Math.min(w - 1, x + R + 1)] - a[o + Math.max(0, x - R)]; } }
    const c = new Float32Array(w * h);
    for (let x = 0; x < w; x++) { let s = 0; for (let y = -R; y <= R; y++) s += b[Math.max(0, Math.min(h - 1, y)) * w + x]; for (let y = 0; y < h; y++) { c[y * w + x] = s / (2 * R + 1); s += b[Math.min(h - 1, y + R + 1) * w + x] - b[Math.max(0, y - R) * w + x]; } }
    a = c;
  }
  return a;
}
function half(src, w, h) { const w2 = w >> 1, h2 = h >> 1, o = new Float32Array(w2 * h2); for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) { const i = y * 2 * w + x * 2; o[y * w2 + x] = (src[i] + src[i + 1] + src[i + w] + src[i + w + 1]) / 4; } return o; }

// ---- marching squares with consistent orientation → closed rings ------------------
export function contours(v, nx, ny, L, scale = 1, minArea = 0) {
  const W2 = nx + 2, NE = 2 * W2 * (ny + 2);
  const nxt = new Int32Array(NE).fill(-1), px = new Float32Array(NE), py = new Float32Array(NE);
  const val = (i, j) => (i < 0 || j < 0 || i >= nx || j >= ny) ? L - 1e4 : v[j * nx + i];
  const hId = (i, j) => ((j + 1) * W2 + (i + 1)) * 2, vId = (i, j) => ((j + 1) * W2 + (i + 1)) * 2 + 1;
  const used = [];
  for (let j = -1; j < ny; j++) for (let i = -1; i < nx; i++) {
    const a = val(i, j), b = val(i + 1, j), c = val(i + 1, j + 1), d = val(i, j + 1);
    const idx = (a >= L ? 8 : 0) | (b >= L ? 4 : 0) | (c >= L ? 2 : 0) | (d >= L ? 1 : 0);
    if (idx === 0 || idx === 15) continue;
    // edge points
    const E = {
      T: [hId(i, j), i + (L - a) / (b - a), j], B: [hId(i, j + 1), i + (L - d) / (c - d), j + 1],
      Lf: [vId(i, j), i, j + (L - a) / (d - a)], R: [vId(i + 1, j), i + 1, j + (L - b) / (c - b)],
    };
    const ctr = (a + b + c + d) / 4 >= L;
    let segs;
    switch (idx) {
      case 1: segs = [['Lf', 'B']]; break; case 2: segs = [['B', 'R']]; break; case 3: segs = [['Lf', 'R']]; break;
      case 4: segs = [['T', 'R']]; break; case 5: segs = ctr ? [['Lf', 'T'], ['B', 'R']] : [['T', 'R'], ['Lf', 'B']]; break;
      case 6: segs = [['T', 'B']]; break; case 7: segs = [['Lf', 'T']]; break; case 8: segs = [['Lf', 'T']]; break;
      case 9: segs = [['T', 'B']]; break; case 10: segs = ctr ? [['T', 'R'], ['Lf', 'B']] : [['Lf', 'T'], ['B', 'R']]; break;
      case 11: segs = [['T', 'R']]; break; case 12: segs = [['Lf', 'R']]; break; case 13: segs = [['B', 'R']]; break; case 14: segs = [['Lf', 'B']]; break;
    }
    for (let [e1, e2] of segs) {
      const k = e1 + e2;
      let rc;
      if (k === 'LfT' || k === 'TLf') rc = [i, j, a]; else if (k === 'TR' || k === 'RT') rc = [i + 1, j, b];
      else if (k === 'BR' || k === 'RB') rc = [i + 1, j + 1, c]; else if (k === 'LfB' || k === 'BLf') rc = [i, j + 1, d]; else rc = [i, j, a];
      let p1 = E[e1], p2 = E[e2];
      const cr = (p2[1] - p1[1]) * (rc[1] - p1[2]) - (p2[2] - p1[2]) * (rc[0] - p1[1]);
      if ((rc[2] >= L) !== (cr > 0)) [p1, p2] = [p2, p1];
      nxt[p1[0]] = p2[0]; px[p1[0]] = p1[1]; py[p1[0]] = p1[2]; used.push(p1[0]);
    }
  }
  const rings = [];
  for (const s of used) {
    if (nxt[s] < 0) continue;
    const pts = []; let e = s, guard = 0;
    while (e >= 0 && nxt[e] >= 0 && guard++ < 1e6) { pts.push(px[e] * scale, py[e] * scale); const n = nxt[e]; nxt[e] = -1; e = n; }
    if (pts.length < 6) continue;
    let ar = 0; for (let q = 0; q < pts.length; q += 2) { const r = (q + 2) % pts.length; ar += pts[q] * pts[r + 1] - pts[r] * pts[q + 1]; }
    if (Math.abs(ar / 2) < minArea) continue;
    rings.push(pts);
  }
  return rings;
}
// Douglas-Peucker on a closed ring then Chaikin smoothing
function simplify(p, eps) {
  const n = p.length / 2; if (n < 8) return p;
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; keep[n >> 1] = 1;
  const st = [[0, n >> 1], [n >> 1, n - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1;
    const ax = p[a * 2], ay = p[a * 2 + 1], dx = p[b * 2] - ax, dy = p[b * 2 + 1] - ay, l = Math.hypot(dx, dy) || 1e-9;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((p[i * 2] - ax) * dy - (p[i * 2 + 1] - ay) * dx) / l; if (d > md) { md = d; mi = i; } }
    if (md > eps) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  const o = []; for (let i = 0; i < n; i++) if (keep[i]) o.push(p[i * 2], p[i * 2 + 1]); return o;
}
export function chaikin(p, it = 2) {
  for (let k = 0; k < it; k++) {
    const n = p.length / 2, o = new Array(n * 4);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, x0 = p[i * 2], y0 = p[i * 2 + 1], x1 = p[j * 2], y1 = p[j * 2 + 1]; o[i * 4] = 0.75 * x0 + 0.25 * x1; o[i * 4 + 1] = 0.75 * y0 + 0.25 * y1; o[i * 4 + 2] = 0.25 * x0 + 0.75 * x1; o[i * 4 + 3] = 0.25 * y0 + 0.75 * y1; }
    p = o;
  }
  return p;
}
const ringBox = (r) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); y0 = Math.min(y0, r[i + 1]); y1 = Math.max(y1, r[i + 1]); } return [x0, y0, x1, y1]; };
const prep = (rings, eps, it) => rings.map((r) => { const p = Float32Array.from(chaikin(simplify(r, eps), it)); return { p, box: ringBox(p) }; });

export class World {
  async load(base) {
    const [t, c, rv, pl] = await Promise.all([pixels(base + 'data/terrain.webp'), pixels(base + 'data/cover.webp'), fetch(base + 'data/rivers.json').then((r) => r.json()), fetch(new URL('/data/places.geojson', base)).then((r) => r.json())]);
    const N = GW * GH;
    this.elev = new Float32Array(N); this.forest = new Float32Array(N); this.inside = new Float32Array(N); this.rock = new Float32Array(N); this.water = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      this.elev[i] = t[i * 4] * 256 + t[i * 4 + 1]; this.forest[i] = t[i * 4 + 2] / 255;
      this.inside[i] = c[i * 4] / 255; this.rock[i] = c[i * 4 + 1] / 255; this.water[i] = c[i * 4 + 2] / 255;
    }
    this.riversRaw = rv.rivers; this.placesRaw = pl.features;
  }
  sample(f, x, y, w = GW, h = GH) {
    x = Math.max(0, Math.min(w - 1.001, x - 0.5)); y = Math.max(0, Math.min(h - 1.001, y - 0.5));
    const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, i = yi * w + xi;
    return (f[i] * (1 - fx) + f[i + 1] * fx) * (1 - fy) + (f[i + w] * (1 - fx) + f[i + w + 1] * fx) * fy;
  }
  // level index of the sheet that a grid point lies on (same field the contours used)
  levelAt(x, y) { const e = this.sample(this.e2, x / 2, y / 2, this.w2, this.h2); let l = 0; while (l + 1 < LEVELS.length && e >= LEVELS[l + 1]) l++; return l; }
  // is the foot of an upright object at (x,y) on sheet lvl hidden by a nearer, higher sheet?
  hidden(x, y, lvl) {
    const top = LEVELS.length - 1, maxD = (LEVELS[top] - LEVELS[lvl]) * LIFT * (1 + NORTH_BOOST) / TILT + 1, p0 = proj(y, lvl);
    for (let d = 0.9; d < maxD; d += 0.9) { const l = this.levelAt(x, y + d); if (l > lvl && proj(y + d, l) <= p0) return true; }
    return false;
  }
  analyze() {
    const t0 = performance.now();
    const w2 = GW / 2, h2 = GH / 2; this.w2 = w2; this.h2 = h2;
    this.e2 = blur(half(this.elev, GW, GH), w2, h2, 1, 2);
    // elevation sheets
    // the page is wider than the data: pad the sides with a flat meadow (edge column
    // copied below the horizon) so the base sheet runs on beyond the data
    const P = 90, wp = w2 + 2 * P, ep = new Float32Array(wp * h2);
    const cut = (xs) => { for (let y = 0; y < h2; y++) if (this.e2[y * w2 + xs] > 700) return y; return h2; };
    const cutL = cut(0), cutR = cut(w2 - 1);
    for (let y = 0; y < h2; y++) for (let x = 0; x < wp; x++) {
      const d = x < P ? P - x : x >= P + w2 ? x - P - w2 + 1 : 0;
      if (!d) { ep[y * wp + x] = this.e2[y * w2 + x - P]; continue; }
      const c = (x < P ? cutL : cutR) + 3.5 * Math.sin(d / 6.5 + (x < P ? 0 : 2)) + 1.8 * Math.sin(d / 2.6) + d * 0.04;
      ep[y * wp + x] = y >= c ? 1000 : 500;
    }
    this.sheets = LEVELS.map((L) => ({ rings: prep(contours(ep, wp, h2, L, 2, 3).map((r) => { for (let j = 0; j < r.length; j += 2) r[j] -= 2 * P; return r; }), 0.18, 2) }));
    // forest, rock, water pieces
    const f2 = blur(half(this.forest, GW, GH), w2, h2, 1, 1);
    this.forestRings = prep(contours(f2, w2, h2, 0.5, 2, 1.5), 0.2, 2);
    const r2 = blur(half(this.rock, GW, GH), w2, h2, 1, 1);
    this.rockRings = prep(contours(r2, w2, h2, 0.5, 2, 2), 0.25, 2);
    const wa = blur(this.water, GW, GH, 1, 1);
    this.lakeRings = prep(contours(wa, GW, GH, 0.3, 1, 2), 0.15, 2);
    const erange = (rings, dens) => { for (const r of rings) { let lo = 1e9, hi = -1e9; const [x0, y0, x1, y1] = r.box; for (let i = 0; i < r.p.length; i += 2) { const e = this.sample(this.e2, r.p[i] / 2, r.p[i + 1] / 2, w2, h2); lo = Math.min(lo, e); hi = Math.max(hi, e); } for (let y = Math.floor(y0 / 2); y <= y1 / 2; y++) for (let x = Math.floor(x0 / 2); x <= x1 / 2; x++) { const i = y * w2 + x; if (i < 0 || i >= w2 * h2 || dens[i] < 0.45) continue; const e = this.e2[i]; lo = Math.min(lo, e); hi = Math.max(hi, e); } r.lo = lo - 40; r.hi = hi + 40; } };
    // light & shade tissues from a hillshade (light from the west / north-west)
    const hs = new Float32Array(w2 * h2), Lx = -0.72, Ly = -0.38, Lz = 0.58, cellM = 225;
    for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
      const e = (xx, yy) => this.e2[Math.max(0, Math.min(h2 - 1, yy)) * w2 + Math.max(0, Math.min(w2 - 1, xx))];
      const gx = (e(x + 1, y) - e(x - 1, y)) / (2 * cellM) * 1.6, gy = (e(x, y + 1) - e(x, y - 1)) / (2 * cellM) * 1.6;
      const n = Math.hypot(gx, gy, 1); hs[y * w2 + x] = (-gx * Lx - gy * Ly + Lz) / n;
    }
    const hsb = blur(hs, w2, h2, 1, 2), dark = hsb.map((v) => -v);
    this.shadeRings = prep(contours(dark, w2, h2, -0.36, 2, 2), 0.2, 2);
    this.litRings = prep(contours(hsb, w2, h2, 0.78, 2, 2), 0.2, 2);
    erange(this.forestRings, f2); erange(this.rockRings, r2);
    const ones = new Float32Array(w2 * h2).fill(1); erange(this.shadeRings, ones); erange(this.litRings, ones);
    for (const r of this.lakeRings) { r.lo = 0; r.hi = 9999; }
    // meadow tissue patches: sunny yellow-greens on gentle slopes, cooler greens on steep
    const R = rng(5);
    // rivers: smoothed polylines with widths
    this.rivers = this.riversRaw.map((r) => {
      const pts = []; for (const [x, y, a] of r) pts.push(x, y);
      const sm = []; for (let i = 0; i < r.length; i++) { const a = r[Math.max(0, i - 1)], b = r[i], c = r[Math.min(r.length - 1, i + 1)]; sm.push((a[0] + 2 * b[0] + c[0]) / 4 + 0.0, (a[1] + 2 * b[1] + c[1]) / 4); }
      return { p: Float32Array.from(sm), wid: r.map(([, , a]) => 0.35 + 0.33 * Math.log2(a / 18)), box: ringBox(sm) };
    });
    this.fields = this.makeFields(R);
    this.places = this.makePlaces();
    this.objects = this.makeObjects(R);
    this.ms = performance.now() - t0;
  }
  makeFields(R) {
    // a rotated, jittered grid of patches on the plain: the quilt
    const out = [], ang = -0.55, ca = Math.cos(ang), sa = Math.sin(ang), cs = 5.6;
    const cols = ['sun', 'straw', 'wheat', 'lime', 'meadow', 'fresh', 'grass', 'lime', 'sun', 'olive', 'ochre', 'mid', 'wheat'];
    for (let v = -80; v < 80; v++) for (let u = -90; u < 90; u++) {
      const cx = 330 + (u * ca - v * sa) * cs, cy = 260 + (u * sa + v * ca) * cs * 0.8;
      if (cx < 0 || cy < 0 || cx >= GW || cy >= GH) continue;
      const e = this.sample(this.e2, cx / 2, cy / 2, this.w2, this.h2), ins = this.sample(this.inside, cx, cy), fo = this.sample(this.forest, cx, cy);
      if (ins < 0.6 || fo > 0.4 || e > 1700) continue;
      // hay meadows climb the lower slopes around the plain, sparser with height
      if (e > 1300) { const sl = Math.abs(this.sample(this.e2, cx / 2 + 0.5, cy / 2, this.w2, this.h2) - this.sample(this.e2, cx / 2 - 0.5, cy / 2, this.w2, this.h2)) + Math.abs(this.sample(this.e2, cx / 2, cy / 2 + 0.5, this.w2, this.h2) - this.sample(this.e2, cx / 2, cy / 2 - 0.5, this.w2, this.h2)); if (sl > 70 || R() < (e - 1300) / 450) continue; }
      const g = (du, dv) => { const uu = u + du, vv = v + dv, j = (R() - 0.5) * 0.5; return [330 + (uu * ca - vv * sa) * cs + j * cs, 260 + (uu * sa + vv * ca) * cs * 0.8 + j * cs * 0.6]; };
      const sh = 0.07 + R() * 0.06, c = [cx, cy];
      const quad = [g(-0.5, -0.5), g(0.5, -0.5), g(0.5, 0.5), g(-0.5, 0.5)].map(([x, y]) => [x + (c[0] - x) * sh, y + (c[1] - y) * sh]);
      // split some fields into two strips
      const pieces = R() < 0.35 ? [[quad[0], quad[1], mid(quad[1], quad[2]), mid(quad[0], quad[3])], [mid(quad[0], quad[3]), mid(quad[1], quad[2]), quad[2], quad[3]]] : [quad];
      for (const q of pieces) { const p = Float32Array.from(q.flat()); out.push({ p, box: ringBox(p), lvl: this.levelAt(cx, cy), paper: cols[Math.floor(R() * cols.length)], seed: R() }); }
    }
    return out;
  }
  makePlaces() {
    return this.placesRaw.map((f) => {
      const [lo, la] = f.geometry.coordinates, gx = lng2g(lo), gy = lat2g(la), p = f.properties;
      const lvl = this.levelAt(gx, gy);
      const alt = p.altitude ?? Math.round(this.sample(this.elev, gx, gy) / 5) * 5;
      return { name: p.name, prio: p.priority, kind: p.kind, gx, gy, lvl, py: proj(gy, lvl), alt, approx: p.altitude == null, desc: p.description || '', muni: p.municipality, hidden: this.hidden(gx, gy, lvl) };
    }).filter((p) => p.gx > 0 && p.gx < GW && p.gy > 0 && p.gy < GH);
  }
  makeObjects(R) {
    const obj = [];
    const nearPlace = (x, y, r) => this.places.some((p) => Math.abs(p.gx - x) < r && Math.abs(p.gy - y) < r * 0.8);
    // trees on a jittered grid, density from the forest field
    const sp = 1.4;
    for (let y = 2; y < GH - 1; y += sp) for (let x = 1; x < GW - 1; x += sp) {
      const gx = x + (R() - 0.5) * sp, gy = y + (R() - 0.5) * sp;
      const fo = this.sample(this.forest, gx, gy), e = this.sample(this.elev, gx, gy), ins = this.sample(this.inside, gx, gy);
      let p = fo > 0.42 ? 1 : fo > 0.2 ? 0.25 : 0.018;
      if (e > 2250) p *= 0.15; if (e > 2450 || e < LEVELS[0] + 20) p = 0;
      if (R() > p) continue;
      if (nearPlace(gx, gy, 3.2)) continue;
      const lvl = this.levelAt(gx, gy);
      if (this.hidden(gx, gy, lvl)) continue;
      let kind;
      if (fo < 0.3) kind = e < 1350 ? (R() < 0.45 ? 'poplar' : 'round') : 'fir';
      else if (e < 1450) kind = R() < 0.4 ? 'round' : R() < 0.6 ? 'fir' : 'pine';
      else kind = R() < 0.62 ? 'fir' : 'pine';
      obj.push({ kind, gx, gy, lvl, rank: R(), v: Math.floor(R() * 4), s: 0.82 + R() * 0.4, out: ins < 0.5 });
    }
    // scattered round trees and poplars on the meadows beyond the data
    for (let y = 2; y < GH; y += 3) for (const [xa, xb] of [[-170, 2], [GW - 2, GW + 170]]) for (let x = xa; x < xb; x += 3) {
      if (R() > 0.06) continue;
      const gx = x + R() * 3, gy = y + R() * 3, ex = Math.max(1, Math.min(GW - 2, gx));
      if (this.sample(this.elev, ex, gy) < LEVELS[0] + 20) continue;
      obj.push({ kind: R() < 0.5 ? 'round' : 'poplar', gx, gy, lvl: 0, rank: R(), v: Math.floor(R() * 4), s: 0.85 + R() * 0.35, out: true });
    }
    // villages
    for (const p of this.places) {
      if (p.hidden) continue;
      obj.push({ kind: 'village', gx: p.gx, gy: p.gy, lvl: p.lvl, rank: p.prio >= 2 ? 0 : 0.35 + R() * 0.3, place: p, v: 0, s: 1 });
    }
    // flocks of sheep on the high summer pastures, cows on the low meadows
    const tryPut = (kind, n, ok) => {
      let put = 0;
      for (let k = 0; k < 4000 && put < n; k++) {
        const gx = 110 + R() * 460, gy = 60 + R() * 330;
        if (!ok(gx, gy)) continue;
        const lvl = this.levelAt(gx, gy); if (this.hidden(gx, gy, lvl)) continue;
        if (obj.some((o) => (o.kind === 'flock' || o.kind === 'herd') && Math.hypot(o.gx - gx, o.gy - gy) < 22)) continue;
        obj.push({ kind, gx, gy, lvl, rank: put < n / 2 ? 0.02 : 0.3, v: Math.floor(R() * 1000), s: 1 }); put++;
      }
    };
    const pasture = (lo, hi) => (gx, gy) => { const e = this.sample(this.elev, gx, gy); return e > lo && e < hi && this.sample(this.forest, gx, gy) < 0.08 && this.sample(this.rock, gx, gy) < 0.15 && this.sample(this.inside, gx, gy) > 0.9 && !nearPlace(gx, gy, 6); };
    tryPut('flock', 16, pasture(1600, 2300));
    tryPut('herd', 14, pasture(1050, 1500));
    // little clumps of wild flowers on the open meadows
    for (let k = 0; k < 9000; k++) {
      const gx = -60 + R() * (GW + 120), gy = 40 + R() * (GH - 40), ex = Math.max(1, Math.min(GW - 2, gx));
      const e = this.sample(this.elev, ex, gy);
      if (e < LEVELS[0] + 20 || e > 2000 || this.sample(this.forest, ex, gy) > 0.12) continue;
      const lvl = gx < 0 || gx >= GW ? 0 : this.levelAt(gx, gy); if (gx >= 0 && gx < GW && this.hidden(gx, gy, lvl)) continue;
      obj.push({ kind: 'flowers', gx, gy, lvl, rank: R(), v: Math.floor(R() * 8), s: 1 });
    }
    // painter's order: back (north, high on the page) to front
    for (const o of obj) o.py = proj(o.gy, o.lvl);
    obj.sort((a, b) => a.py - b.py);
    return obj;
  }
}
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
