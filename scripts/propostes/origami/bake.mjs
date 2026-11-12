// Origami bake: folds the z11 elevation mosaic into a small adaptive triangulation (TIN) cut along the
// outline of the Cerdanya, and writes what the page needs to print and fold the sheet.
//
//   node scripts/propostes/origami/bake.mjs
//
// Output (public/propostes/origami/data):
//   mesh-s.bin, mesh-m.bin, mesh-l.bin   the sheet at three facet counts (phones … desktops)
//   extras.json                          lattice → kilometres, the lake, where the line work lies
//   lines.webp                           what is printed across the whole sheet, as distance fields:
//                                        red = streams, green = the round mark of each village
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import path from 'node:path';
import { mosaic, elevations, blurMasked, MW, MH, KM_PER_PX, OUT, ROOT, lngToPx, latToPx } from './mosaic.mjs';
import { landcover, FIELD, MEADOW, FOREST, ROCK, SNOW, WATER } from './landcover.mjs';
import { Tin } from './tin.mjs';

const LEVELS = [
  { name: 's', target: 3400, epsXY: 2.6, epsZ: 70, sizeBias: 1.1 },
  { name: 'm', target: 6000, epsXY: 2.0, epsZ: 50, sizeBias: 0.9 },
  { name: 'l', target: 10000, epsXY: 1.5, epsZ: 34, sizeBias: 0.75 },
];
const EXAG = 2;

const t00 = Date.now();
const dem = elevations(await mosaic('dem')), ins = elevations(await mosaic('inset')), img = await mosaic('imagery');

// ---- the sheet: one piece, no holes, no diagonal pinches -------------------------------------------------
const mask = new Uint8Array(MW * MH);
for (let i = 0; i < mask.length; i++) mask[i] = ins[i] > 0 ? 1 : 0;
{
  // keep the largest 4-connected piece
  const lab = new Int32Array(MW * MH).fill(-1); let best = -1, bestN = 0, id = 0;
  const flood = (seed, val, into) => {
    const st = [seed]; into[seed] = id; let n = 0;
    while (st.length) {
      const i = st.pop(); n++;
      const x = i % MW, y = (i / MW) | 0;
      if (x > 0 && mask[i - 1] === val && into[i - 1] < 0) { into[i - 1] = id; st.push(i - 1); }
      if (x < MW - 1 && mask[i + 1] === val && into[i + 1] < 0) { into[i + 1] = id; st.push(i + 1); }
      if (y > 0 && mask[i - MW] === val && into[i - MW] < 0) { into[i - MW] = id; st.push(i - MW); }
      if (y < MH - 1 && mask[i + MW] === val && into[i + MW] < 0) { into[i + MW] = id; st.push(i + MW); }
    }
    return n;
  };
  for (let i = 0; i < mask.length; i++) if (mask[i] && lab[i] < 0) { const n = flood(i, 1, lab); if (n > bestN) { bestN = n; best = id; } id++; }
  for (let i = 0; i < mask.length; i++) if (mask[i] && lab[i] !== best) mask[i] = 0;
  // fill holes: background not connected to the frame
  const out = new Int32Array(MW * MH).fill(-1); id = 0; flood(0, 0, out);
  let holes = 0;
  for (let i = 0; i < mask.length; i++) if (!mask[i] && out[i] < 0) { mask[i] = 1; holes++; }
  // remove diagonal pinches so the outline is a simple polygon
  for (let again = true; again;) {
    again = false;
    for (let y = 0; y < MH - 1; y++) for (let x = 0; x < MW - 1; x++) {
      const a = mask[y * MW + x], b = mask[y * MW + x + 1], c = mask[(y + 1) * MW + x], d = mask[(y + 1) * MW + x + 1];
      if (a && d && !b && !c) { mask[y * MW + x + 1] = 1; again = true; }
      if (b && c && !a && !d) { mask[y * MW + x] = 1; again = true; }
    }
  }
  console.log(`mask: ${bestN} px, ${holes} hole px filled`);
}

