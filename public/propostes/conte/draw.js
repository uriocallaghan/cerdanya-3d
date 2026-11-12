// «Mapa de conte» — the drawing hand.
// Everything that is drawn rather than painted lives here: the little stamps (trees, houses, flocks…),
// the ink lines, the clouds, the title cartouche and the compass. The same code runs offline in Node
// (to bake the overview) and in the browser (to redraw things crisply at any zoom).

// ---------------------------------------------------------------------------------------------
// small deterministic random helper
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const INK = '#43364a';
const SHADOW = 'rgba(64,72,140,0.34)';

function poly(ctx, pts, fill, stroke, lw) {
  ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke(); }
}
function blob(ctx, x, y, rx, ry, fill) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 6.2832); ctx.fillStyle = fill; ctx.fill(); }

// ---------------------------------------------------------------------------------------------
// stamps. Unit = one world pixel at stamp size 1; origin = the foot of the thing.

const FIR = [   // body, sunny side, dark side
  ['#2f7350', '#69a556', '#1f5546'],   // in the sun
  ['#2a674c', '#4b8a52', '#1d4f45'],   // plain
  ['#255a55', '#3a7461', '#1b4550'],   // in shade
  ['#4b7f7c', '#7aaa83', '#3b6a74'],   // far away, gone blue
];
function fir(ctx, shape, tone) {
  const [body, sun, dark] = FIR[tone];
  blob(ctx, 2.0, 0.15, 2.7, 0.95, SHADOW);
  ctx.fillStyle = '#6a4a3c'; ctx.fillRect(-0.32, -1.3, 0.64, 1.5);
  const tiers = shape === 1 ? 4 : shape === 2 ? 2 : 3, H = shape === 1 ? 8.6 : shape === 2 ? 6.2 : 7.4, Wd = shape === 1 ? 2.0 : shape === 2 ? 2.7 : 2.4, lean = shape === 2 ? 0.25 : 0;
  // one silhouette: up the left side, down the right, with a notch under every tier
  const L = [], Rr = [];
  for (let i = 0; i < tiers; i++) {
    const y0 = -1.0 - (H - 1.0) * (i / tiers), y1 = -1.0 - (H - 1.0) * ((i + 1) / tiers), w0 = Wd * (1 - (i / tiers) * 0.72), w1 = Wd * (1 - ((i + 1) / tiers) * 0.72) * 0.55;
    const lx = lean * (i / tiers);
    L.push(-w0 + lx, y0 + (i ? 0.25 : 0), -w1 + lx, y1 + 0.2);
    Rr.push(w0 + lx, y0 + (i ? 0.25 : 0), w1 + lx, y1 + 0.2);
  }
  const top = [lean, -H];
  const pts = [...L, ...top];
  for (let i = Rr.length - 2; i >= 0; i -= 2) pts.push(Rr[i], Rr[i + 1]);
  poly(ctx, pts, body);
  // the dark side
  const dk = [top[0], top[1]];
  for (let i = Rr.length - 2; i >= 0; i -= 2) dk.push(Rr[i], Rr[i + 1]);
  dk.push(Wd * 0.25, -1.0);
  for (let i = 0; i < tiers; i++) { const y1 = -1.0 - (H - 1.0) * ((tiers - i) / tiers); dk.push(0.35 + lean * 0.5, y1 + 1.3); }
  poly(ctx, dk, dark);
  // dabs of light on the sunny side of each tier
  for (let i = 0; i < tiers; i++) {
    const y0 = -1.0 - (H - 1.0) * (i / tiers), y1 = -1.0 - (H - 1.0) * ((i + 1) / tiers), w0 = Wd * (1 - (i / tiers) * 0.72), lx = lean * (i / tiers);
    poly(ctx, [-w0 + lx + 0.15, y0 + (i ? 0.2 : -0.05), -w0 * 0.25 + lx, y0 - 0.1, -w0 * 0.3 + lx, y1 + 0.55], sun);
  }
}

const LEAF = [
  ['#5da04e', '#9ccd5c', '#3c7c4c'],
  ['#4f9150', '#84bd58', '#34704c'],
  ['#6aa870', '#9cc98a', '#4d8a78'],
];
function roundTree(ctx, shape, tone) {
  const [body, sun, dark] = LEAF[tone];
  blob(ctx, 1.9, 0.1, 2.6, 0.9, SHADOW);
  ctx.fillStyle = '#6a4a3c'; ctx.fillRect(-0.3, -1.6, 0.6, 1.7);
  if (shape === 0) {
    blob(ctx, 0, -3.4, 2.5, 2.3, body); blob(ctx, 0.9, -2.7, 1.9, 1.5, dark); blob(ctx, 0.1, -3.3, 2.1, 1.9, body); blob(ctx, -0.8, -4.1, 1.35, 1.1, sun);
  } else {
    blob(ctx, -1.0, -2.9, 1.8, 1.6, body); blob(ctx, 1.1, -3.0, 1.9, 1.7, dark); blob(ctx, 0.9, -3.3, 1.7, 1.5, body); blob(ctx, 0, -4.3, 1.9, 1.6, body);
    blob(ctx, -1.2, -3.3, 1.0, 0.85, sun); blob(ctx, -0.4, -4.7, 1.05, 0.8, sun);
  }
}
function bush(ctx, tone) {
  const [body, sun, dark] = LEAF[tone];
  blob(ctx, 1.0, 0.05, 1.5, 0.5, SHADOW);
  blob(ctx, 0, -0.9, 1.5, 1.05, dark); blob(ctx, -0.15, -1.05, 1.3, 0.9, body); blob(ctx, -0.55, -1.35, 0.6, 0.42, sun);
}

