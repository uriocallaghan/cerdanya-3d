// Risografia — offline separation builder.
// Designs a storybook bird's-eye of the Cerdanya directly in ink space (4 riso drums:
// Yellow, Green, Blue, Fluorescent Pink) and writes one greyscale coverage plate per drum
// plus meta.json (label anchors). The halftone, grain, misregistration and multiply are
// simulated at runtime by the WebGL2 shader in public/propostes/riso/.
//
// run from the repo root:  node scripts/propostes/riso/build.mjs [--preview out.png]
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import * as D from './data.mjs';

const OUT = path.join(D.PUB, 'propostes/riso/print');
fs.mkdirSync(OUT, { recursive: true });
const args = process.argv.slice(2);
const PREVIEW = args.includes('--preview') ? args[args.indexOf('--preview') + 1] : null;

// ---------------------------------------------------------------- sheet & projection
const W = 2400, H = 3392;
const TRIM = 104;                      // printable image area inset (paper margin outside)
const CX0 = 240, CX1 = 1120, CY0 = 100, CY1 = 815; // DEM crop (z11 local px)
const S = 2.52;                        // sheet px per DEM px
const ELEV = (55 * Math.PI) / 180, SE = Math.sin(ELEV), CE = Math.cos(ELEV);
const EXAG = 2.8, MPP = 56.4;          // metres per DEM px at this latitude
const MX = 1200 - ((252 + 1105) / 2 - CX0) * S;
const MY = 1470;
const SKIRT = 54;
const projX = (dx) => MX + (dx - CX0) * S;
const projY = (dy, h) => MY + (dy - CY0) * S * SE - ((h - 1000) / MPP) * S * CE * EXAG;

// ---------------------------------------------------------------- helpers
let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const hash2 = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return mix(mix(a, b, u), mix(c, d, u), v);
}
const fbm = (x, y) => vnoise(x, y) * 0.5 + vnoise(x * 2.1 + 7, y * 2.1 + 3) * 0.3 + vnoise(x * 4.3 + 1, y * 4.3 + 9) * 0.2;

function blur(src, w, h, r, passes = 3) {
  let a = Float32Array.from(src), b = new Float32Array(w * h);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) { let acc = 0; const o = y * w;
      for (let x = -r; x <= r; x++) acc += a[o + clamp(x, 0, w - 1)];
      for (let x = 0; x < w; x++) { b[o + x] = acc / (2 * r + 1); acc += a[o + Math.min(x + r + 1, w - 1)] - a[o + Math.max(x - r, 0)]; } }
    for (let x = 0; x < w; x++) { let acc = 0;
      for (let y = -r; y <= r; y++) acc += b[clamp(y, 0, h - 1) * w + x];
      for (let y = 0; y < h; y++) { a[y * w + x] = acc / (2 * r + 1); acc += b[Math.min(y + r + 1, h - 1) * w + x] - b[Math.max(y - r, 0) * w + x]; } }
  }
  return a;
}
function bil(arr, w, h, x, y) {
  x = clamp(x, 0, w - 1.001); y = clamp(y, 0, h - 1.001);
  const xi = x | 0, yi = y | 0, xf = x - xi, yf = y - yi, o = yi * w + xi;
  return (arr[o] * (1 - xf) + arr[o + 1] * xf) * (1 - yf) + (arr[o + w] * (1 - xf) + arr[o + w + 1] * xf) * yf;
}

// ---------------------------------------------------------------- data
console.time('data');
const DW = D.DW, DH = D.DH;
const dem = await D.loadDEM('dem');
const inset = await D.loadDEM('inset');
const maskRaw = new Float32Array(DW * DH);
for (let i = 0; i < DW * DH; i++) maskRaw[i] = inset[i] > 1 ? 1 : 0;
const mask = blur(maskRaw, DW, DH, 1, 2);
// fill outside with a smooth extrapolation so smoothing does not pull edges down
const demF = Float32Array.from(dem);
{ const wsum = blur(maskRaw, DW, DH, 6, 2); const vs = new Float32Array(DW * DH); for (let i = 0; i < DW * DH; i++) vs[i] = maskRaw[i] * dem[i];
  const vb = blur(vs, DW, DH, 6, 2); for (let i = 0; i < DW * DH; i++) if (!maskRaw[i]) demF[i] = wsum[i] > 0.01 ? vb[i] / wsum[i] : 1000; }
const demS = blur(demF, DW, DH, 1, 2);     // gentle smoothing for bold storybook forms
const demSS = blur(demF, DW, DH, 3, 3);    // very smooth: for posterised light bands
const H_ = (x, y) => bil(demS, DW, DH, x, y);
const M_ = (x, y) => bil(mask, DW, DH, x, y);

// sector raster (alta = French/IGN imagery, baixa = Spanish/ICGC imagery) at z12
const munis = D.loadJSON('data/municipalities.geojson');
const IW = DW * 2, IH = DH * 2;
const sectorC = createCanvas(IW, IH), sx2 = sectorC.getContext('2d');
sx2.fillStyle = '#000'; sx2.fillRect(0, 0, IW, IH);
for (const f of munis.features) {
  sx2.fillStyle = f.properties.sector === 'alta' ? '#fff' : '#808080';
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  sx2.beginPath();
  for (const poly of polys) for (const ring of poly) ring.forEach(([lng, lat], i) => {
    const x = D.lx(lng) * 2, y = D.ly(lat) * 2; i ? sx2.lineTo(x, y) : sx2.moveTo(x, y); });
  sx2.fill('evenodd');
}
const sectorD = sx2.getImageData(0, 0, IW, IH).data;
const ortho = await D.loadMosaic('imagery', 12, D.TX0 * 2, D.TY0 * 2, D.NTX * 2, D.NTY * 2);
// per-source luminance statistics -> normalised darkness
const stat = { 1: [], 2: [] };
for (let i = 0; i < IW * IH; i += 7) {
  if (ortho.data[i * 4 + 3] < 250) continue;
  const s = sectorD[i * 4] > 200 ? 1 : sectorD[i * 4] > 60 ? 2 : 0; if (!s) continue;
  stat[s].push((ortho.data[i * 4] + ortho.data[i * 4 + 1] + ortho.data[i * 4 + 2]) / 3);
}
const pct = (a, q) => a[Math.floor(q * (a.length - 1))];
for (const s of [1, 2]) stat[s].sort((a, b) => a - b);
const P = { 1: [pct(stat[1], 0.12), pct(stat[1], 0.45), pct(stat[1], 0.85)], 2: [pct(stat[2], 0.12), pct(stat[2], 0.45), pct(stat[2], 0.85)] };
const dark = new Float32Array(IW * IH), bright = new Float32Array(IW * IH), redd = new Float32Array(IW * IH);
for (let i = 0; i < IW * IH; i++) {
  const s = sectorD[i * 4] > 200 ? 1 : 2;
  const r = ortho.data[i * 4], g = ortho.data[i * 4 + 1], b = ortho.data[i * 4 + 2];
  const L = (r + g + b) / 3, [p10, p50, p85] = P[s];
  dark[i] = clamp((p50 - L) / (p50 - p10));
  bright[i] = clamp((L - p50) / (p85 - p50));
  redd[i] = s === 2 ? clamp((r - g) / 40) : clamp((r - g + 6) / 30);
}
const forestF = blur(dark, IW, IH, 2, 3);
const brightF = blur(bright, IW, IH, 2, 2);
const reddF = blur(redd, IW, IH, 3, 2);
const FOR = (x, y) => bil(forestF, IW, IH, x * 2, y * 2);
const BRI = (x, y) => bil(brightF, IW, IH, x * 2, y * 2);
const RED = (x, y) => bil(reddF, IW, IH, x * 2, y * 2);
console.timeEnd('data');

