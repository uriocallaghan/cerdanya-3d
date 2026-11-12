// «Mapa de conte» — the viewer.
// No 3D and no WebGL: the valley is one big hand-drawn picture, and this file only moves it about.
// While a finger is down the picture is just blitted; when the hand rests, whatever is in view is
// redrawn crisply (ground tiles, ink lines and every little stamp) for the zoom it is seen at.
import { SPRITES, KIND, STAMP_Q, buildAtlas, drawStamps, drawInk, drawCloud, drawCartouche, drawCompass, drawBalloon, SERIF, rng } from './draw.js';

const canvas = document.getElementById('map');
const ctx = canvas.getContext('2d', { alpha: false });
const grain = document.getElementById('grain');
const DPR = Math.min(window.devicePixelRatio || 1, 2);
const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const INK = '#3b2d3d', PAPER = '#f8eed6', HALO = '#fff6dc';

let vw = 1, vh = 1;                 // viewport in device px
let z = 1, ox = 0, oy = 0;          // screen = world · z + o   (device px)
let zMin = 0.2, zMax = 6;
let bounds = { x0: 0, y0: 0, x1: 1, y1: 1 };
let M = null;                       // map.json
let stamps = null;                  // Uint16Array
let overview = null, overviewHalf = null;
const tiles = new Map();            // "x_y" → {img, ok}
let layers = { back: [], front: [] };
let selected = null;
let frame = 0, settleTimer = 0, laidOut = false;

// ------------------------------------------------------------------------------------------------
// things drawn by hand at runtime (clouds, title, compass…): each keeps a cached picture of itself
class Layer {
  constructor(x, y, w, h, paint, cap = 1500) { this.x = x; this.y = y; this.w = w; this.h = h; this.paint = paint; this.cap = cap; this.s = 0; this.c = null; this.x0 = x; this.y0 = y; this.move = null; }
  visible() { const X = this.x * z + ox, Y = this.y * z + oy; return X < vw && Y < vh && X + this.w * z > 0 && Y + this.h * z > 0; }
  wanted() { return Math.min(z, this.cap / Math.max(this.w, this.h)); }
  render() {
    const s = this.wanted(); if (this.c && Math.abs(Math.log(s / this.s)) < 0.12) return;
    this.s = s; this.c = makeCanvas(this.w * s, this.h * s);
    const g = this.c.getContext('2d'); g.scale(s, s); this.paint(g);
  }
  draw() {
    const X = this.x * z + ox, Y = this.y * z + oy, Wd = this.w * z, Hh = this.h * z;
    if (X > vw || Y > vh || X + Wd < 0 || Y + Hh < 0) return;
    if (!this.c) this.render();
    ctx.drawImage(this.c, X, Y, Wd, Hh);
  }
}

