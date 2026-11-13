// «Rotlle de seda» — page controller: layout, tiles, mounting (brocade + rollers), labels, interaction.
import { LEN, XL0, LW, hash2, vnoise } from './shape.js';

const cv = document.getElementById('c'), ctx = cv.getContext('2d');
const strip = document.getElementById('strip'), sctx = strip.getContext('2d');
const card = document.getElementById('card'), hint = document.getElementById('hint');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DPR = Math.min(2, window.devicePixelRatio || 1);
const TS = 512;
const FONT = '"Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",Georgia,serif';

// ---------------------------------------------------------------- layout
let VW = 0, VH = 0, L = {}; // L: painting rect (css px) + derived
function layout() {
  VW = innerWidth; VH = innerHeight;
  cv.width = Math.round(VW * DPR); cv.height = Math.round(VH * DPR);
  const probe = getComputedStyle(document.documentElement);
  const sat = parseFloat(getComputedStyle(document.getElementById('top')).paddingTop) - 9 || 0;
  const sab = parseFloat(getComputedStyle(strip).bottom) - 10 || 0;
  const top = sat + 40, bot = sab + 46;
  const brocade = Math.round(Math.max(15, Math.min(26, VH * 0.028)));
  const ph = VH - top - bot - 2 * brocade;
  const rollW = Math.max(14, Math.min(22, VW * 0.03));
  L = { top: top + brocade, ph, brocade, left: rollW, right: VW - rollW, pw: VW - 2 * rollW, rollW, outerTop: top, outerBot: VH - bot };
  const S0 = Math.round(ph * DPR);
  if (S0 !== L.S0prev) { tiles.clear(); queue.length = 0; gen++; }
  L.S0 = S0; L.S0prev = S0;
  const sw = strip.getBoundingClientRect(); strip.width = Math.round(sw.width * DPR); strip.height = Math.round(sw.height * DPR);
  buildBrocade();
  hint.style.top = `${L.top + 14}px`;
  clampView(); dirty = true;
}

// ---------------------------------------------------------------- view
const view = { x: 0, y: 0, z: 1 };
const visW = () => L.pw / (L.ph * view.z);
function clampView(soft = 0) {
  view.z = Math.max(1, Math.min(4.5, view.z));
  const m = soft ? 0.06 : 0;
  view.x = Math.max(-m, Math.min(LEN - visW() + m, view.x));
  view.y = Math.max(0, Math.min(1 - 1 / view.z, view.y));
}

