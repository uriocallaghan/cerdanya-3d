// The brush: a small atlas of stroke shapes made in code. Eight shapes, each 256x64:
//   R = how much paint (alpha), G/B = slope of the paint's surface along / across the stroke (0.5 = flat),
//   A = a per-bristle tint so one stroke is never one flat colour.
export const CELL_W = 256, CELL_H = 64, ROWS = 8;

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// hw(u): half width 0..1 · s(v)/e(v): where the paint starts/ends (v = -1..1 across) · rag: how torn the two ends are
// dry: dry-brush gaps · soft: edge softness · thick: paint body
const SHAPES = [
  /* 0 long   */ { nb: 30, hw: (u) => 0.8 + 0.12 * Math.sin(Math.PI * u), s: (v) => 0.04 + 0.07 * v * v, e: (v) => 0.94 - 0.1 * v * v, ragS: 0.04, ragE: 0.2, dry: 0.55, soft: 0.1, thick: 1 },
  /* 1 dab    */ { nb: 22, hw: (u) => 0.94 * Math.pow(Math.max(0, 1 - (2 * u - 1) ** 2 * 0.96), 0.42), s: () => 0.03, e: () => 0.97, ragS: 0.02, ragE: 0.05, dry: 0.12, soft: 0.08, thick: 1.15 },
  /* 2 dry    */ { nb: 34, hw: () => 0.84, s: (v) => 0.05 + 0.1 * v * v, e: (v) => 0.9 - 0.14 * v * v, ragS: 0.12, ragE: 0.3, dry: 1.25, soft: 0.1, thick: 0.75, gaps: 0.3 },
  /* 3 comma  */ { nb: 24, hw: (u) => (u < 0.22 ? 0.9 * Math.sqrt(Math.sin((Math.PI * u) / 0.44)) : 0.9 * Math.pow(1 - (u - 0.22) / 0.78, 0.75) + 0.05), s: () => 0.03, e: () => 0.97, ragS: 0.02, ragE: 0.1, dry: 0.4, soft: 0.1, thick: 1.1, bend: 0.13 },
  /* 4 flat   */ { nb: 26, hw: () => 0.86, s: () => 0.05, e: () => 0.95, ragS: 0.03, ragE: 0.06, dry: 0.25, soft: 0.07, thick: 0.95 },
  /* 5 dot    */ { nb: 14, hw: (u) => 0.92 * Math.sqrt(Math.max(0, 1 - ((u - 0.5) / 0.46) ** 2)), s: () => 0.02, e: () => 0.98, ragS: 0.01, ragE: 0.02, dry: 0, soft: 0.12, thick: 1.3 },
  /* 6 fir    */ { nb: 16, hw: (u) => (u < 0.1 ? 0.45 + 0.5 * (u / 0.1) : 0.95 * Math.pow(1 - (u - 0.1) / 0.9, 0.9)) * (0.8 + 0.2 * Math.pow(1 - ((u * 3.3 + 0.2) % 1), 1.5)) + 0.03, s: () => 0.03, e: () => 0.985, ragS: 0.05, ragE: 0.03, dry: 0.2, soft: 0.12, thick: 0.9, bend: 0.035 },
  /* 7 wash   */ { nb: 20, hw: () => 0.92, s: (v) => 0.03 + 0.1 * v * v, e: (v) => 0.97 - 0.1 * v * v, ragS: 0.05, ragE: 0.1, dry: 0.3, soft: 0.42, thick: 0.6 },
];

export function makeAtlas() {
  const W = CELL_W, H = CELL_H, px = new Uint8Array(W * H * ROWS * 4);
  const R = rng(1974);
  const alpha = new Float32Array(W * H), height = new Float32Array(W * H), tint = new Float32Array(W * H);
  SHAPES.forEach((S, row) => {
    const nb = S.nb + 2;
    const load = new Float32Array(nb), rs = new Float32Array(nb), re = new Float32Array(nb), tn = new Float32Array(nb), ph = new Float32Array(nb);
    let l = 0.7;
    for (let j = 0; j < nb; j++) {
      l = clamp(l + (R() - 0.5) * 0.5, 0.3, 1); load[j] = l;
      rs[j] = R() * S.ragS; re[j] = R() * R() * S.ragE; tn[j] = R(); ph[j] = R() * 100;
    }
    // smooth 1-D noise per bristle, for the dry gaps
    const gapNoise = new Float32Array(nb * 64); for (let k = 0; k < gapNoise.length; k++) gapNoise[k] = R();
    const noise = (j, u) => { const x = u * 11 + ph[j], i = Math.floor(x), f = x - i, a = gapNoise[j * 64 + (i & 63)], b = gapNoise[j * 64 + ((i + 1) & 63)]; return a + (b - a) * f * f * (3 - 2 * f); };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W, v0 = (y + 0.5) / H;
      const bend = (S.bend ?? 0) * Math.sin(u * 2.6) * (1 - u * 0.4) - (S.bend ?? 0) * 0.3;
      const hw = Math.max(1e-3, S.hw(u)) * 0.46;
      const vv = (v0 - 0.5 - bend) / hw;                        // -1..1 across the stroke
      const k = y * W + x;
      if (Math.abs(vv) >= 1) { alpha[k] = 0; height[k] = 0; tint[k] = 0.5; continue; }
      const b = (vv * 0.5 + 0.5) * S.nb + 1, j = Math.floor(b), f = b - j, w = f * f * (3 - 2 * f);
      const lerp = (arr) => arr[j] + (arr[j + 1] - arr[j]) * w;
      const su = S.s(vv) + lerp(rs), eu = S.e(vv) - lerp(re), ld = lerp(load);
      let a = sstep(su - 0.012, su + 0.02, u) * (1 - sstep(eu - 0.035, eu + 0.012, u));
      a *= 1 - sstep(1 - S.soft, 1, Math.abs(vv));
      // dry brush: bristles that ran out of paint skip, more so towards the end
      const thr = (S.gaps ?? 0) + S.dry * (0.12 + 0.88 * sstep(0.3, 1, u)) * (1.12 - ld);
      const n = noise(f < 0.5 ? j : j + 1, u);
      a *= sstep(thr - 0.1, thr + 0.08, n * 0.85 + 0.15);
      const ridge = 0.5 + 0.5 * Math.cos(2 * Math.PI * b);        // one ridge per bristle
      let h = (0.3 + 0.7 * ld) * (0.62 + 0.38 * ridge) * (1 - 0.45 * u);
      h += 0.4 * sstep(0.5, 0.88, Math.abs(vv)) * (1 - sstep(0.9, 1, Math.abs(vv)));   // paint pushed out to the sides
      h += 0.35 * Math.exp(-(((u - su - 0.03) / 0.05) ** 2));                              // the loaded start
      alpha[k] = a; height[k] = h * S.thick * a; tint[k] = lerp(tn) * 0.75 + 0.25 * n;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const k = y * W + x, o = ((row * H + y) * W + x) * 4;
      const gx = height[y * W + Math.min(W - 1, x + 1)] - height[y * W + Math.max(0, x - 1)];
      const gy = height[Math.min(H - 1, y + 1) * W + x] - height[Math.max(0, y - 1) * W + x];
      px[o] = Math.round(alpha[k] * 255);
      px[o + 1] = Math.round(clamp(0.5 + gx * 2.2) * 255);
      px[o + 2] = Math.round(clamp(0.5 + gy * 2.2) * 255);
      px[o + 3] = Math.round(clamp(tint[k]) * 255);
    }
  });
  return { width: W, height: H * ROWS, data: px };
}
