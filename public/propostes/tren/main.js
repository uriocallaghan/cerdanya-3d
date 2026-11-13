// Tren Groc — a summer afternoon in the open carriage of the little yellow train, from Bolquera to la Tor de Querol.
import { loadWorld } from './world.js';
import { Renderer, LABEL_FONT } from './render.js';
import { Clatter } from './audio.js';

const BASE = new URL('.', import.meta.url).href;
const cv = document.getElementById('scene');
const $ = (id) => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const audio = new Clatter();

const W = await loadWorld(BASE);
const R = W.route;
const ren = new Renderer(W, cv);
const ctx = cv.getContext('2d');

// ------------------------------------------------------------------ layout
let L, frameCanvas, cssW, cssH, dpr;
function layout() {
  cssW = innerWidth; cssH = innerHeight; dpr = Math.min(2, devicePixelRatio || 1);
  const portrait = cssH > cssW * 1.1;
  const st = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sat')) || 0;
  const sb = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sab')) || 0;
  const short = !portrait && cssH < 560;
  const roof = (portrait ? 58 : short ? 44 : 64) + st;
  const sill = portrait ? Math.max(176, cssH * 0.215) + sb : short ? 92 + sb : Math.max(140, cssH * 0.18) + sb;
  const post = portrait ? 12 : 22;
  const ap = { x: post, y: roof, w: cssW - post * 2, h: cssH - roof - sill };
  const hfov = portrait ? 0.74 : Math.min(1.25, 0.74 + (cssW / cssH - 1) * 0.5);
  const FX = ap.w / (2 * Math.tan(hfov / 2));
  L = { portrait, ap, FX, KV: FX * (portrait ? 1.2 : 1.05), horizon: portrait ? 0.6 : 0.54, lowScale: portrait ? 1.3 : Math.max(1.6, cssW / 760), grassH: Math.round(ap.h * 0.155), hedgeH: Math.round(ap.h * (portrait ? 0.11 : 0.13)), sill, roof, post, posts: [] };
  if (!portrait && cssW > 980) L.posts = [0.5];
  L.lowScale *= adapt.scale;
  ren.resize(cssW, cssH, dpr, L);
  frameCanvas = paintFrame();
  placeUI();
}

