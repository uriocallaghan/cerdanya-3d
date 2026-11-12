// Adaptive triangulation of a height field: greedy, error-driven insertion (Garland & Heckbert 1995,
// the idea behind "delatin") into a constrained Delaunay triangulation.
//
// Every vertex sits on the integer sample lattice, so the orientation and in-circle predicates are exact
// in double precision (coordinates < 2^11, the largest intermediate product stays far below 2^53).
// The triangulation is kept with Bowyer–Watson cavities; constrained edges (the cut outline of the sheet)
// stop a cavity from growing through them, so the outline survives the refinement untouched.

const orient = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

function inCircle(ax, ay, bx, by, cx, cy, px, py) {
  const adx = ax - px, ady = ay - py, bdx = bx - px, bdy = by - py, cdx = cx - px, cdy = cy - py;
  return (adx * adx + ady * ady) * (bdx * cdy - cdx * bdy)
    - (bdx * bdx + bdy * bdy) * (adx * cdy - cdx * ady)
    + (cdx * cdx + cdy * cdy) * (adx * bdy - bdx * ady);
}

export class Tin {
  /**
   * @param {number} W lattice width  @param {number} H lattice height
   * @param {Float32Array} z heights on the lattice
   * @param {Uint8Array} weight 1 where the approximation error counts (inside the sheet), 0 elsewhere
   * @param {number} sizeBias metres of pretend error per lattice unit of facet size, strongest at the facet's middle:
   *   keeps flat ground from becoming one enormous facet
   */
  constructor(W, H, z, weight, sizeBias = 0) {
    this.W = W; this.H = H; this.z = z; this.weight = weight; this.sizeBias = sizeBias;
    this.xs = []; this.ys = [];
    const cap = 1 << 16;
    this.V = new Int32Array(cap * 3); this.N = new Int32Array(cap * 3); this.C = new Uint8Array(cap * 3);
    this.alive = new Uint8Array(cap); this.ver = new Uint32Array(cap); this.mark = new Uint32Array(cap);
    this.candX = new Int32Array(cap); this.candY = new Int32Array(cap);
    this.nTri = 0; this.free = []; this.stamp = 0; this.aliveCount = 0;
    this.heapE = []; this.heapT = []; this.heapV = [];
    this.last = 0;
    const a = this.addVertex(0, 0), b = this.addVertex(W - 1, 0), c = this.addVertex(W - 1, H - 1), d = this.addVertex(0, H - 1);
    const t0 = this.alloc(a, b, c), t1 = this.alloc(a, c, d);
    this.N.set([-1, -1, t1], t0 * 3); this.N.set([t0, -1, -1], t1 * 3);
    this.scan(t0); this.scan(t1);
  }

  addVertex(x, y) { this.xs.push(x); this.ys.push(y); return this.xs.length - 1; }

  grow() {
    const g = (a, C) => { const b = new C(a.length * 2); b.set(a); return b; };
    this.V = g(this.V, Int32Array); this.N = g(this.N, Int32Array); this.C = g(this.C, Uint8Array);
    this.alive = g(this.alive, Uint8Array); this.ver = g(this.ver, Uint32Array); this.mark = g(this.mark, Uint32Array);
    this.candX = g(this.candX, Int32Array); this.candY = g(this.candY, Int32Array);
  }

  alloc(a, b, c) {
    let t;
    if (this.free.length) t = this.free.pop();
    else { if (this.nTri === this.alive.length) this.grow(); t = this.nTri++; }
    this.V[t * 3] = a; this.V[t * 3 + 1] = b; this.V[t * 3 + 2] = c;
    this.N[t * 3] = this.N[t * 3 + 1] = this.N[t * 3 + 2] = -1;
    this.C[t * 3] = this.C[t * 3 + 1] = this.C[t * 3 + 2] = 0;
    this.alive[t] = 1; this.ver[t]++; this.aliveCount++;
    return t;
  }