function layout() {
  const W = M.w, H = M.h, a = vw / vh, old = { cx: (vw / 2 - ox) / z, cy: (vh / 2 - oy) / z, rel: z / zMin, had: laidOut };
  laidOut = true;
  let BW, BH, sky, bot;
  const portrait = a < 1.05;
  if (portrait) {
    BW = W + 20; BH = BW / a; bot = clamp(BH * 0.27, 430, 1400); sky = BH - H - bot;
    if (sky < 320) { sky = 320; bot = BH - H - sky; }
  } else {
    sky = a > 1.75 ? 250 : 400; bot = a > 1.75 ? 110 : 150; BH = H + sky + bot; BW = BH * a;
    if (BW < W + 100) { BW = W + 40; BH = BW / a; const extra = BH - (H + sky + bot); sky += extra * 0.6; bot += extra * 0.4; }
  }
  bounds = { x0: W / 2 - BW / 2, x1: W / 2 + BW / 2, y0: -sky, y1: H + bot };
  zMin = vw / BW; zMax = Math.max(zMin * 4, 2.4 * DPR);

  // --- the sky's company: towering cumulus behind the mountains, small ones adrift ----------------
  const back = [], front = [], r = rng(portrait ? 5 : 9);
  // big ones stand behind the land and melt into the paper at their foot; small ones float free
  const cloud = (cx, base, w, h, seed, opt) => {
    const pad = 40;
    back.push(new Layer(cx - w / 2 - pad, base - h - pad, w + pad * 2, h + pad * 2, (g) => {
      g.translate(w / 2 + pad, h + pad); drawCloud(g, w, h, seed, opt);
      if (opt && opt.lobes) return;
      const f = g.createLinearGradient(0, -Math.min(h * 0.34, 330), 0, 0); f.addColorStop(0, 'rgba(0,0,0,0)'); f.addColorStop(0.85, 'rgba(0,0,0,1)');
      g.globalCompositeOperation = 'destination-out'; g.fillStyle = f; g.fillRect(-w, -Math.min(h * 0.34, 330), w * 2, h);
    }));
    // the small ones drift with the wind, and come round again
    if (opt && opt.lobes) { const L = back[back.length - 1], speed = 5 + (seed % 5) * 1.3, span = BW + w + 200; L.move = (t) => { L.x = bounds.x0 - w - 100 + ((((L.x0 - bounds.x0 + w + 100 + t * speed) % span) + span) % span); }; }
  };
  if (portrait) {
    cloud(330, 700, 1500, Math.min(1500, sky * 0.62 + 600), 3, { towers: 2 });
    cloud(1720, 430, 1350, Math.min(1150, sky * 0.42 + 420), 5, { towers: 2 });
    cloud(1010, 250, 700, 430, 11, { towers: 1 });
    cloud(1480, -sky * 0.66, 560, 230, 21, { lobes: 14 });
    cloud(1640, -sky * 0.9, 400, 165, 22, { lobes: 12 });
    cloud(900, -sky * 0.5, 330, 130, 23, { lobes: 10 });
  } else {
    const n = Math.max(4, Math.round(BW / 640));
    for (let i = 0; i < n; i++) {
      const cx = bounds.x0 + (BW * (i + 0.5 + (r() - 0.5) * 0.4)) / n, w = 760 + r() * 520, left = cx < 760;
      cloud(cx, (left ? 620 : 360) + r() * 120, w, Math.min(w * 1.05, (i % 2 ? 0.55 : 0.9) * (sky * 0.8 + 260) + (left ? 300 : 0)), 30 + i * 7, { towers: 1 + (i % 2) });
    }
    cloud(bounds.x0 + BW * 0.3, -sky * 0.62, 420, 170, 21, { lobes: 12 });
    cloud(bounds.x0 + BW * 0.74, -sky * 0.8, 360, 140, 22, { lobes: 10 });
  }
  // birds
  back.push(new Layer(1050, -Math.min(sky * 0.5, 620), 260, 120, (g) => {
    g.strokeStyle = '#4a5a8c'; g.lineWidth = 2.6; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const [x, y, s] of [[30, 60, 1], [80, 30, 0.8], [130, 70, 0.9], [190, 40, 0.7], [220, 85, 0.6]]) { g.beginPath(); g.moveTo(x - 11 * s, y - 3 * s); g.quadraticCurveTo(x - 5 * s, y - 9 * s, x, y); g.quadraticCurveTo(x + 5 * s, y - 9 * s, x + 12 * s, y - 4 * s); g.stroke(); }
  }));

  // --- balloons over the plain -------------------------------------------------------------------
  const pc = M.places.find((p) => p.p === 4) || { x: W * 0.6, y: H * 0.55 };
  const balloon = (x, y, rad, c1, c2) => {
    const L = new Layer(x - rad * 1.4, y - rad * 3.5, rad * 2.8, rad * 3.7, (g) => { g.translate(rad * 1.4, rad * 3.5); drawBalloon(g, rad, c1, c2); }, 700);
    L.move = (t) => { L.x = L.x0 + Math.sin(t * 0.045 + rad) * 70; L.y = L.y0 + Math.sin(t * 0.5 + rad * 2) * 5; };
    front.push(L);
  };
  balloon(pc.x + 120, pc.y - 250, 21, '#e8534a', '#ffe36a');
  balloon(pc.x - 250, pc.y - 150, 14, '#4f8fd8', '#fff6dc');

  // --- a meadow in the foreground ------------------------------------------------------------------
  const fh = portrait ? Math.min(bot * 0.46, 520) : bot * 0.55 + 70, fy = bounds.y1 - fh;
  front.push(new Layer(bounds.x0, fy - 160, BW, fh + 160, (g) => drawForeground(g, BW, fh, 160, portrait), 2600));

  // --- title and compass --------------------------------------------------------------------------
  const u = portrait ? (BW * 0.74) / 368 : 1.9, cw = 372 * u, chh = 110 * u;
  const tx = portrait ? W / 2 : W - 290, ty = portrait ? H + Math.max(chh * 0.5 - 30, (bot - fh) * 0.5 - 20) : H - 105;
  front.push(new Layer(tx - cw / 2, ty - chh / 2, cw, chh, (g) => { g.translate(cw / 2, chh / 2 - 6 * u); drawCartouche(g, u, 'La Cerdanya', 'MAPA DE CONTE · PIRINEUS'); }, 2400));
  const cr = portrait ? 122 : 105, cx = portrait ? W - 250 : 125, cy = portrait ? H - 120 : H - 130;
  front.push(new Layer(cx - cr * 1.3, cy - cr * 1.6, cr * 2.6, cr * 2.9, (g) => { g.translate(cr * 1.3, cr * 1.6); drawCompass(g, cr); }, 900));
  layers = { back, front, skyTop: -sky, keepOut: [[tx - cw / 2, ty - chh / 2, tx + cw / 2, ty + chh / 2], [cx - cr * 1.1, cy - cr * 1.5, cx + cr * 1.1, cy + cr * 1.1]] };

  if (old.had) { z = clamp(zMin * old.rel, zMin, zMax); ox = vw / 2 - old.cx * z; oy = vh / 2 - old.cy * z; }
  else { z = zMin; ox = -bounds.x0 * z; oy = -bounds.y0 * z; }
  clampView();
}