const ROOF = [['#da6440', '#a94634'], ['#e38a55', '#b7603f'], ['#c9523a', '#963a31'], ['#8f8cab', '#6b698b']];
const WALL = '#fff3d6', WALL_SHADE = '#cdbfd2';
// a house seen a little from above and from the left: sunlit front, lilac side wall
function house(ctx, kind, roof, flip) {
  const [rl, rd] = ROOF[roof];
  ctx.save(); if (flip) ctx.scale(-1, 1);
  const lw = 0.2;
  if (kind === 0) {           // gable towards us
    const a = 1.7, hw = 2.2, hr = 1.6, d = 2.0, dy = 0.75;
    poly(ctx, [a, 0, a + d, -dy, a + d + 2.2, -dy + 0.5, a + 2.0, 0.55], SHADOW);
    poly(ctx, [a, 0, a + d, -dy, a + d, -hw - dy, a, -hw], flip ? '#e9dcc6' : WALL_SHADE, INK, lw);
    poly(ctx, [-a, 0, a, 0, a, -hw, 0, -hw - hr, -a, -hw], WALL, INK, lw);
    poly(ctx, [0, -hw - hr, d, -hw - hr - dy, a + d + 0.35, -hw - dy + 0.25, a + 0.35, -hw + 0.25], flip ? rl : rd, INK, lw);
    ctx.strokeStyle = rl; ctx.lineWidth = 0.6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-a - 0.35, -hw + 0.25); ctx.lineTo(0, -hw - hr); ctx.stroke();
    ctx.fillStyle = '#6b4638'; ctx.fillRect(-0.4, -1.15, 0.8, 1.15); ctx.fillStyle = '#5b5876'; ctx.fillRect(-1.15, -1.75, 0.5, 0.55); ctx.fillRect(0.65, -1.75, 0.5, 0.55);
  } else if (kind === 1) {    // long side towards us
    const a = 2.4, hw = 1.9, hr = 1.5, d = 1.5, dy = 0.6;
    poly(ctx, [a, 0, a + d, -dy, a + d + 2.0, -dy + 0.5, a + 1.9, 0.55], SHADOW);
    poly(ctx, [a, 0, a + d, -dy, a + d, -hw - dy, a + d * 0.5, -hw - hr - dy * 0.5, a, -hw], flip ? '#e9dcc6' : WALL_SHADE, INK, lw);
    poly(ctx, [-a, 0, a, 0, a, -hw, -a, -hw], WALL, INK, lw);
    poly(ctx, [-a - 0.35, -hw + 0.1, a + 0.3, -hw + 0.1, a + d * 0.5 + 0.2, -hw - hr - dy * 0.5, -a + d * 0.5 - 0.2, -hw - hr - dy * 0.5], flip ? rd : rl, INK, lw);
    ctx.fillStyle = '#6b4638'; ctx.fillRect(-0.35, -1.1, 0.75, 1.1); ctx.fillStyle = '#5b5876'; ctx.fillRect(-1.75, -1.4, 0.55, 0.55); ctx.fillRect(1.2, -1.4, 0.55, 0.55);
  } else {                    // barn: low and wide
    const a = 2.1, hw = 1.5, hr = 1.25, d = 2.4, dy = 0.85;
    poly(ctx, [a, 0, a + d, -dy, a + d + 1.8, -dy + 0.5, a + 1.8, 0.5], SHADOW);
    poly(ctx, [a, 0, a + d, -dy, a + d, -hw - dy, a, -hw], flip ? '#e6d2b4' : '#c2b0bc', INK, lw);
    poly(ctx, [-a, 0, a, 0, a, -hw, 0, -hw - hr, -a, -hw], '#f0dcb4', INK, lw);
    poly(ctx, [0, -hw - hr, d, -hw - hr - dy, a + d + 0.35, -hw - dy + 0.25, a + 0.35, -hw + 0.25], flip ? rl : rd, INK, lw);
    ctx.strokeStyle = rl; ctx.lineWidth = 0.6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-a - 0.35, -hw + 0.25); ctx.lineTo(0, -hw - hr); ctx.stroke();
    ctx.fillStyle = '#7a5038'; ctx.fillRect(-0.75, -1.05, 1.5, 1.05);
  }
  ctx.restore();
}
function church(ctx, big) {
  const s = big ? 1.25 : 1; ctx.save(); ctx.scale(s, s);
  const lw = 0.2 / s, [rl, rd] = ROOF[0];
  // nave
  const a = 2.6, hw = 2.5, hr = 1.7, d = 1.7, dy = 0.65, ox = 1.2;
  poly(ctx, [ox + a, 0, ox + a + d, -dy, ox + a + d + 2.6, -dy + 0.6, ox + a + 2.4, 0.65], SHADOW);
  poly(ctx, [ox + a, 0, ox + a + d, -dy, ox + a + d, -hw - dy, ox + a + d * 0.5, -hw - hr - dy * 0.5, ox + a, -hw], WALL_SHADE, INK, lw);
  poly(ctx, [ox - a, 0, ox + a, 0, ox + a, -hw, ox - a, -hw], WALL, INK, lw);
  poly(ctx, [ox - a - 0.3, -hw + 0.1, ox + a + 0.3, -hw + 0.1, ox + a + d * 0.5 + 0.2, -hw - hr - dy * 0.5, ox - a + d * 0.5 - 0.2, -hw - hr - dy * 0.5], rl, INK, lw);
  ctx.fillStyle = '#5b5876'; for (const x of [0.2, 1.6, 3.0]) { ctx.beginPath(); ctx.ellipse(ox - 1.6 + x, -1.5, 0.28, 0.5, 0, 0, 6.2832); ctx.fill(); }
  // tower
  if (big) {
    const tw = 1.25, th = 7.2, tx = -2.2;
    poly(ctx, [tx + tw, 0, tx + tw + 0.9, -0.35, tx + tw + 0.9, -th - 0.35, tx + tw, -th], WALL_SHADE, INK, lw);
    poly(ctx, [tx - tw, 0, tx + tw, 0, tx + tw, -th, tx - tw, -th], WALL, INK, lw);
    poly(ctx, [tx - tw - 0.3, -th + 0.1, tx + tw + 0.3, -th + 0.1, tx + 0.35, -th - 2.5], rl, INK, lw);
    poly(ctx, [tx + tw + 0.3, -th + 0.1, tx + tw + 1.2, -th - 0.3, tx + 0.35, -th - 2.5], rd, INK, lw);
    ctx.fillStyle = '#5b5876'; ctx.beginPath(); ctx.ellipse(tx, -th + 1.5, 0.42, 0.8, 0, 0, 6.2832); ctx.fill();
    ctx.fillRect(tx - 0.3, -3.6, 0.6, 0.8); ctx.fillStyle = '#6b4638'; ctx.fillRect(tx - 0.45, -1.3, 0.9, 1.3);
    ctx.strokeStyle = INK; ctx.lineWidth = 0.22; ctx.beginPath(); ctx.moveTo(tx + 0.35, -th - 2.5); ctx.lineTo(tx + 0.35, -th - 3.5); ctx.moveTo(tx - 0.1, -th - 3.1); ctx.lineTo(tx + 0.8, -th - 3.1); ctx.stroke();
  } else {
    // a bell-gable over the west end
    const tx = ox - a + 0.9;
    poly(ctx, [tx - 0.85, -hw - 0.2, tx + 0.85, -hw - 0.2, tx + 0.85, -hw - 2.3, tx, -hw - 3.1, tx - 0.85, -hw - 2.3], WALL, INK, lw);
    ctx.fillStyle = '#5b5876'; ctx.beginPath(); ctx.ellipse(tx, -hw - 1.6, 0.34, 0.5, 0, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#6b4638'; ctx.fillRect(ox - 0.4, -1.3, 0.8, 1.3);
  }
  ctx.restore();
}
function sheep(ctx, flip, dark) {
  ctx.save(); if (flip) ctx.scale(-1, 1);
  blob(ctx, 0.7, 0.05, 1.3, 0.38, SHADOW);
  ctx.strokeStyle = '#4a3d44'; ctx.lineWidth = 0.22; ctx.beginPath(); ctx.moveTo(-0.5, -0.5); ctx.lineTo(-0.5, 0); ctx.moveTo(0.45, -0.5); ctx.lineTo(0.45, 0); ctx.stroke();
  blob(ctx, 0, -0.85, 1.05, 0.68, dark ? '#5b4a48' : '#d9d2dc'); blob(ctx, -0.1, -0.98, 0.92, 0.55, dark ? '#74605a' : '#fffaf0');
  blob(ctx, -1.0, -1.05, 0.36, 0.32, '#4a3d44');
  ctx.restore();
}
function cow(ctx, flip, kind) {
  ctx.save(); if (flip) ctx.scale(-1, 1);
  blob(ctx, 0.9, 0.05, 1.9, 0.5, SHADOW);
  ctx.strokeStyle = '#4a3530'; ctx.lineWidth = 0.3; ctx.beginPath(); for (const x of [-1.0, -0.55, 0.7, 1.1]) { ctx.moveTo(x, -0.7); ctx.lineTo(x, 0); } ctx.stroke();
  const body = kind ? '#fff6e6' : '#9a6240', lightc = kind ? '#ffffff' : '#b9794c';
  blob(ctx, 0, -1.25, 1.55, 0.78, body); blob(ctx, -0.2, -1.42, 1.2, 0.5, lightc);
  if (kind) { blob(ctx, 0.5, -1.3, 0.5, 0.4, '#7a4c36'); blob(ctx, -0.6, -1.05, 0.32, 0.26, '#7a4c36'); }
  blob(ctx, -1.65, -1.5, 0.5, 0.42, kind ? '#7a4c36' : '#80503a');
  ctx.restore();
}
function haystack(ctx) {
  blob(ctx, 1.1, 0.05, 1.7, 0.55, SHADOW);
  ctx.beginPath(); ctx.moveTo(-1.25, 0); ctx.quadraticCurveTo(-1.35, -2.1, 0, -2.3); ctx.quadraticCurveTo(1.35, -2.1, 1.25, 0); ctx.closePath(); ctx.fillStyle = '#d9a94a'; ctx.fill();
  ctx.beginPath(); ctx.moveTo(-1.2, -0.1); ctx.quadraticCurveTo(-1.3, -2.05, -0.05, -2.25); ctx.quadraticCurveTo(0.5, -1.2, 0.2, -0.05); ctx.closePath(); ctx.fillStyle = '#f2cf6a'; ctx.fill();
}
function flowers(ctx, c, seed) {
  const r = rng(seed);
  for (let i = 0; i < 5; i++) blob(ctx, (r() - 0.5) * 3.4, -r() * 1.7, 0.3, 0.3, i === 4 ? '#fffbe8' : c);
}
function pond(ctx) {
  blob(ctx, 0, -2.2, 6.6, 3.0, '#e4f1f4'); blob(ctx, 0, -2.2, 6.1, 2.6, '#4f9cdc');
  ctx.fillStyle = '#9fd0f0'; ctx.fillRect(-3.4, -2.9, 2.6, 0.3); ctx.fillRect(-1.0, -1.7, 3.2, 0.3); ctx.fillRect(1.2, -3.3, 1.8, 0.28);
}
function boulder(ctx) {
  blob(ctx, 0.7, 0.05, 1.3, 0.4, SHADOW);
  poly(ctx, [-1.1, 0, -0.8, -1.0, 0.1, -1.4, 0.9, -0.9, 1.1, 0], '#b7b0c8'); poly(ctx, [-1.1, 0, -0.8, -1.0, 0.1, -1.4, -0.1, -0.2], '#eee6e2');
}

const TUFT = ['#5a9c4e', '#86b850', '#9aa85c'];
function tuft(ctx, tone, v) {
  ctx.strokeStyle = TUFT[tone]; ctx.lineWidth = 0.24; ctx.lineCap = 'round'; ctx.beginPath();
  if (v) { ctx.moveTo(-0.8, 0); ctx.lineTo(-1.1, -0.9); ctx.moveTo(-0.1, 0); ctx.lineTo(-0.1, -1.2); ctx.moveTo(0.6, 0); ctx.lineTo(1.0, -0.85); }
  else { ctx.moveTo(-0.5, 0); ctx.lineTo(-0.9, -1.0); ctx.moveTo(0.2, 0); ctx.lineTo(0.3, -1.15); ctx.moveTo(1.5, 0.1); ctx.lineTo(1.6, -0.6); ctx.moveTo(2.1, 0.1); ctx.lineTo(2.5, -0.5); }
  ctx.stroke();
}
function crag(ctx, v) {
  ctx.lineCap = 'round'; ctx.lineWidth = 0.26;
  ctx.strokeStyle = '#8c86b6'; ctx.beginPath();
  if (v) { ctx.moveTo(0, -2.2); ctx.lineTo(0.9, -0.2); ctx.moveTo(0, -2.2); ctx.lineTo(1.9, -1.0); ctx.moveTo(0.9, -0.2); ctx.lineTo(1.3, 0.5); }
  else { ctx.moveTo(-0.2, -1.8); ctx.lineTo(0.5, 0); ctx.moveTo(0.8, -1.3); ctx.lineTo(1.5, 0.3); ctx.moveTo(1.9, -0.8); ctx.lineTo(2.3, 0.2); }
  ctx.stroke();
  ctx.strokeStyle = '#fffaf0'; ctx.beginPath();
  if (v) { ctx.moveTo(0, -2.2); ctx.lineTo(-1.1, -0.3); } else { ctx.moveTo(-0.2, -1.8); ctx.lineTo(-1.0, -0.4); }
  ctx.stroke();
}

// [name, bounding box x0,y0,x1,y1 in units, draw]
export const SPRITES = [];
const add = (name, box, draw) => { SPRITES.push({ name, box, draw }); };
for (let tone = 0; tone < 4; tone++) for (let shape = 0; shape < 3; shape++) add(`fir${shape}${tone}`, [-3.2, -9.2, 5.2, 1.4], (c) => fir(c, shape, tone));
for (let tone = 0; tone < 3; tone++) for (let shape = 0; shape < 2; shape++) add(`tree${shape}${tone}`, [-3.4, -6.4, 5, 1.3], (c) => roundTree(c, shape, tone));
for (let tone = 0; tone < 3; tone++) add(`bush${tone}`, [-2, -2.4, 2.8, 0.8], (c) => bush(c, tone));
for (let k = 0; k < 3; k++) for (let roof = 0; roof < 4; roof++) for (let f = 0; f < 2; f++) add(`house${k}${roof}${f}`, [-7.4, -5.6, 7.4, 1], (c) => house(c, k, roof, f));
add('chapel', [-3, -7, 7.6, 1.1], (c) => church(c, false));
add('church', [-5, -14.2, 9.4, 1.4], (c) => church(c, true));
for (let f = 0; f < 2; f++) for (let d = 0; d < 2; d++) add(`sheep${f}${d}`, [-2.3, -2, 2.3, 0.6], (c) => sheep(c, f, d));
for (let f = 0; f < 2; f++) for (let k = 0; k < 2; k++) add(`cow${f}${k}`, [-3.2, -2.5, 3.2, 0.8], (c) => cow(c, f, k));
add('hay', [-1.8, -2.8, 3.2, 0.8], haystack);
['#ffffff', '#ffe36a', '#f79ac0', '#e8534a', '#b79cf0'].forEach((c, i) => add(`flowers${i}`, [-2.3, -2.3, 2.3, 0.6], (ctx) => flowers(ctx, c, 40 + i)));
add('pond', [-7, -5.6, 7, 1.2], pond);
add('boulder', [-1.6, -1.9, 2.4, 0.7], boulder);
for (let t = 0; t < 3; t++) for (let v = 0; v < 2; v++) add(`tuft${t}${v}`, [-1.5, -1.6, 3, 0.5], (c) => tuft(c, t, v));
for (let v = 0; v < 2; v++) add(`crag${v}`, [-1.6, -2.7, 2.8, 0.9], (c) => crag(c, v));
export const KIND = Object.fromEntries(SPRITES.map((s, i) => [s.name, i]));

// Render every sprite once at `scale` px per unit and remember where it sits.
export function buildAtlas(makeCanvas, scale) {
  const pad = 2, n = SPRITES.length;
  const sx = new Float32Array(n), sy = new Float32Array(n), sw = new Float32Array(n), sh = new Float32Array(n);
  let x = pad, y = pad, rowH = 0, W = 0;
  const maxW = Math.max(512, Math.ceil(Math.sqrt(n) * 14 * scale));
  for (let i = 0; i < n; i++) {
    const b = SPRITES[i].box, w = Math.ceil((b[2] - b[0]) * scale), h = Math.ceil((b[3] - b[1]) * scale);
    if (x + w + pad > maxW) { x = pad; y += rowH + pad; rowH = 0; }
    sx[i] = x; sy[i] = y; sw[i] = w; sh[i] = h; x += w + pad; rowH = Math.max(rowH, h); W = Math.max(W, x);
  }
  const canvas = makeCanvas(W, y + rowH + pad), ctx = canvas.getContext('2d');
  for (let i = 0; i < n; i++) {
    const b = SPRITES[i].box;
    ctx.save(); ctx.beginPath(); ctx.rect(sx[i], sy[i], sw[i], sh[i]); ctx.clip();
    ctx.translate(sx[i] - b[0] * scale, sy[i] - b[1] * scale); ctx.scale(scale, scale);
    SPRITES[i].draw(ctx); ctx.restore();
  }
  return { canvas, sx, sy, sw, sh, scale };
}

// Stamps are packed as Uint16 triplets: x·16, y·16, kind | size·64 << 8 … drawn back to front (they are stored sorted).
export const STAMP_Q = 16;
export function drawStamps(ctx, atlas, data, from, to, z, tx, ty, x0, x1) {
  const { canvas, sx, sy, sw, sh, scale } = atlas, k = z / scale;
  for (let i = from; i < to; i++) {
    const o = i * 3, wx = data[o] / STAMP_Q;
    if (wx < x0 || wx > x1) continue;
    const kind = data[o + 2] & 255, s = (data[o + 2] >> 8) / 64, b = SPRITES[kind].box;
    const f = s * k;
    ctx.drawImage(canvas, sx[kind], sy[kind], sw[kind], sh[kind], wx * z + tx + b[0] * s * z, (data[o + 1] / STAMP_Q) * z + ty + b[1] * s * z, sw[kind] * f, sh[kind] * f);
  }
}

// ---------------------------------------------------------------------------------------------
// ink lines: polylines with a width per vertex, drawn as tapering strokes
export const INKS = ['#3a3150', '#4b4668', '#636a92', '#8089b0'];
export function drawInk(ctx, lines, z, tx, ty, x0, y0, x1, y1) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const ln of lines) {
    if (ln.b[2] < x0 || ln.b[0] > x1 || ln.b[3] < y0 || ln.b[1] > y1) continue;
    const p = ln.p, n = p.length / 3;
    ctx.strokeStyle = INKS[ln.c];
    // strokes are split in runs of similar width, so the line swells and thins like a pen
    let i = 0;
    while (i < n - 1) {
      let j = i + 1; const w0 = p[i * 3 + 2];
      ctx.beginPath(); ctx.moveTo(p[i * 3] * z + tx, p[i * 3 + 1] * z + ty);
      while (j < n) { ctx.lineTo(p[j * 3] * z + tx, p[j * 3 + 1] * z + ty); if (Math.abs(p[j * 3 + 2] - w0) > 0.12) break; j++; }
      if (j >= n) j = n - 1;
      ctx.lineWidth = Math.max(0.5, ((w0 + p[j * 3 + 2]) / 2) * z);
      ctx.stroke();
      i = j;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// clouds. A cumulus is a pile of lobes, each with a crisp white crown and a blue-lilac underside,
// stacked back to front. Drawn around (0,0) = middle of the flat base; grows upwards to -h.
export function drawCloud(ctx, w, h, seed, opt = {}) {
  const r = rng(seed), lobes = [];
  const n = opt.lobes || Math.round(16 + (w / Math.max(h, 1)) * 10 + (h / w) * 26);
  const towers = opt.towers || 1 + Math.floor(r() * 2.99);
  const peaks = [];
  for (let i = 0; i < towers; i++) peaks.push({ x: (towers === 1 ? (r() - 0.5) * 0.3 : -0.3 + (0.6 * i) / (towers - 1) + (r() - 0.5) * 0.14), h: i === 0 ? 1 : 0.5 + r() * 0.42, w: 0.2 + r() * 0.1 });
  if (towers > 1) { const s = Math.floor(r() * towers); const t = peaks[0].h; peaks[0].h = peaks[s].h; peaks[s].h = t; }
  const profile = (u) => {   // u in -0.5..0.5 → height fraction
    let v = 0.34 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u) * 2, 2.4)), 0.5);
    for (const p of peaks) { const d = (u - p.x) / p.w; v = Math.max(v, p.h * Math.exp(-d * d * 1.4)); }
    return v * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u) * 2, 4)), 0.5);
  };
  // crown lobes right on the profile so the outline is bumpy and full
  const m = Math.min(w, h * 2.6), crown = Math.round(n * 0.9);
  for (let i = 0; i < crown; i++) {
    const u = -0.48 + (0.96 * (i + r() * 0.8)) / crown, top = profile(u) * h, rad = (0.045 + r() * 0.06) * m;
    if (top < rad * 0.6) continue;
    lobes.push({ x: u * w, y: -Math.max(rad * 0.4, top - rad * 0.85), r: rad });
  }
  // …and a row of small ones riding on them, so the edge stays lively when seen close
  for (let i = 0; i < crown * 2; i++) {
    const u = -0.47 + (0.94 * (i + r())) / (crown * 2), top = profile(u) * h, rad = (0.016 + r() * 0.024) * m;
    if (top < rad * 3) continue;
    lobes.push({ x: u * w, y: -(top + rad * (0.2 + r() * 0.7)), r: rad });
  }
  const body = () => {
    ctx.beginPath();
    ctx.moveTo(-w * 0.5, 0);
    for (let i = 0; i <= 60; i++) { const u = -0.5 + i / 60; ctx.lineTo(u * w, -profile(u) * h * 0.9); }
    ctx.lineTo(w * 0.5, 0); ctx.closePath();
    for (let i = 0; i < 12; i++) { const x = (-0.44 + (0.88 * i) / 11) * w, rr = w * 0.055; ctx.moveTo(x + rr, 0); ctx.ellipse(x, 0, rr, Math.min(rr * 0.5, h * 0.05), 0, 0, 6.2832); }
    for (const l of lobes) { ctx.moveTo(l.x + l.r, l.y); ctx.arc(l.x, l.y, l.r, 0, 6.2832); }
  };
  const lit = opt.lit || '#ffffff', shade = opt.shade || '#cbd6f4', deep = opt.deep || '#b3c0ea';
  body(); ctx.fillStyle = lit; ctx.fill();
  ctx.save(); body(); ctx.clip();
  // shadow masses: crisp-edged, on the side away from the sun and under every swelling
  const masses = Math.round(3 + n * 0.16);
  for (let i = 0; i < masses * 3; i++) {
    const u = (r() - 0.5) * 0.86, top = profile(u) * h;
    // keep to the flank away from the sun (the light comes from the left)
    if (profile(u + 0.03) > profile(u - 0.03) && r() < 0.85) continue;
    const t = 0.1 + r() * 0.5, cy = -t * top, rad = (0.08 + r() * 0.09) * m;
    ctx.fillStyle = shade;
    ctx.beginPath();
    for (let k = 0; k < 5; k++) { const ax = u * w + (r() - 0.35) * rad * 2.2, ay = cy + (r() - 0.25) * rad * 1.3, rr = rad * (0.55 + r() * 0.5); ctx.moveTo(ax + rr, ay); ctx.arc(ax, ay, rr, 0, 6.2832); }
    ctx.fill();
    // white puffs biting into the upper-left of the shadow
    ctx.fillStyle = lit;
    for (let k = 0; k < 4; k++) { const ax = u * w + (r() - 0.8) * rad * 1.9, ay = cy - rad * (0.5 + r() * 0.6), rr = rad * (0.4 + r() * 0.35); ctx.beginPath(); ctx.arc(ax, ay, rr, 0, 6.2832); ctx.fill(); }
  }
  // the underside: a band of shade with a scalloped top, then a deeper flat base
  const bh = Math.max(h * 0.16, Math.min(h * 0.3, m * 0.14));
  ctx.fillStyle = shade; ctx.beginPath(); ctx.rect(-w * 0.6, -bh * 0.75, w * 1.2, bh);
  for (let i = 0; i < 16; i++) { const x = (-0.5 + (i + r()) / 16) * w, rr = bh * (0.35 + r() * 0.4); ctx.moveTo(x + rr, -bh * 0.75); ctx.arc(x, -bh * 0.75, rr, 0, 6.2832); }
  ctx.fill();
  ctx.fillStyle = lit; for (let i = 0; i < 10; i++) { const x = (-0.5 + (i + r()) / 10) * w, rr = bh * (0.22 + r() * 0.25); ctx.beginPath(); ctx.arc(x - rr * 0.4, -bh * (0.95 + r() * 0.5), rr, 0, 6.2832); ctx.fill(); }
  const g = ctx.createLinearGradient(0, -bh * 0.7, 0, 0); g.addColorStop(0, 'rgba(160,176,230,0)'); g.addColorStop(1, 'rgba(160,176,230,0.85)');
  ctx.fillStyle = g; ctx.fillRect(-w * 0.6, -bh * 0.7, w * 1.2, bh * 0.75);
  ctx.fillStyle = deep; ctx.beginPath(); for (let i = 0; i < 9; i++) { const x = (-0.5 + (i + r()) / 9) * w, rr = bh * (0.2 + r() * 0.22); ctx.moveTo(x + rr, 0); ctx.ellipse(x, bh * 0.05, rr * 1.8, rr, 0, 0, 6.2832); } ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------
