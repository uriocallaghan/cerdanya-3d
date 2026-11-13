// «Collage» — the Cerdanya as a picture-book page of painted tissue papers.
import { buildLibrary, rng } from './paper.js';
import { World, TILT } from './world.js';
import { setLib, pat, sun as makeSun, cloud as makeCloud, balloon as makeBalloon, bird as makeBird, SHADOW } from './sprites.js';
import { composeLand, composeFar, villageSprite, sizes } from './compose.js';

const cv = document.getElementById('c'), ctx = cv.getContext('2d');
const $ = (s) => document.querySelector(s);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DEBUG = /[?&]debug/.test(location.search);
let W = 0, H = 0, dpr = 1;
const PAGE = { x0: -140, x1: 780, top: -300, bottom: 486 * TILT };
const view = { cx: 337, cy: 60, sc: 1.75 };
let SC0 = 1.75, ANCHOR = { x: 337, y: 60 };
if (DEBUG) window.__collage = { view };
let lib, world;

// ---------- layers & parallax -------------------------------------------------------
// f = how strongly a layer follows the camera (1 = glued to the land)
const xf = (f, out) => { out.s = SC0 * Math.pow(view.sc / SC0, f); out.cx = ANCHOR.x + (view.cx - ANCHOR.x) * f; out.cy = ANCHOR.y + (view.cy - ANCHOR.y) * f; return out; };
const LX = { s: 1, cx: 0, cy: 0 }; // scratch, reused every frame
const sx = (L, x) => (x - L.cx) * L.s + W / 2, sy = (L, y) => (y - L.cy) * L.s + H / 2;
const scMin = () => Math.max(W / (PAGE.x1 - PAGE.x0), Math.min(W / 640, H / (PAGE.bottom + 210)));
const SC_MAX = 16;

function clampView() {
  view.sc = Math.max(scMin(), Math.min(SC_MAX, view.sc));
  const hw = W / 2 / view.sc, hh = H / 2 / view.sc;
  view.cx = PAGE.x1 - PAGE.x0 <= hw * 2 ? (PAGE.x0 + PAGE.x1) / 2 : Math.max(PAGE.x0 + hw, Math.min(PAGE.x1 - hw, view.cx));
  const top = Math.min(PAGE.top, PAGE.bottom - hh * 2);
  view.cy = Math.max(top + hh, Math.min(PAGE.bottom - hh, view.cy));
}

