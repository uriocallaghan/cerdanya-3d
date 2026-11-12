// Stage D: cut the cartoon into glass pieces like a glazier would:
// regions × Voronoi cells, small offcuts merged, holes and deep concavities cut through.
import { hash2, fbm } from './terrain.mjs';
import { WW, WH, BORDER, BAND, ARCH_R, SPRING } from './oblique.mjs';
import { K, lancetSDF } from './scene.mjs';
import { bandRosettes } from './paint.mjs';

const SPACING = {
  [K.SKY]: [150, 0.5], [K.FAR]: [130, 0.45], [K.SNOW]: [62, 1], [K.ROCK]: [60, 0.9],
  [K.ALPINE]: [78, 0.8], [K.MEADOW]: [84, 0.8], [K.FOREST]: [66, 0.85], [K.RIVER]: [36, 1], [K.LAKE]: [46, 0.7],
};
const SPECIAL = new Set([K.RIVER, K.LAKE, K.ROOF, K.WALL, K.TOWER, K.SHEEP, K.JEWEL, K.PEARL, K.BANDG, K.TREE, K.TRUNK]);
const kindOf = (k) => Math.floor(k / 100000);

function cellOf(kind, x, y) {
  const sp = SPACING[kind]; if (!sp) return 0;
  const [s, ax] = sp; const u = (x * ax) / s, v = y / s;
  const ui = Math.floor(u), vi = Math.floor(v); let best = 0, bd = 1e9;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const gx = ui + a, gy = vi + b;
    const cu = gx + 0.12 + 0.76 * hash2(gx, gy, 100 + kind), cv = gy + 0.12 + 0.76 * hash2(gx, gy, 200 + kind);
    const d = (u - cu) ** 2 + (v - cv) ** 2;
    if (d < bd) { bd = d; best = (gx + 1000) * 4000 + gy + 1000; }
  }
  return best;
}

// ---------------- raster helpers
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  let t = l ? ((px - ax) * dx + (py - ay) * dy) / l : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}
function fillPoly(key, poly, k) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(WH - 1, Math.ceil(y1)); y++)
    for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(WW - 1, Math.ceil(x1)); x++) {
      const px = x + 0.5, py = y + 0.5; let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i], [xj, yj] = poly[j];
        if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
      }
      if (inside && key[y * WW + x]) key[y * WW + x] = k;
    }
}
function fillEllipse(key, cx, cy, rx, ry, k, rot = 0) {
  const c = Math.cos(rot), s = Math.sin(rot);
  for (let y = Math.floor(cy - Math.max(rx, ry)); y <= cy + Math.max(rx, ry); y++)
    for (let x = Math.floor(cx - Math.max(rx, ry)); x <= cx + Math.max(rx, ry); x++) {
      if (x < 0 || y < 0 || x >= WW || y >= WH) continue;
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, u = dx * c + dy * s, v = -dx * s + dy * c;
      if ((u / rx) ** 2 + (v / ry) ** 2 <= 1 && key[y * WW + x]) key[y * WW + x] = k;
    }
}

