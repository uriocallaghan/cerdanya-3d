// The sky: a painted gradient and towering cumulus, built once as sprites.
import { vn, hash2 } from './paint.js';

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const smooth = (a, b, v) => { const t = v <= a ? 0 : v >= b ? 1 : (v - a) / (b - a); return t * t * (3 - 2 * t); };

// ---- gradient ---------------------------------------------------------------
export const SKY_LO = -14, SKY_HI = 50; // elevation range the texture covers
const STOPS = [
  [-14, '#cfe0f0'], [-4, '#e6eef2'], [-0.5, '#f7f0da'], [1.2, '#f1f0e0'], [3.2, '#cfe6f3'], [6, '#9dcdf3'],
  [10, '#6aaeee'], [15, '#4a98e6'], [22, '#3f8fe0'], [50, '#2f7bd4'],
];
export function makeSky() {
  const W = 96, H = 640, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(W, H), st = STOPS.map(([e, c]) => [e, hex(c)]);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      // a little wobble so the bands read as brushwork, not as a gradient
      const e = SKY_HI - ((y + 0.5) / H) * (SKY_HI - SKY_LO) + (vn(x * 0.045, y * 0.04) - 0.5) * 1.1 + (vn(x * 0.09 + 9, y * 0.16) - 0.5) * 0.3;
      let k = 0;
      while (k < st.length - 2 && e > st[k + 1][0]) k++;
      const t = Math.max(0, Math.min(1, (e - st[k][0]) / (st[k + 1][0] - st[k][0]))), a = st[k][1], b = st[k + 1][1], o = (y * W + x) * 4;
      // posterise the blend slightly: a few flat washes
      const q = Math.round(t * 5) / 5, tt = t * 0.55 + q * 0.45;
      img.data[o] = a[0] + (b[0] - a[0]) * tt; img.data[o + 1] = a[1] + (b[1] - a[1]) * tt; img.data[o + 2] = a[2] + (b[2] - a[2]) * tt; img.data[o + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return cv;
}
export const SKY_TOP = STOPS[STOPS.length - 1][1], SKY_BOTTOM = STOPS[0][1];

export function makeSun() {
  const S = 512, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d'), g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,250,1)'); g.addColorStop(0.07, 'rgba(255,253,235,1)'); g.addColorStop(0.1, 'rgba(255,246,205,0.72)');
  g.addColorStop(0.28, 'rgba(255,243,200,0.3)'); g.addColorStop(0.6, 'rgba(255,244,214,0.1)'); g.addColorStop(1, 'rgba(255,244,214,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return cv;
}

// ---- cumulus -----------------------------------------------------------------
function blur(src, W, H, r) {
  const out = new Float32Array(W * H), tmp = new Float32Array(W * H), n = 2 * r + 1;
  for (let y = 0; y < H; y++) {
    const o = y * W;
    let s = 0;
    for (let k = -r; k <= r; k++) s += src[o + Math.min(W - 1, Math.max(0, k))];
    for (let x = 0; x < W; x++) { tmp[o + x] = s / n; s += src[o + Math.min(W - 1, x + r + 1)] - src[o + Math.max(0, x - r)]; }
  }
  for (let x = 0; x < W; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[Math.min(H - 1, Math.max(0, k)) * W + x];
    for (let y = 0; y < H; y++) { out[y * W + x] = s / n; s += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x]; }
  }
  return out;
}
const TONES = [hex('#8898d4'), hex('#aebdec'), hex('#dbe4fa'), hex('#ffffff')];
const WARM = hex('#fff6e0');
/**
 * One cumulus, painted as a heap of lit spheres with a flat base.
 * kind: 'tower' (congestus), 'heap' (wide), 'puff' (small, far)
 * lx: −1…1, which side the sun is on.
 */
