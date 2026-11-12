// «Ceres» sketch engine — wax crayon and coloured pencil for Canvas 2D.
// Everything is a stroke. Strokes are painted with a CanvasPattern whose alpha follows a paper-grain
// height map, so the wax skips over the tooth of the paper and piles up where strokes overlap.
// All geometry is deterministic per (item seed, boil variant): the structure comes from one random
// stream, a tiny extra jitter from a second one, which is what makes the drawing "boil".

const TAU = Math.PI * 2;

export function hash2(a, b) {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b + 0x7f4a7c15) | 0, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return h >>> 0;
}
export const h01 = (a, b) => hash2(a, b) / 4294967296;

// ---------- paper grain (tileable height map, histogram-equalised to 0..1) ----------
const GN = 256;
let grain = null;
function makeGrain() {
  const out = new Float32Array(GN * GN);
  const layer = (cells, amp, seed) => {
    const lat = new Float32Array(cells * cells);
    for (let i = 0; i < lat.length; i++) lat[i] = h01(seed, i);
    const s = cells / GN;
    for (let y = 0; y < GN; y++) for (let x = 0; x < GN; x++) {
      const fx = x * s, fy = y * s, ix = fx | 0, iy = fy | 0;
      let tx = fx - ix, ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      const x1 = (ix + 1) % cells, y1 = (iy + 1) % cells;
      const a = lat[iy * cells + ix], b = lat[iy * cells + x1], c = lat[y1 * cells + ix], d = lat[y1 * cells + x1];
      out[y * GN + x] += amp * (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty);
    }
  };
  layer(128, 0.34, 11); layer(64, 0.36, 23); layer(32, 0.14, 37); layer(8, 0.08, 51);
  for (let i = 0; i < out.length; i++) out[i] += 0.12 * h01(77, i);
  // equalise
  const idx = new Uint32Array(out.length); for (let i = 0; i < idx.length; i++) idx[i] = i;
  idx.sort((a, b) => out[a] - out[b]);
  const eq = new Float32Array(out.length);
  for (let r = 0; r < idx.length; r++) eq[idx[r]] = r / (idx.length - 1);
  return eq;
}
export function getGrain() { return grain || (grain = makeGrain()); }

