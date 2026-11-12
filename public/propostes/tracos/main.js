// «Pinzellades» — the Cerdanya as an oil sketch you can fly around.
// Nothing here is a shaded surface: the land is ~100 000 brush-stroke quads (baked offline into strokes.bin),
// the sky a few thousand more. Raw WebGL2, no libraries.
import { makeAtlas, ROWS } from './brush.js';
import { makeSky, SKY_FLOATS } from './sky.js';
import { Camera, attachControls } from './camera.js';
import { Labels } from './labels.js';

const D = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// the map frame: the z11 tile mosaic (1280 x 1024 px, 56.4 m each), centred on the origin; km; y up, exaggerated
const MW = 1280, MH = 1024, KM = 0.0564, EX = 2.6, SX = MW * KM, SZ = MH * KM, ELEV_MAX = 3.2;
const lngToPx = (lng) => ((lng + 180) / 360) * 524288 - 1032 * 256;
const latToPx = (lat) => { const r = lat * D; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 524288 - 755 * 256; };
// kept in sync with scripts/propostes/tracos/bake.mjs
const LEN_UNIT = [3.4 / 255, 1.3 / 255, 0.6 / 255, 0.6 / 255], WID_UNIT = [1.3 / 255, 0.6 / 255, 0.3 / 255, 0.3 / 255];
const TYP_LEN = [2.0, 0.6, 0.26, 0.1];             // typical stroke length per layer (km), for the sort bias
const MIN_LEN = [46, 22, 11, 5];                  // smallest on-screen stroke length per layer (CSS px at phone size)
const CULL = [2, 2, 2.4, 1];
const MAX_LEN = [520, 230, 125, 40];               // … and the largest: close to the eye the brush does not grow without limit                         // how fast a layer thins out when its strokes get enlarged

const canvas = document.getElementById('tela');
const phone = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
const DPR_CAP = phone ? 1.5 : 2;
const KEEP = phone ? [1, 0.8, 0.6, 1] : [1, 1, 1, 1];   // share of each layer's strokes a phone draws
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance' });
if (!gl) fail('Aquest navegador no pot pintar el quadre (cal WebGL 2).');

function fail(msg) { const p = document.getElementById('avis'); p.textContent = msg; p.hidden = false; throw new Error(msg); }

// ───────────────────────────── shaders ─────────────────────────────
const LINEN = `
vec3 linen(vec2 p) {                       // bare canvas: a plain weave, p in CSS px
  vec2 q = p / 2.3, c = floor(q), f = fract(q);
  float par = mod(c.x + c.y, 2.0);
  float th = par < 0.5 ? sin(f.y * 3.1416) * (0.55 + 0.45 * sin(f.x * 3.1416)) : sin(f.x * 3.1416) * (0.55 + 0.45 * sin(f.y * 3.1416));
  float n = fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453);
  float blot = sin(p.x * 0.011 + sin(p.y * 0.017) * 2.0) * sin(p.y * 0.013 + 1.7);
  return vec3(0.914, 0.875, 0.776) * (0.925 + 0.075 * th + 0.03 * (n - 0.5) + 0.012 * blot);
}`;
const VS_BG = `#version 300 es
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const FS_BG = `#version 300 es
precision highp float; uniform float uDpr; out vec4 o; ${LINEN}
void main() { o = vec4(linen(gl_FragCoord.xy / uDpr), 1.0); }`;
const VS_LAND = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in float aTone; uniform mat4 uVP; out float vTone;
void main() { vTone = aTone; gl_Position = uVP * vec4(aPos.x, aPos.y - 0.14, aPos.z, 1.0); }`;
const FS_LAND = `#version 300 es
precision highp float; uniform float uDpr; in float vTone; out vec4 o; ${LINEN}
// the ground the painter toned before starting: a flat olive wash on the weave, fading out towards the edge of the land
void main() { o = vec4(linen(gl_FragCoord.xy / uDpr) * mix(vec3(1.0), vec3(0.74, 0.8, 0.56), vTone), 1.0); }`;

