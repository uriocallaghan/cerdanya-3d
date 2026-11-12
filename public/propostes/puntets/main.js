// Puntillisme — the Cerdanya as a pointillist painting made of loose dots.
// Raw WebGL2, no libraries. The painter (worker.js) decides every dot once;
// here they are only drawn: one program, a handful of draw calls, everything
// that moves (wind, cloud shadows, the settling after a camera move, the rain
// of dots at the start) is computed per dot in the vertex shader.
import { PIGMENTS, GEO, rgb } from './paleta.js';
import { VS_DOTS, FS_DOTS, VS_MESH, FS_MESH } from './shaders.js';

const RAD = Math.PI / 180;
const canvas = document.getElementById('tela');
const avis = document.getElementById('avis');
const nomsEl = document.getElementById('noms');
const params = new URLSearchParams(location.search);
const phone = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// how much picture each kind of device gets
const cfg = phone
  ? { D0: 560, broadLevel: 2, edgeShare: 0.14, villageExtra: 1, apronLevel: 1, meshStep: 4, skyD: 0.8, dprCap: 1.5 }
  : { D0: 600, broadLevel: 3, edgeShare: 0, villageExtra: 1, apronLevel: 2, meshStep: 3, skyD: 0.62, dprCap: 1.5 };

const gl = canvas.getContext('webgl2', { antialias: !params.has('nomsaa'), alpha: false, depth: true, stencil: false, powerPreference: 'high-performance' });
if (!gl) {
  avis.textContent = 'Aquest dispositiu no pot pintar el quadre (cal WebGL 2).';
  document.documentElement.dataset.ready = 'true';
  throw new Error('WebGL2 unavailable');
}
const MSAA = gl.getParameter(gl.SAMPLES) > 1;
const MAX_POINT = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1];
const QUADS = MAX_POINT < 48 || params.has('quads'); // tiny point sprites? then instanced quads
const PAD = 40; // the viewport is larger than the canvas so that point sprites are not dropped at the edges

// ── programs ───────────────────────────────────────────────────────────────
function program(vs, fs, defines) {
  const head = '#version 300 es\n' + defines.map((d) => `#define ${d}\n`).join('');
  const mk = (type, src) => {
    const s = gl.createShader(type); gl.shaderSource(s, head + src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
  return { p, u };
}
const defs = [];
if (QUADS) defs.push('QUAD');
if (!MSAA) defs.push('NOMSAA');
const progDots = program(VS_DOTS, FS_DOTS, defs);
const progMesh = program(VS_MESH, FS_MESH, defs);

// ── textures: pigments, a tiling noise (wind, cloud shadows), the dabs ─────
function tex(unit, w, h, internal, format, data, filter, wrap) {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, gl.UNSIGNED_BYTE, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  return t;
}
{
  const pal = new Uint8Array(32 * 4);
  PIGMENTS.forEach((h, i) => { const c = rgb(h); pal.set([c[0], c[1], c[2], 255], i * 4); });
  tex(0, 32, 1, gl.RGBA8, gl.RGBA, pal, gl.NEAREST, gl.CLAMP_TO_EDGE);

  // tiling value noise, two independent channels
  let s = 12345; const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const N = 64, noise = new Uint8Array(N * N * 2);
  for (let ch = 0; ch < 2; ch++) {
    const lat = (n) => Float32Array.from({ length: n * n }, r);
    const a = lat(6), b = lat(13);
    const samp = (l, n, x, y) => {
      const fx = x * n, fy = y * n, xi = Math.floor(fx), yi = Math.floor(fy), u = fx - xi, v = fy - yi, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
      const g = (i, j) => l[(j % n) * n + (i % n)];
      return g(xi, yi) * (1 - su) * (1 - sv) + g(xi + 1, yi) * su * (1 - sv) + g(xi, yi + 1) * (1 - su) * sv + g(xi + 1, yi + 1) * su * sv;
    };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) noise[(y * N + x) * 2 + ch] = 255 * Math.min(1, Math.max(0, 0.68 * samp(a, 6, x / N, y / N) + 0.32 * samp(b, 13, x / N, y / N)));
  }
  tex(1, N, N, gl.RG8, gl.RG, noise, gl.LINEAR, gl.REPEAT);

  // the dabs: 16 slightly irregular round touches. R = signed distance to the edge, G = impasto relief
  const CELL = 32, A = CELL * 4, dab = new Uint8Array(A * A * 2), H = new Float32Array(CELL * CELL);
  for (let c = 0; c < 16; c++) {
    const a2 = (r() - 0.5) * 0.2, p2 = r() * 6.28, a3 = (r() - 0.5) * 0.12, p3 = r() * 6.28, a5 = (r() - 0.5) * 0.07, p5 = r() * 6.28, sd = r() * 3.14, sf = 9 + r() * 7;
    const ox = (c % 4) * CELL, oy = (c >> 2) * CELL;
    const shape = (x, y) => {
      const u = ((x + 0.5) / CELL) * 2 - 1, v = ((y + 0.5) / CELL) * 2 - 1, rho = Math.hypot(u, v), th = Math.atan2(v, u);
      const R = 0.8 * (1 + a2 * Math.cos(2 * th + p2) + a3 * Math.cos(3 * th + p3) + a5 * Math.cos(5 * th + p5));
      return [R - rho, rho / R, u, v];
    };
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      const [, q, u, v] = shape(x, y);
      // paint is thicker at the rim where the brush lifted, with faint bristle streaks
      H[y * CELL + x] = q < 1 ? 0.55 * (1 - q * q) + 0.5 * Math.exp(-(((q - 0.76) / 0.17) ** 2)) + 0.1 * Math.sin((u * Math.cos(sd) + v * Math.sin(sd)) * sf) : 0;
    }
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      const [d] = shape(x, y), i = y * CELL + x;
      const gx = (H[y * CELL + Math.min(CELL - 1, x + 1)] - H[y * CELL + Math.max(0, x - 1)]) * 0.5, gy = (H[Math.min(CELL - 1, y + 1) * CELL + x] - H[Math.max(0, y - 1) * CELL + x]) * 0.5;
      const o = ((oy + y) * A + ox + x) * 2;
      dab[o] = 255 * Math.min(1, Math.max(0, 0.5 + d / 0.5));
      dab[o + 1] = 255 * Math.min(1, Math.max(0, 0.5 + (gx * 0.62 + gy * 0.78) * 3.2)); // light from the upper left
    }
  }
  tex(2, A, A, gl.RG8, gl.RG, dab, gl.LINEAR, gl.CLAMP_TO_EDGE);
}

