// Vector cartography derived from the DEM: rivers (flow accumulation), lakes, summits,
// drove roads & paths (least-cost over the DEM). Output: public/propostes/alpina/data/vec.json
// All coordinates in z11 pixel units of the 1280x1024 grid (tile 1032,755 origin).
import { W, H, loadDEM, lonToX, latToY, fs, loadImage, createCanvas } from './common.mjs';
const N = W * H;
const dem = await loadDEM('dem'), ins = await loadDEM('inset');
const PX = 156543.03 / 2048 * Math.cos(42.45 * Math.PI / 180); // metres per cell
const r1 = (v) => Math.round(v * 10) / 10;
// ---------- priority-flood fill + D8 ----------
class Heap { constructor() { this.k = []; this.v = []; } push(k, v) { const a = this.k, b = this.v; let i = a.length; a.push(k); b.push(v); while (i > 0) { const p = (i - 1) >> 1; if (a[p] <= k) break; a[i] = a[p]; b[i] = b[p]; i = p; } a[i] = k; b[i] = v; } pop() { const a = this.k, b = this.v, top = b[0], lk = a.pop(), lv = b.pop(); const n = a.length; if (n) { let i = 0; while (true) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && a[c + 1] < a[c]) c++; if (a[c] >= lk) break; a[i] = a[c]; b[i] = b[c]; i = c; } a[i] = lk; b[i] = lv; } return top; } get size() { return this.k.length; } topKey() { return this.k[0]; } }
const fill = new Float32Array(N), done = new Uint8Array(N), dir = new Int32Array(N).fill(-1);
const hp = new Heap();
const D8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
for (let i = 0; i < N; i++) { const x = i % W, y = (i / W) | 0; if (dem[i] < 5 || x === 0 || y === 0 || x === W - 1 || y === H - 1) { fill[i] = dem[i]; done[i] = 1; hp.push(dem[i], i); } }
// process: flood inward; flow direction points to the cell we came from
while (hp.size) { const i = hp.pop(); const x = i % W, y = (i / W) | 0; for (const [dx, dy] of D8) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const j = ny * W + nx; if (done[j]) continue; done[j] = 1; fill[j] = Math.max(dem[j], fill[i] + 1e-3); dir[j] = i; hp.push(fill[j], j); } }
// accumulation: sort by fill descending
const order = new Int32Array(N); for (let i = 0; i < N; i++) order[i] = i; order.sort((a, b) => fill[b] - fill[a]);
const acc = new Float32Array(N).fill(1);
for (const i of order) if (dir[i] >= 0) acc[dir[i]] += acc[i];
// ---------- river polylines ----------
const T = 90; // min cells (~0.3 km2)
const inside = (i) => ins[i] > 1;
const isStream = (i) => acc[i] >= T && inside(i);
const hasUp = new Uint8Array(N); for (let i = 0; i < N; i++) if (isStream(i) && dir[i] >= 0 && isStream(dir[i])) hasUp[dir[i]] = 1;
const used = new Uint8Array(N); const rivers = [];
// start from sources, sorted by largest final accumulation so main stems are traced first? trace each source to junction
const sources = []; for (let i = 0; i < N; i++) if (isStream(i) && !hasUp[i]) sources.push(i);
// trace main stems first: process cells in descending acc order, each segment goes downstream until it hits a used cell
const cand = []; for (let i = 0; i < N; i++) if (isStream(i)) cand.push(i); cand.sort((a, b) => acc[a] - acc[b]);
// Approach: from each source go downstream; stop after joining a used cell (include the junction point)
sources.sort((a, b) => 0);
// To make long main stems: order sources by the max acc reached downstream? Simpler: for each source trace path; mark.
// Use "Strahler-free" longest-path: compute for each cell the upstream longest length; segment continues up along the child with largest acc.
const kids = new Map(); for (let i = 0; i < N; i++) if (isStream(i) && dir[i] >= 0 && isStream(dir[i])) { const d = dir[i]; if (!kids.has(d)) kids.set(d, []); kids.get(d).push(i); }
// outlets: stream cells whose downstream isn't a stream
const outlets = []; for (let i = 0; i < N; i++) if (isStream(i) && !(dir[i] >= 0 && isStream(dir[i]))) outlets.push(i);
const stack = outlets.map((o) => [o, -1]);
while (stack.length) {
  const [start, junction] = stack.pop();
  const pts = []; if (junction >= 0) pts.push(junction);
  let c = start;
  while (true) { pts.push(c); const k = kids.get(c); if (!k || !k.length) break; k.sort((a, b) => acc[b] - acc[a]); for (let m = 1; m < k.length; m++) stack.push([k[m], c]); c = k[0]; }
  // pts go downstream->upstream; reverse to upstream->downstream
  pts.reverse();
  if (pts.length < 3) continue;
  const line = []; for (const i of pts) line.push(r1(i % W + 0.5), r1(((i / W) | 0) + 0.5), Math.round(acc[i]));
  rivers.push(line);
}
console.log('rivers', rivers.length, 'outlets', outlets.length);
// ---------- lakes from land.webp water channel ----------
const landImg = await loadImage('public/propostes/alpina/data/land.webp'); const lc = createCanvas(W * 2, H * 2); lc.getContext('2d').drawImage(landImg, 0, 0); const ld = lc.getContext('2d').getImageData(0, 0, W * 2, H * 2).data;
const W2 = W * 2, H2 = H * 2, lab = new Int32Array(W2 * H2).fill(-1); const lakes = [];
for (let i = 0; i < W2 * H2; i++) if (ld[i * 4 + 2] >= 100 && lab[i] < 0) { const st = [i]; lab[i] = i; let n = 0, sx = 0, sy = 0; while (st.length) { const j = st.pop(); n++; sx += j % W2; sy += (j / W2) | 0; for (const k of [j - 1, j + 1, j - W2, j + W2]) if (k >= 0 && k < W2 * H2 && ld[k * 4 + 2] >= 100 && lab[k] < 0) { lab[k] = i; st.push(k); } } lakes.push({ x: sx / n / 2, y: sy / n / 2, area: n / 4 }); }
lakes.sort((a, b) => b.area - a.area); console.log('lakes', lakes.slice(0, 12).map((l) => [r1(l.x), r1(l.y), r1(l.area)]));
// ---------- summits ----------
const ll = (lon, lat) => [lonToX(lon), latToY(lat)];
const elev = (x, y) => dem[Math.round(y) * W + Math.round(x)];
const named = [
  ['Puig Carlit', 2921, 1.9339, 42.5726, 1], ['Puigmal', 2910, 2.1167, 42.3833, 1], ['Puigpedrós', 2915, 1.7623, 42.4875, 1],
  ['Tossa Plana de Lles', 2916, 1.6694, 42.4836, 1], ['Tosa d\'Alp', 2531, 1.8833, 42.3214, 1], ['Vulturó', 2648, 1.6589, 42.2833, 2],
  ['Comabona', 2548, 1.7300, 42.2917, 2], ['Penyes Altes de Moixeró', 2276, 1.7811, 42.3006, 2], ['Cambra d\'Ase', 2750, 2.1236, 42.4642, 2],
  ['Pic Peric', 2810, 2.0369, 42.6119, 2], ['Puig de Bastiments', 2881, 2.1700, 42.4108, 3],
];
const peaks = [];
for (const [name, alt, lon, lat, pr] of named) {
  const [cx, cy] = ll(lon, lat); let best = -1, bx = 0, by = 0;
  for (let y = Math.round(cy) - 22; y <= cy + 22; y++) for (let x = Math.round(cx) - 22; x <= cx + 22; x++) { if ((x - cx) ** 2 + (y - cy) ** 2 > 22 * 22) continue; const i = y * W + x; if (!(ins[i] > 1)) continue; if (dem[i] > best) { best = dem[i]; bx = x; by = y; } }
  if (best < 0) { console.log('peak outside', name); continue; }
  console.log(name, alt, Math.round(best), 'moved', r1(Math.hypot(bx - cx, by - cy)));
  if (best < alt - 350) { console.log('  skip (low)'); continue; }
  peaks.push({ name, alt, x: bx + 0.5, y: by + 0.5, pr });
}
const spots = [];
for (let y = 14; y < H - 14; y++) for (let x = 14; x < W - 14; x++) {
  const i = y * W + x, e = dem[i]; if (!(ins[i] > 1) || e < 1500) continue; let ok = true;
  for (let dy = -10; dy <= 10 && ok; dy++) for (let dx = -10; dx <= 10; dx++) { if (dx * dx + dy * dy > 100) continue; if (dem[i + dy * W + dx] > e) { ok = false; break; } }
  if (!ok) continue; let ring = 0, n = 0; for (let a = 0; a < 24; a++) { const xx = Math.round(x + 12 * Math.cos(a / 24 * 6.283)), yy = Math.round(y + 12 * Math.sin(a / 24 * 6.283)); ring += dem[yy * W + xx]; n++; }
  const prom = e - ring / n; if (prom < 110) continue;
  if (peaks.some((p) => Math.hypot(p.x - x, p.y - y) < 14)) continue;
  spots.push({ x: x + 0.5, y: y + 0.5, alt: Math.round(e), prom: Math.round(prom) });
}
spots.sort((a, b) => b.prom - a.prom); const spotsKeep = spots.slice(0, 70); console.log('spots', spots.length);
// ---------- villages & least-cost paths ----------
const places = JSON.parse(fs.readFileSync('public/data/places.geojson', 'utf8')).features;
const vil = places.filter((f) => f.properties.priority >= 2 || f.properties.kind === 'village').map((f) => { const [x, y] = ll(...f.geometry.coordinates); return { name: f.properties.name, x, y, pr: f.properties.priority }; }).filter((v) => v.x > 0 && v.y > 0 && v.x < W && v.y < H);
const forestAt = (x, y) => ld[((Math.round(y * 2)) * W2 + Math.round(x * 2)) * 4] / 255;
function slopeAt(i) { const x = i % W, y = (i / W) | 0; if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return 9; return Math.hypot(dem[i + 1] - dem[i - 1], dem[i + W] - dem[i - W]) / (2 * PX); }
const SL = new Float32Array(N); for (let i = 0; i < N; i++) SL[i] = slopeAt(i);
const distG = new Float32Array(N), prev = new Int32Array(N), stamp = new Int32Array(N); let curStamp = 0;
class FHeap { constructor(n) { this.k = new Float64Array(n); this.v = new Int32Array(n); this.n = 0; } clear() { this.n = 0; }
  push(k, v) { if (this.n >= this.k.length) { const nk = new Float64Array(this.k.length * 2); nk.set(this.k); this.k = nk; const nv = new Int32Array(this.v.length * 2); nv.set(this.v); this.v = nv; } const a = this.k, b = this.v; let i = this.n++; while (i > 0) { const p = (i - 1) >> 1; if (a[p] <= k) break; a[i] = a[p]; b[i] = b[p]; i = p; } a[i] = k; b[i] = v; }
  pop() { const a = this.k, b = this.v, top = b[0]; const n = --this.n; const lk = a[n], lv = b[n]; let i = 0; while (true) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && a[c + 1] < a[c]) c++; if (a[c] >= lk) break; a[i] = a[c]; b[i] = b[c]; i = c; } a[i] = lk; b[i] = lv; return top; } }
