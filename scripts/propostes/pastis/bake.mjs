// Pastís — offline bake of the cake's information maps.
// Run from the repo root:  node scripts/propostes/pastis/bake.mjs
// Inputs: z11 DEM + inset tiles, z12 orthophoto (information only), municipalities.
// Outputs (public/propostes/pastis/data/):
//   relief.webp  lossless RGB, z11 crop: R,G = smoothed elevation*16 (16 bit), B = soft territory mask
//   cover.webp   z12 crop: pastel fondant base colours (land cover painted as sugar)
//   info.webp    z12 crop: R = plain patchwork mask, G = roughness, B = icing-sugar / snow mask
//   scatter.json meta, rivers (polylines), trees, flowers, flocks, herds
import { createCanvas, loadImage } from '@napi-rs/canvas';
import sharp from 'sharp';
import fs from 'node:fs';

const OUT = 'public/propostes/pastis/data';
fs.mkdirSync(OUT, { recursive: true });

// Crop window in z11 pixel space (relative to tile 1032/755 origin)
const CX0 = 244, CY0 = 114, CW = 864, CH = 688;
const S = 0.012;                // world units per z11 pixel
const MPX = 56.4;               // metres per z11 pixel at this latitude
const EXAG = 2.2;
const EMIN = 900;               // metres mapped to the top of the base sponge
const BASE = 0.95;              // world height of the base sponge
const EX = (EXAG * S) / MPX;    // world units per metre of elevation

// ---------- helpers
let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h), dst = new Float32Array(w * h);
  const n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = acc / n;
      acc += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = acc / n;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return dst;
}
const gauss = (a, w, h, r) => boxBlur(boxBlur(boxBlur(a, w, h, r), w, h, r), w, h, r);
async function stitch(dir, z, tx0, ty0, nx, ny) {
  const c = createCanvas(nx * 256, ny * 256), g = c.getContext('2d');
  for (let x = 0; x < nx; x++) for (let y = 0; y < ny; y++) {
    const f = `public/tiles/v2/${dir}/${z}/${tx0 + x}/${ty0 + y}.webp`;
    if (fs.existsSync(f)) g.drawImage(await loadImage(f), x * 256, y * 256);
  }
  return g.getImageData(0, 0, nx * 256, ny * 256).data;
}
const terr = (d, i) => d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;

// ---------- elevation + mask (z11)
const demRaw = await stitch('dem', 11, 1032, 755, 5, 4);
const insRaw = await stitch('inset', 11, 1032, 755, 5, 4);
const W = CW, H = CH, N = W * H;
const elev = new Float32Array(N), inside = new Float32Array(N);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = ((y + CY0) * 1280 + (x + CX0)) * 4;
  elev[y * W + x] = terr(demRaw, i);
  inside[y * W + x] = terr(insRaw, i) > 10 ? 1 : 0;
}
// fill outside values outward from the territory so smoothing does not sag at the rim
{
  const valid = new Uint8Array(N);
  for (let i = 0; i < N; i++) valid[i] = elev[i] > 10 ? 1 : 0;
  for (let pass = 0; pass < 40; pass++) {
    const add = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (valid[i]) continue;
      let s = 0, c = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const j = Y * W + X; if (valid[j]) { s += elev[j]; c++; }
      }
      if (c) add.push(i, s / c);
    }
    for (let k = 0; k < add.length; k += 2) { elev[add[k]] = add[k + 1]; valid[add[k]] = 1; }
  }
  for (let i = 0; i < N; i++) if (!valid[i]) elev[i] = 1100;
}
const elevS = gauss(elev, W, H, 2);          // soft fondant drape
const maskS = gauss(inside, W, H, 3);        // smooth rim
{
  const buf = Buffer.alloc(N * 3);
  for (let i = 0; i < N; i++) {
    const v = Math.max(0, Math.min(65535, Math.round(elevS[i] * 16)));
    buf[i * 3] = v >> 8; buf[i * 3 + 1] = v & 255; buf[i * 3 + 2] = Math.round(maskS[i] * 255);
  }
  await sharp(buf, { raw: { width: W, height: H, channels: 3 } }).webp({ lossless: true }).toFile(`${OUT}/relief.webp`);
}
const In = (x, y) => { const X = Math.round(x), Y = Math.round(y); return X >= 0 && Y >= 0 && X < W && Y < H && maskS[Y * W + X] > 0.5; };
const eAt = (x, y) => { // bilinear on smoothed elevation (z11 crop px)
  x = Math.max(0, Math.min(W - 1.001, x)); y = Math.max(0, Math.min(H - 1.001, y));
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, i = y0 * W + x0;
  return (elevS[i] * (1 - fx) + elevS[i + 1] * fx) * (1 - fy) + (elevS[i + W] * (1 - fx) + elevS[i + W + 1] * fx) * fy;
};
const slopeAt = (x, y) => { const dx = (eAt(x + 1, y) - eAt(x - 1, y)) / (2 * MPX), dy = (eAt(x, y + 1) - eAt(x, y - 1)) / (2 * MPX); return Math.hypot(dx, dy); };

