// «Món» sprite atlas: every standing thing of the world map, painted procedurally with Canvas 2D
// (gouache-like flat masses, warm light from the upper left, blue-violet shadows) and packed into
//   data/atlas.webp + data/atlas.json   (sprites: name → [x, y, w, h], all anchored bottom-centre)
//   data/sky.webp                        the ring of towering cumulus that sits on the horizon
// usage: node scripts/propostes/mon/atlas.mjs [debugDir]
import sharp from 'sharp';
import { createCanvas } from '@napi-rs/canvas';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { OUT, rng, hash2, vnoise } from './lib.mjs';

const DEBUG = process.argv[2];
mkdirSync(OUT, { recursive: true });
const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);

// ───────────────────────── palette ─────────────────────────
const C = {
  light: '#fff3c4',
  rockLit: '#f8eee2', rockLit2: '#eedfd8', rockMid: '#d3c4d6', rockSh: '#9997d0', rockSh2: '#7c7fbe', rockDeep: '#5f64a8',
  snowLit: '#ffffff', snowSh: '#c3d1f5', snowSh2: '#a6baee',
  alpLit: '#bfd870', alpLit2: '#a5cc62', alpSh: '#62a27c', alpSh2: '#4f8f78',
  meadowLit: '#bcd96a', meadow: '#93c95b', meadowSh: '#5fae5a', meadowDeep: '#4a9468',
  firLit: '#5cab62', fir: '#37805a', firSh: '#22604c', firDeep: '#184a42',
  leafLit: '#b5dc62', leaf: '#77bd56', leafSh: '#3f8f58', leafDeep: '#2c7458',
  trunk: '#7a5a3c', trunkSh: '#56405a',
  wallLit: '#fbefcf', wall: '#ecd9b0', wallSh: '#b9a5b4', stone: '#d9cbb6', stoneSh: '#9d94b8',
  roofLit: '#d9694a', roof: '#c4553a', roofSh: '#8f3f4a', slate: '#7f88ab', slateSh: '#5c6392',
  window: '#5a4352', door: '#7a4f38',
  cloudLit: '#ffffff', cloudWarm: '#fffaf0', cloudSh: '#b7c6ee', cloudSh2: '#93a8e0',
  ink: '#4a3323',
};
const rgba = (hexc, a = 1) => { const n = parseInt(hexc.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

// ───────────────────────── drawing helpers ─────────────────────────
function poly(ctx, pts) { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); }
function blobPath(ctx, pts) { // smooth closed curve through the midpoints
  const n = pts.length; ctx.beginPath();
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (!i) ctx.moveTo(mx, my); else ctx.quadraticCurveTo(a[0], a[1], mx, my); }
  const a = pts[0], b = pts[1]; ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); ctx.closePath();
}
function blob(ctx, cx, cy, rx, ry, R, wob = 0.18, n = 9, rot = 0) {
  const pts = []; for (let i = 0; i < n; i++) { const a = (i / n) * TAU + rot, k = 1 + (R() - 0.5) * 2 * wob; pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]); }
  blobPath(ctx, pts);
}
function jagLine(a, b, n, amp, R) { // noisy polyline from a to b (exclusive of b)
  const out = [], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
  for (let i = 0; i < n; i++) { const t = i / n, k = i ? (R() - 0.5) * 2 * amp : 0; out.push([a[0] + dx * t + nx * k, a[1] + dy * t + ny * k]); }
  return out;
}
function hatch(ctx, x0, y0, x1, y1, ang, n, len, wid, cols, alpha, R) { // loose brush strokes inside the current clip
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const x = lerp(x0, x1, R()), y = lerp(y0, y1, R()), a = ang + (R() - 0.5) * 0.5, l = len * (0.5 + R());
    ctx.strokeStyle = rgba(cols[(R() * cols.length) | 0], alpha * (0.5 + R() * 0.5)); ctx.lineWidth = wid * (0.5 + R());
    ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * l / 2, y - Math.sin(a) * l / 2); ctx.lineTo(x + Math.cos(a) * l / 2, y + Math.sin(a) * l / 2); ctx.stroke();
  }
}
function fadeBottom(ctx, w, h, from, R, wob = 0) { // let the foot of a sprite melt into the painted ground
  ctx.save(); ctx.globalCompositeOperation = 'destination-out';
  const g = ctx.createLinearGradient(0, from, 0, h); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.75, 'rgba(0,0,0,0.9)'); g.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.fillStyle = g;
  if (wob) { ctx.beginPath(); ctx.moveTo(0, h); for (let x = 0; x <= w; x += 12) ctx.lineTo(x, from - R() * wob); ctx.lineTo(w, h); ctx.closePath(); ctx.fill(); } else ctx.fillRect(0, from, w, h - from);
  ctx.restore();
}
function grain(ctx, w, h, seed, amt = 0.07) { // gouache grain: a little value noise on the paint, never on the alpha
  const im = ctx.getImageData(0, 0, w, h), d = im.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4; if (!d[o + 3]) continue;
    const n = (vnoise(x / 2.3, y / 2.3, seed) - 0.5) * 0.6 + (vnoise(x / 9, y / 5, seed + 1) - 0.5) * 0.9 + (hash2(x, y, seed + 2) - 0.5) * 0.35;
    const k = 1 + n * amt * 2;
    d[o] = clamp(d[o] * k, 0, 255); d[o + 1] = clamp(d[o + 1] * k, 0, 255); d[o + 2] = clamp(d[o + 2] * (k + n * amt * 0.5), 0, 255);
  }
  ctx.putImageData(im, 0, 0);
}

