// Siluetes — hand-designed silhouette shapes.
// Every shape is a list of rings (Float32Array of x,y pairs) in local units, y up,
// origin at the base centre. Solid rings are normalised clockwise (y-up), holes
// counter-clockwise, so that any number of shapes can be merged into one Path2D and
// filled with the nonzero rule: overlaps add up, holes (bell openings, gaps between
// leaves) let the sky through.

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const area = (r) => { let s = 0; for (let i = 0, n = r.length; i < n; i += 2) { const j = (i + 2) % n; s += r[i] * r[j + 1] - r[j] * r[i + 1]; } return s / 2; };
const reverse = (r) => { const o = new Float32Array(r.length); for (let i = 0, n = r.length / 2; i < n; i++) { o[i * 2] = r[(n - 1 - i) * 2]; o[i * 2 + 1] = r[(n - 1 - i) * 2 + 1]; } return o; };
// solid: clockwise in y-up  => negative signed area
function ring(pts, hole = false) {
  let r = pts instanceof Float32Array ? pts : new Float32Array(pts);
  const a = area(r);
  if ((!hole && a > 0) || (hole && a < 0)) r = reverse(r);
  return r;
}
function shape(rings, extra = {}) {
  let x0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const r of rings) for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); y1 = Math.max(y1, r[i + 1]); }
  return { rings, x0, x1, top: y1, ...extra };
}

// Emit a shape into a Path2D: world = (x + sx*lx, y + sy*ly). Mirroring reverses the
// rings so orientation (and therefore the nonzero union) is preserved.
export function emit(path, sh, x, y, s, flip = false, sy = s) {
  const fx = flip ? -s : s;
  for (const r of sh.rings) {
    const n = r.length / 2;
    if (!flip) {
      path.moveTo(x + r[0] * fx, y + r[1] * sy);
      for (let i = 1; i < n; i++) path.lineTo(x + r[i * 2] * fx, y + r[i * 2 + 1] * sy);
    } else {
      path.moveTo(x + r[(n - 1) * 2] * fx, y + r[(n - 1) * 2 + 1] * sy);
      for (let i = n - 2; i >= 0; i--) path.lineTo(x + r[i * 2] * fx, y + r[i * 2 + 1] * sy);
    }
    path.closePath();
  }
}

const circle = (cx, cy, r, n = 14, hole = false) => {
  const p = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; p.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
  return ring(p, hole);
};
const ellipse = (cx, cy, rx, ry, n = 16, rot = 0) => {
  const p = [], c = Math.cos(rot), s = Math.sin(rot);
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, x = Math.cos(a) * rx, y = Math.sin(a) * ry; p.push(cx + x * c - y * s, cy + x * s + y * c); }
  return ring(p);
};
// a thin bar between two points (fence rails, stems, crooks)
const bar = (x0, y0, x1, y1, w0, w1 = w0) => {
  const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
  return ring([x0 + nx * w0, y0 + ny * w0, x1 + nx * w1, y1 + ny * w1, x1 - nx * w1, y1 - ny * w1, x0 - nx * w0, y0 - ny * w0]);
};
// polyline with width → ring
const strip = (pts, w0, w1) => {
  const n = pts.length / 2, L = [], R = [];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    const dx = pts[b * 2] - pts[a * 2], dy = pts[b * 2 + 1] - pts[a * 2 + 1], l = Math.hypot(dx, dy) || 1;
    const w = w0 + (w1 - w0) * (i / (n - 1));
    L.push(pts[i * 2] - (dy / l) * w, pts[i * 2 + 1] + (dx / l) * w);
    R.push(pts[i * 2] + (dy / l) * w, pts[i * 2 + 1] - (dx / l) * w);
  }
  const out = [...L];
  for (let i = n - 1; i >= 0; i--) out.push(R[i * 2], R[i * 2 + 1]);
  return ring(out);
};

