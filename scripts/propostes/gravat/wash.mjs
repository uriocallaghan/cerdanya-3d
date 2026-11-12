// Hand colouring: transparent watercolour washes laid over the print, slightly off register,
// pooling and darkening at their edges, granulating in the paper's tooth, skipping a sliver here
// and there. Worked in absorbance (Beer–Lambert) so washes multiply like real pigment.
import { createCanvas } from '@napi-rs/canvas';
import sharp from 'sharp';
import { boxBlur } from './hatch.mjs';
import { fbm, vnoise, hash2 } from './compose.mjs';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const absorb = (c, k = 1) => c.map((v) => -Math.log(Math.max(8, v) / 255) * k);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

const P = {
  zenith: absorb(hex('#a8cdf0')), horizon: absorb(hex('#f6efd9')), cloudShade: absorb(hex('#d9d3e6')),
  farMtn: absorb(hex('#b4bfdf')), rock: absorb(hex('#cdbfa8')), snowShade: absorb(hex('#cfd8ee')),
  meadowSun: absorb(hex('#d2e290')), meadowShade: absorb(hex('#a2c48c')), alpine: absorb(hex('#cfd79a')),
  forest: absorb(hex('#5f9a7c')), forestFar: absorb(hex('#86a9a0')),
  fields: ['#e6d58e', '#c9df8a', '#b4d47a', '#dcc68c', '#a9cb88', '#d7dc94'].map((h) => absorb(hex(h))),
  water: absorb(hex('#93c0e2')),
  fgMeadow: absorb(hex('#c9dc80')), fgShade: absorb(hex('#86b07a')), path: absorb(hex('#ddc99a')),
  firSun: absorb(hex('#78a86c')), firShade: absorb(hex('#3f7a64')),
};

