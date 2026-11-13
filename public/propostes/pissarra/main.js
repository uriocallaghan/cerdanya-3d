// «Pissarra» — the Cerdanya drawn by a teacher with coloured chalk.
import { ChalkBoard, buildGeometry, hex, KIND } from './chalk.js';
import { layout, wrap, hashStr } from './font.js';
import { drawFrame } from './frame.js';

const $ = (s) => document.querySelector(s);
const glCanvas = $('#gl'), frameCanvas = $('#frame');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const BOARD_HEX = '#2f4a3d';
let DPR = Math.min(devicePixelRatio || 1, 2);

// ---------------------------------------------------------------- data
const [meta, bin] = await Promise.all([
  fetch('./data/meta.json').then((r) => r.json()),
  fetch('./data/strokes.bin').then((r) => r.arrayBuffer()),
]);
const PAL = meta.palette.map(hex);
const PI = Object.fromEntries(meta.paletteNames.map((n, i) => [n, i]));
const col = (name) => PAL[PI[name]];

function parseStrokes(buf) {
  const dv = new DataView(buf), out = []; let o = 0; const Q = meta.Q;
  while (o < buf.byteLength) {
    const k = dv.getUint8(o), c = dv.getUint8(o + 1), w = dv.getUint16(o + 2, true) / 100, p = dv.getUint8(o + 4) / 255, gh = dv.getUint8(o + 5);
    const t0 = dv.getUint16(o + 6, true) / 1000, dur = dv.getUint16(o + 8, true) / 1000, n = dv.getUint16(o + 10, true); o += 12;
    const pts = new Array(n);
    for (let i = 0; i < n; i++) { pts[i] = [dv.getInt16(o, true) / Q, dv.getInt16(o + 2, true) / Q]; o += 4; }
    out.push({ k, c: PAL[c], w, p, t0, dur, pts, flags: gh ? 1 : 0, group: 0 });
  }
  return out;
}
const baked = parseStrokes(bin);

// ---------------------------------------------------------------- renderer
let board;
try { board = new ChalkBoard(glCanvas, BOARD_HEX); }
catch (e) { document.body.insertAdjacentHTML('beforeend', `<p style="position:fixed;inset:40% 10%;color:#fff;text-align:center;font:16px system-ui">Aquesta pissarra necessita WebGL2.</p>`); throw e; }
board.setLayer('base', buildGeometry(baked));

// ---------------------------------------------------------------- frame metrics & view
const probe = document.createElement('div');
probe.style.cssText = 'position:fixed;visibility:hidden;padding:var(--sat) var(--sar) var(--sab) var(--sal);';
document.body.appendChild(probe);
let FM = { side: 11, top: 40, bottom: 64 };
function frameMetrics() {
  const cs = getComputedStyle(probe), root = getComputedStyle(document.documentElement);
  const px = (v) => parseFloat(v) || 0;
  const side = px(root.getPropertyValue('--side')), top = px(root.getPropertyValue('--topf')), bot = px(root.getPropertyValue('--bot'));
  FM = { side: side + Math.max(px(cs.paddingLeft), px(cs.paddingRight)), top: top + px(cs.paddingTop), bottom: bot + px(cs.paddingBottom) };
}
const view = { s: 1, tx: 0, ty: 0, label: 1, s0: 1 };
const TER = meta.terrain, BRD = meta.board;
const inner = () => ({ x0: FM.side, y0: FM.top, x1: innerWidth - FM.side, y1: innerHeight - FM.bottom });
function homeView() {
  const I = inner(), iw = I.x1 - I.x0, ih = I.y1 - I.y0;
  // content of interest: the valley drawing + the sky with its sun
  const cx0 = TER.w * 0.04, cx1 = TER.w * 0.98, cy0 = TER.skyTop - 268, cy1 = TER.h - 25;
  let s;
  if (iw / ih < 0.8) {
    // portrait phone: a generous crop of the valley, fills the width
    s = iw / (TER.w * 0.5);
    const ccx = meta.puigcerda.x + 12;
    // terrain bottom sits just above the ledge; the sky gets the rest
    const ccy = TER.h - 95 - (ih / 2) / s;
    return { s, cx: ccx, cy: ccy };
  }
  s = Math.min(iw / (cx1 - cx0), ih / (cy1 - cy0));
  return { s, cx: (cx0 + cx1) / 2, cy: (cy0 + cy1) / 2 };
}
function setView(s, cx, cy) {
  const I = inner();
  view.s = s * DPR;
  view.tx = ((I.x0 + I.x1) / 2 - cx * s) * DPR;
  view.ty = ((I.y0 + I.y1) / 2 - cy * s) * DPR;
  clampView();
}
function clampView() {
  const I = inner();
  const sCss = view.s / DPR;
  const minS = Math.max((I.x1 - I.x0) / (BRD.x1 - BRD.x0), (I.y1 - I.y0) / (BRD.y1 - BRD.y0));
  const maxS = view.s0 / DPR * 7;
  const s = Math.min(maxS, Math.max(minS, sCss));
  if (s !== sCss) { const c = screenToWorld(innerWidth / 2, innerHeight / 2); view.s = s * DPR; view.tx = (innerWidth / 2 - c[0] * s) * DPR; view.ty = (innerHeight / 2 - c[1] * s) * DPR; }
  // keep the board under the frame window
  const lim = (t, a0, a1, i0, i1) => Math.min(i0 * DPR - a0 * view.s, Math.max(i1 * DPR - a1 * view.s, t));
  view.tx = lim(view.tx, BRD.x0, BRD.x1, I.x0, I.x1);
  view.ty = lim(view.ty, BRD.y0, BRD.y1, I.y0, I.y1);
  view.label = DPR * (innerWidth > 900 ? 1.3 : 1) * Math.min(1.7, Math.max(0.9, Math.pow(view.s / view.s0, 0.32)));
}
const screenToWorld = (x, y) => [(x * DPR - view.tx) / view.s, (y * DPR - view.ty) / view.s];
const worldToScreen = (x, y) => [(x * view.s + view.tx) / DPR, (y * view.s + view.ty) / DPR];

