// «Transhumància» — herd a living flock across the painted Cerdanya.
import { loadWorld, W, H, zOf } from './world.js';
import { paintAtlas } from './atlas.js';
import { Renderer, TC, TS, FLOATS } from './render.js';
import { Sound } from './audio.js';

const BASE = new URL('../', import.meta.url).href;
const $ = (s) => document.querySelector(s);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const NSHEEP = 260;
const MESH = 4;
const ARRIVE_R = 18, FOLD_R = 14;

const loadBar = $('#load i');
const glCanvas = $('#gl'), ov = $('#ov'), octx = ov.getContext('2d');
let renderer;
try { renderer = new Renderer(glCanvas); } catch (e) { $('#load div').textContent = 'Aquest navegador no pot pintar la vall (cal WebGL2).'; throw e; }
const world = await loadWorld(BASE, (f) => { loadBar.style.width = Math.round(f * 80) + '%'; });
const meta = world.meta;

// ---------------------------------------------------------------- terrain mesh (and the exact height the mesh shows)
const MW = W / MESH + 1, MH = H / MESH + 1;
const mz = new Float32Array(MW * MH);
let meshData;
for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) mz[j * MW + i] = zOf(world.heightAt(Math.min(W - 0.5, i * MESH + 0.5), Math.min(H - 0.5, j * MESH + 0.5)));
{
  const pos = new Float32Array(MW * MH * 3);
  for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) { const k = (j * MW + i) * 3; pos[k] = i * MESH; pos[k + 1] = j * MESH; pos[k + 2] = mz[j * MW + i]; }
  const idx = new Uint32Array((MW - 1) * (MH - 1) * 6); let n = 0;
  for (let j = 0; j < MH - 1; j++) for (let i = 0; i < MW - 1; i++) { const a = j * MW + i, b = a + 1, c = a + MW, d = c + 1; idx.set([a, b, c, b, d, c], n); n += 6; }
  meshData = { pos, idx, cols: MW - 1, rows: MH - 1 };
}
function zAt(x, y) {
  let fx = x / MESH, fy = y / MESH;
  fx = Math.max(0, Math.min(MW - 1.0001, fx)); fy = Math.max(0, Math.min(MH - 1.0001, fy));
  const i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, a = j * MW + i;
  const za = mz[a], zb = mz[a + 1], zc = mz[a + MW], zd = mz[a + MW + 1];
  return u + v <= 1 ? za + (zb - za) * u + (zc - za) * v : zd + (zc - zd) * (1 - u) + (zb - zd) * (1 - v);
}
// sampled maps
const L = world.land, LN = world.lines;
const sample = (arr, ch, x, y) => { const xi = Math.max(0, Math.min(W - 1, x | 0)), yi = Math.max(0, Math.min(H - 1, y | 0)); return arr[(yi * W + xi) * 4 + ch] / 255; };
const forestAt = (x, y) => sample(L, 0, x, y), rockAt = (x, y) => sample(L, 1, x, y), insideAt = (x, y) => sample(L, 3, x, y);
const riverSD = (x, y) => (sample(LN, 0, x, y) * 255 - 128) / 20, pathD = (x, y) => sample(LN, 1, x, y) * 255 / 40;
const lakeSD = (x, y) => (sample(LN, 2, x, y) * 255 - 128) / 20, urbanAt = (x, y) => sample(LN, 3, x, y);
const elevAt = (x, y) => world.heightAt(x, y);

// ---------------------------------------------------------------- places, folds, bridges
const pastures = meta.pastures, lowlands = meta.lowlands;
const allDest = [...pastures, ...lowlands];
for (const d of allDest) { // the gate faces downhill
  let best = 1e9, ba = 0;
  for (let a = 0; a < 6.283; a += 0.2) { const h = elevAt(d.x + Math.cos(a) * 16, d.y + Math.sin(a) * 16); if (h < best) { best = h; ba = a; } }
  d.gate = ba;
}
renderer.bridges = meta.bridges;
for (const d of allDest) for (let y = Math.floor(d.y - FOLD_R - 4); y <= d.y + FOLD_R + 4; y++) for (let x = Math.floor(d.x - FOLD_R - 4); x <= d.x + FOLD_R + 4; x++) {
  if (Math.hypot(x - d.x, y - d.y) < FOLD_R + 4) world.lines[(y * W + x) * 4 + 3] = 0;
}
renderer.setWorld(world, meshData);
renderer.folds = allDest.map((d) => ({ x: d.x, y: d.y, r: FOLD_R, gate: d.gate }));

