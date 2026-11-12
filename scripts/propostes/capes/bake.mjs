// «Paper retallat» — offline bake.
// From the z11 elevation mosaic it cuts one paper sheet per elevation level (marching squares → simplified
// rings), and from the z11 orthophoto (used as information only) it derives the appliqués: fir-forest patches,
// the quilt of fields on the plain, lakes, river ribbons, and where the firs, animals and villages stand.
// Output: public/propostes/capes/data/valley.json (+ data/grain.png). Usage: node bake.mjs [debugDir]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { mosaic, elevations, blur, rng, writePng, MW, MH, lngToPx, latToPx, ROOT, OUT } from './lib.mjs';

const debugDir = process.argv[2];
export const LEVELS = [1040, 1110, 1190, 1290, 1420, 1580, 1760, 1940, 2120, 2290, 2450, 2600];
const SMOOTH = 2.2; // px (≈ 125 m): enough to make the cuts read as scissor work

// ───────────────────────── rasters ─────────────────────────
const demFull = elevations(await mosaic('dem'));
const insetFull = elevations(await mosaic('inset'));
const ortho = await mosaic('imagery');

// crop to the territory (+ margin)
let bx0 = MW, bx1 = 0, by0 = MH, by1 = 0;
for (let i = 0; i < MW * MH; i++) if (insetFull[i] > 0) { const x = i % MW, y = (i / MW) | 0; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
const M = 8, OX = bx0 - M, OY = by0 - M, W = bx1 - bx0 + 1 + 2 * M, H = by1 - by0 + 1 + 2 * M, N = W * H;
const crop = (src) => { const o = new Float32Array(N); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) o[y * W + x] = src[(y + OY) * MW + x + OX]; return o; };
const dem = crop(demFull), inset = crop(insetFull);
const rgb = new Uint8Array(N * 3);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const s = ((y + OY) * MW + x + OX) * 4; rgb.set([ortho.data[s], ortho.data[s + 1], ortho.data[s + 2]], (y * W + x) * 3); }

// inside mask, with pinholes filled (flood the outside from the border)
const mask = new Uint8Array(N).fill(1);
{
  const stack = [];
  for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
  while (stack.length) {
    const i = stack.pop();
    if (!mask[i] || inset[i] > 0) continue;
    mask[i] = 0;
    const x = i % W, y = (i / W) | 0;
    if (x > 0) stack.push(i - 1); if (x < W - 1) stack.push(i + 1); if (y > 0) stack.push(i - W); if (y < H - 1) stack.push(i + W);
  }
}
const maskSoft = blur(Float32Array.from(mask), W, H, 1.4);

// smoothed elevation (normalised convolution over the valid DEM, so the border does not sag)
const valid = new Float32Array(N), demV = new Float32Array(N);
for (let i = 0; i < N; i++) { valid[i] = dem[i] > 0 ? 1 : 0; demV[i] = dem[i] > 0 ? dem[i] : 0; }
const smooth = (sigma) => { const a = blur(demV, W, H, sigma), b = blur(valid, W, H, sigma), o = new Float32Array(N); for (let i = 0; i < N; i++) o[i] = b[i] > 0.02 ? a[i] / b[i] : 0; return o; };
const es = smooth(SMOOTH);
const at = (f, x, y) => f[Math.min(H - 1, Math.max(0, Math.round(y - 0.5))) * W + Math.min(W - 1, Math.max(0, Math.round(x - 0.5)))];

