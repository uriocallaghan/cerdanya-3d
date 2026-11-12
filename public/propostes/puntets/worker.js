// Puntillisme — the painter (a module worker).
// Receives the three baked rasters (elevation, land cover, tone) and lays down
// every dot of the picture: where it goes, how big it is, which two pure
// pigments it may show (one for light, one for shade) and how lit it is.
// Dots are sent to the page in batches, coarse to fine, so the picture can
// start assembling while the small dots are still being placed.
//
// Dot record, 16 bytes:
//   u16 x, y, z        position (land: world metres packed over GEO.E / GEO.YMAX; sky: unit direction)
//   u8  size, appear   size jitter; screen size (CSS px × 32) at which the dot is allowed to appear
//   u8  sun, shade, haze, village   pigment ids; place id + 1 for village dots
//   u8  lit, r1, r2, flags          flags: bits 0-2 level, 3 a finer level covers this spot,
//                                    4 sky, 5 water, 6 cloud, 7 accent
import { GEO, C, RECIPES, FLOWERS, HAZE, SKY, pick, average } from './paleta.js';

const { W1, H1, M, EXAG, E, YMAX, MIST_Y, APRON } = GEO;
const W2 = W1 * 2, H2 = H1 * 2, N1 = W1 * H1, N2 = W2 * H2;
const SPACING = 1.42; // dot diameter / minimum distance between dots of a level

