// Stage F: the lead cames — the network of piece boundaries, traced on the pixel-corner
// lattice, split at junctions, simplified (Douglas–Peucker) and gently rounded (Chaikin),
// so that both neighbouring pieces share exactly the same came.
import { WW, WH } from './oblique.mjs';
import { K } from './scene.mjs';

function dp(pts, tol) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1; let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = l > 1e-9 ? Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / l : Math.hypot(pts[i][0] - ax, pts[i][1] - ay);
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function chaikin(pts, it) {
  for (let k = 0; k < it; k++) {
    if (pts.length < 3) return pts;
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      out.push([ax * 0.78 + bx * 0.22, ay * 0.78 + by * 0.22], [ax * 0.22 + bx * 0.78, ay * 0.22 + by * 0.78]);
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}

export function traceLeads(label, pieces) {
  const kindOf = new Uint8Array(pieces.length + 2);
  for (const p of pieces) kindOf[p.id] = p.kind;
  const L = (x, y) => (x < 0 || y < 0 || x >= WW || y >= WH ? 0 : label[y * WW + x]);
  // edges
  const HW = WW, Hn = (WH + 1) * WW, VW = WW + 1, Vn = WH * (WW + 1);
  const hE = new Uint8Array(Hn), vE = new Uint8Array(Vn);
  for (let y = 0; y <= WH; y++) for (let x = 0; x < WW; x++) { const a = L(x, y - 1), b = L(x, y); if (a !== b && a && b) hE[y * HW + x] = 1; }
  for (let y = 0; y < WH; y++) for (let x = 0; x <= WW; x++) { const a = L(x - 1, y), b = L(x, y); if (a !== b && a && b) vE[y * VW + x] = 1; }
  const deg = (x, y) => (x < WW && hE[y * HW + x] ? 1 : 0) + (x > 0 && hE[y * HW + x - 1] ? 1 : 0) + (y < WH && vE[y * VW + x] ? 1 : 0) + (y > 0 && vE[(y - 1) * VW + x] ? 1 : 0);
  // incident edges of a vertex: [type, index, otherX, otherY]
  const inc = (x, y) => {
    const r = [];
    if (x < WW && hE[y * HW + x]) r.push([0, y * HW + x, x + 1, y]);
    if (x > 0 && hE[y * HW + x - 1]) r.push([0, y * HW + x - 1, x - 1, y]);
    if (y < WH && vE[y * VW + x]) r.push([1, y * VW + x, x, y + 1]);
    if (y > 0 && vE[(y - 1) * VW + x]) r.push([1, (y - 1) * VW + x, x, y - 1]);
    return r;
  };
  const hV = new Uint8Array(Hn), vV = new Uint8Array(Vn);
  const visited = (e) => (e[0] ? vV[e[1]] : hV[e[1]]);
  const mark = (e) => { if (e[0]) vV[e[1]] = 1; else hV[e[1]] = 1; };
  // which two pieces does an edge separate
  const sides = (e) => {
    if (e[0] === 0) { const y = Math.floor(e[1] / HW), x = e[1] % HW; return [L(x, y - 1), L(x, y)]; }
    const y = Math.floor(e[1] / VW), x = e[1] % VW; return [L(x - 1, y), L(x, y)];
  };
  const chains = [], junctions = [];
  const walk = (sx, sy, e0) => {
    const pts = [[sx, sy]]; let e = e0, x = sx, y = sy; const sd = sides(e0);
    for (;;) {
      mark(e); x = e[2]; y = e[3]; pts.push([x, y]);
      if (deg(x, y) !== 2) break;
      const nx = inc(x, y).find((f) => !visited(f));
      if (!nx) break;
      // a degree-2 vertex can still separate different piece pairs (rare); keep walking anyway
      // re-anchor the "other" coordinate relative to current vertex
      e = nx;
    }
    return { pts, sides: sd };
  };
  for (let y = 0; y <= WH; y++) for (let x = 0; x <= WW; x++) {
    const d = deg(x, y); if (d === 0 || d === 2) continue;
    if (d >= 3) junctions.push([x, y]);
    for (const e of inc(x, y)) if (!visited(e)) chains.push(walk(x, y, e));
  }
  // closed loops
  for (let i = 0; i < Hn; i++) if (hE[i] && !hV[i]) { const y = Math.floor(i / HW), x = i % HW; chains.push(walk(x, y, [0, i, x + 1, y])); }
  // simplify + round
  const STRUCT = new Set([K.JEWEL, K.PEARL, K.BANDG]);
  const out = [];
  for (const c of chains) {
    const [a, b] = c.sides; const ka = kindOf[a], kb = kindOf[b];
    let w = 5.0;
    if (STRUCT.has(ka) !== STRUCT.has(kb)) w = 7.5; else if (STRUCT.has(ka)) w = 4.2;
    const closed = c.pts.length > 3 && c.pts[0][0] === c.pts[c.pts.length - 1][0] && c.pts[0][1] === c.pts[c.pts.length - 1][1];
    const SKYK = new Set([K.SKY, K.CLOUD, K.FAR]);
    const tol = STRUCT.has(ka) || STRUCT.has(kb) ? 0.7 : (ka === K.CLOUD || kb === K.CLOUD) ? 1.25 : SKYK.has(ka) && SKYK.has(kb) ? 1.6 : [K.ROOF, K.WALL, K.TOWER, K.SHEEP, K.TREE, K.TRUNK].includes(ka) || [K.ROOF, K.WALL, K.TOWER, K.SHEEP, K.TREE, K.TRUNK].includes(kb) ? 0.6 : 1.7;
    let p = dp(c.pts, tol);
    if (closed && p.length < 4) p = dp(c.pts, 0.3);
    p = chaikin(p, 3);
    p = dp(p, 0.12);
    if (p.length >= 2) out.push({ pts: p, w });
  }
  // merge junction vertices that sit within a few px of each other (one solder blob each)
  const merged = [];
  for (const [x, y] of junctions) {
    const m = merged.find((q) => Math.hypot(q[0] / q[2] - x, q[1] / q[2] - y) < 4.5);
    if (m) { m[0] += x; m[1] += y; m[2]++; } else merged.push([x, y, 1]);
  }
  return { chains: out, junctions: merged.map(([x, y, n]) => [x / n, y / n]) };
}
