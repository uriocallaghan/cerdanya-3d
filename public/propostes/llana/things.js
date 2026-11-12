// Llana — everything that is sewn or set on top of the slab: fir cones, round trees, felt houses and
// churches, pompom sheep, cows, cotton clouds and the yarn river. Tiny hand-built meshes, instanced.
import { rng, clamp } from './gl.js';

// ---- mesh building ------------------------------------------------------------------------------------
class Mesh {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.uv = []; this.idx = []; }
  v(p, n, c, fur = 0, u = 0, v = -1) { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.col.push(c[0] * 255, c[1] * 255, c[2] * 255, fur * 255); this.uv.push(u, v); return this.pos.length / 3 - 1; }
  quad(a, b, c, d, n, col, uvs) { const i = this.v(a, n, col, 0, ...(uvs ? uvs[0] : [0, -1])); this.v(b, n, col, 0, ...(uvs ? uvs[1] : [0, -1])); this.v(c, n, col, 0, ...(uvs ? uvs[2] : [0, -1])); this.v(d, n, col, 0, ...(uvs ? uvs[3] : [0, -1])); this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3); }
  tri(a, b, c, n, col) { const i = this.v(a, n, col); this.v(b, n, col); this.v(c, n, col); this.idx.push(i, i + 1, i + 2); }
  box(cx, cy, cz, sx, sy, sz, col, top = true) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], col);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], col);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], col);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], col);
    if (top) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], col);
  }
  sphere(c, r, sub, colFn, fur = 0) {
    const s = ICO[sub], base = this.pos.length / 3;
    for (let i = 0; i < s.v.length; i += 3) {
      const n = [s.v[i], s.v[i + 1], s.v[i + 2]], p = [c[0] + n[0] * r[0], c[1] + n[1] * r[1], c[2] + n[2] * r[2]];
      const nn = [n[0] / r[0], n[1] / r[1], n[2] / r[2]], l = Math.hypot(...nn);
      this.v(p, [nn[0] / l, nn[1] / l, nn[2] / l], typeof colFn === 'function' ? colFn(n) : colFn, fur);
    }
    for (const i of s.i) this.idx.push(base + i);
  }
  cone(y0, r0, y1, sides, c0, c1, fur) {
    const hgt = y1 - y0, base = this.pos.length / 3;
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * 6.2832, am = ((k + 0.5) / sides) * 6.2832, l = Math.hypot(hgt, r0);
      this.v([Math.cos(a) * r0, y0, Math.sin(a) * r0], [(Math.cos(a) * hgt) / l, r0 / l, (Math.sin(a) * hgt) / l], c0, fur);
      this.v([0, y1, 0], [(Math.cos(am) * hgt) / l, r0 / l, (Math.sin(am) * hgt) / l], c1, fur);
    }
    for (let k = 0; k < sides; k++) this.idx.push(base + k * 2, base + k * 2 + 1, base + k * 2 + 2);
  }
}
function icosphere(sub) {
  const t = (1 + Math.sqrt(5)) / 2;
  let v = [-1, t, 0, 1, t, 0, -1, -t, 0, 1, -t, 0, 0, -1, t, 0, 1, t, 0, -1, -t, 0, 1, -t, t, 0, -1, t, 0, 1, -t, 0, -1, -t, 0, 1];
  let f = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
  const norm = () => { for (let i = 0; i < v.length; i += 3) { const l = Math.hypot(v[i], v[i + 1], v[i + 2]); v[i] /= l; v[i + 1] /= l; v[i + 2] /= l; } };
  norm();
  for (let s = 0; s < sub; s++) {
    const cache = new Map(), nf = [];
    const mid = (a, b) => { const k = a < b ? a * 65536 + b : b * 65536 + a; let m = cache.get(k); if (m === undefined) { m = v.length / 3; v.push((v[a * 3] + v[b * 3]) / 2, (v[a * 3 + 1] + v[b * 3 + 1]) / 2, (v[a * 3 + 2] + v[b * 3 + 2]) / 2); cache.set(k, m); } return m; };
    for (let i = 0; i < f.length; i += 3) { const a = f[i], b = f[i + 1], c = f[i + 2], ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); nf.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca); }
    f = nf; norm();
  }
  return { v, i: f };
}
const ICO = [icosphere(0), icosphere(1), icosphere(2)];

