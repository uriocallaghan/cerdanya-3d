// Stage 3 — the ground painting. Flat gouache colour chosen per pixel from what the map says is
// there (meadow, the patchwork of fields, forest floor, rock, snow, water), then one of a few
// light tones (sunlit / plain / shaded / deep shade) with crisp, slightly trembling boundaries.
import { createCanvas } from '@napi-rs/canvas';
import { bil, clamp, sstep, mix, fbm, vnoise, hash2, hex } from './util.mjs';
import { CELL } from './terrain.mjs';
import { MX0, MX1, MY0, MY1, S, BAND } from './project.mjs';

const C = Object.fromEntries(Object.entries({
  meadowLow: '#9ccb5c', meadowLowSun: '#bcd96a', meadowMid: '#7fbe5a', meadowMidSun: '#a4d062',
  alpine: '#bccb74', alpineSun: '#d7dc8a', forest: '#2f6b4f', forestSun: '#44824f',
  rock: '#d2cadb', rockSun: '#f3eadf', snow: '#f1f4ff', snowSun: '#ffffff',
  river: '#5aa6e0', riverEdge: '#d5ecf6', lake: '#4c98dc', lakeLight: '#8cc6ee',
  gold: '#ecd070', straw: '#f4e4a2', ochre: '#d3aa6c', fieldGreen: '#a6d060', fieldLight: '#c4dc74', fieldDeep: '#74b958',
  hedge: '#3d7a4c', haze: '#cfe0f6', cream: '#fff3c4', shadeTint: '#4a5c9c', village: '#f1e2b4',
}).map(([k, v]) => [k, hex(v)]));

// light from the west-south-west, mid afternoon
const AZ = (240 * Math.PI) / 180, ALT = (40 * Math.PI) / 180;
const SUN = [Math.sin(AZ) * Math.cos(ALT), -Math.cos(AZ) * Math.cos(ALT), Math.sin(ALT)];   // x east, y south, z up
const FLAT = SUN[2];

export function prepareGround(T, places) {
  const { W2, Hh2, H2, HB2 } = T;
  const grad = (F) => { const gx = new Float32Array(W2 * Hh2), gy = new Float32Array(W2 * Hh2); for (let y = 1; y < Hh2 - 1; y++) for (let x = 1; x < W2 - 1; x++) { const i = y * W2 + x; gx[i] = F[i + 1] - F[i - 1]; gy[i] = F[i + W2] - F[i - W2]; } return [gx, gy]; };
  const [gxF, gyF] = grad(H2), [gxB, gyB] = grad(HB2);     // metres per map px

  // rivers and their pale banks, rasterised in map space (4 px per map px)
  const RS = 4, rw = Math.ceil((MX1 - MX0) * RS), rh = Math.ceil((MY1 - MY0 + 2 * BAND) * RS);
  const rc = createCanvas(rw, rh), g = rc.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, rw, rh); g.lineCap = 'round'; g.lineJoin = 'round'; g.globalCompositeOperation = 'lighter';
  const width = (acc, x, y) => clamp(0.55 + 0.105 * Math.sqrt(acc / 1000), 0, 2.4) * (0.8 + 0.4 * vnoise(x * 0.35, y * 0.35, 3));
  for (const pass of [0, 1]) for (const r of T.rivers) for (let k = 1; k < r.length; k++) {
    const a = r[k - 1], b = r[k], w = width((a[2] + b[2]) / 2, b[0], b[1]);
    g.strokeStyle = pass ? '#00ff00' : '#ff0000'; g.lineWidth = (pass ? w : w + 0.75) * RS;
    g.beginPath(); g.moveTo((a[0] - MX0) * RS, (a[1] - MY0 + BAND) * RS); g.lineTo((b[0] - MX0) * RS, (b[1] - MY0 + BAND) * RS); g.stroke();
  }
  const rd = g.getImageData(0, 0, rw, rh).data, bank = new Float32Array(rw * rh), water = new Float32Array(rw * rh);
  for (let i = 0; i < rw * rh; i++) { bank[i] = rd[i * 4] / 255; water[i] = rd[i * 4 + 1] / 255; }

  // a pale, trodden patch under every village
  const vill = new Float32Array(W2 * Hh2);
  for (const p of places) {
    const rad = [0, 1.5, 2.3, 3.4, 5.2][p.priority] * 2;
    for (let y = Math.floor(p.my * 2 - rad * 2); y <= p.my * 2 + rad * 2; y++) for (let x = Math.floor(p.mx * 2 - rad * 2); x <= p.mx * 2 + rad * 2; x++) {
      if (x < 0 || y < 0 || x >= W2 || y >= Hh2) continue;
      const d = Math.hypot(x - p.mx * 2, (y - p.my * 2) * 1.25) / rad; vill[y * W2 + x] = Math.max(vill[y * W2 + x], 1 - d);
    }
  }
  return { gxF, gyF, gxB, gyB, RS, rw, rh, bank, water, vill, cells: new Map() };
}

