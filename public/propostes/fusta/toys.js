// Hand-turned and hand-cut wooden toys, built procedurally. Units: a toy is about 1 tall, base at y = 0.
// Each vertex carries a paint colour; alpha = paint coverage (0 = bare wood, 1 = painted,
// 2 = painted with cow spots). Partial alphas make ragged hand-painted edges in the shader.

export class Geo {
  constructor() { this.p = []; this.n = []; this.c = []; this.i = []; }
  get count() { return this.p.length / 3; }
  v(x, y, z, nx, ny, nz, c) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(c[0], c[1], c[2], c[3]); return this.count - 1; }
  add(g, m) { // merge g transformed by 3x4 matrix m (rotation+translation), rotation used for normals
    const base = this.count;
    for (let k = 0; k < g.p.length; k += 3) {
      const x = g.p[k], y = g.p[k + 1], z = g.p[k + 2], nx = g.n[k], ny = g.n[k + 1], nz = g.n[k + 2];
      if (m) {
        this.p.push(m[0] * x + m[1] * y + m[2] * z + m[9], m[3] * x + m[4] * y + m[5] * z + m[10], m[6] * x + m[7] * y + m[8] * z + m[11]);
        this.n.push(m[0] * nx + m[1] * ny + m[2] * nz, m[3] * nx + m[4] * ny + m[5] * nz, m[6] * nx + m[7] * ny + m[8] * nz);
      } else { this.p.push(x, y, z); this.n.push(nx, ny, nz); }
    }
    this.c.push(...g.c);
    for (const q of g.i) this.i.push(q + base);
    return this;
  }
}
// rotation (rx about x, then ry about y, rz about z) + translation as 3x4
export function M(tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const cx = Math.cos(rx), sxn = Math.sin(rx), cy = Math.cos(ry), syn = Math.sin(ry), cz = Math.cos(rz), szn = Math.sin(rz);
  // R = Ry * Rx * Rz
  const a = [cz, -szn, 0, szn, cz, 0, 0, 0, 1];
  const b = [1, 0, 0, 0, cx, -sxn, 0, sxn, cx];
  const c = [cy, 0, syn, 0, 1, 0, -syn, 0, cy];
  const mul = (p, q) => { const r = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r.push(p[i * 3] * q[j] + p[i * 3 + 1] * q[3 + j] + p[i * 3 + 2] * q[6 + j]); return r; };
  const r = mul(c, mul(b, a));
  // scale applied before rotation (non-uniform scale: normals approximate, fine for gentle factors)
  return [r[0] * sx, r[1] * sy, r[2] * sz, r[3] * sx, r[4] * sy, r[5] * sz, r[6] * sx, r[7] * sy, r[8] * sz, tx, ty, tz];
}

const hex = (h, a = 1) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255, a];
export const BARE = [0.9, 0.8, 0.6, 0];

// Lathe: profile = [[r, y, col], ...] bottom→top on the outside; repeat a point to make a crease.
export function lathe(prof, segs = 24, a0 = 0, a1 = Math.PI * 2) {
  const g = new Geo();
  const n2 = prof.map((p, k) => {
    const prev = prof[k - 1], next = prof[k + 1];
    const same = (q) => q && Math.abs(q[0] - p[0]) < 1e-6 && Math.abs(q[1] - p[1]) < 1e-6;
    let A = prev && !same(prev) ? prev : p, B = next && !same(next) ? next : p;
    if (same(next)) B = p; if (same(prev)) A = p;
    if (same(next) && prev) { A = prev; B = p; }
    if (same(prev) && next) { A = p; B = next; }
    let dr = B[0] - A[0], dy = B[1] - A[1];
    const l = Math.hypot(dr, dy) || 1; return [dy / l, -dr / l];
  });
  const full = Math.abs(a1 - a0 - Math.PI * 2) < 1e-6;
  for (let s = 0; s <= segs; s++) {
    const a = a0 + ((a1 - a0) * s) / segs, ca = Math.cos(a), sa = Math.sin(a);
    prof.forEach((p, k) => g.v(p[0] * ca, p[1], p[0] * sa, n2[k][0] * ca, n2[k][1], n2[k][0] * sa, p[2]));
  }
  const P = prof.length;
  for (let s = 0; s < segs; s++) for (let k = 0; k < P - 1; k++) {
    const a = s * P + k, b = (s + 1) * P + k;
    g.i.push(a, b, b + 1, a, b + 1, a + 1);
  }
  if (!full) { // flat end caps (fan over the profile polygon)
    for (const s of [0, segs]) {
      const a = a0 + ((a1 - a0) * s) / segs, ca = Math.cos(a), sa = Math.sin(a);
      const nx = s ? -sa : sa, nz = s ? ca : -ca; // tangent direction
      const sgn = s ? 1 : -1;
      const base = g.count;
      prof.forEach((p) => g.v(p[0] * ca, p[1], p[0] * sa, -sa * sgn * -1 * 1, 0, ca * sgn, p[2]));
      for (let k = 1; k + 1 < P; k++) g.i.push(base, base + k, base + k + 1);
      void nx; void nz;
    }
  }
  return g;
}