// ── geometry ───────────────────────────────────────────────────────────────
let quadBuf = null;
if (QUADS) { quadBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW); }
const batches = []; // { vao, count, kind, level, birth }
function addBatch(buf, count, kind, level) {
  const vao = gl.createVertexArray(), vbo = gl.createBuffer();
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(buf), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 4, gl.UNSIGNED_SHORT, 16, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribIPointer(1, 4, gl.UNSIGNED_BYTE, 16, 8);
  gl.enableVertexAttribArray(2); gl.vertexAttribIPointer(2, 4, gl.UNSIGNED_BYTE, 16, 12);
  if (QUADS) {
    for (let i = 0; i < 3; i++) gl.vertexAttribDivisor(i, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf); gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 0, 0);
  }
  gl.bindVertexArray(null);
  const first = !batches.some((b) => b.kind === kind);
  const birth = calm ? -100 : clock + (kind === 'sky' ? 0.05 : first ? 0.25 : 0.1);
  batches.push({ vao, count, kind, level, birth });
  batches.sort((a, b) => (a.kind === b.kind ? b.level - a.level : a.kind === 'sky' ? -1 : 1)); // sky, then land finest first
  lastBirth = Math.max(lastBirth, birth);
}
let mesh = null;
function addMesh(pos, col, idx) {
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const a = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, a); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, col, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 0, 0);
  const e = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, e); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  mesh = { vao, count: idx.length };
}

