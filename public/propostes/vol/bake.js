// Vol — load-time baking. Pure functions over typed arrays (also runnable in Node for previews).
// Turns the raw DEM / inset mask / orthophoto into the three things the ray marcher needs:
//   · a height + signed-distance field (float, with mip chain),
//   · a small land-cover map (forest / field tone / village / water),
//   · a tileable noise atlas for brushwork and clouds.

export const W = 1280, H = 1024;
export const KM_PER_PX = 0.0564;       // z11 web-mercator pixel at 42.45°N
export const EXAG = 1.7;               // vertical exaggeration
export const DATUM = 900;              // metres mapped to y = 0
export const metresToY = (m) => ((m - DATUM) / 1000) * EXAG;
export const yToMetres = (y) => (y / EXAG) * 1000 + DATUM;

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Push-pull hole filling: values where valid[i]==0 get a smooth extrapolation of their valid surroundings. */
function pushPull(val, valid, w, h, channels = 1) {
  const levels = [{ val, valid, w, h }];
  while (levels[levels.length - 1].w > 1 || levels[levels.length - 1].h > 1) {
    const p = levels[levels.length - 1];
    const cw = Math.max(1, Math.ceil(p.w / 2)), ch = Math.max(1, Math.ceil(p.h / 2));
    const cv = new Float32Array(cw * ch * channels), cm = new Uint8Array(cw * ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      let n = 0; const acc = [0, 0, 0, 0];
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const sx = x * 2 + dx, sy = y * 2 + dy;
        if (sx >= p.w || sy >= p.h) continue;
        const si = sy * p.w + sx;
        if (!p.valid[si]) continue;
        n++; for (let c = 0; c < channels; c++) acc[c] += p.val[si * channels + c];
      }
      const ci = y * cw + x;
      if (n) { cm[ci] = 1; for (let c = 0; c < channels; c++) cv[ci * channels + c] = acc[c] / n; }
    }
    levels.push({ val: cv, valid: cm, w: cw, h: ch });
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const p = levels[l], c = levels[l + 1];
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const i = y * p.w + x;
      if (p.valid[i]) continue;
      // bilinear-ish pull from the coarser level
      const fx = Math.min(c.w - 1, Math.max(0, (x - 0.5) / 2)), fy = Math.min(c.h - 1, Math.max(0, (y - 0.5) / 2));
      const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(c.w - 1, x0 + 1), y1 = Math.min(c.h - 1, y0 + 1);
      const ax = fx - x0, ay = fy - y0;
      for (let k = 0; k < channels; k++) {
        const a = c.val[(y0 * c.w + x0) * channels + k], b = c.val[(y0 * c.w + x1) * channels + k];
        const d = c.val[(y1 * c.w + x0) * channels + k], e = c.val[(y1 * c.w + x1) * channels + k];
        p.val[i * channels + k] = (a * (1 - ax) + b * ax) * (1 - ay) + (d * (1 - ax) + e * ax) * ay;
      }
    }
    // after pulling, everything at this level counts as valid for the finer one
    p.valid = p.valid.slice(); p.valid.fill(1);
  }
}

/** 3-4 chamfer distance (in pixels) to the nearest pixel where src[i] != 0. */
function chamfer(src, w, h) {
  const d = new Float32Array(w * h);
  const A = 1, B = Math.SQRT2, INF = 1e9;
  for (let i = 0; i < d.length; i++) d[i] = src[i] ? 0 : INF;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; let v = d[i]; if (v === 0) continue;
    if (x > 0) v = Math.min(v, d[i - 1] + A);
    if (y > 0) { v = Math.min(v, d[i - w] + A); if (x > 0) v = Math.min(v, d[i - w - 1] + B); if (x < w - 1) v = Math.min(v, d[i - w + 1] + B); }
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x; let v = d[i]; if (v === 0) continue;
    if (x < w - 1) v = Math.min(v, d[i + 1] + A);
    if (y < h - 1) { v = Math.min(v, d[i + w] + A); if (x < w - 1) v = Math.min(v, d[i + w + 1] + B); if (x > 0) v = Math.min(v, d[i + w - 1] + B); }
    d[i] = v;
  }
  return d;
}

