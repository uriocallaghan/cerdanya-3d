// Mapa d'excursionista — relief worker.
// Builds global contour chains from the (smoothed) DEM and, per zoom level, the
// hachure strokes: seeds at regular arc-length intervals on the band contours,
// traced down the fall line to the next contour, width ∝ slope × shadow (light from NW).
let W = 0, H = 0, E = null, OK = null; // elevation, valid-cell mask
const PX = 56.3; // metres per grid unit (z11 at 42.45°N)

function elev(x, y) {
  if (x < 0) x = 0; else if (x > W - 1.001) x = W - 1.001;
  if (y < 0) y = 0; else if (y > H - 1.001) y = H - 1.001;
  const ix = x | 0, iy = y | 0, ax = x - ix, ay = y - iy, i = iy * W + ix;
  return (E[i] * (1 - ax) + E[i + 1] * ax) * (1 - ay) + (E[i + W] * (1 - ax) + E[i + W + 1] * ax) * ay;
}
function okAt(x, y) { const ix = Math.round(x), iy = Math.round(y); return ix >= 0 && iy >= 0 && ix < W && iy < H && OK[iy * W + ix] === 1; }

// ---- marching squares for many levels at once, then chaining ----
function contours(levels, bb) {
  const ci0 = bb ? Math.max(0, bb[0]) : 0, cj0 = bb ? Math.max(0, bb[1]) : 0, ci1 = bb ? Math.min(W - 1, bb[2]) : W - 1, cj1 = bb ? Math.min(H - 1, bb[3]) : H - 1;
  const nl = levels.length, l0 = levels[0], dl = levels[1] - levels[0];
  const segs = []; for (let k = 0; k < nl; k++) segs.push([]);
  for (let j = cj0; j < cj1; j++) for (let i = ci0; i < ci1; i++) {
    const p = j * W + i;
    if (!OK[p] || !OK[p + 1] || !OK[p + W] || !OK[p + W + 1]) continue;
    const a = E[p], b = E[p + 1], c = E[p + W + 1], d = E[p + W];
    const mn = Math.min(a, b, c, d), mx = Math.max(a, b, c, d);
    let k0 = Math.ceil((mn - l0) / dl), k1 = Math.floor((mx - l0) / dl);
    if (k0 < 0) k0 = 0; if (k1 > nl - 1) k1 = nl - 1;
    for (let k = k0; k <= k1; k++) {
      const L = l0 + k * dl + 0.01;
      const ca = a >= L ? 1 : 0, cb = b >= L ? 1 : 0, cc = c >= L ? 1 : 0, cd = d >= L ? 1 : 0;
      const code = ca | (cb << 1) | (cc << 2) | (cd << 3);
      if (code === 0 || code === 15) continue;
      // edge ids: top=H(i,j) left=V(i,j) bottom=H(i,j+1) right=V(i+1,j)
      const top = 2 * p, left = 2 * p + 1, bot = 2 * (p + W), right = 2 * (p + 1) + 1;
      const s = segs[k];
      switch (code) {
        case 1: case 14: s.push(top, left); break;
        case 2: case 13: s.push(top, right); break;
        case 3: case 12: s.push(left, right); break;
        case 4: case 11: s.push(right, bot); break;
        case 6: case 9: s.push(top, bot); break;
        case 7: case 8: s.push(left, bot); break;
        case 5: case 10: {
          const ctr = (a + b + c + d) / 4 >= L;
          if ((code === 5) === ctr) { s.push(top, right, left, bot); } else { s.push(top, left, right, bot); }
          break;
        }
      }
    }
  }
  const out = [];
  for (let k = 0; k < nl; k++) {
    const s = segs[k]; if (!s.length) continue;
    const L = l0 + k * dl + 0.01;
    const n1 = new Map(), n2 = new Map();
    for (let q = 0; q < s.length; q += 2) { const e1 = s[q], e2 = s[q + 1]; if (n1.has(e1)) n2.set(e1, e2); else n1.set(e1, e2); if (n1.has(e2)) n2.set(e2, e1); else n1.set(e2, e1); }
    const used = new Set();
    const pos = (e) => { const p = e >> 1, i = p % W, j = (p / W) | 0; if (e & 1) { const v0 = E[p], v1 = E[p + W]; const t = (L - v0) / (v1 - v0); return [i, j + t]; } const v0 = E[p], v1 = E[p + 1]; const t = (L - v0) / (v1 - v0); return [i + t, j]; };
    const walk = (start) => {
      const line = []; let prev = -1, cur = start, closed = false;
      while (true) {
        used.add(cur); const [x, y] = pos(cur); line.push(x, y);
        const a = n1.get(cur), b = n2.get(cur); const nx = a !== prev ? a : b;
        if (nx === undefined) break;
        if (used.has(nx)) { if (nx === start && line.length > 4) { line.push(line[0], line[1]); closed = true; } break; }
        prev = cur; cur = nx;
      }
      if (line.length >= 4) out.push({ level: Math.round(L), closed, pts: line });
    };
    for (const e of n1.keys()) if (!n2.has(e) && !used.has(e)) walk(e);
    for (const e of n1.keys()) if (!used.has(e)) walk(e);
  }
  return out;
}

