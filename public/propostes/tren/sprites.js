// Tren Groc — everything painted by hand (procedurally) once at load: trees, cows, hay, poles, clouds, signs.
// All sprites are lit from the upper RIGHT; the renderer mirrors them when the sun is on the left.
import { hash2 } from './world.js';

const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.ceil(w); c.height = Math.ceil(h); return c; };
const rnd = (() => { let s = 12345; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x6d2b79f5 | 0) >>> 0) / 4294967296; })();
const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function dab(x, cx, cy, r, col, a = 1, squash = 1) {
  x.fillStyle = rgb(col, a); x.beginPath(); x.ellipse(cx, cy, r, r * squash, 0, 0, Math.PI * 2); x.fill();
}

// a soft gouache crown: shadow mass, mid tone pushed toward the light, then highlight dabs and a few dark gaps
function crown(x, blobs, pal, light = [0.6, -0.8]) {
  for (const b of blobs) dab(x, b[0], b[1], b[2], pal.shade);
  for (const b of blobs) dab(x, b[0] + light[0] * b[2] * 0.22, b[1] + light[1] * b[2] * 0.22, b[2] * 0.82, pal.mid);
  for (const b of blobs) if (b[0] + b[1] * -0.6 > 0 || rnd() < 0.5) dab(x, b[0] + light[0] * b[2] * 0.42, b[1] + light[1] * b[2] * 0.42, b[2] * 0.48, pal.lit, 0.9);
  for (let i = 0; i < blobs.length * 0.6; i++) { const b = blobs[(rnd() * blobs.length) | 0]; dab(x, b[0] + (rnd() - 0.2) * b[2], b[1] + (rnd() - 0.6) * b[2], b[2] * 0.18, pal.hi, 0.85); }
}

const TREE_PALS = [
  { shade: [34, 78, 74], mid: [58, 120, 74], lit: [118, 170, 78], hi: [190, 214, 112] },
  { shade: [30, 70, 68], mid: [50, 108, 70], lit: [96, 154, 72], hi: [168, 204, 96] },
  { shade: [40, 86, 72], mid: [74, 134, 70], lit: [140, 186, 82], hi: [214, 226, 128] },
];
const FIR_PALS = [
  { shade: [24, 62, 66], mid: [36, 92, 76], lit: [76, 134, 82], hi: [140, 182, 98] },
  { shade: [22, 56, 62], mid: [32, 84, 72], lit: [64, 122, 80], hi: [124, 170, 94] },
];

