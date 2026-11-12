// Small raster helpers for the gouache painter. Everything works on flat
// Float32Array planes of W×H so the whole mosaic is processed in one piece
// (no tile seams).
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const hex = (h) => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];
export const mix = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** Deterministic PRNG (mulberry32) so the painting is reproducible. */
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

/** Mosaic of XYZ tiles as raw RGBA. Missing tiles stay transparent. */
export async function mosaic(dir, z, x0, x1, y0, y1) {
  const W = (x1 - x0 + 1) * 256,
    H = (y1 - y0 + 1) * 256,
    comps = [];
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++) {
      const p = path.join(dir, String(z), String(x), `${y}.webp`);
      if (fs.existsSync(p))
        comps.push({ input: p, left: (x - x0) * 256, top: (y - y0) * 256 });
    }
  const data = await sharp({
    create: {
      width: W,
      height: H,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(comps)
    .raw()
    .toBuffer();
  return { data, W, H };
}

/** Separable box blur, radius r (window 2r+1), edges clamped. */
export function box(src, W, H, r, out = new Float32Array(W * H)) {
  if (r <= 0) {
    out.set(src);
    return out;
  }
  const tmp = new Float32Array(W * H),
    n = 2 * r + 1;
  for (let y = 0; y < H; y++) {
    const o = y * W;
    let s = 0;
    for (let k = -r; k <= r; k++) s += src[o + clamp(k, 0, W - 1)];
    for (let x = 0; x < W; x++) {
      tmp[o + x] = s / n;
      const a = x - r,
        b = x + r + 1;
      s += src[o + (b > W - 1 ? W - 1 : b)] - src[o + (a < 0 ? 0 : a)];
    }
  }
  const col = new Float32Array(H);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) col[y] = tmp[y * W + x];
    let s = 0;
    for (let k = -r; k <= r; k++) s += col[clamp(k, 0, H - 1)];
    for (let y = 0; y < H; y++) {
      out[y * W + x] = s / n;
      const a = y - r,
        b = y + r + 1;
      s += col[b > H - 1 ? H - 1 : b] - col[a < 0 ? 0 : a];
    }
  }
  return out;
}
/** Three box passes ≈ gaussian. */
export function blur(src, W, H, r) {
  return box(box(box(src, W, H, r), W, H, r), W, H, r);
}

/** Bilinear resample of a plane to another size (pixel-centre aligned). */
export function resample(src, sw, sh, W, H) {
  const out = new Float32Array(W * H),
    fx = sw / W,
    fy = sh / H;
  for (let y = 0; y < H; y++) {
    const v = clamp((y + 0.5) * fy - 0.5, 0, sh - 1),
      y0 = Math.floor(v),
      y1 = Math.min(sh - 1, y0 + 1),
      ty = v - y0;
    for (let x = 0; x < W; x++) {
      const u = clamp((x + 0.5) * fx - 0.5, 0, sw - 1),
        x0 = Math.floor(u),
        x1 = Math.min(sw - 1, x0 + 1),
        tx = u - x0;
      const a = src[y0 * sw + x0],
        b = src[y0 * sw + x1],
        c = src[y1 * sw + x0],
        d = src[y1 * sw + x1];
      out[y * W + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
    }
  }
  return out;
}

/** Smooth value noise in −1..1 with lattice spacing `cell` px, `oct` octaves. */
export function noise(W, H, cell, seed, oct = 1) {
  const out = new Float32Array(W * H);
  let amp = 1,
    total = 0;
  for (let o = 0; o < oct; o++) {
    const c = cell / 2 ** o,
      gw = Math.ceil(W / c) + 2,
      gh = Math.ceil(H / c) + 2,
      g = new Float32Array(gw * gh),
      r = rng(seed + o * 101);
    for (let i = 0; i < g.length; i++) g[i] = r() * 2 - 1;
    for (let y = 0; y < H; y++) {
      const v = y / c,
        y0 = Math.floor(v),
        ty = v - y0,
        sy = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < W; x++) {
        const u = x / c,
          x0 = Math.floor(u),
          tx = u - x0,
          sx = tx * tx * (3 - 2 * tx),
          i = y0 * gw + x0;
        const a = g[i],
          b = g[i + 1],
          cc = g[i + gw],
          d = g[i + gw + 1];
        out[y * W + x] +=
          amp * ((a + (b - a) * sx) * (1 - sy) + (cc + (d - cc) * sx) * sy);
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/**
 * Kuwahara filter with eight overlapping square sub-windows (four corners
 * and four edge-centred). Each pixel takes the mean colour of the calmest
 * sub-window, which flattens texture into dabs while keeping edges crisp.
 * Implemented with box means sampled at offsets, so it is O(pixels).
 */
export function kuwahara(R, G, B, W, H, r) {
  const n = W * H,
    Y = new Float32Array(n),
    Y2 = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const y = 0.299 * R[i] + 0.587 * G[i] + 0.114 * B[i];
    Y[i] = y;
    Y2[i] = y * y;
  }
  const h = r >> 1 || 1; // sub-window half size
  const mR = box(R, W, H, h),
    mG = box(G, W, H, h),
    mB = box(B, W, H, h),
    mY = box(Y, W, H, h),
    mY2 = box(Y2, W, H, h);
  const offs = [
    [-h, -h],
    [h, -h],
    [-h, h],
    [h, h],
    [0, -h],
    [0, h],
    [-h, 0],
    [h, 0],
  ];
  const oR = new Float32Array(n),
    oG = new Float32Array(n),
    oB = new Float32Array(n);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let best = Infinity,
        bi = 0;
      for (let k = 0; k < 8; k++) {
        const xx = clamp(x + offs[k][0], 0, W - 1),
          yy = clamp(y + offs[k][1], 0, H - 1),
          j = yy * W + xx,
          v = mY2[j] - mY[j] * mY[j];
        if (v < best) {
          best = v;
          bi = j;
        }
      }
      const i = y * W + x;
      oR[i] = mR[bi];
      oG[i] = mG[bi];
      oB[i] = mB[bi];
    }
  return [oR, oG, oB];
}

export async function saveJpeg(R, G, B, A, W, H, file, opts = {}) {
  const buf = Buffer.alloc(W * H * 3),
    bg = opts.bg ?? [110, 160, 220];
  for (let i = 0; i < W * H; i++) {
    const a = A ? A[i] / 255 : 1;
    buf[i * 3] = clamp(R[i] * a + bg[0] * (1 - a), 0, 255);
    buf[i * 3 + 1] = clamp(G[i] * a + bg[1] * (1 - a), 0, 255);
    buf[i * 3 + 2] = clamp(B[i] * a + bg[2] * (1 - a), 0, 255);
  }
  let img = sharp(buf, { raw: { width: W, height: H, channels: 3 } });
  if (opts.crop) img = img.extract(opts.crop);
  if (opts.width) img = img.resize(opts.width);
  await img.jpeg({ quality: 90 }).toFile(file);
}
