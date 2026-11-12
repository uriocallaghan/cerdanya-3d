// «Nit d'estiu» — a midsummer night over the Cerdanya. Raw WebGL2, HDR targets, dual-filter bloom.
import * as S from './shaders.js';

const W = 1280, H = 1024, N = W * H;              // z11 grid (x 1032..1036, y 755..758)
const X0 = 1032 * 256, Y0 = 755 * 256;
const HS = 1.8 / 56.4;                           // world units per metre (1 unit = 1 px ≈ 56.4 m), ×1.8 relief
const CLOUD_Y = 760 * HS;
const MOON_AZ = 210, MOON_EL_SHADE = 30;         // must match scripts/propostes/nit/build.mjs
const MOON_EL_SKY = innerHeight > innerWidth ? 7 : 4.2, MOON_AZ_SKY = 220;
const deg = Math.PI / 180;

const canvas = document.getElementById('c');
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
if (!gl) { document.getElementById('err').style.display = 'grid'; throw new Error('no webgl2'); }
const extF = gl.getExtension('EXT_color_buffer_float');
const extH = extF ? null : gl.getExtension('EXT_color_buffer_half_float');
const HDR = !!(extF || extH);
const FMT = HDR ? gl.RGBA16F : gl.RGBA8;
const coarse = matchMedia('(pointer: coarse)').matches;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ------------------------------------------------------------------ small math
const v3 = (x = 0, y = 0, z = 0) => [x, y, z];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function perspective(o, fovy, asp, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  o.fill(0); o[0] = f / asp; o[5] = f; o[10] = (far + near) * nf; o[11] = -1; o[14] = 2 * far * near * nf; return o;
}
function lookAt(o, e, t, up) {
  const z = norm(sub(e, t)), x = norm(cross(up, z)), y = cross(z, x);
  o[0] = x[0]; o[1] = y[0]; o[2] = z[0]; o[3] = 0; o[4] = x[1]; o[5] = y[1]; o[6] = z[1]; o[7] = 0;
  o[8] = x[2]; o[9] = y[2]; o[10] = z[2]; o[11] = 0; o[12] = -dot(x, e); o[13] = -dot(y, e); o[14] = -dot(z, e); o[15] = 1; return o;
}
function mul(o, a, b) {
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; }
  return o;
}
function invert(o, m) {
  const a = m, b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4], b03 = a[1] * a[6] - a[2] * a[5],
    b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6], b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12],
    b08 = a[8] * a[15] - a[11] * a[12], b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
  const d = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
  o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * d; o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * d; o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * d; o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * d;
  o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * d; o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * d; o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * d; o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * d;
  o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * d; o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * d; o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * d; o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * d;
  o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * d; o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * d; o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * d; o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * d;
  return o;
}
const dirFrom = (az, el) => [Math.sin(az * deg) * Math.cos(el * deg), Math.sin(el * deg), -Math.cos(az * deg) * Math.cos(el * deg)];
let seed = 20240624;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const gauss = () => { let u = 0; while (!u) u = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd()); };

// ------------------------------------------------------------------ GL helpers
function shader(type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); console.error(log, src.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n').slice(0, 20000)); throw new Error(log); }
  return s;
}
function program(vs, fs) {
  const p = gl.createProgram(); gl.attachShader(p, shader(gl.VERTEX_SHADER, vs)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}
function tex(w, h, data, { filter = gl.LINEAR, internal = gl.RGBA8, format = gl.RGBA, type = gl.UNSIGNED_BYTE, wrap = gl.CLAMP_TO_EDGE } = {}) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  return t;
}
function buffer(data, target = gl.ARRAY_BUFFER) { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; }

// ------------------------------------------------------------------ data
const gx = (lng) => ((lng + 180) / 360) * 256 * 2048 - X0;
const gy = (lat) => { const s = Math.sin(lat * deg); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2048 - Y0; };

async function loadPixels(url) {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
  return g.getImageData(0, 0, bmp.width, bmp.height).data;
}

const [px, places] = await Promise.all([loadPixels('./terrain.webp'), fetch('/data/places.geojson').then((r) => r.json())]);

const elev = new Float32Array(N), sdf = new Float32Array(N), Y = new Float32Array(N);
const forest = new Uint8Array(N), water = new Uint8Array(N), rock = new Uint8Array(N), tone = new Uint8Array(N), curvB = new Uint8Array(N), shadowB = new Uint8Array(N);
for (let i = 0; i < N; i++) {
  const o = i * 4, o2 = (i + N) * 4, o3 = (i + 2 * N) * 4;
  elev[i] = (px[o] * 256 + px[o + 1]) / 20;
  sdf[i] = (px[o + 2] - 128) / 8;
  forest[i] = px[o2]; water[i] = px[o2 + 1]; rock[i] = px[o2 + 2];
  tone[i] = px[o3]; curvB[i] = px[o3 + 1]; shadowB[i] = px[o3 + 2];
}
const BOTTOM = CLOUD_Y - 26;
{ // the island skirt: a smooth fall into the sea of clouds (drop field blurred to avoid teeth)
  const drop = new Float32Array(N);
  for (let i = 0; i < N; i++) { const t = clamp(-sdf[i] / 14, 0, 1); drop[i] = t * t; }
  const ds = boxBlur(boxBlur(drop, W, H, 2), W, H, 2);
  // DEM is 0 m beyond a thin margin: extend real heights outward before dropping them
  const ef = Float32Array.from(elev);
  for (let pass = 0; pass < 16; pass++) {
    let changed = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x; if (ef[i] > 0 || sdf[i] < -16) continue;
      let s = 0, c = 0;
      for (const o of [-1, 1, -W, W]) if (ef[i + o] > 0) { s += ef[i + o]; c++; }
      if (c) { ef[i] = -s / c; changed++; }
    }
    for (let i = 0; i < N; i++) if (ef[i] < 0) ef[i] = -ef[i];
    if (!changed) break;
  }
  for (let i = 0; i < N; i++) { const s = sdf[i] >= 0 ? 0 : Math.max(ds[i], drop[i] > 0.98 ? 1 : 0); Y[i] = lerp(ef[i] * HS, BOTTOM, s); }
}
const at = (a, x, y) => a[clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1)];
function sample(a, x, y) {
  x = clamp(x, 0, W - 1.001); y = clamp(y, 0, H - 1.001);
  const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, i = yi * W + xi;
  return lerp(lerp(a[i], a[i + 1], fx), lerp(a[i + W], a[i + W + 1], fx), fy);
}
const heightAt = (wx, wz) => sample(Y, wx + W / 2, wz + H / 2);

