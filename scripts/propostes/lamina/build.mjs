// «Làmina d'escola» — offline preprocessing.
// Reads the z11 DEM, derives rivers (D8 flow accumulation), and extracts three real
// topographic cross-sections (front profile + parallel rows behind for the oblique block view).
// Output: public/propostes/lamina/data.json
// Run from the repo root: node scripts/propostes/lamina/build.mjs
import fs from 'node:fs';
import { loadGrid, toPx, toLngLat, sample, W, H, distM, mPerPx } from './dem.mjs';

const root = process.cwd();
const dem = await loadGrid(root, 'dem');
const ins = await loadGrid(root, 'inset');
const inside = new Uint8Array(W * H);
for (let i = 0; i < W * H; i++) inside[i] = ins[i] > 1 ? 1 : 0;

// ---------- fill outside (0 m) by harmonic relaxation so far rows fade smoothly ----------
const filled = Float32Array.from(dem);
const valid = new Uint8Array(W * H);
for (let i = 0; i < W * H; i++) valid[i] = dem[i] > 1 ? 1 : 0;
{
  // coarse-to-fine: start with mean of valid, then Jacobi iterations on a pyramid
  let mean = 0, n = 0; for (let i = 0; i < W * H; i++) if (valid[i]) { mean += dem[i]; n++; }
  mean /= n;
  for (let i = 0; i < W * H; i++) if (!valid[i]) filled[i] = mean;
  const levels = [16, 8, 4, 2, 1];
  for (const s of levels) {
    for (let it = 0; it < 60; it++) {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x; if (valid[i]) continue;
        const xa = Math.max(0, x - s), xb = Math.min(W - 1, x + s), ya = Math.max(0, y - s), yb = Math.min(H - 1, y + s);
        // relax towards neighbours, with a gentle pull to a mid-mountain level (so the far land subsides)
        filled[i] = 0.995 * 0.25 * (filled[y * W + xa] + filled[y * W + xb] + filled[ya * W + x] + filled[yb * W + x]) + 0.005 * 1700;
      }
    }
  }
}

// ---------- rivers: priority-flood + D8 accumulation (inside the territory only) ----------
const N = W * H;
const fz = Float64Array.from(dem);
const done = new Uint8Array(N);
const recv = new Int32Array(N).fill(-1);
{
  // binary heap on fz
  const heap = []; const push = (i) => { heap.push(i); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (fz[heap[p]] <= fz[heap[k]]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && fz[heap[l]] < fz[heap[m]]) m = l; if (r < heap.length && fz[heap[r]] < fz[heap[m]]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  // seeds: valid cells adjacent to invalid ones (the outline) — water leaves the valley there
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (!valid[i]) { done[i] = 1; continue; }
    let edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
    if (!edge) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!valid[i + dy * W + dx]) edge = true;
    if (edge) { done[i] = 1; push(i); }
  }
  const D = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  while (heap.length) {
    const i = pop(); const x = i % W, y = (i / W) | 0;
    for (const [dx, dy] of D) {
      const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const j = yy * W + xx; if (done[j]) continue;
      done[j] = 1; if (fz[j] <= fz[i]) fz[j] = fz[i] + 1e-3; recv[j] = i; push(j);
    }
  }
}
const acc = new Float32Array(N);
{
  const order = []; for (let i = 0; i < N; i++) if (valid[i]) order.push(i);
  order.sort((a, b) => fz[b] - fz[a]);
  for (const i of order) { acc[i] += 1; if (recv[i] >= 0) acc[recv[i]] += acc[i]; }
}
// river polylines (grid px), threshold in cells
const THR = 900;
const isRiv = (i) => valid[i] && acc[i] >= THR;
const hasUp = new Uint8Array(N);
for (let i = 0; i < N; i++) if (isRiv(i) && recv[i] >= 0 && isRiv(recv[i])) hasUp[recv[i]] = 1;
const visited = new Uint8Array(N);
const rivers = [];
for (let i = 0; i < N; i++) {
  if (!isRiv(i) || hasUp[i]) continue;
  const line = []; let k = i;
  while (k >= 0 && isRiv(k)) {
    line.push([k % W, (k / W) | 0, Math.round(acc[k])]);
    if (visited[k]) break; visited[k] = 1; k = recv[k];
  }
  if (line.length > 3) rivers.push(line);
}
// smooth + simplify polylines, keep acc for width
function smoothLine(l) {
  const o = l.map((p) => p.slice());
  for (let it = 0; it < 3; it++) for (let i = 1; i < o.length - 1; i++) { o[i][0] = (l[i - 1][0] + 2 * l[i][0] + l[i + 1][0]) / 4; o[i][1] = (l[i - 1][1] + 2 * l[i][1] + l[i + 1][1]) / 4; }
  return o.filter((_, i) => i % 2 === 0 || i === o.length - 1).map((p) => [+p[0].toFixed(1), +p[1].toFixed(1), p[2]]);
}
const riversOut = rivers.map(smoothLine);
console.log('rivers', riversOut.length, 'max acc', acc.reduce((a,b)=>Math.max(a,b),0));

