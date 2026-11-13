// Marqueteria — place the small pictorial inlays (houses, churches, trees, flocks) and the place list.
// Reads the baked pieces (public/propostes/marqueteria/data) so it can be re-run quickly on its own.
// Run from the repo root:  node scripts/propostes/marqueteria/motifs.mjs
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import * as L from './load.mjs';
import { rng } from './util.mjs';

const { W, H } = L;
const OUT = path.join(L.PUB, 'propostes/marqueteria/data');
const pc = await sharp(path.join(OUT, 'pieces.webp')).raw().toBuffer({ resolveWithObject: true });
const ax = await sharp(path.join(OUT, 'aux.webp')).raw().toBuffer({ resolveWithObject: true });
const table = fs.readFileSync(path.join(OUT, 'table.bin'));
const ch = pc.info.channels, ach = ax.info.channels;
const pid = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return 0; const i = (y * W + x) * ch; return pc.data[i] | (pc.data[i + 1] << 8); };
const dEdge = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return 0; return pc.data[(y * W + x) * ch + 2] / 8; };
const spAt = (x, y) => table[pid(x, y) * 4];
const elev = (x, y) => { const hx = Math.min(W / 2 - 1, Math.max(0, Math.round(x / 2))), hy = Math.min(H / 2 - 1, Math.max(0, Math.round(y / 2))); const i = (hy * (W / 2) + hx) * ach; return ((ax.data[i + 1] << 8) | ax.data[i + 2]) / 16; };
const inside = (x, y) => { const hx = Math.min(W / 2 - 1, Math.max(0, Math.round(x / 2))), hy = Math.min(H / 2 - 1, Math.max(0, Math.round(y / 2))); return ax.data[(hy * (W / 2) + hx) * ach] > 128 + 4 * 4; };

const SP = { MEADOW_SUN: 1, MEADOW_SHADE: 2, ALP_SUN: 3, ALP_SHADE: 4, HAY: 5, PEAR: 6, CHERRY: 7, LIME: 8, POPLAR_SUN: 9, POPLAR_SHADE: 10, WALNUT: 11, ROCK_SUN: 12, ROCK_SHADE: 13, SNOW: 14, WATER: 15, LAKE: 16 };
const isForest = (s) => s === SP.POPLAR_SUN || s === SP.POPLAR_SHADE || s === SP.WALNUT;
const isMeadow = (s) => s >= 1 && s <= 4;
const isField = (s) => s >= 5 && s <= 8;
const isWater = (s) => s === SP.WATER || s === SP.LAKE;

const T = { HOUSE: 0, CHURCH: 1, FIR: 2, TREE: 3, POPLAR: 4, SHEEP: 5, COW: 6, HAY: 7, BIRD: 8 };
const motifs = [];
const occ = new Uint8Array(W * H); // occupancy to avoid overlaps
function free(x, y, r) {
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const xx = Math.round(x + i), yy = Math.round(y + j); if (xx < 0 || yy < 0 || xx >= W || yy >= H || occ[yy * W + xx]) return false; }
  return true;
}
function mark(x, y, r) { for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const xx = Math.round(x + i), yy = Math.round(y + j); if (xx >= 0 && yy >= 0 && xx < W && yy < H) occ[yy * W + xx] = 1; } }
const add = (x, y, type, size, seed) => motifs.push([x, y, type, size, seed]);

