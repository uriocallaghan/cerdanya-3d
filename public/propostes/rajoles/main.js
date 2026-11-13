// Rajoles — a hand-painted majolica tile panel of the Cerdanya on a lime-washed wall.
import { quadVS, wallFS, tileVS, tileFS, labelVS, labelFS } from './shaders.js';

const COLS = 16, ROWS = 30, TEX_TILE = 128, GAP = 0.034;
const canvas = document.getElementById('c');
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (id) => document.getElementById(id);
if (!gl) { $('hint').textContent = 'Aquest navegador no té WebGL2.'; throw new Error('no webgl2'); }

// ------------------------------------------------------------------ GL helpers
function prog(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
  return { p, u, a: (name) => gl.getAttribLocation(p, name) };
}
const P_WALL = prog(quadVS, wallFS), P_TILE = prog(tileVS, tileFS), P_LAB = prog(labelVS, labelFS);

// full-screen triangle
const vaoWall = gl.createVertexArray(); gl.bindVertexArray(vaoWall);
const bTri = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bTri); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(P_WALL.a('aPos')); gl.vertexAttribPointer(P_WALL.a('aPos'), 2, gl.FLOAT, false, 0, 0);

// unit quad for instancing
const quad = new Float32Array([-.5, -.5, .5, -.5, -.5, .5, .5, .5]);
// tiles: per-instance data, laid by hand
function rnd(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const NT = COLS * ROWS;
const tileData = new Float32Array(NT * 10);
{
  const r = rnd(2026);
  for (let row = 0; row < ROWS; row++) for (let col = 0; col < COLS; col++) {
    const i = (row * COLS + col) * 10;
    // laying drifts a little along each course, plus per-tile jitter
    const course = Math.sin(row * 1.7) * 0.004 + Math.sin(col * 0.9 + row) * 0.002;
    tileData.set([col, row, (r() - 0.5) * 0.009, 0, r(), r(), r(), r(), (r() - 0.5) * 0.012 + course, (r() - 0.5) * 0.012], i);
  }
}
const vaoTile = gl.createVertexArray(); gl.bindVertexArray(vaoTile);
const bQuad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bQuad); gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
gl.enableVertexAttribArray(P_TILE.a('aCorner')); gl.vertexAttribPointer(P_TILE.a('aCorner'), 2, gl.FLOAT, false, 0, 0);
const bTiles = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bTiles); gl.bufferData(gl.ARRAY_BUFFER, tileData, gl.STATIC_DRAW);
for (const [name, size, off] of [['aTile', 4, 0], ['aSeed', 4, 4], ['aOff', 2, 8]]) {
  const loc = P_TILE.a(name); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 40, off * 4); gl.vertexAttribDivisor(loc, 1);
}
// labels
const MAXL = 200;
const labData = new Float32Array(MAXL * 9);
const vaoLab = gl.createVertexArray(); gl.bindVertexArray(vaoLab);
gl.bindBuffer(gl.ARRAY_BUFFER, bQuad);
gl.enableVertexAttribArray(P_LAB.a('aCorner')); gl.vertexAttribPointer(P_LAB.a('aCorner'), 2, gl.FLOAT, false, 0, 0);
const bLab = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bLab); gl.bufferData(gl.ARRAY_BUFFER, labData.byteLength, gl.DYNAMIC_DRAW);
for (const [name, size, off] of [['aRect', 4, 0], ['aUV', 4, 4], ['aA', 1, 8]]) {
  const loc = P_LAB.a(name); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 36, off * 4); gl.vertexAttribDivisor(loc, 1);
}
gl.bindVertexArray(null);

// ------------------------------------------------------------------ state
const view = { cx: COLS / 2, cy: ROWS / 2, s: 20 };     // s = css px per tile
const W = { w: 1, h: 1, dpr: 1 };
let fitS = 20, maxS = 400, minS = 10;
const light = { x: 0, y: 0, tx: 0, ty: 0, tilt: false, mouse: false };
let texPanel = null, texAtlas = null, places = [], labels = [], shown = [];
let dirty = true, ready = false, hi = { col: -99, row: -99, t0: -1e9, place: null };
let dprScale = 1;

