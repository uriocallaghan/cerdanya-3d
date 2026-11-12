// «Blocs» — a voxel Cerdanya. Raw WebGL2, orthographic dimetric camera, no libraries.
import { loadWorld, buildClouds, SUN } from './mon.js';

const qs = new URLSearchParams(location.search);
const num = (k) => (qs.has(k) ? Number(qs.get(k)) : undefined);
const stage = document.getElementById('stage'), canvas = document.getElementById('gl'), labelsEl = document.getElementById('labels');
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance' });
if (!gl) { document.body.insertAdjacentHTML('beforeend', '<p style="position:fixed;inset:auto 0 40% 0;text-align:center;color:#fff;font:600 16px system-ui">Aquest navegador no té WebGL2.</p>'); document.documentElement.dataset.ready = 'true'; throw new Error('no webgl2'); }

const ELEV = Math.PI / 6, SIN_E = Math.sin(ELEV), COS_E = Math.cos(ELEV); // 30° → the 2:1 dimetric of pixel-art worlds
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- shaders
const compile = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src); return s; };
const program = (vs, fs, attribs) => { const p = gl.createProgram(); gl.attachShader(p, compile(gl.VERTEX_SHADER, vs)); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs)); attribs.forEach((a, i) => gl.bindAttribLocation(p, i, a)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[name] = gl.getUniformLocation(p, name); } return { p, u }; };

