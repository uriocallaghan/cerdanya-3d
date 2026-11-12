// Aquarel·la — oblique bird's-eye projection of the valley.
// Pure typed-array code (runs in the browser and in Node for previews).
// screen x = across, screen y = depth·k − elevation·e, drawn front to back
// with a per-column horizon so nearer ground hides what lies behind it.

export function decodeTerrain(rgba, w, h) {
  const elev = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) elev[i] = rgba[i * 4 + 2] > 127 ? (rgba[i * 4] * 256 + rgba[i * 4 + 1]) / 16 : 0;
  return { elev, w, h };
}

/** Separable box blur (clamped edges), in place friendly. */
export function boxBlur(src, w, h, r, passes = 1) {
  let a = src, tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  const n = 2 * r + 1;
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      const o = y * w; let s = 0;
      for (let k = -r; k <= r; k++) s += a[o + Math.min(w - 1, Math.max(0, k))];
      for (let x = 0; x < w; x++) { tmp[o + x] = s / n; s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)]; }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += tmp[Math.min(h - 1, Math.max(0, k)) * w + x];
      for (let y = 0; y < h; y++) { out[y * w + x] = s / n; s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; }
    }
    a = out; if (p < passes - 1) { out = p === 0 ? new Float32Array(w * h) : out; }
  }
  return out;
}

export function bilinear(arr, w, h, x, y) {
  if (x < 0) x = 0; else if (x > w - 1.001) x = w - 1.001;
  if (y < 0) y = 0; else if (y > h - 1.001) y = h - 1.001;
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0;
  return (arr[i] * (1 - fx) + arr[i + 1] * fx) * (1 - fy) + (arr[i + w] * (1 - fx) + arr[i + w + 1] * fx) * fy;
}

/**
 * Build the view. opts: { az (deg, direction we look towards), k, e (px per metre at map scale),
 * width, height (G-buffer px), box: {x0,y0,x1,y1} region of the buffer the terrain must fit in }.
 */
export function buildView(terrain, opts) {
  const { elev, w, h } = terrain;
  const az = (opts.az * Math.PI) / 180, k = opts.k, e = opts.e, H0 = 1000;
  const Rx = Math.cos(az), Ry = Math.sin(az);      // screen-right in map px
  const Fx = -Math.sin(az), Fy = Math.cos(az);     // towards the viewer in map px
  const cx = w / 2, cy = h / 2;
  // extents of the territory in view space
  let a0 = 1e9, a1 = -1e9, v0 = 1e9, v1 = -1e9, d0 = 1e9, d1 = -1e9;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const z = elev[y * w + x]; if (z < 100) continue;
    const a = (x - cx) * Rx + (y - cy) * Ry, d = (x - cx) * Fx + (y - cy) * Fy, v = d * k - (z - H0) * e;
    if (a < a0) a0 = a; if (a > a1) a1 = a; if (v < v0) v0 = v; if (v > v1) v1 = v; if (d < d0) d0 = d; if (d > d1) d1 = d;
  }
  const B = opts.box, GW = opts.width, GH = opts.height;
  const s = Math.min((B.x1 - B.x0) / (a1 - a0), (B.y1 - B.y0) / (v1 - v0));
  const ox = (B.x0 + B.x1) / 2 - (s * (a0 + a1)) / 2;
  const oy = B.y1 - s * v1;                          // sit on the bottom of the box
  const view = { az: opts.az, k, e, s, ox, oy, cx, cy, Rx, Ry, Fx, Fy, H0, GW, GH, w, h };
  view.top = oy + s * v0;
  // per-pixel depth (NaN = no ground)
  const depth = new Float32Array(GW * GH).fill(NaN);
  const ridge = new Float32Array(GW * GH);          // strength of the occlusion edge here
  const skyline = new Float32Array(GW).fill(GH);
  const rim = new Float32Array(GW).fill(-1);            // the near edge of the ground
  const step = 0.5 / s;
  for (let X = 0; X < GW; X++) {
    const a = (X + 0.5 - ox) / s;
    if (a < a0 - 2 || a > a1 + 2) continue;
    let ymin = GH, lastVisD = NaN, prevY = NaN, prevD = NaN, prevIn = false, first = true;
    for (let d = d1 + 1; d >= d0 - 1; d -= step) {
      const mx = cx + a * Rx + d * Fx, my = cy + a * Ry + d * Fy;
      if (mx < 1 || my < 1 || mx > w - 2 || my > h - 2) { prevIn = false; continue; }
      // nearest of the 4 texels decides inside/outside so the rim stays crisp
      if (elev[Math.round(my) * w + Math.round(mx)] < 100) { prevIn = false; continue; }
      const i00 = (my | 0) * w + (mx | 0);
      if (elev[i00] < 100 || elev[i00 + 1] < 100 || elev[i00 + w] < 100 || elev[i00 + w + 1] < 100) { prevIn = false; continue; }
      const z = bilinear(elev, w, h, mx, my);
      const y = oy + s * (d * k - (z - H0) * e);
      if (y < ymin) {
        const contiguous = prevIn && prevY >= ymin - 1e-3 && prevY > y;
        const yTop = Math.max(0, Math.ceil(y)), yBot = prevIn ? Math.min(GH - 1, Math.ceil(ymin) - 1) : Math.min(GH - 1, yTop);
        for (let yy = yTop; yy <= yBot; yy++) {
          const t = contiguous ? (yy - y) / (prevY - y) : 0;
          depth[yy * GW + X] = d + t * (prevD - d);
        }
        if (!Number.isNaN(lastVisD) && lastVisD - d > 3.5 && yBot >= 0 && yBot < GH) ridge[yBot * GW + X] = Math.min(1, (lastVisD - d) / 40);
        if (first) { rim[X] = y; first = false; }
        ymin = y; lastVisD = d;
      }
      prevY = y; prevD = d; prevIn = true;
    }
    skyline[X] = ymin;
  }
  view.depth = depth; view.ridge = ridge; view.skyline = skyline; view.rim = rim; view.d0 = d0; view.d1 = d1;
  return view;
}

/** Map px → sheet (G-buffer) px, using the true elevation there. */
export function project(view, terrain, mx, my) {
  const z = Math.max(bilinear(terrain.elev, terrain.w, terrain.h, mx, my), 0);
  const a = (mx - view.cx) * view.Rx + (my - view.cy) * view.Ry, d = (mx - view.cx) * view.Fx + (my - view.cy) * view.Fy;
  return { x: view.ox + view.s * a, y: view.oy + view.s * (d * view.k - (z - view.H0) * view.e), d, z };
}

/** Is that map point visible (not hidden behind nearer ground)? */
export function visible(view, p) {
  const X = Math.round(p.x - 0.5), Y = Math.round(p.y);
  if (X < 0 || Y < 0 || X >= view.GW || Y >= view.GH) return false;
  for (let dy = -2; dy <= 2; dy++) { const dd = view.depth[Math.min(view.GH - 1, Math.max(0, Y + dy)) * view.GW + X]; if (Math.abs(dd - p.d) < 6) return true; }
  return false;
}

/** Sheet px (+depth) → map px. */
export function unproject(view, X, d) {
  const a = (X + 0.5 - view.ox) / view.s;
  return { x: view.cx + a * view.Rx + d * view.Fx, y: view.cy + a * view.Ry + d * view.Fy };
}
