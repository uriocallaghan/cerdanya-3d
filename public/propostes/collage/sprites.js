// Cut-paper sprites: trees, villages, flocks, herds, sun, clouds, balloon, birds, labels.
// Every piece is filled with a painted sheet from the library (a random spot of it),
// lit from the top-left (a light rim on the upper-left edge, a darker one bottom-right)
// and glued with a soft violet drop shadow.
import { rng, newCanvas } from './paper.js';

let LIB = null;
export const setLib = (l) => { LIB = l; };
export function pat(name, scale, ox = 0, oy = 0, rot = 0) {
  const p = LIB[name].pattern;
  p.setTransform(new DOMMatrix().translateSelf(ox, oy).rotateSelf(rot).scaleSelf(scale));
  return p;
}
const canvas = (w, h) => newCanvas(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h)));
export const SHADOW = 'rgba(46,38,112,0.36)';

// fill a path with paper + shadow, then light / dark rims
export function piece(g, path, paper, k, R, o = {}) {
  g.save();
  if (o.shadow !== false) { g.shadowColor = o.shadowColor || SHADOW; g.shadowBlur = (o.blur ?? 2.2) * k; g.shadowOffsetX = (o.sx ?? 0.7) * k; g.shadowOffsetY = (o.sy ?? 1.1) * k; }
  g.globalAlpha = o.alpha ?? 1;
  g.fillStyle = typeof paper === 'string' && LIB[paper] ? pat(paper, (o.ps ?? 0.5) * Math.max(0.6, k * 0.6), R() * 512, R() * 512, (R() - 0.5) * 40) : paper;
  g.fill(path);
  g.restore();
  if (o.rim !== false) rims(g, path, k * (o.rimK ?? 1), o.rimA ?? 1);
}
export function rims(g, path, k, a = 1) {
  g.save(); g.clip(path);
  g.lineWidth = 1.5 * k;
  g.translate(0.75 * k, 0.75 * k); g.strokeStyle = `rgba(255,251,228,${0.6 * a})`; g.stroke(path);
  g.translate(-1.5 * k, -1.5 * k); g.strokeStyle = `rgba(40,30,90,${0.22 * a})`; g.stroke(path);
  g.restore();
}
// irregular blob path (union-ish of a wobbly ellipse)
function blob(cx, cy, rx, ry, R, wob = 0.12, n = 18) {
  const p = new Path2D(), ph = R() * 6.28, pts = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * 6.283, r = 1 + Math.sin(a * 3 + ph) * wob * 0.6 + (R() - 0.5) * wob; pts.push([cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r]); }
  smoothClosed(p, pts); return p;
}
export function smoothClosed(p, pts) {
  const n = pts.length; const m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const s = m(pts[n - 1], pts[0]); p.moveTo(s[0], s[1]);
  for (let i = 0; i < n; i++) { const q = m(pts[i], pts[(i + 1) % n]); p.quadraticCurveTo(pts[i][0], pts[i][1], q[0], q[1]); }
  p.closePath();
}