function drawForeground(g, BW, fh, lift, portrait) {
  const r = rng(12), base = lift;
  const hill = (amp, off, fill, seed) => {
    const rr = rng(seed); const p1 = rr() * 6, p2 = rr() * 6;
    g.beginPath(); g.moveTo(0, base + fh + 5);
    for (let i = 0; i <= 80; i++) { const x = (BW * i) / 80, t = i / 80; g.lineTo(x, base + off + amp * (Math.sin(t * 5.2 + p1) * 0.5 + Math.sin(t * 11 + p2) * 0.18) + amp * 0.9 * Math.pow(Math.abs(t - 0.5) * 2, 2) * -1); }
    g.lineTo(BW, base + fh + 5); g.closePath(); g.fillStyle = fill; g.fill();
  };
  hill(fh * 0.16, fh * 0.34, '#bcd96a', 1);
  // brush dabs on the far hill
  g.fillStyle = '#a8cf60'; for (let i = 0; i < 26; i++) { const x = r() * BW, y = base + fh * (0.5 + r() * 0.2); g.beginPath(); g.ellipse(x, y, 40 + r() * 90, 6 + r() * 8, 0, 0, 6.2832); g.fill(); }
  const stamp = (name, x, y, s) => { g.save(); g.translate(x, y); g.scale(s, s); SPRITES[KIND[name]].draw(g); g.restore(); };
  const things = [];
  const k = portrait ? 1 : 0.62;
  // firs gathering at both sides, thinning towards the middle
  for (let i = 0; i < (portrait ? 46 : 60); i++) {
    const side = r() < 0.5 ? -1 : 1, d = Math.pow(r(), 1.7) * 0.42, x = BW * (0.5 + side * (0.5 - d)), y = base + fh * (0.42 + r() * 0.5) - d * fh * 0.25;
    things.push([y, () => stamp(`fir${Math.floor(r() * 3)}${y > base + fh * 0.75 ? 1 : 0}`, x, y, (9 + r() * 7 + (y - base) / fh * 9) * k)]);
  }
  for (let i = 0; i < 9; i++) { const x = BW * (0.18 + r() * 0.64), y = base + fh * (0.5 + r() * 0.3); things.push([y, () => stamp(`tree${i % 2}0`, x, y, (7 + r() * 5) * k)]); }
  for (let i = 0; i < 7; i++) { const x = BW * (0.22 + r() * 0.56), y = base + fh * (0.56 + r() * 0.3); things.push([y, () => stamp(`cow${i % 2}${i % 3 ? 0 : 1}`, x, y, (6 + r() * 3) * k)]); }
  for (let i = 0; i < 9; i++) { const x = BW * (0.3 + r() * 0.4), y = base + fh * (0.5 + r() * 0.14); things.push([y, () => stamp(`sheep${i % 2}0`, x, y, (5 + r() * 2) * k)]); }
  hill(fh * 0.12, fh * 0.6, '#8fc65a', 2);
  g.fillStyle = '#7dba55'; for (let i = 0; i < 30; i++) { const x = r() * BW, y = base + fh * (0.74 + r() * 0.26); g.beginPath(); g.ellipse(x, y, 50 + r() * 110, 7 + r() * 9, 0, 0, 6.2832); g.fill(); }
  for (let i = 0; i < (portrait ? 150 : 110); i++) { const x = r() * BW, y = base + fh * (0.5 + r() * 0.5); things.push([y, () => stamp(`flowers${Math.floor(r() * 5)}`, x, y, (5 + r() * 5 + (y - base) / fh * 5) * k)]); }
  things.sort((a, b) => a[0] - b[0]).forEach((t) => t[1]());
}

// ------------------------------------------------------------------------------------------------
// view
function clampView() {
  z = clamp(z, zMin, zMax);
  const minX = vw - bounds.x1 * z, maxX = -bounds.x0 * z, minY = vh - bounds.y1 * z, maxY = -bounds.y0 * z;
  ox = minX > maxX ? (minX + maxX) / 2 : clamp(ox, minX, maxX);
  oy = minY > maxY ? (minY + maxY) / 2 : clamp(oy, minY, maxY);
}
function invalidate() { if (!frame) frame = requestAnimationFrame(render); }
function moved() {
  clampView(); invalidate();
  if (job && Math.abs(job.z - z) > 1e-4) job = null;          // a zoom makes a running redraw useless; a pan does not
  clearTimeout(settleTimer); settleTimer = setTimeout(settle, 140);
  // dragging past the edge of what was drawn crisply: start the next piece without waiting for the hand to stop
  if (!job && detail && Math.abs(detail.z - z) < 1e-4 && !covers(detail) && performance.now() - lastJob > 220) settle();
}
function zoomAbout(px, py, factor) {
  const nz = clamp(z * factor, zMin, zMax), k = nz / z;
  ox = px - (px - ox) * k; oy = py - (py - oy) * k; z = nz; labelsFor(z); moved();
}

