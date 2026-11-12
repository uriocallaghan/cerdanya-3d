// Globus de neu — the Cerdanya in a glass snow globe on a sunny windowsill.
import * as THREE from './vendor/three.module.min.js';
import { paintBackdrop, paintWood, paintPlaque } from './textures.js';
import { loadData, makeField, buildTerrain, buildProps } from './miniature.js';
import { sharedUniforms, backdropMaterial, tableMaterial, woodMaterial, brassMaterial, quadMaterial, glassMaterial, innerSkyMaterial, IOR } from './shaders.js';
import { Weather } from './particles.js';

const BASE = new URL('./', import.meta.url).href;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;
const $ = (s) => document.querySelector(s);
const canvas = $('#c');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // every shader paints directly in display space
const DPR = Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(DPR);
renderer.setClearColor(0xe8dcc6, 1);

const shared = sharedUniforms();
const sceneA = new THREE.Scene(), sceneB = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, 1, 0.03, 60);
const TABLE_Y = -1.12;

// ---------- room ----------
const tex = (c, rep = false) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
const ARC = 3.8, WALL_R = 4.5, WALL_H = 8;
const backTex = tex(paintBackdrop(2048, 960)); backTex.generateMipmaps = true; backTex.minFilter = THREE.LinearMipmapLinearFilter;
const backdrop = new THREE.Mesh(new THREE.CylinderGeometry(WALL_R, WALL_R, WALL_H, 96, 1, true, Math.PI - ARC / 2, ARC), backdropMaterial(backTex));
backdrop.position.y = TABLE_Y + WALL_H / 2;
sceneA.add(backdrop);
const sillTex = tex(paintWood(1024, 512, 'sill'), true);
const tableMat = tableMaterial(sillTex, shared);
const table = new THREE.Mesh(new THREE.PlaneGeometry(26, 16), tableMat);
table.rotation.x = -Math.PI / 2; table.position.set(0, TABLE_Y, 3.5);
sceneA.add(table);

// ---------- the globe rig (pivot at the base's foot so a shake rocks it) ----------
function rig(scene) { const pivot = new THREE.Group(); pivot.position.y = TABLE_Y; const inner = new THREE.Group(); inner.position.y = -TABLE_Y; pivot.add(inner); scene.add(pivot); return { pivot, inner }; }
const A = rig(sceneA), B = rig(sceneB);

// turned wooden base
const prof = [[0.0, -1.12], [0.86, -1.12], [0.92, -1.115], [0.952, -1.097], [0.965, -1.072], [0.96, -1.045], [0.942, -1.024], [0.91, -1.009], [0.89, -0.996],
  [0.886, -0.975], [0.878, -0.90], [0.868, -0.82], [0.858, -0.745],
  [0.874, -0.728], [0.886, -0.706], [0.881, -0.684], [0.864, -0.670],
  [0.85, -0.652], [0.842, -0.615], [0.84, -0.578], [0.83, -0.562], [0.80, -0.556], [0.72, -0.57], [0.0, -0.59]].map(([r, y]) => new THREE.Vector2(r, y));