// ---------------------------------------------------------------- rivers (priority flood + D8)
console.time('rivers');
const N = DW * DH, filled = new Float32Array(N), dir = new Int32Array(N).fill(-1), done = new Uint8Array(N);
{
  // binary heap of indices by filled elevation
  const heap = new Int32Array(N); let hn = 0;
  const less = (a, b) => filled[a] < filled[b];
  const push = (i) => { let k = hn++; heap[k] = i; while (k) { const p = (k - 1) >> 1; if (!less(heap[k], heap[p])) break; [heap[k], heap[p]] = [heap[p], heap[k]]; k = p; } };
  const pop = () => { const top = heap[0]; heap[0] = heap[--hn]; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < hn && less(heap[l], heap[m])) m = l; if (r < hn && less(heap[r], heap[m])) m = r; if (m === k) break; [heap[k], heap[m]] = [heap[m], heap[k]]; k = m; } return top; };
  for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) {
    const i = y * DW + x; if (!maskRaw[i]) continue;
    let edge = x === 0 || y === 0 || x === DW - 1 || y === DH - 1;
    if (!edge) for (let k = 0; k < 8 && !edge; k++) { const nx = x + [1, 1, 0, -1, -1, -1, 0, 1][k], ny = y + [0, 1, 1, 1, 0, -1, -1, -1][k]; if (!maskRaw[ny * DW + nx]) edge = true; }
    if (edge) { filled[i] = dem[i]; done[i] = 1; push(i); }
  }
  const DXk = [1, 1, 0, -1, -1, -1, 0, 1], DYk = [0, 1, 1, 1, 0, -1, -1, -1];
  while (hn) {
    const i = pop(), x = i % DW, y = (i / DW) | 0;
    for (let k = 0; k < 8; k++) {
      const nx = x + DXk[k], ny = y + DYk[k]; if (nx < 0 || ny < 0 || nx >= DW || ny >= DH) continue;
      const j = ny * DW + nx; if (done[j] || !maskRaw[j]) continue;
      filled[j] = Math.max(dem[j], filled[i] + 0.001); dir[j] = i; done[j] = 1; push(j);
    }
  }
}
// accumulation: process from highest filled to lowest
const order = []; for (let i = 0; i < N; i++) if (maskRaw[i]) order.push(i);
order.sort((a, b) => filled[b] - filled[a]);
const acc = new Float32Array(N);
for (const i of order) { acc[i] += 1; if (dir[i] >= 0) acc[dir[i]] += acc[i]; }
// river polylines
const RIV_T = 900;
const isCh = (i) => maskRaw[i] && acc[i] >= RIV_T;
const hasUp = new Uint8Array(N);
for (const i of order) if (isCh(i) && dir[i] >= 0 && isCh(dir[i])) hasUp[dir[i]] = 1;
const visited = new Uint8Array(N), rivers = [];
const heads = order.filter((i) => isCh(i) && !hasUp[i]).sort((a, b) => acc[b] - acc[a]);
for (const h0 of heads) {
  const pts = []; let i = h0;
  while (i >= 0 && isCh(i)) { pts.push([i % DW + 0.5, ((i / DW) | 0) + 0.5, acc[i]]); if (visited[i]) break; visited[i] = 1; i = dir[i]; }
  if (pts.length > 2) rivers.push(pts);
}
function chaikin(p, it) { for (let k = 0; k < it; k++) { const q = [p[0]]; for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1]; q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2] * 0.75 + b[2] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, a[2] * 0.25 + b[2] * 0.75]); } q.push(p[p.length - 1]); p = q; } return p; }
console.timeEnd('rivers');

// water raster in DEM space (TS x resolution)
console.time('water'); console.log('rivers', rivers.length, rivers.reduce((a,r)=>a+r.length,0));
const TS = 4, TW = DW * TS, TH = DH * TS;
const waterC = createCanvas(TW, TH), wc = waterC.getContext('2d');
wc.fillStyle = '#000'; wc.fillRect(0, 0, TW, TH);
wc.lineCap = 'round'; wc.lineJoin = 'round'; wc.strokeStyle = '#fff';
const riverWidth = (a) => clamp(0.9 + 2.7 * Math.log10(a / RIV_T + 1), 0.9, 9); // sheet px
for (const r of rivers) {
  const p = chaikin(r, 3);
  for (let i = 0; i < p.length - 1; i += 1) {
    wc.lineWidth = (riverWidth(p[i][2]) / S) * TS;
    wc.beginPath(); wc.moveTo(p[i][0] * TS, p[i][1] * TS); wc.lineTo(p[i + 1][0] * TS, p[i + 1][1] * TS); wc.stroke();
  }
}
// lakes: flat high basins + the Estany de Puigcerdà
{
  const flat = new Float32Array(N);
  for (let y = 2; y < DH - 2; y++) for (let x = 2; x < DW - 2; x++) {
    const i = y * DW + x; if (!maskRaw[i] || dem[i] < 1500) continue;
    let mn = 1e9, mx = -1e9; for (let k = -1; k <= 1; k++) for (let l = -1; l <= 1; l++) { const v = dem[i + k * DW + l]; mn = Math.min(mn, v); mx = Math.max(mx, v); }
    if (mx - mn < 1.2 && filled[i] - dem[i] < 0.5 && dark[(y * 2) * IW + x * 2] > 0.5) flat[i] = 1;
  }
  const fb = blur(flat, DW, DH, 1, 2);
  wc.fillStyle = '#fff';
  for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) if (fb[y * DW + x] > 0.55) { wc.beginPath(); wc.arc((x + 0.5) * TS, (y + 0.5) * TS, TS * 0.95, 0, 7); wc.fill(); }
  const ex = D.lx(1.9248) * TS, ey = D.ly(42.4357) * TS;
  wc.beginPath(); wc.ellipse(ex, ey, TS * 2.6, TS * 2.0, 0.3, 0, 7); wc.fill();
}
const waterD = wc.getImageData(0, 0, TW, TH).data;
const waterA = new Float32Array(TW * TH); for (let i = 0; i < TW * TH; i++) waterA[i] = waterD[i * 4] / 255;
console.timeEnd('water');
const WAT = (x, y) => bil(waterA, TW, TH, x * TS - 0.5, y * TS - 0.5);

// ---------------------------------------------------------------- G-buffer (front-to-back march)
console.time('gbuf');
const GX = new Float32Array(W * H).fill(-1), GY = new Float32Array(W * H), GK = new Uint8Array(W * H), GD = new Float32Array(W * H);
// GK: 0 none, 1 terrain, 2 skirt
let mapTop = H, mapBot = 0;
for (let px = 0; px < W; px++) {
  const dx = (px + 0.5 - MX) / S + CX0; if (dx < CX0 || dx > CX1) continue;
  let ymin = 1e9, prevIn = false;
  for (let dy = CY1; dy >= CY0; dy -= 0.18) {
    const inside = M_(dx, dy) > 0.5;
    if (!inside) { prevIn = false; continue; }
    const h = H_(dx, dy), y = projY(dy, h);
    if (!prevIn) {
      const yb = Math.min(y + SKIRT, ymin);
      for (let py = Math.ceil(y - 0.5); py + 0.5 < yb; py++) { if (py < 0 || py >= H) continue; const o = py * W + px; GX[o] = dx; GY[o] = dy; GK[o] = 2; GD[o] = (py + 0.5 - y) / SKIRT; mapBot = Math.max(mapBot, py); }
      ymin = Math.min(ymin, y); prevIn = true; continue;
    }
    for (let py = Math.ceil(y - 0.5); py + 0.5 < ymin; py++) { if (py < 0 || py >= H) continue; const o = py * W + px; GX[o] = dx; GY[o] = dy; GK[o] = 1; mapTop = Math.min(mapTop, py); mapBot = Math.max(mapBot, py); }
    ymin = Math.min(ymin, y); prevIn = true;
  }
}
console.timeEnd('gbuf');
console.log('map extent y', mapTop, mapBot);

// ---------------------------------------------------------------- recipes  [Y, G, B, P]
const R = {
  paper: [0, 0, 0, 0],
  meadowLit: [0.9, 0.48, 0.0, 0.0], meadowMid: [0.95, 0.75, 0.02, 0.0], meadowSh: [0.45, 1.0, 0.24, 0.0],
  alpLit: [0.88, 0.12, 0.0, 0.14], alpMid: [0.92, 0.36, 0.04, 0.12], alpSh: [0.35, 0.72, 0.42, 0.1],
  rockLit: [0.08, 0.0, 0.12, 0.22], rockMid: [0.1, 0.0, 0.3, 0.32], rockSh: [0.0, 0.0, 0.56, 0.44],
  snowLit: [0, 0, 0, 0], snowSh: [0, 0, 0.26, 0.06],
  forLit: [0.6, 1.0, 0.14, 0.0], forSh: [0.0, 1.0, 0.75, 0.1],
  water: [0, 0.15, 1, 0], waterLight: [0, 0, 0.5, 0],
  hedge: [0.25, 1.0, 0.55, 0.0],
};
const FIELDS = [
  { a: [1, 0.3, 0, 0] }, { a: [1, 0, 0, 0.12] }, { a: [1, 0.6, 0, 0] }, { a: [0.4, 1, 0.1, 0] }, { a: [1, 0.3, 0, 0], b: [0.5, 1, 0.1, 0] },
  { a: [1, 0, 0, 0.1], b: [1, 0, 0, 0.4] }, { a: [1, 0.15, 0, 0.3] }, { a: [0.85, 0, 0.06, 0.55] }, { a: [1, 0.45, 0, 0] }, { a: [0.7, 1, 0.25, 0] },
  { a: [1, 0.6, 0, 0], b: [1, 0.22, 0, 0] }, { a: [1, 0.36, 0, 0] }, { a: [0.55, 1, 0.12, 0], b: [1, 0.5, 0, 0] }, { a: [1, 0.05, 0, 0.02] },
];
const lerpR = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t), mix(a[3], b[3], t)];
function tone3(lit, mid, sh, l) { const t1 = sstep(0.55, 0.6, l), t2 = sstep(0.8, 0.85, l); return lerpR(lerpR(sh, mid, t1), lit, t2); }