function resize() {
  DPR = Math.min(devicePixelRatio || 1, innerWidth * innerHeight > 1.6e6 ? 1.5 : 2);
  frameMetrics();
  glCanvas.width = Math.round(innerWidth * DPR); glCanvas.height = Math.round(innerHeight * DPR);
  drawFrame(frameCanvas, FM, DPR);
  const keep = view.s0 !== 1 ? { c: screenToWorld(innerWidth / 2, (FM.top + innerHeight - FM.bottom) / 2), z: view.s / view.s0 } : null;
  const h = homeView();
  view.s0 = h.s * DPR;
  if (keep) setView(h.s * keep.z, keep.c[0], keep.c[1]); else setView(h.s, h.cx, h.cy);
  drawHint();
  layoutLabels(true);
  dirty = true;
}

// ---------------------------------------------------------------- runtime chalk text in the world (title, date)
const DIES = ['diumenge', 'dilluns', 'dimarts', 'dimecres', 'dijous', 'divendres', 'dissabte'];
const MESOS = ['de gener', 'de febrer', 'de març', 'd’abril', 'de maig', 'de juny', 'de juliol', 'd’agost', 'de setembre', 'd’octubre', 'de novembre', 'de desembre'];
function worldText(str, x, y, size, color, t0, t1, opts = {}) {
  const L = layout(str, opts);
  const out = [];
  const n = L.strokes.length;
  L.strokes.forEach((st, i) => {
    const pts = st.map(([a, b]) => [x + a * size, y + b * size]);
    out.push({ k: KIND.line, c: col(color), w: Math.max(1, size * (opts.weight || 0.16)), p: 0.95, t0: t0 + ((t1 - t0) * i) / n, dur: (t1 - t0) / n * 1.4, pts, group: 0, flags: 0 });
  });
  return { strokes: out, width: L.width * size };
}
const runtime = [];
{
  const d = new Date();
  const date = `${DIES[d.getDay()]}, ${d.getDate()} ${MESOS[d.getMonth()]}`;
  const tx = meta.title.x, ty = meta.title.y;
  const title = worldText('La Cerdanya', tx, ty, 21, 'bright', 7.7, 8.4, { weight: 0.15 });
  runtime.push(...title.strokes);
  // double underline in yellow
  for (const [dy, c, t] of [[11, 'yellow', 8.42], [16, 'orange', 8.5]]) {
    const pts = []; for (let k = 0; k <= 10; k++) pts.push([tx - 6 + (title.width + 14) * (k / 10), ty + dy + Math.sin(k * 0.7) * 0.9 + k * 0.15]);
    runtime.push({ k: KIND.line, c: col(c), w: 2.4, p: 0.95, t0: t, dur: 0.12, pts, group: 0, flags: 0 });
  }
  const dt = worldText(date, tx + 4, ty - 44, 8.5, 'white', 7.5, 7.75);
  runtime.push(...dt.strokes);
  const sub = worldText('a vista d’ocell, des de França', tx + 6, ty + 34, 7, 'sky', 8.5, 8.75);
  runtime.push(...sub.strokes);
}
board.setLayer('runtime', buildGeometry(runtime));
const DURATION = Math.max(meta.duration, ...runtime.map((s) => s.t0 + s.dur)) + 0.1;