const baseGeo = new THREE.LatheGeometry(prof, 128);
const baseMat = woodMaterial(tex(paintWood(1024, 512, 'base'), true), shared);
const plaqueMat = brassMaterial(tex(paintPlaque('LA CERDANYA')), shared);
function plaqueGeo() {
  const y0 = -0.950, y1 = -0.785, half = 0.47, SEGX = 32;
  const rAt = (y) => 0.886 + ((y + 0.975) / (-0.745 + 0.975)) * (0.858 - 0.886) + 0.006;
  const pos = [], nor = [], uv = [], idx = [];
  for (let j = 0; j <= 1; j++) for (let i = 0; i <= SEGX; i++) {
    const a = -half + (i / SEGX) * 2 * half, y = j ? y1 : y0, r = rAt(y);
    pos.push(r * Math.sin(a), y, r * Math.cos(a)); const n = new THREE.Vector3(Math.sin(a), 0.17, Math.cos(a)).normalize(); nor.push(n.x, n.y, n.z); uv.push(i / SEGX, j);
  }
  for (let i = 0; i < SEGX; i++) { const a = i, b = i + 1, c = i + SEGX + 1, d = i + SEGX + 2; idx.push(a, b, d, a, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
}
const pGeo = plaqueGeo();
for (const R of [A, B]) {
  R.inner.add(new THREE.Mesh(baseGeo, baseMat));
  const p = new THREE.Mesh(pGeo, plaqueMat); p.renderOrder = 2; R.inner.add(p);
}

// the far side of the water shows the window view
const innerSkyMat = innerSkyMaterial(backTex, { R: WALL_R, start: Math.PI - ARC / 2, arc: ARC, y0: TABLE_Y, h: WALL_H });
const innerSky = new THREE.Mesh(new THREE.SphereGeometry(0.975, 64, 40), innerSkyMat);
A.inner.add(innerSky);

// render target holding everything except the glass
const rt = new THREE.WebGLRenderTarget(4, 4, { samples: DPR >= 1.75 ? 2 : 4, depthBuffer: true });
rt.texture.colorSpace = THREE.NoColorSpace; rt.texture.generateMipmaps = false;
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), quadMaterial(rt.texture)); quad.frustumCulled = false; quad.renderOrder = -10;
sceneB.add(quad);
const glassMat = glassMaterial(rt.texture, shared);
const glass = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96), glassMat);
B.inner.add(glass);
// base drawn after the glass in pass B, so its collar sits in front of the glass
B.inner.children.forEach((m) => { if (m !== glass) m.renderOrder = 3; });

// ---------- state ----------
const cam = { az: -0.24, el: 0.40, dist: 8, px: 0, pz: 0 }, tg = { ...cam };
let dFit = 8; const D_MIN = 1.5;
let W = 1, H = 1;
let weather = null, villages = [], field = null;
let season = 0, seasonFrom = new THREE.Vector3(1, 0, 0), seasonT = 1;
const wob = { t0: -10, dx: 0, dz: 0, amp: 0 };
let running = false, last = 0, firstFrame = true, needLabels = true;

function zoomT() { return Math.max(0, Math.min(1, (dFit - cam.dist) / (dFit - D_MIN))); }
function resize() {
  W = window.innerWidth; H = window.innerHeight;
  renderer.setSize(W, H, false);
  rt.setSize(Math.round(W * DPR), Math.round(H * DPR));
  camera.aspect = W / H; camera.updateProjectionMatrix();
  const old = dFit;
  fitView();
  const z = Math.max(0, Math.min(1, (old - tg.dist) / (old - D_MIN)));
  tg.dist = cam.dist = dFit - z * (dFit - D_MIN);
  needLabels = true; kick();
}

