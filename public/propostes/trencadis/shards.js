// Trencadís — shard generator.
// Lays a broken-tile mosaic over the territory: an adaptive jittered quadtree gives the sites
// (large shards on the broad plain, small ones on rivers, villages, slopes and the border band),
// a half-plane-clipped Voronoi gives convex cells, random straight fracture cuts break them,
// and each piece is inset by a slightly irregular mortar joint. Every shard becomes a flat,
// slightly tilted facet resting on the relief.

export const GRID_W = 1280, GRID_H = 1024; // z11 pixels of the data grid
export const MPX = 56.4;                    // metres per grid pixel at this latitude
export const KM = MPX / 1000;               // km per grid pixel
export const EXAG = 1.55;                   // vertical exaggeration
export const BASE_M = 880;                  // level of the plaza around the bench
export const MARGIN = 60;                  // px of plaza modelled around the grid
export const MSTEP = 3;                     // mortar mesh step (px)

// world: x east (km), y north (km), z up (km, exaggerated)
export const wx = (px) => (px - GRID_W / 2) * KM;
export const wy = (py) => -(py - GRID_H / 2) * KM;
export const wz = (m) => (m / 1000) * EXAG;

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- ceramic palette (sRGB) ----------
const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const P = (...a) => a.map(hex);
const PAL = {
  1: P('#8fc65a', '#a4d06a', '#b8d66a', '#7cbb52', '#6fae4a', '#9dcc78', '#c3dc7a', '#86c46e', '#5fae5a', '#b0d890'),           // meadow
  2: P('#b5c95a', '#a8c255', '#c8d46a', '#9fbf5a', '#bccf6e', '#a6c27e', '#cdd884', '#b8d66a', '#93b85a'),                      // pasture
  3: P('#2f6b4f', '#245c45', '#1f5546', '#3a7a52', '#2a6a5a', '#467f4c', '#1d4a3c', '#356f3f', '#2b5f52', '#4d8a58'),           // forest
  4: P('#ecd36a', '#f2dc7e', '#e6c75a', '#f5e39a', '#d9c15a', '#c9d070', '#e9d88c'),                                           // wheat
  5: P('#d9a24e', '#e0b060', '#c98e45', '#e8c27a', '#cf9a52', '#ecd36a', '#9cc765', '#b8d66a', '#e6c75a'),                      // ochre patchwork
  6: P('#b8aec8', '#a9a3b8', '#c8c2d4', '#9b97a8', '#d6d0dc', '#bfb6cc', '#aeb4c6'),                                           // rock
  7: P('#ffffff', '#f4f6fb', '#e8eef8', '#fbf8f0', '#eef2fa', '#dfe6f4'),                                                      // snow
  8: P('#1f5fbf', '#2a74d0', '#1b8fb5', '#33a6c0', '#2563b8', '#3f8fe0', '#2b84c8', '#45b3c8'),                                // water
  9: P('#d9573a', '#e06a42', '#c84a32', '#f2e6cc', '#ecd9b5', '#b5463a', '#e87c4e', '#d9573a', '#f5efe0'),                      // village
  10: P('#3f7d4a', '#4f8a4f', '#2f6b4f', '#5a9a52', '#3a7350'),                                                                // riparian
  22: P('#9fb8e0', '#b7c6ea', '#8fa9d8', '#b3b0e0', '#c4cdec', '#a8bde0', '#a3c4cf', '#bcc8e8'),                                // far, bluer
  20: P('#fbf8f0', '#ffffff', '#f6f1e4', '#f3f5fa', '#eef0f8', '#e6eef6', '#f2ecf6', '#fdf8ec', '#e2e8f6', '#f8f4ea', '#dfe8f8'),                     // plaza / apron
};
// border band rings (by distance outside the outline, px)
const BAND = [
  [0, 4, P('#1f4fae', '#2458b8', '#1a46a0', '#2d62c4')],            // cobalt
  [4, 8, P('#fbf8f0', '#ffffff', '#f4f0e4', '#f2e3a0')],           // white with a few gold
  [8, 12.5, P('#f2c94a', '#ecbd3a', '#f5d466', '#e8b13a', '#3aa0b8')], // yellow with turquoise sparks
];
// plate motifs per class (pattern ids, see the fragment shader)
const MOTIF = { 1: [3, 5, 4, 9], 2: [5, 7, 4], 3: [3, 5, 9], 4: [7, 4, 6], 5: [7, 4, 6], 6: [8, 4, 2], 7: [1, 8, 4], 8: [1, 2, 1, 4], 9: [6, 4, 1, 2], 10: [5, 3], 20: [1, 2, 8], 21: [1, 2, 4] };

