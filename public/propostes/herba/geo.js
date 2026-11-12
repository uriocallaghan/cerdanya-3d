// Herba al vent — small hand-built meshes. Vertex: pos3, normal3, colour3, flags2 (animation, tint).
import { rng } from './paint.js';

export const STRIDE = 11;

class Mesh {
  constructor() { this.a = []; }
  v(p, n, c, f) { this.a.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], f[0], f[1]); }
  tri(p0, p1, p2, c, f, n0, n1, n2, c1, c2) {
    if (!n0) {
      const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2], vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      n0 = n1 = n2 = [nx / l, ny / l, nz / l];
    }
    this.v(p0, n0, c, f); this.v(p1, n1, c1 || c, f); this.v(p2, n2, c2 || c, f);
  }
  quad(p0, p1, p2, p3, c, f, n) { this.tri(p0, p1, p2, c, f, n, n, n); this.tri(p0, p2, p3, c, f, n, n, n); }
  box(cx, cy, cz, sx, sy, sz, c, f = [0, 0]) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    this.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], c, f, [1, 0, 0]);
    this.quad([x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0], c, f, [-1, 0, 0]);
    this.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], c, f, [0, 1, 0]);
    this.quad([x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], c, f, [0, -1, 0]);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], c, f, [0, 0, 1]);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], c, f, [0, 0, -1]);
  }
  // surface of revolution through [y, r] pairs, smooth normals, colour graded bottom → top
  lathe(prof, sides, c0, c1, f = [0, 0], cx = 0, cz = 0) {
    const yMin = prof[0][0], yMax = prof[prof.length - 1][0];
    const mixc = (y) => { const t = (y - yMin) / (yMax - yMin || 1); return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t]; };
    for (let s = 0; s < prof.length - 1; s++) {
      const [ya, ra] = prof[s], [yb, rb] = prof[s + 1];
      const sl = (ra - rb) / (yb - ya || 1e-3), nl = 1 / Math.hypot(1, sl);
      const ca = mixc(ya), cb = mixc(yb);
      for (let i = 0; i < sides; i++) {
        const a0 = (i / sides) * 6.2832, a1 = ((i + 1) / sides) * 6.2832;
        const c0x = Math.cos(a0), s0 = Math.sin(a0), c1x = Math.cos(a1), s1 = Math.sin(a1);
        const n0 = [c0x * nl, sl * nl, s0 * nl], n1 = [c1x * nl, sl * nl, s1 * nl];
        const pA0 = [cx + c0x * ra, ya, cz + s0 * ra], pA1 = [cx + c1x * ra, ya, cz + s1 * ra];
        const pB0 = [cx + c0x * rb, yb, cz + s0 * rb], pB1 = [cx + c1x * rb, yb, cz + s1 * rb];
        if (ra > 1e-4) this.tri(pA0, pB0, pA1, ca, f, n0, n0, n1, cb, ca);
        if (rb > 1e-4) this.tri(pA1, pB0, pB1, ca, f, n1, n0, n1, cb, cb);
      }
    }
  }
  // lumpy ellipsoid from a subdivided icosahedron
  blob(cx, cy, cz, rx, ry, rz, sub, c0, c1, f, lump, r) {
    const t = (1 + Math.sqrt(5)) / 2;
    let vs = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
      .map((v) => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; });
    let fs = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (let s = 0; s < sub; s++) {
      const cache = new Map(), nf = [];
      const mid = (a, b) => {
        const key = a < b ? a * 4096 + b : b * 4096 + a;
        if (cache.has(key)) return cache.get(key);
        const m = [vs[a][0] + vs[b][0], vs[a][1] + vs[b][1], vs[a][2] + vs[b][2]], l = Math.hypot(...m);
        vs.push([m[0] / l, m[1] / l, m[2] / l]); cache.set(key, vs.length - 1); return vs.length - 1;
      };
      for (const [a, b, c] of fs) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
      fs = nf;
    }
    const k = vs.map(() => 1 + (r() - 0.5) * 2 * lump);
    const P = vs.map((v, i) => [cx + v[0] * rx * k[i], cy + v[1] * ry * k[i], cz + v[2] * rz * k[i]]);
    const C = vs.map((v) => { const u = v[1] * 0.5 + 0.5; return [c0[0] + (c1[0] - c0[0]) * u, c0[1] + (c1[1] - c0[1]) * u, c0[2] + (c1[2] - c0[2]) * u]; });
    for (const [a, b, c] of fs) { this.v(P[a], vs[a], C[a], f); this.v(P[b], vs[b], C[b], f); this.v(P[c], vs[c], C[c], f); }
  }
  done() { return new Float32Array(this.a); }
}