// the carriage: roof with its yellow-and-red fascia, posts, a polished hand-rail, the yellow waist panel and a wooden bench
function paintFrame() {
  const c = document.createElement('canvas'); c.width = cssW * dpr; c.height = cssH * dpr;
  const x = c.getContext('2d'); x.scale(dpr, dpr);
  const ap = L.ap, Y = '#f3c232', Yd = '#d99a1c', Yl = '#ffe07a', Red = '#c2332b', Redd = '#8f1f22';
  // roof underside: varnished planks
  let g = x.createLinearGradient(0, 0, 0, ap.y);
  g.addColorStop(0, '#5a3524'); g.addColorStop(1, '#7a4a30'); x.fillStyle = g; x.fillRect(0, 0, cssW, ap.y);
  x.strokeStyle = 'rgba(40,20,14,0.35)'; x.lineWidth = 1;
  for (let yy = 6; yy < ap.y - 18; yy += 7) { x.beginPath(); x.moveTo(0, yy); x.lineTo(cssW, yy); x.stroke(); }
  x.fillStyle = 'rgba(255,200,140,0.07)'; for (let yy = 8; yy < ap.y - 18; yy += 14) x.fillRect(0, yy, cssW, 2);
  // fascia: yellow board with red stripe and a scalloped valance
  const fy = ap.y - 18;
  g = x.createLinearGradient(0, fy, 0, ap.y); g.addColorStop(0, Yl); g.addColorStop(1, Yd); x.fillStyle = g; x.fillRect(0, fy, cssW, 18);
  x.fillStyle = Red; x.fillRect(0, fy + 4, cssW, 4); x.fillStyle = Redd; x.fillRect(0, fy + 8, cssW, 1);
  x.fillStyle = Yd; for (let xx = 0; xx < cssW + 20; xx += 22) { x.beginPath(); x.arc(xx + 11, ap.y, 11, 0, Math.PI); x.fill(); }
  x.fillStyle = 'rgba(255,240,180,0.6)'; for (let xx = 0; xx < cssW + 20; xx += 22) { x.beginPath(); x.arc(xx + 11, ap.y + 1, 7, 0.2, Math.PI - 0.2); x.fill(); }
  x.fillStyle = 'rgba(60,30,40,0.25)'; x.fillRect(0, ap.y + 10, cssW, 2);
  // posts
  const post = (px, w) => {
    g = x.createLinearGradient(px, 0, px + w, 0); g.addColorStop(0, Yd); g.addColorStop(0.35, Yl); g.addColorStop(0.7, Y); g.addColorStop(1, '#b97e14');
    x.fillStyle = g; x.fillRect(px, fy, w, ap.h + 40);
    x.fillStyle = Red; x.fillRect(px + w * 0.5 - 1, fy, 2, ap.h + 40);
    x.fillStyle = '#7a5a2a'; for (const yy of [ap.y + 30, ap.y + ap.h - 30]) { x.beginPath(); x.arc(px + w / 2, yy, 2, 0, 7); x.fill(); }
  };
  post(0, ap.x + 2); post(ap.x + ap.w - 2, cssW - ap.x - ap.w + 2);
  for (const f of L.posts) post(ap.x + ap.w * f - 9, 18);
  // waist panel
  const wy = ap.y + ap.h;
  g = x.createLinearGradient(0, wy, 0, cssH); g.addColorStop(0, Y); g.addColorStop(0.5, '#e8b026'); g.addColorStop(1, '#c98f18'); x.fillStyle = g; x.fillRect(0, wy, cssW, cssH - wy);
  x.fillStyle = Red; x.fillRect(0, wy + 22, cssW, 7); x.fillStyle = Redd; x.fillRect(0, wy + 29, cssW, 1.5);
  x.fillStyle = 'rgba(255,240,170,0.5)'; x.fillRect(0, wy + 20, cssW, 1);
  // rivets
  x.fillStyle = 'rgba(120,70,20,0.5)'; for (let xx = 10; xx < cssW; xx += 26) { x.beginPath(); x.arc(xx, wy + 40, 1.6, 0, 7); x.fill(); }
  // hand-rail (polished wood)
  g = x.createLinearGradient(0, wy - 6, 0, wy + 10); g.addColorStop(0, '#d29a62'); g.addColorStop(0.4, '#a2643a'); g.addColorStop(1, '#5e3420');
  x.fillStyle = g; x.beginPath(); x.roundRect(-4, wy - 6, cssW + 8, 16, 8); x.fill();
  x.fillStyle = 'rgba(255,230,190,0.55)'; x.fillRect(0, wy - 3, cssW, 2);
  // wooden bench back in the foreground
  const by = cssH - Math.min(L.sill * 0.55, 110);
  g = x.createLinearGradient(0, by, 0, cssH); g.addColorStop(0, '#9a5a32'); g.addColorStop(1, '#5a301c');
  x.fillStyle = 'rgba(60,30,30,0.35)'; x.fillRect(0, by - 6, cssW, 6);
  for (let k = 0; k < 3; k++) {
    const sy = by + k * ((cssH - by) / 3);
    g = x.createLinearGradient(0, sy, 0, sy + (cssH - by) / 3 - 4); g.addColorStop(0, '#b77744'); g.addColorStop(0.5, '#93552f'); g.addColorStop(1, '#6a3a20');
    x.fillStyle = g; x.beginPath(); x.roundRect(-6, sy, cssW + 12, (cssH - by) / 3 - 4, 5); x.fill();
    x.strokeStyle = 'rgba(60,30,16,0.25)'; x.lineWidth = 1;
    for (let i = 0; i < 6; i++) { const yy = sy + 4 + i * 4; x.beginPath(); x.moveTo(0, yy); for (let xx = 0; xx < cssW; xx += 40) x.quadraticCurveTo(xx + 20, yy + Math.sin(xx * 0.05 + i + k) * 2, xx + 40, yy); x.stroke(); }
    x.fillStyle = 'rgba(255,220,170,0.25)'; x.fillRect(0, sy + 2, cssW, 1.5);
  }
  return c;
}

