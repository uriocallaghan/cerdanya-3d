// The leaf around the miniature: vellum, ruling, the gold frame, the text block with its great
// initial, the full vine border with gold ivy, flowers, birds, and the pastoral bas-de-page.
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { write, textWidth, metrics } from '../../../public/propostes/manuscrit/pen.js';
import { fbm, vnoise, clamp, lerp, smooth, hex, mix3, rgb } from './noise.mjs';

export const INK = '#2b1d14', RED = '#b8261b', BLUE = '#1f45a8', BLUE_L = '#4f78d0', GREEN = '#3c8a4c', GREEN_L = '#7cbc62', PINK = '#d9727a', WHITE = '#fffcf2';
export const VELLUM = [241, 229, 202];

// ---------------------------------------------------------------- vellum
export function leafOutline(W, H, R) {
  const p = new Path2D(); const m = 18;
  const pts = [];
  const side = (x0, y0, x1, y1, n) => { for (let i = 0; i < n; i++) { const t = i / n; const nx = -(y1 - y0), ny = x1 - x0, l = Math.hypot(nx, ny); const w = (fbm(t * 9 + x0 * 0.01, y0 * 0.01, 3, 21) - 0.5) * 7 + (R() - 0.5) * 1.2; pts.push([x0 + (x1 - x0) * t + (nx / l) * w, y0 + (y1 - y0) * t + (ny / l) * w]); } };
  side(m + 8, m, W - m - 10, m + 3, 120); side(W - m - 2, m + 10, W - m + 2, H - m - 14, 200); side(W - m - 12, H - m, m + 6, H - m - 2, 120); side(m, H - m - 8, m - 1, m + 8, 200);
  pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath();
  return p;
}

export function vellum(L, W, H, R) {
  const A = L.A;
  // large-scale tone at quarter resolution, smoothly enlarged
  const q = 4, sw = Math.ceil(W / q), shh = Math.ceil(H / q);
  const small = createCanvas(sw, shh), sx = small.getContext('2d');
  const sid = sx.createImageData(sw, shh), sd = sid.data;
  for (let yy = 0; yy < shh; yy++) for (let xx = 0; xx < sw; xx++) {
    const x = xx * q, y = yy * q, i = (yy * sw + xx) * 4;
    const n1 = fbm(x / 420, y / 420, 4, 1), n2 = fbm(x / 60, y / 60, 3, 2);
    const ex = Math.min(x, W - x), ey = Math.min(y, H - y);
    const edge = 1 - smooth(10, 120, Math.min(ex, ey));
    const thumb = Math.exp(-(((x - W * 0.92) / 260) ** 2 + ((y - H * 0.93) / 240) ** 2));
    let r = VELLUM[0], g = VELLUM[1], b = VELLUM[2];
    const t = (n1 - 0.5) * 22 + (n2 - 0.5) * 9;
    r += t; g += t * 0.95; b += t * 0.8;
    const bl = smooth(0.55, 0.75, fbm(x / 230 + 7, y / 230, 3, 4));
    r -= bl * 4; g -= bl * 7; b -= bl * 16;
    r -= edge * 22 + thumb * 18; g -= edge * 28 + thumb * 22; b -= edge * 36 + thumb * 26;
    sd[i] = r; sd[i + 1] = g; sd[i + 2] = b; sd[i + 3] = 255;
  }
  sx.putImageData(sid, 0, 0);
  A.imageSmoothingEnabled = true; A.imageSmoothingQuality = 'high';
  A.drawImage(small, 0, 0, W, H);
  const id = A.getImageData(0, 0, W, H), d = id.data;
  // hair follicles: tiny dark dots in triplets
  for (let k = 0; k < 9000; k++) {
    const x = (R() * W) | 0, y = (R() * H) | 0;
    if (fbm(x / 300, y / 300, 2, 9) < 0.45) continue;
    for (let j = 0; j < 3; j++) {
      const xx = x + ((R() * 4) | 0), yy = y + ((R() * 3) | 0), i = (yy * W + xx) * 4;
      if (xx >= W || yy >= H) continue;
      d[i] -= 28; d[i + 1] -= 30; d[i + 2] -= 30;
    }
  }
  A.putImageData(id, 0, 0);
  // faint veins
  A.save(); A.strokeStyle = 'rgba(150,110,70,0.07)'; A.lineWidth = 3;
  for (let k = 0; k < 9; k++) {
    let x = R() * W, y = R() * H, a = R() * Math.PI * 2;
    A.beginPath(); A.moveTo(x, y);
    for (let s = 0; s < 40; s++) { a += (R() - 0.5) * 0.5; x += Math.cos(a) * 14; y += Math.sin(a) * 14; A.lineTo(x, y); }
    A.stroke();
  }
  A.restore();
}

// ---------------------------------------------------------------- ruling & prickings
export function ruling(A, M, T) {
  A.save(); A.strokeStyle = 'rgba(150,95,70,0.22)'; A.lineWidth = 1;
  A.beginPath();
  for (const x of [M.x - 4, M.x + M.w + 4]) { A.moveTo(x, 60); A.lineTo(x, 2640); }
  for (const y of [M.y - 4]) { A.moveTo(60, y); A.lineTo(1740, y); }
  for (let i = 0; i < T.lines + 1; i++) { const y = T.y0 + i * T.pitch; A.moveTo(M.x - 30, y); A.lineTo(M.x + M.w + 30, y); }
  A.stroke();
  // prickings in the outer margin
  A.fillStyle = 'rgba(90,60,40,0.45)';
  for (let i = 0; i < T.lines + 1; i++) { A.beginPath(); A.arc(1752, T.y0 + i * T.pitch, 1.6, 0, Math.PI * 2); A.fill(); }
  A.restore();
}

// ---------------------------------------------------------------- frame
export function archPath(x0, y0, x1, y1, rise) {
  const p = new Path2D();
  const w = x1 - x0, R = (w * w / 4 + rise * rise) / (2 * rise), cx = (x0 + x1) / 2, cy = y0 + R;
  const a0 = Math.atan2(y0 + rise - cy, x0 - cx), a1 = Math.atan2(y0 + rise - cy, x1 - cx);
  p.moveTo(x0, y1); p.lineTo(x0, y0 + rise); p.arc(cx, cy, R, a0, a1); p.lineTo(x1, y1); p.closePath();
  return { p, cx, cy, R, a0, a1 };
}
export function archClip(ctx, x0, y0, x1, y1, rise) {
  const w = x1 - x0, R = (w * w / 4 + rise * rise) / (2 * rise), cx = (x0 + x1) / 2, cy = y0 + R;
  const a0 = Math.atan2(y0 + rise - cy, x0 - cx), a1 = Math.atan2(y0 + rise - cy, x1 - cx);
  ctx.moveTo(x0, y1); ctx.lineTo(x0, y0 + rise); ctx.arc(cx, cy, R, a0, a1); ctx.lineTo(x1, y1); ctx.closePath();
}