// ---------------------------------------------------------------- atlas + static sprites
const { canvas: atlasCanvas, sprites: SP } = paintAtlas();
renderer.setAtlas(atlasCanvas);
loadBar.style.width = '88%';

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const R = rng(2024);
function put(data, k, x, y, z, sway, s, flip, bright, alpha, minPx) {
  const o = k * FLOATS;
  data[o] = x; data[o + 1] = y; data[o + 2] = z; data[o + 3] = sway;
  data[o + 4] = s.u0; data[o + 5] = s.v0; data[o + 6] = s.u1; data[o + 7] = s.v1;
  data[o + 8] = s.w; data[o + 9] = s.h; data[o + 10] = s.ax; data[o + 11] = s.ay;
  data[o + 12] = flip; data[o + 13] = bright; data[o + 14] = alpha; data[o + 15] = minPx;
}
const statics = [];
const keepClear = (x, y, r) => allDest.some((d) => Math.hypot(d.x - x, d.y - y) < r);
// trees: jittered grid, density from the forest map; isolated trees and riverside poplars
for (let gy = 0; gy < H; gy += 2.1) for (let gx = 0; gx < W; gx += 2.1) {
  const x = gx + R() * 1.9, y = gy + R() * 1.9;
  if (insideAt(x, y) < 0.5) continue;
  const f = forestAt(x, y), rsd = riverSD(x, y), lsd = lakeSD(x, y), pd = pathD(x, y), u = urbanAt(x, y);
  if (rsd < 0.25 || lsd < 0.4 || pd < 0.9 || u > 0.3 || keepClear(x, y, FOLD_R + 3)) continue;
  const e = elevAt(x, y), r = R();
  let kind = null;
  if (f > 0.42 + R() * 0.22) kind = 'forest';
  else if (rsd < 1.4 && r < 0.3 && e < 1600) kind = 'river';
  else if (r < 0.006 && rockAt(x, y) < 0.4) kind = 'lone';
  else if (f > 0.25 && r < 0.12) kind = 'forest';
  if (!kind) continue;
  let name;
  if (kind === 'river') name = R() < 0.6 ? `poplar_${(R() * 2) | 0}` : `broad_${(R() * 3) | 0}`;
  else if (e > 1750) name = R() < 0.85 ? `fir_${(R() * 4) | 0}` : `pine_${(R() * 2) | 0}`;
  else if (e > 1350) name = R() < 0.55 ? `fir_${(R() * 4) | 0}` : `pine_${(R() * 2) | 0}`;
  else name = R() < 0.45 ? `broad_${(R() * 3) | 0}` : R() < 0.6 ? `pine_${(R() * 2) | 0}` : `fir_${(R() * 4) | 0}`;
  const shadow = kind !== 'forest' || f < 0.7;
  statics.push({ x, y, s: SP[name], flip: R() < 0.5 ? -1 : 1, bright: 0.92 + R() * 0.16, sway: 1, shadow, minPx: 0 });
}
// meadow details: shrubs, flowering broom, boulders, wildflowers
for (let gy = 0; gy < H; gy += 3.2) for (let gx = 0; gx < W; gx += 3.2) {
  const x = gx + R() * 3, y = gy + R() * 3;
  if (insideAt(x, y) < 0.5) continue;
  const f = forestAt(x, y), rk = rockAt(x, y), e = elevAt(x, y), r = R();
  if (f > 0.4 || riverSD(x, y) < 0.4 || lakeSD(x, y) < 0.5 || pathD(x, y) < 0.7 || urbanAt(x, y) > 0.2 || keepClear(x, y, FOLD_R + 1.5)) continue;
  const field = sample(L, 2, x, y);
  let name = null;
  if (rk > 0.45 && r < 0.05) name = `rock_${(R() * 2) | 0}`;
  else if (field > 0.5) { if (r < 0.015) name = `bush_${(R() * 2) | 0}`; }
  else if (r < 0.05 && e < 1900) name = `broom_${(R() * 2) | 0}`;
  else if (r < 0.08) name = `bush_${(R() * 2) | 0}`;
  else if (r < 0.15) name = `flowers_${(R() * 2) | 0}`;
  else if (r < 0.155 && e > 1700) name = `rock_${(R() * 2) | 0}`;
  if (!name) continue;
  statics.push({ x, y, s: SP[name], flip: R() < 0.5 ? -1 : 1, bright: 0.95 + R() * 0.1, sway: name[0] === 'r' ? 0 : 0.5, shadow: name[0] !== 'f', minPx: 0 });
}
// villages: stone houses with red roofs around a church
const houseNames = ['house_0', 'house_1', 'house_2', 'house_3', 'house_4'];
for (const p of meta.places) {
  if (insideAt(p.x, p.y) < 0.5 || keepClear(p.x, p.y, FOLD_R + 5)) continue;
  const n = { 4: 22, 3: 13, 2: 7, 1: p.kind === 'neighbourhood' ? 2 : 3 }[p.pr] || 2;
  const rad = { 4: 7, 3: 5, 2: 3.4, 1: 1.9 }[p.pr] || 1.9;
  const placed = [];
  if (p.pr >= 2) { statics.push({ x: p.x, y: p.y, s: SP.church, flip: 1, bright: 1, sway: 0, shadow: true, minPx: 5 }); placed.push([p.x, p.y]); }
  for (let k = 0, tries = 0; k < n && tries < 200; tries++) {
    const a = R() * 6.283, d = Math.sqrt(R()) * rad, x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d * 0.8;
    if (placed.some(([px, py]) => Math.hypot(px - x, (py - y) * 1.3) < 2.7)) continue;
    if (riverSD(x, y) < 0.5 || lakeSD(x, y) < 0.5) continue;
    placed.push([x, y]); k++;
    statics.push({ x, y, s: SP[houseNames[(R() * houseNames.length) | 0]], flip: R() < 0.5 ? -1 : 1, bright: 0.95 + R() * 0.1, sway: 0, shadow: true, minPx: 4 });
  }
}
// huts, shepherds and pennants at every fold
const huts = [];
for (const d of allDest) {
  const a = d.gate + Math.PI * 0.62, hx = d.x + Math.cos(a) * (FOLD_R + 3.5), hy = d.y + Math.sin(a) * (FOLD_R + 3.5);
  huts.push({ x: hx, y: hy, d });
  statics.push({ x: hx, y: hy, s: SP.hut, flip: 1, bright: 1, sway: 0, shadow: true, minPx: 5 });
  statics.push({ x: hx + 3.4, y: hy + 1.2, s: SP.shepherd, flip: -1, bright: 1, sway: 0, shadow: true, minPx: 0 });
  const ga = d.gate; statics.push({ x: d.x + Math.cos(ga) * (FOLD_R + 0.4) + Math.cos(ga + 1.57) * 1.6, y: d.y + Math.sin(ga) * (FOLD_R + 0.4) + Math.sin(ga + 1.57) * 1.6, s: SP.flag, flip: 1, bright: 1, sway: 1, shadow: true, minPx: 0, flag: d });
}
for (const s of statics) { s.z = zAt(s.x, s.y); s.dep = s.y * TS + s.z * TC; }
const BAND = 24, NB = Math.ceil(H / BAND) + 1;
for (const s of statics) s.band = Math.max(0, Math.min(NB - 1, Math.floor(s.y / BAND)));
statics.sort((a, b) => a.band - b.band || a.dep - b.dep);
const bandStart = new Int32Array(NB + 1); { let k = 0; for (let b = 0; b <= NB; b++) { while (k < statics.length && statics[k].band < b) k++; bandStart[b] = k; } }
const staticBatch = renderer.batch(statics.length, false);
statics.forEach((s, k) => put(staticBatch.data, k, s.x, s.y, s.z, s.sway, s.s, s.flip, s.bright, s.shadow ? 1 : -1, s.minPx));
renderer.upload(staticBatch, statics.length);
window.__nStatic = statics.length;

