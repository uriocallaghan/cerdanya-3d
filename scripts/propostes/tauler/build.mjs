// «Tauler» bake: turns the valley into a board of hexagonal tiles.
//   node scripts/propostes/tauler/build.mjs [debugDir]
// Reads the z11 elevation + inside mask + z11 orthophoto (information only) and the places, and writes
//   public/propostes/tauler/board.json   — hexes (type, height level, altitude), rivers, villages
//   public/propostes/tauler/paper.png    — a small tileable paper/linen grain
// If debugDir is given, also writes a few PNG previews there.
import { createCanvas } from '@napi-rs/canvas';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadSources, lngLatToPx, PUB, DW, DH } from './load.mjs';

const OUT = path.join(PUB, 'propostes/tauler');
const DEBUG = process.argv[2] || null;

// ---------------------------------------------------------------- grid
const HEX_W = 15;                       // z11 px across a hex (flat to flat) ≈ 0.85 km
const HEX_R = HEX_W / Math.sqrt(3);     // centre → corner
const ROW_H = 1.5 * HEX_R;
const M_PER_PX = (40075016.686 * Math.cos((42.45 * Math.PI) / 180)) / (2048 * 256);

const { dem, inset, photo } = await loadSources();
// inside mask = the inset cut, with its small enclaves filled in (they have elevation data but belong to no municipality)
const mask = new Uint8Array(DW * DH);
{
  const out = new Uint8Array(DW * DH), q = [];
  for (let x = 0; x < DW; x++) q.push(x, (DH - 1) * DW + x);
  for (let y = 0; y < DH; y++) q.push(y * DW, y * DW + DW - 1);
  while (q.length) { const i = q.pop(); if (out[i] || inset[i] > 1) continue; out[i] = 1; const x = i % DW; if (x > 0) q.push(i - 1); if (x < DW - 1) q.push(i + 1); if (i >= DW) q.push(i - DW); if (i < DW * (DH - 1)) q.push(i + DW); }
  for (let i = 0; i < DW * DH; i++) mask[i] = inset[i] > 1 || (!out[i] && dem[i] > 1) ? 1 : 0;
}
const inside = (x, y) => x >= 0 && y >= 0 && x < DW && y < DH && mask[y * DW + x] === 1;

// territory bbox in mosaic px
let bx0 = 1e9, bx1 = -1, by0 = 1e9, by1 = -1;
for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) if (mask[y * DW + x]) {
  if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
}
const GX0 = bx0 - 2, GY0 = by0 - 2;
const COLS = Math.ceil((bx1 - GX0) / HEX_W) + 2, ROWS = Math.ceil((by1 - GY0) / ROW_H) + 2;
const cx = (c, r) => GX0 + HEX_W * (c + 0.5 * (r & 1));
const cy = (c, r) => GY0 + ROW_H * r;
// pixel → hex (nearest centre)
function hexAt(px, py) {
  const r0 = Math.round((py - GY0) / ROW_H);
  let best = -1, bd = 1e9;
  for (let r = r0 - 1; r <= r0 + 1; r++) {
    if (r < 0 || r >= ROWS) continue;
    const c0 = Math.round((px - GX0) / HEX_W - 0.5 * (r & 1));
    for (let c = c0 - 1; c <= c0 + 1; c++) {
      if (c < 0 || c >= COLS) continue;
      const d = (px - cx(c, r)) ** 2 + (py - cy(c, r)) ** 2;
      if (d < bd) { bd = d; best = r * COLS + c; }
    }
  }
  return best;
}
// neighbours in odd-r offset coords, order: E, SE, SW, W, NW, NE
const NB = [
  [[1, 0], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1]],
  [[1, 0], [1, 1], [0, 1], [-1, 0], [0, -1], [1, -1]],
];
const nbOf = (cell, d) => {
  const c = cell % COLS, r = (cell / COLS) | 0, [dc, dr] = NB[r & 1][d];
  const nc = c + dc, nr = r + dr;
  return nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS ? -1 : nr * COLS + nc;
};

