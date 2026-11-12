// «Caixa de música» — the Cerdanya as a little painted scene on a turning music box.
import * as THREE from 'three';
import { loadData } from './data.js';
import { buildTune, STEPS, frontAngle, midiToHz } from './tune.js';
import { indexTune } from './engine.js';
import { BoxAudio, makeRun, scheduleWindow } from './audio.js';
import { buildBox, BW, BD, YT } from './box.js';
import { buildDiorama, animateDiorama } from './diorama.js';
import { tableTexture, doilyTexture, sunPatchTexture } from './textures.js';

const BASE_STEP = 0.25; // seconds per eighth at full spring
const RUN_STEPS = 264; // ~80 s per wind (2¾ turns)
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isPhone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
const $ = (s) => document.querySelector(s);

// ---------------------------------------------------------------- renderer & scene
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const DPR = Math.min(window.devicePixelRatio || 1, isPhone ? 1.75 : 2);
renderer.setPixelRatio(DPR);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x3a2618);
scene.fog = new THREE.Fog(0x3d2717, 13, 27);
const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 80);
camera.layers.enable(1); // layer 1: details shown in the main view but skipped by the mirror

// environment for brass, glass and varnish: a warm room with a bright summer window
function makeEnv() {
  const env = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `varying vec3 vP; void main(){ float h = normalize(vP).y;
      vec3 c = mix(vec3(0.16,0.09,0.05), vec3(0.75,0.55,0.36), smoothstep(-0.4, 0.5, h));
      c = mix(c, vec3(0.95,0.85,0.7), smoothstep(0.55, 1.0, h));
      gl_FragColor = vec4(c, 1.); }`,
  }));
  env.add(room);
  const win = new THREE.Mesh(new THREE.PlaneGeometry(5, 4), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.5, 4.0) }));
  win.position.set(-6, 3, 4); win.lookAt(0, 0, 0); env.add(win);
  const lamp = new THREE.Mesh(new THREE.PlaneGeometry(3, 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3, 1.8) }));
  lamp.position.set(5, 4, -3); lamp.lookAt(0, 0, 0); env.add(lamp);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(env, 0.03);
  pm.dispose();
  return rt.texture;
}
const envMap = makeEnv();

