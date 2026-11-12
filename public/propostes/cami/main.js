// «Camí» — the engine. Native vertical scrolling is the only input: the page is an
// empty spacer, the stage is fixed, and every layer of the picture is moved by the
// scroll position with transforms and opacity only — as CSS scroll-driven animations
// where the browser has them (they run on the compositor), with a requestAnimationFrame
// fallback elsewhere. Only the stretches of picture near the viewport exist in the DOM.
import { initWorld, W, DW, K, S0, SEC, F_SLOPE, yOf } from './world.js';
import { groundSection, slopeSection, mistSection, F_MIST, panorama, PANO_TOP, PANO_BELOW, cloudStrip, stars, flyby, trainSVG, fmtAlt, SKY_SPAN, cloudShadows, marginArt } from './render.js';
import { PALETTE_KEYS, clamp, lerp, smooth, hash } from './art.js';

const $ = (q) => document.querySelector(q);
const root = document.documentElement, stage = $('#stage'), spacer = $('#spacer');
const SDA = !!(window.CSS && CSS.supports && CSS.supports('animation-timeline: scroll()')) && !/[?&]raf=1/.test(location.search);
const keyCss = document.head.appendChild(document.createElement('style'));

const data = await (await fetch('data.json')).json();
initWorld(data);
const LEN = W.LEN, SPAN = LEN - S0;
const pOf = (km) => clamp((km - S0) / SPAN);

let u = 1, SH = 844, HZ = 228, ANCH = 675, stageH = 844, cur = S0, prog = 0, maxScroll = 1, dirty = true;

// ───────────────────────── scroll-linked tracks ─────────────────────────
// A track ties one element's translateY or opacity to the scroll progress through
// piecewise-linear stops; it becomes a @keyframes rule or a per-frame style write.
let tracks = [], budget = 1, spacerH = 0;
const track = (el, kind, stops) => tracks.push({ el, kind, stops, last: null });
function commitTracks() {
  if (!SDA) { for (const t of tracks) t.last = null; return; }
  let css = '';
  tracks.forEach((t, i) => {
    css += `@keyframes ck${i}{${t.stops.map(([q, v]) => `${(q * 100).toFixed(3)}%{${t.kind === 'y' ? `transform:translate3d(0,${v.toFixed(1)}px,0)` : `opacity:${v.toFixed(3)}`}}`).join('')}}`;
    t.el.style.animation = `ck${i} 1s linear both`;
    t.el.style.animationTimeline = 'scroll(root block)';
  });
  keyCss.textContent = css;
}
function runTracks(p) {
  for (const t of tracks) {
    const s = t.stops; let i = 0;
    while (i < s.length - 2 && p > s[i + 1][0]) i++;
    const v = lerp(s[i][1], s[i + 1][1], clamp((p - s[i][0]) / (s[i + 1][0] - s[i][0] || 1)));
    const q = t.kind === 'y' ? Math.round(v * 2) / 2 : Math.round(v * 500) / 500;
    if (q === t.last) continue;
    t.last = q;
    if (t.kind === 'y') t.el.style.transform = `translate3d(0,${q}px,0)`; else t.el.style.opacity = q;
  }
}

// ───────────────────────── virtual strips ─────────────────────────
class Strip {
  constructor(el, f, gen) { this.el = el; this.f = f; this.gen = gen; this.secs = new Map(); }
  T(km) { return ANCH - yOf(km, this.f); } // du: where the strip's origin sits on the stage
  update(km) {
    const T = this.T(km), a = Math.floor((HZ - 70 - T) / SEC), b = Math.floor((SH + 50 - T) / SEC);
    let made = 0;
    for (let k = a; k <= b; k++) if (!this.secs.has(k)) { this.make(k); made++; }
    if (made) budget = 0;
    else if (budget > 0) { // paint the next stretch ahead while idle: one section per frame, all strips together
      const k = !this.secs.has(a - 1) ? a - 1 : !this.secs.has(b + 1) ? b + 1 : null;
      if (k != null) { this.make(k); budget--; }
    }
    for (const [k, rec] of this.secs) if (k < a - 2 || k > b + 2) { for (const n of rec) n.remove(); this.secs.delete(k); }
  }
  make(k) {
    const out = this.gen(k), rec = [];
    if (out.html) { this.el.insertAdjacentHTML('beforeend', out.html); rec.push(this.el.lastElementChild); }
    for (const t of out.trains || []) {
      const lane = document.createElement('div');
      lane.className = 'train-lane'; lane.style.top = `calc(var(--u)*${t.y})`;
      lane.innerHTML = `<div class="train" style="animation-delay:-${(hash(k, 3) % 30)}s">${trainSVG(t.km)}</div>`;
      this.el.appendChild(lane); rec.push(lane);
    }
    this.secs.set(k, rec);
  }
  clear() { for (const rec of this.secs.values()) for (const n of rec) n.remove(); this.secs.clear(); }
}
const strips = [new Strip($('#slopes'), F_SLOPE, slopeSection), new Strip($('#ground'), 1, groundSection), new Strip($('#mist'), F_MIST, mistSection)];

