// Stage E: choose a sheet of glass for every piece (colour, texture type, streak direction).
import { hash2 } from './terrain.mjs';
import { WW, WH } from './oblique.mjs';
import { K } from './scene.mjs';

const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const P = {
  sky: ['#1d54b6', '#2b6ccc', '#3f86dc', '#62a2e6', '#93c2ee', '#c6def0'].map(hex),
  cloud: ['#a9a6dc', '#d8d2ef', '#fbf6ea'].map(hex),
  far: ['#8f8fd2', '#a7a3df', '#7f98d0', '#97aedd', '#7fa6b8', '#97bcc4'].map(hex),
  snow: ['#a8aee6', '#d3d8f5', '#f7f8ff'].map(hex),
  rock: ['#8676b4', '#a898c8', '#d2b9cd'].map(hex),
  alpine: ['#86ae62', '#b0cf6e', '#d4e38c'].map(hex),
  meadow: ['#6db35a', '#9ccf5e', '#c9e172'].map(hex),
  forest: ['#1b5546', '#2a6c50', '#3f8a52'].map(hex),
  tree: ['#16463a', '#2f7449'].map(hex), trunk: hex('#6e4a2c'),
  field: ['#cfe274', '#aed866', '#efd263', '#e8b24c', '#c2d86c', '#98cc5c', '#f3df8e', '#dcc464'].map(hex),
  river: hex('#3a7ed8'), lake: hex('#2c69c6'),
  roof: [hex('#cc3f2c'), hex('#b8462e'), hex('#d4583a')], towerRoof: hex('#8c3828'),
  wall: hex('#f3e5bd'), tower: hex('#ecdcb8'), sheep: hex('#fcfbf3'),
  jewel: ['#b20f2b', '#1b3a9e', '#b20f2b', '#1b3a9e', '#b20f2b', '#1d7a42'].map(hex),
  pearl: hex('#f4edd2'), band: hex('#f4e6b0'),
  haze: hex('#bcc6ea'),
};
export const TYPE = { STREAKY: 0, SEEDY: 1, OPAL: 2, RIPPLE: 3, ANTIQUE: 4, JEWEL: 5 };

