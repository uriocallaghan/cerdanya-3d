// Almanac de pagès — a wall calendar of the Cerdanya, twelve plates, turned with a real page curl.
import { buildPage, PW, PH } from './page.js';
import { moonPhases, MONTHS } from './calendar.js';
import { TEXT } from './months.js';
import { Curl } from './curl.js';

const $ = (s) => document.querySelector(s);
const stage = $('#stage'), pageEl = $('#page'), ringsEl = $('#rings'), hangerEl = $('#hanger'), stackEl = $('#stack');
const tabsEl = $('#tabs'), cardEl = $('#card'), hintEl = $('#hint'), canvas = $('#curl');
const KEYS = ['gener', 'febrer', 'marc', 'abril', 'maig', 'juny', 'juliol', 'agost', 'setembre', 'octubre', 'novembre', 'desembre'];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ------------------------------------------------------------------ procedural textures
function woodTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024;
  const g = c.getContext('2d');
  const planks = 8, pw = c.width / planks;
  let seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < planks; i++) {
    const hue = 24 + r() * 6, light = 33 + r() * 7;
    g.fillStyle = `hsl(${hue},${42 + r() * 10}%,${light}%)`; g.fillRect(i * pw, 0, pw, c.height);
    // grain
    for (let k = 0; k < 46; k++) {
      const x0 = i * pw + r() * pw, amp = 2 + r() * 6, freq = 0.004 + r() * 0.01, ph = r() * 6;
      g.strokeStyle = `rgba(${r() < 0.5 ? '60,30,12' : '210,150,90'},${0.06 + r() * 0.12})`; g.lineWidth = 0.6 + r() * 1.6;
      g.beginPath();
      for (let y = 0; y <= c.height; y += 8) { const x = x0 + Math.sin(y * freq + ph) * amp + Math.sin(y * 0.031 + k) * 0.8; y ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
    }
    // a knot
    if (r() < 0.8) {
      const kx = i * pw + pw * (0.3 + r() * 0.4), ky = r() * c.height;
      for (let k = 6; k > 0; k--) { g.strokeStyle = `rgba(70,35,15,${0.12 + k * 0.03})`; g.lineWidth = 1.2; g.beginPath(); g.ellipse(kx, ky, k * 3.2, k * 7, 0, 0, Math.PI * 2); g.stroke(); }
      g.fillStyle = 'rgba(60,28,10,0.6)'; g.beginPath(); g.ellipse(kx, ky, 3, 6, 0, 0, Math.PI * 2); g.fill();
    }
    // plank gap and highlight
    g.fillStyle = 'rgba(30,14,5,0.75)'; g.fillRect(i * pw, 0, 2.5, c.height);
    g.fillStyle = 'rgba(255,220,170,0.08)'; g.fillRect(i * pw + 2.5, 0, 2, c.height);
    // nails
    for (const y of [60 + r() * 30, 560 + r() * 30]) { g.fillStyle = 'rgba(40,30,25,0.8)'; g.beginPath(); g.arc(i * pw + pw / 2, y, 3, 0, 7); g.fill(); g.fillStyle = 'rgba(200,190,170,0.35)'; g.beginPath(); g.arc(i * pw + pw / 2 - 1, y - 1, 1.2, 0, 7); g.fill(); }
  }
  return c.toDataURL('image/jpeg', 0.86);
}
function grainTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), im = g.createImageData(256, 256);
  let seed = 3; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 256 * 256; i++) { const v = 200 + r() * 55; im.data[i * 4] = v; im.data[i * 4 + 1] = v * 0.97; im.data[i * 4 + 2] = v * 0.9; im.data[i * 4 + 3] = 255; }
  g.putImageData(im, 0, 0);
  // fibres
  for (let k = 0; k < 140; k++) { g.strokeStyle = `rgba(150,110,60,${0.08 + r() * 0.12})`; g.lineWidth = 0.6; g.beginPath(); const x = r() * 256, y = r() * 256, a = r() * 6.3, l = 3 + r() * 10; g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a + 0.5) * l * 0.5, y + Math.sin(a + 0.5) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
  return c.toDataURL('image/png');
}

// ------------------------------------------------------------------ state
let data, places = new Map(), grainUrl, fontCss = '', fontsReady = null;
let cur = Math.max(0, KEYS.indexOf(location.hash.slice(1)));
if (!location.hash) cur = 4;
const svgCache = new Map(), texCache = new Map();
let layout = { pw: 360, ph: 600, left: 0, top: 0, scale: 0.6 };
let curl = null, dpr = Math.min(2, devicePixelRatio || 1);

