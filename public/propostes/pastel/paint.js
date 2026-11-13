// «Pastel» — a soft-pastel-on-toned-paper painter.
// Pure functions over typed arrays, shared by the Web Worker (browser) and the offline Node harness.
//
// The picture is a fixed "sheet" (SHEET_W × SHEET_H at LOD 0). A camera looks south over the valley from high
// above the Carlit, in shifted-horizon perspective (verticals stay vertical, like a painter's eye level held high).
// Any rectangle of the sheet can be painted at LOD k (scale 2^k): a column ray-march builds a ground buffer
// (which ground point every pixel sees), then thousands of procedural strokes are laid down pass after pass
// into float pigment buffers, each stroke depositing through a honeycomb paper-tooth height field, exactly like
// a pastel stick that only touches the peaks of the paper. Smudging blurs pigment into the tooth.

export const SHEET_W = 1760, SHEET_H = 1320;
export const G11W = 1280, G11H = 1024; // z11 grid
const PX_M = 56.4; // metres per z11 pixel
const EXAG = 1.45;
export const SUN_AZ = 262, SUN_EL = 17;

// ---------------------------------------------------------------- hashing / noise
export function hash3(x, y, z) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(z | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function rngFrom(seed) {
  let s = (seed * 4294967296) >>> 0 || 0x9e3779b9;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}
const smooth = (t) => t * t * (3 - 2 * t);
export function vnoise(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = smooth(x - xi), fy = smooth(y - yi);
  const a = hash3(xi, yi, seed), b = hash3(xi + 1, yi, seed), c = hash3(xi, yi + 1, seed), d = hash3(xi + 1, yi + 1, seed);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}
export function fbm(x, y, seed, oct = 4) {
  let s = 0, a = 0.5, n = 0;
  for (let o = 0; o < oct; o++) { s += vnoise(x, y, seed + o * 17) * a; n += a; x *= 2.03; y *= 2.03; a *= 0.5; }
  return s / n;
}
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const sstep = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- colours
const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const ramp = (...hs) => hs.map(hex);
function rampAt(r, t, out) {
  t = clamp01(t) * (r.length - 1);
  const i = Math.min(r.length - 2, t | 0), f = t - i, a = r[i], b = r[i + 1];
  out[0] = a[0] + (b[0] - a[0]) * f; out[1] = a[1] + (b[1] - a[1]) * f; out[2] = a[2] + (b[2] - a[2]) * f;
  return out;
}
const mix3 = (o, c, t) => { o[0] += (c[0] - o[0]) * t; o[1] += (c[1] - o[1]) * t; o[2] += (c[2] - o[2]) * t; return o; };

export const PAPER = hex('#aab3b4'); // warm grey-blue Canson
const R = {
  meadow: ramp('#3b5f88', '#38806e', '#5fae5a', '#9fd067', '#d8ee8e'),
  golden: ramp('#5d5690', '#7f8a5c', '#bdb466', '#ecd57e', '#fff0b4'),
  crop: ramp('#6a5a92', '#9a8a6a', '#d4b46a', '#f2d886', '#fff3c4'),
  forest: ramp('#263f60', '#1f4d4b', '#26634f', '#378457', '#71ad5c'),
  alpine: ramp('#566a92', '#5e9480', '#9cc46e', '#d2dc84', '#f4eeb4'),
  rock: ramp('#7b78b0', '#9c97c2', '#c9b7b4', '#ebcdb6', '#f8e2d2'),
  snow: ramp('#8b90d2', '#b5b2e6', '#e3d6f0', '#fde8ec', '#fffaf6'),
  water: ramp('#2c4598', '#3767bd', '#4f93d6', '#86c6e6', '#e4f4f8'),
  urban: ramp('#655987', '#a48b84', '#d6b8a0', '#f0d6b8', '#fff1dc'),
  sky: ramp('#5a86d8', '#79a6e4', '#a5c9ef', '#d6e2f0', '#f8dcc6'),
  cloud: ramp('#9a9dd6', '#c3b8e2', '#f2d2dc', '#ffe0cc', '#fff6ea'),
  range: ramp('#8f97d2', '#a3a9dc', '#b8b8e2', '#d4c6e0', '#ecd6dc'),
};
const C = {
  lime: hex('#cfe67c'), butter: hex('#f6e08a'), cream: hex('#fff3c4'), peach: hex('#f7c9a0'), pink: hex('#f3bcc6'),
  pinkwhite: hex('#fde9ea'), white: hex('#fffaf0'), violet: hex('#6c5ba8'), ultra: hex('#45509f'), lilac: hex('#c3b4e4'),
  lav: hex('#a497d6'), teal: hex('#2f7a6a'), deep: hex('#1f4a46'), sap: hex('#4b9a56'), yg: hex('#a8d468'),
  terra: hex('#c9563e'), roof2: hex('#b5483c'), roofDark: hex('#7b3a4a'), wall: hex('#fff4e2'), stone: hex('#e3d2bd'),
  turq: hex('#62c3c6'), ceru: hex('#5d9be0'), haze: hex('#b6b2e0'), hazeWarm: hex('#efd0d4'), sheep: hex('#fff5e0'),
  cow: hex('#8b5a43'), dusk: hex('#4b3f7a'), peachSky: hex('#ffd9b0'), gold: hex('#f4cf6e'), dusk2: hex('#8e93cf'),
};

// ---------------------------------------------------------------- paper tooth (256×256, tileable, equalised 0..1)
export function makeTooth(seed = 7) {
  const N = 256, cols = 64, rows = 74, ax = N / cols, ay = N / rows;
  const cx = new Float32Array(cols * rows), cy = new Float32Array(cols * rows), ch = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c;
    cx[i] = (c + (r & 1) * 0.5 + (hash3(c, r, seed) - 0.5) * 0.8) * ax;
    cy[i] = (r + (hash3(c, r, seed + 1) - 0.5) * 0.7) * ay;
    ch[i] = hash3(c, r, seed + 2);
  }
  const raw = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const r0 = Math.floor(y / ay);
    let f1 = 1e9, f2 = 1e9, h1 = 0;
    for (let dr = -1; dr <= 1; dr++) {
      const rr = r0 + dr, rw = ((rr % rows) + rows) % rows, oy = (rr - rw) * ay;
      const c0 = Math.floor(x / ax - (rw & 1) * 0.5);
      for (let dc = -1; dc <= 1; dc++) {
        const cc = c0 + dc, cw = ((cc % cols) + cols) % cols, ox = (cc - cw) * ax;
        const i = rw * cols + cw;
        const d = Math.hypot(cx[i] + ox - x - 0.5, cy[i] + oy - y - 0.5);
        if (d < f1) { f2 = f1; f1 = d; h1 = ch[i]; } else if (d < f2) f2 = d;
      }
    }
    const ridge = 1 - sstep(0, 0.42 * ax, f2 - f1);
    const pit = sstep(0, 0.62 * ax, f1);
    const fib = vnoise(x * 0.9, y * 0.35, seed + 9) * 0.5 + vnoise(x * 0.31, y * 1.1, seed + 11) * 0.5;
    raw[y * N + x] = ridge * 0.2 + pit * 0.26 + fib * 0.5 + h1 * 0.16 + hash3(x, y, seed + 5) * 0.12;
  }
  // make tileable fibres: blend wrap seams of the noise part is unnecessary (low amplitude); equalise
  const idx = Array.from(raw.keys()).sort((a, b) => raw[a] - raw[b]);
  const T = new Float32Array(N * N);
  for (let k = 0; k < idx.length; k++) T[idx[k]] = k / (idx.length - 1);
  return T;
}

// the same paper seen closer: a 2× magnified, re-equalised 512² tile used for the deep zoom levels
let TOOTH2 = null;
function tooth2(T) {
  if (TOOTH2 && TOOTH2.src === T) return TOOTH2.t;
  const N = 512, out = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = x / 2, fy = y / 2, x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0;
    const a = T[(y0 & 255) * 256 + (x0 & 255)], b = T[(y0 & 255) * 256 + ((x0 + 1) & 255)];
    const c = T[((y0 + 1) & 255) * 256 + (x0 & 255)], d = T[((y0 + 1) & 255) * 256 + ((x0 + 1) & 255)];
    out[y * N + x] = (a + (b - a) * ax) * (1 - ay) + (c + (d - c) * ax) * ay + hash3(x, y, 3) * 0.04;
  }
  const idx = Array.from(out.keys()).sort((p, q) => out[p] - out[q]);
  const t = new Float32Array(N * N);
  for (let k = 0; k < idx.length; k++) t[idx[k]] = k / (idx.length - 1);
  TOOTH2 = { src: T, t };
  return t;
}

