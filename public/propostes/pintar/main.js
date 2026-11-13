// «Per pintar» — a colouring book of the Cerdanya painted in real-time watercolour.
import { Watercolour } from './sim.js';
import * as INK from './ink.js';

const $ = (s) => document.querySelector(s);
const stage = $('#stage'), cvP = $('#paint'), cvI = $('#ink');
const DPR = Math.min(2, window.devicePixelRatio || 1);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const INKC = '#2b2522';
const HAND = getComputedStyle(document.documentElement).getPropertyValue('--hand').trim() || 'cursive';

const [art, maskBmp] = await Promise.all([
  fetch('data/art.json').then((r) => r.json()),
  fetch('data/mask.webp').then((r) => r.blob()).then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })),
]);
const WW = art.W, WH = art.H, PX = art.PX;

// ------------------------------------------------------------------ line art → Path2D, grouped by class and tile
const TILE = 384;
const groups = {};
function decode(d) { const o = new Float32Array(d.length); let x = 0, y = 0; for (let i = 0; i < d.length; i += 2) { x += d[i]; y += d[i + 1]; o[i] = x / 2; o[i + 1] = y / 2; } return o; }
function addLine(cls, d, closed) {
  const p = decode(d); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
  const key = Math.floor((x0 + x1) / 2 / TILE) + ',' + Math.floor((y0 + y1) / 2 / TILE);
  const g = (groups[cls] ||= new Map());
  let t = g.get(key); if (!t) g.set(key, (t = { path: new Path2D(), x0, y0, x1, y1 }));
  t.path.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) t.path.lineTo(p[i], p[i + 1]); if (closed) t.path.closePath();
  t.x0 = Math.min(t.x0, x0); t.y0 = Math.min(t.y0, y0); t.x1 = Math.max(t.x1, x1); t.y1 = Math.max(t.y1, y1);
}
for (const [c, cl, d] of art.lines) addLine(c, d, cl);
for (const d of art.ridges) addLine('ridge', d, 0);
for (const d of art.hach) addLine('hach', d, 0);
for (const d of art.rivers) addLine('river', d, 0);
const LW = { parcel: 0.85, reg: 1.2, river: 1.1, hach: 0.75, ridge: 1.35, sil: 1.8, edge: 2.3 };
const ORDER = ['parcel', 'reg', 'river', 'hach', 'ridge', 'sil', 'edge'];

function prep(rec) {
  const sh = INK.build(rec);
  const mk = (q) => {
    const fill = new Path2D(); const lines = new Map();
    for (const f of q.fills) { fill.moveTo(f.pts[0], f.pts[1]); for (let i = 2; i < f.pts.length; i += 2) fill.lineTo(f.pts[i], f.pts[i + 1]); fill.closePath(); }
    for (const l of q.lines) { const w = l.w || 1; let p = lines.get(w); if (!p) lines.set(w, (p = new Path2D())); p.moveTo(l.pts[0], l.pts[1]); for (let i = 2; i < l.pts.length; i += 2) p.lineTo(l.pts[i], l.pts[i + 1]); if (l.closed) p.closePath(); }
    return { fill, hasFill: q.fills.length > 0, lines: [...lines] };
  };
  const parts = sh.parts ? sh.parts.map(mk) : [mk(sh)];
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const q of sh.parts || [sh]) for (const arr of [...q.fills.map((f) => f.pts), ...q.lines.map((l) => l.pts)]) for (let i = 0; i < arr.length; i += 2) { x0 = Math.min(x0, arr[i]); x1 = Math.max(x1, arr[i]); y0 = Math.min(y0, arr[i + 1]); y1 = Math.max(y1, arr[i + 1]); }
  return { kind: rec[0], parts, x0, y0, x1, y1 };
}
const landPath = new Path2D();
{
  const lt = art.landTop; landPath.moveTo(0, WH + 10);
  for (let X = 0; X < lt.length; X++) { const a = lt[Math.max(0, X - 1)], b = lt[X], c = lt[Math.min(lt.length - 1, X + 1)]; const y = b >= art.PH ? WH + 10 : ((a + 2 * b + c) / 4 + 0.6) * PX; landPath.lineTo((X + 0.5) * PX, Math.min(WH + 10, y)); }
  landPath.lineTo(WW, WH + 10); landPath.closePath();
}
const insts = art.inst.map(prep), skyInsts = art.sky.map(prep);
const places = art.places.slice().sort((a, b) => b.p - a.p);