// find the distance (and target height) that frames globe + base between the header and the footer
let fitY = -0.06; const _T = new THREE.Vector3();
const FIT_PTS = [[0, 1.0, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0.97, -1.12, 0], [-0.97, -1.12, 0], [0, -1.12, 0.97], [0, -1.12, -0.97], [0.68, -1.12, 0.68], [-0.68, -1.12, 0.68]].map((p) => new THREE.Vector3(...p));
function frameAt(d, ty, box) {
  const ce = Math.cos(cam.el);
  camera.position.set(d * Math.sin(cam.az) * ce, ty + d * Math.sin(cam.el), d * Math.cos(cam.az) * ce);
  camera.lookAt(0, ty, 0); camera.updateMatrixWorld();
  box[0] = box[1] = Infinity; box[2] = box[3] = -Infinity;
  for (const p of FIT_PTS) { _v5.copy(p).project(camera); const x = (_v5.x * 0.5 + 0.5) * W, y = (-_v5.y * 0.5 + 0.5) * H; box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
}
function fitView() {
  const top = H > W ? 78 : 64, bot = H > W ? 150 : 92, side = W < 500 ? 6 : 24, box = [0, 0, 0, 0];
  const saveEl = cam.el, saveAz = cam.az; cam.el = 0.40; cam.az = -0.24;
  let lo = 1.6, hi = 40, ty = -0.06;
  for (let it = 0; it < 26; it++) {
    const d = (lo + hi) / 2;
    let y = -0.06;
    for (let k = 0; k < 5; k++) { frameAt(d, y, box); const free = (H - bot - top) - (box[3] - box[1]), want = top + free * 0.6 + (box[3] - box[1]) / 2, cur = (box[1] + box[3]) / 2; y -= (cur - want) * (2 * d * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / H); }
    frameAt(d, y, box);
    if (box[0] >= side && box[2] <= W - side && box[1] >= top && box[3] <= H - bot) { hi = d; ty = y; } else lo = d;
  }
  dFit = hi; fitY = ty; cam.el = saveEl; cam.az = saveAz;
}
function placeCamera() {
  const z = zoomT();
  const T = _T.set(cam.px * z, THREE.MathUtils.lerp(fitY, -0.30, z), cam.pz * z);
  const ce = Math.cos(cam.el);
  camera.position.set(T.x + cam.dist * Math.sin(cam.az) * ce, T.y + cam.dist * Math.sin(cam.el), T.z + cam.dist * Math.cos(cam.az) * ce);
  // never inside the glass
  const C = A.inner.getWorldPosition(_v1); const d = camera.position.distanceTo(C);
  if (d < 1.22) camera.position.sub(C).multiplyScalar(1.22 / d).add(C);
  camera.lookAt(T);
  camera.updateMatrixWorld();
}

// ---------- refraction mapping (mirrors the glass shader, green channel) ----------
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3(), _v5 = new THREE.Vector3();
const _C = new THREE.Vector3(), _v6 = new THREE.Vector3(), _w = new THREE.Vector3(), _camL = new THREE.Vector3();
function refract(I, N, eta, out) { const c = I.dot(N), k = 1 - eta * eta * (1 - c * c); if (k < 0) return null; return out.copy(I).multiplyScalar(eta).addScaledVector(N, -(eta * c + Math.sqrt(k))); }
function forward(sx, sy, out) {
  // screen px -> the screen px whose straight render is seen there through the water
  const O = camera.position;
  const dir = _v1.set((sx / W) * 2 - 1, -(sy / H) * 2 + 1, 0.5).unproject(camera).sub(O).normalize();
  const oc = _v2.copy(O).sub(_C); const b = oc.dot(dir), c = oc.lengthSq() - 1; const disc = b * b - c; if (disc < 0) return null;
  const t = -b - Math.sqrt(disc); const P = _v3.copy(O).addScaledVector(dir, t); const N = _v4.copy(P).sub(_C).normalize();
  const d = refract(dir, N, 1 / IOR[1], _v5); if (!d) return null;
  const F = _v2.copy(_C).sub(O).normalize(); const tt = Math.max(0, _v6.copy(_C).sub(P).dot(F) / Math.max(0.08, d.dot(F)));
  P.addScaledVector(d, tt).project(camera);
  out[0] = (P.x * 0.5 + 0.5) * W; out[1] = (-P.y * 0.5 + 0.5) * H; return out;
}
const _f = [0, 0], _s = [0, 0];
function seenAt(world, out) {
  // where on screen a point inside the water appears (inverse of forward(), fixed-point iteration)
  _v1.copy(world).project(camera); const tx = (_v1.x * 0.5 + 0.5) * W, ty = (-_v1.y * 0.5 + 0.5) * H;
  _C.project(camera); const cx = (_C.x * 0.5 + 0.5) * W, cy = (-_C.y * 0.5 + 0.5) * H; A.inner.getWorldPosition(_C);
  let sx = tx, sy = ty;
  for (let k = 0; k < 10; k++) {
    if (!forward(sx, sy, _f)) { sx = cx + (sx - cx) * 0.95; sy = cy + (sy - cy) * 0.95; continue; }
    const ex = tx - _f[0], ey = ty - _f[1]; sx += ex; sy += ey;
    if (ex * ex + ey * ey < 0.2) break;
  }
  if (!forward(sx, sy, _f)) return null;
  out[0] = sx; out[1] = sy; return out;
}

// ---------- labels ----------
const labelsEl = $('#labels');
const els = new Map();
function labelEl(v) {
  let e = els.get(v); if (e) return e;
  e = document.createElement('div'); e.className = 'lbl p' + v.p; e.innerHTML = `<span>${v.n}</span>`; labelsEl.appendChild(e); els.set(v, e);
  e._w = 0; return e;
}
const placed = [];
let selected = null;
function occluded(v, camLocal) {
  const dx = camLocal.x - v.x, dy = camLocal.y - (v.y + 0.006), dz = camLocal.z - v.z; const L = Math.hypot(dx, dy, dz);
  for (let k = 1; k <= 26; k++) {
    const t = (k / 26) ** 1.6 * Math.min(L, 1.6);
    const x = v.x + (dx / L) * t, y = v.y + 0.006 + (dy / L) * t, z = v.z + (dz / L) * t;
    if (y > -0.05) break;
    if (Math.hypot(x, z) < 0.88 && field.heightAt(x, z) > y + 0.002) return true;
  }
  return false;
}
function updateLabels() {
  if (!field) return;
  const z = zoomT();
  const minP = z < 0.3 ? 3 : z < 0.78 ? 2 : 1;
  const fs = 10.5 + z * 3;
  labelsEl.style.setProperty('--fs', fs + 'px');
  const shaking = performance.now() / 1000 - wob.t0 < 0.9;
  placed.length = 0;
  const camLocal = A.inner.worldToLocal(_camL.copy(camera.position));
  A.inner.getWorldPosition(_C);
  for (const v of villages) {
    const e = els.get(v);
    let show = false;
    if (v.p >= minP && !shaking) {
      const w = A.inner.localToWorld(_w.set(v.x, v.y + 0.006, v.z));
      const s = seenAt(w, _s);
      if (s && s[0] > 8 && s[0] < W - 8 && s[1] > 60 && s[1] < H - 70 && !occluded(v, camLocal)) {
        const el = labelEl(v);
        const tw = v.n.length * fs * 0.56 + 14, th = fs + 9;
        const box = [s[0] - tw / 2, s[1] - th - 7, s[0] + tw / 2, s[1] - 7];
        if (box[0] > 4 && box[2] < W - 4 && !placed.some((b) => box[0] < b[2] + 6 && box[2] > b[0] - 6 && box[1] < b[3] + 5 && box[3] > b[1] - 5)) {
          placed.push(box); box.v = v; box.x = s[0]; box.y = s[1];
          el.style.transform = `translate(${s[0].toFixed(1)}px, ${s[1].toFixed(1)}px)`;
          show = true;
        }
      }
    }
    if (e || show) { const el = labelEl(v); el.classList.toggle('on', show); el.classList.toggle('sel', v === selected && show); }
  }
  needLabels = false;
}

// ---------- info card ----------
const card = $('#card');
const fmtAlt = (a) => (a >= 1000 ? `${Math.floor(a / 1000)}.${String(Math.round(a) % 1000).padStart(3, '0')}` : String(Math.round(a))) + ' m';
function showCard(v) {
  selected = v;
  card.querySelector('.nm').textContent = v.n;
  card.querySelector('.alt').textContent = fmtAlt(v.a);
  card.querySelector('p').textContent = v.d || '';
  card.classList.add('on'); needLabels = true; kick();
}
function hideCard() { if (!selected) return; selected = null; card.classList.remove('on'); needLabels = true; kick(); }
card.addEventListener('click', hideCard);

// ---------- shaking ----------
function shake(dx, dy, dz, strength = 1) {
  if (!weather) return;
  strength = Math.min(1.6, strength) * (reduced ? 0.6 : 1);
  const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
  weather.shake(dx, dy, dz, strength);
  if (!reduced) { const h = Math.hypot(dx, dz); wob.t0 = performance.now() / 1000; wob.dx = h > 0.2 ? dx / h : Math.random() - 0.5; wob.dz = h > 0.2 ? dz / h : Math.random() - 0.5; wob.amp = 0.075 * strength; }
  hideHint(); kick();
}
function shakeScreen(sx, sy, strength) {
  // a screen-space direction -> world direction (camera right / up)
  const r = _v1.setFromMatrixColumn(camera.matrixWorld, 0), u = _v2.setFromMatrixColumn(camera.matrixWorld, 1);
  shake(r.x * sx - u.x * sy, r.y * sx - u.y * sy, r.z * sx - u.z * sy, strength);
}
function updateWobble(now) {
  const t = now - wob.t0;
  const e = Math.exp(-t / 0.3);
  if (e < 0.004) { A.pivot.quaternion.identity(); B.pivot.quaternion.identity(); return false; }
  const ang = wob.amp * e * Math.sin(t * Math.PI * 2 * 2.3);
  _v1.set(wob.dz, 0, -wob.dx).normalize();
  A.pivot.quaternion.setFromAxisAngle(_v1, -ang); B.pivot.quaternion.copy(A.pivot.quaternion);
  return true;
}

// ---------- seasons ----------
const seasonBtns = [...document.querySelectorAll('#seasons button')];
function setSeason(s, withShake = true) {
  if (!weather) return;
  if (s === season && !withShake) return;
  seasonFrom.copy(shared.uSeason.value); seasonT = 0; season = s;
  seasonBtns.forEach((b, i) => b.setAttribute('aria-pressed', i === s ? 'true' : 'false'));
  weather.setSeason(s, performance.now() / 1000);
  if (withShake) shakeScreen((Math.random() - 0.5) * 0.6, -1, 0.85);
  kick();
}
seasonBtns.forEach((b, i) => b.addEventListener('click', () => setSeason(i)));
function updateSeason(dt) {
  if (seasonT >= 1) return false;
  seasonT = Math.min(1, seasonT + dt / 1.6);
  const k = seasonT * seasonT * (3 - 2 * seasonT);
  const to = [season === 0 ? 1 : 0, season === 1 ? 1 : 0, season === 2 ? 1 : 0];
  shared.uSeason.value.set(seasonFrom.x + (to[0] - seasonFrom.x) * k, seasonFrom.y + (to[1] - seasonFrom.y) * k, seasonFrom.z + (to[2] - seasonFrom.z) * k);
  return true;
}

// ---------- input ----------
const ptrs = new Map();
let gesture = null, pinch = null, lastTap = { t: 0, x: 0, y: 0 };
canvas.addEventListener('pointerdown', (e) => {
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 1) gesture = { t: performance.now(), x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, az: tg.az, el: tg.el, moved: 0, button: e.button, pan: e.button === 2 || e.shiftKey };
  if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: tg.dist, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    gesture = null;
  }
});
canvas.addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  p.x = e.clientX; p.y = e.clientY;
  if (pinch && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    tg.dist = THREE.MathUtils.clamp(pinch.dist * (pinch.d / Math.max(10, d)), D_MIN, dFit * 1.12);
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    pan(mx - pinch.mx, my - pinch.my); pinch.mx = mx; pinch.my = my;
    kick(); return;
  }
  if (!gesture) return;
  const dx = e.clientX - gesture.lx, dy = e.clientY - gesture.ly; gesture.lx = e.clientX; gesture.ly = e.clientY;
  gesture.moved += Math.abs(dx) + Math.abs(dy);
  if (gesture.pan) pan(dx, dy);
  else { tg.az = THREE.MathUtils.clamp(tg.az - dx * 0.0062, -1.05, 1.05); tg.el = THREE.MathUtils.clamp(tg.el + dy * 0.0045, 0.05, 0.85); }
  kick();
});
function pan(dx, dy) {
  const z = zoomT(); if (z < 0.05) return;
  const k = cam.dist * 0.0016 / z;
  const ca = Math.cos(cam.az), sa = Math.sin(cam.az);
  tg.px -= (dx * ca + dy * sa) * k; tg.pz -= (-dx * sa + dy * ca) * k;
  const l = Math.hypot(tg.px, tg.pz); if (l > 0.55) { tg.px *= 0.55 / l; tg.pz *= 0.55 / l; }
}
function endPointer(e) {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (ptrs.size < 2) pinch = null;
  if (!gesture || ptrs.size) { if (!ptrs.size) gesture = null; return; }
  const g = gesture; gesture = null;
  const now = performance.now(), dur = now - g.t;
  const dx = e.clientX - g.x, dy = e.clientY - g.y, dist = Math.hypot(dx, dy);
  if (!g.pan && dur < 450 && dist > 50 && dist / dur > 0.5) {
    // a quick flick shakes the globe in that direction (and undoes the little orbit it caused)
    tg.az = g.az; tg.el = g.el;
    shakeScreen(dx / dist, dy / dist, Math.min(1.5, 0.6 + (dist / dur) * 0.5));
    return;
  }
  if (g.moved < 10 && dur < 350) {
    if (now - lastTap.t < 330 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
      lastTap.t = 0; shakeScreen((Math.random() - 0.5) * 0.5, -1, 1.1); return;
    }
    lastTap = { t: now, x: e.clientX, y: e.clientY };
    tap(e.clientX, e.clientY);
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => { e.preventDefault(); tg.dist = THREE.MathUtils.clamp(tg.dist * Math.exp(e.deltaY * 0.0012), D_MIN, dFit * 1.12); kick(); }, { passive: false });
canvas.addEventListener('dblclick', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.key === 's') { e.preventDefault(); shakeScreen((Math.random() - 0.5) * 0.6, -1, 1); }
  if (e.key === '1' || e.key === '2' || e.key === '3') setSeason(+e.key - 1);
  if (e.key === 'Escape') hideCard();
});
function tap(x, y) {
  let best = null, bd = 34 * 34;
  for (const b of placed) {
    const inBox = x >= b[0] - 4 && x <= b[2] + 4 && y >= b[1] - 4 && y <= b[3] + 10;
    const d = inBox ? 0 : (b.x - x) ** 2 + (b.y - y) ** 2;
    if (d < bd) { bd = d; best = b.v; }
  }
  if (best) showCard(best); else hideCard();
}