// ---------- rivers: priority-flood + D8 accumulation on the smoothed DEM
const rivers = [];
const chan = new Uint8Array(N);
{
  const filled = new Float64Array(N), done = new Uint8Array(N);
  // binary heap
  const hv = [], hi = [];
  const push = (v, i) => { hv.push(v); hi.push(i); let k = hv.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (hv[p] <= hv[k]) break; [hv[p], hv[k]] = [hv[k], hv[p]]; [hi[p], hi[k]] = [hi[k], hi[p]]; k = p; } };
  const pop = () => { const v = hv[0], i = hi[0]; const lv = hv.pop(), li = hi.pop(); if (hv.length) { hv[0] = lv; hi[0] = li; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < hv.length && hv[l] < hv[m]) m = l; if (r < hv.length && hv[r] < hv[m]) m = r; if (m === k) break; [hv[m], hv[k]] = [hv[k], hv[m]]; [hi[m], hi[k]] = [hi[k], hi[m]]; k = m; } } return [v, i]; };
  const insd = (i) => maskS[i] > 0.35;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (!insd(i)) continue;
    let edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
    if (!edge) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!insd((y + dy) * W + x + dx)) edge = true;
    if (edge) { filled[i] = elevS[i]; done[i] = 1; push(elevS[i], i); }
  }
  const D8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  const order = [];
  while (hv.length) {
    const [v, i] = pop(); order.push(i);
    const x = i % W, y = (i / W) | 0;
    for (const [dx, dy] of D8) {
      const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const j = Y * W + X; if (done[j] || !insd(j)) continue;
      done[j] = 1; filled[j] = Math.max(elevS[j], v + 1e-3); push(filled[j], j);
    }
  }
  const down = new Int32Array(N).fill(-1);
  for (const i of order) {
    const x = i % W, y = (i / W) | 0; let best = -1, bs = 0;
    for (const [dx, dy] of D8) {
      const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const j = Y * W + X; if (!done[j]) continue;
      const s = (filled[i] - filled[j]) / Math.hypot(dx, dy);
      if (s > bs) { bs = s; best = j; }
    }
    down[i] = best;
  }
  const acc = new Float32Array(N);
  for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; acc[i] += 1; if (down[i] >= 0) acc[down[i]] += acc[i]; }
  const T = 2600;
  for (let i = 0; i < N; i++) if (acc[i] >= T) chan[i] = 1;
  const upCount = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (chan[i] && down[i] >= 0 && chan[down[i]]) upCount[down[i]]++;
  const seen = new Uint8Array(N);
  const heads = [];
  for (let i = 0; i < N; i++) if (chan[i] && upCount[i] === 0) heads.push(i);
  heads.sort((a, b) => acc[b] - acc[a]);
  // trace the biggest stems first so the Segre is one long line: walk from heads with largest final accumulation
  const finalAcc = (i) => { let j = i, a = 0; while (j >= 0 && chan[j]) { a = acc[j]; j = down[j]; } return a; };
  heads.sort((a, b) => finalAcc(b) - finalAcc(a) || acc[a] - acc[b]);
  for (const h of heads) {
    const pts = []; let i = h;
    while (i >= 0 && chan[i]) {
      pts.push([i % W, (i / W) | 0, Math.round(acc[i])]);
      if (seen[i]) break; seen[i] = 1; i = down[i];
    }
    if (pts.length > 6) rivers.push(pts);
  }
  console.log('rivers', rivers.length, 'max acc', acc.reduce((a, b) => Math.max(a, b), 0));
}