// ------------------------------------------------------------------ view
let W = innerWidth, H = innerHeight;
const view = { s: 1, tx: 0, ty: 0 };
let s0 = 0.68; // reference scale for line weights
function homeView() {
  W = innerWidth; H = innerHeight;
  if (W < 760) {
    view.s = 0.78 * Math.min(1.25, W / 390);
    const pc = art.places.find((p) => p.n === 'Puigcerdà');
    view.tx = W / 2 - (pc.x + 150) * view.s;
    view.ty = -265 * view.s;
  } else {
    view.s = Math.min(W / WW, (H - 40) / WH) * 1.0;
    view.tx = (W - WW * view.s) / 2; view.ty = (H - 70 - WH * view.s) / 2 - 10;
  }
  s0 = W < 760 ? 0.68 : 0.62;
}
function clampView() {
  const sMin = Math.min(W / WW, H / WH) * 0.85;
  view.s = Math.max(sMin, Math.min(4.5, view.s));
  const mx = W * 0.5, my = H * 0.5;
  view.tx = Math.min(mx, Math.max(W - mx - WW * view.s, view.tx));
  view.ty = Math.min(my, Math.max(H - my - WH * view.s, view.ty));
}
const toWorld = (x, y) => [(x - view.tx) / view.s, (y - view.ty) / view.s];

// ------------------------------------------------------------------ watercolour
let sim;
try { sim = new Watercolour(cvP, maskBmp, art); }
catch (err) { console.error(err); document.body.insertAdjacentHTML('beforeend', '<p style="position:fixed;inset:40% 10% auto;text-align:center;font:16px var(--ui)">Aquest navegador no pot pintar aquarel·la (cal WebGL2).</p>'); throw err; }

