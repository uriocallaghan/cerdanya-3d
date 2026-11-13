// Die-cut: procedural classic jigsaw shapes (bezier knobs, random in/out, slightly irregular) and a signed
// distance field atlas of every piece (one R8 texture), used both by the GPU (bevels, cardboard sides,
// shadows) and by the CPU (hit testing).

export function mulberry(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// One edge as three cubic segments, in edge space: l along (0..1), w across (outwards when flip = 1).
function edgeParams(rnd) {
  const j = 0.06;
  const u = () => (rnd() * 2 - 1) * j;
  return { a: u(), b: u(), c: u(), d: u() * 0.8, e: u(), t: 0.1 + (rnd() - 0.5) * 0.018, flip: rnd() < 0.5 ? 1 : -1 };
}
function edgePoints(p) {
  const { a, b, c, d, e, t } = p;
  return [
    [0, 0],
    [0.2, a], [0.5 + b + d, -t + c], [0.5 - t + b, t + c],
    [0.5 - 2 * t + b - d, 3 * t + c], [0.5 + 2 * t + b - d, 3 * t + c], [0.5 + t + b, t + c],
    [0.5 + b + d, -t + c], [0.8, e], [1, 0],
  ];
}

export function makePuzzle(cols, rows, W, H, seed) {
  const rnd = mulberry(seed);
  const pw = W / cols, ph = H / rows, knob = Math.min(pw, ph);
  const hEdges = [], vEdges = [];
  for (let r = 0; r < rows - 1; r++) { hEdges.push([]); for (let c = 0; c < cols; c++) hEdges[r].push(edgeParams(rnd)); }
  for (let r = 0; r < rows; r++) { vEdges.push([]); for (let c = 0; c < cols - 1; c++) vEdges[r].push(edgeParams(rnd)); }
  // slightly irregular grid corners give a hand-cut feel
  const jit = [];
  for (let r = 0; r <= rows; r++) { jit.push([]); for (let c = 0; c <= cols; c++) {
    const inner = r > 0 && r < rows && c > 0 && c < cols;
    jit[r].push(inner ? [(rnd() - 0.5) * pw * 0.07, (rnd() - 0.5) * ph * 0.07] : [0, 0]);
  } }
  const corner = (r, c) => [c * pw + jit[r][c][0], r * ph + jit[r][c][1]];
  // a path from A to B following an edge (or straight if border); sign picks the knob side
  function trace(out, A, B, prm, sign) {
    const dx = B[0] - A[0], dy = B[1] - A[1], len = Math.hypot(dx, dy);
    const nx = -dy / len, ny = dx / len; // left normal
    if (!prm) { out.push(['L', B]); return; }
    const k = (knob / len) * prm.flip * sign;
    const P = edgePoints(prm).map(([l, w]) => [A[0] + dx * l + nx * w * len * k, A[1] + dy * l + ny * w * len * k]);
    out.push(['C', P[1], P[2], P[3]], ['C', P[4], P[5], P[6]], ['C', P[7], P[8], P[9]]);
  }
  const pieces = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const TL = corner(r, c), TR = corner(r, c + 1), BR = corner(r + 1, c + 1), BL = corner(r + 1, c);
    const path = [['M', TL]];
    // clockwise in screen space (y down): top L→R, right T→B, bottom R→L, left B→T
    trace(path, TL, TR, r > 0 ? hEdges[r - 1][c] : null, 1);
    trace(path, TR, BR, c < cols - 1 ? vEdges[r][c] : null, 1);
    // reversed traversal of shared edges: same curve, so flip the sign to keep the knob on the same side
    traceRev(path, BR, BL, r < rows - 1 ? hEdges[r][c] : null);
    traceRev(path, BL, TL, c > 0 ? vEdges[r][c - 1] : null);
    const edge = r === 0 || c === 0 || r === rows - 1 || c === cols - 1;
    pieces.push({ id: pieces.length, r, c, path, edge, home: [(c + 0.5) * pw, (r + 0.5) * ph] });
  }
  // traverse an edge defined from B→A (its canonical direction) backwards, from A to B
  function traceRev(out, A, B, prm) {
    if (!prm) { out.push(['L', B]); return; }
    const tmp = [];
    trace(tmp, B, A, prm, 1); // canonical direction: B → A
    // reverse the cubic chain
    const pts = [B];
    for (const s of tmp) pts.push(s[1], s[2], s[3]);
    pts.reverse();
    for (let i = 1; i < pts.length; i += 3) out.push(['C', pts[i], pts[i + 1], pts[i + 2]]);
  }
  return { cols, rows, pw, ph, pieces };
}