function boxBlur(src, w, h, r, passes = 1) {
  let a = src, b = new Float32Array(w * h);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) { // horizontal
      let acc = 0; const row = y * w;
      for (let x = -r; x <= r; x++) acc += a[row + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) { b[row + x] = acc / (2 * r + 1); acc += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)]; }
    }
    for (let x = 0; x < w; x++) { // vertical
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += b[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) { a[y * w + x] = acc / (2 * r + 1); acc += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x]; }
    }
  }
  return a;
}

/** Binary min-heap on (key, index) pairs. */
class Heap {
  constructor(n) { this.k = new Float32Array(n); this.v = new Int32Array(n); this.n = 0; }
  push(key, val) { let i = this.n++; const k = this.k, v = this.v; while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = key; v[i] = val; }
  pop() { const k = this.k, v = this.v, top = v[0], n = --this.n; const key = k[n], val = v[n]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= key) break; k[i] = k[c]; v[i] = v[c]; i = c; } k[i] = key; v[i] = val; return top; }
}

/**
 * @param dem   Uint8ClampedArray RGBA (terrarium) W×H
 * @param inset Uint8ClampedArray RGBA (terrarium, cut inside the outline)
 * @param photo Uint8ClampedArray RGBA orthophoto
 * @param places [{px, py, priority}] in grid pixels
 */
