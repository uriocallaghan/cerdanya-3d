// «Multiplà» — a multiplane-camera opening shot of the Cerdanya.
// Glass sheets painted in gouache (four baked from the real DEM view from above the Tosa d'Alp,
// three painted at load) hang at their true distances in a rig; the camera trucks down through
// them. Raw WebGL2: premultiplied planes, real perspective, mip-based depth of field, crepuscular
// rays through the boughs, drifting mist, birds between the sheets.
import { paintClouds, paintMist, paintBranches } from './paint.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#gl');
const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: true, powerPreference: 'high-performance' });
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (!gl) { $('#fallback').hidden = false; throw new Error('no webgl2'); }

const scene = await fetch('scene.json').then((r) => r.json());
const HERO = scene.hero; // { w, h, f, cx, cy }
const KM = 1 / 1000;

// ------------------------------------------------------------------ GL helpers
function shader(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
function program(vs, fs) {
  const p = gl.createProgram(); gl.attachShader(p, shader(gl.VERTEX_SHADER, vs)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
  return { p, u };
}
function texture(src, { repeat = false } = {}) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const ext = gl.getExtension('EXT_texture_filter_anisotropic'); if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  return { t, w: src.width, h: src.height };
}
function loadImage(url) { return new Promise((res, rej) => { const im = new Image(); im.decoding = 'async'; im.onload = () => res(im); im.onerror = rej; im.src = url; }); }

const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
const vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

// planes: a rectangle in the rig (km): corners from hero-pixel extents at distance D
const VS_PLANE = `#version 300 es
layout(location=0) in vec2 a;
uniform vec4 uRect;   // x0,y0,x1,y1 in rig km (y up)
uniform float uD;     // plane distance
uniform vec4 uCam;    // cam x,y,z, yaw
uniform vec4 uProj;   // Fs, W, H, oy (px)
out vec2 vUv;
void main(){
  vUv = vec2(a.x, a.y);
  vec3 p = vec3(mix(uRect.x, uRect.z, a.x), mix(uRect.y, uRect.w, a.y), uD) - uCam.xyz;
  float c = cos(uCam.w), s = sin(uCam.w);
  vec3 q = vec3(c*p.x - s*p.z, p.y, s*p.x + c*p.z);
  gl_Position = vec4(q.x * uProj.x * 2.0 / uProj.y, (q.y * uProj.x - uProj.w * q.z) * 2.0 / uProj.z, 0.5 * q.z, q.z);
}`;
const FS_PLANE = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform vec2 uTexSize; uniform float uBlur; uniform float uAlpha;
uniform vec4 uUv;      // uv offset/scale: u0, v0, du, dv  (v flipped: rows top→bottom)
uniform vec4 uTint;    // rgb, k  (haze / light grade)
uniform float uMask;   // 1 = output alpha only (ray occluders)
void main(){
  vec2 uv = vec2(uUv.x + vUv.x * uUv.z, uUv.y + (1.0 - vUv.y) * uUv.w);
  vec2 px = uv * uTexSize;
  float auto_ = log2(max(1e-4, max(length(dFdx(px)), length(dFdy(px)))));
  float l = max(auto_, uBlur);
  vec4 c;
  if (uBlur < 0.4) c = texture(uTex, uv);
  else {
    vec2 e = exp2(l) / uTexSize * 0.75;
    c = 0.25 * (textureLod(uTex, uv + vec2(e.x, 0.35*e.y), l) + textureLod(uTex, uv - vec2(e.x, 0.35*e.y), l)
              + textureLod(uTex, uv + vec2(-0.35*e.x, e.y), l) + textureLod(uTex, uv + vec2(0.35*e.x, -e.y), l));
  }
  c.rgb = mix(c.rgb, uTint.rgb * c.a, uTint.a);
  c *= uAlpha;
  o = uMask > 0.5 ? vec4(c.a) : c;
}`;
const VS_FULL = `#version 300 es
layout(location=0) in vec2 a; out vec2 vP;
void main(){ vP = a; gl_Position = vec4(a * 2.0 - 1.0, 0.0, 1.0); }`;
const FS_SKY = `#version 300 es
precision highp float;
in vec2 vP; out vec4 o;
uniform vec4 uProj; uniform float uYaw; uniform vec3 uSun; uniform float uTime;
void main(){
  vec2 px = vec2((vP.x - 0.5) * uProj.y, (vP.y - 0.5) * uProj.z + uProj.w);
  vec3 d = normalize(vec3(px / uProj.x, 1.0));
  float c = cos(uYaw), s = sin(uYaw);
  d = vec3(c*d.x + s*d.z, d.y, -s*d.x + c*d.z);
  // rig axis is pitched 15 degrees down: world elevation
  float p = -0.2618;
  float el = d.y * cos(p) + d.z * sin(p);
  float t = clamp(el / 0.55, 0.0, 1.0);
  vec3 zen = vec3(0.235, 0.545, 0.88), mid = vec3(0.50, 0.73, 0.93), hor = vec3(0.90, 0.94, 0.93);
  vec3 col = mix(hor, mid, smoothstep(0.0, 0.32, t));
  col = mix(col, zen, smoothstep(0.25, 1.0, t));
  // warm glow at the horizon and around the sun
  col += vec3(0.10, 0.07, 0.0) * exp(-max(el, 0.0) * 14.0);
  float sd = max(dot(d, uSun), 0.0);
  col += vec3(1.0, 0.86, 0.55) * (pow(sd, 18.0) * 0.55 + pow(sd, 220.0) * 0.9);
  col = mix(col, vec3(1.0, 0.98, 0.9), smoothstep(0.9993, 0.9998, sd));
  o = vec4(col, 1.0);
}`;
const FS_RAYS = `#version 300 es
precision highp float;
in vec2 vP; out vec4 o;
uniform sampler2D uOcc; uniform vec2 uSunUv; uniform float uDecay;
void main(){
  vec2 dir = (uSunUv - vP); float L = length(dir);
  vec2 st = dir / 28.0;
  vec2 p = vP; float acc = 0.0, w = 1.0, tot = 0.0;
  for (int i = 0; i < 28; i++) {
    p += st;
    vec2 q = clamp(p, vec2(0.0), vec2(1.0));
    float occ = texture(uOcc, q).r;
    float lit = (p.x < 0.0 || p.x > 1.0 || p.y > 1.0) ? 1.0 : 1.0 - occ;
    acc += lit * w; tot += w; w *= uDecay;
  }
  float r = acc / tot;
  float here = texture(uOcc, vP).r;
  o = vec4(r, here, 0.0, 1.0);
}`;
const FS_POST = `#version 300 es
precision highp float;
in vec2 vP; out vec4 o;
uniform sampler2D uRays; uniform float uRay; uniform float uMist; uniform float uTime; uniform vec2 uRes; uniform vec2 uSunUv;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec2 r = texture(uRays, vP).rg;
  // shafts: light that reached this pixel, strongest where the scene is occluded (falls across things)
  vec2 dv = (vP - uSunUv) * vec2(uRes.x / uRes.y, 1.0);
  float dist = length(dv);
  float fall = exp(-dist * 2.3);
  // painted light beams fanning from the sun, broken by whatever stands in the way
  float ang = atan(dv.y, dv.x);
  float beam = pow(0.5 + 0.5 * sin(ang * 21.0 + 2.0 * sin(ang * 6.0) + uTime * 0.03), 4.0) * smoothstep(0.1, 0.5, dist) * exp(-dist * 0.75);
  vec3 add = vec3(1.0, 0.85, 0.58) * (r.x * (1.0 - 0.6 * r.y) * fall + beam * r.x * 0.42) * uRay;
  // glass vignette + gentle grain of the painted cels
  vec2 q = vP - 0.5; q.x *= uRes.x / uRes.y;
  float vig = smoothstep(0.35, 1.05, length(q * vec2(0.85, 1.0)));
  float gr = (h(floor(vP * uRes) + fract(uTime) * 91.0) - 0.5) * 0.035;
  // mist veil when passing through the cloud sheet
  vec3 mistC = vec3(0.93, 0.95, 1.0) * uMist;
  o = vec4(add + mistC + vec3(gr), uMist + vig * 0.28);
}`;
const FS_BIRD = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform float uFlap; uniform float uAlpha; uniform vec3 uCol;
void main(){
  vec2 p = vUv * 2.0 - 1.0; float ax = abs(p.x);
  float yc = (0.9 * ax - 0.55 * ax * ax) * uFlap - 0.08 + 0.25 * ax * ax * (1.0 - uFlap);
  float th = 0.15 * pow(max(0.0, 1.0 - ax), 0.8) + 0.025;
  float wing = smoothstep(th, th - 0.06, abs(p.y - yc)) * step(ax, 0.98);
  float body = smoothstep(0.16, 0.1, length(p * vec2(1.8, 2.6) - vec2(0.0, -0.1)));
  float a = max(wing, body) * uAlpha;
  o = vec4(uCol * a, a);
}`;