// ---------- polygon helpers (flat arrays) ----------
function clip(poly, a, b, c) { // keep a*x + b*y <= c
  const out = []; const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const x0 = poly[i * 2], y0 = poly[i * 2 + 1], j = (i + 1) % n, x1 = poly[j * 2], y1 = poly[j * 2 + 1];
    const d0 = a * x0 + b * y0 - c, d1 = a * x1 + b * y1 - c;
    if (d0 <= 0) out.push(x0, y0);
    if ((d0 < 0 && d1 > 0) || (d0 > 0 && d1 < 0)) { const t = d0 / (d0 - d1); out.push(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t); }
  }
  return out;
}
function area(p) { let s = 0; const n = p.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n; s += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1]; } return s / 2; }
function centroid(p) {
  let cx = 0, cy = 0, s = 0; const n = p.length / 2;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; const cr = p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1]; s += cr; cx += (p[i * 2] + p[j * 2]) * cr; cy += (p[i * 2 + 1] + p[j * 2 + 1]) * cr; }
  if (Math.abs(s) < 1e-9) { cx = cy = 0; for (let i = 0; i < n; i++) { cx += p[i * 2]; cy += p[i * 2 + 1]; } return [cx / n, cy / n]; }
  return [cx / (3 * s), cy / (3 * s)];
}
function inset(p, dfn) { // shrink a CCW-or-CW convex polygon by per-edge distance
  const n = p.length / 2; const sgn = area(p) > 0 ? 1 : -1; let q = p;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, x0 = p[i * 2], y0 = p[i * 2 + 1], x1 = p[j * 2], y1 = p[j * 2 + 1];
    let ex = x1 - x0, ey = y1 - y0; const l = Math.hypot(ex, ey); if (l < 1e-6) continue; ex /= l; ey /= l;
    // outward normal for CCW (sgn>0) is (ey, -ex)
    const nx = ey * sgn, ny = -ex * sgn, d = dfn(i);
    q = clip(q, nx, ny, nx * x0 + ny * y0 - d);
    if (q.length < 6) return q;
  }
  return q;
}

// ---------- fields ----------
export function makeFields(hmData, auxData) {
  const N = GRID_W * GRID_H;
  const hm = new Float32Array(N), cls = new Uint8Array(N), sdf = new Float32Array(N), riv = new Uint8Array(N), det = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    hm[i] = (hmData[i * 4] * 256 + hmData[i * 4 + 1]) / 10;
    cls[i] = hmData[i * 4 + 2];
    sdf[i] = auxData[i * 4] - 128;
    riv[i] = auxData[i * 4 + 1];
    det[i] = auxData[i * 4 + 2] / 255;
  }
  const inGrid = (x, y) => x >= 0 && y >= 0 && x <= GRID_W - 1 && y <= GRID_H - 1;
  const bil = (arr, x, y, outside) => {
    if (!inGrid(x, y)) return outside;
    const x0 = Math.min(GRID_W - 2, x | 0), y0 = Math.min(GRID_H - 2, y | 0), tx = x - x0, ty = y - y0, i = y0 * GRID_W + x0;
    return arr[i] * (1 - tx) * (1 - ty) + arr[i + 1] * tx * (1 - ty) + arr[i + GRID_W] * (1 - tx) * ty + arr[i + GRID_W + 1] * tx * ty;
  };
  const near = (arr, x, y, outside) => inGrid(x, y) ? arr[Math.round(y) * GRID_W + Math.round(x)] : outside;
  // the plaza blends to BASE at the grid border
  const hAt = (x, y) => {
    const v = bil(hm, Math.max(0, Math.min(GRID_W - 1, x)), Math.max(0, Math.min(GRID_H - 1, y)), BASE_M);
    const out = Math.max(0, -x, x - (GRID_W - 1), -y, y - (GRID_H - 1));
    const k = Math.min(1, out / 55);
    return v * (1 - k) + BASE_M * k;
  };
  return { hm, cls, sdf, riv, det, hAt, sdfAt: (x, y) => bil(sdf, x, y, -128), clsAt: (x, y) => near(cls, x, y, 0), detAt: (x, y) => bil(det, x, y, 0), rivAt: (x, y) => near(riv, x, y, 0) };
}

