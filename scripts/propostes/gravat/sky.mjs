// Engraved sky: machine-ruled horizontal lines, darker at the zenith; towering cumulus left as
// white paper, their shadowed parts modelled only by the swelling of the ruled lines, and their
// cauliflower rims cut with fine contour strokes.
import { rng, boxBlur } from './hatch.mjs';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function cumulus(r, cx, baseY, width, height) {
  const balls = [];
  const rows = Math.max(2, Math.round(height / 48));
  const rowH = height / rows;
  let c = cx;
  for (let j = 0; j < rows; j++) {
    const t = j / rows;
    const wj = width * (1 - 0.78 * Math.pow(t, 0.85)) * (0.8 + r() * 0.3);
    const y = baseY - rowH * (j + 0.55);
    let x = c - wj / 2;
    while (x < c + wj / 2) {
      const rr = rowH * (0.75 + r() * 0.6) * (j === 0 ? 1.05 : 1);
      balls.push({ x: x + rr * 0.6, y: y - (r() - 0.3) * rowH * 0.35, r: rr });
      x += rr * (0.95 + r() * 0.45);
    }
    c += (r() - 0.6) * rowH * 0.8;
  }
  // cauliflower puffs on the upper rim
  const n = balls.length;
  for (let k = 0; k < n * 1.4; k++) {
    const par = balls[Math.floor(r() * n)];
    const a = -Math.PI / 2 + (r() - 0.5) * 2.6;
    const rr = par.r * (0.3 + r() * 0.38);
    const x = par.x + Math.cos(a) * par.r * 0.9, y = par.y + Math.sin(a) * par.r * 0.9;
    if (y + rr * 0.2 > baseY) continue;
    let inside = false;
    for (const b of balls) if (b !== par && Math.hypot(x - b.x, y - b.y) < b.r - rr * 0.5) { inside = true; break; }
    if (!inside) balls.push({ x, y, r: rr });
  }
  for (const b of balls) b.front = b.y + b.r * 0.4;
  return { balls, baseY, cx, width, height };
}

