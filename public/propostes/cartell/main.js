// «Cartell de viatge» — a series of 1930s-style travel posters of the Cerdanya,
// painted from real DEM skylines (baked into data/*.json) as layered stencil
// shapes with airbrushed gradients, shown with device-tilt / mouse parallax.
import { drawText, measure } from './font.js';
import { SERIES } from './series.js';
import { drawSky } from './sky.js';

const stage = document.getElementById('stage');
const ctx = stage.getContext('2d');
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const N = SERIES.length;

// ---------- layout ----------
let L = null; // current layout
function layout() {
  const vw = innerWidth, vh = innerHeight;
  const dpr = Math.min(2, devicePixelRatio || 1);
  const wall = vw / vh > 0.82;
  document.body.classList.toggle('wall', wall);
  let pw, ph, px0, py0, m;
  if (wall) {
    ph = Math.min(vh - 96, (vw - 180) / 0.7); pw = Math.round(ph * 0.7); ph = Math.round(ph);
    px0 = Math.round((vw - pw) / 2); py0 = Math.round((vh - ph) / 2 - 4);
    const g = Math.round(pw * 0.045);
    m = { l: g, r: g, t: g, b: Math.round(g * 1.25) };
  } else {
    pw = vw; ph = vh; px0 = 0; py0 = 0;
    const st = safeTop(), sb = safeBottom();
    m = { l: 11, r: 11, t: st + 38, b: sb + 44 };
  }
  const art = { x: px0 + m.l, y: py0 + m.t, w: pw - m.l - m.r, h: ph - m.t - m.b };
  const gap = wall ? Math.round(pw * 0.14) : 0;
  stage.width = Math.round(vw * dpr); stage.height = Math.round(vh * dpr);
  L = { vw, vh, dpr, wall, poster: { x: px0, y: py0, w: pw, h: ph }, art, gap, step: pw + gap, pad: Math.round(Math.max(18, art.w * 0.05)) };
}
function safeTop() { const d = document.createElement('div'); d.style.cssText = 'position:fixed;top:0;height:var(--sat);'; document.body.appendChild(d); const h = d.getBoundingClientRect().height; d.remove(); return h; }
function safeBottom() { const d = document.createElement('div'); d.style.cssText = 'position:fixed;bottom:0;height:var(--sab);'; document.body.appendChild(d); const h = d.getBoundingClientRect().height; d.remove(); return h; }