// ---------------------------------------------------------------- conifers
// Silver fir / spruce: tiers of drooping branches, needle tufts serrating every edge.
// lod 0 = finest (individual needle tufts), 2 = coarse.
export function fir(seed, lod = 0) {
  const r = rng(seed);
  const tiers = lod === 0 ? 12 + Math.floor(r() * 5) : lod === 1 ? 8 + Math.floor(r() * 3) : 5;
  const teeth = lod === 0 ? 9 : lod === 1 ? 4 : 0;
  const slim = 0.22 + r() * 0.1, lean = (r() - 0.5) * 0.03;
  const rings = [];
  // trunk + leader
  rings.push(ring([-0.03, 0, 0.03, 0, 0.012, 0.9, lean * 0.1, 1.03, -0.012, 0.9]));
  const th = 0.88 / tiers;
  const half = (dir, y0, w, yTip) => {
    const pts = [];
    const x = (u) => dir * u + lean * (1 - y0);
    const yu = (u) => y0 + (yTip - y0) * Math.pow(u, 1.6) + 0.012 * Math.sin(u * Math.PI);
    const yUnder = (u) => yu(u) - th * (lod === 0 ? 0.78 + 0.4 * u : 1.05 + 0.4 * u) * (1 - 0.3 * u * u);
    for (let k = 1; k <= teeth; k++) {
      const u = k / (teeth + 1), xx = w * u, yy = yu(u);
      const tl = (0.012 + 0.016 * r()) * (lod === 0 ? 1 : 1.4);
      pts.push(x(xx - 0.008), yy, x(xx + 0.004), yy + tl, x(xx + 0.006), yy + 0.002);
    }
    pts.push(x(w), yTip, x(w + 0.016), yTip + 0.006, x(w + 0.004), yTip - 0.022);
    for (let k = teeth; k >= 1; k--) {
      const u = k / (teeth + 1), xx = w * u, yy = yUnder(u);
      const tl = (0.018 + 0.02 * r()) * (lod === 0 ? 1 : 1.3);
      pts.push(x(xx + 0.006), yy, x(xx), yy - tl, x(xx - 0.009), yy - 0.003);
    }
    pts.push(x(0.012), yUnder(0.05));
    return pts;
  };
  for (let i = 0; i < tiers; i++) {
    const f = (i + 1) / tiers;
    const y0 = 0.99 - (i / tiers) * 0.88;
    const wR = (0.035 + slim * Math.pow(f, 0.8)) * (0.8 + r() * 0.4);
    const wL = (0.035 + slim * Math.pow(f, 0.8)) * (0.8 + r() * 0.4);
    const tR = y0 - 0.05 - f * 0.05 - r() * 0.02, tL = y0 - 0.05 - f * 0.05 - r() * 0.02;
    const R = half(1, y0, wR, tR), L = half(-1, y0, wL, tL);
    const pts = [lean * (1 - y0), y0 + 0.012, ...R];
    for (let k = L.length - 2; k >= 0; k -= 2) pts.push(L[k], L[k + 1]);
    rings.push(ring(pts));
  }
  return shape(rings);
}

// Mountain pine: crooked trunk, clumpy crown of needle tufts with sky between them.
export function pine(seed) {
  const r = rng(seed);
  const rings = [];
  const h = 1, lean = (r() - 0.5) * 0.12;
  const trunk = [];
  for (let i = 0; i <= 6; i++) { const t = i / 6; trunk.push(lean * t + Math.sin(t * 5 + seed) * 0.02, t * h * 0.82); }
  rings.push(strip(trunk, 0.035, 0.012));
  const clumps = 6 + Math.floor(r() * 4);
  for (let i = 0; i < clumps; i++) {
    const t = 0.35 + (i / clumps) * 0.6 + r() * 0.05;
    const cx = lean * t + (r() - 0.5) * 0.4 * (1.1 - t), cy = t * 0.9 + 0.05;
    const rx = 0.09 + r() * 0.08, ry = rx * (0.45 + r() * 0.2);
    // branch from trunk
    rings.push(bar(lean * t, cy - 0.06, cx, cy, 0.012, 0.008));
    const p = [], n = 34;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2, spike = k % 2 ? 1.0 + r() * 0.12 : 0.66 + r() * 0.1;
      p.push(cx + Math.cos(a) * rx * spike, cy + Math.sin(a) * ry * spike * (Math.sin(a) > 0 ? 1 : 0.8));
    }
    rings.push(ring(p));
  }
  return shape(rings);
}

// Lombardy poplar (along the Segre and the field edges)
export function poplar(seed) {
  const r = rng(seed); const p = []; const n = 46;
  for (let i = 0; i <= n; i++) {
    const t = i / n, y = 0.08 + t * 0.92;
    const w = 0.13 * Math.sin(Math.PI * Math.pow(t, 0.8)) * (0.85 + 0.3 * r()) + 0.008;
    p.push(w + (i % 2 ? 0.012 : 0), y);
  }
  const pts = [0.02, 0, 0.02, 0.08];
  for (let i = 0; i < p.length; i += 2) pts.push(p[i], p[i + 1]);
  for (let i = p.length - 2; i >= 0; i -= 2) pts.push(-p[i] * (0.9 + r() * 0.2), p[i + 1]);
  pts.push(-0.02, 0.08, -0.02, 0);
  return shape([ring(pts)]);
}

