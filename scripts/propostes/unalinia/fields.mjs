// Per-ink density fields (0..1) in world/screen space, from the G-buffer + ground layers.
import { blur } from './ground.mjs';

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export { ss };

function hash2(x, y) { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

export function buildFields(g, gr, opts) {
  const { W, H } = g; const N = W * H;
  const terr = new Uint8Array(N);
  for (let k = 0; k < N; k++) terr[k] = g.depth[k] < Infinity ? 1 : 0;
  // soft edge distance (fade the drawing into the paper at the outline)
  const edge = blur(Float32Array.from(terr), W, H, 11, 2);
  let dmin = Infinity, dmax = 0;
  for (let k = 0; k < N; k++) if (terr[k]) { dmin = Math.min(dmin, g.depth[k]); dmax = Math.max(dmax, g.depth[k]); }

  const sa = (opts.sunAz * Math.PI) / 180, se = (opts.sunEl * Math.PI) / 180;
  const L = [Math.sin(sa) * Math.cos(se), Math.cos(sa) * Math.cos(se), Math.sin(se)];
  const green = new Float32Array(N), blue = new Float32Array(N), red = new Float32Array(N), ochre = new Float32Array(N), violet = new Float32Array(N);
  const info = { light: new Float32Array(N), fog: new Float32Array(N), forest: new Float32Array(N), elev: new Float32Array(N), alpine: new Float32Array(N) };
  const S = (arr, x, y) => g.sample(arr, x, y);

  for (let k = 0; k < N; k++) {
    if (!terr[k]) continue;
    const x = g.gxB[k], y = g.gyB[k];
    const dzx = ((S(gr.elev, x + 1, y) - S(gr.elev, x - 1, y)) / 2) * g.zs;
    const dzy = ((S(gr.elev, x, y + 1) - S(gr.elev, x, y - 1)) / 2) * g.zs;
    let nx = -dzx, ny = dzy, nz = 1; const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
    const lam = nx * L[0] + ny * L[1] + nz * L[2];
    const light = ss(0.15, 0.95, lam);
    const shade = ss(0.62, 0.12, lam);
    const fog = ss(dmin + (dmax - dmin) * 0.25, dmax, g.depth[k]);
    const e = S(gr.elev, x, y);
    const fo = Math.min(1, S(gr.forest, x, y) * 1.15);
    const fi = S(gr.field, x, y);
    const rk = Math.min(1, S(gr.rock, x, y));
    const wa = S(gr.water, x, y);
    const snow = ss(2620, 2800, e);
    const alpine = ss(1950, 2350, e) * (1 - fo);
    const meadow = Math.max(0, 1 - fo - fi * 0.8 - rk * 0.8);
    // field patchwork: random crop per ground cell
    const cxp = Math.floor(x / 5 + 0.35 * Math.sin(y * 0.21)), cyp = Math.floor(y / 4 + 0.35 * Math.sin(x * 0.17));
    const crop = hash2(cxp, cyp);
    const hay = crop < 0.42 ? 1 : 0, grassF = crop >= 0.42 && crop < 0.78 ? 1 : 0, plough = crop >= 0.78 ? 1 : 0;
    const ed = ss(0.12, 0.8, edge[k]);
    const near = 1 - fog * 0.55;

    let G = (0.09 + 0.26 * (1 - light)) * meadow * (1 - alpine * 0.55) + 0.66 * fo * (0.62 + 0.38 * (1 - light)) + fi * (0.06 + 0.3 * grassF);
    G *= (1 - snow) * near;
    let O = light * light * (0.17 * meadow * (1 - alpine * 0.2) + fi * (0.14 + 0.42 * hay + 0.06 * plough) + 0.16 * alpine + 0.08 * rk) * (1 - snow * 0.8) * (1 - fo * 0.75);
    O *= 1 - fog * 0.4;
    let R = fi * (0.06 + 0.32 * plough) + rk * 0.12 * light + alpine * 0.05;
    let V = shade * 0.5 * (1 - fo * 0.25) * (1 - wa) + fog * 0.06 + rk * 0.08 * (1 - light);
    let B = wa * 0.95 + ss(0.35, 1, fog) * 0.2 + snow * shade * 0.45 + snow * 0.06;
    if (wa > 0.3) { G *= 0.2; O *= 0.2; V *= 0.3; }
    green[k] = G * ed; ochre[k] = O * ed; red[k] = R * ed; violet[k] = V * ed; blue[k] = B * ed;
    info.light[k] = light; info.fog[k] = fog; info.forest[k] = fo; info.elev[k] = e; info.alpine[k] = alpine;
  }

  // ridge / silhouette lines: depth discontinuities (pixel below is much nearer)
  for (let y = 1; y < H - 2; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x;
    if (!terr[k]) continue;
    const top = !terr[k - W];
    const kb = k + 2 * W;
    const jump = terr[kb] ? (g.depth[k] - g.depth[kb]) / g.depth[k] : 0;
    let s = 0;
    if (top) s = 0.85; else if (jump > 0.03) s = ss(0.03, 0.09, jump) * 0.75;
    if (s > 0) { const f = 1 - info.fog[k] * 0.5; violet[k] = Math.max(violet[k], s * f); if (k + W < N) violet[k + W] = Math.max(violet[k + W], s * 0.6 * f); }
  }
  return { green, blue, red, ochre, violet, terr, info, dmin, dmax };
}

// Sky: blue gradient above the terrain, clouds as blank paper with violet undersides.
export function skyFields(F, W, H, clouds, sun) {
  const { terr, blue, violet, ochre } = F;
  const topY = new Float32Array(W).fill(-1);
  for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) if (terr[y * W + x]) { topY[x] = y; break; }
  // horizon for empty columns: interpolate from nearest columns with terrain, then smooth
  let firstX = topY.findIndex((v) => v >= 0), lastX = W - 1 - [...topY].reverse().findIndex((v) => v >= 0);
  const hz = new Float32Array(W);
  for (let x = 0; x < W; x++) hz[x] = topY[x] >= 0 ? topY[x] : x < firstX ? topY[firstX] - (firstX - x) * 0.15 : topY[lastX] - (x - lastX) * 0.15;
  let top = Infinity; for (let x = 0; x < W; x++) if (topY[x] >= 0) top = Math.min(top, topY[x]);
  for (let x = 0; x < W; x++) hz[x] = Math.min(hz[x], top + 95); // the sky never hangs down beside the land
  const hzS = blur(hz, W, 1, 30, 3);
  const cloudMask = new Float32Array(W * H);
  for (const c of clouds) for (const [px, py, pr] of c.puffs) {
    for (let y = Math.max(0, Math.floor(py - pr)); y <= Math.min(H - 1, Math.ceil(Math.min(py + pr, c.base))); y++)
      for (let x = Math.max(0, Math.floor(px - pr)); x <= Math.min(W - 1, Math.ceil(px + pr)); x++) {
        const d = Math.hypot(x - px, y - py) / pr; if (d < 1) cloudMask[y * W + x] = 1;
      }
  }
  const sky = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x; if (terr[k]) continue;
    const h = Math.min(hz[x], hzS[x] + 30);
    if (y > h + 4) continue;
    sky[k] = 1;
    const t = Math.min(1, y / Math.max(1, h)); // 0 top .. 1 horizon
    const side = ss(0, 260, x) * ss(W, W - 260, x);
    const topFade = ss(-80, 420, y);
    if (cloudMask[k]) {
      // find cloud & shade its underside
      for (const c of clouds) {
        const v = (y - c.top) / (c.base - c.top);
        if (x >= c.x0 && x <= c.x1 && y >= c.top - 2 && y <= c.base + 1) {
          violet[k] = Math.max(violet[k], ss(0.5, 1.0, v) * 0.3 * ss(c.x0, c.x0 + 60, x) * ss(c.x1, c.x1 - 60, x) * side);
        }
      }
      continue;
    }
    let b = (0.4 * (1 - t) ** 1.4 + 0.05) * side * topFade * ss(1.02, 0.72, t);
    let o = 0;
    const ds = Math.hypot(x - sun[0], y - sun[1]);
    b *= ss(sun[2] * 1.05, sun[2] * 2.6, ds);
    o += ss(sun[2] * 2.6, sun[2] * 1.1, ds) * 0.3 * (ds > sun[2] * 1.05 ? 1 : 0);
    blue[k] = Math.max(blue[k], b); ochre[k] = Math.max(ochre[k], o);
  }
  return { sky, hz, hzS, cloudMask };
}