// ------------------------------------------------------------------ ink layer
const ictx = cvI.getContext('2d');
let inkView = null; // view the ink canvas was rendered for
function resize() {
  W = innerWidth; H = innerHeight;
  for (const c of [cvP, cvI]) { c.width = Math.round(W * DPR); c.height = Math.round(H * DPR); }
  clampView(); dirtyPaint = true; renderInk();
}
function lwFor(base, s) { return (base * Math.pow(s / s0, 0.5)) / s; }
function drawInk(ctx, s, tx, ty, w, h, scalePx, labels = true) {
  // scalePx: device px per css px
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, w, h);
  ctx.setTransform(s * scalePx, 0, 0, s * scalePx, tx * scalePx, ty * scalePx);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = INKC; ctx.fillStyle = INKC;
  const vx0 = -tx / s - 40, vy0 = -ty / s - 60, vx1 = (w / scalePx - tx) / s + 40, vy1 = (h / scalePx - ty) / s + 40;
  const vis = (o) => o.x1 >= vx0 && o.x0 <= vx1 && o.y1 >= vy0 && o.y0 <= vy1;
  // the sky first; the land then hides the feet of the clouds
  for (const it of skyInsts) if (vis(it)) drawInst(ctx, it, lwFor(1.6, s));
  ctx.globalCompositeOperation = 'destination-out'; ctx.fill(landPath); ctx.globalCompositeOperation = 'source-over';
  for (const cls of ORDER) {
    if (cls === 'hach' && s < 0.3) continue;
    const g = groups[cls]; if (!g) continue;
    ctx.lineWidth = lwFor(LW[cls], s);
    for (const t of g.values()) if (vis(t)) ctx.stroke(t.path);
  }
  const lw = lwFor(1.05, s);
  const small = s < 0.36;
  for (const it of insts) {
    if (!vis(it)) continue;
    if (small && (it.kind === 'flower' || it.kind === 'tuft' || it.kind === 'stone')) continue;
    const k = it.kind === 'fir' || it.kind === 'broad' ? 0.85 : it.kind === 'flower' || it.kind === 'tuft' ? 0.8 : 1;
    drawInst(ctx, it, lw * k);
  }
  drawDeco(ctx, s);
  if (labels) drawLabels(ctx, s, tx, ty, w / scalePx, h / scalePx, scalePx);
}
// the page's lettering and a compass rose (north points down: we look south, at the Cadí)
function drawDeco(ctx, s) {
  const d = art.deco; if (!d) return;
  const [tx, ty] = d.title;
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
  ctx.font = `700 96px ${HAND}`;
  ctx.lineWidth = lwFor(2.2, s); ctx.strokeText('La Cerdanya', tx, ty);
  ctx.font = `400 30px ${HAND}`; ctx.fillText('un mapa per pintar, de Martinet a la Llaguna', tx, ty + 52);
  const [rx, ry] = d.rose, R = 62;
  ctx.lineWidth = lwFor(1.3, s);
  ctx.beginPath(); ctx.arc(rx, ry, R * 0.62, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(rx, ry, R * 0.55, 0, Math.PI * 2); ctx.stroke();
  const star = (r1, r2, rot) => { ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = rot + (i / 8) * Math.PI * 2, r = i % 2 ? r2 : r1; ctx.lineTo(rx + Math.cos(a) * r, ry + Math.sin(a) * r * 0.62); } ctx.closePath(); ctx.stroke(); };
  star(R, R * 0.2, Math.PI / 2); star(R * 0.62, R * 0.14, Math.PI / 2 + Math.PI / 4);
  ctx.font = `700 30px ${HAND}`; ctx.textBaseline = 'middle';
  const ny = d.flip ? 1 : -1;
  ctx.fillText('N', rx, ry + ny * (R * 0.62 + 24)); ctx.font = `700 22px ${HAND}`;
  ctx.fillText('S', rx, ry - ny * (R * 0.62 + 18)); ctx.fillText(d.flip ? 'E' : 'O', rx - R - 16, ry); ctx.fillText(d.flip ? 'O' : 'E', rx + R + 16, ry);
  ctx.restore();
}
function drawInst(ctx, it, lw) {
  for (const q of it.parts) {
    if (q.hasFill) {
      ctx.globalCompositeOperation = 'destination-out'; ctx.fill(q.fill);
      ctx.globalCompositeOperation = 'source-over'; ctx.lineWidth = lw; ctx.stroke(q.fill);
    }
    for (const [w, p] of q.lines) { ctx.lineWidth = lw * w; ctx.stroke(p); }
  }
}
let shownLabels = [];
function drawLabels(ctx, s, tx, ty, w, h, k) {
  ctx.setTransform(k, 0, 0, k, 0, 0);
  const minP = s < 0.95 ? 2 : 1;
  const boxes = []; shownLabels = [];
  const zf = Math.pow(s / s0, 0.3);
  for (const p of places) {
    if (p.p < minP) continue;
    const fs = (p.p >= 4 ? 25 : p.p === 3 ? 19 : p.p === 2 ? 14 : 12) * zf;
    const off = (p.p >= 4 ? 60 : p.p === 3 ? 46 : p.p === 2 ? 30 : 18) * s;
    const x = p.x * s + tx, y = p.y * s + ty + off + fs * 0.75;
    if (x < -100 || x > w + 100 || y < -30 || y > h + 30) continue;
    ctx.font = `700 ${fs.toFixed(1)}px ${HAND}`;
    const tw = ctx.measureText(p.n).width;
    const b = [x - tw / 2 - 3, y - fs * 0.85, x + tw / 2 + 3, y + fs * 0.3];
    if (boxes.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1])) continue;
    boxes.push(b); shownLabels.push(p);
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    if (p.p >= 3) { // hollow, colour-in-able letters
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(253,250,241,0.9)'; ctx.strokeText(p.n, x, y);
      ctx.fillStyle = '#fffdf6'; ctx.fillText(p.n, x, y);
      ctx.lineWidth = 1.25; ctx.strokeStyle = INKC; ctx.strokeText(p.n, x, y);
    } else {
      ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(253,250,241,0.88)'; ctx.strokeText(p.n, x, y);
      ctx.fillStyle = INKC; ctx.fillText(p.n, x, y);
    }
  }
  ctx.strokeStyle = INKC; ctx.fillStyle = INKC;
}
function renderInk() {
  drawInk(ictx, view.s, view.tx, view.ty, cvI.width, cvI.height, DPR);
  inkView = { ...view }; cvI.style.transform = '';
  inkDue = 0;
}
let inkDue = 0, lastInk = 0;
function viewChanged() {
  dirtyPaint = true;
  if (inkView) { const k = view.s / inkView.s; cvI.style.transform = `translate(${view.tx - inkView.tx * k}px,${view.ty - inkView.ty * k}px) scale(${k})`; }
  inkDue = performance.now() + 140;
  request();
}

