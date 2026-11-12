// A small bitmap typeface drawn by hand for this map: capitals 7 pixels tall,
// lowercase 5, with the accents Catalan needs. Each glyph sits in a 12-row
// cell: rows 0-1 accents over capitals, 2-3 accents over lowercase (and the
// top of nothing else), 3-9 capitals and ascenders, 5-9 x-height, 10-11 tails.
// Used by the offline painter (title banner) and by the viewer (signs, dialog).

export const FONT_ROWS = 12;
const CAP = 3; // row where capitals start
const X = 5; // row where lowercase bodies start

const caps = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['####', '#...', '#...', '###.', '#...', '#...', '####'],
  F: ['####', '#...', '#...', '###.', '#...', '#...', '#...'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['###', '.#.', '.#.', '.#.', '.#.', '.#.', '###'],
  J: ['..##', '...#', '...#', '...#', '...#', '#..#', '.##.'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#...', '#...', '#...', '#...', '#...', '#...', '####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#.#.#', '#..##', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '.#.#.', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  0: ['.##.', '#..#', '#..#', '#..#', '#..#', '#..#', '.##.'],
  1: ['.#.', '##.', '.#.', '.#.', '.#.', '.#.', '###'],
  2: ['.##.', '#..#', '...#', '..#.', '.#..', '#...', '####'],
  3: ['###.', '...#', '...#', '.##.', '...#', '...#', '###.'],
  4: ['#..#', '#..#', '#..#', '####', '...#', '...#', '...#'],
  5: ['####', '#...', '###.', '...#', '...#', '#..#', '.##.'],
  6: ['.##.', '#...', '#...', '###.', '#..#', '#..#', '.##.'],
  7: ['####', '...#', '...#', '..#.', '..#.', '.#..', '.#..'],
  8: ['.##.', '#..#', '#..#', '.##.', '#..#', '#..#', '.##.'],
  9: ['.##.', '#..#', '#..#', '.###', '...#', '...#', '.##.'],
  // letters with ascenders
  b: ['#...', '#...', '###.', '#..#', '#..#', '#..#', '###.'],
  d: ['...#', '...#', '.###', '#..#', '#..#', '#..#', '.###'],
  f: ['.##', '#..', '###', '#..', '#..', '#..', '#..'],
  h: ['#...', '#...', '###.', '#..#', '#..#', '#..#', '#..#'],
  i: ['#', '.', '#', '#', '#', '#', '#'],
  j: ['.#', '..', '.#', '.#', '.#', '.#', '.#', '.#', '#.'],
  k: ['#...', '#...', '#..#', '#.#.', '##..', '#.#.', '#..#'],
  l: ['#', '#', '#', '#', '#', '#', '#'],
  t: ['.#.', '.#.', '###', '.#.', '.#.', '.#.', '..#'],
  "'": ['#', '#'],
  '’': ['#', '#'],
};
const lows = {
  a: ['.##.', '...#', '.###', '#..#', '.###'],
  c: ['.###', '#...', '#...', '#...', '.###'],
  e: ['.##.', '#..#', '####', '#...', '.###'],
  g: ['.###', '#..#', '#..#', '#..#', '.###', '...#', '.##.'],
  m: ['##.#.', '#.#.#', '#.#.#', '#.#.#', '#.#.#'],
  n: ['###.', '#..#', '#..#', '#..#', '#..#'],
  o: ['.##.', '#..#', '#..#', '#..#', '.##.'],
  p: ['###.', '#..#', '#..#', '#..#', '###.', '#...', '#...'],
  q: ['.###', '#..#', '#..#', '#..#', '.###', '...#', '...#'],
  r: ['#.#', '##.', '#..', '#..', '#..'],
  s: ['.###', '#...', '.##.', '...#', '###.'],
  u: ['#..#', '#..#', '#..#', '#..#', '.###'],
  v: ['#...#', '#...#', '.#.#.', '.#.#.', '..#..'],
  w: ['#...#', '#.#.#', '#.#.#', '#.#.#', '.#.#.'],
  x: ['#..#', '#..#', '.##.', '#..#', '#..#'],
  y: ['#..#', '#..#', '#..#', '#..#', '.###', '...#', '.##.'],
  z: ['####', '...#', '.##.', '#...', '####'],
  '-': ['...', '...', '###'],
  '.': ['.', '.', '.', '.', '#'],
  ',': ['..', '..', '..', '..', '.#', '#.'],
  ':': ['.', '#', '.', '.', '#'],
  '·': ['.', '.', '#'],
  ' ': ['...'],
};

// every glyph becomes { w, rows: Uint8Array(12) of bit masks, bit 0 = left column }
const GLYPHS = {};
function define(ch, pattern, top) {
  const w = pattern[0].length, rows = new Uint8Array(FONT_ROWS);
  pattern.forEach((line, r) => { let m = 0; for (let c = 0; c < w; c++) if (line[c] === '#') m |= 1 << c; rows[top + r] = m; });
  GLYPHS[ch] = { w, rows };
}
for (const [ch, p] of Object.entries(caps)) define(ch, p, CAP);
for (const [ch, p] of Object.entries(lows)) define(ch, p, X);

// accents: two rows of marks set above the letter
const MARKS = { grave: ['#.', '.#'], acute: ['.#', '#.'], dots: ['#.#'], };
function accent(ch, base, mark, lower) {
  const g = GLYPHS[base], m = MARKS[mark];
  const w = Math.max(g.w, m[0].length), rows = new Uint8Array(FONT_ROWS);
  const gOff = (w - g.w) >> 1, mOff = Math.max(0, Math.ceil((w - m[0].length) / 2));
  for (let r = 0; r < FONT_ROWS; r++) rows[r] = g.rows[r] << gOff;
  const top = (lower ? X - 1 : CAP - 1) - m.length; // one empty row between the mark and the letter
  m.forEach((line, r) => { let bits = 0; for (let c = 0; c < line.length; c++) if (line[c] === '#') bits |= 1 << (c + mOff); rows[top + r] = bits; });
  GLYPHS[ch] = { w, rows };
}
accent('à', 'a', 'grave', true); accent('è', 'e', 'grave', true); accent('é', 'e', 'acute', true);
accent('ò', 'o', 'grave', true); accent('ó', 'o', 'acute', true); accent('ú', 'u', 'acute', true);
accent('ü', 'u', 'dots', true);
accent('À', 'A', 'grave'); accent('È', 'E', 'grave'); accent('É', 'E', 'acute'); accent('Í', 'I', 'acute');
accent('Ò', 'O', 'grave'); accent('Ó', 'O', 'acute'); accent('Ú', 'U', 'acute');
// i with marks: the mark replaces the dot
define('í', ['.#', '#.', '..', '#.', '#.', '#.', '#.', '#.'], 2);
define('ì', ['#.', '.#', '..', '.#', '.#', '.#', '.#', '.#'], 2);
define('ï', ['#.#', '...', '.#.', '.#.', '.#.', '.#.', '.#.'], 3);
// cedillas
define('ç', ['.###', '#...', '#...', '#...', '.###', '..#.', '.#..'], X);
define('Ç', ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.', '..#..', '.#...'], CAP);
// the raised dot of l·l sits tight between the two l
GLYPHS['·'].tight = true;

export function glyph(ch) { return GLYPHS[ch] || GLYPHS[ch.normalize('NFD')[0]] || GLYPHS[' ']; }

// width in font pixels of a line of text (1 pixel between letters)
export function textWidth(text) {
  let w = 0;
  for (const ch of text) w += glyph(ch).w + 1;
  return Math.max(0, w - 1);
}
// rows actually inked by this text: [first, last]
export function textRows(text) {
  let a = FONT_ROWS, b = 0;
  for (const ch of text) { const g = glyph(ch); for (let r = 0; r < FONT_ROWS; r++) if (g.rows[r]) { if (r < a) a = r; if (r > b) b = r; } }
  return a > b ? [CAP, 9] : [a, b];
}
// calls put(x, y) for every inked pixel; (x, y) is the top-left of the 12-row cell
export function drawText(text, x, y, put, scale = 1) {
  for (const ch of text) {
    const g = glyph(ch);
    for (let r = 0; r < FONT_ROWS; r++) {
      const bits = g.rows[r]; if (!bits) continue;
      for (let c = 0; c < g.w; c++) if (bits & (1 << c)) for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) put(x + c * scale + sx, y + r * scale + sy);
    }
    x += (g.w + 1) * scale;
  }
  return x;
}