// ---------- land cover at z12 (information only)
const ZW = W * 2, ZH = H * 2, ZN = ZW * ZH;
const ortho = await stitch('imagery', 12, 2064, 1510, 10, 8);
const OW = 10 * 256;
const ox0 = CX0 * 2 - (2064 - 2064) * 256 + 0, oy0 = CY0 * 2; // tile 2064*256 == 1032*512 → same origin ×2
// side mask (alta = France / IGN imagery) from municipalities
const sideC = createCanvas(ZW, ZH), sg = sideC.getContext('2d');
const muni = JSON.parse(fs.readFileSync('public/data/municipalities.geojson', 'utf8'));
const toPx = (lng, lat, z) => {
  const n = 2 ** z;
  const x = ((lng + 180) / 360) * n, y = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  return [x, y];
};
const z11px = (lng, lat) => { const [x, y] = toPx(lng, lat, 11); return [(x - 1032) * 256 - CX0, (y - 755) * 256 - CY0]; };
sg.fillStyle = '#000'; sg.fillRect(0, 0, ZW, ZH); sg.fillStyle = '#fff';
for (const f of muni.features) {
  if (f.properties.sector !== 'alta') continue;
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  sg.beginPath();
  for (const poly of polys) for (const ring of poly) ring.forEach(([lng, lat], k) => { const [x, y] = z11px(lng, lat); k ? sg.lineTo(x * 2, y * 2) : sg.moveTo(x * 2, y * 2); });
  sg.fill('evenodd');
}
const sideD = sg.getImageData(0, 0, ZW, ZH).data;
const R = new Float32Array(ZN), G = new Float32Array(ZN), B = new Float32Array(ZN), A = new Uint8Array(ZN), side = new Uint8Array(ZN);
for (let y = 0; y < ZH; y++) for (let x = 0; x < ZW; x++) {
  const k = y * ZW + x, i = ((y + oy0) * OW + (x + ox0)) * 4;
  R[k] = ortho[i]; G[k] = ortho[i + 1]; B[k] = ortho[i + 2]; A[k] = ortho[i + 3] > 128 ? 1 : 0;
  side[k] = sideD[k * 4] > 128 ? 1 : 0;
}
const L = new Float32Array(ZN), GR = new Float32Array(ZN);
for (let k = 0; k < ZN; k++) { L[k] = 0.3 * R[k] + 0.59 * G[k] + 0.11 * B[k]; GR[k] = (G[k] - R[k]) / (L[k] + 25); }
const stats = [0, 1].map((s) => {
  let n = 0, sl = 0, sl2 = 0, sg2 = 0, sg = 0;
  for (let k = 0; k < ZN; k++) if (A[k] && side[k] === s) { n++; sl += L[k]; sl2 += L[k] * L[k]; sg += GR[k]; sg2 += GR[k] * GR[k]; }
  const ml = sl / n, mg = sg / n;
  return { ml, sdl: Math.sqrt(sl2 / n - ml * ml), mg, sdg: Math.sqrt(sg2 / n - mg * mg) };
});
console.log('side stats', stats);
const Lz = new Float32Array(ZN), Gz = new Float32Array(ZN);
for (let k = 0; k < ZN; k++) { const s = stats[side[k]]; Lz[k] = (L[k] - s.ml) / s.sdl; Gz[k] = (GR[k] - s.mg) / s.sdg; }
const LzS = gauss(Lz, ZW, ZH, 1), GzS = gauss(Gz, ZW, ZH, 1);
const LzBig = gauss(Lz, ZW, ZH, 14);
const forestRaw = new Float32Array(ZN), fieldRaw = new Float32Array(ZN), rockRaw = new Float32Array(ZN);
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
for (let y = 0; y < ZH; y++) for (let x = 0; x < ZW; x++) {
  const k = y * ZW + x; if (!A[k]) continue;
  const e = eAt(x / 2, y / 2), sl = slopeAt(x / 2, y / 2);
  const dark = -LzS[k] + 0.6 * (LzBig[k] - LzS[k]);
  const f = sm(0.15, 0.75, dark + 0.25 * GzS[k]) * (1 - sm(2250, 2450, e));
  forestRaw[k] = f;
  fieldRaw[k] = (1 - sm(1180, 1290, e)) * (1 - sm(0.06, 0.13, sl)) * (1 - sm(0.45, 0.8, f));
  rockRaw[k] = sm(2050, 2350, e) * sm(-0.2, 0.7, LzS[k]) * (1 - f) + sm(0.75, 1.0, sl) * 0.8;
}
const forest = gauss(forestRaw, ZW, ZH, 2), field = gauss(fieldRaw, ZW, ZH, 3), rock = gauss(rockRaw, ZW, ZH, 2);

