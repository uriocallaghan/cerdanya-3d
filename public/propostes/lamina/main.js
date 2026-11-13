// «Làmina d'escola» — engine: data loading, tiled high-resolution painting, pan/pinch view,
// taps on markers/villages/key, and the pull-down chart swap animation.
import { makeTextures } from './paint.js';
import { buildChart, placeMapLabels, CW, CHH, PANEL } from './chart.js';
import { SPECIES, SPN, drawMarker } from './section.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#c'); const ctx = canvas.getContext('2d');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
let DPR = Math.min(2, devicePixelRatio || 1);
let VW = innerWidth, VH = innerHeight;

const NOTES = {
  poplar: 'Arbre alt i esvelt de ribera; les seves fulles tremolen amb el vent.',
  alder: 'Viu amb els peus a l’aigua i subjecta les ribes del riu.',
  heron: 'Pesca immòbil a la vora del Segre, sobre una sola pota.',
  trout: 'Peix d’aigües fredes i netes, amb taquetes vermelles.',
  stork: 'De pas per la plana, busca cucs i granotes als prats.',
  wheat: 'El blat es dalla a l’estiu i la palla s’amuntega en pallers.',
  poppy: 'Flor vermella que tenyeix els camps de blat.',
  narcissus: 'A la primavera blanqueja els prats de dall humits.',
  cow: 'Pastura als prats de la plana; a l’estiu puja a la muntanya.',
  horse: 'Cavall robust i de pèl fosc, criat en llibertat.',
  oak: 'Roure dels vessants assolellats i més baixos.',
  pine: 'Tronc ataronjat a dalt: el pi més comú de l’estatge montà.',
  squirrel: 'S’enfila pels pins i amaga pinyes per a l’hivern.',
  deer: 'El cérvol més petit; surt als clars del bosc a trenc d’alba.',
  fox: 'Ronda per les vores del bosc i dels prats.',
  fir: 'Arbre fosc de les obagues humides, de copa en forma de con.',
  mpine: 'El pi que puja més amunt: marca el límit del bosc.',
  grouse: 'Gran ocell del bosc subalpí; el mascle fa la roda amb la cua.',
  rhodo: 'Arbust de flors rosades que floreix a l’inici de l’estiu.',
  gentian: 'Flor d’un blau intens dels prats alpins.',
  edelweiss: 'Flor de pelussa blanca que viu entre les roques.',
  butterfly: 'Papallona blanca amb ulls vermells, dels prats alts.',
  marmot: 'Xiula per avisar del perill i hiverna sota terra.',
  sheep: 'A l’estiu els ramats pugen als prats alpins amb el pastor i el gos.',
  chamois: 'Salta per les roques amb agilitat; té les banyes en ganxo.',
  chough: 'Ocell negre de bec groc que vola en estols vora els cims.',
  eagle: 'Plana sobre les carenes buscant preses.',
  vulture: 'El gran voltor dels Pirineus, que s’alimenta d’ossos.',
};