// ---------------------------------------------------------------- village labels (screen-scaled, own group each)
const places = meta.places;
const SIZE = { 4: 9.5, 3: 7.6, 2: 6.2, 1: 5.2 };
const labels = [];
{
  const strokes = [];
  places.forEach((pl, i) => {
    if (pl.kind === 'neighbourhood' && pl.pr < 2) return;
    const group = labels.length + 1; if (group > 200) return;
    const sz = SIZE[Math.min(4, pl.pr)] || 5;
    const L = layout(pl.name, { seed: hashStr(pl.name) });
    const w = L.width * sz;
    // anchored under the little houses
    const ay = pl.y + (pl.pr >= 4 ? 7 : pl.pr === 3 ? 5 : 3);
    const lab = { i, pl, group, sz, w, ax: pl.x, ay, shown: false, prog: 0, alpha: 0, start: -1, dur: 0.25 + pl.name.length * 0.045 };
    const n = L.strokes.length;
    const dy = sz * 1.75; // baseline below the anchor (screen px)
    const colr = pl.pr >= 3 ? 'bright' : pl.pr === 2 ? 'cream' : 'white';
    L.strokes.forEach((st, k) => {
      const off = st.map(([a, b]) => [a * sz - w / 2, b * sz + dy]);
      const t = k / n;
      strokes.push({ k: KIND.halo, c: [0, 0, 0], w: sz * 0.95, p: 0.72, t0: t, dur: 1 / n, anchor: [lab.ax, lab.ay], off, group, flags: 2 });
      strokes.push({ k: KIND.line, c: col(colr), w: Math.max(1.05, sz * 0.19), p: pl.pr >= 2 ? 0.98 : 0.85, t0: t, dur: 1 / n, anchor: [lab.ax, lab.ay], off, group, flags: 2 });
    });
    if (pl.pr >= 4) {
      const off = []; for (let k = 0; k <= 8; k++) off.push([-w / 2 - 2 + (w + 4) * (k / 8), dy + sz * 0.55 + Math.sin(k) * 0.4]);
      strokes.push({ k: KIND.line, c: col('yellow'), w: 1.6, p: 0.95, t0: 0.92, dur: 0.08, anchor: [lab.ax, lab.ay], off, group, flags: 2 });
    }
    lab.box = { x0: -w / 2 - 2, x1: w / 2 + 2, y0: dy - sz * 1.55, y1: dy + sz * 0.6 };
    labels.push(lab);
  });
  board.setLayer('labels', buildGeometry(strokes));
}
let labelsActive = false; // labels start appearing near the end of the drawing
function layoutLabels(instant = false) {
  if (!labelsActive) return;
  const I = inner();
  const z = view.s / view.s0;
  const minPr = z > 2.2 ? 1 : z > 1.35 ? 1 : 2;
  const placed = [];
  const order = labels.slice().sort((a, b) => b.pl.pr - a.pl.pr || a.pl.y - b.pl.y);
  const ls = view.label / DPR;
  for (const L of order) {
    let ok = L.pl.pr >= minPr && (L.pl.pr >= 2 || z > 1.8);
    if (L.pl.pr === 1 && z < 2.4 && L.pl.kind === 'hamlet' && (hashStr(L.pl.name) % 3 === 0)) ok = false;
    if (ok) {
      const [sx, sy] = worldToScreen(L.ax, L.ay);
      const b = { x0: sx + L.box.x0 * ls, x1: sx + L.box.x1 * ls, y0: sy + L.box.y0 * ls, y1: sy + L.box.y1 * ls };
      if (b.x1 < I.x0 - 40 || b.x0 > I.x1 + 40 || b.y1 < I.y0 - 40 || b.y0 > I.y1 + 40) ok = L.shown; // off-screen: keep state
      else if (placed.some((p) => b.x0 < p.x1 && b.x1 > p.x0 && b.y0 < p.y1 && b.y1 > p.y0)) ok = false;
      else placed.push(b);
    }
    if (ok && !L.shown) { L.shown = true; L.start = instant || reduced ? -99 : now + placed.length * 0.03; L.alpha = 1; }
    else if (!ok && L.shown) { L.shown = false; }
  }
  dirty = true;
}
function updateLabels(dt) {
  let anim = false;
  for (const L of labels) {
    if (L.shown) {
      L.prog = L.start < -50 ? 2 : Math.max(0, Math.min(2, (now - L.start) / L.dur));
      L.alpha = Math.min(1, L.alpha + dt * 6);
      if (L.prog < 1.01) anim = true;
    } else if (L.alpha > 0) {
      L.alpha = Math.max(0, L.alpha - dt * 5); anim = true;
      if (!L.alpha) L.prog = 0;
    }
    board.setGroup(L.group, L.prog, L.alpha);
  }
  return anim;
}

