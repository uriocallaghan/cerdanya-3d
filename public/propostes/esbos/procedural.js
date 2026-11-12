// Esbós — everything the sketch needs besides the valley itself is made here, once, at load:
// the paper, the noise that makes the hand tremble, and the tonal art maps for the pencil hatching.

/** Small deterministic PRNG (mulberry32). */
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

/** Tileable value-noise fbm on a size×size grid, in 0..1. `base` = lattice cells across the tile. */
function fbm(size, base, octaves, seed) {
  const out = new Float32Array(size * size);
  const rnd = rng(seed);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const f = base << o;
    if (f > size) break;
    const lat = new Float32Array(f * f);
    for (let i = 0; i < lat.length; i++) lat[i] = rnd();
    const step = f / size;
    for (let y = 0; y < size; y++) {
      const fy = y * step, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
      const r0 = (y0 % f) * f, r1 = ((y0 + 1) % f) * f;
      for (let x = 0; x < size; x++) {
        const fx = x * step, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
        const c0 = x0 % f, c1 = (x0 + 1) % f;
        const a = lat[r0 + c0] + (lat[r0 + c1] - lat[r0 + c0]) * sx;
        const b = lat[r1 + c0] + (lat[r1 + c1] - lat[r1 + c0]) * sx;
        out[y * size + x] += (a + (b - a) * sy) * amp;
      }
    }
    total += amp;
    amp *= 0.5;
  }
  // stretch to the full 0..1 range so thresholds at 0.5 split the field evenly
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < out.length; i++) { out[i] /= total; if (out[i] < lo) lo = out[i]; if (out[i] > hi) hi = out[i]; }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo);
  return out;
}

/** 256² RGBA: four independent smooth noises (R,G: broad; B: medium; A: finer). */
export function makeNoise() {
  const S = 256, px = new Uint8Array(S * S * 4);
  const ch = [fbm(S, 4, 4, 11), fbm(S, 4, 4, 23), fbm(S, 8, 3, 37), fbm(S, 16, 3, 51)];
  for (let i = 0; i < S * S; i++) for (let c = 0; c < 4; c++) px[i * 4 + c] = Math.round(ch[c][i] * 255);
  return { size: S, data: px };
}

/**
 * 512² RGBA paper: R = tooth (the fine bumps graphite and pigment catch on), G = fibres,
 * B = slow blotches (uneven sizing), A = a second, coarser tooth.
 */
export function makePaper() {
  const S = 512, px = new Uint8Array(S * S * 4), rnd = rng(7);
  const fine = fbm(S, 128, 2, 5), mid = fbm(S, 64, 2, 9), blot = fbm(S, 4, 4, 13), coarse = fbm(S, 32, 3, 17);
  // fibres: short, faint, slightly curved hairs
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d');
  c.fillStyle = '#808080';
  c.fillRect(0, 0, S, S);
  c.lineCap = 'round';
  for (let i = 0; i < 1500; i++) {
    const x = rnd() * S, y = rnd() * S, a = rnd() * Math.PI * 2, len = 5 + rnd() * 20, bend = (rnd() - 0.5) * 1.4;
    const light = rnd() > 0.45;
    c.strokeStyle = light ? `rgba(255,255,255,${0.12 + rnd() * 0.25})` : `rgba(0,0,0,${0.08 + rnd() * 0.18})`;
    c.lineWidth = 0.5 + rnd() * 0.7;
    for (let ox = -S; ox <= S; ox += S) for (let oy = -S; oy <= S; oy += S) {
      if (x + ox < -30 || x + ox > S + 30 || y + oy < -30 || y + oy > S + 30) continue;
      c.beginPath();
      c.moveTo(x + ox, y + oy);
      c.quadraticCurveTo(x + ox + Math.cos(a + bend) * len * 0.5, y + oy + Math.sin(a + bend) * len * 0.5, x + ox + Math.cos(a) * len, y + oy + Math.sin(a) * len);
      c.stroke();
    }
  }
  const fib = c.getImageData(0, 0, S, S).data;
  for (let i = 0; i < S * S; i++) {
    const white = rnd();
    const tooth = 0.5 + (fine[i] - 0.5) * 0.75 + (mid[i] - 0.5) * 0.45 + (white - 0.5) * 0.22;
    px[i * 4] = Math.max(0, Math.min(255, Math.round(tooth * 255)));
    px[i * 4 + 1] = fib[i * 4];
    px[i * 4 + 2] = Math.round(blot[i] * 255);
    px[i * 4 + 3] = Math.round((0.5 + (coarse[i] - 0.5) * 0.9 + (mid[i] - 0.5) * 0.3) * 255);
  }
  return { size: S, data: px };
}

/**
 * Tonal art maps for hatching, 512² RGBA. Each channel is one tone, and each tone contains the strokes
 * of the lighter one before it, so blending between them adds strokes instead of cross-fading patterns:
 *   R sparse strokes · G denser · B denser + first crossing strokes · A dense cross-hatch.
 * Strokes run along +x with a little tremor; value = graphite laid down (0 none … 255 full).
 */
export function makeHatch() {
  const S = 512, rnd = rng(2024);
  const strokes = [], cross = [];
  const make = (angle0, spread) => ({
    x: rnd() * S, y: rnd() * S, a: angle0 + (rnd() - 0.5) * spread, len: 46 + rnd() * 120,
    w: 1.15 + rnd() * 0.85, p: 0.55 + rnd() * 0.45, bend: (rnd() - 0.5) * 0.12, seed: rnd(),
  });
  for (let i = 0; i < 520; i++) strokes.push(make(0, 0.14));
  for (let i = 0; i < 330; i++) cross.push(make(1.02, 0.16));
  const counts = [[110, 0], [230, 0], [330, 130], [520, 330]];
  const px = new Uint8Array(S * S * 4);
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d');
  const draw = (s) => {
    const n = 7;
    for (let ox = -S; ox <= S; ox += S) for (let oy = -S; oy <= S; oy += S) {
      if (s.x + ox < -180 || s.x + ox > S + 180 || s.y + oy < -180 || s.y + oy > S + 180) continue;
      let x = s.x + ox, y = s.y + oy, a = s.a;
      const rr = rng(Math.floor(s.seed * 1e9)); // same tremor for every wrapped copy
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const press = s.p * Math.min(1, Math.sin(t * Math.PI) * 1.9) * (0.75 + rr() * 0.25);
        const nx = x + Math.cos(a) * (s.len / n), ny = y + Math.sin(a) * (s.len / n);
        c.strokeStyle = `rgba(255,255,255,${press})`;
        c.lineWidth = s.w * (0.8 + 0.4 * Math.sin(t * Math.PI));
        c.beginPath(); c.moveTo(x, y); c.lineTo(nx, ny); c.stroke();
        x = nx; y = ny; a += s.bend / n + (rr() - 0.5) * 0.05;
      }
    }
  };
  counts.forEach(([nh, nc], level) => {
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#000';
    c.fillRect(0, 0, S, S);
    c.lineCap = 'round';
    c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < nh; i++) draw(strokes[i]);
    for (let i = 0; i < nc; i++) draw(cross[i]);
    const d = c.getImageData(0, 0, S, S).data;
    for (let i = 0; i < S * S; i++) px[i * 4 + level] = d[i * 4];
  });
  return { size: S, data: px };
}
