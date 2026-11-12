// Vitrall — a leaded stained-glass window of the Cerdanya, lit from behind by a moving sun.
// Raw WebGL2. The cartoon (glass pieces, leads, grisaille) is prebuilt from the DEM and the
// orthophoto by scripts/propostes/vitrall/build.mjs; here we only make light pass through it.
import { GLASS_GLSL, MAIN_FS, LIGHT_FS, FULL_VS, LEAD_VS, LEAD_FS } from './shaders.js';

const $ = (id) => document.getElementById(id);
const canvas = $('gl'), lcanvas = $('labels'), lctx = lcanvas.getContext('2d');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const gl = canvas.getContext('webgl2', { antialias: false, depth: true, alpha: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
if (!gl) { $('loading').textContent = 'Aquest navegador no pot mostrar WebGL2.'; throw new Error('no webgl2'); }

// ------------------------------------------------------------------ loading
const D = './data/';
const [meta, leadsBuf, imgs] = await Promise.all([
  fetch(D + 'meta.json').then((r) => r.json()),
  fetch(D + 'leads.bin').then((r) => r.arrayBuffer()),
  Promise.all(['labels.png', 'pieces.png', 'trace.webp', 'matte.webp', 'stain.png'].map(async (f) => {
    const b = await fetch(D + f).then((r) => r.blob());
    return createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  })),
]);
const { WW, WH, ARCH_R, SPRING, BORDER } = meta;

// ------------------------------------------------------------------ GL helpers
function shader(type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(src.split('\n').map((l, i) => i + 1 + ': ' + l).join('\n')); throw new Error(gl.getShaderInfoLog(s)); }
  return s;
}
function program(vs, fs) {
  const p = gl.createProgram(); gl.attachShader(p, shader(gl.VERTEX_SHADER, vs)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}
function tex(img, { nearest = false, mip = false, unit }) {
  const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
  const f = nearest ? gl.NEAREST : gl.LINEAR;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (mip) gl.generateMipmap(gl.TEXTURE_2D);
  return t;
}
// texture units: 0 labels, 1 pieces, 2 trace, 3 matte, 4 stain, 5 lightmap
tex(imgs[0], { nearest: true, unit: 0 });
tex(imgs[1], { nearest: true, unit: 1 });
tex(imgs[2], { mip: true, unit: 2 });
tex(imgs[3], { mip: true, unit: 3 });
tex(imgs[4], { unit: 4 });

// light map: the window rendered small (radiance/4), mipmapped → halo, bloom, coloured spill
const LMW = WW / 4, LMH = WH / 4;
const lmTex = gl.createTexture(); gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, lmTex);
gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(LMW, LMH))) + 1, gl.RGBA8, LMW, LMH);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
const lmFbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, lmFbo);
gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, lmTex, 0);
gl.bindFramebuffer(gl.FRAMEBUFFER, null);

const defs = `#define WW ${WW.toFixed(1)}\n#define WH ${WH.toFixed(1)}\n#define ARCH_R ${ARCH_R.toFixed(3)}\n#define SPRING ${SPRING.toFixed(3)}\n#define BORDER ${BORDER.toFixed(1)}\n`;
const head = '#version 300 es\nprecision highp float;\nprecision highp int;\n' + defs;
const mainP = program(head + FULL_VS, head + GLASS_GLSL + MAIN_FS);
const lightP = program(head + FULL_VS, head + GLASS_GLSL + LIGHT_FS);
const leadP = program(head + LEAD_VS, head + LEAD_FS);
const emptyVao = gl.createVertexArray();

