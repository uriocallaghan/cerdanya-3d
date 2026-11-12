// Llibre desplegable — a pop-up book of the Cerdanya. three.js draws it; every texture is painted here on 2D canvases.
import * as THREE from './vendor/three.module.min.js';
import { PW, PD, ZN, ZS, OVER, YH, SUN, clamp, lerp } from './util.js';
import { loadTerrain } from './terrain.js';
import { paintPage } from './page.js';
import { buildSheets, buildSky } from './sheets.js';
import { buildProps } from './props.js';
import { buildPeakLabels, buildNames } from './labels.js';
import { buildBook, buildDesk } from './book.js';

const qs = new URLSearchParams(location.search);
const el = document.getElementById('escena'), tag = document.getElementById('etiqueta'), btn = document.getElementById('tanca');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const book = await (await fetch('data/book.json')).json();
const T = await loadTerrain(book, 'data/');
const sheets = buildSheets(book);
const props = buildProps(book, T, sheets);
const sky = buildSky();
const pageCanvas = paintPage(book, T, [...sheets.tabs, ...props.tabs, sky.tab]);
const peakLabels = buildPeakLabels(book, sheets);
const names = buildNames(props.villages, sheets, document.getElementById('noms'));

if (qs.has('pla') || qs.has('atles')) { // look at a painted canvas on its own
  const c = qs.has('pla') ? pageCanvas : [props.canvas, sky.canvas, ...sheets.atlases.map((a) => a.cv)][+qs.get('atles') || 0];
  c.style.cssText = 'position:absolute;left:0;top:0;width:100%;background:#888'; document.body.replaceChildren(c); document.body.style.overflow = 'auto'; document.body.style.position = 'static';
  document.documentElement.dataset.ready = 'true'; throw new Error('debug view');
}

// ---------- renderer and scene ----------
const renderer = new THREE.WebGLRenderer({ canvas: el, antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x2c1a15);
const camera = new THREE.PerspectiveCamera(30, 1, 0.3, 140);

scene.add(new THREE.AmbientLight(new THREE.Color().setRGB(0.667, 0.712, 1.0), 0.66 * Math.PI));
const sun = new THREE.DirectionalLight(new THREE.Color().setRGB(1, 0.908, 0.41), 1.03 * Math.PI);
sun.position.set(SUN[0] * 3, SUN[1] * 3 + 0.6, SUN[2] * 3 + 1); sun.target.position.set(0, 0.6, 1); scene.add(sun, sun.target);
sun.castShadow = true; const coarse = matchMedia('(pointer: coarse)').matches;
sun.shadow.mapSize.set(coarse ? 1536 : 2048, coarse ? 1536 : 2048);
Object.assign(sun.shadow.camera, { left: -9.8, right: 9.8, top: 8.6, bottom: -9.6, near: 4, far: 64 }); sun.shadow.bias = -0.0012; sun.shadow.normalBias = 0.012; sun.shadow.radius = 2.2;

const pageTex = new THREE.CanvasTexture(pageCanvas); pageTex.colorSpace = THREE.SRGBColorSpace; pageTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
const bk = buildBook(pageTex);
const right = bk.halves[1], left = bk.halves[0];
right.position.y = YH; left.position.y = YH;
scene.add(bk.table, bk.vignette, bk.blob, bk.spine, right, left, buildDesk(props.mat, props.spr));
// north → south order so farther sheets draw first (cheap early-z is not worth the sorting here)
const rowOrder = sheets.rows.map((r) => r.i).sort((a, b) => a - b);
for (const m of sheets.meshes) { (m.userData.side < 0 ? left : right).add(m); m.userData.order = rowOrder.indexOf(m.userData.row); }
for (const b of props.batches) (b.side < 0 ? left : right).add(b.mesh);
for (const m of peakLabels.meshes) (m.userData.side < 0 ? left : right).add(m);
for (const m of sky.meshes) (m.userData.side < 0 ? left : right).add(m);

// ---------- timeline: 0 = closed book, 1 = open with everything standing ----------
const A0 = 0.022, ASKY = 0.07, ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2), spring = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : 1 - Math.exp(-6.5 * u) * Math.cos(9 * u) * (1 - u * u * u));
const DUR = 3.9;
let p = 0, playTo = null, wigglers = [], flat = 1;
const propStart = (it) => it.kind === 'cloud' ? 0.64 + it.phaseGroup * 0.09 : 0.38 + 0.34 * clamp((4.3 - it.z) / 8.6) + it.phase * 0.02;
{ let grp = 0; for (const it of props.items) if (it.kind === 'cloud') { it.phaseGroup = (Math.floor(grp / 2) * 0.37) % 1; grp++; } }
const propAngle = (it) => {
  const u = clamp((p - propStart(it)) / (it.kind === 'cloud' ? 0.28 : 0.2));
  const a0 = A0 * flat; let a = a0 + (Math.PI / 2 - a0) * spring(u); it.rock = 0;
  if (it.wig > 0) { const t = it.wigT; a += 0.3 * Math.exp(-4.5 * t) * Math.sin(15 * t); it.rock = 0.2 * Math.exp(-4 * t) * Math.sin(19 * t); }
  return a;
};
function applyPose() {
  const alpha = Math.PI * (1 - ease(clamp(p / 0.42)));
  left.rotation.z = -alpha; bk.setSpine(alpha);
  flat = 0.06 + 0.94 * (1 - alpha / Math.PI); // folded pieces press flat as the covers meet
  for (const m of sheets.meshes) { const u = clamp((p - 0.36 - 0.03 * m.userData.order) / 0.27); const a0 = A0 * flat; m.rotation.x = a0 + (Math.PI / 2 - a0) * spring(u) - Math.PI / 2; }
  { const u = clamp((p - 0.27) / 0.36), s = 1 - Math.pow(1 - u, 2.2) * Math.cos(u * 4.3); for (const m of sky.meshes) m.rotation.x = (Math.PI / 2 - ASKY * flat) * (1 - s); }
  for (const b of props.batches) b.update(propAngle);
  const cw = PW + OVER, xl = -cw * Math.max(0, Math.cos(alpha)) - 0.9, xr = cw + 0.9;
  bk.blob.position.x = (xl + xr) / 2; bk.blob.position.z = (ZN + ZS) / 2; bk.blob.scale.set((xr - xl) / 0.92, (PD + 2 * OVER + 1.8) / 0.8, 1);
  renderer.shadowMap.needsUpdate = true;
}

