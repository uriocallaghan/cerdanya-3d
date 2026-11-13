// Almanac de pagès — the little SVG figure library (all original, drawn from simple shapes).
// Every figure is anchored at its feet / base (x, y) and scaled by s. Returns SVG strings.

export const INK = '#4a3326';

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

const f1 = (v) => Math.round(v * 10) / 10;

// smooth closed / open path through points (Catmull-Rom → cubic Bézier)
export function smooth(pts, closed = true, k = 0.5) {
  const n = pts.length;
  if (n < 3) return 'M' + pts.map((p) => p.map(f1).join(',')).join('L') + (closed ? 'Z' : '');
  const P = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  let d = `M${f1(pts[0][0])},${f1(pts[0][1])}`;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    const c1 = [p1[0] + ((p2[0] - p0[0]) / 6) * k * 2, p1[1] + ((p2[1] - p0[1]) / 6) * k * 2];
    const c2 = [p2[0] - ((p3[0] - p1[0]) / 6) * k * 2, p2[1] - ((p3[1] - p1[1]) / 6) * k * 2];
    d += `C${f1(c1[0])},${f1(c1[1])} ${f1(c2[0])},${f1(c2[1])} ${f1(p2[0])},${f1(p2[1])}`;
  }
  return d + (closed ? 'Z' : '');
}

// hand-drawn wobble: perturb points with smooth pseudo-noise
export function wobble(pts, amp, seed = 1) {
  return pts.map(([x, y], i) => {
    const a = Math.sin(x * 0.071 + seed * 1.7) + Math.sin(y * 0.053 + seed * 2.3 + i * 0.4) * 0.6;
    const b = Math.cos(y * 0.067 + seed * 0.9) + Math.cos(x * 0.049 + seed * 3.1 + i * 0.3) * 0.6;
    return [x + a * amp * 0.6, y + b * amp * 0.6];
  });
}

// a ground band: polyline across the frame closed down to the bottom
export function ground(top, fill, o = {}) {
  const W = o.w ?? 540, H = o.h ?? 470, ext = 30;
  const pts = [[-ext, H + ext], ...top, [W + ext, H + ext]];
  const d = smooth(wobble(pts, o.wob ?? 1.2, o.seed ?? 3), true, 0.45);
  return `<path d="${d}" fill="${fill}"${o.stroke ? ` stroke="${o.stroke}" stroke-width="${o.sw ?? 1}"` : ''}${o.op ? ` opacity="${o.op}"` : ''}/>`;
}

// sample y on a polyline at x
export function yAt(top, x) {
  for (let i = 0; i < top.length - 1; i++) {
    const [x0, y0] = top[i], [x1, y1] = top[i + 1];
    if (x >= x0 && x <= x1) { const t = (x - x0) / (x1 - x0 || 1); const u = t * t * (3 - 2 * t); return y0 + (y1 - y0) * u; }
  }
  return x < top[0][0] ? top[0][1] : top[top.length - 1][1];
}

const g = (x, y, s, flip, body) => `<g transform="translate(${f1(x)},${f1(y)}) scale(${flip ? -s : s},${s})">${body}</g>`;

// ---------------------------------------------------------------- sky
export function cloud(x, y, s, o = {}) {
  const top = o.top ?? '#fffaf0', und = o.under ?? '#d3d2ea', line = o.line ?? 'none';
  const puffs = o.puffs ?? [[-30, -6, 14], [-14, -16, 18], [6, -22, 22], [26, -14, 17], [40, -5, 12]];
  let minX = 1e9, maxX = -1e9;
  for (const [cx, , r] of puffs) { minX = Math.min(minX, cx - r * 0.8); maxX = Math.max(maxX, cx + r * 0.8); }
  const under = puffs.map(([cx, cy, r]) => `<circle cx="${f1(cx + r * 0.08)}" cy="${f1(cy + r * 0.16)}" r="${f1(r)}"/>`).join('');
  const lit = puffs.map(([cx, cy, r]) => `<circle cx="${f1(cx - r * 0.08)}" cy="${f1(cy - r * 0.12)}" r="${f1(r * 0.9)}"/>`).join('');
  const base = `<path d="M${f1(minX)},0 Q${f1(minX - 6)},-7 ${f1(minX + 4)},-9 L${f1(maxX - 4)},-9 Q${f1(maxX + 6)},-7 ${f1(maxX)},0 Z" fill="${und}"/>`;
  return g(x, y, s, o.flip, `<g fill="${und}">${under}</g>${base}<g fill="${top}" stroke="${line}" stroke-width="0.8">${lit}</g>`);
}
export function cumulus(x, y, s, o = {}) {
  // a towering cumulus: stacked puffs, brilliant tops, lilac underside
  const r = rng(o.seed ?? 7), puffs = [];
  const rows = o.rows ?? 4;
  for (let row = 0; row < rows; row++) {
    const w = 60 - row * 11, n = 4 - (row > 1 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const cx = -w + (2 * w * (i + 0.5)) / n + (r() - 0.5) * 10, cy = -row * 20 - 6 + (r() - 0.5) * 5;
      puffs.push([cx, cy, 15 + r() * 8 - row * 1.5]);
    }
  }
  return cloud(x, y, s, { ...o, puffs });
}
export function sun(x, y, r, o = {}) {
  const c = o.color ?? '#ffe79a', rays = o.rays ?? 14;
  let d = '';
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2, a2 = a + Math.PI / rays;
    d += `M${f1(x + Math.cos(a) * r * 1.25)},${f1(y + Math.sin(a) * r * 1.25)}L${f1(x + Math.cos(a2 - 0.08) * r * 1.75)},${f1(y + Math.sin(a2 - 0.08) * r * 1.75)}L${f1(x + Math.cos(a + 0.5) * r * 1.25)},${f1(y + Math.sin(a + 0.5) * r * 1.25)}Z`;
  }
  return `<circle cx="${x}" cy="${y}" r="${r * 2.6}" fill="${c}" opacity="0.18"/><path d="${d}" fill="${c}" opacity="0.75"/><circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/><circle cx="${x - r * 0.3}" cy="${y - r * 0.3}" r="${r * 0.55}" fill="#fff8d8" opacity="0.6"/>`;
}
export function moon(x, y, r, o = {}) {
  const c = o.color ?? '#fff3c2';
  return `<circle cx="${x}" cy="${y}" r="${r * 3}" fill="${c}" opacity="0.08"/><circle cx="${x}" cy="${y}" r="${r * 1.8}" fill="${c}" opacity="0.12"/><path d="M${x + r * 0.2},${y - r} A${r},${r} 0 1 0 ${x + r * 0.2},${y + r} A${r * 0.78},${r * 0.86} 0 1 1 ${x + r * 0.2},${y - r}Z" fill="${c}"/>`;
}
export function star(x, y, r, c = '#fff1b8') {
  return `<path d="M${x},${y - r}L${f1(x + r * 0.22)},${f1(y - r * 0.22)}L${x + r},${y}L${f1(x + r * 0.22)},${f1(y + r * 0.22)}L${x},${y + r}L${f1(x - r * 0.22)},${f1(y + r * 0.22)}L${x - r},${y}L${f1(x - r * 0.22)},${f1(y - r * 0.22)}Z" fill="${c}"/>`;
}
export function bird(x, y, s, c = '#4b3a3a') {
  return `<path d="M${x - 5 * s},${y - 1 * s} Q${x - 2.5 * s},${y - 4 * s} ${x},${y} Q${x + 2.5 * s},${y - 4 * s} ${x + 5 * s},${y - 1 * s}" fill="none" stroke="${c}" stroke-width="${0.9 * s}" stroke-linecap="round"/>`;
}
export function smoke(x, y, s, o = {}) {
  const c = o.color ?? '#efe9e4', n = o.n ?? 5, drift = o.drift ?? 1;
  let out = '';
  for (let i = 0; i < n; i++) {
    const t = i / n;
    out += `<circle cx="${f1(x + Math.sin(i * 1.3) * 2.5 * s + i * 3.2 * s * drift)}" cy="${f1(y - i * 5.5 * s)}" r="${f1((2 + i * 1.25) * s)}" fill="${c}" opacity="${f1(0.85 - t * 0.6)}"/>`;
  }
  return out;
}