const COMMON = `
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`;
const TERRAIN_VS = `#version 300 es
in vec3 aPos; in vec2 aNM; in vec4 aCol;
uniform mat4 uMVP;
out vec3 vCol; out float vAO; out vec3 vW; flat out int vN; flat out int vMat;
void main(){ vec3 p = aPos / 32.0; vW = p; vCol = aCol.rgb; vAO = aCol.a; vN = int(aNM.x + .5); vMat = int(aNM.y + .5); gl_Position = uMVP * vec4(p, 1.0); }`;
const TERRAIN_FS = `#version 300 es
precision highp float;
in vec3 vCol; in float vAO; in vec3 vW; flat in int vN; flat in int vMat;
uniform vec3 uTone[5]; uniform float uDetail, uInvBH, uTime; uniform sampler2D uCloud; uniform vec4 uCloudXf; uniform vec4 uSun;
out vec4 o;
${COMMON}
float cloudAt(vec2 xz, float y, int ch){ vec2 q = (xz + uSun.xy * max(0.0, y - vW.y) - uCloudXf.xy) * uCloudXf.zw; vec4 t = texture(uCloud, q); return smoothstep(.3, .7, ch == 0 ? t.r : t.g); }
void main(){
  vec3 c = vCol;
  float d = uDetail;
  if (vMat == 11) {                        // banded rock of the island's flanks, painted from height
    float hz = vN < 3 ? vW.z : vW.x, band = floor((vW.y + hash(vec2(floor(hz / 7.0), 5.0)) * 2.0) / 1.7);
    float k = hash(vec2(band, 3.0));
    vec3 rock = k > .78 ? vec3(.74, .67, .70) : mix(vec3(.52, .50, .68), vec3(.68, .65, .78), k / .78);
    rock *= .95 + hash(vec2(floor(hz), floor(vW.y * uInvBH))) * .1;
    c *= mix(rock, vec3(.42, .40, .57), clamp(-vW.y / 7.0, 0.0, 1.0));
  }
  if (d > 0.0) {
    vec2 uv = vN == 0 ? vW.xz : (vN < 3 ? vec2(vW.z, vW.y * uInvBH) : vec2(vW.x, vW.y * uInvBH));
    float h = hash(floor(uv * 4.0) + float(vN) * 19.0);
    vec2 f = fract(uv);
    if (vMat == 1) {                       // grass + flowers
      c *= 1.0 + (h - .5) * .09 * d;
      if (vN == 0) { float fl = hash(floor(uv * 7.0) + 7.3); if (fl > .962) c = mix(c, fl > .988 ? vec3(1., .86, .32) : fl > .975 ? vec3(1., .99, .94) : vec3(.99, .66, .76), d * .92); }
    } else if (vMat == 2 || vMat == 3) {   // furrows
      float s = fract((vMat == 2 ? vW.x : vW.z) * 3.0);
      if (vN == 0) c *= 1.0 - .075 * d * step(.5, s);
      c *= 1.0 + (h - .5) * .04 * d;
    } else if (vMat == 4) {                // water glints
      if (vN == 0) { float g = hash(floor(uv * 5.0) + floor(uTime * 1.6) * 3.7); c = mix(c, vec3(.93, .98, 1.), step(.9, g) * .6 * d); c *= 1.0 + (h - .5) * .05 * d; }
    } else if (vMat == 5 || vMat == 8 || vMat == 11) { c *= 1.0 + (h - .5) * .12 * d; if (vN != 0) c *= 1.0 - .06 * d * step(.82, f.y); }
    else if (vMat == 9) { c *= 1.0 - .07 * d * step(.5, fract(uv.x * 2.0 + floor(uv.y * 4.0) * .5)) * step(.5, h); }
    else if (vMat == 10) { c *= 1.0 + (hash(floor(uv * 5.0) + 3.1) - .5) * .16 * d; }
    else if (vMat != 7) c *= 1.0 + (h - .5) * .05 * d;
    // a hint of bevel so each block reads as a cube
    if (vMat != 7 && vMat != 10) { vec2 e = min(f, 1.0 - f); float edge = 1.0 - smoothstep(.0, .06, min(e.x, e.y)); c *= 1.0 - edge * (vN == 0 ? .05 : .08) * d; }
  }
  float ao = vAO * vAO * (3.0 - 2.0 * vAO);
  c *= mix(vec3(.50, .54, .78), vec3(1.0), ao);
  c *= uTone[vN];
  float cs = max(cloudAt(vW.xz, uSun.z, 0), cloudAt(vW.xz, uSun.w, 1));
  c *= mix(vec3(1.0), vec3(.68, .74, .93), cs * .85);
  o = vec4(c, 1.0);
}`;
const CLOUD_VS = `#version 300 es
in vec3 aLocal; in vec2 aOrigin; in vec2 aNA;
uniform mat4 uMVP; uniform vec2 uDrift, uPeriod, uMin;
out float vAO; out float vFade; out float vH; flat out int vN;
void main(){
  vec2 org = mod(aOrigin + uDrift - uMin, uPeriod) + uMin;
  vec2 m = min(org - uMin, uMin + uPeriod - org);
  vFade = smoothstep(0.0, 26.0, min(m.x, m.y));
  vAO = aNA.y; vN = int(aNA.x + .5); vH = aLocal.y;
  gl_Position = uMVP * vec4(aLocal + vec3(org.x, 0.0, org.y), 1.0);
}`;
const CLOUD_FS = `#version 300 es
precision highp float;
in float vAO; in float vFade; in float vH; flat in int vN;
uniform vec3 uCTone[5]; uniform float uAlpha;
out vec4 o;
void main(){
  vec3 c = uCTone[vN];
  c *= mix(vec3(.80, .84, .97), vec3(1.0), vAO);
  o = vec4(c, uAlpha * vFade);
}`;
const SKY_VS = `#version 300 es
void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 1.0, 1.0); }`;
const SKY_FS = `#version 300 es
precision highp float;
uniform vec2 uRes, uPar; uniform float uBlock;
out vec4 o;
${COMMON}
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
// flat-based cumulus built from a few discs per cloud, sampled at block centres so the outline is stepped.
// returns (inside, block above is inside too, height inside the cloud 0..1)
const vec3 LOBES[4] = vec3[4](vec3(0., .30, 1.), vec3(-.85, .18, .60), vec3(.9, .22, .68), vec3(.1, .92, .56));
vec3 cumulus(vec2 cell, float S, float base, float seed, float keep){
  float y = cell.y - base; if (y < 0.0) return vec3(0.0);
  float i0 = floor(cell.x / S), in0 = 0.0, in1 = 0.0, hgt = 1.0;
  for (float k = -1.0; k <= 1.0; k++) {
    float id = i0 + k, h1 = hash(vec2(id, seed)), h2 = hash(vec2(id, seed + 7.7)), h3 = hash(vec2(id, seed + 3.3));
    if (hash(vec2(id, seed + 5.1)) > keep) continue;
    float R = S * (.17 + .15 * h2);
    vec2 d = vec2(cell.x + .5 - (id + .5 + (h1 - .5) * .5) * S, y + .5);
    for (int l = 0; l < 4; l++) {
      vec3 L = LOBES[l]; if (l == 3) L.x += (h3 - .5) * .9;
      vec2 e = d - L.xy * R; float rr = L.z * R * L.z * R;
      if (dot(e, e) < rr) { in0 = 1.0; hgt = max(hgt, (L.y + L.z) * R); }
      e.y += 1.0; if (dot(e, e) < rr) in1 = 1.0;
    }
  }
  return vec3(in0, in1, y / hgt);
}
void main(){
  vec2 p = gl_FragCoord.xy / uRes;
  vec3 zen = vec3(.247, .561, .878), mid = vec3(.50, .75, .95), low = vec3(.78, .90, .98), warm = vec3(1., .96, .84);
  vec3 c = mix(low, mid, smoothstep(.08, .5, p.y)); c = mix(c, zen, smoothstep(.42, 1.0, p.y)); c = mix(vec3(.84, .93, .99), c, smoothstep(.0, .24, p.y));
  float asp = uRes.x / uRes.y;
  float g = length((p - vec2(.06, .14)) * vec2(asp, 1.0));
  c += vec3(1., .78, .46) * exp(-g * 3.2) * .3;
  float rows = uRes.y / uBlock;
  // far clouds, bluer and smaller
  vec2 q = floor((gl_FragCoord.xy + uPar * .4) / (uBlock * .6));
  vec3 r = cumulus(q, 46.0, floor(rows * .62), 3.1, .6);
  if (r.x > 0.0) c = mix(c, r.y < .5 ? vec3(.98, .99, 1.) : mix(vec3(.70, .80, .96), vec3(.91, .95, 1.), smoothstep(.0, .5, r.z)), .78);
  // nearer, towering
  q = floor((gl_FragCoord.xy + uPar * .7) / uBlock);
  r = cumulus(q, 52.0, floor(rows * .2), 8.7, .7);
  if (r.x > 0.0) c = r.y < .5 ? vec3(1.) : mix(vec3(.79, .84, .97), vec3(.97, .98, 1.), smoothstep(.0, .5, r.z));
  // the sea of clouds the island floats over: a bluish back swell and a bright front one
  q = floor((gl_FragCoord.xy + uPar * .85) / uBlock);
  float sea = floor(rows * .12);
  r = cumulus(q + vec2(9., 0.), 27.0, sea - 3.0, 2.9, 1.0);
  if (q.y <= sea) r = vec3(1., r.x > 0.0 || q.y < sea ? 1. : 0., q.y / (sea + 8.0));
  if (r.x > 0.0) c = r.y < .5 ? vec3(.97, .98, 1.) : mix(vec3(.80, .86, .98), vec3(.90, .94, 1.), smoothstep(.2, .9, r.z));
  q = floor((gl_FragCoord.xy + uPar) / uBlock);
  sea = floor(rows * .055);
  r = cumulus(q, 23.0, sea - 2.0, 5.3, 1.0);
  if (q.y <= sea) r = vec3(1., r.x > 0.0 || q.y < sea ? 1. : 0., q.y / (sea + 7.0));
  if (r.x > 0.0) c = r.y < .5 ? vec3(1.) : mix(vec3(1., .94, .84), vec3(.95, .96, 1.), smoothstep(.1, .8, r.z));
  o = vec4(c, 1.0);
}`;

