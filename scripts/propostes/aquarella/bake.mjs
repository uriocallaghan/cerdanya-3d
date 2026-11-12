// Aquarel·la — offline bake.
// Reads the z11 DEM, the z12 orthophoto and the places catalogue and writes the
// few small files the painter needs:
//   data/terreny.webp  lossless; R,G = elevation (metres*16, 16 bit), B = inside mask
//   data/orto.webp     lossy; the orthophoto reduced to DEM resolution (information only)
//   data/vall.json     crop geometry, rivers (flow accumulation), lakes, places
// usage: node scripts/propostes/aquarella/bake.mjs
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '../../..');
const TILES = path.join(REPO, 'public/tiles/v2');
const OUT = path.join(REPO, 'public/propostes/aquarella/data');
fs.mkdirSync(OUT, { recursive: true });

const Z = 11, X0 = 1032, X1 = 1036, Y0 = 755, Y1 = 758;
const MW = (X1 - X0 + 1) * 256, MH = (Y1 - Y0 + 1) * 256;

async function mosaic(kind, z, x0, x1, y0, y1) {
  const W = (x1 - x0 + 1) * 256, H = (y1 - y0 + 1) * 256, comps = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const p = path.join(TILES, kind, String(z), String(x), `${y}.webp`);
    if (fs.existsSync(p)) comps.push({ input: p, left: (x - x0) * 256, top: (y - y0) * 256 });
  }
  return sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(comps);
}

// ---- elevation -------------------------------------------------------------
const demRaw = await (await mosaic('dem', Z, X0, X1, Y0, Y1)).raw().toBuffer();
const insRaw = await (await mosaic('inset', Z, X0, X1, Y0, Y1)).raw().toBuffer();
const elevFull = new Float32Array(MW * MH), insFull = new Uint8Array(MW * MH);
let bx0 = MW, bx1 = 0, by0 = MH, by1 = 0;
for (let i = 0; i < MW * MH; i++) {
  const e = demRaw[i * 4] * 256 + demRaw[i * 4 + 1] + demRaw[i * 4 + 2] / 256 - 32768;
  elevFull[i] = e > 100 ? e : 0;
  const ei = insRaw[i * 4] * 256 + insRaw[i * 4 + 1] + insRaw[i * 4 + 2] / 256 - 32768;
  insFull[i] = ei > 100 ? 1 : 0;
  if (e > 100) { const x = i % MW, y = (i / MW) | 0; bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
}
const PAD = 6;
const CX = bx0 - PAD, CY = by0 - PAD, W = bx1 - bx0 + 1 + 2 * PAD, H = by1 - by0 + 1 + 2 * PAD;
const elev = new Float32Array(W * H), inside = new Uint8Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  elev[y * W + x] = elevFull[(y + CY) * MW + x + CX];
  inside[y * W + x] = insFull[(y + CY) * MW + x + CX];
}
// The outline has a few small enclosed gaps (slivers between municipalities). A painter would not
// leave holes in the valley floor: close them, borrowing the elevation from the ground around.
const holes = [];
{ const out = new Uint8Array(W * H), st = [];
  for (let x = 0; x < W; x++) st.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) st.push(y * W, y * W + W - 1);
  while (st.length) { const i = st.pop(); if (out[i] || inside[i]) continue; out[i] = 1; const x = i % W, y = (i / W) | 0; if (x > 0) st.push(i - 1); if (x < W - 1) st.push(i + 1); if (y > 0) st.push(i - W); if (y < H - 1) st.push(i + W); }
  for (let i = 0; i < W * H; i++) if (!inside[i] && !out[i]) holes.push(i);
  const known = new Uint8Array(inside);
  for (let pass = 0; pass < 200; pass++) {
    const todo = holes.filter((i) => !known[i]); if (!todo.length) break;
    const upd = [];
    for (const i of todo) { let s = 0, n = 0; for (const j of [i - 1, i + 1, i - W, i + W]) if (known[j]) { s += elev[j]; n++; } if (n) upd.push([i, s / n]); }
    for (const [i, v] of upd) { elev[i] = v; known[i] = 1; }
  }
  for (const i of holes) inside[i] = 1;
  console.log('holes closed:', holes.length);
}
const terr = Buffer.alloc(W * H * 4);
for (let i = 0; i < W * H; i++) {
  const q = Math.round(elev[i] * 16);
  terr[i * 4] = q >> 8; terr[i * 4 + 1] = q & 255; terr[i * 4 + 2] = inside[i] ? 255 : 0; terr[i * 4 + 3] = 255;
}
await sharp(terr, { raw: { width: W, height: H, channels: 4 } }).webp({ lossless: true, effort: 6 }).toFile(path.join(OUT, 'terreny.webp'));