// ------------------------------------------------------------------ lead geometry
// every came segment becomes a capsule quad; junctions get a solder blob; plus the
// outer came along the lancet outline and the iron saddle bars.
const segs = []; // ax, ay, bx, by, w, type
{
  const u = new Uint16Array(leadsBuf); let k = 0; const nC = u[k++];
  for (let c = 0; c < nC; c++) {
    const n = u[k++], w = u[k++] / 10; let px = u[k++] / 16, py = u[k++] / 16;
    for (let i = 1; i < n; i++) { const x = u[k++] / 16, y = u[k++] / 16; segs.push(px, py, x, y, w, 0); px = x; py = y; }
  }
  const nJ = u[k++];
  for (let j = 0; j < nJ; j++) { const x = u[k++] / 16, y = u[k++] / 16; segs.push(x, y, x, y, 6.0, 1); }
  // outer came: lancet outline
  const pts = [];
  for (let y = WH; y > SPRING; y -= 20) pts.push([0, y]);
  const apexL = Math.atan2(-SPRING, WW / 2 - ARCH_R) + 2 * Math.PI;
  for (let a = Math.PI; a < apexL; a += 0.02) pts.push([ARCH_R + ARCH_R * Math.cos(a), SPRING + ARCH_R * Math.sin(a)]);
  pts.push([WW / 2, 0]);
  const cR = WW - ARCH_R, startR = Math.atan2(-SPRING, WW / 2 - cR);
  for (let a = startR + 0.02; a < 0; a += 0.02) pts.push([cR + ARCH_R * Math.cos(a), SPRING + ARCH_R * Math.sin(a)]);
  for (let y = SPRING; y <= WH; y += 20) pts.push([WW, y]);
  pts.push([WW, WH], [0, WH]);
  for (let i = 0; i < pts.length - 1; i++) segs.push(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 13, 3);
  // saddle bars
  for (const y of meta.bars) {
    let x0 = 0, x1 = WW;
    if (y < SPRING) { const dx = Math.sqrt(ARCH_R * ARCH_R - (y - SPRING) ** 2); x0 = ARCH_R - dx; x1 = WW - ARCH_R + dx; }
    segs.push(x0 + 2, y, x1 - 2, y, 9.5, 2);
  }
}
const nSeg = segs.length / 6;
const leadVao = gl.createVertexArray(); gl.bindVertexArray(leadVao);
{
  const v = new Float32Array(nSeg * 4 * 8); const idx = new Uint32Array(nSeg * 6);
  const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let s = 0; s < nSeg; s++) {
    for (let c = 0; c < 4; c++) { const o = (s * 4 + c) * 8; for (let k = 0; k < 6; k++) v[o + k] = segs[s * 6 + k]; v[o + 6] = C[c][0]; v[o + 7] = C[c][1]; }
    idx.set([s * 4, s * 4 + 1, s * 4 + 2, s * 4, s * 4 + 2, s * 4 + 3], s * 6);
  }
  const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
  const A = (name, size, off) => { const l = gl.getAttribLocation(leadP.p, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 32, off * 4); };
  A('aAB', 4, 0); A('aWT', 2, 4); A('aC', 2, 6);
}
gl.bindVertexArray(null);

// ------------------------------------------------------------------ state
const S = {
  w: 0, h: 0, dpr: 1,
  view: { s: 1, x: 0, y: 0 },      // css = p * s + (x, y)
  target: null,                     // animated view target
  fit: 1,
  t: 0.38, drift: !reduceMotion, driftPhase: 0, lastUser: -1e9,
  light: [0, 0], lightTarget: [0, 0],
  sel: 0, selName: null, time: 0,
  dirty: true, lmDirty: true,
};

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = window.innerWidth, h = window.innerHeight;
  S.dpr = dpr; S.w = w; S.h = h;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  lcanvas.width = canvas.width; lcanvas.height = canvas.height;
  const top = 46, bottom = 64;
  const availW = w - 20, availH = h - top - bottom;
  const s = Math.min(availW / (WW + 100), availH / (WH + 140));
  const firstTime = S.fit === 1 && S.view.s === 1;
  const rel = S.view.s / S.fit;
  S.fit = s;
  if (firstTime || rel < 1.05) {
    S.view = { s, x: w / 2 - (WW / 2) * s, y: top + availH / 2 - (WH / 2 + 25) * s };
    S.target = null;
  }
  S.dirty = true;
}
window.addEventListener('resize', () => { resize(); schedule(); });
resize();

