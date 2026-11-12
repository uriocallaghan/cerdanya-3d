// Risografia — a risograph simulator for an illustrated map of the Cerdanya.
// The illustration is pre-separated into four drums (print/*.webp: coverage per ink).
// This shader prints them: each drum is mis-registered and slightly rotated, inked
// unevenly (heavier edge, banding, feed streaks, roller marks, mottle), screened with a
// stochastic grain (plus a coarse dot screen in the sky gradients), and the semi-transparent
// soy inks multiply over an uncoated off-white sheet lying on a table.
const $ = (s) => document.querySelector(s);
const canvas = $('#c');
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (!gl) { $('#loading span').textContent = 'Aquest navegador no té WebGL2'; throw new Error('no webgl2'); }

const SW = 2400, SH = 3392;
const INKS = [
  { name: 'groc', rgb: [1.0, 0.91, 0.0] },        // Yellow
  { name: 'verd', rgb: [0.0, 0.66, 0.36] },       // Green
  { name: 'blau', rgb: [0.0, 0.47, 0.75] },       // Blue
  { name: 'rosa', rgb: [1.0, 0.28, 0.69] },       // Fluorescent pink
];
const LABEL_FONT = '800 40px ui-rounded, "Arial Rounded MT Bold", "Nunito", "Varela Round", system-ui, sans-serif';