// lights: warm sun through the window, cool sky fill (shadows go blue-violet), warm bounce from the table
const sun = new THREE.DirectionalLight(0xfff0d2, 3.0);
sun.position.set(-4.5, 7.5, 5.5);
sun.castShadow = true;
sun.shadow.mapSize.set(isPhone ? 1024 : 2048, isPhone ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -3.2, right: 3.2, top: 3.4, bottom: -2.6, near: 2, far: 20 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.012; sun.shadow.radius = 3;
scene.add(sun);
const hemi = new THREE.HemisphereLight(0xb9cff5, 0x7a4a2c, 1.05); scene.add(hemi);
const rimLight = new THREE.DirectionalLight(0xffd9a8, 0.8); rimLight.position.set(5, 3, -6); scene.add(rimLight);

// the room: table and a soft backdrop wall
{
  const table = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.MeshStandardMaterial({ map: tableTexture(), roughness: 0.5, envMap, envMapIntensity: 0.5 }));
  table.rotation.x = -Math.PI / 2; table.receiveShadow = true; scene.add(table);
  const doily = new THREE.Mesh(new THREE.CircleGeometry(2.55, 64), new THREE.MeshStandardMaterial({ map: doilyTexture(), transparent: true, alphaTest: 0.4, roughness: 0.95 }));
  doily.rotation.x = -Math.PI / 2; doily.rotation.z = 0.2; doily.position.y = 0.004; doily.receiveShadow = true; scene.add(doily);
  const patch = new THREE.Mesh(new THREE.PlaneGeometry(13, 13), new THREE.MeshBasicMaterial({ map: sunPatchTexture(), transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  patch.rotation.x = -Math.PI / 2; patch.rotation.z = 0.55; patch.position.set(1.4, 0.008, -1.2); patch.renderOrder = 2; scene.add(patch);
  // backdrop: plaster wall with a sunny window, painted soft (seen out of focus)
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#6e4c32'); gr.addColorStop(0.5, '#b88b5e'); gr.addColorStop(1, '#5a3a24');
  g.fillStyle = gr; g.fillRect(0, 0, 512, 256);
  const win = (x) => {
    const sk = g.createLinearGradient(0, 40, 0, 190); sk.addColorStop(0, '#5aa2e6'); sk.addColorStop(0.6, '#bfe0f4'); sk.addColorStop(1, '#e9f3d6');
    g.fillStyle = sk; g.fillRect(x, 40, 120, 150);
    g.fillStyle = 'rgba(255,255,255,0.95)'; for (const [cx, cy, r] of [[x + 30, 95, 22], [x + 52, 82, 28], [x + 78, 96, 20], [x + 95, 70, 16]]) { g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill(); }
    g.fillStyle = '#8fbf6a'; g.beginPath(); g.moveTo(x, 190); g.lineTo(x, 150); g.quadraticCurveTo(x + 40, 128, x + 70, 146); g.quadraticCurveTo(x + 100, 130, x + 120, 140); g.lineTo(x + 120, 190); g.fill();
    g.fillStyle = '#c9e08c'; g.beginPath(); g.moveTo(x, 190); g.lineTo(x, 172); g.quadraticCurveTo(x + 60, 160, x + 120, 170); g.lineTo(x + 120, 190); g.fill();
    g.fillStyle = '#f2e6d0'; g.fillRect(x - 6, 34, 132, 8); g.fillRect(x - 6, 188, 132, 10); g.fillRect(x + 57, 40, 6, 150); g.fillRect(x, 112, 120, 5); g.fillRect(x - 6, 34, 7, 160); g.fillRect(x + 119, 34, 7, 160);
  };
  win(300); win(20);
  const glow = g.createRadialGradient(360, 120, 10, 360, 120, 230); glow.addColorStop(0, 'rgba(255,240,200,0.35)'); glow.addColorStop(1, 'rgba(255,240,200,0)');
  g.fillStyle = glow; g.fillRect(0, 0, 512, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping;
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(18, 18, 16, 64, 1, true), new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: false }));
  wall.position.y = 6; wall.rotation.y = 2.2; scene.add(wall);
}

// ---------------------------------------------------------------- loading
const statusEl = $('#status');
const [data, paint] = await Promise.all([
  loadData(),
  new THREE.TextureLoader().loadAsync('./data/paint.webp'),
]);
const tune = indexTune(buildTune({ heightAt: data.heightAt, fieldRing: data.scene.fieldRing, fieldEdges: data.scene.fieldEdges, villages: data.scene.villages }));

const M = buildBox({ renderer, envMap, mirrorRes: isPhone ? 600 : 800 });
scene.add(M.box);
M.comb.build(tune.teeth);
M.buildPins(tune.events, STEPS);
M.mech.traverse((o) => o.layers.set(1));

// platform: brass turntable carrying the diorama
const platform = new THREE.Group(); platform.position.y = YT; scene.add(platform);
const brass = new THREE.MeshStandardMaterial({ color: 0xd6a952, metalness: 1, roughness: 0.28, envMap, envMapIntensity: 1.2 });
{
  const turn = new THREE.Mesh(new THREE.CylinderGeometry(1.085, 1.1, 0.045, 96), brass); turn.position.y = 0.0225; turn.castShadow = true; turn.receiveShadow = true; platform.add(turn);
  const bead = new THREE.Mesh(new THREE.TorusGeometry(1.092, 0.012, 8, 120), brass); bead.rotation.x = Math.PI / 2; bead.position.y = 0.045; platform.add(bead);
}
const D = buildDiorama({ data, paint, baseY: 0.045, maxAniso: renderer.capabilities.getMaxAnisotropy() });
platform.add(D.group);
// bell-trip pegs on the rim, one per bell slot
{
  const g = new THREE.CylinderGeometry(0.011, 0.011, 0.05, 8);
  const inst = new THREE.InstancedMesh(g, brass, tune.bells.length);
  const d = new THREE.Object3D();
  tune.bells.forEach((b, k) => { const a = frontAngle(b.pos); d.position.set(Math.cos(a) * 1.098, 0.05, Math.sin(a) * 1.098); d.updateMatrix(); inst.setMatrixAt(k, d.matrix); });
  platform.add(inst);
}
// clouds on brass wires, carried round by their own ring
const cloudRing = new THREE.Group(); cloudRing.position.y = YT; scene.add(cloudRing);
{
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.125, 0.014, 8, 120), brass); ring.rotation.x = Math.PI / 2; ring.position.y = 0.014; cloudRing.add(ring);
  const cloudMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x2a2a3a });
  const r = (() => { let s = 9; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();
  const specs = [[0.3, 0.86, 0.66, 1.0], [2.4, 0.74, 0.74, 0.8], [4.4, 0.8, 0.6, 0.9]];
  for (const [ang, rad, h, sc] of specs) {
    const parts = [];
    for (let k = 0; k < 9; k++) {
      const s = new THREE.IcosahedronGeometry(0.075 + r() * 0.06, 2);
      const x = (r() - 0.5) * 0.3, y = Math.max(0, 0.05 - Math.abs(x) * 0.25) + r() * 0.05 + (k > 5 ? 0.06 : 0), z = (r() - 0.5) * 0.14;
      s.translate(x, y, z); parts.push(s);
    }
    const geo = new THREE.BufferGeometry();
    { // merge by hand (positions + normals) and colour: brilliant tops, lilac-blue undersides
      let n = 0; for (const p of parts) n += p.index ? p.index.count : p.attributes.position.count;
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
      const top = new THREE.Color(0xffffff), bot = new THREE.Color(0xb8b4e0), tmp = new THREE.Color();
      for (const p0 of parts) { const p = p0.index ? p0.toNonIndexed() : p0; const P = p.attributes.position, N = p.attributes.normal;
        for (let i = 0; i < P.count; i++, o++) { pos.set([P.getX(i), P.getY(i) * 0.8, P.getZ(i)], o * 3); nor.set([N.getX(i), N.getY(i), N.getZ(i)], o * 3);
          tmp.copy(bot).lerp(top, THREE.MathUtils.smoothstep(P.getY(i) + N.getY(i) * 0.04, -0.02, 0.1)); col.set([tmp.r, tmp.g, tmp.b], o * 3); } }
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    const cloud = new THREE.Mesh(geo, cloudMat); cloud.castShadow = true;
    const cx = Math.cos(ang) * rad, cz = Math.sin(ang) * rad; cloud.position.set(cx, h, cz); cloud.scale.setScalar(sc); cloud.rotation.y = -ang;
    cloudRing.add(cloud);
    const a0 = new THREE.Vector3(Math.cos(ang) * 1.125, 0.014, Math.sin(ang) * 1.125);
    const curve = new THREE.CubicBezierCurve3(a0, new THREE.Vector3(a0.x * 1.02, h * 0.75, a0.z * 1.02), new THREE.Vector3(cx * 1.2, h + 0.12, cz * 1.2), new THREE.Vector3(cx, h + 0.02, cz));
    const wire = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.006, 5), brass); wire.castShadow = true; cloudRing.add(wire);
  }
}

