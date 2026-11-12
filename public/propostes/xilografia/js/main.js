import { loadData, W } from './data.js';
import { carve, paintLayer, SW, SH } from './carve.js';
import { createPress } from './press.js';
import { rng } from './noise.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#press'), statusEl = $('#status'), caption = $('#caption'), again = $('#again'), slip = $('#slip');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- inks (water-based pigments)
const INKS = [
  ['groc', 'groc de prat', '#dcdd78'],
  ['cel', 'blau de Prússia', '#2a5592'],
  ['verd', 'verd tendre', '#79b95c'],
  ['ocre', 'ocre', '#d9a056'],
  ['lila', 'lila', '#a99ccf'],
  ['blau', 'blau de muntanya', '#6a95cf'],
  ['bosc', "verd d'avet", '#2d6651'],
  ['teula', 'vermell de teula', '#b9462d'],
  ['clau', 'línia · sumi', '#2a2624'],
];
const ORDER = [0, 3, 2, 1, 4, 5, 6, 7, 8];
const inkArr = new Float32Array(27);
INKS.forEach(([, , hex], i) => { for (let k = 0; k < 3; k++) inkArr[i * 3 + k] = parseInt(hex.slice(1 + k * 2, 3 + k * 2), 16) / 255; });

const st = { ox: 0, oy: 0, scale: 0.2, prog: new Float32Array(9), off: new Float32Array(18), ink: inkArr, press: -1, front: 0, lift: 0 };
function jitterRegistration(seed) {
  const R = rng(seed);
  for (let i = 0; i < 9; i++) { st.off[i * 2] = (R() - 0.5) * 2.4; st.off[i * 2 + 1] = (R() - 0.5) * 2.4; }
  st.off[16] = 0; st.off[17] = 0;
}
jitterRegistration(1177);

let press;
try { press = createPress(canvas); } catch (e) { statusEl.textContent = 'Aquest navegador no pot estampar (cal WebGL2).'; throw e; }

// ---------------------------------------------------------------- view
let dpr = 1, cssW = 1, cssH = 1, fit = 0.2;
const CHROME_TOP = 48, CHROME_BOT = 56;
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  cssW = innerWidth; cssH = innerHeight;
  canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
  const old = fit;
  fit = Math.min((cssW - 20) / SW, (cssH - CHROME_TOP - CHROME_BOT) / SH) * dpr;
  if (!view.init) { view.init = true; setFit(); }
  else { const z = st.scale / old; st.scale = fit * z; clampView(); }
  layoutLabels(true);
  dirty();
}
const view = { init: false };
function setFit() {
  st.scale = fit;
  st.ox = (canvas.width - SW * fit) / 2;
  st.oy = (CHROME_TOP * dpr + (canvas.height - (CHROME_TOP + CHROME_BOT) * dpr - SH * fit) / 2);
}
const MAXZ = 6;
function clampView() {
  st.scale = Math.min(fit * MAXZ, Math.max(fit * 0.85, st.scale));
  const w = SW * st.scale, h = SH * st.scale, cw = canvas.width, ch = canvas.height;
  const padT = CHROME_TOP * dpr, padB = CHROME_BOT * dpr;
  if (w <= cw) st.ox = (cw - w) / 2; else st.ox = Math.min(40 * dpr, Math.max(cw - w - 40 * dpr, st.ox));
  if (h <= ch - padT - padB) st.oy = padT + (ch - padT - padB - h) / 2; else st.oy = Math.min(padT, Math.max(ch - padB - h, st.oy));
}

// ---------------------------------------------------------------- render loop (on demand)
let raf = 0, animating = null;
function dirty() { if (!raf) raf = requestAnimationFrame(frame); }
function frame(t) {
  raf = 0;
  let more = false;
  if (animating) more = animating(t) || more;
  if (inertia.active) more = stepInertia() || more;
  if (zoomAnim) more = stepZoomAnim(t) || more;
  if (labelsDirty) layoutLabels();
  press.draw(st);
  if (more) dirty();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) dirty(); });