// lettering helpers
export const SERIF = '"Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua","URW Palladio L",Georgia,"Times New Roman",serif';

// text set along an arc (cx,cy = centre of the chord; bend>0 arches upwards), letter by letter
export function arcText(ctx, text, cx, cy, size, spacing, bend, fill, halo, haloW) {
  const chars = [...text], ws = chars.map((c) => ctx.measureText(c).width + spacing), total = ws.reduce((a, b) => a + b, 0) - spacing;
  const R = bend ? total / (2 * Math.sin(Math.min(1.2, Math.abs(bend)) )) : 0;
  let x = -total / 2;
  const place = (fn) => {
    let xx = x;
    chars.forEach((c, i) => {
      const mid = xx + (ws[i] - spacing) / 2;
      ctx.save();
      if (bend) { const a = mid / R, s = Math.sign(bend); ctx.translate(cx + R * Math.sin(a), cy + s * (R - R * Math.cos(a)) - s * (R - R * Math.cos(total / 2 / R))); ctx.rotate(s * a); }
      else ctx.translate(cx + mid, cy);
      fn(c); ctx.restore(); xx += ws[i];
    });
  };
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  if (halo) { ctx.strokeStyle = halo; ctx.lineWidth = haloW; ctx.lineJoin = 'round'; place((c) => ctx.strokeText(c, 0, 0)); }
  ctx.fillStyle = fill; place((c) => ctx.fillText(c, 0, 0));
  return total;
}