// ---------------- trees ----------------
const TREE_PAPERS = {
  fir: ['forest', 'pine', 'emerald', 'forest'], pine: ['pine', 'forest', 'pine', 'emerald'],
  round: ['mid', 'fresh', 'emerald', 'olive'], poplar: ['grass', 'olive', 'mid', 'sun'],
};
export function tree(kind, v, h) {
  const R = rng(kind.length * 1000 + v * 77 + Math.round(h)), k = Math.max(0.5, h / 22);
  const W = h * (kind === 'poplar' || kind === 'pine' ? 0.5 : 0.85), pad = 3 * k + 2;
  const c = canvas(W + pad * 2, h + pad * 2), g = c.getContext('2d');
  g.translate(pad, pad);
  const paper = TREE_PAPERS[kind][v % 4], cx = W / 2;
  const trunk = new Path2D(); const tw = W * (kind === 'round' ? 0.13 : 0.12);
  trunk.rect(cx - tw / 2, h * 0.72, tw, h * 0.28);
  piece(g, trunk, 'bark', k, R, { rim: false, blur: 1 });
  if (kind === 'fir' || kind === 'pine') {
    const tiers = kind === 'fir' ? 3 : 4, top = 0, bot = h * 0.86;
    for (let t = 0; t < tiers; t++) {
      const f0 = t / tiers, y0 = top + (bot - top) * f0 * 0.82, y1 = top + (bot - top) * (0.32 + f0 * 0.82) / 1.14 + h * 0.12;
      const hw = (W / 2) * (0.5 + 0.5 * ((t + 1) / tiers)) * (0.92 + R() * 0.12), sk = (R() - 0.5) * W * 0.06;
      const p = new Path2D();
      p.moveTo(cx + sk, y0);
      p.quadraticCurveTo(cx + hw * 0.35, y0 + (y1 - y0) * 0.55, cx + hw, y1);
      p.quadraticCurveTo(cx, y1 - (y1 - y0) * 0.1, cx - hw, y1);
      p.quadraticCurveTo(cx - hw * 0.35, y0 + (y1 - y0) * 0.55, cx + sk, y0);
      piece(g, p, paper, k, R, { blur: 1.8 });
      // shade tissue on the right half
      g.save(); g.clip(p); g.fillStyle = 'rgba(20,30,80,0.18)'; g.fillRect(cx + sk * 0.5, y0, hw + 2, y1 - y0 + 2);
      g.fillStyle = 'rgba(255,240,150,0.18)'; g.fillRect(cx - hw - 1, y0, hw * 0.55, y1 - y0); g.restore();
    }
  } else {
    const ry = kind === 'poplar' ? h * 0.42 : h * 0.36, rx = kind === 'poplar' ? W * 0.44 : W * 0.48, cy = kind === 'poplar' ? h * 0.44 : h * 0.4;
    const p = blob(cx, cy, rx, ry, R, kind === 'poplar' ? 0.08 : 0.16);
    piece(g, p, paper, k, R, { blur: 2 });
    g.save(); g.clip(p);
    g.fillStyle = 'rgba(20,30,80,0.16)'; g.beginPath(); g.ellipse(cx + rx * 0.55, cy + ry * 0.3, rx * 0.8, ry * 0.9, 0, 0, 6.28); g.fill();
    g.fillStyle = 'rgba(255,245,170,0.28)';
    for (let i = 0; i < 4; i++) { g.beginPath(); g.ellipse(cx - rx * 0.4 + R() * rx * 0.5, cy - ry * 0.5 + R() * ry * 0.7, rx * 0.16, ry * 0.12, R() * 3, 0, 6.28); g.fill(); }
    g.restore();
  }
  return { c, ax: pad + cx, ay: pad + h };
}

