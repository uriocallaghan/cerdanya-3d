// En globus — a balloon flight over the Cerdanya on a summer morning.
import * as THREE from '../vendor/three.module.min.js';
import { World, EXAG, lngLatToWorld } from './world.js';
import { shared } from './common.js';
import { Terrain } from './terrain.js';
import { makeSky, Clouds, Birds } from './sky.js';
import { Balloon, FarBalloons } from './balloon.js';
import { Trees, Villages, Flocks } from './life.js';
import { Wind, BANDS, bandOf, dirVec } from './wind.js';
import { Labels, Card, Ladder, Minimap } from './ui.js';
import { Sound } from './audio.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const params = new URLSearchParams(location.search);
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const DPR = Math.min(window.devicePixelRatio || 1, 1.5);
renderer.setPixelRatio(DPR);
renderer.autoClear = false;
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // shaders write display colours directly

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 4, 170000);
const overlay = new THREE.Scene();
const ocam = new THREE.PerspectiveCamera(62, 1, 0.05, 900);

const world = await new World().load(renderer);

const terrain = new Terrain(world, scene);
const sky = makeSky(); scene.add(sky);
const clouds = new Clouds(scene);
const trees = new Trees(world, scene);
const villages = new Villages(world, scene);
const flocks = new Flocks(world, scene);
const wind = new Wind(scene, reduced);
const far = new FarBalloons(scene);
const birds = new Birds(scene);
const balloon = new Balloon();
overlay.add(balloon.group);
const sound = new Sound();
console.log(`trees ${trees.count}, houses ${villages.count}, sheep ${flocks.count}`);

// ------------------------------------------------------------------ flight state
const [sx, sz] = lngLatToWorld(+(params.get('lng') ?? 1.84), +(params.get('lat') ?? 42.40));
const S = {
  x: sx, z: sz, alt: +(params.get('alt') ?? 1780), vy: 0, heat: 0.27, burning: false,
  vx: 0, vz: 0, t: 0, flight: 0,
  yaw: +(params.get('yaw') ?? 66), pitch: +(params.get('pitch') ?? (params.get('view') === 'in' ? -14 : -9)), fov: 62,
  outside: params.get('view') !== 'in', orbit: 0, spin: -(+(params.get('yaw') ?? 70)) * Math.PI / 180,
};
{ const [x, z] = dirVec(BANDS[bandOf(S.alt)].dir); S.vx = x * BANDS[bandOf(S.alt)].speed * wind.speedK; S.vz = z * BANDS[bandOf(S.alt)].speed * wind.speedK; }
const center = (() => { const [x, z] = lngLatToWorld(1.9, 42.43); return { x, z }; })();

// far balloons start around the valley
// two of them ahead of you in the opening view, the rest scattered around the valley
const farSpots = [[75, 1150, 1690], [62, 4200, 2050], [20, 6200, 2300], [130, 5200, 1560], [300, 4200, 1900], [210, 7000, 2600]];
far.list.forEach((b, i) => {
  const [brg, r, alt] = farSpots[i % farSpots.length];
  const a = brg * Math.PI / 180;
  b.x = S.x + Math.sin(a) * r; b.z = S.z - Math.cos(a) * r; b.alt = alt;
});

// ------------------------------------------------------------------ UI
const labels = new Labels(world, (p) => card.show(p, true, S.t));
const card = new Card();
const ladder = new Ladder();
const mini = new Minimap(world);
const hint = document.getElementById('hint');
const glow = document.getElementById('glow');
const viewBtn = document.getElementById('viewBtn');
const burnBtn = document.getElementById('burner');
const setView = (out) => { S.outside = out; viewBtn.textContent = out ? 'Dins la cistella' : 'Des de fora'; };
setView(S.outside);
viewBtn.addEventListener('click', () => { setView(!S.outside); sound.start(); });

let hintTimer = 0;
const burn = (on) => {
  if (on) sound.start();
  if (S.burning === on) return;
  S.burning = on; burnBtn.classList.toggle('on', on); sound.setBurn(on);
  if (on && !hint.classList.contains('gone')) { hintTimer = 0; hint.classList.add('gone'); }
};
burnBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); try { burnBtn.setPointerCapture(e.pointerId); } catch {} burn(true); });
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) burnBtn.addEventListener(ev, () => burn(false));
burnBtn.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('keydown', (e) => { if (e.code === 'Space' || e.key === 'ArrowUp') { e.preventDefault(); burn(true); } if (e.key === 'v') setView(!S.outside); });
addEventListener('keyup', (e) => { if (e.code === 'Space' || e.key === 'ArrowUp') burn(false); });