// one fragment shader for every stroke, land or sky
const FS_STROKE = `#version 300 es
precision mediump float;
uniform sampler2D uAtlas; uniform float uDebug;
in vec2 vUV; flat in vec4 vCol; flat in vec4 vLR; flat in float vTint;   // vLR: light along / across the stroke, atlas row, relief strength
out vec4 o;
void main() {
  vec4 t = texture(uAtlas, vec2(vUV.x, (vLR.z + clamp(vUV.y, 0.03, 0.97)) * ${(1 / ROWS).toFixed(5)}));
  float a = smoothstep(0.18, 0.62, t.r) * vCol.a;
  float rel = -dot(t.gb - 0.5, vLR.xy) * vLR.w;                      // light catching the ridges the bristles left
  vec3 c = vCol.rgb * (1.0 + vTint * (t.a - 0.5));                             // each bristle carried a slightly different mix
  c += rel > 0.0 ? rel * vec3(1.0, 0.96, 0.84) : rel * vec3(0.55, 0.45, 0.3);
  o = uDebug > 0.5 ? vec4(step(0.05, a) / 64.0) : vec4(clamp(c, 0.0, 1.0) * a, a);
}`;
const VS_STROKE = `#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec3 aPos;       // u16 normalised: x, elevation, z
layout(location=2) in vec2 aNrm;       // i8 normalised: normal x, z
layout(location=3) in vec4 aGeo;       // yaw, length, width, rank (bytes)
layout(location=4) in vec4 aCol;       // rgb + flags
uniform mat4 uVP; uniform vec3 uEye, uRight, uScale, uOffset, uFog, uHaze;
uniform vec2 uView, uLight; uniform float uF, uReveal;
uniform vec4 uLenUnit, uWidUnit, uMinLen, uMaxLen, uCull, uRankShift;
out vec2 vUV; flat out vec4 vCol; flat out vec4 vLR; flat out float vTint;
const vec4 ALPHA = vec4(1.0, 0.78, 0.55, 0.38);
void main() {
  int f = int(aCol.a * 255.0 + 0.5), shape = f & 7, layer = (f >> 4) & 3;
  bool up = (f & 8) != 0;
  vec3 P = aPos * uScale + uOffset;
  vec4 c0 = uVP * vec4(P, 1.0);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (c0.w < 0.6) return;
  float len = aGeo.y * uLenUnit[layer], wid = aGeo.z * uWidUnit[layer];
  // far strokes are drawn larger, and fewer of them: masses instead of shimmer
  float nat = len * uF / max(distance(P, uEye), 0.5);                // size by true distance: strokes beside the lens do not blow up
  float s = max(1.0, uMinLen[layer] * (up ? 0.62 : 1.0) / nat);
  s = min(s, max(0.62, uMaxLen[layer] / nat));        // firs stay small and many: a dark, toothed mass
  vec2 ndc = c0.xy / c0.w;
  if (any(greaterThan(abs(ndc), vec2(1.0) + vec2(nat * s * 1.1) / uView))) return;
  float lod = uCull[layer] * log2(max(s, 1.0)) * 24.0 + uRankShift[layer];
  float vis = clamp((aGeo.w - lod) / 6.0 + 1.0, 0.0, 1.0);
  float h = fract(sin(dot(aPos.xz, vec2(127.1, 311.7))) * 43758.5453);
  // the painting paints itself: big strokes first
  float t0 = (layer == 0 ? 0.12 : layer == 1 ? 0.34 : layer == 2 ? 0.62 : 0.8) + h * (layer == 0 ? 0.3 : 0.32) + (aPos.x - 0.5) * 0.12;
  vis *= clamp((uReveal - t0) / 0.07, 0.0, 1.0);
  if (vis <= 0.0) return;
  s *= mix(0.45, 1.0, vis);
  vec3 n = vec3(aNrm.x, sqrt(max(0.0, 1.0 - dot(aNrm, aNrm))), aNrm.y);
  float yaw = aGeo.x * ${(2 * Math.PI / 256).toFixed(8)};
  vec3 hd = vec3(cos(yaw), 0.0, sin(yaw));
  vec3 ax = up ? vec3(0.0, 1.0, 0.0) : normalize(hd - n * dot(hd, n));
  vec3 sd = up ? uRight : cross(n, ax);
  vec4 ca = uVP * vec4(P + ax * (len * 0.5), 1.0), cs = uVP * vec4(P + sd * (wid * 0.5), 1.0);
  if (ca.w < 0.3 || cs.w < 0.3) return;
  vec2 A = (ca.xy / ca.w - ndc) * uView * s, S = (cs.xy / cs.w - ndc) * uView * s;
  float half_ = nat * s * 0.5, lA = length(A);
  vec2 dA = lA > 1e-3 ? A / lA : vec2(1.0, 0.0), pA = vec2(-dA.y, dA.x);
  lA = clamp(lA, half_ * 0.42, half_ * 1.25);                        // a stroke seen end-on is still a dab
  float sg = dot(S, pA) < 0.0 ? -1.0 : 1.0;
  float lS = clamp(abs(dot(S, pA)), lA * (wid / len) * 0.62, half_ * (wid / len) * 1.25);   // … and seen edge-on keeps some body
  vec2 off = dA * (aCorner.x * 2.0 * lA) + pA * (sg * aCorner.y * 2.0 * lS);
  if (up) off += dA * lA * 0.92;                                     // firs stand on their foot
  // depth: one value per stroke, pulled towards the eye so the stroke is not cut by the ground it lies on
  vec4 cd = uVP * vec4(P + normalize(uEye - P) * (0.16 + len * s * (up ? 0.25 : 0.62)), 1.0);
  gl_Position = vec4((ndc + off / uView) * c0.w, cd.z / cd.w * c0.w, c0.w);
  bool fu = !up && h > 0.5, fv = fract(h * 7.31) > 0.5;
  vUV = vec2(fu ? 0.5 - aCorner.x : aCorner.x + 0.5, fv ? 0.5 - aCorner.y : aCorner.y + 0.5);
  vLR = vec4(dot(uLight, dA) * (fu ? -1.0 : 1.0), dot(uLight, pA) * sg * (fv ? -1.0 : 1.0), float(shape), layer == 0 ? 0.5 : 0.8);
  // far things go bluer and paler
  float fog = clamp((c0.w - uFog.x) / (uFog.y - uFog.x), 0.0, 1.0);
  vec3 col = mix(aCol.rgb, uHaze, pow(fog, 1.5) * uFog.z);
  vCol = vec4(col, ALPHA[(f >> 6) & 3] * vis);
  vTint = 0.22;
}`;
const VS_SKY = `#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 aA;         // azimuth, elevation, length, width (radians)
layout(location=2) in vec4 aB;         // roll, shape, alpha, order
layout(location=3) in vec3 aCol;
uniform vec2 uView, uLight; uniform float uF, uYaw, uHorizon, uReveal, uCount;
out vec2 vUV; flat out vec4 vCol; flat out vec4 vLR; flat out float vTint;
void main() {
  float d = mod(aA.x - uYaw + 3.14159265, 6.2831853) - 3.14159265;
  vec2 c = vec2(d * uF, uHorizon + aA.y * uF);
  vec2 dA = vec2(cos(aB.x), sin(aB.x)), pA = vec2(-dA.y, dA.x);
  float g = clamp((uReveal * 3.2 - aB.w / uCount * 1.6 - fract(aA.x * 7.7) * 0.5) / 0.2, 0.0, 1.0);
  vec2 off = (dA * (aCorner.x * aA.z) + pA * (aCorner.y * aA.w)) * uF * mix(0.5, 1.0, g);
  gl_Position = g <= 0.0 || abs(c.x) > uView.x + aA.z * uF ? vec4(2.0, 2.0, 2.0, 1.0) : vec4((c + off) / uView, 0.0, 1.0);
  vUV = aCorner + 0.5;
  vLR = vec4(dot(uLight, dA), dot(uLight, pA), aB.y, aB.y == 1.0 || aB.y == 3.0 ? 0.45 : 0.2);
  vTint = 0.08;
  vCol = vec4(aCol, aB.z * g);
}`;

