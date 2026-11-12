// Aquarel·la — the page: loads the valley, paints it, lets you wander over the sheet.
import { createPainter } from './pintura.js';
import { loadValley, layout, buildScene, timeline, dens } from './escena.js';

const $ = (id) => document.getElementById(id);
const stage = $('taula'), canvas = $('full'), nomsEl = $('noms'), nota = $('nota'), btn = $('repinta');
const q = new URLSearchParams(location.search);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const RATE = 120, DT = 1 / RATE;

let painter, valley, L, scene, plan, dabIds = {};
let dpr = 1, vw = 0, vh = 0;
const view = { x: 0, y: 0, z: 1 };           // canvas px of the sheet origin, canvas px per sheet unit
let fit = { x: 0, y: 0, z: 1 };
let simT = 0, state = 'load', owed = 0, last = 0, raf = 0, dirty = true;
const stats = { t0: 0, frames: 0, steps: 0 };
let local = null;                            // { rect, steps } while a tapped dab is still wet
const pauseAt = q.has('pausa') ? +q.get('pausa') : Infinity;
const speed = q.has('rapid') || matchMedia('(prefers-reduced-motion: reduce)').matches ? 6 : 1;
let shrink = 1, shrunk = false;

function fail(msg) { const a = $('avis'); a.hidden = false; a.textContent = msg; document.documentElement.dataset.ready = 'true'; }

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  vw = stage.clientWidth; vh = stage.clientHeight;
  const w = Math.round(vw * dpr), h = Math.round(vh * dpr);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  if (!L) return;
  if (state === 'done' && (vw / vh < 0.95) !== (L.Hs > 1)) { clearTimeout(resize.t); resize.t = setTimeout(() => { if ((vw / vh < 0.95) !== (L.Hs > 1)) { state = 'load'; prepare(); } }, 350); }
  const padX = 10, top = 46, bottom = 18;
  const z = Math.min((vw - 2 * padX) / 1, (vh - top - bottom) / L.Hs);
  const rel = fit.z ? view.z / fit.z : 1, was = fit;
  fit = { z: z * dpr, x: ((vw - z) / 2) * dpr, y: (top + (vh - top - bottom - z * L.Hs) / 2) * dpr };
  if (state === 'load' || Math.abs(rel - 1) < 0.02) Object.assign(view, fit);
  else { view.x += fit.x - was.x; view.y += fit.y - was.y; clampView(); }
  dirty = true;
}

function clampView() {
  view.z = clamp(view.z, fit.z * 0.8, fit.z * 7);
  const W = canvas.width, H = canvas.height, sw = view.z, sh = view.z * L.Hs;
  // keep the middle of the screen on the sheet
  view.x = clamp(view.x, W * 0.5 - sw, W * 0.5); view.y = clamp(view.y, H * 0.5 - sh, H * 0.5);
  if (sw <= W) view.x = clamp(view.x, Math.min(fit.x, W - sw - fit.x), Math.max(fit.x, W - sw - fit.x));
}

// ---------------------------------------------------------------------------
async function boot() {
  try { painter = createPainter(canvas, { force8: q.get('fmt') === '8' }); } catch (e) { return fail('Aquest navegador no pot pintar aquesta aquarel·la (cal WebGL2).'); }
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); cancelAnimationFrame(raf); });
  canvas.addEventListener('webglcontextrestored', () => location.reload());
  resize();
  try { valley = await loadValley('data/'); } catch (e) { console.error(e); return fail('No s’han pogut carregar les dades de la vall.'); }
  prepare();
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancelAnimationFrame(raf); else { last = 0; raf = requestAnimationFrame(frame); } });
  raf = requestAnimationFrame(frame);
}

let tier = 0;
function pickSize() {
  const phone = Math.min(screen.width, screen.height) < 700 || /Mobi|Android|iPhone/.test(navigator.userAgent);
  const msPerMP = painter.benchmark();
  const tiers = phone ? [2048, 1792, 1536, 1280, 1024] : [2560, 2048, 1536, 1280];
  const budget = phone ? 3.6 : 4.2;            // ms per step we can afford (two steps per frame, plus the rest)
  let long = tiers[tiers.length - 1];
  const short = Math.min(L.aspect, 1 / L.aspect);
  for (const t of tiers) { const mp = (t * t * short) / 1e6; if (t <= painter.maxTex && mp * msPerMP <= budget) { long = t; break; } }
  long = Math.max(896, Math.round((long * shrink) / 64) * 64);
  if (q.has('mida')) long = +q.get('mida');
  if (!painter.canFloat) long = Math.min(long, 1536);
  return L.aspect < 1 ? { h: long, w: Math.round(long * L.aspect), msPerMP } : { w: long, h: Math.round(long / L.aspect), msPerMP };
}