// ---------------------------------------------------------------- camera & controls
const HOME = new THREE.Vector3(0.07, 1.42, 0.05);
const target = HOME.clone();
const view = { az: 0.24, el: 0.56, dist: 10, minD: 1.2, maxD: 18 };
let homeDist = 10;
function fitDistance() {
  const aspect = innerWidth / innerHeight;
  const vfov = THREE.MathUtils.degToRad(camera.fov);
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
  const needW = 3.08, needH = aspect < 1 ? 4.3 : 5.1;
  HOME.y = aspect < 1 ? 1.5 : 1.6;
  return Math.max(needW / 2 / Math.tan(hfov / 2), needH / 2 / Math.tan(vfov / 2)) * 1.0;
}
function resize() {
  const w = innerWidth, h = innerHeight;
  const homeNow = Math.abs(view.dist - homeDist) < 0.01 && target.distanceTo(HOME) < 0.01;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.fov = w / h < 0.8 ? 30 : 28; camera.updateProjectionMatrix();
  const f = fitDistance(); if (homeNow) { view.dist = f; target.copy(HOME); } homeDist = f;
  needsRender = true;
}
function placeCamera() {
  const ce = Math.cos(view.el);
  camera.position.set(target.x + Math.sin(view.az) * ce * view.dist, target.y + Math.sin(view.el) * view.dist, target.z + Math.cos(view.az) * ce * view.dist);
  camera.lookAt(target);
}