const FH = new FHeap(1 << 20);
const valid = (j) => dem[j] > 5;
function dijkstra(src, targets) {
  curStamp++; const h = FH; h.clear(); const s = Math.round(src[1]) * W + Math.round(src[0]); distG[s] = 0; prev[s] = -1; stamp[s] = curStamp; h.push(0, s);
  let bx0 = src[0], bx1 = src[0], by0 = src[1], by1 = src[1]; for (const t of targets) { bx0 = Math.min(bx0, t[0]); bx1 = Math.max(bx1, t[0]); by0 = Math.min(by0, t[1]); by1 = Math.max(by1, t[1]); }
  const m = 40; bx0 -= m; by0 -= m; bx1 += m; by1 += m;
  const tset = new Map(targets.map((t, k) => [Math.round(t[1]) * W + Math.round(t[0]), k])); const found = new Map();
  while (h.n) { const i = h.pop(); const d = distG[i]; if (tset.has(i) && !found.has(tset.get(i))) { found.set(tset.get(i), i); if (found.size === tset.size) break; }
    const x = i % W, y = (i / W) | 0;
    for (const [dx, dy] of D8) { const nx = x + dx, ny = y + dy; if (nx < bx0 || ny < by0 || nx > bx1 || ny > by1 || nx < 1 || ny < 1 || nx >= W - 1 || ny >= H - 1) continue; const j = ny * W + nx; if (!valid(j)) continue;
      const len = dx && dy ? 1.414 : 1; const dz = (dem[j] - dem[i]) / (PX * len); const g = Math.abs(dz);
      const c = len * (1 + 14 * g * g + (g > 0.45 ? 40 * (g - 0.45) : 0) + (acc[j] > 3000 ? 3 : 0) + 0.3 * forestAt(nx, ny));
      const nd = d + c; if (stamp[j] !== curStamp || nd < distG[j]) { stamp[j] = curStamp; distG[j] = nd; prev[j] = i; h.push(nd, j); } } }
  const res = []; for (const [k, i] of found) { const p = []; let c = i; while (c >= 0) { p.push(c); c = prev[c]; } p.reverse(); res[k] = p; } return res;
}
function polyOf(p) { const o = []; for (const i of p) o.push(i % W + 0.5, ((i / W) | 0) + 0.5); // chaikin x2 + simplify
  let a = o; for (let it = 0; it < 2; it++) { const b = [a[0], a[1]]; for (let k = 0; k < a.length - 2; k += 2) { b.push(0.75 * a[k] + 0.25 * a[k + 2], 0.75 * a[k + 1] + 0.25 * a[k + 3], 0.25 * a[k] + 0.75 * a[k + 2], 0.25 * a[k + 1] + 0.75 * a[k + 3]); } b.push(a[a.length - 2], a[a.length - 1]); a = b; }
  const s = [a[0], a[1]]; for (let k = 2; k < a.length - 2; k += 2) { const lx = s[s.length - 2], ly = s[s.length - 1]; if (Math.hypot(a[k] - lx, a[k + 1] - ly) > 1.2) s.push(a[k], a[k + 1]); } s.push(a[a.length - 2], a[a.length - 1]); return s.map(r1); }