// Broadleaf (ash, lime, oak): crown = union of leafy lobes (computed as one star-shaped
// outline so that the sky holes between leaves stay single-covered), scalloped edge.
export function broadleaf(seed, lod = 0) {
  const r = rng(seed); const rings = [];
  const ch = 0.6 + r() * 0.12, cw = 0.5 + r() * 0.25, cy = 1 - ch * 0.5;
  rings.push(strip([0, 0, 0.012, 0.25, -0.008, cy], 0.05, 0.028));
  const lobes = [];
  lobes.push([0, cy, Math.min(cw, ch) * 0.36]);
  const nl = 7 + Math.floor(r() * 4);
  for (let i = 0; i < nl; i++) {
    const a = Math.PI * (0.05 + 0.9 * (i / (nl - 1))) + (r() - 0.5) * 0.25;
    const d = 0.55 + r() * 0.2;
    lobes.push([Math.cos(a) * cw * 0.5 * d, cy + Math.sin(a) * ch * 0.5 * d - 0.02, (0.11 + r() * 0.07) * (cw + ch) * 0.6]);
  }
  for (let i = 0; i < 3; i++) lobes.push([(r() - 0.5) * cw * 0.7, cy - ch * 0.25, 0.1 + r() * 0.05]);
  const n = lod === 0 ? 360 : 90, p = [], ph = r() * 6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, ux = Math.cos(a), uy = Math.sin(a);
    let best = 0.05;
    for (const [lx, ly, lr] of lobes) {
      const dx = lx, dy = ly - cy, b = dx * ux + dy * uy, c = dx * dx + dy * dy - lr * lr, disc = b * b - c;
      if (disc >= 0) best = Math.max(best, b + Math.sqrt(disc));
    }
    const leaf = lod === 0 ? 0.024 * Math.pow(Math.abs(Math.sin(a * 23 + ph)), 0.55) + 0.01 * Math.pow(Math.abs(Math.sin(a * 71 + ph * 2)), 0.5) + (r() - 0.5) * 0.008 : 0.02 * Math.abs(Math.sin(a * 13 + ph)) + (r() - 0.5) * 0.01;
    p.push(ux * (best + leaf), cy + uy * (best + leaf));
  }
  rings.push(ring(p));
  if (lod === 0) {
    const holes = 4 + Math.floor(r() * 5);
    for (let i = 0; i < holes; i++) {
      const a = r() * Math.PI * 2, rr = 0.55 + r() * 0.25;
      const hx = Math.cos(a) * cw * 0.32 * rr, hy = cy + Math.sin(a) * ch * 0.3 * rr, hr = 0.014 + r() * 0.022;
      const q = [];
      for (let k = 0; k < 9; k++) { const t = (k / 9) * 6.28; q.push(hx + Math.cos(t) * hr * (0.6 + r() * 0.6), hy + Math.sin(t) * hr * 0.7 * (0.6 + r() * 0.6)); }
      rings.push(ring(q, true));
    }
  }
  return shape(rings);
}

// birch: thin, drooping, airy
export function birch(seed) {
  const r = rng(seed); const rings = [];
  rings.push(strip([0, 0, 0.02, 0.4, -0.01, 0.95], 0.025, 0.008));
  for (let i = 0; i < 9; i++) {
    const t = 0.35 + i * 0.07, dir = i % 2 ? 1 : -1, len = 0.18 + r() * 0.12;
    const bx = dir * len, by = t + 0.08;
    rings.push(strip([0, t, bx * 0.6, by, bx, by - 0.12 - r() * 0.08], 0.008, 0.004));
    for (let k = 0; k < 4; k++) {
      const u = 0.45 + k * 0.17, lx = bx * u, ly = t + 0.06 - (u > 0.8 ? 0.08 : 0) + (r() - 0.5) * 0.03;
      rings.push(ellipse(lx, ly - 0.03, 0.05 + r() * 0.025, 0.035, 10, r()));
    }
  }
  return shape(rings);
}

// ---------------------------------------------------------------- grass & flowers (static versions for mid ground)
export function tussock(seed, w = 1) {
  const r = rng(seed); const rings = [];
  const n = 9 + Math.floor(r() * 8);
  for (let i = 0; i < n; i++) {
    const x = (r() - 0.5) * w, h = 0.4 + r() * 0.6, lean = (r() - 0.5) * 0.5;
    rings.push(ring([x - 0.02, 0, x + lean * 0.5, h * 0.6, x + lean, h, x + lean * 0.5 + 0.006, h * 0.6, x + 0.02, 0]));
  }
  return shape(rings);
}

