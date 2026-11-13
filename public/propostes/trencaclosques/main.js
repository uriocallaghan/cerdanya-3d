// «Trencaclosques» — a cardboard jigsaw of a painted bird's-eye Cerdanya on a cosy table.
// WebGL2: one instanced draw for all piece shadows and one for all pieces (+ a tiny second batch for the
// lifted ones), SDF-based bevels / cardboard sides / soft shadows; render on demand.
import { makePuzzle, buildAtlas, mulberry } from './puzzle.js';
import * as SH from './shaders.js';

const PW = 2048, PH = 1536; // picture / board size in world units
const DIFF = { 24: [6, 4], 54: [9, 6], 96: [12, 8] };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s) => document.querySelector(s);
const canvas = $('#gl');
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: true, powerPreference: 'high-performance' });
if (!gl) { document.body.classList.add('nogl'); throw new Error('WebGL2 not available'); }

// ---------------------------------------------------------------- GL helpers
function shader(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => i + 1 + ': ' + l).join('\n')); return s; }
function program(vs, fs) {
  const p = gl.createProgram(); gl.attachShader(p, shader(gl.VERTEX_SHADER, vs)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace('[0]', '')] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}
function texture(src, opts = {}) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !!opts.premul);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, opts.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const ext = gl.getExtension('EXT_texture_filter_anisotropic'); if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  return t;
}
const progTable = program(SH.TABLE_VS, SH.TABLE_FS);
const progPiece = program(SH.PIECE_VS, SH.PIECE_FS);
const progRect = program(SH.RECT_VS, SH.RECT_FS);
const progProp = program(SH.PROP_VS, SH.PROP_FS);

const quadBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
const triBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, triBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
function vaoFor(prog, buf, name) { const v = gl.createVertexArray(); gl.bindVertexArray(v); const loc = gl.getAttribLocation(prog.p, name); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0); return v; }
const vaoTable = vaoFor(progTable, triBuf, 'aPos');
const vaoRect = vaoFor(progRect, quadBuf, 'aQ');
const vaoProp = vaoFor(progProp, quadBuf, 'aQ');
// pieces: quad + per-instance attributes
const instBuf = gl.createBuffer();
const STRIDE = 12;
let instData = new Float32Array(128 * STRIDE);
const vaoPiece = gl.createVertexArray();
gl.bindVertexArray(vaoPiece);
{ const l = gl.getAttribLocation(progPiece.p, 'aQ'); gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
  ['aA', 'aB', 'aC'].forEach((n, k) => { const loc = gl.getAttribLocation(progPiece.p, n); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, STRIDE * 4, k * 16); gl.vertexAttribDivisor(loc, 1); }); }
gl.bindVertexArray(null);

// ---------------------------------------------------------------- state
const S = {
  diff: 54, pz: null, atlas: null, sdfTex: null, pieces: [], groups: new Map(), nextGroup: 1, zTop: 1,
  cam: { x: PW / 2, y: PH / 2, z: 0.2 }, fitZ: 0.2, dpr: 1, vw: 1, vh: 1,
  done: 0, alive: 0, animT: 0, cloudShift: 0, completed: false,
  rotMode: false, props: null, lid: { look: 0 }, tex: {}, life: null, places: null,
};
let dirty = true; const requestRender = () => { dirty = true; };

// ---------------------------------------------------------------- tweens
const tweens = new Set();
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
function tween(dur, fn, done, delay = 0) {
  const tw = { t0: performance.now() + delay, dur: reduced ? Math.min(dur, 180) : dur, fn, done };
  tweens.add(tw); requestRender(); return tw;
}
function runTweens(now) {
  for (const tw of [...tweens]) {
    if (now < tw.t0) continue;
    const k = Math.min(1, (now - tw.t0) / tw.dur);
    tw.fn(k);
    if (k >= 1) { tweens.delete(tw); tw.done && tw.done(); }
  }
}

// ---------------------------------------------------------------- audio (synthesised, after first tap)
let AC = null, noiseBuf = null;
function audio() {
  if (AC) return AC;
  try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; }
  noiseBuf = AC.createBuffer(1, AC.sampleRate * 0.3, AC.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return AC;
}
function snapSound(strength = 1) {
  const ac = AC; if (!ac) return; const t = ac.currentTime;
  // the crisp "click" of cardboard locking in: a short band-passed noise tick + a woody low knock
  const n = ac.createBufferSource(); n.buffer = noiseBuf;
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600 + Math.random() * 500; bp.Q.value = 1.4;
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5 * strength, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
  n.connect(bp).connect(g).connect(ac.destination); n.start(t); n.stop(t + 0.06);
  const o = ac.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(240, t); o.frequency.exponentialRampToValueAtTime(110, t + 0.07);
  const g2 = ac.createGain(); g2.gain.setValueAtTime(0.0001, t); g2.gain.exponentialRampToValueAtTime(0.35 * strength, t + 0.004); g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
  o.connect(g2).connect(ac.destination); o.start(t); o.stop(t + 0.12);
}
function liftSound() {
  const ac = AC; if (!ac) return; const t = ac.currentTime;
  const n = ac.createBufferSource(); n.buffer = noiseBuf;
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.08, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
  n.connect(lp).connect(g).connect(ac.destination); n.start(t); n.stop(t + 0.12);
}
function chime() {
  const ac = AC; if (!ac) return; const t0 = ac.currentTime + 0.05;
  [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
    const t = t0 + i * 0.11;
    const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
    const o2 = ac.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2.01;
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    const g2 = ac.createGain(); g2.gain.value = 0.25;
    o.connect(g); o2.connect(g2).connect(g); g.connect(ac.destination); o.start(t); o2.start(t); o.stop(t + 1.7); o2.stop(t + 1.7);
  });
}

// ---------------------------------------------------------------- loading
async function loadImage(url, premul) { const r = await fetch(url); const b = await r.blob(); return createImageBitmap(b, { premultiplyAlpha: premul ? 'premultiply' : 'none', colorSpaceConversion: 'none' }); }
async function boot() {
  const [pic, clouds, aux, life, places] = await Promise.all([
    loadImage('picture.webp'), loadImage('clouds.webp', true), loadImage('aux.webp'),
    fetch('life.json').then((r) => r.json()), fetch('/data/places.geojson').then((r) => r.json()).catch(() => null),
  ]);
  S.tex.pic = texture(pic); S.tex.clouds = texture(clouds, { premul: true, repeat: true }); S.tex.aux = texture(aux);
  S.life = life; S.places = places;
  S.tex.props = texture(paintProps(), { premul: true });
  resize();
  layoutProps();
  fitCamera();
  newGame(S.diff, 'start');
  buildLabels();
  frame(performance.now());
  // first complete frame drawn → ready
  requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; });
}