const main = vil.filter((v) => v.pr >= 2);
// relative neighbourhood graph among villages, max 160 px
const edges = [];
for (let a = 0; a < main.length; a++) for (let b = a + 1; b < main.length; b++) { const dab = Math.hypot(main[a].x - main[b].x, main[a].y - main[b].y); if (dab > 150) continue; let ok = true; for (let c = 0; c < main.length && ok; c++) { if (c === a || c === b) continue; if (Math.max(Math.hypot(main[a].x - main[c].x, main[a].y - main[c].y), Math.hypot(main[b].x - main[c].x, main[b].y - main[c].y)) < dab) ok = false; } if (ok) edges.push([a, b]); }
console.log('village edges', edges.length);
const roads = [];
for (let a = 0; a < main.length; a++) { const tg = edges.filter((e) => e[0] === a).map((e) => main[e[1]]); if (!tg.length) continue; const res = dijkstra([main[a].x, main[a].y], tg.map((t) => [t.x, t.y])); for (const p of res) if (p && p.length > 2) roads.push(polyOf(p)); }
// mountain paths: village -> destination
const dest = [
  ['Meranges', 1.7861, 42.4697], ['Lles de Cerdanya', 1.6531, 42.4442], ['Martinet', 1.7050, 42.3010], ['Bellver de Cerdanya', 1.7600, 42.3260],
  ['Alp', 1.8833, 42.3214], ['Font-romeu', 2.0056, 42.5600], ['Porta', 1.9150, 42.5740], ['Er', 2.1167, 42.3833], ['Eina', 2.1236, 42.4400],
  ['Meranges', 1.7978, 42.4889], ['Prats', 1.8100, 42.3150], ['Das', 1.8600, 42.3300], ['Guils de Cerdanya', 1.8650, 42.4950], ['Dorres', 1.9339, 42.5500],
  ['Vallcebollera', 2.0500, 42.4000], ['Lles de Cerdanya', 1.6694, 42.4836], ['Riu de Cerdanya', 1.8300, 42.3150], ['Planès', 2.1300, 42.4700], ['Portè', 1.8700, 42.5800],
];
const paths = [];
for (const [vn, lon, lat] of dest) { const v = vil.find((q) => q.name === vn); if (!v) { console.log('no village', vn); continue; } let [tx, ty] = ll(lon, lat); tx = Math.round(tx); ty = Math.round(ty); if (!(dem[ty * W + tx] > 5)) { console.log('dest outside', vn, lon, lat); continue; } const res = dijkstra([v.x, v.y], [[tx, ty]]); if (res[0]) paths.push(polyOf(res[0])); }
// ---------- outline (territory) from municipalities, as rings in grid units ----------
const muni = JSON.parse(fs.readFileSync('public/data/municipalities.geojson', 'utf8'));
// union via raster -> marching squares would be heavy; instead export inset mask contour at runtime. Here: country border (alta/baixa) edges for the dotted frontier.
const segs = new Map(); const key = (a, b) => a[0].toFixed(6) + ',' + a[1].toFixed(6) + '|' + b[0].toFixed(6) + ',' + b[1].toFixed(6);
for (const f of muni.features) { const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates; for (const p of polys) for (const ring of p) for (let k = 0; k < ring.length - 1; k++) { const a = ring[k], b = ring[k + 1]; const kk = key(a, b) < key(b, a) ? key(a, b) : key(b, a); const e = segs.get(kk) || { a, b, s: new Set() }; e.s.add(f.properties.sector); e.n = (e.n || 0) + 1; segs.set(kk, e); } }
const outer = [], frontier = []; for (const e of segs.values()) { const seg = [r1(lonToX(e.a[0])), r1(latToY(e.a[1])), r1(lonToX(e.b[0])), r1(latToY(e.b[1]))]; if (e.n === 1) outer.push(seg); else if (e.s.size === 2) frontier.push(seg); }
function chain(segsArr) { const m = new Map(); const k = (x, y) => x + ',' + y; for (const s of segsArr) { for (const [p, q] of [[[s[0], s[1]], [s[2], s[3]]], [[s[2], s[3]], [s[0], s[1]]]]) { const kk = k(...p); if (!m.has(kk)) m.set(kk, []); m.get(kk).push(q); } } const used = new Set(); const lines = []; const ek = (p, q) => k(...p) + '>' + k(...q);
  for (const s of segsArr) { const p0 = [s[0], s[1]], q0 = [s[2], s[3]]; if (used.has(ek(p0, q0))) continue; used.add(ek(p0, q0)); used.add(ek(q0, p0)); const line = [p0, q0];
    for (const dirn of [1, 0]) { while (true) { const end = dirn ? line[line.length - 1] : line[0]; const prevp = dirn ? line[line.length - 2] : line[1]; const nb = (m.get(k(...end)) || []).find((q) => !used.has(ek(end, q))); if (!nb) break; used.add(ek(end, nb)); used.add(ek(nb, end)); dirn ? line.push(nb) : line.unshift(nb); } }
    const flat = []; let last = null; for (const p of line) { if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.6) { flat.push(p[0], p[1]); last = p; } } lines.push(flat); } return lines; }