// ---------- colour helpers ----------
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => { const A = hex(a), B = hex(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const rgba = (h, a) => { const [r, g, b] = hex(h); return `rgba(${r},${g},${b},${a})`; };
export const C = { mix, rgba, hex };

// ---------- data ----------
const data = new Map();
async function loadData(i) {
  const id = SERIES[i].id;
  if (!data.has(id)) data.set(id, fetch(`./data/${id}.json`).then((r) => r.json()));
  return data.get(id);
}

// ---------- poster building ----------
const built = new Map(); // index -> poster render cache
function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }

function projector(S, D) {
  const a = L.art, v = S.view;
  const s = a.h / v.V;
  // headroom: put the highest visible summit at a fixed height below the lettering
  const half = a.w / 2 / s + 1;
  let peak = -1e9;
  for (const b of D.bands) for (let j = 0; j < b.sil.length; j += 2) { const x = b.sil[j] / 100; if (Math.abs(x - v.xc) < half) peak = Math.max(peak, b.sil[j + 1] / 100); }
  const yTop = peak + v.V * (v.head ?? 0.36);
  return {
    s, yTop,
    X: (xd) => a.w / 2 + (xd - v.xc) * s, // art-local px
    Y: (yd) => (yTop - yd) * s,
  };
}

function buildPoster(i, D) {
  const S = SERIES[i], a = L.art, dpr = L.dpr, P = L.pad;
  const pr = projector(S, D);
  const layers = [];
  const NB = D.bands.length;
  const pal = S.pal;
  // decode band silhouettes to art px
  const sil = D.bands.map((b) => { const pts = []; for (let j = 0; j < b.sil.length; j += 2) pts.push([pr.X(b.sil[j] / 100), pr.Y(b.sil[j + 1] / 100)]); return pts; });
  const ext = (p, f) => f(...p.filter(([x]) => x > -P && x < a.w + P).map(([, y]) => y), yAt(p, -P), yAt(p, a.w + P));
  const minY = sil.map((p) => ext(p, Math.min));
  const maxY = sil.map((p) => ext(p, Math.max));
  const horizon = Math.min(...minY);
  const env = { a, pr, pal, S, D, minY, maxY, horizon, P, mix, rgba };

  // sky (+ sun, rays) and clouds
  {
    const c = mkCanvas((a.w + 2 * P) * dpr, (a.h + 2 * P) * dpr), g = c.getContext('2d');
    g.scale(dpr, dpr); g.translate(P, P);
    const cl = mkCanvas((a.w + 2 * P) * dpr, (a.h + 2 * P) * dpr), gc = cl.getContext('2d');
    gc.scale(dpr, dpr); gc.translate(P, P);
    drawSky(g, gc, env);
    layers.push({ c, x: -P, y: -P, depth: 0.05 }, { c: cl, x: -P, y: -P, depth: 0.16 });
  }
  // terrain bands, far → near
  for (let k = NB - 1; k >= 0; k--) {
    const top = Math.max(-P, minY[k] - 4), bot = k === 0 ? a.h + P : Math.min(a.h + P, maxY[k - 1] + P + 8);
    if (top >= a.h + P || bot <= top) continue;
    const c = mkCanvas((a.w + 2 * P) * dpr, (bot - top) * dpr), g = c.getContext('2d');
    g.scale(dpr, dpr); g.translate(P, -top);
    drawBand(g, k, sil[k], top, bot, env);
    const t = bandT(D, k);
    layers.push({ c, x: -P, y: top, depth: 0.22 + 0.6 * (1 - t) ** 1.3, band: k });
  }
  // foreground illustration
  {
    const c = mkCanvas((a.w + 2 * P) * dpr, (a.h + 2 * P) * dpr), g = c.getContext('2d');
    g.scale(dpr, dpr); g.translate(P, P);
    S.fg?.(g, env);
    layers.push({ c, x: -P, y: -P, depth: 1.0 });
  }
  // labels (sprites that ride on their band's layer)
  const labels = makeLabels(env, layers);
  // fixed overlay: paper margins, rules, lettering
  const over = mkCanvas(L.poster.w * dpr, L.poster.h * dpr);
  { const g = over.getContext('2d'); g.scale(dpr, dpr); drawOverlay(g, S, env); }
  return { i, layers, labels, over, key: sizeKey() };
}

function yAt(pts, x) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let j = 1; j < pts.length; j++) if (pts[j][0] >= x) { const [x0, y0] = pts[j - 1], [x1, y1] = pts[j]; return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0 || 1); }
  return pts[pts.length - 1][1];
}
function pathPoly(g, pts, cont) { (cont ? g.lineTo : g.moveTo).call(g, pts[0][0], pts[0][1]); for (let j = 1; j < pts.length; j++) g.lineTo(pts[j][0], pts[j][1]); }
function shapesPath(g, rings, pr) {
  g.beginPath();
  for (const r of rings) { for (let j = 0; j < r.length; j += 2) { const x = pr.X(r[j] / 100), y = pr.Y(r[j + 1] / 100); j ? g.lineTo(x, y) : g.moveTo(x, y); } g.closePath(); }
}

