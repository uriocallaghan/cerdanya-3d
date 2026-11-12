// Low-poly geometry for «Planeta»: everything is generated here, nothing is loaded.
// Vertex layout (floats): position 3, normal 3, colour 3 + flap weight 1.

export function rng(seed) {
  let s = seed | 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

class Geo {
  constructor() { this.v = []; this.i = []; }
  vert(p, n, c, w = 0) { this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], w); return this.v.length / 10 - 1; }
  // flat-shaded polygon (fan), counter-clockwise seen from outside
  face(pts, c) {
    const [a, b, d] = pts, u = sub(b, a), w = sub(d, a), n = norm(cross(u, w));
    const i0 = pts.map((p) => this.vert(p, n, c));
    for (let k = 1; k < pts.length - 1; k++) this.i.push(i0[0], i0[k], i0[k + 1]);
  }
  box(cx, cy, cz, sx, sy, sz, c, top = c) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy, y1 = cy + sy, z0 = cz - sz / 2, z1 = cz + sz / 2;
    this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], c);
    this.face([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], c);
    this.face([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], c);
    this.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], c);
    this.face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], top);
  }
  // gabled roof over a rectangle, ridge along x
  gable(cx, y0, cz, sx, sz, rise, c, wall) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, z0 = cz - sz / 2, z1 = cz + sz / 2, y1 = y0 + rise;
    this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, cz], [x0, y1, cz]], c);
    this.face([[x1, y0, z0], [x0, y0, z0], [x0, y1, cz], [x1, y1, cz]], c);
    this.face([[x1, y0, z1], [x1, y0, z0], [x1, y1, cz]], wall);
    this.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, cz]], wall);
  }
  pyramid(cx, y0, cz, s, rise, c) {
    const a = [cx - s / 2, y0, cz + s / 2], b = [cx + s / 2, y0, cz + s / 2], d = [cx + s / 2, y0, cz - s / 2], e = [cx - s / 2, y0, cz - s / 2], t = [cx, y0 + rise, cz];
    this.face([a, b, t], c); this.face([b, d, t], c); this.face([d, e, t], c); this.face([e, a, t], c);
  }
  // smooth cone, open base
  cone(y0, r, y1, sides, c0, c1) {
    const tilt = r / (y1 - y0), base = [];
    for (let k = 0; k < sides; k++) { const a = (k / sides) * Math.PI * 2, n = norm([Math.cos(a), tilt, Math.sin(a)]); base.push(this.vert([Math.cos(a) * r, y0, Math.sin(a) * r], n, c0)); }
    const tip = this.vert([0, y1, 0], [0, 1, 0], c1);
    for (let k = 0; k < sides; k++) this.i.push(base[k], tip, base[(k + 1) % sides]);
  }
  // smooth ellipsoid from an icosphere; colour and flap weight may depend on the unit direction
  ball(c, r, level, col, w = 0) {
    const s = icosphere(level), map = [];
    for (let k = 0; k < s.p.length; k += 3) { const d = [s.p[k], s.p[k + 1], s.p[k + 2]];
      const n = norm([d[0] / r[0], d[1] / r[1], d[2] / r[2]]);
      map.push(this.vert([c[0] + d[0] * r[0], c[1] + d[1] * r[1], c[2] + d[2] * r[2]], n, typeof col === 'function' ? col(d) : col, w)); }
    for (const k of s.i) this.i.push(map[k]);
  }
  done() { return { v: new Float32Array(this.v), i: new Uint16Array(this.i) }; }
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