// ---------------------------------------------------------------- loading
const toGrid = (lng, lat) => {
  const n = 2 ** 11 * 256; const x = ((lng + 180) / 360) * n; const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n; return [x - 1032 * 256, y - 755 * 256];
};
async function loadDEM() {
  const W = 1280, H = 1024; const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true });
  await Promise.all(Array.from({ length: 20 }, async (_, i) => {
    const tx = i % 5, ty = (i / 5) | 0;
    const r = await fetch(`/tiles/v2/dem/11/${1032 + tx}/${755 + ty}.webp`); const bm = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    g.drawImage(bm, tx * 256, ty * 256);
  }));
  const d = g.getImageData(0, 0, W, H).data; const e = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) e[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
  return { e, W, H };
}
function paintRelief(dem, bbox) {
  const { e, W } = dem; const x0 = Math.floor(bbox.x0), y0 = Math.floor(bbox.y0);
  const w = Math.ceil(bbox.x1 - bbox.x0), h = Math.ceil(bbox.y1 - bbox.y0);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); const im = g.createImageData(w, h);
  const stops = [[900, [214, 226, 150]], [1150, [200, 222, 128]], [1350, [160, 200, 108]], [1650, [104, 160, 104]], [2100, [86, 140, 104]], [2350, [190, 196, 138]], [2650, [212, 200, 190]], [2900, [246, 244, 238]]];
  const col = (m) => { for (let i = 1; i < stops.length; i++) if (m < stops[i][0]) { const [a, ca] = stops[i - 1], [b, cb] = stops[i]; const t = Math.max(0, (m - a) / (b - a)); return [ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t]; } return stops[stops.length - 1][1]; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = x + x0, gy = y + y0; const i = gy * W + gx; const m = e[i];
    const o = (y * w + x) * 4; if (!(m > 1)) { im.data[o + 3] = 0; continue; }
    const dx = (e[i + 1] || m) - (e[i - 1] || m), dy = (e[i + W] || m) - (e[i - W] || m);
    const sh = Math.max(0.55, Math.min(1.25, 1 + (-dx - dy) / 260));
    const c3 = col(m); const warm = sh > 1 ? (sh - 1) * 0.5 : 0;
    im.data[o] = Math.min(255, c3[0] * sh + warm * 40); im.data[o + 1] = Math.min(255, c3[1] * sh + warm * 30); im.data[o + 2] = Math.min(255, c3[2] * (sh < 1 ? 0.92 + sh * 0.1 : sh)); im.data[o + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  return c;
}

let data, places, assets;
async function load() {
  const [d, pl, mu, dem] = await Promise.all([
    fetch('./data.json').then((r) => r.json()),
    fetch('/data/places.geojson').then((r) => r.json()),
    fetch('/data/municipalities.geojson').then((r) => r.json()),
    loadDEM(),
  ]);
  data = d;
  places = pl.features.map((f) => ({ ...f.properties, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }));
  const rings = [];
  for (const f of mu.features) { const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates; for (const p of polys) rings.push(p[0].map(([lng, lat]) => toGrid(lng, lat))); }
  const bbox = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
  for (const r of rings) for (const [x, y] of r) { bbox.x0 = Math.min(bbox.x0, x); bbox.y0 = Math.min(bbox.y0, y); bbox.x1 = Math.max(bbox.x1, x); bbox.y1 = Math.max(bbox.y1, y); }
  bbox.x0 -= 4; bbox.y0 -= 4; bbox.x1 += 4; bbox.y1 += 4;
  const relief = paintRelief(dem, bbox);
  assets = { tex: makeTextures(), map: { relief, munis: rings, bbox, places: { placed: placeMapLabels(places, bbox, toGrid) } } };
}

// ---------------------------------------------------------------- scene & tiles
let si = 1; let scene = null;
const TS = 256; const P0 = 1 / 16; const LMAX = 7;
let cache = new Map(); // key → {c, L, tx, ty}
const MAXT = 110; const pool = [];
function getCanvas() { const c = pool.pop() || document.createElement('canvas'); c.width = TS; c.height = TS; return c; }
function evict(map) { while (map.size > MAXT) { const k = map.keys().next().value; pool.push(map.get(k).c); map.delete(k); } }

const stats = { tiles: 0, ms: 0, max: 0, ready: 0 };
function renderTile(sc, L, tx, ty) {
  const tStart = performance.now();
  const p = P0 * 2 ** L; const ws = TS / p;
  const rect = { x0: tx * ws, y0: ty * ws, x1: (tx + 1) * ws, y1: (ty + 1) * ws };
  const c = getCanvas(); const g = c.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, TS, TS);
  g.setTransform(p, 0, 0, p, -tx * TS, -ty * TS);
  for (const it of sc.items) {
    if (it.x1 < rect.x0 || it.x0 > rect.x1 || it.y1 < rect.y0 || it.y0 > rect.y1) continue;
    g.save(); it.draw(g, p, rect); g.restore();
  }
  // material overlays, clipped to the paper
  if (rect.x1 > 0 && rect.x0 < CW && rect.y1 > 0 && rect.y0 < CHH) {
    const T = assets.tex;
    g.save(); g.beginPath(); g.rect(0, 26, CW, CHH - 52); g.clip();
    const mot = g.createPattern(T.mot, 'repeat'); mot.setTransform(new DOMMatrix().scale(2.4));
    g.globalCompositeOperation = 'multiply'; g.globalAlpha = 0.2; g.fillStyle = mot; g.fillRect(rect.x0, rect.y0, ws, ws);
    if (p >= 0.9) {
      const lin = g.createPattern(T.lin, 'repeat'); lin.setTransform(new DOMMatrix().scale(0.42));
      g.globalAlpha = Math.min(0.13, (p - 0.9) * 0.08 + 0.06); g.fillStyle = lin; g.fillRect(rect.x0, rect.y0, ws, ws);
    }
    if (rect.y1 > PANEL.y0 && rect.y0 < PANEL.y1) {
      const br = g.createPattern(T.brush, 'repeat'); br.setTransform(new DOMMatrix().scale(1.1, 0.7));
      g.beginPath(); g.rect(PANEL.x0, PANEL.y0, PANEL.x1 - PANEL.x0, PANEL.y1 - PANEL.y0); g.clip();
      g.globalCompositeOperation = 'overlay'; g.globalAlpha = 0.22; g.fillStyle = br; g.fillRect(rect.x0, rect.y0, ws, ws);
    }
    g.restore();
  }
  const dt = performance.now() - tStart; stats.tiles++; stats.ms += dt; stats.max = Math.max(stats.max, dt);
  return { c, L, tx, ty };
}