// ───────────────────────── sky, haze, light ─────────────────────────
const hexA = (h, a) => `rgba(${parseInt(h.slice(1, 3), 16)},${parseInt(h.slice(3, 5), 16)},${parseInt(h.slice(5, 7), 16)},${a})`;
const layers = { skies: [], back: [], hazes: [], tints: [] };
function buildSky() {
  const skies = $('#skies'), back = $('#backdrop'), hazes = $('#hazes'), tints = $('#tints');
  for (const k of PALETTE_KEYS) {
    const a = document.createElement('div');
    a.style.background = `linear-gradient(${k.skyTop} 0%, ${k.skyMid} 52%, ${k.skyLow} 96%)`;
    skies.appendChild(a); layers.skies.push(a);
    const b = a.cloneNode(); b.style.background = `linear-gradient(${k.skyTop}, ${k.skyLow} 60%, ${k.haze})`;
    back.appendChild(b); layers.back.push(b);
    const h = document.createElement('div'), c = k.haze, f = HAZE[layers.hazes.length] ?? 1, at = (d) => (((60 + clamp(d * f, -60, 110)) / 170) * 100).toFixed(1) + '%';
    h.style.background = `linear-gradient(${hexA(c, 0)} ${at(-40)}, ${hexA(c, 0.5)} ${at(-14)}, ${hexA(c, 0.95)} ${at(-2)}, ${hexA(c, 1)} ${at(0)}, ${hexA(c, 1)} ${at(5)}, ${hexA(c, 0.7)} ${at(18)}, ${hexA(c, 0.3)} ${at(40)}, ${hexA(c, 0.08)} ${at(64)}, ${hexA(c, 0)} ${at(84)})`;
    hazes.appendChild(h); layers.hazes.push(h);
  }
  for (const c of ['rgba(126,150,220,.05)', 'rgba(255,176,72,.13)', 'rgba(96,84,176,.12)']) { const t = document.createElement('div'); t.style.background = c; tints.appendChild(t); layers.tints.push(t); }
  $('#stars').innerHTML = stars();
  $('#shadows').firstElementChild.innerHTML = cloudShadows();
  if (root.clientWidth > 700) { const m = document.createElement('div'); m.className = 'mart'; m.innerHTML = marginArt(); back.appendChild(m); }
  $('#cloudsFar').firstElementChild.innerHTML = cloudStrip(TRAVEL_FAR, true);
  $('#cloudsNear').firstElementChild.innerHTML = cloudStrip(TRAVEL_NEAR, false);
  // paper grain: one small tile, made here
  const c = document.createElement('canvas'); c.width = c.height = 180;
  const g = c.getContext('2d'), im = g.createImageData(180, 180);
  let s = 12345; const rnd = () => ((s = (s * 1664525 + 1013904223) | 0) >>> 8) / 16777216;
  for (let i = 0; i < 180 * 180; i++) { const v = rnd(), w = rnd(); im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v > 0.5 ? 255 : 40; im.data[i * 4 + 3] = Math.abs(v - 0.5) * 2 * w * 46; }
  g.putImageData(im, 0, 0);
  g.globalAlpha = 0.05; g.strokeStyle = '#3a3050'; g.lineWidth = 1;
  for (let i = 0; i < 70; i++) { const x = rnd() * 180, y = rnd() * 180, l = 8 + rnd() * 26; g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y + (rnd() - 0.5) * 3); g.stroke(); }
  $('#grain').style.backgroundImage = `url(${c.toDataURL('image/png')})`;
}
const TRAVEL_FAR = 700, TRAVEL_NEAR = 1500;
const HAZE = [1.4, 0.9, 0.68, 0.8, 0.95, 0.9]; // how thick the haze lies on the horizon, per hour of the day