// ---------------- villages ----------------
function house(g, x, y, w, wh, rh, roofPaper, wallPaper, k, R, chimney) {
  // walls
  const wall = new Path2D(); wall.rect(x - w / 2, y - wh, w, wh);
  piece(g, wall, wallPaper, k, R, { blur: 1.6 });
  g.save(); g.clip(wall); g.fillStyle = 'rgba(40,40,110,0.16)'; g.fillRect(x + w * 0.12, y - wh, w, wh); g.restore();
  // windows + door
  g.fillStyle = '#3b3550';
  const ww = Math.max(1, w * 0.13);
  g.fillRect(x - w * 0.3, y - wh * 0.72, ww, ww * 1.2); g.fillRect(x + w * 0.16, y - wh * 0.72, ww, ww * 1.2);
  g.fillStyle = '#7a4630'; g.fillRect(x - w * 0.06, y - wh * 0.42, w * 0.15, wh * 0.42);
  // roof
  const o = w * 0.1, roof = new Path2D();
  roof.moveTo(x - w / 2 - o, y - wh + 0.5); roof.lineTo(x - w * 0.08, y - wh - rh); roof.lineTo(x + w * 0.08, y - wh - rh); roof.lineTo(x + w / 2 + o, y - wh + 0.5); roof.closePath();
  if (chimney) { const ch = new Path2D(); ch.rect(x + w * 0.2, y - wh - rh * 0.95, w * 0.12, rh * 0.6); piece(g, ch, 'brown', k, R, { rim: false, blur: 1 }); }
  piece(g, roof, roofPaper, k, R, { blur: 1.8 });
}
function church(g, x, y, u, k, R, roofPaper) {
  const nw = u * 1.25, nh = u * 0.7;
  house(g, x + u * 0.35, y, nw, nh, u * 0.5, roofPaper, 'cream', k, R, false);
  const tw = u * 0.46, th = u * 1.45, tower = new Path2D(); tower.rect(x - u * 0.45 - tw / 2, y - th, tw, th);
  piece(g, tower, 'cream', k, R, { blur: 1.8 });
  g.save(); g.clip(tower); g.fillStyle = 'rgba(40,40,110,0.16)'; g.fillRect(x - u * 0.45, y - th, tw, th); g.restore();
  g.fillStyle = '#3b3550'; g.beginPath(); g.ellipse(x - u * 0.45, y - th * 0.78, tw * 0.17, tw * 0.24, 0, 0, 6.28); g.fill();
  const sp = new Path2D(); sp.moveTo(x - u * 0.45 - tw / 2 - u * 0.05, y - th + 0.5); sp.lineTo(x - u * 0.45, y - th - u * 0.75); sp.lineTo(x - u * 0.45 + tw / 2 + u * 0.05, y - th + 0.5); sp.closePath();
  piece(g, sp, 'rock', k, R, { blur: 1.6 });
}
export function village(place, u) {
  let hsh = 0; for (const ch of place.name) hsh = (hsh * 31 + ch.charCodeAt(0)) | 0;
  const R = rng(hsh >>> 0), k = Math.max(0.5, u / 9);
  const n = place.prio >= 4 ? 12 : place.prio === 3 ? 8 : place.prio === 2 ? 5 : place.kind === 'neighbourhood' ? 2 : 3;
  const hasChurch = place.prio >= 2 || R() < 0.4;
  const rows = place.prio >= 4 ? 3 : place.prio >= 2 ? 2 : 1;
  const W = u * (2.4 + Math.sqrt(n) * 1.6), H = u * (2.6 + rows * 0.55), pad = 3 * k + 2;
  const c = canvas(W + pad * 2, H + pad * 2), g = c.getContext('2d'); g.translate(pad, pad);
  const roofs = ['roof', 'roof', 'red', 'orange', 'roof', 'rock'];
  const spots = [];
  for (let i = 0; i < n; i++) { const r = i % rows; spots.push([W / 2 + (R() - 0.5) * (W - u * 1.4), H - u * 0.1 - (rows - 1 - r) * u * 0.5 - R() * u * 0.12, r]); }
  spots.sort((a, b) => a[1] - b[1]);
  const chAt = Math.floor(spots.length / 2);
  spots.forEach(([x, y], i) => {
    if (hasChurch && i === chAt) church(g, W / 2 + u * 0.2, y - u * 0.15, u, k, R, 'roof');
    const w = u * (0.85 + R() * 0.45);
    house(g, x, y, w, w * (0.62 + R() * 0.18), w * (0.42 + R() * 0.15), roofs[Math.floor(R() * roofs.length)], R() < 0.75 ? 'cream' : 'white', k, R, R() < 0.5);
  });
  return { c, ax: pad + W / 2, ay: pad + H - u * 0.1, top: H };
}

