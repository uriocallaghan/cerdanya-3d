// Stage 2b: cache G-buffer for the painting + D8 flow accumulation for rivers.
import fs from 'node:fs';
import { loadWorld, makeCamera, render } from './gbuf.mjs';
import { CAM, GW, GH } from './config.mjs';
const dir = process.argv[2];
const world = loadWorld(dir);
const cam = makeCamera(world, CAM);
console.time('raycast');
const g = render(world, cam, GW, GH);
console.timeEnd('raycast');
fs.writeFileSync(dir + '/gbuf.bin', Buffer.concat([Buffer.from(g.T.buffer), Buffer.from(g.WX.buffer), Buffer.from(g.WY.buffer)]));
// --- flow: priority-flood fill then D8 accumulation (inside known only)
const { W, H, h, known } = world, N = W * H;
const z = Float32Array.from(h); const done = new Uint8Array(N);
// binary heap
const heap = [], push = (i) => { heap.push(i); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (z[heap[p]] <= z[heap[k]]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && z[heap[l]] < z[heap[m]]) m = l; if (r < heap.length && z[heap[r]] < z[heap[m]]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
for (let i = 0; i < N; i++) if (known[i]) { const x = i % W, y = (i / W) | 0; if (!known[i - 1] || !known[i + 1] || !known[i - W] || !known[i + W]) { push(i); done[i] = 1; } }
const order = [];
const D8 = [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1];
while (heap.length) { const i = pop(); order.push(i); for (const o of D8) { const j = i + o; if (j < 0 || j >= N || done[j] || !known[j]) continue; done[j] = 1; if (z[j] <= z[i]) z[j] = z[i] + 0.01; push(j); } }
const down = new Int32Array(N).fill(-1);
for (const i of order) { let best = -1, bs = 0; for (const o of D8) { const j = i + o; if (j < 0 || j >= N || !known[j]) continue; const dd = (z[i] - z[j]) / (Math.abs(o) === 1 || Math.abs(o) === W ? 1 : 1.414); if (dd > bs) { bs = dd; best = j; } } down[i] = best; }
const acc = new Float32Array(N); for (let i = 0; i < N; i++) if (known[i]) acc[i] = 1;
for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; if (down[i] >= 0) acc[down[i]] += acc[i]; }
fs.writeFileSync(dir + '/flow.bin', Buffer.concat([Buffer.from(acc.buffer), Buffer.from(down.buffer)]));
let mx = 0; for (const v of acc) mx = Math.max(mx, v); console.log('max acc', mx);