// ---------------------------------------------------------------- printing animation
const IMP = 560, GAP = 230;
let printing = false;
function startPrint(first) {
  slip.hidden = true;
  if (reduced) { st.prog.fill(1); st.press = -1; finishPrint(first); dirty(); return; }
  printing = true; again.disabled = true;
  if (!first) jitterRegistration((Math.random() * 1e9) | 0);
  st.prog.fill(0);
  let t0 = null;
  animating = (t) => {
    if (t0 === null) t0 = t;
    const e = t - t0, n = ORDER.length;
    const j = Math.min(n - 1, Math.floor(e / (IMP + GAP)));
    const local = Math.min(1, (e - j * (IMP + GAP)) / IMP);
    for (let k = 0; k < n; k++) st.prog[ORDER[k]] = k < j ? 1 : k === j ? ease(local) : 0;
    st.press = ORDER[j]; st.front = ease(local);
    st.lift = local >= 1 ? Math.min(1, (e - j * (IMP + GAP) - IMP) / GAP) : 0;
    setCaption(j);
    if (e >= n * (IMP + GAP)) {
      st.prog.fill(1); st.press = -1; st.lift = 0; animating = null; printing = false;
      finishPrint(first);
      return false;
    }
    return true;
  };
  dirty();
}
const ease = (x) => x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
let lastCap = -1;
const colophon = document.querySelector('#colophon');
if (colophon) colophon.innerHTML = '<h3>Les nou fustes</h3><ol>' + ORDER.map((b) => `<li data-b="${b}"><span class="sw" style="background:${INKS[b][2]}"></span>${INKS[b][1]}</li>`).join('') + '</ol><p>Cada fusta és una màscara tallada a partir del relleu i de l’ortofoto; l’estampa es tira de la més clara a la planxa de línia.</p>';
function markColophon(j) { if (!colophon) return; colophon.querySelectorAll('li').forEach((li, k) => { li.classList.toggle('on', k === j); li.classList.toggle('done', j < 0 || k < j); }); }
function setCaption(j) {
  if (j === lastCap) return; lastCap = j;
  markColophon(j);
  const [, name, hex] = INKS[ORDER[j]];
  caption.innerHTML = `<span class="sw" style="background:${hex}"></span>Fusta <b>${j + 1}</b>/${ORDER.length} · ${name}`;
  caption.hidden = false;
}
function finishPrint(first) {
  again.disabled = false; lastCap = -1; markColophon(-1);
  setTimeout(() => { if (!printing) caption.hidden = true; }, reduced ? 0 : 900);
  if (first) document.documentElement.dataset.ready = 'true';
}
again.addEventListener('click', () => { if (!printing) startPrint(false); });

// ---------------------------------------------------------------- boot
let places = [], hgt = null;
async function boot() {
  press.draw(st); resize();
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const data = await loadData();
  hgt = data.hgt;
  const steps = { grids: 'Gravant les fustes…', cols: 'Gravant les fustes…', pass2: 'Rebaixant els blancs…', items: 'Tallant la planxa de línia…' };
  const res = await carve(data, async (s) => { statusEl.textContent = steps[s] || statusEl.textContent; await tick(); });
  statusEl.textContent = 'Entintant…'; await tick();
  const c = document.createElement('canvas'); c.width = SW; c.height = SH;
  const g = c.getContext('2d');
  const bufs = [res.A, res.B, res.C];
  for (let L = 0; L < 3; L++) {
    g.globalCompositeOperation = 'source-over';
    g.putImageData(new ImageData(bufs[L], SW, SH), 0, 0);
    bufs[L] = null;
    paintLayer(g, L, res.items, res.ctx, paintExtras);
    press.setLayer(L, c);
    await tick();
  }
  res.A = res.B = res.C = null; res.ctx.depth = null; res.ctx.cls = null; res.items = null;
  c.width = c.height = 1;
  places = data.places.filter((p) => p.sheet || p.priority >= 2).map((p) => {
    if (!p.sheet) p.sheet = projectPlace(res.ctx, p);
    return p;
  }).filter((p) => p.sheet && p.sheet.x > 70 && p.sheet.x < SW - 70 && p.sheet.y > 70 && p.sheet.y < SH - 70);
  buildAtlas();
  statusEl.hidden = true;
  layoutLabels(true);
  startPrint(true);
}

