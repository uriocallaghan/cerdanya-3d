// A child's capital letters: every glyph is a handful of pencil strokes on a 10-unit-high box.
// "~" in front of a stroke means it is a curve drawn in one go through its points.
const G = {
  A: [8, '0,10 4,0 8,10|1.6,6.4 6.4,6.4'],
  B: [7, '0,0 0,10|~0,0 4.6,0.2 6,2.4 4.6,4.8 0,5|~0,5 5.4,5.2 7,7.5 5.4,9.8 0,10'],
  C: [7.2, '~7,2.2 5.4,0.4 3.4,0 1.2,1.4 0,5 1.2,8.6 3.4,10 5.4,9.6 7,7.8'],
  D: [7.4, '0,0 0,10|~0,0 4,0.2 7,3 7,7 4,9.8 0,10'],
  E: [6, '6,0 0,0 0,10 6,10|0,5 4.6,5'],
  F: [6, '6,0 0,0 0,10|0,5 4.4,5'],
  G: [8, '~7,2.2 5.4,0.4 3.4,0 1.2,1.4 0,5 1.2,8.6 3.6,10 6,9.4 7.4,7.6 7.5,5.6|7.6,5.6 4.4,5.6'],
  H: [7, '0,0 0,10|7,0 7,10|0,5 7,5'],
  I: [1.2, '0.6,0 0.6,10'],
  J: [5.2, '~5,0 5,7.4 4,9.5 2.4,10 0.8,9.2 0,7.6'],
  K: [7, '0,0 0,10|6.6,0 0,6.2|2.3,4.4 7,10'],
  L: [6, '0,0 0,10 6,10'],
  M: [9.4, '0,10 0,0 4.7,6.4 9.4,0 9.4,10'],
  N: [7.4, '0,10 0,0 7.4,10 7.4,0'],
  O: [8, '~4,0 1.3,1.2 0,5 1.3,8.8 4,10 6.7,8.8 8,5 6.7,1.2 4,0 3,0.3'],
  P: [6.8, '0,10 0,0|~0,0 4.8,0.2 6.6,2.8 4.8,5.4 0,5.6'],
  Q: [8, '~4,0 1.3,1.2 0,5 1.3,8.8 4,10 6.7,8.8 8,5 6.7,1.2 4,0 3,0.3|5,7 8.4,10.6'],
  R: [7, '0,10 0,0|~0,0 4.8,0.2 6.6,2.8 4.8,5.4 0,5.6|3,5.6 7,10'],
  S: [6.6, '~6.2,1.9 5,0.4 3.1,0 1.2,0.8 0.4,2.6 1.6,4.4 4.8,5.6 6.2,7.4 5.4,9.2 3.3,10 1.3,9.6 0,8'],
  T: [7.2, '0,0 7.2,0|3.6,0 3.6,10'],
  U: [7.2, '~0,0 0,6.4 1,8.9 3.6,10 6.2,8.9 7.2,6.4 7.2,0'],
  V: [8, '0,0 4,10 8,0'],
  W: [11, '0,0 2.8,10 5.5,2.6 8.2,10 11,0'],
  X: [7, '0,0 7,10|7,0 0,10'],
  Y: [7.2, '0,0 3.6,5 7.2,0|3.6,5 3.6,10'],
  Z: [7, '0,0 7,0 0,10 7,10'],
  0: [6.4, '~3.2,0 1,1.2 0,5 1,8.8 3.2,10 5.4,8.8 6.4,5 5.4,1.2 3.2,0 2.4,0.3'],
  1: [4, '0.4,2.6 3,0 3,10'],
  2: [6.2, '~0.5,2.3 1.6,0.5 3.4,0 5.3,1 5.7,3 4.4,5.6 0,10|0,10 6.2,10'],
  3: [6, '~0.4,1.4 2.6,0 4.8,0.7 5.4,2.5 4.4,4.2 2.4,4.8|~2.4,4.8 5,5.6 6,7.5 4.9,9.4 2.8,10 0.2,8.8'],
  4: [6.6, '4.6,10 4.6,0 0,7 6.6,7'],
  5: [6.2, '5.6,0 1,0 0.6,4.3|~0.6,4.3 2.8,3.6 5.1,4.5 6.1,6.7 5,9.1 2.8,10 0.2,8.8'],
  6: [6.2, '~5.5,1 4,0 2,0.9 0.5,3.6 0.2,6.8 1.3,9.2 3.2,10 5.2,9 5.9,7 4.9,5.1 3,4.6 1,5.6 0.3,7'],
  7: [6.2, '0,0 6.2,0 2.2,10'],
  8: [6, '~3,4.8 1,3.8 0.6,2 1.6,0.5 3,0 4.4,0.5 5.4,2 5,3.8 3,4.8 0.8,6 0.2,7.9 1.2,9.5 3,10 4.8,9.5 5.8,7.9 5.2,6 3,4.8'],
  9: [6.2, '~5.7,3.2 4.9,5 3,5.6 1,4.8 0.3,3 1,1 3,0 5,0.9 5.9,3.2 5.6,6.6 4.2,9.2 2.2,10 0.6,9'],
  '-': [4.6, '0.6,6 4,6'],
  "'": [1.6, '1.1,0 0.5,2.6'],
  '.': [1.4, '0.6,9.3 0.8,10'],
  ',': [1.6, '1,9 0.4,11.4'],
  '·': [1.4, '0.6,4.6 0.8,5.3'],
  m: [7, '0,10 0,4.6|~0,6.4 1.4,4.8 3,5.2 3.5,6.6 3.5,10|~3.5,6.4 4.9,4.8 6.5,5.2 7,6.6 7,10'],
  '!': [1.4, '0.7,0 0.7,7|0.6,9.4 0.8,10'],
  '←': [9, '9,5 0.4,5|3.6,1.8 0.4,5 3.6,8.2'],
};
const MARK = {
  '̀': (c) => [[c - 1.6, -3.3, c + 0.8, -1.3]],              // grave
  '́': (c) => [[c + 1.6, -3.3, c - 0.8, -1.3]],              // acute
  '̈': (c) => [[c - 1.7, -2.2, c - 1.5, -1.6], [c + 1.5, -2.2, c + 1.7, -1.6]], // diaeresis
  '̧': (c) => [[c - 0.2, 10, c + 0.8, 11.3, c - 0.6, 12.4]], // cedilla
};
const parsed = new Map();
function glyph(ch) {
  let g = parsed.get(ch);
  if (g) return g;
  const d = G[ch];
  if (!d) return null;
  g = { w: d[0], strokes: d[1].split('|').map((s) => { const smooth = s[0] === '~'; return { smooth, pts: (smooth ? s.slice(1) : s).split(/[ ,]/).map(Number) }; }) };
  parsed.set(ch, g);
  return g;
}