// ---------------------------------------------------------------- state: the playhead
let pos = 0; // absolute platform position in steps (one turn = 96)
let mode = reduced ? 'still' : 'demo';
let run = null, ctx = null, audio = null, audioOn = false, windT0 = 0;
let lastPos = 0, mechPhase = 0, needsRender = true, frame = 0;
let scheduledUntil = 0, audioWarm = false;
const clock = () => (ctx ? ctx.currentTime : performance.now() / 1000);
const audioNow = () => (ctx ? ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0) : 0);

function ensureAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC({ latencyHint: 'interactive' });
    audio = new BoxAudio(ctx, tune.teeth, tune.bells.map((b) => b.midi).concat(data.scene.villages.filter((v) => v.bellMidi).map((v) => v.bellMidi)));
  }
  if (ctx.state === 'suspended') ctx.resume();
  return true;
}
function setSound(on) {
  audioOn = on; $('#sound').classList.toggle('on', on); $('#sound').setAttribute('aria-pressed', on ? 'true' : 'false');
  if (audio) audio.setMuted(!on);
}

function wind() {
  if (!ensureAudio()) return;
  setSound(true);
  if (run && audio) audio.cancelAfter(ctx.currentTime);
  mode = 'winding'; windT0 = performance.now() / 1000; run = null;
  // ratchet: a dozen clicks of the click-spring while the key turns
  for (let k = 0; k < 14; k++) audio.click(ctx.currentTime + 0.02 + k * 0.075 + Math.random() * 0.01, 0.18 + Math.random() * 0.08);
  $('#wind').classList.add('turning');
  setTimeout(() => $('#wind').classList.remove('turning'), 1100);
}
function startRun(steps, noRamp = false) {
  run = makeRun(pos, ctx.currentTime + 0.12, steps, BASE_STEP, { noRamp });
  scheduledUntil = ctx.currentTime;
  mode = 'run';
}
function schedule() {
  if (mode !== 'run' || !run || !audio) return;
  const now = ctx.currentTime, until = now + 0.35;
  if (until > scheduledUntil) { scheduleWindow(audio, tune, run, Math.max(scheduledUntil, now - 0.01), until, STEPS); scheduledUntil = until; }
}
setInterval(schedule, 60);

// ---------------------------------------------------------------- crossings: plucks, bells and lit names
const litUntil = new Map();
function crossings(p0, p1, sound) {
  if (p1 === p0) return;
  const dir = p1 > p0 ? 1 : -1;
  let a = dir > 0 ? Math.floor(p0 * 2) / 2 + 0.5 : Math.ceil(p0 * 2) / 2 - 0.5;
  let guard = 0;
  const t = performance.now() / 1000;
  while ((dir > 0 ? a <= p1 : a >= p1) && guard++ < 12) {
    const s = ((a % STEPS) + STEPS) % STEPS;
    if (Number.isInteger(s)) for (const e of tune.byStep[s]) { M.comb.pluck[e.tooth] = t; if (sound && audio && audioOn) audio.note(e.tooth, ctx.currentTime + 0.005, e.vel * 0.9); }
    const b = tune.bellBySlot.get(s);
    if (b) { hammerT = t; for (const n of b.names) litUntil.set(n, t + 1.4); if (sound && audio && audioOn) audio.bell(b.midi, ctx.currentTime + 0.005, b.pr >= 3 ? 0.9 : 0.55); }
    a += dir * 0.5;
  }
}
let hammerT = -9;

