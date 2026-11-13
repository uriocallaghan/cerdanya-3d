// Marqueteria — the Cerdanya as an inlaid wood panel. Raw WebGL2, render on demand.
import { K, panelVS, panelFS, tableVS, tableFS, motifVS, motifFS, labelVS, labelFS } from './shaders.js';

const canvas = document.getElementById('gl');
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
const loadingEl = document.getElementById('loading');
if (!gl) { loadingEl.firstElementChild.textContent = 'Aquest navegador no pot mostrar WebGL2.'; throw new Error('no webgl2'); }
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); }, false);
canvas.addEventListener('webglcontextrestored', () => location.reload(), false);
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DATA = './data/';
const ANISO = gl.getExtension('EXT_texture_filter_anisotropic');

// ------------------------------------------------------------------ GL helpers
function compile(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    console.error(log, '\n', src.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n').slice(0, 20000));
    throw new Error(log);
  }
  return s;
}
function program(vs, fs, attribs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
  attribs.forEach((a, i) => gl.bindAttribLocation(p, i, a));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}
function tex(w, h, data, { filter = gl.NEAREST, wrap = gl.CLAMP_TO_EDGE, mip = false } = {}) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  if (mip) gl.generateMipmap(gl.TEXTURE_2D);
  if (mip && ANISO) gl.texParameterf(gl.TEXTURE_2D, ANISO.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(ANISO.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  return t;
}
async function imagePixels(url) {
  const blob = await (await fetch(url)).blob();
  let bmp;
  try { bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }
  catch {
    bmp = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(blob); });
  }
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0);
  return { w: bmp.width, h: bmp.height, data: new Uint8Array(g.getImageData(0, 0, bmp.width, bmp.height).data.buffer) };
}

// tileable 4-channel value-noise (fbm) — the grain of every veneer is drawn from it
function makeNoise() {
  const N = 256, out = new Uint8Array(N * N * 4);
  let seed = 1234567;
  const rnd = () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296; };
  const chans = [[4, 5], [4, 5], [8, 4], [64, 2]];
  for (let c = 0; c < 4; c++) {
    const [f0, oct] = chans[c];
    const acc = new Float32Array(N * N);
    let amp = 1;
    for (let o = 0; o < oct; o++) {
      const P = f0 << o, lat = new Float32Array(P * P);
      for (let i = 0; i < P * P; i++) lat[i] = rnd();
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const fx = x / N * P, fy = y / N * P, ix = Math.floor(fx), iy = Math.floor(fy);
        let tx = fx - ix, ty = fy - iy;
        tx = tx * tx * tx * (tx * (tx * 6 - 15) + 10); ty = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
        const a = lat[iy % P * P + ix % P], b = lat[iy % P * P + (ix + 1) % P], cc = lat[(iy + 1) % P * P + ix % P], d = lat[(iy + 1) % P * P + (ix + 1) % P];
        acc[y * N + x] += amp * ((a * (1 - tx) + b * tx) * (1 - ty) + (cc * (1 - tx) + d * tx) * ty);
      }
      amp *= 0.5;
    }
    let mn = 1e9, mx = -1e9;
    for (let i = 0; i < N * N; i++) { mn = Math.min(mn, acc[i]); mx = Math.max(mx, acc[i]); }
    for (let i = 0; i < N * N; i++) out[i * 4 + c] = Math.round((acc[i] - mn) / (mx - mn) * 255);
  }
  return tex(N, N, out, { filter: gl.LINEAR, wrap: gl.REPEAT, mip: true });
}

// ------------------------------------------------------------------ matrices
const m4 = {
  persp(fovy, asp, n, f) { const t = 1 / Math.tan(fovy / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]); },
  look(e, c, up) {
    let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2]; let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx; l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0, -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1]);
  },
  mul(a, b) { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; },
  inv(m) {
    const o = new Float32Array(16), [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    const det = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
    o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det; o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det; o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det; o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det; o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return o;
  },
};
const xf = (m, x, y, z) => { const w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w, w]; };