function drawBand(g, k, pts, top, bot, env) {
  const { pr, pal, D, a, P } = env;
  const t = bandT(D, k);
  const B = D.bands[k], S = B.shapes;
  const fog = Math.pow(t, 1.15) * pal.fogMax;
  const crest = bandColor(pal, t, 'crest'), base = bandColor(pal, t, 'base');
  // silhouette polygon
  const poly = () => { g.beginPath(); g.moveTo(-P - 50, bot + 50); g.lineTo(-P - 50, pts[0][1]); pathPoly(g, pts, true); g.lineTo(a.w + P + 50, pts[pts.length - 1][1]); g.lineTo(a.w + P + 50, bot + 50); g.closePath(); };
  const y0 = env.minY[k], y1 = Math.max(y0 + 30, Math.min(bot, env.maxY[k] + (k === 0 ? a.h * 0.35 : 40)));
  const grad = g.createLinearGradient(0, y0, 0, y1);
  grad.addColorStop(0, crest); grad.addColorStop(1, base);
  poly(); g.fillStyle = grad; g.fill();
  g.save(); poly(); g.clip();
  const tint = (c) => mix(c, pal.haze, fog);
  const fillRings = (rings, color, alpha = 1, op = 'source-over') => {
    if (!rings || !rings.length) return;
    shapesPath(g, rings, pr); g.globalAlpha = alpha; g.globalCompositeOperation = op; g.fillStyle = color; g.fill('evenodd');
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  };
  const lgrad = (c1, c2) => { const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, c1); gr.addColorStop(1, c2); return gr; };
  fillRings(S.meadow, lgrad(mix(pal.meadow, pal.haze, fog * 0.6), mix(pal.meadowBase, pal.haze, fog * 0.75)));
  fillRings(S.field, lgrad(tint(pal.field), tint(mix(pal.field, pal.fieldBase || pal.field, 0.6))));
  fillRings(S.rock, lgrad(tint(pal.rock), tint(mix(pal.rock, base, 0.4))));
  fillRings(S.forest, lgrad(tint(pal.forest), tint(pal.forestBase)));
  fillRings(S.water, tint(pal.water));
  fillRings(S.snow, mix(pal.snow, pal.haze, fog * 0.5), 0.95);
  // posterised light & shade from the real relief
  fillRings(S.shade, pal.shadow, pal.shadeA * (1 - 0.35 * t), 'multiply');
  fillRings(S.deep, pal.shadow, pal.shadeA * 0.55 * (1 - 0.35 * t), 'multiply');
  if (t < 0.62) fillRings(S.light, pal.light, pal.lightA * (1 - 0.3 * t));
  // airbrushed valley mist at the band's foot
  if (k > 0) {
    const m0 = Math.max(y0 + 6, env.maxY[k - 1] - (env.maxY[k - 1] - y0) * pal.mistReach), m1 = env.maxY[k - 1] + 4;
    const mg = g.createLinearGradient(0, m0, 0, m1);
    mg.addColorStop(0, rgba(pal.haze, 0)); mg.addColorStop(1, rgba(pal.haze, Math.min(0.85, pal.mist * (0.55 + t))));
    g.fillStyle = mg; g.fillRect(-P - 50, m0, a.w + 2 * P + 100, bot - m0 + 60);
  }
  g.restore();
  // sunlit rim on the crest
  if (t > 0.01) {
    g.beginPath(); pathPoly(g, pts); g.lineWidth = 1.1; g.strokeStyle = rgba(pal.rim, 0.5 * (1 - t * 0.4)); g.stroke();
  }
}

// depth parameter from the band's real distance range (log scale, 0 = at the feet, 1 = 40 km)
function bandT(D, k) {
  const d0 = k ? D.bands[k - 1].d : 150, d1 = D.bands[k].d ?? 40000;
  const dm = Math.sqrt(d0 * Math.min(d1, 40000));
  return Math.max(0, Math.min(1, Math.log(dm / 300) / Math.log(40000 / 300)));
}
function bandColor(pal, t, which) {
  // pal.bands: list of [crest, base] from near (t=0) to far (t=1)
  const B = pal.bands, f = t * (B.length - 1), i = Math.min(B.length - 2, Math.floor(f)), u = f - i;
  const j = which === 'crest' ? 0 : 1;
  return mix(B[i][j], B[i + 1][j], u);
}

