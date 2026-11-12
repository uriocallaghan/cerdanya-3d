// «Paper retallat» — the Cerdanya as a stack of cut-paper sheets in a shadow box.
// No canvas and no WebGL: every elevation band is an SVG sheet, lifted along Z inside a preserve-3d scene
// and moved with one CSS transform. Nothing runs while the box is at rest.
import { firRow, grove, village, herd, cloud, sun, range, hills, skyBands, rng } from './art.js';

const $ = (s) => document.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const f1 = (v) => Math.round(v * 10) / 10;
const RAD = Math.PI / 180;

const data = await (await fetch('data/valley.json')).json();
const W = data.w, H = data.h, MARGIN = data.margin, NS = data.sheets.length;

// ───────────────────────── paper stock ─────────────────────────
// low meadows in sunny yellow-greens → fresh greens → blue-green fir belt → alpine sage → lilac rock → snow
const PAPER = ['#9fd05c', '#b5d962', '#c9e06e', '#c0dc68', '#aed663', '#97cb5e', '#7fbf5c', '#69b25c', '#58a45e', '#7fb26c', '#b3cc8c', '#c1badb', '#fffdf6'];
const FIELD = ['#f0c95c', '#f8e6a2', '#d9e889', '#86c65a', '#5aa956'];
const SHADOW = '40,52,120'; // blue-violet, never grey
const zOf = (k) => 3 + k * 4.1; // height of sheet k above the card (map units)

// Sheet raster size: a fixed budget in device px, so that thirteen sheets stay affordable on a phone.
const DPR = Math.min(window.devicePixelRatio || 1, 3);
const RASTER = clamp(1.45 * DPR * Math.min(innerWidth, innerHeight), 1600, 1900);
const U = RASTER / (W * DPR); // CSS px per map unit in the scene's own layout
const U0 = 1000 / (W * DPR); // the same for the coarse stand-in sheets
// WebKit's layer sorting inside a 3D context could not be verified here, so there the upright cut-outs get a
// context of their own, painted after the sheets: nothing then depends on how the engine sorts. (?safe forces it.)
const WEBKIT = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg\//.test(navigator.userAgent);
const SAFE = WEBKIT || /[?&]safe\b/.test(location.search);

// ───────────────────────── paths ─────────────────────────
function decode(a) {
  const p = new Float32Array(a.length);
  let x = 0, y = 0;
  for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; p[i] = x / 10; p[i + 1] = y / 10; }
  return p;
}
/** A closed scissor cut: curves through the midpoints, but a sharp turn stays a sharp snip. */
function closed(p) {
  const m = p.length / 2;
  const mx = (i) => f1((p[2 * (i % m)] + p[2 * ((i + 1) % m)]) / 2), my = (i) => f1((p[2 * (i % m) + 1] + p[2 * ((i + 1) % m) + 1]) / 2);
  let d = `M${mx(m - 1)} ${my(m - 1)}`;
  for (let i = 0; i < m; i++) {
    const a = (i + m - 1) % m, b = (i + 1) % m;
    const ux = p[2 * i] - p[2 * a], uy = p[2 * i + 1] - p[2 * a + 1], vx = p[2 * b] - p[2 * i], vy = p[2 * b + 1] - p[2 * i + 1];
    const cos = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
    d += cos < 0.15 ? `L${f1(p[2 * i])} ${f1(p[2 * i + 1])}L${mx(i)} ${my(i)}` : `Q${f1(p[2 * i])} ${f1(p[2 * i + 1])} ${mx(i)} ${my(i)}`;
  }
  return d + 'Z';
}
function openPath(p) {
  const m = p.length / 2;
  let d = `M${f1(p[0])} ${f1(p[1])}`;
  for (let i = 1; i < m - 1; i++) d += `Q${f1(p[2 * i])} ${f1(p[2 * i + 1])} ${f1((p[2 * i] + p[2 * i + 2]) / 2)} ${f1((p[2 * i + 1] + p[2 * i + 3]) / 2)}`;
  return d + `L${f1(p[2 * m - 2])} ${f1(p[2 * m - 1])}`;
}
const rings = (list) => list.map((r) => closed(decode(r))).join('');

// ───────────────────────── scene content ─────────────────────────
const places = data.places.map((p, i) => ({ ...p, i, z: zOf(p.k) }));
const cumuli = [ // cumulus hanging over the relief: [x, y, z of the base, width, height, seed]
  [215, 96, 108, 190, 88, 3], [668, 52, 122, 230, 104, 8], [70, 372, 100, 128, 60, 5], [812, 448, 112, 150, 68, 12], [452, 20, 150, 120, 54, 21],
];
const cloudShadow = cumuli.map(([x, y, z, w, h]) => `<ellipse cx="${f1(x + z * 0.28)}" cy="${f1(y + z * 0.34 + 6)}" rx="${f1(w * 0.46)}" ry="${f1(h * 0.34)}"/>`).join('');

