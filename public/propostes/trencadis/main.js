// Trencadís — a broken-tile mosaic of the Cerdanya on its real relief. Raw WebGL2.
import { makeFields, makeMortar, buildShards, buildMortarMesh, GRID_W, GRID_H, KM, MARGIN, BASE_M, wx, wy, wz } from './shards.js';
import { SHARD_VS, SHARD_FS, MORTAR_VS, MORTAR_FS, SKY_VS, SKY_FS, GROUND_VS, GROUND_FS } from './shaders.js';

const canvas = document.getElementById('gl');
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (!gl) {
  document.getElementById('loading').querySelector('span').textContent = 'Cal un navegador amb WebGL2';
  throw new Error('no webgl2');
}

// ---------- data ----------
async function pixels(url) {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0);
  return g.getImageData(0, 0, bmp.width, bmp.height).data;
}
const X0 = 1032, Y0 = 755;
const lng2px = (lng) => ((lng + 180) / 360) * 2048 * 256 - X0 * 256;
const lat2px = (lat) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2048 * 256 - Y0 * 256; };

const [hmData, auxData, places] = await Promise.all([
  pixels('./data/hm.webp'),
  pixels('./data/aux.webp'),
  fetch('/data/places.geojson').then((r) => r.json()),
]);
const tGen0 = performance.now();
const F = makeFields(hmData, auxData);
const M = makeMortar(F);
const S = buildShards(F, M);
const MM = buildMortarMesh(M);
const tGen = performance.now() - tGen0;

// ---------- GL setup ----------
function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
  return { p, u };
}
const progShard = program(SHARD_VS, SHARD_FS);
const progMortar = program(MORTAR_VS, MORTAR_FS);
const progSky = program(SKY_VS, SKY_FS);
const progGround = program(GROUND_VS, GROUND_FS);

function vao(attribs, index) {
  const a = gl.createVertexArray(); gl.bindVertexArray(a);
  for (const [loc, data, size, type, norm] of attribs) {
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, 0, 0);
  }
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return a;
}
const shardVao = vao([[0, S.pos, 3, gl.FLOAT, false], [1, S.nrm, 4, gl.BYTE, true], [2, S.out, 4, gl.BYTE, true], [3, S.uv, 4, gl.BYTE, true], [4, S.col, 4, gl.UNSIGNED_BYTE, true]], S.idx.subarray(0, S.nIdx));
const mortarVao = vao([[0, MM.pos, 3, gl.FLOAT, false], [1, MM.nrm, 4, gl.BYTE, true]], MM.idx);
const skyVao = gl.createVertexArray();
// polar mesh for the far ranges (inside the modelled box it is discarded)
const groundMesh = (() => {
  const NA = 540, NR = 40, xy = new Float32Array((NA + 1) * NR * 2), idx = new Uint32Array(NA * (NR - 1) * 6);
  for (let j = 0; j < NR; j++) {
    const t = j / (NR - 1), r = 36 + (63 - 36) * t;
    for (let i = 0; i <= NA; i++) { const a = (i / NA) * Math.PI * 2, k = (j * (NA + 1) + i) * 2; xy[k] = Math.cos(a) * r; xy[k + 1] = Math.sin(a) * r; }
  }
  let n = 0;
  for (let j = 0; j < NR - 1; j++) for (let i = 0; i < NA; i++) { const a = j * (NA + 1) + i, b = a + 1, c = a + NA + 1, d = c + 1; idx[n++] = a; idx[n++] = c; idx[n++] = b; idx[n++] = b; idx[n++] = c; idx[n++] = d; }
  return { xy, idx };
})();
const groundVao = vao([[0, groundMesh.xy, 2, gl.FLOAT, false]], groundMesh.idx);
const BOX = [wx(-MARGIN + 1), wy(GRID_H + MARGIN - 1), wx(GRID_W + MARGIN - 1), wy(-MARGIN + 1)];

