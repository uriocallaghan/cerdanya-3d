// Heightfield in local metres + cylindrical-perspective camera + column raycaster.
import { dem, lng2x, lat2y } from './data.mjs';

export async function loadTerrain() {
  const d = await dem('dem');
  const ins = await dem('inset');
  const { w, h } = d;
  const mpp = (156543.03392 * Math.cos((42.42 * Math.PI) / 180)) / 2 ** 11;
  const e = d.e;
  const valid = new Uint8Array(w * h);
  for (let i = 0; i < e.length; i++) valid[i] = e[i] > 300 ? 1 : 0;
  const inside = new Uint8Array(w * h);
  for (let i = 0; i < e.length; i++) inside[i] = ins.e[i] > 300 ? 1 : 0;
  // fill the outside with a diffused continuation + ridged noise (ghost ranges on the horizon)
  const f = new Float32Array(e);
  const wt = new Float32Array(w * h);
  for (let i = 0; i < f.length; i++) wt[i] = valid[i];
  let lvl = [{ f: Float32Array.from(f, (v, i) => v * wt[i]), wt: Float32Array.from(wt), w, h }];
  while (lvl[lvl.length - 1].w > 8) {
    const p = lvl[lvl.length - 1], nw = p.w >> 1, nh = p.h >> 1;
    const nf = new Float32Array(nw * nh), nwt = new Float32Array(nw * nh);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      let s = 0, ww = 0;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) { const i = (y * 2 + dy) * p.w + x * 2 + dx; s += p.f[i]; ww += p.wt[i]; }
      nf[y * nw + x] = s; nwt[y * nw + x] = ww;
    }
    lvl.push({ f: nf, wt: nwt, w: nw, h: nh });
  }
  for (let L = lvl.length - 2; L >= 0; L--) {
    const p = lvl[L], c = lvl[L + 1];
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const i = y * p.w + x;
      if (p.wt[i] >= 0.999) continue;
      const cx = Math.min(c.w - 1, x >> 1), cy = Math.min(c.h - 1, y >> 1);
      const ci = cy * c.w + cx;
      const cv = c.wt[ci] > 0 ? c.f[ci] / c.wt[ci] : 0;
      const a = Math.min(1, p.wt[i]);
      const own = p.wt[i] > 0 ? p.f[i] / p.wt[i] : 0;
      const v = own * a + cv * (1 - a);
      p.f[i] = v; p.wt[i] = 1;
    }
  }
  const fill = lvl[0].f;
  const hash = (x, y) => { let n = x * 374761393 + y * 668265263; n = (n ^ (n >>> 13)) * 1274126177; return ((n ^ (n >>> 16)) >>> 0) / 4294967295; };
  const vnoise = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), dd = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + dd) * u * v;
  };
  // distance to valid (for blending the noise in)
  const dist = new Float32Array(w * h).fill(1e9);
  for (let i = 0; i < f.length; i++) if (valid[i]) dist[i] = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (x > 0) dist[i] = Math.min(dist[i], dist[i - 1] + 1); if (y > 0) dist[i] = Math.min(dist[i], dist[i - w] + 1); }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (x < w - 1) dist[i] = Math.min(dist[i], dist[i + 1] + 1); if (y < h - 1) dist[i] = Math.min(dist[i], dist[i + w] + 1); }
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (valid[i]) continue;
    let r = 0, amp = 1, fr = 1 / 70;
    for (let o = 0; o < 4; o++) { r += amp * (1 - Math.abs(vnoise(x * fr, y * fr) * 2 - 1)); amp *= 0.5; fr *= 2; }
    const k = Math.min(1, dist[i] / 25);
    f[i] = fill[i] * (1 - 0.1 * k) + k * (r - 0.9) * 380 + k * 120;
  }
  return { w, h, mpp, e: f, inside, valid, x0: d.x0, y0: d.y0 };
}

export function makeSampler(T) {
  const { w, h, e, mpp } = T;
  // world metres (X east, Y south) -> height (bilinear)
  return function height(X, Y) {
    let x = X / mpp - 0.5, y = Y / mpp - 0.5;
    if (x < 0) x = 0; if (y < 0) y = 0; if (x > w - 1.001) x = w - 1.001; if (y > h - 1.001) y = h - 1.001;
    const xi = x | 0, yi = y | 0, xf = x - xi, yf = y - yi, i = yi * w + xi;
    const a = e[i], b = e[i + 1], c = e[i + w], d = e[i + w + 1];
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  };
}

