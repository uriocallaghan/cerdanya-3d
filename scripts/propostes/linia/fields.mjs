// Field patchwork: graph-based segmentation of the z13 orthophoto over the plain,
// merged to two nested levels of detail, then traced into polygons whose shared
// borders are simplified once (so neighbours never gap or overlap).
import { dp } from './lib.mjs';

function find(p, i) { while (p[i] !== i) { p[i] = p[p[i]]; i = p[i]; } return i; }

// rgb: Float32 planes (W×H), mask: Uint8. Returns {labels(Int32, -1 outside), stats}
export function segment(R, G, B, mask, W, H, kConst, minSize) {
  const n = W * H, parent = new Int32Array(n), size = new Int32Array(n).fill(1), thr = new Float32Array(n).fill(kConst);
  for (let i = 0; i < n; i++) parent[i] = i;
  const ea = [], eb = [], ew = [];
  const diff = (i, j) => Math.hypot(R[i] - R[j], G[i] - G[j], B[i] - B[j]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (!mask[i]) continue;
    if (x < W - 1 && mask[i + 1]) { ea.push(i); eb.push(i + 1); ew.push(diff(i, i + 1)); }
    if (y < H - 1 && mask[i + W]) { ea.push(i); eb.push(i + W); ew.push(diff(i, i + W)); } }
  const idx = new Int32Array(ea.length); for (let i = 0; i < idx.length; i++) idx[i] = i;
  const w = Float32Array.from(ew); idx.sort((a, b) => w[a] - w[b]);
  for (const e of idx) { let a = find(parent, ea[e]), b = find(parent, eb[e]); if (a === b) continue;
    if (w[e] <= thr[a] && w[e] <= thr[b]) { parent[b] = a; size[a] += size[b]; thr[a] = w[e] + kConst / size[a]; } }
  return { parent, size, idx, ea, eb, w };
}

// merge every region smaller than minSize into its most similar neighbour (by mean colour)
export function mergeSmall(seg, R, G, B, mask, W, H, minSize) {
  const n = W * H, parent = Int32Array.from(seg.parent);
  for (let pass = 0; pass < 6; pass++) {
    const sum = new Map();
    for (let i = 0; i < n; i++) { if (!mask[i]) continue; const r = find(parent, i); let s = sum.get(r); if (!s) sum.set(r, (s = [0, 0, 0, 0])); s[0] += R[i]; s[1] += G[i]; s[2] += B[i]; s[3]++; }
    // best neighbour per small region
    const best = new Map(); let small = 0;
    const consider = (a, b) => { const sa = sum.get(a); if (sa[3] >= minSize) return; const sb = sum.get(b); const d = Math.hypot(sa[0] / sa[3] - sb[0] / sb[3], sa[1] / sa[3] - sb[1] / sb[3], sa[2] / sa[3] - sb[2] / sb[3]); const cur = best.get(a); if (!cur || d < cur[0]) best.set(a, [d, b]); };
    for (let k = 0; k < seg.ea.length; k++) { const a = find(parent, seg.ea[k]), b = find(parent, seg.eb[k]); if (a === b) continue; consider(a, b); consider(b, a); }
    const todo = [...best.entries()].sort((p, q) => sum.get(p[0])[3] - sum.get(q[0])[3]);
    for (const [a, [, b]] of todo) { const ra = find(parent, a), rb = find(parent, b); if (ra !== rb) { parent[ra] = rb; small++; } }
    if (!small) break;
  }
  const labels = new Int32Array(n).fill(-1); const ids = new Map();
  for (let i = 0; i < n; i++) { if (!mask[i]) continue; const r = find(parent, i); let id = ids.get(r); if (id === undefined) { id = ids.size; ids.set(r, id); } labels[i] = id; }
  return { labels, count: ids.size, parent };
}