// ---------------------------------------------------------------- streak table (stick texture across a stroke)
const STREAK = new Float32Array(1024);
{
  let v = 0.5;
  for (let i = 0; i < 1024; i++) { v += (hash3(i, 3, 99) - 0.5) * 0.55; v = v * 0.86 + 0.5 * 0.14; STREAK[i] = v; }
  let mn = 1e9, mx = -1e9; for (const s of STREAK) { mn = Math.min(mn, s); mx = Math.max(mx, s); }
  for (let i = 0; i < 1024; i++) STREAK[i] = (STREAK[i] - mn) / (mx - mn);
}

// ---------------------------------------------------------------- the world
export function createWorld({ height, ground, rivers, places }) {
  // height: RGBA Uint8 (1280×1024) terrarium R,G + B = outside-distance*4 ; ground: RGBA (2560×2048) R cls G tone B shadow
  const N = G11W * G11H;
  const H = new Float32Array(N), OUTD = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    H[i] = height[i * 4] * 256 + height[i * 4 + 1] - 32768;
    OUTD[i] = height[i * 4 + 2] / 4;
    // the land beyond the outline falls steeply away, so only the territory stands up in the picture
    // beyond the Cadí (south) it falls steeply away, so only the territory stands against the sky;
    // elsewhere the land runs on a little and the drawing simply dissolves into the paper
    if (OUTD[i] > 2 && i / G11W > 560) H[i] -= (OUTD[i] - 2) * 70 * Math.min(1, (i / G11W - 560) / 60);
    H[i] = 1000 + (H[i] - 1000) * EXAG; // a painter's vertical exaggeration
  }
  const GW = G11W * 2, GH = G11H * 2;
  const CLS = new Uint8Array(GW * GH), TONE = new Uint8Array(GW * GH), SHD = new Uint8Array(GW * GH);
  for (let i = 0; i < GW * GH; i++) { CLS[i] = ground[i * 4]; TONE[i] = ground[i * 4 + 1]; SHD[i] = ground[i * 4 + 2]; }

  const hAt = (x, y) => {
    if (x < 0) x = 0; else if (x > G11W - 1.001) x = G11W - 1.001;
    if (y < 0) y = 0; else if (y > G11H - 1.001) y = G11H - 1.001;
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * G11W + x0;
    const a = H[i] + (H[i + 1] - H[i]) * fx, b = H[i + G11W] + (H[i + G11W + 1] - H[i + G11W]) * fx;
    return a + (b - a) * fy;
  };
  const outAt = (x, y) => {
    const xi = Math.max(0, Math.min(G11W - 1, Math.round(x))), yi = Math.max(0, Math.min(G11H - 1, Math.round(y)));
    return OUTD[yi * G11W + xi];
  };

  // ---- camera: looking south over the valley, evening sun from the right (west)
  const A = (186 * Math.PI) / 180;
  const CAMD = +(globalThis.CAMD ?? 640), CAMZ = +(globalThis.CAMZ ?? 24000), CAMF = +(globalThis.CAMF ?? 1130), CAMHY = +(globalThis.CAMHY ?? -120);
  const fwd = [Math.sin(A), -Math.cos(A)], right = [Math.cos(A), Math.sin(A)];
  const cam = { x: 668 - fwd[0] * CAMD, y: 450 - fwd[1] * CAMD, z: CAMZ, F: CAMF, cx: SHEET_W * 0.5, hy: CAMHY };
  const LAT = +(globalThis.CAMLAT ?? -80); cam.x += right[0] * LAT; cam.y += right[1] * LAT;
  const project = (gx, gy, h, out) => {
    const dx = gx - cam.x, dy = gy - cam.y;
    const d = dx * fwd[0] + dy * fwd[1], l = dx * right[0] + dy * right[1];
    out[0] = cam.cx + (cam.F * l) / d;
    out[1] = cam.hy + (cam.F * (cam.z - h)) / (d * PX_M);
    out[2] = d;
    return out;
  };
  const depthOf = (gx, gy) => (gx - cam.x) * fwd[0] + (gy - cam.y) * fwd[1];
  const D_NEAR = 200, D_FAR = 2600;

  // Light (toward the sun) in grid coords (x east, y south, z up)
  const az = (SUN_AZ * Math.PI) / 180, el = (SUN_EL * Math.PI) / 180;
  const LX = Math.sin(az) * Math.cos(el), LY = Math.cos(az) * Math.cos(el), LZ = Math.sin(el);

  // ---- ground attributes at a ground point
  const at = { h: 0, hr: 0, nx: 0, ny: 0, nz: 1, slope: 0, cls: 0, tone: 0, shadow: 1, lit: 0.5, d: 0, out: 0, haze: 0 };
  function attr(gx, gy) {
    const h = hAt(gx, gy);
    const e = 0.7;
    const dzx = (hAt(gx + e, gy) - hAt(gx - e, gy)) / (2 * e * PX_M);
    const dzy = (hAt(gx, gy + e) - hAt(gx, gy - e)) / (2 * e * PX_M);
    const inv = 1 / Math.sqrt(dzx * dzx + dzy * dzy + 1);
    at.h = h; const hr = 1000 + (h - 1000) / EXAG; at.hr = hr; at.nx = -dzx * inv; at.ny = -dzy * inv; at.nz = inv;
    at.slope = Math.acos(inv);
    const X = Math.max(0, Math.min(GW - 1, Math.round(gx * 2 - 0.5))), Y = Math.max(0, Math.min(GH - 1, Math.round(gy * 2 - 0.5)));
    const gi = Y * GW + X;
    let cls = CLS[gi];
    at.out = outAt(gx, gy);
    if (!cls) cls = at.out < 0.5 ? 1 : hr > 2250 ? 6 : vnoise(gx / 9, gy / 9, 5) + (hr - 1500) / 1500 > 0.62 ? 2 : 1; // outside: plausible continuation
    if (cls === 2 && hr > 2000 && at.slope > 0.62) cls = 3; // limestone walls above the forest
    // summer snow: north-facing hollows of the highest massifs
    if (hr > 2480 && at.ny < -0.18 && (cls === 3 || cls === 6) && fbm(gx * 0.35, gy * 0.35, 41, 3) + (hr - 2480) / 1400 > 0.66) cls = 8;
    at.cls = cls;
    at.tone = TONE[gi] / 255;
    at.shadow = SHD[gi] / 255;
    const lam = at.nx * LX + at.ny * LY + at.nz * LZ;
    let lit = 0.64 + (lam - LZ) * 1.15;
    lit = clamp01(lit) * (0.4 + 0.6 * at.shadow);
    at.lit = clamp01(lit + 0.04);
    at.d = depthOf(gx, gy);
    at.haze = Math.min(0.85, Math.pow(clamp01((at.d - 560) / 1050), 1.25) * 0.62 + sstep(2, 30, at.out) * 0.2);
    return at;
  }

  // ---- places → sheet positions
  const tmp = [0, 0, 0];
  const lngLatToG = (lng, lat) => {
    const n = 2 ** 11, x = ((lng + 180) / 360) * n, s = Math.sin((lat * Math.PI) / 180);
    const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
    return [(x - 1032) * 256, (y - 755) * 256];
  };
  const pl = places.map((f) => {
    const p = f.properties; const [gx, gy] = lngLatToG(...f.geometry.coordinates);
    const h = hAt(gx, gy); project(gx, gy, h, tmp);
    return { name: p.name, pri: p.priority, kind: p.kind, alt: p.altitude ?? Math.round((1000 + (h - 1000) / EXAG) / 5) * 5, altEst: p.altitude == null,
      desc: p.description, muni: p.municipality, gx, gy, h, x: tmp[0], y: tmp[1], d: tmp[2], vis: true };
  });
  const riv = rivers.map((r) => r.map(([x, y, a]) => [x, y, a]));

  return { H, hAt, attr, project, depthOf, cam, fwd, right, D_NEAR, D_FAR, places: pl, rivers: riv, outAt, lngLatToG };
}

