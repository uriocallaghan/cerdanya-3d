// «Per pintar» — shared ink shapes (used by the offline build for the region mask
// and by the page to draw the colouring-book line art). World units, y grows down.

export const R = {
  SKY: 0, MEADOW: 1, FIELD: 2, FOREST: 3, ROCK: 4, SNOW: 5, WATER: 6,
  WALL: 7, ROOF: 8, CLOUD: 9, SUN: 10, SHEEP: 11, COW: 12, TOWER: 13, TRUNK: 14, BROAD: 15,
};

// deterministic pseudo-random
export function rnd(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

const P = (arr, x, y, sx, sy = sx) => { const o = new Array(arr.length); for (let i = 0; i < arr.length; i += 2) { o[i] = x + arr[i] * sx; o[i + 1] = y + arr[i + 1] * sy; } return o; };
function circle(cx, cy, rx, ry = rx, n = 18, a0 = 0) { const o = []; for (let i = 0; i < n; i++) { const a = a0 + (i / n) * Math.PI * 2; o.push(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry); } return o; }

// ---- fir tree: three zig-zag tiers + trunk. v in [0,1) varies the shape
const FIR = [0, -1, 0.3, -0.69, 0.16, -0.67, 0.42, -0.38, 0.25, -0.36, 0.52, -0.1, 0.09, -0.1, 0.09, 0, -0.09, 0, -0.09, -0.1, -0.52, -0.1, -0.25, -0.36, -0.42, -0.38, -0.16, -0.67, -0.3, -0.69];
export function fir(x, y, s, v) {
  const h = s * (21 + v * 7), w = s * (12 + ((v * 7.3) % 1) * 3);
  const lean = (((v * 13.7) % 1) - 0.5) * 0.08;
  const p = P(FIR, x, y, w, h); for (let i = 0; i < p.length; i += 2) p[i] += (y - p[i + 1]) * lean;
  return { fills: [{ r: R.FOREST, pts: p }], lines: [] };
}
// round broadleaf tree (lower valley, by the rivers)
export function broad(x, y, s, v) {
  const h = s * (16 + v * 5), w = s * (11 + v * 3);
  const crown = [];
  const n = 7; for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + ((i + 0.5) / n - 0.5) * Math.PI * 2; for (let k = 0; k <= 4; k++) { const b = a - Math.PI / n + (k / 4) * (Math.PI * 2 / n); const bump = 1 + 0.13 * Math.sin((k / 4) * Math.PI); crown.push(x + Math.cos(b) * w * 0.5 * bump, y - h * 0.62 + Math.sin(b) * h * 0.4 * bump); } }
  const trunk = [x - s * 1.3, y, x + s * 1.3, y, x + s * 1.1, y - h * 0.3, x - s * 1.1, y - h * 0.3];
  return { fills: [{ r: R.TRUNK, pts: trunk }, { r: R.BROAD, pts: crown }], lines: [] };
}

