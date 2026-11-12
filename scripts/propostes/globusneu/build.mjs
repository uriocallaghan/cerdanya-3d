// Globus de neu — offline preprocessing.
// Reads the shared DEM / inset / orthophoto tiles (z11) and the places, and writes
// a compact miniature dataset into public/propostes/globusneu/data/:
//   terra.bin   — N×N Uint16 heights (metres*16, inpainted outside the outline, smoothed)
//                 followed by N×N Uint8 inside-territory mask (0..255)
//   cobertura.png — C×C RGB: R forest density, G bare rock/scree, B water (river + lakes)
//   llocs.json  — places in disc coordinates (u,v in 0..1), altitude, priority, short description
// Run from the repo root:  node scripts/propostes/globusneu/build.mjs [previewDir]
import { createCanvas, loadImage, ImageData } from '@napi-rs/canvas';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const PUB = path.join(ROOT, 'public');
const OUT = path.join(PUB, 'propostes/globusneu/data');
const PREVIEW = process.argv[2] || null;
fs.mkdirSync(OUT, { recursive: true });

const Z = 11, X0 = 1032, Y0 = 755, TX = 5, TY = 4, W = TX * 256, H = TY * 256;
const N = 256;   // height grid
const C = 512;   // cover grid

async function mosaic(kind) {
  const c = createCanvas(W, H), g = c.getContext('2d');
  for (let x = 0; x < TX; x++) for (let y = 0; y < TY; y++) {
    const f = `${PUB}/tiles/v2/${kind}/${Z}/${X0 + x}/${Y0 + y}.webp`;
    if (fs.existsSync(f)) g.drawImage(await loadImage(fs.readFileSync(f)), x * 256, y * 256);
  }
  return g.getImageData(0, 0, W, H).data;
}
const lng2px = (lng) => ((lng + 180) / 360) * 256 * 2 ** Z - X0 * 256;
const lat2px = (lat) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** Z - Y0 * 256; };

const demRGBA = await mosaic('dem'), insRGBA = await mosaic('inset'), imgRGBA = await mosaic('imagery');
const dem = new Float32Array(W * H), inside = new Uint8Array(W * H);
for (let i = 0; i < W * H; i++) {
  const r = demRGBA[i * 4], g = demRGBA[i * 4 + 1], b = demRGBA[i * 4 + 2];
  const m = r * 256 + g + b / 256 - 32768;
  dem[i] = m > 10 ? m : 0;
  const ri = insRGBA[i * 4], gi = insRGBA[i * 4 + 1], bi = insRGBA[i * 4 + 2];
  inside[i] = ri * 256 + gi + bi / 256 - 32768 > 10 ? 1 : 0;
}

// ---- side mask (alta = IGN imagery, baixa = ICGC imagery)
const muni = JSON.parse(fs.readFileSync(`${PUB}/data/municipalities.geojson`));
const sideC = createCanvas(W, H), sg = sideC.getContext('2d');
sg.fillStyle = '#000'; sg.fillRect(0, 0, W, H); sg.fillStyle = '#fff';
for (const f of muni.features) {
  if (f.properties.sector !== 'alta') continue;
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const poly of polys) {
    sg.beginPath();
    for (const ring of poly) ring.forEach(([lng, lat], k) => (k ? sg.lineTo : sg.moveTo).call(sg, lng2px(lng), lat2px(lat)));
    sg.fill('evenodd');
  }
}
const sideD = sg.getImageData(0, 0, W, H).data;
const alta = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) alta[i] = sideD[i * 4] > 127 ? 1 : 0;

// ---- disc framing: centre and radius covering the territory
let sx = 0, sy = 0, n = 0;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inside[y * W + x]) { sx += x; sy += y; n++; }
let cx = sx / n, cy = sy / n;
cx += 8; cy += 6; // nudge so the plain sits a touch north of centre
const dists = [];
for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (inside[y * W + x]) dists.push(Math.hypot(x - cx, y - cy));
dists.sort((a, b) => a - b);
const rTerr = dists[Math.floor(dists.length * 0.995)];
const RDISC = rTerr / 0.80; // territory reaches r≈0.80 of the miniature disc
console.log('centre', cx.toFixed(1), cy.toFixed(1), 'rTerr', rTerr.toFixed(1), 'RDISC', RDISC.toFixed(1));