// village glyph (window space, foot at x,y). returns parts drawn.
export function villageGlyph(v, u) {
  const { x, y } = v; const parts = [];
  const house = (x0, w, h, rh, flip) => {
    parts.push({ kind: K.WALL, poly: [[x0, y], [x0 + w, y], [x0 + w, y - h], [x0, y - h]] });
    const ov = 1.6 * u;
    parts.push({ kind: K.ROOF, poly: flip
      ? [[x0 - ov, y - h], [x0 + w + ov, y - h], [x0 + w * 0.62, y - h - rh], [x0 + w * 0.18, y - h - rh]]
      : [[x0 - ov, y - h], [x0 + w + ov, y - h], [x0 + w * 0.82, y - h - rh], [x0 + w * 0.38, y - h - rh]] });
  };
  const tower = (x0, w, h, rh) => {
    parts.push({ kind: K.TOWER, poly: [[x0, y], [x0 + w, y], [x0 + w, y - h], [x0, y - h]] });
    parts.push({ kind: K.ROOF, tower: true, poly: [[x0 - 1.2 * u, y - h], [x0 + w + 1.2 * u, y - h], [x0 + w / 2, y - h - rh]] });
  };
  if (v.priority >= 4) {
    house(x - 30 * u, 14 * u, 8 * u, 6 * u, false);
    house(x - 14 * u, 12 * u, 11 * u, 6 * u, true);
    tower(x + 0 * u, 7 * u, 22 * u, 9 * u);
    house(x + 9 * u, 15 * u, 9 * u, 6 * u, false);
    house(x + 26 * u, 12 * u, 7 * u, 5 * u, true);
  } else if (v.priority === 3) {
    house(x - 19 * u, 13 * u, 8 * u, 6 * u, false);
    tower(x - 4 * u, 7 * u, 19 * u, 8 * u);
    house(x + 5 * u, 13 * u, 8 * u, 6 * u, true);
  } else {
    house(x - 12 * u, 12 * u, 8 * u, 6 * u, false);
    tower(x + 1 * u, 6 * u, 16 * u, 7 * u);
  }
  return parts;
}