function roundTree(v) {
  const W = 120, H = 150, c = mk(W, H), x = c.getContext('2d'), pal = TREE_PALS[v % 3];
  x.fillStyle = '#5b4636'; x.beginPath(); x.moveTo(56, H); x.lineTo(58, 80); x.lineTo(63, 80); x.lineTo(65, H); x.fill();
  x.fillStyle = 'rgba(70,60,110,0.25)'; x.beginPath(); x.ellipse(60, H - 3, 40, 5, 0, 0, 7); x.fill();
  const blobs = []; for (let i = 0; i < 16; i++) { const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 30; blobs.push([60 + Math.cos(a) * r * 1.1, 62 + Math.sin(a) * r * 0.9, 16 + rnd() * 10]); }
  crown(x, blobs, pal);
  return { c, ax: 60, h: 13 + v % 3 * 2 };
}
function poplar(v) {
  const W = 60, H = 220, c = mk(W, H), x = c.getContext('2d'), pal = TREE_PALS[(v + 1) % 3];
  x.fillStyle = '#5d4a3a'; x.fillRect(28, 180, 4, 40);
  const blobs = []; for (let i = 0; i < 26; i++) { const t = i / 25, y = 16 + t * 172, w = Math.sin(Math.min(1, t * 1.15) * Math.PI) * 15 + 4; blobs.push([30 + (rnd() - 0.5) * w * 1.1, y, w * (0.7 + rnd() * 0.4)]); }
  crown(x, blobs, pal, [0.8, -0.3]);
  x.strokeStyle = rgb(pal.hi, 0.55); x.lineWidth = 1.2;
  for (let i = 0; i < 18; i++) { const y = 30 + rnd() * 150, xx = 32 + rnd() * 10; x.beginPath(); x.moveTo(xx, y); x.lineTo(xx + 1, y - 6); x.stroke(); }
  return { c, ax: 30, h: 22 + (v % 3) * 3 };
}
function fir(v) {
  const W = 80, H = 170, c = mk(W, H), x = c.getContext('2d'), pal = FIR_PALS[v % 2];
  x.fillStyle = '#4a3a30'; x.fillRect(38, 150, 5, 20);
  const tiers = 7;
  for (let p = 0; p < 3; p++) for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1), y = 12 + t * 138, w = 6 + t * 30;
    const col = p === 0 ? pal.shade : p === 1 ? pal.mid : pal.lit;
    x.fillStyle = rgb(col);
    x.beginPath();
    if (p === 0) { x.moveTo(40, y - 22); x.quadraticCurveTo(40 - w * 0.5, y, 40 - w, y + 10); x.quadraticCurveTo(40, y + 15, 40 + w, y + 10); x.quadraticCurveTo(40 + w * 0.5, y, 40, y - 22); }
    else if (p === 1) { x.moveTo(41, y - 20); x.quadraticCurveTo(44 + w * 0.3, y, 40 + w * 0.95, y + 9); x.quadraticCurveTo(40 + w * 0.3, y + 11, 38, y + 9); x.closePath(); }
    else { x.moveTo(43, y - 12); x.quadraticCurveTo(46 + w * 0.3, y, 40 + w * 0.8, y + 7); x.quadraticCurveTo(44 + w * 0.3, y + 6, 43, y - 12); }
    x.fill();
  }
  for (let i = 0; i < 14; i++) dab(x, 44 + rnd() * 20, 30 + rnd() * 110, 1.6, pal.hi, 0.8);
  return { c, ax: 40, h: 16 + (v % 3) * 3 };
}
function pine(v) { // rounder mountain pine
  const W = 90, H = 160, c = mk(W, H), x = c.getContext('2d'), pal = FIR_PALS[(v + 1) % 2];
  x.strokeStyle = '#5a4234'; x.lineWidth = 5; x.beginPath(); x.moveTo(45, H); x.quadraticCurveTo(40, 100, 47, 40); x.stroke();
  const blobs = []; for (let i = 0; i < 12; i++) { const t = rnd(); blobs.push([45 + (rnd() - 0.5) * (30 + t * 30), 30 + t * 90, 12 + rnd() * 8]); }
  crown(x, blobs, pal);
  return { c, ax: 45, h: 14 + (v % 3) * 2 };
}
function bush(v) {
  const W = 70, H = 44, c = mk(W, H), x = c.getContext('2d'), pal = TREE_PALS[v % 3];
  const blobs = []; for (let i = 0; i < 7; i++) blobs.push([20 + rnd() * 30, 26 + rnd() * 8, 10 + rnd() * 7]);
  crown(x, blobs, pal);
  return { c, ax: 35, h: 2.2 };
}
function cow(v) {
  // side view, facing left or right; v&1: head turned to look at the train
  const W = 120, H = 80, c = mk(W, H), x = c.getContext('2d');
  const coats = [[150, 96, 62], [176, 128, 86], [118, 78, 56], [196, 160, 120]];
  const coat = coats[v % 4], dark = mix(coat, [60, 40, 70], 0.45), lit = mix(coat, [255, 236, 190], 0.35);
  const look = v & 1;
  x.fillStyle = 'rgba(70,60,120,0.25)'; x.beginPath(); x.ellipse(60, 76, 44, 4, 0, 0, 7); x.fill();
  // legs
  x.fillStyle = rgb(dark); for (const lx of [30, 40, 78, 88]) x.fillRect(lx, 50, 6, 26);
  x.fillStyle = '#3a2e2e'; for (const lx of [30, 40, 78, 88]) x.fillRect(lx, 72, 6, 4);
  // body
  x.fillStyle = rgb(coat); x.beginPath(); x.moveTo(26, 28); x.quadraticCurveTo(28, 18, 50, 20); x.lineTo(88, 19); x.quadraticCurveTo(100, 20, 100, 34); x.quadraticCurveTo(100, 56, 86, 56); x.lineTo(36, 56); x.quadraticCurveTo(24, 54, 26, 28); x.fill();
  x.fillStyle = rgb(lit); x.beginPath(); x.moveTo(40, 21); x.lineTo(88, 20); x.quadraticCurveTo(98, 22, 98, 30); x.lineTo(42, 30); x.fill();
  x.fillStyle = rgb(dark, 0.6); x.beginPath(); x.ellipse(62, 54, 30, 4, 0, 0, 7); x.fill();
  if (v % 4 === 3) { x.fillStyle = 'rgba(250,246,236,0.95)'; x.beginPath(); x.ellipse(60, 34, 12, 8, 0.3, 0, 7); x.fill(); x.beginPath(); x.ellipse(82, 40, 8, 6, 0, 0, 7); x.fill(); }
  // tail
  x.strokeStyle = rgb(dark); x.lineWidth = 2.5; x.beginPath(); x.moveTo(99, 26); x.quadraticCurveTo(106, 40, 102, 54); x.stroke();
  dab(x, 102, 55, 3, [60, 44, 40]);
  // head
  if (look) {
    x.fillStyle = rgb(coat); x.beginPath(); x.ellipse(22, 30, 11, 14, 0, 0, 7); x.fill();
    x.fillStyle = rgb([236, 210, 186]); x.beginPath(); x.ellipse(22, 40, 8, 6, 0, 0, 7); x.fill();
    x.fillStyle = '#2b2226'; dab(x, 18, 27, 1.8, [40, 30, 34]); dab(x, 26, 27, 1.8, [40, 30, 34]);
    x.fillStyle = rgb(dark); x.beginPath(); x.ellipse(9, 22, 6, 3, -0.3, 0, 7); x.fill(); x.beginPath(); x.ellipse(35, 22, 6, 3, 0.3, 0, 7); x.fill();
    x.strokeStyle = '#efe4cc'; x.lineWidth = 2.2; x.beginPath(); x.moveTo(15, 17); x.quadraticCurveTo(12, 10, 16, 8); x.moveTo(29, 17); x.quadraticCurveTo(32, 10, 28, 8); x.stroke();
    // bell
    dab(x, 22, 50, 3.5, [214, 170, 70]);
  } else {
    x.fillStyle = rgb(coat); x.beginPath(); x.moveTo(30, 26); x.quadraticCurveTo(14, 26, 8, 44); x.quadraticCurveTo(10, 52, 20, 50); x.quadraticCurveTo(30, 44, 34, 36); x.fill();
    x.fillStyle = rgb([226, 200, 176]); x.beginPath(); x.ellipse(11, 47, 6, 5, 0.4, 0, 7); x.fill();
    x.fillStyle = rgb(dark); x.beginPath(); x.ellipse(27, 25, 6, 3, -0.6, 0, 7); x.fill();
    x.strokeStyle = '#efe4cc'; x.lineWidth = 2; x.beginPath(); x.moveTo(22, 26); x.quadraticCurveTo(20, 18, 24, 16); x.stroke();
    dab(x, 19, 34, 1.6, [40, 30, 34]);
    dab(x, 24, 50, 3, [214, 170, 70]);
  }
  return { c, ax: 60, h: 1.5 };
}
function hay(v) {
  // round bales or a traditional conical haystack around a pole
  const W = 80, H = 80, c = mk(W, H), x = c.getContext('2d');
  const base = [214, 182, 98], lit = [246, 222, 140], sh = [168, 134, 104];
  x.fillStyle = 'rgba(80,70,130,0.28)'; x.beginPath(); x.ellipse(40, 76, 34, 5, 0, 0, 7); x.fill();
  if (v % 2) {
    x.fillStyle = rgb(sh); x.beginPath(); x.ellipse(40, 50, 30, 26, 0, 0, 7); x.fill();
    x.fillStyle = rgb(base); x.beginPath(); x.ellipse(44, 48, 25, 24, 0, 0, 7); x.fill();
    x.strokeStyle = rgb(lit, 0.8); x.lineWidth = 1.5; for (let r = 6; r < 22; r += 5) { x.beginPath(); x.ellipse(46, 47, r, r * 0.95, 0, -1.6, 0.6); x.stroke(); }
    return { c, ax: 40, h: 1.5 };
  }
  x.strokeStyle = '#6a5040'; x.lineWidth = 2; x.beginPath(); x.moveTo(40, 2); x.lineTo(40, 20); x.stroke();
  x.fillStyle = rgb(sh); x.beginPath(); x.moveTo(40, 12); x.quadraticCurveTo(70, 40, 72, 74); x.lineTo(8, 74); x.quadraticCurveTo(10, 40, 40, 12); x.fill();
  x.fillStyle = rgb(base); x.beginPath(); x.moveTo(41, 13); x.quadraticCurveTo(68, 40, 70, 73); x.lineTo(34, 73); x.quadraticCurveTo(34, 40, 41, 13); x.fill();
  x.strokeStyle = rgb(lit, 0.85); x.lineWidth = 1.3;
  for (let i = 0; i < 16; i++) { const t = rnd(); x.beginPath(); x.moveTo(42 + t * 20, 20 + t * 50); x.lineTo(46 + t * 22, 26 + t * 48); x.stroke(); }
  return { c, ax: 40, h: 3.2 };
}
function rock(v) {
  const W = 60, H = 40, c = mk(W, H), x = c.getContext('2d');
  x.fillStyle = '#8f88a0'; x.beginPath(); x.moveTo(6, 38); x.lineTo(12, 16); x.lineTo(30, 6); x.lineTo(48, 14); x.lineTo(56, 38); x.fill();
  x.fillStyle = '#c4bcc0'; x.beginPath(); x.moveTo(30, 6); x.lineTo(48, 14); x.lineTo(56, 38); x.lineTo(34, 38); x.lineTo(32, 18); x.fill();
  x.fillStyle = 'rgba(120,170,90,0.8)'; x.beginPath(); x.ellipse(30, 38, 26, 4, 0, 0, 7); x.fill();
  return { c, ax: 30, h: 1.6 + (v % 2) };
}
function pole() {
  const W = 40, H = 200, c = mk(W, H), x = c.getContext('2d');
  x.fillStyle = '#6b5446'; x.fillRect(17, 8, 6, 192);
  x.fillStyle = '#9a7c62'; x.fillRect(20, 8, 3, 192);
  x.fillStyle = '#5b463a'; x.fillRect(4, 14, 32, 4);
  for (const ix of [6, 14, 26, 34]) { x.fillStyle = '#e8f0f4'; x.fillRect(ix - 1.5, 9, 3, 5); x.fillStyle = '#9fb6c4'; x.fillRect(ix - 1.5, 12, 3, 2); }
  return { c, ax: 20, h: 7.5, top: 11 / 200 };
}
function post() {
  const W = 10, H = 60, c = mk(W, H), x = c.getContext('2d');
  x.fillStyle = '#7a5f4a'; x.fillRect(3, 2, 4, 58); x.fillStyle = '#a88a6a'; x.fillRect(5, 2, 2, 58);
  return { c, ax: 5, h: 1.3 };
}

