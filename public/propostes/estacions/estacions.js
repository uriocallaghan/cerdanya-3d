// Estacions — the Cerdanya through one year, scrubbed with a finger. Raw WebGL2.
import * as S from './shaders.js';
import { MESOS, MESOS_A, FRASES, NOTES, buildLUT, globalsAt } from './seasons.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#c');
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance', stencil: false });
const qs = new URLSearchParams(location.search);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (!gl) { $('#msg').textContent = 'Aquest navegador no té WebGL2.'; throw new Error('no webgl2'); }

const EX = 1.8, H0 = 900, BASE = -17, SEA = -6.5;
const mobile = matchMedia('(pointer: coarse)').matches || innerWidth < 700;
let dpr = Math.min(window.devicePixelRatio || 1, qs.get('dpr') ? +qs.get('dpr') : mobile ? 1.75 : 2);
const dprMin = 1.2;

// ---------------------------------------------------------------- utilities
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mat = {
  persp(fy, asp, n, f) { const t = 1 / Math.tan(fy / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]); },
  look(e, c, u) {
    let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2]; let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
    let xx = u[1] * zz - u[2] * zy, xy = u[2] * zx - u[0] * zz, xz = u[0] * zy - u[1] * zx; l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0, -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1]);
  },
  mul(a, b, o = new Float32Array(16)) { for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; },
  inv(m, o = new Float32Array(16)) {
    const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    const d = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
    o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * d; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * d; o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * d; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * d;
    o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * d; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * d; o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * d; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * d;
    o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * d; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * d; o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * d; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * d;
    o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * d; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * d; o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * d; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * d;
    return o;
  },
};

function compile(vs, fs, name) {
  const mk = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(sh); console.error(name, log); throw new Error(name + ': ' + log); } return sh; };
  const p = gl.createProgram();
  gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(name + ' link: ' + gl.getProgramInfoLog(p));
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace('[0]', '')] = gl.getUniformLocation(p, info.name); }
  const a = {}, na = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
  for (let i = 0; i < na; i++) { const info = gl.getActiveAttrib(p, i); a[info.name] = gl.getAttribLocation(p, info.name); }
  return { p, u, a, name };
}
function tex2D(w, h, internal, format, type, data, { filter = gl.LINEAR, wrap = gl.CLAMP_TO_EDGE, mip = false } = {}) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  if (mip) gl.generateMipmap(gl.TEXTURE_2D);
  return t;
}
async function pixels(url) {
  const blob = await (await fetch(url)).blob();
  const bm = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bm, 0, 0);
  return g.getImageData(0, 0, bm.width, bm.height).data;
}

// ---------------------------------------------------------------- noise texture (tileable)
function makeNoise() {
  const N = 256, out = new Uint8Array(N * N * 4);
  const layer = (seed, periods, weights) => {
    const r = rng(seed), f = new Float32Array(N * N);
    periods.forEach((P, k) => {
      const g = new Float32Array(P * P); for (let i = 0; i < P * P; i++) g[i] = r();
      const cell = N / P;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const fx = x / cell, fy = y / cell, ix = Math.floor(fx), iy = Math.floor(fy);
        let tx = fx - ix, ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
        const a = g[(iy % P) * P + (ix % P)], b = g[(iy % P) * P + ((ix + 1) % P)], c = g[((iy + 1) % P) * P + (ix % P)], d = g[((iy + 1) % P) * P + ((ix + 1) % P)];
        f[y * N + x] += weights[k] * (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty);
      }
    });
    let lo = 1e9, hi = -1e9; for (const v of f) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    for (let i = 0; i < N * N; i++) f[i] = (f[i] - lo) / (hi - lo);
    return f;
  };
  const R = layer(11, [4, 8, 16, 32, 64], [0.45, 0.25, 0.15, 0.1, 0.05]);
  const G = layer(23, [4, 8, 16, 32, 64], [0.4, 0.28, 0.17, 0.1, 0.05]);
  const B = layer(37, [32, 64, 128], [0.5, 0.3, 0.2]);
  const r = rng(99);
  for (let i = 0; i < N * N; i++) { out[i * 4] = R[i] * 255; out[i * 4 + 1] = G[i] * 255; out[i * 4 + 2] = B[i] * 255; out[i * 4 + 3] = r() * 255; }
  return tex2D(N, N, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, out, { wrap: gl.REPEAT, mip: true });
}


// ---------------------------------------------------------------- cloud-heap texture (tileable): normal.xz, height, crease
function makeHeaps() {
  const N = 256, Hh = new Float32Array(N * N), r = rng(5);
  const stamp = (n, rmin, rmax, lift) => {
    for (let k = 0; k < n; k++) {
      const cx = r() * N, cy = r() * N, rad = rmin + r() * (rmax - rmin);
      const base = lift ? Hh[(Math.floor(cy) % N) * N + (Math.floor(cx) % N)] * lift : 0;
      const R0 = Math.ceil(rad);
      for (let y = -R0; y <= R0; y++) for (let x = -R0; x <= R0; x++) {
        const q = rad * rad - x * x - y * y; if (q <= 0) continue;
        const i = (((Math.floor(cy) + y) % N + N) % N) * N + (((Math.floor(cx) + x) % N + N) % N);
        const h = base + Math.sqrt(q) * 0.8;
        if (h > Hh[i]) Hh[i] = h;
      }
    }
  };
  stamp(26, 30, 46, 0); stamp(120, 11, 20, 0.86); stamp(420, 4, 9, 0.93);
  let hi = 0; for (const v of Hh) hi = Math.max(hi, v);
  const out = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, h = (k) => Hh[k];
    const dx = (h(y * N + (x + 1) % N) - h(y * N + (x + N - 1) % N)) / 2, dy = (h(((y + 1) % N) * N + x) - h(((y + N - 1) % N) * N + x)) / 2;
    const l = Math.hypot(dx, dy, 1);
    // crease: how far below the local max of the neighbourhood
    let mx = 0; for (let k = -3; k <= 3; k++) { mx = Math.max(mx, Hh[y * N + (x + k + N) % N], Hh[((y + k + N) % N) * N + x]); }
    out[i * 4] = ((-dx / l) * 0.5 + 0.5) * 255; out[i * 4 + 1] = ((-dy / l) * 0.5 + 0.5) * 255;
    out[i * 4 + 2] = (Hh[i] / hi) * 255; out[i * 4 + 3] = clamp(1 - (mx - Hh[i]) / 6, 0, 1) * 255;
  }
  return tex2D(N, N, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, out, { wrap: gl.REPEAT, mip: true });
}