// ---------------------------------------------------------------- dynamic layer: circles, doodles, finger drawing
const G_USER = 255, G_CIRCLE = 254, G_DOODLE0 = 220;
let userStrokes = [], circleStrokes = [], doodleStrokes = [];
let dynDirty = true;
function rebuildDyn() { board.setLayer('dyn', buildGeometry([...doodleStrokes, ...circleStrokes, ...userStrokes])); dynDirty = false; }
board.setGroup(G_USER, 1e9, 1);
let circleAnim = null;
function circleVillage(L) {
  const pl = L.pl;
  const r = (pl.pr >= 4 ? 24 : pl.pr === 3 ? 17 : pl.pr === 2 ? 12 : 9);
  const cx = pl.x, cy = pl.y - r * 0.25;
  const pts = []; const a0 = -2.2 + Math.random() * 0.4, turns = 1.12;
  for (let k = 0; k <= 40; k++) {
    const t = k / 40, a = a0 + t * Math.PI * 2 * turns;
    const rr = r * (1 + 0.08 * Math.sin(t * 9) + t * 0.08);
    pts.push([cx + Math.cos(a) * rr * 1.45, cy + Math.sin(a) * rr * 0.95]);
  }
  circleStrokes = [{ k: KIND.line, c: col('pink'), w: Math.max(3, (3.4 * DPR) / view.s), p: 1, t0: 0, dur: 1, pts, group: G_CIRCLE, flags: 0 }];
  dynDirty = true;
  circleAnim = { start: now, dur: reduced ? 0.001 : 0.55 };
  scratch(0.5);
}

const doodles = [];
{
  const sun = meta.sun;
  const P = meta.puigcerda;
  const mk = (name, fn) => doodles.push({ name, fn });
  const line = (c, w, pts) => ({ k: KIND.line, c: col(c), w, p: 0.95, pts });
  mk('smile', () => [line('red', 4.2, [[sun.x - 11, sun.y - 9], [sun.x - 10, sun.y - 4]]), line('red', 4.2, [[sun.x + 9, sun.y - 9], [sun.x + 10, sun.y - 4]]),
    line('red', 3.6, Array.from({ length: 11 }, (_, k) => { const a = 0.35 + (k / 10) * 2.45; return [sun.x + Math.cos(a) * 16, sun.y + 1 + Math.sin(a) * 12]; }))]);
  mk('birds', () => { const out = []; const bx = TER.w * 0.55 + Math.random() * 120, by = TER.skyTop - 120 - Math.random() * 60;
    for (let k = 0; k < 3; k++) { const x = bx + k * 16 + Math.random() * 6, y = by + Math.sin(k * 2) * 8, s = 4 + Math.random() * 2;
      out.push(line('white', 1.4, [[x - s, y - s * 0.2], [x - s * 0.5, y - s * 0.65], [x, y], [x + s * 0.5, y - s * 0.65], [x + s, y - s * 0.2]])); } return out; });
  mk('heart', () => { const x = P.x + 26, y = P.y - 30; const pts = [];
    for (let k = 0; k <= 30; k++) { const t = (k / 30) * Math.PI * 2; pts.push([x + 16 * Math.pow(Math.sin(t), 3) * 0.42, y - (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * 0.42]); }
    return [line('pink', 2.0, pts)]; });
  mk('star', () => { const x = meta.title.x + 40, y = meta.title.y - 80; const pts = [];
    for (let k = 0; k <= 5; k++) { const a = -Math.PI / 2 + k * (Math.PI * 4 / 5); pts.push([x + Math.cos(a) * 11, y + Math.sin(a) * 11]); } return [line('yellow', 2.0, pts)]; });
  mk('moltbe', () => { const t = worldText('molt bé!', meta.title.x + 200, meta.title.y + 40, 9, 'pink', 0, 1); return t.strokes.map((s) => ({ ...s, t0: undefined })); });
  mk('flower', () => { const x = meta.puigcerda.x - 120, y = TER.h - 30, out = [];
    out.push(line('green', 1.6, [[x, y], [x + 1, y - 9], [x, y - 16]]));
    for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2, px = x + Math.cos(a) * 4, py = y - 19 + Math.sin(a) * 4; const loop = [];
      for (let j = 0; j <= 10; j++) { const b = (j / 10) * Math.PI * 2; loop.push([px + Math.cos(b) * 2.6, py + Math.sin(b) * 2.6]); } out.push(line('pink', 1.4, loop)); }
    out.push(line('yellow', 2.6, [[x - 0.6, y - 19], [x + 0.6, y - 19]])); return out; });
}
let doodleIdx = 0, nextDoodleAt = 0, doodleAnim = null;
function addDoodle() {
  const d = doodles[doodleIdx % doodles.length]; doodleIdx++;
  const group = G_DOODLE0 + (doodleIdx % 30);
  const st = d.fn().map((s, i, arr) => ({ ...s, t0: i / arr.length, dur: 1 / arr.length, group, flags: 0 }));
  doodleStrokes.push(...st);
  dynDirty = true;
  doodleAnim = { group, start: now, dur: reduced ? 0.001 : 0.9 + st.length * 0.05, strokes: st };
  scratch(doodleAnim.dur);
}

// ---------------------------------------------------------------- the drawing clock
let now = 0, prog = reduced ? DURATION : 0, speed = 1, mode = 'drawing', ready = false;
let wipe = 0, wet = 0, ghost = 0;
let dirty = true;
function finishDrawing() {
  mode = 'idle'; prog = DURATION;
  if (!labelsActive) { labelsActive = true; layoutLabels(); }
  if (!ready) { ready = true; requestAnimationFrame(() => (document.documentElement.dataset.ready = 'true')); }
  drawHint();
}