function tuft(v) {
  // a clump of tall grass with a few wildflowers
  const W = 70, H = 50, c = mk(W, H), x = c.getContext('2d');
  const cols = [[96, 156, 72], [126, 182, 84], [160, 200, 96], [80, 136, 70]];
  for (let i = 0; i < 26; i++) {
    const bx = 10 + rnd() * 50, bh = 18 + rnd() * 30, lean = (rnd() - 0.5) * 16, col = cols[(rnd() * 4) | 0];
    x.strokeStyle = rgb(col); x.lineWidth = 1.5 + rnd() * 1.5; x.beginPath(); x.moveTo(bx, H); x.quadraticCurveTo(bx + lean * 0.3, H - bh * 0.6, bx + lean, H - bh); x.stroke();
  }
  const fl = [[228, 70, 56], [252, 248, 238], [96, 124, 222], [250, 214, 72], [218, 124, 200]][v % 5];
  for (let i = 0; i < 4 + (v % 3); i++) { const fx = 14 + rnd() * 42, fy = 8 + rnd() * 22; dab(x, fx, fy, 2.6 + rnd() * 1.6, fl); dab(x, fx - 0.8, fy - 0.8, 1.1, mix(fl, [255, 255, 240], 0.6)); }
  return { c, ax: 35, h: 0.9 };
}