// ---------------------------------------------------------------- view
const view = { s: 0.2, ox: 0, oy: 0 };
let fitS = 0.2;
const UI_TOP = 46, UI_BOT = 86;
let homeS = 0.2;
function fit() {
  const availH = VH - UI_TOP - UI_BOT;
  fitS = Math.min((VW - 10) / (CW + 150), availH / (CHH + 300));
  view.s = fitS; view.ox = (VW - CW * fitS) / 2; view.oy = UI_TOP + (availH - (CHH + 300) * fitS) / 2 + 300 * fitS;
  homeS = fitS;
  if (VW > VH * 1.1) { // landscape: open on the title and the section, the key is a scroll away
    const s = Math.min((VW - 40) / (CW + 150), (VH - 30 - UI_BOT) / 1850);
    if (s > fitS * 1.3) { view.s = homeS = s; view.ox = (VW - CW * s) / 2; view.oy = 14 + 300 * s; }
  }
}
function clampView() {
  view.s = Math.max(fitS * 0.85, Math.min(5, view.s));
  const cw = CW * view.s, ch = CHH * view.s;
  const mx = Math.max(VW * 0.5, (VW - cw) / 2 + 40), my = Math.max(VH * 0.5, (VH - ch) / 2 + 40);
  view.ox = Math.min(mx, Math.max(VW - cw - mx + (cw < VW ? 0 : 0), view.ox));
  view.oy = Math.min(my + 60 * view.s + UI_TOP, Math.max(VH - ch - my, view.oy));
  if (cw < VW) view.ox = Math.min(Math.max(view.ox, -cw * 0.25), VW - cw * 0.75);
}
const toWorld = (x, y) => [(x - view.ox) / view.s, (y - view.oy) / view.s];
function levelFor(s) { return Math.max(0, Math.min(LMAX, Math.ceil(Math.log2((s * DPR) / P0) - 0.2))); }

// ---------------------------------------------------------------- frame loop
let dirty = true, needTiles = true, readySet = false;
let roll = null; // {phase, t0, from, to}
let pendingScene = null, pendingCache = null;
let highlight = null; // {x,y,n, t0}

