// The small pop-ups: villages, trees, haystacks, animals, clouds and the sun. One painted atlas,
// one merged mesh per page, every piece hinged on its own fold line.
import * as THREE from './vendor/three.module.min.js';
import { clamp, lerp, rng, hash2, canvas, rgb, pageY, grain } from './util.js';
import { cumulusPuffs, drawCumulus } from './clouds.js';

const S = 340; // atlas pixels per world unit
const M = 7;   // margin for the white cut edge

// ---------- painters (origin: bottom centre of the box, y up is negative) ----------
const ROOFS = [[201, 87, 61], [186, 73, 48], [216, 106, 74], [172, 66, 52], [124, 118, 150]];
const WALLS = [[250, 241, 216], [243, 230, 200], [252, 246, 228], [236, 220, 190]];
function house(q, x, yb, w, h, R, o = {}) {
  const wall = o.wall ?? WALLS[(R() * WALLS.length) | 0], roof = o.roof ?? ROOFS[(R() * 4) | 0], gable = o.gable ?? R() < 0.5;
  const wh = h * (gable ? 0.58 : 0.56), ov = w * 0.09;
  q.fillStyle = rgb(wall); q.fillRect(x - w / 2, yb - wh, w, wh);
  q.fillStyle = 'rgba(150,140,200,0.42)'; q.fillRect(x + w * 0.18, yb - wh, w * 0.32, wh); // shaded side
  q.fillStyle = rgb(roof);
  if (gable) { q.beginPath(); q.moveTo(x - w / 2 - ov, yb - wh + 1); q.lineTo(x, yb - h); q.lineTo(x + w / 2 + ov, yb - wh + 1); q.closePath(); q.fill(); q.fillStyle = 'rgba(90,50,80,0.28)'; q.beginPath(); q.moveTo(x, yb - h); q.lineTo(x + w / 2 + ov, yb - wh + 1); q.lineTo(x + w * 0.1, yb - wh + 1); q.closePath(); q.fill(); }
  else { q.beginPath(); q.moveTo(x - w / 2 - ov, yb - wh + 1); q.lineTo(x - w / 2 + w * 0.12, yb - h); q.lineTo(x + w / 2 - w * 0.12, yb - h); q.lineTo(x + w / 2 + ov, yb - wh + 1); q.closePath(); q.fill(); q.strokeStyle = 'rgba(110,40,30,0.35)'; q.lineWidth = 1; q.beginPath(); for (let k = 1; k < 3; k++) { const yy = lerp(yb - h, yb - wh, k / 3); q.moveTo(x - w / 2, yy); q.lineTo(x + w / 2, yy); } q.stroke(); }
  q.fillStyle = 'rgba(96,62,50,0.9)';
  const nw = Math.max(1, Math.round(w / 13)), ws = Math.max(2.4, w * 0.11);
  for (let k = 0; k < nw; k++) { const wx = x - w / 2 + (w * (k + 0.5)) / nw - ws / 2 - w * 0.06; q.fillRect(wx, yb - wh * 0.72, ws, ws * 1.25); }
  if (o.door !== false && w > 14) q.fillRect(x + w * 0.2, yb - wh * 0.42, ws * 1.1, wh * 0.42);
  if (o.chimney ?? R() < 0.4) { q.fillStyle = rgb(wall); q.fillRect(x - w * 0.28, yb - h * 0.98, w * 0.1, h * 0.2); }
}
function church(q, x, yb, w, h, R, tall = 1) {
  const tw = w * 0.34, th = h * tall;
  house(q, x + w * 0.16, yb, w * 0.72, h * 0.62, R, { gable: false, roof: ROOFS[1], wall: WALLS[1], chimney: false });
  q.fillStyle = rgb(WALLS[3]); q.fillRect(x - w / 2, yb - th * 0.78, tw, th * 0.78);
  q.fillStyle = 'rgba(150,140,200,0.42)'; q.fillRect(x - w / 2 + tw * 0.62, yb - th * 0.78, tw * 0.38, th * 0.78);
  q.fillStyle = rgb([118, 110, 146]); q.beginPath(); q.moveTo(x - w / 2 - tw * 0.14, yb - th * 0.78 + 1); q.lineTo(x - w / 2 + tw / 2, yb - th); q.lineTo(x - w / 2 + tw * 1.14, yb - th * 0.78 + 1); q.closePath(); q.fill();
  q.fillStyle = 'rgba(86,56,50,0.9)'; const bx = x - w / 2 + tw * 0.3, bw = tw * 0.36; q.beginPath(); q.moveTo(bx, yb - th * 0.56); q.lineTo(bx, yb - th * 0.66); q.arc(bx + bw / 2, yb - th * 0.66, bw / 2, Math.PI, 0); q.lineTo(bx + bw, yb - th * 0.56); q.closePath(); q.fill();
  q.fillRect(bx + bw * 0.2, yb - th * 0.36, bw * 0.6, th * 0.06);
}
function mound(q, w, h, col = [150, 203, 96]) { q.fillStyle = rgb(col); q.beginPath(); q.moveTo(-w / 2, 0); q.bezierCurveTo(-w / 2, -h, -w * 0.2, -h * 1.25, 0, -h * 1.1); q.bezierCurveTo(w * 0.25, -h * 1.3, w / 2, -h, w / 2, 0); q.closePath(); q.fill(); }
function blob(q, x, y, r, col, lit) { q.fillStyle = rgb(col); q.beginPath(); q.arc(x, y, r, 0, 7); q.fill(); q.fillStyle = rgb(lit, 0.85); q.beginPath(); q.arc(x - r * 0.28, y - r * 0.3, r * 0.52, 0, 7); q.fill(); }
function firTree(q, x, yb, w, h, v = 0) {
  const body = [[33, 88, 72], [44, 104, 78], [28, 78, 68]][v % 3], lit = [[96, 160, 100], [120, 180, 104], [84, 148, 96]][v % 3];
  q.fillStyle = 'rgb(110,78,58)'; q.fillRect(x - w * 0.05, yb - h * 0.1, w * 0.1, h * 0.1);
  const tier = (y0, y1, hw) => { q.beginPath(); q.moveTo(x, y0); q.lineTo(x + hw, y1); q.lineTo(x - hw, y1); q.closePath(); q.fill(); };
  q.fillStyle = rgb(body); tier(yb - h, yb - h * 0.58, w * 0.26); tier(yb - h * 0.78, yb - h * 0.32, w * 0.38); tier(yb - h * 0.56, yb - h * 0.07, w * 0.5);
  q.fillStyle = rgb(lit, 0.9); const lt = (y0, y1, hw) => { q.beginPath(); q.moveTo(x - 0.5, y0 + 2); q.lineTo(x - hw + 1, y1 - 0.5); q.lineTo(x - hw * 0.42, y1 - 0.5); q.closePath(); q.fill(); };
  lt(yb - h, yb - h * 0.58, w * 0.26); lt(yb - h * 0.78, yb - h * 0.32, w * 0.38); lt(yb - h * 0.56, yb - h * 0.07, w * 0.5);
}
function cow(q, w, h, R, brown) {
  const c = brown ? [150, 92, 60] : [252, 248, 238], p = brown ? [252, 248, 238] : [88, 62, 54];
  q.fillStyle = rgb([88, 62, 54]); for (const lx of [-0.3, -0.18, 0.16, 0.28]) q.fillRect(w * lx, -h * 0.34, w * 0.055, h * 0.34);
  q.fillStyle = rgb(c); q.beginPath(); q.roundRect(-w * 0.38, -h * 0.78, w * 0.7, h * 0.5, h * 0.16); q.fill();
  q.fillStyle = rgb(p); q.beginPath(); q.ellipse(-w * 0.12, -h * 0.6, w * 0.13, h * 0.13, 0.3, 0, 7); q.fill(); q.beginPath(); q.ellipse(w * 0.16, -h * 0.5, w * 0.09, h * 0.1, -0.2, 0, 7); q.fill();
  q.fillStyle = rgb(c); q.beginPath(); q.roundRect(w * 0.24, -h * 0.98, w * 0.22, h * 0.36, h * 0.1); q.fill();
  q.fillStyle = 'rgb(240,180,170)'; q.fillRect(w * 0.36, -h * 0.74, w * 0.1, h * 0.12);
  q.fillStyle = 'rgb(60,44,40)'; q.beginPath(); q.arc(w * 0.33, -h * 0.84, 1.6, 0, 7); q.fill();
  q.strokeStyle = rgb([88, 62, 54]); q.lineWidth = 1.6; q.beginPath(); q.moveTo(-w * 0.38, -h * 0.7); q.quadraticCurveTo(-w * 0.47, -h * 0.5, -w * 0.43, -h * 0.34); q.stroke();
  q.fillStyle = 'rgba(120,112,180,0.3)'; q.beginPath(); q.roundRect(-w * 0.38, -h * 0.45, w * 0.7, h * 0.17, h * 0.08); q.fill();
}
function sheep(q, w, h) {
  q.fillStyle = 'rgb(70,56,56)'; for (const lx of [-0.2, -0.08, 0.1, 0.2]) q.fillRect(w * lx, -h * 0.3, w * 0.06, h * 0.3);
  q.fillStyle = 'rgb(253,250,242)'; for (const [cx, cy, r] of [[-0.2, -0.56, 0.26], [0, -0.66, 0.3], [0.16, -0.56, 0.25], [-0.04, -0.46, 0.27]]) { q.beginPath(); q.arc(w * cx, h * cy, h * r, 0, 7); q.fill(); }
  q.fillStyle = 'rgba(130,124,190,0.28)'; q.beginPath(); q.ellipse(0, -h * 0.36, w * 0.3, h * 0.1, 0, 0, 7); q.fill();
  q.fillStyle = 'rgb(70,56,56)'; q.beginPath(); q.ellipse(w * 0.34, -h * 0.66, w * 0.1, h * 0.14, -0.3, 0, 7); q.fill();
}
function haystack(q, w, h) {
  q.fillStyle = 'rgb(236,196,92)'; q.beginPath(); q.moveTo(-w * 0.42, 0); q.bezierCurveTo(-w * 0.46, -h * 0.7, -w * 0.2, -h, 0, -h); q.bezierCurveTo(w * 0.2, -h, w * 0.46, -h * 0.7, w * 0.42, 0); q.closePath(); q.fill();
  q.fillStyle = 'rgba(190,130,70,0.5)'; q.beginPath(); q.moveTo(w * 0.06, -h); q.bezierCurveTo(w * 0.2, -h, w * 0.46, -h * 0.7, w * 0.42, 0); q.lineTo(w * 0.12, 0); q.closePath(); q.fill();
  q.strokeStyle = 'rgba(255,236,160,0.9)'; q.lineWidth = 1.3; q.beginPath(); for (let k = -3; k <= 1; k++) { q.moveTo(k * w * 0.1, -h * 0.85); q.quadraticCurveTo(k * w * 0.13, -h * 0.4, k * w * 0.12 - 2, -3); } q.stroke();
}
function sun(q, r) {
  q.fillStyle = 'rgb(255,190,70)'; for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2, len = k % 2 ? r * 0.92 : r * 0.78, hw = 0.12; q.beginPath(); q.moveTo(Math.cos(a - hw) * r * 0.55, -r + Math.sin(a - hw) * r * 0.55); q.lineTo(Math.cos(a) * len, -r + Math.sin(a) * len); q.lineTo(Math.cos(a + hw) * r * 0.55, -r + Math.sin(a + hw) * r * 0.55); q.closePath(); q.fill(); }
  q.fillStyle = 'rgb(255,216,92)'; q.beginPath(); q.arc(0, -r, r * 0.58, 0, 7); q.fill();
  q.fillStyle = 'rgba(255,246,196,0.9)'; q.beginPath(); q.arc(-r * 0.12, -r * 1.12, r * 0.36, 0, 7); q.fill();
  q.strokeStyle = 'rgba(240,150,50,0.8)'; q.lineWidth = 2; q.beginPath(); q.arc(0, -r, r * 0.58, 0.3, 2.4); q.stroke();
}
function village(q, w, h, R, n, o = {}) {
  mound(q, w * 0.98, h * 0.14);
  const hs = [];
  for (let k = 0; k < n; k++) { const back = k < n / 2; hs.push([(R() - 0.5) * w * 0.7, back ? -h * 0.1 : -h * 0.02, back]); }
  hs.sort((a, b) => b[2] - a[2] || a[0] - b[0]);
  const bw = clamp((w / Math.sqrt(n)) * 0.62, 16, 60);
  if (o.church) church(q, o.church[0] * w, -h * 0.1, bw * 1.5, h * 0.9, R, 1);
  for (const [x, y, back] of hs) { const ww = bw * (0.8 + R() * 0.45), hh = ww * (0.78 + R() * 0.3); house(q, x, y, ww, Math.min(hh, h * (back ? 0.62 : 0.5)), R); }
  for (let k = 0; k < 2 + n / 2; k++) { const x = (R() - 0.5) * w * 0.9, r = h * 0.05 + R() * h * 0.05 + 2; blob(q, x, -r * 0.8, r, [70, 146, 84], [150, 204, 110]); }
}

