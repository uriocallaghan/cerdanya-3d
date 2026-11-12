// «Manuscrit» — a Book of Hours leaf whose miniature is the Cerdanya in summer.
// The leaf is painted offline with Canvas 2D (leaf.webp + mat.webp); here raw WebGL2 lights it:
// vellum with cockle and grain, raised burnished gold on gesso with tooled punches that flash
// as the phone tilts (or the mouse moves), shell gold that glitters, a candle-lit room reflected.
import { write, textWidth, metrics } from './pen.js';

const DPR = Math.min(2, window.devicePixelRatio || 1);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const glc = document.getElementById('gl');
const ov = document.getElementById('ov');
const octx = ov.getContext('2d');
const cap = document.getElementById('cap');
const tiltBtn = document.getElementById('tilt');

const gl = glc.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
if (!gl) { document.getElementById('load').textContent = 'Aquest full necessita WebGL2.'; throw new Error('no webgl2'); }

// ------------------------------------------------------------------ shaders
const VS = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;

const FS = `#version 300 es
precision highp float;
uniform sampler2D uAlb, uMat;
uniform vec2 uRes, uLeaf, uTilt, uLight;
uniform vec3 uView;     // device px per leaf px, offset x, offset y (device px)
uniform float uFlick;
out vec4 o;

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 7.1; a *= .5; } return s; }

// the vellum is never flat: a slow cockle (height in leaf px)
float cockle(vec2 lp){ vec2 q = lp / uLeaf.x * 6.2831;
  return sin(q.x * 1.3 + sin(q.y * .9) * 1.4) * 9. + sin(q.y * 1.7 + q.x * .6 + 1.) * 8. + sin(q.x * 3.1 - q.y * 2.3 + 2.) * 3.5 + sin(q.y * 4.3 + q.x * 1.1) * 2.; }

// the room reflected in the burnished gold: dark panelled walls, a warm ceiling, a bright
// mullioned window up to the right and two candle flames to the left
const vec3 WD = vec3(-.26, .2, .945);
vec3 env(vec3 r, float rough){
  float up = r.z;
  vec3 c = mix(vec3(.025, .014, .008), vec3(.15, .092, .045), smoothstep(-.3, .55, up));
  c = mix(c, vec3(.6, .45, .25), smoothstep(.6 - rough * .3, .985, up));
  vec3 wd = normalize(WD);
  float d = dot(r, wd);
  float w = smoothstep(.962 - rough * .25, .984, d);
  vec3 wx = normalize(cross(wd, vec3(0., 0., 1.))), wy = cross(wx, wd);
  vec2 q = vec2(dot(r, wx), dot(r, wy));
  float mull = max(smoothstep(.014, .0, abs(q.x)), smoothstep(.014, .0, abs(q.y + .05))) * (1. - rough);
  c += vec3(3.4, 3.1, 2.6) * w * (1. - mull * .9);
  vec3 c1 = normalize(vec3(.34, .22, .91)), c2 = normalize(vec3(.22, -.3, .93));
  float sp = mix(5000., 300., rough);
  c += vec3(10., 6., 2.2) * (pow(max(dot(r, c1), 0.), sp) + pow(max(dot(r, c2), 0.), sp)) * uFlick;
  c += vec3(.5, .3, .12) * (pow(max(dot(r, c1), 0.), 40.) + pow(max(dot(r, c2), 0.), 40.)) * uFlick;
  return c;
}

vec3 aces(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }

void main(){
  vec2 frag = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 lp = (frag - uView.yz) / uView.x;            // leaf px
  vec2 uv = lp / uLeaf;
  float lod = max(0., log2(1. / uView.x));
  float st = exp2(lod);                              // leaf px per step at this lod

  // the eye (camera) hovers above the middle of the screen; tilting moves it
  vec2 sc = (uRes * .5 - uView.yz) / uView.x;          // leaf px under the screen centre
  float span = max(uRes.x, uRes.y) / uView.x;           // leaf px across the screen
  vec3 cam = vec3(sc.x + uTilt.x * span * .55, -(sc.y + uTilt.y * span * .55), span * 1.25);
  vec3 P = vec3(lp.x, -lp.y, 0.);
  vec3 V = normalize(cam - P);
  // candle: a warm point light near the page, also moved by the tilt
  vec3 Lp = vec3(uLight.x, -uLight.y, uLeaf.x * .75);
  vec3 toL = Lp - P;
  float dist2 = dot(toL.xy, toL.xy) / (uLeaf.y * uLeaf.y);
  vec3 Lc = vec3(1.0, .82, .6) * uFlick * (.72 / (1. + dist2 * 1.8));
  vec3 L = normalize(toL);
  vec3 Hh = normalize(L + V);
  // daylight from the window: directional, a little cooler
  vec3 Wd = normalize(vec3(.45, .35, .82)); vec3 Wc = vec3(.36, .36, .34);
  vec3 Hw = normalize(Wd + V);

  vec4 a = textureLod(uAlb, uv, lod);
  bool inLeaf = all(greaterThanEqual(uv, vec2(0))) && all(lessThanEqual(uv, vec2(1)));
  float alpha = inLeaf ? a.a : 0.;

  // ---- desk: dark walnut, lit by the same candle, with the leaf's soft shadow
  vec2 so = vec2(-(uLight.x - uLeaf.x * .5) * .03 + 10., 26.) ;
  vec2 suv = (lp - so) / uLeaf;
  vec2 bo = vec2(34.) / uLeaf;
  float sh = .25 * (textureLod(uAlb, suv + bo * vec2(1, 1), 5.).a + textureLod(uAlb, suv + bo * vec2(-1, 1), 5.).a
                  + textureLod(uAlb, suv + bo * vec2(1, -1), 5.).a + textureLod(uAlb, suv + bo * vec2(-1, -1), 5.).a);
  vec2 sq = abs(suv - .5); sh *= 1. - smoothstep(.5, .56, max(sq.x, sq.y));
  float grain = vnoise(vec2(lp.x * .0035, lp.y * .045)) * .45 + vnoise(vec2(lp.x * .008, lp.y * .12) + 3.) * .35 + vnoise(vec2(lp.x * .02, lp.y * .4)) * .2;
  vec3 wood = mix(vec3(.035, .018, .009), vec3(.11, .055, .024), grain);
  wood *= .5 + .8 * Lc.r;
  wood *= 1. - sh * .62;
  // the room falls into shadow toward the edges of the view
  vec2 vq = frag / uRes - .5; wood *= 1. - dot(vq, vq) * .9;
  // a velvet sheen at grazing light
  vec3 col = wood;

  if (alpha > .002) {
    vec3 m = textureLod(uMat, uv, lod).rgb;
    float hC = m.g;
    float hR = textureLod(uMat, uv + vec2(st, 0.) / uLeaf, lod).g;
    float hD = textureLod(uMat, uv + vec2(0., st) / uLeaf, lod).g;
    float HS = 4.2;
    vec2 dh = vec2(hR - hC, hD - hC) * HS / st;
    // cockle slope
    float c0 = cockle(lp), cx = cockle(lp + vec2(14., 0.)), cy = cockle(lp + vec2(0., 14.));
    vec2 dc = vec2(cx - c0, cy - c0) / 14.;
    // micro-grain of the skin
    float g0 = vnoise(lp * .9), gx = vnoise(lp * .9 + vec2(.6, 0.)), gy = vnoise(lp * .9 + vec2(0., .6));
    vec2 dg = vec2(gx - g0, gy - g0) * .12 * (1. - smoothstep(1., 3., st));
    vec2 slope = dh + dc + dg;
    vec3 n = normalize(vec3(-slope.x, slope.y, 1.));

    vec3 alb = a.rgb;
    float ndl = max(dot(n, L), 0.), ndw = max(dot(n, Wd), 0.);
    vec3 amb = vec3(.12, .108, .095);
    vec3 vel = alb * (amb + Lc * ndl + Wc * ndw);
    // a little sheen on the skin and on the gum-bound paint
    vel += (Lc * pow(max(dot(n, Hh), 0.), 20.) + Wc * pow(max(dot(n, Hw), 0.), 20.)) * .035;

    // burnished gold on gesso: a mirror, with faint burnishing streaks
    vec2 bq = lp * vec2(.35, 2.2);
    vec3 ng = normalize(n + vec3(vnoise(bq) - .5, vnoise(bq + 9.) - .5, 0.) * .05);
    vec3 F0 = vec3(1., .72, .29);
    vec3 R = reflect(-V, ng);
    float fres = pow(1. - max(dot(ng, V), 0.), 5.);
    vec3 F = F0 + (1. - F0) * fres;
    vec3 gcol = F * env(R, 0.) + F0 * Lc * pow(max(dot(ng, Hh), 0.), 400.) * 9. + F0 * (Lc * ndl + Wc * ndw) * .06;
    // shell gold: powdered, glittering
    vec2 cell = floor(lp * 1.3);
    float gl = hash(cell + 1.3);
    vec3 nS = normalize(n + vec3(hash(cell) - .5, hash(cell + 3.7) - .5, 0.) * 1.3);
    vec3 RS = reflect(-V, nS);
    vec3 scol = F0 * (env(RS, .55) * .5 + (Lc * ndl + Wc * ndw) * .32) + F0 * Lc * pow(max(dot(nS, Hh), 0.), 60.) * 2. * step(.5, gl);

    float gold = m.r, shell = m.b * (1. - gold);
    col = mix(vel, scol, shell);
    col = mix(col, gcol, gold);
    // leaf edge: a hair of shadow so the skin reads as a sheet lying on the desk
    float edge = smoothstep(.0, .5, alpha);
    col = mix(wood * (1. - .5), col, edge);
  }
  col *= 1.06;
  // soft knee: diffuse colours stay true, gold flashes roll off
  vec3 kn = .78 + .22 * (1. - exp(-(col - .78) / .22));
  col = mix(col, kn, step(.78, col));
  col = pow(col, vec3(1. / 2.2));
  // fine film grain so flat areas don't band
  col += (hash(frag + fract(uFlick * 13.)) - .5) / 255.;
  o = vec4(col, 1.);
}`;