// ------------------------------------------------------------------ GL helpers
function shader(type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
function program(vs, fs) {
  const p = gl.createProgram(); gl.attachShader(p, shader(gl.VERTEX_SHADER, vs)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); const nm = info.name.replace(/\[0\]$/, ''); u[nm] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}

const FS_MAIN = `#version 300 es
precision highp float;
precision highp int;
out vec4 outColor;
uniform vec2 uRes;
uniform mat3 uInv;        // device px (y down) -> sheet px
uniform mat3 uFwd;        // sheet px -> device px (y down)
uniform float uFp;        // sheet px per device px
uniform sampler2D uP0, uP1, uP2, uP3, uTrama, uLab, uBlue;
uniform vec2 uOff[4];
uniform float uRot[4];
uniform float uGain[4];
uniform vec2 uEdge[4];
uniform float uPhase[4];
uniform float uPass[4];
uniform vec3 uInkC[4];
uniform float uSeed;
uniform float uLabOn;

const vec2 SHEET = vec2(${SW}.0, ${SH}.0);

uvec2 pcg(uvec2 v) {
  v = v * 1664525u + 1013904223u; v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u; return v;
}
float h21(vec2 p) { return float(pcg(uvec2(ivec2(floor(p)) + 65536)).x) * (1.0 / 4294967295.0); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y);
}
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }

float labelAt(vec2 qi, int ch) {
  vec2 d = (uFwd * vec3(qi, 1.0)).xy;
  vec2 uv = vec2(d.x, uRes.y - d.y) / uRes;
  vec4 l = texture(uLab, uv);
  return ch == 0 ? l.r : ch == 1 ? l.g : l.b;
}

// amount of ink i that lands on sheet point q (0..1)
float printInk(int i, sampler2D plate, vec2 q, float trama, float angle) {
  vec2 c = SHEET * 0.5;
  vec2 qi = rot(uRot[i]) * (q - c) + c + uOff[i];
  float cov = texture(plate, qi / SHEET).r;
  if (uLabOn > 0.5) {
    float halo = labelAt(qi, 1);
    float txt = labelAt(qi, 0), pk = labelAt(qi, 2);
    cov *= 1.0 - halo;
    if (i == 2) cov = max(cov, txt);
    if (i == 3) cov = max(cov, max(txt * 0.32, pk));
  }
  float s = uSeed + float(i) * 17.3;
  // drum passes (printing animation): ink arrives from the leading edge
  float front = mix(-80.0, SHEET.y + 80.0, uPass[i]);
  float arrived = smoothstep(front + 24.0, front - 24.0, qi.y);
  float wet = 1.0 + 0.35 * exp(-abs(front - qi.y) / 60.0) * step(uPass[i], 0.999);
  // uneven inking: heavier edge, banding, feed streaks, roller marks, mottle
  vec2 sp = q / SHEET - 0.5;
  float g = uGain[i] * (1.0 + dot(sp, uEdge[i])
    + 0.045 * sin(q.y * 0.0071 + uPhase[i]) + 0.03 * sin(q.y * 0.029 + uPhase[i] * 2.3)
    + 0.09 * (vnoise(vec2(q.x * 0.035, s)) - 0.5) + 0.05 * (vnoise(vec2(q.x * 0.4, s + 3.0)) - 0.5)
    - 0.14 * exp(-pow(mod(q.y + uPhase[i] * 180.0, 1260.0) - 8.0, 2.0) / 30.0));
  float mott = vnoise(qi * 0.085 + s) * 0.6 + vnoise(qi * 0.31 + s * 1.7) * 0.4 - 0.5;
  float ce = cov * g * wet * (1.0 + 0.34 * mott) + 0.16 * smoothstep(0.9, 1.0, cov);
  // screens: stochastic grain everywhere, coarse AM dots in the gradients
  // riso grain: blue-noise stipple (error-diffusion-like), roughened with a little white noise
  float bn = texture(uBlue, (rot(angle * 1.7 + 0.4) * qi + vec2(s * 37.0, s * 53.0)) / (128.0 * 1.1)).r;
  bn = 0.5 + 0.5 * tanh((bn - 0.5) * 2.6) / tanh(1.3);
  float tfm = mix(bn, vnoise(qi / 0.8 + s * 3.1), 0.2);
  vec2 ua = rot(angle) * qi / 11.0;
  float tam = 0.5 - 0.25 * (cos(6.2831853 * ua.x) + cos(6.2831853 * ua.y));
  // anti-aliasing: when a screen cell is smaller than a device pixel, fade towards its mean tone
  float cec = clamp(ce, 0.0, 1.0);
  float wf = 0.05 + 0.14 * min(uFp, 1.0);
  float pf = mix(smoothstep(tfm - wf, tfm + wf, ce), cec, 0.8 * smoothstep(0.55, 2.2, uFp));
  float tam2 = tam * 0.85 + tfm * 0.15;
  float wa = 0.04 + 0.5 * clamp(uFp / 11.0, 0.0, 1.0);
  float pa = mix(smoothstep(tam2 - wa, tam2 + wa, ce), cec, smoothstep(0.24, 0.42, uFp / 11.0));
  float printed = mix(pf, pa, trama) * smoothstep(0.0, 0.03, cov);
  // ink specks (stray drum spatter) and voids (dust on the master)
  vec2 sc = qi / 2.6;
  float hs = h21(sc + s * 11.0);
  float dc = length(fract(sc) - 0.5);
  if (hs > 0.99975) printed = max(printed, smoothstep(0.42, 0.3, dc) * 0.9);
  if (hs < 0.0004 && cov > 0.3) printed *= smoothstep(0.25, 0.4, dc);
  return printed * arrived * (0.9 + 0.1 * mott);
}

float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }

void main() {
  vec2 fc = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 q = (uInv * vec3(fc, 1.0)).xy;
  vec2 c = SHEET * 0.5;
  float sd = sdBox(q - c, c);
  // table (warm wood) with the sheet's soft shadow
  vec2 tq = q * 0.6;
  float grain = sin(tq.y * 0.045 + 7.0 * vnoise(tq * vec2(0.0016, 0.012)) + 2.0 * vnoise(tq * vec2(0.01, 0.08)));
  vec3 wood = vec3(0.72, 0.58, 0.43) * (0.92 + 0.05 * grain + 0.05 * vnoise(tq * vec2(0.02, 0.5)));
  // an earlier print of the run, lying askew underneath
  vec2 q2 = rot(0.045) * (q - c - vec2(-60.0, 70.0));
  float sd2 = sdBox(q2, c);
  float shd2 = sdBox(q2 - vec2(8.0, 16.0), c);
  wood *= 1.0 - 0.3 * (1.0 - smoothstep(-20.0, 70.0, shd2));
  vec3 under = vec3(0.93, 0.91, 0.86) * (0.985 + 0.02 * vnoise(q2 * 0.2));
  vec2 uq = q2 + c;
  if (uq.y > 104.0 && uq.y < SHEET.y - 104.0 && uq.x > 104.0 && uq.x < SHEET.x - 104.0) {
    vec2 uv2 = uq / SHEET; float b = 5.0;
    under *= mix(vec3(1.0), uInkC[0], 0.8 * texture(uP0, uv2, b).r) * mix(vec3(1.0), uInkC[1], 0.8 * texture(uP1, uv2, b).r)
           * mix(vec3(1.0), uInkC[2], 0.8 * texture(uP2, uv2, b).r) * mix(vec3(1.0), uInkC[3], 0.8 * texture(uP3, uv2, b).r);
  }
  wood = mix(wood, under, clamp(0.5 - sd2 / max(uFp, 0.6), 0.0, 1.0));
  float shd = sdBox(q - c - vec2(14.0, 26.0), c);
  wood *= 1.0 - 0.36 * (1.0 - smoothstep(-30.0, 90.0, shd)) - 0.16 * (1.0 - smoothstep(-4.0, 14.0, shd));
  float inside = clamp(0.5 - sd / max(uFp, 0.6), 0.0, 1.0);
  if (inside <= 0.0) { outColor = vec4(wood, 1.0); return; }
  // uncoated paper: warm off-white, fibres, faint cockle
  vec3 paper = vec3(0.957, 0.937, 0.886);
  float fib = vnoise(q * 0.21) * 0.5 + vnoise(q * 0.9 + 9.0) * 0.3 + vnoise(q * vec2(2.6, 0.5) + 4.0) * 0.2;
  paper *= 0.982 + 0.03 * fib;
  paper *= 1.0 - 0.025 * smoothstep(0.0, 1.0, vnoise(q * 0.0022 + 3.0)) + 0.012 * (1.0 - q.y / SHEET.y);
  float dust = h21(q / 1.6 + 77.0);
  if (dust > 0.99993) paper *= 0.55;
  float trama = texture(uTrama, q / SHEET).r;
  vec3 col = paper;
  float a0 = printInk(0, uP0, q, trama, 0.0);
  float a1 = printInk(1, uP1, q, trama, 1.309);
  float a2 = printInk(2, uP2, q, trama, 0.262);
  float a3 = printInk(3, uP3, q, trama, 0.785);
  col *= mix(vec3(1.0), uInkC[0], a0 * 0.9);
  col *= mix(vec3(1.0), uInkC[1], a1 * 0.88);
  col *= mix(vec3(1.0), uInkC[2], a2 * 0.88);
  col *= mix(vec3(1.0), uInkC[3], a3 * 0.9);
  // edge of the sheet catches a little light
  col *= 1.0 - 0.04 * smoothstep(-3.0 * uFp - 2.0, 0.0, sd);
  outColor = vec4(mix(wood, col, inside), 1.0);
}`;
const VS_MAIN = `#version 300 es
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const VS_LAB = `#version 300 es
in vec2 aPos; in vec2 aUv; uniform vec2 uRes; out vec2 vUv;
void main() { vUv = aUv; gl_Position = vec4(aPos.x / uRes.x * 2.0 - 1.0, 1.0 - aPos.y / uRes.y * 2.0, 0.0, 1.0); }`;
const FS_LAB = `#version 300 es
precision mediump float; in vec2 vUv; uniform sampler2D uAtlas; out vec4 o;
void main() { o = texture(uAtlas, vUv); }`;

const main = program(VS_MAIN, FS_MAIN);
const lab = program(VS_LAB, FS_LAB);
const vaoMain = gl.createVertexArray();

function tex(filter = gl.LINEAR) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return t;
}
async function loadPlate(name) {
  const blob = await (await fetch(`print/${name}.webp`)).blob();
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const t = tex(gl.LINEAR_MIPMAP_LINEAR);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, bmp);
  gl.generateMipmap(gl.TEXTURE_2D);
  bmp.close?.();
  return t;
}

// ------------------------------------------------------------------ view state
let DPR = Math.min(window.devicePixelRatio || 1, 2);
let cw = 1, ch = 1;
const TABLE_ANGLE = -0.012;
const view = { z: 0.3, x: 0, y: 0 }; // z: device px per sheet px, (x,y): device position of sheet centre
let fitZ = 0.3, userMoved = false;
function fitView() {
  const m = 14 * DPR, top = 48 * DPR, bot = 64 * DPR;
  fitZ = Math.min((cw - 2 * m) / SW, (ch - top - bot) / SH);
  view.z = fitZ; view.x = cw / 2; view.y = top + (ch - top - bot) / 2;
}
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  cw = Math.round(innerWidth * DPR); ch = Math.round(innerHeight * DPR);
  canvas.width = cw; canvas.height = ch;
  allocLabelTarget();
  if (!userMoved) fitView(); else { fitZ = Math.min((cw - 28 * DPR) / SW, (ch - 112 * DPR) / SH); clampView(); }
  requestRender();
}
const ca = Math.cos(TABLE_ANGLE), sa = Math.sin(TABLE_ANGLE);
function toScreen(qx, qy, out) { const dx = (qx - SW / 2) * view.z, dy = (qy - SH / 2) * view.z; out[0] = view.x + ca * dx - sa * dy; out[1] = view.y + sa * dx + ca * dy; return out; }
function toSheet(sx, sy, out) { const dx = (sx - view.x) / view.z, dy = (sy - view.y) / view.z; out[0] = SW / 2 + ca * dx + sa * dy; out[1] = SH / 2 - sa * dx + ca * dy; return out; }
function clampView() {
  view.z = Math.min(Math.max(view.z, fitZ * 0.8), fitZ * 8);
  const hw = SW * view.z / 2, hh = SH * view.z / 2;
  const mx = Math.max(0, hw - cw / 2 + 60 * DPR), my = Math.max(0, hh - ch / 2 + 60 * DPR);
  view.x = Math.min(Math.max(view.x, cw / 2 - mx), cw / 2 + mx);
  view.y = Math.min(Math.max(view.y, ch / 2 - my), ch / 2 + my);
}

// ------------------------------------------------------------------ print parameters (re-rolled on reprint)
const P = { off: new Float32Array(8), rot: new Float32Array(4), gain: new Float32Array(4), edge: new Float32Array(8), phase: new Float32Array(4), pass: new Float32Array([1, 1, 1, 1]), seed: 0 };
function rollPrint(first) {
  for (let i = 0; i < 4; i++) {
    const a = Math.random() * Math.PI * 2, r = (i === 0 ? 1.5 : 3) + Math.random() * (i === 0 ? 2 : 5.5);
    P.off[i * 2] = Math.cos(a) * r; P.off[i * 2 + 1] = Math.sin(a) * r;
    P.rot[i] = (Math.random() - 0.5) * (i === 0 ? 0.0012 : 0.0042);
    P.gain[i] = 0.92 + Math.random() * 0.14;
    const e = Math.random() * Math.PI * 2, em = 0.1 + Math.random() * 0.16;
    P.edge[i * 2] = Math.cos(e) * em; P.edge[i * 2 + 1] = Math.sin(e) * em;
    P.phase[i] = Math.random() * 100;
  }
  if (first) { P.off.set([1.2, -0.8, -3.5, 2.4, 4.6, 3.1, -2.2, -4.8]); }
  P.seed = Math.floor(Math.random() * 900);
}

// ------------------------------------------------------------------ labels (screen-space ink layer)
let meta = null, labels = [], atlasTex = null, labFbo = null, labTex = null, labVao = null, labBuf = null, labData = null, labCount = 0;
let selected = null;
function buildAtlas() {
  const items = [];
  for (const p of meta.places) if (p.vis !== false) items.push({ kind: 'place', p, text: p.name.toUpperCase(), prio: p.kind === 'neighbourhood' ? 0.5 : p.prio, pink: false });
  for (const k of meta.peaks) items.push({ kind: 'peak', p: k, text: k.range ? k.name.toUpperCase() : `▲ ${k.name.toUpperCase()}`, prio: 2.5, pink: true });
  const c = document.createElement('canvas'), x = c.getContext('2d');
  const AW = 2048, RH = 60, FS = 40, PAD = 10;
  x.font = LABEL_FONT;
  let cx = 0, cy = RH; // first row reserved for the ring marker
  for (const it of items) {
    x.letterSpacing = '2px';
    const w = Math.ceil(x.measureText(it.text).width) + PAD * 2;
    if (cx + w > AW) { cx = 0; cy += RH; }
    it.ax = cx; it.ay = cy; it.aw = w; cx += w;
  }
  c.width = AW; c.height = cy + RH;
  x.font = LABEL_FONT; x.letterSpacing = '2px'; x.textBaseline = 'middle'; x.lineJoin = 'round';
  for (const it of items) {
    const tx = it.ax + PAD, ty = it.ay + RH / 2 + 2;
    x.strokeStyle = 'rgb(0,255,0)'; x.lineWidth = 10; x.strokeText(it.text, tx, ty);
    x.fillStyle = it.pink ? 'rgb(0,255,255)' : 'rgb(255,255,0)'; x.fillText(it.text, tx, ty);
  }
  // ring marker for the selected village
  x.strokeStyle = 'rgb(0,0,255)'; x.lineWidth = 6; x.beginPath(); x.arc(30, 30, 22, 0, Math.PI * 2); x.stroke();
  atlasTex = tex(gl.LINEAR);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
  for (const it of items) { it.u0 = it.ax / AW; it.u1 = (it.ax + it.aw) / AW; it.v0 = it.ay / c.height; it.v1 = (it.ay + RH) / c.height; it.ratio = it.aw / RH; }
  labels = items.sort((a, b) => b.prio - a.prio);
  labels.ringUV = [0, 0, 60 / AW, 60 / c.height];
  labData = new Float32Array((labels.length + 1) * 6 * 4);
  labVao = gl.createVertexArray(); gl.bindVertexArray(labVao);
  labBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, labBuf); gl.bufferData(gl.ARRAY_BUFFER, labData.byteLength, gl.DYNAMIC_DRAW);
  const aPos = gl.getAttribLocation(lab.p, 'aPos'), aUv = gl.getAttribLocation(lab.p, 'aUv');
  gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(aUv); gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 16, 8);
  gl.bindVertexArray(null);
}
function allocLabelTarget() {
  if (!labTex) { labTex = tex(gl.LINEAR); labFbo = gl.createFramebuffer(); }
  gl.bindTexture(gl.TEXTURE_2D, labTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cw, ch, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, labFbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, labTex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}
const placed = []; const tmp = [0, 0];
function layoutLabels() {
  let n = 0; placed.length = 0;
  const rel = view.z / fitZ;
  const grow = Math.min(1.55, 1 + 0.22 * Math.log2(Math.max(rel, 1)));
  const quad = (x0, y0, x1, y1, u0, v0, u1, v1) => {
    const d = labData, o = n * 24;
    d.set([x0, y0, u0, v0, x1, y0, u1, v0, x0, y1, u0, v1, x1, y0, u1, v0, x1, y1, u1, v1, x0, y1, u0, v1], o); n++;
  };
  const visibleNow = [];
  for (const it of labels) {
    const need = it.prio >= 2 ? 0 : it.prio >= 1 ? 3.3 : 5.2;
    if (rel < need) continue;
    const css = it.kind === 'peak' ? 8 : it.prio >= 4 ? 12.5 : it.prio >= 3 ? 10.5 : it.prio >= 2 ? 8.5 : 8;
    const hpx = (css * grow * DPR) * 60 / 40;
    const wpx = hpx * it.ratio;
    const hwS = wpx / 2 / view.z + 6, lx = Math.min(Math.max(it.p.x, 104 + hwS), SW - 104 - hwS);
    toScreen(lx, it.p.y, tmp);
    let x0 = tmp[0] - wpx / 2, y1 = tmp[1] + hpx * 0.18, y0 = y1 - hpx, x1 = x0 + wpx;
    if (it.kind === 'peak') { y0 -= hpx * 0.1; y1 -= hpx * 0.1; }
    if (x1 < 0 || x0 > cw || y1 < 0 || y0 > ch) continue;
    const pad = hpx * 0.12;
    let ok = true;
    for (const r of placed) if (x0 + pad < r[2] && x1 - pad > r[0] && y0 + pad * 1.5 < r[3] && y1 - pad * 1.5 > r[1]) { ok = false; break; }
    if (!ok) continue;
    placed.push([x0, y0, x1, y1]);
    quad(x0, y0, x1, y1, it.u0, it.v0, it.u1, it.v1);
    visibleNow.push(it);
  }
  if (selected) {
    toScreen(selected.p.x, selected.p.ay ?? selected.p.y, tmp);
    const r = Math.max(9 * DPR, 14 * view.z * Math.min(3, rel));
    const [u0, v0, u1, v1] = labels.ringUV;
    quad(tmp[0] - r, tmp[1] - r * 0.75, tmp[0] + r, tmp[1] + r * 0.75, u0, v0, u1, v1);
  }
  labCount = n;
  layoutLabels.visible = visibleNow;
}

// ------------------------------------------------------------------ render
let textures = null, needs = false;
const inv = new Float32Array(9), fwd = new Float32Array(9), inkC = new Float32Array(12);
INKS.forEach((k, i) => inkC.set(k.rgb, i * 3));
function draw() {
  layoutLabels();
  // label layer
  gl.bindFramebuffer(gl.FRAMEBUFFER, labFbo); gl.viewport(0, 0, cw, ch);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  if (labCount) {
    gl.useProgram(lab.p); gl.uniform2f(lab.u.uRes, cw, ch);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, atlasTex); gl.uniform1i(lab.u.uAtlas, 0);
    gl.bindVertexArray(labVao); gl.bindBuffer(gl.ARRAY_BUFFER, labBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, labData, 0, labCount * 24);
    gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArrays(gl.TRIANGLES, 0, labCount * 6);
    gl.disable(gl.BLEND); gl.bindVertexArray(null);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cw, ch);
  gl.useProgram(main.p);
  const z = view.z, u = main.u;
  // fwd: sheet -> device ; inv: device -> sheet (column-major mat3)
  fwd.set([ca * z, sa * z, 0, -sa * z, ca * z, 0, view.x - (ca * SW / 2 - sa * SH / 2) * z, view.y - (sa * SW / 2 + ca * SH / 2) * z, 1]);
  const iz = 1 / z;
  inv.set([ca * iz, -sa * iz, 0, sa * iz, ca * iz, 0, 0, 0, 1]);
  inv[6] = SW / 2 - (ca * view.x + sa * view.y) * iz; inv[7] = SH / 2 - (-sa * view.x + ca * view.y) * iz;
  gl.uniformMatrix3fv(u.uInv, false, inv); gl.uniformMatrix3fv(u.uFwd, false, fwd);
  gl.uniform2f(u.uRes, cw, ch); gl.uniform1f(u.uFp, iz);
  gl.uniform2fv(u.uOff, P.off); gl.uniform1fv(u.uRot, P.rot); gl.uniform1fv(u.uGain, P.gain); gl.uniform2fv(u.uEdge, P.edge);
  gl.uniform1fv(u.uPhase, P.phase); gl.uniform1fv(u.uPass, P.pass); gl.uniform3fv(u.uInkC, inkC); gl.uniform1f(u.uSeed, P.seed);
  gl.uniform1f(u.uLabOn, labCount ? 1 : 0);
  const units = [textures[0], textures[1], textures[2], textures[3], textures[4], labTex, textures[5]];
  ['uP0', 'uP1', 'uP2', 'uP3', 'uTrama', 'uLab', 'uBlue'].forEach((nm, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, units[i]); gl.uniform1i(u[nm], i); });
  gl.bindVertexArray(vaoMain); gl.drawArrays(gl.TRIANGLES, 0, 3);
}
function requestRender() { if (!needs) { needs = true; requestAnimationFrame(frame); } }
let anim = null, inertia = null, zoomAnim = null;
function frame(now) {
  needs = false;
  if (!textures) return;
  let more = false;
  if (inertia) {
    const dt = Math.min(48, now - (inertia.t || now)); inertia.t = now;
    view.x += inertia.vx * dt; view.y += inertia.vy * dt;
    const k = Math.pow(0.9935, dt); inertia.vx *= k; inertia.vy *= k;
    clampView();
    if (Math.hypot(inertia.vx, inertia.vy) < 0.01) inertia = null; else more = true;
    updateTip();
  }
  if (zoomAnim) {
    const t = Math.min(1, (now - zoomAnim.t0) / zoomAnim.dur), e = 1 - Math.pow(1 - t, 3);
    const z = zoomAnim.z0 * Math.pow(zoomAnim.z1 / zoomAnim.z0, e);
    setZoomAt(z, zoomAnim.px, zoomAnim.py, zoomAnim.qx, zoomAnim.qy);
    if (t < 1) more = true; else zoomAnim = null;
    updateTip();
  }
  if (anim) {
    const t = now - anim.t0;
    for (let i = 0; i < 4; i++) { const s = Math.min(1, Math.max(0, (t - i * anim.step) / anim.dur)); P.pass[i] = s * s * (3 - 2 * s); }
    if (t > 3 * anim.step + anim.dur) { P.pass.fill(1); const done = anim.done; anim = null; done?.(); } else more = true;
  }
  draw();
  if (more) requestRender();
}
function printRun(done) {
  if (reduced) { P.pass.fill(1); requestRender(); done?.(); return; }
  P.pass.fill(0); anim = { t0: performance.now(), dur: 620, step: 470, done }; requestRender();
}

// ------------------------------------------------------------------ gestures
const ptrs = new Map();
let gesture = null, lastTap = 0, lastTapPos = [0, 0], moved = 0, downT = 0;
function setZoomAt(z, px, py, qx, qy) {
  view.z = Math.min(Math.max(z, fitZ * 0.8), fitZ * 8);
  const dx = (qx - SW / 2) * view.z, dy = (qy - SH / 2) * view.z;
  view.x = px - (ca * dx - sa * dy); view.y = py - (sa * dx + ca * dy);
  clampView();
}
function zoomTo(z1, px, py) {
  const q = toSheet(px, py, [0, 0]);
  if (reduced) { setZoomAt(z1, px, py, q[0], q[1]); requestRender(); return; }
  zoomAnim = { z0: view.z, z1, px, py, qx: q[0], qy: q[1], t0: performance.now(), dur: 380 }; requestRender();
}
const pos = (e) => [e.clientX * DPR, e.clientY * DPR];
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, pos(e)); inertia = null; zoomAnim = null;
  if (ptrs.size === 1) { gesture = { type: 'pan', last: pos(e), vx: 0, vy: 0, t: performance.now() }; moved = 0; downT = performance.now(); }
  else if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    gesture = { type: 'pinch', d0: Math.hypot(a[0] - b[0], a[1] - b[1]), z0: view.z, q: toSheet(mid[0], mid[1], [0, 0]) };
    moved = 99;
  }
  canvas.classList.add('drag');
});
canvas.addEventListener('pointermove', (e) => {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.set(e.pointerId, pos(e));
  if (!gesture) return;
  if (gesture.type === 'pan' && ptrs.size === 1) {
    const p = pos(e), now = performance.now(), dt = Math.max(1, now - gesture.t);
    const dx = p[0] - gesture.last[0], dy = p[1] - gesture.last[1];
    moved += Math.hypot(dx, dy);
    if (moved > 6 * DPR) {
      view.x += dx; view.y += dy; clampView();
      gesture.vx = gesture.vx * 0.6 + (dx / dt) * 0.4; gesture.vy = gesture.vy * 0.6 + (dy / dt) * 0.4;
      userMoved = true; hideHint(); hideTip(); requestRender();
    }
    gesture.last = p; gesture.t = now;
  } else if (gesture.type === 'pinch' && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    setZoomAt(gesture.z0 * d / gesture.d0, mid[0], mid[1], gesture.q[0], gesture.q[1]);
    userMoved = true; hideHint(); updateTip(); requestRender();
  }
});
function endPtr(e) {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (gesture?.type === 'pan' && ptrs.size === 0) {
    const now = performance.now();
    if (moved <= 6 * DPR && now - downT < 400) onTap(pos(e), now);
    else if (now - gesture.t < 80 && !reduced) { inertia = { vx: gesture.vx, vy: gesture.vy, t: 0 }; requestRender(); }
    gesture = null;
  } else if (gesture?.type === 'pinch') {
    if (ptrs.size === 1) { const p = [...ptrs.values()][0]; gesture = { type: 'pan', last: p, vx: 0, vy: 0, t: performance.now() }; moved = 99; }
    else if (ptrs.size === 0) gesture = null;
  }
  if (!ptrs.size) canvas.classList.remove('drag');
}
canvas.addEventListener('pointerup', endPtr);
canvas.addEventListener('pointercancel', endPtr);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault(); inertia = null;
  const p = pos(e), q = toSheet(p[0], p[1], [0, 0]);
  const k = Math.exp(-(e.ctrlKey ? e.deltaY * 0.01 : e.deltaY * 0.0016));
  zoomAnim = null; setZoomAt(view.z * k, p[0], p[1], q[0], q[1]);
  userMoved = true; hideHint(); updateTip(); requestRender();
}, { passive: false });
for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault());
function onTap(p, now) {
  const dbl = now - lastTap < 320 && Math.hypot(p[0] - lastTapPos[0], p[1] - lastTapPos[1]) < 30 * DPR;
  lastTap = dbl ? 0 : now; lastTapPos = p;
  if (dbl) {
    clearTimeout(onTap.timer); hideTip();
    const z1 = view.z > fitZ * 5 ? fitZ : view.z * 2.4; userMoved = true; hideHint();
    zoomTo(z1, p[0], p[1]);
    return;
  }
  clearTimeout(onTap.timer);
  onTap.timer = setTimeout(() => pick(p), 260);
}

// ------------------------------------------------------------------ village tips
const tipEl = $('#tip');
function pick(p) {
  let best = null, bd = 26 * DPR;
  for (const it of layoutLabels.visible || []) {
    toScreen(it.p.x, it.p.ay ?? it.p.y, tmp);
    const d = Math.hypot(p[0] - tmp[0], p[1] - tmp[1]);
    toScreen(it.p.x, it.p.y, tmp);
    const d2 = Math.hypot(p[0] - tmp[0], (p[1] - tmp[1]) * 1.6);
    const dd = Math.min(d, d2);
    if (dd < bd) { bd = dd; best = it; }
  }
  if (!best) {
    // fall back to every village anchor (labels hidden by decluttering)
    for (const it of labels) { toScreen(it.p.x, it.p.ay ?? it.p.y, tmp); const d = Math.hypot(p[0] - tmp[0], p[1] - tmp[1]); if (d < bd * 0.8) { bd = d; best = it; } }
  }
  if (!best) { hideTip(); return; }
  selected = best;
  const it = best.p;
  tipEl.querySelector('b').textContent = best.kind === 'peak' ? it.name : it.name;
  const alt = it.alt ? `${String(it.alt).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} m` : '';
  tipEl.querySelector('i').textContent = best.kind === 'peak' ? `cim · ${alt}` : [alt, it.muni && it.muni !== it.name ? it.muni : ''].filter(Boolean).join(' · ');
  const desc = best.kind === 'peak' ? peakLine(it.name) : (it.desc || '').split(/(?<=\.)\s/)[0];
  tipEl.querySelector('span').textContent = desc;
  tipEl.hidden = false; tipEl.style.animation = 'none'; void tipEl.offsetWidth; tipEl.style.animation = '';
  updateTip(); requestRender();
}
function peakLine(n) {
  return ({ Puigmal: 'El gran cim arrodonit que tanca la vall per llevant.', Carlit: 'El sostre de la Cerdanya, entre estanys d\'alta muntanya.', 'Puigpedrós': 'Cim de pastures i tarteres sobre Meranges.', 'Tosa d\'Alp': 'La talaia de la serra del Moixeró, sobre Alp.', 'Cambra d\'Ase': 'Pic de neus sobre Eina i la Llaguna.', 'Tossa Plana de Lles': 'Llom ample i herbós damunt dels estanys de la Pera.', 'Serra del Cadí': 'La gran muralla de roca que tanca la vall pel sud.' })[n] || 'Cim del Pirineu.';
}
function updateTip() {
  if (!selected || tipEl.hidden) return;
  toScreen(selected.p.x, selected.p.ay ?? selected.p.y, tmp);
  let x = tmp[0] / DPR, y = tmp[1] / DPR - 6;
  x = Math.min(Math.max(x, 128), innerWidth - 128);
  y = Math.max(y, 150);
  tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px';
}
function hideTip() { if (!tipEl.hidden || selected) { tipEl.hidden = true; selected = null; requestRender(); } }
tipEl.addEventListener('pointerdown', (e) => { e.stopPropagation(); hideTip(); });
const hintEl = $('#hint');
function hideHint() { hintEl.classList.add('gone'); }

// ------------------------------------------------------------------ reprint
const btn = $('#reprint');
btn.addEventListener('click', () => {
  btn.disabled = true; hideTip(); rollPrint(false);
  printRun(() => { btn.disabled = false; });
});

// ------------------------------------------------------------------ boot
document.addEventListener('visibilitychange', () => { if (!document.hidden) requestRender(); });
addEventListener('resize', resize);
(async () => {
  const [m, ...tx] = await Promise.all([
    fetch('print/meta.json').then((r) => r.json()),
    loadPlate('groc'), loadPlate('verd'), loadPlate('blau'), loadPlate('rosa'),
  ]);
  const tr = await (async () => {
    const blob = await (await fetch('print/trama.webp')).blob();
    const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none' });
    const t = tex(gl.LINEAR); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, bmp); return t;
  })();
  const blue = await (async () => {
    const bmp = await createImageBitmap(await (await fetch('print/grano.png')).blob(), { colorSpaceConversion: 'none' });
    const t = tex(gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, bmp); return t;
  })();
  meta = m; textures = [...tx, tr, blue];
  buildAtlas();
  rollPrint(true);
  resize();
  $('#loading').classList.add('gone');
  const ready = () => { document.documentElement.dataset.ready = 'true'; btn.disabled = false; };
  if (new URLSearchParams(location.search).has('still')) { P.pass.fill(1); requestRender(); requestAnimationFrame(() => requestAnimationFrame(ready)); }
  else printRun(() => requestAnimationFrame(ready));
  setTimeout(hideHint, 9000);
  // tiny hook for automated screenshots: __riso.look(sheetX, sheetY, zoomRelativeToFit)
  window.__riso = { look(qx, qy, rel) { userMoved = true; view.z = fitZ * rel; const dx = (qx - SW / 2) * view.z, dy = (qy - SH / 2) * view.z; view.x = cw / 2 - (ca * dx - sa * dy); view.y = ch / 2 - (sa * dx + ca * dy); clampView(); requestRender(); } };
})();