function prepare() {
  L = layout(stage.clientWidth, stage.clientHeight);
  const size = pickSize(); tier = size;
  painter.allocSim(size.w, size.h, L.Hs); window.__aq = { size, float: painter.canFloat };
  scene = buildScene(valley, L, size.w);
  painter.setScene(scene);
  dabIds = { trees: painter.addDabs(scene.dabs.trees), roofs: painter.addDabs(scene.dabs.roofs) };
  plan = timeline(L);
  if (q.has('capes')) { const keep = q.get('capes').split(','); plan.strokes = plan.strokes.filter((s) => keep.includes(String(s.kind ?? s.dabs))); }
  buildLabels();
  restart();
  state = 'load'; resize(); state = 'paint';
}

function restart() {
  painter.clearSim(); simT = 0; owed = 0; stats.frames = 0; stats.steps = 0; local = null; state = 'paint'; dirty = true;
  nomsEl.classList.remove('escrits'); btn.hidden = true; hideNote();
}

const lerpKeys = (keys, t) => { let v = keys[0][1]; for (let i = 0; i < keys.length - 1; i++) if (t >= keys[i][0]) { const u = clamp((t - keys[i][0]) / (keys[i + 1][0] - keys[i][0]), 0, 1); v = keys[i][1] + (keys[i + 1][1] - keys[i][1]) * u; } return v; };

function advance(n) {
  const t0 = simT, t1 = simT + n * DT;
  for (const s of plan.strokes) {
    if (t1 <= s.t0 || t0 >= s.t1) continue;
    const u0 = clamp((t0 - s.t0) / (s.t1 - s.t0), 0, 1), u1 = clamp((t1 - s.t0) / (s.t1 - s.t0), 0, 1);
    if (u1 <= u0) continue;
    if (s.dabs) painter.dabs(dabIds[s.dabs], u0, u1, s.dry); else painter.wash(s, u0, u1);
  }
  const evap = simT > plan.dryFrom ? 0.02 : 0.0052, gran = lerpKeys(plan.gran, simT);
  for (let i = 0; i < n; i++) painter.stepOnce(evap, gran);
  simT = t1;
}

function penT() { const f = (r) => clamp((simT - r[0]) / (r[1] - r[0]), 0, 1); return state === 'done' ? [1, 1] : [f(plan.sketch), f(plan.details)]; }

function finish() {
  painter.settle(); painter.setMip(true); state = 'done'; dirty = true;
  if (window.__aq) Object.assign(window.__aq, { paintMs: Math.round(performance.now() - stats.t0), frames: stats.frames, steps: stats.steps });
  nomsEl.classList.add('escrits'); btn.hidden = false;
  requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; });
}

function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = last ? Math.min(now - last, 100) : 16; last = now;
  if (state === 'paint') {
    owed += (dt / 1000) * RATE * speed;
    let n = Math.min(Math.floor(owed), speed > 1 ? 14 : 3); owed = Math.min(owed - n, 2);
    // too slow on this device? start again on a smaller sheet of pixels before any paint is down
    if (!shrunk && speed === 1 && simT > 0.42 && simT < 0.55 && stats.frames > 12) {
      shrunk = true;
      if ((now - stats.t0) / stats.frames > 27 && tier.h * tier.w > 9e5 && !q.has('mida')) { shrink = 0.72; state = 'load'; prepare(); return; }
    }
    if (simT + n * DT > pauseAt) { n = Math.max(0, Math.round((pauseAt - simT) / DT)); if (!n) document.documentElement.dataset.ready = 'true'; }
    if (n) { if (!stats.frames) stats.t0 = now; stats.frames++; stats.steps += n; advance(n); }
    if (simT > plan.details[0] + 0.5) nomsEl.classList.add('escrits');
    if (simT >= plan.end) finish();
    dirty = true;
  } else if (local) {
    const n = Math.min(3, local.steps);
    for (let i = 0; i < n; i++) painter.stepOnce(local.steps < 40 ? 0.02 : 0.006, 0.6, local.rect);
    local.steps -= n; dirty = true;
    if (local.steps <= 0) { local = null; painter.settle(); painter.setMip(true); }
  }
  glide(dt);
  if (dirty) { dirty = false; painter.show(view, penT(), state === 'paint' || !!local); placeLabels(); }
}

