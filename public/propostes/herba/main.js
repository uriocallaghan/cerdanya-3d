// Herba al vent — you are in the meadow. Raw WebGL2, GPU-instanced grass, no libraries.
import { W, M, VE, HMIN, HRANGE, DW, DH, loadWorld, stampVillages, elevAt, elevFast, edgeAt, coverAt } from './world.js';
import * as SH from './shaders.js';
import { makeNoise, makeCloudAtlas, cloudField, paintMiniMap, mapU, mapV, rng } from './paint.js';
import * as GEO from './geo.js';

const $ = (id) => document.getElementById(id);
const canvas = $('c');
const params = new URLSearchParams(location.search);
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance' });
if (!gl) { $('veil').textContent = 'Aquest navegador no pot pintar el prat (cal WebGL2).'; throw new Error('no webgl2'); }

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const angDiff = (a, b) => { let d = (a - b) % 6.283185307; if (d > Math.PI) d -= 6.283185307; else if (d < -Math.PI) d += 6.283185307; return d; };

// ───────────────────────── constants of the scene ─────────────────────────
const SUN_AZ = 1.78, SUN_EL = 0.7;
const SUN = new Float32Array([Math.sin(SUN_AZ) * Math.cos(SUN_EL), Math.sin(SUN_EL), -Math.cos(SUN_AZ) * Math.cos(SUN_EL)]);
const WIND = [0.8, -0.6];
const ALT0 = 3.4, ALT_MAX = 300, GROW = 3.2;
const COARSE = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700;
const QUAL = [{ q: 1, dpr: 1.5 }, { q: 0.72, dpr: 1.5 }, { q: 0.5, dpr: 1.25 }, { q: 0.36, dpr: 1 }];
let qLevel = params.has('q') ? clamp(+params.get('q') | 0, 0, 3) : 0;
const qFixed = params.has('q');
const DEV = COARSE ? 0.85 : 1.25;   // desktops get a denser sward
const PATTERN_N = 4096;

const GRASS = [
  { size: 4, near: 0, nb: 0, far: 26, fb: 9, dens: 46, vao: 0 },
  { size: 8, near: 17, nb: 9, far: 62, fb: 20, dens: 12, vao: 1 },
  { size: 16, near: 42, nb: 20, far: 150, fb: 50, dens: 3.2, vao: 1 },
  { size: 32, near: 100, nb: 50, far: 350, fb: 130, dens: 0.55, vao: 1 },
];
const FLOWERS = [
  { size: 8, near: 0, nb: 0, far: 30, fb: 10, dens: 6 },
  { size: 16, near: 20, nb: 10, far: 78, fb: 26, dens: 1.7 },
  { size: 32, near: 52, nb: 26, far: 170, fb: 70, dens: 0.42 },
];

// ───────────────────────── GL helpers ─────────────────────────
let COMMON = '';
function program(vs, fs) {
  const head = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n';
  const mk = (type, src) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(s);
      const ln = +(/ERROR: \d+:(\d+)/.exec(log) || [0, 0])[1];
      throw new Error(log + '\n' + src.split('\n').slice(Math.max(0, ln - 3), ln + 2).join('\n'));
    }
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, mk(gl.VERTEX_SHADER, head + '#define VS\n' + COMMON + vs));
  gl.attachShader(p, mk(gl.FRAGMENT_SHADER, head + COMMON + fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    u[info.name.replace('[0]', '')] = gl.getUniformLocation(p, info.name);
  }
  gl.useProgram(p);
  if (u.uHeight) gl.uniform1i(u.uHeight, 0);
  if (u.uNorm) gl.uniform1i(u.uNorm, 1);
  if (u.uCover) gl.uniform1i(u.uCover, 2);
  if (u.uNoise) gl.uniform1i(u.uNoise, 3);
  if (u.uTex) gl.uniform1i(u.uTex, 4);
  if (u.uCoverRect) gl.uniform4f(u.uCoverRect, W.cx0 / 2, W.cy0 / 2, 2 / W.cw, 2 / W.ch);
  return { p, u };
}
function texture(unit, internal, w, h, format, type, data, { mip = false, repeat = false, linear = true } = {}) {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  if (data instanceof HTMLCanvasElement) gl.texImage2D(gl.TEXTURE_2D, 0, internal, format, type, data);
  else gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
  const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : linear ? gl.LINEAR : gl.NEAREST);
  if (mip) gl.generateMipmap(gl.TEXTURE_2D);
  return t;
}
const buffer = (data, target = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
function attribs(buf, list, stride, divisor = 0) {
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  for (const [loc, size, off] of list) {
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off);
    if (divisor) gl.vertexAttribDivisor(loc, divisor);
  }
}

// ───────────────────────── camera ─────────────────────────
const cam = { x: 0, y: 0, z: 0, yaw: 0, pitch: -0.07, heading: 0, alt: ALT0, altUser: ALT0, ground: 0 };
const VP = new Float32Array(16), cr = new Float32Array(3), cu = new Float32Array(3), cf = new Float32Array(3);
let tanX = 1, tanY = 1, sinA = 0, cosA = 1, sinB = 0, cosB = 1, vw = 1, vh = 1, cssW = 1, cssH = 1;
let paused = false, fly = null, time = 0, dragging = false;