const P = program(VS_PLANE, FS_PLANE), SKY = program(VS_FULL, FS_SKY), RAYS = program(VS_FULL, FS_RAYS), POST = program(VS_FULL, FS_POST), BIRD = program(VS_PLANE, FS_BIRD);

// ------------------------------------------------------------------ sizing
let W = 0, H = 0, dpr = 1, Fs = 1, OY = 0, portrait = true;
let occFbo = null, rayFbo = null;
function makeTarget(w, h) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { t, f, w, h };
}
function resize() {
  const cw = innerWidth, ch = innerHeight;
  dpr = Math.min(2, devicePixelRatio || 1);
  if (cw * ch * dpr * dpr > 2.6e6) dpr = Math.max(1, Math.sqrt(2.6e6 / (cw * ch)));
  W = Math.round(cw * dpr); H = Math.round(ch * dpr);
  canvas.width = W; canvas.height = H;
  portrait = ch > cw;
  // field of view: portrait shows ~40° across, landscape ~74°; the shot is never wider than the painting
  Fs = Math.max((W / 2) / Math.tan((39 * Math.PI) / 180), (H / 2) / Math.tan((38 * Math.PI) / 180));
  // landscape: look a little higher so the sky and the cumulus keep their share
  OY = portrait ? 0 : H * Math.min(0.2, 0.2 * (W / H - 0.9));
  const rw = Math.max(64, Math.round(W / 4)), rh = Math.max(64, Math.round(H / 4));
  occFbo = makeTarget(rw, rh); rayFbo = makeTarget(rw, rh);
}
resize();