// ---- inpaint heights outside the outline (push–pull), then smooth
function pushPull(val, wgt, w, h) {
  if (w <= 2 || h <= 2) return;
  const w2 = Math.ceil(w / 2), h2 = Math.ceil(h / 2);
  const v2 = new Float32Array(w2 * h2), g2 = new Float32Array(w2 * h2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, j = (y >> 1) * w2 + (x >> 1);
    v2[j] += val[i] * wgt[i]; g2[j] += wgt[i];
  }
  for (let j = 0; j < w2 * h2; j++) { if (g2[j] > 0) v2[j] /= g2[j]; g2[j] = Math.min(1, g2[j]); }
  pushPull(v2, g2, w2, h2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (wgt[i] >= 1) continue;
    // bilinear up-sample of the coarse level
    const fx = Math.min(w2 - 1, Math.max(0, (x - 0.5) / 2)), fy = Math.min(h2 - 1, Math.max(0, (y - 0.5) / 2));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(w2 - 1, x0 + 1), y1 = Math.min(h2 - 1, y0 + 1);
    const ax = fx - x0, ay = fy - y0;
    const c = (v2[y0 * w2 + x0] * (1 - ax) + v2[y0 * w2 + x1] * ax) * (1 - ay) + (v2[y1 * w2 + x0] * (1 - ax) + v2[y1 * w2 + x1] * ax) * ay;
    val[i] = val[i] * wgt[i] + c * (1 - wgt[i]);
  }
}
// work on a padded canvas covering the whole disc
const PAD = Math.ceil(RDISC) + 4;
const PW = 2 * PAD, PH = 2 * PAD, ox = Math.round(cx) - PAD, oy = Math.round(cy) - PAD;
const hv = new Float32Array(PW * PH), hw = new Float32Array(PW * PH), ins = new Float32Array(PW * PH);
for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
  const X = x + ox, Y = y + oy;
  if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
  const i = Y * W + X;
  if (inside[i] && dem[i] > 0) { hv[y * PW + x] = dem[i]; hw[y * PW + x] = 1; ins[y * PW + x] = 1; }
}
const hFilled = Float32Array.from(hv);
pushPull(hFilled, Float32Array.from(hw), PW, PH);
// outside the outline: blend the inpainted value toward a softly rolling 1500–1900 m rim of hills
function blur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let s = 0, c = 0; for (let x = -r; x < w + r; x++) {
    if (x + r < w) { s += src[y * w + x + r]; c++; } if (x - r - 1 >= 0) { s -= src[y * w + x - r - 1]; c--; } if (x >= 0 && x < w) tmp[y * w + x] = s / c; } }
  for (let x = 0; x < w; x++) { let s = 0, c = 0; for (let y = -r; y < h + r; y++) {
    if (y + r < h) { s += tmp[(y + r) * w + x]; c++; } if (y - r - 1 >= 0) { s -= tmp[(y - r - 1) * w + x]; c--; } if (y >= 0 && y < h) out[y * w + x] = s / c; } }
  return out;
}
let insSoft = blur(blur(ins, PW, PH, 6), PW, PH, 6);
const hSmoothOut = blur(blur(hFilled, PW, PH, 10), PW, PH, 10);
const hSmoothIn = blur(hFilled, PW, PH, 1);
const insWide = blur(blur(ins, PW, PH, 28), PW, PH, 28);
const hFinal = new Float32Array(PW * PH);
for (let i = 0; i < PW * PH; i++) {
  const t = Math.min(1, insSoft[i] * 1.6);
  const near = Math.min(1, insWide[i] * 2.2); // close to the outline: continue its ridges; far: gentle 1750 m hills
  const outside = Math.min(hSmoothOut[i], 2350) * near + 1750 * (1 - near);
  hFinal[i] = hSmoothIn[i] * t + outside * (1 - t);
}