// strokes sorted by start time for locating the chalk in the teacher's hand
const timed = [...baked.filter((s) => !s.flags && s.dur > 0), ...runtime].sort((a, b) => a.t0 - b.t0);
const t0s = Float64Array.from(timed, (s) => s.t0);
function activeStroke(t) {
  let lo = 0, hi = t0s.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (t0s[m] <= t) lo = m + 1; else hi = m; }
  for (let k = lo - 1; k >= Math.max(0, lo - 40); k--) { const s = timed[k]; if (t < s.t0 + s.dur) return s; }
  return null;
}
function pointAt(s, f) {
  const P = s.pts; let L = 0; const seg = [];
  for (let i = 1; i < P.length; i++) { const d = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); seg.push(d); L += d; }
  let target = f * L;
  for (let i = 1; i < P.length; i++) { if (target <= seg[i - 1]) { const q = target / (seg[i - 1] || 1); return [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * q, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * q]; } target -= seg[i - 1]; }
  return P[P.length - 1];
}
const tip = $('#tip');
let tipShown = false;
function placeTip(wx, wy, c) {
  const [x, y] = worldToScreen(wx, wy);
  tip.style.transform = `translate(${x}px, ${y - 4}px) rotate(-38deg)`;
  if (c) tip.style.setProperty('--c', `rgb(${c[0]},${c[1]},${c[2]})`);
  if (!tipShown) { tip.classList.add('on'); tipShown = true; }
}
function hideTip() { if (tipShown) { tip.classList.remove('on'); tipShown = false; } }

// ---------------------------------------------------------------- sound: chalk scratching synthesised with WebAudio
let audio = null, soundOn = false, scratchUntil = 0;
const soundBtn = $('#sound');
function initAudio() {
  if (audio) return;
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  const ctx = new AC();
  const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  let b = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = 0.6 * b + 0.4 * w; d[i] = (Math.random() < 0.02 ? w * 3 : w * 0.6 + b * 0.4); }
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 0.9;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 700;
  const gain = ctx.createGain(); gain.gain.value = 0;
  src.connect(bp).connect(hp).connect(gain).connect(ctx.destination); src.start();
  audio = { ctx, bp, gain };
}
function scratch(sec) { scratchUntil = Math.max(scratchUntil, now + sec); }
function updateSound(active) {
  if (!audio || !soundOn) return;
  const t = audio.ctx.currentTime;
  const on = active || now < scratchUntil;
  const target = on ? 0.05 + Math.random() * 0.06 : 0;
  audio.gain.gain.setTargetAtTime(target, t, on ? 0.02 : 0.06);
  if (on) audio.bp.frequency.setTargetAtTime(1900 + Math.random() * 2600, t, 0.03);
}
soundBtn.addEventListener('click', () => {
  initAudio(); soundOn = !soundOn; soundBtn.setAttribute('aria-pressed', soundOn);
  if (audio) { if (soundOn) audio.ctx.resume(); else audio.gain.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.05); }
});
let firstGesture = true;
function onFirstGesture() {
  if (!firstGesture) return; firstGesture = false;
  if (reduced) return;
  initAudio(); if (audio) { audio.ctx.resume(); soundOn = true; soundBtn.setAttribute('aria-pressed', 'true'); }
}

// ---------------------------------------------------------------- hint on the ledge (chalk handwriting)
const hintCv = $('#hint');
function drawHint() {
  const r = hintCv.getBoundingClientRect(); if (!r.width) return;
  hintCv.width = Math.round(r.width * DPR); hintCv.height = Math.round(r.height * DPR);
  const g = hintCv.getContext('2d'); g.clearRect(0, 0, hintCv.width, hintCv.height);
  const msg = drawMode ? 'dibuixa amb el dit' : mode === 'drawing' ? 'toca per accelerar' : 'toca un poble';
  const sz = 6.2 * DPR, L = layout(msg);
  const scale = Math.min(sz, (hintCv.width - 4 * DPR) / L.width);
  const x0 = (hintCv.width - L.width * scale) / 2, y0 = hintCv.height * 0.68;
  g.strokeStyle = 'rgba(245,240,226,0.85)'; g.lineWidth = Math.max(1, scale * 0.17); g.lineCap = 'round'; g.lineJoin = 'round';
  for (const st of L.strokes) { g.beginPath(); st.forEach(([a, b], i) => (i ? g.lineTo : g.moveTo).call(g, x0 + a * scale, y0 + b * scale)); g.stroke(); }
}