// ---- lightly smoothed heights, on pixels and on the corner lattice the TIN lives on ----------------------
const valid = new Uint8Array(MW * MH);
for (let i = 0; i < valid.length; i++) valid[i] = dem[i] > 0 ? 1 : 0;
let H = blurMasked(dem, valid, 1.7);
{ // holes in the elevation inside the sheet: take the wide neighbourhood
  const wide = blurMasked(dem, valid, 8);
  for (let i = 0; i < H.length; i++) if (mask[i] && !(H[i] > 100)) H[i] = wide[i];
}
const LW = MW + 1, LH = MH + 1;
const Z = new Float32Array(LW * LH);
for (let y = 0; y < LH; y++) for (let x = 0; x < LW; x++) {
  let s = 0, n = 0;
  for (let dy = -1; dy <= 0; dy++) for (let dx = -1; dx <= 0; dx++) {
    const xx = x + dx, yy = y + dy;
    if (xx < 0 || yy < 0 || xx >= MW || yy >= MH) continue;
    const v = H[yy * MW + xx]; if (v > 100) { s += v; n++; }
  }
  Z[y * LW + x] = n ? s / n : 0;
}

// ---- the cut edge: trace the mask, then simplify it in 3D so crests on the outline keep their profile ----
function traceOutline() {
  const next = new Map();
  const add = (x0, y0, x1, y1) => next.set(y0 * LW + x0, y1 * LW + x1);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    if (!mask[y * MW + x]) continue;
    if (y === 0 || !mask[(y - 1) * MW + x]) add(x, y, x + 1, y);
    if (x === MW - 1 || !mask[y * MW + x + 1]) add(x + 1, y, x + 1, y + 1);
    if (y === MH - 1 || !mask[(y + 1) * MW + x]) add(x + 1, y + 1, x, y + 1);
    if (x === 0 || !mask[y * MW + x - 1]) add(x, y + 1, x, y);
  }
  const start = next.keys().next().value, loop = [];
  for (let k = start; ;) { loop.push([k % LW, (k / LW) | 0]); k = next.get(k); if (k === start) break; }
  if (loop.length !== next.size) throw new Error(`outline is not a single loop (${loop.length} of ${next.size})`);
  return loop;
}
function simplifyLoop(loop, epsXY, epsZ) {
  const kz = epsXY / epsZ, P = loop.map(([x, y]) => [x, y, Z[y * LW + x] * kz]);
  const keep = new Uint8Array(P.length);
  const dist = (p, a, b) => {
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2], l2 = abx * abx + aby * aby + abz * abz;
    const t = l2 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby + (p[2] - a[2]) * abz) / l2)) : 0;
    return Math.hypot(p[0] - a[0] - t * abx, p[1] - a[1] - t * aby, p[2] - a[2] - t * abz);
  };
  const rec = (i, j) => {
    let far = -1, fd = epsXY;
    for (let k = i + 1; k < j; k++) { const d = dist(P[k], P[i], P[j % P.length]); if (d > fd) { fd = d; far = k; } }
    if (far >= 0) { keep[far] = 1; rec(i, far); rec(far, j); }
  };
  let far = 0, fd = 0;
  for (let k = 1; k < P.length; k++) { const d = Math.hypot(P[k][0] - P[0][0], P[k][1] - P[0][1]); if (d > fd) { fd = d; far = k; } }
  keep[0] = keep[far] = 1; rec(0, far); rec(far, P.length);
  return loop.filter((_, i) => keep[i]);
}
const outline = traceOutline();
console.log(`outline: ${outline.length} lattice steps`);

const insidePoly = (poly, x, y) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

// ---- land cover and ambient light ------------------------------------------------------------------------
const lc = landcover(img, H, mask);
const cellKm = KM_PER_PX;
function ambient(x, y) { // sky visibility at a lattice point of the exaggerated relief, 0 (buried) … 1 (open)
  const z0 = Z[y * LW + x]; let occ = 0;
  const DIRS = 16;
  for (let d = 0; d < DIRS; d++) {
    const a = (d / DIRS) * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
    let maxTan = 0;
    for (let s = 2; s <= 56; s += s < 12 ? 2 : 4) {
      const xx = Math.round(x + dx * s), yy = Math.round(y + dy * s);
      if (xx < 0 || yy < 0 || xx >= LW || yy >= LH) break;
      const z = Z[yy * LW + xx]; if (!(z > 100)) break;
      const t = ((z - z0) * EXAG) / 1000 / (s * cellKm);
      if (t > maxTan) maxTan = t;
    }
    occ += Math.sin(Math.atan(maxTan));
  }
  return 1 - occ / DIRS;
}

