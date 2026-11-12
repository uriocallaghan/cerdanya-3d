// Foreground props and the per-card compositions: the girl Laia, her dog Rovell, the
// grandfather, cows, sheep, hay, fences, flowers, the river and its bridge, the market,
// the lake, the wall, the viaduct and its yellow train, mist, stars and the title ribbon.
// Everything is drawn with flat gouache shapes: a body colour, a light side, a violet shade.
import { hex, mix, css, rng, conifer, roundTree, poplar, treeColours, decidColours, cumulus } from './painter.js';
import { HAND, roundRect } from './villages.js';
import { lonToX, latToY, MPP, hash2, vnoise } from './terrain.js';

const TAU = Math.PI * 2;
const ell = (g, x, y, rx, ry, rot = 0) => { g.beginPath(); g.ellipse(x, y, Math.abs(rx), Math.abs(ry), rot, 0, TAU); };
const circ = (g, x, y, r) => { g.beginPath(); g.arc(x, y, Math.abs(r), 0, TAU); };
const poly = (g, pts) => { g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); };

// light helpers: shade a base colour for the card's light
function shader(light) {
  const tint = hex(light.tint), shade = hex(light.shade), k = light.bright;
  const night = light.sky[0] === '#0b1636';
  return {
    lit: (c) => css(night ? mix(mix(hex(c), [0.2, 0.25, 0.5], 0.6), [0, 0, 0], 0.35) : mix(hex(c), mix(hex(c), [1, 1, 1], 0.25), 0.5).map((v, i) => v * (0.8 + 0.2 * tint[i]) * k)),
    mid: (c) => css(night ? mix(mix(hex(c), [0.12, 0.15, 0.35], 0.65), [0, 0, 0], 0.45) : hex(c).map((v, i) => v * (0.75 + 0.25 * tint[i]) * k)),
    sh: (c) => css(night ? mix(hex(c), [0.04, 0.05, 0.15], 0.8) : mix(hex(c), shade, light.shadeK * 0.9 + 0.1).map((v) => v * k)),
    raw: (c, a = 1) => css(hex(c), a),
    night,
  };
}

// project a point a given forward/side distance from the camera, on the ground
export function place(view, fwd, side, above = 0) {
  const [gx, gy] = view.offset(fwd, side);
  return view.projectXY(gx, gy, view.T.height(gx, gy) + above);
}

// ---------------- characters ----------------
export const CHAR = 1.3;
export function laia(g, x, y, s, L, opts = {}) {
  s *= CHAR;
  const S = shader(L), f = opts.face ?? 1; // f: 1 = walking away to the right, -1 left
  const step = opts.step ?? 0.15;
  g.save(); g.translate(x, y); g.scale(f, 1);
  // shadow
  g.fillStyle = 'rgba(40,30,80,0.25)'; ell(g, 0, 0, s * 0.22, s * 0.04); g.fill();
  // legs
  g.fillStyle = S.mid('#2f3a6a');
  g.fillRect(-s * 0.08 - step * s * 0.2, -s * 0.3, s * 0.06, s * 0.3);
  g.fillRect(s * 0.03 + step * s * 0.2, -s * 0.3, s * 0.06, s * 0.28);
  g.fillStyle = S.mid('#8a2f2a');
  ell(g, -s * 0.05 - step * s * 0.2, -s * 0.01, s * 0.06, s * 0.03); g.fill();
  ell(g, s * 0.07 + step * s * 0.2, -s * 0.03, s * 0.06, s * 0.03); g.fill();
  // dress
  g.fillStyle = S.mid('#d8443a');
  poly(g, [-s * 0.2, -s * 0.28, s * 0.2, -s * 0.28, s * 0.12, -s * 0.66, -s * 0.12, -s * 0.66]); g.fill();
  g.fillStyle = S.sh('#d8443a');
  poly(g, [s * 0.04, -s * 0.28, s * 0.2, -s * 0.28, s * 0.12, -s * 0.66, s * 0.04, -s * 0.66]); g.fill();
  // white hem
  g.fillStyle = S.lit('#fff2dc'); g.fillRect(-s * 0.2, -s * 0.31, s * 0.4, s * 0.035);
  // arms
  g.strokeStyle = S.mid('#d8443a'); g.lineWidth = s * 0.07; g.lineCap = 'round';
  g.beginPath(); g.moveTo(-s * 0.11, -s * 0.62); g.lineTo(-s * 0.2 - (opts.wave ? s * 0.08 : 0), opts.wave ? -s * 0.86 : -s * 0.42); g.stroke();
  g.beginPath(); g.moveTo(s * 0.11, -s * 0.62); g.lineTo(s * 0.19, -s * 0.42); g.stroke();
  g.fillStyle = S.lit('#f2c9a4');
  circ(g, -s * 0.2 - (opts.wave ? s * 0.08 : 0), opts.wave ? -s * 0.88 : -s * 0.4, s * 0.04); g.fill();
  circ(g, s * 0.19, -s * 0.4, s * 0.04); g.fill();
  // backpack with the new bell
  if (opts.pack !== false) {
    g.fillStyle = S.mid('#e0a53a'); roundRect(g, -s * 0.12, -s * 0.64, s * 0.24, s * 0.26, s * 0.05); g.fill();
    g.fillStyle = S.sh('#e0a53a'); g.fillRect(s * 0.02, -s * 0.62, s * 0.1, s * 0.23);
    g.fillStyle = S.lit('#f7d36a'); poly(g, [-s * 0.045, -s * 0.42, s * 0.045, -s * 0.42, s * 0.06, -s * 0.33, -s * 0.06, -s * 0.33]); g.fill();
  }
  // head: hair seen from behind, two braids with red ribbons
  g.fillStyle = S.lit('#f2c9a4'); circ(g, 0, -s * 0.76, s * 0.12); g.fill();
  g.fillStyle = S.mid('#5a3424'); circ(g, f > 0 ? -s * 0.015 : 0, -s * 0.775, s * 0.118); g.fill();
  g.fillStyle = S.lit('#7a4a30'); ell(g, -s * 0.03, -s * 0.83, s * 0.06, s * 0.035, -0.4); g.fill();
  g.strokeStyle = S.mid('#5a3424'); g.lineWidth = s * 0.05;
  g.beginPath(); g.moveTo(-s * 0.1, -s * 0.74); g.quadraticCurveTo(-s * 0.16, -s * 0.66, -s * 0.13, -s * 0.6); g.stroke();
  g.beginPath(); g.moveTo(s * 0.1, -s * 0.74); g.quadraticCurveTo(s * 0.16, -s * 0.66, s * 0.13, -s * 0.6); g.stroke();
  g.fillStyle = S.mid('#e2332e'); circ(g, -s * 0.13, -s * 0.6, s * 0.03); g.fill(); circ(g, s * 0.13, -s * 0.6, s * 0.03); g.fill();
  // straw hat
  if (opts.hat) {
    g.fillStyle = S.lit('#f1d58a'); ell(g, 0, -s * 0.84, s * 0.2, s * 0.05); g.fill();
    g.fillStyle = S.mid('#e8c26a'); ell(g, 0, -s * 0.89, s * 0.1, s * 0.07); g.fill();
    g.fillStyle = S.mid('#d8443a'); g.fillRect(-s * 0.1, -s * 0.875, s * 0.2, s * 0.025);
  }
  g.restore();
}

export function rovell(g, x, y, s, L, opts = {}) { // s = dog length
  s *= CHAR;
  const S = shader(L), f = opts.face ?? 1;
  g.save(); g.translate(x, y); g.scale(f, 1);
  g.fillStyle = 'rgba(40,30,80,0.22)'; ell(g, 0, 0, s * 0.5, s * 0.07); g.fill();
  const run = opts.run ? 0.18 : 0;
  // legs
  g.fillStyle = S.sh('#c0702c');
  g.fillRect(-s * 0.32 - run * s, -s * 0.28, s * 0.09, s * 0.28); g.fillRect(s * 0.18 + run * s, -s * 0.28, s * 0.09, s * 0.28);
  g.fillStyle = S.mid('#d98a3a');
  g.fillRect(-s * 0.22 + run * s * 0.5, -s * 0.28, s * 0.09, s * 0.28); g.fillRect(s * 0.28 - run * s * 0.5, -s * 0.28, s * 0.09, s * 0.28);
  // tail curl
  g.strokeStyle = S.mid('#d98a3a'); g.lineWidth = s * 0.08; g.lineCap = 'round';
  g.beginPath(); g.moveTo(-s * 0.36, -s * 0.42); g.quadraticCurveTo(-s * 0.6, -s * 0.6, -s * 0.45, -s * 0.72); g.stroke();
  // body
  g.fillStyle = S.mid('#d98a3a'); ell(g, 0, -s * 0.38, s * 0.4, s * 0.16); g.fill();
  g.fillStyle = S.lit('#f0ae5a'); ell(g, -s * 0.03, -s * 0.45, s * 0.32, s * 0.07); g.fill();
  // head
  g.fillStyle = S.mid('#d98a3a'); circ(g, s * 0.42, -s * 0.58, s * 0.15); g.fill();
  g.fillStyle = S.lit('#fff0dc'); ell(g, s * 0.36, -s * 0.42, s * 0.1, s * 0.09); g.fill(); // chest
  ell(g, s * 0.55, -s * 0.54, s * 0.09, s * 0.06); g.fill(); // muzzle
  g.fillStyle = '#2a1a1a'; circ(g, s * 0.63, -s * 0.56, s * 0.03); g.fill(); circ(g, s * 0.46, -s * 0.62, s * 0.022); g.fill();
  g.fillStyle = S.sh('#a8561e'); poly(g, [s * 0.3, -s * 0.66, s * 0.36, -s * 0.84, s * 0.44, -s * 0.68]); g.fill();
  g.fillStyle = S.mid('#c0702c'); poly(g, [s * 0.4, -s * 0.7, s * 0.48, -s * 0.86, s * 0.53, -s * 0.68]); g.fill();
  // red collar
  g.fillStyle = S.mid('#d2332e'); g.fillRect(s * 0.3, -s * 0.5, s * 0.1, s * 0.05);
  g.restore();
}