// ---------------------------------------------------------------- state
const st = {
  month: qs.get('mes') ? (parseFloat(qs.get('mes')) - 0.5 + 12) % 12 : 4.45,
  playing: false,
  cam: { x: 488, z: 398, yaw: 0.24, pitch: 0.46, dist: mobile ? 400 : 520 },
  vel: { x: 0, z: 0, yaw: 0 },
  t0: performance.now(), time: 0, dirty: true,
};
if (qs.get('cam')) { const [x, z, yaw, pitch, dist] = qs.get('cam').split(',').map(Number); Object.assign(st.cam, { x, z, yaw, pitch, dist }); }
if (qs.get('play')) st.playing = true;

// ---------------------------------------------------------------- load
const [meta, terr, cov, wat, places] = await Promise.all([
  fetch('data/meta.json').then((r) => r.json()),
  pixels('data/terrain.webp'), pixels('data/cover.webp'), pixels('data/water.webp'),
  fetch('/data/places.geojson').then((r) => r.json()),
]);
const W = meta.W, H = meta.H, NPX = W * H;
const hY = new Float32Array(NPX), sdf = new Float32Array(NPX), rdn = new Float32Array(NPX);
const forest = new Float32Array(NPX), field = new Float32Array(NPX), rock = new Float32Array(NPX), water = new Float32Array(NPX);
for (let i = 0; i < NPX; i++) {
  const m = (terr[i * 4] * 256 + terr[i * 4 + 1]) / meta.heightScale;
  hY[i] = ((m - H0) / meta.mpx) * EX;
  sdf[i] = (terr[i * 4 + 2] - 128) / meta.sdfScale;
  rdn[i] = wat[i * 4] / meta.riverScale;
  water[i] = wat[i * 4 + 1] / 255;
  forest[i] = cov[i * 4] / 255; field[i] = cov[i * 4 + 1] / 255; rock[i] = cov[i * 4 + 2] / 255;
}
const metresAt = (y) => (y / EX) * meta.mpx + H0;
function sampleF(a, x, z) {
  x -= 0.5; z -= 0.5;
  const ix = clamp(Math.floor(x), 0, W - 2), iz = clamp(Math.floor(z), 0, H - 2), fx = clamp(x - ix, 0, 1), fz = clamp(z - iz, 0, 1);
  const i = iz * W + ix;
  return (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fz) + (a[i + W] * (1 - fx) + a[i + W + 1] * fx) * fz;
}
const heightAt = (x, z) => sampleF(hY, x, z);
const slopeAt = (x, z) => { const d = 1; const gx = (heightAt(x + d, z) - heightAt(x - d, z)) / (2 * d) / EX, gz = (heightAt(x, z + d) - heightAt(x, z - d)) / (2 * d) / EX; return (Math.atan(Math.hypot(gx, gz)) * 180) / Math.PI; };

// textures
const texNoise = makeNoise();
const texHeaps = makeHeaps();
const lutD = buildLUT();
const texLUT = tex2D(lutD.w, lutD.h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, lutD.data, { wrap: gl.REPEAT });
gl.bindTexture(gl.TEXTURE_2D, texLUT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
const texH = tex2D(W, H, gl.R16F, gl.RED, gl.FLOAT, hY);
const nrm = new Uint8Array(NPX * 4), cv4 = new Uint8Array(NPX * 4);
for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
  const i = z * W + x;
  const xl = Math.max(0, x - 1), xr = Math.min(W - 1, x + 1), zu = Math.max(0, z - 1), zd = Math.min(H - 1, z + 1);
  const dx = (hY[z * W + xr] - hY[z * W + xl]) / (xr - xl), dz = (hY[zd * W + x] - hY[zu * W + x]) / (zd - zu);
  const l = Math.hypot(dx, 1, dz);
  nrm[i * 4] = Math.round(((-dx / l) * 0.5 + 0.5) * 255); nrm[i * 4 + 1] = Math.round(((-dz / l) * 0.5 + 0.5) * 255);
  nrm[i * 4 + 2] = terr[i * 4 + 2]; nrm[i * 4 + 3] = 0;
  cv4[i * 4] = cov[i * 4]; cv4[i * 4 + 1] = cov[i * 4 + 1]; cv4[i * 4 + 2] = cov[i * 4 + 2]; cv4[i * 4 + 3] = wat[i * 4 + 1];
}
const texN = tex2D(W, H, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, nrm, { mip: true });
const texC = tex2D(W, H, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, cv4);
const wat4 = new Uint8Array(NPX * 4); for (let i = 0; i < NPX; i++) { wat4[i * 4] = wat[i * 4]; wat4[i * 4 + 1] = wat[i * 4 + 1]; wat4[i * 4 + 2] = wat[i * 4 + 2]; }
const texW = tex2D(W, H, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, wat4);
const SW = W >> 1, SH = H >> 1;
const texS = tex2D(SW, SH, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null);
const fbS = gl.createFramebuffer();
gl.bindFramebuffer(gl.FRAMEBUFFER, fbS); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texS, 0);
gl.bindFramebuffer(gl.FRAMEBUFFER, null);

// ---------------------------------------------------------------- programs
const P = {
  terrain: compile(S.terrainVS, S.terrainFS, 'terrain'),
  shadow: compile(S.quadVS, S.shadowFS, 'shadow'),
  sky: compile(S.quadVS, S.skyFS, 'sky'),
  sea: compile(S.seaVS, S.seaFS, 'sea'),
  card: compile(S.cardVS, S.cardFS, 'card'),
  house: compile(S.houseVS, S.houseFS, 'house'),
  soft: compile(S.softVS, S.softFS, 'soft'),
  cloud: compile(S.cloudVS, S.cloudFS, 'cloud'),
  part: compile(S.partVS, S.partFS, 'part'),
};

// ---------------------------------------------------------------- geometry helpers
function vao(prog, attrs, index) {
  const v = gl.createVertexArray(); gl.bindVertexArray(v);
  for (const { name, data, size, divisor = 0, buf } of attrs) {
    const loc = prog.a[name]; if (loc === undefined) continue;
    const b = buf || gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    if (!buf) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(loc, divisor);
  }
  if (index) { const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW); }
  gl.bindVertexArray(null);
  return v;
}
const quadTri = new Float32Array([-1, -1, 3, -1, -1, 3]);
const cardQuad = new Float32Array([-1, 0, 1, 0, 1, 1, -1, 0, 1, 1, -1, 1]);
const centQuad = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);