// ---------------------------------------------------------------- sector mask (the photo has two sources)
const munis = JSON.parse(readFileSync(path.join(PUB, 'data/municipalities.geojson'), 'utf8')).features;
const sc = createCanvas(DW, DH), sg = sc.getContext('2d');
sg.fillStyle = '#000'; sg.fillRect(0, 0, DW, DH);
for (const f of munis) {
  sg.fillStyle = f.properties.sector === 'alta' ? '#f00' : '#00f';
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const poly of polys) {
    sg.beginPath();
    for (const ring of poly) { ring.forEach(([lng, lat], i) => { const [x, y] = lngLatToPx(lng, lat); i ? sg.lineTo(x, y) : sg.moveTo(x, y); }); sg.closePath(); }
    sg.fill('evenodd');
    sg.strokeStyle = sg.fillStyle; sg.lineWidth = 2; sg.stroke();
  }
}
const sectorImg = sg.getImageData(0, 0, DW, DH).data;
const isAlta = (i) => sectorImg[i * 4] > sectorImg[i * 4 + 2];

// ---------------------------------------------------------------- per-pixel helpers
const luma = new Float32Array(DW * DH), slope = new Float32Array(DW * DH), north = new Float32Array(DW * DH);
for (let y = 1; y < DH - 1; y++) for (let x = 1; x < DW - 1; x++) {
  const i = y * DW + x;
  luma[i] = 0.299 * photo[i * 4] + 0.587 * photo[i * 4 + 1] + 0.114 * photo[i * 4 + 2];
  if (!mask[i]) continue;
  const e = dem[i];
  const l = inside(x - 1, y) ? dem[i - 1] : e, r = inside(x + 1, y) ? dem[i + 1] : e;
  const u = inside(x, y - 1) ? dem[i - DW] : e, d = inside(x, y + 1) ? dem[i + DW] : e;
  const gx = (r - l) / (2 * M_PER_PX), gy = (d - u) / (2 * M_PER_PX);
  slope[i] = Math.atan(Math.hypot(gx, gy)) * 180 / Math.PI;
  north[i] = gy;                                  // > 0: ground rises to the south → faces north
}
// luma percentiles per sector → "dark = woodland" thresholds
function pct(filter, p) {
  const h = new Uint32Array(256); let n = 0;
  for (let i = 0; i < DW * DH; i++) if (inset[i] > 1 && filter(i)) { h[Math.min(255, luma[i] | 0)]++; n++; }
  let acc = 0; for (let v = 0; v < 256; v++) { acc += h[v]; if (acc >= n * p) return v; }
  return 255;
}
const TH = { alta: pct(isAlta, 0.36), baixa: pct((i) => !isAlta(i), 0.42) };
const MED = { alta: pct(isAlta, 0.5), baixa: pct((i) => !isAlta(i), 0.5) };

