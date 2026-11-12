// «Ceres» — the viewer: a sheet of paper you can pan and pinch.
// The drawing is rendered by the sketch engine into tiles (three "boil" variants each) at the zoom
// level in use; during a gesture the bitmaps are transformed, and when it settles the visible part
// is redrawn stroke by stroke at the new scale, so the crayon is always crisp.
import { Sketch, getGrain } from './sketch.js';
import { buildScene } from './scene.js';
import { layout, drawText } from './font.js';
import { C } from './things.js';

const canvas = document.getElementById('c'), ctx = canvas.getContext('2d', { alpha: false });
const DPR = Math.min(window.devicePixelRatio || 1, 2);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const PAPER = '#fbf6ea', TP = 512, TCSS = TP / DPR, GRAIN = DPR >= 2 ? 0.8 : 1, PAD = 9, LMAX = 7, BOIL_MS = 185;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sk = new Sketch();

let data, grid, scene, index;
let vw = 0, vh = 0, top = 0, portrait = true, SW = 390, SH = 844, zFit = 1, fitX = 0, fitY = 0, availW = 0, availH = 0;
const view = { z: 1, x: 0, y: 0 };
let dirty = true, tick = 0, lastGood = 0, ready = false;

// ---------- layout ----------
function insets() { const s = getComputedStyle(document.getElementById('probe')); return [parseFloat(s.paddingTop) || 0, parseFloat(s.paddingRight) || 0, parseFloat(s.paddingBottom) || 0, parseFloat(s.paddingLeft) || 0]; }
function measure() {
  vw = window.innerWidth; vh = window.innerHeight;
  const [st, sr, sb, sl] = insets();
  top = st + 46; availW = vw - 16 - sl - sr; availH = vh - top - 12 - sb;
  const a = availW / availH;
  portrait = a < 1.12;
  let w, h;
  if (portrait) { w = 390; h = Math.round(390 * clamp(1 / a, 1.4, 2.3)); } else { h = Math.round(clamp(availH, 460, 820)); w = Math.round(h * clamp(a, 1.25, 2.3)); }
  zFit = Math.min(availW / w, availH / h);
  fitX = Math.round((sl + 8 + (availW - w * zFit) / 2) * DPR) / DPR; fitY = Math.round((top + (availH - h * zFit) / 2) * DPR) / DPR;
  canvas.width = Math.round(vw * DPR); canvas.height = Math.round(vh * DPR);
  const changed = w !== SW || h !== SH || !scene;
  SW = w; SH = h;
  return changed;
}
const levelZ = (l) => zFit * Math.pow(2, l / 2);
const levelOf = (z) => clamp(Math.round(2 * Math.log2(z / zFit)), 0, LMAX);

// ---------- spatial index of the scene ----------
const CELL = 48;
function buildIndex() {
  const nx = Math.ceil(SW / CELL), ny = Math.ceil(SH / CELL), cells = Array.from({ length: nx * ny }, () => []);
  scene.items.forEach((it, k) => {
    const x0 = clamp(Math.floor(it.x0 / CELL), 0, nx - 1), x1 = clamp(Math.floor(it.x1 / CELL), 0, nx - 1), y0 = clamp(Math.floor(it.y0 / CELL), 0, ny - 1), y1 = clamp(Math.floor(it.y1 / CELL), 0, ny - 1);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells[y * nx + x].push(k);
  });
  index = { nx, ny, cells, stamp: new Uint32Array(scene.items.length), n: 0 };
}
function query(x0, y0, x1, y1, z) {
  const { nx, ny, cells, stamp } = index, s = ++index.n, out = [];
  const cx0 = clamp(Math.floor(x0 / CELL), 0, nx - 1), cx1 = clamp(Math.floor(x1 / CELL), 0, nx - 1), cy0 = clamp(Math.floor(y0 / CELL), 0, ny - 1), cy1 = clamp(Math.floor(y1 / CELL), 0, ny - 1);
  for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) for (const k of cells[y * nx + x]) {
    if (stamp[k] === s) continue; stamp[k] = s;
    const it = scene.items[k];
    if (it.minZ <= z * 1.02 && it.x1 >= x0 && it.x0 <= x1 && it.y1 >= y0 && it.y0 <= y1) out.push(it);
  }
  return out.sort((a, b) => a.order - b.order);
}