export function frame(L, M, R) {
  const A = L.A;
  const { x, y, w, h, band, arch } = M;
  // gold ground of the whole frame (raised)
  const outer = new Path2D(); outer.rect(x, y, w, h);
  L.gold(outer);
  // spandrels: tooled diaper of incised lattice with punched rosettes, plus painted trefoil sprays
  const inner = archPath(x + band, y + band, x + w - band, y + h - band, arch);
  const lattice = new Path2D();
  for (let k = -20; k < 40; k++) { const o = k * 26; lattice.moveTo(x + o, y); lattice.lineTo(x + o + 200, y + 200); lattice.moveTo(x + w - o, y); lattice.lineTo(x + w - o - 200, y + 200); }
  const spandrel = new Path2D(); spandrel.rect(x + band * 0.5, y + band * 0.5, w - band, arch + band);
  L.P.save(); L.P.beginPath(); L.P.rect(x + 6, y + 6, w - 12, arch + band); L.P.clip();
  L.P.save(); L.P.globalCompositeOperation = 'source-over';
  L.incise(lattice, 1.3, 0.55);
  L.P.restore();
  for (let k = -10; k < 70; k++) for (let j = -10; j < 20; j++) {
    const px = x + k * 26 + j * 26, py = y + j * 26 + 13;
    if (px < x || px > x + w) continue;
    for (const s of [1]) L.punch(px + 13 * s, py, 2.6, 0.9);
  }
  L.P.restore();
  // keep the tooling only in the spandrels (erase where the picture will be)
  L.P.save(); L.P.fillStyle = '#000'; L.P.fill(inner.p); L.P.restore();
  // painted red & blue sprays in the spandrels, lead-white veins
  for (const side of [-1, 1]) {
    const sx = side < 0 ? x + 100 : x + w - 100, sy = y + 62;
    const pp = new Path2D();
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI / 2 + (i - 1) * 0.95, cx = sx + Math.cos(a) * 20, cy = sy + 8 + Math.sin(a) * 20;
      pp.moveTo(cx + 15, cy); pp.ellipse(cx, cy, 15, 10, a, 0, Math.PI * 2);
    }
    L.cover(pp);
    A.fillStyle = side < 0 ? BLUE : RED; A.fill(pp);
    A.strokeStyle = WHITE; A.lineWidth = 1.4; A.stroke(pp);
    const dot = new Path2D(); dot.arc(sx, sy + 12, 6, 0, Math.PI * 2); L.gold(dot);
    // tendrils into the spandrel
    A.strokeStyle = INK; A.lineWidth = 1.2; A.beginPath();
    for (const dir of [-1, 1]) { A.moveTo(sx + dir * 28, sy + 16); A.bezierCurveTo(sx + dir * 70, sy + 30, sx + dir * 110, sy - 20, sx + dir * 150, sy + 10 * (side * dir > 0 ? 1 : -1)); }
    A.stroke();
  }
  // a row of punches along the middle of the gold band (sides and bottom), and along the arch
  const bm = band * 0.42;
  for (let yy = y + arch + band; yy < y + h - bm; yy += 11) { L.punch(x + bm, yy, 2.4, 0.95); L.punch(x + w - bm, yy, 2.4, 0.95); }
  for (let xx = x + bm; xx < x + w - bm; xx += 11) L.punch(xx, y + h - bm, 2.4, 0.95);
  for (let xx = x + bm; xx < x + w - bm; xx += 11) L.punch(xx, y + bm, 2.4, 0.95);
  // arch: punches along the band following the arc
  const arcR = inner.R + band * 0.55;
  for (let a = inner.a0; a <= inner.a1; a += 11 / arcR) L.punch(inner.cx + Math.cos(a) * arcR, inner.cy + Math.sin(a) * arcR, 2.4, 0.95);
  // incised double line just outside the picture
  const ring = archPath(x + band - 9, y + band - 9, x + w - band + 9, y + h - band + 9, arch);
  L.incise(ring.p, 1.2, 0.6);
  // outer red rule
  A.save(); A.strokeStyle = RED; A.lineWidth = 2.2; A.strokeRect(x - 5, y - 5, w + 10, h + 10); A.restore();
  return inner;
}

// blue fillet with white dots around the picture (drawn after the miniature)
export function fillet(L, M) {
  const A = L.A, { x, y, w, h, band, arch } = M;
  const f = archPath(x + band - 3.5, y + band - 3.5, x + w - band + 3.5, y + h - band + 3.5, arch);
  const fp = new Path2D(); fp.addPath ? null : null;
  A.save(); A.lineWidth = 7; A.strokeStyle = BLUE; A.stroke(f.p);
  L.G.save(); L.G.lineWidth = 8; L.G.strokeStyle = '#000'; L.G.stroke(f.p); L.G.restore();
  A.setLineDash([1.5, 7]); A.lineWidth = 2.2; A.strokeStyle = WHITE; A.lineCap = 'round'; A.stroke(f.p);
  A.restore();
}

// ---------------------------------------------------------------- text
// tokens: [text, colour]
export function textBlock(L, T, R) {
  const A = L.A;
  const nib = T.nib, X = metrics.X;
  // heading rubric
  write(A, T.rubric, T.x0, T.y0, nib, { color: RED, seed: 3 });
  // paragraph: layout with the initial cut-out
  const words = [];
  for (const [txt, col] of T.body) for (const w of txt.split(/\s+/).filter(Boolean)) words.push({ w, col });
  const lines = [];
  let cur = [], li = 0;
  const lineW = (i) => (i < T.initLines ? T.x1 - T.x0 - T.initW - 16 : T.x1 - T.x0);
  const space = 1.55 * nib;
  const width = (ws) => ws.reduce((s, o) => s + (o.w === '¶' ? 2.6 * nib : textWidth(o.w, nib)), 0) + space * Math.max(0, ws.length - 1);
  for (const wd of words) {
    if (cur.length && width([...cur, wd]) > lineW(li)) { lines.push(cur); cur = []; li++; }
    cur.push(wd);
  }
  if (cur.length) lines.push(cur);
  lines.forEach((ws, i) => {
    const x0 = T.x0 + (i < T.initLines ? T.initW + 16 : 0), base = T.y0 + (i + 1) * T.pitch;
    const last = i === lines.length - 1;
    const extra = last ? 0 : (lineW(i) - width(ws)) / Math.max(1, ws.length - 1);
    let x = x0;
    ws.forEach((o, k) => {
      if (o.w === '¶') { pilcrow(A, x, base, nib, o.col); x += 2.6 * nib; }
      else x += write(A, o.w, x, base, nib, { color: o.col, seed: i * 50 + k });
      x += space + extra;
    });
    if (last) lineFiller(L, x + 8, base, T.x1, nib);
  });
  return lines.length;
}

function pilcrow(A, x, base, nib, col) {
  const X = metrics.X * nib;
  A.save(); A.fillStyle = col;
  A.beginPath(); A.moveTo(x + nib * 1.6, base - X - nib * 0.2); A.bezierCurveTo(x - nib * 0.3, base - X, x - nib * 0.4, base - X * 0.3, x + nib * 1.4, base - X * 0.35); A.lineTo(x + nib * 1.6, base - X - nib * 0.2); A.fill();
  A.fillRect(x + nib * 1.3, base - X - nib * 0.2, nib * 0.42, X + nib * 0.6); A.fillRect(x + nib * 2.0, base - X - nib * 0.2, nib * 0.42, X + nib * 0.6);
  A.fillRect(x + nib * 1.3, base - X - nib * 0.3, nib * 1.2, nib * 0.35);
  A.restore();
}

function lineFiller(L, x0, base, x1, nib) {
  const A = L.A, X = metrics.X * nib;
  if (x1 - x0 < 40) return;
  const y = base - X * 0.85, h = X * 0.7;
  A.save();
  A.fillStyle = BLUE; A.fillRect(x0, y, x1 - x0, h);
  // alternating red segments and white zig-zag
  A.fillStyle = RED; for (let x = x0; x < x1 - 30; x += 60) A.fillRect(x + 30, y, 30, h);
  A.strokeStyle = WHITE; A.lineWidth = 1.4; A.beginPath();
  for (let x = x0 + 4; x < x1 - 4; x += 10) { A.moveTo(x, y + h * 0.25); A.lineTo(x + 5, y + h * 0.75); A.lineTo(x + 10, y + h * 0.25); }
  A.stroke();
  A.restore();
  // a tiny raised gold dot at each joint
  for (let x = x0 + 30; x < x1 - 20; x += 30) { const p = new Path2D(); p.arc(x, y + h / 2, 3, 0, Math.PI * 2); L.gold(p); }
}