// ---------- paint the fondant base colours
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const C = {
  pist: hex('#bcd98a'), pistW: hex('#d3e39a'), mint: hex('#a9dcb2'), mintHi: hex('#c4e7c6'),
  forestFloor: hex('#8fc077'), rock: hex('#ecd9cc'), rockL: hex('#e2d6ea'), snow: hex('#fcfaf5'),
  lemon: hex('#f5e48a'), apricot: hex('#f7c597'), matcha: hex('#b4d070'), meadowF: hex('#cde8a9'),
  water: hex('#8ccdea'), cream: hex('#fbf1dc'),
};
// value noise for hand-made variation
const vn = (() => {
  const P = new Float32Array(256 * 256); for (let i = 0; i < P.length; i++) P[i] = rnd();
  const f = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const a = P[(yi & 255) * 256 + (xi & 255)], b = P[(yi & 255) * 256 + ((xi + 1) & 255)], c = P[((yi + 1) & 255) * 256 + (xi & 255)], d = P[((yi + 1) & 255) * 256 + ((xi + 1) & 255)];
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
  };
  return (x, y) => 0.55 * f(x, y) + 0.3 * f(x * 2.1 + 17, y * 2.1 + 5) + 0.15 * f(x * 4.3 + 3, y * 4.3 + 41);
})();
const cover = Buffer.alloc(ZN * 3), info = Buffer.alloc(ZN * 3);
const snowM = new Float32Array(ZN);
for (let y = 0; y < ZH; y++) for (let x = 0; x < ZW; x++) {
  const k = y * ZW + x;
  const e = eAt(x / 2, y / 2);
  const ny = (eAt(x / 2, y / 2 + 1) - eAt(x / 2, y / 2 - 1)) / (2 * MPX); // + = facing north (y grows south)
  const n1 = vn(x / 90, y / 90), n2 = vn(x / 22 + 50, y / 22);
  // meadow: warm pistachio low → minty high
  const hi = sm(1300, 2200, e + (n1 - 0.5) * 300);
  let col = mix(mix(C.pist, C.pistW, sm(0.2, 0.9, -Gz[k] * 0.4 + n2 * 0.6) * 0.6), mix(C.mint, C.mintHi, n2), hi);
  // forest floor
  col = mix(col, C.forestFloor, sm(0.25, 0.7, forest[k]));
  // plain patchwork hint colours (read at patch centre by the shader)
  const fv = field[k];
  if (fv > 0.01) {
    const lz = LzS[k], gz = GzS[k];
    let pc = gz > 0.35 ? C.matcha : lz > 0.25 ? C.lemon : lz > -0.35 ? C.apricot : C.meadowF;
    if (n2 > 0.72) pc = C.meadowF;
    col = mix(col, pc, sm(0.15, 0.5, fv));
  }
  // rock
  col = mix(col, mix(C.rock, C.rockL, n1), sm(0.3, 0.7, rock[k]));
  // snow / meringue: high, more on north faces
  const snowLine = 2390 - ny * 800 + (n1 - 0.5) * 160;
  const sn = sm(snowLine - 40, snowLine + 90, e);
  snowM[k] = sn;
  col = mix(col, C.snow, sn);
  if (!A[k]) col = C.mint;
  cover[k * 3] = col[0]; cover[k * 3 + 1] = col[1]; cover[k * 3 + 2] = col[2];
  info[k * 3] = Math.round(sm(0.3, 0.55, fv) * 255);
  info[k * 3 + 1] = Math.round((0.78 - 0.18 * sn) * 255);
  info[k * 3 + 2] = Math.round(Math.max(sn, 0.18) * 255);
}
// lakes (flat + dark + blue) and the Estany de Puigcerdà
const lakes = [
  { name: 'Estany de Puigcerdà', lng: 1.9255, lat: 42.4367, r: 0.0026 },
];
{
  const flat = new Float32Array(ZN);
  for (let y = 0; y < ZH; y++) for (let x = 0; x < ZW; x++) {
    const k = y * ZW + x; if (!A[k]) continue;
    const sl = slopeAt(x / 2, y / 2), e = eAt(x / 2, y / 2);
    const blue = (B[k] - R[k]) / (L[k] + 20);
    flat[k] = sl < 0.06 && Lz[k] < -1.25 && blue > 0.05 && e > 1600 ? 1 : 0;
  }
  const lk = gauss(flat, ZW, ZH, 2);
  for (const l of lakes) { const [cx, cy] = z11px(l.lng, l.lat); const rr = (l.r / 360) * 2048 * 256 * 2; for (let y = -12; y <= 12; y++) for (let x = -12; x <= 12; x++) { const d = Math.hypot(x, y * 1.25) / rr; const X = Math.round(cx * 2 + x), Y = Math.round(cy * 2 + y); if (d < 1 && X >= 0 && Y >= 0 && X < ZW && Y < ZH) lk[Y * ZW + X] = Math.max(lk[Y * ZW + X], 1 - d * d); } }
  let n = 0;
  for (let k = 0; k < ZN; k++) {
    const t = sm(0.3, 0.55, lk[k]); if (t <= 0) continue; n++;
    for (let c = 0; c < 3; c++) cover[k * 3 + c] = cover[k * 3 + c] * (1 - t) + C.water[c] * t;
    info[k * 3 + 1] = Math.round(info[k * 3 + 1] * (1 - t) + 0.12 * 255 * t);
    info[k * 3] = Math.round(info[k * 3] * (1 - t));
  }
  console.log('lake px', n);
}
await sharp(cover, { raw: { width: ZW, height: ZH, channels: 3 } }).webp({ quality: 90 }).toFile(`${OUT}/cover.webp`);
await sharp(info, { raw: { width: ZW, height: ZH, channels: 3 } }).webp({ quality: 92 }).toFile(`${OUT}/info.webp`);