// field voronoi in DEM space
function fieldAt(x, y) {
  // anisotropic jittered grid: cells 7 x 5 DEM px, rotated
  const ang = 0.5, ca = Math.cos(ang), sa = Math.sin(ang);
  const u = (x * ca + y * sa) / 9.0, v = (-x * sa + y * ca) / 6.4;
  const ui = Math.floor(u), vi = Math.floor(v);
  let d1 = 9, d2 = 9, id = 0, cu = 0, cv = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = ui + i + 0.15 + 0.7 * hash2(ui + i, vi + j), cy = vi + j + 0.15 + 0.7 * hash2(vi + j + 91, ui + i + 17);
    const dd = Math.hypot((u - cx) * 1.0, (v - cy) * 1.0);
    if (dd < d1) { d2 = d1; d1 = dd; id = (ui + i) * 7919 + (vi + j) * 104729; cu = cx; cv = cy; } else if (dd < d2) d2 = dd;
  }
  return { id, edge: d2 - d1 };
}


// ---------------------------------------------------------------- base pass (per pixel, ink space)
console.time('shade');
const INK = [new Float32Array(W * H), new Float32Array(W * H), new Float32Array(W * H), new Float32Array(W * H)];
const put = (o, r) => { INK[0][o] = r[0]; INK[1][o] = r[1]; INK[2][o] = r[2]; INK[3][o] = r[3]; };
const LIGHT = (() => { const v = [-0.6, 0.45, 0.66]; const l = Math.hypot(...v); return v.map((c) => c / l); })();
const LEX = 1.6;
function lightAt(arr, x, y) {
  const hx = (bil(arr, DW, DH, x + 1, y) - bil(arr, DW, DH, x - 1, y)) / 2 / MPP * LEX;
  const hy = (bil(arr, DW, DH, x, y + 1) - bil(arr, DW, DH, x, y - 1)) / 2 / MPP * LEX;
  const nl = Math.hypot(hx, hy, 1);
  return { l: (-hx * LIGHT[0] - hy * LIGHT[1] + LIGHT[2]) / nl, slope: Math.hypot(hx, hy) / LEX };
}
const HZ = 1545; // horizon line (sky fades to paper below)
function terrainRecipe(dx, dy) {
  const h = H_(dx, dy);
  const { l: lS } = lightAt(demSS, dx, dy);
  const { l: lD, slope } = lightAt(demS, dx, dy);
  const l = lS * 0.7 + lD * 0.3;
  const n1 = fbm(dx / 9, dy / 9), n2 = fbm(dx / 3.5 + 40, dy / 3.5);
  // base meadow / alpine
  let r = tone3(R.meadowLit, R.meadowMid, R.meadowSh, l);
  const aw = sstep(1880, 1960, h + (n1 - 0.5) * 220);
  if (aw > 0) r = lerpR(r, tone3(R.alpLit, R.alpMid, R.alpSh, l), aw);
  // patchwork fields on the plain and gentle lower slopes
  const pw = (1 - sstep(1235, 1265, h + (n1 - 0.5) * 120)) * (1 - sstep(0.085, 0.11, slope));
  if (pw > 0) {
    const f = fieldAt(dx, dy);
    const k = Math.floor(hash2(f.id, 3) * FIELDS.length), F = FIELDS[k];
    let fr = F.a;
    if (F.b) { const a = hash2(f.id, 5) * Math.PI; const s = (dx * Math.cos(a) + dy * Math.sin(a)) * 1.3; const fr2 = s - Math.floor(s); fr = lerpR(F.a, F.b, sstep(0.42, 0.5, fr2) * (1 - sstep(0.92, 1.0, fr2))); }
    if (l < 0.62) fr = [fr[0], fr[1], fr[2] + 0.22, fr[3]];
    const hedge = hash2(f.id, 11) < 0.45;
    const ew = sstep(0.035, 0.07, f.edge);
    fr = lerpR(hedge ? R.hedge : [0.2, 0.0, 0, 0.0], fr, ew);
    r = lerpR(r, fr, pw);
  }
  // forest
  const fw = sstep(0.42, 0.5, FOR(dx, dy) + (n2 - 0.5) * 0.25) * (1 - sstep(2150, 2230, h + (n1 - 0.5) * 160)) * (1 - pw * 0.85);
  if (fw > 0) r = lerpR(r, lerpR(R.forSh, R.forLit, sstep(0.66, 0.72, l)), fw);
  // rock and scree
  const rw = Math.max(sstep(2280, 2400, h + (n1 - 0.5) * 260) * sstep(0.2, 0.3, BRI(dx, dy) + slope * 0.4 + (n2 - 0.5) * 0.3), sstep(0.95, 1.1, slope));
  if (rw > 0) r = lerpR(r, tone3(R.rockLit, R.rockMid, R.rockSh, l), rw);
  // snow on the highest crests and shaded gullies
  const snowline = 2560 - (0.62 - l) * 420 + (n2 - 0.5) * 140;
  const sw = sstep(snowline - 12, snowline + 12, h);
  if (sw > 0) r = lerpR(r, l > 0.6 ? R.snowLit : R.snowSh, sw);
  // water
  const ww = sstep(0.38, 0.62, WAT(dx, dy));
  if (ww > 0) r = lerpR(r, R.water, ww);
  // drifting cloud shadows (overprint)
  const cs = sstep(0.68, 0.72, fbm(dx / 40 + 3.3, dy / 28 + 1.7));
  if (cs > 0) r = [r[0], r[1], r[2] + 0.18 * cs, r[3]];
  return { r, h, fw, pw, rw, aw, sw, ww, slope, l };
}
const STRATA = [[1, 0, 0, 0.4], [0.7, 0, 0.15, 0.75], [1, 0.1, 0, 0.25], [0.5, 0, 0.35, 0.8], [0.9, 0.05, 0.1, 0.55]];
const TERR = new Float32Array(W * H); // cache flags for sprite placement: fields etc.
for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
  const o = py * W + px;
  if (GK[o] === 1) { put(o, terrainRecipe(GX[o], GY[o]).r); continue; }
  if (GK[o] === 2) {
    const t = GD[o], dx = GX[o];
    const grass = 0.1 + 0.05 * vnoise(dx * 0.7, 3);
    let r;
    if (t < grass) r = [1, 1, 0.2, 0];
    else { const b = Math.floor((t - grass) * 5.2 + 0.35 * Math.sin(dx * 0.21) + 0.2 * vnoise(dx * 0.5, t * 9)); r = STRATA[((b % 5) + 5) % 5].slice(); r[2] += t * 0.2;
      if (hash2(px >> 2, py >> 2) < 0.04) r = [0.3, 0, 0.6, 0.7]; }
    const cut = 1 - 0.12 * vnoise(dx * 0.9, 7);
    if (t > cut) r = [0, 0, 0, 0];
    put(o, r); continue;
  }
}
console.timeEnd('shade');

