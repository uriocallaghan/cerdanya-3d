// «Camí» offline bake: route up the valley, its profile, what stands left and right
// of the road, forward skylines, land cover and the places along the way → data.json
// usage: node scripts/propostes/cami/bake.mjs [debug.png]
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { PUBLIC, OUT, loadDem, loadOrtho, toPx, toLngLat, bilinear, MPP, Heap, clamp } from './lib.mjs';
import { classify, COVER_RGB } from './cover.mjs';

const { dem, W, H } = await loadDem();
const ortho = await loadOrtho();
const cover = classify(ortho, dem, W, H);
const places = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data/places.geojson'), 'utf8')).features;
const place = (name) => places.find((f) => f.properties.name === name);
const E = (x, y) => bilinear(dem, W, H, x, y);

// ───────────────────────── 1. route: least-cost path through the stops ─────────────────────────
const STOPS = [
  { name: 'Martinet' }, { name: 'Bellver de Cerdanya' }, { name: 'Alp' }, { name: 'Puigcerdà' },
  { name: 'Llívia' }, { name: 'Sallagosa' }, { name: 'Font-romeu' },
  { name: 'Llac de la Bollosa', ll: [2.0075, 42.5545], virtual: true },
  { name: 'Estanys del Carlit', ll: [1.9560, 42.5735], virtual: true },
];
const VIA = [ // [after stop index, lng, lat] gentle hints so the path keeps to where the road runs
  [-1, 1.6800, 42.3570],
];
const way = [];
way.push({ ll: [1.6800, 42.3572] });
for (const s of STOPS) way.push({ ll: s.ll ?? place(s.name).geometry.coordinates, stop: s });

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]];
function leastCost(ax, ay, bx, by) {
  const pad = 60;
  const x0 = Math.max(1, Math.floor(Math.min(ax, bx)) - pad), x1 = Math.min(W - 2, Math.ceil(Math.max(ax, bx)) + pad);
  const y0 = Math.max(1, Math.floor(Math.min(ay, by)) - pad), y1 = Math.min(H - 2, Math.ceil(Math.max(ay, by)) + pad);
  const w = x1 - x0 + 1, h = y1 - y0 + 1, dist = new Float32Array(w * h).fill(Infinity), prev = new Int32Array(w * h).fill(-1);
  const sx = Math.round(ax) - x0, sy = Math.round(ay) - y0, tx = Math.round(bx) - x0, ty = Math.round(by) - y0;
  const heap = new Heap(); dist[sy * w + sx] = 0; heap.push(0, sy * w + sx);
  while (heap.size) {
    const kd = heap.k[0], i = heap.pop();
    if (kd > dist[i]) continue;
    if (i === ty * w + tx) break;
    const cx = i % w, cy = (i / w) | 0, e0 = dem[(cy + y0) * W + cx + x0];
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const gi = (ny + y0) * W + nx + x0, e1 = dem[gi];
      if (e1 < 1) continue;
      const len = Math.hypot(dx, dy) * MPP, g = Math.abs(e1 - e0) / len;
      let c = len * (1 + (g / 0.07) ** 2);
      if (cover[gi] === 5) c *= 30; // keep out of the lakes
      const nd = dist[i] + c, j = ny * w + nx;
      if (nd < dist[j]) { dist[j] = nd; prev[j] = i; heap.push(nd, j); }
    }
  }
  const out = [];
  for (let i = ty * w + tx; i >= 0; i = prev[i]) out.push([(i % w) + x0, ((i / w) | 0) + y0]);
  return out.reverse();
}
let raw = [];
const stopIdxRaw = [];
for (let i = 0; i + 1 < way.length; i++) {
  const [ax, ay] = toPx(...way[i].ll), [bx, by] = toPx(...way[i + 1].ll);
  const seg = leastCost(ax, ay, bx, by);
  if (raw.length) seg.shift();
  raw.push(...seg);
  stopIdxRaw.push(raw.length - 1);
}
// smooth (moving average, twice) and resample every STEP metres
function smoothLine(pts, r) {
  return pts.map((_, i) => {
    let x = 0, y = 0, n = 0;
    for (let k = -r; k <= r; k++) { const p = pts[clamp(i + k, 0, pts.length - 1)]; x += p[0]; y += p[1]; n++; }
    return [x / n, y / n];
  });
}
const sm = smoothLine(smoothLine(raw, 4), 4);
const STEP = 50; // metres
const route = []; // {x,y} in z11 px, every STEP m
{
  let acc = 0; route.push(sm[0]);
  for (let i = 1; i < sm.length; i++) {
    let [px, py] = sm[i - 1]; const [qx, qy] = sm[i];
    let seg = Math.hypot(qx - px, qy - py) * MPP;
    while (acc + seg >= STEP) {
      const t = (STEP - acc) / seg; px += (qx - px) * t; py += (qy - py) * t; route.push([px, py]);
      seg = Math.hypot(qx - px, qy - py) * MPP; acc = 0;
    }
    acc += seg;
  }
}
const N = route.length, LEN = (N - 1) * STEP;
console.log('route', N, 'pts', (LEN / 1000).toFixed(1), 'km');
// elevation profile, lightly smoothed, forced to be gentle
let elev = route.map(([x, y]) => E(x, y));
elev = elev.map((_, i) => { let a = 0, n = 0; for (let k = -6; k <= 6; k++) { a += elev[clamp(i + k, 0, N - 1)]; n++; } return a / n; });
// heading (unit tangent) smoothed over ±R points
function tangent(i, R) { const a = route[clamp(i - R, 0, N - 1)], b = route[clamp(i + R, 0, N - 1)]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; }