// ───────────────────────── contour tracing ─────────────────────────
/** Closed rings of the zero set of f (f ≥ 0 is inside). Points are in px, sample i sits at i + 0.5. */
function trace(f, W2 = W, H2 = H) {
  const N2 = W2 * H2;
  const nb = new Int32Array(2 * 2 * N2).fill(-1); // two neighbours per edge id; h-edges 0..N2-1, v-edges N2..2N2-1
  const link = (a, b) => { nb[a * 2] < 0 ? (nb[a * 2] = b) : (nb[a * 2 + 1] = b); nb[b * 2] < 0 ? (nb[b * 2] = a) : (nb[b * 2 + 1] = a); };
  for (let y = 0; y < H2 - 1; y++) for (let x = 0; x < W2 - 1; x++) {
    const i = y * W2 + x, a = f[i] >= 0, b = f[i + 1] >= 0, c = f[i + W2 + 1] >= 0, d = f[i + W2] >= 0;
    const code = (a ? 8 : 0) | (b ? 4 : 0) | (c ? 2 : 0) | (d ? 1 : 0);
    if (code === 0 || code === 15) continue;
    const T = i, B = i + W2, L = N2 + i, R = N2 + i + 1;
    switch (code) {
      case 1: case 14: link(L, B); break;
      case 2: case 13: link(B, R); break;
      case 3: case 12: link(L, R); break;
      case 4: case 11: link(T, R); break;
      case 6: case 9: link(T, B); break;
      case 7: case 8: link(L, T); break;
      case 5: case 10: {
        const centre = (f[i] + f[i + 1] + f[i + W2] + f[i + W2 + 1]) / 4 >= 0;
        if ((code === 5) === centre) { link(L, T); link(B, R); } else { link(L, B); link(T, R); }
        break;
      }
    }
  }
  const pt = (e) => {
    if (e < N2) { const x = e % W2, y = (e / W2) | 0, a = f[e], b = f[e + 1]; return [x + 0.5 + a / (a - b), y + 0.5]; }
    const i = e - N2, x = i % W2, y = (i / W2) | 0, a = f[i], b = f[i + W2]; return [x + 0.5, y + 0.5 + a / (a - b)];
  };
  const seen = new Uint8Array(2 * N2), rings = [];
  for (let e0 = 0; e0 < 2 * N2; e0++) {
    if (seen[e0] || nb[e0 * 2] < 0) continue;
    const ring = []; let e = e0, prev = -1;
    while (e >= 0 && !seen[e]) { seen[e] = 1; ring.push(pt(e)); const n0 = nb[e * 2], n1 = nb[e * 2 + 1]; const nx = n0 !== prev ? n0 : n1; prev = e; e = nx; }
    if (ring.length >= 4) rings.push(ring);
  }
  return rings;
}
const area = (r) => { let a = 0; for (let i = 0, n = r.length; i < n; i++) { const p = r[i], q = r[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
function dp(pts, eps) {
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1e-9;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / l; if (d > md) { md = d; mi = i; } }
    if (md > eps) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function simplifyRing(r, eps) {
  let far = 0, fd = 0;
  for (let i = 1; i < r.length; i++) { const d = (r[i][0] - r[0][0]) ** 2 + (r[i][1] - r[0][1]) ** 2; if (d > fd) { fd = d; far = i; } }
  const a = dp(r.slice(0, far + 1), eps), b = dp([...r.slice(far), r[0]], eps);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}
const cut = (f, eps, minArea) => trace(f).filter((r) => Math.abs(area(r)) >= minArea).map((r) => simplifyRing(r, eps)).filter((r) => r.length >= 4);
/** Delta-encoded tenths of a px. */
const enc = (pts) => { const o = []; let px = 0, py = 0; for (const [x, y] of pts) { const ix = Math.round(x * 10), iy = Math.round(y * 10); o.push(ix - px, iy - py); px = ix; py = iy; } return o; };

const inside = new Float32Array(N);
for (let i = 0; i < N; i++) inside[i] = (maskSoft[i] - 0.5) * 6000;
const sheets = [cut(inside, 0.55, 30)];
for (const L of LEVELS) {
  const f = new Float32Array(N);
  for (let i = 0; i < N; i++) f[i] = Math.min(es[i] - L, inside[i]);
  sheets.push(cut(f, 0.62, L < 1300 ? 26 : 16));
}
// the cream card the relief is mounted on: a generous halo around the territory
const MATM = 48; // margin (px) around the grid so the card fits
const mat = (() => {
  const w2 = W + 2 * MATM, h2 = H + 2 * MATM, m = new Float32Array(w2 * h2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) m[(y + MATM) * w2 + x + MATM] = mask[y * W + x];
  const b = blur(m, w2, h2, 17);
  for (let i = 0; i < b.length; i++) b[i] -= 0.1;
  return trace(b, w2, h2).filter((r) => Math.abs(area(r)) > 2000).map((r) => simplifyRing(r, 0.9).map(([x, y]) => [x - MATM, y - MATM]));
})();
const sheetOf = (x, y) => { const e = at(es, x, y); let k = 0; while (k < LEVELS.length && e >= LEVELS[k]) k++; return k; };

// ───────────────────────── lakes (flat DEM) ─────────────────────────
const lakeMask = new Uint8Array(N);
{
  const flat = new Uint8Array(N);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x; if (!mask[i] || dem[i] < 1500) continue;
    let mn = 1e9, mx = -1e9;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const v = dem[i + dy * W + dx]; if (v < mn) mn = v; if (v > mx) mx = v; }
    if (mx - mn < 0.6) flat[i] = 1;
  }
  const lab = new Int32Array(N); let nl = 0;
  for (let i0 = 0; i0 < N; i0++) {
    if (!flat[i0] || lab[i0]) continue;
    const comp = [i0]; lab[i0] = ++nl;
    for (let q = 0; q < comp.length; q++) { const i = comp[q]; for (const j of [i - 1, i + 1, i - W, i + W]) if (flat[j] && !lab[j]) { lab[j] = nl; comp.push(j); } }
    if (comp.length >= 14) for (const i of comp) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) lakeMask[i + dy * W + dx] = 1; // grow back the eroded rim
  }
}
const lakeSoft = blur(Float32Array.from(lakeMask), W, H, 0.9);
const lakes = cut(lakeSoft.map((v) => v - 0.5), 0.4, 8);