// ---------------------------------------------------------------- props painted with Canvas 2D (mug, flowers)
function paintProps() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  // --- mug of tea, seen from above (cell 0..512) ---
  const cx = 236, cy = 236, R = 150;
  g.save(); g.filter = 'blur(14px)'; g.fillStyle = 'rgba(40,18,10,0.55)';
  g.beginPath(); g.arc(cx + 26, cy + 34, R + 6, 0, 7); g.fill();
  g.beginPath(); g.roundRect(cx + R - 20 + 26, cy - 34 + 34, 120, 72, 36); g.fill(); g.restore();
  // handle
  g.fillStyle = '#e9e1d2'; g.beginPath(); g.roundRect(cx + R - 30, cy - 38, 122, 76, 38); g.fill();
  g.fillStyle = '#b9ad9c'; g.beginPath(); g.roundRect(cx + R - 4, cy - 14, 70, 28, 14); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 5; g.beginPath(); g.arc(cx + R + 52, cy, 30, -2.2, -0.6); g.stroke();
  // body + rim
  let gr = g.createRadialGradient(cx - 50, cy - 60, 20, cx, cy, R);
  gr.addColorStop(0, '#fffaf0'); gr.addColorStop(0.7, '#efe6d6'); gr.addColorStop(1, '#cfc2ae');
  g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
  // painted blue band with little flowers on the rim
  g.strokeStyle = '#3d6fa8'; g.lineWidth = 9; g.beginPath(); g.arc(cx, cy, R - 10, 0, 7); g.stroke();
  for (let k = 0; k < 18; k++) { const a = (k / 18) * Math.PI * 2; const x = cx + Math.cos(a) * (R - 10), y = cy + Math.sin(a) * (R - 10);
    g.fillStyle = k % 2 ? '#fff6e6' : '#e35d4f'; g.beginPath(); g.arc(x, y, 4.2, 0, 7); g.fill(); }
  // inner wall
  gr = g.createRadialGradient(cx + 20, cy + 26, 40, cx, cy, R - 22);
  gr.addColorStop(0, '#f7efe2'); gr.addColorStop(0.85, '#e0d4c2'); gr.addColorStop(1, '#bfae98');
  g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R - 20, 0, 7); g.fill();
  // tea
  gr = g.createRadialGradient(cx - 20, cy - 25, 10, cx, cy, R - 34);
  gr.addColorStop(0, '#c9873f'); gr.addColorStop(0.6, '#a5612a'); gr.addColorStop(1, '#6e3a18');
  g.fillStyle = gr; g.beginPath(); g.arc(cx + 4, cy + 6, R - 34, 0, 7); g.fill();
  // lemon slice
  g.fillStyle = '#f6e27a'; g.beginPath(); g.arc(cx + 38, cy + 30, 36, 0, 7); g.fill();
  g.fillStyle = '#fbf1b8'; g.beginPath(); g.arc(cx + 38, cy + 30, 30, 0, 7); g.fill();
  g.strokeStyle = '#efd35a'; g.lineWidth = 2.5; for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.283; g.beginPath(); g.moveTo(cx + 38, cy + 30); g.lineTo(cx + 38 + Math.cos(a) * 28, cy + 30 + Math.sin(a) * 28); g.stroke(); }
  // lamp reflection on the tea + rim highlight
  g.fillStyle = 'rgba(255,248,225,0.75)'; g.beginPath(); g.ellipse(cx - 50, cy - 46, 30, 13, -0.6, 0, 7); g.fill();
  g.fillStyle = 'rgba(255,248,225,0.35)'; g.beginPath(); g.ellipse(cx - 24, cy - 70, 12, 6, -0.6, 0, 7); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 5; g.beginPath(); g.arc(cx, cy, R - 3, 3.5, 4.6); g.stroke();
  // --- a little posy of meadow flowers (cell 512..1024) ---
  const fx = 768, fy = 256, fr = mulberry(31);
  g.save(); g.filter = 'blur(8px)'; g.fillStyle = 'rgba(40,18,10,0.35)';
  g.beginPath(); g.ellipse(fx + 30, fy + 26, 170, 60, -0.5, 0, 7); g.fill(); g.restore();
  g.lineCap = 'round';
  for (let k = 0; k < 9; k++) { const a = -0.5 + (fr() - 0.5) * 0.9; const L = 150 + fr() * 70;
    g.strokeStyle = k % 2 ? '#4f8a3c' : '#5f9b46'; g.lineWidth = 6; g.beginPath(); g.moveTo(fx + 120, fy + 70); g.quadraticCurveTo(fx + 60, fy + 20, fx + 120 - Math.cos(a) * L, fy + 70 + Math.sin(a) * L - 70); g.stroke(); }
  g.strokeStyle = '#d9c39a'; g.lineWidth = 10; g.beginPath(); g.moveTo(fx + 96, fy + 40); g.lineTo(fx + 126, fy + 70); g.stroke();
  const flower = (x, y, r, petal, n) => { g.fillStyle = petal; for (let k = 0; k < n; k++) { const a = (k / n) * 6.283; g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.55, r * 0.3, a, 0, 7); g.fill(); } g.fillStyle = '#f2c14e'; g.beginPath(); g.arc(x, y, r * 0.3, 0, 7); g.fill(); };
  for (let k = 0; k < 9; k++) { const a = -0.5 + (k / 8 - 0.5) * 1.1; const L = 140 + fr() * 70; const x = fx + 120 - Math.cos(a) * L, y = fy + Math.sin(a) * L;
    flower(x, y, 22 + fr() * 8, ['#fffaf0', '#f4c6d4', '#c9b8ef', '#fffaf0', '#ffe28a'][k % 5], 6 + (k % 3)); }
  return c;
}