// ---------- cached composed layers ---------------------------------------------------
// The collage is composed (by a worker when possible) for the current view plus a
// margin; between compositions the last cut is simply moved and scaled.
const MARGIN = 0.2, FAR_F = 0.62;
const land = { img: null, V: null }, far = { img: null, V: null };
let labels = [], reqId = 0, pending = null, composer = null;
function viewFor(f) {
  xf(f, LX);
  const pw = W / LX.s, ph = H / LX.s;
  return { dpr, sc: LX.s, s: LX.s * dpr, x0: LX.cx - pw * (0.5 + MARGIN), y0: LX.cy - ph * (0.5 + MARGIN), cw: Math.ceil(W * (1 + 2 * MARGIN) * dpr), ch: Math.ceil(H * (1 + 2 * MARGIN) * dpr) };
}
function startCompose() {
  const Vl = viewFor(1), Vf = viewFor(FAR_F);
  Vl.skip = popped ? popped.place.name : null;
  pending = { id: ++reqId, V: Vl };
  composer.compose(pending.id, Vl, Vf);
}
function onComposed(id, landImg, farImg, Vl, Vf) {
  if (id !== reqId) { landImg.close?.(); farImg.close?.(); return; }
  land.img?.close?.(); far.img?.close?.();
  land.img = landImg; land.V = Vl; far.img = farImg; far.V = Vf;
  pending = null; placeLabels(); dirty = true;
}
function covers(V) {
  if (!V) return false;
  if (Math.abs(Math.log(view.sc / V.sc)) > 0.03) return false;
  const x0 = view.cx - W / 2 / view.sc, y0 = view.cy - H / 2 / view.sc, cw = V.cw / V.s, ch = V.ch / V.s;
  return !(x0 < V.x0 - 1 || y0 < V.y0 - 1 || x0 + W / view.sc > V.x0 + cw + 1 || y0 + H / view.sc > V.y0 + ch + 1);
}
function drawCache(c, f) {
  const V = c.V; if (!V) return;
  xf(f, LX);
  const x = sx(LX, V.x0) * dpr, y = sy(LX, V.y0) * dpr, k = LX.s / V.sc;
  ctx.drawImage(c.img, x, y, c.img.width * k, c.img.height * k);
}
// worker composer (OffscreenCanvas) with a main-thread fallback
function workerComposer(onWorld) {
  const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  w.onmessage = (e) => { const m = e.data; if (m.type === 'world') { if (DEBUG) console.warn('worker world ms', m.ms.toFixed(0)); onWorld(m.places); } else if (m.type === 'done') onComposed(m.id, m.land, m.far, m.Vl, m.Vf); };
  w.onerror = (e) => console.warn('worker error', e.message);
  w.postMessage({ type: 'init', base: new URL('./', location.href).href });
  return { compose: (id, Vl, Vf) => w.postMessage({ type: 'compose', id, Vl, Vf }) };
}
function localComposer(onWorld) {
  let full = null, wd = null, job = null;
  const pairs = [[document.createElement('canvas'), document.createElement('canvas')], [document.createElement('canvas'), document.createElement('canvas')]];
  let flip = 0;
  (async () => {
    full = buildLibrary(ctx); setLib(full);
    const w = new World(); await w.load(new URL('./', location.href).href); w.analyze(); wd = w; onWorld(w.places);
  })();
  return {
    compose(id, Vl, Vf) { job = { id, Vl, Vf, gen: null }; },
    pump(budget) {
      if (!job || !wd) return;
      if (!job.gen) {
        const [lc, fc] = pairs[flip]; lc.width = job.Vl.cw; lc.height = job.Vl.ch; fc.width = job.Vf.cw; fc.height = job.Vf.ch;
        const j = job; job.gen = (function* () { yield* composeFar(full, fc, j.Vf); yield* composeLand(wd, full, lc, j.Vl); })(); job.c = [lc, fc];
      }
      const t0 = performance.now();
      while (performance.now() - t0 < budget) if (job.gen.next().done) { const j = job; job = null; flip ^= 1; onComposed(j.id, j.c[0], j.c[1], j.Vl, j.Vf); return; }
    },
  };
}