const icoCache = {};
export function icosphere(level) {
  if (icoCache[level]) return icoCache[level];
  const t = (1 + Math.sqrt(5)) / 2;
  let p = [-1, t, 0, 1, t, 0, -1, -t, 0, 1, -t, 0, 0, -1, t, 0, 1, t, 0, -1, -t, 0, 1, -t, t, 0, -1, t, 0, 1, -t, 0, -1, -t, 0, 1];
  let i = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
  for (let k = 0; k < p.length; k += 3) { const l = Math.hypot(p[k], p[k + 1], p[k + 2]); p[k] /= l; p[k + 1] /= l; p[k + 2] /= l; }
  for (let L = 0; L < level; L++) {
    const mid = new Map(), ni = [];
    const m = (a, b) => { const key = a < b ? a * 65536 + b : b * 65536 + a; let r = mid.get(key); if (r !== undefined) return r;
      const x = p[a * 3] + p[b * 3], y = p[a * 3 + 1] + p[b * 3 + 1], z = p[a * 3 + 2] + p[b * 3 + 2], l = Math.hypot(x, y, z);
      r = p.length / 3; p.push(x / l, y / l, z / l); mid.set(key, r); return r; };
    for (let k = 0; k < i.length; k += 3) { const a = i[k], b = i[k + 1], c = i[k + 2], ab = m(a, b), bc = m(b, c), ca = m(c, a); ni.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca); }
    i = ni;
  }
  return (icoCache[level] = { p, i });
}

// sizes are in km on the plane; storybook-chunky on purpose
const FOR = [0.184, 0.42, 0.31], FOR_L = [0.27, 0.53, 0.36], CREAM = [0.985, 0.94, 0.83], ROOF = [0.80, 0.33, 0.22], ROOF2 = [0.70, 0.27, 0.20];

export function fir() {
  const g = new Geo();
  g.cone(-0.04, 0.095, 0.21, 6, FOR, FOR_L);
  g.cone(0.10, 0.07, 0.32, 6, [0.21, 0.46, 0.33], [0.33, 0.60, 0.38]);
  return g.done();
}
export function roundTree() {
  const g = new Geo();
  g.box(0, -0.03, 0, 0.03, 0.12, 0.03, [0.50, 0.36, 0.26]);
  g.ball([0, 0.165, 0], [0.10, 0.095, 0.10], 1, (d) => (d[1] > 0.3 ? [0.56, 0.78, 0.37] : [0.40, 0.68, 0.36]));
  return g.done();
}
export function house() {
  const g = new Geo();
  g.box(0, -0.03, 0, 0.21, 0.13, 0.15, CREAM);
  g.gable(0, 0.10, 0, 0.235, 0.175, 0.085, ROOF, CREAM);
  g.box(0.055, 0.12, 0.03, 0.03, 0.075, 0.03, [0.93, 0.87, 0.76], ROOF2);
  return g.done();
}
export function church() {
  const g = new Geo(), STONE = [0.95, 0.90, 0.78];
  g.box(0.03, -0.03, 0, 0.27, 0.16, 0.16, STONE);
  g.gable(0.03, 0.13, 0, 0.29, 0.185, 0.10, ROOF, STONE);
  g.box(-0.15, -0.03, 0, 0.11, 0.40, 0.11, STONE);
  g.pyramid(-0.15, 0.37, 0, 0.135, 0.15, [0.42, 0.46, 0.64]);
  return g.done();
}
export function haystack() {
  const g = new Geo();
  g.ball([0, 0.035, 0], [0.065, 0.085, 0.065], 1, (d) => (d[1] > 0.5 ? [0.97, 0.84, 0.46] : [0.90, 0.72, 0.34]));
  return g.done();
}
export function sheep() {
  const g = new Geo(), W = [1, 0.985, 0.93], D = [0.27, 0.23, 0.30];
  g.ball([0, 0.065, 0], [0.075, 0.05, 0.05], 1, W);
  g.box(0.078, 0.06, 0, 0.04, 0.04, 0.036, D);
  g.box(0.035, 0, 0.02, 0.016, 0.04, 0.016, D); g.box(-0.035, 0, 0.02, 0.016, 0.04, 0.016, D);
  g.box(0.035, 0, -0.02, 0.016, 0.04, 0.016, D); g.box(-0.035, 0, -0.02, 0.016, 0.04, 0.016, D);
  return g.done();
}
export function cow() {
  const g = new Geo(), B = [0.62, 0.36, 0.22], W = [1, 0.97, 0.90];
  g.ball([0, 0.085, 0], [0.105, 0.055, 0.052], 1, (d) => (Math.sin(d[0] * 5 + d[2] * 3) > 0.25 ? W : B));
  g.box(0.115, 0.085, 0, 0.055, 0.05, 0.045, B);
  g.box(0.06, 0, 0.025, 0.02, 0.06, 0.02, B); g.box(-0.06, 0, 0.025, 0.02, 0.06, 0.02, B);
  g.box(0.06, 0, -0.025, 0.02, 0.06, 0.02, B); g.box(-0.06, 0, -0.025, 0.02, 0.06, 0.02, B);
  return g.done();
}