// ---------------------------------------------------------------- layout
function resize() {
  S.dpr = Math.min(2, window.devicePixelRatio || 1);
  S.vw = innerWidth; S.vh = innerHeight;
  canvas.width = Math.round(S.vw * S.dpr); canvas.height = Math.round(S.vh * S.dpr);
  requestRender();
}
const portrait = () => S.vh > S.vw * 1.1;
function uiInsets() { const top = 58, bottom = $('#bar').offsetHeight + 22; return { top, bottom }; }
function layoutProps() {
  if (portrait()) S.props = { mug: { x: PW - 120, y: -860, s: 560, rot: 0.3 }, posy: { x: 230, y: -930, s: 820, rot: -0.35 }, lid: { x: 470, y: PH + 640, w: 880, h: 660, rot: -0.09 } };
  else S.props = { mug: { x: PW + 520, y: 60, s: 600, rot: 0.2 }, posy: { x: -420, y: 20, s: 700, rot: 0.6 }, lid: { x: -600, y: PH - 200, w: 820, h: 615, rot: 0.1 } };
  Object.assign(S.lid, S.props.lid);
}
function fitCamera() {
  const { top, bottom } = uiInsets();
  const availW = S.vw - 20, availH = S.vh - top - bottom - 10;
  const z = portrait() ? Math.min(availW / PW, availH / PH) : Math.min(availW / (PW * 1.72), availH / (PH * 1.08));
  S.fitZ = z; S.cam.z = z;
  S.cam.x = PW / 2; S.cam.y = PH / 2 - ((top - bottom) / 2) / z;
  if (portrait()) S.cam.y += 40 / z * 0;
  requestRender();
}
const screenToWorld = (sx, sy) => [S.cam.x + (sx - S.vw / 2) / S.cam.z, S.cam.y + (sy - S.vh / 2) / S.cam.z];
const worldToScreen = (wx, wy) => [(wx - S.cam.x) * S.cam.z + S.vw / 2, (wy - S.cam.y) * S.cam.z + S.vh / 2];

// ---------------------------------------------------------------- game setup
function newGame(diff, mode) {
  S.diff = diff;
  const [cols, rows] = DIFF[diff];
  const seed = (Math.random() * 1e9) | 0;
  S.pz = makePuzzle(cols, rows, PW, PH, mode === 'start' && diff === 54 ? 20261113 : seed);
  S.atlas = buildAtlas(S.pz, diff === 96 ? 128 : 144);
  if (S.sdfTex) gl.deleteTexture(S.sdfTex);
  S.sdfTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, S.sdfTex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, S.atlas.AW, S.atlas.AH, 0, gl.RED, gl.UNSIGNED_BYTE, S.atlas.data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (instData.length < S.pz.pieces.length * STRIDE) instData = new Float32Array(S.pz.pieces.length * STRIDE);
  S.groups.clear(); S.nextGroup = 1;
  const board = { id: 0, pieces: [], locked: true, z: 0 };
  S.groups.set(0, board);
  S.pieces = S.pz.pieces.map((p) => ({ ...p, x: p.home[0], y: p.home[1], rot: 0, lift: 0, bounce: 0, tilt: [0, 0], sway: 0, alpha: 1, group: 0 }));
  for (const p of S.pieces) board.pieces.push(p);
  S.done = 0; S.alive = 0; S.completed = false; setLabels(false);
  if (mode === 'start') {
    const n = { 24: 6, 54: 10, 96: 13 }[diff];
    const chosen = pickSpread(n);
    const spots = freeSpots(chosen.length);
    chosen.forEach((p, i) => { detach(p); p.x = spots[i][0]; p.y = spots[i][1]; p.rot = S.rotMode ? randRot() : (Math.random() - 0.5) * 0.0; });
  } else if (mode === 'shuffle') {
    for (const p of S.pieces) detach(p);
    const order = shuffle(S.pieces.slice());
    const spots = freeSpots(order.length, true);
    order.forEach((p, i) => { const [x, y] = spots[i]; const fx = p.x, fy = p.y; p.x = fx; p.y = fy; const r0 = p.rot, r1 = S.rotMode ? randRot() : 0;
      p.lift = 1; tween(650 + Math.random() * 300, (k) => { const e = ease(k); p.x = fx + (x - fx) * e; p.y = fy + (y - fy) * e; p.rot = r0 + (r1 - r0) * e; p.lift = Math.sin(k * Math.PI) * 0.8; }, () => { p.lift = 0; }, i * 12); });
  }
  updateCounter();
  requestRender();
}
const randRot = () => (Math.floor(Math.random() * 4) * Math.PI) / 2;
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function pickSpread(n) {
  const out = []; const all = shuffle(S.pieces.slice());
  const adj = (a, b) => Math.abs(a.r - b.r) + Math.abs(a.c - b.c) <= 1;
  // avoid the title ribbon pieces so the opening view keeps the lettering whole
  const titleRow = (p) => p.r === 0 && Math.abs((p.c + 0.5) / S.pz.cols - 0.5) < 0.28;
  for (const p of all) { if (out.length >= n) break; if (titleRow(p)) continue; if (out.some((q) => adj(p, q))) continue; out.push(p); }
  return out;
}
function detach(p) {
  const g = S.groups.get(p.group); g.pieces = g.pieces.filter((q) => q !== p);
  const id = S.nextGroup++; S.groups.set(id, { id, pieces: [p], locked: false, z: ++S.zTop }); p.group = id;
}

