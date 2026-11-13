// Floració — a living botanical plate of the Cerdanya. Canvas 2D, no libraries.
import { SPECIES, SP, buildPlant, drawPlant, flowerPoints, chooseSpecies, rng } from './flora.js';
import { PAPER, SERIF, makeGrain, makeVillages, drawVillage, drawRivers, placeLabels, drawFrame } from './map.js';

const DPR = Math.min(2, window.devicePixelRatio || 1);
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
const cv = document.getElementById('map'), ctx = cv.getContext('2d');
const mk = () => { const c = document.createElement('canvas'); return [c, c.getContext('2d')]; };
const [bgC, bg] = mk(), [plC, pl] = mk();
let W = 0, H = 0, frame = null;
const cam = { x: 500, y: 380, s: 0.85 };
let S0 = 0.85, sMin = 0.3, sMax = 16;
let WORLD, BASE, LAND, CW, CH, villages, grain;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - (1 - t) ** 3);
const now = () => performance.now();

// ---------- layout ----------
function safe() {
  const p = getComputedStyle(document.getElementById('safe'));
  return { t: parseFloat(p.paddingTop) || 0, r: parseFloat(p.paddingRight) || 0, b: parseFloat(p.paddingBottom) || 0, l: parseFloat(p.paddingLeft) || 0 };
}
function resize() {
  W = innerWidth; H = innerHeight;
  for (const c of [cv, bgC, plC]) { c.width = Math.round(W * DPR); c.height = Math.round(H * DPR); }
  cv.style.width = W + 'px'; cv.style.height = H + 'px';
  const sa = safe(), m = 10;
  frame = { x0: m + sa.l, y0: m + sa.t, x1: W - m - sa.r, y1: H - m - sa.b };
  dirtyBg = dirtyPl = true;
}

// ---------- data ----------
async function load() {
  const [w, base, land] = await Promise.all([
    fetch('data/world.json').then((r) => r.json()),
    fetch('data/base.webp').then((r) => r.blob()).then((b) => createImageBitmap(b)),
    fetch('data/land.webp').then((r) => r.blob()).then((b) => createImageBitmap(b)),
  ]);
  WORLD = w; BASE = base; CW = w.w; CH = w.h;
  const c = document.createElement('canvas'); c.width = CW; c.height = CH;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(land, 0, 0);
  LAND = g.getImageData(0, 0, CW, CH).data;
  villages = makeVillages(w.places);
  grain = makeGrain();
}
function sample(wx, wy) {
  const x = Math.round(wx), y = Math.round(wy);
  if (x < 0 || y < 0 || x >= CW || y >= CH) return null;
  const i = (y * CW + x) * 4, cls = Math.round(LAND[i] / 20);
  if (!cls) return null;
  return { cls, elev: LAND[i + 1] * 8 + 900, rd: LAND[i + 2] / 4 };
}
const toScreen = (wx, wy) => [(wx - cam.x) * cam.s + W / 2, (wy - cam.y) * cam.s + H / 2];
const toWorld = (sx, sy) => [(sx - W / 2) / cam.s + cam.x, (sy - H / 2) / cam.s + cam.y];