// ---------------------------------------------------------------- great initial L
export function initialL(L, B, R) {
  const A = L.A;
  const { x, y, s } = B;
  // 1. raised, burnished gold square, edged in ink, its border tooled with a double row of punches
  const sq = new Path2D(); sq.rect(x, y, s, s);
  L.gold(sq);
  A.save(); A.strokeStyle = INK; A.lineWidth = 1.8; A.strokeRect(x - 1, y - 1, s + 2, s + 2); A.restore();
  // 2. the field inside: rose-pink diapered with white, then a deep blue quatrefoil-cut panel
  const m = 16, fx = x + m, fy = y + m, fs = s - 2 * m;
  const field = new Path2D(); field.rect(fx, fy, fs, fs);
  L.cover(field);
  A.fillStyle = '#b8455a'; A.fill(field);
  A.save(); A.clip(field);
  A.strokeStyle = 'rgba(255,236,240,0.55)'; A.lineWidth = 1;
  for (let k = -12; k < 24; k++) { A.beginPath(); A.moveTo(fx + k * 18, fy); A.lineTo(fx + k * 18 + fs, fy + fs); A.moveTo(fx + k * 18, fy + fs); A.lineTo(fx + k * 18 + fs, fy); A.stroke(); }
  A.fillStyle = 'rgba(255,240,240,0.8)';
  for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) { A.beginPath(); A.arc(fx + i * 18, fy + j * 18 + 9, 1.3, 0, Math.PI * 2); A.fill(); }
  A.restore();
  A.strokeStyle = INK; A.lineWidth = 1.2; A.strokeRect(fx, fy, fs, fs);
  for (let t = 6; t < s - 3; t += 9) { L.punch(x + t, y + 7, 2.1); L.punch(x + t, y + s - 7, 2.1); L.punch(x + 7, y + t, 2.1); L.punch(x + s - 7, y + t, 2.1); }
  // 3. a vine scroll with gold ivy and flowers in the open part of the letter
  const vx = fx + fs * 0.62, vy = fy + fs * 0.38;
  A.strokeStyle = INK; A.lineWidth = 1.3; A.beginPath();
  for (let t = 0; t < Math.PI * 3.1; t += 0.08) { const r = fs * 0.24 * (1 - t / (Math.PI * 3.6)); const px = vx + Math.cos(t + 2.4) * r, py = vy + Math.sin(t + 2.4) * r * 1.05; t ? A.lineTo(px, py) : A.moveTo(px, py); }
  A.stroke();
  for (let t = 0.4; t < Math.PI * 2.8; t += 0.55) {
    const r = fs * 0.24 * (1 - t / (Math.PI * 3.6)); const px = vx + Math.cos(t + 2.4) * r, py = vy + Math.sin(t + 2.4) * r * 1.05;
    ivyLeaf(L, px, py, t + 2.4 + (Math.floor(t / 0.55) % 2 ? 0.6 : -2.2), 15 - t * 1.2, Math.floor(t / 0.55) % 3 === 2 ? GREEN : 'gold');
  }
  acanthusLeaf(L, fx + fs * 0.42, fy + fs * 0.12, 0.25, 64, 20, [BLUE, BLUE_L], R);
  acanthusLeaf(L, fx + fs * 0.95, fy + fs * 0.62, Math.PI + 0.5, 58, 18, [GREEN, GREEN_L], R);
  daisy(L, vx + 2, vy + 2, 1.0);
  // 4. the letter: a swelling Lombardic L in ultramarine, modelled, with white filigree
  const U = (u, v) => [fx + u * fs, fy + v * fs];
  const lp = new Path2D();
  lp.moveTo(...U(0.04, 0.05));
  lp.bezierCurveTo(...U(0.2, 0.02), ...U(0.42, 0.03), ...U(0.55, 0.07));
  lp.quadraticCurveTo(...U(0.43, 0.11), ...U(0.41, 0.2));
  lp.bezierCurveTo(...U(0.37, 0.38), ...U(0.37, 0.56), ...U(0.41, 0.68));
  lp.quadraticCurveTo(...U(0.47, 0.76), ...U(0.62, 0.74));
  lp.bezierCurveTo(...U(0.76, 0.72), ...U(0.88, 0.71), ...U(0.9, 0.62));
  lp.bezierCurveTo(...U(0.99, 0.66), ...U(1.0, 0.82), ...U(0.92, 0.95));
  lp.bezierCurveTo(...U(0.7, 0.93), ...U(0.35, 0.93), ...U(0.06, 0.96));
  lp.quadraticCurveTo(...U(0.16, 0.86), ...U(0.17, 0.7));
  lp.bezierCurveTo(...U(0.13, 0.52), ...U(0.13, 0.32), ...U(0.17, 0.18));
  lp.quadraticCurveTo(...U(0.16, 0.08), ...U(0.04, 0.05));
  lp.closePath();
  L.cover(lp);
  A.fillStyle = '#1d3f9e'; A.fill(lp);
  A.save(); A.clip(lp);
  // modelling: lighter on the left of the stem and top of the foot
  const g1 = A.createLinearGradient(...U(0.12, 0), ...U(0.42, 0)); g1.addColorStop(0, '#7ea2ee'); g1.addColorStop(0.55, '#3a63c4'); g1.addColorStop(1, 'rgba(29,63,158,0)');
  A.fillStyle = g1; A.fillRect(...U(0, 0), fs * 0.45, fs);
  const g2 = A.createLinearGradient(...U(0, 0.7), ...U(0, 0.95)); g2.addColorStop(0, '#6f95e6'); g2.addColorStop(1, 'rgba(29,63,158,0)');
  A.fillStyle = g2; A.fillRect(...U(0, 0.68), fs, fs * 0.32);
  // white line running inside the contour
  A.strokeStyle = WHITE; A.lineWidth = 13; A.stroke(lp);
  A.strokeStyle = '#2a50b4'; A.lineWidth = 9.5; A.stroke(lp);
  // white filigree: pearls and little trefoils down the stem, a running scroll along the foot
  A.fillStyle = WHITE; A.strokeStyle = WHITE; A.lineWidth = 1.1;
  for (let v = 0.16; v < 0.66; v += 0.055) { const [px, py] = U(0.27 + Math.sin(v * 9) * 0.01, v); A.beginPath(); A.arc(px, py, 2.6, 0, Math.PI * 2); A.fill(); A.beginPath(); A.arc(px - 7, py + 6, 2.4, Math.PI * 0.2, Math.PI * 1.5); A.stroke(); A.beginPath(); A.arc(px + 7, py + 6, 2.4, -Math.PI * 0.5, Math.PI * 0.8); A.stroke(); }
  A.beginPath(); for (let u = 0.3; u < 0.86; u += 0.01) { const [px, py] = U(u, 0.84 + Math.sin(u * 40) * 0.025); u > 0.3 ? A.lineTo(px, py) : A.moveTo(px, py); } A.stroke();
  A.restore();
  A.strokeStyle = INK; A.lineWidth = 1.6; A.stroke(lp);
  // gold bezants at the terminals
  for (const [u, v, r] of [[0.06, 0.05, 6], [0.93, 0.66, 5.5], [0.06, 0.95, 5]]) { const p = new Path2D(); p.arc(...U(u, v), r, 0, Math.PI * 2); L.gold(p); A.strokeStyle = INK; A.lineWidth = 0.9; A.stroke(p); }
}