// the title: a paper ribbon with the name of the valley. Drawn around (0,0), `u` = unit size.
export function drawCartouche(ctx, u, title, sub) {
  const W = 300 * u, Hh = 74 * u;
  ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const wave = (x) => Math.sin((x / W) * Math.PI) * -9 * u;         // gentle arch
  const band = (x0, x1, y0, y1, fill, stroke) => {
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) { const x = x0 + ((x1 - x0) * i) / 24; ctx.lineTo(x, y0 + wave(x + W / 2)); }
    for (let i = 24; i >= 0; i--) { const x = x0 + ((x1 - x0) * i) / 24; ctx.lineTo(x, y1 + wave(x + W / 2)); }
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.6 * u; ctx.stroke(); }
  };
  // shadow
  ctx.save(); ctx.translate(4 * u, 6 * u); ctx.globalAlpha = 0.22; band(-W / 2, W / 2, -Hh / 2, Hh / 2, '#5a5fa0'); ctx.restore();
  // folded tails
  for (const s of [-1, 1]) {
    ctx.save(); ctx.scale(s, 1);
    const x0 = W / 2 - 26 * u, x1 = W / 2 + 34 * u, y0 = -Hh / 2 + 16 * u, y1 = Hh / 2 + 16 * u;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y0 - 4 * u); ctx.lineTo(x1 - 16 * u, (y0 + y1) / 2 - 2 * u); ctx.lineTo(x1, y1 - 4 * u); ctx.lineTo(x0, y1); ctx.closePath();
    ctx.fillStyle = '#ecd9ae'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.6 * u; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x0, y1); ctx.lineTo(W / 2, Hh / 2); ctx.lineTo(x0, Hh / 2 - 2 * u + 0); ctx.closePath(); ctx.fillStyle = '#b89c78'; ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  band(-W / 2, W / 2, -Hh / 2, Hh / 2, '#fff6dc', INK);
  // inner rule
  ctx.save(); ctx.globalAlpha = 0.8;
  for (const yy of [-Hh / 2 + 7 * u, Hh / 2 - 7 * u]) { ctx.beginPath(); for (let i = 0; i <= 24; i++) { const x = -W / 2 + 10 * u + ((W - 20 * u) * i) / 24; ctx.lineTo(x, yy + wave(x + W / 2)); } ctx.strokeStyle = '#c0553a'; ctx.lineWidth = 1.1 * u; ctx.stroke(); }
  ctx.restore();
  ctx.font = `italic 700 ${44 * u}px ${SERIF}`;
  arcText(ctx, title, 0, 8 * u - 9 * u + 6 * u, 44 * u, 2.2 * u, 0.12, '#8a2f26');
  ctx.font = `600 ${10.5 * u}px ${SERIF}`;
  arcText(ctx, sub, 0, Hh / 2 - 12 * u - 3 * u, 10.5 * u, 2.6 * u, 0.1, '#5a4a56');
  ctx.restore();
}