function visibleTiles(L) {
  const p = P0 * 2 ** L, ws = TS / p;
  const [wx0, wy0] = toWorld(0, 0), [wx1, wy1] = toWorld(VW, VH);
  const tx0 = Math.floor(Math.max(-140, wx0) / ws), tx1 = Math.floor(Math.min(CW + 140, wx1) / ws);
  const ty0 = Math.floor(Math.max(-340, wy0) / ws), ty1 = Math.floor(Math.min(CHH + 60, wy1) / ws);
  const out = []; const cx = (wx0 + wx1) / 2, cy = (wy0 + wy1) / 2;
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) out.push([tx, ty, Math.hypot((tx + 0.5) * ws - cx, (ty + 0.5) * ws - cy)]);
  out.sort((a, b) => a[2] - b[2]);
  return out;
}
function work(budget) {
  const t0 = performance.now(); let any = false;
  const sc = pendingScene || scene; const map = pendingScene ? pendingCache : cache;
  const L = levelFor(view.s);
  for (const [tx, ty] of visibleTiles(L)) {
    const k = `${L}:${tx}:${ty}`;
    if (map.has(k)) continue;
    map.set(k, renderTile(sc, L, tx, ty)); evict(map); any = true; dirty = true;
    if (performance.now() - t0 > budget) return true;
  }
  if (pendingScene) { // new chart fully rendered behind the rolled-up paper
    scene = pendingScene; for (const v of cache.values()) pool.push(v.c); cache = pendingCache; pendingScene = null; pendingCache = null;
    if (roll && roll.phase === 'wait') { roll = { phase: 'down', t0: performance.now() }; }
    dirty = true; return true;
  }
  return any;
}
function drawTiles(map, clipY) {
  const L = levelFor(view.s);
  ctx.save();
  if (clipY != null) { ctx.beginPath(); ctx.rect(0, 0, canvas.width, Math.max(0, (clipY * view.s + view.oy) * DPR)); ctx.clip(); }
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'medium';
  for (let lv = Math.max(0, L - 4); lv <= L; lv++) {
    const p = P0 * 2 ** lv, ws = TS / p;
    for (const [tx, ty] of visibleTiles(lv)) {
      const t = map.get(`${lv}:${tx}:${ty}`); if (!t) continue;
      if (lv < L) { // skip coarse tile if all finer tiles exist (cheap check: centre one)
        const q = 2 ** (L - lv); const fx = tx * q + (q >> 1), fy = ty * q + (q >> 1);
        if (q <= 2 && map.has(`${L}:${fx}:${fy}`) && map.has(`${L}:${tx * q}:${ty * q}`)) continue;
      }
      const x = (tx * ws * view.s + view.ox) * DPR, y = (ty * ws * view.s + view.oy) * DPR, w = ws * view.s * DPR;
      const xr = Math.round(x), yr = Math.round(y);
      ctx.drawImage(t.c, xr, yr, Math.round(x + w) - xr + 0.5, Math.round(y + w) - yr + 0.5);
    }
  }
  ctx.restore();
}
function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden) return;
  if (anim) stepAnim(now);
  if (needTiles || pendingScene) needTiles = work(pendingScene ? 40 : 12);
  if (!readySet && !needTiles && !pendingScene && !dirty) { readySet = true; stats.ready = Math.round(performance.now()); document.documentElement.dataset.ready = 'true'; setTimeout(() => { const h = $('#hint'); if (h) h.style.opacity = '0'; }, 6000); }
  if (!dirty && !roll && !highlight) return;
  dirty = false;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
  let clipY = null;
  if (roll) {
    const T = performance.now() - roll.t0; const UP = reduced ? 1 : 750, DOWN = reduced ? 1 : 950;
    const ease = (u) => u * u * (3 - 2 * u);
    if (roll.phase === 'up') { const u = Math.min(1, T / UP); clipY = CHH + 30 - (CHH - 30) * ease(u); if (u >= 1) roll = { phase: 'wait', t0: performance.now() }; }
    else if (roll.phase === 'wait') clipY = 60;
    else { const u = Math.min(1, T / DOWN); const e = 1 - Math.pow(1 - u, 3); clipY = 60 + (CHH - 30) * e + (u < 1 ? Math.sin(u * 9) * 8 * (1 - u) : 0); if (u >= 1) { roll = null; clipY = null; } }
  }
  drawTiles(cache, clipY);
  if (clipY != null) drawRollRod(clipY);
  if (highlight) drawHighlight(now);
}
function drawRollRod(y) {
  ctx.save(); ctx.setTransform(view.s * DPR, 0, 0, view.s * DPR, view.ox * DPR, view.oy * DPR);
  const r = 30;
  ctx.fillStyle = 'rgba(60,40,20,0.22)'; ctx.fillRect(0, y + r - 6, CW, 14);
  // rolled paper
  const pg = ctx.createLinearGradient(0, y - r, 0, y + r); pg.addColorStop(0, '#d8c79c'); pg.addColorStop(0.4, '#f4ead0'); pg.addColorStop(1, '#a8925e');
  ctx.fillStyle = pg; ctx.fillRect(0, y - r, CW, r * 2);
  ctx.strokeStyle = 'rgba(120,90,50,0.35)'; ctx.lineWidth = 1.5; for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo(0, y - r + k * 13); ctx.lineTo(CW, y - r + k * 13); ctx.stroke(); }
  const gr = ctx.createLinearGradient(0, y - 22, 0, y + 22);
  gr.addColorStop(0, '#7a4e2c'); gr.addColorStop(0.3, '#d8a26a'); gr.addColorStop(1, '#4e2e18');
  ctx.fillStyle = gr;
  for (const s of [-1, 1]) { const x = s < 0 ? -10 : CW + 10; ctx.fillRect(Math.min(x, x + s * 40), y - 22, 40, 44); ctx.beginPath(); ctx.ellipse(x + s * 50, y, 20, 28, 0, 0, 6.283); ctx.fill(); }
  ctx.restore();
}
function drawHighlight(now) {
  const h = highlight; const u = (now - h.t0) / 1000;
  ctx.save(); ctx.setTransform(view.s * DPR, 0, 0, view.s * DPR, view.ox * DPR, view.oy * DPR);
  const k = 1 / view.s;
  for (const [x, y] of h.pts) {
    const r = (18 + 6 * Math.sin(u * 4)) * Math.max(1, k * 0.6);
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.strokeStyle = 'rgba(176,40,28,0.85)'; ctx.lineWidth = 2.5 * Math.max(1, k * 0.5); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, r + 5 * Math.max(1, k * 0.6), 0, 6.283); ctx.strokeStyle = 'rgba(255,248,226,0.8)'; ctx.lineWidth = 1.5 * Math.max(1, k * 0.5); ctx.stroke();
  }
  if (h.marker) drawMarker(ctx, h.marker.x, h.marker.y, h.marker.n, null, null, true);
  ctx.restore();
  if (u > 6) { highlight = null; dirty = true; }
}