const terrainProg = program(TERRAIN_VS, TERRAIN_FS, ['aPos', 'aNM', 'aCol']);
const cloudProg = program(CLOUD_VS, CLOUD_FS, ['aLocal', 'aOrigin', 'aNA']);
const skyProg = program(SKY_VS, SKY_FS, []);

// ---------------------------------------------------------------- world
const t0 = performance.now();
const world = await loadWorld('./', { bh: num('bh'), exag: num('exag') });
const { W, D, BH } = world;
const yRef = ((1150 - 900) / world.MPL + 1) * BH;
const cloudLow = world.maxY + 9, cloudHigh = world.maxY + 19;
const clouds = buildClouds(W, D, cloudLow, cloudHigh);

const terrainVAO = gl.createVertexArray();
gl.bindVertexArray(terrainVAO);
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, world.vertexBytes, gl.STATIC_DRAW);
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.SHORT, false, 12, 0);
gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.UNSIGNED_BYTE, false, 12, 6);
gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 12, 8);
gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, world.indices, gl.STATIC_DRAW);
const stats = { verts: world.vertexCount, tris: world.indices.length / 3, chunks: world.chunks.length, buildMs: Math.round(performance.now() - t0) };
world.vertexBytes = null; world.indices = null; world.indices = null; // the GPU has them now