export function stationBuilding() {
  // a little granite station of the line: dressed-stone corners, slate roof, green shutters, a clock and geraniums
  const W = 300, H = 200, c = mk(W * 2, H * 2), x = c.getContext('2d'); x.scale(2, 2);
  x.fillStyle = 'rgba(80,70,130,0.28)'; x.fillRect(4, 188, W - 8, 12);
  // walls: warm granite, sunlit right part, shaded left gable end
  const wy = 86, wh = 104;
  x.fillStyle = '#d9c7a6'; x.fillRect(40, wy, 230, wh);
  x.fillStyle = '#a99cab'; x.fillRect(14, wy + 6, 30, wh - 6);
  for (let i = 0; i < 160; i++) { const sx = 40 + rnd() * 226, sy = wy + rnd() * (wh - 6), w = 6 + rnd() * 10; x.fillStyle = `rgba(${150 + rnd() * 60},${130 + rnd() * 50},${110 + rnd() * 40},0.35)`; x.beginPath(); x.ellipse(sx, sy, w / 2, 2.6, 0, 0, 7); x.fill(); }
  for (let y = wy; y < wy + wh; y += 12) { x.fillStyle = (y / 12) % 2 ? '#efe2c8' : '#e2d2b2'; x.fillRect(262, y, 10, 11); x.fillRect(40, y, 10, 11); }
  // windows with green shutters and geraniums
  for (let i = 0; i < 4; i++) {
    const wx = 62 + i * 52;
    x.fillStyle = '#efe4cc'; x.fillRect(wx - 3, 112, 30, 50);
    x.fillStyle = '#3a4a68'; x.fillRect(wx, 115, 24, 44);
    x.fillStyle = 'rgba(200,226,255,0.4)'; x.fillRect(wx + 2, 117, 8, 40);
    x.fillStyle = '#4f8a5a'; x.fillRect(wx - 12, 115, 9, 44); x.fillRect(wx + 27, 115, 9, 44);
    x.fillStyle = 'rgba(30,60,40,0.4)'; for (let k = 0; k < 6; k++) { x.fillRect(wx - 12, 118 + k * 7, 9, 1.4); x.fillRect(wx + 27, 118 + k * 7, 9, 1.4); }
    x.fillStyle = '#8a5a3a'; x.fillRect(wx - 4, 160, 32, 5);
    for (let k = 0; k < 7; k++) dab(x, wx + k * 4.5, 157 + rnd() * 2, 3, k % 2 ? [214, 54, 60] : [70, 130, 60]);
  }
  // door
  x.fillStyle = '#6a3e2c'; x.fillRect(146, 140, 22, 48);
  // slate roof with eaves and the warm afternoon sun on its slope
  x.fillStyle = '#4c5266'; x.beginPath(); x.moveTo(6, wy + 8); x.lineTo(56, 30); x.lineTo(258, 30); x.lineTo(292, wy + 4); x.closePath(); x.fill();
  x.fillStyle = '#6f7690'; x.beginPath(); x.moveTo(150, 30); x.lineTo(258, 30); x.lineTo(292, wy + 4); x.lineTo(150, wy + 4); x.fill();
  x.strokeStyle = 'rgba(30,30,50,0.35)'; x.lineWidth = 1;
  for (let y = 36; y < wy + 4; y += 6) { x.beginPath(); x.moveTo(6 + (wy + 8 - y) * 0.9, y); x.lineTo(292 - (wy + 4 - y) * 0.6, y); x.stroke(); }
  x.fillStyle = 'rgba(255,220,170,0.28)'; x.beginPath(); x.moveTo(150, 30); x.lineTo(258, 30); x.lineTo(270, 46); x.lineTo(150, 46); x.fill();
  x.fillStyle = '#3c3a46'; x.fillRect(0, wy + 2, W, 5);
  // chimneys
  for (const cx0 of [92, 214]) { x.fillStyle = '#b8a890'; x.fillRect(cx0, 14, 14, 24); x.fillStyle = '#8a7c6a'; x.fillRect(cx0, 14, 5, 24); x.fillStyle = '#4c5266'; x.fillRect(cx0 - 2, 11, 18, 4); }
  // clock
  dab(x, 157, 101, 9, [248, 244, 232]); x.strokeStyle = '#2c2c34'; x.lineWidth = 1.6; x.beginPath(); x.arc(157, 101, 9, 0, 7); x.moveTo(157, 101); x.lineTo(157, 94); x.moveTo(157, 101); x.lineTo(162, 103); x.stroke();
  // platform lamp
  x.fillStyle = '#2f3a36'; x.fillRect(282, 110, 3, 80); x.fillRect(274, 108, 14, 3); dab(x, 276, 116, 4, [255, 236, 170]);
  return { c, ax: 300, h: 10 };
}