// ---------- camera rig ----------
const v3 = new THREE.Vector3();
const view = { az: -0.2, el: 0.66, dist: 20, tx: 0, tz: 0.15 }, vel = { az: 0, el: 0, tx: 0, tz: 0 };
const closed = { az: -0.34, el: 0.86, dist: 16, tx: (PW + OVER) / 2, tz: (ZN + ZS) / 2 };
let fitDist = 20, touched = false, W = 1, H = 1;
function resize() {
  W = el.clientWidth || innerWidth; H = el.clientHeight || innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.setSize(W, H, false);
  const portrait = H > W; camera.aspect = W / H;
  camera.fov = portrait ? (2 * Math.atan(Math.tan((31 * Math.PI) / 360) / camera.aspect) * 180) / Math.PI : 31; camera.fov = Math.min(camera.fov, 64);
  camera.updateProjectionMatrix();
  // frame the whole object: page corners, the top of the sky sheet and its two crowning clouds
  const tv = Math.tan((camera.fov * Math.PI) / 360), cw = PW + OVER, zs = ZN + 0.13;
  const pts = [[-cw, 0, ZS + OVER], [cw, 0, ZS + OVER], [-cw, 0, ZN - OVER], [cw, 0, ZN - OVER], [-5.1, 3.6, zs], [5.1, 3.6, zs], [-2.3, 5.75, zs], [3, 4.95, zs]];
  const fr = portrait ? { az: -0.05, el: 0.66, tx: 0, tz: -0.5, dist: 20 } : { az: -0.24, el: 0.58, tx: 0, tz: -0.5, dist: 20 };
  const mx = portrait ? -0.115 : 0.07, top = 1 - (portrait ? 128 : 64) / H, bot = -1 + (portrait ? 0.34 : 0.1);
  const box = () => { const ce = Math.cos(fr.el); camera.position.set(fr.tx + fr.dist * Math.sin(fr.az) * ce, 0.3 + fr.dist * Math.sin(fr.el), fr.tz + fr.dist * Math.cos(fr.az) * ce); camera.lookAt(fr.tx, 0.3, fr.tz); camera.updateMatrixWorld(); let x0 = 9, x1 = -9, y0 = 9, y1 = -9; for (const q of pts) { v3.set(q[0], q[1] + YH, q[2]).project(camera); x0 = Math.min(x0, v3.x); x1 = Math.max(x1, v3.x); y0 = Math.min(y0, v3.y); y1 = Math.max(y1, v3.y); } return [x0, x1, y0, y1]; };
  for (let it = 0; it < 5; it++) {
    let lo = 5, hi = 90; for (let k = 0; k < 16; k++) { fr.dist = (lo + hi) / 2; const [x0, x1, y0, y1] = box(); x1 - x0 <= 2 - 2 * mx && y1 - y0 <= top - bot ? (hi = fr.dist) : (lo = fr.dist); } fr.dist = hi;
    const [x0, x1, y0, y1] = box(), ex = (x0 + x1) / 2, ey = (y0 + y1) / 2 - (top + bot) / 2, s = Math.sin(fr.az), c = Math.cos(fr.az);
    const wx = ex * fr.dist * tv * camera.aspect, wz = (-ey * fr.dist * tv) / Math.sin(fr.el); fr.tx += wx * c + wz * s; fr.tz += -wx * s + wz * c;
  }
  if (portrait) fr.tx += 0.14; // keeps the printed title clear of the right edge
  fitDist = fr.dist; closed.dist = fitDist * (portrait ? 0.82 : 0.66);
  if (!touched) Object.assign(view, fr); else limits();
  invalidate();
}
const limits = () => { view.az = clamp(view.az, -0.95, 0.95); view.el = clamp(view.el, 0.2, 1.36); view.dist = clamp(view.dist, 2.6, fitDist * 1.4); view.tx = clamp(view.tx, -4.8, 4.8); view.tz = clamp(view.tz, -4.2, 5.6); };
const cur = { az: 0, el: 0, dist: 0, tx: 0, tz: 0 };
function placeCamera() {
  const c = ease(clamp(p / 0.6));
  for (const k in cur) cur[k] = lerp(closed[k], view[k], c);
  const ty = lerp(0.25, 0.45, clamp((fitDist - cur.dist) / fitDist));
  const ce = Math.cos(cur.el);
  camera.position.set(cur.tx + cur.dist * Math.sin(cur.az) * ce, Math.max(0.5, ty + cur.dist * Math.sin(cur.el)), cur.tz + cur.dist * Math.cos(cur.az) * ce);
  camera.lookAt(cur.tx, ty, cur.tz);
}
const unitPerPx = () => (2 * cur.dist * Math.tan((camera.fov * Math.PI) / 360)) / H;