// the patchwork: a jittered, slightly turned grid of fields
const QS = 5.2, QA = 0.42, QC = Math.cos(QA), QSN = Math.sin(QA);
function fieldCell(T, G, cx, cy) {
  const key = cx * 4096 + cy; let c = G.cells.get(key);
  if (c) return c;
  const sx = cx + 0.5 + (hash2(cx, cy, 1) - 0.5) * 0.74, sy = cy + 0.5 + (hash2(cx, cy, 2) - 0.5) * 0.74;
  const mx = (sx * QC + sy * QSN) * QS, my = (-sx * QSN + sy * QC) * QS;   // back to map space
  const lum = bil(T.lum, T.W2, T.Hh2, mx * 2, my * 2), south = sstep(0.2, 0.3, bil(T.warmBroad, T.W2, T.Hh2, mx * 2, my * 2));
  const bright = sstep(mix(118, 92, south), mix(150, 128, south), lum), r = hash2(cx, cy, 3), r2 = hash2(cx, cy, 4);
  let cls;   // 0 green 1 light green 2 gold 3 straw 4 ochre 5 deep green
  if (r < 0.1 + 0.62 * bright) cls = r2 < 0.5 ? 2 : r2 < 0.8 ? 3 : 4;
  else cls = r2 < 0.42 ? 0 : r2 < 0.74 ? 1 : 5;
  c = { sx, sy, cls, ang: hash2(cx, cy, 5) * Math.PI, id: (cx * 73856093) ^ (cy * 19349663), tone: hash2(cx, cy, 6) };
  G.cells.set(key, c); return c;
}
const FIELD = [C.fieldGreen, C.fieldLight, C.gold, C.straw, C.ochre, C.fieldDeep];
const q = { cls: 0, edge: 0, hedge: false, stripe: 0, tone: 0 };
function quilt(T, G, mx, my) {
  // a touch of warp so borders are not ruler-straight
  const wxn = mx + (vnoise(mx * 0.7, my * 0.7, 21) - 0.5) * 0.7, wyn = my + (vnoise(mx * 0.7, my * 0.7, 22) - 0.5) * 0.7;
  const u = (wxn * QC - wyn * QSN) / QS, v = (wxn * QSN + wyn * QC) / QS, iu = Math.floor(u), iv = Math.floor(v);
  let d1 = 1e9, d2 = 1e9, c1 = null, c2 = null;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const c = fieldCell(T, G, iu + i, iv + j), d = (c.sx - u) * (c.sx - u) + (c.sy - v) * (c.sy - v);
    if (d < d1) { d2 = d1; c2 = c1; d1 = d; c1 = c; } else if (d < d2) { d2 = d; c2 = c; }
  }
  const sep = Math.hypot(c1.sx - c2.sx, c1.sy - c2.sy);
  q.edge = ((d2 - d1) / (2 * sep)) * QS;            // distance to the field border, in map px
  q.cls = c1.cls; q.tone = c1.tone;
  q.hedge = hash2(c1.id ^ c2.id, c1.id + c2.id, 7) < 0.5;
  q.stripe = Math.sin((u * Math.cos(c1.ang) + v * Math.sin(c1.ang)) * 52);
  return q;
}