export function fir(detail) {
  const m = new Mesh(), sides = detail ? 7 : 5;
  if (detail) m.box(0, 0.07, 0, 0.04, 0.16, 0.04, [0.4, 0.27, 0.2]);
  const tiers = detail ? [[0.1, 0.25, 0.42], [0.36, 0.2, 0.36], [0.6, 0.14, 0.4]] : [[0.06, 0.25, 0.56], [0.44, 0.17, 0.56]];
  tiers.forEach(([y0, rad, h], i) => {
    const c0 = [0.12 + i * 0.015, 0.37 + i * 0.03, 0.31 + i * 0.012], c1 = [0.2 + i * 0.03, 0.5 + i * 0.03, 0.35 + i * 0.01];
    m.lathe([[y0, rad], [y0 + h, 0]], sides, c0, c1, [1, 0]);
  });
  return m.done();
}
export function roundTree(detail) {
  const m = new Mesh(), r = rng(5);
  m.box(0, 0.16, 0, 0.07, 0.32, 0.07, [0.42, 0.29, 0.2]);
  m.blob(0, 0.64, 0, 0.34, 0.32, 0.34, detail ? 2 : 1, [0.24, 0.5, 0.23], [0.5, 0.75, 0.31], [1, 0], 0.07, r);
  if (detail) {   // a crown of a few round masses, like a small cumulus
    m.blob(0.22, 0.5, 0.1, 0.22, 0.2, 0.22, 1, [0.22, 0.47, 0.22], [0.44, 0.7, 0.29], [1, 0], 0.06, r);
    m.blob(-0.2, 0.52, -0.12, 0.21, 0.19, 0.21, 1, [0.22, 0.47, 0.22], [0.44, 0.7, 0.29], [1, 0], 0.06, r);
    m.blob(-0.05, 0.5, 0.24, 0.19, 0.17, 0.19, 1, [0.22, 0.47, 0.22], [0.42, 0.68, 0.28], [1, 0], 0.06, r);
  }
  return m.done();
}
export function cow() {
  const m = new Mesh(), W = [1, 1, 1], T = [0, 1], H = [1, 1];
  m.box(0, 1.15, 0, 1.9, 0.85, 0.72, W, T);
  m.box(-0.38, 1.26, 0, 0.66, 0.52, 0.74, [0.36, 0.23, 0.17]);
  m.box(0.52, 0.98, 0, 0.36, 0.36, 0.74, [0.36, 0.23, 0.17]);
  for (const sx of [-0.72, 0.72]) for (const sz of [-0.24, 0.24]) m.box(sx, 0.38, sz, 0.16, 0.78, 0.16, [0.9, 0.86, 0.78], T);
  m.box(-0.98, 1.05, 0, 0.06, 0.62, 0.06, [0.36, 0.23, 0.17]);
  m.box(1.14, 1.36, 0, 0.5, 0.42, 0.36, W, H);
  m.box(1.5, 1.32, 0, 0.44, 0.36, 0.34, W, H);
  m.box(1.75, 1.25, 0, 0.12, 0.24, 0.28, [0.95, 0.76, 0.7], [1, 0]);
  for (const sz of [-0.24, 0.24]) { m.box(1.36, 1.52, sz, 0.1, 0.08, 0.14, [0.36, 0.23, 0.17], [1, 0]); m.box(1.42, 1.6, sz * 0.7, 0.05, 0.14, 0.05, [0.95, 0.92, 0.82], [1, 0]); }
  return m.done();
}
export function sheep() {
  const m = new Mesh(), r = rng(9), D = [0.24, 0.21, 0.22];
  m.blob(0, 0.62, 0, 0.56, 0.37, 0.35, 1, [0.86, 0.84, 0.8], [1, 0.98, 0.92], [0, 1], 0.1, r);
  for (const sx of [-0.3, 0.3]) for (const sz of [-0.14, 0.14]) m.box(sx, 0.18, sz, 0.08, 0.38, 0.08, D);
  m.box(0.6, 0.72, 0, 0.28, 0.22, 0.2, D, [1, 0]);
  return m.done();
}
export function haystack() {
  const m = new Mesh();
  m.lathe([[0, 1.9], [1.2, 2.2], [2.6, 1.75], [3.7, 0.95], [4.5, 0]], 10, [0.8, 0.64, 0.3], [0.97, 0.85, 0.5]);
  m.box(0, 4.7, 0, 0.1, 0.9, 0.1, [0.45, 0.32, 0.22]);
  return m.done();
}
export const FENCE_LEN = 3.4;
export function fence() {
  const m = new Mesh(), c = [0.6, 0.44, 0.3];
  m.box(0, 0.6, 0, 0.17, 1.35, 0.17, c);
  m.box(FENCE_LEN / 2, 0.98, 0, FENCE_LEN, 0.11, 0.07, c);
  m.box(FENCE_LEN / 2, 0.56, 0, FENCE_LEN, 0.11, 0.07, c);
  return m.done();
}
// unit house: x,z in ±0.5, walls y -0.5..1, ridge along z at 1.5. Flags.y: 1 wall, 2 roof.
function houseBody(m, wall, roof, x0 = -0.5, x1 = 0.5, z0 = -0.5, z1 = 0.5, top = 1, ridge = 1.5) {
  const WF = [0, 1], RF = [0, 2], b = -0.5, mx = (x0 + x1) / 2, ov = 0.07 * (x1 - x0), e = top - 0.05;
  m.quad([x1, b, z0], [x1, top, z0], [x1, top, z1], [x1, b, z1], wall, WF, [1, 0, 0]);
  m.quad([x0, b, z1], [x0, top, z1], [x0, top, z0], [x0, b, z0], wall, WF, [-1, 0, 0]);
  m.quad([x0, b, z1], [x1, b, z1], [x1, top, z1], [x0, top, z1], wall, WF, [0, 0, 1]);
  m.quad([x1, b, z0], [x0, b, z0], [x0, top, z0], [x1, top, z0], wall, WF, [0, 0, -1]);
  m.tri([x0, top, z1], [x1, top, z1], [mx, ridge, z1], wall, WF, [0, 0, 1], [0, 0, 1], [0, 0, 1]);
  m.tri([x1, top, z0], [x0, top, z0], [mx, ridge, z0], wall, WF, [0, 0, -1], [0, 0, -1], [0, 0, -1]);
  const sl = (ridge - e) / ((x1 - x0) / 2 + ov), nl = 1 / Math.hypot(1, sl);
  m.quad([x1 + ov, e, z0 - ov], [mx, ridge + 0.02, z0 - ov], [mx, ridge + 0.02, z1 + ov], [x1 + ov, e, z1 + ov], roof, RF, [sl * nl, nl, 0]);
  m.quad([x0 - ov, e, z1 + ov], [mx, ridge + 0.02, z1 + ov], [mx, ridge + 0.02, z0 - ov], [x0 - ov, e, z0 - ov], roof, RF, [-sl * nl, nl, 0]);
}
export function house() {
  const m = new Mesh(), wall = [0.98, 0.92, 0.78], roof = [0.84, 0.35, 0.22], dark = [0.36, 0.29, 0.36];
  houseBody(m, wall, roof);
  for (const sx of [-1, 1]) {
    const x = sx * 0.505, n = [sx, 0, 0];
    for (const z of [-0.26, 0.26]) m.quad([x, 0.42, z - 0.08], [x, 0.76, z - 0.08], [x, 0.76, z + 0.08], [x, 0.42, z + 0.08], dark, [0, 0], n);
    for (const z of [-0.26, 0.26]) if (sx < 0 || z < 0) m.quad([x, -0.08, z - 0.08], [x, 0.22, z - 0.08], [x, 0.22, z + 0.08], [x, -0.08, z + 0.08], dark, [0, 0], n);
  }
  m.quad([0.505, -0.3, 0.18], [0.505, 0.2, 0.18], [0.505, 0.2, 0.36], [0.505, -0.3, 0.36], [0.5, 0.33, 0.22], [0, 0], [1, 0, 0]);
  m.box(0.2, 1.42, 0.22, 0.12, 0.3, 0.09, wall, [0, 1]);
  return m.done();
}
export function church() {
  const m = new Mesh(), wall = [0.99, 0.94, 0.82], roof = [0.8, 0.33, 0.22], dark = [0.34, 0.28, 0.36];
  houseBody(m, wall, roof);
  // bell tower at the west end, with a pointed cap
  const x0 = -0.32, x1 = 0.32, z0 = -0.92, z1 = -0.52, top = 3.1, WF = [0, 1];
  m.quad([x1, -0.5, z0], [x1, top, z0], [x1, top, z1], [x1, -0.5, z1], wall, WF, [1, 0, 0]);
  m.quad([x0, -0.5, z1], [x0, top, z1], [x0, top, z0], [x0, -0.5, z0], wall, WF, [-1, 0, 0]);
  m.quad([x0, -0.5, z1], [x1, -0.5, z1], [x1, top, z1], [x0, top, z1], wall, WF, [0, 0, 1]);
  m.quad([x1, -0.5, z0], [x0, -0.5, z0], [x0, top, z0], [x1, top, z0], wall, WF, [0, 0, -1]);
  const cx = 0, cz = (z0 + z1) / 2, ax = 0.4, az = 0.26, ty = top + 1.15, by = top - 0.04, RF = [0, 2];
  m.tri([cx + ax, by, cz - az], [cx, ty, cz], [cx + ax, by, cz + az], roof, RF, [0.9, 0.42, 0], [0.9, 0.42, 0], [0.9, 0.42, 0]);
  m.tri([cx - ax, by, cz + az], [cx, ty, cz], [cx - ax, by, cz - az], roof, RF, [-0.9, 0.42, 0], [-0.9, 0.42, 0], [-0.9, 0.42, 0]);
  m.tri([cx + ax, by, cz + az], [cx, ty, cz], [cx - ax, by, cz + az], roof, RF, [0, 0.42, 0.9], [0, 0.42, 0.9], [0, 0.42, 0.9]);
  m.tri([cx - ax, by, cz - az], [cx, ty, cz], [cx + ax, by, cz - az], roof, RF, [0, 0.42, -0.9], [0, 0.42, -0.9], [0, 0.42, -0.9]);
  // belfry openings and tall windows
  for (const sx of [-1, 1]) {
    const x = sx * 0.325, n = [sx, 0, 0];
    m.quad([x, 2.4, cz - 0.07], [x, 2.85, cz - 0.07], [x, 2.85, cz + 0.07], [x, 2.4, cz + 0.07], dark, [0, 0], n);
    const xw = sx * 0.505;
    for (const z of [-0.2, 0.1, 0.36]) m.quad([xw, 0.2, z - 0.045], [xw, 0.74, z - 0.045], [xw, 0.74, z + 0.045], [xw, 0.2, z + 0.045], dark, [0, 0], n);
  }
  for (const sz of [-1, 1]) {
    const z = cz + sz * 0.205;
    m.quad([-0.11, 2.4, z], [0.11, 2.4, z], [0.11, 2.85, z], [-0.11, 2.85, z], dark, [0, 0], [0, 0, sz]);
  }
  m.quad([-0.12, -0.3, 0.505], [0.12, -0.3, 0.505], [0.12, 0.3, 0.505], [-0.12, 0.3, 0.505], [0.48, 0.32, 0.22], [0, 0], [0, 0, 1]);
  return m.done();
}