// ---------- labels ----------
function makeLabels(env, layers) {
  const { D, pr, a, S } = env;
  const out = [];
  const taken = S.reserve.map(([x, y, w, h]) => [x * a.w, y * a.h, w * a.w, h * a.h]);
  const free = (r) => !taken.some((t) => r[0] < t[0] + t[2] && r[0] + r[2] > t[0] && r[1] < t[1] + t[3] && r[1] + r[3] > t[1]);
  const fs = Math.max(8.5, Math.min(11, a.w * 0.026));
  const cand = [
    ...D.peaks.map((p) => ({ ...p, peak: true, score: 10 })),
    ...D.places.map((p) => ({ ...p, score: p.pr * 2 - p.d / 6000 })),
  ].filter((p) => !(S.hide || []).includes(p.n)).sort((p, q) => q.score - p.score);
  const minor = [];
  let villages = 0;
  for (let ci = 0; ci < cand.length; ci++) {
    const p = cand[ci];
    if (ci === cand.length - 1 && villages < 3 && minor.length) cand.push(...minor.splice(0));
    if (!p.peak && villages >= (S.maxLabels ?? 7)) continue;
    if (!p.peak && p.pr < 2 && !p.second) { minor.push({ ...p, second: true }); continue; }
    const x = pr.X(p.x / 100), y = pr.Y(p.y / 100);
    if (x < 24 || x > a.w - 24 || y < 0 || y > a.h) continue;
    const text = p.peak ? `${p.n} ${p.alt}` : p.n;
    const tw = measure(text, 'light', 0.2) * fs;
    const lift = p.peak ? 9 : 16;
    const lx = Math.min(a.w - tw / 2 - 6, Math.max(tw / 2 + 6, x));
    const r = [lx - tw / 2 - 4, y - lift - fs - 4, tw + 8, fs + 8 + lift];
    if (!free(r)) continue;
    taken.push(r);
    if (!p.peak) villages++;
    // sprite
    const dpr = L.dpr, sw = tw + 16, sh = fs + lift + 14;
    const c = mkCanvas(sw * dpr, sh * dpr), g = c.getContext('2d');
    g.scale(dpr, dpr);
    const ox = x - lx + sw / 2; // marker position inside sprite
    const ink = S.pal.ink;
    if (p.peak) {
      g.beginPath(); g.moveTo(ox, sh - 3); g.lineTo(ox - 3.2, sh - 0.5); g.lineTo(ox + 3.2, sh - 0.5); g.closePath(); g.fillStyle = ink; g.fill();
    } else {
      g.strokeStyle = rgba(ink, 0.85); g.lineWidth = 0.9; g.beginPath(); g.moveTo(ox, sh - 4); g.lineTo(ox, sh - lift + 1); g.stroke();
      g.beginPath(); g.moveTo(ox, sh - 6.5); g.lineTo(ox + 2.6, sh - 3.5); g.lineTo(ox, sh - 0.5); g.lineTo(ox - 2.6, sh - 3.5); g.closePath();
      g.fillStyle = S.pal.accent; g.fill(); g.lineWidth = 0.8; g.strokeStyle = ink; g.stroke();
    }
    drawText(g, text, sw / 2, sh - lift - 2, fs, { weight: 'light', track: 0.2, align: 'center', color: ink, halo: 3.2, haloColor: rgba(S.pal.labelHalo, 0.85) });
    const layer = p.peak || p.b == null ? layers.find((l) => l.band === p.b) : layers.find((l) => l.band === p.b);
    out.push({ c, x: x - ox, y: y - sh, w: sw, h: sh, depth: layer ? layer.depth : 0.5, p, hit: [lx - tw / 2 - 8, y - lift - fs - 8, tw + 16, fs + lift + 16] });
  }
  return out;
}