// ---- storybook house in 3/4 view. f = ±1 mirror
export function house(x, y, s, v, f = 1) {
  const w = s * 20;
  const t = (arr) => P(arr, x, y, w * f, w);
  const tall = 0.5 + v * 0.18;
  const gable = t([-0.5, 0, 0, 0, 0, -tall, -0.25, -tall - 0.32, -0.5, -tall]);
  const side = t([0, 0, 0.62, -0.07, 0.62, -tall - 0.06, 0, -tall]);
  const roof = t([-0.27, -tall - 0.36, 0.4, -tall - 0.45, 0.72, -tall - 0.04, 0.04, -tall + 0.04]);
  const eave = t([-0.56, -tall + 0.03, -0.27, -tall - 0.36]);
  const door = t([-0.32, 0, -0.32, -0.26, -0.18, -0.26, -0.18, 0]);
  const win = t([0.22, -0.2, 0.38, -0.22, 0.38, -0.36, 0.22, -0.34]);
  const winX = t([0.3, -0.21, 0.3, -0.35]), winY = t([0.22, -0.27, 0.38, -0.29]);
  const lines = [{ pts: eave }, { pts: door }, { pts: win, closed: true }, { pts: winX, w: 0.6 }, { pts: winY, w: 0.6 }];
  if (v > 0.55) lines.push({ pts: t([0.2, -tall - 0.4, 0.2, -tall - 0.58, 0.3, -tall - 0.59, 0.3, -tall - 0.42]) }); // chimney
  return { fills: [{ r: R.WALL, pts: gable, shade: 0.85 }, { r: R.WALL, pts: side, shade: 0.45 }, { r: R.ROOF, pts: roof }], lines };
}
// ---- romanesque church: nave + square bell tower with pyramid roof
export function church(x, y, s, v, f = 1) {
  const w = s * 20;
  const t = (arr) => P(arr, x, y, w * f, w);
  const nave = house(x + w * 0.35 * f, y, s * 1.15, 0.2, f);
  const tw = 0.34, th = 1.25;
  const front = t([-0.5, 0.02, -0.5 + tw, 0.02, -0.5 + tw, -th, -0.5, -th]);
  const side = t([-0.5 + tw, 0.02, -0.5 + tw + 0.2, -0.03, -0.5 + tw + 0.2, -th - 0.05, -0.5 + tw, -th]);
  const apex = [-0.5 + tw * 0.55 + 0.08, -th - 0.55];
  const roofF = t([-0.54, -th + 0.02, -0.5 + tw + 0.03, -th + 0.02, ...apex]);
  const roofS = t([-0.5 + tw + 0.03, -th + 0.02, -0.5 + tw + 0.24, -th - 0.04, ...apex]);
  const bell = t([-0.5 + tw * 0.32, -th + 0.28, -0.5 + tw * 0.32, -th + 0.12, -0.5 + tw * 0.5, -th + 0.05, -0.5 + tw * 0.68, -th + 0.12, -0.5 + tw * 0.68, -th + 0.28]);
  const bell2 = t([-0.5 + tw * 0.32, -th + 0.62, -0.5 + tw * 0.32, -th + 0.46, -0.5 + tw * 0.5, -th + 0.39, -0.5 + tw * 0.68, -th + 0.46, -0.5 + tw * 0.68, -th + 0.62]);
  nave.lines = nave.lines.slice(0, 1);
  const tower = { fills: [{ r: R.TOWER, pts: front, shade: 0.85 }, { r: R.TOWER, pts: side, shade: 0.45 }, { r: R.ROOF, pts: roofF, shade: 0.8 }, { r: R.ROOF, pts: roofS, shade: 0.5 }], lines: [{ pts: bell, closed: true }, { pts: bell2, closed: true }] };
  return { fills: [...nave.fills, ...tower.fills], lines: [], parts: [nave, tower] };
}

