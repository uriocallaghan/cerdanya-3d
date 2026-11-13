// «Una sola línia» — the Cerdanya drawn by five pens, each one unbroken line.
import { decodeInk, expand, STRIDE } from './curve.js';

const INK_RGB = [[0x2a, 0x8a, 0x4c], [0x2d, 0x73, 0xd2], [0xc9, 0x4a, 0x2c], [0xe0, 0xa2, 0x1f], [0x6b, 0x50, 0xb5], [0x22, 0x36, 0xb8]];
const DRAW_MS = 10500;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const cv = document.getElementById('gl');
const lab = document.getElementById('lab');
const lx = lab.getContext('2d');
const gl = cv.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
const hint = document.getElementById('hint');
const card = document.getElementById('card');

const [meta, bin] = await Promise.all([
  fetch('line.json').then((r) => r.json()),
  fetch('line.bin').then((r) => r.arrayBuffer()),
]);

// ── geometry ────────────────────────────────────────────────────────────
const inks = meta.inks.map((ink, i) => {
  const e = expand(decodeInk(bin, meta, ink), i * 7919 + 3);
  const s = new Float32Array(e.count);
  for (let k = 0; k < e.count; k++) s[k] = e.v[k * STRIDE + 4];
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, e.v, gl.STATIC_DRAW);
  return { name: ink.name, vbo, count: e.count, s, v: e.v, ctrl: e.ctrl, length: e.length };
});
const places = meta.places.map((p) => {
  if (!p.r) return { ...p, hs0: 0, hs1: 0 };
  const red = inks[2];
  const a = red.ctrl[p.r[0]], b = Math.min(red.count - 1, red.ctrl[p.r[1]] + 1);
  // house bounds for hit testing and the label anchor
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = a; k <= b; k++) { const x = red.v[k * STRIDE], y = red.v[k * STRIDE + 1]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { ...p, va: a, vb: b, hs0: red.s[a], hs1: red.s[b], bx0: x0, by0: y0, bx1: x1, by1: y1 };
});