// raster-derived outline and frontier (z12), via marching squares
function iso(G, w, h, L, keep) {
  const n1 = new Map(), n2 = new Map(); const link = (a, b) => { if (n1.has(a)) n2.set(a, b); else n1.set(a, b); if (n1.has(b)) n2.set(b, a); else n1.set(b, a); };
  for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) { const p = j * w + i; const a = G[p], b = G[p + 1], c = G[p + w + 1], d = G[p + w];
    const code = (a >= L) | ((b >= L) << 1) | ((c >= L) << 2) | ((d >= L) << 3); if (code === 0 || code === 15) continue; if (keep && !keep(i, j)) continue;
    const top = 2 * p, left = 2 * p + 1, bot = 2 * (p + w), right = 2 * (p + 1) + 1;
    switch (code) { case 1: case 14: link(top, left); break; case 2: case 13: link(top, right); break; case 3: case 12: link(left, right); break; case 4: case 11: link(right, bot); break; case 6: case 9: link(top, bot); break; case 7: case 8: link(left, bot); break; case 5: case 10: link(top, left); link(right, bot); break; } }
  const pos = (e) => { const p = e >> 1, i = p % w, j = (p / w) | 0; if (e & 1) { const t = (L - G[p]) / (G[p + w] - G[p]); return [i, j + t]; } const t = (L - G[p]) / (G[p + 1] - G[p]); return [i + t, j]; };
  const used = new Set(), lines = [];
  const walk = (st) => { const line = []; let prev = -1, cur = st; while (true) { used.add(cur); line.push(pos(cur)); const a = n1.get(cur), b = n2.get(cur); const nx = a !== prev ? a : b; if (nx === undefined) break; if (used.has(nx)) { if (nx === st) line.push(line[0]); break; } prev = cur; cur = nx; } return line; };
  for (const e of n1.keys()) if (!n2.has(e) && !used.has(e)) lines.push(walk(e));
  for (const e of n1.keys()) if (!used.has(e)) lines.push(walk(e));
  return lines;
}
function simplify(pts, tol) { if (pts.length < 3) return pts; let dmax = 0, idx = 0; const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1]; const L = Math.hypot(bx - ax, by - ay) || 1e-9;
  for (let i = 1; i < pts.length - 1; i++) { const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L; if (d > dmax) { dmax = d; idx = i; } }
  if (dmax > tol) return simplify(pts.slice(0, idx + 1), tol).slice(0, -1).concat(simplify(pts.slice(idx), tol)); return [pts[0], pts[pts.length - 1]]; }
