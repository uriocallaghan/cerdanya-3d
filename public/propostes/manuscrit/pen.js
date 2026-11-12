// «Manuscrit» — a broad-nib gothic book hand (textura), written stroke by stroke.
// Every glyph is a list of pen paths in nib-width units (baseline y = 0, y up). Each path segment is
// swept by a flat nib held at 40°, which gives the thick/thin and the lozenge feet of a real quill.
// Shared by the offline bake (Node + @napi-rs/canvas) and the page (browser canvas).

const X = 3.8; // x-height
const A = 5.9; // ascender
const D = -1.95; // descender
const C = 5.5; // capital height
const ANG = (40 * Math.PI) / 180;

const head = (x) => [[x - 0.36, X + 0.12], [x, X - 0.26]];
const foot = (x) => [[x, 0.26], [x + 0.36, -0.12]];
const minim = (x) => [...head(x), ...foot(x)];
const asc = (x) => [[x - 0.36, A], [x, A - 0.38]];
const T = (p) => ({ t: 1, p }); // thin hairline path

const bowlR = [[0.4, X - 0.55], [1.6, X + 0.12], [2.05, X - 0.26], [2.05, 0.35], [1.5, -0.12], [0.4, 0.02]];
const bowlL = [[2.05, X - 0.1], [1.0, X + 0.12], [0.4, X - 0.4], [0.4, 0.3], [0.9, -0.12], [2.05, 0.3]];
const cShape = [[1.85, X - 0.15], [1.45, X + 0.12], [0.85, X - 0.1], [0.4, X - 0.35], [0.4, 0.3], [0.9, -0.12], [1.85, 0.25]];
const capC = [[3.2, C - 0.6], [2.6, C + 0.1], [1.4, C - 0.1], [0.6, C - 1.1], [0.4, 1.6], [0.9, 0.3], [1.9, -0.12], [3.2, 0.5]];
const capO = [[1.7, C + 0.1], [0.7, C - 0.9], [0.4, C * 0.5], [0.7, 0.8], [1.7, -0.12], [2.7, 0.8], [3.0, C * 0.5], [2.7, C - 0.9], [1.7, C + 0.1]];
const capStem = (x) => [[x - 0.5, C + 0.05], [x, C - 0.4], [x, 0.26], [x + 0.4, -0.12]];