// ---------------------------------------------------------------- ground buffer for a region at LOD k
// For every pixel: which ground point it sees (gx, gy), NaN = sky. Region in LOD pixels.
export function groundBuffer(world, k, rx, ry, rw, rh) {
  const s = 2 ** k, { cam, fwd, right, hAt, outAt } = world;
  const GX = new Float32Array(rw * rh).fill(NaN), GY = new Float32Array(rw * rh).fill(NaN);
  const stepK = 0.0017 / s;
  for (let c = 0; c < rw; c++) {
    const X = (rx + c + 0.5) / s;
    const kx = (X - cam.cx) / cam.F;
    const dx = fwd[0] + kx * right[0], dy = fwd[1] + kx * right[1];
    let ybuf = rh, pY = 1e9, pgx = 0, pgy = 0;
    for (let d = world.D_NEAR; d < world.D_FAR; d += d * stepK + 0.02) {
      const gx = cam.x + dx * d, gy = cam.y + dy * d;
      if (gy > 560 && outAt(gx, gy) > 11) { pY = 1e9; continue; } // beyond the Cadí: nothing stands there
      const h = hAt(gx, gy);
      const Y = (cam.hy + (cam.F * (cam.z - h)) / (d * PX_M)) * s - ry;
      if (Y < ybuf) {
        const top = Math.max(0, Math.ceil(Y - 0.5));
        const span = pY - Y;
        for (let j = Math.min(rh - 1, Math.ceil(ybuf - 0.5) - 1); j >= top; j--) {
          const t = span > 1e-6 && span < 1e8 ? Math.min(1, (j + 0.5 - Y) / span) : 0;
          const i = j * rw + c;
          GX[i] = gx + (pgx - gx) * t; GY[i] = gy + (pgy - gy) * t;
        }
        ybuf = Y;
        if (ybuf <= 0) break;
      }
      pY = Y; pgx = gx; pgy = gy;
    }
  }
  return { GX, GY };
}

// ---------------------------------------------------------------- sky model (sheet coords, LOD0 units)
const CLOUDS = (() => {
  // towering cumulus: [centre x, base y, width, height, seed]
  const defs = [[300, 320, 360, 330, 1], [930, 330, 300, 290, 2], [1450, 320, 380, 330, 3], [640, 140, 150, 70, 4], [1200, 120, 190, 80, 5], [70, 170, 180, 90, 6], [1700, 150, 170, 80, 7]];
  return defs.map(([x, base, w, h, sd]) => {
    const r = rngFrom(hash3(sd, 1, 77)); const bumps = [];
    const n = 7 + ((r() * 4) | 0);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, bx = x + (t - 0.5) * w * 0.9 + (r() - 0.5) * w * 0.1;
      const peak = Math.sin(Math.PI * Math.min(1, Math.max(0, t * 1.05 - 0.02))) ** 0.8;
      const rad = (0.17 + 0.16 * r()) * w * (0.55 + 0.6 * peak);
      bumps.push([bx, base - h * peak * (0.55 + 0.35 * r()) + rad * 0.55, rad]);
    }
    // a few secondary cauliflower bumps on top
    for (let i = 0; i < 5; i++) {
      const b = bumps[1 + ((r() * (n - 2)) | 0)];
      bumps.push([b[0] + (r() - 0.5) * b[2], b[1] - b[2] * (0.5 + 0.3 * r()), b[2] * (0.35 + 0.25 * r())]);
    }
    return { x, base, w, h, bumps };
  });
})();
// returns density (0..1) and lighting (0..1) for a cloud point
const cloudOut = { dens: 0, light: 0.5, tx: 1, ty: 0, vert: 0 };
function cloudAt(x, y) {
  let best = 0, bl = 0.5, tx = 1, ty = 0, bv = 0;
  let wob = -1;
  for (const cl of CLOUDS) {
    if (x < cl.x - cl.w * 0.75 || x > cl.x + cl.w * 0.75 || y > cl.base + 30 || y < cl.base - cl.h * 1.6) continue;
    const flat = sstep(cl.base + 14, cl.base - 22, y);
    if (wob < 0) wob = (fbm(x * 0.03, y * 0.03, 5, 3) - 0.5) * 0.35;
    for (const [bx, by, r] of cl.bumps) {
      const dx = x - bx, dy = y - by;
      if (dx > r * 1.2 || dx < -r * 1.2 || dy > r * 1.2 || dy < -r * 1.2) continue;
      const dd = Math.sqrt(dx * dx + dy * dy);
      const edge = (r - dd) / r + wob;
      const dens = sstep(-0.05, 0.35, edge) * flat;
      if (dens > best) {
        best = dens;
        const nx = dx / (dd + 1e-3), ny = dy / (dd + 1e-3);
        const lam = nx * 0.6 + ny * -0.8; // sun upper right, tops catch the light
        const vert = clamp01((cl.base - y) / (cl.h * 0.9));
        bl = clamp01(0.6 + lam * 0.36 + vert * 0.3 - (1 - vert) * 0.22); bv = vert;
        tx = -ny; ty = nx;
      }
    }
  }
  cloudOut.dens = best; cloudOut.light = bl; cloudOut.tx = tx; cloudOut.ty = ty; cloudOut.vert = bv;
  return cloudOut;
}
function skyColor(x, y, out) {
  const v = clamp01((y + 30) / 520);
  rampAt(R.sky, Math.pow(v, 1.15), out);
  // warm glow toward the sun (right / west), cooler lilac to the east
  const sunW = clamp01((x - 900) / 900) * sstep(0.35, 1, v);
  mix3(out, C.peachSky, sunW * 0.6);
  const east = clamp01((700 - x) / 700) * sstep(0.4, 1, v);
  mix3(out, C.lilac, east * 0.3);
  return out;
}
// distant hazy ranges behind the Cadí (sheet y of the ridge top for x)
function rangeTop(x, layer) {
  // rounded, hazy pre-Pyrenean ranges seen far beyond the Cadí
  const base = layer ? 455 : 430, sp = layer ? 170 : 240;
  const t = Math.floor(x / sp);
  let m = 0;
  for (let i = t - 2; i <= t + 2; i++) {
    const xc = (i + hash3(i, layer, 808)) * sp, hgt = (layer ? 18 : 26) + (layer ? 30 : 46) * hash3(i, layer, 809);
    const wdt = sp * (0.55 + 0.5 * hash3(i, layer, 810));
    const u = (x - xc) / wdt;
    if (u > -1 && u < 1) { const v = hgt * Math.pow(Math.cos(u * Math.PI / 2), 1.6); if (v > m) m = v; }
  }
  return base - m - (fbm(x / 40, layer * 5.3, 62 + layer, 3) - 0.5) * 10;
}

// deckled sheet margin (LOD0 coords) → 0..1 keep probability
function margin(x, y) {
  const e = Math.min(x, y, SHEET_W - x, SHEET_H - y);
  const wob = 26 + 26 * fbm((x + y) * 0.012, (x - y) * 0.012, 13, 4);
  return sstep(wob, wob + 26, e);
}

// ---------------------------------------------------------------- the canvas being painted
function makeBuf(w, h, ox, oy, big) {
  const n = w * h;
  const P = new Float32Array(n * 3), A = new Float32Array(n), RUB = new Float32Array(n);
  return { w, h, ox, oy, P, A, RUB, land: new Uint8Array(n), tm: big ? 511 : 255, ts: big ? 9 : 8 };
}

// stroke: {x,y,a,len,wid,p,r,g,b,bend,op,clip,seed}
function raster(buf, T, s) {
  const { w, h, P, A, RUB, land, ox, oy, tm, ts } = buf;
  const ux = Math.cos(s.a), uy = Math.sin(s.a);
  const hl = s.len * 0.5, hw = s.wid * 0.5, bend = s.bend;
  const ex = Math.abs(ux) * hl + Math.abs(uy) * (hw + Math.abs(bend)) + 1;
  const ey = Math.abs(uy) * hl + Math.abs(ux) * (hw + Math.abs(bend)) + 1;
  const x0 = Math.max(0, Math.floor(s.x - ex)), x1 = Math.min(w - 1, Math.ceil(s.x + ex));
  const y0 = Math.max(0, Math.floor(s.y - ey)), y1 = Math.min(h - 1, Math.ceil(s.y + ey));
  if (x0 > x1 || y0 > y1) return;
  const inv4 = 4 / (s.len * s.len), invLen = 1 / s.len;
  const ss = 22 / Math.max(2, s.wid), so = ((s.seed * 1013) | 0) & 1023;
  const pr = s.p, op = s.op, cr = s.r, cg = s.g, cb = s.b, clip = s.clip;
  const tail = 0.62 + (s.seed % 1) * 0.25;
  for (let y = y0; y <= y1; y++) {
    const dy = y + 0.5 - s.y, row = y * w, trow = ((y + oy) & tm) << ts;
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - s.x;
      const u = dx * ux + dy * uy;
      if (u < -hl || u > hl) continue;
      let v = -dx * uy + dy * ux;
      v -= bend * (1 - u * u * inv4);
      const av = v < 0 ? -v : v;
      if (av > hw) continue;
      // rounded, tapered stick: flat body, soft rounded ends
      const uq = u * u * inv4, hwu = hw * Math.sqrt(1 - uq * uq * uq);
      if (av > hwu) continue;
      const p = row + x;
      if (clip === 1 && !land[p]) continue;
      if (clip === 2 && land[p]) continue;
      const soft = hwu * 0.55 + 0.9, edge = Math.min(1, (hwu - av) / soft);
      const tu = (u + hl) * invLen;
      const sv = (v + hw) * ss + so, si = sv | 0, sf = sv - si;
      const st = STREAK[si & 1023] * (1 - sf) + STREAK[(si + 1) & 1023] * sf;
      let taper = tu < 0.2 ? tu / 0.2 : tu > tail ? (1 - tu) / (1 - tail) : 1;
      taper = taper * 1.3 + (st - 0.55) * 0.5;
      if (taper <= 0) continue;
      if (taper > 1) taper = 1;
      const I = pr * edge * taper * (0.74 + 0.42 * st);
      const a = A[p], rub = RUB[p];
      RUB[p] = rub + I * 0.07; // every pass of the stick packs a little dust deeper into the tooth
      let d = (I + T[trow | ((x + ox) & tm)] * 0.8 + a * 0.2 + (rub < 0.42 ? rub : 0.42) - 1.0) * 2.5;
      const dust = I * 0.17; // loose pigment dust settles into the pits too
      if (d < dust) d = dust;
      if (d > 1) d = 1;
      d *= op;
      const q = p * 3, nd = 1 - d;
      P[q] = P[q] * nd + cr * d; P[q + 1] = P[q + 1] * nd + cg * d; P[q + 2] = P[q + 2] * nd + cb * d;
      A[p] = a + (1 - a) * d;
    }
  }
}