// ── camera ─────────────────────────────────────────────────────────────────
// An orbit camera with a shifted lens: the ground target sits low in the frame
// so that the horizon and a big sky stay in the picture at any zoom.
const cam = { tx: 0, tz: 0, ty: 2000, dist: 60000, az: 62 * RAD, pitch: 27 * RAD };
const lagCam = { ...cam }, lagVel = { tx: 0, tz: 0, ty: 0, dist: 0, az: 0, pitch: 0 };
const view = { W: 1, H: 1, dpr: 1, Wd: 1, Hd: 1, focal: 400, sx: 1, sy: 1, shy: 0, targetY: 0.6, dome: 0.5 };
const LIM = { minDist: phone ? 6000 : 5200, maxDist: 120000, minPitch: 13 * RAD, maxPitch: 66 * RAD };
let ground = null; // { heights, cx, cz, bbox, fit, places }
const B = { rx: 0, ry: 0, rz: 0, ux: 0, uy: 0, uz: 0, fx: 0, fy: 0, fz: 0, ex: 0, ey: 0, ez: 0, A: 0, Bz: 0 };
function basis(c, o) {
  const sa = Math.sin(c.az), ca = Math.cos(c.az), sp = Math.sin(c.pitch), cp = Math.cos(c.pitch);
  o.fx = sa * cp; o.fy = -sp; o.fz = -ca * cp;
  o.rx = ca; o.ry = 0; o.rz = sa;
  o.ux = sa * sp; o.uy = cp; o.uz = -ca * sp;
  o.ex = c.tx - o.fx * c.dist; o.ey = c.ty - o.fy * c.dist; o.ez = c.tz - o.fz * c.dist;
  const near = Math.max(120, c.dist * 0.06), far = c.dist * 5 + 260000;
  o.A = (far + near) / (far - near); o.Bz = (-2 * far * near) / (far - near);
  return o;
}
/** world → clip, column-major. sky: rotation only. */
const domeCam = { tx: 0, tz: 0, ty: 0, dist: 1, az: 0, pitch: 0 };
function buildVP(c, m, sky) {
  // painter's licence: the sky is drawn as if we looked less steeply down, so the horizon stays in the picture
  if (sky) { domeCam.az = c.az; domeCam.pitch = c.pitch * view.dome; }
  const o = basis(sky ? domeCam : c, B), { sx, sy, shy } = view;
  const er = sky ? 0 : -(o.rx * o.ex + o.ry * o.ey + o.rz * o.ez), eu = sky ? 0 : -(o.ux * o.ex + o.uy * o.ey + o.uz * o.ez), ef = sky ? 0 : -(o.fx * o.ex + o.fy * o.ey + o.fz * o.ez);
  m[0] = sx * o.rx; m[4] = sx * o.ry; m[8] = sx * o.rz; m[12] = sx * er;
  m[1] = sy * o.ux + shy * o.fx; m[5] = sy * o.uy + shy * o.fy; m[9] = sy * o.uz + shy * o.fz; m[13] = sy * eu + shy * ef;
  m[2] = o.A * o.fx; m[6] = o.A * o.fy; m[10] = o.A * o.fz; m[14] = o.A * ef + o.Bz;
  m[3] = o.fx; m[7] = o.fy; m[11] = o.fz; m[15] = ef;
  return m;
}
const mVP = new Float32Array(16), mVPlag = new Float32Array(16), mSky = new Float32Array(16), mSkylag = new Float32Array(16);
const ndc2cssX = (nx) => ((nx * 0.5 + 0.5) * (view.Wd + 2 * PAD) - PAD) / view.dpr;
const ndc2cssY = (ny) => view.H - ((ny * 0.5 + 0.5) * (view.Hd + 2 * PAD) - PAD) / view.dpr;
/** project a world point with matrix m → out[0..1] css px, returns view depth */
function project(m, x, y, z, out) {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  out[0] = ndc2cssX((m[0] * x + m[4] * y + m[8] * z + m[12]) / w);
  out[1] = ndc2cssY((m[1] * x + m[5] * y + m[9] * z + m[13]) / w);
  return w;
}
const _g = [0, 0];
/** the point of the ground plane (y = cam.ty) under a screen position */
function groundAt(x, y, out) {
  const o = basis(cam, B);
  const nx = ((x * view.dpr + PAD) / (view.Wd + 2 * PAD)) * 2 - 1, ny = (((view.H - y) * view.dpr + PAD) / (view.Hd + 2 * PAD)) * 2 - 1;
  const a = nx / view.sx, b = (ny - view.shy) / view.sy;
  let dx = o.rx * a + o.ux * b + o.fx, dy = o.ry * a + o.uy * b + o.fy, dz = o.rz * a + o.uz * b + o.fz;
  const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
  if (dy > -0.07) dy = -0.07; // never chase the horizon
  const t = (cam.ty - o.ey) / dy;
  out[0] = o.ex + dx * t; out[1] = o.ez + dz * t;
  return out;
}
const onLand = (g) => !!ground && g[0] > ground.bbox[0] && g[0] < ground.bbox[2] && g[1] > ground.bbox[1] && g[1] < ground.bbox[3];
function heightAt(x, z) {
  if (!ground) return 2000;
  const px = Math.min(GEO.W1 - 2, Math.max(0, x / GEO.M + ground.cx - 0.5)), py = Math.min(GEO.H1 - 2, Math.max(0, z / GEO.M + ground.cz - 0.5));
  const xi = px | 0, yi = py | 0, u = px - xi, v = py - yi, i = yi * GEO.W1 + xi, h = ground.heights;
  return (h[i] * (1 - u) * (1 - v) + h[i + 1] * u * (1 - v) + h[i + GEO.W1] * (1 - u) * v + h[i + GEO.W1 + 1] * u * v) * GEO.EXAG;
}