export function lngLatToWorld(T, lng, lat) {
  return [(lng2x(lng, 11) - T.x0) * T.mpp, (lat2y(lat, 11) - T.y0) * T.mpp];
}

// Camera: viewer at (X,Y) eye height above ground; cylindrical perspective
// screen x -> azimuth linear, screen y -> tan(elevation) linear.
export function makeCamera(T, height, o) {
  const [cx, cy] = lngLatToWorld(T, o.lng, o.lat);
  const ground = height(cx, cy);
  const eye = ground + o.eyeH;
  const R = 6371000;
  const cam = {
    X: cx, Y: cy, eye, ground, W: o.W, H: o.H,
    az: (o.az * Math.PI) / 180, fx: o.W / ((o.hfov * Math.PI) / 180), fy: 0, cyPix: o.horizon * o.H,
    ve: o.ve, base: o.base,
  };
  cam.fy = cam.fx * o.aniso;
  const ve1 = o.ve1 ?? o.ve, vd0 = o.vd0 ?? 4000, vd1 = o.vd1 ?? 25000;
  cam.veAt = (d) => { let t = (d - vd0) / (vd1 - vd0); t = t < 0 ? 0 : t > 1 ? 1 : t; t = t * t * (3 - 2 * t); return o.ve + (ve1 - o.ve) * t; };
  cam.hEff = (z, d) => (z - cam.base) * cam.veAt(d) + cam.base - (d * d) / (2 * R) * 0.87;
  cam.eye = cam.hEff(ground, 0) + o.eyeH;
  // world -> screen: returns [sx, sy, horizontalDist]
  cam.project = (X, Y, Z) => {
    const dx = X - cam.X, dy = cam.Y - Y; // dy: north
    const d = Math.hypot(dx, dy);
    let a = Math.atan2(dx, dy) - cam.az;
    while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI;
    // perspective in depth along the view axis keeps it cylindrical
    const sx = cam.W / 2 + a * cam.fx;
    const sy = cam.cyPix - ((cam.hEff(Z, d) - cam.eye) / Math.max(d, 1)) * cam.fy;
    return [sx, sy, d];
  };
  return cam;
}

// Column raycast. Returns G-buffer arrays of size W*H:
// dist (m, 0 = sky), wx, wy (world metres), z (height m)
export function raycast(cam, height, opts = {}) {
  const { W, H } = cam;
  const dist = new Float32Array(W * H), wx = new Float32Array(W * H), wy = new Float32Array(W * H), wz = new Float32Array(W * H);
  const dmax = opts.dmax ?? 60000;
  for (let x = 0; x < W; x++) {
    const a = cam.az + (x + 0.5 - W / 2) / cam.fx;
    const sx = Math.sin(a), sy = -Math.cos(a);
    let ymin = H; // first unfilled row from bottom = ymin-1
    let d = opts.dmin ?? 30;
    let pY = null, pD = 0, pZ = 0;
    while (d < dmax && ymin > 0) {
      const X = cam.X + sx * d, Y = cam.Y + sy * d;
      const z = height(X, Y);
      const syp = cam.cyPix - ((cam.hEff(z, d) - cam.eye) / d) * cam.fy;
      if (pY === null) {
        // fill everything below the first sample with the first sample
        const top = Math.max(0, Math.ceil(syp));
        for (let y = top; y < ymin; y++) { const i = y * W + x; dist[i] = d; wx[i] = X; wy[i] = Y; wz[i] = z; }
        ymin = Math.min(ymin, top);
      } else if (syp < ymin - 0.5 + 0.5) {
        const top = Math.max(0, Math.ceil(syp));
        for (let y = ymin - 1; y >= top; y--) {
          // interpolate between previous sample (pY) and current (syp)
          let t = pY === syp ? 1 : (pY - (y + 0.5)) / (pY - syp);
          if (t < 0) t = 0; if (t > 1) t = 1;
          const dd = pD + (d - pD) * t;
          const i = y * W + x;
          dist[i] = dd; wx[i] = cam.X + sx * dd; wy[i] = cam.Y + sy * dd; wz[i] = pZ + (z - pZ) * t;
        }
        ymin = Math.min(ymin, top);
      }
      pY = syp; pD = d; pZ = z;
      d += Math.max(4, d * 0.0025);
    }
  }
  return { dist, wx, wy, wz };
}