// ---------------------------------------------------------------- terrain mesh
const STEP = 2;
const GW = Math.floor((W - 1) / STEP) + 1, GH = Math.floor((H - 1) / STEP) + 1;
const tPos = new Float32Array(GW * GH * 3), cls = new Uint8Array(GW * GH);
for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
  let x = i * STEP + 0.5, z = j * STEP + 0.5;
  const s = sampleF(sdf, x, z);
  let y = heightAt(x, z), c = 0;
  if (s < 0) {
    const gx = sampleF(sdf, x + 1, z) - sampleF(sdf, x - 1, z), gz = sampleF(sdf, x, z + 1) - sampleF(sdf, x, z - 1);
    const gl_ = Math.hypot(gx, gz) || 1;
    if (s > -STEP * 1.5) { x += (gx / gl_) * -s; z += (gz / gl_) * -s; y = heightAt(x, z); c = 1; }
    else if (s > -STEP * 3) { x += (gx / gl_) * (-s - 0.2); z += (gz / gl_) * (-s - 0.2); y = BASE; c = 2; }
    else { c = 3; y = BASE; }
  }
  const k = j * GW + i; tPos[k * 3] = x; tPos[k * 3 + 1] = y; tPos[k * 3 + 2] = z; cls[k] = c;
}
const idx = [];
for (let j = 0; j < GH - 1; j++) for (let i = 0; i < GW - 1; i++) {
  const a = j * GW + i, b = a + 1, c = a + GW, d = c + 1;
  if (cls[a] === 3 || cls[b] === 3 || cls[c] === 3 || cls[d] === 3) continue;
  if (cls[a] >= 1 && cls[b] >= 1 && cls[c] >= 1 && cls[d] >= 1 && (cls[a] === 2 && cls[b] === 2 && cls[c] === 2 && cls[d] === 2)) continue;
  idx.push(a, c, b, b, c, d);
}
const tIdx = new Uint32Array(idx);
const vaoTerrain = vao(P.terrain, [{ name: 'aPos', data: tPos, size: 3 }], tIdx);
const vaoShadowQ = vao(P.shadow, [{ name: 'aC', data: quadTri, size: 2 }]);
const vaoSky = vao(P.sky, [{ name: 'aC', data: quadTri, size: 2 }]);
const vaoSea = vao(P.sea, [{ name: 'aC', data: centQuad, size: 2 }]);

// ---------------------------------------------------------------- places
const lng2x = (lng) => ((lng + 180) / 360) * 256 * 2 ** meta.zoom - meta.cropX;
const lat2z = (lat) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** meta.zoom - meta.cropY; };
const PL = places.features.map((f) => {
  const p = f.properties, [lng, lat] = f.geometry.coordinates;
  const x = lng2x(lng), z = lat2z(lat);
  return { name: p.name, prio: p.priority, kind: p.kind, x, z, y: heightAt(x, z), alt: p.altitude ?? Math.round(metresAt(heightAt(x, z)) / 5) * 5, desc: p.description || '', muni: p.municipality };
}).filter((p) => p.x > 0 && p.z > 0 && p.x < W && p.z < H && sampleF(sdf, p.x, p.z) > 0);