const cloudVAO = gl.createVertexArray();
gl.bindVertexArray(cloudVAO);
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, clouds.verts, gl.STATIC_DRAW);
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 28, 12);
gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 28, 20);
gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, clouds.idx, gl.STATIC_DRAW);
const cloudCount = clouds.idx.length;
gl.bindVertexArray(null);

const cloudTex = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, cloudTex);
gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, clouds.PX, clouds.PZ, 0, gl.RG, gl.UNSIGNED_BYTE, clouds.tex);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);

// ---------------------------------------------------------------- camera
let vw = 1, vh = 1, dpr = 1;
const cam = { x: W / 2, z: D / 2, s: 2, yaw: Math.PI / 4, k: 0 };
let rx = 1, rz = 0, fx = 0, fz = -1; // right and forward (horizontal) unit vectors
const basis = () => { rx = Math.cos(cam.yaw); rz = Math.sin(cam.yaw); fx = Math.sin(cam.yaw); fz = -Math.cos(cam.yaw); };
let sMin = 1, sMax = 72, sFit = 1;
const mvp = new Float32Array(16);
const DEPTH = 900;
function updateMVP() {
  basis();
  const kx = (2 * cam.s) / vw, ky = (2 * cam.s) / vh;
  const ux = fx * SIN_E, uy = COS_E, uz = fz * SIN_E, dx = fx * COS_E, dy = -SIN_E, dz = fz * COS_E;
  const cr = cam.x * rx + cam.z * rz, cu = cam.x * ux + yRef * uy + cam.z * uz, cd = cam.x * dx + yRef * dy + cam.z * dz;
  mvp[0] = rx * kx; mvp[4] = 0; mvp[8] = rz * kx; mvp[12] = -cr * kx;
  mvp[1] = ux * ky; mvp[5] = uy * ky; mvp[9] = uz * ky; mvp[13] = -cu * ky;
  mvp[2] = dx / DEPTH; mvp[6] = dy / DEPTH; mvp[10] = dz / DEPTH; mvp[14] = -cd / DEPTH;
  mvp[3] = 0; mvp[7] = 0; mvp[11] = 0; mvp[15] = 1;
}
// world → css pixels (uses the current basis)
const scr = { x: 0, y: 0 };
function project(x, y, z) {
  scr.x = vw / 2 + ((x - cam.x) * rx + (z - cam.z) * rz) * cam.s;
  scr.y = vh / 2 - (((x - cam.x) * fx + (z - cam.z) * fz) * SIN_E + (y - yRef) * COS_E) * cam.s;
}
const gp = { x: 0, z: 0 };
function groundAt(px, py) { const a = (px - vw / 2) / cam.s, b = (py - vh / 2) / (cam.s * SIN_E); gp.x = cam.x + rx * a - fx * b; gp.z = cam.z + rz * a - fz * b; }
function pinGround(gx, gz, px, py) { const a = (px - vw / 2) / cam.s, b = (py - vh / 2) / (cam.s * SIN_E); cam.x = gx - rx * a + fx * b; cam.z = gz - rz * a + fz * b; }
function clampCam() { cam.s = Math.min(sMax, Math.max(sMin, cam.s)); cam.x = Math.min(W + 6, Math.max(-6, cam.x)); cam.z = Math.min(D + 6, Math.max(-6, cam.z)); }

function resize() {
  vw = stage.clientWidth || innerWidth; vh = stage.clientHeight || innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, vw * vh > 1.6e6 ? 1.5 : 2);
  const w = Math.round(vw * dpr), h = Math.round(vh * dpr);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const extW = (W + D) / Math.SQRT2, extH = extW * SIN_E + world.maxY * COS_E;
  sFit = Math.min(vw / (extW * 0.84), vh / (extH * 0.9));
  sMin = sFit * 0.85; sMax = Math.max(80, Math.min(110, vw / 9));
  clampCam(); dirty = true;
}

