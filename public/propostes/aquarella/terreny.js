// Aquarel·la — what the painter knows about the ground, in map space:
// light and shadow from the relief, forest and field tone from the orthophoto
// (used as information only; the photo itself is never shown).
import { boxBlur } from './projeccio.js';

const sst = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export function analyse(terrain, orto /* RGBA bytes, same size */, mpp) {
  const { elev, w, h } = terrain, n = w * h;
  const inside = new Float32Array(n);
  for (let i = 0; i < n; i++) inside[i] = elev[i] > 100 ? 1 : 0;
  // fill the outside with the nearest inside elevation-ish value so blurs do not drag zeros in
  const filled = new Float32Array(elev);
  { const known = new Float32Array(inside);
    for (const r of [3, 8, 20, 50, 120]) {
      const src = new Float32Array(n); for (let i = 0; i < n; i++) src[i] = known[i] ? filled[i] : 0;
      const wsum = boxBlur(known, w, h, r, 2), esum = boxBlur(src, w, h, r, 2);
      for (let i = 0; i < n; i++) if (!known[i] && wsum[i] > 0.02) { filled[i] = esum[i] / wsum[i]; known[i] = 1; }
    }
    for (let i = 0; i < n; i++) if (!known[i]) filled[i] = 1500; }
  const fine = boxBlur(filled, w, h, 1, 1), coarse = boxBlur(filled, w, h, 4, 2);
  // sun from the south-south-west, fairly low: afternoon light down the valley
  const sa = (205 * Math.PI) / 180, se = (36 * Math.PI) / 180;
  const lx = Math.sin(sa) * Math.cos(se), ly = -Math.cos(sa) * Math.cos(se), lz = Math.sin(se);
  const shadeOf = (src, out, slopeOut) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, xm = x > 0 ? i - 1 : i, xp = x < w - 1 ? i + 1 : i, ym = y > 0 ? i - w : i, yp = y < h - 1 ? i + w : i;
      const zx = (src[xp] - src[xm]) / (2 * mpp), zy = (src[yp] - src[ym]) / (2 * mpp);
      const nl = Math.hypot(zx, zy, 1);
      out[i] = Math.max(0, (-zx * lx - zy * ly + lz) / nl);
      if (slopeOut) slopeOut[i] = Math.hypot(zx, zy);
    }
  };
  const shadeF = new Float32Array(n), shadeC = new Float32Array(n), slope = new Float32Array(n);
  shadeOf(fine, shadeF, slope); shadeOf(coarse, shadeC, null);
  // orthophoto: luminance against its neighbourhood, and how golden a patch is
  const lum = new Float32Array(n), gold = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = orto[i * 4] / 255, g = orto[i * 4 + 1] / 255, b = orto[i * 4 + 2] / 255;
    lum[i] = inside[i] ? 0.3 * r + 0.59 * g + 0.11 * b : 0;
    gold[i] = inside[i] ? Math.max(0, r - g) / (r + g + b + 0.02) : 0;
  }
  const insB = boxBlur(inside, w, h, 28, 2), lumB = boxBlur(lum, w, h, 28, 2);
  const forest = new Float32Array(n), plain = new Float32Array(n), tone = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!inside[i]) continue;
    const rel = lum[i] / Math.max(0.02, lumB[i] / Math.max(0.05, insB[i]));
    const z = elev[i];
    const band = sst(1020, 1250, z) * (1 - sst(2150, 2420, z));
    // darker than the surroundings, on a slope, more readily on the shaded side
    forest[i] = sst(1.02, 0.74, rel + (shadeC[i] - 0.55) * 0.22) * band * sst(0.05, 0.16, slope[i] + 0.04);
    plain[i] = (1 - sst(0.07, 0.16, slope[i])) * (1 - sst(1330, 1620, z));
    tone[i] = sst(0.015, 0.11, gold[i]) * 0.75 + sst(0.95, 1.35, rel) * 0.25;
  }
  const forestS = boxBlur(forest, w, h, 2, 2), plainS = boxBlur(plain, w, h, 3, 2), toneS = boxBlur(tone, w, h, 1, 1);
  for (let i = 0; i < n; i++) plainS[i] *= 1 - sst(0.35, 0.6, forestS[i]);
  return { w, h, inside, elev: filled, shadeF, shadeC, slope, forest: forestS, plain: plainS, tone: toneS };
}

/** Pack the layers into two RGBA8 map-space textures. */
export function packLayers(L) {
  const n = L.w * L.h, A = new Uint8Array(n * 4), B = new Uint8Array(n * 4);
  const q = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let i = 0; i < n; i++) {
    A[i * 4] = q((L.elev[i] - 900) / 2100); A[i * 4 + 1] = q(L.shadeF[i]); A[i * 4 + 2] = q(L.shadeC[i]); A[i * 4 + 3] = q(L.forest[i]);
    B[i * 4] = q(L.tone[i]); B[i * 4 + 1] = q(L.plain[i]); B[i * 4 + 2] = q(L.slope[i] * 1.2); B[i * 4 + 3] = q(L.inside[i]);
  }
  return { A, B };
}
