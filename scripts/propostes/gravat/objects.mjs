// Engraved objects: an occlusion mask (front-to-back drawing), fir trees, forests.
import { rng } from './hatch.mjs';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Mask {
  constructor(W, H, k = 2) { this.W = W; this.H = H; this.k = k; this.w = W * k; this.h = H * k; this.m = new Uint8Array(this.w * this.h); }
  at(x, y) {
    const i = Math.floor(x * this.k), j = Math.floor(y * this.k);
    if (i < 0 || j < 0 || i >= this.w || j >= this.h) return 0;
    return this.m[j * this.w + i];
  }
  // scanline polygon fill (pts in units)
  fill(pts, v = 1) {
    const k = this.k, n = pts.length / 2;
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) { y0 = Math.min(y0, pts[i * 2 + 1]); y1 = Math.max(y1, pts[i * 2 + 1]); }
    const ja = Math.max(0, Math.floor(y0 * k)), jb = Math.min(this.h - 1, Math.ceil(y1 * k));
    const xs = [];
    for (let j = ja; j <= jb; j++) {
      const yy = (j + 0.5) / k;
      xs.length = 0;
      for (let i = 0, p = n - 1; i < n; p = i++) {
        const ay = pts[p * 2 + 1], by = pts[i * 2 + 1];
        if ((ay <= yy && by > yy) || (by <= yy && ay > yy)) {
          const ax = pts[p * 2], bx = pts[i * 2];
          xs.push(ax + ((yy - ay) / (by - ay)) * (bx - ax));
        }
      }
      xs.sort((a, b) => a - b);
      for (let q = 0; q + 1 < xs.length; q += 2) {
        const ia = Math.max(0, Math.ceil(xs[q] * k - 0.5)), ib = Math.min(this.w - 1, Math.floor(xs[q + 1] * k - 0.5));
        for (let i = ia; i <= ib; i++) this.m[j * this.w + i] = v;
      }
    }
  }
  fillDisc(x, y, r, v = 1) {
    const k = this.k;
    for (let j = Math.max(0, Math.floor((y - r) * k)); j <= Math.min(this.h - 1, Math.ceil((y + r) * k)); j++)
      for (let i = Math.max(0, Math.floor((x - r) * k)); i <= Math.min(this.w - 1, Math.ceil((x + r) * k)); i++) {
        const dx = (i + 0.5) / k - x, dy = (j + 0.5) / k - y;
        if (dx * dx + dy * dy <= r * r) this.m[j * this.w + i] = v;
      }
  }
  // split a stroke into the runs that are not covered
  clip(st) {
    const out = [];
    let cur = null;
    const n = st.w.length;
    const push = (x, y, w) => { (cur ??= { p: [], w: [], layer: st.layer }).p.push(x, y); cur.w.push(w); };
    const flush = () => { if (cur && cur.w.length >= 2) out.push(cur); cur = null; };
    for (let i = 0; i < n; i++) {
      const x = st.p[i * 2], y = st.p[i * 2 + 1], w = st.w[i];
      if (i > 0) {
        const px = st.p[i * 2 - 2], py = st.p[i * 2 - 1], pw = st.w[i - 1];
        const L = Math.hypot(x - px, y - py);
        const steps = Math.max(1, Math.ceil(L / 0.5));
        for (let s = 1; s < steps; s++) {
          const t = s / steps, qx = px + (x - px) * t, qy = py + (y - py) * t;
          if (this.at(qx, qy)) flush(); else push(qx, qy, pw + (w - pw) * t);
        }
      }
      if (this.at(x, y)) flush(); else push(x, y, w);
    }
    flush();
    return out;
  }
  // downsample to 1x boolean (any covered)
  toUnits() {
    const out = new Uint8Array(this.W * this.H), k = this.k;
    for (let j = 0; j < this.h; j++) for (let i = 0; i < this.w; i++) if (this.m[j * this.w + i]) out[((j / k) | 0) * this.W + ((i / k) | 0)] = 1;
    return out;
  }
}