// ------------------------------------------------------------------ sun
function sunParams(t) {
  const e = Math.sin(Math.PI * t);
  const sx = WW * (0.95 - 0.9 * t) + S.light[0], sy = WH * (0.66 - 0.5 * e) + S.light[1];
  const warm = 1 - smooth(0.12, 0.62, e);
  const sunCol = mix3([1.0, 0.95, 0.86], [1.0, 0.5, 0.16], warm);
  const amb = mix3([0.66, 0.77, 1.0], [0.8, 0.46, 0.3], warm).map((v) => v * (0.5 + 0.5 * e));
  const sunI = 0.45 + 1.2 * Math.pow(e, 0.7);
  return { sx, sy, sunCol, amb, sunI, warm, e };
}
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function setCommon(P, sp) {
  gl.uniform1i(P.u.uLabel, 0); gl.uniform1i(P.u.uPieces, 1); gl.uniform1i(P.u.uTrace, 2);
  gl.uniform1i(P.u.uMatte, 3); gl.uniform1i(P.u.uStain, 4); gl.uniform1i(P.u.uWin, 5);
  gl.uniform2f(P.u.uSun, sp.sx, sp.sy); gl.uniform3fv(P.u.uSunCol, sp.sunCol); gl.uniform3fv(P.u.uAmb, sp.amb);
  gl.uniform1f(P.u.uSunI, sp.sunI); gl.uniform1f(P.u.uWarm, sp.warm);
  gl.uniform2f(P.u.uLight, S.light[0], S.light[1]);
  gl.uniform1f(P.u.uSel, S.sel); gl.uniform1f(P.u.uTime, S.time);
}

// ------------------------------------------------------------------ frame
let firstFrame = true;
function render() {
  const sp = sunParams(S.t);
  gl.bindVertexArray(emptyVao);
  if (S.lmDirty) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, lmFbo); gl.viewport(0, 0, LMW, LMH);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.useProgram(lightP.p); setCommon(lightP, sp);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, lmTex); gl.generateMipmap(gl.TEXTURE_2D);
    S.lmDirty = false;
  }
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0, 0, 0, 1); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
  gl.useProgram(mainP.p); setCommon(mainP, sp);
  gl.uniform4f(mainP.u.uView, S.view.s, S.view.x, S.view.y, S.dpr);
  gl.uniform2f(mainP.u.uRes, canvas.width, canvas.height);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  // leads
  gl.useProgram(leadP.p);
  gl.uniform1i(leadP.u.uWin, 5);
  gl.uniform4f(leadP.u.uView, S.view.s, S.view.x, S.view.y, S.dpr);
  gl.uniform2f(leadP.u.uCss, S.w, S.h);
  gl.uniform1f(leadP.u.uSunI, sp.sunI); gl.uniform3fv(leadP.u.uAmb, sp.amb); gl.uniform3fv(leadP.u.uSunCol, sp.sunCol);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true);
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.bindVertexArray(leadVao);
  gl.drawElements(gl.TRIANGLES, nSeg * 6, gl.UNSIGNED_INT, 0);
  gl.bindVertexArray(null);
  drawLabels(sp);
  if (firstFrame) {
    firstFrame = false;
    $('loading').classList.add('gone');
    requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; });
  }
}