// ---------------- animals ----------------
function sheep(g, x, y, u, k, R, dir) {
  g.strokeStyle = '#2a2630'; g.lineWidth = Math.max(0.8, u * 0.12); g.lineCap = 'round';
  for (const lx of [-0.28, -0.1, 0.12, 0.3]) { g.beginPath(); g.moveTo(x + lx * u, y - u * 0.2); g.lineTo(x + lx * u + (R() - 0.5) * u * 0.08, y); g.stroke(); }
  const body = new Path2D(), pts = [];
  for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283, r = i % 2 ? 1 : 1.16; pts.push([x + Math.cos(a) * u * 0.5 * r, y - u * 0.45 + Math.sin(a) * u * 0.32 * r]); }
  smoothClosed(body, pts);
  piece(g, body, 'white', k, R, { blur: 1.4, rimK: 0.6 });
  const head = new Path2D(); head.ellipse(x + dir * u * 0.52, y - u * 0.5, u * 0.17, u * 0.22, dir * 0.5, 0, 6.28);
  piece(g, head, 'ink', k, R, { rim: false, blur: 0.8 });
}
export function flock(seed, u) {
  const R = rng(seed + 3), k = Math.max(0.4, u / 10), n = 5 + Math.floor(R() * 5), W = u * 7, H = u * 3.2, pad = 3 * k + 2;
  const c = canvas(W + pad * 2, H + pad * 2), g = c.getContext('2d'); g.translate(pad, pad);
  const pos = Array.from({ length: n }, () => [W * 0.12 + R() * W * 0.76, u * 1.2 + R() * (H - u * 1.3)]).sort((a, b) => a[1] - b[1]);
  for (const [x, y] of pos) sheep(g, x, y, u * (0.85 + R() * 0.3), k, R, R() < 0.5 ? -1 : 1);
  return { c, ax: pad + W / 2, ay: pad + H };
}
function cow(g, x, y, u, k, R, dir) {
  g.strokeStyle = '#3a2a24'; g.lineWidth = Math.max(0.9, u * 0.13); g.lineCap = 'round';
  for (const lx of [-0.42, -0.25, 0.25, 0.42]) { g.beginPath(); g.moveTo(x + lx * u, y - u * 0.3); g.lineTo(x + lx * u, y); g.stroke(); }
  const body = new Path2D(); body.roundRect(x - u * 0.55, y - u * 0.75, u * 1.1, u * 0.5, u * 0.2);
  piece(g, body, 'white', k, R, { blur: 1.5, rimK: 0.6 });
  g.save(); g.clip(body); g.fillStyle = R() < 0.5 ? '#6b3e26' : '#2e2a30';
  for (let i = 0; i < 3; i++) { g.beginPath(); g.ellipse(x - u * 0.4 + R() * u * 0.8, y - u * 0.6 + R() * u * 0.3, u * 0.18, u * 0.12, R() * 3, 0, 6.28); g.fill(); }
  g.restore();
  const head = new Path2D(); head.roundRect(x + dir * u * 0.6 - u * 0.17, y - u * 0.88, u * 0.34, u * 0.3, u * 0.1);
  piece(g, head, 'cream', k, R, { blur: 1, rimK: 0.5 });
  g.fillStyle = '#f2c23a'; g.beginPath(); g.arc(x + dir * u * 0.6, y - u * 0.5, u * 0.08, 0, 6.28); g.fill();
}
export function herd(seed, u) {
  const R = rng(seed + 9), k = Math.max(0.4, u / 10), n = 2 + Math.floor(R() * 3), W = u * 5.5, H = u * 2.4, pad = 3 * k + 2;
  const c = canvas(W + pad * 2, H + pad * 2), g = c.getContext('2d'); g.translate(pad, pad);
  const pos = Array.from({ length: n }, (_, i) => [u * 1 + (i / Math.max(1, n - 1)) * (W - u * 2) + (R() - 0.5) * u * 0.4, u * 1.2 + R() * (H - u * 1.3)]).sort((a, b) => a[1] - b[1]);
  for (const [x, y] of pos) cow(g, x, y, u, k, R, R() < 0.5 ? -1 : 1);
  return { c, ax: pad + W / 2, ay: pad + H };
}