export function bake(dem, inset, photo, places) {
  const N = W * H;
  const m = new Float32Array(N), valid = new Uint8Array(N), inside = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const j = i * 4;
    const hm = dem[j] * 256 + dem[j + 1] + dem[j + 2] / 256 - 32768;
    m[i] = hm; valid[i] = hm > 1 ? 1 : 0;
    inside[i] = inset[j] * 256 + inset[j + 1] + inset[j + 2] / 256 - 32768 > 1 ? 1 : 0;
  }
  // close enclave holes: outside pixels not connected to the image border become land
  {
    const seen = new Uint8Array(N), stack = new Int32Array(N); let sp = 0;
    const push = (i) => { if (!inside[i] && !seen[i]) { seen[i] = 1; stack[sp++] = i; } };
    for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
    for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
    while (sp) { const i = stack[--sp], x = i % W, y = (i / W) | 0; if (x > 0) push(i - 1); if (x < W - 1) push(i + 1); if (y > 0) push(i - W); if (y < H - 1) push(i + W); }
    for (let i = 0; i < N; i++) if (!inside[i] && !seen[i]) inside[i] = 1;
  }
  pushPull(m, valid, W, H, 1);

  // signed distance to the coast, px (positive outside)
  const outside = new Uint8Array(N); for (let i = 0; i < N; i++) outside[i] = inside[i] ? 0 : 1;
  const dOut = chamfer(inside, W, H), dIn = chamfer(outside, W, H);
  const sdf = new Float32Array(N);
  for (let i = 0; i < N; i++) sdf[i] = inside[i] ? -(dIn[i] - 0.5) : dOut[i] - 0.5;

  // bounding box of the land, px
  let x0 = W, y0 = H, x1 = 0, y1 = 0, mMax = 0, mMin = 1e9;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (!inside[i]) continue; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (m[i] > mMax) mMax = m[i]; if (m[i] < mMin) mMin = m[i]; }

  // ---- hydrology: priority-flood from the coast gives every cell a downhill parent; accumulate upstream area
  const acc = new Float32Array(N), parent = new Int32Array(N).fill(-1), order = new Int32Array(N); let on = 0;
  let outlet = -1;
  {
    const heap = new Heap(N), done = new Uint8Array(N);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x; if (!inside[i]) continue;
      if (!inside[i - 1] || !inside[i + 1] || !inside[i - W] || !inside[i + W]) { heap.push(m[i], i); done[i] = 1; }
    }
    const nb = [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1];
    while (heap.n) {
      const i = heap.pop(); order[on++] = i;
      for (let k = 0; k < 8; k++) { const j = i + nb[k]; if (!inside[j] || done[j]) continue; done[j] = 1; parent[j] = i; heap.push(Math.max(m[j], m[i] + 0.001), j); }
    }
    for (let k = on - 1; k >= 0; k--) { const i = order[k]; acc[i] += 1; if (parent[i] >= 0) acc[parent[i]] += acc[i]; }
    let best = 0; for (let k = 0; k < on; k++) { const i = order[k]; if (parent[i] < 0 && acc[i] > best) { best = acc[i]; outlet = i; } }
  }
  // lakes: perfectly flat patches of the DEM
  const water = new Float32Array(N);
  {
    const flat = new Uint8Array(N);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (!inside[i]) continue; const c = m[i]; if (Math.abs(m[i - 1] - c) < 0.02 && Math.abs(m[i + 1] - c) < 0.02 && Math.abs(m[i - W] - c) < 0.02 && Math.abs(m[i + W] - c) < 0.02) flat[i] = 1; }
    const lab = new Int32Array(N), stack = new Int32Array(N); let id = 0;
    for (let s = 0; s < N; s++) {
      if (!flat[s] || lab[s]) continue; id++; let sp = 0, cnt = 0; stack[sp++] = s; lab[s] = id; const members = [];
      while (sp) { const i = stack[--sp]; members.push(i); cnt++; for (const d of [-1, 1, -W, W]) { const j = i + d; if (flat[j] && !lab[j]) { lab[j] = id; stack[sp++] = j; } } }
      if (cnt >= 10) for (const i of members) { water[i] = 1; water[i - 1] = water[i + 1] = water[i - W] = water[i + W] = 1; }
    }
  }
  // rivers: wide enough upstream area; width grows with the catchment
  for (let k = 0; k < on; k++) {
    const i = order[k], a = acc[i];
    if (a < 900) continue;
    const s = 0.55 + 0.45 * sstep(900, 30000, a);
    water[i] = Math.max(water[i], s);
    if (a > 6000) for (const d of [-1, 1, -W, W]) water[i + d] = Math.max(water[i + d], s * 0.75);
  }

  // ---- slope & aspect from real metres
  const slope = new Float32Array(N), north = new Float32Array(N);
  const cell = KM_PER_PX * 1000;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x; const gx = (m[i + 1] - m[i - 1]) / (2 * cell), gy = (m[i + W] - m[i - W]) / (2 * cell);
    slope[i] = Math.hypot(gx, gy);                 // tan of the slope angle
    north[i] = -gy / (slope[i] + 1e-4);            // >0: downhill points north (obaga)… gy>0 means higher to the south
  }
  // ---- land cover from the photo (information only)
  const ph = new Float32Array(N * 3), pv = new Uint8Array(N);
  for (let i = 0; i < N; i++) { const j = i * 4; pv[i] = photo[j + 3] > 200 ? 1 : 0; ph[i * 3] = photo[j]; ph[i * 3 + 1] = photo[j + 1]; ph[i * 3 + 2] = photo[j + 2]; }
  pushPull(ph, pv, W, H, 3);
  const forest = new Float32Array(N), tone = new Float32Array(N), lumaA = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const r = ph[i * 3], g = ph[i * 3 + 1], b = ph[i * 3 + 2];
    lumaA[i] = 0.3 * r + 0.59 * g + 0.11 * b;
  }
  const lumaMean = boxBlur(Float32Array.from(lumaA), W, H, 40, 2);
  for (let i = 0; i < N; i++) {
    const r = ph[i * 3], g = ph[i * 3 + 1], b = ph[i * 3 + 2], L = lumaA[i];
    const warm = (r - b) / (L + 20);                 // the two mosaics differ: warm (south) vs neutral (north)
    const green = (g - 0.5 * (r + b)) / (L + 20);
    const rel = (L - lumaMean[i]) / (lumaMean[i] + 20);
    const el = m[i];
    // darker than its surroundings (the two mosaics have different exposures, so only relative darkness is trusted)
    let f = sstep(0.02, -0.2, rel) * 0.8 + sstep(70, 45, L) * 0.3 + sstep(0.04, 0.14, green) * sstep(0.1, -0.05, rel) * 0.35;
    f *= sstep(1020, 1200, el) * sstep(2360, 2150, el);       // tree line
    f *= 0.4 + 0.6 * sstep(0.05, 0.2, slope[i]);              // forests keep to the slopes
    f *= 0.75 + 0.5 * sstep(-0.3, 0.6, north[i]);             // and prefer the shady side
    forest[i] = clamp01(f);
    // field tone: 0 fresh green … 1 ripe gold / ploughed
    tone[i] = clamp01(sstep(0.02, 0.22, warm - 0.25 - green * 2.0) * sstep(70, 120, L));
  }
  // the plain: gentle, low ground without forest — where the patchwork of fields goes
  const slopeS = boxBlur(Float32Array.from(slope), W, H, 2, 1);
  const plain = new Float32Array(N);
  for (let i = 0; i < N; i++) plain[i] = sstep(0.15, 0.085, slopeS[i]) * sstep(1640, 1500, m[i]) * (1 - sstep(0.35, 0.6, forest[i]));
  const plainS = boxBlur(plain, W, H, 2, 1);
  for (let i = 0; i < N; i++) tone[i] = plainS[i] > 0.5 ? 0.3 + 0.7 * tone[i] : 0.0;
  const forestS = boxBlur(forest, W, H, 1, 1);
  const toneS = tone;
  // villages: soft blobs at the places, broken up later in the shader
  const village = new Float32Array(N);
  for (const p of places) {
    const rad = [0, 5.0, 7.0, 11, 18][p.priority] ?? 5.0;
    const R = Math.ceil(rad * 1.6);
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const x = Math.round(p.px) + dx, y = Math.round(p.py) + dy; if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const d = Math.hypot(x - p.px, (y - p.py) * 1.15) / rad;
      const v = Math.exp(-d * d * 2.2);
      const i = y * W + x; if (v > village[i]) village[i] = v;
    }
  }
  const land = new Uint8Array(N * 4);
  const waterS = boxBlur(Float32Array.from(water), W, H, 1, 1);
  for (let i = 0; i < N; i++) {
    const wv = Math.max(water[i] * 0.85, waterS[i] * 1.25);
    land[i * 4] = Math.round(255 * clamp01(forestS[i]));
    land[i * 4 + 1] = Math.round(255 * toneS[i]);
    land[i * 4 + 2] = Math.round(255 * clamp01(village[i]));
    land[i * 4 + 3] = Math.round(255 * clamp01(wv));
  }

  // ---- float field for the GPU: R = y (km, exaggerated), G = signed distance (km)
  const field = new Float32Array(N * 2), yCPU = new Float32Array(N);
  for (let i = 0; i < N; i++) { const y = metresToY(m[i]); yCPU[i] = y; field[i * 2] = y; field[i * 2 + 1] = sdf[i] * KM_PER_PX; }
  const mips = [{ w: W, h: H, data: field }];
  while (mips.length < 7) {
    const p = mips[mips.length - 1], w = p.w >> 1, h = p.h >> 1, d = new Float32Array(w * h * 2);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 2; c++) {
      const a = (y * 2 * p.w + x * 2) * 2 + c;
      d[(y * w + x) * 2 + c] = 0.25 * (p.data[a] + p.data[a + 2] + p.data[a + p.w * 2] + p.data[a + p.w * 2 + 2]);
    }
    mips.push({ w, h, data: d });
  }
  return {
    mips, land, yCPU, metres: m, inside, sdfPx: sdf,
    box: { x0, y0, x1, y1 }, yMax: metresToY(mMax), yMin: metresToY(mMin),
    outlet: outlet >= 0 ? { px: outlet % W, py: (outlet / W) | 0 } : null,
  };
}