function pageSvg(m) {
  if (!svgCache.has(m)) svgCache.set(m, buildPage(m, data, grainUrl));
  return svgCache.get(m);
}
async function pageTexture(m) {
  const key = `${m}@${layout.pw}`;
  if (texCache.has(key)) return texCache.get(key);
  const p = (async () => {
    await fontsReady;
    const svg = pageSvg(m).replace('<defs>', `<defs><style>${fontCss}</style>`);
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const img = new Image(); img.decoding = 'async'; img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    const k = Math.min(2, dpr);
    c.width = Math.round(layout.pw * k); c.height = Math.round(layout.ph * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    return c;
  })();
  texCache.set(key, p);
  if (texCache.size > 6) texCache.delete(texCache.keys().next().value);
  return p;
}
async function loadFontCss() {
  const fonts = [['Berkshire Swash', 'normal', 'berkshire'], ['IM Fell English', 'normal', 'fell'], ['IM Fell English', 'italic', 'fell-italic'], ['IM Fell English SC', 'normal', 'fell-sc']];
  const parts = await Promise.all(fonts.map(async ([fam, style, file]) => {
    const buf = await (await fetch(`fonts/${file}.woff2`)).arrayBuffer();
    let bin = ''; const u8 = new Uint8Array(buf);
    for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return `@font-face{font-family:'${fam}';font-style:${style};src:url(data:font/woff2;base64,${btoa(bin)}) format('woff2');}`;
  }));
  fontCss = parts.join('');
}

// ------------------------------------------------------------------ layout & chrome
function doLayout() {
  const vw = innerWidth, vh = innerHeight;
  const cs = getComputedStyle(document.documentElement);
  const safeTop = parseFloat(cs.getPropertyValue('--sat')) || 0;
  const headerH = 44 + safeTop, tabsH = 52, hangH = 36;
  const availH = vh - headerH - tabsH - hangH - 14;
  let ph = Math.min(availH, (vw - 26) / 0.6);
  ph = Math.max(300, Math.floor(ph));
  const pw = Math.round(ph * 0.6);
  const totalH = hangH + ph + 14 + tabsH;
  const top0 = headerH + Math.max(0, (vh - headerH - totalH) / 2) + hangH;
  document.documentElement.style.setProperty('--pw', pw + 'px');
  document.documentElement.style.setProperty('--ph', ph + 'px');
  stage.style.top = top0 + 'px';
  layout = { pw, ph, left: (vw - pw) / 2, top: top0, scale: pw / PW };
  tabsEl.style.top = top0 + ph + 22 + 'px';
  hintEl.style.top = top0 + ph + 60 + 'px';
  hintEl.style.display = vh - (top0 + ph + 60) > 24 ? 'block' : 'none';
  drawRings(); drawHanger(); drawStack();
  if (curl) curl.resize(vw, vh, dpr);
}
function drawRings() {
  const s = layout.scale, w = layout.pw;
  let out = `<defs><linearGradient id="wire" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2c2a2e"/><stop offset="0.45" stop-color="#b9b6bd"/><stop offset="1" stop-color="#3b383e"/></linearGradient></defs>`;
  for (let i = 0; i < 17; i++) {
    if (i === 8) continue;
    const x = (60 + i * 30) * s, y0 = 15 * s;
    for (const dx of [-1.6, 1.6]) out += `<path d="M${(x + dx * s).toFixed(1)},${y0.toFixed(1)} C${(x + dx * s - 4 * s).toFixed(1)},${(y0 - 12 * s).toFixed(1)} ${(x + dx * s - 3 * s).toFixed(1)},${(-14 * s).toFixed(1)} ${(x + dx * s + 2 * s).toFixed(1)},${(-15 * s).toFixed(1)}" stroke="url(#wire)" stroke-width="${(2.6 * s).toFixed(2)}" fill="none" stroke-linecap="round"/>`;
  }
  // the hanger hook in the middle
  const cx = 300 * s;
  out += `<path d="M${cx - 14 * s},${10 * s} Q${cx},${-22 * s} ${cx + 14 * s},${10 * s}" stroke="url(#wire)" stroke-width="${3 * s}" fill="none"/>`;
  ringsEl.setAttribute('height', String(30 * s));
  ringsEl.style.top = layout.top + 'px'; ringsEl.style.left = layout.left + 'px'; ringsEl.setAttribute('width', String(w));
  ringsEl.setAttribute('viewBox', `0 0 ${w} ${30 * s}`);
  ringsEl.innerHTML = out;
}
function drawHanger() {
  const s = layout.scale, top = layout.top;
  const nailY = top - 40, h = 40;
  hangerEl.style.top = nailY - 10 + 'px';
  hangerEl.setAttribute('width', '40'); hangerEl.setAttribute('height', String(h + 14));
  hangerEl.style.marginLeft = '-20px';
  hangerEl.innerHTML = `<path d="M20,10 L${20 - 12 * s},${h + 10 - 6 * s} M20,10 L${20 + 12 * s},${h + 10 - 6 * s}" stroke="#2f2a26" stroke-width="1.4"/><ellipse cx="21" cy="13" rx="6" ry="2.2" fill="rgba(0,0,0,0.35)"/><circle cx="20" cy="10" r="4.6" fill="#6f6a64"/><circle cx="20" cy="10" r="4.6" fill="url(#nailg)"/><defs><radialGradient id="nailg" cx="0.35" cy="0.35" r="0.7"><stop offset="0" stop-color="#e8e2d8"/><stop offset="0.5" stop-color="#8a847c"/><stop offset="1" stop-color="#3a342e"/></radialGradient></defs>`;
}
function drawStack() {
  const left = 11 - cur, n = Math.min(6, Math.ceil(left / 2));
  let html = '';
  for (let i = n; i >= 1; i--) html += `<i style="top:${i * 1.6}px;opacity:${1 - i * 0.08}"></i>`;
  stackEl.innerHTML = html;
  stackEl.style.height = layout.ph + 'px';
}
function buildTabs() {
  tabsEl.innerHTML = MONTHS.map((n, i) => `<button data-m="${i}" aria-label="${n}">${n[0]}</button>`).join('');
  tabsEl.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) goTo(+b.dataset.m); });
}
function markTabs() {
  [...tabsEl.children].forEach((b, i) => b.classList.toggle('on', i === cur));
  tabsEl.style.setProperty('--acc', TEXT[cur].accent);
}
function showPage(m) {
  pageEl.innerHTML = pageSvg(m);
}
function setCur(m) {
  cur = m; markTabs(); drawStack();
  history.replaceState(null, '', '#' + KEYS[m]);
  prefetch();
}
function prefetch() {
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 120));
  idle(() => { pageTexture(cur).then(() => idle(() => { if (cur < 11) pageTexture(cur + 1); if (cur > 0) pageTexture(cur - 1); })); });
}