// ---------------------------------------------------------------- sky (per pixel, behind everything)
console.time('sky');
const SUN = { x: 1950, y: 840, r: 92 };
// cumulus definitions: circles relative to cloud anchor
function makeCloud(cx, cy, w, hgt, n, sd) {
  seed = sd; const c = [];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, x = cx + (t - 0.5) * w * 0.9 + (rnd() - 0.5) * w * 0.08;
    const bell = Math.sin(Math.PI * t);
    const r = hgt * (0.25 + 0.55 * bell * (0.7 + 0.5 * rnd()));
    c.push([x, cy - r * 0.55 - bell * hgt * 0.35 * rnd(), r]);
  }
  for (let i = 0; i < n / 2; i++) { const t = 0.2 + 0.6 * rnd(); c.push([cx + (t - 0.5) * w * 0.8, cy - hgt * (0.55 + 0.4 * Math.sin(Math.PI * t)) * (0.8 + 0.3 * rnd()), hgt * (0.25 + 0.2 * rnd())]); }
  return { c, base: cy, x0: cx - w / 2 - hgt, x1: cx + w / 2 + hgt, y0: cy - hgt * 2.2 };
}
const CLOUDS = [
  makeCloud(560, 1065, 620, 150, 9, 7), makeCloud(1650, 1015, 520, 125, 8, 21), makeCloud(2120, 1205, 300, 70, 6, 5),
  makeCloud(250, 745, 260, 60, 5, 33), makeCloud(1190, 815, 300, 64, 6, 44), makeCloud(1430, 1265, 260, 56, 5, 61),
];
function cloudAt(x, y) {
  for (const cl of CLOUDS) {
    if (x < cl.x0 || x > cl.x1 || y < cl.y0 || y > cl.base + 2) continue;
    let ins = -1e9, top = -1e9;
    for (const [cx, cy, r] of cl.c) {
      ins = Math.max(ins, r - Math.hypot(x - cx, y - cy));
      top = Math.max(top, r * 0.9 - Math.hypot(x - cx + r * 0.13, y - cy + r * 0.2));
    }
    if (ins <= -0.5) continue;
    const a = clamp(ins + 0.5) * clamp(cl.base - y + 0.5);
    if (a <= 0) continue;
    const belly = cl.base - (cl.base - cl.y0) * 0.24 + 7 * Math.sin(x * 0.045) + 4 * Math.sin(x * 0.13);
    const lit = clamp(top + 0.5) * clamp(belly - y + 0.5);
    const baseBand = sstep(cl.base - 18, cl.base - 16, y);
    let r = lerpR([0, 0, 0.3, 0.26], [0, 0, 0, 0], lit);
    r = lerpR(r, [0, 0, 0.46, 0.34], baseBand * (1 - lit));
    return { r, a };
  }
  return null;
}
// distant ranges along the horizon (outside the valley, pale, graphic peaks)
const RANGES = [0, 1].map((k) => {
  seed = 500 + k * 77; const pk = [];
  for (let x = TRIM - 200; x < W - TRIM + 200; x += (k ? 150 : 210) + rnd() * (k ? 120 : 170)) {
    const tall = rnd();
    pk.push({ x, y: HZ - (k ? 90 : 170) - tall * (k ? 110 : 190), s: 0.55 + rnd() * 0.5, cap: 18 + tall * 40, snow: tall > 0.35 });
  }
  return pk;
});
function rangeAt(px, k) {
  let best = 1e9, bp = null;
  for (const p of RANGES[k]) { const y = p.y + Math.abs(px - p.x) * p.s + 3 * vnoise(px / 9, k * 5 + p.x); if (y < best) { best = y; bp = p; } }
  return [best, bp];
}
for (let py = TRIM; py < Math.min(H - TRIM, HZ + 420); py++) for (let px = TRIM; px < W - TRIM; px++) {
  const o = py * W + px; if (GK[o]) continue;
  const yN = (py - TRIM) / (HZ - TRIM);
  let r = [0.06 * sstep(0.55, 1.0, yN), 0, mix(0.86, 0.3, Math.pow(clamp(yN), 0.85)), mix(0.08, 0.0, clamp(yN))];
  // far ranges: faceted graphic peaks (lit west faces, shaded east faces), snow caps
  for (const k of [0, 1]) {
    const [ry, pk0] = rangeAt(px, k);
    if (py > ry - 0.5) {
      const a = clamp(py - ry + 0.5);
      let pk = pk0, bd = 1e9;
      for (const p of RANGES[k]) { const d = py - (p.y + Math.abs(px - p.x) * p.s); if (d >= -1 && d < bd) { bd = d; pk = p; } }
      const deep = py - ry > 46 + 50 * vnoise(px / 40, k + 3);
      const lit = deep || px < pk.x + (py - pk.y) * 0.3 + 5 * Math.sin((py - pk.y) * 0.05);
      let m = k === 0 ? (lit ? [0, 0, 0.22, 0.08] : [0, 0, 0.36, 0.16]) : (lit ? [0.08, 0.16, 0.34, 0.0] : [0, 0.2, 0.52, 0.08]);
      if (pk.snow && py < pk.y + pk.cap + 9 * Math.sin((px - pk.x) * 0.11) + 5 * vnoise(px / 7, k)) m = lit ? [0, 0, 0, 0] : (k === 0 ? [0, 0, 0.13, 0.04] : [0, 0.03, 0.2, 0.04]);
      r = lerpR(r, m, a);
    }
  }
  // sun
  const ds = Math.hypot(px - SUN.x, py - SUN.y);
  if (ds < SUN.r + 1) r = lerpR(r, ds < SUN.r - 18 ? [1, 0, 0, 0.1] : [1, 0, 0, 0.32], clamp(SUN.r - ds + 0.5));
  else if (ds < SUN.r + 110) {
    const ang = Math.atan2(py - SUN.y, px - SUN.x), k = 16, seg = (ang / (2 * Math.PI)) * k, f = Math.abs(seg - Math.round(seg));
    const len = Math.round(seg) % 2 ? 70 : 105;
    const wdt = 0.16 * (1 - (ds - SUN.r) / (len + 20));
    if (ds > SUN.r + 18 && ds < SUN.r + 18 + len) r = lerpR(r, [0.9, 0, 0, 0.05], clamp((wdt - f) * ds * 0.5 + 0.5));
  }
  const c = cloudAt(px, py);
  if (c) r = lerpR(r, c.r, c.a);
  // fade the sky into bare paper below the horizon
  const fade = 1 - sstep(HZ - 40, HZ + 380, py);
  put(o, [r[0] * fade, r[1] * fade, r[2] * fade, r[3] * fade]);
}
console.timeEnd('sky');

// ---------------------------------------------------------------- canvases: A = (Y,G,B)  P = (pink)
const cA = createCanvas(W, H), A = cA.getContext('2d');
const cP = createCanvas(W, H), Pk = cP.getContext('2d');
{
  const ia = A.createImageData(W, H), ip = Pk.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    ia.data[i * 4] = clamp(INK[0][i]) * 255; ia.data[i * 4 + 1] = clamp(INK[1][i]) * 255; ia.data[i * 4 + 2] = clamp(INK[2][i]) * 255; ia.data[i * 4 + 3] = 255;
    ip.data[i * 4] = clamp(INK[3][i]) * 255; ip.data[i * 4 + 3] = 255;
  }
  A.putImageData(ia, 0, 0); Pk.putImageData(ip, 0, 0);
}
const col3 = (r) => `rgb(${Math.round(clamp(r[0]) * 255)},${Math.round(clamp(r[1]) * 255)},${Math.round(clamp(r[2]) * 255)})`;
const colP = (r) => `rgb(${Math.round(clamp(r[3]) * 255)},0,0)`;
// paint a path in ink space. mode 'knock' replaces all four inks, 'over' adds (overprint)
function paint(r, fn, mode = 'knock', stroke = 0) {
  for (const [ctx, c] of [[A, col3(r)], [Pk, colP(r)]]) {
    ctx.globalCompositeOperation = mode === 'over' ? 'lighter' : 'source-over';
    ctx.beginPath(); fn(ctx);
    if (stroke) { ctx.strokeStyle = c; ctx.lineWidth = stroke; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(); }
    else { ctx.fillStyle = c; ctx.fill(); }
  }
}
function text(r, str, x, y, font, opts = {}) {
  for (const [ctx, c] of [[A, col3(r)], [Pk, colP(r)]]) {
    ctx.globalCompositeOperation = opts.mode === 'over' ? 'lighter' : 'source-over';
    ctx.font = font; ctx.textAlign = opts.align || 'left'; ctx.textBaseline = opts.base || 'alphabetic';
    if (opts.spacing) ctx.letterSpacing = opts.spacing + 'px'; else ctx.letterSpacing = '0px';
    if (opts.stroke) { ctx.strokeStyle = c; ctx.lineWidth = opts.stroke; ctx.lineJoin = 'round'; ctx.strokeText(str, x, y); }
    else { ctx.fillStyle = c; ctx.fillText(str, x, y); }
  }
}