// look around (one finger / mouse) and pinch / wheel for the field of view
const ptrs = new Map();
let pinch0 = 0, fov0 = 62;
canvas.addEventListener('pointerdown', (e) => {
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); fov0 = S.fov; }
  sound.start();
});
canvas.addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (ptrs.size === 1) {
    const k = S.fov / innerHeight;
    S.yaw -= dx * k * 1.1; S.pitch = Math.max(-75, Math.min(70, S.pitch + dy * k * 1.1));
  } else if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch0 > 0) S.fov = Math.max(28, Math.min(84, fov0 * pinch0 / Math.max(20, d)));
  }
});
const up = (e) => { ptrs.delete(e.pointerId); pinch0 = 0; };
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); S.fov = Math.max(28, Math.min(84, S.fov * Math.exp(e.deltaY * 0.0012))); }, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());

// ------------------------------------------------------------------ resize
let vw = 0, vh = 0;
function resize() {
  vw = innerWidth; vh = innerHeight;
  renderer.setSize(vw, vh, false);
  camera.aspect = ocam.aspect = vw / vh;
  wind.uniforms.pxScale.value = vh * DPR * 0.5;
}
addEventListener('resize', resize); resize();

// ------------------------------------------------------------------ simulation
const tmp = new THREE.Vector3(), eye = new THREE.Vector3(), fwd = new THREE.Vector3();
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function windAt(x, z, alt, out) {
  // blend between neighbouring bands across ±70 m
  let wx = 0, wz = 0, ws = 0;
  for (let i = 0; i < 4; i++) {
    const b = BANDS[i];
    const w = ss(b.lo - 70, b.lo + 70, alt) * (1 - ss(b.hi - 70, b.hi + 70, alt));
    if (w <= 0) continue;
    const [dx, dz] = dirVec(b.dir);
    wx += dx * b.speed * w; wz += dz * b.speed * w; ws += w;
  }
  if (ws > 0) { wx /= ws; wz /= ws; }
  wx *= wind.speedK; wz *= wind.speedK;
  // soft bounds: outside the territory the winds curl back towards the plain
  const m = world.maskAt(x, z);
  const c = Math.min(1, Math.max(0, (1 - m) * 3.2));
  if (c > 0) {
    let ix = center.x - x, iz = center.z - z; const l = Math.hypot(ix, iz) || 1; ix /= l; iz /= l;
    const ca = Math.cos(0.5), sa = Math.sin(0.5);
    const rx = ix * ca - iz * sa, rz = ix * sa + iz * ca;
    const sp = Math.hypot(wx, wz);
    wx = wx * (1 - c) + rx * sp * c; wz = wz * (1 - c) + rz * sp * c;
  }
  out.x = wx; out.z = wz;
}

const wv = { x: 0, z: 0 };
function step(dt) {
  S.t += dt; S.flight += dt;
  // burner heat and buoyancy
  S.heat += ((S.burning ? 1 : 0) - S.heat) * (1 - Math.exp(-dt / (S.burning ? 1.1 : 2.6)));
  const vyT = -8.5 + S.heat * 32;
  S.vy += (vyT - S.vy) * (1 - Math.exp(-dt / 1.5));
  S.alt += S.vy * dt;
  const ground = world.heightAt(S.x, S.z);
  const minAlt = ground + 55;
  if (S.alt < minAlt) { S.alt += (minAlt - S.alt) * Math.min(1, dt * 2.5); S.vy = Math.max(S.vy, 0); }
  if (S.alt > 3750) { S.alt = 3750; S.vy = Math.min(S.vy, 0); }
  windAt(S.x, S.z, S.alt, wv);
  const k = 1 - Math.exp(-dt / 3.2);
  S.vx += (wv.x - S.vx) * k; S.vz += (wv.z - S.vz) * k;
  S.x += S.vx * dt; S.z += S.vz * dt;
  wind.step(dt);
  // the other balloons drift with their own layers
  for (const b of far.list) {
    windAt(b.x, b.z, b.alt, wv);
    b.x += wv.x * dt * 0.8; b.z += wv.z * dt * 0.8;
    const gy = Math.max(b.alt, world.heightAt(b.x, b.z) + 120) * EXAG;
    b.g.position.set(b.x, gy + Math.sin(S.t * 0.2 + b.seed) * 20, b.z);
    b.g.rotation.y = S.t * 0.03 + b.seed;
    // keep them in view range: respawn ahead if they drift too far
    if (Math.hypot(b.x - S.x, b.z - S.z) > 16000) {
      const a = Math.random() * 6.28; b.x = S.x + Math.cos(a) * 9000; b.z = S.z + Math.sin(a) * 9000;
    }
  }
  // mist burns away over the first few minutes
  shared.mist.value = 0.5 * (1 - ss(40, 300, S.flight));
  shared.time.value = S.t;
}