// ---------- summits (DEM local maxima near known names) ----------
const knownPeaks = [
  { name: 'Carlit', alt: 2921, at: [1.9315, 42.5708] },
  { name: 'Puigmal', alt: 2910, at: [2.1169, 42.3834] },
  { name: "Tosa d'Alp", alt: 2531, at: [1.8931, 42.321] },
  { name: 'Puig Pedrós', alt: 2914, at: [1.7523, 42.5222] },
  { name: 'Tossa Plana de Lles', alt: 2916, at: [1.6631, 42.4797] },
  { name: 'Serra del Cadí', alt: null, at: [1.7269, 42.2834] },
  { name: 'Serra del Moixeró', alt: null, at: [1.7722, 42.2915] },
  { name: 'Vulturó', alt: 2648, at: [1.661, 42.2819] },
];
for (const p of knownPeaks) { const [x, y] = toPx(...p.at); p.px = [x, y]; p.dem = Math.round(sample(dem, x, y)); }

// ---------- places ----------
const places = JSON.parse(fs.readFileSync('public/data/places.geojson')).features.map((f) => {
  const [x, y] = toPx(...f.geometry.coordinates);
  return { name: f.properties.name, prio: f.properties.priority, kind: f.properties.kind, alt: f.properties.altitude, px: [x, y], dem: Math.round(sample(dem, x, y)) };
});

// ---------- sections ----------
const SECTIONS = [
  {
    id: 'bellver', tab: 'Bellver', title: 'Tall per Bellver de Cerdanya', sub: 'Del Cadí al Puig Pedrós',
    pts: [[1.7269, 42.2834], [1.7745, 42.3702], [1.7523, 42.5222]], depth: 9,
  },
  {
    id: 'puigcerda', tab: 'Puigcerdà', title: 'Tall per Puigcerdà', sub: "De la Tosa d'Alp al Carlit",
    pts: [[1.8931, 42.321], [1.9279, 42.4318], [1.9315, 42.5708]], depth: 14,
  },
  {
    id: 'llivia', tab: 'Llívia', title: 'Tall per Llívia i el Puigmal', sub: 'Del Puigmal als replans de Dorres',
    pts: [[2.1169, 42.3834], [1.9804, 42.4641], [1.905, 42.512]], depth: 12,
  },
];

const out = { sections: [], rivers: riversOut, peaks: knownPeaks.map(({ name, alt, px, dem }) => ({ name, alt, px: px.map((v) => +v.toFixed(1)), dem })), grid: { W, H } };

