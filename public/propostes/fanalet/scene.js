// Geometry of the attic room, its furniture and the lantern. Pure data, built once.
// Vertex layout: position(3) normal(3) uv(2) material(1).

export const ROOM = { x0: -2.6, x1: 2.6, z0: -3.0, z1: 3.0, h: 2.7 };
export const WIN = { z: -3.0, depth: 0.42, x0: -1.62, x1: -0.66, y0: 1.02, y1: 1.94, mx: -1.14, my: 1.48 };
export const LANT = { x: 0, y: 1.62, z: 0, r: 0.22, h: 0.55 };

// materials
export const M = {
  PLASTER: 0, FLOOR: 1, CEIL: 2, DARKWOOD: 3, WOOD: 4, QUILT: 5, LINEN: 6, CAT: 7, SKY: 8,
  CLAY: 9, BOOK: 10, IRON: 11, RUG_UNUSED: 12, WOOL: 13,
  PAPER: 20, LWOOD: 21, LBOTTOM: 22, TASSEL: 23, CAP: 24,
};

export class MeshBuilder {
  constructor() { this.v = []; this.rot = 0; this.off = [0, 0, 0]; }
  at(off, rot = 0) { this.off = off; this.rot = rot; return this; }
  reset() { this.off = [0, 0, 0]; this.rot = 0; return this; }
  _p(p) {
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    return [p[0] * c + p[2] * s + this.off[0], p[1] + this.off[1], -p[0] * s + p[2] * c + this.off[2]];
  }
  _n(n) { const c = Math.cos(this.rot), s = Math.sin(this.rot); return [n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c]; }
  vert(p, n, uv, m) { const P = this._p(p), N = this._n(n); this.v.push(P[0], P[1], P[2], N[0], N[1], N[2], uv[0], uv[1], m); }
  // quad p0..p3 counter-clockwise seen from the normal side
  quad(p0, p1, p2, p3, n, m, uvs) {
    uvs = uvs || [[0, 0], [1, 0], [1, 1], [0, 1]];
    this.vert(p0, n, uvs[0], m); this.vert(p1, n, uvs[1], m); this.vert(p2, n, uvs[2], m);
    this.vert(p0, n, uvs[0], m); this.vert(p2, n, uvs[2], m); this.vert(p3, n, uvs[3], m);
  }
  // axis-aligned (in local frame) box with outward normals; uv in metres
  box(a, b, m, skip = '') {
    const [x0, y0, z0] = a, [x1, y1, z1] = b;
    if (!skip.includes('px')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], m, [[z1, y0], [z0, y0], [z0, y1], [z1, y1]]);
    if (!skip.includes('nx')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], m, [[z0, y0], [z1, y0], [z1, y1], [z0, y1]]);
    if (!skip.includes('py')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], m, [[x0, z1], [x1, z1], [x1, z0], [x0, z0]]);
    if (!skip.includes('ny')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], m, [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]);
    if (!skip.includes('pz')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], m, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
    if (!skip.includes('nz')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], m, [[x1, y0], [x0, y0], [x0, y1], [x1, y1]]);
  }
  // ellipsoid; uv = (longitude 0..1, latitude 0..1)
  ellipsoid(c, r, m, nu = 18, nv = 12, squash = null) {
    const P = (i, j) => {
      const u = (i / nu) * Math.PI * 2, v = (j / nv) * Math.PI;
      let n = [Math.sin(v) * Math.cos(u), Math.cos(v), Math.sin(v) * Math.sin(u)];
      let p = [c[0] + n[0] * r[0], c[1] + n[1] * r[1], c[2] + n[2] * r[2]];
      if (squash) p = squash(p, n);
      const nn = [n[0] / r[0], n[1] / r[1], n[2] / r[2]], l = Math.hypot(...nn);
      return [p, [nn[0] / l, nn[1] / l, nn[2] / l], [i / nu, j / nv]];
    };
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const a = P(i, j), b = P(i + 1, j), d = P(i + 1, j + 1), e = P(i, j + 1);
      this.vert(a[0], a[1], a[2], m); this.vert(d[0], d[1], d[2], m); this.vert(b[0], b[1], b[2], m);
      this.vert(a[0], a[1], a[2], m); this.vert(e[0], e[1], e[2], m); this.vert(d[0], d[1], d[2], m);
    }
  }
  // vertical cylinder (frustum) from y0 to y1, radii r0 r1
  cyl(c, r0, r1, y0, y1, m, seg = 24, caps = true, uvScale = 1) {
    const sl = (r0 - r1) / (y1 - y0);
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const p = (a, r, y) => [c[0] + Math.sin(a) * r, y, c[2] - Math.cos(a) * r];
      const n = (a) => { const l = Math.hypot(1, sl); return [Math.sin(a) / l, sl / l, -Math.cos(a) / l]; };
      const u0 = (i / seg) * uvScale, u1 = ((i + 1) / seg) * uvScale;
      this.vert(p(a0, r0, y0), n(a0), [u0, 0], m); this.vert(p(a1, r1, y1), n(a1), [u1, 1], m); this.vert(p(a1, r0, y0), n(a1), [u1, 0], m);
      this.vert(p(a0, r0, y0), n(a0), [u0, 0], m); this.vert(p(a0, r1, y1), n(a0), [u0, 1], m); this.vert(p(a1, r1, y1), n(a1), [u1, 1], m);
      if (caps) {
        this.vert([c[0], y1, c[2]], [0, 1, 0], [0.5, 0.5], m); this.vert(p(a1, r1, y1), [0, 1, 0], [0, 0], m); this.vert(p(a0, r1, y1), [0, 1, 0], [0, 0], m);
        this.vert([c[0], y0, c[2]], [0, -1, 0], [0.5, 0.5], m); this.vert(p(a0, r0, y0), [0, -1, 0], [0, 0], m); this.vert(p(a1, r0, y0), [0, -1, 0], [0, 0], m);
      }
    }
  }
  // generic tube along a polyline of points (for the cat's tail, the cord)
  tube(pts, rad, m, seg = 8) {
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1];
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d); d[0] /= l; d[1] /= l; d[2] /= l;
      let t = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      let u = [d[1] * t[2] - d[2] * t[1], d[2] * t[0] - d[0] * t[2], d[0] * t[1] - d[1] * t[0]]; const ul = Math.hypot(...u); u = u.map((x) => x / ul);
      const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
      const ra = typeof rad === 'function' ? rad(k / (pts.length - 1)) : rad, rb = typeof rad === 'function' ? rad((k + 1) / (pts.length - 1)) : rad;
      for (let i = 0; i < seg; i++) {
        const q0 = (i / seg) * Math.PI * 2, q1 = ((i + 1) / seg) * Math.PI * 2;
        const N = (q) => [u[0] * Math.cos(q) + w[0] * Math.sin(q), u[1] * Math.cos(q) + w[1] * Math.sin(q), u[2] * Math.cos(q) + w[2] * Math.sin(q)];
        const n0 = N(q0), n1 = N(q1);
        const P = (o, n, r) => [o[0] + n[0] * r, o[1] + n[1] * r, o[2] + n[2] * r];
        const uv = [k / pts.length, i / seg];
        this.vert(P(a, n0, ra), n0, uv, m); this.vert(P(b, n1, rb), n1, uv, m); this.vert(P(a, n1, ra), n1, uv, m);
        this.vert(P(a, n0, ra), n0, uv, m); this.vert(P(b, n0, rb), n0, uv, m); this.vert(P(b, n1, rb), n1, uv, m);
      }
    }
  }
  heightfield(x0, x1, z0, z1, nx, nz, fy, m) {
    const H = (x, z) => fy(x, z);
    const pt = (i, j) => { const x = x0 + ((x1 - x0) * i) / nx, z = z0 + ((z1 - z0) * j) / nz; return [x, H(x, z), z]; };
    const nrm = (x, z) => { const e = 0.01; const dx = (H(x + e, z) - H(x - e, z)) / (2 * e), dz = (H(x, z + e) - H(x, z - e)) / (2 * e); const l = Math.hypot(dx, 1, dz); return [-dx / l, 1 / l, -dz / l]; };
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1);
      const V = (p) => this.vert(p, nrm(p[0], p[2]), [p[0], p[2]], m);
      V(a); V(d); V(c); V(a); V(c); V(b);
    }
  }
}