// ---------- fixed overlay: paper, rules, lettering ----------
let grainPattern = null;
function grain() {
  if (grainPattern) return grainPattern;
  const n = 256, c = mkCanvas(n, n), g = c.getContext('2d'), im = g.createImageData(n, n);
  let s = 1234567;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = 0; i < n * n; i++) {
    const v = 236 + rnd() * 19 - (rnd() < 0.015 ? 26 : 0);
    im.data[i * 4] = v; im.data[i * 4 + 1] = v - 4; im.data[i * 4 + 2] = v - 14; im.data[i * 4 + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  // a few long paper fibres
  g.strokeStyle = 'rgba(150,120,80,.18)'; g.lineWidth = 0.6;
  for (let i = 0; i < 40; i++) { const x = rnd() * n, y = rnd() * n, a = rnd() * 6.28, l = 6 + rnd() * 14; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a + 0.6) * l * 0.5, y + Math.sin(a + 0.6) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
  grainPattern = c;
  return c;
}

function drawOverlay(g, S, env) {
  const p = L.poster, a = L.art, pal = S.pal;
  const ax = a.x - p.x, ay = a.y - p.y;
  // paper margin
  g.beginPath(); g.rect(0, 0, p.w, p.h); g.rect(ax, ay, a.w, a.h); g.fillStyle = pal.paper; g.fill('evenodd');
  // title & captions (in art space)
  g.save(); g.translate(ax, ay);
  S.letter(g, env, { drawText, measure, mix, rgba });
  g.restore();
  // rules: ink line hugging the art, hairline outside
  g.strokeStyle = pal.ink; g.lineWidth = 1.6; g.strokeRect(ax - 0.8, ay - 0.8, a.w + 1.6, a.h + 1.6);
  if (L.wall) { g.lineWidth = 0.7; g.strokeRect(ax - 5, ay - 5, a.w + 10, a.h + 10); }
  // printer's line in the bottom margin (wall view only, phones use it for the dots)
  if (L.wall) {
    const fs = Math.max(6, a.w * 0.0125);
    drawText(g, S.imprint, ax, ay + a.h + fs * 2.6, fs, { weight: 'light', track: 0.25, color: rgba(pal.ink, 0.7) });
    drawText(g, `Nº ${S.no} · 1934`, ax + a.w, ay + a.h + fs * 2.6, fs, { weight: 'light', track: 0.25, color: rgba(pal.ink, 0.7), align: 'right' });
  }
}

function paperFinish(g, x, y, w, h) {
  // lithographic paper: grain multiplied over everything + warm fade
  g.save();
  g.globalCompositeOperation = 'multiply';
  const pat = g.createPattern(grain(), 'repeat');
  g.fillStyle = pat; g.fillRect(x, y, w, h);
  g.globalAlpha = 0.1; g.fillStyle = '#f0d9a8'; g.fillRect(x, y, w, h);
  g.restore();
}

// ---------- render loop ----------
const tilt = { x: 0, y: 0, tx: 0, ty: 0 };
let cur = 0, slide = 0, slideV = 0, drag = null, anim = null, needs = true, introT = RM ? 1 : 0;
const sizeKey = () => `${L.vw}x${L.vh}@${L.dpr}`;

function poster(i) {
  i = ((i % N) + N) % N;
  const b = built.get(i);
  return b && b.key === sizeKey() ? b : null;
}

function drawPoster(b, ox, dim) {
  const p = L.poster, a = L.art;
  const g = ctx, d = L.dpr;
  const mx = 16 * tilt.x, my = 9 * tilt.y; // max parallax (css px) for depth 1
  const intro = 1 - easeOut(introT);
  g.save();
  g.translate(ox, 0);
  g.beginPath(); g.rect(a.x, a.y, a.w, a.h); g.clip();
  for (const l of b.layers) {
    if (DBG_ONLY != null && b.layers.indexOf(l) !== DBG_ONLY) continue;
    const dx = -mx * l.depth - slideParallax(ox) * (1 - l.depth), dy = -my * l.depth + intro * 40 * l.depth * l.depth;
    g.drawImage(l.c, a.x + l.x + dx, a.y + l.y + dy, l.c.width / d, l.c.height / d);
  }
  g.globalAlpha = Math.max(0, 1 - intro * 3);
  for (const lb of b.labels) {
    const dx = -mx * lb.depth - slideParallax(ox) * (1 - lb.depth), dy = -my * lb.depth + intro * 40 * lb.depth * lb.depth;
    g.drawImage(lb.c, a.x + lb.x + dx, a.y + lb.y + dy, lb.w, lb.h);
    lb.sx = a.x + dx + ox; lb.sy = a.y + dy;
  }
  g.globalAlpha = 1;
  g.restore();
  g.drawImage(b.over, p.x + ox, p.y, p.w, p.h);
  paperFinish(g, p.x + ox, p.y, p.w, p.h);
  if (dim) { g.fillStyle = `rgba(20,26,26,${dim})`; g.fillRect(p.x + ox, p.y, p.w, p.h); }
}
const DBG_ONLY = new URLSearchParams(location.search).has('only') ? +new URLSearchParams(location.search).get('only') : null;
const slideParallax = (ox) => ox * 0.18;
const easeOut = (t) => 1 - (1 - t) ** 3;

function frame() {
  raf = 0;
  if (!L) return;
  const g = ctx;
  g.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
  g.clearRect(0, 0, L.vw, L.vh);
  if (L.wall) {
    // poster drop shadow on the wall
    for (let k = -1; k <= 1; k++) {
      const p = L.poster, ox = k * L.step + slide;
      if (ox + p.x > L.vw || ox + p.x + p.w < 0) continue;
      g.save(); g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 30; g.shadowOffsetY = 14; g.fillStyle = '#e9dcbc';
      g.fillRect(p.x + ox, p.y, p.w, p.h); g.restore();
    }
  }
  let more = false;
  for (let k = -1; k <= 1; k++) {
    const ox = k * L.step + slide;
    if (ox + L.poster.x > L.vw || ox + L.poster.x + L.poster.w < 0) continue;
    const b = poster(cur + k);
    if (!b) { more = true; continue; }
    const dim = L.wall ? Math.min(0.42, Math.abs(ox) / L.step * 0.42) : 0;
    drawPoster(b, ox, dim);
  }
  // smoothing tilt / slide animation
  const ex = tilt.tx - tilt.x, ey = tilt.ty - tilt.y;
  if (Math.abs(ex) + Math.abs(ey) > 0.002) { tilt.x += ex * 0.12; tilt.y += ey * 0.12; more = true; }
  if (anim) {
    const t = Math.min(1, (performance.now() - anim.t0) / anim.ms);
    slide = anim.from + (anim.to - anim.from) * easeOut(t);
    if (t >= 1) { slide = 0; if (anim.done) anim.done(); anim = null; }
    more = true;
  }
  if (introT < 1 && poster(cur)) { introT = Math.min(1, introT + 1 / 50); more = true; if (introT >= 1) document.documentElement.dataset.ready = 'true'; }
  if (more && !document.hidden) req();
}
let raf = 0;
const req = () => { if (!raf) raf = requestAnimationFrame(frame); };

// ---------- building queue ----------
let building = false;
async function ensure() {
  if (building) return;
  building = true;
  try {
    for (const k of [0, 1, -1, 2, -2]) {
      const i = ((cur + k) % N + N) % N;
      if (poster(i)) continue;
      const D = await loadData(i);
      await new Promise((r) => (k === 0 ? r() : (window.requestIdleCallback || setTimeout)(r, { timeout: 300 })));
      const t0 = performance.now();
      try { built.set(i, buildPoster(i, D)); window.__buildMs = (window.__buildMs || []).concat(Math.round(performance.now() - t0)); } catch (err) { console.error('build', SERIES[i].id, err && err.stack); }
      req();
      if (k === 0 && RM) document.documentElement.dataset.ready = 'true';
    }
    // drop caches far from the current one
    for (const i of [...built.keys()]) { const d = Math.min((i - cur + N) % N, (cur - i + N) % N); if (d > 2) built.delete(i); }
  } finally { building = false; }
}

// ---------- navigation ----------
const dotsEl = document.getElementById('dots'), numEl = document.getElementById('num');
SERIES.forEach((S, i) => {
  const b = document.createElement('button'); b.setAttribute('role', 'tab'); b.setAttribute('aria-label', S.title.replace(/\n/g, ' '));
  b.addEventListener('click', () => go(i - cur));
  dotsEl.appendChild(b);
});
function syncUi() {
  [...dotsEl.children].forEach((b, i) => b.setAttribute('aria-selected', String(i === cur)));
  numEl.textContent = `Nº ${cur + 1} / ${N}`;
}
function go(delta, fromSlide = 0) {
  if (!delta) { anim = { t0: performance.now(), ms: RM ? 1 : 320, from: fromSlide, to: 0 }; req(); return; }
  hideCard();
  const dir = Math.sign(delta);
  const steps = Math.abs(delta);
  if (steps > 1) { cur = (cur + delta + N) % N; slide = 0; syncUi(); ensure(); req(); return; }
  anim = { t0: performance.now(), ms: RM ? 1 : 520, from: fromSlide, to: -dir * L.step, done: () => { cur = (cur + dir + N) % N; syncUi(); ensure(); } };
  req();
}
document.getElementById('prev').addEventListener('click', () => go(-1));
document.getElementById('next').addEventListener('click', () => go(1));
addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); if (e.key === 'Escape') hideCard(); });