function setCamera() {
  const k = clamp(Math.log(Math.max(cam.alt, ALT0) / ALT0) / Math.log(ALT_MAX / ALT0), 0, 1);
  const pitch = clamp(cam.pitch - 0.3 * k * k, -1.2, 0.9);
  const cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
  cf[0] = sy * cp; cf[1] = sp; cf[2] = -cy * cp;
  cr[0] = cy; cr[1] = 0; cr[2] = sy;
  cu[0] = -sy * sp; cu[1] = cp; cu[2] = cy * sp;
  const aspect = vw / vh, fov = (aspect < 1 ? 60 : 52) * Math.PI / 180;
  tanY = Math.tan(fov / 2); tanX = tanY * aspect;
  const A = Math.atan(tanX), B = Math.atan(tanY);
  sinA = Math.sin(A); cosA = Math.cos(A); sinB = Math.sin(B); cosB = Math.cos(B);
  const near = clamp(cam.alt * 0.1, 0.35, 30), far = 120000;
  const P0 = 1 / tanX, P5 = 1 / tanY, P10 = (far + near) / (near - far), P14 = (2 * far * near) / (near - far);
  VP[0] = P0 * cr[0]; VP[1] = P5 * cu[0]; VP[2] = -P10 * cf[0]; VP[3] = cf[0];
  VP[4] = P0 * cr[1]; VP[5] = P5 * cu[1]; VP[6] = -P10 * cf[1]; VP[7] = cf[1];
  VP[8] = P0 * cr[2]; VP[9] = P5 * cu[2]; VP[10] = -P10 * cf[2]; VP[11] = cf[2];
  VP[12] = 0; VP[13] = 0; VP[14] = P14; VP[15] = 0;
}
// sphere (camera-relative centre) against the view frustum
function visible(x, y, z, r) {
  const zc = cf[0] * x + cf[1] * y + cf[2] * z;
  if (zc < -r) return false;
  const xc = cr[0] * x + cr[1] * y + cr[2] * z;
  if (Math.abs(xc) * cosA - zc * sinA > r) return false;
  const yc = cu[0] * x + cu[1] * y + cu[2] * z;
  return Math.abs(yc) * cosB - zc * sinB <= r;
}

// ───────────────────────── boot ─────────────────────────
const stats = { blades: 0, flowers: 0, draws: 0, drawsGrass: 0, drawsThings: 0, ms: 16, level: 0 };
let P = {}, V = {}, things = [], houseCount = 0, churchCount = 0, cloudCount = 0, farIndexCount = 0, gridIndexCount = 0;
const GRID_N = 128;
const LEVELS = [M / 8, M / 2, M * 2];
let HOME = { x: 0, z: 0 };