function boxBlur(src, w, h, r) {
  const t = new Float32Array(w * h), o = new Float32Array(w * h), k = 2 * r + 1;
  for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += src[y * w + clamp(x, 0, w - 1)]; for (let x = 0; x < w; x++) { t[y * w + x] = s / k; s += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[clamp(y, 0, h - 1) * w + x]; for (let y = 0; y < h; y++) { o[y * w + x] = s / k; s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
  return o;
}

// ---- villages
const villages = places.features.map((f, id) => {
  const [lng, lat] = f.geometry.coordinates, p = f.properties;
  const x = gx(lng), y = gy(lat);
  const alt = p.altitude ?? Math.round(sample(elev, x, y) / 5) * 5;
  return { id, name: p.name, muni: p.municipality, kind: p.kind, pr: p.priority, desc: p.description || '', alt, x, y, wx: x - W / 2, wz: y - H / 2 };
});

// ---- low-res light map: village glow, curvature, mist potential, water proximity (2 px per texel)
const LW = W / 2, LH = H / 2, LN = LW * LH;
const glow = new Float32Array(LN), wsrc = new Float32Array(LN), lowE = new Float32Array(LN);
for (let y = 0; y < LH; y++) for (let x = 0; x < LW; x++) { const i = (2 * y) * W + 2 * x; wsrc[y * LW + x] = water[i] / 255; lowE[y * LW + x] = elev[i]; }
const wprox = boxBlur(boxBlur(wsrc, LW, LH, 3), LW, LH, 3);
const wbig = boxBlur(boxBlur(wsrc, LW, LH, 10), LW, LH, 10);
const SPREAD = { 4: 4.6, 3: 3.0, 2: 1.8, 1: 0.9 };
for (const v of villages) {
  const sg = (SPREAD[v.pr] * 1.7 + 1.6) / 2, amp = [0, .35, .6, .85, 1][v.pr];
  const cx = v.x / 2, cy = v.y / 2, R = Math.ceil(sg * 3);
  for (let y = Math.max(0, (cy - R) | 0); y <= Math.min(LH - 1, cy + R); y++) for (let x = Math.max(0, (cx - R) | 0); x <= Math.min(LW - 1, cx + R); x++) {
    const d2 = (x - cx) ** 2 + (y - cy) ** 2; glow[y * LW + x] += amp * Math.exp(-d2 / (2 * sg * sg));
  }
}
const lmap = new Uint8Array(LN * 4);
for (let i = 0; i < LN; i++) {
  const x = i % LW, y = (i / LW) | 0, j = (2 * y) * W + 2 * x;
  lmap[i * 4] = clamp(glow[i], 0, 1) * 255;
  lmap[i * 4 + 1] = curvB[j];
  const mist = smooth(1330, 1080, lowE[i]) * (0.35 + 0.65 * clamp(wbig[i] * 6, 0, 1)) * (sdf[j] > 0 ? 1 : 0);
  lmap[i * 4 + 2] = clamp(mist, 0, 1) * 255;
  lmap[i * 4 + 3] = clamp(wprox[i] * 3, 0, 1) * 255;
}

// ---- normal map from the final heights (incl. island cliffs)
const nmap = new Uint8Array(N * 4), cmap = new Uint8Array(N * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x;
  const dx = (at(Y, x + 1, y) - at(Y, x - 1, y)) / 2, dz = (at(Y, x, y + 1) - at(Y, x, y - 1)) / 2;
  const l = Math.hypot(dx, 1, dz);
  nmap[i * 4] = (-dx / l * 0.5 + 0.5) * 255; nmap[i * 4 + 1] = (-dz / l * 0.5 + 0.5) * 255;
  nmap[i * 4 + 2] = clamp(128 + sdf[i] * 8, 0, 255); nmap[i * 4 + 3] = shadowB[i];
  cmap[i * 4] = forest[i]; cmap[i * 4 + 1] = water[i]; cmap[i * 4 + 2] = rock[i]; cmap[i * 4 + 3] = tone[i];
}
gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
const tN = tex(W, H, nmap), tC = tex(W, H, cmap), tL = tex(LW, LH, lmap);

// ---- terrain mesh (2 px step), only cells near the island
const STEP = 2;
let bx0 = W, bx1 = 0, by0 = H, by1 = 0;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (sdf[y * W + x] > -15.5) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
bx0 = Math.max(0, bx0 - 2); by0 = Math.max(0, by0 - 2); bx1 = Math.min(W - 1, bx1 + 2); by1 = Math.min(H - 1, by1 + 2);
const GX = Math.floor((bx1 - bx0) / STEP) + 1, GY = Math.floor((by1 - by0) / STEP) + 1;
const tverts = new Float32Array(GX * GY * 3);
for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) {
  const x = bx0 + i * STEP, y = by0 + j * STEP, k = (j * GX + i) * 3;
  tverts[k] = x - W / 2; tverts[k + 1] = at(Y, x, y); tverts[k + 2] = y - H / 2;
}
const tidx = [];
for (let j = 0; j < GY - 1; j++) for (let i = 0; i < GX - 1; i++) {
  const x = bx0 + i * STEP, y = by0 + j * STEP;
  const m = Math.max(at(sdf, x, y), at(sdf, x + STEP, y), at(sdf, x, y + STEP), at(sdf, x + STEP, y + STEP));
  if (m < -15) continue;
  const a = j * GX + i, b = a + 1, c = a + GX, d = c + 1;
  tidx.push(a, c, b, b, c, d);
}
const terrainVAO = gl.createVertexArray(); gl.bindVertexArray(terrainVAO);
buffer(tverts); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
buffer(new Uint32Array(tidx), gl.ELEMENT_ARRAY_BUFFER);
const terrainCount = tidx.length;

// ---- sea of clouds: a gently rolling grid around the island
const SEA = 96, SEAR = 12000;
const seaV = new Float32Array((SEA + 1) * (SEA + 1) * 2), seaI = [];
for (let j = 0; j <= SEA; j++) for (let i = 0; i <= SEA; i++) {
  const u = i / SEA * 2 - 1, v = j / SEA * 2 - 1, k = (j * (SEA + 1) + i) * 2;
  seaV[k] = Math.sign(u) * Math.abs(u) ** 2.6 * SEAR; seaV[k + 1] = Math.sign(v) * Math.abs(v) ** 2.6 * SEAR;   // denser near the island
}
for (let j = 0; j < SEA; j++) for (let i = 0; i < SEA; i++) { const a = j * (SEA + 1) + i, b = a + 1, c = a + SEA + 1, d = c + 1; seaI.push(a, c, b, b, c, d); }
const seaVAO = gl.createVertexArray(); gl.bindVertexArray(seaVAO);
buffer(seaV); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
buffer(new Uint16Array(seaI), gl.ELEMENT_ARRAY_BUFFER);
const seaCount = seaI.length;

// fullscreen triangle
const fsVAO = gl.createVertexArray(); gl.bindVertexArray(fsVAO);
buffer(new Float32Array([-1, -1, 3, -1, -1, 3])); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

// ---- emissive points
const L = [];   // x y z  r g b kind  size phase flicker village
const pushL = (x, y, z, r, g, b, kind, size, phase, flick, vid) => L.push(x, y, z, r, g, b, kind, size, phase, flick, vid);
const okGround = (x, y) => at(sdf, x | 0, y | 0) > 1 && at(water, x | 0, y | 0) < 70;
const COUNT = { 4: 900, 3: 330, 2: 90, 1: 22 };
for (const v of villages) {
  let n = COUNT[v.pr]; if (v.kind === 'neighbourhood') n = 16; if (v.kind === 'isolated_dwelling') n = 5;
  const sg = SPREAD[v.pr];
  for (let k = 0, tries = 0; k < n && tries < n * 12; tries++) {
    const r = Math.abs(gauss()) ** 1.25 * sg, a = rnd() * Math.PI * 2;
    const x = v.x + Math.cos(a) * r, y = v.y + Math.sin(a) * r * 0.85;
    if (!okGround(x, y)) continue;
    const hx = (at(Y, (x | 0) + 1, y | 0) - at(Y, (x | 0) - 1, y | 0)), hz = (at(Y, x | 0, (y | 0) + 1) - at(Y, x | 0, (y | 0) - 1));
    if (Math.hypot(hx, hz) > 2.2) continue;
    // a house: one to four lit windows side by side, sometimes on two floors
    const nw = 1 + Math.floor(rnd() * rnd() * 4.5), ang = rnd() * Math.PI, ca = Math.cos(ang) * 0.075, sa = Math.sin(ang) * 0.075;
    const gy0 = sample(Y, x, y) + 0.09;
    for (let w = 0; w < nw && k < n; w++, k++) {
      const warm = rnd();
      const c = warm < 0.12 ? [5.2, 4.0, 2.6] : warm < 0.18 ? [3.2, 3.4, 3.8] : [6.0, 3.0, 0.95];   // most windows amber, some candle-white, a few tv-blue
      const I = 0.55 + rnd() * 0.75, off = w - (nw - 1) / 2, fl = rnd() < 0.3 ? 0.11 : 0;
      pushL(x - W / 2 + off * ca, gy0 + fl, y - H / 2 + off * sa, c[0] * I, c[1] * I, c[2] * I, 0, 0.055 + rnd() * 0.02, rnd(), warm > 0.12 && warm < 0.18 ? 1 : 0.6, v.id);
    }
  }
  if (v.pr >= 2) {   // a floodlit church tower
    const tx = v.x + (rnd() - 0.5) * 0.8, ty = v.y + (rnd() - 0.5) * 0.8, base = sample(Y, tx, ty);
    const hgt = v.pr >= 3 ? 0.9 : 0.6;
    for (let k = 0; k < 5; k++) pushL(tx - W / 2, base + 0.1 + (k / 4) * hgt, ty - H / 2, 2.3, 1.75, 1.1, 1, v.pr >= 3 ? 0.17 : 0.13, rnd(), 0, v.id);
    pushL(tx - W / 2, base + hgt + 0.18, ty - H / 2, 4.5, 3.2, 1.8, 1, 0.1, rnd(), 0, v.id);
  }
}
// lanterns along the old paths between neighbouring villages
const big = villages.filter((v) => v.pr >= 2 && v.alt < 1500);
for (const v of big) {
  let best = null, bd = 1e9;
  for (const u of villages) { if (u === v || u.pr < 1 || u.alt > 1500) continue; const d = Math.hypot(u.x - v.x, u.y - v.y); if (d > 6 && d < bd && (u.pr >= 2 || d < 30)) { bd = d; best = u; } }
  if (!best || bd > 45) continue;
  const n = Math.floor(bd / 4.5);
  for (let k = 1; k < n; k++) {
    const t = k / n, wob = Math.sin(t * Math.PI) * Math.sin(v.id * 3.1) * bd * 0.12;
    const nx = -(best.y - v.y) / bd, ny = (best.x - v.x) / bd;
    const x = lerp(v.x, best.x, t) + nx * wob, y = lerp(v.y, best.y, t) + ny * wob;
    if (!okGround(x, y)) continue;
    pushL(x - W / 2, sample(Y, x, y) + 0.12, y - H / 2, 4.5, 2.2, 0.7, 2, 0.08, rnd(), 0, -1);
  }
}
// the Sant Joan bonfire on a meadow beside Puigcerdà
function findMeadow(lng, lat) {
  const cx = gx(lng), cy = gy(lat); let best = [cx, cy], bs = -1e9;
  for (let r = 0; r < 14; r++) for (let a = 0; a < 16; a++) {
    const x = cx + Math.cos(a / 16 * Math.PI * 2) * r, y = cy + Math.sin(a / 16 * Math.PI * 2) * r;
    const sc = -at(forest, x | 0, y | 0) - at(water, x | 0, y | 0) * 2 - r * 4 - Math.abs(at(Y, (x | 0) + 1, y | 0) - at(Y, (x | 0) - 1, y | 0)) * 200;
    if (sc > bs) { bs = sc; best = [x, y]; }
  }
  return best;
}
const [fx, fy] = findMeadow(1.9125, 42.4262);
const FIRE = [fx - W / 2, sample(Y, fx, fy), fy - H / 2];
for (let k = 0; k < 7; k++) pushL(FIRE[0] + (rnd() - .5) * .3, FIRE[1] + .1 + rnd() * .2, FIRE[2] + (rnd() - .5) * .3, 9, 4.2, 1.1, 2, 0.26, rnd(), 0, -2);
for (let k = 0; k < 90; k++) pushL(FIRE[0] + (rnd() - .5) * .45, FIRE[1] + .05, FIRE[2] + (rnd() - .5) * .45, 1, 1, 1, 3, 0.30, rnd(), 0, -2);
for (let k = 0; k < 170; k++) pushL(FIRE[0] + (rnd() - .5) * .3, FIRE[1] + .4, FIRE[2] + (rnd() - .5) * .3, 7, 2.6, .5, 4, 0.05, rnd(), 0, -2);
const lightsData = new Float32Array(L);
const lightsCount = L.length / 11;
const lightsVAO = gl.createVertexArray(); gl.bindVertexArray(lightsVAO);
buffer(lightsData);
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 44, 0);
gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 44, 12);
gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 44, 28);