// ---------- sky, sun, clouds, balloon, birds ------------------------------------------
let SUN, CLOUDS = [], CLOUDSPR = [], BALLOON, BIRD, skyM, skyM2;
function setupSky() {
  SUN = makeSun(150);
  CLOUDSPR = [makeCloud(3, 560), makeCloud(8, 520), makeCloud(15, 460), makeCloud(22, 620), makeCloud(31, 400)];
  BALLOON = makeBalloon(110);
  BIRD = makeBird(40);
  skyM = new DOMMatrix(); skyM2 = new DOMMatrix();
  const R = rng(12);
  // back clouds (f 0.5) across the whole page width, a couple in front (f 1.15) over the far peaks
  const spots = [[150, -150, 92], [255, -95, 70], [345, -190, 110], [415, -120, 84], [520, -165, 96], [600, -88, 66], [80, -60, 60], [470, -55, 58], [300, -250, 80], [560, -245, 70]];
  CLOUDS = spots.map(([x, y, w], i) => ({ x, y, w, f: 0.5, spr: i % CLOUDSPR.length, v: 0.3 + R() * 0.5 }));
  CLOUDS.push({ x: 228, y: -18, w: 44, f: 1.12, spr: 4, v: 0.5 }, { x: 492, y: -26, w: 50, f: 1.12, spr: 2, v: 0.4 });
}
let tAnim = 0;
function drawSky() {
  xf(0.25, LX);
  const yz = sy(LX, -330) * dpr, yh = sy(LX, 30) * dpr;
  const p = lib.sky.pattern;
  skyM.a = skyM.d = 0.95 * dpr; skyM.b = skyM.c = 0; skyM.e = sx(LX, 0) * dpr; skyM.f = sy(LX, 0) * dpr;
  p.setTransform(skyM);
  ctx.fillStyle = p; ctx.fillRect(0, 0, cv.width, cv.height);
  // a second, rotated pass of the same paper breaks the tiling
  skyM2.a = skyM2.d = 1.37 * dpr * 0.94; skyM2.b = 1.37 * dpr * 0.34; skyM2.c = -skyM2.b; skyM2.e = sx(LX, 130) * dpr; skyM2.f = sy(LX, -60) * dpr;
  p.setTransform(skyM2); ctx.globalAlpha = 0.35; ctx.fillRect(0, 0, cv.width, cv.height); ctx.globalAlpha = 1;
  if (!skyGrad || skyGrad.yz !== yz || skyGrad.yh !== yh) {
    const g = ctx.createLinearGradient(0, yz, 0, yh);
    g.addColorStop(0, 'rgba(46,120,214,0.25)'); g.addColorStop(0.45, 'rgba(120,178,236,0.15)'); g.addColorStop(0.8, 'rgba(200,226,246,0.55)'); g.addColorStop(1, 'rgba(255,243,204,0.85)');
    skyGrad = { g, yz, yh };
  }
  ctx.fillStyle = skyGrad.g; ctx.fillRect(0, 0, cv.width, cv.height);
  // sun (f 0.2) placed top-left of the opening view
  xf(0.2, LX);
  const r = 30 * LX.s * dpr, sxp = sx(LX, sunPos.x) * dpr, syp = sy(LX, sunPos.y) * dpr, sk = r / 150;
  ctx.drawImage(SUN.c, sxp - SUN.cx * sk, syp - SUN.cy * sk, SUN.c.width * sk, SUN.c.height * sk);
  for (const c of CLOUDS) if (c.f < 1) drawCloud(c);
}
let skyGrad = null, sunPos = { x: 0, y: 0 };
function drawCloud(c) {
  xf(c.f, LX);
  const spr = CLOUDSPR[c.spr], wpx = c.w * LX.s * dpr, k = wpx / spr.w;
  const drift = reduced ? 0 : ((tAnim * c.v * 0.0012) % 80);
  let x = c.x + drift; if (x > PAGE.x1 + 60) x -= 80;
  const X = sx(LX, x) * dpr - wpx / 2, Y = sy(LX, c.y) * dpr - spr.h * k * 0.8;
  if (X > cv.width || X + wpx < 0 || Y > cv.height || Y + spr.h * k < 0) return;
  ctx.drawImage(spr.c, X, Y, wpx, spr.h * k);
}
function drawFront() {
  for (const c of CLOUDS) if (c.f > 1) drawCloud(c);
  xf(1.15, LX);
  const bob = reduced ? 0 : Math.sin(tAnim / 1400) * 3;
  const bx = 395 + (reduced ? 0 : Math.sin(tAnim / 9000) * 6), by = -78 + bob;
  const bh = 26 * Math.pow(LX.s / SC0, 0.4) * SC0 * dpr, k = bh / 110;
  ctx.drawImage(BALLOON.c, sx(LX, bx) * dpr - BALLOON.ax * k, sy(LX, by) * dpr - BALLOON.ay * k, BALLOON.c.width * k, BALLOON.c.height * k);
  // birds
  for (let i = 0; i < 5; i++) {
    const fl = reduced ? 1 : 0.55 + 0.45 * Math.abs(Math.sin(tAnim / 260 + i * 1.7));
    const bxx = sx(LX, 300 + i * 9 + (i % 2) * 4 + (reduced ? 0 : (tAnim * 0.0009) % 40)) * dpr, byy = sy(LX, -128 - (i % 3) * 5 - i * 1.5) * dpr;
    const w = (10 - i) * dpr * Math.pow(LX.s / SC0, 0.3) * 1.1;
    ctx.drawImage(BIRD, bxx, byy, w, w * 0.43 * fl);
  }
}

