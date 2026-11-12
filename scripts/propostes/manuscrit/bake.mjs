// «Manuscrit» bake: paints the whole leaf with Canvas 2D and writes
//   public/propostes/manuscrit/leaf.webp   — what the eye sees (RGB) + leaf outline (A)
//   public/propostes/manuscrit/mat.webp    — R burnished gold, G relief (gesso − tooling), B shell gold
//   public/propostes/manuscrit/places.json — village anchors in leaf pixels
// Run from the repo root: node scripts/propostes/manuscrit/bake.mjs [--preview out.png]
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { Path2D } from '@napi-rs/canvas';
import { terrain } from './cache.mjs';
import { loadPlaces, ROOT } from './data.mjs';
import { paintMiniature } from './miniature.mjs';
import { Layers } from './layers.mjs';
import { LEAF, MINI, MINI_OPTS } from './config.mjs';
import { rng, fbm, vnoise, clamp, smooth } from './noise.mjs';
import * as O from './ornament.mjs';

const OUT = path.join(ROOT, 'public/propostes/manuscrit');
const args = process.argv.slice(2);
const preview = args.includes('--preview') ? args[args.indexOf('--preview') + 1] : null;

Math.random = rng(1406);
const R = rng(2026);
const { W, H } = LEAF;
const t0 = Date.now();
const T = await terrain();
const places = loadPlaces();

const L = new Layers(W, H);
O.vellum(L, W, H, R);

// --- text geometry
const TXT = {
  x0: MINI.x, x1: MINI.x + MINI.w, y0: 1706, pitch: 62, nib: 6.6, lines: 9,
  initLines: 4, initW: 236,
  rubric: 'Ací comença lo mes de juliol, que és temps de segar e de batre.',
  body: [
    ['a Cerdanya és vall plana e graciosa, closa entre altes muntanyes axí com hort tancat, on lo sol de juliol daura los blats e les herbes.', O.INK],
    ['¶', O.BLUE], ['De la sega.', O.RED],
    ['Los segadors seguen ab les falçs e lliguen les garbes, e les dones cullen les espigues que romanen.', O.INK],
    ['¶', O.RED], ['Del batre.', O.BLUE],
    ['En les eres los cavalls trepitgen lo gra, e lo vent se n\'emporta la palla.', O.INK],
    ['¶', O.BLUE], ['Del pasturar.', O.RED],
    ['Los pastors pugen les ovelles als cortals alts, e les vaques porten esquelles qui sonen per tots los prats. Puigcerdà, vila reial, guarda la vall, e lo Segre hi passa ab aigua clara qui fa moldre los molins.', O.INK],
    ['Beneïda sia aquesta terra.', O.RED],
  ],
};
O.ruling(L.A, MINI, TXT);

// --- the miniature
const mini = paintMiniature(T, places, MINI_OPTS);
console.log('miniature', Date.now() - t0, 'ms');
const inner = O.frame(L, MINI, R);
const bx = MINI.x + MINI.band, by = MINI.y + MINI.band;
L.composite(mini.L, bx, by, (c) => O.archClip(c, bx, by, bx + MINI_OPTS.MW, by + MINI_OPTS.MH, MINI.arch));
O.fillet(L, MINI);

// --- text & initial
const nLines = O.textBlock(L, TXT, R);
console.log('text lines', nLines);
O.initialL(L, { x: TXT.x0, y: TXT.y0 + 14, s: TXT.initW - 4 }, R);

// --- borders
O.barBorder(L, 172, MINI.y, TXT.y0 + TXT.pitch * (nLines + 0.3), 20);
O.vineField(L, { x: 34, y: 220, w: 132, h: 2150 }, R, { period: 230, phase: 0.6, offset: 0 });
{ const occ = [];
  O.vineField(L, { x: 1526, y: 210, w: 244, h: 2180 }, R, { period: 300, phase: 1.9, offset: 2, occ });
  O.vineField(L, { x: 1526, y: 210, w: 244, h: 2180 }, R, { period: 300, phase: 1.9 + Math.PI, offset: 4, occ, sprigs: 1.5 }); }
