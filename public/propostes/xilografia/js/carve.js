// Carves the woodblocks: projects the real terrain into an oblique bird's-eye view from the south-west and
// cuts nine block masks (eight colour blocks + the keyblock) into three RGB canvases:
//   layer 0: R groc   G cel    B verd
//   layer 1: R ocre   G lila   B blau
//   layer 2: R bosc   G teula  B clau (keyblock)
import { W, H, MPP } from './data.js';
import { hash1, hash2, vnoise, fbm, clamp, smooth, mix, rng } from './noise.js';

export const SW = 1536, SH = 3072;
export const BLOCKS = ['groc', 'cel', 'verd', 'ocre', 'lila', 'blau', 'bosc', 'teula', 'clau'];

// ---------------------------------------------------------------- projection
export const VIEW = {
  ox: 392, oy: 700,          // mosaic px of the reference point (d = 0)
  heading: 50,               // looking north-east, up the valley
  k0: 0.1275, d1: 16500,     // lateral sheet px per metre at d = 0, and its falloff
  // ground line: sheet-height fraction where the valley floor (hBase) at depth d (km) lands
  ground: [[-12, 1.2], [0, 0.99], [3.5, 0.88], [9.2, 0.77], [23.3, 0.585], [28.9, 0.52], [35.7, 0.455], [41, 0.415], [55, 0.36], [90, 0.3], [200, 0.25]],
  hBase: 1000,
  ex: [[-5, 1.4], [5, 1.6], [18, 2.8], [28, 5.2], [36, 6.6], [60, 7.2], [200, 7.5]], // vertical exaggeration vs lateral scale
  uc: [[0, 0], [8, 0], [33, 4800], [200, 6000]], // centre line drift (km → m)
};

// monotone cubic through control points (Fritsch–Carlson)
function pchip(pts) {
  const n = pts.length, x = pts.map((p) => p[0]), y = pts.map((p) => p[1]);
  const dx = [], m = [], t = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) { dx[i] = x[i + 1] - x[i]; m[i] = (y[i + 1] - y[i]) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : 3 * (dx[i - 1] + dx[i]) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]);
  return (v) => {
    if (v <= x[0]) return y[0] + t[0] * (v - x[0]);
    if (v >= x[n - 1]) return y[n - 1] + t[n - 1] * (v - x[n - 1]);
    let i = 0; while (v > x[i + 1]) i++;
    const h = dx[i], s = (v - x[i]) / h, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * y[i] + (s3 - 2 * s2 + s) * h * t[i] + (-2 * s3 + 3 * s2) * y[i + 1] + (s3 - s2) * h * t[i + 1];
  };
}

export function makeView(P = VIEW) {
  const th = P.heading * Math.PI / 180, sn = Math.sin(th), cs = Math.cos(th);
  const gy = pchip(P.ground.map(([d, f]) => [d * 1000, f * SH]));
  const exf = pchip(P.ex.map(([d, e]) => [d * 1000, e]));
  const ucf = pchip(P.uc.map(([d, u]) => [d * 1000, u]));
  const k0f = (d) => P.k0 / (1 + Math.max(d, -0.6 * P.d1) / P.d1);
  // tabulate everything once: the column renderer asks millions of times
  const D0 = -16000, DS = 10, DN = 9000;
  const tY = new Float32Array(DN), tG = new Float32Array(DN), tV = new Float32Array(DN), tK = new Float32Array(DN), tU = new Float32Array(DN);
  for (let i = 0; i < DN; i++) {
    const d = D0 + i * DS;
    tY[i] = gy(d); tG[i] = Math.max(0.002, (gy(d - 20) - gy(d + 20)) / 40); tK[i] = k0f(d); tV[i] = tK[i] * exf(d); tU[i] = ucf(d);
  }
  const look = (t, d) => { let f = (d - D0) / DS; if (f < 0) f = 0; else if (f > DN - 1.001) f = DN - 1.001; const i = f | 0; return t[i] + (t[i + 1] - t[i]) * (f - i); };
  const k = (d) => look(tK, d), Y = (d) => look(tY, d), Gp = (d) => look(tG, d), V = (d) => look(tV, d), uc = (d) => look(tU, d);
  // peaks are drawn taller than the plateaus they stand on, the way a printmaker would
  const lift = (h, d) => (h - P.hBase) + (h > 2000 ? (h - 2000) * 0.62 * smooth(12000, 30000, d) : 0);
  const v = {
    P, k, Y, Gp, V, uc, sn, cs, lift,
    toSheet(px, py, h, o) {
      const e = (px - P.ox) * MPP, n = -(py - P.oy) * MPP;
      const d = e * sn + n * cs, u = e * cs - n * sn;
      o.x = SW / 2 + (u - uc(d)) * k(d); o.y = Y(d) - lift(h, d) * V(d); o.d = d; return o;
    },
    toWorld(sx, d, o) {
      const u = (sx - SW / 2) / k(d) + uc(d);
      const e = d * sn + u * cs, n = d * cs - u * sn;
      o.x = P.ox + e / MPP; o.y = P.oy - n / MPP; return o;
    },
  };
  return v;
}

// ---------------------------------------------------------------- helpers on mosaic grids
function bil(a, x, y) {
  if (x < 0) x = 0; else if (x > W - 1.001) x = W - 1.001;
  if (y < 0) y = 0; else if (y > H - 1.001) y = H - 1.001;
  const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, i = yi * W + xi;
  const a0 = a[i] + (a[i + 1] - a[i]) * fx, a1 = a[i + W] + (a[i + W + 1] - a[i + W]) * fx;
  return a0 + (a1 - a0) * fy;
}