// ---------------------------------------------------------------- animals (metres, facing +x)
// closed Chaikin smoothing (keeps the drawing organic)
function chaikin(pts, it = 2) {
  let p = pts;
  for (let k = 0; k < it; k++) {
    const o = [], n = p.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ax = p[i * 2], ay = p[i * 2 + 1], bx = p[j * 2], by = p[j * 2 + 1];
      o.push(ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25, ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75);
    }
    p = o;
  }
  return p;
}
const COW_BODY = [
  -1.0, 1.36, -0.86, 1.39, -0.62, 1.33, -0.3, 1.3, 0.0, 1.31, 0.3, 1.36, 0.5, 1.43, 0.7, 1.4,
  0.8, 1.02, 0.77, 0.84, 0.72, 0.7, 0.69, 0.56, 0.665, 0.33, 0.672, 0.13, 0.705, 0.02, 0.705, 0, 0.58, 0, 0.575, 0.11,
  0.555, 0.32, 0.5, 0.55, 0.3, 0.52, 0.0, 0.48, -0.24, 0.5, -0.29, 0.46, -0.31, 0.38, -0.33, 0.32, -0.35, 0.38,
  -0.39, 0.33, -0.42, 0.31, -0.44, 0.38, -0.49, 0.47, -0.55, 0.52, -0.58, 0.33, -0.598, 0.13, -0.575, 0.01, -0.575, 0,
  -0.7, 0, -0.71, 0.1, -0.725, 0.22, -0.78, 0.42, -0.88, 0.63, -0.97, 0.86, -1.03, 1.1, -1.03, 1.28,
];
// head + neck, standing; pivot (0.62, 1.12)
const COW_HEAD = [
  0.42, 1.41, 0.75, 1.43, 0.97, 1.43, 1.08, 1.37, 1.2, 1.2, 1.29, 1.06, 1.36, 0.98, 1.385, 0.93, 1.35, 0.875,
  1.27, 0.885, 1.18, 0.93, 1.1, 0.98, 1.0, 1.0, 0.87, 0.93, 0.79, 0.82, 0.62, 0.86,
];
const rot = (arr, px, py, a) => { const c = Math.cos(a), s = Math.sin(a), o = []; for (let i = 0; i < arr.length; i += 2) { const x = arr[i] - px, y = arr[i + 1] - py; o.push(px + x * c - y * s, py + x * s + y * c); } return o; };
export function cow(seed, pose = 'stand') {
  const r = rng(seed);
  const a = pose === 'graze' ? -1.05 - r() * 0.12 : pose === 'look' ? 0.1 : -0.06 - r() * 0.08;
  const P = 0.62, Q = 1.12;
  const rings = [ring(chaikin(COW_BODY, 2))];
  rings.push(ring(chaikin(rot(COW_HEAD, P, Q, a), 2)));
  // lyre horns and the ear
  rings.push(strip(rot([0.99, 1.4, 0.985, 1.5, 1.02, 1.58, 1.08, 1.63, 1.12, 1.62], P, Q, a), 0.035, 0.008));
  rings.push(strip(rot([0.95, 1.4, 0.92, 1.5, 0.94, 1.57, 0.99, 1.6], P, Q, a), 0.028, 0.007));
  const [ex, ey] = rot([0.93, 1.33], P, Q, a);
  rings.push(ellipse(ex, ey, 0.11, 0.035, 12, a - 0.35));
  // far legs, a little shifted
  rings.push(ring(chaikin([0.52, 0.56, 0.55, 0.32, 0.545, 0.12, 0.58, 0.01, 0.58, 0, 0.46, 0, 0.455, 0.1, 0.44, 0.32, 0.4, 0.55], 1)));
  rings.push(ring(chaikin([-0.42, 0.52, -0.46, 0.32, -0.47, 0.12, -0.44, 0.01, -0.44, 0, -0.56, 0, -0.57, 0.1, -0.6, 0.3, -0.66, 0.5], 1)));
  // bell on a strap under the throat (moves with the head)
  const [bx, by] = rot([0.95, 0.74], P, Q, a);
  const [sx, sy] = rot([0.9, 0.98], P, Q, a);
  rings.push(bar(sx, sy, bx, by + 0.05, 0.022, 0.018));
  rings.push(ring([bx - 0.045, by + 0.06, bx + 0.045, by + 0.06, bx + 0.07, by - 0.05, bx + 0.095, by - 0.085, bx - 0.095, by - 0.085, bx - 0.07, by - 0.05]));
  // tail with tuft, swinging slightly
  const sw = (r() - 0.5) * 0.18;
  rings.push(strip([-1.0, 1.34, -1.06, 1.12, -1.08 + sw * 0.4, 0.8, -1.08 + sw, 0.5], 0.03, 0.014));
  rings.push(ring(chaikin([-1.08 + sw, 0.56, -1.04 + sw, 0.42, -1.06 + sw, 0.32, -1.1 + sw, 0.36, -1.13 + sw, 0.3, -1.12 + sw, 0.44], 1)));
  return shape(rings);
}

