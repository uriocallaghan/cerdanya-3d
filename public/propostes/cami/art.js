// «Camí» — the paint box: seeded randomness, the palette through the day and a small
// library of hand-wobbled drawn things (firs, trees, houses, churches, cows, sheep…).
// Every function returns SVG markup (strings); nothing here touches the DOM.

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const r1 = (v) => Math.round(v * 10) / 10;

export function rngFrom(seed) {
  let s = seed | 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const hash = (a, b = 0) => { let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return (h ^ (h >>> 16)) >>> 0; };
const h01 = (a, b) => hash(a, b) / 4294967296;
/** Smooth 1-D value noise in −1…1. */
export function noise(x, seed = 0) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return lerp(h01(i, seed), h01(i + 1, seed), u) * 2 - 1;
}

// ───────────────────────────── palette through the day ─────────────────────────────
// keyed by kilometres walked: dawn in the gorge → noon on the plain → gold → alpenglow.
const KEYS = [
  { km: 0, // misty dawn
    skyTop: '#6f9be0', skyMid: '#b3caf0', skyLow: '#fbe3d0', haze: '#f3eef0',
    meadowL: '#b6d880', meadow: '#8dc67c', meadowD: '#5ea67e', gold: '#e2d68a', gold2: '#c9c183', wheat: '#e9e3b4', earth: '#c3b08c',
    forest: '#38806a', forestD: '#22605a', forestL: '#62a680',
    rock: '#b0b3d0', rockD: '#8a8fb8', glow: '#ecc6cc', snow: '#fff3ee', snowD: '#cdd0ee',
    far0: '#4f8b8c', far1: '#7aa3b6', far2: '#9fb5d8', far3: '#c3c8e8',
    roof: '#bf5c48', roofD: '#964338', slate: '#6f7a9e', wall: '#f6ead6', wallD: '#cdbfd0', stone: '#e0d4c2',
    road: '#eadfc2', roadD: '#c8b792', water: '#7fb0de', waterL: '#c2def2', ink: '#3c4a74', shadow: '#4a5f96',
    cloud: '#fff6ef', cloudD: '#c2c0e4', trunk: '#7a5a4e', flowerA: '#ffffff', flowerB: '#ffe27a', flowerC: '#f29bb5' },
  { km: 7, // fresh morning
    skyTop: '#4d94e2', skyMid: '#8fc0ee', skyLow: '#e2eef2', haze: '#dfeeee',
    meadowL: '#b9d86c', meadow: '#8fc65a', meadowD: '#5fae5a', gold: '#e4d272', gold2: '#d6bd5e', wheat: '#efe39c', earth: '#cbb07c',
    forest: '#2f6b4f', forestD: '#1f5546', forestL: '#4f9160',
    rock: '#b7b2ca', rockD: '#8f8bb2', glow: '#b9b3cc', snow: '#ffffff', snowD: '#cfd9f2',
    far0: '#4c8a72', far1: '#6f9db0', far2: '#9ab6e0', far3: '#c2d0ee',
    roof: '#c8553a', roofD: '#9c3f33', slate: '#66749c', wall: '#fbefd0', wallD: '#cfc2d2', stone: '#e6d8bc',
    road: '#eedfae', roadD: '#cbb682', water: '#5aa6e0', waterL: '#b0d8f4', ink: '#3b4a6b', shadow: '#3d5f8a',
    cloud: '#ffffff', cloudD: '#b9c6ea', trunk: '#7c5a44', flowerA: '#ffffff', flowerB: '#ffdf5a', flowerC: '#f08fb0' },
  { km: 24, // high noon on the plain
    skyTop: '#3f8fe0', skyMid: '#7fb9ee', skyLow: '#dcedf2', haze: '#dcedea',
    meadowL: '#bedb66', meadow: '#93c955', meadowD: '#60ae58', gold: '#ead36a', gold2: '#dcbb54', wheat: '#f3e496', earth: '#d0b27a',
    forest: '#2f6b4f', forestD: '#1f5546', forestL: '#54975c',
    rock: '#bab3c8', rockD: '#918cb0', glow: '#bcb4c8', snow: '#ffffff', snowD: '#d0dbf2',
    far0: '#4f8c70', far1: '#6f9eae', far2: '#9bb8e2', far3: '#c4d3f0',
    roof: '#cc553a', roofD: '#a04033', slate: '#63729c', wall: '#fdf1cf', wallD: '#d2c4d0', stone: '#e8dab8',
    road: '#f0e0aa', roadD: '#cdb780', water: '#55a4e2', waterL: '#b2daf6', ink: '#3b4a6b', shadow: '#3d5f8a',
    cloud: '#ffffff', cloudD: '#b6c5ec', trunk: '#7c5a44', flowerA: '#ffffff', flowerB: '#ffdc50', flowerC: '#ee86ac' },
  { km: 38, // warm afternoon
    skyTop: '#4a8ad8', skyMid: '#95bde6', skyLow: '#f7e8c2', haze: '#f4ebd2',
    meadowL: '#cbd960', meadow: '#9ec450', meadowD: '#66a655', gold: '#eec85a', gold2: '#dfae48', wheat: '#f6e08c', earth: '#d4ae70',
    forest: '#316a48', forestD: '#20523f', forestL: '#5e9450',
    rock: '#c4b2c0', rockD: '#9a8cae', glow: '#cdb6bc', snow: '#fff8e4', snowD: '#d4d2ee',
    far0: '#568a70', far1: '#7c9cac', far2: '#a4b2dc', far3: '#cdd0ec',
    roof: '#d25a36', roofD: '#a34230', slate: '#6a739c', wall: '#fff0c6', wallD: '#d6c2c8', stone: '#ecd9b0',
    road: '#f2dc9e', roadD: '#d0b474', water: '#5a9fd8', waterL: '#bcdcf2', ink: '#3f486c', shadow: '#48609a',
    cloud: '#fffaf0', cloudD: '#c2bfe4', trunk: '#80583e', flowerA: '#fffdf2', flowerB: '#ffd648', flowerC: '#f0849c' },
  { km: 47, // golden hour
    skyTop: '#5a84cc', skyMid: '#aab6e0', skyLow: '#ffd9a2', haze: '#fbddb0',
    meadowL: '#d8cf5a', meadow: '#acb94c', meadowD: '#6e9b52', gold: '#f0c052', gold2: '#dc9f44', wheat: '#f8da86', earth: '#d2a468',
    forest: '#2f5f4a', forestD: '#1f4a44', forestL: '#6c9048',
    rock: '#d2aeb0', rockD: '#a086a8', glow: '#ecb898', snow: '#ffe9c8', snowD: '#d6c0de',
    far0: '#5c7f7c', far1: '#8690b6', far2: '#b2a4d2', far3: '#e2c4d6',
    roof: '#d6603a', roofD: '#a64632', slate: '#70709a', wall: '#ffe8b6', wallD: '#d8b8bc', stone: '#f0d4a4',
    road: '#f4d696', roadD: '#d2ac6c', water: '#6f9ad2', waterL: '#ffd9b0', ink: '#44446e', shadow: '#54589c',
    cloud: '#fff0d0', cloudD: '#d0b2d2', trunk: '#80563c', flowerA: '#fff6da', flowerB: '#ffcf48', flowerC: '#f08090' },
  { km: 53.5, // alpenglow, first stars
    skyTop: '#2f3f8c', skyMid: '#7f74bc', skyLow: '#f7a9a6', haze: '#cfa3c2',
    meadowL: '#9db487', meadow: '#739c80', meadowD: '#4c7b78', gold: '#c0b086', gold2: '#b0966e', wheat: '#d8c69a', earth: '#b0907a',
    forest: '#2b5359', forestD: '#1d404f', forestL: '#51796a',
    rock: '#b49cb4', rockD: '#84789f', glow: '#f6a698', snow: '#ffc8be', snowD: '#b49ed8',
    far0: '#4a6488', far1: '#6f73ae', far2: '#a684c0', far3: '#ee9fa8',
    roof: '#b85a4c', roofD: '#8a4444', slate: '#5c5e8e', wall: '#f0d2c0', wallD: '#b8a0c0', stone: '#d8bcae',
    road: '#dcc4aa', roadD: '#b79c8c', water: '#8a8ad0', waterL: '#ffc2b6', ink: '#3a3a6c', shadow: '#4a4a92',
    cloud: '#ffd2c2', cloudD: '#a88ecb', trunk: '#6a4c48', flowerA: '#f6e6ea', flowerB: '#e8c880', flowerC: '#d88aa8' },
];
const toRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const toHex = (c) => '#' + c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
export const mix = (a, b, t) => { const A = toRgb(a), B = toRgb(b); return toHex([lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t)]); };
const NAMES = Object.keys(KEYS[0]).filter((k) => k !== 'km');
const cache = new Map();
/** The colours of the hour at kilometre `km` of the walk (cached per 250 m). */
export function paletteAt(km) {
  const q = Math.round(clamp(km, 0, 53.5) * 4) / 4;
  let p = cache.get(q);
  if (p) return p;
  let i = 0;
  while (i < KEYS.length - 2 && q > KEYS[i + 1].km) i++;
  const a = KEYS[i], b = KEYS[i + 1], t = clamp((q - a.km) / (b.km - a.km));
  p = { km: q };
  for (const n of NAMES) p[n] = mix(a[n], b[n], t);
  // where the sun stands: shadows fall towards the walker at dawn, ahead of him at dusk
  const day = q / 53.5;
  p.shx = lerp(-7, 9, day); p.shy = lerp(2.5, -3.5, day); p.shl = 0.75 + Math.abs(day - 0.45) * 1.5;
  cache.set(q, p);
  return p;
}
export const PALETTE_KEYS = KEYS;

