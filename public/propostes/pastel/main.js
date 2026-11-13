// «Pastel» — page: loading, the build-up, pan/zoom over the painted sheet, LOD tiles, pastel-pencil labels, cards.
import { makeTooth, PAPER, SHEET_W, SHEET_H } from './paint.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#view');
const ctx = canvas.getContext('2d', { alpha: false });
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DPR = Math.min(2, window.devicePixelRatio || 1);
const TILE = 512;
const HAND = '"Bradley Hand", "Segoe Print", "Noteworthy", "Chalkboard SE", "Comic Neue", cursive';
const BOARD = '#5f5a57';

let vw = 0, vh = 0;
const view = { s: 0.5, x: SHEET_W / 2, y: SHEET_H / 2 }; // scale: css px per sheet px; (x,y): sheet point at screen centre
let minS = 0.2, maxS = 4;
let places = [];
let dirty = true;

// ---------------------------------------------------------------- paper (shown at once, before any pigment)
const tooth = makeTooth();
const paperTile = document.createElement('canvas');
paperTile.width = paperTile.height = 256;
{
  const c = paperTile.getContext('2d'), id = c.createImageData(256, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const t = tooth[y * 256 + x], emb = (tooth[((y - 1) & 255) * 256 + ((x - 1) & 255)] - tooth[((y + 1) & 255) * 256 + ((x + 1) & 255)]) * 0.07;
    const f = 0.8 + 0.26 * t + emb, o = (y * 256 + x) * 4;
    id.data[o] = PAPER[0] * 255 * f; id.data[o + 1] = PAPER[1] * 255 * f; id.data[o + 2] = PAPER[2] * 255 * f; id.data[o + 3] = 255;
  }
  c.putImageData(id, 0, 0);
}
const paperPattern = ctx.createPattern(paperTile, 'repeat');

// cream card paper for the chrome (CSS background)
{
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), id = g.createImageData(128, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const t = tooth[(y * 2) * 256 + x * 2], o = (y * 128 + x) * 4, f = 0.94 + 0.08 * t;
    id.data[o] = 253 * f; id.data[o + 1] = 244 * f; id.data[o + 2] = 222 * f; id.data[o + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  document.documentElement.style.setProperty('--cream-paper', `url(${c.toDataURL()})`);
}

// ---------------------------------------------------------------- LOD0 sheet (two canvases for the cross-faded build-up)
const sheetA = document.createElement('canvas'), sheetB = document.createElement('canvas');
for (const c of [sheetA, sheetB]) { c.width = SHEET_W; c.height = SHEET_H; }
let front = null, back = null; // front: newest stage; back: previous
let fadeT0 = 0, fadeDur = 1; // cross-fade of the newest stage
const stageQueue = [];
let lastReveal = 0, built = false, lod0Final = false;
const REVEAL_MS = reduced ? 0 : 420;

function revealNext(now) {
  if (!stageQueue.length) return;
  if (now - lastReveal < REVEAL_MS && front) return;
  const st = stageQueue.shift();
  const target = front === sheetA ? sheetB : sheetA;
  target.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(st.buf), SHEET_W, SHEET_H), 0, 0);
  back = front; front = target;
  fadeT0 = now; fadeDur = reduced ? 1 : st.f >= 1 ? 900 : 650;
  lastReveal = now;
  if (st.f >= 1) lod0Final = true;
  dirty = true;
}