// ------------------------------------------------------------------ labels: painted scroll banners
const villages = meta.villages;
const placed = [];
function drawLabels(sp) {
  const c = lctx, dpr = S.dpr; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, S.w, S.h);
  placed.length = 0;
  const zoom = S.view.s / S.fit;
  const minP = zoom > 2.6 ? 1 : 2;
  const fs = Math.min(15, 9 + (zoom - 1) * 1.4);
  c.font = `italic ${fs}px Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif`;
  const list = villages.filter((v) => v.p >= minP).sort((a, b) => b.p - a.p || (a.name === S.selName ? -1 : 0));
  if (S.selName) { const i = list.findIndex((v) => v.name === S.selName); if (i > 0) list.unshift(list.splice(i, 1)[0]); }
  // glass light for the banners
  const lum = Math.min(1.15, 0.55 + 0.4 * sp.sunI);
  const warm = sp.warm;
  for (const v of list) {
    const top = v.bbox ? v.bbox[1] : v.y - 6;
    const ax = v.x * S.view.s + S.view.x, ay = top * S.view.s + S.view.y;
    if (ax < -60 || ax > S.w + 60 || ay < -20 || ay > S.h + 20) continue;
    const tw = c.measureText(v.name).width;
    const bw = tw + fs * 1.2, bh = fs * 1.4;
    const bx = ax - bw / 2, by = ay - bh - 4 - Math.min(10, 2 * zoom);
    const pad = v.p >= 3 ? 1 : 4;
    const r = [bx - fs * 0.6 - pad, by - 2 - pad, bx + bw + fs * 0.6 + pad, by + bh + 2 + pad];
    if (placed.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) continue;
    placed.push(r);
    const selected = v.name === S.selName;
    banner(c, bx, by, bw, bh, fs, lum * (selected ? 1.25 : 1), warm, selected);
    c.fillStyle = selected ? '#2a1404' : '#3a2412';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(v.name, ax, by + bh / 2 + 0.5);
    v._r = r;
  }
}
function banner(c, x, y, w, h, fs, lum, warm, sel) {
  const tail = fs * 0.75, curl = h * 0.28;
  // tails (behind), darker glass folded back
  c.lineJoin = 'round';
  const tailPath = (dir) => {
    const x0 = dir < 0 ? x : x + w;
    c.beginPath();
    c.moveTo(x0, y + curl); c.lineTo(x0 + dir * tail, y + curl * 0.6); c.lineTo(x0 + dir * tail * 0.55, y + h / 2 + curl * 0.5);
    c.lineTo(x0 + dir * tail, y + h + curl * 0.4); c.lineTo(x0, y + h + curl * 0.5); c.closePath();
  };
  const g2 = c.createLinearGradient(0, y, 0, y + h);
  const L = (r, g, b, k = 1) => `rgb(${Math.min(255, r * lum * k) | 0},${Math.min(255, g * lum * k * (1 - warm * 0.12)) | 0},${Math.min(255, b * lum * k * (1 - warm * 0.35)) | 0})`;
  g2.addColorStop(0, L(214, 168, 92)); g2.addColorStop(1, L(176, 124, 60));
  for (const d of [-1, 1]) { tailPath(d); c.fillStyle = g2; c.fill(); c.lineWidth = 1.6; c.strokeStyle = '#231b16'; c.stroke(); }
  // body with a gentle wave
  c.beginPath();
  c.moveTo(x, y); c.bezierCurveTo(x + w * 0.33, y - 2.2, x + w * 0.66, y + 2.2, x + w, y);
  c.lineTo(x + w, y + h); c.bezierCurveTo(x + w * 0.66, y + h + 2.2, x + w * 0.33, y + h - 2.2, x, y + h); c.closePath();
  const g = c.createLinearGradient(x, y, x + w * 0.4, y + h * 1.6);
  if (sel) { g.addColorStop(0, L(255, 248, 200)); g.addColorStop(1, L(250, 205, 110)); }
  else { g.addColorStop(0, L(255, 246, 214)); g.addColorStop(0.55, L(246, 226, 168)); g.addColorStop(1, L(228, 196, 128)); }
  c.fillStyle = g; c.fill();
  // streaky glass sheen
  c.save(); c.clip();
  c.globalAlpha = 0.22; c.strokeStyle = '#fff';
  for (let i = -2; i < w / 5; i++) { c.lineWidth = 0.6 + (i % 3) * 0.4; c.beginPath(); c.moveTo(x + i * 5, y + h + 2); c.lineTo(x + i * 5 + h * 0.6, y - 2); c.stroke(); }
  c.restore();
  c.lineWidth = 1.8; c.strokeStyle = '#231b16'; c.stroke();
}

