// «Multiplà» bake: paints the terrain glass planes (near meadow, near plain, Puigcerdà plain,
// far range) of the hero view from above the Tosa d'Alp looking NNE over the Cerdanya, in a
// gouache background-painting manner, and writes WebP planes + scene.json.
// usage (repo root): node scripts/propostes/multipla/bake.mjs <cacheDir> [previewDir] [only=p4]
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { W, H, MPP, createCanvas, loadPlaces, rng, fbm, vnoise, hash2, clamp, lerp, smooth } from './data.mjs';
import { loadCache, sampler, makeCamera, render, exz, exagg } from './hero.mjs';

const CACHE = process.argv[2];
const PREV = process.argv[3] || null;
const ONLY = (process.argv[4] || '').replace('only=', '');
const OUTDIR = 'public/propostes/multipla/planes';
fs.mkdirSync(OUTDIR, { recursive: true });

const C = loadCache(CACHE);
const CW = C.meta.CW, CH = C.meta.CH;
const hs = sampler(C.hgt, W, H);
const accS = sampler(C.acc, W, H);
// smoothed forest density at z12 resolution
function boxBlur(src, w, h, r, passes = 2) {
  let a = Float32Array.from(src), b = new Float32Array(w * h);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += a[y * w + clamp(x, 0, w - 1)]; for (let x = 0; x < w; x++) { b[y * w + x] = s / (2 * r + 1); s += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)]; } }
    for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += b[clamp(y, 0, h - 1) * w + x]; for (let y = 0; y < h; y++) { a[y * w + x] = s / (2 * r + 1); s += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x]; } }
  }
  return a;
}
const forestF = boxBlur(Array.from(C.forest, (v) => v / 255), CW, CH, 2);
const forestS = sampler(forestF, CW, CH);
const waterF = boxBlur(Array.from(C.water, (v) => v / 255), CW, CH, 1, 1);
const waterS = sampler(waterF, CW, CH);
const insideS = sampler(Float32Array.from(C.inside), W, H);

// ---------------------------------------------------------------- camera
const HW = 2048, HF = 922, HCX = 1024, HCY = 830, HH = 2150;
const cam = makeCamera({ lng: 1.86, lat: 42.32, alt: 3900, yaw: 21, pitch: -15, f: HF, w: HW, h: HH, cx: HCX, cy: HCY, ex: [1.5, 4.0, 13000, 34000] });
const SUN_AZ = 268, SUN_EL = 27;
const sunV = (() => { const a = (SUN_AZ * Math.PI) / 180, e = (SUN_EL * Math.PI) / 180; return [Math.sin(a) * Math.cos(e), -Math.cos(a) * Math.cos(e), Math.sin(e)]; })();

// ---------------------------------------------------------------- shadow map (grid)
console.time('shadow');
const shadow = new Float32Array(W * H);
{
  const tanE = Math.tan((SUN_EL * Math.PI) / 180), E = 1.7;
  const dx = sunV[0] / Math.hypot(sunV[0], sunV[1]), dy = sunV[1] / Math.hypot(sunV[0], sunV[1]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const h0 = C.hgt[y * W + x] * E; let sh = 0;
    for (let k = 1; k < 220; k += k < 20 ? 1 : 2) {
      const xx = x + dx * k, yy = y + dy * k; if (xx < 0 || yy < 0 || xx >= W - 1 || yy >= H - 1) break;
      const d = hs(xx, yy) * E - (h0 + k * MPP * tanE);
      if (d > 0) { sh = Math.min(1, d / 60); if (sh >= 1) break; }
    }
    shadow[y * W + x] = sh;
  }
}
const shadowB = boxBlur(shadow, W, H, 1, 2);
const shadowS = sampler(shadowB, W, H);
console.timeEnd('shadow');

// ---------------------------------------------------------------- colours
const hex = (s) => [parseInt(s.slice(1, 3), 16) / 255, parseInt(s.slice(3, 5), 16) / 255, parseInt(s.slice(5, 7), 16) / 255];
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const P = {
  meadowSun: hex('#c2db6c'), meadow: hex('#97c95c'), meadowFresh: hex('#62b05a'), alpine: hex('#b8be74'), alpineDry: hex('#c9b97f'),
  forest: hex('#2f6b4f'), forestDeep: hex('#1f5546'), forestLit: hex('#4f8a55'),
  rock: hex('#cdbba5'), rockCool: hex('#a99fae'), snow: hex('#fbf8f0'),
  water: hex('#8fc8ea'), waterDeep: hex('#4f93c9'),
  hazeNear: hex('#d3e6ef'), hazeFar: hex('#8eaee6'),
  shadowTint: [0.46, 0.50, 0.80], shadowAdd: [0.05, 0.04, 0.13],
  sunTint: [1.06, 1.02, 0.86],
};
const FIELDS = ['#bcd86a', '#a3cd60', '#cde287', '#8fc65a', '#d9d47f', '#c4d974', '#9bcd68', '#e0cd84', '#b0d26c', '#d6c27c', '#7fbd57'].map(hex);