// ---------- plants ----------
// a plant: { P (skeleton), sp, wx, wy, size (world height), born, dur, user, spr, fl, appear }
const plants = [];   // finished, sorted by wy
const growing = [];  // animating
let seedCounter = 1;
const PAGE = 2048, MAXPAGES = 4;
let pages = [], cur = null;
const [bakeC, bake] = mk(); const BK = 2;
function newPage() {
  let pg;
  if (pages.length >= MAXPAGES) {
    // bake the oldest page's plants into the world layer and recycle it
    pg = pages.shift();
    bake.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = plants.length - 1; i >= 0; i--) {
      const p = plants[i];
      if (p.spr && p.spr.pg === pg) { drawSprite(bake, p, p.wx * BK, p.wy * BK, p.size * BK, 0, 1); p.baked = true; p.spr = null; }
    }
    pg.g.setTransform(1, 0, 0, 1, 0, 0); pg.g.clearRect(0, 0, PAGE, PAGE);
  } else { const [c, g] = mk(); c.width = c.height = PAGE; pg = { c, g }; }
  pg.x = 0; pg.y = 0; pg.row = 0; pages.push(pg); cur = pg; return pg;
}
function makeSprite(p) {
  const [x0, y0, x1, y1] = p.P.bbox;
  const ppu = clamp(p.size * S0 * DPR * 1.5, 28, 140);
  const sw = Math.ceil((x1 - x0) * ppu) + 2, sh = Math.ceil((y1 - y0) * ppu) + 2;
  if (!cur) newPage();
  if (cur.x + sw > PAGE) { cur.x = 0; cur.y += cur.row + 1; cur.row = 0; }
  if (cur.y + sh > PAGE) { newPage(); }
  const pg = cur, sx = pg.x, sy = pg.y;
  pg.x += sw + 1; pg.row = Math.max(pg.row, sh);
  pg.g.setTransform(ppu, 0, 0, ppu, sx + 1 - x0 * ppu, sy + 1 - y0 * ppu);
  drawPlant(pg.g, p.P, 1, ppu);
  pg.g.setTransform(1, 0, 0, 1, 0, 0);
  p.spr = { pg, sx, sy, sw, sh, ppu };
}
// draw sprite with its base at device (bx,by), u = device px per unit height
function drawSprite(g, p, bx, by, u, shear, grow, s = p.spr) {
  const [x0, y0] = p.P.bbox, k = (u / s.ppu) * grow;
  g.setTransform(1, 0, shear, 1, bx, by);
  g.drawImage(s.pg.c, s.sx, s.sy, s.sw, s.sh, x0 * u * grow - k, y0 * u * grow - k, s.sw * k, s.sh * k);
}
// high-resolution sprite tier for zoomed-in views: rasterised progressively, LRU-capped
const hiSet = new Set(); let hiPx = 0, hiFrame = 0;
const HI_BUDGET = 22e6;
function makeHi(p, u) {
  const [x0, y0, x1, y1] = p.P.bbox, ppu = Math.min(520, u * 1.15);
  const sw = Math.ceil((x1 - x0) * ppu) + 2, sh = Math.ceil((y1 - y0) * ppu) + 2;
  const c = p.hi && p.hi.pg.c.width >= sw && p.hi.pg.c.height >= sh ? p.hi.pg.c : document.createElement('canvas');
  if (c.width < sw || c.height < sh) { c.width = sw; c.height = sh; }
  const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
  g.setTransform(ppu, 0, 0, ppu, 1 - x0 * ppu, 1 - y0 * ppu); drawPlant(g, p.P, 1, ppu);
  if (p.hi) hiPx -= p.hi.px;
  p.hi = { pg: { c }, sx: 0, sy: 0, sw, sh, ppu, px: c.width * c.height, used: hiFrame };
  hiPx += p.hi.px; hiSet.add(p);
  if (hiPx > HI_BUDGET) {
    const old = [...hiSet].filter((q) => q.hi.used < hiFrame).sort((a, b) => a.hi.used - b.hi.used);
    for (const q of old) { if (hiPx <= HI_BUDGET * 0.8) break; hiPx -= q.hi.px; q.hi = null; hiSet.delete(q); }
  }
}
function dropHi(p) { if (p.hi) { hiPx -= p.hi.px; p.hi = null; hiSet.delete(p); } }
function insertPlant(p) {
  let lo = 0, hi = plants.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (plants[m].wy < p.wy) lo = m + 1; else hi = m; }
  plants.splice(lo, 0, p);
}
function sizeFactor() { return clamp(Math.pow(S0 / cam.s, 0.85), 0.07, 1.25); }
function createPlant(sp, wx, wy, size, opts = {}) {
  const seed = (seedCounter++ * 2654435761) >>> 0;
  const P = buildPlant(sp, seed);
  const p = { P, sp, wx, wy, size, born: now() + (opts.delay || 0), dur: sp.dur * (0.85 + Math.random() * 0.3), user: !!opts.user, appear: opts.appear };
  p.fl = flowerPoints(P);
  return p;
}
function finishPlant(p) {
  makeSprite(p); insertPlant(p); dirtyPl = true;
  if (p.user) { collect(p.sp); maybeLabel(p); }
}

// ---------- garland: the valley already in bloom ----------
function garland() {
  const r = rng(20261113), list = [];
  const add = (wx, wy, avoidTrees, sizeK = 1) => {
    const s = sample(wx, wy); if (!s) return;
    let sp = chooseSpecies(s.cls, s.elev, s.rd, r);
    if (sp && sp.tree && avoidTrees && r() < 0.8) sp = chooseSpecies(s.cls === 4 ? 3 : s.cls, s.elev, 9, r);
    if (!sp) return;
    list.push(createPlant(sp, wx, wy, sp.h * (0.8 + r() * 0.35) * sizeK));
  };
  for (const v of villages) {
    if (v.p < 2 && r() < 0.5) continue;
    const n = v.p >= 4 ? 18 : v.p === 3 ? 11 : v.p === 2 ? 6 : 3, R = v.p >= 4 ? 24 : v.p === 3 ? 18 : 13;
    for (let k = 0; k < n; k++) {
      const a = r() * Math.PI * 2, d = 4.5 + Math.sqrt(r()) * R;
      const x = v.x + Math.cos(a) * d, y = v.y + Math.sin(a) * d * 0.8;
      const before = list.length; add(x, y, true, 1.15);
      // drifts: wild flowers grow in colonies of one species
      const p0 = list[before];
      if (p0 && !p0.sp.tree && r() < 0.6) for (let j = 0, m = 1 + ((r() * 3) | 0); j < m; j++) {
        const xx = x + (r() - 0.5) * 7, yy = y + (r() - 0.5) * 4.5, s2 = sample(xx, yy);
        if (s2 && s2.cls !== 1) list.push(createPlant(p0.sp, xx, yy, p0.sp.h * (0.8 + r() * 0.4) * 1.1));
      }
    }
  }
  for (const rv of WORLD.rivers) {
    let acc = 0, side = 1;
    for (let i = 1; i < rv.length; i++) {
      const [x, y, a] = rv[i], [px, py] = rv[i - 1];
      if (a < 130) continue;
      acc += Math.hypot(x - px, y - py);
      if (acc < 9) continue; acc = 0; side = -side;
      const s = sample(x, y); if (!s || s.elev > 1500) continue;
      const nx = -(y - py), ny = x - px, l = Math.hypot(nx, ny) || 1, off = side * (1.8 + r() * 2.6);
      const wx = x + (nx / l) * off, wy = y + (ny / l) * off;
      const u = r(), sp = u < 0.34 ? SP.pollancre : u < 0.42 ? SP.freixe : u < 0.64 ? SP.lliri : u < 0.84 ? SP.margarida : SP.narcis;
      list.push(createPlant(sp, wx, wy, sp.h * (0.8 + r() * 0.3)));
    }
  }
  // a sprinkling across the mountains so every altitude shows its flora
  for (let k = 0; k < 90; k++) add(r() * CW, r() * CH, false, 0.9);
  // alpine colonies: gentians, alpenrose, edelweiss... on the high ground
  for (let k = 0, made = 0; k < 900 && made < 55; k++) {
    const x = r() * CW, y = r() * CH, s = sample(x, y);
    if (!s || s.elev < 1850 || s.cls === 1 || s.cls === 4) continue;
    const sp = chooseSpecies(s.cls, s.elev, s.rd, r); if (!sp || sp.tree) continue;
    made++;
    for (let j = 0, m = 2 + ((r() * 4) | 0); j < m; j++) { const xx = x + (r() - 0.5) * 13, yy = y + (r() - 0.5) * 8; if (sample(xx, yy)) list.push(createPlant(sp, xx, yy, sp.h * (0.75 + r() * 0.35))); }
  }
  // the intro: a bloom wave rolling out from Puigcerdà
  const pc = villages.find((v) => v.p === 4) || { x: CW / 2, y: CH / 2 };
  const t = now();
  for (const p of list) { p.appear = REDUCE ? 0 : t + 250 + Math.hypot(p.wx - pc.x, p.wy - pc.y) * 3.4 + Math.random() * 300; makeSprite(p); insertPlant(p); }
  introEnd = REDUCE ? 0 : t + 250 + 520 * 3.4 + 300 + 800;
}
let introEnd = 0;