for (const S of SECTIONS) {
  const P = S.pts.map(([lng, lat]) => toPx(lng, lat));
  // cumulative metric length
  const segM = []; let L = 0;
  for (let i = 0; i < P.length - 1; i++) { const m = distM(S.pts[i], S.pts[i + 1]); segM.push(m); L += m; }
  // overall direction (grid px), perpendicular pointing "behind" (= rotate dir by +90° CCW in map coordinates)
  const dx = P[P.length - 1][0] - P[0][0], dy = P[P.length - 1][1] - P[0][1];
  const dl = Math.hypot(dx, dy); const ux = dx / dl, uy = dy / dl;
  // grid y points down (south). Map-north vector is (0,-1). Facing = rotate(right=dir) by +90° CCW in map space.
  // In map coords (east, north) = (ux, -uy); CCW90 → (uy, ux) in (east,north) → grid (uy, -ux).
  const bx = uy, by = -ux; // behind = facing direction (the viewer looks this way, terrain recedes there)
  const lat0 = S.pts[1][1]; const mpp = mPerPx(lat0);
  const posAt = (sM) => { // metres along polyline → grid px
    let acc0 = 0;
    for (let i = 0; i < segM.length; i++) {
      if (sM <= acc0 + segM[i] || i === segM.length - 1) { const f = (sM - acc0) / segM[i]; return [P[i][0] + (P[i + 1][0] - P[i][0]) * f, P[i][1] + (P[i + 1][1] - P[i][1]) * f]; }
      acc0 += segM[i];
    }
  };
  const NF = 900; const front = []; const frontIn = []; const frontAcc = [];
  for (let k = 0; k <= NF; k++) {
    const [x, y] = posAt((k / NF) * L);
    front.push(Math.round(sample(filled, x, y)));
    frontIn.push(inside[Math.round(y) * W + Math.round(x)]);
    // river presence: max acc within 1 px
    let a = 0; for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) a = Math.max(a, acc[(Math.round(y) + oy) * W + Math.round(x) + ox] || 0);
    frontAcc.push(a);
  }
  // river crossings: local maxima of acc above threshold
  const crossings = [];
  for (let k = 1; k < NF; k++) {
    if (frontAcc[k] >= 1500 && frontAcc[k] >= frontAcc[k - 1] && frontAcc[k] > frontAcc[k + 1]) {
      if (crossings.length && k - crossings[crossings.length - 1].k < 8) { if (frontAcc[k] > crossings[crossings.length - 1].acc) crossings[crossings.length - 1] = { k, acc: frontAcc[k] }; continue; }
      crossings.push({ k, acc: frontAcc[k] });
    }
  }
  // rows behind (depth in km)
  const NR = Math.round(S.depth / 0.33), NS = 420; const rows = [];
  for (let r = 1; r <= NR; r++) {
    const dKm = (S.depth * r) / NR; const off = (dKm * 1000) / mpp;
    const h = []; const io = [];
    for (let k = 0; k <= NS; k++) {
      const [x, y] = posAt((k / NS) * L);
      const xx = x + bx * off, yy = y + by * off;
      h.push(Math.round(sample(filled, xx, yy)));
      const ii = Math.round(yy) * W + Math.round(xx);
      io.push(xx >= 0 && yy >= 0 && xx < W && yy < H ? inside[ii] : 0);
    }
    rows.push({ d: +dKm.toFixed(3), h, inside: io.join('') });
  }
  // project places & peaks into (t along 0..1, d km behind)
  const proj = ([x, y]) => {
    // nearest point on polyline for t; depth = signed distance along behind vector
    let best = { dist: 1e9, t: 0, d: 0 }; let accM = 0;
    for (let i = 0; i < P.length - 1; i++) {
      const ax = P[i][0], ay = P[i][1], vx = P[i + 1][0] - ax, vy = P[i + 1][1] - ay; const vl2 = vx * vx + vy * vy;
      let f = ((x - ax) * vx + (y - ay) * vy) / vl2; f = Math.max(0, Math.min(1, f));
      const qx = ax + vx * f, qy = ay + vy * f; const ddx = x - qx, ddy = y - qy;
      const dist = Math.hypot(ddx, ddy);
      if (dist < best.dist) best = { dist, t: (accM + f * segM[i]) / L, d: ((ddx * bx + ddy * by) * mpp) / 1000, along: f };
      accM += segM[i];
    }
    return best;
  };
  const vill = [];
  for (const p of places) {
    if (p.prio < 2 && p.kind !== 'village') continue;
    const q = proj(p.px);
    if (q.t <= 0.002 || q.t >= 0.998) continue;
    const lateral = Math.abs(q.dist * mpp) / 1000;
    if (q.d < -1.6 || q.d > S.depth * 0.92) continue;
    vill.push({ name: p.name, prio: p.prio, t: +q.t.toFixed(4), d: +Math.max(0, q.d).toFixed(2), onLine: q.d < 1.6, h: p.dem, alt: p.alt });
  }
  const pk = [];
  for (const p of knownPeaks) {
    const q = proj(p.px);
    if (q.t <= -0.01 || q.t >= 1.01) continue;
    if (q.d < -1.2 || q.d > S.depth) continue;
    pk.push({ name: p.name, alt: p.alt, t: +Math.min(1, Math.max(0, q.t)).toFixed(4), d: +Math.max(0, q.d).toFixed(2), h: p.dem });
  }
  // landcover hint along front: slope (m per km) for rock placement
  out.sections.push({
    id: S.id, tab: S.tab, title: S.title, sub: S.sub, lengthKm: +(L / 1000).toFixed(2), depthKm: S.depth,
    line: S.pts, linePx: P.map((p) => p.map((v) => +v.toFixed(1))),
    front, frontIn: frontIn.join(''), crossings: crossings.map((c) => ({ t: +(c.k / NF).toFixed(4), acc: Math.round(c.acc) })),
    rows, villages: vill, peaks: pk,
  });
  const mx = Math.max(...front), mn = Math.min(...front);
  console.log(S.id, 'L', (L / 1000).toFixed(1), 'km', 'min', mn, 'max', mx, 'cross', crossings.map((c) => `${(c.k / NF).toFixed(3)}:${c.acc}`).join(' '));
  console.log('  villages', vill.map((v) => `${v.name}(${v.t.toFixed(2)},${v.d})`).join(', '));
  console.log('  peaks', pk.map((v) => `${v.name}(${v.t.toFixed(2)},${v.d})`).join(', '));
}
fs.writeFileSync('public/propostes/lamina/data.json', JSON.stringify(out));
console.log('bytes', fs.statSync('public/propostes/lamina/data.json').size);
