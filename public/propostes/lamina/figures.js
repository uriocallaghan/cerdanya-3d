// Painted figures for the wall chart: plants, animals, houses. Each figure is drawn in its own
// local frame with its base at (0,0), facing right, sunlight from the upper left.
// Signature: fig(g, T, R) where T = tint (aerial haze), R = seeded random.
import { blob, fillBlob, smoothPath } from './paint.js';

const PI = Math.PI;

function ell(g, x, y, rx, ry, col, rot = 0) { g.beginPath(); g.ellipse(x, y, Math.abs(rx), Math.abs(ry), rot, 0, 2 * PI); g.fillStyle = col; g.fill(); }
function poly(g, pts, col) { g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); g.fillStyle = col; g.fill(); }
function line(g, pts, col, w) { g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(); }
function curve(g, P, col, w) { g.beginPath(); smoothPath(g, P); g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.stroke(); }

// soft cast shadow on the ground
export function groundShadow(g, T, w, x = 0) { ell(g, x + w * 0.18, 0, w * 0.55, w * 0.1, T.c('#4b5a7a', 0.18)); }

// generic painterly crown: dark mass, then mid, then sunlit dabs upper-left, shade dabs lower-right
function crown(g, T, R, cx, cy, rx, ry, cols, n = 12, lod = 1) {
  const [dark, mid, light, hi] = cols;
  fillBlob(g, cx + rx * 0.08, cy + ry * 0.06, rx, ry, R, T.c(dark), 9, 0.14);
  fillBlob(g, cx - rx * 0.08, cy - ry * 0.06, rx * 0.86, ry * 0.86, R, T.c(mid), 8, 0.16);
  if (lod < 0.5) { fillBlob(g, cx - rx * 0.3, cy - ry * 0.3, rx * 0.45, ry * 0.42, R, T.c(light), 6, 0.2); return; }
  for (let i = 0; i < n; i++) {
    const a = R() * 2 * PI, r = Math.sqrt(R()) * 0.75;
    const x = cx + Math.cos(a) * rx * r, y = cy + Math.sin(a) * ry * r;
    const lit = (cx - x) / rx + (cy - y) / ry; // >0 = upper-left
    const col = lit > 0.35 ? hi : lit > -0.1 ? light : lit > -0.6 ? mid : dark;
    fillBlob(g, x, y, rx * (0.16 + R() * 0.14), ry * (0.13 + R() * 0.12), R, T.c(col), 6, 0.25);
  }
}

function trunk(g, T, x0, y0, x1, y1, w0, w1, col) {
  g.beginPath(); g.moveTo(x0 - w0 / 2, y0); g.lineTo(x1 - w1 / 2, y1); g.lineTo(x1 + w1 / 2, y1); g.lineTo(x0 + w0 / 2, y0); g.closePath(); g.fillStyle = T.c(col); g.fill();
}