// ------------------------------------------------------------------ the curl interaction
const anim = { mode: null, G: [0, 0], F: [0, 0], target: null, raf: 0, from: 0, to: 0, onEnd: null };
function draw() {
  curl.draw(anim.G, anim.F, [layout.left, layout.top], layout.scale);
}
function startCurl(mode, to, gx) {
  // mode 'fwd': the current page lifts away revealing `to`; 'back': page `to` comes down over the current
  hideCard();
  anim.mode = mode; anim.to = to; anim.from = cur;
  anim.G = [gx, PH];
  anim.full = [gx - 60, PH - 2.35 * PH];
  anim.F = mode === 'fwd' ? [gx, PH] : [...anim.full];
  const texM = mode === 'fwd' ? cur : to;
  return pageTexture(texM).then((tex) => {
    if (anim.mode !== mode) return false;
    curl.setTexture(tex);
    draw();
    canvas.style.visibility = 'visible';
    if (mode === 'fwd') showPage(to);
    return true;
  });
}
function finish(complete) {
  const { mode, to, from } = anim;
  if (mode === 'fwd') { if (complete) setCur(to); else showPage(from); }
  if (mode === 'back' && complete) { showPage(to); setCur(to); }
  anim.mode = null;
  requestAnimationFrame(() => { canvas.style.visibility = 'hidden'; curl.clear(); });
}
function animateTo(target, complete, ms = 520) {
  cancelAnimationFrame(anim.raf);
  const F0 = [...anim.F], t0 = performance.now();
  const step = (now) => {
    let t = Math.min(1, (now - t0) / ms);
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const bow = Math.sin(Math.PI * t) * (complete ? -40 : 0) * (anim.mode === 'fwd' ? 1 : -1);
    anim.F = [F0[0] + (target[0] - F0[0]) * e + bow, F0[1] + (target[1] - F0[1]) * e];
    draw();
    if (t < 1) anim.raf = requestAnimationFrame(step); else finish(complete);
  };
  anim.raf = requestAnimationFrame(step);
}
async function goTo(m) {
  if (m === cur || anim.mode) return;
  if (reduced || !curl) { showPage(m); setCur(m); return; }
  const fwd = m > cur, gx = PW * 0.8;
  const ok = await startCurl(fwd ? 'fwd' : 'back', m, gx);
  if (!ok) return;
  if (fwd) { anim.F = [gx, PH]; animateTo(anim.full, true, 1050); }
  else animateTo(anim.G, true, 1050);
}
const next = () => cur < 11 && goTo(cur + 1), prev = () => cur > 0 && goTo(cur - 1);