// free table spots for loose pieces: inside the visible table, away from the board, the props and the UI
function freeSpots(n, allowOutside = false) {
  const { pw, ph } = S.pz; const cell = Math.max(pw, ph) * 1.32;
  const { top, bottom } = uiInsets();
  const [x0, y0] = screenToWorld(10, top + 6), [x1, y1] = screenToWorld(S.vw - 10, S.vh - bottom - 6);
  const blocked = (x, y, m) => {
    if (x > -m && x < PW + m && y > -m && y < PH + m) return true;
    const L = S.props.lid; if (Math.abs(x - L.x) < L.w / 2 + m * 0.6 && Math.abs(y - L.y) < L.h / 2 + m * 0.6) return true;
    const M = S.props.mug; if (Math.hypot(x - M.x, y - M.y) < M.s * 0.42 + m * 0.55) return true;
    const F = S.props.posy; if (Math.hypot(x - F.x, y - F.y) < F.s * 0.28 + m * 0.4) return true;
    return false;
  };
  let pad = 0, cands = [];
  for (let iter = 0; iter < 8; iter++) {
    cands = [];
    const ax0 = x0 - pad, ay0 = y0 - pad, ax1 = x1 + pad, ay1 = y1 + pad;
    const step = cell * 1.02;
    for (let y = ay0 + cell * 0.55; y < ay1 - cell * 0.5; y += step) for (let x = ax0 + cell * 0.55; x < ax1 - cell * 0.5; x += step) {
      const jx = x + (Math.random() - 0.5) * step * 0.3, jy = y + (Math.random() - 0.5) * step * 0.3;
      if (!blocked(jx, jy, cell * 0.55)) cands.push([jx, jy]);
    }
    if (cands.length >= n || !allowOutside) break;
    pad += cell * 1.2;
  }
  if (pad > 0) {
    // zoom out so every piece is on screen
    const need = (Math.max(x1 - x0, y1 - y0) + pad * 2) / Math.max(x1 - x0, y1 - y0);
    tweenCamera(S.cam.x, S.cam.y, S.cam.z / need, 600);
  }
  // spread-out choice: greedy farthest point
  const out = [];
  if (!cands.length) cands.push([PW / 2, -cell]);
  out.push(cands.splice(Math.floor(Math.random() * cands.length), 1)[0]);
  while (out.length < n && cands.length) {
    let bi = 0, bd = -1;
    for (let i = 0; i < cands.length; i++) { let d = 1e18; for (const o of out) d = Math.min(d, (o[0] - cands[i][0]) ** 2 + (o[1] - cands[i][1]) ** 2); if (d > bd) { bd = d; bi = i; } }
    out.push(cands.splice(bi, 1)[0]);
  }
  while (out.length < n) out.push([PW / 2 + (Math.random() - 0.5) * PW, PH + cell + Math.random() * cell * 3]);
  return out;
}
function tweenCamera(x, y, z, dur = 500) {
  const c0 = { ...S.cam };
  tween(dur, (k) => { const e = ease(k); S.cam.x = c0.x + (x - c0.x) * e; S.cam.y = c0.y + (y - c0.y) * e; S.cam.z = c0.z * Math.pow(z / c0.z, e); updateLabels(); });
}

// ---------------------------------------------------------------- snapping
const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
function neighbours(p) {
  const { cols, rows } = S.pz; const out = [];
  if (p.c > 0) out.push(S.pieces[p.id - 1]); if (p.c < cols - 1) out.push(S.pieces[p.id + 1]);
  if (p.r > 0) out.push(S.pieces[p.id - cols]); if (p.r < rows - 1) out.push(S.pieces[p.id + cols]);
  return out;
}
function trySnap(g) {
  const tol = Math.min(S.pz.pw, S.pz.ph) * 0.24;
  let snapped = false;
  for (let guard = 0; guard < 6; guard++) {
    let found = null;
    for (const p of g.pieces) {
      for (const q of neighbours(p)) {
        if (q.group === g.id) continue;
        if (Math.abs(angDiff(p.rot, q.rot)) > 0.08) continue;
        const c = Math.cos(q.rot), s = Math.sin(q.rot);
        const hx = p.home[0] - q.home[0], hy = p.home[1] - q.home[1];
        const ex = q.x + c * hx - s * hy, ey = q.y + s * hx + c * hy;
        if (Math.hypot(ex - p.x, ey - p.y) < tol) { found = { dx: ex - p.x, dy: ey - p.y, into: S.groups.get(q.group), rot: q.rot }; break; }
      }
      if (found) break;
      // directly onto the board (correct place, upright)
      if (Math.abs(angDiff(p.rot, 0)) < 0.08 && Math.hypot(p.home[0] - p.x, p.home[1] - p.y) < tol) { found = { dx: p.home[0] - p.x, dy: p.home[1] - p.y, into: S.groups.get(0), rot: 0 }; break; }
    }
    if (!found) break;
    const dr = angDiff(found.rot, g.pieces[0].rot);
    for (const p of g.pieces) { p.x += found.dx; p.y += found.dy; p.rot += dr; }
    // merge the smaller into the other (the board always absorbs)
    const into = found.into;
    for (const p of g.pieces) { p.group = into.id; into.pieces.push(p); }
    S.groups.delete(g.id);
    if (!into.locked) into.z = ++S.zTop;
    g = into; snapped = true;
    if (into.locked) break;
  }
  if (snapped) {
    snapSound(1);
    bounce(g.pieces);
    updateCounter();
    if (S.groups.size === 1 && S.groups.has(0)) complete();
  }
  return snapped;
}
function bounce(list) {
  for (const p of list) p.bounce = 1;
  tween(320, (k) => { for (const p of list) p.bounce = 1 - k; });
}
function updateCounter() {
  const placed = S.groups.get(0)?.pieces.length ?? 0;
  $('#count').textContent = `${placed} / ${S.pieces.length}`;
}

// ---------------------------------------------------------------- completion: seams fade, the picture comes alive
function complete() {
  if (S.completed) return; S.completed = true;
  setTimeout(() => { chime(); }, 250);
  tween(1600, (k) => { S.done = ease(k); }, null, 380);
  tween(1800, (k) => { S.alive = k; }, () => { setLabels(true); }, 900);
  $('#count').textContent = 'Complet!';
  document.body.classList.add('complete');
}

