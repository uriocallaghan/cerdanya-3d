// Pastís — the Cerdanya as a celebration cake. Scene assembly, camera, labels, the slice.
import * as THREE from 'three';
import { loadData, rng, compose } from './util.js';
import { buildPiece, wedgeField, shellBorder, topMaterial, wallMaterial } from './cake.js';
import * as D from './deco.js';
import { makeLights, makeEnv, makeStand, makeDoily, makeTable, makeFloor, makeKitchen, makeProps, makePlate, makeFork, LIGHT_DIR, TABLE_Y } from './room.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const canvas = document.getElementById('c');
const isPhone = matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 600;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 0.9;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#ecdcc6');
const camera = new THREE.PerspectiveCamera(35, 1, 0.03, 600);

const data = await loadData('./');
const T = data.terrain;
T.BASE = 1.45; // a tall celebration cake: more sponge layers under the valley

// ---------- textures for the fondant
const tex = (img, srgb) => {
  const t = new THREE.Texture(img); t.flipY = false; t.needsUpdate = true;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
};
const coverTex = tex(data.cover, true), infoTex = tex(data.info, false);

// ---------- lights, room
const lights = makeLights(scene);
scene.environment = makeEnv(renderer);
scene.environmentIntensity = 0.45;
const stand = makeStand(); scene.add(stand);
scene.add(makeDoily());
scene.add(makeTable(renderer.capabilities.getMaxAnisotropy()));
scene.add(makeKitchen(), makeFloor(), makeProps());
const plate = makePlate(); plate.position.set(-2.7, TABLE_Y, 8.3); plate.scale.setScalar(1.18); scene.add(plate);
const fork = makeFork(); fork.position.set(-4.3, TABLE_Y + 0.17, 7.4); fork.rotation.set(0, 2.1, -0.06); fork.scale.setScalar(1.05); scene.add(fork);
lights.key.shadow.mapSize.set(isPhone ? 2048 : 4096, isPhone ? 2048 : 4096);

// ---------- the slice: a wedge from the middle of the plain towards the Cadí
const [ax, ay] = T.lngLat(1.842, 42.432);
const WEDGE = { ax, ay, th: Math.PI / 2 + 0.38, al: 0.27 };
const wedge = wedgeField(WEDGE);
const inSlice = (px, py) => wedge(px, py) > 0;

const restG = new THREE.Group(), sliceG = new THREE.Group();
sliceG.matrixAutoUpdate = false;
scene.add(restG, sliceG);
const topMat = topMaterial(T, coverTex, infoTex, LIGHT_DIR);
const wallMat = wallMaterial(T, coverTex);
const pipeMat = new THREE.MeshPhysicalMaterial({ color: '#fff6e8', roughness: 0.45, sheen: 0.6, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.4, emissive: new THREE.Color('#3b342c') });
const pieces = [buildPiece(T, wedge, -1), buildPiece(T, wedge, 1)];
pieces.forEach((pc, i) => {
  const g = i ? sliceG : restG;
  const top = new THREE.Mesh(pc.top, topMat); top.receiveShadow = true; top.castShadow = true;
  const wall = new THREE.Mesh(pc.wall, wallMat); wall.receiveShadow = true; wall.castShadow = true;
  const pipe = new THREE.Mesh(shellBorder(T, pc.chains), pipeMat); pipe.receiveShadow = true; pipe.castShadow = true;
  const rim = new THREE.Mesh(shellBorder(T, pc.chains, 0.03, true), pipeMat); rim.receiveShadow = true; rim.castShadow = true;
  g.add(top, wall, pipe, rim);
});
const add2 = (pair) => { restG.add(pair[0]); sliceG.add(pair[1]); };
const closeOnly = []; // tiny sugar work only drawn when the camera is near

// ---------- trees
const R = rng(99);
{
  const firs = [], roses = [];
  const greens = ['#62b062', '#55a35c', '#6fbd69', '#5aa862', '#4a9658'].map((c) => new THREE.Color(c));
  const choc = new THREE.Color('#6b4330');
  const tr = data.scatter.trees;
  for (let i = 0; i < tr.length; i += 3) {
    const px = tr[i], py = tr[i + 1], rr = tr[i + 2] / 99;
    if (R() < 0.42) continue;
    const e = T.e(px, py), y = T.yOfE(e);
    const rosette = e < 1235;
    const s = (rosette ? 0.72 : 0.7) + rr * 0.36;
    const m = compose(T.wx(px), y - 0.004, T.wz(py), 0, rr * 40, 0, s);
    const c = rosette ? new THREE.Color().setHSL(0.26 + rr * 0.05, 0.5, 0.47 + rr * 0.08) : (R() < 0.08 ? choc : greens[(rr * 97 | 0) % greens.length]).clone().multiplyScalar(0.92 + R() * 0.2);
    (rosette ? roses : firs).push({ px, py, m, c });
  }
  add2(D.splitInstances(D.firGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }), firs, inSlice));
  add2(D.splitInstances(D.rosetteGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }), roses, inSlice));
}