const G = {
  a: [3.3, [[0.55, X - 0.25], [1.05, X + 0.12], [1.6, X - 0.1], [2.0, X - 0.45], [2.0, 0.26], [2.36, -0.12]], [[2.0, X * 0.56], [0.75, X * 0.48], [0.4, X * 0.25], [0.4, 0.3], [0.85, -0.12], [2.0, 0.35]]],
  b: [3.3, [...asc(0.4), [0.4, -0.02]], bowlR],
  c: [2.65, cShape],
  d: [3.3, [[1.69, A], [2.05, A - 0.38], [2.05, 0.26], [2.41, -0.12]], bowlL],
  e: [2.65, [[0.4, X - 0.35], [0.4, 0.3], [0.9, -0.12], [1.85, 0.25]], [[0.4, X - 0.35], [0.85, X + 0.12], [1.4, X - 0.1], [1.85, X - 0.45], [1.85, X * 0.52], [0.45, X * 0.42]]],
  f: [2.3, [[1.95, A - 0.25], [1.5, A + 0.08], [0.9, A - 0.12], [0.4, A - 0.6], [0.4, 0.26], [0.76, -0.12]], [[-0.1, X], [1.45, X]]],
  g: [3.3, [[2.05, X - 0.3], [1.55, X + 0.12], [0.85, X - 0.1], [0.4, X - 0.4], [0.4, 0.45], [0.9, 0.05], [2.05, 0.35]], [[2.05, X + 0.12], [2.05, -1.0], [1.6, -1.75], [0.8, -1.85], [0.25, -1.45]]],
  h: [3.3, [...asc(0.4), ...foot(0.4)], [[0.4, X - 0.55], [1.6, X + 0.12], [2.05, X - 0.26], [2.05, -0.4], [1.8, -1.3], [1.2, -1.7]]],
  i: [1.7, minim(0.4), [[0.25, X + 1.05], [0.6, X + 0.7]]],
  j: [1.7, [...head(0.4), [0.4, -1.2], [0.0, -1.75], [-0.6, -1.6]], [[0.25, X + 1.05], [0.6, X + 0.7]]],
  k: [3.0, [...asc(0.4), ...foot(0.4)], [[0.4, X * 0.42], [1.6, X + 0.05], [1.95, X - 0.5], [1.2, X * 0.5], [0.5, X * 0.42]], [[1.2, X * 0.5], [1.95, 0.3], [2.3, -0.1]]],
  l: [1.7, [...asc(0.4), ...foot(0.4)]],
  m: [4.95, minim(0.4), [[0.4, X - 0.55], [1.6, X + 0.12], [2.05, X - 0.26], ...foot(2.05)], [[2.05, X - 0.55], [3.25, X + 0.12], [3.7, X - 0.26], ...foot(3.7)]],
  n: [3.3, minim(0.4), [[0.4, X - 0.55], [1.6, X + 0.12], [2.05, X - 0.26], ...foot(2.05)]],
  o: [3.3, [[0.4, X - 0.3], [0.4, 0.3], [0.9, -0.12], [1.6, 0.1], [2.05, 0.35], [2.05, X - 0.3], [1.55, X + 0.12], [0.85, X - 0.1], [0.4, X - 0.3]]],
  p: [3.3, [...head(0.4), [0.4, D]], [[0.0, D + 0.1], [0.85, D - 0.1]], bowlR],
  q: [3.3, bowlL, [[2.05, X + 0.12], [2.05, D]], [[1.65, D + 0.1], [2.5, D - 0.1]]],
  r: [2.45, minim(0.4), [[0.4, X - 0.55], [1.2, X + 0.12], [1.8, X - 0.05]]],
  s: [2.55, [[1.85, X - 0.2], [1.45, X + 0.12], [0.8, X - 0.05], [0.4, X - 0.5], [0.45, X - 1.2], [1.8, 1.3], [1.85, 0.5], [1.35, -0.12], [0.7, -0.05], [0.25, 0.3]]],
  t: [2.35, [[0.4, X + 1.0], [0.4, 0.26], [0.8, -0.12], [1.6, 0.3]], [[-0.1, X], [1.45, X]]],
  u: [3.3, [...head(0.4), [0.4, 0.26], [0.76, -0.12], [2.05, 0.55]], minim(2.05)],
  v: [3.3, [...head(0.4), [0.4, 0.7], [1.2, -0.12], [2.05, 0.6], [2.05, X - 0.3], [1.75, X + 0.15]]],
  w: [4.95, [...head(0.4), [0.4, 0.7], [1.2, -0.12], [2.05, 0.6]], [...head(2.05), [2.05, 0.7], [2.85, -0.12], [3.7, 0.6], [3.7, X - 0.3], [3.4, X + 0.15]]],
  x: [2.9, [[0.1, X + 0.05], [0.5, X - 0.3], [1.9, 0.3], [2.3, -0.05]], [[2.2, X + 0.05], [0.2, -0.05]]],
  y: [3.3, [...head(0.4), [0.4, 0.7], [1.2, -0.12], [2.05, 0.5]], [...head(2.05), [2.05, -1.0], [1.6, -1.75], [0.8, -1.85], [0.25, -1.45]]],
  z: [2.65, [[0.2, X - 0.05], [2.0, X - 0.05]], [[2.0, X - 0.05], [0.3, 0.1]], [[0.3, 0.1], [2.1, 0.1]]],
  '.': [1.25, [[0.25, 0.45], [0.6, 0.1]]],
  ',': [1.25, [[0.25, 0.45], [0.6, 0.1], [0.35, -0.75]]],
  ':': [1.25, [[0.25, 0.45], [0.6, 0.1]], [[0.25, X - 0.5], [0.6, X - 0.85]]],
  ';': [1.25, [[0.25, 0.45], [0.6, 0.1], [0.35, -0.75]], [[0.25, X - 0.5], [0.6, X - 0.85]]],
  '·': [1.1, [[0.25, X * 0.55 + 0.2], [0.6, X * 0.55 - 0.15]]],
  "'": [1.05, [[0.45, A - 0.1], [0.7, A - 0.5], [0.35, A - 1.3]]],
  '’': [1.05, [[0.45, A - 0.1], [0.7, A - 0.5], [0.35, A - 1.3]]],
  '-': [1.6, [[0.2, X * 0.38], [1.3, X * 0.62]], [[0.2, X * 0.2], [1.3, X * 0.44]]],
  '«': [1.6, [[1.2, X * 0.7], [0.4, X * 0.4], [1.2, X * 0.1]]],
  '»': [1.6, [[0.3, X * 0.7], [1.1, X * 0.4], [0.3, X * 0.1]]],
  '(': [1.4, [[1.1, A], [0.4, X * 0.5], [1.1, D + 0.3]]],
  ')': [1.4, [[0.3, A], [1.0, X * 0.5], [0.3, D + 0.3]]],
  '0': [3.3, [[0.4, X - 0.3], [0.4, 0.3], [0.9, -0.12], [1.6, 0.1], [2.05, 0.35], [2.05, X - 0.3], [1.55, X + 0.12], [0.85, X - 0.1], [0.4, X - 0.3]]],
  ' ': [1.55],
  A: [4.0, [[0.4, 0.05], [1.9, C], [2.4, C + 0.2]], [[2.0, C], [3.2, 0.3], [3.6, -0.1]], [[1.1, 2.1], [2.8, 2.1]], [[0.0, 0.0], [0.75, -0.05]]],
  B: [4.0, capStem(0.8), [[0.8, C - 0.1], [2.2, C + 0.1], [3.0, C - 0.6], [3.0, C * 0.64], [2.2, C * 0.5], [0.85, C * 0.5]], [[2.2, C * 0.5], [3.2, C * 0.4], [3.3, 0.6], [2.6, -0.1], [0.6, 0.0]]],
  C: [3.85, capC, T([[1.25, C - 1.2], [1.25, 1.4]])],
  D: [4.1, capStem(0.8), [[0.8, C - 0.05], [2.0, C + 0.1], [3.0, C - 0.8], [3.3, C * 0.5], [3.0, 0.8], [2.0, -0.1], [0.5, 0.0]]],
  E: [3.75, [[3.1, C - 0.6], [2.5, C + 0.1], [1.4, C - 0.1], [0.6, C - 1.1], [0.4, 1.6], [0.9, 0.3], [1.9, -0.12], [3.1, 0.5]], [[0.6, C * 0.5], [2.4, C * 0.5]], T([[2.4, C * 0.5 + 0.7], [2.4, C * 0.5 - 0.7]])],
  F: [3.6, capStem(0.8), [[0.8, C - 0.1], [3.0, C + 0.1], [3.3, C - 0.5]], [[0.8, C * 0.5], [2.4, C * 0.5]]],
  G: [3.95, capC, [[3.2, 0.5], [3.2, 2.4], [2.2, 2.6]]],
  H: [3.8, capStem(0.8), [[0.8, C * 0.55], [2.0, C * 0.66], [2.9, C * 0.5], [2.9, 0.0], [2.6, -1.0], [1.9, -1.5]]],
  I: [2.1, capStem(1.0), T([[0.3, C * 0.5], [1.7, C * 0.5]])],
  J: [2.2, [[0.6, C + 0.1], [1.1, C - 0.4], [1.1, 0.0], [0.7, -1.2], [-0.1, -1.5]]],
  K: [3.8, capStem(0.8), [[3.0, C], [0.9, C * 0.45]], [[1.6, C * 0.55], [3.0, 0.2], [3.4, -0.1]]],
  L: [3.4, [[0.3, C + 0.05], [0.8, C - 0.4], [0.8, 0.3]], [[0.4, 0.1], [2.9, -0.1], [3.2, 0.6]]],
  M: [4.65, [[0.4, 0.0], [0.6, C - 0.6], [1.3, C + 0.1], [2.0, C - 0.6], [2.0, 0.0]], [[2.0, C - 0.6], [2.7, C + 0.1], [3.4, C - 0.6], [3.4, 0.26], [3.8, -0.12]]],
  N: [3.75, [[0.3, C + 0.05], [0.8, C - 0.4], [0.8, 0.05], [0.4, -0.12]], [[0.8, C - 0.4], [2.8, 0.4]], [[2.4, C + 0.05], [2.8, C - 0.4], [2.8, -0.05]]],
  O: [3.8, capO],
  P: [3.7, [[0.3, C + 0.05], [0.8, C - 0.4], [0.8, -0.2]], [[0.8, C - 0.1], [2.2, C + 0.1], [3.1, C - 0.8], [3.0, C * 0.5], [2.0, C * 0.38], [0.8, C * 0.42]]],
  Q: [3.95, capO, [[1.6, 0.3], [2.7, -0.8], [3.4, -0.9]]],
  R: [3.8, capStem(0.8), [[0.8, C - 0.1], [2.2, C + 0.1], [3.1, C - 0.8], [3.0, C * 0.5], [2.0, C * 0.38], [0.8, C * 0.42]], [[1.7, C * 0.4], [2.6, 0.6], [3.3, -0.12]]],
  S: [3.4, [[2.8, C - 0.4], [2.2, C + 0.1], [1.2, C - 0.1], [0.6, C - 0.9], [0.8, C * 0.62], [2.4, C * 0.38], [2.8, 1.1], [2.2, 0.0], [1.0, -0.12], [0.3, 0.5]]],
  T: [3.6, [[0.2, C - 0.5], [0.7, C + 0.1], [3.3, C + 0.1]], [[1.8, C + 0.1], [1.8, 0.26], [2.2, -0.12]]],
  U: [3.8, [[0.3, C + 0.05], [0.8, C - 0.4], [0.8, 0.8], [1.5, -0.12], [2.8, 0.6]], [[2.4, C + 0.05], [2.8, C - 0.4], [2.8, 0.26], [3.2, -0.12]]],
  V: [3.6, [[0.1, C + 0.1], [0.6, C - 0.4], [1.8, -0.1]], [[1.8, -0.1], [3.0, C - 0.2], [3.4, C + 0.1]]],
  W: [5.6, [[0.1, C + 0.1], [0.6, C - 0.4], [1.8, -0.1], [2.8, C - 0.6]], [[2.8, C - 0.6], [3.8, -0.1], [5.0, C - 0.2], [5.4, C + 0.1]]],
  X: [3.4, [[0.2, C], [3.0, 0]], [[3.0, C], [0.2, 0]]],
  Y: [3.5, [[0.1, C + 0.1], [0.6, C - 0.4], [1.7, C * 0.45]], [[3.2, C + 0.1], [1.7, C * 0.45], [1.7, 0.26], [2.1, -0.12]]],
  Z: [3.5, [[0.4, C - 0.1], [3.0, C - 0.1]], [[3.0, C - 0.1], [0.4, 0.1]], [[0.4, 0.1], [3.1, 0.1]]],
};
G['ſ'] = G.f;
G['¶'] = G['.'];

