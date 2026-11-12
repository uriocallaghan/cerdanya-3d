// «Planeta» — the Cerdanya wrapped onto a tiny round world. Raw WebGL2, no libraries.
// The territory is laid over the top of a sphere with an azimuthal-equidistant projection centred on
// Puigcerdà (so the plain sits at the pole and the ring of mountains curves away towards the equator);
// heights push the ground out radially. Everything is lit in planet-local space, so spinning the planet
// moves it through the sunlight.
import * as SH from './shaders.js';
import * as MESH from './meshes.js';

const RKM = 17.5;                    // planet radius in km of real ground (28 km of valley ≈ 93° of arc)
const { H0, KH } = SH;
const DEG = Math.PI / 180, TAU = Math.PI * 2;
const SUN_W = norm3([-0.72, 0.42, 0.55]);   // the sun stays put: from the left, a little above and in front
const DMIN = 0.4;                    // closest the camera gets to its focus point
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const phone = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;

// ── tiny vector / quaternion kit (no allocations in the frame loop where it matters) ─────────────
function norm3(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function qmul(a, b, o = [0, 0, 0, 1]) {
  const x = a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], y = a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0];
  const z = a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], w = a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2];
  o[0] = x; o[1] = y; o[2] = z; o[3] = w; return o;
}
function qnorm(q) { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; q[0] /= l; q[1] /= l; q[2] /= l; q[3] /= l; return q; }
function qaxis(x, y, z, ang, o = [0, 0, 0, 1]) { const s = Math.sin(ang / 2); o[0] = x * s; o[1] = y * s; o[2] = z * s; o[3] = Math.cos(ang / 2); return o; }
function qrot(q, v, o = [0, 0, 0], inv = false) {   // rotate v by q (or by its inverse)
  const s = inv ? -1 : 1, qx = q[0] * s, qy = q[1] * s, qz = q[2] * s, qw = q[3];
  const cx = qy * v[2] - qz * v[1] + qw * v[0], cy = qz * v[0] - qx * v[2] + qw * v[1], cz = qx * v[1] - qy * v[0] + qw * v[2];
  const x = v[0] + 2 * (qy * cz - qz * cy), y = v[1] + 2 * (qz * cx - qx * cz), z = v[2] + 2 * (qx * cy - qy * cx);
  o[0] = x; o[1] = y; o[2] = z; return o;
}
function qslerp(a, b, t, o = [0, 0, 0, 1]) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]; const s = d < 0 ? -1 : 1; d = Math.abs(d);
  let ka = 1 - t, kb = t;
  if (d < 0.9995) { const th = Math.acos(d), si = Math.sin(th); ka = Math.sin((1 - t) * th) / si; kb = Math.sin(t * th) / si; }
  for (let i = 0; i < 4; i++) o[i] = a[i] * ka + b[i] * kb * s;
  return qnorm(o);
}
function qbasis(X, Y, Z, o = [0, 0, 0, 1]) {         // quaternion of the rotation whose columns are X, Y, Z
  const m00 = X[0], m11 = Y[1], m22 = Z[2], tr = m00 + m11 + m22;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; o[3] = s / 4; o[0] = (Y[2] - Z[1]) / s; o[1] = (Z[0] - X[2]) / s; o[2] = (X[1] - Y[0]) / s; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; o[3] = (Y[2] - Z[1]) / s; o[0] = s / 4; o[1] = (Y[0] + X[1]) / s; o[2] = (Z[0] + X[2]) / s; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; o[3] = (Z[0] - X[2]) / s; o[0] = (Y[0] + X[1]) / s; o[1] = s / 4; o[2] = (Z[1] + Y[2]) / s; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; o[3] = (X[1] - Y[0]) / s; o[0] = (Z[0] + X[2]) / s; o[1] = (Z[1] + Y[2]) / s; o[2] = s / 4; }
  return qnorm(o);
}
function qshortest(from, to) {                        // smallest rotation taking unit vector `from` onto `to`
  const d = dot3(from, to); if (d > 0.999999) return [0, 0, 0, 1];
  if (d < -0.999999) { const a = norm3(cross3(Math.abs(from[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], from)); return [a[0], a[1], a[2], 0]; }
  const c = cross3(from, to); return qnorm([c[0], c[1], c[2], 1 + d]);
}
const M = { // column-major 4×4
  persp(o, tanY, asp, n, f, oy) { o.fill(0); o[0] = 1 / (tanY * asp); o[5] = 1 / tanY; o[9] = -oy; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = (2 * f * n) / (n - f); return o; },
  look(o, e, r, u, f) { // camera at e with right r, up u, forward f
    o[0] = r[0]; o[4] = r[1]; o[8] = r[2]; o[12] = -dot3(r, e);
    o[1] = u[0]; o[5] = u[1]; o[9] = u[2]; o[13] = -dot3(u, e);
    o[2] = -f[0]; o[6] = -f[1]; o[10] = -f[2]; o[14] = dot3(f, e);
    o[3] = 0; o[7] = 0; o[11] = 0; o[15] = 1; return o; },
  quat(o, q) { const [x, y, z, w] = q; o.fill(0);
    o[0] = 1 - 2 * (y * y + z * z); o[1] = 2 * (x * y + z * w); o[2] = 2 * (x * z - y * w);
    o[4] = 2 * (x * y - z * w); o[5] = 1 - 2 * (x * x + z * z); o[6] = 2 * (y * z + x * w);
    o[8] = 2 * (x * z + y * w); o[9] = 2 * (y * z - x * w); o[10] = 1 - 2 * (x * x + y * y); o[15] = 1; return o; },
  mul(o, a, b) { for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; },
};

// ── GL boot ──────────────────────────────────────────────────────────────────────────────────────
const canvas = document.getElementById('c');
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance' });
if (!gl) { document.getElementById('msg').textContent = 'Aquest navegador no té WebGL2.'; throw new Error('no webgl2'); }

function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n'));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, name); }
  return { p, u };
}
function texture(filter, wrap, mip) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  return t;
}
const loadImage = (src) => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => no(new Error('no es pot carregar ' + src)); im.src = src; });