function projectPlace(ctx, p) {
  const o = { x: 0, y: 0, d: 0 };
  ctx.view.toSheet(p.px, p.py, sampleH(p.px, p.py), o);
  return { x: o.x, y: o.y, d: o.d, hidden: true };
}
function sampleH(x, y) { const xi = Math.round(x), yi = Math.round(y); return hgt[yi * W + xi]; }

// ---------------------------------------------------------------- frame, cartouche, seal (carved with the blocks)
const M = 46; // paper margin
function paintExtras(c, L, { fill, stroke, V9, KEY, PAPER, knifePath }) {
  // paper margin: nothing is carved outside the frame
  const margin = new Path2D(); margin.rect(0, 0, SW, SH); margin.rect(M, M, SW - 2 * M, SH - 2 * M);
  c.save(); c.globalCompositeOperation = 'source-over'; c.fillStyle = 'rgb(0,0,0)'; c.fill(margin, 'evenodd'); c.restore();
  // frame: a firm outer line and a hair line inside
  const fr = new Path2D(); fr.rect(M, M, SW - 2 * M, SH - 2 * M);
  stroke(c, L, fr, KEY, 5, 'max');
  const fr2 = new Path2D(); fr2.rect(M + 9, M + 9, SW - 2 * M - 18, SH - 2 * M - 18);
  stroke(c, L, fr2, KEY, 1.4, 'max');

  // title cartouche, upright, top right
  const cw = 138, chh = 700, cx = SW - M - 40 - cw, cy = M + 52;
  const box = new Path2D(); box.rect(cx, cy, cw, chh);
  fill(c, L, box, V9({ groc: 0.62, ocre: 0.2 }), 'over');
  // a soft bokashi at the head of the cartouche
  if (L === 1) {
    c.save(); c.clip(box); const gr = c.createLinearGradient(0, cy, 0, cy + chh * 0.5);
    gr.addColorStop(0, 'rgb(110,0,0)'); gr.addColorStop(1, 'rgb(0,0,0)');
    c.globalCompositeOperation = 'lighten'; c.fillStyle = gr; c.fillRect(cx, cy, cw, chh); c.restore();
  }
  stroke(c, L, box, KEY, 4.5, 'max');
  const box2 = new Path2D(); box2.rect(cx + 9, cy + 9, cw - 18, chh - 18); stroke(c, L, box2, KEY, 1.6, 'max');
  if (L === 2) {
    c.save(); c.globalCompositeOperation = 'lighten'; c.fillStyle = 'rgb(0,0,255)'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '600 40px "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
    c.fillText('LA', cx + cw / 2, cy + 58);
    const word = 'CERDANYA';
    c.font = '600 76px "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
    for (let i = 0; i < word.length; i++) c.fillText(word[i], cx + cw / 2, cy + 132 + i * 69);
    c.restore();
    const rule = new Path2D(); rule.moveTo(cx + 34, cy + 92); rule.lineTo(cx + cw - 34, cy + 92); stroke(c, L, rule, KEY, 2, 'max');
  }
  // the seal: a vermilion square with a carved fir
  const sx = cx + cw / 2 - 50, sy = cy + chh + 30, ss = 100;
  const seal = new Path2D(); roundRect(seal, sx, sy, ss, ss, 7);
  fill(c, L, seal, V9({ teula: 0.98, ocre: 0.15 }), 'over');
  const cut = new Path2D(); roundRect(cut, sx + 8, sy + 8, ss - 16, ss - 16, 4);
  stroke(c, L, cut, PAPER, 3.2, 'over');
  const fir = new Path2D(); const fx = sx + ss / 2, fy = sy + 18;
  fir.moveTo(fx, fy);
  for (const [w, y] of [[14, 26], [22, 44], [30, 64]]) { fir.lineTo(fx + w, fy + y); fir.lineTo(fx + w * 0.35, fy + y - 4); }
  fir.lineTo(fx + 4, fy + 64); fir.lineTo(fx + 4, fy + 72); fir.lineTo(fx - 4, fy + 72); fir.lineTo(fx - 4, fy + 64);
  for (const [w, y] of [[30, 64], [22, 44], [14, 26]]) { fir.lineTo(fx - w * 0.35, fy + y - 4); fir.lineTo(fx - w, fy + y); }
  fir.closePath();
  fill(c, L, fir, PAPER, 'over');

  // a line of small lettering in the bottom margin
  if (L === 2) {
    c.save(); c.globalCompositeOperation = 'lighten'; c.fillStyle = 'rgb(0,0,215)'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = 'italic 25px "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
    c.fillText('La Cerdanya des del Baridà · estampa de nou fustes', SW / 2, SH - M / 2);
    c.restore();
  }
}
function roundRect(p, x, y, w, h, r) { p.moveTo(x + r, y); p.arcTo(x + w, y, x + w, y + h, r); p.arcTo(x + w, y + h, x, y + h, r); p.arcTo(x, y + h, x, y, r); p.arcTo(x, y, x + w, y, r); p.closePath(); }