// ---------------------------------------------------------------- labels
const labels = [];
for (const p of world.places) {
  if (p.c === undefined) continue;
  const el = document.createElement('div');
  el.className = 'lbl p' + p.p;
  const name = document.createElement('span'); name.textContent = p.n; el.appendChild(name);
  if (p.a != null) { const alt = document.createElement('small'); alt.textContent = p.a.toLocaleString('ca-ES', { useGrouping: 'always' }).replace(/\s/g, '.') + ' m'; el.appendChild(alt); }
  labelsEl.appendChild(el);
  labels.push({ el, p, w: 0, h: 0, on: false, x: -1e4, y: -1e4, lift: p.p >= 4 ? 2.3 : p.p === 3 ? 1.9 : 0.75 });
}
labels.sort((a, b) => b.p.p - a.p.p || a.p.n.localeCompare(b.p.n, 'ca'));
const measure = () => { for (const l of labels) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; } };
measure();
let selected = null;
const boxes = new Float32Array(labels.length * 4);
function layoutLabels() {
  let n = 0;
  const showP1 = cam.s >= 7.5, showP2 = cam.s >= sFit * 0.98;
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < labels.length; i++) {
    const l = labels[i];
    if ((pass === 0) !== (l === selected)) continue; // the selected one claims its place first
    let on = l === selected || l.p.p >= 3 || (l.p.p === 2 ? showP2 : showP1);
    let x = 0, y = 0;
    if (on) {
      project(l.p.x, l.p.wy + l.lift, l.p.y);
      x = scr.x; y = scr.y - 2 - Math.min(10, cam.s * 0.35);
      const x0 = x - l.w / 2 - 2, x1 = x + l.w / 2 + 2, y0 = y - l.h, y1 = y + 1;
      if (x1 < 0 || x0 > vw || y1 < 0 || y0 > vh) on = false;
      else {
        if (l !== selected) for (let b = 0; b < n; b++) { const o = b * 4; if (x0 < boxes[o + 2] && x1 > boxes[o] && y0 < boxes[o + 3] && y1 > boxes[o + 1]) { on = false; break; } }
        if (on) { const o = n++ * 4; boxes[o] = x0; boxes[o + 1] = y0; boxes[o + 2] = x1; boxes[o + 3] = y1; }
      }
    }
    if (on !== l.on) { l.on = on; l.el.classList.toggle('on', on); }
    if (on) { x = Math.round((x - l.w / 2) * 2) / 2; y = Math.round((y - l.h) * 2) / 2; if (x !== l.x || y !== l.y) { l.x = x; l.y = y; l.el.style.transform = 'translate(' + x + 'px,' + y + 'px)'; } }
  }
}
function select(l) {
  if (selected) selected.el.classList.remove('sel');
  selected = l === selected ? null : l;
  if (selected) selected.el.classList.add('sel');
  for (const k of labels) { k.w = k.el.offsetWidth; k.h = k.el.offsetHeight; }
  dirty = true;
}

