// The small folded things that stand on the sheet or hang over it: firs, houses, churches, cows, sheep,
// paper boats, clouds and a sun. Each is a tiny flat-shaded model; the page draws them instanced.
import { rng } from './glu.js';
import { FIELD, MEADOW, FOREST } from './sheet.js';

const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

/** Triangle soup with one normal per face. 9 floats per vertex: position, normal, colour. */
class Soup {
  constructor() { this.d = []; }
  tri(a, b, c, col) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    for (const p of [a, b, c]) this.d.push(p[0], p[1], p[2], nx, ny, nz, col[0], col[1], col[2]);
    return this;
  }
  quad(a, b, c, d, col) { return this.tri(a, b, c, col).tri(a, c, d, col); }
  /** Pyramid: a ring of n points of radius r at height z0, turned by `turn`, closed to an apex. */
  cone(n, r, z0, z1, col, turn = 0, colB = col) {
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * 6.2832, b = turn + ((i + 1) / n) * 6.2832;
      this.tri([Math.cos(a) * r, Math.sin(a) * r, z0], [Math.cos(b) * r, Math.sin(b) * r, z0], [0, 0, z1], i % 2 ? colB : col);
    }
    return this;
  }
  /** Box walls (no top, no bottom) from z0 to z1. */
  walls(x0, y0, x1, y1, z0, z1, col) {
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], col);
    this.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], col);
    this.quad([x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], col);
    this.quad([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], col);
    return this;
  }
  /** Gable roof with its ridge along x, plus the two gable triangles. */
  gable(x0, y0, x1, y1, z0, z1, roof, wall, over = 0.07) {
    const ym = (y0 + y1) / 2;
    this.quad([x0 - over, y0 - over, z0 - over * 0.6], [x1 + over, y0 - over, z0 - over * 0.6], [x1 + over, ym, z1], [x0 - over, ym, z1], roof);
    this.quad([x1 + over, y1 + over, z0 - over * 0.6], [x0 - over, y1 + over, z0 - over * 0.6], [x0 - over, ym, z1], [x1 + over, ym, z1], roof);
    this.tri([x0, y0, z0], [x0, ym, z1 - 0.02], [x0, y1, z0], wall);
    this.tri([x1, y0, z0], [x1, y1, z0], [x1, ym, z1 - 0.02], wall);
    return this;
  }
  done() { return new Float32Array(this.d); }
}

const WALL = hex('#fff6e2'), WALL_B = hex('#f6e6c8'), ROOF = hex('#dc5a3e'), ROOF_B = hex('#c74a33'), STONE = hex('#efe2c6');

function fir() {
  const a = hex('#2f7653'), b = hex('#266647'), c = hex('#3b8a5c'), d = hex('#327a52');
  return new Soup()
    .cone(4, 0.5, 0.1, 1.05, a, 0.785, b)
    .cone(4, 0.36, 0.66, 1.7, c, 0.785, d)
    .done();
}

function house() {
  return new Soup().walls(-0.5, -0.36, 0.5, 0.36, 0, 0.46, WALL).gable(-0.5, -0.36, 0.5, 0.36, 0.46, 0.86, ROOF, WALL_B).done();
}

function church() {
  const s = new Soup();
  s.walls(-0.75, -0.34, 0.45, 0.34, 0, 0.6, WALL).gable(-0.75, -0.34, 0.45, 0.34, 0.6, 1.02, ROOF_B, WALL_B);
  s.walls(0.42, -0.26, 0.94, 0.26, 0, 1.5, STONE);
  // the spire: a tall folded pyramid
  const z = 1.5, o = 0.05;
  const c = [[0.42 - o, -0.26 - o, z], [0.94 + o, -0.26 - o, z], [0.94 + o, 0.26 + o, z], [0.42 - o, 0.26 + o, z]], top = [0.68, 0, 2.55];
  for (let i = 0; i < 4; i++) s.tri(c[i], c[(i + 1) % 4], top, i % 2 ? ROOF : ROOF_B);
  return s.done();
}