// ---------------------------------------------------------------- tiles (LOD ≥ 1)
const tiles = new Map(); // key → {bmp, t0, k, tx, ty, w, h, used}
let wantKey = '';
const tkey = (k, tx, ty) => `${k}/${tx}/${ty}`;
function lodFor(s) {
  const d = s * DPR;
  return d <= 1.2 ? 0 : d <= 2.4 ? 1 : d <= 4.8 ? 2 : 3;
}
function visibleTiles(k) {
  const sc = 2 ** k, span = TILE / sc;
  const x0 = view.x - vw / 2 / view.s, x1 = view.x + vw / 2 / view.s, y0 = view.y - vh / 2 / view.s, y1 = view.y + vh / 2 / view.s;
  const out = [];
  for (let ty = Math.max(0, Math.floor(y0 / span)); ty <= Math.min(Math.ceil((SHEET_H * sc) / TILE) - 1, Math.floor(y1 / span)); ty++)
    for (let tx = Math.max(0, Math.floor(x0 / span)); tx <= Math.min(Math.ceil((SHEET_W * sc) / TILE) - 1, Math.floor(x1 / span)); tx++) {
      const cx = (tx + 0.5) * span, cy = (ty + 0.5) * span;
      out.push({ k, tx, ty, d: (cx - view.x) ** 2 + (cy - view.y) ** 2 });
    }
  return out.sort((a, b) => a.d - b.d);
}
let settleTimer = 0;
function requestTiles() {
  clearTimeout(settleTimer);
  settleTimer = setTimeout(() => {
    if (!lod0Final) return;
    const k = lodFor(view.s);
    const miss = (lv) => visibleTiles(lv).filter((t) => !tiles.has(tkey(t.k, t.tx, t.ty))).map(({ k, tx, ty }) => ({ k, tx, ty }));
    const list = !k ? [] : k >= 2 ? [...miss(k).slice(0, 1), ...miss(k - 1), ...miss(k).slice(1)] : miss(k);
    const key = k + ':' + list.map((t) => t.tx + ',' + t.ty).join(';');
    if (key === wantKey) return;
    wantKey = key;
    worker.postMessage({ type: 'want', k, list });
  }, 140);
}
function evictTiles() {
  if (tiles.size < 56) return;
  const arr = [...tiles.entries()].sort((a, b) => a[1].used - b[1].used);
  const gone = [];
  for (let i = 0; i < arr.length - 44; i++) { arr[i][1].bmp.close?.(); tiles.delete(arr[i][0]); gone.push(arr[i][0]); }
  worker.postMessage({ type: 'forget', keys: gone });
}

// ---------------------------------------------------------------- worker
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
worker.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'meta') { places = m.places; layoutLabels(); dirty = true; }
  else if (m.type === 'stage') { stageQueue.push(m); kick(); }
  else if (m.type === 'tile') {
    const id = new ImageData(new Uint8ClampedArray(m.buf), m.w, m.h);
    const bmp = await createImageBitmap(id);
    if (location.search.includes('debug')) console.warn('[pastel] tile', m.k, m.tx, m.ty, Math.round(m.ms));
    tiles.set(tkey(m.k, m.tx, m.ty), { bmp, t0: performance.now(), k: m.k, tx: m.tx, ty: m.ty, w: m.w, h: m.h, used: performance.now() });
    evictTiles(); wantKey = ''; requestTiles(); kick();
  } else if (m.type === 'log') console.warn('[pastel]', m.msg);
};

async function load() {
  const decode = async (url) => {
    const blob = await (await fetch(url)).blob();
    const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
    return g.getImageData(0, 0, bmp.width, bmp.height).data;
  };
  const [height, ground, rivers, placesGeo] = await Promise.all([
    decode('data/height.webp'), decode('data/ground.webp'),
    fetch('data/rivers.json').then((r) => r.json()), fetch('/data/places.geojson').then((r) => r.json()),
  ]);
  worker.postMessage({ type: 'init', height, ground, rivers, places: placesGeo.features, reduced }, [height.buffer, ground.buffer]);
}