// ---- sheep: fluffy body, small head, four legs
export function sheep(x, y, s, v, f = 1) {
  const w = s * 13, h = s * 8;
  const body = [];
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    for (let k = 0; k < 4; k++) { const a = a0 + (a1 - a0) * (k / 4); const bump = 1 + 0.16 * Math.sin((k / 4) * Math.PI); body.push(x + Math.cos(a) * w * 0.5 * bump, y - h * 0.75 + Math.sin(a) * h * 0.5 * bump); }
  }
  const hx = x + f * w * 0.55, hy = y - h * 0.82;
  const head = circle(hx, hy, s * 2.6, s * 1.9, 12, f > 0 ? 0.3 : -0.3);
  const legs = [];
  for (const lx of [-0.3, -0.12, 0.14, 0.3]) legs.push({ pts: [x + lx * w, y - h * 0.32, x + lx * w, y + s * 0.6] });
  const ear = { pts: [hx - f * s * 1.2, hy - s * 1.2, hx - f * s * 2.6, hy - s * 2.3] };
  return { fills: [{ r: R.SHEEP, pts: body }, { r: R.SHEEP, pts: head, shade: 0.4 }], lines: [...legs, ear] };
}
// ---- brown mountain cow with a bell
export function cow(x, y, s, v, f = 1) {
  const w = s * 18, h = s * 10;
  const t = (arr) => P(arr, x, y, w * f, h);
  const body = t([-0.5, -0.42, -0.47, -0.88, -0.38, -0.95, 0.3, -0.95, 0.42, -0.86, 0.45, -0.45, 0.36, -0.36, -0.42, -0.36]);
  const head = t([0.42, -0.95, 0.66, -1.0, 0.72, -0.76, 0.64, -0.58, 0.5, -0.6, 0.44, -0.8]);
  const legs = [[-0.4, -0.38, -0.4, 0.02], [-0.28, -0.38, -0.28, 0.02], [0.22, -0.38, 0.22, 0.02], [0.34, -0.38, 0.34, 0.02]].map((q) => ({ pts: t(q) }));
  const horn = { pts: t([0.5, -0.98, 0.47, -1.18, 0.4, -1.22]) }, horn2 = { pts: t([0.62, -1.0, 0.66, -1.2, 0.74, -1.22]) };
  const tail = { pts: t([-0.5, -0.82, -0.6, -0.55, -0.57, -0.44]) };
  const bell = circle(x + f * w * 0.5, y - h * 0.5, s * 1.3, s * 1.3, 8);
  return { fills: [{ r: R.COW, pts: body }, { r: R.COW, pts: head, shade: 0.8 }, { r: R.SUN, pts: bell }], lines: [...legs, horn, horn2, tail] };
}

// ---- cumulus cloud: union of circles on a flat-ish base
export function cloud(x, y, s, v) {
  const r = rnd(Math.floor(v * 1e6) + 7);
  const W = s * (100 + r() * 50), Hh = s * (60 + r() * 40);
  const cs = [];
  // a towering cauliflower: bumps along a dome-shaped envelope
  const n = 9 + Math.floor(r() * 4);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1); const ang = Math.PI * (1 - t);
    const ex = Math.cos(ang) * W * 0.5, ey = -Math.sin(ang) * Hh * (0.8 + r() * 0.3);
    const rad = s * (12 + r() * 9) * (0.75 + Math.sin(ang) * 0.5);
    cs.push([x + ex * 0.92, y + ey * 0.85 - rad * 0.2, rad]);
  }
  for (let i = 0; i < 4; i++) cs.push([x + (r() - 0.5) * W * 0.6, y - Hh * (0.3 + r() * 0.35), s * (18 + r() * 10)]);
  const pts = [];
  const cx = x, cy = y - Hh * 0.35;
  for (let k = 0; k < 260; k++) {
    const a = (k / 260) * Math.PI * 2; const dx = Math.cos(a), dy = Math.sin(a);
    let best = 0;
    for (const [px, py, rad] of cs) { const ox = cx - px, oy = cy - py; const b = ox * dx + oy * dy, c = ox * ox + oy * oy - rad * rad; const d = b * b - c; if (d < 0) continue; const t = -b + Math.sqrt(d); if (t > best) best = t; }
    let qx = cx + dx * best, qy = cy + dy * best;
    if (qy > y) qy = y + (qy - y) * 0.1;
    pts.push(qx, qy);
  }
  const lines = [];
  for (let i = 2; i < cs.length - 5; i += 3) { const [px, py, rad] = cs[i]; const arc = []; for (let k = 0; k <= 8; k++) { const a = Math.PI * (0.15 + 0.5 * (k / 8)); arc.push(px + Math.cos(a) * rad * 0.8, py + Math.sin(a) * rad * 0.8 + rad * 0.15); } lines.push({ pts: arc, w: 0.7 }); }
  return { fills: [{ r: R.CLOUD, pts }], lines };
}