// coarse mortar surface (exactly what the mortar mesh draws), metres
export function makeMortar(F) {
  const x0 = -MARGIN, y0 = -MARGIN, nx = Math.floor((GRID_W + 2 * MARGIN) / MSTEP) + 1, ny = Math.floor((GRID_H + 2 * MARGIN) / MSTEP) + 1;
  const h = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * MSTEP, y = y0 + j * MSTEP;
    // light smoothing so the mortar bed is gentle
    let s = 0, w = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const k = dx || dy ? (dx && dy ? 0.5 : 1) : 2; s += F.hAt(x + dx * 1.5, y + dy * 1.5) * k; w += k; }
    h[j * nx + i] = s / w;
  }
  const at = (x, y) => { // bilinear in px
    const fx = Math.max(0, Math.min(nx - 1.0001, (x - x0) / MSTEP)), fy = Math.max(0, Math.min(ny - 1.0001, (y - y0) / MSTEP));
    const i = fx | 0, j = fy | 0, tx = fx - i, ty = fy - j, k = j * nx + i;
    return h[k] * (1 - tx) * (1 - ty) + h[k + 1] * tx * (1 - ty) + h[k + nx] * (1 - tx) * ty + h[k + nx + 1] * tx * ty;
  };
  return { x0, y0, nx, ny, h, at };
}