// ---------- tiles ----------
const store = new Map(), pool = [];
let nCanvas = 0, job = null;
const CAP = (navigator.deviceMemory && navigator.deviceMemory <= 4) || /iPhone|iPad|Android/.test(navigator.userAgent) ? 56 : 90;
function getTile(l, i, j) { const key = l * 1e6 + i * 1000 + j; let t = store.get(key); if (!t) { t = { l, i, j, key, c: [null, null, null], used: 0, partial: false }; store.set(key, t); } return t; }
function newCanvas() { const c = pool.pop() || document.createElement('canvas'); c.width = TP; c.height = TP; nCanvas++; return c; }
function freeCanvas(c) { if (!c) return; nCanvas--; if (pool.length < 8) pool.push(c); else { c.width = c.height = 0; } }
function makeJob(tile, v) {
  const c = newCanvas(), g = c.getContext('2d'), Z = levelZ(tile.l), tw = TCSS / Z, x0 = tile.i * tw, y0 = tile.j * tw, s = Z * DPR;
  g.setTransform(s, 0, 0, s, -x0 * s, -y0 * s);
  return { tile, v, canvas: c, g, Z, x0, y0, x1: x0 + tw, y1: y0 + tw, items: query(x0 - 2, y0 - 2, x0 + tw + 2, y0 + tw + 2, Z), idx: 0 };
}
const perf = { n: 0, ms: 0, max: 0 };
function stepJob(jb, deadline, limit) {
  const t0 = performance.now();
  sk.begin(jb.g, jb.Z, jb.v, GRAIN / jb.Z, jb.x0 - PAD, jb.y0 - PAD, jb.x1 + PAD, jb.y1 + PAD);
  sk.only = 0; sk.tag = 0; sk.paperCol = null;
  const items = jb.items;
  while (jb.idx < items.length) {
    const it = items[jb.idx];
    if (it.order > limit) { jb.ms = (jb.ms || 0) + performance.now() - t0; return false; }
    sk.item(it.seed); it.draw(sk); jb.idx++;
    if ((jb.idx & 3) === 0 && performance.now() > deadline) break;
  }
  const dt = performance.now() - t0; jb.ms = (jb.ms || 0) + dt;
  if (jb.idx >= items.length) { perf.n++; perf.ms += jb.ms; perf.max = Math.max(perf.max, jb.ms); }
  return jb.idx >= items.length;
}
function visibleTiles(l) {
  const Z = levelZ(l), tw = TCSS / Z;
  const x0 = Math.max(0, -view.x / view.z), y0 = Math.max(0, -view.y / view.z), x1 = Math.min(SW, (vw - view.x) / view.z), y1 = Math.min(SH, (vh - view.y) / view.z);
  const out = [];
  if (x1 <= x0 || y1 <= y0) return out;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  for (let j = Math.floor(y0 / tw); j <= Math.floor((y1 - 1e-6) / tw); j++) for (let i = Math.floor(x0 / tw); i <= Math.floor((x1 - 1e-6) / tw); i++) out.push(getTile(l, i, j));
  out.sort((a, b) => Math.hypot((a.i + 0.5) * tw - cx, (a.j + 0.5) * tw - cy) - Math.hypot((b.i + 0.5) * tw - cx, (b.j + 0.5) * tw - cy));
  return out;
}
function nextJob() {
  const l = levelOf(view.z), vis = visibleTiles(l);
  for (let v = 0; v < (reduce ? 1 : 3); v++) for (const t of vis) if (!t.c[v]) return makeJob(t, v);
  return null;
}
function evict() {
  settled = NaN;
  if (store.size > 500) for (const t of store.values()) if (!t.c[0] && !t.c[1] && !t.c[2] && t !== job?.tile) store.delete(t.key);
  if (nCanvas <= CAP) return;
  const l = levelOf(view.z), vis = new Set(visibleTiles(l).map((t) => t.key));
  const cand = [...store.values()].filter((t) => !vis.has(t.key) && t !== job?.tile).sort((a, b) => a.used - b.used);
  for (const t of cand) {
    for (let v = 2; v >= 0; v--) { if (t.l === 0 && v === 0) continue; if (t.c[v]) { freeCanvas(t.c[v]); t.c[v] = null; } }
    if (t.l !== 0) store.delete(t.key);
    if (nCanvas <= CAP - 8) break;
  }
}
function resetTiles() {
  settled = NaN;
  for (const t of store.values()) for (let v = 0; v < 3; v++) freeCanvas(t.c[v]);
  store.clear(); if (job) { freeCanvas(job.canvas); job = null; }
}