// ---------------------------------------------------------------- note pinned to the frame
const note = $('#note'), noteCv = $('#noteText');
function fmtAlt(a) { const v = Math.round(a); return v >= 1000 ? `${Math.floor(v / 1000)}.${String(v % 1000).padStart(3, '0')} m` : `${v} m`; }
function firstSentence(t) { if (!t) return ''; const m = t.match(/^.*?[.!?](\s|$)/); let s = (m ? m[0] : t).trim(); if (s.length > 170) s = s.slice(0, 165).replace(/\s+\S*$/, '') + '…'; return s; }
function showNote(L) {
  const pl = L.pl;
  note.hidden = false;
  const w = note.clientWidth - 46;
  const ink = '#26407a';
  const lines = [];
  const titleSz = 15, bodySz = 7.6;
  lines.push({ txt: pl.name, sz: titleSz, color: ink, gap: 30 });
  lines.push({ txt: `${fmtAlt(pl.alt)}${pl.altDem ? ' (aprox.)' : ''} · ${pl.muni}`, sz: bodySz, color: '#b0402f', gap: 22 });
  for (const l of wrap(firstSentence(pl.desc), w / bodySz)) lines.push({ L: l, sz: bodySz, color: ink, gap: 22 });
  const H = lines.reduce((a, l) => a + l.gap, 8);
  noteCv.style.height = H + 'px';
  noteCv.width = Math.round((w + 16) * DPR); noteCv.height = Math.round(H * DPR);
  const g = noteCv.getContext('2d'); g.scale(DPR, DPR); g.lineCap = 'round'; g.lineJoin = 'round';
  let y = 0;
  for (const l of lines) {
    y += l.gap;
    const LL = l.L || layout(l.txt);
    const sc = l.L ? l.sz : Math.min(l.sz, w / LL.width);
    g.strokeStyle = l.color; g.lineWidth = Math.max(1.1, sc * 0.14);
    for (const st of LL.strokes) { g.beginPath(); st.forEach(([a, b], i) => (i ? g.lineTo : g.moveTo).call(g, 2 + a * sc, y - 6 + b * sc)); g.stroke(); }
  }
  $('#noteSr').textContent = `${pl.name}, ${fmtAlt(pl.alt)}. ${firstSentence(pl.desc)}`;
  note.style.animation = 'none'; void note.offsetWidth; note.style.animation = '';
}
function hideNote() { note.hidden = true; circleStrokes = []; dynDirty = true; dirty = true; }
$('#noteClose').addEventListener('click', hideNote);

// ---------------------------------------------------------------- eraser
const eraserFly = $('#eraserFly');
const WIPE_DUR = 1.7;
function startWipe() {
  if (mode === 'wiping') return;
  hideNote();
  mode = 'wiping'; wipe = 0.0001; wet = 1; scratch(WIPE_DUR);
  if (reduced) { wipe = 1; endWipe(); }
}
function endWipe() {
  userStrokes = []; doodleStrokes = []; circleStrokes = []; dynDirty = true;
  for (const L of labels) { L.shown = false; L.alpha = 0; L.prog = 0; board.setGroup(L.group, 0, 0); }
  labelsActive = false;
  wipe = 0; ghost = 0.09; prog = 0; speed = 1; mode = reduced ? 'idle' : 'drawing';
  eraserFly.classList.remove('on');
  if (reduced) finishDrawing();
  drawHint();
}
$('#erase').addEventListener('click', () => { onFirstGesture(); startWipe(); });

// ---------------------------------------------------------------- chalk sticks: finger drawing
let drawMode = false, drawColor = null;
for (const b of document.querySelectorAll('.chalk')) {
  b.style.setProperty('--c', b.dataset.c);
  b.setAttribute('aria-pressed', 'false');
  b.addEventListener('click', () => {
    onFirstGesture();
    const on = b.getAttribute('aria-pressed') !== 'true';
    document.querySelectorAll('.chalk').forEach((x) => x.setAttribute('aria-pressed', 'false'));
    if (on) { b.setAttribute('aria-pressed', 'true'); drawMode = true; drawColor = hex(b.dataset.c); }
    else { drawMode = false; }
    glCanvas.classList.toggle('drawmode', drawMode);
    drawHint();
  });
}