// ---------------------------------------------------------------- labels (brass plates)
const labelsEl = $('#labels');
const vill = data.scene.villages;
const plates = vill.map((v, i) => {
  const el = document.createElement('button'); el.className = 'plate p' + v.pr; el.type = 'button';
  el.innerHTML = `<span>${v.name}</span>`; el.dataset.i = i; labelsEl.appendChild(el);
  return { el, v, i, w: 0, h: 0, shown: false, x: 0, y: 0 };
});
requestAnimationFrame(() => plates.forEach((p) => { p.w = p.el.offsetWidth; p.h = p.el.offsetHeight; }));
const _v = new THREE.Vector3(), _w = new THREE.Vector3();
const placed = [];
let occl = new Uint8Array(vill.length);
function occlusionPass() {
  // march from each village towards the camera over the height field (platform-local coords)
  const inv = new THREE.Matrix4().copy(platform.matrixWorld).invert();
  const cam = camera.position.clone().applyMatrix4(inv);
  for (let i = 0; i < vill.length; i++) {
    const a = D.anchors[i]; let hid = 0;
    for (let k = 1; k <= 14; k++) {
      const t = k / 14 * 0.6; const x = a.x + (cam.x - a.x) * t, y = a.y + (cam.y - a.y) * t + 0.006, z = a.z + (cam.z - a.z) * t;
      if (Math.hypot(x, z) > 0.98) break;
      if (D.yAt(x, z) > y) { hid = 1; break; }
    }
    occl[i] = hid;
  }
}
function updateLabels() {
  const W = innerWidth, H = innerHeight, t = performance.now() / 1000;
  const zoomed = view.dist < homeDist * 0.42;
  placed.length = 0;
  const cand = [];
  for (const p of plates) {
    if (p.v.pr < 2 && !zoomed) { hide(p); continue; }
    if (p.v.pr < 3 && view.dist > homeDist * 1.25) { hide(p); continue; }
    _v.copy(D.anchors[p.i]).applyMatrix4(platform.matrixWorld);
    _w.copy(_v).project(camera);
    if (_w.z > 1 || occl[p.i]) { hide(p); continue; }
    const x = (_w.x * 0.5 + 0.5) * W, y = (-_w.y * 0.5 + 0.5) * H;
    if (x < -40 || x > W + 40 || y < 30 || y > H - 20) { hide(p); continue; }
    cand.push({ p, x, y, d: camera.position.distanceTo(_v) });
  }
  cand.sort((a, b) => b.p.v.pr - a.p.v.pr || (b.p.shown - a.p.shown) || a.d - b.d);
  for (const c of cand) {
    const w = c.p.w || 60, h = c.p.h || 16, x0 = c.x - w / 2, y0 = c.y - h - 9;
    let ok = !(y0 < 135 && x0 < 380 && W < 700) && !(y0 < 70) && !(Math.abs(c.x - W / 2) < 70 + w / 2 && y0 + h > H - 130);
    for (const r of placed) if (x0 < r[2] + 3 && x0 + w > r[0] - 3 && y0 < r[3] + 2 && y0 + h > r[1] - 2) { ok = false; break; }
    if (!ok) { hide(c.p); continue; }
    placed.push([x0, y0, x0 + w, y0 + h]);
    const p = c.p;
    if (!p.shown) { p.el.classList.add('show'); p.shown = true; }
    if (Math.abs(p.x - c.x) > 0.3 || Math.abs(p.y - c.y) > 0.3) { p.el.style.transform = `translate(${(c.x - w / 2).toFixed(1)}px, ${(c.y - h - 9).toFixed(1)}px)`; p.x = c.x; p.y = c.y; }
    const lit = (litUntil.get(p.v.name) || 0) > t;
    if (lit !== p.lit) { p.el.classList.toggle('lit', lit); p.lit = lit; }
  }
  function hide(p) { if (p.shown) { p.el.classList.remove('show'); p.shown = false; } }
}