// ---------- planting ----------
function plantAt(sx, sy, user = true) {
  const [wx, wy] = toWorld(sx, sy);
  const s = sample(wx, wy);
  if (!s) { ripple(sx, sy, true); return null; }
  const sp = chooseSpecies(s.cls, s.elev, s.rd, Math.random);
  if (!sp) return null;
  const p = createPlant(sp, wx, wy, sp.h * sizeFactor() * (0.85 + Math.random() * 0.3), { user, delay: 160 });
  growing.push(p);
  ripple(sx, sy, false);
  return p;
}
const ripples = [];
function ripple(sx, sy, bad) { ripples.push({ wx: toWorld(sx, sy)[0], wy: toWorld(sx, sy)[1], t: now(), bad }); }

// ---------- labels on freshly grown plants ----------
const plantLabels = [];
function maybeLabel(p) {
  const [sx, sy] = toScreen(p.wx, p.wy);
  for (const l of plantLabels) { const [lx, ly] = toScreen(l.p.wx, l.p.wy); if (Math.hypot(lx - sx, ly - sy) < 110) return; }
  if (plantLabels.length > 3) plantLabels.shift();
  plantLabels.push({ p, t: now() });
}

// ---------- herbarium ----------
const found = new Map();
const herbBtn = document.getElementById('herb-btn'), herbCount = document.getElementById('herb-count');
const herbPanel = document.getElementById('herbari'), herbGrid = document.getElementById('herb-grid');
const thumbs = new Map();
function buildHerbarium() {
  herbGrid.textContent = '';
  for (const sp of SPECIES) {
    const card = document.createElement('div'); card.className = 'spec'; card.dataset.id = sp.id;
    const c = document.createElement('canvas'), px = 84 * DPR; c.width = c.height = px; c.style.width = c.style.height = '84px';
    const g = c.getContext('2d'), P = buildPlant(sp, 7 + sp.idx * 31);
    const [x0, y0, x1, y1] = P.bbox, u = Math.min((px - 10) / (x1 - x0), (px - 10) / (y1 - y0));
    g.setTransform(u, 0, 0, u, px / 2 - ((x0 + x1) / 2) * u, px - 5 - y1 * u);
    drawPlant(g, P, 1, u);
    card.append(c);
    const t = document.createElement('div'); t.className = 'nm';
    t.innerHTML = `<b>${sp.ca}</b><i>${sp.la}</i><small>${sp.zone}</small><em></em>`;
    card.append(t);
    herbGrid.append(card); thumbs.set(sp.id, card);
  }
  refreshHerb();
}
function refreshHerb() {
  herbCount.textContent = `${found.size}/${SPECIES.length}`;
  for (const sp of SPECIES) {
    const card = thumbs.get(sp.id), n = found.get(sp.id) || 0;
    card.classList.toggle('got', n > 0);
    card.querySelector('em').textContent = n ? `× ${n}` : 'encara no';
  }
}
function collect(sp) {
  const first = !found.has(sp.id);
  found.set(sp.id, (found.get(sp.id) || 0) + 1);
  refreshHerb();
  if (first) { toast(`Nova espècie a l'herbari: <i>${sp.ca}</i>`); herbBtn.classList.remove('pulse'); void herbBtn.offsetWidth; herbBtn.classList.add('pulse'); }
}
let toastT = 0;
function toast(html) { const t = document.getElementById('toast'); t.innerHTML = html; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2400); }
herbBtn.onclick = () => { herbPanel.classList.toggle('open'); };
document.getElementById('herb-close').onclick = () => herbPanel.classList.remove('open');

