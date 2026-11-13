// Diorama — the Cerdanya as a toy island floating among the clouds.
// three.js scene graph: one height-field island, a few thousand instanced little
// things, cumulus made of balls, and DOM name tags.
import * as THREE from './vendor/three.module.min.js';
import { U, makeNoiseTexture } from './paint.js';
import { buildTerrain, yToMetres } from './terrain.js';
import { buildThings } from './things.js';
import { makeBackdrop, makeClouds } from './sky.js';
import { makeRig } from './rig.js';
import { makeLabels } from './labels.js';
import { makeWaterfall, makeCrumbs, makeBalloons } from './extras.js';

const canvas = document.getElementById('scene');
const here = (f) => new URL(f, import.meta.url);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance', stencil: false });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // colours are mixed as paint and written as they are
renderer.setClearColor(0x6fb1ec);
let ratio = Math.min(window.devicePixelRatio || 1, 2);
const scene = new THREE.Scene(); scene.matrixWorldAutoUpdate = true;
const camera = new THREE.PerspectiveCamera(30, 1, 1, 1000);

U.uNoise.value = makeNoiseTexture();

const loadTexture = (url) => new Promise((res, rej) => new THREE.TextureLoader().load(url, res, undefined, rej));

async function start() {
  const [meta, ground, geo] = await Promise.all([
    fetch(here('./data/meta.json')).then((r) => r.json()),
    loadTexture(here('./data/ground.webp').href),
    fetch('/data/places.geojson').then((r) => r.json()),
  ]);
  U.uSun.value.fromArray(meta.sun).normalize(); // the bake painted the ground shadows for this sun
  ground.colorSpace = THREE.NoColorSpace; ground.flipY = false; ground.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  ground.minFilter = THREE.LinearMipmapLinearFilter; ground.generateMipmaps = true; ground.needsUpdate = true;

  const land = await buildTerrain(meta, ground);
  const things = await buildThings(meta, land);
  const VIEW = { portrait: { az: -1.2, pitch: 0.74 }, landscape: { az: 0.3, pitch: 0.66 } };
  const backdrop = makeBackdrop(), clouds = makeClouds(VIEW[innerWidth < innerHeight ? 'portrait' : 'landscape'].az), crumbs = makeCrumbs(meta.sizeKm);
  scene.add(backdrop, land.under, land.land, things, makeWaterfall(land.spout), crumbs.group, clouds.group);

  // places → world
  const M = meta.mercator;
  const places = geo.features.map((f) => {
    const [lng, lat] = f.geometry.coordinates, r = (lat * Math.PI) / 180;
    const x = (((lng + 180) / 360) * M.world - M.originPx[0]) * M.kmPerPx;
    const z = (((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * M.world - M.originPx[1]) * M.kmPerPx;
    const y = land.heightAt(x, z), a = f.properties.altitude;
    return { ...f.properties, x, y, z, metres: a ?? Math.round(yToMetres(y) / 10) * 10, exact: a != null };
  }).filter((p) => land.isLand(p.x, p.z));
  const labels = makeLabels(document.getElementById('labels'), places, camera);
  const balloons = makeBalloons(['Puigcerdà', 'Bellver de Cerdanya', 'Sallagosa', 'Alp'].map((n) => places.find((p) => p.name === n)).filter(Boolean));
  scene.add(balloons.group);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches; // no idle animation then: draw only when the camera moves

  const rig = makeRig(camera, canvas, { x: meta.sizeKm[0] * 0.46, z: meta.sizeKm[1] * 0.46 }, (x, z) => (land.isLand(x, z) ? Math.max(0.3, land.heightAt(x, z)) : 1.3));

  // ── size and the opening view ──
  let W = 0, H = 0, pxPerKm = 1;
  const corner = new THREE.Vector3();
  function frameIsland() {
    const portrait = W < H;
    const view = portrait ? VIEW.portrait : VIEW.landscape;
    const fov0 = camera.fov; camera.fov = portrait ? 34 : 28; camera.updateProjectionMatrix(); // the model is framed with its own lens
    // find the distance at which the whole outline (and a little of what hangs below) fits
    const fits = (dist) => {
      rig.set({ x: 0, z: 0, dist, ...view });
      const padX = portrait ? 0.93 : 0.86, top = portrait ? 0.74 : 0.7, bottom = -0.84;
      for (let i = 0; i < land.outline.length; i += 3 * 6) {
        for (const dy of [0, -3.5]) {
          corner.set(land.outline[i], dy ? -3.5 : land.outline[i + 1] + 0.4, land.outline[i + 2]).project(camera);
          if (Math.abs(corner.x) > padX || corner.y > top || corner.y < bottom) return false;
        }
      }
      return true;
    };
    rig.lim.maxDist = 2000;
    let lo = 20, hi = 900;
    for (let i = 0; i < 18; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
    rig.lim.maxDist = hi * 1.3;
    rig.set({ x: 0, z: 0, dist: hi, ...view });
    // centre what we see between the top bar and the bottom edge
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
    for (let i = 0; i < land.outline.length; i += 3 * 6) for (const dy of [0, 1]) {
      corner.set(land.outline[i], dy ? -3.5 : land.outline[i + 1] + 0.4, land.outline[i + 2]).project(camera);
      x0 = Math.min(x0, corner.x); x1 = Math.max(x1, corner.x); y0 = Math.min(y0, corner.y); y1 = Math.max(y1, corner.y);
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 + 0.03;
    // shift the target by that screen offset, measured on the ground plane
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const halfH = Math.tan((camera.fov * Math.PI) / 360) * hi, halfW = halfH * camera.aspect;
    const fwd = new THREE.Vector3(up.x, 0, up.z).normalize().multiplyScalar((cy * halfH) / Math.sin(view.pitch));
    homes.model = { x: right.x * cx * halfW + fwd.x, z: right.z * cx * halfW + fwd.z, dist: hi, ...view };
    // the valley: low over the south side of the plain, looking across it and up towards Puigcerdà,
    // so the fields run off into the distance and the Pyrenees stand behind
    const a = places.find((p) => p.name === 'Bellver de Cerdanya'), b = places.find((p) => p.name === 'Puigcerdà');
    if (a && b) {
      let nx = -(b.z - a.z), nz = b.x - a.x; if (nz < 0) { nx = -nx; nz = -nz; }   // across the valley, towards the south
      const az = Math.atan2(nx, nz) + (portrait ? 0.45 : 0.25), t = 0.58;
      homes.valley = { x: a.x + (b.x - a.x) * t - 1, z: a.z + (b.z - a.z) * t - 2, dist: portrait ? 20 : 17, az, pitch: portrait ? 0.36 : 0.3 };
    } else homes.valley = homes.model;
    camera.fov = fov0; camera.updateProjectionMatrix();
    rig.lim.home = homes[mode];
    rig.set(rig.lim.home);
  }
  const homes = {};
  let mode = 'valley';
  const fovOf = () => (W < H ? 34 : 28) + (mode === 'valley' ? 10 : 0);
  const buttons = [...document.querySelectorAll('.views button')];
  for (const btn of buttons) btn.addEventListener('click', () => {
    mode = btn.dataset.view; rig.lim.home = homes[mode];
    for (const b of buttons) b.setAttribute('aria-pressed', String(b === btn));
    rig.flyTo(homes[mode]); redraw = true;
  });
  let first = true;
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h || (w === W && h === H)) return;
    const turned = first || (W < H) !== (w < h); W = w; H = h; first = false;
    renderer.setPixelRatio(ratio); renderer.setSize(W, H, false);
    camera.aspect = W / H; camera.fov = fovOf(); camera.updateProjectionMatrix();
    backdrop.material.uniforms.uAspect.value = W / H;
    if (turned) frameIsland(); else rig.place();
  }
  new ResizeObserver(resize).observe(canvas); resize();

  // ── taps on name tags ──
  let down = null, redraw = true;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; canvas.classList.add('grabbing'); });
  canvas.addEventListener('pointerup', (e) => {
    canvas.classList.remove('grabbing');
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8 && performance.now() - down.t < 500 && labels.tap(e.clientX, e.clientY)) { labels.update(pxPerKm); redraw = true; }
    down = null;
  });
  canvas.addEventListener('pointercancel', () => { down = null; canvas.classList.remove('grabbing'); });
  canvas.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !e.buttons) canvas.classList.toggle('point', !!labels.at(e.clientX, e.clientY)); });
  canvas.addEventListener('dblclick', (e) => { rig.zoomAt(e.clientX, e.clientY, 0.5, 0.006); e.preventDefault(); });
  document.addEventListener('gesturestart', (e) => e.preventDefault()); // no page zoom on iOS
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); setTimeout(() => location.reload(), 300); });
  addEventListener('keydown', (e) => {
    const s = rig.state, step = s.dist * 0.12, c = Math.cos(s.az), n = Math.sin(s.az);
    const k = { ArrowLeft: { x: s.x - c * step, z: s.z + n * step }, ArrowRight: { x: s.x + c * step, z: s.z - n * step }, ArrowUp: { x: s.x - n * step, z: s.z - c * step }, ArrowDown: { x: s.x + n * step, z: s.z + c * step },
      '+': { dist: s.dist * 0.75 }, '=': { dist: s.dist * 0.75 }, '-': { dist: s.dist / 0.75 }, q: { az: s.az + 0.35 }, e: { az: s.az - 0.35 }, 0: rig.lim.home }[e.key];
    if (k) { rig.flyTo(k); e.preventDefault(); }
  });

  // ── the loop: full speed while the camera moves, a slow tick for the clouds otherwise ──
  let last = performance.now(), lastDraw = 0, slow = 0, slowN = 0, ready = false, forest = 1, wasMoving = false;
  const t0 = last;
  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) { last = now; return; }
    const dt = Math.min(64, now - last); last = now;
    let moved = rig.update(dt);
    const fov = fovOf(); // the lens eases with the view: wider for the valley
    if (Math.abs(camera.fov - fov) > 0.02) { camera.fov += (fov - camera.fov) * (1 - Math.exp(-dt * 0.005)); camera.updateProjectionMatrix(); moved = true; }
    if (!moved && !redraw && (still ? ready : now - lastDraw < 32)) return;
    // if moving is heavy on this device, first draw fewer pixels, then fewer trees
    // (only back-to-back moving frames are timed, so a resting finger does not count as slowness)
    if (moved && wasMoving) {
      slow += dt;
      if (++slowN === 45) {
        const avg = slow / 45; slow = slowN = 0;
        if (avg > 25 && ratio > 1) { ratio = Math.max(1, ratio - 0.35); renderer.setPixelRatio(ratio); renderer.setSize(W, H, false); }
        else if (avg > 29 && forest > 0.45) { forest -= 0.2; things.userData.thin(forest); }
      }
    }
    wasMoving = moved;
    lastDraw = now; redraw = false;
    const s = rig.state, time = still ? 40 : (now - t0) / 1000;
    U.uTime.value = time; U.uCam.value.copy(camera.position);
    U.uFog.value.set(s.dist - 8, 46 + s.dist * 0.2, 0.42);
    backdrop.material.uniforms.uShift.value = (0.72 - s.pitch) * 0.22;
    clouds.update(time, THREE.MathUtils.smoothstep(s.dist, 24, 44)); crumbs.update(time); balloons.update(time);
    if (!still) things.userData.graze(time);
    renderer.render(scene, camera);
    if (moved || !ready) { pxPerKm = H / (2 * Math.tan((camera.fov * Math.PI) / 360) * s.dist); labels.update(pxPerKm); }
    if (!ready) { ready = true; document.documentElement.dataset.ready = 'true'; }
  }
  requestAnimationFrame(frame);
  window.__diorama = { rig, renderer, scene, camera, places, land, info: () => ({ ...renderer.info.render, ratio, things: things.userData.triangles }) };
}

start().catch((err) => {
  console.error(err);
  document.getElementById('wait').textContent = 'No s’ha pogut muntar la maqueta.';
});