async function boot() {
  const { norm, hnorm } = await loadWorld();
  const vill = GEO.buildVillages(W.places);
  stampVillages();
  COMMON = SH.makeCommon({ M, VE, HMIN, HRANGE, DW, DH });

  texture(0, gl.R16F, DW, DH, gl.RED, gl.FLOAT, hnorm);
  texture(1, gl.RGBA, DW, DH, gl.RGBA, gl.UNSIGNED_BYTE, norm, { mip: true });
  texture(2, gl.RGBA, W.cw, W.ch, gl.RGBA, gl.UNSIGNED_BYTE, W.cover, { mip: true });
  texture(3, gl.RGBA, 256, 256, gl.RGBA, gl.UNSIGNED_BYTE, makeNoise(), { mip: true, repeat: true });
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  texture(4, gl.RGBA, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, makeCloudAtlas(), { mip: true });
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

  P.terrain = program(SH.TERRAIN_VS, SH.TERRAIN_FS);
  P.grass = program(SH.GRASS_VS, SH.GRASS_FS);
  P.flower = program(SH.FLOWER_VS, SH.FLOWER_FS);
  P.thing = program(SH.THING_VS, SH.THING_FS);
  P.house = program(SH.HOUSE_VS, SH.THING_FS);
  P.sky = program(SH.SKY_VS, SH.SKY_FS);
  P.cloud = program(SH.CLOUD_VS, SH.CLOUD_FS);
  P.mote = program(SH.MOTE_VS, SH.MOTE_FS);

  // terrain grids
  {
    const n = GRID_N + 1, v = new Float32Array(n * n * 2), idx = new Uint16Array(GRID_N * GRID_N * 6);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { v[(j * n + i) * 2] = i - GRID_N / 2; v[(j * n + i) * 2 + 1] = j - GRID_N / 2; }
    let o = 0;
    for (let j = 0; j < GRID_N; j++) for (let i = 0; i < GRID_N; i++) {
      const a = j * n + i;
      idx[o++] = a; idx[o++] = a + 1; idx[o++] = a + n; idx[o++] = a + 1; idx[o++] = a + n + 1; idx[o++] = a + n;
    }
    V.grid = gl.createVertexArray(); gl.bindVertexArray(V.grid);
    attribs(buffer(v), [[0, 2, 0]], 8); buffer(idx, gl.ELEMENT_ARRAY_BUFFER);
    gridIndexCount = idx.length;
    // far mesh: the whole territory every 4 DEM px
    const gx0 = Math.max(-158, Math.floor((W.cx0 / 2 - 70 - DW / 2) / 4)), gx1 = Math.min(158, Math.ceil(((W.cx0 + W.cw) / 2 + 70 - DW / 2) / 4));
    const gy0 = Math.max(-126, Math.floor((W.cy0 / 2 - 70 - DH / 2) / 4)), gy1 = Math.min(126, Math.ceil(((W.cy0 + W.ch) / 2 + 70 - DH / 2) / 4));
    const nx = gx1 - gx0 + 1, ny = gy1 - gy0 + 1, fv = new Float32Array(nx * ny * 2), fi = new Uint32Array((nx - 1) * (ny - 1) * 6);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { fv[(j * nx + i) * 2] = gx0 + i; fv[(j * nx + i) * 2 + 1] = gy0 + j; }
    o = 0;
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      fi[o++] = a; fi[o++] = a + 1; fi[o++] = a + nx; fi[o++] = a + 1; fi[o++] = a + nx + 1; fi[o++] = a + nx;
    }
    V.far = gl.createVertexArray(); gl.bindVertexArray(V.far);
    attribs(buffer(fv), [[0, 2, 0]], 8); buffer(fi, gl.ELEMENT_ARRAY_BUFFER);
    farIndexCount = fi.length;
  }
  // grass and flowers
  {
    const pat = buffer(GEO.bladePattern(PATTERN_N, 3));
    const strips = [new Float32Array([-1, 0, 1, 0, -1, 0.42, 1, 0.42, -1, 0.78, 1, 0.78, 0, 1]), new Float32Array([-1, 0, 1, 0, -1, 0.55, 1, 0.55, 0, 1])];
    V.grass = strips.map((s) => {
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      attribs(buffer(s), [[0, 2, 0]], 8); attribs(pat, [[1, 4, 0], [2, 4, 16]], 32, 1);
      return { vao, n: s.length / 2 };
    });
    V.flower = gl.createVertexArray(); gl.bindVertexArray(V.flower);
    attribs(buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])), [[0, 2, 0]], 8);
    attribs(buffer(GEO.bladePattern(2048, 8)), [[1, 4, 0], [2, 4, 16]], 32, 1);
  }
  // things on the ground
  const thing = (mesh, pattern, o) => {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    attribs(buffer(mesh), [[0, 3, 0], [1, 3, 12], [2, 3, 24], [3, 2, 36]], 44);
    attribs(buffer(pattern), [[4, 4, 0], [5, 4, 16]], 32, 1);
    things.push({ vao, verts: mesh.length / GEO.STRIDE, count: pattern.length / 8, pivot: [0, 0], boost: 0, nb: 0, near: 0, hmin: 0, hmax: 9999, ...o });
  };
  thing(GEO.fir(true), GEO.scatterPattern(110, 21), { kind: 0, size: 128, far: 900, fb: 260, scale: 27, hmin: 1080 });
  thing(GEO.fir(false), GEO.scatterPattern(170, 22), { kind: 0, size: 512, near: 640, nb: 260, far: 4200, fb: 1100, scale: 44, boost: 0.5, hmin: 1000 });
  thing(GEO.roundTree(true), GEO.scatterPattern(110, 23), { kind: 1, size: 128, far: 900, fb: 260, scale: 15, hmax: 1750 });
  thing(GEO.roundTree(false), GEO.scatterPattern(170, 24), { kind: 1, size: 512, near: 640, nb: 260, far: 4200, fb: 1100, scale: 26, boost: 0.5, hmax: 1900 });
  thing(GEO.cow(), GEO.herdPattern(2, 6, 0.09, 25), { kind: 2, size: 256, far: 800, fb: 220, scale: 1.6, pivot: [0.95, 1.42], hmax: 2300 });
  thing(GEO.sheep(), GEO.herdPattern(2, 10, 0.07, 26), { kind: 3, size: 256, far: 620, fb: 180, scale: 1.5, pivot: [0.46, 0.7] });
  thing(GEO.haystack(), GEO.scatterPattern(9, 27), { kind: 4, size: 256, far: 1500, fb: 400, scale: 1.2, hmax: 1480 });
  thing(GEO.fence(), GEO.fencePattern(3, 11, 256, 28), { kind: 5, size: 256, far: 520, fb: 160, scale: 1, hmax: 1900 });
  // villages
  const building = (mesh, inst) => {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    attribs(buffer(mesh), [[0, 3, 0], [1, 3, 12], [2, 3, 24], [3, 2, 36]], 44);
    attribs(buffer(inst), [[4, 4, 0], [5, 4, 16], [6, 2, 32]], 40, 1);
    return { vao, verts: mesh.length / GEO.STRIDE, count: inst.length / 10 };
  };
  V.house = building(GEO.house(), vill.houses);
  V.church = building(GEO.church(), vill.churches);
  // sky
  V.sky = gl.createVertexArray(); gl.bindVertexArray(V.sky);
  attribs(buffer(new Float32Array([-1, -1, 3, -1, -1, 3])), [[0, 2, 0]], 8);
  const cl = cloudField(); cloudCount = cl.length / 8;
  V.cloud = gl.createVertexArray(); gl.bindVertexArray(V.cloud);
  attribs(buffer(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1])), [[0, 2, 0]], 8);
  attribs(buffer(cl), [[1, 4, 0], [2, 4, 16]], 32, 1);
  // motes
  {
    const r = rng(77), m = new Float32Array(256 * 4);
    for (let i = 0; i < m.length; i++) m[i] = r();
    V.mote = gl.createVertexArray(); gl.bindVertexArray(V.mote);
    attribs(buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])), [[0, 2, 0]], 8);
    attribs(buffer(m), [[1, 4, 0]], 16, 1);
  }
  gl.bindVertexArray(null);

  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; });
  canvas.addEventListener('webglcontextrestored', () => location.reload());
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
  gl.clearColor(0.66, 0.79, 0.94, 1);

  // start in the meadows just outside Puigcerdà, facing the plain and the Cadí
  const puig = W.places.find((p) => p.name === 'Puigcerdà') || W.places[0];
  HOME = { x: puig.x - 2600, z: puig.z + 1500 };
  cam.x = puig.x + 400; cam.z = puig.z - 600; cam.yaw = 3.83;
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.has('at')) { const p = W.places.find((q) => q.name === h.get('at')); if (p) { cam.x = p.x + 380; cam.z = p.z + 300; cam.yaw = Math.atan2(p.x - cam.x, -(p.z - cam.z)); } }
  if (h.has('x')) cam.x = +h.get('x');
  if (h.has('z')) cam.z = +h.get('z');
  if (h.has('yaw')) cam.yaw = +h.get('yaw');
  if (h.has('pitch')) cam.pitch = +h.get('pitch');
  if (h.has('alt')) cam.altUser = +h.get('alt');
  if (h.has('pause') || matchMedia('(prefers-reduced-motion: reduce)').matches) paused = true;
  cam.heading = cam.yaw;
  cam.ground = elevAt(cam.x, cam.z) * VE; cam.y = cam.ground + cam.altUser; cam.alt = cam.altUser;

  buildUI();
  resize();
  addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (!raf) { last = 0; raf = requestAnimationFrame(frame); } });
  raf = requestAnimationFrame(frame);
}

