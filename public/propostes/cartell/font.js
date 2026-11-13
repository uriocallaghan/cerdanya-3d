// «Cartell» display lettering: a hand-built geometric Art Deco capital alphabet.
// Glyphs are constructed from primitives on a cap-height-1 grid (y up), with
// thick verticals / hairline horizontals (contrast) for the display weight, and
// monoline for the light weight used in captions and village labels.

// primitive builders receive the weight {T, t} and return polygons (arrays of [x,y])
const ARC_STEPS = 28;
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

function band(cx, cy, rx, ry, a0, a1, wx, wy) {
  // elliptical arc band: outer (rx, ry), inner (rx-wx, ry-wy). Angles in degrees, CCW, y up.
  const n = Math.max(6, Math.round((ARC_STEPS * Math.abs(a1 - a0)) / 180));
  const out = [], inn = [];
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    out.push([cx + rx * c, cy + ry * s]);
    inn.push([cx + Math.max(0.001, rx - wx) * c, cy + Math.max(0.001, ry - wy) * s]);
  }
  return out.concat(inn.reverse());
}

// glyph DSL ------------------------------------------------------------
// S(x, y0, y1, a, w)  vertical stem; a: 'l' left edge at x, 'r' right edge, 'c' centred; w: 'T' | 't'
// B(x0, x1, y, a)     hairline bar; a: 'b' bottom at y, 't' top at y, 'c' centred
// D(x0,y0,x1,y1,w)    diagonal with horizontal width
// E(cx,cy,rx,ry,a0,a1) contrast arc band (thick at the sides)
// O(x,y,r)            dot
const G = {};
const def = (ch, w, f) => (G[ch] = { w, f });

def('A', 0.8, (p) => [p.D(0.02, 0, 0.4, 1, 't'), p.D(0.78, 0, 0.4, 1, 'T'), p.B(0.2, 0.62, 0.3, 'c')]);
def('B', 0.62, (p) => [p.S(0, 0, 1, 'l', 'T'), p.B(0, 0.33, 1, 't'), p.B(0, 0.36, 0.53, 'c'), p.B(0, 0.36, 0, 'b'),
  p.E(0.33, 0.765, 0.26, 0.235, -90, 90), p.E(0.35, 0.265, 0.27, 0.265, -90, 90)]);