function resize() {
  const W = Math.max(1, canvas.clientWidth), H = Math.max(1, canvas.clientHeight), dpr = Math.min(window.devicePixelRatio || 1, cfg.dprCap);
  view.W = W; view.H = H; view.dpr = dpr; view.Wd = Math.round(W * dpr); view.Hd = Math.round(H * dpr);
  if (canvas.width !== view.Wd || canvas.height !== view.Hd) { canvas.width = view.Wd; canvas.height = view.Hd; }
  const portrait = H > W;
  view.focal = Math.min(1.15 * W, 0.95 * H); // css px
  view.targetY = portrait ? 0.66 : 0.62;
  view.dome = portrait ? 0.55 : 0.42;
  view.sx = (2 * view.focal * dpr) / (view.Wd + 2 * PAD); view.sy = (2 * view.focal * dpr) / (view.Hd + 2 * PAD);
  view.shy = (((1 - view.targetY) * view.Hd + PAD) / (view.Hd + 2 * PAD)) * 2 - 1;
  dirty = true;
  if (ground && !userMoved) { Object.assign(cam, homeView()); Object.assign(lagCam, cam); distGoal = cam.dist; LIM.maxDist = cam.dist * 1.35; }
}
/** opening view: the whole territory, as large as it fits under the sky */
function homeView() {
  const portrait = view.H > view.W, pts = ground.fit, o2 = [0, 0];
  const c = { tx: 0, tz: 0, ty: heightAt(0, 0), dist: 60000, az: (+params.get('az') || (portrait ? 62 : 36)) * RAD, pitch: (+params.get('pitch') || (portrait ? 40 : 29)) * RAD };
  const mx = view.W * (portrait ? -0.035 : 0.03), yBottom = view.H * (portrait ? 0.97 : 0.96);
  const m = new Float32Array(16);
  const box = () => {
    const save = { ...cam }; Object.assign(cam, c); buildVP(cam, m, false); Object.assign(cam, save);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < pts.length; i += 3) { project(m, pts[i], pts[i + 1], pts[i + 2], o2); if (o2[0] < x0) x0 = o2[0]; if (o2[0] > x1) x1 = o2[0]; if (o2[1] < y0) y0 = o2[1]; if (o2[1] > y1) y1 = o2[1]; }
    return [x0, x1, y0, y1];
  };
  const sa = Math.sin(c.az), ca = Math.cos(c.az), sp = Math.sin(c.pitch);
  const yTop = view.H * (portrait ? 0.48 : 0.28); // the far edge of the land should not climb above this
  for (let it = 0; it < 30; it++) {
    // slide the target so the land is centred and its near edge sits at the bottom margin…
    for (let k2 = 0; k2 < 3; k2++) {
      const [x0, x1, , y1] = box();
      const k = c.dist / view.focal, dxs = (x0 + x1) / 2 - view.W / 2, back = ((y1 - yBottom) * k * 0.55) / sp;
      c.tx += ca * dxs * k * 0.8 - sa * back; c.tz += sa * dxs * k * 0.8 + ca * back;
      c.ty = heightAt(c.tx, c.tz);
    }
    // …then step back or forward until it just fits
    const [x0, x1, y0, y1] = box();
    const s = Math.max((x1 - x0) / (view.W - 2 * mx), (y1 - y0) / (yBottom - yTop));
    c.dist *= Math.pow(Math.min(1.4, Math.max(0.7, s)), 0.7);
  }
  return c;
}