// ---------------------------------------------------------------- sprites on the terrain
const visible = (dx, dy, sx, sy) => {
  const px = Math.round(sx), py = Math.round(sy) - 1; if (px < 0 || py < 0 || px >= W || py >= H) return false;
  const o = py * W + px; return GK[o] === 1 && Math.abs(GY[o] - dy) < 1.4;
};
const sprites = [];
console.time('sprites');
// trees: rows on the forested slopes
seed = 99;
for (let dy = CY0; dy < CY1; dy += 2.3) {
  const row = Math.round(dy / 2.3);
  for (let dx = CX0 + (row % 2) * 1.5; dx < CX1; dx += 3.0) {
    const x = dx + (rnd() - 0.5) * 0.9, y = dy + (rnd() - 0.5) * 0.6;
    if (M_(x, y) < 0.6) continue;
    const t = terrainRecipe(x, y);
    if (t.fw < 0.55 || t.ww > 0.1 || t.rw > 0.5 || t.sw > 0.1) continue;
    const sx = projX(x), sy = projY(y, t.h);
    if (!visible(x, y, sx, sy)) continue;
    const decid = t.h < 1350 && rnd() < 0.55;
    const k = 1.12 * (1 - clamp((t.h - 1200) / 1200) * 0.35) * (0.85 + 0.3 * rnd());
    sprites.push({ type: decid ? 'oak' : 'fir', sx, sy, k, l: t.l, v: rnd() });
  }
}
// poplars along the rivers on the plain
for (const r of rivers) {
  if (r[0][2] < 2500) continue;
  const p = chaikin(r, 2);
  for (let i = 0; i < p.length; i += 3) {
    if (rnd() < 0.45) continue;
    const side = rnd() < 0.5 ? -1 : 1;
    const x = p[i][0] + side * 0.9, y = p[i][1] + (rnd() - 0.5) * 0.5;
    const h = H_(x, y); if (h > 1250 || WAT(x, y) > 0.3) continue;
    const sx = projX(x), sy = projY(y, h); if (!visible(x, y, sx, sy)) continue;
    sprites.push({ type: 'poplar', sx, sy, k: 0.9 + 0.3 * rnd(), v: rnd() });
  }
}
// villages
const places = D.loadJSON('data/places.geojson').features;
const ROOFS = [[1, 0, 0, 1], [1, 0, 0, 1], [0.75, 0, 0.0, 1], [0.15, 0.0, 0.0, 1], [0, 0.2, 0.85, 0.5]];
const meta = { W, H, places: [], peaks: [] };
for (const f of places) {
  const p = f.properties, [lng, lat] = f.geometry.coordinates;
  const x0 = D.lx(lng), y0 = D.ly(lat);
  if (x0 < CX0 || x0 > CX1 || y0 < CY0 || y0 > CY1) continue;
  const prio = p.priority, n = p.kind === 'neighbourhood' ? 2 : [0, 3, 8, 15, 34][prio];
  const rad = [0, 1.2, 1.9, 2.6, 4.6][prio];
  const hc = H_(x0, y0), scx = projX(x0), scy = projY(y0, hc);
  // little village ground
  sprites.push({ type: 'ground', sx: scx, sy: scy - 0.01, rx: rad * S * 1.1 + 5, ry: rad * S * SE * 1.1 + 3.5 });
  seed = (Math.abs(Math.round(lng * 1e5)) * 31 + Math.round(lat * 1e5)) >>> 0;
  let top = scy, placed = 0;
  for (let k = 0, tries = 0; k < n && tries < n * 12; tries++) {
    const a = rnd() * Math.PI * 2, rr = rad * Math.sqrt(rnd());
    const x = k === 0 ? x0 : x0 + Math.cos(a) * rr, y = k === 0 ? y0 : y0 + Math.sin(a) * rr * 0.85;
    const t = terrainRecipe(x, y); if (t.ww > 0.2 || t.slope > 0.5) continue;
    const sx = projX(x), sy = projY(y, t.h); if (!visible(x, y, sx, sy) && k) continue;
    const church = k === 0 && prio >= 2;
    sprites.push({ type: church ? 'church' : 'house', sx, sy, k: 1.45 * (prio >= 3 ? 1.05 : 0.95) * (0.85 + 0.3 * rnd()), roof: ROOFS[Math.floor(rnd() * ROOFS.length)], v: rnd(), flip: rnd() < 0.5 });
    top = Math.min(top, sy - (church ? 40 : 20)); k++; placed++;
  }
  const alt = p.altitude ?? Math.round(bil(dem, DW, DH, x0, y0) / 5) * 5;
  meta.places.push({ name: p.name, prio, kind: p.kind, x: +scx.toFixed(1), y: +top.toFixed(1), ay: +scy.toFixed(1), alt, desc: p.description, muni: p.municipality, vis: visible(x0, y0, scx, scy) });
}
// peaks (local maxima near known summits)
for (const [name, lng, lat, alt] of [['Puigmal', 2.1167, 42.3833, 2910], ['Carlit', 1.9325, 42.5706, 2921], ['Puigpedrós', 1.8097, 42.4919, 2914], ['Tossa Plana de Lles', 1.6806, 42.4975, 2916], ['Tosa d\'Alp', 1.8853, 42.3197, 2531], ['Cambra d\'Ase', 2.1353, 42.4386, 2750]]) {
  let bx = D.lx(lng), by = D.ly(lat), bh = -1;
  for (let y = by - 12; y <= by + 12; y++) for (let x = bx - 12; x <= bx + 12; x++) { if (M_(x, y) < 0.7) continue; const h = bil(dem, DW, DH, x, y); if (h > bh) { bh = h; bx = x; by = y; } }
  if (bh < 0) { console.log('peak outside', name); continue; }
  meta.peaks.push({ name, alt, x: +projX(bx).toFixed(1), y: +projY(by, H_(bx, by)).toFixed(1) });
}
{ // the Cadí: label on the front (southern) ridge
  const bx = D.lx(1.70); let by = CY1; while (by > CY0 && M_(bx, by) < 0.7) by--;
  by -= 3; meta.peaks.push({ name: 'Serra del Cadí', alt: 2648, x: +projX(bx).toFixed(1), y: +projY(by, H_(bx, by)).toFixed(1), range: true });
}
// flocks of sheep on the high pastures, cows on the lower meadows, haystacks in the fields
function scatter(count, test, make) {
  let made = 0;
  for (let tries = 0; made < count && tries < count * 400; tries++) {
    const x = CX0 + rnd() * (CX1 - CX0), y = CY0 + rnd() * (CY1 - CY0);
    if (M_(x, y) < 0.8) continue;
    const t = terrainRecipe(x, y); if (!test(t)) continue;
    make(x, y, t); made++;
  }
}
seed = 777;
scatter(34, (t) => t.h > 1650 && t.h < 2350 && t.fw < 0.2 && t.rw < 0.2 && t.sw < 0.1 && t.ww < 0.1 && t.slope < 0.5 && t.pw < 0.2, (x0, y0) => {
  const n = 6 + Math.floor(rnd() * 9);
  for (let i = 0; i < n; i++) {
    const x = x0 + (rnd() - 0.5) * 3.2, y = y0 + (rnd() - 0.5) * 2.2, h = H_(x, y), sx = projX(x), sy = projY(y, h);
    if (visible(x, y, sx, sy) && WAT(x, y) < 0.2) sprites.push({ type: 'sheep', sx, sy, k: 1.25 + 0.25 * rnd(), flip: rnd() < 0.5 });
  }
  if (rnd() < 0.25) { const h = H_(x0 + 1.8, y0 + 1); sprites.push({ type: 'shepherd', sx: projX(x0 + 1.8), sy: projY(y0 + 1, h), k: 1 }); }
});
scatter(26, (t) => t.h > 1120 && t.h < 1700 && t.fw < 0.2 && t.ww < 0.1 && t.slope < 0.3, (x0, y0) => {
  const n = 2 + Math.floor(rnd() * 4);
  for (let i = 0; i < n; i++) {
    const x = x0 + (rnd() - 0.5) * 3, y = y0 + (rnd() - 0.5) * 2, h = H_(x, y), sx = projX(x), sy = projY(y, h);
    if (visible(x, y, sx, sy) && WAT(x, y) < 0.2) sprites.push({ type: 'cow', sx, sy, k: 1.3 + 0.2 * rnd(), flip: rnd() < 0.5, v: rnd() });
  }
});
scatter(70, (t) => t.pw > 0.8 && t.ww < 0.1 && t.fw < 0.2, (x0, y0) => {
  const n = 1 + Math.floor(rnd() * 4), round = rnd() < 0.6;
  for (let i = 0; i < n; i++) {
    const x = x0 + i * 1.3 + rnd() * 0.3, y = y0 + (rnd() - 0.5) * 0.5, h = H_(x, y), sx = projX(x), sy = projY(y, h);
    if (visible(x, y, sx, sy)) sprites.push({ type: round ? 'bale' : 'stack', sx, sy, k: 1.25 + 0.25 * rnd() });
  }
});
console.timeEnd('sprites');
console.log('sprites', sprites.length);