// ── world state ──────────────────────────────────────────────────────────────────────────────────
let W, N, S, HQ0, HQ1, Hm, Sk;                 // world.json, raster size, half-span km, height range, heights (m)
const radius = (h) => 1 + (h - H0) * KH;
function sampleH(x, y) {                    // metres at plane km
  const fx = ((x + S) / (2 * S)) * N - 0.5, fy = ((S - y) / (2 * S)) * N - 0.5;
  if (!(fx >= 0 && fy >= 0 && fx <= N - 1.001 && fy <= N - 1.001)) return 560;
  const x0 = fx | 0, y0 = fy | 0, u = fx - x0, v = fy - y0, o = y0 * N + x0;
  return (Hm[o] * (1 - u) + Hm[o + 1] * u) * (1 - v) + (Hm[o + N] * (1 - u) + Hm[o + N + 1] * u) * v;
}
function radiusAtLocal(v) {                 // ground radius under a planet-local unit direction
  const th = Math.acos(clamp(v[1], -1, 1)), s = Math.hypot(v[0], v[2]), d = th * RKM;
  return s < 1e-6 ? radius(sampleH(0, 0)) : radius(sampleH((v[0] / s) * d, (-v[2] / s) * d));
}
function planeToDir(x, y, o = [0, 0, 0]) {
  const d = Math.hypot(x, y), th = d / RKM, s = Math.sin(th), ex = d > 1e-6 ? x / d : 1, ey = d > 1e-6 ? y / d : 0;
  o[0] = s * ex; o[1] = Math.cos(th); o[2] = -s * ey; return o;
}

const view = {
  q: qmul(qaxis(1, 0, 0, 61 * DEG), qaxis(0, 1, 0, -0.35)),   // pole tipped towards you, north roughly up
  z: 0, zTarget: 0,
  vel: [0, 0, 0],                         // angular velocity (world axes), rad/s — the toy keeps turning
  idle: !matchMedia('(prefers-reduced-motion: reduce)').matches,   // slow self-rotation until the first touch
  anim: null,                             // {q0, q1, t0, dur}
  focusR: 1, lift: 0,
  cam: { p: [0, 0, 5], r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, -1], tanX: 1, tanY: 1, oy: 0, d: 4, pitch: 0, near: 0.1, far: 10 },
  mvp: new Float32Array(16), sunL: [0, 0, 1], camL: [0, 0, 5],
  w: 1, h: 1, dpr: 1, D0: 6, propScale: 1,
};
let dirty = true, lastDraw = 0, tAnim = 0, lastT = 0, ready = false, selected = -1;
const mProj = new Float32Array(16), mView = new Float32Array(16), mModel = new Float32Array(16), mPV = new Float32Array(16);

// ── load ─────────────────────────────────────────────────────────────────────────────────────────
const msg = document.getElementById('msg');
let P = {}, tex = {}, terrain, props = [], sky = {}, skyFbo = null, skyTex = null, skyW = 0, skyH = 0;
const clUniform = new Float32Array(SH.NC * 4);

async function boot() {
  const [world, inst, imH, imA, imB] = await Promise.all([
    fetch('world.json').then((r) => r.json()), fetch('inst.bin').then((r) => r.arrayBuffer()),
    loadImage('height.webp'), loadImage('coverA.webp'), loadImage('coverB.webp'),
  ]);
  W = world; N = W.n; S = W.s; [HQ0, HQ1] = W.hq;
  // heights: 16-bit in R,G (canvas 2D read-back of an opaque image is exact)
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(imH, 0, 0);
  const px = g.getImageData(0, 0, N, N).data; Hm = new Float32Array(N * N); Sk = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) { Hm[i] = HQ0 + ((px[i * 4] * 256 + px[i * 4 + 1]) / 65535) * (HQ1 - HQ0); Sk[i] = px[i * 4 + 2]; }
  cv.width = cv.height = 1;

  P.normal = program(SH.BAKE_VS, SH.NORMAL_FS); P.sky = program(SH.BAKE_VS, SH.SKY_FS); P.back = program(SH.BAKE_VS, SH.BACK_FS);
  P.terrain = program(SH.TERRAIN_VS, SH.TERRAIN_FS); P.prop = program(SH.PROP_VS, SH.PROP_FS); P.blob = program(SH.BLOB_VS, SH.BLOB_FS);

  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  for (const [k, im] of [['covA', imA], ['covB', imB]]) {
    tex[k] = texture(gl.LINEAR, gl.CLAMP_TO_EDGE, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D);
  }
  tex.noise = texture(gl.LINEAR, gl.REPEAT, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, MESH.noiseTexture(256)); gl.generateMipmap(gl.TEXTURE_2D);
  bakeNormals();
  buildTerrain(phone ? 3 : 2);
  buildProps(new Uint16Array(inst));
  buildSky();
  buildLabels();
  resize();
  bindInput();
  schedule();
}

function setCommon(pr) {
  gl.uniform1f(pr.u.uS, S); gl.uniform1f(pr.u.uInvR, 1 / RKM); gl.uniform3f(pr.u.uHQ, HQ0, HQ1 - HQ0, 0);
  if (pr.u.uSunL) gl.uniform3fv(pr.u.uSunL, view.sunL);
  if (pr.u.uCl) gl.uniform4fv(pr.u.uCl, clUniform);
}