// ── input ──────────────────────────────────────────────────────────────────
const pts = new Map();
let gesture = null, inertia = { vx: 0, vz: 0 }, distGoal = cam.dist, zoomAnchor = [0, 0], lastMoveT = 0;
let dirty = true, interacting = false, userMoved = false;
const grab = [0, 0];
function clampCam() {
  cam.pitch = Math.min(LIM.maxPitch, Math.max(LIM.minPitch, cam.pitch));
  cam.dist = Math.min(LIM.maxDist, Math.max(LIM.minDist, cam.dist));
  if (ground) {
    // the target stays over the land: inside an ellipse inscribed in the territory's box
    const b = ground.bbox, mx = (b[0] + b[2]) / 2, mz = (b[1] + b[3]) / 2, ux = (cam.tx - mx) / ((b[2] - b[0]) * 0.43), uz = (cam.tz - mz) / ((b[3] - b[1]) * 0.43), q = Math.hypot(ux, uz);
    if (q > 1) { cam.tx = mx + ((cam.tx - mx) / q); cam.tz = mz + ((cam.tz - mz) / q); inertia.vx = inertia.vz = 0; }
  }
}
function startGesture() {
  const arr = [...pts.values()];
  inertia.vx = inertia.vz = 0;
  if (arr.length === 1) {
    const p = arr[0];
    gesture = { kind: p.orbit ? 'orbit' : 'pan' };
    groundAt(p.x, p.y, grab);
  } else if (arr.length >= 2) {
    const [a, b] = arr;
    gesture = { kind: 'two', mode: null, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x), nX: 0, nY: 0, nD: 0, nA: 0 };
  } else gesture = null;
  interacting = arr.length > 0;
  canvas.classList.toggle('arrossega', interacting);
}
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
  canvas.setPointerCapture(e.pointerId);
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now(), orbit: e.pointerType === 'mouse' && (e.button === 2 || e.ctrlKey || e.shiftKey), moved: 0 });
  distGoal = cam.dist; userMoved = true;
  startGesture();
  e.preventDefault();
});
canvas.addEventListener('pointermove', (e) => {
  const p = pts.get(e.pointerId); if (!p || !gesture) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY; p.moved += Math.abs(dx) + Math.abs(dy);
  const now = performance.now(), dt = Math.max(0.004, (now - lastMoveT) / 1000); lastMoveT = now;
  if (gesture.kind === 'pan') {
    groundAt(p.x, p.y, _g);
    const mx = grab[0] - _g[0], mz = grab[1] - _g[1];
    cam.tx += mx; cam.tz += mz;
    const k = Math.min(1, dt * 18), vmax = cam.dist * 2.2; inertia.vx += (Math.max(-vmax, Math.min(vmax, mx / dt)) - inertia.vx) * k; inertia.vz += (Math.max(-vmax, Math.min(vmax, mz / dt)) - inertia.vz) * k;
  } else if (gesture.kind === 'orbit') {
    cam.az -= dx * 0.0052; cam.pitch += dy * 0.0042;
  } else if (gesture.kind === 'two') {
    const [a, b] = [...pts.values()];
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, d = Math.max(8, Math.hypot(a.x - b.x, a.y - b.y));
    let ang = Math.atan2(b.y - a.y, b.x - a.x), da = ang - gesture.ang;
    if (da > Math.PI) da -= 2 * Math.PI; else if (da < -Math.PI) da += 2 * Math.PI;
    const g = gesture;
    if (!g.mode) {
      // net movement since the fingers landed: both sliding up or down side by side = tilt; anything else = pinch / twist / pan
      g.nX += cx - g.cx; g.nY += cy - g.cy; g.nD += d - g.d; g.nA += da * d * 0.5;
      const mY = Math.abs(g.nY), mD = Math.abs(g.nD), mA = Math.abs(g.nA), mX = Math.abs(g.nX);
      if (Math.max(mY, mD, mA, mX) > 11) {
        const sideBySide = Math.abs(a.x - b.x) > Math.abs(a.y - b.y) * 0.8;
        g.mode = sideBySide && mY > 2 * mD && mY > 2 * mA && mY > 1.5 * mX ? 'tilt' : 'pinch';
      }
    }
    if (g.mode === 'tilt') cam.pitch += (cy - g.cy) * 0.0055;
    else if (g.mode === 'pinch') {
      const on = onLand(groundAt(g.cx, g.cy, grab)); // what was under the fingers…
      cam.dist *= g.d / d; cam.az -= da; clampCam();
      groundAt(cx, cy, _g); // …stays under them (unless they are out on the mist)
      if (on) { cam.tx += grab[0] - _g[0]; cam.tz += grab[1] - _g[1]; }
    }
    g.cx = cx; g.cy = cy; g.d = d; g.ang = ang;
    distGoal = cam.dist;
  }
  clampCam(); dirty = true;
});
function endPointer(e) {
  const p = pts.get(e.pointerId); if (!p) return;
  pts.delete(e.pointerId);
  const wasPan = gesture && gesture.kind === 'pan';
  if (pts.size === 0 && p.moved < 9 && performance.now() - p.t0 < 450) { inertia.vx = inertia.vz = 0; tap(e.clientX, e.clientY); }
  else if (!wasPan || performance.now() - lastMoveT > 90) inertia.vx = inertia.vz = 0;
  startGesture();
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const dy = Math.max(-160, Math.min(160, e.deltaMode ? e.deltaY * 30 : e.deltaY));
  distGoal = Math.min(LIM.maxDist, Math.max(LIM.minDist, distGoal * Math.exp(dy * (e.ctrlKey ? 0.011 : 0.0017))));
  zoomAnchor[0] = e.clientX; zoomAnchor[1] = e.clientY; dirty = true; userMoved = true;
}, { passive: false });
canvas.addEventListener('dblclick', (e) => { distGoal = Math.max(LIM.minDist, cam.dist * 0.5); zoomAnchor[0] = e.clientX; zoomAnchor[1] = e.clientY; });
for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