// ------------------------------------------------------------------ interaction
const pointers = new Map();
let gesture = null, lastTap = { t: 0, x: 0, y: 0 };
const toWin = (x, y) => [(x - S.view.x) / S.view.s, (y - S.view.y) / S.view.s];
function clampView(v) {
  const s = Math.max(S.fit * 0.85, Math.min(S.fit * 9, v.s));
  const ww = WW * s, wh = WH * s, m = 60;
  const x = ww < S.w ? Math.max(Math.min(v.x, S.w - ww * 0.5), -ww * 0.5) : Math.min(m, Math.max(S.w - ww - m, v.x));
  const y = wh < S.h ? Math.max(Math.min(v.y, S.h - wh * 0.5), -wh * 0.5) : Math.min(m + 40, Math.max(S.h - wh - m - 60, v.y));
  return { s, x, y };
}
function zoomAt(cx, cy, f, animate) {
  const v = animate ? (S.target || S.view) : S.view;
  const s = Math.max(S.fit * 0.85, Math.min(S.fit * 9, v.s * f)); const k = s / v.s;
  const nv = clampView({ s, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k });
  if (animate) S.target = nv; else { S.view = nv; S.target = null; }
  S.dirty = true; schedule();
}
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now() });
  S.target = null;
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; gesture = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, pinch: true }; }
  else if (pointers.size === 1) gesture = { moved: false };
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse' && !pointers.size) {
    S.lightTarget = [((e.clientX / S.w) - 0.5) * -520, ((e.clientY / S.h) - 0.5) * -420];
    S.dirty = true; schedule(); return;
  }
  const p = pointers.get(e.pointerId); if (!p) return;
  const px = p.x, py = p.y; p.x = e.clientX; p.y = e.clientY;
  if (pointers.size >= 2 && gesture && gesture.pinch) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const f = d / gesture.d; const s = Math.max(S.fit * 0.85, Math.min(S.fit * 9, S.view.s * f)); const k = s / S.view.s;
    S.view = clampView({ s, x: mx - (gesture.mx - S.view.x) * k, y: my - (gesture.my - S.view.y) * k });
    gesture.d = d; gesture.mx = mx; gesture.my = my; S.dirty = true; schedule();
  } else if (pointers.size === 1 && gesture) {
    if (!gesture.moved && Math.hypot(p.x - p.x0, p.y - p.y0) < 6) return;
    gesture.moved = true;
    S.view = clampView({ s: S.view.s, x: S.view.x + (p.x - px), y: S.view.y + (p.y - py) }); S.dirty = true; schedule();
  }
});
const up = (e) => {
  const p = pointers.get(e.pointerId); if (!p) return;
  pointers.delete(e.pointerId);
  const wasTap = gesture && !gesture.pinch && !gesture.moved && performance.now() - p.t0 < 450;
  if (pointers.size === 0) gesture = null;
  else if (pointers.size === 1) gesture = { moved: true };
  if (wasTap && e.type === 'pointerup') onTap(p.x, p.y);
};
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0022), false); }, { passive: false });
canvas.addEventListener('dblclick', (e) => e.preventDefault());

function onTap(x, y) {
  const now = performance.now();
  const dbl = now - lastTap.t < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 34;
  lastTap = { t: now, x, y };
  if (dbl) {
    lastTap.t = 0;
    const z = (S.target || S.view).s / S.fit;
    if (z > 2.2) { const s = S.fit; const tv = { s, x: S.w / 2 - (WW / 2) * s, y: 46 + (S.h - 110) / 2 - (WH / 2 + 25) * s }; S.target = tv; }
    else zoomAt(x, y, 2.6, true);
    return;
  }
  // village hit: banners first, then glyphs
  let hit = null;
  for (const v of villages) if (v._r && placed.includes(v._r) && x >= v._r[0] && x <= v._r[2] && y >= v._r[1] && y <= v._r[3]) { hit = v; break; }
  if (!hit) {
    const [wx, wy] = toWin(x, y); let bd = 18 / S.view.s;
    for (const v of villages) { const cy = v.bbox ? (v.bbox[1] + v.bbox[3]) / 2 : v.y - 3; const d = Math.hypot(v.x - wx, cy - wy); if (d < bd && (v.p >= 2 || S.view.s / S.fit > 2.6)) { bd = d; hit = v; } }
  }
  select(hit);
}
function select(v) {
  const card = $('card');
  if (!v || v.name === S.selName) { S.sel = 0; S.selName = null; card.hidden = true; S.dirty = true; schedule(); S.lmDirty = true; return; }
  S.sel = v.i || 0; S.selName = v.name;
  $('cardName').textContent = v.name;
  $('cardAlt').textContent = `${v.est ? '≈ ' : ''}${Math.round(v.alt).toLocaleString('ca-ES')} m · ${v.m}`;
  $('cardDesc').textContent = v.d;
  card.hidden = false; S.dirty = true; schedule(); S.lmDirty = true;
  // bring the village closer if we are looking at the whole window
  const cur = S.target || S.view;
  if (cur.s / S.fit < 1.9) {
    const s = S.fit * 2.6, cy = v.bbox ? (v.bbox[1] + v.bbox[3]) / 2 : v.y;
    S.target = clampView({ s, x: S.w / 2 - v.x * s, y: S.h * 0.38 - cy * s });
  }
  schedule();
}

