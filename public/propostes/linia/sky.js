// The sky band: flat azure, scalloped cumulus with one flat lilac shadow shape,
// a sun, far ranges, birds and a hot-air balloon; plus the foreground knoll that
// closes the bottom of the spread. All procedural, all flat.
import { INK, rng, fir, cow } from './glyphs.js';

export const SKY_TOP = -640; // world Y of the top of the drawing
const AZURE = '#4a98e6', AZURE_MID = '#6db2ee', AZURE_LOW = '#a6d4f6';

// a cumulus = a few domes, each rimmed with small puffs so the outline is scalloped
function makeCloud(r, w, h) {
  const circles = [], arcs = [];
  const dome = (cx, base, dw, dh, front) => {
    const pr = Math.max(7, Math.min(dw, dh * 2) * (0.085 + r() * 0.03));
    // solid core
    const rows = Math.max(1, Math.round(dh / (pr * 1.6)));
    for (let j = 0; j < rows; j++) { const t = (j + 0.5) / rows, y = base - dh * t * 0.82, half = (dw / 2) * Math.sqrt(Math.max(0.05, 1 - t * t)) - pr * 0.6, n = Math.max(1, Math.round((half * 2) / (pr * 1.5))); for (let i = 0; i <= n; i++) circles.push([cx - half + (2 * half * i) / n, y, pr * 1.25]); }
    // rim puffs
    const n = Math.max(5, Math.round((Math.PI * (dw / 2 + dh) * 0.5) / (pr * 1.25)));
    for (let i = 0; i <= n; i++) { const a = Math.PI * (i / n), rr = pr * (0.75 + r() * 0.6), x = cx - (dw / 2 - pr * 0.6) * Math.cos(a), y = base - Math.max(rr * 0.2, (dh - pr * 0.5) * Math.pow(Math.sin(a), 0.85)); circles.push([x, Math.min(y, base - rr * 0.15), rr]); if (front && i > 0 && i < n && i % 2 === 1) arcs.push([x, Math.min(y, base - rr * 0.15), rr]); }
  };
  dome(0, 0, w, h * 0.62, false);
  const k = 1 + (h > 150 ? 2 : h > 80 ? 1 : 0);
  for (let i = 0; i < k; i++) { const dw = w * (0.5 - i * 0.1) * (0.85 + r() * 0.3), ox = (r() - 0.5) * w * 0.34; dome(ox, -h * (0.3 + 0.2 * i), dw, h * (0.56 - i * 0.07), false); }
  // lower front lobes whose tops read as inner scallop lines
  dome(-w * (0.22 + r() * 0.1), 0, w * 0.42, h * 0.3, true); dome(w * (0.2 + r() * 0.12), 0, w * 0.46, h * 0.36, true);
  const path = new Path2D(), inner = new Path2D(); let x0 = 1e9, x1 = -1e9, top = 0;
  for (const [x, y, rad] of circles) { path.moveTo(x + rad, y); path.arc(x, y, rad, 0, Math.PI * 2); top = Math.min(top, y - rad); x0 = Math.min(x0, x - rad); x1 = Math.max(x1, x + rad); }
  for (const [x, y, rad] of arcs) { inner.moveTo(x + rad * Math.cos(Math.PI * 1.12), y + rad * Math.sin(Math.PI * 1.12)); inner.arc(x, y, rad, Math.PI * 1.12, Math.PI * 1.88); }
  let b0 = 1e9, b1 = -1e9; for (const [x, y, rad] of circles) if (-y < rad) { const d = Math.sqrt(rad * rad - y * y); b0 = Math.min(b0, x - d); b1 = Math.max(b1, x + d); }
  return { path, inner, x0, x1, top, b0, b1 };
}