/** A folded animal: the paper bent over the back like a tent, legs cut from its lower edge, a wedge for the head. */
function beast(body, legs, head, len, tall, wide, headLen) {
  const s = new Soup(), b = -len / 2, f = len / 2, belly = tall * 0.45, lw = len * 0.2;
  for (const y of [wide, -wide]) {
    s.quad([b, 0, tall * 0.96], [f, 0, tall], [f, y, belly], [b, y, belly], body);
    s.quad([b, y, belly], [b + lw, y, belly], [b + lw * 0.8, y * 1.05, 0], [b + lw * 0.1, y * 1.05, 0], legs);
    s.quad([f - lw, y, belly], [f, y, belly], [f - lw * 0.1, y * 1.05, 0], [f - lw * 0.8, y * 1.05, 0], legs);
    s.tri([f, 0, tall], [f + headLen, 0, tall * 0.72], [f + headLen * 0.25, y * 0.7, tall * 0.58], head);
  }
  s.tri([b, 0, tall * 0.96], [b - len * 0.1, 0, tall * 0.5], [b, wide * 0.3, tall * 0.7], legs); // tail
  return s.done();
}
const cow = () => beast(hex('#c79a6b'), hex('#a97c52'), hex('#f1dfc0'), 1, 0.62, 0.2, 0.3);
const sheep = () => beast(hex('#fffaf0'), hex('#5a4c44'), hex('#4a3f3a'), 0.8, 0.52, 0.24, 0.22);

function boat() {
  const s = new Soup(), white = hex('#ffffff'), red = hex('#e2553d'), shade = hex('#f1ece0');
  const bow = [1, 0, 0.42], stern = [-1, 0, 0.42], k0 = [0.52, 0, 0], k1 = [-0.52, 0, 0], peak = [0, 0, 0.92];
  for (const y of [0.4, -0.4]) {
    const g = [0, y, 0.34];
    s.tri(bow, k0, g, red).tri(k0, k1, g, white).tri(k1, stern, g, red);
    s.tri([0.42, 0, 0.3], g, peak, shade).tri(g, [-0.42, 0, 0.3], peak, white);
  }
  return s.done();
}

function lake() {
  const s = new Soup(), a = hex('#5aa8e6'), b = hex('#6db6ee'), n = 9;
  const rad = Array.from({ length: n }, (_, i) => 1 + 0.16 * Math.sin(i * 2.3));
  for (let i = 0; i < n; i++) {
    const p = (i / n) * 6.2832, q = ((i + 1) / n) * 6.2832, rp = rad[i], rq = rad[(i + 1) % n];
    s.tri([0, 0, 0.03], [Math.cos(p) * rp, Math.sin(p) * rp * 0.72, 0], [Math.cos(q) * rq, Math.sin(q) * rq * 0.72, 0], i % 2 ? a : b);
  }
  return s.done();
}