// ---------------------------------------------------------------- vegetation
export function fir(x, y, s, o = {}) {
  const c = o.color ?? '#2f6b4f', l = o.light ?? '#4d8a5c', sn = o.snow;
  const tiers = [[0, 13, 10], [-8, 10.5, 9], [-15, 8, 8], [-21, 5.5, 7]];
  let b = `<rect x="-1.2" y="-3" width="2.4" height="4" fill="#6b4a33"/>`;
  for (const [ty, w, h] of tiers) {
    b += `<path d="M${-w},${ty - 1} Q0,${ty + 1.5} ${w},${ty - 1} L0,${ty - h - 6}Z" fill="${c}"/>`;
    b += `<path d="M0,${ty - h - 6} L${w},${ty - 1} Q${w * 0.5},${ty + 0.5} 0,${ty}Z" fill="${l}" opacity="0.6"/>`;
    if (sn) b += `<path d="M${-w * 0.7},${ty - 3} Q${-w * 0.2},${ty - 1} 0,${ty - h * 0.55} Q${w * 0.3},${ty - 2} ${w * 0.75},${ty - 3} L0,${ty - h - 5}Z" fill="${sn}" opacity="0.92"/>`;
  }
  return g(x, y, s, o.flip, b);
}
export function pine(x, y, s, o = {}) {
  const c = o.color ?? '#356b4c', l = o.light ?? '#5a9160';
  const b = `<path d="M-1.4,0 L-0.8,-26 L0.8,-26 L1.4,0Z" fill="#8b5a3c"/><path d="M-12,-26 Q-14,-34 -6,-36 Q-2,-44 6,-40 Q14,-40 13,-32 Q16,-26 8,-24 Q0,-22 -6,-23 Q-14,-21 -12,-26Z" fill="${c}"/><path d="M0,-40 Q8,-42 12,-34 Q14,-28 8,-27 Q4,-31 0,-33Z" fill="${l}" opacity="0.7"/>${o.snow ? `<path d="M-11,-30 Q-6,-37 2,-38 Q9,-39 12,-34 Q4,-35 -11,-30Z" fill="${o.snow}"/>` : ''}`;
  return g(x, y, s, o.flip, b);
}
export function poplar(x, y, s, o = {}) {
  const c = o.color ?? '#5f9a4e', l = o.light ?? '#9cc461';
  const bare = o.bare;
  let b = `<path d="M-1,0 L-0.6,-30 L0.6,-30 L1,0Z" fill="#7a5a44"/>`;
  if (bare) {
    b += `<path d="M0,-8 L-4,-22 M0,-12 L4,-26 M0,-18 L-3,-34 M0,-22 L3,-38 M0,-30 L0,-44" stroke="#7a5a44" stroke-width="0.8" fill="none"/>`;
  } else {
    b += `<path d="M0,-50 Q7,-40 6.5,-24 Q6,-8 0,-6 Q-6,-8 -6.5,-24 Q-7,-40 0,-50Z" fill="${c}"/>`;
    b += `<path d="M0,-50 Q7,-40 6.5,-24 Q6,-8 1,-6 Q3,-28 0,-50Z" fill="${l}" opacity="0.7"/>`;
    if (o.dots) for (let i = 0; i < 9; i++) b += `<circle cx="${f1(Math.sin(i * 2.1) * 4)}" cy="${f1(-10 - i * 4.2)}" r="0.9" fill="${o.dots}"/>`;
  }
  return g(x, y, s, o.flip, b);
}
export function roundTree(x, y, s, o = {}) {
  const c = o.color ?? '#4f8a4a', l = o.light ?? '#86b75c';
  let b = `<path d="M-1.6,0 L-1,-12 L1,-12 L1.6,0Z" fill="#7a5640"/><path d="M-11,-15 Q-14,-26 -5,-29 Q0,-37 8,-31 Q15,-28 12,-18 Q11,-10 2,-11 Q-8,-8 -11,-15Z" fill="${c}"/><path d="M2,-33 Q9,-32 11,-25 Q12,-18 6,-15 Q8,-24 2,-33Z" fill="${l}" opacity="0.75"/>`;
  if (o.blossom) {
    const r = rng(o.seed ?? 5);
    for (let i = 0; i < 26; i++) { const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 10; b += `<circle cx="${f1(Math.cos(a) * d * 1.1)}" cy="${f1(-21 + Math.sin(a) * d * 0.9)}" r="${f1(1 + r() * 1.1)}" fill="${r() < 0.6 ? o.blossom : '#fff7f3'}"/>`; }
  }
  if (o.fruit) { const r = rng(o.seed ?? 9); for (let i = 0; i < 8; i++) b += `<circle cx="${f1((r() - 0.5) * 18)}" cy="${f1(-14 - r() * 14)}" r="1.4" fill="${o.fruit}"/>`; }
  if (o.snow) b += `<path d="M-12,-19 Q-10,-28 -4,-29 Q1,-35 8,-31 Q13,-29 12,-22 Q4,-27 -12,-19Z" fill="${o.snow}"/>`;
  return g(x, y, s, o.flip, b);
}
export function bush(x, y, s, c = '#4c8248', l = '#7fb15a') {
  return g(x, y, s, false, `<path d="M-9,0 Q-11,-6 -5,-8 Q-2,-13 4,-10 Q10,-10 9,-3 Q10,0 6,0Z" fill="${c}"/><path d="M0,-11 Q6,-12 8,-6 Q6,-6 2,-8Z" fill="${l}"/>`);
}
export function grassTufts(x0, x1, yFn, n, c, seed = 3, h = 4) {
  const r = rng(seed);
  let d = '';
  for (let i = 0; i < n; i++) {
    const x = x0 + r() * (x1 - x0), y = yFn(x) + r() * 2;
    const hh = h * (0.6 + r() * 0.8);
    d += `M${f1(x - 2)},${f1(y)}Q${f1(x - 1.5)},${f1(y - hh * 0.6)} ${f1(x - 2.6)},${f1(y - hh)}M${f1(x)},${f1(y)}Q${f1(x + 0.3)},${f1(y - hh * 0.7)} ${f1(x + 0.6)},${f1(y - hh * 1.2)}M${f1(x + 2)},${f1(y)}Q${f1(x + 2.2)},${f1(y - hh * 0.5)} ${f1(x + 3.4)},${f1(y - hh * 0.85)}`;
  }
  return `<path d="${d}" fill="none" stroke="${c}" stroke-width="0.9" stroke-linecap="round"/>`;
}
export function flowers(pts, c, r = 1.6, centre = '#f7d34a') {
  return pts.map(([x, y]) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="${r}" fill="${c}"/>${centre ? `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r * 0.35)}" fill="${centre}"/>` : ''}`).join('');
}
export function scatter(n, x0, x1, yFn, dy, seed) {
  const r = rng(seed), out = [];
  for (let i = 0; i < n; i++) { const x = x0 + r() * (x1 - x0); out.push([x, yFn(x) + r() * dy]); }
  return out;
}
export function mushroom(x, y, s, c = '#b5452f') {
  return g(x, y, s, false, `<path d="M-1.6,0 Q-2,-4 -1.2,-6 L1.2,-6 Q2,-4 1.6,0Z" fill="#f4ead6" stroke="${INK}" stroke-width="0.4"/><path d="M-6,-5.5 Q-5,-12 0,-12 Q5,-12 6,-5.5Z" fill="${c}" stroke="${INK}" stroke-width="0.4"/><circle cx="-2" cy="-9" r="0.9" fill="#fbeedd"/><circle cx="2.4" cy="-8" r="0.7" fill="#fbeedd"/>`);
}

// ---------------------------------------------------------------- buildings
export function house(x, y, s, o = {}) {
  const wall = o.wall ?? '#ead9b8', side = o.side ?? '#cdb48f', roof = o.roof ?? '#5f6478', roofL = o.roofL ?? '#7b8197';
  const w = o.w ?? 18, h = o.h ?? 13, d = o.d ?? 8, rh = o.rh ?? 9;
  const win = o.lit ? '#ffd56a' : (o.win ?? '#4d3b33');
  const shut = o.shut ?? '#6f8a5a';
  let b = '';
  // side wall (depth), front gable wall
  b += `<path d="M${w / 2},0 L${w / 2 + d},${-d * 0.45} L${w / 2 + d},${-h - d * 0.45} L${w / 2},${-h}Z" fill="${side}" stroke="${INK}" stroke-width="0.5"/>`;
  b += `<rect x="${-w / 2}" y="${-h}" width="${w}" height="${h}" fill="${wall}" stroke="${INK}" stroke-width="0.5"/>`;
  // gable
  b += `<path d="M${-w / 2},${-h} L0,${-h - rh} L${w / 2},${-h}Z" fill="${wall}" stroke="${INK}" stroke-width="0.5"/>`;
  // roof slope (side)
  b += `<path d="M0,${-h - rh} L${d},${-h - rh - d * 0.45} L${w / 2 + d + 1.5},${-h - d * 0.45 + 0.8} L${w / 2 + 1.5},${-h + 0.8}Z" fill="${roof}" stroke="${INK}" stroke-width="0.5"/>`;
  b += `<path d="M0,${-h - rh} L${w / 2 + 1.5},${-h + 0.8}" stroke="${roofL}" stroke-width="1.4"/>`;
  if (o.snow) b += `<path d="M0,${-h - rh - 0.6} L${d},${-h - rh - d * 0.45 - 0.6} L${w / 2 + d + 1.8},${-h - d * 0.45 + 0.3} Q${w / 2 + d * 0.5},${-h - d * 0.2 - 1.5} ${w / 2 + 1.8},${-h + 0.3}Z" fill="${o.snow}" stroke="${INK}" stroke-width="0.35"/><path d="M${-w / 2 - 0.5},${-h} L0,${-h - rh - 0.5} L1.2,${-h - rh + 1.2} L${-w / 2 + 1.5},${-h + 0.5}Z" fill="${o.snow}" opacity="0.9"/>`;
  // chimney
  if (o.chimney !== false) b += `<rect x="${d * 0.55}" y="${-h - rh - d * 0.2 - 5}" width="3" height="6" fill="${side}" stroke="${INK}" stroke-width="0.45"/><rect x="${d * 0.55 - 0.6}" y="${-h - rh - d * 0.2 - 5.8}" width="4.2" height="1.4" fill="${roof}"/>`;
  // windows, door, balcony
  b += `<rect x="-2" y="-6.5" width="4" height="6.5" fill="#7a4e33" stroke="${INK}" stroke-width="0.4"/>`;
  if (w > 14) {
    b += `<rect x="${-w / 2 + 2.2}" y="${-h + 3}" width="3" height="3.6" fill="${win}"/><rect x="${w / 2 - 5.2}" y="${-h + 3}" width="3" height="3.6" fill="${win}"/>`;
    if (!o.lit) b += `<rect x="${-w / 2 + 1.2}" y="${-h + 3}" width="1" height="3.6" fill="${shut}"/><rect x="${w / 2 - 2.2}" y="${-h + 3}" width="1" height="3.6" fill="${shut}"/>`;
  }
  if (o.balcony) b += `<rect x="${-w / 2 + 1}" y="${-h - 2.5}" width="${w - 2}" height="1" fill="#7a4e33"/><path d="M${-w / 2 + 1.5},${-h - 2.5} v-3 M${-w / 2 + 4},${-h - 2.5} v-3 M${-w / 2 + 6.5},${-h - 2.5} v-3 M${w / 2 - 6.5},${-h - 2.5} v-3 M${w / 2 - 4},${-h - 2.5} v-3 M${w / 2 - 1.5},${-h - 2.5} v-3" stroke="#7a4e33" stroke-width="0.6"/><rect x="${-w / 2 + 1}" y="${-h - 6}" width="${w - 2}" height="0.8" fill="#7a4e33"/><rect x="-1.4" y="${-h - rh + 3.5}" width="2.8" height="2.6" fill="${win}"/>`;
  if (o.lit) b += `<rect x="-1.4" y="${-h - rh + 4}" width="2.8" height="2.6" fill="${win}"/>`;
  let out = g(x, y, s, o.flip, b);
  if (o.smoke) out += smoke(x + (o.flip ? -1 : 1) * (d * 0.55 + 1.5) * s, y - (h + rh + d * 0.2 + 7) * s, s * 0.9, { color: o.smokeColor, drift: o.flip ? -1 : 1 });
  return out;
}
export function church(x, y, s, o = {}) {
  const wall = o.wall ?? '#e3cfa8', side = o.side ?? '#c4a985', roof = o.roof ?? '#5f6478';
  const tw = 9, th = o.tower ?? 34;
  let b = '';
  // nave
  b += `<path d="M-6,0 L22,0 L22,-14 L-6,-14Z" fill="${wall}" stroke="${INK}" stroke-width="0.5"/>`;
  b += `<path d="M-7,-14 L8,-22 L23,-14Z" fill="${roof}" stroke="${INK}" stroke-width="0.5"/>`;
  // apse
  b += `<path d="M22,0 L22,-11 Q30,-11 30,-4 L30,0Z" fill="${side}" stroke="${INK}" stroke-width="0.5"/><path d="M22,-11 Q30,-11 31,-5 Q27,-13 22,-13Z" fill="${roof}"/>`;
  // tower
  b += `<rect x="${-tw - 4}" y="${-th}" width="${tw}" height="${th}" fill="${wall}" stroke="${INK}" stroke-width="0.5"/><rect x="${-4}" y="${-th + 2}" width="3" height="${th - 2}" fill="${side}" opacity="0.7"/>`;
  b += `<path d="M${-tw - 5},${-th} L${-tw / 2 - 4},${-th - (o.spire ?? 9)} L${-3},${-th}Z" fill="${roof}" stroke="${INK}" stroke-width="0.5"/>`;
  // belfry windows
  const win = o.lit ? '#ffd56a' : '#4d3b33';
  b += `<path d="M${-tw + -1.5},${-th + 9} v-4 a1.5,1.5 0 0 1 3,0 v4Z" fill="${win}"/><path d="M${-tw - 1.5},${-th + 18} v-3 a1.2,1.2 0 0 1 2.4,0 v3Z" fill="${win}" opacity="0.9"/>`;
  b += `<path d="M6,0 v-6 a2.4,2.4 0 0 1 4.8,0 v6Z" fill="#7a4e33" stroke="${INK}" stroke-width="0.4"/>`;
  if (o.lit) b += `<path d="M15,-7 v-3 a1.2,1.2 0 0 1 2.4,0 v3Z" fill="${win}"/>`;
  if (o.snow) b += `<path d="M-7.3,-14.4 L8,-22.6 L23.3,-14.4 Q15,-17 8,-19.5 Q0,-16.5 -7.3,-14.4Z" fill="${o.snow}"/><path d="M${-tw - 5.2},${-th - 0.3} L${-tw / 2 - 4},${-th - (o.spire ?? 9) - 0.4} L${-2.8},${-th - 0.3} Q${-tw / 2 - 4},${-th - 4} ${-tw - 5.2},${-th - 0.3}Z" fill="${o.snow}"/>`;
  if (o.cross !== false) b += `<path d="M${-tw / 2 - 4},${-th - (o.spire ?? 9)} v-4 M${-tw / 2 - 5.5},${-th - (o.spire ?? 9) - 2.6} h3" stroke="${INK}" stroke-width="0.6"/>`;
  return g(x, y, s, o.flip, b);
}
export function bigTower(x, y, s, o = {}) {
  // a tall square bell-tower standing alone (as Puigcerdà's), with crenellated top
  const wall = o.wall ?? '#dcc29a', side = o.side ?? '#b99c77';
  const h = o.h ?? 62;
  let b = `<rect x="-7" y="${-h}" width="14" height="${h}" fill="${wall}" stroke="${INK}" stroke-width="0.6"/><rect x="2" y="${-h}" width="5" height="${h}" fill="${side}" opacity="0.8"/>`;
  b += `<path d="M-8,${-h} h16 v-3 h-2.5 v-2 h-2.5 v2 h-2 v-2 h-2 v2 h-2 v-2 h-2.5 v2 h-2.5Z" fill="${wall}" stroke="${INK}" stroke-width="0.5"/>`;
  b += `<path d="M-3.5,${-h + 14} v-6 a3,3 0 0 1 7,0 v6Z" fill="${o.lit ? '#ffd56a' : '#4d3b33'}"/><rect x="-1.2" y="${-h + 30}" width="2.4" height="4" fill="#4d3b33"/>`;
  b += `<circle cx="0" cy="${-h + 22}" r="3" fill="#f5ecd4" stroke="${INK}" stroke-width="0.5"/><path d="M0,${-h + 22} v-2 M0,${-h + 22} h1.6" stroke="${INK}" stroke-width="0.5"/>`;
  if (o.snow) b += `<path d="M-8.3,${-h - 5.2} h16.6 v1.5 h-16.6Z" fill="${o.snow}"/>`;
  b += `<path d="M0,${-h - 5} v-7 M-2,${-h - 9.5} h4" stroke="${INK}" stroke-width="0.6"/>`;
  return g(x, y, s, o.flip, b);
}
export function barn(x, y, s, o = {}) {
  const wall = o.wall ?? '#c9b391', roof = o.roof ?? '#6a6d80';
  let b = `<rect x="-14" y="-14" width="28" height="14" fill="${wall}" stroke="${INK}" stroke-width="0.5"/><path d="M-16,-13 L0,-24 L16,-13Z" fill="${roof}" stroke="${INK}" stroke-width="0.5"/><rect x="-5" y="-11" width="10" height="11" fill="#8a5a3a" stroke="${INK}" stroke-width="0.4"/><path d="M-5,-11 L5,0 M5,-11 L-5,0" stroke="#6b4129" stroke-width="0.6"/><path d="M-3,-20 h6 v4 h-6Z" fill="${o.hay ?? '#e8c766'}"/>`;
  if (o.snow) b += `<path d="M-16.4,-13.3 L0,-24.6 L16.4,-13.3 Q8,-17 0,-21.5 Q-8,-17 -16.4,-13.3Z" fill="${o.snow}"/>`;
  return g(x, y, s, o.flip, b);
}
// little village cluster for distant places
export function hamlet(x, y, s, o = {}) {
  const r = rng(o.seed ?? 11), n = o.n ?? 4;
  let out = '';
  const items = [];
  for (let i = 0; i < n; i++) items.push([(r() - 0.5) * 28, (r() - 0.5) * 4, 0.55 + r() * 0.3, r() < 0.5]);
  items.sort((a, b) => a[1] - b[1]);
  if (o.church) out += church(x - 2 * s, y - 2 * s, s * 0.5, { snow: o.snow, lit: o.lit, roof: o.roof, tower: 30 });
  for (const [dx, dy, k, fl] of items) out += house(x + dx * s, y + dy * s, s * k, { snow: o.snow, lit: o.lit, roof: o.roof, chimney: k > 0.7, smoke: o.smoke && k > 0.75, flip: fl, wall: o.wall, side: o.side });
  return out;
}

// ---------------------------------------------------------------- people & animals
const SKIN = '#f2c9a4';
export function person(x, y, s, o = {}) {
  const coat = o.coat ?? '#b5533c', legs = o.legs ?? '#4c4a5e', hat = o.hat ?? 'none';
  const skirt = o.skirt, pose = o.pose ?? 'stand', child = o.child;
  const k = child ? 0.75 : 1;
  let b = '';
  // legs
  const step = pose === 'walk' || pose === 'skate' ? 3 : 0;
  if (!skirt) b += `<path d="M-2.2,-10 L${-2.4 - step},0 M2.2,-10 L${2.4 + step},0" stroke="${legs}" stroke-width="2.6" stroke-linecap="round"/>`;
  else b += `<path d="M-1.6,-4 L-1.8,0 M1.6,-4 L1.8,0" stroke="${legs}" stroke-width="1.8" stroke-linecap="round"/>`;
  b += `<path d="M-3.8,0.2 h3 M1.2,0.2 h3" stroke="#3a2a22" stroke-width="1.5" stroke-linecap="round"/>`;
  if (pose === 'skate') b += `<path d="M-6,1.6 h5.5 M1,1.6 h5.5" stroke="#9aa3b5" stroke-width="0.8"/>`;
  // body
  if (skirt) b += `<path d="M-3.4,-20 Q-4.2,-12 -6.5,-3 Q0,-1.5 6.5,-3 Q4.2,-12 3.4,-20Z" fill="${skirt}" stroke="${INK}" stroke-width="0.5"/><path d="M-3.4,-20 L3.4,-20 L4,-13 L-4,-13Z" fill="${coat}" stroke="${INK}" stroke-width="0.5"/>${o.apron ? `<path d="M-2.6,-13 L2.6,-13 L3.6,-4 L-3.6,-4Z" fill="${o.apron}"/>` : ''}`;
  else b += `<path d="M-3.8,-21 Q-4.6,-14 -3.8,-9 L3.8,-9 Q4.6,-14 3.8,-21 Q0,-22.5 -3.8,-21Z" fill="${coat}" stroke="${INK}" stroke-width="0.5"/>`;
  if (o.sash) b += `<rect x="-3.9" y="-12.5" width="7.8" height="1.8" fill="${o.sash}"/>`;
  if (o.scarf) b += `<path d="M-3,-21 Q0,-19 3,-21 L3.2,-19.4 Q0,-17.6 -3.2,-19.4Z M2,-19.5 L3.6,-14 L1.6,-14.3Z" fill="${o.scarf}"/>`;
  // arms (angles in degrees from straight down)
  const arm = (side, ang, len = 8.5) => {
    const a = (ang * Math.PI) / 180, sx = side * 3.4, sy = -19.5;
    const ex = sx + Math.sin(a) * len * side, ey = sy + Math.cos(a) * len;
    return { d: `M${sx},${sy} L${f1(ex)},${f1(ey)}`, ex, ey };
  };
  const poses = { stand: [12, 12], walk: [28, -18], wave: [150, 15], carry: [60, 60], reach: [95, 40], skate: [70, 50], play: [70, 75], sit: [30, 30], push: [70, 70], dance: [140, 140], hold: [40, 70], pitch: [120, 70] };
  const [aL, aR] = o.arms ?? poses[pose] ?? poses.stand;
  const A = arm(-1, aL), B = arm(1, aR);
  b += `<path d="${A.d} ${B.d}" stroke="${coat}" stroke-width="2.6" stroke-linecap="round"/><path d="${A.d} ${B.d}" stroke="${INK}" stroke-width="0.4" stroke-linecap="round" opacity="0.4"/>`;
  b += `<circle cx="${f1(A.ex)}" cy="${f1(A.ey)}" r="1.25" fill="${SKIN}"/><circle cx="${f1(B.ex)}" cy="${f1(B.ey)}" r="1.25" fill="${SKIN}"/>`;
  // head
  b += `<circle cx="0" cy="-25.5" r="4.4" fill="${SKIN}" stroke="${INK}" stroke-width="0.5"/><circle cx="2.2" cy="-24.4" r="1" fill="#e8907e" opacity="0.7"/><circle cx="1.6" cy="-26.4" r="0.45" fill="${INK}"/>`;
  if (o.hair) b += `<path d="M-4.4,-25 Q-4.6,-30.5 0,-30.2 Q4,-30.4 4.4,-26.5 Q2,-28.5 -1,-28 Q-3,-27.5 -4.4,-25Z" fill="${o.hair}"/>`;
  if (o.braid) b += `<path d="M-3.6,-24 Q-6,-20 -4.6,-17" stroke="${o.hair ?? '#8a5a35'}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
  // hats
  if (hat === 'barretina') b += `<path d="M-4.6,-27 Q-4,-31.5 0,-31 Q4,-31 4.6,-27.5 Q2,-28.8 -4.6,-27Z" fill="#c2392b"/><path d="M-1,-30.6 Q-6,-33 -8,-27.5 Q-5.5,-28.5 -3.5,-28.8Z" fill="#c2392b"/><path d="M-4.7,-27 Q0,-28.6 4.7,-27.5" stroke="#8e2a20" stroke-width="0.8" fill="none"/>`;
  if (hat === 'beret') b += `<path d="M-5.4,-27.4 Q-4,-31.6 1,-31.2 Q5.6,-30.4 5,-27.2 Q0,-28.6 -5.4,-27.4Z" fill="#3d3a48"/><path d="M0.4,-31.2 v-1.2" stroke="#3d3a48" stroke-width="0.8"/>`;
  if (hat === 'straw') b += `<ellipse cx="0" cy="-28" rx="7.5" ry="1.6" fill="#e8c866" stroke="${INK}" stroke-width="0.4"/><path d="M-3.6,-28 Q-3.2,-32 0,-32 Q3.2,-32 3.6,-28Z" fill="#e8c866" stroke="${INK}" stroke-width="0.4"/><path d="M-3.5,-29 h7" stroke="#b5452f" stroke-width="0.9"/>`;
  if (hat === 'kerchief') b += `<path d="M-4.9,-24.5 Q-5,-31.5 0,-31.2 Q5,-31.2 4.8,-25.5 Q2,-29 -1,-28.6 Q-3.6,-28 -4.9,-24.5Z M-4.6,-25 L-6.6,-21.5 L-3.4,-23.5Z" fill="${o.kerchief ?? '#c7563f'}"/>`;
  if (hat === 'wool') b += `<path d="M-4.6,-26.5 Q-4.5,-31.6 0,-31.6 Q4.5,-31.6 4.6,-26.5Z" fill="${o.wool ?? '#3f6aa8'}"/><rect x="-4.8" y="-27.6" width="9.6" height="1.8" rx="0.8" fill="#f2ead9"/><circle cx="0" cy="-32.4" r="1.5" fill="#f2ead9"/>`;
  if (hat === 'cap') b += `<path d="M-4.5,-27 Q-4,-31 0.5,-31 Q4.5,-30.6 4.6,-27.4Z M3,-27.6 L7.4,-26.8 L4.4,-26.4Z" fill="${o.capColor ?? '#5a4a3a'}"/>`;
  if (o.cape) b += `<path d="M-4.2,-21.5 Q-7,-12 -6.4,-6 L-2.5,-8 L-3.5,-20Z" fill="${o.cape}" stroke="${INK}" stroke-width="0.4"/>`;
  // held items
  const it = o.item;
  if (it === 'crook') b += `<path d="M${f1(B.ex)},${f1(B.ey + 8)} L${f1(B.ex)},${f1(B.ey - 16)} q0,-3 -2.6,-3 q-2.4,0 -2.4,2.4" stroke="#7a5236" stroke-width="1" fill="none" stroke-linecap="round"/>`;
  if (it === 'rake') b += `<path d="M${f1(B.ex - 6)},${f1(B.ey + 12)} L${f1(B.ex + 4)},${f1(B.ey - 10)}" stroke="#8b6040" stroke-width="0.9"/><path d="M${f1(B.ex + 1)},${f1(B.ey - 12)} l6,3 M${f1(B.ex + 2)},${f1(B.ey - 11.4)} l0.4,2.2 M${f1(B.ex + 4)},${f1(B.ey - 10.4)} l0.4,2.2 M${f1(B.ex + 6)},${f1(B.ey - 9.4)} l0.4,2.2" stroke="#8b6040" stroke-width="0.7"/>`;
  if (it === 'fork') b += `<path d="M${f1(B.ex - 4)},${f1(B.ey + 10)} L${f1(B.ex + 4)},${f1(B.ey - 12)} M${f1(B.ex + 3)},${f1(B.ey - 12)} l0,-4 M${f1(B.ex + 4.5)},${f1(B.ey - 11.5)} l0.8,-4 M${f1(B.ex + 6)},${f1(B.ey - 11)} l1.4,-3.6" stroke="#8b6040" stroke-width="0.8" fill="none"/>`;
  if (it === 'basket') b += `<path d="M${f1(B.ex - 4)},${f1(B.ey + 1)} h8 l-1,5 h-6Z" fill="#c99a5a" stroke="${INK}" stroke-width="0.4"/><path d="M${f1(B.ex - 3)},${f1(B.ey + 1)} q3,-5 6,0" stroke="#9a6e3a" stroke-width="0.7" fill="none"/>${o.basketFill ? `<circle cx="${f1(B.ex - 1.6)}" cy="${f1(B.ey + 0.6)}" r="1.4" fill="${o.basketFill}"/><circle cx="${f1(B.ex + 1.4)}" cy="${f1(B.ey + 0.4)}" r="1.3" fill="${o.basketFill}"/>` : ''}`;
  if (it === 'stick') b += `<path d="M${f1(B.ex)},${f1(B.ey - 6)} L${f1(B.ex + 2)},${f1(B.ey + 10)}" stroke="#7a5236" stroke-width="0.9"/>`;
  if (it === 'lantern') b += `<path d="M${f1(B.ex)},${f1(B.ey)} v2" stroke="${INK}" stroke-width="0.5"/><rect x="${f1(B.ex - 1.8)}" y="${f1(B.ey + 2)}" width="3.6" height="4.4" rx="0.8" fill="#ffd56a" stroke="${INK}" stroke-width="0.4"/><circle cx="${f1(B.ex)}" cy="${f1(B.ey + 4)}" r="7" fill="#ffd56a" opacity="0.22"/>`;
  if (it === 'flute') b += `<path d="M${f1(A.ex)},${f1(A.ey)} L${f1(B.ex + 2)},${f1(B.ey - 5)}" stroke="#3b2a20" stroke-width="1.1"/>`;
  if (it === 'drum') b += `<ellipse cx="0" cy="-11" rx="5" ry="2" fill="#e9dcc0" stroke="${INK}" stroke-width="0.4"/><path d="M-5,-11 v5 a5,2 0 0 0 10,0 v-5" fill="#b5452f" stroke="${INK}" stroke-width="0.4"/><path d="M-5,-9 l2.5,3 l2.5,-3 l2.5,3 l2.5,-3" stroke="#f4e4b8" stroke-width="0.5" fill="none"/>`;
  if (it === 'tuba') b += `<circle cx="1" cy="-15" r="4.4" fill="none" stroke="#d9a93a" stroke-width="1.6"/><path d="M4,-18 L8,-26 l3,-1 l-1,4Z" fill="#e7bb4a" stroke="#a87b22" stroke-width="0.4"/>`;
  if (it === 'gralla') b += `<path d="M${f1(B.ex)},${f1(B.ey)} L1,-24 M${f1(B.ex)},${f1(B.ey)} l1.6,2.4 l-2.8,0.8Z" stroke="#6b4129" stroke-width="1.2" fill="#d9a93a"/>`;
  if (it === 'torch') b += `<path d="M${f1(B.ex)},${f1(B.ey + 5)} L${f1(B.ex + 1)},${f1(B.ey - 7)}" stroke="#7a5236" stroke-width="1"/><path d="M${f1(B.ex + 1)},${f1(B.ey - 7)} q-2.4,-3 0,-7 q2.6,3 0,7Z" fill="#ffb43c"/>`;
  if (it === 'sled') b += '';
  if (it === 'bucket') b += `<path d="M${f1(B.ex - 2.4)},${f1(B.ey + 1)} h4.8 l-0.6,4.6 h-3.6Z" fill="#9aa3b5" stroke="${INK}" stroke-width="0.4"/>`;
  if (it === 'sickle') b += `<path d="M${f1(B.ex)},${f1(B.ey)} q6,-2 5,-8 q-1,4 -5,6" fill="#c5ccd6" stroke="${INK}" stroke-width="0.35"/>`;
  return g(x, y, s * k, o.flip, b);
}
export function cow(x, y, s, o = {}) {
  const c = o.color ?? '#a8744a', l = o.light ?? '#c99566', dark = o.dark ?? '#6e4a33';
  let b = '';
  b += `<path d="M-10,-6 L-10.5,0 M-6,-6 L-6.2,0 M7,-6 L7.4,0 M10,-6 L10.6,0" stroke="${dark}" stroke-width="2.2" stroke-linecap="round"/>`;
  b += `<path d="M-13,-13 Q-14,-21 -4,-21 L9,-21 Q15,-21 14,-13 Q14,-6 8,-6 L-8,-6 Q-13,-6 -13,-13Z" fill="${c}" stroke="${INK}" stroke-width="0.5"/>`;
  b += `<path d="M-11,-10 Q-6,-7 2,-7.6 Q9,-7 13,-10 Q12,-6.4 8,-6.4 L-8,-6.4 Q-11,-7 -11,-10Z" fill="${l}" opacity="0.8"/>`;
  if (o.spots) b += `<path d="M-6,-20 q4,2 2,6 q-4,1 -5,-3Z M4,-19 q5,0 4,5 q-4,0 -4,-5Z" fill="${o.spots}"/>`;
  // tail
  b += `<path d="M-13,-15 q-3,3 -2.4,8" stroke="${dark}" stroke-width="0.9" fill="none"/><circle cx="-15.2" cy="-6.6" r="1.1" fill="${dark}"/>`;
  // head
  b += `<path d="M13,-20 Q19,-22 21,-16 Q22,-11 19,-10 Q15,-10 14,-14Z" fill="${c}" stroke="${INK}" stroke-width="0.5"/><ellipse cx="20" cy="-11.4" rx="2.8" ry="2" fill="#e7b9a0" stroke="${INK}" stroke-width="0.4"/>`;
  b += `<path d="M15,-20 q-1.5,-3.5 -4,-3.6 M18.6,-21 q1.6,-3.4 4.4,-3" stroke="#f1e6cc" stroke-width="1.2" fill="none" stroke-linecap="round"/><path d="M14.6,-18.6 l-3.4,-0.4 l2.6,2.2Z" fill="${dark}"/><circle cx="18.3" cy="-16.8" r="0.6" fill="${INK}"/>`;
  if (o.bell !== false) b += `<path d="M15,-13 q2,2 4,1" stroke="#7a4e33" stroke-width="0.9" fill="none"/><path d="M15.6,-12.4 h2.6 l0.6,3.4 h-3.8Z" fill="#e2b33f" stroke="${INK}" stroke-width="0.35"/>`;
  if (o.snowBack) b += `<path d="M-11,-20.4 Q0,-22.6 12,-20.4 Q0,-19.6 -11,-20.4Z" fill="${o.snowBack}"/>`;
  return g(x, y, s, o.flip, b);
}
export function sheep(x, y, s, o = {}) {
  const w = o.wool ?? '#f5eedc', sh = o.shade ?? '#ddd2bb', face = o.face ?? '#4a3a33';
  let b = `<path d="M-5,-4 v4 M-2,-4 v4 M3,-4 v4 M6,-4 v4" stroke="${face}" stroke-width="1.2" stroke-linecap="round"/>`;
  b += `<g fill="${sh}"><circle cx="-5" cy="-6" r="3.6"/><circle cx="0" cy="-5.4" r="3.8"/><circle cx="5" cy="-6" r="3.6"/></g>`;
  b += `<g fill="${w}"><circle cx="-6" cy="-8" r="3.6"/><circle cx="-1.6" cy="-10.4" r="4"/><circle cx="3.4" cy="-10" r="3.8"/><circle cx="6.2" cy="-7.6" r="3.2"/><circle cx="0.8" cy="-7" r="4"/></g>`;
  b += `<ellipse cx="9.4" cy="-8.4" rx="2.6" ry="3.2" fill="${face}" transform="rotate(-20 9.4 -8.4)"/><path d="M8,-10.6 l-2.6,-0.6 l1.6,1.8Z" fill="${face}"/><circle cx="10.2" cy="-9" r="0.5" fill="#f5eedc"/>`;
  if (o.bell) b += `<path d="M7.6,-5.8 h1.8 l0.4,2.2 h-2.6Z" fill="#e2b33f"/>`;
  return g(x, y, s, o.flip, b);
}
export function horse(x, y, s, o = {}) {
  const c = o.color ?? '#6d4430', mane = o.mane ?? '#2f211b', l = o.light ?? '#8a5a40';
  let b = `<path d="M-10,-12 L-11,0 M-6.5,-12 L-6,0 M8,-12 L8.4,0 M11,-12 L12,0" stroke="${c}" stroke-width="2.2" stroke-linecap="round"/><path d="M-11.6,0 h2 M-7,0 h2 M7.6,0 h2 M11.2,0 h2" stroke="#2a1e1a" stroke-width="1.4"/>`;
  b += `<path d="M-13,-17 Q-13,-24 -4,-23 L8,-23 Q13,-23 13.4,-18 Q13,-12 8,-11.4 L-8,-11.4 Q-13,-12 -13,-17Z" fill="${c}" stroke="${INK}" stroke-width="0.5"/>`;
  b += `<path d="M-10,-14 Q0,-12 12,-14 Q12,-11.8 8,-11.6 L-8,-11.6Z" fill="${l}" opacity="0.6"/>`;
  b += `<path d="M9,-21 Q12,-30 16,-34 Q20,-35 22,-31 Q23,-29 20.6,-28 L17,-27 Q14,-22 13.6,-18Z" fill="${c}" stroke="${INK}" stroke-width="0.5"/><circle cx="18.4" cy="-31.4" r="0.6" fill="${INK}"/><path d="M15.4,-34 l0.4,-3 l1.6,2.4Z" fill="${c}"/>`;
  b += `<path d="M10,-22 Q12,-31 15.4,-34 Q13,-29 12,-22Z" fill="${mane}"/><path d="M-13,-21 Q-17,-17 -16,-9 Q-14,-14 -12.6,-17Z" fill="${mane}"/>`;
  if (o.blanket) b += `<path d="M-4,-23 h10 v8 h-10Z" fill="${o.blanket}" stroke="${INK}" stroke-width="0.4"/><path d="M-4,-16.6 h10" stroke="#f3e2b5" stroke-width="0.8"/>`;
  if (o.ribbon) b += `<circle cx="13.4" cy="-25" r="1.6" fill="${o.ribbon}"/>`;
  return g(x, y, s, o.flip, b);
}
export function dog(x, y, s, o = {}) {
  const c = o.color ?? '#5b5450', l = o.light ?? '#cfc6b8';
  const b = `<path d="M-5,-4 L-5.4,0 M-2.6,-4 L-2.6,0 M3.4,-4 L3.6,0 M5.6,-4 L6,0" stroke="${c}" stroke-width="1.5" stroke-linecap="round"/><path d="M-7,-6 Q-7,-10 -2,-10 L4,-10 Q8,-10 8,-6 Q7,-3.6 4,-3.6 L-4,-3.6 Q-7,-3.6 -7,-6Z" fill="${c}" stroke="${INK}" stroke-width="0.4"/><path d="M6,-9 Q8,-14 11,-12.6 Q13,-11 12.4,-9.4 Q10,-8 7.4,-8Z" fill="${c}" stroke="${INK}" stroke-width="0.4"/><path d="M8,-12.4 q-1.4,-1 -1,2" fill="${l}" stroke="${INK}" stroke-width="0.3"/><circle cx="12.4" cy="-9.8" r="0.7" fill="${INK}"/><path d="M-7,-8 q-3,-2 -3,-6" stroke="${c}" stroke-width="1.4" fill="none" stroke-linecap="round"/><path d="M-1,-4 Q2,-6 5,-4" stroke="${l}" stroke-width="1.2" fill="none"/>`;
  return g(x, y, s, o.flip, b);
}
export function haystack(x, y, s, o = {}) {
  // the conical pallers of the Cerdanya, built around a pole
  const c = o.color ?? '#e6c25e', d = o.dark ?? '#c39a3e';
  let b = `<path d="M0,-30 v-5" stroke="#7a5236" stroke-width="1"/><path d="M-11,0 Q-13,-12 -6,-22 Q-2,-30 0,-30 Q2,-30 6,-22 Q13,-12 11,0Z" fill="${c}" stroke="${INK}" stroke-width="0.5"/><path d="M0,-30 Q2,-30 6,-22 Q13,-12 11,0 L4,0 Q8,-14 0,-30Z" fill="${d}" opacity="0.6"/>`;
  b += `<path d="M-8,-8 q4,1.5 8,0 M-6,-16 q3,1 6,0 M-3,-23 q2,0.8 4,0" stroke="${d}" stroke-width="0.6" fill="none"/>`;
  if (o.snow) b += `<path d="M-7,-20 Q-3,-30 0,-30 Q3,-30 7,-20 Q2,-23 -7,-20Z" fill="${o.snow}"/>`;
  return g(x, y, s, o.flip, b);
}
export function haycart(x, y, s, o = {}) {
  const b = `<path d="M-16,-20 Q-18,-34 -6,-36 Q6,-40 14,-32 Q19,-26 16,-20Z" fill="#e6c25e" stroke="${INK}" stroke-width="0.5"/><path d="M-4,-36 Q8,-38 14,-30 Q12,-26 4,-27Z" fill="#f2d77e" opacity="0.8"/><rect x="-17" y="-20" width="34" height="6" fill="#9a6a44" stroke="${INK}" stroke-width="0.5"/><path d="M17,-17 L28,-16" stroke="#7a5236" stroke-width="1.2"/><circle cx="-9" cy="-7" r="7" fill="none" stroke="#6b4129" stroke-width="1.6"/><circle cx="9" cy="-7" r="7" fill="none" stroke="#6b4129" stroke-width="1.6"/><path d="M-9,-14 v14 M-16,-7 h14 M9,-14 v14 M2,-7 h14" stroke="#6b4129" stroke-width="0.7"/>`;
  return g(x, y, s, o.flip, b);
}
export function sledge(x, y, s, o = {}) {
  const c = o.color ?? '#b5452f';
  const b = `<path d="M-10,-1 h18 q4,0 4,-4" stroke="#6b4129" stroke-width="1.2" fill="none" stroke-linecap="round"/><path d="M-7,-1 v-3 M5,-1 v-3" stroke="#6b4129" stroke-width="1"/><rect x="-9" y="-6" width="17" height="2.6" rx="0.8" fill="${c}" stroke="${INK}" stroke-width="0.4"/>`;
  return g(x, y, s, o.flip, b);
}
export function bonfire(x, y, s, o = {}) {
  let b = `<path d="M-14,0 L14,-3 M-12,-4 L13,1 M-9,1 L4,-9 M9,1 L-3,-9" stroke="#6b4129" stroke-width="2.4" stroke-linecap="round"/>`;
  b += `<circle cx="0" cy="-14" r="34" fill="#ffb347" opacity="0.13"/><circle cx="0" cy="-14" r="20" fill="#ffc861" opacity="0.18"/>`;
  b += `<path d="M-12,-2 Q-14,-14 -6,-22 Q-6,-14 -2,-12 Q-4,-24 2,-36 Q4,-24 8,-20 Q8,-28 12,-30 Q14,-16 11,-2Z" fill="#f08a2c"/>`;
  b += `<path d="M-7,-2 Q-8,-11 -2,-16 Q-1,-10 2,-9 Q1,-18 4,-24 Q8,-14 7,-2Z" fill="#ffc94a"/><path d="M-3,-2 Q-3,-8 0,-11 Q3,-7 3,-2Z" fill="#fff0b0"/>`;
  const r = rng(o.seed ?? 4);
  for (let i = 0; i < 12; i++) b += `<circle cx="${f1((r() - 0.5) * 30)}" cy="${f1(-30 - r() * 40)}" r="${f1(0.6 + r() * 0.8)}" fill="#ffd36a"/>`;
  return g(x, y, s, false, b);
}
export function stall(x, y, s, o = {}) {
  const c = o.color ?? '#c2392b', c2 = o.color2 ?? '#f6ead0';
  let stripes = '';
  for (let i = 0; i < 6; i++) stripes += `<path d="M${-15 + i * 5},-24 h5 l0,4 q-2.5,2 -5,0Z" fill="${i % 2 ? c2 : c}"/>`;
  const b = `<path d="M-14,-20 v20 M14,-20 v20" stroke="#6b4129" stroke-width="1"/><rect x="-15" y="-9" width="30" height="7" fill="#a87650" stroke="${INK}" stroke-width="0.45"/><path d="M-16,-24 L-12,-30 L12,-30 L16,-24Z" fill="${c}" stroke="${INK}" stroke-width="0.45"/><path d="M-12,-30 L-8,-24 M-4,-30 L-3,-24 M4,-30 L3,-24 M12,-30 L8,-24" stroke="${c2}" stroke-width="1.6"/>${stripes}${o.goods ?? ''}`;
  return g(x, y, s, o.flip, b);
}
export function bunting(x0, y0, x1, y1, sag, colors, n = 10) {
  let line = `M${x0},${y0} Q${(x0 + x1) / 2},${(y0 + y1) / 2 + sag * 2} ${x1},${y1}`;
  let flags = '';
  for (let i = 1; i < n; i++) {
    const t = i / n, mt = 1 - t;
    const x = mt * mt * x0 + 2 * mt * t * ((x0 + x1) / 2) + t * t * x1;
    const y = mt * mt * y0 + 2 * mt * t * ((y0 + y1) / 2 + sag * 2) + t * t * y1;
    flags += `<path d="M${f1(x - 2.6)},${f1(y)} L${f1(x + 2.6)},${f1(y)} L${f1(x)},${f1(y + 6)}Z" fill="${colors[i % colors.length]}"/>`;
  }
  return `<path d="${line}" stroke="#6b4129" stroke-width="0.5" fill="none"/>${flags}`;
}
export function fence(x0, x1, yFn, step = 9, c = '#8b6040') {
  let d = '';
  for (let x = x0; x <= x1; x += step) { const y = yFn(x); d += `M${f1(x)},${f1(y)} v-7`; }
  const rail = (dy) => { let p = ''; for (let x = x0; x <= x1; x += step / 2) p += (x === x0 ? 'M' : 'L') + `${f1(x)},${f1(yFn(x) - dy)}`; return p; };
  return `<path d="${d}" stroke="${c}" stroke-width="1.3" stroke-linecap="round"/><path d="${rail(5.4)} ${rail(2.8)}" stroke="${c}" stroke-width="0.8" fill="none"/>`;
}
export function plough(x, y, s, o = {}) {
  // two oxen pulling a wooden plough, the ploughman behind
  let out = '';
  out += cow(x + 26 * s, y, s * 0.95, { color: '#c49a6c', light: '#ddb98a', dark: '#8a6440', bell: false });
  out += cow(x + 34 * s, y - 3 * s, s * 0.9, { color: '#b38457', light: '#cfa577', dark: '#7a5236', bell: false });
  out += `<path d="M${x + 4 * s},${y - 6 * s} L${x + 40 * s},${y - 19 * s}" stroke="#7a5236" stroke-width="${1.4 * s}"/>`;
  out += `<path d="M${x},${y} L${x + 6 * s},${y - 7 * s} L${x + 2 * s},${y - 12 * s}" stroke="#7a5236" stroke-width="${1.5 * s}" fill="none"/><path d="M${x - 2 * s},${y + 0.5 * s} L${x + 6 * s},${y + 0.5 * s}" stroke="#9aa3b5" stroke-width="${1.6 * s}"/>`;
  out += person(x - 6 * s, y + 1 * s, s, { pose: 'push', coat: o.coat ?? '#6f7f5a', hat: 'barretina', legs: '#4f4436', flip: false });
  return out;
}