// ───────────────────────── mountains ─────────────────────────
// klass: 0 green shoulders with a rocky head, 1 bare rock with snow streaks, 2 snow-capped, 'h' round wooded hill
function tinyFir(ctx, x, y, s, lit) {
  ctx.fillStyle = lit ? C.fir : C.firSh; ctx.beginPath(); ctx.moveTo(x, y - s * 2.3); ctx.lineTo(x + s * 0.8, y); ctx.lineTo(x - s * 0.8, y); ctx.closePath(); ctx.fill();
  ctx.fillStyle = lit ? C.firLit : C.fir; ctx.beginPath(); ctx.moveTo(x, y - s * 2.3); ctx.lineTo(x - s * 0.1, y); ctx.lineTo(x - s * 0.8, y); ctx.closePath(); ctx.fill();
}
function cone(ctx, R, o) {
  const { x, top, B, hl, hr, klass, far } = o, H = B - top, hill = klass === 'h';
  const jag = hill ? 0.004 : klass === 0 ? 0.016 : 0.028;
  const n = hill ? 9 : 13;
  const flank = (xb, side) => { // base → apex
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, p = hill ? Math.sin(t * Math.PI / 2) ** 0.85 : Math.pow(t, 1.12) * (1 - 0.1 * Math.sin(t * Math.PI));
      const k = i && i < n ? (R() - 0.5) * 2 * jag * H * (hill ? 1 : 0.5 + t) : 0;
      pts.push([lerp(xb, x, hill ? t ** 1.25 : t) + k * side * 0.8 + (i && i < n ? (R() - 0.5) * H * jag : 0), B - H * p + k * 0.6]);
    }
    return pts;
  };
  const L = flank(x - hl, -1), Rr = flank(x + hr, 1).reverse();
  // spine: from the apex down to the foot, zigzagging to the right
  const spine = [[x, top]]; const sx = x + (hr - hl) * 0.12 + (R() - 0.3) * hl * 0.3; const sn = hill ? 4 : 7;
  for (let i = 1; i <= sn; i++) { const t = i / sn; spine.push([lerp(x, sx, t) + (i < sn ? (i % 2 ? 1 : -0.6) * H * (hill ? 0.03 : 0.05) * (0.5 + R()) * (0.4 + t) : 0), top + H * t]); }
  const litPts = [[x - hl, B], ...L.slice(1, -1), ...spine];
  const shPts = [...spine, [x + hr, B], ...Rr.slice(1, -1).reverse()];
  const whole = [...L, ...Rr.slice(1)];
  const tint = far ? 0.22 : 0;
  // zone lines (jagged): green below yg, snow above ys
  const yg = hill ? top - 10 : top + H * (klass === 0 ? 0.36 : klass === 1 ? 0.64 : 0.76) + (R() - 0.5) * H * 0.06;
  const ys = klass === 2 ? top + H * (0.4 + R() * 0.12) : -1e3;
  const zone = (y0, amp, below) => { // polygon covering everything below (or above) a jagged horizontal
    const pts = []; const x0 = x - hl - 20, x1 = x + hr + 20, m = 18;
    for (let i = 0; i <= m; i++) { const t = i / m; pts.push([lerp(x0, x1, t), y0 + (R() - 0.5) * 2 * amp + (i % 2 ? amp * 0.7 : -amp * 0.5)]); }
    return below ? [...pts, [x1, B + 20], [x0, B + 20]] : [...pts, [x1, top - 30], [x0, top - 30]];
  };
  const zg = zone(yg, H * 0.035, true), zs = zone(ys, H * 0.06, false);
  const face = (polyPts, lit) => {
    ctx.save(); poly(ctx, polyPts); ctx.clip();
    ctx.fillStyle = hill ? (lit ? C.meadowLit : C.meadowSh) : lit ? C.rockLit : C.rockSh; ctx.fillRect(0, 0, 4096, 4096);
    if (!hill) { // rock texture
      const g = ctx.createLinearGradient(0, top, 0, B); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, lit ? rgba(C.rockMid, 0.3) : rgba(C.rockDeep, 0.3)); ctx.fillStyle = g; ctx.fillRect(0, 0, 4096, 4096);
      hatch(ctx, x - hl, top, x + hr, B, lit ? 2.05 : 1.05, 50, H * 0.2, H * 0.022, lit ? [C.rockLit2, C.rockMid, '#ffffff', '#ffffff'] : [C.rockSh2, C.rockDeep, '#b0aee0'], 0.45, R);
    }
    // green shoulders
    ctx.save(); poly(ctx, zg); ctx.clip();
    ctx.fillStyle = hill ? (lit ? C.meadowLit : C.meadowSh) : lit ? C.alpLit : C.alpSh; ctx.fillRect(0, 0, 4096, 4096);
    hatch(ctx, x - hl, yg, x + hr, B, lit ? 2.05 : 1.05, 46, H * 0.16, H * 0.03, lit ? [C.alpLit2, '#d6e486', C.meadow] : [C.alpSh2, C.meadowDeep, '#6fae84'], 0.5, R);
    ctx.restore();
    // snow
    if (klass === 2) { ctx.save(); poly(ctx, zs); ctx.clip(); ctx.fillStyle = lit ? C.snowLit : C.snowSh; ctx.fillRect(0, 0, 4096, 4096);
      hatch(ctx, x - hl, top, x + hr, ys, lit ? 2.05 : 1.05, 16, H * 0.14, H * 0.018, lit ? ['#e3ebfb'] : [C.snowSh2, '#d7e1fa'], 0.6, R); ctx.restore(); }
    if (klass === 2 || klass === 1) { // snow tongues in the gullies below the cap / streaks on bare rock
      const k = klass === 2 ? 7 : 5;
      for (let i = 0; i < k; i++) {
        const t = klass === 2 ? 0.44 + R() * 0.24 : 0.06 + R() * 0.3, yy = top + H * t, half = lerp(0, lit ? hl : hr, t) * 0.8, xx = lit ? x - R() * half : x + R() * half + 4;
        const l = H * (0.06 + R() * 0.1), a = lit ? 2.0 : 1.15;
        ctx.fillStyle = lit ? C.snowLit : C.snowSh; ctx.beginPath(); ctx.moveTo(xx, yy); ctx.lineTo(xx + Math.cos(a) * l + H * 0.025, yy + Math.sin(a) * l); ctx.lineTo(xx + Math.cos(a) * l * 0.8 - H * 0.03, yy + Math.sin(a) * l * 0.75); ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();
  };
  face(litPts, true);
  face(shPts, false);
  // ribs: thin shadow wedges on the lit face, reflected-light facets on the shadow face
  if (!hill) {
    ctx.save(); poly(ctx, litPts); ctx.clip();
    for (let i = 0; i < 4; i++) {
      const t = 0.12 + R() * 0.55, a = [lerp(x, x - hl, t * (0.25 + R() * 0.5)), top + H * t], l = H * (0.14 + R() * 0.2);
      const b = [a[0] - l * 0.18 + (R() - 0.5) * l * 0.2, a[1] + l], c = [a[0] + l * (0.16 + R() * 0.12), a[1] + l * (0.75 + R() * 0.3)];
      const below = a[1] > yg; ctx.fillStyle = rgba(below ? C.alpSh : a[1] < ys ? C.snowSh : C.rockMid, 0.85);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo((a[0] + b[0]) / 2 - l * 0.04, (a[1] + b[1]) / 2); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    ctx.save(); poly(ctx, shPts); ctx.clip();
    for (let i = 0; i < 3; i++) {
      const t = 0.15 + R() * 0.5, a = [lerp(x, x + hr, t * (0.3 + R() * 0.5)), top + H * t], l = H * (0.14 + R() * 0.16);
      const below = a[1] > yg; ctx.fillStyle = rgba(below ? '#7fb890' : a[1] < ys ? '#dbe5fb' : '#aaa6da', 0.7);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(a[0] + l * 0.02, a[1] + l); ctx.lineTo(a[0] - l * (0.12 + R() * 0.1), a[1] + l * 0.8); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  // forest clumps on the lower slopes
  ctx.save(); poly(ctx, whole); ctx.clip();
  const rows = hill ? 6 : klass === 0 ? 5 : 3;
  for (let r = 0; r < rows; r++) {
    const ty = hill ? 0.3 + r * 0.115 : (klass === 0 ? 0.52 : 0.72) + r * (klass === 0 ? 0.085 : 0.075), yy = top + H * ty;
    const half0 = lerp(0, hl, ty) + 8, half1 = lerp(0, hr, ty) + 8, m = Math.round((half0 + half1) / (H * 0.035));
    for (let i = 0; i < m; i++) {
      const xx = x - half0 + (i + R()) * ((half0 + half1) / m), lit = xx < lerp(x, sx, ty);
      const dens = hill ? (lit ? 0.42 : 0.85) : lit ? 0.4 + r * 0.14 : 0.7 + r * 0.1;
      if (R() > dens) continue;
      tinyFir(ctx, xx, yy + R() * H * 0.05, H * (0.016 + R() * 0.012) * (hill ? 1.25 : 1), lit);
    }
  }
  ctx.restore();
  // warm rim on the sunny ridge, a cool line where the shadow face meets the sky
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.strokeStyle = rgba(C.light, hill ? 0.55 : 0.9); ctx.lineWidth = Math.max(1.5, H * 0.012); ctx.beginPath(); L.slice(Math.floor(n * 0.25)).forEach(([px, py], i) => (i ? ctx.lineTo(px, py + 1) : ctx.moveTo(px, py + 1))); ctx.stroke();
  if (!hill) { ctx.strokeStyle = rgba(C.rockDeep, 0.5); ctx.lineWidth = Math.max(1, H * 0.006); ctx.beginPath(); spine.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py))); ctx.stroke(); }
  if (tint) { ctx.save(); ctx.globalCompositeOperation = 'source-atop'; poly(ctx, whole); ctx.fillStyle = rgba('#b9c9f0', tint); ctx.fill(); ctx.restore(); }
}
function mountain(klass, v) {
  const w = 496, h = 368, cv = createCanvas(w, h), ctx = cv.getContext('2d'), R = rng(1000 + v * 77 + (klass === 'h' ? 5 : klass) * 1009);
  const B = h - 2, hill = klass === 'h';
  const full = h - 14;
  const mainH = full * (hill ? 0.8 + R() * 0.18 : 0.86 + R() * 0.13), mx = w * (0.36 + R() * 0.28);
  // companions behind (paler), drawn first
  const k = hill ? 1 + ((R() * 2) | 0) : 2 + ((R() * 2) | 0);
  const comps = [];
  for (let i = 0; i < k; i++) {
    const side = i % 2 ? 1 : -1, cx = clamp(mx + side * w * (0.17 + R() * 0.15) * (i > 1 ? 1.5 : 1), w * 0.16, w * 0.84), ch = mainH * (0.52 + R() * 0.3) * (i > 1 ? 0.75 : 1);
    comps.push({ x: cx, top: B - ch, B, hl: Math.min(cx - 6, ch * (hill ? 1.25 : 0.8) * (0.9 + R() * 0.3)), hr: Math.min(w - 6 - cx, ch * (hill ? 1.3 : 0.85) * (0.9 + R() * 0.3)), klass: klass === 2 && ch < full * 0.55 ? 1 : klass, far: true });
  }
  comps.sort((a, b) => a.top - b.top);
  for (const c of comps) cone(ctx, R, c);
  cone(ctx, R, { x: mx, top: B - mainH, B, hl: Math.min(mx - 6, mainH * 0.86 * (0.9 + R() * 0.25)), hr: Math.min(w - 6 - mx, mainH * 0.92 * (0.9 + R() * 0.25)), klass });
  // a fringe of firs along the foot so the mountain grows out of the woods
  for (let i = 0; i < 60; i++) { const xx = 10 + R() * (w - 20), a = ctx.getImageData(xx | 0, B - 12, 1, 1).data[3]; if (a > 200 && R() < 0.75) tinyFir(ctx, xx, B - R() * 9, mainH * (0.02 + R() * 0.012), R() < 0.4); }
  fadeBottom(ctx, w, h, h - 20, R, 8);
  grain(ctx, w, h, 300 + v + (hill ? 50 : klass * 10), hill ? 0.05 : 0.06);
  return cv;
}

// round wooded hills: soft mounds, no spine, sun on the upper left
function mound(ctx, R, cx, B, rw, rh, far) {
  const pts = [], n = 12;
  for (let i = 0; i <= n; i++) { const a = Math.PI * (1 - i / n), k = 1 + (R() - 0.5) * 0.16; pts.push([cx + Math.cos(a) * rw * (1 + (R() - 0.5) * 0.04), B - Math.pow(Math.sin(a), 0.75) * rh * k]); }
  const path = () => { ctx.beginPath(); ctx.moveTo(pts[0][0], B + 4); for (let i = 0; i < n; i++) { const a = pts[i], b = pts[i + 1]; ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); } ctx.lineTo(pts[n][0], B + 4); ctx.closePath(); };
  ctx.save(); path(); ctx.fillStyle = C.meadow; ctx.fill(); ctx.clip();
  ctx.fillStyle = C.meadowSh; blob(ctx, cx + rw * 0.5, B - rh * 0.22, rw * 0.7, rh * 0.8, R, 0.12, 10); ctx.fill();
  ctx.fillStyle = rgba(C.meadowDeep, 0.8); blob(ctx, cx + rw * 0.78, B - rh * 0.05, rw * 0.45, rh * 0.55, R, 0.12, 10); ctx.fill();
  ctx.fillStyle = C.meadowLit; blob(ctx, cx - rw * 0.3, B - rh * 0.72, rw * 0.62, rh * 0.42, R, 0.14, 10); ctx.fill();
  ctx.fillStyle = rgba('#d9e88a', 0.8); blob(ctx, cx - rw * 0.36, B - rh * 0.86, rw * 0.36, rh * 0.18, R, 0.14, 9); ctx.fill();
  hatch(ctx, cx - rw, B - rh * 1.1, cx + rw, B, 2.3, 40, rh * 0.3, rh * 0.04, ['#d6e486', C.meadowLit, C.meadowSh, '#4f9f5a'], 0.4, R);
  // woods: a few clumps of firs, thicker on the shady side
  const clumps = 4 + ((R() * 3) | 0);
  for (let c = 0; c < clumps; c++) {
    const ccx = cx + (R() - 0.3) * rw * 1.5, ccy = B - rh * (0.08 + R() * 0.6), cr = rw * (0.14 + R() * 0.2), m = Math.round(10 + cr * 0.5);
    const firs = []; for (let i = 0; i < m; i++) { const a = R() * TAU, d = Math.sqrt(R()) * cr; firs.push([ccx + Math.cos(a) * d * 1.5, ccy + Math.sin(a) * d * 0.6]); }
    firs.sort((a, b) => a[1] - b[1]);
    for (const [fx, fy] of firs) tinyFir(ctx, fx, fy, rh * (0.034 + R() * 0.02), fx < cx + rw * 0.1);
  }
  ctx.restore();
  ctx.strokeStyle = rgba(C.light, 0.7); ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.beginPath(); for (let i = 1; i < n * 0.55; i++) { const a = pts[i], b = pts[i + 1]; if (i === 1) ctx.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 1.5); else ctx.quadraticCurveTo(a[0], a[1] + 1.5, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 1.5); } ctx.stroke();
  if (far) { ctx.save(); ctx.globalCompositeOperation = 'source-atop'; path(); ctx.fillStyle = rgba('#b9d6e0', 0.25); ctx.fill(); ctx.restore(); }
}
function hill(v) {
  const w = 496, h = 248, cv = createCanvas(w, h), ctx = cv.getContext('2d'), R = rng(1700 + v * 31), B = h - 2;
  const mainH = (h - 16) * (0.78 + R() * 0.2), mx = w * (0.4 + R() * 0.2);
  if (v !== 1) mound(ctx, R, w * (v % 2 ? 0.26 : 0.74), B, w * 0.24, mainH * (0.5 + R() * 0.2), true);
  if (v > 1) mound(ctx, R, w * (v % 2 ? 0.76 : 0.2), B, w * 0.2, mainH * (0.4 + R() * 0.15), true);
  mound(ctx, R, mx, B, Math.min(mx, w - mx) - 8, mainH, false);
  fadeBottom(ctx, w, h, h - 16, R, 6);
  grain(ctx, w, h, 350 + v, 0.05);
  return cv;
}