function shadowOf(id, dx, dy, k = 1) { // a soft contact shadow without a live filter: one fill and three widening strokes
  return `<g transform="translate(${dx} ${dy})" fill="none" stroke-linejoin="round">` +
    `<use href="#${id}" fill="rgba(${SHADOW},${0.18 * k})" stroke="rgba(${SHADOW},${0.09 * k})" stroke-width="1.6"/>` +
    `<use href="#${id}" stroke="rgba(${SHADOW},${0.065 * k})" stroke-width="4.2"/>` +
    `<use href="#${id}" stroke="rgba(${SHADOW},${0.04 * k})" stroke-width="7.6"/></g>`;
}

function buildDefs() {
  const quads = (list) => list.map((q) => `M${q[0] / 10} ${q[1] / 10}L${q[2] / 10} ${q[3] / 10}L${q[4] / 10} ${q[5] / 10}L${q[6] / 10} ${q[7] / 10}Z`).join('');
  const river = (w) => data.rivers.filter((r) => r.w === w).map((r) => openPath(decode(r.p))).join('');
  let s = `<pattern id="grain" width="96" height="96" patternUnits="userSpaceOnUse"><image href="data/grain.png" width="96" height="96"/></pattern>`;
  s += `<path id="mat" fill-rule="evenodd" clip-rule="evenodd" d="${rings(data.mat)}"/>`;
  data.sheets.forEach((rs, k) => { s += `<path id="s${k}" fill-rule="evenodd" clip-rule="evenodd" d="${rings(rs)}"/><clipPath id="c${k}"><use href="#s${k}"/></clipPath>`; });
  s += `<clipPath id="cm"><use href="#mat"/></clipPath>`;
  // the quilt of fields: five papers, glued down (a sliver of shadow under the lot)
  s += `<g id="fields"><path d="${data.fields.map(quads).join('')}" fill="rgba(${SHADOW},.3)" transform="translate(.45 .6)"/>${data.fields.map((list, i) => `<path d="${quads(list)}" fill="${FIELD[i]}"/>`).join('')}</g>`;
  // fir woods: two greens, the darker heart on top
  const fo = rings(data.forest), fc = rings(data.forestCore);
  s += `<g id="woods" fill-rule="evenodd"><path d="${fo}" fill="rgba(${SHADOW},.3)" transform="translate(.7 .9)"/><path d="${fo}" fill="#378762"/><path d="${fc}" fill="rgba(20,50,70,.28)" transform="translate(.5 .7)"/><path d="${fc}" fill="#1f5c4d"/></g>`;
  // water: azure ribbons and two lakes
  s += `<g id="water" fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="rgba(${SHADOW},.28)" transform="translate(.4 .55)">` +
    [1.5, 2.3, 3.4].map((w, i) => `<path d="${river(i)}" stroke-width="${w}"/>`).join('') + `</g><g stroke="#4b9ee8">` +
    [1.5, 2.3, 3.4].map((w, i) => `<path d="${river(i)}" stroke-width="${w}"/>`).join('') +
    `</g><path d="${rings(data.lakes)}" fill="#3f8fe0" stroke="#8cc4f4" stroke-width=".8" fill-rule="evenodd"/></g>`;
  s += `<g id="cloudsh" fill="rgba(70,84,170,.14)">${cloudShadow}</g>`;
  const el = document.createElement('div');
  el.innerHTML = `<svg id="defs" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><defs>${s}</defs></svg>`;
  document.body.prepend(el.firstChild);
}

const stands = []; // { x, y, z, w, h, svg, q } — upright cut-outs
const flat = Array.from({ length: NS }, () => ''); // extra flat appliqués per sheet (hamlets, contact shadows)
const foot = (k, x, y, rx, ry = 1.5) => { flat[k] += `<ellipse cx="${f1(x + rx * 0.22)}" cy="${f1(y + 0.9)}" rx="${f1(rx)}" ry="${ry}" fill="rgba(${SHADOW},.26)"/>`; };

function populate() {
  for (const [x, y, k, v] of data.trees) { const a = firRow(v + Math.floor(x)); stands.push({ x, y, z: zOf(k), ...a, q: 2 }); foot(k, x, y, a.w * 0.5); }
  for (const [x, y, k, v] of data.groves) { const a = grove(v); stands.push({ x, y, z: zOf(k), ...a, q: 2 }); foot(k, x, y, a.w * 0.5); }
  const petal = ['#fffdf2', '#ffe067', '#f7a9c4'];
  for (const [x, y, k, c] of data.flowers) flat[k] += `<circle cx="${x}" cy="${y}" r="${c ? 0.62 : 0.72}" fill="${petal[c]}"/>`;
  for (const [x, y, k, kind] of data.animals) { const a = herd(kind, Math.floor(x + y)); stands.push({ x, y, z: zOf(k), ...a, q: 2 }); foot(k, x, y, a.w * 0.45, 1); }
  for (const p of places) { // a cluster of houses for the villages, a single one for the hamlets
    const a = village(p.p, p.i + 1);
    p.top = a.h;
    stands.push({ x: p.x, y: p.y, z: p.z, ...a, q: 2 });
    foot(p.k, p.x, p.y, a.w * 0.5, p.p >= 2 ? 1.8 : 1.3);
  }
  cumuli.forEach(([x, y, z, w, h, seed]) => {
    const c = cloud(seed, w, h);
    stands.push({ x, y, z, ...c.back, q: 2 });
    stands.push({ x, y: y + 7, z, ...c.front, q: 2 });
  });
}