// ---------------------------------------------------------------- actions
function solve() {
  if (S.completed) return;
  const loose = [...S.groups.values()].filter((g) => !g.locked);
  // fly the groups home one by one (closest to the board first)
  loose.sort((a, b) => dist2(a) - dist2(b));
  loose.forEach((g, i) => {
    const start = g.pieces.map((p) => [p.x, p.y, p.rot]);
    tween(reduced ? 150 : 720, (k) => {
      const e = ease(k);
      g.pieces.forEach((p, j) => { const [x0, y0, r0] = start[j]; const r1 = Math.round(r0 / (Math.PI * 2)) * Math.PI * 2;
        p.x = x0 + (p.home[0] - x0) * e; p.y = y0 + (p.home[1] - y0) * e - Math.sin(k * Math.PI) * 60; p.rot = r0 + (r1 - r0) * e; p.lift = Math.sin(k * Math.PI); });
      g.z = 1e6 + i;
    }, () => { g.pieces.forEach((p) => { p.lift = 0; p.rot = 0; }); if (S.groups.has(g.id)) trySnap(g); }, i * (reduced ? 30 : 170));
  });
}
const dist2 = (g) => { const p = g.pieces[0]; return (p.x - p.home[0]) ** 2 + (p.y - p.home[1]) ** 2; };
function sortEdges() {
  const edges = [...S.groups.values()].filter((g) => !g.locked && g.pieces.length === 1 && g.pieces[0].edge).map((g) => g.pieces[0]);
  const rest = [...S.groups.values()].filter((g) => !g.locked && !(g.pieces.length === 1 && g.pieces[0].edge));
  if (!edges.length) return;
  // edges go into neat rows in the free table space nearest their side of the board; inner pieces step aside
  const spots = freeSpots(edges.length + rest.length, true);
  // order spots so they read as tidy rows (top-left → bottom-right)
  const cell = Math.max(S.pz.pw, S.pz.ph);
  spots.sort((a, b) => (Math.round(a[1] / cell) - Math.round(b[1] / cell)) || a[0] - b[0]);
  const angle = (p) => Math.atan2(p.home[1] - PH / 2, p.home[0] - PW / 2);
  edges.sort((a, b) => angle(a) - angle(b));
  // give each edge piece the spot closest to its home side, greedily
  const used = new Set();
  const assign = (p) => { let bi = -1, bd = 1e18; spots.forEach((s, i) => { if (used.has(i)) return; const d = (s[0] - p.home[0]) ** 2 + (s[1] - p.home[1]) ** 2; if (d < bd) { bd = d; bi = i; } }); used.add(bi); return spots[bi]; };
  const moves = edges.map((p) => [[p], assign(p)]);
  for (const g of rest) moves.push([g.pieces, null]);
  moves.forEach(([list, spot], i) => {
    if (!spot) { const k = spots.findIndex((_, j) => !used.has(j)); if (k < 0) return; used.add(k); spot = spots[k]; }
    const p0 = list[0]; const dx = spot[0] - p0.x, dy = spot[1] - p0.y;
    const st = list.map((p) => [p.x, p.y, p.rot]);
    tween(560, (k) => { const e = ease(k); list.forEach((p, j) => { p.x = st[j][0] + dx * e; p.y = st[j][1] + dy * e; p.lift = Math.sin(k * Math.PI) * 0.7; if (list.length === 1 && S.rotMode) p.rot = st[j][2] + angDiff(0, st[j][2]) * e; }); }, () => list.forEach((p) => (p.lift = 0)), i * 40);
  });
  liftSound();
}
function lookBox(on) {
  const from = S.lid.look, to = on ? 1 : 0;
  if (on) document.body.classList.add('boxview'); else document.body.classList.remove('boxview');
  tween(520, (k) => { S.lid.look = from + (to - from) * ease(k); });
}

// ---------------------------------------------------------------- picking
function sdfAt(p, wx, wy) {
  const A = S.atlas; const sc = 1 + 0.045 * p.lift;
  const c = Math.cos(-p.rot), s = Math.sin(-p.rot);
  const dx = (wx - p.x) / sc, dy = (wy - p.y) / sc;
  const lx = c * dx - s * dy, ly = s * dx + c * dy;
  const tx = lx / A.cellW + 0.5, ty = ly / A.cellH + 0.5;
  if (tx < 0 || ty < 0 || tx >= 1 || ty >= 1) return 255;
  const ix = (p.id % S.pz.cols) * A.CW + Math.floor(tx * A.CW), iy = Math.floor(p.id / S.pz.cols) * A.CHt + Math.floor(ty * A.CHt);
  return A.data[iy * A.AW + ix];
}
function pickPiece(wx, wy, fat) {
  const order = drawOrder();
  const lim = 127 + Math.min(60, (fat / S.cam.z) * S.atlas.scale / S.atlas.RANGE * 127);
  let best = null;
  for (let i = order.length - 1; i >= 0; i--) {
    const p = order[i]; const v = sdfAt(p, wx, wy);
    if (v < 128) return p;
    if (!best && v < lim && !S.groups.get(p.group).locked) best = p;
  }
  return best;
}
function onLid(wx, wy) {
  const L = S.lid; const c = Math.cos(-L.rot), s = Math.sin(-L.rot); const dx = wx - L.x, dy = wy - L.y;
  return Math.abs(c * dx - s * dy) < L.w / 2 && Math.abs(s * dx + c * dy) < L.h / 2;
}