// ───────────────────────── far skylines: dissolve from one painting to the next ─────────────────────────
const panoBox = $('#panos'), panoEls = new Map();
function updatePanos() {
  const n = data.panos.length, f = clamp(cur / (data.pstep / 1000), 0, n - 1), A = Math.min(n - 1, Math.floor(f)), B = Math.min(n - 1, A + 1), t = f - A;
  for (const j of [A, B]) {
    if (panoEls.has(j)) continue;
    const tmp = document.createElement('div'); tmp.innerHTML = panorama(j);
    const el = tmp.firstElementChild; el.dataset.j = j;
    let before = null; for (const c of panoBox.children) if (+c.dataset.j > j) { before = c; break; }
    panoBox.insertBefore(el, before); panoEls.set(j, el);
  }
  for (const [j, el] of panoEls) {
    if (j !== A && j !== B) { el.remove(); panoEls.delete(j); continue; }
    const o = A === B ? 1 : j === A ? 1 - smooth(0.62, 0.98, t) : smooth(0.18, 0.62, t);
    el.style.opacity = o.toFixed(3);
    el.lastElementChild.style.opacity = (A === B ? 1 : j === A ? 1 - smooth(0.3, 0.5, t) : smooth(0.5, 0.7, t)).toFixed(2);
    el.style.transform = `translate3d(0,${((cur - data.panos[j].s / 1000) * 6 * u).toFixed(1)}px,0)`;
  }
}

// ───────────────────────── grasses brushing past ─────────────────────────
const flyBox = $('#fly'), flyEls = new Map(), FLY_STEP = 0.21, FLY_AHEAD = 0.46;
const flyKm = (i) => i * FLY_STEP + (hash(i, 5) % 100) / 1000;
function updateFly() {
  const i0 = Math.floor((cur - 0.08) / FLY_STEP), i1 = Math.ceil((cur + FLY_AHEAD) / FLY_STEP), seen = new Set();
  for (let i = i0; i <= i1; i++) {
    const s = flyKm(i), dz = s - cur;
    if (dz > FLY_AHEAD || dz < -0.06 || s < S0 + 0.1 || s > LEN - 0.25) continue;
    seen.add(i);
    let el = flyEls.get(i);
    if (!el) { el = document.createElement('div'); el.innerHTML = flyby(i, s); flyBox.appendChild(el); flyEls.set(i, el); }
    const q = 1 - dz / FLY_AHEAD, e = q * q * (0.35 + 0.65 * q), side = hash(i, 9) & 1 ? 1 : -1;
    const x = DW / 2 + side * lerp(118, 214, e), y = lerp(HZ + (SH - HZ) * 0.52, SH + 86, e), sc = lerp(0.34, 1.9, e);
    el.style.transform = `translate3d(${((x - 60) * u).toFixed(1)}px,${((y - 110) * u).toFixed(1)}px,0) scale(${sc.toFixed(3)})`;
    el.style.opacity = smooth(0, 0.2, q).toFixed(2);
  }
  for (const [i, el] of flyEls) if (!seen.has(i)) { el.remove(); flyEls.delete(i); }
}