// ---------------------------------------------------------------- workers & tiles
const NW = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
const workers = [], idle = [];
const tiles = new Map(); // key -> {bmp, used}
const pending = new Set();
const queue = [];
let gen = 0, meta = null, previewBmp = null, introDone = false, readyFlag = false;
for (let i = 0; i < NW; i++) {
  const w = new Worker(new URL('./painter.js', import.meta.url), { type: 'module' });
  w.onmessage = (e) => onWorker(w, e.data);
  w.onerror = (e) => console.error('painter:', e.message, e.filename, e.lineno);
  w.postMessage({ type: 'init', wantMeta: i === 0 });
  workers.push(w);
}
let inited = 0;
function onWorker(w, m) {
  if (m.type === 'meta') { meta = m; prepLabels(); }
  else if (m.type === 'inited') { inited++; if (inited === 1) w.postMessage({ type: 'preview', S: 110 }); else idle.push(w); pump(); }
  else if (m.type === 'preview') { previewBmp = m.bmp; idle.push(w); drawStripBase(); pump(); dirty = true; }
  else if (m.type === 'tile') {
    pending.delete(m.key);
    const [g] = m.key.split('|');
    if (+g === gen) { tiles.set(m.key, { bmp: m.bmp, used: performance.now() }); evict(); dirty = true; } else m.bmp.close();
    idle.push(w); pump();
  }
}
function levelFor(z) { return Math.max(0, Math.min(2, Math.ceil(Math.log2(z) - 0.2))); }
function tileKey(lv, tx, ty) { return `${gen}|${lv}|${tx}|${ty}`; }
function wanted() {
  // tiles needed now (visible at the current level) and to prefetch (around and ahead)
  const lv = levelFor(view.z), S = L.S0 * 2 ** lv;
  const x0 = view.x * S, x1 = (view.x + visW()) * S, y0 = view.y * S, y1 = (view.y + 1 / view.z) * S;
  const list = [];
  const rows = Math.ceil(S / TS);
  const tx0 = Math.floor(x0 / TS), tx1 = Math.floor((x1 - 1) / TS), ty0 = Math.max(0, Math.floor(y0 / TS)), ty1 = Math.min(rows - 1, Math.floor((y1 - 1) / TS));
  const cxm = (x0 + x1) / 2 / TS, dir = Math.sign(vel.x) || 1;
  const maxTx = Math.ceil(LEN * S / TS) - 1;
  const pre = lv === 0 ? 3 : 1;
  for (let tx = tx0 - pre; tx <= tx1 + pre; tx++) for (let ty = ty0; ty <= ty1; ty++) {
    if (tx < 0 || tx > maxTx) continue;
    const vis = tx >= tx0 && tx <= tx1;
    list.push({ lv, tx, ty, S, pri: (vis ? 0 : 100) + Math.abs(tx + 0.5 - cxm) - (Math.sign(tx + 0.5 - cxm) === dir ? 0.5 : 0) + Math.abs(ty - (ty0 + ty1) / 2) * 0.3 });
  }
  // keep the base level ready under zoomed views
  if (lv > 0) { const S0 = L.S0; const a = Math.floor(view.x * S0 / TS), b = Math.floor((view.x + visW()) * S0 / TS); for (let tx = a; tx <= b; tx++) for (let ty = 0; ty < Math.ceil(S0 / TS); ty++) list.push({ lv: 0, tx, ty, S: S0, pri: 50 + Math.abs(tx - a) }); }
  return list;
}
function pump() {
  if (!idle.length || !L.S0) return;
  const list = wanted().filter((t) => { const k = tileKey(t.lv, t.tx, t.ty); return !tiles.has(k) && !pending.has(k); }).sort((a, b) => a.pri - b.pri);
  while (idle.length && list.length) {
    const t = list.shift(), w = idle.pop(), key = tileKey(t.lv, t.tx, t.ty);
    pending.add(key);
    const S = t.S, th = Math.min(TS, Math.ceil(S) - t.ty * TS);
    w.postMessage({ type: 'tile', key, S, level: t.lv, x0: t.tx * TS, y0: t.ty * TS, tw: TS, th });
  }
}
function evict() {
  const max = VW * VH > 1.2e6 ? 90 : 64;
  if (tiles.size <= max) return;
  const arr = [...tiles.entries()].sort((a, b) => a[1].used - b[1].used);
  for (let i = 0; i < arr.length - max; i++) { arr[i][1].bmp.close(); tiles.delete(arr[i][0]); }
}