// ---------------------------------------------------------------- input
const ptrs = new Map();
let mode = null, drag = null, pinch = null, tapInfo = null, lastTap = { t: 0, x: 0, y: 0 };
canvas.addEventListener('pointerdown', (e) => {
  audio(); if (AC && AC.state === 'suspended') AC.resume(); document.body.classList.add('touched');
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now() });
  hideCard();
  if (S.lid.look > 0.5) { lookBox(false); mode = 'none'; return; }
  if (ptrs.size === 1) {
    const [wx, wy] = screenToWorld(e.clientX, e.clientY);
    const p = !S.completed ? pickPiece(wx, wy, e.pointerType === 'touch' ? 14 : 4) : null;
    tapInfo = { x: e.clientX, y: e.clientY, t: performance.now(), wx, wy, piece: p };
    if (p && !S.groups.get(p.group).locked) {
      const g = S.groups.get(p.group); g.z = ++S.zTop;
      drag = { g, anchor: [wx, wy], start: g.pieces.map((q) => [q.x, q.y, q.rot]), last: [wx, wy, performance.now()], vel: [0, 0], rot0: 0 };
      for (const q of g.pieces) { const qq = q; tween(140, (k) => { qq.lift = Math.max(qq.lift, easeOut(k)); }); }
      liftSound();
      mode = 'drag';
    } else { mode = 'pan'; }
  } else if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()];
    if (mode === 'drag' && S.rotMode) {
      drag.rotStart = Math.atan2(b.y - a.y, b.x - a.x); drag.rotBase = drag.g.pieces.map((q) => [q.x, q.y, q.rot]);
      const [wx, wy] = screenToWorld(a.x, a.y); drag.pivot = [wx, wy]; mode = 'rotate';
    } else {
      if (mode === 'drag') dropDrag();
      pinch = { d0: Math.hypot(b.x - a.x, b.y - a.y), z0: S.cam.z, mid: screenToWorld((a.x + b.x) / 2, (a.y + b.y) / 2) };
      mode = 'pinch';
    }
  }
});
canvas.addEventListener('pointermove', (e) => {
  const pt = ptrs.get(e.pointerId); if (!pt) return;
  const px = pt.x, py = pt.y; pt.x = e.clientX; pt.y = e.clientY;
  if (mode === 'drag' && drag) {
    const [wx, wy] = screenToWorld(e.clientX, e.clientY);
    const dx = wx - drag.anchor[0], dy = wy - drag.anchor[1];
    drag.g.pieces.forEach((q, i) => { q.x = drag.start[i][0] + dx; q.y = drag.start[i][1] + dy; });
    const now = performance.now(), dt = Math.max(8, now - drag.last[2]);
    const vx = (wx - drag.last[0]) / dt, vy = (wy - drag.last[1]) / dt;
    drag.vel[0] = drag.vel[0] * 0.7 + vx * 0.3; drag.vel[1] = drag.vel[1] * 0.7 + vy * 0.3;
    drag.last = [wx, wy, now];
    const sp = Math.min(1, Math.hypot(...drag.vel) / 4);
    for (const q of drag.g.pieces) { q.tilt = [-drag.vel[0] * 0.03, -drag.vel[1] * 0.03].map((v) => Math.max(-0.18, Math.min(0.18, v))); q.sway = drag.g.pieces.length === 1 ? Math.max(-0.08, Math.min(0.08, drag.vel[0] * 0.012)) * sp : 0; }
    requestRender();
  } else if (mode === 'rotate' && drag && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()];
    const da = Math.atan2(b.y - a.y, b.x - a.x) - drag.rotStart;
    const [pxw, pyw] = drag.pivot; const c = Math.cos(da), s = Math.sin(da);
    drag.g.pieces.forEach((q, i) => { const [x0, y0, r0] = drag.rotBase[i]; const dx = x0 - pxw, dy = y0 - pyw; q.x = pxw + c * dx - s * dy; q.y = pyw + s * dx + c * dy; q.rot = r0 + da; });
    requestRender();
  } else if (mode === 'pan' && ptrs.size === 1) {
    S.cam.x -= (e.clientX - px) / S.cam.z; S.cam.y -= (e.clientY - py) / S.cam.z; clampCam(); updateLabels(); requestRender();
  } else if (mode === 'pinch' && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    S.cam.z = Math.max(S.fitZ * 0.45, Math.min(S.fitZ * 9, pinch.z0 * d / pinch.d0));
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    S.cam.x = pinch.mid[0] - (mx - S.vw / 2) / S.cam.z; S.cam.y = pinch.mid[1] - (my - S.vh / 2) / S.cam.z;
    clampCam(); updateLabels(); requestRender();
  }
});
function endPointer(e) {
  const pt = ptrs.get(e.pointerId); if (!pt) return;
  ptrs.delete(e.pointerId);
  const moved = Math.hypot(pt.x - pt.x0, pt.y - pt.y0), dt = performance.now() - pt.t0;
  if (mode === 'drag' && ptrs.size === 0) {
    const isTap = moved < 8 && dt < 350;
    if (isTap && S.rotMode && tapInfo?.piece) {
      const now = performance.now();
      if (now - lastTap.t < 350) rotateGroup90(drag.g);
      lastTap = { t: now };
    }
    dropDrag();
  } else if (mode === 'rotate') {
    if (ptrs.size <= 1) { dropDrag(); mode = ptrs.size ? 'none' : null; }
  } else if (mode === 'pan' && ptrs.size === 0) {
    if (moved < 8 && dt < 400) handleTap(pt.x, pt.y);
  } else if (mode === 'pinch' && ptrs.size === 1) {
    mode = 'pan';
  }
  if (ptrs.size === 0) mode = null;
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
function dropDrag() {
  if (!drag) return;
  const g = drag.g; drag = null;
  for (const q of g.pieces) { q.tilt = [0, 0]; q.sway = 0; }
  // upright to the nearest quarter turn
  const r0 = g.pieces[0].rot; const r1 = Math.round(r0 / (Math.PI / 2)) * (Math.PI / 2);
  if (Math.abs(r1 - r0) > 1e-3) {
    const cx = g.pieces.reduce((s, p) => s + p.x, 0) / g.pieces.length, cy = g.pieces.reduce((s, p) => s + p.y, 0) / g.pieces.length;
    const dr = r1 - r0, c = Math.cos(dr), s = Math.sin(dr);
    for (const p of g.pieces) { const dx = p.x - cx, dy = p.y - cy; p.x = cx + c * dx - s * dy; p.y = cy + s * dx + c * dy; p.rot += dr; }
  }
  const lifted = g.pieces.slice();
  const snapped = trySnap(g);
  tween(snapped ? 120 : 200, (k) => { for (const q of lifted) q.lift = Math.min(q.lift, 1 - easeOut(k)); }, () => lifted.forEach((q) => (q.lift = 0)));
  requestRender();
}
function rotateGroup90(g) {
  const cx = g.pieces.reduce((s, p) => s + p.x, 0) / g.pieces.length, cy = g.pieces.reduce((s, p) => s + p.y, 0) / g.pieces.length;
  const st = g.pieces.map((p) => [p.x, p.y, p.rot]);
  tween(220, (k) => { const a = (Math.PI / 2) * easeOut(k), c = Math.cos(a), s = Math.sin(a);
    g.pieces.forEach((p, i) => { const dx = st[i][0] - cx, dy = st[i][1] - cy; p.x = cx + c * dx - s * dy; p.y = cy + s * dx + c * dy; p.rot = st[i][2] + a; }); }, () => trySnap(g));
}
function handleTap(sx, sy) {
  const [wx, wy] = screenToWorld(sx, sy);
  // village labels are drawn in the DOM but never steal touches (pinch must keep working over them)
  if (document.body.classList.contains('labels')) {
    for (const it of labelEls) { if (it.el.classList.contains('hide')) continue; const r = it.el.getBoundingClientRect();
      if (sx >= r.left - 6 && sx <= r.right + 6 && sy >= r.top - 6 && sy <= r.bottom + 6) { showCard(it.L, it.info, it.el); return; } }
  }
  if (onLid(wx, wy)) { lookBox(true); return; }
}
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const [wx, wy] = screenToWorld(e.clientX, e.clientY);
  const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
  S.cam.z = Math.max(S.fitZ * 0.45, Math.min(S.fitZ * 9, S.cam.z * f));
  S.cam.x = wx - (e.clientX - S.vw / 2) / S.cam.z; S.cam.y = wy - (e.clientY - S.vh / 2) / S.cam.z;
  clampCam(); updateLabels(); requestRender();
}, { passive: false });
canvas.addEventListener('dblclick', (e) => {
  if (!S.rotMode) return; const [wx, wy] = screenToWorld(e.clientX, e.clientY); const p = pickPiece(wx, wy, 4);
  if (p && !S.groups.get(p.group).locked) rotateGroup90(S.groups.get(p.group));
});
function clampCam() {
  const m = 3600;
  S.cam.x = Math.max(-m + PW / 2, Math.min(m + PW / 2, S.cam.x)); S.cam.y = Math.max(-m + PH / 2, Math.min(m + PH / 2, S.cam.y));
}
addEventListener('resize', () => { resize(); fitCamera(); updateLabels(); });
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('visibilitychange', () => { if (!document.hidden) { lastFrame = performance.now(); requestRender(); } });