// ---------------------------------------------------------------- simulation worker
const sim = new Worker(new URL('./sim.worker.js', import.meta.url));
{
  const N = W * H, block = new Uint8Array(N), slope = new Uint8Array(N), road = new Uint8Array(N), meadow = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const x = (i % W) + 0.5, y = ((i / W) | 0) + 0.5;
    const f = L[i * 4] / 255, rk = L[i * 4 + 1] / 255, ins = L[i * 4 + 3] / 255;
    const rsd = (LN[i * 4] - 128) / 20, pd = LN[i * 4 + 1] / 40, lsd = (LN[i * 4 + 2] - 128) / 20, u = LN[i * 4 + 3] / 255;
    let b = Math.max(0, Math.min(1, (f - 0.45) / 0.18)) * 235;
    if (rsd < -0.5) b = 254; // wide river: the flock cannot cross, the dog swims
    if (lsd < 0.3) b = 255;
    if (u > 0.3) b = Math.max(b, 200);
    if (ins < 0.5) b = 255;
    const s = world.slope[i]; if (s > 1.05) b = Math.max(b, 220);
    if (rk > 0.75) b = Math.max(b, 110);
    block[i] = b; slope[i] = Math.min(255, s * 170); road[i] = Math.max(0, 255 * (1 - pd / 2.2));
    meadow[i] = 255 * (1 - f) * (1 - rk * 0.75) * (rsd < 0 || lsd < 0 ? 0 : 1);
  }
  // wide rivers: dilate the blocked core by one unit, then open the bridges
  const core = block.slice();
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; const rsd = (LN[i * 4] - 128) / 20; if (rsd < 0.0 && (core[i - 1] === 254 || core[i + 1] === 254 || core[i - W] === 254 || core[i + W] === 254)) block[i] = Math.max(block[i], 254); }
  for (const b of meta.bridges) for (let y = Math.floor(b.y - 3); y <= b.y + 3; y++) for (let x = Math.floor(b.x - 3); x <= b.x + 3; x++) {
    const dx = x + 0.5 - b.x, dy = y + 0.5 - b.y, al = Math.abs(dx * Math.cos(b.dir) + dy * Math.sin(b.dir));
    if (al < 0.9 && Math.hypot(dx, dy) < 3.2) block[y * W + x] = Math.min(block[y * W + x], 20);
  }
  const start = lowlands[0];
  sim.postMessage({ type: 'init', W, H, block, slope, road, meadow, n: NSHEEP, sx: start.x - 2, sy: start.y + 1 }, [block.buffer, slope.buffer, road.buffer, meadow.buffer]);
}
const SNAP = 8;
let prev = new Float32Array(NSHEEP * SNAP + 16), curr = new Float32Array(NSHEEP * SNAP + 16), haveSnap = 0, snapT = 0;
let arrivedFlag = false;
sim.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'snap') {
    const t = prev; prev = curr; curr = t; curr.set(m.buf); snapT = performance.now(); haveSnap++;
    if (haveSnap === 1) prev.set(m.buf);
    sim.postMessage({ type: 'recycle', buf: m.buf }, [m.buf.buffer]);
  } else if (m.type === 'grass') renderer.updateGrass(m.g);
  else if (m.type === 'arrived') arrivedFlag = true;
};