// unit sphere for cumulus puffs
export function puff(level = 2) { const g = new Geo(); g.ball([0, 0, 0], [1, 1, 1], level, [1, 1, 1]); return g.done(); }

export function moon() {
  const g = new Geo(), r = rng(7), craters = [];
  for (let k = 0; k < 9; k++) craters.push([norm([r() * 2 - 1, r() * 2 - 1, r() * 2 - 1]), 0.12 + r() * 0.2]);
  g.ball([0, 0, 0], [1, 1, 1], 3, (d) => { for (const [c, s] of craters) if (d[0] * c[0] + d[1] * c[1] + d[2] * c[2] > Math.cos(s)) return [0.90, 0.86, 0.76]; return [1, 0.97, 0.85]; });
  return g.done();
}
export function balloon() {
  const g = new Geo(), cols = [[0.90, 0.33, 0.24], [1, 0.95, 0.80], [0.97, 0.76, 0.27], [1, 0.95, 0.80]];
  const s = icosphere(3), map = [];
  for (let k = 0; k < s.p.length; k += 3) { const d = [s.p[k], s.p[k + 1], s.p[k + 2]];
    const taper = d[1] < 0 ? 1 + d[1] * 0.55 : 1, p = [d[0] * taper, d[1] * 1.15 + 1.6, d[2] * taper];
    const gore = Math.floor(((Math.atan2(d[2], d[0]) / (Math.PI * 2) + 1) % 1) * 12) % 4;
    map.push(g.vert(p, norm([d[0], d[1] * 0.8, d[2]]), d[1] < -0.86 ? [0.55, 0.36, 0.25] : cols[gore])); }
  for (const k of s.i) g.i.push(map[k]);
  g.box(0, -0.1, 0, 0.42, 0.34, 0.42, [0.62, 0.42, 0.26]);
  return g.done();
}
export function bird() {
  const g = new Geo(), c = [0.22, 0.25, 0.42], n = [0, 1, 0];
  const b0 = g.vert([0, 0, 0.5], n, c), b1 = g.vert([0, 0, -0.45], n, c), l = g.vert([-1, 0, -0.1], n, c, 1), r = g.vert([1, 0, -0.1], n, c, 1);
  const l2 = g.vert([-0.45, 0, 0.25], n, c, 0.45), r2 = g.vert([0.45, 0, 0.25], n, c, 0.45);
  g.i.push(b0, b1, l2, l2, b1, l, b0, r2, b1, r2, r, b1);
  return g.done();
}