// ---------- places & villages ----------
const R = rng(2024);
const places = L.places().filter((p) => p.x > -50 && p.y > -50 && p.x < W + 50 && p.y < H + 50);
const out = [];
for (const p of places) {
  const alt = p.altitude ?? Math.round(elev(p.x, p.y) / 5) * 5;
  out.push({ n: p.name, x: +p.x.toFixed(1), y: +p.y.toFixed(1), a: alt, p: p.priority, k: p.kind, m: p.municipality, d: p.description || '' });
}
// a few natural features, lettered in ebony (altitudes from public summit data)
const FEAT = [
  ['Puigmal', 2.1167, 42.3833, 2910, 'Cim arrodonit que tanca la Cerdanya per llevant; als seus vessants neix el Segre.'],
  ['Carlit', 1.9306, 42.5714, 2921, 'El sostre de la Cerdanya, voltat d’estanys glacials com el de Lanós i les Bulloses.'],
  ['Puigpedrós', 1.7372, 42.4889, 2914, 'El cim més alt de la Baixa Cerdanya, sobre Meranges i els estanys de Malniu.'],
  ['Serra del Cadí', 1.72, 42.305, null, 'La gran muralla de roca calcària que tanca la vall pel sud.'],
  ['Riu Segre', 1.80, 42.385, null, 'Neix sota el Puigmal i travessa tota la plana, de Llívia i Puigcerdà fins a Martinet.'],
];
for (const [n, lng, lat, a, d] of FEAT) {
  let x = L.lngToX(lng), y = L.latToY(lat);
  if (n === 'Riu Segre') { // snap onto the river
    let best = 1e9, bx = x, by = y;
    for (let j = -70; j <= 70; j++) for (let i = -70; i <= 70; i++) if (spAt(x + i, y + j) === SP.WATER) { const dd = i * i + j * j; if (dd < best) { best = dd; bx = x + i; by = y + j; } }
    x = bx; y = by;
  }
  out.push({ n, x: +x.toFixed(1), y: +y.toFixed(1), a: a ?? null, p: 3, k: 'natural', m: '', d });
}
// villages first (they reserve space), biggest first
const vill = places.filter((p) => ['town', 'village', 'hamlet'].includes(p.kind)).sort((a, b) => b.priority - a.priority);
for (const p of vill) {
  const nH = p.priority >= 4 ? 26 : p.priority === 3 ? 10 : p.priority === 2 ? 5 : 2;
  const churches = p.priority >= 4 ? 2 : p.priority >= 2 ? 1 : 0;
  const rad = 3 + Math.sqrt(nH) * 5.2;
  const items = [];
  for (let c = 0; c < churches; c++) items.push(T.CHURCH);
  for (let h = 0; h < nH; h++) items.push(T.HOUSE);
  let placed = 0;
  for (const it of items) {
    const size = it === T.CHURCH ? 15 : 10 + R() * 3;
    for (let tries = 0; tries < 60; tries++) {
      const a = R() * Math.PI * 2, r = (placed === 0 ? 0 : Math.sqrt(R()) * rad * (1 + tries / 60));
      const x = p.x + Math.cos(a) * r * 1.25, y = p.y + Math.sin(a) * r * 0.85;
      if (!inside(x, y) || isWater(spAt(x, y))) continue;
      const fr = Math.round(size * 0.42);
      if (!free(x, y, fr)) continue;
      mark(x, y, fr); add(x, y, it, size, R()); placed++; break;
    }
  }
}
// ---------- poplars along the rivers in the plain ----------
for (let y = 2; y < H - 2; y += 1) for (let x = 2; x < W - 2; x += 1) {
  const s = spAt(x, y); if (s !== SP.WATER) continue;
  if (elev(x, y) > 1300 || R() > 0.035) continue;
  // step to a bank
  const a = R() * Math.PI * 2; let bx = x, by = y;
  for (let k = 0; k < 8; k++) { bx += Math.cos(a) * 1.5; by += Math.sin(a) * 1.5; if (!isWater(spAt(bx, by))) break; }
  bx += Math.cos(a) * 3; by += Math.sin(a) * 3;
  if (isWater(spAt(bx, by)) || !inside(bx, by) || !free(bx, by, 3)) continue;
  mark(bx, by, 3); add(bx, by, T.POPLAR, 9 + R() * 3, R());
}
// ---------- firs: dense along forest edges, sparse inside ----------
for (let y = 4; y < H - 4; y += 3) for (let x = 4; x < W - 4; x += 3) {
  const jx = x + (R() - 0.5) * 3, jy = y + (R() - 0.5) * 3;
  const s = spAt(jx, jy); if (!isForest(s)) continue;
  const d = dEdge(jx, jy);
  const pr = d < 7 ? 0.42 : d < 16 ? 0.12 : 0.035;
  if (R() > pr || !inside(jx, jy)) continue;
  if (elev(jx, jy) > 2350) continue;
  if (!free(jx, jy, 3)) continue;
  mark(jx, jy, 3); add(jx, jy, T.FIR, 8 + R() * 4, R());
}
// ---------- round trees: hedgerows between field parcels, a few in meadows ----------
for (let y = 3; y < H - 3; y += 2) for (let x = 3; x < W - 3; x += 2) {
  const s = spAt(x, y);
  const d = dEdge(x, y);
  let pr = 0;
  if (isField(s) && d < 1.6) pr = 0.05;
  else if (isMeadow(s) && elev(x, y) < 1700) pr = d < 2 ? 0.012 : 0.0025;
  if (!pr || R() > pr || !inside(x, y) || !free(x, y, 3)) continue;
  mark(x, y, 3); add(x, y, T.TREE, 7 + R() * 3, R());
}
// ---------- haystacks on hay fields ----------
for (let y = 3; y < H - 3; y += 4) for (let x = 3; x < W - 3; x += 4) {
  if (spAt(x, y) !== SP.HAY || dEdge(x, y) < 4 || R() > 0.03 || !free(x, y, 3)) continue;
  for (let k = 0; k < 3; k++) { const hx = x + k * 5, hy = y + (R() - 0.5) * 2; if (spAt(hx, hy) === SP.HAY && free(hx, hy, 2)) { mark(hx, hy, 2); add(hx, hy, T.HAY, 5, R()); } }
}
// ---------- flocks on high pastures, cows near villages ----------
function flock(type, n, test, spread, size) {
  let made = 0;
  for (let tries = 0; tries < 20000 && made < n; tries++) {
    const x = 20 + R() * (W - 40), y = 20 + R() * (H - 40);
    if (!inside(x, y) || !test(x, y) || dEdge(x, y) < 10) continue;
    const k = type === T.SHEEP ? 6 + Math.floor(R() * 5) : 3 + Math.floor(R() * 3);
    let put = 0;
    for (let j = 0; j < k * 6 && put < k; j++) {
      const fx = x + (R() - 0.5) * spread, fy = y + (R() - 0.5) * spread * 0.6;
      if (!test(fx, fy) || !free(fx, fy, 2)) continue;
      mark(fx, fy, 2); add(fx, fy, type, size * (0.9 + R() * 0.2), R()); put++;
    }
    if (put >= 3) made++;
  }
}
flock(T.SHEEP, 16, (x, y) => { const s = spAt(x, y); return (s === SP.ALP_SUN || s === SP.ALP_SHADE || s === SP.MEADOW_SUN) && elev(x, y) > 1600 && elev(x, y) < 2300; }, 22, 4.4);
flock(T.COW, 14, (x, y) => { const s = spAt(x, y); return (s === SP.MEADOW_SUN || s === SP.MEADOW_SHADE || s === SP.LIME) && elev(x, y) < 1500; }, 18, 5.2);

// ---------- a few swallows inlaid in the sky ----------
for (const [x, y, sz] of [[840, -150, 26], [890, -118, 20], [930, -170, 22], [1250, -90, 24], [1290, -60, 18], [380, 120, 22], [1700, -10, 20], [1380, 40, 17]]) add(x, y, T.BIRD, sz, R());
// draw order: north first (so southern inlays overlap the ones behind)
motifs.sort((a, b) => a[1] - b[1]);
const buf = new Float32Array(motifs.length * 5);
motifs.forEach((m, i) => buf.set(m, i * 5));
fs.writeFileSync(path.join(OUT, 'motifs.bin'), Buffer.from(buf.buffer));
fs.writeFileSync(path.join(OUT, 'places.json'), JSON.stringify(out));
const cnt = {}; motifs.forEach((m) => (cnt[m[2]] = (cnt[m[2]] || 0) + 1));
console.log('motifs', motifs.length, cnt, 'places', out.length);