// ── deterministic randomness ───────────────────────────────────────────────
let seed = 0x9e3779b9;
function rnd() {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function hash2(x, y) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

// ── dot buffers ────────────────────────────────────────────────────────────
function makeBuf(cap) { const b = new ArrayBuffer(cap * 16); return { b, u16: new Uint16Array(b), u8: new Uint8Array(b), n: 0, cap }; }
function put(B, x, y, z, size, appear, sun, shade, haze, village, lit, r1, r2, flags) {
  if (B.n === B.cap) {
    const nb = new ArrayBuffer(B.cap * 2 * 16); new Uint8Array(nb).set(B.u8);
    B.b = nb; B.u16 = new Uint16Array(nb); B.u8 = new Uint8Array(nb); B.cap *= 2;
  }
  const i = B.n++, a = i * 8, o = i * 16;
  B.u16[a] = x; B.u16[a + 1] = y; B.u16[a + 2] = z;
  B.u8[o + 6] = size; B.u8[o + 7] = appear;
  B.u8[o + 8] = sun; B.u8[o + 9] = shade; B.u8[o + 10] = haze; B.u8[o + 11] = village;
  B.u8[o + 12] = lit; B.u8[o + 13] = r1; B.u8[o + 14] = r2; B.u8[o + 15] = flags;
}
function send(B, kind, level) {
  const buf = B.b.slice(0, B.n * 16);
  self.postMessage({ type: 'dots', kind, level, count: B.n, buf }, [buf]);
}

/**
 * Poisson-disc dart throwing on a grid: at most one dot per cell (cell = d/√2),
 * candidates tested against the 5×5 neighbourhood. Three passes come close to a
 * maximal blue-noise set.
 */
function poisson(d, x0, z0, x1, z1, ok, passes = 3, mark = null) {
  const c = d / Math.SQRT2, gw = Math.ceil((x1 - x0) / c), gh = Math.ceil((z1 - z0) / c);
  // sparse levels: `mark(add)` names the only cells worth visiting
  let cells = null;
  if (mark) {
    const seen = new Uint8Array(gw * gh), list = [];
    mark((xa, za, xb, zb) => {
      const ga = Math.max(0, Math.floor((xa - x0) / c)), gb = Math.min(gw - 1, Math.floor((xb - x0) / c)), ha = Math.max(0, Math.floor((za - z0) / c)), hb = Math.min(gh - 1, Math.floor((zb - z0) / c));
      for (let gy = ha; gy <= hb; gy++) for (let gx = ga; gx <= gb; gx++) { const gi = gy * gw + gx; if (!seen[gi]) { seen[gi] = 1; list.push(gi); } }
    });
    cells = Int32Array.from(list);
  }
  const n = cells ? cells.length : gw * gh;
  if (!n) return { px: new Float32Array(0), pz: new Float32Array(0), n: 0 };
  const grid = new Int32Array(gw * gh).fill(-1);
  let cap = 1 << 14, px = new Float32Array(cap), pz = new Float32Array(cap), cnt = 0;
  const d2 = d * d;
  // visit the cells in a scrambled order (a stride coprime with n) to avoid any scan-line grain
  let stride = Math.floor(n * 0.6180339887) | 1;
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  while (gcd(stride, n) !== 1) stride += 2;
  for (let pass = 0; pass < passes; pass++) {
    let ki = (pass * 7919) % n;
    for (let k = 0; k < n; k++) {
      ki += stride; if (ki >= n) ki -= n;
      const gi = cells ? cells[ki] : ki;
      if (grid[gi] >= 0) continue;
      const gx = gi % gw, gy = (gi - gx) / gw;
      const x = x0 + (gx + rnd()) * c, z = z0 + (gy + rnd()) * c;
      if (!ok(x, z)) continue;
      let fail = false;
      const ya = gy > 1 ? gy - 2 : 0, yb = gy < gh - 2 ? gy + 2 : gh - 1, xa = gx > 1 ? gx - 2 : 0, xb = gx < gw - 2 ? gx + 2 : gw - 1;
      for (let yy = ya; yy <= yb && !fail; yy++)
        for (let xx = xa; xx <= xb; xx++) {
          const j = grid[yy * gw + xx];
          if (j >= 0) { const dx = px[j] - x, dz = pz[j] - z; if (dx * dx + dz * dz < d2) { fail = true; break; } }
        }
      if (fail) continue;
      if (cnt === cap) { cap *= 2; const a = new Float32Array(cap); a.set(px); px = a; const b = new Float32Array(cap); b.set(pz); pz = b; }
      grid[gi] = cnt; px[cnt] = x; pz[cnt] = z; cnt++;
    }
  }
  return { px, pz, n: cnt };
}

// ═══════════════════════════════════════════════════════════════════════════
self.onmessage = (ev) => {
  const { alt, cover, tone, llocs, rius, cfg } = ev.data;
  const t0 = performance.now();
  const D0 = cfg.D0;

  // ── decode ───────────────────────────────────────────────────────────────
  const h = new Float32Array(N1), inside = new Uint8Array(N1);
  for (let i = 0; i < N1; i++) { h[i] = (alt[i * 4] * 256 + alt[i * 4 + 1]) / 8; inside[i] = alt[i * 4 + 2] > 127 ? 1 : 0; }
  const cls = new Uint8Array(N2);
  for (let i = 0; i < N2; i++) cls[i] = cover[i * 4];
  const tn = new Uint8Array(N1);
  for (let i = 0; i < N1; i++) tn[i] = tone[i * 4];

  // bounding box of the territory, world origin at its centre
  let bx0 = W1, bx1 = 0, by0 = H1, by1 = 0;
  for (let y = 0; y < H1; y++) for (let x = 0; x < W1; x++) if (inside[y * W1 + x]) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
  const cx = (bx0 + bx1 + 1) / 2, cz = (by0 + by1 + 1) / 2;
  const ax0 = Math.max(1, bx0 - APRON), ax1 = Math.min(W1 - 2, bx1 + APRON), ay0 = Math.max(1, by0 - APRON), ay1 = Math.min(H1 - 2, by1 + APRON);

  // ── the apron: ground invented around the outline, sinking into the mist ──
  // veil: 0 inside, rising to 1 at APRON pixels from the outline
  const veil = new Float32Array(N1).fill(1), src = new Int32Array(N1).fill(-1);
  {
    for (let i = 0; i < N1; i++) if (inside[i]) { veil[i] = 0; src[i] = i; }
    // nearest inside pixel by two-way propagation (forward and backward sweeps)
    const relax = (i, x, y, j) => {
      const s = src[j]; if (s < 0) return;
      const sx = s % W1, dd = Math.hypot(x - sx, y - (s - sx) / W1) / APRON;
      if (dd < veil[i]) { veil[i] = dd; src[i] = s; }
    };
    for (let rep = 0; rep < 2; rep++) {
      for (let y = ay0; y <= ay1; y++) for (let x = ax0; x <= ax1; x++) {
        const i = y * W1 + x; if (inside[i]) continue;
        relax(i, x, y, i - 1); relax(i, x, y, i - W1); relax(i, x, y, i - W1 - 1); relax(i, x, y, i - W1 + 1);
      }
      for (let y = ay1; y >= ay0; y--) for (let x = ax1; x >= ax0; x--) {
        const i = y * W1 + x; if (inside[i]) continue;
        relax(i, x, y, i + 1); relax(i, x, y, i + W1); relax(i, x, y, i + W1 + 1); relax(i, x, y, i + W1 - 1);
      }
    }
  }
  const hx = new Float32Array(N1).fill(MIST_Y);
  for (let i = 0; i < N1; i++) {
    if (inside[i]) hx[i] = h[i];
    else if (src[i] >= 0) { const f = 1 - smooth(0, 1, veil[i]); hx[i] = MIST_Y + (Math.max(h[src[i]], MIST_Y) - MIST_Y) * f * f * (0.55 + 0.45 * f); }
  }
  // soften the invented ground (not the real one)
  for (let pass = 0; pass < 4; pass++) {
    const t = hx.slice();
    for (let y = ay0; y <= ay1; y++) for (let x = ax0; x <= ax1; x++) {
      const i = y * W1 + x; if (inside[i]) continue;
      hx[i] = (t[i] * 2 + t[i - 1] + t[i + 1] + t[i - W1] + t[i + W1] + t[i - 2] + t[i + 2] + t[i - 2 * W1 < 0 ? i : i - 2 * W1] + t[i + 2 * W1 >= N1 ? i : i + 2 * W1]) / 10;
    }
  }
  const sampleH = (px, py) => {
    const fx = clamp(px - 0.5, 0, W1 - 1.001), fy = clamp(py - 0.5, 0, H1 - 1.001), x = fx | 0, y = fy | 0, u = fx - x, v = fy - y, i = y * W1 + x;
    return hx[i] * (1 - u) * (1 - v) + hx[i + 1] * u * (1 - v) + hx[i + W1] * (1 - u) * v + hx[i + W1 + 1] * u * v;
  };

  // ── light: which slopes face the sun, and who stands in whose shadow ─────
  const lit = new Float32Array(N1).fill(0.85);
  {
    const az = (GEO.SUN_AZ * Math.PI) / 180, el = (GEO.SUN_EL * Math.PI) / 180;
    const sx = Math.sin(az) * Math.cos(el), sy = Math.sin(el), sz = -Math.cos(az) * Math.cos(el);
    const ux = Math.sin(az), uz = -Math.cos(az), rise = (Math.tan(el) * M) / EXAG;
    const STEPS = [1, 2, 3, 4, 6, 8, 10, 13, 16, 20, 25, 30, 36, 43, 51, 60, 70, 82];
    // normals from a lightly smoothed surface
    const hs = hx.slice();
    for (let y = ay0; y <= ay1; y++) for (let x = ax0; x <= ax1; x++) { const i = y * W1 + x; hs[i] = (hx[i] * 4 + hx[i - 1] + hx[i + 1] + hx[i - W1] + hx[i + W1]) / 8; }
    for (let y = ay0; y <= ay1; y++)
      for (let x = ax0; x <= ax1; x++) {
        const i = y * W1 + x; if (src[i] < 0) continue;
        const gx = ((hs[i + 1] - hs[i - 1]) * EXAG) / (2 * M), gz = ((hs[i + W1] - hs[i - W1]) * EXAG) / (2 * M);
        const il = 1 / Math.hypot(gx, 1, gz), ndl = (-gx * sx + sy - gz * sz) * il;
        let occ = 0; const h0 = hx[i] + 6;
        for (let k = 0; k < STEPS.length; k++) {
          const t = STEPS[k], X = Math.round(x + ux * t), Y = Math.round(y + uz * t);
          if (X < 1 || Y < 1 || X >= W1 - 1 || Y >= H1 - 1) break;
          const r = (hx[Y * W1 + X] - h0) / (t * rise); if (r > occ) { occ = r; if (occ > 1.3) break; }
        }
        const shadow = 1 - smooth(0.8, 1.2, occ);
        lit[i] = 0.1 + 0.87 * (0.25 + 0.75 * shadow) * smooth(-0.3, 0.72, ndl);
      }
  }
  // the same light seen from afar: big dots read the broad forms, not every gully
  function blur(srcA, r) {
    const tmp = new Float32Array(N1), out = srcA.slice(), n = 2 * r + 1;
    for (let y = ay0; y <= ay1; y++) { let sum = 0; for (let k = -r; k <= r; k++) sum += srcA[y * W1 + clamp(ax0 + k, 0, W1 - 1)];
      for (let x = ax0; x <= ax1; x++) { tmp[y * W1 + x] = sum / n; sum += srcA[y * W1 + Math.min(W1 - 1, x + r + 1)] - srcA[y * W1 + Math.max(0, x - r)]; } }
    for (let x = ax0; x <= ax1; x++) { let sum = 0; for (let k = -r; k <= r; k++) sum += tmp[clamp(ay0 + k, ay0, ay1) * W1 + x];
      for (let y = ay0; y <= ay1; y++) { out[y * W1 + x] = sum / n; sum += tmp[Math.min(ay1, y + r + 1) * W1 + x] - tmp[Math.max(ay0, y - r) * W1 + x]; } }
    return out;
  }
  const lit2 = blur(lit, 1), lit1 = blur(blur(lit, 2), 2), lit0 = blur(blur(lit, 4), 3);
  const litFor = (L) => (L === 0 ? lit0 : L === 1 ? lit1 : L === 2 ? lit2 : lit);
  self.postMessage({ type: 'progress', what: 'llum', ms: Math.round(performance.now() - t0) });

  // ── where the detail is: villages, water, edges between covers, ridgelines ─
  const det = new Uint8Array(N2);
  let nDet1 = 0, nDet2 = 0, nIn2 = 0;
  {
    const ridge = new Uint8Array(N1);
    for (let y = ay0 + 2; y <= ay1 - 2; y++) for (let x = ax0 + 2; x <= ax1 - 2; x++) {
      const i = y * W1 + x; if (!inside[i]) continue;
      const lap = hx[i - 2] + hx[i + 2] + hx[i - 2 * W1] + hx[i + 2 * W1] - 4 * hx[i];
      if (lap < -34) ridge[i] = 1;
    }
    for (let y = 1; y < H2 - 1; y++)
      for (let x = 1; x < W2 - 1; x++) {
        const i = y * W2 + x, c = cls[i]; if (!c) continue;
        nIn2++;
        if (c === C.ROOF || c === C.WATER) { det[i] = 2; continue; }
        if (c !== cls[i + 1] || c !== cls[i - 1] || c !== cls[i + W2] || c !== cls[i - W2] || ridge[(y >> 1) * W1 + (x >> 1)]) det[i] = 1;
      }
    for (let i = 0; i < N2; i++) { if (det[i] === 1) nDet1++; else if (det[i] === 2) nDet2++; }
  }

  // ── places: a small grid to find the village a roof dot belongs to ────────
  const lonlat2px = (lon, lat) => {
    const s = Math.sin((lat * Math.PI) / 180), n = 2 ** GEO.Z * 256;
    return [((lon + 180) / 360) * n - GEO.X0 * 256, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - GEO.Y0 * 256];
  };
  const places = llocs.map((l, id) => { const [px, py] = lonlat2px(l.lon, l.lat); return { id, x: (px - cx) * M, z: (py - cz) * M, r: l.r, px, py }; });
  const PG = 1500, pgrid = new Map();
  for (const p of places) { const k = Math.floor(p.x / PG) + ',' + Math.floor(p.z / PG); (pgrid.get(k) || pgrid.set(k, []).get(k)).push(p); }
  function villageAt(x, z) {
    const gx = Math.floor(x / PG), gz = Math.floor(z / PG); let best = 0, bd = 1e9;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const l = pgrid.get(gx + a + ',' + (gz + b)); if (!l) continue;
      for (const p of l) { const d = Math.hypot(p.x - x, p.z - z) / p.r; if (d < bd && d < 2.2) { bd = d; best = p.id + 1; } }
    }
    return best;
  }

  // ── tell the page about the ground (for the camera, the labels and the under-painting) ──
  {
    // ground tone mesh
    const step = cfg.meshStep, gw = Math.floor((ax1 - ax0) / step) + 1, gh = Math.floor((ay1 - ay0) / step) + 1;
    const pos = new Float32Array(gw * gh * 3), col = new Uint8Array(gw * gh * 4);
    const cream = [246, 236, 212], avgSun = {}, avgShade = {};
    for (const k in RECIPES) { avgSun[k] = average(RECIPES[k].sun); avgShade[k] = average(RECIPES[k].shade); }
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      const x = ax0 + i * step, y = ay0 + j * step, k = j * gw + i, i1 = y * W1 + x;
      pos[k * 3] = (x + 0.5 - cx) * M; pos[k * 3 + 1] = hx[i1] * EXAG; pos[k * 3 + 2] = (y + 0.5 - cz) * M;
      const v = veil[i1], c = inside[i1] ? cls[(y * 2 + 1) * W2 + x * 2 + 1] || C.MEADOW : C.MIST, l = lit[i1];
      const a = avgSun[c] || avgSun[C.MEADOW], b = avgShade[c] || avgShade[C.MEADOW];
      for (let q = 0; q < 3; q++) col[k * 4 + q] = (b[q] + (a[q] - b[q]) * l) * 0.36 + cream[q] * 0.64;
      col[k * 4 + 3] = inside[i1] ? 255 : Math.round(255 * (1 - smooth(0.0, 0.1, v)));
    }
    const idx = new Uint32Array((gw - 1) * (gh - 1) * 6); let ni = 0;
    for (let j = 0; j < gh - 1; j++) for (let i = 0; i < gw - 1; i++) {
      const a = j * gw + i, b = a + 1, c = a + gw, d = c + 1;
      if (!col[a * 4 + 3] && !col[b * 4 + 3] && !col[c * 4 + 3] && !col[d * 4 + 3]) continue;
      idx[ni++] = a; idx[ni++] = c; idx[ni++] = b; idx[ni++] = b; idx[ni++] = c; idx[ni++] = d;
    }
    const hcopy = hx.slice();
    // a few hundred points of the territory, for fitting the opening view
    const fit = [];
    for (let y = by0; y <= by1; y += 9) for (let x = bx0; x <= bx1; x += 9) { const i = y * W1 + x; if (inside[i]) fit.push((x + 0.5 - cx) * M, hx[i] * EXAG, (y + 0.5 - cz) * M); }
    self.postMessage({
      type: 'ground', cx, cz, heights: hcopy, pos, col, idx: idx.slice(0, ni), fit: new Float32Array(fit),
      bbox: [(bx0 - cx) * M, (by0 - cz) * M, (bx1 + 1 - cx) * M, (by1 + 1 - cz) * M],
      places: places.map((p) => [p.x, sampleH(p.px, p.py) * EXAG, p.z]),
    }, [hcopy.buffer, pos.buffer, col.buffer]);
  }

  // ── the sky first: it is the backdrop ─────────────────────────────────────
  paintSky(cfg);
  self.postMessage({ type: 'progress', what: 'cel', ms: Math.round(performance.now() - t0) });

  // ── the land, level by level ──────────────────────────────────────────────
  const Lb = cfg.broadLevel; // finest level laid everywhere
  const thin1 = cfg.edgeShare; // share of the "edge" pixels that get one more level
  const wx0 = (ax0 - cx) * M, wz0 = (ay0 - cz) * M, wx1 = (ax1 + 1 - cx) * M, wz1 = (ay1 + 1 - cz) * M;
  const q16 = (v) => clamp(Math.round(((v + E) / (2 * E)) * 65535), 0, 65535);
  const y16 = (v) => clamp(Math.round((v / YMAX) * 65535), 0, 65535);

  /** finest level that fully covers the spot (px,py in z11 pixels) */
  function fullLevel(px, py) {
    const ix = px | 0, iy = py | 0; if (ix < 1 || iy < 1 || ix >= W1 - 1 || iy >= H1 - 1) return -1;
    const i1 = iy * W1 + ix;
    if (!inside[i1]) return veil[i1] < 0.3 ? cfg.apronLevel : veil[i1] < 0.55 ? Math.min(1, cfg.apronLevel) : veil[i1] < 1 ? 0 : -1;
    const d = det[((py * 2) | 0) * W2 + ((px * 2) | 0)];
    return d === 2 ? Lb + cfg.villageExtra : d === 1 && thin1 >= 1 ? Lb + 1 : Lb;
  }
  let total = 0;
  for (let L = 0; L <= Lb + Math.max(1, cfg.villageExtra); L++) {
    const D = D0 / 2 ** L, d = D / SPACING;
    const ok = (x, z) => {
      const px = x / M + cx, py = z / M + cz, ix = px | 0, iy = py | 0;
      if (ix < 1 || iy < 1 || ix >= W1 - 1 || iy >= H1 - 1) return false;
      const i1 = iy * W1 + ix;
      if (!inside[i1]) {
        const v = veil[i1];
        if (v >= 1 || L > cfg.apronLevel || (L > 1 && v > 0.3) || (L > 0 && v > 0.55)) return false;
        // the edge of the picture dissolves: fewer and fewer dots towards the mist
        return hash2(Math.floor(x / d), Math.floor(z / d) + L * 977) > smooth(0.5, 1.0, v) * 0.85;
      }
      if (L <= Lb) return true;
      const i2 = ((py * 2) | 0) * W2 + ((px * 2) | 0), dt = det[i2];
      if (dt === 2) return L <= Lb + cfg.villageExtra;
      if (dt === 1 && L === Lb + 1) return thin1 >= 1 || hash2(i2 % W2, (i2 / W2) | 0) < thin1;
      return false;
    };
    const tL = performance.now();
    // sparse levels: skip at once the cells with no detail anywhere near
    const mark = L <= Lb ? null : (add) => {
      const m2 = M / 2;
      for (let y = by0 * 2; y <= by1 * 2 + 1; y++) for (let x = bx0 * 2; x <= bx1 * 2 + 1; x++) {
        const i2 = y * W2 + x, dt = det[i2];
        if (dt === 2 ? L <= Lb + cfg.villageExtra : dt === 1 && L === Lb + 1 && (thin1 >= 1 || hash2(x, y) < thin1))
          add((x / 2 - cx) * M, (y / 2 - cz) * M, (x / 2 - cx) * M + m2, (y / 2 - cz) * M + m2);
      }
    };
    const P = poisson(d, wx0, wz0, wx1, wz1, ok, L >= 3 ? 2 : 3, mark);
    const B = makeBuf(Math.max(1024, P.n));
    const off = D * 0.42, litL = litFor(L), toneK = L <= 1 ? 0 : L === 2 ? 0.5 : 1, pw = L === 0 ? 2.2 : L === 1 ? 1.7 : L === 2 ? 1.25 : 1;
    // the rivers: a string of beads of water at every level, however thin the real stream
    if (L >= 1 && L <= Lb) {
      const seen = new Set(), cell = d * 0.8;
      for (let k = 0; k < rius.length; k += 3) {
        if (L === 1 && rius[k + 2] < 2) continue; // from afar only the Segre and its big tributaries
        const x = (rius[k] / 2 - cx) * M + (rnd() - 0.5) * d * 0.3, z = (rius[k + 1] / 2 - cz) * M + (rnd() - 0.5) * d * 0.3;
        const key = Math.round(x / cell) * 4096 + Math.round(z / cell); if (seen.has(key)) continue; seen.add(key);
        const r = RECIPES[C.WATER];
        put(B, q16(x), y16(sampleH(x / M + cx, z / M + cz) * EXAG + 12), q16(z), 60 + Math.floor(rnd() * 80), Math.round(1.2 * 32), pick(r.sun, rnd()), pick(r.shade, rnd()), pick(r.sun, rnd()), 0,
          200, Math.floor(rnd() * 256), Math.floor(rnd() * 256), (L & 7) | 32 | (L < Lb + cfg.villageExtra ? 8 : 0));
      }
    }
    for (let k = 0; k < P.n; k++) {
      const x = P.px[k], z = P.pz[k], px = x / M + cx, py = z / M + cz, ix = px | 0, iy = py | 0, i1 = iy * W1 + ix;
      const isIn = inside[i1], v = veil[i1];
      let c, dt = 0;
      if (isIn) { const i2 = ((py * 2) | 0) * W2 + ((px * 2) | 0); c = cls[i2] || C.MEADOW; dt = det[i2]; }
      else {
        // outside: the nearest real ground, more and more often replaced by mist
        const s = src[i1], sxp = s % W1, syp = (s - sxp) / W1;
        c = rnd() < 0.25 + 0.75 * smooth(0.0, 0.4, v) ? C.MIST : cls[(syp * 2 + 1) * W2 + sxp * 2 + 1] || C.MEADOW;
      }
      const rec = RECIPES[c] || RECIPES[C.MEADOW];
      let sun = pick(rec.sun, rnd(), pw), shade = pick(rec.shade, rnd(), pw);
      let flags = (L & 7) | (isIn ? 0 : 64), size = Math.floor(rnd() * 256), village = 0;
      // light: slope and cast shadow from the bake, small shapes from the photograph's tone
      let l = litL[i1] * (1 + toneK * 0.68 * (tn[i1] / 255 - 0.5));
      if (c === C.WATER) { flags |= 32; l = 0.8; }
      else if (c === C.ROOF) { village = villageAt(x, z); l = l * 0.8 + 0.17; }
      else if (c === C.SNOW) l = l * 0.9 + 0.1;
      else if ((c === C.MEADOW || c === C.ALPINE || c === C.DRY || (c >= C.FIELD && c < C.FIELD + 6)) && L >= 2 && rnd() < 0.028) {
        sun = shade = pick(FLOWERS, rnd()); flags |= 128; size = size >> 2; // wild flowers
      }
      // a finer level takes over here? then this dot can retire when it gets big on screen
      if (L < Lb + cfg.villageExtra &&
        fullLevel(px, py) > L && fullLevel(px + off / M, py) > L && fullLevel(px - off / M, py) > L && fullLevel(px, py + off / M) > L && fullLevel(px, py - off / M) > L) flags |= 8;
      // small dots where there is detail, broad ones in the open
      const ap = dt === 2 ? 1.2 : dt === 1 ? 1.5 : 1.8;
      put(B, q16(x), y16(sampleH(px, py) * EXAG), q16(z), size, Math.round(ap * 32), sun, shade, pick(HAZE, rnd()), village,
        Math.round(clamp(l, 0.02, 0.98) * 255), Math.floor(rnd() * 256), Math.floor(rnd() * 256), flags);
    }
    total += B.n;
    send(B, 'land', L);
    self.postMessage({ type: 'progress', what: 'nivell ' + L, ms: Math.round(performance.now() - tL) });
  }
  self.postMessage({
    type: 'done', ms: Math.round(performance.now() - t0), land: total,
    stats: { edges: +(nDet1 / nIn2).toFixed(3), fine: +(nDet2 / nIn2).toFixed(3) },
  });
};

