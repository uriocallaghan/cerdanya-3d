// Marching squares → closed rings, Douglas–Peucker simplification, separable box blur.

export function blur(src, W, H, r, passes = 2) {
  const [rx, ry] = Array.isArray(r) ? r : [r, r];
  let a = src, b = new Float32Array(W * H);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < H; y++) { // horizontal
      let acc = 0; const o = y * W;
      for (let x = -rx; x <= rx; x++) acc += a[o + Math.min(W - 1, Math.max(0, x))];
      for (let x = 0; x < W; x++) {
        b[o + x] = acc / (2 * rx + 1);
        acc += a[o + Math.min(W - 1, x + rx + 1)] - a[o + Math.max(0, x - rx)];
      }
    }
    const c = a === src ? new Float32Array(W * H) : a;
    for (let x = 0; x < W; x++) { // vertical
      let acc = 0;
      for (let y = -ry; y <= ry; y++) acc += b[Math.min(H - 1, Math.max(0, y)) * W + x];
      for (let y = 0; y < H; y++) {
        c[y * W + x] = acc / (2 * ry + 1);
        acc += b[Math.min(H - 1, y + ry + 1) * W + x] - b[Math.max(0, y - ry) * W + x];
      }
    }
    a = c;
  }
  return a;
}

// Rings of the region f >= t. Field is treated as -inf outside the grid so rings close.
export function contours(f, W, H, t) {
  const v = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? -1e9 : f[y * W + x]);
  // edge ids: horizontal edge between (x,y)-(x+1,y): id = (y*(W+2)+x)*2 ; vertical (x,y)-(x,y+1): +1  (coords shifted by +1)
  const key = (x, y, vert) => ((y + 1) * (W + 3) + (x + 1)) * 2 + (vert ? 1 : 0);
  const pt = (x, y, vert) => {
    if (vert) { const a = v(x, y), b = v(x, y + 1); const k = a === b ? 0.5 : (t - a) / (b - a); return [x, y + Math.min(1, Math.max(0, k))]; }
    const a = v(x, y), b = v(x + 1, y); const k = a === b ? 0.5 : (t - a) / (b - a); return [x + Math.min(1, Math.max(0, k)), y];
  };
  const next = new Map(); // from edge key -> to edge key ; segments oriented with region on the left
  const pos = new Map();
  const seg = (e0, e1) => { next.set(e0[0], e1[0]); pos.set(e0[0], e0[1]); pos.set(e1[0], e1[1]); };
  for (let y = -1; y < H; y++) for (let x = -1; x < W; x++) {
    const a = v(x, y) >= t, b = v(x + 1, y) >= t, c = v(x + 1, y + 1) >= t, d = v(x, y + 1) >= t;
    const code = (a ? 8 : 0) | (b ? 4 : 0) | (c ? 2 : 0) | (d ? 1 : 0);
    if (code === 0 || code === 15) continue;
    const T = () => [key(x, y, false), pt(x, y, false)];
    const R = () => [key(x + 1, y, true), pt(x + 1, y, true)];
    const B = () => [key(x, y + 1, false), pt(x, y + 1, false)];
    const L = () => [key(x, y, true), pt(x, y, true)];
    switch (code) {
      case 1: seg(L(), B()); break;
      case 2: seg(B(), R()); break;
      case 3: seg(L(), R()); break;
      case 4: seg(R(), T()); break;
      case 5: { const ctr = (v(x, y) + v(x + 1, y) + v(x + 1, y + 1) + v(x, y + 1)) / 4 >= t; if (ctr) { seg(L(), T()); seg(R(), B()); } else { seg(L(), B()); seg(R(), T()); } break; }
      case 6: seg(B(), T()); break;
      case 7: seg(L(), T()); break;
      case 8: seg(T(), L()); break;
      case 9: seg(T(), B()); break;
      case 10: { const ctr = (v(x, y) + v(x + 1, y) + v(x + 1, y + 1) + v(x, y + 1)) / 4 >= t; if (ctr) { seg(T(), R()); seg(B(), L()); } else { seg(T(), L()); seg(B(), R()); } break; }
      case 11: seg(T(), R()); break;
      case 12: seg(R(), L()); break;
      case 13: seg(R(), B()); break;
      case 14: seg(B(), L()); break;
    }
  }
  const rings = [];
  for (const start of next.keys()) {
    if (!next.has(start)) continue;
    const ring = [];
    let k = start;
    while (next.has(k)) { ring.push(pos.get(k)); const n = next.get(k); next.delete(k); k = n; }
    if (ring.length > 2) rings.push(ring);
  }
  return rings;
}

export function simplify(pts, tol) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop();
    let md = -1, mi = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L;
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

export const ringArea = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const [x0, y0] = r[i], [x1, y1] = r[(i + 1) % r.length]; s += x0 * y1 - x1 * y0; } return s / 2; };

export function simplifyRing(r, tol) {
  let m = 0, md = -1;
  for (let i = 1; i < r.length; i++) { const d = (r[i][0] - r[0][0]) ** 2 + (r[i][1] - r[0][1]) ** 2; if (d > md) { md = d; m = i; } }
  const a = simplify(r.slice(0, m + 1), tol), b = simplify([...r.slice(m), r[0]], tol);
  return [...a, ...b.slice(1, -1)];
}