// ---------------------------------------------------------------- view animation
let anim = null;
function flyTo(wx, wy, s, ms = 700) {
  const from = { ...view }; const toS = s;
  const toOx = VW / 2 - wx * toS, toOy = (VH - UI_BOT + UI_TOP) / 2 - wy * toS;
  anim = { from, to: { s: toS, ox: toOx, oy: toOy }, t0: performance.now(), ms: reduced ? 1 : ms };
}
function stepAnim(now) {
  const u = Math.min(1, (now - anim.t0) / anim.ms); const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  // interpolate in log-scale for zoom, keep the focus point smooth
  const ls = Math.log(anim.from.s) + (Math.log(anim.to.s) - Math.log(anim.from.s)) * e; view.s = Math.exp(ls);
  view.ox = anim.from.ox + (anim.to.ox - anim.from.ox) * e; view.oy = anim.from.oy + (anim.to.oy - anim.from.oy) * e;
  dirty = true; needTiles = true;
  if (u >= 1) { anim = null; clampView(); }
}

// ---------------------------------------------------------------- input
const pointers = new Map(); let gesture = null; let lastTap = 0;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now() });
  anim = null;
  startGesture();
});
function startGesture() {
  const pts = [...pointers.values()];
  if (pts.length === 1) gesture = { kind: 'pan', x: pts[0].x, y: pts[0].y, ox: view.ox, oy: view.oy, moved: false };
  else if (pts.length >= 2) {
    const [a, b] = pts; const d = Math.hypot(a.x - b.x, a.y - b.y); const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    gesture = { kind: 'pinch', d, cx, cy, s: view.s, wx: (cx - view.ox) / view.s, wy: (cy - view.oy) / view.s, moved: true };
  }
}
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId); if (!p) return; p.x = e.clientX; p.y = e.clientY;
  if (!gesture) return;
  if (gesture.kind === 'pan') {
    const dx = p.x - gesture.x, dy = p.y - gesture.y;
    if (Math.hypot(p.x - p.x0, p.y - p.y0) > 6) gesture.moved = true;
    view.ox = gesture.ox + dx; view.oy = gesture.oy + dy;
  } else {
    const [a, b] = [...pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    view.s = Math.max(fitS * 0.85, Math.min(5, gesture.s * (d / gesture.d)));
    view.ox = cx - gesture.wx * view.s; view.oy = cy - gesture.wy * view.s;
  }
  clampView(); dirty = true; needTiles = true;
});
function endPointer(e) {
  const p = pointers.get(e.pointerId); if (!p) return;
  pointers.delete(e.pointerId);
  const wasTap = gesture && gesture.kind === 'pan' && !gesture.moved && performance.now() - p.t0 < 450;
  if (pointers.size === 0) {
    if (wasTap) {
      const now = performance.now();
      if (now - lastTap < 300) { lastTap = 0; const [wx, wy] = toWorld(p.x, p.y); flyTo(wx, wy, Math.min(5, view.s * 2.2), 450); hideCard(); }
      else { lastTap = now; onTap(p.x, p.y); }
    }
    gesture = null;
  } else startGesture();
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault(); anim = null;
  const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018));
  const [wx, wy] = toWorld(e.clientX, e.clientY);
  view.s = Math.max(fitS * 0.85, Math.min(5, view.s * k)); view.ox = e.clientX - wx * view.s; view.oy = e.clientY - wy * view.s;
  clampView(); dirty = true; needTiles = true;
}, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());

