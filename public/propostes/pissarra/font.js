// «Lletra de mestra»: a single-stroke, rounded school handwriting, drawn as
// polylines so the chalk can write it stroke by stroke. Units: x-height = 1,
// y up while defining; layout() returns y-down coordinates (baseline at 0).
// Commands: M x y | L x y | A cx cy rx ry a0 a1 (degrees, ccw positive) | Q cx cy x y | D x y (dot)

const G = {
  a: [1.05, 'A .46 .5 .42 .5 10 370 M .9 1 L .9 0'],
  b: [1.0, 'M .1 1.55 L .1 0 M .1 .5 A .52 .5 .42 .5 180 -180'],
  c: [0.9, 'A .5 .5 .45 .5 50 310'],
  d: [1.0, 'A .46 .5 .42 .5 10 370 M .88 1.55 L .88 0'],
  e: [0.95, 'M .08 .5 L .9 .5 A .5 .5 .42 .5 0 315'],
  f: [0.7, 'M .7 1.45 A .52 1.22 .25 .25 40 175 L .27 0 M .02 .95 L .6 .95'],
  g: [1.0, 'A .46 .5 .42 .5 10 370 M .88 1 L .88 -.18 A .5 -.18 .38 .38 0 -165'],
  h: [0.95, 'M .1 1.55 L .1 0 M .1 .5 A .45 .58 .35 .38 180 0 L .8 0'],
  i: [0.35, 'M .15 1 L .15 0 D .15 1.38'],
  j: [0.5, 'M .32 1 L .32 -.2 A .05 -.2 .27 .3 0 -150 D .32 1.38'],
  k: [0.85, 'M .1 1.55 L .1 0 M .75 1 L .12 .42 M .35 .62 L .8 0'],
  l: [0.4, 'M .15 1.55 L .15 .18 Q .15 0 .35 .02'],
  m: [1.4, 'M .1 1 L .1 0 M .1 .62 A .37 .66 .27 .32 180 0 L .64 0 M .64 .62 A .91 .66 .27 .32 180 0 L 1.18 0'],
  n: [0.95, 'M .1 1 L .1 0 M .1 .55 A .45 .6 .35 .38 180 0 L .8 0'],
  o: [1.0, 'A .5 .5 .45 .5 95 455'],
  p: [1.0, 'M .1 1 L .1 -.55 M .1 .5 A .52 .5 .42 .5 180 -180'],
  q: [1.0, 'A .46 .5 .42 .5 10 370 M .88 1 L .88 -.55 L 1.02 -.45'],
  r: [0.7, 'M .1 1 L .1 0 M .1 .55 A .42 .6 .32 .36 180 55'],
  s: [0.8, 'A .42 .74 .3 .25 25 270 A .42 .25 .32 .25 90 -155'],
  t: [0.7, 'M .3 1.38 L .3 .2 Q .3 0 .58 .04 M .02 .95 L .62 .95'],
  u: [0.95, 'M .1 1 L .1 .42 A .45 .42 .35 .42 180 360 M .8 1 L .8 0'],
  v: [0.9, 'M .04 1 L .45 0 L .86 1'],
  w: [1.3, 'M .02 1 L .3 0 L .62 .82 L .94 0 L 1.24 1'],
  x: [0.85, 'M .08 1 L .78 0 M .78 1 L .08 0'],
  y: [0.9, 'M .06 1 L .46 .08 M .86 1 L .38 -.4 Q .3 -.55 .1 -.52'],
  z: [0.85, 'M .08 1 L .78 1 L .08 0 L .8 0'],
  ı: [0.35, 'M .15 1 L .15 0'],
  A: [1.15, 'M .02 0 L .57 1.42 L 1.12 0 M .24 .55 L .9 .55'],
  B: [1.0, 'M .12 0 L .12 1.4 L .48 1.4 A .5 1.07 .33 .33 90 -90 L .12 .74 M .5 .74 A .52 .37 .37 .37 90 -90 L .12 0'],
  C: [1.15, 'A .72 .7 .62 .72 45 315'],
  D: [1.15, 'M .12 0 L .12 1.4 L .42 1.4 A .45 .7 .6 .7 90 -90 L .12 0'],
  E: [0.95, 'M .88 1.4 L .12 1.4 L .12 0 L .9 0 M .12 .72 L .72 .72'],
  F: [0.9, 'M .88 1.4 L .12 1.4 L .12 0 M .12 .72 L .72 .72'],
  G: [1.25, 'A .72 .7 .62 .72 45 330 L 1.28 .55 L .8 .55'],
  H: [1.1, 'M .12 0 L .12 1.4 M .98 0 L .98 1.4 M .12 .72 L .98 .72'],
  I: [0.4, 'M .2 0 L .2 1.4'],
  J: [0.85, 'M .7 1.4 L .7 .38 A .4 .38 .3 .38 0 -180'],
  K: [1.0, 'M .12 0 L .12 1.4 M .9 1.4 L .14 .55 M .4 .85 L .96 0'],
  L: [0.85, 'M .12 1.4 L .12 0 L .82 0'],
  M: [1.35, 'M .1 0 L .14 1.4 L .67 .45 L 1.2 1.4 L 1.24 0'],
  N: [1.1, 'M .12 0 L .12 1.4 L .98 0 L .98 1.4'],
  O: [1.4, 'A .7 .7 .62 .72 95 455'],
  P: [0.95, 'M .12 0 L .12 1.4 L .5 1.4 A .5 1.04 .36 .36 90 -90 L .12 .68'],
  Q: [1.4, 'A .7 .7 .62 .72 95 455 M .9 .32 L 1.32 -.08'],
  R: [1.0, 'M .12 0 L .12 1.4 L .5 1.4 A .5 1.04 .36 .36 90 -90 L .12 .68 M .48 .68 L .95 0'],
  S: [0.95, 'A .5 1.06 .38 .34 25 270 A .48 .36 .4 .36 90 -160'],
  T: [1.05, 'M .02 1.4 L 1.04 1.4 M .53 1.4 L .53 0'],
  U: [1.1, 'M .12 1.4 L .12 .48 A .55 .48 .43 .48 180 360 L .98 1.4'],
  V: [1.1, 'M .02 1.4 L .55 0 L 1.08 1.4'],
  W: [1.55, 'M .02 1.4 L .38 0 L .78 1.1 L 1.16 0 L 1.52 1.4'],
  X: [1.0, 'M .06 1.4 L .96 0 M .96 1.4 L .06 0'],
  Y: [1.0, 'M .02 1.4 L .5 .7 L .98 1.4 M .5 .7 L .5 0'],
  Z: [1.0, 'M .1 1.4 L .95 1.4 L .08 0 L .96 0'],
  0: [0.95, 'A .48 .7 .4 .7 95 455'],
  1: [0.7, 'M .14 1.1 L .5 1.4 L .5 0'],
  2: [0.9, 'A .45 1.02 .37 .38 160 -25 L .08 0 L .86 0'],
  3: [0.9, 'A .44 1.08 .33 .32 150 -90 M .38 .76 A .44 .4 .4 .38 90 -155'],
  4: [0.95, 'M .68 0 L .68 1.4 L .04 .42 L .92 .42'],
  5: [0.9, 'M .82 1.4 L .22 1.4 L .16 .8 A .46 .46 .4 .45 140 -150'],
  6: [0.9, 'M .76 1.36 Q .2 1.2 .08 .45 A .46 .43 .38 .43 180 540'],
  7: [0.9, 'M .04 1.4 L .86 1.4 L .32 0'],
  8: [0.9, 'A .45 1.08 .32 .32 270 -90 A .45 .4 .38 .4 90 450'],
  9: [0.9, 'A .45 .98 .38 .42 0 360 M .83 .98 Q .82 .25 .22 .02'],
  '.': [0.3, 'D .12 .05'],
  ',': [0.3, 'M .16 .1 L .06 -.25'],
  ':': [0.3, 'D .12 .05 D .12 .8'],
  ';': [0.3, 'D .14 .8 M .16 .1 L .06 -.25'],
  '·': [0.32, 'D .16 .62'],
  '-': [0.6, 'M .06 .55 L .5 .55'],
  '–': [0.8, 'M .06 .55 L .7 .55'],
  "'": [0.25, 'M .12 1.5 L .1 1.1'],
  '’': [0.25, 'M .14 1.5 L .08 1.1'],
  '!': [0.3, 'M .14 1.45 L .12 .4 D .12 .04'],
  '?': [0.8, 'A .4 1.08 .3 .32 160 -70 Q .36 .7 .36 .4 D .36 .04'],
  '(': [0.45, 'A .62 .55 .45 .95 120 240'],
  ')': [0.45, 'A -.2 .55 .45 .95 60 -60'],
  '/': [0.7, 'M .05 -.1 L .65 1.45'],
  '+': [0.9, 'M .45 .25 L .45 1.05 M .05 .65 L .85 .65'],
  '=': [0.9, 'M .08 .45 L .82 .45 M .08 .85 L .82 .85'],
  '×': [0.8, 'M .1 .3 L .7 .95 M .7 .3 L .1 .95'],
  '°': [0.45, 'A .22 1.25 .14 .15 90 450'],
  '«': [0.8, 'M .4 .85 L .1 .5 L .4 .15 M .72 .85 L .42 .5 L .72 .15'],
  '»': [0.8, 'M .1 .85 L .4 .5 L .1 .15 M .42 .85 L .72 .5 L .42 .15'],
  '➝': [1.4, 'M .05 .55 Q .6 .62 1.3 .52 M 1.0 .85 L 1.32 .52 L .98 .22'],
  '←': [1.4, 'M 1.3 .55 Q .7 .62 .08 .52 M .4 .85 L .06 .52 L .42 .22'],
  '↓': [0.8, 'M .4 1.3 Q .44 .7 .4 0 M .12 .3 L .4 0 L .7 .32'],
  '♥': [1.0, 'M .5 .05 Q -.1 .6 .2 1.05 Q .42 1.2 .5 .85 Q .58 1.2 .8 1.05 Q 1.1 .6 .5 .05'],
  ' ': [0.42, ''],
};
const ACC = {
  grave: 'M .3 1.42 L .6 1.18', acute: 'M .35 1.18 L .66 1.42', diaer: 'D .28 1.3 D .66 1.3', ced: 'M .5 0 L .44 -.16 Q .7 -.2 .52 -.42',
};
const COMP = {
  à: ['a', 'grave', 0.06], á: ['a', 'acute', 0.06], è: ['e', 'grave', 0.05], é: ['e', 'acute', 0.05], í: ['ı', 'acute', -0.32],
  ï: ['ı', 'diaer', -0.32], ì: ['ı', 'grave', -0.32], ò: ['o', 'grave', 0.05], ó: ['o', 'acute', 0.05], ú: ['u', 'acute', 0.05],
  ü: ['u', 'diaer', 0.05], ç: ['c', 'ced', 0], À: ['A', 'grave', 0.25], È: ['E', 'grave', 0.15], É: ['E', 'acute', 0.15],
  Í: ['I', 'acute', -0.25], Ò: ['O', 'grave', 0.4], Ó: ['O', 'acute', 0.4], Ú: ['U', 'acute', 0.25], Ç: ['C', 'ced', 0.2],
};