// ------------------------------------------------------------------ geometry
const OUTER = [K.PIC[0] - K.FB, K.PIC[1] - K.FB, K.PIC[2] + K.FB, K.PIC[3] + K.FB];
function panelMesh() {
  const step = 8;
  const nx = Math.ceil((OUTER[2] - OUTER[0]) / step) + 1, ny = Math.ceil((OUTER[3] - OUTER[1]) / step) + 1;
  const nTop = nx * ny, nSide = 16;
  const pos = new Float32Array((nTop + nSide) * 2), kind = new Float32Array(nTop + nSide), nrm = new Float32Array((nTop + nSide) * 3);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    pos[k * 2] = Math.min(OUTER[2], OUTER[0] + i * step); pos[k * 2 + 1] = Math.min(OUTER[3], OUTER[1] + j * step);
  }
  const idx = [];
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1; idx.push(a, c, b, b, c, d); }
  // four side faces (panel coords y down; world normal y = -panel y)
  const [x0, y0, x1, y1] = OUTER;
  const sides = [[[x0, y1], [x1, y1], [0, -1, 0]], [[x1, y0], [x0, y0], [0, 1, 0]], [[x0, y0], [x0, y1], [-1, 0, 0]], [[x1, y1], [x1, y0], [1, 0, 0]]];
  sides.forEach(([a, b, n], s) => {
    const base = nTop + s * 4;
    [[a, 1], [b, 1], [a, 2], [b, 2]].forEach(([pt, kk], q) => { pos[(base + q) * 2] = pt[0]; pos[(base + q) * 2 + 1] = pt[1]; kind[base + q] = kk; nrm.set(n, (base + q) * 3); });
    idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  });
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const buf = (data, loc, size) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); };
  buf(pos, 0, 2); buf(kind, 1, 1); buf(nrm, 2, 3);
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(idx), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao, count: idx.length };
}
const quadBuf = (() => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW); return b; })();

// ------------------------------------------------------------------ labels atlas
const FONT = '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif';
function buildAtlas(entries) {
  const AW = 2048, AF = 38, PADX = 17, BH = 58;
  const c = document.createElement('canvas'); c.width = AW;
  const g = c.getContext('2d', { willReadFrequently: true });
  // layout
  let x = 0, y = 0;
  for (const e of entries) {
    const fs = e.title ? 92 : AF;
    e.font = `${e.nat ? 'italic 600' : '600'} ${fs}px ${FONT}`;
    g.font = e.font;
    const text = e.title ? e.text.toUpperCase().split('').join(' ') : e.text;
    const tw = g.measureText(text).width;
    const bw = Math.ceil(tw + (e.title ? 170 : PADX * 2)), bh = e.title ? 150 : BH;
    if (x + bw > AW) { x = 0; y += BH + 6; }
    if (e.title && x !== 0) { x = 0; y += BH + 6; }
    e.ax = x; e.ay = y; e.aw = bw; e.ah = bh; e.fs = fs; e.t = text;
    x += bw + 6;
    if (e.title) { x = 0; y += bh + 6; }
  }
  const AH = 1 << Math.ceil(Math.log2(y + BH + 8));
  c.height = AH;
  const layers = [];
  const shape = (e, inset) => {
    // cartouche with concave notched ends
    const x0 = e.ax + inset, y0 = e.ay + inset, x1 = e.ax + e.aw - inset, y1 = e.ay + e.ah - inset, h = y1 - y0, n = h * 0.32;
    g.beginPath();
    g.moveTo(x0 + n, y0); g.lineTo(x1 - n, y0);
    g.quadraticCurveTo(x1 - n * 0.2, y0 + h * 0.5 - n * 0.6, x1, y0 + h * 0.5);
    g.quadraticCurveTo(x1 - n * 0.2, y0 + h * 0.5 + n * 0.6, x1 - n, y1);
    g.lineTo(x0 + n, y1);
    g.quadraticCurveTo(x0 + n * 0.2, y0 + h * 0.5 + n * 0.6, x0, y0 + h * 0.5);
    g.quadraticCurveTo(x0 + n * 0.2, y0 + h * 0.5 - n * 0.6, x0 + n, y0);
    g.closePath();
  };
  for (let L = 0; L < 3; L++) {
    g.clearRect(0, 0, AW, AH); g.fillStyle = '#fff'; g.strokeStyle = '#fff';
    for (const e of entries) {
      if (L === 0) { shape(e, 3); g.fill(); }
      else if (L === 1) { g.font = e.font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(e.t, e.ax + e.aw / 2, e.ay + e.ah / 2 + e.fs * 0.06); }
      else if (L === 2) { g.lineWidth = e.title ? 4 : 2.2; shape(e, e.title ? 13 : 7.5); g.stroke(); }
    }
    layers.push(g.getImageData(0, 0, AW, AH).data);
  }
  // blurred cartouche (for the sand-scorched rim): two box passes each way
  const bl = new Float32Array(AW * AH), tmp = new Float32Array(AW * AH);
  for (let i = 0; i < AW * AH; i++) bl[i] = layers[0][i * 4 + 3];
  const R = 4;
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < AH; y++) { let a = 0; const o = y * AW; for (let x = -R; x < AW; x++) { if (x + R < AW) a += bl[o + x + R]; if (x - R - 1 >= 0) a -= bl[o + x - R - 1]; if (x >= 0) tmp[o + x] = a / (2 * R + 1); } }
    for (let x = 0; x < AW; x++) { let a = 0; for (let y = -R; y < AH; y++) { if (y + R < AH) a += tmp[(y + R) * AW + x]; if (y - R - 1 >= 0) a -= tmp[(y - R - 1) * AW + x]; if (y >= 0) bl[y * AW + x] = a / (2 * R + 1); } }
  }
  const px = new Uint8Array(AW * AH * 4);
  for (let i = 0; i < AW * AH; i++) {
    px[i * 4] = layers[0][i * 4 + 3]; px[i * 4 + 1] = layers[1][i * 4 + 3]; px[i * 4 + 2] = layers[2][i * 4 + 3];
    px[i * 4 + 3] = Math.min(bl[i], layers[0][i * 4 + 3]);
  }
  for (const e of entries) { e.uv = [e.ax / AW, e.ay / AH, (e.ax + e.aw) / AW, (e.ay + e.ah) / AH]; }
  return tex(AW, AH, px, { filter: gl.LINEAR, mip: true });
}