// ---------------- trees (height ≈ 100 local units) ----------------
export function poplar(g, T, R, lod) {
  groundShadow(g, T, 30);
  trunk(g, T, 0, 0, 0, -40, 5, 3, '#6a5444');
  const cols = ['#5d8a35', '#86ad44', '#b4cf5c', '#d8e486'];
  crown(g, T, R, 0, -62, 13, 40, cols, 18, lod);
  if (lod >= 0.5) crown(g, T, R, 1, -88, 8, 16, cols, 6, lod);
}
export function alder(g, T, R, lod) {
  groundShadow(g, T, 40);
  trunk(g, T, 0, 0, 0, -36, 6, 3.5, '#5a4a40');
  line(g, [0, -26, -10, -40], T.c('#5a4a40'), 2);
  crown(g, T, R, 0, -56, 24, 26, ['#2f5a34', '#477a3c', '#6e9a4c', '#9cbc62'], 16, lod);
}
export function oak(g, T, R, lod) {
  groundShadow(g, T, 60);
  trunk(g, T, 0, 0, 0, -34, 10, 6, '#5e4a3a');
  line(g, [0, -30, -16, -46], T.c('#5e4a3a'), 3.5); line(g, [0, -30, 15, -50], T.c('#5e4a3a'), 3);
  const cols = ['#43662f', '#628a3b', '#8aae4c', '#b8cf6c'];
  crown(g, T, R, -18, -54, 20, 17, cols, 8, lod);
  crown(g, T, R, 18, -56, 21, 17, cols, 8, lod);
  crown(g, T, R, 0, -72, 24, 20, cols, 10, lod);
}
export function scotsPine(g, T, R, lod) {
  groundShadow(g, T, 40);
  trunk(g, T, 0, 0, 1, -50, 6, 4, '#6e5546');
  trunk(g, T, 1, -48, 2, -92, 4, 2.4, '#c4703c');
  if (lod >= 0.5) { line(g, [1.5, -70, -14, -82], T.c('#b8673a'), 1.8); line(g, [1.5, -78, 16, -90], T.c('#b8673a'), 1.6); }
  const cols = ['#2a5446', '#3f6f58', '#6b9670', '#9dbf8c'];
  crown(g, T, R, -14, -84, 15, 7, cols, 6, lod);
  crown(g, T, R, 16, -92, 14, 6.5, cols, 6, lod);
  crown(g, T, R, 1, -100, 16, 8, cols, 7, lod);
}
export function mountainPine(g, T, R, lod) {
  groundShadow(g, T, 30);
  trunk(g, T, 0, 0, 0, -20, 5, 3, '#4f4038');
  const cols = ['#173f35', '#24574a', '#3c7560', '#6f9c7c'];
  g.beginPath(); g.moveTo(0, -100); g.quadraticCurveTo(15, -70, 15, -34); g.quadraticCurveTo(0, -12, -15, -34); g.quadraticCurveTo(-15, -70, 0, -100); g.fillStyle = T.c(cols[1]); g.fill();
  if (lod < 0.5) { ell(g, -5, -55, 6, 22, T.c(cols[2])); return; }
  for (let i = 0; i < 14; i++) {
    const y = -26 - R() * 70; const w = 13 * Math.min(1, (y + 104) / 55); const x = (R() - 0.5) * 2 * w;
    const lit = -x / 14 + (R() - 0.5) * 0.4;
    fillBlob(g, x, y, 4 + R() * 3, 3 + R() * 2.5, R, T.c(lit > 0.25 ? cols[3] : lit > -0.2 ? cols[2] : cols[0]), 6, 0.25);
  }
}
export function fir(g, T, R, lod) {
  groundShadow(g, T, 34);
  trunk(g, T, 0, 0, 0, -14, 5, 3, '#4a3c36');
  const cols = ['#123b36', '#1d4f47', '#2f6a5a', '#5b8f78'];
  // tiered silhouette
  const tiers = 7; g.beginPath(); g.moveTo(0, -104);
  for (let i = 1; i <= tiers; i++) { const y = -104 + (i / tiers) * 92; const w = 3 + (i / tiers) * 17; g.lineTo(w + 3, y + 2); g.lineTo(w * 0.62, y - 4); }
  for (let i = tiers; i >= 1; i--) { const y = -104 + (i / tiers) * 92; const w = 3 + (i / tiers) * 17; g.lineTo(-w * 0.62, y - 4); g.lineTo(-w - 3, y + 2); }
  g.closePath(); g.fillStyle = T.c(cols[1]); g.fill();
  if (lod < 0.5) return;
  for (let i = 1; i <= tiers; i++) { // lit left edge of each tier, shade on the right
    const y = -104 + (i / tiers) * 92; const w = 3 + (i / tiers) * 17;
    poly(g, [-w - 3, y + 2, -w * 0.62, y - 4, -w * 0.15, y - 8, -w * 0.2, y], T.c(cols[3]));
    poly(g, [w + 3, y + 2, w * 0.62, y - 4, w * 0.25, y - 2, w * 0.4, y + 2], T.c(cols[0]));
  }
}
export function birch(g, T, R, lod) {
  groundShadow(g, T, 26);
  trunk(g, T, 0, 0, 0, -78, 4, 2, '#eeeae0');
  if (lod >= 0.5) for (let i = 0; i < 6; i++) line(g, [-1.5, -10 - i * 11, 1.5, -10 - i * 11], T.c('#3a3530'), 1);
  crown(g, T, R, 0, -66, 14, 26, ['#6a9a3a', '#8fb84a', '#b9d468', '#e0e89a'], 12, lod);
}
export function bush(g, T, R, lod, flowers = '#d6457a') {
  ell(g, 2, 0, 16, 2.5, T.c('#4b5a7a', 0.18));
  crown(g, T, R, 0, -8, 15, 9, ['#2c5238', '#3f6b45', '#5f8c55', '#8cb06e'], 7, lod);
  if (lod < 0.6 || !flowers) return;
  for (let i = 0; i < 12; i++) { const a = R() * PI, r = R(); ell(g, Math.cos(a) * 13 * r, -8 - Math.sin(a) * 9 * r, 1.8, 1.6, T.c(R() < 0.5 ? flowers : '#f08aa8')); }
}
export function bilberry(g, T, R, lod) {
  crown(g, T, R, 0, -5, 9, 5, ['#3f6a3a', '#5d8a44', '#86ab58', '#a9c472'], 5, lod);
  if (lod >= 0.6) for (let i = 0; i < 5; i++) ell(g, (R() - 0.5) * 14, -3 - R() * 5, 1.3, 1.3, T.c('#3b3f78'));
}