const hex = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const WALLC = hex(0xf5ead2), ROOF = hex(0xd0553c), ROOF_D = hex(0xb9462f), DOOR = hex(0x8a5236), GLASS = hex(0x6d86ad), DARK = hex(0x3d3644), WOOL = hex(0xfdf8ec);

function firMesh() {
  const m = new Mesh();
  m.cone(0.05, 0.42, 0.72, 9, hex(0x1f5546), hex(0x34775a), 1);
  m.cone(0.4, 0.3, 1.0, 9, hex(0x26614f), hex(0x44906a), 1);
  return m;
}
function roundTreeMesh() {
  const m = new Mesh();
  m.box(0, 0.14, 0, 0.09, 0.3, 0.09, hex(0x8a5a3c), false);
  m.sphere([0, 0.5, 0], [0.33, 0.31, 0.33], 1, (n) => (n[1] > 0.1 ? hex(0x9fd05a) : hex(0x84c052)), 1);
  return m;
}
function gableHouse(m, cx, cz, w, d, h, rh, wall = WALLC, door = true) {
  const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, ov = 0.07, top = h + rh;
  m.quad([x0, 0, z1], [x1, 0, z1], [x1, h, z1], [x0, h, z1], [0, 0, 1], wall);
  m.quad([x1, 0, z0], [x0, 0, z0], [x0, h, z0], [x1, h, z0], [0, 0, -1], wall);
  for (const [x, nx] of [[x1, 1], [x0, -1]]) {      // gable ends
    m.quad([x, 0, z1], [x, 0, z0], [x, h, z0], [x, h, z1], [nx, 0, 0], wall);
    m.tri([x, h, z1], [x, h, z0], [x, top, cz], [nx, 0, 0], wall);
  }
  const l = Math.hypot(rh, d / 2 + ov), ny = (d / 2 + ov) / l, nz = rh / l, e = h - (rh * ov) / (d / 2), U = 0.72;
  m.quad([x0 - ov, e, z1 + ov], [x1 + ov, e, z1 + ov], [x1 + ov, top + 0.01, cz], [x0 - ov, top + 0.01, cz], [0, ny, nz], ROOF, [[(x0 - ov) * U, 0], [(x1 + ov) * U, 0], [(x1 + ov) * U, 1], [(x0 - ov) * U, 1]]);
  m.quad([x1 + ov, e, z0 - ov], [x0 - ov, e, z0 - ov], [x0 - ov, top + 0.01, cz], [x1 + ov, top + 0.01, cz], [0, ny, -nz], ROOF_D, [[(x1 + ov) * U, 0], [(x0 - ov) * U, 0], [(x0 - ov) * U, 1], [(x1 + ov) * U, 1]]);
  if (door) {
    const z = z1 + 0.006;
    m.quad([cx - 0.09, 0, z], [cx + 0.09, 0, z], [cx + 0.09, h * 0.62, z], [cx - 0.09, h * 0.62, z], [0, 0, 1], DOOR);
    for (const wx of [cx - w * 0.3, cx + w * 0.3]) m.quad([wx - 0.07, h * 0.42, z], [wx + 0.07, h * 0.42, z], [wx + 0.07, h * 0.78, z], [wx - 0.07, h * 0.78, z], [0, 0, 1], GLASS);
  }
}
function houseMesh() { const m = new Mesh(); gableHouse(m, 0, 0, 1, 0.74, 0.52, 0.42); return m; }
function churchMesh() {
  const m = new Mesh(), stone = hex(0xefe0c6);
  gableHouse(m, 0.25, 0, 1.5, 0.84, 0.8, 0.5, stone);
  m.box(-0.78, 0.95, 0, 0.6, 1.9, 0.6, stone, false);
  const y = 1.9, t = 2.65, r = 0.37, x = -0.78, l = Math.hypot(0.75, r), a = 0.75 / l, b = r / l;
  m.tri([x - r, y, r], [x + r, y, r], [x, t, 0], [0, b, a], ROOF); m.tri([x + r, y, -r], [x - r, y, -r], [x, t, 0], [0, b, -a], ROOF_D);
  m.tri([x + r, y, r], [x + r, y, -r], [x, t, 0], [a, b, 0], ROOF); m.tri([x - r, y, -r], [x - r, y, r], [x, t, 0], [-a, b, 0], ROOF_D);
  m.quad([x - 0.09, 1.35, 0.306], [x + 0.09, 1.35, 0.306], [x + 0.09, 1.7, 0.306], [x - 0.09, 1.7, 0.306], [0, 0, 1], DARK);
  return m;
}
function sheepMesh() {
  const m = new Mesh();
  m.sphere([0, 1.12, 0], [1.2, 0.95, 0.98], 1, WOOL, 1);                 // the pompom
  m.sphere([-1.2, 1.25, 0], [0.26, 0.26, 0.26], 0, WOOL, 1);              // tail
  m.sphere([1.02, 1.95, 0], [0.34, 0.26, 0.34], 0, WOOL, 1);              // a tuft between the ears
  m.furIndices = m.idx.length;
  m.sphere([1.28, 1.42, 0], [0.56, 0.5, 0.44], 1, DARK);                  // head
  m.box(1.1, 1.72, 0.5, 0.2, 0.12, 0.34, DARK); m.box(1.1, 1.72, -0.5, 0.2, 0.12, 0.34, DARK);
  for (const [x, z] of [[0.62, 0.46], [0.62, -0.46], [-0.62, 0.46], [-0.62, -0.46]]) m.box(x, 0.3, z, 0.22, 0.62, 0.22, DARK, false);
  return m;
}
function cowMesh() {
  const m = new Mesh(), brown = hex(0xb9814f), cream = hex(0xf6ead2), dk = hex(0x6b4630);
  m.sphere([0, 1.3, 0], [1.5, 0.82, 0.72], 1, (n) => (Math.sin(n[0] * 5.0 + n[2] * 3.0) + n[1] * 0.8 > 0.75 ? cream : brown));
  m.sphere([1.62, 1.62, 0], [0.5, 0.44, 0.42], 1, (n) => (n[0] > 0.45 ? cream : brown));
  m.box(1.5, 2.02, 0.36, 0.1, 0.22, 0.1, cream); m.box(1.5, 2.02, -0.36, 0.1, 0.22, 0.1, cream);
  for (const [x, z] of [[0.9, 0.4], [0.9, -0.4], [-0.9, 0.4], [-0.9, -0.4]]) m.box(x, 0.4, z, 0.26, 0.85, 0.26, dk, false);
  return m;
}
function puffMesh() { const m = new Mesh(); m.sphere([0, 0, 0], [1, 0.86, 1], 2, [1, 1, 1], 1); return m; }
function knotMesh(col) { const m = new Mesh(); m.sphere([0, 0, 0], [1, 0.8, 1], 1, col); return m; }