// ------------------------------------------------------------------ state
const cam = { tx: 960, ty: 690, dist: 9000, yaw: 0, pitch: 0.5, fov: 30 * Math.PI / 180 };
let W = 1, H = 1, DPR = 1, VP, IVP, eye = [0, 0, 0];
const tilt = { x: 0, y: 0, tx: 0, ty: 0 };
let fitDist = 9000;

function fit() {
  const asp = W / H;
  const portrait = asp < 0.9;
  cam.pitch = portrait ? 0.3 : 0.34;
  cam.yaw = 0;
  cam.tx = (OUTER[0] + OUTER[2]) / 2;
  cam.ty = (OUTER[1] + OUTER[3]) / 2;
  // numeric fit: the whole panel inside the viewport (below the chrome), centred
  const top = portrait ? 70 : 64, bot = portrait ? 40 : 34, side = portrait ? 4 : 40;
  let lo = 500, hi = 60000;
  for (let it = 0; it < 40; it++) {
    const d = (lo + hi) / 2;
    cam.dist = d; fitDist = d;
    for (let k = 0; k < 4; k++) {
      updateCamera();
      const pts = [[OUTER[0], OUTER[1]], [OUTER[2], OUTER[1]], [OUTER[0], OUTER[3]], [OUTER[2], OUTER[3]]].map(([x, y]) => project(x, y));
      const y0 = Math.min(...pts.map((p) => p[1])), y1 = Math.max(...pts.map((p) => p[1]));
      const mid = (y0 + y1) / 2, want = (top + H - bot) / 2;
      const g0 = groundAt(W / 2, mid), g1 = groundAt(W / 2, want);
      if (g0 && g1) cam.ty += g0[1] - g1[1];
    }
    updateCamera();
    const pts = [[OUTER[0], OUTER[1]], [OUTER[2], OUTER[1]], [OUTER[0], OUTER[3]], [OUTER[2], OUTER[3]]].map(([x, y]) => project(x, y));
    const ok = pts.every((p) => p[0] >= side && p[0] <= W - side && p[1] >= top && p[1] <= H - bot);
    if (ok) hi = d; else lo = d;
  }
  cam.dist = fitDist = hi;
  updateCamera();
}

function updateCamera() {
  const sp = Math.sin(cam.pitch), cp = Math.cos(cam.pitch), sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw);
  const T = [cam.tx, -cam.ty, 0];
  eye = [T[0] + cam.dist * sp * sy, T[1] - cam.dist * sp * cy, cam.dist * cp];
  const up = [-sy, cy, 0];
  const near = Math.max(20, cam.dist * 0.25), far = cam.dist * 2.5 + 6000;
  const P = m4.persp(cam.fov, W / H, near, far);
  VP = m4.mul(P, m4.look(eye, T, up));
  IVP = m4.inv(VP);
}
function groundAt(sx, sy, z = 0) {
  const nx = sx / W * 2 - 1, ny = 1 - sy / H * 2;
  const a = xf(IVP, nx, ny, -1), b = xf(IVP, nx, ny, 1);
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  if (Math.abs(d[2]) < 1e-6) return null;
  const t = (z - a[2]) / d[2];
  return [a[0] + d[0] * t, -(a[1] + d[1] * t)];
}
function project(px, py, pz = 0) {
  const r = xf(VP, px, -py, pz);
  return [(r[0] + 1) / 2 * W, (1 - r[1]) / 2 * H, r[3]];
}
function clampCam() {
  cam.dist = Math.min(fitDist * 1.35, Math.max(170, cam.dist));
  cam.pitch = Math.min(0.95, Math.max(0, cam.pitch));
  cam.tx = Math.min(OUTER[2], Math.max(OUTER[0], cam.tx));
  cam.ty = Math.min(OUTER[3], Math.max(OUTER[1], cam.ty));
}