// ── villages: a scatter of houses round a church, sized by the place's rank ──
export function buildVillages(places) {
  const houses = [], churches = [];
  for (const p of places) {
    const r = rng(1000 + p.idx * 17);
    const n = p.kind === 'town' ? 84 : p.prio >= 3 ? 42 : p.prio === 2 ? 24 : p.kind === 'village' ? 16 : p.kind === 'hamlet' ? 9 : p.kind === 'neighbourhood' ? 7 : 3;
    const R = 15 * Math.sqrt(n) + 12;
    p.r = R;
    const base = r() * 3.1416, placed = [];
    const hasChurch = p.kind === 'town' || p.kind === 'village' || p.prio >= 2 || r() < 0.4;
    const cs = p.kind === 'town' ? 1.35 : p.prio >= 3 ? 1.15 : p.prio === 2 || p.kind === 'village' ? 1 : 0.62;
    p.top = hasChurch ? 36 * cs : 12;
    if (hasChurch) { churches.push(p.x, p.z, 0, 0, base, 8.5 * cs, 8 * cs, 17 * cs, r() * 0.5, r() * 0.6); placed.push([0, -4 * cs, 13 * cs]); }
    for (let i = 0; i < n; i++) {
      for (let tries = 0; tries < 14; tries++) {
        const a = r() * 6.2832, d = R * Math.sqrt(r()) * (0.25 + 0.75 * (i / n));
        const dx = Math.cos(a) * d, dz = Math.sin(a) * d, sz = 10 + r() * 5;
        if (placed.some((q) => Math.hypot(q[0] - dx, q[1] - dz) < q[2] + sz * 0.62)) continue;
        placed.push([dx, dz, sz * 0.62]);
        const yaw = base + (r() < 0.5 ? 0 : 1.5708) + (r() - 0.5) * 0.5;
        houses.push(p.x, p.z, dx, dz, yaw, 7 + r() * 3, 5 + r() * 2.6, sz, r(), r());
        break;
      }
    }
  }
  return { houses: new Float32Array(houses), churches: new Float32Array(churches) };
}