// ───────────────────────── arrivals: title cards ─────────────────────────
const VIRTUAL = {
  'Llac de la Bollosa': "Gran llac d'alta muntanya al curs alt de la Tet, envoltat de pi negre: la porta dels estanys del Carlit.",
  'Estanys del Carlit': "Un rosari d'estanys glacials sota el Carlit (2.921 m), el cim més alt de la Cerdanya.",
};
const arrivals = [];
for (const s of data.stops) { const pl = data.places.find((q) => q.n === s.n); arrivals.push({ km: s.s / 1000, n: s.n, a: s.a, t: pl ? pl.t : VIRTUAL[s.n], big: true }); }
for (const q of data.places) if (q.p === 2 && Math.abs(q.d) < 1.35 && !arrivals.some((a) => a.n === q.n)) arrivals.push({ km: q.s / 1000, n: q.n, a: q.a, t: q.t, big: false });
arrivals.sort((a, b) => a.km - b.km);
const card = $('#card'), fin = $('#fin'), intro = $('#intro'), hint = $('#hint');
let shown = null, pinned = 0, pinnedItem = null, pinnedAt = 0;
function fillCard(it) {
  card.querySelector('.alt').textContent = fmtAlt(it.a) + (it.m && it.m !== it.n ? ' · ' + it.m : '');
  card.querySelector('h2').textContent = it.n;
  card.querySelector('.txt').textContent = it.t || '';
  card.classList.toggle('small', !it.big);
}
function updateCards() {
  let best = null, bd = 9;
  if (performance.now() < pinned && Math.abs(cur - pinnedAt) > 0.25) pinned = 0;
  if (performance.now() < pinned) best = pinnedItem;
  else for (const a of arrivals) { const dz = a.km - cur; if (dz > -0.05 && dz < (a.big ? 0.58 : 0.5)) { const d = Math.abs(dz - 0.22) - (a.big ? 0.2 : 0); if (d < bd) { bd = d; best = a; } } }
  if (prog > 0.992) best = null;
  if (best !== shown) {
    if (best) { if (shown && card.classList.contains('show')) { card.classList.remove('show'); const b = best; setTimeout(() => { if (shown === b) { fillCard(b); card.classList.add('show'); } }, 260); } else { fillCard(best); card.classList.add('show'); } }
    else card.classList.remove('show');
    shown = best;
  }
  fin.classList.toggle('show', prog > 0.994);
  // ribbon: which stop are we at
  let now = -1;
  data.stops.forEach((s, i) => { if (cur >= s.s / 1000 - 0.35) now = i; });
  if (now !== ribbonNow) { ribbonNow = now; ribbonBtns.forEach((b, i) => { b.classList.toggle('now', i === now); b.classList.toggle('past', i < now); }); }
}

// ───────────────────────── the ribbon ─────────────────────────
const ribbon = $('#ribbon'); let ribbonBtns = [], ribbonNow = -2, me;
function buildRibbon() {
  const e = data.elev, lo = 900, hi = 2400, H = 400, pts = [];
  for (let i = Math.round(S0 * 10); i < e.length; i += 3) pts.push([26 - 3 - ((e[i] - lo) / (hi - lo)) * 21, H * (1 - pOf(i / 10))]);
  const d = 'M26 ' + H + 'L' + pts.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L') + 'L26 0Z';
  ribbon.innerHTML = `<svg viewBox="0 0 26 ${H}" preserveAspectRatio="none"><path d="${d}" fill="rgba(251,244,223,.8)" stroke="#33405f" stroke-width="1" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg><div class="me"></div>`;
  me = ribbon.querySelector('.me');
  ribbonBtns = data.stops.map((s) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = { 'Bellver de Cerdanya': 'Bellver', 'Llac de la Bollosa': 'la Bollosa', 'Estanys del Carlit': 'Carlit' }[s.n] || s.n;
    b.style.top = (100 * (1 - pOf(s.s / 1000))).toFixed(2) + '%';
    b.title = `${s.n} · ${fmtAlt(s.a)}`;
    b.addEventListener('click', () => goTo(Math.max(S0, s.s / 1000 - 0.3)));
    ribbon.appendChild(b); return b;
  });
}
function goTo(km) { window.scrollTo({ top: pOf(km) * maxScroll, behavior: 'smooth' }); }