const out = new Float32Array(4);
// classification only — shared with the stamp placement
export function fieldAt(T, G, mx, my) { return quilt(T, G, mx, my); }
export function landAt(T, G, mx, my) {
  const { W2, Hh2 } = T, x2 = mx * 2 - 0.5, y2 = my * 2 - 0.5;
  const h = bil(T.H2, W2, Hh2, x2, y2);
  const n1 = fbm(mx * 0.33, my * 0.33, 3, 11), n2 = fbm(mx * 1.1, my * 1.1, 2, 12);
  const slope = bil(T.slope, W2, Hh2, x2, y2);
  const forest = bil(T.forest, W2, Hh2, x2, y2) + (n2 - 0.5) * 0.22;
  const plain = bil(T.plain, W2, Hh2, x2, y2) + (n2 - 0.5) * 0.25;
  const lake = bil(T.lake, W2, Hh2, x2, y2);
  const rx = (mx - MX0) * G.RS - 0.5, ry = (my - MY0 + BAND) * G.RS - 0.5;
  const water = bil(G.water, G.rw, G.rh, rx, ry), bank = bil(G.bank, G.rw, G.rh, rx, ry);
  const hs = h + (n1 - 0.5) * 330 + (n2 - 0.5) * 120;
  let kind;   // 0 meadow 1 field 2 forest 3 rock 4 snow 5 river 6 lake
  if (lake > 0.5) kind = 6;
  else if (water > 0.5) kind = 5;
  else if (hs > 2640) kind = 4;
  else if (hs > 2370 || (slope + (n2 - 0.5) * 14 > 38 && h > 1750)) kind = 3;
  else if (forest > 0.5) kind = 2;
  else if (plain > 0.5) kind = 1;
  else kind = 0;
  return { kind, h, slope, bank, forest, plain, n1, n2, hs };
}

// which of the light tones falls here: 2 sunlit, 1 plain, 0 shade, -1 deep shade
const ZS = 2.3 / (2 * CELL);
const lightOf = (gx, gy) => { const nx = -gx * ZS, ny = -gy * ZS, l = 1 / Math.hypot(nx, ny, 1); return (nx * SUN[0] + ny * SUN[1] + SUN[2]) * l; };
export function toneAt(T, G, mx, my) {
  const { W2, Hh2 } = T, x2 = mx * 2 - 0.5, y2 = my * 2 - 0.5;
  const Lf = lightOf(bil(G.gxF, W2, Hh2, x2, y2), bil(G.gyF, W2, Hh2, x2, y2)), Lb = lightOf(bil(G.gxB, W2, Hh2, x2, y2), bil(G.gyB, W2, Hh2, x2, y2));
  const t = 0.5 * Lf + 0.5 * Lb - FLAT + (fbm(mx * 1.7, my * 1.7, 2, 14) - 0.5) * 0.11;
  return t > 0.085 ? 2 : t > -0.12 ? 1 : t > -0.34 ? 0 : -1;
}