function sh(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
const prog = gl.createProgram();
gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
gl.bindAttribLocation(prog, 0, 'p'); gl.linkProgram(prog);
if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
gl.useProgram(prog);
const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
const U = {}; for (const n of ['uAlb', 'uMat', 'uRes', 'uLeaf', 'uTilt', 'uLight', 'uView', 'uFlick']) U[n] = gl.getUniformLocation(prog, n);

async function bitmap(url) {
  const r = await fetch(url); if (!r.ok) throw new Error(url);
  return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}
function texture(unit, img, srgb) {
  const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

// ------------------------------------------------------------------ state
let LW = 1800, LH = 2700, PL = [], MINI = null;
let vw = 0, vh = 0;
const view = { s: 0.2, x: 0, y: 0 }; // css px per leaf px; offset in css px
let fitS = 0.2;
const tilt = { x: 0, y: 0, tx: 0, ty: 0 };
let lastInput = -1e9, flick = 1, dirty = true, ovDirty = true, ready = false;
let selected = null;

function resize() {
  vw = window.innerWidth; vh = window.innerHeight;
  glc.width = Math.round(vw * DPR); glc.height = Math.round(vh * DPR);
  ov.width = Math.round(vw * DPR); ov.height = Math.round(vh * DPR);
  const top = 50, pad = 6;
  fitS = Math.min((vw - pad * 2) / LW, (vh - top - 18) / LH);
  dirty = ovDirty = true;
}
function home() {
  view.s = fitS;
  view.x = (vw - LW * view.s) / 2;
  const top = 52;
  view.y = Math.max(top, (vh - LH * view.s) / 2 + 8);
  dirty = ovDirty = true;
}
function clampView() {
  view.s = Math.min(Math.max(view.s, fitS * 0.85), 2.4);
  const w = LW * view.s, h = LH * view.s, m = 60;
  if (w < vw) view.x = Math.min(Math.max(view.x, -w * 0.25), vw - w * 0.75);
  else view.x = Math.min(Math.max(view.x, vw - w - m), m);
  if (h < vh) view.y = Math.min(Math.max(view.y, -h * 0.2), vh - h * 0.8);
  else view.y = Math.min(Math.max(view.y, vh - h - m), m + 40);
}
function zoomAt(f, cx, cy) {
  const s0 = view.s; let s1 = Math.min(Math.max(s0 * f, fitS * 0.85), 2.4); f = s1 / s0;
  view.x = cx - (cx - view.x) * f; view.y = cy - (cy - view.y) * f; view.s = s1;
  clampView(); dirty = ovDirty = true;
}

// smooth animated zoom (double tap)
let anim = null;
function animateTo(s, cx, cy) {
  const s0 = view.s, x0 = view.x, y0 = view.y;
  const f = s / s0; const x1 = cx - (cx - x0) * f, y1 = cy - (cy - y0) * f;
  anim = { t0: performance.now(), d: reduced ? 1 : 360, s0, x0, y0, s1: s, x1, y1 };
}

// ------------------------------------------------------------------ input: gestures
const pts = new Map();
let pan = null, pinch = null, vel = { x: 0, y: 0 }, inertia = false, lastTap = null;
glc.addEventListener('pointerdown', (e) => {
  glc.setPointerCapture(e.pointerId);
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now() });
  inertia = false; anim = null;
  if (pts.size === 1) { pan = { x: e.clientX, y: e.clientY, t: performance.now() }; vel = { x: 0, y: 0 }; }
  if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; pan = null; }
});
glc.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse' && !pts.size) { // the mouse moves the candle
    tilt.tx = (e.clientX / vw) * 2 - 1; tilt.ty = (e.clientY / vh) * 2 - 1; lastInput = performance.now(); return;
  }
  const p = pts.get(e.pointerId); if (!p) return;
  p.x = e.clientX; p.y = e.clientY;
  if (pts.size === 1 && pan) {
    const now = performance.now(), dx = e.clientX - pan.x, dy = e.clientY - pan.y, dt = Math.max(1, now - pan.t);
    view.x += dx; view.y += dy; clampView();
    vel.x = vel.x * 0.6 + (dx / dt) * 16 * 0.4; vel.y = vel.y * 0.6 + (dy / dt) * 16 * 0.4;
    pan = { x: e.clientX, y: e.clientY, t: now }; dirty = ovDirty = true;
  } else if (pts.size === 2 && pinch) {
    const [a, b] = [...pts.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    view.x += cx - pinch.cx; view.y += cy - pinch.cy;
    zoomAt(d / pinch.d, cx, cy);
    pinch = { d, cx, cy };
  }
});
function up(e) {
  const p = pts.get(e.pointerId); if (!p) return;
  pts.delete(e.pointerId);
  const moved = Math.hypot(p.x - p.x0, p.y - p.y0), dur = performance.now() - p.t0;
  if (pts.size === 0) {
    if (moved < 9 && dur < 350 && !pinch) tap(p.x, p.y, e.pointerType);
    else if (pan && Math.hypot(vel.x, vel.y) > 0.8 && !reduced) inertia = true;
    pan = null; pinch = null;
  } else if (pts.size === 1) { const [q] = [...pts.values()]; pan = { x: q.x, y: q.y, t: performance.now() }; pinch = null; vel = { x: 0, y: 0 }; }
}
glc.addEventListener('pointerup', up);
glc.addEventListener('pointercancel', up);
glc.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), e.clientX, e.clientY); }, { passive: false });
glc.addEventListener('dblclick', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());