// noise at a quarter of the resolution, bilinearly enlarged (it is smooth anyway)
function lowNoise(fn) {
  const w = W >> 2, h = H >> 2, lo = new Float32Array((w + 1) * (h + 1)), out = new Float32Array(W * H);
  for (let y = 0; y <= h; y++) for (let x = 0; x <= w; x++) lo[y * (w + 1) + x] = fn(x * 4, y * 4);
  for (let y = 0; y < H; y++) { const fy = y / 4, yi = fy | 0, ty = fy - yi; for (let x = 0; x < W; x++) { const fx = x / 4, xi = fx | 0, tx = fx - xi, i = yi * (w + 1) + xi; const a0 = lo[i] + (lo[i + 1] - lo[i]) * tx, a1 = lo[i + w + 1] + (lo[i + w + 2] - lo[i + w + 1]) * tx; out[y * W + x] = a0 + (a1 - a0) * ty; } }
  return out;
}
export const GC = 8; // lam, slope, nA, nB, forest, ochre, flat, smoothed height
function prepGrids(data) {
  const { hgt, inside, forest, ochre } = data;
  const N = W * H;
  const lam = new Float32Array(N), slope = new Float32Array(N);
  const nA = lowNoise((x, y) => fbm(x / 7, y / 7, 3)), nB = lowNoise((x, y) => fbm(x / 30 + 50, y / 30, 3));
  const nF = lowNoise((x, y) => fbm(x / 16 + 9, y / 16, 4));
  const fo = new Float32Array(N), oc = new Float32Array(N), flat = new Float32Array(N);
  // sun from the south-south-west, fairly high: the solana and the faces turned to us are lit
  const az = 205 * Math.PI / 180, el = 40 * Math.PI / 180;
  const Lx = Math.sin(az) * Math.cos(el), Ly = -Math.cos(az) * Math.cos(el), Lz = Math.sin(el);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const xl = Math.max(0, x - 1), xr = Math.min(W - 1, x + 1), yu = Math.max(0, y - 1), yd = Math.min(H - 1, y + 1);
    const gx = (hgt[y * W + xr] - hgt[y * W + xl]) / ((xr - xl) * MPP) * 1.6;
    const gy = (hgt[yd * W + x] - hgt[yu * W + x]) / ((yd - yu) * MPP) * 1.6;
    const nl = 1 / Math.sqrt(gx * gx + gy * gy + 1);
    lam[i] = (-gx * Lx - gy * Ly + Lz) * nl;
    slope[i] = Math.sqrt(gx * gx + gy * gy) / 1.6;
    if (inside[i]) { fo[i] = forest[i] / 255; oc[i] = ochre[i] / 255; }
    else {
      // invented land beyond the outline: forested slopes, pastures on the tops
      fo[i] = smooth(0.42, 0.62, nF[i]) * (1 - smooth(2050, 2300, hgt[i]));
      oc[i] = 0.15;
    }
  }
  // flatness (smoothed) — where the field patchwork goes
  for (let i = 0; i < N; i++) flat[i] = smooth(0.075, 0.03, slope[i]) * (1 - smooth(1680, 1760, hgt[i]));
  boxBlur(flat, 3); boxBlur(fo, 1); boxBlur(lam, 1);
  const hs = Float32Array.from(hgt); boxBlur(hs, 3);
  const G = new Float32Array(N * GC);
  const src = [lam, slope, nA, nB, fo, oc, flat, hs];
  for (let i = 0; i < N; i++) for (let c = 0; c < GC; c++) G[i * GC + c] = src[c][i];
  return { G, lam, slope, nA, nB, fo, oc, flat, hs };
}
// bilinear sample of all grid channels at once
function bilG(G, x, y, out) {
  if (x < 0) x = 0; else if (x > W - 1.001) x = W - 1.001;
  if (y < 0) y = 0; else if (y > H - 1.001) y = H - 1.001;
  const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi;
  const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
  const i00 = (yi * W + xi) * GC, i10 = i00 + GC, i01 = i00 + W * GC, i11 = i01 + GC;
  for (let c = 0; c < GC; c++) out[c] = G[i00 + c] * w00 + G[i10 + c] * w10 + G[i01 + c] * w01 + G[i11 + c] * w11;
}
function boxBlur(a, r) {
  const t = new Float32Array(W * H);
  for (let p = 0; p < 2; p++) {
    for (let y = 0; y < H; y++) { let s = 0; for (let x = -r; x <= r; x++) s += a[y * W + clamp(x, 0, W - 1)]; for (let x = 0; x < W; x++) { t[y * W + x] = s / (2 * r + 1); s += a[y * W + Math.min(W - 1, x + r + 1)] - a[y * W + Math.max(0, x - r)]; } }
    for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[clamp(y, 0, H - 1) * W + x]; for (let y = 0; y < H; y++) { a[y * W + x] = s / (2 * r + 1); s += t[Math.min(H - 1, y + r + 1) * W + x] - t[Math.max(0, y - r) * W + x]; } }
  }
}

// ---------------------------------------------------------------- the carving
const CLS_SKY = 0, CLS_LAND = 1, CLS_FOREST = 2, CLS_FIELD = 3, CLS_LAKE = 4, CLS_SNOW = 5, CLS_MEADOW = 6;