// ------------------------------------------------------------------------------------------------
// the crisp redraw of what is in view, done in slices so a new gesture never waits for it
let detail = null, job = null, lastJob = 0;
// does this drawn window hold all the land that is in view at the current zoom?
const covers = (d) => Math.abs(d.z - z) < 1e-4 && d.wx0 <= clamp(-ox / z, 0, M.w) + 0.5 && d.wx1 >= clamp((vw - ox) / z, 0, M.w) - 0.5 && d.wy0 <= clamp(-oy / z, 0, M.h) + 0.5 && d.wy1 >= clamp((vh - oy) / z, 0, M.h) - 0.5;
function tile(tx, ty) {
  const key = `${tx}_${ty}`; let t = tiles.get(key);
  if (!t) {
    t = { img: new Image(), ok: false, bad: false }; tiles.set(key, t);
    t.img.decoding = 'async';
    t.img.onload = () => { t.ok = true; if (job && job.waiting) { job = null; settle(); } };
    t.img.onerror = () => { t.bad = true; if (job && job.waiting) { job = null; settle(); } };
    t.img.src = new URL(`art/g/${key}.webp`, import.meta.url).href;
  }
  return t;
}
function settle() {
  layers.back.forEach((l) => l.render()); layers.front.forEach((l) => l.render());
  if (z <= 1.02) { detail = null; job = null; invalidate(); return; }
  // world window: the viewport plus a margin, clipped to the land
  const budget = (DPR > 1.5 ? 5.2 : 7) * 1e6, mgn = clamp(Math.sqrt(budget / (vw * vh)) - 1, 0.06, 0.35) / 2;
  const wx0 = clamp((-ox - vw * mgn) / z, 0, M.w), wx1 = clamp((vw * (1 + mgn) - ox) / z, 0, M.w), wy0 = clamp((-oy - vh * mgn) / z, 0, M.h), wy1 = clamp((vh * (1 + mgn) - oy) / z, 0, M.h);
  if (wx1 - wx0 < 1 || wy1 - wy0 < 1) { detail = null; job = null; invalidate(); return; }
  if ((detail && covers(detail)) || (job && !job.waiting && covers(job))) return;
  const TS = M.tile / M.groundScale, need = [];
  let waiting = false;
  for (let ty = Math.floor(wy0 / TS); ty * TS < wy1; ty++) for (let tx = Math.floor(wx0 / TS); tx * TS < wx1; tx++) { const t = tile(tx, ty); if (!t.ok && !t.bad) waiting = true; need.push([tx, ty, t]); }
  const j = (job = { z, wx0, wy0, wx1, wy1, need, waiting, phase: 0, i: 0, c: null }); lastJob = performance.now();
  if (!waiting) requestAnimationFrame(() => stepJob(j));
}
function lowerBound(yq) { let lo = 0, hi = stamps.length / 3; while (lo < hi) { const m = (lo + hi) >> 1; if (stamps[m * 3 + 1] < yq) lo = m + 1; else hi = m; } return lo; }
let atlas = null;
function stepJob(j) {
  if (job !== j || j.waiting) return;
  const t0 = performance.now(), TS = M.tile / M.groundScale, slice = pointers.size || coast || anim ? 4 : 8;
  if (j.phase === 0) {
    j.c = makeCanvas((j.wx1 - j.wx0) * j.z, (j.wy1 - j.wy0) * j.z); j.g = j.c.getContext('2d');
    j.tx = -j.wx0 * j.z; j.ty = -j.wy0 * j.z;
    j.g.imageSmoothingQuality = 'high';
    for (const [tx, ty, t] of j.need) if (t.ok) {
      // whole-pixel edges, so neighbouring tiles meet without a seam
      const x0 = Math.round(tx * TS * j.z + j.tx), y0 = Math.round(ty * TS * j.z + j.ty), x1 = Math.round((tx * TS + t.img.naturalWidth / M.groundScale) * j.z + j.tx), y1 = Math.round((ty * TS + t.img.naturalHeight / M.groundScale) * j.z + j.ty);
      j.g.drawImage(t.img, x0, y0, x1 - x0, y1 - y0);
    }
    drawInk(j.g, M.lines, j.z, j.tx, j.ty, j.wx0 - 4, j.wy0 - 4, j.wx1 + 4, j.wy1 + 4);
    if (!atlas || Math.abs(atlas.scale - j.z) > 1e-3) atlas = buildAtlas(makeCanvas, j.z);
    j.i = lowerBound((j.wy0 - 3) * STAMP_Q); j.end = lowerBound((j.wy1 + 16) * STAMP_Q); j.phase = 1;
  }
  if (j.phase === 1) {
    while (j.i < j.end && performance.now() - t0 < slice) { const to = Math.min(j.end, j.i + 1500); drawStamps(j.g, atlas, stamps, j.i, to, j.z, j.tx, j.ty, j.wx0 - 10, j.wx1 + 10); j.i = to; }
    if (j.i >= j.end) j.phase = 2;
  }
  if (j.phase === 2) {
    for (const p of M.puffs) {
      if (p.x + p.w / 2 < j.wx0 || p.x - p.w / 2 > j.wx1 || p.y < j.wy0 || p.y - p.h > j.wy1) continue;
      j.g.save(); j.g.translate(p.x * j.z + j.tx, p.y * j.z + j.ty); j.g.scale(j.z, j.z); drawCloud(j.g, p.w, p.h, p.s, { lobes: 12 }); j.g.restore();
    }
    detail = j; job = null; j.g = null; invalidate();
    // keep only the ground tiles used lately (decoded tiles are heavy on a phone)
    const now = performance.now(); for (const [, , t] of j.need) t.used = now;
    if (tiles.size > 9) [...tiles.entries()].sort((a, b) => (a[1].used || 0) - (b[1].used || 0)).slice(0, tiles.size - 9).forEach(([k, t]) => { t.img.onload = t.img.onerror = null; t.img.src = ''; tiles.delete(k); });
    return;
  }
  requestAnimationFrame(() => stepJob(j));
}