export function makeSprites() {
  const S = { round: [], poplar: [], fir: [], pine: [], bush: [], cow: [], hay: [], rock: [] };
  for (let v = 0; v < 4; v++) { S.round.push(roundTree(v)); S.poplar.push(poplar(v)); S.fir.push(fir(v)); S.pine.push(pine(v)); S.bush.push(bush(v)); S.rock.push(rock(v)); S.hay.push(hay(v)); }
  for (let v = 0; v < 8; v++) S.cow.push(cow(v));
  S.pole = pole(); S.post = post(); S.station = stationBuilding();
  S.tuft = []; for (let v = 0; v < 6; v++) S.tuft.push(tuft(v));
  return S;
}

// ---------- cumulus ----------
export function cumulus(seed) {
  // a union of spheres shaded per pixel: crisp sunlit lobes, lilac undersides, flat hazy base, warm rim
  const SC = 1.5, W = 520 * SC, H = 330 * SC, c = mk(W, H), x = c.getContext('2d');
  let s = seed * 9973 + 7; const r = () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x6d2b79f5 | 0) >>> 0) / 4294967296;
  const base = H * 0.84, blobs = [];
  const add = (cx, cy, rad) => blobs.push([cx, cy, rad]);
  for (let i = 0; i < 18; i++) { const t = r(), dome = Math.sin(t * Math.PI); add(W * (0.1 + 0.8 * t), base - 10 * SC - dome * r() * H * 0.3, (22 + r() * 30) * SC * (0.6 + dome * 0.7)); }
  for (let i = 0; i < 7; i++) add(W * (0.3 + r() * 0.4), base - H * (0.38 + r() * 0.3), (30 + r() * 34) * SC);
  const n0 = blobs.length;
  for (let i = 0; i < n0 * 2; i++) { const b = blobs[(r() * n0) | 0], a = -Math.PI * r(), d = b[2] * 0.85; add(b[0] + Math.cos(a) * d, b[1] + Math.sin(a) * d, b[2] * (0.25 + r() * 0.25)); }
  const Z = new Float32Array(W * H).fill(-1), NX = new Float32Array(W * H), NY = new Float32Array(W * H), NZ = new Float32Array(W * H);
  for (const [cx, cy, rad] of blobs) {
    const x0 = Math.max(0, Math.floor(cx - rad)), x1 = Math.min(W - 1, Math.ceil(cx + rad)), y0 = Math.max(0, Math.floor(cy - rad)), y1 = Math.min(H - 1, Math.ceil(cy + rad));
    for (let y = y0; y <= y1; y++) for (let xx = x0; xx <= x1; xx++) {
      const dx = xx - cx, dy = y - cy, q = rad * rad - dx * dx - dy * dy; if (q <= 0) continue;
      const z = Math.sqrt(q) + rad * 0.15, k = y * W + xx;
      if (z > Z[k]) { Z[k] = z; NX[k] = dx / rad; NY[k] = dy / rad; NZ[k] = Math.sqrt(q) / rad; }
    }
  }
  // a soft height field (two blur scales of the sphere union) gives seamless, sculpted lobes
  const blur = (src, R5) => {
    const out = Float32Array.from(src), tmp = new Float32Array(W * H);
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < H; y++) { let acc = 0; for (let xx = -R5; xx < W + R5; xx++) { if (xx + R5 < W) acc += out[y * W + xx + R5]; if (xx - R5 - 1 >= 0) acc -= out[y * W + xx - R5 - 1]; if (xx >= 0 && xx < W) tmp[y * W + xx] = acc / (2 * R5 + 1); } }
      for (let xx = 0; xx < W; xx++) { let acc = 0; for (let y = -R5; y < H + R5; y++) { if (y + R5 < H) acc += tmp[(y + R5) * W + xx]; if (y - R5 - 1 >= 0) acc -= tmp[(y - R5 - 1) * W + xx]; if (y >= 0 && y < H) out[y * W + xx] = acc / (2 * R5 + 1); } }
    }
    return out;
  };
  const Z0 = Float32Array.from(Z, (v) => Math.max(0, v));
  const Za = blur(Z0, 5), Zc = blur(Z0, 22);
  for (let y = 1; y < H - 1; y++) for (let xx = 1; xx < W - 1; xx++) {
    const k = y * W + xx; if (Z[k] < 0) continue;
    const gx = (Za[k + 1] - Za[k - 1]) * 0.5 + (Zc[k + 1] - Zc[k - 1]) * 0.9, gy = (Za[k + W] - Za[k - W]) * 0.5 + (Zc[k + W] - Zc[k - W]) * 0.9;
    const l = Math.hypot(gx, gy, 1.2);
    NX[k] = -gx / l; NY[k] = -gy / l; NZ[k] = 1.2 / l;
  }
  const img = x.createImageData(W, H), d = img.data;
  const lx = 0.55, ly = -0.62, lz = 0.56;
  for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
    const k = y * W + xx; if (Z[k] < 0) continue;
    let L = NX[k] * lx + NY[k] * ly + NZ[k] * lz;
    const t = Math.min(1, Math.max(0, (L + 0.15) / 0.6));
    const tt = t * t * (3 - 2 * t);
    // shade → lit
    let R = 186 + (255 - 186) * tt, G = 184 + (251 - 184) * tt, B = 222 + (240 - 222) * tt;
    // underside: cooler and darker toward the flat base
    const u = Math.max(0, Math.min(1, (y - (base - H * 0.28)) / (H * 0.28)));
    R -= u * 26 * (1 - tt * 0.6); G -= u * 22 * (1 - tt * 0.6); B -= u * 6;
    // warm rim on the sun side edges
    if (NZ[k] < 0.35 && NX[k] * lx + NY[k] * ly > 0.2) { const w = (0.35 - NZ[k]) * 1.6; R += 10 * w; G += 4 * w; B -= 18 * w; }
    let a = Math.min(1, Z[k] / 2.2);
    if (y > base) a *= Math.max(0, 1 - (y - base) / (8 * SC));
    d[k * 4] = R; d[k * 4 + 1] = G; d[k * 4 + 2] = B; d[k * 4 + 3] = a * 255;
  }
  x.putImageData(img, 0, 0);
  return c;
}