function sheetHTML(k) {
  const below = k === 0;
  let inner = '';
  if (k <= 6) inner += '<use href="#fields"/>';
  if (k >= 1 && k <= 10) inner += '<use href="#woods"/>';
  if (k <= 10) inner += '<use href="#water"/>';
  inner += flat[k] + '<use href="#cloudsh"/>';
  if (k < NS - 1) inner += shadowOf(`s${k + 1}`, 2.1, 2.7);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">` +
    `<use href="#s${k}" fill="${PAPER[k]}"/><g clip-path="url(#c${k})">${inner}</g>` +
    `<use href="#s${k}" fill="url(#grain)"/><use href="#s${k}" fill="none" stroke="rgba(255,255,255,${below ? 0.6 : 0.42})" stroke-width=".5"/></svg>`;
}

function build() {
  buildDefs();
  populate();
  // the table (a floor of its own, painted first: everything stands on it), the cream card under the relief,
  // and the coarse stand-in sheets
  const mw = W + 2 * MARGIN, mh = H + 2 * MARGIN, EDGE = -96; // EDGE: where the far scenery begins
  floorEl.innerHTML = `<div class="table" style="left:${f1(-5 * W * U)}px;top:${f1((EDGE - 180) * U)}px;width:${f1(11 * W * U)}px;height:${f1((6 * H - EDGE + 180) * U)}px"></div>`;
  let ground =
    `<div class="sheet" style="width:${f1(mw * U * 0.75)}px;height:${f1(mh * U * 0.75)}px;transform:translate3d(${f1(-MARGIN * U)}px,${f1(-MARGIN * U)}px,0) scale(${+(1 / 0.75).toFixed(5)})">` +
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-MARGIN} ${-MARGIN} ${mw} ${mh}">${shadowOf('mat', 1.6, 2.2, 0.8)}<use href="#mat" fill="#fffaf0"/>` +
    `<g clip-path="url(#cm)"><use href="#cloudsh"/>${shadowOf('s0', 2.6, 3.4, 1.15)}</g><use href="#mat" fill="url(#grain)"/>` +
    `<use href="#mat" fill="none" stroke="rgba(255,255,255,.8)" stroke-width=".6"/>` +
    `<g font-family="'Iowan Old Style','Palatino Linotype',Palatino,'Book Antiqua',Georgia,serif" font-style="italic" font-weight="700" font-size="40" text-anchor="end" transform="rotate(-6 ${W} ${H})"><text x="${W + 14}" y="${H - 4}" fill="rgba(${SHADOW},.3)" transform="translate(1 1.4)">la Cerdanya</text><text x="${W + 14}" y="${H - 4}" fill="#c8553d">la Cerdanya</text></g></svg></div>`;
  let detail = '';
  for (let k = 0; k < NS; k++) {
    const svg = sheetHTML(k);
    ground += `<div class="sheet lo" style="width:${f1(W * U0)}px;height:${f1(H * U0)}px;transform:translateZ(${f1(zOf(k) * U)}px) scale(${+(U / U0).toFixed(5)})">${svg}</div>`;
    detail += `<div class="sheet lv" style="width:${f1(W * U)}px;height:${f1(H * U)}px;transform:translateZ(${f1(zOf(k) * U)}px)">${svg}</div>`;
  }
  const standHTML = (s) => { // wide pieces are cut into strips, so that no layer grows past ~1900 CSS px
    const parts = Math.max(1, Math.ceil((s.w * U * s.q) / 1900)), pw = s.w / parts, h = s.h * U * s.q;
    let out = '';
    for (let i = 0; i < parts; i++) {
      const x0 = i * pw, lap = parts > 1 ? 3 : 0, w = (pw + lap) * U * s.q;
      const svg = parts > 1 ? s.svg.replace(/viewBox="[^"]+"/, `viewBox="${f1(x0)} 0 ${f1(pw + lap)} ${f1(s.h)}"`) : s.svg;
      const mid = s.x - s.w / 2 + x0 + (pw + lap) / 2;
      out += `<div class="stand${s.cls ? ` ${s.cls}` : ''}" style="width:${f1(w)}px;height:${f1(h)}px;transform:translate3d(${f1(mid * U - w / 2)}px,${f1(s.y * U - h)}px,${f1(s.z * U)}px) rotateX(-90deg) scale(${+(1 / s.q).toFixed(4)})">${svg}</div>`;
    }
    return out;
  };
  const upright = stands.map(standHTML).join('');
  groundEl.innerHTML = ground;
  detailEl.innerHTML = detail + (SAFE ? '' : upright);
  thingsEl.innerHTML = SAFE ? upright : '';
  sheetEls = [...detailEl.querySelectorAll('.lv')];

  // behind the relief: soft hills, three ranges going bluer and paler, towering cumulus and the sun.
  // They stand close enough that, from the usual tilt, each one hides the foot of the next.
  const back = [];
  const mx = W / 2, qf = Math.min(1, 1.5 / DPR);
  back.push({ x: mx, y: EDGE - 138, z: 0, ...range(3, W * 6, 172, '#c6dbf3', '#f6f9fd'), q: qf });
  back.push({ x: mx + 60, y: EDGE - 98, z: 0, ...range(2, W * 5.6, 142, '#a6c5eb', '#ffffff'), q: qf });
  back.push({ x: mx - 40, y: EDGE - 62, z: 0, ...range(1, W * 5.2, 108, '#86aedd', null), q: qf });
  back.push({ x: mx + 30, y: EDGE - 30, z: 0, ...hills(2, W * 4.8, 72, '#8fc4ae'), q: qf });
  back.push({ x: mx, y: EDGE - 3, z: 0, ...hills(1, W * 4.6, 48, '#aed58e'), q: qf });
  const c1 = cloud(31, 330, 170), c2 = cloud(44, 250, 130), c3 = cloud(57, 200, 100);
  back.push({ x: 40, y: EDGE - 88, z: 84, ...c1.back, q: 1.5 }, { x: 40, y: EDGE - 78, z: 84, ...c1.front, q: 1.5 });
  back.push({ x: 850, y: EDGE - 50, z: 96, ...c2.back, q: 1.5 }, { x: 850, y: EDGE - 41, z: 96, ...c2.front, q: 1.5 });
  back.push({ x: 470, y: EDGE - 122, z: 176, ...c3.back, q: 1.5 }, { x: 470, y: EDGE - 114, z: 176, ...c3.front, q: 1.5 });
  back.push({ cls: 'sun', ...(innerHeight > innerWidth * 1.15 ? { x: 800, y: EDGE - 112, z: 150 } : { x: 760, y: EDGE - 112, z: 84 }), ...sun(120), q: 2 });
  farEl.innerHTML = back.map(standHTML).join('');
  $('#sky').innerHTML = skyBands();
}