function tap(x, y, type) {
  const now = performance.now();
  if (lastTap && now - lastTap.t < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 40) {
    lastTap = null;
    const target = view.s < fitS * 2.6 ? Math.min(2.4, view.s * 2.4) : fitS;
    if (target === fitS) { const s0 = view.s; animateTo(fitS, x, y); anim.x1 = (vw - LW * fitS) / 2; anim.y1 = Math.max(52, (vh - LH * fitS) / 2 + 8); }
    else animateTo(target, x, y);
    return;
  }
  lastTap = { t: now, x, y };
  select(hit(x, y));
}

// ------------------------------------------------------------------ tilt (device orientation)
let base = null, orientOn = false;
function onOrient(e) {
  if (e.beta == null) return;
  let b = e.beta, g = e.gamma;
  const ang = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
  if (ang === 90) [b, g] = [-g, b]; else if (ang === -90 || ang === 270) [b, g] = [g, -b];
  if (!base) base = { b, g };
  // the neutral pose slowly follows how the phone is held
  base.b += (b - base.b) * 0.006; base.g += (g - base.g) * 0.006;
  tilt.tx = Math.max(-1, Math.min(1, (g - base.g) / 22));
  tilt.ty = Math.max(-1, Math.min(1, (b - base.b) / 22));
  lastInput = performance.now(); orientOn = true;
}
function startOrient() { window.addEventListener('deviceorientation', onOrient); }
const needsPerm = typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function';
if (matchMedia('(pointer: coarse)').matches) {
  if (needsPerm) tiltBtn.hidden = false; else startOrient();
}
tiltBtn.addEventListener('click', async () => {
  try { const r = await DeviceOrientationEvent.requestPermission(); if (r === 'granted') startOrient(); } catch { /* ignore */ }
  tiltBtn.hidden = true;
});