// ---- streams: where the water runs, to print on the sheet -------------------------------------------------
function streams() {
  const n = MW * MH, filled = new Float32Array(n).fill(Infinity), dir = new Int32Array(n).fill(-1);
  // priority flood from the rim of the sheet inwards
  const heap = []; // [z, i] binary min-heap
  const hpush = (z, i) => { let k = heap.length; heap.push([z, i]); while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const hpop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const i = y * MW + x; if (!mask[i]) continue;
    let rim = x === 0 || y === 0 || x === MW - 1 || y === MH - 1;
    for (const [dx, dy] of NB) if (!rim && !mask[i + dy * MW + dx]) rim = true;
    if (rim) { filled[i] = H[i]; hpush(H[i], i); }
  }
  const order = [];
  while (heap.length) {
    const [z, i] = hpop(); order.push(i);
    const x = i % MW, y = (i / MW) | 0;
    for (const [dx, dy] of NB) {
      const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= MW || yy >= MH) continue;
      const j = yy * MW + xx; if (!mask[j] || filled[j] !== Infinity) continue;
      filled[j] = Math.max(H[j], z + 1e-3); dir[j] = i; hpush(filled[j], j);
    }
  }
  const acc = new Float32Array(n);
  for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; acc[i] += 1; if (dir[i] >= 0) acc[dir[i]] += acc[i]; }
  const MIN = 5200; // px of catchment (≈ 16 km²) before a stream is worth printing
  const isStream = (i) => acc[i] >= MIN;
  const hasUp = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (isStream(i) && dir[i] >= 0) hasUp[dir[i]] = 1;
  const seen = new Uint8Array(n), lines = [];
  const heads = []; for (let i = 0; i < n; i++) if (isStream(i) && !hasUp[i]) heads.push(i);
  heads.sort((a, b) => acc[b] - acc[a]);
  for (const h of heads) {
    const pts = []; let i = h;
    while (i >= 0) { pts.push([i % MW + 0.5, ((i / MW) | 0) + 0.5, acc[i]]); if (seen[i]) break; seen[i] = 1; i = dir[i]; }
    if (pts.length < 8) continue;
    // smooth a little, then thin out
    const sm = pts.map((p, k) => { const a = pts[Math.max(0, k - 2)], b = pts[Math.min(pts.length - 1, k + 2)]; return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4, p[2]]; });
    const thin = sm.filter((_, k) => k % 3 === 0 || k === sm.length - 1);
    lines.push(thin.map(([x, y, a]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round(Math.log2(a / MIN) * 10) / 10]));
  }
  return lines;
}