function bakeNormals() {
  const ht = texture(gl.NEAREST, gl.CLAMP_TO_EDGE, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, N, N, 0, gl.RED, gl.FLOAT, Hm);
  tex.norm = texture(gl.LINEAR, gl.CLAMP_TO_EDGE, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex.norm, 0);
  gl.viewport(0, 0, N, N); gl.disable(gl.DEPTH_TEST);
  gl.useProgram(P.normal.p); setCommon(P.normal); gl.uniform1f(P.normal.u.uN, N);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, ht); gl.uniform1i(P.normal.u.uHt, 0);
  gl.bindVertexArray(null); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb); gl.deleteTexture(ht);
  gl.bindTexture(gl.TEXTURE_2D, tex.norm); gl.generateMipmap(gl.TEXTURE_2D);
}

// the land: a regular grid on the projection plane, kept only where the ground rises out of the cloud sea
function buildTerrain(step) {
  const m = Math.floor((N - 1) / step) + 1, id = new Int32Array(m * m).fill(-1), verts = [], idx = [];
  const hAt = (i, j) => Hm[Math.min(N - 1, j * step) * N + Math.min(N - 1, i * step)];
  const vert = (i, j) => { const k = j * m + i; if (id[k] >= 0) return id[k];
    const x = Math.min(N - 1, i * step), y = Math.min(N - 1, j * step);
    verts.push(Math.round(((x + 0.5) / N) * 65535), Math.round(((y + 0.5) / N) * 65535), Math.round(clamp((hAt(i, j) - HQ0) / (HQ1 - HQ0)) * 65535), Sk[y * N + x] * 257);
    return (id[k] = verts.length / 4 - 1); };
  for (let j = 0; j < m - 1; j++) for (let i = 0; i < m - 1; i++) {
    if (Math.max(hAt(i, j), hAt(i + 1, j), hAt(i, j + 1), hAt(i + 1, j + 1)) < 600) continue;
    const a = vert(i, j), b = vert(i, j + 1), c = vert(i + 1, j), d = vert(i + 1, j + 1);
    idx.push(a, b, c, c, b, d);
  }
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Uint16Array(verts), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.UNSIGNED_SHORT, true, 8, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.UNSIGNED_SHORT, true, 8, 4);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(idx), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  terrain = { vao, count: idx.length };
  stats.tris = idx.length / 3;
}

function meshVao(mesh, instStride, instAttribs, instData, usage) {
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, mesh.v, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 40, 24);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.i, gl.STATIC_DRAW);
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ib); gl.bufferData(gl.ARRAY_BUFFER, instData, usage);
  for (const [loc, size, type, normd, off] of instAttribs) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, normd, instStride, off); gl.vertexAttribDivisor(loc, 1); }
  gl.bindVertexArray(null);
  return { vao, ib, count: mesh.i.length };
}

function buildProps(inst) {
  const U16 = [[3, 4, gl.UNSIGNED_SHORT, true, 0]];
  const add = (mesh, data, count, kind) => { if (count > 0) props.push({ ...meshVao(mesh, 8, U16, data, gl.STATIC_DRAW), n: count, kind }); stats.tris += (mesh.i.length / 3) * count; };
  const sec = (name, keep = 1) => { const s = W.sections[name]; const n = Math.floor(s.count * keep); return [inst.subarray(s.offset * 4, (s.offset + n) * 4), n]; };
  add(MESH.fir(), ...sec('fir', phone ? 0.62 : 1), [1, 0.035, 0.22, 1]);
  add(MESH.roundTree(), ...sec('round'), [1, 0.03, 0.2, 0.8]);
  add(MESH.haystack(), ...sec('hay'), [1, 0, 0.08, 0.3]);
  add(MESH.sheep(), ...sec('sheep'), [1, 0, 0.03, 0.2]);
  add(MESH.cow(), ...sec('cow'), [1, 0, 0.1, 0.2]);
  add(MESH.house(), ...sec('house'), [1, 0, 0.06, 0.15]);
  add(MESH.church(), ...sec('church'), [1, 0, 0, 0.1]);
}