// ---------------------------------------------------------------- drawing
const TONE = new Float32Array([1.04, 1.02, 0.94, /* E */ 0.80, 0.80, 0.88, /* W */ 0.60, 0.65, 0.87, /* S */ 0.90, 0.87, 0.83, /* N */ 0.52, 0.58, 0.83]);
const CTONE = new Float32Array([1, 1, 1, 0.90, 0.92, 0.99, 0.78, 0.82, 0.96, 0.95, 0.95, 0.99, 0.74, 0.78, 0.95]);
let cloudT = 0;
const WIND = [1.25, 0.4];
function chunkVisible(c) {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (let k = 0; k < 8; k++) { project(k & 1 ? c.x1 : c.x0, k & 2 ? c.ymax : c.ymin, k & 4 ? c.z1 : c.z0); if (scr.x < x0) x0 = scr.x; if (scr.x > x1) x1 = scr.x; if (scr.y < y0) y0 = scr.y; if (scr.y > y1) y1 = scr.y; }
  return x1 >= 0 && x0 <= vw && y1 >= 0 && y0 <= vh;
}
let drawCalls = 0;
const visible = new Uint8Array(world.chunks.length);
function draw(now) {
  updateMVP();
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.enable(gl.CULL_FACE); gl.disable(gl.BLEND);
  gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);

  // island
  let t = terrainProg; gl.useProgram(t.p);
  gl.uniformMatrix4fv(t.u.uMVP, false, mvp);
  gl.uniform3fv(t.u.uTone, TONE);
  gl.uniform1f(t.u.uDetail, Math.min(1, Math.max(0, (cam.s - 5) / 8)));
  gl.uniform1f(t.u.uInvBH, 1 / BH); gl.uniform1f(t.u.uTime, now / 1000);
  gl.uniform4f(t.u.uCloudXf, cloudT * WIND[0], cloudT * WIND[1], 1 / clouds.periodX, 1 / clouds.periodZ);
  gl.uniform4f(t.u.uSun, SUN.x / SUN.rise, SUN.z / SUN.rise, cloudLow, cloudHigh);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, cloudTex); gl.uniform1i(t.u.uCloud, 0);
  gl.bindVertexArray(terrainVAO);
  drawCalls = 0;
  const cs = world.chunks;
  for (let i = 0; i < cs.length; i++) visible[i] = chunkVisible(cs[i]) ? 1 : 0;
  for (let d = 0; d < 5; d++) {
    // tops always; a side only when it faces the camera
    if (d === 1 && fx > -0.02) continue; if (d === 2 && fx < 0.02) continue; if (d === 3 && fz > -0.02) continue; if (d === 4 && fz < 0.02) continue;
    let runStart = -1, runEnd = -1;
    for (let i = 0; i <= cs.length; i++) {
      const c = cs[i], vis = c && visible[i] && c.count[d] > 0;
      if (vis && runEnd === c.start[d]) { runEnd = c.start[d] + c.count[d]; continue; }
      if (runStart >= 0) { gl.drawElements(gl.TRIANGLES, runEnd - runStart, gl.UNSIGNED_INT, runStart * 4); drawCalls++; }
      if (vis) { runStart = c.start[d]; runEnd = c.start[d] + c.count[d]; } else { runStart = -1; runEnd = -1; }
    }
  }

  // sky behind everything (after, so covered pixels are skipped by the depth test)
  gl.disable(gl.CULL_FACE); gl.depthMask(false);
  t = skyProg; gl.useProgram(t.p);
  gl.uniform2f(t.u.uRes, canvas.width, canvas.height);
  gl.uniform1f(t.u.uBlock, Math.round(Math.max(7, Math.min(vw, vh) / 56) * dpr));
  gl.uniform2f(t.u.uPar, ((cam.x * rx + cam.z * rz) * cam.s * 0.1 + cam.yaw * 260 + cloudT * 0.6) * dpr, 0);
  gl.bindVertexArray(null);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  // clouds over the island
  const alpha = 1 - Math.min(1, Math.max(0, (cam.s - 7.5) / 3)); // up close the clouds step aside; their shadows stay
  if (alpha > 0.01) {
  gl.enable(gl.CULL_FACE); gl.depthMask(true); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  t = cloudProg; gl.useProgram(t.p);
  gl.uniformMatrix4fv(t.u.uMVP, false, mvp);
  gl.uniform2f(t.u.uDrift, cloudT * WIND[0], cloudT * WIND[1]);
  gl.uniform2f(t.u.uPeriod, clouds.periodX, clouds.periodZ);
  gl.uniform2f(t.u.uMin, -100, -100);
  gl.uniform3fv(t.u.uCTone, CTONE); gl.uniform1f(t.u.uAlpha, alpha);
  gl.bindVertexArray(cloudVAO);
  gl.drawElements(gl.TRIANGLES, cloudCount, gl.UNSIGNED_INT, 0);
  }
  gl.bindVertexArray(null); gl.disable(gl.BLEND);

  layoutLabels();
}