// pointer handling on the page
let ptr = null;
function toPage(e) { return [(e.clientX - layout.left) / layout.scale, (e.clientY - layout.top) / layout.scale]; }
stage.addEventListener('pointerdown', (e) => {
  if (anim.mode || ptr) return;
  ptr = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), started: false, hist: [] };
  stage.setPointerCapture(e.pointerId);
});
stage.addEventListener('pointermove', (e) => {
  if (!ptr || e.pointerId !== ptr.id) return;
  const dx = e.clientX - ptr.x, dy = e.clientY - ptr.y;
  ptr.hist.push([performance.now(), e.clientX, e.clientY]); if (ptr.hist.length > 6) ptr.hist.shift();
  if (!ptr.started && Math.hypot(dx, dy) > 9 && !curl) { ptr.started = true; ptr.dead = true; (dy < 0 || dx < 0 ? next : prev)(); return; }
  if (!ptr.started && Math.hypot(dx, dy) > 9) {
    const up = dy < 0 ? Math.abs(dy) > Math.abs(dx) * 0.6 : false;
    const left = dx < 0 && Math.abs(dx) > Math.abs(dy);
    const fwd = up || left;
    const to = fwd ? cur + 1 : cur - 1;
    if (to < 0 || to > 11) { ptr.dead = true; ptr.started = true; return; }
    ptr.started = true; ptr.mode = fwd ? 'fwd' : 'back';
    const [sx] = toPage({ clientX: ptr.x, clientY: ptr.y });
    ptr.gx = Math.min(PW - 30, Math.max(30, sx));
    ptr.ready = false;
    startCurl(ptr.mode, to, ptr.gx).then((ok) => { if (ptr) ptr.ready = ok; });
  }
  if (ptr.started && !ptr.dead && ptr.ready) {
    const k = 1 / layout.scale;
    let ddx = dx * k, ddy = dy * k;
    if (ptr.mode === 'fwd') {
      if (Math.abs(dx) > Math.abs(dy)) { ddy = -Math.abs(ddx) * 1.3; ddx = ddx * 0.5; }
      anim.F = [anim.G[0] + ddx, Math.min(PH, anim.G[1] + ddy * 1.15)];
    } else {
      if (Math.abs(dx) > Math.abs(dy)) { ddy = Math.abs(ddx) * 1.3; ddx = -ddx * 0.3; }
      anim.F = [anim.full[0] + ddx, Math.min(PH, anim.full[1] + ddy * 2.1)];
    }
    draw();
  }
});
function endPtr(e) {
  if (!ptr || e.pointerId !== ptr.id) return;
  const p = ptr; ptr = null;
  if (!p.started) { tap(e); return; }
  if (p.dead || !anim.mode) return;
  if (!p.ready) { anim.mode = null; return; }
  hintEl.style.opacity = 0;
  const h = p.hist, v = h.length > 1 ? (h[h.length - 1][2] - h[0][2]) / Math.max(1, h[h.length - 1][0] - h[0][0]) : 0;
  const vx = h.length > 1 ? (h[h.length - 1][1] - h[0][1]) / Math.max(1, h[h.length - 1][0] - h[0][0]) : 0;
  if (anim.mode === 'fwd') {
    const prog = (anim.G[1] - anim.F[1]) / (2.35 * PH);
    const go = prog > 0.18 || v < -0.45 || vx < -0.6;
    animateTo(go ? anim.full : anim.G, go, go ? 700 : 360);
  } else {
    const prog = (anim.F[1] - anim.full[1]) / (2.35 * PH);
    const go = prog > 0.25 || v > 0.45 || vx > 0.6;
    animateTo(go ? anim.G : anim.full, go, go ? 620 : 380);
  }
}
stage.addEventListener('pointerup', endPtr);
stage.addEventListener('pointercancel', endPtr);