// ---------------------------------------------------------------- instances
const R = rng(7);
const cards = []; // [x,y,z,seed, kind,scale,a,b, ax,az,bx,bz]
const pushCard = (x, z, kind, sc, a = 0, b = 0, m = [0, 0, 0, 0]) => cards.push(x, heightAt(x, z), z, R(), kind, sc, a, b, ...m);
const treeTarget = mobile ? 36000 : 56000;
let fsum = 0; for (let i = 0; i < NPX; i++) if (sdf[i] > 0.4) fsum += forest[i] ** 1.4;
const tdens = treeTarget / fsum;
for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
  const i = z * W + x; if (sdf[i] < 0.4) continue;
  const f = forest[i]; if (f < 0.12) continue;
  let e = f ** 1.4 * tdens;
  while (e > 0) {
    if (R() < e) {
      const px = x + R(), pz = z + R();
      const m = metresAt(hY[i]), riv = rdn[i];
      let pd = clamp((1400 - m) / 240, 0, 1) * 0.75 + (riv < 5 ? 0.5 : 0) + (m > 1400 && m < 1800 ? 0.12 : 0);
      const dec = R() < clamp(pd, 0, 0.95);
      let sc = 0.8 + R() * 0.45; if (m > 2100) sc *= 0.75;
      if (m > 2350 && R() < 0.6) { e -= 1; continue; }
      if (dec) pushCard(px, pz, riv < 3 && R() < 0.55 ? 2 : 1, sc, R(), R() < 0.12 ? 1 : 0);
      else pushCard(px, pz, 0, sc, R());
    }
    e -= 1;
  }
}
// riverside poplars & willows, and hedgerow trees in the plain
for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
  const i = z * W + x; if (sdf[i] < 0.5 || forest[i] > 0.3) continue;
  const m = metresAt(hY[i]);
  if (rdn[i] < 2.2 && rdn[i] > 0.9 && m < 1500 && R() < 0.5) pushCard(x + R(), z + R(), R() < 0.6 ? 2 : 1, 0.85 + R() * 0.4, R(), 0);
  if (field[i] > 0.5 && R() < 0.012) {
    const ang = R() * Math.PI, n = 3 + Math.floor(R() * 5), kind = R() < 0.5 ? 2 : 1;
    for (let k = 0; k < n; k++) pushCard(x + Math.cos(ang) * k * 0.55, z + Math.sin(ang) * k * 0.55, kind, 0.8 + R() * 0.3, R(), 0);
  }
}
// villages: houses, a bell tower, orchards, smoke
const houses = [], towers = [], softs = [];
const villageN = (p) => (p.prio >= 4 ? 170 : p.prio === 3 ? 55 : p.prio === 2 ? 22 : p.kind === 'neighbourhood' ? 4 : p.kind === 'isolated_dwelling' ? 2 : 7);
for (const p of PL) {
  const n = villageN(p), sig = 0.62 * Math.sqrt(n), va = R() * Math.PI;
  let placed = 0, tries = 0;
  const hs = [];
  while (placed < n && tries < n * 12) {
    tries++;
    const r = sig * Math.sqrt(-2 * Math.log(R() + 1e-6)), a = R() * Math.PI * 2;
    const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
    if (sampleF(sdf, x, z) < 0.8 || slopeAt(x, z) > 21 || sampleF(rdn, x, z) < 1.4 || sampleF(water, x, z) > 0.3) continue;
    if (hs.some((h) => Math.hypot(h[0] - x, h[1] - z) < 0.72)) continue;
    const w = 0.52 + R() * 0.28, d = 0.42 + R() * 0.18, hh = 0.26 + R() * 0.14;
    const rot = va + (R() < 0.65 ? 0 : Math.PI / 2) + (R() - 0.5) * 0.3;
    const y = heightAt(x, z);
    houses.push(x, y, z, rot, w, d, hh, R());
    hs.push([x, z]);
    if (R() < (p.prio >= 3 ? 0.18 : 0.3)) softs.push(x + 0.1, y + hh * 1.5, z, R(), 0, 0.85, 4.5 + R() * 1.5, R() * 0.85);
    placed++;
  }
  if (p.prio >= 2 || p.kind === 'village') {
    const x = p.x + 0.3, z = p.z - 0.2;
    towers.push(x, heightAt(x, z), z, va, p.prio >= 4 ? 0.42 : 0.3, p.prio >= 4 ? 0.42 : 0.3, p.prio >= 4 ? 1.7 : 1.05, 0.2);
  }
  // fruit trees in the gardens (they blossom)
  const nt = Math.round(n * 0.35) + 2;
  for (let k = 0; k < nt; k++) {
    const r = sig * (1.1 + R() * 1.4), a = R() * Math.PI * 2, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
    if (sampleF(sdf, x, z) < 0.6 || sampleF(rdn, x, z) < 1.2) continue;
    pushCard(x, z, 1, 0.6 + R() * 0.25, R(), 1);
  }
}
// farmsteads on the plain
for (let k = 0, tries = 0; k < 130 && tries < 20000; tries++) {
  const x = R() * W, z = R() * H;
  if (sampleF(field, x, z) < 0.6 || sampleF(sdf, x, z) < 2 || sampleF(rdn, x, z) < 1.6) continue;
  const rot = R() * Math.PI, y = heightAt(x, z);
  houses.push(x, y, z, rot, 0.62, 0.42, 0.3, R());
  houses.push(x + Math.cos(rot) * 0.1 - Math.sin(rot) * 0.5, heightAt(x, z), z + Math.sin(rot) * 0.1 + Math.cos(rot) * 0.5, rot + Math.PI / 2, 0.5, 0.36, 0.26, R());
  if (R() < 0.5) softs.push(x, y + 0.45, z, R(), 0, 0.85, 4.5, R() * 0.8);
  pushCard(x + 0.9, z + 0.3, 1, 0.9, R(), 1);
  k++;
}
// haystacks
for (let k = 0, tries = 0; k < 2600 && tries < 60000; tries++) {
  const x = R() * W, z = R() * H;
  if (sampleF(field, x, z) < 0.55 || sampleF(forest, x, z) > 0.3 || sampleF(rdn, x, z) < 1.5) continue;
  const n = 1 + Math.floor(R() * 4), ang = R() * Math.PI, th = R() * 0.9;
  for (let j = 0; j < n; j++) pushCard(x + Math.cos(ang) * j * 0.7, z + Math.sin(ang) * j * 0.7, 3, 0.9 + R() * 0.3, th + j * 0.02, 0);
  k += n;
}
// flocks and herds: valley ↔ high pasture
const flocks = [];
for (let tries = 0; tries < 30000 && flocks.length < 18; tries++) {
  const x = R() * W, z = R() * H; const m = metresAt(heightAt(x, z));
  if (m < 1750 || m > 2400 || sampleF(sdf, x, z) < 5 || slopeAt(x, z) > 15 || sampleF(forest, x, z) > 0.12 || sampleF(rock, x, z) > 0.3 || sampleF(water, x, z) > 0.1) continue;
  if (flocks.some((f) => Math.hypot(f.x - x, f.z - z) < 45)) continue;
  let home = null, hd = 1e9;
  for (const p of PL) { if (p.prio < 1 || metresAt(p.y) > 1650) continue; const d = Math.hypot(p.x - x, p.z - z); if (d < hd) { hd = d; home = p; } }
  if (!home || hd > 160) continue;
  flocks.push({ x, z, home });
}
flocks.forEach((f, k) => {
  const cows = k % 2 === 1, n = cows ? 12 : 30;
  const dx = f.x - f.home.x, dz = f.z - f.home.z, l = Math.hypot(dx, dz);
  const ax = f.home.x + (dx / l) * 5, az = f.home.z + (dz / l) * 5;
  for (let i = 0; i < n; i++) cards.push(ax, 0, az, R(), cows ? 5 : 4, 0.85 + R() * 0.3, i / n, 0, ax, az, f.x, f.z);
});
// mist banks over the plain
for (let k = 0, tries = 0; k < 60 && tries < 20000; tries++) {
  const x = R() * W, z = R() * H;
  if (metresAt(heightAt(x, z)) > 1300 || sampleF(sdf, x, z) < 6) continue;
  softs.push(x, heightAt(x, z) + 0.3, z, R(), 1, 14 + R() * 16, 5 + R() * 3, R() * 0.75);
  k++;
}
const nCards = cards.length / 12;
const cardArr = new Float32Array(cards);
const cP = new Float32Array(nCards * 4), cT = new Float32Array(nCards * 4), cM = new Float32Array(nCards * 4);
for (let i = 0; i < nCards; i++) for (let k = 0; k < 4; k++) { cP[i * 4 + k] = cardArr[i * 12 + k]; cT[i * 4 + k] = cardArr[i * 12 + 4 + k]; cM[i * 4 + k] = cardArr[i * 12 + 8 + k]; }
const vaoCards = vao(P.card, [{ name: 'aC', data: cardQuad, size: 2 }, { name: 'aP', data: cP, size: 4, divisor: 1 }, { name: 'aT', data: cT, size: 4, divisor: 1 }, { name: 'aM', data: cM, size: 4, divisor: 1 }]);