// ---- hachures ----
const LX = -0.62, LY = -0.62, LZ = 0.48; // light from NW, fairly oblique
function grad(x, y) { const h = 0.5; return [(elev(x + h, y) - elev(x - h, y)) / (2 * h * PX), (elev(x, y + h) - elev(x, y - h)) / (2 * h * PX)]; }
function hachures(k, P, R) {
  const d = 2 ** k; // device px per unit
  const dh = P.dh, sp = P.sp / d, step = Math.max(0.12, 1.1 / d);
  let lo = 900; const levels = []; for (let L = Math.ceil(lo / dh) * dh; L < 2950; L += dh) levels.push(L);
  const M = 10; const lines = contours(levels, R ? [R[0] - M, R[1] - M, R[2] + M, R[3] + M] : null);
  const buf = []; const BK = 48; const bw = Math.ceil(W / BK), bh = Math.ceil(H / BK);
  const buckets = []; for (let i = 0; i < bw * bh; i++) buckets.push([]);
  let count = 0, maxLen = 0;
  for (let li = 0; li < lines.length; li++) {
    const { level, pts } = lines[li]; const stop = level - dh;
    // stagger alternate bands by half a spacing
    let next = ((level / dh) & 1) ? sp * 0.25 : sp * 0.06; let parity = 0; const hs = sp * 0.5;
    for (let q = 2; q < pts.length; q += 2) {
      const x0 = pts[q - 2], y0 = pts[q - 1], x1 = pts[q], y1 = pts[q + 1];
      const segL = Math.hypot(x1 - x0, y1 - y0);
      while (next <= segL) {
        const sx = x0 + (x1 - x0) * next / segL, sy = y0 + (y1 - y0) * next / segL;
        next += hs; parity ^= 1;
        if (R && (sx < R[0] || sy < R[1] || sx >= R[2] || sy >= R[3])) continue;
        let [gx, gy] = grad(sx, sy); let g = Math.hypot(gx, gy);
        if (g < P.minSlope) continue;
        if (parity === 0 && (g < 0.62 || P.sparse)) continue;
        const nl = Math.hypot(gx, gy, 1); const shade = 1 - Math.max(0, (-gx * LX + -gy * LY + LZ) / nl) / 0.95;
        const path = [sx, sy]; let x = sx, y = sy, len = 0, sumG = 0, n = 0, steep = 0;
        const maxL = P.maxLen / d;
        for (let it = 0; it < 200; it++) {
          [gx, gy] = grad(x, y); g = Math.hypot(gx, gy); if (g < P.minSlope * 0.6) break;
          sumG += g; n++; if (g > steep) steep = g;
          x -= gx / g * step; y -= gy / g * step; len += step;
          if (!okAt(x, y)) break;
          const e = elev(x, y);
          if (e <= stop) { path.push(x, y); break; }
          if (len >= maxL) { path.push(x, y); break; }
          if ((it & 1) === 1) path.push(x, y);
        }
        if (path.length < 4) continue;
        let p = path; { const m = p.length / 2; if (m > 2) { const ii = Math.round((m - 1) / 2); p = [p[0], p[1], p[ii * 2], p[ii * 2 + 1], p[(m - 1) * 2], p[(m - 1) * 2 + 1]]; } }
        const gm = sumG / Math.max(1, n);
        const sl = Math.min(1, Math.pow(gm / P.slopeRef, 1.25));
        const w = P.w0 * (0.08 + 0.92 * sl) * (0.55 + 0.8 * shade) * (gm > 0.62 ? 0.62 : 1);
        const ink = steep > 0.86 ? 2 : (gm > 0.48 ? 1 : 0);
        const bi = Math.min(bh - 1, Math.max(0, (sy / BK) | 0)) * bw + Math.min(bw - 1, Math.max(0, (sx / BK) | 0));
        buckets[bi].push(buf.length);
        buf.push(p.length / 2, w, ink, ...p);
        if (len > maxLen) maxLen = len; count++;
      }
      next -= segL;
    }
  }
  // flatten buckets -> sorted stroke buffer
  const data = new Float32Array(buf.length); const off = new Uint32Array(bw * bh + 1); let o = 0;
  for (let b = 0; b < bw * bh; b++) { off[b] = o; for (const s of buckets[b]) { const n = buf[s]; const len = 3 + n * 2; for (let m = 0; m < len; m++) data[o + m] = buf[s + m]; o += len; } }
  off[bw * bh] = o;
  return { k, data, off, BK, bw, bh, count, maxLen: maxLen + 1 };
}

self.onmessage = (ev) => {
  const m = ev.data;
  if (m.type === 'init') { W = m.W; H = m.H; E = m.E; OK = m.OK; return; }
  if (m.type === 'contours') {
    const t0 = performance.now(); const lines = contours(m.levels);
    // pack
    let n = 0; for (const l of lines) n += l.pts.length; const pts = new Float32Array(n); const meta = new Float32Array(lines.length * 3); let o = 0;
    lines.forEach((l, i) => { pts.set(l.pts, o); meta[i * 3] = o; meta[i * 3 + 1] = l.pts.length; meta[i * 3 + 2] = l.level; o += l.pts.length; });
    self.postMessage({ type: 'contours', id: m.id, pts, meta, ms: performance.now() - t0 }, [pts.buffer, meta.buffer]);
  }
  if (m.type === 'hachures') {
    const t0 = performance.now(); const r = hachures(m.k, m.P, m.R); r.R = m.R; r.rk = m.rk;
    self.postMessage({ type: 'hachures', id: m.id, ...r, ms: performance.now() - t0 }, [r.data.buffer, r.off.buffer]);
  }
};
