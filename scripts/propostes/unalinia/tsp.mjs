// Stippling (variable-radius dart throwing + a little Lloyd) and TSP tours
// (grid nearest-neighbour + 2-opt with neighbour lists and don't-look bits).

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// density: Float32Array W*H in 0..1 ; returns Float32Array [x0,y0,x1,y1,...]
export function stipple(density, W, H, target, rand, { smin = 2.2, smax = 70, dmin = 0.02 } = {}) {
  let integ = 0;
  for (let i = 0; i < W * H; i++) { const d = density[i]; if (d > dmin && d < 10) integ += d * d; }
  // N ≈ 0.75 * ∫ (d/s0)^2  ->  s0
  const s0 = Math.sqrt((0.72 * integ) / target);
  const spacing = (d) => Math.min(smax, Math.max(smin, s0 / d));
  const cell = smin;
  const gw = Math.ceil(W / cell) + 1, gh = Math.ceil(H / cell) + 1;
  const head = new Int32Array(gw * gh).fill(-1);
  const next = [];
  const pts = [];
  const tries = Math.round(target * 60);
  for (let t = 0; t < tries; t++) {
    const x = rand() * W, y = rand() * H;
    const d = density[(y | 0) * W + (x | 0)];
    if (!(d > dmin)) continue;
    const r = spacing(d) * 0.82;
    const cx = (x / cell) | 0, cy = (y / cell) | 0, cr = Math.ceil(r / cell);
    let ok = true;
    for (let gy = Math.max(0, cy - cr); gy <= Math.min(gh - 1, cy + cr) && ok; gy++)
      for (let gx = Math.max(0, cx - cr); gx <= Math.min(gw - 1, cx + cr); gx++) {
        for (let k = head[gy * gw + gx]; k >= 0; k = next[k]) {
          const dx = pts[2 * k] - x, dy = pts[2 * k + 1] - y;
          if (dx * dx + dy * dy < r * r) { ok = false; break; }
        }
        if (!ok) break;
      }
    if (!ok) continue;
    const id = pts.length / 2; pts.push(x, y);
    const c = cy * gw + cx; next[id] = head[c]; head[c] = id;
  }
  return { pts: Float32Array.from(pts), s0 };
}

// Build a spatial grid over points
function grid(P, cell) {
  const n = P.length / 2;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) { minX = Math.min(minX, P[2 * i]); maxX = Math.max(maxX, P[2 * i]); minY = Math.min(minY, P[2 * i + 1]); maxY = Math.max(maxY, P[2 * i + 1]); }
  const gw = Math.ceil((maxX - minX) / cell) + 1, gh = Math.ceil((maxY - minY) / cell) + 1;
  const cells = Array.from({ length: gw * gh }, () => []);
  const cellOf = (i) => Math.min(gh - 1, ((P[2 * i + 1] - minY) / cell) | 0) * gw + Math.min(gw - 1, ((P[2 * i] - minX) / cell) | 0);
  for (let i = 0; i < n; i++) cells[cellOf(i)].push(i);
  return { cells, gw, gh, minX, minY, cell, cellOf };
}

function knn(P, K) {
  const n = P.length / 2;
  const cell = Math.sqrt(((Math.max(...P.filter((_, i) => i % 2 === 0)) - Math.min(...P.filter((_, i) => i % 2 === 0)) + 1) * (Math.max(...P.filter((_, i) => i % 2)) - Math.min(...P.filter((_, i) => i % 2)) + 1)) / n) * 1.5;
  const g = grid(P, cell);
  const nb = new Int32Array(n * K).fill(-1);
  const cand = [];
  for (let i = 0; i < n; i++) {
    const x = P[2 * i], y = P[2 * i + 1];
    const cx = ((x - g.minX) / g.cell) | 0, cy = ((y - g.minY) / g.cell) | 0;
    for (let r = 1; r < Math.max(g.gw, g.gh); r++) {
      cand.length = 0;
      for (let gy = Math.max(0, cy - r); gy <= Math.min(g.gh - 1, cy + r); gy++)
        for (let gx = Math.max(0, cx - r); gx <= Math.min(g.gw - 1, cx + r); gx++)
          for (const j of g.cells[gy * g.gw + gx]) if (j !== i) cand.push(j);
      if (cand.length >= K * 2 || r > 12) break;
    }
    const dd = cand.map((j) => [(P[2 * j] - x) ** 2 + (P[2 * j + 1] - y) ** 2, j]).sort((a, b) => a[0] - b[0]);
    for (let k = 0; k < Math.min(K, dd.length); k++) nb[i * K + k] = dd[k][1];
  }
  return nb;
}