// ── village names ──────────────────────────────────────────────────────────
let labels = [], selected = -1, pulse = { id: 0, t0: -10 }, relabel = true;
const fmtAlt = (a) => (a >= 1000 ? Math.floor(a / 1000) + '.' + String(a % 1000).padStart(3, '0') : String(a)) + ' m';
function makeLabels(llocs, pos) {
  labels = llocs.map((l, i) => {
    const el = document.createElement('div');
    el.className = 'nom p' + l.p; el.textContent = l.n;
    nomsEl.appendChild(el);
    return { i, el, name: l.n, alt: l.a, prio: l.p, x: pos[i][0], y: pos[i][1], z: pos[i][2], w: 0, h: 0, sx: 0, sy: 0, shown: false, on: false };
  });
  for (const l of labels) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; }
  // order of preference when names compete for room
  labels.order = [...labels].sort((a, b) => b.prio - a.prio || (b.alt === null) - (a.alt === null) || a.i - b.i);
}
const taken = [];
function layoutLabels() {
  if (!labels.length) return;
  const o2 = [0, 0], W = view.W, H = view.H;
  const minPrio = cam.dist < 15000 ? 1 : 2;
  taken.length = 0;
  const place = (l, force) => {
    const w = project(mVP, l.x, l.y, l.z, o2);
    l.on = false;
    if (w <= 0 || (l.prio < minPrio && !force)) return;
    const pad = l.prio >= 3 ? 8 : l.prio === 2 ? 11 : 16;
    const lift = 7 + Math.min(10, (cfg.D0 * 0.3 * view.focal) / w);
    const x0 = o2[0] - l.w / 2, y0 = o2[1] - lift - l.h, x1 = x0 + l.w, y1 = y0 + l.h;
    if (x1 < 4 || x0 > W - 4 || y0 < 48 || y1 > H - 4) return;
    if (!force) for (let k = 0; k < taken.length; k += 4) if (x0 < taken[k + 2] + pad && x1 > taken[k] - pad && y0 < taken[k + 3] + pad * 0.6 && y1 > taken[k + 1] - pad * 0.6) return;
    taken.push(x0, y0, x1, y1); l.on = true; l.sx = x0; l.sy = y0; l.ax = o2[0]; l.ay = o2[1];
  };
  if (selected >= 0) place(labels[selected], true);
  for (const l of labels.order) if (l.i !== selected) place(l, false);
  for (const l of labels) {
    if (l.on) l.el.style.transform = `translate3d(${l.sx.toFixed(1)}px,${l.sy.toFixed(1)}px,0)`;
    if (l.on !== l.shown) { l.shown = l.on; l.el.classList.toggle('vist', l.on); }
  }
}
function select(i) {
  if (selected >= 0) { const l = labels[selected]; l.el.classList.remove('tria'); l.el.textContent = l.name; l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; }
  selected = i;
  if (i >= 0) {
    const l = labels[i];
    l.el.classList.add('tria');
    if (l.alt != null) { const s = document.createElement('small'); s.textContent = fmtAlt(l.alt); l.el.appendChild(s); }
    l.w = l.el.offsetWidth; l.h = l.el.offsetHeight;
    pulse = { id: i + 1, t0: clock };
  }
  dirty = true; relabel = true;
}
function tap(x, y) {
  let best = -1, bd = 1e9;
  for (const l of labels) {
    if (!l.on) continue;
    const inRect = x > l.sx - 8 && x < l.sx + l.w + 8 && y > l.sy - 8 && y < l.sy + l.h + 10;
    const d = inRect ? 0 : Math.hypot(x - l.ax, y - l.ay);
    if (d < bd && d < 24) { bd = d; best = l.i; }
  }
  select(best === selected ? (best >= 0 ? best : -1) : best);
}