// ---- fireflies: thousands over the meadows of the plain, densest by the water
const NF = coarse ? 9000 : 16000;
const cdf = new Float32Array(LN); let acc = 0;
for (let i = 0; i < LN; i++) {
  const x = i % LW, y = (i / LW) | 0, j = (2 * y) * W + 2 * x;
  if (sdf[j] < 2 || water[j] > 60) { cdf[i] = acc; continue; }
  const meadow = (1 - forest[j] / 255 * 0.8) * (1 - rock[j] / 255);
  const low = smooth(1750, 1150, elev[j]);
  acc += meadow * low * (0.15 + 3 * clamp(wprox[i] * 3, 0, 1)) + 0.004 * low;
  cdf[i] = acc;
}
const flies = new Float32Array(NF * 7);
const pickCell = () => { const r = rnd() * acc; let lo = 0, hi = LN - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m] < r) lo = m + 1; else hi = m; } return lo; };
const clusters = [];
for (let c = 0; c < (coarse ? 260 : 420); c++) { const i = pickCell(); clusters.push([(i % LW) * 2 + 1, ((i / LW) | 0) * 2 + 1, 0.8 + rnd() * rnd() * 4.5]); }
for (let k = 0; k < NF; k++) {
  let x, y;
  if (rnd() < 0.8) {
    const c = clusters[(rnd() * clusters.length) | 0];
    for (let t = 0; t < 6; t++) { x = c[0] + gauss() * c[2]; y = c[1] + gauss() * c[2]; if (at(sdf, x | 0, y | 0) > 1 && at(water, x | 0, y | 0) < 90) break; }
  } else { const i = pickCell(); x = (i % LW) * 2 + rnd() * 2; y = ((i / LW) | 0) * 2 + rnd() * 2; }
  const o = k * 7;
  flies[o] = x - W / 2; flies[o + 1] = sample(Y, x, y) + 0.1 + rnd() ** 2 * 1.4; flies[o + 2] = y - H / 2;
  flies[o + 3] = rnd(); flies[o + 4] = 0.17 + rnd() * 0.16; flies[o + 5] = 0.2 + rnd() * 0.55; flies[o + 6] = rnd() ** 2;
}
const fliesVAO = gl.createVertexArray(); gl.bindVertexArray(fliesVAO);
buffer(flies);
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 12);
gl.bindVertexArray(null);