export async function carve(data, onStep = () => {}) {
  const view = makeView();
  const P = view.P;
  const g = prepGrids(data);
  await onStep('grids');
  const N = SW * SH;
  const A = new Uint8ClampedArray(N * 4), B = new Uint8ClampedArray(N * 4), C = new Uint8ClampedArray(N * 4);
  const depth = new Float32Array(N).fill(Infinity);
  const cls = new Uint8Array(N), mtn = new Uint8Array(N);
  const v = new Float32Array(9), gs = new Float32Array(GC);
  const { hgt, lakes } = data;
  const tmp = { x: 0, y: 0, d: 0 };
  const FAR0 = 37000, FAR1 = 62000;
  const axis = 67 * Math.PI / 180;

  function classify(i, wx, wy, h, d, x, y) {
    v.fill(0);
    bilG(g.G, wx, wy, gs);
    const lam = gs[0], sl = gs[1], nA = gs[2], nB = gs[3], fo = gs[4], oc = gs[5], fl = gs[6];
    const far = smooth(FAR0, FAR1, d);
    const lake = lakes[(Math.round(wy) * W + Math.round(wx))] === 1;
    const snowLine = 2600 + (nA - 0.5) * 380 + (lam - 0.55) * 420;
    // shadows are carved as flat shapes, in two depths
    const shade = smooth(0.34, 0.31, lam), deep = smooth(0.13, 0.10, lam);
    let c = CLS_LAND, st = 0;
    mtn[i] = Math.round(255 * smooth(1250, 1850, h));
    if (lake) {
      c = CLS_LAKE; v[1] = 0.62; v[5] = 0.5;
    } else if (h > snowLine && sl < 0.9) {
      c = CLS_SNOW; v[4] = 0.4 * shade + 0.2 * deep; v[5] = 0.22 * shade;
    } else if ((st = view.V(d) * sl / view.Gp(d)) > 2.6 && h > 1500) {
      // a face so steep in the drawing that the land cover would smear: carve it as bare rock in flat blue
      const r = smooth(2.6, 3.4, st);
      v[0] = 0.35 * (1 - r) + 0.12; v[3] = 0.22; v[5] = 0.3 + 0.3 * shade + 0.15 * deep; v[4] = 0.18 + 0.2 * shade;
    } else if (h > 2150 + nA * 160) {
      // alpine grass, scree and bare rock
      const rock = smooth(0.52, 0.56, sl + (nB - 0.5) * 0.3);
      v[0] = 0.62 - 0.3 * rock; v[3] = 0.26 + 0.22 * rock; v[2] = 0.1 * (1 - rock);
      v[5] = 0.45 * shade + 0.2 * deep; v[4] = 0.22 * shade + 0.12 * rock;
    } else if (fo + (nA - 0.5) * 0.3 > 0.5) {
      c = CLS_FOREST; v[6] = 0.42; v[2] = 0.5; v[0] = 0.5;
      v[5] = 0.38 * shade + 0.2 * deep;
    } else if (fl > 0.5) {
      c = CLS_FIELD; field(wx, wy, d, x, fl);
      v[5] += 0.2 * shade;
    } else {
      c = CLS_MEADOW;
      const zone = nB + (sl - 0.22) * 0.7;
      const t1 = smooth(0.5, 0.515, zone), t2 = smooth(0.66, 0.675, zone);
      v[0] = 0.95; v[2] = 0.1 + 0.28 * t1 + 0.24 * t2;
      v[3] = 0.32 * smooth(0.55, 0.57, oc + (nA - 0.5) * 0.35) * (1 - fo);
      v[5] = 0.42 * shade + 0.2 * deep; v[4] = 0.12 * shade;
    }
    // the high range in the distance turns to layered blues and lilacs
    const fm = smooth(21000, 34000, d) * smooth(1650, 2250, h);
    if (fm > 0 && c !== CLS_SNOW && c !== CLS_LAKE) {
      const k = 1 - 0.82 * fm;
      v[0] *= k; v[2] *= k; v[3] *= 1 - 0.7 * fm; v[6] *= 1 - 0.55 * fm;
      v[5] = Math.max(v[5], 0.34 * fm); v[4] = Math.max(v[4], 0.3 * fm);
    }
    if (far > 0) {
      const k = 1 - 0.75 * far;
      v[0] *= k; v[2] *= k; v[3] *= k; v[6] *= 1 - 0.6 * far; v[8] *= 1 - far;
      if (c !== CLS_SNOW) { v[4] = Math.max(v[4], 0.55 * far); v[5] *= 1 - 0.35 * far; }
    }
    cls[i] = c;
    const j = i * 4;
    A[j] = v[0] * 255; A[j + 1] = v[1] * 255; A[j + 2] = v[2] * 255; A[j + 3] = 255;
    B[j] = v[3] * 255; B[j + 1] = v[4] * 255; B[j + 2] = v[5] * 255; B[j + 3] = 255;
    C[j] = v[6] * 255; C[j + 1] = v[7] * 255; C[j + 2] = v[8] * 255; C[j + 3] = 255;
  }

  // the patchwork of fields: field systems with their own orientation, strips split into parcels
  const FIELD_INKS = [
    [0.95, 0, 0, 0], [0.85, 0.5, 0, 0], [0.75, 0.95, 0, 0], [0.3, 0, 0.75, 0],
    [0.15, 0, 0.38, 0], [0.55, 0, 0, 0], [0.9, 0.25, 0, 0], [0.5, 0.75, 0, 0], [0.2, 0, 0.62, 0.1],
  ];
  function field(wx, wy, d, sx, fl) {
    const e = wx * MPP, n = -wy * MPP;
    const wpx = (vnoise(wx / 9, wy / 9) - 0.5) * 900, wpy = (vnoise(wx / 9 + 40, wy / 9) - 0.5) * 900;
    const rx = Math.floor((e + wpx) / 2600), ry = Math.floor((n + wpy) / 2600);
    const rh = hash2(rx, ry);
    const ang = axis + (rh - 0.5) * 1.3;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const ew = e + (vnoise(wx / 3, wy / 3) - 0.5) * 120, nw = n + (vnoise(wx / 3 + 9, wy / 3) - 0.5) * 120;
    const s = ew * sa + nw * ca, t = -ew * ca + nw * sa;
    const rowH = 150 + rh * 140;
    const row = Math.floor(t / rowH);
    const colW = 200 + hash2(row, rx * 7 + ry) * 420;
    const off = hash2(row, 3) * colW;
    const col = Math.floor((s + off) / colW);
    const hsh = hash2(row * 31 + rx, col * 17 + ry);
    const ink = FIELD_INKS[(hsh * FIELD_INKS.length) | 0];
    v[0] = ink[0]; v[2] = ink[1]; v[3] = ink[2]; v[7] = ink[3];
    // field boundary lines on the keyblock
    const ft = t / rowH - row, fs = (s + off) / colW - col;
    const dt = Math.min(ft, 1 - ft) * rowH, ds = Math.min(fs, 1 - fs) * colW;
    // local sheet scale (px per metre) along the two directions
    const k = view.k(d), gp = view.Gp(d);
    // world direction of t: (-ca, sa) in (e, n); of s: (sa, ca)
    const dt_d = -ca * view.sn + sa * view.cs, dt_u = -ca * view.cs - sa * view.sn;
    const ds_d = sa * view.sn + ca * view.cs, ds_u = sa * view.cs - ca * view.sn;
    const st = Math.hypot(dt_u * k, dt_d * gp), ss = Math.hypot(ds_u * k, ds_d * gp);
    const cellPx = Math.min(rowH * st, colW * ss);
    const lw = (0.8 + 0.5 * hash2(col, row)) * clamp(k / P.k0 * 2.2, 1.25, 2.5);
    const dist = Math.min(dt * st, ds * ss);
    const vis = smooth(5, 12, cellPx) * smooth(0.35, 0.6, fl);
    v[8] = (1 - smooth(lw * 0.5 - 0.5, lw * 0.5 + 0.6, dist)) * vis * 0.95;
  }

  // ---- column renderer, front to back, with a y-buffer
  for (let sx = 0; sx < SW; sx++) {
    let ytop = SH, have = false, pX = 0, pY = 0, pH = 0, pD = 0, pS = 0;
    let d = -9000;
    const dEnd = 56000;
    while (d < dEnd) {
      view.toWorld(sx + 0.5, d, tmp);
      if (tmp.x < 1 || tmp.y < 1 || tmp.x > W - 2 || tmp.y > H - 2) { if (d > 0) break; d += 200; have = false; continue; }
      const wx = tmp.x, wy = tmp.y;
      const sm_ = smooth(9000, 30000, d), h = sm_ > 0 ? bil(hgt, wx, wy) * (1 - sm_) + bil(g.hs, wx, wy) * sm_ : bil(hgt, wx, wy);
      const sy = view.Y(d) - view.lift(h, d) * view.V(d);
      if (sy < ytop) {
        const y0 = Math.max(0, Math.ceil(sy));
        for (let y = ytop - 1; y >= y0; y--) {
          let t = 0;
          if (have && pS > sy) t = clamp((y - sy) / (pS - sy), 0, 1);
          const i = y * SW + sx;
          const dd = d + (pD - d) * t;
          depth[i] = dd;
          classify(i, wx + (pX - wx) * t, wy + (pY - wy) * t, h + (pH - h) * t, dd, sx, y);
        }
        ytop = y0;
        if (ytop <= 0) break;
      }
      have = true; pX = wx; pY = wy; pH = h; pD = d; pS = sy;
      d += clamp(0.9 / (view.Gp(d) + 0.4 * view.V(d) * 0.05), 4, 220);
    }
    if ((sx & 127) === 127) await onStep('cols');
  }

  // ---- second pass, column by column from the top: sky bokashi, far ranges, ridge bokashi, silhouettes
  const sil = []; // per column list of [y, d, kind]
  const skyline = new Float32Array(SW);
  for (let sx = 0; sx < SW; sx++) { let y = 0; while (y < SH && depth[y * SW + sx] === Infinity) y++; skyline[sx] = y; }
  const skySorted = Float32Array.from(skyline).sort();
  const skyMed = skySorted[(SW * 0.5) | 0], skyHi = skySorted[(SW * 0.08) | 0];
  const ridged = (x) => 1 - Math.abs(fbm(x, 3.7, 4) * 2 - 1);
  const far1 = new Float32Array(SW), far2 = new Float32Array(SW);
  for (let sx = 0; sx < SW; sx++) {
    far1[sx] = skyHi - 40 + (1 - ridged(sx / 260)) * 150 + (fbm(sx / 40, 1, 2) - 0.5) * 16;
    far2[sx] = skyHi + 50 + (1 - ridged(sx / 170 + 11)) * 130 + (fbm(sx / 30, 7, 2) - 0.5) * 12;
  }
  const bkA = new Uint8Array(N);
  for (let sx = 0; sx < SW; sx++) {
    const col = [];
    let lastSil = -1e9;
    for (let y = 0; y < SH; y++) {
      const i = y * SW + sx, j = i * 4, d = depth[i];
      if (d === Infinity) {
        const by = y / SH;
        // ichimonji bokashi at the top, fading towards the mountains
        let cel = 1 - smooth(0.04, 0.19, by);
        cel = Math.max(cel, 0.26 * (1 - smooth(0.06, 0.3, by)));
        A[j + 1] = cel * 255; A[j + 3] = 255; B[j + 3] = 255; C[j + 3] = 255;
        // distant ranges, flat lilac with a bokashi from their crest
        if (y > far1[sx]) { const t = y - far1[sx]; B[j + 1] = Math.max(B[j + 1], (0.3 + 0.3 * (1 - smooth(0, 70, t))) * 255); B[j + 2] = Math.max(B[j + 2], 0.1 * (1 - smooth(0, 60, t)) * 255); }
        if (y > far2[sx]) { const t = y - far2[sx]; B[j + 1] = Math.max(B[j + 1], 0.42 * 255); B[j + 2] = Math.max(B[j + 2], (0.16 + 0.36 * (1 - smooth(0, 80, t))) * 255); }
        // a warm breath of ochre low in the sky
        B[j] = Math.max(B[j], 0.12 * smooth(skyHi - 380, skyMed, y) * 255);
        continue;
      }
      const above = y > 0 ? depth[i - SW] : Infinity;
      const isSil = above === Infinity || above - d > 220 + 0.035 * d;
      if (isSil) { lastSil = y; col.push(y, d, above === Infinity ? 1 : 0); }
      const L = clamp(view.V(d) * 420, 24, 190);
      bkA[i] = 255 * (1 - smooth(0, L, y - lastSil));
      // lake shore line
      if (cls[i] === CLS_LAKE && y > 0 && (cls[i - SW] !== CLS_LAKE || cls[i - 1] !== CLS_LAKE || cls[i + 1] !== CLS_LAKE)) C[j + 2] = 230;
    }
    sil.push(col);
    if ((sx & 255) === 255) await onStep('pass2');
  }
  // the ridge bokashi is wiped by hand along the crest: smooth it sideways so it never streaks
  {
    const R = 7, row = new Float32Array(SW), wsum = new Float32Array(SW);
    for (let y = 0; y < SH; y++) {
      const o = y * SW;
      for (let pass = 0; pass < 2; pass++) {
        let s = 0, w = 0;
        for (let x = 0; x < R; x++) { if (depth[o + x] !== Infinity) { s += bkA[o + x]; w++; } }
        for (let x = 0; x < SW; x++) {
          const xa = x + R, xr = x - R - 1;
          if (xa < SW && depth[o + xa] !== Infinity) { s += bkA[o + xa]; w++; }
          if (xr >= 0 && depth[o + xr] !== Infinity) { s -= bkA[o + xr]; w--; }
          row[x] = s; wsum[x] = w;
        }
        for (let x = 0; x < SW; x++) if (depth[o + x] !== Infinity) bkA[o + x] = wsum[x] > 0 ? row[x] / wsum[x] : 0;
      }
      for (let x = 0; x < SW; x++) {
        const i = o + x; if (depth[i] === Infinity) continue;
        const c = cls[i]; if (c === CLS_LAKE) continue;
        const bk = bkA[i] / 255, m = mtn[i] / 255, j = i * 4, d = depth[i];
        const far = smooth(FAR0, FAR1, d);
        if (c === CLS_SNOW) { B[j + 1] = Math.max(B[j + 1], bk * 0.3 * 255); B[j + 2] = Math.max(B[j + 2], bk * 0.12 * 255); continue; }
        B[j + 2] = Math.min(255, B[j + 2] + bk * m * (0.55 - 0.25 * far) * 255);
        B[j + 1] = Math.min(255, B[j + 1] + bk * m * 0.3 * far * 255);
        if (c === CLS_MEADOW || c === CLS_FOREST) A[j + 2] = Math.min(255, A[j + 2] + bk * (1 - m) * 0.4 * 255);
      }
    }
  }

  const ctx = { view, depth, cls, skyline, far1, far2, sil, data, g };
  const items = buildItems(ctx);
  await onStep('items');
  return { A, B, C, items, ctx };
}