// ---------------------------------------------------------------- sprite painters
const SHADOW = [0, 0, 0.38, 0.0];
const FIR_LIT = [[1, 0.62, 0.0, 0.0], [1, 0.48, 0.0, 0], [0.85, 0.75, 0.1, 0]];
const FIR_SH = [0.0, 1.0, 0.62, 0.08];
function fir(s) {
  const hh = 17 * s.k, ww = 10.5 * s.k, x = s.sx, y = s.sy;
  paint(SHADOW, (c) => c.ellipse(x + ww * 0.45, y - 0.5, ww * 0.62, ww * 0.2, -0.15, 0, 7), 'over');
  paint([0.5, 0.15, 0.3, 0.6], (c) => c.rect(x - ww * 0.07, y - hh * 0.16, ww * 0.14, hh * 0.16));
  const body = (c) => { c.moveTo(x - ww / 2, y - hh * 0.2); c.quadraticCurveTo(x - ww * 0.36, y - hh * 0.66, x, y - hh); c.quadraticCurveTo(x + ww * 0.36, y - hh * 0.66, x + ww / 2, y - hh * 0.2); c.bezierCurveTo(x + ww * 0.42, y - hh * 0.06, x - ww * 0.42, y - hh * 0.06, x - ww / 2, y - hh * 0.2); };
  paint(FIR_SH, body);
  const lit = (c) => { c.moveTo(x - ww / 2, y - hh * 0.2); c.quadraticCurveTo(x - ww * 0.36, y - hh * 0.66, x, y - hh); c.quadraticCurveTo(x - ww * 0.04, y - hh * 0.5, x + ww * 0.06, y - hh * 0.1); c.bezierCurveTo(x - ww * 0.2, y - hh * 0.08, x - ww * 0.42, y - hh * 0.1, x - ww / 2, y - hh * 0.2); };
  paint(s.l < 0.6 ? [0.55, 0.95, 0.25, 0] : FIR_LIT[Math.floor(s.v * 3)], lit);
}
function oak(s) {
  const r = 5.6 * s.k, x = s.sx, y = s.sy;
  paint(SHADOW, (c) => c.ellipse(x + r * 0.8, y - 0.5, r * 1.05, r * 0.36, 0, 0, 7), 'over');
  paint([0.5, 0.15, 0.3, 0.6], (c) => c.rect(x - 0.9, y - r * 0.9, 1.8, r * 0.9));
  paint([0.15, 1.0, 0.5, 0.0], (c) => c.arc(x, y - r * 1.55, r, 0, 7));
  paint(s.v < 0.5 ? [1, 0.5, 0.0, 0] : [0.9, 0.62, 0.0, 0], (c) => c.arc(x - r * 0.2, y - r * 1.72, r * 0.72, 0, 7));
}
function poplar(s) {
  const x = s.sx, y = s.sy, hh = 18 * s.k, ww = 5 * s.k;
  paint(SHADOW, (c) => c.ellipse(x + ww, y - 0.5, ww * 1.2, ww * 0.3, 0, 0, 7), 'over');
  paint([0.2, 1.0, 0.5, 0.0], (c) => c.ellipse(x, y - hh * 0.55, ww / 2, hh * 0.48, 0, 0, 7));
  paint([1, 0.5, 0.0, 0], (c) => c.ellipse(x - ww * 0.14, y - hh * 0.6, ww * 0.3, hh * 0.4, 0, 0, 7));
}
const WALL = [0.12, 0, 0, 0.04], WALL_SH = [0.1, 0, 0.42, 0.16], DOOR = [0.2, 0.3, 1, 0.6];
function house(s) {
  const k = s.k, x = s.sx, y = s.sy, w = 9.5 * k, h = 6.5 * k, g = 4.2 * k, d = 4.2 * k, e = 2.6 * k;
  const L = x - w / 2, Rr = x + w / 2;
  paint(SHADOW, (c) => c.ellipse(x + w * 0.55, y - 1, w * 0.9, 2.2 * k, 0, 0, 7), 'over');
  paint(WALL_SH, (c) => { c.moveTo(Rr, y); c.lineTo(Rr + d, y - e); c.lineTo(Rr + d, y - h - e); c.lineTo(Rr, y - h); c.closePath(); });
  paint(WALL, (c) => { c.moveTo(L, y); c.lineTo(Rr, y); c.lineTo(Rr, y - h); c.lineTo(x, y - h - g); c.lineTo(L, y - h); c.closePath(); });
  const roof = s.roof, roofSh = [roof[0] * 0.7, roof[1], roof[2] + 0.25, Math.min(1, roof[3] + 0.05)];
  paint(roof, (c) => { c.moveTo(x, y - h - g - 0.6); c.lineTo(x + d, y - h - g - e - 0.6); c.lineTo(Rr + d + 1, y - h - e + 0.6); c.lineTo(Rr + 1, y - h + 0.6); c.closePath(); });
  paint(roofSh, (c) => { c.moveTo(L - 1, y - h + 0.8); c.lineTo(x, y - h - g - 0.8); c.lineTo(Rr + 1, y - h + 0.8); }, 'knock', 1.5 * k);
  paint(DOOR, (c) => c.rect(x - 0.9 * k, y - 3 * k, 1.8 * k, 3 * k));
  if (k > 0.95) paint(DOOR, (c) => { c.rect(L + 1.4 * k, y - h + 1.2 * k, 1.3 * k, 1.3 * k); c.rect(Rr - 2.7 * k, y - h + 1.2 * k, 1.3 * k, 1.3 * k); });
}
function church(s) {
  const k = s.k, x = s.sx, y = s.sy;
  house({ ...s, sx: x + 5 * k, k: k * 1.15, roof: [0.85, 0, 0, 0.92] });
  const w = 5.2 * k, h = 17 * k, d = 2.8 * k, e = 1.8 * k, L = x - w / 2, Rr = x + w / 2;
  paint(WALL_SH, (c) => { c.moveTo(Rr, y); c.lineTo(Rr + d, y - e); c.lineTo(Rr + d, y - h - e); c.lineTo(Rr, y - h); c.closePath(); });
  paint(WALL, (c) => c.rect(L, y - h, w, h));
  paint(DOOR, (c) => c.arc(x, y - h + 3 * k, 1 * k, 0, 7));
  paint([0.0, 0.2, 0.8, 0.45], (c) => { c.moveTo(L - 0.5, y - h); c.lineTo(x + d * 0.4, y - h - 8 * k); c.lineTo(Rr + d + 0.5, y - h - e); c.lineTo(Rr + 0.5, y - h); c.closePath(); });
  paint([0.0, 0.25, 0.55, 0.3], (c) => { c.moveTo(L - 0.5, y - h); c.lineTo(x + d * 0.4, y - h - 8 * k); c.lineTo(Rr + 0.5, y - h); c.closePath(); });
}
function sheep(s) {
  const k = s.k, x = s.sx, y = s.sy, f = s.flip ? -1 : 1;
  paint(SHADOW, (c) => c.ellipse(x + 2.2 * k, y, 3.8 * k, 1.3 * k, 0, 0, 7), 'over');
  paint([0.0, 0.25, 0.85, 0.55], (c) => { c.rect(x - 1.8 * k, y - 1.6 * k, 0.8 * k, 1.6 * k); c.rect(x + 1 * k, y - 1.6 * k, 0.8 * k, 1.6 * k); });
  paint([0.06, 0, 0.0, 0.03], (c) => { c.ellipse(x, y - 3 * k, 3.4 * k, 2.3 * k, 0, 0, 7); c.moveTo(x, y); c.arc(x - 1.6 * k, y - 4.3 * k, 1.5 * k, 0, 7); c.moveTo(x, y); c.arc(x + 1.2 * k, y - 4.6 * k, 1.5 * k, 0, 7); });
  paint([0.0, 0.25, 0.85, 0.55], (c) => c.ellipse(x + f * 3.4 * k, y - 3.4 * k, 1.2 * k, 1.5 * k, f * 0.3, 0, 7));
}
function cow(s) {
  const k = s.k, x = s.sx, y = s.sy, f = s.flip ? -1 : 1;
  const coat = s.v < 0.5 ? [0.72, 0.12, 0.08, 0.55] : s.v < 0.8 ? [0.06, 0, 0, 0.04] : [0.3, 0.2, 0.55, 0.62];
  paint(SHADOW, (c) => c.ellipse(x + 2.5 * k, y, 5.2 * k, 1.4 * k, 0, 0, 7), 'over');
  paint([0.3, 0.2, 0.6, 0.6], (c) => { for (const lx of [-3.2, -1.8, 1.6, 3]) c.rect(x + lx * k, y - 2.4 * k, 0.8 * k, 2.4 * k); });
  paint(coat, (c) => c.roundRect(x - 4 * k, y - 6 * k, 8 * k, 4 * k, 1.8 * k));
  if (s.v >= 0.5 && s.v < 0.8) paint([0.2, 0.15, 0.6, 0.6], (c) => { c.ellipse(x - 1.2 * k, y - 4.4 * k, 1.4 * k, 1 * k, 0.4, 0, 7); c.moveTo(x + 2 * k, y); c.ellipse(x + 1.8 * k, y - 4.8 * k, 1.1 * k, 0.8 * k, 0, 0, 7); });
  paint(s.v < 0.5 ? [0.6, 0.12, 0.25, 0.65] : [0.3, 0.2, 0.6, 0.6], (c) => c.roundRect(x + f * 3.2 * k - 1.3 * k, y - 7.2 * k, 2.6 * k, 2.8 * k, 1 * k));
}
function bale(s) {
  const k = s.k, x = s.sx, y = s.sy;
  paint(SHADOW, (c) => c.ellipse(x + 2.4 * k, y - 0.3, 3.4 * k, 1.2 * k, 0, 0, 7), 'over');
  paint([0.95, 0, 0, 0.32], (c) => c.roundRect(x - 2.8 * k, y - 4.6 * k, 5.6 * k, 4.6 * k, 1.2 * k));
  paint([0.98, 0, 0, 0.12], (c) => c.ellipse(x - 1.3 * k, y - 2.3 * k, 1.8 * k, 2.25 * k, 0, 0, 7));
  paint([0.95, 0, 0, 0.48], (c) => c.arc(x - 1.3 * k, y - 2.3 * k, 0.9 * k, 0, 5.5), 'knock', 0.6 * k);
}
function stack(s) {
  const k = s.k, x = s.sx, y = s.sy;
  paint(SHADOW, (c) => c.ellipse(x + 3 * k, y - 0.3, 4 * k, 1.3 * k, 0, 0, 7), 'over');
  paint([0.95, 0.0, 0, 0.42], (c) => { c.moveTo(x - 3.6 * k, y); c.quadraticCurveTo(x - 3.4 * k, y - 7 * k, x, y - 8.5 * k); c.quadraticCurveTo(x + 3.4 * k, y - 7 * k, x + 3.6 * k, y); c.closePath(); });
  paint([0.98, 0.0, 0, 0.14], (c) => { c.moveTo(x - 3.6 * k, y); c.quadraticCurveTo(x - 3.4 * k, y - 7 * k, x, y - 8.5 * k); c.quadraticCurveTo(x - 1.4 * k, y - 4 * k, x - 0.6 * k, y); c.closePath(); });
  paint([0.5, 0.15, 0.3, 0.6], (c) => c.rect(x - 0.4 * k, y - 10.5 * k, 0.8 * k, 2.4 * k));
}
function shepherd(s) {
  const x = s.sx, y = s.sy, k = 1.1;
  paint(SHADOW, (c) => c.ellipse(x + 2.4, y, 3, 1, 0, 0, 7), 'over');
  paint([0.85, 0, 0, 0.95], (c) => { c.moveTo(x - 2.2 * k, y); c.lineTo(x, y - 8 * k); c.lineTo(x + 2.2 * k, y); c.closePath(); });
  paint([0.35, 0, 0.0, 0.3], (c) => c.arc(x, y - 9 * k, 1.5 * k, 0, 7));
  paint([0.5, 0.15, 0.3, 0.6], (c) => { c.moveTo(x + 3 * k, y); c.lineTo(x + 3 * k, y - 11 * k); c.arc(x + 2.1 * k, y - 11 * k, 0.9 * k, 0, Math.PI, true); }, 'knock', 0.8);
}
function ground(s) { paint([0.45, 0.0, 0.0, 0.14], (c) => c.ellipse(s.sx, s.sy, s.rx, s.ry, 0, 0, 7)); }
const PAINT = { fir, oak, poplar, house, church, sheep, cow, bale, stack, shepherd, ground };
sprites.sort((a, b) => (a.type === 'ground' ? -1e5 : 0) + a.sy - ((b.type === 'ground' ? -1e5 : 0) + b.sy));
console.time('paint');
for (const s of sprites) PAINT[s.type](s);
console.timeEnd('paint');