// ---------------------------------------------------------------- foliage pieces
export function acanthusLeaf(L, x, y, ang, len, wid, cols, R) {
  const A = L.A;
  const c = Math.cos(ang), s = Math.sin(ang);
  const P = (u, v) => [x + c * u - s * v, y + s * u + c * v];
  const p = new Path2D();
  // lobed side (v>0) with 4 scallops, smooth side (v<0), curling tip
  const lob = 4;
  p.moveTo(...P(0, 0));
  for (let i = 0; i < lob; i++) {
    const u0 = (i / lob) * len, u1 = ((i + 1) / lob) * len, w0 = wid * (1 - i / lob * 0.7);
    p.quadraticCurveTo(...P(u0 + (u1 - u0) * 0.2, w0 * 1.25), ...P(u1 - (u1 - u0) * 0.1, w0 * 0.55));
  }
  p.quadraticCurveTo(...P(len * 1.18, wid * 0.1), ...P(len * 1.05, -wid * 0.35));
  p.quadraticCurveTo(...P(len * 0.6, -wid * 0.55), ...P(0, 0));
  p.closePath();
  L.cover(p);
  A.fillStyle = cols[0]; A.fill(p);
  A.save(); A.clip(p);
  A.fillStyle = cols[1]; A.beginPath();
  A.moveTo(...P(0, 0)); A.quadraticCurveTo(...P(len * 0.5, wid * 0.9), ...P(len, wid * 0.1)); A.quadraticCurveTo(...P(len * 0.5, wid * 0.15), ...P(0, 0)); A.fill();
  A.restore();
  // white highlight veins
  A.strokeStyle = WHITE; A.lineWidth = 1.1; A.beginPath();
  A.moveTo(...P(len * 0.08, 0)); A.quadraticCurveTo(...P(len * 0.5, wid * 0.25), ...P(len * 0.95, -wid * 0.05));
  for (let i = 1; i < lob; i++) { const u = (i / lob) * len; A.moveTo(...P(u * 0.92, wid * 0.12)); A.lineTo(...P(u, wid * 0.55 * (1 - i / lob * 0.6))); }
  A.stroke();
  A.strokeStyle = 'rgba(43,29,20,0.85)'; A.lineWidth = 1; A.stroke(p);
}

function ivyLeaf(L, x, y, ang, size, kind) {
  const A = L.A;
  const c = Math.cos(ang), s = Math.sin(ang);
  const P = (u, v) => [x + (c * u - s * v) * size, y + (s * u + c * v) * size];
  const p = new Path2D();
  // a pointed, three-lobed ivy leaf on the axis u (stalk at 0)
  p.moveTo(...P(0, 0));
  p.bezierCurveTo(...P(0.05, 0.55), ...P(0.45, 0.62), ...P(0.5, 0.38));
  p.bezierCurveTo(...P(0.62, 0.55), ...P(1.0, 0.25), ...P(1.12, 0));
  p.bezierCurveTo(...P(1.0, -0.25), ...P(0.62, -0.55), ...P(0.5, -0.38));
  p.bezierCurveTo(...P(0.45, -0.62), ...P(0.05, -0.55), ...P(0, 0));
  p.closePath();
  if (kind === 'gold') {
    L.gold(p);
    A.strokeStyle = 'rgba(43,29,20,0.9)'; A.lineWidth = 0.9; A.stroke(p);
  } else {
    L.cover(p);
    A.fillStyle = kind; A.fill(p);
    A.strokeStyle = WHITE; A.lineWidth = 0.9; A.beginPath(); A.moveTo(...P(0.15, 0)); A.lineTo(...P(0.85, 0)); A.stroke();
    A.strokeStyle = 'rgba(43,29,20,0.9)'; A.lineWidth = 0.9; A.stroke(p);
  }
}

function bezant(L, x, y, r) {
  const p = new Path2D(); p.arc(x, y, r, 0, Math.PI * 2); L.gold(p);
  L.A.strokeStyle = 'rgba(43,29,20,0.9)'; L.A.lineWidth = 0.9; L.A.stroke(p);
  // three hairline whiskers
  const A = L.A; A.beginPath();
  for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + (i - 1) * 0.7; A.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); A.quadraticCurveTo(x + Math.cos(a) * r * 2, y + Math.sin(a) * r * 2 - 3, x + Math.cos(a + 0.4) * r * 2.6, y + Math.sin(a + 0.4) * r * 2.6); }
  A.stroke();
}

// flowers ----------------------------------------------------------------
function gentian(A, x, y, ang, s) {
  A.save(); A.translate(x, y); A.rotate(ang); A.scale(s, s);
  // trumpet of deep ultramarine, five pointed lobes, white throat streaks
  A.fillStyle = '#163c9e'; A.beginPath(); A.moveTo(-3, 0); A.lineTo(-7, -18); A.lineTo(-4, -16); A.lineTo(-2, -21); A.lineTo(0, -17); A.lineTo(2, -21); A.lineTo(4, -16); A.lineTo(7, -18); A.lineTo(3, 0); A.closePath(); A.fill();
  A.fillStyle = '#4c78d8'; A.beginPath(); A.moveTo(-3, 0); A.lineTo(-7, -18); A.lineTo(-4, -16); A.lineTo(-1, -6); A.closePath(); A.fill();
  A.strokeStyle = WHITE; A.lineWidth = 0.8; A.beginPath(); A.moveTo(0, -4); A.lineTo(0, -14); A.moveTo(-2, -5); A.lineTo(-3.5, -13); A.stroke();
  A.fillStyle = GREEN; A.beginPath(); A.moveTo(-3.5, 0); A.quadraticCurveTo(0, 5, 3.5, 0); A.lineTo(0, -3); A.fill();
  A.strokeStyle = INK; A.lineWidth = 0.7; A.beginPath(); A.moveTo(-3, 0); A.lineTo(-7, -18); A.lineTo(-4, -16); A.lineTo(-2, -21); A.lineTo(0, -17); A.lineTo(2, -21); A.lineTo(4, -16); A.lineTo(7, -18); A.lineTo(3, 0); A.stroke();
  A.restore();
}
function poppy(L, x, y, s) {
  const A = L.A;
  A.save(); A.translate(x, y); A.scale(s, s);
  A.fillStyle = '#c8261c';
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.4; A.beginPath(); A.ellipse(Math.cos(a) * 6, Math.sin(a) * 6, 8, 6.5, a, 0, Math.PI * 2); A.fill(); }
  A.fillStyle = '#e9573f';
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.4; A.beginPath(); A.ellipse(Math.cos(a) * 5 - 1.5, Math.sin(a) * 5 - 1.5, 4, 3, a, 0, Math.PI * 2); A.fill(); }
  A.fillStyle = '#20202a'; A.beginPath(); A.arc(0, 0, 3.2, 0, Math.PI * 2); A.fill();
  A.strokeStyle = INK; A.lineWidth = 0.6;
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.4; A.beginPath(); A.ellipse(Math.cos(a) * 6, Math.sin(a) * 6, 8, 6.5, a, -0.9, 2.3); A.stroke(); }
  A.restore();
}
function daisy(L, x, y, s) {
  const A = L.A;
  A.save(); A.translate(x, y); A.scale(s, s);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; A.fillStyle = WHITE; A.beginPath(); A.ellipse(Math.cos(a) * 6, Math.sin(a) * 6, 5, 1.8, a, 0, Math.PI * 2); A.fill(); A.strokeStyle = 'rgba(200,90,110,0.7)'; A.lineWidth = 0.5; A.stroke(); }
  A.restore();
  const c = new Path2D(); c.arc(x, y, 3.2 * s, 0, Math.PI * 2); L.gold(c);
}
function strawberry(A, x, y, s) {
  A.save(); A.translate(x, y); A.scale(s, s);
  A.fillStyle = '#c4271f'; A.beginPath(); A.moveTo(0, 9); A.bezierCurveTo(-8, 2, -6, -6, 0, -5); A.bezierCurveTo(6, -6, 8, 2, 0, 9); A.fill();
  A.fillStyle = '#f2d36b'; for (let i = 0; i < 9; i++) { A.beginPath(); A.arc(-3 + (i % 3) * 3, -1 + Math.floor(i / 3) * 3, 0.6, 0, Math.PI * 2); A.fill(); }
  A.fillStyle = GREEN; A.beginPath(); A.moveTo(-5, -5); A.lineTo(0, -8); A.lineTo(5, -5); A.lineTo(0, -4); A.fill();
  A.restore();
}