// ---------------------------------------------------------------- quest
const route = [pastures[0], lowlands[0], pastures[1], lowlands[1], pastures[3], lowlands[2], pastures[2], lowlands[0]];
let qi = 0, questDest = null, celebrate = 0, celebrateT = 0;
const km = (u) => (u * 56 / 1000).toLocaleString('ca', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
function setQuest(i) {
  qi = i % route.length; questDest = route[qi];
  const up = questDest.season === 'estiu';
  $('#quest .s').textContent = up ? 'Estiu · cap a la muntanya' : 'Tardor · cap a la plana';
  $('#quest .t').textContent = (up ? 'Puja el ramat ' : 'Baixa el ramat ') + (/^(Prats|Prat|Pla|Coma|Pleta)/.test(questDest.name) ? lc(questDest.name) : 'a ' + questDest.name);
  $('#quest').classList.remove('win');
  sim.postMessage({ type: 'dest', dest: { x: questDest.x, y: questDest.y, r: ARRIVE_R } });
}
const lc = (n) => n.replace(/^Prats /, 'als prats ').replace(/^Prat /, 'al prat ').replace(/^Pla /, 'al pla ').replace(/^Coma /, 'a la coma ').replace(/^Pleta /, 'a la pleta ');
setQuest(0);

// ---------------------------------------------------------------- camera
const cam = { x: lowlands[0].x, y: lowlands[0].y, z: 0, zoom: 5, follow: true, tx: 0, ty: 0 };
cam.z = zAt(cam.x, cam.y);
const ZMIN = 0.38, ZMAX = 16;
let vw = innerWidth, vh = innerHeight, dpr = Math.min(devicePixelRatio || 1, 2);
if (vw > 900) cam.zoom = 8.5;
function resize() {
  vw = innerWidth; vh = innerHeight;
  renderer.resize(vw, vh, dpr);
  ov.width = Math.round(vw * Math.min(dpr, 2)); ov.height = Math.round(vh * Math.min(dpr, 2));
}
addEventListener('resize', resize); resize();
function toScreen(x, y, z, out) { out[0] = (x - cam.x) * cam.zoom + vw / 2; out[1] = ((y - cam.y) * TC - (z - cam.z) * TS) * cam.zoom + vh / 2; return out; }
function toWorld(sx, sy) {
  let z = cam.z, x = 0, y = 0;
  for (let k = 0; k < 6; k++) { x = cam.x + (sx - vw / 2) / cam.zoom; const ny = cam.y + ((sy - vh / 2) / cam.zoom + (z - cam.z) * TS) / TC; y = k ? y * 0.4 + ny * 0.6 : ny; z = zAt(x, y); }
  return [x, y];
}
function clampCam() {
  cam.x = Math.max(250, Math.min(1110, cam.x)); cam.y = Math.max(120, Math.min(800, cam.y));
  cam.zoom = Math.max(ZMIN, Math.min(ZMAX, cam.zoom));
}

// ---------------------------------------------------------------- input
const sound = new Sound();
const ptrs = new Map();
let dogTarget = null, dogHeld = false, gesture = null, lastDogSend = 0, hintShown = true;
function sendDog(x, y, held, auto) { if (!auto) intro = false; dogTarget = [x, y]; dogHeld = held; sim.postMessage({ type: 'dog', x, y, held }); }
let intro = !reduced, introT = 0;
function hideHint() { if (hintShown) { hintShown = false; $('#hint').classList.add('hide'); } }
glCanvas.addEventListener('pointerdown', (e) => {
  glCanvas.setPointerCapture(e.pointerId);
  sound.start(); if (!soundTouched) { soundTouched = true; sound.setOn(true); $('#snd').classList.remove('off'); }
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t0: performance.now(), type: e.pointerType, btn: e.button, moved: false, ignore: false });
  if (ptrs.size === 2) {
    for (const p of ptrs.values()) p.ignore = true;
    const [a, b] = [...ptrs.values()];
    gesture = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  }
  if (ptrs.size === 1 && e.pointerType === 'mouse' && e.button !== 0) gesture = { pan: true };
});
glCanvas.addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId);
  if (!p) { // desktop hover: the dog follows the mouse
    if (e.pointerType === 'mouse') { const [x, y] = toWorld(e.clientX, e.clientY); sendDog(x, y, true); cam.follow = true; hideHint(); }
    return;
  }
  p.x = e.clientX; p.y = e.clientY;
  if (Math.hypot(p.x - p.sx, p.y - p.sy) > 8) p.moved = true;
  if (ptrs.size >= 2 && gesture && !gesture.pan) {
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const [wx, wy] = toWorld(gesture.mx, gesture.my);
    cam.zoom *= d / Math.max(1, gesture.d); clampCam();
    const [wx2, wy2] = toWorld(gesture.mx, gesture.my);
    cam.x += wx - wx2; cam.y += wy - wy2;
    cam.x -= (mx - gesture.mx) / cam.zoom; cam.y -= (my - gesture.my) / cam.zoom / TC;
    clampCam(); cam.follow = false;
    gesture.d = d; gesture.mx = mx; gesture.my = my;
    return;
  }
  if (p.ignore) return;
  if (p.type === 'mouse') { // left-drag pans on desktop
    if (p.moved) { cam.x -= e.movementX / cam.zoom; cam.y -= e.movementY / cam.zoom / TC; clampCam(); cam.follow = false; }
    return;
  }
  if (p.moved || performance.now() - p.t0 > 140) { const [x, y] = toWorld(p.x, p.y); sendDog(x, y, true); cam.follow = true; hideHint(); }
});
function endPtr(e) {
  const p = ptrs.get(e.pointerId); if (!p) return;
  ptrs.delete(e.pointerId);
  if (ptrs.size < 2) gesture = null;
  const quick = performance.now() - p.t0 < 320 && !p.moved && !p.ignore;
  if (quick && e.type === 'pointerup') {
    const hit = labelAt(p.x, p.y);
    if (hit) { showInfo(hit); return; }
    if (p.type !== 'mouse' || true) {
      const [x, y] = toWorld(p.x, p.y);
      const far = Math.hypot(x - curr[NSHEEP * SNAP], y - curr[NSHEEP * SNAP + 1]) > 12;
      sendDog(x, y, false); cam.follow = true; hideHint();
      if (far) { sound.whistle(); if (Math.random() < 0.6) setTimeout(() => sound.bark(), 380); }
    }
  } else if (!p.ignore && p.type !== 'mouse' && dogTarget) sendDog(dogTarget[0], dogTarget[1], false);
}
glCanvas.addEventListener('pointerup', endPtr);
glCanvas.addEventListener('pointercancel', endPtr);
glCanvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const [wx, wy] = toWorld(e.clientX, e.clientY);
  cam.zoom *= Math.exp(-e.deltaY * 0.0015); clampCam();
  const [wx2, wy2] = toWorld(e.clientX, e.clientY);
  cam.x += wx - wx2; cam.y += wy - wy2; clampCam();
  if (cam.zoom < 1.2) cam.follow = false;
}, { passive: false });
addEventListener('keydown', (e) => {
  const s = 40 / cam.zoom;
  if (e.key === 'ArrowLeft') cam.x -= s; else if (e.key === 'ArrowRight') cam.x += s;
  else if (e.key === 'ArrowUp') cam.y -= s; else if (e.key === 'ArrowDown') cam.y += s;
  else if (e.key === '+' || e.key === '=') cam.zoom *= 1.2; else if (e.key === '-') cam.zoom /= 1.2;
  else if (e.key === 'f') cam.follow = true; else return;
  if (e.key.startsWith('Arrow')) cam.follow = false; clampCam();
});
document.addEventListener('gesturestart', (e) => e.preventDefault());
let soundTouched = false;
$('#snd').addEventListener('click', () => { sound.start(); soundTouched = true; const on = $('#snd').classList.toggle('off') === false; sound.setOn(on); });