// ---------- labels ----------------------------------------------------------------
const FONT = 'ui-rounded, "Arial Rounded MT Bold", "Nunito", "Varela Round", "Trebuchet MS", system-ui, sans-serif';
const labelCache = new Map();
function labelSprite(p) {
  const key = p.name + ':' + dpr; let s = labelCache.get(key); if (s) return s;
  const R = rng(p.name.length * 131 + p.name.charCodeAt(0));
  const c = document.createElement('canvas'), g = c.getContext('2d');
  if (p.prio >= 3) {
    // hand-cut paper letters
    const fs = (p.prio >= 4 ? 25 : 18) * dpr;
    g.font = `900 ${fs}px ${FONT}`;
    // long names are cut onto two lines ("Bellver de / Cerdanya")
    let lines = [p.name];
    if (p.name.length > 13 && p.name.includes(' ')) { const sp = [...p.name.matchAll(/ /g)].map((m) => m.index); const mid = sp.reduce((a, b) => (Math.abs(b - p.name.length / 2) < Math.abs(a - p.name.length / 2) ? b : a)); lines = [p.name.slice(0, mid), p.name.slice(mid + 1)]; }
    const lw = lines.map((l) => [...l].map((ch) => g.measureText(ch).width + fs * 0.05));
    const tw = Math.max(...lw.map((ws) => ws.reduce((a, b) => a + b, 0))), pad = fs * 0.4, lh = fs * 1.08;
    c.width = Math.ceil(tw + pad * 2); c.height = Math.ceil(fs * 0.6 + lh * lines.length + pad);
    g.font = `900 ${fs}px ${FONT}`; g.textBaseline = 'middle'; g.lineJoin = 'round';
    const papers = p.prio >= 4 ? ['red', 'orange', 'blue', 'sun'] : ['blue', 'red', 'orange', 'emerald'];
    let n = 0;
    lines.forEach((line, li) => {
      const ws = lw[li], w0 = ws.reduce((a, b) => a + b, 0); let x = pad + (tw - w0) / 2;
      const yc = c.height / 2 + (li - (lines.length - 1) / 2) * lh;
      [...line].forEach((ch, i) => {
        g.save(); g.translate(x + ws[i] / 2, yc + (R() - 0.5) * fs * 0.12); g.rotate((R() - 0.5) * 0.2);
        g.shadowColor = SHADOW; g.shadowBlur = 2.5 * dpr; g.shadowOffsetX = 0.8 * dpr; g.shadowOffsetY = 1.5 * dpr;
        g.lineWidth = fs * 0.2; g.strokeStyle = '#fffdf3'; g.strokeText(ch, -ws[i] / 2 + fs * 0.025, 0);
        g.shadowColor = 'transparent';
        g.fillStyle = pat(papers[n++ % papers.length], 0.5 * dpr, R() * 500, R() * 500); g.fillText(ch, -ws[i] / 2 + fs * 0.025, 0);
        g.restore(); x += ws[i];
      });
    });
  } else {
    // a torn strip of cream paper, lettered in ink
    const fs = (p.prio >= 2 ? 12.5 : 11) * dpr;
    g.font = `800 ${fs}px ${FONT}`;
    const tw = g.measureText(p.name).width, padx = fs * 0.55, h = fs * 1.55, m = 4 * dpr;
    c.width = Math.ceil(tw + padx * 2 + m * 2); c.height = Math.ceil(h + m * 2);
    const path = new Path2D(); const x0 = m, y0 = m, x1 = m + tw + padx * 2, y1 = m + h;
    path.moveTo(x0, y0);
    for (let x = x0; x < x1; x += 3 * dpr) path.lineTo(x, y0 + (R() - 0.5) * 1.6 * dpr);
    path.lineTo(x1 + (R() - 0.5) * dpr, y0); path.lineTo(x1 + (R() - 0.5) * dpr, y1);
    for (let x = x1; x > x0; x -= 3 * dpr) path.lineTo(x, y1 + (R() - 0.5) * 1.6 * dpr);
    path.closePath();
    g.save(); g.shadowColor = SHADOW; g.shadowBlur = 2.5 * dpr; g.shadowOffsetX = 0.8 * dpr; g.shadowOffsetY = 1.4 * dpr;
    g.fillStyle = pat(p.prio >= 2 ? 'cream' : 'white', 0.5 * dpr, R() * 500, R() * 500); g.fill(path); g.restore();
    g.font = `800 ${fs}px ${FONT}`; g.textBaseline = 'middle'; g.fillStyle = '#2c2a4a';
    g.fillText(p.name, x0 + padx, (y0 + y1) / 2 + fs * 0.04);
  }
  s = { c, w: c.width / dpr, h: c.height / dpr };
  labelCache.set(key, s); return s;
}
function placeLabels() {
  const S = sizes(view.sc), boxes = [];
  const cand = world.places.filter((p) => p.prio >= 2 || (S.smallVillages && view.sc >= 4.2 && p.kind !== 'isolated_dwelling'))
    .sort((a, b) => b.prio - a.prio || a.gy - b.gy);
  labels = [];
  for (const p of cand) {
    const x = (p.gx - view.cx) * view.sc + W / 2, y = (p.py - view.cy) * view.sc + H / 2;
    if (x < -150 || x > W + 150 || y < -100 || y > H + 100) continue;
    const s = labelSprite(p), vh = S.house * (p.prio >= 2 ? 1 : 0.8) * (2.2 + (p.prio >= 4 ? 1.1 : p.prio >= 2 ? 0.55 : 0));
    const bx = x - s.w / 2, by = y - vh - s.h + (p.prio >= 3 ? 4 : 2);
    const box = [bx + 3, by + 3, bx + s.w - 3, by + s.h - 3];
    if (boxes.some((b) => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1])) continue;
    boxes.push(box); labels.push({ p, s, dx: -s.w / 2, dy: -vh - s.h + (p.prio >= 3 ? 4 : 2) });
  }
}
function drawLabels() {
  for (const l of labels) {
    const p = l.p, x = (p.gx - view.cx) * view.sc + W / 2 + l.dx, y = (p.py - view.cy) * view.sc + H / 2 + l.dy;
    let lift2 = 0; if (popped && popped.place === p) lift2 = -6 * popT;
    if (x > W || x + l.s.w < 0 || y > H || y + l.s.h < 0) continue;
    ctx.drawImage(l.s.c, Math.round(x * dpr), Math.round((y + lift2) * dpr));
  }
}