// ---------- wind, petals, insects ----------
let windT = -1e9;
const WIND_DUR = 5200;
function windEnv(t) { const e = (t - windT) / 1000; if (e < 0 || e > WIND_DUR / 1000) return 0; return e < 0.8 ? ease(e / 0.8) : e < 3.8 ? 1 : 1 - ease((e - 3.8) / 1.4); }
const petals = [];
document.getElementById('vent').onclick = () => {
  windT = now(); dirtyPl = true;
  if (!REDUCE) for (let k = 0; k < 34; k++) petals.push({ x: -30 - Math.random() * W * 0.6, y: frame.y0 + Math.random() * (frame.y1 - frame.y0), vx: 90 + Math.random() * 120, ph: Math.random() * 6, r: Math.random() * 6, c: ['#f6b7c8', '#fffaf0', '#e8554a', '#f4d36a', '#c9d8f4'][k % 5], s: 2.2 + Math.random() * 2.4 });
};
document.getElementById('esborra').onclick = () => {
  for (const p of plants) { p.gone = true; dropHi(p); }
  plants.length = 0; growing.length = 0; plantLabels.length = 0;
  for (const pg of pages) { pg.g.setTransform(1, 0, 0, 1, 0, 0); pg.g.clearRect(0, 0, PAGE, PAGE); }
  pages = []; cur = null; bake.setTransform(1, 0, 0, 1, 0, 0); bake.clearRect(0, 0, bakeC.width, bakeC.height);
  for (const b of insects) b.target = null;
  dirtyPl = true; toast('La làmina torna a ser en blanc. Toca la vall per sembrar.');
};

const insects = [];
const BUTTER = [['#f3e17a', '#e9c94a', '#fff6c0'], ['#9ec0ef', '#6f95da', '#dbe8fb'], ['#fbf8ee', '#e9e2d0', '#2f2a26'], ['#f7f3ea', '#e2dccd', '#d2402e']];
function initInsects() {
  if (REDUCE) return;
  for (let k = 0; k < 6; k++) insects.push({ kind: k < 3 ? 'bee' : 'fly', pal: BUTTER[k % 4], x: cam.x + (Math.random() - 0.5) * 200, y: cam.y + (Math.random() - 0.5) * 300, vx: 0, vy: 0, target: null, sit: 0, ph: Math.random() * 6, t: 0 });
}
let visibleFlowers = [];
function flowerWorld(p, i) { const f = p.fl[i]; return [p.wx + f[0] * p.size, p.wy + f[1] * p.size]; }
function stepInsects(dt) {
  for (const b of insects) {
    if (!b.target || b.target.p.baked || (b.target.p.gone)) {
      if (visibleFlowers.length) { const pick = visibleFlowers[(Math.random() * visibleFlowers.length) | 0]; b.target = { p: pick[0], i: pick[1] }; b.sit = 0; }
      else b.target = null;
    }
    let tx, ty;
    if (b.target) [tx, ty] = flowerWorld(b.target.p, b.target.i);
    else { tx = cam.x + Math.sin(b.ph + b.t * 0.3) * 150 / cam.s; ty = cam.y + Math.cos(b.ph * 1.3 + b.t * 0.23) * 200 / cam.s; }
    b.t += dt;
    const dx = tx - b.x, dy = ty - b.y, d = Math.hypot(dx, dy);
    const speed = (b.kind === 'bee' ? 70 : 48) / cam.s; // css px per s on screen
    if (d < 1.2 / Math.max(cam.s, 0.3) + 0.4) {
      b.sit += dt; b.x = tx; b.y = ty; b.vx = b.vy = 0;
      if (b.sit > (b.kind === 'bee' ? 1.4 : 2.4) + Math.random() * 0.02) { b.target = null; b.sit = 0; if (visibleFlowers.length) { const pick = visibleFlowers[(Math.random() * visibleFlowers.length) | 0]; b.target = { p: pick[0], i: pick[1] }; } }
    } else {
      const wob = b.kind === 'bee' ? 0.9 : 1.6;
      const ax = (dx / d) * speed + Math.sin(b.t * 5 + b.ph) * speed * 0.5 * wob, ay = (dy / d) * speed + Math.cos(b.t * 3.7 + b.ph) * speed * 0.6 * wob;
      b.vx += (ax - b.vx) * Math.min(1, dt * 3); b.vy += (ay - b.vy) * Math.min(1, dt * 3);
      b.x += b.vx * dt; b.y += b.vy * dt;
    }
  }
}
function drawInsects(g, time) {
  const sz = clamp(cam.s * 4.2, 4.5, 26);
  for (const b of insects) {
    const [x, y] = toScreen(b.x, b.y);
    if (x < -30 || y < -30 || x > W + 30 || y > H + 30) continue;
    g.save(); g.translate(x, y);
    const sitting = b.sit > 0;
    if (b.kind === 'bee') {
      const s = sz * 0.55;
      g.rotate(sitting ? 0 : Math.atan2(b.vy, b.vx) * 0.3);
      const fl = sitting ? 0.5 : 0.35 + Math.abs(Math.sin(time * 0.06 + b.ph)) * 0.65;
      g.fillStyle = 'rgba(235,242,250,0.75)'; g.strokeStyle = 'rgba(60,60,70,0.5)'; g.lineWidth = 0.5;
      for (const sd of [-1, 1]) { g.beginPath(); g.ellipse(sd * s * 0.25, -s * 0.45, s * 0.22, s * 0.42 * fl, sd * 0.5, 0, 7); g.fill(); g.stroke(); }
      g.beginPath(); g.ellipse(0, 0, s * 0.55, s * 0.36, 0, 0, 7); g.fillStyle = '#e8b83a'; g.fill();
      g.fillStyle = '#4a3420'; for (const k of [-0.15, 0.18]) g.fillRect(s * k - s * 0.07, -s * 0.34, s * 0.14, s * 0.68);
      g.beginPath(); g.arc(-s * 0.55, 0, s * 0.2, 0, 7); g.fill();
      g.strokeStyle = 'rgba(46,40,30,0.9)'; g.lineWidth = 0.6; g.beginPath(); g.ellipse(0, 0, s * 0.55, s * 0.36, 0, 0, 7); g.stroke();
    } else {
      const s = sz;
      const flap = sitting ? 0.55 + 0.3 * Math.sin(time * 0.004 + b.ph) : 0.15 + Math.abs(Math.sin(time * 0.022 + b.ph)) * 0.85;
      g.rotate(sitting ? -0.1 : clamp(b.vx * 0.004 * cam.s, -0.4, 0.4));
      const [c0, c1, c2] = b.pal;
      for (const sd of [-1, 1]) {
        g.save(); g.scale(sd * flap, 1);
        g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(s * 0.2, -s * 0.55, s * 0.62, -s * 0.62, s * 0.58, -s * 0.2); g.quadraticCurveTo(s * 0.4, 0, 0, 0); g.fillStyle = c0; g.fill();
        g.strokeStyle = 'rgba(50,40,30,0.75)'; g.lineWidth = 0.55; g.stroke();
        g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(s * 0.35, s * 0.05, s * 0.42, s * 0.38, s * 0.16, s * 0.4); g.quadraticCurveTo(0, s * 0.25, 0, 0); g.fillStyle = c1; g.fill(); g.stroke();
        g.fillStyle = c2; g.beginPath(); g.arc(s * 0.36, -s * 0.33, s * 0.07, 0, 7); g.fill();
        g.restore();
      }
      g.strokeStyle = '#3a3026'; g.lineWidth = Math.max(0.8, s * 0.07); g.beginPath(); g.moveTo(0, -s * 0.22); g.lineTo(0, s * 0.3); g.stroke();
      g.lineWidth = 0.5; g.beginPath(); g.moveTo(0, -s * 0.22); g.lineTo(-s * 0.12, -s * 0.45); g.moveTo(0, -s * 0.22); g.lineTo(s * 0.12, -s * 0.45); g.stroke();
    }
    g.restore();
  }
}