// solids: house = box + gable roof; tower = box + pyramid
function solid(roofKind) {
  const v = [], n = [], r = [];
  const quad = (a, b, c, d, roof) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const p of [a, b, c, a, c, d]) { v.push(...p); n.push(nx, ny, nz); r.push(roof); }
  };
  const tri = (a, b, c, roof) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const p of [a, b, c]) { v.push(...p); n.push(nx, ny, nz); r.push(roof); }
  };
  const s = 0.5;
  quad([-s, 0, s], [s, 0, s], [s, 1, s], [-s, 1, s], 0);
  quad([s, 0, -s], [-s, 0, -s], [-s, 1, -s], [s, 1, -s], 0);
  quad([s, 0, s], [s, 0, -s], [s, 1, -s], [s, 1, s], 0);
  quad([-s, 0, -s], [-s, 0, s], [-s, 1, s], [-s, 1, -s], 0);
  if (roofKind === 0) {
    const e = 0.08, rh = 1.65;
    quad([-s - e, 0.95, s + e], [s + e, 0.95, s + e], [s + e, rh, 0], [-s - e, rh, 0], 1);
    quad([s + e, 0.95, -s - e], [-s - e, 0.95, -s - e], [-s - e, rh, 0], [s + e, rh, 0], 1);
    tri([s, 1, s], [s, 1, -s], [s, rh - 0.04, 0], 0);
    tri([-s, 1, -s], [-s, 1, s], [-s, rh - 0.04, 0], 0);
  } else {
    const e = 0.06, ap = 1.55;
    tri([-s - e, 1, s + e], [s + e, 1, s + e], [0, ap, 0], 1);
    tri([s + e, 1, s + e], [s + e, 1, -s - e], [0, ap, 0], 1);
    tri([s + e, 1, -s - e], [-s - e, 1, -s - e], [0, ap, 0], 1);
    tri([-s - e, 1, -s - e], [-s - e, 1, s + e], [0, ap, 0], 1);
  }
  return { v: new Float32Array(v), n: new Float32Array(n), r: new Float32Array(r), count: v.length / 3 };
}
function solidVAO(geo, inst) {
  const nI = inst.length / 8, aP = new Float32Array(nI * 4), aS = new Float32Array(nI * 4);
  for (let i = 0; i < nI; i++) for (let k = 0; k < 4; k++) { aP[i * 4 + k] = inst[i * 8 + k]; aS[i * 4 + k] = inst[i * 8 + 4 + k]; }
  return { vao: vao(P.house, [{ name: 'aV', data: geo.v, size: 3 }, { name: 'aN', data: geo.n, size: 3 }, { name: 'aRoof', data: geo.r, size: 1 }, { name: 'aP', data: aP, size: 4, divisor: 1 }, { name: 'aS', data: aS, size: 4, divisor: 1 }]), count: geo.count, n: nI };
}
const gHouse = solidVAO(solid(0), houses), gTower = solidVAO(solid(1), towers);
const nSoft = softs.length / 8;
const sP = new Float32Array(nSoft * 4), sT = new Float32Array(nSoft * 4);
for (let i = 0; i < nSoft; i++) for (let k = 0; k < 4; k++) { sP[i * 4 + k] = softs[i * 8 + k]; sT[i * 4 + k] = softs[i * 8 + 4 + k]; }
const vaoSoft = vao(P.soft, [{ name: 'aC', data: cardQuad, size: 2 }, { name: 'aP', data: sP, size: 4, divisor: 1 }, { name: 'aT', data: sT, size: 4, divisor: 1 }]);

// clouds: a ring of cumulus standing on the cloud sea
const CX = W * 0.52, CZ = H * 0.5;
const clouds = [];
for (let k = 0; k < 30; k++) {
  const a = (k / 30) * Math.PI * 2 + R() * 0.25, r = 2100 + R() * 1200;
  clouds.push({ x: CX + Math.cos(a) * r, y: SEA + 14 + R() * 40, z: CZ + Math.sin(a) * r, seed: R(), w: 130 + R() * 160, tow: 0.7 + R() * 1.1, shower: R() < 0.45 ? 1 : 0 });
}
const cloudP = new Float32Array(clouds.length * 4), cloudT = new Float32Array(clouds.length * 4);
const bufCloudP = gl.createBuffer(), bufCloudT = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, bufCloudP); gl.bufferData(gl.ARRAY_BUFFER, cloudP.byteLength, gl.DYNAMIC_DRAW);
gl.bindBuffer(gl.ARRAY_BUFFER, bufCloudT); gl.bufferData(gl.ARRAY_BUFFER, cloudT.byteLength, gl.DYNAMIC_DRAW);
const vaoCloud = vao(P.cloud, [{ name: 'aC', data: cardQuad, size: 2 }, { name: 'aP', buf: bufCloudP, size: 4, divisor: 1 }, { name: 'aT', buf: bufCloudT, size: 4, divisor: 1 }]);

// weather particles
const PCOUNTS = [150, 110, 36, 130, 650];
const nPart = PCOUNTS.reduce((a, b) => a + b, 0);
const pS = new Float32Array(nPart * 4), pK = new Float32Array(nPart);
{ let o = 0; PCOUNTS.forEach((n, k) => { for (let i = 0; i < n; i++, o++) { pS[o * 4] = R(); pS[o * 4 + 1] = R(); pS[o * 4 + 2] = R(); pS[o * 4 + 3] = R(); pK[o] = k; } }); }
const vaoPart = vao(P.part, [{ name: 'aC', data: centQuad, size: 2 }, { name: 'aS', data: pS, size: 4, divisor: 1 }, { name: 'aK', data: pK, size: 1, divisor: 1 }]);

// ---------------------------------------------------------------- frame
const F = { proj: null, view: null, vp: new Float32Array(16), ivp: new Float32Array(16), eye: [0, 0, 0], right: [1, 0, 0], up: [0, 1, 0], fwd: [0, 0, -1], fovy: 1, tan: [1, 1] };
let lastSun = [0, 0, 0];
let G = globalsAt(st.month);