// round-edged cylinder (disc / peg) profile helper
export function pegProf(r, h, e, colSide, colTop = colSide, colBot = BARE, y0 = 0) {
  const pr = [[0, y0, colBot], [r - e, y0, colBot]];
  for (let s = 1; s <= 3; s++) { const a = (s / 3) * Math.PI / 2; pr.push([r - e + e * Math.sin(a), y0 + e - e * Math.cos(a), colSide]); }
  for (let s = 0; s <= 3; s++) { const a = (s / 3) * Math.PI / 2; pr.push([r - e + e * Math.cos(a), y0 + h - e + e * Math.sin(a), s === 3 ? colTop : colSide]); }
  pr.push([0, y0 + h, colTop]);
  return pr;
}

// rounded box centred at origin
export function rbox(sx, sy, sz, r, col) {
  const g = new Geo();
  const hx = sx / 2, hy = sy / 2, hz = sz / 2;
  const t = Math.tan(Math.PI / 8);
  const ax = (h) => [-h, -(h - r + r * t), -(h - r), h - r, h - r + r * t, h];
  const X = ax(hx), Y = ax(hy), Z = ax(hz);
  const face = (U, V, mk) => {
    const base = g.count;
    for (let j = 0; j < V.length; j++) for (let i = 0; i < U.length; i++) {
      const q = mk(U[i], V[j]);
      const ix = Math.max(-(hx - r), Math.min(hx - r, q[0])), iy = Math.max(-(hy - r), Math.min(hy - r, q[1])), iz = Math.max(-(hz - r), Math.min(hz - r, q[2]));
      let dx = q[0] - ix, dy = q[1] - iy, dz = q[2] - iz; const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
      g.v(ix + dx * r, iy + dy * r, iz + dz * r, dx, dy, dz, typeof col === 'function' ? col(dx, dy, dz) : col);
    }
    const W = U.length;
    for (let j = 0; j < V.length - 1; j++) for (let i = 0; i < W - 1; i++) {
      const a = base + j * W + i; g.i.push(a, a + 1, a + W + 1, a, a + W + 1, a + W);
    }
  };
  face(Y, Z, (y, z) => [hx, y, z]); face(Z, Y, (z, y) => [-hx, y, z]);
  face(Z, X, (z, x) => [x, hy, z]); face(X, Z, (x, z) => [x, -hy, z]);
  face(X, Y, (x, y) => [x, y, hz]); face(Y, X, (y, x) => [x, y, -hz]);
  return g;
}

export function sphere(r, col, segs = 16, rings = 10, sy = 1) {
  const pr = [];
  for (let k = 0; k <= rings; k++) { const a = -Math.PI / 2 + (k / rings) * Math.PI; pr.push([Math.cos(a) * r * (k === 0 || k === rings ? 0 : 1), Math.sin(a) * r * sy, typeof col === 'function' ? col(k / rings) : col]); }
  return lathe(pr, segs);
}