// ---------------------------------------------------------------- vine border
// A rinceau of ink tendrils filling a rectangle: gold & coloured ivy, acanthus sheaths, hairline
// sprigs ending in gold dots, curls ending in flowers.
export function vineField(L, box, R, opts = {}) {
  const A = L.A;
  const vert = box.h > box.w;
  const len = vert ? box.h : box.w, wid = vert ? box.w : box.h;
  const P = (u, v) => (vert ? [box.x + box.w / 2 + v, box.y + u] : [box.x + u, box.y + box.h / 2 + v]);
  const dirA = (du, dv) => (vert ? Math.atan2(du, dv) : Math.atan2(dv, du)); // screen angle of a (u,v) direction
  const period = opts.period || 190, ph = opts.phase || 0;
  const amp = wid * 0.27;
  const occ = opts.occ || [];
  const free = (x, y, r) => occ.every((o) => Math.hypot(o[0] - x, o[1] - y) > (o[2] + r) * 0.8);
  const take = (x, y, r) => occ.push([x, y, r]);
  const stemV = (u) => Math.sin((u / period) * Math.PI * 2 + ph) * amp;
  const stem = [];
  for (let u = 0; u <= len; u += 4) stem.push([u, stemV(u)]);
  for (const [u, v] of stem) take(...P(u, v), 5);
  const curls = [];
  for (let k = 0; k < len / (period / 2) + 1; k++) {
    const u0 = (k + 0.25) * (period / 2) - (ph / (Math.PI * 2)) * period + period * 0.06;
    if (u0 < 14 || u0 > len - 14) continue;
    const v0 = stemV(u0), side = v0 > 0 ? 1 : -1;
    let ang = side > 0 ? Math.PI / 2 : -Math.PI / 2; ang += (R() - 0.5) * 0.3 + (k % 2 ? 0.35 : -0.35);
    let u = u0, v = v0; const r0 = wid * (0.2 + R() * 0.07);
    const pts = [[u, v]];
    const turn = k % 2 ? 1 : -1;
    for (let i = 0; i < 64; i++) { ang += turn * (0.15 + i * 0.006); const sl = r0 * 0.16 * (1 - i / 74); u += Math.cos(ang) * sl; v += Math.sin(ang) * sl; pts.push([u, v]); }
    let n = pts.length; while (n > 12 && !pts.slice(0, n).every(([uu, vv]) => Math.abs(vv) < wid / 2 - 10 && uu > 8 && uu < len - 8)) n -= 4;
    curls.push({ pts: pts.slice(0, n), k, side });
  }
  // stems in ink
  A.save(); A.strokeStyle = INK; A.lineCap = 'round'; A.lineJoin = 'round';
  A.lineWidth = 1.7; A.beginPath(); stem.forEach(([u, v], i) => (i ? A.lineTo(...P(u, v)) : A.moveTo(...P(u, v)))); A.stroke();
  A.lineWidth = 1.3;
  for (const c of curls) { A.beginPath(); c.pts.forEach(([u, v], i) => (i ? A.lineTo(...P(u, v)) : A.moveTo(...P(u, v)))); A.stroke(); for (const [u, v] of c.pts) take(...P(u, v), 4); }
  A.restore();
  // curl ends: flowers or bezants (big, coloured)
  curls.forEach((c, i) => {
    const [x, y] = P(...c.pts.at(-1)); const kk = (i + (opts.offset || 0)) % 6;
    take(x, y, 20);
    if (kk === 0) gentian(A, x, y + 12, (R() - 0.5) * 0.6, 1.5);
    else if (kk === 1) poppy(L, x, y, 1.35);
    else if (kk === 2) daisy(L, x, y, 1.35);
    else if (kk === 3) bezant(L, x, y, 7.5);
    else if (kk === 4) strawberry(A, x, y, 1.5);
    else columbine(L, x, y, 1.35);
  });
  // acanthus sheaths where every other curl leaves the stem
  const cols = [[BLUE, BLUE_L], [RED, PINK], [GREEN, GREEN_L]];
  curls.forEach((c, i) => {
    if (i % 2) return;
    const [u0, v0] = c.pts[0], [u1, v1] = c.pts[Math.min(10, c.pts.length - 1)];
    const [x, y] = P(u0, v0);
    acanthusLeaf(L, x, y, dirA(u1 - u0, v1 - v0), Math.min(64, wid * 0.42), Math.min(22, wid * 0.15), cols[(i / 2 + (opts.offset || 0)) % 3], R);
    take(...P(u0 + (u1 - u0) * 0.5, v0 + (v1 - v0) * 0.5), 22);
  });
  // ivy leaves along stems and curls
  const lvs = [];
  for (let i = 6; i < stem.length - 3; i += 6) { const [u, v] = stem[i], [u2, v2] = stem[i + 1]; lvs.push([u, v, dirA(u2 - u, v2 - v) + ((i / 6) % 2 ? 1.25 : -1.25)]); }
  for (const c of curls) for (let i = 7; i < c.pts.length - 8; i += 9) { const [u, v] = c.pts[i], [u2, v2] = c.pts[i + 1]; lvs.push([u, v, dirA(u2 - u, v2 - v) + ((i / 9) % 2 ? 1.2 : -1.2)]); }
  const kinds = ['gold', 'gold', 'gold', 'gold', BLUE, GREEN, 'gold', RED, 'gold', GREEN];
  lvs.forEach(([u, v, a], i) => {
    const [px, py] = P(u, v);
    const sz = 14 + R() * 6;
    const sx = px + Math.cos(a) * 8, sy = py + Math.sin(a) * 8;
    const cx = sx + Math.cos(a) * sz * 0.55, cy = sy + Math.sin(a) * sz * 0.55;
    if (!free(cx, cy, sz * 0.45)) return;
    take(cx, cy, sz * 0.5);
    A.strokeStyle = INK; A.lineWidth = 0.9; A.beginPath(); A.moveTo(px, py); A.quadraticCurveTo(px + Math.cos(a + 0.4) * 5, py + Math.sin(a + 0.4) * 5, sx, sy); A.stroke();
    ivyLeaf(L, sx, sy, a, sz, kinds[(i * 7 + ((R() * 3) | 0)) % kinds.length]);
  });
  // hairline sprigs filling the gaps: tiny spirals ending in a gold dot or a gold leaflet
  const all = [...stem.filter((_, i) => i % 3 === 0), ...curls.flatMap((c) => c.pts.filter((_, i) => i % 5 === 2))];
  for (let t = 0; t < all.length * (opts.sprigs || 2.2); t++) {
    const [u, v] = all[(R() * all.length) | 0];
    const [px, py] = P(u, v);
    let a = R() * Math.PI * 2, x = px, y = py;
    const n = 10 + ((R() * 10) | 0), turn = R() < 0.5 ? 1 : -1, stp = 2.6;
    const pts = [[x, y]];
    for (let i = 0; i < n; i++) { a += turn * (0.12 + i * 0.03); x += Math.cos(a) * stp; y += Math.sin(a) * stp; pts.push([x, y]); }
    const inBox = pts.every(([xx, yy]) => xx > box.x + 3 && xx < box.x + box.w - 3 && yy > box.y + 3 && yy < box.y + box.h - 3);
    if (!inBox) continue;
    const mid = pts[(pts.length / 2) | 0], end = pts.at(-1);
    if (!free(mid[0], mid[1], 7) || !free(end[0], end[1], 6)) continue;
    for (const p of pts.slice(2)) take(p[0], p[1], 3);
    take(end[0], end[1], 6);
    A.strokeStyle = INK; A.lineWidth = 0.75; A.beginPath(); pts.forEach(([xx, yy], i) => (i ? A.lineTo(xx, yy) : A.moveTo(xx, yy))); A.stroke();
    const r = R();
    if (r < 0.55) { const p = new Path2D(); p.arc(end[0], end[1], 3 + R() * 1.2, 0, Math.PI * 2); L.gold(p); A.strokeStyle = 'rgba(43,29,20,0.8)'; A.lineWidth = 0.6; A.stroke(p); }
    else if (r < 0.85) ivyLeaf(L, end[0], end[1], a, 8 + R() * 3, 'gold');
    else { A.fillStyle = r < 0.93 ? BLUE : RED; A.beginPath(); A.arc(end[0], end[1], 2.6, 0, Math.PI * 2); A.fill(); }
  }
}