// ───────────────────────── 2. rivers: priority-flood + D8 accumulation ─────────────────────────
const filled = new Float32Array(dem), done = new Uint8Array(W * H), flowTo = new Int32Array(W * H).fill(-1);
{
  const heap = new Heap();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (dem[i] < 1 || x === 0 || y === 0 || x === W - 1 || y === H - 1) { done[i] = 1; if (dem[i] < 1) continue; heap.push(dem[i], i); }
  }
  // seed: inside cells bordering outside
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x; if (done[i]) continue;
    if (dem[i - 1] < 1 || dem[i + 1] < 1 || dem[i - W] < 1 || dem[i + W] < 1) { done[i] = 1; heap.push(dem[i], i); }
  }
  const order = [];
  while (heap.size) {
    const i = heap.pop(); order.push(i);
    const x = i % W, y = (i / W) | 0;
    for (let k = 0; k < 8; k++) {
      const nx = x + DIRS[k][0], ny = y + DIRS[k][1];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx; if (done[j]) continue;
      done[j] = 1; filled[j] = Math.max(dem[j], filled[i] + 0.01); flowTo[j] = i; heap.push(filled[j], j);
    }
  }
  var acc = new Float32Array(W * H).fill(1);
  for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; if (flowTo[i] >= 0) acc[flowTo[i]] += acc[i]; }
}
const KM2 = (MPP * MPP) / 1e6; // km² per cell

// ───────────────────────── 3. cross-sections, floor, cover, river offset ─────────────────────────
const XSTEP = 3; // every 150 m
const LAT = [0.12, 0.25, 0.4, 0.55, 0.7, 0.9, 1.1, 1.35, 1.6, 1.9, 2.2, 2.6, 3.0, 3.5, 4.0, 4.6]; // km from the road
const xs = [];
for (let i = 0; i < N; i += XSTEP) {
  const [tx, ty] = tangent(i, 16), nx = -ty, ny = tx; // normal pointing to the RIGHT of travel in image coords? (x right, y down): right = (-ty, tx)
  const [px, py] = route[i];
  const sides = [];
  for (const sgn of [-1, 1]) { // -1 left, +1 right
    const hs = [], cs = [];
    for (const d of LAT) {
      const ox = px + (sgn * nx * d * 1000) / MPP, oy = py + (sgn * ny * d * 1000) / MPP;
      // average along the road ±100 m to calm the profile
      let e = 0, n = 0;
      for (const a of [-2, 0, 2]) { const v = E(ox + tx * a, oy + ty * a); if (v > 1) { e += v; n++; } }
      hs.push(n ? Math.round(e / n) : 0);
      const cx = clamp(Math.round(ox), 0, W - 1), cy = clamp(Math.round(oy), 0, H - 1);
      cs.push(cover[cy * W + cx]);
    }
    sides.push({ h: hs, c: cs.join('') });
  }
  // strongest watercourse across this section within ±2.6 km
  let best = 0, bd = null;
  const streams = [];
  for (let d = -2.6; d <= 2.6; d += 0.05) {
    const ox = Math.round(px + (nx * d * 1000) / MPP), oy = Math.round(py + (ny * d * 1000) / MPP);
    if (ox < 0 || oy < 0 || ox >= W || oy >= H) continue;
    const a = acc[oy * W + ox] * KM2;
    if (a > best) { best = a; bd = d; }
  }
  xs.push({ i, L: sides[0], R: sides[1], river: best > 25 ? [+bd.toFixed(2), Math.round(best)] : null, cov: cover[Math.round(py) * W + Math.round(px)] });
}