// ------------------------------------------------------------------ state
const sim = {
  s: 10150, v: reduced ? 0 : 7, cruise: 11, dwell: 0, stopAt: null, skip: null,
  jump: null, drag: null, other: 0, otherT: 0, time: 0, grassOff: 0, bob: 0, bump: 0, end: 0,
};
const cam = { x: 0, y: 0, eye: 0, az: 0, pitch: 0, time: 0, s: 0 };
const tmp = {};
let lastJoint = new Float64Array(4).fill(NaN);
const AXLES = [0, 2.1, 10.5, 12.6], RAIL = 18;

function nextStation(dir) {
  const st = R.stations;
  if (dir >= 0) return st.find((q) => q.s > sim.s + 0.05 && q !== sim.skip);
  for (let i = st.length - 1; i >= 0; i--) if (st[i].s < sim.s - 0.05 && st[i] !== sim.skip) return st[i];
  return null;
}

function step(dt) {
  sim.time += dt;
  const prevS = sim.s;
  if (sim.jump) {
    const j = sim.jump; j.t += dt;
    const u = Math.min(1, j.t / j.dur), e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    sim.s = j.from + (j.to - j.from) * e;
    sim.v = (sim.s - prevS) / Math.max(dt, 1e-3);
    if (u >= 1) { sim.jump = null; sim.v = 0; sim.stopAt = j.st; sim.dwell = 6; sim.skip = j.st; }
  } else if (sim.drag) {
    // velocity follows the finger (set in pointer handlers); friction when the finger rests
    sim.v *= Math.exp(-dt * 3);
    sim.s += sim.drag.ds; sim.drag.ds = 0;
  } else {
    if (sim.stopAt) {
      sim.v = 0; sim.dwell -= dt;
      if (sim.dwell <= 0) {
        if (sim.stopAt === R.stations.at(-1)) { sim.s = R.stations[0].s - 300; sim.skip = null; }
        else sim.skip = sim.stopAt;
        sim.stopAt = null; if (!reduced) audio.whistle();
      }
    } else {
      const target = reduced ? 0 : sim.cruise;
      const a = sim.v < target ? 0.9 : 1.6;
      sim.v += Math.sign(target - sim.v) * Math.min(Math.abs(target - sim.v), a * dt * (Math.abs(sim.v) > 30 ? 6 : 1));
      // brake for the next station when cruising
      const dir = Math.sign(sim.v) || 1;
      const ns = nextStation(dir);
      if (ns && Math.abs(sim.v) < 30 && !reduced) {
        const dist = (ns.s - sim.s) * dir;
        const vmax = Math.sqrt(2 * 0.7 * Math.max(0, dist)) + 0.05;
        if (Math.abs(sim.v) > vmax) sim.v = dir * vmax;
        if (dist < 0.4) { sim.s = ns.s; sim.v = 0; sim.stopAt = ns; sim.dwell = 7; }
      }
      // leave the skip marker once clear of that station
      if (sim.skip && Math.abs(sim.s - sim.skip.s) > 60) sim.skip = null;
    }
    sim.s += sim.v * dt;
  }
  if (sim.s <= 0) { sim.s = 0; if (sim.v < 0) sim.v = 0; }
  if (sim.s >= R.length - 1) { sim.s = R.length - 1; if (sim.v > 0) sim.v = 0; }

  // camera
  R.at(sim.s, tmp);
  sim.otherT += ((sim.other ? 1 : 0) - sim.otherT) * (reduced ? 1 : Math.min(1, dt * 2.2));
  cam.x = tmp.x; cam.y = tmp.y; cam.rail = tmp.alt; cam.eye = tmp.alt + 5; cam.az = tmp.look + Math.PI * smooth(sim.otherT); cam.time = sim.time; cam.s = sim.s;
  // lateral flow of the near scenery (for the embankment strip)
  const dot = Math.sin(tmp.hd - cam.az);
  sim.grassOff += (sim.s - prevS) * dot * L.FX / 4.2;
  sim.flowDot = dot;
  // rail joints: bumps + clatter, per axle
  const sp = Math.abs(sim.v);
  for (let k = 0; k < 4; k++) {
    const ph = Math.floor((sim.s - AXLES[k]) / RAIL);
    if (!Number.isNaN(lastJoint[k]) && ph !== lastJoint[k] && sp > 0.8 && sp < 70 && !sim.jump) {
      sim.bump = Math.min(2.2, sim.bump + 0.6 + sp / 40); audio.clack(Math.min(1, 0.35 + sp / 25) * (k % 2 ? 0.8 : 1));
    }
    lastJoint[k] = ph;
  }
  sim.bump *= Math.exp(-dt * 14);
  audio.speed(sim.jump ? Math.min(25, sp / 20) : sp);
}
const smooth = (u) => u * u * (3 - 2 * u);