function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n'));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, name); }
  return { p, u };
}

// ───────────────────────────── load ─────────────────────────────
async function loadHeight() {
  const bmp = await createImageBitmap(await (await fetch('height.png')).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const w = bmp.width, h = bmp.height, cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(bmp, 0, 0);
  const d = cx.getImageData(0, 0, w, h).data, hs = new Float32Array(w * h), mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) { hs[i] = ((d[i * 4] * 256 + d[i * 4 + 1]) / 20000) * EX; mask[i] = d[i * 4 + 2] > 127 ? 1 : 0; }
  return { w, h, hs, mask };
}

const [strokeBuf, H, placesJson] = await Promise.all([
  fetch('strokes.bin').then((r) => { if (!r.ok) throw new Error('strokes.bin'); return r.arrayBuffer(); }),
  loadHeight(),
  fetch('/data/places.geojson').then((r) => r.json()),
]).catch((e) => fail('No s’han pogut carregar les pinzellades. ' + e.message));

// height field helpers (world km)
function sampler(grid) {
  return (x, z) => {
    const u = clamp((x / SX + 0.5) * H.w - 0.5, 0, H.w - 1.001), v = clamp((z / SZ + 0.5) * H.h - 0.5, 0, H.h - 1.001);
    const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0, i = y0 * H.w + x0;
    return (grid[i] * (1 - fx) + grid[i + 1] * fx) * (1 - fy) + (grid[i + H.w] * (1 - fx) + grid[i + H.w + 1] * fx) * fy;
  };
}
const heightAt = sampler(H.hs);
// a much smoother copy for the orbit pivot, so panning does not bob over every ridge
const smooth = (() => {
  let a = Float32Array.from(H.hs), b = new Float32Array(a.length); const r = 14, { w, h } = H;
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = -r; k <= r; k += 2) s += a[y * w + clamp(x + k, 0, w - 1)]; b[y * w + x] = s / (r + 1); }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = -r; k <= r; k += 2) s += b[clamp(y + k, 0, h - 1) * w + x]; a[y * w + x] = s / (r + 1); }
  }
  return a;
})();
const pivotAt = sampler(smooth);