// ───────────────────────── 4. forward skylines ─────────────────────────
const PSTEP = 30; // every 1.5 km
const COLS = 90, FOV = 96; // degrees
const BANDS = [[0.5, 2.6], [2.6, 6.5], [6.5, 13], [13, 60]];
const panos = [];
for (let i = 0; i < N; i += PSTEP) {
  const j = Math.min(N - 1, i + 60), [px, py] = route[i];
  let hx = route[j][0] - px, hy = route[j][1] - py;
  if (j === i) { hx = route[i][0] - route[i - 40][0]; hy = route[i][1] - route[i - 40][1]; }
  let head = Math.atan2(hy, hx);
  if (i > N - 80) { const [cx, cy] = toPx(1.9319, 42.5697); head = Math.atan2(cy - 2 - py, cx - px); } // the last views look at the Carlit
  const eye = elev[i] + 60;
  const bands = BANDS.map(() => ({ a: [], e: [] }));
  for (let c = 0; c < COLS; c++) {
    const az = head + (((c + 0.5) / COLS - 0.5) * FOV * Math.PI) / 180, dx = Math.cos(az), dy = Math.sin(az);
    const best = BANDS.map(() => [-90, 0]);
    for (let d = 0.5; d < 60; d += d < 6 ? 0.05 : 0.1) {
      const x = px + (dx * d * 1000) / MPP, y = py + (dy * d * 1000) / MPP;
      if (x < 1 || y < 1 || x > W - 2 || y > H - 2) break;
      const e = E(x, y); if (e < 1) continue;
      const ang = (Math.atan2(e - eye - (d * d) / 12.74 * 0.87, d * 1000) * 180) / Math.PI; // small curvature term
      for (let b = 0; b < BANDS.length; b++) if (d >= BANDS[b][0] && d < BANDS[b][1] && ang > best[b][0]) best[b] = [ang, e];
    }
    best.forEach(([a, e], b) => { bands[b].a.push(Math.round(Math.max(a, -3) * 20)); bands[b].e.push(Math.round(e / 10)); });
  }
  panos.push({ i, head: +((head * 180) / Math.PI).toFixed(1), bands });
}
// summits worth naming on the horizon
const SUMMITS = [['Carlit', 1.9319, 42.5697], ['Puigmal', 2.1167, 42.3833], ['Puigpedrós', 1.772, 42.497], ["Tosa d'Alp", 1.8914, 42.3206], ['Serra del Cadí', 1.6736, 42.2867], ['Moixeró', 1.8156, 42.3075], ['Tossa Plana', 1.6658, 42.4739], ["Cambra d'Ase", 2.1339, 42.4556]]
  .map(([name, lng, lat]) => {
    const [x, y] = toPx(lng, lat); let best = 0, bx = x, by = y;
    for (let dy = -20; dy <= 20; dy++) for (let dx = -20; dx <= 20; dx++) { const v = dem[(Math.round(y) + dy) * W + Math.round(x) + dx] || 0; if (v > best) { best = v; bx = Math.round(x) + dx; by = Math.round(y) + dy; } }
    return { name, x: bx, y: by, e: Math.round(best) };
  });
for (const p of panos) {
  const [px, py] = route[p.i], eye = elev[p.i] + 60;
  p.peaks = [];
  for (const s of SUMMITS) {
    const d = (Math.hypot(s.x - px, s.y - py) * MPP) / 1000; if (d < 2.5) continue;
    let rel = (Math.atan2(s.y - py, s.x - px) * 180) / Math.PI - p.head; rel = ((rel + 540) % 360) - 180;
    const col = (rel / FOV + 0.5) * COLS; if (col < 4 || col > COLS - 4) continue;
    const ang = (Math.atan2(s.e - eye, d * 1000) * 180) / Math.PI;
    // visible if nothing nearer stands higher in that column
    const c = Math.round(col - 0.5); let hidden = false;
    BANDS.forEach((b, k) => { if (b[1] <= d && p.bands[k].a[c] / 20 > ang + 0.15) hidden = true; });
    if (!hidden) p.peaks.push({ n: s.name, c: +col.toFixed(1), a: +ang.toFixed(2), e: s.e, d: +d.toFixed(1) });
  }
}