// ---------------------------------------------------------------- vector items (painted onto the three layers)
// Each primitive carries nine ink values (0..1) and a mode: 'over' replaces all nine (it covers what is below),
// 'max' only adds ink (keyblock lines, overprints).
function buildItems(ctx) {
  const { view, depth, cls, sil, skyline, far1, far2, data } = ctx;
  const P = view.P;
  const under = []; // drawn first, no sorting (silhouette lines, rivers, tracks, clouds)
  const sprites = []; // sorted by base y
  const over = [];   // drawn last (cartouche, seal, frame)
  const R = rng(20261112);
  const vis = (x, y, d, tol = 0) => {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= SW || yi >= SH) return false;
    const dz = depth[yi * SW + xi];
    return dz >= d - (tol || 120 + 0.025 * Math.abs(d));
  };
  const at = (x, y) => { const xi = Math.round(x), yi = Math.round(y); return xi < 0 || yi < 0 || xi >= SW || yi >= SH ? -1 : yi * SW + xi; };
  const tmp = { x: 0, y: 0, d: 0 };

  // ---- 1. silhouettes → calligraphic keyblock strokes
  const chains = [];
  let active = [];
  for (let sx = 0; sx < SW; sx++) {
    const col = sil[sx]; const next = [];
    const used = new Set();
    for (let k = 0; k < col.length; k += 3) {
      const y = col[k], d = col[k + 1], sky = col[k + 2];
      let best = null, bs = 1e9;
      for (const ch of active) {
        if (used.has(ch)) continue;
        const last = ch.pts[ch.pts.length - 1];
        const dy = Math.abs(last[1] - y), dd = Math.abs(last[2] - d) / Math.max(1000, d);
        if (dy < 14 && dd < 0.06) { const sc = dy + dd * 60; if (sc < bs) { bs = sc; best = ch; } }
      }
      if (best) { used.add(best); best.pts.push([sx, y, d]); best.sky += sky; next.push(best); }
      else { const ch = { pts: [[sx, y, d]], sky }; chains.push(ch); next.push(ch); }
    }
    active = next;
  }
  for (const ch of chains) {
    if (ch.pts.length < 10) continue;
    const pts = ch.pts;
    const dm = pts.reduce((s, p) => s + p[2], 0) / pts.length;
    // skip small bumps on the plain (they only make noise)
    const relief = pts.reduce((s, p) => s + depthRelief(p), 0) / pts.length;
    if (relief < 0.2 && ch.sky < pts.length * 0.5) continue;
    const sm = smoothPts(pts, 2);
    const isSky = ch.sky > pts.length * 0.5;
    const base = clamp(view.k(dm) / P.k0 * 3.6, 1.6, 4.2) * (isSky ? 1.15 : 0.9);
    under.push({ kind: 'stroke', pts: sm, w: base, seed: R() * 100, ink: K(1) });
  }
  function depthRelief(p) { const i = at(p[0], p[1] + 2); return i < 0 ? 0 : ctx.cls[i] === 3 ? 0 : 1; }
  // distant ranges: thin lines
  for (const fr of [far1, far2]) {
    const pts = []; for (let sx = 0; sx < SW; sx += 3) if (fr[sx] < skyline[sx] - 2) pts.push([sx, fr[sx]]); else if (pts.length) { if (pts.length > 4) under.push({ kind: 'stroke', pts: pts.splice(0), w: 1.5, seed: R() * 100, ink: K(0.85) }); pts.length = 0; }
    if (pts.length > 4) under.push({ kind: 'stroke', pts, w: 1.5, seed: R() * 100, ink: K(0.85) });
  }

  // ---- 2. rivers
  const rivers = data.rivers;
  for (const line of rivers) {
    const accEnd = line[line.length - 1][2];
    if (accEnd < 6000) continue;
    const small = accEnd < 30000;
    const pts = chaikin(chaikin(line.map((p) => [p[0], p[1], p[2]])));
    let seg = [];
    const flush = () => { if (seg.length > 2) under.push({ kind: 'river', pts: seg, small }); seg = []; };
    for (const p of pts) {
      const h = bilH(data.hgt, p[0], p[1]);
      view.toSheet(p[0], p[1], h, tmp);
      if (tmp.d < -9000 || !vis(tmp.x, tmp.y - 1.5, tmp.d, 160 + 0.03 * tmp.d)) { flush(); continue; }
      const kk = view.k(tmp.d) / P.k0;
      const w = small ? clamp((0.4 + Math.sqrt(p[2]) / 120) * kk * 2.2, 1.3, 4.5) : clamp((0.5 + Math.sqrt(p[2]) / 95) * kk * 2.6, 2.4, 15);
      seg.push([tmp.x, tmp.y, w, p[2]]);
    }
    flush();
  }

  // ---- 3. clouds (behind the mountains: clipped to the sky)
  const clouds = [
    { x: 0.36, base: 0.262, w: 0.44, h: 0.17, tower: true },
    { x: 0.8, base: 0.25, w: 0.34, h: 0.1, tower: true },
    { x: 0.12, base: 0.115, w: 0.2, h: 0.032 },
    { x: 0.6, base: 0.06, w: 0.22, h: 0.028 },
  ];
  const horizon = (x) => { const xi = clamp(Math.round(x), 0, SW - 1); return Math.min(skyline[xi], far1[xi], far2[xi]); };
  for (const c of clouds) {
    if (c.tower) { let lo = 0; for (let x = (c.x - c.w / 2) * SW; x <= (c.x + c.w / 2) * SW; x += 4) lo = Math.max(lo, horizon(x)); c.base = (lo + 30) / SH; }
    under.push({ kind: 'cloud', circles: cumulus(c, R), clip: true, tower: !!c.tower });
  }

  // ---- 4. conifers on the forest, sorted with villages and animals
  const occ = new Map();
  const cell = 6;
  const tryPlace = (x, y, r) => {
    const cx0 = Math.floor((x - r) / cell), cx1 = Math.floor((x + r) / cell), cy0 = Math.floor((y - r) / cell), cy1 = Math.floor((y + r) / cell);
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) { const o = occ.get(cy * 4096 + cx); if (o) for (const q of o) { const dx = (q[0] - x) / (q[2] + r), dy = (q[1] - y) / ((q[2] + r) * 1.15); if (dx * dx + dy * dy < 0.25) return false; } }
    const key = Math.floor(y / cell) * 4096 + Math.floor(x / cell);
    (occ.get(key) || occ.set(key, []).get(key)).push([x, y, r]);
    return true;
  };
  for (let y = 0; y < SH; y += 3) for (let x = (y * 7) % 5; x < SW; x += 4) {
    const jx = x + R() * 4, jy = y + R() * 3;
    const i = at(jx, jy); if (i < 0 || cls[i] !== 2) continue;
    const d = depth[i]; if (d > 46000) continue;
    const s = clamp(view.k(d) / P.k0 * 26, 5.5, 40) * (0.8 + R() * 0.45);
    if (R() < 0.3 || !tryPlace(jx, jy, s * 0.52)) continue;
    // keep trees off the bank of a slope edge where the base would float in the sky
    const above = at(jx, jy - s * 0.9); if (above < 0) continue;
    sprites.push({ kind: 'fir', x: jx, y: jy, s, t: R(), d });
  }

  // ---- 5. villages
  const villages = data.places.filter((p) => ['village', 'town', 'hamlet'].includes(p.kind));
  for (const p of villages) {
    const h = bilH(data.hgt, p.px, p.py);
    view.toSheet(p.px, p.py, h, tmp);
    if (!vis(tmp.x, tmp.y - 1, tmp.d)) { p.sheet = null; continue; }
    p.sheet = { x: tmp.x, y: tmp.y, d: tmp.d };
    const n = p.priority >= 4 ? 30 : p.priority === 3 ? 16 : p.priority === 2 ? 8 : p.kind === 'hamlet' ? 3 : 5;
    const rad = 70 + Math.sqrt(n) * 55;
    const rr = rng(Math.floor(p.px * 1000 + p.py));
    for (let k = 0; k < n; k++) {
      const a = rr() * Math.PI * 2, r = Math.sqrt(rr()) * rad / MPP;
      const hx = p.px + Math.cos(a) * r, hy = p.py + Math.sin(a) * r * 0.8;
      const hh = bilH(data.hgt, hx, hy);
      view.toSheet(hx, hy, hh, tmp);
      if (!vis(tmp.x, tmp.y - 1, tmp.d)) continue;
      const s = clamp(view.k(tmp.d) / P.k0 * 17, 7, 24) * (0.85 + rr() * 0.35);
      sprites.push({ kind: k === 0 && p.priority >= 2 ? 'church' : 'house', x: tmp.x, y: tmp.y, s, t: rr(), d: tmp.d });
    }
  }

  // ---- 6. animals on meadows near the valley floor: cows and a flock
  let cows = 0;
  for (let k = 0; k < 4000 && cows < 70; k++) {
    const x = 120 + R() * (SW - 240), y = SH * 0.45 + R() * SH * 0.45;
    const i = at(x, y); if (i < 0 || (cls[i] !== 6 && cls[i] !== 3)) continue;
    const d = depth[i]; if (d > 14000) continue;
    const s = clamp(view.k(d) / P.k0 * 7, 4, 10);
    const n = 1 + Math.floor(R() * 3);
    for (let m = 0; m < n; m++) { const xx = x + (R() - 0.5) * s * 5, yy = y + (R() - 0.5) * s * 1.5; const j = at(xx, yy); if (j < 0 || (cls[j] !== 6 && cls[j] !== 3)) continue; sprites.push({ kind: 'cow', x: xx, y: yy, s, t: R(), d }); cows++; }
  }
  let flocks = 0;
  for (let k = 0; k < 3000 && flocks < 4; k++) {
    const x = 150 + R() * (SW - 300), y = SH * 0.5 + R() * SH * 0.4;
    const i = at(x, y); if (i < 0 || cls[i] !== 6) continue;
    const d = depth[i]; if (d > 12000) continue;
    const s = clamp(view.k(d) / P.k0 * 5, 3, 7);
    for (let m = 0; m < 22; m++) { const xx = x + (R() + R() - 1) * s * 5, yy = y + (R() + R() - 1) * s * 1.6; const j = at(xx, yy); if (j < 0 || cls[j] === 2) continue; sprites.push({ kind: 'sheep', x: xx, y: yy, s, t: R(), d }); }
    flocks++;
  }

  // ---- 7. cart tracks winding between villages over the meadows
  const byName = new Map(data.places.map((p) => [p.name, p]));
  for (const [a, b, amp, seed] of [['Ger', 'Meranges', 260, 1], ['Das', 'Urús', 160, 2], ['Prullans', 'Bellver de Cerdanya', 140, 3], ['Bolvir', 'Guils de Cerdanya', 220, 4], ['Lles de Cerdanya', 'Martinet', 300, 5]]) {
    const A = byName.get(a), B = byName.get(b); if (!A || !B) continue;
    const L = Math.hypot(B.px - A.px, B.py - A.py), nx = -(B.py - A.py) / L, ny = (B.px - A.px) / L;
    const n = Math.max(8, Math.round(L * MPP / 35));
    let seg = [];
    const flush = () => { if (seg.length > 3) under.push({ kind: 'track', pts: seg }); seg = []; };
    for (let k = 0; k <= n; k++) {
      const t = k / n, env = Math.sin(Math.PI * t);
      const off = (Math.sin(t * Math.PI * 3.2 + seed) * 0.7 + Math.sin(t * Math.PI * 7.1 + seed * 2) * 0.3) * amp / MPP * env;
      const x = A.px + (B.px - A.px) * t + nx * off, yv = A.py + (B.py - A.py) * t + ny * off;
      view.toSheet(x, yv, bilH(data.hgt, x, yv), tmp);
      const i = at(tmp.x, tmp.y);
      if (i < 0 || !vis(tmp.x, tmp.y - 1, tmp.d) || cls[i] === 2 || cls[i] === 4) { flush(); continue; }
      seg.push([tmp.x, tmp.y, clamp(view.k(tmp.d) / P.k0 * 3.2, 1.6, 4.5)]);
    }
    flush();
  }

  // a few tall firs standing right in front of us, cut by the frame (repoussoir)
  for (const [fx, fh] of [[205, 240], [140, 330], [74, 430], [SW - 262, 200], [SW - 205, 280], [SW - 140, 370], [SW - 70, 480]]) {
    sprites.push({ kind: 'fir', x: fx, y: SH - 40 + fh * 0.05, s: fh, t: R(), d: -1, near: true });
  }
  sprites.sort((a, b) => a.y - b.y);
  return { under, sprites, over };
}