// ---------------------------------------------------------------- per-hex statistics
const N = COLS * ROWS;
const S = Array.from({ length: N }, () => ({ n: 0, e: 0, min: 1e9, max: -1e9, sl: 0, dark: 0, flat: 0, r: 0, g: 0, b: 0, north: 0, alta: 0, lum: 0 }));
const hexOf = new Int32Array(DW * DH).fill(-1);
for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) {
  const i = y * DW + x; if (!mask[i]) continue;
  const h = hexAt(x, y); hexOf[i] = h; const s = S[h], e = dem[i];
  s.n++; s.e += e; if (e < s.min) s.min = e; if (e > s.max) s.max = e;
  s.sl += slope[i]; s.north += north[i];
  const a = isAlta(i); if (a) s.alta++;
  if (luma[i] < (a ? TH.alta : TH.baixa)) s.dark++;
  if (slope[i] < 0.35) s.flat++;
  s.r += photo[i * 4]; s.g += photo[i * 4 + 1]; s.b += photo[i * 4 + 2]; s.lum += luma[i] / (a ? MED.alta : MED.baixa);
}
const hash = (a, b = 0) => { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// ---------------------------------------------------------------- rivers: priority-flood drainage tree + accumulation
const down = new Int32Array(DW * DH).fill(-1), order = new Int32Array(DW * DH); let no = 0;
{
  const heap = [], key = new Float64Array(DW * DH), seen = new Uint8Array(DW * DH);
  const push = (i) => { heap.push(i); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (key[heap[p]] <= key[heap[k]]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { let m = k; const a = 2 * k + 1, b = a + 1; if (a < heap.length && key[heap[a]] < key[heap[m]]) m = a; if (b < heap.length && key[heap[b]] < key[heap[m]]) m = b; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) {
    const i = y * DW + x; if (!mask[i]) continue;
    if (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) { key[i] = dem[i]; seen[i] = 1; push(i); }
  }
  while (heap.length) {
    const i = pop(); order[no++] = i; const x = i % DW, y = (i / DW) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue; const nx = x + dx, ny = y + dy; if (!inside(nx, ny)) continue;
      const j = ny * DW + nx; if (seen[j]) continue; seen[j] = 1;
      key[j] = Math.max(dem[j], key[i] + 1e-4 * Math.hypot(dx, dy)); down[j] = i; push(j);
    }
  }
}
const acc = new Float32Array(DW * DH);
for (let k = no - 1; k >= 0; k--) { const i = order[k]; acc[i] += 1; if (down[i] >= 0) acc[down[i]] += acc[i]; }
const KM2 = (M_PER_PX * M_PER_PX) / 1e6;
const RIVER_MIN = 10 / KM2;            // a stream is drawn once it drains ≥ 10 km²
const isRiver = (i) => acc[i] >= RIVER_MIN;

// hexes that are on the board: centre inside the mask
const onBoard = new Uint8Array(N);
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
  const h = r * COLS + c; if (inside(Math.round(cx(c, r)), Math.round(cy(c, r))) && S[h].n > 40) onBoard[h] = 1;
}

// river pixels per hex, outlet (largest accumulation leaving the hex)
const rv = new Map();                   // hex → { n, outlet, acc }
for (let i = 0; i < DW * DH; i++) {
  if (hexOf[i] < 0 || !isRiver(i)) continue;
  const h = hexOf[i]; let o = rv.get(h); if (!o) rv.set(h, (o = { n: 0, outlet: -1, acc: 0 }));
  o.n++;
  const d = down[i];
  if ((d < 0 || hexOf[d] !== h) && acc[i] > o.acc) { o.acc = acc[i]; o.outlet = i; }
}
const MIN_STAY = 5;
const riverOut = new Map();             // hex → { to (hex or -1), dir, acc }
function link(h) {
  if (riverOut.has(h)) return;
  const o = rv.get(h); if (!o || o.outlet < 0) return;
  // walk downstream from the outlet; skip hexes the river only grazes when the next real one is adjacent
  let i = down[o.outlet], firstHex = -1, target = -1;
  const adj = (t) => { for (let d = 0; d < 6; d++) if (nbOf(h, d) === t) return d; return -1; };
  let cur = -1, stay = 0, steps = 0;
  while (i >= 0 && steps++ < 60) {
    const hh = hexOf[i];
    if (hh !== cur) { cur = hh; stay = 0; if (firstHex < 0) firstHex = hh; }
    stay++;
    if (hh !== h && onBoard[hh] && adj(hh) >= 0 && (stay >= MIN_STAY || (rv.get(hh)?.n ?? 0) >= 9)) { target = hh; break; }
    if (hh !== h && adj(hh) < 0) break;
    i = down[i];
  }
  if (target < 0 && firstHex >= 0 && firstHex !== h && onBoard[firstHex] && adj(firstHex) >= 0) target = firstHex;
  if (target >= 0) { riverOut.set(h, { to: target, dir: adj(target), acc: o.acc }); link(target); }
  else {
    // leaves the board: point at the off-board neighbour nearest to where the water goes
    let j = down[o.outlet] >= 0 ? down[o.outlet] : o.outlet; for (let k = 0; k < 6 && down[j] >= 0; k++) j = down[j];
    const hx = cx(h % COLS, (h / COLS) | 0), hy = cy(h % COLS, (h / COLS) | 0);
    const ang = Math.atan2((j / DW | 0) - hy, (j % DW) - hx);
    let bd = 0, best = 1e9;
    for (let d = 0; d < 6; d++) { const a = (d * 60 * Math.PI) / 180, df = Math.abs(Math.atan2(Math.sin(a - ang), Math.cos(a - ang))); const t = nbOf(h, d); if ((t < 0 || !onBoard[t]) && df < best) { best = df; bd = d; } }
    riverOut.set(h, { to: -1, dir: best < 1e9 ? bd : -1, acc: o.acc });
  }
}
for (const [h, o] of rv) if (onBoard[h] && o.n >= MIN_STAY) link(h);
// straighten: H → B → C with C next to H and nothing else flowing into B is a corner the river only cuts
for (let again = true; again;) {
  again = false;
  const inflow = new Map(); for (const [, o] of riverOut) if (o.to >= 0) inflow.set(o.to, (inflow.get(o.to) || 0) + 1);
  for (const [h, o] of riverOut) {
    const b = o.to; if (b < 0 || inflow.get(b) !== 1) continue;
    const ob = riverOut.get(b); if (!ob || ob.to < 0) continue;
    let d = -1; for (let k = 0; k < 6; k++) if (nbOf(h, k) === ob.to) d = k;
    if (d < 0) continue;
    riverOut.set(h, { to: ob.to, dir: d, acc: o.acc }); riverOut.delete(b); again = true; break;
  }
}
// drop tributaries that are born one or two hexes before they join a bigger river: they read as stubs
for (let pass = 0; pass < 2; pass++) {
  const inflow = new Map(); for (const [, o] of riverOut) if (o.to >= 0) inflow.set(o.to, (inflow.get(o.to) || 0) + 1);
  for (const [h] of [...riverOut]) {
    if (inflow.get(h) || !riverOut.has(h)) continue;
    const chain = [h]; let cur = riverOut.get(h).to;
    while (cur >= 0 && riverOut.has(cur) && (inflow.get(cur) || 0) === 1 && chain.length < 4) { chain.push(cur); cur = riverOut.get(cur).to; }
    if (chain.length < 3 && cur >= 0 && riverOut.has(cur) && inflow.get(cur) >= 2) for (const c of chain) riverOut.delete(c);
  }
}
// drop one-hex stubs (a source hex whose stream starts right at its edge)
const hasIn = new Set(); for (const [, o] of riverOut) if (o.to >= 0) hasIn.add(o.to);

// ---------------------------------------------------------------- lakes
// flat water in the DEM; plus the town lake of Puigcerdà, too small for a 60 m grid
const lake = new Uint8Array(N);
for (let h = 0; h < N; h++) { const s = S[h]; if (onBoard[h] && s.flat / s.n > 0.42 && s.e / s.n > 1500) lake[h] = 1; }
for (let h = 0; h < N; h++) {            // a long lake spills into the next hex
  const s = S[h]; if (!onBoard[h] || lake[h] || s.flat / s.n < 0.2 || s.e / s.n < 1500) continue;
  for (let d = 0; d < 6; d++) { const t = nbOf(h, d); if (t >= 0 && lake[t] === 1) lake[h] = 3; }
}
{ const [x, y] = lngLatToPx(1.9287, 42.4372); const h = hexAt(x, y); if (onBoard[h]) lake[h] = 2; }

// ---------------------------------------------------------------- places → hexes
const places = JSON.parse(readFileSync(path.join(PUB, 'data/places.geojson'), 'utf8')).features
  .map((f) => ({ ...f.properties, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }))
  .sort((a, b) => b.priority - a.priority || (b.kind === 'village') - (a.kind === 'village') || a.name.localeCompare(b.name, 'ca'));
const villageAt = new Map(); const outPlaces = []; let moved = 0, dropped = 0;
for (const p of places) {
  const [x, y] = lngLatToPx(p.lng, p.lat);
  let h = hexAt(x, y);
  const free = (t) => t >= 0 && onBoard[t] && !villageAt.has(t) && !lake[t];
  if (!free(h)) {
    // nearest free neighbour (by distance to the real position)
    let best = -1, bd = 1e9;
    for (let d = 0; d < 6; d++) { const t = nbOf(h, d); if (!free(t)) continue; const dd = Math.hypot(cx(t % COLS, (t / COLS) | 0) - x, cy(t % COLS, (t / COLS) | 0) - y); if (dd < bd) { bd = dd; best = t; } }
    if (best < 0 || bd > HEX_W * 1.25) { dropped++; if (villageAt.has(h)) outPlaces[villageAt.get(h)].also.push(p.name); continue; }
    h = best; moved++;
  }
  const xi = Math.min(DW - 1, Math.max(0, Math.round(x))), yi = Math.min(DH - 1, Math.max(0, Math.round(y)));
  const demAlt = mask[yi * DW + xi] ? dem[yi * DW + xi] : S[h].e / S[h].n;
  villageAt.set(h, outPlaces.length);
  outPlaces.push({ h, name: p.name, mun: p.municipality, pr: p.priority, kind: p.kind, alt: p.altitude ?? Math.round(demAlt / 5) * 5, approx: p.altitude == null ? 1 : 0, desc: p.description, also: [] });
}

// ---------------------------------------------------------------- classify
// types: 0 meadow · 1 flower meadow · 2 wheat · 3 green crop · 4 ploughed · 5 fir forest · 6 mixed wood
//        7 foothill · 8 high pasture · 9 rock · 10 snowy peak · 11 lake · (12 village, set by the page) · 13 alpine meadow
const LEVELS = [1255, 1480, 1780, 2090, 2420];
const hexes = []; const idOf = new Int32Array(N).fill(-1);
const typeCount = {};
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
  const h = r * COLS + c; if (!onBoard[h]) continue;
  const s = S[h], e = s.e / s.n, sl = s.sl / s.n, dark = s.dark / s.n, nth = s.north / s.n, relief = s.max - s.min;
  const R = s.r / s.n, G = s.g / s.n, B = s.b / s.n, lum = s.lum / s.n, alta = s.alta / s.n > 0.5;
  const rnd = hash(c, r), rnd2 = hash(c + 91, r + 17);
  // patchwork noise: neighbouring hexes tend to share a field
  const patch = hash(Math.floor((c + (r & 1) * 0.5) / 1.6 + r * 0.31), Math.floor(r / 1.5));
  const eh = e + 0.4 * (s.max - e);                 // steep hexes stand as tall as their upper part
  let level = 0; while (level < 5 && eh >= LEVELS[level]) level++;
  let t;
  const treeline = 2240 + (nth > 0 ? -40 : 40);
  const wooded = e < 2120 && (dark > (e > 1900 ? 0.62 : 0.5) || (dark > 0.36 && nth > 0.12 && e > 1350 && e < 2000));
  if (lake[h]) t = 11;
  else if (s.max >= 2740 || e >= 2640) t = 10;
  else if (e >= 2400 || (eh >= 2250 && sl > 27) || (sl > 31 && eh > 1900) || (s.max >= 2200 && sl > 23 && e > 1880) || (e >= treeline && lum > 1.18 && sl > 18)) t = 9;
  else if (e >= treeline) t = e >= 2230 ? 13 : 8;
  else if (wooded && e > 1080) t = (e > 1500 || nth > 0.1) && rnd2 > 0.12 ? 5 : 6;
  else if (e >= 1950) t = 8;
  else if (e < 1330 && sl < 7.5) {
    // the plain: a patchwork of meadows and crops
    const warm = R / Math.max(1, G);
    const cropBias = (alta ? (lum > 1.08 ? 0.25 : 0) : (warm > 1.12 ? 0.3 : warm < 1.0 ? -0.2 : 0)) + (sl < 3 ? 0.1 : -0.1);
    const v = patch - cropBias;
    t = v < 0.24 ? 2 : v < 0.42 ? 3 : v < 0.52 ? 4 : v < 0.8 ? 0 : 1;
    if (dark > 0.62) t = 6;
  } else if (sl > 15.5 || relief > 330) t = dark > 0.3 && rnd > 0.5 ? 6 : 7;
  else t = rnd < 0.3 ? 1 : 0;
  typeCount[t] = (typeCount[t] || 0) + 1;
  idOf[h] = hexes.length;
  hexes.push({ c, r, t, l: level, e: Math.round(e), cell: h });
}
// the Cadí: the crest is the southern border, so the last pieces of the board are its rock wall
for (const hx of hexes) {
  const s = S[hx.cell], sw = nbOf(hx.cell, 2), se = nbOf(hx.cell, 1);
  const edge = sw < 0 || se < 0 || !onBoard[sw] || !onBoard[se];
  if (edge && hx.r > ROWS * 0.6 && s.max >= 2030 && s.sl / s.n > 19 && hx.t !== 11) { hx.t = s.max >= 2380 ? 10 : 9; hx.l = Math.max(hx.l, s.max >= 2300 ? 5 : 4); }
}
// soften: a lone forest hex in open land, or a lone open hex inside forest, takes the majority around it
for (const pass of [0, 1]) for (const hx of hexes) {
  const isF = (t) => t === 5 || t === 6; let f = 0, n = 0;
  for (let d = 0; d < 6; d++) { const t = nbOf(hx.cell, d); if (t >= 0 && idOf[t] >= 0) { n++; if (isF(hexes[idOf[t]].t)) f++; } }
  if (n < 4) continue;
  if (isF(hx.t) && f === 0 && hx.e < 1400) hx.t = 0;
  else if ((hx.t === 0 || hx.t === 1 || hx.t === 7) && f >= 5 && hx.e > 1300 && hx.e < 2250) hx.t = 5;
}