// ---------------------------------------------------------------- layout & drawing
function resize() {
  vw = innerWidth; vh = innerHeight;
  canvas.width = Math.round(vw * DPR); canvas.height = Math.round(vh * DPR);
  canvas.style.width = vw + 'px'; canvas.style.height = vh + 'px';
  const fit = Math.min(vw / (SHEET_W + 60), vh / (SHEET_H + 60));
  minS = Math.min(fit, 0.9 * Math.min(vw / SHEET_W, vh / SHEET_H));
  maxS = 7 / DPR;
  dirty = true;
}
function initialView() {
  if (vw / vh < 0.9) {
    // portrait phone: the whole height of the drawing, centred on the plain around Puigcerdà
    view.s = Math.min(vh / 1010, vw / 440);
    view.x = 880; view.y = 540;
  } else {
    view.s = Math.min(vw / (SHEET_W * 1.03), vh / (SHEET_H * 1.03));
    view.x = SHEET_W / 2; view.y = SHEET_H / 2;
  }
  clampView();
}
function clampView() {
  view.s = Math.max(minS, Math.min(maxS, view.s));
  const hw = vw / 2 / view.s, hh = vh / 2 / view.s;
  const padX = Math.max(0, hw - SHEET_W / 2) + 0, padY = Math.max(0, hh - SHEET_H / 2);
  view.x = Math.max(hw - padX - 30 / view.s, Math.min(SHEET_W - hw + padX + 30 / view.s, view.x));
  if (hw * 2 > SHEET_W) view.x = SHEET_W / 2;
  view.y = Math.max(hh - padY - 30 / view.s, Math.min(SHEET_H - hh + padY + 30 / view.s, view.y));
  if (hh * 2 > SHEET_H) view.y = SHEET_H / 2;
}
const toScreen = (x, y) => [(x - view.x) * view.s + vw / 2, (y - view.y) * view.s + vh / 2];
const toSheet = (sx, sy) => [(sx - vw / 2) / view.s + view.x, (sy - vh / 2) / view.s + view.y];

function draw(now) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = BOARD; ctx.fillRect(0, 0, vw, vh);
  const [ox, oy] = toScreen(0, 0), W = SHEET_W * view.s, H = SHEET_H * view.s;
  // soft shadow of the sheet on the board
  for (let i = 4; i >= 1; i--) { ctx.fillStyle = `rgba(30,26,30,${0.07})`; ctx.fillRect(ox + i * 2, oy + i * 3, W, H); }
  // bare paper
  ctx.save(); ctx.translate(ox, oy); ctx.scale(view.s, view.s);
  ctx.fillStyle = paperPattern; ctx.fillRect(0, 0, SHEET_W, SHEET_H);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  let animating = false;
  if (front) {
    const f = Math.min(1, (now - fadeT0) / fadeDur);
    if (back && f < 1) { ctx.drawImage(back, 0, 0); animating = true; }
    ctx.globalAlpha = back ? (f < 1 ? f * f * (3 - 2 * f) : 1) : Math.min(1, f * 1.4);
    if (f < 1) animating = true;
    ctx.drawImage(front, 0, 0);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  // finer tiles
  if (lod0Final) {
    const k = lodFor(view.s);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    for (let lv = 1; lv <= k; lv++) {
      const sc = 2 ** lv, span = TILE / sc;
      for (const t of visibleTiles(lv)) {
        const tile = tiles.get(tkey(lv, t.tx, t.ty)); if (!tile) continue;
        tile.used = now;
        const a = Math.min(1, (now - tile.t0) / 380); if (a < 1) animating = true;
        const [sx, sy] = toScreen(t.tx * span, t.ty * span);
        ctx.globalAlpha = a;
        ctx.drawImage(tile.bmp, sx, sy, (tile.w / sc) * view.s, (tile.h / sc) * view.s);
      }
    }
    ctx.globalAlpha = 1;
  }
  drawLabels();
  return animating;
}