// ------------- the static room (walls do not cast; furniture does) -------------
export function buildRoom() {
  const walls = new MeshBuilder(), cast = new MeshBuilder();
  const { x0, x1, z0, z1, h } = ROOM;
  // floor & ceiling (inward normals), uv = world xz
  walls.quad([x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0], [0, 1, 0], M.FLOOR, [[x0, z1], [x1, z1], [x1, z0], [x0, z0]]);
  walls.quad([x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1], [0, -1, 0], M.CEIL, [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]);
  // south (z1), east (x1), west (x0)
  walls.quad([x1, 0, z1], [x0, 0, z1], [x0, h, z1], [x1, h, z1], [0, 0, -1], M.PLASTER, [[x1, 0], [x0, 0], [x0, h], [x1, h]]);
  walls.quad([x1, 0, z0], [x1, 0, z1], [x1, h, z1], [x1, h, z0], [-1, 0, 0], M.PLASTER, [[z0, 0], [z1, 0], [z1, h], [z0, h]]);
  walls.quad([x0, 0, z1], [x0, 0, z0], [x0, h, z0], [x0, h, z1], [1, 0, 0], M.PLASTER, [[z1, 0], [z0, 0], [z0, h], [z1, h]]);
  // north wall (z0) with the window opening
  const W = WIN, wq = (xa, xb, ya, yb) => walls.quad([xa, ya, z0], [xb, ya, z0], [xb, yb, z0], [xa, yb, z0], [0, 0, 1], M.PLASTER, [[xa, ya], [xb, ya], [xb, yb], [xa, yb]]);
  wq(x0, x1, 0, W.y0); wq(x0, x1, W.y1, h); wq(x0, W.x0, W.y0, W.y1); wq(W.x1, x1, W.y0, W.y1);
  // window reveal (deep stone wall), sill and lintel
  const zd = z0 - W.depth;
  walls.quad([W.x0, W.y0, z0], [W.x1, W.y0, z0], [W.x1, W.y0, zd], [W.x0, W.y0, zd], [0, 1, 0], M.WOOD, [[W.x0, z0], [W.x1, z0], [W.x1, zd], [W.x0, zd]]);
  walls.quad([W.x0, W.y1, zd], [W.x1, W.y1, zd], [W.x1, W.y1, z0], [W.x0, W.y1, z0], [0, -1, 0], M.PLASTER);
  walls.quad([W.x0, W.y0, z0], [W.x0, W.y0, zd], [W.x0, W.y1, zd], [W.x0, W.y1, z0], [1, 0, 0], M.PLASTER, [[z0, W.y0], [zd, W.y0], [zd, W.y1], [z0, W.y1]]);
  walls.quad([W.x1, W.y0, zd], [W.x1, W.y0, z0], [W.x1, W.y1, z0], [W.x1, W.y1, zd], [-1, 0, 0], M.PLASTER, [[zd, W.y0], [z0, W.y0], [z0, W.y1], [zd, W.y1]]);
  // the night outside (emissive), behind the window
  const zs = zd - 0.6;
  walls.quad([W.x0 - 1.4, W.y0 - 0.9, zs], [W.x1 + 1.4, W.y0 - 0.9, zs], [W.x1 + 1.4, W.y1 + 0.9, zs], [W.x0 - 1.4, W.y1 + 0.9, zs], [0, 0, 1], M.SKY);
  // window frame & mullions (casement), near the outer face
  const fz0 = zd + 0.02, fz1 = zd + 0.09, fw = 0.05;
  walls.box([W.x0, W.y0, fz0], [W.x1, W.y0 + fw, fz1], M.WOOD);
  walls.box([W.x0, W.y1 - fw, fz0], [W.x1, W.y1, fz1], M.WOOD);
  walls.box([W.x0, W.y0, fz0], [W.x0 + fw, W.y1, fz1], M.WOOD);
  walls.box([W.x1 - fw, W.y0, fz0], [W.x1, W.y1, fz1], M.WOOD);
  walls.box([W.mx - 0.022, W.y0, fz0], [W.mx + 0.022, W.y1, fz1], M.WOOD);
  walls.box([W.x0, W.my - 0.02, fz0], [W.x1, W.my + 0.02, fz1], M.WOOD);
  // a clay jug on the sill
  walls.cyl([W.x1 - 0.2, 0, z0 - 0.17], 0.06, 0.045, W.y0, W.y0 + 0.16, M.CLAY, 14);
  // skirting boards
  cast.box([x0, 0, z0], [x1, 0.1, z0 + 0.025], M.DARKWOOD);
  cast.box([x0, 0, z1 - 0.025], [x1, 0.1, z1], M.DARKWOOD);
  cast.box([x1 - 0.025, 0, z0], [x1, 0.1, z1], M.DARKWOOD);
  cast.box([x0, 0, z0], [x0 + 0.025, 0.1, z1], M.DARKWOOD);
  // ceiling beams across the room, and a ridge purlin along it
  for (const bz of [-1.9, 0, 1.9]) cast.box([x0, h - 0.24, bz - 0.1], [x1, h, bz + 0.1], M.DARKWOOD);
  cast.box([-0.09, h - 0.18, z0], [0.09, h - 0.0, z1], M.DARKWOOD, '');
  // corner posts
  for (const [px, pz] of [[x0, z0], [x1, z0], [x1, z1]]) {
    const sx = px < 0 ? 1 : -1, sz = pz < 0 ? 1 : -1;
    cast.box([Math.min(px, px + sx * 0.16), 0, Math.min(pz, pz + sz * 0.16)], [Math.max(px, px + sx * 0.16), h, Math.max(pz, pz + sz * 0.16)], M.DARKWOOD);
  }

  // ---- the bed you are lying in (head against the south wall) ----
  const bx0 = -1.85, bx1 = -0.72, bz0 = 0.95, bz1 = 2.98;
  cast.box([bx0 - 0.06, 0, bz0 - 0.07], [bx1 + 0.06, 0.38, bz1], M.WOOD);              // base
  cast.box([bx0 - 0.08, 0, bz0 - 0.09], [bx1 + 0.08, 0.6, bz0 - 0.02], M.WOOD);       // footboard
  cast.box([bx0 - 0.1, 0.6, bz0 - 0.11], [bx1 + 0.1, 0.65, bz0], M.DARKWOOD);           // footboard cap
  for (const px of [bx0 - 0.08, bx1 + 0.02]) cast.box([px, 0, bz0 - 0.11], [px + 0.06, 0.7, bz0 + 0.0], M.DARKWOOD); // posts
  cast.box([bx0 - 0.08, 0, bz1 - 0.06], [bx1 + 0.08, 1.25, bz1], M.WOOD);               // headboard
  cast.box([bx0, 0.38, bz0], [bx1, 0.52, bz1 - 0.06], M.LINEN);                          // mattress
  cast.ellipsoid([(bx0 + bx1) / 2, 0.62, bz1 - 0.3], [0.42, 0.11, 0.2], M.LINEN, 18, 10); // pillow
  // quilt: draped heightfield with the bumps of your feet
  const cx = (bx0 + bx1) / 2, hw = (bx1 - bx0) / 2;
  const quiltY = (x, z) => {
    const ax = Math.abs(x - cx) - hw;
    let y = 0.56 + 0.012 * Math.sin(x * 23 + z * 5) + 0.01 * Math.sin(z * 17 - x * 4);
    // legs and feet
    for (const lx of [cx - 0.16, cx + 0.12]) {
      const dx = (x - lx) / 0.13, k = Math.max(0, Math.min(1, (z - 1.25) / 0.9));
      y += 0.09 * Math.exp(-dx * dx) * (z > 1.15 ? Math.min(1, (z - 1.12) / 0.15) : 0) * (0.65 + 0.35 * k);
      const fz = (z - 1.25) / 0.12; y += 0.06 * Math.exp(-dx * dx * 1.4 - fz * fz);
    }
    if (ax > 0) y = Math.max(0.22, y - ax * ax * 12 - ax * 1.6);
    if (z < bz0 + 0.02) y = Math.max(0.3, y - (bz0 + 0.02 - z) * 6);
    return y;
  };
  cast.heightfield(bx0 - 0.17, bx1 + 0.17, bz0 + 0.0, bz1 - 0.5, 34, 56, quiltY, M.QUILT);
  // folded sheet edge near you
  cast.box([bx0 - 0.02, 0.5, bz1 - 0.62], [bx1 + 0.02, 0.6, bz1 - 0.5], M.LINEN);

  // ---- bedside stool with books and a clay cup ----
  cast.at([-2.25, 0, 2.25], 0.2);
  cast.box([-0.22, 0.42, -0.2], [0.22, 0.47, 0.2], M.WOOD);
  for (const [lx, lz] of [[-0.18, -0.16], [0.14, -0.16], [-0.18, 0.12], [0.14, 0.12]]) cast.box([lx, 0, lz], [lx + 0.04, 0.42, lz + 0.04], M.WOOD);
  cast.box([-0.15, 0.47, -0.1], [0.12, 0.51, 0.1], M.BOOK);
  cast.box([-0.13, 0.51, -0.09], [0.1, 0.545, 0.08], M.BOOK);
  cast.cyl([0.1, 0, 0.1], 0.04, 0.035, 0.47, 0.56, M.CLAY, 12);
  cast.reset();

  // ---- chair with a sleeping cat, in the north-east corner ----
  cast.at([1.55, 0, -1.85], -0.55);
  const sh = 0.46;
  cast.box([-0.24, sh - 0.045, -0.22], [0.24, sh, 0.24], M.WOOD);
  for (const [lx, lz] of [[-0.22, -0.2], [0.18, -0.2], [-0.22, 0.2], [0.18, 0.2]]) cast.box([lx, 0, lz], [lx + 0.04, sh - 0.04, lz + 0.04], M.WOOD);
  cast.box([-0.22, 0.12, -0.2], [0.22, 0.15, -0.17], M.WOOD);
  for (const lx of [-0.22, 0.18]) cast.box([lx, sh, -0.24], [lx + 0.04, 1.02, -0.2], M.WOOD);
  for (const yy of [0.62, 0.78, 0.94]) cast.box([-0.2, yy, -0.235], [0.2, yy + 0.06, -0.205], M.WOOD);
  // a folded woollen blanket on the seat
  cast.box([-0.21, sh, -0.17], [0.21, sh + 0.035, 0.21], M.WOOL);
  // the cat: curled loaf, head tucked, tail around
  const cy = sh + 0.035;
  cast.ellipsoid([0.0, cy + 0.085, 0.02], [0.19, 0.1, 0.15], M.CAT, 20, 12);
  cast.ellipsoid([0.13, cy + 0.075, 0.1], [0.085, 0.07, 0.08], M.CAT, 14, 10);        // head resting
  cast.ellipsoid([0.155, cy + 0.06, 0.165], [0.04, 0.032, 0.035], M.CAT, 10, 8);       // muzzle
  for (const ez of [0.05, 0.14]) cast.cyl([0.12, 0, ez], 0.028, 0.002, cy + 0.12, cy + 0.175, M.CAT, 6, false); // ears
  const tail = []; for (let i = 0; i <= 10; i++) { const a = -0.9 + i * 0.32; tail.push([Math.cos(a) * 0.19 - 0.02, cy + 0.03 + Math.sin(i * 0.4) * 0.01, Math.sin(a) * 0.15 + 0.07]); }
  cast.tube(tail, (t) => 0.034 - 0.012 * t, M.CAT, 8);
  cast.reset();

  // ---- a wooden chest against the north wall, a sheepskin on the floor ----
  cast.at([-1.15, 0, -2.72], 0);
  cast.box([-0.5, 0.05, -0.24], [0.5, 0.5, 0.24], M.WOOD);
  cast.box([-0.53, 0.5, -0.27], [0.53, 0.58, 0.27], M.DARKWOOD);
  cast.box([-0.53, 0, -0.27], [0.53, 0.06, 0.27], M.DARKWOOD);
  cast.box([-0.07, 0.36, 0.24], [0.07, 0.48, 0.265], M.IRON);
  cast.reset();
  // the cord the lantern hangs from (thin; does not need to cast)
  walls.box([-0.006, LANT.y + LANT.h / 2 + 0.16, -0.006], [0.006, h - 0.24, 0.006], M.IRON);
  return { walls: new Float32Array(walls.v), cast: new Float32Array(cast.v) };
}