// ------------------------------------------------------------------ banderoles (village names)
const sprites = new Map();
function nibFor(p) {
  const k = Math.min(1, Math.max(0, (view.s - fitS) / (fitS * 4)));
  const base = (DPR >= 2 ? 1.05 : 1.45) + k * 1.05;
  return Math.round((base + (p.p >= 3 ? 0.28 : p.p === 2 ? 0.04 : -0.1)) * 10) / 10;
}
function sprite(p, nib) {
  const key = p.name + '|' + nib;
  let s = sprites.get(key); if (s) return s;
  const tw = textWidth(p.name, nib);
  const padX = nib * 3.2, hgt = nib * (metrics.X + 3.6), curl = nib * 3.4;
  const w = tw + padX * 2 + curl * 2, h = hgt + nib * 3;
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * DPR); c.height = Math.ceil(h * DPR);
  const x = c.getContext('2d'); x.scale(DPR, DPR);
  const y0 = nib * 1.2, x0 = curl, x1 = w - curl, wave = nib * 0.9;
  // rolled ends (behind)
  x.fillStyle = '#d9c8a2'; x.strokeStyle = 'rgba(60,35,20,.85)'; x.lineWidth = Math.max(0.7, nib * 0.35);
  for (const side of [0, 1]) {
    const ex = side ? x1 : x0, dir = side ? 1 : -1;
    x.beginPath(); x.moveTo(ex, y0 + wave * (side ? -0.4 : 0.4) + nib * 1.2);
    x.lineTo(ex + dir * curl, y0 + hgt * 0.2 + nib * 1.2);
    x.lineTo(ex + dir * curl * 0.55, y0 + hgt * 0.62 + nib * 1.2);
    x.lineTo(ex + dir * curl, y0 + hgt + nib * 1.2);
    x.lineTo(ex, y0 + hgt + nib * 1.2);
    x.closePath(); x.fill(); x.stroke();
  }
  // the band itself, gently waving
  x.beginPath();
  x.moveTo(x0, y0 + wave * 0.4);
  x.bezierCurveTo(x0 + (x1 - x0) * 0.33, y0 - wave, x0 + (x1 - x0) * 0.66, y0 + wave, x1, y0 - wave * 0.4);
  x.lineTo(x1, y0 + hgt - wave * 0.4);
  x.bezierCurveTo(x0 + (x1 - x0) * 0.66, y0 + hgt + wave, x0 + (x1 - x0) * 0.33, y0 + hgt - wave, x0, y0 + hgt + wave * 0.4);
  x.closePath();
  const g = x.createLinearGradient(0, y0, 0, y0 + hgt); g.addColorStop(0, '#fffaf0'); g.addColorStop(0.6, '#f6ecd4'); g.addColorStop(1, '#e2d1ac');
  x.fillStyle = g; x.fill(); x.stroke();
  write(x, p.name, x0 + padX, y0 + hgt * 0.5 + (metrics.X * nib) / 2 + nib * 0.1, nib, { color: p.p >= 3 ? '#b3261c' : p.p === 2 ? '#1f45a8' : '#3a2516', seed: p.name.length });
  s = { c, w, h, ax: w / 2, ay: h };
  sprites.set(key, s); if (sprites.size > 600) sprites.delete(sprites.keys().next().value);
  return s;
}
let placed = [];
function drawOverlay() {
  octx.setTransform(DPR, 0, 0, DPR, 0, 0);
  octx.clearRect(0, 0, vw, vh);
  placed = [];
  if (!PL.length) return;
  const zoom = view.s / fitS;
  const minP = zoom > 3.2 ? 1 : 2;
  const cand = PL.filter((p) => p.v && p.p >= minP).map((p) => ({ p, sx: p.x * view.s + view.x, sy: p.y * view.s + view.y }))
    .filter((c) => c.sx > -60 && c.sx < vw + 60 && c.sy > -20 && c.sy < vh + 80)
    .sort((a, b) => b.p.p - a.p.p || a.p.y - b.p.y);
  const rects = [];
  for (const c of cand) {
    const nib = nibFor(c.p), s = sprite(c.p, nib);
    const lift = 3 + nib * 3 + (c.p.name === 'Puigcerdà' ? 60 * view.s : c.p.p >= 3 ? 24 * view.s : 12 * view.s);
    const r = { x: c.sx - s.w / 2, y: c.sy - lift - s.h, w: s.w, h: s.h };
    if (rects.some((q) => r.x < q.x + q.w + 2 && r.x + r.w + 2 > q.x && r.y < q.y + q.h + 1 && r.y + r.h + 1 > q.y)) continue;
    rects.push(r);
    placed.push({ ...c, r });
  }
  for (const c of placed) {
    const s = sprite(c.p, nibFor(c.p));
    // hairline tether from the scroll to the place
    if (s.h > 13) { octx.strokeStyle = 'rgba(50,30,18,.7)'; octx.lineWidth = 0.7; octx.beginPath(); octx.moveTo(c.sx, c.r.y + c.r.h - 2); octx.lineTo(c.sx, c.sy - 2); octx.stroke(); }
    octx.drawImage(s.c, c.r.x, c.r.y, s.w, s.h);
  }
  if (selected) {
    const sx = selected.x * view.s + view.x, sy = selected.y * view.s + view.y;
    const r = 7 + view.s * 6;
    octx.lineWidth = 2.2; octx.strokeStyle = '#f2cf6a'; octx.beginPath(); octx.arc(sx, sy - 3, r, 0, Math.PI * 2); octx.stroke();
    octx.lineWidth = 0.9; octx.strokeStyle = '#7a4b10'; octx.beginPath(); octx.arc(sx, sy - 3, r + 1.8, 0, Math.PI * 2); octx.stroke();
    placeCaption(sx, sy - 3 - r);
  }
}
function hit(x, y) {
  for (const c of placed) if (x >= c.r.x - 4 && x <= c.r.x + c.r.w + 4 && y >= c.r.y - 4 && y <= c.r.y + c.r.h + 4) return c.p;
  let best = null, bd = 26;
  for (const p of PL) { if (!p.v) continue; const d = Math.hypot(p.x * view.s + view.x - x, p.y * view.s + view.y - y); if (d < bd) { bd = d; best = p; } }
  return best;
}

