// Floració — species, stochastic L-systems, growth kinematics and botanical-plate drawing.
// Everything here is hand-written: a string-rewriting L-system → turtle → skeleton (nodes + organs);
// each frame the skeleton is re-posed (growth, nodding tips, wind) and inked + washed with Canvas 2D paths.

// ---------- deterministic randomness ----------
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const TAU = Math.PI * 2, D2R = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - (1 - t) * (1 - t) * (1 - t));
const easeIO = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// ---------- species ----------
// h: height in world units at the reference zoom; dur: growth time (ms)
// ls: axiom, rules (string or [[w, str], ...]), iter, final (leftover symbol replacement), turtle params
export const SPECIES = [
  { id: 'rosella', ca: 'Rosella', la: 'Papaver rhoeas', zone: 'Camps de blat i marges de la plana', h: 25, dur: 1900,
    ls: { axiom: 'R[+S][-S]S', rules: { S: [[0.55, 'FF<F[L]F>FFK'], [0.25, 'FF>F[L]F<FFb'], [0.2, 'FF<FF[L]FK']] }, iter: 1, angle: 16, jit: 9, trop: -0.12, w: 0.07, decay: 0.95 },
    stem: '#7f9d57', leaf: { shape: 'lobed', c: ['#7ea35a', '#b4cf84'], size: 2.1 }, rosette: { n: 5, size: 2.4, spread: 70 },
    flower: { type: 'poppy', size: 2.0, c: ['#e2412c', '#f58b6a', '#2b1d24'] } },
  { id: 'margarida', ca: 'Margarida', la: 'Leucanthemum vulgare', zone: 'Prats de dall de la plana', h: 24, dur: 1800,
    ls: { axiom: 'R[+S]S[-S]', rules: { S: [[0.6, 'FF[L]F[L]FF[l]FFK'], [0.4, 'FFF[L]F[l]FFK']] }, iter: 1, angle: 14, jit: 8, trop: -0.14, w: 0.06, decay: 0.95 },
    stem: '#7a9a55', leaf: { shape: 'toothed', c: ['#6f9a52', '#a6c77c'], size: 1.6 }, rosette: { n: 5, size: 2.0, spread: 65 },
    flower: { type: 'daisy', size: 3.5, rays: 21, c: ['#fffdf4', '#e9e3d0', '#f2c230', '#d89a1c'] } },
  { id: 'blauet', ca: 'Blauet', la: 'Centaurea cyanus', zone: 'Sembrats i guarets assolellats', h: 24, dur: 2000,
    ls: { axiom: 'FA', rules: { A: [[0.5, 'F[+l]F[-A]F[+A]FK'], [0.5, 'F[-l]F[+A]FFK']] }, iter: 3, final: { A: 'k' }, angle: 24, jit: 9, trop: -0.12, w: 0.06, decay: 0.8 },
    stem: '#8aa27e', leaf: { shape: 'lance', c: ['#8ea78a', '#b8cbb0'], size: 1.6 },
    flower: { type: 'cornflower', size: 1.35, c: ['#3c6fd6', '#7ba3ef', '#4a2a7a'] } },
  { id: 'maduixera', ca: 'Maduixera', la: 'Fragaria vesca', zone: 'Clarianes i vores de bosc', h: 13, dur: 1700,
    ls: { axiom: '[+P][-P][++P][--P][+Q][-Q]', rules: { P: [[1, 'FFFT']], Q: [[0.5, 'FF<FK'], [0.5, 'FF>Fb']] }, iter: 1, angle: 22, jit: 12, trop: -0.08, w: 0.07, decay: 1 },
    stem: '#88a35c', leaf: { shape: 'tri', c: ['#5f9a48', '#9bc977'], size: 1.3 },
    flower: { type: 'fragaria', size: 1.4, c: ['#fffef8', '#e8e4d4', '#f0d050'] }, fruit: { type: 'strawberry', size: 0.9, c: ['#d8323a', '#f06a58'] } },
  { id: 'pollancre', ca: 'Pollancre', la: 'Populus nigra', zone: 'Ribes del Segre i dels rius', h: 56, dur: 2900, tree: 1,
    ls: { axiom: 'GFA', rules: { A: [[0.5, 'f[+B]f[-B]A'], [0.5, 'f[-B]f[+B]A']], B: [[0.6, 'fN'], [0.4, 'f[N]fN']] }, iter: 11, final: { A: 'fN' }, angle: 19, jit: 8, trop: -0.3, btrop: -0.3, w: 0.22, decay: 0.92 },
    stem: '#8a7d68', clump: { c: ['#7aa95e', '#c3dc84', '#4c7a58'], size: 1.75, sx: 1.0, sy: 1.15 } },
  { id: 'freixe', ca: 'Freixe', la: 'Fraxinus excelsior', zone: 'Bardisses i prats humits', h: 40, dur: 2700, tree: 1,
    ls: { axiom: 'GG[+A][-A]FA', rules: { A: [[0.5, 'F[+A][-A]'], [0.5, 'F[+A]F[-A]']] }, iter: 3, final: { A: 'N' }, angle: 30, jit: 10, trop: -0.08, btrop: -0.02, w: 0.32, decay: 0.78 },
    stem: '#7d7466', clump: { c: ['#7aa860', '#c0da86', '#4a7556'], size: 2.2, sx: 1.0, sy: 0.85 } },
  { id: 'piroig', ca: 'Pi roig', la: 'Pinus sylvestris', zone: 'Obagues i solanes, 1100–1800 m', h: 50, dur: 2900, tree: 1,
    ls: { axiom: 'GGGGG[+B]G[-B]F[+B][-B]FN', rules: { B: [[0.5, 'F[+N]F[-N]FN'], [0.5, 'F[-N]FFN']] }, iter: 1, angle: 52, jit: 12, trop: -0.05, btrop: 0.1, w: 0.3, decay: 0.75 },
    stem: '#c47a4c', stem2: '#7a5a44', clump: { c: ['#5d8f78', '#9cc4a6', '#36604f'], size: 2.2, sx: 1.3, sy: 0.6 } },
  { id: 'avet', ca: 'Avet', la: 'Abies alba', zone: 'Obagues fresques, 1300–1900 m', h: 52, dur: 3000, tree: 1,
    ls: { axiom: 'GFA', rules: { A: [[1, 'F[+B][-B]A']], B: [[1, 'FnB']] }, iter: 9, final: { A: 'fn', B: 'n' }, angle: 76, jit: 6, trop: -0.35, btrop: 0.07, w: 0.26, decay: 0.62 },
    stem: '#6d5f55', spray: { c: ['#3f6f5f', '#79a690', '#24493f'], size: 1.8 } },
  { id: 'pinegre', ca: 'Pi negre', la: 'Pinus uncinata', zone: 'Bosc subalpí, 1800–2400 m', h: 40, dur: 2800, tree: 1,
    ls: { axiom: 'GFA', rules: { A: [[0.7, 'F[+B][-B]A'], [0.3, 'F[+B]FA']], B: [[0.6, 'FNB'], [0.4, 'FB']] }, iter: 7, final: { A: 'N', B: 'N' }, angle: 62, jit: 14, trop: -0.3, btrop: -0.08, w: 0.26, decay: 0.6 },
    stem: '#5e5048', clump: { c: ['#46705f', '#86ad96', '#2a4a40'], size: 1.6, sx: 1.15, sy: 0.75 } },
  { id: 'nabiu', ca: 'Nabiu', la: 'Vaccinium myrtillus', zone: 'Sotabosc i landes, 1400–2300 m', h: 12, dur: 1700,
    ls: { axiom: '[+A][-A]A', rules: { A: [[0.6, 'F[+A]Fl[-A]l'], [0.4, 'Fl[-A]F[+A]']] }, iter: 3, final: { A: 'b' }, angle: 30, jit: 10, trop: -0.08, w: 0.07, decay: 0.85 },
    stem: '#5f9a46', leaf: { shape: 'oval', c: ['#5c9c48', '#9ccc6c'], size: 0.8 }, fruit: { type: 'bilberry', size: 0.34, c: ['#30366e', '#7d86b8'] } },
  { id: 'balec', ca: 'Bàlec', la: 'Cytisus oromediterraneus', zone: 'Solanes rocoses, 1500–2200 m', h: 18, dur: 2100,
    ls: { axiom: '[++A][+A][-A][--A]A', rules: { A: [[0.6, 'Fy[+A]FyA'], [0.4, 'Fy[-A]Fy']] }, iter: 3, final: { A: 'y' }, angle: 20, jit: 9, trop: -0.12, w: 0.06, decay: 0.82 },
    stem: '#6f9a3e', flower: { type: 'pea', size: 0.36, c: ['#f6cf2a', '#fbe680', '#c89412'] } },
  { id: 'arnica', ca: 'Àrnica', la: 'Arnica montana', zone: 'Prats de muntanya, 1300–2200 m', h: 22, dur: 1900,
    ls: { axiom: 'RFFOFF[+FFk]FFK', rules: {}, iter: 0, angle: 22, jit: 7, trop: -0.12, w: 0.07, decay: 0.95 },
    stem: '#7d9a54', leaf: { shape: 'oval', c: ['#6f9c50', '#a9cc7c'], size: 1.7 }, rosette: { n: 4, size: 2.2, spread: 75 },
    flower: { type: 'arnica', size: 2.9, rays: 13, c: ['#f6b81c', '#fbd860', '#d98a10', '#c7720c'] } },
  { id: 'narcis', ca: 'Narcís', la: 'Narcissus poeticus', zone: 'Prats humits de mitja muntanya', h: 24, dur: 1900,
    ls: { axiom: 'RFF<FFF>FK', rules: {}, iter: 0, angle: 8, jit: 5, trop: -0.1, w: 0.07, decay: 1 },
    stem: '#6f9a64', leaf: { shape: 'strap', c: ['#6e9d6a', '#a3c79a'], size: 4.2 }, rosette: { n: 4, size: 4.2, spread: 22 },
    flower: { type: 'narcissus', size: 3.6, c: ['#fffef8', '#ece7d8', '#f3d24a', '#c8322a'] } },
  { id: 'gengroga', ca: 'Genciana groga', la: 'Gentiana lutea', zone: 'Pastures de muntanya, 1400–2200 m', h: 30, dur: 2300,
    ls: { axiom: 'RFFOFWOFWOFWFW', rules: {}, iter: 0, angle: 10, jit: 4, trop: -0.2, w: 0.11, decay: 1 },
    stem: '#7f9f6e', leaf: { shape: 'pleat', c: ['#789f78', '#b1cfa6'], size: 1.9 }, rosette: { n: 4, size: 2.6, spread: 60 },
    flower: { type: 'star', size: 0.9, c: ['#f4c22a', '#fbe27a', '#c8900e'] } },
  { id: 'neret', ca: 'Neret', la: 'Rhododendron ferrugineum', zone: 'Landes subalpines, 1700–2300 m', h: 16, dur: 2100,
    ls: { axiom: '[+A][-A][++A][--A]A', rules: { A: [[0.6, 'F[+A][-A]'], [0.4, 'FF[+A]']] }, iter: 3, final: { A: 'QK' }, angle: 26, jit: 10, trop: -0.1, w: 0.08, decay: 0.8 },
    stem: '#6c5a44', leaf: { shape: 'oval', c: ['#3f6f45', '#7aa36c'], size: 1.0 },
    flower: { type: 'rhodo', size: 1.15, c: ['#e2487c', '#f68fb0', '#a8204e'] } },
  { id: 'genblava', ca: 'Genciana blava', la: 'Gentiana acaulis', zone: 'Gespes alpines, 1700–2600 m', h: 12, dur: 1800,
    ls: { axiom: 'R[+fK][-fk]fK', rules: {}, iter: 0, angle: 18, jit: 8, trop: -0.1, w: 0.08, decay: 1 },
    stem: '#6d9452', leaf: { shape: 'oval', c: ['#5e8f4c', '#9cc47e'], size: 1.2 }, rosette: { n: 6, size: 1.3, spread: 80 },
    flower: { type: 'trumpet', size: 0.95, c: ['#2a4fb4', '#5a86e6', '#0f2470', '#8fae58'] } },
  { id: 'pulsatilla', ca: 'Pulsatil·la', la: 'Pulsatilla vernalis', zone: 'Gespes rases, 1800–2700 m', h: 14, dur: 1800,
    ls: { axiom: 'R[+FFFl]FF[L]FK', rules: {}, iter: 0, angle: 14, jit: 7, trop: -0.08, w: 0.08, decay: 1 },
    stem: '#9a8f6a', leaf: { shape: 'feather', c: ['#7f9c62', '#b3c98e'], size: 1.4 }, rosette: { n: 4, size: 1.6, spread: 70 },
    flower: { type: 'pulsatilla', size: 2.0, c: ['#fbf7f2', '#ece2ee', '#8a5ba8', '#f0c43a'] } },
  { id: 'carlina', ca: 'Carlina', la: 'Carlina acaulis', zone: 'Pastures seques i assolellades', h: 9, dur: 1700,
    ls: { axiom: 'RK', rules: {}, iter: 0, angle: 0, jit: 0, trop: 0, w: 0.05, decay: 1 },
    stem: '#7a8a5a', leaf: { shape: 'spiny', c: ['#6f8c5a', '#a7bd88'], size: 2.6 }, rosette: { n: 8, size: 2.6, spread: 84 },
    flower: { type: 'carlina', size: 3.0, c: ['#f4f0e4', '#d9d2bf', '#c9a463', '#a07c3e'] } },
  { id: 'flordeneu', ca: 'Flor de neu', la: 'Leontopodium alpinum', zone: 'Roques i crestes calcàries', h: 12, dur: 1800,
    ls: { axiom: '[+S]S[-S]', rules: { S: [[0.5, 'FF[l]F[l]FK'], [0.5, 'FFF[l]FK']] }, iter: 1, angle: 16, jit: 8, trop: -0.12, w: 0.07, decay: 1 },
    stem: '#a7ad98', leaf: { shape: 'woolly', c: ['#a9b49c', '#dfe3d4'], size: 1.3 },
    flower: { type: 'edelweiss', size: 3.2, c: ['#fbfaf4', '#d8dccd', '#e6d27a', '#a7ad98'] } },
  { id: 'silene', ca: 'Silene acaule', la: 'Silene acaulis', zone: 'Tarteres i crestes, 2200–2900 m', h: 7, dur: 1600,
    ls: { axiom: 'C', rules: {}, iter: 0, angle: 0, jit: 0, trop: 0, w: 0.05, decay: 1 },
    stem: '#6f9450', cushion: { c: ['#5f8f48', '#93be6e', '#3d6a36'], size: 1 },
    flower: { type: 'pink', size: 0.5, c: ['#ef7fae', '#fbb8d2', '#c24f80'] } },
  { id: 'corona', ca: 'Corona de rei', la: 'Saxifraga longifolia', zone: 'Cingles calcaris del Cadí', h: 22, dur: 2300,
    ls: { axiom: 'RF>F[+zz]>F[-zz]>F[+zz]>F[-zz]>F[+zz]>Fzz', rules: {}, iter: 0, angle: 34, jit: 10, trop: 0.0, w: 0.08, decay: 1 },
    stem: '#9aa47e', leaf: { shape: 'linear', c: ['#9fb39a', '#dfe8d6'], size: 1.9 }, rosette: { n: 13, size: 2.0, spread: 88 },
    flower: { type: 'tiny', size: 0.55, c: ['#fffef8', '#e7e2d3', '#e7c25a'] } },
  { id: 'lliri', ca: 'Lliri groc', la: 'Iris pseudacorus', zone: 'Recs, basses i estanys', h: 27, dur: 2000,
    ls: { axiom: 'RFFF[L]FFK', rules: {}, iter: 0, angle: 6, jit: 4, trop: -0.15, w: 0.09, decay: 1 },
    stem: '#6f9a64', leaf: { shape: 'sword', c: ['#6a9c6e', '#a5cba0'], size: 4.4 }, rosette: { n: 5, size: 4.6, spread: 18 },
    flower: { type: 'iris', size: 3.3, c: ['#f6cc1e', '#fbe57a', '#8a5a2a'] } },
];
export const SP = Object.fromEntries(SPECIES.map((s, i) => [s.id, Object.assign(s, { idx: i, h: s.h * (s.tree ? 0.58 : 0.66) })]));