// ---------- opening: the picture draws itself, outlines first, then the colouring-in ----------
let opening = null;
function startOpening() {
  const tiles = [];
  const tw = TCSS / zFit;
  for (let j = 0; j < Math.ceil(SH / tw); j++) for (let i = 0; i < Math.ceil(SW / tw); i++) tiles.push(getTile(0, i, j));
  const jobs = tiles.map((t) => { const jb = makeJob(t, 0); t.c[0] = jb.canvas; t.partial = true; return jb; });
  const N = scene.items.length;
  if (reduce) { opening = { phase: 2, t1: performance.now(), T2: 1, jobs, cur: 0, N, o: null }; return; }
  const o = document.createElement('canvas'); o.width = canvas.width; o.height = canvas.height;
  const og = o.getContext('2d');
  og.setTransform(zFit * DPR, 0, 0, zFit * DPR, fitX * DPR, fitY * DPR);
  opening = { phase: 1, t0: performance.now(), T1: 800, T2: 1500, jobs, cur: 0, N, o, og, ocur: 0, list: scene.items.filter((it) => it.minZ <= zFit * 1.02), fast: false };
}
function stepOpening(now) {
  const op = opening, deadline = now + 11;
  if (op.phase === 1) {
    const t = clamp((now - op.t0) / op.T1, 0, 1), target = op.fast ? op.list.length : Math.floor(op.list.length * (1 - (1 - t) * (1 - t)));
    sk.begin(op.og, zFit, 0, GRAIN / zFit, -1e9, -1e9, 1e9, 1e9); sk.only = 1; sk.tag = 0; sk.paperCol = null;
    while (op.ocur < target) { const it = op.list[op.ocur++]; sk.item(it.seed); it.draw(sk); if ((op.ocur & 7) === 0 && performance.now() > deadline) break; }
    sk.only = 0;
    if (op.ocur >= op.list.length && (t >= 1 || op.fast)) { op.phase = 2; op.t1 = now; }
    if (op.fast) { op.phase = 2; op.t1 = now; op.o = null; }
  } else {
    const p = op.fast ? 1 : clamp((now - op.t1) / op.T2, 0, 1), limit = p >= 1 ? op.N : Math.floor(op.N * (p * p * (3 - 2 * p) * 0.6 + p * 0.4));
    while (op.cur < limit && performance.now() < deadline) {
      op.cur = Math.min(limit, op.cur + 40);
      for (const jb of op.jobs) if (jb.idx < jb.items.length) stepJob(jb, Infinity, op.cur);
    }
    op.p = p;
    if (op.jobs.every((jb) => jb.idx >= jb.items.length)) {
      for (const jb of op.jobs) jb.tile.partial = false;
      opening = null; ready = true;
      requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; });
    }
  }
  dirty = true;
}