// ------------------------------------------------------------------ caption (gold-ringed rubric)
const capName = cap.querySelector('.cap-name'), capAlt = cap.querySelector('.cap-alt'), capDesc = cap.querySelector('.cap-desc');
function select(p) {
  selected = p; ovDirty = true;
  if (!p) { cap.hidden = true; return; }
  const nib = 3.6, tw = textWidth(p.name, nib), h = nib * (metrics.X + metrics.A * 0 + 4.4);
  capName.width = Math.ceil((tw + 4) * DPR); capName.height = Math.ceil((h + nib * 2.2) * DPR);
  capName.style.width = tw + 4 + 'px'; capName.style.height = h + nib * 2.2 + 'px';
  const x = capName.getContext('2d'); x.setTransform(DPR, 0, 0, DPR, 0, 0);
  write(x, p.name, 2, nib * (metrics.A + 0.4), nib, { color: '#b3261c', seed: 7 });
  capAlt.textContent = (p.alt ? `${Math.round(p.alt).toLocaleString('ca')} m d'altitud` : '') + (p.m && p.m !== p.name ? ` · ${p.m}` : '');
  capDesc.textContent = p.d || '';
  cap.hidden = false;
}
function placeCaption(sx, sy) {
  const r = { width: cap.offsetWidth, height: cap.offsetHeight };
  let x = sx - r.width / 2, y = sy - r.height - 14;
  if (y < 56) y = sy + 34;
  x = Math.max(12, Math.min(vw - r.width - 12, x));
  y = Math.max(56, Math.min(vh - r.height - 12, y));
  cap.style.left = x + 'px'; cap.style.top = y + 'px';
}