// ---------------------------------------------------------------- village cartouches (label atlas + layout)
const AF = 34; // atlas font px
let AH = 2048;
let atlas = null, labelsDirty = false, lastLayoutScale = 0;
function buildAtlas() {
  const font = (p) => `${p.priority >= 3 ? 600 : 500} ${AF}px "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif`;
  const pad = 13, bh = Math.round(AF * 1.42);
  const m = document.createElement('canvas').getContext('2d');
  let x = 52, y = 4;
  for (const p of places) { m.font = font(p); const bw = Math.ceil(m.measureText(p.name).width) + pad * 2; if (x + bw + 4 > 2048) { x = 4; y += bh + 6; } x += bw + 6; }
  AH = y + bh + 8;
  const c = document.createElement('canvas'); c.width = 2048; c.height = AH;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 2048, AH);
  let rowH = 0; x = 4; y = 4;
  // marker cell
  g.globalCompositeOperation = 'lighter';
  g.strokeStyle = 'rgb(255,0,0)'; g.lineWidth = 3.2; g.beginPath(); g.arc(4 + 20, 4 + 20, 12, 0, Math.PI * 2); g.stroke();
  g.fillStyle = 'rgb(0,0,255)'; g.beginPath(); g.arc(4 + 20, 4 + 20, 10.5, 0, Math.PI * 2); g.fill();
  const marker = { u0: 4, v0: 4, u1: 44, v1: 44 };
  x = 52; rowH = 44;
  for (const p of places) {
    g.font = font(p);
    const tw = Math.ceil(g.measureText(p.name).width);
    const bw = tw + pad * 2;
    if (x + bw + 4 > 2048) { x = 4; y += rowH + 6; rowH = 0; }
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = p.priority >= 3 ? 'rgb(0,200,0)' : 'rgb(0,120,0)'; g.fillRect(x, y, bw, bh);
    g.fillStyle = 'rgb(255,0,0)';
    g.strokeStyle = 'rgb(255,0,0)'; g.lineWidth = p.priority >= 3 ? 2.4 : 1.6; g.strokeRect(x + 2, y + 2, bw - 4, bh - 4);
    if (p.priority >= 4) { g.lineWidth = 1; g.strokeRect(x + 6, y + 6, bw - 12, bh - 12); }
    g.font = font(p); g.textBaseline = 'middle'; g.textAlign = 'center';
    g.fillText(p.name, x + bw / 2, y + bh / 2 + 1.5);
    p.atlas = { u0: x, v0: y, u1: x + bw, v1: y + bh, w: bw, h: bh };
    x += bw + 6; rowH = Math.max(rowH, bh);
  }
  atlas = { marker };
  press.setLabelAtlas(c);
}

