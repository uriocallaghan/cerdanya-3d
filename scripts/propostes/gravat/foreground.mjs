// The engraver's foreground: a meadow ledge with a rail fence, great firs, cows, sheep, grass.
import { rng } from './hatch.mjs';
import { line, curve } from './objects.mjs';
import { hatchPoly } from './villages.mjs';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const S = (p, w, layer = 9) => ({ p, w, layer });

export function makeForeground(W, H) {
  const OY = 260;
  // top edge of the ledge (screen y as a function of x)
  const edge = (x) => 1592 + OY + 120 * Math.pow(clamp(x / W, 0, 1.1), 1.6) - 26 * Math.sin(x / 210 + 0.6) + 9 * Math.sin(x / 47);
  // pseudo-depth for ordering foreground items
  const fgDepth = (y) => 30 + 90000 / Math.max(30, y - 1450 - OY);
  // path across the meadow: centreline from bottom to the ledge
  const pathC = (t) => {
    const ax = 560, ay = H + 20, cx = 250, cy = 1940 + OY, bx = 300, by = edge(300) + 2;
    const u = 1 - t;
    return [u * u * ax + 2 * u * t * cx + t * t * bx, u * u * ay + 2 * u * t * cy + t * t * by];
  };
  const pathHalf = (t) => 70 * (1 - t) ** 1.4 + 6;
  const pathPoly = [];
  { const L = [], R = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40, [x, y] = pathC(t), [x2, y2] = pathC(Math.min(1, t + 0.01));
      let tx = x2 - x, ty = y2 - y; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      const h = pathHalf(t);
      L.push(x - ty * h, y + tx * h); R.push(x + ty * h, y - tx * h);
    }
    for (let i = 0; i < L.length; i += 2) pathPoly.push(L[i], L[i + 1]);
    for (let i = R.length - 2; i >= 0; i -= 2) pathPoly.push(R[i], R[i + 1]);
  }
  const inPoly = (poly, x, y) => {
    let c = false;
    for (let i = 0, j = poly.length / 2 - 1; i < poly.length / 2; j = i++) {
      const ax = poly[j * 2], ay = poly[j * 2 + 1], bx = poly[i * 2], by = poly[i * 2 + 1];
      if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) c = !c;
    }
    return c;
  };
  const isFG = (x, y) => y > edge(x);
  const isPath = (x, y) => inPoly(pathPoly, x, y);
  // ground tone and form of the ledge
  const fgTone = (x, y) => {
    const e = edge(x);
    const k = clamp((y - e) / (H - e + 1), 0, 1);
    let t = 0.16 + 0.12 * k + 0.08 * Math.sin(x / 90 + y / 60) * 0.5;
    // darker toward the lower corners (repoussoir)
    t += 0.2 * Math.pow(Math.abs(x / W - 0.45) * 1.6, 2) * k;
    // the shadow cast by the great firs on the right
    const sx = 980 - (y - 1700 - OY) * 0.9;
    if (x > sx) t += 0.28 * clamp((x - sx) / 60, 0, 1);
    if (isPath(x, y)) t = 0.05 + 0.05 * k;
    return clamp(t, 0, 0.85);
  };
  // hatch direction: contours parallel to the ledge, bending over a gentle swell
  const fgDir = (x, y) => {
    const e1 = edge(x - 2), e2 = edge(x + 2);
    let dx = 4, dy = e2 - e1;
    const k = clamp((y - edge(x)) / 300, 0, 1);
    dy += k * 4 * Math.sin(x / 260 + 1.2) - k * 1.2;
    if (isPath(x, y)) { const tt = clamp((H - y) / (H - 1600 - OY), 0, 1); const [ax, ay] = pathC(tt), [bx, by] = pathC(Math.min(1, tt + 0.02)); return [-(by - ay), bx - ax]; }
    return [dx, dy];
  };

  // ---------------------------------------------------------------- items
  const items = [];
  const r = rng(404);
  // great firs on the right
  const heroes = [heroTree(1092, H + 10, 1340, 1, OY), heroTree(1215, H - 10, 700, 3, OY), heroTree(944, H - 80, 900, 2, OY)];
  // rail fence running up the meadow to the ledge
  const posts = [];
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const x = 20 + 760 * Math.pow(t, 0.85), y = 1688 + OY + (H - 1688 - OY - 50) * Math.pow(t, 1.25);
    posts.push({ x: x + (r() - 0.5) * 6, y, h: 34 + 230 * Math.pow(t, 1.6), lean: (r() - 0.5) * 0.08 });
  }
  for (let i = 0; i < posts.length; i++) {
    const p = posts[i], q = posts[i + 1];
    items.push({ d: fgDepth(p.y), make: () => fencePost(p, q, rng(50 + i)) });
  }
  // cows on the ledge and sheep beyond it
  const cows = [[350, 1712 + OY, 80, 1, 1], [575, 1800 + OY, 110, -1, 0], [205, 1668 + OY, 56, 1, 0], [700, 1722 + OY, 46, -1, 1]];
  cows.forEach(([x, y, L, f, graze], i) => items.push({ d: fgDepth(y), make: () => cow(x, y, L, f, graze, rng(70 + i)) }));
  // grass tufts along the ledge edge and over the meadow
  for (let x = -4; x < W + 4; x += 5 + r() * 6) {
    const y = edge(x) + 1 + r() * 3;
    if (isPath(x, y + 3)) continue;
    items.push({ d: fgDepth(y), make: () => tuft(x, y, 5 + r() * 7, rng(1000 + x * 7)) });
  }
  for (let k = 0; k < 520; k++) {
    const x = r() * W, y = 1600 + OY + Math.pow(r(), 0.7) * (H - 1600 - OY);
    if (!isFG(x, y - 3) || isPath(x, y)) continue;
    const near = (y - edge(x)) / (H - edge(x) + 1);
    const h = 5 + near * 26 * (0.5 + r());
    items.push({ d: fgDepth(y), make: () => (r() < 0.18 ? flower(x, y, h * 0.5, rng(3000 + k)) : tuft(x, y, h, rng(2000 + k))) });
  }
  return { edge, isFG, isPath, fgTone, fgDir, items, fgDepth, heroes };
}