// ---------- L-system derivation ----------
function derive(ls, rnd) {
  let s = ls.axiom;
  for (let k = 0; k < ls.iter; k++) {
    let o = '';
    for (const ch of s) {
      const r = ls.rules[ch];
      if (!r) { o += ch; continue; }
      if (typeof r === 'string') { o += r; continue; }
      let u = rnd(), pick = r[r.length - 1][1];
      for (const [w, str] of r) { if (u < w) { pick = str; break; } u -= w; }
      o += pick;
    }
    s = o;
  }
  if (ls.final) { let o = ''; for (const ch of s) o += ls.final[ch] ?? ch; s = o; }
  return s;
}

// organ kinds
export const O = { LEAF: 1, ROSETTE: 2, FLOWER: 3, SMALLFLOWER: 4, BUD: 5, FRUIT: 6, CLUMP: 7, SPRAY: 8, PEA: 9, WHORL: 10, CUSHION: 11, TINY: 12, TRI: 13, QLEAVES: 14 };

// ---------- turtle → skeleton ----------
// nodes: parent, rel (rad), len, w, t0, t1, flex ; organs: node, kind, rel, size, t0, side, seed
export function buildPlant(sp, seed) {
  const rnd = rng(seed), ls = sp.ls;
  const str = derive(ls, rnd);
  const A = ls.angle * D2R, J = ls.jit * D2R;
  const np = [], nrel = [], nlen = [], nw = [], nabs = [], ndepth = [], npath = [];
  const og = [];
  let node = -1, head = 0, depth = 0, w = ls.w, path = 0, side = rnd() < 0.5 ? 1 : -1;
  const stack = [];
  const absOf = (i) => (i < 0 ? 0 : nabs[i]);
  const addNode = (len) => {
    const trop = depth > 0 && ls.btrop !== undefined ? ls.btrop : ls.trop;
    head += trop * Math.sin(head) + (rnd() - 0.5) * J * 0.35;
    const l = len * Math.pow(ls.decay, depth) * (0.85 + rnd() * 0.3);
    np.push(node); nrel.push(head - absOf(node)); nlen.push(l); nw.push(w); nabs.push(head); ndepth.push(depth);
    npath.push(path); path += l; node = np.length - 1; w *= 0.93;
  };
  const organ = (kind, rel, size, extra = 0) => { og.push({ node, kind, rel, size, side, seed: (rnd() * 1e9) | 0, extra, path }); };
  for (const ch of str) {
    switch (ch) {
      case 'F': addNode(1); break;
      case 'f': addNode(0.5); break;
      case 'G': addNode(1.6); break;
      case '+': head += A + (rnd() - 0.5) * J; break;
      case '-': head -= A + (rnd() - 0.5) * J; break;
      case '<': head -= A * 0.35 + (rnd() - 0.5) * J * 0.5; break;
      case '>': head += A * 0.35 + (rnd() - 0.5) * J * 0.5; break;
      case '[': stack.push([node, head, depth, w, path, side]); depth++; w *= 0.72; side = -side; break;
      case ']': [node, head, depth, w, path, side] = stack.pop(); break;
      case 'L': side = -side; organ(O.LEAF, side * (0.75 + rnd() * 0.35), sp.leaf.size * (0.85 + rnd() * 0.3)); break;
      case 'l': side = -side; organ(O.LEAF, side * (0.7 + rnd() * 0.4), sp.leaf.size * (0.55 + rnd() * 0.2)); break;
      case 'O': organ(O.LEAF, 0.9, sp.leaf.size * 0.8); organ(O.LEAF, -0.9, sp.leaf.size * 0.8); break;
      case 'T': organ(O.TRI, (rnd() - 0.5) * 0.4, sp.leaf.size * (0.85 + rnd() * 0.3)); break;
      case 'Q': for (let k = 0; k < 5; k++) organ(O.LEAF, (k - 2) * 0.62 + (rnd() - 0.5) * 0.2, sp.leaf.size * (0.75 + rnd() * 0.35)); break;
      case 'R': { const r = sp.rosette; for (let k = 0; k < r.n; k++) { const a = ((k / Math.max(1, r.n - 1)) * 2 - 1) * r.spread * D2R; organ(O.ROSETTE, a + (rnd() - 0.5) * 0.15, r.size * (0.75 + rnd() * 0.4)); } break; }
      case 'K': organ(O.FLOWER, 0, sp.flower.size * (0.9 + rnd() * 0.2)); break;
      case 'k': organ(O.SMALLFLOWER, 0, sp.flower.size * (0.68 + rnd() * 0.15)); break;
      case 'b': organ(sp.fruit ? O.FRUIT : O.BUD, sp.fruit ? 0 : 2.4 + rnd() * 0.5, sp.fruit ? sp.fruit.size * (0.85 + rnd() * 0.3) : sp.flower.size * 0.45); break;
      case 'N': organ(O.CLUMP, (rnd() - 0.5) * 0.6, sp.clump.size * (0.75 + rnd() * 0.5)); break;
      case 'n': organ(O.SPRAY, 0, sp.spray.size * (0.85 + rnd() * 0.3)); break;
      case 'y': side = -side; organ(O.PEA, side * (0.6 + rnd() * 0.5), sp.flower.size * (0.8 + rnd() * 0.4)); break;
      case 'W': organ(O.WHORL, 0, sp.flower.size); break;
      case 'z': side = -side; organ(O.TINY, side * (0.5 + rnd() * 0.9), sp.flower.size * (0.8 + rnd() * 0.4)); break;
      case 'C': organ(O.CUSHION, 0, 1); break;
    }
  }
  const n = np.length;
  const P = { sp, seed, n, parent: Int32Array.from(np), rel: Float32Array.from(nrel), len: Float32Array.from(nlen), w: Float32Array.from(nw),
    t0: new Float32Array(n), t1: new Float32Array(n), flex: new Float32Array(n), curl: new Float32Array(n), organs: og, bbox: null };
  // timing by path length (growth front travels from the root)
  let maxPath = 0.0001; for (let i = 0; i < n; i++) maxPath = Math.max(maxPath, npath[i] + nlen[i]);
  const stemFrac = sp.tree ? 0.8 : 0.66;
  for (let i = 0; i < n; i++) {
    P.t0[i] = (npath[i] / maxPath) * stemFrac; P.t1[i] = ((npath[i] + nlen[i]) / maxPath) * stemFrac + 0.015;
    P.flex[i] = (npath[i] + nlen[i]) / maxPath; P.curl[i] = (rnd() < 0.5 ? -1 : 1) * (0.25 + rnd() * 0.35);
  }
  for (const o of og) {
    const tn = o.node >= 0 ? P.t1[o.node] : 0.02;
    if (o.kind === O.FLOWER || o.kind === O.SMALLFLOWER) o.t0 = Math.max(tn + 0.02, 0.6 + rnd() * 0.08);
    else if (o.kind === O.ROSETTE) o.t0 = 0.02 + rnd() * 0.12;
    else if (o.kind === O.CUSHION) o.t0 = 0;
    else o.t0 = Math.min(0.9, tn + 0.02 + rnd() * 0.04);
    o.dur = o.kind === O.FLOWER || o.kind === O.SMALLFLOWER ? 0.3 : o.kind === O.CLUMP || o.kind === O.SPRAY ? 0.22 : 0.18;
  }
  // normalise so that the drawn height is 1
  pose(P, 1, 0, 0);
  let minY = 0;
  for (let i = 0; i < n; i++) minY = Math.min(minY, PY[i]);
  for (const o of og) { const y = o.node >= 0 ? PY[o.node] : 0; minY = Math.min(minY, y - o.size * (o.kind === O.ROSETTE ? 0.6 : o.kind === O.FLOWER ? 0.7 : 0.5)); }
  if (sp.cushion) minY = -0.95;
  const k = 1 / Math.max(0.3, -minY);
  for (let i = 0; i < n; i++) { P.len[i] *= k; P.w[i] *= k; }
  for (const o of og) o.size *= k;
  if (sp.cushion) P.cushionK = k;
  // bounding box at full growth (unit coords)
  pose(P, 1, 0, 0);
  let x0 = -0.05, x1 = 0.05, y0 = -0.05, y1 = 0.05;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, PX[i]); x1 = Math.max(x1, PX[i]); y0 = Math.min(y0, PY[i]); }
  for (const o of og) { const x = o.node >= 0 ? PX[o.node] : 0, y = o.node >= 0 ? PY[o.node] : 0, r = o.size * (o.kind === O.ROSETTE || o.kind === O.LEAF ? 1.05 : 0.8);
    x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); y0 = Math.min(y0, y - r); y1 = Math.max(y1, Math.min(0.12, y + r * 0.3)); }
  if (sp.cushion) { x0 = -1.15; x1 = 1.15; y0 = -0.95; y1 = 0.12; }
  P.bbox = [x0 - 0.04, y0 - 0.04, x1 + 0.04, y1 + 0.04];
  return P;
}