// ------------- the lantern, in its own local frame (rotated in the shader) -------------
export function buildLantern() {
  const b = new MeshBuilder();
  const { r, h } = LANT, hh = h / 2;
  // paper drum (normals outward), uv.x = angle fraction
  b.cyl([0, 0, 0], r, r, -hh, hh, M.PAPER, 96, false);
  // bottom tissue disc
  for (let i = 0; i < 48; i++) {
    const a0 = (i / 48) * Math.PI * 2, a1 = ((i + 1) / 48) * Math.PI * 2;
    b.vert([0, -hh, 0], [0, -1, 0], [0, 0], M.LBOTTOM);
    b.vert([Math.sin(a0) * r, -hh, -Math.cos(a0) * r], [0, -1, 0], [0, 0], M.LBOTTOM);
    b.vert([Math.sin(a1) * r, -hh, -Math.cos(a1) * r], [0, -1, 0], [0, 0], M.LBOTTOM);
  }
  // rings
  b.cyl([0, 0, 0], r + 0.012, r + 0.012, hh - 0.005, hh + 0.03, M.LWOOD, 64, false);
  b.cyl([0, 0, 0], r + 0.012, r + 0.012, -hh - 0.03, -hh + 0.005, M.LWOOD, 64, false);
  b.cyl([0, 0, 0], r + 0.012, r - 0.01, hh + 0.03, hh + 0.03, M.LWOOD, 64, false);
  b.cyl([0, 0, 0], r - 0.01, r + 0.012, -hh - 0.03, -hh - 0.03, M.LWOOD, 64, false);
  // struts (six), aligned with the dark struts painted on the paper
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) / 6) * Math.PI * 2;
    b.at([Math.sin(a) * (r + 0.006), 0, -Math.cos(a) * (r + 0.006)], -a);
    b.box([-0.007, -hh - 0.03, -0.008], [0.007, hh + 0.03, 0.008], M.LWOOD);
    b.reset();
  }
  // a pierced cap (low cone) and a little finial
  b.cyl([0, 0, 0], r + 0.005, 0.05, hh + 0.03, hh + 0.12, M.CAP, 48, false);
  b.cyl([0, 0, 0], 0.05, 0.035, hh + 0.12, hh + 0.16, M.LWOOD, 16, true);
  // tassel under the lantern
  b.cyl([0, 0, 0], 0.004, 0.004, -hh - 0.08, -hh - 0.03, M.LWOOD, 6, false);
  b.ellipsoid([0, -hh - 0.09, 0], [0.016, 0.016, 0.016], M.LWOOD, 10, 8);
  b.ellipsoid([0, -hh - 0.115, 0], [0.013, 0.016, 0.013], M.TASSEL, 10, 8);
  // the fringe: many fine threads splaying a little
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2, r0 = 0.008, r1 = 0.02 + 0.004 * Math.sin(i * 2.3);
    b.tube([[Math.sin(a) * r0, -hh - 0.12, -Math.cos(a) * r0], [Math.sin(a) * r1, -hh - 0.2 - 0.008 * Math.cos(i * 1.7), -Math.cos(a) * r1]], 0.0035, M.TASSEL, 4);
  }
  return new Float32Array(b.v);
}