// ------------------------------------------------------------------------------------------------
// names
const labels = [];
const fmtAlt = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
function makeLabel(text, font, sizeCss, fill, sub, track = 0.035) {
  const s = sizeCss * DPR, m = makeCanvas(4, 4).getContext('2d');
  m.font = `${font} ${s}px ${SERIF}`; if ('letterSpacing' in m) m.letterSpacing = `${track * s}px`;
  const w = Math.ceil(m.measureText(text).width + s * 0.9), subS = s * 0.78, h = Math.ceil(s * 1.5 + (sub ? subS * 1.1 : 0));
  const c = makeCanvas(w, h), g = c.getContext('2d');
  g.font = m.font; if ('letterSpacing' in g) g.letterSpacing = m.letterSpacing; g.textBaseline = 'alphabetic'; g.textAlign = 'center'; g.lineJoin = 'round';
  g.strokeStyle = HALO; g.lineWidth = Math.max(2.5, s * 0.3); g.strokeText(text, w / 2, s * 1.08); g.fillStyle = fill; g.fillText(text, w / 2, s * 1.08);
  if (sub) { g.font = `italic 500 ${subS}px ${SERIF}`; g.lineWidth = Math.max(2, subS * 0.3); g.strokeText(sub, w / 2, s * 1.1 + subS * 1.02); g.fillText(sub, w / 2, s * 1.1 + subS * 1.02); }
  return c;
}
function buildLabels() {
  labels.length = 0;
  const coarse = matchMedia('(pointer: coarse)').matches || vw / DPR < 700, k = coarse ? 1 : 1.14;
  for (const p of M.places) {
    const st = p.p === 4 ? ['italic 700', 16 * k, '#7a241f'] : p.p === 3 ? ['italic 700', 13 * k, INK] : p.p === 2 ? ['italic 600', 11.5 * k, INK] : ['italic 500', 11 * k, '#4d3f52'];
    labels.push({ place: p, x: p.x, y: p.y - 2, r: p.r, rank: p.p * 10 + (p.a ? 0 : 0), minRel: p.p >= 2 ? 0 : 2.9, c: makeLabel(p.n, st[0], st[1], st[2]), sel: null, st, alpha: 0, show: false, dx: 0, dy: 0 });
  }
  for (const p of M.peaks) labels.push({ peak: p, x: p.x, y: p.y, r: 3, rank: 25, minRel: 0, c: makeLabel(p.n, 'italic 600', 10.5 * k, '#514a80', `${fmtAlt(p.a)} m`), alpha: 0, show: false, dx: 0, dy: 0 });
  for (const p of M.areas || []) labels.push({ area: p, x: p.x, y: p.y, r: 2, rank: 15, minRel: 1.5, c: makeLabel(p.n.toUpperCase(), '600', 9.5 * k, '#48584a', null, 0.28), alpha: 0, show: false, dx: 0, dy: 0 });
  labels.sort((a, b) => b.rank - a.rank);
}
// which names fit at this zoom, and on which side of their village. Depends on zoom only, so panning never reshuffles them.
let labelZ = 0;
function labelsFor(zz) {
  if (Math.abs(Math.log(zz / (labelZ || 1e-9))) < 0.02) return; labelZ = zz;
  const rel = zz / zMin, pad = (rel < 1.6 ? 9 : 4) * DPR, kept = layers.keepOut.map((k) => k.map((v) => v * zz));
  const xa = bounds.x0 * zz + 4 * DPR, xb = bounds.x1 * zz - 4 * DPR;
  for (const l of labels) {
    l.show = false; if (rel < l.minRel) continue;
    const w = l.c.width, h = l.c.height, ax = l.x * zz, ay = l.y * zz, rx = l.r * zz * 0.95 + 3 * DPR, up = (l.peak ? 6 : l.r * 0.62 + 9) * zz, dn = l.r * 0.62 * zz + 2 * DPR;
    const cands = l.area ? [[ax - w / 2, ay - h / 2]] : l.peak ? [[ax - w / 2, ay - up - h]] : [[ax + rx, ay - h * 0.62], [ax - rx - w, ay - h * 0.62], [ax - w / 2, ay + dn - h * 0.12], [ax - w / 2, ay - up - h * 0.9]];
    for (const [x, y] of cands) {
      let hit = x < xa || x + w > xb;
      if (!hit) for (const k of kept) if (x < k[2] + pad && x + w + pad > k[0] && y < k[3] && y + h > k[1]) { hit = true; break; }
      if (hit) continue;
      kept.push([x, y + h * 0.18, x + w, y + h * 0.86]); l.show = true; l.dx = x - ax; l.dy = y - ay; break;
    }
  }
}
function drawLabels() {
  let fading = false;
  for (const l of labels) {
    const target = l.show ? 1 : 0;
    if (l.alpha !== target) { l.alpha = clamp(l.alpha + (target ? 0.12 : -0.2), 0, 1); fading = true; }
    if (l.alpha <= 0) continue;
    const x = Math.round(l.x * z + ox + l.dx), y = Math.round(l.y * z + oy + l.dy), c = selected && selected === l.place && l.sel ? l.sel : l.c;
    if (x > vw || y > vh || x + c.width < 0 || y + c.height < 0) continue;
    ctx.globalAlpha = l.alpha; ctx.drawImage(c, x, y); l.sx = x; l.sy = y;
  }
  ctx.globalAlpha = 1;
  // the river's name, set along its course
  if (M.river && z / zMin > 1.25) {
    const n = M.river.length, i0 = Math.floor(n * 0.58), a = M.river[i0], b = M.river[Math.min(n - 1, i0 + 14)];
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), flip = Math.abs(ang) > Math.PI / 2;
    ctx.save(); ctx.translate(((a[0] + b[0]) / 2) * z + ox, ((a[1] + b[1]) / 2) * z + oy); ctx.rotate(flip ? ang + Math.PI : ang);
    ctx.font = `italic 600 ${12.5 * DPR}px ${SERIF}`; if ('letterSpacing' in ctx) ctx.letterSpacing = `${2.2 * DPR}px`;
    ctx.textAlign = 'center'; ctx.lineJoin = 'round'; ctx.strokeStyle = HALO; ctx.lineWidth = 3.4 * DPR; ctx.strokeText('el Segre', 0, -5 * DPR); ctx.fillStyle = '#2f6fb0'; ctx.fillText('el Segre', 0, -5 * DPR);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    ctx.restore();
  }
  if (selected) drawTag(selected);
  if (fading) invalidate();
}
// a little paper tag with the height of the village
function drawTag(p) {
  const s = DPR, x = p.x * z + ox, y = (p.y - p.r * 0.62 - 7) * z + oy - 8 * s;
  if (x < -20 * s || x > vw + 20 * s || y < 30 * s || y > vh + 60 * s) return;      // its village has left the page
  const l1 = p.n, l2 = `${p.e ? '≈ ' : ''}${fmtAlt(p.a)} m`, l3 = p.m && p.m !== p.n ? p.m : '';
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.font = `italic 700 ${15 * s}px ${SERIF}`; let w = ctx.measureText(l1).width;
  ctx.font = `600 ${13 * s}px ${SERIF}`; w = Math.max(w, ctx.measureText(l2).width);
  if (l3) { ctx.font = `italic 500 ${11 * s}px ${SERIF}`; w = Math.max(w, ctx.measureText(l3).width); }
  w += 26 * s; const h = (l3 ? 60 : 46) * s, bx = clamp(x - w / 2, 6 * s, vw - w - 6 * s), by = Math.max(6 * s, y - h - 9 * s), px = clamp(x, bx + 12 * s, bx + w - 12 * s);
  const shape = (dx, dy) => { ctx.beginPath(); ctx.moveTo(bx + dx + 3 * s, by + dy + 1.5 * s); ctx.lineTo(bx + w + dx - 2 * s, by + dy); ctx.lineTo(bx + w + dx, by + h + dy - 2 * s); ctx.lineTo(px + 7 * s + dx, by + h + dy); ctx.lineTo(px + dx, by + h + 9 * s + dy); ctx.lineTo(px - 7 * s + dx, by + h + dy); ctx.lineTo(bx + dx + 1.5 * s, by + h + dy - 1 * s); ctx.closePath(); };
  shape(2.5 * s, 3.5 * s); ctx.fillStyle = 'rgba(74,80,150,0.28)'; ctx.fill();
  shape(0, 0); ctx.fillStyle = '#fff6dc'; ctx.fill(); ctx.strokeStyle = '#43364a'; ctx.lineWidth = 1.4 * s; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.fillStyle = '#7a241f'; ctx.font = `italic 700 ${15 * s}px ${SERIF}`; ctx.fillText(l1, bx + w / 2, by + 19 * s);
  ctx.fillStyle = INK; ctx.font = `600 ${13 * s}px ${SERIF}`; ctx.fillText(l2, bx + w / 2, by + 36 * s);
  if (l3) { ctx.font = `italic 500 ${11 * s}px ${SERIF}`; ctx.fillStyle = '#6a5a68'; ctx.fillText(l3, bx + w / 2, by + 51 * s); }
  ctx.restore();
}