// ------------------------------------------------------------------ planes
const heroRect = (u0, v0, u1, v1, D) => [((u0 - HERO.cx) / HERO.f) * D, (-(v1 - HERO.cy) / HERO.f) * D, ((u1 - HERO.cx) / HERO.f) * D, (-(v0 - HERO.cy) / HERO.f) * D];
// the visible hero-pixel window at the start of the shot
function startWindow(margin = 1) {
  const hw = ((W / 2) / Fs) * HERO.f * margin, hh = ((H / 2) / Fs) * HERO.f * margin, oy = (OY / Fs) * HERO.f;
  return { u0: HERO.cx - hw, u1: HERO.cx + hw, v0: HERO.cy - hh - oy, v1: HERO.cy + hh - oy };
}

const planes = [];
const baked = await Promise.all(scene.planes.map((p) => loadImage(p.file)));
scene.planes.forEach((p, i) => {
  const img = baked[i];
  planes.push({ id: p.id, D: p.D * KM, tex: texture(img), hu0: 0, hu1: HERO.w, hv0: p.top, hv1: p.top + p.rows, uv: [0, 0, 1, 1], alpha: 1, tint: [0, 0, 0, 0] });
});
const byId = (id) => planes.find((p) => p.id === id);

let branches, mist, clouds, mistTex, haze;
function paintRuntimePlanes() {
  // cumulus sheet, far behind the range
  const Dc = 46;
  const cw = 2048, chh = 1024;
  const cu0 = -260, cu1 = HERO.w + 260, cv0 = -420, cv1 = 640; // hero px
  const sx = cw / (cu1 - cu0), sy = chh / (cv1 - cv0);
  const win = startWindow();
  const cl = [];
  // towering cumulus: one big tower in the visible sky, others along the range
  const base = (560 - cv0) * sy;
  const centreU = (HERO.cx - cu0) * sx;
  const skyTop = Math.max(-380, win.v0 + 40);
  const tall = Math.min(Math.max((560 - skyTop) * sy * 0.7, chh * 0.36), chh * 0.8);
  cl.push({ x: centreU - (win.u1 - win.u0) * sx * 0.2, base, width: tall * 0.75, height: tall });
  cl.push({ x: centreU + (win.u1 - win.u0) * sx * 0.3, base: base - 10, width: tall * 0.5, height: tall * 0.55 });
  for (const k of [-0.75, -0.45, 0.62, 0.9]) cl.push({ x: centreU + k * cw * 0.5, base, width: tall * 0.5, height: tall * (0.45 + Math.abs(k) * 0.2) });
  const ccv = paintClouds(cw, chh, cl, 5);
  if (clouds) gl.deleteTexture(clouds.tex.t);
  clouds = { id: 'clouds', D: Dc, tex: texture(ccv), hu0: cu0, hu1: cu1, hv0: cv0, hv1: cv1, uv: [0, 0, 1, 1], alpha: 1, tint: [0.78, 0.86, 0.96, 0.08] };
  // mist sheet (tiled horizontally, drifts)
  if (!mistTex) mistTex = texture(paintMist(1024, 256), { repeat: true });
  const w2 = startWindow(1.6);
  mist = { id: 'mist', D: 0.78, tex: mistTex, hu0: w2.u0, hu1: w2.u1, hv0: HERO.cy + 40, hv1: HERO.cy + (w2.v1 - HERO.cy) * 0.75, uv: [0, 0, 1.3, 1], alpha: 0.85, tint: [0, 0, 0, 0] };
  haze = { id: 'haze', D: 10.6, tex: mistTex, hu0: -200, hu1: HERO.w + 200, hv0: 660, hv1: 880, uv: [0.3, 0, 2.2, 1], alpha: 0.3, tint: [0.86, 0.92, 1.0, 0.25] };
  // foreground boughs + wildflowers framing the start window
  const w3 = startWindow(1.12);
  const asp = (w3.u1 - w3.u0) / (w3.v1 - w3.v0); const bw = asp >= 1 ? 1800 : Math.round(1800 * asp), bh = asp >= 1 ? Math.round(1800 / asp) : 1800;
  const fr = { x0: bw * 0.06, x1: bw * 0.94, y0: bh * 0.06, y1: bh * 0.94 };
  if (branches) gl.deleteTexture(branches.tex.t);
  const bcv = paintBranches(bw, bh, fr, portrait);
  branches = { id: 'branches', D: 0.22, tex: texture(bcv), hu0: w3.u0, hu1: w3.u1, hv0: w3.v0, hv1: w3.v1, uv: [0, 0, 1, 1], alpha: 1, tint: [0, 0, 0, 0] };
}
paintRuntimePlanes();