// ---------- math ----------
const mat = {
  persp(out, fovy, asp, n, f) { const t = 1 / Math.tan(fovy / 2); out.fill(0); out[0] = t / asp; out[5] = t; out[10] = (f + n) / (n - f); out[11] = -1; out[14] = (2 * f * n) / (n - f); return out; },
  look(out, e, c, up) {
    let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2]; let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx; l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0; out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0; out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
    out[12] = -(xx * e[0] + xy * e[1] + xz * e[2]); out[13] = -(yx * e[0] + yy * e[1] + yz * e[2]); out[14] = -(zx * e[0] + zy * e[1] + zz * e[2]); out[15] = 1; return out;
  },
  mul(out, a, b) { for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; out[i * 4 + j] = s; } return out; },
  inv(out, m) {
    const a = m, b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4], b03 = a[1] * a[6] - a[2] * a[5], b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6], b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12], b08 = a[8] * a[15] - a[11] * a[12], b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
    const det = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
    out[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * det; out[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * det; out[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * det; out[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * det;
    out[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * det; out[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * det; out[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * det; out[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * det;
    out[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * det; out[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * det; out[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * det; out[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * det;
    out[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * det; out[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * det; out[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * det; out[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * det; return out;
  },
};
const P = new Float32Array(16), Vw = new Float32Array(16), VP = new Float32Array(16), IVP = new Float32Array(16);
const groundZ = (x, y) => wz(M.at(x / KM + GRID_W / 2, -y / KM + GRID_H / 2));

// ---------- camera ----------
const portrait = () => innerHeight > innerWidth;
const cam = { tx: 0, ty: 0, dist: 60, yaw: 0, pitch: 0.8, fov: 0.9, shift: 0 };
function homeView() {
  if (portrait()) Object.assign(cam, { tx: wx(lng2px(1.895)), ty: wy(lat2px(42.43)), dist: 28, yaw: (64 * Math.PI) / 180, pitch: (26 * Math.PI) / 180, fov: 1.05, shift: 0.22 });
  else Object.assign(cam, { tx: wx(lng2px(1.88)), ty: wy(lat2px(42.445)), dist: 40, yaw: (8 * Math.PI) / 180, pitch: (22 * Math.PI) / 180, fov: 0.72, shift: 0.32 });
}
homeView();
const eye = [0, 0, 0];
const LAZ = 0.7, LEL = 0.55;
const light = { az: LAZ, el: LEL, taz: LAZ, tel: LEL }; // relative to the view direction
const sun = new Float32Array(3);
let W = 1, H = 1, dpr = 1;

function updateMatrices() {
  const tz = groundZ(cam.tx, cam.ty);
  const cp = Math.cos(cam.pitch);
  eye[0] = cam.tx - Math.sin(cam.yaw) * cp * cam.dist;
  eye[1] = cam.ty - Math.cos(cam.yaw) * cp * cam.dist;
  eye[2] = tz + Math.sin(cam.pitch) * cam.dist;
  // keep the eye above the ground
  const gz = groundZ(eye[0], eye[1]) + 0.25;
  if (eye[2] < gz) eye[2] = gz;
  const near = Math.max(0.05, cam.dist * 0.02), far = cam.dist * 8 + 700;
  mat.persp(P, cam.fov, W / H, near, far);
  P[9] = cam.shift; // lens shift: the horizon sits higher, the valley lower
  mat.look(Vw, eye, [cam.tx, cam.ty, tz], [0, 0, 1]);
  mat.mul(VP, P, Vw);
  mat.inv(IVP, VP);
  const az = cam.yaw + light.az; // compass direction (0 = north) where the sun is
  sun[0] = Math.sin(az) * Math.cos(light.el); sun[1] = Math.cos(az) * Math.cos(light.el); sun[2] = Math.sin(light.el);
  return tz;
}

function resize() {
  dpr = Math.min(devicePixelRatio || 1, 2);
  W = Math.round(innerWidth * dpr); H = Math.round(innerHeight * dpr);
  canvas.width = W; canvas.height = H;
  requestRender();
}

// ---------- render ----------
const SUNCOL = [1.25, 1.17, 1.0];
function setCommon(pr) {
  gl.uniform3f(pr.u.uEye, eye[0], eye[1], eye[2]);
  gl.uniform3fv(pr.u.uSun, sun);
  gl.uniform3fv(pr.u.uSunCol, SUNCOL);
  gl.uniform1f(pr.u.uFogK, 0.008);
  gl.uniform1f(pr.u.uFogStart, cam.dist + 22);
  if (pr.u.uVP) gl.uniformMatrix4fv(pr.u.uVP, false, VP);
}
let pending = false;
function requestRender() { if (!pending) { pending = true; requestAnimationFrame(frame); } }
let firstFrame = true;
function frame(t) {
  pending = false;
  animate(t);
  updateMatrices();
  gl.viewport(0, 0, W, H);
  gl.clearColor(0.8, 0.88, 0.97, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.disable(gl.CULL_FACE);
  // shards
  gl.useProgram(progShard.p); setCommon(progShard);
  gl.bindVertexArray(shardVao);
  gl.drawElements(gl.TRIANGLES, S.nIdx, gl.UNSIGNED_INT, 0);
  // mortar bed
  gl.useProgram(progMortar.p); setCommon(progMortar);
  gl.bindVertexArray(mortarVao);
  gl.drawElements(gl.TRIANGLES, MM.idx.length, gl.UNSIGNED_INT, 0);
  // endless plaza
  gl.useProgram(progGround.p); setCommon(progGround);
  gl.uniform1f(progGround.u.uZ, wz(BASE_M) - 0.0015);
  gl.uniform4f(progGround.u.uBox, BOX[0], BOX[1], BOX[2], BOX[3]);
  gl.bindVertexArray(groundVao);
  gl.drawElements(gl.TRIANGLES, groundMesh.idx.length, gl.UNSIGNED_INT, 0);
  // sky mosaic behind everything
  gl.useProgram(progSky.p); setCommon(progSky);
  gl.uniformMatrix4fv(progSky.u.uInvVP, false, IVP);
  gl.uniform1f(progSky.u.uPx, cam.fov / H);
  gl.uniform1f(progSky.u.uZBase, wz(BASE_M));
  gl.bindVertexArray(skyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
  placeLabels();
  if (firstFrame) {
    firstFrame = false;
    document.getElementById('loading').classList.add('gone');
    requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; });
  }
}

// ---------- animation (light easing, light sweep, inertia) ----------
let sweepT0 = -1;
let lastT = 0;
const vel = { x: 0, y: 0, active: false };
function animate(t) {
  const dt = Math.min(0.05, lastT ? (t - lastT) / 1000 : 0.016); lastT = t;
  let more = false;
  if (sweepT0 >= 0) {
    const k = (t - sweepT0) / 5200;
    if (k >= 1) { sweepT0 = -1; light.taz = LAZ; light.tel = LEL; }
    else { light.taz = LAZ + Math.sin(k * Math.PI * 2) * 0.9; light.tel = 0.55 + Math.sin(k * Math.PI) * 0.25 * Math.cos(k * Math.PI * 3); }
    more = true;
  }
  const ea = 1 - Math.exp(-dt * 9);
  const daz = light.taz - light.az, del = light.tel - light.el;
  if (Math.abs(daz) > 1e-4 || Math.abs(del) > 1e-4) { light.az += daz * ea; light.el += del * ea; more = true; }
  if (vel.active) {
    cam.tx += vel.x * dt; cam.ty += vel.y * dt;
    const f = Math.exp(-dt * 4.5); vel.x *= f; vel.y *= f;
    if (Math.hypot(vel.x, vel.y) < cam.dist * 0.01) vel.active = false; else more = true;
    clampTarget();
  }
  if (more) requestRender();
}

// ---------- interaction ----------
const ptrs = new Map();
let gesture = null;
function screenRay(sx, sy) {
  const nx = (sx / innerWidth) * 2 - 1, ny = 1 - (sy / innerHeight) * 2;
  const a = [nx, ny, -1, 1], b = [nx, ny, 1, 1];
  const ta = [0, 0, 0, 0], tb = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) { ta[i] = IVP[i] * a[0] + IVP[4 + i] * a[1] + IVP[8 + i] * a[2] + IVP[12 + i]; tb[i] = IVP[i] * b[0] + IVP[4 + i] * b[1] + IVP[8 + i] * b[2] + IVP[12 + i]; }
  const o = [ta[0] / ta[3], ta[1] / ta[3], ta[2] / ta[3]], f = [tb[0] / tb[3], tb[1] / tb[3], tb[2] / tb[3]];
  const d = [f[0] - o[0], f[1] - o[1], f[2] - o[2]]; const l = Math.hypot(...d);
  return [o, [d[0] / l, d[1] / l, d[2] / l]];
}
function hitPlane(sx, sy, z) {
  const [o, d] = screenRay(sx, sy);
  if (d[2] > -0.02) return null;
  const t = (z - o[2]) / d[2];
  return [o[0] + d[0] * t, o[1] + d[1] * t];
}
function clampTarget() {
  const lim = 34;
  cam.tx = Math.max(-lim, Math.min(lim, cam.tx));
  cam.ty = Math.max(-lim * 0.85, Math.min(lim * 0.85, cam.ty));
}
function pinchInfo() {
  const p = [...ptrs.values()];
  const [a, b] = p;
  return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x) };
}
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now(), button: e.button, shift: e.shiftKey });
  vel.active = false;
  updateMatrices();
  if (ptrs.size === 1) {
    const orbit = e.pointerType === 'mouse' && (e.button === 2 || e.shiftKey || e.ctrlKey || e.altKey);
    gesture = { kind: orbit ? 'orbit' : 'pan', z: groundZ(cam.tx, cam.ty), last: performance.now() };
  } else if (ptrs.size === 2) {
    gesture = { kind: 'pinch', ...pinchInfo(), dist0: cam.dist, yaw0: cam.yaw, pitch0: cam.pitch };
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse' && !ptrs.size) { // the mouse moves the light
    const nx = e.clientX / innerWidth - 0.5, ny = e.clientY / innerHeight - 0.5;
    light.taz = LAZ - nx * 2.2; light.tel = Math.max(0.12, Math.min(1.25, LEL - ny * 1.1));
    sweepT0 = -1;
    requestRender();
    return;
  }
  const p = ptrs.get(e.pointerId); if (!p) return;
  const px = p.x, py = p.y; p.x = e.clientX; p.y = e.clientY;
  if (!gesture) return;
  if (gesture.kind === 'pan' && ptrs.size === 1) {
    updateMatrices();
    const a = hitPlane(px, py, gesture.z), b = hitPlane(p.x, p.y, gesture.z);
    if (a && b) {
      const dx = a[0] - b[0], dy = a[1] - b[1];
      cam.tx += dx; cam.ty += dy; clampTarget();
      const now = performance.now(), dt = Math.max(8, now - gesture.last) / 1000; gesture.last = now;
      vel.x = vel.x * 0.4 + (dx / dt) * 0.6; vel.y = vel.y * 0.4 + (dy / dt) * 0.6;
    }
  } else if (gesture.kind === 'orbit') {
    cam.yaw -= (p.x - px) * 0.006;
    cam.pitch = Math.max(0.3, Math.min(1.5, cam.pitch + (p.y - py) * 0.005));
  } else if (gesture.kind === 'pinch' && ptrs.size === 2) {
    const g = pinchInfo();
    updateMatrices();
    const z = groundZ(cam.tx, cam.ty), before = hitPlane(g.cx, g.cy, z);
    cam.dist = Math.max(0.5, Math.min(60, (gesture.dist0 * gesture.d) / Math.max(10, g.d)));
    updateMatrices();
    const after = hitPlane(g.cx, g.cy, z);
    if (before && after) { cam.tx += before[0] - after[0]; cam.ty += before[1] - after[1]; clampTarget(); }
    cam.yaw = gesture.yaw0 - (g.ang - gesture.ang);
    cam.pitch = Math.max(0.3, Math.min(1.5, gesture.pitch0 + (g.cy - gesture.cy) * 0.006));
  }
  requestRender();
});
function endPtr(e) {
  const p = ptrs.get(e.pointerId); if (!p) return;
  ptrs.delete(e.pointerId);
  const moved = Math.hypot(p.x - p.x0, p.y - p.y0);
  if (gesture && gesture.kind === 'pan' && ptrs.size === 0) {
    if (performance.now() - gesture.last < 80 && !reduceMotion && moved > 6) { vel.active = true; requestRender(); } else { vel.x = vel.y = 0; }
  }
  if (ptrs.size === 0 && moved < 6 && performance.now() - p.t0 < 400) onTap(e.clientX, e.clientY);
  if (ptrs.size === 1) { const [q] = ptrs.values(); gesture = { kind: 'pan', z: groundZ(cam.tx, cam.ty), last: performance.now() }; q.x0 = q.x; q.y0 = q.y; }
  else if (ptrs.size === 0) gesture = null;
}
canvas.addEventListener('pointerup', endPtr);
canvas.addEventListener('pointercancel', endPtr);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const k = Math.exp((e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY) * 0.0015);
  // zoom towards the cursor
  updateMatrices();
  const z = groundZ(cam.tx, cam.ty);
  const before = hitPlane(e.clientX, e.clientY, z);
  cam.dist = Math.max(0.5, Math.min(60, cam.dist * k));
  updateMatrices();
  const after = hitPlane(e.clientX, e.clientY, z);
  if (before && after) { cam.tx += before[0] - after[0]; cam.ty += before[1] - after[1]; clampTarget(); }
  requestRender();
}, { passive: false });
addEventListener('keydown', (e) => {
  const s = cam.dist * 0.08;
  const fx = Math.sin(cam.yaw), fy = Math.cos(cam.yaw);
  if (e.key === 'ArrowUp') { cam.tx += fx * s; cam.ty += fy * s; }
  else if (e.key === 'ArrowDown') { cam.tx -= fx * s; cam.ty -= fy * s; }
  else if (e.key === 'ArrowLeft') { cam.tx -= fy * s; cam.ty += fx * s; }
  else if (e.key === 'ArrowRight') { cam.tx += fy * s; cam.ty -= fx * s; }
  else if (e.key === '+' || e.key === '=') cam.dist = Math.max(0.5, cam.dist / 1.2);
  else if (e.key === '-') cam.dist = Math.min(60, cam.dist * 1.2);
  else if (e.key === 'q') cam.yaw -= 0.1;
  else if (e.key === 'e') cam.yaw += 0.1;
  else return;
  clampTarget(); requestRender();
});
document.addEventListener('gesturestart', (e) => e.preventDefault());

// device orientation moves the light (after a tap on the sun)
const sunBtn = document.getElementById('sun');
let orientOn = false;
function onOrient(e) {
  if (e.beta == null) return;
  const g = Math.max(-45, Math.min(45, e.gamma || 0)) / 45, b = Math.max(-30, Math.min(30, (e.beta || 0) - 45)) / 30;
  light.taz = LAZ - g * 1.2; light.tel = Math.max(0.15, Math.min(1.2, LEL + b * 0.45));
  requestRender();
}
sunBtn.addEventListener('click', async () => {
  if (!orientOn && typeof DeviceOrientationEvent !== 'undefined' && matchMedia('(pointer: coarse)').matches) {
    try {
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        const r = await DeviceOrientationEvent.requestPermission();
        if (r !== 'granted') throw new Error('denied');
      }
      addEventListener('deviceorientation', onOrient);
      orientOn = true; sunBtn.classList.add('on');
    } catch { /* fall back to a sweep */ }
  }
  if (!reduceMotion) { sweepT0 = performance.now(); requestRender(); }
});

// ---------- village plaques ----------
const layer = document.getElementById('labels');
const card = document.getElementById('card');
const labels = [];
for (const f of places.features) {
  const pr = f.properties;
  if (!['village', 'town', 'hamlet'].includes(pr.kind)) continue;
  const px = lng2px(f.geometry.coordinates[0]), py = lat2px(f.geometry.coordinates[1]);
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `tile plaque p${pr.priority}`;
  el.textContent = pr.name;
  layer.appendChild(el);
  const i = Math.round(py) * GRID_W + Math.round(px);
  const alt = pr.altitude ?? Math.round(F.hm[i] / 5) * 5;
  const L = { el, pr, x: wx(px), y: wy(py), z: wz(M.at(px, py)) + 0.03, alt, w: 0, h: 0, on: false, sx: 0, sy: 0 };
  el.addEventListener('click', (ev) => { ev.stopPropagation(); showCard(L); });
  labels.push(L);
}
labels.sort((a, b) => b.pr.priority - a.pr.priority);
let selected = null;
function showCard(L) {
  if (selected) selected.el.classList.remove('sel');
  selected = L; L.el.classList.add('sel');
  card.hidden = false;
  card.querySelector('h2').textContent = L.pr.name;
  card.querySelector('.alt').textContent = `${L.alt.toLocaleString('ca')} m d’altitud · ${L.pr.municipality}`;
  const d = (L.pr.description || '').split(/(?<=\.)\s/)[0];
  card.querySelector('.desc').textContent = d;
  requestRender();
}
function hideCard() { card.hidden = true; if (selected) selected.el.classList.remove('sel'); selected = null; }
card.querySelector('.close').addEventListener('click', hideCard);
function onTap(x, y) {
  // plaques do not take pointer events (so drags across them still move the map): hit-test them here
  let hit = null;
  for (const L of labels) if (L.on && L.rect && x >= L.rect[0] - 4 && x <= L.rect[2] + 4 && y >= L.rect[1] - 4 && y <= L.rect[3] + 8) { if (!hit || L.pr.priority > hit.pr.priority) hit = L; }
  if (hit) showCard(hit);
  else if (!card.hidden) hideCard();
}

const occl = (L) => { // is the plaque's anchor hidden behind relief?
  const n = 18; const dx = eye[0] - L.x, dy = eye[1] - L.y, dz = eye[2] - L.z;
  for (let i = 1; i < n; i++) { const t = (i / n) ** 1.6 * 0.9; const x = L.x + dx * t, y = L.y + dy * t, z = L.z + dz * t; if (groundZ(x, y) > z + 0.02) return true; }
  return false;
};
const placed = [];
function placeLabels() {
  const vw = innerWidth, vh = innerHeight;
  placed.length = 0;
  const minPr = cam.dist > 38 ? 2 : cam.dist > 14 ? 2 : 1;
  const ghost = cam.dist > 38;
  for (const L of labels) {
    let show = L.pr.priority >= minPr || L === selected;
    if (ghost && L.pr.priority < 3 && L !== selected) show = L.pr.priority >= 2; // all priority ≥ 2 stay
    let sx = 0, sy = 0;
    if (show) {
      const x = L.x, y = L.y, z = L.z;
      const cx = VP[0] * x + VP[4] * y + VP[8] * z + VP[12], cy = VP[1] * x + VP[5] * y + VP[9] * z + VP[13], cw = VP[3] * x + VP[7] * y + VP[11] * z + VP[15];
      if (cw <= 0.01) show = false;
      else {
        sx = (cx / cw * 0.5 + 0.5) * vw; sy = (1 - (cy / cw * 0.5 + 0.5)) * vh;
        if (sx < -40 || sx > vw + 40 || sy < -20 || sy > vh + 30) show = false;
      }
    }
    if (show && L.pr.priority < 2 && L !== selected) {
      const ddx = L.x - eye[0], ddy = L.y - eye[1], ddz = L.z - eye[2];
      if (ddx * ddx + ddy * ddy + ddz * ddz > (cam.dist * 2.2) ** 2) show = false;
    }
    if (show && occl(L)) show = false;
    if (show) {
      if (!L.w) { L.w = L.el.offsetWidth; L.h = L.el.offsetHeight; }
      const r = [sx - L.w / 2 - 2, sy - L.h - 7, sx + L.w / 2 + 2, sy - 3];
      if (L !== selected) for (const q of placed) if (r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]) { show = false; break; }
      if (show) { placed.push(r); L.rect = r; }
    }
    if (show !== L.on) { L.on = show; L.el.classList.toggle('on', show); }
    if (show && (Math.abs(sx - L.sx) > 0.1 || Math.abs(sy - L.sy) > 0.1)) {
      L.sx = sx; L.sy = sy;
      L.el.style.transform = `translate3d(${(sx - L.w / 2).toFixed(1)}px, ${(sy - L.h - 6).toFixed(1)}px, 0)`;
    }
  }
}

// ---------- lifecycle ----------
addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => { if (!document.hidden) requestRender(); });
canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
resize();
window.__trencadis = { cam, light, shards: S.nShards, verts: S.nVerts, tGen, requestRender, homeView, set: (o) => { Object.assign(cam, o); requestRender(); }, rel: (dx, dy, o) => { cam.tx += dx; cam.ty += dy; Object.assign(cam, o || {}); requestRender(); } };