// ---------------------------------------------------------------- village card
const card = $('#card');
const NOTE = ['do', 'do♯', 're', 're♯', 'mi', 'fa', 'fa♯', 'sol', 'sol♯', 'la', 'la♯', 'si'];
function showVillage(i) {
  const v = vill[i];
  const sentence = (v.desc || '').split(/(?<=\.)\s/)[0];
  const LAD = [81, 83, 86, 88, 90, 93, 95, 98];
  const midi = v.bellMidi || LAD[Math.max(0, Math.min(LAD.length - 1, Math.round(((v.alt - 950) / 1300) * (LAD.length - 1))))];
  card.querySelector('h2').textContent = v.name;
  card.querySelector('.alt').textContent = `${v.altSampled ? '≈ ' : ''}${Math.round(v.alt)} m · ${v.muni}`;
  card.querySelector('.desc').textContent = sentence;
  card.querySelector('.note').textContent = `La seva nota: ${NOTE[midi % 12]}${Math.floor(midi / 12) - 1}`;
  card.hidden = false; card.classList.remove('pop'); void card.offsetWidth; card.classList.add('pop');
  litUntil.set(v.name, performance.now() / 1000 + 1.6);
  if (ensureAudio()) {
    if (!audioOn) setSound(true);
    audio.bell(midi, ctx.currentTime + 0.01, 0.9);
    hammerT = performance.now() / 1000;
  }
}
card.querySelector('.close').addEventListener('click', () => { card.hidden = true; });
labelsEl.addEventListener('keydown', (e) => { const b = e.target.closest('.plate'); if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); showVillage(+b.dataset.i); } });