function rgb2hsl([r, g, b]) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
  if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; }
  return [h, s, l];
}
function hsl2rgb([h, s, l]) {
  if (!s) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

export function pieceAttributes(sc, sg) {
  const n = sg.count, N = WW * WH;
  const area = new Float64Array(n + 1), dsum = new Float64Array(n + 1), tsum = new Float64Array(n + 1), hz = new Float64Array(n + 1);
  const keyOf = new Int32Array(n + 1), sx = new Float64Array(n + 1), sy = new Float64Array(n + 1);
  const x0 = new Float64Array(n + 1).fill(1e9), y0 = new Float64Array(n + 1).fill(1e9), x1 = new Float64Array(n + 1), y1 = new Float64Array(n + 1);
  for (let i = 0; i < N; i++) {
    const a = sg.label[i]; if (!a) continue;
    const x = i % WW, y = (i / WW) | 0;
    area[a]++; dsum[a] += sc.depth[i]; tsum[a] += sc.tone[i]; hz[a] += sc.haze[i]; keyOf[a] = sc.key[i]; sx[a] += x; sy[a] += y;
    x0[a] = Math.min(x0[a], x); y0[a] = Math.min(y0[a], y); x1[a] = Math.max(x1[a], x); y1[a] = Math.max(y1[a], y);
  }
  const pieces = [];
  for (let a = 1; a <= n; a++) {
    const k = keyOf[a], kind = Math.floor(k / 100000), m = sc.meta.get(k) || {};
    const depth = dsum[a] / area[a], haze = hz[a] / area[a] > 0.5;
    const r = (s) => hash2(a, s, 4242);
    let col, type = TYPE.STREAKY, angle = r(1) * Math.PI, jitter = 0.05, atm = true, village = 0;
    switch (kind) {
      case K.SKY: col = P.sky[m.tone]; type = r(2) < 0.35 ? TYPE.SEEDY : TYPE.ANTIQUE; angle = (r(1) - 0.5) * 0.5; jitter = 0.035; atm = false; break;
      case K.CLOUD: col = P.cloud[m.tone]; type = TYPE.OPAL; angle = (r(1) - 0.5) * 0.8; jitter = 0.025; atm = false; break;
      case K.FAR: col = P.far[m.tone * 2 + m.lit]; type = TYPE.ANTIQUE; angle = (r(1) - 0.5) * 0.4; atm = false; break;
      case K.SNOW: col = P.snow[m.tone]; type = TYPE.OPAL; jitter = 0.025; break;
      case K.ROCK: col = P.rock[m.tone]; type = TYPE.STREAKY; break;
      case K.ALPINE: col = P.alpine[m.tone]; break;
      case K.MEADOW: col = P.meadow[m.tone]; break;
      case K.FOREST: col = P.forest[m.tone]; type = r(2) < 0.4 ? TYPE.SEEDY : TYPE.STREAKY; jitter = 0.07; break;
      case K.FIELD: col = P.field[Math.floor(hash2(m.parcel % 9973, 3, 5) * P.field.length)]; angle = -0.42 + (r(1) - 0.5) * 0.2; jitter = 0.04; break;
      case K.RIVER: col = P.river; type = TYPE.RIPPLE; angle = 0; jitter = 0.03; break;
      case K.LAKE: col = P.lake; type = TYPE.RIPPLE; angle = 0; break;
      case K.ROOF: col = m.tower ? P.towerRoof : P.roof[Math.floor(r(3) * 3)]; village = m.village; jitter = 0.03; atm = false; type = TYPE.JEWEL; break;
      case K.WALL: col = P.wall; village = m.village; type = TYPE.OPAL; atm = false; break;
      case K.TOWER: col = P.tower; village = m.village; type = TYPE.OPAL; atm = false; break;
      case K.TREE: col = P.tree[m.tone]; type = TYPE.STREAKY; angle = Math.PI / 2 + (r(1) - 0.5) * 0.3; atm = false; jitter = 0.05; break;
      case K.TRUNK: col = P.trunk; type = TYPE.STREAKY; angle = Math.PI / 2; atm = false; break;
      case K.SHEEP: col = P.sheep; type = TYPE.OPAL; atm = false; jitter = 0.01; break;
      case K.JEWEL: col = P.jewel[m.jewel % 2 === 0 ? 0 : 1]; if (m.jewel % 8 === 3) col = P.jewel[5]; type = TYPE.JEWEL; atm = false; jitter = 0.03; break;
      case K.PEARL: col = P.pearl; type = TYPE.OPAL; atm = false; jitter = 0.02; break;
      case K.BANDG: col = P.band; type = TYPE.ANTIQUE; angle = 0.05; atm = false; break;
      default: col = [1, 0, 1];
    }
    // every sheet of glass is slightly different
    let [h, s, l] = rgb2hsl(col);
    h += (r(5) - 0.5) * jitter * 0.35; l = Math.max(0.03, Math.min(0.98, l + (r(6) - 0.5) * jitter * 1.4)); s = Math.max(0, Math.min(1, s + (r(7) - 0.5) * jitter));
    col = hsl2rgb([h, s, l]);
    if (atm) col = mix(col, P.haze, Math.min(0.4, depth * depth * 0.2 + (haze ? 0.1 : 0)));
    pieces.push({ id: a, kind, col, type, angle, seed: Math.floor(r(9) * 255), village, area: area[a], cx: sx[a] / area[a], cy: sy[a] / area[a],
      bbox: [x0[a], y0[a], x1[a] + 1, y1[a] + 1], haze, depth, parcel: m.parcel || 0, tone: tsum[a] / area[a] });
  }
  return pieces;
}