// separable box blur of one channel (stride) into tmp, then mix back by weight W
function blurMix(buf, rx, ry, weight, push) {
  // restrict the work to the rows that carry any weight
  const { w: W0, h: H0 } = buf;
  let y0 = H0, y1 = -1;
  for (let y = 0; y < H0; y++) { const r0 = y * W0; for (let x = 0; x < W0; x++) if (weight[r0 + x]) { if (y < y0) y0 = y; y1 = y; break; } }
  if (y1 < 0) return;
  y0 = Math.max(0, y0 - ry * 2); y1 = Math.min(H0 - 1, y1 + ry * 2);
  const sub = { w: W0, h: y1 - y0 + 1, P: buf.P.subarray(y0 * W0 * 3, (y1 + 1) * W0 * 3), A: buf.A.subarray(y0 * W0, (y1 + 1) * W0) };
  blurMixRows(sub, rx, ry, weight.subarray(y0 * W0, (y1 + 1) * W0), push);
}
function blurMixRows(buf, rx, ry, weight, push) {
  const { w, h, P, A } = buf, n = w * h;
  const tmp = new Float32Array(n), line = new Float32Array(Math.max(w, h));
  const chans = [[P, 3, 0], [P, 3, 1], [P, 3, 2], [A, 1, 0]];
  for (const [arr, st, off] of chans) {
    for (let i = 0; i < n; i++) tmp[i] = arr[i * st + off];
    for (let pass = 0; pass < 2; pass++) {
      if (rx > 0) for (let y = 0; y < h; y++) {
        const r0 = y * w; let acc = 0; const div = 2 * rx + 1;
        for (let x = -rx; x <= rx; x++) acc += tmp[r0 + Math.min(w - 1, Math.max(0, x))];
        for (let x = 0; x < w; x++) { line[x] = acc / div; acc += tmp[r0 + Math.min(w - 1, x + rx + 1)] - tmp[r0 + Math.max(0, x - rx)]; }
        for (let x = 0; x < w; x++) tmp[r0 + x] = line[x];
      }
      if (ry > 0) for (let x = 0; x < w; x++) {
        let acc = 0; const div = 2 * ry + 1;
        for (let y = -ry; y <= ry; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
        for (let y = 0; y < h; y++) { line[y] = acc / div; acc += tmp[Math.min(h - 1, y + ry + 1) * w + x] - tmp[Math.max(0, y - ry) * w + x]; }
        for (let y = 0; y < h; y++) tmp[y * w + x] = line[y];
      }
    }
    for (let i = 0; i < n; i++) {
      const wt = weight[i]; if (!wt) continue;
      const q = i * st + off; arr[q] += (tmp[i] - arr[q]) * wt;
    }
  }
  // rubbing pushes pigment into the tooth
  for (let i = 0; i < n; i++) {
    const wt = weight[i]; if (!wt) continue;
    const a = A[i], na = Math.min(1, a + (1 - a) * push * wt * Math.min(1, a * 2.2));
    if (a > 1e-4) { const f = na / a, q = i * 3; P[q] *= f; P[q + 1] *= f; P[q + 2] *= f; }
    A[i] = na;
  }
}

// compose pigment over paper → RGBA bytes (cropped to [cx,cy,cw,ch] of the buffer)
export function compose(buf, T, out, cx, cy, cw, ch) {
  const { w, P, A, ox, oy, tm, ts } = buf;
  const pr = PAPER[0] * 255, pg = PAPER[1] * 255, pb = PAPER[2] * 255;
  for (let y = 0; y < ch; y++) {
    const by = y + cy, gy = (by + oy) & tm, gy1 = (by + oy + 1) & tm, gym = (by + oy - 1) & tm;
    for (let x = 0; x < cw; x++) {
      const bx = x + cx, p = by * w + bx, gx = (bx + ox) & tm;
      const t = T[(gy << ts) | gx];
      const emb = (T[(gym << ts) | ((gx - 1) & tm)] - T[(gy1 << ts) | ((gx + 1) & tm)]) * 0.07;
      const a = A[p], q = p * 3;
      const paper = (0.8 + 0.26 * t + emb) * (1 - a);
      const grain = 255 * (0.965 + 0.06 * t + emb * 0.6);
      const o = (y * cw + x) * 4;
      out[o] = pr * paper + P[q] * grain;
      out[o + 1] = pg * paper + P[q + 1] * grain;
      out[o + 2] = pb * paper + P[q + 2] * grain;
      out[o + 3] = 255;
    }
  }
}

// ---------------------------------------------------------------- the painting
// paintRegion(world, T, k, rx, ry, rw, rh, onStage?) → RGBA Uint8ClampedArray rw×rh
// onStage(fraction, composeFn) is called between passes (for the build-up animation at LOD 0).
export function paintRegion(world, T, k, rx, ry, rw, rh, onStage) {
  const s = 2 ** k, M = 64;
  const bx = rx - M, by = ry - M, bw = rw + 2 * M, bh = rh + 2 * M;
  const { GX, GY } = groundBuffer(world, k, bx, by, bw, bh);
  const big = k >= 2;
  const buf = makeBuf(bw, bh, bx, by, big);
  if (big) T = tooth2(T);
  const n = bw * bh;
  for (let i = 0; i < n; i++) if (GX[i] === GX[i]) buf.land[i] = 1;
  const col = [0, 0, 0], col2 = [0, 0, 0], ptmp = [0, 0, 0], ptmp2 = [0, 0, 0];
  const { attr, project, hAt } = world;
  const sz = Math.pow(s, 0.06); // strokes get a touch finer (relative to LOD px) when zoomed in
  let strokes = [];
  const emit = (st) => strokes.push(st);
  const flush = (sortDepth) => {
    if (sortDepth) strokes.sort((a, b) => b.depth - a.depth);
    for (const st of strokes) raster(buf, T, st);
    strokes = [];
  };
  let _t = Date.now();
  const stage = (f) => { if (globalThis.PASTEL_TIMING) { console.log('stage', f, Date.now() - _t); _t = Date.now(); } if (onStage) onStage(f, (out) => compose(buf, T, out, M, M, rw, rh)); };

  // iterate a jittered grid (global LOD px) over the buffer; cb(x, y (buffer coords), rnd)
  const grid = (pass, spacing, cb) => {
    const i0 = Math.floor(bx / spacing) - 1, i1 = Math.ceil((bx + bw) / spacing) + 1;
    const j0 = Math.floor(by / spacing) - 1, j1 = Math.ceil((by + bh) / spacing) + 1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const rnd = rngFrom(hash3(i, j, pass * 31 + k * 7919));
      const x = (i + rnd()) * spacing - bx, y = (j + rnd()) * spacing - by;
      if (x < -M * 0.5 || y < -M * 0.5 || x >= bw + M * 0.5 || y >= bh + M * 0.5) continue;
      cb(x, y, rnd);
    }
  };
  const gAt = (x, y) => {
    const xi = Math.max(0, Math.min(bw - 1, x | 0)), yi = Math.max(0, Math.min(bh - 1, y | 0));
    const i = yi * bw + xi; return GX[i] === GX[i] ? i : -1;
  };
  // screen angle of a ground direction at (gx,gy)
  const angleOf = (gx, gy, h, ddx, ddy) => {
    project(gx, gy, h, ptmp);
    const e = 0.6; project(gx + ddx * e, gy + ddy * e, hAt(gx + ddx * e, gy + ddy * e), ptmp2);
    return Math.atan2(ptmp2[1] - ptmp[1], ptmp2[0] - ptmp[0]);
  };
  const L0 = (x, y) => [(x + bx) / s, (y + by) / s]; // buffer → LOD0 sheet coords

  // land colour for a class & light
  const landColor = (a, l, out) => {
    const glow = (a.cls === 3 || a.cls === 8) ? sstep(2150, 2700, a.hr) * (0.4 + 0.6 * sstep(700, 1200, a.d)) : 0;
    if (glow > 0) l = Math.min(1, l + glow * 0.3);
    switch (a.cls) {
      case 2: rampAt(R.forest, l, out); break;
      case 3: rampAt(R.rock, l, out); break;
      case 4: rampAt(R.urban, l, out); break;
      case 5: rampAt(R.water, 0.35 + l * 0.45, out); break;
      case 6: rampAt(R.alpine, l, out); break;
      case 7: rampAt(R.crop, l, out); break;
      case 8: rampAt(R.snow, l, out); break;
      default: {
        rampAt(R.meadow, l, out);
        const g = sstep(0.42, 0.78, a.tone);
        if (g > 0) { rampAt(R.golden, l, col2); mix3(out, col2, g * 0.75); }
      }
    }
    if (glow > 0) mix3(out, l > 0.45 ? C.peach : C.lilac, glow * 0.38);
    if (l > 0.55 && a.cls !== 5) mix3(out, a.cls === 2 ? C.yg : a.cls === 3 || a.cls === 8 ? C.peach : C.gold, (l - 0.55) * 0.6);
    else if (l < 0.34 && a.cls !== 5) mix3(out, C.dusk2, (0.34 - l) * 0.55);
    if (a.haze > 0) { const hz = l > 0.5 ? C.hazeWarm : C.haze; mix3(out, hz, a.haze * (a.cls === 8 ? 0.3 : 1)); }
    return out;
  };
  const keepLand = (a, sx, sy, rnd) => {
    // outside the territory the drawing goes on, looser and paler, so the paper breathes through
    const fade = 0.42 + 0.58 * sstep(26, 0.5, a.out);
    return fade > rnd() && margin(sx, sy) > rnd();
  };
  const inside = (a) => a.out < 3;

  // ================= 1. SKY: broad side strokes, gradient + cumulus masses
  grid(1, 15, (x, y, rnd) => {
    const [sx, sy] = L0(x, y);
    const gi = gAt(x, y);
    if (gi >= 0) return;
    const mg = margin(sx, sy); if (mg < rnd()) return;
    if (sy > 640 + rnd() * 120) return; // the lowest sky is left to the paper
    skyColor(sx + (rnd() - 0.5) * 60, sy + (rnd() - 0.5) * 50, col);
    const c = cloudAt(sx, sy);
    let a = -0.42 + (rnd() - 0.5) * 0.5;
    if (c.dens > 0.05) { rampAt(R.cloud, c.light * 0.85 + rnd() * 0.15, col2); mix3(col, col2, c.dens); a = Math.atan2(c.ty, c.tx) + (rnd() - 0.5) * 0.6; }
    emit({ x, y, a, len: (36 + rnd() * 30) * sz, wid: (13 + rnd() * 8) * sz, p: 0.62 + rnd() * 0.2, r: col[0], g: col[1], b: col[2], bend: (rnd() - 0.5) * 6, op: 0.92, clip: 2, seed: rnd() * 1000 });
  });
  flush(false);
  flush(false);
  stage(0.18);

  // ================= 2. finger smudge: sky & far ranges (strong, horizontal), pushes pigment into the tooth
  {
    const wt = new Float32Array(n);
    for (let i = 0; i < n; i++) if (!buf.land[i]) wt[i] = 0.92;
    blurMix(buf, Math.round(12 * s ** 0.5), Math.round(5 * s ** 0.5), wt, 0.8);
  }
  // cloud modelling strokes (shadow lilac, then lights), tangent to the bumps
  grid(2, 7, (x, y, rnd) => {
    const [sx, sy] = L0(x, y);
    if (gAt(x, y) >= 0) return;
    const c = cloudAt(sx, sy); if (c.dens < 0.2 || margin(sx, sy) < rnd()) return;
    const l = clamp01(c.light + (rnd() - 0.5) * 0.25);
    rampAt(R.cloud, l, col);
    if (l < 0.35 && rnd() < 0.3) mix3(col, C.lav, 0.5);
    if (l > 0.7 && rnd() < 0.3) mix3(col, rnd() < 0.5 ? C.pinkwhite : C.white, 0.5);
    emit({ x, y, a: Math.atan2(c.ty, c.tx) + (rnd() - 0.5) * 0.7, len: (16 + rnd() * 18) * sz, wid: (6 + rnd() * 7) * sz, p: 0.7 + rnd() * 0.22, r: col[0], g: col[1], b: col[2], bend: (rnd() - 0.5) * 5, op: 0.85 * c.dens, clip: 2, seed: rnd() * 1000 });
  });
  flush(false);
  {
    // a light rub over the clouds keeps the strokes but melts their edges
    const wt = new Float32Array(n);
    // cloud coverage sampled on a coarse lattice (cloudAt is not cheap)
    const cs = 6, cw = Math.ceil(bw / cs) + 1, ch = Math.ceil(bh / cs) + 1, cov = new Uint8Array(cw * ch);
    for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
      const sy = (j * cs + by) / s; if (sy > 520) continue;
      cov[j * cw + i] = cloudAt((i * cs + bx) / s, sy).dens > 0.03 ? 1 : 0;
    }
    for (let i = 0; i < n; i++) if (!buf.land[i]) { const x = i % bw, y = (i / bw) | 0; if (cov[((y / cs) | 0) * cw + ((x / cs) | 0)]) wt[i] = 0.4; }
    blurMix(buf, Math.round(3 * s ** 0.5), Math.round(2 * s ** 0.5), wt, 0.2);
  }
  // distant hazy ranges behind the Cadí
  grid(3, 6, (x, y, rnd) => {
    const [sx, sy] = L0(x, y);
    if (gAt(x, y) >= 0) return;
    if (margin(sx, sy) < rnd()) return;
    for (let layer = 1; layer >= 0; layer--) {
      const top = rangeTop(sx, layer);
      if (sy < top - 2 || sy > top + 80 || rnd() > 1.2 - (sy - top) / 70) continue;
      // ridges lit from the right: slope of the silhouette tells the facing
      const sl = rangeTop(sx + 6, layer) - rangeTop(sx - 6, layer);
      const depthIn = clamp01((sy - top) / 70);
      const lit = clamp01(0.42 + sl * 0.05 + (fbm(sx / 60, sy / 40, 71 + layer, 3) - 0.5) * 0.5 - depthIn * 0.25);
      rampAt(R.range, layer ? 0.1 + lit * 0.55 : 0.3 + lit * 0.55, col);
      mix3(col, skyColor(sx, sy, col2), layer ? 0.3 : 0.5);
      const ang = sl > 0 ? -1.15 : -1.95;
      emit({ x, y, a: ang + (rnd() - 0.5) * 0.4, len: (12 + rnd() * 12) * sz, wid: (5 + rnd() * 4) * sz, p: 0.7 + rnd() * 0.2, r: col[0], g: col[1], b: col[2], bend: 0, op: 0.9, clip: 2, seed: rnd() * 1000 });
      break;
    }
  });
  flush(false);
  {
    const wt = new Float32Array(n);
    for (let i = 0; i < n; i++) if (!buf.land[i]) { const sy = ((i / bw | 0) + by) / s; if (sy > 330 && sy < 640) wt[i] = 0.45; }
    blurMix(buf, Math.round(2 * s ** 0.5), Math.round(1 * s ** 0.5), wt, 0.3);
  }
  // crisp lights on cloud tops after blending
  grid(4, 11, (x, y, rnd) => {
    const [sx, sy] = L0(x, y);
    if (gAt(x, y) >= 0) return;
    const c = cloudAt(sx, sy); if (c.dens < 0.55 || rnd() > 0.55 || margin(sx, sy) < rnd()) return;
    let cc;
    if (c.light > 0.62) cc = rnd() < 0.6 ? C.white : C.pinkwhite;
    else if (c.light < 0.42 && c.vert < 0.3 && rnd() < 0.5) cc = rnd() < 0.6 ? C.lilac : hex('#aab0e0');
    else return;
    emit({ x, y, a: Math.atan2(c.ty, c.tx) + (rnd() - 0.5) * 0.4, len: (18 + rnd() * 16) * sz, wid: (7 + rnd() * 5) * sz, p: 0.78 + rnd() * 0.15, r: cc[0], g: cc[1], b: cc[2], bend: (rnd() - 0.5) * 3, op: 0.55, clip: 2, seed: rnd() * 1000 });
  });
  flush(false);
  stage(0.3);

  // ================= 3. LAND underlayer: broad side-of-stick masses
  grid(10, 15, (x, y, rnd) => {
    const gi = gAt(x, y); if (gi < 0) return;
    const [sx, sy] = L0(x, y);
    const a = attr(GX[gi], GY[gi]);
    if (!keepLand(a, sx, sy, rnd)) return;
    landColor(a, a.lit * 0.85 + (rnd() - 0.5) * 0.12, col);
    // contour direction
    let ddx = -a.ny, ddy = a.nx; const m = Math.hypot(ddx, ddy);
    let ang;
    if (m < 0.08) ang = (rnd() - 0.5) * 0.25 + Math.PI * (rnd() < 0.5 ? 0 : 1);
    else ang = angleOf(GX[gi], GY[gi], a.h, ddx / m, ddy / m) + (rnd() - 0.5) * 0.35;
    const ds = Math.min(1.25, Math.max(0.72, Math.sqrt(1000 / a.d)));
    emit({ x, y, a: ang, len: (36 + rnd() * 26) * ds * sz, wid: (15 + rnd() * 8) * ds * sz, p: 0.72 + rnd() * 0.16, r: col[0], g: col[1], b: col[2], bend: (rnd() - 0.5) * 6, op: 0.95, clip: 1, seed: rnd() * 1000, depth: a.d });
  });
  flush(true);
  stage(0.45);

  // ================= 4. LAND form strokes: follow contours (gentle) and fall lines (steep)
  const formPass = (pass, spacing, lenMul, widMul, pres, accentP) => grid(pass, spacing, (x, y, rnd) => {
    const gi = gAt(x, y); if (gi < 0) return;
    const [sx, sy] = L0(x, y);
    const gx = GX[gi], gy = GY[gi];
    const a = attr(gx, gy);
    if (!keepLand(a, sx, sy, rnd)) return;
    const l = clamp01(a.lit + (rnd() - 0.5) * 0.17);
    landColor(a, l, col);
    // pure accents: violet/ultramarine in the shadows, lime/butter in the light
    if (rnd() < accentP) {
      let acc = null;
      if (l < 0.3) acc = rnd() < (a.cls === 2 ? 0.85 : 0.6) ? null : rnd() < 0.5 ? C.violet : a.cls === 2 ? C.dusk : C.ultra;
      else if (l > 0.7) acc = a.cls === 3 || a.cls === 8 ? (rnd() < 0.5 ? C.pink : C.peach) : a.cls === 2 ? C.sap : rnd() < 0.5 ? C.lime : C.butter;
      else if (a.cls === 1 || a.cls === 7) acc = rnd() < 0.5 ? C.yg : C.teal;
      if (acc) mix3(col, acc, 0.42 * (1 - a.haze));
    }
    const steep = a.slope > 0.42;
    let ddx, ddy;
    if (steep && rnd() < 0.62) { ddx = a.nx; ddy = a.ny; } else { ddx = -a.ny; ddy = a.nx; }
    const m = Math.hypot(ddx, ddy);
    let ang;
    if (m < 0.06) {
      // plain: field-wise orientation, mostly horizontal
      ang = (fbm(gx * 0.12, gy * 0.12, 23, 2) - 0.5) * 1.1 + (rnd() - 0.5) * 0.2;
    } else ang = angleOf(gx, gy, a.h, ddx / m, ddy / m) + (rnd() - 0.5) * 0.3;
    const ds = Math.min(1.25, Math.max(0.7, Math.sqrt(1000 / a.d)));
    emit({ x, y, a: ang, len: (9 + rnd() * 10) * lenMul * ds * sz, wid: (2.6 + rnd() * 2.6) * widMul * ds * sz, p: pres + rnd() * 0.25, r: col[0], g: col[1], b: col[2], bend: (rnd() - 0.5) * 5, op: 0.9, clip: 1, seed: rnd() * 1000, depth: a.d });
  });
  formPass(11, 9.5, 1.75, 2.0, 0.68, 0.03);
  flush(true);
  stage(0.58);
  formPass(12, 7.5, 1.4, 1.55, 0.7, 0.04);
  flush(true);
  stage(0.68);

  // ================= 5. soft smudge on the far land (atmosphere)
  {
    const wt = new Float32Array(n);
    for (let i = 0; i < n; i++) if (buf.land[i]) {
      const d = world.depthOf(GX[i], GY[i]);
      wt[i] = 0.32 + sstep(1050, 1550, d) * 0.35;
    }
    blurMix(buf, Math.round(3 * s ** 0.5), Math.round(2 * s ** 0.5), wt, 0.35);
  }

  // ================= 6. crisp tip details: forests, hedgerows, rivers & poplars, villages, flocks
  // 6a. forest: little crowns, dark with a sunny dab to the right (west)
  grid(20, 6 * Math.pow(s, 0.1), (x, y, rnd) => {
    const gi = gAt(x, y); if (gi < 0) return;
    const [sx, sy] = L0(x, y);
    const a = attr(GX[gi], GY[gi]);
    if (a.cls !== 2 || !keepLand(a, sx, sy, rnd) || rnd() < 0.25 + sstep(3, 20, a.out) * 0.6) return;
    const ds = Math.min(1.3, Math.max(0.65, Math.sqrt(1000 / a.d))) * sz;
    const l = a.lit;
    rampAt(R.forest, 0.1 + l * 0.6, col); mix3(col, C.haze, a.haze);
    if (rnd() < 0.1) mix3(col, C.dusk, 0.35);
    const tw = (4 + rnd() * 2) * ds, th = (6 + rnd() * 4) * ds;
    emit({ x, y, a: -Math.PI / 2 + (rnd() - 0.5) * 0.25, len: th, wid: tw, p: 0.8 + rnd() * 0.15, r: col[0], g: col[1], b: col[2], bend: 0, op: 0.9, clip: 1, seed: rnd() * 1000, depth: a.d });
    if (l > 0.25 && rnd() < 0.9) {
      rampAt(R.forest, 0.55 + l * 0.45, col); if (l > 0.7 && rnd() < 0.4) mix3(col, C.yg, 0.6);
      mix3(col, C.hazeWarm, a.haze);
      emit({ x: x + tw * 0.35, y: y - th * 0.18, a: -Math.PI / 2 + 0.35, len: th * 0.55, wid: tw * 0.55, p: 0.85, r: col[0], g: col[1], b: col[2], bend: 0, op: 0.9, clip: 1, seed: rnd() * 1000, depth: a.d - 0.01 });
    }
  });
  flush(true);
  // 6b. hedgerows along field boundaries in the plain, cows & sheep
  grid(21, 3.2, (x, y, rnd) => {
    const gi = gAt(x, y); if (gi < 0) return;
    const [sx, sy] = L0(x, y);
    const gx = GX[gi], gy = GY[gi];
    const a = attr(gx, gy);
    if (!inside(a) || !keepLand(a, sx, sy, rnd)) return;
    const ds = Math.min(1.3, Math.max(0.65, Math.sqrt(1000 / a.d))) * sz;
    const t0 = a.tone, cls0 = a.cls, h0 = a.hr, slope = a.slope, lit = a.lit, d0 = a.d;
    if ((cls0 === 1 || cls0 === 7) && h0 < 1500 && slope < 0.18) {
      const t1 = attr(gx + 0.5, gy).tone, t2 = attr(gx, gy + 0.5).tone;
      const edge = Math.max(Math.abs(t1 - t0), Math.abs(t2 - t0));
      if (edge > 0.1 && rnd() < 0.75) {
        rampAt(R.forest, 0.25 + lit * 0.35, col); mix3(col, C.haze, a.haze);
        const ang = Math.abs(t1 - t0) > Math.abs(t2 - t0) ? -Math.PI / 2 + (rnd() - 0.5) * 0.6 : (rnd() - 0.5) * 0.5;
        emit({ x, y, a: ang, len: (3.2 + rnd() * 2) * ds, wid: (2 + rnd() * 0.8) * ds, p: 0.85, r: col[0], g: col[1], b: col[2], bend: 0, op: 0.9, clip: 1, seed: rnd() * 1000, depth: d0 });
        if (lit > 0.45 && rnd() < 0.5) emit({ x: x + 1.1 * ds, y: y - 1.2 * ds, a: -1.2, len: 2.2 * ds, wid: 1.3 * ds, p: 0.85, r: C.yg[0], g: C.yg[1], b: C.yg[2], bend: 0, op: 0.8, clip: 1, seed: rnd() * 1000, depth: d0 - 0.01 });
      }
    }
    // flocks of sheep on the high pastures, cows in the plain
    const fc = 5;
    const cxk = Math.floor(gx / fc), cyk = Math.floor(gy / fc);
    const isPasture = (cls0 === 6 || cls0 === 1) && h0 > 1550 && h0 < 2450 && slope < 0.32;
    const isPlain = (cls0 === 1 || cls0 === 7) && h0 < 1400 && slope < 0.15;
    if (isPasture || isPlain) {
      const hs = hash3(cxk, cyk, isPasture ? 501 : 502);
      if (hs < (isPasture ? 0.12 : 0.06)) {
        const fx = (cxk + 0.2 + 0.6 * hash3(cxk, cyk, 503)) * fc, fy = (cyk + 0.2 + 0.6 * hash3(cxk, cyk, 504)) * fc;
        const rr = Math.hypot(gx - fx, (gy - fy) * 1.3);
        const rad = (isPasture ? 1.7 : 0.9) * Math.min(1.6, Math.pow(s, 0.25));
        if (rr < rad && rnd() < (isPasture ? 0.75 : 0.35) / Math.sqrt(s) * (1 - rr / rad * 0.5)) {
          const body = isPasture ? C.sheep : rnd() < 0.5 ? C.cow : C.wall;
          const w0 = (isPasture ? 2.2 : 2.6) * ds * Math.pow(s, 0.35);
          emit({ x: x, y: y + w0 * 0.45, a: 0, len: w0 * 1.25, wid: w0 * 0.55, p: 0.8, r: C.violet[0], g: C.violet[1], b: C.violet[2], bend: 0, op: 0.45, clip: 1, seed: rnd() * 1000, depth: d0 });
          emit({ x, y, a: (rnd() - 0.5) * 0.3, len: w0 * 1.2, wid: w0 * 0.8, p: 0.95, r: body[0], g: body[1], b: body[2], bend: 0, op: 1, clip: 1, seed: rnd() * 1000, depth: d0 - 0.01 });
        }
      }
    }
  });
  flush(true);

  // 6c. rivers (water ribbons with glints) & poplar lines along the main ones
  {
    const rp = [0, 0, 0], rq = [0, 0, 0];
    const visible = (gx, gy, X, Y) => {
      const gi = gAt(X, Y); if (gi < 0) return false;
      const ex = GX[gi] - gx, ey = GY[gi] - gy; return ex * ex + ey * ey < 3.5;
    };
    for (const r of world.rivers) {
      const maxAcc = r[r.length - 1][2];
      if (maxAcc < 9000) continue;
      let prev = null;
      for (let i = 0; i < r.length; i++) {
        const [gx, gy, acc] = r[i];
        project(gx, gy, hAt(gx, gy) + 2, rp);
        const X = rp[0] * s - bx, Y = rp[1] * s - by;
        const vis = visible(gx, gy, X, Y);
        const cur = { X, Y, gx, gy, acc, vis, d: rp[2] };
        if (prev && prev.vis && vis) {
          const seg = Math.hypot(X - prev.X, Y - prev.Y);
          if (seg > 0.01 && seg < 60 * s && !(X < -M && prev.X < -M) && !(X > bw + M && prev.X > bw + M) && !(Y < -M && prev.Y < -M) && !(Y > bh + M && prev.Y > bh + M)) {
            const a = attr(gx, gy);
            const ds = Math.min(1.3, Math.max(0.65, Math.sqrt(1000 / a.d)));
            if (acc < 4000) { prev = cur; continue; }
            const wv = Math.min(4, 0.8 + Math.log(acc / 4000) * 0.6) * ds * Math.pow(s, 0.55);
            const ang = Math.atan2(Y - prev.Y, X - prev.X);
            const steps = Math.max(1, Math.ceil(seg / Math.max(1.5, wv * 0.9)));
            for (let k2 = 0; k2 < steps; k2++) {
              const t = (k2 + 0.5) / steps, sx = prev.X + (X - prev.X) * t, sy = prev.Y + (Y - prev.Y) * t;
              const rnd = rngFrom(hash3(Math.round(gx * 10), Math.round(gy * 10), k2 + 900 + k));
              const [L0x, L0y] = L0(sx, sy);
              if (margin(L0x, L0y) < 0.5 || sstep(9, 1.5, a.out) < 0.5) continue;
              const cc = rnd() < 0.5 ? C.ceru : rnd() < 0.55 ? C.turq : hex('#86c3ec');
              rq[0] = cc[0]; rq[1] = cc[1]; rq[2] = cc[2]; mix3(rq, C.haze, a.haze * 0.8);
              emit({ x: sx, y: sy, a: ang + (rnd() - 0.5) * 0.12, len: seg / steps + wv * 2.2, wid: wv * 1.2, p: 0.92, bend: (rnd() - 0.5) * wv * 0.3, r: rq[0], g: rq[1], b: rq[2], op: 0.95, clip: 1, seed: rnd() * 1000, depth: a.d - 0.5 });
              if (rnd() < 0.3) emit({ x: sx, y: sy - wv * 0.15, a: ang, len: wv * 1.6, wid: Math.max(1, wv * 0.4), p: 0.9, r: C.cream[0], g: C.cream[1], b: C.cream[2], bend: 0, op: 0.9, clip: 1, seed: rnd() * 1000, depth: a.d - 0.6 });
              // poplars
              if (acc > 6000 && a.hr < 1350 && rnd() < 0.3 / Math.max(1, steps * 0.25)) {
                const side = rnd() < 0.5 ? -1 : 1;
                const off = (wv * 0.9 + 2.2 * ds) * side;
                const nx = -Math.sin(ang) * off, ny = Math.cos(ang) * off;
                const ph = (4.5 + rnd() * 3) * ds * Math.pow(s, 0.5), pw = (1.9 + rnd() * 0.6) * ds * Math.pow(s, 0.4);
                rampAt(R.forest, 0.45 + a.lit * 0.25, rq);
                emit({ x: sx + nx, y: sy + ny - ph * 0.45, a: -Math.PI / 2, len: ph, wid: pw, p: 0.9, r: rq[0], g: rq[1], b: rq[2], bend: 0, op: 0.95, clip: 1, seed: rnd() * 1000, depth: a.d - 0.7 });
                const lc = a.lit > 0.5 ? C.lime : C.sap;
                emit({ x: sx + nx + pw * 0.3, y: sy + ny - ph * 0.55, a: -Math.PI / 2, len: ph * 0.7, wid: pw * 0.45, p: 0.85, r: lc[0], g: lc[1], b: lc[2], bend: 0, op: 0.9, clip: 1, seed: rnd() * 1000, depth: a.d - 0.71 });
              }
            }
          }
        }
        prev = cur;
      }
    }
    flush(true);
  }

  // 6d. villages: red roofs, white walls, church towers
  {
    const housesAt = (x, y, ds, rnd, d, lit, church) => {
      const w0 = (2.3 + rnd() * 1.4) * ds, hgt = w0 * (0.55 + rnd() * 0.25);
      if (church) {
        // nave + tower
        emit({ x, y, a: 0, len: w0 * 1.9, wid: hgt * 1.3, p: 0.95, r: C.wall[0], g: C.wall[1], b: C.wall[2], bend: 0, op: 1, clip: 1, seed: rnd() * 1000, depth: d });
        emit({ x, y: y - hgt * 0.75, a: 0, len: w0 * 2.0, wid: hgt * 0.6, p: 0.95, r: C.roof2[0], g: C.roof2[1], b: C.roof2[2], bend: 0, op: 1, clip: 1, seed: rnd() * 1000, depth: d - 0.01 });
        const tx = x + w0 * 0.75;
        emit({ x: tx, y: y - hgt * 1.4, a: -Math.PI / 2, len: hgt * 3.4, wid: w0 * 0.6, p: 0.95, r: C.wall[0], g: C.wall[1], b: C.wall[2], bend: 0, op: 1, clip: 0, seed: rnd() * 1000, depth: d - 0.02 });
        emit({ x: tx - w0 * 0.17, y: y - hgt * 1.3, a: -Math.PI / 2, len: hgt * 3, wid: w0 * 0.22, p: 0.8, r: C.lav[0], g: C.lav[1], b: C.lav[2], bend: 0, op: 0.8, clip: 0, seed: rnd() * 1000, depth: d - 0.021 });
        emit({ x: tx, y: y - hgt * 3.2, a: -Math.PI / 2, len: hgt * 0.9, wid: w0 * 0.55, p: 0.95, r: C.roofDark[0], g: C.roofDark[1], b: C.roofDark[2], bend: 0, op: 1, clip: 0, seed: rnd() * 1000, depth: d - 0.022 });
        return;
      }
      // wall (sunny side cream, shade side lavender)
      emit({ x, y, a: 0, len: w0, wid: hgt, p: 0.95, r: C.wall[0], g: C.wall[1], b: C.wall[2], bend: 0, op: 1, clip: 1, seed: rnd() * 1000, depth: d });
      emit({ x: x - w0 * 0.3, y, a: 0, len: w0 * 0.42, wid: hgt * 0.9, p: 0.8, r: C.lav[0], g: C.lav[1], b: C.lav[2], bend: 0, op: lit > 0.4 ? 0.6 : 0.85, clip: 1, seed: rnd() * 1000, depth: d - 0.005 });
      const rc = rnd() < 0.7 ? C.terra : rnd() < 0.5 ? C.roof2 : hex('#a9a2b8');
      emit({ x, y: y - hgt * 0.62, a: (rnd() - 0.5) * 0.1, len: w0 * 1.18, wid: hgt * 0.62, p: 0.95, r: rc[0], g: rc[1], b: rc[2], bend: -hgt * 0.1, op: 1, clip: 1, seed: rnd() * 1000, depth: d - 0.01 });
    };
    // urban fabric from the class map
    grid(30, 3.4 * Math.pow(s, 0.45), (x, y, rnd) => {
      const gi = gAt(x, y); if (gi < 0) return;
      const [sx, sy] = L0(x, y);
      const a = attr(GX[gi], GY[gi]);
      if (a.cls !== 4 || !keepLand(a, sx, sy, rnd) || rnd() < 0.35) return;
      const ds = Math.min(1.3, Math.max(0.65, Math.sqrt(1000 / a.d))) * sz;
      housesAt(x, y, ds * Math.pow(s, 0.45), rnd, a.d, a.lit, false);
    });
    flush(true);
    // each named place gets its own little cluster and church
    for (const p of world.places) {
      const X = p.x * s - bx, Y = p.y * s - by;
      if (X < -M || Y < -M || X > bw + M || Y > bh + M) continue;
      const gi = gAt(X, Y + 2);
      if (gi < 0) continue;
      const ex = GX[gi] - p.gx, ey = GY[gi] - p.gy; if (ex * ex + ey * ey > 9) continue;
      const rnd = rngFrom(hash3(Math.round(p.gx * 100), Math.round(p.gy * 100), 77));
      const a = attr(p.gx, p.gy);
      const ds = Math.min(1.3, Math.max(0.65, Math.sqrt(1000 / a.d))) * sz;
      const nH = Math.round((p.kind === 'town' ? 26 : p.pri >= 3 ? 16 : p.kind === 'village' ? 9 : 4) * Math.pow(s, 0.45));
      const spread = (p.kind === 'town' ? 15 : p.pri >= 3 ? 10 : p.kind === 'village' ? 6.5 : 4) * ds * Math.pow(s, 0.85);
      const hs = [];
      for (let i = 0; i < nH; i++) {
        const ang = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * spread;
        hs.push([X + Math.cos(ang) * rr, Y + Math.sin(ang) * rr * 0.55]);
      }
      hs.sort((u, v) => u[1] - v[1]);
      for (const [hx, hy] of hs) housesAt(hx, hy, ds * Math.pow(s, 0.5), rnd, a.d, a.lit, false);
      if (p.kind !== 'hamlet' && p.kind !== 'isolated_dwelling') housesAt(X + spread * 0.15, Y - 1, ds * Math.pow(s, 0.55) * (p.kind === 'town' ? 1.35 : 1), rnd, a.d - 1, a.lit, true);
      flush(false);
    }
  }
  stage(0.85);

  // ================= 7. bold highlights of pure light colour
  grid(40, 12, (x, y, rnd) => {
    const gi = gAt(x, y); if (gi < 0) return;
    const [sx, sy] = L0(x, y);
    const a = attr(GX[gi], GY[gi]);
    if (!keepLand(a, sx, sy, rnd)) return;
    const l = a.lit; let cc = null, len = 1, wid = 1;
    if ((a.cls === 1 || a.cls === 6 || a.cls === 7) && l > 0.68 && a.slope < 0.3 && rnd() < (l - 0.66) * 0.9) { cc = rnd() < 0.3 ? C.lime : rnd() < 0.6 ? C.gold : C.butter; len = 16 + rnd() * 12; wid = 5 + rnd() * 3; }
    else if (a.cls === 8 && l > 0.45 && rnd() < 0.35) { cc = rnd() < 0.5 ? C.pinkwhite : C.white; len = 12 + rnd() * 10; wid = 4.5 + rnd() * 3; }
    else if (a.cls === 3 && l > 0.7 && a.hr > 2300 && rnd() < 0.18) { cc = rnd() < 0.5 ? C.pink : C.peach; len = 14 + rnd() * 10; wid = 5 + rnd() * 3; }
    else if (a.cls === 5 && rnd() < 0.5) { cc = rnd() < 0.5 ? C.white : hex('#bfe6f2'); len = 4 + rnd() * 6; wid = 1.4 + rnd(); }
    else if ((a.cls === 1 || a.cls === 6) && l < 0.22 && rnd() < 0.05) { cc = C.dusk2; len = 18 + rnd() * 12; wid = 6 + rnd() * 3; }
    if (!cc) return;
    col[0] = cc[0]; col[1] = cc[1]; col[2] = cc[2]; mix3(col, C.hazeWarm, a.haze * 0.6);
    let ddx = -a.ny, ddy = a.nx; const m = Math.hypot(ddx, ddy);
    const ang = m < 0.06 || a.cls === 5 ? (rnd() - 0.5) * 0.3 : angleOf(GX[gi], GY[gi], a.h, ddx / m, ddy / m) + (rnd() - 0.5) * 0.3;
    const ds = Math.min(1.25, Math.max(0.7, Math.sqrt(1000 / a.d))) * sz;
    emit({ x, y, a: ang, len: len * ds, wid: wid * ds, p: 0.78 + rnd() * 0.2, r: col[0], g: col[1], b: col[2], bend: (rnd() - 0.5) * 2, op: 0.95, clip: 1, seed: rnd() * 1000, depth: a.d });
  });
  flush(true);

  // ================= 8. fixative speckles
  grid(50, 11, (x, y, rnd) => {
    if (rnd() > 0.32) return;
    const xi = x | 0, yi = y | 0; if (xi < 0 || yi < 0 || xi >= bw || yi >= bh) return;
    const p = yi * bw + xi; const a0 = buf.A[p]; if (a0 < 0.3) return;
    const rad = 0.6 + rnd() * 1.1, dark = 0.72 + rnd() * 0.12;
    for (let yy = Math.max(0, yi - 2); yy <= Math.min(bh - 1, yi + 2); yy++) for (let xx = Math.max(0, xi - 2); xx <= Math.min(bw - 1, xi + 2); xx++) {
      const dd = Math.hypot(xx - x, yy - y); if (dd > rad) continue;
      const q = yy * bw + xx, f = 1 - (1 - dark) * (1 - dd / rad);
      buf.P[q * 3] *= f; buf.P[q * 3 + 1] *= f; buf.P[q * 3 + 2] *= f;
    }
  });

  const out = new Uint8ClampedArray(rw * rh * 4);
  compose(buf, T, out, M, M, rw, rh);
  if (onStage) onStage(1, null);
  return out;
}

// visibility of each place in the LOD0 view (not hidden behind a ridge)
export function placeVisibility(world) {
  for (const p of world.places) {
    const x = Math.round(p.x), y = Math.round(p.y);
    if (x < 0 || y < 0 || x >= SHEET_W || y >= SHEET_H) { p.vis = false; continue; }
    const { GX, GY } = groundBuffer(world, 0, x, y, 1, 1);
    const ex = GX[0] - p.gx, ey = GY[0] - p.gy;
    p.vis = GX[0] === GX[0] && ex * ex + ey * ey < 16;
  }
}