function columbine(L, x, y, s) {
  const A = L.A;
  A.save(); A.translate(x, y); A.scale(s, s);
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i / 5) * Math.PI * 2;
    A.fillStyle = '#5b4bb0'; A.beginPath(); A.ellipse(Math.cos(a) * 6, Math.sin(a) * 6, 6.5, 3.2, a, 0, Math.PI * 2); A.fill();
    A.strokeStyle = INK; A.lineWidth = 0.6; A.stroke();
    A.strokeStyle = '#5b4bb0'; A.lineWidth = 1.6; A.beginPath(); A.moveTo(Math.cos(a) * 10, Math.sin(a) * 10); A.quadraticCurveTo(Math.cos(a + 0.3) * 15, Math.sin(a + 0.3) * 15, Math.cos(a + 0.6) * 13, Math.sin(a + 0.6) * 13); A.stroke();
  }
  A.fillStyle = WHITE; A.beginPath(); A.arc(0, 0, 3.2, 0, Math.PI * 2); A.fill();
  A.restore();
  const c = new Path2D(); c.arc(x, y, 1.8 * s, 0, Math.PI * 2); L.gold(c);
}

// ---------------------------------------------------------------- bar border
export function barBorder(L, x, y0, y1, w) {
  const A = L.A;
  // a slim bar of raised gold edged in ink, with blue/red segments carrying white filigree
  const bar = new Path2D(); bar.rect(x, y0, w, y1 - y0); L.gold(bar);
  A.strokeStyle = INK; A.lineWidth = 1.2; A.strokeRect(x, y0, w, y1 - y0);
  for (let y = y0 + 40, i = 0; y < y1 - 80; y += 120, i++) {
    const seg = new Path2D(); seg.rect(x + 3, y, w - 6, 70); L.cover(seg);
    A.fillStyle = i % 2 ? RED : BLUE; A.fill(seg);
    A.strokeStyle = WHITE; A.lineWidth = 1; A.beginPath();
    for (let yy = y + 6; yy < y + 66; yy += 12) { A.moveTo(x + w / 2, yy); A.quadraticCurveTo(x + w - 5, yy + 6, x + w / 2, yy + 11); A.moveTo(x + w / 2, yy + 3); A.quadraticCurveTo(x + 5, yy + 9, x + w / 2, yy + 14); }
    A.stroke();
    A.strokeStyle = INK; A.lineWidth = 0.8; A.strokeRect(x + 3, y, w - 6, 70);
  }
  for (let y = y0 + 8; y < y1 - 4; y += 10) {
    const inSeg = ((y - y0 - 40) % 120 + 120) % 120 < 72 && y > y0 + 38 && y < y1 - 10;
    if (!inSeg) L.punch(x + w / 2, y, 2.2, 0.9);
  }
}

// ---------------------------------------------------------------- creatures & bas-de-page
export function bird(L, x, y, s, flip, kind = 'finch') {
  const A = L.A;
  A.save(); A.translate(x, y); A.scale(flip ? -s : s, s);
  // tail
  A.fillStyle = kind === 'finch' ? '#3a2a25' : '#25325e';
  A.beginPath(); A.moveTo(-14, -2); A.lineTo(-30, 4); A.lineTo(-28, 8); A.lineTo(-12, 3); A.fill();
  // body
  const body = kind === 'finch' ? '#b78a5c' : '#2d4fa0';
  A.fillStyle = body; A.beginPath(); A.ellipse(-2, 0, 15, 9, -0.2, 0, Math.PI * 2); A.fill();
  A.fillStyle = kind === 'finch' ? '#f1dfc0' : WHITE; A.beginPath(); A.ellipse(0, 5, 10, 4.5, -0.1, 0, Math.PI); A.fill();
  // wing with a yellow bar
  A.fillStyle = kind === 'finch' ? '#2c2220' : '#1c2f6b'; A.beginPath(); A.ellipse(-5, -1, 10, 5, -0.25, 0, Math.PI * 2); A.fill();
  if (kind === 'finch') { A.fillStyle = '#f2c531'; A.beginPath(); A.ellipse(-4, -1, 8, 1.8, -0.25, 0, Math.PI * 2); A.fill(); }
  // head
  A.fillStyle = kind === 'finch' ? WHITE : '#2d4fa0'; A.beginPath(); A.arc(11, -7, 6.5, 0, Math.PI * 2); A.fill();
  if (kind === 'finch') { A.fillStyle = '#c8261c'; A.beginPath(); A.arc(14, -6, 3.6, 0, Math.PI * 2); A.fill(); A.fillStyle = '#20181a'; A.beginPath(); A.arc(9, -10, 3.5, Math.PI, Math.PI * 2); A.fill(); }
  else { A.fillStyle = '#c8261c'; A.beginPath(); A.arc(14, -4, 2.6, 0, Math.PI * 2); A.fill(); }
  A.fillStyle = '#e9cfa0'; A.beginPath(); A.moveTo(17, -8); A.lineTo(23, -6); A.lineTo(17, -5); A.fill();
  A.fillStyle = INK; A.beginPath(); A.arc(12.5, -8.5, 1.1, 0, Math.PI * 2); A.fill();
  A.strokeStyle = INK; A.lineWidth = 0.9; A.beginPath(); A.ellipse(-2, 0, 15, 9, -0.2, 0, Math.PI * 2); A.stroke();
  A.beginPath(); A.moveTo(-2, 8); A.lineTo(-3, 15); A.moveTo(3, 8); A.lineTo(3, 15); A.stroke();
  A.restore();
}

export function butterfly(L, x, y, s, ang) {
  const A = L.A;
  A.save(); A.translate(x, y); A.rotate(ang); A.scale(s, s);
  for (const side of [-1, 1]) {
    A.fillStyle = '#e07a2e'; A.beginPath(); A.ellipse(side * 10, -6, 11, 8, side * 0.5, 0, Math.PI * 2); A.fill();
    A.fillStyle = '#c8261c'; A.beginPath(); A.ellipse(side * 8, 7, 7, 6, -side * 0.4, 0, Math.PI * 2); A.fill();
    A.fillStyle = '#2b2430'; A.beginPath(); A.ellipse(side * 15, -10, 4, 3, side * 0.5, 0, Math.PI * 2); A.fill();
    A.strokeStyle = INK; A.lineWidth = 0.8; A.beginPath(); A.ellipse(side * 10, -6, 11, 8, side * 0.5, 0, Math.PI * 2); A.stroke(); A.beginPath(); A.ellipse(side * 8, 7, 7, 6, -side * 0.4, 0, Math.PI * 2); A.stroke();
    A.fillStyle = WHITE; A.beginPath(); A.arc(side * 15, -10, 1.2, 0, Math.PI * 2); A.fill();
  }
  A.fillStyle = '#2b2430'; A.beginPath(); A.ellipse(0, 0, 2, 11, 0, 0, Math.PI * 2); A.fill();
  A.strokeStyle = INK; A.lineWidth = 0.8; A.beginPath(); A.moveTo(0, -10); A.quadraticCurveTo(-3, -18, -6, -19); A.moveTo(0, -10); A.quadraticCurveTo(3, -18, 6, -19); A.stroke();
  A.restore();
  for (const side of [-1, 1]) { const p = new Path2D(); const c = Math.cos(ang), sn = Math.sin(ang); const px = side * 9 * s, py = -5 * s; p.arc(x + c * px - sn * py, y + sn * px + c * py, 2.4 * s, 0, Math.PI * 2); L.gold(p); }
}