// a hand-drawn far range: peaks and saddles, each peak with a flat shadow facet on its right
function ridge(r, W, base, amp, step) {
  const pk = []; let x = -60 - r() * 60;
  while (x < W + 120) { pk.push([x, base - amp * (0.3 + 0.7 * Math.pow(r(), 0.8))]); x += step * (0.45 + r() * 1.25); }
  const fill = new Path2D(), line = new Path2D(), snow = new Path2D(), shade = new Path2D(), floor = base + 140, pts = [];
  for (let i = 0; i < pk.length; i++) {
    const p = pk[i]; pts.push(p);
    if (i < pk.length - 1) { const q = pk[i + 1], t = 0.35 + r() * 0.3, sy = Math.min(base + 6, Math.max(p[1], q[1]) + amp * (0.22 + r() * 0.3)), sx = p[0] + (q[0] - p[0]) * t;
      if (r() < 0.5) pts.push([p[0] + (sx - p[0]) * 0.55, p[1] + (sy - p[1]) * 0.42]); // shoulder
      pts.push([sx, sy]); }
  }
  fill.moveTo(pts[0][0], floor); for (const p of pts) fill.lineTo(p[0], p[1]); fill.lineTo(pts[pts.length - 1][0], floor); fill.closePath();
  line.moveTo(pts[0][0], pts[0][1]); for (const p of pts) line.lineTo(p[0], p[1]);
  for (let i = 1; i < pts.length - 1; i++) { const p = pts[i]; if (!pk.includes(p)) continue;
    // right-hand face in shadow, down a crooked crease from the summit
    let j = i + 1; while (j < pts.length - 1 && pk.includes(pts[j]) === false && pts[j + 1][1] > pts[j][1]) j++; const b = pts[j], hgt = floor - p[1];
    shade.moveTo(p[0], p[1]); for (let k = i + 1; k <= j; k++) shade.lineTo(pts[k][0], pts[k][1]); shade.lineTo(b[0], floor); shade.lineTo(p[0] + 9, floor); shade.lineTo(p[0] - 3, p[1] + hgt * 0.55); shade.lineTo(p[0] + 5, p[1] + hgt * 0.26); shade.closePath();
    if (base - p[1] > amp * 0.66) { const a = pts[i - 1], q = pts[i + 1], k = 0.3; const lx = p[0] + (a[0] - p[0]) * k, ly = p[1] + (a[1] - p[1]) * k, rx = p[0] + (q[0] - p[0]) * k, ry = p[1] + (q[1] - p[1]) * k, d = Math.max(ly, ry) - p[1];
      snow.moveTo(p[0], p[1]); snow.lineTo(rx, ry); snow.lineTo(p[0] + (rx - p[0]) * 0.45, ry - d * 0.3); snow.lineTo(p[0] + 1, ly + d * 0.25); snow.lineTo(p[0] - (p[0] - lx) * 0.5, ly - d * 0.25); snow.lineTo(lx, ly); snow.closePath(); } }
  return { fill, line, snow, shade };
}