// ---------------------------------------------------------------- brocade & mounting
let brocadePat = null;
function buildBrocade() {
  const h = Math.round(L.brocade * DPR), w = h * 2;
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d');
  // deep indigo silk damask with gold cloud roundels and a jade inner strip
  x.fillStyle = '#22325c'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < w; i += 2) { x.fillStyle = `rgba(255,255,255,${0.025 + 0.02 * hash2(i, 3)})`; x.fillRect(i, 0, 1, h); }
  x.strokeStyle = 'rgba(214,172,84,0.85)'; x.lineWidth = Math.max(1, h * 0.05);
  const roundel = (cx0, cy0, r) => {
    // a four-petalled flower in a ring
    x.beginPath(); x.arc(cx0, cy0, r, 0, Math.PI * 2); x.stroke();
    x.fillStyle = 'rgba(214,172,84,0.75)';
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; x.beginPath(); x.ellipse(cx0 + Math.cos(a) * r * 0.45, cy0 + Math.sin(a) * r * 0.45, r * 0.36, r * 0.2, a, 0, Math.PI * 2); x.fill(); }
    x.fillStyle = '#22325c'; x.beginPath(); x.arc(cx0, cy0, r * 0.2, 0, Math.PI * 2); x.fill();
    x.fillStyle = 'rgba(232,196,110,0.95)'; x.beginPath(); x.arc(cx0, cy0, r * 0.11, 0, Math.PI * 2); x.fill();
  };
  roundel(h * 0.5, h * 0.5, h * 0.3); roundel(h * 1.5, h * 0.5, h * 0.3);
  x.fillStyle = 'rgba(214,172,84,0.8)';
  for (const [px, py] of [[h, h * 0.2], [h, h * 0.8], [0, h * 0.2], [0, h * 0.8], [w, h * 0.2], [w, h * 0.8]]) { x.beginPath(); x.moveTo(px, py - h * 0.09); x.lineTo(px + h * 0.09, py); x.lineTo(px, py + h * 0.09); x.lineTo(px - h * 0.09, py); x.fill(); }
  brocadePat = ctx.createPattern(c, 'repeat');
}
function drawBrocadeBand(yTop, hgt, xShift, flip) {
  ctx.save();
  ctx.beginPath(); ctx.rect(L.left * DPR, yTop * DPR, L.pw * DPR, hgt * DPR); ctx.clip();
  const m = new DOMMatrix().translate(-xShift * DPR, yTop * DPR); brocadePat.setTransform(m);
  ctx.fillStyle = brocadePat; ctx.fillRect(L.left * DPR, yTop * DPR, L.pw * DPR, hgt * DPR);
  // jade & cream separator strips against the painting
  const sy = flip ? yTop : yTop + hgt - 4;
  ctx.fillStyle = '#c9b98a'; ctx.fillRect(L.left * DPR, (flip ? yTop : yTop + hgt - 1.5) * DPR, L.pw * DPR, 1.5 * DPR);
  ctx.fillStyle = '#5f8a74'; ctx.fillRect(L.left * DPR, (flip ? yTop + 1.5 : yTop + hgt - 4) * DPR, L.pw * DPR, 2.5 * DPR);
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(L.left * DPR, (flip ? yTop + hgt - 1 : yTop) * DPR, L.pw * DPR, 1 * DPR);
  ctx.restore();
}
function drawRoller(xc, r, rot, side) {
  // a rolled-up length of silk on a wooden rod with carved end knobs
  const top = L.outerTop + 2, bot = L.outerBot - 2, k = DPR;
  const knobH = 11, rodTop = top + 1, rodBot = bot - 1;
  // knobs (rosewood + bone caps)
  for (const [y0, dir] of [[rodTop, -1], [rodBot, 1]]) {
    const g = ctx.createLinearGradient((xc - r * 0.7) * k, 0, (xc + r * 0.7) * k, 0);
    g.addColorStop(0, '#2a140c'); g.addColorStop(0.35, '#7a3f22'); g.addColorStop(0.55, '#a45c33'); g.addColorStop(1, '#2a140c');
    ctx.fillStyle = g; ctx.fillRect((xc - r * 0.62) * k, (dir < 0 ? y0 - knobH : y0) * k, r * 1.24 * k, knobH * k);
    const g2 = ctx.createLinearGradient((xc - r * 0.62) * k, 0, (xc + r * 0.62) * k, 0);
    g2.addColorStop(0, '#9c8a68'); g2.addColorStop(0.45, '#efe4c6'); g2.addColorStop(1, '#8a7656');
    ctx.fillStyle = g2; ctx.fillRect((xc - r * 0.66) * k, (dir < 0 ? y0 - knobH - 4 : y0 + knobH) * k, r * 1.32 * k, 4 * k);
  }
  // the roll: brocade outside at the ends, silk wound in the middle
  const y1 = L.top - L.brocade, y2 = L.top + L.ph + L.brocade;
  const g = ctx.createLinearGradient((xc - r) * k, 0, (xc + r) * k, 0);
  g.addColorStop(0, '#5a4024'); g.addColorStop(0.18, '#b8955c'); g.addColorStop(0.42, '#f0d9a4'); g.addColorStop(0.62, '#d9b97c'); g.addColorStop(1, '#4a321c');
  ctx.fillStyle = g; ctx.fillRect((xc - r) * k, y1 * k, 2 * r * k, (y2 - y1) * k);
  // brocade ends of the roll
  const gb = ctx.createLinearGradient((xc - r) * k, 0, (xc + r) * k, 0);
  gb.addColorStop(0, '#0f1630'); gb.addColorStop(0.45, '#3a4f86'); gb.addColorStop(1, '#0d1328');
  ctx.fillStyle = gb; ctx.fillRect((xc - r) * k, y1 * k, 2 * r * k, L.brocade * k); ctx.fillRect((xc - r) * k, (y2 - L.brocade) * k, 2 * r * k, L.brocade * k);
  // turning layers: lines that slide round the cylinder as it rotates
  ctx.strokeStyle = 'rgba(90,60,30,0.35)'; ctx.lineWidth = 0.8 * k;
  for (let i = 0; i < 7; i++) {
    const a = rot + i * Math.PI * 2 / 7, s = Math.sin(a); if (Math.cos(a) < 0) continue;
    const x = xc + s * r * 0.92; ctx.beginPath(); ctx.moveTo(x * k, (y1 + L.brocade) * k); ctx.lineTo(x * k, (y2 - L.brocade) * k); ctx.stroke();
  }
  // soft shadow cast on the silk
  const sh = ctx.createLinearGradient((xc + side * r) * k, 0, (xc + side * (r + 14)) * k, 0);
  sh.addColorStop(0, 'rgba(40,24,10,0.38)'); sh.addColorStop(1, 'rgba(40,24,10,0)');
  ctx.fillStyle = sh; ctx.fillRect(Math.min(xc + side * r, xc + side * (r + 14)) * k, y1 * k, 14 * k, (y2 - y1) * k);
}