// the sea of cloud that covers the rest of the little planet: a sphere with cauliflower bumps
export function cloudSea(level = 5) {
  const s = icosphere(level), n = s.p.length / 3, r = rng(99), tone = new Float32Array(n), P = new Float32Array(n * 3), Nn = new Float32Array(n * 3);
  const mk = (count) => { const a = []; for (let k = 0; k < count; k++) a.push(norm([r() * 2 - 1, r() * 2 - 1, r() * 2 - 1])); return a; };
  const big = mk(150), small = mk(900);
  // spatial buckets so the nearest-feature search stays cheap
  const bucket = (list, res) => { const m = new Map(); for (const f of list) { const key = Math.floor((f[0] + 1) * res) * 10000 + Math.floor((f[1] + 1) * res) * 100 + Math.floor((f[2] + 1) * res); if (!m.has(key)) m.set(key, []); m.get(key).push(f); } return m; };
  const near = (m, res, x, y, z) => { let best = 9; const bx = Math.floor((x + 1) * res), by = Math.floor((y + 1) * res), bz = Math.floor((z + 1) * res);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const l = m.get((bx + i) * 10000 + (by + j) * 100 + bz + k); if (!l) continue;
      for (const f of l) { const d = (f[0] - x) ** 2 + (f[1] - y) ** 2 + (f[2] - z) ** 2; if (d < best) best = d; } }
    return Math.sqrt(best); };
  const mb = bucket(big, 2.5), ms = bucket(small, 6);
  for (let k = 0; k < n; k++) { const x = s.p[k * 3], y = s.p[k * 3 + 1], z = s.p[k * 3 + 2];
    const a = Math.max(0, 1 - (near(mb, 2.5, x, y, z) / 0.3) ** 2), b = Math.max(0, 1 - (near(ms, 6, x, y, z) / 0.12) ** 2);
    const rad = 0.972 + 0.03 * Math.sqrt(a) + 0.011 * Math.sqrt(b);
    P[k * 3] = x * rad; P[k * 3 + 1] = y * rad; P[k * 3 + 2] = z * rad; tone[k] = Math.min(1, Math.sqrt(a) * 1.5) * (0.75 + 0.25 * Math.min(1, Math.sqrt(b) * 2)); }
  for (let k = 0; k < s.i.length; k += 3) { const a = s.i[k] * 3, b = s.i[k + 1] * 3, c = s.i[k + 2] * 3;
    const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], w = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]], f = cross(u, w);
    for (const q of [a, b, c]) { Nn[q] += f[0]; Nn[q + 1] += f[1]; Nn[q + 2] += f[2]; } }
  const v = new Float32Array(n * 10);
  for (let k = 0; k < n; k++) { const l = Math.hypot(Nn[k * 3], Nn[k * 3 + 1], Nn[k * 3 + 2]) || 1;
    v.set([P[k * 3], P[k * 3 + 1], P[k * 3 + 2], Nn[k * 3] / l, Nn[k * 3 + 1] / l, Nn[k * 3 + 2] / l, 0.76 + 0.24 * tone[k], 0.82 + 0.18 * tone[k], 0.97 + 0.03 * tone[k], 0], k * 10); }
  return { v, i: new Uint16Array(s.i) };
}

// tileable brush noise, 256²: R,G smooth blotches · B dabs · A long brush streaks
export function noiseTexture(size = 256) {
  const r = rng(4242), out = new Uint8Array(size * size * 4);
  const layer = (px, py, oct, seedGain = 0.5) => {
    const acc = new Float32Array(size * size); let amp = 1, tot = 0;
    for (let o = 0; o < oct; o++) { const nx = px << o, ny = py << o, lat = new Float32Array(nx * ny); for (let k = 0; k < lat.length; k++) lat[k] = r();
      for (let y = 0; y < size; y++) { const fy = (y / size) * ny, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
        for (let x = 0; x < size; x++) { const fx = (x / size) * nx, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
          const a = lat[(y0 % ny) * nx + (x0 % nx)], b = lat[(y0 % ny) * nx + ((x0 + 1) % nx)], c = lat[((y0 + 1) % ny) * nx + (x0 % nx)], d = lat[((y0 + 1) % ny) * nx + ((x0 + 1) % nx)];
          acc[y * size + x] += amp * ((a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy); } }
      tot += amp; amp *= seedGain; }
    // stretch to the full range so thresholds in the shader land where expected
    let mn = 1e9, mx = -1e9; for (const v of acc) { if (v < mn) mn = v; if (v > mx) mx = v; }
    for (let k = 0; k < acc.length; k++) acc[k] = (acc[k] - mn) / (mx - mn);
    return acc;
  };
  const R = layer(4, 4, 4), G = layer(5, 5, 4), B = layer(14, 14, 2, 0.4), A = layer(40, 5, 2, 0.5);
  for (let k = 0; k < size * size; k++) { out[k * 4] = R[k] * 255; out[k * 4 + 1] = G[k] * 255; out[k * 4 + 2] = B[k] * 255; out[k * 4 + 3] = A[k] * 255; }
  return out;
}