export function makeSky(W, H, G) {
  const r = rng(12);
  const clouds = [
    cumulus(r, 890, 850, 420, 520),
    cumulus(r, 230, 560, 260, 130),
    cumulus(r, 560, 700, 150, 70),
    cumulus(r, 1110, 420, 150, 60),
    cumulus(r, 520, 250, 190, 60),
  ];
  const skyline = new Int32Array(W);
  for (let x = 0; x < W; x++) { let y = 0; while (y < H && G.dist[y * W + x] === 0) y++; skyline[x] = y; }
  const horizonY = G.cam.cyPix;
  const N = W * H;
  const OWN = new Int32Array(N).fill(-1), S = new Float32Array(N), M = new Float32Array(N);
  const all = [];
  clouds.forEach((c, ci) => c.balls.forEach((b) => { b.ci = ci; b.id = all.length; all.push(b); }));
  for (const b of all) {
    const c = clouds[b.ci];
    for (let y = Math.max(0, Math.floor(b.y - b.r)); y <= Math.min(Math.min(H - 1, c.baseY), Math.ceil(b.y + b.r)); y++)
      for (let x = Math.max(0, Math.floor(b.x - b.r)); x <= Math.min(W - 1, Math.ceil(b.x + b.r)); x++) {
        const dx = x - b.x, dy = y - b.y;
        if (dx * dx + dy * dy > b.r * b.r) continue;
        const i = y * W + x;
        if (OWN[i] < 0 || all[OWN[i]].front < b.front) OWN[i] = b.id;
        M[i] = 1;
      }
  }
  const SD = Float32Array.from(M);
  boxBlur(SD, W, H, 14); boxBlur(SD, W, H, 14);
  const L = [-0.6, -0.8];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (OWN[i] < 0) continue;
    const b = all[OWN[i]], c = clouds[b.ci];
    const gx = SD[i + 1] - SD[i - 1], gy = SD[i + W] - SD[i - W];
    const gl = Math.hypot(gx, gy) + 1e-6;
    const edge = clamp(gl * 30, 0, 1);
    const lamEdge = (-(gx / gl) * L[0] - (gy / gl) * L[1]) * edge; // + on edges facing the sun
    const low = smooth(c.baseY - c.height * 0.6, c.baseY, y);
    const side = clamp((x - c.cx) / (c.width / 2), -1, 1);
    // puff rims on the shadow side
    const px = (x - b.x) / b.r, py = (y - b.y) / b.r;
    const rimDark = smooth(0.62, 1.0, Math.hypot(px, py)) * Math.max(0, px * 0.55 + py * 0.83);
    S[i] = clamp(0.06 + 0.62 * low + 0.16 * side - 0.3 * lamEdge + 0.4 * rimDark, 0, 1);
  }
  const skyTone = (x, y) => {
    const i = y * W + x;
    if (OWN[i] >= 0) return clamp((S[i] - 0.2) * 0.72, 0, 0.42);
    let t = 0.27 - 0.2 * clamp(y / Math.max(1, horizonY), 0, 1);
    t -= 0.12 * smooth(skyline[x] - 70, skyline[x], y);
    t += 0.06 * clamp(SD[i] * 2.2, 0, 1); // the sky darkens a little against the clouds
    return clamp(t, 0.03, 0.5);
  };

  return {
    clouds, skyline, OWN, S,
    strokes(emitLine) {
      const out = [];
      const sep = 4.0;
      let seed = 9000;
      for (let y = 2; y < H; y += sep) {
        const yi = Math.round(y);
        let run = null;
        const flush = () => {
          if (run && run.length >= 8) {
            const pts = Float32Array.from(run);
            for (const st of emitLine(pts, (px) => sep * skyTone(Math.min(W - 1, Math.round(px)), yi), { seed: seed++, wMin: 0.38, taper: 2 })) out.push({ ...st, layer: 4 });
          }
          run = null;
        };
        for (let x = 0; x < W; x += 1) {
          const sky = G.dist[yi * W + x] === 0 && yi < skyline[x] - 1.2;
          if (sky) (run ??= []).push(x, y); else flush();
        }
        flush();
      }
      // rims of the puffs: firm on the shadow side, hairline or nothing toward the sun
      for (const b of all) {
        const n = Math.max(24, Math.round(b.r * 1.4));
        let run = null;
        const flushA = () => {
          if (run && run.w.length >= 3) { let q = 0; const ww = run.w; for (const st of emitLine(Float32Array.from(run.p), () => ww[q++], { seed: seed++, wMin: 0.3, period: 4.5, taper: 3 })) out.push({ ...st, layer: 4 }); }
          run = null;
        };
        for (let k = 0; k <= n; k++) {
          const a = (k / n) * Math.PI * 2;
          const ca = Math.cos(a), sa = Math.sin(a);
          const x = b.x + ca * b.r * 0.985, y = b.y + sa * b.r * 0.985;
          const xo = b.x + ca * (b.r + 2.5), yo = b.y + sa * (b.r + 2.5);
          const xi = Math.round(x), yi = Math.round(y), xoi = Math.round(xo), yoi = Math.round(yo);
          let w = 0;
          if (xi > 0 && yi > 0 && xi < W && yi < H && xoi >= 0 && yoi >= 0 && xoi < W && yoi < H && yi < skyline[xi] - 2 && OWN[yi * W + xi] === b.id && OWN[yoi * W + xoi] !== b.id) {
            const side = clamp(0.5 + 0.5 * (ca * 0.6 + sa * 0.8), 0, 1);
            const outer = OWN[yoi * W + xoi] < 0;
            w = outer ? 0.12 + side * side * 0.95 : (side > 0.82 && S[yi * W + xi] > 0.45 ? (side - 0.82) * 2.2 : 0);
          }
          if (w > 0.05) { (run ??= { p: [], w: [] }).p.push(x, y); run.w.push(w); }
          else flushA();
        }
        flushA();
      }
      return out;
    },
  };
}