export function tour(P, startXY = null) {
  const n = P.length / 2;
  if (n < 4) return Int32Array.from({ length: n }, (_, i) => i);
  // nearest neighbour construction
  const cell = Math.max(4, Math.sqrt(2e6 / n));
  const g = grid(P, cell);
  const alive = g.cells.map((c) => c.slice());
  const used = new Uint8Array(n);
  const T = new Int32Array(n);
  let cur = 0;
  if (startXY) { let bd = Infinity; for (let i = 0; i < n; i++) { const d = (P[2 * i] - startXY[0]) ** 2 + (P[2 * i + 1] - startXY[1]) ** 2; if (d < bd) { bd = d; cur = i; } } }
  const removeFromCell = (i) => { const c = alive[g.cellOf(i)]; const k = c.indexOf(i); c[k] = c[c.length - 1]; c.pop(); };
  used[cur] = 1; removeFromCell(cur); T[0] = cur;
  for (let t = 1; t < n; t++) {
    const x = P[2 * cur], y = P[2 * cur + 1];
    const cx = Math.min(g.gw - 1, ((x - g.minX) / g.cell) | 0), cy = Math.min(g.gh - 1, ((y - g.minY) / g.cell) | 0);
    let best = -1, bd = Infinity;
    for (let r = 0; r <= Math.max(g.gw, g.gh); r++) {
      // ring r
      for (let gy = cy - r; gy <= cy + r; gy++) {
        if (gy < 0 || gy >= g.gh) continue;
        const step = gy === cy - r || gy === cy + r ? 1 : 2 * r || 1;
        for (let gx = cx - r; gx <= cx + r; gx += step) {
          if (gx < 0 || gx >= g.gw) continue;
          for (const j of alive[gy * g.gw + gx]) { const d = (P[2 * j] - x) ** 2 + (P[2 * j + 1] - y) ** 2; if (d < bd) { bd = d; best = j; } }
        }
      }
      if (best >= 0 && Math.sqrt(bd) < r * g.cell) break;
    }
    cur = best; used[cur] = 1; removeFromCell(cur); T[t] = cur;
  }
  twoOpt(P, T);
  return T;
}

function twoOpt(P, T) {
  const n = T.length, K = 8;
  const nb = knn(P, K);
  const pos = new Int32Array(n);
  for (let i = 0; i < n; i++) pos[T[i]] = i;
  const D = (a, b) => Math.hypot(P[2 * a] - P[2 * b], P[2 * a + 1] - P[2 * b + 1]);
  const succ = (a) => T[(pos[a] + 1) % n], pred = (a) => T[(pos[a] - 1 + n) % n];
  // reverse tour segment from position i to j (inclusive, cyclic), choosing the shorter side
  const reverse = (i, j) => {
    let len = (j - i + n) % n + 1;
    if (len * 2 > n) { const ni = (j + 1) % n, nj = (i - 1 + n) % n; i = ni; j = nj; len = n - len; }
    for (let k = 0; k < len >> 1; k++) {
      const a = (i + k) % n, b = (j - k + n) % n;
      const ta = T[a], tb = T[b]; T[a] = tb; T[b] = ta; pos[tb] = a; pos[ta] = b;
    }
  };
  const queue = Array.from(T); const inq = new Uint8Array(n).fill(1);
  let moves = 0;
  while (queue.length) {
    const a = queue.pop(); inq[a] = 0;
    let improved = false;
    for (const dir of [0, 1]) {
      const b = dir ? pred(a) : succ(a);
      const dab = D(a, b);
      for (let k = 0; k < K; k++) {
        const c = nb[a * K + k]; if (c < 0) break;
        const dac = D(a, c); if (dac >= dab) break;
        const d = dir ? pred(c) : succ(c);
        if (d === a || c === b) continue;
        const gain = dab + D(c, d) - dac - D(b, d);
        if (gain > 1e-6) {
          if (!dir) reverse(pos[b], pos[c]); else reverse(pos[c], pos[b]);
          for (const v of [a, b, c, d]) if (!inq[v]) { inq[v] = 1; queue.push(v); }
          improved = true; moves++; break;
        }
      }
      if (improved) break;
    }
  }
  // cut the cycle at its longest edge so the open path is natural
  let worst = 0, wi = 0;
  for (let i = 0; i < n; i++) { const d = D(T[i], T[(i + 1) % n]); if (d > worst) { worst = d; wi = i; } }
  const R = Int32Array.from({ length: n }, (_, k) => T[(wi + 1 + k) % n]);
  T.set(R);
  return moves;
}