export function sheep(seed, pose = 'graze') {
  const r = rng(seed); const rings = [];
  const cx = 0, cy = 0.62, rx = 0.55, ry = 0.3;
  const p = [], n = 44;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const bump = 1 + 0.07 * Math.abs(Math.sin(a * 9 + seed)) + (r() - 0.5) * 0.03;
    p.push(cx + Math.cos(a) * rx * bump, cy + Math.sin(a) * ry * bump * (Math.sin(a) < 0 ? 0.85 : 1.05));
  }
  rings.push(ring(p));
  const legs = [[0.3, 0.02], [0.18, -0.02], [-0.28, 0.02], [-0.38, -0.01]];
  for (const [lx, d] of legs) rings.push(bar(lx, 0.45, lx + d, 0, 0.032, 0.022));
  const graze = pose === 'graze';
  const hx = graze ? 0.62 : 0.6, hy = graze ? 0.22 : 0.86;
  rings.push(bar(0.42, 0.66, hx, hy + (graze ? 0.12 : -0.02), 0.11, 0.07));
  rings.push(ellipse(hx + 0.06, hy, 0.13, 0.075, 12, graze ? -1.1 : -0.35));
  // ears straight out sideways — the sheep's signature
  rings.push(ellipse(hx - 0.02, hy + (graze ? 0.12 : 0.07), 0.08, 0.022, 8, graze ? 0.5 : 0.25));
  // tail
  rings.push(ellipse(-0.56, 0.6, 0.06, 0.1, 8, 0.3));
  return shape(rings);
}

export function lamb(seed) {
  const s = sheep(seed, rng(seed)() > 0.5 ? 'stand' : 'graze');
  return s;
}

export function dog(seed) {
  // sheepdog, alert, standing, ruff and plumed tail
  const pts = [
    -0.45, 0.44, -0.2, 0.46, 0.12, 0.47, 0.26, 0.52, 0.34, 0.64, 0.38, 0.74, 0.37, 0.8, 0.41, 0.9, 0.45, 0.8,
    0.5, 0.81, 0.54, 0.9, 0.56, 0.79, 0.64, 0.73, 0.71, 0.69, 0.7, 0.66, 0.6, 0.63, 0.5, 0.56, 0.47, 0.46, 0.43, 0.4,
    0.42, 0.22, 0.46, 0.03, 0.47, 0, 0.39, 0, 0.36, 0.2, 0.32, 0.33, 0.26, 0.3, 0.25, 0.04, 0.27, 0, 0.19, 0, 0.18, 0.28,
    0.1, 0.33, -0.18, 0.32, -0.28, 0.24, -0.26, 0.03, -0.24, 0, -0.32, 0, -0.36, 0.2, -0.4, 0.24, -0.46, 0.04, -0.44, 0, -0.52, 0,
    -0.52, 0.28, -0.5, 0.38,
  ];
  const tail = [-0.46, 0.44, -0.58, 0.42, -0.7, 0.36, -0.78, 0.36, -0.84, 0.4, -0.8, 0.32, -0.72, 0.28, -0.6, 0.31, -0.5, 0.36];
  return shape([ring(chaikin(pts, 1)), ring(chaikin(tail, 2))]);
}

export function shepherd(seed) {
  const rings = [];
  // wide-brimmed hat, head, long cape, legs, crook
  rings.push(ellipse(0, 1.7, 0.24, 0.035, 14));
  rings.push(ring([-0.11, 1.71, -0.1, 1.82, -0.05, 1.86, 0.06, 1.86, 0.1, 1.82, 0.11, 1.71]));
  rings.push(ellipse(0.01, 1.6, 0.095, 0.11, 12));
  rings.push(ring([-0.12, 1.52, 0.14, 1.52, 0.22, 1.3, 0.3, 0.8, 0.26, 0.62, 0.1, 0.6, -0.16, 0.62, -0.32, 0.7, -0.3, 0.9, -0.2, 1.3]));
  rings.push(bar(0.06, 0.66, 0.1, 0.0, 0.055, 0.05));
  rings.push(bar(-0.08, 0.66, -0.12, 0.0, 0.055, 0.05));
  rings.push(ring([0.04, 0.02, 0.2, 0.02, 0.2, -0.02, 0.04, -0.02]));
  rings.push(ring([-0.18, 0.02, -0.02, 0.02, -0.02, -0.02, -0.18, -0.02]));
  // arm to the crook
  rings.push(bar(0.12, 1.4, 0.38, 1.1, 0.05, 0.04));
  // crook: staff + hook
  const hook = [];
  for (let i = 0; i <= 10; i++) { const a = Math.PI * (1 - i / 10) * 1.3 - 0.2; hook.push(0.48 + Math.cos(a) * 0.08, 2.0 + Math.sin(a) * 0.08); }
  rings.push(bar(0.36, 0, 0.4, 2.0, 0.02, 0.018));
  rings.push(strip(hook, 0.018, 0.015));
  // shoulder bag
  rings.push(ellipse(-0.24, 0.95, 0.1, 0.12, 10));
  return shape(rings);
}

// birds in flight: flap phase 0..1
export function bird(phase) {
  const a = Math.sin(phase * Math.PI * 2);
  const wy = a * 0.35, tip = a * 0.5;
  return [
    -1.0, tip, -0.55, wy + 0.18, -0.12, 0.08, 0, 0.12, 0.12, 0.08, 0.55, wy + 0.18, 1.0, tip,
    0.5, wy + 0.08, 0.1, -0.05, 0, -0.12, -0.1, -0.05, -0.5, wy + 0.08,
  ];
}