// compass rose around (0,0), radius r
export function drawCompass(ctx, r) {
  ctx.save(); ctx.lineJoin = 'round';
  const wob = rng(7);
  ctx.beginPath(); for (let i = 0; i <= 60; i++) { const a = (i / 60) * 6.2832, rr = r * (0.8 + (wob() - 0.5) * 0.012); ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } ctx.closePath();
  ctx.fillStyle = 'rgba(255,246,220,0.86)'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = r * 0.028; ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, r * 0.7, 0, 6.2832); ctx.strokeStyle = '#c0553a'; ctx.lineWidth = r * 0.02; ctx.stroke();
  for (let i = 0; i < 32; i++) { const a = (i / 32) * 6.2832; ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7); ctx.lineTo(Math.cos(a) * r * (i % 4 ? 0.75 : 0.8), Math.sin(a) * r * (i % 4 ? 0.75 : 0.8)); ctx.strokeStyle = INK; ctx.lineWidth = r * 0.018; ctx.stroke(); }
  const star = (len, wid, rot, c1, c2) => {
    for (let i = 0; i < 4; i++) {
      const a = rot + (i * Math.PI) / 2, ca = Math.cos(a), sa = Math.sin(a), px = -sa, py = ca;
      poly(ctx, [ca * len, sa * len, px * wid, py * wid, 0, 0], c1, INK, r * 0.02);
      poly(ctx, [ca * len, sa * len, -px * wid, -py * wid, 0, 0], c2, INK, r * 0.02);
    }
  };
  star(r * 0.56, r * 0.1, Math.PI / 4, '#f3d98a', '#c79a4a');
  star(r * 0.98, r * 0.13, -Math.PI / 2, '#fff6dc', '#c0553a');
  blob(ctx, 0, 0, r * 0.06, r * 0.06, INK);
  ctx.font = `italic 700 ${r * 0.42}px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.lineWidth = r * 0.12; ctx.strokeStyle = '#fff6dc'; ctx.strokeText('N', 0, -r * 1.06); ctx.fillStyle = '#8a2f26'; ctx.fillText('N', 0, -r * 1.06);
  ctx.restore();
}

// a hot-air balloon, for the sky over the plain. Around (0,0) = basket; height ≈ 3.2·r
export function drawBalloon(ctx, r, c1, c2) {
  ctx.save(); ctx.lineJoin = 'round';
  ctx.strokeStyle = INK; ctx.lineWidth = r * 0.035;
  ctx.beginPath(); ctx.moveTo(-r * 0.16, -r * 0.2); ctx.lineTo(-r * 0.42, -r * 1.25); ctx.moveTo(r * 0.16, -r * 0.2); ctx.lineTo(r * 0.42, -r * 1.25); ctx.stroke();
  poly(ctx, [-r * 0.18, 0, r * 0.18, 0, r * 0.2, -r * 0.26, -r * 0.2, -r * 0.26], '#b98552', INK, r * 0.035);
  const body = () => { ctx.beginPath(); ctx.moveTo(-r * 0.42, -r * 1.2); ctx.bezierCurveTo(-r * 1.25, -r * 1.9, -r * 1.15, -r * 3.3, 0, -r * 3.3); ctx.bezierCurveTo(r * 1.15, -r * 3.3, r * 1.25, -r * 1.9, r * 0.42, -r * 1.2); ctx.closePath(); };
  body(); ctx.fillStyle = c1; ctx.fill();
  ctx.save(); body(); ctx.clip();
  ctx.fillStyle = c2; for (const x of [-0.78, -0.02, 0.74]) { ctx.beginPath(); ctx.ellipse(x * r, -r * 2.2, r * 0.19, r * 1.3, 0, 0, 6.2832); ctx.fill(); }
  ctx.fillStyle = 'rgba(70,70,150,0.22)'; ctx.beginPath(); ctx.ellipse(r * 0.75, -r * 2.1, r * 0.75, r * 1.4, 0, 0, 6.2832); ctx.fill();
  ctx.restore();
  body(); ctx.strokeStyle = INK; ctx.lineWidth = r * 0.04; ctx.stroke();
  ctx.restore();
}