// ---------------------------------------------------------------- input: orbit / scrub / pinch / wheel
const pointers = new Map();
let gesture = null; // {type:'orbit'|'scrub'|'pinch', ...}
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function ndcOf(x, y) { ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1); return ndc; }
function platformAngle(x, y) { // angle (world) of the pointer on the platform's plane
  ray.setFromCamera(ndcOf(x, y), camera);
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(YT + 0.2));
  const hit = new THREE.Vector3(); if (!ray.ray.intersectPlane(plane, hit)) return null;
  return { a: Math.atan2(hit.z, hit.x), r: Math.hypot(hit.x, hit.z) };
}
function hitPoint(x, y) {
  ray.setFromCamera(ndcOf(x, y), camera);
  const hits = ray.intersectObjects([D.group.userData.terrain, M.box], true);
  return hits.length ? hits[0].point : null;
}
let wasMode = null, tapStart = null;
const surface = (e) => e.target === canvas || !!(e.target.closest && e.target.closest('.plate'));
let platePick = -1;
addEventListener('pointerdown', (e) => {
  if (!surface(e)) return;
  if (e.pointerType !== 'mouse' || e.button === 0) e.preventDefault();
  try { canvas.setPointerCapture(e.pointerId); } catch { /* ok */ }
  const pl = e.target.closest && e.target.closest('.plate'); platePick = pointers.size === 0 && pl ? +pl.dataset.i : -1;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ctx && ctx.state === 'suspended') ctx.resume();
  if (pointers.size > 1) platePick = -1;
  if (pointers.size === 1) {
    tapStart = { x: e.clientX, y: e.clientY, t: performance.now() };
    const pa = platformAngle(e.clientX, e.clientY);
    const onTerrain = ray.intersectObject(D.group.userData.terrain, false).length > 0 || (pa && pa.r < 1.1);
    if (onTerrain && pa) {
      gesture = { type: 'scrub', a: pa.a, started: false, x: e.clientX, y: e.clientY };
    } else gesture = { type: 'orbit', x: e.clientX, y: e.clientY };
  } else if (pointers.size === 2) {
    if (gesture && gesture.type === 'scrub' && gesture.started) endScrub();
    const [a, b] = [...pointers.values()];
    gesture = { type: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, dist0: view.dist, focus: hitPoint((a.x + b.x) / 2, (a.y + b.y) / 2), target0: target.clone() };
  }
});
addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (!gesture) return;
  if (gesture.type === 'orbit') {
    view.az -= dx * 0.0065; view.el = Math.max(0.06, Math.min(1.35, view.el + dy * 0.0045)); needsRender = true;
  } else if (gesture.type === 'scrub') {
    if (!gesture.started && Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) < 6) return;
    if (!gesture.started) { gesture.started = true; wasMode = mode; if (mode === 'run' && audio) audio.cancelAfter(ctx.currentTime); mode = 'hand'; ensureAudio(); if (!audioOn && ctx) setSound(true); }
    const pa = platformAngle(e.clientX, e.clientY); if (!pa) return;
    let d = pa.a - gesture.a; d = Math.atan2(Math.sin(d), Math.cos(d)); gesture.a = pa.a;
    const np = pos - (d * STEPS) / (2 * Math.PI);
    crossings(pos, np, true); pos = np; needsRender = true;
  } else if (gesture.type === 'pinch' && pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), s = d / gesture.d;
    zoomTo(gesture.dist0 / s, gesture.focus, gesture);
  }
});
function zoomTo(nd, focus, g) {
  nd = Math.max(view.minD, Math.min(view.maxD, nd));
  // pull the orbit target towards what is under the fingers as we zoom in; back home as we zoom out
  const k = THREE.MathUtils.clamp(1 - nd / homeDist, 0, 0.92);
  if (focus && nd < homeDist) target.copy(HOME).lerp(focus, k);
  else target.lerp(HOME, 0.25);
  // aiming at the movement behind the glass: come down to look through the window
  if (focus && focus.y < YT - 0.1 && nd < homeDist) view.el += (0.3 - view.el) * Math.min(1, k * 0.6);
  view.dist = nd; needsRender = true;
}
function endScrub() {
  if (wasMode === 'run' && run) { const done = pos - run.startPos; const left = Math.max(8, Math.round(run.steps - Math.abs(done))); startRun(left, true); }
  else if (wasMode === 'demo') mode = 'demo';
  else mode = 'still';
}
const endPointer = (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (gesture && gesture.type === 'scrub') {
    if (gesture.started) endScrub();
    else if (tapStart && performance.now() - tapStart.t < 450) tapAt(e.clientX, e.clientY);
  } else if (gesture && gesture.type === 'orbit' && tapStart && performance.now() - tapStart.t < 350 && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) < 8) tapAt(e.clientX, e.clientY);
  if (pointers.size === 0) gesture = null;
  else if (pointers.size === 1) { const [p] = [...pointers.values()]; gesture = { type: 'orbit', x: p.x, y: p.y }; }
};
addEventListener('pointerup', endPointer);
addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); const f = Math.exp(e.deltaY * 0.0012); zoomTo(view.dist * f, f < 1 ? hitPoint(e.clientX, e.clientY) : null); }, { passive: false });
let lastTap = 0;
function tapAt(x, y) {
  if (platePick >= 0) { showVillage(platePick); platePick = -1; lastTap = 0; return; }
  // nearest village plate/anchor within 28 px
  let best = -1, bd = 28;
  for (const p of plates) {
    if (!p.shown) continue;
    _v.copy(D.anchors[p.i]).applyMatrix4(platform.matrixWorld).project(camera);
    const sx = (_v.x * 0.5 + 0.5) * innerWidth, sy = (-_v.y * 0.5 + 0.5) * innerHeight;
    const d = Math.hypot(sx - x, sy - y); if (d < bd) { bd = d; best = p.i; }
  }
  const now = performance.now();
  if (best >= 0) { showVillage(best); lastTap = 0; return; }
  if (now - lastTap < 330) { // double tap: zoom to what is there, or back home
    if (view.dist < homeDist * 0.7) { view.dist = homeDist; target.copy(HOME); }
    else { const h = hitPoint(x, y); if (h) { target.copy(h); view.dist = homeDist * 0.34; } }
    needsRender = true; lastTap = 0; return;
  }
  lastTap = now;
  card.hidden = true;
}

// ---------------------------------------------------------------- UI buttons
$('#wind').addEventListener('click', wind);
$('#sound').addEventListener('click', () => { if (ensureAudio()) setSound(!audioOn); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (ctx && ctx.state === 'running') ctx.suspend(); }
  else { lastFrameT = performance.now(); if (ctx) ctx.resume(); }
});