// ---------------------------------------------------------------- buildings (metres)
// gabled house; returns shape and window anchor points
export function house(r, w, h, opts = {}) {
  const rings = [];
  const t = r();
  let top;
  if (t < 0.5) {
    // gable end towards us, steep slate roof with eaves
    const roof = w * (0.45 + r() * 0.15);
    rings.push(ring([-w / 2, 0, w / 2, 0, w / 2, h, w / 2 + 0.7, h - 0.35, 0, h + roof, -w / 2 - 0.7, h - 0.35, -w / 2, h]));
    top = (x) => h + roof * (1 - Math.abs(x) / (w / 2));
    // wooden gallery under the gable
    if (r() < 0.4) {
      const gy = h * 0.62;
      rings.push(ring([-w / 2 - 1.2, gy, w / 2 + 1.2, gy, w / 2 + 1.2, gy + 0.25, -w / 2 - 1.2, gy + 0.25]));
      rings.push(ring([-w / 2 - 1.2, gy + 1.0, w / 2 + 1.2, gy + 1.0, w / 2 + 1.2, gy + 1.15, -w / 2 - 1.2, gy + 1.15]));
      for (let x = -w / 2 - 1.1; x <= w / 2 + 1.1; x += 0.55) rings.push(ring([x - 0.06, gy, x + 0.06, gy, x + 0.06, gy + 1.1, x - 0.06, gy + 1.1]));
    }
  } else {
    // long side towards us: hipped or half-hipped roof ridge running along
    const roof = 4 + r() * 3, hip = 2 + r() * 2.5;
    rings.push(ring([-w / 2, 0, w / 2, 0, w / 2, h, w / 2 + 0.6, h - 0.3, w / 2 - hip, h + roof, -w / 2 + hip, h + roof, -w / 2 - 0.6, h - 0.3, -w / 2, h]));
    top = (x) => h + roof * Math.min(1, (w / 2 - Math.abs(x)) / hip);
    // dormer
    if (r() < 0.5) {
      const dx = (r() - 0.5) * (w - 2 * hip - 2), dy = h + roof * 0.35;
      rings.push(ring([dx - 1, dy, dx + 1, dy, dx + 1, dy + 1.4, dx + 1.25, dy + 1.3, dx, dy + 2.3, dx - 1.25, dy + 1.3, dx - 1, dy + 1.4]));
    }
  }
  const nch = r() < 0.8 ? (w > 12 && r() < 0.5 ? 2 : 1) : 0;
  for (let i = 0; i < nch; i++) {
    const cx = (r() - 0.5) * w * 0.6;
    const cyTop = top(cx) + 1.4 + r() * 0.8;
    rings.push(ring([cx - 0.45, top(cx) - 1, cx + 0.45, top(cx) - 1, cx + 0.45, cyTop, cx + 0.75, cyTop, cx + 0.75, cyTop + 0.22, cx + 0.15, cyTop + 0.22, cx + 0.15, cyTop + 0.55, cx - 0.15, cyTop + 0.55, cx - 0.15, cyTop + 0.22, cx - 0.75, cyTop + 0.22, cx - 0.75, cyTop, cx - 0.45, cyTop]));
  }
  const wins = [];
  const nw = Math.max(1, Math.floor(w / 4));
  for (let i = 0; i < nw; i++) if (r() < 0.6) wins.push([-w / 2 + (i + 0.5) * (w / nw), h * (0.45 + r() * 0.2)]);
  return { rings, wins, top: top(0) };
}