/** A strand of two-ply yarn through `pts` ([x,y,z,radius]); u runs along it. */
function yarnMesh(strands) {
  const m = new Mesh(), blue = hex(0x4f8fe0), SIDES = 7;
  for (const pts of strands) {
    const base = m.pos.length / 3; let u = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      let sx = -tz, sz = tx; const sl = Math.hypot(sx, sz) || 1; sx /= sl; sz /= sl;       // side (horizontal)
      const ux = ty * sz - 0, uy = tz * sx - tx * sz, uz = -ty * sx;                         // up = t × side
      if (i) u += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1], p[2] - pts[i - 1][2]);
      for (let k = 0; k <= SIDES; k++) {
        const ang = (k / SIDES) * 6.2832, c = Math.cos(ang), s = Math.sin(ang), n = [sx * c + ux * s, uy * s, sz * c + uz * s];
        m.v([p[0] + n[0] * p[3], p[1] + n[1] * p[3], p[2] + n[2] * p[3]], n, blue, 1, u / (p[3] * 2.2), k / SIDES);
      }
      if (i) for (let k = 0; k < SIDES; k++) { const q = base + i * (SIDES + 1) + k, r = q - (SIDES + 1); m.idx.push(r, q, r + 1, r + 1, q, q + 1); }
    }
  }
  return m;
}
function ballMesh() {
  const m = new Mesh(), blue = hex(0x4f8fe0), s = ICO[2], ax = [0.5, 0.62, 0.6];
  for (let i = 0; i < s.v.length; i += 3) { const n = [s.v[i], s.v[i + 1], s.v[i + 2]]; m.v(n, n, blue, 1, (n[0] * ax[0] + n[1] * ax[1] + n[2] * ax[2]) * 5.5 + Math.sin(n[1] * 4) * 0.6, 0.13); }
  for (const i of s.i) m.idx.push(i);
  return m;
}