// ---------- rendering ----------
let dirtyBg = true, dirtyPl = true, labelRects = [], shownLabels = [];
function renderBg() {
  const g = bg;
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.fillStyle = PAPER; g.fillRect(0, 0, W, H);
  g.save();
  g.beginPath(); g.rect(frame.x0, frame.y0, frame.x1 - frame.x0, frame.y1 - frame.y0); g.clip();
  const s = cam.s, [ox, oy] = toScreen(0, 0);
  g.imageSmoothingQuality = 'high';
  g.drawImage(BASE, ox, oy, CW * s, CH * s);
  drawRivers(g, WORLD.rivers, cam, W, H, s);
  // villages (ink and wash houses); hamlets appear when zooming in
  const hk = s * clamp(3.6 / (2.4 * s), 1, 2.6);
  for (const v of villages) {
    if (v.p < 2 && s < 1.1) continue;
    const [sx, sy] = toScreen(v.x, v.y);
    if (sx < -60 || sy < -60 || sx > W + 60 || sy > H + 60) continue;
    drawVillage(g, v, sx, sy, hk, hk > 2.2);
  }
  g.restore();
  // paper tooth over everything (multiply), then the plate border
  g.globalCompositeOperation = 'multiply'; g.globalAlpha = 0.55;
  g.fillStyle = g.createPattern(grain, 'repeat'); g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  drawFrame(g, frame);
  dirtyBg = false;
}
function renderPlants(t) {
  const g = pl;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, plC.width, plC.height);
  g.save();
  g.beginPath(); g.rect(frame.x0 * DPR, frame.y0 * DPR, (frame.x1 - frame.x0) * DPR, (frame.y1 - frame.y0) * DPR); g.clip();
  g.imageSmoothingQuality = 'high';
  const bakedVec = cam.s > 2.4;
  if (bakeC.width > 1 && !bakedVec) { const [ox, oy] = toScreen(0, 0); g.drawImage(bakeC, ox * DPR, oy * DPR, CW * cam.s * DPR, CH * cam.s * DPR); }
  const env = windEnv(t);
  let again = env > 0, pending = false;
  const vf = [], tStart = performance.now(), still = t - lastCamMove > 140;
  hiFrame++;
  for (const p of plants) {
    const [sx, sy] = toScreen(p.wx, p.wy), u = p.size * cam.s * DPR, [x0, y0, x1, y1] = p.P.bbox;
    const bx = sx * DPR, by = sy * DPR;
    if (bx + x1 * u < frame.x0 * DPR || bx + x0 * u > frame.x1 * DPR || by + y0 * u > frame.y1 * DPR || by + y1 * u < frame.y0 * DPR) continue;
    if (p.baked) {
      // baked into the world layer; when zoomed in, redraw it crisp from its skeleton (via the hi tier)
      if (!bakedVec) continue;
      if ((!p.hi || p.hi.ppu < u / 1.3) && (still && performance.now() - tStart < 14 || !p.hi)) makeHi(p, u);
      p.hi.used = hiFrame; drawSprite(g, p, bx, by, u, 0, 1, p.hi); continue;
    }
    let grow = 1;
    if (p.appear) { grow = ease((t - p.appear) / 900); if (grow < 1) again = true; if (grow <= 0) continue; }
    const bend = env ? env * (0.75 + 0.5 * Math.sin(t * 0.0037 - p.wx * 0.04)) * 1.5 : 0;
    const flut = env ? env * 0.5 * Math.sin(t * 0.017 + p.wx * 0.7) : 0;
    const shear = -(bend + flut * 0.5) * 0.22 * (p.sp.tree ? 0.35 : 1) * 0.7;
    if (u > p.spr.ppu * 1.4 && grow >= 1) {
      // sharp tier: rebuild a crisp raster when idle (time-budgeted), otherwise reuse the best one we have
      if (!p.hi || p.hi.ppu < u / 1.3) {
        if (still && performance.now() - tStart < 14) makeHi(p, u); else pending = true;
      }
      if (p.hi) { p.hi.used = hiFrame; drawSprite(g, p, bx, by, u, shear, 1, p.hi); }
      else drawSprite(g, p, bx, by, u, shear, grow);
    } else drawSprite(g, p, bx, by, u, shear, grow);
    if (grow >= 1 && u > 12) for (let i = 0; i < p.fl.length; i++) vf.push([p, i]);
  }
  visibleFlowers = vf;
  g.restore();
  if (pending) { again = true; if (!still) setTimeout(kick, 160); }
  // village names over the flowers
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  labelRects = [];
  shownLabels = placeLabels(g, villages, cam, W, H, cam.s, labelRects, { x0: frame.x0 + 4, y0: frame.y0 + topReserve(), x1: frame.x1 - 4, y1: frame.y1 - 52 });
  dirtyPl = again;
}
function topReserve() { const c = document.getElementById('cartouche').getBoundingClientRect(); return Math.max(0, c.bottom - frame.y0 + 2); }