// ---- rivers: priority-flood fill + D8 flow accumulation on the territory
const fill = Float32Array.from(hSmoothIn);
const done = new Uint8Array(PW * PH);
class Heap { constructor() { this.k = []; this.v = []; }
  push(k, v) { const a = this.k, b = this.v; let i = a.length; a.push(k); b.push(v); while (i > 0) { const p = (i - 1) >> 1; if (a[p] <= k) break; a[i] = a[p]; b[i] = b[p]; i = p; } a[i] = k; b[i] = v; }
  pop() { const a = this.k, b = this.v, top = b[0], lk = a.pop(), lv = b.pop(); if (a.length) { let i = 0; for (;;) { let l = 2 * i + 1, r = l + 1, m = i; let mk = lk; if (l < a.length && a[l] < mk) { m = l; mk = a[l]; } if (r < a.length && a[r] < mk) m = r; if (m === i) break; a[i] = a[m]; b[i] = b[m]; i = m; } a[i] = lk; b[i] = lv; } return top; }
  get size() { return this.k.length; } }
const heap = new Heap();
for (let y = 1; y < PH - 1; y++) for (let x = 1; x < PW - 1; x++) {
  const i = y * PW + x; if (!ins[i]) continue;
  if (!ins[i - 1] || !ins[i + 1] || !ins[i - PW] || !ins[i + PW]) { heap.push(fill[i], i); done[i] = 1; }
}
const order = [];
const NB = [-1, 1, -PW, PW, -PW - 1, -PW + 1, PW - 1, PW + 1];
while (heap.size) {
  const i = heap.pop(); order.push(i);
  for (const d of NB) { const j = i + d; if (done[j] || !ins[j]) continue; done[j] = 1; if (fill[j] <= fill[i]) fill[j] = fill[i] + 0.01; heap.push(fill[j], j); }
}
const acc = new Float32Array(PW * PH);
for (let k = order.length - 1; k >= 0; k--) {
  const i = order[k]; acc[i] += 1;
  let best = -1, bd = 0;
  for (const d of NB) { const j = i + d; if (!ins[j]) continue; const dist = Math.abs(d) === 1 || Math.abs(d) === PW ? 1 : 1.414; const s = (fill[i] - fill[j]) / dist; if (s > bd) { bd = s; best = j; } }
  if (best >= 0) acc[best] += acc[i];
}
// river strength: main stem (Segre) wide, tributaries thin
const river = new Float32Array(PW * PH);
for (let i = 0; i < PW * PH; i++) {
  const a = acc[i]; if (a < 5000) continue;
  river[i] = Math.min(1, (Math.log(a) - Math.log(5000)) / (Math.log(90000) - Math.log(5000)));
}