// ---------- atlas ----------
export function buildProps(book, T, sheets) {
  const cv = canvas(2048, 1024), g = cv.getContext('2d'); let sx = 4, sy = 4, sh = 0; const spr = {};
  const add = (name, wu, hu, paint, edge = M) => {
    const w = Math.ceil(wu * S), h = Math.ceil(hu * S), bw = w + 2 * edge, bh = h + edge + 2;
    if (sx + bw > 2044) { sx = 4; sy += sh + 4; sh = 0; }
    const t = canvas(bw, bh), q = t.getContext('2d'); q.translate(bw / 2, bh - 2); paint(q, w, h);
    const m = canvas(bw, bh), mq = m.getContext('2d'); mq.drawImage(t, 0, 0); mq.globalCompositeOperation = 'source-in'; mq.fillStyle = '#fffef6'; mq.fillRect(0, 0, bw, bh);
    for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; g.drawImage(m, sx + Math.cos(a) * (edge - 2.5), sy + Math.min(0, Math.sin(a) * (edge - 2.5))); }
    g.drawImage(t, sx, sy);
    spr[name] = { u0: sx / 2048, v0: 1 - (sy + bh) / 1024, u1: (sx + bw) / 2048, v1: 1 - sy / 1024, w: bw / S, h: bh / S };
    sx += bw + 4; sh = Math.max(sh, bh);
  };
  for (let v = 0; v < 3; v++) add('c' + v, [1.7, 1.35, 1.05][v], [1.05, 0.9, 0.62][v], (q, w, h) => drawCumulus(q, cumulusPuffs(w, h, [5, 12, 23][v], v === 2 ? 3 : 4), h), 8);
  add('sun', 1.0, 1.0, (q, w) => sun(q, w / 2), 8);
  add('v4', 0.92, 0.6, (q, w, h) => { const R = rng(4); mound(q, w, h * 0.12); church(q, -w * 0.02, -h * 0.08, w * 0.3, h * 0.98, R, 1); village(q, w, h * 0.82, R, 11); });
  for (let v = 0; v < 2; v++) add('v3' + v, 0.56, 0.42, (q, w, h) => village(q, w, h, rng(40 + v), 5, { church: [v ? 0.18 : -0.2] }));
  for (let v = 0; v < 3; v++) add('v2' + v, 0.38, 0.25, (q, w, h) => village(q, w, h, rng(50 + v), 3 + (v & 1)));
  for (let v = 0; v < 3; v++) add('v1' + v, 0.25, 0.18, (q, w, h) => village(q, w, h, rng(60 + v), 1 + (v > 0)));
  add('barn', 0.17, 0.13, (q, w, h) => { mound(q, w, h * 0.12); house(q, 0, -2, w * 0.7, h * 0.9, rng(7), { gable: true, roof: [150, 104, 78], wall: [222, 196, 160] }); });
  add('firs', 0.34, 0.36, (q, w, h) => { mound(q, w, h * 0.08, [104, 180, 94]); firTree(q, -w * 0.26, -3, w * 0.42, h * 0.78, 2); firTree(q, w * 0.24, -2, w * 0.4, h * 0.7, 1); firTree(q, 0, 0, w * 0.5, h, 0); });
  add('firs2', 0.24, 0.3, (q, w, h) => { mound(q, w, h * 0.08, [104, 180, 94]); firTree(q, w * 0.2, -2, w * 0.5, h * 0.74, 1); firTree(q, -w * 0.14, 0, w * 0.62, h, 0); });
  add('fir', 0.13, 0.27, (q, w, h) => firTree(q, 0, 0, w, h, 1));
  add('trees', 0.32, 0.22, (q, w, h) => { mound(q, w, h * 0.1); q.fillStyle = 'rgb(120,84,60)'; q.fillRect(-w * 0.2 - 2, -h * 0.4, 4, h * 0.4); q.fillRect(w * 0.18 - 2, -h * 0.34, 4, h * 0.34); blob(q, -w * 0.2, -h * 0.62, h * 0.34, [86, 160, 86], [170, 214, 120]); blob(q, w * 0.18, -h * 0.5, h * 0.28, [70, 146, 84], [150, 204, 110]); blob(q, 0, -h * 0.72, h * 0.26, [104, 176, 92], [190, 224, 130]); });
  add('hay', 0.13, 0.115, (q, w, h) => haystack(q, w, h), 5);
  add('cow0', 0.2, 0.13, (q, w, h) => cow(q, w, h, rng(1), false), 5);
  add('cow1', 0.2, 0.13, (q, w, h) => cow(q, w, h, rng(2), true), 5);
  add('sheep', 0.12, 0.09, (q, w, h) => sheep(q, w, h), 4);
  g.fillStyle = '#e9e2d0'; g.fillRect(2040, 1016, 8, 8); spr.wire = { u0: 2042 / 2048, v0: 2 / 1024, u1: 2046 / 2048, v1: 6 / 1024, w: 0.016, h: 1 };
  g.globalCompositeOperation = 'source-atop'; g.fillStyle = g.createPattern(grain(128, 3, 7, 128), 'repeat'); g.globalAlpha = 0.06; g.fillRect(0, 0, 2048, 1024); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mat = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: true });

  // ---------- placement ----------
  const items = [], tabs = [], R = rng(77);
  const rowZ = sheets.rows.map((r) => r.z);
  const clearOfSheets = (x, z, h) => { for (const r of sheets.rows) { if (Math.abs(z - r.z) < 0.07 && sheets.hAt(r, x) > 0.01) z = r.z + 0.08; } return z; };
  const put = (name, x, z, o = {}) => {
    const s = spr[name], sc = o.scale ?? 1, w = s.w * sc; if (Math.abs(x) < w / 2 + 0.03) x = (x < 0 ? -1 : 1) * (w / 2 + 0.03);
    if (!o.keepZ) z = clearOfSheets(x, z);
    const it = { name, s, x, z, x0: -w / 2, x1: w / 2, y0: o.y0 ?? 0, y1: (o.y0 ?? 0) + s.h * sc, side: x < 0 ? -1 : 1, kind: o.kind ?? 'prop', flip: o.flip ?? false, phase: R(), wig: 0, ...o.extra };
    items.push(it); if (o.tab) tabs.push({ x0: x - w * 0.36, x1: x + w * 0.36, z, d: 0.05 });
    return it;
  };
  // villages
  const villages = [];
  book.places.forEach((p, i) => {
    const hv = hash2(i * 7 + 1, 13), v = (hv * 3) | 0;
    const name = p.p >= 4 ? 'v4' : p.p === 3 ? 'v3' + (v % 2) : p.p === 2 ? 'v2' + v : p.k === 'isolated_dwelling' ? 'barn' : 'v1' + v;
    const it = put(name, p.x, p.z, { kind: 'village', tab: true, flip: hv > 0.5 && p.p < 3, scale: p.p === 1 ? 0.86 + hv * 0.2 : 1 }); it.place = p; villages.push(it);
  });
  const free = (x, z, d) => { for (const it of items) if (Math.abs(it.x - x) < d + (it.x1 - it.x0) / 2 && Math.abs(it.z - z) < 0.12) return false; return true; };
  // trees: fir stands on forested ground, round trees and haystacks on the plain, animals on the meadows
  let n = 0;
  for (let k = 0; k < 6000 && n < 150; k++) {
    const x = -4.9 + R() * 9.8, z = (R() - 0.5) * (T.zh - 0.3); if (!T.inside(x, z) || T.bil(T.maskSoft, x, z) < 0.98) continue;
    const f = T.bil(T.forest, x, z), pl = T.bil(T.plain, x, z), e = T.bil(T.elev, x, z); let name = null, sc = 1;
    if (f > 0.55 && R() < 0.5) { name = ['firs', 'firs2', 'fir'][(R() * 3) | 0]; sc = 0.75 + R() * 0.4; }
    else if (pl > 0.7 && R() < 0.16) { name = R() < 0.5 ? 'trees' : 'hay'; sc = 0.8 + R() * 0.3; }
    else if (f < 0.25 && e < 2250 && R() < 0.07) { name = ['cow0', 'cow1', 'sheep', 'sheep'][(R() * 4) | 0]; }
    if (!name || !free(x, z, spr[name].w * sc * 0.6)) continue;
    put(name, x, z, { scale: sc, flip: R() < 0.5 }); n++;
  }
  // clouds on wires, and the sun at the far end
  const sky = [['c0', -2.9, 2.55, 2.05], ['c1', 3.2, 0.9, 2.2], ['c2', -0.9, -0.9, 2.5], ['c0', 1.5, -1.75, 1.7], ['c1', -3.3, -1.35, 1.9], ['c2', 4.0, -1.9, 1.45], ['c2', -1.3, 3.5, 1.35]];
  for (const [name, x, z, y] of sky) {
    const c = put(name, x, z, { y0: y, kind: 'cloud', tab: false, keepZ: true });
    const w = put('wire', x, z, { kind: 'cloud', keepZ: true }); w.y1 = y + 0.12; w.x = c.x + (R() - 0.5) * 0.3; w.z = z - 0.004; w.side = c.side; w.x0 = -0.008; w.x1 = 0.008;
    tabs.push({ x0: w.x - 0.07, x1: w.x + 0.07, z, d: 0.06 });
  }
  { const c = put('sun', 3.75, -1.2, { y0: 2.2, kind: 'cloud', tab: false, keepZ: true }); const w = put('wire', 3.75, -1.2, { kind: 'cloud', keepZ: true }); w.y1 = 2.35; w.z -= 0.004; w.side = c.side; w.x = c.x; w.x0 = -0.008; w.x1 = 0.008; tabs.push({ x0: 3.68, x1: 3.82, z: -1.2, d: 0.06 }); }

  // ---------- one mesh per page ----------
  const batches = [-1, 1].map((side) => {
    const list = items.filter((it) => it.side === side), nq = list.length;
    const pos = new Float32Array(nq * 12), nor = new Float32Array(nq * 12), uv = new Float32Array(nq * 8), idx = new Uint16Array(nq * 6);
    list.forEach((it, k) => {
      const s = it.s, u0 = it.flip ? s.u1 : s.u0, u1 = it.flip ? s.u0 : s.u1; uv.set([u0, s.v0, u1, s.v0, u0, s.v1, u1, s.v1], k * 8);
      idx.set([k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 1, k * 4 + 3, k * 4 + 2], k * 6); it.by = pageY(it.x);
    });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
    // angleOf(item) → hinge angle from flat (π/2 = standing); item.rock = sideways sway
    const update = (angleOf) => {
      for (let k = 0; k < nq; k++) {
        const it = list[k], a = angleOf(it), sa = Math.sin(a), ca = Math.cos(a), rk = it.rock || 0, sr = Math.sin(rk), cr = Math.cos(rk), o = k * 12;
        const P = (j, lx, ly) => { const rx = lx * cr - ly * sr, ry = lx * sr + ly * cr; pos[o + j * 3] = it.x + rx; pos[o + j * 3 + 1] = it.by + Math.max(0, ry) * sa + 0.002; pos[o + j * 3 + 2] = it.z - ry * ca; nor[o + j * 3] = 0; nor[o + j * 3 + 1] = ca; nor[o + j * 3 + 2] = sa; };
        P(0, it.x0, it.y0); P(1, it.x1, it.y0); P(2, it.x0, it.y1); P(3, it.x1, it.y1);
      }
      geo.attributes.position.needsUpdate = true; geo.attributes.normal.needsUpdate = true;
    };
    return { side, mesh, update, list };
  });
  return { batches, items, villages, tabs, canvas: cv, spr, mat };
}