O.vineField(L, { x: 200, y: 40, w: 1320, h: 160 }, R, { period: 270, phase: 0.2, offset: 1 });
O.vineField(L, { x: 214, y: 2302, w: 1290, h: 124 }, R, { period: 300, phase: 2.6, offset: 3 });
// corner acanthus
const cols = [[O.BLUE, O.BLUE_L], [O.RED, O.PINK], [O.GREEN, O.GREEN_L]];
for (const [cx, cy, a] of [[105, 115, 0.75], [1660, 110, 2.4], [105, 2560, -0.75], [1665, 2565, -2.4]]) {
  for (let i = 0; i < 6; i++) O.acanthusLeaf(L, cx, cy, a + (i - 2.5) * 0.48, 72 + R() * 20, 26, cols[i % 3], R);
  const b = new Path2D(); b.arc(cx, cy, 11, 0, Math.PI * 2); L.gold(b); L.A.strokeStyle = O.INK; L.A.lineWidth = 1; L.A.stroke(b);
}
// creatures
L.over(1575, 710, 140, 90, () => O.bird(L, 1645, 760, 1.9, true, 'finch'));
L.over(30, 1270, 140, 90, () => O.bird(L, 100, 1320, 1.5, false, 'blue'));
L.over(1560, 1930, 140, 90, () => O.bird(L, 1630, 1980, 1.8, false, 'finch'));
L.over(1605, 375, 90, 90, () => O.butterfly(L, 1650, 420, 1.5, 0.3));
L.over(965, 75, 90, 90, () => O.butterfly(L, 1010, 120, 1.25, -0.4));
L.over(53, 595, 90, 90, () => O.butterfly(L, 98, 640, 1.2, 0.2));
L.over(1615, 1415, 90, 90, () => O.butterfly(L, 1660, 1460, 1.3, -0.3));
// bas-de-page
O.basDePage(L, { x: 236, y: 2585, w: 1250 }, R);
L.over(1520, 2520, 130, 70, () => O.snail(L, 1585, 2580, 1.5));

console.log('painted', Date.now() - t0, 'ms');