// ---------------------------------------------------------------- great fir
// The great firs are painted as tone + direction fields (hatched by the same burin engine as the
// land), plus explicit strokes for the hanging needle fringes, bough edges and the bark.
export function heroTree(x, yb, h, seed, OY = 0) {
  const r = rng(seed * 7919 + 1);
  const yt = yb - h;
  const n = Math.round(h / 30);
  const tierH = (h * 0.9) / n;
  const trunkW = h * 0.02;
  const boughs = [];
  for (let k = 0; k < n; k++) {
    const f = (k + 1) / n;
    const yk = yt + h * 0.05 + (k + 0.6 + (r() - 0.5) * 0.5) * tierH;
    for (const s of [-1, 1]) {
      if (k > 2 && r() < 0.1) continue; // a missing bough lets the dark heart show
      const w = h * 0.25 * Math.pow(f, 0.88) * (0.72 + r() * 0.45) + 4;
      const droop = tierH * (0.25 + 0.6 * f + r() * 0.3);
      const ax = x + s * trunkW * 0.3, ay = yk - tierH * 0.55;
      const tx = x + s * w, ty = yk + droop;
      const cx = x + s * w * 0.52, cy = ay - tierH * (0.15 + r() * 0.25);
      const thick = tierH * (0.95 + r() * 0.35);
      // LUT by column
      const cols = Math.ceil(w) + 1;
      const yTop = new Float32Array(cols), tg = new Float32Array(cols * 2);
      yTop.fill(NaN);
      for (let u = 0; u <= 1.0001; u += 0.5 / w) {
        const v = 1 - u;
        const bx = v * v * ax + 2 * v * u * cx + u * u * tx, by = v * v * ay + 2 * v * u * cy + u * u * ty;
        const dx = 2 * v * (cx - ax) + 2 * u * (tx - cx), dy = 2 * v * (cy - ay) + 2 * u * (ty - cy);
        const c = Math.round(Math.abs(bx - x));
        if (c >= 0 && c < cols) { yTop[c] = by; const l = Math.hypot(dx, dy) || 1; tg[c * 2] = dx / l; tg[c * 2 + 1] = dy / l; }
      }
      if (Number.isNaN(yTop[0])) { yTop[0] = ay; tg[0] = s; tg[1] = 0; }
      for (let c = 1; c < cols; c++) if (Number.isNaN(yTop[c])) { yTop[c] = yTop[c - 1]; tg[c * 2] = tg[c * 2 - 2]; tg[c * 2 + 1] = tg[c * 2 - 1]; }
      boughs.push({ k, s, w, ax, ay, cx, cy, tx, ty, thick, yTop, tg, cols });
    }
  }
  boughs.sort((a, b) => a.k - b.k); // upper boughs first: they hang in front
  const firstTop = Math.min(...boughs.map((b) => b.ay));
  const thickAt = (b, t) => b.thick * (0.55 + 0.6 * Math.sin(Math.PI * Math.min(1, t * 0.85 + 0.1))) * (1 - 0.35 * t);
  const coreW = (py) => trunkW * 0.25 + Math.max(0, py - yt) * 0.05;
  const bbox = [x - h * 0.33, yt - 2, x + h * 0.33, yb + 2];
  const paint = (px, py) => {
    const c = Math.round(Math.abs(px - x));
    for (const b of boughs) {
      if ((px - x) * b.s < -1 || c >= b.cols) continue;
      const top = b.yTop[c];
      const t = c / b.w;
      const th = thickAt(b, t);
      if (py < top || py > top + th) continue;
      const v = (py - top) / th;
      let tone = 0.3 + 0.42 * Math.pow(v, 1.4) + (b.s > 0 ? 0.24 : 0) + 0.14 * (1 - t);
      if (b.s < 0 && v < 0.3) tone -= 0.22 * (1 - v / 0.3) * (0.4 + 0.6 * t);
      if (b.s > 0 && v < 0.2) tone -= 0.1;
      const tx = b.tg[c * 2], ty = b.tg[c * 2 + 1];
      const k = Math.min(1, v * 0.9);
      let dx = tx * (1 - k) + 0, dy = ty * (1 - k) + k * 1.0;
      const l = Math.hypot(dx, dy) || 1;
      return { tone: Math.min(0.95, Math.max(0.05, tone)), dx: dx / l, dy: dy / l, b };
    }
    if (Math.abs(px - x) < coreW(py) && py > firstTop + tierH * 0.4 && py < yb) {
      const trunk = Math.abs(px - x) < trunkW && py > yb - h * 0.12;
      return { tone: trunk ? (px > x ? 0.75 : 0.35) : 0.9, dx: 0, dy: 1, b: null };
    }
    return null;
  };
  // explicit strokes
  const strokes = [];
  for (const b of boughs) {
    const lit = b.s < 0;
    // hanging needle fringe along the underside and the tip
    const sp = lit ? 2.6 : 1.9;
    for (let c = 2; c < b.cols - 1; c += sp * (0.8 + r() * 0.5)) {
      const ci = Math.round(c), t = c / b.w;
      const yb2 = b.yTop[ci] + thickAt(b, t);
      const len = b.thick * (0.22 + 0.3 * r()) * (0.6 + 0.6 * t);
      const xx = x + b.s * c;
      const lean = b.s * len * (0.1 + 0.3 * t);
      const wv = (lit ? 0.45 : 0.95) * (0.7 + 0.5 * r()) * (0.6 + 0.5 * t);
      strokes.push(S([xx, yb2 - len * 0.6, xx + lean * 0.5, yb2, xx + lean, yb2 + len * 0.45], [wv * 0.5, wv, 0.06]));
    }
    // needles bristling at the tip
    for (let q = 0; q < 5; q++) {
      const a = -0.6 + q * 0.35 + (r() - 0.5) * 0.3;
      const len = b.thick * (0.25 + r() * 0.2);
      strokes.push(S([b.tx - b.s * 2, b.ty + thickAt(b, 1) * 0.3, b.tx + b.s * Math.cos(a) * len, b.ty + thickAt(b, 1) * 0.3 + Math.sin(a) * len + len * 0.3], [0.7, 0.05]));
    }
    // upper edge of the bough: catches the light on the left, firm on the right
    const p = [], w = [];
    for (let c = 1; c < b.cols; c += 2) { p.push(x + b.s * c, b.yTop[c] - 0.2); w.push(lit ? 0.32 + 0.3 * (c / b.w) : 0.75); }
    if (p.length >= 4) strokes.push(S(p, w));
    // short needle flicks on the lit top surface
    if (lit) for (let c = 4; c < b.cols - 3; c += 3.4 + r() * 2) {
      const ci = Math.round(c);
      const y0 = b.yTop[ci] + 1;
      strokes.push(S([x - c, y0, x - c - 1.2, y0 + b.thick * 0.18], [0.1, 0.42]));
    }
  }
  // the leader shoot at the very top
  strokes.push(S([x, yt, x + 0.3, (yt + firstTop) / 2, x, firstTop + tierH * 0.6], [0.15, 0.9, 1.4]));
  for (let q = 0; q < 6; q++) { const yy = yt + 4 + q * (firstTop - yt) / 6; strokes.push(S([x, yy, x - 3 - q * 0.6, yy + 4 + q * 0.4], [0.5, 0.05]), S([x, yy, x + 3 + q * 0.6, yy + 4 + q * 0.4], [0.7, 0.05])); }
  // bark
  for (let k = 0; k < 6; k++) {
    const u = (k / 5) * 2 - 1;
    const xx = x + u * trunkW * 0.9;
    const y0 = yb - h * 0.12;
    strokes.push(S([xx, y0, xx + (r() - 0.5) * 2, (y0 + yb) / 2, xx + u * 2.5, yb + 2], [0.3 + (u > 0 ? 0.9 : 0.15), 0.5 + (u > 0 ? 1.1 : 0.2), 0.9]));
  }
  return { x, yb, h, bbox, paint, strokes, d: 30 + 90000 / Math.max(30, yb - 1450 - OY) };
}