export function segment(sc, o) {
  const N = WW * WH;
  const { key, meta, mk } = sc;
  const pieceInfo = []; // extra attributes for overlay keys
  // ---- rivers
  sc.riverPolys.forEach((poly, ri) => {
    const kRiver = mk(K.RIVER, ri, { tone: 1 });
    for (let k = 0; k < poly.length - 1; k++) {
      const [ax, ay, acc] = poly[k], [bx, by] = poly[k + 1];
      const hw = Math.max(2.6, Math.min(7.5, 1.4 + 2.3 * Math.log10(acc / 1200)));
      for (let y = Math.floor(Math.min(ay, by) - hw); y <= Math.max(ay, by) + hw; y++)
        for (let x = Math.floor(Math.min(ax, bx) - hw); x <= Math.max(ax, bx) + hw; x++) {
          if (x < 0 || y < 0 || x >= WW || y >= WH) continue;
          const i = y * WW + x; if (!key[i]) continue;
          const kd = kindOf(key[i]); if (kd === K.SKY || kd === K.CLOUD || kd === K.FAR) continue;
          if (segDist(x + 0.5, y + 0.5, ax, ay, bx, by) <= hw) key[i] = kRiver;
        }
    }
  });
  fillEllipse(key, sc.estany[0], sc.estany[1], 9, 5, mk(K.LAKE, 7, { tone: 1 }));

  // ---- villages (priority ≥ 2, visible): glyph pieces
  let vid = 0;
  const vill = sc.villages.filter((v) => v.priority >= 2).sort((a, b) => a.priority - b.priority);
  for (const v of vill) {
    v.index = ++vid;
    const u = v.priority >= 4 ? 1.45 : v.priority === 3 ? 1.3 : 1.15;
    v.glyph = villageGlyph(v, u);
    v.glyph.forEach((p, pi) => {
      const k = mk(p.kind, v.index * 10 + pi, { village: v.index, tower: !!p.tower });
      fillPoly(key, p.poly, k);
    });
  }
  // ---- sheep: small flocks on sunny pasture, away from villages
  const sheep = [];
  {
    const cand = [];
    for (let y = 900; y < WH - 300; y += 7) for (let x = 80; x < WW - 80; x += 7) {
      const k = key[y * WW + x], kd = kindOf(k);
      if ((kd === K.ALPINE || kd === K.MEADOW) && meta.get(k)?.tone >= 1 && !meta.get(k)?.haze) cand.push([x, y]);
    }
    const flocks = [];
    let tries = 0;
    while (flocks.length < 7 && tries++ < 4000) {
      const [x, y] = cand[Math.floor(hash2(tries, 7, 9) * cand.length)];
      if (flocks.some(([fx, fy]) => Math.hypot(fx - x, fy - y) < 140)) continue;
      if (sc.villages.some((v) => Math.hypot(v.x - x, v.y - y) < 60)) continue;
      flocks.push([x, y]);
    }
    let sid = 0;
    for (const [fx, fy] of flocks) {
      const n = 4 + Math.floor(hash2(fx, fy, 3) * 4);
      for (let s = 0; s < n; s++) {
        const x = fx + (hash2(s, fx, 1) - 0.5) * 70, y = fy + (hash2(s, fy, 2) - 0.5) * 30;
        const k0 = key[Math.round(y) * WW + Math.round(x)], kd = kindOf(k0);
        if (!(kd === K.ALPINE || kd === K.MEADOW)) continue;
        if (sheep.some(([sx, sy]) => Math.hypot(sx - x, sy - y) < 17)) continue;
        const dir = hash2(s, 5, fx) > 0.5 ? 1 : -1;
        sheep.push([x, y, dir]);
        fillEllipse(key, x, y, 7.5, 5, mk(K.SHEEP, ++sid, {}));
      }
    }
  }

  // ---- foreground firs framing the scene (bottom corners, where no village sits)
  const trees = [[905, 290, 82, 7], [800, 190, 52, 5], [74, 150, 40, 4]];
  const LB = WH - BORDER - BAND - 6;
  let tid = 0;
  trees.forEach(([cx, h, hw, T], ti) => {
    const trunkH = h * 0.08, tierH = (h - trunkH) / (T * 0.62 + 0.38);
    fillPoly(key, [[cx - hw * 0.1, LB + 10], [cx + hw * 0.1, LB + 10], [cx + hw * 0.08, LB - trunkH - 4], [cx - hw * 0.08, LB - trunkH - 4]], mk(K.TRUNK, ++tid, { tree: ti }));
    for (let k = 0; k < T; k++) {
      const yb = LB - trunkH - k * tierH * 0.62, yt = yb - tierH;
      const w = hw * (1 - (k / T) * 0.78), droop = tierH * 0.12;
      fillPoly(key, [[cx - w, yb], [cx - w * 0.5, yb - tierH * 0.08], [cx, yb + droop * 0.4], [cx, yt]], mk(K.TREE, ++tid, { tone: 0, tree: ti }));
      fillPoly(key, [[cx, yb + droop * 0.4], [cx + w * 0.5, yb - tierH * 0.08], [cx + w, yb], [cx, yt]], mk(K.TREE, ++tid, { tone: 1, tree: ti }));
    }
  });
  sc.trees = trees;

  // ---- jewelled border + inscription band
  const outline = lancetOutline();
  const total = outline[outline.length - 1][2];
  const nSeg = Math.round(total / (BORDER * 1.55));
  const segLen = total / nSeg;
  const bandTop = WH - BORDER - BAND;
  for (let y = 0; y < WH; y++) for (let x = 0; x < WW; x++) {
    const i = y * WW + x; if (!key[i]) continue;
    const sdf = lancetSDF(x + 0.5, y + 0.5);
    if (sdf > -BORDER) {
      const s = arcParam(x + 0.5, y + 0.5);
      const seg = Math.floor(s / segLen), f = s / segLen - seg;
      // pearl at each joint, centred on the border midline
      const dm = Math.abs(sdf + BORDER * 0.5);
      const along = Math.min(f, 1 - f) * segLen;
      if (Math.hypot(along, dm) < BORDER * 0.27) key[i] = mk(K.PEARL, Math.round(s / segLen) % nSeg, {});
      else key[i] = mk(K.JEWEL, seg % nSeg, { jewel: seg % nSeg });
      continue;
    }
    if (y >= bandTop) {
      // band cut into 4 pieces with slanted joints
      const xs = bandRosettes();
      let b = 0; for (const xx of xs) if (x > xx) b++;
      key[i] = mk(K.BANDG, b, {});
    }
  }

  // ---- cells & connected components
  const cell = new Int32Array(N);
  for (let y = 0; y < WH; y++) for (let x = 0; x < WW; x++) { const i = y * WW + x; if (key[i]) cell[i] = cellOf(kindOf(key[i]), x, y); }
  let label = new Int32Array(N);
  let nl = 0;
  const stack = new Int32Array(N);
  for (let i0 = 0; i0 < N; i0++) {
    if (!key[i0] || label[i0]) continue;
    nl++; let sp = 0; stack[sp++] = i0; label[i0] = nl;
    const k = key[i0], c = cell[i0];
    while (sp) {
      const i = stack[--sp], x = i % WW;
      const nb = [x > 0 ? i - 1 : -1, x < WW - 1 ? i + 1 : -1, i - WW, i + WW];
      for (const j of nb) if (j >= 0 && j < N && !label[j] && key[j] === k && cell[j] === c) { label[j] = nl; stack[sp++] = j; }
    }
  }
  console.log('initial pieces', nl);

  // ---- piece stats helper
  const stats = () => {
    const area = new Int32Array(nl + 1), keyOf = new Int32Array(nl + 1), border = new Uint8Array(nl + 1);
    const sx = new Float64Array(nl + 1), sy = new Float64Array(nl + 1);
    const adj = new Map();
    for (let y = 0; y < WH; y++) for (let x = 0; x < WW; x++) {
      const i = y * WW + x, a = label[i]; if (!a) continue;
      area[a]++; keyOf[a] = key[i]; sx[a] += x; sy[a] += y;
      if (x < WW - 1) { const b = label[i + 1]; if (b !== a) { if (b) { adj.set(a * 65536 + b, (adj.get(a * 65536 + b) || 0) + 1); adj.set(b * 65536 + a, (adj.get(b * 65536 + a) || 0) + 1); } else border[a] = 1; } }
      if (y < WH - 1) { const b = label[i + WW]; if (b !== a) { if (b) { adj.set(a * 65536 + b, (adj.get(a * 65536 + b) || 0) + 1); adj.set(b * 65536 + a, (adj.get(b * 65536 + a) || 0) + 1); } else border[a] = 1; } }
      if (x === 0 || y === 0 || x === WW - 1 || y === WH - 1) border[a] = 1;
    }
    const nbrs = Array.from({ length: nl + 1 }, () => []);
    for (const [kk, n] of adj) { const a = Math.floor(kk / 65536), b = kk % 65536; nbrs[a].push([b, n]); }
    return { area, keyOf, border, nbrs, cx: sx, cy: sy };
  };
  const relabel = () => {
    // re-run components on label (pieces may have split) and compact
    const old = label; label = new Int32Array(N); let n = 0;
    for (let i0 = 0; i0 < N; i0++) {
      if (!old[i0] || label[i0]) continue;
      n++; let sp = 0; stack[sp++] = i0; label[i0] = n; const L = old[i0];
      while (sp) {
        const i = stack[--sp], x = i % WW;
        const nb = [x > 0 ? i - 1 : -1, x < WW - 1 ? i + 1 : -1, i - WW, i + WW];
        for (const j of nb) if (j >= 0 && j < N && !label[j] && old[j] === L) { label[j] = n; stack[sp++] = j; }
      }
    }
    nl = n;
  };
  const minArea = (kind) => (kind === K.SKY ? 900 : kind === K.CLOUD ? 260 : kind === K.FAR ? 500 : SPECIAL.has(kind) ? 16 : kind === K.FIELD ? 160 : 300);

  const mergePass = () => {
    const st = stats();
    const parent = new Int32Array(nl + 1); for (let i = 0; i <= nl; i++) parent[i] = i;
    const find = (a) => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
    const order = []; for (let a = 1; a <= nl; a++) order.push(a);
    order.sort((a, b) => st.area[a] - st.area[b]);
    let merged = 0;
    for (const a of order) {
      const kind = kindOf(st.keyOf[a]);
      if (st.area[a] >= minArea(kind)) continue;
      let best = -1, bn = -1;
      for (const [b, n] of st.nbrs[a]) {
        const kb = kindOf(st.keyOf[b]);
        let score = n;
        if (SPECIAL.has(kb) && !SPECIAL.has(kind)) score -= 1e6;
        if (kb === kind) score += 1000;
        if ((kind === K.SKY || kind === K.CLOUD || kind === K.FAR) !== (kb === K.SKY || kb === K.CLOUD || kb === K.FAR)) score -= 5e4;
        if (kind === K.JEWEL || kind === K.PEARL || kind === K.BANDG) score -= 1e7;
        if (score > bn) { bn = score; best = b; }
      }
      if (best < 0 || bn < -1e6) continue;
      parent[find(a)] = find(best); merged++;
    }
    for (let i = 0; i < N; i++) if (label[i]) {
      const r = find(label[i]);
      if (r !== label[i]) { // adopt the key of the surviving piece
        label[i] = r;
      }
    }
    // keys follow the root piece
    const st2key = new Int32Array(nl + 1);
    for (let i = 0; i < N; i++) if (label[i] && !st2key[label[i]]) st2key[label[i]] = 0;
    for (let a = 1; a <= nl; a++) if (find(a) === a) st2key[a] = st.keyOf[a];
    for (let i = 0; i < N; i++) if (label[i]) key[i] = st2key[label[i]] || key[i];
    relabel();
    return merged;
  };

  // cut a piece by a straight line through (cx,cy) with angle a
  const cutPiece = (p, cx, cy, ang) => {
    const nx = -Math.sin(ang), ny = Math.cos(ang);
    const newId = ++nl;
    for (let i = 0; i < N; i++) if (label[i] === p) { const x = i % WW, y = (i / WW) | 0; if ((x + 0.5 - cx) * nx + (y + 0.5 - cy) * ny > 0) label[i] = newId; }
  };

  for (let pass = 0; pass < 3; pass++) {
    const m = mergePass();
    // holes: a piece enclosed by exactly one other piece -> cut the encloser through it
    const st = stats();
    let cuts = 0; const n0 = nl;
    for (let a = 1; a <= n0; a++) {
      if (st.border[a] || st.nbrs[a].length !== 1) continue;
      const q = st.nbrs[a][0][0];
      const kq = kindOf(st.keyOf[q]);
      const cx = st.cx[a] / st.area[a], cy = st.cy[a] / st.area[a];
      const ang = kq === K.SKY || kq === K.FAR || kq === K.CLOUD ? 0.15 * (hash2(a, 1, 2) - 0.5) : Math.PI / 2 + 0.6 * (hash2(a, 3, 4) - 0.5);
      cutPiece(q, cx, cy, ang); cuts++;
    }
    relabel();
    console.log(`pass ${pass}: merged ${m}, hole cuts ${cuts}, pieces ${nl}`);
  }
  // concavity: split pieces whose area is much smaller than their bounding extent along the principal axis
  {
    const st = stats();
    const mom = Array.from({ length: nl + 1 }, () => [0, 0, 0]);
    for (let i = 0; i < N; i++) { const a = label[i]; if (!a) continue; const x = i % WW, y = (i / WW) | 0; const dx = x - st.cx[a] / st.area[a], dy = y - st.cy[a] / st.area[a]; mom[a][0] += dx * dx; mom[a][1] += dy * dy; mom[a][2] += dx * dy; }
    let splits = 0; const n1 = nl;
    for (let a = 1; a <= n1; a++) {
      const kind = kindOf(st.keyOf[a]); if (SPECIAL.has(kind) && kind !== K.RIVER) continue;
      const A = st.area[a]; if (A < 600) continue;
      const [sxx, syy, sxy] = mom[a].map((v) => v / A);
      const tr = sxx + syy, det = sxx * syy - sxy * sxy, l1 = tr / 2 + Math.sqrt(Math.max(0, tr * tr / 4 - det)), l2 = tr / 2 - Math.sqrt(Math.max(0, tr * tr / 4 - det));
      const elong = Math.sqrt(l1 / Math.max(1e-6, l2));
      const ellipseArea = Math.PI * 2 * Math.sqrt(l1) * 2 * Math.sqrt(Math.max(l2, 1e-6));
      const thin = A / ellipseArea; // ~1 for convex blobs, small for ragged/concave
      const maxLen = kind === K.SKY ? 520 : kind === K.FAR ? 420 : kind === K.CLOUD ? 260 : kind === K.RIVER ? 90 : 170;
      if (elong > 3.2 || thin < 0.6 || 4 * Math.sqrt(l1) > maxLen) {
        const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy) + Math.PI / 2; // cut across the major axis
        cutPiece(a, st.cx[a] / A, st.cy[a] / A, ang); splits++;
      }
    }
    relabel();
    console.log('concavity splits', splits, 'pieces', nl);
    mergePass();
    console.log('final pieces', nl);
  }
  return { label, count: nl, sheep, villages: vill, outline };
}