function resize() {
  W.dpr = Math.min(window.devicePixelRatio || 1, 2) * dprScale;
  W.w = window.innerWidth; W.h = window.innerHeight;
  canvas.width = Math.round(W.w * W.dpr); canvas.height = Math.round(W.h * W.dpr);
  const top = 54, bot = 40;
  fitS = Math.min((W.w - 24) / COLS, (W.h - top - bot) / ROWS);
  minS = fitS * 0.75; maxS = Math.max(fitS * 6, W.w * 0.92);
  if (!resize.done) { view.s = fitS; view.cx = COLS / 2; view.cy = ROWS / 2 + (bot - top) / 2 / fitS * -1 * -1 * 0; resize.done = true; }
  clampView(); dirty = true;
}
function clampView() {
  view.s = Math.min(maxS, Math.max(minS, view.s));
  const mx = Math.max(0, (W.w / view.s - COLS) / 2), my = Math.max(0, (W.h / view.s - ROWS) / 2);
  const hx = W.w / view.s / 2, hy = W.h / view.s / 2;
  // keep the panel on screen: allow a little wall beyond its edges
  const lo = (v, half, size, m) => [half - 0.6 - m, size - half + 0.6 + m];
  const [x0, x1] = lo(0, hx, COLS, mx), [y0, y1] = lo(0, hy, ROWS, my);
  view.cx = x0 > x1 ? COLS / 2 : Math.min(x1, Math.max(x0, view.cx));
  view.cy = y0 > y1 ? ROWS / 2 : Math.min(y1, Math.max(y0, view.cy));
}
const toWorld = (sx, sy) => [view.cx + (sx - W.w / 2) / view.s, view.cy + (sy - W.h / 2) / view.s];
const toScreen = (wx, wy) => [(wx - view.cx) * view.s + W.w / 2, (wy - view.cy) * view.s + W.h / 2];