// ------------------------------------------------------------------ the shot: camera path
// keyframes [s, x, y, z (km), focus plane distance (km), aperture(px)]
const D3 = byId('p3').D, D4 = byId('p4').D, D5 = byId('p5').D;
const PU = scene.labels.find((l) => l.name === 'Puigcerdà');
const puX = ((PU.u - HERO.cx) / HERO.f) * D5, puY = (-(PU.v - HERO.cy) / HERO.f) * D5;
const KEYS = [
  [0.0, 0, 0, 0, D3 * 1.6, 1.3],
  [0.18, 0.0, -0.01, 0.2, D3 * 1.5, 2],
  [0.36, 0.01, -0.04, 0.62, D3, 2.2],
  [0.55, 0.04, -0.1, 1.15, D3, 2.2],
  [0.75, puX * 0.25, puY * 0.15 - 0.2, 3.6, D5, 2.4],
  [1.0, puX * 0.62, puY * 0.45 - 0.3, 8.4, D5, 2.8],
];
const ease = (t) => t * t * (3 - 2 * t);
function pathAt(s) {
  s = Math.min(1, Math.max(0, s));
  let k = 0; while (k < KEYS.length - 2 && s > KEYS[k + 1][0]) k++;
  const a = KEYS[k], b = KEYS[k + 1]; const t = (s - a[0]) / (b[0] - a[0]);
  const e = ease(t);
  // Catmull-Rom-ish for position (smooth velocity), eased for focus
  const p = (i) => { const k0 = KEYS[Math.max(0, k - 1)], k3 = KEYS[Math.min(KEYS.length - 1, k + 2)]; const p0 = k0[i], p1 = a[i], p2 = b[i], p3 = k3[i]; const tt = t, t2 = tt * tt, t3 = t2 * tt; return 0.5 * (2 * p1 + (-p0 + p2) * tt + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3); };
  // log-space interpolation of the truck distance feels like a steady dolly
  return { x: p(1), y: p(2), z: p(3), focus: a[4] + (b[4] - a[4]) * e, ap: a[5] + (b[5] - a[5]) * e };
}