// ------------------------------------------------------------------ programs
const P = {
  terrain: program(S.terrainVS, S.terrainFS),
  sea: program(S.seaVS, S.seaFS),
  sky: program(S.skyVS, S.skyFS),
  lights: program(S.lightsVS, S.lightsFS),
  flies: program(S.fliesVS, S.fliesFS),
  down: program(S.fullVS, S.downFS),
  up: program(S.fullVS, S.upFS),
  comp: program(S.fullVS, S.compFS),
};

// ------------------------------------------------------------------ render targets
let RW = 0, RH = 0, DPR = 1, samples = 0;
const RT = { msFbo: null, msColor: null, msDepth: null, sceneFbo: null, sceneTex: null, sceneDepth: null, mips: [] };
try { samples = Math.min(4, (gl.getInternalformatParameter(gl.RENDERBUFFER, FMT, gl.SAMPLES) || [0])[0] || 0); } catch { samples = 0; }
function targets() {
  for (const k of ['msColor', 'msDepth', 'sceneDepth']) if (RT[k]) gl.deleteRenderbuffer(RT[k]);
  for (const k of ['msFbo', 'sceneFbo']) if (RT[k]) gl.deleteFramebuffer(RT[k]);
  if (RT.sceneTex) gl.deleteTexture(RT.sceneTex);
  for (const m of RT.mips) { gl.deleteTexture(m.t); gl.deleteFramebuffer(m.f); }
  RT.mips = [];
  RT.sceneTex = tex(RW, RH, null, { internal: FMT, type: HDR ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE });
  RT.sceneFbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, RT.sceneFbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, RT.sceneTex, 0);
  if (samples > 1) {
    RT.msFbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, RT.msFbo);
    RT.msColor = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, RT.msColor);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, FMT, RW, RH);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, RT.msColor);
    RT.msDepth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, RT.msDepth);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, RW, RH);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, RT.msDepth);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { samples = 0; return targets(); }
  } else {
    RT.msFbo = null;
    RT.sceneDepth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, RT.sceneDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, RW, RH);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, RT.sceneDepth);
  }
  let w = RW >> 1, h = RH >> 1;
  for (let i = 0; i < 6 && w >= 4 && h >= 4; i++, w >>= 1, h >>= 1) {
    const t = tex(w, h, null, { internal: FMT, type: HDR ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE });
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    RT.mips.push({ t, f, w, h });
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}
let cssW = 0, cssH = 0;
function resize() {
  cssW = innerWidth; cssH = innerHeight;
  DPR = Math.min(devicePixelRatio || 1, typeof dprCap === 'number' ? dprCap : 1.5);
  const w = Math.round(cssW * DPR), h = Math.round(cssH * DPR);
  if (w === RW && h === RH) return;
  RW = canvas.width = w; RH = canvas.height = h;
  targets(); dirty = true;
}