// ───────────────────────── fir forest (dark canopy on the orthophoto) ─────────────────────────
const muni = JSON.parse(readFileSync(`${ROOT}/public/data/municipalities.geojson`, 'utf8'));
const secCv = createCanvas(W, H), sx = secCv.getContext('2d');
for (const f of muni.features) {
  if (f.properties.sector !== 'alta') continue;
  sx.fillStyle = sx.strokeStyle = '#fff'; sx.lineWidth = 2; sx.beginPath();
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const poly of polys) for (const ring of poly) { ring.forEach(([lng, lat], i) => { const x = lngToPx(lng) - OX, y = latToPx(lat) - OY; i ? sx.lineTo(x, y) : sx.moveTo(x, y); }); sx.closePath(); }
  sx.fill('evenodd'); sx.stroke();
}
const secData = sx.getImageData(0, 0, W, H).data;
const alta = new Uint8Array(N); for (let i = 0; i < N; i++) alta[i] = secData[i * 4] > 128 ? 1 : 0;
const lum = new Float32Array(N);
for (let i = 0; i < N; i++) lum[i] = 0.3 * rgb[i * 3] + 0.59 * rgb[i * 3 + 1] + 0.11 * rgb[i * 3 + 2];
const lumS = blur(lum, W, H, 1.2);
const forestRaw = new Float32Array(N);
for (let i = 0; i < N; i++) forestRaw[i] = mask[i] && !lakeMask[i] && lumS[i] < (alta[i] ? 62 : 52) && es[i] > 1080 && es[i] < 2360 ? 1 : 0;
const forestSoft = blur(forestRaw, W, H, 2.0);
const forestF = new Float32Array(N);
for (let i = 0; i < N; i++) forestF[i] = Math.min((forestSoft[i] - 0.52) * 6000, inside[i] - 600);
const forest = cut(forestF, 0.7, 40);
const forestCoreF = new Float32Array(N);
for (let i = 0; i < N; i++) forestCoreF[i] = Math.min((forestSoft[i] - 0.8) * 6000, inside[i] - 900);
const forestCore = cut(forestCoreF, 0.7, 30);