let placed = [];
function layoutLabels(force) {
  labelsDirty = false;
  if (!atlas || !places.length) return;
  if (!force && Math.abs(st.scale / lastLayoutScale - 1) < 0.04) return;
  lastLayoutScale = st.scale;
  const z = st.scale / fit;
  const cssPerSheet = st.scale / dpr;
  const boxes = [];
  const order = [...places].sort((a, b) => b.priority - a.priority || a.sheet.y - b.sheet.y);
  const out = [], markers = [], labelsQ = [];
  placed = [];
  const overlaps = (r) => { let n = 0; for (const b of boxes) if (r[0] < b[2] && r[2] > b[0] && r[1] < b[3] && r[3] > b[1]) n += (Math.min(r[2], b[2]) - Math.max(r[0], b[0])) * (Math.min(r[3], b[3]) - Math.max(r[1], b[1])); return n; };
  // the cartouche and seal are reserved
  boxes.push([SW - M - 40 - 138 - 10, M + 40, SW - M - 30, M + 52 + 700 + 150]);
  const minZ = (p) => p.priority >= 2 ? 0 : p.kind === 'village' ? 2.0 : p.kind === 'hamlet' ? 3.3 : 4.5;
  const ms = 4.2 / cssPerSheet, pad = 3 / cssPerSheet;
  for (const p of order) if (z >= minZ(p)) boxes.push([p.sheet.x - ms, p.sheet.y - ms, p.sheet.x + ms, p.sheet.y + ms]);
  for (const p of order) {
    const need = p.priority >= 2;
    if (z < minZ(p)) continue;
    const fcss = (p.priority >= 4 ? 12.5 : p.priority === 3 ? 10.8 : p.priority === 2 ? 9.2 : 8.8) * Math.pow(z, 0.32);
    const sc = fcss / AF / cssPerSheet; // sheet px per atlas px
    const w = p.atlas.w * sc, h = p.atlas.h * sc;
    const { x, y } = p.sheet;
    const m = 7 / cssPerSheet;
    const cands = [
      [x - w / 2, y - m - h], [x + m, y - h / 2], [x - m - w, y - h / 2], [x - w / 2, y + m],
      [x + m * 0.6, y - m * 0.6 - h], [x - m * 0.6 - w, y - m * 0.6 - h], [x + m * 0.6, y + m * 0.6], [x - m * 0.6 - w, y + m * 0.6],
      [x - w / 2, y - m * 2.6 - h], [x - w / 2, y + m * 2.6],
      [x + m * 2.5, y - h / 2], [x - m * 2.5 - w, y - h / 2], [x + m * 1.5, y - m * 2 - h], [x - m * 1.5 - w, y - m * 2 - h],
      [x + m * 1.5, y + m * 2], [x - m * 1.5 - w, y + m * 2], [x - w / 2, y - m * 4.5 - h], [x - w / 2, y + m * 4.5],
    ];
    let best = null, bo = Infinity;
    for (const [lx, ly] of cands) {
      const r = [lx, ly, lx + w, ly + h];
      if (r[0] < M + 14 || r[2] > SW - M - 14 || r[1] < M + 14 || r[3] > SH - M - 14) continue;
      const o = overlaps([r[0] - pad, r[1] - pad, r[2] + pad, r[3] + pad]);
      if (o < bo) { bo = o; best = r; if (o === 0) break; }
    }
    if (!best) continue;
    if (bo > 0 && !need) continue;
    boxes.push(best);
    placed.push({ p, r: best });
    labelsQ.push(best, p.atlas);
    markers.push(x, y);
  }
  // dots first, cartouches over them (each cartouche sits beside its own dot)
  for (let k = 0; k < markers.length; k += 2) quad(out, markers[k] - ms * 1.1, markers[k + 1] - ms * 1.1, markers[k] + ms * 1.1, markers[k + 1] + ms * 1.1, atlas.marker, 1);
  for (let k = 0; k < labelsQ.length; k += 2) { const r = labelsQ[k]; quad(out, r[0], r[1], r[2], r[3], labelsQ[k + 1], 1); }
  press.setLabels(new Float32Array(out));
}
function quad(out, x0, y0, x1, y1, a, al) {
  const u0 = a.u0 / 2048, v0 = a.v0 / AH, u1 = a.u1 / 2048, v1 = a.v1 / AH;
  out.push(x0, y0, u0, v0, al, x1, y0, u1, v0, al, x0, y1, u0, v1, al, x1, y0, u1, v0, al, x1, y1, u1, v1, al, x0, y1, u0, v1, al);
}