const S = (pts, w, layer = 5) => ({ p: pts, w, layer });
// a straight tapered stroke from a to b, widths wa -> wb, with n points
export function line(ax, ay, bx, by, wa, wb, n = 4, layer = 5) {
  const p = [], w = [];
  for (let i = 0; i < n; i++) { const t = i / (n - 1); p.push(ax + (bx - ax) * t, ay + (by - ay) * t); w.push(wa + (wb - wa) * t); }
  return S(p, w, layer);
}
// quadratic curve stroke with a swelling width profile
export function curve(ax, ay, cx, cy, bx, by, wmax, n = 8, prof = 'swell', layer = 5) {
  const p = [], w = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), u = 1 - t;
    p.push(u * u * ax + 2 * u * t * cx + t * t * bx, u * u * ay + 2 * u * t * cy + t * t * by);
    const f = prof === 'swell' ? Math.sin(Math.PI * Math.min(1, Math.max(0, t * 0.9 + 0.05))) ** 0.7 : prof === 'in' ? 1 - t * 0.85 : 0.2 + t * 0.8;
    w.push(wmax * f);
  }
  return S(p, w, layer);
}

// ---------------------------------------------------------------- fir tree
// x,yb base, h height (units), shade 0..1 (overall darkness), r rng
// returns {strokes, sil (polygon)}
export function fir(x, yb, h, shade, r, o = {}) {
  const strokes = [];
  const hw = h * (o.slim ?? 0.21);
  const yt = yb - h;
  const lean = (r() - 0.5) * h * 0.03;
  if (h < 4.4) {
    // a spike: thick at the base, drawn to a point
    const wb = clamp(hw * 1.3, 0.45, 1.3) * (0.7 + shade * 0.5);
    strokes.push(S([x, yb, x + lean * 0.5, yb - h * 0.5, x + lean, yt], [wb, wb * 0.6, 0.08]));
    return { strokes, sil: [x - hw, yb, x + lean, yt, x + hw, yb] };
  }
  const n = clamp(Math.round(h / 4.2), 2, 14);
  const tierH = (h * 0.92) / n;
  const L = [], Rr = [];
  for (let k = 0; k < n; k++) {
    const f = (k + 1) / n;
    const yk = yt + h * 0.08 + (k + 1) * tierH;
    const wk = hw * Math.pow(f, 0.85) * (0.9 + r() * 0.2);
    const ax = x + lean * (1 - f);
    L.push(ax - wk, yk, ax - wk * 0.55, yk - tierH * 0.4);
    Rr.push(ax + wk, yk, ax + wk * 0.55, yk - tierH * 0.4);
  }
  // silhouette polygon (apex, right side down, left side up)
  const sil = [x + lean, yt];
  for (let k = 0; k < n; k++) sil.push(Rr[k * 4 + 2], Rr[k * 4 + 3], Rr[k * 4], Rr[k * 4 + 1]);
  sil.push(x + h * 0.03, yb, x - h * 0.03, yb);
  for (let k = n - 1; k >= 0; k--) sil.push(L[k * 4], L[k * 4 + 1], L[k * 4 + 2], L[k * 4 + 3]);
  const wl = clamp(h * 0.035, 0.35, 1.6); // line weight scale
  if (h < 22) {
    // axis
    strokes.push(line(x + lean, yt, x, yb, 0.1, wl * 0.9, 2));
    for (let k = 0; k < n; k++) {
      const yk = Rr[k * 4 + 1], ax = x + lean * (1 - (k + 1) / n);
      // shadow side branch: thick, down-right
      strokes.push(curve(ax, yk - tierH * 0.85, ax + (Rr[k * 4] - ax) * 0.5, yk - tierH * 0.45, Rr[k * 4], yk, wl * (1.1 + shade), 4));
      if (h > 9 && (shade > 0.35 || k % 2 === 0)) strokes.push(line(ax + 0.2, yk - tierH * 0.15, Rr[k * 4] * 0.6 + ax * 0.4, yk + 0.1, wl * 0.8, wl * 0.3, 2));
      // lit side: a thin flick
      if (r() < 0.6) strokes.push(line(ax, yk - tierH * 0.8, L[k * 4], yk, wl * 0.5, wl * 0.2, 2));
    }
    return { strokes, sil };
  }
  // larger fir: tiers of drooping boughs
  strokes.push(line(x + lean, yt - 0.5, x + lean * 0.3, yt + tierH * 1.2, 0.1, wl * 0.6, 4));
  const hsep = clamp(h * 0.05, 1.1, 3.4);
  for (let k = 0; k < n; k++) {
    const f = (k + 1) / n;
    const yk = Rr[k * 4 + 1];
    const ax = x + lean * (1 - f);
    const wk = Rr[k * 4] - ax;
    const top = yk - tierH * 1.05;
    // right (shadow) half: parallel drooping lines filling the tier
    const m = Math.max(2, Math.round(tierH / hsep));
    for (let j = 0; j < m; j++) {
      const t = (j + 0.5) / m;
      const y0 = top + tierH * t * 0.9;
      const reach = wk * (0.35 + 0.65 * t) * (0.85 + r() * 0.25);
      strokes.push(curve(ax + 0.3, y0, ax + reach * 0.55, y0 + tierH * 0.1, ax + reach, y0 + tierH * (0.3 + 0.25 * t), wl * (0.55 + shade * 0.9) * (0.6 + 0.6 * t), 6));
    }
    // cross-hatch the shadow under each bough
    if (shade > 0.3 && wk > 3) {
      const m2 = Math.max(1, Math.round(wk / (hsep * 1.4)));
      for (let j = 0; j < m2; j++) {
        const xx = ax + wk * (0.25 + 0.7 * (j + 0.5) / m2);
        strokes.push(line(xx, yk - tierH * 0.55, xx + hsep * 0.8, yk - tierH * 0.05, wl * 0.5 * shade, wl * 0.25, 3));
      }
    }
    // lit half: bough outline and a few needle flicks
    const lx = L[k * 4];
    strokes.push(curve(ax - 0.2, top + tierH * 0.2, ax - (ax - lx) * 0.6, yk - tierH * 0.15, lx, yk, wl * 0.6, 6));
    const fl = Math.round((ax - lx) / (hsep * 1.6));
    for (let j = 0; j < fl; j++) {
      const xx = ax - (ax - lx) * ((j + 0.7) / (fl + 0.5));
      const yy = yk - tierH * 0.18 * (1 - (j + 0.7) / (fl + 0.5)) - r() * 0.6;
      strokes.push(line(xx, yy - hsep * 0.9, xx - hsep * 0.25, yy + 0.2, 0.08, wl * 0.45, 3));
    }
    // dark band under the bough
    strokes.push(curve(lx * 0.7 + ax * 0.3, yk + 0.3, ax, yk + tierH * 0.12, Rr[k * 4], yk + 0.2, wl * (0.7 + shade * 0.6), 6));
  }
  // trunk
  const tw = Math.max(0.6, hw * 0.12);
  strokes.push(line(x + tw * 0.4, yb - tierH * 0.3, x + tw * 0.4, yb, wl, wl, 3));
  strokes.push(line(x - tw * 0.4, yb - tierH * 0.3, x - tw * 0.4, yb, wl * 0.5, wl * 0.5, 3));
  return { strokes, sil };
}