// ---------- loop (only runs while something moves) ----------
let raf = 0, last = 0, firstOpen = true, poseDirty = true, freed = false, frames = 0;
function invalidate() { if (!raf) raf = requestAnimationFrame(frame); }
function frame(t) {
  raf = 0; const dt = Math.min(0.05, last ? (t - last) / 1000 : 0.016); last = t; let again = false;
  if (playTo !== null) {
    const d = dt / DUR; p = playTo > p ? Math.min(playTo, p + d) : Math.max(playTo, p - d * 1.5); poseDirty = true;
    if (p === playTo) { playTo = null; } else again = true;
  }
  if (wigglers.length) { for (const it of wigglers) { it.wigT += dt; if (it.wigT > 1.3) it.wig = 0; } wigglers = wigglers.filter((it) => it.wig > 0); poseDirty = true; again = true; }
  if (Math.abs(vel.az) + Math.abs(vel.el) + Math.abs(vel.tx) + Math.abs(vel.tz) > 1e-4 && !pointers.size) {
    view.az += vel.az * dt; view.el += vel.el * dt; view.tx += vel.tx * dt; view.tz += vel.tz * dt; const k = Math.exp(-dt * 4.2); vel.az *= k; vel.el *= k; vel.tx *= k; vel.tz *= k; limits(); again = true;
  }
  if (poseDirty) { applyPose(); poseDirty = false; }
  placeCamera();
  btn.setAttribute('aria-label', p > 0.5 ? 'Tanca el llibre' : 'Obre el llibre');
  renderer.render(scene, camera);
  placeTag();
  names.update(camera, W, H, unitPerPx(), p > 0.93, tagged ? tagRect : null);
  if (firstOpen && (p >= 1 || qs.has('p')) && !again) { firstOpen = false; document.documentElement.dataset.ready = 'true'; }
  if (!freed && frames++ > 2) { freed = true; for (const c of [pageCanvas, sky.canvas, props.canvas, ...sheets.atlases.map((a) => a.cv)]) c.width = c.height = 0; } // the textures live on the GPU now
  if (again) invalidate(); else last = 0;
}