// ───────────────────────── camera ─────────────────────────
const view = { s: 1, tilt: 54, rot: -10, fx: W / 2, fy: H / 2 };
const FZ = 14; // the box turns around a point a little above the plain
const LIM = { tiltMin: 34, tiltMax: 68, rot: 40 };
let vw = 0, vh = 0, cx = 0, cy = 0, persp = 1200, sFit = 1, sMin = 0.5, sMax = 4;
const floorEl = $('#floor'), farEl = $('#far'), groundEl = $('#ground'), detailEl = $('#detail'), thingsEl = $('#things'), stageEl = $('#stage');
const spaces = [floorEl, farEl, groundEl, detailEl, thingsEl]; // five 3D contexts, painted in this order, moved as one
let st = 0, ct = 1, sr = 0, cr = 1;

function measure() {
  vw = innerWidth; vh = innerHeight;
  const portrait = vh > vw * 1.15;
  cx = vw / 2; cy = vh * (portrait ? 0.62 : 0.6);
  persp = Math.max(vw, vh) * 1.55;
  sFit = Math.min(vw / W, vh / H);
  sMin = sFit * 0.78; sMax = sFit * (portrait ? 6 : 4.2);
  return portrait;
}
function home() {
  const portrait = measure();
  const pc = places.find((p) => p.n === 'Puigcerdà') ?? { x: W / 2, y: H / 2 };
  if (portrait) Object.assign(view, { s: (vw * 2.05) / W, tilt: 52, rot: -22, fx: pc.x - 24, fy: pc.y - 6 });
  else Object.assign(view, { s: Math.min((vw * 0.7) / W, (vh * 1.02) / H), tilt: 54, rot: -9, fx: W * 0.5, fy: H * 0.53 });
}

const P = { x: 0, y: 0, w: 1 };
function project(x, y, z) {
  const X = (x - view.fx) * view.s, Y = (y - view.fy) * view.s, Z = (z - FZ) * view.s;
  const x1 = X * cr - Y * sr, y1 = X * sr + Y * cr;
  const y2 = y1 * ct - Z * st, z2 = y1 * st + Z * ct;
  P.w = 1 - z2 / persp; P.x = cx + x1 / P.w; P.y = cy + y2 / P.w;
}
/** Screen offset (px from the pivot) → ground offset (map units), ignoring perspective. */
const G = { x: 0, y: 0 };
function toGround(dx, dy) { const a = dx / view.s, b = dy / (view.s * Math.max(0.25, ct)); G.x = a * cr + b * sr; G.y = -a * sr + b * cr; }