// trace all regions of a label map into polygons with consistently simplified shared borders
export function tracePolys(labels, W, H, tol) {
  const at = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? labels[y * W + x] : -1);
  const CW = W + 1;
  const junction = (x, y) => { const a = at(x - 1, y - 1), b = at(x, y - 1), c = at(x - 1, y), d = at(x, y); let k = 1; if (b !== a) k++; if (c !== a && c !== b) k++; if (d !== a && d !== b && d !== c) k++; return k >= 3 || (a === d && b === c && a !== b); };
  const seen = new Uint8Array(W * H); // 4 bits: edges top,right,bottom,left
  const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
  // edge d of pixel (x,y): start corner
  const polys = [];
  const less = (p, q) => p[1] < q[1] || (p[1] === q[1] && p[0] < q[0]);
  const simp = (piece) => { // canonical direction so both neighbours get the same result
    const a = piece[0], b = piece[piece.length - 1]; let rev;
    if (a[0] === b[0] && a[1] === b[1]) rev = less(piece[piece.length - 2], piece[1]); else rev = less(b, a);
    if (rev) piece = piece.slice().reverse();
    let s;
    if (a[0] === b[0] && a[1] === b[1] && piece.length > 6) { const m = piece.length >> 1; s = dp(piece.slice(0, m + 1), tol).slice(0, -1).concat(dp(piece.slice(m), tol)); } else s = dp(piece, tol);
    return rev ? s.reverse() : s;
  };
  for (let y0 = 0; y0 < H; y0++) for (let x0 = 0; x0 < W; x0++) {
    const lab = labels[y0 * W + x0]; if (lab < 0) continue;
    if (seen[y0 * W + x0] & 1 || at(x0, y0 - 1) === lab) continue; // start on an untraced top edge
    // walk: state = pixel (px,py) + edge dir d (0 top →, 1 right ↓, 2 bottom ←, 3 left ↑), inside on the right
    let px = x0, py = y0, d = 0; const pts = [];
    for (;;) {
      seen[py * W + px] |= 1 << d;
      // corner at the START of this edge
      const cx = px + (d === 1 || d === 2 ? 1 : 0), cy = py + (d === 2 || d === 3 ? 1 : 0);
      pts.push([cx, cy]);
      // next: try turning right (same pixel, next edge) unless the pixel ahead-right belongs to us
      const ex = cx + DX[d], ey = cy + DY[d]; // end corner
      // pixels around end corner relative to travel direction: ahead-right (same label side) and ahead-left
      const fx = px + DX[d], fy = py + DY[d]; // pixel ahead on our side
      const lx = fx + DX[(d + 3) & 3], ly = fy + DY[(d + 3) & 3]; // pixel ahead on the other side
      if (at(fx, fy) !== lab) { d = (d + 1) & 3; } // turn right around our own pixel
      else if (at(lx, ly) === lab) { px = lx; py = ly; d = (d + 3) & 3; } // turn left
      else { px = fx; py = fy; } // straight
      if (px === x0 && py === y0 && d === 0) break;
    }
    // split at junctions, simplify pieces
    const n = pts.length; let j0 = -1; for (let i = 0; i < n; i++) if (junction(pts[i][0], pts[i][1])) { j0 = i; break; }
    let ring;
    if (j0 < 0) { // isolated island: canonical start at the smallest corner
      let m = 0; for (let i = 1; i < n; i++) if (less(pts[i], pts[m])) m = i;
      const rot = pts.slice(m).concat(pts.slice(0, m)); rot.push(rot[0]); ring = simp(rot).slice(0, -1);
    } else {
      const rot = pts.slice(j0).concat(pts.slice(0, j0)); rot.push(rot[0]); ring = []; let s = 0;
      for (let i = 1; i < rot.length; i++) if (i === rot.length - 1 || junction(rot[i][0], rot[i][1])) { const piece = simp(rot.slice(s, i + 1)); for (let k = 0; k < piece.length - 1; k++) ring.push(piece[k]); s = i; }
    }
    if (ring.length >= 3) polys.push({ label: lab, ring });
  }
  return polys;
}

// SLIC-style superpixels: compact cells that still snap to colour edges — they read as parcels.
export function slic(R, G, B, mask, W, H, step, m, iters = 8) {
  const n = W * H, labels = new Int32Array(n).fill(-1), dist = new Float32Array(n);
  const cs = [];
  for (let y = step / 2; y < H; y += step) for (let x = ((Math.round(y / step) % 2) * step) / 2 + step / 4; x < W; x += step) {
    let bx = -1, by = -1; // nearest masked pixel around the seed
    search: for (let r = 0; r <= step / 2; r += 2) for (let dy = -r; dy <= r; dy += 2) for (let dx = -r; dx <= r; dx += 2) { const xx = Math.round(x + dx), yy = Math.round(y + dy); if (xx >= 0 && yy >= 0 && xx < W && yy < H && mask[yy * W + xx]) { bx = xx; by = yy; break search; } }
    if (bx < 0) continue; const i = by * W + bx; cs.push([bx, by, R[i], G[i], B[i]]);
  }
  const k2 = (m * m) / (step * step);
  for (let it = 0; it < iters; it++) {
    dist.fill(1e30);
    for (let c = 0; c < cs.length; c++) { const [cx, cy, cr, cg, cb] = cs[c];
      const x0 = Math.max(0, Math.floor(cx - step)), x1 = Math.min(W - 1, Math.ceil(cx + step)), y0 = Math.max(0, Math.floor(cy - step)), y1 = Math.min(H - 1, Math.ceil(cy + step));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * W + x; if (!mask[i]) continue; const d = (R[i] - cr) ** 2 + (G[i] - cg) ** 2 + (B[i] - cb) ** 2 + ((x - cx) ** 2 + (y - cy) ** 2) * k2; if (d < dist[i]) { dist[i] = d; labels[i] = c; } } }
    const acc = cs.map(() => [0, 0, 0, 0, 0, 0]);
    for (let i = 0; i < n; i++) { const l = labels[i]; if (l < 0) continue; const a = acc[l]; a[0] += i % W; a[1] += (i / W) | 0; a[2] += R[i]; a[3] += G[i]; a[4] += B[i]; a[5]++; }
    for (let c = 0; c < cs.length; c++) { const a = acc[c]; if (a[5]) cs[c] = [a[0] / a[5], a[1] / a[5], a[2] / a[5], a[3] / a[5], a[4] / a[5]]; }
  }
  // as a union-find over pixels (4-connected, same label), so mergeSmall can clean fragments and build LODs
  const parent = new Int32Array(n); for (let i = 0; i < n; i++) parent[i] = i;
  const ea = [], eb = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (!mask[i]) continue;
    for (const j of [x < W - 1 ? i + 1 : -1, y < H - 1 ? i + W : -1]) { if (j < 0 || !mask[j]) continue; if (labels[i] === labels[j]) { const a = find(parent, i), b = find(parent, j); if (a !== b) parent[b] = a; } else { ea.push(i); eb.push(j); } } }
  return { parent, ea, eb };
}