// ───────────────────────── rivers (priority-flood + D8 accumulation on the same smoothed relief) ─────────────────────────
const rivers = [];
{
  const filled = new Float32Array(N).fill(Infinity), done = new Uint8Array(N), dir = new Int32Array(N).fill(-1);
  const heap = []; // binary min-heap of [elev, idx]
  const push = (e, i) => { heap.push([e, i]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let p = 0; for (;;) { let c = 2 * p + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; p = c; } } return top; };
  const NB = [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (mask[i] && NB.some((d) => !mask[i + d])) { filled[i] = es[i]; done[i] = 1; push(es[i], i); } }
  const order = [];
  while (heap.length) {
    const [e, i] = pop(); order.push(i);
    for (const d of NB) { const j = i + d; if (!mask[j] || done[j]) continue; done[j] = 1; filled[j] = Math.max(es[j], e + 1e-3); dir[j] = i; push(filled[j], j); }
  }
  const acc = new Float32Array(N).fill(1);
  for (let q = order.length - 1; q >= 0; q--) { const i = order[q]; if (dir[i] >= 0) acc[dir[i]] += acc[i]; }
  const T = 3200, cls = (a) => (a < 12000 ? 0 : a < 60000 ? 1 : 2);
  const hasUp = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (acc[i] >= T && dir[i] >= 0) hasUp[dir[i]] = 1;
  const visited = new Uint8Array(N);
  const sources = []; for (let i = 0; i < N; i++) if (acc[i] >= T && !hasUp[i]) sources.push(i);
  sources.sort((a, b) => acc[b] - acc[a]);
  for (const s of sources) {
    let i = s, pts = [], c = cls(acc[i]);
    const flush = (w) => { if (pts.length >= 3) rivers.push({ w, p: enc(dp(pts, 0.6)) }); };
    while (i >= 0) {
      pts.push([(i % W) + 0.5, ((i / W) | 0) + 0.5]);
      if (visited[i]) break;
      visited[i] = 1;
      const c2 = cls(acc[i]);
      if (c2 !== c) { flush(c); pts = pts.slice(-2); c = c2; }
      i = dir[i];
    }
    flush(c);
  }
}