// ---------- SDF atlas ----------
// Each piece gets a cell of CW×CH texels covering (2·pw × 2·ph) world units around its home centre.
export function buildAtlas(pz, CW = 144) {
  const { cols, rows, pw, ph, pieces } = pz;
  const cellW = pw * 2, cellH = ph * 2;
  const scale = CW / cellW; // texels per world unit
  const CHt = Math.round(cellH * scale);
  const AW = cols * CW, AH = rows * CHt;
  const data = new Uint8Array(AW * AH);
  const RANGE = 20; // texels of distance encoded on each side
  const SS = 2; // supersample
  const cw = CW * SS, ch = CHt * SS;
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const g = cv.getContext('2d', { willReadFrequently: true });
  const inside = new Uint8Array(cw * ch);
  const fIn = new Float32Array(cw * ch), fOut = new Float32Array(cw * ch);
  const tmp = { f: new Float64Array(Math.max(cw, ch)), d: new Float64Array(Math.max(cw, ch)), v: new Int32Array(Math.max(cw, ch)), z: new Float64Array(Math.max(cw, ch) + 1) };
  for (const p of pieces) {
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cw, ch);
    const s = scale * SS;
    g.setTransform(s, 0, 0, s, cw / 2 - p.home[0] * s, ch / 2 - p.home[1] * s);
    g.beginPath();
    for (const seg of p.path) {
      if (seg[0] === 'M') g.moveTo(...seg[1]); else if (seg[0] === 'L') g.lineTo(...seg[1]); else g.bezierCurveTo(...seg[1], ...seg[2], ...seg[3]);
    }
    g.closePath(); g.fillStyle = '#fff'; g.fill();
    const px = g.getImageData(0, 0, cw, ch).data;
    for (let i = 0; i < cw * ch; i++) inside[i] = px[i * 4 + 3] > 127 ? 1 : 0;
    for (let i = 0; i < cw * ch; i++) { fOut[i] = inside[i] ? 0 : 1e20; fIn[i] = inside[i] ? 1e20 : 0; }
    edt(fOut, cw, ch, tmp); edt(fIn, cw, ch, tmp);
    const ox = (p.id % cols) * CW, oy = Math.floor(p.id / cols) * CHt;
    for (let y = 0; y < CHt; y++) for (let x = 0; x < CW; x++) {
      let acc = 0;
      for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) { const k = (y * SS + j) * cw + x * SS + i; acc += Math.sqrt(fOut[k]) - Math.sqrt(fIn[k]); }
      const dTex = acc / (SS * SS) / SS; // in texels; >0 outside
      data[(oy + y) * AW + ox + x] = Math.max(0, Math.min(255, Math.round(127.5 + (dTex / RANGE) * 127.5)));
    }
  }
  return { data, AW, AH, CW, CHt, cellW, cellH, scale, RANGE };
}

// Felzenszwalb & Huttenlocher squared EDT, in place
function edt(grid, w, h, t) {
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) t.f[y] = grid[y * w + x]; edt1(t, h); for (let y = 0; y < h; y++) grid[y * w + x] = t.d[y]; }
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) t.f[x] = grid[y * w + x]; edt1(t, w); for (let x = 0; x < w; x++) grid[y * w + x] = t.d[x]; }
}
function edt1(t, n) {
  const { f, d, v, z } = t;
  let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s;
    do { const r = v[k]; s = (f[q] + q * q - (f[r] + r * r)) / (2 * q - 2 * r); } while (s <= z[k] && --k >= 0);
    k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const r = v[k]; d[q] = (q - r) * (q - r) + f[r]; }
}