// ---------- foreground meadow strip (grass + wildflowers on the embankment), painted in chunks ----------
export function grassChunk(idx, w, h, dpr) {
  const c = mk(w * dpr, h * dpr), x = c.getContext('2d'); x.scale(dpr, dpr);
  let s = (idx * 7919 + 13) | 0; const r = () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x6d2b79f5 | 0) >>> 0) / 4294967296;
  // blades
  const cols = [[88, 150, 70], [120, 176, 80], [150, 196, 92], [70, 128, 72], [184, 206, 104]];
  for (let layer = 0; layer < 3; layer++) {
    const n = 150 + layer * 60;
    for (let i = 0; i < n; i++) {
      const bx = r() * (w + 20) - 10, bh = h * (0.25 + r() * 0.55) * (1 - layer * 0.18), lean = (r() - 0.4) * 18;
      const col = cols[(r() * cols.length) | 0], k = 0.75 + layer * 0.15;
      x.strokeStyle = rgb([col[0] * k, col[1] * k, col[2] * k]); x.lineWidth = 1.4 + r() * 2;
      x.beginPath(); x.moveTo(bx, h + 2); x.quadraticCurveTo(bx + lean * 0.3, h - bh * 0.6, bx + lean, h - bh); x.stroke();
    }
    if (layer === 1) {
      // wildflowers: poppies, daisies, cornflowers, buttercups
      const fl = [[226, 72, 56], [250, 246, 236], [92, 120, 220], [250, 214, 72], [214, 120, 196]];
      for (let i = 0; i < 26; i++) {
        const fx = r() * w, fh = h * (0.3 + r() * 0.5), col = fl[(r() * fl.length) | 0];
        x.strokeStyle = 'rgb(84,140,70)'; x.lineWidth = 1.2; x.beginPath(); x.moveTo(fx, h); x.lineTo(fx + (r() - 0.5) * 6, h - fh); x.stroke();
        const rr = 2.4 + r() * 2.6;
        dab(x, fx, h - fh, rr, col); dab(x, fx - rr * 0.3, h - fh - rr * 0.3, rr * 0.45, mix(col, [255, 255, 240], 0.5));
        if (col[0] > 240 && col[1] > 240) dab(x, fx, h - fh, rr * 0.4, [240, 196, 60]);
      }
    }
  }
  return c;
}