// ------------------------------------------------------------------ frame
let curtainPh = 0;
function draw() {
  const ap = L.ap;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const sp = Math.abs(sim.v), moving = Math.min(1, sp / 8);
  const bob = reduced ? 0 : (Math.sin(sim.time * 8.3) * 0.5 + Math.sin(sim.time * 3.1) * 0.6) * moving + sim.bump;
  const roll = reduced ? 0 : Math.sin(sim.time * 1.7) * 0.0025 * moving;
  cam.pitch = 0;
  ren.frame = (ren.frame || 0) + 1;
  ren.setCamera(cam);
  const t0 = performance.now();
  ren.terrain();
  const t1 = performance.now();
  ctx.save();
  ctx.beginPath(); ctx.rect(ap.x, ap.y - 20, ap.w, ap.h + 20); ctx.clip();
  ctx.translate(cssW / 2, ap.y + ap.h / 2); ctx.rotate(roll); ctx.translate(-cssW / 2, -(ap.y + ap.h / 2) - bob);
  ren.sky(ctx);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(ren.low, ap.x, ap.y, ap.w, ap.h);
  ren.beams(ctx);
  const fast = sp > 90;
  ren.things(ctx, fast);
  if (!fast) ren.drawLabels(ctx); else { for (const pl of W.places) pl.vis *= 0.8; ren.hit = []; }
  // embankment: train shadow + grass, faded at very high speed
  const ga = Math.max(0, Math.min(1, 1 - (sp - 50) / 60));
  let nearSt = 1e9; for (const st of R.stations) nearSt = Math.min(nearSt, Math.abs(st.s - sim.s));
  ren.hedgerow(ctx, sim.grassOff * 4.2 / 13, ga * Math.min(1, Math.max(0, (nearSt - 60) / 120)));
  ren.nearThings(ctx, fast);
  ren.trainShadow(ctx, 0);
  if (ga > 0) { ctx.globalAlpha = ga; ren.foreground(ctx, sim.grassOff); ctx.globalAlpha = 1; }
  ren.sign(ctx);
  if (ga < 1) { const g = ctx.createLinearGradient(0, ap.y + ap.h - L.grassH, 0, ap.y + ap.h); g.addColorStop(0, 'rgba(120,170,80,0)'); g.addColorStop(1, `rgba(96,150,74,${1 - ga})`); ctx.fillStyle = g; ctx.fillRect(ap.x, ap.y + ap.h - L.grassH, ap.w, L.grassH); }
  // golden afternoon: a warm soft-light wash, stronger toward the sun
  ctx.globalCompositeOperation = 'soft-light';
  const wg = ctx.createLinearGradient(ren.sunX ?? cssW, ap.y, cssW - (ren.sunX ?? cssW), ap.y + ap.h);
  wg.addColorStop(0, 'rgba(255,190,90,0.55)'); wg.addColorStop(1, 'rgba(255,214,150,0.18)');
  ctx.fillStyle = wg; ctx.fillRect(ap.x, ap.y - 20, ap.w, ap.h + 40);
  ctx.globalCompositeOperation = 'source-over';
  // warm afternoon grade over the whole view
  const vg = ctx.createRadialGradient(cssW / 2, ap.y + ap.h * 0.45, ap.h * 0.3, cssW / 2, ap.y + ap.h * 0.5, ap.h * 0.95);
  vg.addColorStop(0, 'rgba(255,236,200,0)'); vg.addColorStop(1, 'rgba(110,80,150,0.1)');
  ctx.fillStyle = vg; ctx.fillRect(ap.x, ap.y - 20, ap.w, ap.h + 40);
  ctx.restore();
  // tunnel / deep cutting darkness
  const i = R.idxAt(sim.s), cover = R.cover[i];
  if (cover > 26) { const a = Math.min(0.92, (cover - 26) / 20); ctx.fillStyle = `rgba(30,22,26,${a})`; ctx.fillRect(ap.x, ap.y, ap.w, ap.h); }
  // carriage
  ctx.drawImage(frameCanvas, 0, 0, cssW, cssH);
  curtain(ap, moving);
  const t2 = performance.now();
  perf.terrain = perf.terrain * 0.9 + (t1 - t0) * 0.1; perf.total = perf.total * 0.9 + (t2 - t0) * 0.1;
}
const perf = { terrain: 0, total: 0 };
const adapt = { scale: 1, last: 0 };
const NOADAPT = new URLSearchParams(location.search).has('hq');