// place fir trees over the forest pixels of the G-buffer
export function forestTrees(G, region, FOREST, o = {}) {
  const { W, H, cam } = G;
  const r = rng(o.seed ?? 77);
  const trees = [];
  const cs = 4, GW = Math.ceil(W / cs), GH = Math.ceil(H / cs);
  const grid = new Array(GW * GH);
  const step = 1.3;
  const cand = [];
  for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) {
    const jx = x + r() * step, jy = y + r() * step;
    const i = (jy | 0) * W + (jx | 0);
    if (region[i] !== FOREST) continue;
    cand.push(jx, jy, r());
  }
  // random order
  const idx = Array.from({ length: cand.length / 3 }, (_, k) => k).sort((a, b) => cand[a * 3 + 2] - cand[b * 3 + 2]);
  for (const k of idx) {
    const x = cand[k * 3], y = cand[k * 3 + 1];
    const i = (y | 0) * W + (x | 0);
    const d = G.dist[i];
    if (o.minDist && d < o.minDist) continue;
    const h = (o.treeM ?? 26) * cam.fy / d * (0.8 + r() * 0.4);
    if (h < (o.minH ?? 1.8)) continue;
    const rx = h * 0.17, ry = h * 0.13;
    const gx = (x / cs) | 0, gy = (y / cs) | 0;
    const rr = Math.ceil(Math.max(rx, ry) * 2 / cs) + 1;
    let ok = true;
    for (let j = Math.max(0, gy - rr); j <= Math.min(GH - 1, gy + rr) && ok; j++)
      for (let q = Math.max(0, gx - rr); q <= Math.min(GW - 1, gx + rr) && ok; q++) {
        const c = grid[j * GW + q];
        if (!c) continue;
        for (const t of c) {
          const ex = (t.x - x) / ((t.rx + rx) * 0.5), ey = (t.y - y) / ((t.ry + ry) * 0.5);
          if (ex * ex + ey * ey < 1) { ok = false; break; }
        }
      }
    if (!ok) continue;
    const t = { x, y, h, rx, ry, d, i };
    trees.push(t);
    (grid[gy * GW + gx] ??= []).push(t);
  }
  return trees;
}