def('C', 0.8, (p) => [p.E(0.43, 0.5, 0.43, 0.5, 42, 318)]);
def('D', 0.76, (p) => [p.S(0, 0, 1, 'l', 'T'), p.B(0, 0.26, 1, 't'), p.B(0, 0.26, 0, 'b'), p.E(0.26, 0.5, 0.5, 0.5, -90, 90)]);
def('E', 0.56, (p) => [p.S(0, 0, 1, 'l', 'T'), p.B(0, 0.56, 1, 't'), p.B(0, 0.46, 0.53, 'c'), p.B(0, 0.56, 0, 'b')]);
def('F', 0.54, (p) => [p.S(0, 0, 1, 'l', 'T'), p.B(0, 0.54, 1, 't'), p.B(0, 0.44, 0.53, 'c')]);
def('G', 0.84, (p) => [p.E(0.43, 0.5, 0.43, 0.5, 42, 345), p.B(0.48, 0.86, 0.46, 't'), p.S(0.86, 0.12, 0.46, 'r', 'T')]);
def('H', 0.72, (p) => [p.S(0, 0, 1, 'l', 'T'), p.S(0.72, 0, 1, 'r', 'T'), p.B(0, 0.72, 0.53, 'c')]);
def('I', 0, (p) => [p.S(0, 0, 1, 'l', 'T')]);
def('J', 0.52, (p) => [p.S(0.52, 0.27, 1, 'r', 'T'), p.E(0.26, 0.27, 0.26, 0.27, 180, 360)]);
def('K', 0.7, (p) => [p.S(0, 0, 1, 'l', 'T'), p.D(0.12, 0.38, 0.66, 1, 't'), p.D(0.28, 0.56, 0.72, 0, 'T')]);
def('L', 0.52, (p) => [p.S(0, 0, 1, 'l', 'T'), p.B(0, 0.52, 0, 'b')]);
def('M', 0.94, (p) => [p.S(0, 0, 1, 'l', 't'), p.D(0.04, 1, 0.47, 0, 'T'), p.D(0.47, 0, 0.9, 1, 't'), p.S(0.94, 0, 1, 'r', 'T')]);
def('N', 0.74, (p) => [p.S(0, 0, 1, 'l', 't'), p.D(0.05, 1, 0.69, 0, 'T'), p.S(0.74, 0, 1, 'r', 't')]);
def('O', 0.88, (p) => [p.E(0.44, 0.5, 0.44, 0.5, 0, 360)]);
def('P', 0.6, (p) => [p.S(0, 0, 1, 'l', 'T'), p.B(0, 0.32, 1, 't'), p.B(0, 0.32, 0.44, 'b'), p.E(0.32, 0.72, 0.28, 0.28, -90, 90)]);
def('Q', 0.88, (p) => [p.E(0.44, 0.5, 0.44, 0.5, 0, 360), p.D(0.5, 0.28, 0.86, -0.1, 'T')]);
def('R', 0.64, (p) => [p.S(0, 0, 1, 'l', 'T'), p.B(0, 0.32, 1, 't'), p.B(0, 0.32, 0.44, 'b'), p.E(0.32, 0.72, 0.28, 0.28, -90, 90), p.D(0.3, 0.45, 0.62, 0, 'T')]);
def('S', 0.6, (p) => [p.E(0.3, 0.75, 0.29, 0.25, 30, 270, true), p.E(0.3, 0.25, 0.3, 0.25, -150, 90, true)]);
def('T', 0.68, (p) => [p.B(0, 0.68, 1, 't'), p.S(0.34, 0, 1, 'c', 'T')]);
def('U', 0.72, (p) => [p.S(0, 0.34, 1, 'l', 'T'), p.S(0.72, 0.34, 1, 'r', 'T'), p.E(0.36, 0.36, 0.36, 0.36, 180, 360)]);
def('V', 0.78, (p) => [p.D(0.0, 1, 0.39, 0, 'T'), p.D(0.39, 0, 0.78, 1, 't')]);
def('W', 1.12, (p) => [p.D(0, 1, 0.28, 0, 'T'), p.D(0.28, 0, 0.56, 1, 't'), p.D(0.56, 1, 0.84, 0, 'T'), p.D(0.84, 0, 1.12, 1, 't')]);
def('X', 0.74, (p) => [p.D(0.02, 1, 0.72, 0, 'T'), p.D(0.02, 0, 0.72, 1, 't')]);
def('Y', 0.76, (p) => [p.D(0.02, 1, 0.38, 0.46, 'T'), p.D(0.74, 1, 0.38, 0.46, 't'), p.S(0.38, 0, 0.5, 'c', 'T')]);
def('Z', 0.64, (p) => [p.B(0.02, 0.64, 1, 't'), p.D(0.6, 1, 0.04, 0, 'T'), p.B(0, 0.62, 0, 'b')]);
def('0', 0.62, (p) => [p.E(0.31, 0.5, 0.31, 0.5, 0, 360)]);
def('1', 0.34, (p) => [p.S(0.34, 0, 1, 'r', 'T'), p.D(0.0, 0.8, 0.22, 1, 't')]);
def('2', 0.6, (p) => [p.E(0.3, 0.72, 0.29, 0.28, -40, 170, true), p.D(0.53, 0.54, 0.02, 0, 'T'), p.B(0, 0.6, 0, 'b')]);
def('3', 0.58, (p) => [p.E(0.28, 0.75, 0.27, 0.25, -90, 165, true), p.E(0.28, 0.27, 0.3, 0.27, -165, 90, true)]);
def('4', 0.66, (p) => [p.D(0.5, 1, 0.0, 0.28, 't'), p.B(0, 0.66, 0.28, 'c'), p.S(0.56, 0, 1, 'r', 'T')]);
def('5', 0.6, (p) => [p.B(0.1, 0.58, 1, 't'), p.S(0.1, 0.55, 1, 'l', 't'), p.E(0.3, 0.3, 0.3, 0.3, -160, 125, true)]);
def('6', 0.62, (p) => [p.E(0.31, 0.3, 0.31, 0.3, 0, 360), p.D(0.02, 0.32, 0.42, 1, 't')]);
def('7', 0.6, (p) => [p.B(0, 0.6, 1, 't'), p.D(0.6, 1, 0.16, 0, 'T')]);
def('8', 0.6, (p) => [p.E(0.3, 0.76, 0.25, 0.24, 0, 360), p.E(0.3, 0.27, 0.3, 0.27, 0, 360)]);
def('9', 0.62, (p) => [p.E(0.31, 0.7, 0.31, 0.3, 0, 360), p.D(0.6, 0.68, 0.2, 0, 't')]);
def(' ', 0.34, () => []);
def('º', 0.34, (p) => [p.E(0.17, 0.78, 0.15, 0.17, 0, 360, true), p.B(0.02, 0.32, 0.5, 'c')]);
def('·', 0.16, (p) => [p.O(0.08, 0.5, 0.075)]);
def('.', 0.16, (p) => [p.O(0.08, 0.07, 0.075)]);
def(',', 0.16, (p) => [p.O(0.08, 0.07, 0.075), p.D(0.1, 0.06, 0.02, -0.16, 't')]);
def("'", 0.14, (p) => [p.D(0.1, 1, 0.05, 0.7, 'T')]);
def('-', 0.4, (p) => [p.B(0.02, 0.38, 0.45, 'c', true)]);
def('—', 0.7, (p) => [p.B(0.02, 0.68, 0.45, 'c', true)]);