// ---- wandering over the sheet ------------------------------------------------
const pts = new Map(); let vel = { x: 0, y: 0 }, gliding = false, pinch = null, tap = null, lastTap = 0, zoomAnim = null;
const cpos = (e) => { const r = stage.getBoundingClientRect(); return { x: (e.clientX - r.left) * dpr, y: (e.clientY - r.top) * dpr }; };
function zoomAbout(cx, cy, f) { const z0 = view.z; view.z = clamp(view.z * f, fit.z * 0.8, fit.z * 7); const k = view.z / z0; view.x = cx - (cx - view.x) * k; view.y = cy - (cy - view.y) * k; clampView(); dirty = true; }
stage.addEventListener('pointerdown', (e) => {
  if (!L) return; stage.setPointerCapture(e.pointerId); const p = cpos(e); pts.set(e.pointerId, p); gliding = false; zoomAnim = null; vel = { x: 0, y: 0 };
  if (pts.size === 1) { tap = { x: p.x, y: p.y, t: performance.now(), moved: false }; stage.classList.add('arrossega'); }
  else if (pts.size === 2) { tap = null; const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; }
});
stage.addEventListener('pointermove', (e) => {
  const prev = pts.get(e.pointerId); if (!prev) return; const p = cpos(e); pts.set(e.pointerId, p);
  if (pts.size === 1) {
    const dx = p.x - prev.x, dy = p.y - prev.y; view.x += dx; view.y += dy; clampView(); dirty = true;
    vel.x = vel.x * 0.6 + dx * 0.4; vel.y = vel.y * 0.6 + dy * 0.4; vel.t = performance.now();
    if (tap && Math.hypot(p.x - tap.x, p.y - tap.y) > 8 * dpr) tap.moved = true;
  } else if (pts.size === 2 && pinch) {
    const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    view.x += mx - pinch.mx; view.y += my - pinch.my; zoomAbout(mx, my, d / Math.max(1, pinch.d)); pinch = { d, mx, my };
  }
});
const up = (e) => {
  if (!pts.has(e.pointerId)) return; const p = pts.get(e.pointerId); pts.delete(e.pointerId);
  if (pts.size === 1) { pinch = null; vel = { x: 0, y: 0 }; return; }
  if (pts.size) return;
  stage.classList.remove('arrossega'); pinch = null;
  const now = performance.now();
  if (tap && !tap.moved && now - tap.t < 350 && e.type === 'pointerup') {
    if (now - lastTap < 320) { lastTap = 0; const target = view.z > fit.z * 2.4 ? fit.z : Math.min(view.z * 2.2, fit.z * 7); zoomAnim = { cx: p.x, cy: p.y, to: target }; }
    else { lastTap = now; touchAt(p.x, p.y); }
  } else if (vel.t && now - vel.t < 80 && Math.hypot(vel.x, vel.y) > 1.5) gliding = true;
  tap = null;
};
stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
stage.addEventListener('wheel', (e) => { e.preventDefault(); if (!L) return; const p = cpos(e); zoomAnim = null; zoomAbout(p.x, p.y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0018))); }, { passive: false });
for (const t of ['gesturestart', 'gesturechange', 'dblclick']) stage.addEventListener(t, (e) => e.preventDefault());
function glide(dt) {
  if (gliding) { const f = dt / 16.7; view.x += vel.x * f; view.y += vel.y * f; const bx = view.x, by = view.y; clampView(); const k = Math.pow(0.94, f); vel.x *= k; vel.y *= k; if (bx !== view.x) vel.x = 0; if (by !== view.y) vel.y = 0; dirty = true; if (Math.hypot(vel.x, vel.y) < 0.3) gliding = false; }
  if (zoomAnim) {
    const r = zoomAnim.to / view.z; if (Math.abs(Math.log(r)) < 0.01) { if (zoomAnim.to === fit.z) Object.assign(view, fit); zoomAnim = null; dirty = true; return; }
    const stepf = Math.pow(r, 1 - Math.pow(0.82, dt / 16.7)); zoomAbout(zoomAnim.cx, zoomAnim.cy, stepf);
    if (zoomAnim.to === fit.z) { const a = 1 - Math.pow(0.82, dt / 16.7); view.x += (fit.x - view.x) * a; view.y += (fit.y - view.y) * a; }
  }
}