function parse(src) {
  const toks = src.trim().split(/\s+/).filter(Boolean), out = []; let cur = null, i = 0, last = [0, 0];
  const num = () => parseFloat(toks[i++]);
  while (i < toks.length) {
    const c = toks[i++];
    if (c === 'M') { cur = [[num(), num()]]; out.push(cur); last = cur[0]; }
    else if (c === 'L') { const p = [num(), num()]; if (!cur) { cur = [last]; out.push(cur); } cur.push(p); last = p; }
    else if (c === 'D') { const x = num(), y = num(); cur = [[x - 0.02, y + 0.02], [x + 0.03, y - 0.02]]; out.push(cur); cur = null; last = [x, y]; }
    else if (c === 'Q') {
      const cx = num(), cy = num(), x = num(), y = num(); if (!cur) { cur = [last]; out.push(cur); }
      const [x0, y0] = cur[cur.length - 1];
      for (let k = 1; k <= 8; k++) { const t = k / 8, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, d = t * t; cur.push([a * x0 + b * cx + d * x, a * y0 + b * cy + d * y]); }
      last = cur[cur.length - 1];
    } else if (c === 'A') {
      const cx = num(), cy = num(), rx = num(), ry = num(), a0 = num(), a1 = num();
      const n = Math.max(6, Math.ceil(Math.abs(a1 - a0) / 15));
      const pts = [];
      for (let k = 0; k <= n; k++) { const a = ((a0 + ((a1 - a0) * k) / n) * Math.PI) / 180; pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); }
      // an arc continues the current stroke if it starts where the pen is
      if (cur && Math.hypot(cur[cur.length - 1][0] - pts[0][0], cur[cur.length - 1][1] - pts[0][1]) < 0.08) cur.push(...pts.slice(1));
      else { cur = pts; out.push(cur); }
      last = cur[cur.length - 1];
    }
  }
  return out;
}