// ───────────────────────── layout and the frame ─────────────────────────
function layout() {
  const vw = root.clientWidth, vh = window.innerHeight;
  const col = Math.min(vw, Math.max(430, Math.round(vh * 0.6)));
  u = col / DW;
  root.style.setProperty('--u', u + 'px'); root.style.setProperty('--col', col + 'px');
  stageH = stage.getBoundingClientRect().height || vh;
  SH = stageH / u; HZ = Math.round(SH * 0.3); ANCH = SH * 0.8;
  root.style.setProperty('--hz', HZ * u + 'px');
  const keep = prog;
  spacerH = Math.round(SPAN * K * u + stageH);
  spacer.style.height = spacerH + 'px';
  maxScroll = Math.max(1, spacerH - vh);
  tracks = [];
  for (const s of strips) track(s.el, 'y', [[0, s.T(S0) * u], [1, s.T(LEN) * u]]);
  const sky = (HZ - SKY_SPAN) * u; // strips are drawn for SKY_SPAN du of sky: line their foot up with the horizon
  track($('#cloudsFar'), 'y', [[0, sky + 30 * u], [1, sky - (TRAVEL_FAR - 30) * u]]);
  track($('#cloudsNear'), 'y', [[0, sky + 10 * u], [1, sky - (TRAVEL_NEAR - 10) * u]]);
  PALETTE_KEYS.forEach((k, i) => {
    if (!i) return;
    const a = pOf(PALETTE_KEYS[i - 1].km), b = pOf(k.km), st = a > 0 ? [[0, 0], [a, 0], [b, 1], [1, 1]] : [[0, 0], [b, 1], [1, 1]];
    for (const set of [layers.skies, layers.back, layers.hazes]) track(set[i], 'o', b >= 1 ? st.slice(0, -1) : st);
  });
  track(layers.tints[0], 'o', [[0, 1], [pOf(3), 0.7], [pOf(9), 0], [1, 0]]);
  track(layers.tints[1], 'o', [[0, 0], [pOf(34), 0], [pOf(46), 1], [1, 0.55]]);
  track(layers.tints[2], 'o', [[0, 0], [pOf(47), 0], [1, 1]]);
  track($('#stars'), 'o', [[0, 0], [pOf(49.5), 0], [1, 1]]);
  track($('#shadows'), 'o', [[0, 0], [pOf(7), 0], [pOf(11), 1], [pOf(40), 1], [pOf(46), 0], [1, 0]]);
  track(intro, 'o', [[0, 1], [0.008, 0], [1, 0]]);
  track(hint, 'o', [[0, 1], [0.004, 0], [1, 0]]);
  const rh = ribbon.getBoundingClientRect().height;
  track(me, 'y', [[0, rh], [1, 0]]);
  commitTracks();
  if (keep > 0.001) window.scrollTo(0, keep * maxScroll);
  dirty = true; frame();
}
let raf = 0;
function frame() {
  raf = 0;
  const y = window.scrollY || root.scrollTop || 0;
  maxScroll = Math.max(1, spacerH - window.innerHeight); // the toolbar of a phone comes and goes
  prog = clamp(y / maxScroll); cur = S0 + prog * SPAN;
  if (!SDA) runTracks(prog);
  budget = 1;
  for (const s of strips) s.update(cur);
  updatePanos(); updateFly(); updateCards();
  dirty = false;
}
const ask = () => { if (!raf) raf = requestAnimationFrame(frame); };
addEventListener('scroll', ask, { passive: true });
let rz = 0, lastW = 0, lastH = 0;
const coarse = matchMedia('(pointer: coarse)').matches;
if (!coarse) hint.firstElementChild.textContent = 'Desplaça la pàgina per caminar';
addEventListener('resize', () => {
  // phones fire resize when the toolbar hides: ignore height-only twitches
  if (coarse && root.clientWidth === lastW && Math.abs(window.innerHeight - lastH) < 130) return;
  clearTimeout(rz); rz = setTimeout(() => { lastW = root.clientWidth; lastH = window.innerHeight; layout(); }, 120);
});
document.addEventListener('visibilitychange', () => root.classList.toggle('paused', document.hidden));

// tap a name: say how high it stands
stage.addEventListener('click', (ev) => {
  const t = ev.target.closest && ev.target.closest('text.pl');
  if (!t) { if (performance.now() < pinned && !ev.target.closest('.ribbon')) { pinned = 0; updateCards(); } return; }
  const it = t.dataset.lake != null ? { ...W.lakes[+t.dataset.lake], big: false, t: 'Estany glacial del circ del Carlit.' } : (() => { const q = data.places[+t.dataset.i]; return { n: q.n, a: q.a, t: q.t, m: q.m, big: q.p >= 3 }; })();
  stage.querySelectorAll('text.pl.on').forEach((n) => n.classList.remove('on'));
  t.classList.add('on');
  pinnedItem = it; pinnedAt = cur; pinned = performance.now() + 6500; shown = null; updateCards();
  setTimeout(() => { t.classList.remove('on'); updateCards(); }, 6600);
});
$('#again').addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

buildSky(); buildRibbon();
lastW = root.clientWidth; lastH = window.innerHeight;
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
layout();
requestAnimationFrame(() => requestAnimationFrame(() => { root.dataset.ready = 'true'; }));
