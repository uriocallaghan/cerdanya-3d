// Evenly-spaced streamline hatching (Jobard & Lefer style) on a screen-space line field.
// A layer is described by per-pixel arrays: field (cos2θ, sin2θ), region id, separation.

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// tensor blur of a line field given as unit (dx,dy) arrays with weights
export function lineField(W, H, dx, dy, wgt, radius) {
  const c = new Float32Array(W * H), s = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const a = dx[i], b = dy[i], k = wgt ? wgt[i] : 1;
    c[i] = (a * a - b * b) * k; s[i] = 2 * a * b * k;
  }
  if (radius > 0) { boxBlur(c, W, H, radius); boxBlur(s, W, H, radius); }
  return { c, s };
}

export function boxBlur(a, W, H, r) {
  const tmp = new Float32Array(Math.max(W, H));
  const n = 2 * r + 1;
  for (let y = 0; y < H; y++) {
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += a[y * W + Math.min(W - 1, Math.max(0, x))];
    for (let x = 0; x < W; x++) {
      tmp[x] = acc / n;
      acc += a[y * W + Math.min(W - 1, x + r + 1)] - a[y * W + Math.max(0, x - r)];
    }
    for (let x = 0; x < W; x++) a[y * W + x] = tmp[x];
  }
  for (let x = 0; x < W; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += a[Math.min(H - 1, Math.max(0, y)) * W + x];
    for (let y = 0; y < H; y++) {
      tmp[y] = acc / n;
      acc += a[Math.min(H - 1, y + r + 1) * W + x] - a[Math.max(0, y - r) * W + x];
    }
    for (let y = 0; y < H; y++) a[y * W + x] = tmp[y];
  }
}