const terr2 = new Float32Array(W2 * H2), alta2 = new Float32Array(W2 * H2);
{ const tc = createCanvas(W2, H2), tg = tc.getContext('2d'), ac = createCanvas(W2, H2), ag = ac.getContext('2d'); tg.fillStyle = ag.fillStyle = '#fff';
  for (const f of muni.features) { const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates; for (const g of f.properties.sector === 'alta' ? [tg, ag] : [tg]) { g.beginPath(); for (const p of polys) for (const ring of p) { ring.forEach(([lo, la], k) => { const x = lonToX(lo, 12), y = latToY(la, 12); k ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); } g.fill('evenodd'); } }
  const td = tg.getImageData(0, 0, W2, H2).data, ad = ag.getImageData(0, 0, W2, H2).data; for (let i = 0; i < W2 * H2; i++) { terr2[i] = td[i * 4] / 255; alta2[i] = ad[i * 4] / 255; } }
// close tiny gaps between municipalities: 3x3 box blur of territory before contouring
const tb = new Float32Array(W2 * H2); for (let j = 1; j < H2 - 1; j++) for (let i = 1; i < W2 - 1; i++) { let s2 = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s2 += terr2[(j + dy) * W2 + i + dx]; tb[j * W2 + i] = s2 / 9; }
const toWorld = (line) => { const m = line.length >> 1; const sp = simplify(line.slice(0, m + 1), 0.45).slice(0, -1).concat(simplify(line.slice(m), 0.45)); const o = []; for (const [x, y] of sp) o.push(r1((x + 0.5) / 2), r1((y + 0.5) / 2)); return o; };
const outline = iso(tb, W2, H2, 0.35).filter((l) => l.length > 30).map(toWorld);
const deep = (i, j) => { for (let dy = -3; dy <= 3; dy += 3) for (let dx = -3; dx <= 3; dx += 3) { const x = i + dx, y = j + dy; if (x < 0 || y < 0 || x >= W2 || y >= H2 || terr2[y * W2 + x] < 0.5) return false; } return true; };
const front = iso(alta2, W2, H2, 0.5, deep).filter((l) => l.length > 6).map(toWorld);

console.log('outline lines', outline.length, outline.map((l) => l.length / 2), 'frontier', front.length);
const villages = places.map((f) => { const [x, y] = ll(...f.geometry.coordinates); const p = f.properties; const e = dem[Math.round(y) * W + Math.round(x)]; return { name: p.name, kind: p.kind, pr: p.priority, x: r1(x), y: r1(y), alt: p.altitude ?? Math.round(e / 5) * 5, altSrc: p.altitude ? 1 : 0, muni: p.municipality, desc: p.description }; });
const out = { grid: [W, H], rivers, lakes: lakes.filter((l) => l.area > 1.5).map((l) => ({ x: r1(l.x), y: r1(l.y), area: r1(l.area) })), peaks, spots: spotsKeep, roads, paths, outline, frontier: front, villages };
fs.writeFileSync('public/propostes/alpina/data/vec.json', JSON.stringify(out));
console.log('bytes', JSON.stringify(out).length, 'roads', roads.length, 'paths', paths.length);
