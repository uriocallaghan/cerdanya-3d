// «Blocs» — the world: loads the baked grid, decides what stands on every column
// and meshes everything (terrain blocks + voxel props) into one chunked vertex buffer.
//
// Vertex layout (12 bytes): i16 x,y,z (1/32 of a block) · u8 normal · u8 material · u8 r,g,b · u8 ao
// normals: 0 top, 1 east(+x), 2 west(-x), 3 south(+z), 4 north(-z)

export const C = { OUT: 0, MEADOW: 1, FIELD: 2, FOREST: 3, ALPINE: 4, ROCK: 5, SNOW: 6, WATER: 7, RIVER: 8, VILLAGE: 9 };
export const MAT = { FLAT: 0, GRASS: 1, FIELD_X: 2, FIELD_Z: 3, WATER: 4, ROCK: 5, SNOW: 6, PROP: 7, EARTH: 8, PAVE: 9, LEAF: 10, STRATA: 11 };
export const CHUNK = 32;

// direction TO the sun: from the south-east, fairly high. tan(elevation) = rise per horizontal unit.
export const SUN = { x: 0.5, z: 0.866, rise: 0.8 };

const hash = (a, b, k = 0) => { let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(k, 1274126177)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ---- painter's palette
const P = {
  meadowSun: hex('#bfdc6c'), meadow: hex('#93cb5c'), meadowCool: hex('#6fb85a'),
  fields: ['#b4d968', '#8cc85a', '#ecd56e', '#f4e59c', '#a2d060', '#e2c964', '#74b95a', '#c9dd7a', '#f0dc86', '#9ccf62'].map(hex),
  forestFloor: hex('#3f8356'), fir: hex('#2b6b4e'), firDeep: hex('#1f5546'), firTip: hex('#5fa25e'),
  alpine: hex('#c0d274'), alpineHigh: hex('#d2d990'),
  rock: hex('#b3adca'), rockWarm: hex('#c7bfd0'), snow: hex('#ffffff'), snowCool: hex('#eaf0fb'),
  water: hex('#4aa3e6'), river: hex('#63b8ee'), pave: hex('#e9dfba'),
  earth: hex('#a8744a'), earthDeep: hex('#8c5e44'), strata: ['#9690b4', '#a59fbe', '#8a84aa', '#b0a6b8', '#7e799f'].map(hex), under: hex('#6f6990'),
  walls: ['#fff4d6', '#f6ead0', '#fbe6c0', '#efe3cf', '#ffffff'].map(hex), roofs: ['#c8553a', '#b9492f', '#d2643f', '#a8452f', '#7d7a92'].map(hex),
  stone: hex('#e4d9c4'), spire: hex('#6c6a8a'),
  trunk: hex('#8a5a3a'), leaf: ['#6fb650', '#84c456', '#5aa64e'].map(hex), blossom: ['#f2a6c0', '#f7c0b4', '#bfe070'].map(hex),
  hay: hex('#f0cc5a'), hayTop: hex('#f8dc78'), sheep: hex('#fffaf0'), sheepHead: hex('#4b4458'), cow: hex('#9c643a'), cowPale: hex('#f3e6cf'),
  shadow: [0.60, 0.69, 0.93],
};

class Mesh {
  constructor(cap = 1 << 18) { this.cap = cap; this.n = 0; this.buf = new ArrayBuffer(cap * 12); this.i16 = new Int16Array(this.buf); this.u8 = new Uint8Array(this.buf); this.ix = []; this.ni = [0, 0, 0, 0, 0]; for (let d = 0; d < 5; d++) this.ix.push(new Uint32Array(1 << 16)); }
  room(k) { if (this.n + k <= this.cap) return; this.cap *= 2; const b = new ArrayBuffer(this.cap * 12); new Uint8Array(b).set(this.u8.subarray(0, this.n * 12)); this.buf = b; this.i16 = new Int16Array(b); this.u8 = new Uint8Array(b); }
  v(x, y, z, nm, mat, r, g, b, ao) { const o = this.n * 12, h = o >> 1, i16 = this.i16, u8 = this.u8; i16[h] = Math.round(x * 32); i16[h + 1] = Math.round(y * 32); i16[h + 2] = Math.round(z * 32); u8[o + 6] = nm; u8[o + 7] = mat; u8[o + 8] = r < 0 ? 0 : r > 255 ? 255 : r; u8[o + 9] = g < 0 ? 0 : g > 255 ? 255 : g; u8[o + 10] = b < 0 ? 0 : b > 255 ? 255 : b; u8[o + 11] = ao; this.n++; }
  // call after pushing 4 vertices (ccw) of a face looking towards direction d;
  // flip = split along the other diagonal (AO-correct interpolation)
  quad(flip, d) { let ix = this.ix[d]; const k = this.ni[d]; if (k + 6 > ix.length) { const g = new Uint32Array(ix.length * 2); g.set(ix); ix = this.ix[d] = g; } const a = this.n - 4; if (flip) { ix[k] = a + 1; ix[k + 1] = a + 2; ix[k + 2] = a + 3; ix[k + 3] = a + 1; ix[k + 4] = a + 3; ix[k + 5] = a; } else { ix[k] = a; ix[k + 1] = a + 1; ix[k + 2] = a + 2; ix[k + 3] = a; ix[k + 4] = a + 2; ix[k + 5] = a + 3; } this.ni[d] = k + 6; }
  // a prop box: 5 faces (no bottom), soft grounding gradient via ao (lo at the base, hi at the top)
  box(x0, y0, z0, x1, y1, z1, c, mat = MAT.PROP, lo = 150, hi = 255) {
    this.room(20);
    const r = c[0], g = c[1], b = c[2];
    this.v(x0, y1, z1, 0, mat, r, g, b, hi); this.v(x1, y1, z1, 0, mat, r, g, b, hi); this.v(x1, y1, z0, 0, mat, r, g, b, hi); this.v(x0, y1, z0, 0, mat, r, g, b, hi); this.quad(false, 0);
    this.v(x1, y0, z1, 1, mat, r, g, b, lo); this.v(x1, y0, z0, 1, mat, r, g, b, lo); this.v(x1, y1, z0, 1, mat, r, g, b, hi); this.v(x1, y1, z1, 1, mat, r, g, b, hi); this.quad(false, 1);
    this.v(x0, y0, z0, 2, mat, r, g, b, lo); this.v(x0, y0, z1, 2, mat, r, g, b, lo); this.v(x0, y1, z1, 2, mat, r, g, b, hi); this.v(x0, y1, z0, 2, mat, r, g, b, hi); this.quad(false, 2);
    this.v(x0, y0, z1, 3, mat, r, g, b, lo); this.v(x1, y0, z1, 3, mat, r, g, b, lo); this.v(x1, y1, z1, 3, mat, r, g, b, hi); this.v(x0, y1, z1, 3, mat, r, g, b, hi); this.quad(false, 3);
    this.v(x1, y0, z0, 4, mat, r, g, b, lo); this.v(x0, y0, z0, 4, mat, r, g, b, lo); this.v(x0, y1, z0, 4, mat, r, g, b, hi); this.v(x1, y1, z0, 4, mat, r, g, b, hi); this.quad(false, 4);
  }
}

export async function loadWorld(base, opts = {}) {
  const [bin, meta] = await Promise.all([fetch(base + 'world.bin').then((r) => r.arrayBuffer()), fetch(base + 'places.json').then((r) => r.json())]);
  const head = new Uint16Array(bin, 0, 4), W = head[2], D = head[3], N = W * D;
  const elev = new Uint16Array(bin, 8, N), cover = new Uint8Array(bin.slice(8 + N * 2, 8 + N * 3)), tone = new Uint8Array(bin, 8 + N * 3, N);
  const BH = opts.bh ?? 1;                                   // block height in world units (a column is 1×1)
  const MPL = opts.mpl ?? meta.cellMetres * BH / (opts.exag ?? 3); // metres of real relief per block
  const BASE = 900;
  const top = new Int16Array(N), bot = new Int16Array(N);
  const inside = (c) => elev[c] > 0;
  let maxTop = 0;
  for (let c = 0; c < N; c++) if (inside(c)) { top[c] = Math.max(1, Math.round((elev[c] - BASE) / MPL) + 1); if (top[c] > maxTop) maxTop = top[c]; }
  const at = (i, j) => (i < 0 || j < 0 || i >= W || j >= D ? -1 : j * W + i);

  // lakes are flat: level each connected lake to its lowest column
  {
    const seen = new Uint8Array(N);
    for (let c = 0; c < N; c++) if (cover[c] === C.WATER && !seen[c]) { const q = [c], all = []; seen[c] = 1; let lo = 1e9; while (q.length) { const k = q.pop(); all.push(k); lo = Math.min(lo, top[k]); const i = k % W, j = (k / W) | 0; for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const m = at(i + dx, j + dz); if (m >= 0 && cover[m] === C.WATER && !seen[m]) { seen[m] = 1; q.push(m); } } } for (const k of all) top[k] = lo; }
  }

  // distance to the rim → the island's tapering underside
  const dist = new Uint16Array(N).fill(999);
  for (let pass = 0; pass < 2; pass++) for (let s = 0; s < N; s++) { const c = pass ? N - 1 - s : s; if (!inside(c)) { dist[c] = 0; continue; } const i = c % W, j = (c / W) | 0, a = at(i + (pass ? 1 : -1), j), b = at(i, j + (pass ? 1 : -1)); dist[c] = Math.min(dist[c], (a < 0 ? 0 : dist[a]) + 1, (b < 0 ? 0 : dist[b]) + 1); }
  // the underside follows the relief loosely (so the flanks are not sheer 2 km walls) and tapers inwards
  {
    const R = 7, sm = new Float32Array(N), tmp = new Float32Array(N), cnt = new Float32Array(N), tc = new Float32Array(N);
    for (let j = 0; j < D; j++) { let a = 0, n = 0; for (let i = -R; i < W + R; i++) { const add = i + R < W ? j * W + i + R : -1, rem = i - R - 1 >= 0 ? j * W + i - R - 1 : -1; if (add >= 0 && inside(add)) { a += top[add]; n++; } if (rem >= 0 && inside(rem)) { a -= top[rem]; n--; } if (i >= 0 && i < W) { tmp[j * W + i] = a; tc[j * W + i] = n; } } }
    for (let i = 0; i < W; i++) { let a = 0, n = 0; for (let j = -R; j < D + R; j++) { const add = j + R < D ? (j + R) * W + i : -1, rem = j - R - 1 >= 0 ? (j - R - 1) * W + i : -1; if (add >= 0) { a += tmp[add]; n += tc[add]; } if (rem >= 0) { a -= tmp[rem]; n -= tc[rem]; } if (j >= 0 && j < D) { sm[j * W + i] = n ? a / n : 0; cnt[j * W + i] = n; } } }
    for (let c = 0; c < N; c++) if (inside(c)) { const i = c % W, j = (c / W) | 0; bot[c] = Math.min(top[c] - Math.round(3 / BH), Math.round(sm[c] * 0.5 - (2.6 + 1.5 * Math.sqrt(Math.min(dist[c], 60)) + hash(i >> 1, j >> 1, 3) * 1.6) / BH)); }
  }

  // ---- villages: houses on real positions
  const occupied = new Uint8Array(N); // 1 house, 2 church, 3 keep clear
  const houses = [], houseAt0 = new Set(); // houseAt0: cells taken back by the lake
  const places = meta.places.map((p) => ({ ...p }));
  const order = places.slice().sort((a, b) => b.p - a.p);
  for (const pl of order) {
    const ci = Math.floor(pl.x), cj = Math.floor(pl.y), c0 = at(ci, cj);
    if (c0 < 0 || !inside(c0)) continue;
    const rad = pl.p >= 4 ? 3.3 : pl.p === 3 ? 2.3 : pl.p === 2 ? 1.6 : 1.0;
    const want = pl.p >= 4 ? 24 : pl.p === 3 ? 12 : pl.p === 2 ? 6 : pl.k === 'village' ? 3 : 2;
    const cand = [];
    for (let dj = -4; dj <= 4; dj++) for (let di = -4; di <= 4; di++) { const c = at(ci + di, cj + dj), d = Math.hypot(di + 0.5 - (pl.x - ci), dj + 0.5 - (pl.y - cj)); if (c >= 0 && inside(c) && d <= rad && !occupied[c] && cover[c] !== C.WATER && cover[c] !== C.RIVER && Math.abs(top[c] - top[c0]) <= 3 / BH) cand.push([d + hash(ci + di, cj + dj, 11) * 1.3, c]); }
    cand.sort((a, b) => a[0] - b[0]);
    if (pl.p >= 3 && !occupied[c0]) { occupied[c0] = 2; houses.push({ c: c0, church: pl.p }); cover[c0] = C.VILLAGE; }
    let n = 0;
    for (const [, c] of cand) { if (n >= want) break; if (occupied[c]) continue; occupied[c] = 1; houses.push({ c, church: 0, big: pl.p >= 3 }); if (pl.p >= 2 || n === 0) cover[c] = C.VILLAGE; n++; }
    if (pl.p >= 3) for (const [d, c] of cand) if (d < rad * 0.75 && cover[c] !== C.VILLAGE) cover[c] = C.VILLAGE;
    pl.c = c0;
  }
  // the lake of Puigcerdà
  { const li = Math.floor(meta.lake.x), lj = Math.floor(meta.lake.y); let hi = 0; const cells = [at(li, lj), at(li + 1, lj), at(li, lj - 1), at(li + 1, lj - 1)].filter((c) => c >= 0 && inside(c) && occupied[c] !== 2); for (const c of cells) hi = Math.max(hi, top[c]); for (const c of cells) { cover[c] = C.WATER; top[c] = hi; occupied[c] = 3; houseAt0.add(c); } }
  for (const pl of places) if (pl.c !== undefined) pl.wy = top[pl.c] * BH;
  // water sits a little below its banks: the column loses its top block and gets a thinner water slab instead
  for (let c = 0; c < N; c++) if (cover[c] === C.WATER || cover[c] === C.RIVER) top[c] = Math.max(1, top[c] - 1);

  // ---- sun shadows cast by the relief (soft, per column)
  const shade = new Float32Array(N).fill(1);
  const maxY = maxTop * BH;
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
    const c = j * W + i; if (!inside(c)) continue;
    const y0 = top[c] * BH; let s = 0;
    for (let t = 1; t < 90; t++) { const y = y0 + SUN.rise * t; if (y > maxY) break; const m = at(Math.floor(i + 0.5 + SUN.x * t), Math.floor(j + 0.5 + SUN.z * t)); if (m < 0) break; const over = top[m] * BH - y; if (over > 0) { s = Math.max(s, Math.min(1, over / 1.2 + 0.35)); if (s >= 1) break; } }
    shade[c] = 1 - s;
  }

  // ---- colours
  const col = [0, 0, 0];
  const setCol = (a, k) => { col[0] = a[0] * k; col[1] = a[1] * k; col[2] = a[2] * k; };
  const lit = (c) => { const s = 1 - shade[c]; if (s > 0) { col[0] *= 1 - s * (1 - P.shadow[0]); col[1] *= 1 - s * (1 - P.shadow[1]); col[2] *= 1 - s * (1 - P.shadow[2]); } };
  const fieldIdx = (c) => Math.floor((tone[c] / 256) * P.fields.length);
  let matTop = 0;
  const topColor = (c, i, j) => {
    const k = cover[c], t = tone[c] / 255, jit = 0.955 + hash(i, j, 1) * 0.09;
    switch (k) {
      case C.MEADOW: { const a = t > 0.5 ? mix3(P.meadow, P.meadowSun, Math.min(1, (t - 0.5) * 2.2)) : mix3(P.meadowCool, P.meadow, t * 2); setCol(a, jit); matTop = MAT.GRASS; break; }
      case C.FIELD: { setCol(P.fields[fieldIdx(c)], 0.975 + hash(i, j, 1) * 0.05); matTop = tone[c] & 1 ? MAT.FIELD_X : MAT.FIELD_Z; break; }
      case C.FOREST: setCol(P.forestFloor, jit); matTop = MAT.GRASS; break;
      case C.ALPINE: { const e = Math.min(1, Math.max(0, (elev[c] - 1900) / 500)); setCol(mix3(P.alpine, P.alpineHigh, e * 0.8 + (t - 0.5) * 0.3), jit); matTop = MAT.GRASS; break; }
      case C.ROCK: setCol(mix3(P.rock, P.rockWarm, hash(i >> 1, j >> 1, 2) * 0.8 + (t - 0.5) * 0.4), jit); matTop = MAT.ROCK; break;
      case C.SNOW: setCol(mix3(P.snow, P.snowCool, hash(i, j, 2) * 0.5), 1); matTop = MAT.SNOW; break;
      case C.WATER: setCol(P.water, 0.98 + hash(i, j, 1) * 0.04); matTop = MAT.WATER; break;
      case C.RIVER: setCol(P.river, 0.98 + hash(i, j, 1) * 0.04); matTop = MAT.WATER; break;
      default: setCol(P.pave, 0.97 + hash(i, j, 1) * 0.06); matTop = MAT.PAVE;
    }
  };
  // side of block (i,j,l), only used for the soil layers near the surface; deeper rock is one tall banded quad
  let matSide = 0;
  const soil = Math.max(1, Math.round(1 / BH));
  const earthDepth = (c, i, j) => { const k = cover[c]; return k === C.ROCK || k === C.SNOW ? soil : soil + Math.max(1, Math.round((0.9 + hash(i, j, 6) * 1.2) / BH)); };
  const sideColor = (c, i, j, l) => {
    const d = top[c] - 1 - l, k = cover[c], jit = 0.95 + hash(i * 7 + l, j * 13 - l, 4) * 0.1;
    if (d < soil) { topColor(c, i, j); if (k === C.WATER || k === C.RIVER) { setCol(P.earth, jit); matSide = MAT.EARTH; } else if (k === C.FIELD || k === C.VILLAGE) { setCol(P.meadow, jit * 0.95); matSide = MAT.FLAT; } else { col[0] *= 0.97; col[1] *= 0.97; col[2] *= 0.97; matSide = k === C.SNOW ? MAT.SNOW : k === C.ROCK ? MAT.ROCK : MAT.FLAT; } }
    else { setCol(d < soil + 1 ? P.earth : P.earthDeep, jit); matSide = MAT.EARTH; }
  };

  // ---- meshing
  const solid = (i, j, l) => { if (i < 0 || j < 0 || i >= W || j >= D) return 0; const c = j * W + i; return l < top[c] && l >= bot[c] && elev[c] > 0 ? 1 : 0; };
  const AO = [95, 160, 215, 255];
  const ao = (s1, s2, cr) => (s1 && s2 ? AO[0] : AO[3 - s1 - s2 - cr]);
  const mesh = new Mesh();
  const chunks = [];
  const houseAt = new Map(); for (const h of houses) if (!houseAt0.has(h.c)) houseAt.set(h.c, h);

  // one exposed side quad of column (i,j) from level l0 up to (not including) l1, facing neighbour column (ni,nj)
  const side = (i, j, l0, l1, nm, ni, nj, r, g, b, m, kb = 1) => {
    mesh.room(4);
    const y0 = l0 * BH, y1 = l1 * BH, lt = l1 - 1;
    const ax = nm <= 2 ? 0 : 1, az = nm <= 2 ? 1 : 0; // the face's horizontal axis: z for E/W faces, x for N/S faces
    const sD = solid(ni, nj, l0 - 1), sU = solid(ni, nj, l1);
    const aMD = ao(solid(ni - ax, nj - az, l0), sD, solid(ni - ax, nj - az, l0 - 1)), aPD = ao(solid(ni + ax, nj + az, l0), sD, solid(ni + ax, nj + az, l0 - 1));
    const aMU = ao(solid(ni - ax, nj - az, lt), sU, solid(ni - ax, nj - az, l1)), aPU = ao(solid(ni + ax, nj + az, lt), sU, solid(ni + ax, nj + az, l1));
    const rb = r * kb, gb = g * kb, bb = b * kb;
    if (nm === 1) { const x = i + 1; mesh.v(x, y0, j + 1, 1, m, rb, gb, bb, aPD); mesh.v(x, y0, j, 1, m, rb, gb, bb, aMD); mesh.v(x, y1, j, 1, m, r, g, b, aMU); mesh.v(x, y1, j + 1, 1, m, r, g, b, aPU); mesh.quad(aPD + aMU < aMD + aPU, 1); }
    else if (nm === 2) { const x = i; mesh.v(x, y0, j, 2, m, rb, gb, bb, aMD); mesh.v(x, y0, j + 1, 2, m, rb, gb, bb, aPD); mesh.v(x, y1, j + 1, 2, m, r, g, b, aPU); mesh.v(x, y1, j, 2, m, r, g, b, aMU); mesh.quad(aMD + aPU < aPD + aMU, 2); }
    else if (nm === 3) { const z = j + 1; mesh.v(i, y0, z, 3, m, rb, gb, bb, aMD); mesh.v(i + 1, y0, z, 3, m, rb, gb, bb, aPD); mesh.v(i + 1, y1, z, 3, m, r, g, b, aPU); mesh.v(i, y1, z, 3, m, r, g, b, aMU); mesh.quad(aMD + aPU < aPD + aMU, 3); }
    else { const z = j; mesh.v(i + 1, y0, z, 4, m, rb, gb, bb, aPD); mesh.v(i, y0, z, 4, m, rb, gb, bb, aMD); mesh.v(i, y1, z, 4, m, r, g, b, aMU); mesh.v(i + 1, y1, z, 4, m, r, g, b, aPU); mesh.quad(aPD + aMU < aMD + aPU, 4); }
  };
  // exposed levels [a, b) of column c towards a neighbour: soil blocks one by one, the rock below as one banded quad
  const sideRun = (c, i, j, a, b, nm, ni, nj) => {
    if (b <= a) return;
    const L = top[c], ed = earthDepth(c, i, j), firstRock = Math.min(b, Math.max(a, L - ed));
    for (let l = b - 1; l >= firstRock; l--) { sideColor(c, i, j, l); side(i, j, l, l + 1, nm, ni, nj, col[0], col[1], col[2], matSide); }
    if (firstRock > a) { const k = 232 + hash(i, j, 12) * 22; side(i, j, a, firstRock, nm, ni, nj, k, k, k, MAT.STRATA, Math.max(0.62, 1 - (firstRock - a) * BH * 0.03)); }
  };
  const DIRS = [[1, 0, 1], [-1, 0, 2], [0, 1, 3], [0, -1, 4]];
  const tint = [0, 0, 0];
  const shaded = (a, c, k = 1) => { const s = 1 - shade[c]; tint[0] = a[0] * k * (1 - s * (1 - P.shadow[0])); tint[1] = a[1] * k * (1 - s * (1 - P.shadow[1])); tint[2] = a[2] * k * (1 - s * (1 - P.shadow[2])); return tint; };
  const isWater = (c) => cover[c] === C.WATER || cover[c] === C.RIVER;
  const nearRiver = (i, j) => { for (const [dx, dz] of DIRS) { const m = at(i + dx, j + dz); if (m >= 0 && cover[m] === C.RIVER) return true; } return false; };
  const fieldEdge = (c, i, j) => { for (const [dx, dz] of DIRS) { const m = at(i + dx, j + dz); if (m >= 0 && cover[m] === C.FIELD && tone[m] !== tone[c]) return true; } return false; };

  const props = (c, i, j) => {
    const y = top[c] * BH, k = cover[c], h1 = hash(i, j, 21), h2 = hash(i, j, 22), h3 = hash(i, j, 23), h4 = hash(i, j, 24);
    if (isWater(c)) { mesh.box(i, y, j, i + 1, y + BH - 0.16, j + 1, shaded(k === C.WATER ? P.water : P.river, c, 0.98 + h1 * 0.04), MAT.WATER, 235, 255); return; }
    const hs = houseAt.get(c);
    if (hs) {
      if (hs.church) {
        const cx = i + 0.45, cz = j + 0.5, big = hs.church >= 4, tw = big ? 0.2 : 0.17, th = big ? 1.7 : 1.3;
        // nave + tower + spire
        mesh.box(cx - 0.42, y, cz - 0.22, cx + 0.1, y + 0.46, cz + 0.22, shaded(P.stone, c));
        mesh.box(cx - 0.46, y + 0.46, cz - 0.26, cx + 0.14, y + 0.56, cz + 0.26, shaded(P.roofs[1], c), MAT.PROP, 235);
        mesh.box(cx - 0.46, y + 0.56, cz - 0.12, cx + 0.14, y + 0.66, cz + 0.12, shaded(P.roofs[1], c, 1.06), MAT.PROP, 235);
        mesh.box(cx + 0.1, y, cz - tw, cx + 0.1 + tw * 2, y + th, cz + tw, shaded(P.stone, c, 1.03), MAT.PROP, 140);
        mesh.box(cx + 0.1 - 0.04, y + th, cz - tw - 0.04, cx + 0.1 + tw * 2 + 0.04, y + th + 0.1, cz + tw + 0.04, shaded(P.spire, c), MAT.PROP, 235);
        mesh.box(cx + 0.1 + tw * 0.45, y + th + 0.1, cz - tw * 0.55, cx + 0.1 + tw * 1.55, y + th + 0.32, cz + tw * 0.55, shaded(P.spire, c), MAT.PROP, 235);
        mesh.box(cx + 0.1 + tw * 0.8, y + th + 0.32, cz - tw * 0.2, cx + 0.1 + tw * 1.2, y + th + 0.5, cz + tw * 0.2, shaded(P.spire, c, 1.1), MAT.PROP, 235);
        return;
      }
      const along = h1 < 0.5, len = 0.29 + h2 * 0.08, wid = 0.2 + h3 * 0.05, hh = 0.3 + h4 * 0.16 + (hs.big && h1 > 0.7 ? 0.2 : 0);
      const cx = i + 0.5 + (h3 - 0.5) * 0.14, cz = j + 0.5 + (h4 - 0.5) * 0.14, hx = along ? len : wid, hz = along ? wid : len;
      const wall = P.walls[Math.floor(h2 * P.walls.length)], roof = P.roofs[Math.floor(h3 * 4.3)];
      mesh.box(cx - hx, y, cz - hz, cx + hx, y + hh, cz + hz, shaded(wall, c));
      mesh.box(cx - hx - 0.05, y + hh, cz - hz - 0.05, cx + hx + 0.05, y + hh + 0.1, cz + hz + 0.05, shaded(roof, c), MAT.PROP, 235);
      mesh.box(cx - (along ? hx + 0.05 : hx * 0.45), y + hh + 0.1, cz - (along ? hz * 0.45 : hz + 0.05), cx + (along ? hx + 0.05 : hx * 0.45), y + hh + 0.2, cz + (along ? hz * 0.45 : hz + 0.05), shaded(roof, c, 1.07), MAT.PROP, 235);
      if (h4 > 0.45) { const sx = cx + (along ? (h2 - 0.5) * hx : hx * 0.2), sz = cz + (along ? hz * 0.2 : (h2 - 0.5) * hz); mesh.box(sx - 0.035, y + hh + 0.2, sz - 0.035, sx + 0.035, y + hh + 0.3, sz + 0.035, shaded(P.stone, c), MAT.PROP, 235); }
      return;
    }
    if (occupied[c]) return;
    if (k === C.FOREST) {
      if (h1 > 0.9) return;
      const cx = i + 0.5 + (h2 - 0.5) * 0.26, cz = j + 0.5 + (h3 - 0.5) * 0.26, tall = h4 > 0.72, ht = (0.85 + h4 * 0.75) / Math.sqrt(BH) * 0.82 + 0.25, w = 0.37 + h1 * 0.08, split = tall ? 0.78 : 1;
      const body = shaded(mix3(P.fir, P.firDeep, h3), c, 0.94 + h2 * 0.12);
      const b0 = body[0], b1 = body[1], b2 = body[2];
      mesh.box(cx - w, y, cz - w, cx + w, y + ht * 0.46, cz + w, body, MAT.LEAF, 120);
      tint[0] = b0 * 1.1 + 22; tint[1] = b1 * 1.14 + 24; tint[2] = b2 * 1.02 + 6;
      mesh.box(cx - w * 0.62, y + ht * 0.46, cz - w * 0.62, cx + w * 0.62, y + ht * split, cz + w * 0.62, tint, MAT.LEAF, 200);
      if (tall) mesh.box(cx - w * 0.3, y + ht * split, cz - w * 0.3, cx + w * 0.3, y + ht, cz + w * 0.3, shaded(P.firTip, c, 0.95 + h1 * 0.15), MAT.LEAF, 225);
      return;
    }
    if (k === C.MEADOW || k === C.FIELD || k === C.VILLAGE) {
      const river = nearRiver(i, j);
      const treeP = river ? 0.5 : k === C.MEADOW ? 0.09 : k === C.VILLAGE ? 0.3 : fieldEdge(c, i, j) ? 0.16 : 0.012;
      if (h1 < treeP) { roundTree(c, i + 0.5 + (h2 - 0.5) * 0.4, y, j + 0.5 + (h3 - 0.5) * 0.4, (river ? 1.0 : 0.8) + h4 * 0.5, river ? 0.3 + h2 * 0.7 : h2); if (h1 < treeP * 0.3) roundTree(c, i + 0.25 + h4 * 0.2, y, j + 0.72 + h2 * 0.1, 0.6 + h3 * 0.3, h3); return; }
      if (k === C.FIELD && h1 > 0.9 && [2, 3, 5, 8].includes(fieldIdx(c))) { const cx = i + 0.5 + (h2 - 0.5) * 0.4, cz = j + 0.5 + (h3 - 0.5) * 0.4; mesh.box(cx - 0.17, y, cz - 0.17, cx + 0.17, y + 0.22, cz + 0.17, shaded(P.hay, c)); mesh.box(cx - 0.11, y + 0.22, cz - 0.11, cx + 0.11, y + 0.31, cz + 0.11, shaded(P.hayTop, c), MAT.PROP, 240); return; }
    }
    // herds: sheep on the high pastures, cows on the lower meadows and the greenest fields
    const green = k === C.FIELD && [1, 4, 6, 9].includes(fieldIdx(c));
    if (k === C.ALPINE || k === C.MEADOW || green) {
      const gi = Math.floor(i / 6), gj = Math.floor(j / 6), hh = hash(gi, gj, 31);
      const sheep = k === C.ALPINE || hh < 0.14;
      if (hh < (k === C.ALPINE ? 0.55 : 0.4)) {
        const hx = gi * 6 + 1.5 + hash(gi, gj, 32) * 3, hz = gj * 6 + 1.5 + hash(gi, gj, 33) * 3, d = Math.hypot(i + 0.5 - hx, j + 0.5 - hz);
        if (d < 2.3 && h1 > 0.3) { animal(c, i + 0.3 + h2 * 0.4, y, j + 0.3 + h3 * 0.4, sheep, h4); if (h1 > 0.62) animal(c, i + 0.2 + h3 * 0.25, y, j + 0.7 + h2 * 0.15, sheep, h2); }
      }
    }
    if (k === C.ROCK && h1 > 0.9) { const cx = i + 0.5 + (h2 - 0.5) * 0.4, cz = j + 0.5 + (h3 - 0.5) * 0.4, s = 0.12 + h4 * 0.14; mesh.box(cx - s, y, cz - s, cx + s, y + s * 1.2, cz + s, shaded(P.rockWarm, c, 1.02), MAT.ROCK, 170); }
  };
  function roundTree(c, cx, y, cz, s, h) {
    const kind = h < 0.16 ? P.blossom[Math.floor(h * 14) % 3] : P.leaf[Math.floor(h * 97) % 3], w = 0.25 * s;
    mesh.box(cx - 0.05, y, cz - 0.05, cx + 0.05, y + 0.22 * s, cz + 0.05, shaded(P.trunk, c), MAT.PROP, 130, 190);
    mesh.box(cx - w, y + 0.2 * s, cz - w, cx + w, y + 0.2 * s + w * 1.5, cz + w, shaded(kind, c, 0.96), MAT.LEAF, 165);
    mesh.box(cx - w * 0.62, y + 0.2 * s + w * 1.5, cz - w * 0.62, cx + w * 0.62, y + 0.2 * s + w * 2.15, cz + w * 0.62, shaded(kind, c, 1.08), MAT.LEAF, 235);
  }
  function animal(c, cx, y, cz, sheep, h) {
    const along = h < 0.5, dir = (h * 4) % 1 < 0.5 ? 1 : -1, L = sheep ? 0.13 : 0.17, Wd = sheep ? 0.085 : 0.09, H = sheep ? 0.15 : 0.17, leg = 0.05;
    const bodyC = sheep ? P.sheep : h > 0.7 ? P.cowPale : P.cow, headC = sheep ? P.sheepHead : P.cow;
    const hx = along ? L : Wd, hz = along ? Wd : L;
    mesh.box(cx - hx, y + leg, cz - hz, cx + hx, y + leg + H, cz + hz, shaded(bodyC, c), MAT.PROP, 185);
    mesh.box(cx - hx * 0.8, y, cz - hz * 0.8, cx + hx * 0.8, y + leg, cz + hz * 0.8, shaded(P.sheepHead, c, sheep ? 1 : 0.9), MAT.PROP, 110, 150);
    const fx = along ? dir * (L + 0.035) : 0, fz = along ? 0 : dir * (L + 0.035), hs = sheep ? 0.05 : 0.06;
    mesh.box(cx + fx - hs, y + leg + H * 0.35, cz + fz - hs, cx + fx + hs, y + leg + H * 0.35 + hs * 2.2, cz + fz + hs, shaded(headC, c), MAT.PROP, 215);
  }

  for (let cj = 0; cj * CHUNK < D; cj++) for (let ci = 0; ci * CHUNK < W; ci++) {
    const start = mesh.ni.slice(); let ymin = 1e9, ymax = -1e9, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let j = cj * CHUNK; j < Math.min(D, (cj + 1) * CHUNK); j++) for (let i = ci * CHUNK; i < Math.min(W, (ci + 1) * CHUNK); i++) {
      const c = j * W + i; if (!inside(c)) continue;
      const L = top[c], y = L * BH;
      if (i < x0) x0 = i; if (i + 1 > x1) x1 = i + 1; if (j < z0) z0 = j; if (j + 1 > z1) z1 = j + 1; if (y + 2.6 > ymax) ymax = y + 2.6; if (bot[c] * BH < ymin) ymin = bot[c] * BH;
      mesh.room(4);
      if (!isWater(c)) {
        // top face with classic voxel AO
        topColor(c, i, j); lit(c);
        const dim = cover[c] === C.FOREST ? 0.86 : houseAt.has(c) ? 0.94 : 1;
        const r = col[0] * dim, g = col[1] * dim, b = col[2] * dim, m = matTop;
        const w = solid(i - 1, j, L), e = solid(i + 1, j, L), n = solid(i, j - 1, L), s = solid(i, j + 1, L);
        const aSW = ao(w, s, solid(i - 1, j + 1, L)), aSE = ao(e, s, solid(i + 1, j + 1, L)), aNE = ao(e, n, solid(i + 1, j - 1, L)), aNW = ao(w, n, solid(i - 1, j - 1, L));
        mesh.v(i, y, j + 1, 0, m, r, g, b, aSW); mesh.v(i + 1, y, j + 1, 0, m, r, g, b, aSE); mesh.v(i + 1, y, j, 0, m, r, g, b, aNE); mesh.v(i, y, j, 0, m, r, g, b, aNW); mesh.quad(aSW + aNE < aSE + aNW, 0);
      }
      // exposed sides
      for (const [dx, dz, nm] of DIRS) {
        const ni = i + dx, nj = j + dz, nc = at(ni, nj);
        if (nc < 0 || !inside(nc)) { sideRun(c, i, j, bot[c], L, nm, ni, nj); continue; }
        sideRun(c, i, j, Math.max(bot[c], top[nc]), L, nm, ni, nj);
        sideRun(c, i, j, bot[c], Math.min(L, bot[nc]), nm, ni, nj);
      }
      props(c, i, j);
    }
    const count = mesh.ni.map((n, d) => n - start[d]);
    if (count.some((n) => n > 0)) chunks.push({ start, count, x0, x1, z0, z1, ymin, ymax });
  }
  // one index buffer, ordered by face direction and then by chunk: a view only ever draws the tops and two side directions
  const total = mesh.ni.reduce((a, b) => a + b, 0), indices = new Uint32Array(total);
  for (let d = 0, base = 0; d < 5; d++) { indices.set(mesh.ix[d].subarray(0, mesh.ni[d]), base); for (const ch of chunks) ch.start[d] += base; base += mesh.ni[d]; }

  return { W, D, BH, MPL, top, bot, cover, elev, shade, places, chunks, maxY, vertexBytes: mesh.u8.subarray(0, mesh.n * 12), indices, vertexCount: mesh.n, cellMetres: meta.cellMetres };
}