// ---------- villages: gingerbread houses and churches
const places = data.places.features.map((f) => {
  const p = f.properties; const [px, py] = T.lngLat(...f.geometry.coordinates);
  return { name: p.name, prio: p.priority, alt: p.altitude, desc: p.description, kind: p.kind, px, py };
}).filter((p) => T.m(p.px, p.py) > 0.55);
{
  const atlas = D.gingerAtlas();
  const wallM = new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.78 });
  const roofM = new THREE.MeshPhysicalMaterial({ map: atlas, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.12 });
  const H = D.houseGeometries(), C = D.churchGeometries(false), B = D.churchGeometries(true);
  const houses = [], churches = [], bells = [];
  const taken = [];
  const free = (x, z, d) => taken.every(([a, b, r]) => Math.hypot(a - x, b - z) > d + r);
  for (const pl of places) {
    const n = { 4: 26, 3: 13, 2: 7, 1: 3 }[pl.prio] || 2;
    const rad = 0.035 + 0.029 * Math.sqrt(n);
    const ori = R() * Math.PI * 2;
    const cx = T.wx(pl.px), cz = T.wz(pl.py);
    if (pl.prio >= 2) {
      const ang = ori + (R() - 0.5) * 0.3;
      const y = T.yw(cx, cz);
      const it = { px: pl.px, py: pl.py, m: compose(cx, y - 0.002, cz, 0, ang, 0, pl.prio >= 3 ? 1.15 : 1), c: new THREE.Color(1, 1, 1) };
      (pl.name === 'Puigcerdà' ? bells : churches).push(it);
      taken.push([cx, cz, 0.05]);
    }
    let placed = 0;
    for (let k = 0; k < n * 30 && placed < n; k++) {
      const a = R() * Math.PI * 2, d = Math.sqrt(R()) * rad;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      const px = T.px(x), py = T.py(z);
      if (T.m(px, py) < 0.7 || T.normal(px, py).y < 0.9 || !free(x, z, 0.031)) continue;
      taken.push([x, z, 0.031]);
      const ang = ori + Math.round(R() * 3) * (Math.PI / 2) + (R() - 0.5) * 0.35;
      const s = 0.85 + R() * 0.3;
      const tint = new THREE.Color().setHSL(0.07 + R() * 0.02, 0.15, 0.9 + R() * 0.1);
      houses.push({ px, py, m: compose(x, T.yw(x, z) - 0.002, z, 0, ang, 0, s * 1.2), c: tint });
      placed++;
    }
  }
  for (const [list, geo] of [[houses, H], [churches, C], [bells, B]]) {
    add2(D.splitInstances(geo.walls, wallM, list, inSlice));
    add2(D.splitInstances(geo.roof, roofM, list, inSlice));
  }
}

// ---------- marzipan flocks and herds, sugar flowers
{
  const animals = (centers, n0, n1, spread, geo, tintFn) => {
    const items = [];
    for (const [cxp, cyp] of centers) {
      const n = n0 + Math.floor(R() * (n1 - n0));
      const heading = R() * Math.PI * 2;
      for (let k = 0; k < n; k++) {
        const a = R() * Math.PI * 2, d = Math.sqrt(R()) * spread;
        const px = cxp + (Math.cos(a) * d) / T.S, py = cyp + (Math.sin(a) * d) / T.S;
        if (T.m(px, py) < 0.7) continue;
        const x = T.wx(px), z = T.wz(py);
        items.push({ px, py, m: compose(x, T.yw(x, z) - 0.001, z, 0, heading + (R() - 0.5) * 1.6, 0, 0.95 + R() * 0.2), c: tintFn() });
      }
    }
    return items;
  };
  const marz = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.62, sheen: 0.6, sheenColor: new THREE.Color('#ffffff') });
  add2(D.splitInstances(D.sheepGeometry(), marz, animals(data.scatter.flocks, 7, 13, 0.07, null, () => new THREE.Color(1, 1, 1).multiplyScalar(0.94 + R() * 0.06)), inSlice));
  add2(D.splitInstances(D.cowGeometry(), marz, animals(data.scatter.herds, 3, 6, 0.06, null, () => new THREE.Color(1, 1, 1)), inSlice));
  const fl = data.scatter.flowers, kinds = [[], [], []];
  for (let i = 0; i < fl.length; i += 3) {
    const px = fl[i], py = fl[i + 1], k = fl[i + 2];
    const x = T.wx(px), z = T.wz(py);
    kinds[k].push({ px, py, m: compose(x, T.yw(x, z) - 0.002, z, 0, R() * 6.28, 0, 0.9 + R() * 0.5) });
  }
  const flM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
  kinds.forEach((list, k) => { const pr = D.splitInstances(D.flowerGeometry(k), flM, list, inSlice, { cast: false }); closeOnly.push(...pr); add2(pr); });
}