function resize() {
  const dpr = Math.min(devicePixelRatio || 1, QUAL[qLevel].dpr);
  cssW = innerWidth; cssH = innerHeight;
  vw = Math.max(2, Math.round(cssW * dpr)); vh = Math.max(2, Math.round(cssH * dpr));
  if (canvas.width !== vw || canvas.height !== vh) { canvas.width = vw; canvas.height = vh; }
}

// ───────────────────────── moving through the valley ─────────────────────────
function update(dt) {
  if (fly) {
    fly.t += dt;
    const u = Math.min(1, fly.t / fly.T), e = u * u * u * (u * (u * 6 - 15) + 10);
    cam.x = fly.x0 + (fly.x1 - fly.x0) * e; cam.z = fly.z0 + (fly.z1 - fly.z0) * e;
    cam.ground = elevAt(cam.x, cam.z) * VE;
    const y = fly.y0 + (fly.y1 - fly.y0) * e + Math.sin(Math.PI * e) * fly.peak;
    cam.y = Math.max(y, cam.ground + 2.5);
    if (!dragging) {
      cam.yaw += angDiff(fly.yaw, cam.yaw) * (1 - Math.exp(-dt * 2.6));
      cam.pitch += (-0.06 - cam.pitch) * (1 - Math.exp(-dt * 1.5));
    }
    cam.heading = cam.yaw;
    cam.alt = cam.y - cam.ground;
    if (u >= 1) { cam.altUser = ALT0; fly = null; }
    return;
  }
  if (!paused) {
    cam.heading += angDiff(cam.yaw, cam.heading) * (1 - Math.exp(-dt * 1.5));
    const v = 6.5 + 0.38 * (cam.altUser - ALT0) + 0.12 * Math.max(0, cam.alt - cam.altUser);
    const nx = cam.x + Math.sin(cam.heading) * v * dt, nz = cam.z - Math.cos(cam.heading) * v * dt;
    if (edgeAt(nx, nz) > 9) { cam.x = nx; cam.z = nz; }
    // near the edge of the valley, the wind turns you home
    const lx = cam.x + Math.sin(cam.heading) * 260, lz = cam.z - Math.cos(cam.heading) * 260;
    if (edgeAt(lx, lz) < 16 && !dragging) {
      const home = Math.atan2(HOME.x - cam.x, -(HOME.z - cam.z));
      cam.yaw += clamp(angDiff(home, cam.yaw), -1, 1) * dt * 0.9;
    }
  }
  // glide a few metres over the grass; rise in good time over trees, roofs and steep ground ahead
  const g = elevAt(cam.x, cam.z) * VE, sh = Math.sin(cam.heading), ch = Math.cos(cam.heading);
  let top = -1e9;
  for (let i = 0; i < AHEAD.length; i++) {
    const d = AHEAD[i], px = cam.x + sh * d, pz = cam.z - ch * d;
    const over = Math.max(sstep(0.3, 0.52, coverAt(px, pz, 0)) * 42, sstep(0.15, 0.6, coverAt(px, pz, 3)) * 58);   // clear the bell towers
    const t = elevAt(px, pz) * VE + over - 0.6 * d;
    if (t > top) top = t;
  }
  const target = Math.max(g + cam.altUser, top + ALT0);
  cam.ground = g;
  cam.y += (target - cam.y) * (1 - Math.exp(-dt * (target > cam.y ? 2.6 : 1.3)));
  if (cam.y < g + 1.6) cam.y = g + 1.6;
  cam.alt = cam.y - g;
}
const AHEAD = [0, 14, 30, 52, 80];