// ---------------------------------------------------------------- UI
document.querySelectorAll('#diff button').forEach((b) => b.addEventListener('click', () => {
  audio(); const d = +b.dataset.n; document.querySelectorAll('#diff button').forEach((x) => x.classList.toggle('on', x === b));
  document.body.classList.remove('complete'); newGame(d, 'start'); updateLabels();
}));
$('#shuffle').addEventListener('click', () => { audio(); document.body.classList.remove('complete'); newGame(S.diff, 'shuffle'); liftSound(); });
$('#edges').addEventListener('click', () => { audio(); sortEdges(); });
$('#box').addEventListener('click', () => { audio(); lookBox(S.lid.look < 0.5); });
$('#solve').addEventListener('click', () => { audio(); solve(); });
$('#rot').addEventListener('click', () => {
  audio(); S.rotMode = !S.rotMode; $('#rot').classList.toggle('on', S.rotMode); $('#rot').setAttribute('aria-pressed', S.rotMode);
  // turning rotation on spins the loose pieces; off sets them upright again
  for (const g of S.groups.values()) if (!g.locked) { const target = S.rotMode ? randRot() : 0; const st = g.pieces.map((p) => [p.x, p.y, p.rot]);
    const cx = st.reduce((s, q) => s + q[0], 0) / st.length, cy = st.reduce((s, q) => s + q[1], 0) / st.length; const dr = angDiff(target, st[0][2]);
    tween(380, (k) => { const a = dr * ease(k), c = Math.cos(a), s = Math.sin(a); g.pieces.forEach((p, i) => { const dx = st[i][0] - cx, dy = st[i][1] - cy; p.x = cx + c * dx - s * dy; p.y = cy + s * dx + c * dy; p.rot = st[i][2] + a; }); }); }
});

// ---------------------------------------------------------------- village labels (after completion)
const labelEls = [];
function buildLabels() {
  const host = $('#labels'); host.innerHTML = '';
  const byName = new Map();
  if (S.places) for (const f of S.places.features) byName.set(f.properties.name, f.properties);
  for (const L of S.life.labels) {
    if (!L.vis && L.p < 3) continue;
    const el = document.createElement('button'); el.className = 'lbl p' + L.p; el.type = 'button';
    el.innerHTML = `<i></i><span>${L.name}</span>`;
    const info = byName.get(L.name) || {};
    host.appendChild(el);
    labelEls.push({ el, L, info, w: 0 });
  }
}
function setLabels(on) { document.body.classList.toggle('labels', on); if (on) updateLabels(); }
function updateLabels() {
  if (!document.body.classList.contains('labels')) return;
  const placed = [];
  const zoomK = S.cam.z / S.fitZ;
  const items = labelEls.slice().sort((a, b) => b.L.p - a.L.p);
  for (const it of items) {
    const minP = zoomK > 2.4 ? 1 : 2;
    const [sx, sy] = worldToScreen(it.L.x, it.L.y);
    let show = it.L.p >= minP && sx > -50 && sx < S.vw + 50 && sy > 40 && sy < S.vh - 60;
    if (show) {
      if (!it.w) it.w = it.el.offsetWidth || it.L.name.length * 7 + 16;
      const box = [sx - 5, sy - 20, sx + it.w + 2, sy + 4];
      if (placed.some((b) => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) show = false; else placed.push(box);
    }
    it.el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
    it.el.classList.toggle('hide', !show);
  }
}
let cardFor = null;
function showCard(L, info, el) {
  const card = $('#card');
  const alt = info.altitude ? `${Math.round(info.altitude).toLocaleString('ca')} m` : '';
  const desc = (info.description || '').split(/(?<=\.)\s/)[0] || '';
  card.innerHTML = `<b>${L.name}</b>${alt ? `<em>${alt}</em>` : ''}${info.municipality && info.municipality !== L.name ? `<small>${info.municipality}</small>` : ''}<p>${desc}</p>`;
  card.classList.add('on'); cardFor = el;
}
function hideCard() { $('#card').classList.remove('on'); cardFor = null; }
$('#card').addEventListener('click', hideCard);

// ---------------------------------------------------------------- draw
function drawOrder() {
  const locked = S.groups.get(0)?.pieces.slice() ?? [];
  locked.sort((a, b) => a.r - b.r || a.c - b.c);
  const loose = [...S.groups.values()].filter((g) => !g.locked).sort((a, b) => a.z - b.z);
  const out = locked;
  for (const g of loose) { const l = g.pieces.slice().sort((a, b) => a.r - b.r); out.push(...l); }
  return out;
}
function setCommon(prog) {
  const u = prog.u;
  gl.uniform2f(u.uView, canvas.width, canvas.height);
  gl.uniform2f(u.uCam, S.cam.x, S.cam.y);
  gl.uniform1f(u.uZoom, S.cam.z * S.dpr);
  gl.uniform3f(u.uLamp, PW * 0.18, -PH * 0.12, 3600);
}
function setPicture(prog) {
  const u = prog.u;
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, S.tex.pic); gl.uniform1i(u.uPic, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, S.tex.clouds); gl.uniform1i(u.uClouds, 1);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, S.tex.aux); gl.uniform1i(u.uAux, 2);
  gl.uniform1f(u.uAnimT, S.animT); gl.uniform1f(u.uAlive, S.alive); gl.uniform1f(u.uCloudShift, S.cloudShift);
  gl.uniform4fv(u.uFlocks, flockData); gl.uniform1i(u.uNFlocks, flockCount);
}
let flockData = new Float32Array(96), flockCount = 0;
function prepFlocks() { const f = S.life.flocks.slice(0, 24); flockCount = f.length; f.forEach((x, i) => flockData.set([x.x, x.y, x.s, x.n + (x.cow ? 100 : 0)], i * 4)); }