// ---------------------------------------------------------------- fence
function fencePost(p, q, r) {
  const strokes = [];
  const w = Math.max(3, p.h * 0.1);
  const top = p.y - p.h, lx = p.lean * p.h;
  const poly = [p.x - w / 2, p.y, p.x + w / 2, p.y, p.x + w / 2 + lx, top + w * 0.3, p.x + lx, top, p.x - w / 2 + lx, top + w * 0.2];
  const lw = clamp(p.h * 0.012, 0.45, 1.8);
  strokes.push(S([p.x - w / 2, p.y + 1, p.x - w / 2 + lx, top + w * 0.2], [lw * 0.8, lw * 0.6]));
  strokes.push(S([p.x + w / 2, p.y + 1, p.x + w / 2 + lx, top + w * 0.3], [lw * 1.6, lw * 1.2]));
  strokes.push(S([p.x - w / 2 + lx, top + w * 0.2, p.x + lx, top, p.x + w / 2 + lx, top + w * 0.3], [lw * 0.7, lw * 0.7, lw * 0.7]));
  // wood grain + shade on the right half
  const right = [p.x, p.y, p.x + w / 2, p.y, p.x + w / 2 + lx, top + w * 0.3, p.x + lx, top + w * 0.1];
  for (const s of hatchPoly(right, lx, -p.h, Math.max(0.9, w * 0.16), lw * 0.9, 9)) strokes.push(s);
  for (let k = 0; k < 2; k++) {
    const gx = p.x - w * 0.25 + k * w * 0.12;
    strokes.push(S([gx, p.y - p.h * 0.1, gx + lx * 0.5 + (r() - 0.5) * 1.5, p.y - p.h * 0.5, gx + lx * 0.9, top + p.h * 0.12], [0.1, lw * 0.5, 0.1]));
  }
  // rails to the next post
  if (q) {
    for (const hh of [0.42, 0.8]) {
      const ax = p.x + lx * hh, ay = p.y - p.h * hh, bx = q.x + q.lean * q.h * hh, by = q.y - q.h * hh;
      const rw = Math.max(1.6, (p.h + q.h) * 0.5 * 0.055);
      const sag = Math.hypot(bx - ax, by - ay) * 0.025;
      const mx = (ax + bx) / 2, my = (ay + by) / 2 + sag;
      strokes.push(curve(ax, ay - rw * 0.5, mx, my - rw * 0.5, bx, by - rw * 0.5, lw * 0.7, 8, 'swell'));
      strokes.push(curve(ax, ay + rw * 0.5, mx, my + rw * 0.5, bx, by + rw * 0.5, lw * 1.5, 8, 'swell'));
      // shade along the lower half of the rail
      const sp = Math.max(1.2, rw * 0.35);
      const L = Math.hypot(bx - ax, by - ay);
      for (let s = sp; s < L - sp; s += sp * 1.6) {
        const t = s / L, u = 1 - t;
        const x = u * u * ax + 2 * u * t * mx + t * t * bx, y = u * u * ay + 2 * u * t * my + t * t * by;
        strokes.push(S([x, y, x + sp * 0.8, y + rw * 0.48], [0.15, lw * 0.6]));
      }
      p._rails = (p._rails || []).concat([[ax, ay - rw * 0.6, bx, by - rw * 0.6, bx, by + rw * 0.6, ax, ay + rw * 0.6]]);
    }
  }
  // silhouette: post + rails
  const sils = [poly].concat(p._rails || []);
  return { strokes, sil: sils[0], sils, paint: sils.map((q) => ({ poly: q, color: '#b9a383' })) };
}