// ------------------------------------------------------------------ title in the book hand
function drawTitle() {
  const t = document.getElementById('title');
  const nib = 3.0, tw = textWidth('Manuscrit', nib), h = nib * 8.4;
  t.width = Math.ceil((tw + 6) * DPR); t.height = Math.ceil(h * DPR);
  t.style.width = tw + 6 + 'px'; t.style.height = h + 'px';
  const x = t.getContext('2d'); x.setTransform(DPR, 0, 0, DPR, 0, 0);
  const g = x.createLinearGradient(0, 0, tw, h); g.addColorStop(0, '#f6dc8e'); g.addColorStop(0.5, '#d2a043'); g.addColorStop(1, '#f3d48a');
  write(x, 'Manuscrit', 3, nib * 6.2, nib, { color: g, seed: 11 });
}

// ------------------------------------------------------------------ loop
let raf = 0, tPrev = performance.now(), frameN = 0;
function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(50, now - tPrev); tPrev = now;
  if (anim) {
    const t = Math.min(1, (now - anim.t0) / anim.d), e = 1 - Math.pow(1 - t, 3);
    view.s = anim.s0 + (anim.s1 - anim.s0) * e; view.x = anim.x0 + (anim.x1 - anim.x0) * e; view.y = anim.y0 + (anim.y1 - anim.y0) * e;
    if (t >= 1) { anim = null; clampView(); }
    dirty = ovDirty = true;
  }
  if (inertia) {
    view.x += vel.x * dt / 16; view.y += vel.y * dt / 16; clampView();
    const k = Math.pow(0.92, dt / 16); vel.x *= k; vel.y *= k;
    if (Math.hypot(vel.x, vel.y) < 0.05) inertia = false;
    dirty = ovDirty = true;
  }
  // idle: the candle drifts so the gold keeps glinting
  const idle = now - lastInput > 3500 && !qTilt;
  if (idle && !reduced) {
    const t = now / 1000;
    tilt.tx = Math.sin(t * 0.37) * 0.55 + Math.sin(t * 0.13) * 0.2;
    tilt.ty = Math.sin(t * 0.29 + 1.3) * 0.45;
  }
  const k = 1 - Math.pow(0.0015, dt / 1000);
  const ox = tilt.x, oy = tilt.y;
  tilt.x += (tilt.tx - tilt.x) * k; tilt.y += (tilt.ty - tilt.y) * k;
  if (Math.abs(tilt.x - ox) + Math.abs(tilt.y - oy) > 1e-4) dirty = true;
  if (!reduced) { const f = 1 + Math.sin(now * 0.011) * 0.012 + Math.sin(now * 0.037) * 0.01; if (Math.abs(f - flick) > 0.002) { flick = f; dirty = true; } }
  // idle animation at half rate to spare batteries
  frameN++;
  if (dirty && (!idle || frameN % 2 === 0 || ovDirty || !ready)) render();
  if (ovDirty) { drawOverlay(); ovDirty = false; }
  if (!ready && texReady) { ready = true; requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; document.getElementById('load').classList.add('done'); }); }
}
let texReady = false;
function render() {
  dirty = false;
  if (!texReady) return;
  gl.viewport(0, 0, glc.width, glc.height);
  gl.uniform2f(U.uRes, glc.width, glc.height);
  gl.uniform2f(U.uLeaf, LW, LH);
  gl.uniform3f(U.uView, view.s * DPR, view.x * DPR, view.y * DPR);
  gl.uniform2f(U.uTilt, tilt.x, tilt.y);
  gl.uniform2f(U.uLight, LW * (0.32 + tilt.x * 0.45), LH * (0.3 + tilt.y * 0.32));
  gl.uniform1f(U.uFlick, flick);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (!raf) { tPrev = performance.now(); dirty = true; raf = requestAnimationFrame(frame); } });