// ------------------------------------------------------------------ load everything
let progs, mesh, T = {}, motifs, labels, places, atlasEntries;
async function init() {
  const [pcs, aux, table, mot, pl] = await Promise.all([
    imagePixels(DATA + 'pieces.webp'), imagePixels(DATA + 'aux.webp'),
    fetch(DATA + 'table.bin').then((r) => r.arrayBuffer()), fetch(DATA + 'motifs.bin').then((r) => r.arrayBuffer()),
    fetch(DATA + 'places.json').then((r) => r.json()),
  ]);
  places = pl;
  T.pieces = tex(pcs.w, pcs.h, pcs.data);
  T.aux = tex(aux.w, aux.h, aux.data);
  const tb = new Uint8Array(table), rows = Math.ceil(tb.length / 4 / 256), tpad = new Uint8Array(256 * rows * 4); tpad.set(tb);
  T.table = tex(256, rows, tpad);
  T.noise = makeNoise();

  progs = {
    table: program(tableVS(), tableFS(), ['aP']),
    panel: program(panelVS(), panelFS(), ['aP', 'aK', 'aN']),
    motif: program(motifVS(), motifFS(), ['aC', 'iA', 'iS']),
    label: program(labelVS(), labelFS(), ['aC', 'iA', 'iB', 'iC']),
  };
  mesh = panelMesh();
  // fullscreen triangle
  T.fsVao = gl.createVertexArray(); gl.bindVertexArray(T.fsVao);
  const fb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, fb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  // motifs (instanced)
  const mf = new Float32Array(mot), mcount = mf.length / 5;
  motifs = { vao: gl.createVertexArray(), count: mcount };
  gl.bindVertexArray(motifs.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ib); gl.bufferData(gl.ARRAY_BUFFER, mf, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 20, 0); gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 20, 16); gl.vertexAttribDivisor(2, 1);
  gl.bindVertexArray(null);
  // labels
  atlasEntries = places.map((p, i) => ({ text: p.n, i, pr: p.p, nat: p.k === 'natural' }));
  const title = { text: 'Cerdanya', title: true };
  atlasEntries.push(title);
  T.atlas = buildAtlas(atlasEntries);
  labels = {
    vao: gl.createVertexArray(), buf: gl.createBuffer(), data: new Float32Array((places.length + 1) * 11), count: 0,
    alpha: new Float32Array(places.length).fill(0), target: new Float32Array(places.length).fill(0),
  };
  gl.bindVertexArray(labels.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, labels.buf); gl.bufferData(gl.ARRAY_BUFFER, labels.data.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 44, 0); gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 44, 16); gl.vertexAttribDivisor(2, 1);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 44, 32); gl.vertexAttribDivisor(3, 1);
  gl.bindVertexArray(null);

  resize();
  fit();
  bindInput();
  requestRender();
}