/** A folded cumulus: an icosphere pushed out to the hull of a few overlapping lumps, with a flat base. */
function cloud(seed) {
  const r = rng(seed), t = (1 + Math.sqrt(5)) / 2;
  let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const norm = (p) => { const l = Math.hypot(...p); return [p[0] / l, p[1] / l, p[2] / l]; };
  V = V.map(norm);
  for (let pass = 0; pass < 2; pass++) { // two subdivisions: 320 facets
    const mid = new Map(), F2 = [];
    const m = (a, b) => { const k = a < b ? a * 4096 + b : b * 4096 + a; if (!mid.has(k)) { mid.set(k, V.length); V.push(norm([V[a][0] + V[b][0], V[a][1] + V[b][1], V[a][2] + V[b][2]])); } return mid.get(k); };
    for (const [a, b, c] of F) { const ab = m(a, b), bc = m(b, c), ca = m(c, a); F2.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
    F = F2;
  }
  // a row of puffs, a couple on top: wider than tall, like a fair-weather cumulus
  const lumps = [[-0.95, 0.1 * (r() - 0.5), 0.02, 0.62 + r() * 0.1], [-0.25, 0.2 * (r() - 0.5), 0.1, 0.8 + r() * 0.1], [0.55, 0.2 * (r() - 0.5), 0.05, 0.72 + r() * 0.1], [1.15, 0.1 * (r() - 0.5), 0, 0.5 + r() * 0.1]];
  lumps.push([-0.45 + r() * 0.3, 0.1, 0.62 + r() * 0.12, 0.56 + r() * 0.08], [0.35 + r() * 0.3, -0.1, 0.42 + r() * 0.12, 0.5 + r() * 0.08]);
  const P = V.map((d) => {
    let far = 0.35;
    for (const [cx, cy, cz, rad] of lumps) {
      const b = d[0] * cx + d[1] * cy * 1.0 + d[2] * cz, disc = b * b - (cx * cx + cy * cy + cz * cz - rad * rad);
      if (disc > 0) far = Math.max(far, b + Math.sqrt(disc));
    }
    far *= 0.95 + r() * 0.1;
    return [d[0] * far, d[1] * far * 0.8, Math.max(-0.22 - r() * 0.03, d[2] * far)];
  });
  const s = new Soup(), white = hex('#ffffff'), cool = hex('#f3f7ff');
  F.forEach(([a, b, c], i) => s.tri(P[a], P[b], P[c], i % 3 ? white : cool));
  return s.done();
}

/** A pleated paper sun standing in the x–z plane, facing -y. */
function sun() {
  const s = new Soup(), a = hex('#ffd84a'), b = hex('#ffc93a'), c = hex('#ffb42e'), n = 14;
  for (let i = 0; i < n; i++) {
    const p = (i / n) * 6.2832, q = ((i + 1) / n) * 6.2832, m = (p + q) / 2;
    const pt = (ang, rad, out) => [Math.cos(ang) * rad, -out, Math.sin(ang) * rad];
    s.tri([0, -0.2, 0], pt(p, 1, 0), pt(q, 1, 0), i % 2 ? a : b);
    s.tri(pt(p, 1.14, 0), pt(m, 1.14, 0.12), pt(m, 1.95, 0.02), c).tri(pt(m, 1.14, 0.12), pt(q, 1.14, 0), pt(m, 1.95, 0.02), a);
  }
  return s.done();
}

export const MODELS = { fir, house, church, cow, sheep, boat, lake, cloud1: () => cloud(3), cloud2: () => cloud(11), cloud3: () => cloud(29), sun };

/**
 * Decide where everything goes. Returns { name: Float32Array of instances (8 floats: x, y, z, size, cos, sin, seed, phase) }.
 */
export function place(sheet, places, extras, budget) {
  const r = rng(4242), out = { fir: [], house: [], church: [], cow: [], sheep: [], boat: [], lake: [], cloud1: [], cloud2: [], cloud3: [], sun: [] };
  const push = (list, x, y, z, size, turn = r() * 6.2832) => list.push(x, y, z, size, Math.cos(turn), Math.sin(turn), r(), r());
  const { tri, X, Y, Z, area, cls, forest, elev, gx, gy, nT } = sheet;
  const inFacet = (t, margin) => {
    for (let guard = 0; guard < 8; guard++) {
      let u = r(), v = r(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const w = 1 - u - v; if (Math.min(u, v, w) < margin) continue;
      const a = tri[t * 3], b = tri[t * 3 + 1], c = tri[t * 3 + 2];
      return [X[a] * w + X[b] * u + X[c] * v, Y[a] * w + Y[b] * u + Y[c] * v, Z[a] * w + Z[b] * u + Z[c] * v];
    }
    return null;
  };
  const nearVillage = (x, y, d) => places.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 < (d + 0.12 * p.priority) ** 2);

  // lake of Puigcerdà with its boats
  const [lx, ly] = sheet.toWorld(extras.lake.x, extras.lake.y);
  let lz = 0; for (let a = 0; a < 6.28; a += 0.5) lz = Math.max(lz, sheet.heightAt(lx + Math.cos(a) * 0.5, ly + Math.sin(a) * 0.36) ?? 0);
  lz = Math.max(lz, sheet.heightAt(lx, ly) ?? 0);
  push(out.lake, lx, ly, lz + 0.015, 0.62, 0.3);
  push(out.boat, lx - 0.2, ly + 0.08, lz + 0.03, 0.2, 0.5);
  push(out.boat, lx + 0.22, ly - 0.1, lz + 0.03, 0.17, 2.4);
  push(out.boat, lx + 0.12, ly + 0.2, lz + 0.03, 0.15, 4.1);
  const nearLake = (x, y) => (x - lx) ** 2 + (y - ly) ** 2 < 0.8 ** 2;

  // villages: a church for the bigger ones and a handful of houses that do not overlap
  for (const p of places) {
    const n = [0, 2, 4, 7, 11][p.priority], spots = [];
    if (p.priority >= 2) {
      const big = p.priority >= 3, z = sheet.heightAt(p.x, p.y);
      if (z !== null) { push(out.church, p.x, p.y, z - 0.015, big ? 0.36 + 0.05 * (p.priority - 3) : 0.25, r() * 6.28); spots.push([p.x, p.y]); }
    }
    for (let k = 0, guard = 0; k < n && guard < 200; guard++) {
      const a = r() * 6.2832, d = (0.2 + Math.sqrt(r()) * (0.24 + 0.095 * n));
      const x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d * 0.85;
      if (spots.some(([sx, sy]) => (sx - x) ** 2 + (sy - y) ** 2 < 0.33 ** 2) || nearLake(x, y)) continue;
      const z = sheet.heightAt(x, y); if (z === null) continue;
      spots.push([x, y]); k++;
      push(out.house, x, y, z - 0.02, 0.24 + r() * 0.08, Math.floor(r() * 4) * 0.785 + (r() - 0.5) * 0.3);
    }
  }

  // firs: sown facet by facet, as thick as the wood is
  for (let t = 0; t < nT; t++) {
    const wood = cls[t] === FOREST ? 0.45 + 0.55 * forest[t] : (cls[t] === MEADOW || cls[t] === FIELD) && forest[t] > 0.2 ? (forest[t] - 0.12) * 0.75 : 0;
    if (!wood) continue;
    const want = area[t] * wood * budget.firs, n = Math.floor(want) + (r() < want % 1 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const p = inFacet(t, 0.07); if (!p || nearVillage(p[0], p[1], 0.42) || nearLake(p[0], p[1])) continue;
      push(out.fir, p[0], p[1], p[2] - 0.02, 0.36 + r() * 0.2);
    }
  }

  // herds: cows on the low pastures, sheep higher up
  const herd = (list, ok, herds, size, scale) => {
    const good = []; let total = 0;
    for (let t = 0; t < nT; t++) if (ok(t)) { good.push(t); total += area[t]; }
    for (let h = 0; h < herds && good.length; h++) {
      let pick = r() * total, t = good[0];
      for (const g of good) { pick -= area[g]; if (pick <= 0) { t = g; break; } }
      const c = inFacet(t, 0.2); if (!c || nearVillage(c[0], c[1], 0.5) || nearLake(c[0], c[1])) continue;
      const heading = r() * 6.2832;
      for (let i = 0; i < size; i++) {
        const a = r() * 6.2832, d = 0.12 + Math.sqrt(r()) * 0.5, x = c[0] + Math.cos(a) * d, y = c[1] + Math.sin(a) * d;
        const f = sheet.facetAt(x, y); if (f < 0 || cls[f] === FOREST && forest[f] > 0.7) continue;
        push(list, x, y, sheet.heightAt(x, y, f) - 0.005, scale * (0.85 + r() * 0.3), heading + (r() - 0.5) * 1.6);
      }
    }
  };
  const slope = (t) => Math.hypot(gx[t], gy[t]) / sheet.exag;
  herd(out.cow, (t) => (cls[t] === FIELD || cls[t] === MEADOW) && elev[t] < 1750 && slope(t) < 0.22 && forest[t] < 0.3 && area[t] > 0.25, budget.herds, 5, 0.3);
  herd(out.sheep, (t) => cls[t] === MEADOW && elev[t] > 1650 && elev[t] < 2400 && slope(t) < 0.4 && forest[t] < 0.25 && area[t] > 0.25, budget.herds, 7, 0.24);

  // clouds and the sun, hung on threads around and above the valley
  // bearing from north (degrees), distance from the middle, height, size
  const sky = [
    ['cloud1', 38, 31, 11.5, 5.0], ['cloud2', 78, 35, 10, 4.4], ['cloud3', 352, 33, 12.5, 4.6], ['cloud1', 300, 35, 10.5, 3.8],
    ['cloud2', 118, 37, 9.5, 3.2], ['cloud3', 16, 15, 15, 2.5], ['cloud1', 205, 36, 10, 3.6], ['cloud3', 250, 37, 11, 4.2], ['cloud2', 160, 36, 10.5, 4.0],
  ];
  const threads = [];
  for (const [name, bearing, far, z, size] of sky) {
    const x = Math.sin((bearing * Math.PI) / 180) * far, y = Math.cos((bearing * Math.PI) / 180) * far;
    push(out[name], x, y, z, size, r() * 0.5 - 0.25);
    const phase = out[name][out[name].length - 1];
    threads.push(x, y, z + size * 0.7, 1, phase, x, y, 110, 0, phase);
  }
  const sx = Math.sin(1.12) * 40, sy = Math.cos(1.12) * 40;
  push(out.sun, sx, sy, 17, 2.5, 0);
  { const phase = out.sun[out.sun.length - 1]; threads.push(sx, sy, 17 + 2.5 * 1.9, 1, phase, sx, sy, 110, 0, phase); }

  const packed = {};
  for (const [k, v] of Object.entries(out)) packed[k] = new Float32Array(v);
  packed.threads = new Float32Array(threads);
  return packed;
}