// ------------------------------------------------------------------ painting state
let tool = 'paint', colour = 'auto', freeAbs = [0, 0, 0];
let dirtyPaint = true, raf = 0;
const queue = []; // pending brush points {x,y,t} in css px
let stroke = null; // {last:[tx,ty], r, seed, t}
const hexAbs = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => -Math.log(Math.max(0.02, v / 255))); };

function brushTo(x, y, t) {
  const [wx, wy] = toWorld(x, y); const px = wx / PX, py = wy / PX;
  if (!stroke.last) { stroke.last = [px, py, x, y, t]; return; }
  const [lx, ly, lsx, lsy, lt] = stroke.last;
  const dcss = Math.hypot(x - lsx, y - lsy); if (dcss < 1.5) return;
  const v = dcss / Math.max(8, t - lt);
  const target = 9 + 24 * Math.min(1, v / 1.5);
  stroke.r = stroke.r ? stroke.r + (target - stroke.r) * 0.22 : target;
  const rt = stroke.r / (view.s * PX);
  const segLen = Math.hypot(px - lx, py - ly);
  const k = Math.min(1, segLen / (rt * 0.6));
  if (tool === 'water') sim.splat(lx, ly, px, py, rt * 1.1, 2, { water: 0.5 * k + 0.1, load: 0, seed: stroke.seed });
  else sim.splat(lx, ly, px, py, rt, colour === 'auto' ? 0 : 1, { water: 0.36 * k + 0.08, load: 0.4 * k + 0.04, seed: stroke.seed, free: freeAbs });
  stroke.last = [px, py, x, y, t];
}
function dab(x, y) {
  const [wx, wy] = toWorld(x, y); const px = wx / PX, py = wy / PX; const r = 16 / (view.s * PX);
  const seed = Math.random() * 100;
  if (tool === 'water') sim.splat(px, py, px + 0.1, py, r, 2, { water: 0.75, seed });
  else sim.splat(px, py, px + 0.1, py, r, colour === 'auto' ? 0 : 1, { water: 0.7, load: 0.55, seed, free: freeAbs });
  request();
}