// ───────────────────────── trees ─────────────────────────
function fir(v) {
  const w = [112, 128, 168][v], h = 224, cv = createCanvas(w, h), ctx = cv.getContext('2d'), R = rng(40 + v);
  const one = (cx, base, H, wd) => {
    ctx.fillStyle = C.trunk; ctx.fillRect(cx - wd * 0.07, base - H * 0.14, wd * 0.14, H * 0.14);
    ctx.fillStyle = C.trunkSh; ctx.fillRect(cx, base - H * 0.14, wd * 0.07, H * 0.14);
    const tiers = 5;
    for (let i = 0; i < tiers; i++) {
      const t = i / tiers, y1 = base - H * 0.1 - (H * 0.9) * t * 0.86, hw = wd * 0.5 * (1 - t * 0.78), th = H * 0.34 * (1 - t * 0.35), y0 = y1 - th, tipx = cx + (R() - 0.5) * 2;
      const shape = () => { ctx.beginPath(); ctx.moveTo(tipx, y0); ctx.quadraticCurveTo(cx + hw * 0.5, y0 + th * 0.55, cx + hw, y1 - th * 0.06); ctx.lineTo(cx + hw * 0.62, y1 - th * 0.02); ctx.lineTo(cx + hw * 0.38, y1 + th * 0.09); ctx.lineTo(cx + hw * 0.1, y1); ctx.lineTo(cx - hw * 0.16, y1 + th * 0.1); ctx.lineTo(cx - hw * 0.45, y1); ctx.lineTo(cx - hw * 0.7, y1 + th * 0.06); ctx.lineTo(cx - hw, y1 - th * 0.06); ctx.quadraticCurveTo(cx - hw * 0.5, y0 + th * 0.55, tipx, y0); ctx.closePath(); };
      shape(); ctx.fillStyle = C.firSh; ctx.fill();
      ctx.save(); shape(); ctx.clip();
      ctx.fillStyle = C.fir; ctx.beginPath(); ctx.moveTo(tipx + hw * 0.1, y0 - 2); ctx.lineTo(cx + hw * 0.22, y1 + th); ctx.lineTo(cx - hw * 1.2, y1 + th); ctx.lineTo(cx - hw * 1.2, y0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = C.firLit; ctx.beginPath(); ctx.moveTo(tipx - 1, y0 + th * 0.12); ctx.lineTo(cx - hw * 0.25, y1 - th * 0.2); ctx.lineTo(cx - hw * 0.52, y1 - th * 0.02); ctx.lineTo(cx - hw * 1.1, y1 - th * 0.1); ctx.lineTo(cx - hw * 0.6, y0 + th * 0.5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = rgba('#8cc46e', 0.75); ctx.beginPath(); ctx.ellipse(cx - hw * 0.5, y1 - th * 0.3, hw * 0.2, th * 0.09, -0.5, 0, TAU); ctx.fill();
      ctx.fillStyle = rgba(C.firDeep, 0.8); ctx.beginPath(); ctx.moveTo(cx + hw * 0.1, y1 - th * 0.02); ctx.lineTo(cx + hw * 0.95, y1 - th * 0.1); ctx.lineTo(cx + hw * 0.5, y1 - th * 0.4); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  };
  if (v === 0) one(w / 2, h - 4, h - 10, w * 0.82);
  if (v === 1) one(w / 2, h - 4, h * 0.86, w * 0.92);
  if (v === 2) { one(w * 0.68, h - 8, h * 0.7, w * 0.5); one(w * 0.36, h - 4, h - 12, w * 0.58); }
  grain(ctx, w, h, 60 + v, 0.06);
  return cv;
}
function crown(ctx, R, cx, cy, rx, ry, pal = [C.leafDeep, C.leafSh, C.leaf, C.leafLit]) { // a puffy, cel-shaded mass of leaves
  const bumps = []; const n = 9;
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU + R() * 0.4, k = 0.62 + R() * 0.2; bumps.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k, Math.min(rx, ry) * (0.42 + R() * 0.18)]); }
  bumps.push([cx, cy, Math.min(rx, ry) * 0.75]);
  const all = (dx, dy, k) => { ctx.beginPath(); for (const [x, y, r] of bumps) { ctx.moveTo(x + dx + r * k, y + dy); ctx.arc(x + dx, y + dy, r * k, 0, TAU); } };
  all(0, 0, 1); ctx.fillStyle = pal[0]; ctx.fill();
  ctx.save(); all(0, 0, 1); ctx.clip();
  all(-rx * 0.1, -ry * 0.12, 0.98); ctx.fillStyle = pal[1]; ctx.fill();
  all(-rx * 0.2, -ry * 0.24, 0.86); ctx.fillStyle = pal[2]; ctx.fill();
  ctx.fillStyle = pal[3];
  for (const [x, y, r] of bumps) if (x < cx + rx * 0.25 && y < cy + ry * 0.2) { ctx.beginPath(); ctx.ellipse(x - rx * 0.24, y - ry * 0.3, r * 0.55, r * 0.42, -0.5, 0, TAU); ctx.fill(); }
  ctx.fillStyle = rgba(pal[0], 0.6); for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.ellipse(cx + (R() - 0.2) * rx, cy + (R() - 0.1) * ry, rx * 0.09, ry * 0.05, 0.4, 0, TAU); ctx.fill(); }
  ctx.restore();
}
function trunk(ctx, cx, base, tw, th) { ctx.fillStyle = C.trunk; ctx.beginPath(); ctx.moveTo(cx - tw * 0.7, base); ctx.lineTo(cx - tw * 0.4, base - th); ctx.lineTo(cx + tw * 0.4, base - th); ctx.lineTo(cx + tw * 0.7, base); ctx.closePath(); ctx.fill(); ctx.fillStyle = C.trunkSh; ctx.beginPath(); ctx.moveTo(cx + tw * 0.05, base); ctx.lineTo(cx + tw * 0.05, base - th); ctx.lineTo(cx + tw * 0.4, base - th); ctx.lineTo(cx + tw * 0.7, base); ctx.closePath(); ctx.fill(); }
function leafTree(v) {
  const w = 176, h = 184, cv = createCanvas(w, h), ctx = cv.getContext('2d'), R = rng(70 + v);
  trunk(ctx, w / 2, h - 4, 11, 58);
  if (v === 0) crown(ctx, R, w / 2, h * 0.42, w * 0.44, h * 0.38);
  else { crown(ctx, R, w * 0.6, h * 0.5, w * 0.32, h * 0.28); crown(ctx, R, w * 0.42, h * 0.38, w * 0.36, h * 0.32, [C.leafDeep, '#4a9a55', '#86c55a', '#c3e068']); }
  grain(ctx, w, h, 80 + v, 0.05); return cv;
}
function poplar(v) {
  const w = v ? 208 : 88, h = 240, cv = createCanvas(w, h), ctx = cv.getContext('2d'), R = rng(90 + v);
  const one = (cx, H, rw) => { trunk(ctx, cx, h - 4, 7, H * 0.2); crown(ctx, R, cx, h - 4 - H * 0.56, rw, H * 0.46, [C.leafDeep, '#4f9f58', '#8cc85c', '#c6e36c']); };
  if (!v) one(w / 2, h - 12, w * 0.27); else { one(w * 0.8, h * 0.74, 21); one(w * 0.2, h * 0.82, 22); one(w * 0.5, h - 12, 24); }
  grain(ctx, w, h, 95 + v, 0.05); return cv;
}
function bush() { const w = 144, h = 96, cv = createCanvas(w, h), ctx = cv.getContext('2d'), R = rng(99); crown(ctx, R, w / 2, h * 0.56, w * 0.44, h * 0.4); grain(ctx, w, h, 99, 0.05); return cv; }
function rock(v) {
  const w = 176, h = 128, cv = createCanvas(w, h), ctx = cv.getContext('2d'), R = rng(120 + v);
  const one = (cx, base, rw, rh) => {
    const top = [[cx - rw, base], [cx - rw * 0.86, base - rh * 0.6], [cx - rw * 0.4, base - rh], [cx + rw * 0.3, base - rh * 0.92], [cx + rw * 0.85, base - rh * 0.5], [cx + rw, base]];
    poly(ctx, top); ctx.fillStyle = C.rockSh; ctx.fill();
    poly(ctx, [top[0], top[1], top[2], [cx - rw * 0.05, base - rh * 0.55], [cx - rw * 0.2, base]]); ctx.fillStyle = C.rockLit2; ctx.fill();
    poly(ctx, [top[1], top[2], top[3], [cx - rw * 0.05, base - rh * 0.55]]); ctx.fillStyle = C.rockLit; ctx.fill();
    ctx.fillStyle = rgba(C.rockDeep, 0.5); poly(ctx, [[cx + rw * 0.3, base], [cx + rw * 0.5, base - rh * 0.5], [cx + rw, base]]); ctx.fill();
  };
  if (v) { one(w * 0.68, h - 6, w * 0.24, h * 0.42); one(w * 0.36, h - 4, w * 0.3, h * 0.72); } else one(w * 0.5, h - 4, w * 0.4, h * 0.78);
  ctx.fillStyle = C.meadowSh; for (let i = 0; i < 14; i++) { const x = 14 + R() * (w - 28); ctx.beginPath(); ctx.moveTo(x - 5, h - 2); ctx.lineTo(x, h - 10 - R() * 8); ctx.lineTo(x + 5, h - 2); ctx.fill(); }
  grain(ctx, w, h, 125 + v, 0.07); return cv;
}