// ------------------------------------------------------------------ painted lettering atlas
const LFONT = 46;
function buildAtlas() {
  const AW = 2048, AH = 4096, half = AH / 2;
  const cv = document.createElement('canvas'); cv.width = AW; cv.height = AH;
  const g = cv.getContext('2d');
  const font = `italic 500 ${LFONT}px "Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif`;
  g.font = font; g.textBaseline = 'middle';
  let x = 8, y = 8; const rowH = 74;
  const r = rnd(9);
  for (const L of labels) {
    const text = L.n;
    const w = Math.ceil(g.measureText(text).width) + 36;
    if (x + w > AW) { x = 8; y += rowH; }
    if (y + rowH > half) { L.uv = null; continue; }
    L.box = [x, y, w, rowH];
    const cx = x + 18, cy = y + rowH / 2;
    // ink: per-letter jitter, darker pooled rim
    let px = cx;
    for (const ch of text) {
      const cw = g.measureText(ch).width; const rot = (r() - 0.5) * 0.07, dy = (r() - 0.5) * 2.2;
      g.save(); g.translate(px + cw / 2, cy + dy); g.rotate(rot);
      g.lineJoin = 'round'; g.strokeStyle = 'rgba(58,26,48,0.9)'; g.lineWidth = 1.6; g.strokeText(ch, -cw / 2, 0);
      g.fillStyle = 'rgba(96,52,80,0.88)'; g.fillText(ch, -cw / 2, 0);
      g.restore(); px += cw;
    }
    // halo: the painter left the glaze clear around the words
    g.save(); g.translate(0, half);
    g.shadowColor = 'rgba(0,0,0,1)'; g.shadowBlur = 16; g.fillStyle = '#000'; g.strokeStyle = '#000'; g.lineWidth = 10; g.lineJoin = 'round';
    g.strokeText(text, cx, cy); g.fillText(text, cx, cy);
    g.restore();
    L.uv = [x / AW, y / AH, w / AW, rowH / AH]; L.aspect = w / rowH;
    x += w + 6;
  }
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
// lettering size on screen (css px of cap-ish height): painted at a fixed size on the tiles, but never illegible
function labelPx(p) { const base = view.s * (p >= 3 ? 0.3 : p === 2 ? 0.24 : 0.2); return Math.min(p >= 3 ? 25 : p === 2 ? 20 : 17, Math.max(p >= 3 ? 13 : p === 2 ? 11 : 10.5, base)); }
function layoutLabels() {
  shown = [];
  const boxes = [];
  const minP = view.s < fitS * 1.35 ? 2 : 1;
  const order = labels.filter((L) => L.uv && L.p >= minP).sort((a, b) => b.p - a.p || a.d - b.d);
  for (const L of order) {
    const fs = labelPx(L.p); const h = fs * (74 / LFONT), w = h * L.aspect;
    const [sx, sy] = toScreen(L.x, L.y);
    const cy = sy - h * 0.55; // above the village
    if (sx + w / 2 < -40 || sx - w / 2 > W.w + 40 || cy < -40 || cy > W.h + 40) continue;
    const b = [sx - w * 0.42, cy - h * 0.32, sx + w * 0.42, cy + h * 0.32];
    if (boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) continue;
    boxes.push(b);
    shown.push({ L, sx, sy, cx: sx, cy, w, h });
    if (shown.length >= MAXL) break;
  }
  let k = 0;
  for (const S of shown) {
    const [wx, wy] = toWorld(S.cx, S.cy);
    labData.set([wx, wy, S.w / view.s, S.h / view.s, ...S.L.uv, 1], k * 9); k++;
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, bLab); gl.bufferSubData(gl.ARRAY_BUFFER, 0, labData, 0, k * 9);
}

// ------------------------------------------------------------------ loading
async function loadTexture(url) {
  const res = await fetch(url); const blob = await res.blob();
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const ext = gl.getExtension('EXT_texture_filter_anisotropic');
  if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  return t;
}
Promise.all([loadTexture('./panel.webp'), fetch('./places.json').then((r) => r.json())]).then(async ([t, pl]) => {
  texPanel = t; places = pl;
  labels = pl.filter((p) => p.v && p.k !== 'isolated_dwelling');
  try { await document.fonts?.load?.(`italic 600 ${LFONT}px "Iowan Old Style"`); } catch {}
  texAtlas = buildAtlas();
  layoutLabels(); dirty = true; ready = true;
});

// ------------------------------------------------------------------ render
const t0 = performance.now();
function lightVectors(now) {
  // idle daylight drift + mouse / tilt
  let lx = light.x, ly = light.y;
  if (!light.tilt && !light.mouse && !reduced) { const t = (now - t0) / 1000; lx = Math.sin(t * 0.07) * 0.35; ly = Math.sin(t * 0.05 + 1) * 0.18; }
  const Lt = [-0.45 + lx * 0.5, -0.55 + ly * 0.4, 0.75]; const ll = Math.hypot(...Lt);
  // window: where its reflection sits, in screen fractions from centre
  const vh = W.h / view.s, D = vh * 1.5;
  const ox = (-0.16 - lx * 0.45) * Math.min(W.w / view.s, COLS * 1.15), oy = (-0.1 - ly * 0.35) * Math.min(vh, ROWS * 1.1);
  const wd = [ox / D, oy / D, 1]; const wl = Math.hypot(...wd);
  const Wd = wd.map((v) => v / wl);
  // basis
  const up = [0, -1, 0];
  let r = [Wd[1] * up[2] - Wd[2] * up[1], Wd[2] * up[0] - Wd[0] * up[2], Wd[0] * up[1] - Wd[1] * up[0]]; const rl = Math.hypot(...r); r = r.map((v) => v / rl);
  const u = [r[1] * Wd[2] - r[2] * Wd[1], r[2] * Wd[0] - r[0] * Wd[2], r[0] * Wd[1] - r[1] * Wd[0]];
  const eye = [view.cx + lx * 0.04 * vh, view.cy + ly * 0.04 * vh, D];
  return { L: Lt.map((v) => v / ll), Wd, r, u, eye };
}
let lastFrame = 0, slowFrames = 0;
function render(now) {
  const lv = lightVectors(now);
  gl.viewport(0, 0, canvas.width, canvas.height);
  const pxTile = view.s * W.dpr;
  const cam = [view.cx, view.cy, pxTile];
  // wall
  gl.disable(gl.BLEND);
  gl.useProgram(P_WALL.p); gl.bindVertexArray(vaoWall);
  gl.uniform2f(P_WALL.u.uRes, canvas.width, canvas.height); gl.uniform3fv(P_WALL.u.uCam, cam);
  gl.uniform3fv(P_WALL.u.uLight, lv.L); gl.uniform2f(P_WALL.u.uGrid, COLS, ROWS); gl.uniform1f(P_WALL.u.uGap, GAP);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  if (!texPanel) return;
  // tiles, diffuse
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.useProgram(P_TILE.p); gl.bindVertexArray(vaoTile);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texPanel); gl.uniform1i(P_TILE.u.uPanel, 0);
  gl.uniform3fv(P_TILE.u.uCam, cam); gl.uniform2f(P_TILE.u.uRes, canvas.width, canvas.height);
  gl.uniform1f(P_TILE.u.uFace, 1 - GAP); gl.uniform2f(P_TILE.u.uGrid, COLS, ROWS); gl.uniform2f(P_TILE.u.uTex, COLS * TEX_TILE, ROWS * TEX_TILE);
  gl.uniform3fv(P_TILE.u.uLight, lv.L); gl.uniform3fv(P_TILE.u.uEye, lv.eye);
  gl.uniform3fv(P_TILE.u.uWin, lv.Wd); gl.uniform3fv(P_TILE.u.uWinR, lv.r); gl.uniform3fv(P_TILE.u.uWinU, lv.u);
  gl.uniform2f(P_TILE.u.uWinSize, 0.012, 0.03);
  gl.uniform1f(P_TILE.u.uPxPerTile, pxTile); gl.uniform1f(P_TILE.u.uTime, (now - t0) / 1000);
  const ht = Math.min(1, (now - hi.t0) / 1100);
  const hs = hi.place ? 1 : Math.max(0, 1 - (now - hi.t0) / 400) * 0;
  gl.uniform4f(P_TILE.u.uHi, hi.col, hi.row, hs, ht);
  gl.uniform1f(P_TILE.u.uPass, 0);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, NT);
  // lettering painted on the tiles: glaze reserve, then manganese ink (multiply)
  if (texAtlas && shown.length) {
    gl.useProgram(P_LAB.p); gl.bindVertexArray(vaoLab);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texAtlas); gl.uniform1i(P_LAB.u.uAtlas, 1);
    gl.uniform3fv(P_LAB.u.uCam, cam); gl.uniform2f(P_LAB.u.uRes, canvas.width, canvas.height);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.uniform1f(P_LAB.u.uPass, 0);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, shown.length);
    gl.blendFunc(gl.DST_COLOR, gl.ZERO); gl.uniform1f(P_LAB.u.uPass, 1);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, shown.length);
  }
  // glossy glaze on top
  gl.useProgram(P_TILE.p); gl.bindVertexArray(vaoTile);
  gl.blendFunc(gl.ONE, gl.ONE); gl.uniform1f(P_TILE.u.uPass, 1);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, NT);
}