// ---- land cover from the orthophoto (information only), normalised per source
function stats(sel) {
  const Ls = []; for (let i = 0; i < W * H; i += 3) if (inside[i] && sel(i) && imgRGBA[i * 4 + 3] > 200) { const r = imgRGBA[i * 4], g = imgRGBA[i * 4 + 1], b = imgRGBA[i * 4 + 2]; Ls.push(0.3 * r + 0.55 * g + 0.15 * b); }
  Ls.sort((a, b) => a - b); return (p) => Ls[Math.floor(Ls.length * p)];
}
const qA = stats((i) => alta[i]), qB = stats((i) => !alta[i]);
const forestM = new Float32Array(PW * PH), rockM = new Float32Array(PW * PH), waterM = new Float32Array(PW * PH);
for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
  const X = x + ox, Y = y + oy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
  const i = Y * W + X; if (!inside[i] || imgRGBA[i * 4 + 3] < 200) continue;
  const r = imgRGBA[i * 4], g = imgRGBA[i * 4 + 1], b = imgRGBA[i * 4 + 2];
  const L = 0.3 * r + 0.55 * g + 0.15 * b;
  const q = alta[i] ? qA : qB;
  const lo = q(0.06), mid = q(0.36), hi = q(0.82);
  const e = dem[i];
  const o = y * PW + x;
  // forest: dark & not blue-dominant
  let f = Math.max(0, Math.min(1, (mid - L) / (mid - lo)));
  if (e > 2350) f *= Math.max(0, 1 - (e - 2350) / 200);
  forestM[o] = f;
  // bare rock / scree: bright, unsaturated, high
  const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / (Math.max(r, g, b) + 1);
  let k = Math.max(0, Math.min(1, (L - hi) / 25)) * Math.max(0, Math.min(1, (0.32 - sat) / 0.15)) * Math.max(0, Math.min(1, (e - 1900) / 300));
  rockM[o] = k;
  // lakes: very dark, bluish-or-neutral, flat
  const dx = dem[i + 1] - dem[i - 1], dy = dem[i + W] - dem[i - W];
  const slope = Math.hypot(dx, dy);
  if (L < q(0.025) && b >= g - 6 && slope < 6 && e > 1500) waterM[o] = 1;
}
// Estany de Puigcerdà (small, by the town) — too small at z11, add by hand
{ const ex = lng2px(1.9255) - ox, ey = lat2px(42.4383) - oy; for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if (x * x + y * y <= 6) waterM[Math.round(ey + y) * PW + Math.round(ex + x)] = 1; }
const forestS = blur(forestM, PW, PH, 2), rockS = blur(rockM, PW, PH, 1), waterS = blur(waterM, PW, PH, 1);

// clean lake mask: remove isolated specks (keep blobs > 12 px)
{
  const lab = new Int32Array(PW * PH).fill(-1); const keep = new Uint8Array(PW * PH);
  for (let s = 0; s < PW * PH; s++) {
    if (waterM[s] < 1 || lab[s] >= 0) continue;
    const st = [s], comp = []; lab[s] = s;
    while (st.length) { const i = st.pop(); comp.push(i); for (const d of [-1, 1, -PW, PW]) { const j = i + d; if (j >= 0 && j < PW * PH && waterM[j] >= 1 && lab[j] < 0) { lab[j] = s; st.push(j); } } }
    if (comp.length > 12) for (const i of comp) keep[i] = 1;
  }
  for (let i = 0; i < PW * PH; i++) waterM[i] = keep[i];
}
const lakeS = blur(waterM, PW, PH, 1);

// ---- sample to output grids (disc square [-RDISC, RDISC]^2 around (cx,cy))
function sample(arr, fx, fy) {
  fx = Math.max(0, Math.min(PW - 1.001, fx)); fy = Math.max(0, Math.min(PH - 1.001, fy));
  const x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0, i = y0 * PW + x0;
  return (arr[i] * (1 - ax) + arr[i + 1] * ax) * (1 - ay) + (arr[i + PW] * (1 - ax) + arr[i + PW + 1] * ax) * ay;
}
// carve the river a little into the height field
const carved = Float32Array.from(hFinal);
// widen the rivers: main stem (Segre) a few px, tributaries thinner
const riverW = new Float32Array(PW * PH);
for (let y = 3; y < PH - 3; y++) for (let x = 3; x < PW - 3; x++) {
  const sR = river[y * PW + x]; if (sR <= 0) continue;
  const rad = 0.6 + sR * 2.2;
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const d = Math.hypot(dx, dy); if (d <= rad) { const j = (y + dy) * PW + x + dx; riverW[j] = Math.max(riverW[j], Math.max(0.5, sR)); } }
}
const riverS = blur(riverW, PW, PH, 1);
for (let i = 0; i < PW * PH; i++) carved[i] -= riverS[i] * 18;
const hgt = Buffer.alloc(N * N * 2 + N * N);
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  const fx = cx - ox + ((x + 0.5) / N * 2 - 1) * RDISC, fy = cy - oy + ((y + 0.5) / N * 2 - 1) * RDISC;
  // area average (4 taps) — smooth miniature
  let h = 0, s = 0; const st = RDISC / N;
  for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5], [0, 0]]) { h += sample(carved, fx + a * st, fy + b * st); s++; }
  hgt.writeUInt16LE(Math.max(0, Math.min(65535, Math.round((h / s) * 16))), (y * N + x) * 2);
  hgt[N * N * 2 + y * N + x] = Math.round(Math.max(0, Math.min(1, sample(insSoft, fx, fy))) * 255);
}
fs.writeFileSync(path.join(OUT, 'terra.bin'), hgt);