// ---------- shards ----------
export function buildShards(F, M, seed = 7) {
  const rand = rng(seed);
  const X0 = -MARGIN, Y0 = -MARGIN, X1 = GRID_W + MARGIN, Y1 = GRID_H + MARGIN;

  const desired = (x, y) => {
    const out = Math.max(0, -x, x - GRID_W, -y, y - GRID_H);
    if (out > 0) return Math.min(30, 16 + out * 0.12);
    const sd = F.sdfAt(x, y);
    if (sd > 0) {
      const d = F.detAt(x, y);
      return 9.6 - 7.0 * Math.pow(d, 1.2);
    }
    if (sd > -12) return 3.3;
    return Math.min(26, 9.5 + (-sd - 12) * 0.25);
  };

  // adaptive jittered quadtree → sites
  const sites = []; // x, y, size
  const ROOT = 32;
  const sub = (x, y, s, depth) => {
    let d = Infinity;
    for (const [u, v] of [[0.5, 0.5], [0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0], [0, 0.5], [1, 0.5], [0.5, 1]]) d = Math.min(d, desired(x + u * s, y + v * s));
    const extra = s > 5 && s < 20 && rand() < 0.09;
    if ((s > d * 1.25 || extra) && s > 2.2) { const h = s / 2; sub(x, y, h, depth + 1); sub(x + h, y, h, depth + 1); sub(x, y + h, h, depth + 1); sub(x + h, y + h, h, depth + 1); return; }
    sites.push(x + s * (0.5 + (rand() - 0.5) * 0.78), y + s * (0.5 + (rand() - 0.5) * 0.78), s);
  };
  for (let y = Y0; y < Y1; y += ROOT) for (let x = X0; x < X1; x += ROOT) sub(x, y, ROOT, 0);
  const NS = sites.length / 3;

  // spatial hash
  const B = 8, bw = Math.ceil((X1 - X0) / B) + 1, bh = Math.ceil((Y1 - Y0) / B) + 1;
  const head = new Int32Array(bw * bh).fill(-1), next = new Int32Array(NS);
  for (let i = 0; i < NS; i++) { const k = Math.floor((sites[i * 3 + 1] - Y0) / B) * bw + Math.floor((sites[i * 3] - X0) / B); next[i] = head[k]; head[k] = i; }

  const cells = [];
  const stamp = new Int32Array(NS).fill(-1);
  for (let i = 0; i < NS; i++) {
    const sx = sites[i * 3], sy = sites[i * 3 + 1], s = sites[i * 3 + 2];
    let R = s * 3;
    let poly = [sx - R, sy - R, sx + R, sy - R, sx + R, sy + R, sx - R, sy + R];
    poly = clip(poly, 1, 0, X1); poly = clip(poly, -1, 0, -X0); poly = clip(poly, 0, 1, Y1); poly = clip(poly, 0, -1, -Y0);
    let q = s * 2.6, done = 0;
    while (!done) {
      const bx0 = Math.max(0, Math.floor((sx - q - X0) / B)), bx1 = Math.min(bw - 1, Math.floor((sx + q - X0) / B));
      const by0 = Math.max(0, Math.floor((sy - q - Y0) / B)), by1 = Math.min(bh - 1, Math.floor((sy + q - Y0) / B));
      for (let by = by0; by <= by1; by++) for (let bx = bx0; bx <= bx1; bx++) for (let j = head[by * bw + bx]; j >= 0; j = next[j]) {
        if (j === i || stamp[j] === i) continue;
        const ox = sites[j * 3], oy = sites[j * 3 + 1], dx = ox - sx, dy = oy - sy, dd = dx * dx + dy * dy;
        if (dd > q * q) continue;
        stamp[j] = i;
        poly = clip(poly, dx, dy, (dx * (sx + ox) + dy * (sy + oy)) / 2);
      }
      let rmax = 0; for (let k = 0; k < poly.length; k += 2) rmax = Math.max(rmax, Math.hypot(poly[k] - sx, poly[k + 1] - sy));
      if (2 * rmax <= q || q > 120) done = 1; else q = 2 * rmax + 0.01;
    }
    if (poly.length >= 6) cells.push(poly, s);
  }

  // fracture cuts
  const pieces = [];
  const cut = (poly, s, depth) => {
    const a = Math.abs(area(poly));
    const p = depth === 0 ? 0.62 : depth === 1 ? 0.32 : 0;
    if (a > s * s * 0.18 && rand() < p) {
      const [cx, cy] = centroid(poly), th = rand() * Math.PI, nx = Math.cos(th), ny = Math.sin(th);
      const ox = cx + (rand() - 0.5) * s * 0.45, oy = cy + (rand() - 0.5) * s * 0.45, c = nx * ox + ny * oy;
      const A = clip(poly, nx, ny, c), Bq = clip(poly, -nx, -ny, -c);
      if (A.length >= 6) cut(A, s, depth + 1);
      if (Bq.length >= 6) cut(Bq, s, depth + 1);
      return;
    }
    pieces.push(poly, s);
  };
  for (let k = 0; k < cells.length; k += 2) cut(cells[k], cells[k + 1], 0);

  // geometry
  const nP = pieces.length / 2;
  let nV = 0, nI = 0;
  const finals = [];
  for (let k = 0; k < nP; k++) {
    const s = pieces[k * 2 + 1];
    const q = inset(pieces[k * 2], () => s * (0.05 + 0.03 * rand()));
    if (q.length < 6 || Math.abs(area(q)) < s * s * 0.012) continue;
    finals.push(q, s);
    nV += q.length / 2 + 1; nI += (q.length / 2) * 3;
  }
  const nShards = finals.length / 2;
  const pos = new Float32Array(nV * 3);
  const nrm = new Int8Array(nV * 4), out = new Int8Array(nV * 4), uv = new Int8Array(nV * 4), col = new Uint8Array(nV * 4);
  const idx = new Uint32Array(nI);
  let v = 0, ii = 0;
  const TILT = 0.13;

  for (let k = 0; k < nShards; k++) {
    const poly = finals[k * 2], s = finals[k * 2 + 1];
    const n = poly.length / 2;
    const [cx, cy] = centroid(poly);

    // --- colour & motif
    const sd = F.sdfAt(cx, cy);
    const outside = cx < 0 || cy < 0 || cx > GRID_W || cy > GRID_H;
    let klass = outside ? 20 : F.clsAt(cx, cy);
    let palette;
    if (!outside && sd <= 0.3) {
      klass = 20; palette = rand() < Math.min(1, Math.max(0, (-sd - 30) / 90)) ? PAL[22] : PAL[20];
      for (const [a, b, pal] of BAND) if (-sd >= a - 0.3 && -sd < b) { palette = pal; klass = 21; break; }
    } else if (outside) palette = rand() < 0.85 ? PAL[22] : PAL[20];
    else palette = PAL[klass] || PAL[20];
    let c = palette[(rand() * palette.length) | 0].slice();
    const j = (rand() - 0.5) * (klass === 21 ? 10 : 22);
    c = c.map((x) => Math.max(0, Math.min(255, Math.round(x + j + (rand() - 0.5) * 10))));
    let pattern = 0;
    const pChance = klass === 21 ? 0.1 : klass === 20 ? 0.015 : klass === 8 ? 0.08 : klass === 9 ? 0.1 : 0.03;
    if (rand() < pChance) {
      const m = MOTIF[klass] || [4];
      pattern = m[(rand() * m.length) | 0];
      // a broken plate: light glaze, tinted towards the land-cover colour so it still reads as map
      const base = [[250, 248, 240], [244, 240, 226], [236, 242, 246]][(rand() * 3) | 0];
      const t = klass === 8 || klass === 21 || klass === 20 || klass === 7 ? 0.1 : klass === 9 ? 0.3 : 0.55;
      c = base.map((b, i) => Math.round(b * (1 - t) + c[i] * t));
    }
    const seedB = (rand() * 255) | 0;

    // --- facet plane on the mortar bed
    const hx = (x, y) => wz(M.at(x, y));
    const g = Math.max(1.2, s * 0.5);
    const gx = (hx(cx + g, cy) - hx(cx - g, cy)) / (2 * g * KM), gy = -(hx(cx, cy + g) - hx(cx, cy - g)) / (2 * g * KM);
    let Nx = -gx, Ny = -gy, Nz = 1;
    const th = rand() * Math.PI * 2, tl = rand() < 0.14 ? TILT * (1.4 + 1.4 * rand()) : TILT * (0.3 + 0.6 * rand());
    Nx += Math.cos(th) * tl; Ny += Math.sin(th) * tl;
    const nl = Math.hypot(Nx, Ny, Nz); Nx /= nl; Ny /= nl; Nz /= nl;
    const WX = wx(cx), WY = wy(cy);
    const plane = (x, y) => -(Nx * (wx(x) - WX) + Ny * (wy(y) - WY)) / Nz; // relative height
    let lift = -Infinity;
    const probe = (x, y) => { lift = Math.max(lift, hx(x, y) - plane(x, y)); };
    probe(cx, cy);
    for (let i = 0; i < n; i++) { const x = poly[i * 2], y = poly[i * 2 + 1], j2 = (i + 1) % n; probe(x, y); probe((x + poly[j2 * 2]) / 2, (y + poly[j2 * 2 + 1]) / 2); probe((x + cx) / 2, (y + cy) / 2); }
    const thick = s * KM * 0.05 + 0.002;
    const z0 = lift + thick;

    // local uv frame (random rotation, absolute motif scale)
    const ra = rand() * Math.PI * 2, ca = Math.cos(ra), sa = Math.sin(ra);
    const ox = (rand() - 0.5) * 3, oy = (rand() - 0.5) * 3;

    const base = v;
    const put = (x, y, ex, ey, edge) => {
      pos[v * 3] = wx(x); pos[v * 3 + 1] = wy(y); pos[v * 3 + 2] = z0 + plane(x, y);
      nrm[v * 4] = Math.round(Nx * 127); nrm[v * 4 + 1] = Math.round(Ny * 127); nrm[v * 4 + 2] = Math.round(Nz * 127); nrm[v * 4 + 3] = klass;
      // outward direction (in the facet plane, world space)
      let tx = ex, ty = -ey, tz = -(Nx * tx + Ny * ty) / Nz; const tlen = Math.hypot(tx, ty, tz) || 1;
      out[v * 4] = Math.round((tx / tlen) * 127 * Math.min(1, edge < 1 ? 1 : 0)); out[v * 4 + 1] = Math.round((ty / tlen) * 127 * (edge < 1 ? 1 : 0)); out[v * 4 + 2] = Math.round((tz / tlen) * 127 * (edge < 1 ? 1 : 0)); out[v * 4 + 3] = Math.round(edge * 127);
      const lx = (x - cx), ly = (y - cy);
      const u = (lx * ca - ly * sa) / 4 + ox / 4, w = (lx * sa + ly * ca) / 4 + oy / 4;
      uv[v * 4] = Math.max(-127, Math.min(127, Math.round(u * 50))); uv[v * 4 + 1] = Math.max(-127, Math.min(127, Math.round(w * 50)));
      uv[v * 4 + 2] = seedB - 128; uv[v * 4 + 3] = Math.max(-127, Math.min(127, Math.round(s * 4)));
      col[v * 4] = c[0]; col[v * 4 + 1] = c[1]; col[v * 4 + 2] = c[2]; col[v * 4 + 3] = pattern;
      v++;
    };
    put(cx, cy, 0, 0, 1);
    for (let i = 0; i < n; i++) { const x = poly[i * 2], y = poly[i * 2 + 1]; const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy) || 1; put(x, y, dx / l, dy / l, 0); }
    const ccw = area(poly) > 0; // in px space (y down) → flips in world
    for (let i = 0; i < n; i++) {
      const a = base + 1 + i, b = base + 1 + ((i + 1) % n);
      if (ccw) { idx[ii++] = base; idx[ii++] = b; idx[ii++] = a; } else { idx[ii++] = base; idx[ii++] = a; idx[ii++] = b; }
    }
  }
  return { pos, nrm, out, uv, col, idx, nShards, nVerts: v, nIdx: ii };
}