// device motion: shake the phone
const motionBtn = $('#motion');
if (coarse && 'DeviceMotionEvent' in window) {
  motionBtn.hidden = false;
  motionBtn.addEventListener('click', async () => {
    try {
      if (typeof DeviceMotionEvent.requestPermission === 'function') { const r = await DeviceMotionEvent.requestPermission(); if (r !== 'granted') { motionBtn.textContent = 'Sense permís de moviment'; return; } }
      let g = null, lastShake = 0;
      window.addEventListener('devicemotion', (ev) => {
        let a = ev.acceleration;
        let ax, ay, az;
        if (a && a.x != null) { ax = a.x; ay = a.y; az = a.z; }
        else { const ig = ev.accelerationIncludingGravity; if (!ig || ig.x == null) return; if (!g) g = [ig.x, ig.y, ig.z]; g[0] += (ig.x - g[0]) * 0.1; g[1] += (ig.y - g[1]) * 0.1; g[2] += (ig.z - g[2]) * 0.1; ax = ig.x - g[0]; ay = ig.y - g[1]; az = ig.z - g[2]; }
        const m = Math.hypot(ax, ay, az), now = performance.now();
        if (m > 11 && now - lastShake > 280) {
          lastShake = now;
          const r = _v1.setFromMatrixColumn(camera.matrixWorld, 0).clone(), u = _v2.setFromMatrixColumn(camera.matrixWorld, 1).clone(), f = _v3.setFromMatrixColumn(camera.matrixWorld, 2).clone();
          const d = r.multiplyScalar(ax).add(u.multiplyScalar(ay)).add(f.multiplyScalar(az));
          shake(d.x, d.y, d.z, Math.min(1.6, m / 16));
        }
      });
      motionBtn.textContent = 'Sacseja el mòbil!';
      setTimeout(() => motionBtn.classList.add('gone'), 2200);
    } catch { motionBtn.textContent = 'El moviment no està disponible'; }
  });
}