const cov = createCanvas(C, C), cg = cov.getContext('2d'); const cd = new Uint8ClampedArray(C * C * 4);
for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) {
  const fx = cx - ox + ((x + 0.5) / C * 2 - 1) * RDISC, fy = cy - oy + ((y + 0.5) / C * 2 - 1) * RDISC;
  const o = (y * C + x) * 4;
  const rv = sample(riverS, fx, fy);
  cd[o] = Math.round(sample(forestS, fx, fy) * 255);
  cd[o + 1] = Math.round(sample(rockS, fx, fy) * 255);
  cd[o + 2] = Math.round(Math.min(1, Math.max(rv > 0.05 ? 0.2 + rv * 0.8 : 0, sample(lakeS, fx, fy) > 0.35 ? 1 : 0)) * 255);
  cd[o + 3] = 255;
}
cg.putImageData(new ImageData(cd, C, C), 0, 0);
fs.writeFileSync(path.join(OUT, 'cobertura.png'), cov.toBuffer('image/png'));

// ---- places
const places = JSON.parse(fs.readFileSync(`${PUB}/data/places.geojson`));
const llocs = [];
for (const f of places.features) {
  const p = f.properties; const [lng, lat] = f.geometry.coordinates;
  const X = lng2px(lng), Y = lat2px(lat);
  const u = ((X - cx) / RDISC + 1) / 2, v = ((Y - cy) / RDISC + 1) / 2;
  const Xi = Math.round(X), Yi = Math.round(Y);
  const alt = p.altitude ?? Math.round(dem[Yi * W + Xi]);
  let desc = (p.description || '').replace(/\s+/g, ' ').trim();
  const m = desc.match(/^(.{20,170}?[.!?])(\s|$)/); if (m) desc = m[1];
  llocs.push({ n: p.name, u: +u.toFixed(5), v: +v.toFixed(5), a: alt, p: p.priority, k: p.kind, d: desc });
}
llocs.sort((a, b) => b.p - a.p);
const meta = { N, C, RDISC, metresPerPx: 156543.03 / 2 ** Z * Math.cos((42.45 * Math.PI) / 180) };
fs.writeFileSync(path.join(OUT, 'llocs.json'), JSON.stringify({ meta, llocs }));
console.log('places', llocs.length, 'disc km', ((2 * RDISC * meta.metresPerPx) / 1000).toFixed(1));

if (PREVIEW) {
  const pv = createCanvas(N, N), pg = pv.getContext('2d'); const pd = new Uint8ClampedArray(N * N * 4);
  for (let i = 0; i < N * N; i++) { const h = hgt.readUInt16LE(i * 2) / 16; const t = Math.max(0, Math.min(1, (h - 900) / 2100)); pd[i * 4] = pd[i * 4 + 1] = pd[i * 4 + 2] = t * 255; pd[i * 4 + 3] = 255; if (hgt[N * N * 2 + i] < 128) pd[i * 4 + 2] = Math.min(255, pd[i * 4 + 2] + 60); }
  pg.putImageData(new ImageData(pd, N, N), 0, 0);
  fs.writeFileSync(path.join(PREVIEW, 'height.png'), pv.toBuffer('image/png'));
}