// ---------- a hedgerow strip ~13 m from the rails: shrubs, dry-stone walls, a bit of fence, umbellifers ----------
export function hedgeChunk(idx, w, h, dpr, forest = false) {
  const c = mk(w * dpr, h * dpr), x = c.getContext('2d'); x.scale(dpr, dpr);
  let s = (idx * 104729 + 7) | 0; const r = () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x6d2b79f5 | 0) >>> 0) / 4294967296;
  let px = 0;
  const ground = h - 4;
  while (px < w) {
    const kind = r(), len = 70 + r() * 170;
    if (forest && kind < 0.55) { // young pines and firs at the forest edge
      const n = Math.max(2, (len / 34) | 0);
      for (let i = 0; i < n; i++) { const t = FIRS_SMALL[(r() * FIRS_SMALL.length) | 0], th = h * (0.7 + r() * 0.5), tw = th * t.width / t.height; x.drawImage(t, px + (i + r() * 0.6) * len / n - tw / 2, ground - th + 4, tw, th); }
    } else if (kind < 0.36) { // shrubs
      const pal = TREE_PALS[(r() * 3) | 0], blobs = [];
      const n = Math.max(4, (len / 9) | 0);
      for (let i = 0; i < n; i++) { const bx = px + (i + r()) * len / n, bh = h * (0.3 + r() * 0.6) * (0.6 + 0.4 * Math.sin(i / n * Math.PI)); blobs.push([bx, ground - bh * 0.6, bh * (0.2 + r() * 0.16)]); }
      for (const b of blobs) dab(x, b[0], ground - 2, b[2] * 0.9, pal.shade, 1, 0.5);
      crownAt(x, blobs, pal);
      if (r() < 0.5) for (let i = 0; i < 6; i++) { const b = blobs[(r() * blobs.length) | 0]; dab(x, b[0] + (r() - 0.5) * b[2], b[1] + (r() - 0.5) * b[2], 2.2, r() < 0.5 ? [250, 236, 240] : [232, 120, 150]); }
    } else if (kind < 0.5) { // open gap: low grass and a few flowers, the fields show through
      for (let k = 0; k < len / 6; k++) { const gx = px + r() * len, gh = 3 + r() * 9; x.strokeStyle = `rgb(${110 + r() * 50},${160 + r() * 30},${72 + r() * 20})`; x.lineWidth = 1.3; x.beginPath(); x.moveTo(gx, ground + 4); x.lineTo(gx + (r() - 0.5) * 4, ground + 4 - gh); x.stroke(); }
      for (let k = 0; k < len / 30; k++) dab(x, px + r() * len, ground - 4 - r() * 6, 1.8, [[250, 248, 236], [246, 210, 70], [226, 80, 60]][(r() * 3) | 0]);
    } else if (kind < 0.68) { // dry-stone wall with moss and grass along its foot
      const wh = h * (0.18 + r() * 0.08), top = ground - wh;
      x.fillStyle = 'rgb(150,142,150)'; x.fillRect(px, top, len, wh);
      for (let row = 0; row < 3; row++) for (let k = 0; k < len / 10; k++) {
        const sx = px + k * 10 + (row % 2) * 5 + r() * 3, sy = top + row * wh / 3 + 1, sw = 7 + r() * 6, sh = wh / 3 - 1.5;
        const tone = 168 + r() * 50; x.fillStyle = `rgb(${tone},${tone - 8},${tone - 20})`; x.beginPath(); x.ellipse(sx + sw / 2, sy + sh / 2, sw / 2, sh / 2, 0, 0, 7); x.fill();
        x.fillStyle = 'rgba(255,240,210,0.35)'; x.fillRect(sx + 2, sy + 1, sw * 0.5, 1.2);
      }
      x.fillStyle = 'rgba(120,160,70,0.9)'; for (let k = 0; k < len / 14; k++) dab(x, px + r() * len, top + r() * 3, 3 + r() * 3, [120 + r() * 30, 164, 76], 0.9, 0.5);
    } else if (kind < 0.8) { // post-and-rail fence
      x.strokeStyle = '#8a6a4e'; x.lineWidth = 2.2;
      const fy = ground - h * 0.32;
      x.beginPath(); x.moveTo(px, fy); x.lineTo(px + len, fy + (r() - 0.5) * 3); x.moveTo(px, fy + h * 0.14); x.lineTo(px + len, fy + h * 0.14); x.stroke();
      for (let k = 0; k <= len; k += 26) { x.fillStyle = '#7a5c44'; x.fillRect(px + k, fy - 4, 4, ground - fy + 4); x.fillStyle = '#a88a68'; x.fillRect(px + k + 2.5, fy - 4, 1.5, ground - fy + 4); }
    } else { // tall summer flowers in a gap
      for (let k = 0; k < len / 9; k++) {
        const fx = px + r() * len, fh = h * (0.25 + r() * 0.4);
        x.strokeStyle = 'rgb(96,140,70)'; x.lineWidth = 1.2; x.beginPath(); x.moveTo(fx, ground); x.lineTo(fx, ground - fh); x.stroke();
        if (r() < 0.6) { for (let u = 0; u < 7; u++) dab(x, fx + (r() - 0.5) * 9, ground - fh + (r() - 0.5) * 4, 1.6, [250, 248, 236]); }
        else dab(x, fx, ground - fh, 3, [r() < 0.5 ? 240 : 150, r() < 0.5 ? 200 : 110, r() < 0.5 ? 70 : 210]);
      }
    }
    px += len;
  }
  // grass along the foot
  for (let i = 0; i < w / 3; i++) { const gx = r() * w, gh = 4 + r() * 10; x.strokeStyle = `rgb(${100 + r() * 50},${150 + r() * 40},${70 + r() * 20})`; x.lineWidth = 1.4; x.beginPath(); x.moveTo(gx, h); x.lineTo(gx + (r() - 0.5) * 4, h - gh); x.stroke(); }
  return c;
}
function crownAt(x, blobs, pal) { crown(x, blobs, pal); }
const FIRS_SMALL = [];
export function initHedge() { if (!FIRS_SMALL.length) for (let v = 0; v < 4; v++) FIRS_SMALL.push((v % 2 ? pine(v) : fir(v)).c); }

