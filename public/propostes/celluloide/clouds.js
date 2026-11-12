// Towering cumulus, drawn once at start-up. Each cloud is a heap of soft
// spheres rasterised into a little "cel": RG = surface normal, B = how high
// up its own column a texel sits, A = crisp silhouette. The sky shader then
// paints them in two or three flat tones according to where the sun is.
import { rng } from './noise.js';

const SHAPES = [
  { towers: [[0.52, 0.88, 0.2], [0.3, 0.52, 0.16], [0.74, 0.44, 0.15]], shelf: 0.2 },   // one giant
  { towers: [[0.36, 0.8, 0.15], [0.66, 0.62, 0.14], [0.5, 0.42, 0.3]], shelf: 0.18 },   // twin towers
  { towers: [[0.28, 0.46, 0.16], [0.55, 0.62, 0.18], [0.8, 0.38, 0.12]], shelf: 0.22 }, // wide bank
  { towers: [[0.62, 0.9, 0.17], [0.38, 0.56, 0.18], [0.2, 0.3, 0.12]], shelf: 0.16 },   // leaning tower
  { towers: [[0.5, 0.52, 0.25], [0.28, 0.36, 0.15], [0.74, 0.34, 0.14]], shelf: 0.2 },  // fair-weather heap
  { towers: [[0.24, 0.3, 0.15], [0.5, 0.4, 0.2], [0.77, 0.28, 0.15]], shelf: 0.2 },     // long low bank
];
export const CLOUD_COLS = 3, CLOUD_ROWS = 2;

// Blur the normals inside the silhouette (two box passes): the creases between
// puffs stay, the pebbly facets go.
function soften(nx, ny, al, n, r) {
  const tx = new Float32Array(n * n), ty = new Float32Array(n * n), tw = new Float32Array(n * n);
  for (let pass = 0; pass < 2; pass++) {
    for (const horizontal of [true, false]) {
      for (let a = 0; a < n; a++) {
        let sx = 0, sy = 0, sw = 0;
        const at = (b) => (horizontal ? a * n + b : b * n + a);
        for (let b = -r; b < n; b++) {
          const add = b + r, sub = b - r - 1;
          if (add < n) { const i = at(add); if (al[i] > 0.5) { sx += nx[i]; sy += ny[i]; sw++; } }
          if (sub >= 0) { const i = at(sub); if (al[i] > 0.5) { sx -= nx[i]; sy -= ny[i]; sw--; } }
          if (b >= 0) { const i = at(b); tx[i] = sx; ty[i] = sy; tw[i] = sw; }
        }
      }
      for (let i = 0; i < n * n; i++) if (al[i] > 0.5 && tw[i] > 0) { nx[i] = tx[i] / tw[i]; ny[i] = ty[i] / tw[i]; }
    }
  }
}

