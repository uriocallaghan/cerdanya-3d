// Rivers from the DEM: priority-flood filling, D8 flow, accumulation; the main channels as
// world-space polylines (the Segre and its tributaries), plus the lakes the engraver would show.
import { lngLatToWorld } from './terrain.mjs';

export function riverNetwork(T, minAcc = 9000) {
  const { w, h, e, inside, mpp } = T;
  const N = w * h;
  const filled = new Float32Array(N);
  const done = new Uint8Array(N);
  // binary heap of (elev, idx)
  let hv = new Float32Array(1 << 16), hi = new Int32Array(1 << 16), hn = 0;
  const push = (v, i) => {
    if (hn >= hv.length) { const a = new Float32Array(hv.length * 2); a.set(hv); hv = a; const b = new Int32Array(hi.length * 2); b.set(hi); hi = b; }
    let k = hn++;
    while (k > 0) { const p = (k - 1) >> 1; if (hv[p] <= v) break; hv[k] = hv[p]; hi[k] = hi[p]; k = p; }
    hv[k] = v; hi[k] = i;
  };
  const pop = () => {
    const rv = hv[0], ri = hi[0];
    const lv = hv[--hn], li = hi[hn];
    let k = 0;
    for (;;) { let c = k * 2 + 1; if (c >= hn) break; if (c + 1 < hn && hv[c + 1] < hv[c]) c++; if (hv[c] >= lv) break; hv[k] = hv[c]; hi[k] = hi[c]; k = c; }
    hv[k] = lv; hi[k] = li;
    return [rv, ri];
  };
  // seeds: inside cells touching the outside
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!inside[i]) continue;
    let edge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
    if (!edge) edge = !inside[i - 1] || !inside[i + 1] || !inside[i - w] || !inside[i + w];
    if (edge) { filled[i] = e[i]; done[i] = 1; push(e[i], i); }
  }
  const dirs = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1];
  const down = new Int32Array(N).fill(-1);
  const order = [];
  while (hn) {
    const [v, i] = pop();
    order.push(i);
    const x = i % w;
    for (const d of dirs) {
      const j = i + d;
      if (j < 0 || j >= N) continue;
      const xj = j % w;
      if (Math.abs(xj - x) > 1 || !inside[j] || done[j]) continue;
      done[j] = 1;
      filled[j] = Math.max(e[j], v + 0.01);
      down[j] = i; // drains toward where it was reached from
      push(filled[j], j);
    }
  }
  // accumulation: process from the last reached (highest) to the first
  const acc = new Float32Array(N).fill(1);
  for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; if (down[i] >= 0) acc[down[i]] += acc[i]; }
  // polylines: start at heads (cells above threshold with no upstream above threshold)
  const isRiv = (i) => inside[i] && acc[i] >= minAcc;
  const hasUp = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (isRiv(i) && down[i] >= 0) hasUp[down[i]] = 1;
  const visited = new Uint8Array(N);
  const lines = [];
  for (let i = 0; i < N; i++) {
    if (!isRiv(i) || hasUp[i]) continue;
    const pts = [];
    let c = i;
    while (c >= 0 && isRiv(c)) {
      const x = c % w, y = (c / w) | 0;
      pts.push({ X: (x + 0.5) * mpp, Y: (y + 0.5) * mpp, acc: acc[c] });
      if (visited[c]) break;
      visited[c] = 1;
      c = down[c];
    }
    if (pts.length > 3) lines.push(pts);
  }
  // keep the main channels; iron out the zigzags the flat plain gives to D8 drainage
  return lines.filter((pts) => pts[pts.length - 1].acc > 40000).map((pts) => {
    const n = pts.length, K = 9;
    const sm = [];
    for (let k = 0; k < n; k += 3) {
      let sx = 0, sy = 0, c = 0;
      for (let j = Math.max(0, k - K); j <= Math.min(n - 1, k + K); j++) { sx += pts[j].X; sy += pts[j].Y; c++; }
      sm.push({ X: sx / c, Y: sy / c, acc: pts[k].acc });
    }
    sm.push(pts[n - 1]);
    let p = sm;
    for (let it = 0; it < 3; it++) {
      const q = [p[0]];
      for (let k = 0; k < p.length - 1; k++) {
        const a = p[k], b = p[k + 1];
        q.push({ X: a.X * 0.75 + b.X * 0.25, Y: a.Y * 0.75 + b.Y * 0.25, acc: a.acc }, { X: a.X * 0.25 + b.X * 0.75, Y: a.Y * 0.25 + b.Y * 0.75, acc: b.acc });
      }
      q.push(p[p.length - 1]);
      p = q;
    }
    return p;
  });
}

export function lakes(T) {
  // the little lake by Puigcerdà (exaggerated so it reads), as world-space ellipses
  const [X, Y] = lngLatToWorld(T, 1.9232, 42.4352);
  return [{ X, Y, rx: 170, ry: 110, ang: 0.4 }];
}