function flyTo(p) {
  const dx = p.x - cam.x, dz = p.z - cam.z, d = Math.hypot(dx, dz);
  if (d < 60) return;
  const stand = Math.min(d * 0.6, p.r + 330), k = (d - stand) / d;
  const x1 = cam.x + dx * k, z1 = cam.z + dz * k;
  const y0 = cam.y, y1 = elevAt(x1, z1) * VE + ALT0;
  let peak = clamp(d * 0.07, 12, 260);
  for (let i = 1; i < 48; i++) {           // clear every ridge on the way
    const u = i / 48, e = u * u * u * (u * (u * 6 - 15) + 10), s = Math.sin(Math.PI * e);
    if (s < 0.08) continue;
    const need = elevAt(cam.x + (x1 - cam.x) * e, cam.z + (z1 - cam.z) * e) * VE + 45 - (y0 + (y1 - y0) * e);
    if (need / s > peak) peak = need / s;
  }
  fly = { x0: cam.x, z0: cam.z, x1, z1, y0, y1, peak: Math.min(peak, 4000), yaw: Math.atan2(dx, -dz), t: 0, T: clamp(2.6 + d / 1500, 3.2, 10), place: p };
  setPaused(false);
}

// ───────────────────────── drawing ─────────────────────────
function common(pr) {
  gl.useProgram(pr.p);
  const u = pr.u;
  if (u.uCam) gl.uniform3f(u.uCam, cam.x, cam.y, cam.z);
  if (u.uSun) gl.uniform3fv(u.uSun, SUN);
  if (u.uWind) gl.uniform4f(u.uWind, WIND[0], WIND[1], time, 1);
  if (u.uFog) gl.uniform4f(u.uFog, 0.64, 0.78, 0.95, 1 / 30000);
  if (u.uVP) gl.uniformMatrix4fv(u.uVP, false, VP);
  return u;
}
// is there any forest in this tile? (firs only grow where the cover map says so)
function anyForest(x0, z0, s) {
  const n = s > 200 ? 6 : 3, st = s / n;
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) if (coverAt(x0 + i * st, z0 + j * st, 0) > 0.3) return true;
  return false;
}
const tileHash = (ix, iz) => { const s = Math.sin(ix * 12.9898 + iz * 78.233) * 43758.5453; return s - Math.floor(s); };

// walk the tiles of a layer round the camera; draw those inside the ring and the frustum
function tiles(L, uTile, n, count, mode) {
  const s = L.size, far = L.far, rad = s * 0.78 + 2;
  const ix0 = Math.floor((cam.x - far) / s), ix1 = Math.floor((cam.x + far) / s), iz0 = Math.floor((cam.z - far) / s), iz1 = Math.floor((cam.z + far) / s);
  for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
    const wx = (ix + 0.5) * s, wz = (iz + 0.5) * s, cx = wx - cam.x, cz = wz - cam.z;
    const d2 = cx * cx + cz * cz;
    if (d2 > (far + rad) * (far + rad)) continue;
    const e = elevFast(wx, wz);
    if (e < L.hmin || e > L.hmax) continue;
    if (L.kind === 0 && !anyForest(ix * s, iz * s, s)) continue;
    const gy = e * VE - cam.y, d3 = Math.sqrt(d2 + gy * gy);
    if (d3 - rad > far || d3 + rad < L.near) continue;
    if (!visible(cx, gy, cz, rad + (mode === gl.TRIANGLES ? 40 : 0))) continue;
    gl.uniform4f(uTile, ix * s - cam.x, iz * s - cam.z, s, tileHash(ix, iz));
    gl.drawArraysInstanced(mode, 0, n, count);
    stats.draws++; if (mode === gl.TRIANGLE_STRIP) stats.blades += count;
  }
}