const FLOWER = ['#e2412e', '#f6d23a', '#fffdf4', '#f29ab4', '#8a7ae0', '#f39a3a'];
export function flowers(seed, u) {
  const R = rng(seed * 13 + 5), k = Math.max(0.4, u / 10), W = u * 3.4, H = u * 1.6, pad = 2 * k + 2;
  const c = canvas(W + pad * 2, H + pad * 2), g = c.getContext('2d'); g.translate(pad, pad);
  const main = FLOWER[seed % FLOWER.length], n = 4 + Math.floor(R() * 5);
  g.shadowColor = 'rgba(46,38,112,0.35)'; g.shadowBlur = 1.2 * k; g.shadowOffsetX = 0.4 * k; g.shadowOffsetY = 0.7 * k;
  for (let i = 0; i < n; i++) {
    const x = W * 0.12 + R() * W * 0.76, y = H * 0.25 + R() * H * 0.65, r = u * (0.16 + R() * 0.12);
    g.fillStyle = R() < 0.75 ? main : FLOWER[Math.floor(R() * FLOWER.length)];
    g.beginPath(); for (let p = 0; p < 5; p++) { const a = p * 1.2566 + R() * 0.3; g.moveTo(x, y); g.ellipse(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.5, r * 0.32, a, 0, 6.283); } g.fill();
    g.shadowColor = 'transparent'; g.fillStyle = main === '#f6d23a' ? '#e2702a' : '#f6d23a'; g.beginPath(); g.arc(x, y, r * 0.22, 0, 6.283); g.fill();
    g.shadowColor = 'rgba(46,38,112,0.35)';
  }
  return { c, ax: pad + W / 2, ay: pad + H };
}