const ACC = { 'À': ['A', 'grave'], 'È': ['E', 'grave'], 'É': ['E', 'acute'], 'Í': ['I', 'acute'], 'Ï': ['I', 'diaer'], 'Ò': ['O', 'grave'],
  'Ó': ['O', 'acute'], 'Ú': ['U', 'acute'], 'Ü': ['U', 'diaer'], 'Ç': ['C', 'ced'], 'Ñ': ['N', 'tilde'] };

function prims(T, t) {
  const S = (x, y0, y1, a, w) => { const ww = w === 'T' ? T : t; const x0 = a === 'l' ? x : a === 'r' ? x - ww : x - ww / 2; return rect(x0, y0, x0 + ww, y1); };
  const B = (x0, x1, y, a, heavy) => { const ww = heavy ? (T + t) / 2 : t; const y0 = a === 'b' ? y : a === 't' ? y - ww : y - ww / 2; return rect(x0, y0, x1, y0 + ww); };
  const D = (x0, y0, x1, y1, w) => { const h = (w === 'T' ? T * 1.12 : t * 1.25) / 2; return [[x0 - h, y0], [x0 + h, y0], [x1 + h, y1], [x1 - h, y1]]; };
  const E = (cx, cy, rx, ry, a0, a1, s) => band(cx, cy, rx, ry, a0, a1, s ? T * 0.86 : T, s ? (T + t) / 2.2 : t);
  const O = (x, y, r) => band(x, y, r * (T / 0.2 + 0.4) / 1.4, r * (T / 0.2 + 0.4) / 1.4, 0, 360, 1, 1);
  return { S, B, D, E, O };
}

const area = (pg) => { let s = 0; for (let i = 0; i < pg.length; i++) { const a = pg[i], b = pg[(i + 1) % pg.length]; s += a[0] * b[1] - b[0] * a[1]; } return s; };