// ---------------------------------------------------------------- pastel-pencil labels
const chalk = document.createElement('canvas');
chalk.width = chalk.height = 96;
{
  const g = chalk.getContext('2d'), id = g.createImageData(96, 96);
  for (let i = 0; i < 96 * 96; i++) {
    const t = tooth[(((i / 96) | 0) * 2 % 256) * 256 + ((i % 96) * 2 % 256)];
    id.data[i * 4 + 3] = t < 0.2 ? 200 : t < 0.32 ? 90 : 0;
  }
  g.putImageData(id, 0, 0);
}
const labelCache = new Map();
function labelSize(p) { return p.pri >= 4 ? 23 : p.pri === 3 ? 18 : p.pri === 2 ? 14.5 : 12.5; }
function labelBitmap(p) {
  const size = labelSize(p), key = p.name + '|' + size;
  let L = labelCache.get(key); if (L) return L;
  const font = `${p.pri >= 3 ? 'bold ' : ''}${size}px ${HAND}`;
  const m = ctx.font = font, tw = ctx.measureText(p.name).width;
  const pad = 6, w = Math.ceil(tw + pad * 2), h = Math.ceil(size * 1.6);
  const c = document.createElement('canvas'); c.width = Math.ceil(w * DPR); c.height = Math.ceil(h * DPR);
  const g = c.getContext('2d'); g.scale(DPR, DPR);
  g.font = font; g.textBaseline = 'middle'; g.lineJoin = 'round';
  // smudged cream halo, then the pencil line (twice, slightly offset, like a pastel pencil)
  g.strokeStyle = 'rgba(255,246,222,0.82)'; g.lineWidth = size * 0.32; g.strokeText(p.name, pad, h / 2);
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = g.createPattern(chalk, 'repeat'); g.globalAlpha = 0.6; g.fillRect(0, 0, w, h); g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = p.pri >= 3 ? '#3b2f6b' : '#3f3a72';
  g.fillText(p.name, pad, h / 2);
  g.globalAlpha = 0.45; g.fillText(p.name, pad + 0.6, h / 2 - 0.5); g.globalAlpha = 1;
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = g.createPattern(chalk, 'repeat'); g.fillRect(0, 0, w, h);
  L = { c, w, h };
  labelCache.set(key, L);
  return L;
}
let shown = [];
function layoutLabels() {
  // greedy collision culling in screen space, by priority
  const minPri = view.s * DPR > 2.2 ? 1 : view.s > 0.95 ? 1 : 2;
  const cand = places.filter((p) => p.pri >= minPri && (p.vis || p.pri >= 2)).sort((a, b) => b.pri - a.pri || a.y - b.y);
  const boxes = []; shown = [];
  for (const p of cand) {
    const [sx, sy] = toScreen(p.x, p.y);
    if (sx < -80 || sy < -40 || sx > vw + 80 || sy > vh + 40) continue;
    const L = labelBitmap(p);
    const bx = sx - L.w / 2, by = sy - L.h - 3;
    const box = [bx + 3, by + 4, bx + L.w - 3, by + L.h - 2];
    if (boxes.some((b) => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) continue;
    boxes.push(box); shown.push({ p, L, bx, by, sx, sy });
  }
}
function drawLabels() {
  if (!places.length || !built) return;
  for (const { p, L, bx, by, sx, sy } of shown) {
    ctx.drawImage(L.c, bx, by, L.w, L.h);
    // a small pastel dab marks the spot
    ctx.fillStyle = 'rgba(255,246,222,0.85)'; ctx.beginPath(); ctx.arc(sx, sy, p.pri >= 3 ? 3.4 : 2.6, 0, 7); ctx.fill();
    ctx.fillStyle = '#c4523f'; ctx.beginPath(); ctx.arc(sx, sy, p.pri >= 3 ? 2.2 : 1.6, 0, 7); ctx.fill();
  }
}

// ---------------------------------------------------------------- card
const card = $('#card');
let cardPlace = null;
function openCard(p) {
  cardPlace = p;
  $('#card-name').textContent = p.name;
  const alt = p.alt ? `${p.altEst ? '≈ ' : ''}${Math.round(p.alt).toLocaleString('ca')} m` : '';
  $('#card-alt').textContent = [alt, p.muni && p.muni !== p.name ? p.muni : ''].filter(Boolean).join(' · ');
  const first = (p.desc || '').split(/(?<=[.!?])\s/)[0];
  $('#card-desc').textContent = first;
  card.hidden = false;
  placeCard();
}
function placeCard() {
  if (!cardPlace) return;
  const [sx, sy] = toScreen(cardPlace.x, cardPlace.y);
  const cw = card.offsetWidth, ch = card.offsetHeight;
  let x = sx - cw / 2, y = sy + 14;
  if (y + ch > vh - 12) y = sy - ch - 30;
  x = Math.max(10, Math.min(vw - cw - 10, x)); y = Math.max(54, Math.min(vh - ch - 10, y));
  card.style.transform = `translate(${x}px, ${y}px) rotate(-0.8deg)`;
}
function closeCard() { card.hidden = true; cardPlace = null; }
function hitPlace(sx, sy) {
  let best = null, bd = 30 * 30;
  for (const s of shown) {
    if (sx >= s.bx && sx <= s.bx + s.L.w && sy >= s.by && sy <= s.by + s.L.h + 6) return s.p;
    const d = (sx - s.sx) ** 2 + (sy - s.sy) ** 2; if (d < bd) { bd = d; best = s.p; }
  }
  if (best) return best;
  // any place (even unlabelled) close to the tap when zoomed in
  for (const p of places) { const [px, py] = toScreen(p.x, p.y); const d = (sx - px) ** 2 + (sy - py) ** 2; if (d < 18 * 18) return p; }
  return null;
}

// ---------------------------------------------------------------- input: pan, pinch, inertia, double-tap, wheel
const pointers = new Map();
let vel = { x: 0, y: 0 }, lastMove = 0, inertia = false, zoomAnim = null;
let gesture = null, tapCandidate = null, lastTap = 0;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  inertia = false; zoomAnim = null; vel = { x: 0, y: 0 };
  if (pointers.size === 1) tapCandidate = { x: e.clientX, y: e.clientY, t: performance.now() };
  else tapCandidate = null;
  startGesture();
});
function startGesture() {
  const pts = [...pointers.values()];
  if (!pts.length) { gesture = null; return; }
  const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length, cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  const dist = pts.length > 1 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0;
  const [ax, ay] = toSheet(cx, cy);
  gesture = { ax, ay, dist, s0: view.s, cx, cy };
}
canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!gesture) return;
  const pts = [...pointers.values()];
  const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length, cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  if (tapCandidate && Math.hypot(cx - tapCandidate.x, cy - tapCandidate.y) > 8) tapCandidate = null;
  const prevX = view.x, prevY = view.y;
  if (pts.length > 1 && gesture.dist > 0) {
    const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    view.s = Math.max(minS * 0.85, Math.min(maxS * 1.15, gesture.s0 * (d / gesture.dist)));
  }
  view.x = gesture.ax - (cx - vw / 2) / view.s;
  view.y = gesture.ay - (cy - vh / 2) / view.s;
  const now = performance.now(), dt = Math.max(1, now - lastMove);
  if (pts.length === 1) { vel.x = 0.7 * vel.x + 0.3 * ((view.x - prevX) / dt); vel.y = 0.7 * vel.y + 0.3 * ((view.y - prevY) / dt); }
  lastMove = now;
  softClamp();
  onViewChange();
});
function softClamp() {
  const s = view.s; clampView(); view.s = s;
}
const endPointer = (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  const now = performance.now();
  if (tapCandidate && pointers.size === 0 && now - tapCandidate.t < 350) {
    if (now - lastTap < 320) { lastTap = 0; zoomAt(tapCandidate.x, tapCandidate.y, 2); tapCandidate = null; return; }
    lastTap = now;
    const tc = tapCandidate;
    setTimeout(() => { if (lastTap === now) tap(tc.x, tc.y); }, 260);
  }
  tapCandidate = null;
  startGesture();
  if (pointers.size === 0) {
    if (view.s < minS || view.s > maxS) { const tx = vw / 2, ty = vh / 2; zoomAt(tx, ty, Math.max(minS, Math.min(maxS, view.s)) / view.s); }
    else if (now - lastMove < 60 && Math.hypot(vel.x, vel.y) * view.s > 0.08) { inertia = true; kick(); }
  }
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0022));
  const [ax, ay] = toSheet(e.clientX, e.clientY);
  view.s = Math.max(minS, Math.min(maxS, view.s * f));
  view.x = ax - (e.clientX - vw / 2) / view.s; view.y = ay - (e.clientY - vh / 2) / view.s;
  softClamp(); onViewChange();
}, { passive: false });
canvas.addEventListener('dblclick', (e) => { if (e.pointerType !== 'touch') zoomAt(e.clientX, e.clientY, 2); });
function zoomAt(sx, sy, f) {
  const [ax, ay] = toSheet(sx, sy);
  const s1 = Math.max(minS, Math.min(maxS, view.s * f));
  zoomAnim = { t0: performance.now(), s0: view.s, s1, ax, ay, sx, sy, dur: reduced ? 1 : 420 };
  kick();
}
function tap(sx, sy) {
  const p = hitPlace(sx, sy);
  if (p) openCard(p); else closeCard();
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeCard();
  if (e.key === '+' || e.key === '=') zoomAt(vw / 2, vh / 2, 1.6);
  if (e.key === '-') zoomAt(vw / 2, vh / 2, 1 / 1.6);
});
$('#card-close').addEventListener('click', closeCard);