export async function makeWash(ctx) {
  const { W, H, G, region, tone, fieldKind, sky, R, paints, heroRegion } = ctx;
  const sc = 0.5, w = Math.round(W * sc), h = Math.round(H * sc);
  const A = new Float32Array(w * h * 3);
  const dens = new Float32Array(w * h); // scalar density for edge effects
  const id = new Int32Array(w * h); // wash "patch" id (different patches -> visible seams)
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
    // misregistration: the colourist's sheet sits a little off and his hand wanders
    const wx = 2.6 + 3.2 * (fbm(u / 40, v / 40) - 0.5), wy = -2.0 + 3.2 * (fbm(u / 40 + 9, v / 40 + 3) - 0.5);
    const x = clamp(Math.round(u / sc + wx), 0, W - 1), y = clamp(Math.round(v / sc + wy), 0, H - 1);
    const i = y * W + x;
    const reg = region[i];
    let a = [0, 0, 0], pid = 0;
    const d = G.dist[i];
    const fog = d ? 1 - Math.exp(-d / 20000) : 0;
    const lam = G.lam[i];
    if (reg === R.SKY || (d === 0 && reg === 0)) {
      const t = clamp(y / (G.cam.cyPix * 1.05), 0, 1);
      a = mix(P.zenith, P.horizon, Math.pow(t, 0.8));
      if (sky.OWN[i] >= 0) {
        const s = sky.S[i];
        a = mix([0, 0, 0], P.cloudShade, smooth(0.35, 0.8, s) * 0.9);
        pid = 2;
      } else pid = 1;
      // the colourist stops a little short of the cloud edges
      if (sky.OWN[i] < 0) { let nearC = 0; for (const [ox, oy] of [[6, 0], [-6, 0], [0, 6], [0, -6]]) { const j = clamp(y + oy, 0, H - 1) * W + clamp(x + ox, 0, W - 1); if (sky.OWN[j] >= 0) nearC = 1; } if (nearC) a = a.map((q) => q * 0.35); }
    } else if (reg >= 20 && reg < 30) {
      const t = tone[i];
      a = mix(P.firSun, P.firShade, smooth(0.25, 0.7, t)); pid = 30 + reg;
    } else if (reg === R.FG || reg === R.PATH) {
      if (reg === R.PATH) { a = P.path.slice(); pid = 9; }
      else { a = mix(P.fgMeadow, P.fgShade, smooth(0.25, 0.55, tone[i])); pid = 8; }
      a = a.map((q) => q * (0.85 + 0.35 * fbm(x / 90, y / 90)));
    } else if (reg === 0 && d) {
      // covered by an object: let the paints below decide; keep the land colour underneath
      a = mix(P.meadowSun, P.forest, G.forest[i] > 0.55 ? 0.8 : 0.1); pid = 3;
    } else if (reg === R.FOREST) {
      a = mix(P.forest, P.forestFar, smooth(2000, 15000, d)); pid = 4;
    } else if (reg === R.SNOW) {
      a = lam < 0.45 ? P.snowShade.map((q) => q * 0.8) : [0, 0, 0]; pid = 5;
    } else if (reg === R.ROCK) {
      a = mix(P.rock, P.farMtn, 0.35); pid = 6;
    } else if (reg === R.WATER) {
      a = P.water.slice(); pid = 7;
    } else if (reg >= R.FIELD0) {
      const k = fieldKind[i];
      a = P.fields[Math.floor(hash2(reg, 7) * P.fields.length)].slice();
      if (k < 0.24) a = a.map((q) => q * 0.55); // hay meadows: barely tinted
      pid = 100 + (reg % 100000);
    } else {
      const alp = smooth(1700, 2200, G.wz[i]);
      a = mix(mix(P.meadowSun, P.meadowShade, smooth(0.35, 0.8, 1 - lam)), P.alpine, alp); pid = 10;
    }
    // aerial perspective: far washes go blue-violet and thin
    if (d && reg !== R.SNOW) a = mix(a, P.farMtn, smooth(5000, 30000, d) * 0.85).map((q) => q * (1 - 0.35 * fog));
    const o = (v * w + u) * 3;
    A[o] = a[0]; A[o + 1] = a[1]; A[o + 2] = a[2];
    id[v * w + u] = pid;
  }
  // object paints (roofs, walls, beasts, fence...) rasterised at wash scale, slightly off register
  if (paints.length) {
    const cv = createCanvas(w, h), c2 = cv.getContext('2d');
    c2.setTransform(sc, 0, 0, sc, 1.6, -1.0);
    const order = paints.slice().sort((p, q) => (q.d ?? 0) - (p.d ?? 0));
    for (const p of order) {
      c2.fillStyle = p.color;
      c2.globalAlpha = (p.alpha ?? 1) * (p.d ? Math.max(0.25, 1 - p.d / 16000) : 1);
      c2.beginPath();
      for (let k = 0; k < p.poly.length; k += 2) (k ? c2.lineTo : c2.moveTo).call(c2, p.poly[k], p.poly[k + 1]);
      c2.closePath(); c2.fill();
    }
    const im = c2.getImageData(0, 0, w, h).data;
    for (let k = 0; k < w * h; k++) {
      const al = im[k * 4 + 3] / 255;
      if (al <= 0.01) continue;
      const c = [im[k * 4] / al, im[k * 4 + 1] / al, im[k * 4 + 2] / al];
      const a = absorb(c);
      for (let ch = 0; ch < 3; ch++) A[k * 3 + ch] = A[k * 3 + ch] * (1 - al) + a[ch] * al;
      if (al > 0.5) id[k] = 50000 + Math.round(c[0]);
    }
  }
  // soften (wet-in-wet bleeding across a pixel or two)
  const ch = [0, 1, 2].map((c) => { const a = new Float32Array(w * h); for (let k = 0; k < w * h; k++) a[k] = A[k * 3 + c]; boxBlur(a, w, h, 1); return a; });
  for (let k = 0; k < w * h; k++) dens[k] = ch[0][k] + ch[1][k] + ch[2][k];
  const bl = Float32Array.from(dens); boxBlur(bl, w, h, 4); boxBlur(bl, w, h, 4);
  // seams between patches: pigment gathers at the drying edge of each patch
  const seam = new Float32Array(w * h);
  for (let v = 1; v < h - 1; v++) for (let u = 1; u < w - 1; u++) {
    const k = v * w + u, p = id[k];
    if (id[k - 1] !== p || id[k + 1] !== p || id[k - w] !== p || id[k + w] !== p) seam[k] = 1;
  }
  boxBlur(seam, w, h, 2);
  const out = Buffer.alloc(w * h * 4);
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
    const k = v * w + u;
    const x = u / sc, y = v / sc;
    // edge darkening where the patch is denser than its surroundings, and at seams
    const edge = Math.max(0, dens[k] - bl[k]) / (dens[k] + 0.05);
    let f = 1 + 0.9 * edge + 0.45 * seam[k];
    // pooling (blooms) and granulation in the paper's tooth
    f *= 0.78 + 0.42 * fbm(x / 70 + 3, y / 70 + 7);
    f *= 0.9 + 0.2 * vnoise(x / 2.3, y / 2.3);
    // unpainted slivers where the brush ran dry
    const dry = smooth(0.66, 0.74, fbm(x / 26 + 40, y / 26)) * smooth(0.2, 0.6, seam[k] + 0.25);
    f *= 1 - 0.85 * dry;
    // the colourist's washes are pale: keep it delicate
    f *= 0.6;
    for (let c = 0; c < 3; c++) out[k * 4 + c] = clamp(Math.round(255 * Math.exp(-ch[c][k] * f)), 0, 255);
    out[k * 4 + 3] = 255;
  }
  return sharp(out, { raw: { width: w, height: h, channels: 4 } }).removeAlpha().webp({ quality: 82, smartSubsample: true }).toBuffer();
}