// ---------------------------------------------------------------- labels
let labels = [];
function prepLabels() {
  labels = meta.places.filter((p) => p.hidden < 0.004).map((p) => ({ ...p, first: (p.desc || '').split(/(?<=\.)\s/)[0] }));
  labels.sort((a, b) => b.priority - a.priority || a.d - b.d);
  dirty = true;
}
let placed = [];
function drawLabels() {
  placed = [];
  if (!labels.length) return;
  const sc = L.ph * view.z, minP = view.z >= 2.6 ? 1 : view.z >= 1.5 ? 2 : 2;
  const boxes = [];
  ctx.textBaseline = 'alphabetic';
  for (const p of labels) {
    if (p.priority < minP) continue;
    if (p.priority === 1 && p.kind === 'neighbourhood' && view.z < 3.5) continue;
    const x = L.left + (p.xs - view.x) * sc, y = L.top + (1 - p.ys - view.y) * sc;
    if (x < L.left - 40 || x > L.right + 40 || y < L.top - 10 || y > L.top + L.ph + 10) continue;
    const big = p.priority >= 3, fs = big ? 13.5 : p.priority === 2 ? 11.5 : 10.5;
    ctx.font = `${big ? '600 ' : ''}${fs}px ${FONT}`;
    const tw = ctx.measureText(p.name).width;
    const lift = (big ? 26 : 19) * Math.min(1.6, Math.sqrt(view.z));
    const bw = tw + (big ? 22 : 14), bh = fs + (big ? 9 : 5);
    const bx = x - bw / 2, by = y - lift - bh;
    if (bx < L.left + 2 || bx + bw > L.right - 2 || by < L.top + 2) continue;
    if (boxes.some((b) => bx < b[2] + 3 && bx + bw > b[0] - 3 && by < b[3] + 2 && by + bh > b[1] - 2)) continue;
    boxes.push([bx, by, bx + bw, by + bh]);
    placed.push({ p, x, y, box: [bx, by, bx + bw, by + bh] });
    const k = DPR;
    // leader line
    ctx.strokeStyle = 'rgba(42,34,28,0.55)'; ctx.lineWidth = 0.8 * k; ctx.beginPath(); ctx.moveTo(x * k, (by + bh) * k); ctx.lineTo(x * k, (y - 6) * k); ctx.stroke();
    if (big) {
      // cartouche: a pale title slip with a double ink frame
      ctx.fillStyle = 'rgba(244,232,204,0.94)'; ctx.fillRect(bx * k, by * k, bw * k, bh * k);
      ctx.strokeStyle = 'rgba(52,40,30,0.85)'; ctx.lineWidth = 0.9 * k; ctx.strokeRect((bx + 0.5) * k, (by + 0.5) * k, (bw - 1) * k, (bh - 1) * k);
      ctx.strokeStyle = 'rgba(52,40,30,0.35)'; ctx.strokeRect((bx + 2.5) * k, (by + 2.5) * k, (bw - 5) * k, (bh - 5) * k);
      ctx.fillStyle = '#b9342a'; ctx.fillRect((bx + 5) * k, (by + bh / 2 - 2.5) * k, 5 * k, 5 * k);
      ctx.fillStyle = '#2a221c'; ctx.font = `600 ${fs * k}px ${FONT}`; ctx.textAlign = 'left'; ctx.fillText(p.name, (bx + 14) * k, (by + bh - 5.5) * k);
    } else {
      ctx.font = `${p.priority === 1 ? 'italic ' : ''}${fs * k}px ${FONT}`; ctx.textAlign = 'left';
      ctx.lineWidth = 3 * k; ctx.strokeStyle = 'rgba(236,222,186,0.7)'; ctx.lineJoin = 'round'; ctx.strokeText(p.name, (bx + 11) * k, (by + bh - 3.5) * k);
      ctx.fillStyle = '#2a221c'; ctx.fillText(p.name, (bx + 11) * k, (by + bh - 3.5) * k);
      ctx.fillStyle = '#b9342a'; ctx.beginPath(); ctx.arc((bx + 5) * k, (by + bh / 2 + 0.5) * k, 2.6 * k, 0, Math.PI * 2); ctx.fill();
    }
    if (sel && sel.id === p.id) { ctx.strokeStyle = '#b9342a'; ctx.lineWidth = 1.6 * k; ctx.strokeRect((bx - 2) * k, (by - 2) * k, (bw + 4) * k, (bh + 4) * k); }
  }
}