// ------------------------------------------------------------------ state & input
const state = { s: 0, target: 0, vel: 0, yaw: 0, yawT: 0, freeX: 0, freeY: 0, freeTX: 0, freeTY: 0, free: false, t0: performance.now(), intro: !reduced, dragging: false };
const clampS = (v) => Math.min(1, Math.max(0, v));
const maxYaw = () => Math.max(0, (46 - (Math.atan((W / 2) / Fs) * 180) / Math.PI)) * Math.PI / 180;
let lastX = 0, lastY = 0, lastT = 0, downX = 0, downY = 0, moved = 0;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId); state.dragging = true; state.intro = false;
  lastX = downX = e.clientX; lastY = downY = e.clientY; lastT = performance.now(); moved = 0; state.vel = 0; wake();
});
canvas.addEventListener('pointermove', (e) => {
  if (state.free && e.pointerType === 'mouse') { state.freeTX = (e.clientX / innerWidth - 0.5) * 2; state.freeTY = (e.clientY / innerHeight - 0.5) * 2; wake(); }
  if (!state.dragging) return;
  const dx = e.clientX - lastX, dy = e.clientY - lastY, now = performance.now();
  moved += Math.abs(dx) + Math.abs(dy);
  const ds = -dy / (innerHeight * 1.5);
  state.target = clampS(state.target + ds);
  state.vel = ds / Math.max(8, now - lastT);
  const my = maxYaw(); state.yawT = Math.min(my, Math.max(-my, state.yawT - (dx / innerWidth) * 0.5));
  lastX = e.clientX; lastY = e.clientY; lastT = now; wake();
  hideCard();
});
const up = (e) => {
  if (!state.dragging) return; state.dragging = false;
  if (moved < 8) tapAt(e.clientX, e.clientY);
  else if (!reduced) state.target = clampS(state.target + state.vel * 260);
  wake();
};
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
addEventListener('wheel', (e) => { e.preventDefault(); state.intro = false; state.target = clampS(state.target + e.deltaY / 2600); hideCard(); wake(); }, { passive: false });
addEventListener('keydown', (e) => {
  const k = { ArrowDown: 0.05, ArrowUp: -0.05, PageDown: 0.15, PageUp: -0.15, ' ': 0.1, Home: -1, End: 1 }[e.key];
  if (k !== undefined) { state.intro = false; state.target = clampS(state.target + k); wake(); e.preventDefault(); }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { const my = maxYaw(); state.yawT = Math.min(my, Math.max(-my, state.yawT + (e.key === 'ArrowLeft' ? 0.05 : -0.05))); wake(); }
});
addEventListener('resize', () => { resize(); paintRuntimePlanes(); wake(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });

// free mode: tilt the phone (after permission) or move the mouse → a living painting
const freeBtn = $('#free');
freeBtn.addEventListener('click', async () => {
  if (!state.free && typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
    try { await DeviceOrientationEvent.requestPermission(); } catch { /* mouse only */ }
  }
  state.free = !state.free; freeBtn.setAttribute('aria-pressed', String(state.free));
  if (!state.free) { state.freeTX = 0; state.freeTY = 0; }
  wake();
});
let tilt0 = null;
addEventListener('deviceorientation', (e) => {
  if (!state.free || e.beta == null) return;
  if (!tilt0) tilt0 = { b: e.beta, g: e.gamma };
  state.freeTX = Math.max(-1, Math.min(1, (e.gamma - tilt0.g) / 18));
  state.freeTY = Math.max(-1, Math.min(1, (e.beta - tilt0.b) / 18));
  wake();
});

// ------------------------------------------------------------------ labels
const labelsEl = $('#labels');
const LBL = scene.labels.filter((l) => l.priority >= 1).map((l) => {
  const el = document.createElement('button'); el.className = `lbl p${l.priority}`; el.type = 'button';
  el.innerHTML = `<span>${l.name}</span>`; el.tabIndex = -1;
  el.addEventListener('click', (ev) => { ev.stopPropagation(); showCard(l); });
  labelsEl.appendChild(el);
  return { l, el, on: false, x: 0, y: 0, w: l.name.length * (l.priority >= 3 ? 8.2 : 6.6) + 14, D: byId(l.plane).D };
});
function project(X, Y, Z, cam) {
  const px = X - cam.x, py = Y - cam.y, pz = Z - cam.z; const c = Math.cos(cam.yaw), s = Math.sin(cam.yaw);
  const qx = c * px - s * pz, qz = s * px + c * pz; if (qz <= 0.02) return null;
  return [(qx * Fs) / qz / dpr + innerWidth / 2, innerHeight / 2 - ((py * Fs) / qz - OY) / dpr, qz];
}
function updateLabels(cam, s) {
  const boxes = [];
  const minPr = s < 0.12 ? 9 : s < 0.32 ? 3 : s < 0.62 ? 2 : 1;
  const order = LBL.slice().sort((a, b) => b.l.priority - a.l.priority || a.l.dist - b.l.dist);
  for (const L of order) {
    let show = L.l.priority >= minPr;
    let p = null;
    if (show) {
      const D = L.D; p = project(((L.l.u - HERO.cx) / HERO.f) * D, (-(L.l.v - HERO.cy) / HERO.f) * D, D, cam);
      if (!p || p[2] < 0.35) show = false;
      else {
        const pl = byId(L.l.plane); if (pl.blurNow > 1.15 || pl.alphaNow < 0.5) show = false;
        const x = p[0], y = p[1] - 6, w = L.w, h = 18;
        if (x - w / 2 < 6 || x + w / 2 > innerWidth - 18 || y < 70 || y > innerHeight - 30) show = false;
        else for (const b of boxes) if (Math.abs(b[0] - x) < (b[2] + w) / 2 && Math.abs(b[1] - y) < (b[3] + h) / 2) { show = false; break; }
        if (show) boxes.push([x, y, w, h]);
      }
    }
    if (show) { L.el.style.transform = `translate3d(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px,0)`; L.x = p[0]; L.y = p[1]; }
    if (show !== L.on) { L.on = show; L.el.classList.toggle('on', show); }
  }
}
const card = $('#card');
function showCard(l) {
  const alt = l.altitude ? `${l.altKnown ? '' : '≈ '}${Math.round(l.altitude).toLocaleString('ca')} m` : '';
  const d0 = l.description || ''; const m0 = d0.match(/^.*?[.!?](\s|$)/); const first = m0 ? m0[0].trim() : d0;
  card.innerHTML = `<h2>${l.name}</h2><p class="meta">${alt}${l.municipality && l.municipality !== l.name ? ` · ${l.municipality}` : ''}</p><p>${first}</p>`;
  card.hidden = false; requestAnimationFrame(() => card.classList.add('on'));
}
function hideCard() { if (!card.hidden) { card.classList.remove('on'); setTimeout(() => { if (!card.classList.contains('on')) card.hidden = true; }, 250); } }
function tapAt(x, y) {
  let best = null, bd = 34;
  for (const L of LBL) { if (!L.on) continue; const d = Math.hypot(L.x - x, L.y - 8 - y); if (d < bd) { bd = d; best = L; } }
  if (best) showCard(best.l); else hideCard();
}
card.addEventListener('click', hideCard);

// ------------------------------------------------------------------ birds between the sheets
const birds = Array.from({ length: 6 }, (_, i) => ({ D: [0.5, 0.62, 1.0, 1.15, 2.4, 2.6][i], ph: i * 1.7, sp: 0.6 + (i % 3) * 0.17, y: [0.03, 0.05, 0.0, 0.02, 0.12, 0.15][i], dir: i < 2 || i === 4 ? 1 : -1, span: [0.008, 0.009, 0.016, 0.015, 0.032, 0.03][i] }));

// ------------------------------------------------------------------ render
const titleEl = $('#title'), hintEl = $('#hint'), railDot = $('#rail i');
let raf = 0, lastFrame = 0, idleSince = performance.now();
function wake() { idleSince = performance.now(); if (!raf) raf = requestAnimationFrame(frame); }
function drawPlane(pl, cam, opts) {
  const d = pl.D - cam.z; if (d < 0.015) return;
  const r = heroRect(pl.hu0, pl.hv0, pl.hu1, pl.hv1, pl.D);
  gl.uniform4f(P.u.uRect, r[0], r[1], r[2], r[3]); gl.uniform1f(P.u.uD, pl.D);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, pl.tex.t);
  gl.uniform2f(P.u.uTexSize, pl.tex.w, pl.tex.h);
  gl.uniform4f(P.u.uUv, pl.uv[0], pl.uv[1], pl.uv[2], pl.uv[3]);
  gl.uniform4f(P.u.uTint, pl.tint[0], pl.tint[1], pl.tint[2], pl.tint[3]);
  gl.uniform1f(P.u.uBlur, opts.mask ? Math.max(0, pl.blurNow - 1) : pl.blurNow);
  gl.uniform1f(P.u.uAlpha, pl.alphaNow);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}