// rivers → compact list  [hexIndex, outDir, widthClass]
const rivers = [];
for (const [h, o] of riverOut) {
  if (idOf[h] < 0) continue;
  if (!hasIn.has(h) && o.to < 0) continue;
  const km2 = o.acc * KM2; const w = km2 > 330 ? 3 : km2 > 90 ? 2 : 1;
  rivers.push([idOf[h], o.dir, w]);
}

const board = {
  cols: COLS, rows: ROWS, hexKm: +(HEX_W * M_PER_PX / 1000).toFixed(3),
  // hexes: [col, row, type, level, mean altitude]
  hexes: hexes.map((h) => [h.c, h.r, h.t, h.l, h.e]),
  rivers,
  places: outPlaces.map((p) => ({ ...p, h: idOf[p.h] })),
};
writeFileSync(path.join(OUT, 'board.json'), JSON.stringify(board));
console.log(`grid ${COLS}×${ROWS}, ${hexes.length} hexes, hex ≈ ${board.hexKm} km, rivers ${rivers.length}, places ${outPlaces.length} (moved ${moved}, dropped ${dropped})`);
console.log('thresholds', TH, 'types', typeCount, 'levels', [0, 1, 2, 3, 4, 5].map((l) => hexes.filter((h) => h.l === l).length));