// ---------- scatter: trees, flowers, flocks, herds  (z11 crop px)
const nearChan = (x, y, r) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const X = Math.round(x) + dx, Y = Math.round(y) + dy; if (X >= 0 && Y >= 0 && X < W && Y < H && chan[Y * W + X]) return true; } return false; };
const zk = (x, y) => Math.min(ZN - 1, Math.max(0, Math.round(y * 2) * ZW + Math.round(x * 2)));
const places = JSON.parse(fs.readFileSync('public/data/places.geojson', 'utf8')).features.map((f) => {
  const [x, y] = z11px(...f.geometry.coordinates); return { x, y, p: f.properties.priority };
});
const nearVillage = (x, y) => places.some((p) => Math.hypot(p.x - x, p.y - y) < (p.p >= 3 ? 9 : p.p === 2 ? 5.5 : 3.2));
const trees = [];
const SP = 4.6;
for (let gy = 0; gy < H; gy += SP) for (let gx = 0; gx < W; gx += SP) {
  const x = gx + rnd() * SP, y = gy + rnd() * SP;
  if (!In(x, y)) continue;
  const k = zk(x, y), f = forest[k];
  if (rnd() > Math.pow(sm(0.3, 0.75, f), 1.3) * 1.05) continue;
  if (snowM[k] > 0.3 || nearChan(x, y, 1) || nearVillage(x, y)) continue;
  if (maskS[Math.round(y) * W + Math.round(x)] < 0.62) continue;
  trees.push(+x.toFixed(1), +y.toFixed(1), Math.round(rnd() * 99));
}
// solitary trees / hedgerow trees on the plain
for (let n = 0; n < 900; n++) {
  const x = rnd() * W, y = rnd() * H; if (!In(x, y)) continue;
  const k = zk(x, y); if (field[k] < 0.4 || nearChan(x, y, 1) || nearVillage(x, y)) continue;
  trees.push(+x.toFixed(1), +y.toFixed(1), Math.round(rnd() * 99));
}
console.log('trees', trees.length / 3);
const flowers = [];
for (let n = 0; n < 60000 && flowers.length < 2600 * 3; n++) {
  const x = rnd() * W, y = rnd() * H; if (!In(x, y)) continue;
  const k = zk(x, y), e = eAt(x, y);
  if (forest[k] > 0.3 || rock[k] > 0.4 || snowM[k] > 0.1 || e > 2300 || nearChan(x, y, 0)) continue;
  const fieldy = field[k] > 0.5;
  if (fieldy && rnd() < 0.75) continue;
  // flowers grow in clumps: favour value-noise highs
  if (vn(x / 6, y / 6) < 0.5) continue;
  flowers.push(+x.toFixed(1), +y.toFixed(1), rnd() < 0.62 ? 0 : rnd() < 0.6 ? 1 : 2);
}
console.log('flowers', flowers.length / 3);
function pickCenters(test, count, minD) {
  const out = [];
  for (let n = 0; n < 40000 && out.length < count; n++) {
    const x = rnd() * W, y = rnd() * H; if (!In(x, y) || maskS[Math.round(y) * W + Math.round(x)] < 0.75) continue;
    if (!test(x, y)) continue;
    if (out.some((o) => Math.hypot(o[0] - x, o[1] - y) < minD)) continue;
    out.push([Math.round(x), Math.round(y)]);
  }
  return out;
}
const pasture = (lo, hi2) => (x, y) => { const k = zk(x, y), e = eAt(x, y); return e > lo && e < hi2 && forest[k] < 0.2 && rock[k] < 0.3 && snowM[k] < 0.05 && slopeAt(x, y) < 0.42 && !nearVillage(x, y) && !nearChan(x, y, 2); };
const flocks = pickCenters(pasture(1650, 2350), 16, 55);
const herds = pickCenters(pasture(1150, 1700), 14, 45);
console.log('flocks', flocks.length, 'herds', herds.length);

const meringues = [];
for (let gy = 0; gy < H; gy += 4) for (let gx = 0; gx < W; gx += 4) {
  const x = gx + rnd() * 4, y = gy + rnd() * 4;
  if (!In(x, y) || maskS[Math.round(y) * W + Math.round(x)] < 0.7) continue;
  const sn = snowM[zk(x, y)];
  if (sn < 0.55 || rnd() > (sn - 0.45) * 1.4) continue;
  meringues.push(+x.toFixed(1), +y.toFixed(1), Math.round(rnd() * 99));
}
console.log('meringues', meringues.length / 3);
const smoothRiver = (pts) => pts.map(([x, y, a]) => [x, y, a]);
fs.writeFileSync(`${OUT}/scatter.json`, JSON.stringify({
  meta: { CX0, CY0, CW, CH, S, EX, EMIN, BASE, ZW, ZH },
  rivers: rivers.map(smoothRiver),
  trees, flowers, flocks, herds, meringues,
}));
console.log('done');