// extruded star-shaped outline with a rounded rim (cloud, sun rays...). outline: radius function of angle.
export function puff(rad, depth, e, col, segs = 64) {
  const g = new Geo();
  const NB = 4, ring = [];
  for (let s = 0; s < segs; s++) { const a = (s / segs) * Math.PI * 2; ring.push([Math.cos(a), Math.sin(a), rad(a)]); }
  // profile around the rim: front face edge → round → back face edge
  const prof = [];
  for (let b = 0; b <= NB; b++) { const ph = (b / NB) * Math.PI / 2; prof.push([-e + e * Math.sin(ph), depth / 2 - e + e * Math.cos(ph), Math.sin(ph), Math.cos(ph)]); }
  for (let b = 0; b <= NB; b++) { const ph = (b / NB) * Math.PI / 2; prof.push([-e + e * Math.cos(ph), -depth / 2 + e - e * Math.sin(ph), Math.cos(ph), -Math.sin(ph)]); }
  const P = prof.length;
  const outN = ring.map(([cx, cy, r], s) => { // 2D outward normal of the outline
    const [px, py, pr] = ring[(s + segs - 1) % segs], [qx, qy, qr] = ring[(s + 1) % segs];
    const tx = qx * qr - px * pr, ty = qy * qr - py * pr; const l = Math.hypot(tx, ty) || 1; return [ty / l, -tx / l];
  });
  for (let s = 0; s <= segs; s++) {
    const [cx, cy, r] = ring[s % segs], [nx, ny] = outN[s % segs];
    for (const [off, z, sn, cz] of prof) g.v(cx * r + nx * off, cy * r + ny * off, z, nx * sn, ny * sn, cz, col);
  }
  for (let s = 0; s < segs; s++) for (let k = 0; k < P - 1; k++) { const a = s * P + k, b = a + P; g.i.push(a, b, b + 1, a, b + 1, a + 1); }
  for (const zf of [1, -1]) {
    const c0 = g.v(0, 0, zf * depth / 2, 0, 0, zf, col);
    const base = g.count;
    for (let s = 0; s < segs; s++) { const [cx, cy, r] = ring[s], [nx, ny] = outN[s]; g.v(cx * r - nx * e, cy * r - ny * e, zf * depth / 2, 0, 0, zf, col); }
    for (let s = 0; s < segs; s++) g.i.push(c0, base + s, base + ((s + 1) % segs));
  }
  return g;
}

const C = {
  fir: hex('#2f6e52'), fir2: hex('#3d7f57'), leaf: hex('#78c055'), leaf2: hex('#a9cf4c'), white: hex('#fbf8f0', 0.92),
  cream: hex('#f6ead2', 0.85), ochre: hex('#ecc98a', 0.8), roof: hex('#d4523e'), roof2: hex('#c8643f'), door: hex('#7a4a32'),
  win: hex('#5f8fc4'), dark: hex('#3b3330'), pink: hex('#e9a3a0'), hay: hex('#e8c35a', 0.9), hay2: hex('#d9a944', 0.9),
  red: hex('#d9503f'), orange: hex('#ef8f43'), yellow: hex('#f2cf4f'), green: hex('#6bb85a'), blue: hex('#4a8fd0'), violet: hex('#7b68bd'),
  sun: hex('#f7c843'), sun2: hex('#f19a3e'), black: hex('#2e2a2a'),
};
export const COLORS = C;
const peg = (r, h, e, col, top = col, bot = BARE, y0 = 0, segs = 20) => lathe(pegProf(r, h, e, col, top, bot, y0), segs);