// ------------------------------------------------------------------ magic brush
let magic = null;
const mb = $('#magicBrush');
function startMagic() {
  if (magic) return;
  magic = { t0: performance.now(), dur: reduced ? 1600 : 6200, u: -0.12 };
  $('#magic').classList.add('busy'); if (!reduced) mb.classList.add('on');
  request();
}
function magicTick(now) {
  if (!magic) return;
  const p = Math.min(1, (now - magic.t0) / magic.dur);
  const u = -0.12 + p * 1.26;
  if (u > magic.u) {
    const PW = sim.PW;
    const x0 = Math.max(0, ((magic.u - 0.14 - 0.1) / 0.86) * PW - 2), x1 = Math.min(PW, ((u + 0.1) / 0.86) * PW + 2);
    if (x1 > x0) sim.splat(0, 0, 0, 0, 1, 3, { x0, x1, m0: magic.u, m1: u, water: 0.62, load: 0.92, seed: 3 });
    magic.u = u;
  }
  if (!reduced) {
    const yy = H * 0.5 + Math.sin(now / 95) * H * 0.33;
    const [, wy] = toWorld(0, yy); const ty = wy / PX;
    const txl = ((u - 0.14 * (ty / sim.PH)) / 0.86) * sim.PW;
    const sx = txl * PX * view.s + view.tx;
    mb.style.transform = `translate(${sx - 22}px,${yy - 88}px) rotate(${18 + Math.cos(now / 95) * 16}deg)`;
  }
  if (p >= 1) { magic = null; $('#magic').classList.remove('busy'); mb.classList.remove('on'); }
}

// ------------------------------------------------------------------ frame loop
function request() { if (!raf && !document.hidden) raf = requestAnimationFrame(frame); }
let firstFrame = true;
function frame(now) {
  raf = 0;
  if (stroke) { while (queue.length) { const q = queue.shift(); brushTo(q.x, q.y, q.t); } }
  magicTick(now);
  const wet = sim.step(magic ? 2 : 3);
  if (wet || dirtyPaint) { sim.compose(cvP.width, cvP.height, view.s * DPR, view.tx * DPR, view.ty * DPR); dirtyPaint = false; }
  if (inkDue && (now > inkDue || now - lastInk > 380)) { renderInk(); lastInk = now; }
  if (firstFrame) { firstFrame = false; requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; }); }
  if (wet || magic || stroke || inkDue) request();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { dirtyPaint = true; request(); } });

// ------------------------------------------------------------------ input
const pointers = new Map();
let gest = null; // {type:'pending'|'paint'|'pan'|'pinch', ...}
const card = $('#card');
function pickPlace(x, y) {
  let best = null, bd = 1e9;
  for (const p of places) {
    const sx = p.x * view.s + view.tx, sy = p.y * view.s + view.ty;
    const d = Math.hypot(sx - x, (sy - y) * 1.2) - p.p * 5;
    const lab = shownLabels.includes(p) ? 18 : 0;
    if (d - lab < bd) { bd = d - lab; best = p; }
  }
  return bd < 38 ? best : null;
}
function showCard(p) {
  card.querySelector('.name').textContent = p.n;
  card.querySelector('.alt').textContent = `${p.a.toLocaleString('ca')} m d'altitud`;
  card.querySelector('.desc').textContent = p.d || '';
  card.hidden = false; hideHint();
}
card.querySelector('.x').addEventListener('click', () => { card.hidden = true; });
let hintOff = false;
function hideHint() { if (!hintOff) { hintOff = true; $('#hint').classList.add('off'); } }
setTimeout(hideHint, 7000);

function pinchState() { const [a, b] = [...pointers.values()]; return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; }
function beginPinch() {
  const st = pinchState(); const [wx, wy] = toWorld(st.cx, st.cy);
  gest = { type: 'pinch', s: view.s, d: st.d, wx, wy };
}
function endStroke() { if (stroke) { while (queue.length) { const q = queue.shift(); brushTo(q.x, q.y, q.t); } } stroke = null; }