// island outline: bounds + convex hull (to know where the land ends behind the valley, for the sky)
const hull = (() => {
  const pts = [];
  for (let y = 0; y < H.h; y += 2) {
    let a = -1, b = -1;
    for (let x = 0; x < H.w; x++) if (H.mask[y * H.w + x]) { if (a < 0) a = x; b = x; }
    if (a >= 0) pts.push([a, y], [b, y]);
  }
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of pts.reverse()) { while (up.length > 1 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.concat(up).map(([x, y]) => [((x + 0.5) / H.w - 0.5) * SX, ((y + 0.5) / H.h - 0.5) * SZ]);
})();
const bounds = hull.reduce((b, [x, z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)], [1e9, 1e9, -1e9, -1e9]);

// ───────────────────────────── strokes ─────────────────────────────
const head = new DataView(strokeBuf, 0, 24);
if (head.getUint32(0, true) !== 0x31435254) fail('Fitxer de pinzellades desconegut.');
const layerCount = [0, 1, 2, 3].map((k) => head.getUint32(4 + k * 4, true));
const srcAll = new Uint32Array(strokeBuf, 24);
// phones draw a prefix of each layer; the bake orders every layer so that any prefix is evenly spread
const useCount = layerCount.map((n, k) => Math.round(n * KEEP[k]));
const COUNT = useCount.reduce((a, b) => a + b, 0);
const src = new Uint32Array(COUNT * 4);
{
  let from = 0, to = 0;
  layerCount.forEach((n, k) => { src.set(srcAll.subarray(from * 4, (from + useCount[k]) * 4), to * 4); from += n; to += useCount[k]; });
}
const RANK_SHIFT = KEEP.map((k) => 24 * Math.log2(1 / k));
const sorted = new Uint32Array(COUNT * 4), sortedBytes = new Uint8Array(sorted.buffer);
// positions + layer, unpacked once for sorting
const posX = new Float32Array(COUNT), posY = new Float32Array(COUNT), posZ = new Float32Array(COUNT), layerOf = new Uint8Array(COUNT);
{
  const u16 = new Uint16Array(src.buffer), u8 = new Uint8Array(src.buffer);
  for (let i = 0; i < COUNT; i++) {
    posX[i] = (u16[i * 8] / 65535 - 0.5) * SX; posY[i] = (u16[i * 8 + 1] / 65535) * ELEV_MAX * EX; posZ[i] = (u16[i * 8 + 2] / 65535 - 0.5) * SZ;
    layerOf[i] = (u8[i * 16 + 15] >> 4) & 3;
  }
}
const BUCKETS = 4096, bucketOf = new Uint16Array(COUNT), counts = new Uint32Array(BUCKETS + 1), keys = new Float32Array(COUNT);
/** Painter's order: far to near, and within a neighbourhood big strokes under small ones. */
function sortStrokes(cam, minLenPx) {
  const e = cam.eye, f = cam.fwd, F = cam.focal;
  // a layer's strokes count as "further away" by about their own (possibly enlarged) length
  const bias = [1.0, 0.42, 0.1, -0.25], ref = TYP_LEN.map((l, k) => (l * F) / minLenPx[k]);
  let lo = 1e9, hi = -1e9;
  for (let i = 0; i < COUNT; i++) {
    const d = (posX[i] - e[0]) * f[0] + (posY[i] - e[1]) * f[1] + (posZ[i] - e[2]) * f[2], l = layerOf[i];
    const k = d + bias[l] * TYP_LEN[l] * Math.max(1, d / ref[l]);
    keys[i] = k; if (k < lo) lo = k; if (k > hi) hi = k;
  }
  const sc = (BUCKETS - 1) / Math.max(1e-6, hi - lo);
  counts.fill(0);
  for (let i = 0; i < COUNT; i++) { const b = ((hi - keys[i]) * sc) | 0; bucketOf[i] = b; counts[b + 1]++; }
  for (let b = 0; b < BUCKETS; b++) counts[b + 1] += counts[b];
  for (let i = 0; i < COUNT; i++) {
    const o = counts[bucketOf[i]]++ * 4, s = i * 4;
    sorted[o] = src[s]; sorted[o + 1] = src[s + 1]; sorted[o + 2] = src[s + 2]; sorted[o + 3] = src[s + 3];
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, strokeVbo);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, sortedBytes);
}