// ---------------- field things ----------------
export function haystack(g, T, R, lod) { // conical "paller" with a pole
  ell(g, 4, 0, 18, 3, T.c('#4b5a7a', 0.22));
  if (lod >= 0.5) line(g, [0, -44, 0, -36], T.c('#6b5040'), 2);
  g.beginPath(); g.moveTo(-15, 0); g.bezierCurveTo(-16, -22, -6, -38, 0, -38); g.bezierCurveTo(6, -38, 16, -22, 15, 0); g.closePath();
  g.fillStyle = T.c('#d8b25a'); g.fill();
  g.beginPath(); g.moveTo(2, -37); g.bezierCurveTo(10, -30, 15, -18, 15, 0); g.lineTo(5, 0); g.bezierCurveTo(8, -14, 6, -28, 2, -37); g.fillStyle = T.c('#b98e44'); g.fill();
  g.beginPath(); g.moveTo(-3, -36); g.bezierCurveTo(-9, -30, -13, -18, -13, -4); g.lineTo(-8, -4); g.bezierCurveTo(-8, -16, -6, -28, -3, -36); g.fillStyle = T.c('#f0d68a'); g.fill();
  if (lod >= 0.7) for (let i = 0; i < 9; i++) { const y = -4 - i * 3.8; const w = 13 * Math.sqrt(1 - (i * 3.8) / 40); line(g, [-w, y, -w + 4, y - 1], T.c('#a07a36'), 0.6); }
}
export function sheaf(g, T, R, lod) { // wheat sheaf (garba)
  for (let i = -3; i <= 3; i++) line(g, [i * 1.2, 0, i * 2.4, -22], T.c(i < 0 ? '#e8cc76' : '#c9a24e'), 1.8);
  ell(g, 0, -12, 4, 1.6, T.c('#9b7a3a'));
  for (let i = -3; i <= 3; i++) ell(g, i * 2.6, -24, 1.5, 3.4, T.c('#e2bf62'), i * 0.12);
}
export function wheatPatch(g, T, R, w, lod) { // a strip of standing wheat, w wide, base at 0
  g.beginPath(); g.moveTo(-w / 2, 0);
  for (let x = -w / 2; x <= w / 2; x += 3) g.lineTo(x, -9 - R() * 2.5);
  g.lineTo(w / 2, 0); g.closePath(); g.fillStyle = T.c('#dcb95e'); g.fill();
  if (lod < 0.6) return;
  for (let x = -w / 2 + 1; x < w / 2; x += 1.6) { const h = 9 + R() * 3; line(g, [x, 0, x + 0.6, -h], T.c(R() < 0.5 ? '#c79f48' : '#efd486'), 0.5); ell(g, x + 0.7, -h - 1.2, 0.7, 1.8, T.c('#e8c66c')); }
  if (lod >= 0.8) for (let i = 0; i < w / 12; i++) ell(g, (R() - 0.5) * w, -5 - R() * 5, 1.5, 1.4, T.c('#d63a2a'));
}
export function flowers(g, T, R, w, kinds, lod) { // scattered small flowers in grass
  if (lod < 0.7) return;
  const n = Math.round(w / 3);
  for (let i = 0; i < n; i++) {
    const x = (R() - 0.5) * w, k = kinds[(R() * kinds.length) | 0];
    const h = 2 + R() * 4;
    line(g, [x, 0, x, -h], T.c('#4f7d3a'), 0.5);
    ell(g, x, -h, 1.2, 1.1, T.c(k));
  }
}
export function grassTufts(g, T, R, w, col, lod) {
  if (lod < 0.6) return;
  const n = Math.round(w / 2.2);
  g.beginPath();
  for (let i = 0; i < n; i++) { const x = (R() - 0.5) * w; const h = 2 + R() * 3.5; g.moveTo(x - 1, 0); g.lineTo(x + (R() - 0.5) * 2, -h); g.lineTo(x + 1, 0); }
  g.fillStyle = T.c(col); g.fill();
}
export function gentian(g, T, R) {
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 6, h = 7 + R() * 3;
    line(g, [x, 0, x, -h + 3], T.c('#3f7a3a'), 1.2);
    g.beginPath(); g.moveTo(x - 2, -h + 3); g.lineTo(x - 3.5, -h - 4); g.lineTo(x - 1, -h - 3); g.lineTo(x, -h - 5); g.lineTo(x + 1, -h - 3); g.lineTo(x + 3.5, -h - 4); g.lineTo(x + 2, -h + 3); g.closePath();
    g.fillStyle = T.c('#2b4fb8'); g.fill();
    poly(g, [x - 1.2, -h + 2, x - 2.5, -h - 3, x - 0.2, -h - 2], T.c('#5b7fe0'));
    ell(g, x - 3, -0.5, 2.8, 1, T.c('#4f8a44')); ell(g, x + 3, -0.5, 2.8, 1, T.c('#4f8a44'));
  }
}
export function edelweiss(g, T, R) {
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 7, h = 6 + R() * 4;
    line(g, [x, 0, x, -h], T.c('#8fa48a'), 1);
    for (let k = 0; k < 7; k++) { const a = (k / 7) * 2 * PI + i; ell(g, x + Math.cos(a) * 2.6, -h + Math.sin(a) * 2.6, 2.4, 1.1, T.c('#f2f1e8'), a); }
    ell(g, x, -h, 1.4, 1.4, T.c('#d8cf8a'));
  }
}
export function narcissus(g, T, R) {
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 6, h = 9 + R() * 3;
    line(g, [x, 0, x + 0.5, -h], T.c('#4f8a44'), 0.9);
    for (let k = 0; k < 6; k++) { const a = (k / 6) * 2 * PI; ell(g, x + Math.cos(a) * 2.2, -h + Math.sin(a) * 2.2, 2, 1.2, T.c('#fbfaf2'), a); }
    ell(g, x, -h, 1.1, 1.1, T.c('#e9b23a')); ell(g, x, -h, 0.5, 0.5, T.c('#c8402a'));
  }
}
export function poppy(g, T, R) {
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 6, h = 8 + R() * 4;
    curve(g, [[x, 0], [x + 1, -h / 2], [x, -h]], T.c('#5a8a44'), 0.8);
    ell(g, x - 1.4, -h, 2.4, 2, T.c('#d8322a')); ell(g, x + 1.4, -h - 0.3, 2.4, 2, T.c('#e8463a'));
    ell(g, x, -h, 0.8, 0.8, T.c('#2a2020'));
  }
}

// ---------------- rocks & snow ----------------
export function rock(g, T, R, w, h, lod) {
  ell(g, w * 0.15, 0, w * 0.6, 2, T.c('#4b5a7a', 0.2));
  g.beginPath(); g.moveTo(-w / 2, 0); g.lineTo(-w * 0.42, -h * 0.6); g.lineTo(-w * 0.15, -h); g.lineTo(w * 0.2, -h * 0.9); g.lineTo(w * 0.48, -h * 0.4); g.lineTo(w / 2, 0); g.closePath();
  g.fillStyle = T.c('#a69aa0'); g.fill();
  poly(g, [-w * 0.42, -h * 0.6, -w * 0.15, -h, w * 0.02, -h * 0.55, -w * 0.25, -h * 0.25], T.c('#cfc6c0'));
  poly(g, [w * 0.2, -h * 0.9, w * 0.48, -h * 0.4, w / 2, 0, w * 0.12, 0, w * 0.08, -h * 0.5], T.c('#7f7588'));
}