export function buildSky(W, H, bot) {
  const r = rng(20261113);
  const clouds = [];
  // towering cumulus rising from behind the ranges, fair-weather ones drifting above
  const spec = [[0.06, 120, 300, 210], [0.25, 110, 210, 120], [0.455, 124, 340, 270], [0.69, 112, 250, 150], [0.9, 122, 330, 230],
    [0.16, -190, 170, 70], [0.36, -300, 150, 64], [0.6, -215, 200, 84], [0.8, -330, 170, 70], [0.03, -400, 150, 60], [0.5, -470, 140, 54], [0.27, -520, 170, 66], [0.96, -150, 150, 60], [0.72, -545, 150, 56]];
  for (const [fx, y, w, h] of spec) { const c = makeCloud(r, w, h); c.x = fx * W; c.y = y; c.d = Math.max(4.5, h * 0.085); clouds.push(c); }
  const far = ridge(r, W, 128, 96, 150), near = ridge(r, W, 158, 62, 120);
  const birds = []; for (const [fx, y] of [[0.36, -110], [0.372, -128], [0.386, -104], [0.655, -22], [0.668, -40], [0.12, -30], [0.86, -240], [0.873, -226], [0.55, -360], [0.25, 20], [0.262, 6]]) birds.push([fx * W, y, 5 + r() * 3]);
  // ---- foreground knoll along the bottom edge ----
  const fg = { hill: new Path2D(), band: new Path2D(), firs: [], cows: [], flowers: [new Path2D(), new Path2D(), new Path2D()], ticks: new Path2D() };
  const lim = (x) => { let m = 0; const i = Math.floor(x / 16); for (let k = Math.max(0, i - 3); k <= Math.min(bot.length - 1, i + 3); k++) m = Math.max(m, bot[k]); return m + 26; };
  const top = (x) => Math.max(lim(x), H - 74 - 24 * Math.sin(x / 190 + 1.1) - 13 * Math.sin(x / 67 + 0.4) - 5 * Math.sin(x / 23));
  fg.top = top;
  fg.hill.moveTo(-30, H + 30); for (let x = -30; x <= W + 30; x += 6) fg.hill.lineTo(x, top(x)); fg.hill.lineTo(W + 30, H + 30); fg.hill.closePath();
  fg.line = new Path2D(); fg.line.moveTo(-30, top(-30)); for (let x = -24; x <= W + 30; x += 6) fg.line.lineTo(x, top(x));
  const t2 = (x) => H - 20 - 12 * Math.sin(x / 120 + 2.2) - 6 * Math.sin(x / 41);
  fg.band.moveTo(-30, H + 30); for (let x = -30; x <= W + 30; x += 6) fg.band.lineTo(x, Math.max(top(x) + 14, t2(x))); fg.band.lineTo(W + 30, H + 30); fg.band.closePath();
  for (let gx = 40 + r() * 60; gx < W; gx += 150 + r() * 210) { const n = 2 + Math.floor(r() * 3); for (let i = 0; i < n; i++) { const x = gx + (i - n / 2) * (26 + r() * 16), hh = 62 + r() * 62; fg.firs.push({ x, y: top(x) + 10 + r() * 34, h: hh, v: Math.floor(r() * 3) }); } }
  fg.firs.sort((a, b) => a.y - b.y);
  for (const f of fg.firs) { f.body = new Path2D(); f.lite = new Path2D(); fir(f.body, f.lite, f.x, f.y, f.h, f.v); }
  for (let i = 0; i < 9; i++) { const x = 90 + r() * (W - 180), y = top(x) + 22 + r() * 22; if (fg.firs.some((f) => Math.abs(f.x - x) < 36)) continue; const c = { a: new Path2D(), b: new Path2D(), brown: r() < 0.4 }; cow(c.a, c.b, x, y, 21, r() < 0.5 ? -1 : 1); fg.cows.push(c); }
  for (let i = 0; i < 520; i++) { const x = r() * W, y = top(x) + 6 + r() * 60, k = Math.floor(r() * 4); if (y > H + 4) continue;
    if (k === 3) { fg.ticks.moveTo(x - 3, y - 4); fg.ticks.lineTo(x - 1, y); fg.ticks.lineTo(x, y - 5.5); fg.ticks.moveTo(x + 1.5, y); fg.ticks.lineTo(x + 3.5, y - 3.5); }
    else for (const [dx, dy] of [[0, 0], [4.5, -2], [-3.5, -3]]) { fg.flowers[k].moveTo(x + dx + 1.5, y + dy); fg.flowers[k].arc(x + dx, y + dy, 1.5, 0, Math.PI * 2); } }
  return { clouds, far, near, birds, fg, sun: [W * 0.433, -232, 40], balloon: [W * 0.56, -6, 27] };
}

function drawCloud(ctx, c, lw) {
  ctx.save(); ctx.translate(c.x, c.y);
  ctx.beginPath(); ctx.rect(c.x0 - 20, c.top - 20, c.x1 - c.x0 + 40, -c.top + 20); ctx.clip(); // flat base
  ctx.lineWidth = lw * 2; ctx.strokeStyle = INK; ctx.lineJoin = 'round'; ctx.stroke(c.path);
  ctx.fillStyle = '#c6c3f0'; ctx.fill(c.path); // one flat lilac shadow shape…
  ctx.clip(c.path); ctx.save(); ctx.translate(-c.d * 0.6, -c.d); ctx.fillStyle = '#ffffff'; ctx.fill(c.path); ctx.restore(); // …left by the white, slid towards the sun
  ctx.lineWidth = lw * 0.8; ctx.lineCap = 'round'; ctx.stroke(c.inner);
  ctx.restore();
  ctx.beginPath(); ctx.moveTo(c.x + c.b0, c.y); ctx.lineTo(c.x + c.b1, c.y); ctx.lineWidth = lw; ctx.strokeStyle = INK; ctx.lineCap = 'round'; ctx.stroke();
}