function render() {
  gl.viewport(0, 0, vw, vh);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  stats.blades = 0; stats.draws = 0;
  const q = QUAL[qLevel].q * DEV, pxAng = (2 * tanY) / vh;
  let u;

  // grass, nearest first
  if (cam.alt < 380) {
    u = common(P.grass);
    gl.uniform4f(u.uBlade, (2.8 * pxAng) / Math.sqrt(QUAL[qLevel].q), 0.046 / Math.sqrt(QUAL[qLevel].q), 1.05, 0.1);
    for (const L of GRASS) {
      const g = V.grass[L.vao];
      gl.bindVertexArray(g.vao);
      gl.uniform4f(u.uLod, L.near, L.nb, L.far, L.fb);
      tiles(L, u.uTile, g.n, Math.min(PATTERN_N, Math.round(L.dens * L.size * L.size * q)), gl.TRIANGLE_STRIP);
    }
    stats.grassOnly = stats.blades;
    u = common(P.flower);
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.uniform4f(u.uBlade, 2.8 * pxAng, 0.046, 1.05, 0.085);
    gl.uniform3fv(u.uCamR, cr); gl.uniform3fv(u.uCamU, cu);
    gl.bindVertexArray(V.flower);
    for (const L of FLOWERS) {
      gl.uniform4f(u.uLod, L.near, L.nb, L.far, L.fb);
      tiles(L, u.uTile, 4, Math.min(2048, Math.round(L.dens * L.size * L.size * Math.sqrt(q))), gl.TRIANGLE_STRIP);
    }
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    stats.flowers = stats.blades - stats.grassOnly;
  }
  const bladesDrawn = stats.blades;
  stats.drawsGrass = stats.draws;

  // villages
  u = common(P.house);
  gl.uniform1f(u.uGrow, GROW);
  gl.bindVertexArray(V.house.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, V.house.verts, V.house.count);
  gl.bindVertexArray(V.church.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, V.church.verts, V.church.count);

  // trees, animals, haystacks, fences
  u = common(P.thing);
  for (const T of things) {
    if (cam.alt > 250 && T.kind >= 2) continue;
    gl.bindVertexArray(T.vao);
    gl.uniform4f(u.uLod, T.near, T.nb, T.far, T.fb);
    gl.uniform4f(u.uKind, T.kind, T.scale, T.boost, 0);
    gl.uniform2f(u.uPivot, T.pivot[0], T.pivot[1]);
    tiles(T, u.uTile, T.verts, T.count, gl.TRIANGLES);
  }
  stats.blades = bladesDrawn;
  stats.drawsThings = stats.draws - stats.drawsGrass;

  // the ground: three clip levels round the camera, then the whole valley
  u = common(P.terrain);
  gl.bindVertexArray(V.grid);
  let inner = 0;
  for (let i = 0; i < LEVELS.length; i++) {
    const s = LEVELS[i], R = 62 * s;
    gl.uniform4f(u.uGrid, Math.round(cam.x / s) * s, Math.round(cam.z / s) * s, s, i + 1 < LEVELS.length ? LEVELS[i + 1] : 4 * M);
    gl.uniform2f(u.uMorph, R * 0.66, R * 0.9);
    gl.uniform2f(u.uClip, inner, R);
    gl.drawElements(gl.TRIANGLES, gridIndexCount, gl.UNSIGNED_SHORT, 0);
    inner = R * 0.94;
  }
  gl.bindVertexArray(V.far);
  gl.uniform4f(u.uGrid, 0, 0, 4 * M, 0);
  gl.uniform2f(u.uClip, inner, 1e9);
  gl.drawElements(gl.TRIANGLES, farIndexCount, gl.UNSIGNED_INT, 0);

  // sky behind everything, then the clouds
  u = common(P.sky);
  gl.uniform3f(u.uCamR, cr[0] * tanX, cr[1] * tanX, cr[2] * tanX);
  gl.uniform3f(u.uCamU, cu[0] * tanY, cu[1] * tanY, cu[2] * tanY);
  gl.uniform3fv(u.uCamF, cf);
  gl.bindVertexArray(V.sky);
  gl.depthMask(false);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  u = common(P.cloud);
  gl.uniform1f(u.uTime, time); gl.uniform1f(u.uSunAz, SUN_AZ);
  gl.bindVertexArray(V.cloud);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, cloudCount);

  // seed fluff and butterflies close by
  if (cam.alt < 60) {
    u = common(P.mote);
    gl.uniform3fv(u.uCamR, cr); gl.uniform3fv(u.uCamU, cu);
    gl.bindVertexArray(V.mote);
    gl.uniform4f(u.uBox, 44, 7, cam.ground - cam.y, 0);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 200);
    gl.disable(gl.BLEND); gl.depthMask(true);
    gl.uniform4f(u.uBox, 36, 2.2, cam.ground - cam.y, 1);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 26);
  }
  gl.disable(gl.BLEND); gl.depthMask(true);
}

// ───────────────────────── village names ─────────────────────────
const LBL_N = 12, lbl = [], cand = new Int16Array(200), candScore = new Float32Array(200);
const RANGE = [0, 4200, 10500, 26000, 70000], WEIGHT = [1, 1, 2.3, 5, 12];
let lblTimer = 0, hit = null, hitT = 0;