function resize() {
  const w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; st.dirty = true; }
}
function camera() {
  const c = st.cam, asp = canvas.width / canvas.height;
  F.fovy = asp < 1 ? 0.95 : 0.66;
  const cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
  const fx = Math.sin(c.yaw), fz = -Math.cos(c.yaw);
  const ty = heightAt(clamp(c.x, 1, W - 2), clamp(c.z, 1, H - 2)) * 0.5 + 4;
  const eye = [c.x - fx * cp * c.dist, ty + sp * c.dist, c.z - fz * cp * c.dist];
  const AIM = 0.22 + 0.25 * (1 - c.pitch / 1.35);
  const tgt = [c.x + fx * c.dist * AIM, ty, c.z + fz * c.dist * AIM];
  F.eye = eye;
  F.proj = mat.persp(F.fovy, asp, 1.5, 9000);
  F.view = mat.look(eye, tgt, [0, 1, 0]);
  mat.mul(F.proj, F.view, F.vp); mat.inv(F.vp, F.ivp);
  const v = F.view;
  F.right = [v[0], v[4], v[8]]; F.fwd = [-v[2], -v[6], -v[10]];
  const cu = [v[1], v[5], v[9]];
  const u = [cu[0] * 0.3, 1 * 0.7 + cu[1] * 0.3, cu[2] * 0.3], ul = Math.hypot(...u);
  F.up = u.map((x) => x / ul);
  F.tan = [Math.tan(F.fovy / 2) * asp, Math.tan(F.fovy / 2)];
}
function sunDir() {
  const el = (G.sunElev * Math.PI) / 180, az = (G.sunAz * Math.PI) / 180;
  return [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
}
function common(prog, sun) {
  const u = prog.u;
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texNoise); if (u.uNoise) gl.uniform1i(u.uNoise, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texLUT); if (u.uLUT) gl.uniform1i(u.uLUT, 1);
  if (u.uCam) gl.uniform3fv(u.uCam, F.eye);
  if (u.uSun) gl.uniform3fv(u.uSun, sun);
  if (u.uSunCol) gl.uniform3fv(u.uSunCol, G.sunCol);
  if (u.uShadeCol) gl.uniform3fv(u.uShadeCol, G.shadeCol);
  if (u.uFogCol) gl.uniform3fv(u.uFogCol, G.fog);
  if (u.uGrade) gl.uniform3fv(u.uGrade, G.grade);
  if (u.uFogDen) gl.uniform1f(u.uFogDen, G.fogDensity);
  if (u.uMonth) gl.uniform1f(u.uMonth, st.month);
  if (u.uTime) gl.uniform1f(u.uTime, st.time);
  if (u.uMist) gl.uniform1f(u.uMist, G.mist);
  if (u.uSnowline) gl.uniform1f(u.uSnowline, G.snowline);
  if (u.uMelt) gl.uniform1f(u.uMelt, G.meltAspect);
  if (u.uSize) gl.uniform2f(u.uSize, W, H);
  if (u.uVP) gl.uniformMatrix4fv(u.uVP, false, F.vp);
  if (u.uRight) gl.uniform3fv(u.uRight, F.right);
  if (u.uUp) gl.uniform3fv(u.uUp, F.up);
  if (u.uFwd) gl.uniform3fv(u.uFwd, F.fwd);
  if (u.uHorizon) gl.uniform3fv(u.uHorizon, G.horizon);
  if (u.uSeaLit) gl.uniform3fv(u.uSeaLit, G.seaLit);
  if (u.uSeaShade) gl.uniform3fv(u.uSeaShade, G.seaShade);
}
function bindTex(prog, name, unit, t) { if (prog.u[name] === undefined) return; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(prog.u[name], unit); }

function draw() {
  G = globalsAt(st.month);
  camera();
  const sun = sunDir();
  // sun shadows: only when the sun has moved
  if (Math.abs(sun[0] - lastSun[0]) + Math.abs(sun[1] - lastSun[1]) + Math.abs(sun[2] - lastSun[2]) > 0.0015) {
    lastSun = sun;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbS); gl.viewport(0, 0, SW, SH);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.useProgram(P.shadow.p);
    bindTex(P.shadow, 'uHgt', 2, texH);
    gl.uniform2f(P.shadow.u.uSize, W, H); gl.uniform3fv(P.shadow.u.uSun, sun);
    gl.bindVertexArray(vaoShadowQ); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(...G.horizon, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);

  // sky
  gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
  gl.useProgram(P.sky.p); common(P.sky, sun);
  gl.uniformMatrix4fv(P.sky.u.uInvVP, false, F.ivp);
  gl.uniform3fv(P.sky.u.uZenith, G.zenith); gl.uniform1f(P.sky.u.uRainbow, G.rainbow);
  { const a = st.cam.yaw - 0.42, e = -0.5; gl.uniform3f(P.sky.u.uBowDir, Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)); }
  gl.bindVertexArray(vaoSky); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL);

  // terrain
  gl.useProgram(P.terrain.p); common(P.terrain, sun);
  bindTex(P.terrain, 'uNrm', 2, texN); bindTex(P.terrain, 'uCov', 3, texC); bindTex(P.terrain, 'uShadow', 4, texS); bindTex(P.terrain, 'uHgt', 5, texH); bindTex(P.terrain, 'uWat', 6, texW); bindTex(P.terrain, 'uHeaps', 7, texHeaps);
  gl.uniform1f(P.terrain.u.uCloudShadow, G.cloudShadow);
  gl.bindVertexArray(vaoTerrain); gl.drawElements(gl.TRIANGLES, tIdx.length, gl.UNSIGNED_INT, 0);

  // cloud sea
  gl.useProgram(P.sea.p); common(P.sea, sun);
  gl.uniform3f(P.sea.u.uCenter, CX, SEA, CZ);
  gl.uniform3fv(P.sea.u.uSeaShade, G.seaShade); bindTex(P.sea, 'uHeaps', 2, texHeaps);
  gl.bindVertexArray(vaoSea); gl.drawArrays(gl.TRIANGLES, 0, 6);

  // houses and towers
  gl.useProgram(P.house.p); common(P.house, sun); bindTex(P.house, 'uShadow', 4, texS);
  gl.bindVertexArray(gHouse.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, gHouse.count, gHouse.n);
  gl.bindVertexArray(gTower.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, gTower.count, gTower.n);

  // trees, haystacks, animals
  gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
  gl.useProgram(P.card.p); common(P.card, sun);
  bindTex(P.card, 'uHgt', 2, texH); bindTex(P.card, 'uShadow', 4, texS);
  gl.uniform1f(P.card.u.uHay, G.hay); gl.uniform1f(P.card.u.uTrans, G.trans); gl.uniform1f(P.card.u.uLowGraze, G.lowGraze);
  gl.bindVertexArray(vaoCards); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, nCards);
  gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);

  // soft & transparent things
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
  gl.useProgram(P.soft.p); common(P.soft, sun); gl.uniform1f(P.soft.u.uSmoke, G.smoke);
  gl.bindVertexArray(vaoSoft); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, nSoft);

  // clouds, back to front
  clouds.forEach((c) => { c.d = (c.x - F.eye[0]) ** 2 + (c.z - F.eye[2]) ** 2; });
  const order = clouds.slice().sort((a, b) => b.d - a.d);
  order.forEach((c, i) => { cloudP.set([c.x, c.y, c.z, c.seed], i * 4); cloudT.set([c.w, c.tow, c.shower, 0], i * 4); });
  gl.bindBuffer(gl.ARRAY_BUFFER, bufCloudP); gl.bufferSubData(gl.ARRAY_BUFFER, 0, cloudP);
  gl.bindBuffer(gl.ARRAY_BUFFER, bufCloudT); gl.bufferSubData(gl.ARRAY_BUFFER, 0, cloudT);
  gl.useProgram(P.cloud.p); common(P.cloud, sun);
  gl.uniform1f(P.cloud.u.uCumulus, G.cumulus); gl.uniform1f(P.cloud.u.uTower, G.tower); gl.uniform1f(P.cloud.u.uShower, G.shower);
  gl.bindVertexArray(vaoCloud); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, clouds.length);

  // weather
  gl.useProgram(P.part.p);
  gl.uniformMatrix4fv(P.part.u.uProj, false, F.proj);
  gl.uniform2fv(P.part.u.uTan, F.tan); gl.uniform1f(P.part.u.uDist, st.cam.dist);
  gl.uniform1f(P.part.u.uTime, st.time * (reduced ? 0.25 : 1));
  gl.uniform4f(P.part.u.uW, G.petals, G.fluff, G.butterflies, G.leaves); gl.uniform1f(P.part.u.uSnowW, G.snow);
  gl.uniform2f(P.part.u.uWind, 1.0, 0.0); gl.uniform3fv(P.part.u.uGrade, G.grade);
  gl.bindVertexArray(vaoPart); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, nPart);
  gl.depthMask(true); gl.disable(gl.BLEND);
  gl.bindVertexArray(null);
}