export function avi(g, x, y, s, L, opts = {}) {
  s *= CHAR;
  const S = shader(L), f = opts.face ?? 1;
  g.save(); g.translate(x, y); g.scale(f, 1);
  g.fillStyle = 'rgba(40,30,80,0.25)'; ell(g, 0, 0, s * 0.2, s * 0.035); g.fill();
  // crook
  g.strokeStyle = S.mid('#7a5434'); g.lineWidth = s * 0.03;
  g.beginPath(); g.moveTo(s * 0.24, 0); g.lineTo(s * 0.22, -s * 0.92); g.arc(s * 0.16, -s * 0.92, s * 0.06, 0, Math.PI, true); g.stroke();
  // legs
  g.fillStyle = S.mid('#3a3446'); g.fillRect(-s * 0.1, -s * 0.36, s * 0.08, s * 0.36); g.fillRect(s * 0.03, -s * 0.36, s * 0.08, s * 0.36);
  // jacket
  g.fillStyle = S.mid('#8a6a4a'); poly(g, [-s * 0.16, -s * 0.34, s * 0.16, -s * 0.34, s * 0.13, -s * 0.74, -s * 0.13, -s * 0.74]); g.fill();
  g.fillStyle = S.sh('#8a6a4a'); poly(g, [s * 0.03, -s * 0.34, s * 0.16, -s * 0.34, s * 0.13, -s * 0.74, s * 0.03, -s * 0.74]); g.fill();
  g.fillStyle = S.mid('#c9a24a'); g.fillRect(-s * 0.16, -s * 0.4, s * 0.32, s * 0.04); // sash
  g.strokeStyle = S.mid('#8a6a4a'); g.lineWidth = s * 0.07; g.lineCap = 'round';
  g.beginPath(); g.moveTo(s * 0.12, -s * 0.7); g.lineTo(s * 0.22, -s * 0.5); g.stroke();
  // head, beard, red cap
  g.fillStyle = S.lit('#eebd98'); circ(g, 0, -s * 0.82, s * 0.1); g.fill();
  g.fillStyle = S.lit('#f4f0ea'); ell(g, s * 0.04, -s * 0.75, s * 0.08, s * 0.06); g.fill();
  g.fillStyle = S.mid('#d2332e'); poly(g, [-s * 0.11, -s * 0.86, s * 0.1, -s * 0.88, s * 0.02, -s * 1.02, -s * 0.14, -s * 0.98]); g.fill();
  g.fillStyle = S.sh('#d2332e'); circ(g, -s * 0.14, -s * 0.97, s * 0.035); g.fill();
  g.fillStyle = '#2a1a1a'; circ(g, s * 0.06, -s * 0.84, s * 0.015); g.fill();
  g.restore();
}

export function cow(g, x, y, s, L, opts = {}) { // s = body length in px
  const S = shader(L), f = opts.face ?? 1, col = opts.col ?? '#b8875a';
  g.save(); g.translate(x, y); g.scale(f, 1);
  g.fillStyle = 'rgba(40,30,80,0.22)'; ell(g, 0, 0, s * 0.6, s * 0.08); g.fill();
  const legC = S.sh(col);
  g.fillStyle = legC;
  for (const lx of [-0.36, -0.22, 0.22, 0.34]) g.fillRect(lx * s - s * 0.05, -s * 0.4, s * 0.1, s * 0.4);
  g.fillStyle = S.mid('#3a2a2a'); for (const lx of [-0.36, -0.22, 0.22, 0.34]) g.fillRect(lx * s - s * 0.05, -s * 0.05, s * 0.1, s * 0.05);
  // tail
  g.strokeStyle = S.mid(col); g.lineWidth = s * 0.03;
  g.beginPath(); g.moveTo(-s * 0.45, -s * 0.66); g.quadraticCurveTo(-s * 0.55, -s * 0.4, -s * 0.5, -s * 0.22); g.stroke();
  g.fillStyle = S.mid('#3a2a2a'); ell(g, -s * 0.5, -s * 0.2, s * 0.03, s * 0.05); g.fill();
  // body
  g.fillStyle = S.mid(col); roundRect(g, -s * 0.47, -s * 0.74, s * 0.9, s * 0.42, s * 0.16); g.fill();
  g.fillStyle = S.sh(col); roundRect(g, -s * 0.47, -s * 0.5, s * 0.9, s * 0.18, s * 0.1); g.fill();
  g.fillStyle = S.lit(opts.lite ?? '#e2bd8a'); roundRect(g, -s * 0.4, -s * 0.74, s * 0.74, s * 0.12, s * 0.06); g.fill();
  if (opts.patches) { g.fillStyle = S.lit('#fbf3e6'); ell(g, -s * 0.1, -s * 0.56, s * 0.15, s * 0.11); g.fill(); ell(g, s * 0.22, -s * 0.62, s * 0.09, s * 0.07); g.fill(); }
  // udder
  g.fillStyle = S.mid('#e8a8a0'); ell(g, -s * 0.05, -s * 0.31, s * 0.07, s * 0.04); g.fill();
  // head (looking at us, a little turned)
  const hx = s * 0.52, hy = -s * 0.66 + (opts.graze ? s * 0.42 : 0);
  g.fillStyle = S.mid(col); poly(g, [s * 0.36, -s * 0.72, s * 0.5, hy - s * 0.12, s * 0.62, hy + s * 0.02, s * 0.42, -s * 0.42]); g.fill();
  g.fillStyle = S.mid(opts.headCol ?? '#9c6c46'); roundRect(g, hx - s * 0.1, hy - s * 0.12, s * 0.22, s * 0.3, s * 0.08); g.fill();
  g.fillStyle = S.lit('#f0dcc0'); ell(g, hx + s * 0.01, hy + s * 0.14, s * 0.1, s * 0.06); g.fill();
  g.fillStyle = '#2a1a1a'; circ(g, hx - s * 0.03, hy + s * 0.14, s * 0.012); g.fill(); circ(g, hx + s * 0.05, hy + s * 0.14, s * 0.012); g.fill();
  circ(g, hx - s * 0.05, hy - s * 0.02, s * 0.022); g.fill(); circ(g, hx + s * 0.07, hy - s * 0.02, s * 0.022); g.fill();
  g.fillStyle = '#fff'; circ(g, hx - s * 0.055, hy - s * 0.028, s * 0.008); g.fill();
  // horns and ears
  g.strokeStyle = S.lit('#f4ead2'); g.lineWidth = s * 0.03; g.lineCap = 'round';
  g.beginPath(); g.moveTo(hx - s * 0.08, hy - s * 0.1); g.quadraticCurveTo(hx - s * 0.16, hy - s * 0.16, hx - s * 0.12, hy - s * 0.24); g.stroke();
  g.beginPath(); g.moveTo(hx + s * 0.1, hy - s * 0.1); g.quadraticCurveTo(hx + s * 0.18, hy - s * 0.16, hx + s * 0.14, hy - s * 0.24); g.stroke();
  g.fillStyle = S.sh(col); ell(g, hx - s * 0.15, hy - s * 0.04, s * 0.07, s * 0.035, 0.3); g.fill(); ell(g, hx + s * 0.17, hy - s * 0.04, s * 0.07, s * 0.035, -0.3); g.fill();
  // bell on a leather strap
  g.strokeStyle = S.mid('#5a3424'); g.lineWidth = s * 0.03;
  g.beginPath(); g.moveTo(hx - s * 0.1, hy + s * 0.2); g.quadraticCurveTo(hx - s * 0.02, hy + s * 0.3, hx + s * 0.08, hy + s * 0.2); g.stroke();
  g.fillStyle = S.lit('#f2c94a'); poly(g, [hx - s * 0.04, hy + s * 0.26, hx + s * 0.04, hy + s * 0.26, hx + s * 0.06, hy + s * 0.36, hx - s * 0.06, hy + s * 0.36]); g.fill();
  g.restore();
}

export function sheep(g, x, y, s, L, R, opts = {}) { // s = body length
  const S = shader(L), f = opts.face ?? 1;
  g.save(); g.translate(x, y); g.scale(f, 1);
  g.fillStyle = 'rgba(40,30,80,0.2)'; ell(g, 0, 0, s * 0.55, s * 0.08); g.fill();
  g.fillStyle = S.mid('#3a3040');
  for (const lx of [-0.28, -0.15, 0.18, 0.3]) g.fillRect(lx * s - s * 0.035, -s * 0.3, s * 0.07, s * 0.3);
  g.fillStyle = S.sh('#f3ecdc');
  for (let i = 0; i < 6; i++) { circ(g, (-0.32 + i * 0.13) * s, -s * 0.42, s * 0.17); g.fill(); }
  g.fillStyle = S.mid('#f6f0e2');
  for (let i = 0; i < 5; i++) { circ(g, (-0.27 + i * 0.13) * s, -s * 0.52, s * 0.16); g.fill(); }
  g.fillStyle = S.lit('#fffaf0');
  for (let i = 0; i < 4; i++) { circ(g, (-0.22 + i * 0.13) * s, -s * 0.6, s * 0.11); g.fill(); }
  // head
  const gr = opts.graze ? s * 0.22 : 0;
  g.fillStyle = S.mid('#3a3040'); ell(g, s * 0.46, -s * 0.52 + gr, s * 0.1, s * 0.14, 0.4); g.fill();
  g.fillStyle = S.mid('#2a2430'); ell(g, s * 0.4, -s * 0.6 + gr, s * 0.08, s * 0.03, -0.3); g.fill();
  g.fillStyle = S.lit('#fffaf0'); circ(g, s * 0.4, -s * 0.66 + gr, s * 0.07); g.fill();
  g.restore();
}

