// Rivers from the DEM: priority-flood depression filling, D8 flow accumulation,
// then stream segments between confluences.
class Heap {
  constructor(n) { this.k = new Float64Array(n); this.v = new Int32Array(n); this.n = 0; }
  push(k, v) { let i = this.n++; const K = this.k, V = this.v; while (i > 0) { const p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; } K[i] = k; V[i] = v; }
  pop() { const K = this.k, V = this.v, top = V[0], k = K[--this.n], v = V[this.n]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= this.n) break; if (c + 1 < this.n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; V[i] = V[c]; i = c; } K[i] = k; V[i] = v; return top; }
}
const DX = [1, 1, 0, -1, -1, -1, 0, 1], DY = [0, 1, 1, 1, 0, -1, -1, -1];

export function streams(h, W, H, inside, minAcc) {
  const n = W * H, filled = new Float64Array(n), done = new Uint8Array(n), dir = new Int8Array(n).fill(-1);
  const heap = new Heap(n + 8), order = new Int32Array(n); let no = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x === 0 || y === 0 || x === W - 1 || y === H - 1) { const i = y * W + x; filled[i] = h[i]; done[i] = 1; heap.push(h[i], i); }
  while (heap.n) {
    const i = heap.pop(); order[no++] = i; const x = i % W, y = (i / W) | 0;
    for (let d = 0; d < 8; d++) { const nx = x + DX[d], ny = y + DY[d]; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const j = ny * W + nx; if (done[j]) continue;
      done[j] = 1; filled[j] = Math.max(h[j], filled[i] + 0.01); dir[j] = (d + 4) & 7; heap.push(filled[j], j); }
  }
  // accumulate in reverse pop order (highest first is not guaranteed by pop order alone, but
  // every cell drains to the cell that discovered it, which was popped earlier)
  const acc = new Float32Array(n).fill(1);
  for (let k = n - 1; k >= 0; k--) { const i = order[k], d = dir[i]; if (d < 0) continue; acc[i + DX[d] + DY[d] * W] += acc[i]; }
  const isS = (i) => inside[i] && acc[i] >= minAcc;
  const inflow = new Uint8Array(n);
  for (let i = 0; i < n; i++) { if (!isS(i)) continue; const d = dir[i]; if (d < 0) continue; const j = i + DX[d] + DY[d] * W; if (isS(j)) inflow[j]++; }
  const segs = [];
  for (let i = 0; i < n; i++) {
    if (!isS(i) || inflow[i] === 1) continue; // start at heads (0 inflow) and confluences (≥2)
    let c = i; const pts = [[c % W, (c / W) | 0]]; let a = acc[c];
    for (;;) { const d = dir[c]; if (d < 0) break; const j = c + DX[d] + DY[d] * W; if (!isS(j)) break; pts.push([j % W, (j / W) | 0]); c = j; a = acc[c]; if (inflow[j] >= 2) break; }
    if (pts.length >= 2) segs.push({ pts, acc: a, head: inflow[i] === 0 });
  }
  return { segs, acc, filled };
}