// ---------- tapping a village ----------
const tagRect = [0, 0, 0, 0]; let tagged = null;
const toScreen = (x, y, z) => { v3.set(x, y + YH, z).project(camera); return [(v3.x * 0.5 + 0.5) * W, (-v3.y * 0.5 + 0.5) * H, v3.z]; };
function pick(sx, sy) {
  if (p < 0.98) return null; let best = null, bd = 34;
  for (const it of props.villages) { const [x, y] = toScreen(it.x, (it.y1 - it.y0) * 0.5, it.z), d = Math.hypot(x - sx, y - sy) - (it.place.p >= 3 ? 8 : 0); if (d < bd) { bd = d; best = it; } }
  for (const n of names.names) { if (!n.on) continue; const dd = Math.max(Math.abs(n.x - sx) - n.w / 2, 0) + Math.max(Math.abs(n.y - n.h / 2 - sy) - n.h / 2, 0) + 6; if (dd < bd) { bd = dd; best = n.it; } }
  return best;
}
function placeTag() {
  if (!tagged) return; const [x, y, z] = toScreen(tagged.x, (tagged.y1 - tagged.y0) * 0.75, tagged.z);
  if (z > 1 || p < 0.9) { tag.hidden = true; tagged = null; return; }
  const w = tag.offsetWidth, h = tag.offsetHeight, leftward = x + 14 + w > W - 6; tag.classList.toggle('esq', leftward);
  const tx = Math.round(leftward ? x - 12 - w : x + 12), ty = Math.round(clamp(y - h / 2, 50, H - h - 8));
  tag.style.transform = `translate(${tx}px, ${ty}px)`; tagRect[0] = tx - 4; tagRect[1] = ty - 6; tagRect[2] = tx + w + 4; tagRect[3] = ty + h + 6;
}
const fmt = (m) => m.toLocaleString('ca-ES').replace(/\s/g, '.');
function tap(sx, sy) {
  const it = pick(sx, sy);
  if (!it) { tagged = null; tag.hidden = true; return; }
  it.wig = 1; it.wigT = 0; if (!wigglers.includes(it)) wigglers.push(it);
  const pl = it.place; tagged = it; tag.hidden = false;
  tag.querySelector('strong').textContent = pl.n;
  tag.querySelector('em').textContent = (pl.a != null ? `${fmt(pl.a)} m` : `uns ${fmt(Math.round(pl.d / 10) * 10)} m`) + (pl.m && pl.m !== pl.n ? ` · ${pl.m}` : '');
  tag.classList.remove('nova'); void tag.offsetWidth; tag.classList.add('nova');
  invalidate();
}