// ---------------------------------------------------------------- cow (side view)
function catmull(pts, closed, per = 4) {
  const n = pts.length, out = [];
  const g = (i) => pts[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))];
  const m = closed ? n : n - 1;
  for (let i = 0; i < m; i++) {
    const p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2);
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
}
export function cow(x, y, L, facing, graze, r) {
  const strokes = [];
  const T = ([u, v]) => [x + facing * (u - 0.55) * L, y + v * L];
  const lw = clamp(L * 0.011, 0.3, 1.5);
  const headUp = [[0.9, -0.665], [0.97, -0.64], [1.03, -0.67], [1.1, -0.665], [1.17, -0.6], [1.22, -0.5], [1.215, -0.45], [1.15, -0.44], [1.08, -0.46], [1.0, -0.48]];
  const headDown = [[0.9, -0.64], [0.97, -0.56], [1.04, -0.44], [1.09, -0.34], [1.15, -0.16], [1.17, -0.09], [1.13, -0.06], [1.08, -0.1], [1.03, -0.22], [0.97, -0.33]];
  const outline = [[0.02, -0.63], [0.1, -0.68], [0.3, -0.655], [0.5, -0.645], [0.68, -0.66], [0.81, -0.69]]
    .concat(graze ? headDown : headUp)
    .concat([[0.94, -0.41], [0.92, -0.33], [0.88, -0.27], [0.875, -0.18], [0.865, -0.1], [0.872, -0.01], [0.83, 0.0], [0.828, -0.1], [0.815, -0.2], [0.8, -0.25],
      [0.68, -0.235], [0.55, -0.22], [0.42, -0.235], [0.35, -0.22], [0.31, -0.18], [0.27, -0.215], [0.24, -0.26], [0.225, -0.18], [0.205, -0.09], [0.215, -0.01],
      [0.17, 0.0], [0.158, -0.09], [0.13, -0.19], [0.07, -0.33], [0.03, -0.47]]);
  const sm = catmull(outline, true, 3).map(T);
  const flat = sm.flat();
  // outline with weight: heavier along the underside
  const ow = sm.map(([, yy]) => lw * (0.7 + 1.2 * clamp((yy - (y - 0.6 * L)) / (0.6 * L), 0, 1)));
  strokes.push(S(flat.concat(flat.slice(0, 2)), ow.concat([ow[0]])));
  // far legs (darker, behind)
  for (const [a, b] of [[0.2, 0.15], [0.84, 0.8]]) {
    const pts = [[a, -0.25], [a - 0.01, -0.1], [a + 0.005, -0.01], [b, -0.005], [b - 0.01, -0.12], [b, -0.25]].map(T);
    const pf = pts.flat();
    for (const s2 of hatchPoly(pf, 0, 1, Math.max(0.7, L * 0.014), lw * 1.1, 9)) strokes.push(s2);
    strokes.push(S(pf.slice(0, 6), [lw, lw, lw]));
  }
  // barrel shading: lines along the body, heavier toward the belly and the hindquarter shadow
  const sp = clamp(L * 0.03, 0.85, 2.4);
  for (const s2 of hatchPoly(flat, 1, 0.06 * facing, sp, lw, 9)) {
    const yy = (s2.p[1] + s2.p[3]) / 2;
    const k = clamp((yy - (y - 0.66 * L)) / (0.42 * L), 0, 1);
    if (k < 0.22) continue; // sunlit back left white
    s2.w = [lw * (0.25 + 1.2 * k), lw * (0.35 + 1.5 * k)];
    strokes.push(s2);
  }
  // a darker coat patch and the head
  const headPoly = catmull(graze ? headDown : headUp, true, 3).map(T).flat();
  for (const s2 of hatchPoly(headPoly, 0.5 * facing, 1, sp * 0.8, lw * 0.8, 9)) strokes.push(s2);
  // horns, ear, eye
  const hb = graze ? [1.0, -0.5] : [1.06, -0.66];
  const [hx, hy] = T(hb);
  strokes.push(S([hx, hy, hx + facing * L * 0.01, hy - L * 0.05, hx + facing * L * 0.045, hy - L * 0.07], [lw * 1.3, lw * 0.8, 0.1]));
  const [ex, ey] = T([hb[0] - 0.05, hb[1] + 0.03]);
  strokes.push(S([ex, ey, ex - facing * L * 0.07, ey + L * 0.02], [lw * 1.6, 0.2]));
  // tail with its tuft
  const tail = catmull([[0.03, -0.62], [-0.01, -0.45], [0.0, -0.28], [0.01, -0.16]], false, 3).map(T);
  strokes.push(S(tail.flat(), tail.map((_, i) => lw * (0.8 - i * 0.04))));
  const [tx, ty] = tail[tail.length - 1];
  for (let q = 0; q < 3; q++) strokes.push(S([tx, ty - 1, tx + facing * (q - 1) * 0.8, ty + L * 0.06], [lw * 1.2, 0.1]));
  // shadow on the grass under the beast
  const [sx0, sy0] = T([0.0, 0.015]), [sx1] = T([0.95, 0.015]);
  for (let k = 0; k < 3; k++) strokes.push(S([sx0 + facing * k * 3, sy0 + k * 1.3, (sx0 + sx1) / 2, sy0 + k * 1.3 + 1.5, sx1 - facing * k * 4, sy0 + k * 1.3], [0.15, lw * (1.5 - k * 0.35), 0.15]));
  return { strokes, sil: flat, paint: [{ poly: flat, color: ['#b98a5e', '#a8764e', '#c39a6a'][Math.floor(r() * 3)] }] };
}