// ------------------------------------------------------------------ labels per frame
const order = [];
function layoutLabels(dt) {
  const tpp0 = 2 * Math.tan(cam.fov / 2) / H; // texels per css px per unit distance
  const sizes = { 4: 13.5, 3: 11.2, 2: 9.0, 1: 9.0 };
  const placed = [];
  if (!order.length) places.forEach((p, i) => order.push(i));
  const rank = (p) => p.p - (p.k === 'natural' ? 0.5 : 0) + (p.k === 'village' || p.k === 'town' ? 0.1 : 0);
  if (!order.sorted) { order.sort((a, b) => rank(places[b]) - rank(places[a])); order.sorted = true; }
  const tppC = cam.dist * tpp0;
  let n = 0, anim = false;
  const d = labels.data;
  const sh = Math.cos(cam.pitch);
  for (const i of order) {
    const p = places[i];
    let want = false, sx = 0, sy = 0, w = 0, h = 0, size = 0;
    const minPr = tppC > 2.4 ? 2 : tppC > 1.0 ? 1 : 0;
    if (p.p >= minPr && (p.p >= 2 || p.k !== 'neighbourhood' || tppC < 0.6)) {
      const s = project(p.x, p.y);
      const e = atlasEntries[i];
      // small at the overview so the whole valley's villages fit, growing a little as you lean in
      size = sizes[p.p] * (W < 600 ? 0.95 : W < 1000 ? 1.1 : 1.25) * Math.min(1.2, Math.max(p.p >= 3 ? 1 : 0.86, 1.3 / Math.max(tppC, 0.2)));
      const k = size / e.fs * 1.0;
      w = e.aw * k; h = e.ah * k * sh;
      sx = s[0]; sy = s[1] + (p.p >= 3 ? 12 : 9.5) * sh;
      if (s[2] > 0 && sx > -w && sx < W + w && sy > -h && sy < H + h) {
        const r = [sx - w / 2 - 2, sy - h / 2 - 1, sx + w / 2 + 2, sy + h / 2 + 1];
        want = !placed.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]);
        if (want) placed.push(r);
      }
    }
    labels.target[i] = want ? 1 : 0;
    const a0 = labels.alpha[i];
    const a1 = REDUCED ? labels.target[i] : a0 + (labels.target[i] - a0) * Math.min(1, dt / 160);
    labels.alpha[i] = Math.abs(a1 - labels.target[i]) < 0.02 ? labels.target[i] : a1;
    if (labels.alpha[i] !== labels.target[i]) anim = true;
    if (labels.alpha[i] <= 0.01) continue;
    const e = atlasEntries[i];
    // anchor in panel coords: the screen point below the village, back-projected onto the panel
    const gp = groundAt(sx, sy) || [p.x, p.y];
    const dist = Math.hypot(eye[0] - gp[0], eye[1] + gp[1], eye[2]);
    const tpp = dist * tpp0;
    const k = size / e.fs * tpp;
    d.set([gp[0], gp[1], e.aw * k / 2, e.ah * k / 2, e.uv[0], e.uv[1], e.uv[2], e.uv[3], labels.alpha[i], cam.yaw, p.k === 'natural' ? 1 : 0], n * 11);
    n++;
  }
  // the title cartouche, inlaid at a fixed place in the bottom margin
  const t = atlasEntries[atlasEntries.length - 1];
  const th = 98, tw = t.aw / t.ah * th;
  d.set([830, 1598, tw / 2, th / 2, t.uv[0], t.uv[1], t.uv[2], t.uv[3], 1, 0, 0], n * 11); n++;
  labels.count = n;
  gl.bindBuffer(gl.ARRAY_BUFFER, labels.buf);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, d, 0, n * 11);
  return anim;
}

// ------------------------------------------------------------------ render
let needs = false, rafId = 0, lastT = 0, firstFrame = true;
const anims = new Set();
function requestRender() { if (!needs) { needs = true; rafId = requestAnimationFrame(frame); } }
function lightUniforms(u) {
  // key light rakes in from the west-north-west; tilt swings it a little
  const az = Math.atan2(-0.62, -0.78) + tilt.x * 0.35; // panel coords (y down)
  const el = 0.66 + tilt.y * 0.12;
  const fx = Math.cos(az), fy = Math.sin(az);
  gl.uniform3f(u.uKey, fx * Math.cos(el), -fy * Math.cos(el), Math.sin(el));
  gl.uniform2f(u.uKeyFrom, fx, fy);
  gl.uniform1f(u.uKeyAz, az);
  // the polish highlight: place the lamp so its reflection lands on a chosen point of the panel
  const hx = cam.tx + (-0.18 + tilt.x * 0.5) * (OUTER[2] - OUTER[0]) * Math.min(1, cam.dist / fitDist);
  const hy = cam.ty + (-0.26 + tilt.y * 0.45) * (OUTER[3] - OUTER[1]) * Math.min(1, cam.dist / fitDist);
  const H3 = [hx, -hy, 0];
  let vx = H3[0] - eye[0], vy = H3[1] - eye[1], vz = H3[2] - eye[2];
  const l = Math.hypot(vx, vy, vz); vx /= l; vy /= l; vz /= l;
  const L = cam.dist * 0.9;
  gl.uniform3f(u.uLamp, H3[0] + vx * L, H3[1] + vy * L, -vz * L);
  gl.uniform3f(u.uEye, eye[0], eye[1], eye[2]);
  gl.uniform2f(u.uRes, canvas.width, canvas.height);
  gl.uniform4f(u.uPool, 760 + tilt.x * 300, 420 + tilt.y * 300, 1900, u === progs.table.u ? 0 : 0.16);
}
function bindTex(u, name, t, unit) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u[name], unit); }