const gyro = { on: false, tilt: 0, rot: 0, tt: 0, tr: 0, base: null }; // optional device-tilt parallax (tap the sun)
function apply() {
  const tilt = clamp(view.tilt + gyro.tilt, 8, 76), rot = view.rot + gyro.rot;
  st = Math.sin(tilt * RAD); ct = Math.cos(tilt * RAD); sr = Math.sin(rot * RAD); cr = Math.cos(rot * RAD);
  const k = (view.s / U).toFixed(4);
  const t = `translate3d(${cx.toFixed(1)}px,${cy.toFixed(1)}px,0) perspective(${persp.toFixed(0)}px) rotateX(${tilt.toFixed(2)}deg) rotateZ(${rot.toFixed(2)}deg) scale3d(${k},${k},${k}) translate3d(${(-view.fx * U).toFixed(1)}px,${(-view.fy * U).toFixed(1)}px,${(-FZ * U).toFixed(1)}px)`;
  for (let i = 0; i < spaces.length; i++) spaces[i].style.transform = t;
  layoutTags();
}

// ───────────────────────── the lens: sharper paper where you are looking ─────────────────────────
// Every sheet is rasterised at a fixed budget. When the box comes to rest zoomed in, the sheets are re-cut to
// one shared window of the map — the ground nearest the eye — at a finer scale: the memory stays put, the
// edges get crisp. Beyond the window a coarse copy of the whole stack (hidden at the overview) carries on, so
// nothing is ever missing and nothing is re-rasterised while a finger is down.
let sheetEls = [];
const BUDGET = WEBKIT ? 1 : 2; // × the area of one whole-map sheet (other engines skip empty tiles; WebKit keeps whole backing stores)
const lens = { x: 0, y: 0, w: W, h: H, q: 1 };
const V = { x0: 0, y0: 0, x1: 0, y1: 0 };
const ZTOP = zOf(NS - 1) + 2;
function nearGround(far) { // bounding box (map units) of the ground seen through the viewport, as far as `far` screen heights away
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  const reach = -far * vh;
  for (let i = 0; i < 8; i++) {
    const a = (i & 1 ? vw : 0) - cx, b = (i & 2 ? vh : 0) - cy, Z = ((i & 4 ? ZTOP : 0) - FZ) * view.s;
    const den = ct + (b * st) / persp;
    const yg = Math.max(reach, den > 0.04 ? (b * (1 - (Z * ct) / persp) + Z * st) / den : -1e6);
    const xg = a * (1 - (yg * st + Z * ct) / persp);
    const x = view.fx + (xg * cr + yg * sr) / view.s, y = view.fy + (-xg * sr + yg * cr) / view.s;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  V.x0 = Math.max(0, x0); V.y0 = Math.max(0, y0); V.x1 = Math.min(W, x1); V.y1 = Math.min(H, y1);
  return V.x1 - V.x0 > 4 && V.y1 - V.y0 > 4;
}
function setLens(x, y, w, h, q) {
  if (lens.x === x && lens.y === y && lens.w === w && lens.h === h && lens.q === q) return;
  Object.assign(lens, { x, y, w, h, q });
  groundEl.classList.toggle('windowed', q !== 1); // the coarse copy only shows (and only costs) when the sharp one is a window
  const cw = `${f1(w * U * q)}px`, ch = `${f1(h * U * q)}px`, box = `${x} ${y} ${w} ${h}`, sc = +(1 / q).toFixed(5);
  for (let k = 0; k < sheetEls.length; k++) {
    const el = sheetEls[k];
    el.style.width = cw; el.style.height = ch;
    el.style.transform = `translate3d(${f1(x * U)}px,${f1(y * U)}px,${f1(zOf(k) * U)}px) scale(${sc})`;
    el.firstChild.setAttribute('viewBox', box);
  }
}
function refine() {
  const need = (1.05 * view.s) / U;
  if (need < 1.2) { setLens(0, 0, W, H, 1); return; }
  let x = 0, y = 0, w = W, h = H, q = 1;
  for (const far of [0.95, 0.75, 0.6, 0.48]) { // keep the far ground in the window if the budget allows, else pull it in
    if (!nearGround(far)) return;
    const mx = (V.x1 - V.x0) * 0.08 + 8, my = (V.y1 - V.y0) * 0.08 + 8;
    x = Math.floor(Math.max(0, V.x0 - mx)); y = Math.floor(Math.max(0, V.y0 - my));
    w = Math.ceil(Math.min(W, V.x1 + mx)) - x; h = Math.ceil(Math.min(H, V.y1 + my)) - y;
    q = Math.min(Math.sqrt((BUDGET * W * H) / (w * h)), need, 4096 / (Math.max(w, h) * U * DPR));
    if (q >= need * 0.85) break;
  }
  if (q < 1.2) { setLens(0, 0, W, H, 1); return; }
  const inside = V.x0 >= lens.x && V.y0 >= lens.y && V.x1 <= lens.x + lens.w && V.y1 <= lens.y + lens.h;
  if (lens.q !== 1 && inside && Math.abs(q / lens.q - 1) < 0.2) return;
  setLens(x, y, w, h, +q.toFixed(3));
}

// ───────────────────────── name tags ─────────────────────────
const tagsEl = $('#tags');
const tags = [];
let openTag = null;
const STEM = 9, PAD = 3;
const boxes = new Float32Array(4 * 200);
const fmtAlt = (a) => `${a >= 1000 ? `${Math.floor(a / 1000)}.${String(a % 1000).padStart(3, '0')}` : a} m`;

function buildTags() {
  let html = '';
  for (const p of places) html += `<button class="tag p${p.p}" data-i="${p.i}" type="button" tabindex="${p.p >= 2 ? 0 : -1}" aria-label="${p.n}, ${fmtAlt(p.a)}"><b>${p.n}</b><i>${fmtAlt(p.a)}</i></button>`;
  tagsEl.innerHTML = html;
  const r = rng(11);
  [...tagsEl.children].forEach((el, i) => { const p = places[i]; tags.push({ el, p, w: el.offsetWidth, h: el.offsetHeight, on: false, lean: (r() * 5 - 2.5).toFixed(1), top: p.z + p.top + 0.6 }); });
}
function layoutTags() {
  const zoom = view.s / sFit, minP = zoom > 2.3 ? 1 : 2;
  let nb = 0;
  for (let pass = 0; pass < 2; pass++) { // the open tag claims its place first
    for (let i = 0; i < tags.length; i++) {
      const t = tags[i];
      if ((t === openTag) !== (pass === 0)) continue;
      let show = t.p.p >= minP || t === openTag;
      let x0 = 0, y0 = 0;
      if (show) {
        project(t.p.x, t.p.y, t.top);
        x0 = P.x - t.w / 2; y0 = P.y - t.h - STEM;
        show = P.w > 0.2 && x0 > -t.w * 0.2 && x0 < vw - t.w * 0.8 && y0 > 40 && P.y < vh + 4;
      }
      if (show && t !== openTag) for (let j = 0; j < nb; j++) { const b = j * 4; if (x0 - PAD < boxes[b + 2] && x0 + t.w + PAD > boxes[b] && y0 - PAD < boxes[b + 3] && y0 + t.h + STEM > boxes[b + 1]) { show = false; break; } }
      if (show && nb < 200) {
        const b = nb++ * 4; boxes[b] = x0; boxes[b + 1] = y0; boxes[b + 2] = x0 + t.w; boxes[b + 3] = y0 + t.h + STEM * 0.5;
        t.el.style.transform = `translate3d(${x0.toFixed(1)}px,${y0.toFixed(1)}px,0) rotate(${t.lean}deg)`;
      }
      if (show !== t.on) { t.on = show; t.el.classList.toggle('on', show); }
    }
  }
}
function toggleTag(t) {
  if (openTag && openTag !== t) { openTag.el.classList.remove('open'); openTag.w = openTag.el.offsetWidth; openTag.h = openTag.el.offsetHeight; }
  const was = openTag === t;
  openTag = was ? null : t;
  t.el.classList.toggle('open', !was);
  t.w = t.el.offsetWidth; t.h = t.el.offsetHeight;
  kick();
}

// ───────────────────────── motion: one rAF loop that only lives while something moves ─────────────────────────
const vel = { rot: 0, tilt: 0, x: 0, y: 0 };
let raf = 0, last = 0, pointersDown = 0, tween = null;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

function limits() { // zoom and pan are hard-clamped; tilt and turn are springy (see frame)
  view.s = clamp(view.s, sMin, sMax);
  view.fx = clamp(view.fx, -20, W + 20); view.fy = clamp(view.fy, -20, H + 20);
}
function frame(now) {
  raf = 0;
  const dt = Math.min(48, now - last || 16); last = now;
  let alive = false;
  if (tween) {
    const t = clamp((now - tween.t0) / tween.ms, 0, 1), e = 1 - (1 - t) ** 3;
    for (const k in tween.to) view[k] = tween.from[k] + (tween.to[k] - tween.from[k]) * e;
    if (t < 1) alive = true; else tween = null;
  } else if (!pointersDown) {
    const decay = Math.exp(-dt / 280);
    if (Math.abs(vel.rot) + Math.abs(vel.tilt) > 0.002 || Math.hypot(vel.x, vel.y) > 0.002) {
      view.rot += vel.rot * dt; view.tilt += vel.tilt * dt; view.fx += vel.x * dt; view.fy += vel.y * dt;
      vel.rot *= decay; vel.tilt *= decay; vel.x *= decay; vel.y *= decay;
      alive = true;
    }
    // ease back inside the limits (rubber band)
    const pull = 1 - Math.exp(-dt / 110);
    const tT = clamp(view.tilt, LIM.tiltMin, LIM.tiltMax), tR = clamp(view.rot, -LIM.rot, LIM.rot);
    if (Math.abs(tT - view.tilt) > 0.02 || Math.abs(tR - view.rot) > 0.02) { view.tilt += (tT - view.tilt) * pull; view.rot += (tR - view.rot) * pull; vel.rot *= 0.6; vel.tilt *= 0.6; alive = true; }
    else { view.tilt = tT; view.rot = tR; }
  }
  if (gyro.tilt !== gyro.tt || gyro.rot !== gyro.tr) {
    const e = 1 - Math.exp(-dt / 90);
    gyro.tilt += (gyro.tt - gyro.tilt) * e; gyro.rot += (gyro.tr - gyro.rot) * e;
    if (Math.abs(gyro.tt - gyro.tilt) + Math.abs(gyro.tr - gyro.rot) > 0.01) alive = true; else { gyro.tilt = gyro.tt; gyro.rot = gyro.tr; }
  }
  limits();
  apply();
  if (alive && !document.hidden) raf = requestAnimationFrame(frame);
  else if (!pointersDown) idle = setTimeout(refine, 160);
}
let idle = 0;
function kick() { clearTimeout(idle); if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } }
document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else kick(); });