function curtain(ap, moving) {
  // a cream curtain with a red hem, gathered at the right post, its tail fluttering in the wind
  curtainPh += (0.016 * (1 + moving * 5)) * (reduced ? 0 : 1);
  const x0 = ap.x + ap.w + 2, top = ap.y - 2, tieY = ap.y + ap.h * 0.36, w = L.portrait ? 30 : 46;
  ctx.save();
  const flap = (k) => Math.sin(curtainPh * 6 + k * 2.2) * (3 + moving * 9) * k;
  ctx.fillStyle = '#f6efe0';
  ctx.beginPath(); ctx.moveTo(x0 - w, top);
  ctx.quadraticCurveTo(x0 - w * 0.55, tieY * 0.6 + top * 0.4, x0 - 8, tieY);
  const tail = ap.h * 0.22;
  ctx.quadraticCurveTo(x0 - 14 - moving * 10 + flap(0.6), tieY + tail * 0.5, x0 - 22 - moving * 26 + flap(1), tieY + tail + flap(0.5) * 0.3);
  ctx.quadraticCurveTo(x0 - 6, tieY + tail * 0.8, x0 + 2, tieY + 6);
  ctx.lineTo(x0 + 2, top); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(190,170,150,0.7)'; ctx.lineWidth = 1;
  for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo(x0 - w + k * w / 4.2, top); ctx.quadraticCurveTo(x0 - w * 0.4 + k * 4, tieY * 0.6 + top * 0.4, x0 - 6, tieY); ctx.stroke(); }
  ctx.strokeStyle = '#c2332b'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x0 - w, top + 1); ctx.quadraticCurveTo(x0 - w * 0.55, tieY * 0.6 + top * 0.4, x0 - 8, tieY); ctx.stroke();
  ctx.fillStyle = '#c2332b'; ctx.beginPath(); ctx.ellipse(x0 - 6, tieY + 2, 6, 3.5, 0.3, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(80,60,90,0.18)'; ctx.beginPath(); ctx.moveTo(x0 + 2, top); ctx.lineTo(x0 - 6, tieY); ctx.lineTo(x0 + 2, tieY + 6); ctx.fill();
  ctx.restore();
}