// ---------------------------------------------------------------- paper / linen grain (tileable)
{
  const P = 160, c = createCanvas(P, P), g = c.getContext('2d'), im = g.createImageData(P, P);
  // value noise at two scales + woven threads; stored as black or white with a small alpha
  const vn = (x, y, s, seed) => {
    const fx = x / s, fy = y / s, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0, m = P / s;
    const v = (a, b) => hash(((a % m) + m) % m + seed * 131, ((b % m) + m) % m + seed * 71);
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    return (v(x0, y0) * (1 - sx) + v(x0 + 1, y0) * sx) * (1 - sy) + (v(x0, y0 + 1) * (1 - sx) + v(x0 + 1, y0 + 1) * sx) * sy;
  };
  for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) {
    const weave = (hash(x, 9001) - 0.5) * 0.5 + (hash(9001, y) - 0.5) * 0.5;       // warp and weft threads
    const grain = (hash(x, y) - 0.5) * 0.9 + (vn(x, y, 4, 1) - 0.5) * 0.8 + (vn(x, y, 20, 2) - 0.5) * 0.9 + (vn(x, y, 40, 3) - 0.5) * 0.6;
    const v = weave * 0.8 + grain;                                                 // ≈ −1.6 … 1.6
    const i = (y * P + x) * 4, a = Math.min(1, Math.abs(v) / 1.5);
    if (v > 0) { im.data[i] = 255; im.data[i + 1] = 250; im.data[i + 2] = 235; im.data[i + 3] = Math.round(a * 46); }
    else { im.data[i] = 52; im.data[i + 1] = 44; im.data[i + 2] = 92; im.data[i + 3] = Math.round(a * 40); }
  }
  g.putImageData(im, 0, 0);
  writeFileSync(path.join(OUT, 'paper.png'), c.toBuffer('image/png'));
}