const K = (a) => { const v = [0, 0, 0, 0, 0, 0, 0, 0, a]; return v; };
function bilH(h, x, y) { return bil(h, x, y); }
function smoothPts(pts, r) {
  return pts.map((p, i) => { let sy = 0, n = 0; for (let k = -r; k <= r; k++) { const q = pts[clamp(i + k, 0, pts.length - 1)]; sy += q[1]; n++; } return [p[0], sy / n, p[2]]; });
}
function chaikin(pts) {
  const o = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    o.push(a.map((v, k) => v * 0.75 + b[k] * 0.25), a.map((v, k) => v * 0.25 + b[k] * 0.75));
  }
  o.push(pts[pts.length - 1]);
  return o;
}
function cumulus(c, R) {
  const cx = c.x * SW, by = c.base * SH, w = c.w * SW, h = c.h * SH;
  const circ = [];
  if (c.tower) {
    // a towering cumulus: rows of puffs narrowing upwards into a domed head
    const rows = 6;
    for (let r = 0; r < rows; r++) {
      const f = r / (rows - 1);
      const rw = w * (1 - 0.62 * f ** 1.2) * (0.92 + R() * 0.1);
      const rad = h * (0.13 + 0.05 * f) * (0.9 + R() * 0.2);
      const n = Math.max(2, Math.round(rw / (rad * 1.25)));
      const yc = by - h * 0.08 - f * h * 0.78;
      const shift = (R() - 0.5) * w * 0.06 + f * w * 0.04;
      for (let k = 0; k < n; k++) {
        const t = n === 1 ? 0.5 : k / (n - 1);
        const x = cx + shift - rw / 2 + t * rw;
        circ.push([x, yc - Math.sin(Math.PI * t) * rad * 0.35 + (R() - 0.5) * rad * 0.3, rad * (0.85 + 0.35 * Math.sin(Math.PI * t)) * (0.85 + R() * 0.3)]);
      }
    }
  } else {
    const n = Math.max(3, Math.round(w / 34));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, x = cx - w / 2 + t * w;
      const env = Math.sin(Math.PI * t) ** 0.7;
      const r = (0.3 + 0.5 * env) * h * (0.8 + R() * 0.4);
      circ.push([x, by - r * 0.5, r]);
    }
  }
  return { circ, base: by, h };
}