// ---------- posing (forward kinematics), scratch buffers reused every frame ----------
const MAXN = 4096;
const PX = new Float32Array(MAXN), PY = new Float32Array(MAXN), PA = new Float32Array(MAXN), PG = new Float32Array(MAXN), PW = new Float32Array(MAXN);
const QX = new Float32Array(MAXN), QY = new Float32Array(MAXN);
// p: growth 0..1 ; wind: radians of bend at tips ; gust: secondary flutter
export function pose(P, p, wind, flutter) {
  const n = Math.min(P.n, MAXN), stiff = P.sp.tree ? 0.35 : 1;
  for (let i = 0; i < n; i++) {
    const par = P.parent[i];
    const g = clamp((p - P.t0[i]) / Math.max(0.001, P.t1[i] - P.t0[i]), 0, 1);
    const ge = ease(g);
    const bx = par < 0 ? 0 : PX[par], by = par < 0 ? 0 : PY[par], ba = par < 0 ? 0 : PA[par];
    // young tips nod (curl) and straighten with maturity; wind bends more towards the tips
    const a = ba + P.rel[i] + P.curl[i] * (1 - ge) * (1 - ge) * 1.4 + (wind * P.flex[i] + flutter * P.flex[i] * P.flex[i]) * stiff * 0.22;
    const l = P.len[i] * ge;
    QX[i] = bx; QY[i] = by;
    PX[i] = bx + Math.sin(a) * l; PY[i] = by - Math.cos(a) * l; PA[i] = a; PG[i] = g; PW[i] = P.w[i] * (0.35 + 0.65 * ge);
  }
}