window.addEventListener('resize', () => { const s = view.s / fitS; resize(); view.s = fitS * s; clampView(); if (s <= 1.01) home(); });

// ------------------------------------------------------------------ boot
// debug/screenshot hooks: ?tilt=x,y freezes the light; ?at=leafX,leafY,zoom frames a spot
const Q = new URLSearchParams(location.search);
const qTilt = Q.get('tilt') ? Q.get('tilt').split(',').map(Number) : null;
if (qTilt) { tilt.x = tilt.tx = qTilt[0]; tilt.y = tilt.ty = qTilt[1]; lastInput = 1e12; }
function applyAt() {
  const at = Q.get('at'); if (!at) return;
  const [ax, ay, z] = at.split(',').map(Number);
  view.s = fitS * z; view.x = vw / 2 - ax * view.s; view.y = vh / 2 - ay * view.s; dirty = ovDirty = true;
}
resize(); home(); drawTitle();
window.__ms = { view, place: (n) => { const p = PL.find((q) => q.name === n); return p && [p.x * view.s + view.x, p.y * view.s + view.y]; } };
raf = requestAnimationFrame(frame);
(async () => {
  const [alb, mat, places] = await Promise.all([bitmap('./leaf.webp'), bitmap('./mat.webp'), fetch('./places.json').then((r) => r.json())]);
  LW = places.W; LH = places.H; PL = places.places; MINI = places.mini;
  texture(0, alb, true); texture(1, mat, false);
  gl.uniform1i(U.uAlb, 0); gl.uniform1i(U.uMat, 1);
  resize(); home(); applyAt();
  texReady = true; dirty = ovDirty = true;
})().catch((e) => { document.getElementById('load').textContent = 'No s\'ha pogut obrir el full.'; console.error(e); });