export function snail(L, x, y, s) {
  const A = L.A;
  A.save(); A.translate(x, y); A.scale(s, s);
  // body
  A.fillStyle = '#cdbfa2'; A.beginPath(); A.moveTo(-26, 0); A.quadraticCurveTo(-10, -6, 18, -3); A.quadraticCurveTo(26, -6, 28, -16); A.lineTo(31, -15); A.quadraticCurveTo(30, -3, 22, 2); A.lineTo(-26, 2); A.fill();
  A.strokeStyle = INK; A.lineWidth = 1; A.stroke();
  A.beginPath(); A.moveTo(26, -12); A.lineTo(24, -26); A.moveTo(29, -13); A.lineTo(33, -25); A.stroke();
  A.fillStyle = INK; A.beginPath(); A.arc(24, -26, 1.6, 0, Math.PI * 2); A.arc(33, -25, 1.6, 0, Math.PI * 2); A.fill();
  // shell: spiral in ochre and brown
  A.fillStyle = '#b5743a'; A.beginPath(); A.arc(0, -16, 16, 0, Math.PI * 2); A.fill();
  A.fillStyle = '#d9a35a'; A.beginPath(); A.arc(-3, -19, 10, 0, Math.PI * 2); A.fill();
  A.strokeStyle = '#5a3418'; A.lineWidth = 1.3; A.beginPath();
  for (let t = 0; t < Math.PI * 5; t += 0.15) { const r = 15 * (1 - t / (Math.PI * 5.4)); const px = Math.cos(t) * r, py = -16 + Math.sin(t) * r; t ? A.lineTo(px, py) : A.moveTo(px, py); }
  A.stroke();
  A.strokeStyle = WHITE; A.lineWidth = 1; A.beginPath(); A.arc(-2, -18, 11, Math.PI * 1.1, Math.PI * 1.5); A.stroke();
  A.restore();
}

function figure(A, x, y, s, tunic, hood, pose = 'stand') {
  // a small marginal shepherd, ink-outlined with flat colour and white highlights
  A.save(); A.translate(x, y); A.scale(s, s);
  A.lineWidth = 1; A.strokeStyle = INK;
  // legs
  A.fillStyle = '#6b4a3a'; A.fillRect(-5, -14, 3.5, 14); A.fillRect(2, -14, 3.5, 14);
  A.fillStyle = '#3a2a22'; A.fillRect(-7, -2, 6, 3); A.fillRect(2, -2, 6, 3);
  // tunic
  A.fillStyle = tunic; A.beginPath(); A.moveTo(-9, -14); A.lineTo(-7, -44); A.quadraticCurveTo(0, -48, 7, -44); A.lineTo(10, -14); A.closePath(); A.fill(); A.stroke();
  A.strokeStyle = 'rgba(255,255,255,0.75)'; A.beginPath(); A.moveTo(-5, -40); A.lineTo(-6, -17); A.moveTo(-1, -42); A.lineTo(-2, -18); A.stroke(); A.strokeStyle = INK;
  A.fillStyle = '#5a3b2a'; A.fillRect(-8, -28, 17, 3);
  // hood & head
  A.fillStyle = hood; A.beginPath(); A.moveTo(-8, -42); A.quadraticCurveTo(0, -38, 8, -42); A.lineTo(6, -52); A.quadraticCurveTo(0, -62, -6, -52); A.closePath(); A.fill(); A.stroke();
  A.fillStyle = '#f0c9a6'; A.beginPath(); A.arc(1, -51, 4.8, 0, Math.PI * 2); A.fill(); A.stroke();
  A.fillStyle = INK; A.beginPath(); A.arc(3, -52, 0.8, 0, Math.PI * 2); A.fill();
  A.restore();
}

function sheep(A, x, y, s, flip) {
  A.save(); A.translate(x, y); A.scale(flip ? -s : s, s);
  A.strokeStyle = INK; A.lineWidth = 1;
  A.fillStyle = '#3a302c'; for (const lx of [-9, -4, 5, 10]) A.fillRect(lx, -9, 2.4, 9);
  A.fillStyle = '#f8f3e6'; A.beginPath();
  for (let i = 0; i < 7; i++) { const a = Math.PI + (i / 6) * Math.PI; A.moveTo(Math.cos(a) * 13 + 4, -14 + Math.sin(a) * 7); A.arc(Math.cos(a) * 13, -14 + Math.sin(a) * 7, 4, 0, Math.PI * 2); }
  A.ellipse(0, -13, 14, 7, 0, 0, Math.PI * 2); A.fill();
  A.beginPath(); A.ellipse(0, -13, 14, 8, 0, 0, Math.PI * 2); A.stroke();
  A.strokeStyle = 'rgba(160,150,140,0.8)'; A.lineWidth = 0.8;
  for (let i = 0; i < 6; i++) { A.beginPath(); A.arc(-8 + i * 3.5, -15 + (i % 2) * 3, 2, 0, Math.PI * 1.4); A.stroke(); }
  A.fillStyle = '#4a3c36'; A.beginPath(); A.ellipse(15, -16, 4.5, 3.2, 0.4, 0, Math.PI * 2); A.fill();
  A.fillStyle = '#e8e0d0'; A.beginPath(); A.ellipse(13, -19, 2, 1.2, -0.6, 0, Math.PI * 2); A.fill();
  A.restore();
}

function dog(A, x, y, s, flip) {
  A.save(); A.translate(x, y); A.scale(flip ? -s : s, s);
  A.strokeStyle = INK; A.lineWidth = 1;
  A.fillStyle = '#efe6d6'; A.beginPath(); A.moveTo(-14, -8); A.quadraticCurveTo(-4, -15, 9, -12); A.lineTo(14, -20); A.lineTo(20, -18); A.lineTo(22, -14); A.lineTo(15, -11); A.lineTo(11, -6); A.lineTo(-12, -5); A.closePath(); A.fill(); A.stroke();
  A.fillStyle = '#6b4a32'; A.beginPath(); A.ellipse(-2, -11, 6, 3, 0, 0, Math.PI * 2); A.fill();
  A.beginPath(); A.moveTo(15, -19); A.lineTo(13, -24); A.lineTo(17, -20); A.fill();
  A.beginPath(); for (const lx of [-11, -7, 6, 10]) { A.moveTo(lx, -6); A.lineTo(lx + 1, 0); } A.stroke();
  A.beginPath(); A.moveTo(-14, -8); A.quadraticCurveTo(-20, -14, -22, -9); A.stroke();
  A.fillStyle = INK; A.beginPath(); A.arc(18, -16, 0.9, 0, Math.PI * 2); A.fill();
  // collar in vermilion with a gold stud
  A.strokeStyle = '#c8261c'; A.lineWidth = 2; A.beginPath(); A.moveTo(12, -17); A.lineTo(14, -11); A.stroke();
  A.restore();
}