// ------------------------------------------------------------------ loop (render on demand; slow idle drift)
let raf = 0, lastIdle = 0, animUntil = 0;
function frame(now) {
  raf = 0;
  stepInertia(now);
  const idleDrift = !reduced && !document.hidden && !light.tilt && !light.mouse;
  const animating = now < animUntil || inertia.active || zoomAnim;
  if (dirty || animating || (idleDrift && now - lastIdle > 150) || (light.tilt && now - lastIdle > 33)) {
    if (dirty || animating) layoutLabels();
    render(now);
    lastIdle = now; dirty = false;
    if (texPanel && texAtlas && !readyDone) { readyDone = true; requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; }); }
    if (animating) { if (now - lastFrame > 30) slowFrames++; else slowFrames = Math.max(0, slowFrames - 1); if (slowFrames > 20 && dprScale > 0.7) { dprScale -= 0.15; slowFrames = 0; resize(); } }
    lastFrame = now;
    positionCard();
  }
  schedule();
}
function schedule() { if (!raf && !document.hidden) raf = requestAnimationFrame(frame); }
let readyDone = false;
document.addEventListener('visibilitychange', () => { if (!document.hidden) { dirty = true; schedule(); } });

// ------------------------------------------------------------------ interaction
const pts = new Map();
const inertia = { vx: 0, vy: 0, active: false, last: 0 };
let zoomAnim = null, gesture = null, lastTap = { t: 0, x: 0, y: 0 }, moved = 0, downT = 0;
function hideHint() { $('hint').classList.add('gone'); }
function zoomAt(sx, sy, ns) {
  const [wx, wy] = toWorld(sx, sy);
  view.s = Math.min(maxS, Math.max(minS, ns));
  view.cx = wx - (sx - W.w / 2) / view.s; view.cy = wy - (sy - W.h / 2) / view.s;
  clampView(); dirty = true;
}
function animateZoom(sx, sy, target, ms = 420) {
  const s0 = view.s, [wx, wy] = toWorld(sx, sy), start = performance.now();
  const c0 = [view.cx, view.cy];
  zoomAnim = (now) => {
    const k = Math.min(1, (now - start) / (reduced ? 1 : ms)); const e = 1 - Math.pow(1 - k, 3);
    const s = s0 * Math.pow(target / s0, e);
    view.s = s; view.cx = wx - (sx - W.w / 2) / s; view.cy = wy - (sy - W.h / 2) / s;
    clampView(); dirty = true; if (k >= 1) zoomAnim = null;
  };
}
function stepInertia(now) {
  if (zoomAnim) zoomAnim(now);
  if (!inertia.active) return;
  const dt = Math.min(48, now - inertia.last) || 16; inertia.last = now;
  view.cx -= inertia.vx * dt / view.s; view.cy -= inertia.vy * dt / view.s;
  const f = Math.pow(0.9945, dt); inertia.vx *= f; inertia.vy *= f;
  clampView(); dirty = true;
  if (Math.hypot(inertia.vx, inertia.vy) < 0.01) inertia.active = false;
}
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp });
  inertia.active = false; zoomAnim = null; hideHint();
  if (pts.size === 1) { moved = 0; downT = e.timeStamp; inertia.vx = inertia.vy = 0; }
  gesture = null; canvas.classList.add('drag');
  schedule();
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse' && !light.tilt) {
    light.mouse = true; light.x = (e.clientX / W.w - 0.5) * 2; light.y = (e.clientY / W.h - 0.5) * 2; dirty = true; schedule();
  }
  const p = pts.get(e.pointerId); if (!p) return;
  const prev = { x: p.x, y: p.y }; p.x = e.clientX; p.y = e.clientY;
  if (pts.size === 1) {
    const dx = p.x - prev.x, dy = p.y - prev.y; moved += Math.hypot(dx, dy);
    view.cx -= dx / view.s; view.cy -= dy / view.s; clampView();
    const dt = Math.max(1, e.timeStamp - p.t); p.t = e.timeStamp;
    inertia.vx = inertia.vx * 0.6 + (dx / dt) * 0.4; inertia.vy = inertia.vy * 0.6 + (dy / dt) * 0.4;
  } else if (pts.size === 2) {
    const [a, b] = [...pts.values()];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, d = Math.hypot(a.x - b.x, a.y - b.y);
    if (!gesture) gesture = { d, mx, my, s: view.s, w: toWorld(mx, my) };
    view.s = Math.min(maxS * 1.05, Math.max(minS * 0.95, gesture.s * d / gesture.d));
    view.cx = gesture.w[0] - (mx - W.w / 2) / view.s; view.cy = gesture.w[1] - (my - W.h / 2) / view.s;
    clampView(); moved += 10;
  }
  dirty = true; schedule();
});
function endPointer(e) {
  const p = pts.get(e.pointerId); if (!p) return;
  pts.delete(e.pointerId);
  if (pts.size === 1) { gesture = null; const q = [...pts.values()][0]; q.t = e.timeStamp; inertia.vx = inertia.vy = 0; return; }
  if (pts.size) return;
  canvas.classList.remove('drag');
  if (moved < 8 && e.timeStamp - downT < 450) {
    const now = e.timeStamp;
    if (now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
      clearTimeout(tapTimer);
      const target = view.s > fitS * 3.2 ? fitS : view.s * 2.6;
      animateZoom(e.clientX, e.clientY, target); lastTap.t = 0;
    } else {
      lastTap = { t: now, x: e.clientX, y: e.clientY };
      const x = e.clientX, y = e.clientY; tapTimer = setTimeout(() => tap(x, y), 260);
    }
  } else if (Math.hypot(inertia.vx, inertia.vy) > 0.05 && e.timeStamp - (p.t || 0) < 80) {
    inertia.active = true; inertia.last = performance.now();
  }
  schedule();
}
let tapTimer = 0;
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { light.mouse = false; dirty = true; schedule(); } });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault(); hideHint(); zoomAnim = null;
  const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016));
  zoomAt(e.clientX, e.clientY, view.s * k); schedule();
}, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());
window.addEventListener('resize', () => { resize(); schedule(); });
window.addEventListener('keydown', (e) => {
  if (e.key === '+' || e.key === '=') animateZoom(W.w / 2, W.h / 2, view.s * 1.6);
  else if (e.key === '-') animateZoom(W.w / 2, W.h / 2, view.s / 1.6);
  else if (e.key === 'Escape') closeCard();
  else return;
  schedule();
});