// ------------------------------------------------------------------------------------------------
// one frame: sky, clouds, the land, the foreground, the names
function render() {
  frame = 0; if (!M || !overview) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
  const yTop = layers.skyTop * z + oy, yHor = 330 * z + oy, sky = ctx.createLinearGradient(0, yTop, 0, yHor);
  const span = 330 - layers.skyTop, at = (wy) => clamp((wy - layers.skyTop) / span, 0, 1);
  sky.addColorStop(0, '#3f8fe0'); sky.addColorStop(at(-span * 0.45), '#62a8ec'); sky.addColorStop(at(-170), '#a3cff5'); sky.addColorStop(at(20), '#d6eaf7'); sky.addColorStop(1, PAPER);
  ctx.fillStyle = sky; ctx.fillRect(0, 0, vw, vh);
  for (const l of layers.back) l.draw();
  // the land
  const X = ox, Y = oy, Wd = M.w * z, Hh = M.h * z, src = z <= 0.52 && overviewHalf ? overviewHalf : overview;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = z < 1 ? 'high' : 'medium';
  if (detail && z > 1.02) {
    const dx = detail.wx0 * z + ox, dy = detail.wy0 * z + oy, dw = (detail.wx1 - detail.wx0) * z, dh = (detail.wy1 - detail.wy0) * z;
    if (dx > 0 || dy > 0 || dx + dw < vw || dy + dh < vh) { ctx.save(); ctx.beginPath(); ctx.rect(0, 0, vw, vh); ctx.rect(dx + 0.5, dy + 0.5, dw - 1, dh - 1); ctx.clip('evenodd'); ctx.drawImage(src, X, Y, Wd, Hh); ctx.restore(); }
    ctx.drawImage(detail.c, dx, dy, dw, dh);
  } else ctx.drawImage(src, X, Y, Wd, Hh);
  for (const l of layers.front) l.draw();
  drawLabels();
  grain.style.backgroundPosition = `${(ox / DPR).toFixed(1)}px ${(oy / DPR).toFixed(1)}px`;
  if (!document.documentElement.dataset.ready) document.documentElement.dataset.ready = 'true';
}