const cache = new Map();
function glyph(ch) {
  if (cache.has(ch)) return cache.get(ch);
  let g;
  if (COMP[ch]) {
    const [base, acc, dx] = COMP[ch], b = glyph(base);
    const up = base === base.toUpperCase() && base !== 'ı' ? 0.42 : 0;
    const a = parse(ACC[acc]).map((s) => s.map(([x, y]) => [x + dx + (acc === 'ced' ? 0 : 0), y + (acc === 'ced' ? 0 : up)]));
    g = { w: b.w, s: [...b.s, ...a] };
  } else {
    const d = G[ch] || G[ch.toLowerCase()] || G['?'];
    g = { w: d[0], s: parse(d[1]) };
  }
  cache.set(ch, g);
  return g;
}

// Simple deterministic RNG so the same text is always written the same way.
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
export function hashStr(t) { let h = 2166136261; for (const c of t) h = Math.imul(h ^ c.codePointAt(0), 16777619); return h >>> 0; }

// Lays out one line. Returns strokes (y-down, x-height 1, baseline 0) + width.
export function layout(text, { slant = 0.12, jitter = 1, seed, spacing = 0.16 } = {}) {
  const r = rng(seed ?? hashStr(text));
  const strokes = []; let x = 0;
  const chars = [...text];
  for (let ci = 0; ci < chars.length; ci++) {
    let ch = chars[ci];
    // Catalan l·l: keep the dot tight
    const g = glyph(ch);
    const sc = 1 + (r() - 0.5) * 0.08 * jitter, by = (r() - 0.5) * 0.06 * jitter, rot = (r() - 0.5) * 0.06 * jitter;
    const cs = Math.cos(rot), sn = Math.sin(rot);
    for (const s of g.s) {
      strokes.push(s.map(([gx, gy]) => {
        const lx = gx * sc, ly = gy * sc;
        const rx = lx * cs - ly * sn, ry = lx * sn + ly * cs;
        return [x + rx + ry * slant, -(ry + by)];
      }));
    }
    x += g.w * sc + (ch === ' ' ? 0 : spacing);
  }
  return { strokes, width: Math.max(0, x - spacing) };
}

// Word-wraps to maxWidth (in x-height units). Returns lines of layout() results.
export function wrap(text, maxWidth, opts) {
  const words = text.split(/\s+/), lines = []; let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (cur && layout(t, opts).width > maxWidth) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines.map((l) => layout(l, opts));
}