// ---------------------------------------------------------------- per-pixel albedo + light
// returns [r,g,b] in 0..1, plus writes class info into out
function fieldAt(X, Y, fpV) {
  const a = (X * cv + Y * sv), b = (-X * sv + Y * cv);
  const cw = 300, ch = 150;
  const row = Math.floor(b / ch), off = hash2(row, 77) * cw;
  const cwr = cw * (0.6 + hash2(row, 5) * 0.8);
  const col = Math.floor((a + off) / cwr);
  const hsh = hash2(col, row * 3 + 1);
  let fc = FIELDS[Math.floor(hsh * FIELDS.length)];
  const fa = ((a + off) / cwr) - col, fb = b / ch - row;
  if (hsh > 0.55 && hsh < 0.8) { const st = Math.sin(((a + off) / 11) * Math.PI); fc = mix3(fc, mix3(fc, [1, 1, 0.8], 0.22), smooth(0.2, 0.9, st) * smooth(30, 10, fpV)); }
  const hw = 10 / cwr, hb = 10 / ch;
  let hedge = 0;
  if (hash2(col, row + 913) > 0.3) hedge = Math.max(hedge, smooth(hw, hw * 0.4, Math.min(fa, 1 - fa)));
  if (hash2(col + 5, row * 7) > 0.4) hedge = Math.max(hedge, smooth(hb, hb * 0.4, Math.min(fb, 1 - fb)));
  const c = mix3(fc, P.forestLit, hedge * 0.8);
  return [c[0], c[1], c[2], hedge];
}
const VAL = Math.atan2(-0.48, 1); // valley axis (grid), SW→NE
const cv = Math.cos(VAL), sv = Math.sin(VAL);
function landColour(wx, wy, wz, t, fpV, under, out) {
  const E = exagg(cam, t);
  // normal (grid metres, y south)
  let nx = 0, ny = 0, nz = 1, slope = 0;
  if (!under) {
    const d = 1.2; const gx = (hs(wx + d, wy) - hs(wx - d, wy)) / (2 * d * MPP), gy = (hs(wx, wy + d) - hs(wx, wy - d)) / (2 * d * MPP);
    slope = Math.hypot(gx, gy); nx = -gx * E * 1.35; ny = -gy * E * 1.35; const L = Math.hypot(nx, ny, 1); nx /= L; ny /= L; nz = 1 / L;
  }
  const X = wx * MPP, Y = wy * MPP;
  { // hummocks: small-scale relief the 56 m DEM cannot hold, strongest nearby
    const bk = 0.55 * smooth(9000, 1200, t);
    if (bk > 0.01) { const sc = 170, e = 0.08; const b0 = fbm(X / sc, Y / sc, 3); const bx = (fbm(X / sc + e, Y / sc, 3) - b0) / e, by = (fbm(X / sc, Y / sc + e, 3) - b0) / e; nx -= bx * bk; ny -= by * bk; const L = Math.hypot(nx, ny, nz); nx /= L; ny /= L; nz /= L; }
  }
  const ndl = nx * sunV[0] + ny * sunV[1] + nz * sunV[2];
  const sh = under ? 0 : shadowS(wx, wy);
  const fr = forestS(wx * 2, wy * 2);
  const inside = insideS(wx, wy);
  const n1 = fbm(X / 900, Y / 900, 3), n2 = vnoise(X / 230, Y / 230);
  let alb, cls = 0; // 0 meadow, 1 forest, 2 field, 3 rock, 4 snow, 5 water
  // forest density: outside the territory, synthesise from noise
  let forest = inside > 0.5 ? smooth(0.42, 0.72, fr + (n2 - 0.5) * 0.15) : smooth(0.55, 0.7, n1) * (wz < 2100 ? 1 : 0);
  if (wz > 2250) forest *= smooth(2450, 2250, wz);
  if (CLEAR) { const dx = (wx - CLEAR.x) * MPP, dy = (wy - CLEAR.y) * MPP; const dd = Math.hypot(dx * 0.75, dy * 1.2) + (n2 - 0.5) * 260; forest *= smooth(CLEAR.r * 0.75, CLEAR.r * 1.15, dd); }
  const alpineK = smooth(1950, 2350, wz + (n1 - 0.5) * 260);
  const rockK = clamp(smooth(2250, 2600, wz + (n2 - 0.5) * 200) * 0.6 + smooth(0.75, 1.1, slope) * smooth(1700, 2100, wz), 0, 1);
  const snowK = smooth(2440, 2600, wz + (n2 - 0.5) * 200) * smooth(1.35, 0.85, slope);
  // meadow base with soft variation
  alb = mix3(P.meadow, P.meadowSun, smooth(0.35, 0.75, n1));
  alb = mix3(alb, P.meadowFresh, smooth(0.55, 0.85, n2) * 0.45);
  // plain fields patchwork (supersampled along the pixel's ground footprint)
  const plain = smooth(1340, 1250, wz) * smooth(0.14, 0.06, slope) * (1 - forest);
  out.hedge = 0;
  if (plain > 0.01) {
    let fr0 = 0, fg0 = 0, fb0 = 0, hg = 0; const NS = 4;
    for (let k = 0; k < NS; k++) {
      const o = (k + 0.5) / NS - 0.5;
      const fc = fieldAt(X + out.fx * o * MPP, Y + out.fy * o * MPP, fpV);
      fr0 += fc[0]; fg0 += fc[1]; fb0 += fc[2]; hg += fc[3];
    }
    const pc = [fr0 / NS, fg0 / NS, fb0 / NS];
    alb = mix3(alb, pc, plain);
    if (plain > 0.5) cls = 2;
    out.hedge = (hg / NS) * plain;
  }
  alb = mix3(alb, mix3(P.alpine, P.alpineDry, n2), alpineK * (1 - plain));
  if (forest > 0) { const fc = mix3(P.forestDeep, P.forest, smooth(0.3, 0.7, n2)); alb = mix3(alb, fc, forest); if (forest > 0.5) cls = 1; }
  alb = mix3(alb, mix3(P.rock, P.rockCool, n1), rockK); if (rockK > 0.5) cls = 3;
  alb = mix3(alb, P.snow, snowK); if (snowK > 0.5) cls = 4;
  // water: lakes (flat + dark-blue in the ortho) and rivers
  const wat = inside > 0.5 ? smooth(0.35, 0.6, waterS(wx * 2, wy * 2)) * smooth(0.1, 0.03, slope) : 0;
  if (wat > 0) { alb = mix3(alb, mix3(P.waterDeep, P.water, 0.6), wat); if (wat > 0.5) cls = 5; }
  // light: soft-cel ramp, warm light / blue-violet shade
  const cloudSh = smooth(0.56, 0.6, fbm(X / 2600 + 3.1, Y / 2600 + 7.7, 3)) * 0.6;
  const farK = smooth(8000, 20000, t);
  let lit = smooth(lerp(0.06, 0.1, farK), lerp(0.26, 0.16, farK), ndl) * (1 - sh * 0.92) * (1 - cloudSh);
  if (cls === 5) lit = 0.8;
  const shade = [alb[0] * P.shadowTint[0] + P.shadowAdd[0], alb[1] * P.shadowTint[1] + P.shadowAdd[1], alb[2] * P.shadowTint[2] + P.shadowAdd[2]];
  const hi = smooth(0.55, 0.95, ndl) * (1 - sh);
  const light = [alb[0] * P.sunTint[0] + hi * 0.06, alb[1] * P.sunTint[1] + hi * 0.05, alb[2] * P.sunTint[2]];
  let c = mix3(shade, light, lit);
  // aerial perspective
  const ap = 0.74 * (1 - Math.exp(-t / 20000)) + 0.05 * smooth(17000, 30000, t);
  c = mix3(c, mix3(P.hazeNear, P.hazeFar, smooth(8000, 30000, t)), ap);
  out.cls = cls; out.forest = forest; out.lit = lit; out.ndl = ndl; out.ap = ap; out.slope = slope; out.plain = plain; out.snow = snowK; out.rock = rockK;
  return c;
}