export function haybale(g, x, y, s, L) {
  const S = shader(L);
  g.fillStyle = 'rgba(40,30,80,0.22)'; ell(g, x + s * 0.2, y, s * 0.75, s * 0.12); g.fill();
  g.fillStyle = S.mid('#d9b25a'); g.fillRect(x - s * 0.1, y - s * 0.8, s * 0.95, s * 0.8);
  g.fillStyle = S.lit('#f0d07a'); g.fillRect(x - s * 0.1, y - s * 0.8, s * 0.95, s * 0.2);
  g.fillStyle = S.sh('#d9b25a'); ell(g, x + s * 0.85, y - s * 0.4, s * 0.16, s * 0.4); g.fill();
  g.fillStyle = S.lit('#f2d684'); ell(g, x - s * 0.1, y - s * 0.4, s * 0.17, s * 0.4); g.fill();
  g.strokeStyle = S.sh('#c79a40'); g.lineWidth = Math.max(0.6, s * 0.035);
  g.beginPath(); for (let a = 0; a < 14; a += 0.3) { const r = a / 14 * 0.36 * s; g.lineTo(x - s * 0.1 + Math.cos(a) * r * 0.45, y - s * 0.4 + Math.sin(a) * r); } g.stroke();
}

export function fence(g, pts, s, L) { // pts: [[x,y,scale]...] posts along a line
  const S = shader(L);
  g.lineCap = 'round';
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0, a] = pts[i], [x1, y1, b] = pts[i + 1];
    for (const hh of [0.45, 0.8]) {
      g.strokeStyle = S.sh('#8a6440'); g.lineWidth = Math.max(1, s * 0.07 * (a + b) / 2);
      g.beginPath(); g.moveTo(x0, y0 - s * hh * a + 1); g.lineTo(x1, y1 - s * hh * b + 1); g.stroke();
      g.strokeStyle = S.lit('#c79a64'); g.lineWidth = Math.max(0.8, s * 0.045 * (a + b) / 2);
      g.beginPath(); g.moveTo(x0, y0 - s * hh * a); g.lineTo(x1, y1 - s * hh * b); g.stroke();
    }
  }
  for (const [x, y, a] of pts) {
    g.fillStyle = S.sh('#7a5434'); g.fillRect(x - s * 0.05 * a, y - s * a, s * 0.1 * a, s * a);
    g.fillStyle = S.lit('#b88a5a'); g.fillRect(x - s * 0.05 * a, y - s * a, s * 0.045 * a, s * a);
  }
}

// flowers and grass tufts over a band of the card (screen space, denser and bigger near the bottom)
export function meadowFlowers(g, W, H, y0, L, R, opts = {}) {
  const S = shader(L);
  const cols = opts.cols ?? ['#ffffff', '#ffe066', '#ff9ec2', '#9db8ff', '#ffffff', '#ffd23f', '#e8f0ff'];
  const n = Math.round((opts.n ?? 420) * W / 720);
  const k = W / 720;
  for (let i = 0; i < n; i++) {
    const t = Math.pow(R(), 0.7), y = y0 + (H - y0) * t, x = R() * W;
    if (opts.mask && !opts.mask(x, y)) continue;
    const sz = (1 + t * 4.5) * k * (opts.size ?? 1);
    if (R() < 0.55) { // grass tuft
      g.strokeStyle = R() < 0.5 ? S.mid('#5f9e48') : S.lit('#a8d460'); g.lineWidth = Math.max(0.8, sz * 0.35);
      g.beginPath();
      for (let b = 0; b < 3; b++) { const a = -Math.PI / 2 + (b - 1) * 0.35 + (R() - 0.5) * 0.3; g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * sz * 1.5, y + Math.sin(a) * sz * 2, x + Math.cos(a) * sz * 2.6, y + Math.sin(a) * sz * 3.4); }
      g.stroke();
    } else {
      const c = cols[(R() * cols.length) | 0];
      g.fillStyle = S.lit(c); circ(g, x, y - sz, sz * 0.7); g.fill();
      if (sz > 3) { g.fillStyle = S.raw('#f6c443'); circ(g, x, y - sz, sz * 0.25); g.fill(); }
    }
  }
}

export function birds(g, pts, s, col = '#3a3450') {
  g.strokeStyle = col; g.lineWidth = Math.max(1, s * 0.12); g.lineCap = 'round';
  for (const [x, y, k] of pts) { const w = s * k; g.beginPath(); g.moveTo(x - w, y - w * 0.3); g.quadraticCurveTo(x - w * 0.4, y - w * 0.55, x, y); g.quadraticCurveTo(x + w * 0.4, y - w * 0.55, x + w, y - w * 0.3); g.stroke(); }
}

function butterfly(g, x, y, s, c) {
  g.fillStyle = c; ell(g, x - s * 0.5, y - s * 0.3, s * 0.55, s * 0.4, -0.5); g.fill(); ell(g, x + s * 0.5, y - s * 0.3, s * 0.55, s * 0.4, 0.5); g.fill();
  ell(g, x - s * 0.35, y + s * 0.25, s * 0.35, s * 0.28, 0.4); g.fill(); ell(g, x + s * 0.35, y + s * 0.25, s * 0.35, s * 0.28, -0.4); g.fill();
  g.fillStyle = '#3a2a2a'; g.fillRect(x - s * 0.06, y - s * 0.4, s * 0.12, s * 0.8);
}

// mist: soft painted streaks lying on the valley floor
function mistStreaks(g, view, light, R, n, yA, yB, col, alpha) {
  const { W } = view;
  for (let i = 0; i < n; i++) {
    const y = yA + (yB - yA) * R(), x = R() * W, w = W * (0.18 + R() * 0.35), h = 3 + R() * 9;
    const gr = g.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
    gr.addColorStop(0, css(hex(col), 0)); gr.addColorStop(0.5, css(hex(col), alpha * (0.5 + R() * 0.5))); gr.addColorStop(1, css(hex(col), 0));
    g.fillStyle = gr; ell(g, x, y, w / 2, h * W / 720); g.fill();
  }
}

// ---------- a still lake that mirrors what is painted above its shore ----------
export function mirrorLake(g, view, L, R, shoreY, botY, clip, opts = {}) {
  const { W } = view, k = W / 720, hgt = Math.min(shoreY, botY - shoreY);
  const src = new OffscreenCanvas(W, Math.ceil(hgt));
  src.getContext('2d').drawImage(g.canvas, 0, shoreY - hgt, W, hgt, 0, 0, W, hgt);
  g.save();
  clip(g); g.clip();
  // base water colour (shows where the mirror is short)
  const base = g.createLinearGradient(0, shoreY, 0, botY);
  base.addColorStop(0, css(mix(hex(L.sky[2]), hex('#7fb4e8'), 0.4))); base.addColorStop(1, css(mix(hex(L.sky[0]), hex('#2f5ca0'), 0.5)));
  g.fillStyle = base; g.fillRect(0, shoreY - 2, W, botY - shoreY + 4);
  g.save(); g.translate(0, shoreY * 2); g.scale(1, -1);
  g.globalAlpha = 0.8; g.drawImage(src, 0, 0, W, hgt, 0, shoreY - hgt, W, hgt);
  g.restore();
  // tint: water is a little darker and bluer than the sky it mirrors
  const tg = g.createLinearGradient(0, shoreY, 0, botY);
  tg.addColorStop(0, css(hex(opts.tint ?? '#3f78c0'), 0.18)); tg.addColorStop(1, css(hex(opts.tint ?? '#2a5098'), 0.5));
  g.fillStyle = tg; g.fillRect(0, shoreY - 2, W, botY - shoreY + 4);
  // ripples
  g.lineCap = 'round';
  for (let i = 0; i < 90; i++) {
    const t = Math.pow(R(), 0.8), y = shoreY + (botY - shoreY) * t, x = R() * W, w = (6 + R() * 26) * k * (0.4 + t);
    g.strokeStyle = R() < 0.5 ? 'rgba(255,255,255,0.45)' : css(mix(hex(L.sky[0]), [0, 0, 0.2], 0.3), 0.35);
    g.lineWidth = (0.8 + t * 1.6) * k;
    g.beginPath(); g.moveTo(x - w / 2, y); g.lineTo(x + w / 2, y); g.stroke();
  }
  // a glittering path under a low sun
  if (opts.sunX !== undefined) {
    for (let i = 0; i < 70; i++) {
      const t = R(), y = shoreY + (botY - shoreY) * t, spread = (14 + t * 70) * k;
      const x = opts.sunX + (R() - 0.5) * spread * 2, w = (4 + R() * 18) * k * (0.5 + t);
      g.strokeStyle = css(hex(opts.glint ?? '#fff0b0'), 0.55 + R() * 0.4); g.lineWidth = (1 + t * 2) * k;
      g.beginPath(); g.moveTo(x - w / 2, y); g.lineTo(x + w / 2, y); g.stroke();
    }
  }
  g.restore();
  // shore line
  g.strokeStyle = css(hex(opts.shore ?? '#e8dcc0'), 0.7); g.lineWidth = 1.6 * k;
  g.beginPath(); g.moveTo(0, shoreY + 0.5); g.lineTo(W, shoreY + 0.5); g.stroke();
}

// a rounded granite boulder, lit from the left
function boulder(g, x, y, s, S) {
  g.fillStyle = 'rgba(60,30,60,0.25)'; ell(g, x + s * 0.1, y, s * 1.05, s * 0.18); g.fill();
  g.fillStyle = S.sh('#9a8aa0');
  g.beginPath(); g.moveTo(x - s, y); g.bezierCurveTo(x - s, y - s * 0.7, x - s * 0.3, y - s * 0.95, x + s * 0.2, y - s * 0.85); g.bezierCurveTo(x + s * 0.8, y - s * 0.75, x + s, y - s * 0.4, x + s, y); g.closePath(); g.fill();
  g.fillStyle = S.lit('#f2c896');
  g.beginPath(); g.moveTo(x - s * 0.92, y - s * 0.1); g.bezierCurveTo(x - s * 0.95, y - s * 0.65, x - s * 0.35, y - s * 0.9, x + s * 0.15, y - s * 0.82); g.bezierCurveTo(x - s * 0.15, y - s * 0.6, x - s * 0.45, y - s * 0.35, x - s * 0.92, y - s * 0.1); g.closePath(); g.fill();
  g.strokeStyle = S.sh('#7a6a88'); g.lineWidth = Math.max(1, s * 0.03);
  g.beginPath(); g.moveTo(x + s * 0.1, y - s * 0.5); g.quadraticCurveTo(x + s * 0.3, y - s * 0.3, x + s * 0.25, y - s * 0.05); g.stroke();
}