// ───────────────────────────── GL objects ─────────────────────────────
const progBg = program(VS_BG, FS_BG), progLand = program(VS_LAND, FS_LAND), progStroke = program(VS_STROKE, FS_STROKE), progSky = program(VS_SKY, FS_STROKE);

const atlas = makeAtlas();
const atlasTex = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, atlasTex);
gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, atlas.width, atlas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, atlas.data);
gl.generateMipmap(gl.TEXTURE_2D);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LOD, 5);

const cornerVbo = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, cornerVbo);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW);

const strokeVao = gl.createVertexArray(), strokeVbo = gl.createBuffer();
gl.bindVertexArray(strokeVao);
gl.bindBuffer(gl.ARRAY_BUFFER, cornerVbo);
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
gl.bindBuffer(gl.ARRAY_BUFFER, strokeVbo);
gl.bufferData(gl.ARRAY_BUFFER, COUNT * 16, gl.DYNAMIC_DRAW);
gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.UNSIGNED_SHORT, true, 16, 0); gl.vertexAttribDivisor(1, 1);
gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.BYTE, true, 16, 6); gl.vertexAttribDivisor(2, 1);
gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, false, 16, 8); gl.vertexAttribDivisor(3, 1);
gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, 16, 12); gl.vertexAttribDivisor(4, 1);

const skyData = makeSky(false), SKY_COUNT = skyData.length / SKY_FLOATS;
const skyVao = gl.createVertexArray(), skyVbo = gl.createBuffer();
gl.bindVertexArray(skyVao);
gl.bindBuffer(gl.ARRAY_BUFFER, cornerVbo);
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
gl.bindBuffer(gl.ARRAY_BUFFER, skyVbo);
gl.bufferData(gl.ARRAY_BUFFER, skyData, gl.STATIC_DRAW);
gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, SKY_FLOATS * 4, 0); gl.vertexAttribDivisor(1, 1);
gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, SKY_FLOATS * 4, 16); gl.vertexAttribDivisor(2, 1);
gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 3, gl.FLOAT, false, SKY_FLOATS * 4, 32); gl.vertexAttribDivisor(3, 1);