// ---------------- animals ----------------
export function cow(g, T, R, lod, v = 0) {
  const body = v ? '#b07a4c' : '#93623f', belly = v ? '#e0c09a' : '#c99d72', dark = '#4a3226';
  ell(g, 2, 0, 20, 2.6, T.c('#4b5a7a', 0.2));
  // far legs
  line(g, [-11, -9, -12, 0], T.c(dark), 3); line(g, [9, -9, 10, 0], T.c(dark), 3);
  // tail
  curve(g, [[-17, -22], [-20, -14], [-19, -6]], T.c(body), 1.4); ell(g, -19, -5, 1.5, 2.4, T.c(dark));
  // body
  g.beginPath(); g.moveTo(-17, -22); g.bezierCurveTo(-17, -27, 12, -28, 15, -24); g.bezierCurveTo(17, -16, 15, -10, 10, -9); g.bezierCurveTo(0, -7, -12, -7, -16, -10); g.bezierCurveTo(-19, -14, -18, -19, -17, -22); g.fillStyle = T.c(body); g.fill();
  ell(g, -1, -11, 12, 3.2, T.c(belly));
  ell(g, -4, -23, 10, 2.4, T.c('#c08a5c'));
  // near legs
  line(g, [-8, -10, -8, 0], T.c(body), 3.6); line(g, [12, -10, 13, 0], T.c(body), 3.6);
  line(g, [-8, -1.5, -8, 0], T.c(dark), 3.6); line(g, [13, -1.5, 13, 0], T.c(dark), 3.6);
  // head
  g.beginPath(); g.moveTo(14, -26); g.bezierCurveTo(19, -29, 24, -26, 25, -20); g.bezierCurveTo(26, -16, 22, -15, 20, -17); g.bezierCurveTo(17, -19, 14, -21, 14, -26); g.fillStyle = T.c(body); g.fill();
  ell(g, 23.6, -17.6, 2.8, 2.2, T.c('#e8d3b8'));
  if (lod >= 0.6) {
    curve(g, [[17, -27], [16, -31], [18, -33]], T.c('#efe6d0'), 1.3); curve(g, [[20, -27.5], [21, -31], [23, -32]], T.c('#efe6d0'), 1.3);
    ell(g, 15, -25, 3, 1.4, T.c(dark), -0.4);
    ell(g, 20.5, -23.5, 0.8, 0.8, T.c('#1d1612'));
    // bell
    line(g, [13, -22, 15, -17], T.c('#7a3a28'), 1.2);
    g.beginPath(); g.moveTo(14, -17); g.lineTo(16.6, -17); g.lineTo(17.4, -12.6); g.lineTo(13.2, -12.6); g.closePath(); g.fillStyle = T.c('#d6ae3e'); g.fill();
  }
}
export function horse(g, T, R, lod, v = 0) {
  const body = v ? '#3a2a22' : '#6a4330', dark = '#1f1714';
  ell(g, 2, 0, 20, 2.6, T.c('#4b5a7a', 0.2));
  line(g, [-11, -15, -12, 0], T.c(dark), 2.6); line(g, [10, -15, 12, 0], T.c(dark), 2.6);
  curve(g, [[-16, -27], [-21, -20], [-19, -11]], T.c(dark), 3.4);
  g.beginPath(); g.moveTo(-16, -28); g.bezierCurveTo(-14, -32, 8, -32, 12, -28); g.bezierCurveTo(15, -22, 13, -16, 9, -15); g.bezierCurveTo(0, -13, -10, -13, -14, -16); g.bezierCurveTo(-18, -20, -18, -25, -16, -28); g.fillStyle = T.c(body); g.fill();
  ell(g, -3, -29, 9, 1.8, T.c(v ? '#5a463a' : '#8c5c40'));
  line(g, [-8, -16, -8, 0], T.c(body), 3); line(g, [8, -16, 9, 0], T.c(body), 3);
  line(g, [-8, -2, -8, 0], T.c(dark), 3); line(g, [9, -2, 9, 0], T.c(dark), 3);
  // neck & head
  g.beginPath(); g.moveTo(9, -28); g.bezierCurveTo(13, -36, 16, -40, 19, -42); g.lineTo(26, -33); g.bezierCurveTo(25, -31, 22, -32, 20, -34); g.bezierCurveTo(18, -30, 15, -25, 12, -22); g.closePath(); g.fillStyle = T.c(body); g.fill();
  curve(g, [[9, -30], [13, -38], [18, -43]], T.c(dark), 2.6);
  if (lod >= 0.6) { ell(g, 20.5, -38, 0.7, 0.7, T.c('#120c0a')); poly(g, [18, -43, 19.5, -46, 20.5, -42.5], T.c(body)); ell(g, 24.6, -33.6, 1.4, 1.2, T.c(dark)); }
}
export function sheep(g, T, R, lod) {
  ell(g, 1, 0, 9, 1.5, T.c('#4b5a7a', 0.18));
  line(g, [-5, -5, -5, 0], T.c('#3a3030'), 1.3); line(g, [4, -5, 4.5, 0], T.c('#3a3030'), 1.3);
  ell(g, 0, -8, 8, 5, T.c('#d9d0bf'));
  if (lod >= 0.6) { for (let i = 0; i < 7; i++) ell(g, -6 + i * 2, -10.5 + (i % 2), 2.6, 2.4, T.c('#f6f1e4')); ell(g, -2, -7, 5, 2.4, T.c('#ece5d4')); }
  else ell(g, -1, -9, 6, 3.4, T.c('#f2ecdf'));
  ell(g, 8.6, -9.6, 2.4, 1.8, T.c('#3a3030'), 0.4);
  if (lod >= 0.6) ell(g, 7.4, -11, 1.4, 0.8, T.c('#3a3030'), -0.6);
}
export function shepherd(g, T, R, lod) {
  ell(g, 2, 0, 8, 1.5, T.c('#4b5a7a', 0.2));
  line(g, [-1.5, -12, -2, 0], T.c('#4a3a30'), 2.2); line(g, [1.5, -12, 2, 0], T.c('#4a3a30'), 2.2);
  // cape
  g.beginPath(); g.moveTo(0, -27); g.bezierCurveTo(-5, -26, -7, -16, -7, -10); g.lineTo(6, -10); g.bezierCurveTo(6, -16, 5, -25, 0, -27); g.fillStyle = T.c('#7c5a3c'); g.fill();
  poly(g, [-7, -10, -4, -24, -1, -26, -3, -10], T.c('#9a7652'));
  ell(g, 0.5, -29, 2.6, 2.8, T.c('#e2b48c'));
  ell(g, 1.6, -27.6, 1.8, 1.4, T.c('#8a7a6a'));
  ell(g, 0.5, -31.5, 5, 1.1, T.c('#3a2c26')); ell(g, 0.5, -32.5, 2.8, 1.8, T.c('#3a2c26'));
  // crook
  line(g, [7, 0, 6, -34], T.c('#6a4a2e'), 1.1); curve(g, [[6, -34], [6.5, -37], [9, -36.5], [9, -34.5]], T.c('#6a4a2e'), 1.1);
  line(g, [3, -21, 6.4, -20], T.c('#e2b48c'), 1.6);
}
export function dog(g, T, R, lod) {
  ell(g, 0, 0, 7, 1.2, T.c('#4b5a7a', 0.18));
  line(g, [-4, -4, -4.5, 0], T.c('#222'), 1.2); line(g, [3, -4, 3.5, 0], T.c('#222'), 1.2);
  curve(g, [[-6, -6], [-9, -8], [-10, -5]], T.c('#2a2626'), 1.6);
  ell(g, -0.5, -6, 6, 2.8, T.c('#2a2626'));
  ell(g, 1.5, -4.6, 3, 1.4, T.c('#f2ece0'));
  ell(g, 5.6, -8.4, 2.4, 2, T.c('#2a2626'));
  ell(g, 7.6, -7.6, 1.3, 0.9, T.c('#f2ece0'));
  poly(g, [4.6, -9.6, 5.2, -12, 6.4, -9.8], T.c('#2a2626'));
}
export function heron(g, T, R, lod) {
  line(g, [-1, -14, -1.5, 0], T.c('#c9a26a'), 0.9); line(g, [1, -14, 0.5, -7, 2.4, -6], T.c('#c9a26a'), 0.9);
  g.beginPath(); g.moveTo(-8, -15); g.bezierCurveTo(-6, -22, 4, -24, 5, -19); g.bezierCurveTo(5, -15, -2, -13, -8, -15); g.fillStyle = T.c('#9aa3b0'); g.fill();
  poly(g, [-8, -15, -12, -12, -4, -15.4], T.c('#7a8494'));
  ell(g, -1, -20.5, 5, 1.6, T.c('#5a6272'), -0.2);
  curve(g, [[3, -20], [6, -24], [3, -29], [5, -33]], T.c('#d8dce2'), 2.2);
  ell(g, 6, -33.6, 2.2, 1.6, T.c('#eef0f2'));
  line(g, [7.6, -33.8, 13, -33], T.c('#d9a83c'), 1.1);
  if (lod >= 0.6) { line(g, [5, -34.6, 0.5, -34.4], T.c('#2a2a32'), 0.7); ell(g, 6.8, -34, 0.45, 0.45, T.c('#222')); }
}
export function stork(g, T, R, lod) {
  line(g, [-1, -14, -1.5, 0], T.c('#d8463a'), 1); line(g, [1.6, -14, 2, 0], T.c('#d8463a'), 1);
  g.beginPath(); g.moveTo(-9, -16); g.bezierCurveTo(-7, -24, 5, -25, 6, -19); g.bezierCurveTo(5, -14, -3, -13, -9, -16); g.fillStyle = T.c('#f7f5ee'); g.fill();
  g.beginPath(); g.moveTo(-10, -16); g.bezierCurveTo(-6, -19, 1, -18, 4, -16.5); g.bezierCurveTo(0, -15, -6, -14.5, -10, -16); g.fillStyle = T.c('#26232a'); g.fill();
  curve(g, [[4, -21], [6, -26], [5, -30]], T.c('#f7f5ee'), 2.6);
  ell(g, 5.8, -31, 2, 1.7, T.c('#f7f5ee'));
  line(g, [7.4, -31, 13, -29], T.c('#d8463a'), 1.3);
  if (lod >= 0.6) ell(g, 6.3, -31.4, 0.45, 0.45, T.c('#222'));
}
export function squirrel(g, T, R, lod) {
  const c = '#b0532a', l = '#e2a070';
  g.beginPath(); g.moveTo(-3, -2); g.bezierCurveTo(-10, -2, -12, -12, -7, -15); g.bezierCurveTo(-3, -17, -2, -12, -5, -10); g.bezierCurveTo(-7, -8, -5, -4, -3, -2); g.fillStyle = T.c(c); g.fill();
  ell(g, 0, -4.6, 3, 4.2, T.c(c), 0.2);
  ell(g, 1, -3.6, 1.5, 2.6, T.c(l), 0.2);
  ell(g, 2, -9, 2.4, 2.1, T.c(c));
  poly(g, [1, -10.6, 1.4, -13.4, 2.6, -10.8], T.c(c));
  if (lod >= 0.6) { ell(g, 2.8, -9.4, 0.5, 0.5, T.c('#111')); ell(g, 2.4, -5.6, 1.6, 0.9, T.c('#7a4a2a')); }
}
export function roeDeer(g, T, R, lod) {
  const c = '#a96a3e', d = '#5a3a26';
  ell(g, 2, 0, 15, 2, T.c('#4b5a7a', 0.18));
  line(g, [-8, -12, -9, 0], T.c(d), 1.6); line(g, [7, -12, 8, 0], T.c(d), 1.6);
  g.beginPath(); g.moveTo(-11, -20); g.bezierCurveTo(-10, -24, 6, -24, 9, -21); g.bezierCurveTo(11, -16, 9, -12, 6, -12); g.bezierCurveTo(0, -11, -7, -11, -10, -13); g.bezierCurveTo(-12, -15, -12, -18, -11, -20); g.fillStyle = T.c(c); g.fill();
  ell(g, -11, -18, 2.6, 3.4, T.c('#f4ece0'));
  line(g, [-6, -13, -6, 0], T.c(c), 2); line(g, [5, -13, 6, 0], T.c(c), 2);
  g.beginPath(); g.moveTo(6, -21); g.bezierCurveTo(9, -27, 11, -31, 13, -32); g.lineTo(16, -29); g.bezierCurveTo(14, -27, 12, -22, 9, -18); g.closePath(); g.fillStyle = T.c(c); g.fill();
  g.beginPath(); g.moveTo(11.5, -33); g.bezierCurveTo(15, -35, 19, -32, 20, -29); g.bezierCurveTo(18, -27.5, 15, -28.5, 13, -29); g.closePath(); g.fillStyle = T.c(c); g.fill();
  if (lod >= 0.6) {
    ell(g, 19.6, -29.2, 1, 0.9, T.c('#1a1410')); ell(g, 15.4, -31.4, 0.6, 0.6, T.c('#1a1410'));
    ell(g, 11.6, -34.8, 1, 2.4, T.c(c), -0.5);
    line(g, [13, -33.5, 12.5, -39, 11, -41], T.c('#6a4a30'), 0.9); line(g, [12.6, -37.5, 14.5, -39.5], T.c('#6a4a30'), 0.8);
  }
}
export function capercaillie(g, T, R, lod) {
  const b = '#33363e';
  ell(g, 0, 0, 12, 1.8, T.c('#4b5a7a', 0.2));
  // fan tail
  g.beginPath(); g.moveTo(-4, -10);
  for (let i = 0; i <= 8; i++) { const a = PI * 0.95 + (i / 8) * PI * 0.62; g.lineTo(-5 + Math.cos(a) * 14, -11 + Math.sin(a) * 14); }
  g.closePath(); g.fillStyle = T.c('#2a2c33'); g.fill();
  if (lod >= 0.6) for (let i = 0; i <= 8; i++) { const a = PI * 0.95 + (i / 8) * PI * 0.62; ell(g, -5 + Math.cos(a) * 12, -11 + Math.sin(a) * 12, 0.8, 0.8, T.c('#efeae0')); }
  line(g, [-1, -5, -1, 0], T.c('#6a6458'), 1.2); line(g, [2, -5, 2.4, 0], T.c('#6a6458'), 1.2);
  g.beginPath(); g.moveTo(-7, -9); g.bezierCurveTo(-6, -16, 4, -17, 7, -13); g.bezierCurveTo(8, -8, 4, -5, -1, -5); g.bezierCurveTo(-5, -5, -7, -7, -7, -9); g.fillStyle = T.c(b); g.fill();
  ell(g, 3, -10, 4, 3.4, T.c('#1f4a3e'));
  ell(g, -2, -12, 5, 2.2, T.c('#6a5440'), -0.2);
  curve(g, [[5, -14], [7, -19], [8.5, -21]], T.c(b), 3.6);
  ell(g, 9, -21.4, 2.6, 2.2, T.c(b));
  poly(g, [11, -22, 13.2, -20.6, 11, -20], T.c('#e4dcc4'));
  if (lod >= 0.6) { ell(g, 9.4, -22.6, 1.4, 0.8, T.c('#d8352a')); ell(g, 9.4, -19.4, 1.4, 1.2, T.c('#22242a')); }
}
export function marmot(g, T, R, lod, pose = 0) {
  const c = '#9a7650', l = '#cbaa80', d = '#5a4532';
  ell(g, 0, 0, 6, 1.2, T.c('#4b5a7a', 0.2));
  if (pose === 0) { // standing on hind legs
    ell(g, 0, -6, 4.2, 6.4, T.c(c));
    ell(g, 1.2, -5, 2.4, 4.4, T.c(l));
    ell(g, 0.6, -13.6, 3, 2.7, T.c(c));
    ell(g, 0.4, -15, 2.6, 1.3, T.c(d));
    ell(g, 2.6, -12.8, 1.4, 1.1, T.c('#e8d6b8'));
    line(g, [2, -9, 3.8, -8.4], T.c(d), 1.3);
    curve(g, [[-3.6, -2], [-6, -1], [-7.5, -2.5]], T.c(d), 1.6);
    if (lod >= 0.6) ell(g, 2.2, -14.2, 0.45, 0.45, T.c('#111'));
  } else { // on all fours
    ell(g, 0, -4, 7, 3.6, T.c(c));
    ell(g, -1, -2.4, 5, 1.6, T.c(l));
    ell(g, 6.6, -5.4, 2.8, 2.4, T.c(c)); ell(g, 6.6, -6.8, 2.2, 1, T.c(d));
    line(g, [-4, -2, -4, 0], T.c(d), 1.6); line(g, [4, -2, 4.4, 0], T.c(d), 1.6);
    curve(g, [[-6.6, -4], [-9, -3], [-10, -5]], T.c(d), 1.6);
    if (lod >= 0.6) ell(g, 7.6, -5.8, 0.45, 0.45, T.c('#111'));
  }
}
export function chamois(g, T, R, lod) {
  const c = '#b48850', d = '#3a2a22';
  ell(g, 2, 0, 12, 1.8, T.c('#4b5a7a', 0.2));
  line(g, [-7, -11, -8, 0], T.c(d), 1.5); line(g, [6, -11, 7, 0], T.c(d), 1.5);
  g.beginPath(); g.moveTo(-10, -18); g.bezierCurveTo(-9, -22, 5, -22, 8, -19); g.bezierCurveTo(10, -14, 8, -11, 5, -11); g.bezierCurveTo(0, -10, -6, -10, -9, -12); g.bezierCurveTo(-11, -14, -11, -16, -10, -18); g.fillStyle = T.c(c); g.fill();
  g.beginPath(); g.moveTo(-9, -13); g.bezierCurveTo(-4, -15, 3, -15, 8, -13); g.lineTo(6, -11); g.bezierCurveTo(0, -10, -5, -10, -9, -12); g.fillStyle = T.c('#6a4a34'); g.fill();
  line(g, [-5, -12, -5.5, 0], T.c(d), 1.9); line(g, [4, -12, 5, 0], T.c(d), 1.9);
  g.beginPath(); g.moveTo(5, -19); g.bezierCurveTo(8, -24, 9, -27, 11, -28); g.lineTo(14, -26); g.bezierCurveTo(12, -23, 10, -19, 8, -16); g.closePath(); g.fillStyle = T.c(c); g.fill();
  g.beginPath(); g.moveTo(10, -29); g.bezierCurveTo(13, -31, 17, -28, 17.6, -25.6); g.bezierCurveTo(16, -24.4, 13, -25, 11.4, -25.6); g.closePath(); g.fillStyle = T.c('#efe2c6'); g.fill();
  line(g, [11.5, -28, 16.6, -25.6], T.c(d), 1.2);
  curve(g, [[11.6, -29.4], [11.6, -33], [10.2, -34], [9.4, -32.8]], T.c('#1a1414'), 1.1);
  if (lod >= 0.6) ell(g, 13.6, -27.2, 0.5, 0.5, T.c('#fff'));
}
export function vulture(g, T, R, lod) { // gliding, seen from below-side; wingspan ~100
  const w = '#3c393e', u = '#e6ad6c';
  g.beginPath(); g.moveTo(-6, 0); g.bezierCurveTo(-20, -6, -40, -6, -52, -2); g.lineTo(-46, 1); g.lineTo(-50, 3); g.lineTo(-44, 4); g.lineTo(-46, 6); g.bezierCurveTo(-30, 6, -16, 6, -4, 5); g.closePath(); g.fillStyle = T.c(w); g.fill();
  g.beginPath(); g.moveTo(6, 0); g.bezierCurveTo(20, -6, 40, -8, 52, -5); g.lineTo(46, -1); g.lineTo(50, 1); g.lineTo(44, 2.5); g.lineTo(46, 5); g.bezierCurveTo(30, 6, 16, 6, 4, 5); g.closePath(); g.fillStyle = T.c(w); g.fill();
  if (lod >= 0.6) { line(g, [-40, 1, -8, 2], T.c('#5a565c'), 1); line(g, [40, -1, 8, 2], T.c('#5a565c'), 1); }
  poly(g, [-4, 4, 4, 4, 7, 22, 0, 26, -7, 22], T.c('#4a464c'));
  ell(g, 0, 3, 6, 7, T.c(u));
  ell(g, 0, -6, 3.4, 3.6, T.c('#efc89a'));
  if (lod >= 0.6) { ell(g, 0, -4.4, 2.6, 1, T.c('#2a2226')); ell(g, 0, -2, 1, 1.4, T.c('#3a3236')); }
}
export function eagle(g, T, R, lod) { // soaring, side-ish; wingspan ~90
  const c = '#4e3a2c';
  for (const s of [-1, 1]) {
    g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(s * 14, -8, s * 30, -9, s * 38, -6);
    for (let i = 0; i < 5; i++) { g.lineTo(s * (45 - i * 1.6), -6 + i * 2.6); g.lineTo(s * (39 - i * 1.6), -4 + i * 2.6); }
    g.bezierCurveTo(s * 26, 8, s * 12, 7, 0, 5); g.closePath(); g.fillStyle = T.c(c); g.fill();
  }
  poly(g, [-4, 4, 4, 4, 6, 15, -6, 15], T.c('#3e2e24'));
  ell(g, 0, 1.5, 4.5, 6, T.c('#5e4634'));
  ell(g, 0, -5.4, 3, 3.2, T.c('#c39a52'));
  poly(g, [-1, -3, 1, -3, 0, -0.5], T.c('#e8c04a'));
}
export function chough(g, T, R) {
  g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(-5, -4, -11, -2); g.quadraticCurveTo(-6, -1, 0, 1.5); g.quadraticCurveTo(6, -1, 11, -3); g.quadraticCurveTo(5, -4, 0, 0); g.fillStyle = T.c('#1c1a20'); g.fill();
  poly(g, [0, 0.5, 1.6, 2, 0, 1.6], T.c('#e8c23a'));
}
export function butterfly(g, T, R) {
  for (const s of [-1, 1]) { ell(g, s * 3.2, -1.8, 3.4, 2.6, T.c('#f6f4ec'), s * 0.5); ell(g, s * 2.4, 1.6, 2.2, 1.8, T.c('#efeee6'), -s * 0.4); ell(g, s * 2.6, 1.6, 0.9, 0.9, T.c('#d8342a')); ell(g, s * 3.6, -2.4, 0.6, 0.6, T.c('#222')); }
  line(g, [0, -2.6, 0, 2.8], T.c('#222'), 0.8);
}
export function trout(g, T, R) {
  g.beginPath(); g.moveTo(-10, 0); g.bezierCurveTo(-6, -4, 6, -4, 10, 0); g.bezierCurveTo(6, 3.4, -6, 3.4, -10, 0); g.fillStyle = T.c('#8a8a5a'); g.fill();
  poly(g, [-9, 0, -14, -3.4, -13, 0, -14, 3.4], T.c('#7a7a50'));
  ell(g, 0, 1.4, 7, 1.2, T.c('#e8dcc0'));
  for (let i = 0; i < 6; i++) ell(g, -5 + i * 2.2, -1.2 + (i % 2) * 1.2, 0.6, 0.6, T.c(i % 2 ? '#c8402a' : '#2a2a20'));
  ell(g, 7.4, -0.6, 0.6, 0.6, T.c('#111'));
}
export function fox(g, T, R, lod) {
  const c = '#c8692e';
  ell(g, 0, 0, 12, 1.6, T.c('#4b5a7a', 0.18));
  line(g, [-6, -6, -6.5, 0], T.c('#2a2020'), 1.4); line(g, [5, -6, 5.5, 0], T.c('#2a2020'), 1.4);
  g.beginPath(); g.moveTo(-8, -9); g.bezierCurveTo(-14, -10, -20, -6, -21, -2); g.bezierCurveTo(-17, -4, -12, -5, -8, -6); g.fillStyle = T.c(c); g.fill();
  ell(g, -20, -2.4, 2, 1.4, T.c('#f2ece0'));
  ell(g, 0, -8.6, 8.4, 3.4, T.c(c));
  ell(g, 1, -6.8, 5, 1.4, T.c('#f0dcc0'));
  g.beginPath(); g.moveTo(7, -11); g.lineTo(13.6, -8.6); g.lineTo(7, -6.6); g.closePath(); g.fillStyle = T.c(c); g.fill();
  poly(g, [7.4, -11, 8.4, -14.4, 9.6, -10.6], T.c('#7a3a1e'));
  ell(g, 13.4, -8.6, 0.7, 0.7, T.c('#111'));
}