const slow = { n: 0, sum: 0, done: false };
function govern(dt) {
  if (slow.done || dt <= 0) return;
  slow.n++; slow.sum += dt;
  if (slow.n >= 40) {
    const avg = slow.sum / slow.n; slow.n = 0; slow.sum = 0;
    if (avg > 26 && DPR > 1.25) { DPR_CAP = Math.max(1.25, DPR - 0.5); resize(); slow.done = DPR <= 1.25; }
    else if (avg < 20) slow.done = true;
  }
}
function frame(now) {
  needs = false;
  const dtRaw = lastT ? now - lastT : 0;
  const dt = lastT ? Math.min(64, dtRaw) : 16; lastT = now;
  if (dtRaw > 0 && dtRaw < 200) govern(dtRaw);
  let more = false;
  for (const a of anims) if (a(dt)) more = true; else anims.delete(a);
  // ease tilt
  const dx = tilt.tx - tilt.x, dy = tilt.ty - tilt.y;
  if (Math.abs(dx) + Math.abs(dy) > 0.002) { tilt.x += dx * Math.min(1, dt / 120); tilt.y += dy * Math.min(1, dt / 120); more = true; }
  clampCam();
  updateCamera();
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0.1, 0.07, 0.05, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  // workbench
  let pr = progs.table; gl.useProgram(pr.p);
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
  gl.uniformMatrix4fv(pr.u.uInvVP, false, IVP);
  gl.uniform4f(pr.u.uOuter, ...OUTER);
  lightUniforms(pr.u); bindTex(pr.u, 'uNoise', T.noise, 0);
  gl.bindVertexArray(T.fsVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
  // panel
  pr = progs.panel; gl.useProgram(pr.p);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
  gl.uniformMatrix4fv(pr.u.uVP, false, VP);
  lightUniforms(pr.u);
  bindTex(pr.u, 'uNoise', T.noise, 0); bindTex(pr.u, 'uPieces', T.pieces, 1); bindTex(pr.u, 'uTable', T.table, 2); bindTex(pr.u, 'uAux', T.aux, 3);
  gl.bindVertexArray(mesh.vao); gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);
  // inlaid motifs
  gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  pr = progs.motif; gl.useProgram(pr.p);
  gl.uniformMatrix4fv(pr.u.uVP, false, VP);
  lightUniforms(pr.u); bindTex(pr.u, 'uNoise', T.noise, 0); bindTex(pr.u, 'uAux', T.aux, 3);
  gl.bindVertexArray(motifs.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, motifs.count);
  // lettering
  if (layoutLabels(dt)) more = true;
  pr = progs.label; gl.useProgram(pr.p);
  gl.uniformMatrix4fv(pr.u.uVP, false, VP);
  lightUniforms(pr.u); bindTex(pr.u, 'uNoise', T.noise, 0); bindTex(pr.u, 'uAux', T.aux, 3); bindTex(pr.u, 'uAtlas', T.atlas, 4);
  gl.bindVertexArray(labels.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, labels.count);
  gl.bindVertexArray(null);
  if (firstFrame) {
    firstFrame = false;
    loadingEl.classList.add('gone');
    // let label fades settle before declaring ready
    setTimeout(() => { document.documentElement.dataset.ready = 'true'; }, REDUCED ? 50 : 450);
  }
  if (more && !document.hidden) requestRender(); else lastT = 0;
}