// the land as a plain mesh: only for depth (so the far side of a ridge hides) and the warm ground between strokes
const landVao = gl.createVertexArray();
let landIndexCount = 0;
{
  const { w, h, hs, mask } = H, verts = new Float32Array(w * h * 3), idx = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    verts[i * 3] = ((x + 0.5) / w - 0.5) * SX; verts[i * 3 + 1] = hs[i]; verts[i * 3 + 2] = ((y + 0.5) / h - 0.5) * SZ;
    if (x < w - 1 && y < h - 1 && mask[i] && mask[i + 1] && mask[i + w] && mask[i + w + 1]) idx.push(i, i + w, i + 1, i + 1, i + w, i + w + 1);
  }
  // how far inside the land each vertex is (0 at the shore … 1 about a kilometre in)
  const tone = new Uint8Array(w * h), STEPS = 10;
  for (let i = 0; i < w * h; i++) tone[i] = mask[i] ? STEPS : 0;
  for (let pass = 1; pass <= STEPS; pass++) for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (tone[i] >= pass && (tone[i - 1] < pass - 1 || tone[i + 1] < pass - 1 || tone[i - w] < pass - 1 || tone[i + w] < pass - 1)) tone[i] = pass - 1;
  }
  for (let i = 0; i < w * h; i++) tone[i] = Math.round((tone[i] / STEPS) * 255);
  gl.bindVertexArray(landVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, tone, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.UNSIGNED_BYTE, true, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(idx), gl.STATIC_DRAW);
  landIndexCount = idx.length;
}
gl.bindVertexArray(null);

// ───────────────────────────── camera, labels ─────────────────────────────
const cam = new Camera(heightAt, pivotAt, bounds);

const places = placesJson.features.map((f) => {
  const [lng, lat] = f.geometry.coordinates, p = f.properties;
  const x = (lngToPx(lng) / MW - 0.5) * SX, z = (latToPx(lat) / MH - 0.5) * SZ, y = heightAt(x, z);
  return { name: p.name, priority: p.priority, kind: p.kind, x, y, z, altitude: p.altitude ?? Math.round((y / EX) * 100) * 10, exact: p.altitude != null };
});
const labels = new Labels(document.getElementById('noms'), places, heightAt);
const puigcerda = places.find((p) => p.priority === 4) ?? { x: 0, z: 0 };

let cssW = 1, cssH = 1, dpr = 1, uiScale = 1, quality = 1;   // quality < 1: a softer frame while the view moves on a slow GPU
function openingView() {
  const portrait = cssH > cssW * 1.15;
  cam.fov = (portrait ? 58 : 40) * D;
  // the classic balcony: from above Font-romeu, looking down the valley towards Bellver and the Cadí
  if (portrait) { cam.yaw = 231 * D; cam.pitch = 11.5 * D; cam.dist = 15; cam.tx = puigcerda.x + 0.6; cam.tz = puigcerda.z - 0.6; }
  else { cam.yaw = 238 * D; cam.pitch = 12 * D; cam.dist = 20; cam.tx = puigcerda.x + 2.2; cam.tz = puigcerda.z - 4.7; }
}
function resize() {
  cssW = canvas.clientWidth || innerWidth; cssH = canvas.clientHeight || innerHeight;
  dpr = Math.min(devicePixelRatio || 1, DPR_CAP) * quality;
  const w = Math.round(cssW * dpr), h = Math.round(cssH * dpr);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  uiScale = clamp(Math.min(cssW, cssH) / 390, 1, 1.6);
  cam.fov = (cssH > cssW * 1.15 ? 58 : 40) * D;
  cam.maxDist = cssH > cssW * 1.15 ? 100 : 82;
}
resize(); openingView(); cam.update(cssW, cssH);

// ───────────────────────────── frame ─────────────────────────────
let reveal = still ? 2 : 0, revealStart = 0, needSort = true, lastSort = 0, lastMove = 0, raf = 0, lastT = 0, ready = false;
const sortedAt = { yaw: 1e9, pitch: 0, dist: 0, x: 0, z: 0 };
const minLenPx = [0, 0, 0, 0], maxLenPx = [0, 0, 0, 0];
const tmp = [0, 0, 0];
const hazeCol = [0.78, 0.84, 0.95];