// ---- orthophoto, reduced to DEM resolution ----------------------------------
const ortoBig = await (await mosaic('imagery', 12, X0 * 2, X1 * 2 + 1, Y0 * 2, Y1 * 2 + 1)).png().toBuffer();
{ const o = await sharp(ortoBig)
    .extract({ left: CX * 2, top: CY * 2, width: W * 2, height: H * 2 })
    .flatten({ background: { r: 0, g: 0, b: 0 } })
    .resize(W, H, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer();
  // the closed gaps have no photo: borrow the colour around them
  const known = new Uint8Array(W * H).fill(1); for (const i of holes) known[i] = 0;
  for (let pass = 0; pass < 200; pass++) {
    const todo = holes.filter((i) => !known[i]); if (!todo.length) break;
    const upd = [];
    for (const i of todo) { const s = [0, 0, 0]; let n = 0; for (const j of [i - 1, i + 1, i - W, i + W]) if (known[j]) { s[0] += o[j * 3]; s[1] += o[j * 3 + 1]; s[2] += o[j * 3 + 2]; n++; } if (n) upd.push([i, s.map((v) => v / n)]); }
    for (const [i, v] of upd) { o[i * 3] = v[0]; o[i * 3 + 1] = v[1]; o[i * 3 + 2] = v[2]; known[i] = 1; }
  }
  await sharp(o, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 72, effort: 6 }).toFile(path.join(OUT, 'orto.webp')); }

// ---- hydrology: priority-flood fill + D8 flow accumulation -----------------
const N = W * H;
const isIn = (i) => inside[i] === 1;
const filled = new Float32Array(N).fill(Infinity);
class Heap { constructor() { this.k = []; this.v = []; } get size() { return this.k.length; }
  push(k, v) { const K = this.k, V = this.v; let i = K.length; K.push(k); V.push(v); while (i > 0) { const p = (i - 1) >> 1; if (K[p] <= K[i]) break; [K[p], K[i]] = [K[i], K[p]]; [V[p], V[i]] = [V[i], V[p]]; i = p; } }
  pop() { const K = this.k, V = this.v; const k = K[0], v = V[0]; const lk = K.pop(), lv = V.pop(); if (K.length) { K[0] = lk; V[0] = lv; let i = 0; for (;;) { let l = 2 * i + 1, r = l + 1, m = i; if (l < K.length && K[l] < K[m]) m = l; if (r < K.length && K[r] < K[m]) m = r; if (m === i) break; [K[m], K[i]] = [K[i], K[m]]; [V[m], V[i]] = [V[i], V[m]]; i = m; } } return [k, v]; } }