// ---------------------------------------------------------------- gestures
const pointers = new Map();
let gesture = null; // {type:'pan'|'pinch'|'draw', ...}
let tapCandidate = null;
glCanvas.addEventListener('pointerdown', (e) => {
  onFirstGesture();
  glCanvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    tapCandidate = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (drawMode) { gesture = { type: 'draw' }; startUserStroke(e.clientX, e.clientY); }
    else { gesture = { type: 'pan', x: e.clientX, y: e.clientY }; glCanvas.classList.add('dragging'); }
  } else if (pointers.size === 2) {
    if (gesture && gesture.type === 'draw') cancelUserStroke();
    tapCandidate = null;
    const [a, b] = [...pointers.values()];
    gesture = { type: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
  }
});
glCanvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  const p = pointers.get(e.pointerId); p.x = e.clientX; p.y = e.clientY;
  if (tapCandidate && Math.hypot(e.clientX - tapCandidate.x, e.clientY - tapCandidate.y) > 8) tapCandidate = null;
  if (!gesture) return;
  if (gesture.type === 'pan') {
    view.tx += (e.clientX - gesture.x) * DPR; view.ty += (e.clientY - gesture.y) * DPR;
    gesture.x = e.clientX; gesture.y = e.clientY; clampView(); dirty = true; labelsMoved();
  } else if (gesture.type === 'pinch' && pointers.size >= 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    zoomAt(gesture.cx, gesture.cy, d / gesture.d, cx - gesture.cx, cy - gesture.cy);
    gesture.d = d; gesture.cx = cx; gesture.cy = cy;
  } else if (gesture.type === 'draw') extendUserStroke(e.clientX, e.clientY);
});
function endPointer(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (gesture && gesture.type === 'draw' && pointers.size === 0) endUserStroke();
  if (pointers.size === 0) {
    glCanvas.classList.remove('dragging');
    if (tapCandidate && performance.now() - tapCandidate.t < 450 && !drawMode) onTap(tapCandidate.x, tapCandidate.y);
    tapCandidate = null; gesture = null; layoutLabels();
  } else if (pointers.size === 1) {
    const [p] = [...pointers.values()];
    gesture = drawMode ? null : { type: 'pan', x: p.x, y: p.y };
  }
}
glCanvas.addEventListener('pointerup', endPointer);
glCanvas.addEventListener('pointercancel', endPointer);
glCanvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022));
  zoomAt(e.clientX, e.clientY, f, 0, 0);
  clearTimeout(wheelT); wheelT = setTimeout(() => layoutLabels(), 120);
}, { passive: false });
let wheelT = 0, labelT = 0;
function labelsMoved() { clearTimeout(labelT); labelT = setTimeout(() => layoutLabels(), 160); }
function zoomAt(x, y, f, dx, dy) {
  const [wx, wy] = screenToWorld(x, y);
  view.s *= f;
  view.tx = (x + dx) * DPR - wx * view.s; view.ty = (y + dy) * DPR - wy * view.s;
  clampView(); dirty = true; labelsMoved();
}
addEventListener('keydown', (e) => {
  if (e.key === '+' || e.key === '=') zoomAt(innerWidth / 2, innerHeight / 2, 1.25, 0, 0);
  else if (e.key === '-') zoomAt(innerWidth / 2, innerHeight / 2, 0.8, 0, 0);
  else if (e.key === 'Escape') hideNote();
  else return;
  layoutLabels();
});
document.addEventListener('gesturestart', (e) => e.preventDefault());

function onTap(x, y) {
  if (mode === 'drawing') { speed = speed < 2 ? 7 : 1000; return; }
  if (mode === 'wiping') return;
  // nearest village (its houses or its label)
  let best = null, bd = 30;
  const ls = view.label / DPR;
  for (const L of labels) {
    const [sx, sy] = worldToScreen(L.pl.x, L.pl.y);
    let d = Math.hypot(sx - x, sy - y);
    if (L.shown && L.alpha > 0.5) {
      const [ax, ay] = worldToScreen(L.ax, L.ay);
      if (x > ax + L.box.x0 * ls && x < ax + L.box.x1 * ls && y > ay + L.box.y0 * ls && y < ay + L.box.y1 * ls) d = Math.min(d, 4);
    } else if (L.pl.pr < 2) d += 12;
    if (d < bd) { bd = d; best = L; }
  }
  if (best) { circleVillage(best); showNote(best); }
  else if (!note.hidden) hideNote();
}

// user's own chalk lines
let curUser = null;
function startUserStroke(x, y) {
  const [wx, wy] = screenToWorld(x, y);
  const w = (3.2 * DPR) / view.s;
  curUser = { k: KIND.line, c: drawColor, w, p: 0.96, t0: -1, dur: 0, pts: [[wx, wy], [wx + w * 0.2, wy + w * 0.1]], group: G_USER, flags: 0 };
  userStrokes.push(curUser); dynDirty = true; dirty = true; scratch(0.15);
}
function extendUserStroke(x, y) {
  if (!curUser) return;
  const [wx, wy] = screenToWorld(x, y), P = curUser.pts, l = P[P.length - 1];
  if (Math.hypot(wx - l[0], wy - l[1]) < curUser.w * 0.6) return;
  P.push([wx, wy]); dynDirty = true; dirty = true; scratch(0.12);
  if (P.length > 400) startUserStroke(x, y);
}
function endUserStroke() { curUser = null; }
function cancelUserStroke() { if (curUser) { userStrokes.pop(); curUser = null; dynDirty = true; dirty = true; } }