// ---- GPU side ---------------------------------------------------------------------------------------------
function group(gl, mesh, inst, opts) {
  const v = gl.createVertexArray(); gl.bindVertexArray(v);
  const buf = (loc, data, size, type = gl.FLOAT, norm = false, div = 0) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, 0, 0); if (div) gl.vertexAttribDivisor(loc, div); return b; };
  buf(0, new Float32Array(mesh.pos), 3); buf(1, new Float32Array(mesh.nor), 3); buf(2, new Uint8Array(mesh.col), 4, gl.UNSIGNED_BYTE, true); buf(3, new Float32Array(mesh.uv), 2);
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ib); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(inst), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 32, 0); gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 4, gl.FLOAT, false, 32, 16);
  const eb = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, eb); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(mesh.idx), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { v, n: mesh.idx.length, furN: mesh.furIndices ?? mesh.idx.length, count: inst.length / 8, kind: 0, fur: 0, fib: 1, size: 0, shells: 0, soft: 0, ...opts };
}

export function buildThings(gl, T) {
  const rnd = rng(1974), { set } = T, R = (a, b) => a + (b - a) * rnd();
  const inst = { fir: [], round: [], house: [], church: [], sheep: [], cow: [], puff: [], knotW: [], knotP: [], knotY: [] };
  const casters = [];                                    // [x, z, radius, height] of everything that throws a shadow on the wool
  const SHADOW = new Map();
  const put = (list, x, y, z, s, yaw, ph = rnd(), anim = 0, tint = rnd()) => { list.push(x, y, z, s, yaw, ph, anim, tint); const sh = SHADOW.get(list); if (sh) casters.push([x, z, sh[0] * s, sh[1] * s]); };

  SHADOW.set(inst.fir, [0.42, 1.0]).set(inst.round, [0.36, 0.8]).set(inst.house, [0.62, 0.9]).set(inst.church, [0.8, 1.8]).set(inst.sheep, [1.2, 2.0]).set(inst.cow, [1.4, 2.0]);
  // rivers → yarn, plus a coarse occupancy grid so nothing is planted on the thread
  const wet = new Set(), wkey = (x, z) => Math.round(x / 0.3) * 4096 + Math.round(z / 0.3);
  const strands = set.rivers.map((s) => s.map(([px, py, km2]) => { const [x, z] = T.px(px, py), r = clamp(0.07 + Math.sqrt(km2) * 0.004, 0.085, 0.17); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) wet.add(wkey(x + a * 0.3, z + b * 0.3)); return [x, T.height(x, z) + r * 0.75 + 0.05, z, r]; }));
  // the Segre leaves the slab at its lowest point: let the yarn run on, over the edge, across the mat, to its ball
  const main = strands[0], o = main[0], o1 = main[Math.min(6, main.length - 1)];
  let dx = o[0] - o1[0], dz = o[2] - o1[2]; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
  const tail = []; const rr = o[3];
  const matR = T.matR, steps = 46;
  let px = o[0], pz = o[2], py = o[1], ang = Math.atan2(dz, dx);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps; ang += Math.sin(t * 9.0) * 0.07 + 0.012; px += Math.cos(ang) * 0.75; pz += Math.sin(ang) * 0.75;
    const r = Math.hypot(px - T.matC[0], pz - T.matC[1]), rest = T.sdf(px, pz) > -0.2 ? T.height(px, pz) + rr * 0.75 : r < matR ? rr * 0.85 : T.tableY + rr * 0.85;
    py = Math.max(rest, py - 0.6);                       // it drapes over each edge
    tail.push([px, py, pz, rr]);
  }
  const ballAt = [px + Math.cos(ang) * 2.3, T.tableY + 2.55, pz + Math.sin(ang) * 2.3];
  strands[0] = [...tail.reverse(), ...main];

  // villages
  const towns = [], built = [];
  for (const p of [...set.places].sort((a, b) => b.p - a.p)) {
    const [x, z] = T.px(p.x, p.y); if (T.sdf(x, z) < 0.05) continue;
    towns.push([x, z, p.p]);
    const n = p.p >= 4 ? 8 : p.p === 3 ? 5 : p.p === 2 ? 3 : 1, seed = rnd() * 6.28;
    for (let k = 0; k < n; k++) {
      const big = k === 0 && p.p >= 3, r = k === 0 ? 0 : 0.52 * Math.sqrt(k + 0.4) + (p.p >= 3 ? 0.4 : 0), a = seed + k * 2.4;
      const hx = x + Math.cos(a) * r, hz = z + Math.sin(a) * r; if (T.sdf(hx, hz) < 0.1 || built.some((b) => Math.hypot(b[0] - hx, b[1] - hz) < (big ? 1.1 : 0.72))) continue;
      built.push([hx, hz, big ? 1.0 : 0.6]);
      put(big ? inst.church : inst.house, hx, T.height(hx, hz) + 0.16, hz, big ? 0.6 : R(0.46, 0.58), big ? 0.3 : Math.round(R(0, 4)) * 0.785 + R(-0.2, 0.2), rnd(), 0, R(0, 0.5));
    }
  }
  const nearTown = (x, z, d) => towns.some((t) => Math.hypot(t[0] - x, t[1] - z) < d + (t[2] >= 3 ? 0.6 : 0));

  // fir woods: one felt cone per jittered cell wherever the forest wool lies
  const S = 1.15, hx0 = -T.wKm / 2, hz0 = -T.hKm / 2;
  for (let z = hz0; z < -hz0; z += S) for (let x = hx0; x < -hx0; x += S) {
    const tx = x + rnd() * S, tz = z + rnd() * S, f = T.forest(tx, tz);
    if (f < 0.5 || rnd() > f * 0.72 || T.sdf(tx, tz) < 0.3 || wet.has(wkey(tx, tz)) || nearTown(tx, tz, 0.9)) continue;
    put(inst.fir, tx, T.height(tx, tz) + 0.1, tz, R(1.15, 1.9), rnd() * 6.28, rnd(), 0, 0);
  }
  // round trees: along the rivers of the plain, round the villages
  for (const s of set.rivers) for (const [qx, qy] of s) {
    if (rnd() > 0.2) continue;
    const [x0, z0] = T.px(qx, qy), a = rnd() * 6.28, d = R(0.45, 0.8), x = x0 + Math.cos(a) * d, z = z0 + Math.sin(a) * d;
    if (T.elev(x, z) > 1500 || T.forest(x, z) > 0.45 || T.sdf(x, z) < 0.3 || wet.has(wkey(x, z)) || nearTown(x, z, 0.7)) continue;
    put(inst.round, x, T.height(x, z) + 0.1, z, R(0.95, 1.45), rnd() * 6.28, rnd(), 0, R(0, 0.7));
  }
  for (const [tx, tz, p] of towns) for (let k = 0; k < (p >= 2 ? 3 : 1); k++) {
    const a = rnd() * 6.28, d = R(0.9, 1.3) + (p >= 3 ? 0.6 : 0), x = tx + Math.cos(a) * d, z = tz + Math.sin(a) * d;
    if (T.forest(x, z) > 0.45 || T.sdf(x, z) < 0.3 || wet.has(wkey(x, z)) || T.elev(x, z) > 1750) continue;
    put(inst.round, x, T.height(x, z) + 0.1, z, R(0.9, 1.35), rnd() * 6.28, rnd(), 0, R(0, 0.7));
  }

  // flocks on the high meadows, a few on the plain
  const nrm = [0, 0, 0], flocks = [];
  const open = (x, z, lo, hi) => { const e = T.elev(x, z); return T.sdf(x, z) > 0.7 && e > lo && e < hi && T.forest(x, z) < 0.22 && T.normal(x, z, nrm)[1] > 0.8 && !nearTown(x, z, 1.0) && !wet.has(wkey(x, z)); };
  const herd = (list, tries, max, lo, hi, gap, make) => {
    for (let t = 0, n = 0; t < tries && n < max; t++) {
      const x = R(hx0, -hx0), z = R(hz0, -hz0);
      if (!open(x, z, lo, hi) || flocks.some((f) => Math.hypot(f[0] - x, f[1] - z) < gap)) continue;
      flocks.push([x, z]); n++; make(x, z);
    }
  };
  const scatter = (list, x, z, n, spread, gap, size, anim) => {
    const head = rnd() * 6.28, placed = [];
    for (let k = 0, t = 0; k < n && t < n * 6; t++) {
      const a = rnd() * 6.28, d = Math.sqrt(rnd()) * spread, sx = x + Math.cos(a) * d, sz = z + Math.sin(a) * d * 0.7;
      if (T.forest(sx, sz) > 0.4 || T.sdf(sx, sz) < 0.35 || placed.some((p) => Math.hypot(p[0] - sx, p[1] - sz) < gap) || wet.has(wkey(sx, sz))) continue;
      placed.push([sx, sz]); k++;
      put(list, sx, T.height(sx, sz) + 0.17, sz, size * R(0.85, 1.12), head + R(-0.9, 0.9), rnd(), anim, 0);
    }
  };
  herd(inst.sheep, 5000, 40, 1500, 2330, 2.7, (x, z) => scatter(inst.sheep, x, z, Math.round(R(8, 16)), R(0.9, 1.5), 0.56, 0.215, 1));
  herd(inst.sheep, 2500, 7, 1000, 1400, 2.6, (x, z) => scatter(inst.sheep, x, z, Math.round(R(6, 11)), 1.1, 0.56, 0.215, 1));
  herd(inst.cow, 3000, 13, 1000, 1750, 2.3, (x, z) => scatter(inst.cow, x, z, Math.round(R(3, 6)), 1.1, 0.85, 0.28, 0));

  // french knots: flowers in the meadows
  for (let k = 0; k < 7000; k++) {
    const x = R(hx0, -hx0), z = R(hz0, -hz0), e = T.elev(x, z);
    if (T.sdf(x, z) < 0.3 || e > 2200 || T.forest(x, z) > 0.3 || T.plain(x, z) > 0.4) continue;
    put([inst.knotW, inst.knotP, inst.knotY][(rnd() * 3) | 0], x, T.height(x, z) + 0.33, z, R(0.06, 0.1), 0, 0, 0, 0);
  }

  // cotton clouds over the high ground
  const clouds = [], threads = [];
  const spots = [[-15, 9], [-1, 13.5], [14, 10], [19.5, -4], [6, -13.5], [-8, -9.5], [-20, 0], [10, -2]].map(([a, b]) => [a + T.matC[0], b + T.matC[1]]);
  spots.forEach(([cx, cz], ci) => {
    let top = 0; for (let a = 0; a < 12; a++) top = Math.max(top, T.ground(cx + Math.cos(a) * 2.5, cz + Math.sin(a) * 2.5));
    const y = top + R(5.5, 7.5), dir = R(-0.5, 0.5), ph = ci / spots.length + R(0, 0.1), n = 5 + ((rnd() * 3) | 0), size = R(0.85, 1.2);
    for (let k = 0; k < n; k++) {
      const t = (k - (n - 1) / 2) / ((n - 1) / 2), r = (1.75 - Math.abs(t) * 0.75) * size * R(0.85, 1.1), d = t * n * 0.62 * size;
      put(inst.puff, cx + Math.cos(dir) * d, y + (1 - Math.abs(t)) * 0.5 * size + r * 0.25, cz + Math.sin(dir) * d + R(-0.3, 0.3), r, rnd() * 6.28, ph, 2, ci);
    }
    for (let k = 0; k < 2; k++) put(inst.puff, cx + Math.cos(dir) * R(-1, 1), y + 1.25 * size, cz + Math.sin(dir) * R(-1, 1) + R(-0.3, 0.3), 1.25 * size, rnd() * 6.28, ph, 2, ci);
    clouds.push({ x: cx, y, z: cz, r: 2.2 + n * 0.42 * size, ph });
    for (const s of [-1, 1]) threads.push(cx + Math.cos(dir) * s * 1.2 * size, y + 1.4 * size, cz + Math.sin(dir) * s * 1.2 * size, ph);
  });

  const groups = [
    group(gl, firMesh(), inst.fir, { fur: 0.2, size: 1.4, shells: 4 }),
    group(gl, roundTreeMesh(), inst.round, { fur: 0.2, size: 1.2, shells: 4 }),
    group(gl, houseMesh(), inst.house, { size: 0.5 }),
    group(gl, churchMesh(), inst.church, { size: 0.6 }),
    group(gl, sheepMesh(), inst.sheep, { fur: 0.5, size: 0.4, shells: 6, soft: 0.34 }),
    group(gl, cowMesh(), inst.cow, { size: 0.28 }),
    group(gl, knotMesh(hex(0xfffdf5)), inst.knotW, {}), group(gl, knotMesh(hex(0xf79ab8)), inst.knotP, {}), group(gl, knotMesh(hex(0xffd84f)), inst.knotY, {}),
    group(gl, yarnMesh(strands), [0, 0, 0, 1, 0, 0, 0, 0], { kind: 1, fur: 0.035, fib: 1, shells: 4 }),
    group(gl, ballMesh(), [ballAt[0], ballAt[1], ballAt[2], 2.6, 0, 0, 0, 0], { kind: 1, fur: 0.03, fib: 1, shells: 4, fixed: true }),
    group(gl, puffMesh(), inst.puff, { kind: 2, fur: 0.42, fib: 0.5, shells: 9, soft: 0.5 }),
  ];
  // where something is sewn on, the wool underneath is needled flat
  const press = built.slice();
  for (const st of strands) for (const q of st) press.push([q[0], q[2], q[3] * 1.6]);
  const counts = Object.fromEntries(Object.entries(inst).map(([k, v]) => [k, v.length / 8]));
  return { groups, clouds, threads: new Float32Array(threads), counts, towns, press, casters };
}