// ---------- village pop + card ---------------------------------------------------------
let popped = null, popT = 0, popStart = 0;
const card = $('#card');
function showPlace(p) {
  popped = { place: p }; popStart = performance.now();
  card.querySelector('h2').textContent = p.name;
  card.querySelector('.alt').textContent = (p.approx ? '≈ ' : '') + p.alt.toLocaleString('ca-ES') + ' m';
  card.querySelector('.mun').textContent = p.muni && p.muni !== p.name ? p.muni : '';
  const first = (p.desc.match(/^.*?[.!?](\s|$)/) || [p.desc])[0].trim();
  card.querySelector('.desc').textContent = first;
  card.classList.add('on'); hideHint();
  startCompose(); dirty = true;
}
function hidePlace() { if (!popped) return; popped = null; card.classList.remove('on'); startCompose(); dirty = true; }
card.querySelector('button').addEventListener('click', hidePlace);
function drawPopped(now) {
  if (!popped) return;
  const p = popped.place, t = Math.min(1, (now - popStart) / 420);
  popT = reduced ? 1 : 1 - Math.pow(1 - t, 3) * Math.cos(t * 4.5);
  const sp = villageSprite(p, view.sc, dpr), x = ((p.gx - view.cx) * view.sc + W / 2) * dpr, y = ((p.py - view.cy) * view.sc + H / 2) * dpr;
  const k = 1 + 0.22 * popT, up = 5 * popT * dpr;
  ctx.save();
  ctx.shadowColor = 'rgba(46,38,112,0.45)'; ctx.shadowBlur = (3 + 10 * popT) * dpr; ctx.shadowOffsetX = (1 + 4 * popT) * dpr; ctx.shadowOffsetY = (1.5 + 7 * popT) * dpr;
  ctx.drawImage(sp.c, x - sp.ax * k, y - sp.ay * k - up, sp.c.width * k, sp.c.height * k);
  ctx.restore();
  if (t < 1) dirty = true;
}
function hitPlace(x, y) {
  let best = null, bd = 30;
  const S = sizes(view.sc);
  for (const p of world.places) {
    if (!labels.some((l) => l.p === p)) continue;
    const px = (p.gx - view.cx) * view.sc + W / 2, py = (p.py - view.cy) * view.sc + H / 2 - S.house * 1.2;
    const d = Math.hypot(px - x, py - y) - (p.prio - 1) * 3; if (d < bd) { bd = d; best = p; }
  }
  for (const l of labels) {
    const p = l.p, lx = (p.gx - view.cx) * view.sc + W / 2 + l.dx, ly = (p.py - view.cy) * view.sc + H / 2 + l.dy;
    if (x >= lx && x <= lx + l.s.w && y >= ly && y <= ly + l.s.h) return p;
  }
  return best;
}