// ───────────────────────── 5. places along the way ─────────────────────────
const firstSentence = (t) => { if (!t) return ''; const m = t.match(/^(.*?[.!?])(\s|$)/); let s = (m ? m[1] : t).trim(); if (s.length > 190) s = s.slice(0, 187).replace(/\s+\S*$/, '') + '…'; return s; };
const outPlaces = [];
for (const f of places) {
  const [x, y] = toPx(...f.geometry.coordinates);
  let bi = 0, bd = Infinity;
  for (let i = 0; i < N; i++) { const d = Math.hypot(route[i][0] - x, route[i][1] - y); if (d < bd) { bd = d; bi = i; } }
  const [tx, ty] = tangent(bi, 16), side = (x - route[bi][0]) * -ty + (y - route[bi][1]) * tx; // + = right
  const km = (bd * MPP) / 1000;
  if (km > 3.6) continue;
  const p = f.properties;
  outPlaces.push({ n: p.name, s: bi * STEP, d: +(Math.sign(side) * km).toFixed(2), p: p.priority, k: p.kind, c: p.sector === 'alta' ? 1 : 0, m: p.municipality, a: p.altitude ?? Math.round(E(x, y)), t: firstSentence(p.description) });
}
outPlaces.sort((a, b) => a.s - b.s);
const stops = STOPS.map((s, k) => {
  const i = k === STOPS.length - 1 ? N - 1 : (() => { const [x, y] = toPx(...(s.ll ?? place(s.name).geometry.coordinates)); let bi = 0, bd = Infinity; for (let i = 0; i < N; i++) { const d = Math.hypot(route[i][0] - x, route[i][1] - y); if (d < bd) { bd = d; bi = i; } } return bi; })();
  return { n: s.name, s: i * STEP, a: s.virtual ? Math.round(elev[i]) : (place(s.name).properties.altitude ?? Math.round(elev[i])), v: !!s.virtual };
});
console.log(stops.map((s) => `${s.n} ${(s.s / 1000).toFixed(1)}km ${s.a}m`).join(' · '));
console.log('places within 3.6 km:', outPlaces.length, 'of', places.length);

// lateral wobble of the real road against the straight line between stops (for the ribbon)
const bend = [];
{
  const marks = [0, ...stops.map((s) => s.s / STEP)];
  for (let k = 0; k + 1 < marks.length; k++) {
    const a = route[marks[k]], b = route[marks[k + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    for (let i = marks[k]; i < marks[k + 1]; i++) bend[i] = (((route[i][0] - a[0]) * -(b[1] - a[1]) + (route[i][1] - a[1]) * (b[0] - a[0])) / l) * MPP;
  }
  bend[N - 1] = 0;
}

const data = {
  step: STEP, len: LEN, lat: LAT, xstep: XSTEP * STEP, pstep: PSTEP * STEP, fov: FOV, cols: COLS,
  elev: elev.filter((_, i) => i % 2 === 0).map(Math.round), // every 100 m
  bend: bend.filter((_, i) => i % 2 === 0).map(Math.round),
  ll: route.filter((_, i) => i % 10 === 0).map(([x, y]) => toLngLat(x, y).map((v) => +v.toFixed(4))),
  xs: xs.map((s) => ({ L: s.L.h, R: s.R.h, cl: s.L.c, cr: s.R.c, rv: s.river, cv: s.cov })),
  panos: panos.map((p) => ({ s: p.i * STEP, bands: p.bands, peaks: p.peaks })),
  stops, places: outPlaces,
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'data.json'), JSON.stringify(data));
console.log('data.json', (fs.statSync(path.join(OUT, 'data.json')).size / 1024).toFixed(0), 'KB');

// ───────────────────────── debug picture ─────────────────────────
if (process.argv[2]) {
  const buf = Buffer.alloc(W * H * 3);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x, sh = clamp(0.75 + (dem[i - 1] - dem[i + 1] + dem[i - W] - dem[i + W]) / 300, 0.3, 1.2), c = COVER_RGB[cover[i]];
    let r = c[0] * sh, g = c[1] * sh, b = c[2] * sh;
    const a = acc[i] * KM2; if (a > 25) { r = 20; g = 60; b = 255; } else if (a > 4) { r = 90; g = 150; b = 255; }
    buf[i * 3] = clamp(r, 0, 255); buf[i * 3 + 1] = clamp(g, 0, 255); buf[i * 3 + 2] = clamp(b, 0, 255);
  }
  const dot = (x, y, r, col) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const xx = Math.round(x) + dx, yy = Math.round(y) + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H) { buf[(yy * W + xx) * 3] = col[0]; buf[(yy * W + xx) * 3 + 1] = col[1]; buf[(yy * W + xx) * 3 + 2] = col[2]; } } };
  for (const [x, y] of route) dot(x, y, 1, [255, 0, 0]);
  for (const f of places) { const [x, y] = toPx(...f.geometry.coordinates); dot(x, y, f.properties.priority >= 2 ? 3 : 1, [0, 0, 0]); }
  for (const s of SUMMITS) dot(s.x, s.y, 3, [255, 0, 255]);
  await sharp(buf, { raw: { width: W, height: H, channels: 3 } }).png().toFile(process.argv[2]);
}