// ------------------------------------------------------------------ villages: tap → the tile catches the light + a little painted plaque
function tap(x, y) {
  let best = null, bd = 1e9;
  for (const S of shown) { const d = Math.hypot((x - S.cx) / (S.w * 0.5 + 6), (y - S.cy) / (S.h * 0.6 + 6)); if (d < 1 && d < bd) { bd = d; best = S.L; } }
  if (!best) {
    for (const L of labels) { const [sx, sy] = toScreen(L.x, L.y); const d = Math.hypot(x - sx, y - sy); if (d < 26 && d < bd) { bd = d; best = L; } }
  }
  if (!best) { closeCard(); return; }
  hi = { col: Math.floor(best.x), row: Math.floor(best.y), t0: performance.now(), place: best };
  animUntil = performance.now() + 1300;
  $('card-name').textContent = best.n;
  const alt = best.a ? `${Math.round(best.a).toLocaleString('ca')} m` : '';
  $('card-alt').textContent = [alt, best.m && best.m !== best.n ? best.m : ''].filter(Boolean).join(' · ');
  $('card-desc').textContent = best.t || '';
  $('card').hidden = false;
  positionCard(); dirty = true; schedule();
}
function closeCard() { if (!hi.place) return; hi = { col: -99, row: -99, t0: -1e9, place: null }; $('card').hidden = true; dirty = true; schedule(); }
function positionCard() {
  if (!hi.place) return;
  const card = $('card'); const [sx, sy] = toScreen(hi.place.x, hi.place.y);
  const cw = 188, ch = card.offsetHeight || 100;
  let left = Math.min(W.w - cw - 10, Math.max(10, sx - cw / 2)), top = sy - ch - Math.max(30, view.s * 0.6);
  if (top < 60) top = sy + 30;
  card.style.transform = `translate(${left}px, ${top}px)`;
  card.style.left = '0'; card.style.top = '0';
}