// ═══════════════════════════════════════════════════════════════════════════
// The sky: a dome of dots around the valley. Azure above, towering cumulus,
// a dotted sun, and — below the horizon — range after range of far mountains
// fading into a sea of mist.
function paintSky(cfg) {
  const RAD = Math.PI / 180;
  const Db = cfg.skyD; // degrees: diameter of a broad sky dot
  const sunAz = GEO.SUN_AZ, sunEl = GEO.SUN_EL;
  const dir = (az, el) => [Math.sin(az * RAD) * Math.cos(el * RAD), Math.sin(el * RAD), -Math.cos(az * RAD) * Math.cos(el * RAD)];
  const S = dir(sunAz, sunEl);
  const wrap = (a) => ((a % 360) + 360) % 360;
  const adiff = (a, b) => { let d = wrap(a - b); if (d > 180) d -= 360; return d; };

  // periodic 1-D noise along the azimuth, for the far ridges
  const n1 = (x, per, s) => {
    const xi = Math.floor(x), f = x - xi, u = f * f * (3 - 2 * f);
    const a = hash2(((xi % per) + per) % per, s), b = hash2((((xi + 1) % per) + per) % per, s);
    return a + (b - a) * u;
  };
  const tri = (v) => 1 - Math.abs(2 * v - 1);
  const RIDGES = [ // crest base (deg), amplitude, lattice period count around the circle, how far down before the mist
    [0.6, 2.2, 30, 1.8], [-1.2, 3.0, 22, 2.4], [-3.6, 3.8, 15, 3.2], [-6.6, 4.8, 10, 4.2],
  ];
  const crest = (j, az) => {
    const [c, a, per] = RIDGES[j], x = (wrap(az) / 360) * per;
    return c + a * (0.52 * Math.pow(tri(n1(x, per, j * 7 + 1)), 1.4) + 0.32 * tri(n1(x * 2, per * 2, j * 7 + 2)) + 0.16 * tri(n1(x * 5, per * 5, j * 7 + 3)));
  };

  // ── clouds, rasterised as overlapping puffs ──────────────────────────────
  const CRES = 0.15, CEL0 = -2, CW = Math.round(360 / CRES), CH = Math.round(52 / CRES);
  const cs = new Float32Array(CW * CH).fill(-1);
  function cloud(a0, base, w, hgt) {
    const towers = [];
    const nt = 1 + Math.floor(rnd() * 2.6);
    for (let t = 0; t < nt; t++) towers.push({ u: (rnd() - 0.5) * 0.9 * (nt > 1 ? 1 : 0.3), hh: t === 0 ? 1 : 0.45 + rnd() * 0.4, ww: 0.22 + rnd() * 0.2 });
    const top = (u) => { // u in [-1,1] across the cloud → height fraction
      let m = 0.2 * Math.sqrt(Math.max(0, 1 - u * u)); // the low shelf
      for (const t of towers) { const q = (u - t.u) / t.ww; if (Math.abs(q) < 1) m = Math.max(m, t.hh * Math.pow(1 - q * q, 0.42)); }
      return m;
    };
    const puffs = [];
    const np = Math.round(46 + w * 2.2);
    for (let k = 0; k < np; k++) {
      const u = (rnd() * 2 - 1) * 0.98, tp = top(u); if (tp < 0.05) continue;
      const yf = tp * Math.pow(rnd(), 0.45);
      const r = w * (0.055 + 0.07 * rnd()) * (0.75 + 0.5 * (1 - yf));
      puffs.push({ a: a0 + (u * w) / 2, e: base + Math.max(yf * hgt - r * 0.55, r * 0.25), r, yf });
    }
    puffs.sort((p, q) => q.e - p.e); // top first; the lower billows come forward
    const side = clamp(adiff(sunAz, a0) / 50, -1, 1);
    let lx = side * 0.62, ly = 0.78; const ll = Math.hypot(lx, ly); lx /= ll; ly /= ll;
    for (const p of puffs) {
      const rc = Math.ceil(p.r / CRES) + 1, ca = Math.round(p.a / CRES), ce = Math.round((p.e - CEL0) / CRES);
      for (let dy = -rc; dy <= rc; dy++) {
        const y = ce + dy; if (y < 0 || y >= CH) continue;
        const el = CEL0 + y * CRES; if (el < base) continue;
        for (let dx = -rc; dx <= rc; dx++) {
          const ddx = (dx * CRES) / p.r, ddy = (dy * CRES) / p.r, q = ddx * ddx + ddy * ddy; if (q > 1) continue;
          const x = (((ca + dx) % CW) + CW) % CW;
          // each billow: bright towards the sun, falling to lilac on its far side and towards the flat base
          let s = 0.56 + 0.5 * (ddx * lx + ddy * ly) + 0.3 * ((el - base) / hgt - 0.45);
          s *= 0.5 + 0.5 * smooth(0, 0.3 * hgt, el - base);
          cs[y * CW + x] = clamp(s, 0, 1);
        }
      }
    }
  }
  // big towers all around; none in front of the sun; small fair-weather cumulus near the horizon
  let a = cfg.viewAz - 12;
  for (let k = 0; k < 14; k++) {
    const w = 15 + rnd() * 16, hg = 8 + rnd() * 14, base = 2.6 + rnd() * 3.2;
    if (Math.abs(adiff(a, sunAz)) > 26) cloud(a, base, w, hg);
    a += w * 0.5 + 11 + rnd() * 15;
    if (a > cfg.viewAz - 12 + 345) break;
  }
  for (let k = 0; k < 22; k++) {
    const az = rnd() * 360, w = 5 + rnd() * 7;
    cloud(az, 1.2 + rnd() * 2.2, w, 2 + rnd() * 2.6);
  }
  // edges of the clouds (silhouette and the creases between billows): small dots there
  const cedge = new Uint8Array(CW * CH);
  for (let y = 1; y < CH - 1; y++) for (let x = 0; x < CW; x++) {
    const i = y * CW + x, v = cs[i], r = cs[y * CW + ((x + 1) % CW)], u = cs[i + CW];
    const sil = (v >= 0) !== (r >= 0) || (v >= 0) !== (u >= 0);
    const crease = v >= 0 && r >= 0 && u >= 0 && (Math.abs(v - r) > 0.16 || Math.abs(v - u) > 0.16);
    if (sil || crease) { cedge[i] = 1; cedge[i + CW] = 1; cedge[i - CW] = 1; cedge[y * CW + ((x + 1) % CW)] = 1; cedge[y * CW + ((x + CW - 1) % CW)] = 1; }
  }
  const cloudAt = (az, el) => {
    const y = Math.round((el - CEL0) / CRES); if (y < 0 || y >= CH) return -1;
    return cs[y * CW + (((Math.round(wrap(az) / CRES) % CW) + CW) % CW)];
  };
  const cloudEdgeAt = (az, el) => {
    const y = Math.round((el - CEL0) / CRES); if (y < 0 || y >= CH) return 0;
    return cedge[y * CW + (((Math.round(wrap(az) / CRES) % CW) + CW) % CW)];
  };
  const ridgeLayer = (az, el) => { // nearest layer in front of this direction, or -1
    if (el > 2.6) return -1;
    for (let j = RIDGES.length - 1; j >= 0; j--) if (el < crest(j, az)) return j;
    return -1;
  };

  // ── colour of the sky in a direction ──────────────────────────────────────
  const out = { sun: 0, shade: 0, lit: 235, flags: 0 };
  function paint(az, el) {
    out.flags = 16; out.lit = 236;
    const j = ridgeLayer(az, el);
    if (j >= 0) {
      const cr = crest(j, az), below = cr - el, span = RIDGES[j][3];
      // the foot of each range sinks into mist; below the last one it is all mist
      const mist = j === RIDGES.length - 1 ? smooth(0.5, 1.15, below / span) : smooth(0.55, 1.2, below / span) * 0.62;
      if (rnd() < mist) {
        const deep = smooth(-24, -70, el);
        out.sun = pick(rnd() < deep ? SKY.deep : SKY.mist, rnd()); out.shade = pick(SKY.deep, rnd()); out.lit = 215;
        return;
      }
      // flanks towards the sun are warm, the others cool: spurs run down from the peaks
      const side = clamp(adiff(sunAz, az) / 35, -1, 1);
      const sl = (crest(j, az + 0.6) - crest(j, az - 0.6)) * (Math.abs(side) < 0.3 ? 1 : side);
      const lightP = clamp(0.5 + sl * 1.5 + (vnoise(az * 0.9 + j * 9, el * 1.6) - 0.5) * 0.45 - below / span * 0.25, 0.06, 0.94);
      out.sun = pick(SKY.ridgeLight[j], rnd()); out.shade = pick(SKY.ridgeShade[j], rnd());
      out.lit = Math.round(lightP * 255);
      return;
    }
    const s = cloudAt(az, el);
    if (s >= 0) {
      const v = s + (rnd() - 0.5) * 0.2;
      out.sun = pick(v > 0.6 ? SKY.cloudTop : v > 0.36 ? SKY.cloudMid : SKY.cloudLow, rnd());
      out.shade = pick(v > 0.6 ? SKY.cloudMid : SKY.cloudLow, rnd());
      out.lit = Math.round(clamp(0.55 + s * 0.5, 0, 0.97) * 255); out.flags = 16 | 64;
      return;
    }
    // open sky
    const d = dir(az, el), ang = Math.acos(clamp(d[0] * S[0] + d[1] * S[1] + d[2] * S[2], -1, 1)) / RAD;
    const g = 0.85 * Math.exp(-((ang / 7) ** 2)) + 0.33 * Math.exp(-((ang / 21) ** 2)) + 0.1 * Math.exp(-((ang / 48) ** 2));
    const rec = rnd() < smooth(13, 46, el) ? SKY.zenith : rnd() < smooth(0.5, 15, el) ? SKY.mid : SKY.low;
    if (rnd() < g) { out.sun = pick(ang < 2.4 ? SKY.sun : SKY.glow, rnd()); out.shade = pick(SKY.low, rnd()); out.lit = 245; return; }
    out.sun = pick(rec, rnd()); out.shade = pick(rec === SKY.zenith ? SKY.mid : rec === SKY.mid ? SKY.low : SKY.mid, rnd());
    out.lit = 228;
  }

  // ── Poisson-disc on the sphere: latitude bands of nearly square cells ─────
  function spherePoisson(dDeg, elMin, elMax, ok, passes = 2) {
    const c = dDeg / Math.SQRT2, rows = Math.ceil((elMax - elMin) / c);
    const ncol = new Int32Array(rows), start = new Int32Array(rows + 1);
    for (let r = 0; r < rows; r++) { ncol[r] = Math.max(1, Math.ceil((360 * Math.cos((elMin + (r + 0.5) * c) * RAD)) / c)); start[r + 1] = start[r] + ncol[r]; }
    const grid = new Int32Array(start[rows]).fill(-1);
    let cap = 1 << 14, vx = new Float32Array(cap), vy = new Float32Array(cap), vz = new Float32Array(cap), az = new Float32Array(cap), el = new Float32Array(cap), n = 0;
    const lim = (2 * Math.sin((dDeg * RAD) / 2)) ** 2;
    for (let pass = 0; pass < passes; pass++)
      for (let r = 0; r < rows; r++)
        for (let q = 0; q < ncol[r]; q++) {
          const gi = start[r] + q; if (grid[gi] >= 0) continue;
          const A = ((q + rnd()) / ncol[r]) * 360, Ee = elMin + (r + rnd()) * c;
          if (Ee > elMax || !ok(A, Ee)) continue;
          const v = dir(A, Ee); let fail = false;
          for (let rr = Math.max(0, r - 2); rr <= Math.min(rows - 1, r + 2) && !fail; rr++) {
            const nc = ncol[rr], cc = Math.floor((A / 360) * nc);
            for (let dc = -2; dc <= 2; dc++) {
              const j = grid[start[rr] + (((cc + dc) % nc) + nc) % nc];
              if (j >= 0) { const dx = vx[j] - v[0], dy = vy[j] - v[1], dz = vz[j] - v[2]; if (dx * dx + dy * dy + dz * dz < lim) { fail = true; break; } }
            }
          }
          if (fail) continue;
          if (n === cap) { cap *= 2; for (const [o, set] of [[vx, (x) => (vx = x)], [vy, (x) => (vy = x)], [vz, (x) => (vz = x)], [az, (x) => (az = x)], [el, (x) => (el = x)]]) { const t = new Float32Array(cap); t.set(o); set(t); } }
          grid[gi] = n; vx[n] = v[0]; vy[n] = v[1]; vz[n] = v[2]; az[n] = A; el[n] = Ee; n++;
        }
    return { vx, vy, vz, az, el, n };
  }
  const u16 = (v) => clamp(Math.round(v * 32767 + 32768), 0, 65535);
  const B = makeBuf(1 << 16);
  const emit = (P, level, apLo) => {
    for (let k = 0; k < P.n; k++) {
      paint(P.az[k], P.el[k]);
      put(B, u16(P.vx[k]), u16(P.vy[k]), u16(P.vz[k]), Math.floor(rnd() * 256), apLo, out.sun, out.shade, out.sun, 0, out.lit, Math.floor(rnd() * 256), Math.floor(rnd() * 256), out.flags | level);
    }
  };
  const nearCrest = (az, el, lo, hi) => {
    if (el > 3.2 || el < -11) return false;
    for (let j = 0; j < RIDGES.length; j++) { const d = crest(j, az) - el; if (d > lo && d < hi * RIDGES[j][3]) return true; }
    return false;
  };
  // 1. the sea of mist under everything: big dots
  emit(spherePoisson((Db * 1.9) / SPACING, -90, -20.5, () => true), 2, 0);
  // 2. the broad sky, coarser towards the zenith
  emit(spherePoisson((Db * 1.6) / SPACING, 31, 60, () => true), 4, 0);
  emit(spherePoisson(Db / SPACING, -22, 32, () => true), 0, 0);
  // 3. medium dots for the clouds and the far ranges
  emit(spherePoisson((Db * 0.62) / SPACING, -11, 50, (az, el) => cloudAt(az, el) >= 0 || cloudEdgeAt(az, el) === 1 || nearCrest(az, el, -0.3, 0.6)), 1, 0);
  // 4. small dots on the edges of clouds and along the crests
  emit(spherePoisson((Db * 0.42) / SPACING, -8, 48, (az, el) => cloudEdgeAt(az, el) === 1 || nearCrest(az, el, -0.16, 0.07)), 5, 0);
  // 5. the sun: rings of dots, tighter and whiter towards the centre
  {
    let e1 = [-S[2], 0, S[0]]; const l1 = Math.hypot(e1[0], e1[2]); e1 = [e1[0] / l1, 0, e1[2] / l1];
    const e2 = [S[1] * e1[2] - S[2] * e1[1], S[2] * e1[0] - S[0] * e1[2], S[0] * e1[1] - S[1] * e1[0]];
    let rho = 0, stepR = Db * 0.5;
    while (rho < 34) {
      const circ = 2 * Math.PI * Math.max(rho, 0.01), cnt = rho === 0 ? 1 : Math.max(6, Math.round(circ / (stepR * 0.95)));
      const ph = rnd() * 6.28, keep = rho < 3.2 ? 1 : 0.92 * Math.exp(-(rho - 3.2) / 10);
      for (let k = 0; k < cnt; k++) {
        if (rnd() > keep) continue;
        const f = ph + (k / cnt) * 6.2832 + (rnd() - 0.5) * 0.25 / Math.max(1, rho), rr = (rho + (rnd() - 0.5) * stepR * 0.25) * RAD;
        const cf = Math.cos(f), sf = Math.sin(f), cr = Math.cos(rr), sr = Math.sin(rr);
        const v = [cr * S[0] + sr * (cf * e1[0] + sf * e2[0]), cr * S[1] + sr * (cf * e1[1] + sf * e2[1]), cr * S[2] + sr * (cf * e1[2] + sf * e2[2])];
        const el = Math.asin(clamp(v[1], -1, 1)) / RAD, az = wrap(Math.atan2(v[0], -v[2]) / RAD);
        if (el < 3 || (rho > 2.6 && cloudAt(az, el) >= 0)) continue;
        const rec = rho < 2.3 ? SKY.sun : rho < 7.5 ? SKY.glow : rho < 17 ? [2, 30, 1, 34, 3, 10, 8, 14, 0, 12] : [1, 36, 8, 22, 15, 22, 0, 20];
        const c = pick(rec, rnd());
        put(B, u16(v[0]), u16(v[1]), u16(v[2]), Math.floor(rnd() * 256), 0, c, pick(SKY.glow, rnd()), c, 0, 240, Math.floor(rnd() * 256), Math.floor(rnd() * 256), 16 | 3);
      }
      rho += stepR; stepR *= 1.045;
    }
  }
  send(B, 'sky', 0);
}