// ── instance patterns (tile-local), repeated over the ground ──
export function bladePattern(n, seed) {
  const r = rng(seed), a = new Float32Array(n * 8);
  const g = 1.32471795724474602596, a1 = 1 / g, a2 = 1 / (g * g);
  const jit = 1.7 / Math.sqrt(n);   // enough to break the lattice into a natural scatter
  for (let i = 0; i < n; i++) {
    let x = (0.5 + a1 * (i + 1)) % 1 + (r() - 0.5) * jit, y = (0.5 + a2 * (i + 1)) % 1 + (r() - 0.5) * jit;
    a[i * 8] = x - Math.floor(x); a[i * 8 + 1] = y - Math.floor(y);
    for (let k = 2; k < 8; k++) a[i * 8 + k] = r();
  }
  return a;
}
export function scatterPattern(n, seed) {
  const r = rng(seed), a = new Float32Array(n * 8);
  for (let i = 0; i < n; i++) { for (let k = 0; k < 6; k++) a[i * 8 + k] = r(); a[i * 8 + 6] = a[i * 8]; a[i * 8 + 7] = a[i * 8 + 1]; }
  return a;
}
// groups huddled round a centre (herds, flocks)
export function herdPattern(groups, per, spread, seed) {
  const r = rng(seed), a = new Float32Array(groups * per * 8);
  let o = 0;
  for (let g = 0; g < groups; g++) {
    const gx = 0.15 + r() * 0.7, gz = 0.15 + r() * 0.7;
    for (let i = 0; i < per; i++, o += 8) {
      const ang = r() * 6.2832, d = spread * Math.sqrt(r());
      a[o] = gx + Math.cos(ang) * d; a[o + 1] = gz + Math.sin(ang) * d; a[o + 2] = r(); a[o + 3] = r();
      a[o + 4] = r(); a[o + 5] = r(); a[o + 6] = gx; a[o + 7] = gz;
    }
  }
  return a;
}
// fence runs: chains of segments wandering in a gentle curve
export function fencePattern(runs, segs, tile, seed) {
  const r = rng(seed), a = new Float32Array(runs * segs * 8);
  let o = 0;
  for (let g = 0; g < runs; g++) {
    let x = 0.2 + r() * 0.6, z = 0.2 + r() * 0.6, h = r() * 6.2832;
    const gx = x, gz = z, bend = (r() - 0.5) * 0.12;
    for (let i = 0; i < segs; i++, o += 8) {
      a[o] = x; a[o + 1] = z; a[o + 2] = r() * 0.5; a[o + 3] = r() * 0.5; a[o + 4] = h; a[o + 5] = r(); a[o + 6] = gx; a[o + 7] = gz;
      x += (Math.cos(h) * FENCE_LEN) / tile; z += (Math.sin(h) * FENCE_LEN) / tile; h += bend + (r() < 0.08 ? 1.5708 : 0);
    }
  }
  return a;
}