// ---------------------------------------------------------------- sky ornaments, title, sheet furniture
const TEXTMASK = createCanvas(W, H);
const FONT = 'Arial Rounded MT Bold", "Helvetica Neue';
// balloon over the west
{
  const x = 470, y = 1250, r = 46;
  const env = (c) => { c.moveTo(x, y + r * 1.25); c.bezierCurveTo(x - r * 0.6, y + r * 0.85, x - r * 1.05, y + r * 0.35, x - r, y - r * 0.15); c.arc(x, y - r * 0.15, r, Math.PI, 0); c.bezierCurveTo(x + r * 1.05, y + r * 0.35, x + r * 0.6, y + r * 0.85, x, y + r * 1.25); };
  paint([0.98, 0, 0, 0.0], env);
  A.save(); Pk.save(); A.beginPath(); env(A); A.clip(); Pk.beginPath(); env(Pk); Pk.clip();
  for (let i = -3; i <= 3; i += 2) paint([0.9, 0, 0, 0.95], (c) => c.ellipse(x + i * r * 0.27, y, r * 0.11 * (1.2 - Math.abs(i) * 0.1), r * 1.6, 0, 0, 7));
  paint([0, 0, 0.34, 0.12], (c) => c.ellipse(x + r * 0.75, y + r * 0.1, r * 0.55, r * 1.5, 0, 0, 7), 'over');
  A.restore(); Pk.restore();
  paint([0, 0.2, 0.8, 0.4], (c) => { c.moveTo(x - r * 0.28, y + r * 1.12); c.lineTo(x - r * 0.2, y + r * 1.62); c.moveTo(x + r * 0.28, y + r * 1.12); c.lineTo(x + r * 0.2, y + r * 1.62); }, 'knock', 1.6);
  paint([0.6, 0.15, 0.3, 0.6], (c) => c.roundRect(x - r * 0.22, y + r * 1.6, r * 0.44, r * 0.32, 3));
}
// birds
seed = 4242;
for (let i = 0; i < 9; i++) {
  const x = 820 + rnd() * 600 + (i > 5 ? 600 : 0), y = 880 + rnd() * 260, s = 7 + rnd() * 6;
  paint([0, 0.2, 0.9, 0.45], (c) => { c.moveTo(x - s, y - s * 0.3); c.quadraticCurveTo(x - s * 0.4, y - s * 0.75, x, y); c.quadraticCurveTo(x + s * 0.4, y - s * 0.75, x + s, y - s * 0.3); }, 'knock', 2.4);
}
// title
{
  const t = 'LA CERDANYA', f = `292px "${FONT}"`;
  text([0, 0.1, 1, 0.25], t, W / 2 + 12, 566, f, { align: 'center', spacing: 4 });
  text([0.95, 0, 0, 1], t, W / 2, 552, f, { align: 'center', spacing: 4 });
  // inline highlight: yellow-only stripe through the letters (knock pink)
  A.save(); Pk.save();
  for (const ctx of [A, Pk]) { ctx.beginPath(); ctx.rect(0, 362, W, 54); ctx.clip(); }
  text([1, 0, 0, 0.55], t, W / 2, 552, f, { align: 'center', spacing: 4 });
  A.restore(); Pk.restore();
  { const rw = 1660, rh = 84, rx = W / 2 - rw / 2, ry = 612;
    paint([0, 0, 0.7, 0.9], (c) => { c.moveTo(rx - 70, ry + 22); c.lineTo(rx + 10, ry + 22); c.lineTo(rx + 10, ry + rh + 22); c.lineTo(rx - 70, ry + rh + 22); c.lineTo(rx - 40, ry + rh / 2 + 22); c.closePath();
      c.moveTo(rx + rw + 70, ry + 22); c.lineTo(rx + rw - 10, ry + 22); c.lineTo(rx + rw - 10, ry + rh + 22); c.lineTo(rx + rw + 70, ry + rh + 22); c.lineTo(rx + rw + 40, ry + rh / 2 + 22); c.closePath(); });
    paint([0, 0, 1, 1], (c) => { c.moveTo(rx, ry + rh); c.lineTo(rx + 10, ry + rh + 22); c.lineTo(rx + 10, ry + rh); c.closePath(); c.moveTo(rx + rw, ry + rh); c.lineTo(rx + rw - 10, ry + rh + 22); c.lineTo(rx + rw - 10, ry + rh); c.closePath(); });
    paint([0, 0, 0, 1], (c) => c.rect(rx, ry, rw, rh));
    text([0, 0, 0, 0], 'MAPA IL·LUSTRAT DE LA VALL  ·  PIRINEUS', W / 2, 672, `52px "${FONT}"`, { align: 'center', spacing: 14 }); }
  { const m = TEXTMASK.getContext('2d'); m.fillStyle = '#fff'; m.strokeStyle = '#fff'; m.lineWidth = 6; m.textAlign = 'center'; m.lineJoin = 'round';
    m.font = f; m.letterSpacing = '4px'; m.fillText(t, W / 2, 552); m.strokeText(t, W / 2, 552); m.fillText(t, W / 2 + 12, 566); m.strokeText(t, W / 2 + 12, 566);
    m.font = `52px "${FONT}"`; m.letterSpacing = '14px'; m.fillRect(W / 2 - 900, 600, 1800, 140); }
}
// legend strip and scale under the map
const LY = 3075;
{
  const items = [['fir', 'boscos'], ['sheep', 'ramats'], ['cow', 'vaques'], ['bale', 'pallers'], ['house', 'pobles'], ['river', 'el Segre']];
  const x0 = 250, step = 290;
  items.forEach(([type, label], i) => {
    const x = x0 + i * step, y = LY;
    const k = 4.2;
    if (type === 'river') paint([0, 0.12, 0.92, 0.04], (c) => { c.moveTo(x - 40, y - 8); c.bezierCurveTo(x - 14, y - 40, x + 14, y + 14, x + 40, y - 22); }, 'knock', 12);
    else if (type === 'house') house({ sx: x, sy: y, k, roof: [0.85, 0, 0, 0.92] });
    else if (type === 'fir') { fir({ sx: x - 18, sy: y, k: 3.6, l: 0.8, v: 0 }); fir({ sx: x + 20, sy: y + 3, k: 3, l: 0.8, v: 0.4 }); }
    else if (type === 'sheep') { sheep({ sx: x - 14, sy: y, k: 5, flip: false }); sheep({ sx: x + 22, sy: y + 4, k: 4, flip: true }); }
    else if (type === 'cow') cow({ sx: x, sy: y, k: 5, flip: false, v: 0.6 });
    else if (type === 'bale') { bale({ sx: x - 20, sy: y, k: 4.6 }); stack({ sx: x + 22, sy: y + 3, k: 4.4 }); }
    text([0, 0.15, 1, 0.35], label, x, y + 64, `42px "${FONT}"`, { align: 'center', spacing: 2 });
  });
  // scale bar: 5 km
  const km = 1000 / MPP * S, sx0 = 1940, sy0 = 3195;
  text([0, 0.15, 1, 0.35], '0', sx0, sy0 - 18, `28px "${FONT}"`, { align: 'center' });
  text([0, 0.15, 1, 0.35], '5 km', sx0 + km * 5, sy0 - 18, `28px "${FONT}"`, { align: 'center' });
  for (let i = 0; i < 5; i++) paint(i % 2 ? [0, 0, 0, 0.0] : [0, 0.15, 1, 0.35], (c) => c.rect(sx0 + i * km, sy0, km, 12));
  paint([0, 0.15, 1, 0.35], (c) => c.rect(sx0, sy0, km * 5, 12), 'knock', 2.2);
  // compass
  const cx = 2180, cy = 3050;
  paint([0.95, 0, 0, 1], (c) => { c.moveTo(cx, cy - 70); c.lineTo(cx + 22, cy); c.lineTo(cx - 22, cy); c.closePath(); });
  paint([0, 0.15, 1, 0.35], (c) => { c.moveTo(cx, cy + 70); c.lineTo(cx + 22, cy); c.lineTo(cx - 22, cy); c.closePath(); });
  text([0.95, 0, 0, 1], 'N', cx, cy - 82, `48px "${FONT}"`, { align: 'center' });
}
// bare paper margin outside the trim
for (const ctx of [A, Pk]) { ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, TRIM); ctx.fillRect(0, H - TRIM, W, TRIM); ctx.fillRect(0, 0, TRIM, H); ctx.fillRect(W - TRIM, 0, TRIM, H); }
// crop marks, registration targets, colour bars, colophon (all in the margin)
const REG = [1, 1, 1, 1];
{
  const g = 20, L = 70;
  for (const [x, y] of [[TRIM, TRIM], [W - TRIM, TRIM], [TRIM, H - TRIM], [W - TRIM, H - TRIM]]) {
    const sx = x < W / 2 ? -1 : 1, sy = y < H / 2 ? -1 : 1;
    paint(REG, (c) => { c.moveTo(x + sx * g, y); c.lineTo(x + sx * (g + L), y); c.moveTo(x, y + sy * g); c.lineTo(x, y + sy * (g + L)); }, 'knock', 2);
  }
  for (const [x, y] of [[W / 2, TRIM / 2], [TRIM / 2, H / 2], [W - TRIM / 2, H / 2]]) {
    paint(REG, (c) => { c.arc(x, y, 16, 0, 7); }, 'knock', 2);
    paint(REG, (c) => { c.moveTo(x - 28, y); c.lineTo(x + 28, y); c.moveTo(x, y - 28); c.lineTo(x, y + 28); }, 'knock', 2);
  }
  const sw = 34, bx = W - TRIM - 13 * (sw + 6), by = H - TRIM + 30;
  const bars = [[1, 0, 0, 0], [0.5, 0, 0, 0], [0, 1, 0, 0], [0, 0.5, 0, 0], [0, 0, 1, 0], [0, 0, 0.5, 0], [0, 0, 0, 1], [0, 0, 0, 0.5], [1, 0, 1, 0], [1, 0, 0, 1], [0, 0, 1, 1], [0, 1, 1, 0], [1, 1, 1, 1]];
  bars.forEach((r, i) => paint(r, (c) => c.rect(bx + i * (sw + 6), by, sw, sw)));
  text([0, 0, 0.85, 0.2], 'imprès en risografia · 4 tintes: groc, verd, blau i rosa fluorescent · paper reciclat de 120 g · la Cerdanya', TRIM, H - TRIM + 56, `26px "${FONT}"`, { spacing: 1 });
}