// ---------- enamel station sign ----------
export function enamelSign(name, alt, dpr) {
  const w = 300, h = 92, c = mk(w * dpr, (h + 70) * dpr), x = c.getContext('2d'); x.scale(dpr, dpr);
  // posts
  x.fillStyle = '#3c4a5c'; x.fillRect(40, h - 6, 7, 76); x.fillRect(w - 47, h - 6, 7, 76);
  x.fillStyle = '#5c6e86'; x.fillRect(43, h - 6, 2, 76); x.fillRect(w - 44, h - 6, 2, 76);
  const rr = (X, Y, W, H, R) => { x.beginPath(); x.moveTo(X + R, Y); x.arcTo(X + W, Y, X + W, Y + H, R); x.arcTo(X + W, Y + H, X, Y + H, R); x.arcTo(X, Y + H, X, Y, R); x.arcTo(X, Y, X + W, Y, R); x.closePath(); };
  x.shadowColor = 'rgba(40,30,80,0.35)'; x.shadowBlur = 8; x.shadowOffsetY = 3;
  rr(2, 2, w - 4, h - 4, 12); x.fillStyle = '#f4efe4'; x.fill();
  x.shadowColor = 'transparent';
  rr(7, 7, w - 14, h - 14, 9); const g = x.createLinearGradient(0, 7, 0, h - 7); g.addColorStop(0, '#2d5aa6'); g.addColorStop(1, '#1d3f80'); x.fillStyle = g; x.fill();
  x.strokeStyle = '#f4efe4'; x.lineWidth = 2; rr(12, 12, w - 24, h - 24, 6); x.stroke();
  // text
  x.fillStyle = '#fbf7ee'; x.textAlign = 'center'; x.textBaseline = 'middle';
  let fs = 30; x.font = `700 ${fs}px "Avenir Next Condensed", "Arial Narrow", "Helvetica Neue", sans-serif`;
  while (x.measureText(name.toUpperCase()).width > w - 44 && fs > 12) { fs--; x.font = `700 ${fs}px "Avenir Next Condensed", "Arial Narrow", "Helvetica Neue", sans-serif`; }
  x.fillText(name.toUpperCase(), w / 2, h / 2 - 7);
  x.font = '600 13px "Avenir Next", "Helvetica Neue", sans-serif';
  x.fillText(`ALTITUD ${alt} m`, w / 2, h / 2 + 19);
  // gloss and a couple of enamel chips
  const gl = x.createLinearGradient(0, 7, 0, h * 0.5); gl.addColorStop(0, 'rgba(255,255,255,0.28)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
  rr(9, 9, w - 18, h * 0.42, 8); x.fillStyle = gl; x.fill();
  for (const [cx, cy, r] of [[w - 22, 16, 3], [18, h - 18, 2.4]]) { dab(x, cx, cy, r, [60, 60, 70]); dab(x, cx + 0.6, cy + 0.4, r * 0.5, [120, 110, 100]); }
  for (const [cx, cy] of [[16, h / 2], [w - 16, h / 2]]) { dab(x, cx, cy, 3, [200, 196, 186]); dab(x, cx - 0.8, cy - 0.8, 1.2, [255, 255, 255]); }
  return { c, w, h: h + 70 };
}

export { mk, rgb, mix, dab };
export const hashAt = hash2;