// diacritics as extra strokes (dx, dy relative to the glyph's centre)
const ACC = {
  grave: [[-0.6, 1.85], [0.3, 0.8]],
  acute: [[0.55, 1.9], [-0.3, 0.8]],
  diaer: [[[-0.75, 1.15], [-0.45, 0.85]], [[0.35, 1.15], [0.65, 0.85]]],
};
const DECOMP = {
  à: ['a', 'grave'], è: ['e', 'grave'], é: ['e', 'acute'], í: ['i', 'acute'], ò: ['o', 'grave'], ó: ['o', 'acute'], ú: ['u', 'acute'],
  ï: ['i', 'diaer'], ü: ['u', 'diaer'], À: ['A', 'grave'], È: ['E', 'grave'], É: ['E', 'acute'], Í: ['I', 'acute'], Ò: ['O', 'grave'], Ó: ['O', 'acute'], Ú: ['U', 'acute'],
};

function glyph(ch) {
  if (G[ch]) return { adv: G[ch][0], strokes: G[ch].slice(1) };
  if (ch === 'ç' || ch === 'Ç') {
    const b = glyph(ch === 'ç' ? 'c' : 'C');
    return { adv: b.adv, strokes: [...b.strokes, [[1.0, -0.1], [1.25, -0.7], [0.7, -1.1]]] };
  }
  const dc = DECOMP[ch];
  if (dc) {
    const b = glyph(dc[0]);
    const cap = dc[0] === dc[0].toUpperCase();
    const cx = b.adv / 2 - 0.3, top = (cap ? C : X) + (dc[0] === 'i' ? 0.0 : 0.15);
    const acc = dc[1] === 'diaer' ? ACC.diaer : [ACC[dc[1]]];
    const extra = acc.map((s) => s.map(([x, y]) => [cx + x, top + y]));
    // i: drop its dot when accented
    const strokes = dc[0] === 'i' ? [b.strokes[0]] : b.strokes;
    return { adv: b.adv, strokes: [...strokes, ...extra] };
  }
  const lower = ch.toLowerCase();
  if (lower !== ch && G[lower]) return glyph(lower);
  const base = ch.normalize('NFD')[0];
  if (base !== ch) return glyph(base);
  return { adv: 1.55, strokes: [] };
}