// ---------- sugar sprinkles (jimmies + nonpareils) dusted over the plain and around villages
{
  const items = [];
  const heads = places.filter((p) => p.prio >= 2);
  for (let k = 0; k < 40000 && items.length < 4200; k++) {
    let px, py;
    if (R() < 0.6) { const h = heads[(R() * heads.length) | 0]; const a = R() * 6.283, d = Math.sqrt(R()) * (0.12 + h.prio * 0.04) / T.S; px = h.px + Math.cos(a) * d; py = h.py + Math.sin(a) * d; }
    else { px = R() * T.CW; py = R() * T.CH; if (T.e(px, py) > 1300) continue; }
    if (T.m(px, py) < 0.65) continue;
    const x = T.wx(px), z = T.wz(py);
    items.push({ px, py, m: compose(x, T.yw(x, z) + 0.002, z, 0, R() * 6.28, (R() - 0.5) * 0.3, 0.2 + R() * 0.08), c: D.SPRINKLE_COLS[(R() * D.SPRINKLE_COLS.length) | 0] });
  }
  const pr = D.splitInstances(D.sprinkleGeometry(), new THREE.MeshPhysicalMaterial({ roughness: 0.28, clearcoat: 0.7 }), items, inSlice, { cast: false });
  closeOnly.push(...pr); add2(pr);
}

// ---------- toasted meringue kisses on the snowy summits
{
  const mr = data.scatter.meringues, items = [];
  for (let i = 0; i < mr.length; i += 3) {
    const px = mr[i], py = mr[i + 1], rr = mr[i + 2] / 99;
    const x = T.wx(px), z = T.wz(py);
    items.push({ px, py, m: compose(x, T.yw(x, z) - 0.006, z, 0, rr * 30, 0, 0.75 + rr * 0.6) });
  }
  const mm = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, sheen: 0.8, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.4, emissive: new THREE.Color('#5a5650') });
  add2(D.splitInstances(D.meringueGeometry(), mm, items, inSlice));
}

// ---------- the Segre in blue royal icing
{
  const m = new THREE.MeshPhysicalMaterial({ color: '#7cc6ef', roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.04, sheen: 0.4, sheenColor: new THREE.Color('#e8f6ff'), emissive: new THREE.Color('#0b2a40'), envMapIntensity: 1.4 });
  const [a, b] = D.riverGeometry(T, data.scatter.rivers, inSlice);
  const ma = new THREE.Mesh(a, m), mb = new THREE.Mesh(b, m);
  ma.receiveShadow = mb.receiveShadow = true;
  restG.add(ma); sliceG.add(mb);
}

// ---------- cotton candy clouds on paper sticks
{
  const cm = D.cloudMaterial();
  const sm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  const spots = [[1.93, 42.565, 0.95, 1.0], [1.62, 42.468, 0.75, 0.85], [2.105, 42.535, 0.85, 0.9], [2.14, 42.405, 0.7, 0.8]];
  spots.forEach(([lng, lat, sc, hh], i) => {
    const [px, py] = T.lngLat(lng, lat);
    const x = T.wx(px), z = T.wz(py), y = T.yw(x, z);
    const stickLen = hh + 0.25;
    const stick = new THREE.Mesh(D.stickGeometry(stickLen), sm);
    stick.position.set(x, y - 0.1, z); stick.castShadow = true;
    const cloud = new THREE.Mesh(D.cloudGeometry(11 + i * 7), cm);
    cloud.position.set(x, y + hh + 0.05, z); cloud.scale.setScalar(sc * 1.6); cloud.rotation.y = i * 1.7;
    cloud.castShadow = false; cloud.receiveShadow = false;
    (inSlice(px, py) ? sliceG : restG).add(stick, cloud);
  });
}

// ---------- sprinkles scattered on the stand, plaque at the front
{
  const items = [];
  for (let k = 0; k < 9000 && items.length < 800; k++) {
    const a = R() * Math.PI * 2, r = 4.0 + R() * 1.85;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (T.mw(x, z) > 0.2) continue;
    const ok = [0.12, 0.25].every((d) => T.mw(x + d, z) < 0.25 && T.mw(x - d, z) < 0.25 && T.mw(x, z + d) < 0.25 && T.mw(x, z - d) < 0.25);
    if (!ok) continue;
    items.push({ px: T.px(x), py: T.py(z), m: compose(x, 0.014, z, 0, R() * 6.28, (R() - 0.5) * 0.2), c: D.SPRINKLE_COLS[(R() * D.SPRINKLE_COLS.length) | 0] });
  }
  const sp = D.splitInstances(D.sprinkleGeometry(), new THREE.MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 0.6 }), items, () => false, { cast: false });
  restG.add(sp[0]);
  const pq = D.plaque();
  // find the cake's front edge near x ≈ 0.6 and stand the plaque in front of it
  let zEdge = 0; for (let z = 5.5; z > 0; z -= 0.02) if (T.mw(0.7, z) > 0.4) { zEdge = z; break; }
  const zp = Math.min(zEdge + 0.75, 5.1);
  pq.scale.setScalar(1.45); pq.position.set(0.7, 0.47, zp); pq.rotation.x = -0.36;
  scene.add(pq);
}