// ---------- the river with a stone bridge (screen-space band) ----------
function riverBand(g, W, H, yTop, yBot, L, R, opts = {}) {
  const S = shader(L);
  const pts = [];
  for (let i = 0; i <= 24; i++) { const x = (i / 24) * W; pts.push([x, yTop + Math.sin(i * 0.5 + 1) * (yBot - yTop) * 0.12 + (i / 24) * (opts.tilt ?? 0)]); }
  const bot = pts.map(([x, y]) => [x, y + (yBot - yTop) * (0.55 + (x / W) * 0.45)]);
  // banks
  g.fillStyle = S.mid('#c9b58a');
  g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y - 4) : g.moveTo(x, y - 4))); for (let i = bot.length - 1; i >= 0; i--) g.lineTo(bot[i][0], bot[i][1] + 5); g.closePath(); g.fill();
  const gr = g.createLinearGradient(0, yTop, 0, yBot);
  gr.addColorStop(0, css(mix(hex(L.sky[2]), hex('#6fa8e0'), 0.4))); gr.addColorStop(1, css(mix(hex(L.sky[1]), hex('#3d78c0'), 0.5)));
  g.fillStyle = gr;
  g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); for (let i = bot.length - 1; i >= 0; i--) g.lineTo(bot[i][0], bot[i][1]); g.closePath(); g.fill();
  // ripples
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    const t = R(), x = R() * W, j = Math.min(23, Math.floor((x / W) * 24));
    const y = pts[j][1] + (bot[j][1] - pts[j][1]) * (0.1 + t * 0.8);
    const w = (6 + R() * 20) * W / 720 * (0.5 + t);
    g.lineWidth = (1 + t * 1.5) * W / 720;
    g.beginPath(); g.moveTo(x - w / 2, y); g.lineTo(x + w / 2, y); g.stroke();
  }
  return { pts, bot };
}

function stoneBridge(g, x0, x1, yDeck, yWater, L, arches = 3) {
  const S = shader(L), w = x1 - x0, aw = w / arches;
  g.fillStyle = S.mid('#c8b496');
  g.beginPath(); g.moveTo(x0 - aw * 0.25, yDeck + (yWater - yDeck) * 0.2); g.lineTo(x0, yDeck); g.quadraticCurveTo((x0 + x1) / 2, yDeck - aw * 0.35, x1, yDeck); g.lineTo(x1 + aw * 0.25, yDeck + (yWater - yDeck) * 0.2);
  g.lineTo(x1 + aw * 0.1, yWater); g.lineTo(x0 - aw * 0.1, yWater); g.closePath(); g.fill();
  // arches (dark) with reflections
  for (let i = 0; i < arches; i++) {
    const cx = x0 + aw * (i + 0.5), r = aw * 0.36, top = yDeck + (yWater - yDeck) * 0.3 - (i === 1 ? aw * 0.06 : 0);
    g.fillStyle = S.sh('#5a4a5a');
    g.beginPath(); g.moveTo(cx - r, yWater); g.lineTo(cx - r, top + r); g.arc(cx, top + r, r, Math.PI, 0); g.lineTo(cx + r, yWater); g.closePath(); g.fill();
    g.fillStyle = 'rgba(120,150,210,0.6)'; ell(g, cx, yWater + r * 0.15, r * 0.9, r * 0.22); g.fill();
  }
  // parapet + stones
  g.fillStyle = S.lit('#e6d6b6');
  g.beginPath(); g.moveTo(x0 - aw * 0.25, yDeck + (yWater - yDeck) * 0.2 - 4); g.lineTo(x0, yDeck - 4); g.quadraticCurveTo((x0 + x1) / 2, yDeck - aw * 0.35 - 4, x1, yDeck - 4); g.lineTo(x1 + aw * 0.25, yDeck + (yWater - yDeck) * 0.2 - 4);
  g.lineTo(x1 + aw * 0.25, yDeck + (yWater - yDeck) * 0.2 + 2); g.lineTo(x1, yDeck + 2); g.quadraticCurveTo((x0 + x1) / 2, yDeck - aw * 0.35 + 2, x0, yDeck + 2); g.lineTo(x0 - aw * 0.25, yDeck + (yWater - yDeck) * 0.2 + 2); g.closePath(); g.fill();
  g.strokeStyle = S.sh('#a8957a'); g.lineWidth = 1;
  for (let i = 0; i < 40; i++) { const x = x0 + (w * i) / 40, y = yDeck + (yWater - yDeck) * (0.15 + ((i * 7) % 5) / 7); g.strokeRect(x, y, w / 50, (yWater - yDeck) * 0.08); }
}

// a hero village: the featured place, painted bigger and denser on its mound at its true spot
function heroVillage(g, view, light, place, opts = {}) {
  const S = shader(light);
  const p = view.project(place.coords[0], place.coords[1], 0);
  if (!p) return null;
  const k = view.W / 720, sc = (opts.scale ?? 1) * k;
  const R = rng(opts.seed ?? 7);
  const cx = p.x + (opts.dx ?? 0) * k, cy = p.y + (opts.dy ?? 0) * k;
  const n = opts.n ?? 16, spread = (opts.spread ?? 70) * sc;
  const houses = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n - 0.5) * 2, x = cx + t * spread + (R() - 0.5) * 12 * sc;
    const y = cy - (1 - t * t) * (opts.mound ?? 26) * sc + R() * 10 * sc;
    houses.push([x, y, (11 + R() * 7) * sc, (9 + R() * 6) * sc, R()]);
  }
  houses.sort((a, b) => a[1] - b[1]);
  // the mound under it
  if (opts.mound) {
    g.fillStyle = S.mid(opts.moundCol ?? '#8cc45a');
    g.beginPath(); g.moveTo(cx - spread * 1.5, cy + 8 * sc); g.quadraticCurveTo(cx, cy - (opts.mound + 18) * sc, cx + spread * 1.5, cy + 8 * sc); g.closePath(); g.fill();
  }
  const sunRight = Math.sin(((light.sunAz - view.heading) * Math.PI) / 180) > 0;
  const night = S.night;
  const drawH = ([x, y, w, h, r]) => {
    const wall = r > 0.5 ? '#f4e6c8' : '#ead2a8', roof = r > 0.66 ? '#c4553a' : r > 0.33 ? '#d0603e' : '#b84a36';
    const side = w * 0.35;
    g.fillStyle = S.sh('#c9b598'); g.fillRect(sunRight ? x - w / 2 - side : x + w / 2, y - h + 2, side, h - 2);
    g.fillStyle = S.lit(wall); g.fillRect(x - w / 2, y - h, w, h);
    g.fillStyle = S.mid(roof); poly(g, [x - w / 2 - 2 * sc, y - h, x - w * 0.3, y - h - w * 0.4, x + w * 0.3, y - h - w * 0.4, x + w / 2 + 2 * sc, y - h]); g.fill();
    g.fillStyle = S.sh(roof); if (sunRight) poly(g, [x - w / 2 - 2 * sc, y - h, x - w * 0.3, y - h - w * 0.4, x - w / 2 - side, y - h - w * 0.15, x - w / 2 - side, y - h + 1]); else poly(g, [x + w / 2 + 2 * sc, y - h, x + w * 0.3, y - h - w * 0.4, x + w / 2 + side, y - h - w * 0.15, x + w / 2 + side, y - h + 1]); g.fill();
    for (let j = 0; j < 2; j++) { g.fillStyle = night || opts.lights ? (hash2(Math.round(x), j) > 0.3 ? '#ffd27a' : '#2a2a4a') : S.mid('#5a4a52'); g.fillRect(x - w * 0.3 + j * w * 0.4, y - h * 0.65, Math.max(1.5, w * 0.16), Math.max(2, h * 0.24)); }
  };
  const towerAt = Math.floor(houses.length * (opts.towerAt ?? 0.5));
  houses.forEach((h, i) => {
    drawH(h);
    if (i === towerAt) tower(g, h[0] + 4 * sc, h[1] - 2 * sc, sc, S, sunRight, opts.tower ?? 'square', night || opts.lights);
  });
  return { x: cx, y: cy - (opts.mound ?? 26) * sc - 20 * sc, top: cy - 80 * sc };
}
function tower(g, x, y, sc, S, sunRight, kind, lit) {
  const tw = 13 * sc, th = (kind === 'tall' ? 72 : 52) * sc;
  g.fillStyle = S.lit('#e8d7b4'); g.fillRect(x - tw / 2, y - th, tw, th);
  g.fillStyle = S.sh('#c9b598'); g.fillRect(sunRight ? x - tw / 2 : x, y - th, tw / 2, th);
  // belfry
  g.fillStyle = S.sh('#3a3048'); roundRect(g, x - tw * 0.3, y - th * 0.9, tw * 0.22, th * 0.13, tw * 0.1); g.fill(); roundRect(g, x + tw * 0.08, y - th * 0.9, tw * 0.22, th * 0.13, tw * 0.1); g.fill();
  g.fillStyle = '#e8b84a'; circ(g, x - tw * 0.19, y - th * 0.82, tw * 0.07); g.fill();
  if (kind === 'tall') { // octagonal crown of a gothic bell tower
    g.fillStyle = S.lit('#e8d7b4'); g.fillRect(x - tw * 0.42, y - th * 1.08, tw * 0.84, th * 0.09);
    g.fillStyle = S.mid('#7a6a7a'); poly(g, [x - tw * 0.48, y - th * 1.08, x, y - th * 1.26, x + tw * 0.48, y - th * 1.08]); g.fill();
  } else if (kind === 'fort') {
    g.fillStyle = S.lit('#e0cca6'); for (let i = 0; i < 4; i++) g.fillRect(x - tw / 2 + i * tw * 0.3, y - th - tw * 0.18, tw * 0.18, tw * 0.2);
  } else {
    g.fillStyle = S.mid('#c4553a'); poly(g, [x - tw * 0.62, y - th, x, y - th - tw * 1.05, x + tw * 0.62, y - th]); g.fill();
    g.fillStyle = S.sh('#c4553a'); poly(g, [sunRight ? x - tw * 0.62 : x + tw * 0.62, y - th, x, y - th - tw * 1.05, x, y - th]); g.fill();
  }
  if (lit) { g.fillStyle = '#ffd27a'; g.fillRect(x - tw * 0.1, y - th * 0.5, tw * 0.2, th * 0.08); }
}