// ---------------------------------------------------------------- painting the items on a layer canvas
const styleCache = new Map();
function style(vals, L) {
  const key = vals[L * 3] * 1000000 + vals[L * 3 + 1] * 1000 + vals[L * 3 + 2];
  let s = styleCache.get(key);
  if (!s) { s = `rgb(${Math.round(vals[L * 3] * 255)},${Math.round(vals[L * 3 + 1] * 255)},${Math.round(vals[L * 3 + 2] * 255)})`; styleCache.set(key, s); }
  return s;
}
function zero(vals, L) { return !vals[L * 3] && !vals[L * 3 + 1] && !vals[L * 3 + 2]; }
function fill(c, L, path, vals, mode = 'over') {
  if (mode === 'max') { if (zero(vals, L)) return; c.globalCompositeOperation = 'lighten'; }
  else c.globalCompositeOperation = 'source-over';
  c.fillStyle = style(vals, L); c.fill(path);
}
function stroke(c, L, path, vals, w, mode = 'max') {
  if (mode === 'max') { if (zero(vals, L)) return; c.globalCompositeOperation = 'lighten'; }
  else c.globalCompositeOperation = 'source-over';
  c.strokeStyle = style(vals, L); c.lineWidth = w; c.stroke(path);
}
const V9 = (o) => { const v = [0, 0, 0, 0, 0, 0, 0, 0, 0]; for (const k in o) v[BLOCKS.indexOf(k)] = o[k]; return v; };
const PAPER = V9({});
const KEY = V9({ clau: 1 });

// calligraphic stroke: a filled ribbon whose width swells and thins like a knife-cut line
function knifePath(pts, w, seed) {
  const n = pts.length, L = [], Rr = [];
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1]; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    if (i) acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const taper = Math.min(1, acc / 18, (totalLen(pts) - acc) / 18 + 0.15);
    const sw = 0.45 + 0.85 * vnoise(acc / 38 + seed, seed) + 0.25 * Math.abs(ty);
    const hw = Math.max(0.35, w * 0.5 * sw * Math.max(0.2, taper));
    L.push([pts[i][0] - ty * hw, pts[i][1] + tx * hw]); Rr.push([pts[i][0] + ty * hw, pts[i][1] - tx * hw]);
  }
  const p = new Path2D();
  p.moveTo(L[0][0], L[0][1]); for (let i = 1; i < n; i++) p.lineTo(L[i][0], L[i][1]);
  for (let i = n - 1; i >= 0; i--) p.lineTo(Rr[i][0], Rr[i][1]);
  p.closePath();
  return p;
}
const lenCache = new WeakMap();
function totalLen(pts) { let l = lenCache.get(pts); if (l === undefined) { l = 0; for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); lenCache.set(pts, l); } return l; }

// Paint everything onto layer L (0..2) of canvas context c, whose pixels already hold the per-pixel carving.
export function paintLayer(c, L, items, ctx, extras) {
  c.lineJoin = 'round'; c.lineCap = 'round';
  const skyPath = new Path2D();
  skyPath.moveTo(0, 0); skyPath.lineTo(SW, 0);
  for (let x = SW - 1; x >= 0; x--) skyPath.lineTo(x + 0.5, Math.min(ctx.skyline[x], ctx.far1[x] + 1, ctx.far2[x] + 1) + 1);
  skyPath.closePath();
  for (const it of items.under) drawItem(c, L, it, skyPath);
  for (const it of items.sprites) drawSprite(c, L, it);
  if (extras) extras(c, L, { fill, stroke, V9, KEY, PAPER, knifePath });
}