// ---------------------------------------------------------------- overview strip
let stripBase = null;
function drawStripBase() {
  if (!previewBmp) return;
  const w = strip.width, h = strip.height;
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d');
  x.fillStyle = '#2a2018'; x.fillRect(0, 0, w, h);
  const ih = h - 8 * DPR; x.drawImage(previewBmp, 0, previewBmp.height * 0.32, previewBmp.width, previewBmp.height * 0.5, 0, 4 * DPR, w, ih);
  x.fillStyle = 'rgba(29,23,18,0.25)'; x.fillRect(0, 0, w, h);
  stripBase = c;
}
function drawStrip() {
  const w = strip.width, h = strip.height;
  sctx.clearRect(0, 0, w, h);
  if (stripBase) sctx.drawImage(stripBase, 0, 0);
  sctx.fillStyle = '#b48a46'; sctx.fillRect(0, 0, w, 1.2 * DPR); sctx.fillRect(0, h - 1.2 * DPR, w, 1.2 * DPR);
  // village ticks
  if (meta) for (const p of meta.places) if (p.priority >= 3) { const x = p.xs / LEN * w; sctx.fillStyle = '#b9342a'; sctx.fillRect(x - 1.2 * DPR, h - 6 * DPR, 2.4 * DPR, 4 * DPR); }
  const a = view.x / LEN * w, b = (view.x + visW()) / LEN * w;
  sctx.fillStyle = 'rgba(29,23,18,0.45)'; sctx.fillRect(0, 0, Math.max(0, a), h); sctx.fillRect(b, 0, w - b, h);
  sctx.strokeStyle = '#e8c878'; sctx.lineWidth = 1.5 * DPR; sctx.strokeRect(a + DPR, DPR, Math.max(3 * DPR, b - a - 2 * DPR), h - 2 * DPR);
}