// pointer: swipe + mouse parallax + taps
stage.addEventListener('pointerdown', (e) => {
  if (anim) return;
  drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: performance.now(), moved: false, lastX: e.clientX, lastT: performance.now(), v: 0 };
  stage.setPointerCapture(e.pointerId);
});
stage.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse' && !drag) {
    const p = L.poster;
    tilt.tx = Math.max(-1, Math.min(1, (e.clientX - (p.x + p.w / 2)) / (p.w * 0.6)));
    tilt.ty = Math.max(-1, Math.min(1, (e.clientY - (p.y + p.h / 2)) / (p.h * 0.6)));
    req();
  }
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x0;
  if (Math.abs(dx) > 6) { drag.moved = true; stage.classList.add('dragging'); }
  const now = performance.now();
  drag.v = (e.clientX - drag.lastX) / Math.max(1, now - drag.lastT); drag.lastX = e.clientX; drag.lastT = now;
  if (drag.moved) { slide = dx; req(); }
});
const endDrag = (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  stage.classList.remove('dragging');
  const d = drag; drag = null;
  if (!d.moved) { tap(e.clientX, e.clientY); return; }
  const th = L.step * 0.18;
  if (slide < -th || d.v < -0.45) go(1, slide);
  else if (slide > th || d.v > 0.45) go(-1, slide);
  else go(0, slide);
};
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);