// ---------------------------------------------------------------- labels
const labelLayer = $('#labels');
const labelled = PL.filter((p) => p.prio >= 1).sort((a, b) => b.prio - a.prio);
for (const p of labelled) {
  const el = document.createElement('div');
  el.className = 'lbl p' + p.prio; el.textContent = p.name;
  el.style.display = 'none';
  labelLayer.appendChild(el); p.el = el; p.vis = false;
}
const placed = [];
function layoutLabels() {
  const cw = innerWidth, ch = innerHeight, m = F.vp;
  placed.length = 0;
  const close = st.cam.dist < 330, veryClose = st.cam.dist < 190;
  for (const p of labelled) {
    let show = p.prio >= 2 || (p.prio === 1 && close && (p.kind !== 'neighbourhood' || veryClose));
    let sx = 0, sy = 0;
    if (show) {
      const x = p.x, y = p.y + 1.6, z = p.z;
      const cx = m[0] * x + m[4] * y + m[8] * z + m[12], cy = m[1] * x + m[5] * y + m[9] * z + m[13], w = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (w <= 0.1) show = false; else { sx = (cx / w * 0.5 + 0.5) * cw; sy = (0.5 - cy / w * 0.5) * ch; }
      if (sy < 80 || sy > ch - 120 || sx < 0 || sx > cw) show = false;
    }
    if (show) {
      if (!p.w) { p.el.style.display = 'block'; p.w = p.el.offsetWidth; p.h = p.el.offsetHeight; }
      const box = [sx - p.w / 2 - 3, sy - p.h - 2, sx + p.w / 2 + 3, sy + 2];
      if (box[0] < 4 || box[2] > cw - 4) { p.el.style.display = p.vis ? 'block' : 'none'; show = false; }
      else
      if (placed.some((b) => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) show = false;
      else placed.push(box);
    }
    if (show) {
      p.sx = sx; p.sy = sy;
      p.el.style.transform = `translate(${(sx - p.w / 2).toFixed(1)}px, ${(sy - p.h).toFixed(1)}px)`;
      if (!p.vis) { p.el.style.display = 'block'; p.vis = true; }
    } else if (p.vis || p.el.style.display !== 'none') { p.el.style.display = 'none'; p.vis = false; }
  }
}

// ---------------------------------------------------------------- place card
const card = $('#card');
let cardPlace = null;
function noteFor(p) {
  const mi = Math.floor(st.month) % 12, set = NOTES[mi][metresAt(p.y) > 1400 ? 1 : 0];
  let h = 0; for (const ch of p.name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `${MESOS_A[mi].replace(/^./, (c) => c.toUpperCase())}: ${set[h % set.length]}.`;
}
function firstSentence(s) { const m = s.match(/^.*?[.!?](\s|$)/); return (m ? m[0] : s).trim(); }
function showCard(p) {
  cardPlace = p;
  card.querySelector('.nm').textContent = p.name;
  card.querySelector('.alt').textContent = `${p.alt.toLocaleString('ca-ES')} m`;
  card.querySelector('.desc').textContent = firstSentence(p.desc);
  card.querySelector('.note').textContent = noteFor(p);
  card.classList.add('on');
}
function hideCard() { card.classList.remove('on'); cardPlace = null; }
card.addEventListener('pointerup', (e) => { e.stopPropagation(); hideCard(); });

// ---------------------------------------------------------------- the year tape
const tape = $('#tape'), strip = $('#strip'), phrase = $('#phrase'), playBtn = $('#play');
const MW = mobile ? 74 : 92;
for (let r = 0; r < 3; r++) MESOS.forEach((m, i) => { const s = document.createElement('span'); s.textContent = m; s.style.width = MW + 'px'; s.dataset.m = i; strip.appendChild(s); });
const spans = [...strip.children];
let lastMi = -1;
function updateTape() {
  const w = tape.clientWidth;
  strip.style.transform = `translateX(${(w / 2 - (st.month + 12) * MW).toFixed(1)}px)`;
  const mi = Math.floor(st.month) % 12;
  if (mi !== lastMi) {
    lastMi = mi;
    spans.forEach((s) => s.classList.toggle('cur', +s.dataset.m === mi));
    phrase.textContent = FRASES[mi];
    if (cardPlace) card.querySelector('.note').textContent = noteFor(cardPlace);
  }
  $('#tick').style.setProperty('--f', (st.month % 1).toFixed(3));
}
let tapeDrag = null, tween = null;
tape.addEventListener('pointerdown', (e) => {
  tape.setPointerCapture(e.pointerId);
  tapeDrag = { x: e.clientX, m: st.month, t: performance.now(), moved: 0, target: e.target };
  setPlaying(false); tween = null;
});
tape.addEventListener('pointermove', (e) => {
  if (!tapeDrag) return;
  const dx = e.clientX - tapeDrag.x; tapeDrag.moved = Math.max(tapeDrag.moved, Math.abs(dx));
  st.month = (((tapeDrag.m - dx / MW) % 12) + 12) % 12; st.dirty = true;
});
tape.addEventListener('pointerup', (e) => {
  if (tapeDrag && tapeDrag.moved < 6 && tapeDrag.target.dataset && tapeDrag.target.dataset.m !== undefined) {
    const target = +tapeDrag.target.dataset.m + 0.5;
    let d = target - st.month; d = ((d + 18) % 12) - 6;
    tween = { from: st.month, d, t0: performance.now(), dur: 700 + Math.abs(d) * 120 };
  }
  tapeDrag = null;
});
function setPlaying(v) { st.playing = v; playBtn.classList.toggle('on', v); playBtn.setAttribute('aria-label', v ? 'Atura' : "Fes córrer l'any"); }
playBtn.addEventListener('click', () => { setPlaying(!st.playing); tween = null; });

// ---------------------------------------------------------------- map gestures
const ptr = new Map();
let gest = null, tapCand = null;
function screenToWorldScale() { return (2 * st.cam.dist * Math.tan(F.fovy / 2)) / innerHeight; }
function pan(dx, dy) {
  const k = screenToWorldScale(), c = st.cam, s = Math.sin(c.yaw), co = Math.cos(c.yaw);
  const kf = k / Math.max(0.45, Math.sin(c.pitch));
  // right = (co, s), forward = (s, -co)
  const nx = clamp(c.x - co * dx * k + s * dy * kf, 30, W - 30), nz = clamp(c.z - s * dx * k - co * dy * kf, 30, H - 30);
  // keep the orbit centre over the island (slide along its edge)
  const okAt = (x, z) => sampleF(sdf, x, z) > 6;
  if (okAt(nx, nz)) { c.x = nx; c.z = nz; } else if (okAt(nx, c.z)) c.x = nx; else if (okAt(c.x, nz)) c.z = nz;
}
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  ptr.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button });
  st.vel = { x: 0, z: 0, yaw: 0 };
  if (ptr.size === 1) tapCand = { x: e.clientX, y: e.clientY, t: performance.now() }; else tapCand = null;
  gest = null;
});
canvas.addEventListener('pointermove', (e) => {
  const p = ptr.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  if (tapCand && Math.hypot(e.clientX - tapCand.x, e.clientY - tapCand.y) > 8) tapCand = null;
  if (ptr.size === 1) {
    if (p.b === 2 || e.shiftKey) { st.cam.yaw += dx * 0.005; st.cam.pitch = clamp(st.cam.pitch + dy * 0.004, 0.32, 1.35); }
    else { pan(dx, dy); st.vel = { x: dx, z: dy, yaw: 0 }; }
    p.x = e.clientX; p.y = e.clientY;
  } else if (ptr.size === 2) {
    const [a, b] = [...ptr.values()];
    const before = { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x) };
    p.x = e.clientX; p.y = e.clientY;
    const after = { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x) };
    st.cam.dist = clamp(st.cam.dist * before.d / Math.max(after.d, 1), 60, 1100);
    let da = after.ang - before.ang; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
    st.cam.yaw -= da;
    const mdx = after.cx - before.cx, mdy = after.cy - before.cy;
    // two fingers moving together vertically tilt; otherwise they pan
    const ady = (e.clientY - (p.y - dy));
    if (Math.abs(mdy) > Math.abs(mdx) * 1.5 && Math.abs(after.d - before.d) < 2) st.cam.pitch = clamp(st.cam.pitch + mdy * 0.006, 0.32, 1.35);
    else pan(mdx, mdy);
    void ady;
  }
  st.dirty = true;
});
const endPtr = (e) => {
  const p = ptr.get(e.pointerId); ptr.delete(e.pointerId);
  if (tapCand && p && performance.now() - tapCand.t < 400) pick(e.clientX, e.clientY);
  tapCand = null;
};
canvas.addEventListener('pointerup', endPtr);
canvas.addEventListener('pointercancel', (e) => { ptr.delete(e.pointerId); tapCand = null; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (e.ctrlKey) st.cam.dist = clamp(st.cam.dist * Math.exp(e.deltaY * 0.01), 60, 1100);
  else st.cam.dist = clamp(st.cam.dist * Math.exp(e.deltaY * 0.0012), 60, 1100);
  st.dirty = true;
}, { passive: false });
labelLayer.addEventListener('pointerdown', (e) => e.preventDefault());
function pick(x, y) {
  let best = null, bd = 34;
  for (const p of labelled) { if (!p.vis) continue; const d = Math.hypot(p.sx - x, p.sy - 8 - y); if (d < bd) { bd = d; best = p; } }
  if (best) showCard(best); else hideCard();
}
addEventListener('keydown', (e) => {
  if (e.key === ' ') { setPlaying(!st.playing); e.preventDefault(); }
  if (e.key === 'ArrowRight') { st.month = (st.month + 0.25) % 12; setPlaying(false); }
  if (e.key === 'ArrowLeft') { st.month = (st.month + 11.75) % 12; setPlaying(false); }
});