// ── things in the air ────────────────────────────────────────────────────────────────────────────
const clouds = [];
function buildSky() {
  const F32 = [[3, 4, gl.FLOAT, false, 0], [4, 4, gl.FLOAT, false, 16]];
  const rnd = MESH.rng(31);
  for (let i = 0; i < SH.NC - 1; i++) {
    const high = i % 3 === 0;
    const tilt = (high ? 0.32 : 0.2) * rnd(), ta = rnd() * TAU;
    const n = norm3([Math.sin(tilt) * Math.cos(ta), Math.cos(tilt), Math.sin(tilt) * Math.sin(ta)]);
    const u = norm3(cross3(n, [0.3, 0.1, 1])), w = cross3(n, u);
    const polar = (high ? 46 + rnd() * 16 : 68 + rnd() * 26) * DEG;
    const c = { n, u, w, lat: Math.PI / 2 - polar, ph: (i / (SH.NC - 1)) * TAU + rnd() * 0.5, w0: (high ? 0.03 : 0.045) * (0.7 + rnd() * 0.6), alt: high ? 1.62 + rnd() * 0.06 : 1.42 + rnd() * 0.05,
      s: (high ? 0.085 : 0.1) + rnd() * 0.045, puffs: [[0, 0, 0, 1]] };
    // a heap of puffs that reads as a cumulus from any side: a ring round the middle, a couple on top
    const k = 5 + Math.floor(rnd() * 2), a0 = rnd() * TAU;
    for (let j = 0; j < k; j++) { const a = a0 + (j / k) * TAU + (rnd() - 0.5) * 0.5, r = 0.5 + rnd() * 0.26, d = 0.78 + rnd() * 0.3;
      c.puffs.push([Math.cos(a) * d * 1.45, 0.45 * (r - 1) + rnd() * 0.08, Math.sin(a) * d * 0.95, r]); }
    c.puffs.push([(rnd() - 0.5) * 0.9, 0.5 + rnd() * 0.15, (rnd() - 0.5) * 0.4, 0.62 + rnd() * 0.14]);
    c.puffs.push([(rnd() - 0.5) * 1.6, 0.3 + rnd() * 0.15, (rnd() - 0.5) * 0.6, 0.5 + rnd() * 0.12]);
    clouds.push(c);
  }
  const nPuffs = clouds.reduce((s, c) => s + c.puffs.length, 0);
  sky.puffData = new Float32Array(nPuffs * 8);
  sky.puffs = { ...meshVao(MESH.puff(phone ? 2 : 3), 32, F32, sky.puffData, gl.DYNAMIC_DRAW), n: nPuffs };
  sky.seaInst = new Float32Array(8); sky.moonInst = new Float32Array(8); sky.balloonInst = new Float32Array(8);
  const single = (mesh) => meshVao(mesh, 32, F32, new Float32Array(8), gl.DYNAMIC_DRAW);
  sky.sea = single(MESH.cloudSea(phone ? 4 : 5)); sky.moon = single(MESH.moon()); sky.balloon = single(MESH.balloon());
  sky.birdData = new Float32Array(7 * 8); sky.birds = { ...meshVao(MESH.bird(), 32, F32, sky.birdData, gl.DYNAMIC_DRAW), n: 7 };
}
const _X = [0, 0, 0], _Y = [0, 0, 0], _Z = [0, 0, 0], _q = [0, 0, 0, 1], _v = [0, 0, 0];
function orbit(c, t, o) {    // unit direction of something circling the planet
  const a = c.ph + t * c.w0, cl = Math.cos(c.lat), sl = Math.sin(c.lat), ca = Math.cos(a), sa = Math.sin(a);
  for (let k = 0; k < 3; k++) { o[k] = cl * (ca * c.u[k] + sa * c.w[k]) + sl * c.n[k]; _X[k] = -sa * c.u[k] + ca * c.w[k]; }
  return o;
}
function setInst(arr, i, x, y, z, s, q) { const o = i * 8; arr[o] = x; arr[o + 1] = y; arr[o + 2] = z; arr[o + 3] = s; arr[o + 4] = q[0]; arr[o + 5] = q[1]; arr[o + 6] = q[2]; arr[o + 7] = q[3]; }
function frameFrom(up) {     // _X (tangent) and up → orthonormal basis in _X,_Y,_Z and quaternion in _q
  _Y[0] = up[0]; _Y[1] = up[1]; _Y[2] = up[2];
  _Z[0] = _X[1] * _Y[2] - _X[2] * _Y[1]; _Z[1] = _X[2] * _Y[0] - _X[0] * _Y[2]; _Z[2] = _X[0] * _Y[1] - _X[1] * _Y[0];
  return qbasis(_X, _Y, _Z, _q);
}
const balloonOrbit = { n: norm3([0.1, 1, 0.05]), u: [1, 0, 0], w: [0, 0, 1], lat: Math.PI / 2 - 25 * DEG, ph: 2.2, w0: 0.07 };
balloonOrbit.u = norm3(cross3(balloonOrbit.n, [0, 0, 1])); balloonOrbit.w = cross3(balloonOrbit.n, balloonOrbit.u);
const birdOrbit = { n: norm3([-0.12, 1, 0.1]), u: [1, 0, 0], w: [0, 0, 1], lat: Math.PI / 2 - 15 * DEG, ph: 0.5, w0: -0.16 };
birdOrbit.u = norm3(cross3(birdOrbit.n, [0, 0, 1])); birdOrbit.w = cross3(birdOrbit.n, birdOrbit.u);
const moonN = norm3([0.86, 0.34, 0.38]), moonU = norm3(cross3(moonN, [0, 0, 1])), moonW = cross3(moonN, moonU);
const dirTmp = [0, 0, 0], seaQ = [0, 0, 0, 1], _q2 = [0, 0, 0, 1], POLE = [0, 1, 0];

function updateSky(t) {
  let pi = 0;
  for (let i = 0; i < clouds.length; i++) {
    const c = clouds[i]; orbit(c, t, dirTmp); frameFrom(dirTmp);
    const cx = dirTmp[0] * c.alt, cy = dirTmp[1] * c.alt, cz = dirTmp[2] * c.alt;
    clUniform[i * 4] = cx; clUniform[i * 4 + 1] = cy; clUniform[i * 4 + 2] = cz; clUniform[i * 4 + 3] = c.s * 1.75;
    for (const p of c.puffs) setInst(sky.puffData, pi++, cx + (_X[0] * p[0] + _Y[0] * p[1] + _Z[0] * p[2]) * c.s, cy + (_X[1] * p[0] + _Y[1] * p[1] + _Z[1] * p[2]) * c.s, cz + (_X[2] * p[0] + _Y[2] * p[1] + _Z[2] * p[2]) * c.s, p[3] * c.s, _q);
  }
  // the balloon casts the last little shadow
  orbit(balloonOrbit, t, dirTmp); frameFrom(dirTmp);
  const bs = 0.019 * (1 + 0.5 * (view.propScale - 1)), br = 1.2 + 0.012 * Math.sin(t * 0.5);
  setInst(sky.balloonInst, 0, dirTmp[0] * br, dirTmp[1] * br, dirTmp[2] * br, bs, _q);
  const ci = (SH.NC - 1) * 4; clUniform[ci] = dirTmp[0] * (br + bs * 1.6); clUniform[ci + 1] = dirTmp[1] * (br + bs * 1.6); clUniform[ci + 2] = dirTmp[2] * (br + bs * 1.6); clUniform[ci + 3] = bs * 1.05;
  // birds: a loose flock wheeling over the plain
  for (let i = 0; i < 7; i++) {
    birdOrbit.ph = 0.5 + i * 0.045 + Math.sin(i * 2.4) * 0.03; birdOrbit.lat = Math.PI / 2 - (15 + Math.sin(i * 1.7) * 2.2 + Math.sin(t * 0.3 + i) * 0.8) * DEG;
    orbit(birdOrbit, t, dirTmp);
    // local Z is the heading: flying backwards along the orbit when w0 < 0
    _Z[0] = -_X[0]; _Z[1] = -_X[1]; _Z[2] = -_X[2];
    _Y[0] = dirTmp[0]; _Y[1] = dirTmp[1]; _Y[2] = dirTmp[2];
    _X[0] = _Y[1] * _Z[2] - _Y[2] * _Z[1]; _X[1] = _Y[2] * _Z[0] - _Y[0] * _Z[2]; _X[2] = _Y[0] * _Z[1] - _Y[1] * _Z[0];
    qbasis(_X, _Y, _Z, _q);
    const r = 1.115 + Math.sin(i * 3.1) * 0.012;
    setInst(sky.birdData, i, dirTmp[0] * r, dirTmp[1] * r, dirTmp[2] * r, 0.0065 * (1 + 0.6 * (view.propScale - 1)), _q);
  }
  // the moon goes round in world space, whatever you do to the planet
  const ma = 0.75 + t * 0.045; for (let k = 0; k < 3; k++) _v[k] = 2.05 * (Math.cos(ma) * moonU[k] + Math.sin(ma) * moonW[k]);
  qrot(view.q, _v, _v, true);
  _q[0] = -view.q[0]; _q[1] = -view.q[1]; _q[2] = -view.q[2]; _q[3] = view.q[3];
  setInst(sky.moonInst, 0, _v[0], _v[1], _v[2], 0.115, qmul(_q, qaxis(0.287, 0.958, 0.096, t * 0.05, _q2), _q2));
  qaxis(0, 1, 0, t * 0.012, seaQ); setInst(sky.seaInst, 0, 0, 0, 0, 1, seaQ);
}