// ---- one level ---------------------------------------------------------------------------------------------
function build(level) {
  const t0 = Date.now();
  let poly = simplifyLoop(outline, level.epsXY, level.epsZ);
  // weights: inside the polygon and a couple of samples away from the cut
  const inside = new Uint8Array(LW * LH);
  for (let y = 0; y < LH; y++) {
    const xsCross = [];
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y)) xsCross.push(((xj - xi) * (y - yi)) / (yj - yi) + xi);
    }
    xsCross.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xsCross.length; k += 2) for (let x = Math.ceil(xsCross[k]); x <= Math.floor(xsCross[k + 1]); x++) inside[y * LW + x] = 1;
  }
  let weight = inside;
  for (let pass = 0; pass < 2; pass++) {
    const w = new Uint8Array(LW * LH);
    for (let y = 1; y < LH - 1; y++) for (let x = 1; x < LW - 1; x++) {
      const i = y * LW + x;
      w[i] = weight[i] && weight[i - 1] && weight[i + 1] && weight[i - LW] && weight[i + LW] && Z[i] > 100 ? 1 : 0;
    }
    weight = w;
  }
  const tin = new Tin(LW, LH, Z, weight, level.sizeBias);
  let loop = poly.map(([x, y]) => tin.insert(x, y));
  // make every outline segment an edge (split the stubborn ones), then lock them
  for (let guard = 0; ; guard++) {
    const edges = tin.edgeSet(), next = []; let missing = 0;
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i], b = loop[(i + 1) % loop.length];
      next.push(a);
      if (edges.has(a * 65536 + b) || edges.has(b * 65536 + a)) continue;
      const mx = Math.round((tin.xs[a] + tin.xs[b]) / 2), my = Math.round((tin.ys[a] + tin.ys[b]) / 2);
      const m = tin.insert(mx, my);
      if (m === a || m === b || guard > 40) throw new Error('could not recover an outline edge');
      next.push(m); missing++;
    }
    loop = next;
    if (!missing) break;
  }
  tin.constrain(loop);
  poly = loop.map((v) => [tin.xs[v], tin.ys[v]]);
  const centroidInside = (a, b, c) => insidePoly(poly, (tin.xs[a] + tin.xs[b] + tin.xs[c]) / 3, (tin.ys[a] + tin.ys[b] + tin.ys[c]) / 3);
  let outsideCount = 0;
  { const T = tin.triangles(); for (let i = 0; i < T.length; i += 3) if (!centroidInside(T[i], T[i + 1], T[i + 2])) outsideCount++; }
  let err = Infinity;
  while (tin.aliveCount - outsideCount < level.target) { err = tin.refine(); if (!err) break; }

  // keep what is inside the cut, renumber, and turn the triangles counter-clockwise seen from above (north up)
  const all = tin.triangles(), remap = new Map(), verts = [], tris = [];
  const vid = (v) => { if (!remap.has(v)) { remap.set(v, verts.length); verts.push(v); } return remap.get(v); };
  for (let i = 0; i < all.length; i += 3) if (centroidInside(all[i], all[i + 1], all[i + 2])) tris.push(vid(all[i]), vid(all[i + 2]), vid(all[i + 1]));
  const nV = verts.length, nT = tris.length / 3;
  if (nV > 65535) throw new Error('too many vertices for 16-bit indices');

  // per-facet print: what the photo and the relief say is there
  const attr = new Uint8Array(nT * 6);
  let seed = 12345 + level.target;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const hist = [0, 0, 0, 0, 0, 0];
  for (let t = 0; t < nT; t++) {
    const a = verts[tris[t * 3]], b = verts[tris[t * 3 + 1]], c = verts[tris[t * 3 + 2]];
    const ax = tin.xs[a], ay = tin.ys[a], bx = tin.xs[b], by = tin.ys[b], cx = tin.xs[c], cy = tin.ys[c];
    const x0 = Math.floor(Math.min(ax, bx, cx)), x1 = Math.ceil(Math.max(ax, bx, cx)), y0 = Math.floor(Math.min(ay, by, cy)), y1 = Math.ceil(Math.max(ay, by, cy));
    const cnt = [0, 0, 0, 0, 0, 0]; let n = 0, fo = 0, go = 0, lu = 0;
    const take = (px, py) => { const i = py * MW + px; if (!mask[i]) return; n++; cnt[lc.cls[i]]++; fo += lc.forest[i]; go += lc.gold[i]; lu += lc.lum[i]; };
    const sgn = (px, py, qx, qy, rx, ry) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const d0 = sgn(ax, ay, bx, by, px, py), d1 = sgn(bx, by, cx, cy, px, py), d2 = sgn(cx, cy, ax, ay, px, py);
      if ((d0 >= 0 && d1 >= 0 && d2 >= 0) || (d0 <= 0 && d1 <= 0 && d2 <= 0)) take(x, y);
    }
    if (!n) take(Math.min(MW - 1, Math.floor((ax + bx + cx) / 3)), Math.min(MH - 1, Math.floor((ay + by + cy) / 3)));
    if (!n) { n = 1; cnt[MEADOW] = 1; }
    const f = (k) => cnt[k] / n, forest = fo / n;
    let cls;
    if (f(WATER) > 0.45) cls = WATER;
    else if (f(SNOW) > 0.42) cls = SNOW;
    else if (f(ROCK) + f(SNOW) > 0.5) cls = ROCK;
    else if (forest > 0.46) cls = FOREST;
    else if (f(FIELD) > 0.5) cls = FIELD;
    else cls = MEADOW;
    hist[cls]++;
    attr.set([cls, Math.round(forest * 255), Math.round((go / n) * 255), Math.min(255, Math.round(lu / n)), Math.floor(rnd() * 256), Math.round((f(ROCK) + f(SNOW)) * 255)], t * 6);
  }

  // pack
  const head = 16, vOff = head, aoOff = vOff + nV * 6, tOff = (aoOff + nV + 3) & ~3, atOff = tOff + nT * 6;
  const buf = new ArrayBuffer(atOff + nT * 6), dv = new DataView(buf);
  dv.setUint32(0, 0x3147524f, true); dv.setUint32(4, nV, true); dv.setUint32(8, nT, true); dv.setUint32(12, tOff, true);
  for (let i = 0; i < nV; i++) {
    const x = tin.xs[verts[i]], y = tin.ys[verts[i]];
    dv.setUint16(vOff + i * 6, x, true); dv.setUint16(vOff + i * 6 + 2, y, true);
    dv.setUint16(vOff + i * 6 + 4, Math.round(Z[y * LW + x] * 10), true);
    dv.setUint8(aoOff + i, Math.round(255 * Math.min(1, Math.max(0, ambient(x, y)))));
  }
  for (let i = 0; i < tris.length; i++) dv.setUint16(tOff + i * 2, tris[i], true);
  new Uint8Array(buf, atOff).set(attr);
  writeFileSync(path.join(OUT, `mesh-${level.name}.bin`), Buffer.from(buf));
  console.log(`level ${level.name}: outline ${poly.length} pts, ${nV} vertices, ${nT} facets, max error ${err.toFixed(1)} m, classes ${hist.join('/')}, ${buf.byteLength} bytes, ${Date.now() - t0} ms`);
}