// ---------- painting the screen ----------
let paperPat = null;
function makePaper() {
  const g = getGrain(), c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d'), im = x.createImageData(256, 256);
  for (let i = 0; i < 65536; i++) { const s = 0.975 + 0.03 * g[i]; im.data[i * 4] = 251 * s; im.data[i * 4 + 1] = 246 * s; im.data[i * 4 + 2] = 234 * s; im.data[i * 4 + 3] = 255; }
  x.putImageData(im, 0, 0);
  paperPat = ctx.createPattern(c, 'repeat');
}
let bubble = null, wiggle = null;
function drawTileImg(c, l, i, j) {
  const tw = TCSS / levelZ(l), X0 = Math.round((view.x + i * tw * view.z) * DPR), Y0 = Math.round((view.y + j * tw * view.z) * DPR);
  const X1 = Math.round((view.x + (i + 1) * tw * view.z) * DPR), Y1 = Math.round((view.y + (j + 1) * tw * view.z) * DPR);
  ctx.drawImage(c, X0, Y0, X1 - X0, Y1 - Y0);
}
function draw(now) {
  const z = view.z, W = canvas.width, H = canvas.height, v = reduce ? 0 : tick % 3;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  // the fridge door
  const bg = ctx.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#edf1f3'); bg.addColorStop(0.55, '#e2e8ec'); bg.addColorStop(1, '#d6dde3');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  // the sheet
  const X0 = Math.round(view.x * DPR), Y0 = Math.round(view.y * DPR), X1 = Math.round((view.x + SW * z) * DPR), Y1 = Math.round((view.y + SH * z) * DPR), sd = z * DPR;
  ctx.fillStyle = 'rgba(70,80,100,.10)'; ctx.fillRect(X0 - 1 * sd, Y0 + 1 * sd, X1 - X0 + 4 * sd, Y1 - Y0 + 4 * sd);
  ctx.fillStyle = 'rgba(70,80,100,.13)'; ctx.fillRect(X0, Y0 + 1 * sd, X1 - X0 + 2 * sd, Y1 - Y0 + 1.5 * sd);
  paperPat.setTransform(new DOMMatrix([DPR, 0, 0, DPR, X0, Y0]));
  ctx.fillStyle = paperPat; ctx.fillRect(X0, Y0, X1 - X0, Y1 - Y0);
  ctx.save(); ctx.beginPath(); ctx.rect(X0, Y0, X1 - X0, Y1 - Y0); ctx.clip();
  // tiles of the level in use (with whatever coarser drawing we have underneath while they are made)
  const l = levelOf(z), vis = visibleTiles(l);
  let complete = true;
  for (const t of vis) {
    t.used = now;
    const c = t.c[v] || t.c[0];
    if (c) { drawTileImg(c, l, t.i, t.j); if (!t.c[0]) complete = false; continue; }
    complete = false;
    // fallback: the last complete level, or the base sheet
    const tw = TCSS / levelZ(l), wx0 = t.i * tw, wy0 = t.j * tw;
    for (const fl of lastGood !== l && lastGood !== 0 ? [lastGood, 0] : [0]) {
      const ftw = TCSS / levelZ(fl), list = [];
      let ok = true;
      for (let j = Math.floor(wy0 / ftw); j <= Math.floor((wy0 + tw - 1e-6) / ftw) && ok; j++) for (let i = Math.floor(wx0 / ftw); i <= Math.floor((wx0 + tw - 1e-6) / ftw); i++) {
        if (i * ftw >= SW || j * ftw >= SH) continue;
        const ft = store.get(fl * 1e6 + i * 1000 + j);
        if (!ft || !ft.c[0]) { ok = false; break; }
        list.push(ft);
      }
      if (!ok) continue;
      ctx.save(); ctx.beginPath();
      const cx0 = Math.round((view.x + wx0 * z) * DPR), cy0 = Math.round((view.y + wy0 * z) * DPR), cx1 = Math.round((view.x + (wx0 + tw) * z) * DPR), cy1 = Math.round((view.y + (wy0 + tw) * z) * DPR);
      ctx.rect(cx0, cy0, cx1 - cx0, cy1 - cy0); ctx.clip();
      for (const ft of list) { ft.used = now; drawTileImg(ft.c[fl === 0 ? 0 : v] || ft.c[0], fl, ft.i, ft.j); }
      ctx.restore();
      break;
    }
  }
  if (complete && !opening) lastGood = l;
  // the outline layer of the opening
  let liveA = 1;
  if (opening) {
    const op = opening;
    if (op.o) { const p = op.phase === 1 ? 0 : op.p || 0, a = 1 - clamp((p - 0.6) / 0.4, 0, 1); if (a > 0) { ctx.globalAlpha = a; ctx.drawImage(op.o, 0, 0); ctx.globalAlpha = 1; } }
    liveA = op.phase === 1 ? 0 : clamp(((op.p || 0) - 0.55) / 0.4, 0, 1);
  }
  // live things: smoke, sun rays, clouds, a hopping sheep, the train
  if (liveA > 0) {
    const s = z * DPR;
    ctx.setTransform(s, 0, 0, s, view.x * DPR, view.y * DPR);
    const wx0 = -view.x / z, wy0 = -view.y / z, wx1 = (vw - view.x) / z, wy1 = (vh - view.y) / z, tk = reduce ? 0 : tick;
    sk.begin(ctx, z, tk % 4, GRAIN / z, wx0 - PAD, wy0 - PAD, wx1 + PAD, wy1 + PAD); sk.only = 0; sk.tag = 0; sk.paperCol = PAPER;
    for (const sp of scene.sprites) {
      if (sp.minZ > z || sp.x1 < wx0 || sp.x0 > wx1 || sp.y1 < wy0 || sp.y0 > wy1) continue;
      sk.item(sp.seed); ctx.globalAlpha = liveA; sp.draw(sk, tk);
    }
    if (wiggle) {
      const t = (now - wiggle.t0) / 650, vv = wiggle.v;
      if (t >= 1) wiggle = null;
      else {
        const a = Math.sin(t * 20) * 0.16 * (1 - t), hop = Math.sin(Math.min(1, t * 2.2) * Math.PI) * vv.s * 0.5;
        ctx.globalAlpha = 1; ctx.fillStyle = PAPER; ctx.beginPath(); ctx.ellipse(vv.x, vv.y - vv.top * 0.42, vv.r + vv.s * 0.9, vv.top * 0.62 + vv.s * 0.5, 0, 0, 6.3); ctx.fill();
        ctx.save(); ctx.translate(vv.x, vv.y - hop); ctx.rotate(a); ctx.translate(-vv.x, -vv.y);
        sk.variant = tick % 3; vv.draw(sk); ctx.restore();
        dirty = true;
      }
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  // curled corner, tape
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const cs = (portrait ? 30 : 52) * sd;
  ctx.fillStyle = '#dfe5e9'; ctx.beginPath(); ctx.moveTo(X1 - cs, Y1 + 2); ctx.lineTo(X1 + 2 * sd + 2, Y1 - cs); ctx.lineTo(X1 + 4 * sd, Y1 + 5 * sd); ctx.closePath(); ctx.fill();
  const fx = X1 - cs * 0.78, fy = Y1 - cs * 0.78, fg = ctx.createLinearGradient(X1 - cs * 0.5, Y1 - cs * 0.5, fx, fy);
  fg.addColorStop(0, '#cfc8b4'); fg.addColorStop(0.25, '#efe8d6'); fg.addColorStop(1, '#fdfaf0');
  ctx.fillStyle = 'rgba(60,70,90,.16)'; ctx.beginPath(); ctx.moveTo(X1 - cs, Y1); ctx.lineTo(X1, Y1 - cs); ctx.lineTo(fx - 3 * sd, fy - 2 * sd); ctx.closePath(); ctx.fill();
  ctx.fillStyle = fg; ctx.beginPath(); ctx.moveTo(X1 - cs, Y1); ctx.lineTo(X1, Y1 - cs); ctx.quadraticCurveTo(X1 - cs * 0.5, Y1 - cs * 0.62, fx, fy); ctx.quadraticCurveTo(X1 - cs * 0.62, Y1 - cs * 0.5, X1 - cs, Y1); ctx.fill();
  const tape = (x, y, a) => { ctx.save(); ctx.translate(x, y); ctx.rotate(a); const w = (portrait ? 46 : 70) * sd, h = (portrait ? 14 : 21) * sd; ctx.fillStyle = 'rgba(60,70,90,.12)'; ctx.fillRect(-w / 2 + sd, -h / 2 + 1.5 * sd, w, h); ctx.fillStyle = 'rgba(255,233,150,.82)'; ctx.fillRect(-w / 2, -h / 2, w, h); ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(-w / 2, -h / 2, w, h * 0.3); ctx.restore(); };
  tape(X0 + 9 * sd, Y0 + 7 * sd, -0.72); tape(X1 - 9 * sd, Y0 + 7 * sd, 0.7);
  // speech bubble
  if (bubble) drawBubble(now);
}

const fmtAlt = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, '.') + ' m';
function drawBubble(now) {
  const v = bubble.v, z = view.z, t = clamp((now - bubble.t0) / 160, 0, 1);
  if (t < 1) dirty = true;
  const px = v.x * z + view.x, pyTop = (v.y - v.top) * z + view.y, pyBot = v.y * z + view.y;
  const cap = 13.5, capA = 11, pad = 10;
  const w = Math.max(bubble.name.w * cap, bubble.alt ? bubble.alt.w * capA : 0) + pad * 2, h = cap + (bubble.alt ? capA + 8 : 0) + pad * 2 - 2;
  const bx = clamp(px - w / 2, 8, vw - w - 8), above = pyTop - 16 - h > top - 30, by = above ? pyTop - 14 - h : pyBot + 16;
  const k = 0.6 + 0.4 * t * (2 - t), ax = clamp(px, bx + 14, bx + w - 14), ay = above ? by + h : by;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.translate(ax, ay); ctx.scale(k, k); ctx.translate(-ax, -ay);
  sk.begin(ctx, 1, tick % 3, GRAIN, -1e9, -1e9, 1e9, 1e9); sk.only = 0; sk.paperCol = PAPER; sk.item(4242);
  const r = 9, tip = above ? [px, pyTop - 3] : [px, pyBot + 4];
  const ring = above
    ? [bx + r, by, bx + w - r, by, bx + w, by + r, bx + w, by + h - r, bx + w - r, by + h, ax + 8, by + h, tip[0], tip[1], ax - 7, by + h, bx + r, by + h, bx, by + h - r, bx, by + r]
    : [bx + r, by, ax - 7, by, tip[0], tip[1], ax + 8, by, bx + w - r, by, bx + w, by + r, bx + w, by + h - r, bx + w - r, by + h, bx + r, by + h, bx, by + h - r, bx, by + r];
  ctx.globalAlpha = 1; ctx.fillStyle = 'rgba(60,50,70,.16)'; ctx.beginPath(); ctx.moveTo(ring[0] + 2, ring[1] + 3); for (let i = 2; i < ring.length; i += 2) ctx.lineTo(ring[i] + 2, ring[i + 1] + 3); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fffdf4'; ctx.beginPath(); ctx.moveTo(ring[0], ring[1]); for (let i = 2; i < ring.length; i += 2) ctx.lineTo(ring[i], ring[i + 1]); ctx.closePath(); ctx.fill();
  sk.line(ring, C.ink, 1.7, { passes: 2, close: true, wob: 0.7, over: 1, seg: 26 });
  drawText(sk, bubble.name, bx + (w - bubble.name.w * cap) / 2, by + pad + cap - 1, cap, v.pr >= 4 ? '#c8281e' : C.ink, 1.6, { passes: 2, wonk: 0.06 });
  if (bubble.alt) drawText(sk, bubble.alt, bx + (w - bubble.alt.w * capA) / 2, by + pad + cap + 8 + capA - 1, capA, C.river, 1.35, { passes: 1, wonk: 0.05 });
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
}

// ---------- view, gestures ----------
function clampView() {
  view.z = clamp(view.z, zFit * 0.82, zFit * 11.5);
  const w = SW * view.z, h = SH * view.z, [, sr, sb, sl] = insets();
  const ax0 = sl + 8, ax1 = vw - sr - 8, ay0 = top, ay1 = vh - sb - 12;
  view.x = w <= ax1 - ax0 ? ax0 + (ax1 - ax0 - w) / 2 : clamp(view.x, ax1 - w, ax0);
  view.y = h <= ay1 - ay0 ? ay0 + (ay1 - ay0 - h) / 2 : clamp(view.y, ay1 - h, ay0);
}
function zoomAt(px, py, f) { const z0 = view.z, z1 = clamp(z0 * f, zFit * 0.82, zFit * 11.5); view.x = px - ((px - view.x) / z0) * z1; view.y = py - ((py - view.y) / z0) * z1; view.z = z1; clampView(); dirty = true; }
const pts = new Map();
let lastMove = 0, vel = { x: 0, y: 0 }, inertia = false, anim = null, tap = null, lastTap = { t: 0, x: 0, y: 0 }, pinchD = 0, pinchC = null;
const busy = (now) => pts.size > 0 || inertia || anim || now - lastMove < 140;
function interrupt() { if (opening) opening.fast = true; }
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture?.(e.pointerId);
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  inertia = false; anim = null; vel.x = vel.y = 0;
  if (pts.size === 1) { tap = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false }; canvas.classList.add('drag'); }
  else { tap = null; const [a, b] = [...pts.values()]; pinchD = Math.hypot(a.x - b.x, a.y - b.y); pinchC = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
  e.preventDefault();
});
canvas.addEventListener('pointermove', (e) => {
  const p = pts.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  const now = performance.now();
  if (pts.size === 1) {
    if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 7) tap.moved = true;
    if (!tap || tap.moved) { interrupt(); view.x += dx; view.y += dy; clampView(); const dt = Math.max(4, now - lastMove); vel.x = vel.x * 0.5 + (dx / dt) * 8; vel.y = vel.y * 0.5 + (dy / dt) * 8; lastMove = now; dirty = true; }
  } else if (pts.size === 2) {
    interrupt();
    const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    view.x += cx - pinchC.x; view.y += cy - pinchC.y;
    if (pinchD > 0) zoomAt(cx, cy, d / pinchD);
    pinchD = d; pinchC = { x: cx, y: cy }; lastMove = now; dirty = true;
  }
});
const up = (e) => {
  if (!pts.has(e.pointerId)) return;
  pts.delete(e.pointerId);
  const now = performance.now();
  if (pts.size === 0) {
    canvas.classList.remove('drag');
    if (tap && !tap.moved && now - tap.t < 450) {
      if (now - lastTap.t < 320 && Math.hypot(tap.x - lastTap.x, tap.y - lastTap.y) < 34) { interrupt(); anim = { t0: now, d: 280, z0: view.z, z1: Math.min(zFit * 11.5, view.z * 2.2), px: tap.x, py: tap.y }; lastTap.t = 0; }
      else { lastTap = { t: now, x: tap.x, y: tap.y }; onTap(tap.x, tap.y); }
    } else if (now - lastMove < 60 && Math.hypot(vel.x, vel.y) > 1.2) inertia = true;
    tap = null;
  } else if (pts.size === 1) { tap = null; vel.x = vel.y = 0; }
  lastMove = now;
};
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); interrupt(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0016) * (e.deltaMode === 1 ? 30 : 1))); lastMove = performance.now(); }, { passive: false });
window.addEventListener('keydown', (e) => {
  const f = e.key === '+' || e.key === '=' ? 1.4 : e.key === '-' ? 1 / 1.4 : 0;
  if (f) { zoomAt(vw / 2, vh / 2, f); lastMove = performance.now(); }
  else if (e.key === 'Escape') { bubble = null; dirty = true; }
  else if (e.key.startsWith('Arrow')) { view.x += e.key === 'ArrowLeft' ? 60 : e.key === 'ArrowRight' ? -60 : 0; view.y += e.key === 'ArrowUp' ? 60 : e.key === 'ArrowDown' ? -60 : 0; clampView(); dirty = true; lastMove = performance.now(); }
});
document.addEventListener('gesturestart', (e) => e.preventDefault());
function onTap(px, py) {
  if (!scene || opening) return;
  const z = view.z, wx = (px - view.x) / z, wy = (py - view.y) / z;
  let best = null, bd = 1e9;
  for (const v of scene.villages) {
    if (v.minZ > z) continue;
    const r = Math.max(v.r * 1.1, 15 / z), d = Math.hypot(wx - v.x, (wy - (v.y - v.top * 0.4)) * 1.2);
    let hit = d < r ? d / r : 9;
    const lb = v.label;
    if (lb && lb.minZ <= z && wx > lb.box[0] - 3 / z && wx < lb.box[2] + 3 / z && wy > lb.box[1] - 3 / z && wy < lb.box[3] + 3 / z) hit = Math.min(hit, 0.5);
    hit -= v.pr * 0.08;
    if (hit < 1 && hit < bd) { bd = hit; best = v; }
  }
  if (best) {
    const now = performance.now();
    bubble = { v: best, t0: now, name: layout(best.p.n), alt: best.p.a ? layout(fmtAlt(best.p.a), false) : null };
    if (!reduce) wiggle = { v: best, t0: now };
  } else bubble = null;
  dirty = true;
}