// hint
const hint = $('#hint');
hint.textContent = coarse ? 'Arrossega per girar · pessiga per mirar-hi a dins · doble toc o cop ràpid per sacsejar' : 'Arrossega per girar · roda per acostar-t’hi · doble clic o espai per sacsejar';
let hintGone = false;
function hideHint() { if (hintGone) return; hintGone = true; setTimeout(() => hint.classList.add('gone'), 2500); }

// ---------- loop ----------
function kick() { if (running || !weather) return; running = true; last = performance.now(); requestAnimationFrame(frame); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });
let skip = 0;
function frame(nowMs) {
  if (document.hidden) { running = false; return; }
  // only gentle settling left: 30 fps is plenty and saves battery
  if (weather.calm && !gesture && !pinch && Math.abs(tg.dist - cam.dist) < 1e-3 && Math.abs(tg.az - cam.az) < 1e-3 && Math.abs(tg.el - cam.el) < 1e-3 && seasonT >= 1 && (++skip & 1)) { requestAnimationFrame(frame); return; }
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - last) / 1000)); last = nowMs;
  const now = nowMs / 1000;
  let busy = false;
  const k = 1 - Math.exp(-dt * 9);
  for (const key of ['az', 'el', 'dist', 'px', 'pz']) { const d = tg[key] - cam[key]; if (Math.abs(d) > 1e-4) { cam[key] += d * k; busy = true; } else cam[key] = tg[key]; }
  if (busy) needLabels = true;
  const simBusy = weather.step(dt, now);
  const wobBusy = updateWobble(now);
  const seaBusy = updateSeason(dt);
  render();
  if (needLabels || wobBusy || (now - wob.t0 < 1.2)) updateLabels();
  if (firstFrame) { firstFrame = false; requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; }); }
  if (busy || simBusy || wobBusy || seaBusy || now - wob.t0 < 1.2) requestAnimationFrame(frame);
  else { running = false; updateLabels(); }
}
function render() {
  placeCamera();
  A.inner.updateMatrixWorld(true); B.pivot.updateMatrixWorld(true);
  const C = A.inner.getWorldPosition(_v1);
  glassMat.uniforms.uC.value.copy(C); innerSkyMat.uniforms.uC.value.copy(C);
  glassMat.uniforms.uCam.value.copy(camera.position);
  glassMat.uniforms.uVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  baseMat.uniforms.uCam.value.copy(camera.position); plaqueMat.uniforms.uCam.value.copy(camera.position);
  tableMat.uniforms.uC.value.copy(C);
  tableMat.uniforms.uBase.value.set(0, TABLE_Y, 0).applyMatrix4(A.pivot.matrixWorld);
  renderer.setRenderTarget(rt); renderer.render(sceneA, camera);
  renderer.setRenderTarget(null); renderer.render(sceneB, camera);
}

// ---------- boot ----------
window.addEventListener('resize', resize);
resize();
(async () => {
  const data = await loadData(BASE);
  field = makeField(data);
  const terrain = buildTerrain(data, field, shared);
  A.inner.add(terrain);
  const props = buildProps(data, field, shared);
  A.inner.add(props.group);
  villages = props.villages.sort((a, b) => b.p - a.p || a.n.localeCompare(b.n, 'ca'));
  weather = new Weather(coarse ? 1700 : 2400, field.heightAt, shared);
  A.inner.add(weather.mesh);
  if (reduced) weather.settleAll();
  window.__globus = { running: () => running, weather, props: props.counts, shake: (x, y, z, s) => shake(x, y, z, s), setSeason, tg, cam, zoomT };
  resize();
  kick();
})();