// time of day
const hour = $('hour');
hour.value = String(Math.round(S.t * 1000));
hour.addEventListener('input', () => { S.t = 0.03 + 0.94 * (hour.value / 1000); S.lastUser = performance.now(); S.lmDirty = S.dirty = true; schedule(); });
S.t = 0.03 + 0.94 * (hour.value / 1000);

// tilt (device orientation) — only after a tap that asks permission
const tiltBtn = $('tilt');
if ('DeviceOrientationEvent' in window && matchMedia('(pointer: coarse)').matches) tiltBtn.hidden = false;
let tiltOn = false;
tiltBtn.addEventListener('click', async () => {
  if (tiltOn) { tiltOn = false; tiltBtn.classList.remove('on'); S.lightTarget = [0, 0]; S.dirty = true; schedule(); return; }
  try { if (typeof DeviceOrientationEvent.requestPermission === 'function') { const r = await DeviceOrientationEvent.requestPermission(); if (r !== 'granted') return; } } catch { return; }
  tiltOn = true; tiltBtn.classList.add('on');
});
window.addEventListener('deviceorientation', (e) => {
  if (!tiltOn || e.gamma == null) return;
  const gx = Math.max(-1, Math.min(1, e.gamma / 28)), gy = Math.max(-1, Math.min(1, (e.beta - 50) / 28));
  S.lightTarget = [-gx * 420, -gy * 380]; S.dirty = true; schedule();
});

// ------------------------------------------------------------------ loop (render on demand)
let raf = 0, lastDrift = 0;
function loop(now) {
  raf = 0;
  S.time = now / 1000;
  // smooth view animation
  if (S.target) {
    const v = S.view, t = S.target, k = 0.2;
    S.view = { s: v.s + (t.s - v.s) * k, x: v.x + (t.x - v.x) * k, y: v.y + (t.y - v.y) * k };
    if (Math.abs(t.s - v.s) / t.s < 0.002 && Math.abs(t.x - v.x) < 0.5 && Math.abs(t.y - v.y) < 0.5) { S.view = t; S.target = null; }
    S.dirty = true; schedule();
  }
  // backlight follows mouse / tilt softly
  const dl = Math.hypot(S.lightTarget[0] - S.light[0], S.lightTarget[1] - S.light[1]);
  if (dl > 0.5) { S.light[0] += (S.lightTarget[0] - S.light[0]) * 0.12; S.light[1] += (S.lightTarget[1] - S.light[1]) * 0.12; S.dirty = true; schedule(); if (now - lastDrift > 90) S.lmDirty = true; }
  // gentle auto-drift of the sun (throttled), paused for a while after the user moves the slider
  if (S.drift && now - S.lastUser > 12000 && now - lastDrift > 110) {
    lastDrift = now;
    S.driftPhase += 0.11 / 140; // ≈ 140 s for a full swing
    const t = 0.53 + 0.32 * Math.sin(S.driftPhase * Math.PI * 2 + 0.0 - 0.5);
    S.t = t; hour.value = String(Math.round(((t - 0.03) / 0.94) * 1000));
    S.lmDirty = true; S.dirty = true; schedule();
  }
  if (S.sel && now - lastPulse > 50) { S.dirty = true; schedule(); lastPulse = now; } // gentle pulse of the selected village
  if (S.dirty) { S.dirty = false; render(); }
  if (S.target || dl > 0.5 || S.drift || S.sel || S.dirty) schedule();
}
let lastPulse = 0;
function schedule() {
  if (raf || document.hidden) return;
  raf = requestAnimationFrame(loop);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { S.dirty = true; schedule(); } });
if (S.drift) { S.driftPhase = Math.asin(Math.max(-1, Math.min(1, (S.t - 0.53) / 0.32))) / (Math.PI * 2) + 0.5 / (Math.PI * 2); }
schedule();
// debugging/inspection handle
window.vitrall = { S, setView(s, cx, cy) { S.view = { s: S.fit * s, x: S.w / 2 - cx * S.fit * s, y: S.h / 2 - cy * S.fit * s }; S.target = null; S.dirty = true; schedule(); }, setHour(t) { S.drift = false; S.t = t; S.lmDirty = S.dirty = true; schedule(); } };