// ---------------------------------------------------------------- frame
let dirty = true, intro = reduced ? 1 : 0, introT0 = 0;
// after the unroll, glide to rest on the Bellver scene (the inscription stays reachable by scrolling back)
const BELLVER_XS = XL0 + 2.12;
const restX = () => Math.max(0, Math.min(LEN - visW(), BELLVER_XS - visW() * 0.56));
let glide = reduced ? 1 : -1, glideT0 = 0, glideX0 = 0, opened = false;
function draw() {
  const k = DPR, lv = levelFor(view.z), S = L.S0 * 2 ** lv, sc = L.ph * view.z;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // table: dark lacquer with a faint grain
  ctx.fillStyle = '#1d1712'; ctx.fillRect(0, 0, cv.width, cv.height);
  // unroll: the right roller travels from the left edge to the right edge
  const e = intro < 1 ? 1 - Math.pow(1 - intro, 3) : 1;
  const openRight = L.left + (L.pw) * e;
  ctx.save();
  ctx.beginPath(); ctx.rect(L.left * k, (L.top - L.brocade) * k, (openRight - L.left) * k, (L.ph + 2 * L.brocade) * k); ctx.clip();
  // silk under everything (in case tiles are missing)
  ctx.fillStyle = '#d9bd84'; ctx.fillRect(L.left * k, L.top * k, L.pw * k, L.ph * k);
  ctx.save(); ctx.beginPath(); ctx.rect(L.left * k, L.top * k, L.pw * k, L.ph * k); ctx.clip();
  // low-res preview underneath
  if (previewBmp) { const ps = previewBmp.height; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(previewBmp, (L.left - view.x * sc) * k, (L.top - view.y * sc) * k, previewBmp.width / ps * sc * k, sc * k); }
  // tiles: base level first, then the current level
  const now = performance.now();
  const drawLevel = (l) => {
    const Sl = L.S0 * 2 ** l, f = sc * k / Sl;
    const x0 = view.x * Sl, x1 = (view.x + visW()) * Sl, y0 = view.y * Sl, y1 = (view.y + 1 / view.z) * Sl;
    let all = true;
    for (let tx = Math.floor(x0 / TS); tx <= Math.floor((x1 - 1) / TS); tx++) for (let ty = Math.max(0, Math.floor(y0 / TS)); ty <= Math.floor((y1 - 1) / TS); ty++) {
      const t = tiles.get(tileKey(l, tx, ty)); if (!t) { all = false; continue; }
      t.used = now;
      const dx = (L.left * k + (tx * TS - x0) * f), dy = (L.top * k + (ty * TS - y0) * f);
      ctx.drawImage(t.bmp, Math.round(dx), Math.round(dy), Math.round(dx + t.bmp.width * f) - Math.round(dx), Math.round(dy + t.bmp.height * f) - Math.round(dy));
    }
    return all;
  };
  const baseAll = drawLevel(0);
  let curAll = baseAll; if (lv > 0) curAll = drawLevel(lv);
  ctx.restore();
  // brocade borders (part of the scroll; slide with it)
  const shift = view.x * sc;
  if (view.y <= 0.001) drawBrocadeBand(L.top - L.brocade - view.y * sc, L.brocade, shift, false);
  if (view.y + 1 / view.z >= 0.999) drawBrocadeBand(L.top + (1 - view.y) * sc, L.brocade, shift, true);
  drawLabels();
  ctx.restore();
  // rollers
  const xr = view.x + visW();
  const rl = 6 + 9 * Math.sqrt(Math.max(0, view.x) / LEN), rr = 6 + 9 * Math.sqrt(Math.max(0, LEN - xr) / LEN) * (0.4 + 0.6 * e) + (1 - e) * 4;
  drawRoller(L.left - rl * 0.35, rl, view.x * sc / rl, 1);
  drawRoller(openRight + rr * 0.35, rr, -(xr * sc) / rr - e * 20, -1);
  drawStrip();
  if (!readyFlag && intro >= 1 && glide >= 1 && baseAll && previewBmp) { readyFlag = true; requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; }); if (!reduced) { hint.classList.add('on'); setTimeout(() => hint.classList.remove('on'), 4200); } }
}