const cache = new Map();
function g(ch) { let v = cache.get(ch); if (!v) { v = glyph(ch); cache.set(ch, v); } return v; }

export const metrics = { X, A, D, C };

export function textWidth(str, nib, tracking = 0.1) {
  let w = 0;
  for (const ch of str) w += g(ch).adv + tracking;
  return (w - tracking) * nib;
}

// small deterministic jitter so the hand is alive
function jit(i, k) { const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s) - 0.5; }

// Add the pen-swept shape of one path to ctx's current path (consistent winding → nonzero union).
function sweep(ctx, pts, ox, oy, nib, seed, hx, hy) {
  const n = pts.length;
  const P = new Array(n);
  for (let i = 0; i < n; i++) {
    const j = jit(seed + i, 1) * 0.06, k = jit(seed + i, 2) * 0.06;
    P[i] = [ox + (pts[i][0] + j) * nib, oy - (pts[i][1] + k) * nib];
  }
  const quad = (a, b) => {
    // parallelogram a-h, a+h, b+h, b-h ; orient consistently
    const x0 = a[0] - hx, y0 = a[1] - hy, x1 = a[0] + hx, y1 = a[1] + hy, x2 = b[0] + hx, y2 = b[1] + hy, x3 = b[0] - hx, y3 = b[1] - hy;
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (area >= 0) { ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); }
    else { ctx.moveTo(x0, y0); ctx.lineTo(x3, y3); ctx.lineTo(x2, y2); ctx.lineTo(x1, y1); }
    ctx.closePath();
  };
  if (n === 1) quad(P[0], [P[0][0] + 0.01, P[0][1]]);
  for (let i = 0; i < n - 1; i++) quad(P[i], P[i + 1]);
  return P;
}