function project(x, y, z, out) {
  const rx = x - cam.x, ry = y - cam.y, rz = z - cam.z;
  const zc = cf[0] * rx + cf[1] * ry + cf[2] * rz;
  if (zc < 2) return false;
  out[0] = ((cr[0] * rx + cr[2] * rz) / (zc * tanX) * 0.5 + 0.5) * cssW;
  out[1] = (0.5 - (cu[0] * rx + cu[1] * ry + cu[2] * rz) / (zc * tanY) * 0.5) * cssH;
  out[2] = Math.sqrt(rx * rx + ry * ry + rz * rz);
  return true;
}
const anchorY = (p, d) => p.g + (p.top + 7) * (1 + GROW * sstep(250, 6000, d));
const pr3 = [0, 0, 0];
function hidden(p, ay) {       // is the village behind a ridge?
  const dx = p.x - cam.x, dz = p.z - cam.z, dy = ay - cam.y;
  for (let i = 2; i < 18; i++) {
    const t = i / 18;
    if (elevFast(cam.x + dx * t, cam.z + dz * t) * VE > cam.y + dy * t + 12) return true;
  }
  return false;
}
function pickLabels() {
  const places = W.places, wide = cssW > cssH;
  const reach = 1 + cam.alt / 110, maxN = wide ? 9 : 6;
  let n = 0;
  for (let i = 0; i < places.length && n < 200; i++) {
    const p = places[i];
    const d = Math.hypot(p.x - cam.x, p.z - cam.z);
    if (d > RANGE[p.prio] * reach && p !== hit) continue;
    const ay = anchorY(p, d);
    if (!project(p.x, ay, p.z, pr3)) continue;
    if (pr3[0] < 30 || pr3[0] > cssW - 30 || pr3[1] < 70 || pr3[1] > cssH - 90) continue;
    if (p !== hit && hidden(p, ay)) continue;
    cand[n] = i; candScore[n] = p === hit ? -1 : d / WEIGHT[p.prio]; n++;
  }
  for (let i = 1; i < n; i++) {       // insertion sort, no garbage
    const c = cand[i], s = candScore[i]; let j = i - 1;
    while (j >= 0 && candScore[j] > s) { cand[j + 1] = cand[j]; candScore[j + 1] = candScore[j]; j--; }
    cand[j + 1] = c; candScore[j + 1] = s;
  }
  let used = 0;
  for (const L of lbl) L.keep = false;
  for (let i = 0; i < n && used < maxN; i++) {
    const p = places[cand[i]];
    project(p.x, anchorY(p, Math.hypot(p.x - cam.x, p.z - cam.z)), p.z, pr3);
    const w = p.name.length * (p.prio >= 3 ? 10 : 8) + 20, x0 = pr3[0] - w / 2, y0 = pr3[1] - 56;
    let clash = false;
    for (const L of lbl) if (L.keep && x0 < L.bx + L.bw && x0 + w > L.bx && y0 < L.by + 52 && y0 + 52 > L.by) { clash = true; break; }
    if (clash) continue;
    let L = lbl.find((q) => q.place === p) || lbl.find((q) => !q.place) || lbl.find((q) => !q.keep && !q.on);
    if (!L) continue;
    if (L.place !== p) {
      L.place = p; L.name.textContent = p.name;
      L.el.className = 'lbl p' + p.prio + (p === hit ? ' hit' : '');
    }
    L.keep = true; L.bx = x0; L.by = y0; L.bw = w; used++;
  }
  for (const L of lbl) {
    if (L.keep !== L.on) { L.on = L.keep; L.el.classList.toggle('on', L.on); if (!L.on) L.free = performance.now() + 400; }
    if (!L.on && L.place && performance.now() > L.free) L.place = null;
  }
}
function moveLabels() {
  for (const L of lbl) {
    const p = L.place;
    if (!p) continue;
    const d0 = Math.hypot(p.x - cam.x, p.z - cam.z);
    if (!project(p.x, anchorY(p, d0), p.z, pr3)) { L.el.style.transform = 'translate3d(-999px,0,0)'; continue; }
    L.el.style.transform = `translate3d(${pr3[0].toFixed(1)}px,${pr3[1].toFixed(1)}px,0) translate(-50%,-100%)`;
    const km = Math.round(d0 / 100);
    if (km !== L.km) { L.km = km; L.dist.textContent = p === hit ? `${p.alt.toLocaleString('ca')} m · a ${(km / 10).toLocaleString('ca')} km` : `${(km / 10).toLocaleString('ca')} km`; }
  }
}
let sayTimer = 0;
function say(html) {
  const s = $('say'); s.innerHTML = html; s.classList.add('on');
  clearTimeout(sayTimer); sayTimer = setTimeout(() => s.classList.remove('on'), 4200);
}
function choose(p) {
  hit = p; hitT = time;
  const d = Math.hypot(p.x - cam.x, p.z - cam.z);
  for (const L of lbl) { if (L.place) L.el.classList.toggle('hit', L.place === p); L.km = -1; }
  say(`<b>${p.name}</b> · ${p.alt.toLocaleString('ca')} m${d > 400 ? ` · hi anem, a ${(d / 1000).toLocaleString('ca', { maximumFractionDigits: 1 })} km` : ''}`);
  flyTo(p);
  lblTimer = 0;
}
function setPaused(v) { paused = v; $('pause').setAttribute('aria-pressed', v ? 'true' : 'false'); }