function drawPlantLabels(g, t) {
  for (let i = plantLabels.length - 1; i >= 0; i--) {
    const l = plantLabels[i], age = t - l.t;
    if (age > 4400) { plantLabels.splice(i, 1); continue; }
    const a = age < 350 ? age / 350 : age > 3700 ? 1 - (age - 3700) / 700 : 1;
    const p = l.p, [sx, sy] = toScreen(p.wx, p.wy), top = sy + p.P.bbox[1] * p.size * cam.s;
    g.font = `italic 600 13.5px ${SERIF}`; const w1 = g.measureText(p.sp.ca).width;
    g.font = `italic 11px ${SERIF}`; const w2 = g.measureText(p.sp.la).width;
    const bw = Math.max(w1, w2) + 14, bh = 33;
    let lx = sx + Math.max(16, p.P.bbox[2] * p.size * cam.s + 12), ly = top - 18;
    if (lx + bw > frame.x1 - 6) lx = sx - Math.max(16, -p.P.bbox[0] * p.size * cam.s + 12) - bw;
    ly = clamp(ly, frame.y0 + 6, frame.y1 - bh - 60);
    g.globalAlpha = a;
    // a herbarium slip: paper tag, double rule, pinned by a hairline to the plant
    g.strokeStyle = 'rgba(70,55,35,0.75)'; g.lineWidth = 0.6;
    g.beginPath(); g.moveTo(sx, top + 4); g.lineTo(lx + (lx > sx ? 0 : bw), ly + bh / 2); g.stroke();
    g.fillStyle = 'rgba(250,245,230,0.96)'; g.fillRect(lx, ly, bw, bh);
    g.strokeStyle = 'rgba(92,70,46,0.8)'; g.lineWidth = 0.8; g.strokeRect(lx + 0.5, ly + 0.5, bw - 1, bh - 1);
    g.lineWidth = 0.4; g.strokeRect(lx + 2.5, ly + 2.5, bw - 5, bh - 5);
    g.fillStyle = '#33261a'; g.font = `italic 600 13.5px ${SERIF}`; g.fillText(p.sp.ca, lx + 7, ly + 15);
    g.fillStyle = '#6b5638'; g.font = `italic 11px ${SERIF}`; g.fillText(p.sp.la, lx + 7, ly + 27);
    g.globalAlpha = 1;
  }
}