// ── the loop ───────────────────────────────────────────────────────────────
let clock = 0, lastNow = 0, lastDraw = 0, lastBirth = 0, allIn = false, raf = 0, firstLand = false;
const SPREAD = 1.15, CAM_KEYS = ['tx', 'tz', 'ty', 'dist', 'az', 'pitch'], lastLaid = new Float64Array(8);
function update(dt) {
  let active = interacting;
  // wheel zoom eases towards its goal, keeping the ground under the cursor
  const lz = Math.log(distGoal / cam.dist);
  if (!interacting && Math.abs(lz) > 0.0015) {
    const on = onLand(groundAt(zoomAnchor[0], zoomAnchor[1], grab));
    cam.dist *= Math.exp(lz * (1 - Math.exp(-dt * 13))); clampCam();
    groundAt(zoomAnchor[0], zoomAnchor[1], _g);
    if (on) { cam.tx += grab[0] - _g[0]; cam.tz += grab[1] - _g[1]; }
    active = true; dirty = true;
  }
  if (!interacting && (Math.abs(inertia.vx) > 30 || Math.abs(inertia.vz) > 30)) {
    cam.tx += inertia.vx * dt; cam.tz += inertia.vz * dt;
    const k = Math.exp(-dt * 4.2); inertia.vx *= k; inertia.vz *= k;
    active = true; dirty = true;
  }
  clampCam();
  const hy = heightAt(cam.tx, cam.tz), dty = hy - cam.ty;
  if (Math.abs(dty) > 2) { cam.ty += dty * (1 - Math.exp(-dt * 5)); dirty = true; active = true; }
  // the dots follow the camera with a little spring: a lagging copy of it
  let rest = true;
  for (let q = 0; q < 6; q++) {
    const k = CAM_KEYS[q];
    const d = cam[k] - lagCam[k];
    lagVel[k] += (d * 105 - lagVel[k] * 12.5) * dt;
    lagCam[k] += lagVel[k] * dt;
    const scale = k === 'az' || k === 'pitch' ? 1 : cam.dist;
    if (Math.abs(d) > scale * 2e-4 || Math.abs(lagVel[k]) > scale * 1e-3) rest = false;
  }
  if (rest) for (let q = 0; q < 6; q++) { lagCam[CAM_KEYS[q]] = cam[CAM_KEYS[q]]; lagVel[CAM_KEYS[q]] = 0; }
  else active = true;
  if (clock < lastBirth + SPREAD + 1.2 || clock - pulse.t0 < 2.6) active = true;
  return active;
}
function useDots() {
  const u = progDots.u;
  gl.useProgram(progDots.p);
  gl.uniformMatrix4fv(u.uVP, false, mVP); gl.uniformMatrix4fv(u.uVPlag, false, mVPlag);
  gl.uniformMatrix4fv(u.uSky, false, mSky); gl.uniformMatrix4fv(u.uSkylag, false, mSkylag);
  gl.uniform4f(u.uProj, view.focal, view.dpr, B.A, B.Bz);
  gl.uniform4f(u.uGeo, GEO.E, GEO.YMAX, cfg.D0, cam.dist);
  gl.uniform4f(u.uSkyD, cfg.skyD * RAD, MAX_POINT, view.Wd + 2 * PAD, view.Hd + 2 * PAD);
  const ph = (clock - pulse.t0) / 2.4;
  gl.uniform3f(u.uPulse, ph >= 0 && ph < 1 ? pulse.id : 0, ph, calm ? 0 : 1);
  gl.uniform1i(u.uPal, 0); gl.uniform1i(u.uNoise, 1); gl.uniform1i(u.uDab, 2);
}
function drawKind(kind) {
  for (let i = 0; i < batches.length; i++) {
    const b = batches[i]; if (b.kind !== kind) continue;
    gl.uniform4f(progDots.u.uTime, clock, b.birth, SPREAD, clock * 0.0016);
    gl.bindVertexArray(b.vao);
    if (QUADS) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.count); else gl.drawArrays(gl.POINTS, 0, b.count);
  }
}
function draw() {
  buildVP(lagCam, mVPlag, false); buildVP(cam, mSky, true); buildVP(lagCam, mSkylag, true);
  buildVP(cam, mVP, false); // last: leaves the depth terms of the real camera in B
  gl.viewport(-PAD, -PAD, view.Wd + 2 * PAD, view.Hd + 2 * PAD);
  gl.clearColor(0.79, 0.875, 0.975, 1); gl.clearDepth(1);
  gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  if (MSAA) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
  gl.depthFunc(gl.LEQUAL);
  // 1. the sky, behind everything
  useDots();
  gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
  drawKind('sky');
  // 2. the ground tone (also the depth the dots are tested against)
  gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
  if (mesh) {
    gl.useProgram(progMesh.p); gl.uniformMatrix4fv(progMesh.u.uVP, false, mVP);
    gl.uniform2f(progMesh.u.uFade, clock, firstLandAt);
    gl.bindVertexArray(mesh.vao); gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);
  }
  // 3. the land, finest dots first
  useDots();
  drawKind('land');
  gl.bindVertexArray(null);
  // names move only when the camera does
  const L = lastLaid;
  if (L[0] !== cam.tx || L[1] !== cam.tz || L[2] !== cam.ty || L[3] !== cam.dist || L[4] !== cam.az || L[5] !== cam.pitch || L[6] !== view.W || L[7] !== view.H || relabel) {
    L[0] = cam.tx; L[1] = cam.tz; L[2] = cam.ty; L[3] = cam.dist; L[4] = cam.az; L[5] = cam.pitch; L[6] = view.W; L[7] = view.H; relabel = false;
    layoutLabels();
  }
}
let firstLandAt = 1e9;
function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000)); lastNow = now;
  clock += dt;
  const active = update(dt);
  // ambient life (wind, cloud shadows) runs at about 30 fps; interaction at full rate
  if (!active && !dirty && (calm || now - lastDraw < 31)) return;
  lastDraw = now; dirty = false;
  draw();
  if (allIn && document.documentElement.dataset.ready !== 'true' && clock > lastBirth + SPREAD + 1.0) document.documentElement.dataset.ready = 'true';
}
document.addEventListener('visibilitychange', () => {
  cancelAnimationFrame(raf);
  if (!document.hidden) { lastNow = performance.now(); raf = requestAnimationFrame(frame); }
});
addEventListener('resize', resize);
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); cancelAnimationFrame(raf); });
canvas.addEventListener('webglcontextrestored', () => location.reload());