// ------------------------------------------------------------------------------------------------
// hands: one finger drags (and coasts), two fingers pinch about their midpoint, double tap zooms
const pointers = new Map();
let pinch = null, track = [], coast = 0, anim = 0, lastTap = { t: 0, x: 0, y: 0, sel: null }, down = null;
const stopMotion = () => { cancelAnimationFrame(coast); coast = 0; cancelAnimationFrame(anim); anim = 0; };
const pos = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * DPR, (e.clientY - r.top) * DPR]; };
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ } stopMotion();
  const [x, y] = pos(e); pointers.set(e.pointerId, { x, y });
  if (pointers.size === 1) { down = { x, y, t: performance.now(), moved: false }; track = [[performance.now(), x, y]]; canvas.classList.add('dragging'); }
  else if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; if (down) down.moved = true; }
  e.preventDefault();
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId); if (!p) return;
  const [x, y] = pos(e);
  if (pointers.size === 1) {
    ox += x - p.x; oy += y - p.y; p.x = x; p.y = y;
    if (down && Math.hypot(x - down.x, y - down.y) > 6 * DPR) down.moved = true;
    const now = performance.now(); track.push([now, x, y]); while (track.length > 2 && now - track[0][0] > 90) track.shift();
    moved();
  } else if (pointers.size === 2 && pinch) {
    p.x = x; p.y = y;
    const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    ox += mx - pinch.mx; oy += my - pinch.my;
    zoomAbout(mx, my, d / pinch.d);
    pinch.d = d; pinch.mx = mx; pinch.my = my;
  }
});
function release(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (pointers.size === 1) { pinch = null; track = []; const p = [...pointers.values()][0]; track.push([performance.now(), p.x, p.y]); return; }
  if (pointers.size > 0) return;
  canvas.classList.remove('dragging'); pinch = null;
  const now = performance.now(), [x, y] = pos(e);
  if (down && !down.moved && now - down.t < 450 && e.type === 'pointerup') {
    if (now - lastTap.t < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 30 * DPR) { lastTap.t = 0; selected = lastTap.sel; animateZoom(x, y, z >= zMax * 0.98 ? zMin / z : 2.2); }
    else { lastTap = { t: now, x, y, sel: selected }; tap(x, y); }
    down = null; return;
  }
  down = null;
  // coast on with the speed of the last few moments
  if (track.length >= 2) {
    const a = track[0], b = track[track.length - 1], dt = b[0] - a[0];
    if (dt > 8 && now - b[0] < 60) {
      let vx = (b[1] - a[1]) / dt, vy = (b[2] - a[2]) / dt, last = now;
      if (Math.hypot(vx, vy) > 0.08 * DPR) {
        const go = (t) => { const d = Math.min(40, t - last); last = t; ox += vx * d; oy += vy * d; const k = Math.exp(-d / 300); vx *= k; vy *= k; moved(); coast = Math.hypot(vx, vy) > 0.012 * DPR ? requestAnimationFrame(go) : 0; };
        coast = requestAnimationFrame(go);
      }
    }
  }
}
canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release); canvas.addEventListener('lostpointercapture', release);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault(); stopMotion();
  const [x, y] = pos(e), unit = e.deltaMode === 1 ? 32 : 1;
  zoomAbout(x, y, Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.012 : 0.0022)));
}, { passive: false });
canvas.addEventListener('dblclick', (e) => e.preventDefault());
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, (e) => e.preventDefault());
function animateZoom(px, py, factor, ms = 320) {
  stopMotion();
  const z0 = z, z1 = clamp(z * factor, zMin, zMax), t0 = performance.now();
  const go = (t) => { const k = clamp((t - t0) / ms, 0, 1), e = 1 - Math.pow(1 - k, 3); zoomAbout(px, py, (z0 * Math.pow(z1 / z0, e)) / z); anim = k < 1 ? requestAnimationFrame(go) : 0; };
  anim = requestAnimationFrame(go);
}
canvas.addEventListener('keydown', (e) => {
  const step = 90 * DPR;
  if (e.key === '+' || e.key === '=') animateZoom(vw / 2, vh / 2, 1.6);
  else if (e.key === '-' || e.key === '_') animateZoom(vw / 2, vh / 2, 1 / 1.6);
  else if (e.key === 'ArrowLeft') { ox += step; moved(); } else if (e.key === 'ArrowRight') { ox -= step; moved(); }
  else if (e.key === 'ArrowUp') { oy += step; moved(); } else if (e.key === 'ArrowDown') { oy -= step; moved(); }
  else if (e.key === 'Escape') { selected = null; invalidate(); } else return;
  e.preventDefault();
});
// a tap on a name or on the houses of a village pins its little tag
function tap(x, y) {
  let best = null, bd = 1e9;
  for (const l of labels) {
    if (!l.place) continue;
    const ax = l.x * z + ox, ay = l.y * z + oy;
    let d = Math.hypot(x - ax, (y - (ay - 3 * z)) * 1.3) - l.r * z * 0.9;
    if (l.alpha > 0.5 && x >= l.sx - 6 * DPR && x <= l.sx + l.c.width + 6 * DPR && y >= l.sy - 4 * DPR && y <= l.sy + l.c.height + 4 * DPR) d = -50;
    else if (!l.show && z / zMin < 1.6) continue;      // do not pick invisible hamlets from afar
    if (d < 13 * DPR && d < bd) { bd = d; best = l; }
  }
  selected = best ? best.place : null;
  if (best && !best.sel) best.sel = makeLabel(best.place.n, best.st[0], best.st[1], '#b23a2a');
  invalidate();
}