function drawBalloon(ctx, x, y, s, lw) {
  ctx.save(); ctx.translate(x, y); ctx.lineJoin = 'round'; ctx.lineWidth = lw; ctx.strokeStyle = INK;
  const env = new Path2D(); env.moveTo(0, -s * 1.25); env.bezierCurveTo(s * 0.95, -s * 1.25, s * 1.0, -s * 0.2, s * 0.26, s * 0.42); env.lineTo(-s * 0.26, s * 0.42); env.bezierCurveTo(-s * 1.0, -s * 0.2, -s * 0.95, -s * 1.25, 0, -s * 1.25); env.closePath();
  ctx.fillStyle = '#e8503a'; ctx.fill(env);
  ctx.save(); ctx.clip(env); // gores
  ctx.fillStyle = '#ffe9a8'; for (const [a, b] of [[-0.62, -0.3], [0.3, 0.62]]) { ctx.beginPath(); ctx.moveTo(a * s * 0.2, -s * 1.3); ctx.bezierCurveTo(a * s * 1.5, -s * 0.9, a * s * 1.3, -s * 0.1, a * s * 0.42, s * 0.45); ctx.lineTo(b * s * 0.42, s * 0.45); ctx.bezierCurveTo(b * s * 1.3, -s * 0.1, b * s * 1.5, -s * 0.9, b * s * 0.2, -s * 1.3); ctx.closePath(); ctx.fill(); }
  ctx.fillStyle = 'rgba(70,72,160,0.22)'; ctx.beginPath(); ctx.moveTo(s * 0.2, -s * 1.3); ctx.bezierCurveTo(s * 0.9, -s * 0.5, s * 0.5, s * 0.1, s * 0.1, s * 0.45); ctx.lineTo(s, s * 0.45); ctx.lineTo(s, -s * 1.3); ctx.closePath(); ctx.fill();
  ctx.restore(); ctx.stroke(env);
  ctx.beginPath(); ctx.moveTo(-s * 0.24, s * 0.42); ctx.lineTo(-s * 0.14, s * 0.74); ctx.moveTo(s * 0.24, s * 0.42); ctx.lineTo(s * 0.14, s * 0.74); ctx.lineWidth = lw * 0.6; ctx.stroke();
  ctx.lineWidth = lw; ctx.fillStyle = '#c98a4a'; ctx.beginPath(); ctx.rect(-s * 0.17, s * 0.72, s * 0.34, s * 0.24); ctx.fill(); ctx.stroke();
  ctx.restore();
}

export function drawSky(ctx, sky, W, lw, vis) {
  ctx.fillStyle = AZURE; ctx.fillRect(-50, SKY_TOP - 50, W + 100, -SKY_TOP + 400);
  ctx.fillStyle = AZURE_MID; ctx.fillRect(-50, -250, W + 100, 600);
  ctx.fillStyle = AZURE_LOW; ctx.fillRect(-50, -30, W + 100, 400);
  if (vis.y0 > 330) return;
  // sun
  const [sx, sy, sr] = sky.sun;
  ctx.lineCap = 'round'; ctx.strokeStyle = INK; ctx.lineWidth = lw;
  ctx.beginPath(); for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, r0 = sr * 1.28, r1 = sr * (i % 2 ? 1.5 : 1.72); ctx.moveTo(sx + Math.cos(a) * r0, sy + Math.sin(a) * r0); ctx.lineTo(sx + Math.cos(a) * r1, sy + Math.sin(a) * r1); } ctx.stroke();
  ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fillStyle = '#ffd94f'; ctx.fill(); ctx.stroke();
  ctx.save(); ctx.clip(); ctx.beginPath(); ctx.arc(sx - sr * 0.22, sy - sr * 0.22, sr * 0.82, 0, Math.PI * 2); ctx.fillStyle = '#fff0a0'; ctx.fill(); ctx.restore();
  for (const c of sky.clouds) if (c.x + c.x1 > vis.x0 - 30 && c.x + c.x0 < vis.x1 + 30 && c.y + c.top < vis.y1 + 30 && c.y > vis.y0 - 30) drawCloud(ctx, c, lw * 1.1);
  // far ranges: paler and bluer with distance, drawn in a thin blue line
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#b9d7f4'; ctx.fill(sky.far.fill); ctx.fillStyle = '#9fc4ec'; ctx.fill(sky.far.shade); ctx.fillStyle = '#ffffff'; ctx.fill(sky.far.snow); ctx.strokeStyle = '#5279b4'; ctx.lineWidth = lw * 0.7; ctx.stroke(sky.far.line);
  ctx.fillStyle = '#cfe6e4'; ctx.fill(sky.near.fill); ctx.fillStyle = '#b3d3dc'; ctx.fill(sky.near.shade); ctx.fillStyle = '#ffffff'; ctx.fill(sky.near.snow); ctx.strokeStyle = '#47699c'; ctx.lineWidth = lw * 0.8; ctx.stroke(sky.near.line);
}