// ---------- interaction ------------------------------------------------------------
const ptrs = new Map();
let gesture = null, vel = { x: 0, y: 0 }, inertia = false, lastTap = null, anim = null, dirty = true, hintShown = true;
function hideHint() { if (hintShown) { hintShown = false; $('#hint').classList.add('off'); } }
function zoomAbout(x, y, f) {
  const px = view.cx + (x - W / 2) / view.sc, py = view.cy + (y - H / 2) / view.sc;
  view.sc = Math.max(scMin(), Math.min(SC_MAX, view.sc * f));
  view.cx = px - (x - W / 2) / view.sc; view.cy = py - (y - H / 2) / view.sc; clampView(); dirty = true;
}
cv.addEventListener('pointerdown', (e) => {
  cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now() });
  inertia = false; anim = null; vel.x = vel.y = 0; cv.classList.add('drag');
  gesture = ptrs.size >= 2 ? pinchStart() : { kind: 'pan', moved: 0, t0: performance.now(), lt: performance.now() };
});
function pinchStart() { const [a, b] = [...ptrs.values()]; return { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, moved: 99 }; }
cv.addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (!gesture) return;
  if (gesture.kind === 'pan' && ptrs.size === 1) {
    view.cx -= dx / view.sc; view.cy -= dy / view.sc; clampView();
    gesture.moved += Math.abs(dx) + Math.abs(dy);
    const now = performance.now(), dt = Math.max(1, now - gesture.lt); gesture.lt = now;
    vel.x = vel.x * 0.6 + (dx / dt) * 0.4; vel.y = vel.y * 0.6 + (dy / dt) * 0.4;
    if (gesture.moved > 10) hideHint();
    dirty = true;
  } else if (gesture.kind === 'pinch' && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    zoomAbout(gesture.mx, gesture.my, d / gesture.d);
    view.cx -= (mx - gesture.mx) / view.sc; view.cy -= (my - gesture.my) / view.sc; clampView();
    gesture.d = d; gesture.mx = mx; gesture.my = my; hideHint();
  }
});
function endPtr(e) {
  const p = ptrs.get(e.pointerId); if (!p) return;
  ptrs.delete(e.pointerId);
  if (ptrs.size === 1 && gesture && gesture.kind === 'pinch') { gesture = { kind: 'pan', moved: 99, lt: performance.now() }; vel.x = vel.y = 0; return; }
  if (ptrs.size) return;
  cv.classList.remove('drag');
  const now = performance.now();
  if (gesture && gesture.kind === 'pan' && gesture.moved < 10 && now - p.t0 < 350) {
    const tap = { x: e.clientX, y: e.clientY, t: now };
    if (lastTap && now - lastTap.t < 330 && Math.hypot(tap.x - lastTap.x, tap.y - lastTap.y) < 40) { zoomTo(tap.x, tap.y, 2.2); lastTap = null; }
    else { lastTap = tap; const pl = hitPlace(tap.x, tap.y); if (pl) showPlace(pl); else if (popped) hidePlace(); }
  } else if (gesture && gesture.kind === 'pan' && now - gesture.lt < 80 && Math.hypot(vel.x, vel.y) > 0.05) inertia = true;
  gesture = null; dirty = true;
}
cv.addEventListener('pointerup', endPtr); cv.addEventListener('pointercancel', endPtr);
cv.addEventListener('wheel', (e) => { e.preventDefault(); anim = null; inertia = false; zoomAbout(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018))); hideHint(); }, { passive: false });
function zoomTo(x, y, f) {
  const from = { ...view }; const px = view.cx + (x - W / 2) / view.sc, py = view.cy + (y - H / 2) / view.sc;
  const toSc = Math.max(scMin(), Math.min(SC_MAX, view.sc * f));
  anim = { t0: performance.now(), d: reduced ? 1 : 420, from, toSc, px, py, x, y };
  hideHint();
}
addEventListener('keydown', (e) => { if (e.key === '+' || e.key === '=') zoomTo(W / 2, H / 2, 1.6); if (e.key === '-') zoomTo(W / 2, H / 2, 1 / 1.6); if (e.key === 'Escape') hidePlace(); });
document.addEventListener('gesturestart', (e) => e.preventDefault());