// Lay a string out. Returns { w, strokes:[{pts (flat, in units of cap height), smooth, g (glyph index)}] }.
export function layout(text, upper = true) {
  const s = (upper ? text.toLocaleUpperCase('ca') : text).replace(/[’`´]/g, "'").normalize('NFD');
  const strokes = [];
  let x = 0, gi = 0, lastC = 0, lastCh = '';
  for (const ch of s) {
    if (MARK[ch]) { for (const p of MARK[ch](lastC)) strokes.push({ smooth: p.length > 4, g: gi - 1, pts: p.map((v) => v / 10) }); continue; }
    if (ch === ' ') { x += 4.2; lastCh = ch; continue; }
    const g = glyph(ch) || glyph(ch.toUpperCase());
    if (!g) continue;
    if (ch === '·' && lastCh === 'L') x -= 4.6;       // the dot of L·L sits inside the first L
    for (const st of g.strokes) {
      const pts = new Array(st.pts.length);
      for (let i = 0; i < pts.length; i += 2) { pts[i] = (st.pts[i] + x) / 10; pts[i + 1] = st.pts[i + 1] / 10; }
      strokes.push({ smooth: st.smooth, g: gi, pts });
    }
    lastC = x + g.w / 2; x += g.w + (ch === '·' ? 2.4 : 2.1); gi++; lastCh = ch;
  }
  return { w: Math.max(0, x - 2.1) / 10, strokes, n: gi };
}

// Draw laid-out text with the sketch engine. (x, y) = left end of the baseline, h = cap height.
// Each letter is a little off, as a child's writing is.
export function drawText(sk, lay, x, y, h, col, w, o) {
  const wonk = o?.wonk ?? 0.07, passes = o?.passes ?? 1, cols = o?.cols;
  let g = -1, dx = 0, dy = 0, sc = 1, rot = 0, cx = 0, c = col;
  const buf = [];
  for (const st of lay.strokes) {
    if (st.g !== g) {
      g = st.g; dx = (sk.R() - 0.5) * wonk * h; dy = (sk.R() - 0.5) * 2 * wonk * h; sc = 1 + (sk.R() - 0.5) * 2 * wonk; rot = (sk.R() - 0.5) * wonk * 2.2;
      cx = st.pts[0]; if (cols) c = cols[g % cols.length];
    }
    buf.length = st.pts.length;
    const cr = Math.cos(rot), sr = Math.sin(rot);
    for (let i = 0; i < st.pts.length; i += 2) {
      const px = (st.pts[i] - cx) * sc, py = (st.pts[i + 1] - 1) * sc;
      buf[i] = x + (cx + px * cr - py * sr) * h + dx; buf[i + 1] = y + (px * sr + py * cr) * h + dy;
    }
    sk.line(buf, c, w, { passes, smooth: st.smooth, wob: o?.wob ?? h * 0.035, over: 0.5, kind: o?.kind ?? 'p', alpha: o?.alpha ?? 0.95, seg: h * 0.6 });
  }
}