function onTap(x, y) {
  if (!scene || roll) return;
  const [wx, wy] = toWorld(x, y); const tol = 14 / view.s;
  let best = null, bd = Infinity;
  for (const h of scene.hits) {
    if (h.kind === 'marker') { const d = Math.hypot(wx - h.x, wy - h.y); if (d < Math.max(h.r, tol) && d < bd) { bd = d; best = h; } }
    else { const pad = h.kind === 'legend' ? 0 : tol * 0.6; if (wx >= h.x0 - pad && wx <= h.x1 + pad && wy >= h.y0 - pad && wy <= h.y1 + pad) { const d = Math.hypot(wx - (h.x0 + h.x1) / 2, wy - (h.y0 + h.y1) / 2) * (h.kind === 'legend' ? 3 : 1); if (d < bd) { bd = d; best = h; } } }
  }
  if (!best) { hideCard(); highlight = null; dirty = true; return; }
  if (best.kind === 'marker' || best.kind === 'legend') showSpecies(best.sp, best.kind === 'legend');
  else showPlace(best);
}
function showSpecies(sp, fly) {
  const n = SPN[sp]; const s = SPECIES[n - 1];
  const m = scene.markers.find((q) => q.sp === sp);
  const cell = scene.legend.find((c) => c.sp === sp);
  const pts = []; if (m) pts.push([m.ax, m.ay]);
  highlight = { pts, marker: m ? { x: m.x, y: m.y, n } : null, t0: performance.now() };
  if (cell) highlight.pts.push([cell.x0 + 160, (cell.y0 + cell.y1) / 2 - 12]);
  dirty = true;
  showCard(`<b class="num">${n}</b><div><h2>${s.n}</h2><i>${s.l}</i><p>${NOTES[sp] || ''}</p>${m ? '' : '<p class="muted">No apareix en aquest tall.</p>'}</div>`);
  if (fly && m) flyTo(m.ax, m.ay, Math.max(view.s, Math.min(3, fitS * 9)), 900);
}
function showPlace(h) {
  const p = places.find((q) => q.name === h.name);
  const alt = p?.altitude ?? null;
  const desc = (p?.description || '').split(/(?<=\.)\s/)[0];
  highlight = { pts: [[h.cx, h.cy]], t0: performance.now() }; dirty = true;
  showCard(`<div><h2>${h.name}</h2><i>${p?.municipality && p.municipality !== h.name ? p.municipality + ' · ' : ''}${alt ? alt.toLocaleString('ca') + ' m' : estAlt(h.name)}</i><p>${desc}</p></div>`);
}
function estAlt(name) {
  for (const S of data.sections) { const v = S.villages.find((q) => q.name === name); if (v) return `≈ ${Math.round(v.h / 10) * 10} m`; }
  return '';
}
const card = $('#card');
function showCard(html) { card.innerHTML = html; card.classList.add('on'); }
function hideCard() { card.classList.remove('on'); }
card.addEventListener('click', hideCard);

// ---------------------------------------------------------------- section switch
const tabs = [...document.querySelectorAll('#tabs button')];
function setTabs() { tabs.forEach((b, i) => b.setAttribute('aria-pressed', i === si ? 'true' : 'false')); }
tabs.forEach((b, i) => b.addEventListener('click', () => {
  if (i === si || roll || pendingScene) return;
  si = i; setTabs(); hideCard(); highlight = null;
  roll = { phase: 'up', t0: performance.now() };
  setTimeout(() => {
    pendingScene = buildChart(data, si, assets); pendingCache = new Map(); needTiles = true;
  }, reduced ? 0 : 760);
}));

// ---------------------------------------------------------------- boot
function resize() {
  VW = innerWidth; VH = innerHeight; DPR = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(VW * DPR); canvas.height = Math.round(VH * DPR);
  canvas.style.width = VW + 'px'; canvas.style.height = VH + 'px';
  const wasFit = !scene || Math.abs(view.s - homeS) < 1e-6; fit(); if (!wasFit) clampView();
  dirty = true; needTiles = true;
}
addEventListener('resize', resize);
(async () => {
  resize();
  await load();
  scene = buildChart(data, si, assets); setTabs();
  window.__lamina = { stats, view, scene: () => scene, flyTo, showSpecies, toWorld, fit: () => { fit(); dirty = true; needTiles = true; } };
  requestAnimationFrame(frame);
})();