// ───────────────────────────── path helpers ─────────────────────────────
export const poly = (pts) => 'M' + pts.map((p) => r1(p[0]) + ' ' + r1(p[1])).join('L') + 'Z';
export const line = (pts) => 'M' + pts.map((p) => r1(p[0]) + ' ' + r1(p[1])).join('L');
/** Closed soft shape through the midpoints of `pts` (quadratic), like a loaded brush. */
export function soft(pts) {
  const n = pts.length; let d = '';
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n], mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
    d += i === 0 ? `M${r1((pts[n - 1][0] + p[0]) / 2)} ${r1((pts[n - 1][1] + p[1]) / 2)}` : '';
    d += `Q${r1(p[0])} ${r1(p[1])} ${r1(mx)} ${r1(my)}`;
  }
  return d + 'Z';
}
export function softOpen(pts) {
  let d = `M${r1(pts[0][0])} ${r1(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) { const p = pts[i], q = pts[i + 1]; d += `Q${r1(p[0])} ${r1(p[1])} ${r1((p[0] + q[0]) / 2)} ${r1((p[1] + q[1]) / 2)}`; }
  const l = pts[pts.length - 1]; return d + `L${r1(l[0])} ${r1(l[1])}`;
}
export function blobPts(cx, cy, rx, ry, rng, n = 9, wob = 0.16) {
  const pts = [], a0 = rng() * 6.28;
  for (let i = 0; i < n; i++) { const a = a0 + (i / n) * 6.283, k = 1 + (rng() - 0.5) * 2 * wob; pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]); }
  return pts;
}
export const blob = (cx, cy, rx, ry, rng, n, wob) => soft(blobPts(cx, cy, rx, ry, rng, n, wob));
export const dot = (x, y, r) => `M${r1(x - r)} ${r1(y)}a${r1(r)} ${r1(r)} 0 1 0 ${r1(r * 2)} 0a${r1(r)} ${r1(r)} 0 1 0 ${r1(-r * 2)} 0`;
export const P = (d, fill, extra = '') => `<path d="${d}" fill="${fill}"${extra}/>`;
export const S = (d, stroke, w, extra = '') => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`;
const inked = (pal, w = 0.6) => ` stroke="${pal.ink}" stroke-width="${w}" stroke-linejoin="round" stroke-opacity=".55"`;
const jit = (rng, a) => (rng() - 0.5) * 2 * a;

/** Cast shadow on the grass: a violet-blue smear leaning the way of the sun. */
export function shadow(x, y, w, pal, k = 1) {
  const dx = pal.shx * pal.shl * k * 0.6, dy = pal.shy * pal.shl * k * 0.6 + 0.6;
  return `<path d="${soft([[x - w * 0.5, y - 0.6], [x + w * 0.5, y - 0.6], [x + w * 0.55 + dx, y + dy], [x + dx * 1.25, y + dy * 1.3 + 1], [x - w * 0.45 + dx * 0.6, y + dy * 0.6 + 1.6]])}" fill="${pal.shadow}" fill-opacity=".3"/>`;
}

// ───────────────────────────── trees ─────────────────────────────
/** Body of a fir as path data only (so many can be merged into one path). */
export function firD(x, y, h, rng) {
  const w = h * (0.36 + rng() * 0.1), j = () => jit(rng, h * 0.02);
  return poly([[x + j(), y - h], [x + w * 0.24, y - h * 0.63 + j()], [x + w * 0.1, y - h * 0.63], [x + w * 0.4, y - h * 0.33 + j()], [x + w * 0.2, y - h * 0.33], [x + w * 0.56, y - h * 0.05 + j()],
    [x - w * 0.56, y - h * 0.05 + j()], [x - w * 0.2, y - h * 0.33], [x - w * 0.4, y - h * 0.33 + j()], [x - w * 0.1, y - h * 0.63], [x - w * 0.24, y - h * 0.63 + j()]]);
}
/** Sunny-side dab of a fir. */
export function firLightD(x, y, h, side = -1) {
  const w = h * 0.4;
  return poly([[x, y - h * 0.96], [x + side * w * 0.2, y - h * 0.66], [x + side * w * 0.05, y - h * 0.62], [x + side * w * 0.34, y - h * 0.36], [x + side * w * 0.1, y - h * 0.32], [x + side * w * 0.44, y - h * 0.09], [x, y - h * 0.12]]);
}
export function fir(x, y, h, pal, rng, dark = false) {
  const side = pal.shx > 0 ? -1 : 1;
  return shadow(x, y, h * 0.34, pal, h / 22) + `<path d="M${r1(x - h * 0.035)} ${r1(y - h * 0.08)}h${r1(h * 0.07)}V${r1(y)}h${r1(-h * 0.07)}Z" fill="${pal.trunk}"/>`
    + P(firD(x, y, h, rng), dark ? pal.forestD : pal.forest) + P(firLightD(x, y, h, side), pal.forestL, ' fill-opacity=".8"');
}
export function roundTree(x, y, r, pal, rng, tone = 0) {
  const c = tone === 1 ? pal.meadowD : tone === 2 ? mix(pal.meadowD, pal.gold2, 0.45) : mix(pal.forest, pal.meadowD, 0.45);
  const l = tone === 2 ? pal.gold : mix(pal.meadowL, pal.meadow, 0.5), sx = pal.shx > 0 ? -1 : 1;
  return shadow(x, y, r * 1.5, pal, r / 7)
    + `<path d="M${r1(x - r * 0.12)} ${r1(y - r * 0.9)}L${r1(x - r * 0.16)} ${r1(y)}h${r1(r * 0.32)}L${r1(x + r * 0.12)} ${r1(y - r * 0.9)}Z" fill="${pal.trunk}"/>`
    + P(blob(x, y - r * 1.55, r, r * 0.92, rng, 8, 0.16), c)
    + P(blob(x + sx * r * 0.28, y - r * 1.82, r * 0.56, r * 0.5, rng, 7, 0.2), l, ' fill-opacity=".85"');
}
export function poplar(x, y, h, pal, rng, autumn = false) {
  const w = h * 0.15, c = autumn ? mix(pal.gold2, pal.meadowD, 0.35) : mix(pal.meadowD, pal.forest, 0.35), sx = pal.shx > 0 ? -1 : 1;
  return shadow(x, y, w * 2.4, pal, h / 26) + `<path d="M${r1(x - 0.5)} ${r1(y - h * 0.3)}v${r1(h * 0.3)}h1v${r1(-h * 0.3)}Z" fill="${pal.trunk}"/>`
    + P(soft([[x, y - h], [x + w, y - h * 0.78], [x + w * 1.15, y - h * 0.45], [x + w * 0.7, y - h * 0.14], [x, y - h * 0.1], [x - w * 0.7, y - h * 0.14], [x - w * 1.15, y - h * 0.45], [x - w + jit(rng, 0.6), y - h * 0.78]]), c)
    + P(soft([[x + sx * w * 0.1, y - h * 0.94], [x + sx * w * 0.9, y - h * 0.7], [x + sx * w * 0.85, y - h * 0.4], [x + sx * w * 0.25, y - h * 0.3], [x + sx * w * 0.2, y - h * 0.6]]), autumn ? pal.gold : pal.meadowL, ' fill-opacity=".7"');
}
export function bush(x, y, r, pal, rng) {
  return P(blob(x, y - r * 0.6, r, r * 0.7, rng, 7, 0.2), mix(pal.forest, pal.meadowD, 0.55)) + P(blob(x - r * 0.25, y - r * 0.85, r * 0.5, r * 0.35, rng, 6, 0.2), pal.meadow, ' fill-opacity=".8"');
}

// ───────────────────────────── buildings ─────────────────────────────
/** A little house: lit front, violet-shaded gable end, red (or slate) roof. */
export function house(x, y, w, pal, rng, o = {}) {
  const h = w * (0.52 + rng() * 0.22), rh = w * (0.3 + rng() * 0.12), side = w * 0.34, slate = o.slate, flip = o.flip ? -1 : 1;
  const roof = slate ? pal.slate : pal.roof, roofD = slate ? mix(pal.slate, pal.ink, 0.35) : pal.roofD, wall = o.stone ? pal.stone : pal.wall;
  const x0 = x - (w / 2) * flip, x1 = x + (w / 2) * flip, x2 = x1 + side * flip, j = () => jit(rng, 0.35);
  let s = shadow(x + side * flip * 0.3, y, w + side, pal, h / 9);
  // gable end (in shade)
  s += P(poly([[x1, y + j()], [x2, y - 0.8 + j()], [x2, y - h - 0.6], [x1 + (side / 2) * flip, y - h - rh * 0.95 + j()], [x1, y - h]]), pal.wallD, inked(pal, 0.5));
  // front
  s += P(poly([[x0 + j(), y], [x1, y + j()], [x1, y - h], [x0, y - h + j()]]), wall, inked(pal, 0.5));
  // roof: front slope + ridge
  s += P(poly([[x0 - 1.2 * flip, y - h + 0.5], [x1 + 0.4 * flip, y - h + 0.5], [x1 + (side / 2) * flip, y - h - rh + j()], [x0 + (side / 2 - 1.2) * flip, y - h - rh + j()]]), roof, inked(pal, 0.5));
  s += P(poly([[x1 + 0.4 * flip, y - h + 0.5], [x1 + (side / 2) * flip, y - h - rh], [x2 + 1 * flip, y - h + 0.2]]), roofD, ' fill-opacity=".0"');
  // windows and door
  const win = mix(pal.ink, pal.shadow, 0.4), nw = w > 13 ? 3 : w > 8 ? 2 : 1, ww = Math.max(1, w * 0.1), wh = h * 0.24;
  let d = '';
  for (let i = 0; i < nw; i++) { const wx = x0 + flip * (w * (i + 0.6)) / (nw + 0.2); d += `M${r1(wx - ww / 2)} ${r1(y - h * 0.78)}h${r1(ww)}v${r1(wh)}h${r1(-ww)}Z`; }
  if (w > 9) d += `M${r1(x0 + flip * w * 0.42 - ww * 0.6)} ${r1(y - h * 0.36)}h${r1(ww * 1.2)}V${r1(y)}h${r1(-ww * 1.2)}Z`;
  d += `M${r1(x1 + (side / 2) * flip - ww * 0.45)} ${r1(y - h * 0.92)}h${r1(ww * 0.9)}v${r1(wh * 0.9)}h${r1(-ww * 0.9)}Z`;
  s += P(d, win, ' fill-opacity=".78"');
  if (o.chimney) {
    const cxp = x0 + flip * w * 0.3;
    s += P(poly([[cxp - 1, y - h - rh * 0.55], [cxp + 1, y - h - rh * 0.55], [cxp + 1, y - h - rh - 2.2], [cxp - 1, y - h - rh - 2.2]]), pal.wallD, inked(pal, 0.4));
    if (o.smoke) s += smoke(cxp, y - h - rh - 3, pal, rng);
  }
  return s;
}
export function smoke(x, y, pal, rng) {
  let d = '';
  for (let i = 0; i < 5; i++) d += dot(x + i * 1.6 + jit(rng, 1) + Math.sin(i * 1.3) * 1.5, y - i * 4.2, 1.3 + i * 0.75);
  return P(d, pal.cloud, ' fill-opacity=".72"');
}
/** Romanesque village church: stone nave, square bell tower with a pyramid cap. */
export function church(x, y, k, pal, rng, o = {}) {
  const nw = 20 * k, nh = 10 * k, tw = 7.5 * k, th = (o.tall ? 34 : 24) * k, win = mix(pal.ink, pal.shadow, 0.4);
  const tx = x - nw * 0.5 - tw * 0.2, cap = o.slate ? pal.slate : pal.roof;
  let s = shadow(x, y, nw + tw, pal, 2.2 * k);
  // apse
  s += P(soft([[x + nw * 0.5, y], [x + nw * 0.5 + 5 * k, y], [x + nw * 0.5 + 5.5 * k, y - nh * 0.55], [x + nw * 0.5 + 2 * k, y - nh * 0.9], [x + nw * 0.5, y - nh * 0.8]]), pal.wallD, inked(pal, 0.5));
  // nave
  s += P(poly([[x - nw * 0.5, y], [x + nw * 0.5, y], [x + nw * 0.5, y - nh], [x - nw * 0.5, y - nh]]), pal.stone, inked(pal, 0.5));
  s += P(poly([[x - nw * 0.5 - 1, y - nh + 0.4], [x + nw * 0.5 + 1, y - nh + 0.4], [x + nw * 0.5 - 2.5 * k, y - nh - 6 * k], [x - nw * 0.5 + 2 * k, y - nh - 6 * k]]), o.slate ? pal.slate : pal.roof, inked(pal, 0.5));
  // tower
  s += P(poly([[tx - tw / 2, y], [tx + tw / 2, y], [tx + tw / 2, y - th], [tx - tw / 2, y - th]]), pal.stone, inked(pal, 0.5));
  s += P(poly([[tx + tw * 0.12, y], [tx + tw / 2, y], [tx + tw / 2, y - th], [tx + tw * 0.12, y - th]]), pal.wallD, ' fill-opacity=".6"');
  s += P(poly([[tx - tw / 2 - 1, y - th + 0.3], [tx + tw / 2 + 1, y - th + 0.3], [tx + jit(rng, 0.4), y - th - 9.5 * k]]), cap, inked(pal, 0.5));
  let d = '';
  for (const yy of [0.82, 0.62]) for (const xx of [-0.2, 0.2]) d += `M${r1(tx + tw * xx - 0.8 * k)} ${r1(y - th * yy)}a${r1(0.8 * k)} ${r1(0.8 * k)} 0 0 1 ${r1(1.6 * k)} 0v${r1(2.6 * k)}h${r1(-1.6 * k)}Z`;
  d += `M${r1(x - 1 * k)} ${r1(y - nh * 0.62)}a${r1(k)} ${r1(k)} 0 0 1 ${r1(2 * k)} 0v${r1(2.4 * k)}h${r1(-2 * k)}Z`;
  d += `M${r1(x + nw * 0.28 - 1.2 * k)} ${r1(y)}v${r1(-3.6 * k)}a${r1(1.2 * k)} ${r1(1.2 * k)} 0 0 1 ${r1(2.4 * k)} 0V${r1(y)}Z`;
  s += P(d, win, ' fill-opacity=".8"');
  // little cross
  s += S(`M${r1(tx)} ${r1(y - th - 9.5 * k)}v${r1(-3 * k)}M${r1(tx - 1.1 * k)} ${r1(y - th - 11.4 * k)}h${r1(2.2 * k)}`, pal.ink, 0.5);
  return s;
}

// ───────────────────────────── animals and farm things ─────────────────────────────
export function cow(x, y, k, pal, rng) {
  const f = rng() < 0.5 ? -1 : 1, brown = rng() < 0.6, body = brown ? mix('#b98a62', pal.earth, 0.3) : pal.wall, grazing = rng() < 0.6;
  let s = shadow(x, y, 9 * k, pal, 0.5 * k);
  s += S(`M${r1(x - 3 * k)} ${r1(y - 2.5 * k)}V${r1(y)}M${r1(x - 1.6 * k)} ${r1(y - 2.5 * k)}V${r1(y)}M${r1(x + 2 * k)} ${r1(y - 2.5 * k)}V${r1(y)}M${r1(x + 3.3 * k)} ${r1(y - 2.5 * k)}V${r1(y)}`, mix(pal.ink, body, 0.35), 0.8 * k);
  s += P(soft([[x - 4.5 * k, y - 5.6 * k], [x + 4.6 * k, y - 5.9 * k], [x + 5 * k, y - 2.6 * k], [x + 3 * k, y - 1.9 * k], [x - 3.4 * k, y - 1.9 * k], [x - 5 * k, y - 3 * k]]), body, inked(pal, 0.45));
  if (!brown) s += P(blob(x - 1.2 * k, y - 4.4 * k, 1.9 * k, 1.3 * k, rng, 6, 0.3) + blob(x + 2.6 * k, y - 3.3 * k, 1.3 * k, 1 * k, rng, 6, 0.3), mix('#8a5a44', pal.ink, 0.2));
  const hx = x + f * 5.4 * k, hy = grazing ? y - 1.6 * k : y - 5.6 * k;
  s += P(soft([[hx - 1.5 * k, hy - 1.6 * k], [hx + 1.5 * k, hy - 1.6 * k], [hx + f * 2.2 * k, hy + 0.9 * k], [hx + f * 0.6 * k, hy + 1.7 * k], [hx - f * 1.4 * k, hy + 0.6 * k]]), brown ? mix(body, '#fff3d8', 0.25) : body, inked(pal, 0.45));
  return s;
}
export function sheep(x, y, k, pal, rng) {
  const f = rng() < 0.5 ? -1 : 1;
  return shadow(x, y, 5.5 * k, pal, 0.35 * k)
    + S(`M${r1(x - 1.6 * k)} ${r1(y - 1.5 * k)}V${r1(y)}M${r1(x + 1.6 * k)} ${r1(y - 1.5 * k)}V${r1(y)}`, pal.ink, 0.6 * k)
    + P(blob(x, y - 3 * k, 3.3 * k, 2.2 * k, rng, 8, 0.2), mix(pal.cloud, pal.wall, 0.5), inked(pal, 0.4))
    + P(blob(x + f * 3.2 * k, y - 3.4 * k, 1.2 * k, 1 * k, rng, 6, 0.15), mix(pal.ink, pal.trunk, 0.5));
}
export function haystack(x, y, k, pal, rng) {
  return shadow(x, y, 9 * k, pal, 0.8 * k)
    + P(soft([[x - 4.5 * k, y], [x + 4.5 * k, y], [x + 4.2 * k, y - 4.5 * k], [x + 1.5 * k, y - 8.6 * k], [x - 1.5 * k, y - 8.6 * k], [x - 4.2 * k, y - 4.5 * k]]), pal.gold, inked(pal, 0.45))
    + P(soft([[x + 0.6 * k, y], [x + 4.5 * k, y], [x + 4 * k, y - 4.5 * k], [x + 1.6 * k, y - 8 * k]]), pal.gold2, ' fill-opacity=".8"')
    + S(`M${r1(x - 2 * k)} ${r1(y - 3 * k)}l${r1(0.6 * k)} ${r1(-2.4 * k)}M${r1(x - 0.2 * k)} ${r1(y - 2 * k)}l${r1(0.4 * k)} ${r1(-3 * k)}`, pal.wheat, 0.5);
}
export function bale(x, y, k, pal) {
  return shadow(x, y, 5 * k, pal, 0.4 * k) + `<ellipse cx="${r1(x)}" cy="${r1(y - 2.4 * k)}" rx="${r1(3 * k)}" ry="${r1(2.5 * k)}" fill="${pal.wheat}"${inked(pal, 0.45)}/>`
    + S(`M${r1(x - 1.2 * k)} ${r1(y - 2.4 * k)}a${r1(1.2 * k)} ${r1(1 * k)} 0 1 1 ${r1(1.2 * k)} ${r1(1 * k)}`, pal.gold2, 0.5);
}
export function fence(pts, pal) {
  let d = line(pts) + line(pts.map((p) => [p[0], p[1] - 1.8]));
  for (const p of pts) d += `M${r1(p[0])} ${r1(p[1] + 0.6)}v-3.6`;
  return S(d, mix(pal.trunk, pal.wall, 0.25), 0.55, ' stroke-opacity=".85"');
}
export function rock(x, y, r, pal, rng) {
  const pts = blobPts(x, y - r * 0.55, r, r * 0.62, rng, 7, 0.22);
  return shadow(x, y, r * 1.6, pal, r / 8) + P(poly(pts), pal.rockD, inked(pal, 0.45))
    + P(poly([pts[3], pts[4], pts[5], pts[6], [x + r * 0.1, y - r * 0.5]]), mix(pal.rock, pal.snow, 0.35));
}
/** Flowers of one colour as a single path. */
export function flowersD(x, y, w, h, n, rng, r = 0.8) {
  let d = '';
  for (let i = 0; i < n; i++) d += dot(x + (rng() - 0.5) * w, y + (rng() - 0.5) * h, r * (0.7 + rng() * 0.6));
  return d;
}
/** Grass ticks as a single stroked path. */
export function grassD(x, y, w, h, n, rng) {
  let d = '';
  for (let i = 0; i < n; i++) { const gx = x + (rng() - 0.5) * w, gy = y + (rng() - 0.5) * h; d += `M${r1(gx)} ${r1(gy)}l${r1(jit(rng, 1))} -2.4M${r1(gx + 1.2)} ${r1(gy)}l${r1(0.6 + jit(rng, 0.6))} -1.8`; }
  return d;
}
/** A wooden signpost pointing off the road. dir −1 = left, +1 = right. */
export function signpost(x, y, text, dir, pal, attrs = '') {
  const w = text.length * 3.15 + 9, px = dir > 0 ? x - 2 : x + 2 - w, tip = dir > 0 ? px + w + 4 : px - 4;
  const board = dir > 0 ? poly([[px, y - 19], [px + w, y - 19], [tip, y - 15.2], [px + w, y - 11.4], [px, y - 11.4]]) : poly([[px + w, y - 19], [px, y - 19], [tip, y - 15.2], [px, y - 11.4], [px + w, y - 11.4]]);
  return shadow(x, y, 4, pal, 0.5)
    + `<path d="M${r1(x - 0.8)} ${r1(y)}v-21.5h1.6v21.5Z" fill="${pal.trunk}"/>`
    + P(board, mix(pal.wall, pal.road, 0.35), inked(pal, 0.55))
    + `<text class="sign pl"${attrs} x="${r1(px + w / 2)}" y="${r1(y - 13.1)}" fill="${pal.ink}">${text}</text>`;
}
export function bridge(x, y, w, pal) {
  return P(poly([[x - w / 2 - 3, y - 3.4], [x + w / 2 + 3, y - 3.4], [x + w / 2 + 3, y + 3.4], [x - w / 2 - 3, y + 3.4]]), pal.stone, inked(pal, 0.5))
    + S(`M${r1(x - w / 2 - 3)} ${r1(y - 3.6)}h${r1(w + 6)}M${r1(x - w / 2 - 3)} ${r1(y + 3.6)}h${r1(w + 6)}`, mix(pal.stone, pal.ink, 0.35), 1.1);
}
export function lake(x, y, rx, ry, pal, rng) {
  const pts = blobPts(x, y, rx, ry, rng, 10, 0.14);
  return P(soft(pts.map((p) => [p[0], p[1] + 1.2])), mix(pal.meadowD, pal.ink, 0.25), ' fill-opacity=".5"')
    + P(soft(pts), pal.water)
    + P(soft(blobPts(x - rx * 0.15, y - ry * 0.25, rx * 0.55, ry * 0.28, rng, 7, 0.25)), pal.waterL, ' fill-opacity=".75"')
    + S(`M${r1(x - rx * 0.4)} ${r1(y + ry * 0.35)}h${r1(rx * 0.5)}M${r1(x + rx * 0.1)} ${r1(y + ry * 0.55)}h${r1(rx * 0.3)}`, pal.waterL, 0.6, ' stroke-opacity=".8"');
}

// ───────────────────────────── clouds ─────────────────────────────
/** A towering cumulus: crisp bright top, blue-lilac underside, a few inner billows. */
export function cumulus(x, y, w, h, pal, rng) {
  const n = 7 + Math.floor(rng() * 4), cs = [], peak = 0.3 + rng() * 0.4;
  for (let i = 0; i < n; i++) {
    // a heap of puffs: low at the ends, towering round one off-centre summit
    const t = (i + 0.5) / n, tall = Math.max(0, 1 - Math.abs(t - peak) / (t < peak ? peak + 0.08 : 1.08 - peak)) ** 1.3;
    cs.push([x + (t - 0.5) * w * 0.88 + jit(rng, w * 0.03), y - h * (0.16 + 0.56 * tall * (0.75 + rng() * 0.35)), w * (0.085 + 0.075 * tall + rng() * 0.04)]);
  }
  cs.push([x + (peak - 0.5) * w * 0.7, y - h * 0.5, w * 0.17], [x + (peak - 0.5) * w * 0.5 + jit(rng, w * 0.1), y - h * 0.3, w * 0.2]);
  const top = (px) => { let m = y; for (const [cx, cy, r] of cs) { const dx = px - cx; if (Math.abs(dx) < r) m = Math.min(m, cy - Math.sqrt(r * r - dx * dx)); } return m; };
  const x0 = x - w / 2, step = w / 46, up = [], base = [];
  for (let i = 0; i <= 46; i++) { const px = x0 + i * step, edge = Math.min(1, Math.min(i, 46 - i) / 5); up.push([px, lerp(y - 1, top(px), edge)]); }
  for (let i = 46; i >= 0; i--) { const px = x0 + i * step; base.push([px, y + Math.sin(i * 0.7) * h * 0.012 + 1]); }
  const whole = softOpen(up) + 'L' + base.map((p) => r1(p[0]) + ' ' + r1(p[1])).join('L') + 'Z';
  // underside: everything below a scalloped line
  const under = [];
  for (let i = 0; i <= 46; i++) { const px = x0 + i * step, t = i / 46; under.push([px, Math.max(up[i][1] + 1, y - h * (0.16 + 0.06 * Math.abs(Math.sin(t * 9 + x)))) ]); }
  const underD = softOpen(under) + 'L' + base.map((p) => r1(p[0]) + ' ' + r1(p[1])).join('L') + 'Z';
  let s = P(whole, pal.cloud) + P(underD, pal.cloudD, ' fill-opacity=".9"');
  // billows: inner puffs, each a lilac disc almost covered by a white one — the sliver left is its shaded belly
  for (let i = 0; i < cs.length; i++) {
    const [cx, cy, r] = cs[i]; if (r < w * 0.11 || rng() < 0.4) continue;
    const rr = r * (0.6 + rng() * 0.12), px = cx + jit(rng, r * 0.15), py = cy + r * 0.3;
    if (py + rr > y - h * 0.16) continue;
    s += P(dot(px + rr * 0.05, py + rr * 0.1, rr), pal.cloudD, ' fill-opacity=".42"') + P(dot(px - rr * 0.02, py - rr * 0.03, rr), pal.cloud);
  }
  return s;
}