// ── load, hand to the painter, start ───────────────────────────────────────
async function pixels(url) {
  const blob = await (await fetch(url)).blob();
  let bmp;
  try { bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); }
  catch { bmp = await createImageBitmap(blob); }
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0); bmp.close?.();
  return ctx.getImageData(0, 0, c.width, c.height).data;
}
resize();
lastNow = performance.now();
raf = requestAnimationFrame(frame);
const stats = { dots: 0, sky: 0, land: 0 };
window.__puntets = {
  cam, cfg, stats, view, MSAA, QUADS, MAX_POINT,
  /** time n frames drawn back to back (for testing): ms per frame */
  bench(n = 40) { const t = performance.now(); for (let i = 0; i < n; i++) { clock += 0.016; draw(); } gl.finish(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); return +((performance.now() - t) / n).toFixed(2); },
  /** fly somewhere (for testing): lon, lat, distance in m, azimuth and pitch in degrees */
  go(lon, lat, dist, az, pitch) {
    const s = Math.sin(lat * RAD), n = 2 ** GEO.Z * 256;
    cam.tx = (((lon + 180) / 360) * n - GEO.X0 * 256 - ground.cx) * GEO.M;
    cam.tz = ((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - GEO.Y0 * 256 - ground.cz) * GEO.M;
    if (dist) cam.dist = distGoal = dist; if (az != null) cam.az = az * RAD; if (pitch) cam.pitch = pitch * RAD;
    cam.ty = heightAt(cam.tx, cam.tz); clampCam(); dirty = true; return 1;
  },
};
(async () => {
  const [alt, cover, tone, { llocs, rius }] = await Promise.all([pixels('./alt.webp'), pixels('./cover.png'), pixels('./to.webp'), fetch('./llocs.json').then((r) => r.json())]);
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (ev) => {
    const m = ev.data;
    if (m.type === 'ground') {
      ground = m;
      addMesh(m.pos, m.col, m.idx);
      Object.assign(cam, homeView()); Object.assign(lagCam, cam); distGoal = cam.dist;
      LIM.maxDist = cam.dist * 1.35;
      window.__puntets.home = { ...cam };
      makeLabels(llocs, m.places);
      dirty = true;
    } else if (m.type === 'dots') {
      addBatch(m.buf, m.count, m.kind, m.level);
      stats.dots += m.count; stats[m.kind] += m.count; (stats.levels ||= []).push(m.kind[0] + m.level + ':' + m.count);
      if (m.kind === 'land' && !firstLand) { firstLand = true; firstLandAt = clock; avis.classList.add('fora'); }
      dirty = true;
    } else if (m.type === 'progress') { (stats.steps ||= []).push(m.what + ':' + m.ms);
    } else if (m.type === 'done') {
      allIn = true; stats.ms = m.ms; stats.detail = m.stats;
      worker.terminate();
    }
  };
  worker.onerror = (e) => { avis.textContent = 'No s’ha pogut pintar el quadre.'; console.error(e.message || e); document.documentElement.dataset.ready = 'true'; };
  const viewAz = +params.get('az') || (innerHeight > innerWidth ? 62 : 36);
  worker.postMessage({ alt, cover, tone, llocs, rius, cfg: { ...cfg, viewAz } }, [alt.buffer, cover.buffer, tone.buffer]);
})().catch((e) => { avis.textContent = 'No s’ha pogut carregar el quadre.'; console.error(e); document.documentElement.dataset.ready = 'true'; });