// ───────────────────────── the quilt of fields on the plain ─────────────────────────
const fields = [[], [], [], [], []]; // five papers: gold, straw, yellow-green, fresh green, deep green
{
  const gx = new Float32Array(N);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; gx[i] = Math.hypot(es[i + 1] - es[i - 1], es[i + W] - es[i - W]) / 2; }
  const slope = blur(gx, W, H, 1.5);
  const plain = (x, y) => { const xi = Math.round(x - 0.5), yi = Math.round(y - 0.5); if (xi < 1 || yi < 1 || xi >= W - 1 || yi >= H - 1) return false; const i = yi * W + xi; return mask[i] && maskSoft[i] > 0.97 && es[i] < 1500 && slope[i] < 11 && forestSoft[i] < 0.35 && !lakeMask[i]; };
  const rnd = rng(7), ang = (-25 * Math.PI) / 180, ca = Math.cos(ang), sa = Math.sin(ang), U = 11.5, V = 8.5;
  const node = new Map();
  const P = (u, v) => { const k = u * 4096 + v; if (!node.has(k)) { const ju = (rnd() - 0.5) * 6, jv = (rnd() - 0.5) * 4.4; const a = u * U + ju, b = v * V + jv; node.set(k, [W / 2 + a * ca - b * sa, H / 2 + a * sa + b * ca]); } return node.get(k); };
  const cells = [];
  const add = (q) => {
    const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
    if (!plain(cx, cy) || q.filter(([x, y]) => plain(x, y)).length < 4) return;
    const s = q.map(([x, y]) => { const dx = cx - x, dy = cy - y, l = Math.hypot(dx, dy) || 1; return [x + (dx / l) * 0.75, y + (dy / l) * 0.75]; });
    let r = 0, g = 0, b = 0; for (const [x, y] of [[cx, cy], ...s]) { const i = (Math.round(y - 0.5) * W + Math.round(x - 0.5)) * 3; r += rgb[i]; g += rgb[i + 1]; b += rgb[i + 2]; }
    cells.push({ s, score: (r - g) / 5 + 0.25 * ((0.3 * r + 0.59 * g + 0.11 * b) / 5), alta: alta[Math.round(cy - 0.5) * W + Math.round(cx - 0.5)] });
  };
  const mid = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  for (let u = -40; u < 40; u++) for (let v = -50; v < 50; v++) {
    const q = [P(u, v), P(u + 1, v), P(u + 1, v + 1), P(u, v + 1)];
    const r = rnd();
    if (r < 0.26) { const t = 0.4 + rnd() * 0.2, m1 = mid(q[0], q[3], t), m2 = mid(q[1], q[2], t); add([q[0], q[1], m2, m1]); add([m1, m2, q[2], q[3]]); }
    else if (r < 0.4) { const t = 0.4 + rnd() * 0.2, m1 = mid(q[0], q[1], t), m2 = mid(q[3], q[2], t); add([q[0], m1, m2, q[3]]); add([m1, q[1], q[2], m2]); }
    else add(q);
  }
  for (const side of [0, 1]) {
    const cs = cells.filter((c) => c.alta === side).sort((a, b) => b.score - a.score);
    cs.forEach((c, i) => { const t = i / cs.length + (rnd() - 0.5) * 0.16; const k = t < 0.2 ? 0 : t < 0.38 ? 1 : t < 0.62 ? 2 : t < 0.84 ? 3 : 4; fields[k].push(c.s.flat().map((v) => Math.round(v * 10))); });
  }
}

// ───────────────────────── villages ─────────────────────────
const placesSrc = JSON.parse(readFileSync(`${ROOT}/public/data/places.geojson`, 'utf8'));
const places = placesSrc.features.map((f) => {
  const [lng, lat] = f.geometry.coordinates, x = lngToPx(lng) - OX, y = latToPx(lat) - OY, p = f.properties;
  return { n: p.name, p: p.priority, a: Math.round(p.altitude ?? at(dem, x, y)), x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, k: sheetOf(x, y), t: p.kind === 'town' ? 1 : 0 };
}).filter((p) => at(Float32Array.from(mask), p.x, p.y) > 0).sort((a, b) => b.p - a.p || a.n.localeCompare(b.n, 'ca'));

// ───────────────────────── standing cut-outs: fir rows and animals ─────────────────────────
const rnd = rng(42);
const far = (x, y, list, d) => list.every((q) => (q[0] - x) ** 2 + (q[1] - y) ** 2 > d * d);
const placePts = places.map((p) => [p.x, p.y]);
const trees = [];
for (let tries = 0; tries < 60000 && trees.length < 96; tries++) {
  const x = 4 + rnd() * (W - 8), y = 4 + rnd() * (H - 8);
  if (at(forestSoft, x, y) < 0.8 || at(maskSoft, x, y) < 0.99 || !far(x, y, trees, 27) || !far(x, y, placePts, 7)) continue;
  trees.push([Math.round(x * 10) / 10, Math.round(y * 10) / 10, sheetOf(x, y), Math.floor(rnd() * 4)]);
}
const animals = [];
for (let tries = 0; tries < 60000 && animals.length < 14; tries++) {
  const x = 4 + rnd() * (W - 8), y = 4 + rnd() * (H - 8), e = at(es, x, y);
  if (at(forestSoft, x, y) > 0.1 || at(maskSoft, x, y) < 0.99 || e > 2250 || at(lakeSoft, x, y) > 0.05) continue;
  if (!far(x, y, animals, 62) || !far(x, y, placePts, 9) || !far(x, y, trees, 9)) continue;
  const flatEnough = Math.abs(at(es, x + 2, y) - at(es, x - 2, y)) + Math.abs(at(es, x, y + 2) - at(es, x, y - 2)) < 70;
  if (!flatEnough) continue;
  animals.push([Math.round(x * 10) / 10, Math.round(y * 10) / 10, sheetOf(x, y), e < 1400 ? 0 : 1]); // 0 cows on the plain, 1 sheep up high
}