// ---------- drawing ----------
const INK = 'rgba(46,52,34,0.9)';
// draw a plant at growth p, in unit coordinates already transformed on ctx (scale = px per unit height)
export function drawPlant(ctx, P, p, scale, wind = 0, flutter = 0, time = 0) {
  const sp = P.sp;
  pose(P, p, wind, flutter);
  const px1 = 1 / scale; // one device pixel in unit space
  const ink = Math.max(0.42, Math.min(1.2, scale * 0.0065)) * px1;
  const detail = scale > 26;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const organs = P.organs;
  // 1. rosettes and back leaves
  for (let k = 0; k < organs.length; k++) { const o = organs[k]; if (o.kind === O.ROSETTE) drawOrgan(ctx, P, o, p, ink, detail, px1, time); }
  if (sp.cushion) drawCushion(ctx, P, p, ink, detail, time);
  // 2. stems: wash then ink on the shadow side
  const n = P.n;
  if (n) {
    ctx.strokeStyle = sp.stem; ctx.globalAlpha = 0.95;
    for (let i = 0; i < n; i++) {
      if (PG[i] <= 0) continue;
      ctx.lineWidth = Math.max(PW[i], px1 * 0.8);
      if (sp.stem2) ctx.strokeStyle = P.flex[i] < 0.45 && P.parent[i] >= -1 && P.w[i] > P.w[0] * 0.5 ? sp.stem2 : sp.stem;
      ctx.beginPath(); ctx.moveTo(QX[i], QY[i]); ctx.lineTo(PX[i], PY[i]); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (detail || sp.tree) {
      ctx.strokeStyle = INK; ctx.lineWidth = ink;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        if (PG[i] <= 0) continue;
        const a = PA[i], off = PW[i] * 0.42, ox = Math.cos(a) * off, oy = Math.sin(a) * off;
        ctx.moveTo(QX[i] + ox, QY[i] + oy); ctx.lineTo(PX[i] + ox, PY[i] + oy);
      }
      ctx.stroke();
    }
  }
  // 3. leaves, clumps, sprays (behind flowers)
  for (let k = 0; k < organs.length; k++) { const o = organs[k]; if (o.kind !== O.ROSETTE && o.kind !== O.FLOWER && o.kind !== O.SMALLFLOWER && o.kind !== O.FRUIT && o.kind !== O.PEA && o.kind !== O.TINY && o.kind !== O.WHORL) drawOrgan(ctx, P, o, p, ink, detail, px1, time); }
  // 4. flowers & fruit on top
  for (let k = 0; k < organs.length; k++) { const o = organs[k]; if (o.kind === O.FLOWER || o.kind === O.SMALLFLOWER || o.kind === O.FRUIT || o.kind === O.PEA || o.kind === O.TINY || o.kind === O.WHORL) drawOrgan(ctx, P, o, p, ink, detail, px1, time); }
}

function organFrame(P, o) {
  if (o.node < 0) return [0, 0, 0];
  return [PX[o.node], PY[o.node], PA[o.node]];
}

function drawOrgan(ctx, P, o, p, ink, detail, px1, time) {
  const g = clamp((p - o.t0) / o.dur, 0, 1);
  const sp = P.sp;
  if (g <= 0 && o.kind !== O.FLOWER && o.kind !== O.SMALLFLOWER) return;
  const [x, y, a] = organFrame(P, o);
  ctx.save();
  ctx.translate(x, y);
  switch (o.kind) {
    case O.LEAF: case O.ROSETTE: {
      const e = ease(g);
      const ang = (o.kind === O.ROSETTE ? o.rel : a + o.rel) ;
      // unfurl: leaves start folded along the stem and rotate out
      const unf = o.kind === O.ROSETTE ? ang * (0.25 + 0.75 * e) : a + o.rel * (0.2 + 0.8 * e);
      ctx.rotate(unf);
      drawLeaf(ctx, sp.leaf.shape, o.size * (0.15 + 0.85 * e), sp.leaf.c, ink, detail, o.seed, o.kind === O.ROSETTE);
      break;
    }
    case O.TRI: {
      const e = ease(g); ctx.rotate(a + o.rel);
      for (let k = -1; k <= 1; k++) { ctx.save(); ctx.rotate(k * 0.62 * e); drawLeaf(ctx, 'toothed2', o.size * (k ? 0.82 : 1) * (0.15 + 0.85 * e), sp.leaf.c, ink, detail, o.seed + k, false); ctx.restore(); }
      break;
    }
    case O.QLEAVES: break;
    case O.CLUMP: drawClump(ctx, sp.clump, o.size * (0.1 + 0.9 * ease(g)), o.seed, ink, detail, a * 0.3 + o.rel * 0.3); break;
    case O.SPRAY: { ctx.rotate(a * 0.08); drawSpray(ctx, sp.spray, o.size * (0.1 + 0.9 * ease(g)), o.seed, ink, detail); break; }
    case O.FLOWER: case O.SMALLFLOWER: {
      const sz = o.size;
      // bud phase (before t0): a small swelling bud on the tip
      const tn = o.node >= 0 ? PG[o.node] : 1;
      if (g <= 0) { if (tn > 0.6) { ctx.rotate(a); drawBud(ctx, sp, sz * 0.32 * (tn - 0.6) * 2.5, ink); } break; }
      ctx.rotate(a * 0.5);
      drawFlower(ctx, sp, sp.flower.type, sz, easeIO(g), ink, detail, o.seed, time, o.kind === O.SMALLFLOWER);
      break;
    }
    case O.BUD: { ctx.rotate(a + o.rel * ease(g)); drawBud(ctx, sp, o.size * ease(g), ink); break; }
    case O.FRUIT: { const e = ease(g); ctx.rotate(a); drawFruit(ctx, sp.fruit, o.size * e, ink, detail, o.seed); break; }
    case O.PEA: { const e = ease(g); ctx.rotate(a + o.rel); ctx.translate(0, -o.size * 0.3); drawPea(ctx, sp.flower, o.size * e, ink, detail); break; }
    case O.TINY: { const e = ease(g); ctx.rotate(a + o.rel); ctx.translate(0, -o.size * 0.9); drawStarlet(ctx, sp.flower, o.size * e, 5, ink, detail, o.seed); break; }
    case O.WHORL: { const e = ease(g); for (let k = -2; k <= 2; k++) { ctx.save(); ctx.rotate(a + k * 0.55); ctx.translate(0, -o.size * 0.7); ctx.rotate(-k * 0.2); drawStarlet(ctx, sp.flower, o.size * e * (k === 0 ? 1 : 0.85), 5, ink, detail, o.seed + k); ctx.restore(); } break; }
  }
  ctx.restore();
}