function draw(debug = 0, skip = 0) {
  const W = canvas.width, Hh = canvas.height, F = cam.focal * dpr;
  for (let k = 0; k < 4; k++) { minLenPx[k] = MIN_LEN[k] * uiScale * dpr; maxLenPx[k] = MAX_LEN[k] * uiScale * dpr; }
  gl.viewport(0, 0, W, Hh);
  gl.depthMask(true); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.DEPTH_BUFFER_BIT | (debug ? gl.COLOR_BUFFER_BIT : 0));
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, atlasTex);

  if (!debug) {                                        // 1. bare canvas
    gl.useProgram(progBg.p); gl.uniform1f(progBg.u.uDpr, dpr); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, debug ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);

  // 2. the sky starts where the land ends: find the far shore along the view
  const fx = Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
  let far = -1e9;
  for (const [x, z] of hull) far = Math.max(far, (x - cam.tx) * fx + (z - cam.tz) * fz);
  let horizon = Math.tan(cam.pitch) * cam.focal;      // true horizon, CSS px above the centre
  if (cam.project(cam.tx + fx * far * 0.93, 1.15 * EX, cam.tz + fz * far * 0.93, tmp)) horizon = Math.min(horizon, cssH / 2 - tmp[1]);
  if (!(skip & 1)) {
    const u = progSky.u; gl.useProgram(progSky.p); gl.bindVertexArray(skyVao);
    gl.uniform2f(u.uView, W / 2, Hh / 2); gl.uniform2f(u.uLight, -0.6, 0.8); gl.uniform1f(u.uF, F); gl.uniform1f(u.uYaw, cam.yaw);
    gl.uniform1f(u.uHorizon, horizon * dpr); gl.uniform1f(u.uReveal, reveal); gl.uniform1f(u.uCount, SKY_COUNT); gl.uniform1f(u.uDebug, debug); gl.uniform1i(u.uAtlas, 0);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, SKY_COUNT);
  }
  // 3. land: depth + ground tone
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND);
  if (debug) gl.colorMask(false, false, false, false);
  gl.useProgram(progLand.p); gl.uniformMatrix4fv(progLand.u.uVP, false, cam.vp); gl.uniform1f(progLand.u.uDpr, dpr);
  gl.bindVertexArray(landVao); gl.drawElements(gl.TRIANGLES, landIndexCount, gl.UNSIGNED_INT, 0);
  gl.colorMask(true, true, true, true);
  // 4. paint
  gl.enable(gl.BLEND); gl.depthMask(false); gl.depthFunc(gl.LEQUAL);
  if (!(skip & 2)) {
    const u = progStroke.u; gl.useProgram(progStroke.p); gl.bindVertexArray(strokeVao);
    gl.uniformMatrix4fv(u.uVP, false, cam.vp);
    gl.uniform3fv(u.uEye, cam.eye); gl.uniform3fv(u.uRight, cam.right);
    gl.uniform3f(u.uScale, SX, ELEV_MAX * EX, SZ); gl.uniform3f(u.uOffset, -SX / 2, 0, -SZ / 2);
    gl.uniform2f(u.uView, W / 2, Hh / 2); gl.uniform2f(u.uLight, -0.6, 0.8); gl.uniform1f(u.uF, F);
    gl.uniform4fv(u.uLenUnit, LEN_UNIT); gl.uniform4fv(u.uWidUnit, WID_UNIT); gl.uniform4fv(u.uMinLen, minLenPx); gl.uniform4fv(u.uMaxLen, maxLenPx); gl.uniform4fv(u.uCull, CULL); gl.uniform4fv(u.uRankShift, RANK_SHIFT);
    gl.uniform3f(u.uFog, cam.dist * 0.7, cam.dist + Math.max(12, far), 0.6); gl.uniform3fv(u.uHaze, hazeCol);
    gl.uniform1f(u.uReveal, reveal); gl.uniform1f(u.uDebug, debug); gl.uniform1i(u.uAtlas, 0);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, COUNT);
  }
  gl.bindVertexArray(null); gl.depthMask(true);
}