// broad-leaved trees along the plain, and confetti flowers on the open meadows
const groves = [];
for (let tries = 0; tries < 60000 && groves.length < 34; tries++) {
  const x = 4 + rnd() * (W - 8), y = 4 + rnd() * (H - 8), e = at(es, x, y);
  if (e > 1320 || at(forestSoft, x, y) > 0.15 || at(maskSoft, x, y) < 0.99) continue;
  if (!far(x, y, groves, 24) || !far(x, y, placePts, 7) || !far(x, y, animals, 10)) continue;
  groves.push([Math.round(x * 10) / 10, Math.round(y * 10) / 10, sheetOf(x, y), Math.floor(rnd() * 100)]);
}
const flowers = [];
for (let tries = 0; tries < 90000 && flowers.length < 520; tries++) {
  const x = 3 + rnd() * (W - 6), y = 3 + rnd() * (H - 6), e = at(es, x, y);
  if (e > 2380 || at(forestSoft, x, y) > 0.12 || at(maskSoft, x, y) < 0.99 || at(lakeSoft, x, y) > 0.05) continue;
  if (!far(x, y, placePts, 3)) continue;
  flowers.push([Math.round(x * 10) / 10, Math.round(y * 10) / 10, sheetOf(x, y), Math.floor(rnd() * 3)]);
}

// ───────────────────────── write ─────────────────────────
const data = {
  w: W, h: H, margin: MATM, levels: LEVELS, mat: mat.map(enc),
  sheets: sheets.map((rs) => rs.map(enc)),
  forest: forest.map(enc), forestCore: forestCore.map(enc), lakes: lakes.map(enc), rivers, fields, places, trees, animals, groves, flowers,
};
mkdirSync(`${OUT}/data`, { recursive: true });
const json = JSON.stringify(data);
writeFileSync(`${OUT}/data/valley.json`, json);
const count = (rs) => rs.reduce((a, r) => a + r.length, 0);
console.log(`grid ${W}×${H}, origin ${OX},${OY}`);
sheets.forEach((rs, k) => console.log(`sheet ${k} (${k ? LEVELS[k - 1] : 'base'}): ${rs.length} rings, ${count(rs)} pts`));
console.log(`forest ${forest.length} rings ${count(forest)} pts · lakes ${lakes.length} · rivers ${rivers.length} · fields ${fields.map((f) => f.length)} · places ${places.length} · trees ${trees.length} · animals ${animals.length}`);
console.log(`valley.json ${(json.length / 1024).toFixed(0)} KB`);