// --- leaves (unit: leaf length = s, pointing up along -y) ---
function leafPath(ctx, shape, s, seed) {
  const r = rng(seed);
  ctx.beginPath();
  switch (shape) {
    case 'lance': case 'woolly': case 'linear': {
      const wr = shape === 'linear' ? 0.07 : shape === 'woolly' ? 0.13 : 0.1;
      ctx.moveTo(0, 0); ctx.quadraticCurveTo(s * wr * 2.2, -s * 0.45, 0, -s); ctx.quadraticCurveTo(-s * wr * 2.2, -s * 0.45, 0, 0); break;
    }
    case 'strap': case 'sword': {
      const bend = shape === 'strap' ? (r() - 0.5) * 0.5 : (r() - 0.5) * 0.12, wr = shape === 'strap' ? 0.05 : 0.07;
      ctx.moveTo(-s * wr, 0); ctx.quadraticCurveTo(-s * wr + s * bend * 0.6, -s * 0.55, s * bend, -s); ctx.quadraticCurveTo(s * wr + s * bend * 0.6, -s * 0.55, s * wr, 0); break;
    }
    case 'oval': case 'pleat': {
      const wr = shape === 'pleat' ? 0.34 : 0.3;
      ctx.moveTo(0, 0); ctx.bezierCurveTo(s * wr * 1.4, -s * 0.15, s * wr * 1.2, -s * 0.85, 0, -s); ctx.bezierCurveTo(-s * wr * 1.2, -s * 0.85, -s * wr * 1.4, -s * 0.15, 0, 0); break;
    }
    case 'toothed': case 'toothed2': {
      const n = shape === 'toothed2' ? 7 : 6, wr = shape === 'toothed2' ? 0.3 : 0.16;
      ctx.moveTo(0, 0);
      for (let k = 1; k <= n; k++) { const t = k / (n + 0.5), wv = Math.sin(Math.PI * Math.pow(t, 0.8)) * s * wr; ctx.lineTo(wv * 1.12, -t * s + s * 0.03); ctx.lineTo(wv * 0.86, -t * s - s * 0.045); }
      ctx.lineTo(0, -s);
      for (let k = n; k >= 1; k--) { const t = k / (n + 0.5), wv = Math.sin(Math.PI * Math.pow(t, 0.8)) * s * wr; ctx.lineTo(-wv * 0.86, -t * s - s * 0.045); ctx.lineTo(-wv * 1.12, -t * s + s * 0.03); }
      ctx.closePath(); break;
    }
    case 'lobed': case 'spiny': case 'feather': {
      const n = shape === 'feather' ? 6 : shape === 'spiny' ? 6 : 4, wr = shape === 'feather' ? 0.22 : shape === 'spiny' ? 0.24 : 0.28;
      ctx.moveTo(0, 0);
      for (let k = 1; k <= n; k++) { const t = k / (n + 0.6), wv = Math.sin(Math.PI * (0.15 + t * 0.85)) * s * wr * (0.85 + r() * 0.3);
        const sp = shape === 'spiny' ? 1.25 : 1;
        ctx.quadraticCurveTo(wv * 0.35, -t * s + s * 0.06, wv * sp, -t * s - s * 0.02); ctx.quadraticCurveTo(wv * 0.4, -t * s - s * 0.02, s * 0.03, -t * s - s * 0.07); }
      ctx.lineTo(0, -s);
      for (let k = n; k >= 1; k--) { const t = k / (n + 0.6), wv = Math.sin(Math.PI * (0.15 + t * 0.85)) * s * wr * (0.85 + r() * 0.3);
        const sp = shape === 'spiny' ? 1.25 : 1;
        ctx.lineTo(-s * 0.03, -t * s - s * 0.07); ctx.quadraticCurveTo(-wv * 0.4, -t * s - s * 0.02, -wv * sp, -t * s - s * 0.02); ctx.quadraticCurveTo(-wv * 0.35, -t * s + s * 0.06, 0, -t * s + s * 0.1); }
      ctx.closePath(); break;
    }
  }
}
function drawLeaf(ctx, shape, s, c, ink, detail, seed, basal) {
  if (s <= 0) return;
  leafPath(ctx, shape, s, seed);
  ctx.fillStyle = c[0]; ctx.globalAlpha = 0.92; ctx.fill();
  if (detail) {
    // lit half (light from upper-left): clip to the left half and wash lighter
    ctx.save(); ctx.clip(); ctx.fillStyle = c[1]; ctx.globalAlpha = 0.55;
    ctx.fillRect(-s, -s * 1.1, s, s * 1.15); ctx.restore();
    ctx.globalAlpha = 1; ctx.strokeStyle = INK; ctx.lineWidth = ink; ctx.stroke();
    if (shape !== 'linear' && shape !== 'woolly') { ctx.globalAlpha = 0.55; ctx.lineWidth = ink * 0.8; ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(s * 0.02, -s * 0.5, 0, -s * 0.92); ctx.stroke();
      if (shape === 'pleat' || shape === 'oval' && s > 0) { ctx.beginPath(); for (const sd of [-1, 1]) { ctx.moveTo(0, -s * 0.12); ctx.quadraticCurveTo(sd * s * 0.22, -s * 0.4, sd * s * 0.05, -s * 0.85); } ctx.stroke(); } }
    if (shape === 'woolly') { ctx.globalAlpha = 0.7; ctx.fillStyle = '#f4f4ec'; ctx.beginPath(); ctx.ellipse(-s * 0.03, -s * 0.5, s * 0.05, s * 0.4, 0, 0, TAU); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
}

// --- trees ---
function drawClump(ctx, cl, s, seed, ink, detail, tilt) {
  if (s <= 0) return;
  const r = rng(seed), [mid, light, dark] = cl.c, sx = cl.sx * 0.5, sy = cl.sy * 0.5;
  // a foliage mass = 4-6 overlapping leafy puffs; wash slightly misregistered against the ink scallops
  const n = 3 + ((r() * 3) | 0), puffs = [];
  for (let k = 0; k < n; k++) { const a = r() * TAU, d = r() * 0.55; puffs.push([Math.cos(a) * d * s * sx, Math.sin(a) * d * s * sy, s * (0.32 + r() * 0.22)]); }
  ctx.save(); ctx.rotate(tilt * 0.3);
  ctx.fillStyle = dark; ctx.globalAlpha = 0.35;
  ctx.beginPath(); for (const [x, y, rr] of puffs) { ctx.moveTo(x + rr * 1.05 + s * 0.06, y + s * 0.08); ctx.ellipse(x + s * 0.06, y + s * 0.08, rr * 1.05 * sx * 2, rr * sy * 2, 0, 0, TAU); } ctx.fill();
  ctx.fillStyle = mid; ctx.globalAlpha = 0.72;
  ctx.beginPath(); for (const [x, y, rr] of puffs) { ctx.moveTo(x + rr * sx * 2, y); ctx.ellipse(x, y, rr * sx * 2, rr * sy * 2, 0, 0, TAU); } ctx.fill();
  ctx.fillStyle = light; ctx.globalAlpha = 0.62;
  ctx.beginPath(); for (const [x, y, rr] of puffs) { if (y > s * sy * 0.2) continue; const lx = x - rr * sx * 0.6, ly = y - rr * sy * 0.7; ctx.moveTo(lx + rr * sx * 0.9, ly); ctx.ellipse(lx, ly, rr * sx * 0.9, rr * sy * 0.7, 0, 0, TAU); } ctx.fill();
  if (detail) {
    // scalloped ink contour on the lower/right (shadow) side of each puff, offset from the wash
    ctx.globalAlpha = 0.5; ctx.strokeStyle = INK; ctx.lineWidth = ink;
    ctx.beginPath();
    for (const [x, y, rr] of puffs) {
      const ex = rr * sx * 2, ey = rr * sy * 2, a0 = -0.3 + r() * 0.4, a1 = 1.9 + r() * 0.5, steps = 4;
      for (let k = 0; k < steps; k++) {
        const t0 = a0 + ((a1 - a0) * k) / steps, t1 = a0 + ((a1 - a0) * (k + 1)) / steps, tm = (t0 + t1) / 2;
        const X0 = x + s * 0.03 + Math.cos(t0) * ex, Y0 = y + s * 0.02 + Math.sin(t0) * ey;
        if (!k) ctx.moveTo(X0, Y0);
        ctx.quadraticCurveTo(x + s * 0.03 + Math.cos(tm) * ex * 1.13, y + s * 0.02 + Math.sin(tm) * ey * 1.13, x + s * 0.03 + Math.cos(t1) * ex, y + s * 0.02 + Math.sin(t1) * ey);
      }
    }
    ctx.stroke();
    // a few leaf ticks
    ctx.globalAlpha = 0.45; ctx.beginPath();
    for (let k = 0; k < 6; k++) { const [x, y, rr] = puffs[k % n], a = r() * TAU, d = r() * rr; const X = x + Math.cos(a) * d * sx * 2, Y = y + Math.sin(a) * d * sy * 2; ctx.moveTo(X, Y); ctx.quadraticCurveTo(X + s * 0.04, Y - s * 0.05, X + s * 0.09, Y - s * 0.02); }
    ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.restore();
}
function drawSpray(ctx, sp, s, seed, ink, detail) {
  if (s <= 0) return;
  const r = rng(seed), [mid, light, dark] = sp.c, w = s * (0.5 + r() * 0.15);
  // a drooping tier of needles hanging below the branch: soft arch on top, ragged fringe below
  const shape = (dx, dy, k) => {
    ctx.beginPath(); ctx.moveTo(-w * k + dx, dy);
    ctx.quadraticCurveTo(dx, -s * 0.32 * k + dy, w * k + dx, s * 0.06 + dy);
    const n = 6;
    for (let i = n; i >= 0; i--) { const x = -w * k + (2 * w * k * i) / n + dx; ctx.lineTo(x + w * 0.08, s * (0.2 + 0.12 * Math.sin(i * 1.7 + seed)) * k + dy); ctx.lineTo(x, s * 0.08 + dy); }
    ctx.closePath();
  };
  shape(s * 0.05, s * 0.06, 1); ctx.fillStyle = dark; ctx.globalAlpha = 0.5; ctx.fill();
  shape(0, 0, 1); ctx.fillStyle = mid; ctx.globalAlpha = 0.85; ctx.fill();
  if (detail) { ctx.globalAlpha = 0.65; ctx.strokeStyle = INK; ctx.lineWidth = ink; ctx.stroke();
    ctx.globalAlpha = 0.5; ctx.beginPath(); for (let i = 0; i < 9; i++) { const x = -w * 0.85 + (1.7 * w * i) / 8; ctx.moveTo(x, -s * 0.02); ctx.lineTo(x + w * 0.05, s * 0.16); } ctx.stroke(); }
  ctx.fillStyle = light; ctx.globalAlpha = 0.55; ctx.beginPath(); ctx.ellipse(-w * 0.3, -s * 0.08, w * 0.35, s * 0.07, -0.15, 0, TAU); ctx.fill();
  ctx.globalAlpha = 1;
}

// --- flowers (unit: s ~ head diameter; local up = -y) ---
function petal(ctx, len, wid, tipPinch = 0.2) {
  ctx.beginPath(); ctx.moveTo(0, 0);
  ctx.bezierCurveTo(wid, -len * 0.25, wid * (1 - tipPinch), -len * 0.95, 0, -len);
  ctx.bezierCurveTo(-wid * (1 - tipPinch), -len * 0.95, -wid, -len * 0.25, 0, 0);
}
function washInk(ctx, fill, alpha, ink, detail) {
  ctx.fillStyle = fill; ctx.globalAlpha = alpha; ctx.fill();
  if (detail) { ctx.globalAlpha = 0.85; ctx.strokeStyle = INK; ctx.lineWidth = ink; ctx.stroke(); }
  ctx.globalAlpha = 1;
}
function drawBud(ctx, sp, s, ink) {
  if (s <= 0) return;
  ctx.beginPath(); ctx.ellipse(0, -s * 0.5, s * 0.36, s * 0.55, 0, 0, TAU);
  ctx.fillStyle = sp.flower && sp.flower.type === 'poppy' ? '#86a35a' : sp.flower ? sp.flower.c[0] : '#8aa35a'; ctx.globalAlpha = 0.9; ctx.fill();
  ctx.globalAlpha = 0.8; ctx.strokeStyle = INK; ctx.lineWidth = ink; ctx.stroke(); ctx.globalAlpha = 1;
}
function drawFruit(ctx, fr, s, ink, detail, seed) {
  if (s <= 0) return;
  if (fr.type === 'strawberry') {
    ctx.translate(0, s * 0.2); ctx.rotate(2.8);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(s * 0.55, -s * 0.1, s * 0.4, -s * 0.9, 0, -s); ctx.bezierCurveTo(-s * 0.4, -s * 0.9, -s * 0.55, -s * 0.1, 0, 0);
    washInk(ctx, fr.c[0], 0.95, ink, detail);
    ctx.fillStyle = fr.c[1]; ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.ellipse(-s * 0.12, -s * 0.45, s * 0.1, s * 0.22, 0, 0, TAU); ctx.fill();
    if (detail) { ctx.fillStyle = '#f7e08a'; ctx.globalAlpha = 0.9; const r = rng(seed); for (let k = 0; k < 7; k++) { ctx.beginPath(); ctx.arc((r() - 0.5) * s * 0.5, -s * (0.2 + r() * 0.6), s * 0.035, 0, TAU); ctx.fill(); } }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#5f9a48'; for (let k = -2; k <= 2; k++) { ctx.save(); ctx.rotate(k * 0.6); petal(ctx, s * 0.32, s * 0.08); ctx.fill(); ctx.restore(); }
  } else {
    for (const [dx, dy, rr] of [[0, -0.1, 1], [0.6, 0.35, 0.8]]) { ctx.beginPath(); ctx.arc(dx * s, dy * s, s * 0.45 * rr, 0, TAU); washInk(ctx, fr.c[0], 0.95, ink, detail);
      ctx.fillStyle = fr.c[1]; ctx.globalAlpha = 0.55; ctx.beginPath(); ctx.arc(dx * s - s * 0.12, dy * s - s * 0.14, s * 0.15 * rr, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; }
  }
}
function drawPea(ctx, fl, s, ink, detail) {
  if (s <= 0) return;
  ctx.beginPath(); ctx.ellipse(0, -s * 0.3, s * 0.42, s * 0.36, 0, 0, TAU); washInk(ctx, fl.c[0], 0.95, ink, detail);
  ctx.beginPath(); ctx.ellipse(s * 0.12, -s * 0.05, s * 0.22, s * 0.14, 0.4, 0, TAU); ctx.fillStyle = fl.c[2]; ctx.globalAlpha = 0.7; ctx.fill();
  ctx.beginPath(); ctx.ellipse(-s * 0.12, -s * 0.38, s * 0.14, s * 0.12, 0, 0, TAU); ctx.fillStyle = fl.c[1]; ctx.globalAlpha = 0.8; ctx.fill(); ctx.globalAlpha = 1;
}
function drawStarlet(ctx, fl, s, n, ink, detail, seed) {
  if (s <= 0) return;
  const r = rng(seed), rot = r() * TAU;
  ctx.save(); ctx.scale(1, 0.85); ctx.rotate(rot);
  for (let k = 0; k < n; k++) { ctx.save(); ctx.rotate((k / n) * TAU); petal(ctx, s * 0.55, s * 0.2, 0.1); ctx.fillStyle = fl.c[0]; ctx.globalAlpha = 0.95; ctx.fill(); if (detail && s > 0) { ctx.globalAlpha = 0.6; ctx.strokeStyle = INK; ctx.lineWidth = ink * 0.8; ctx.stroke(); } ctx.restore(); }
  ctx.globalAlpha = 1; ctx.fillStyle = fl.c[2]; ctx.beginPath(); ctx.arc(0, 0, s * 0.12, 0, TAU); ctx.fill();
  ctx.restore();
}
function rays(ctx, n, len, wid, c0, c1, open, tilt, ink, detail, seed, ragged = 0) {
  const r = rng(seed);
  ctx.save(); ctx.scale(1, tilt);
  for (let k = 0; k < n; k++) {
    const t = (k / n) * TAU + r() * 0.08;
    ctx.save(); ctx.rotate(t);
    const l = len * (0.88 + r() * 0.24) * (0.25 + 0.75 * open);
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.bezierCurveTo(wid, -l * 0.3, wid * 0.9, -l * 0.9, ragged ? wid * 0.4 : 0, -l);
    if (ragged) { ctx.lineTo(0, -l * 0.94); ctx.lineTo(-wid * 0.4, -l); }
    ctx.bezierCurveTo(-wid * 0.9, -l * 0.9, -wid, -l * 0.3, 0, 0);
    // back rays darker (shadowed), front rays lit
    ctx.fillStyle = Math.sin(t) > 0.2 ? c1 : c0; ctx.globalAlpha = 0.96; ctx.fill();
    if (detail) { ctx.globalAlpha = 0.65; ctx.strokeStyle = INK; ctx.lineWidth = ink / Math.max(0.5, tilt) * 0.75; ctx.stroke(); }
    ctx.restore();
  }
  ctx.restore(); ctx.globalAlpha = 1;
}
function disc(ctx, rad, c0, c1, tilt, ink, detail, seed) {
  ctx.beginPath(); ctx.ellipse(0, 0, rad, rad * tilt * 1.15, 0, 0, TAU);
  ctx.fillStyle = c0; ctx.fill();
  ctx.fillStyle = c1; ctx.globalAlpha = 0.8; ctx.beginPath(); ctx.ellipse(rad * 0.2, rad * 0.2 * tilt, rad * 0.65, rad * 0.55 * tilt, 0, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
  if (detail) {
    ctx.strokeStyle = INK; ctx.lineWidth = ink; ctx.beginPath(); ctx.ellipse(0, 0, rad, rad * tilt * 1.15, 0, 0, TAU); ctx.stroke();
    const r = rng(seed); ctx.fillStyle = 'rgba(120,70,10,0.55)';
    for (let k = 0; k < 9; k++) { const a = r() * TAU, d = Math.sqrt(r()) * rad * 0.8; ctx.beginPath(); ctx.arc(Math.cos(a) * d, Math.sin(a) * d * tilt, rad * 0.07, 0, TAU); ctx.fill(); }
  }
}

function drawFlower(ctx, sp, type, s, open, ink, detail, seed, time, small) {
  const c = sp.flower.c;
  switch (type) {
    case 'daisy': case 'arnica': {
      ctx.translate(0, -s * 0.05);
      const tilt = 0.5;
      rays(ctx, sp.flower.rays, s * 0.5, s * 0.075, c[0], c[1], open, tilt, ink, detail, seed, type === 'arnica' ? 1 : 0);
      disc(ctx, s * 0.15 * (0.6 + 0.4 * open), c[2], c[3], tilt * 1.2, ink, detail, seed);
      break;
    }
    case 'poppy': {
      // four broad crinkled petals opening from a cup
      ctx.translate(0, -s * 0.05);
      const sp2 = 0.15 + 0.85 * open;
      const pet = (ang, sc, col) => { ctx.save(); ctx.rotate(ang * sp2); ctx.beginPath(); const l = s * 0.55 * sc, w = s * 0.42 * sc;
        ctx.moveTo(0, 0); ctx.bezierCurveTo(w * 1.1, -l * 0.1, w * 1.05, -l * 1.0, w * 0.15, -l * 1.02); ctx.quadraticCurveTo(0, -l * 0.94, -w * 0.15, -l * 1.02);
        ctx.bezierCurveTo(-w * 1.05, -l * 1.0, -w * 1.1, -l * 0.1, 0, 0); washInk(ctx, col, 0.93, ink, detail);
        ctx.beginPath(); ctx.ellipse(0, -l * 0.18, w * 0.28, l * 0.16, 0, 0, TAU); ctx.fillStyle = c[2]; ctx.globalAlpha = 0.85 * open; ctx.fill(); ctx.globalAlpha = 1; ctx.restore(); };
      pet(-0.9, 0.95, c[0]); pet(0.9, 0.95, c[0]); pet(0, 1.0, c[1]);
      ctx.save(); ctx.scale(1, 0.6); pet(Math.PI * 0.94, 0.85 * open, c[0]); ctx.restore();
      ctx.beginPath(); ctx.arc(0, -s * 0.04, s * 0.09, 0, TAU); ctx.fillStyle = '#5b6a3a'; ctx.fill();
      if (detail) { ctx.strokeStyle = '#1e1a22'; ctx.lineWidth = ink; ctx.beginPath(); for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU; ctx.moveTo(0, -s * 0.04); ctx.lineTo(Math.cos(a) * s * 0.15, -s * 0.04 + Math.sin(a) * s * 0.1); } ctx.stroke(); }
      break;
    }
    case 'cornflower': {
      const n = 9, r = rng(seed);
      ctx.translate(0, -s * 0.08);
      ctx.beginPath(); ctx.ellipse(0, s * 0.08, s * 0.14, s * 0.18, 0, 0, TAU); ctx.fillStyle = '#9fb08a'; ctx.fill();
      for (let k = 0; k < n; k++) {
        const a = -Math.PI / 2 + ((k / (n - 1)) - 0.5) * 2.6 * (0.3 + 0.7 * open);
        ctx.save(); ctx.rotate(a + Math.PI / 2); const l = s * (0.42 + r() * 0.08) * (0.4 + 0.6 * open), w = s * 0.13;
        ctx.beginPath(); ctx.moveTo(-w * 0.2, 0); ctx.lineTo(-w, -l * 0.85); ctx.lineTo(-w * 0.5, -l); ctx.lineTo(-w * 0.15, -l * 0.86); ctx.lineTo(w * 0.2, -l * 1.02); ctx.lineTo(w * 0.5, -l * 0.86); ctx.lineTo(w, -l * 0.98); ctx.lineTo(w * 0.2, 0); ctx.closePath();
        washInk(ctx, k % 2 ? c[0] : c[1], 0.95, ink, detail); ctx.restore();
      }
      ctx.beginPath(); ctx.arc(0, -s * 0.02, s * 0.08 * open, 0, TAU); ctx.fillStyle = c[2]; ctx.fill();
      break;
    }
    case 'trumpet': {
      // stemless gentian: a deep-blue bell, five pointed lobes flaring open
      const h = s * 0.95, wTop = s * (0.22 + 0.2 * open);
      ctx.beginPath(); ctx.moveTo(-s * 0.1, 0);
      ctx.bezierCurveTo(-s * 0.16, -h * 0.4, -wTop * 0.7, -h * 0.75, -wTop, -h);
      ctx.lineTo(-wTop * 0.55, -h * 0.9); ctx.lineTo(-wTop * 0.25, -h * 1.04); ctx.lineTo(0, -h * 0.92); ctx.lineTo(wTop * 0.25, -h * 1.04); ctx.lineTo(wTop * 0.55, -h * 0.9); ctx.lineTo(wTop, -h);
      ctx.bezierCurveTo(wTop * 0.7, -h * 0.75, s * 0.16, -h * 0.4, s * 0.1, 0); ctx.closePath();
      washInk(ctx, c[0], 0.96, ink, detail);
      ctx.save(); ctx.beginPath(); ctx.moveTo(-s * 0.1, 0); ctx.bezierCurveTo(-s * 0.16, -h * 0.4, -wTop * 0.7, -h * 0.75, -wTop, -h); ctx.lineTo(-wTop * 0.2, -h * 0.9); ctx.lineTo(-s * 0.02, 0); ctx.closePath(); ctx.fillStyle = c[1]; ctx.globalAlpha = 0.6; ctx.fill(); ctx.restore();
      ctx.beginPath(); ctx.ellipse(0, -h * 0.97, wTop * 0.8, wTop * 0.22 * open + 0.001, 0, 0, TAU); ctx.fillStyle = c[2]; ctx.globalAlpha = 0.8; ctx.fill(); ctx.globalAlpha = 1;
      if (detail) { ctx.strokeStyle = 'rgba(20,30,90,0.6)'; ctx.lineWidth = ink * 0.8; ctx.beginPath(); for (const k of [-0.5, 0, 0.5]) { ctx.moveTo(k * s * 0.08, -h * 0.1); ctx.lineTo(k * wTop * 0.9, -h * 0.9); } ctx.stroke(); }
      ctx.beginPath(); ctx.ellipse(0, -h * 0.05, s * 0.12, s * 0.16, 0, 0, TAU); ctx.fillStyle = c[3]; ctx.globalAlpha = 0.9; ctx.fill(); ctx.globalAlpha = 1;
      break;
    }
    case 'pulsatilla': {
      const sp2 = 0.25 + 0.75 * open;
      ctx.translate(0, -s * 0.05);
      for (const [ang, col, sc] of [[-0.7, c[2], 0.95], [0.7, c[2], 0.95], [-0.3, c[1], 1], [0.3, c[0], 1], [0, c[0], 1.02]]) {
        ctx.save(); ctx.rotate(ang * sp2); petal(ctx, s * 0.55 * sc, s * 0.2, 0.3); washInk(ctx, col, 0.92, ink, detail); ctx.restore();
      }
      ctx.beginPath(); ctx.arc(0, -s * 0.3, s * 0.1 * open, 0, TAU); ctx.fillStyle = c[3]; ctx.fill();
      if (detail) { ctx.strokeStyle = 'rgba(160,150,140,0.6)'; ctx.lineWidth = ink * 0.7; ctx.beginPath(); for (let k = 0; k < 8; k++) { ctx.moveTo(-s * 0.08 + k * s * 0.02, s * 0.02); ctx.lineTo(-s * 0.12 + k * s * 0.03, s * 0.1); } ctx.stroke(); }
      break;
    }
    case 'carlina': {
      const tilt = 0.42;
      ctx.translate(0, -s * 0.06);
      rays(ctx, 26, s * 0.5, s * 0.04, c[0], c[1], open, tilt, ink, detail, seed);
      disc(ctx, s * 0.22 * (0.6 + 0.4 * open), c[2], c[3], tilt * 1.25, ink, detail, seed);
      break;
    }
    case 'edelweiss': {
      const tilt = 0.6, r = rng(seed);
      ctx.translate(0, -s * 0.04);
      ctx.save(); ctx.scale(1, tilt);
      const n = 8;
      for (let k = 0; k < n; k++) { ctx.save(); ctx.rotate((k / n) * TAU + r() * 0.2); const l = s * (0.4 + r() * 0.16) * (0.3 + 0.7 * open);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(s * 0.12, -l * 0.3, s * 0.08, -l * 0.9, 0, -l); ctx.bezierCurveTo(-s * 0.08, -l * 0.9, -s * 0.12, -l * 0.3, 0, 0);
        ctx.fillStyle = k % 2 ? c[1] : c[0]; ctx.globalAlpha = 0.97; ctx.fill(); if (detail) { ctx.globalAlpha = 0.5; ctx.strokeStyle = '#6f7466'; ctx.lineWidth = ink / tilt; ctx.stroke(); } ctx.restore(); }
      ctx.restore(); ctx.globalAlpha = 1;
      for (let k = 0; k < 5; k++) { const a = (k / 5) * TAU; ctx.beginPath(); ctx.arc(Math.cos(a) * s * 0.07, Math.sin(a) * s * 0.05, s * 0.055, 0, TAU); ctx.fillStyle = c[2]; ctx.fill(); if (detail) { ctx.strokeStyle = INK; ctx.lineWidth = ink * 0.6; ctx.stroke(); } }
      break;
    }
    case 'narcissus': {
      const tilt = 0.75;
      ctx.translate(0, -s * 0.02);
      ctx.save(); ctx.scale(1, tilt);
      for (let k = 0; k < 6; k++) { ctx.save(); ctx.rotate((k / 6) * TAU + 0.26); petal(ctx, s * 0.5 * (0.3 + 0.7 * open), s * 0.22, 0.25); ctx.fillStyle = k % 3 === 1 ? c[1] : c[0]; ctx.globalAlpha = 0.97; ctx.fill(); if (detail) { ctx.globalAlpha = 0.55; ctx.strokeStyle = INK; ctx.lineWidth = ink / tilt * 0.8; ctx.stroke(); } ctx.restore(); }
      ctx.restore(); ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.ellipse(0, 0, s * 0.1, s * 0.08, 0, 0, TAU); ctx.fillStyle = c[2]; ctx.fill(); ctx.lineWidth = Math.max(ink, s * 0.025); ctx.strokeStyle = c[3]; ctx.stroke();
      break;
    }
    case 'fragaria': {
      ctx.save(); ctx.scale(1, 0.8);
      for (let k = 0; k < 5; k++) { ctx.save(); ctx.rotate((k / 5) * TAU); ctx.beginPath(); ctx.arc(0, -s * 0.24 * (0.4 + 0.6 * open), s * 0.17, 0, TAU); washInk(ctx, k % 2 ? c[1] : c[0], 0.97, ink, detail); ctx.restore(); }
      ctx.restore(); ctx.beginPath(); ctx.arc(0, 0, s * 0.1, 0, TAU); ctx.fillStyle = c[2]; ctx.fill();
      break;
    }
    case 'rhodo': {
      const n = small ? 4 : 7, r = rng(seed);
      for (let k = 0; k < n; k++) {
        const a = ((k / (n - 1)) - 0.5) * 2.2 * (0.35 + 0.65 * open);
        ctx.save(); ctx.rotate(a); ctx.translate(0, -s * 0.18);
        const l = s * (0.42 + r() * 0.08), w = s * 0.16 * (0.5 + 0.5 * open);
        ctx.beginPath(); ctx.moveTo(-w * 0.25, 0); ctx.quadraticCurveTo(-w * 0.3, -l * 0.6, -w, -l); ctx.quadraticCurveTo(0, -l * 1.12, w, -l); ctx.quadraticCurveTo(w * 0.3, -l * 0.6, w * 0.25, 0); ctx.closePath();
        washInk(ctx, k % 2 ? c[0] : c[1], 0.95, ink, detail);
        ctx.beginPath(); ctx.ellipse(0, -l * 0.98, w * 0.7, w * 0.22, 0, 0, TAU); ctx.fillStyle = c[2]; ctx.globalAlpha = 0.5; ctx.fill(); ctx.globalAlpha = 1;
        ctx.restore();
      }
      break;
    }
    case 'iris': {
      const sp2 = 0.2 + 0.8 * open;
      ctx.translate(0, -s * 0.1);
      // three falls drooping outward, three standards upright
      for (const ang of [-1.9, 1.9, Math.PI]) { ctx.save(); ctx.rotate(ang * sp2 + (ang === Math.PI ? 0 : 0)); ctx.scale(1, ang === Math.PI ? 0.55 : 1); petal(ctx, s * 0.55, s * 0.24, 0.1); washInk(ctx, c[0], 0.95, ink, detail);
        if (detail) { ctx.strokeStyle = c[2]; ctx.lineWidth = ink * 0.9; ctx.globalAlpha = 0.8; ctx.beginPath(); for (const k of [-0.06, 0, 0.06]) { ctx.moveTo(0, -s * 0.06); ctx.lineTo(k * s, -s * 0.3); } ctx.stroke(); ctx.globalAlpha = 1; } ctx.restore(); }
      for (const ang of [-0.35, 0.35, 0]) { ctx.save(); ctx.rotate(ang * sp2); petal(ctx, s * 0.42 * (ang ? 0.9 : 1), s * 0.11, 0.3); washInk(ctx, c[1], 0.95, ink, detail); ctx.restore(); }
      break;
    }
    case 'star': case 'tiny': case 'pea': case 'pink': drawStarlet(ctx, sp.flower, s, 5, ink, detail, seed); break;
  }
}

function drawCushion(ctx, P, p, ink, detail, time) {
  const sp = P.sp, cu = sp.cushion, g = ease(clamp(p / 0.6, 0, 1));
  const w = 1.0 * g, h = 0.62 * g;
  if (w <= 0) return;
  const r0 = rng(P.seed + 1), nb = 7, bumps = [];
  for (let k = 0; k <= nb; k++) bumps.push(0.82 + r0() * 0.3);
  // a lumpy moss cushion: bumps along a low dome
  const outline = () => {
    ctx.beginPath(); ctx.moveTo(-w, 0);
    for (let k = 0; k < nb; k++) {
      const t0 = Math.PI - (k / nb) * Math.PI, t1 = Math.PI - ((k + 1) / nb) * Math.PI, tm = (t0 + t1) / 2, bm = bumps[k] * 1.18;
      ctx.quadraticCurveTo(Math.cos(tm) * w * 1.04, -Math.sin(tm) * h * bm, Math.cos(t1) * w, -Math.sin(t1) * h * bumps[k + 1] * 0.92);
    }
    ctx.quadraticCurveTo(w * 0.5, w * 0.06, 0, w * 0.05); ctx.quadraticCurveTo(-w * 0.5, w * 0.06, -w, 0);
  };
  outline(); ctx.fillStyle = cu.c[0]; ctx.globalAlpha = 0.9; ctx.fill();
  ctx.save(); ctx.clip();
  ctx.fillStyle = cu.c[1]; ctx.globalAlpha = 0.65; ctx.beginPath(); ctx.ellipse(-w * 0.3, -h * 0.7, w * 0.6, h * 0.45, -0.25, 0, TAU); ctx.fill();
  ctx.fillStyle = cu.c[2]; ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.ellipse(w * 0.35, h * 0.05, w * 0.8, h * 0.35, 0, 0, TAU); ctx.fill();
  ctx.restore(); ctx.globalAlpha = 1;
  if (detail) {
    ctx.strokeStyle = INK; ctx.lineWidth = ink; outline(); ctx.globalAlpha = 0.8; ctx.stroke();
    const r = rng(P.seed + 3); ctx.strokeStyle = cu.c[2]; ctx.globalAlpha = 0.55; ctx.lineWidth = ink * 0.8; ctx.beginPath();
    for (let i = 0; i < 46; i++) { const x = (r() * 2 - 1) * w * 0.88, yy = -r() * h * 0.85 * Math.sqrt(Math.max(0, 1 - (x / w) ** 2)); ctx.moveTo(x - 0.02, yy + 0.015); ctx.lineTo(x, yy - 0.02); ctx.lineTo(x + 0.02, yy + 0.015); }
    ctx.stroke(); ctx.globalAlpha = 1;
  }
  const fg = clamp((p - 0.5) / 0.45, 0, 1);
  if (fg > 0) {
    const r = rng(P.seed + 7), n = 16;
    for (let i = 0; i < n; i++) {
      const x = (r() * 2 - 1) * w * 0.8, ymax = h * 0.95 * Math.sqrt(Math.max(0, 1 - (x / w) ** 2)), yy = -(0.35 + r() * 0.65) * ymax;
      const t = clamp(fg * 1.6 - r() * 0.6, 0, 1);
      if (t <= 0) continue;
      ctx.save(); ctx.translate(x, yy); drawStarlet(ctx, sp.flower, 0.22 * ease(t), 5, ink, detail, P.seed + i); ctx.restore();
    }
  }
}

// flower anchor points in unit coords at full growth (for insects and labels)
export function flowerPoints(P) {
  pose(P, 1, 0, 0);
  const out = [];
  for (const o of P.organs) if (o.kind === O.FLOWER || o.kind === O.SMALLFLOWER || o.kind === O.CUSHION) out.push(o.node >= 0 ? [PX[o.node], PY[o.node] - o.size * 0.25] : [0, -0.7]);
  if (!out.length && P.sp.tree) out.push([0, -0.8]);
  return out;
}

// ---------- habitat → species ----------
// cls: 1 water 2 field 3 meadow 4 forest 5 heath 6 rock 7 snow 8 urban ; elev m ; rd = distance to river (world units)
export function chooseSpecies(cls, elev, rd, r) {
  let w;
  if (cls === 0) return null;
  if (cls === 1) w = { lliri: 1 };
  else if (rd < 2.2 && elev < 1450) w = { pollancre: 0.42, lliri: 0.22, freixe: 0.14, margarida: 0.12, narcis: 0.1 };
  else if (elev < 1350) w = {
    2: { rosella: 0.45, blauet: 0.32, margarida: 0.18, carlina: 0.05 },
    3: { margarida: 0.3, rosella: 0.16, narcis: 0.12, blauet: 0.1, maduixera: 0.1, freixe: 0.12, arnica: 0.05, lliri: 0.05 },
    4: { piroig: 0.5, maduixera: 0.22, freixe: 0.14, nabiu: 0.14 },
    5: { balec: 0.45, carlina: 0.22, margarida: 0.33 },
    6: { corona: 0.5, carlina: 0.3, balec: 0.2 }, 7: { silene: 1 },
    8: { rosella: 0.35, margarida: 0.35, maduixera: 0.12, freixe: 0.18 },
  }[cls];
  else if (elev < 1800) w = {
    4: { piroig: 0.42, avet: 0.3, maduixera: 0.12, nabiu: 0.16 },
    5: { balec: 0.42, carlina: 0.18, gengroga: 0.18, arnica: 0.22 },
    6: { corona: 0.55, balec: 0.25, flordeneu: 0.2 }, 7: { silene: 1 },
  }[cls] || { narcis: 0.2, arnica: 0.22, margarida: 0.18, gengroga: 0.15, balec: 0.13, carlina: 0.12 };
  else if (elev < 2300) w = {
    4: { pinegre: 0.55, avet: 0.12, nabiu: 0.2, neret: 0.13 },
    6: { corona: 0.3, flordeneu: 0.3, silene: 0.2, genblava: 0.2 }, 7: { silene: 0.6, flordeneu: 0.4 },
  }[cls] || { neret: 0.3, genblava: 0.15, pulsatilla: 0.16, arnica: 0.12, nabiu: 0.1, carlina: 0.08, gengroga: 0.09 };
  else w = { 4: { pinegre: 0.6, neret: 0.2, genblava: 0.2 }, 5: { genblava: 0.3, pulsatilla: 0.25, silene: 0.2, flordeneu: 0.25 } }[cls]
    || { flordeneu: 0.32, silene: 0.32, corona: 0.12, genblava: 0.24 };
  let tot = 0; for (const k in w) tot += w[k];
  let u = r() * tot;
  for (const k in w) { u -= w[k]; if (u <= 0) return SP[k]; }
  return SP[Object.keys(w)[0]];
}