// ---------- village card ----------
const card = document.getElementById('card'), cardTitle = document.getElementById('cardTitle');
function tap(x, y) {
  const b = poster(cur);
  if (!b) return;
  if (L.wall && (x < L.poster.x || x > L.poster.x + L.poster.w)) { go(x < L.poster.x ? -1 : 1); return; }
  let best = null;
  for (const lb of b.labels) {
    if (lb.sx == null) continue;
    const [hx, hy, hw, hh] = lb.hit;
    const ox = lb.sx - L.art.x, oy = lb.sy - L.art.y;
    if (x >= L.art.x + hx + ox && x <= L.art.x + hx + hw + ox && y >= L.art.y + hy + oy && y <= L.art.y + hy + hh + oy) best = lb;
  }
  if (best) showCard(best.p); else hideCard();
}
function showCard(p) {
  const S = SERIES[cur];
  card.hidden = false;
  const w = card.clientWidth - 36, dpr = L.dpr;
  cardTitle.width = w * dpr; cardTitle.height = 30 * dpr;
  const g = cardTitle.getContext('2d'); g.scale(dpr, dpr);
  let fs = 22; const mw = measure(p.n, 'display', 0.08);
  fs = Math.min(fs, (w - 4) / mw);
  drawText(g, p.n, 0, 26, fs, { color: S.pal.ink, shadow: [1.5, 1.5], shadowColor: S.pal.accent });
  const km = (p.d / 1000).toLocaleString('ca', { maximumFractionDigits: 1 });
  document.getElementById('cardMeta').textContent = `${p.peak ? 'Cim' : 'Poble'} · ${p.alt != null ? p.alt.toLocaleString('ca') + ' m' : ''} · a ${km} km`;
  const desc = (p.desc || '').split(/(?<=\.)\s/)[0] || 'Un racó de la plana cerdana.';
  document.getElementById('cardDesc').textContent = desc.length > 220 ? desc.slice(0, 217).replace(/\s\S*$/, '') + '…' : desc;
}
function hideCard() { card.hidden = true; }

// ---------- tilt (device orientation) ----------
const tiltBtn = document.getElementById('tilt');
let tiltOn = false, base = null;
function onOrient(e) {
  if (e.gamma == null) return;
  if (!base) base = { b: e.beta, g: e.gamma };
  tilt.tx = Math.max(-1, Math.min(1, (e.gamma - base.g) / 22));
  tilt.ty = Math.max(-1, Math.min(1, (e.beta - base.b) / 22));
  req();
}
async function enableTilt() {
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      const r = await DeviceOrientationEvent.requestPermission();
      if (r !== 'granted') return;
    }
    addEventListener('deviceorientation', onOrient); tiltOn = true; base = null;
    tiltBtn.setAttribute('aria-pressed', 'true');
  } catch { /* not available */ }
}
tiltBtn.setAttribute('aria-pressed', 'false');
tiltBtn.addEventListener('click', () => {
  if (tiltOn) { removeEventListener('deviceorientation', onOrient); tiltOn = false; tilt.tx = tilt.ty = 0; tiltBtn.setAttribute('aria-pressed', 'false'); req(); }
  else enableTilt();
});
if (!('DeviceOrientationEvent' in window) || matchMedia('(hover: hover) and (pointer: fine)').matches) tiltBtn.hidden = true;
else if (typeof DeviceOrientationEvent.requestPermission !== 'function') enableTilt();

// ---------- lifecycle ----------
let rt = 0;
addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { layout(); built.clear(); ensure(); req(); }, 150); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) req(); });
const q = new URLSearchParams(location.search);
if (q.has('p')) cur = Math.max(0, Math.min(N - 1, (+q.get('p') || 1) - 1));
layout(); syncUi(); ensure(); req();
window.__cartell = { go, tilt, get cur() { return cur; }, showCard, poster: () => poster(cur) };