// ---------------------------------------------------------------- interaction
const vel = { x: 0, y: 0 };
const ptrs = new Map();
let gesture = null, lastMove = 0, sel = null;
function screenToScroll(sx, sy) { const sc = L.ph * view.z; return [view.x + (sx - L.left) / sc, view.y + (sy - L.top) / sc]; }
function zoomAt(sx, sy, nz) { const [x, y] = screenToScroll(sx, sy); view.z = Math.max(1, Math.min(4.5, nz)); const sc = L.ph * view.z; view.x = x - (sx - L.left) / sc; view.y = y - (sy - L.top) / sc; clampView(); dirty = true; }
cv.addEventListener('pointerdown', (e) => {
  cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now() });
  vel.x = vel.y = 0; cv.classList.add('drag');
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; gesture = { pinch: true, d0: Math.hypot(a.x - b.x, a.y - b.y), z0: view.z, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; }
  else gesture = { axis: null, moved: 0 };
});
cv.addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  const now = performance.now(), dt = Math.max(1, now - lastMove); lastMove = now;
  if (gesture && gesture.pinch && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    const sc = L.ph * view.z; view.x -= (cx - gesture.cx) / sc; view.y -= (cy - gesture.cy) / sc; gesture.cx = cx; gesture.cy = cy;
    zoomAt(cx, cy, gesture.z0 * d / gesture.d0); return;
  }
  if (!gesture) return;
  gesture.moved += Math.abs(dx) + Math.abs(dy);
  if (!gesture.axis && gesture.moved > 6) gesture.axis = view.z > 1.02 ? 'free' : (Math.abs(e.clientX - p.x0) >= Math.abs(e.clientY - p.y0) * 0.8 ? 'x' : 'y');
  const sc = L.ph * view.z;
  let mx = 0, my = 0;
  if (gesture.axis === 'x') mx = dx; else if (gesture.axis === 'y') mx = dy * 1.15; else if (gesture.axis === 'free') { mx = dx; my = dy; }
  view.x -= mx / sc; view.y -= my / sc; clampView(1);
  vel.x = 0.7 * vel.x + 0.3 * (-mx / sc) / dt * 16; vel.y = 0.7 * vel.y + 0.3 * (-my / sc) / dt * 16;
  dirty = true; if (Math.abs(mx) + Math.abs(my) > 2) hideCard();
});
const endPtr = (e) => {
  const p = ptrs.get(e.pointerId); if (!p) return; ptrs.delete(e.pointerId);
  if (ptrs.size === 0) {
    cv.classList.remove('drag');
    if (gesture && !gesture.pinch && gesture.moved < 8 && performance.now() - p.t0 < 500) tap(e.clientX, e.clientY);
    if (performance.now() - lastMove > 80) { vel.x = vel.y = 0; }
    gesture = null;
  } else if (ptrs.size === 1) { gesture = { axis: 'free', moved: 99 }; vel.x = vel.y = 0; }
};
cv.addEventListener('pointerup', endPtr); cv.addEventListener('pointercancel', endPtr);
cv.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (e.ctrlKey) { zoomAt(e.clientX, e.clientY, view.z * Math.exp(-e.deltaY * 0.01)); return; }
  const sc = L.ph * view.z, k = e.deltaMode === 1 ? 30 : 1;
  view.x += (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * k / sc;
  if (view.z > 1 && Math.abs(e.deltaX) > 0 && e.shiftKey) view.y += e.deltaY * k / sc;
  clampView(); vel.x = vel.y = 0; dirty = true; hideCard();
}, { passive: false });
let lastTap = 0;
cv.addEventListener('dblclick', (e) => { e.preventDefault(); });
addEventListener('keydown', (e) => {
  const sc = L.ph * view.z;
  if (e.key === 'ArrowRight') vel.x = 9 / sc * 16 / 16 * 2; else if (e.key === 'ArrowLeft') vel.x = -9 / sc * 2;
  else if (e.key === '+' || e.key === '=') zoomAt(VW / 2, L.top + L.ph / 2, view.z * 1.4); else if (e.key === '-') zoomAt(VW / 2, L.top + L.ph / 2, view.z / 1.4);
  else if (e.key === 'Escape') hideCard();
  dirty = true;
});
function tap(sx, sy) {
  const now = performance.now();
  // label or village hit
  let best = null, bd = 30;
  for (const q of placed) { const [a, b, c, d] = q.box; if (sx >= a - 4 && sx <= c + 4 && sy >= b - 4 && sy <= d + 4) { best = q.p; bd = 0; break; } const dd = Math.hypot(sx - q.x, sy - q.y); if (dd < bd) { bd = dd; best = q.p; } }
  if (!best && meta) { const sc = L.ph * view.z; for (const p of labels) { const x = L.left + (p.xs - view.x) * sc, y = L.top + (1 - p.ys - view.y) * sc; const dd = Math.hypot(sx - x, sy - y); if (dd < 22 && dd < bd) { bd = dd; best = p; } } }
  if (best) { showCard(best); lastTap = 0; return; }
  hideCard();
  if (now - lastTap < 320) { zoomAt(sx, sy, view.z > 2.2 ? 1 : view.z * 2); lastTap = 0; } else lastTap = now;
}
function showCard(p) {
  sel = p; dirty = true;
  card.querySelector('.nm').textContent = p.name;
  card.querySelector('.alt').textContent = p.alt ? `${Math.round(p.alt).toLocaleString('ca')} m` : '';
  card.querySelector('.ds').textContent = p.first || '';
  card.querySelector('.mu').textContent = p.muni && p.muni !== p.name ? `terme de ${p.muni}` : (p.kind === 'town' ? 'vila' : '');
  card.classList.add('on');
}
function hideCard() { if (!sel) return; sel = null; card.classList.remove('on'); dirty = true; }
card.querySelector('button').addEventListener('click', hideCard);
// overview strip: tap or drag to travel
let stripDrag = false;
const stripGo = (e) => { const r = strip.getBoundingClientRect(); const f = (e.clientX - r.left) / r.width; view.x = f * LEN - visW() / 2; clampView(); vel.x = 0; dirty = true; };
strip.addEventListener('pointerdown', (e) => { stripDrag = true; strip.setPointerCapture(e.pointerId); stripGo(e); hideCard(); });
strip.addEventListener('pointermove', (e) => { if (stripDrag) stripGo(e); });
strip.addEventListener('pointerup', () => { stripDrag = false; });
document.addEventListener('gesturestart', (e) => e.preventDefault());