// ── shaders ────────────────────────────────────────────────────────────
const LINE_VS = `#version 300 es
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 aA; layout(location=2) in float aAs;
layout(location=3) in vec4 aB; layout(location=4) in float aBs;
uniform float uK; uniform vec2 uOff, uRes; uniform float uLW, uS, uS0;
out vec2 vP; flat out vec2 vA, vB, vW; out float vInk;
void main(){
  if (aAs >= uS || aBs <= uS0) { gl_Position = vec4(2.,2.,2.,1.); return; }
  vec2 a = aA.xy*uK + uOff, b = aB.xy*uK + uOff;
  if (aBs > uS) b = mix(a, b, (uS - aAs)/max(1e-4, aBs - aAs));
  float wa = aA.z*uLW*.5, wb = aB.z*uLW*.5;
  vec2 d = b - a; float L = length(d); vec2 t = L > 1e-4 ? d/L : vec2(1.,0.); vec2 n = vec2(-t.y, t.x);
  float r = max(max(wa, wb), .7) + 1.;
  vec2 p = mix(a, b, aCorner.x) + t*(aCorner.x*2.-1.)*r + n*aCorner.y*r;
  vP = p; vA = a; vB = b; vW = vec2(wa, wb); vInk = mix(aA.w, aB.w, aCorner.x);
  vec2 c = p/uRes*2.-1.; gl_Position = vec4(c.x, -c.y, 0., 1.);
}`;
const LINE_FS = `#version 300 es
precision highp float;
in vec2 vP; flat in vec2 vA, vB, vW; in float vInk; uniform float uAlpha;
out vec4 o;
void main(){
  vec2 ab = vB - vA; float h = clamp(dot(vP - vA, ab)/max(dot(ab, ab), 1e-4), 0., 1.);
  float dist = length(vP - (vA + ab*h));
  float r = mix(vW.x, vW.y, h), re = max(r, .7);
  float cov = clamp(re - dist + .5, 0., 1.) * (r/re);
  o = vec4(cov * vInk * uAlpha);
}`;
const COMP_VS = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1.,-1.), vec2(3.,-1.), vec2(-1.,3.));
void main(){ gl_Position = vec4(P[gl_VertexID], 0., 1.); }`;
const COMP_FS = `#version 300 es
precision highp float;
uniform sampler2D uA, uB; uniform vec2 uRes; uniform float uK; uniform vec2 uOff;
uniform vec3 uInk[6]; uniform float uMask[6]; uniform vec4 uTip[5]; uniform float uDpr;
out vec4 o;
float h21(vec2 p){ p = fract(p*vec2(233.34, 851.73)); p += dot(p, p+23.45); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
void main(){
  vec2 fc = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = gl_FragCoord.xy/uRes;
  vec4 A = texture(uA, uv), B = texture(uB, uv);
  vec2 w = (fc - uOff)/uK; // world coords (paper is fixed to the drawing)
  float fib = vn(w*.9)*.5 + vn(w*2.3)*.3 + vn(fc/uDpr*.9)*.2;
  float mott = vn(w*.012)*.6 + vn(w*.035)*.4;
  vec3 paper = vec3(.957, .918, .832) + (mott - .5)*vec3(.03, .03, .035) + (fib - .5)*.035;
  vec2 q = uv - .5; paper *= 1. - dot(q, q)*.18;
  float tooth = .78 + .32*fib;
  float a[6] = float[6](A.r, A.g, A.b, A.a, B.r, B.g);
  vec3 c = paper;
  for (int i = 0; i < 6; i++) {
    float k = clamp(a[i]*uMask[i]*tooth, 0., 1.);
    c *= mix(vec3(1.), uInk[i], k*.92);
  }
  // pen tips: a small wet bead of ink leading each line
  for (int i = 0; i < 5; i++) {
    if (uTip[i].w <= 0.) continue;
    float d = length(fc - uTip[i].xy);
    float r = uTip[i].z;
    float bead = smoothstep(r, r - 1.2, d);
    c = mix(c, uInk[i]*.8, bead*uTip[i].w*uMask[i]);
    c += smoothstep(r*.55, 0., length(fc - uTip[i].xy + vec2(r*.3, r*.35)))*.35*uTip[i].w*uMask[i];
  }
  o = vec4(c, 1.);
}`;
function prog(vs, fs) {
  const p = gl.createProgram();
  for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); const nm = info.name.replace(/\[0\]$/, ''); u[nm] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}
const LP = prog(LINE_VS, LINE_FS), CP = prog(COMP_VS, COMP_FS);

const corner = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, corner);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW);
const vao = gl.createVertexArray();
gl.bindVertexArray(vao);
gl.bindBuffer(gl.ARRAY_BUFFER, corner);
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
for (const l of [1, 2, 3, 4]) { gl.enableVertexAttribArray(l); gl.vertexAttribDivisor(l, 1); }
const B = STRIDE * 4;
function bindInk(ink, start) {
  gl.bindBuffer(gl.ARRAY_BUFFER, ink.vbo);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, B, start * B);
  gl.vertexAttribPointer(2, 1, gl.FLOAT, false, B, start * B + 16);
  gl.vertexAttribPointer(3, 4, gl.FLOAT, false, B, (start + 1) * B);
  gl.vertexAttribPointer(4, 1, gl.FLOAT, false, B, (start + 1) * B + 16);
}

// ── layers ─────────────────────────────────────────────────────────────
let fbA, fbB, txA, txB, DW = 0, DH = 0, dpr = 1;
function layer() {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, DW, DH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  return [f, t];
}

// ── view ───────────────────────────────────────────────────────────────
const view = { k: 1, x: 0, y: 0, k0: 1 }; // css px per world unit; css offset
const [tx0, ty0, tx1, ty1] = meta.terrain;
const content = { x0: 0, y0: 30, x1: meta.W, y1: ty1 + 20 };
function fit() {
  const vw = innerWidth, vh = innerHeight;
  let k;
  if (vw / vh < 0.8) k = vw / 1010; // phone: the heart of the valley edge to edge
  else k = Math.min(vw / (content.x1 - content.x0) * 1.15, vh / (ty1 + 10 - 70));
  view.k = view.k0 = k;
  const cx = vw / vh < 0.8 ? 650 : (tx0 + tx1) / 2;
  const cy = vw / vh < 0.8 ? (content.y0 + content.y1) / 2 : (70 + ty1 + 10) / 2;
  view.x = vw / 2 - cx * k;
  view.y = (vw / vh < 0.8 ? vh * 0.525 : vh * 0.5) - cy * k;
}
function clampView() {
  const vw = innerWidth, vh = innerHeight;
  view.k = Math.min(view.k0 * 14, Math.max(view.k0 * 0.85, view.k));
  const m = 80;
  view.x = Math.min(vw - m - content.x0 * view.k, Math.max(m - content.x1 * view.k, view.x));
  view.y = Math.min(vh - m - content.y0 * view.k, Math.max(m - content.y1 * view.k, view.y));
}
function resize() {
  dpr = Math.min(2, devicePixelRatio || 1);
  DW = Math.round(innerWidth * dpr); DH = Math.round(innerHeight * dpr);
  cv.width = DW; cv.height = DH; lab.width = DW; lab.height = DH;
  if (fbA) { gl.deleteFramebuffer(fbA); gl.deleteFramebuffer(fbB); gl.deleteTexture(txA); gl.deleteTexture(txB); }
  [fbA, txA] = layer(); [fbB, txB] = layer();
  fit(); full = true; dirty = true;
}

// ── drawing state ─────────────────────────────────────────────────────
let t0 = performance.now(), drawing = !reduced, progress = reduced ? 1 : 0; // 0..1
let full = true, dirty = true, labelsDirty = true;
const drawnIdx = inks.map(() => 0);
const mask = [1, 1, 1, 1, 1, 1];
let hi = null; // { p, t0, s }
let fly = null;
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2) * 0.12 + t * 0.88;
const inkS = (ink) => (progress >= 1 ? Infinity : ink.length * ease(progress));
function idxAt(ink, S) { let lo = 0, hi2 = ink.count - 1; while (lo < hi2) { const m = (lo + hi2) >> 1; if (ink.s[m] < S) lo = m + 1; else hi2 = m; } return lo; }

function lineWidthPx() { return Math.min(2.4, 0.82 * Math.pow(view.k / 0.39, 0.36)) * dpr; }
function drawRange(ink, i0, i1, S, lw, alpha = 1) {
  const n = Math.min(i1, ink.count - 1) - i0; if (n <= 0) return;
  bindInk(ink, i0);
  gl.uniform1f(LP.u.uS, S); gl.uniform1f(LP.u.uLW, lw); gl.uniform1f(LP.u.uAlpha, alpha);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
}
function renderLines() {
  gl.useProgram(LP.p); gl.bindVertexArray(vao);
  gl.uniform1f(LP.u.uK, view.k * dpr); gl.uniform2f(LP.u.uOff, view.x * dpr, view.y * dpr); gl.uniform2f(LP.u.uRes, DW, DH);
  gl.uniform1f(LP.u.uS0, -1);
  gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE);
  gl.viewport(0, 0, DW, DH);
  const lw = lineWidthPx();
  if (full) for (const f of [fbA, fbB]) { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.colorMask(true, true, true, true); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
  inks.forEach((ink, i) => {
    const S = inkS(ink);
    const end = S === Infinity ? ink.count : Math.min(ink.count, idxAt(ink, S) + 1);
    const start = full ? 0 : Math.max(0, drawnIdx[i] - 2);
    gl.bindFramebuffer(gl.FRAMEBUFFER, i < 4 ? fbA : fbB);
    gl.colorMask(i % 4 === 0, i % 4 === 1, i % 4 === 2, i % 4 === 3);
    drawRange(ink, start, end, S === Infinity ? 1e9 : S, lw);
    drawnIdx[i] = end;
  });
  if (hi) { // highlighted village redraws itself in ultramarine
    const red = inks[2];
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbB); gl.colorMask(false, true, false, false);
    if (full || hi.fresh) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); hi.fresh = false; }
    drawRange(red, hi.p.va, hi.p.vb + 1, hi.s, lw * 1.8, 1);
  }
  gl.colorMask(true, true, true, true);
  full = false;
}
function composite(tips) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.disable(gl.BLEND); gl.viewport(0, 0, DW, DH);
  gl.useProgram(CP.p);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, txA); gl.uniform1i(CP.u.uA, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, txB); gl.uniform1i(CP.u.uB, 1);
  gl.uniform2f(CP.u.uRes, DW, DH); gl.uniform1f(CP.u.uK, view.k * dpr); gl.uniform2f(CP.u.uOff, view.x * dpr, view.y * dpr); gl.uniform1f(CP.u.uDpr, dpr);
  gl.uniform3fv(CP.u.uInk, INK_RGB.flat().map((v) => v / 255));
  gl.uniform1fv(CP.u.uMask, mask);
  gl.uniform4fv(CP.u.uTip, tips);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
const tips = new Float32Array(20);
let tipsFrozen = false;
function penTips() {
  tips.fill(0);
  if (progress >= 1 || (!drawing && !tipsFrozen)) return tips;
  inks.forEach((ink, i) => {
    const S = inkS(ink); const k = Math.max(1, idxAt(ink, S));
    const a = (k - 1) * STRIDE, b = k * STRIDE;
    const s0 = ink.v[a + 4], s1 = ink.v[b + 4], t = s1 > s0 ? Math.min(1, Math.max(0, (S - s0) / (s1 - s0))) : 1;
    const x = ink.v[a] + (ink.v[b] - ink.v[a]) * t, y = ink.v[a + 1] + (ink.v[b + 1] - ink.v[a + 1]) * t;
    tips[i * 4] = (x * view.k + view.x) * dpr; tips[i * 4 + 1] = (y * view.k + view.y) * dpr;
    tips[i * 4 + 2] = 4.2 * dpr; tips[i * 4 + 3] = 1;
  });
  return tips;
}

// ── labels: hand-lettered names in fine ink, collision-culled ─────────
const HAND = '"Bradley Hand", "Segoe Print", "Noteworthy", "Comic Sans MS", cursive';
const headerEl = document.querySelector('header');
const labelBoxes = [];
function drawLabels() {
  headerEl.classList.toggle('dim', view.k > view.k0 * 1.5);
  lx.setTransform(dpr, 0, 0, dpr, 0, 0);
  lx.clearRect(0, 0, innerWidth, innerHeight);
  if (progress < 0.92) return;
  const fade = Math.min(1, (progress - 0.92) / 0.08);
  const z = view.k / view.k0;
  const boxes = []; labelBoxes.length = 0;
  const list = places.filter((p) => p.pri >= (z > 3.4 ? 1 : 2)).sort((a, b) => (hi && b === hi.p) - (hi && a === hi.p) || b.pri - a.pri);
  // the drawings of towns (and the selected village) stay clear of other names
  const towns = [];
  for (const p of places) if (p.va !== undefined && (p.pri >= 3 || (hi && hi.p === p))) {
    towns.push([p.bx0 * view.k + view.x, p.by0 * view.k + view.y, p.bx1 * view.k + view.x, p.by1 * view.k + view.y]);
  }
  for (const p of list) {
    const size = p.pri >= 4 ? 17 : p.pri === 3 ? 14.5 : p.pri === 2 ? 12.5 : 11.5;
    const fs = size * Math.min(1.35, Math.max(0.92, Math.pow(z, 0.18)));
    lx.font = `${p.pri >= 3 ? 700 : 400} ${fs}px ${HAND}`;
    const w = lx.measureText(p.name).width;
    const ax = (p.bx0 !== undefined ? (p.bx0 + p.bx1) / 2 : p.x) * view.k + view.x;
    const ay = (p.by1 !== undefined ? p.by1 : p.y) * view.k + view.y;
    const x = ax - w / 2, y = ay + fs * 0.95 + 1;
    if (x + w < 0 || x > innerWidth || y < 0 || y - fs > innerHeight) continue;
    const box = [x - 3, y - fs * 0.85, x + w + 3, y + fs * 0.3];
    const hit = (b) => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1];
    if (!(hi && hi.p === p) && (boxes.some(hit) || (p.pri < 3 && towns.some(hit)))) continue;
    boxes.push(box); labelBoxes.push([box, p]);
    const sel = hi && hi.p === p;
    lx.globalAlpha = fade;
    lx.lineJoin = 'round'; lx.lineWidth = 3.2; lx.strokeStyle = 'rgba(246,238,218,0.9)';
    lx.strokeText(p.name, x, y);
    lx.fillStyle = sel ? '#2236b8' : p.pri >= 3 ? '#2b2147' : '#3e3256';
    lx.fillText(p.name, x, y);
  }
  lx.globalAlpha = 1;
}

// ── loop ────────────────────────────────────────────────────────────────
let raf = 0;
function frame(now) {
  raf = 0;
  if (drawing) {
    progress = Math.min(1, (now - t0) / DRAW_MS);
    if (progress >= 1) finish();
    dirty = true;
  }
  if (fly) {
    const u = Math.min(1, (now - fly.t0) / 650), e = u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2;
    const k = fly.from.k * Math.pow(fly.k1 / fly.from.k, e);
    const sx0 = fly.cxw * fly.from.k + fly.from.x, sy0 = fly.cyw * fly.from.k + fly.from.y; // start screen pos of target
    const sx = sx0 + (innerWidth / 2 - sx0) * e, sy = sy0 + (innerHeight * 0.4 - sy0) * e;
    view.k = k; view.x = sx - fly.cxw * k; view.y = sy - fly.cyw * k;
    clampView(); full = true; dirty = true; labelsDirty = true;
    if (u >= 1) fly = null;
  }
  if (hi && hi.s < hi.p.hs1 && now > hi.t0) { hi.s = hi.p.hs0 + (hi.p.hs1 - hi.p.hs0) * Math.min(1, (now - hi.t0) / 1300) + (now - hi.t0 >= 1300 ? 1 : 0); dirty = true; }
  if (dirty) { renderLines(); composite(penTips()); dirty = false; }
  if (labelsDirty || drawing) { drawLabels(); labelsDirty = false; }
  if (drawing || fly || (hi && hi.s < hi.p.hs1)) request();
}
function request() { if (!raf && !document.hidden) raf = requestAnimationFrame(frame); }
function finish() {
  progress = 1; drawing = false; hint.classList.remove('show'); full = true; dirty = true; labelsDirty = true;
  if (document.documentElement.dataset.ready !== 'true') requestAnimationFrame(() => requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; }));
}
function restart() {
  card.hidden = true; hi = null;
  if (reduced) { finish(); request(); return; }
  progress = 0; drawing = true; t0 = performance.now(); full = true; dirty = true; drawnIdx.fill(0);
  setTimeout(() => drawing && hint.classList.add('show'), 1400);
  request();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (raf) cancelAnimationFrame(raf); raf = 0; hiddenAt = performance.now(); }
  else { if (drawing) t0 += performance.now() - hiddenAt; dirty = true; request(); }
});
let hiddenAt = 0;

// ── interaction ────────────────────────────────────────────────────────
const ptrs = new Map(); let gest = null, tapStart = null;
cv.addEventListener('pointerdown', (e) => {
  fly = null;
  cv.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  if (ptrs.size === 1) tapStart = { x: e.clientX, y: e.clientY, t: performance.now() };
  else tapStart = null;
  gest = null;
});
cv.addEventListener('pointermove', (e) => {
  if (!ptrs.has(e.pointerId)) return;
  const prev = [...ptrs.values()];
  ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  const cur = [...ptrs.values()];
  if (tapStart && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) > 7) tapStart = null;
  if (tapStart) return;
  if (cur.length === 1) { view.x += cur[0][0] - prev[0][0]; view.y += cur[0][1] - prev[0][1]; }
  else if (cur.length >= 2 && prev.length >= 2) {
    const c0 = [(prev[0][0] + prev[1][0]) / 2, (prev[0][1] + prev[1][1]) / 2], c1 = [(cur[0][0] + cur[1][0]) / 2, (cur[0][1] + cur[1][1]) / 2];
    const d0 = Math.hypot(prev[0][0] - prev[1][0], prev[0][1] - prev[1][1]), d1 = Math.hypot(cur[0][0] - cur[1][0], cur[0][1] - cur[1][1]);
    zoomAt(c0[0], c0[1], d1 / Math.max(1, d0));
    view.x += c1[0] - c0[0]; view.y += c1[1] - c0[1];
  }
  clampView(); full = true; dirty = true; labelsDirty = true; request();
});
const up = (e) => {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (tapStart && performance.now() - tapStart.t < 450) onTap(e.clientX, e.clientY);
  tapStart = null;
};
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', (e) => { ptrs.delete(e.pointerId); tapStart = null; });
function zoomAt(cx, cy, f) {
  const k = Math.min(view.k0 * 14, Math.max(view.k0 * 0.85, view.k * f)); f = k / view.k;
  view.x = cx - (cx - view.x) * f; view.y = cy - (cy - view.y) * f; view.k = k;
}
cv.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022)));
  clampView(); full = true; dirty = true; labelsDirty = true; request();
}, { passive: false });
cv.addEventListener('dblclick', (e) => { zoomAt(e.clientX, e.clientY, 2); clampView(); full = true; dirty = true; labelsDirty = true; request(); });

function onTap(x, y) {
  if (drawing || (tipsFrozen && progress < 1)) { tipsFrozen = false; finish(); request(); return; }
  const wx = (x - view.x) / view.k, wy = (y - view.y) / view.k;
  const tol = 22 / view.k;
  let best = null, bd = Infinity;
  for (const [b, p] of labelBoxes) if (x >= b[0] - 4 && x <= b[2] + 4 && y >= b[1] - 4 && y <= b[3] + 4 && p.va !== undefined) { best = p; bd = 0; break; }
  const minPri = view.k / view.k0 > 3.4 ? 1 : 2;
  if (!best) for (const p of places) {
    if (p.va === undefined || p.pri < minPri) continue;
    const cx = Math.max(p.bx0, Math.min(p.bx1, wx)), cy = Math.max(p.by0, Math.min(p.by1, wy));
    const d = Math.hypot(wx - cx, wy - cy) / (1 + p.pri * 0.35);
    if (d < tol && d < bd) { bd = d; best = p; }
  }
  if (!best) { card.hidden = true; if (hi) { hi = null; full = true; dirty = true; labelsDirty = true; request(); } return; }
  hi = { p: best, t0: performance.now(), s: best.hs0, fresh: true };
  if (view.k < view.k0 * 2.4) { // fly closer so the little house can be seen redrawing itself
    const k1 = view.k0 * 3.2, cxw = (best.bx0 + best.bx1) / 2, cyw = (best.by0 + best.by1) / 2;
    fly = { t0: performance.now(), from: { k: view.k, x: view.x, y: view.y }, k1, cxw, cyw };
    hi.t0 += 650;
  }
  card.querySelector('h2').textContent = best.name;
  card.querySelector('.alt').textContent = `${best.alt.toLocaleString('ca')} m d'altitud`;
  card.querySelector('.desc').textContent = best.desc;
  card.hidden = false; labelsDirty = true; dirty = true; request();
}
card.querySelector('.x').addEventListener('click', () => { card.hidden = true; hi = null; full = true; dirty = true; labelsDirty = true; request(); });
document.getElementById('redraw').addEventListener('click', restart);
for (const b of document.querySelectorAll('.pen')) b.addEventListener('click', () => {
  const i = +b.dataset.ink;
  for (const o of document.querySelectorAll('.pen')) o.classList.toggle('on', o === b);
  for (let k = 0; k < 5; k++) mask[k] = i < 0 || i === k ? 1 : 0;
  mask[5] = i < 0 || i === 2 ? 1 : 0;
  dirty = true; request();
});
addEventListener('resize', () => { resize(); request(); });

resize();
const at = parseFloat(new URLSearchParams(location.search).get('at'));
if (at > 0 && at < 1) { // frozen mid-drawing (for stills)
  drawing = false; progress = at;
  requestAnimationFrame(() => requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; }));
  tipsFrozen = true;
} else if (reduced) finish(); else setTimeout(() => drawing && hint.classList.add('show'), 1400);
t0 = performance.now();
request();
// expose a tiny hook for screenshots / debugging
window.__line = { finish: () => { finish(); request(); }, view, places, inks: inks.map((i) => ({ n: i.count, L: i.length })) };