/**
 * Write `str` with its baseline at (x, y). nib = pen width in px.
 * opts: color, tracking, seed, hair (hairline width as fraction of nib), angle (deg)
 * Returns the advance width in px.
 */
export function write(ctx, str, x, y, nib, opts = {}) {
  const tracking = opts.tracking ?? 0.1;
  const ang = opts.angle != null ? (opts.angle * Math.PI) / 180 : ANG;
  const hx = (Math.cos(ang) * nib) / 2, hy = (-Math.sin(ang) * nib) / 2;
  const seed0 = opts.seed ?? 0;
  ctx.save();
  ctx.fillStyle = opts.color || '#2b1d14';
  ctx.strokeStyle = opts.color || '#2b1d14';
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  let cx = x, i = 0;
  const hair = [];
  ctx.beginPath();
  for (const ch of str) {
    const gl = g(ch);
    for (const s of gl.strokes) {
      if (s.t) { hair.push({ p: s.p, ox: cx, seed: seed0 + i * 7 }); continue; }
      const P = sweep(ctx, s, cx, y, nib, seed0 + i * 7, hx, hy);
      hair.push({ P });
    }
    cx += (gl.adv + tracking) * nib; i++;
  }
  ctx.fill('nonzero');
  // hairlines: the thin edge of the nib along every stroke, plus decorative hairlines
  ctx.lineWidth = Math.max(0.5, nib * (opts.hair ?? 0.09));
  ctx.beginPath();
  for (const h of hair) {
    if (h.P) { h.P.forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); }
    else h.p.forEach((p, k) => { const px = h.ox + p[0] * nib, py = y - p[1] * nib; k ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
  }
  ctx.stroke();
  ctx.restore();
  return cx - x - tracking * nib;
}

// Break a paragraph into lines of at most `maxW` px (greedy).
export function wrap(str, nib, widths, tracking = 0.1) {
  const words = str.split(/\s+/).filter(Boolean);
  const lines = []; let cur = '', li = 0;
  const maxW = () => (Array.isArray(widths) ? widths[Math.min(li, widths.length - 1)] : widths);
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (textWidth(t, nib, tracking) <= maxW() || !cur) cur = t;
    else { lines.push(cur); cur = w; li++; }
  }
  if (cur) lines.push(cur);
  return lines;
}