// ---------- camera + controls (limited orbit, pinch zoom, two-finger pan)
const ctl = { theta: -0.06, phi: 0.92, dist: 20, target: new THREE.Vector3(0, 1.2, 0.55), fit: 20, fovV: 35 };
function fitCamera() {
  const w = innerWidth, h = innerHeight, asp = w / h;
  camera.aspect = asp;
  const portrait = asp < 1;
  const hf = THREE.MathUtils.degToRad(portrait ? 30 : 40);
  ctl.fovV = portrait ? THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hf / 2) / asp)), 30, 56) : 36;
  camera.fov = ctl.fovV; camera.updateProjectionMatrix();
  const tv = Math.tan(THREE.MathUtils.degToRad(ctl.fovV) / 2), th = tv * asp;
  const dW = 5.25 / th, dH = (portrait ? 4.7 : 5.6) / tv;
  ctl.fit = Math.max(dW, dH);
}
const clampCtl = () => {
  const close = THREE.MathUtils.clamp(1 - (ctl.dist - 0.9) / (ctl.fit * 0.6 - 0.9), 0, 1);
  ctl.phi = THREE.MathUtils.clamp(ctl.phi, 0.22, 1.12 + 0.24 * close);
  ctl.theta = THREE.MathUtils.clamp(ctl.theta, -1.35, 1.35);
  ctl.dist = THREE.MathUtils.clamp(ctl.dist, 0.75, ctl.fit * 1.3);
  ctl.target.x = THREE.MathUtils.clamp(ctl.target.x, -5.2, 5.2);
  const served = anim.state === 'cut' || anim.dir !== 0; // the plate in front is part of the scene then
  ctl.target.z = THREE.MathUtils.clamp(ctl.target.z, -4.3, served ? 8.5 : 4.6);
  if (anim.dir !== 0) return;
  const gy = THREE.MathUtils.clamp(T.yw(ctl.target.x, ctl.target.z), 1.4, 2.5);
  const yFar = served ? THREE.MathUtils.lerp(1.2, -0.6, THREE.MathUtils.clamp((ctl.target.z - 4) / 3, 0, 1)) : 1.2;
  ctl.target.y = THREE.MathUtils.lerp(yFar, gy + 0.03, T.mw(ctl.target.x, ctl.target.z) > 0.5 ? close : 0);
};
function applyCamera() {
  clampCtl();
  const sp = Math.sin(ctl.phi);
  camera.position.set(ctl.target.x + ctl.dist * sp * Math.sin(ctl.theta), ctl.target.y + ctl.dist * Math.cos(ctl.phi), ctl.target.z + ctl.dist * sp * Math.cos(ctl.theta));
  camera.lookAt(ctl.target);
  camera.updateMatrixWorld();
}
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  const prevFit = ctl.fit;
  fitCamera();
  ctl.dist *= ctl.fit / prevFit;
  invalidate();
}