// trace evenly spaced streamlines.
// opts: W,H, field {c,s}, region Int32Array (0 = no hatching), sep Float32Array,
//       brk(i0,i1) -> true to break between pixels, seedStep, maxSteps, minLen, dtestK, rnd
export function traceLayer(o) {
  const { W, H, field, region, sep } = o;
  const h = o.step ?? 1.0;
  const dtestK = o.dtestK ?? 0.6;
  const maxSteps = o.maxSteps ?? 900;
  const minLen = o.minLen ?? 5;
  const rnd = o.rnd ?? rng(7);
  const cs = 2; // grid cell size
  const GW = Math.ceil(W / cs) + 1, GH = Math.ceil(H / cs) + 1;
  const head = new Int32Array(GW * GH).fill(-1);
  let px = new Float32Array(1 << 20), py = new Float32Array(1 << 20), nxt = new Int32Array(1 << 20);
  let np = 0;
  const addPt = (x, y) => {
    if (np >= px.length) {
      const n2 = px.length * 2;
      const a = new Float32Array(n2); a.set(px); px = a;
      const b = new Float32Array(n2); b.set(py); py = b;
      const c = new Int32Array(n2); c.set(nxt); nxt = c;
    }
    const gx = (x / cs) | 0, gy = (y / cs) | 0, g = gy * GW + gx;
    px[np] = x; py[np] = y; nxt[np] = head[g]; head[g] = np; np++;
  };
  const near = (x, y, d) => {
    const r = Math.ceil(d / cs), gx = (x / cs) | 0, gy = (y / cs) | 0, d2 = d * d;
    for (let j = Math.max(0, gy - r); j <= Math.min(GH - 1, gy + r); j++)
      for (let i = Math.max(0, gx - r); i <= Math.min(GW - 1, gx + r); i++) {
        for (let k = head[j * GW + i]; k >= 0; k = nxt[k]) {
          const ddx = px[k] - x, ddy = py[k] - y;
          if (ddx * ddx + ddy * ddy < d2) return true;
        }
      }
    return false;
  };
  const dirAt = (x, y, out) => {
    let fx = x - 0.5, fy = y - 0.5;
    if (fx < 0) fx = 0; if (fy < 0) fy = 0; if (fx > W - 1.001) fx = W - 1.001; if (fy > H - 1.001) fy = H - 1.001;
    const xi = fx | 0, yi = fy | 0, xf = fx - xi, yf = fy - yi, i = yi * W + xi;
    const c = field.c[i] * (1 - xf) * (1 - yf) + field.c[i + 1] * xf * (1 - yf) + field.c[i + W] * (1 - xf) * yf + field.c[i + W + 1] * xf * yf;
    const s = field.s[i] * (1 - xf) * (1 - yf) + field.s[i + 1] * xf * (1 - yf) + field.s[i + W] * (1 - xf) * yf + field.s[i + W + 1] * xf * yf;
    const m = Math.hypot(c, s);
    if (m < 1e-6) { out[0] = 1; out[1] = 0; return 0; }
    const a = Math.atan2(s, c) / 2;
    out[0] = Math.cos(a); out[1] = Math.sin(a);
    return m;
  };
  const pix = (x, y) => ((y | 0) * W + (x | 0));
  const inb = (x, y) => x >= 0.5 && y >= 0.5 && x < W - 0.5 && y < H - 0.5;
  const tmp = [0, 0], tmp2 = [0, 0];
  const lines = [];

  // integrate from (x,y) along +/- direction; returns array of points (excluding start)
  const integrate = (x0, y0, sx, sy, reg, own) => {
    const pts = [];
    let x = x0, y = y0, vx = sx, vy = sy;
    let i0 = pix(x, y);
    const ds = sep[i0];
    for (let n = 0; n < maxSteps; n++) {
      dirAt(x, y, tmp);
      if (tmp[0] * vx + tmp[1] * vy < 0) { tmp[0] = -tmp[0]; tmp[1] = -tmp[1]; }
      const mx = x + tmp[0] * h * 0.5, my = y + tmp[1] * h * 0.5;
      if (!inb(mx, my)) break;
      dirAt(mx, my, tmp2);
      if (tmp2[0] * tmp[0] + tmp2[1] * tmp[1] < 0) { tmp2[0] = -tmp2[0]; tmp2[1] = -tmp2[1]; }
      const nx = x + tmp2[0] * h, ny = y + tmp2[1] * h;
      if (!inb(nx, ny)) break;
      const i1 = pix(nx, ny);
      if (region[i1] !== reg) break;
      if (o.brk && o.brk(i0, i1)) break;
      const dsep = sep[i1];
      if (near(nx, ny, dsep * dtestK)) break;
      // self-approach (closed loops)
      if (own.length > 40) {
        let hit = false;
        for (let k = 0; k < own.length - 30; k += 2) {
          const ddx = own[k] - nx, ddy = own[k + 1] - ny;
          if (ddx * ddx + ddy * ddy < dsep * dsep * dtestK * dtestK) { hit = true; break; }
        }
        if (hit) break;
      }
      pts.push(nx, ny); own.push(nx, ny);
      vx = tmp2[0]; vy = tmp2[1];
      x = nx; y = ny; i0 = i1;
    }
    return pts;
  };

  const tryLine = (x, y) => {
    if (!inb(x, y)) return null;
    const i = pix(x, y), reg = region[i];
    if (!reg) return null;
    if (near(x, y, sep[i] * (o.dsepSeedK ?? 0.98))) return null;
    if (!dirAt(x, y, tmp)) return null;
    const sx = tmp[0], sy = tmp[1];
    const own = [x, y];
    const f = integrate(x, y, sx, sy, reg, own);
    const b = integrate(x, y, -sx, -sy, reg, own);
    const n = 1 + (f.length + b.length) / 2;
    if (n * h < minLen) return null;
    const pts = new Float32Array(n * 2);
    let k = 0;
    for (let j = b.length - 2; j >= 0; j -= 2) { pts[k++] = b[j]; pts[k++] = b[j + 1]; }
    pts[k++] = x; pts[k++] = y;
    for (let j = 0; j < f.length; j += 2) { pts[k++] = f[j]; pts[k++] = f[j + 1]; }
    for (let j = 0; j < pts.length; j += 2) addPt(pts[j], pts[j + 1]);
    return pts;
  };

  // initial seeds: jittered grid, shuffled
  const seeds = [];
  const ss = o.seedStep ?? 9;
  for (let y = ss / 2; y < H; y += ss) for (let x = ss / 2; x < W; x += ss) seeds.push(x + (rnd() - 0.5) * ss, y + (rnd() - 0.5) * ss);
  for (let i = seeds.length / 2 - 1; i > 0; i--) {
    const j = (rnd() * (i + 1)) | 0;
    const ax = seeds[i * 2], ay = seeds[i * 2 + 1];
    seeds[i * 2] = seeds[j * 2]; seeds[i * 2 + 1] = seeds[j * 2 + 1]; seeds[j * 2] = ax; seeds[j * 2 + 1] = ay;
  }
  const queue = [];
  let si = 0;
  for (;;) {
    let pts = null;
    if (queue.length) {
      const ln = queue.shift();
      // seed candidates at +/- dsep along the normal, every few points
      const n = ln.length / 2;
      const every = 3;
      for (let j = 0; j < n; j += every) {
        const a = Math.max(0, j - 1), b = Math.min(n - 1, j + 1);
        let tx = ln[b * 2] - ln[a * 2], ty = ln[b * 2 + 1] - ln[a * 2 + 1];
        const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
        const x = ln[j * 2], y = ln[j * 2 + 1];
        const ds = sep[pix(Math.min(W - 1, x), Math.min(H - 1, y))];
        for (const sgn of [1, -1]) {
          const p = tryLine(x - ty * ds * sgn, y + tx * ds * sgn);
          if (p) { lines.push(p); queue.push(p); }
        }
      }
      continue;
    }
    while (si < seeds.length / 2 && !pts) { pts = tryLine(seeds[si * 2], seeds[si * 2 + 1]); si++; }
    if (!pts) break;
    lines.push(pts); queue.push(pts);
  }
  return lines;
}