// ---------------------------------------------------------------- frame loop
let last = performance.now(), running = true, raf = 0;
function frame(t) {
  raf = 0;
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  now += dt;
  let anim = false, tipStroke = null;
  if (mode === 'drawing') {
    prog += dt * speed;
    if (!labelsActive && prog > 7.0) { labelsActive = true; layoutLabels(); }
    tipStroke = activeStroke(prog);
    if (prog >= DURATION) finishDrawing(); else anim = true;
    dirty = true;
  } else if (mode === 'wiping') {
    wipe += dt / WIPE_DUR; anim = true; dirty = true;
    // the felt eraser follows its three sweeping arcs
    const I = inner(); const f = Math.min(1, wipe) * 3, k = Math.min(2, Math.floor(f)), fx = f - k;
    const xx = k % 2 ? 1 - fx : fx;
    const ex = I.x0 + xx * (I.x1 - I.x0) * 1.0, ey = I.y0 + (k + 0.5) * (I.y1 - I.y0) / 3 + Math.sin(fx * Math.PI) * -18;
    eraserFly.style.transform = `translate(${ex}px, ${ey}px) rotate(${(k % 2 ? 1 : -1) * (8 - fx * 16)}deg)`;
    eraserFly.classList.add('on');
    if (wipe >= 1) endWipe();
  }
  if (wet > 0 && mode !== 'wiping') { wet = Math.max(0, wet - dt * 0.35); anim = true; dirty = true; }
  if (ghost > 0 && mode === 'idle') { ghost = Math.max(0, ghost - dt * 0.03); }
  if (updateLabels(dt)) { anim = true; dirty = true; }
  if (circleAnim) {
    const p = Math.min(1.01, (now - circleAnim.start) / circleAnim.dur);
    board.setGroup(G_CIRCLE, p, 1); dirty = true; anim = true;
    if (p >= 1.01) circleAnim = null;
    else tipStroke = tipStroke || { pts: circleStrokes[0]?.pts, t0: 0, dur: 1, c: col('pink'), _f: p };
  }
  if (doodleAnim) {
    const p = Math.min(1.01, (now - doodleAnim.start) / doodleAnim.dur);
    board.setGroup(doodleAnim.group, p, 1); dirty = true; anim = true;
    const s = doodleAnim.strokes.find((q) => p >= q.t0 && p < q.t0 + q.dur);
    if (s) tipStroke = { pts: s.pts, t0: 0, dur: 1, c: s.c, _f: (p - s.t0) / s.dur };
    if (p >= 1.01) doodleAnim = null;
  }
  if (mode === 'idle' && !reduced) {
    const wall = performance.now();
    if (!nextDoodleAt) nextDoodleAt = wall + 9000;
    if (wall >= nextDoodleAt && !doodleAnim && pointers.size === 0) { addDoodle(); nextDoodleAt = wall + 11000 + Math.random() * 9000; anim = true; }
  }
  if (tipStroke && !reduced && tipStroke.pts) {
    const f = tipStroke._f ?? Math.min(1, Math.max(0, (prog - tipStroke.t0) / (tipStroke.dur || 1)));
    const [wx, wy] = pointAt(tipStroke, f);
    placeTip(wx, wy, tipStroke.c);
  } else hideTip();
  updateSound(!!tipStroke && mode !== 'idle' || !!(doodleAnim || circleAnim));
  if (dynDirty) rebuildDyn();
  if (dirty) {
    board.render(view, { prog, wipe: mode === 'wiping' ? Math.min(1, wipe) : 0, wet, ghost }, ['base', 'runtime', 'labels', 'dyn']);
    dirty = false;
  }
  if (running && (anim || dirty)) raf = requestAnimationFrame(frame);
  else if (running && mode === 'idle' && !reduced) idleTimer = setTimeout(kick, 500);
}
let idleTimer = 0;
function kick() { clearTimeout(idleTimer); if (!raf && running) { last = performance.now(); raf = requestAnimationFrame(frame); } }
// whenever something changes, make sure the loop is awake
['pointerdown', 'pointermove', 'wheel', 'keydown', 'click'].forEach((ev) => addEventListener(ev, kick, { passive: true }));
document.addEventListener('visibilitychange', () => {
  running = document.visibilityState === 'visible';
  if (running) kick(); else { if (raf) cancelAnimationFrame(raf); raf = 0; if (audio) audio.gain.gain.value = 0; }
});
addEventListener('resize', () => { resize(); kick(); });

resize();
if (reduced) finishDrawing();
kick();
// expose a tiny hook for automated screenshots
window.__pissarra = {
  ff: () => { prog = DURATION - 0.01; },
  at: (t) => { prog = t; speed = 0; mode = 'drawing'; if (t < 7) { labelsActive = false; for (const L of labels) { L.shown = false; L.alpha = 0; L.prog = 0; board.setGroup(L.group, 0, 0); } } dirty = true; kick(); },
  play: () => { speed = 1; },
  view: () => ({ ...view }),
  doodle: () => { addDoodle(); kick(); },
  tapVillage: (name) => { const L = labels.find((l) => l.pl.name === name); if (L) { circleVillage(L); showNote(L); kick(); } return !!L; },
  zoom: (name, z) => { const pl = places.find((p) => p.name === name); setView(view.s0 / DPR * z, pl.x, pl.y); layoutLabels(); dirty = true; kick(); },
};