function stall(g, x, y, s, L, a, b, R) {
  const S = shader(L);
  // table + goods
  g.fillStyle = S.mid('#8a6440'); g.fillRect(x - s * 0.5, y - s * 0.42, s, s * 0.08);
  g.fillStyle = S.sh('#6a4a30'); g.fillRect(x - s * 0.46, y - s * 0.34, s * 0.06, s * 0.34); g.fillRect(x + s * 0.4, y - s * 0.34, s * 0.06, s * 0.34);
  g.fillStyle = S.lit('#f4ecd8'); g.fillRect(x - s * 0.5, y - s * 0.36, s, s * 0.12);
  const goods = ['#e2442e', '#f2b42a', '#8cc048', '#f4e0a0', '#e86a8a', '#f08a2a'];
  for (let i = 0; i < 9; i++) { g.fillStyle = S.lit(goods[(R() * goods.length) | 0]); circ(g, x - s * 0.42 + i * s * 0.105, y - s * 0.46, s * 0.045); g.fill(); }
  // poles + striped awning
  g.fillStyle = S.mid('#6a4a30'); g.fillRect(x - s * 0.5, y - s * 0.95, s * 0.03, s * 0.95); g.fillRect(x + s * 0.47, y - s * 0.95, s * 0.03, s * 0.95);
  const n = 6;
  for (let i = 0; i < n; i++) {
    g.fillStyle = i % 2 ? S.lit(a) : S.lit(b);
    poly(g, [x - s * 0.58 + (i * s * 1.16) / n, y - s * 0.95, x - s * 0.58 + ((i + 1) * s * 1.16) / n, y - s * 0.95, x - s * 0.5 + ((i + 1) * s) / n, y - s * 1.12, x - s * 0.5 + (i * s) / n, y - s * 1.12]);
    g.fill();
    g.beginPath(); g.arc(x - s * 0.58 + ((i + 0.5) * s * 1.16) / n, y - s * 0.95, s * 0.58 / n, 0, Math.PI); g.fill();
  }
}

function person(g, x, y, s, L, coat, R) {
  const S = shader(L);
  g.fillStyle = S.mid('#3a3446'); g.fillRect(x - s * 0.08, y - s * 0.35, s * 0.07, s * 0.35); g.fillRect(x + s * 0.02, y - s * 0.35, s * 0.07, s * 0.35);
  g.fillStyle = S.mid(coat); roundRect(g, x - s * 0.15, y - s * 0.78, s * 0.3, s * 0.46, s * 0.08); g.fill();
  g.fillStyle = S.sh(coat); g.fillRect(x + s * 0.02, y - s * 0.74, s * 0.12, s * 0.4);
  g.fillStyle = S.lit('#eebd98'); circ(g, x, y - s * 0.88, s * 0.1); g.fill();
  const hair = ['#4a2a1a', '#2a2020', '#a07040', '#e8e0d0'][(R() * 4) | 0];
  g.fillStyle = S.mid(hair); g.beginPath(); g.arc(x, y - s * 0.9, s * 0.105, Math.PI, 0); g.fill();
  if (R() < 0.4) { g.fillStyle = S.mid('#c8a24a'); g.fillRect(x + s * 0.12, y - s * 0.5, s * 0.14, s * 0.12); }
}

function duck(g, x, y, s, L, f = 1) {
  const S = shader(L);
  g.save(); g.translate(x, y); g.scale(f, 1);
  g.fillStyle = 'rgba(255,255,255,0.5)'; ell(g, 0, s * 0.05, s * 0.6, s * 0.08); g.fill();
  g.fillStyle = S.lit('#f6f2ea'); ell(g, 0, -s * 0.15, s * 0.45, s * 0.2); g.fill();
  g.fillStyle = S.sh('#f6f2ea'); ell(g, 0, -s * 0.06, s * 0.42, s * 0.1); g.fill();
  g.fillStyle = S.lit('#f6f2ea'); circ(g, s * 0.32, -s * 0.42, s * 0.14); g.fill();
  g.fillStyle = '#f0a020'; poly(g, [s * 0.44, -s * 0.44, s * 0.62, -s * 0.4, s * 0.44, -s * 0.36]); g.fill();
  g.fillStyle = '#222'; circ(g, s * 0.36, -s * 0.46, s * 0.025); g.fill();
  g.restore();
}

function boat(g, x, y, s, L) {
  const S = shader(L);
  g.fillStyle = 'rgba(40,40,100,0.25)'; ell(g, x, y + s * 0.05, s * 0.6, s * 0.08); g.fill();
  g.fillStyle = S.mid('#3f7cc4'); poly(g, [x - s * 0.55, y - s * 0.18, x + s * 0.55, y - s * 0.18, x + s * 0.4, y, x - s * 0.42, y]); g.fill();
  g.fillStyle = S.lit('#f4ecd8'); g.fillRect(x - s * 0.55, y - s * 0.21, s * 1.1, s * 0.05);
  person(g, x, y - s * 0.12, s * 0.55, L, '#e8c040', rng(5));
  g.strokeStyle = S.mid('#8a6440'); g.lineWidth = Math.max(1, s * 0.03);
  g.beginPath(); g.moveTo(x - s * 0.5, y - s * 0.4); g.lineTo(x + s * 0.4, y + s * 0.05); g.stroke();
}

function stoneWall(g, x0, y0, x1, y1, h, L, R, crenel = true) {
  const S = shader(L);
  g.fillStyle = S.mid('#c9b08a');
  poly(g, [x0, y0, x1, y1, x1, y1 - h, x0, y0 - h]); g.fill();
  g.fillStyle = S.lit('#e6d2a8'); poly(g, [x0, y0 - h, x1, y1 - h, x1, y1 - h * 0.9, x0, y0 - h * 0.9]); g.fill();
  if (crenel) {
    const n = Math.round(Math.abs(x1 - x0) / (h * 0.45));
    for (let i = 0; i < n; i += 2) { const t0 = i / n, t1 = (i + 1) / n; g.fillStyle = S.mid('#c9b08a'); poly(g, [x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0 - h, x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1 - h, x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1 - h * 1.25, x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0 - h * 1.25]); g.fill();
      g.fillStyle = S.lit('#ecdab4'); g.fillRect(x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0 - h * 1.25, (x1 - x0) / n, h * 0.06); }
  }
  // stones
  for (let i = 0; i < 90; i++) {
    const t = R(), v = R(), x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t - h * (0.05 + v * 0.8);
    const w = h * (0.12 + R() * 0.12), hh = h * (0.07 + R() * 0.06);
    g.fillStyle = R() < 0.5 ? S.sh('#b39a78') : S.lit('#dcc49a');
    roundRect(g, x - w / 2, y - hh / 2, w, hh, hh * 0.4); g.fill();
  }
  // moss & flowers at the base
  g.fillStyle = S.mid('#6fae4e');
  for (let i = 0; i < 30; i++) { const t = R(); circ(g, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - R() * h * 0.08, h * (0.03 + R() * 0.05)); g.fill(); }
}