// ---------------- sky things ----------------
export function sun(r) {
  const R = rng(4), k = r / 40, pad = r * 0.15, S = r * 2 * 1.95 + pad * 2, c = canvas(S, S), g = c.getContext('2d'), cx = S / 2, cy = S / 2;
  const n = 18;
  for (let pass = 0; pass < 2; pass++) for (let i = pass; i < n; i += 2) {
    const a = (i / n) * 6.283 + (R() - 0.5) * 0.08, len = r * (pass ? 1.5 : 1.88) * (0.92 + R() * 0.14), wa = (pass ? 0.11 : 0.13);
    const p = new Path2D(); p.moveTo(cx + Math.cos(a - wa) * r * 0.9, cy + Math.sin(a - wa) * r * 0.9);
    p.quadraticCurveTo(cx + Math.cos(a) * len * 0.8, cy + Math.sin(a) * len * 0.8, cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    p.quadraticCurveTo(cx + Math.cos(a) * len * 0.8, cy + Math.sin(a) * len * 0.8, cx + Math.cos(a + wa) * r * 0.9, cy + Math.sin(a + wa) * r * 0.9); p.closePath();
    piece(g, p, pass ? 'sun' : 'orange', k, R, { blur: 3, ps: 0.9 });
  }
  const ring = new Path2D(); ring.arc(cx, cy, r * 1.04, 0, 6.283); piece(g, ring, 'red', k, R, { blur: 4, ps: 0.9 });
  const disc = new Path2D(); disc.arc(cx - r * 0.03, cy - r * 0.03, r * 0.88, 0, 6.283); piece(g, disc, 'orange', k, R, { blur: 2, ps: 0.9, alpha: 0.95 });
  const core = new Path2D(); core.arc(cx - r * 0.2, cy - r * 0.2, r * 0.42, 0, 6.283); piece(g, core, 'sun', k, R, { blur: 2, ps: 0.9, alpha: 0.85 });
  return { c, cx, cy };
}
// a union shape (several overlapping blobs) cut as ONE piece of paper: raster mask,
// paper laid in with source-in, light/dark rims from a shifted copy of the mask
function unionPiece(w, h, mask, paper, k, R, o = {}) {
  const m = canvas(w, h), g = m.getContext('2d');
  mask(g);
  g.globalCompositeOperation = 'source-in'; g.fillStyle = pat(paper, o.ps ?? 0.6, R() * 512, R() * 512, (R() - 0.5) * 30); g.fillRect(0, 0, w, h);
  const rim = (dx, col) => { const r = canvas(w, h), rg = r.getContext('2d'); mask(rg); rg.globalCompositeOperation = 'destination-out'; rg.translate(dx, dx); mask(rg); rg.setTransform(1, 0, 0, 1, 0, 0); rg.globalCompositeOperation = 'source-in'; rg.fillStyle = col; rg.fillRect(0, 0, w, h); return r; };
  g.globalCompositeOperation = 'source-atop';
  g.drawImage(rim(1.6 * k, 'rgba(255,252,236,0.75)'), 0, 0);
  g.drawImage(rim(-1.6 * k, 'rgba(60,50,130,0.22)'), 0, 0);
  g.globalCompositeOperation = 'source-over';
  return m;
}
export function cloud(seed, W) {
  const R = rng(seed), k = W / 160, H = W * 0.78, pad = W * 0.07, CW = W + pad * 2, CH = H + pad * 2;
  const c = canvas(CW, CH), g = c.getContext('2d');
  const base = H * 0.9, bumps = [];
  // a towering cumulus: a wide row of small puffs on a flat base, bigger domes above
  const tiers = [[7, 0.075, 0.08, 0.8], [5, 0.12, 0.24, 0.6], [3, 0.16, 0.42, 0.36], [1, 0.19, 0.6, 0]];
  for (const [n, rr, lift, span] of tiers) for (let i = 0; i < n; i++) {
    const f = n === 1 ? 0.5 : i / (n - 1), x = W * (0.5 + (f - 0.5) * span * (0.95 + R() * 0.1)) + (R() - 0.5) * W * 0.04;
    const r = W * rr * (0.8 + R() * 0.45);
    bumps.push([x, base - H * lift - r * 0.35 + (R() - 0.5) * H * 0.05, r]);
  }
  const mask = (dy, sh) => (mg) => {
    mg.fillStyle = '#000'; mg.beginPath();
    for (const [x, y, r] of bumps) { mg.moveTo(pad + x + r * sh, pad + y + dy); mg.arc(pad + x, pad + y + dy, r * sh, 0, 6.283); }
    mg.fill(); mg.beginPath(); mg.roundRect(pad + W * 0.06, pad + base - H * 0.16 + dy, W * 0.88, H * 0.16, H * 0.08);
    mg.ellipse(pad + W * 0.5, pad + base - H * 0.3 + dy, W * 0.34, H * 0.24, 0, 0, 6.283); mg.fill();
  };
  const under = unionPiece(CW, CH, mask(H * 0.06, 0.97), 'cloudlilac', k, R, { ps: 0.8 });
  const body = unionPiece(CW, CH, mask(0, 1), 'white', k, R, { ps: 0.8 });
  const bg = body.getContext('2d'); bg.globalCompositeOperation = 'source-atop';
  // lilac tissue in the shade (lower right), a cream glow where the sun hits (upper left)
  bg.globalAlpha = 0.42; bg.fillStyle = pat('cloudlilac', 0.8, R() * 500, 0);
  bg.beginPath(); bg.ellipse(pad + W * 0.62, pad + base + H * 0.02, W * 0.5, H * 0.2, -0.08, 0, 6.283); bg.fill();
  bg.globalAlpha = 0.28; bg.beginPath(); bg.ellipse(pad + W * 0.85, pad + base - H * 0.35, W * 0.22, H * 0.45, 0.2, 0, 6.283); bg.fill();
  bg.globalAlpha = 0.35; bg.fillStyle = 'rgba(255,246,206,1)';
  bg.beginPath(); bg.ellipse(pad + W * 0.33, pad + base - H * 0.62, W * 0.2, H * 0.14, -0.4, 0, 6.283); bg.fill();
  g.shadowColor = SHADOW; g.shadowBlur = 5 * k; g.shadowOffsetX = 1.2 * k; g.shadowOffsetY = 2.4 * k;
  g.globalAlpha = 0.95; g.drawImage(under, 0, 0);
  g.shadowBlur = 3 * k; g.shadowOffsetY = 1.5 * k; g.globalAlpha = 0.98; g.drawImage(body, 0, 0);
  return { c, w: CW, h: CH };
}
export function balloon(h) {
  const R = rng(21), k = h / 60, W = h * 0.7, pad = 4 * k, c = canvas(W + pad * 2, h + pad * 2), g = c.getContext('2d'); g.translate(pad, pad);
  const cx = W / 2, r = W * 0.48, cy = r + 1;
  const env = new Path2D(); env.arc(cx, cy, r, Math.PI * 0.85, Math.PI * 0.15); env.quadraticCurveTo(cx + r * 0.6, cy + r * 1.05, cx + r * 0.22, cy + r * 1.35); env.lineTo(cx - r * 0.22, cy + r * 1.35); env.quadraticCurveTo(cx - r * 0.6, cy + r * 1.05, cx + Math.cos(Math.PI * 0.85) * r, cy + Math.sin(Math.PI * 0.85) * r); env.closePath();
  piece(g, env, 'red', k, R, { blur: 4, sy: 3, ps: 0.7 });
  g.save(); g.clip(env);
  const cols = ['sun', 'red', 'blue', 'sun', 'red', 'white', 'blue'];
  for (let i = 0; i < 7; i++) { const x0 = cx - r + (i * 2 * r) / 7, x1 = x0 + (2 * r) / 7; const p = new Path2D(); p.moveTo(cx, cy - r - 2); p.bezierCurveTo(x0 + (x0 - cx) * 0.4, cy - r * 0.4, x0 + (x0 - cx) * 0.2, cy + r * 0.8, cx + (x0 - cx) * 0.2, cy + r * 1.4); p.lineTo(cx + (x1 - cx) * 0.2, cy + r * 1.4); p.bezierCurveTo(x1 + (x1 - cx) * 0.2, cy + r * 0.8, x1 + (x1 - cx) * 0.4, cy - r * 0.4, cx, cy - r - 2); p.closePath(); if (i % 2) piece(g, p, cols[i], k, R, { blur: 1.5, ps: 0.7, rimK: 0.7 }); }
  g.fillStyle = 'rgba(30,30,110,0.18)'; g.beginPath(); g.ellipse(cx + r * 0.55, cy + r * 0.2, r * 0.7, r * 1.3, 0, 0, 6.28); g.fill();
  g.restore(); rims(g, env, k);
  g.strokeStyle = '#5a4030'; g.lineWidth = Math.max(0.8, k * 0.8);
  const by = h * 0.86, bw = W * 0.22;
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx + s * r * 0.22, cy + r * 1.35); g.lineTo(cx + s * bw / 2, by); g.stroke(); }
  const bk = new Path2D(); bk.roundRect(cx - bw / 2, by, bw, h * 0.12, 2 * k); piece(g, bk, 'ochre', k, R, { blur: 2 });
  return { c, ax: pad + cx, ay: pad + h / 2 };
}
export function bird(s) {
  const c = canvas(s * 1.4, s * 0.6), g = c.getContext('2d');
  g.strokeStyle = '#2f2a44'; g.lineWidth = Math.max(1, s * 0.09); g.lineCap = 'round';
  g.beginPath(); g.moveTo(s * 0.1, s * 0.2); g.quadraticCurveTo(s * 0.4, s * 0.05, s * 0.7, s * 0.4); g.quadraticCurveTo(s * 1.0, s * 0.05, s * 1.3, s * 0.2); g.stroke();
  return c;
}
