// Rivers from the DEM: priority-flood depression filling + D8 flow accumulation, traced into smoothed polylines.
import { GW, GH } from './terrain.mjs';

class Heap {
  constructor() { this.k = []; this.v = []; }
  push(key, val) { const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = key; v[i] = val; }
  pop() { const k = this.k, v = this.v, top = v[0], lk = k.pop(), lv = v.pop(); const n = k.length;
    if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; } k[i] = lk; v[i] = lv; }
    return top; }
  get size() { return this.k.length; }
}

export function computeRivers(ter, minAcc = 2500) {
  const N = GW * GH, { E, hasData } = ter;
  const F = new Float32Array(N), done = new Uint8Array(N), dir = new Int32Array(N).fill(-1);
  const h = new Heap();
  const D = [-1, 1, -GW, GW, -GW - 1, -GW + 1, GW - 1, GW + 1];
  for (let i = 0; i < N; i++) {
    if (!hasData[i]) continue;
    const x = i % GW, y = (i / GW) | 0;
    let edge = x === 0 || y === 0 || x === GW - 1 || y === GH - 1;
    if (!edge) for (const d of D) if (!hasData[i + d]) { edge = true; break; }
    if (edge) { F[i] = E[i]; done[i] = 1; h.push(E[i], i); }
  }
  const order = [];
  while (h.size) {
    const i = h.pop(); order.push(i);
    const x = i % GW;
    for (const d of D) {
      const j = i + d; if (j < 0 || j >= N || done[j] || !hasData[j]) continue;
      const xj = j % GW; if (Math.abs(xj - x) > 1) continue;
      done[j] = 1; F[j] = Math.max(E[j], F[i] + 0.01); dir[j] = i; h.push(F[j], j);
    }
  }
  // accumulation: process in reverse flood order (highest first)
  const acc = new Float32Array(N).fill(1);
  for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; if (dir[i] >= 0) acc[dir[i]] += acc[i]; }
  // trace
  const used = new Uint8Array(N), lines = [];
  const heads = [];
  for (let i = 0; i < N; i++) if (acc[i] >= minAcc && hasData[i]) {
    // a head: no upstream neighbour with acc >= minAcc flowing into it
    let up = false; for (const d of D) { const j = i + d; if (j >= 0 && j < N && dir[j] === i && acc[j] >= minAcc) { up = true; break; } }
    if (!up) heads.push(i);
  }
  heads.sort((a, b) => acc[b] - acc[a]);
  for (const hd of heads) {
    const pts = []; let i = hd;
    while (i >= 0) { pts.push([i % GW, (i / GW) | 0, acc[i]]); if (used[i]) break; used[i] = 1; i = dir[i]; if (i >= 0 && !ter.inside[i] && ter.dist && false) break; }
    if (pts.length > 3) lines.push(pts);
  }
  // smooth (Chaikin x2)
  const smooth = (p) => { let a = p; for (let it = 0; it < 3; it++) { const b = [a[0]]; for (let k = 0; k < a.length - 1; k++) { const [x0, y0, w0] = a[k], [x1, y1, w1] = a[k + 1]; b.push([x0 * 0.75 + x1 * 0.25, y0 * 0.75 + y1 * 0.25, w0], [x0 * 0.25 + x1 * 0.75, y0 * 0.25 + y1 * 0.75, w1]); } b.push(a[a.length - 1]); a = b; } return a; };
  return { acc, lines: lines.map(smooth) };
}