export function paintPixel(T, G, mx, my, cover) {
  const { W2, Hh2 } = T, x2 = mx * 2 - 0.5, y2 = my * 2 - 0.5;
  const L0 = landAt(T, G, mx, my), { kind, h, n1, n2 } = L0;
  const tone = toneAt(T, G, mx, my);
  let base, sun;
  let flat = false;
  if (kind === 6) { base = sun = C.lake; flat = true; }
  else if (kind === 5) { base = sun = C.river; flat = true; }
  else if (kind === 4) { base = C.snow; sun = C.snowSun; }
  else if (kind === 3) { base = C.rock; sun = C.rockSun; }
  else if (kind === 2) { base = C.forest; sun = C.forestSun; }
  else if (kind === 1) { const f = quilt(T, G, mx, my); base = sun = FIELD[f.cls]; }
  else if (L0.hs > 2020) { base = C.alpine; sun = C.alpineSun; }
  else if (h + (n2 - 0.5) * 240 > 1480) { base = C.meadowMid; sun = C.meadowMidSun; }
  else { base = C.meadowLow; sun = C.meadowLowSun; }
  let r, g, b;
  if (tone === 2) { r = sun[0]; g = sun[1]; b = sun[2]; } else { r = base[0]; g = base[1]; b = base[2]; }
  if (kind === 1) {
    // field furniture: plough lines, a darker seam, hedges
    const f = q, k = 0.94 + f.tone * 0.12;
    r *= k; g *= k; b *= k;
    if ((f.cls === 2 || f.cls === 4) && f.stripe > 0.45) { r *= 0.93; g *= 0.93; b *= 0.9; }
    if ((f.cls === 0 || f.cls === 5) && f.stripe > 0.8) { r *= 1.05; g *= 1.04; }
    if (f.edge < 0.2) { if (f.hedge) { r = mix(r, C.hedge[0], 0.9); g = mix(g, C.hedge[1], 0.9); b = mix(b, C.hedge[2], 0.9); } else { r *= 0.86; g *= 0.88; b *= 0.84; } }
  }
  if (!flat) {
    // brush dabs: two flat variations of every colour
    const d = fbm(mx * 0.5 + 2.5 * n1, my * 0.75, 2, 31);
    if (d > 0.58) { r *= 1.05; g *= 1.045; b *= 0.99; } else if (d < 0.42) { r *= 0.95; g *= 0.965; b *= 1.0; }
    if (tone === 0 || tone === -1) {
      const s = tone === 0 ? 1 : 1.4;
      const pale = kind === 4 ? 0.55 : kind === 3 ? 0.78 : kind === 2 ? 0.7 : 1;
      r *= 1 - 0.36 * s * pale; g *= 1 - 0.2 * s * pale; b *= 1 - 0.02 * s;
      r = mix(r, C.shadeTint[0], 0.12 * s); g = mix(g, C.shadeTint[1], 0.12 * s); b = mix(b, C.shadeTint[2], 0.12 * s);
    }
  } else {
    // water: a paler ripple band and a light rim
    if (vnoise(mx * 0.6, my * 3.2, 41) > 0.62) { r = mix(r, C.lakeLight[0], 0.55); g = mix(g, C.lakeLight[1], 0.55); b = mix(b, C.lakeLight[2], 0.55); }
  }
  if (kind !== 5 && kind !== 6 && L0.bank > 0.35 && kind !== 4) { const k = kind === 2 ? 0.35 : 0.6; r = mix(r, C.riverEdge[0], k); g = mix(g, C.riverEdge[1], k); b = mix(b, C.riverEdge[2], k); }
  // village ground
  const v = bil(G.vill, W2, Hh2, x2, y2) + (n2 - 0.5) * 0.3;
  if (v > 0.42 && kind < 3) { r = mix(r, C.village[0], 0.7); g = mix(g, C.village[1], 0.7); b = mix(b, C.village[2], 0.7); }
  // streaks of the brush, and distance going blue
  const st = 1 + (vnoise(mx * 1.4, my * 6.5, 51) - 0.5) * 0.05;
  r *= st; g *= st; b *= st;
  const far = Math.pow(clamp(1 - (my - MY0) / (MY1 - MY0), 0, 1), 1.4) * 0.22;
  r = mix(r, C.haze[0], far); g = mix(g, C.haze[1], far); b = mix(b, C.haze[2], far);
  out[0] = r; out[1] = g; out[2] = b; out[3] = cover * 255;
  return out;
}

export function paintGround(T, P, G, R) {
  const { W, Hh, src, scale } = R, px = new Uint8ClampedArray(W * Hh * 4);
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    const my = src[y * W + x]; if (Number.isNaN(my)) continue;
    const mx = MX0 + (x + 0.5) / (S * scale), cv = P.cover(mx, my);
    if (cv <= 0) continue;
    const c = paintPixel(T, G, mx, my, cv), o = (y * W + x) * 4;
    px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = c[3];
  }
  return px;
}