// ---------------------------------------------------------------- labels
const labelBoxes = [];
const tmp = [0, 0];
function drawLabels() {
  const k = Math.min(dpr, 2);
  octx.setTransform(k, 0, 0, k, 0, 0);
  octx.clearRect(0, 0, vw, vh);
  labelBoxes.length = 0;
  const minPr = cam.zoom < 1.6 ? 2 : cam.zoom < 3.2 ? 2 : 1;
  octx.textAlign = 'center'; octx.textBaseline = 'alphabetic'; octx.lineJoin = 'round';
  // destinations (pletes): red lettering; the current one with a pennant arrow when off-screen
  for (const d of allDest) {
    const isQ = d === questDest;
    if (!isQ && cam.zoom < 1.2) continue;
    toScreen(d.x, d.y, zAt(d.x, d.y), tmp);
    const sx = tmp[0], sy = tmp[1] + FOLD_R * TC * cam.zoom + 16;
    octx.font = `italic 600 ${isQ ? 15 : 13}px "Iowan Old Style", Palatino, Georgia, serif`;
    if (sx > -60 && sx < vw + 60 && sy > -20 && sy < vh + 20 && !(sy > vh - 96 && Math.abs(sx - vw / 2) < 260)) {
      octx.strokeStyle = 'rgba(255, 249, 230, 0.95)'; octx.lineWidth = 4; octx.strokeText(d.name, sx, sy);
      octx.fillStyle = isQ ? '#a8382c' : '#7a4a3a'; octx.fillText(d.name, sx, sy);
      const tw = octx.measureText(d.name).width / 2 + 6; labelBoxes.push(Object.assign([sx - tw, sy - 15, sx + tw, sy + 4], { p: { name: d.name, alt: d.alt, desc: d.desc } }));
    }
  }
  const list = labelOrder;
  for (const p of list) {
    if (p.pr < minPr) continue;
    if (p.pr === 1 && cam.zoom < 7.5) continue;
    if (p.pr === 1 && p.kind === 'neighbourhood' && cam.zoom < 10) continue;
    if (p.nearFold) continue;
    const z = zAt(p.x, p.y);
    toScreen(p.x, p.y, z, tmp);
    const lift = (p.pr >= 2 ? 6.2 : 4.6) * cam.zoom;
    const sx = tmp[0], sy = tmp[1] - Math.max(lift, 8) - 2;
    if (sx < -80 || sx > vw + 80 || sy < -20 || sy > vh + 30) continue;
    const size = { 4: 18, 3: 15.5, 2: 13.5, 1: 12 }[p.pr] || 12;
    octx.font = `italic ${p.pr >= 3 ? 600 : 500} ${size}px "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif`;
    const w = octx.measureText(p.name).width + 8, h = size + 4;
    const box = [sx - w / 2, sy - size, sx + w / 2, sy + 4];
    if (sy > vh - 96 && Math.abs(sx - vw / 2) < 240) continue;
    if (labelBoxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
    labelBoxes.push(box); box.p = p;
    octx.strokeStyle = 'rgba(255, 249, 230, 0.92)'; octx.lineWidth = 4; octx.strokeText(p.name, sx, sy);
    octx.fillStyle = p.pr >= 3 ? '#5a2a1e' : '#3d2b23'; octx.fillText(p.name, sx, sy);
    void h;
  }
  if (questDest && !celebrate) {
    toScreen(questDest.x, questDest.y, zAt(questDest.x, questDest.y), tmp);
    const m = 34, sx = tmp[0], sy = tmp[1];
    if (sx < m || sx > vw - m || sy < m + 40 || sy > vh - 110) {
      const cx = vw / 2, cy = vh / 2, dx = sx - cx, dy = sy - cy;
      const s = Math.min((vw / 2 - m) / Math.abs(dx || 1), (vh / 2 - m - 50) / Math.abs(dy || 1));
      const ax = cx + dx * s, ay = cy + dy * s, ang = Math.atan2(dy, dx);
      octx.save(); octx.translate(ax, ay); octx.rotate(ang);
      octx.fillStyle = 'rgba(255, 248, 228, 0.92)'; octx.beginPath(); octx.arc(0, 0, 17, 0, 7); octx.fill();
      octx.fillStyle = '#b8483a'; octx.beginPath(); octx.moveTo(11, 0); octx.lineTo(-6, -8); octx.lineTo(-2, 0); octx.lineTo(-6, 8); octx.closePath(); octx.fill();
      octx.restore();
    }
  }
}
for (const p of meta.places) p.nearFold = p.pr < 3 && keepClear(p.x, p.y, FOLD_R + 2);
const labelOrder = [...meta.places].sort((a, b) => b.pr - a.pr);
function labelAt(x, y) {
  for (const b of labelBoxes) if (x >= b[0] - 6 && x <= b[2] + 6 && y >= b[1] - 8 && y <= b[3] + 8) return b.p;
  return null;
}
let infoTimer = 0;
function showInfo(p) {
  $('#info b').textContent = p.name;
  $('#info span').textContent = p.alt ? `${Math.round(p.alt).toLocaleString('ca')} m` : '';
  const s = (p.desc || '').split(/(?<=\.)\s/)[0];
  $('#info p').textContent = s;
  $('#info').classList.add('show');
  clearTimeout(infoTimer); infoTimer = setTimeout(() => $('#info').classList.remove('show'), 7000);
}

// ---------------------------------------------------------------- sheep sprites, puffs
const KINDNAMES = ['ewe', 'black', 'lamb', 'bell', 'wether'];
const sheepSpr = KINDNAMES.map((k) => [0, 1, 2, 3, 4, 5, 6, 7].map((p) => SP[`sheep_${k}_${p}`]));
const dogSpr = [0, 1, 2, 3, 4, 5, 6].map((k) => SP[`dog_${k}`]);
const dyn = renderer.batch(NSHEEP + 4, true);
const order = new Int32Array(NSHEEP + 1).map((_, i) => i);
const depth = new Float32Array(NSHEEP + 1);
const ix = new Float32Array(NSHEEP + 1), iy = new Float32Array(NSHEEP + 1), iz = new Float32Array(NSHEEP + 1);
const bellPitch = new Float32Array(NSHEEP).map(() => [1320, 1480, 1568, 1760, 1976, 2093, 2349][(Math.random() * 7) | 0] * (0.97 + Math.random() * 0.06));
const PUFFS = 160;
const puffs = renderer.batch(PUFFS, true);
const pf = { x: new Float32Array(PUFFS), y: new Float32Array(PUFFS), z: new Float32Array(PUFFS), vz: new Float32Array(PUFFS), age: new Float32Array(PUFFS), life: new Float32Array(PUFFS), smoke: new Uint8Array(PUFFS), n: 0, next: 0 };
function spawnPuff(x, y, z, smoke) {
  const i = pf.next; pf.next = (pf.next + 1) % PUFFS; pf.n = Math.min(PUFFS, pf.n + 1);
  pf.x[i] = x; pf.y[i] = y; pf.z[i] = z; pf.vz[i] = smoke ? 1.2 : 0.25; pf.age[i] = 0; pf.life[i] = smoke ? 4.5 : 1.3; pf.smoke[i] = smoke ? 1 : 0;
}

// ---------------------------------------------------------------- frame loop
let last = performance.now(), running = true, firstFrame = true, frameN = 0, slowFrames = 0;
renderer.motion = reduced ? 0 : 1;
function frame(now) {
  if (!running) return;
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now; frameN++;
  renderer.time += dt;
  if (!haveSnap) return;
  const a = Math.max(0, Math.min(1, (now - snapT) / (1000 / 30)));
  const N = NSHEEP;
  // interpolate positions
  for (let i = 0; i <= N; i++) {
    const o = i * SNAP;
    ix[i] = prev[o] + (curr[o] - prev[o]) * a; iy[i] = prev[o + 1] + (curr[o + 1] - prev[o + 1]) * a;
    iz[i] = zAt(ix[i], iy[i]); depth[i] = iy[i] * TS + iz[i] * TC;
  }
  // insertion sort by depth (nearly sorted between frames)
  for (let i = 1; i <= N; i++) { const v = order[i], d = depth[v]; let j = i - 1; while (j >= 0 && depth[order[j]] > d) { order[j + 1] = order[j]; j--; } order[j + 1] = v; }
  let moving = 0;
  for (let k = 0; k <= N; k++) {
    const i = order[k], o = i * SNAP;
    if (i === N) { // dog
      const pose = curr[o + 3] | 0;
      put(dyn.data, k, ix[i], iy[i], iz[i], 0, dogSpr[pose] || dogSpr[4], curr[o + 2], 1, 1, 3);
      if (curr[o + 4] > 9 && Math.random() < dt * 6 && (pathD(ix[i], iy[i]) < 0.6 || rockAt(ix[i], iy[i]) > 0.4)) spawnPuff(ix[i] - curr[o + 2] * 0.8, iy[i], iz[i], false);
      continue;
    }
    const kind = curr[o + 5] | 0, pose = curr[o + 3] | 0, sp = curr[o + 4];
    put(dyn.data, k, ix[i], iy[i], iz[i], 0, sheepSpr[kind][pose], curr[o + 2], kind === 1 ? 1 : 0.97 + (i % 7) * 0.008, 1, 2.2);
    if (sp > 0.6) moving++;
    if (sp > 3.2 && Math.random() < dt * 0.9 && (pathD(ix[i], iy[i]) < 0.55 || rockAt(ix[i], iy[i]) > 0.45)) spawnPuff(ix[i] - curr[o + 2] * 0.9, iy[i] + 0.2, iz[i], false);
  }
  renderer.upload(dyn, N + 1);
  // bells
  if (sound.ready) {
    const dogo = N * SNAP; const near = Math.max(0.15, Math.min(1, cam.zoom / 4));
    const rate = (moving * 0.05 + 0.25) * near;
    let hits = 0;
    while (Math.random() < rate * dt && hits++ < 2) {
      const i = (Math.random() * N) | 0, o = i * SNAP, kind = curr[o + 5] | 0;
      if (kind !== 3 && kind !== 4 && Math.random() < 0.8) continue;
      toScreen(ix[i], iy[i], iz[i], tmp);
      const pan = (tmp[0] - vw / 2) / vw * 1.4;
      const vol = (0.05 + Math.min(0.08, curr[o + 4] * 0.02)) * near;
      if (kind === 4) sound.bell(740, vol * 1.6, pan, true); else sound.bell(bellPitch[i], vol, pan, false);
    }
    void dogo;
  }
  // puffs and chimney smoke
  if (celebrate > 0) { celebrateT += dt; const h = huts.find((h) => h.d === questDest); if (h && Math.random() < dt * 2.2) spawnPuff(h.x + 0.55, h.y - 0.2, zAt(h.x, h.y) + 3.6 / TS * 0.95, true); }
  let np = 0;
  for (let i = 0; i < pf.n; i++) {
    pf.age[i] += dt; if (pf.age[i] > pf.life[i]) continue;
    const t = pf.age[i] / pf.life[i];
    pf.z[i] += pf.vz[i] * dt; if (pf.smoke[i]) { pf.x[i] += dt * 0.5; pf.y[i] -= dt * 0.15; }
    const s = pf.smoke[i] ? SP.smoke : SP.dust, grow = 0.6 + t * (pf.smoke[i] ? 2.2 : 1.2);
    const o = np * FLOATS;
    put(puffs.data, np, pf.x[i], pf.y[i], pf.z[i], 0, s, 1, 1, (1 - t) * (pf.smoke[i] ? 0.85 : 0.7) * Math.min(1, t * 8), 0);
    puffs.data[o + 8] *= grow; puffs.data[o + 9] *= grow; np++;
  }
  renderer.upload(puffs, np);
  // camera follow: flock centre leaning toward the dog
  const so = N * SNAP;
  const fcx = curr[so + 5], fcy = curr[so + 6], dogx = ix[N], dogy = iy[N];
  if (cam.follow) {
    const wd = Math.hypot(dogx - fcx, dogy - fcy) > 45 ? 0.12 : 0.3, tx = fcx * (1 - wd) + dogx * wd, ty = fcy * (1 - wd) + dogy * wd;
    const k = 1 - Math.exp(-dt * (reduced ? 6 : 1.6) * (ptrs.size ? 0.45 : 1));
    cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k; clampCam();
  }
  cam.z += (zAt(cam.x, cam.y) - cam.z) * (1 - Math.exp(-dt * 3));
  // a little opening: the dog gathers the flock in a wide arc, then lies down
  if (intro && haveSnap > 3) {
    introT += dt;
    if (introT > 1.2 && introT < 9.5 && frameN % 6 === 0) {
      const u = Math.min(1, (introT - 1.2) / 7.5), ang = 0.55 + u * 2.1, rad = curr[so + 7] + 6;
      sendDog(fcx + Math.cos(ang) * rad * 1.15, fcy + Math.sin(ang) * rad * 0.95, false, true);
    }
    if (introT >= 9.5) intro = false;
  }
  // quest progress & celebration
  if (arrivedFlag && !celebrate) {
    arrivedFlag = false; celebrate = 1; celebrateT = 0;
    $('#quest').classList.add('win');
    $('#quest .s').textContent = questDest.season === 'estiu' ? 'Estiu' : 'Tardor';
    $('#quest .t').textContent = `El ramat ja pastura ${/^(Prats|Prat|Pla|Coma|Pleta)/.test(questDest.name) ? lc(questDest.name) : 'a ' + questDest.name}`;
    $('#quest .d').textContent = 'Ben fet, pastor.';
    sound.chord();
  }
  if (celebrate) {
    renderer.gold += (Math.min(1, celebrateT < 9 ? 0.85 : 0) - renderer.gold) * (1 - Math.exp(-dt * 0.9));
    if (celebrateT > 13) { celebrate = 0; setQuest(qi + 1); }
  } else {
    renderer.gold += (0 - renderer.gold) * (1 - Math.exp(-dt * 0.6));
    if (frameN % 20 === 0 && questDest) {
      const d = Math.hypot(fcx - questDest.x, fcy - questDest.y);
      const inD = curr[so + 8];
      $('#quest .d').textContent = inD > 0.05 ? `${Math.round(inD * 100)} % del ramat ja hi és` : `a ${km(d)} km · ${Math.round(questDest.alt).toLocaleString('ca')} m`;
    }
  }
  // adaptive resolution
  if (frameN > 30 && frameN < 400) { if (dt > 0.026) slowFrames++; if (slowFrames > 60 && dpr > 1.1) { dpr = Math.max(1, dpr * 0.8); slowFrames = 0; resize(); } }
  { // cull by rows: only what can be on screen (conservative for the relief)
    const m = 40 / cam.zoom;
    const yMin = cam.y + (-vh / 2 / cam.zoom - m + (-6 - cam.z) * TS) / TC - 2;
    const yMax = cam.y + (vh / 2 / cam.zoom + m + (62 - cam.z) * TS) / TC + 8;
    const b0 = Math.max(0, Math.floor(yMin / BAND)), b1 = Math.min(NB, Math.floor(yMax / BAND) + 1);
    renderer.range(staticBatch, bandStart[b0], bandStart[b1] - bandStart[b0]);
    renderer.rows = [Math.floor(yMin / MESH) - 1, Math.ceil(yMax / MESH) + 1];
  }
  renderer.draw(cam, [staticBatch, dyn], puffs);
  drawLabels();
  if (firstFrame) {
    firstFrame = false;
    $('#load').classList.add('hide');
    requestAnimationFrame(() => requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; }));
    setTimeout(hideHint, 9000);
  }
}
loadBar.style.width = '100%';
requestAnimationFrame(frame);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { running = false; sim.postMessage({ type: 'pause' }); if (sound.ctx) sound.ctx.suspend(); }
  else { running = true; last = performance.now(); sim.postMessage({ type: 'resume' }); if (sound.ctx && sound.on) sound.ctx.resume(); requestAnimationFrame(frame); }
});
// testing hooks
window.__ramat = {
  target: () => dogTarget, cam, warp: (x, y) => sim.postMessage({ type: 'warp', x, y }), dest: () => questDest, route, setQuest,
  aroused: () => { let n = 0; for (let i = 0; i < NSHEEP; i++) if (curr[i * SNAP + 6] > 0.12) n++; return n; },
  sheep: () => { const a = []; for (let i = 0; i < NSHEEP; i++) a.push([curr[i * SNAP], curr[i * SNAP + 1]]); return a; },
  faces: () => { let n = 0; for (let i = 0; i < NSHEEP; i++) if (curr[i * SNAP + 2] < 0) n++; return n; },
  state: () => ({ cx: curr[NSHEEP * SNAP + 5], cy: curr[NSHEEP * SNAP + 6], r: curr[NSHEEP * SNAP + 7], inDest: curr[NSHEEP * SNAP + 8], dog: [curr[NSHEEP * SNAP], curr[NSHEEP * SNAP + 1]], tick: curr[NSHEEP * SNAP + 9] }),
  toScreen: (x, y) => toScreen(x, y, zAt(x, y), [0, 0]), toWorld, sendDog, labels: () => labelBoxes.map((b) => [b.p.name, Math.round((b[0] + b[2]) / 2), Math.round((b[1] + b[3]) / 2)]),
};