const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const CURVES = {
  c: (h) => 0.12 + 0.88 * sstep(0.13, 0.50, h),   // wax crayon, firm
  s: (h) => 0.05 + 0.87 * sstep(0.30, 0.74, h),   // wax crayon, light hand: only the peaks catch
  p: (h) => 0.34 + 0.66 * sstep(0.12, 0.70, h),   // coloured pencil
  w: (h) => 0.25 + 0.75 * sstep(0.10, 0.50, h),   // white wax over colour / thick felt
};
const patCtx = document.createElement('canvas').getContext('2d');
const pats = new Map();
function hex(col) { const n = parseInt(col.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function getPattern(col, kind) {
  const key = kind + col;
  let p = pats.get(key);
  if (p) return p;
  const g = getGrain(), [r, gg, b] = hex(col), curve = CURVES[kind];
  const c = document.createElement('canvas'); c.width = c.height = GN;
  const x = c.getContext('2d'), im = x.createImageData(GN, GN), d = im.data;
  for (let i = 0; i < GN * GN; i++) {
    const h = g[i], sh = 0.93 + 0.12 * h01(5, i) ;
    d[i * 4] = Math.min(255, r * sh); d[i * 4 + 1] = Math.min(255, gg * sh); d[i * 4 + 2] = Math.min(255, b * sh);
    d[i * 4 + 3] = 255 * Math.min(1, curve(h));
  }
  x.putImageData(im, 0, 0);
  p = { pat: patCtx.createPattern(c, 'repeat'), scale: 0 };
  pats.set(key, p);
  return p;
}

// scratch buffers (no per-stroke allocation)
const NX = new Float64Array(8192), NY = new Float64Array(8192), NT = new Uint8Array(8192);
const RU = new Float64Array(4096), RV = new Float64Array(4096), XS = new Float64Array(256);
const CH = []; for (let i = 0; i < 12; i++) CH.push({ n: 0, a: 0, b: 0, x: new Float64Array(512), y: new Float64Array(512) });

export class Sketch {
  constructor() {
    this.ctx = null; this.zoom = 1; this.variant = 0; this.patScale = 1;
    this.s1 = 1; this.s2 = 2; this.seed = 1;
    this.boil = 0.35;          // boil jitter, world units
    this.vx0 = -1e9; this.vy0 = -1e9; this.vx1 = 1e9; this.vy1 = 1e9;
    this.n = 0; this.from = 0; this.to = Infinity;   // stroke window (used by the opening)
    this.only = 0;             // 1 → only strokes tagged as outlines are painted
    this.tag = 0;              // set by the scene: 1 while drawing outline strokes
    this.paperCol = null;      // set when painting on an opaque surface (live sprites)
    this._m = null; this._ms = 0;
  }
  // start painting on a context whose transform already maps world units → pixels
  begin(ctx, zoom, variant, patScale, x0, y0, x1, y1) {
    this.ctx = ctx; this.zoom = zoom; this.variant = variant; this.patScale = patScale;
    this.boil = 0.55 / zoom;
    this.vx0 = x0; this.vy0 = y0; this.vx1 = x1; this.vy1 = y1;
    if (ctx) { ctx.lineCap = 'round'; ctx.lineJoin = 'round'; }
  }
  item(seed) { this.seed = seed; this.s1 = hash2(seed, 101); this.s2 = hash2(seed, 977 + this.variant * 131); }
  sub(k) { this.s1 = hash2(this.seed, 3301 + k); this.s2 = hash2(this.seed, 5501 + k * 7 + this.variant * 131); }
  R() { let a = (this.s1 = (this.s1 + 0x6d2b79f5) | 0); let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  B() { let a = (this.s2 = (this.s2 + 0x6d2b79f5) | 0); let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  J(a) { return (this.R() - 0.5) * 2 * a + (this.B() - 0.5) * 2 * this.boil; }
  rr(a, b) { return a + (b - a) * this.R(); }
  pick(arr) { return arr[(this.R() * arr.length) | 0]; }

  _on() { const k = this.n++; return this.ctx !== null && k >= this.from && k < this.to && (!this.only || this.tag); }
  _style(col, kind, w, alpha) {
    const c = this.ctx, p = getPattern(col, kind);
    if (p.scale !== this.patScale) {
      if (this._ms !== this.patScale) { this._m = new DOMMatrix([this.patScale, 0, 0, this.patScale, 0, 0]); this._ms = this.patScale; }
      p.pat.setTransform(this._m); p.scale = this.patScale;
    }
    c.strokeStyle = p.pat; c.lineWidth = w; c.globalAlpha = alpha;
  }

  // ---- wobblyLine: drawn twice, never quite the same, overshooting its ends ----
  // pts: flat [x,y,...]; o: {passes, close, smooth, wob, over, alpha, kind, seg}
  line(pts, col, w, o) {
    const passes = o?.passes ?? 2, close = !!o?.close, smooth = !!o?.smooth;
    const wob = o?.wob ?? 0.22 + 0.28 * w, over = o?.over ?? 1, alpha = o?.alpha ?? 0.9, kind = o?.kind ?? 'p';
    const seg = o?.seg ?? Math.max(7, 7 * w), n = pts.length >> 1;
    for (let pass = 0; pass < passes; pass++) {
      const k0 = close ? (this.R() * n) | 0 : 0, cnt = close ? n + 1 : n;
      let m = 0, px = 0, py = 0;
      for (let i = 0; i < cnt; i++) {
        const k = (k0 + i) % n;
        const x = pts[k * 2] + this.J(wob), y = pts[k * 2 + 1] + this.J(wob);
        if (i > 0 && !smooth) {
          const dx = x - px, dy = y - py, len = Math.hypot(dx, dy);
          const sub = Math.min(5, (len / seg) | 0);
          for (let s = 1; s <= sub; s++) {
            const t = s / (sub + 1), q = this.J(wob * 0.8) / (len || 1);
            NX[m] = px + dx * t - dy * q; NY[m] = py + dy * t + dx * q; NT[m++] = 1;
          }
        }
        NX[m] = x; NY[m] = y; NT[m++] = smooth && i > 0 && i < cnt - 1 ? 1 : 0;
        px = x; py = y;
      }
      if (m < 2) { this.n++; continue; }
      // overshoot (or stop short of) both ends
      let ex = NX[0] - NX[1], ey = NY[0] - NY[1], el = Math.hypot(ex, ey) || 1, ov = over * w * (this.R() * 1.7 - 0.5);
      NX[0] += (ex / el) * ov; NY[0] += (ey / el) * ov;
      ex = NX[m - 1] - NX[m - 2]; ey = NY[m - 1] - NY[m - 2]; el = Math.hypot(ex, ey) || 1; ov = over * w * (this.R() * 1.9 - 0.5);
      NX[m - 1] += (ex / el) * ov; NY[m - 1] += (ey / el) * ov;
      const ww = w * (0.72 + 0.5 * this.R()), aa = alpha * (0.72 + 0.28 * this.R());
      if (!this._on()) continue;
      const c = this.ctx;
      this._style(col, kind, ww, aa);
      c.beginPath(); c.moveTo(NX[0], NY[0]);
      for (let i = 1; i < m; i++) {
        if (NT[i] === 0 || i === m - 1) c.lineTo(NX[i], NY[i]);
        else if (NT[i + 1] === 1 && i + 1 < m - 1) c.quadraticCurveTo(NX[i], NY[i], (NX[i] + NX[i + 1]) / 2, (NY[i] + NY[i + 1]) / 2);
        else { c.quadraticCurveTo(NX[i], NY[i], NX[i + 1], NY[i + 1]); i++; }
      }
      c.stroke();
    }
  }

  // shared zig-zag emitter -------------------------------------------------
  _flush(ch, col, kind, w, alpha, ca, sa, hs) {
    if (ch.n >= 2 && this._on()) {
      const c = this.ctx;
      this._style(col, kind, w * (0.78 + 0.44 * h01(hs, ch.n)), alpha * (0.72 + 0.28 * h01(hs, ch.n + 9)));
      c.beginPath();
      c.moveTo(ch.x[0] * ca - ch.y[0] * sa, ch.x[0] * sa + ch.y[0] * ca);
      for (let i = 1; i < ch.n; i++) c.lineTo(ch.x[i] * ca - ch.y[i] * sa, ch.x[i] * sa + ch.y[i] * ca);
      c.stroke();
    }
    ch.n = 0;
  }
  _span(k, i, a, b, v, fs, fb, o, col, kind, w, alpha, ca, sa) {
    const ch = CH[k], over = o.over, gap = o.gap;
    const ja = (h01(fs, i * 16 + k * 2 + 1) * 1.5 - 0.45) * over + (h01(fb, i * 16 + k * 2 + 1) - 0.5) * 2 * this.boil;
    const jb = (h01(fs, i * 16 + k * 2 + 2) * 1.5 - 0.45) * over + (h01(fb, i * 16 + k * 2 + 2) - 0.5) * 2 * this.boil;
    let ua = a - ja, ub = b + jb;
    if (ub - ua < 0.3) { ua = (a + b) / 2 - 0.15; ub = ua + 0.3; }
    if (ch.n && (a > ch.b + gap || b < ch.a - gap)) this._flush(ch, col, kind, w, alpha, ca, sa, hash2(fs, i * 31 + k));
    ch.a = a; ch.b = b;
    const fwd = (i & 1) === 0, n = ch.n;
    if (ub - ua > gap * 7) {
      const um = (ua + ub) / 2 + (h01(fs, i * 16 + 9) - 0.5) * (ub - ua) * 0.3, vm = v + (h01(fs, i * 16 + 10) - 0.5) * gap * 0.7;
      ch.x[n] = fwd ? ua : ub; ch.y[n] = v; ch.x[n + 1] = um; ch.y[n + 1] = vm; ch.x[n + 2] = fwd ? ub : ua; ch.y[n + 2] = v; ch.n = n + 3;
    } else { ch.x[n] = fwd ? ua : ub; ch.y[n] = v; ch.x[n + 1] = fwd ? ub : ua; ch.y[n + 1] = v; ch.n = n + 2; }
    if (((i % o.chunk) + o.chunk) % o.chunk === o.chunk - 1 || ch.n > 500) {
      const lx = ch.x[ch.n - 1], ly = ch.y[ch.n - 1];
      this._flush(ch, col, kind, w, alpha, ca, sa, hash2(fs, i * 31 + k));
      ch.x[0] = lx; ch.y[0] = ly; ch.n = 1;
    }
  }

  // ---- scribbleFill: hatch a polygon (flat ring, or array of rings: even-odd) with zig-zag strokes ----
  // o: {ang, gap, w, alpha, kind, over, chunk, passes}
  fill(rings, col, o) {
    if (typeof rings[0] === 'number') rings = [rings];
    const passes = o.passes ?? 1;
    for (let pass = 0; pass < passes; pass++) {
      const fs = (this.R() * 4294967296) >>> 0, fb = hash2(fs, this.variant + 1);
      if (this.only && !this.tag) continue;
      const ang = (o.ang ?? -0.7) + pass * 0.5, gap = (o.gap ?? 2) * (1 + pass * 0.6), w = o.w ?? 1.6;
      const alpha = (o.alpha ?? 0.9) * (pass ? 0.7 : 1), kind = o.kind ?? 'c';
      const oo = { over: o.over ?? 0.55 * w, gap, chunk: o.chunk ?? 5 };
      const ca = Math.cos(ang), sa = Math.sin(ang);
      let m = 0, vmin = 1e9, vmax = -1e9;
      const starts = [];
      for (const r of rings) {
        starts.push(m);
        for (let i = 0; i < r.length; i += 2) {
          RU[m] = r[i] * ca + r[i + 1] * sa; const v = (RV[m] = -r[i] * sa + r[i + 1] * ca);
          if (v < vmin) vmin = v; if (v > vmax) vmax = v; m++;
        }
      }
      starts.push(m);
      // cull scanlines against the view (rotated)
      const c0 = -this.vx0 * sa + this.vy0 * ca, c1 = -this.vx1 * sa + this.vy0 * ca, c2 = -this.vx0 * sa + this.vy1 * ca, c3 = -this.vx1 * sa + this.vy1 * ca;
      const lo = Math.max(vmin, Math.min(c0, c1, c2, c3) - gap * 2), hi = Math.min(vmax, Math.max(c0, c1, c2, c3) + gap * 2);
      let prevN = -1;
      for (let k = 0; k < CH.length; k++) CH[k].n = 0;
      for (let i = Math.floor(lo / gap); i <= Math.floor(hi / gap); i++) {
        const v = (i + 0.5 + (h01(fs, i * 16) - 0.5) * 0.55) * gap + (h01(fb, i * 16) - 0.5) * 1.4 * this.boil;
        if (v <= vmin || v >= vmax) continue;
        let nx = 0;
        for (let r = 0; r < rings.length; r++) {
          const s = starts[r], e = starts[r + 1];
          for (let a = s, b = e - 1; a < e; b = a++) {
            const va = RV[a], vb = RV[b];
            if ((va <= v) !== (vb <= v) && nx < 250) XS[nx++] = RU[a] + ((v - va) / (vb - va)) * (RU[b] - RU[a]);
          }
        }
        if (nx < 2) continue;
        // insertion sort
        for (let a = 1; a < nx; a++) { const t = XS[a]; let b = a - 1; while (b >= 0 && XS[b] > t) { XS[b + 1] = XS[b]; b--; } XS[b + 1] = t; }
        const ns = Math.min(CH.length, nx >> 1);
        if (ns !== prevN) { for (let k = 0; k < CH.length; k++) if (CH[k].n) this._flush(CH[k], col, kind, w, alpha, ca, sa, hash2(fs, i * 31 + k)); prevN = ns; }
        for (let k = 0; k < ns; k++) this._span(k, i, XS[k * 2], XS[k * 2 + 1], v, fs, fb, oo, col, kind, w, alpha, ca, sa);
      }
      for (let k = 0; k < CH.length; k++) if (CH[k].n) this._flush(CH[k], col, kind, w, alpha, ca, sa, hash2(fs, 7 + k));
    }
  }

  // ---- scribble a patch of the ground raster (cells whose id matches) ----
  // G: {data, w, h, res}; box: [x0,y0,x1,y1] world
  patch(G, id, box, col, o) {
    const fs = (this.R() * 4294967296) >>> 0, fb = hash2(fs, this.variant + 1);
    if (this.only && !this.tag) return;
    const ang = o.ang ?? -0.7, gap = o.gap ?? 3, w = o.w ?? 2.4, alpha = o.alpha ?? 0.9, kind = o.kind ?? 'c';
    const oo = { over: o.over ?? 0.6 * w, gap, chunk: o.chunk ?? 4 };
    const ca = Math.cos(ang), sa = Math.sin(ang), res = G.res, du = res * 0.9, data = G.data, gw = G.w, gh = G.h;
    const pad = gap * 2 + w * 2;
    const x0 = Math.max(box[0], this.vx0 - pad), y0 = Math.max(box[1], this.vy0 - pad), x1 = Math.min(box[2], this.vx1 + pad), y1 = Math.min(box[3], this.vy1 + pad);
    if (x0 >= x1 || y0 >= y1) return;
    const c0 = -x0 * sa + y0 * ca, c1 = -x1 * sa + y0 * ca, c2 = -x0 * sa + y1 * ca, c3 = -x1 * sa + y1 * ca;
    const lo = Math.min(c0, c1, c2, c3), hi = Math.max(c0, c1, c2, c3);
    let prevN = -1;
    for (let k = 0; k < CH.length; k++) CH[k].n = 0;
    for (let i = Math.ceil(lo / gap); i <= Math.floor(hi / gap); i++) {
      const v = (i + 0.5 + (h01(fs, i * 16) - 0.5) * 0.6) * gap + (h01(fb, i * 16) - 0.5) * 1.4 * this.boil;
      // clip the scan line x = u·ca − v·sa, y = u·sa + v·ca to the box
      let ua = -1e9, ub = 1e9;
      if (Math.abs(ca) > 1e-6) { const a = (x0 + v * sa) / ca, b = (x1 + v * sa) / ca; ua = Math.max(ua, Math.min(a, b)); ub = Math.min(ub, Math.max(a, b)); }
      else if (-v * sa < x0 || -v * sa > x1) continue;
      if (Math.abs(sa) > 1e-6) { const a = (y0 - v * ca) / sa, b = (y1 - v * ca) / sa; ua = Math.max(ua, Math.min(a, b)); ub = Math.min(ub, Math.max(a, b)); }
      else if (v * ca < y0 || v * ca > y1) continue;
      if (ub <= ua) continue;
      let ns = 0, start = 0, inside = false, last = 0;
      const k0 = Math.ceil(ua / du), k1 = Math.floor(ub / du);
      for (let k = k0; k <= k1 + 1; k++) {
        let hit = false;
        if (k <= k1) {
          const u = k * du, gx = ((u * ca - v * sa) / res) | 0, gy = ((u * sa + v * ca) / res) | 0;
          hit = gx >= 0 && gy >= 0 && gx < gw && gy < gh && data[gy * gw + gx] === id;
        }
        if (hit) { if (!inside) { // bridge small gaps
            if (ns && k * du - last < du * 2.6) { ns--; start = XS[ns * 2]; } else start = k * du - du * 0.5;
            inside = true; } last = k * du; }
        else if (inside) { inside = false; if (ns < 100) { XS[ns * 2] = start; XS[ns * 2 + 1] = last + du * 0.5; ns++; } }
      }
      if (!ns) continue;
      if (ns > CH.length) ns = CH.length;
      if (ns !== prevN) { for (let k = 0; k < CH.length; k++) if (CH[k].n) this._flush(CH[k], col, kind, w, alpha, ca, sa, hash2(fs, i * 31 + k)); prevN = ns; }
      for (let k = 0; k < ns; k++) this._span(k, i, XS[k * 2], XS[k * 2 + 1], v, fs, fb, oo, col, kind, w, alpha, ca, sa);
    }
    for (let k = 0; k < CH.length; k++) if (CH[k].n) this._flush(CH[k], col, kind, w, alpha, ca, sa, hash2(fs, 7 + k));
  }

  // ---- dots: one stroke of tiny round blobs ----
  dots(pts, col, r, o) {
    const jit = o?.jit ?? r * 0.5;
    let m = 0;
    for (let i = 0; i < pts.length; i += 2) { NX[m] = pts[i] + this.J(jit); NY[m++] = pts[i + 1] + this.J(jit); }
    if (!this._on()) return;
    const c = this.ctx;
    this._style(col, o?.kind ?? 'c', r * 2, o?.alpha ?? 0.95);
    c.beginPath();
    for (let i = 0; i < m; i++) { c.moveTo(NX[i], NY[i]); c.lineTo(NX[i] + 0.01, NY[i] + 0.01); }
    c.stroke();
  }

  // ---- spiral (sun, haystacks, wool, smoke) ----
  spiral(cx, cy, r, turns, col, w, o) {
    const n = Math.max(6, Math.ceil(turns * 9)), ph = o?.phase ?? this.R() * TAU, r0 = o?.r0 ?? 0, sq = o?.squash ?? 1;
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, a = ph + t * turns * TAU, rad = r0 + (r - r0) * t;
      pts.push(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad * sq);
    }
    this.line(pts, col, w, { passes: o?.passes ?? 1, smooth: true, wob: o?.wob ?? r * 0.06, over: 0.3, alpha: o?.alpha, kind: o?.kind ?? 'c' });
  }

  // ---- looping scribble along a segment (cloud undersides, wool, tree crowns) ----
  loops(x0, y0, x1, y1, rad, col, w, o) {
    const len = Math.hypot(x1 - x0, y1 - y0), nl = Math.max(2, Math.round(len / (rad * (o?.pitch ?? 0.9)))), n = nl * 7;
    const pts = [], ph = this.R() * TAU;
    for (let i = 0; i <= n; i++) {
      const t = i / n, a = ph + t * nl * TAU, rr = rad * (0.8 + 0.4 * h01(this.s1, i >> 2));
      pts.push(x0 + (x1 - x0) * t + Math.cos(a) * rr, y0 + (y1 - y0) * t + Math.sin(a) * rr * (o?.squash ?? 1));
    }
    this.line(pts, col, w, { passes: 1, smooth: true, wob: rad * 0.12, over: 0.2, alpha: o?.alpha, kind: o?.kind ?? 'c' });
  }

  // ---- helpers ----
  // wobbly ellipse as a flat ring
  ell(cx, cy, rx, ry, n, jit) {
    const out = new Array(n * 2), ph = this.R() * TAU;
    for (let i = 0; i < n; i++) {
      const a = ph + (i / n) * TAU, k = 1 + (this.R() - 0.5) * 2 * (jit ?? 0.08);
      out[i * 2] = cx + Math.cos(a) * rx * k; out[i * 2 + 1] = cy + Math.sin(a) * ry * k;
    }
    return out;
  }
  // rub the wax off (paper shows again) inside a polygon. On an opaque surface (paperCol set) it paints paper instead.
  erase(pts, a) {
    const k = this.n++; if (!this.ctx || k < this.from || k >= this.to) return;
    const c = this.ctx;
    c.save();
    if (this.paperCol) { c.fillStyle = this.paperCol; c.globalAlpha = 1; }
    else { c.globalCompositeOperation = 'destination-out'; c.globalAlpha = a ?? 0.93; c.fillStyle = '#000'; }
    c.beginPath(); c.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.closePath(); c.fill(); c.restore();
  }
  eraseLine(pts, w, a) {
    const k = this.n++; if (!this.ctx || k < this.from || k >= this.to) return;
    const c = this.ctx;
    c.save();
    if (this.paperCol) { c.strokeStyle = this.paperCol; c.globalAlpha = 1; }
    else { c.globalCompositeOperation = 'destination-out'; c.globalAlpha = a ?? 0.9; c.strokeStyle = '#000'; }
    c.lineWidth = w; c.beginPath(); c.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.stroke(); c.restore();
  }
  // is a world box worth drawing at all?
  sees(x0, y0, x1, y1) { return x1 >= this.vx0 && x0 <= this.vx1 && y1 >= this.vy0 && y0 <= this.vy1; }
}