// ───────────────────────── gestures (pointer events only) ─────────────────────────
const pts = new Map();
let gesture = null; // { mode: 'orbit' | 'pan' | 'pinch', … }
let tap = null;
const band = (v, a, b) => (v < a ? a - (a - v) * 0.35 : v > b ? b + (v - b) * 0.35 : v); // resistance past a limit

function zoomAt(px, py, factor) {
  const s0 = view.s; toGround(px - cx, py - cy);
  view.s = clamp(view.s * factor, sMin, sMax);
  const k = 1 - s0 / view.s;
  view.fx += G.x * k; view.fy += G.y * k;
}
function startGesture(e) {
  vel.rot = vel.tilt = vel.x = vel.y = 0; tween = null;
  if (pts.size === 1) {
    const p = pts.values().next().value;
    gesture = { mode: e && (e.button === 2 || e.button === 1 || e.shiftKey) ? 'pan' : 'orbit', x: p.x, y: p.y, rot: view.rot, tilt: view.tilt, rawRot: view.rot, rawTilt: view.tilt, t: performance.now() };
  } else if (pts.size >= 2) {
    const [a, b] = [...pts.values()];
    gesture = { mode: 'pinch', a, b, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1, ang: Math.atan2(b.y - a.y, b.x - a.x), rawRot: view.rot, t: performance.now() };
  } else gesture = null;
}
function onDown(e) {
  if (e.pointerType === 'mouse' && e.button > 2) return;
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  pointersDown = pts.size;
  tap = pts.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now(), el: e.target.closest?.('.tag, .sun') } : null;
  startGesture(e);
  stageEl.classList.add('grabbing');
  if (e.pointerType === 'mouse') e.preventDefault();
}
function onMove(e) {
  const p = pts.get(e.pointerId);
  if (!p || !gesture) return;
  p.x = e.clientX; p.y = e.clientY;
  const now = performance.now(), dt = Math.max(1, now - gesture.t); gesture.t = now;
  if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 8) tap = null;
  if (gesture.mode === 'orbit') {
    const dx = p.x - gesture.x, dy = p.y - gesture.y; gesture.x = p.x; gesture.y = p.y;
    const k = 0.22 * (390 / Math.min(vw, 900)) ** 0.5;
    gesture.rawRot += dx * k; gesture.rawTilt -= dy * k;
    const r0 = view.rot, t0 = view.tilt;
    view.rot = band(gesture.rawRot, -LIM.rot, LIM.rot); view.tilt = band(gesture.rawTilt, LIM.tiltMin, LIM.tiltMax);
    vel.rot = vel.rot * 0.5 + ((view.rot - r0) / dt) * 0.5; vel.tilt = vel.tilt * 0.5 + ((view.tilt - t0) / dt) * 0.5;
  } else if (gesture.mode === 'pan') {
    toGround(p.x - gesture.x, p.y - gesture.y); gesture.x = p.x; gesture.y = p.y;
    view.fx -= G.x; view.fy -= G.y;
    vel.x = vel.x * 0.5 + (-G.x / dt) * 0.5; vel.y = vel.y * 0.5 + (-G.y / dt) * 0.5;
  } else if (pts.size >= 2) {
    const a = gesture.a, b = gesture.b;
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, d = Math.hypot(a.x - b.x, a.y - b.y) || 1, ang = Math.atan2(b.y - a.y, b.x - a.x);
    toGround(mx - gesture.mx, my - gesture.my);
    view.fx -= G.x; view.fy -= G.y;
    vel.x = vel.x * 0.5 + (-G.x / dt) * 0.5; vel.y = vel.y * 0.5 + (-G.y / dt) * 0.5;
    zoomAt(mx, my, d / gesture.d);
    let da = (ang - gesture.ang) / RAD; if (da > 180) da -= 360; if (da < -180) da += 360;
    gesture.rawRot += da; view.rot = band(gesture.rawRot, -LIM.rot, LIM.rot);
    gesture.mx = mx; gesture.my = my; gesture.d = d; gesture.ang = ang;
  }
  kick();
}
function onUp(e) {
  if (!pts.has(e.pointerId)) return;
  pts.delete(e.pointerId);
  pointersDown = pts.size;
  if (tap && e.type === 'pointerup' && performance.now() - tap.t < 450) {
    vel.rot = vel.tilt = vel.x = vel.y = 0;
    const t = tap.el && tags.find((q) => q.el === tap.el);
    if (t) toggleTag(t); else if (tap.el) toggleGyro(tap.el); else if (openTag) toggleTag(openTag);
  } else if (gesture && performance.now() - gesture.t > 90) vel.rot = vel.tilt = vel.x = vel.y = 0; // the finger rested before lifting
  tap = null;
  if (reduce) vel.rot = vel.tilt = vel.x = vel.y = 0;
  if (pts.size) startGesture(); else { gesture = null; stageEl.classList.remove('grabbing'); }
  kick();
}
/** Tapping the paper sun lets the box follow the tilt of the device (asks for the sensor only then). */
async function toggleGyro(sunEl) {
  sunEl.firstChild.animate?.([{ transform: 'rotate(0)' }, { transform: 'rotate(45deg)' }], { duration: 700, easing: 'cubic-bezier(.2,.8,.2,1)' });
  if (gyro.on) { gyro.on = false; gyro.tt = gyro.tr = 0; window.removeEventListener('deviceorientation', onDeviceTilt); kick(); return; }
  const D = window.DeviceOrientationEvent;
  if (!D) return;
  if (typeof D.requestPermission === 'function') { try { if ((await D.requestPermission()) !== 'granted') return; } catch { return; } }
  gyro.on = true; gyro.base = null;
  window.addEventListener('deviceorientation', onDeviceTilt, { passive: true });
}
function onDeviceTilt(e) {
  if (e.beta == null || e.gamma == null) return;
  if (!gyro.base) gyro.base = [e.beta, e.gamma];
  const tt = clamp((e.beta - gyro.base[0]) * 0.35, -9, 9), tr = clamp((e.gamma - gyro.base[1]) * 0.4, -10, 10);
  if (Math.abs(tt - gyro.tt) + Math.abs(tr - gyro.tr) < 0.12) return; // ignore sensor noise: nothing runs while the phone is still
  gyro.tt = tt; gyro.tr = tr;
  kick();
}
function wire() {
  const root = document.documentElement;
  stageEl.addEventListener('pointerdown', onDown);
  tagsEl.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  stageEl.addEventListener('wheel', (e) => {
    e.preventDefault();
    tween = null;
    const unit = e.deltaMode === 1 ? 32 : 1;
    if (e.ctrlKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX)) zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.012 : 0.0016)));
    kick();
  }, { passive: false });
  tagsEl.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0016)); kick(); }, { passive: false });
  for (const n of ['contextmenu', 'gesturestart', 'gesturechange', 'dragstart']) root.addEventListener(n, (e) => e.preventDefault());
  tagsEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { const t = tags.find((q) => q.el === e.target); if (t) { e.preventDefault(); toggleTag(t); } } });
  window.addEventListener('keydown', (e) => {
    const step = 40 / view.s;
    const keys = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (keys[e.key]) { toGround(keys[e.key][0] * view.s, keys[e.key][1] * view.s); view.fx += G.x; view.fy += G.y; }
    else if (e.key === '+' || e.key === '=') zoomAt(cx, cy, 1.25);
    else if (e.key === '-') zoomAt(cx, cy, 0.8);
    else return;
    kick();
  });
  let rz = 0;
  window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { const k = view.s / sFit; measure(); view.s = sFit * k; kick(); }, 80); });
}

// ───────────────────────── go ─────────────────────────
build();
buildTags();
home();
wire();
if (reduce) apply();
else { // open a little flatter and further away and let the box tip up, so the depth shows at first glance
  const to = { tilt: view.tilt, rot: view.rot, s: view.s };
  view.tilt -= 20; view.rot += 9; view.s = Math.min(view.s, U) * 0.9; // (first raster at ≤ 1:1 keeps the sheet textures at their budget)
  apply();
  tween = { from: { tilt: view.tilt, rot: view.rot, s: view.s }, to, t0: performance.now() + 250, ms: 1500 };
}
requestAnimationFrame(() => requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; kick(); }));