// ------------------------------------------------------------------ UI: route plaque, buttons, card
const plaque = $('plaque'), svg = $('route-svg'), marker = $('marker'), stName = $('st-name');
function placeUI() {
  const w = Math.min(560, cssW - 24);
  plaque.style.width = w + 'px';
  // stations along the plaque by distance
  const pad = 14, iw = w - pad * 2;
  const vh = svg.clientHeight || 40, cy = vh / 2;
  svg.setAttribute('viewBox', `0 0 ${w} ${vh}`);
  let html = `<line x1="${pad}" y1="${cy}" x2="${w - pad}" y2="${cy}" class="ln"/>`;
  R.stations.forEach((st, k) => {
    const x = pad + (st.s / R.length) * iw;
    html += `<g class="st" data-k="${k}"><circle cx="${x}" cy="${cy}" r="11" class="hit"/><circle cx="${x}" cy="${cy}" r="${k === 0 || k === R.stations.length - 1 ? 5 : 3.6}" class="dot"/></g>`;
  });
  svg.innerHTML = html;
  plaque._pad = pad; plaque._iw = iw;
}
svg.addEventListener('click', (e) => {
  const g = e.target.closest('.st'); if (!g) return;
  const st = R.stations[+g.dataset.k]; goTo(st);
});
function goTo(st) {
  audio.start();
  hideCard();
  if (reduced || Math.abs(st.s - sim.s) < 1) { sim.s = st.s; sim.v = 0; sim.stopAt = st; sim.dwell = 6; sim.skip = st; sim.jump = null; return; }
  sim.stopAt = null; sim.drag = null;
  sim.jump = { from: sim.s, to: st.s, t: 0, dur: Math.min(5, 1.6 + Math.abs(st.s - sim.s) / 7000), st };
}
let lastLabel = '';
function updateUI() {
  const x = plaque._pad + (sim.s / R.length) * plaque._iw;
  marker.style.transform = `translateX(${x}px)`;
  let txt;
  if (sim.stopAt) txt = `<b>${sim.stopAt.name}</b> · ${sim.stopAt.alt} m`;
  else {
    const dir = sim.v < -0.1 ? -1 : 1; const ns = nextStation(dir);
    txt = ns ? `Propera: <b>${ns.name}</b>` : `<b>${R.stations.at(-1).name}</b>`;
  }
  if (txt !== lastLabel) { stName.innerHTML = txt; lastLabel = txt; }
}

$('mute').addEventListener('click', (e) => { e.stopPropagation(); audio.start(); audio.setMuted(!audio.muted); syncMute(); });
function syncMute() { $('mute').classList.toggle('off', audio.muted); $('mute').setAttribute('aria-pressed', String(!audio.muted)); $('mute').title = audio.muted ? 'Activa el so' : 'Silencia'; }
syncMute();
$('side').addEventListener('click', (e) => { e.stopPropagation(); sim.other = sim.other ? 0 : 1; $('side').classList.toggle('on', !!sim.other); hideCard(); });

const card = $('card');
function showCard(pl) {
  $('c-name').textContent = pl.name;
  $('c-alt').textContent = `${pl.altKnown ? '' : '≈ '}${pl.alt} m`;
  const first = (pl.desc.match(/^[^.!?]+[.!?]/) || [pl.desc])[0];
  $('c-desc').textContent = first;
  card.hidden = false; requestAnimationFrame(() => card.classList.add('in'));
}
function hideCard() { card.classList.remove('in'); setTimeout(() => { if (!card.classList.contains('in')) card.hidden = true; }, 250); }
card.addEventListener('click', hideCard);