let dirty = true, drewLast = false, slow = 0, lowMotion = false;
function frame(t) {
  raf = 0;
  const gap = t - (lastT || t), dt = Math.min(50, gap); lastT = t;
  let alive = controls.step(dt);                      // inertia still carrying the view?
  if (alive) { dirty = true; lastMove = performance.now(); needSort = true; }
  const moving = controls.busy;
  // a slow GPU shows as long gaps between consecutive painted frames: from then on, moving views are painted softer
  if (moving && dirty && drewLast && !lowMotion) { if (gap > 27 && gap < 250) { if (++slow >= 8) lowMotion = true; } else slow = Math.max(0, slow - 0.5); }
  const q = moving && lowMotion ? 0.66 : 1;
  if (q !== quality) { quality = q; resize(); dirty = true; }
  cam.update(cssW, cssH);
  if (reveal < 1.5) {
    if (!revealStart) revealStart = t;
    reveal = Math.min(1.5, (t - revealStart) / 1500);
    dirty = alive = true;
  }
  // re-sort when the view has turned enough, or as soon as it rests
  if (needSort) {
    const turned = Math.abs(cam.yaw - sortedAt.yaw) > 7 * D || Math.abs(cam.pitch - sortedAt.pitch) > 6 * D || Math.abs(Math.log(cam.dist / sortedAt.dist)) > 0.25 || Math.hypot(cam.tx - sortedAt.x, cam.tz - sortedAt.z) > cam.dist * 0.2;
    const resting = performance.now() - lastMove > 140 && !moving;
    if (resting || (turned && t - lastSort > 120)) {
      for (let k = 0; k < 4; k++) minLenPx[k] = MIN_LEN[k] * uiScale;
      sortStrokes(cam, minLenPx);
      sortedAt.yaw = cam.yaw; sortedAt.pitch = cam.pitch; sortedAt.dist = cam.dist; sortedAt.x = cam.tx; sortedAt.z = cam.tz;
      lastSort = t; dirty = true; if (resting) needSort = false;
    }
    if (needSort) alive = true;                       // keep ticking (without painting) until the view rests
  }
  if (dirty) { draw(); labels.update(cam); }
  drewLast = dirty; dirty = false;
  if (!ready && reveal >= 1.5) { ready = true; document.documentElement.dataset.ready = 'true'; }
  if (alive || moving) schedule();
}
function schedule() { if (!raf) raf = requestAnimationFrame(frame); }
function request() { dirty = true; schedule(); }
function changed() { lastMove = performance.now(); needSort = true; request(); }

const controls = attachControls(canvas, cam, changed, (x, y) => { if (labels.tap(x, y)) request(); });
addEventListener('resize', () => { resize(); changed(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { lastT = 0; request(); } });
canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
canvas.addEventListener('webglcontextrestored', () => location.reload());
request();

// ───────────────────────────── for measuring ─────────────────────────────
/** Average number of paint layers per pixel in the current view (overdraw), and GPU time for one frame. */
window.__paint = {
  strokes: COUNT, sky: SKY_COUNT, cam,
  overdraw(skip = 0) {
    draw(1, skip);
    const W = canvas.width, Hh = canvas.height, px = new Uint8Array(W * Hh * 4);
    gl.readPixels(0, 0, W, Hh, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let s = 0, mx = 0; for (let i = 0; i < px.length; i += 4) { s += px[i]; if (px[i] > mx) mx = px[i]; }
    draw();
    return { mean: +((s / (W * Hh) / 255) * 64).toFixed(2), max: +((mx / 255) * 64).toFixed(1), pixels: W * Hh };
  },
  frameMs(n = 20) {
    const one = new Uint8Array(4); draw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one);
    const t0 = performance.now();
    for (let i = 0; i < n; i++) { draw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one); }
    return +((performance.now() - t0) / n).toFixed(2);
  },
  sortMs() { const t0 = performance.now(); sortStrokes(cam, minLenPx.map((v) => v / dpr)); return +(performance.now() - t0).toFixed(2); },
  view(o) { Object.assign(cam, o); cam.update(cssW, cssH); changed(); },
  replay() { reveal = 0; revealStart = 0; request(); },
  draw,
};