// ───────────────────────── houses and villages ─────────────────────────
// A house seen three-quarter: the long wall faces us (lit), the gable end turns to the right (shadow).
function house(ctx, R, x, base, w, wallH, o = {}) {
  const d = o.depth ?? w * 0.32, rise = d * 0.42, roofH = o.roofH ?? wallH * 0.75, slate = o.slate, ov = w * 0.06;
  const wall = o.stone ? C.stone : C.wallLit, wallSh = o.stone ? C.stoneSh : C.wallSh;
  // gable end (right, in shadow)
  poly(ctx, [[x + w, base], [x + w + d, base - rise], [x + w + d, base - rise - wallH], [x + w + d / 2, base - rise / 2 - wallH - roofH], [x + w, base - wallH]]); ctx.fillStyle = wallSh; ctx.fill();
  // front wall
  ctx.fillStyle = wall; ctx.fillRect(x, base - wallH, w, wallH);
  ctx.fillStyle = rgba(C.wall, 0.9); ctx.fillRect(x, base - wallH * 0.3, w, wallH * 0.3);
  // roof plane facing us
  poly(ctx, [[x - ov, base - wallH + 2], [x + w + ov * 0.4, base - wallH + 2], [x + w + d / 2 + ov * 0.3, base - rise / 2 - wallH - roofH], [x + d / 2 - ov, base - rise / 2 - wallH - roofH]]);
  ctx.fillStyle = slate ? C.slate : C.roof; ctx.fill();
  ctx.save(); ctx.clip();
  ctx.fillStyle = slate ? '#98a0c0' : C.roofLit; ctx.fillRect(x - ov, base - wallH - roofH - rise, w * 0.55, roofH * 0.6 + rise);
  ctx.strokeStyle = rgba(slate ? C.slateSh : C.roofSh, 0.5); ctx.lineWidth = Math.max(1, w * 0.02);
  for (let i = 1; i < 4; i++) { const yy = base - wallH - (roofH + rise / 2) * (i / 4); ctx.beginPath(); ctx.moveTo(x - ov, yy); ctx.lineTo(x + w + d, yy); ctx.stroke(); }
  ctx.restore();
  // eave shadow under the roof
  ctx.fillStyle = rgba(C.rockSh2, 0.45); ctx.fillRect(x, base - wallH + 2, w, Math.max(2, wallH * 0.1));
  // windows + door
  ctx.fillStyle = C.window; const nw = Math.max(1, Math.round(w / (wallH * 0.75))), ww = Math.max(2.5, wallH * 0.2), wh = ww * 1.25;
  for (let i = 0; i < nw; i++) { const wx = x + (w / nw) * (i + 0.5) - ww / 2; if (o.door && i === ((nw / 2) | 0)) { ctx.fillStyle = C.door; ctx.fillRect(wx - ww * 0.15, base - wh * 1.5, ww * 1.3, wh * 1.5); ctx.fillStyle = C.window; } else ctx.fillRect(wx, base - wallH * 0.62, ww, wh); }
  ctx.fillStyle = rgba(C.window, 0.7); ctx.fillRect(x + w + d * 0.36, base - rise * 0.5 - wallH * 0.62, ww * 0.7, wh);
  // chimney
  if (o.chimney !== false) { const cx = x + w * (0.25 + R() * 0.5) + d * 0.3, cy = base - wallH - roofH * 0.72 - rise * 0.3; ctx.fillStyle = C.stone; ctx.fillRect(cx, cy - wallH * 0.3, w * 0.09, wallH * 0.36); ctx.fillStyle = C.stoneSh; ctx.fillRect(cx + w * 0.05, cy - wallH * 0.3, w * 0.04, wallH * 0.36); }
  return [x + w * 0.5 + d * 0.3, base - wallH - roofH - rise * 0.3];
}
function tower(ctx, R, x, base, w, H, o = {}) { // bell tower: square stone shaft, pyramid roof
  const d = w * 0.45, rise = d * 0.42, roofH = o.roofH ?? w * 0.9;
  poly(ctx, [[x + w, base], [x + w + d, base - rise], [x + w + d, base - rise - H], [x + w, base - H]]); ctx.fillStyle = C.stoneSh; ctx.fill();
  ctx.fillStyle = o.wall ?? C.stone; ctx.fillRect(x, base - H, w, H);
  ctx.fillStyle = rgba('#ffffff', 0.35); ctx.fillRect(x, base - H, w * 0.4, H);
  ctx.fillStyle = C.window; // belfry openings
  const bw = w * 0.22, bh = w * 0.42, by = base - H + w * 0.3;
  for (const fx of [0.22, 0.58]) { ctx.beginPath(); ctx.moveTo(x + w * fx, by + bh); ctx.lineTo(x + w * fx, by + bw / 2); ctx.arc(x + w * fx + bw / 2, by + bw / 2, bw / 2, Math.PI, 0); ctx.lineTo(x + w * fx + bw, by + bh); ctx.closePath(); ctx.fill(); }
  ctx.fillStyle = rgba(C.window, 0.7); ctx.fillRect(x + w + d * 0.35, by - rise * 0.5 + 2, bw * 0.7, bh * 0.9);
  if (o.clock) { ctx.fillStyle = '#fff8e0'; ctx.beginPath(); ctx.arc(x + w / 2, by + bh + w * 0.5, w * 0.2, 0, TAU); ctx.fill(); ctx.strokeStyle = C.window; ctx.lineWidth = 1.5; ctx.stroke(); }
  // roof
  const ax = x + (w + d) / 2, ay = base - H - rise / 2 - roofH;
  poly(ctx, [[x - w * 0.08, base - H], [x + w + w * 0.04, base - H], [ax, ay]]); ctx.fillStyle = o.slate ? C.slate : C.roof; ctx.fill();
  poly(ctx, [[x + w + w * 0.04, base - H], [x + w + d + w * 0.06, base - H - rise], [ax, ay]]); ctx.fillStyle = o.slate ? C.slateSh : C.roofSh; ctx.fill();
  poly(ctx, [[x - w * 0.08, base - H], [x + w * 0.4, base - H], [ax, ay]]); ctx.fillStyle = o.slate ? '#98a0c0' : C.roofLit; ctx.fill();
  ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax, ay - w * 0.3); ctx.moveTo(ax - w * 0.1, ay - w * 0.2); ctx.lineTo(ax + w * 0.1, ay - w * 0.2); ctx.stroke();
}
function plot(ctx, R, w, h, B, rx, ry) { // the patch of trodden ground and garden a village stands on
  ctx.save(); blob(ctx, w / 2, B - ry * 0.7, rx, ry, R, 0.08, 14); ctx.fillStyle = rgba('#f0deb0', 0.92); ctx.fill(); ctx.clip();
  ctx.fillStyle = rgba('#dcc892', 0.8); for (let i = 0; i < 12; i++) { ctx.beginPath(); ctx.ellipse(w / 2 + (R() - 0.5) * rx * 1.8, B - ry * 0.7 + (R() - 0.5) * ry * 1.6, rx * 0.12, ry * 0.07, 0, 0, TAU); ctx.fill(); }
  ctx.fillStyle = rgba(C.meadow, 0.9); for (let i = 0; i < 9; i++) { ctx.beginPath(); ctx.ellipse(w / 2 + (R() - 0.5) * rx * 2, B - ry * 0.7 + (R() - 0.5) * ry * 1.9, rx * 0.16, ry * 0.12, 0, 0, TAU); ctx.fill(); }
  ctx.restore();
}
function smallTree(ctx, R, x, base, s) { trunk(ctx, x, base, s * 0.16, s * 0.5); crown(ctx, R, x, base - s * 0.85, s * 0.55, s * 0.55); }
function settlement(kind, v) {
  const dims = { hamlet: [288, 192], village: [432, 288], town: [512, 320], puigcerda: [640, 400], chapel: [240, 192] }[kind];
  const [w, h] = dims, cv = createCanvas(w, h), ctx = cv.getContext('2d'), R = rng(200 + v * 13 + kind.length * 101), B = h - 6;
  const u = h / 100; // unit
  const items = []; // [baseY, drawFn] painter's order
  const H = (x, base, hw, wallH, o) => items.push([base, () => house(ctx, R, x, base, hw, wallH, o)]);
  const T = (x, base, s) => items.push([base, () => smallTree(ctx, R, x, base, s)]);
  if (kind === 'hamlet') {
    plot(ctx, R, w, h, B, w * 0.44, h * 0.2);
    const s = 1 + R() * 0.1;
    H(w * 0.16, B - 18 * u, 30 * u * s, 17 * u, { door: true, slate: v === 2 });
    H(w * 0.5, B - 6 * u, 36 * u * s, 20 * u, { door: true, roofH: 17 * u });
    if (v === 1) H(w * 0.34, B - 30 * u, 24 * u, 14 * u, { stone: true });
    T(w * 0.1, B - 8 * u, 22 * u); T(w * 0.9, B - 14 * u, 26 * u); if (v !== 1) T(w * 0.42, B - 26 * u, 20 * u);
  } else if (kind === 'chapel') {
    plot(ctx, R, w, h, B, w * 0.4, h * 0.16);
    H(w * 0.2, B - 8 * u, 44 * u, 22 * u, { door: true, stone: true, chimney: false, roofH: 18 * u });
    items.push([B - 9 * u, () => tower(ctx, R, w * 0.2 - 2 * u, B - 9 * u, 13 * u, 44 * u, { roofH: 14 * u })]);
    T(w * 0.84, B - 10 * u, 30 * u);
  } else if (kind === 'village') {
    plot(ctx, R, w, h, B, w * 0.46, h * 0.2);
    const n = 7 + v;
    for (let i = 0; i < n; i++) { const row = i % 3, x = w * (0.08 + ((i * 0.618 + R() * 0.12) % 1) * 0.66), base = B - (4 + row * 13 + R() * 4) * u; H(x, base, (17 + R() * 9) * u, (10 + R() * 4) * u, { door: R() < 0.6, slate: R() < 0.12, stone: R() < 0.25 }); }
    const tx = w * [0.46, 0.3, 0.6][v];
    H(tx + 8 * u, B - 30 * u, 26 * u, 13 * u, { stone: true, chimney: false });
    items.push([B - 31 * u, () => tower(ctx, R, tx, B - 31 * u, 9 * u, 38 * u, { roofH: 11 * u, slate: v === 1 })]);
    for (let i = 0; i < 6; i++) T(w * (0.05 + R() * 0.9), B - (2 + R() * 34) * u, (11 + R() * 6) * u);
  } else if (kind === 'town') {
    plot(ctx, R, w, h, B, w * 0.47, h * 0.2);
    for (let i = 0; i < 15; i++) { const row = i % 4, x = w * (0.05 + ((i * 0.618 + R() * 0.1) % 1) * 0.74), base = B - (3 + row * 10.5 + R() * 4) * u; H(x, base, (14 + R() * 9) * u, (9 + R() * 5) * u, { door: R() < 0.6, slate: R() < (v ? 0.5 : 0.1), stone: R() < 0.25 }); }
    const tx = w * (v ? 0.36 : 0.56);
    H(tx + 7 * u, B - 38 * u, 28 * u, 13 * u, { stone: true, chimney: false });
    items.push([B - 39 * u, () => tower(ctx, R, tx, B - 39 * u, 9 * u, 40 * u, { roofH: 13 * u, slate: !!v })]);
    for (let i = 0; i < 8; i++) T(w * (0.04 + R() * 0.92), B - (2 + R() * 40) * u, (9 + R() * 5) * u);
  } else { // Puigcerdà: the town on its hill, the old bell tower, the lake at its feet
    // hill
    ctx.save(); blob(ctx, w * 0.54, B - 12 * u, w * 0.43, 24 * u, R, 0.05, 14); ctx.fillStyle = C.meadow; ctx.fill(); ctx.clip();
    ctx.fillStyle = C.meadowLit; ctx.beginPath(); ctx.ellipse(w * 0.4, B - 24 * u, w * 0.34, 14 * u, -0.1, 0, TAU); ctx.fill();
    ctx.fillStyle = C.meadowSh; ctx.beginPath(); ctx.ellipse(w * 0.86, B - 4 * u, w * 0.26, 12 * u, -0.2, 0, TAU); ctx.fill();
    ctx.restore();
    plot(ctx, R, w + 40 * u, h, B - 14 * u, w * 0.34, 14 * u);
    for (let i = 0; i < 26; i++) { const row = i % 5, x = w * (0.2 + ((i * 0.618 + R() * 0.08) % 1) * 0.58), base = B - (13 + row * 8.2 + R() * 3) * u; H(x, base, (10 + R() * 7) * u, (7 + R() * 4.5) * u, { door: R() < 0.5, slate: R() < 0.3, stone: R() < 0.2 }); }
    H(w * 0.6, B - 46 * u, 22 * u, 11 * u, { stone: true, chimney: false, slate: true });
    items.push([B - 44 * u, () => tower(ctx, R, w * 0.47, B - 44 * u, 8.5 * u, 40 * u, { roofH: 7 * u, slate: true, clock: true })]);
    for (let i = 0; i < 12; i++) T(w * (0.14 + R() * 0.8), B - (10 + R() * 40) * u, (6 + R() * 4) * u);
    // lake
    items.push([B + 1, () => {
      ctx.save(); blob(ctx, w * 0.2, B - 7.5 * u, w * 0.17, 6.5 * u, R, 0.06, 12); ctx.fillStyle = '#3f8a70'; ctx.fill();
      blob(ctx, w * 0.2, B - 8 * u, w * 0.16, 5.8 * u, R, 0.05, 12); ctx.fillStyle = '#58aee6'; ctx.fill(); ctx.clip();
      ctx.fillStyle = '#8fd0f4'; ctx.beginPath(); ctx.ellipse(w * 0.16, B - 9.5 * u, w * 0.1, 2.6 * u, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.6; for (let i = 0; i < 7; i++) { const x = w * (0.08 + R() * 0.24), y = B - (4 + R() * 8) * u; ctx.beginPath(); ctx.moveTo(x - 7, y); ctx.lineTo(x + 7, y); ctx.stroke(); }
      ctx.restore();
      smallTree(ctx, R, w * 0.045, B - 5 * u, 8 * u); smallTree(ctx, R, w * 0.36, B - 3 * u, 7 * u);
    }]);
  }
  items.sort((a, b) => a[0] - b[0]);
  for (const [, f] of items) f();
  grain(ctx, w, h, 220 + v, 0.05);
  return cv;
}

// ───────────────────────── pastoral life ─────────────────────────
function cow(ctx, R, x, base, s, flip, coat) {
  ctx.save(); ctx.translate(x, base); ctx.scale(flip ? -s : s, s);
  const body = coat, sh = '#7d6a9a';
  ctx.fillStyle = C.ink; for (const lx of [-13, -8, 8, 13]) ctx.fillRect(lx - 1.6, -10, 3.2, 10);
  ctx.fillStyle = body; ctx.beginPath(); ctx.ellipse(0, -16, 19, 10, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = rgba(sh, 0.45); ctx.beginPath(); ctx.ellipse(1, -11.5, 17, 5, 0, 0, Math.PI); ctx.fill();
  if (coat === '#fbf3e4') { ctx.fillStyle = '#8a5a3c'; ctx.beginPath(); ctx.ellipse(-5, -18, 6, 4.5, 0.3, 0, TAU); ctx.ellipse(9, -14, 5, 4, -0.2, 0, TAU); ctx.fill(); }
  // head, lowered to graze
  ctx.fillStyle = body; ctx.beginPath(); ctx.ellipse(21, -11, 6.5, 5, 0.6, 0, TAU); ctx.fill();
  ctx.fillStyle = '#f6d9c8'; ctx.beginPath(); ctx.ellipse(24.5, -7.5, 3.2, 2.6, 0.6, 0, TAU); ctx.fill();
  ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(21.5, -12.5, 0.9, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#fff6dc'; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.moveTo(17, -15); ctx.lineTo(15.5, -19); ctx.stroke();
  ctx.strokeStyle = C.ink; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-18.5, -18); ctx.quadraticCurveTo(-23, -14, -21, -7); ctx.stroke();
  ctx.restore();
}
function cows(v) {
  const w = 256, h = 128, cv = createCanvas(w, h), ctx = cv.getContext('2d'), R = rng(400 + v);
  ctx.fillStyle = rgba(C.meadowSh, 0.5); for (let i = 0; i < 16; i++) { const x = 14 + R() * (w - 28), y = h - 4 - R() * 34; ctx.beginPath(); ctx.moveTo(x - 4, y); ctx.lineTo(x, y - 7); ctx.lineTo(x + 4, y); ctx.fill(); }
  if (v === 0) { cow(ctx, R, 150, h - 42, 1.5, true, '#b98a62'); cow(ctx, R, 80, h - 8, 1.9, false, '#fbf3e4'); cow(ctx, R, 196, h - 12, 1.7, true, '#c9a078'); }
  else { cow(ctx, R, 78, h - 40, 1.5, false, '#c9a078'); cow(ctx, R, 170, h - 10, 1.95, true, '#b98a62'); }
  grain(ctx, w, h, 410 + v, 0.04); return cv;
}
function sheepOne(ctx, x, base, s, flip) {
  ctx.save(); ctx.translate(x, base); ctx.scale(flip ? -s : s, s);
  ctx.fillStyle = C.ink; ctx.fillRect(-6, -6, 2.4, 6); ctx.fillRect(4, -6, 2.4, 6);
  ctx.fillStyle = '#c9cdea'; ctx.beginPath(); for (const [bx, by, r] of [[-6, -10, 6], [0, -13, 7], [6, -10, 6], [0, -8, 7]]) { ctx.moveTo(bx + r, by); ctx.arc(bx, by, r, 0, TAU); } ctx.fill();
  ctx.fillStyle = '#fffdf4'; ctx.beginPath(); for (const [bx, by, r] of [[-7, -11.5, 5.4], [-1, -14.5, 6.4], [5, -11.5, 5.2], [-1.5, -9.5, 6]]) { ctx.moveTo(bx + r, by); ctx.arc(bx, by, r, 0, TAU); } ctx.fill();
  ctx.fillStyle = '#5a4352'; ctx.beginPath(); ctx.ellipse(12.5, -9, 3.6, 3, 0.5, 0, TAU); ctx.fill();
  ctx.restore();
}
function sheep(v) {
  const w = 256, h = 120, cv = createCanvas(w, h), ctx = cv.getContext('2d'), R = rng(430 + v);
  const pts = []; const n = v ? 6 : 9;
  for (let i = 0; i < n; i++) pts.push([24 + ((i * 0.618 + R() * 0.1) % 1) * (w - 48), h - 6 - R() * 62]);
  pts.sort((a, b) => a[1] - b[1]);
  for (const [x, y] of pts) sheepOne(ctx, x, y, 1.25 + (y / h) * 0.5, R() < 0.5);
  grain(ctx, w, h, 440 + v, 0.03); return cv;
}
function hay(v) {
  const w = 208, h = 112, cv = createCanvas(w, h), ctx = cv.getContext('2d'), R = rng(450 + v);
  const stack = (cx, base, r) => { // conical haystack
    ctx.fillStyle = '#b8894e'; ctx.beginPath(); ctx.moveTo(cx - r, base); ctx.quadraticCurveTo(cx - r * 0.95, base - r * 1.2, cx, base - r * 1.75); ctx.quadraticCurveTo(cx + r * 0.95, base - r * 1.2, cx + r, base); ctx.closePath(); ctx.fill();
    ctx.save(); ctx.clip(); ctx.fillStyle = '#ecd27c'; ctx.beginPath(); ctx.ellipse(cx - r * 0.4, base - r * 0.8, r * 0.72, r * 1.3, 0.1, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fbeeb0'; ctx.beginPath(); ctx.ellipse(cx - r * 0.55, base - r * 1.0, r * 0.3, r * 0.75, 0.15, 0, TAU); ctx.fill();
    ctx.strokeStyle = rgba('#a87a44', 0.55); ctx.lineWidth = 1.3; for (let i = 0; i < 9; i++) { const x = cx + (R() - 0.5) * r * 1.6, y = base - R() * r * 1.3; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (R() - 0.5) * 3, y + 9); ctx.stroke(); }
    ctx.restore();
  };
  const bale = (cx, base, r) => { ctx.fillStyle = '#c59a56'; ctx.beginPath(); ctx.ellipse(cx + r * 0.5, base - r, r * 0.55, r, 0, 0, TAU); ctx.fill(); ctx.fillRect(cx - r * 0.5, base - r * 2, r, r * 2); ctx.fillStyle = '#ecd27c'; ctx.beginPath(); ctx.ellipse(cx - r * 0.5, base - r, r * 0.55, r, 0, 0, TAU); ctx.fill(); ctx.strokeStyle = '#b8894e'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.ellipse(cx - r * 0.5, base - r, r * 0.3, r * 0.55, 0, 0, TAU); ctx.stroke(); };
  if (v === 0) { stack(w * 0.66, h - 20, 26); stack(w * 0.34, h - 5, 34); }
  else { bale(w * 0.26, h - 22, 15); bale(w * 0.72, h - 16, 16); bale(w * 0.46, h - 4, 19); }
  grain(ctx, w, h, 455 + v, 0.05); return cv;
}
function sign() {
  const w = 96, h = 128, cv = createCanvas(w, h), ctx = cv.getContext('2d');
  ctx.fillStyle = '#8a6844'; ctx.fillRect(w / 2 - 4, 22, 8, h - 26); ctx.fillStyle = '#5f4a5c'; ctx.fillRect(w / 2 + 1, 22, 3, h - 26);
  const arrow = (y, dir, c) => { ctx.fillStyle = c; ctx.beginPath(); if (dir > 0) { ctx.moveTo(w / 2 - 14, y); ctx.lineTo(w - 20, y); ctx.lineTo(w - 6, y + 10); ctx.lineTo(w - 20, y + 20); ctx.lineTo(w / 2 - 14, y + 20); } else { ctx.moveTo(w / 2 + 14, y); ctx.lineTo(20, y); ctx.lineTo(6, y + 10); ctx.lineTo(20, y + 20); ctx.lineTo(w / 2 + 14, y + 20); } ctx.closePath(); ctx.fill(); ctx.fillStyle = 'rgba(90,67,82,0.45)'; ctx.fillRect(dir > 0 ? w / 2 - 6 : 26, y + 8, 34, 2.5); };
  arrow(28, 1, '#f6e6bc'); arrow(56, -1, '#ecd7a4');
  ctx.fillStyle = C.meadowSh; for (const x of [34, 44, 56, 64]) { ctx.beginPath(); ctx.moveTo(x - 5, h - 2); ctx.lineTo(x, h - 13); ctx.lineTo(x + 5, h - 2); ctx.fill(); }
  return cv;
}

// ───────────────────────── clouds ─────────────────────────
function cumulus(ctx, R, cx, base, W, Hh, o = {}) {
  // bubbles: a flat-footed heap, then towers of shrinking bubbles
  const b = [];
  const n = Math.round(5 + W / 70);
  for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, r = Hh * (0.17 + 0.15 * Math.sin(t * Math.PI) + R() * 0.06); b.push([cx - W / 2 + W * t, base - r * 0.8, r]); }
  const towers = o.towers ?? 2 + ((R() * 2) | 0);
  for (let k = 0; k < towers; k++) {
    let x = cx + (R() - 0.5) * W * 0.5, y = base - Hh * 0.3, r = Hh * (0.22 + R() * 0.09); const top = base - Hh * (0.66 + R() * 0.34);
    while (y - r > top && r > 5) { b.push([x, y, r]); for (const s of [-1, 1]) if (R() < 0.8) b.push([x + s * r * (0.75 + R() * 0.35), y + r * (0.15 + R() * 0.5), r * (0.5 + R() * 0.22)]); y -= r * (0.7 + R() * 0.2); x += (R() - 0.45) * r * 0.8; r *= 0.74 + R() * 0.16; }
    b.push([x, y, r]); b.push([x - r * 0.8, y + r * 0.5, r * 0.6]); b.push([x + r * 0.85, y + r * 0.6, r * 0.55]);
  }
  // cauliflower: every big bubble sprouts smaller ones around its crown
  const min = Math.max(20, Hh * 0.1);
  for (let pass = 0; pass < 2; pass++) for (const [x, y, r] of [...b]) {
    if (r < min * (1 + pass * 0.7)) continue;
    const k = pass ? 2 : 3 + ((R() * 2) | 0);
    for (let i = 0; i < k; i++) { const a = -Math.PI * (0.08 + 0.84 * ((i + R() * 0.8) / k)), rr = r * (0.42 + R() * 0.2); b.push([x + Math.cos(a) * r * 0.74, y + Math.sin(a) * r * 0.7, rr]); }
  }
  const all = () => { ctx.beginPath(); for (const [x, y, r] of b) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); } ctx.rect(cx - W / 2, base - Hh * 0.16, W, Hh * 0.16); };
  const mixHex = (h1, h2, t) => { const a = parseInt(h1.slice(1), 16), c = parseInt(h2.slice(1), 16), f = (sh) => Math.round(lerp((a >> sh) & 255, (c >> sh) & 255, t)); return `rgb(${f(16)},${f(8)},${f(0)})`; };
  ctx.save();
  all(); ctx.fillStyle = C.cloudLit; ctx.fill(); ctx.clip();
  // each bubble keeps its own lilac crescent on the side turned away from the sun (deeper towards the base)
  for (const [x, y, r] of b) {
    const t = clamp((base - y) / Hh * 1.25);
    ctx.fillStyle = mixHex(C.cloudSh, '#eff3fd', t); ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(x - r * 0.09, y - r * 0.15, r * 0.94, 0, TAU); ctx.fillStyle = C.cloudLit; ctx.fill();
  }
  // the flat base stays in shadow
  const g = ctx.createLinearGradient(0, base - Hh * 0.34, 0, base); g.addColorStop(0, rgba(C.cloudSh, 0)); g.addColorStop(0.6, rgba(C.cloudSh, 0.8)); g.addColorStop(1, rgba(C.cloudSh2, 0.95)); ctx.fillStyle = g; ctx.fillRect(cx - W, base - Hh * 0.34, W * 2, Hh * 0.34);
  ctx.restore();
}
function cloud(v) {
  const w = 512, h = 288, cv = createCanvas(w, h), ctx = cv.getContext('2d'), R = rng(500 + v * 7);
  cumulus(ctx, R, w / 2, h - 10, w * (0.6 + R() * 0.16), h * (0.66 + v * 0.09), { towers: 2 + (v % 2) });
  // soften the flat base
  ctx.save(); ctx.globalCompositeOperation = 'destination-out'; const g = ctx.createLinearGradient(0, h - 44, 0, h - 6); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)'); ctx.fillStyle = g; ctx.fillRect(0, h - 44, w, 44); ctx.restore();
  return cv;
}
function mist(v) {
  const w = 384, h = 192, cv = createCanvas(w, h), ctx = cv.getContext('2d'), R = rng(520 + v);
  for (let i = 0; i < 16; i++) {
    const x = w * (0.2 + R() * 0.6), y = h * (0.42 + R() * 0.36), r = h * (0.2 + R() * 0.22);
    const g = ctx.createRadialGradient(x - r * 0.15, y - r * 0.2, r * 0.1, x, y, r); g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.55, 'rgba(244,247,253,0.7)'); g.addColorStop(1, 'rgba(226,233,248,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
  return cv;
}
function smoke() {
  const w = 64, h = 160, cv = createCanvas(w, h), ctx = cv.getContext('2d'), R = rng(540);
  for (let i = 0; i < 9; i++) { const t = i / 8, x = w / 2 + Math.sin(t * 5) * 8 * t, y = h - 8 - t * (h - 30), r = 4 + t * 13; const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(255,255,255,${0.75 * (1 - t * 0.8)})`); g.addColorStop(1, 'rgba(240,240,252,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); }
  return cv;
}
function bird(v) {
  const w = 96, h = 48, cv = createCanvas(w, h), ctx = cv.getContext('2d');
  ctx.strokeStyle = '#4b4f86'; ctx.lineWidth = 4.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath();
  if (v) { ctx.moveTo(8, 30); ctx.quadraticCurveTo(28, 20, 48, 28); ctx.quadraticCurveTo(68, 20, 88, 30); } else { ctx.moveTo(10, 10); ctx.quadraticCurveTo(34, 12, 48, 30); ctx.quadraticCurveTo(62, 12, 86, 10); }
  ctx.stroke(); return cv;
}

// ───────────────────────── the traveller and the dog ─────────────────────────
function traveller(dir, f) { // dir: 'D' towards us, 'U' away, 'S' to the right; f: 0 stand, 1/2 steps
  const w = 144, h = 208, cv = createCanvas(w, h), ctx = cv.getContext('2d');
  const bob = f ? -3 : 0, cx = w / 2, G = h - 6;
  const skin = '#f7cfa6', skinSh = '#d99f86', hat = '#f6dc8a', hatSh = '#cfa95e', coat = '#3f79c4', coatSh = '#2b5596', coatLit = '#6ea3e0', pack = '#d8493a', packSh = '#a1323a', packLit = '#f0705a', trous = '#7a5a48', trousSh = '#5a4352', boot = '#4a3323';
  const leg = (x, lift, fwd) => { // a short, sturdy leg with a boot
    ctx.fillStyle = trous; ctx.beginPath(); ctx.roundRect(x - 9, G - 48 + bob, 18, 36 - lift, 6); ctx.fill();
    ctx.fillStyle = trousSh; ctx.beginPath(); ctx.roundRect(x + 1, G - 48 + bob, 8, 36 - lift, 4); ctx.fill();
    ctx.fillStyle = boot; ctx.beginPath(); ctx.roundRect(x - 10 + fwd, G - 16 - lift, 21 + Math.abs(fwd) * 0.6, 14, 6); ctx.fill();
  };
  const staff = (x, top, bottom) => { ctx.strokeStyle = '#8a6844'; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x + 2, bottom); ctx.stroke(); ctx.strokeStyle = '#c9a070'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - 1.5, top + 2); ctx.lineTo(x + 0.5, bottom - 2); ctx.stroke(); };
  const hand = (x, y) => { ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(x, y, 7, 0, TAU); ctx.fill(); };
  if (dir === 'S') {
    const sw = f === 1 ? 1 : f === 2 ? -1 : 0;
    // far leg, far arm
    ctx.save(); ctx.globalAlpha = 1; leg(cx - 4 - sw * 13, sw < 0 ? 5 : 0, -sw * 4); ctx.restore();
    // backpack behind (to the left)
    ctx.fillStyle = packSh; ctx.beginPath(); ctx.roundRect(cx - 44, G - 116 + bob, 34, 56, 12); ctx.fill();
    ctx.fillStyle = pack; ctx.beginPath(); ctx.roundRect(cx - 44, G - 116 + bob, 28, 50, 12); ctx.fill();
    ctx.fillStyle = packLit; ctx.beginPath(); ctx.roundRect(cx - 40, G - 112 + bob, 14, 16, 6); ctx.fill();
    ctx.fillStyle = '#f3e3b8'; ctx.beginPath(); ctx.roundRect(cx - 46, G - 126 + bob, 34, 14, 7); ctx.fill(); // bedroll
    leg(cx + 2 + sw * 13, sw > 0 ? 5 : 0, sw * 4 + 3);
    // body
    ctx.fillStyle = coat; ctx.beginPath(); ctx.roundRect(cx - 22, G - 112 + bob, 42, 70, 16); ctx.fill();
    ctx.fillStyle = coatSh; ctx.beginPath(); ctx.roundRect(cx - 22, G - 62 + bob, 42, 20, 9); ctx.fill();
    ctx.fillStyle = coatLit; ctx.beginPath(); ctx.roundRect(cx + 4, G - 106 + bob, 12, 36, 6); ctx.fill();
    ctx.fillStyle = packSh; ctx.fillRect(cx - 12, G - 110 + bob, 7, 40); // strap
    // head
    ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(cx + 2, G - 136 + bob, 27, 0, TAU); ctx.fill();
    ctx.fillStyle = skinSh; ctx.beginPath(); ctx.ellipse(cx - 12, G - 128 + bob, 13, 17, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#6b4a36'; ctx.beginPath(); ctx.ellipse(cx - 13, G - 134 + bob, 14, 20, 0.15, 0, TAU); ctx.fill(); // hair at the nape
    ctx.fillStyle = C.ink; ctx.beginPath(); ctx.ellipse(cx + 17, G - 137 + bob, 3, 4.5, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#f2a48e'; ctx.beginPath(); ctx.ellipse(cx + 14, G - 126 + bob, 6, 3.5, 0, 0, TAU); ctx.fill();
    // hat
    ctx.fillStyle = hatSh; ctx.beginPath(); ctx.ellipse(cx + 3, G - 153 + bob, 44, 11, -0.06, 0, TAU); ctx.fill();
    ctx.fillStyle = hat; ctx.beginPath(); ctx.ellipse(cx + 3, G - 156 + bob, 43, 9.5, -0.06, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(cx, G - 167 + bob, 22, 17, 0, Math.PI, 0); ctx.lineTo(cx + 22, G - 158 + bob); ctx.lineTo(cx - 22, G - 158 + bob); ctx.fill();
    ctx.fillStyle = pack; ctx.fillRect(cx - 22, G - 163 + bob, 44, 6);
    // near arm with the staff, swinging
    const ax = cx + 14 + sw * 8;
    staff(ax + 10, G - 150 + bob, G - 2);
    ctx.strokeStyle = coat; ctx.lineWidth = 14; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(cx + 2, G - 100 + bob); ctx.lineTo(ax + 8, G - 82 + bob); ctx.stroke();
    hand(ax + 10, G - 82 + bob);
  } else {
    const back = dir === 'U', l = f === 1 ? 6 : 0, r = f === 2 ? 6 : 0;
    if (!back) staff(cx - 40, G - 150 + bob, G - 2);
    if (back) staff(cx + 40, G - 150 + bob, G - 2);
    leg(cx - 12, l, 0); leg(cx + 12, r, 0);
    // body
    ctx.fillStyle = coat; ctx.beginPath(); ctx.roundRect(cx - 28, G - 112 + bob, 56, 70, 18); ctx.fill();
    ctx.fillStyle = coatSh; ctx.beginPath(); ctx.roundRect(cx + 6, G - 108 + bob, 22, 66, 12); ctx.fill();
    ctx.fillStyle = coatLit; ctx.beginPath(); ctx.roundRect(cx - 24, G - 104 + bob, 12, 34, 6); ctx.fill();
    // arms
    ctx.strokeStyle = coat; ctx.lineWidth = 14; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx - 26, G - 100 + bob); ctx.lineTo(cx - 38, G - 78 + bob + (back ? 6 : 0) - l * 0.6); ctx.stroke();
    ctx.strokeStyle = coatSh; ctx.beginPath(); ctx.moveTo(cx + 26, G - 100 + bob); ctx.lineTo(cx + 38, G - 78 + bob + (back ? 0 : 6) - r * 0.6); ctx.stroke();
    hand(cx - 39, G - 76 + bob + (back ? 6 : 0) - l * 0.6); hand(cx + 39, G - 76 + bob + (back ? 0 : 6) - r * 0.6);
    if (back) { // the red backpack, seen whole
      ctx.fillStyle = '#f3e3b8'; ctx.beginPath(); ctx.roundRect(cx - 30, G - 124 + bob, 60, 15, 7.5); ctx.fill();
      ctx.fillStyle = '#d9c38e'; ctx.beginPath(); ctx.roundRect(cx + 6, G - 124 + bob, 24, 15, 7.5); ctx.fill();
      ctx.fillStyle = pack; ctx.beginPath(); ctx.roundRect(cx - 25, G - 112 + bob, 50, 58, 14); ctx.fill();
      ctx.fillStyle = packSh; ctx.beginPath(); ctx.roundRect(cx + 5, G - 108 + bob, 20, 54, 10); ctx.fill();
      ctx.fillStyle = packLit; ctx.beginPath(); ctx.roundRect(cx - 20, G - 106 + bob, 13, 22, 6); ctx.fill();
      ctx.fillStyle = packSh; ctx.beginPath(); ctx.roundRect(cx - 15, G - 78 + bob, 30, 18, 6); ctx.fill();
      ctx.fillStyle = '#f6dc8a'; ctx.fillRect(cx - 3, G - 74 + bob, 6, 5);
    } else { // straps and a belt
      ctx.fillStyle = pack; ctx.fillRect(cx - 19, G - 112 + bob, 8, 44); ctx.fillStyle = packSh; ctx.fillRect(cx + 11, G - 112 + bob, 8, 44);
      ctx.fillStyle = '#f3e3b8'; ctx.beginPath(); ctx.roundRect(cx - 34, G - 126 + bob, 68, 12, 6); ctx.fill();
      ctx.fillStyle = trousSh; ctx.fillRect(cx - 27, G - 56 + bob, 54, 6);
    }
    // head
    ctx.fillStyle = back ? '#6b4a36' : skin; ctx.beginPath(); ctx.arc(cx, G - 136 + bob, 28, 0, TAU); ctx.fill();
    if (!back) {
      ctx.fillStyle = skinSh; ctx.beginPath(); ctx.ellipse(cx + 15, G - 130 + bob, 11, 17, -0.2, 0, TAU); ctx.fill();
      ctx.fillStyle = C.ink; ctx.beginPath(); ctx.ellipse(cx - 10, G - 134 + bob, 3.2, 4.8, 0, 0, TAU); ctx.ellipse(cx + 10, G - 134 + bob, 3.2, 4.8, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#f2a48e'; ctx.beginPath(); ctx.ellipse(cx - 17, G - 124 + bob, 6, 3.6, 0, 0, TAU); ctx.ellipse(cx + 17, G - 124 + bob, 6, 3.6, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#a8553f'; ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(cx, G - 124 + bob, 5, 0.2, Math.PI - 0.2); ctx.stroke();
    } else { ctx.fillStyle = '#56392c'; ctx.beginPath(); ctx.ellipse(cx + 12, G - 130 + bob, 13, 20, -0.2, 0, TAU); ctx.fill(); }
    // hat
    ctx.fillStyle = hatSh; ctx.beginPath(); ctx.ellipse(cx, G - 152 + bob, 46, 12.5, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = hat; ctx.beginPath(); ctx.ellipse(cx - 1, G - 155 + bob, 45, 11, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(cx, G - 166 + bob, 24, 19, 0, Math.PI, 0); ctx.lineTo(cx + 24, G - 157 + bob); ctx.lineTo(cx - 24, G - 157 + bob); ctx.fill();
    ctx.fillStyle = hatSh; ctx.beginPath(); ctx.ellipse(cx + 12, G - 168 + bob, 10, 13, 0, Math.PI * 1.1, Math.PI * 2.1); ctx.fill();
    ctx.fillStyle = pack; ctx.fillRect(cx - 24, G - 163 + bob, 48, 6);
  }
  // a thin warm-dark outline keeps the figure readable on the busy ground
  outline(ctx, w, h, [74, 51, 35], 2);
  return cv;
}
function outline(ctx, w, h, c, r) {
  const src = ctx.getImageData(0, 0, w, h), a = src.data, out = ctx.createImageData(w, h), o = out.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; let m = 0;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { if (dx * dx + dy * dy > r * r + 1) continue; const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const v = a[(yy * w + xx) * 4 + 3]; if (v > m) m = v; }
    const sa = a[i + 3] / 255, oa = (m / 255) * 0.9;
    const fa = sa + oa * (1 - sa);
    if (fa > 0) { for (let k = 0; k < 3; k++) o[i + k] = (a[i + k] * sa + c[k] * oa * (1 - sa)) / fa; o[i + 3] = fa * 255; }
  }
  ctx.putImageData(out, 0, 0);
}
function dog(f) {
  const w = 112, h = 88, cv = createCanvas(w, h), ctx = cv.getContext('2d'), G = h - 5, bob = f ? -2 : 0;
  ctx.fillStyle = '#fffaf0';
  const legs = f ? [[30, -3], [42, 3], [68, -3], [80, 3]] : [[32, 0], [40, 0], [70, 0], [78, 0]];
  for (const [x, d] of legs) { ctx.beginPath(); ctx.roundRect(x - 4 + d, G - 22, 8, 22, 4); ctx.fill(); }
  ctx.beginPath(); ctx.roundRect(22, G - 44 + bob, 64, 28, 14); ctx.fill();
  ctx.fillStyle = '#d9c8d8'; ctx.beginPath(); ctx.roundRect(26, G - 26 + bob, 56, 10, 5); ctx.fill();
  ctx.fillStyle = '#b9814f'; ctx.beginPath(); ctx.ellipse(44, G - 38 + bob, 15, 9, 0, 0, TAU); ctx.fill(); // saddle patch
  ctx.fillStyle = '#fffaf0'; ctx.beginPath(); ctx.arc(88, G - 48 + bob, 14, 0, TAU); ctx.fill(); // head
  ctx.beginPath(); ctx.ellipse(100, G - 43 + bob, 8, 6, 0.2, 0, TAU); ctx.fill();
  ctx.fillStyle = '#b9814f'; ctx.beginPath(); ctx.ellipse(81, G - 56 + bob, 6, 10, -0.5, 0, TAU); ctx.fill(); // ear
  ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(92, G - 50 + bob, 2, 0, TAU); ctx.arc(106, G - 44 + bob, 2.4, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#fffaf0'; ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(24, G - 36 + bob); ctx.quadraticCurveTo(10, G - 44 + bob, 12, G - 60 + bob + (f ? 4 : 0)); ctx.stroke();
  outline(ctx, w, h, [74, 51, 35], 2);
  return cv;
}

// ───────────────────────── ground decals ─────────────────────────
function shadowBlob() { const w = 128, h = 128, cv = createCanvas(w, h), ctx = cv.getContext('2d'); const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62); g.addColorStop(0, 'rgba(70,84,160,0.75)'); g.addColorStop(0.55, 'rgba(70,84,160,0.5)'); g.addColorStop(1, 'rgba(70,84,160,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); return cv; }
function trailDot() { const w = 64, h = 64, cv = createCanvas(w, h), ctx = cv.getContext('2d'), R = rng(600); blob(ctx, 32, 32, 22, 20, R, 0.14, 8); ctx.fillStyle = '#e3cf9a'; ctx.fill(); blob(ctx, 31, 30, 19, 17, R, 0.12, 8); ctx.fillStyle = '#fff3cf'; ctx.fill(); return cv; }
function marker() { // where the traveller is heading: a little cream ring
  const w = 128, h = 128, cv = createCanvas(w, h), ctx = cv.getContext('2d');
  ctx.strokeStyle = 'rgba(255,246,214,0.95)'; ctx.lineWidth = 9; ctx.setLineDash([16, 12]); ctx.beginPath(); ctx.arc(64, 64, 46, 0, TAU); ctx.stroke();
  ctx.setLineDash([]); ctx.fillStyle = 'rgba(216,73,58,0.95)'; ctx.beginPath(); ctx.arc(64, 64, 12, 0, TAU); ctx.fill(); return cv;
}

// ───────────────────────── build + pack ─────────────────────────
console.time('paint');
const sprites = {};
for (const c of [0, 1, 2]) for (let v = 0; v < 6; v++) sprites[`m${c}${v}`] = mountain(c, v);
for (let v = 0; v < 4; v++) sprites['hill' + v] = hill(v);
for (let v = 0; v < 3; v++) sprites['fir' + v] = fir(v);
for (let v = 0; v < 2; v++) { sprites['leaf' + v] = leafTree(v); sprites['poplar' + v] = poplar(v); sprites['rock' + v] = rock(v); sprites['cows' + v] = cows(v); sprites['sheep' + v] = sheep(v); sprites['hay' + v] = hay(v); sprites['mist' + v] = mist(v); sprites['bird' + v] = bird(v); sprites['dog' + v] = dog(v); sprites['town' + v] = settlement('town', v); }
for (let v = 0; v < 3; v++) { sprites['hamlet' + v] = settlement('hamlet', v); sprites['village' + v] = settlement('village', v); }
sprites.puigcerda = settlement('puigcerda', 0); sprites.chapel = settlement('chapel', 0);
sprites.bush = bush(); sprites.sign = sign(); sprites.smoke = smoke();
for (let v = 0; v < 4; v++) sprites['cloud' + v] = cloud(v);
for (const d of ['D', 'U', 'S']) for (let f = 0; f < 3; f++) sprites[`t${d}${f}`] = traveller(d, f);
sprites.shadow = shadowBlob(); sprites.dot = trailDot(); sprites.marker = marker();
console.timeEnd('paint');

const PAD = 10, AW = 4096;
const order = Object.entries(sprites).sort((a, b) => b[1].height - a[1].height || b[1].width - a[1].width);
let x = PAD, y = PAD, rowH = 0; const rects = {};
for (const [name, cv] of order) {
  if (x + cv.width + PAD > AW) { x = PAD; y += rowH + PAD; rowH = 0; }
  rects[name] = [x, y, cv.width, cv.height]; x += cv.width + PAD; rowH = Math.max(rowH, cv.height);
}
const AH = 2048;
if (y + rowH + PAD > AH) throw new Error(`atlas overflow: needs ${y + rowH + PAD}px of height`);
console.log('atlas used height', y + rowH + PAD, 'of', AH);
const atlas = createCanvas(AW, AH), actx = atlas.getContext('2d');
for (const [name, cv] of order) actx.drawImage(cv, rects[name][0], rects[name][1]);
const data = actx.getImageData(0, 0, AW, AH);
await sharp(Buffer.from(data.data.buffer), { raw: { width: AW, height: AH, channels: 4 } }).webp({ quality: 86, alphaQuality: 90, effort: 5 }).toFile(path.join(OUT, 'atlas.webp'));
writeFileSync(path.join(OUT, 'atlas.json'), JSON.stringify({ w: AW, h: AH, sprites: rects }));
if (DEBUG) {
  const dbg = createCanvas(AW / 2, AH / 2), d = dbg.getContext('2d'); d.fillStyle = '#8fc65a'; d.fillRect(0, 0, AW / 2, AH / 2); d.drawImage(atlas, 0, 0, AW / 2, AH / 2);
  writeFileSync(path.join(DEBUG, 'atlas.png'), dbg.toBuffer('image/png'));
  const crop = (name, x0, y0, cw, ch) => { const c = createCanvas(cw, ch), cc = c.getContext('2d'); cc.fillStyle = '#8fc65a'; cc.fillRect(0, 0, cw, ch); cc.drawImage(atlas, -x0, -y0); writeFileSync(path.join(DEBUG, name), c.toBuffer('image/png')); };
  crop('atlas-a.png', 0, 0, 1560, 1130); crop('atlas-b.png', 0, 1120, 2048, 928); crop('atlas-c.png', 2048, 1120, 2048, 928);
}

// ───────────────────────── the horizon's ring of cumulus ─────────────────────────
{
  const w = 2048, h = 512, cv = createCanvas(w, h), ctx = cv.getContext('2d'), R = rng(700);
  const groups = [];
  for (let i = 0; i < 9; i++) { const tall = i % 3 === 1; groups.push([((i + R() * 0.7) / 9) * w, tall ? 370 + R() * 110 : 150 + R() * 190, tall ? 190 + R() * 120 : 220 + R() * 300, R]); }
  // far, pale row first
  for (let i = 0; i < 14; i++) { const cx = R() * w, W = 120 + R() * 200, Hh = 50 + R() * 70; for (const dx of [-w, 0, w]) { const RR = rng(800 + i); ctx.globalAlpha = 0.8; cumulus(ctx, RR, cx + dx, h - 40, W, Hh, { towers: 1 }); } }
  ctx.globalAlpha = 1;
  groups.forEach(([cx, Hh, W], i) => { for (const dx of [-w, 0, w]) { const RR = rng(900 + i * 3); cumulus(ctx, RR, cx + dx, h - 24, W, Hh, { towers: 3 }); } });
  ctx.save(); ctx.globalCompositeOperation = 'destination-out'; const g = ctx.createLinearGradient(0, h - 70, 0, h); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)'); ctx.fillStyle = g; ctx.fillRect(0, h - 70, w, 70); ctx.restore();
  const d = ctx.getImageData(0, 0, w, h);
  await sharp(Buffer.from(d.data.buffer), { raw: { width: w, height: h, channels: 4 } }).webp({ quality: 84, alphaQuality: 90, effort: 5 }).toFile(path.join(OUT, 'sky.webp'));
  if (DEBUG) { const c = createCanvas(w / 2, h / 2), cc = c.getContext('2d'); const gg = cc.createLinearGradient(0, 0, 0, h / 2); gg.addColorStop(0, '#3f8fe0'); gg.addColorStop(1, '#cfe6f6'); cc.fillStyle = gg; cc.fillRect(0, 0, w, h); cc.drawImage(cv, 0, 0, w / 2, h / 2); writeFileSync(path.join(DEBUG, 'sky.png'), c.toBuffer('image/png')); }
}
