// Small raster helpers for the marquetry bake.
export function blur(src, W, H, sigma) {
  // separable gaussian, edge-clamped
  const r = Math.max(1, Math.ceil(sigma * 3)), k = new Float32Array(2 * r + 1);
  let s = 0;
  for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma)); s += k[i + r]; }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0;
    for (let i = -r; i <= r; i++) a += src[y * W + Math.min(W - 1, Math.max(0, x + i))] * k[i + r];
    tmp[y * W + x] = a;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0;
    for (let i = -r; i <= r; i++) a += tmp[Math.min(H - 1, Math.max(0, y + i)) * W + x] * k[i + r];
    out[y * W + x] = a;
  }
  return out;
}

// 1D squared EDT (Felzenszwalb)
function edt1d(f, n, d, v, z) {
  let k = 0; v[0] = 0; z[0] = -1e20; z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s;
    while (true) {
      s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      if (s <= z[k]) { k--; if (k < 0) { k = 0; break; } } else break;
    }
    k++; v[k] = q; z[k] = s; z[k + 1] = 1e20;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
}
// Euclidean distance to nearest pixel where mask=1
export function edt(mask, W, H) {
  const INF = 1e20, g = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) g[i] = mask[i] ? 0 : INF;
  const n = Math.max(W, H), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < W; x++) { for (let y = 0; y < H; y++) f[y] = g[y * W + x]; edt1d(f, H, d, v, z); for (let y = 0; y < H; y++) g[y * W + x] = d[y]; }
  for (let y = 0; y < H; y++) { for (let x = 0; x < W; x++) f[x] = g[y * W + x]; edt1d(f, W, d, v, z); for (let x = 0; x < W; x++) g[y * W + x] = Math.sqrt(d[x]); }
  return g;
}

// connected components (4-connectivity) of equal label values; returns comp ids (0 for label 0 if skip0)
export function components(lab, W, H, skip0 = true) {
  const comp = new Int32Array(W * H).fill(-1), stack = new Int32Array(W * H);
  let n = 0;
  const sizes = [];
  for (let i = 0; i < W * H; i++) {
    if (comp[i] >= 0) continue;
    if (skip0 && lab[i] === 0) { comp[i] = 0; continue; }
    const id = ++n, L = lab[i]; let sp = 0, cnt = 0;
    stack[sp++] = i; comp[i] = id;
    while (sp) {
      const p = stack[--sp]; cnt++;
      const x = p % W, y = (p - x) / W;
      if (x > 0 && comp[p - 1] < 0 && lab[p - 1] === L) { comp[p - 1] = id; stack[sp++] = p - 1; }
      if (x < W - 1 && comp[p + 1] < 0 && lab[p + 1] === L) { comp[p + 1] = id; stack[sp++] = p + 1; }
      if (y > 0 && comp[p - W] < 0 && lab[p - W] === L) { comp[p - W] = id; stack[sp++] = p - W; }
      if (y < H - 1 && comp[p + W] < 0 && lab[p + W] === L) { comp[p + W] = id; stack[sp++] = p + W; }
    }
    sizes[id] = cnt;
  }
  return { comp, n, sizes };
}

// merge components smaller than minSize into the neighbouring label they touch most (iterated)
export function removeSmall(lab, W, H, minSize, protect = () => false) {
  for (let iter = 0; iter < 6; iter++) {
    const { comp, n, sizes } = components(lab, W, H);
    const small = new Uint8Array(n + 1);
    let any = false;
    for (let c = 1; c <= n; c++) if (sizes[c] < minSize) { small[c] = 1; any = true; }
    if (!any) break;
    const votes = new Map();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, c = comp[i];
      if (!c || !small[c] || protect(lab[i])) continue;
      for (const j of [i - 1, i + 1, i - W, i + W]) {
        if (j < 0 || j >= W * H || comp[j] === c || lab[j] === 0) continue;
        let m = votes.get(c); if (!m) votes.set(c, (m = new Map()));
        m.set(lab[j], (m.get(lab[j]) || 0) + 1);
      }
    }
    const to = new Map();
    for (const [c, m] of votes) { let best = 0, bl = 0; for (const [l, v] of m) if (v > best) { best = v; bl = l; } to.set(c, bl); }
    let changed = 0;
    for (let i = 0; i < W * H; i++) { const c = comp[i]; if (c && small[c] && to.has(c)) { lab[i] = to.get(c); changed++; } }
    if (!changed) break;
  }
  return lab;
}

// majority filter on integer labels (square radius r), keeps 0 untouched
export function modeFilter(lab, W, H, r) {
  const out = new Int32Array(lab);
  const cnt = new Map();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (!lab[i]) continue;
    cnt.clear();
    for (let j = -r; j <= r; j++) for (let k = -r; k <= r; k++) {
      const yy = y + j, xx = x + k; if (yy < 0 || yy >= H || xx < 0 || xx >= W) continue;
      const l = lab[yy * W + xx]; if (!l) continue; cnt.set(l, (cnt.get(l) || 0) + 1);
    }
    let best = 0, bl = lab[i];
    for (const [l, v] of cnt) if (v > best || (v === best && l === lab[i])) { best = v; bl = l; }
    out[i] = bl;
  }
  return out;
}

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