// ------------------------------------------------------------------ camera
const cam = { tx: 0, tz: 0, ty: 0, yaw: 0, pitch: 0, dist: 0 };
const startView = () => {
  const p = villages.find((v) => v.name === 'Puigcerdà');
  const portrait = innerHeight > innerWidth;
  // looking south-west down the plain toward the moon, the Cadí wall on the left
  Object.assign(cam, portrait
    ? { tx: p.wx - 80, tz: p.wz + 45, yaw: 226, pitch: 16, dist: 330 }
    : { tx: p.wx - 70, tz: p.wz + 40, yaw: 226, pitch: 14, dist: 430 });
};
startView();
const view = new Float32Array(16), proj = new Float32Array(16), VP = new Float32Array(16), invVP = new Float32Array(16);
let eye = v3(), fovy = 1, pxScale = 1;
function updateCamera() {
  cam.dist = clamp(cam.dist, 40, 1900); cam.pitch = clamp(cam.pitch, lerp(9, 46, smooth(380, 1500, cam.dist)), 78);
  cam.tx = clamp(cam.tx, -420, 460); cam.tz = clamp(cam.tz, -400, 300);
  const gy = Math.max(heightAt(cam.tx, cam.tz), CLOUD_Y);
  cam.ty = lerp(cam.ty || gy, gy, 0.25);
  const f = dirFrom(cam.yaw, -cam.pitch);
  eye = [cam.tx - f[0] * cam.dist, cam.ty - f[1] * cam.dist, cam.tz - f[2] * cam.dist];
  const ground = Math.max(heightAt(eye[0], eye[2]), CLOUD_Y + 6) + 4;
  if (eye[1] < ground) eye[1] = ground;
  const asp = RW / RH;
  fovy = (asp < 1 ? 56 : 42) * deg;
  perspective(proj, fovy, asp, Math.max(0.5, cam.dist * 0.01), 30000);
  lookAt(view, eye, [cam.tx, cam.ty, cam.tz], [0, 1, 0]);
  mul(VP, proj, view); invert(invVP, VP);
  pxScale = RH / (2 * Math.tan(fovy / 2));
}
function project(x, y, z, out) {
  const m = VP, cw = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (cw <= 0.1) { out[2] = -1; return out; }
  out[0] = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / cw * 0.5 + 0.5) * cssW;
  out[1] = (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / cw * 0.5) * cssH;
  out[2] = cw; return out;
}
function rayAt(sx, sy) {
  const nx = sx / cssW * 2 - 1, ny = 1 - sy / cssH * 2, m = invVP;
  const tp = (x, y, z) => { const w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w]; };
  const a = tp(nx, ny, -1), b = tp(nx, ny, 1);
  return { o: a, d: norm(sub(b, a)) };
}
function planeHit(sx, sy, py) {
  const { o, d } = rayAt(sx, sy);
  if (d[1] > -0.02) { const t = 2500; return [o[0] + d[0] * t, py, o[2] + d[2] * t]; }
  const t = (py - o[1]) / d[1];
  return [o[0] + d[0] * t, py, o[2] + d[2] * t];
}
function occluded(x, y, z) {
  const dx = eye[0] - x, dy = eye[1] - y, dz = eye[2] - z, L = Math.hypot(dx, dy, dz);
  const steps = 22;
  for (let k = 1; k <= steps; k++) {
    const t = (k / steps) ** 1.6 * Math.min(L, 900) / L;
    const px = x + dx * t, py = y + dy * t, pz = z + dz * t;
    if (heightAt(px, pz) > py + 0.4) return true;
  }
  return false;
}