// ---- the sun: disc with wavy rays
export function sun(x, y, s) {
  const disc = circle(x, y, s * 46, s * 46, 40);
  const rays = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.13, a1 = a - 0.11, a2 = a + 0.11;
    const r0 = s * 56, r1 = s * (i % 2 ? 84 : 96);
    rays.push({ r: R.SUN, pts: [x + Math.cos(a1) * r0, y + Math.sin(a1) * r0, x + Math.cos(a) * r1, y + Math.sin(a) * r1, x + Math.cos(a2) * r0, y + Math.sin(a2) * r0] });
  }
  const smile = []; for (let k = 0; k <= 10; k++) { const a = Math.PI * (0.2 + 0.6 * (k / 10)); smile.push(x + Math.cos(a) * s * 24, y + s * 2 + Math.sin(a) * s * 20); }
  return { fills: [{ r: R.SUN, pts: disc }, ...rays], lines: [{ pts: smile }, { pts: circle(x - s * 14, y - s * 10, s * 3, s * 4.5, 10), closed: true }, { pts: circle(x + s * 14, y - s * 10, s * 3, s * 4.5, 10), closed: true }] };
}

// ---- little doodles (ink only)
export function flower(x, y, s, v) {
  const lines = [];
  const n = 5; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + v * 6; lines.push({ pts: circle(x + Math.cos(a) * s * 2.6, y - s * 7 + Math.sin(a) * s * 2.6, s * 1.6, s * 1.6, 8, a), closed: true, w: 0.7 }); }
  lines.push({ pts: [x, y - s * 4.5, x + s * 0.5, y - s * 2, x, y], w: 0.7 });
  return { fills: [], lines };
}
export function tuft(x, y, s, v) {
  const f = v < 0.5 ? 1 : -1;
  return { fills: [], lines: [
    { pts: [x - s * 3.2 * f, y - s * 3.4, x - s * 1.6 * f, y - s * 1.2, x - s * 0.8 * f, y], w: 0.7 },
    { pts: [x + s * 0.3 * f, y - s * 5, x + s * 0.2 * f, y - s * 2, x, y], w: 0.7 },
    { pts: [x + s * 3.4 * f, y - s * 3, x + s * 1.8 * f, y - s * 1.1, x + s * 0.9 * f, y], w: 0.7 },
  ] };
}
export function stone(x, y, s, v) {
  const r = rnd(Math.floor(v * 1e6) + 3); const n = 7, pts = [];
  const w = s * (5 + r() * 3), h = s * (3.5 + r() * 2);
  for (let i = 0; i < n; i++) { const a = Math.PI + (i / (n - 1)) * Math.PI; const k = 0.8 + r() * 0.35; pts.push(x + Math.cos(a) * w * k, y + Math.sin(a) * h * k * 1.6 + h * 0.2); }
  const crack = [x - w * 0.15, y - h * 0.9, x + w * 0.05, y - h * 0.4, x - w * 0.05, y - h * 0.1];
  return { fills: [{ r: R.ROCK, pts }], lines: r() < 0.5 ? [{ pts: crack, w: 0.6 }] : [] };
}
export function bird(x, y, s) {
  return { fills: [], lines: [{ pts: [x - s * 7, y - s * 2, x - s * 3.5, y - s * 3.5, x, y, x + s * 3.5, y - s * 3.8, x + s * 7, y - s * 1.6], w: 0.9 }] };
}

export const MAKERS = { fir, broad, house, church, sheep, cow, cloud, sun, flower, bird, tuft, stone };

// expand an instance record [kind, x, y, s, v, f]
export function build(inst) { const [k, x, y, s, v, f] = inst; return MAKERS[k](x, y, s, v, f || 1); }

// ---- drawing helpers for canvas 2D (browser and node)
export function pathPts(ctx, p, closed) {
  ctx.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
  if (closed) ctx.closePath();
}
// draws an instance in ink: erase what is behind (on the ink layer), then outline
export function inkInstance(ctx, sh, lw) {
  if (sh.parts) { for (const q of sh.parts) inkInstance(ctx, q, lw); return; }
  const parts = sh.fills;
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath(); for (const f of parts) pathPts(ctx, f.pts, true); ctx.fill('nonzero');
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineWidth = lw;
  ctx.beginPath(); for (const f of parts) pathPts(ctx, f.pts, true); ctx.stroke();
  for (const l of sh.lines) { ctx.lineWidth = lw * (l.w || 1); ctx.beginPath(); pathPts(ctx, l.pts, l.closed); ctx.stroke(); }
}