function frame(now) {
  raf = 0;
  if (document.hidden) return;
  const dt = Math.min(0.05, (now - (lastFrame || now)) / 1000); lastFrame = now;
  const time = (now - state.t0) / 1000;
  // intro: a slow push-in while the title card fades up
  if (state.intro) { state.target = Math.min(0.045, time / 90); if (time > 4.2) { state.intro = false; document.documentElement.dataset.ready = 'true'; } }
  const k = reduced ? 1 : 1 - Math.exp(-dt * 3.2);
  state.s += (state.target - state.s) * k;
  state.yaw += (state.yawT - state.yaw) * k;
  state.freeX += (state.freeTX - state.freeX) * (1 - Math.exp(-dt * 5)); state.freeY += (state.freeTY - state.freeY) * (1 - Math.exp(-dt * 5));
  const pth = pathAt(state.s);
  const fr = 0.03 + pth.z * 0.012;
  const cam = { x: pth.x + state.freeX * fr, y: pth.y - state.freeY * fr * 0.7, z: pth.z, yaw: state.yaw };
  // ---- per-plane depth of field (mip level) and fades
  const all = [clouds, byId('p6'), haze, byId('p5'), byId('p4'), byId('p3'), mist, branches];
  const pxPerHero = Fs / HERO.f;
  for (const pl of all) {
    const d = pl.D - cam.z;
    pl.alphaNow = pl.id === 'mist' ? pl.alpha * Math.min(1, Math.max(0, (d - 0.02) / 0.12)) : pl.id === 'branches' ? Math.min(1, Math.max(0, (d - 0.02) / 0.05)) : pl.id === 'p4' || pl.id === 'p3' ? Math.min(1, Math.max(0, (d - 0.12) / (pl.D * 0.18))) : pl.alpha;
    if (d <= 0.015) { pl.blurNow = 0; continue; }
    const fd = Math.max(0.05, pth.focus - cam.z);
    const coc = Math.min(pl.id === 'branches' ? 3.5 : 4.5, pth.ap * Math.abs(1 - fd / Math.max(0.01, d))) * dpr; // px on screen
    const mag = pxPerHero * (pl.D / d) * ((pl.hu1 - pl.hu0) / pl.tex.w); // screen px per texel
    pl.blurNow = Math.min(pl.id === 'branches' ? 1.4 : 1.7, Math.max(0, Math.log2(Math.max(1e-3, coc / mag))));
  }
  // ---- occluders for crepuscular rays (quarter res)
  const rayAmt = 0.45 * Math.max(0, 1 - state.s / 0.32) + 0.2;
  const sunDir = [-0.38, 0.6, 0.7]; { const l = Math.hypot(...sunDir); sunDir[0] /= l; sunDir[1] /= l; sunDir[2] /= l; }
  // sun direction into rig (pitched) coordinates for the sky shader: world→rig undo 15° pitch
  const pc = Math.cos(-0.2618), ps = Math.sin(-0.2618);
  const sunRig = [sunDir[0], sunDir[1] * pc - sunDir[2] * ps, sunDir[1] * ps + sunDir[2] * pc];
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
  const sv = [cy * sunRig[0] - sy * sunRig[2], sunRig[1], sy * sunRig[0] + cy * sunRig[2]];
  const sunUv = [0.5 + (sv[0] / sv[2]) * Fs / W, 0.5 + ((sv[1] / sv[2]) * Fs - OY) / H];

  gl.bindVertexArray(vao);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.useProgram(P.p);
  gl.uniform4f(P.u.uCam, cam.x, cam.y, cam.z, cam.yaw);
  if (rayAmt > 0.02) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, occFbo.f); gl.viewport(0, 0, occFbo.w, occFbo.h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform4f(P.u.uProj, Fs * (occFbo.w / W), occFbo.w, occFbo.h, OY * (occFbo.h / H)); gl.uniform1f(P.u.uMask, 1);
    for (const pl of [clouds, branches]) drawPlane(pl, cam, { mask: true });
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, rayFbo.f); gl.viewport(0, 0, rayFbo.w, rayFbo.h);
    gl.useProgram(RAYS.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, occFbo.t);
    gl.uniform1i(RAYS.u.uOcc, 0); gl.uniform2f(RAYS.u.uSunUv, sunUv[0], sunUv[1]); gl.uniform1f(RAYS.u.uDecay, 0.965);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
  }
  // ---- main pass
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
  gl.disable(gl.BLEND);
  gl.useProgram(SKY.p);
  gl.uniform4f(SKY.u.uProj, Fs, W, H, OY); gl.uniform1f(SKY.u.uYaw, cam.yaw); gl.uniform3f(SKY.u.uSun, sunRig[0], sunRig[1], sunRig[2]);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.enable(gl.BLEND);
  gl.useProgram(P.p);
  gl.uniform4f(P.u.uCam, cam.x, cam.y, cam.z, cam.yaw); gl.uniform4f(P.u.uProj, Fs, W, H, OY); gl.uniform1f(P.u.uMask, 0);
  // drifting sheets
  const drift = reduced ? 0 : time;
  mist.uv[0] = drift * 0.004; haze.uv[0] = 0.3 + drift * 0.0015;
  clouds.uv[0] = 0;
  drawPlane(clouds, cam, {}); drawPlane(byId('p6'), cam, {}); drawPlane(haze, cam, {}); drawPlane(byId('p5'), cam, {});
  drawBirds(cam, time, (b) => b.D > 3.2);
  drawPlane(byId('p4'), cam, {});
  drawBirds(cam, time, (b) => b.D > 1.43 && b.D <= 3.2);
  drawPlane(byId('p3'), cam, {});
  drawBirds(cam, time, (b) => b.D <= 1.43 && b.D > 0.78);
  drawPlane(mist, cam, {});
  drawBirds(cam, time, (b) => b.D <= 0.78);
  drawPlane(branches, cam, {});
  // ---- rays, mist veil, vignette, grain
  const dm = mist.D - cam.z; const veil = reduced ? 0 : 0.22 * Math.exp(-((dm / 0.08) ** 2));
  gl.useProgram(POST.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, rayFbo.t);
  gl.uniform1i(POST.u.uRays, 0); gl.uniform1f(POST.u.uRay, rayAmt); gl.uniform1f(POST.u.uMist, veil);
  gl.uniform1f(POST.u.uTime, reduced ? 0 : time); gl.uniform2f(POST.u.uRes, W, H); gl.uniform2f(POST.u.uSunUv, sunUv[0], sunUv[1]);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  // ---- overlay chrome
  updateLabels(cam, state.s);
  const tt = state.intro ? Math.min(1, Math.max(0, (time - 0.5) / 1.6)) : 1;
  const tf = 1 - Math.min(1, Math.max(0, (state.s - 0.05) / 0.07));
  titleEl.style.opacity = String(tt * tf);
  hintEl.style.opacity = String((state.intro ? Math.min(1, Math.max(0, (time - 2.2) / 1.2)) : 1) * (1 - Math.min(1, state.s / 0.06)));
  railDot.style.transform = `translateY(${(state.s * 100).toFixed(2)}%)`;

  const moving = state.dragging || state.intro || Math.abs(state.target - state.s) > 1e-4 || Math.abs(state.yawT - state.yaw) > 1e-4 || Math.abs(state.freeTX - state.freeX) > 1e-3 || Math.abs(state.freeTY - state.freeY) > 1e-3;
  if (moving) raf = requestAnimationFrame(frame);
  else if (!reduced && now - idleSince < 60000) setTimeout(() => { if (!raf) raf = requestAnimationFrame(frame); }, 1000 / 24); // birds & mist live on at film rate, then the projector rests
  if (!document.documentElement.dataset.ready && reduced) document.documentElement.dataset.ready = 'true';
}
function drawBirds(cam, time, filter) {
  gl.useProgram(BIRD.p);
  gl.uniform4f(BIRD.u.uCam, cam.x, cam.y, cam.z, cam.yaw); gl.uniform4f(BIRD.u.uProj, Fs, W, H, OY);
  for (const b of birds) {
    if (!filter(b)) continue; const d = b.D - cam.z; if (d < 0.05) continue;
    const half = (W / 2 / Fs) * b.D * 1.3;
    const ph = ((time * b.sp * 0.018 + b.ph * 0.13) % 1);
    const x = b.dir * (ph * 2 - 1) * half, y = b.y * b.D * 0.4 + Math.sin(time * 0.4 + b.ph) * b.span;
    gl.uniform4f(BIRD.u.uRect, x - b.span, y - b.span * 0.5, x + b.span, y + b.span * 0.5); gl.uniform1f(BIRD.u.uD, b.D);
    gl.uniform1f(BIRD.u.uFlap, Math.sin(time * (5 + b.sp * 3) + b.ph) * 0.75 + 0.35);
    const haze = Math.min(1, b.D / 7);
    gl.uniform3f(BIRD.u.uCol, 0.22 + haze * 0.4, 0.24 + haze * 0.45, 0.33 + haze * 0.5);
    gl.uniform1f(BIRD.u.uAlpha, Math.min(1, Math.max(0, (d - 0.12) / 0.2)) * (1 - Math.min(0.6, Math.max(0, (Math.abs(x) / half - 0.85) * 4))));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  gl.useProgram(P.p);
}
document.documentElement.classList.add('go');
wake();
if (!state.intro) setTimeout(() => { document.documentElement.dataset.ready = 'true'; }, 300);
// test hook: jump the camera to a point of the shot (used by screenshots)
window.__goto = (s, yaw = 0) => { state.intro = false; state.target = state.s = clampS(s); state.yawT = state.yaw = yaw; document.documentElement.dataset.ready = 'true'; wake(); };
