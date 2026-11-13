// Crack tracing: turn pixel-boundary edges into smooth polylines.
// hasV(x,y): crack between pixel (x,y) and (x+1,y)  -> segment (x+1,y)-(x+1,y+1)
// hasH(x,y): crack between pixel (x,y) and (x,y+1)  -> segment (x,y+1)-(x+1,y+1)
export function traceCracks(W, H, hasV, hasH) {
  const VW = W + 1, VH = H + 1;
  const vid = (x, y) => y * VW + x;
  // edges keyed: vertical edge at vertex (x,y)->(x,y+1): id = vid*2 ; horizontal (x,y)->(x+1,y): vid*2+1
  const used = new Uint8Array(VW * VH * 2);
  const exists = new Uint8Array(VW * VH * 2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x < W - 1 && hasV(x, y)) exists[vid(x + 1, y) * 2] = 1;
    if (y < H - 1 && hasH(x, y)) exists[vid(x, y + 1) * 2 + 1] = 1;
  }
  const edgesAt = (x, y) => {
    const r = [];
    if (y < VH - 1 && exists[vid(x, y) * 2]) r.push([vid(x, y) * 2, x, y + 1]);
    if (y > 0 && exists[vid(x, y - 1) * 2]) r.push([vid(x, y - 1) * 2, x, y - 1]);
    if (x < VW - 1 && exists[vid(x, y) * 2 + 1]) r.push([vid(x, y) * 2 + 1, x + 1, y]);
    if (x > 0 && exists[vid(x - 1, y) * 2 + 1]) r.push([vid(x - 1, y) * 2 + 1, x - 1, y]);
    return r;
  };
  const deg = (x, y) => edgesAt(x, y).length;
  const lines = [];
  const walk = (x, y, first) => {
    const pts = [x, y];
    let e = first;
    for (;;) {
      used[e[0]] = 1; x = e[1]; y = e[2]; pts.push(x, y);
      if (deg(x, y) !== 2) break;
      const nx = edgesAt(x, y).find((q) => !used[q[0]]);
      if (!nx) break;
      e = nx;
    }
    return pts;
  };
  for (let y = 0; y < VH; y++) for (let x = 0; x < VW; x++) {
    const d = deg(x, y); if (d === 0 || d === 2) continue;
    for (const e of edgesAt(x, y)) if (!used[e[0]]) lines.push(walk(x, y, e));
  }
  for (let y = 0; y < VH; y++) for (let x = 0; x < VW; x++) {
    for (const e of edgesAt(x, y)) if (!used[e[0]]) { const p = walk(x, y, e); p.closed = true; lines.push(p); }
  }
  return lines;
}

export function simplify(pts, eps) {
  const n = pts.length / 2; if (n < 3) return pts.slice();
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const st = [[0, n - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1;
    const ax = pts[a * 2], ay = pts[a * 2 + 1], bx = pts[b * 2], by = pts[b * 2 + 1];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i * 2] - ax) * dy - (pts[i * 2 + 1] - ay) * dx) / L; if (d > md) { md = d; mi = i; } }
    if (md > eps) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  const out = []; for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i * 2], pts[i * 2 + 1]);
  return out;
}

export function chaikin(pts, it = 2, closed = false) {
  let p = pts;
  for (let k = 0; k < it; k++) {
    const n = p.length / 2; if (n < 3) return p;
    const o = closed ? [] : [p[0], p[1]];
    const m = closed ? n : n - 1;
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % n;
      const ax = p[i * 2], ay = p[i * 2 + 1], bx = p[j * 2], by = p[j * 2 + 1];
      o.push(0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by, 0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by);
    }
    if (!closed) o.push(p[p.length - 2], p[p.length - 1]);
    p = o;
  }
  return p;
}

// light moving-average smoothing that keeps endpoints
export function smoothAvg(pts, it = 2, closed = false) {
  let p = pts.slice(); const n = p.length / 2;
  for (let k = 0; k < it; k++) {
    const q = p.slice();
    for (let i = 0; i < n; i++) {
      if (!closed && (i === 0 || i === n - 1)) continue;
      const a = (i - 1 + n) % n, b = (i + 1) % n;
      q[i * 2] = 0.25 * p[a * 2] + 0.5 * p[i * 2] + 0.25 * p[b * 2];
      q[i * 2 + 1] = 0.25 * p[a * 2 + 1] + 0.5 * p[i * 2 + 1] + 0.25 * p[b * 2 + 1];
    }
    p = q;
  }
  return p;
}

export function polyLen(p) { let s = 0; for (let i = 2; i < p.length; i += 2) s += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return s; }