// ---------------------------------------------------------------- export
console.time('export');
const aD = A.getImageData(0, 0, W, H).data, pD = Pk.getImageData(0, 0, W, H).data;
const plates = [new Uint8Array(W * H), new Uint8Array(W * H), new Uint8Array(W * H), new Uint8Array(W * H)];
for (let i = 0; i < W * H; i++) { plates[0][i] = aD[i * 4]; plates[1][i] = aD[i * 4 + 1]; plates[2][i] = aD[i * 4 + 2]; plates[3][i] = pD[i * 4]; }
const names = ['groc', 'verd', 'blau', 'rosa'];
{ const T2 = W / 2, H2 = H / 2, tr = new Float32Array(T2 * H2);
  const tm = TEXTMASK.getContext('2d').getImageData(0, 0, W, H).data;
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) { const o = py * W + px; if (!GK[o] && py < HZ + 420 && tm[o * 4] < 128) tr[(py >> 1) * T2 + (px >> 1)] += 1 / 4; }
  const tb = blur(tr, T2, H2, 1, 1), u8 = new Uint8Array(T2 * H2); for (let i = 0; i < u8.length; i++) u8[i] = clamp(tb[i] * 1.15) * 255;
  await sharp(Buffer.from(u8), { raw: { width: T2, height: H2, channels: 1 } }).webp({ quality: 85 }).toFile(path.join(OUT, 'trama.webp')); }
for (let k = 0; k < 4; k++) await sharp(Buffer.from(plates[k]), { raw: { width: W, height: H, channels: 1 } }).webp({ quality: 88, effort: 6 }).toFile(path.join(OUT, `${names[k]}.webp`));
meta.places.sort((a, b) => b.prio - a.prio);
fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify(meta));
console.timeEnd('export');
if (PREVIEW) {
  const INKC = [[1, 0.91, 0], [0, 0.66, 0.36], [0, 0.47, 0.75], [1, 0.28, 0.69]], PAPER = [0.96, 0.94, 0.89];
  const sc = 2, PW = W / sc, PH = H / sc, out = new Uint8ClampedArray(PW * PH * 4);
  for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
    const i = (y * sc) * W + x * sc, o = (y * PW + x) * 4;
    for (let ch = 0; ch < 3; ch++) { let v = PAPER[ch]; for (let k = 0; k < 4; k++) { const a = plates[k][i] / 255 * 0.92; v *= 1 - a * (1 - INKC[k][ch]); } out[o + ch] = v * 255; }
    out[o + 3] = 255;
  }
  await D.savePNG(PREVIEW, out, PW, PH);
}
console.log('done');