const WATER = V9({ cel: 0.82, blau: 0.42 });
const RIVERBANK = V9({ clau: 0.85 });
const STREAM = V9({ cel: 0.55, blau: 0.5, groc: 0.25 });
function drawItem(c, L, it, skyPath) {
  if (it.kind === 'stroke') {
    if (!it.path) it.path = knifePath(it.pts, it.w, it.seed);
    fill(c, L, it.path, it.ink, 'max');
  } else if (it.kind === 'river') {
    const pts = it.pts;
    if (!it.paths) {
      it.paths = pts.slice(1).map((p, i) => { const a = pts[i]; const q = new Path2D(); q.moveTo(a[0], a[1]); q.lineTo(p[0], p[1]); return [q, (a[2] + p[2]) / 2]; });
      // white wave marks on the wider water
      it.waves = new Path2D();
      for (let i = 2; i < pts.length - 2; i += 3) {
        const p = pts[i]; if (p[2] < 5) continue;
        const a = pts[i - 1], b = pts[i + 1];
        let tx = b[0] - a[0], ty = b[1] - a[1]; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
        const off = (hash1(i * 7) - 0.5) * p[2] * 0.45, s = p[2] * 0.32;
        const x = p[0] - ty * off, y = p[1] + tx * off;
        it.waves.moveTo(x - tx * s, y - ty * s);
        it.waves.quadraticCurveTo(x - ty * s * 0.5, y + tx * s * 0.5 - s * 0.3, x + tx * s, y + ty * s);
      }
    }
    if (it.small) { for (const [q, w] of it.paths) stroke(c, L, q, STREAM, w, 'over'); return; }
    for (const [q, w] of it.paths) stroke(c, L, q, RIVERBANK, w + 1.8, 'max');
    for (const [q, w] of it.paths) stroke(c, L, q, WATER, w, 'over');
    stroke(c, L, it.waves, PAPER, 1.3, 'over');
  } else if (it.kind === 'track') {
    if (!it.path) { it.path = new Path2D(); it.pts.forEach((p, k) => k ? it.path.lineTo(p[0], p[1]) : it.path.moveTo(p[0], p[1])); it.w = it.pts.reduce((a, p) => a + p[2], 0) / it.pts.length; }
    stroke(c, L, it.path, V9({ clau: 0.8 }), it.w + 1.5, 'max');
    stroke(c, L, it.path, V9({ ocre: 0.62, groc: 0.25 }), it.w, 'over');
  } else if (it.kind === 'cloud') {
    const { circ, base, h } = it.circles;
    if (!it.path) {
      it.path = new Path2D(); for (const [x, y, r] of circ) { it.path.moveTo(x + r, y); it.path.arc(x, y, r, 0, Math.PI * 2); }
      it.baseClip = new Path2D(); it.baseClip.rect(-10, -10, SW + 20, base + 10);
      it.inner = new Path2D();
      for (let k = 0; k < circ.length; k++) { const [x, y, r] = circ[k]; if (k % 2) continue; it.inner.moveTo(x - r * 0.85, y + r * 0.1); it.inner.arc(x, y, r * 0.86, Math.PI * 1.08, Math.PI * 1.62); }
    }
    c.save();
    if (it.clip) c.clip(skyPath);
    if (!it.tower) c.clip(it.baseClip);
    // keyblock outline: stroke all puffs, then knock the insides back to paper
    stroke(c, L, it.path, KEY, 4.2, 'max');
    fill(c, L, it.path, PAPER, 'over');
    // lilac shading at the bottom of the cloud (a hand-wiped bokashi)
    if (L === 1) {
      c.save(); c.clip(it.path);
      const g0 = base - Math.min(h * 0.45, 150);
      const gr = c.createLinearGradient(0, g0, 0, base + 2);
      gr.addColorStop(0, 'rgb(0,0,0)'); gr.addColorStop(0.5, 'rgb(0,55,18)'); gr.addColorStop(1, 'rgb(0,140,55)');
      c.globalCompositeOperation = 'lighten'; c.fillStyle = gr; c.fillRect(0, g0, SW, base - g0 + 4);
      c.restore();
    }
    stroke(c, L, it.inner, V9({ clau: 0.9 }), 1.8, 'max');

    c.restore();
  }
}