let last = now(), camMoved = false;
function frameLoop() {
  raf = 0;
  const t = now(), dt = Math.min(0.05, (t - last) / 1000); last = t;
  if (dirtyBg) renderBg();
  if (dirtyPl || camMoved) renderPlants(t);
  camMoved = false;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(bgC, 0, 0); ctx.drawImage(plC, 0, 0);
  // growing plants (full vector, animated L-system growth)
  ctx.save(); ctx.beginPath(); ctx.rect(frame.x0 * DPR, frame.y0 * DPR, (frame.x1 - frame.x0) * DPR, (frame.y1 - frame.y0) * DPR); ctx.clip();
  growing.sort((a, b) => a.wy - b.wy);
  const env = windEnv(t);
  for (let i = growing.length - 1; i >= 0; i--) {
    const p = growing[i], k = (t - p.born) / p.dur;
    if (k >= 1) { growing.splice(i, 1); finishPlant(p); continue; }
  }
  for (const p of growing) {
    const k = (t - p.born) / p.dur; if (k <= 0) continue;
    const [sx, sy] = toScreen(p.wx, p.wy), u = p.size * cam.s * DPR;
    ctx.setTransform(u, 0, 0, u, sx * DPR, sy * DPR);
    drawPlant(ctx, p.P, REDUCE ? 1 : k, u, env * 1.2, 0, t);
  }
  ctx.restore();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  // seed ripples
  for (let i = ripples.length - 1; i >= 0; i--) {
    const r = ripples[i], a = (t - r.t) / 700; if (a > 1) { ripples.splice(i, 1); continue; }
    const [x, y] = toScreen(r.wx, r.wy);
    ctx.strokeStyle = r.bad ? `rgba(150,90,60,${0.6 * (1 - a)})` : `rgba(90,120,60,${0.7 * (1 - a)})`; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(x, y, 3 + a * 14, (3 + a * 14) * 0.45, 0, 0, 7); ctx.stroke();
    if (!r.bad) { ctx.fillStyle = `rgba(110,80,40,${1 - a})`; ctx.beginPath(); ctx.arc(x, y - (1 - a) * 6, 1.4, 0, 7); ctx.fill(); }
  }
  if (insects.length) { stepInsects(dt); drawInsects(ctx, t); }
  // wind-borne petals
  if (petals.length) {
    for (let i = petals.length - 1; i >= 0; i--) {
      const q = petals[i]; q.x += q.vx * dt; q.y += Math.sin(t * 0.003 + q.ph) * 30 * dt + 8 * dt; q.r += dt * 3;
      if (q.x > W + 30) { petals.splice(i, 1); continue; }
      ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.r); ctx.scale(1, Math.abs(Math.sin(q.r)) * 0.8 + 0.2);
      ctx.fillStyle = q.c; ctx.beginPath(); ctx.ellipse(0, 0, q.s, q.s * 0.6, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(80,60,40,0.4)'; ctx.lineWidth = 0.4; ctx.stroke(); ctx.restore();
    }
  }
  drawPlantLabels(ctx, t);
  if (!ready && (t > introEnd)) { ready = true; requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; }); }
  const busy = dirtyBg || dirtyPl || growing.length || ripples.length || petals.length || plantLabels.length || insects.length || windEnv(t) > 0;
  if (busy && !document.hidden) raf = requestAnimationFrame(frameLoop);
}
let raf = 0, ready = false;
function kick() { if (!raf && !document.hidden) raf = requestAnimationFrame(frameLoop); }
function camChanged() {
  const vw = W / cam.s, vh = H / cam.s;
  cam.x = vw > CW ? CW / 2 : clamp(cam.x, vw / 2 - 40, CW - vw / 2 + 40);
  cam.y = vh > CH ? CH / 2 : clamp(cam.y, vh / 2 - 60, CH - vh / 2 + 60);
  dirtyBg = true; camMoved = true; lastCamMove = now(); kick();
}
let lastCamMove = 0;
document.addEventListener('visibilitychange', () => { last = now(); kick(); });

// ---------- village card ----------
const card = document.getElementById('card');
function villageAt(sx, sy) {
  for (const l of shownLabels) { const r = l.rc; if (sx >= r[0] - 6 && sx <= r[2] + 6 && sy >= r[1] - 6 && sy <= r[3] + 6) return l.v; }
  let best = null, bd = 26;
  for (const v of villages) { if (v.p < 2 && cam.s < 1.1) continue; const [x, y] = toScreen(v.x, v.y); const d = Math.hypot(x - sx, y - sy); if (d < bd) { bd = d; best = v; } }
  return best;
}
function openCard(v, sx, sy) {
  const r = rng(Math.round(v.x * 31 + v.y * 7)), tally = {};
  for (let k = 0; k < 60; k++) { const a = r() * 6.28, d = 4 + r() * 22, s = sample(v.x + Math.cos(a) * d, v.y + Math.sin(a) * d); if (!s) continue; const sp = chooseSpecies(s.cls, s.elev, s.rd, r); if (sp) tally[sp.ca] = (tally[sp.ca] || 0) + 1; }
  const flora = Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 3).map((e) => e[0]).join(', ');
  const first = (v.d || '').split(/(?<=\.)\s/)[0];
  card.innerHTML = `<b>${v.n}</b><span class="alt">${v.a ? v.a.toLocaleString('ca') + ' m' : ''}</span><p>${first}</p>${flora ? `<p class="fl">Flora de l'entorn: <i>${flora}</i></p>` : ''}`;
  card.classList.add('on');
  const cw = Math.min(280, W - 40);
  card.style.width = cw + 'px';
  card.style.left = clamp(sx - cw / 2, 16, W - cw - 16) + 'px';
  const ch = card.offsetHeight;
  card.style.top = (sy - ch - 22 > frame.y0 + 60 ? sy - ch - 22 : sy + 22) + 'px';
}
const closeCard = () => card.classList.remove('on');