stage.addEventListener('pointerdown', (e) => {
  stage.setPointerCapture(e.pointerId); hideHint();
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!card.hidden) card.hidden = true;
  if (pointers.size === 2) {
    if (gest && gest.timer) clearTimeout(gest.timer);
    endStroke(); beginPinch(); return;
  }
  if (pointers.size > 2) return;
  const panBtn = e.pointerType === 'mouse' && (e.button === 1 || e.button === 2 || spaceDown);
  if (tool === 'move' || panBtn) { gest = { type: 'pan', x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty, moved: 0, t: performance.now() }; return; }
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  gest = { type: 'pending', x: e.clientX, y: e.clientY, t: performance.now(), pts: [{ x: e.clientX, y: e.clientY, t: performance.now() }] };
  gest.timer = setTimeout(() => { if (gest && gest.type === 'pending') { const p = pickPlace(gest.x, gest.y); if (p) { showCard(p); gest = { type: 'none' }; } } }, 520);
});
stage.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!gest) return;
  if (gest.type === 'pinch' && pointers.size >= 2) {
    const st = pinchState();
    view.s = gest.s * (st.d / gest.d); clampView();
    view.tx = st.cx - gest.wx * view.s; view.ty = st.cy - gest.wy * view.s; clampView();
    viewChanged(); return;
  }
  if (gest.type === 'pan') {
    view.tx = gest.tx + e.clientX - gest.x; view.ty = gest.ty + e.clientY - gest.y; gest.moved = Math.max(gest.moved, Math.hypot(e.clientX - gest.x, e.clientY - gest.y));
    clampView(); viewChanged(); return;
  }
  const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  if (gest.type === 'pending') {
    for (const c of evs) gest.pts.push({ x: c.clientX, y: c.clientY, t: performance.now() });
    if (Math.hypot(e.clientX - gest.x, e.clientY - gest.y) > 7) {
      clearTimeout(gest.timer);
      stroke = { last: null, r: 0, seed: Math.random() * 100 };
      queue.push(...gest.pts); gest = { type: 'paint' }; hideHint(); request();
    }
    return;
  }
  if (gest.type === 'paint') { for (const c of evs) queue.push({ x: c.clientX, y: c.clientY, t: c.timeStamp || performance.now() }); request(); }
});
function up(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (!gest) return;
  if (gest.type === 'pinch') { if (pointers.size < 2) gest = pointers.size === 1 ? { type: 'none' } : null; inkDue = performance.now() + 60; request(); return; }
  if (pointers.size) return;
  if (gest.type === 'pending') {
    clearTimeout(gest.timer);
    if (e.type === 'pointerup' && performance.now() - gest.t < 520) dab(gest.x, gest.y);
  } else if (gest.type === 'pan') {
    if (gest.moved < 6 && performance.now() - gest.t < 500) { const p = pickPlace(gest.x, gest.y); if (p) showCard(p); }
    inkDue = performance.now() + 30; request();
  } else if (gest.type === 'paint') { endStroke(); request(); }
  gest = null;
}
stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
stage.addEventListener('contextmenu', (e) => e.preventDefault());
stage.addEventListener('wheel', (e) => {
  e.preventDefault();
  const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018));
  const [wx, wy] = toWorld(e.clientX, e.clientY);
  view.s *= k; clampView(); view.tx = e.clientX - wx * view.s; view.ty = e.clientY - wy * view.s; clampView();
  viewChanged();
}, { passive: false });
let spaceDown = false;
addEventListener('keydown', (e) => { if (e.code === 'Space') { spaceDown = true; stage.classList.add('moving'); } });
addEventListener('keyup', (e) => { if (e.code === 'Space') { spaceDown = false; stage.classList.toggle('moving', tool === 'move'); } });
document.addEventListener('gesturestart', (e) => e.preventDefault());