const cache = new Map();
function glyph(ch, weight) {
  const k = ch + weight;
  if (cache.has(k)) return cache.get(k);
  const T = weight === 'light' ? 0.11 : weight === 'bold' ? 0.235 : 0.2;
  const t = weight === 'light' ? 0.11 : weight === 'bold' ? 0.075 : 0.06;
  const p = prims(T, t);
  let base = ch, acc = null;
  if (ACC[ch]) [base, acc] = ACC[ch];
  const g = G[base] || G[' '];
  let w = g.w === 0 ? T : g.w;
  if (weight === 'light') w = Math.max(w, base === 'I' ? T : w);
  const polys = g.f(p);
  const mid = (base === 'I' ? T : w) / 2;
  if (acc === 'acute') polys.push(p.D(mid - 0.08, 1.1, mid + 0.12, 1.32, 'T'));
  if (acc === 'grave') polys.push(p.D(mid + 0.08, 1.1, mid - 0.12, 1.32, 'T'));
  if (acc === 'diaer') { polys.push(p.O(mid - 0.14, 1.2, 0.07), p.O(mid + 0.14, 1.2, 0.07)); if (base === 'I') w = Math.max(w, 0.2); }
  if (acc === 'ced') polys.push(p.D(0.46, 0.02, 0.4, -0.22, 't'), p.B(0.3, 0.44, -0.22, 'b'));
  if (acc === 'tilde') polys.push(p.D(mid - 0.2, 1.14, mid + 0.2, 1.26, 't'));
  // consistent orientation so nonzero filling never punches holes at overlaps
  for (const pg of polys) if (area(pg) < 0) pg.reverse();
  const r = { w: base === 'I' && acc === 'diaer' ? Math.max(T, 0.28) : w, polys, ox: base === 'I' && acc === 'diaer' ? (0.28 - T) / 2 : 0 };
  if (base === 'I' && acc === 'diaer') r.polys = polys.map((pg) => pg.map(([x, y]) => [x + (x < 0.2 && y < 1.05 ? r.ox : 0), y]));
  cache.set(k, r);
  return r;
}

// a little optical kerning: open up diagonals next to straight stems
const STEM = 'BDEFHIKLMNPRÍÏÈÉ';
function kern(a, b) {
  if (!a) return 0;
  if ('VWYA'.includes(a) && STEM.includes(b)) return 0.07;
  if (STEM.includes(a) && 'AVWY'.includes(b)) return 0.07;
  return 0;
}

// measure width in em for text with tracking (em)
export function measure(text, weight = 'display', track = 0.08) {
  let w = 0;
  const s = [...text.toUpperCase()];
  s.forEach((ch, i) => { w += glyph(ch, weight).w + (i < s.length - 1 ? track : 0) + kern(s[i - 1], ch); });
  return w;
}

// add text outlines to the current path. x,y = left baseline in px; size = cap height in px.
export function textPath(ctx, text, x, y, size, weight = 'display', track = 0.08, skew = 0) {
  let cx = x, prev = null;
  for (const ch of text.toUpperCase()) {
    const g = glyph(ch, weight);
    cx += kern(prev, ch) * size; prev = ch;
    for (const pg of g.polys) {
      pg.forEach(([gx, gy], i) => {
        const px = cx + (gx + gy * skew) * size, py = y - gy * size;
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      });
      ctx.closePath();
    }
    cx += (g.w + track) * size;
  }
  return cx - x - track * size;
}

// convenience: fill text with optional deco drop shadow; align: 'left' | 'center' | 'right'
export function drawText(ctx, text, x, y, size, o = {}) {
  const weight = o.weight || 'display', track = o.track ?? 0.08;
  const w = measure(text, weight, track) * size;
  const x0 = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x;
  if (o.shadow) {
    ctx.beginPath(); textPath(ctx, text, x0 + o.shadow[0], y + o.shadow[1], size, weight, track, o.skew || 0);
    ctx.fillStyle = o.shadowColor; ctx.fill();
  }
  if (o.halo) {
    ctx.beginPath(); textPath(ctx, text, x0, y, size, weight, track, o.skew || 0);
    ctx.lineJoin = 'round'; ctx.lineWidth = o.halo; ctx.strokeStyle = o.haloColor; ctx.stroke();
  }
  ctx.beginPath(); textPath(ctx, text, x0, y, size, weight, track, o.skew || 0);
  ctx.fillStyle = o.color || '#000'; ctx.fill();
  return w;
}