// ───────────────────────── paper grain (tileable) ─────────────────────────
{
  const S = 192, r2 = rng(99), n0 = new Float32Array(S * S), n1 = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) { n0[i] = r2() - 0.5; n1[i] = r2() - 0.5; }
  const wrapBlur = (src, sigma) => { // wrap-around blur keeps the tile seamless
    const r = Math.ceil(sigma * 3), k = []; let s = 0; for (let i = -r; i <= r; i++) { k.push(Math.exp(-(i * i) / (2 * sigma * sigma))); s += k[k.length - 1]; }
    const t = new Float32Array(S * S), o = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let a = 0; for (let i = -r; i <= r; i++) a += src[y * S + ((x + i + S) % S)] * k[i + r]; t[y * S + x] = a / s; }
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let a = 0; for (let i = -r; i <= r; i++) a += t[((y + i + S) % S) * S + x] * k[i + r]; o[y * S + x] = a / s; }
    return o;
  };
  const fine = wrapBlur(n0, 0.6), coarse = wrapBlur(n1, 3.2), fib = new Float32Array(S * S);
  for (let f = 0; f < 420; f++) { // short paper fibres
    let x = r2() * S, y = r2() * S; const a = r2() * Math.PI * 2, len = 4 + r2() * 12, v = (r2() - 0.4) * 0.5; let dx = Math.cos(a), dy = Math.sin(a);
    for (let t = 0; t < len; t++) { fib[(((y | 0) + S) % S) * S + (((x | 0) + S) % S)] += v; x += dx; y += dy; const b = (r2() - 0.5) * 0.5; [dx, dy] = [dx * Math.cos(b) - dy * Math.sin(b), dx * Math.sin(b) + dy * Math.cos(b)]; }
  }
  const fibS = wrapBlur(fib, 0.5), px = new Uint8ClampedArray(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    const v = fine[i] * 2.6 + coarse[i] * 2.6 + fibS[i] * 1.1; // roughly −1…1
    const a = Math.min(1, Math.abs(v)) * (v > 0 ? 50 : 40);
    px[i * 4] = v > 0 ? 255 : 42; px[i * 4 + 1] = v > 0 ? 252 : 40; px[i * 4 + 2] = v > 0 ? 240 : 92; px[i * 4 + 3] = Math.round(a / 4) * 4;
  }
  await writePng(`${OUT}/data/grain.png`, S, S, px);
}

// ───────────────────────── debug preview ─────────────────────────
if (debugDir) {
  const Z = 2, cv = createCanvas(W * Z, H * Z), c = cv.getContext('2d');
  c.fillStyle = '#9cc8f0'; c.fillRect(0, 0, W * Z, H * Z); c.scale(Z, Z);
  const cols = ['#9ccb5c', '#b4d66a', '#c3dc74', '#b0d468', '#98c95e', '#7dbb59', '#5fae5a', '#4a9a58', '#3f8a5a', '#5b9a66', '#9dbf7c', '#b9b3cf', '#cfc9e0', '#ffffff'];
  const path = (rs) => { c.beginPath(); for (const r of rs) { r.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); } };
  sheets.forEach((rs, k) => { path(rs); c.fillStyle = cols[k]; c.fill('evenodd'); c.strokeStyle = 'rgba(30,40,90,.35)'; c.lineWidth = 0.4; c.stroke(); });
  path(forest); c.fillStyle = 'rgba(31,85,70,.8)'; c.fill('evenodd');
  const fc = ['#ecd06a', '#f3e19a', '#b8d66a', '#7fbf58', '#5fae5a'];
  fields.forEach((qs, k) => { c.fillStyle = fc[k]; for (const q of qs) { c.beginPath(); for (let i = 0; i < 8; i += 2) c.lineTo(q[i] / 10, q[i + 1] / 10); c.closePath(); c.fill(); } });
  path(lakes); c.fillStyle = '#3f8fe0'; c.fill('evenodd');
  for (const r of rivers) { let x = 0, y = 0; c.beginPath(); for (let i = 0; i < r.p.length; i += 2) { x += r.p[i]; y += r.p[i + 1]; i ? c.lineTo(x / 10, y / 10) : c.moveTo(x / 10, y / 10); } c.strokeStyle = '#3f8fe0'; c.lineWidth = [1.2, 2, 3][r.w]; c.stroke(); }
  for (const p of places) { c.fillStyle = '#c0392b'; c.fillRect(p.x - p.p * 0.6, p.y - p.p * 0.6, p.p * 1.2, p.p * 1.2); }
  for (const t of trees) { c.fillStyle = '#0b3'; c.fillRect(t[0] - 1, t[1] - 1, 2, 2); }
  for (const t of animals) { c.fillStyle = t[3] ? '#fff' : '#630'; c.fillRect(t[0] - 1.5, t[1] - 1.5, 3, 3); }
  writeFileSync(`${debugDir}/preview.png`, cv.toBuffer('image/png'));
}