// ── labels ───────────────────────────────────────────────────────────────────────────────────────
const labelBox = document.getElementById('labels');
let labels = [];
function buildLabels() {
  const fmt = new Intl.NumberFormat('ca-ES', { useGrouping: 'always' });
  labels = W.places.map((p, i) => {
    const el = document.createElement('div'); el.className = `lb p${p.p}`;
    el.innerHTML = `<b></b><i></i>`; el.firstChild.textContent = p.n; el.lastChild.textContent = `${p.e ? '≈ ' : ''}${fmt.format(p.a)} m`;
    labelBox.appendChild(el);
    return { i, p, el, dir: planeToDir(p.x, p.y), r: radius(sampleH(p.x, p.y)), w: 0, h: 0, x: 0, y: 0, on: false, sx: 0, sy: 0, front: false, seen: false };
  });
  for (const l of labels) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; }
}
const placedRects = [], _lv = [0, 0, 0];
function updateLabels() {
  const m = view.mvp, cl = view.camL, w = view.w, h = view.h, z = view.z;
  const minFacing = mix(0.2, 0.03, sstep(0.2, 0.8, z));     // near the limb names pile up; skimming low, the horizon is the limit
  const minP = z > 0.62 ? 1 : 2, lift = (0.3 * view.propScale + 0.06) / RKM;
  placedRects.length = 0; placedRects.push(0, 0, 230, 62);     // keep clear of the header
  // two passes so that names already on screen keep their place (no flicker while the planet turns)
  for (let pass = 0; pass < 2; pass++) for (const l of labels) {
    if (pass === 0) {
      const r = l.r + lift, x = l.dir[0] * r, y = l.dir[1] * r, zz = l.dir[2] * r;
      const cw = m[3] * x + m[7] * y + m[11] * zz + m[15];
      const vx = cl[0] - x, vy = cl[1] - y, vz = cl[2] - zz, vl = Math.hypot(vx, vy, vz);
      const facing = (l.dir[0] * vx + l.dir[1] * vy + l.dir[2] * vz) / vl;
      l.sx = ((m[0] * x + m[4] * y + m[8] * zz + m[12]) / cw * 0.5 + 0.5) * w; l.sy = (0.5 - (m[1] * x + m[5] * y + m[9] * zz + m[13]) / cw * 0.5) * h;
      l.seen = cw > 0 && facing > minFacing && l.sx > l.w / 2 + 4 && l.sx < w - l.w / 2 - 4 && l.sy > l.h + 6 && l.sy < h - 4;
      l.front = l.seen && (l.p.p >= minP || l.i === selected);
      if (l.front && z > 0.3) {     // close up, a hill in the way hides the name
        for (let k = 1; k <= 5 && l.front; k++) { const s = k * 0.16; _lv[0] = x + vx * s; _lv[1] = y + vy * s; _lv[2] = zz + vz * s;
          const ql = Math.hypot(_lv[0], _lv[1], _lv[2]); if (ql > 1.32) break; _lv[0] /= ql; _lv[1] /= ql; _lv[2] /= ql; if (ql < radiusAtLocal(_lv) - 0.004) l.front = false; }
      }
    }
    const first = l.on || l.i === selected;
    if ((pass === 0) !== first) continue;
    let ok = l.front;
    if (ok) {
      const x0 = l.sx - l.w / 2 - 3, x1 = l.sx + l.w / 2 + 3, y1 = l.sy, y0 = l.sy - l.h - 2;
      if (l.i !== selected) for (let k = 0; k < placedRects.length; k += 4) if (x0 < placedRects[k + 2] && x1 > placedRects[k] && y0 < placedRects[k + 3] && y1 > placedRects[k + 1]) { ok = false; break; }
      if (ok) placedRects.push(x0, y0, x1, y1);
    }
    if (ok !== l.on) { l.on = ok; l.el.classList.toggle('on', ok); }
    if (ok) { const x = Math.round(l.sx * 2) / 2, y = Math.round(l.sy * 2) / 2; if (x !== l.x || y !== l.y) { l.x = x; l.y = y; l.el.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-100%)`; } }
  }
}
function select(i) {
  if (selected >= 0) labels[selected].el.classList.remove('sel');
  selected = i; if (i >= 0) labels[i].el.classList.add('sel');
  dirty = true;
}
function faceTo(i) {         // turn the planet so a village faces you
  const l = labels[i], now = qrot(view.q, l.dir);
  const target = view.z > 0.3 ? [0, 0, 1] : norm3([0, 0.12, 1]);
  view.anim = { q0: view.q.slice(), q1: qnorm(qmul(qshortest(now, target), view.q)), t0: performance.now(), dur: 900 };
  view.vel[0] = view.vel[1] = view.vel[2] = 0; view.idle = false; dirty = true;
}

// ── camera ───────────────────────────────────────────────────────────────────────────────────────
function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  view.w = w; view.h = h; view.dpr = Math.min(devicePixelRatio || 1, quality.dpr);
  const cw = Math.max(1, Math.round(w * view.dpr)), ch = Math.max(1, Math.round(h * view.dpr));
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  const asp = w / h, fov = (asp < 1 ? 46 : 36) * DEG;
  view.cam.tanY = Math.tan(fov / 2); view.cam.tanX = view.cam.tanY * asp;
  view.D0 = (asp < 1 ? 1.24 : 1.42) / Math.sin(Math.atan(Math.min(view.cam.tanX, view.cam.tanY)) * 0.94);
  dirty = true;
}
const _f = [0, 0, 1], _c = [0, 0, 0];
function updateCamera(first) {
  const cam = view.cam, z = view.z, sp = sstep(0.2, 1, z);
  const pitch = 70 * DEG * sstep(0.08, 0.9, z), d0 = view.D0 - 1, d = d0 * Math.pow(DMIN / d0, z);
  qrot(view.q, _f, _v, true);
  const fr = mix(1, radiusAtLocal(_v), sstep(0.12, 0.55, z));
  view.focusR = first ? fr : view.focusR + (fr - view.focusR) * 0.18;
  let cx = 0, cy = -Math.sin(pitch) * d, cz = view.focusR + Math.cos(pitch) * d;
  // never let the mountains swallow the camera: ride over them
  const cl = Math.hypot(cx, cy, cz); _c[0] = cx / cl; _c[1] = cy / cl; _c[2] = cz / cl;
  qrot(view.q, _c, _v, true);
  const need = Math.max(0, radiusAtLocal(_v) + 0.028 - cl);
  view.lift = first ? need : view.lift + (need - view.lift) * 0.2;
  if (Math.abs(need - view.lift) > 1e-4 || Math.abs(fr - view.focusR) > 1e-4) dirty = true;
  cx = _c[0] * (cl + view.lift); cy = _c[1] * (cl + view.lift); cz = _c[2] * (cl + view.lift);
  cam.p[0] = cx; cam.p[1] = cy; cam.p[2] = cz; cam.d = d; cam.pitch = pitch;
  const f = norm3([-cx, -cy, view.focusR - cz]), r = norm3(cross3(f, [0, 1, 0])), u = cross3(r, f);
  cam.f = f; cam.r = r; cam.u = u; cam.oy = -0.03 - 0.1 * sp;
  cam.near = clamp(d * 0.06, 0.004, 1); cam.far = Math.hypot(cx, cy, cz) + 3.2;
  M.persp(mProj, cam.tanY, view.w / view.h, cam.near, cam.far, cam.oy); M.look(mView, cam.p, r, u, f); M.quat(mModel, view.q);
  M.mul(mPV, mProj, mView); M.mul(view.mvp, mPV, mModel);
  qrot(view.q, SUN_W, view.sunL, true); qrot(view.q, cam.p, view.camL, true);
  view.propScale = 1 + 0.55 * Math.pow(1 - z, 1.6);
}
const _dq = [0, 0, 0, 1];
function spin(wx, wy, wz) {  // rotate the planet by a small world-space rotation vector
  const a = Math.hypot(wx, wy, wz); if (a < 1e-9) return;
  qaxis(wx / a, wy / a, wz / a, a, _dq); qmul(_dq, view.q, view.q); qnorm(view.q); dirty = true;
}
function dragScale() {       // radians of planet turn per CSS pixel dragged, so the ground follows the finger
  const focal = view.h / 2 / view.cam.tanY;
  return view.cam.d / (focal * view.focusR);
}

// ── input: one finger spins, two fingers pinch and twist ─────────────────────────────────────────
function bindInput() {
  const ptr = new Map(); let tap = null, lastTap = null, lastMove = 0, gesture = null;
  const wake = () => { view.idle = false; view.anim = null; };
  const turn = (dx, dy, dt) => {
    const k = dragScale(), ry = dx * k, rx = (dy * k) / Math.max(Math.cos(view.cam.pitch), 0.55);
    spin(rx, ry, 0);
    if (dt > 0) { const a = 0.45; view.vel[0] = mix(view.vel[0], rx / dt, a); view.vel[1] = mix(view.vel[1], ry / dt, a); view.vel[2] = mix(view.vel[2], 0, a); }
  };
  canvas.addEventListener('pointerdown', (e) => {
    try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    ptr.set(e.pointerId, { x: e.clientX, y: e.clientY }); wake();
    view.vel[0] = view.vel[1] = view.vel[2] = 0; lastMove = performance.now();
    tap = ptr.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now(), roll: e.shiftKey || e.button === 2 } : null;
    gesture = null; dirty = true;
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = ptr.get(e.pointerId); if (!p) return;
    const now = performance.now(), dt = Math.min(0.05, (now - lastMove) / 1000); lastMove = now;
    if (ptr.size === 1) {
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 7) { const roll = tap.roll; tap = null; gesture = roll ? 'roll' : 'spin'; }
      if (gesture === 'roll') { spin(0, 0, -dx * 0.006); view.vel[0] = view.vel[1] = 0; view.vel[2] = dt > 0 ? (-dx * 0.006) / dt : 0; }
      else if (!tap) turn(dx, dy, dt);
    } else if (ptr.size === 2) {
      const [a, b] = [...ptr.values()]; const d0 = Math.hypot(a.x - b.x, a.y - b.y), a0 = Math.atan2(b.y - a.y, b.x - a.x), mx0 = (a.x + b.x) / 2, my0 = (a.y + b.y) / 2;
      p.x = e.clientX; p.y = e.clientY;
      const d1 = Math.hypot(a.x - b.x, a.y - b.y), a1 = Math.atan2(b.y - a.y, b.x - a.x);
      if (d0 > 10 && d1 > 10) { view.zTarget = view.z = clamp(view.z + Math.log(d1 / d0) / zoomSpan()); let da = a1 - a0; if (da > Math.PI) da -= TAU; if (da < -Math.PI) da += TAU; spin(0, 0, -da); }
      turn((a.x + b.x) / 2 - mx0, (a.y + b.y) / 2 - my0, 0); view.vel[0] = view.vel[1] = view.vel[2] = 0; tap = null;
    }
  });
  const up = (e) => {
    if (!ptr.has(e.pointerId)) return; ptr.delete(e.pointerId);
    const now = performance.now();
    if (ptr.size === 0 && now - lastMove > 90) view.vel[0] = view.vel[1] = view.vel[2] = 0;
    if (tap && e.type === 'pointerup' && now - tap.t < 350) {
      const hit = pick(tap.x, tap.y);
      if (lastTap && now - lastTap.t < 340 && Math.hypot(tap.x - lastTap.x, tap.y - lastTap.y) < 34) {   // double tap
        const near = hit >= 0 ? hit : pick(tap.x, tap.y, 46, true);
        if (near >= 0) { select(near); faceTo(near); } else view.zTarget = view.z > 0.85 ? 0 : clamp(view.z + 0.3);
        lastTap = null;
      } else { lastTap = { x: tap.x, y: tap.y, t: now }; if (hit >= 0) { select(hit); faceTo(hit); } else if (selected >= 0) select(-1); }
    }
    tap = null; gesture = null; dirty = true;
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); wake(); view.zTarget = clamp(view.zTarget - e.deltaY * (e.deltaMode ? 0.03 : 0.0011)); dirty = true; }, { passive: false });
  addEventListener('keydown', (e) => {
    const k = e.key, s = 0.09 * (1.1 - view.z);
    if (k === 'ArrowLeft') spin(0, -s, 0); else if (k === 'ArrowRight') spin(0, s, 0); else if (k === 'ArrowUp') spin(-s, 0, 0); else if (k === 'ArrowDown') spin(s, 0, 0);
    else if (k === '+' || k === '=') view.zTarget = clamp(view.zTarget + 0.12); else if (k === '-') view.zTarget = clamp(view.zTarget - 0.12); else return;
    wake(); dirty = true;
  });
  addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { lastT = 0; dirty = true; schedule(); } });
}
const zoomSpan = () => Math.log((view.D0 - 1) / DMIN);
function pick(x, y, slack = 8, any = false) {   // which village name (or, with `any`, which village) is under the finger
  let best = -1, bd = 1e9;
  for (const l of labels) {
    if (any) { if (l.seen) { const d = Math.hypot(l.sx - x, l.sy + 10 - y) - l.p.p * 3; if (d < slack && d < bd) { bd = d; best = l.i; } } continue; }
    if (!l.on) continue;
    if (x > l.sx - l.w / 2 - slack && x < l.sx + l.w / 2 + slack && y > l.sy - l.h - slack && y < l.sy + slack + 6) { const d = Math.hypot(l.sx - x, l.sy - l.h / 2 - y); if (d < bd) { bd = d; best = l.i; } }
  }
  return best;
}

// ── frame loop: render on demand, plus a slow ambient tick for the clouds ────────────────────────
const quality = { dpr: phone ? 1.75 : 2, slow: 0 };
const stats = { tris: 0 };
let raf = 0;
const schedule = () => { if (!raf) raf = requestAnimationFrame(frame); };
function frame(now) {
  raf = 0;
  if (document.hidden) return;      // paused while the tab is hidden; visibilitychange starts it again
  schedule();
  const dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 0.016; lastT = now;
  let active = false;
  if (view.anim) { const a = view.anim, t = clamp((now - a.t0) / a.dur), e = t * t * (3 - 2 * t); qslerp(a.q0, a.q1, e, view.q); if (t >= 1) view.anim = null; active = true; }
  else if (view.idle) { qrot(view.q, POLE, _v); spin(_v[0] * 0.1 * dt, _v[1] * 0.1 * dt, _v[2] * 0.1 * dt); active = true; }
  else { const v = view.vel, s = Math.hypot(v[0], v[1], v[2]); if (s > 0.004) { spin(v[0] * dt, v[1] * dt, v[2] * dt); const k = Math.exp(-dt / 1.15); v[0] *= k; v[1] *= k; v[2] *= k; active = true; } }
  if (Math.abs(view.zTarget - view.z) > 0.0005) { view.z += (view.zTarget - view.z) * (1 - Math.exp(-dt * 9)); active = true; }
  if (canvas.clientWidth !== view.w || canvas.clientHeight !== view.h) resize();
  if (!(active || dirty) && now - lastDraw < 1000 / 20) return;      // ambient: 20 fps is plenty for drifting clouds
  // if the device cannot keep up while things move, give up some resolution
  if (active && lastDraw) { const ms = now - lastDraw; quality.slow = ms > 26 ? quality.slow + 1 : Math.max(0, quality.slow - 2); if (quality.slow > 45 && quality.dpr > 1.25) { quality.dpr = Math.max(1.25, quality.dpr - 0.25); quality.slow = 0; resize(); } }
  tAnim += Math.min(0.06, (now - lastDraw) / 1000 || 0.016); lastDraw = now; dirty = false;
  draw(tAnim);
  if (!ready) { ready = true; msg.remove(); document.documentElement.dataset.ready = 'true'; }
}

function ensureSky() {
  const w = Math.min(canvas.width, 1536), h = Math.round((w * canvas.height) / canvas.width);
  if (skyTex && skyW === w && skyH === h) return;
  if (!skyTex) { skyTex = texture(gl.LINEAR, gl.CLAMP_TO_EDGE, false); skyFbo = gl.createFramebuffer(); }
  skyW = w; skyH = h;
  gl.bindTexture(gl.TEXTURE_2D, skyTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, skyFbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, skyTex, 0);
  gl.viewport(0, 0, w, h); gl.disable(gl.DEPTH_TEST); gl.useProgram(P.sky.p); gl.uniform2f(P.sky.u.uRes, w, h);
  gl.bindVertexArray(null); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

function draw(t) {
  ensureSky();
  updateCamera(!ready);
  updateSky(t);
  const cam = view.cam, sp = sstep(0.2, 1, view.z);
  gl.viewport(0, 0, canvas.width, canvas.height);
  // sky, sun, breath of air
  gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE);
  let pr = P.back; gl.useProgram(pr.p);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, skyTex); gl.uniform1i(pr.u.uBg, 0);
  gl.uniform2f(pr.u.uRes, canvas.width, canvas.height); gl.uniform2f(pr.u.uWin, -0.22 * sp, 1 - 0.42 * sp);
  gl.uniform3fv(pr.u.uCamP, cam.p); gl.uniform3fv(pr.u.uCamR, cam.r); gl.uniform3fv(pr.u.uCamU, cam.u); gl.uniform3fv(pr.u.uCamF, cam.f);
  gl.uniform3f(pr.u.uProj, cam.tanX, cam.tanY, cam.oy);
  const asp = view.w / view.h, sr = 0.085 * Math.min(1, asp);
  gl.uniform3f(pr.u.uSun, asp < 1 ? 0.2 : 0.12, asp < 1 ? 0.885 : 0.8, sr); gl.uniform1f(pr.u.uTime, t);
  gl.bindVertexArray(null); gl.drawArrays(gl.TRIANGLES, 0, 3);

  gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
  // the land
  gl.enable(gl.CULL_FACE);
  pr = P.terrain; gl.useProgram(pr.p); setCommon(pr);
  gl.uniformMatrix4fv(pr.u.uMVP, false, view.mvp); gl.uniform3fv(pr.u.uCamL, view.camL); gl.uniform1f(pr.u.uTime, t);
  const bind = (unit, tx, loc) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tx); gl.uniform1i(loc, unit); };
  bind(0, tex.norm, pr.u.uNorm); bind(1, tex.covA, pr.u.uCovA); bind(2, tex.covB, pr.u.uCovB); bind(3, tex.noise, pr.u.uNoise);
  gl.bindVertexArray(terrain.vao); gl.drawElements(gl.TRIANGLES, terrain.count, gl.UNSIGNED_INT, 0);
  gl.disable(gl.CULL_FACE);

  // what stands on it
  pr = P.prop; gl.useProgram(pr.p); setCommon(pr);
  gl.uniformMatrix4fv(pr.u.uMVP, false, view.mvp); gl.uniform3fv(pr.u.uCamL, view.camL); gl.uniform1f(pr.u.uTime, t); gl.uniform1f(pr.u.uScale, view.propScale); gl.uniform1f(pr.u.uFar, Math.pow(1 - view.z, 1.5));
  for (const o of props) { gl.uniform4fv(pr.u.uKind, o.kind); gl.bindVertexArray(o.vao); gl.drawElementsInstanced(gl.TRIANGLES, o.count, gl.UNSIGNED_SHORT, 0, o.n); }

  // what floats round it
  pr = P.blob; gl.useProgram(pr.p);
  gl.uniformMatrix4fv(pr.u.uMVP, false, view.mvp); gl.uniform3fv(pr.u.uCamL, view.camL); gl.uniform3fv(pr.u.uSunL, view.sunL); gl.uniform1f(pr.u.uTime, t);
  const blob = (o, data, n, flat, tone, shade) => { gl.uniform1f(pr.u.uFlat, flat); gl.uniform4fv(pr.u.uTone, tone); gl.uniform3fv(pr.u.uShade, shade);
    gl.bindVertexArray(o.vao); gl.bindBuffer(gl.ARRAY_BUFFER, o.ib); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data); gl.drawElementsInstanced(gl.TRIANGLES, o.count, gl.UNSIGNED_SHORT, 0, n); };
  blob(sky.sea, sky.seaInst, 1, 0, TONE_SEA, LILAC);
  blob(sky.puffs, sky.puffData, sky.puffs.n, 1, TONE_CLOUD, LILAC);
  blob(sky.moon, sky.moonInst, 1, 0, TONE_MOON, MOON_SHADE);
  blob(sky.balloon, sky.balloonInst, 1, 0, TONE_THING, THING_SHADE);
  blob(sky.birds, sky.birdData, 7, 0, TONE_BIRD, BIRD_SHADE);
  gl.bindVertexArray(null);
  updateLabels();
}
const TONE_SEA = [1, 0, 0.5, 1], TONE_CLOUD = [0, 1, 0.12, 0.6], TONE_MOON = [0, 0, 0.1, 0], TONE_THING = [0, 0, 0.1, 0.6], TONE_BIRD = [0, 0, 0, 0];
const LILAC = [0.80, 0.84, 0.985], MOON_SHADE = [0.70, 0.72, 0.92], THING_SHADE = [0.56, 0.60, 0.90], BIRD_SHADE = [1, 1, 1];

window.__planeta = { view, stats, quality, labels: () => labels, face: (name) => { const i = labels.findIndex((l) => l.p.n === name); if (i >= 0) { select(i); faceTo(i); } return i; } };
boot().catch((e) => { console.error(e); msg.textContent = 'No s’ha pogut carregar el planeta.'; });