// ---------------------------------------------------------------- the paper slip
(() => {
  const c = document.createElement('canvas'); c.width = c.height = 160; const g = c.getContext('2d');
  const R = rng(5);
  for (let i = 0; i < 260; i++) { g.strokeStyle = `rgba(255,255,250,${0.25 + R() * 0.4})`; g.lineWidth = 0.4 + R() * 0.8; g.beginPath(); const x = R() * 160, y = R() * 160, a = R() * 6.3, l = 6 + R() * 24; g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l / 2 + (R() - 0.5) * 8, y + Math.sin(a) * l / 2, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(90,70,40,${0.05 + R() * 0.08})`; g.fillRect(R() * 160, R() * 160, 1 + R(), 1 + R()); }
  document.documentElement.style.setProperty('--washi', `url(${c.toDataURL()})`);
})();
function showSlip(p, cx, cy) {
  slip.querySelector('h2').textContent = p.name;
  let alt = p.altitude;
  const approx = alt == null;
  if (approx) alt = Math.round(sampleH(p.px, p.py) / 5) * 5;
  slip.querySelector('.alt').textContent = `${approx ? '≈ ' : ''}${alt.toLocaleString('ca-ES')} m d’altitud${p.municipality && p.municipality !== p.name ? ' · ' + p.municipality : ''}`;
  const desc = (p.description || '').split(/(?<=\.)\s/)[0];
  slip.querySelector('p').textContent = desc.length > 150 ? desc.slice(0, 147).replace(/\s\S*$/, '') + '…' : desc;
  slip.hidden = false;
  const r = slip.getBoundingClientRect();
  let x = cx - r.width / 2, y = cy - r.height - 18;
  if (y < 56) y = cy + 22;
  x = Math.max(10, Math.min(cssW - r.width - 10, x));
  y = Math.max(52, Math.min(cssH - r.height - 60, y));
  slip.style.left = `${x}px`; slip.style.top = `${y}px`;
}
function hit(cx, cy) {
  const sx = (cx * dpr - st.ox) / st.scale, sy = (cy * dpr - st.oy) / st.scale;
  for (let i = placed.length - 1; i >= 0; i--) { const { p, r } = placed[i]; if (sx >= r[0] && sx <= r[2] && sy >= r[1] && sy <= r[3]) return p; }
  let best = null, bd = (16 * dpr / st.scale) ** 2;
  for (const { p } of placed) { const d = (p.sheet.x - sx) ** 2 + (p.sheet.y - sy) ** 2; if (d < bd) { bd = d; best = p; } }
  return best;
}

// ---------------------------------------------------------------- gestures: pan, pinch, inertia, double tap, wheel
const ptrs = new Map();
let gesture = null, lastTap = 0, lastTapPos = [0, 0];
const inertia = { active: false, vx: 0, vy: 0, t: 0 };
let zoomAnim = null;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  inertia.active = false; zoomAnim = null;
  canvas.classList.add('grabbing');
  startGesture(e);
});
function startGesture(e) {
  const pts = [...ptrs.values()];
  if (pts.length === 1) gesture = { type: 'pan', x: pts[0][0], y: pts[0][1], sx: pts[0][0], sy: pts[0][1], t: performance.now(), moved: false, hist: [[performance.now(), pts[0][0], pts[0][1]]] };
  else if (pts.length >= 2) {
    const [a, b] = pts;
    gesture = { type: 'pinch', d: Math.hypot(a[0] - b[0], a[1] - b[1]), mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2, moved: true };
  }
}
canvas.addEventListener('pointermove', (e) => {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  if (!gesture) return;
  const pts = [...ptrs.values()];
  if (gesture.type === 'pan' && pts.length === 1) {
    const [x, y] = pts[0];
    st.ox += (x - gesture.x) * dpr; st.oy += (y - gesture.y) * dpr;
    gesture.x = x; gesture.y = y;
    if (Math.hypot(x - gesture.sx, y - gesture.sy) > 7) { gesture.moved = true; slip.hidden = true; }
    const now = performance.now(); gesture.hist.push([now, x, y]); while (gesture.hist.length > 2 && now - gesture.hist[0][0] > 90) gesture.hist.shift();
    clampView(); dirty();
  } else if (gesture.type === 'pinch' && pts.length >= 2) {
    const [a, b] = pts;
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    zoomAt(gesture.mx, gesture.my, d / gesture.d);
    st.ox += (mx - gesture.mx) * dpr; st.oy += (my - gesture.my) * dpr;
    gesture.d = d; gesture.mx = mx; gesture.my = my;
    slip.hidden = true;
    clampView(); labelsDirty = true; dirty();
  }
});
function endPointer(e) {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (ptrs.size === 0) canvas.classList.remove('grabbing');
  if (gesture && gesture.type === 'pan' && ptrs.size === 0) {
    const now = performance.now();
    if (!gesture.moved && now - gesture.t < 350) onTap(e.clientX, e.clientY, now);
    else if (gesture.hist.length > 1) {
      const a = gesture.hist[0], b = gesture.hist[gesture.hist.length - 1], dt = Math.max(16, b[0] - a[0]);
      inertia.vx = (b[1] - a[1]) / dt * 16 * dpr; inertia.vy = (b[2] - a[2]) / dt * 16 * dpr;
      if (now - b[0] < 60 && Math.hypot(inertia.vx, inertia.vy) > 1.5 * dpr) { inertia.active = true; dirty(); }
    }
  }
  if (ptrs.size === 1) { startGesture(e); if (gesture) gesture.moved = true; }
  else if (ptrs.size === 0) { gesture = null; layoutLabels(true); dirty(); }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
function stepInertia() {
  st.ox += inertia.vx; st.oy += inertia.vy;
  inertia.vx *= 0.93; inertia.vy *= 0.93;
  clampView();
  if (Math.hypot(inertia.vx, inertia.vy) < 0.15) { inertia.active = false; return false; }
  return true;
}
function zoomAt(cx, cy, f) {
  const px = cx * dpr, py = cy * dpr;
  const s0 = st.scale;
  st.scale = Math.min(fit * MAXZ, Math.max(fit * 0.85, st.scale * f));
  const k = st.scale / s0;
  st.ox = px - (px - st.ox) * k; st.oy = py - (py - st.oy) * k;
}
function onTap(cx, cy, now) {
  if (now - lastTap < 320 && Math.hypot(cx - lastTapPos[0], cy - lastTapPos[1]) < 30) {
    lastTap = 0; slip.hidden = true;
    const z = st.scale / fit;
    animateZoom(cx, cy, z < 2.2 ? fit * 3 : fit);
    return;
  }
  lastTap = now; lastTapPos = [cx, cy];
  const p = hit(cx, cy);
  if (p) showSlip(p, cx, cy); else slip.hidden = true;
}
function animateZoom(cx, cy, target) {
  const s0 = st.scale, sx = (cx * dpr - st.ox) / s0, sy = (cy * dpr - st.oy) / s0;
  const toFit = target <= fit * 1.001;
  const ox0 = st.ox, oy0 = st.oy;
  let t0 = null;
  zoomAnim = (t) => {
    if (t0 === null) t0 = t;
    const u = Math.min(1, (t - t0) / (reduced ? 1 : 380)), e = ease(u);
    st.scale = s0 + (target - s0) * e;
    if (toFit) {
      const fx = (canvas.width - SW * fit) / 2, fy = CHROME_TOP * dpr + (canvas.height - (CHROME_TOP + CHROME_BOT) * dpr - SH * fit) / 2;
      st.ox = ox0 + (fx - ox0) * e; st.oy = oy0 + (fy - oy0) * e;
    } else { st.ox = cx * dpr - sx * st.scale; st.oy = cy * dpr - sy * st.scale; }
    clampView(); labelsDirty = true;
    if (u >= 1) { zoomAnim = null; layoutLabels(true); return false; }
    return true;
  };
  dirty();
}
function stepZoomAnim(t) { return zoomAnim ? zoomAnim(t) : false; }
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoomAnim = null; inertia.active = false; slip.hidden = true;
  zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)));
  clampView(); labelsDirty = true; dirty();
}, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());
window.addEventListener('resize', resize);
document.addEventListener('keydown', (e) => {
  if (e.key === '+' || e.key === '=') { zoomAt(cssW / 2, cssH / 2, 1.25); clampView(); labelsDirty = true; dirty(); }
  if (e.key === '-') { zoomAt(cssW / 2, cssH / 2, 0.8); clampView(); labelsDirty = true; dirty(); }
  if (e.key === '0') animateZoom(cssW / 2, cssH / 2, fit);
  if (e.key === 'Escape') slip.hidden = true;
});
window.__xilo = { st, dirty, get fit() { return fit; }, setView(z, fx, fy) { st.scale = fit * z; st.ox = canvas.width / 2 - fx * SW * st.scale; st.oy = canvas.height / 2 - fy * SH * st.scale; clampView(); layoutLabels(true); dirty(); }, startPrint };

boot().catch((e) => { console.error('ERR ' + (e && e.stack || e)); statusEl.textContent = 'No s’ha pogut estampar.'; });