// ---------- frame loop ---------------------------------------------------------------
let idleSince = 0, lastFrame = 0, running = true;
function frame(now) {
  if (!running) return;
  requestAnimationFrame(frame);
  // camera motion
  if (anim) {
    const t = Math.min(1, (now - anim.t0) / anim.d), e = 1 - Math.pow(1 - t, 3);
    view.sc = anim.from.sc * Math.pow(anim.toSc / anim.from.sc, e);
    view.cx = anim.px - (anim.x - W / 2) / view.sc; view.cy = anim.py - (anim.y - H / 2) / view.sc; clampView();
    if (t >= 1) anim = null; dirty = true;
  }
  if (inertia) {
    const dt = Math.min(40, now - (lastFrame || now));
    view.cx -= (vel.x * dt) / view.sc; view.cy -= (vel.y * dt) / view.sc; clampView();
    const fr = Math.pow(0.94, dt / 16); vel.x *= fr; vel.y *= fr;
    if (Math.hypot(vel.x, vel.y) < 0.01) inertia = false; dirty = true;
  }
  const moving = anim || inertia || ptrs.size > 0;
  if (moving) idleSince = now;
  // re-cut the collage for the new view once the camera settles
  if (world && !moving && now - idleSince > 90 && !covers(land.V) && !(pending && covers(pending.V))) startCompose();
  if (composer && composer.pump) composer.pump(moving ? 5 : 14);
  const ambient = !reduced && now - lastFrame > 33;
  if (!dirty && !ambient) return;
  tAnim = now; lastFrame = now; dirty = false;
  draw(now);
  if (!document.documentElement.dataset.ready && land.img) {
    document.documentElement.dataset.ready = 'true';
    $('#load').classList.add('off');
  }
}
function draw(now) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  drawSky();
  drawCache(far, FAR_F);
  drawCache(land, 1);
  drawPopped(now);
  drawFront();
  drawLabels();
}
document.addEventListener('visibilitychange', () => { running = !document.hidden; if (running) { lastFrame = 0; requestAnimationFrame(frame); } });

// ---------- setup ----------------------------------------------------------------
function resize() {
  const first = !W;
  W = innerWidth; H = innerHeight; dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  if (first) {
    const portrait = W < 760;
    if (portrait) { view.sc = 1.75 * Math.max(1, W / 390); view.cx = 342; }
    else { view.sc = Math.max(scMin(), Math.min(W / 560, H / (PAGE.bottom + 190))); view.cx = 335; }
    view.cy = PAGE.bottom - 4 - H / 2 / view.sc;
    clampView();
    SC0 = view.sc; ANCHOR = { x: view.cx, y: view.cy };
    sunPos = { x: ANCHOR.x - Math.min(0.33 * W, 470) / SC0, y: ANCHOR.y + (Math.min(0.13 * H, 120) - H / 2) / SC0 };
  } else clampView();
  skyGrad = null; labelCache.clear();
  if (world) { placeLabels(); startCompose(); }
  dirty = true;
}
function paperCSS() {
  const url = (n) => `url(${lib[n].canvas.toDataURL('image/jpeg', 0.82)})`;
  const cream = url('cream');
  for (const el of document.querySelectorAll('.tag')) el.style.backgroundImage = el.id === 'title' ? url('red') : cream;
  card.querySelector('.paper').style.backgroundImage = url('cream');
  // torn clip-paths
  const R = rng(5);
  const torn = (n) => { const pts = []; for (let i = 0; i <= n; i++) pts.push(`${(i / n) * 100}% ${R() * 4}px`); for (let i = n; i >= 0; i--) pts.push(`${(i / n) * 100}% calc(100% - ${R() * 4}px)`); return `polygon(${pts.join(',')})`; };
  for (const el of document.querySelectorAll('.tag')) el.style.clipPath = torn(10);
  card.querySelector('.paper').style.clipPath = torn(28);
}
function main() {
  addEventListener('resize', resize);
  resize();
  // the page itself only needs a few sheets (sky things, labels, the popped village)
  lib = buildLibrary(ctx, ['sky', 'white', 'cloudlilac', 'red', 'orange', 'sun', 'blue', 'ochre', 'cream', 'emerald', 'roof', 'rock', 'brown', 'snow']);
  setLib(lib); paperCSS(); setupSky();
  const onWorld = (places) => { world = { places }; startCompose(); };
  const canWorker = typeof OffscreenCanvas !== 'undefined' && 'transferToImageBitmap' in OffscreenCanvas.prototype && typeof Worker !== 'undefined';
  composer = canWorker && !/[?&]local/.test(location.search) ? workerComposer(onWorld) : localComposer(onWorld);
  requestAnimationFrame(frame);
  setTimeout(hideHint, 7000);
}
main();