// ---------- lancet outline with arc-length parameter (clockwise from bottom-left)
export function lancetOutline() {
  const pts = [];
  const push = (x, y) => pts.push([x, y]);
  for (let y = WH; y > SPRING; y -= 4) push(0, y);
  const h = SPRING; // apex at y=0
  // left arc: centre (ARCH_R, SPRING), from angle pi to apex
  const a0 = Math.PI, a1 = Math.PI + Math.acos((ARCH_R - WW / 2) / ARCH_R) * 1; // apex angle
  const apexAng = Math.atan2(0 - SPRING, WW / 2 - ARCH_R) + 2 * Math.PI;
  for (let a = Math.PI; a <= apexAng; a += 0.004) push(ARCH_R + ARCH_R * Math.cos(a), SPRING + ARCH_R * Math.sin(a));
  const cR = WW - ARCH_R; const startR = Math.atan2(0 - SPRING, WW / 2 - cR);
  for (let a = startR; a <= 0; a += 0.004) push(cR + ARCH_R * Math.cos(a), SPRING + ARCH_R * Math.sin(a));
  for (let y = SPRING; y <= WH; y += 4) push(WW, y);
  for (let x = WW; x >= 0; x -= 4) push(x, WH);
  let s = 0; const out = [[pts[0][0], pts[0][1], 0]];
  for (let i = 1; i < pts.length; i++) { s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); out.push([pts[i][0], pts[i][1], s]); }
  return out;
}
// arc-length parameter of the nearest outline point (analytic)
let _outlineCache = null;
export function arcParam(x, y) {
  if (!_outlineCache) {
    const o = lancetOutline();
    const sideLen = WH - SPRING;
    const apexAng = Math.atan2(0 - SPRING, WW / 2 - ARCH_R) + 2 * Math.PI;
    const arcLen = ARCH_R * (apexAng - Math.PI);
    _outlineCache = { sideLen, arcLen, total: o[o.length - 1][2], apexAng };
  }
  const { sideLen, arcLen, apexAng } = _outlineCache;
  const dl = x, dr = WW - x, db = WH - y;
  if (y >= SPRING) {
    const m = Math.min(dl, dr, db);
    if (m === db) return 2 * sideLen + 2 * arcLen + (WW - x);
    if (m === dl) return WH - y;
    return sideLen + 2 * arcLen + (y - SPRING);
  }
  if (x < WW / 2) {
    let a = Math.atan2(y - SPRING, x - ARCH_R); if (a < 0) a += 2 * Math.PI;
    return sideLen + ARCH_R * (Math.min(apexAng, Math.max(Math.PI, a)) - Math.PI);
  }
  const cR = WW - ARCH_R; const a = Math.atan2(y - SPRING, x - cR);
  const startR = Math.atan2(0 - SPRING, WW / 2 - cR);
  return sideLen + arcLen + ARCH_R * (Math.min(0, Math.max(startR, a)) - startR);
}