// ------------------------------------------------------------------ labels & lantern card
const labelsEl = document.getElementById('labels');
const LB = villages.map((v) => {
  const el = document.createElement('div'); el.className = `lb p${v.pr}`; el.textContent = v.name; labelsEl.appendChild(el);
  const fs = { 4: 19, 3: 16, 2: 13.5, 1: 11.5 }[v.pr];
  return { v, el, w: v.name.length * fs * 0.52 + 6, h: fs * 1.25, on: false, x: -1, y: -1, wy: 0 };
});
for (const b of LB) { b.wy = sample(Y, b.v.x, b.v.y) + (b.v.pr >= 2 ? 1.9 : 0.9); }
const order = [...LB].sort((a, b) => b.v.pr - a.v.pr || a.v.id - b.v.id);
const tmp = [0, 0, 0];
let selected = null, selAmt = 0;
let cardRect = null;
function updateLabels() {
  const rects = cardRect ? [cardRect] : [];
  const capP = cam.dist < 230 ? 1 : 2;
  for (const b of order) {
    let show = false;
    const v = b.v;
    if (v.pr >= capP || b.v === selected) {
      project(v.wx, b.wy, v.wz, tmp);
      if (tmp[2] > 0) {
        const near = tmp[2];
        const lodOk = v.pr >= 2 || near < 330 || b.v === selected;
        const x = tmp[0], y = tmp[1];
        if (lodOk && x - b.w / 2 > 4 && x + b.w / 2 < cssW - 4 && y > 64 && y < cssH - 10) {
          const r = [x - b.w / 2 - 3, y - b.h - 2, x + b.w / 2 + 3, y + 2];
          if ((b.v === selected || !rects.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) && !occluded(v.wx, b.wy, v.wz)) {
            rects.push(r); show = true;
            const nx = Math.round((x - b.w / 2) * 2) / 2, ny = Math.round((y - b.h) * 2) / 2;
            if (nx !== b.x || ny !== b.y) { b.el.style.transform = `translate3d(${nx}px,${ny}px,0)`; b.x = nx; b.y = ny; }
          }
        }
      }
    }
    if (show !== b.on) { b.on = show; b.el.classList.toggle('on', show); }
  }
}
const card = document.getElementById('card');
card.querySelector('.x').addEventListener('click', (e) => { e.stopPropagation(); select(null); });
function select(v) {
  if (selected) LB[selected.id].el.classList.remove('sel');
  selected = v;
  if (!v) { card.classList.remove('on'); cardRect = null; dirty = true; return; }
  LB[v.id].el.classList.add('sel');
  card.querySelector('h2').textContent = v.name;
  const fmt = new Intl.NumberFormat('ca').format(v.alt);
  card.querySelector('.alt').textContent = `${fmt} m${v.muni && v.muni !== v.name ? ' · ' + v.muni : ''}`;
  const first = (v.desc.match(/^.*?[.!?](\s|$)/) || [v.desc])[0].trim();
  card.querySelector('p').textContent = first;
  card.classList.add('on');
  selAmt = 0; dirty = true;
}
function placeCard() {
  if (!selected) return;
  const b = LB[selected.id];
  project(selected.wx, b.wy - 0.6, selected.wz, tmp);
  const cw = 236, ch = card.offsetHeight || 140;
  let x = tmp[0] - cw / 2, y = tmp[1] - ch - 44;
  x = clamp(x, 10, cssW - cw - 10); y = clamp(y, 60, cssH - ch - 20);
  card.style.transform = `translate3d(${x}px,${y}px,0)`;
  cardRect = [x - 4, y - 8, x + cw + 4, y + ch + 4];
  card.querySelector('.string').style.left = `${clamp(tmp[0] - x, 20, cw - 20)}px`;
}
function pick(sx, sy) {
  let best = null, bd = 30;
  for (const b of LB) {
    project(b.v.wx, b.wy - 1, b.v.wz, tmp);
    if (tmp[2] <= 0) continue;
    let d = Math.hypot(tmp[0] - sx, tmp[1] - sy);
    if (b.on) { const lx = b.x + b.w / 2, ly = b.y + b.h / 2; d = Math.min(d, Math.hypot(lx - sx, (ly - sy) * 1.6) * 0.8); }
    d -= b.v.pr * 2;
    if (d < bd && !occluded(b.v.wx, b.wy, b.v.wz)) { bd = d; best = b.v; }
  }
  select(best);
}

// ------------------------------------------------------------------ input
const pts = new Map();
let gesture = null, dirty = true, lastInput = 0, vel = [0, 0];
const hint = document.getElementById('hint');
const hideHint = () => hint.classList.add('off');
setTimeout(hideHint, 7000);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now(), btn: e.button, mods: e.shiftKey || e.ctrlKey || e.altKey });
  beginGesture(); vel = [0, 0]; hideHint();
});
canvas.addEventListener('pointermove', (e) => {
  const p = pts.get(e.pointerId); if (!p) return;
  p.x = e.clientX; p.y = e.clientY; moveGesture(); lastInput = performance.now(); dirty = true;
});
const up = (e) => {
  const p = pts.get(e.pointerId); if (!p) return;
  pts.delete(e.pointerId);
  if (pts.size === 0 && Math.hypot(p.x - p.x0, p.y - p.y0) < 7 && performance.now() - p.t0 < 450 && gesture && !gesture.multi) pick(p.x, p.y);
  beginGesture();
};
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
function beginGesture() {
  const a = [...pts.values()];
  if (a.length === 0) { gesture = gesture && { multi: gesture.multi }; return; }
  if (a.length === 1) {
    const p = a[0];
    gesture = { multi: gesture?.multi && pts.size > 0, orbit: p.btn === 2 || p.mods, x: p.x, y: p.y, grab: planeHit(p.x, p.y, cam.ty), yaw: cam.yaw, pitch: cam.pitch };
  } else {
    const [p, q] = a;
    gesture = { multi: true, cx: (p.x + q.x) / 2, cy: (p.y + q.y) / 2, d: Math.hypot(q.x - p.x, q.y - p.y), ang: Math.atan2(q.y - p.y, q.x - p.x), dist: cam.dist, yaw: cam.yaw, pitch: cam.pitch, grab: planeHit((p.x + q.x) / 2, (p.y + q.y) / 2, cam.ty) };
  }
}
function moveGesture() {
  const a = [...pts.values()]; if (!gesture || !a.length) return;
  if (a.length === 1 && gesture.grab && !gesture.d) {
    const p = a[0];
    if (gesture.orbit) { cam.yaw = gesture.yaw + (p.x - gesture.x) * 0.3; cam.pitch = gesture.pitch + (p.y - gesture.y) * 0.2; return; }
    updateCamera();
    const h = planeHit(p.x, p.y, cam.ty);
    const dx = gesture.grab[0] - h[0], dz = gesture.grab[2] - h[2];
    cam.tx += dx; cam.tz += dz; vel = [dx, dz];
  } else if (a.length >= 2 && gesture.d) {
    const [p, q] = a;
    const d = Math.hypot(q.x - p.x, q.y - p.y), ang = Math.atan2(q.y - p.y, q.x - p.x);
    const cx = (p.x + q.x) / 2, cy = (p.y + q.y) / 2;
    cam.dist = gesture.dist * gesture.d / Math.max(20, d);
    let da = ang - gesture.ang; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
    cam.yaw = gesture.yaw - da / deg;
    cam.pitch = gesture.pitch + (cy - gesture.cy) * 0.18;
    updateCamera();
    const h = planeHit(cx, cy, cam.ty);
    cam.tx += gesture.grab[0] - h[0]; cam.tz += gesture.grab[2] - h[2];
  }
}
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const k = Math.exp(clamp(e.deltaY, -120, 120) * (e.ctrlKey ? 0.01 : 0.0018));
  updateCamera();
  const before = planeHit(e.clientX, e.clientY, cam.ty);
  cam.dist *= k; updateCamera();
  const after = planeHit(e.clientX, e.clientY, cam.ty);
  cam.tx += before[0] - after[0]; cam.tz += before[2] - after[2];
  dirty = true; lastInput = performance.now(); hideHint();
}, { passive: false });
addEventListener('keydown', (e) => {
  const s = cam.dist * 0.05;
  const f = dirFrom(cam.yaw, 0), r = [-f[2], 0, f[0]];
  if (e.key === 'ArrowUp' || e.key === 'w') { cam.tx += f[0] * s; cam.tz += f[2] * s; }
  else if (e.key === 'ArrowDown' || e.key === 's') { cam.tx -= f[0] * s; cam.tz -= f[2] * s; }
  else if (e.key === 'ArrowLeft' || e.key === 'a') { cam.tx -= r[0] * s; cam.tz -= r[2] * s; }
  else if (e.key === 'ArrowRight' || e.key === 'd') { cam.tx += r[0] * s; cam.tz += r[2] * s; }
  else if (e.key === 'q') cam.yaw -= 4; else if (e.key === 'e') cam.yaw += 4;
  else if (e.key === '+' || e.key === '=') cam.dist *= 0.88; else if (e.key === '-') cam.dist *= 1.14;
  else if (e.key === 'Escape') select(null);
  else return;
  dirty = true; lastInput = performance.now();
});