// ------------------------------------------------------------------------------------------------
function resize() {
  const w = Math.round(canvas.clientWidth * DPR), h = Math.round(canvas.clientHeight * DPR);
  if (!w || !h || (w === vw && h === vh)) return;
  vw = w; vh = h; canvas.width = w; canvas.height = h;
  if (M) { layout(); labelZ = 0; labelsFor(z); detail = null; moved(); }
}
new ResizeObserver(resize).observe(canvas);
document.addEventListener('visibilitychange', () => { if (document.hidden) stopMotion(); else invalidate(); });

function makeGrain() {
  // fine tooth plus broader, softer mottling (a tiling value noise), like a sheet of cold-pressed paper
  const n = 192, c = makeCanvas(n, n), g = c.getContext('2d'), im = g.createImageData(n, n), r = rng(4);
  const cell = 24, gn = n / cell, lat = new Float32Array(gn * gn).map(() => r());
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const fx = x / cell, fy = y / cell, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = lat[(iy % gn) * gn + (ix % gn)], b = lat[(iy % gn) * gn + ((ix + 1) % gn)], cc = lat[((iy + 1) % gn) * gn + (ix % gn)], d = lat[((iy + 1) % gn) * gn + ((ix + 1) % gn)];
    const soft = a + (b - a) * sx + (cc - a) * sy + (a - b - cc + d) * sx * sy;
    const v = 255 - soft * 5 - Math.pow(r(), 3) * 24, i = (y * n + x) * 4;
    im.data[i] = v; im.data[i + 1] = v - 1; im.data[i + 2] = v - 5; im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  grain.style.backgroundImage = `url(${c.toDataURL('image/png')})`; grain.style.backgroundSize = `${n / 2}px ${n / 2}px`;
}

// a little wind: small clouds and the balloons move, slowly, and only while someone is looking
const still = matchMedia('(prefers-reduced-motion: reduce)');
let windT = 0, windLast = 0;
setInterval(() => {
  if (document.hidden || still.matches || !M || pointers.size) { windLast = 0; return; }
  const now = performance.now(); if (windLast) windT += Math.min(0.2, (now - windLast) / 1000); windLast = now;
  let any = false;
  for (const l of layers.back) if (l.move) { const was = l.visible(); l.move(windT); any = any || was || l.visible(); }
  for (const l of layers.front) if (l.move) { const was = l.visible(); l.move(windT); any = any || was || l.visible(); }
  if (any) invalidate();
}, 50);

async function start() {
  makeGrain();
  const img = new Image(); img.decoding = 'async'; img.src = new URL('art/overview.webp', import.meta.url).href;
  const [map, bin] = await Promise.all([fetch(new URL('art/map.json', import.meta.url)).then((r) => r.json()), fetch(new URL('art/stamps.bin', import.meta.url)).then((r) => r.arrayBuffer()), img.decode ? img.decode().catch(() => new Promise((res) => { img.onload = res; })) : new Promise((res) => { img.onload = res; })]);
  M = map; stamps = new Uint16Array(bin); overview = img;
  // a half-size copy, so the far view does not shimmer
  overviewHalf = makeCanvas(M.w / 2, M.h / 2); { const g = overviewHalf.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, M.w / 2, M.h / 2); }
  vw = 0; resize(); buildLabels(); labelZ = 0; labelsFor(z); moved();
}
start();