// ───────────────────────── interface ─────────────────────────
function buildUI() {
  const box = $('labels');
  for (let i = 0; i < LBL_N; i++) {
    const el = document.createElement('button'); el.type = 'button'; el.className = 'lbl';
    const name = document.createElement('b'), dist = document.createElement('i');
    el.append(name, dist); box.append(el);
    const L = { el, name, dist, place: null, on: false, keep: false, km: -1, bx: 0, by: 0, bw: 0, free: 0 };
    el.addEventListener('click', () => { if (L.place) choose(L.place); });
    lbl.push(L);
  }
  // mini-map
  const map = $('map'), inn = $('mapin');
  inn.prepend(paintMiniMap(520));
  const shown = [];
  for (const p of [...W.places].sort((a, b) => b.prio - a.prio)) {
    if (p.prio < 2) continue;
    const u = mapU(p.x) * 100, v = mapV(p.z) * 100;
    const d = document.createElement('span'); d.className = 'dot' + (p.prio < 3 ? ' s' : '');
    d.style.left = u + '%'; d.style.top = v + '%'; inn.append(d);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'mn p' + p.prio; b.textContent = p.name;
    b.style.left = u + '%'; b.style.top = v + '%';
    // keep names from piling up (measured for a 360 px wide open map)
    const w = (p.name.length * (p.prio >= 3 ? 7.4 : 6.3) + 8) / 3.6, hh = 5.4, x0 = u - w / 2, y0 = v - hh * 1.25;
    if (!shown.some((q) => x0 < q[0] + q[2] && x0 + w > q[0] && y0 < q[1] + hh && y0 + hh > q[1])) { shown.push([x0, y0, w]); b.classList.add('show'); }
    b.addEventListener('click', (e) => { e.stopPropagation(); map.classList.remove('open'); choose(p); });
    inn.append(b);
  }
  const openMap = () => map.classList.add('open');
  map.addEventListener('click', (e) => {
    if (!map.classList.contains('open')) { openMap(); return; }
    // a tap on the open map flies to the nearest village
    const r = inn.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
    let best = null, bd = 0.06;
    for (const p of W.places) { const dd = Math.hypot(mapU(p.x) - fx, (mapV(p.z) - fy) * (r.height / r.width)); if (dd < bd && p.prio >= 2) { bd = dd; best = p; } }
    map.classList.remove('open');
    if (best) choose(best);
  });
  map.addEventListener('keydown', (e) => { if (e.key === 'Enter') openMap(); if (e.key === 'Escape') map.classList.remove('open'); });
  $('mapclose').addEventListener('click', (e) => { e.stopPropagation(); map.classList.remove('open'); });

  $('pause').addEventListener('click', () => { if (fly) return; setPaused(!paused); });
  const rise = (k) => { if (fly) return; cam.altUser = clamp(Math.max(cam.altUser, ALT0) * k, ALT0, ALT_MAX); };
  $('up').addEventListener('click', () => rise(4.5));
  $('down').addEventListener('click', () => rise(1 / 4.5));

  // one finger looks around, two fingers pinch to rise or sink (and twist to turn)
  const pts = new Map();
  let pd = 0, pa = 0, palt = ALT0;
  const two = () => { const [a, b] = [...pts.values()]; return [Math.hypot(a.x - b.x, a.y - b.y), Math.atan2(b.y - a.y, b.x - a.x)]; };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragging = true;
    if (pts.size === 2) { [pd, pa] = two(); palt = Math.max(cam.altUser, ALT0); }
    map.classList.remove('open');
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pts.size === 1) {
      const k = (2 * tanY) / cssH;
      cam.yaw -= dx * k * 1.15; cam.pitch = clamp(cam.pitch + dy * k * 1.15, -0.75, 0.6);
    } else if (pts.size === 2) {
      const [d, a] = two();
      if (!fly) cam.altUser = clamp(palt * Math.pow(pd / Math.max(d, 1), 3), ALT0, ALT_MAX);
      cam.yaw -= angDiff(a, pa); pa = a;
    }
  });
  const end = (e) => { pts.delete(e.pointerId); if (pts.size === 0) dragging = false; if (pts.size === 1) { /* keep looking with the finger that stays */ } };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (!fly) cam.altUser = clamp(Math.max(cam.altUser, ALT0) * Math.exp(e.deltaY * 0.0022), ALT0, ALT_MAX); }, { passive: false });
  addEventListener('keydown', (e) => {
    if (e.key === ' ') { e.preventDefault(); if (!fly) setPaused(!paused); }
    else if (e.key === 'ArrowLeft') cam.yaw -= 0.12; else if (e.key === 'ArrowRight') cam.yaw += 0.12;
    else if (e.key === 'ArrowUp') rise(1.6); else if (e.key === 'ArrowDown') rise(1 / 1.6);
  });
  setPaused(paused);
}

// ───────────────────────── the loop ─────────────────────────
let raf = 0, last = 0, ready = false, slow = 0, perfT = 0, frames = 0, mapT = 0;
function frame(t) {
  raf = requestAnimationFrame(frame);
  const now = t * 0.001;
  const raw = last ? now - last : 0.016;
  last = now;
  const dt = Math.min(raw, 0.05);
  time += dt;
  update(dt);
  setCamera();
  render();
  if (now > lblTimer) { lblTimer = now + (fly ? 0.12 : 0.25); if (hit && !fly && time - hitT > 9) { hit = null; for (const L of lbl) { L.el.classList.remove('hit'); L.km = -1; } } pickLabels(); }
  moveLabels();
  if (now > mapT) {
    mapT = now + 0.1;
    $('me').style.transform = `translate(${($('mapin').clientWidth * mapU(cam.x)).toFixed(1)}px,${($('mapin').clientHeight * mapV(cam.z)).toFixed(1)}px) rotate(${cam.yaw.toFixed(3)}rad)`;
  }
  // step the quality down when the frames stay long
  stats.ms += (raw * 1000 - stats.ms) * 0.05; frames++;
  if (!qFixed && frames > 90 && now > perfT) {
    perfT = now + 1.2;
    slow = stats.ms > 24 ? slow + 1 : 0;
    if (slow >= 2 && qLevel < QUAL.length - 1) { qLevel++; slow = 0; frames = 0; stats.ms = 16; resize(); }
  }
  stats.level = qLevel;
  if (!ready) {
    ready = true;
    document.documentElement.dataset.ready = 'true';
    stats.bootMs = Math.round(performance.now());
    $('veil').classList.add('gone');
  }
}

window.__herba = { cam, stats, W, flyTo: (name) => { const p = W.places.find((q) => q.name === name); if (p) choose(p); return !!p; }, set: (o) => Object.assign(cam, o) };
boot().catch((e) => { console.error(e); $('veil').textContent = 'No s’ha pogut pintar el prat: ' + e.message; });