export function makeCloudAtlas(cell = 512) {
  const W = cell * CLOUD_COLS, H = cell * CLOUD_ROWS, out = new Uint8Array(W * H * 4);
  const zb = new Float32Array(cell * cell), nx = new Float32Array(cell * cell), ny = new Float32Array(cell * cell), al = new Float32Array(cell * cell);
  const BASE = 0.06;
  SHAPES.forEach((shape, idx) => {
    const r = rng(4201 + idx * 313), circles = [];
    const shelf = (x) => Math.max(0, shape.shelf * (1 - ((x - 0.5) / 0.46) ** 4));
    const env = (x) => { let e = shelf(x); for (const [cx, h, w] of shape.towers) e = Math.max(e, h * Math.exp(-(((x - cx) / w) ** 2))); return e; };
    let emax = 0; for (let x = 0; x <= 1; x += 0.01) emax = Math.max(emax, env(x));
    // the body: many puffs, larger low down
    for (let i = 0; i < 110; i++) {
      const x = 0.07 + 0.86 * r(), e = env(x); if (e < 0.07) continue;
      const rad = (0.04 + 0.085 * r() * r()) * (0.6 + 0.75 * e);
      const y = BASE + rad * 0.4 + Math.pow(r(), 0.75) * Math.max(0, e - rad * 1.35);
      circles.push([x, y, rad, -y * 0.8 + r() * 0.16, r() * 6.28, r() * 6.28]);
    }
    // the crest: a row of smaller puffs riding the outline
    for (let x = 0.05; x < 0.95; x += 0.02 + 0.03 * r()) {
      const e = env(x); if (e < 0.05) continue;
      const rad = 0.03 + 0.05 * r() * (0.5 + e);
      circles.push([x, BASE + e - rad * 0.85, rad, -(BASE + e) * 0.8 + r() * 0.1, r() * 6.28, r() * 6.28]);
    }
    zb.fill(-1e9); nx.fill(0); ny.fill(0); al.fill(0);
    for (const [cx, cy, rad, zc, p1, p2] of circles) {
      const X = cx * cell, Y = (1 - cy) * cell, R = rad * cell, RR = R * 1.12;
      const x0 = Math.max(0, Math.floor(X - RR)), x1 = Math.min(cell - 1, Math.ceil(X + RR));
      const y0 = Math.max(0, Math.floor(Y - RR)), y1 = Math.min(cell - 1, Math.ceil(Y + RR));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - X, dy = Y - (y + 0.5), d = Math.hypot(dx, dy); if (d > RR) continue;
        const a = Math.atan2(dy, dx), rr = R * (1 + 0.06 * Math.sin(a * 3 + p1) + 0.04 * Math.sin(a * 7 + p2));
        if (d > rr + 0.5) continue;
        const i = y * cell + x; al[i] = Math.max(al[i], Math.min(1, rr - d + 0.5));
        const dz = Math.sqrt(Math.max(0, rr * rr - d * d)), z = zc * cell + dz * 0.85;
        if (z > zb[i]) { zb[i] = z; nx[i] = dx / rr; ny[i] = dy / rr; }
      }
    }
    soften(nx, ny, al, cell, Math.max(3, Math.round(cell / 64)));
    const ox = (idx % CLOUD_COLS) * cell, oy = Math.floor(idx / CLOUD_COLS) * cell;
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const i = y * cell + x, u = (x + 0.5) / cell, v = 1 - (y + 0.5) / cell, e = env(u);
      let a = al[i], n1 = nx[i], n2 = ny[i];
      // the heap as a whole also has a lit top and a shaded belly
      const ex = (u - 0.5) * 1.3, ey = ((v - BASE) / Math.max(0.1, emax) - 0.42) * 1.5;
      n1 = n1 * 0.62 + ex * 0.38; n2 = n2 * 0.62 + ey * 0.38;
      // flat, shaded base
      const b = (v - BASE) / 0.07; if (b < 1) { n2 = n2 * Math.max(0, b) - (1 - Math.max(0, b)) * 0.9; }
      a *= Math.max(0, Math.min(1, (v - BASE + 0.012) * cell * 0.5));
      const o = ((oy + y) * W + ox + x) * 4;
      out[o] = Math.round(Math.max(0, Math.min(1, n1 * 0.5 + 0.5)) * 255);
      out[o + 1] = Math.round(Math.max(0, Math.min(1, n2 * 0.5 + 0.5)) * 255);
      out[o + 2] = Math.round(Math.max(0, Math.min(1, (v - BASE) / Math.max(0.08, e))) * 255);
      out[o + 3] = Math.round(a * 255);
    }
  });
  return { data: out, width: W, height: H };
}

// Where the clouds stand around the horizon. az in radians (0 = north, clockwise),
// w/h angular size in radians, lift = base above the horizon, drift = rad/s.
// A ring of far, low banks and, in front of them, the great towers.
export function cloudField() {
  const r = rng(77), list = [], D = Math.PI / 180;
  const far = 11, near = [[-9, 0], [28, 3], [59, 0], [88, 1], [128, 3], [171, 0], [208, 1], [247, 3], [290, 0], [322, 1]];
  for (let i = 0; i < far; i++) {
    const w = 0.2 + 0.1 * r();
    list.push({ az: (i / far) * 6.283 + 0.2 + r() * 0.2, w, h: w * (0.5 + 0.12 * r()), lift: -0.008, drift: 0.0003 + 0.0002 * r(), shape: [2, 5, 4, 2, 5][i % 5], far: 1 });
  }
  for (const [deg, shape] of near) {
    const h = 0.15 + 0.055 * r();
    list.push({ az: deg * D, w: h * (shape === 1 ? 1.05 : 0.95), h, lift: -0.014, drift: 0.0007 + 0.0004 * r(), shape, far: 0 });
  }
  return list;
}