// ray → cake surface (heightfield march), fallback to a plane
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pick(cx, cy) {
  ndc.set((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const o = ray.ray.origin, d = ray.ray.direction;
  let t = Math.max(0, (2.7 - o.y) / Math.min(-1e-4, d.y));
  const p = new THREE.Vector3();
  let prevT = t;
  for (let i = 0; i < 600; i++) {
    p.copy(o).addScaledVector(d, t);
    if (p.y < 0) break;
    const inside = T.mw(p.x, p.z) > 0.5;
    if (inside && p.y <= T.yw(p.x, p.z)) {
      let a = prevT, b = t;
      for (let k = 0; k < 12; k++) { const m = (a + b) / 2; p.copy(o).addScaledVector(d, m); if (p.y <= T.yw(p.x, p.z)) b = m; else a = m; }
      return p.copy(o).addScaledVector(d, b);
    }
    prevT = t; t += 0.02 + t * 0.002;
  }
  const tt = (1.0 - o.y) / d.y; return tt > 0 ? o.clone().addScaledVector(d, tt) : null;
}
function zoomAt(cx, cy, k) {
  const hit = pick(cx, cy);
  const nd = THREE.MathUtils.clamp(ctl.dist * k, 0.75, ctl.fit * 1.3);
  const f = 1 - nd / ctl.dist;
  ctl.dist = nd;
  if (hit) { ctl.target.x += (hit.x - ctl.target.x) * f; ctl.target.z += (hit.z - ctl.target.z) * f; }
}
function panBy(dx, dy) {
  const s = (2 * ctl.dist * Math.tan(THREE.MathUtils.degToRad(ctl.fovV) / 2)) / innerHeight;
  const right = new THREE.Vector3(Math.cos(ctl.theta), 0, -Math.sin(ctl.theta));
  const fwd = new THREE.Vector3(-Math.sin(ctl.theta), 0, -Math.cos(ctl.theta));
  ctl.target.addScaledVector(right, -dx * s).addScaledVector(fwd, (dy * s) / Math.max(0.45, Math.cos(ctl.phi)));
}
const ptrs = new Map();
let gesture = null, vel = { t: 0, p: 0 }, lastMove = 0, busy = false;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now(), btn: e.button, shift: e.shiftKey });
  vel = { t: 0, p: 0 };
  if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()];
    gesture = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, multi: true };
  } else gesture = { multi: false };
});
canvas.addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId); if (!p || busy) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (ptrs.size === 1 && !gesture.multi) {
    if (p.btn === 2 || p.btn === 1 || p.shift) panBy(dx, dy);
    else { ctl.theta -= dx * 0.0055; ctl.phi -= dy * 0.0045; vel = { t: -dx * 0.0055, p: -dy * 0.0045 }; }
  } else if (ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    if (gesture.d > 0) zoomAt(mx, my, gesture.d / d);
    panBy(mx - gesture.mx, my - gesture.my);
    gesture.d = d; gesture.mx = mx; gesture.my = my;
  }
  lastMove = performance.now();
  invalidate();
});
const endPtr = (e) => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  ptrs.delete(e.pointerId);
  const moved = Math.hypot(e.clientX - p.x0, e.clientY - p.y0);
  if (!gesture?.multi && moved < 8 && performance.now() - p.t0 < 400 && e.type === 'pointerup') onTap(e.clientX, e.clientY);
  if (ptrs.size === 0) { if (performance.now() - lastMove > 60 || reduced) vel = { t: 0, p: 0 }; gesture = null; invalidate(); }
  else gesture = { multi: true, d: 0, mx: 0, my: 0, ...(() => { const [a] = [...ptrs.values()]; return { mx: a.x, my: a.y }; })() };
};
canvas.addEventListener('pointerup', endPtr);
canvas.addEventListener('pointercancel', endPtr);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (busy) return; zoomAt(e.clientX, e.clientY, Math.exp(e.deltaY * 0.0012)); invalidate(); }, { passive: false });
let lastTap = 0;
canvas.addEventListener('dblclick', (e) => { if (!busy) { zoomAt(e.clientX, e.clientY, 0.45); invalidate(); } });