// ---------- main loop ----------
function frame(now) {
  if (document.hidden) { running = false; return; }
  requestAnimationFrame(frame);
  if (!scene) return;
  if (anim) { const t = clamp((now - anim.t0) / anim.d, 0, 1), e = t * (2 - t), target = anim.z0 * Math.pow(anim.z1 / anim.z0, e); zoomAt(anim.px, anim.py, target / view.z); lastMove = now; if (t >= 1) anim = null; }
  if (inertia) { view.x += vel.x * 2; view.y += vel.y * 2; vel.x *= 0.93; vel.y *= 0.93; clampView(); dirty = true; lastMove = now; if (Math.hypot(vel.x, vel.y) < 0.12) inertia = false; }
  const tk = Math.floor(now / BOIL_MS);
  if (tk !== tick) { tick = tk; if (!reduce && !opening) dirty = true; }
  if (opening) stepOpening(now);
  else if (!busy(now)) {
    const deadline = now + 9;
    while (performance.now() < deadline) {
      if (!job) { const vk = view.z * 1e7 + view.x * 1e3 + view.y; if (vk === settled) break; job = nextJob(); if (!job) { settled = vk; break; } }
      if (job.tile.l !== levelOf(view.z)) { freeCanvas(job.canvas); job = null; continue; }
      if (stepJob(job, deadline, Infinity)) { const old = job.tile.c[job.v]; if (old) freeCanvas(old); job.tile.c[job.v] = job.canvas; job = null; dirty = true; evict(); }
    }
  }
  if (dirty) { dirty = false; draw(now); }
}
let running = false, settled = NaN;
function run() { if (!running) { running = true; requestAnimationFrame(frame); } }
document.addEventListener('visibilitychange', () => { if (!document.hidden) { dirty = true; run(); } });