function bigCow(L, x, y, s, flip) {
  const A = L.A;
  A.save(); A.translate(x, y); A.scale(flip ? -s : s, s);
  A.strokeStyle = INK; A.lineWidth = 1.1;
  A.fillStyle = '#8a5a3a'; for (const lx of [-20, -14, 12, 18]) { A.fillRect(lx, -16, 4.5, 16); }
  A.fillStyle = '#b9794a'; A.beginPath(); A.moveTo(-26, -34); A.quadraticCurveTo(-4, -42, 20, -36); A.quadraticCurveTo(28, -30, 24, -16); A.lineTo(-24, -16); A.quadraticCurveTo(-30, -24, -26, -34); A.fill(); A.stroke();
  A.fillStyle = '#d9a575'; A.beginPath(); A.ellipse(-6, -32, 14, 4, -0.05, 0, Math.PI * 2); A.fill();
  // head
  A.fillStyle = '#b9794a'; A.beginPath(); A.moveTo(20, -36); A.lineTo(34, -40); A.lineTo(40, -26); A.lineTo(32, -22); A.lineTo(22, -26); A.closePath(); A.fill(); A.stroke();
  A.fillStyle = '#f0e2cc'; A.beginPath(); A.moveTo(28, -39); A.lineTo(38, -29); A.lineTo(35, -25); A.lineTo(30, -34); A.fill();
  A.strokeStyle = '#e8dcc0'; A.lineWidth = 2; A.beginPath(); A.moveTo(28, -40); A.quadraticCurveTo(26, -48, 30, -50); A.moveTo(33, -41); A.quadraticCurveTo(36, -48, 40, -48); A.stroke();
  A.fillStyle = INK; A.beginPath(); A.arc(31, -35, 1.2, 0, Math.PI * 2); A.fill();
  A.strokeStyle = INK; A.lineWidth = 1; A.beginPath(); A.moveTo(-26, -32); A.quadraticCurveTo(-34, -24, -30, -14); A.stroke();
  // collar
  A.strokeStyle = '#c8261c'; A.lineWidth = 2.6; A.beginPath(); A.moveTo(22, -36); A.quadraticCurveTo(25, -28, 24, -24); A.stroke();
  A.restore();
  // a bell of raised gold hanging from the collar
  const bx = x + (flip ? -1 : 1) * 24 * s, by = y - 20 * s;
  const b = new Path2D(); b.moveTo(bx - 4 * s, by + 3 * s); b.quadraticCurveTo(bx - 4 * s, by - 5 * s, bx, by - 5 * s); b.quadraticCurveTo(bx + 4 * s, by - 5 * s, bx + 4 * s, by + 3 * s); b.closePath();
  L.gold(b); A.strokeStyle = INK; A.lineWidth = 0.9; A.stroke(b);
}

function hayCart(L, x, y, s) {
  const A = L.A;
  A.save(); A.translate(x, y); A.scale(s, s);
  A.strokeStyle = INK; A.lineWidth = 1.1;
  // load of hay
  A.fillStyle = '#d8b75a'; A.beginPath(); A.moveTo(-42, -26); A.quadraticCurveTo(-46, -62, -6, -64); A.quadraticCurveTo(34, -64, 30, -26); A.closePath(); A.fill(); A.stroke();
  A.strokeStyle = '#a8862e'; A.lineWidth = 0.9;
  for (let i = 0; i < 9; i++) { A.beginPath(); A.moveTo(-36 + i * 7, -28); A.quadraticCurveTo(-34 + i * 7, -48, -26 + i * 6, -60); A.stroke(); }
  A.fillStyle = '#f0da94'; A.beginPath(); A.ellipse(-14, -50, 16, 7, -0.1, 0, Math.PI * 2); A.fill();
  // body of the cart & wheels
  A.strokeStyle = INK; A.lineWidth = 1.1;
  A.fillStyle = '#7a5236'; A.fillRect(-44, -28, 76, 7); A.strokeRect(-44, -28, 76, 7);
  A.beginPath(); A.moveTo(32, -24); A.lineTo(58, -22); A.stroke();
  for (const wx of [-26, 14]) {
    A.fillStyle = '#6b4a32'; A.beginPath(); A.arc(wx, -12, 12, 0, Math.PI * 2); A.fill(); A.stroke();
    A.fillStyle = '#efe2c4'; A.beginPath(); A.arc(wx, -12, 8.5, 0, Math.PI * 2); A.fill();
    A.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; A.moveTo(wx, -12); A.lineTo(wx + Math.cos(a) * 9, -12 + Math.sin(a) * 9); } A.stroke();
  }
  A.restore();
}

export function basDePage(L, box, R) {
  const A = L.A;
  const { x, y, w } = box; // y = ground line
  // ground: a strip of meadow with tufts, wavy top, flowers
  const g = new Path2D(); g.moveTo(x, y + 18);
  for (let t = 0; t <= w; t += 20) g.quadraticCurveTo(x + t + 10, y - 6 + Math.sin(t * 0.05) * 4, x + t + 20, y + Math.sin(t * 0.03) * 3);
  g.lineTo(x + w, y + 22); g.quadraticCurveTo(x + w / 2, y + 30, x, y + 18); g.closePath();
  L.cover(g);
  A.fillStyle = '#7fb85a'; A.fill(g);
  A.save(); A.clip(g); A.fillStyle = '#4f8f4f'; A.fillRect(x, y + 12, w, 30); A.restore();
  A.strokeStyle = INK; A.lineWidth = 1; A.stroke(g);
  A.strokeStyle = '#3d7a44'; A.lineWidth = 1.2;
  for (let t = 8; t < w; t += 13) { const tx = x + t, ty = y + 2 + Math.sin(t * 0.03) * 3; A.beginPath(); A.moveTo(tx, ty); A.lineTo(tx - 3, ty - 9); A.moveTo(tx, ty); A.lineTo(tx + 2, ty - 10); A.moveTo(tx, ty); A.lineTo(tx + 5, ty - 7); A.stroke(); }
  for (let t = 24; t < w; t += 46) { const u = R(); if (u < 0.4) daisy(L, x + t, y - 4, 0.6); else if (u < 0.7) gentian(A, x + t, y + 4, (R() - 0.5) * 0.4, 0.75); else poppy(L, x + t, y - 3, 0.5); }
  // the shepherd with his crook and dog, the flock, a cow with a bell, the hay-cart
  const sx = x + w * 0.1, k = 2.1;
  L.over(sx - 30, y - 150, 120, 160, () => {
    figure(L.A, sx, y + 3, k, '#2a52b0', '#c0281e');
    const B = L.A; B.strokeStyle = '#5a3b24'; B.lineWidth = 3.2; B.beginPath(); B.moveTo(sx + 16 * k, y + 4); B.lineTo(sx + 14 * k, y - 62 * k); B.arc(sx + 14 * k + 7, y - 62 * k, 7, Math.PI, Math.PI * 2.1); B.stroke();
  });
  L.over(sx + 62 * k - 60, y - 70, 120, 80, () => dog(L.A, sx + 62 * k, y + 5, k * 0.95, false));
  for (const [dx, dy, sc, fl] of [[118, 5, 0.92, false], [152, 8, 0.85, true], [186, 4, 0.9, false]]) L.over(sx + dx * k - 50, y - 60, 100, 75, () => sheep(L.A, sx + dx * k, y + dy, k * sc, fl));
  L.over(x + w * 0.66 - 110, y - 120, 220, 135, () => bigCow(L, x + w * 0.66, y + 6, k * 0.95, true));
  L.over(x + w * 0.88 - 100, y - 130, 230, 145, () => hayCart(L, x + w * 0.88, y + 6, k * 0.82));
}