function hullish(pts) {
  // convex hull is enough for masking small figures
  const P = [];
  for (let i = 0; i < pts.length; i += 2) P.push([pts[i], pts[i + 1]]);
  P.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  up.pop(); lo.pop();
  return lo.concat(up).flat();
}

// ---------------------------------------------------------------- sheep (tiny, white, woolly)
export function sheep(x, y, L, facing, r) {
  const strokes = [];
  const lw = clamp(L * 0.03, 0.3, 0.9);
  const cx = x, cy = y - L * 0.42, rx = L * 0.5, ry = L * 0.27;
  // woolly outline: little arcs
  const n = Math.max(7, Math.round(L * 1.1));
  const outline = [];
  for (let k = 0; k <= n; k++) {
    const a = (k / n) * Math.PI * 2;
    const bump = 1 + 0.08 * Math.abs(Math.sin(a * n * 0.5));
    outline.push(cx + Math.cos(a) * rx * bump, cy + Math.sin(a) * ry * bump);
  }
  strokes.push(S(outline, outline.filter((_, i) => i % 2 === 0).map((_, i) => lw * (Math.sin((i / n) * Math.PI * 2) > 0 ? 1.3 : 0.5))));
  // belly shade
  for (let k = 0; k < 2; k++) strokes.push(S([cx - rx * 0.7, cy + ry * (0.35 + k * 0.25), cx + rx * 0.7, cy + ry * (0.35 + k * 0.25)], [lw * 0.3, lw * 0.9]));
  // head
  const hx = cx + facing * rx * 1.05, hy = cy - ry * 0.1;
  strokes.push(S([hx - facing * L * 0.1, hy - L * 0.06, hx + facing * L * 0.06, hy + L * 0.08], [lw * 3, lw * 2.2]));
  // legs
  for (const u of [-0.55, -0.3, 0.35, 0.6]) strokes.push(S([cx + u * rx, cy + ry * 0.8, cx + u * rx, y], [lw * 1.5, lw * 1.2]));
  const sil = [];
  for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; sil.push(cx + Math.cos(a) * rx * 1.1, cy + Math.sin(a) * ry * 1.15); }
  return { strokes, sil };
}