// ---------------------------------------------------------------- loop
let raf = 0, last = performance.now(), ftAvg = 16, ftN = 0, ftAcc = 0, readyFrames = 0;
function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  st.time += dt;
  if (st.playing) st.month = (st.month + dt * (12 / 40)) % 12;
  if (tween) {
    const t = clamp((now - tween.t0) / tween.dur, 0, 1), e = t * t * (3 - 2 * t);
    st.month = (((tween.from + tween.d * e) % 12) + 12) % 12;
    if (t >= 1) tween = null;
  }
  if (!ptr.size && (Math.abs(st.vel.x) + Math.abs(st.vel.z) > 0.2) && !reduced) { pan(st.vel.x, st.vel.z); st.vel.x *= 0.9; st.vel.z *= 0.9; }
  resize();
  draw();
  layoutLabels();
  updateTape();
  // adaptive resolution
  ftAcc += dt; ftN++;
  if (ftAcc > 2) { ftAvg = (ftAcc / ftN) * 1000; ftAcc = 0; ftN = 0; if (ftAvg > 30 && dpr > dprMin && !qs.get('dpr')) { dpr = Math.max(dprMin, dpr - 0.25); } }
  if (++readyFrames === 3) { $('#msg').classList.add('off'); document.documentElement.dataset.ready = 'true'; }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
  else if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
});
addEventListener('resize', () => { st.dirty = true; });
window.__est = { st, F, flocks: flocks.length, cards: nCards, houses: houses.length / 8, fl: flocks.map((f) => [Math.round(f.x), Math.round(f.z), f.home.name]), PL: PL.filter((p) => p.prio >= 2).map((p) => [p.name, Math.round(p.x), Math.round(p.z), Math.round(p.y)]) };
raf = requestAnimationFrame(frame);