// the things that move: a hot-air balloon drifting over the valley and a few birds.
// Drawn on the overlay at ~12 fps (on twos, as in cel animation), only while in view.
export function flyers(sky, W, t, out) {
  out.bx = ((sky.balloon[0] + t * 1.6) % (W + 200)) - 100; out.by = sky.balloon[1] + Math.sin(t / 2.7) * 7; out.bs = sky.balloon[2];
  const n = sky.birds.length; if (out.birds.length !== n) out.birds = sky.birds.map(() => [0, 0, 0, 0]);
  for (let i = 0; i < n; i++) { const b = sky.birds[i], o = out.birds[i]; o[0] = ((b[0] + t * (5 + (i % 3))) % (W + 120)) - 60; o[1] = b[1] + Math.sin(t / 3 + i) * 6; o[2] = b[2]; o[3] = Math.sin(t * 5.5 + i * 1.7); }
  return out;
}
export function drawFlyers(ctx, f, lw) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = INK; ctx.lineWidth = lw * 0.9; ctx.beginPath();
  for (const [x, y, s, flap] of f.birds) { const d = s * (0.1 + 0.4 * flap); ctx.moveTo(x - s, y - d); ctx.quadraticCurveTo(x - s * 0.45, y - d - s * 0.45, x, y); ctx.quadraticCurveTo(x + s * 0.45, y - d - s * 0.45, x + s, y - d); }
  ctx.stroke();
  drawBalloon(ctx, f.bx, f.by, f.bs, lw);
}

// the near knoll: saturated, heaviest line of the whole drawing
export function drawForeground(ctx, sky, H, lw, vis) {
  if (vis.y1 < H - 150) return;
  const fg = sky.fg; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.fillStyle = '#9ad45c'; ctx.fill(fg.hill); ctx.fillStyle = '#7cc254'; ctx.fill(fg.band);
  ctx.strokeStyle = INK; ctx.lineWidth = lw * 1.5; ctx.stroke(fg.line);
  ctx.lineWidth = lw * 0.6; ctx.stroke(fg.ticks);
  ctx.fillStyle = '#ffffff'; ctx.fill(fg.flowers[0]); ctx.fillStyle = '#ffd94f'; ctx.fill(fg.flowers[1]); ctx.fillStyle = '#f08aa0'; ctx.fill(fg.flowers[2]);
  ctx.lineWidth = lw * 1.05;
  for (const c of fg.cows) { ctx.fillStyle = c.brown ? '#c98a4e' : '#fffaf0'; ctx.fill(c.a); ctx.fillStyle = c.brown ? '#fffaf0' : '#6b4a36'; ctx.fill(c.b); ctx.stroke(c.a); }
  ctx.lineWidth = lw * 1.3;
  for (const f of fg.firs) { if (f.x + f.h < vis.x0 || f.x - f.h > vis.x1) continue; ctx.fillStyle = '#2a6349'; ctx.fill(f.body); ctx.fillStyle = '#4f9a5f'; ctx.fill(f.lite); ctx.stroke(f.body); }
}