export function church(r, scale = 1, variant = 0) {
  const rings = []; const s = scale;
  const nw = 22 * s, nh = 9 * s;
  rings.push(ring([-nw / 2, 0, nw / 2, 0, nw / 2, nh, 0, nh + 5 * s, -nw / 2, nh]));
  // apse
  const ap = [];
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; ap.push(nw / 2 + Math.cos(a) * 4 * s, Math.sin(a) * 6.5 * s); }
  rings.push(ring([nw / 2, 0, ...ap, nw / 2, 6.5 * s]));
  const tx = -nw / 2 + 1.5 * s;
  if (variant === 0) {
    // Romanesque square tower with pyramidal roof and paired arched openings
    const tw = 6 * s, th = 24 * s;
    rings.push(ring([tx - tw / 2, 0, tx + tw / 2, 0, tx + tw / 2, th, tx + tw / 2 + 0.6 * s, th, tx, th + 7 * s, tx - tw / 2 - 0.6 * s, th, tx - tw / 2, th]));
    // cross
    rings.push(bar(tx, th + 7 * s, tx, th + 10 * s, 0.25 * s));
    rings.push(bar(tx - 1 * s, th + 9 * s, tx + 1 * s, th + 9 * s, 0.22 * s));
    for (const lv of [th - 6 * s, th - 13 * s]) {
      for (const ox of [-1.4 * s, 1.4 * s]) {
        const q = [ox + tx - 0.8 * s, lv - 2.5 * s, ox + tx + 0.8 * s, lv - 2.5 * s, ox + tx + 0.8 * s, lv];
        for (let i = 1; i < 6; i++) { const a = (i / 6) * Math.PI; q.push(ox + tx + Math.cos(a) * 0.8 * s, lv + Math.sin(a) * 0.8 * s); }
        q.push(ox + tx - 0.8 * s, lv);
        rings.push(ring(q, true));
      }
    }
    return { rings, top: th + 10 * s, tower: tx };
  }
  // bell-gable (espadanya) with two bells hanging in arched openings
  const ew = 7 * s, eh = nh + 12 * s;
  const ex = -nw / 2 + ew / 2;
  rings.push(ring([ex - ew / 2, nh - 1, ex + ew / 2, nh - 1, ex + ew / 2, eh - 2 * s, ex, eh + 1.5 * s, ex - ew / 2, eh - 2 * s]));
  for (const ox of [-1.6 * s, 1.6 * s]) {
    const by = eh - 4.5 * s;
    const q = [ex + ox - 1.1 * s, nh + 3 * s, ex + ox + 1.1 * s, nh + 3 * s, ex + ox + 1.1 * s, by];
    for (let i = 1; i < 6; i++) { const a = (i / 6) * Math.PI; q.push(ex + ox + Math.cos(a) * 1.1 * s, by + Math.sin(a) * 1.1 * s); }
    q.push(ex + ox - 1.1 * s, by);
    rings.push(ring(q, true));
    // bell inside the opening
    const bx = ex + ox, bt = by - 0.2 * s;
    rings.push(ring([bx - 0.35 * s, bt, bx + 0.35 * s, bt, bx + 0.55 * s, bt - 1.3 * s, bx + 0.8 * s, bt - 1.7 * s, bx - 0.8 * s, bt - 1.7 * s, bx - 0.55 * s, bt - 1.3 * s]));
  }
  rings.push(bar(ex, eh + 1.5 * s, ex, eh + 4 * s, 0.22 * s));
  rings.push(bar(ex - 0.9 * s, eh + 3.2 * s, ex + 0.9 * s, eh + 3.2 * s, 0.2 * s));
  return { rings, top: eh + 4 * s, tower: ex };
}

// a whole village silhouette: houses packed along the slope, the church among them
export function village(seed, size) {
  const r = rng(seed);
  const farm = size === 'farm';
  const n = size === 'town' ? 46 : size === 'village' ? 16 : farm ? 2 + Math.floor(r() * 2) : 6;
  const span = size === 'town' ? 260 : size === 'village' ? 120 : farm ? 22 : 50;
  const rings = [], wins = [];
  const order = [];
  for (let i = 0; i < n; i++) order.push((r() - 0.5) * 2);
  order.sort((a, b) => a - b);
  for (let i = 0; i < n; i++) {
    const x = order[i] * span / 2 * (0.7 + 0.3 * Math.abs(order[i]));
    const w = 8 + r() * 7, h = 5 + r() * 5 + (size === 'town' ? r() * 7 : 0);
    const hs = house(r, w, h);
    const base = -1 + (1 - Math.abs(order[i])) * (size === 'town' ? 4 : 1.5); // centre a bit higher
    for (const rg of hs.rings) { const o = new Float32Array(rg.length); for (let k = 0; k < rg.length; k += 2) { o[k] = rg[k] + x; o[k + 1] = rg[k + 1] + base; } rings.push(o); }
    for (const [wx, wy] of hs.wins) wins.push(wx + x, wy + base);
  }
  if (farm) {
    const t = broadleaf(seed * 3 + 1, 1), tx = span * 0.7, ts = 11 + r() * 5;
    for (const rg of t.rings) { const o = new Float32Array(rg.length); for (let k = 0; k < rg.length; k += 2) { o[k] = rg[k] * ts + tx; o[k + 1] = rg[k + 1] * ts; } rings.push(o); }
    return shape(rings, { wins });
  }
  const ch = church(r, size === 'town' ? 1.35 : size === 'village' ? 1 : 0.75, r() < 0.55 ? 0 : 1);
  const cx = (r() - 0.5) * span * 0.25;
  for (const rg of ch.rings) { const o = new Float32Array(rg.length); for (let k = 0; k < rg.length; k += 2) { o[k] = rg[k] + cx; o[k + 1] = rg[k + 1] + 1.5; } rings.push(o); }
  // a couple of round trees inside the village
  for (let i = 0; i < (size === 'town' ? 6 : 2); i++) {
    const t = broadleaf(seed * 7 + i, 1), tx = (r() - 0.5) * span, ts = 10 + r() * 6;
    for (const rg of t.rings) { const o = new Float32Array(rg.length); for (let k = 0; k < rg.length; k += 2) { o[k] = rg[k] * ts + tx; o[k + 1] = rg[k + 1] * ts; } rings.push(o); }
  }
  // Puigcerdà: its lone bell tower (the church itself was lost) rises above the town
  return shape(rings, { wins, churchX: cx, churchTop: ch.top + 1.5 });
}