// ---- blocky cumulus: clusters of big voxels with flat bases, meshed with the same face culling + AO
// returns Float32 vertices: local xyz, origin xz, normal, ao  (7 floats) and a coverage texture for the shadows
export function buildClouds(W, D, lowY, highY, seed = 7) {
  const VOX = 2.5, PX = Math.ceil((W + 200) / VOX), PZ = Math.ceil((D + 200) / VOX); // period in cloud voxels
  let s = seed; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return (s >>> 0) / 4294967296; };
  const verts = [], idx = []; const tex = new Uint8Array(PX * PZ * 2);
  const count = 26;
  for (let k = 0; k < count; k++) {
    const high = k % 3 === 0, sx = 7 + Math.floor(rnd() * 9), sz = 5 + Math.floor(rnd() * 6), sy = 3 + Math.floor(rnd() * (high ? 3 : 5));
    const g = new Uint8Array(sx * sz * sy), blobs = 3 + Math.floor(rnd() * 4);
    for (let b = 0; b < blobs; b++) { const bx = 2 + rnd() * (sx - 4), bz = 1.5 + rnd() * (sz - 3), rx = 1.6 + rnd() * 2.6, rz = 1.4 + rnd() * 1.8, ry = 1.2 + rnd() * (sy - 1.2); for (let y = 0; y < sy; y++) for (let z = 0; z < sz; z++) for (let x = 0; x < sx; x++) { const dx = (x + 0.5 - bx) / rx, dz = (z + 0.5 - bz) / rz, dy = (y + 0.2) / ry; if (dx * dx + dz * dz + dy * dy < 1) g[(y * sz + z) * sx + x] = 1; } }
    const sol = (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz ? 0 : g[(y * sz + z) * sx + x]);
    const ox = Math.floor(rnd() * PX), oz = Math.floor(rnd() * PZ), oy = high ? highY : lowY + rnd() * 2;
    const ao = (a, b, c) => (a && b ? 0.45 : 1 - (a + b + c) * 0.17);
    const push = (x, y, z, n, a) => { verts.push(x * VOX, oy + y * VOX, z * VOX, ox * VOX, oz * VOX, n, a); };
    const quad = (flip) => { const a = verts.length / 7 - 4; if (flip) idx.push(a + 1, a + 2, a + 3, a + 1, a + 3, a); else idx.push(a, a + 1, a + 2, a, a + 2, a + 3); };
    for (let y = 0; y < sy; y++) for (let z = 0; z < sz; z++) for (let x = 0; x < sx; x++) {
      if (!sol(x, y, z)) continue;
      if (y === 0) { const t = (((oz + z) % PZ) * PX + ((ox + x) % PX)) * 2 + (high ? 1 : 0); tex[t] = 255; }
      if (!sol(x, y + 1, z)) { const w = sol(x - 1, y + 1, z), e = sol(x + 1, y + 1, z), n = sol(x, y + 1, z - 1), so = sol(x, y + 1, z + 1); const a = ao(w, so, sol(x - 1, y + 1, z + 1)), b = ao(e, so, sol(x + 1, y + 1, z + 1)), c = ao(e, n, sol(x + 1, y + 1, z - 1)), d = ao(w, n, sol(x - 1, y + 1, z - 1)); push(x, y + 1, z + 1, 0, a); push(x + 1, y + 1, z + 1, 0, b); push(x + 1, y + 1, z, 0, c); push(x, y + 1, z, 0, d); quad(a + c < b + d); }
      const sides = [[1, 0, 1], [-1, 0, 2], [0, 1, 3], [0, -1, 4]];
      for (const [dx, dz, nm] of sides) {
        if (sol(x + dx, y, z + dz)) continue;
        const nx = x + dx, nz = z + dz, ax = dx ? 0 : 1, az = dx ? 1 : 0;
        const sM = sol(nx - ax, y, nz - az), sP = sol(nx + ax, y, nz + az), sD = sol(nx, y - 1, nz), sU = sol(nx, y + 1, nz);
        const aMD = ao(sM, sD, sol(nx - ax, y - 1, nz - az)) * 0.9, aPD = ao(sP, sD, sol(nx + ax, y - 1, nz + az)) * 0.9, aMU = ao(sM, sU, sol(nx - ax, y + 1, nz - az)), aPU = ao(sP, sU, sol(nx + ax, y + 1, nz + az));
        if (nm === 1) { push(x + 1, y, z + 1, 1, aPD); push(x + 1, y, z, 1, aMD); push(x + 1, y + 1, z, 1, aMU); push(x + 1, y + 1, z + 1, 1, aPU); quad(aPD + aMU < aMD + aPU); }
        else if (nm === 2) { push(x, y, z, 2, aMD); push(x, y, z + 1, 2, aPD); push(x, y + 1, z + 1, 2, aPU); push(x, y + 1, z, 2, aMU); quad(aMD + aPU < aPD + aMU); }
        else if (nm === 3) { push(x, y, z + 1, 3, aMD); push(x + 1, y, z + 1, 3, aPD); push(x + 1, y + 1, z + 1, 3, aPU); push(x, y + 1, z + 1, 3, aMU); quad(aMD + aPU < aPD + aMU); }
        else { push(x + 1, y, z, 4, aPD); push(x, y, z, 4, aMD); push(x, y + 1, z, 4, aMU); push(x + 1, y + 1, z, 4, aPU); quad(aPD + aMU < aMD + aPU); }
      }
    }
  }
  return { verts: new Float32Array(verts), idx: new Uint32Array(idx), tex, PX, PZ, VOX, periodX: PX * VOX, periodZ: PZ * VOX };
}