// ---------------------------------------------------------------- frame loop
let lastFrameT = performance.now();
const springEl = $('#spring');
function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.1, (now - lastFrameT) / 1000); lastFrameT = now; frame++;
  if (audio && !audioWarm) audioWarm = audio.warm(mode === 'winding' ? 3 : 1);
  const t = now / 1000;
  const prev = pos;
  if (mode === 'demo') pos += dt / BASE_STEP;
  else if (mode === 'winding') {
    M.key.rotation.x += dt * 9;
    if (performance.now() / 1000 - windT0 > 1.15) startRun(RUN_STEPS);
  } else if (mode === 'run') {
    pos = run.posAt(audioNow());
    if (audioNow() >= run.end) { mode = 'still'; run = null; }
  }
  if (mode !== 'hand') crossings(prev, pos, false);
  const dp = pos - prev;
  mechPhase += Math.abs(dp) * 0.5;
  const moving = Math.abs(dp) > 1e-6 || mode === 'winding';

  // mechanism
  platform.rotation.y = (2 * Math.PI * pos) / STEPS;
  M.cylinder.rotation.x = (2 * Math.PI * pos) / STEPS;
  cloudRing.rotation.y = -(2 * Math.PI * pos) / STEPS * 0.37 + 0.4;
  M.fly.rotation.y += dp * 2.6;
  M.barrel.rotation.x -= dp * 0.012;
  if (mode === 'run') M.key.rotation.x -= dp * 0.06;
  const tt = performance.now() / 1000;
  M.comb.update(tt);
  // bell hammer: lift and strike
  const ha = tt - hammerT; M.bell.hammer.rotation.z = ha >= 0 && ha < 0.5 ? Math.sin(Math.min(1, ha / 0.06) * Math.PI) * 0.35 * Math.exp(-ha * 6) : 0;
  M.bell.bell.rotation.z = ha >= 0 && ha < 1.5 ? Math.sin(ha * 40) * 0.05 * Math.exp(-ha * 4) : 0;
  animateDiorama(D, mechPhase, t);

  // spring gauge
  const spring = mode === 'run' && run ? 1 - (pos - run.startPos) / run.steps : mode === 'winding' ? Math.min(1, (performance.now() / 1000 - windT0) / 1.1) : 0;
  springEl.style.strokeDashoffset = (100 - spring * 100).toFixed(1);

  placeCamera();
  if (frame % 6 === 0 || needsRender) occlusionPass();
  updateLabels();
  // only render when something changes
  const animating = moving || needsRender || (tt - hammerT < 1.5) || M.comb.pluck.some((p) => tt - p < 1.2);
  if (animating || frame % 30 === 0) {
    mirrorFrame = frame;
    renderer.render(scene, camera);
    needsRender = false;
    if (!document.documentElement.dataset.ready) {
      document.documentElement.dataset.ready = 'true';
      statusEl.remove();
    }
  }
}
// throttle the mirror: re-render its reflection every other drawn frame, without re-rendering shadows
let mirrorFrame = 0;
{
  const orig = M.mirror.onBeforeRender;
  let n = 0;
  M.mirror.onBeforeRender = function (r, s, c) {
    if (n++ % 2 !== 0) return;
    const au = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
    orig.call(this, r, s, c);
    r.shadowMap.autoUpdate = au;
  };
}
addEventListener('resize', resize);
resize();
view.dist = homeDist;
placeCamera();
requestAnimationFrame(tick);
window.__box = { pause() { mode = 'still'; }, focusLocal(u, v, dist, el = 0.6, az = view.az) { const p = D.posOf(u, v, 0).applyMatrix4(platform.matrixWorld); target.copy(p); view.dist = dist; view.el = el; view.az = az; needsRender = true; }, info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geos: renderer.info.memory.geometries, tex: renderer.info.memory.textures }), look(az, el, dist, x, y, z) { view.az = az; view.el = el; view.dist = dist; if (x !== undefined) target.set(x, y, z); needsRender = true; }, get pos() { return pos; }, get mode() { return mode; }, tune, view, target, wind, setSound, showVillage, homeDist: () => homeDist, needs: () => { needsRender = true; } };