// ------------------------------------------------------------------ UI
for (const b of document.querySelectorAll('.pan')) {
  b.querySelector('i').style.setProperty('--c', b.dataset.c);
  b.addEventListener('click', () => {
    document.querySelectorAll('.pan').forEach((q) => q.classList.toggle('on', q === b));
    colour = b.dataset.c; if (colour !== 'auto') freeAbs = hexAbs(colour);
    setTool('paint');
  });
}
function setTool(t) {
  tool = t; document.querySelectorAll('.tool').forEach((q) => q.classList.toggle('on', q.dataset.t === t));
  stage.classList.toggle('moving', t === 'move');
}
document.querySelectorAll('.tool').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.t)));
$('#magic').addEventListener('click', () => { hideHint(); startMagic(); });
$('#dry').addEventListener('click', (e) => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', on); sim.dry = on ? 5 : 1; });
let clearArm = 0;
$('#clear').addEventListener('click', (e) => {
  const b = e.currentTarget, sp = b.querySelector('span');
  if (performance.now() - clearArm > 2500) { clearArm = performance.now(); sp.textContent = 'Segur?'; setTimeout(() => { sp.textContent = 'Esborra'; }, 2500); return; }
  clearArm = 0; sp.textContent = 'Esborra'; magic = null; mb.classList.remove('on'); $('#magic').classList.remove('busy');
  sim.clear(); dirtyPaint = true; request();
});
$('#save').addEventListener('click', async () => {
  const w = WW, h = WH;
  const px = sim.snapshot(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
  x.putImageData(new ImageData(px, w, h), 0, 0);
  const ic = document.createElement('canvas'); ic.width = w; ic.height = h; const ix = ic.getContext('2d');
  const so = s0; s0 = 0.55; drawInk(ix, 1, 0, 0, w, h, 1, true); s0 = so;
  x.drawImage(ic, 0, 0);
  dirtyPaint = true; request();
  c.toBlob((blob) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'cerdanya-per-pintar.png'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, 'image/png');
});
if (!matchMedia('(pointer: coarse)').matches) $('#hint').textContent = 'Pinta arrossegant · roda per apropar · botó dret per moure';

// ------------------------------------------------------------------ opening: a few loose strokes already laid down
function introStrokes() {
  const pc = art.places.find((p) => p.n === 'Puigcerdà');
  // a half-coloured page: some parcels, roofs, trees and meadow patches around the plain
  sim.splat((pc.x + 260) / PX, (pc.y - 40) / PX, 760 / PX, 420 / PX, 1, 4, { m0: 0.5, water: 0.36, load: 0.95, seed: 2 });
  // a couple of loose sky strokes
  const wave = (x0, y0, x1, y1, r, amp, f, ph) => { const pts = []; const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 9); for (let i = 0; i <= n; i++) { const u = i / n; pts.push([x0 + (x1 - x0) * u, y0 + (y1 - y0) * u + Math.sin(u * f + ph) * amp, r * (0.75 + 0.35 * Math.sin(u * 7 + ph))]); } return pts; };
  const strokes = [
    wave(pc.x - 120, 300, pc.x + 700, 280, 62, 36, 5, 0.7),
    wave(pc.x + 60, 420, pc.x + 560, 450, 50, 26, 6, 2.0),
    wave(WW - 520, 170, WW - 120, 200, 60, 30, 4, 0.2),
  ];
  let seed = 1;
  for (const st of strokes) {
    seed++;
    for (let i = 1; i < st.length; i++) {
      const [ax, ay] = st[i - 1], [bx, by, r] = st[i];
      const k = Math.min(1, Math.hypot(bx - ax, by - ay) / (r * 0.6));
      sim.splat(ax / PX, ay / PX, bx / PX, by / PX, r / PX, 0, { water: 0.36 * k + 0.08, load: 0.4 * k + 0.04, seed });
    }
  }
  sim.step(50);
}

homeView();
resize();
introStrokes();
dirtyPaint = true; request();
addEventListener('resize', () => { const c = [W / 2, H / 2]; const [wx, wy] = toWorld(...c); resize(); view.tx = W / 2 - wx * view.s; view.ty = H / 2 - wy * view.s; clampView(); renderInk(); dirtyPaint = true; request(); });