export function makeCloud(w, h, seed, kind, lx, haze) {
  const R = rng(seed), sph = [];
  const base = h * (kind === 'puff' ? 0.8 : 0.86);
  const add = (x, y, r, z) => { if (r > 2.5) sph.push(x, y, r, z); };
  const billow = (x, y, r, depth, z) => {
    add(x, y, r, z);
    if (depth <= 0 || r < 9) return;
    const n = depth > 1 ? 6 + Math.floor(R() * 3) : 4 + Math.floor(R() * 3);
    for (let i = 0; i < n; i++) {
      const th = -Math.PI * (0.06 + 0.88 * ((i + R() * 0.8) / n)), dist = r * (0.72 + R() * 0.22), cr = r * (0.34 + R() * 0.2);
      billow(x + Math.cos(th) * dist, y + Math.sin(th) * dist * 0.92, cr, depth - 1, z + (R() - 0.3) * r * 0.5);
    }
  };
  if (kind === 'puff') {
    const n = 3 + Math.floor(R() * 3);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, x = w * (0.16 + 0.68 * t), r = h * (0.2 + 0.2 * Math.sin(Math.PI * t) + R() * 0.06);
      billow(x, base - r * 0.5, r, 1, R() * 10);
    }
  } else {
    const n = kind === 'tower' ? 5 : 6;
    const peak = 0.3 + R() * 0.4; // where the tower stands
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, x = w * (0.13 + 0.74 * t + (R() - 0.5) * 0.03);
      const prof = Math.exp(-Math.pow((t - peak) / 0.38, 2));
      const r = Math.min(w * 0.17, h * (0.1 + 0.13 * prof + R() * 0.03));
      billow(x, base - r * 0.55, r, 2, R() * 12);
    }
    // the towers
    const towers = kind === 'tower' ? 2 : 1;
    for (let k = 0; k < towers; k++) {
      let x = w * (0.13 + 0.74 * (peak + (k ? (R() < 0.5 ? -0.2 : 0.2) : 0))), r = Math.min(w * 0.19, h * (kind === 'tower' ? 0.24 : 0.18) * (k ? 0.75 : 1));
      let y = base - r * 1.25;
      const topLimit = h * (k ? 0.3 : 0.06);
      for (let s = 0; s < 7; s++) {
        if (y - r < topLimit) { r = Math.max(8, y - topLimit); if (r < 14) break; }
        x = Math.max(r * 1.8, Math.min(w - r * 1.8, x));
        // each storey is two or three billows side by side: a turret, not a stack of balls
        const m = s < 4 ? 3 : 2, span = r * (0.95 - s * 0.08);
        for (let j = 0; j < m; j++) {
          const o = m === 1 ? 0 : (j / (m - 1) - 0.5) * 2 * span + (R() - 0.5) * r * 0.3;
          billow(x + o, y + Math.abs(o) * 0.35 + (R() - 0.5) * r * 0.2, r * (0.78 + R() * 0.3) * (j === 1 || m === 2 ? 1 : 0.86), 2, 20 + s * 4 + R() * 8);
        }
        y -= r * (0.72 + R() * 0.22); x += (R() - 0.5) * r * 0.8; r *= 0.82 + R() * 0.1;
      }
    }
  }
  // ---- raster: the heap as a height field + distance to its edge ------------
  const N = w * h, zb = new Float32Array(N), sd = new Float32Array(N).fill(-1e9);
  for (let i = 0; i < sph.length; i += 4) {
    const cx = sph[i], cy = sph[i + 1], r = sph[i + 2], zc = sph[i + 3], r2 = r * r;
    const x0 = Math.max(0, Math.floor(cx - r - 2)), x1 = Math.min(w - 1, Math.ceil(cx + r + 2));
    const y0 = Math.max(0, Math.floor(cy - r - 2)), y1 = Math.min(h - 1, Math.ceil(cy + r + 2));
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx, d2 = dx * dx + dy * dy, p = y * w + x;
        const e = r - Math.sqrt(d2);
        if (e > sd[p]) sd[p] = e;
        if (d2 < r2) { const z = zc + Math.sqrt(r2 - d2); if (z > zb[p]) zb[p] = z; }
      }
    }
  }
  // soften the creases a little, and find the hollows between the billows
  const zs = blur(blur(zb, w, h, 2), w, h, 2), zl = blur(blur(zb, w, h, Math.max(4, Math.round(w / 44))), w, h, Math.max(4, Math.round(w / 44)));
  const lit = new Float32Array(N);
  const ll = Math.hypot(lx * 0.62, 0.72, 0.5), Lx = (lx * 0.62) / ll, Ly = -0.72 / ll, Lz = 0.5 / ll;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (sd[p] < -0.5) continue;
      const gx = (zs[p + 1] - zs[p - 1]) * 0.5, gy = (zs[p + w] - zs[p - w]) * 0.5, inv = 1 / Math.hypot(gx, gy, 1);
      lit[p] = (-gx * Lx - gy * Ly + Lz) * inv - Math.max(0, Math.min(1, (zl[p] - zb[p]) / (w * 0.04))) * 0.5;
    }
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(w, h), D = img.data;
  const bodyH = base - h * 0.05;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (sd[p] < -0.5) continue;
      const wob = base + Math.sin(x * 0.045 + seed) * 2.5 + (vn(x * 0.03 + seed, 3) - 0.5) * 7;
      let a = Math.min(1, sd[p] + 0.5) * (1 - smooth(wob - 2, wob + 7, y));
      if (a <= 0.003) continue;
      // light from above and from the sun's side; undersides fall into blue-lilac
      const under = smooth(base - bodyH * 0.46, base + 2, y);
      let v = lit[p] * 0.44 + 0.55 - under * 0.52 + (vn(x * 0.07 + seed * 3, y * 0.07) - 0.5) * 0.1 + (vn(x * 0.31, y * 0.31 + seed) - 0.5) * 0.04;
      const t1 = smooth(0.17, 0.215, v), t2 = smooth(0.35, 0.39, v), t3 = smooth(0.52, 0.555, v);
      const o = p * 4;
      for (let k = 0; k < 3; k++) {
        let c = TONES[0][k] + (TONES[1][k] - TONES[0][k]) * t1;
        c += (TONES[2][k] - c) * t2;
        c += (TONES[3][k] - c) * t3;
        if (haze) c += (WARM[k] - c) * haze;
        D[o + k] = c;
      }
      D[o + 3] = a * 255 * (haze ? 1 - haze * 0.35 : 1);
    }
  ctx.putImageData(img, 0, 0);
  return cv;
}