// ---------------------------------------------------------------- loop
let dirty = true, raf = 0, lastT = 0, lastDraw = 0, first = true;
let turn = null;       // { from, to, t0, dur, gx, gz, px, py }
let zoom = null;       // { from, to, t0, dur, gx, gz, px, py }
const vel = { x: 0, y: 0, on: false };
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
function frame(now) {
  raf = 0;
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  let active = false;
  if (turn) {
    const u = Math.min(1, (now - turn.t0) / turn.dur);
    cam.yaw = turn.from + (turn.to - turn.from) * ease(u); basis(); pinGround(turn.gx, turn.gz, turn.px, turn.py);
    if (u >= 1) turn = null; active = true;
  }
  if (zoom) {
    const u = Math.min(1, (now - zoom.t0) / zoom.dur);
    cam.s = zoom.from * Math.pow(zoom.to / zoom.from, ease(u)); basis(); pinGround(zoom.gx, zoom.gz, zoom.px, zoom.py);
    if (u >= 1) zoom = null; active = true;
  }
  if (vel.on) {
    const k = Math.exp(-dt * 4.5); panBy(vel.x * dt, vel.y * dt); vel.x *= k; vel.y *= k;
    if (Math.hypot(vel.x, vel.y) < 12) vel.on = false; active = true;
  }
  if (active) clampCam();
  const idleMs = reduceMotion ? 1e9 : cam.s < 6 ? 100 : cam.s < 14 ? 50 : 33;
  if (active || dirty || now - lastDraw >= idleMs) {
    if (!reduceMotion) cloudT += Math.min(0.25, (now - lastDraw) / 1000);
    draw(now); lastDraw = now; dirty = false;
    if (first) { first = false; document.documentElement.dataset.ready = 'true'; }
  }
  schedule();
}
function schedule() { if (!raf && !document.hidden) raf = requestAnimationFrame(frame); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) { lastT = lastDraw = performance.now(); schedule(); } });

function panBy(dx, dy) { basis(); cam.x -= rx * dx / cam.s - fx * dy / (cam.s * SIN_E); cam.z -= rz * dx / cam.s - fz * dy / (cam.s * SIN_E); }
function zoomAt(px, py, factor) { basis(); groundAt(px, py); const gx = gp.x, gz = gp.z; cam.s = Math.min(sMax, Math.max(sMin, cam.s * factor)); pinGround(gx, gz, px, py); clampCam(); dirty = true; }
function zoomStep(factor, px = vw / 2, py = vh / 2) { basis(); groundAt(px, py); zoom = { from: cam.s, to: Math.min(sMax, Math.max(sMin, cam.s * factor)), t0: performance.now(), dur: reduceMotion ? 1 : 260, gx: gp.x, gz: gp.z, px, py }; vel.on = false; }
function rotate(dir, px = vw / 2, py = vh / 2) {
  basis(); groundAt(px, py);
  cam.k += dir;
  turn = { from: cam.yaw, to: Math.PI / 4 + cam.k * Math.PI / 2, t0: performance.now(), dur: reduceMotion ? 1 : 520, gx: gp.x, gz: gp.z, px, py };
  vel.on = false;
}