// ---------------------------------------------------------------- noise atlas (256², tileable)
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function perlinTile(size, period, seed) {
  const r = rng(seed), g = new Float32Array(period * period * 2);
  for (let i = 0; i < period * period; i++) { const a = r() * Math.PI * 2; g[i * 2] = Math.cos(a); g[i * 2 + 1] = Math.sin(a); }
  const out = new Float32Array(size * size), f = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = (x / size) * period, fy = (y / size) * period, x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0;
    const gi = (ix, iy) => ((iy % period) * period + (ix % period)) * 2;
    const d = (ix, iy, dx, dy) => { const k = gi(ix, iy); return g[k] * dx + g[k + 1] * dy; };
    const u = f(ax), v = f(ay);
    const a = d(x0, y0, ax, ay), b = d(x0 + 1, y0, ax - 1, ay), c = d(x0, y0 + 1, ax, ay - 1), e = d(x0 + 1, y0 + 1, ax - 1, ay - 1);
    out[y * size + x] = (a + (b - a) * u) * (1 - v) + (c + (e - c) * u) * v;
  }
  return out;
}
function worleyTile(size, cells, seed) {
  const r = rng(seed), pts = new Float32Array(cells * cells * 2);
  for (let i = 0; i < cells * cells; i++) { pts[i * 2] = r(); pts[i * 2 + 1] = r(); }
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = (x / size) * cells, fy = (y / size) * cells, cx = Math.floor(fx), cy = Math.floor(fy); let best = 9;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const ix = cx + dx, iy = cy + dy, k = (((iy % cells) + cells) % cells * cells + ((ix % cells) + cells) % cells) * 2;
      const d = Math.hypot(ix + pts[k] - fx, iy + pts[k + 1] - fy); if (d < best) best = d;
    }
    out[y * size + x] = best;
  }
  return out;
}
export function makeNoise(size = 256) {
  const out = new Uint8Array(size * size * 4);
  const fbm = (periods, amps, seed) => { const acc = new Float32Array(size * size); let tot = 0; periods.forEach((p, k) => { const n = perlinTile(size, p, seed + k * 17); for (let i = 0; i < acc.length; i++) acc[i] += n[i] * amps[k]; tot += amps[k]; }); for (let i = 0; i < acc.length; i++) acc[i] = clamp01(0.5 + (acc[i] / tot) * 1.55); return acc; };
  const R = fbm([4, 8, 16, 32], [1, 0.5, 0.25, 0.12], 11);
  const B = fbm([16, 32, 64, 128], [1, 0.7, 0.45, 0.3], 97);
  const w1 = worleyTile(size, 6, 5), w2 = worleyTile(size, 17, 9), w3 = worleyTile(size, 24, 3);
  const dome = (d, r) => Math.sqrt(Math.max(0, 1 - (d / r) * (d / r)));
  for (let i = 0; i < size * size; i++) {
    // cumulus lobes: true spherical caps (a height field of these is the top of a pile of balls), two sizes
    const g = Math.max(dome(w1[i], 0.86), 0.2 + 0.62 * dome(w2[i], 0.9));
    out[i * 4] = Math.round(R[i] * 255);
    out[i * 4 + 1] = Math.round(clamp01(g) * 255);
    out[i * 4 + 2] = Math.round(B[i] * 255);
    out[i * 4 + 3] = Math.round(dome(w3[i], 0.8) * 255);  // small domes: fir crowns, dabs
  }
  return out;
}