function fillInstances(list) {
  let k = 0;
  const cols = S.pz.cols;
  for (const p of list) {
    const o = k * STRIDE;
    instData[o] = p.x; instData[o + 1] = p.y; instData[o + 2] = p.rot + p.sway; instData[o + 3] = p.lift;
    instData[o + 4] = p.id % cols; instData[o + 5] = Math.floor(p.id / cols); instData[o + 6] = p.home[0]; instData[o + 7] = p.home[1];
    instData[o + 8] = 1 + Math.sin(p.bounce * Math.PI) * 0.035; instData[o + 9] = p.tilt[0]; instData[o + 10] = p.tilt[1]; instData[o + 11] = p.alpha;
    k++;
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferData(gl.ARRAY_BUFFER, instData.subarray(0, k * STRIDE), gl.DYNAMIC_DRAW);
  return k;
}
function drawPieces(list) {
  if (!list.length) return;
  const n = fillInstances(list);
  gl.useProgram(progPiece.p); setCommon(progPiece); setPicture(progPiece);
  const u = progPiece.u, A = S.atlas;
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, S.sdfTex); gl.uniform1i(u.uSdf, 3);
  gl.uniform2f(u.uAtlasCells, S.pz.cols, S.pz.rows); gl.uniform2f(u.uCell, A.cellW, A.cellH);
  gl.uniform2f(u.uPieceSize, S.pz.pw, S.pz.ph); gl.uniform1f(u.uRange, A.RANGE / A.scale);
  gl.uniform1f(u.uThick, Math.min(S.pz.pw, S.pz.ph) * 0.05);
  gl.bindVertexArray(vaoPiece);
  gl.uniform1f(u.uShadow, 1); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
  gl.uniform1f(u.uShadow, 0); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
}
function drawRect(cx, cy, hw, hh, rot, lift, alpha, lid, shadowA = 1) {
  gl.useProgram(progRect.p); setCommon(progRect); setPicture(progRect);
  const u = progRect.u;
  gl.uniform4f(u.uRect, cx, cy, hw, hh); gl.uniform2f(u.uRot, rot, lift); gl.uniform1f(u.uPad, Math.max(hw, hh) * 0.12 + 60 + lift * 80);
  gl.uniform1f(u.uAlpha, alpha); gl.uniform1f(u.uThick, lid ? hw * 0.035 : Math.min(S.pz.pw, S.pz.ph) * 0.05); gl.uniform1f(u.uLid, lid ? 1 : 0); gl.uniform1f(u.uShadowA, shadowA);
  gl.bindVertexArray(vaoRect); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}
function drawProp(x, y, s, rot, u0, v0, u1, v1, alpha = 1) {
  gl.useProgram(progProp.p); setCommon(progProp);
  const u = progProp.u;
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, S.tex.props); gl.uniform1i(u.uTex, 0);
  gl.uniform4f(u.uRect, x, y, s / 2, s / 2); gl.uniform1f(u.uRotP, rot); gl.uniform4f(u.uUV, u0, v0, u1, v1); gl.uniform1f(u.uAlpha, alpha);
  gl.bindVertexArray(vaoProp); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}
function lidTransform() {
  const L = S.lid, k = L.look;
  if (k <= 0) return { x: L.x, y: L.y, w: L.w, h: L.h, rot: L.rot, lift: 0 };
  const vwW = S.vw / S.cam.z, vhW = S.vh / S.cam.z;
  const sc = Math.min((vwW * 0.92) / L.w, (vhW * 0.78) / L.h);
  const tx = S.cam.x, ty = S.cam.y - vhW * 0.02;
  const e = k;
  return { x: L.x + (tx - L.x) * e, y: L.y + (ty - L.y) * e, w: L.w * (1 + (sc - 1) * e), h: L.h * (1 + (sc - 1) * e), rot: L.rot * (1 - e), lift: Math.sin(e * Math.PI) * 0.8 + e * 0.6 };
}

let lastFrame = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000); lastFrame = now;
  runTweens(now);
  const animating = S.alive > 0 && !reduced && !document.hidden;
  if (animating) { S.animT += dt; S.cloudShift = (S.cloudShift + dt * 0.0035) % 1; dirty = true; }
  if (dirty && !document.hidden) { dirty = false; render(); }
  if (tweens.size) dirty = true;
  requestAnimationFrame(frame);
}
function render() {
  if (!flockCount) prepFlocks();
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.disable(gl.BLEND);
  gl.useProgram(progTable.p); setCommon(progTable);
  gl.uniform4f(progTable.u.uBoard, -14, -14, PW + 14, PH + 14); gl.uniform1f(progTable.u.uBoardA, 1 - S.done);
  gl.bindVertexArray(vaoTable); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const P = S.props;
  drawProp(P.posy.x, P.posy.y, P.posy.s, P.posy.rot, 0.5, 0, 1, 1);
  const lt = lidTransform();
  if (S.lid.look <= 0) drawRect(lt.x, lt.y, lt.w / 2, lt.h / 2, lt.rot, lt.lift, 1, true);
  if (S.done < 1) {
    const order = drawOrder();
    const rest = order.filter((p) => p.lift < 0.02), up = order.filter((p) => p.lift >= 0.02);
    drawPieces(rest); drawPieces(up);
  }
  if (S.done > 0) drawRect(PW / 2, PH / 2, PW / 2, PH / 2, 0, 0, S.done, false, S.done);
  drawProp(P.mug.x, P.mug.y, P.mug.s, P.mug.rot, 0, 0, 0.5, 1);
  if (S.lid.look > 0) drawRect(lt.x, lt.y, lt.w / 2, lt.h / 2, lt.rot, lt.lift, 1, true);
  updateLabels();
}

boot().catch((e) => { console.error(e); document.body.classList.add('nogl'); });
window.__trenca = S; window.__render = () => { requestRender(); updateLabels(); };