function onViewChange() {
  dirty = true; layoutLabels(); placeCard(); requestTiles(); kick();
}

// ---------------------------------------------------------------- frame loop (on demand)
let raf = 0;
function kick() { if (!raf && !document.hidden) raf = requestAnimationFrame(frame); }
function frame(now) {
  raf = 0;
  let again = false;
  revealNext(now);
  if (stageQueue.length) again = true;
  if (zoomAnim) {
    const z = zoomAnim, t = Math.min(1, (now - z.t0) / z.dur), e = 1 - (1 - t) ** 3;
    view.s = z.s0 + (z.s1 - z.s0) * e;
    view.x = z.ax - (z.sx - vw / 2) / view.s; view.y = z.ay - (z.sy - vh / 2) / view.s;
    softClamp(); layoutLabels(); placeCard(); dirty = true;
    if (t >= 1) { zoomAnim = null; requestTiles(); } else again = true;
  }
  if (inertia) {
    const dt = 16;
    view.x += vel.x * dt; view.y += vel.y * dt;
    vel.x *= 0.92; vel.y *= 0.92;
    softClamp(); layoutLabels(); placeCard(); dirty = true;
    if (Math.hypot(vel.x, vel.y) * view.s < 0.02) { inertia = false; requestTiles(); } else again = true;
  }
  if (dirty || again) { dirty = false; if (draw(now)) again = true; }
  if (!built && lod0Final && !stageQueue.length && now - fadeT0 < fadeDur + 50) again = true;
  if (!built && lod0Final && !stageQueue.length && now - fadeT0 >= fadeDur) {
    built = true; layoutLabels(); dirty = true; again = true;
    document.body.classList.add('built');
    requestTiles();
    setTimeout(() => { document.documentElement.dataset.ready = 'true'; }, 60);
  }
  if (again) kick();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { dirty = true; kick(); } });
addEventListener('resize', () => { resize(); softClamp(); layoutLabels(); placeCard(); requestTiles(); kick(); });

resize();
initialView();
kick();
load().catch((err) => { console.error(err); $('#status').textContent = 'No s\'ha pogut carregar el dibuix.'; });
window.__pastel = () => ({ built, lod0Final, q: stageQueue.length, fadeT0, fadeDur, front: !!front, now: performance.now(), raf, hidden: document.hidden, view: { ...view }, tiles: tiles.size });