// moon phase toggle
const moonBtn = document.getElementById('moon');
let moonTarget = 1, moon = 1;
moonBtn.addEventListener('click', () => {
  moonTarget = moonTarget > 0.5 ? 0 : 1;
  moonBtn.setAttribute('aria-pressed', moonTarget < 0.5 ? 'true' : 'false');
  moonBtn.querySelector('span').textContent = moonTarget > 0.5 ? 'Lluna plena' : 'Lluna nova';
  dirty = true;
});

// ------------------------------------------------------------------ frame
const POLE = norm(cross(dirFrom(196, -4), dirFrom(250, 42)));
const moonDir = dirFrom(MOON_AZ_SKY, MOON_EL_SKY), lightDir = dirFrom(MOON_AZ, MOON_EL_SHADE);
let meteor = { t: -1, next: 6 + rnd() * 6, a: [0, 0, 0], b: [0, 0, 0] };
let time = reduced ? 41.3 : 0, lastNow = performance.now(), lastDraw = 0, readySet = false;
const PX_MIN = 1.5 * DPR;

function draw() {
  updateCamera();
  // ---- scene pass
  gl.bindFramebuffer(gl.FRAMEBUFFER, samples > 1 ? RT.msFbo : RT.sceneFbo);
  gl.viewport(0, 0, RW, RH);
  gl.clearColor(0.01, 0.015, 0.04, 1); gl.clearDepth(1);
  gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND);
  gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);

  const common = (pr) => {
    const u = pr.u;
    gl.uniform1f(u.uTime, time); gl.uniform1f(u.uMoon, moon);
    gl.uniform3fv(u.uMoonDir, moonDir); gl.uniform3fv(u.uLightDir, lightDir); gl.uniform3fv(u.uCamPos, eye);
  };
  // terrain
  let pr = P.terrain; gl.useProgram(pr.p); common(pr);
  gl.uniformMatrix4fv(pr.u.uVP, false, VP);
  gl.uniform2f(pr.u.uWorld, W, H); gl.uniform1f(pr.u.uHS, HS); gl.uniform1f(pr.u.uCloudY, CLOUD_Y);
  const fireI = reduced ? 1 : 0.85 + 0.15 * Math.sin(time * 11) * Math.sin(time * 7.3);
  gl.uniform4f(pr.u.uFire, FIRE[0], FIRE[1] + 0.6, FIRE[2], fireI * 4.0);
  if (selected) gl.uniform4f(pr.u.uSelGlow, selected.wx, 0, selected.wz, selAmt); else gl.uniform4f(pr.u.uSelGlow, 0, 0, 0, 0);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tN); gl.uniform1i(pr.u.tN, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tC); gl.uniform1i(pr.u.tC, 1);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tL); gl.uniform1i(pr.u.tL, 2);
  gl.bindVertexArray(terrainVAO); gl.drawElements(gl.TRIANGLES, terrainCount, gl.UNSIGNED_INT, 0);
  // sea of clouds
  gl.disable(gl.CULL_FACE);
  pr = P.sea; gl.useProgram(pr.p); common(pr);
  gl.uniformMatrix4fv(pr.u.uVP, false, VP); gl.uniform1f(pr.u.uCloudY, CLOUD_Y);
  gl.bindVertexArray(seaVAO); gl.drawElements(gl.TRIANGLES, seaCount, gl.UNSIGNED_SHORT, 0);
  // sky
  gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
  pr = P.sky; gl.useProgram(pr.p); common(pr);
  gl.uniformMatrix4fv(pr.u.uInvVP, false, invVP); gl.uniform1f(pr.u.uPix, fovy / RH); gl.uniform3fv(pr.u.uPole, POLE);
  if (meteor.t >= 0) {
    const p = clamp(meteor.t / 0.9, 0, 1), alpha = Math.sin(p * Math.PI);
    gl.uniform4f(pr.u.uMeteorA, meteor.a[0], meteor.a[1], meteor.a[2], p); gl.uniform4f(pr.u.uMeteorB, meteor.b[0], meteor.b[1], meteor.b[2], alpha);
  } else { gl.uniform4f(pr.u.uMeteorA, 0, 1, 0, 0); gl.uniform4f(pr.u.uMeteorB, 0, 1, 0, 0); }
  gl.bindVertexArray(fsVAO); gl.drawArrays(gl.TRIANGLES, 0, 3);
  // emissive points (additive)
  gl.depthFunc(gl.LESS); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  pr = P.lights; gl.useProgram(pr.p);
  gl.uniformMatrix4fv(pr.u.uVP, false, VP); gl.uniform1f(pr.u.uTime, time); gl.uniform1f(pr.u.uPxScale, pxScale);
  gl.uniform1f(pr.u.uMinPx, 1.5 * DPR); gl.uniform1f(pr.u.uSel, selected ? selected.id : -9); gl.uniform1f(pr.u.uSelAmt, selAmt);
  gl.bindVertexArray(lightsVAO); gl.drawArrays(gl.POINTS, 0, lightsCount);
  pr = P.flies; gl.useProgram(pr.p);
  gl.uniformMatrix4fv(pr.u.uVP, false, VP); gl.uniform1f(pr.u.uTime, time); gl.uniform1f(pr.u.uPxScale, pxScale);
  gl.uniform1f(pr.u.uMinPx, 1.25 * DPR); gl.uniform1f(pr.u.uMoon, moon);
  gl.bindVertexArray(fliesVAO); gl.drawArrays(gl.POINTS, 0, NF);
  gl.disable(gl.BLEND); gl.depthMask(true); gl.disable(gl.DEPTH_TEST);

  if (samples > 1) {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, RT.msFbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, RT.sceneFbo);
    gl.blitFramebuffer(0, 0, RW, RH, 0, 0, RW, RH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }
  // ---- bloom: dual-filter mip chain at half resolution
  gl.bindVertexArray(fsVAO);
  pr = P.down; gl.useProgram(pr.p); gl.uniform1i(pr.u.tSrc, 0); gl.activeTexture(gl.TEXTURE0);
  let src = RT.sceneTex, sw = RW, sh = RH;
  RT.mips.forEach((m, i) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, m.f); gl.viewport(0, 0, m.w, m.h);
    gl.bindTexture(gl.TEXTURE_2D, src); gl.uniform2f(pr.u.uTexel, 1 / sw, 1 / sh); gl.uniform1f(pr.u.uPrefilter, i === 0 ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3); src = m.t; sw = m.w; sh = m.h;
  });
  pr = P.up; gl.useProgram(pr.p); gl.uniform1i(pr.u.tSrc, 0);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  for (let i = RT.mips.length - 2; i >= 0; i--) {
    const m = RT.mips[i], s = RT.mips[i + 1];
    gl.bindFramebuffer(gl.FRAMEBUFFER, m.f); gl.viewport(0, 0, m.w, m.h);
    gl.bindTexture(gl.TEXTURE_2D, s.t); gl.uniform2f(pr.u.uTexel, 1 / s.w, 1 / s.h); gl.uniform1f(pr.u.uWeight, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  gl.disable(gl.BLEND);
  // ---- composite
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, RW, RH);
  pr = P.comp; gl.useProgram(pr.p);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, RT.sceneTex); gl.uniform1i(pr.u.tScene, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, RT.mips[0].t); gl.uniform1i(pr.u.tBloom, 1);
  gl.uniform1f(pr.u.uBloom, 0.12); gl.uniform1f(pr.u.uExposure, 0.9); gl.uniform1f(pr.u.uTime, time); gl.uniform1f(pr.u.uScale, 1);
  gl.uniform2f(pr.u.uRes, RW, RH);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  placeCard(); updateLabels();
}