// ---------------- buildings ----------------
export function house(g, T, R, w = 14, h = 10, roof = '#b5523b', wall = '#ecdcbc', lod = 1) {
  const rh = w * 0.42;
  poly(g, [-w / 2, 0, -w / 2, -h, w / 2, -h, w / 2, 0], T.c(wall));
  poly(g, [w / 2 - w * 0.28, 0, w / 2 - w * 0.28, -h, w / 2, -h, w / 2, 0], T.c('#c9b493'));
  poly(g, [-w / 2 - 1.5, -h + 0.5, 0, -h - rh, w / 2 + 1.5, -h + 0.5], T.c(roof));
  poly(g, [0, -h - rh, w / 2 + 1.5, -h + 0.5, w * 0.12, -h + 0.5], T.c(roof === '#5c5f6e' ? '#454857' : '#9a4232'));
  if (lod >= 0.6) {
    const win = T.c('#5a4a44');
    g.fillStyle = win; g.fillRect(-w * 0.32, -h * 0.66, w * 0.14, h * 0.24); g.fillRect(-w * 0.02, -h * 0.66, w * 0.14, h * 0.24);
    g.fillRect(-w * 0.18, -h * 0.34, w * 0.16, h * 0.34);
    poly(g, [w * 0.2, -h - rh * 0.5, w * 0.2, -h - rh * 0.95, w * 0.3, -h - rh * 0.95, w * 0.3, -h - rh * 0.3], T.c('#9a8a78'));
  }
}
export function church(g, T, R, s = 1, lod = 1) {
  g.save(); g.scale(s, s);
  house(g, T, R, 22, 12, '#5c5f6e', '#e6d6b4', lod);
  // apse
  g.beginPath(); g.arc(-11, -6, 6, PI / 2, PI * 1.5); g.closePath(); g.fillStyle = T.c('#ddcca8'); g.fill();
  // tower
  poly(g, [6, 0, 6, -34, 16, -34, 16, 0], T.c('#e9dcbc'));
  poly(g, [12.5, 0, 12.5, -34, 16, -34, 16, 0], T.c('#c8b490'));
  poly(g, [5, -34, 11, -44, 17, -34], T.c('#5c5f6e'));
  if (lod >= 0.6) { g.fillStyle = T.c('#4a3c38'); g.fillRect(8, -30, 2.2, 4); g.fillRect(11.4, -30, 2.2, 4); g.fillRect(9.5, -22, 2.4, 3.6); line(g, [11, -44, 11, -48], T.c('#3a3030'), 0.7); line(g, [9.6, -46.8, 12.4, -46.8], T.c('#3a3030'), 0.7); }
  g.restore();
}
export function bigTower(g, T, R, s = 1, lod = 1) { // Puigcerdà's tall bell tower
  g.save(); g.scale(s, s);
  poly(g, [-6, 0, -6, -58, 6, -58, 6, 0], T.c('#e8d8b4'));
  poly(g, [2, 0, 2, -58, 6, -58, 6, 0], T.c('#c4ae88'));
  poly(g, [-7, -58, -7, -61, 7, -61, 7, -58], T.c('#d2bf9a'));
  poly(g, [-5.6, -61, -5.6, -70, 5.6, -70, 5.6, -61], T.c('#e8d8b4'));
  poly(g, [-7, -70, 0, -78, 7, -70], T.c('#7a6a60'));
  if (lod >= 0.6) { g.fillStyle = T.c('#3e322e'); g.fillRect(-3.6, -68, 2.4, 5); g.fillRect(1.2, -68, 2.4, 5); g.fillRect(-3, -52, 2, 4); g.fillRect(1, -52, 2, 4); g.fillRect(-1, -36, 2, 4); }
  g.restore();
}
export function village(g, T, R, n, lod, opts = {}) {
  // a small cluster of houses around a church; drawn back to front
  const items = [];
  for (let i = 0; i < n; i++) items.push({ x: (R() - 0.5) * n * 9, y: -R() * 4, w: 11 + R() * 6, h: 7 + R() * 5, roof: R() < 0.62 ? '#b5523b' : '#5c5f6e' });
  items.sort((a, b) => a.y - b.y);
  const cx = opts.churchX ?? (R() - 0.5) * n * 4;
  let churchDone = false;
  for (const it of items) {
    if (!churchDone && it.y > -2) { g.save(); g.translate(cx, -2.5); if (opts.tower) bigTower(g, T, R, 1, lod); else church(g, T, R, 0.95, lod); g.restore(); churchDone = true; }
    g.save(); g.translate(it.x, it.y); house(g, T, R, it.w, it.h, it.roof, R() < 0.5 ? '#ecdcbc' : '#e2cfa6', lod); g.restore();
  }
  if (!churchDone) { g.save(); g.translate(cx, -2.5); if (opts.tower) bigTower(g, T, R, 1, lod); else church(g, T, R, 0.95, lod); g.restore(); }
}

// for the legend vignettes and the hit lookup
export const FIG = { poplar, alder, oak, scotsPine, mountainPine, fir, birch, bush, bilberry, haystack, sheaf, gentian, edelweiss, narcissus, poppy, cow, horse, sheep, shepherd, dog, heron, stork, squirrel, roeDeer, capercaillie, marmot, chamois, vulture, eagle, chough, butterfly, trout, fox, rock };
export { ell, poly, line, curve };