// ------------------------------------------------------------------ camera & render
function placeCameras() {
  const sway = reduced ? 0 : 1;
  const t = S.t;
  balloon.group.rotation.set(Math.sin(t * 0.55) * 0.016 * sway + S.vy * 0.0012, 0, Math.sin(t * 0.43 + 1) * 0.014 * sway);
  const yaw = S.yaw * Math.PI / 180, pitch = S.pitch * Math.PI / 180;
  // inside, you stand at the back of the basket facing where you look; outside it turns slowly on its own
  const target = S.outside ? S.spin + 0.004 * (reduced ? 0 : 1) : -yaw + (reduced ? 0 : Math.sin(t * 0.21) * 0.05);
  S.spin += (target - S.spin) * (S.outside ? 1 : 0.12);
  balloon.group.rotation.y = S.spin;
  fwd.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  const by = S.alt * EXAG;
  if (!S.outside) {
    eye.set(0, 1.74, 0.2).applyAxisAngle(tmp.set(0, 1, 0), S.spin);
    ocam.position.copy(eye);
    camera.position.set(S.x, by + eye.y, S.z);
  } else {
    // chase view: orbit behind the look direction, a bit above
    // compose like a film shot: balloon in the lower right third, valley beyond
    const dist = 92;
    const lx = Math.cos(yaw), lz = Math.sin(yaw);       // screen-right vector
    const hHalf = Math.atan(Math.tan(S.fov * Math.PI / 360) * vw / vh);
    const lat = dist * Math.tan(hHalf) * 0.36;
    eye.set(-fwd.x * dist - lx * lat, 19 - fwd.y * dist + 9, -fwd.z * dist - lz * lat);
    ocam.position.copy(eye);
    camera.position.set(S.x + eye.x, by + eye.y, S.z + eye.z);
  }
  ocam.lookAt(tmp.copy(ocam.position).add(fwd));
  camera.quaternion.copy(ocam.quaternion);
  camera.fov = ocam.fov = S.fov;
  camera.updateProjectionMatrix(); ocam.updateProjectionMatrix();
  camera.updateMatrixWorld(); ocam.updateMatrixWorld();
  sky.position.copy(camera.position);
}

const bs = new THREE.Vector3(), bs2 = new THREE.Vector3();
function balloonScreen() {
  // screen ellipse of the envelope
  bs.set(0, 15.5, 0).project(ocam);
  const d = ocam.position.distanceTo(bs2.set(0, 15.5, 0));
  const r = Math.atan(9.5 / d) / (ocam.fov * Math.PI / 360) * vh / 2;
  return { x: (bs.x * 0.5 + 0.5) * vw, y: (-bs.y * 0.5 + 0.5) * vh, rx: r, ry: r * 1.25, by: (-bs.y * 0.5 + 0.5) * vh + r * 1.9 };
}
let last = performance.now(), running = true, frames = 0, readyMarked = false;
const loader = document.getElementById('loading');
function frame(now) {
  if (!running) return;
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  step(dt);
  balloon.setBurn(Math.max(S.burning ? 0.7 + 0.3 * Math.sin(S.t * 31) * Math.sin(S.t * 17) : 0, S.heat > 0.05 && S.burning ? S.heat : 0));
  glow.style.opacity = S.burning && !S.outside ? String(0.55 + 0.25 * Math.sin(S.t * 23)) : '0';
  placeCameras();
  terrain.update(camera.position);
  clouds.update(camera.position);
  wind.setCenter(tmp.set(S.x, S.alt * EXAG, S.z));
  shared.balloon.value.set(S.x, S.alt * EXAG + 15, S.z);
  wind.sUniforms.focus.value = 1;
  birds.uniforms.center.value.set(S.x + 120, S.alt * EXAG, S.z - 80);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.clearDepth();
  renderer.render(overlay, ocam);
  if ((frames & 1) === 0) labels.update(camera, vw, vh, S.outside ? balloonScreen() : null);
  if (S.t > 7 || params.has('card')) card.update(world, S.x, S.z, S.t);
  if (!hint.classList.contains('gone') && (S.t > 14 || !card.el.hidden)) hint.classList.add('gone');
  const heading = ((S.yaw % 360) + 360) % 360;
  ladder.update(S.alt, heading);
  mini.update(S.x, S.z, heading, BANDS[bandOf(S.alt)].dir);
  let nearFlock = false;
  if ((frames % 30) === 0) { for (const [fx, fz] of flocks.centers) if (Math.hypot(fx - S.x, fz - S.z) < 1500 && S.alt - world.heightAt(S.x, S.z) < 500) nearFlock = true; sound.tick(nearFlock); }
  frames++;
  if (!readyMarked && frames > 3) {
    readyMarked = true;
    loader.classList.add('gone');
    setTimeout(() => loader.remove(), 1000);
    requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; });
  }
}
requestAnimationFrame(frame);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { running = false; burn(false); sound.pause(true); }
  else if (!running) { running = true; last = performance.now(); sound.pause(false); requestAnimationFrame(frame); }
});
window.__globus = { S, world, camera, renderer, flocks };