const heap = new Heap(), done = new Uint8Array(N);
const NB = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x; if (!isIn(i)) continue;
  let edge = false;
  for (const [dx, dy] of NB) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H || !isIn(yy * W + xx)) edge = true; }
  if (edge) { filled[i] = elev[i]; heap.push(elev[i], i); done[i] = 1; }
}
const order = [];
while (heap.size) {
  const [k, i] = heap.pop(); order.push(i);
  const x = i % W, y = (i / W) | 0;
  for (const [dx, dy] of NB) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const j = yy * W + xx; if (done[j] || !isIn(j)) continue; done[j] = 1; filled[j] = Math.max(elev[j], k + 0.01); heap.push(filled[j], j); }
}
// Flow direction: steepest descent on the filled surface. Accumulate from the top down.
const down = new Int32Array(N).fill(-1);
for (const i of order) {
  const x = i % W, y = (i / W) | 0; let best = -1, bs = 0;
  for (const [dx, dy] of NB) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const j = yy * W + xx; if (!isIn(j)) continue; const s = (filled[i] - filled[j]) / Math.hypot(dx, dy); if (s > bs) { bs = s; best = j; } }
  down[i] = best;
}
const acc = new Float32Array(N).fill(1);
for (let n = order.length - 1; n >= 0; n--) { const i = order[n]; if (down[i] >= 0) acc[down[i]] += acc[i]; }
// Trace streams.
const THR = 900;
const hasUp = new Uint8Array(N);
for (let i = 0; i < N; i++) if (isIn(i) && acc[i] >= THR && down[i] >= 0) hasUp[down[i]] = 1;
const seen = new Uint8Array(N), rivers = [];
const heads = [];
for (let i = 0; i < N; i++) if (isIn(i) && acc[i] >= THR) {
  // a head is a stream cell with no upstream stream cell
  let up = false; const x = i % W, y = (i / W) | 0;
  for (const [dx, dy] of NB) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const j = yy * W + xx; if (isIn(j) && acc[j] >= THR && down[j] === i) up = true; }
  if (!up) heads.push(i);
}
heads.sort((a, b) => acc[b] - acc[a]);
for (const h of heads) {
  const pts = []; let i = h;
  while (i >= 0) { pts.push(i); if (seen[i]) break; seen[i] = 1; i = down[i]; }
  if (pts.length < 6) continue;
  const line = [];
  for (let n = 0; n < pts.length; n += 2) { const p = pts[n]; line.push(p % W, (p / W) | 0, Math.round(Math.sqrt(acc[p]))); }
  const p = pts[pts.length - 1]; line.push(p % W, (p / W) | 0, Math.round(Math.sqrt(acc[p])));
  rivers.push(line);
}
// Lakes: flat patches (filled == raw, zero gradient) high in the mountains.
const flat = new Uint8Array(N);
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
  const i = y * W + x; if (!isIn(i)) continue;
  let same = 0; for (const [dx, dy] of NB) if (Math.abs(elev[i + dy * W + dx] - elev[i]) < 0.3) same++;
  if (same >= 6) flat[i] = 1;
}
const lab = new Int32Array(N).fill(-1), lakes = [];
for (let i = 0; i < N; i++) if (flat[i] && lab[i] < 0) {
  const stack = [i], cells = []; lab[i] = lakes.length;
  while (stack.length) { const c = stack.pop(); cells.push(c); const x = c % W, y = (c / W) | 0; for (const [dx, dy] of NB) { const j = (y + dy) * W + x + dx; if (j >= 0 && j < N && flat[j] && lab[j] < 0) { lab[j] = lakes.length; stack.push(j); } } }
  if (cells.length >= 8) {
    let sx = 0, sy = 0; for (const c of cells) { sx += c % W; sy += (c / W) | 0; }
    const mx = sx / cells.length, my = sy / cells.length; let sxx = 0, syy = 0, sxy = 0;
    for (const c of cells) { const dx = (c % W) - mx, dy = ((c / W) | 0) - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
    lakes.push({ x: +mx.toFixed(1), y: +my.toFixed(1), n: cells.length, sxx: +(sxx / cells.length).toFixed(2), syy: +(syy / cells.length).toFixed(2), sxy: +(sxy / cells.length).toFixed(2), alt: Math.round(elev[cells[0]]) });
  } else lakes.push(null);
}
const lakeList = lakes.filter(Boolean);

// ---- places ----------------------------------------------------------------
const world = 256 * 2 ** Z;
const px = (lng) => ((lng + 180) / 360) * world - X0 * 256 - CX;
const py = (lat) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * world - Y0 * 256 - CY; };
const places = JSON.parse(fs.readFileSync(path.join(REPO, 'public/data/places.geojson'), 'utf8')).features.map((f) => {
  const [lng, lat] = f.geometry.coordinates, x = px(lng), y = py(lat);
  const e = elev[Math.round(y) * W + Math.round(x)] || 0;
  return { n: f.properties.name, p: f.properties.priority, k: f.properties.kind, a: f.properties.altitude ?? (e > 100 ? Math.round(e / 5) * 5 : null), x: +x.toFixed(1), y: +y.toFixed(1), s: f.properties.sector };
}).sort((a, b) => b.p - a.p || a.n.localeCompare(b.n, 'ca'));

fs.writeFileSync(path.join(OUT, 'vall.json'), JSON.stringify({ w: W, h: H, mpp: +(156543.03392 * Math.cos((42.45 * Math.PI) / 180) / 2 ** Z).toFixed(2), rivers, lakes: lakeList, places }));
console.log({ W, H, CX, CY, rivers: rivers.length, lakes: lakeList.length, places: places.length });
for (const f of fs.readdirSync(OUT)) console.log(f, fs.statSync(path.join(OUT, f)).size);
console.log(lakeList.sort((a, b) => b.n - a.n).slice(0, 12));