let DPR_CAP = 2;
function resize() {
  DPR = Math.min(DPR_CAP, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
}

// ------------------------------------------------------------------ input
const pointers = new Map();
let gesture = null, vel = { x: 0, y: 0 }, lastMove = 0, downInfo = null;
function bindInput() {
  window.addEventListener('resize', () => { const f = cam.dist / fitDist; resize(); const keep = { ...cam }; fit(); Object.assign(cam, keep); cam.dist = fitDist * f; requestRender(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) requestRender(); });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
    anims.delete(inertia);
    vel = { x: 0, y: 0 };
    if (pointers.size === 1) downInfo = { t: performance.now(), x: e.clientX, y: e.clientY, moved: false, button: e.button, mods: e.shiftKey || e.ctrlKey || e.altKey };
    else downInfo = null;
    gesture = null;
    canvas.classList.add('drag');
    hideHint();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && !pointers.size) {
      tilt.tx = (e.clientX / W - 0.5) * 1.6; tilt.ty = (e.clientY / H - 0.5) * 1.4;
      requestRender(); return;
    }
    const p = pointers.get(e.pointerId); if (!p) return;
    const px = p.x, py = p.y; p.x = e.clientX; p.y = e.clientY;
    if (downInfo && Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y) > 6) downInfo.moved = true;
    if (pointers.size === 1) {
      if (downInfo && (downInfo.button === 2 || downInfo.mods)) { // rotate / tilt with the mouse
        cam.yaw -= (p.x - px) * 0.005; cam.pitch += (p.y - py) * 0.004;
      } else {
        updateCamera();
        const a = groundAt(px, py), b = groundAt(p.x, p.y);
        if (a && b) {
          const dx = a[0] - b[0], dy = a[1] - b[1];
          cam.tx += dx; cam.ty += dy;
          const now = performance.now(), dtm = Math.max(1, now - lastMove); lastMove = now;
          vel.x = vel.x * 0.6 + (dx / dtm) * 0.4; vel.y = vel.y * 0.6 + (dy / dtm) * 0.4;
        }
      }
    } else if (pointers.size === 2) {
      const [A, B] = [...pointers.values()];
      const other = A === p ? B : A;
      // previous positions of the pair
      const pa = [px, py], pb = [other.x, other.y], na = [p.x, p.y];
      const d0 = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]), d1 = Math.hypot(na[0] - pb[0], na[1] - pb[1]);
      const a0 = Math.atan2(pa[1] - pb[1], pa[0] - pb[0]), a1 = Math.atan2(na[1] - pb[1], na[0] - pb[0]);
      const m0 = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2], m1 = [(na[0] + pb[0]) / 2, (na[1] + pb[1]) / 2];
      if (!gesture) {
        const totA = [A.x - A.x0, A.y - A.y0], totB = [B.x - B.x0, B.y - B.y0];
        const moved = Math.hypot(...totA) + Math.hypot(...totB);
        if (moved > 14) {
          const parallelV = totA[1] * totB[1] > 0 && Math.abs(totA[1]) > 2 * Math.abs(totA[0]) && Math.abs(totB[1]) > 2 * Math.abs(totB[0]) && Math.abs(Math.hypot(A.x - B.x, A.y - B.y) - Math.hypot(A.x0 - B.x0, A.y0 - B.y0)) < 30;
          gesture = parallelV ? 'tilt' : 'pinch';
        }
      }
      if (gesture === 'tilt') cam.pitch -= (m1[1] - m0[1]) * 0.006;
      else if (gesture === 'pinch') {
        updateCamera();
        const g0 = groundAt(m0[0], m0[1]);
        cam.dist *= d0 / Math.max(1, d1);
        let da = a1 - a0; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
        cam.yaw += da;
        clampCam(); updateCamera();
        const g1 = groundAt(m1[0], m1[1]);
        if (g0 && g1) { cam.tx += g0[0] - g1[0]; cam.ty += g0[1] - g1[1]; }
      }
    }
    requestRender();
  });
  const end = (e) => {
    const p = pointers.get(e.pointerId); if (!p) return;
    pointers.delete(e.pointerId);
    if (!pointers.size) canvas.classList.remove('drag');
    if (downInfo && !downInfo.moved && performance.now() - downInfo.t < 450 && e.type === 'pointerup') tap(e.clientX, e.clientY);
    else if (!pointers.size && !REDUCED && performance.now() - lastMove < 80 && Math.hypot(vel.x, vel.y) > 0.05) anims.add(inertia), requestRender();
    downInfo = null;
    if (pointers.size === 1) { const q = [...pointers.values()][0]; q.x0 = q.x; q.y0 = q.y; }
    gesture = null;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    updateCamera();
    const g0 = groundAt(e.clientX, e.clientY);
    cam.dist *= Math.exp(e.deltaY * (e.deltaMode ? 0.05 : 0.0018));
    clampCam(); updateCamera();
    const g1 = groundAt(e.clientX, e.clientY);
    if (g0 && g1) { cam.tx += g0[0] - g1[0]; cam.ty += g0[1] - g1[1]; }
    hideHint(); requestRender();
  }, { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.getElementById('sun').addEventListener('click', toggleGyro);
  document.querySelector('.plaque .close').addEventListener('click', hidePlaque);
}
function inertia(dt) {
  cam.tx += vel.x * dt; cam.ty += vel.y * dt;
  const k = Math.exp(-dt / 260); vel.x *= k; vel.y *= k;
  return Math.hypot(vel.x, vel.y) > 0.004;
}
function zoomTo(sx, sy, f) {
  updateCamera();
  const g = groundAt(sx, sy); if (!g) return;
  const d0 = cam.dist, d1 = Math.max(170, d0 * f), t0 = [cam.tx, cam.ty];
  let t = 0;
  anims.add((dt) => {
    t = Math.min(1, t + dt / (REDUCED ? 1 : 460)); const e = 1 - Math.pow(1 - t, 3);
    const d = d0 * Math.pow(d1 / d0, e);
    cam.dist = d;
    const kk = 1 - d / d0; // keeps the tapped point steady
    cam.tx = t0[0] + (g[0] - t0[0]) * kk; cam.ty = t0[1] + (g[1] - t0[1]) * kk;
    return t < 1;
  });
  requestRender();
}
let hintGone = false;
function hideHint() { if (!hintGone) { hintGone = true; document.getElementById('hint').classList.add('gone'); } }