function rebuild(first) {
  resetTiles();
  scene = buildScene(data, grid, SW, SH, portrait);
  buildIndex();
  view.z = zFit; view.x = fitX; view.y = fitY; lastGood = 0; bubble = null; wiggle = null;
  startOpening();
  if (!first && opening) opening.fast = true;
  dirty = true;
}
let rz = 0;
window.addEventListener('resize', () => {
  clearTimeout(rz);
  rz = setTimeout(() => {
    const oldFit = zFit, changed = measure();
    if (changed) rebuild(false);
    else { if (Math.abs(oldFit - zFit) > 1e-4) { resetTiles(); view.z = zFit; view.x = fitX; view.y = fitY; startOpening(); opening.fast = true; } clampView(); dirty = true; }
  }, 180);
});

// the information grid must be decoded exactly (no colour management)
async function decode(blob) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); } catch { try { return await createImageBitmap(blob); } catch { /* fall through */ } }
  }
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(blob); });
}

async function boot() {
  measure();
  makePaper();
  // a first frame: the empty sheet
  view.z = zFit; view.x = fitX; view.y = fitY;
  const base = new URL('.', import.meta.url);
  const [d, img] = await Promise.all([
    fetch(new URL('data.json', base)).then((r) => r.json()),
    fetch(new URL('grid.png', base)).then((r) => r.blob()).then(decode),
  ]);
  const c = document.createElement('canvas'); c.width = img.naturalWidth || img.width; c.height = img.naturalHeight || img.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  data = d; grid = g.getImageData(0, 0, c.width, c.height);
  rebuild(true);
  window.__ceres = { view, scene: () => scene, tap: (name) => { const v = scene.villages.find((q) => q.p.n === name); onTap(v.x * view.z + view.x, (v.y - v.top * 0.4) * view.z + view.y); return [v.x * view.z + view.x, v.y * view.z + view.y]; }, perf, stats: () => ({ labels: scene.villages.filter((q) => q.label.minZ <= view.z).length, perf: [perf.n, Math.round(perf.ms / Math.max(1, perf.n)), Math.round(perf.max)], canvases: nCanvas, tiles: store.size, items: scene.items.length, sprites: scene.sprites.length, ...scene.stats }), go: (z, wx, wy) => { view.z = z * zFit; view.x = vw / 2 - wx * view.z; view.y = vh / 2 - wy * view.z; clampView(); dirty = true; lastMove = performance.now(); }, zFit: () => zFit, bench: () => { const t = performance.now(); for (let i = 0; i < 30; i++) draw(performance.now()); return +((performance.now() - t) / 30).toFixed(2); } };
  run();
}
boot().catch((e) => { console.error(e); document.documentElement.dataset.ready = 'true'; });