// ------------------------------------------------------------------ material
const leafMask = O.leafOutline(W, H, R);
const albedo = L.A.getImageData(0, 0, W, H).data;
// alpha: leaf outline
const { createCanvas } = await import('@napi-rs/canvas');
const mc = createCanvas(W, H), mx = mc.getContext('2d');
mx.fillStyle = '#000'; mx.fillRect(0, 0, W, H); mx.fillStyle = '#fff'; mx.fill(leafMask);
const mask = mx.getImageData(0, 0, W, H).data;
const G = L.G.getImageData(0, 0, W, H).data, P = L.P.getImageData(0, 0, W, H).data, S = L.S.getImageData(0, 0, W, H).data;
const N = W * H;
const gold = new Float32Array(N), shell = new Float32Array(N), punch = new Float32Array(N);
for (let i = 0; i < N; i++) { gold[i] = G[i * 4] / 255; shell[i] = S[i * 4] / 255; punch[i] = P[i * 4] / 255; }
// gesso: rounded pillow from the gold mask (two box blurs at two radii)
function boxBlur(src, r) {
  const tmp = new Float32Array(N), out = new Float32Array(N);
  for (let y = 0; y < H; y++) { let s = 0; const row = y * W; for (let x = -r; x < W; x++) { if (x + r < W) s += src[row + x + r]; if (x - r - 1 >= 0) s -= src[row + x - r - 1]; if (x >= 0) tmp[row + x] = s / (2 * r + 1); } }
  for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y < H; y++) { if (y + r < H) s += tmp[(y + r) * W + x]; if (y - r - 1 >= 0) s -= tmp[(y - r - 1) * W + x]; if (y >= 0) out[y * W + x] = s / (2 * r + 1); } }
  return out;
}
const b2 = boxBlur(boxBlur(gold, 2), 2), b7 = boxBlur(boxBlur(gold, 6), 6);
const rgba = Buffer.alloc(N * 4), mat = Buffer.alloc(N * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x;
  // wear: the gold rubbed away in places, showing bole; more toward the lower outer corner
  let gm = gold[i];
  if (gm > 0) {
    const thumb = Math.exp(-(((x - W * 0.9) / 320) ** 2 + ((y - H * 0.92) / 300) ** 2));
    const wn = fbm(x / 26, y / 26, 4, 77);
    const wear = smooth(0.76 - thumb * 0.1, 0.8 - thumb * 0.1, wn) * 0.8 + (vnoise(x / 2.2, y / 2.2, 5) > 0.965 ? 0.5 : 0);
    gm *= 1 - clamp(wear);
  }
  // relief: pillow gesso, domed in wide areas; tooling carves into it
  let hgt = clamp(b2[i]) * 0.62 + clamp(b7[i]) * 0.38;
  hgt = Math.pow(hgt, 0.8);
  hgt -= punch[i] * 0.5 * clamp(b2[i] * 1.5);
  const m = mask[i * 4] / 255;
  rgba[i * 4] = albedo[i * 4]; rgba[i * 4 + 1] = albedo[i * 4 + 1]; rgba[i * 4 + 2] = albedo[i * 4 + 2]; rgba[i * 4 + 3] = Math.round(m * 255);
  mat[i * 4] = Math.round(clamp(gm) * 255);
  mat[i * 4 + 1] = Math.round(clamp(hgt * 0.92 + 0.04) * 255);
  mat[i * 4 + 2] = Math.round(clamp(shell[i]) * 255);
  mat[i * 4 + 3] = 255;
}
fs.mkdirSync(OUT, { recursive: true });
await sharp(rgba, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 86, alphaQuality: 90, effort: process.env.FAST ? 2 : 6, smartSubsample: true }).toFile(path.join(OUT, 'leaf.webp'));
await sharp(mat, { raw: { width: W, height: H, channels: 4 } }).removeAlpha().webp({ lossless: true, effort: process.env.FAST ? 2 : 6 }).toFile(path.join(OUT, 'mat.webp'));

// places in leaf coordinates
const out = mini.anchors.map((a) => ({
  name: a.name, p: a.priority, x: Math.round((a.X + bx) * 10) / 10, y: Math.round((a.Y + by) * 10) / 10, v: a.visible ? 1 : 0,
  alt: a.alt, d: (a.description.split(/(?<=\.)\s/)[0] || '').trim(), m: a.municipality,
})).filter((a) => a.x > bx && a.x < bx + MINI_OPTS.MW && a.y > by && a.y < by + MINI_OPTS.MH);
fs.writeFileSync(path.join(OUT, 'places.json'), JSON.stringify({ W, H, mini: { x: bx, y: by, w: MINI_OPTS.MW, h: MINI_OPTS.MH }, places: out }));

if (preview) {
  // flat preview: gold shown as yellow
  const pv = Buffer.alloc(N * 3);
  for (let i = 0; i < N; i++) {
    const g = mat[i * 4] / 255, s = mat[i * 4 + 2] / 255 * 0.8, t = Math.max(g, s), hh = mat[i * 4 + 1] / 255;
    const shade = 0.75 + hh * 0.35;
    pv[i * 3] = albedo[i * 4] * (1 - t) + 230 * t * shade; pv[i * 3 + 1] = albedo[i * 4 + 1] * (1 - t) + 184 * t * shade; pv[i * 3 + 2] = albedo[i * 4 + 2] * (1 - t) + 80 * t * shade;
  }
  await sharp(pv, { raw: { width: W, height: H, channels: 3 } }).png().toFile(preview);
}
const sz = (f) => (fs.statSync(path.join(OUT, f)).size / 1024).toFixed(0) + ' KB';
console.log('done', Date.now() - t0, 'ms', 'leaf', sz('leaf.webp'), 'mat', sz('mat.webp'));