// ---------------------------------------------------------------- grass
export function tuft(x, y, h, r) {
  const strokes = [];
  const n = 3 + Math.floor(r() * 4);
  for (let k = 0; k < n; k++) {
    const a = (r() - 0.5) * 1.1 + (k - (n - 1) / 2) * 0.18;
    const hh = h * (0.6 + r() * 0.5);
    const bx = x + (r() - 0.5) * h * 0.25;
    const tx = bx + Math.sin(a) * hh, ty = y - Math.cos(a) * hh;
    const cx = bx + Math.sin(a) * hh * 0.3, cy = y - hh * 0.6;
    strokes.push(curve(bx, y, cx, cy, tx, ty, clamp(h * 0.06, 0.35, 1.6), 5, 'in'));
  }
  return { strokes, sil: null };
}
export function flower(x, y, h, r) {
  const strokes = [tuft(x, y, h, r).strokes[0]];
  const fx = x + (r() - 0.5) * 2, fy = y - h;
  const pr = clamp(h * 0.14, 0.9, 3);
  for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2 + r(); strokes.push(S([fx + Math.cos(a) * pr * 0.3, fy + Math.sin(a) * pr * 0.3, fx + Math.cos(a) * pr, fy + Math.sin(a) * pr], [pr * 0.4, pr * 0.15])); }
  const col = ['#d4473c', '#e8c440', '#7d8fd8', '#f2f0e6', '#d4473c'][Math.floor(r() * 5)];
  const dab = []; for (let k = 0; k < 7; k++) { const a = (k / 7) * Math.PI * 2; dab.push(fx + Math.cos(a) * pr * 1.6, fy + Math.sin(a) * pr * 1.6); }
  return { strokes, sil: [fx - pr, fy - pr, fx + pr, fy - pr, fx + pr, fy + pr, fx - pr, fy + pr], paint: [{ poly: dab, color: col }] };
}