// ---------------------------------------------------------------- loop
let lastT = performance.now(), hidden = false;
document.addEventListener('visibilitychange', () => { hidden = document.hidden; if (!hidden) { lastT = performance.now(); requestAnimationFrame(loop); } });
function loop(t) {
  if (hidden) return;
  const dt = Math.min(50, t - lastT); lastT = t;
  if (intro < 1 && previewBmp && inited >= 1) {
    if (!introT0) introT0 = t;
    intro = Math.min(1, (t - introT0) / 2200); dirty = true;
    if (intro >= 1 && glide < 0) { glide = 0; glideT0 = t + 250; glideX0 = view.x; }
  }
  if (reduced && !opened && L.S0) { opened = true; view.x = restX(); dirty = true; }
  if (glide >= 0 && glide < 1 && t >= glideT0) {
    if (ptrs.size) glide = 1; // the reader took the scroll
    else { glide = Math.min(1, (t - glideT0) / 2000); const k = glide < 0.5 ? 4 * glide ** 3 : 1 - (-2 * glide + 2) ** 3 / 2; view.x = glideX0 + (restX() - glideX0) * k; dirty = true; }
  }
  if (!ptrs.size && (Math.abs(vel.x) > 1e-6 || Math.abs(vel.y) > 1e-6)) {
    view.x += vel.x * dt / 16; view.y += vel.y * dt / 16;
    const f = Math.pow(0.94, dt / 16); vel.x *= f; vel.y *= f;
    if (Math.abs(vel.x) < 2e-5) vel.x = 0; if (Math.abs(vel.y) < 2e-5) vel.y = 0;
    clampView(); dirty = true;
  } else if (!ptrs.size) {
    // ease back from rubber band
    const before = view.x; clampView(); if (before !== view.x) dirty = true;
  }
  if (dirty) { dirty = false; draw(); pump(); }
  requestAnimationFrame(loop);
}
addEventListener('resize', () => { clearTimeout(layout.t); layout.t = setTimeout(layout, 120); });
layout();
requestAnimationFrame(loop);
window.__rotlle = { replay() { intro = 0; introT0 = 0; dirty = true; }, view, tiles, get meta() { return meta; }, go(x, z = 1, y = 0) { view.z = z; view.x = x; view.y = y; clampView(); dirty = true; } };