  // ---- priority queue (lazy deletion: an entry is stale when its triangle's version moved on) ----
  push(e, t) {
    const E = this.heapE, T = this.heapT, Vv = this.heapV;
    let i = E.length; E.push(e); T.push(t); Vv.push(this.ver[t]);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (E[p] >= E[i]) break;
      [E[p], E[i]] = [E[i], E[p]]; [T[p], T[i]] = [T[i], T[p]]; [Vv[p], Vv[i]] = [Vv[i], Vv[p]]; i = p;
    }
  }
  pop() {
    const E = this.heapE, T = this.heapT, Vv = this.heapV;
    while (E.length) {
      const e = E[0], t = T[0], v = Vv[0], n = E.length - 1;
      E[0] = E[n]; T[0] = T[n]; Vv[0] = Vv[n]; E.pop(); T.pop(); Vv.pop();
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < n && E[l] > E[m]) m = l;
        if (r < n && E[r] > E[m]) m = r;
        if (m === i) break;
        [E[m], E[i]] = [E[i], E[m]]; [T[m], T[i]] = [T[i], T[m]]; [Vv[m], Vv[i]] = [Vv[i], Vv[m]]; i = m;
      }
      if (this.alive[t] && this.ver[t] === v) return { e, t };
    }
    return null;
  }
  /** Find the lattice sample the triangle's plane misses by most, and queue it. */
  scan(t) {
    const { xs, ys, V, W, z, weight } = this;
    const a = V[t * 3], b = V[t * 3 + 1], c = V[t * 3 + 2];
    const ax = xs[a], ay = ys[a], bx = xs[b], by = ys[b], cx = xs[c], cy = ys[c];
    const area = orient(ax, ay, bx, by, cx, cy);
    if (area <= 0) return;
    const za = z[ay * W + ax], zb = z[by * W + bx], zc = z[cy * W + cx];
    const x0 = Math.min(ax, bx, cx), x1 = Math.max(ax, bx, cx), y0 = Math.min(ay, by, cy), y1 = Math.max(ay, by, cy);
    let best = 0, bxs = -1, bys = -1;
    const bias = (this.sizeBias * 3 * Math.sqrt(area / 2)) / area;
    for (let y = y0; y <= y1; y++) {
      // barycentric weights are affine in x: step them along the row
      let w0 = orient(bx, by, cx, cy, x0, y), w1 = orient(cx, cy, ax, ay, x0, y), w2 = orient(ax, ay, bx, by, x0, y);
      const d0 = -(cy - by), d1 = -(ay - cy), d2 = -(by - ay);
      let row = y * W + x0;
      for (let x = x0; x <= x1; x++, w0 += d0, w1 += d1, w2 += d2, row++) {
        if (w0 < 0 || w1 < 0 || w2 < 0 || !weight[row]) continue;
        const e = Math.abs((w0 * za + w1 * zb + w2 * zc) / area - z[row]) + bias * Math.min(w0, w1, w2);
        if (e > best) { best = e; bxs = x; bys = y; }
      }
    }
    if (bxs < 0 || (bxs === ax && bys === ay) || (bxs === bx && bys === by) || (bxs === cx && bys === cy)) return;
    this.candX[t] = bxs; this.candY[t] = bys;
    this.push(best, t);
  }

  locate(px, py, t) {
    const { xs, ys, V, N } = this;
    if (!this.alive[t]) { t = 0; while (!this.alive[t]) t++; }
    for (let guard = 0; guard < 1e6; guard++) {
      let moved = false;
      for (let i = 0; i < 3; i++) {
        const a = V[t * 3 + i], b = V[t * 3 + (i + 1) % 3];
        if (orient(xs[a], ys[a], xs[b], ys[b], px, py) < 0) { t = N[t * 3 + i]; moved = true; break; }
      }
      if (t < 0) throw new Error(`point ${px},${py} is outside the triangulation`);
      if (!moved) return t;
    }
    throw new Error('locate did not terminate');
  }

  /** Insert a lattice point; returns its vertex index (an existing one if the point is already a vertex). */
  insert(px, py, hint = this.last) {
    const { xs, ys } = this;
    const t = this.locate(px, py, hint);
    let V = this.V, N = this.N, C = this.C;
    let onEdge = -1;
    for (let i = 0; i < 3; i++) {
      const a = V[t * 3 + i], b = V[t * 3 + (i + 1) % 3];
      if (xs[a] === px && ys[a] === py) return a;
      if (orient(xs[a], ys[a], xs[b], ys[b], px, py) === 0) onEdge = i;
    }
    const stamp = ++this.stamp, mark = this.mark;
    const cavity = [t]; mark[t] = stamp;
    let sa = -1, sb = -1, splitCon = 0;
    if (onEdge >= 0) {
      sa = V[t * 3 + onEdge]; sb = V[t * 3 + (onEdge + 1) % 3]; splitCon = C[t * 3 + onEdge];
      const u = N[t * 3 + onEdge];
      if (u >= 0) { cavity.push(u); mark[u] = stamp; }
    }
    const rim = []; // a, b, outer triangle, constrained
    for (let k = 0; k < cavity.length; k++) {
      const c = cavity[k];
      for (let i = 0; i < 3; i++) {
        const a = V[c * 3 + i], b = V[c * 3 + (i + 1) % 3];
        if ((a === sa && b === sb) || (a === sb && b === sa)) continue;
        const u = N[c * 3 + i];
        if (u >= 0 && mark[u] === stamp) continue;
        if (u >= 0 && !C[c * 3 + i]) {
          const u0 = V[u * 3], u1 = V[u * 3 + 1], u2 = V[u * 3 + 2];
          if (inCircle(xs[u0], ys[u0], xs[u1], ys[u1], xs[u2], ys[u2], px, py) > 0) { mark[u] = stamp; cavity.push(u); continue; }
        }
        rim.push(a, b, u, C[c * 3 + i]);
      }
    }
    for (const c of cavity) { this.alive[c] = 0; this.ver[c]++; this.aliveCount--; this.free.push(c); }
    const pn = this.addVertex(px, py);
    const byStart = new Map(), byEnd = new Map(), made = [];
    for (let k = 0; k < rim.length; k += 4) {
      const a = rim[k], b = rim[k + 1], u = rim[k + 2];
      if (u >= 0 && mark[u] === stamp) continue; // swallowed later through another edge
      const nt = this.alloc(a, b, pn);
      V = this.V; N = this.N; C = this.C;
      N[nt * 3] = u; C[nt * 3] = rim[k + 3];
      if (u >= 0) for (let j = 0; j < 3; j++) if (V[u * 3 + j] === b && V[u * 3 + (j + 1) % 3] === a) N[u * 3 + j] = nt;
      byStart.set(a, nt); byEnd.set(b, nt); made.push(nt);
    }
    for (const nt of made) {
      const a = V[nt * 3], b = V[nt * 3 + 1];
      N[nt * 3 + 1] = byStart.has(b) ? byStart.get(b) : -1;
      N[nt * 3 + 2] = byEnd.has(a) ? byEnd.get(a) : -1;
      C[nt * 3 + 1] = splitCon && (b === sa || b === sb) ? 1 : 0;
      C[nt * 3 + 2] = splitCon && (a === sa || a === sb) ? 1 : 0;
    }
    for (const nt of made) this.scan(nt);
    this.last = made[0];
    return pn;
  }

  /** One greedy step: split the worst triangle at its worst sample. Returns the error that was fixed (0 = done). */
  refine() {
    const top = this.pop();
    if (!top) return 0;
    this.insert(this.candX[top.t], this.candY[top.t], top.t);
    return top.e;
  }

  /** Directed edge set "a,b" of the live triangles. */
  edgeSet() {
    const s = new Set(), V = this.V;
    for (let t = 0; t < this.nTri; t++) if (this.alive[t]) for (let i = 0; i < 3; i++) s.add(V[t * 3 + i] * 65536 + V[t * 3 + (i + 1) % 3]);
    return s;
  }

  /** Mark the edges of a closed vertex loop as constrained (they must already be edges). */
  constrain(loop) {
    const want = new Set();
    for (let i = 0; i < loop.length; i++) { const a = loop[i], b = loop[(i + 1) % loop.length]; want.add(a * 65536 + b); want.add(b * 65536 + a); }
    const V = this.V; let n = 0;
    for (let t = 0; t < this.nTri; t++) if (this.alive[t]) for (let i = 0; i < 3; i++) {
      if (want.has(V[t * 3 + i] * 65536 + V[t * 3 + (i + 1) % 3])) { this.C[t * 3 + i] = 1; n++; }
    }
    return n / 2;
  }

  /** Live triangles as vertex triples. */
  triangles() {
    const out = [];
    for (let t = 0; t < this.nTri; t++) if (this.alive[t]) out.push(this.V[t * 3], this.V[t * 3 + 1], this.V[t * 3 + 2]);
    return out;
  }
}