export function makeFir(seed = 0) {
  const g = new Geo();
  g.add(peg(0.36, 0.09, 0.03, BARE));
  g.add(peg(0.075, 0.2, 0.02, BARE, BARE, BARE, 0.08, 10));
  const tiers = [[0.40, 0.18, 0.62], [0.32, 0.45, 0.86], [0.23, 0.68, 1.08]];
  const col = seed ? C.fir2 : C.fir;
  for (const [r, y0, y1] of tiers) {
    const under = [col[0], col[1], col[2], 0.35];
    g.add(lathe([[0, y0, under], [r - 0.03, y0, under], [r, y0 + 0.025, col], [r - 0.02, y0 + 0.06, col], [0.03, y1 - 0.01, col], [0, y1, col]], 18));
  }
  return g;
}
export function makeLolly(alt = 0) {
  const g = new Geo();
  g.add(peg(0.3, 0.08, 0.025, BARE));
  g.add(peg(0.05, 0.5, 0.02, BARE, BARE, BARE, 0.06, 10));
  const col = alt ? C.leaf2 : C.leaf;
  g.add(sphere(0.3, (t) => t < 0.18 ? [col[0], col[1], col[2], 0.3] : col, 18, 12, 1.05), M(0, 0.74));
  return g;
}
export function makeHouse(v = 0) {
  const g = new Geo();
  const wall = [C.white, C.cream, C.ochre][v % 3];
  const roof = v % 2 ? C.roof2 : C.roof;
  g.add(rbox(0.62, 0.5, 0.5, 0.05, (dx, dy) => (dy < -0.7 ? BARE : wall)), M(0, 0.25));
  // two roof slabs meeting at the ridge
  const sl = 0.42, th = 0.07, a = 0.72;
  g.add(rbox(0.72, th, sl, 0.03, roof), M(0, 0.5 + Math.sin(a) * sl / 2 - 0.02, Math.cos(a) * sl / 2 - 0.01, a, 0, 0));
  g.add(rbox(0.72, th, sl, 0.03, roof), M(0, 0.5 + Math.sin(a) * sl / 2 - 0.02, -Math.cos(a) * sl / 2 + 0.01, -a, 0, 0));
  // gable infill (a triangular prism) painted like the walls
  const gab = lathe([[0, 0, wall], [0.27, 0, wall], [0.27, 0.001, wall], [0, 0.001, wall]], 3);
  void gab;
  const tri = new Geo();
  const h2 = 0.2;
  for (const sx of [0.3, -0.3]) {
    const n = Math.sign(sx);
    const b = tri.count;
    tri.v(sx, 0.5, -0.24, n, 0, 0, wall); tri.v(sx, 0.5, 0.24, n, 0, 0, wall); tri.v(sx, 0.5 + h2 + 0.02, 0, n, 0, 0, wall);
    tri.i.push(b, b + 1, b + 2);
  }
  g.add(tri);
  g.add(rbox(0.13, 0.22, 0.03, 0.012, C.door), M(-0.08, 0.13, 0.25));
  g.add(rbox(0.11, 0.1, 0.025, 0.01, C.win), M(0.15, 0.3, 0.25));
  g.add(rbox(0.025, 0.1, 0.11, 0.01, C.win), M(0.31, 0.3, 0));
  g.add(rbox(0.09, 0.2, 0.09, 0.02, [0.55, 0.45, 0.4, 0.6]), M(0.17, 0.68, -0.06));
  return g;
}
export function makeChurch() {
  const g = new Geo();
  g.add(rbox(0.85, 0.52, 0.48, 0.05, (dx, dy) => (dy < -0.7 ? BARE : C.cream)), M(-0.1, 0.26));
  const sl = 0.4, th = 0.07, a = 0.7;
  g.add(rbox(0.9, th, sl, 0.03, C.roof2), M(-0.1, 0.52 + Math.sin(a) * sl / 2 - 0.02, Math.cos(a) * sl / 2 - 0.01, a));
  g.add(rbox(0.9, th, sl, 0.03, C.roof2), M(-0.1, 0.52 + Math.sin(a) * sl / 2 - 0.02, -Math.cos(a) * sl / 2 + 0.01, -a));
  const tri = new Geo();
  for (const sx of [0.325, -0.525]) { const n = sx > 0 ? 1 : -1, b = tri.count; tri.v(sx, 0.52, -0.23, n, 0, 0, C.cream); tri.v(sx, 0.52, 0.23, n, 0, 0, C.cream); tri.v(sx, 0.52 + 0.22, 0, n, 0, 0, C.cream); tri.i.push(b, b + 1, b + 2); }
  g.add(tri);
  // bell tower
  g.add(rbox(0.3, 1.05, 0.3, 0.04, (dx, dy) => (dy < -0.7 ? BARE : C.white)), M(0.42, 0.525));
  g.add(lathe([[0, 1.03, C.roof], [0.25, 1.03, C.roof], [0.25, 1.03, C.roof], [0.0, 1.42, C.roof]], 4), M(0.42, 0, 0, 0, Math.PI / 4));
  g.add(rbox(0.1, 0.16, 0.03, 0.02, C.dark), M(0.42, 0.82, 0.155));
  g.add(rbox(0.03, 0.16, 0.1, 0.02, C.dark), M(0.575, 0.82, 0));
  g.add(rbox(0.16, 0.26, 0.03, 0.02, C.door), M(-0.3, 0.13, 0.245));
  g.add(peg(0.022, 0.12, 0.008, C.sun, C.sun, C.sun, 1.4, 6), M(0.42));
  return g;
}
export function makeSheep() {
  const g = new Geo();
  g.add(rbox(0.66, 0.42, 0.42, 0.16, C.white), M(0, 0.36));
  g.add(rbox(0.2, 0.24, 0.2, 0.07, C.dark), M(0.38, 0.48));
  g.add(rbox(0.1, 0.04, 0.06, 0.02, C.dark), M(0.36, 0.56, 0.13, 0, 0, -0.4));
  g.add(rbox(0.1, 0.04, 0.06, 0.02, C.dark), M(0.36, 0.56, -0.13, 0, 0, -0.4));
  for (const [x, z] of [[0.2, 0.12], [0.2, -0.12], [-0.2, 0.12], [-0.2, -0.12]]) g.add(peg(0.05, 0.2, 0.015, C.dark, C.dark, C.dark, 0, 8), M(x, 0, z));
  return g;
}
export function makeCow(v = 0) {
  const g = new Geo();
  const body = v ? [0.98, 0.96, 0.92, 2] : [0.86, 0.66, 0.46, 2.0];
  g.add(rbox(0.9, 0.42, 0.42, 0.11, body), M(0, 0.48));
  g.add(rbox(0.26, 0.26, 0.24, 0.07, v ? C.white : [0.86, 0.66, 0.46, 0.9]), M(0.52, 0.6));
  g.add(rbox(0.12, 0.15, 0.2, 0.05, C.pink), M(0.66, 0.53));
  g.add(lathe(pegProf(0.025, 0.12, 0.01, BARE), 8), M(0.5, 0.68, 0.09, 0.7));
  g.add(lathe(pegProf(0.025, 0.12, 0.01, BARE), 8), M(0.5, 0.68, -0.09, -0.7));
  g.add(rbox(0.05, 0.14, 0.12, 0.02, v ? C.white : [0.86, 0.66, 0.46, 0.9]), M(0.5, 0.66, 0.15, 0.9));
  g.add(rbox(0.05, 0.14, 0.12, 0.02, v ? C.white : [0.86, 0.66, 0.46, 0.9]), M(0.5, 0.66, -0.15, -0.9));
  g.add(lathe(pegProf(0.02, 0.22, 0.008, C.dark), 6), M(-0.45, 0.62, 0, 0, 0, 2.6));
  for (const [x, z] of [[0.3, 0.14], [0.3, -0.14], [-0.3, 0.14], [-0.3, -0.14]]) g.add(peg(0.055, 0.3, 0.015, BARE, BARE, BARE, 0, 8), M(x, 0, z));
  g.add(sphere(0.045, C.sun, 8, 6), M(0.5, 0.42));
  return g;
}
export function makeHay() {
  const g = new Geo();
  const col = (t) => (t > 0.0 ? C.hay : C.hay);
  const pr = [];
  for (let k = 0; k <= 10; k++) { const a = (k / 10) * Math.PI / 2; pr.push([Math.cos(a) * 0.36 + (k === 10 ? -0.36 : 0), 0.04 + Math.sin(a) * 0.62, k % 3 === 0 ? C.hay2 : col(k)]); }
  pr.unshift([0.36, 0.0, C.hay]); pr.unshift([0, 0, BARE]);
  g.add(lathe(pr, 20));
  g.add(peg(0.03, 0.18, 0.01, BARE, BARE, BARE, 0.6, 6));
  return g;
}
export function makeBalloon() {
  const g = new Geo();
  g.add(peg(0.4, 0.1, 0.03, BARE));
  g.add(peg(0.04, 2.25, 0.015, BARE, BARE, BARE, 0.08, 8));
  g.add(rbox(0.36, 0.26, 0.36, 0.05, [0.7, 0.5, 0.32, 0.55]), M(0, 2.4));
  const gores = [C.red, C.yellow, C.blue, C.white, C.red, C.yellow, C.blue, C.white];
  const prof = [];
  for (let k = 0; k <= 14; k++) {
    const t = k / 14, a = -Math.PI / 2 + t * Math.PI;
    let r = Math.cos(a) * 0.62; const y = Math.sin(a) * 0.68;
    if (t < 0.5) r *= 0.45 + 0.55 * Math.pow(t / 0.5, 0.8);
    prof.push([k === 14 ? 0 : Math.max(r, 0.12), 3.35 + y, null]);
  }
  prof[0][0] = 0.12;
  gores.forEach((c, k) => g.add(lathe(prof.map(([r, y]) => [r, y, c]), 4, (k / 8) * Math.PI * 2, ((k + 1) / 8) * Math.PI * 2)));
  for (const [x, z] of [[0.13, 0.13], [-0.13, 0.13], [0.13, -0.13], [-0.13, -0.13]]) g.add(peg(0.012, 0.42, 0.005, BARE, BARE, BARE, 0, 4), M(x, 2.5, z));
  return g;
}
export function makeRainbow() {
  const g = new Geo();
  const cols = [C.red, C.orange, C.yellow, C.green, C.blue, C.violet];
  const w = 0.16, d = 0.32, e = 0.035;
  cols.forEach((c, k) => {
    const r0 = 1.25 - k * (w + 0.008);
    const pr = [];
    // rounded rect cross-section in (radial, depth): bottom-inner → outer → top
    const rr = r0 - w, q = (x, y) => pr.push([x, y, c]);
    q(rr + e, -d / 2); q(r0 - e, -d / 2);
    for (let s = 1; s <= 3; s++) { const a = -Math.PI / 2 + (s / 3) * Math.PI / 2; q(r0 - e + e * Math.cos(a), -d / 2 + e + e * Math.sin(a)); }
    for (let s = 0; s <= 3; s++) { const a = (s / 3) * Math.PI / 2; q(r0 - e + e * Math.cos(a), d / 2 - e + e * Math.sin(a)); }
    q(rr + e, d / 2);
    for (let s = 1; s <= 3; s++) { const a = Math.PI / 2 + (s / 3) * Math.PI / 2; q(rr + e + e * Math.cos(a), d / 2 - e + e * Math.sin(a)); }
    for (let s = 0; s <= 3; s++) { const a = Math.PI + (s / 3) * Math.PI / 2; q(rr + e + e * Math.cos(a), -d / 2 + e + e * Math.sin(a)); }
    // lathe around y, then tip over so the arc stands up in the xy plane
    const arc = lathe(pr, 40, 0, Math.PI);
    g.add(arc, M(0, 0, 0, -Math.PI / 2, 0, 0));
  });
  return g;
}
export function makeCloud(seed = 1) {
  const g = new Geo();
  const bumps = [[0.0, 0.28, 0.42], [0.45, 0.2, 0.32], [-0.45, 0.18, 0.3], [0.78, 0.08, 0.2], [-0.76, 0.06, 0.2]];
  const rad = (a) => {
    // radius of the union of circles + flat-ish bottom, sampled along the ray
    let best = 0.2;
    const dx = Math.cos(a), dy = Math.sin(a);
    for (const [cx, cy, r] of bumps) {
      const b = cx * dx + (cy - 0.18) * dy, c = cx * cx + (cy - 0.18) * (cy - 0.18) - r * r, disc = b * b - c;
      if (disc > 0) best = Math.max(best, b + Math.sqrt(disc));
    }
    if (dy < 0) best = Math.min(best, 0.2 / Math.max(0.2, -dy) + 0.02);
    return best * (1 + 0.02 * Math.sin(a * 7 + seed));
  };
  g.add(puff(rad, 0.2, 0.06, C.white, 72), M(0, 0.18));
  return g;
}
export function makeStick(h) {
  const g = new Geo();
  g.add(peg(0.32, 0.08, 0.025, BARE));
  g.add(peg(0.035, h, 0.012, BARE, BARE, BARE, 0.06, 8));
  return g;
}
export function makeSun() {
  const g = new Geo();
  g.add(peg(0.4, 0.1, 0.03, BARE));
  g.add(peg(0.045, 1.4, 0.015, BARE, BARE, BARE, 0.08, 8));
  const rays = puff((a) => 0.58 + 0.1 * Math.pow(Math.abs(Math.cos(a * 6)), 3), 0.1, 0.03, C.sun2, 96);
  g.add(rays, M(0, 1.9, -0.02));
  g.add(lathe(pegProf(0.42, 0.14, 0.04, C.sun, C.sun, C.sun), 36), M(0, 1.9, 0.0, Math.PI / 2));
  g.add(lathe(pegProf(0.22, 0.03, 0.015, C.orange, C.orange, C.orange), 30), M(0, 1.9, 0.12, Math.PI / 2));
  return g;
}
export function makeLoco() {
  const g = new Geo();
  g.add(rbox(1.0, 0.16, 0.5, 0.04, C.black), M(0, 0.2));
  g.add(lathe(pegProf(0.2, 0.62, 0.05, C.red, C.red, C.red), 18), M(0.12, 0.47, 0, 0, 0, -Math.PI / 2));
  g.add(rbox(0.36, 0.5, 0.5, 0.05, C.blue), M(-0.28, 0.52));
  g.add(rbox(0.46, 0.07, 0.58, 0.03, C.red), M(-0.28, 0.8));
  g.add(lathe([[0, 0, C.black], [0.07, 0, C.black], [0.07, 0.18, C.black], [0.11, 0.24, C.black], [0.11, 0.26, C.black], [0, 0.26, C.black]], 12), M(0.5, 0.6));
  g.add(sphere(0.08, C.yellow, 10, 6), M(0.15, 0.68));
  for (const x of [-0.3, 0.05, 0.36]) for (const z of [0.25, -0.25]) g.add(lathe(pegProf(0.13, 0.06, 0.02, C.black, C.yellow, C.black), 14), M(x, 0.13, z + (z > 0 ? -0.03 : 0.03), z > 0 ? Math.PI / 2 : -Math.PI / 2));
  return g;
}
export function makeCar(col) {
  const g = new Geo();
  g.add(rbox(0.9, 0.12, 0.48, 0.035, C.black), M(0, 0.2));
  g.add(rbox(0.82, 0.38, 0.46, 0.06, col), M(0, 0.45));
  g.add(rbox(0.9, 0.06, 0.52, 0.03, C.white), M(0, 0.67));
  for (const x of [-0.24, 0.24]) for (const z of [0.25, -0.25]) g.add(lathe(pegProf(0.11, 0.05, 0.02, C.black, C.yellow, C.black), 14), M(x, 0.12, z + (z > 0 ? -0.03 : 0.03), z > 0 ? Math.PI / 2 : -Math.PI / 2));
  for (const x of [-0.22, 0.0, 0.22]) g.add(rbox(0.13, 0.12, 0.47, 0.02, C.white), M(x, 0.5));
  return g;
}