// ---- names, written on the sheet ---------------------------------------------
let labels = [], selected = null;
function buildLabels() {
  nomsEl.textContent = ''; selected = null;
  const meas = document.createElement('canvas').getContext('2d');
  const sizes = { 4: 17, 3: 13.5, 2: 11.5, 1: 10.5 };
  labels = scene.places.filter((p) => p.seen || p.pr >= 2).map((p, i) => {
    const el = document.createElement('span'); el.className = `nom p${p.pr}`; el.textContent = p.name; nomsEl.appendChild(el);
    meas.font = `italic ${sizes[p.pr]}px "Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif`;
    return { p, el, w: meas.measureText(p.name).width + 4, h: sizes[p.pr] + 3, rot: ((i * 37) % 7 - 3) * 0.35, on: false, bx: 0, by: 0 };
  });
}
function placeLabels() {
  const rel = view.z / fit.z, z = view.z / dpr, ox = view.x / dpr, oy = view.y / dpr, placed = [];
  const hit = (r) => { for (const o of placed) if (r.x < o.x + o.w && r.x + r.w > o.x && r.y < o.y + o.h && r.y + r.h > o.y) return true; return false; };
  for (const l of labels) {
    const sx = ox + l.p.x * z, sy = oy + l.p.y * z;
    let ok = (l.p.pr >= 2 || rel > 1.9 || l === selected) && sx > -40 && sx < vw + 40 && sy > -20 && sy < vh + 20, r = null;
    if (ok) {
      const gap = 5 + l.p.pr * 1.5;
      for (const c of [{ x: sx + gap, y: sy - l.h * 0.62 }, { x: sx - gap - l.w, y: sy - l.h * 0.62 }, { x: sx - l.w / 2, y: sy - l.h - gap }, { x: sx - l.w / 2, y: sy + gap * 0.8 }]) {
        const t = { x: c.x - 2, y: c.y - 1, w: l.w + 4, h: l.h + 2 }; if (!hit(t)) { r = t; break; }
      }
      if (!r) ok = false;
    }
    if (ok) { placed.push(r); placed.push({ x: sx - 5, y: sy - 5, w: 10, h: 10 }); l.bx = r.x + 2; l.by = r.y + 1; l.el.style.transform = `translate(${l.bx.toFixed(1)}px,${l.by.toFixed(1)}px) rotate(${l.rot}deg)`; }
    if (ok !== l.on) { l.on = ok; l.el.classList.toggle('vist', ok); }
  }
  if (selected) { const sx = ox + selected.p.x * z, sy = oy + selected.p.y * z; const w = nota.offsetWidth, x = clamp(sx - w / 2, 6, vw - w - 6), y = sy + 16 + selected.h > vh - 60 ? sy - 58 : sy + 16; nota.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; }
}
function hideNote() { if (selected) selected.el.classList.remove('tocat'); selected = null; nota.hidden = true; }

const TOUCHES = [[0.86, 0.32, 0.30], [0.30, 0.46, 0.86], [0.93, 0.66, 0.22], [0.62, 0.34, 0.66], [0.26, 0.62, 0.52]];
function touchAt(cx, cy) {
  const x = cx / dpr, y = cy / dpr, z = view.z / dpr, ox = view.x / dpr, oy = view.y / dpr;
  let best = null, bd = 30;
  for (const l of labels) {
    if (l.on && x >= l.bx - 4 && x <= l.bx + l.w + 4 && y >= l.by - 5 && y <= l.by + l.h + 5) { best = l; bd = -1; break; }
    const d = Math.hypot(ox + l.p.x * z - x, oy + l.p.y * z - y); if (d < bd && (l.on || view.z / fit.z > 1.9)) { bd = d; best = l; }
  }
  if (!best) { hideNote(); dirty = true; return; }
  hideNote(); selected = best; best.el.classList.add('tocat');
  const alt = best.p.alt ? `${best.p.alt.toLocaleString('ca-ES')} m` : '';
  nota.innerHTML = ''; const b = document.createElement('b'); b.textContent = best.p.name; nota.append(b, alt ? `${alt} d’altitud` : 'un racó de la vall'); nota.hidden = false;
  if (state === 'done') {
    const S = painter.sim, c = TOUCHES[(Math.random() * TOUCHES.length) | 0], r = 0.008 + 0.003 * best.p.pr;
    painter.touch(best.p.x + (Math.random() - 0.5) * 0.004, best.p.y + 0.002, r, dens(c, 0.6), 0.9);
    const R = (r * 3.2 + 0.02) * S.w, px = best.p.x * S.w, py = best.p.y * S.w;
    const rect = { x: Math.max(0, px - R), y: Math.max(0, py - R), w: 2 * R, h: 2 * R };
    if (local) { const a = local.rect, x0 = Math.min(a.x, rect.x), y0 = Math.min(a.y, rect.y), x1 = Math.max(a.x + a.w, rect.x + rect.w), y1 = Math.max(a.y + a.h, rect.y + rect.h); local = { rect: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, steps: 260 }; }
    else local = { rect, steps: 260 };
  }
  dirty = true;
}

btn.addEventListener('click', () => {
  document.documentElement.dataset.ready = 'false';
  const fresh = layout(stage.clientWidth, stage.clientHeight);
  if (Math.abs(fresh.aspect - L.aspect) > 0.03) { state = 'load'; prepare(); } else restart();
});

boot();