// ---------- pointer input: one finger orbits, two pinch / pan / twist, edge drag turns the cover ----------
const pointers = new Map(); let gesture = null;
const edgeX = () => { // screen position of the moving cover's fore-edge, mid-depth
  const alpha = Math.PI * (1 - ease(clamp(p / 0.42))), cw = PW + OVER; v3.set(-cw * Math.cos(alpha), YH + cw * Math.sin(alpha), 1.4).project(camera); return [(v3.x * 0.5 + 0.5) * W, (-v3.y * 0.5 + 0.5) * H];
};
el.addEventListener('pointerdown', (e) => {
  try { el.setPointerCapture(e.pointerId); } catch {} pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); touched = true;
  vel.az = vel.el = vel.tx = vel.tz = 0;
  if (pointers.size === 1) {
    const [ex, ey] = edgeX(), near = Math.abs(e.clientX - ex) < 30 && Math.abs(e.clientY - ey) < H * 0.22 && (p === 0 || p === 1);
    gesture = { kind: near ? 'edge' : e.button === 2 || e.shiftKey ? 'pan' : 'orbit', x0: e.clientX, y0: e.clientY, t0: performance.now(), moved: 0, p0: p, lt: performance.now() };
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()]; gesture = { kind: 'two', d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, ang: Math.atan2(b.y - a.y, b.x - a.x), moved: 99 };
  }
});
function panBy(dx, dy) {
  const u = unitPerPx(), s = Math.sin(view.az), c = Math.cos(view.az), f = 1 / Math.max(0.4, Math.sin(view.el));
  const mx = -dx * u, mz = -dy * u * f; view.tx += mx * c + mz * s; view.tz += -mx * s + mz * c; return [mx * c + mz * s, -mx * s + mz * c];
}
el.addEventListener('pointermove', (e) => {
  const pt = pointers.get(e.pointerId); if (!pt || !gesture) return;
  const dx = e.clientX - pt.x, dy = e.clientY - pt.y; pt.x = e.clientX; pt.y = e.clientY;
  const now = performance.now(), dt = Math.max(0.008, (now - (gesture.lt || now)) / 1000); gesture.lt = now;
  if (gesture.kind === 'two' && pointers.size === 2) {
    const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, ang = Math.atan2(b.y - a.y, b.x - a.x);
    view.dist *= gesture.d / Math.max(20, d); panBy(cx - gesture.cx, cy - gesture.cy);
    let da = ang - gesture.ang; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI; view.az -= da;
    gesture.d = d; gesture.cx = cx; gesture.cy = cy; gesture.ang = ang;
  } else if (gesture.kind === 'orbit') {
    gesture.moved += Math.abs(dx) + Math.abs(dy); if (p < 0.5) return;
    const da = -dx * 0.0052, de = dy * 0.0045; view.az += da; view.el += de; vel.az = lerp(vel.az, da / dt, 0.5); vel.el = lerp(vel.el, de / dt, 0.5);
  } else if (gesture.kind === 'pan') {
    gesture.moved += Math.abs(dx) + Math.abs(dy); const [mx, mz] = panBy(dx, dy); vel.tx = lerp(vel.tx, mx / dt, 0.5); vel.tz = lerp(vel.tz, mz / dt, 0.5);
  } else if (gesture.kind === 'edge') {
    gesture.moved += Math.abs(dx) + Math.abs(dy); const span = Math.min(W * 0.85, 560);
    p = clamp(gesture.p0 - (e.clientX - gesture.x0) / span * (gesture.p0 > 0.5 ? 1 : 1)); playTo = null; poseDirty = true; tag.hidden = true; tagged = null;
  }
  limits(); invalidate();
});
const release = (e) => {
  if (!pointers.has(e.pointerId)) return; pointers.delete(e.pointerId);
  if (gesture && pointers.size === 0) {
    if (gesture.kind === 'edge' && gesture.moved > 6) playTo = p > 0.45 ? 1 : 0;
    else if (gesture.moved < 8 && performance.now() - gesture.t0 < 500) { vel.az = vel.el = 0; if (p === 0) playTo = 1; else tap(e.clientX, e.clientY); }
    if (performance.now() - (gesture.lt || 0) > 90) vel.az = vel.el = vel.tx = vel.tz = 0;
    gesture = null;
  } else if (pointers.size === 1) { const [a] = [...pointers.values()]; gesture = { kind: 'orbit', x0: a.x, y0: a.y, t0: 0, moved: 99, lt: performance.now() }; vel.az = vel.el = 0; }
  invalidate();
};
el.addEventListener('pointerup', release); el.addEventListener('pointercancel', release);
el.addEventListener('contextmenu', (e) => e.preventDefault());
el.addEventListener('wheel', (e) => {
  e.preventDefault(); touched = true; if (p < 0.5) return;
  if (e.ctrlKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
    // zoom about the point of the page under the cursor
    const k = Math.exp(clamp(e.deltaY, -120, 120) * (e.ctrlKey ? 0.011 : 0.0016)), before = view.dist; view.dist *= k; limits(); const r = 1 - view.dist / before;
    const u = (2 * before * Math.tan((camera.fov * Math.PI) / 360)) / H; const dx = (e.clientX - W / 2) * u * r, dy = (e.clientY - H / 2) * u * r / Math.max(0.4, Math.sin(view.el)), s = Math.sin(view.az), c = Math.cos(view.az);
    view.tx += dx * c + dy * s; view.tz += -dx * s + dy * c;
  } else view.az += e.deltaX * 0.003;
  limits(); invalidate();
}, { passive: false });
btn.addEventListener('click', () => { playTo = (playTo ?? p) > 0.5 ? 0 : 1; tag.hidden = true; tagged = null; invalidate(); });
addEventListener('keydown', (e) => { const s = { ArrowLeft: ['az', -0.08], ArrowRight: ['az', 0.08], ArrowUp: ['el', 0.05], ArrowDown: ['el', -0.05], '+': ['dist', -1], '-': ['dist', 1] }[e.key]; if (!s) return; touched = true; if (s[0] === 'dist') view.dist *= s[1] < 0 ? 0.88 : 1.14; else view[s[0]] += s[1]; limits(); invalidate(); });
addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => { if (!document.hidden) invalidate(); });
el.addEventListener('webglcontextlost', (e) => e.preventDefault()); el.addEventListener('webglcontextrestored', () => location.reload());

// ---------- go ----------
resize();
if (qs.has('p')) { p = clamp(+qs.get('p')); } else if (reduced) { p = 1; } else { p = 0; setTimeout(() => { playTo = 1; invalidate(); }, 650); }
if (qs.has('vista')) { const v = qs.get('vista').split(',').map(Number); touched = true; Object.assign(view, { az: v[0], el: v[1], dist: v[2], tx: v[3] ?? 0, tz: v[4] ?? 0 }); }
applyPose(); placeCamera();
renderer.compile(scene, camera);
invalidate();
el.classList.add('viu'); document.getElementById('carrega').classList.add('fora');
window.__llibre = { view, seek: (v) => { playTo = null; p = clamp(v); poseDirty = true; invalidate(); }, play: (v) => { playTo = v; invalidate(); } };