// ---------------------------------------------------------------- debug preview
if (DEBUG) {
  const Z = 2, c = createCanvas(DW * Z, DH * Z), g = c.getContext('2d');
  g.fillStyle = '#7db9ee'; g.fillRect(0, 0, DW * Z, DH * Z);
  const COL = ['#a5cf62', '#c4dc7a', '#ecd27a', '#8fc65a', '#c9a36b', '#1f5546', '#3f8a55', '#8db85a', '#6fae6a', '#b9b4cc', '#ffffff', '#3f8fe0', '#f00', '#a8cf7c'];
  const hexPath = (x, y) => { g.beginPath(); for (let k = 0; k < 6; k++) { const a = (Math.PI / 180) * (60 * k - 90); g.lineTo((x + HEX_R * Math.cos(a)) * Z, (y + HEX_R * Math.sin(a)) * Z); } g.closePath(); };
  for (const h of hexes) { hexPath(cx(h.c, h.r), cy(h.c, h.r)); g.fillStyle = COL[h.t]; g.fill(); g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 1; g.stroke(); g.fillStyle = 'rgba(0,0,0,.55)'; g.font = '9px sans-serif'; g.fillText(String(h.l), cx(h.c, h.r) * Z - 3, cy(h.c, h.r) * Z + 3); }
  g.strokeStyle = '#1c5fd0';
  for (const [id, dir, w] of rivers) {
    const h = hexes[id], x = cx(h.c, h.r), y = cy(h.c, h.r), a = (dir * 60 * Math.PI) / 180;
    g.lineWidth = w * 2; g.beginPath(); g.moveTo(x * Z, y * Z); g.lineTo((x + Math.cos(a) * HEX_W) * Z, (y + Math.sin(a) * HEX_W) * Z); g.stroke();
  }
  g.fillStyle = '#c0392b';
  for (const p of outPlaces) { const h = hexes[idOf[p.h]]; g.beginPath(); g.arc(cx(h.c, h.r) * Z, cy(h.c, h.r) * Z, 2 + p.pr * 1.5, 0, 7); g.fill(); }
  writeFileSync(path.join(DEBUG, 'classes.png'), c.toBuffer('image/png'));
}