// --- sprites
const FIR_DARK = V9({ bosc: 0.86, verd: 0.45, blau: 0.12 });
const FIR_LIT = V9({ bosc: 0.42, verd: 0.6, groc: 0.62 });
const FIR_NEAR = V9({ bosc: 1, verd: 0.55, blau: 0.45 });
const FIR_NEAR_LIT = V9({ bosc: 0.8, verd: 0.75, groc: 0.6 });
const WALL = V9({});
const WALL_SIDE = V9({ ocre: 0.32, lila: 0.22 });
const ROOF = V9({ teula: 1, ocre: 0.25 });
const ROOF_DARK = V9({ teula: 1, ocre: 0.2, lila: 0.4 });
const COW = V9({ teula: 0.55, ocre: 0.75 });
const SHEEP = V9({ ocre: 0.08 });
function drawSprite(c, L, s) {
  if (!s.p) s.p = spritePaths(s);
  for (const [path, vals, mode, w] of s.p) {
    if (w) stroke(c, L, path, vals, w, mode); else fill(c, L, path, vals, mode);
  }
}
function spritePaths(s) {
  const { x, y, s: S, t } = s;
  const out = [];
  if (s.kind === 'fir' && s.near) {
    // a tall fir close to us: tiers of drooping boughs with scalloped hems, drawn from the ground up
    const h = S, top = y - h, n = 7, wmax = h * 0.3;
    const trunk = new Path2D(); trunk.rect(x - h * 0.018, y - h * 0.16, h * 0.036, h * 0.2);
    out.push([trunk, V9({ teula: 0.55, ocre: 0.6, lila: 0.3 }), 'over'], [trunk, KEY, 'max', 2.4]);
    for (let k = n - 1; k >= 0; k--) {
      const f0 = k / n, f1 = (k + 1) / n;
      const yt = top + h * (0.02 + 0.8 * f0 ** 1.15) - h * 0.02, yb = top + h * (0.14 + 0.74 * f1 ** 1.05);
      const ww = wmax * (0.18 + 0.82 * f1) * (0.92 + 0.16 * hash1(k * 31 + Math.round(x)));
      const tier = new Path2D(), lit = new Path2D();
      tier.moveTo(x, yt);
      tier.quadraticCurveTo(x + ww * 0.35, yt + (yb - yt) * 0.45, x + ww, yb);
      const sc = 3 + (k > 2 ? 1 : 0);
      for (let q = 0; q < sc; q++) {
        const xa = x + ww - (2 * ww) * (q / sc), xb = x + ww - (2 * ww) * ((q + 1) / sc);
        tier.quadraticCurveTo((xa + xb) / 2, yb - (yb - yt) * 0.16, xb, yb + (q === sc - 1 ? 0 : (yb - yt) * 0.05));
      }
      tier.quadraticCurveTo(x - ww * 0.35, yt + (yb - yt) * 0.45, x, yt);
      lit.moveTo(x + ww * 0.08, yt + (yb - yt) * 0.18);
      lit.quadraticCurveTo(x + ww * 0.42, yt + (yb - yt) * 0.5, x + ww * 0.92, yb - (yb - yt) * 0.06);
      lit.quadraticCurveTo(x + ww * 0.6, yb - (yb - yt) * 0.2, x + ww * 0.25, yb - (yb - yt) * 0.1);
      lit.closePath();
      const needles = new Path2D();
      for (let q = 0; q < 5; q++) {
        const t = (q + 0.5) / 5, xx = x - ww * 0.75 + t * ww * 1.5, yy = yt + (yb - yt) * (0.55 + 0.25 * Math.sin(q * 2.1));
        needles.moveTo(xx, yy); needles.lineTo(xx + (xx > x ? 1 : -1) * (yb - yt) * 0.14, yy + (yb - yt) * 0.16);
      }
      out.push([tier, FIR_NEAR, 'over'], [lit, FIR_NEAR_LIT, 'over'], [needles, KEY, 'max', 2.0], [tier, KEY, 'max', 3.2]);
    }
    return out;
  }
  if (s.kind === 'fir') {
    // a slim, tiered fir: a column of three or four stacked fans
    const h = S, w = S * (0.36 + t * 0.1), tiers = h > 15 ? 4 : 3;
    const body = new Path2D(), lit = new Path2D();
    const top = y - h;
    body.moveTo(x, top);
    for (let k = 0; k < tiers; k++) {
      const yb = top + h * (0.32 + 0.68 * (k + 1) / tiers) - h * 0.08, ww = w * (0.55 + 0.45 * (k + 1) / tiers);
      body.lineTo(x + ww, yb); body.lineTo(x + ww * 0.42, yb - h * 0.07);
    }
    body.lineTo(x + w * 0.12, y - h * 0.06); body.lineTo(x - w * 0.12, y - h * 0.06);
    for (let k = tiers - 1; k >= 0; k--) {
      const yb = top + h * (0.32 + 0.68 * (k + 1) / tiers) - h * 0.08, ww = w * (0.55 + 0.45 * (k + 1) / tiers);
      body.lineTo(x - ww * 0.42, yb - h * 0.07); body.lineTo(x - ww, yb);
    }
    body.closePath();
    // the sunlit right flank
    lit.moveTo(x + 0.5, top + h * 0.12);
    for (let k = 0; k < tiers; k++) {
      const yb = top + h * (0.32 + 0.68 * (k + 1) / tiers) - h * 0.08, ww = w * (0.55 + 0.45 * (k + 1) / tiers);
      lit.lineTo(x + ww * 0.9, yb - 0.6); lit.lineTo(x + ww * 0.4, yb - h * 0.07);
    }
    lit.lineTo(x + w * 0.1, y - h * 0.1); lit.closePath();
    out.push([body, s.near ? FIR_NEAR : FIR_DARK, 'over']);
    out.push([lit, s.near ? FIR_NEAR_LIT : FIR_LIT, 'over']);
    if (S >= 11) out.push([body, KEY, 'max', s.near ? 4.2 : clamp(S / 14, 0.9, 1.7)]);

    if (S >= 11) { const trunk = new Path2D(); trunk.moveTo(x, y - h * 0.08); trunk.lineTo(x, y + 0.5); out.push([trunk, KEY, 'max', clamp(S / 16, 0.9, 1.6)]); }
  } else if (s.kind === 'house' || s.kind === 'church') {
    const w = S, wh = S * 0.5, rh = S * 0.42, sd = S * 0.38;
    const front = new Path2D(); front.rect(x - w / 2, y - wh, w, wh);
    const side = new Path2D(); side.moveTo(x + w / 2, y); side.lineTo(x + w / 2 + sd, y - sd * 0.45); side.lineTo(x + w / 2 + sd, y - wh - sd * 0.45); side.lineTo(x + w / 2, y - wh); side.closePath();
    const roof = new Path2D(); roof.moveTo(x - w / 2 - 1, y - wh); roof.lineTo(x - w / 2 + sd * 0.5, y - wh - rh); roof.lineTo(x + w / 2 + sd * 0.5, y - wh - rh); roof.lineTo(x + w / 2 + 1, y - wh); roof.closePath();
    const roofS = new Path2D(); roofS.moveTo(x + w / 2 + 1, y - wh); roofS.lineTo(x + w / 2 + sd * 0.5, y - wh - rh); roofS.lineTo(x + w / 2 + sd + 0.8, y - wh - sd * 0.45); roofS.closePath();
    out.push([front, WALL, 'over'], [side, WALL_SIDE, 'over'], [roof, ROOF, 'over'], [roofS, ROOF_DARK, 'over']);
    const lw = clamp(S / 12, 0.8, 1.4);
    out.push([front, KEY, 'max', lw], [side, KEY, 'max', lw], [roof, KEY, 'max', lw], [roofS, KEY, 'max', lw]);
    if (S > 9) { const win = new Path2D(); win.rect(x - w * 0.25, y - wh * 0.62, w * 0.14, wh * 0.26); win.rect(x + w * 0.1, y - wh * 0.62, w * 0.14, wh * 0.26); out.push([win, KEY, 'max']); }
    if (s.kind === 'church') {
      const tw = S * 0.42, th = S * 1.5, tx = x - w / 2 - tw * 0.2;
      const tower = new Path2D(); tower.rect(tx - tw / 2, y - th, tw, th);
      const cap = new Path2D(); cap.moveTo(tx - tw / 2 - 1, y - th); cap.lineTo(tx, y - th - S * 0.62); cap.lineTo(tx + tw / 2 + 1, y - th); cap.closePath();
      const bell = new Path2D(); bell.rect(tx - tw * 0.18, y - th + S * 0.16, tw * 0.36, S * 0.22);
      out.push([tower, WALL, 'over'], [cap, ROOF_DARK, 'over'], [tower, KEY, 'max', lw], [cap, KEY, 'max', lw], [bell, KEY, 'max']);
    }
  } else if (s.kind === 'cow') {
    const dir = t > 0.5 ? 1 : -1, w = S, h = S * 0.48;
    const body = new Path2D(); body.ellipse(x, y - h * 0.9, w * 0.5, h * 0.42, 0, 0, Math.PI * 2);
    const head = new Path2D(); head.ellipse(x + dir * w * 0.58, y - h * 1.05, w * 0.16, h * 0.24, dir * 0.4, 0, Math.PI * 2);
    const legs = new Path2D(); for (const lx of [-0.32, -0.15, 0.18, 0.34]) { legs.moveTo(x + lx * w, y - h * 0.6); legs.lineTo(x + lx * w, y); }
    out.push([body, COW, 'over'], [head, COW, 'over'], [legs, KEY, 'max', Math.max(0.8, S / 9)], [body, KEY, 'max', Math.max(0.7, S / 10)], [head, KEY, 'max', Math.max(0.7, S / 10)]);
  } else if (s.kind === 'sheep') {
    const body = new Path2D(); body.ellipse(x, y - S * 0.35, S * 0.5, S * 0.32, 0, 0, Math.PI * 2);
    out.push([body, SHEEP, 'over'], [body, KEY, 'max', Math.max(0.6, S / 7)]);
  }
  return out;
}