/**
 * The cloud field over 360°: three layers, far → near.
 * Each cloud: { cv, az (deg), base (deg elevation of its flat base), wd (width in degrees) }.
 */
export function makeClouds(sunAz, quality, seed0 = 1) {
  const layers = [];
  const R = rng(977 * seed0 + 5);
  const side = (az) => Math.max(-1, Math.min(1, Math.sin(((sunAz - az) * Math.PI) / 180) * 1.6));
  const q = quality; // 1 phone … 1.5 desktop
  // far bank: small, hazy, sitting on the horizon behind the ranges
  {
    const list = [], n = 13;
    for (let i = 0; i < n; i++) {
      const az = (i + R() * 0.7) * (360 / n), wd = 9 + R() * 9, w = Math.round(wd * 13 * q), h = Math.round(w * (0.34 + R() * 0.16));
      list.push({ cv: makeCloud(w, h, 100 + i * 7 + seed0, 'puff', side(az), 0.42), az, base: 0.6 + R() * 2.4, wd });
    }
    layers.push({ list, drift: 0.012, par: 0.02 });
  }
  // the big towers
  {
    const list = [], n = 5;
    for (let i = 0; i < n; i++) {
      const az = (i + 0.15 + R() * 0.55) * (360 / n), wd = 26 + R() * 10, w = Math.round(wd * 15 * q), h = Math.round(w * (0.74 + R() * 0.16));
      list.push({ cv: makeCloud(w, h, 300 + i * 11 + seed0, 'tower', side(az), 0.1), az, base: 3.2 + R() * 2.6, wd });
    }
    layers.push({ list, drift: 0.022, par: 0.05 });
  }
  // nearer, higher heaps
  {
    const list = [], n = 5;
    for (let i = 0; i < n; i++) {
      const az = (i + 0.55 + R() * 0.5) * (360 / n), wd = 28 + R() * 14, w = Math.round(wd * 13 * q), h = Math.round(w * (0.52 + R() * 0.14));
      list.push({ cv: makeCloud(w, h, 500 + i * 13 + seed0, 'heap', side(az), 0), az, base: 10.5 + R() * 3, wd });
    }
    layers.push({ list, drift: 0.04, par: 0.09 });
  }
  return layers;
}