// ---------- village flags (piped lettering on sugar pennants, on toothpicks)
const labelsEl = document.getElementById('labels');
const FLAG_COLS = ['#ffd3df', '#d2f0dd', '#fff0b8', '#e6dbfb', '#d6ebfb', '#ffdcc4'];
const flags = places.map((pl, i) => {
  const el = document.createElement('div');
  el.className = 'flag p' + pl.prio;
  el.style.zIndex = String(pl.prio * 10);
  el.style.setProperty('--fc', FLAG_COLS[i % FLAG_COLS.length]);
  el.innerHTML = `<span class="pn">${pl.name}</span>`;
  labelsEl.appendChild(el);
  const x = T.wx(pl.px), z = T.wz(pl.py);
  return { pl, el, w: 0, h: 0, anchor: new THREE.Vector3(x, T.yw(x, z) + 0.004, z), slice: inSlice(pl.px, pl.py), on: false, sx: 0, sy: 0 };
});
const v3 = new THREE.Vector3();
function occluded(p) {
  const d = v3.copy(camera.position).sub(p); const L = d.length(); d.divideScalar(L);
  for (let t = 0.05; t < Math.min(L, 4); t += 0.06) {
    const x = p.x + d.x * t, y = p.y + d.y * t, z = p.z + d.z * t;
    if (y > 2.5) return false;
    if (T.mw(x, z) > 0.5 && y < T.yw(x, z) - 0.006) return true;
  }
  return false;
}
let sliceMoving = false;
const STAGGER = [0, 12, 24, 36, 48, 60].flatMap((e) => [[e, 0], [e, 1]]);
function updateLabels() {
  const W = innerWidth, H = innerHeight;
  const close = ctl.dist / ctl.fit;
  const minPrio = close > 0.36 ? 2 : close > 0.16 ? 1 : 0;
  const placed = [];
  const order = flags.slice().sort((a, b) => b.pl.prio - a.pl.prio);
  const P = new THREE.Vector3();
  for (const f of order) {
    let show = f.pl.prio >= minPrio && !(f.slice && sliceMoving);
    if (show) {
      P.copy(f.anchor); if (f.slice) P.applyMatrix4(sliceG.matrix);
      const ap = P.clone();
      P.project(camera);
      if (P.z > 1 || P.x < -1.1 || P.x > 1.1 || P.y < -1.1 || P.y > 1.1) show = false;
      else {
        if (!f.w) { f.w = f.el.firstChild.offsetWidth; f.fh = f.el.firstChild.offsetHeight; f.h = f.el.offsetHeight; }
        const sx = (P.x * 0.5 + 0.5) * W, sy = (-P.y * 0.5 + 0.5) * H;
        let ok = false;
        if (!occluded(ap)) for (const [extra, left] of STAGGER) {
          const st = f.h + extra;
          const rect = left ? [sx - f.w, sy - st, sx + 2, sy - st + f.fh] : [sx - 2, sy - st, sx + f.w, sy - st + f.fh];
          const stickR = [sx - 2, sy - st, sx + 2, sy];
          const hit = (r) => placed.some((q) => r[0] < q[2] + 2 && r[2] > q[0] - 2 && r[1] < q[3] + 1 && r[3] > q[1] - 1);
          if (rect[0] < 4 || rect[2] > W - 4 || rect[1] < 50 || hit(rect)) continue;
          placed.push(rect); ok = true;
          if (f.extra !== extra) { f.extra = extra; f.el.style.setProperty('--x', extra + 'px'); f.el.style.zIndex = String(f.pl.prio * 100 + 80 - extra); }
          if (f.left !== left) { f.left = left; f.el.classList.toggle('l', !!left); }
          break;
        }
        if (!ok) show = false;
        else { f.rect = placed[placed.length - 1]; f.sx = sx; f.sy = sy; f.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`; }
      }
    }
    if (show !== f.on) { f.on = show; f.el.classList.toggle('on', show); }
  }
}

// ---------- tap → card
const card = document.getElementById('card');
function showCard(pl) {
  const alt = pl.alt ?? Math.round(T.e(pl.px, pl.py) / 5) * 5;
  const first = (pl.desc || '').split(/(?<=\.)\s/)[0];
  card.querySelector('.cn').textContent = pl.name;
  card.querySelector('.ca').textContent = (pl.alt ? '' : '≈ ') + alt.toLocaleString('ca-ES') + ' m';
  card.querySelector('.cd').textContent = first;
  card.hidden = false;
  requestAnimationFrame(() => card.classList.add('on'));
}
function hideCard() { card.classList.remove('on'); setTimeout(() => { if (!card.classList.contains('on')) card.hidden = true; }, 250); }
card.addEventListener('click', hideCard);
function onTap(x, y) {
  let best = null, bd = 30;
  for (const f of flags) {
    if (!f.on) continue;
    const r = f.rect;
    if (r && x >= r[0] - 4 && x <= r[2] + 4 && y >= r[1] - 4 && y <= r[3] + 4) { best = f; bd = -1; break; }
    const d = Math.hypot(f.sx - x, f.sy - y); if (d < bd) { bd = d; best = f; }
  }
  if (best) showCard(best.pl); else hideCard();
}

// ---------- the slice: knife, server, lift
const sliceInfo = (() => {
  const u = (a) => [Math.cos(a), Math.sin(a)];
  const len = (a) => { const [dx, dy] = u(a); let t = 5; for (; t < 600; t += 2) if (T.m(WEDGE.ax + dx * t, WEDGE.ay + dy * t) < 0.5) break; return t * T.S; };
  const cuts = [WEDGE.th - WEDGE.al, WEDGE.th + WEDGE.al].map((a) => ({ dir: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), L: len(a) }));
  const apex = new THREE.Vector3(T.wx(WEDGE.ax), 0, T.wz(WEDGE.ay));
  const bis = new THREE.Vector3(Math.cos(WEDGE.th), 0, Math.sin(WEDGE.th));
  const Lb = len(WEDGE.th);
  const cen = apex.clone().addScaledVector(bis, Lb * 0.62);
  return { cuts, apex, bis, Lb, cen };
})();
const knifeObj = D.knife(Math.max(...sliceInfo.cuts.map((c) => c.L)) + 0.5);
scene.add(knifeObj);
// the knife waits on the tablecloth, to the right of the stand
const knifeRest = { p: new THREE.Vector3(3.6, TABLE_Y + 0.02, 7.2), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 2.55, 0, 'YXZ')) };
knifeObj.position.copy(knifeRest.p); knifeObj.quaternion.copy(knifeRest.q);
const serverObj = D.server(); serverObj.visible = false;
sliceG.add(serverObj);
const anim = { t: 0, dir: 0, dur: 6.0, state: 'whole' };
const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const seg = (t, a, b) => ease((t - a) / (b - a));
const camFrom = { theta: 0, phi: 0, dist: 0, target: new THREE.Vector3() };
const camHome = { theta: 0, phi: 0, dist: 0, target: new THREE.Vector3() };
const camTo = { theta: -0.42, phi: 0.92, distK: 0.62, target: new THREE.Vector3(-1.6, -0.2, 5.8) };
const plateTop = new THREE.Vector3(plate.position.x, TABLE_Y + plate.userData.top * 1.18 + 0.02, plate.position.z);
const hoverPose = (cut, h, saw) => {
  const { dir, L } = cut;
  const o = sliceInfo.apex.clone().addScaledVector(dir, L + 0.35 + saw);
  return { p: new THREE.Vector3(o.x, h, o.z), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(dir.z, -dir.x), 0)) };
};
function poseKnife(A, B, k) {
  knifeObj.position.lerpVectors(A.p, B.p, k);
  knifeObj.position.y += Math.sin(Math.PI * k) * 0.8;
  knifeObj.quaternion.slerpQuaternions(A.q, B.q, k);
}
// final turn of the slice: lay its long axis across the view so a cut face looks at the camera
const sliceTurn = Math.atan2(sliceInfo.bis.z, sliceInfo.bis.x) - camTo.theta + Math.PI;
const tmpM = new THREE.Matrix4(), tmpM2 = new THREE.Matrix4();
function setSlice(k, raise) {
  const { cen } = sliceInfo;
  const x = THREE.MathUtils.lerp(cen.x, plateTop.x, k), z = THREE.MathUtils.lerp(cen.z, plateTop.z, k);
  const y = THREE.MathUtils.lerp(0, plateTop.y, k) + Math.sin(Math.PI * k) * 1.3 + raise;
  sliceG.matrix.makeTranslation(x, y, z).multiply(tmpM.makeRotationY(sliceTurn * k)).multiply(tmpM2.makeTranslation(-cen.x, 0, -cen.z));
  sliceG.matrixWorldNeedsUpdate = true;
}
function stepSlice(dt) {
  if (anim.dir === 0) return false;
  anim.t = THREE.MathUtils.clamp(anim.t + dt * anim.dir * (anim.dir < 0 ? 1.4 : 1), 0, anim.dur);
  const t = anim.t;
  if (anim.dir > 0) {
    const ck = seg(t, 0, 1.3);
    ctl.theta = THREE.MathUtils.lerp(camFrom.theta, camTo.theta, ck);
    ctl.phi = THREE.MathUtils.lerp(camFrom.phi, camTo.phi, ck);
    ctl.dist = THREE.MathUtils.lerp(camFrom.dist, ctl.fit * camTo.distK, ck);
    ctl.target.lerpVectors(camFrom.target, camTo.target, ck);
    // knife: from the cloth, two sawing cuts, back to the cloth
    const c1 = sliceInfo.cuts[0], c2 = sliceInfo.cuts[1];
    const hi = 3.3, lo = -0.015;
    const saw = (d) => Math.sin(t * 15) * 0.13 * (d > 0.02 && d < 0.98 ? 1 : 0);
    if (t < 1.1) poseKnife(knifeRest, hoverPose(c1, hi, 0), seg(t, 0.15, 1.1));
    else if (t < 2.35) { const d = seg(t, 1.1, 2.0), u = seg(t, 2.0, 2.35); const P = hoverPose(c1, THREE.MathUtils.lerp(hi, lo, d) + u * (hi - lo), saw(d)); knifeObj.position.copy(P.p); knifeObj.quaternion.copy(P.q); }
    else if (t < 2.7) poseKnife(hoverPose(c1, hi, 0), hoverPose(c2, hi, 0), seg(t, 2.35, 2.7) * 1);
    else if (t < 3.95) { const d = seg(t, 2.7, 3.6), u = seg(t, 3.6, 3.95); const P = hoverPose(c2, THREE.MathUtils.lerp(hi, lo, d) + u * (hi - lo), saw(d)); knifeObj.position.copy(P.p); knifeObj.quaternion.copy(P.q); }
    else poseKnife(hoverPose(c2, hi, 0), knifeRest, seg(t, 3.95, 4.9));
  } else {
    knifeObj.position.copy(knifeRest.p); knifeObj.quaternion.copy(knifeRest.q);
    // glide back to where the viewer was before the cut
    const ck = ease((anim.dur - t) / (anim.dur - 3.8));
    ctl.theta = THREE.MathUtils.lerp(camFrom.theta, camHome.theta, ck);
    ctl.phi = THREE.MathUtils.lerp(camFrom.phi, camHome.phi, ck);
    ctl.dist = THREE.MathUtils.lerp(camFrom.dist, camHome.dist, ck);
    ctl.target.lerpVectors(camFrom.target, camHome.target, ck);
  }
  // cake server slides under the slice, then the slice is served on the plate
  const sIn = seg(t, 3.85, 4.45);
  serverObj.visible = t > 3.8;
  const b = sliceInfo.bis, rim = sliceInfo.apex.clone().addScaledVector(b, sliceInfo.Lb * 0.95 + (1 - sIn) * 2.4);
  serverObj.position.set(rim.x, 0.022, rim.z);
  serverObj.rotation.set(0, Math.atan2(-b.x, -b.z), 0);
  const k = seg(t, 4.45, 6.0);
  setSlice(k, t > 4.4 ? 0.024 : 0);
  sliceMoving = t > 0.2 && t < anim.dur;
  renderer.shadowMap.needsUpdate = true;
  const endBack = anim.dir < 0 && t <= 3.8;
  if ((anim.dir > 0 && t >= anim.dur) || endBack) {
    anim.state = anim.dir > 0 ? 'cut' : 'whole'; anim.dir = 0; busy = false; sliceMoving = false;
    if (anim.state === 'whole') { anim.t = 0; serverObj.visible = false; setSlice(0, 0); }
    cutBtn.classList.remove('busy');
    return false;
  }
  return true;
}
const cutBtn = document.getElementById('cut');
cutBtn.addEventListener('click', () => {
  if (anim.dir !== 0) return;
  hideCard();
  busy = true; cutBtn.classList.add('busy');
  Object.assign(camFrom, { theta: ctl.theta, phi: ctl.phi, dist: ctl.dist, target: ctl.target.clone() });
  if (anim.state === 'whole') {
    // frame both the notch in the cake and the plate where the slice will land
    const P1 = sliceInfo.apex.clone().addScaledVector(sliceInfo.bis, sliceInfo.Lb * 0.55).setY(1.4);
    const P2 = plate.position.clone().setY(TABLE_Y + 0.9);
    const c = P1.clone().lerp(P2, 0.6);
    const r = P1.distanceTo(P2) / 2 + 1.5;
    const vf = THREE.MathUtils.degToRad(camera.fov), hf = 2 * Math.atan(Math.tan(vf / 2) * camera.aspect);
    camTo.target.copy(c); camTo.distK = r / Math.sin(Math.min(vf, hf) / 2) / ctl.fit;
    Object.assign(camHome, { theta: ctl.theta, phi: ctl.phi, dist: ctl.dist, target: ctl.target.clone() });
    anim.dir = 1; anim.t = reduced ? anim.dur - 0.001 : 0;
    cutBtn.querySelector('span').textContent = 'Torna-hi';
  } else {
    anim.dir = -1; anim.t = reduced ? 3.81 : anim.dur;
    cutBtn.querySelector('span').textContent = 'Talla un tros';
  }
  last = performance.now(); invalidate();
});

// ---------- render on demand
let raf = 0, last = performance.now(), ready = false, slow = 0, dprDropped = false;
function invalidate() { if (!raf && !document.hidden) raf = requestAnimationFrame(frame); }
function frame(now) {
  raf = 0;
  const rawDt = (now - last) / 1000;
  const dt = Math.min(0.05, rawDt); last = now;
  // continuous animation running slowly on this device? render fewer pixels
  if (anim.dir !== 0 || Math.abs(vel.t) > 1e-3) {
    slow = rawDt > 0.034 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 14 && !dprDropped) { dprDropped = true; renderer.setPixelRatio(Math.min(devicePixelRatio, 1.35)); renderer.setSize(innerWidth, innerHeight, false); }
  }
  let more = stepSlice(dt);
  if (ptrs.size === 0 && (Math.abs(vel.t) > 1e-4 || Math.abs(vel.p) > 1e-4)) {
    ctl.theta += vel.t; ctl.phi += vel.p; vel.t *= 0.9; vel.p *= 0.9; more = true;
  }
  applyCamera();
  const near = ctl.dist < ctl.fit * 0.5 || anim.state === 'cut' || anim.dir !== 0;
  for (const m of closeOnly) m.visible = near;
  renderer.render(scene, camera);
  updateLabels();
  if (!ready) { ready = true; requestAnimationFrame(() => { window.__pastis.readyAt = performance.now(); document.documentElement.dataset.ready = 'true'; document.getElementById('loading')?.remove(); }); }
  if (more) invalidate();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { last = performance.now(); invalidate(); } });
addEventListener('resize', resize);
fitCamera();
ctl.dist = ctl.fit;
renderer.setSize(innerWidth, innerHeight, false);
renderer.shadowMap.needsUpdate = true;
renderer.compile(scene, camera);
window.__pastis = { renderer, ctl, invalidate, anim, camera, scene, T, go(lng, lat, d, phi, th) { const [px, py] = T.lngLat(lng, lat); ctl.target.set(T.wx(px), 1, T.wz(py)); ctl.dist = d; ctl.phi = phi; ctl.theta = th ?? ctl.theta; invalidate(); } };
invalidate();