// wheel & keys
let wheelAcc = 0, wheelT = 0;
addEventListener('wheel', (e) => {
  e.preventDefault();
  const now = performance.now(); if (now - wheelT > 400) wheelAcc = 0; wheelT = now;
  wheelAcc += e.deltaY;
  if (anim.mode) return;
  if (wheelAcc > 60) { wheelAcc = 0; next(); } else if (wheelAcc < -60) { wheelAcc = 0; prev(); }
}, { passive: false });
addEventListener('keydown', (e) => {
  if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); next(); }
  if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); prev(); }
  if (e.key === 'Escape') hideCard();
});

// ------------------------------------------------------------------ village / summit card
function tap(e) {
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const lbl = el && el.closest && el.closest('.lbl');
  if (!lbl) { hideCard(); return; }
  const name = lbl.dataset.place || lbl.dataset.peak;
  let alt, desc;
  if (lbl.dataset.place) { const p = places.get(name); alt = p?.alt; desc = p?.desc; }
  else { const p = data.peaks.find((q) => q.n === name); alt = p?.alt; desc = p?.d; }
  const first = (desc || '').split(/(?<=\.)\s/)[0];
  cardEl.innerHTML = `<h3>${name}</h3><div class="alt">${alt ? alt.toLocaleString('ca-ES') + ' m' : ''}${lbl.dataset.peak ? ' · cim' : ''}</div><p>${first}</p>`;
  const r = lbl.getBoundingClientRect();
  const x = Math.min(innerWidth - 246, Math.max(10, r.left + r.width / 2 - 118));
  let y = r.bottom + 8; if (y + 150 > innerHeight) y = Math.max(10, r.top - 160);
  cardEl.style.left = x + 'px'; cardEl.style.top = y + 'px';
  cardEl.classList.add('on');
  hintEl.style.opacity = 0;
}
function hideCard() { cardEl.classList.remove('on'); }
document.addEventListener('pointerdown', (e) => { if (!stage.contains(e.target) && !cardEl.contains(e.target)) hideCard(); });

// ------------------------------------------------------------------ boot
addEventListener('resize', () => { if (data) doLayout(); });
async function boot() {
  document.getElementById('wall').style.backgroundImage = `url(${woodTexture()})`;
  grainUrl = grainTexture();
  const [d, pl] = await Promise.all([fetch('data/scenes.json').then((r) => r.json()), fetch('/data/places.geojson').then((r) => r.json())]);
  data = d; data.moons = moonPhases();
  for (const f of pl.features) places.set(f.properties.name, { alt: f.properties.altitude ?? data.alt?.[f.properties.name], desc: f.properties.description });
  if (location.search.includes('grid')) {
    await document.fonts.ready;
    const only = (location.search.match(/only=([\d,]+)/) || [])[1];
    const ms = only ? only.split(',').map(Number) : [...Array(12).keys()];
    document.body.style.overflow = 'auto'; document.documentElement.style.overflow = 'auto';
    document.body.innerHTML = `<div style="display:grid;grid-template-columns:repeat(${only ? ms.length : 4},1fr);gap:8px;padding:8px;background:#6a4a30">${ms.map((m) => `<div>${buildPage(m, data, grainUrl)}</div>`).join('')}</div>`;
    document.querySelectorAll('svg').forEach((s) => { s.style.width = '100%'; s.style.height = 'auto'; });
    document.documentElement.dataset.ready = 'true';
    return;
  }
  buildTabs();
  doLayout();
  try { curl = new Curl(canvas, [PW, PH]); curl.resize(innerWidth, innerHeight, dpr); } catch (err) { console.warn('curl disabled: ' + err.message); }
  await document.fonts.load("84px 'Berkshire Swash'"); await Promise.all([document.fonts.load("20px 'IM Fell English'"), document.fonts.load("italic 20px 'IM Fell English'"), document.fonts.load("15px 'IM Fell English SC'")]);
  fontsReady = loadFontCss();
  showPage(cur); setCur(cur);
  requestAnimationFrame(() => requestAnimationFrame(() => { doLayout(); document.documentElement.dataset.ready = 'true'; }));
  prefetch();
  setTimeout(() => (hintEl.style.opacity = 0), 6000);
}
window.__almanac = { goTo, timing: () => { const t0 = performance.now(); svgCache.clear(); for (let m = 0; m < 12; m++) pageSvg(m); return (performance.now() - t0) / 12; }, tex: async (m) => { const t0 = performance.now(); texCache.clear(); await pageTexture(m); return performance.now() - t0; } };
boot();