// ---------------------------------------------------------------- input
const pts = new Map();
let tap = null, pinch = null, lastMove = 0;
stage.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  try { stage.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp });
  vel.on = false; vel.x = vel.y = 0; zoom = null;
  if (pts.size === 1) { tap = { x: e.clientX, y: e.clientY, t: e.timeStamp, target: e.target.closest ? e.target.closest('.lbl') : null }; stage.classList.add('drag'); }
  else { tap = null; pinch = null; }
});
stage.addEventListener('pointermove', (e) => {
  const p = pts.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y, dtm = Math.max(1, e.timeStamp - p.t);
  if (pts.size === 1) {
    if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 7) tap = null;
    if (!tap) { panBy(dx, dy); clampCam(); const a = Math.min(1, dtm / 60); vel.x += (dx / dtm * 1000 - vel.x) * a; vel.y += (dy / dtm * 1000 - vel.y) * a; dirty = true; }
    p.x = e.clientX; p.y = e.clientY; p.t = e.timeStamp; lastMove = e.timeStamp;
  } else if (pts.size === 2) {
    p.x = e.clientX; p.y = e.clientY; p.t = e.timeStamp;
    let a = null, b = null; for (const q of pts.values()) { if (!a) a = q; else b = q; }
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, dist = Math.hypot(b.x - a.x, b.y - a.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
    if (pinch) {
      panBy(cx - pinch.cx, cy - pinch.cy);
      if (pinch.dist > 4) zoomAt(cx, cy, dist / pinch.dist);
      let da = ang - pinch.ang; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
      pinch.twist += da;
      if (Math.abs(pinch.twist) > 0.42 && !turn) { rotate(pinch.twist > 0 ? -1 : 1, cx, cy); pinch.twist = 0; }
      pinch.cx = cx; pinch.cy = cy; pinch.dist = dist; pinch.ang = ang;
      clampCam(); dirty = true;
    } else pinch = { cx, cy, dist, ang, twist: 0 };
  }
});
const lift = (e) => {
  if (!pts.has(e.pointerId)) return;
  pts.delete(e.pointerId); pinch = null;
  if (pts.size === 0) {
    stage.classList.remove('drag');
    if (tap && e.type === 'pointerup' && e.timeStamp - tap.t < 450) { const l = tap.target && labels.find((k) => k.el === tap.target); if (l) select(l); else if (selected) select(selected); }
    else if (e.timeStamp - lastMove < 90 && Math.hypot(vel.x, vel.y) > 60) vel.on = true;
    tap = null;
  } else { for (const p of pts.values()) p.t = e.timeStamp; vel.x = vel.y = 0; }
};
stage.addEventListener('pointerup', lift); stage.addEventListener('pointercancel', lift);
stage.addEventListener('wheel', (e) => { e.preventDefault(); const k = e.ctrlKey ? 0.012 : e.deltaMode === 1 ? 0.05 : 0.0016; zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * k)); }, { passive: false });
stage.addEventListener('contextmenu', (e) => e.preventDefault());
stage.addEventListener('dblclick', (e) => { if (!e.target.closest('.lbl')) zoomStep(e.shiftKey ? 0.5 : 2, e.clientX, e.clientY); });
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
document.getElementById('turn').addEventListener('click', () => rotate(1));
addEventListener('keydown', (e) => {
  if (e.key === 'q' || e.key === 'Q' || e.key === 'ArrowLeft') rotate(-1);
  else if (e.key === 'e' || e.key === 'E' || e.key === 'ArrowRight') rotate(1);
  else if (e.key === '+' || e.key === '=') zoomStep(1.5);
  else if (e.key === '-') zoomStep(1 / 1.5);
});
new ResizeObserver(resize).observe(stage);

// ---------------------------------------------------------------- opening view
// screen box of the whole island for the current camera
function islandBox() {
  basis();
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (let j = 0; j < D; j += 2) for (let i = 0; i < W; i += 2) { const c = j * W + i; if (!world.elev[c]) continue; project(i + 0.5, world.top[c] * BH, j + 0.5); if (scr.x < x0) x0 = scr.x; if (scr.x > x1) x1 = scr.x; if (scr.y < y0) y0 = scr.y; project(i + 0.5, world.bot[c] * BH, j + 0.5); if (scr.y > y1) y1 = scr.y; }
  return { x0, x1, y0, y1 };
}
resize();
{
  const portrait = vh > vw * 1.1;
  cam.k = portrait ? 0 : -1; cam.yaw = Math.PI / 4 + cam.k * Math.PI / 2;
  // landscape: the whole island, the valley running across the screen.
  // portrait: the valley runs up the screen; open on the plain with its ring of mountains, the island's prow below.
  let b = islandBox();
  cam.s *= portrait ? (vw * 2.05) / (b.x1 - b.x0) : Math.min((vw * 0.97) / (b.x1 - b.x0), (vh * 0.8) / (b.y1 - b.y0));
  b = islandBox();
  panBy(vw * (portrait ? 0.56 : 0.5) - (b.x0 + b.x1) / 2, vh * (portrait ? 0.5 : 0.455) - (b.y0 + b.y1) / 2);
  if (num('x') !== undefined) cam.x = num('x'); if (num('z') !== undefined) cam.z = num('z'); if (num('s') !== undefined) cam.s = num('s');
  clampCam();
}
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { measure(); dirty = true; });
window.__blocs = { cam, world, stats, rotate, zoomAt, get drawCalls() { return drawCalls; } };
schedule();