mkdirSync(OUT, { recursive: true });
for (const level of LEVELS) build(level);

const lines = streams();
let x0 = MW, x1 = 0, y0 = MH, y1 = 0;
for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (mask[y * MW + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }

// ---- line work as distance fields: stays crisp however close the camera comes ----------------------------
const SDF_SCALE = 2, SDF_RANGE = 3; // texels per lattice unit; lattice units of distance that fit in a byte
const sw = (x1 - x0) * SDF_SCALE, sh = (y1 - y0) * SDF_SCALE;
const field = [new Float32Array(sw * sh).fill(SDF_RANGE), new Float32Array(sw * sh).fill(SDF_RANGE)];
const stamp = (f, ax, ay, ar, bx, by, br) => { // a tapered capsule from a (radius ar) to b (radius br), lattice units
  const m = Math.max(ar, br) + SDF_RANGE;
  const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - m - x0) * SDF_SCALE)), i1 = Math.min(sw - 1, Math.ceil((Math.max(ax, bx) + m - x0) * SDF_SCALE));
  const j0 = Math.max(0, Math.floor((Math.min(ay, by) - m - y0) * SDF_SCALE)), j1 = Math.min(sh - 1, Math.ceil((Math.max(ay, by) + m - y0) * SDF_SCALE));
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const px = x0 + (i + 0.5) / SDF_SCALE, py = y0 + (j + 0.5) / SDF_SCALE;
    const t = l2 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
    const d = Math.hypot(px - ax - t * dx, py - ay - t * dy) - (ar + (br - ar) * t);
    if (d < f[j * sw + i]) f[j * sw + i] = d;
  }
};
const streamRadius = (a) => (0.045 + 0.028 * Math.min(4.5, a)) / 2 / KM_PER_PX;
for (const line of lines) for (let i = 0; i + 1 < line.length; i++) stamp(field[0], line[i][0], line[i][1], streamRadius(line[i][2]), line[i + 1][0], line[i + 1][1], streamRadius(line[i + 1][2]));
const geo = JSON.parse(readFileSync(path.join(ROOT, 'public/data/places.geojson'), 'utf8'));
for (const f of geo.features) {
  const px = lngToPx(f.geometry.coordinates[0]), py = latToPx(f.geometry.coordinates[1]), r = (0.045 + 0.022 * (f.properties.priority ?? 1)) / KM_PER_PX; // the dot; the pale ground around it is read off the same field
  stamp(field[1], px, py, r, px, py, r);
}
const png = Buffer.alloc(sw * sh * 3);
for (let i = 0; i < sw * sh; i++) for (let c = 0; c < 2; c++) png[i * 3 + c] = Math.round(255 * Math.min(1, Math.max(0, 0.5 - field[c][i] / (2 * SDF_RANGE))));
await sharp(png, { raw: { width: sw, height: sh, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(path.join(OUT, 'lines.webp'));

const extras = {
  kmPerPx: Math.round(KM_PER_PX * 1e6) / 1e6,
  lattice: [LW, LH],
  bounds: [x0, y0, x1, y1],                       // of the sheet, in lattice units
  tiles: { x: 1032, y: 755, zoom: 11 },             // lattice (0,0) is the top-left corner of this tile
  exaggeration: EXAG,
  lines: { size: [sw, sh], range: SDF_RANGE * SDF_SCALE }, // lines.webp covers `bounds`; 0.5 is the edge, ± range texels
  lake: { name: 'Estany de Puigcerdà', x: Math.round(lngToPx(1.9287) * 10) / 10, y: Math.round(latToPx(42.4362) * 10) / 10 },
};
writeFileSync(path.join(OUT, 'extras.json'), JSON.stringify(extras));
console.log(`extras: ${lines.length} streams, lines.webp ${sw}×${sh}; total ${Date.now() - t00} ms`);