// ---------- input ----------
const ptrs = new Map();
let gest = null;
function plantTrail(x, y) {
  const g = gest, d = Math.hypot(x - g.lx, y - g.ly), step = 15;
  if (d < step) return;
  const n = Math.floor(d / step);
  for (let k = 1; k <= n; k++) {
    if (g.count > 90 || growing.length > 70) break;
    const px = g.lx + ((x - g.lx) * k) / n + (Math.random() - 0.5) * 8, py = g.ly + ((y - g.ly) * k) / n + (Math.random() - 0.5) * 8;
    if (plantAt(px, py)) g.count++;
  }
  g.lx = x; g.ly = y;
}
cv.addEventListener('pointerdown', (e) => {
  cv.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  closeCard(); hint(false);
  if (ptrs.size === 1) {
    const pan = e.pointerType === 'mouse' && (e.button === 1 || e.button === 2 || e.shiftKey);
    gest = { mode: pan ? 'pan' : 'pending', x0: e.clientX, y0: e.clientY, lx: e.clientX, ly: e.clientY, t0: now(), count: 0, cx: cam.x, cy: cam.y };
    if (!pan) gest.timer = setTimeout(() => {
      if (gest && gest.mode === 'pending') { const v = villageAt(gest.x0, gest.y0); if (v) { gest.mode = 'card'; openCard(v, gest.x0, gest.y0); } }
    }, 520);
  } else if (ptrs.size === 2) {
    if (gest) clearTimeout(gest.timer);
    const [a, b] = [...ptrs.values()];
    gest = { mode: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), m0: [(a.x + b.x) / 2, (a.y + b.y) / 2], s0: cam.s, c0: [cam.x, cam.y] };
  }
});
cv.addEventListener('pointermove', (e) => {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!gest) return;
  if (gest.mode === 'pending' && Math.hypot(e.clientX - gest.x0, e.clientY - gest.y0) > 9) {
    clearTimeout(gest.timer); gest.mode = 'trail';
    if (plantAt(gest.x0, gest.y0)) gest.count++;
  }
  if (gest.mode === 'trail') { plantTrail(e.clientX, e.clientY); kick(); }
  else if (gest.mode === 'pan') { cam.x = gest.cx - (e.clientX - gest.x0) / cam.s; cam.y = gest.cy - (e.clientY - gest.y0) / cam.s; camChanged(); }
  else if (gest.mode === 'pinch' && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y), m = [(a.x + b.x) / 2, (a.y + b.y) / 2];
    const s = clamp((gest.s0 * d) / Math.max(10, gest.d0), sMin, sMax);
    // keep the world point under the initial midpoint under the current midpoint
    const wx = (gest.m0[0] - W / 2) / gest.s0 + gest.c0[0], wy = (gest.m0[1] - H / 2) / gest.s0 + gest.c0[1];
    cam.s = s; cam.x = wx - (m[0] - W / 2) / s; cam.y = wy - (m[1] - H / 2) / s;
    camChanged();
  }
});
function endPtr(e) {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (!gest) return;
  clearTimeout(gest.timer);
  if (gest.mode === 'pending' && ptrs.size === 0 && e.type === 'pointerup') {
    const lv = shownLabels.find((l) => e.clientX >= l.rc[0] - 4 && e.clientX <= l.rc[2] + 4 && e.clientY >= l.rc[1] - 4 && e.clientY <= l.rc[3] + 4);
    if (lv) openCard(lv.v, e.clientX, e.clientY);
    else { plantAt(e.clientX, e.clientY); kick(); }
  }
  if (gest.mode === 'pinch') { gest = ptrs.size ? { mode: 'none' } : null; return; }
  if (!ptrs.size) gest = null;
}
cv.addEventListener('pointerup', endPtr);
cv.addEventListener('pointercancel', endPtr);
cv.addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener('wheel', (e) => {
  e.preventDefault();
  const pinch = e.ctrlKey, f = Math.exp(-e.deltaY * (pinch ? 0.012 : 0.0018));
  if (!pinch && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 0.6 && e.deltaMode === 0 && !Number.isInteger(e.deltaY)) { cam.x += e.deltaX / cam.s; cam.y += e.deltaY / cam.s; camChanged(); return; }
  const [wx, wy] = toWorld(e.clientX, e.clientY);
  cam.s = clamp(cam.s * f, sMin, sMax);
  cam.x = wx - (e.clientX - W / 2) / cam.s; cam.y = wy - (e.clientY - H / 2) / cam.s;
  camChanged();
}, { passive: false });
addEventListener('keydown', (e) => {
  const k = { ArrowLeft: [-60, 0], ArrowRight: [60, 0], ArrowUp: [0, -60], ArrowDown: [0, 60] }[e.key];
  if (k) { cam.x += k[0] / cam.s; cam.y += k[1] / cam.s; camChanged(); }
  if (e.key === '+' || e.key === '=') { cam.s = clamp(cam.s * 1.25, sMin, sMax); camChanged(); }
  if (e.key === '-') { cam.s = clamp(cam.s / 1.25, sMin, sMax); camChanged(); }
});
function hint(on) { document.getElementById('hint').classList.toggle('on', on); }

// ---------- boot ----------
(async function boot() {
  resize();
  await load();
  const isTouch = matchMedia('(pointer: coarse)').matches;
  document.getElementById('hint').innerHTML = isTouch ? 'Toca o arrossega per sembrar · dos dits per moure i ampliar' : 'Clic o arrossega per sembrar · roda per ampliar · clic dret per moure';
  // opening view
  if (W < 700) { cam.s = S0 = 1.5 * Math.min(1.2, Math.max(0.8, W / 390)); cam.x = 532; cam.y = 388; }
  else { cam.s = S0 = Math.min((W - 60) / CW, (H - 120) / CH); cam.x = CW / 2 + 10; cam.y = CH / 2 + 20; }
  sMin = Math.min(W / CW, H / CH) * 0.85; sMax = Math.max(12, S0 * 11);
  bakeC.width = Math.ceil(CW * BK); bakeC.height = Math.ceil(CH * BK);
  buildHerbarium();
  garland();
  initInsects();
  addEventListener('resize', () => { resize(); camChanged(); });
  camChanged();
  setTimeout(() => hint(true), REDUCE ? 0 : 2600);
  setTimeout(() => hint(false), 9000);
  // test hooks for screenshots
  window.__flora = { pages: () => pages.length, cam, camChanged, plantAt, plants, growing, SPECIES, wind: () => document.getElementById('vent').click() };
})();