// ------------------------------------------------------------------ input: swipe the landscape
let ptr = null;
cv.addEventListener('pointerdown', (e) => {
  audio.start();
  cv.setPointerCapture(e.pointerId);
  ptr = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), moved: 0, vx: 0 };
});
cv.addEventListener('pointermove', (e) => {
  if (!ptr || e.pointerId !== ptr.id) return;
  const dx = e.clientX - ptr.x, now = performance.now(), dtm = Math.max(1, now - ptr.t);
  ptr.moved += Math.abs(dx) + Math.abs(e.clientY - ptr.y);
  if (ptr.moved > 8) {
    if (!sim.drag) { sim.drag = { ds: 0 }; sim.jump = null; sim.stopAt = null; hideCard(); }
    // grab the scenery about 40 m away: it follows the finger
    const dot = Math.abs(sim.flowDot) < 0.3 ? 0.3 * (Math.sign(sim.flowDot) || 1) : sim.flowDot;
    const ds = -dx * 40 / (L.FX * dot);
    sim.drag.ds += ds;
    ptr.vx = ptr.vx * 0.6 + (ds / (dtm / 1000)) * 0.4;
  }
  ptr.x = e.clientX; ptr.y = e.clientY; ptr.t = now;
});
const endPtr = (e) => {
  if (!ptr || e.pointerId !== ptr.id) return;
  if (ptr.moved <= 8) tap(e.clientX, e.clientY);
  else if (sim.drag) {
    const idle = performance.now() - ptr.t > 90;
    sim.v = idle ? 0 : Math.max(-120, Math.min(260, ptr.vx));
    sim.drag = null;
    if (sim.v < -0.5) sim.cruiseDir = -1;
  }
  ptr = null;
};
cv.addEventListener('pointerup', endPtr); cv.addEventListener('pointercancel', endPtr);
cv.addEventListener('wheel', (e) => {
  e.preventDefault();
  const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  sim.stopAt = null; sim.jump = null;
  sim.v = Math.max(-120, Math.min(260, sim.v + d * 0.08 * (reduced ? 3 : 1)));
  if (reduced) { sim.s += d * 0.6; }
}, { passive: false });
addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') { sim.stopAt = null; sim.v = Math.min(260, sim.v + 6); }
  if (e.key === 'ArrowLeft') { sim.stopAt = null; sim.v = Math.max(-120, sim.v - 6); }
  if (e.key === ' ') { sim.v = 0; e.preventDefault(); }
});
function tap(x, y) {
  for (const h of ren.hit || []) {
    const b = h.box; if (x >= b[0] - 6 && x <= b[2] + 6 && y >= b[1] - 6 && y <= b[3] + 10) { showCard(h.pl); return; }
  }
  hideCard();
}

// ------------------------------------------------------------------ loop
let last = performance.now(), running = true, readySet = false;
function loop(now) {
  if (!running) return;
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  step(dt);
  draw();
  updateUI();
  // adaptive resolution for slower phones: coarser terrain columns when the ray-caster gets expensive
  if (sim.time > 4 && sim.time - (adapt.last || 0) > 3 && perf.terrain > 17 && adapt.scale < 1.9 && !NOADAPT) {
    adapt.last = sim.time; adapt.scale *= 1.18; L.lowScale *= 1.18; ren.resize(cssW, cssH, dpr, L);
  }
  if (!readySet) { readySet = true; requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; $('loading').classList.add('gone'); }); }
  requestAnimationFrame(loop);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { running = false; audio.ctx?.suspend(); }
  else { running = true; last = performance.now(); audio.ctx?.resume(); requestAnimationFrame(loop); }
});
addEventListener('resize', () => { layout(); });
layout();
document.fonts?.load(`16px ${LABEL_FONT}`).catch(() => {});
requestAnimationFrame(loop);

// small hooks for testing
window.tren = {
  sim, W, perf, ren,
  at(name) { const st = R.stations.find((q) => q.name.toLowerCase().includes(name.toLowerCase())); if (st) { sim.s = st.s; sim.jump = null; sim.stopAt = st; sim.dwell = 9999; } return st?.name; },
  set(s, v = 0) { sim.s = s; sim.v = v; sim.stopAt = null; sim.jump = null; sim.cruise = v; },
  go: goTo,
};