// ---------------------------------------------------------------- sprite painter
function drawSprite(g, sp, top0, hz, rgb, rnd) {
  const u = sp.u, v = sp.v - top0, s = sp.s, t = sp.t;
  const base = sp.c;
  if (sp.k === 0 || sp.k === 1) { // crown: dark mass + sunlit dab on the upper left
    const dark = [base[0] * 0.62 + 0.01, base[1] * 0.7 + 0.01, base[2] * 0.82 + 0.05];
    const litc = hz(sp.k === 1 ? [0.55, 0.74, 0.34] : [0.40, 0.62, 0.33], t);
    if (s >= 6 && sp.k === 0) { // conifer
      const h = s * 1.7, w = s * 0.5;
      g.fillStyle = rgb(dark); g.beginPath(); g.moveTo(u, v - h); g.lineTo(u + w, v); g.lineTo(u - w, v); g.closePath(); g.fill();
      g.fillStyle = rgb(mix3(dark, litc, 0.35 + 0.65 * sp.lit));
      for (let k = 0; k < 3; k++) { const y0 = v - h + (h * k) / 3.2, y1 = y0 + h * 0.42, ww = w * (0.45 + k * 0.28); g.beginPath(); g.moveTo(u - 0.04 * s, y0); g.lineTo(u - ww, y1); g.lineTo(u - 0.04 * s, y1 - h * 0.08); g.closePath(); g.fill(); }
      return;
    }
    const r = s * 0.5;
    g.fillStyle = rgb(dark); g.beginPath(); g.ellipse(u, v - r * 0.8, r, r * 0.85, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = rgb(mix3(dark, litc, 0.25 + 0.75 * sp.lit), 0.95);
    g.beginPath(); g.ellipse(u - r * 0.28, v - r * 1.05, r * 0.6, r * 0.5, -0.4, 0, Math.PI * 2); g.fill();
    return;
  }
  if (sp.k === 2) { // poplar: tall slim crown
    const h = s * 1.9, w = s * 0.32;
    const dark = hz([0.20, 0.42, 0.30], t), litc = hz([0.66, 0.80, 0.36], t);
    g.fillStyle = rgb(dark); g.beginPath(); g.ellipse(u, v - h * 0.55, w, h * 0.5, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = rgb(litc); g.beginPath(); g.ellipse(u - w * 0.3, v - h * 0.6, w * 0.6, h * 0.4, 0.05, 0, Math.PI * 2); g.fill();
    return;
  }
  if (sp.k === 7) { const dk = sp.lit > 0.5 ? [base[0] * 0.8, base[1] * 0.86, base[2] * 0.85] : [base[0] * 0.75, base[1] * 0.8, base[2] * 0.95]; const lt = [base[0] * 1.12 + 0.05, base[1] * 1.08 + 0.04, base[2] * 0.95];
    g.strokeStyle = rgb(rnd() < 0.5 ? dk : lt, 0.8); g.lineWidth = Math.max(0.7, s * 0.22); g.beginPath(); g.moveTo(u, v); g.quadraticCurveTo(u + sp.a * s * 0.3, v - s * 0.5, u + sp.a * s, v - s); g.stroke(); return; }
  if (sp.k === 6) { g.fillStyle = rgb(mix3(sp.c, base, 0.1), 0.95); g.beginPath(); g.arc(u, v, s * 0.5, 0, Math.PI * 2); g.fill(); return; }
  if (sp.k === 4) { // sheep
    const bw = s * 0.62, bh = s * 0.4, d = sp.flip ? -1 : 1;
    g.fillStyle = 'rgba(70,80,150,0.28)'; g.beginPath(); g.ellipse(u + s * 0.12, v + s * 0.02, bw * 1.05, bh * 0.45, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = rgb([0.78, 0.77, 0.88]); g.beginPath(); g.ellipse(u, v - bh * 0.9, bw, bh, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = rgb([1, 0.98, 0.92]); g.beginPath(); g.ellipse(u - bw * 0.15, v - bh * 1.1, bw * 0.8, bh * 0.72, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = rgb([0.28, 0.24, 0.3]); g.beginPath(); g.ellipse(u + d * bw * 0.95, v - bh * 0.95, bw * 0.28, bh * 0.42, 0, 0, Math.PI * 2); g.fill();
    return;
  }
  if (sp.k === 5) { // shepherd's stone hut with a slate roof
    const w = s, hgt = s * 0.5, x0 = u - w / 2;
    g.fillStyle = 'rgba(60,70,140,0.3)'; g.beginPath(); g.ellipse(u + w * 0.2, v + 1, w * 0.75, w * 0.12, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = rgb([0.90, 0.84, 0.72]); g.fillRect(x0, v - hgt, w * 0.62, hgt);
    g.fillStyle = rgb([0.62, 0.58, 0.72]); g.fillRect(x0 + w * 0.62, v - hgt, w * 0.38, hgt);
    g.fillStyle = 'rgba(120,105,95,0.35)';
    for (let k = 0; k < 14; k++) { const sx = x0 + rnd() * w * 0.58, sy = v - hgt + rnd() * hgt * 0.9; g.fillRect(sx, sy, w * 0.07, w * 0.035); }
    g.fillStyle = rgb([0.33, 0.27, 0.3]); g.fillRect(x0 + w * 0.22, v - hgt * 0.62, w * 0.13, hgt * 0.62);
    g.fillStyle = rgb([0.40, 0.43, 0.56]); g.beginPath(); g.moveTo(x0 - w * 0.06, v - hgt); g.lineTo(x0 + w * 0.62, v - hgt); g.lineTo(x0 + w * 0.8, v - hgt - w * 0.36); g.lineTo(x0 + w * 0.12, v - hgt - w * 0.36); g.closePath(); g.fill();
    g.fillStyle = rgb([0.27, 0.29, 0.42]); g.beginPath(); g.moveTo(x0 + w * 0.62, v - hgt); g.lineTo(x0 + w * 1.02, v - hgt); g.lineTo(x0 + w * 0.8, v - hgt - w * 0.36); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,240,200,0.5)'; g.fillRect(x0 + w * 0.12, v - hgt - w * 0.36, w * 0.68, w * 0.04);
    return;
  }
  if (sp.k === 3) { // house
    const wall = hz([0.96, 0.90, 0.78], t), wallS = hz([0.70, 0.64, 0.80], t);
    const roof = sp.slate ? hz([0.42, 0.44, 0.55], t) : hz([0.80, 0.36, 0.24], t), roofS = sp.slate ? hz([0.28, 0.29, 0.42], t) : hz([0.55, 0.24, 0.26], t);
    if (s < 2.6) { g.fillStyle = rgb(wall); g.fillRect(u - s * 0.5, v - s * 0.5, s, s * 0.5); g.fillStyle = rgb(roof); g.fillRect(u - s * 0.55, v - s * 0.9, s * 1.05, s * 0.45); return; }
    const hw = s * 0.5, bh = s * 0.5;
    g.fillStyle = rgb(wall); g.fillRect(u - hw, v - bh, s * 0.66, bh);
    g.fillStyle = rgb(wallS); g.fillRect(u - hw + s * 0.66, v - bh, s * 0.34, bh);
    g.fillStyle = rgb(roof); g.beginPath(); g.moveTo(u - hw - s * 0.06, v - bh); g.lineTo(u - hw + s * 0.66, v - bh); g.lineTo(u - hw + s * 0.84, v - bh - s * 0.42); g.lineTo(u - hw + s * 0.12, v - bh - s * 0.42); g.closePath(); g.fill();
    g.fillStyle = rgb(roofS); g.beginPath(); g.moveTo(u - hw + s * 0.66, v - bh); g.lineTo(u + hw + s * 0.02, v - bh); g.lineTo(u - hw + s * 0.84, v - bh - s * 0.42); g.closePath(); g.fill();
    if (s > 4) { g.fillStyle = rgb(hz([0.35, 0.30, 0.42], t), 0.8); g.fillRect(u - hw + s * 0.2, v - bh * 0.62, s * 0.1, s * 0.14); g.fillRect(u - hw + s * 0.42, v - bh * 0.62, s * 0.1, s * 0.14); }
    if (sp.church) { // bell tower
      const tw = s * (sp.big ? 0.5 : 0.36), th = s * (sp.big ? 2.6 : 1.6), x0 = u - hw - tw * 0.4;
      g.fillStyle = rgb(wall); g.fillRect(x0, v - th, tw * 0.62, th);
      g.fillStyle = rgb(wallS); g.fillRect(x0 + tw * 0.62, v - th, tw * 0.38, th);
      g.fillStyle = rgb(roofS); g.beginPath(); g.moveTo(x0 - tw * 0.08, v - th); g.lineTo(x0 + tw * 1.08, v - th); g.lineTo(x0 + tw * 0.5, v - th - tw * 1.1); g.closePath(); g.fill();
      if (s > 4) { g.fillStyle = rgb(hz([0.3, 0.26, 0.38], t)); g.fillRect(x0 + tw * 0.22, v - th + tw * 0.3, tw * 0.2, tw * 0.35); }
    }
  }
}

// ---------------------------------------------------------------- render bands
console.time('render');
const Rfull = render(cam, hs, 0);
// a sunny pasture (clearing) in the near hills, framed by the phone view, for the hut and the flock
let CLEAR = null;
{ const i = 1290 * HW + 1010; CLEAR = { x: Rfull.wx[i], y: Rfull.wy[i], r: 900, t: Rfull.dist[i] }; console.log('clearing at', Math.round(CLEAR.t), 'm'); }
console.timeEnd('render');
const BANDS = [
  { id: 'p3', a: 0, b: 4300 },
  { id: 'p4', a: 4300, b: 10200 },
  { id: 'p5', a: 10200, b: 21000 },
  { id: 'p6', a: 21000, b: 1e9 },
];

const places = loadPlaces();

// ---------------------------------------------------------------- rivers (D8 on the pit-filled DEM)
const fz = new Float32Array(fs.readFileSync(`${CACHE}/fz.bin`).buffer.slice(0));
const RIV_T = 2500;
const rivDown = new Map();
{
  const DX = [-1, 0, 1, -1, 1, -1, 0, 1], DY = [-1, -1, -1, 0, 0, 1, 1, 1];
  for (let i = 0; i < W * H; i++) {
    if (C.acc[i] < RIV_T || !C.inside[i]) continue;
    const x = i % W, y = (i / W) | 0; let best = -1, bs = 0;
    for (let k = 0; k < 8; k++) { const xx = x + DX[k], yy = y + DY[k]; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const j = yy * W + xx; if (!C.inside[j]) continue; const sl = (fz[i] - fz[j]) / (DX[k] && DY[k] ? 1.414 : 1); if (sl > bs) { bs = sl; best = j; } }
    if (best >= 0) rivDown.set(i, best);
  }
}
// smoothed positions
const rivPos = new Map();
for (const i of rivDown.keys()) rivPos.set(i, [i % W + 0.5, ((i / W) | 0) + 0.5]);
const rivUp = new Map();
for (const [i, d] of rivDown) { const u = rivUp.get(d); if (u === undefined || C.acc[i] > C.acc[u]) rivUp.set(d, i); }
for (let it = 0; it < 3; it++) {
  const np = new Map();
  for (const [i, p] of rivPos) { const d = rivDown.get(i), u = rivUp.get(i); const pd = d !== undefined ? rivPos.get(d) || [d % W + 0.5, ((d / W) | 0) + 0.5] : p; const pu = u !== undefined ? rivPos.get(u) : p; np.set(i, [(pd[0] + pu[0] + 2 * p[0]) / 4 + (hash2(i, it) - 0.5) * 0.25, (pd[1] + pu[1] + 2 * p[1]) / 4 + (hash2(it, i) - 0.5) * 0.25]); }
  for (const [i, p] of np) rivPos.set(i, p);
}
const rivers = [];
for (const [i, d] of rivDown) { const a = rivPos.get(i), b = rivPos.get(d) || [d % W + 0.5, ((d / W) | 0) + 0.5]; rivers.push({ a, b, acc: C.acc[i] }); }
console.log('river segments', rivers.length);
const scene = { hero: { w: HW, h: HH, f: HF, cx: HCX, cy: HCY }, sun: SUN_AZ, planes: [], labels: [] };

function writeWebp(canvas, file, q = 82) {
  const tmp = `${CACHE}/tmp-${process.pid}.png`;
  fs.writeFileSync(tmp, canvas.toBuffer('image/png'));
  execFileSync('cwebp', ['-quiet', '-q', String(q), '-alpha_q', '90', '-m', '6', '-sharp_yuv', tmp, '-o', file]);
  fs.unlinkSync(tmp);
}

for (const band of BANDS) {
  if (ONLY && band.id !== ONLY) continue;
  console.time(band.id);
  const R = band.a > 0 ? render(cam, hs, band.a) : Rfull;
  const n = HW * HH;
  const col = new Float32Array(n * 3), alpha = new Float32Array(n), info = new Uint8Array(n), forestA = new Float32Array(n), litA = new Float32Array(n), hedgeA = new Float32Array(n);
  const out = {};
  const ts = [];
  let top = HH, bottomProper = 0;
  for (let r = 0; r < HH; r++) for (let u = 0; u < HW; u++) {
    const i = r * HW + u; const t = R.dist[i]; if (!t) continue;
    const under = R.under[i] === 1;
    // band alpha with a painterly, noisy feather at the far edge
    let a = 1;
    if (!under && band.b < 1e8) { const d = band.b * (0.035 + 0.03 * vnoise(u / 14, r / 5)); a = smooth(band.b + d, band.b - d, t); }
    if (a <= 0) continue;
    const hasB = r + 1 < HH && R.dist[i + HW] > 0;
    out.fx = hasB ? R.wx[i + HW] - R.wx[i] : 0; out.fy = hasB ? R.wy[i + HW] - R.wy[i] : 0;
    const fpV = hasB ? Math.hypot(out.fx, out.fy) * MPP : 50;
    if (fpV > 400) { out.fx *= 400 / fpV; out.fy *= 400 / fpV; }
    const c = landColour(R.wx[i], R.wy[i], R.wz[i], t, fpV, under, out);
    col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
    alpha[i] = a; info[i] = out.cls + (under ? 16 : 0); forestA[i] = out.forest; litA[i] = out.lit; hedgeA[i] = out.hedge;
    if (r < top) top = r;
    if (!under) { if (r > bottomProper) bottomProper = r; if ((u & 7) === 0 && (r & 7) === 0 && a > 0.9) ts.push(t); }
  }
  ts.sort((x, y) => x - y);
  const D = ts.length ? ts[Math.floor(ts.length * 0.5)] : band.a;
  // crop rows: from top to bottom (near planes) or limited under-fill for far planes
  const bottom = band.id === 'p3' || band.id === 'p4' ? HH : Math.min(HH, bottomProper + 420);
  const top0 = Math.max(0, top - 4);
  const ch = bottom - top0;
  console.log(band.id, 'D', Math.round(D), 'rows', top0, bottom, ch);

  const cv2 = createCanvas(HW, ch), g = cv2.getContext('2d');
  // 1) under-painting: per-pixel colour, softly smoothed
  const img = g.createImageData(HW, ch);
  for (let r = top0; r < bottom; r++) for (let u = 0; u < HW; u++) {
    const i = r * HW + u, o = ((r - top0) * HW + u) * 4;
    // fill transparent holes with nearest-above colour to avoid dark fringes under brush strokes
    let j = i; if (alpha[j] <= 0) { for (let k = 1; k < 6 && r - k >= 0; k++) if (alpha[i - k * HW] > 0) { j = i - k * HW; break; } if (alpha[j] <= 0) for (let k = 1; k < 6 && r + k < HH; k++) if (alpha[i + k * HW] > 0) { j = i + k * HW; break; } }
    img.data[o] = col[j * 3] * 255; img.data[o + 1] = col[j * 3 + 1] * 255; img.data[o + 2] = col[j * 3 + 2] * 255; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  // 2) gouache dabs following the land's contours
  const rnd = rng(band.id.charCodeAt(1) * 7919);
  const at = (u, r) => { u = clamp(u | 0, 0, HW - 1); r = clamp(r | 0, 0, HH - 1); return r * HW + u; };
  for (let r = top0; r < bottom; r += 2) for (let u = 0; u < HW; u += 2) {
    const i = r * HW + u; if (alpha[i] <= 0) continue;
    const t = R.dist[i];
    const scale = clamp(9000 / t, 0.7, 4.5); // dab size grows nearer
    if (rnd() > 0.55 / scale) continue;
    const uu = u + (rnd() - 0.5) * 2, rr = r + (rnd() - 0.5) * 2;
    const j = at(uu, rr);
    // contour direction: perpendicular to the image-space gradient of luminance-ish (use distance field)
    const gx = R.dist[at(uu + 2, rr)] - R.dist[at(uu - 2, rr)], gy = R.dist[at(uu, rr + 2)] - R.dist[at(uu, rr - 2)];
    let ang = Math.atan2(gy, gx) + Math.PI / 2; if (!isFinite(ang) || (gx === 0 && gy === 0)) ang = 0;
    ang = Math.atan2(Math.sin(ang) * 0.35, Math.cos(ang)); // keep strokes mostly horizontal (painted landscape)
    const len = (2.2 + rnd() * 3.2) * scale, wid = (0.9 + rnd() * 0.9) * scale;
    const jit = (rnd() - 0.5) * 0.07 * (1 + scale * 0.25), wj = (rnd() - 0.5) * 0.045;
    const c0 = col[j * 3] + jit, c1 = col[j * 3 + 1] + jit + wj, c2 = col[j * 3 + 2] + jit - wj;
    g.fillStyle = `rgba(${(clamp(c0, 0, 1) * 255) | 0},${(clamp(c1, 0, 1) * 255) | 0},${(clamp(c2, 0, 1) * 255) | 0},${0.55 + rnd() * 0.35})`;
    g.beginPath(); g.ellipse(uu, rr - top0, len, wid, ang, 0, Math.PI * 2); g.fill();
  }
  // 3) details: rivers, tree crowns, hedgerow trees, poplars, villages — sorted by screen row
  const visible = (u, v, t) => { const ii = at(u, v); const d = Rfull.dist[ii]; return d > 0 && Math.abs(d - t) < Math.max(160, t * 0.05); };
  const inBand = (t) => t >= band.a * 0.96 && t <= band.b * 1.04;
  const projG = (x, y) => { const z = hs(x, y); const t0 = cam.hdist(x, y); const p = cam.project(x, y, exz(cam, z, t0)); return [p[0], p[1], t0, z]; };
  const rgb = (c, a = 1) => `rgba(${(clamp(c[0], 0, 1) * 255) | 0},${(clamp(c[1], 0, 1) * 255) | 0},${(clamp(c[2], 0, 1) * 255) | 0},${a})`;
  const colAt = (u, v) => { const j = at(u, v); return [col[j * 3], col[j * 3 + 1], col[j * 3 + 2]]; };
  const hazeK = (t) => 0.74 * (1 - Math.exp(-t / 20000)) + 0.05 * smooth(17000, 30000, t);
  const hazeC = (t) => mix3(P.hazeNear, P.hazeFar, smooth(8000, 30000, t));
  const hz = (c, t) => mix3(c, hazeC(t), hazeK(t));
  // rivers
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const rv of rivers) {
    const pa = projG(rv.a[0], rv.a[1]), pb = projG(rv.b[0], rv.b[1]);
    const tm = (pa[2] + pb[2]) / 2; if (!inBand(tm) || pa[2] < 200 || (tm > 20000 && rv.acc < 20000)) continue;
    const um = (pa[0] + pb[0]) / 2, vm = (pa[1] + pb[1]) / 2; if (um < -20 || um > HW + 20 || vm < top0 - 5 || vm > bottom + 5) continue;
    if (!visible(um, vm, tm)) continue;
    const wm = clamp(4 + 4 * Math.log2(rv.acc / RIV_T), 4, 26) * 1.15; const wpx = Math.max(0.7, (wm * HF) / tm);
    g.strokeStyle = rgb(hz([0.22, 0.45, 0.40], tm), 0.85); g.lineWidth = wpx + Math.max(0.6, wpx * 0.45);
    g.beginPath(); g.moveTo(pa[0], pa[1] - top0); g.lineTo(pb[0], pb[1] - top0); g.stroke();
  }
  for (const rv of rivers) {
    const pa = projG(rv.a[0], rv.a[1]), pb = projG(rv.b[0], rv.b[1]);
    const tm = (pa[2] + pb[2]) / 2; if (!inBand(tm) || pa[2] < 200 || (tm > 20000 && rv.acc < 20000)) continue;
    const um = (pa[0] + pb[0]) / 2, vm = (pa[1] + pb[1]) / 2; if (um < -20 || um > HW + 20 || vm < top0 - 5 || vm > bottom + 5) continue;
    if (!visible(um, vm, tm)) continue;
    const wm = clamp(4 + 4 * Math.log2(rv.acc / RIV_T), 4, 26) * 1.15; const wpx = Math.max(0.5, (wm * HF) / tm);
    g.strokeStyle = rgb(hz([0.56, 0.78, 0.90], tm), 1); g.lineWidth = wpx;
    g.beginPath(); g.moveTo(pa[0], pa[1] - top0); g.lineTo(pb[0], pb[1] - top0); g.stroke();
  }
  const sprites = [];
  // forest crowns + hedgerow trees
  const rT = rng(band.id.charCodeAt(1) * 31 + 5);
  for (let r = top0; r < bottom; r++) for (let u = 0; u < HW; u++) {
    const i = r * HW + u; if (alpha[i] <= 0.02) continue;
    const t = R.dist[i]; const fo = forestA[i], he = hedgeA[i];
    if (fo < 0.3 && he < 0.35) continue;
    const sz = clamp((26 * HF) / t, 1, 34);
    if (sz < 1.5) continue;
    if (fo >= 0.3) {
      const pr = smooth(0.3, 0.75, fo) / (0.55 * sz * 0.42 * sz);
      if (rT() > pr * 1.6) continue;
      sprites.push({ k: 0, u: u + rT() - 0.5, v: r + rT() * 0.8, s: sz * (0.75 + rT() * 0.5), c: colAt(u, r), lit: litA[i], t });
    } else {
      const s2 = sz * 0.8; const pr = smooth(0.35, 0.8, he) / (1.6 * s2);
      if (rT() > pr) continue;
      sprites.push({ k: 1, u: u + rT() - 0.5, v: r, s: s2 * (0.7 + rT() * 0.6), c: colAt(u, r), lit: litA[i], t });
    }
  }
  // poplars along the plain rivers
  for (const rv of rivers) {
    if (rv.acc < RIV_T * 3) continue;
    const dx = rv.b[0] - rv.a[0], dy = rv.b[1] - rv.a[1], L = Math.hypot(dx, dy) || 1;
    for (let k = 0; k < 2; k++) {
      const side = k ? 1 : -1, h1 = hash2((rv.a[0] * 13) | 0, (rv.a[1] * 7 + k) | 0); if (h1 < 0.35) continue;
      const off = (clamp(4 + 4.5 * Math.log2(rv.acc / RIV_T), 4, 30) * 1.0 + 20) / MPP;
      const x = rv.a[0] + dx * h1 - (dy / L) * off * side, y = rv.a[1] + dy * h1 + (dx / L) * off * side;
      if (hs(x, y) > 1320) continue;
      const [u, v, t] = projG(x, y); if (!inBand(t) || u < 0 || u >= HW || v < top0 || v >= bottom || !visible(u, v, t)) continue;
      const sz = (30 * HF) / t; if (sz < 1.6) continue;
      sprites.push({ k: 2, u, v, s: sz * (0.8 + hash2(k, (x * 31) | 0) * 0.5), c: colAt(u, v), lit: 1, t });
    }
  }
  // villages: clusters of cream walls and red/slate roofs around each real place
  for (const pl of places) {
    const N = pl.priority >= 4 ? 150 : pl.priority === 3 ? 46 : pl.kind === 'village' || pl.priority === 2 ? 18 : 7;
    const rr0 = rng(Math.round(pl.px * 1000 + pl.py));
    const R0 = (pl.priority >= 4 ? 52 : 58) * Math.sqrt(N); // metres
    for (let k = 0; k < N; k++) {
      const ang = k * 2.39996 + rr0() * 0.6, rad = R0 * Math.sqrt((k + 0.5) / N) * (0.75 + rr0() * 0.5);
      const x = pl.px + (Math.cos(ang) * rad) / MPP, y = pl.py + (Math.sin(ang) * rad * 0.8) / MPP;
      const [u, v, t] = projG(x, y); if (!inBand(t) || u < 0 || u >= HW || v < top0 || v >= bottom || !visible(u, v, t)) continue;
      const sz = (62 * HF) / t; if (sz < 1.1) continue;
      sprites.push({ k: 3, u, v, s: sz * (0.8 + rr0() * 0.45), c: colAt(u, v), lit: 1, t, slate: rr0() < 0.3, church: k === 0 && pl.priority >= 2, big: pl.priority >= 4 && k === 0 });
    }
  }
  if (band.id === 'p3') {
    // wildflowers dotted on the pasture
    const rF = rng(99);
    const FL = [[1, 1, 0.95], [1, 0.88, 0.35], [0.98, 0.7, 0.8], [0.78, 0.7, 1], [1, 1, 0.95]];
    for (let r = top0; r < bottom; r++) for (let u = 0; u < HW; u++) {
      const i = r * HW + u; if (alpha[i] <= 0.5 || forestA[i] > 0.15 || (info[i] & 15) !== 0) continue;
      const t = R.dist[i]; const sz = clamp((2.4 * HF) / t, 0.9, 4);
      if (rF() > 0.035 / sz) continue;
      sprites.push({ k: 6, u, v: r, s: sz, c: FL[(rF() * FL.length) | 0], lit: litA[i], t });
    }
    // grass tufts: short upright strokes, darker in shade, sunlit tips
    for (let r = top0; r < bottom; r += 1) for (let u = 0; u < HW; u += 1) {
      const i = r * HW + u; if (alpha[i] <= 0.5 || forestA[i] > 0.3) continue;
      const t = R.dist[i]; const sz = clamp((5 * HF) / t, 1.2, 8);
      if (rF() > 0.06 / sz) continue;
      sprites.push({ k: 7, u, v: r, s: sz, c: colAt(u, r), lit: litA[i], t, a: (rF() - 0.5) * 0.6 });
    }
    // the shepherd's hut and the flock
    const hutX = CLEAR.x - 120 / MPP, hutY = CLEAR.y - 260 / MPP;
    { const [u, v, t] = projG(hutX, hutY); sprites.push({ k: 5, u, v, s: (64 * HF) / t, c: colAt(u, v), lit: 1, t }); scene.hut = { u, v }; }
    const rS = rng(4242);
    for (let k = 0; k < 34; k++) {
      const a = rS() * Math.PI * 2, rr = Math.sqrt(rS()) * 260;
      const x = CLEAR.x + (60 + Math.cos(a) * rr * 1.5) / MPP, y = CLEAR.y + (40 + Math.sin(a) * rr * 0.7) / MPP;
      const [u, v, t] = projG(x, y); if (!visible(u, v, t)) continue;
      sprites.push({ k: 4, u, v, s: (17 * HF) / t * (0.85 + rS() * 0.3), c: colAt(u, v), lit: litA[at(u, v)], t, flip: rS() < 0.5 });
    }
    scene.flock = projG(CLEAR.x + 60 / MPP, CLEAR.y + 40 / MPP).slice(0, 2);
  }
  sprites.sort((a, b) => a.v - b.v);
  console.log(band.id, 'sprites', sprites.length);
  for (const sp of sprites) drawSprite(g, sp, top0, hz, rgb, rT);
  // 4) mask (crisp silhouettes, feathered band edge)
  const mc = createCanvas(HW, ch), mg = mc.getContext('2d'), md = mg.createImageData(HW, ch);
  for (let r = top0; r < bottom; r++) for (let u = 0; u < HW; u++) { const i = r * HW + u, o = ((r - top0) * HW + u) * 4; md.data[o + 3] = alpha[i] * 255; }
  mg.putImageData(md, 0, 0);
  g.globalCompositeOperation = 'destination-in'; g.drawImage(mc, 0, 0); g.globalCompositeOperation = 'source-over';

  writeWebp(cv2, `${OUTDIR}/${band.id}.webp`);
  if (PREV) fs.writeFileSync(`${PREV}/${band.id}.png`, cv2.toBuffer('image/png'));
  scene.planes.push({ id: band.id, D: Math.round(D), top: top0, rows: ch, file: `planes/${band.id}.webp` });
  console.timeEnd(band.id);
}

// ---------------------------------------------------------------- labels (real projected positions)
for (const p of places) {
  const z = hs(p.px, p.py); if (cam.project(p.px, p.py, z)[2] <= 0) continue; const t0 = cam.hdist(p.px, p.py);
  const [u, v, d] = cam.project(p.px, p.py, exz(cam, z, t0)); if (u < 0 || u >= HW || v < 0 || v >= HH) continue;
  const i = (Math.round(v) * HW + Math.round(u));
  const vis = Rfull.dist[i] && Math.abs(Rfull.dist[i] - t0) < Math.max(400, t0 * 0.08);
  if (!vis) continue;
  const band = BANDS.findIndex((b) => t0 >= b.a && t0 < b.b);
  scene.labels.push({ name: p.name, u: Math.round(u * 10) / 10, v: Math.round(v * 10) / 10, plane: BANDS[band].id, dist: Math.round(t0), priority: p.priority, kind: p.kind, altitude: p.altitude ?? Math.round(z), altKnown: p.altitude != null, municipality: p.municipality, description: p.description });
}
if (!ONLY) fs.writeFileSync('public/propostes/multipla/scene.json', JSON.stringify(scene));
console.log('labels', scene.labels.length, scene.labels.filter((l) => l.priority >= 2).map((l) => l.name + ':' + l.plane).join(', '));