function viaduct(g, x0, x1, yDeck, yBase, L, R, arches = 7) {
  const S = shader(L), w = x1 - x0, aw = w / arches;
  const deckH = aw * 0.22;
  // piers & arches, light left side / shade right side of each pier
  g.fillStyle = S.mid('#d6c09a');
  g.fillRect(x0, yDeck, w, deckH);
  for (let i = 0; i <= arches; i++) {
    const px = x0 + aw * i, pw = aw * 0.24;
    const base = yBase + Math.sin(i / arches * Math.PI) * aw * 0.6;
    g.fillStyle = S.mid('#d6c09a'); poly(g, [px - pw / 2, yDeck, px + pw / 2, yDeck, px + pw * 0.7, base, px - pw * 0.7, base]); g.fill();
    g.fillStyle = S.sh('#bfa47e'); poly(g, [px + pw * 0.1, yDeck, px + pw / 2, yDeck, px + pw * 0.7, base, px + pw * 0.1, base]); g.fill();
  }
  for (let i = 0; i < arches; i++) {
    const cx = x0 + aw * (i + 0.5), r = aw * 0.38;
    g.fillStyle = S.mid('#d6c09a');
    g.beginPath(); g.moveTo(cx - aw / 2, yDeck + deckH); g.lineTo(cx - r, yDeck + deckH + r * 0.9); g.arc(cx, yDeck + deckH + r * 0.9, r, Math.PI, 0); g.lineTo(cx + aw / 2, yDeck + deckH + r * 0.9); g.lineTo(cx + aw / 2, yDeck + deckH); g.closePath(); g.fill();
    g.strokeStyle = S.sh('#a88e6a'); g.lineWidth = Math.max(1, aw * 0.025);
    g.beginPath(); g.arc(cx, yDeck + deckH + r * 0.9, r * 1.06, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
  }
  g.fillStyle = S.lit('#f0dcb4'); g.fillRect(x0 - aw * 0.1, yDeck - deckH * 0.25, w + aw * 0.2, deckH * 0.35);
  g.fillStyle = S.sh('#a88e6a'); g.fillRect(x0 - aw * 0.1, yDeck + deckH * 0.1, w + aw * 0.2, deckH * 0.12);
}

function yellowTrain(g, x, y, s, L) { // s = car length; train runs leftwards
  const S = shader(L);
  const cars = 3;
  for (let c = 0; c < cars; c++) {
    const cx = x + c * s * 1.06, h = s * 0.42;
    g.fillStyle = S.mid('#3a3040'); circ(g, cx + s * 0.2, y - s * 0.03, s * 0.06); g.fill(); circ(g, cx + s * 0.8, y - s * 0.03, s * 0.06); g.fill();
    g.fillStyle = S.mid('#f2c230'); roundRect(g, cx, y - h - s * 0.06, s, h, s * 0.06); g.fill();
    g.fillStyle = S.lit('#ffdc5a'); g.fillRect(cx + s * 0.03, y - h - s * 0.05, s * 0.94, h * 0.18);
    g.fillStyle = S.mid('#c8332e'); g.fillRect(cx, y - s * 0.14, s, s * 0.08); g.fillRect(cx, y - h - s * 0.08, s, s * 0.05);
    if (c === 0) { g.fillStyle = S.mid('#c8332e'); roundRect(g, cx - s * 0.02, y - h - s * 0.06, s * 0.12, h, s * 0.05); g.fill(); }
    for (let i = 0; i < 5; i++) {
      const wx = cx + s * (0.14 + i * 0.16);
      g.fillStyle = S.raw('#e8f2ff'); g.fillRect(wx, y - h + s * 0.06, s * 0.11, s * 0.13);
      if ((i + c) % 2 === 0) { g.fillStyle = S.lit('#eebd98'); circ(g, wx + s * 0.055, y - h + s * 0.16, s * 0.035); g.fill(); g.fillStyle = S.mid(['#5a3424', '#d2332e', '#3a3446'][(i + c) % 3]); g.beginPath(); g.arc(wx + s * 0.055, y - h + s * 0.15, s * 0.037, Math.PI, 0); g.fill(); }
    }
  }
}

function moon(g, x, y, r) {
  const gl = g.createRadialGradient(x, y, r * 0.5, x, y, r * 6);
  gl.addColorStop(0, 'rgba(255,246,210,0.45)'); gl.addColorStop(1, 'rgba(255,246,210,0)');
  g.fillStyle = gl; circ(g, x, y, r * 6); g.fill();
  g.fillStyle = '#fff6d8'; circ(g, x, y, r); g.fill();
  g.fillStyle = 'rgba(200,190,160,0.5)'; circ(g, x - r * 0.3, y - r * 0.2, r * 0.18); g.fill(); circ(g, x + r * 0.25, y + r * 0.3, r * 0.13); g.fill();
}
function stars(g, W, H, yMax, R) {
  for (let i = 0; i < 260; i++) {
    const x = R() * W, y = Math.pow(R(), 1.3) * yMax, r = (0.4 + Math.pow(R(), 4) * 1.8) * W / 720;
    g.fillStyle = `rgba(255,${240 + R() * 15},${200 + R() * 55},${0.5 + R() * 0.5})`;
    circ(g, x, y, r); g.fill();
    if (r > 1.4 * W / 720) { g.strokeStyle = 'rgba(255,250,220,0.5)'; g.lineWidth = 0.7; g.beginPath(); g.moveTo(x - r * 3, y); g.lineTo(x + r * 3, y); g.moveTo(x, y - r * 3); g.lineTo(x, y + r * 3); g.stroke(); }
  }
}

// the title ribbon
function ribbon(g, W, H, title, sub) {
  const k = W / 720, cx = W / 2, cy = H * 0.15;
  const fs = Math.round(54 * k);
  g.font = `bold ${fs}px ${HAND}`;
  const tw = g.measureText(title).width, rw = tw + fs * 1.6, rh = fs * 1.35;
  const x0 = cx - rw / 2;
  // tails
  for (const sgn of [-1, 1]) {
    const ex = sgn < 0 ? x0 : x0 + rw;
    g.fillStyle = '#a8322a';
    poly(g, [ex, cy - rh * 0.1, ex + sgn * rh * 1.1, cy - rh * 0.1, ex + sgn * rh * 0.75, cy + rh * 0.35, ex + sgn * rh * 1.1, cy + rh * 0.8, ex, cy + rh * 0.8]); g.fill();
    g.fillStyle = '#7a2220'; poly(g, [ex, cy + rh * 0.62, ex - sgn * rh * 0.0, cy + rh * 0.8, ex + sgn * rh * 0.25, cy + rh * 0.8]); g.fill();
  }
  // band (gently arched)
  g.fillStyle = 'rgba(60,30,40,0.3)';
  g.beginPath(); g.moveTo(x0 + 4 * k, cy - rh / 2 + 6 * k); g.quadraticCurveTo(cx, cy - rh / 2 - 18 * k + 6 * k, x0 + rw + 4 * k, cy - rh / 2 + 6 * k); g.lineTo(x0 + rw + 4 * k, cy + rh / 2 + 6 * k); g.quadraticCurveTo(cx, cy + rh / 2 - 18 * k + 6 * k, x0 + 4 * k, cy + rh / 2 + 6 * k); g.closePath(); g.fill();
  g.fillStyle = '#d8443a';
  g.beginPath(); g.moveTo(x0, cy - rh / 2); g.quadraticCurveTo(cx, cy - rh / 2 - 18 * k, x0 + rw, cy - rh / 2); g.lineTo(x0 + rw, cy + rh / 2); g.quadraticCurveTo(cx, cy + rh / 2 - 18 * k, x0, cy + rh / 2); g.closePath(); g.fill();
  g.strokeStyle = '#fff1d0'; g.lineWidth = 2.5 * k; g.setLineDash([6 * k, 5 * k]);
  g.beginPath(); g.moveTo(x0 + 8 * k, cy - rh / 2 + 7 * k); g.quadraticCurveTo(cx, cy - rh / 2 - 11 * k, x0 + rw - 8 * k, cy - rh / 2 + 7 * k); g.stroke();
  g.beginPath(); g.moveTo(x0 + 8 * k, cy + rh / 2 - 7 * k); g.quadraticCurveTo(cx, cy + rh / 2 - 25 * k, x0 + rw - 8 * k, cy + rh / 2 - 7 * k); g.stroke();
  g.setLineDash([]);
  // letters along the arch
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const chars = [...title];
  let acc = -tw / 2;
  for (const ch of chars) {
    const cw = g.measureText(ch).width, x = cx + acc + cw / 2, t = (x - cx) / (rw / 2);
    const y = cy - 9 * k * (1 - t * t) + 2 * k;
    g.save(); g.translate(x, y); g.rotate(-t * 0.08);
    g.fillStyle = '#7a2220'; g.fillText(ch, 2 * k, 3 * k);
    g.fillStyle = '#fff6e0'; g.fillText(ch, 0, 0);
    g.restore(); acc += cw;
  }
  // subtitle on a little cream label
  const fs2 = Math.round(20 * k);
  g.font = `${fs2}px ${HAND}`;
  const sw = g.measureText(sub).width + fs2 * 1.4, sy = cy + rh * 0.62;
  g.fillStyle = 'rgba(60,30,40,0.25)'; roundRect(g, cx - sw / 2 + 2 * k, sy + 2 * k, sw, fs2 * 1.5, 6 * k); g.fill();
  g.fillStyle = '#fff3d6'; roundRect(g, cx - sw / 2, sy, sw, fs2 * 1.5, 6 * k); g.fill();
  g.fillStyle = '#5a3424'; g.fillText(sub, cx, sy + fs2 * 0.78);
}

const findPlace = (view, name) => view.places?.find((p) => p.name === name);

// ======================= the compositions =======================
export const PROPS = {
  portada: {
    trees: { lone: 1.5 },
    fg(g, view, L, R) {
      const { W, H } = view, k = W / 720;
      meadowFlowers(g, W, H, H * 0.86, L, R, { n: 160 });
      laia(g, W * 0.14, H * 0.95, 70 * k, L, { wave: true, hat: true, face: -1 });
      rovell(g, W * 0.23, H * 0.96, 44 * k, L, { face: 1 });
      birds(g, [[W * 0.6, H * 0.34, 1], [W * 0.64, H * 0.31, 0.8], [W * 0.57, H * 0.3, 0.7]], 9 * k);
    },
    top(g, view) { ribbon(g, view.W, view.H, 'La Cerdanya', 'Un dia a la vall'); },
  },
  martinet: {
    afterTerrain(g, view, L, R) {
      const { W, H, hy } = view;
      mistStreaks(g, view, L, R, 12, hy + H * 0.06, hy + H * 0.26, '#fff0ee', 0.3);
    },
    fg(g, view, L, R) {
      const { W, H } = view, k = W / 720;
      meadowFlowers(g, W, H, H * 0.82, L, R, { n: 200, cols: ['#ffffff', '#ffd6e8', '#e0d8ff'] });
      fence(g, [[W * 0.55, H * 0.93, 0.8], [W * 0.68, H * 0.95, 0.9], [W * 0.82, H * 0.975, 1], [W * 0.97, H * 1.0, 1.1]], 46 * k, L);
      laia(g, W * 0.5, H * 0.97, 62 * k, L, { face: 1, step: 0.3 });
      rovell(g, W * 0.4, H * 0.985, 40 * k, L, { face: 1, run: true });
      birds(g, [[W * 0.7, H * 0.2, 1], [W * 0.74, H * 0.23, 0.8]], 8 * k, '#6a5a7a');
    },
  },
  bellver: {
    trees: { hedge: 1.2 },
    mid(g, view, L, R) {
      const { W, H } = view, k = W / 720;
      const p = findPlace(view, 'Bellver de Cerdanya');
      const v = p && heroVillage(g, view, L, p, { n: 22, spread: 95, mound: 40, scale: 1.2, tower: 'square', towerAt: 0.62, seed: 3, moundCol: '#a0cc5e' });
      if (v) view.signAt = { 'Bellver de Cerdanya': v };
      birds(g, [[W * 0.52, H * 0.18, 0.8], [W * 0.58, H * 0.22, 1], [W * 0.47, H * 0.25, 0.7], [W * 0.62, H * 0.15, 0.6]], 9 * k, '#2a2a4a');
    },
    fg(g, view, L, R) {
      const { W, H } = view, k = W / 720;
      const rv = riverBand(g, W, H, H * 0.7, H * 0.82, L, R, { tilt: -H * 0.04 });
      // poplars on the far bank
      for (let i = 0; i < 12; i++) {
        const x = W * (0.02 + i * 0.085 + (R() - 0.5) * 0.05), y = H * 0.705 - (x / W) * H * 0.04, [d, m, l] = decidColours(L, 300, R() < 0.5 ? 1 : 0.3);
        if (R() < 0.6) poplar(g, x, y, (40 + R() * 30) * k, d, m, l); else roundTree(g, x, y, (34 + R() * 16) * k, d, m, l, R);
      }
      stoneBridge(g, W * 0.6, W * 0.92, H * 0.72, H * 0.8, L, 3);
      // the fisherman on the bridge
      person(g, W * 0.72, H * 0.705, 34 * k, L, '#4a7ab8', R);
      g.strokeStyle = '#5a4030'; g.lineWidth = 1.2 * k; g.beginPath(); g.moveTo(W * 0.74, H * 0.68); g.quadraticCurveTo(W * 0.8, H * 0.62, W * 0.84, H * 0.64); g.lineTo(W * 0.84, H * 0.79); g.stroke();
      meadowFlowers(g, W, H, H * 0.84, L, R, { n: 260 });
      laia(g, W * 0.3, H * 0.96, 66 * k, L, { face: 1, wave: true });
      rovell(g, W * 0.18, H * 0.975, 42 * k, L, { face: 1 });
    },
  },
  alp: {
    trees: { hedge: 1 },
    mid(g, view, L) {
      const p = findPlace(view, 'Alp');
      const v = p && heroVillage(g, view, L, p, { n: 18, spread: 80, mound: 8, scale: 0.9, tower: 'fort', towerAt: 0.45, seed: 11 });
      if (v) view.signAt = { Alp: v };
    },
    fg(g, view, L, R) {
      const { W, H } = view, k = W / 720;
      // hay bales and cows spread over the meadow at true ground positions
      const items = [];
      for (const [f, sd] of [[60, -26], [95, 22], [48, 30], [130, -6], [75, 4]]) items.push({ kind: 'bale', p: place(view, f, sd) });
      for (const [f, sd, face, col] of [[24, -9, 1, '#b8875a'], [36, -3, -1, '#a87850'], [55, -18, 1, '#c09468'], [80, 10, -1, '#b0805a'], [40, 12, 1, '#c8a070']]) items.push({ kind: 'cow', p: place(view, f, sd), face, col });
      items.filter((it) => it.p).sort((a, b) => b.p.z - a.p.z).forEach((it, i) => {
        if (it.kind === 'bale') haybale(g, it.p.x, it.p.y, 1.5 * it.p.s, L);
        else cow(g, it.p.x, it.p.y, 2.2 * it.p.s, L, { face: it.face, col: it.col, graze: i % 3 === 1, patches: i === 2 });
      });
      meadowFlowers(g, W, H, H * 0.7, L, R, { n: 480 });
      fence(g, [[-W * 0.02, H * 0.82, 1], [W * 0.12, H * 0.84, 1.05], [W * 0.26, H * 0.87, 1.12], [W * 0.4, H * 0.91, 1.2], [W * 0.54, H * 0.96, 1.3], [W * 0.66, H * 1.02, 1.4]], 52 * k, L);
      // Clavellina, very close, eyeing the bell
      cow(g, W * 0.82, H * 1.0, 150 * k, L, { face: -1, col: '#c08a58', lite: '#e8c28e' });
      laia(g, W * 0.56, H * 0.985, 82 * k, L, { face: 1, hat: true });
      rovell(g, W * 0.42, H * 0.995, 50 * k, L, { face: 1 });
    },
  },
  puigcerda: {
    trees: { hedge: 0.6 },
    mid(g, view, L) {
      const p = findPlace(view, 'Puigcerdà');
      const v = p && heroVillage(g, view, L, p, { n: 30, spread: 150, mound: 30, scale: 1, tower: 'tall', towerAt: 0.55, seed: 5, moundCol: '#9cc85a' });
      if (v) view.signAt = { 'Puigcerdà': v };
    },
    fg(g, view, L, R) {
      const { W, H } = view, k = W / 720;
      // the lake in front of the town
      const y0 = H * 0.6, y1 = H * 0.86;
      g.fillStyle = shader(L).mid('#8ab854');
      g.beginPath(); g.ellipse(W * 0.46, (y0 + y1) / 2, W * 0.62, (y1 - y0) * 0.62, 0, 0, TAU); g.fill();
      // plane trees on the far shore first, so the lake mirrors them
      for (let i = 0; i < 7; i++) { const [d, m, l] = decidColours(L, 200, 1); roundTree(g, W * (0.05 + i * 0.15), y0 + (y1 - y0) * 0.14, (60 + R() * 20) * k, d, m, l, R); }
      const ly = y0 + (y1 - y0) * 0.14;
      mirrorLake(g, view, L, R, ly, y1 + 10 * k, (c) => { c.beginPath(); c.ellipse(W * 0.46, (y0 + y1) / 2 + 3 * k, W * 0.58, (y1 - y0) * 0.52, 0, 0, TAU); }, {});
      boat(g, W * 0.33, H * 0.76, 46 * k, L);
      duck(g, W * 0.56, H * 0.8, 16 * k, L, -1); duck(g, W * 0.6, H * 0.815, 14 * k, L, -1); duck(g, W * 0.64, H * 0.83, 12 * k, L, -1);
      // the market on the promenade
      g.fillStyle = shader(L).mid('#e2cfa6'); g.fillRect(0, H * 0.86, W, H * 0.14);
      g.fillStyle = shader(L).lit('#f0e2c0'); g.fillRect(0, H * 0.86, W, H * 0.012);
      const cols = [['#e2442e', '#fff4e0'], ['#3f8a5a', '#fff4e0'], ['#2f6ab0', '#fff4e0'], ['#f2a42a', '#fff4e0']];
      [[0.12, 1.05], [0.36, 1.1], [0.86, 1.15]].forEach(([x, sz], i) => stall(g, W * x, H * 0.985, 120 * k * sz, L, cols[i][0], cols[i][1], R));
      for (const [x, c] of [[0.24, '#7a5aa8'], [0.47, '#3f8a5a'], [0.73, '#e2442e'], [0.98, '#2f6ab0']]) person(g, W * x, H * 0.995, 74 * k, L, c, R);
      laia(g, W * 0.6, H * 1.0, 80 * k, L, { face: -1, pack: true });
      rovell(g, W * 0.67, H * 1.0, 48 * k, L, { face: 1 });
    },
  },
  llivia: {
    trees: { hedge: 0.8, lone: 0.5 },
    mid(g, view, L) {
      const p = findPlace(view, 'Llívia');
      const v = p && heroVillage(g, view, L, p, { n: 22, spread: 90, mound: 34, scale: 1.05, tower: 'fort', towerAt: 0.7, seed: 21, moundCol: '#a6cc60' });
      if (v) view.signAt = { 'Llívia': v };
    },
    fg(g, view, L, R) {
      const { W, H } = view, k = W / 720;
      meadowFlowers(g, W, H, H * 0.78, L, R, { n: 300 });
      stoneWall(g, -W * 0.02, H * 0.94, W * 0.62, H * 0.86, 70 * k, L, R);
      // round wall tower
      const S = shader(L), tx = W * 0.66, ty = H * 0.92, tw = 70 * k, th = 150 * k;
      g.fillStyle = S.mid('#c9b08a'); g.fillRect(tx - tw / 2, ty - th, tw, th);
      g.fillStyle = S.sh('#a8906c'); g.fillRect(tx + tw * 0.1, ty - th, tw * 0.4, th);
      g.fillStyle = S.lit('#e6d2a8'); g.fillRect(tx - tw / 2, ty - th, tw * 0.25, th);
      for (let i = 0; i < 4; i++) { g.fillStyle = S.mid('#c9b08a'); g.fillRect(tx - tw / 2 + i * tw * 0.28, ty - th - 14 * k, tw * 0.16, 14 * k); }
      g.fillStyle = S.sh('#3a3048'); roundRect(g, tx - 6 * k, ty - th * 0.7, 12 * k, 22 * k, 6 * k); g.fill();
      g.fillStyle = S.mid('#d8443a'); g.fillRect(tx - 1 * k, ty - th - 50 * k, 2.4 * k, 40 * k);
      poly(g, [tx + 1.4 * k, ty - th - 50 * k, tx + 30 * k, ty - th - 42 * k, tx + 1.4 * k, ty - th - 34 * k]); g.fill();
      g.fillStyle = S.mid('#f2c230'); poly(g, [tx + 1.4 * k, ty - th - 46 * k, tx + 18 * k, ty - th - 42 * k, tx + 1.4 * k, ty - th - 38 * k]); g.fill();
      // Laia on top of the wall, Rovell below
      laia(g, W * 0.38, H * 0.88 - 70 * k, 60 * k, L, { face: -1, wave: true });
      rovell(g, W * 0.78, H * 0.985, 48 * k, L, { face: -1 });
      birds(g, [[W * 0.3, H * 0.2, 1], [W * 0.35, H * 0.17, 0.8]], 9 * k);
    },
  },
  pastures: {
    trees: { lone: 0.5 },
    fg(g, view, L, R) {
      const { W, H } = view, k = W / 720;
      // a high pasture shelf in the foreground
      const S = shader(L);
      g.fillStyle = S.mid('#8cc45a');
      g.beginPath(); g.moveTo(0, H * 0.7); g.bezierCurveTo(W * 0.3, H * 0.64, W * 0.6, H * 0.74, W, H * 0.68); g.lineTo(W, H); g.lineTo(0, H); g.closePath(); g.fill();
      g.fillStyle = S.lit('#b8d66a');
      g.beginPath(); g.moveTo(0, H * 0.7); g.bezierCurveTo(W * 0.3, H * 0.64, W * 0.6, H * 0.74, W, H * 0.68); g.lineTo(W, H * 0.72); g.bezierCurveTo(W * 0.6, H * 0.79, W * 0.3, H * 0.69, 0, H * 0.75); g.closePath(); g.fill();
      // stone hut
      const hx = W * 0.83, hy = H * 0.72;
      g.fillStyle = S.mid('#b9a688'); g.fillRect(hx - 40 * k, hy - 34 * k, 80 * k, 34 * k);
      g.fillStyle = S.sh('#9a8a70'); g.fillRect(hx + 10 * k, hy - 34 * k, 30 * k, 34 * k);
      g.fillStyle = S.mid('#6a6a7a'); poly(g, [hx - 46 * k, hy - 32 * k, hx, hy - 58 * k, hx + 46 * k, hy - 32 * k]); g.fill();
      g.fillStyle = S.sh('#3a3048'); g.fillRect(hx - 22 * k, hy - 22 * k, 12 * k, 22 * k);
      // the flock
      const flock = [];
      for (let i = 0; i < 34; i++) { const t = R(); flock.push([W * (0.05 + R() * 0.75), H * (0.74 + Math.pow(t, 1.4) * 0.24), t]); }
      flock.sort((a, b) => a[1] - b[1]);
      for (const [x, y, t] of flock) sheep(g, x, y, (26 + t * 46) * k, L, R, { face: R() < 0.5 ? 1 : -1, graze: R() < 0.4 });
      meadowFlowers(g, W, H, H * 0.75, L, R, { n: 220, cols: ['#ffffff', '#5a7ae8', '#ffe066', '#c86ad8'] });
      avi(g, W * 0.62, H * 0.95, 110 * k, L, { face: -1 });
      laia(g, W * 0.52, H * 0.97, 80 * k, L, { face: 1, hat: true });
      rovell(g, W * 0.24, H * 0.985, 54 * k, L, { face: 1, run: true });
    },
  },
  tren: {
    trees: { hedge: 1 },
    fg(g, view, L, R) {
      const { W, H } = view, k = W / 720;
      const S = shader(L);
      // a ravine beneath the viaduct
      g.fillStyle = S.sh('#4f8a62');
      g.beginPath(); g.moveTo(0, H * 0.72); g.quadraticCurveTo(W * 0.5, H * 0.98, W, H * 0.7); g.lineTo(W, H); g.lineTo(0, H); g.closePath(); g.fill();
      const [d, m, l] = treeColours(L, 150, 0.2);
      for (let i = 0; i < 26; i++) { const x = W * (0.2 + R() * 0.6), y = H * (0.86 + R() * 0.12); conifer(g, x, y, (40 + R() * 30) * k, d, m, l, R); }
      viaduct(g, W * 0.02, W * 0.98, H * 0.6, H * 0.9, L, R, 6);
      yellowTrain(g, W * 0.28, H * 0.6 - 2 * k, 84 * k, L);
      // foreground slope with flowers
      g.fillStyle = S.mid('#7dbb57');
      g.beginPath(); g.moveTo(0, H * 0.86); g.quadraticCurveTo(W * 0.2, H * 0.84, W * 0.42, H); g.lineTo(0, H); g.closePath(); g.fill();
      g.fillStyle = S.lit('#b8d66a');
      g.beginPath(); g.moveTo(W, H * 0.84); g.quadraticCurveTo(W * 0.8, H * 0.86, W * 0.62, H); g.lineTo(W, H); g.closePath(); g.fill();
      meadowFlowers(g, W, H, H * 0.88, L, R, { n: 160, mask: (x) => x < W * 0.35 || x > W * 0.68 });
      for (const [x, y, c] of [[0.12, 0.8, '#ffd23f'], [0.88, 0.76, '#ff9ec2'], [0.8, 0.82, '#ffffff']]) butterfly(g, W * x, H * y, 7 * k, c);
    },
  },
  estanys: {
    trees: { lone: 0.6, density: 0.6 },
    sky(g, view) {
      if (!view.sunVisible) return;
      const r = view.W * 0.035, gl = g.createRadialGradient(view.sunX, view.sunY, r, view.sunX, view.sunY, r * 7);
      gl.addColorStop(0, 'rgba(255,236,170,0.8)'); gl.addColorStop(1, 'rgba(255,200,120,0)');
      g.fillStyle = gl; g.beginPath(); g.arc(view.sunX, view.sunY, r * 7, 0, TAU); g.fill();
      g.fillStyle = '#fff4cc'; g.beginPath(); g.arc(view.sunX, view.sunY, r, 0, TAU); g.fill();
    },
    fg(g, view, L, R) {
      const { W, H } = view, k = W / 720;
      const S = shader(L);
      // the lake under the Carlit, mirroring the golden peaks
      const sh = H * 0.62;
      mirrorLake(g, view, L, R, sh, H, (c) => { c.beginPath(); c.moveTo(0, sh); c.lineTo(W, sh); c.lineTo(W, H); c.lineTo(0, H); c.closePath(); }, { sunX: view.sunVisible ? view.sunX : undefined, tint: '#5a4a9a', glint: '#ffe08a', shore: '#ffd890' });
      // the near shore: granite boulders and grass
      g.fillStyle = S.mid('#8cb85a');
      g.beginPath(); g.moveTo(0, H * 0.86); g.quadraticCurveTo(W * 0.3, H * 0.8, W * 0.55, H * 0.9); g.quadraticCurveTo(W * 0.8, H * 0.84, W, H * 0.83); g.lineTo(W, H); g.lineTo(0, H); g.closePath(); g.fill();
      g.fillStyle = S.lit('#c8d870');
      g.beginPath(); g.moveTo(0, H * 0.86); g.quadraticCurveTo(W * 0.3, H * 0.8, W * 0.55, H * 0.9); g.quadraticCurveTo(W * 0.8, H * 0.84, W, H * 0.83); g.lineTo(W, H * 0.85); g.quadraticCurveTo(W * 0.8, H * 0.86, W * 0.55, H * 0.92); g.quadraticCurveTo(W * 0.3, H * 0.83, 0, H * 0.88); g.closePath(); g.fill();
      const rocks = [[0.1, 0.9, 70], [0.3, 0.93, 46], [0.82, 0.88, 84], [0.95, 0.91, 56], [0.62, 0.95, 40]];
      for (const [x, y, s] of rocks) boulder(g, W * x, H * y, s * k, S);
      meadowFlowers(g, W, H, H * 0.88, L, R, { n: 120, cols: ['#ffe066', '#ffffff', '#ff9ec2'] });
      const [d, m, l] = treeColours(L, 60, 1);
      conifer(g, W * 0.03, H * 1.02, 330 * k, d, m, l, R);
      conifer(g, W * 0.13, H * 1.02, 220 * k, d, m, l, R);
      conifer(g, W * 0.98, H * 1.02, 280 * k, d, m, l, R);
      avi(g, W * 0.74, H * 0.9, 80 * k, L, { face: -1 });
      laia(g, W * 0.66, H * 0.91, 58 * k, L, { face: -1, hat: true });
      rovell(g, W * 0.56, H * 0.95, 40 * k, L, { face: -1 });
      birds(g, [[W * 0.44, H * 0.22, 1], [W * 0.48, H * 0.25, 0.7]], 8 * k, '#5a4060');
    },
  },
  nit: {
    sky(g, view, L, R) {
      stars(g, view.W, view.H, view.hy * 1.05, R);
      moon(g, view.W * 0.8, view.H * 0.13, view.W * 0.035);
    },
    trees: { lone: 0.6 },
    afterTerrain(g, view) {
      // a warm glow over each lit village
      for (const p of view.places || []) {
        if (p.priority < 2) continue;
        const q = view.project(p.coords[0], p.coords[1], 20);
        if (!q || q.z > 30000 || !view.visible(q, 0.2)) continue;
        const r = Math.max(10, Math.min(70, 90000 / q.z)) * view.W / 720 * (p.priority >= 3 ? 1.5 : 1);
        const gl = g.createRadialGradient(q.x, q.y, 0, q.x, q.y, r);
        gl.addColorStop(0, 'rgba(255,200,110,0.45)'); gl.addColorStop(1, 'rgba(255,200,110,0)');
        g.fillStyle = gl; circ(g, q.x, q.y, r); g.fill();
      }
    },
    fg(g, view, L, R) {
      const { W, H } = view, k = W / 720;
      // fireflies
      for (let i = 0; i < 40; i++) { const x = R() * W, y = H * (0.6 + R() * 0.38); const gl = g.createRadialGradient(x, y, 0, x, y, 6 * k); gl.addColorStop(0, 'rgba(255,240,150,0.9)'); gl.addColorStop(1, 'rgba(255,240,150,0)'); g.fillStyle = gl; circ(g, x, y, 6 * k); g.fill(); }
      // bench silhouettes with moon rim
      const S = shader(L);
      const bx = W * 0.3, by = H * 0.95;
      g.fillStyle = '#141a38'; g.fillRect(bx - 70 * k, by - 34 * k, 140 * k, 8 * k); g.fillRect(bx - 66 * k, by - 26 * k, 6 * k, 26 * k); g.fillRect(bx + 60 * k, by - 26 * k, 6 * k, 26 * k); g.fillRect(bx - 70 * k, by - 62 * k, 140 * k, 6 * k);
      avi(g, bx + 20 * k, by - 10 * k, 96 * k, L, { face: 1 });
      laia(g, bx - 18 * k, by - 22 * k, 62 * k, L, { face: 1, pack: false });
      rovell(g, bx - 70 * k, by + 2 * k, 46 * k, L, { face: 1 });
      const [d, m, l] = ['#0e1430', '#1a2450', '#2a3a70'];
      conifer(g, W * 0.92, H * 1.02, 280 * k, d, m, l, R);
      conifer(g, W * 0.8, H * 1.02, 180 * k, d, m, l, R);
    },
  },
};