// mortar mesh: positions + normals (world), indices
export function buildMortarMesh(M) {
  const { x0, y0, nx, ny, h } = M;
  const pos = new Float32Array(nx * ny * 3), nrm = new Int8Array(nx * ny * 4);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, x = x0 + i * MSTEP, y = y0 + j * MSTEP;
    pos[k * 3] = wx(x); pos[k * 3 + 1] = wy(y); pos[k * 3 + 2] = wz(h[k]) - 0.0015;
    const hl = wz(h[j * nx + Math.max(0, i - 1)]), hr = wz(h[j * nx + Math.min(nx - 1, i + 1)]);
    const hu = wz(h[Math.max(0, j - 1) * nx + i]), hd = wz(h[Math.min(ny - 1, j + 1) * nx + i]);
    let gx = (hr - hl) / (2 * MSTEP * KM), gy = -(hd - hu) / (2 * MSTEP * KM);
    const l = Math.hypot(gx, gy, 1);
    nrm[k * 4] = Math.round((-gx / l) * 127); nrm[k * 4 + 1] = Math.round((-gy / l) * 127); nrm[k * 4 + 2] = Math.round((1 / l) * 127);
  }
  const idx = new Uint32Array((nx - 1) * (ny - 1) * 6); let t = 0;
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    idx[t++] = a; idx[t++] = c; idx[t++] = b; idx[t++] = b; idx[t++] = c; idx[t++] = d;
  }
  return { pos, nrm, idx };
}