// ------------------------------------------------------------------ tap → brass plaque
const plaque = document.getElementById('plaque');
let lastTap = { t: 0, x: 0, y: 0 };
function tap(sx, sy) {
  const now = performance.now();
  if (now - lastTap.t < 320 && Math.hypot(sx - lastTap.x, sy - lastTap.y) < 30) { lastTap.t = 0; hidePlaque(); zoomTo(sx, sy, 0.45); return; }
  lastTap = { t: now, x: sx, y: sy };
  updateCamera();
  let best = null, bd = 34;
  places.forEach((p, i) => {
    const vis = labels.alpha[i] > 0.5;
    const s = project(p.x, p.y);
    const dl = vis ? Math.hypot(s[0] - sx, s[1] + 12 - sy) - 8 : 1e9;
    const dm = Math.hypot(s[0] - sx, s[1] - sy) + (vis ? 0 : 6) + (4 - p.p) * 2;
    const d = Math.min(dl, dm);
    if (d < bd) { bd = d; best = p; }
  });
  if (best) showPlaque(best); else hidePlaque();
}
function firstSentence(t) { const m = t.match(/^(.{20,}?[.!?])(\s|$)/); return m ? m[1] : t; }
function showPlaque(p) {
  document.getElementById('pl-name').textContent = p.n;
  const alt = p.a ? `${Math.round(p.a).toLocaleString('ca-ES')} m` : '';
  const muni = p.m && p.m !== p.n ? p.m : '';
  document.getElementById('pl-meta').textContent = [alt, muni].filter(Boolean).join(' · ');
  document.getElementById('pl-desc').textContent = firstSentence(p.d || '');
  plaque.classList.add('show'); plaque.setAttribute('aria-hidden', 'false');
}
function hidePlaque() { plaque.classList.remove('show'); plaque.setAttribute('aria-hidden', 'true'); }

// ------------------------------------------------------------------ device tilt moves the lamp
let gyroOn = false;
function onOrient(e) {
  if (e.gamma == null) return;
  tilt.tx = Math.max(-1, Math.min(1, e.gamma / 28));
  tilt.ty = Math.max(-1, Math.min(1, (e.beta - 40) / 28));
  requestRender();
}
async function toggleGyro() {
  const btn = document.getElementById('sun');
  if (gyroOn) { window.removeEventListener('deviceorientation', onOrient); gyroOn = false; btn.classList.remove('on'); tilt.tx = tilt.ty = 0; requestRender(); return; }
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      const r = await DeviceOrientationEvent.requestPermission();
      if (r !== 'granted') return;
    }
  } catch { return; }
  window.addEventListener('deviceorientation', onOrient);
  gyroOn = true; btn.classList.add('on');
  // without a gyroscope, sweep the lamp once so the polish can be seen
  if (!('ondeviceorientation' in window) || matchMedia('(pointer: fine)').matches) {
    let t = 0;
    anims.add((dt) => { t += dt / 2600; tilt.tx = Math.sin(t * Math.PI * 2) * 0.9; tilt.ty = Math.sin(t * Math.PI * 4) * 0.4; return t < 1; });
    requestRender();
  }
}

window.__marq = { cam, requestRender, get fitDist() { return fitDist; }, bench(ms) { return new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; cam.yaw += 0.0005; requestRender(); if (performance.now() - t0 < ms) requestAnimationFrame(f); else res(Math.round(n * 1000 / (performance.now() - t0))); }; requestAnimationFrame(f); }); },
  shown() { return places.filter((p, i) => labels.target[i] > 0).map((p) => p.n + ':' + p.p); },
  screen(x, y) { updateCamera(); return project(x, y); },
  go(x, y, f, yaw, pitch) { cam.tx = x; cam.ty = y; cam.dist = fitDist * f; if (yaw != null) cam.yaw = yaw; if (pitch != null) cam.pitch = pitch; requestRender(); } };
init().catch((e) => { console.error(e); loadingEl.firstElementChild.textContent = 'No s’ha pogut carregar el plafó.'; });