export function belltowerAlone(s = 1) {
  // tall square tower with a slender upper stage and a small spire
  const rings = [];
  rings.push(ring([-4 * s, 0, 4 * s, 0, 4 * s, 30 * s, 3.4 * s, 30 * s, 3.4 * s, 38 * s, 3.8 * s, 38 * s, 0, 44 * s, -3.8 * s, 38 * s, -3.4 * s, 38 * s, -3.4 * s, 30 * s, -4 * s, 30 * s]));
  for (const lv of [35 * s, 26 * s]) for (const ox of [-1.5 * s, 1.5 * s]) {
    const q = [ox - 0.9 * s, lv - 3 * s, ox + 0.9 * s, lv - 3 * s, ox + 0.9 * s, lv];
    for (let i = 1; i < 6; i++) { const a = (i / 6) * Math.PI; q.push(ox + Math.cos(a) * 0.9 * s, lv + Math.sin(a) * 0.9 * s); }
    q.push(ox - 0.9 * s, lv); rings.push(ring(q, true));
  }
  rings.push(bar(0, 44 * s, 0, 48 * s, 0.25 * s));
  return shape(rings);
}

// barn with a weathervane rooster on the ridge
export function barn(seed) {
  const r = rng(seed); const rings = [];
  const w = 14, h = 6.5, roof = 6.5;
  rings.push(ring([-w / 2, 0, w / 2, 0, w / 2, h, w / 2 + 0.8, h - 0.4, 0, h + roof, -w / 2 - 0.8, h - 0.4, -w / 2, h]));
  // lean-to
  rings.push(ring([w / 2, 0, w / 2 + 5, 0, w / 2 + 5, 3.2, w / 2, 4.8]));
  // big doorway as a hole (light through the hayloft)
  rings.push(ring([-2, 0.0, 2, 0.0, 2, 3.4, 0, 4.3, -2, 3.4], true));
  rings.push(ring([-1.1, h + 1.6, 1.1, h + 1.6, 1.1, h + 3.2, -1.1, h + 3.2], true));
  // weathervane
  const vx = -w * 0.18, vy = h + roof * (1 - 0.36) ;
  rings.push(bar(vx, vy - 0.5, vx, vy + 4.2, 0.09));
  rings.push(bar(vx - 1.3, vy + 2.4, vx + 1.3, vy + 2.4, 0.07));
  rings.push(ring([vx + 1.3, vy + 2.65, vx + 1.65, vy + 2.4, vx + 1.3, vy + 2.15]));
  rings.push(ring([vx - 1.3, vy + 2.65, vx - 1.6, vy + 2.75, vx - 1.45, vy + 2.4, vx - 1.6, vy + 2.05, vx - 1.3, vy + 2.15]));
  const ry = vy + 4.2; // rooster
  rings.push(ring([vx - 1.2, ry + 0.9, vx - 0.9, ry + 0.4, vx - 0.4, ry + 0.15, vx + 0.3, ry + 0.15, vx + 0.55, ry + 0.5, vx + 0.62, ry + 0.95,
    vx + 0.9, ry + 1.0, vx + 0.75, ry + 1.15, vx + 0.62, ry + 1.35, vx + 0.45, ry + 1.4, vx + 0.4, ry + 1.25, vx + 0.3, ry + 0.85,
    vx - 0.2, ry + 0.75, vx - 0.75, ry + 1.5, vx - 0.95, ry + 1.75, vx - 1.0, ry + 1.4, vx - 1.25, ry + 1.6]));
  rings.push(bar(vx, ry, vx - 0.1, ry + 0.2, 0.08));
  return shape(rings, { wins: [w / 2 + 2.5, 1.8] });
}

// traditional haystack (paller) around a pole
export function haystack(seed) {
  const r = rng(seed); const p = []; const n = 40;
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = Math.PI * t;
    const rr = 1 + (r() - 0.5) * 0.05 + (i % 3 === 0 ? 0.03 : 0);
    p.push(Math.cos(a) * 2.6 * rr, Math.sin(a) * 3.6 * rr * (1 - 0.15 * Math.cos(a * 2)));
  }
  const rings = [ring([2.6, 0, ...p, -2.6, 0])];
  rings.push(bar(0, 3, 0.05, 5.4, 0.12, 0.08));
  // a few loose straws
  for (let i = 0; i < 7; i++) { const a = 0.4 + r() * 2.3, x = Math.cos(a) * 2.55, y = Math.sin(a) * 3.4; rings.push(bar(x, y, x + Math.cos(a) * 0.5, y + Math.sin(a) * 0.4 + 0.1, 0.03, 0.01)); }
  return shape(rings);
}

export function hayRoll() {
  return shape([circle(0, 0.75, 0.75, 20)]);
}