// ------------------------------------------------------------------ device tilt moves the light (after a permission tap)
const tiltBtn = $('tilt');
const hasTouch = matchMedia('(pointer: coarse)').matches;
if (typeof DeviceOrientationEvent !== 'undefined' && hasTouch) tiltBtn.hidden = false;
let base = null;
function onOrient(e) {
  if (e.beta == null) return;
  if (!base) base = { b: e.beta, g: e.gamma };
  light.x = Math.max(-1, Math.min(1, (e.gamma - base.g) / 25));
  light.y = Math.max(-1, Math.min(1, (e.beta - base.b) / 25));
  dirty = true; schedule();
}
tiltBtn.addEventListener('click', async () => {
  if (light.tilt) { light.tilt = false; tiltBtn.classList.remove('on'); window.removeEventListener('deviceorientation', onOrient); dirty = true; schedule(); return; }
  try { if (typeof DeviceOrientationEvent.requestPermission === 'function') { const r = await DeviceOrientationEvent.requestPermission(); if (r !== 'granted') return; } } catch { return; }
  base = null; light.tilt = true; tiltBtn.classList.add('on'); window.addEventListener('deviceorientation', onOrient);
});

if (!matchMedia('(pointer: coarse)').matches) $('hint').textContent = 'Roda o fes doble clic per apropar-te a les rajoles';
resize(); schedule();