let slowFrames = 0, dprCap = 1.5;
function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden) { lastNow = now; return; }
  const dt = Math.min(0.1, (now - lastNow) / 1000);
  const busy = pts.size > 0 || now - lastInput < 300 || Math.abs(moon - moonTarget) > 0.002 || (selected && selAmt < 0.999) || Math.hypot(vel[0], vel[1]) > 0.01;
  if (reduced) { if (!dirty && !busy) { lastNow = now; return; } }
  else if (!busy && !dirty && now - lastDraw < 32) return;
  if (busy && now - lastNow < 300) { slowFrames = now - lastNow > 48 ? slowFrames + 1 : Math.max(0, slowFrames - 1); if (slowFrames > 40 && dprCap > 1) { dprCap = 1; slowFrames = 0; resize(); } }
  lastNow = now; lastDraw = now;
  if (!reduced) time += dt;
  moon += (moonTarget - moon) * (reduced ? 1 : 1 - Math.exp(-dt * 2.5));
  if (selected) selAmt = reduced ? 1 : Math.min(1, selAmt + dt * 1.6);
  if (pts.size === 0 && Math.hypot(vel[0], vel[1]) > 0.01 && !reduced) { cam.tx += vel[0]; cam.tz += vel[1]; vel[0] *= 0.9; vel[1] *= 0.9; }
  // shooting stars
  if (!reduced) {
    if (meteor.t >= 0) { meteor.t += dt; if (meteor.t > 0.9) { meteor.t = -1; meteor.next = time + 8 + rnd() * 14; } }
    else if (time > meteor.next) {
      const az = cam.yaw + (rnd() - 0.5) * 70, el = 20 + rnd() * 22;
      meteor = { t: 0, next: 0, a: dirFrom(az, el), b: dirFrom(az + (rnd() < 0.5 ? -1 : 1) * (9 + rnd() * 8), el - 7 - rnd() * 5) };
    }
  }
  draw();
  dirty = false;
  if (!readySet) { readySet = true; requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; }); }
}
addEventListener('resize', () => { resize(); dirty = true; });
document.addEventListener('visibilitychange', () => { lastNow = performance.now(); dirty = true; });
resize();
window.__nit = { cam, villages, view: (dx, dz, dist, pitch, yaw) => { const p = villages.find((v) => v.name === 'Puigcerdà'); Object.assign(cam, { tx: p.wx + dx, tz: p.wz + dz, dist, pitch, yaw }); dirty = true; return 1; }, select: (n) => select(villages.find((v) => v.name === n)), setMoon: (m) => { moonTarget = moon = m; dirty = true; }, info: () => ({ HDR, samples, lightsCount, NF, RW, RH, terrainTris: terrainCount / 3 }) };
requestAnimationFrame(frame);
