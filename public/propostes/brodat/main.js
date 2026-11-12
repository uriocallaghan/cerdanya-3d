// Brodat — the Cerdanya as a hand-embroidered sampler.
// Every mark is a stitch: one instanced quad with a procedural thread shader.
// From afar the piece is shown from a picture of itself (rendered once into a
// mip-mapped texture); close up the real stitches fade in over it.
import { BG_VS, BG_FS, ST_VS, ST_FS, MIP_VS, MIP_FS, TAG_VS, TAG_FS, SUN_FS, NPAL } from './shaders.js';
import { stitchText, textWidth } from './font.js';

const canvas = document.getElementById('cloth');
const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
if (!gl) { document.body.classList.add('nogl'); throw new Error('WebGL2 no disponible'); }

// ------------------------------------------------------------------ data
const buf = await (await fetch('./sampler.bin')).arrayBuffer();
const headLen = new DataView(buf).getUint32(0, true);
const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, headLen)));
const W = head.w, H = head.h;
const grid = new Uint8Array(buf, 4 + headLen, W * H);
const rec = new DataView(buf, 4 + headLen + W * H, head.free * 12);
const MG = 4, FW = 7; // linen margin and frame width, in cells (as in the cloth shader)

const rng = (() => { let s = 977; return () => { s = (s + 0x6d2b79f5) | 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; })();

// Stitches sorted by layer, then by tile, so that what is on screen is a few
// contiguous runs of the instance buffer.
const TS = 30, TX = Math.ceil(W / TS), TY = Math.ceil(H / TS), NL = 5, STRIDE = 20;
const chunkStart = new Uint32Array(NL * TX * TY + 1);
let stitchCount = 0, inst;
{
  const count = new Uint32Array(NL * TX * TY);
  const tileOf = (x, y) => Math.min(TY - 1, Math.max(0, Math.floor(y / TS))) * TX + Math.min(TX - 1, Math.max(0, Math.floor(x / TS)));
  for (let i = 0; i < W * H; i++) if (grid[i]) count[TX * TY + tileOf(i % W, Math.floor(i / W))] += 2;
  for (let i = 0; i < head.free; i++) {
    const o = i * 12;
    count[rec.getUint8(o + 11) * TX * TY + tileOf((rec.getUint16(o, true) + rec.getUint16(o + 4, true)) / 128, (rec.getUint16(o + 2, true) + rec.getUint16(o + 6, true)) / 128)]++;
  }
  for (let i = 0; i < count.length; i++) chunkStart[i + 1] = chunkStart[i] + count[i];
  stitchCount = chunkStart[count.length];
  inst = new ArrayBuffer(stitchCount * STRIDE);
  const F = new Float32Array(inst), B = new Uint8Array(inst), fill = chunkStart.slice(0, count.length);
  const put = (k, x0, y0, x1, y1, w, c, kind) => {
    F[k * 5] = x0; F[k * 5 + 1] = y0; F[k * 5 + 2] = x1; F[k * 5 + 3] = y1;
    B[k * 20 + 16] = w; B[k * 20 + 17] = c; B[k * 20 + 18] = kind; B[k * 20 + 19] = rng() * 256;
  };
  const j = (a) => (rng() - 0.5) * a;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = grid[y * W + x];
    if (!c) continue;
    const ch = TX * TY + tileOf(x, y);
    // the under leg rises to the right, the top leg falls to the right — always the same way, as it should
    put(fill[ch]++, x + 0.04 + j(0.1), y + 0.96 + j(0.1), x + 0.96 + j(0.1), y + 0.04 + j(0.1), 84 * (0.9 + 0.2 * rng()), c, 0);
    put(fill[ch]++, x + 0.04 + j(0.1), y + 0.04 + j(0.1), x + 0.96 + j(0.1), y + 0.96 + j(0.1), 84 * (0.9 + 0.2 * rng()), c, 0);
  }
  for (let i = 0; i < head.free; i++) {
    const o = i * 12, x0 = rec.getUint16(o, true) / 64, y0 = rec.getUint16(o + 2, true) / 64, x1 = rec.getUint16(o + 4, true) / 64, y1 = rec.getUint16(o + 6, true) / 64;
    const kind = rec.getUint8(o + 10), ch = rec.getUint8(o + 11) * TX * TY + tileOf((x0 + x1) / 2, (y0 + y1) / 2), a = kind === 2 ? 0 : 0.04;
    put(fill[ch]++, x0 + j(a), y0 + j(a), x1 + j(a), y1 + j(a), Math.min(255, rec.getUint8(o + 8) * (0.94 + 0.12 * rng())), rec.getUint8(o + 9), kind);
  }
}

// ------------------------------------------------------------------ GL setup
function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const name = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[name] = gl.getUniformLocation(p, name); }
  return { p, u };
}
const bgP = program(BG_VS, BG_FS), stP = program(ST_VS, ST_FS), mipP = program(MIP_VS, MIP_FS), tagP = program(TAG_VS, TAG_FS), sunP = program(BG_VS, SUN_FS);

const palette = new Float32Array(NPAL * 3);
head.palette.forEach((hex, i) => { for (let c = 0; c < 3; c++) palette[i * 3 + c] = parseInt(hex.slice(1 + c * 2, 3 + c * 2), 16) / 255; });

const noiseTex = gl.createTexture();
{
  const n = new Uint8Array(256 * 256 * 4);
  for (let i = 0; i < n.length; i++) n[i] = rng() * 256;
  gl.bindTexture(gl.TEXTURE_2D, noiseTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, n);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
}

const quad = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, quad);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
function stitchVao(data, usage) {
  const vao = gl.createVertexArray(), b = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, data, usage);
  gl.enableVertexAttribArray(1); gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2); gl.vertexAttribDivisor(2, 1);
  gl.bindVertexArray(null);
  return { vao, b };
}
const main = stitchVao(inst, gl.STATIC_DRAW);
const TAG_MAX = 1200, tagData = new ArrayBuffer(TAG_MAX * STRIDE), tagF = new Float32Array(tagData), tagB = new Uint8Array(tagData);
const tagV = stitchVao(tagData, gl.DYNAMIC_DRAW);
const emptyVao = gl.createVertexArray();

function drawRange(v, first, n) {
  if (!n) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, v.b);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, STRIDE, first * STRIDE);
  gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, false, STRIDE, first * STRIDE + 16);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
}
const LIGHT = [-0.55, -0.835];
function useStitch(m00, m01, m10, m11, ox, oy, rw, rh, pxCells, alpha, tx, ty, fat = 1) {
  gl.useProgram(stP.p);
  gl.uniformMatrix2fv(stP.u.uM, false, [m00, m10, m01, m11]);
  gl.uniform2f(stP.u.uO, ox, oy); gl.uniform2f(stP.u.uRes, rw, rh);
  gl.uniform2f(stP.u.uLight, LIGHT[0], LIGHT[1]); gl.uniform2f(stP.u.uTilt, tx, ty);
  gl.uniform1f(stP.u.uPx, pxCells); gl.uniform1f(stP.u.uAlpha, alpha); gl.uniform1f(stP.u.uFat, fat);
  gl.uniform3fv(stP.u.uPal, palette);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, noiseTex); gl.uniform1i(stP.u.uNoise, 0);
}
// draws the layers [l0, l1] of the main piece inside the cell rectangle given
function drawLayers(l0, l1, x0, y0, x1, y1) {
  const tx0 = Math.max(0, Math.floor(x0 / TS)), tx1 = Math.min(TX - 1, Math.floor(x1 / TS)), ty0 = Math.max(0, Math.floor(y0 / TS)), ty1 = Math.min(TY - 1, Math.floor(y1 / TS));
  if (tx0 > tx1 || ty0 > ty1) return;
  gl.bindVertexArray(main.vao);
  for (let l = l0; l <= l1; l++) for (let ty = ty0; ty <= ty1; ty++) {
    const a = chunkStart[l * TX * TY + ty * TX + tx0], b = chunkStart[l * TX * TY + ty * TX + tx1 + 1];
    drawRange(main, a, b - a);
  }
}

// ------------------------------------------------------------------ the picture of the whole piece
gl.enable(gl.BLEND);
gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
const BAKE = Math.max(3, Math.min(6, Math.floor(Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 4096) / Math.max(W, H))));
const mipTex = gl.createTexture();
{
  const tw = W * BAKE, th = H * BAKE;
  gl.bindTexture(gl.TEXTURE_2D, mipTex);
  gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(tw, th))) + 1, gl.RGBA8, tw, th);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, mipTex, 0);
  gl.viewport(0, 0, tw, th);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  useStitch(BAKE, 0, 0, BAKE, 0, 0, tw, th, 1 / BAKE, 1, 0, 0);
  drawLayers(0, 2, 0, 0, W, H);
  useStitch(BAKE, 0, 0, BAKE, 0, 0, tw, th, 1 / BAKE, 1, 0, 0, 1.35); // names a touch bolder from afar, so they read
  drawLayers(3, 3, 0, 0, W, H);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(fbo);
  gl.bindTexture(gl.TEXTURE_2D, mipTex);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const an = gl.getExtension('EXT_texture_filter_anisotropic');
  if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 4);
}

// ------------------------------------------------------------------ view
const view = { x: W / 2, y: H / 2, s: 1 }; // centre in cells, CSS px per cell
let vw = 1, vh = 1, dpr = 1, minS = 1;
const MAX_S = 110;
const tilt = { x: 0, y: 0, tx: 0, ty: 0, mx: 0, my: 0 };
let dirty = true, raf = 0;
const invalidate = () => { dirty = true; if (!raf && !document.hidden) raf = requestAnimationFrame(frame); };

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const first = vw === 1;
  vw = canvas.clientWidth; vh = canvas.clientHeight;
  canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
  const ext = 2 * (MG + FW) + 5;
  const fit = Math.min(vw / (W + ext), vh / (H + ext));
  minS = fit * 0.8;
  if (first) {
    if (vw > vh * 1.05) { // wide screens open on the title and the valley
      const y0 = 6, y1 = head.land[3] + 8;
      view.s = vh / (y1 - y0); view.y = (y0 + y1) / 2;
    } else view.s = fit;
  }
  clampView();
  invalidate();
}
function clampView() {
  view.s = Math.min(MAX_S, Math.max(minS, view.s));
  const hw = vw / view.s / 2, hh = vh / view.s / 2, ex = MG + FW + 3;
  // never lose the cloth: its far edge may not pass the middle of the screen, and when it fits it is centred
  const lim = (c, half, size) => (half * 2 >= size + 2 * ex ? size / 2 : Math.min(size + ex - half * 0.5, Math.max(-ex + half * 0.5, c)));
  view.x = lim(view.x, hw, W); view.y = lim(view.y, hh, H);
}
const toCell = (px, py) => [view.x + (px - vw / 2) / view.s, view.y + (py - vh / 2) / view.s];
const toScreen = (cx, cy) => [(cx - view.x) * view.s + vw / 2, (cy - view.y) * view.s + vh / 2];
function zoomAbout(px, py, factor) {
  const [cx, cy] = toCell(px, py);
  view.s = Math.min(MAX_S, Math.max(minS, view.s * factor));
  view.x = cx - (px - vw / 2) / view.s; view.y = cy - (py - vh / 2) / view.s;
  clampView();
}

// ------------------------------------------------------------------ tag
const places = head.places;
const tag = { place: null, n: 0, born: 0, cx: 0, cy: 0, hw: 0, hh: 0, below: false };
const INK = head.palette.indexOf('#3b2a20'), RED = head.palette.indexOf('#c8452f');
function openTag(pl) {
  tag.place = pl; tag.born = performance.now();
  const alt = `${pl.a.toLocaleString('ca-ES').replace(/\./g, ' ')} m`, u2 = 0.82;
  const wn = textWidth(pl.n), wa = textWidth(alt) * u2;
  tag.hw = Math.max(wn, wa) / 2 + 3.4; tag.hh = 10.2;
  let k = 0;
  const put = (x0, y0, x1, y1, w, c, kind = 0) => {
    if (k >= TAG_MAX) return;
    tagF[k * 5] = x0; tagF[k * 5 + 1] = y0; tagF[k * 5 + 2] = x1; tagF[k * 5 + 3] = y1;
    tagB[k * 20 + 16] = w * 200; tagB[k * 20 + 17] = c; tagB[k * 20 + 18] = kind; tagB[k * 20 + 19] = (k * 97) & 255; k++;
  };
  tag.build = (cx, cy, ax, ay) => { // tag centre and anchor (the village), in tag units
    k = 0;
    put(ax, ay, cx, cy + (cy < ay ? tag.hh - 0.6 : -tag.hh + 0.6), 0.2, RED);
    put(ax, ay, ax, ay, 1.0, RED, 2);
    tag.string = k;
    // a running stitch round the edge
    const hx = tag.hw - 1.5, hy = tag.hh - 1.3;
    for (const [x0, y0, x1, y1] of [[-hx, -hy, hx, -hy], [-hx, hy, hx, hy]]) {
      const n = Math.round((x1 - x0) / 1.7);
      for (let i = 0; i < n; i++) put(cx + x0 + ((x1 - x0) * (i + 0.15)) / n, cy + y0, cx + x0 + ((x1 - x0) * (i + 0.85)) / n, cy + y1, 0.3, RED);
    }
    stitchText(pl.n, cx - wn / 2, cy - 0.9, 1, 1.0, (a, b, c, d) => put(a, b, c, d, 0.44, INK));
    stitchText(alt, cx - wa / 2, cy + 6.4, u2, 0.9, (a, b, c, d) => put(a, b, c, d, 0.36, RED));
    tag.n = k;
    gl.bindBuffer(gl.ARRAY_BUFFER, tagV.b);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Uint8Array(tagData, 0, k * STRIDE));
  };
  tag.sig = '';
  const live = document.getElementById('live');
  if (live) live.textContent = `${pl.n}, ${alt}`;
  invalidate();
}
function closeTag() { if (tag.place) { tag.place = null; invalidate(); } }

function pick(px, py) {
  const [cx, cy] = toCell(px, py), ppc = view.s * dpr, slack = Math.max(1.2, 14 / view.s);
  let best = null, bd = 1e9;
  for (const pl of places) {
    const inRect = (r, g) => r && cx > r[0] - g && cx < r[2] + g && cy > r[1] - g && cy < r[3] + g;
    const hit = inRect(pl.b, slack) || (inRect(pl.l, slack * 0.5) && (!pl.s || ppc > 5.2));
    if (!hit) continue;
    const d = Math.hypot(cx - pl.x, cy - pl.y) - pl.p * 0.5;
    if (d < bd) { bd = d; best = pl; }
  }
  return best;
}

// ------------------------------------------------------------------ frame
let last = 0, anim = null, ready = false;
const vel = { x: 0, y: 0, on: false };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function frame(now) {
  raf = 0;
  const dt = Math.min(50, now - last || 16); last = now;
  let busy = false;
  if (anim) {
    const t = Math.min(1, (now - anim.t0) / anim.ms), e = 1 - (1 - t) ** 3;
    const s = anim.s0 * (anim.s1 / anim.s0) ** e;
    zoomAbout(anim.px, anim.py, s / view.s);
    if (t >= 1) anim = null; else busy = true;
  }
  if (vel.on) {
    view.x -= (vel.x * dt) / view.s; view.y -= (vel.y * dt) / view.s;
    const k = Math.exp(-dt * 0.0042); vel.x *= k; vel.y *= k;
    clampView();
    if (Math.hypot(vel.x, vel.y) < 0.012) vel.on = false; else busy = true;
  }
  // the light seems to move a little when the cloth does
  const gx = tilt.tx + tilt.mx, gy = tilt.ty + tilt.my, kt = 1 - Math.exp(-dt * 0.012);
  tilt.x += (gx - tilt.x) * kt; tilt.y += (gy - tilt.y) * kt;
  tilt.tx *= Math.exp(-dt * 0.006); tilt.ty *= Math.exp(-dt * 0.006);
  if (Math.abs(gx - tilt.x) + Math.abs(gy - tilt.y) > 0.004 || Math.abs(tilt.tx) + Math.abs(tilt.ty) > 0.004) busy = true;

  const cw = canvas.width, chh = canvas.height, ppc = view.s * dpr;
  const ox = cw / 2 - view.x * ppc, oy = chh / 2 - view.y * ppc;
  gl.viewport(0, 0, cw, chh);
  gl.useProgram(bgP.p);
  gl.uniform2f(bgP.u.uRes, cw, chh); gl.uniform2f(bgP.u.uOff, ox, oy); gl.uniform2f(bgP.u.uSize, W, H);
  gl.uniform2f(bgP.u.uTilt, tilt.x, tilt.y); gl.uniform1f(bgP.u.uPpc, ppc);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, noiseTex); gl.uniform1i(bgP.u.uNoise, 0);
  gl.bindVertexArray(emptyVao);
  gl.disable(gl.BLEND);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.enable(gl.BLEND);

  const aStitch = smooth(4.6, 6.8, ppc), aMip = 1 - smooth(6.8, 8.6, ppc), aSmall = smooth(4.2, 6.2, ppc);
  if (aMip > 0) {
    gl.useProgram(mipP.p);
    gl.uniform2f(mipP.u.uRes, cw, chh); gl.uniform2f(mipP.u.uOff, ox, oy); gl.uniform2f(mipP.u.uSize, W, H);
    gl.uniform1f(mipP.u.uPpc, ppc); gl.uniform1f(mipP.u.uAlpha, aMip);
    gl.bindTexture(gl.TEXTURE_2D, mipTex); gl.uniform1i(mipP.u.uTex, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  const m = 9, x0 = view.x - cw / 2 / ppc - m, x1 = view.x + cw / 2 / ppc + m, y0 = view.y - chh / 2 / ppc - m, y1 = view.y + chh / 2 / ppc + m;
  if (aStitch > 0) { useStitch(ppc, 0, 0, ppc, ox, oy, cw, chh, 1 / ppc, aStitch, tilt.x, tilt.y); drawLayers(0, 3, x0, y0, x1, y1); }
  if (aSmall > 0) { useStitch(ppc, 0, 0, ppc, ox, oy, cw, chh, 1 / ppc, aSmall, tilt.x, tilt.y); drawLayers(4, 4, x0, y0, x1, y1); }

  // daylight, multiplied over cloth and thread alike
  gl.useProgram(sunP.p);
  gl.uniform2f(sunP.u.uRes, cw, chh); gl.uniform2f(sunP.u.uOff, ox, oy); gl.uniform2f(sunP.u.uSize, W, H);
  gl.uniform2f(sunP.u.uTilt, tilt.x, tilt.y); gl.uniform1f(sunP.u.uPpc, ppc);
  gl.bindVertexArray(emptyVao);
  gl.blendFunc(gl.DST_COLOR, gl.ZERO);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  if (tag.place) {
    const pl = tag.place, t = Math.min(1, (now - tag.born) / 260), e = 1 + 1.6 * (t - 1) ** 3 + 0.6 * (t - 1) ** 2; // ease out, a little past
    if (t < 1) busy = true;
    const S = 3.0 * dpr; // device px per tag unit
    const gap = 5.5, below = toScreen(pl.x, pl.b[1])[1] < (tag.hh * 2 + gap) * 3.0 + 64;
    const [sx, sy] = toScreen((pl.b[0] + pl.b[2]) / 2, below ? pl.b[3] + 0.3 : pl.b[1] + 0.4); // hang it from the roofs, or below the doorstep
    const ax = sx * dpr, ay = sy * dpr;
    let cx = 0; const cy = below ? gap + tag.hh + 3 : -(gap + tag.hh);
    const half = tag.hw * S + 8 * dpr;
    cx = (Math.min(cw - half, Math.max(half, ax)) - ax) / S;
    const sig = `${Math.round(cx * 8)}|${below}`;
    if (sig !== tag.sig) { tag.build(cx, cy, 0, 0); tag.sig = sig; }
    const rot = -0.045, c = Math.cos(rot) * S * e, s = Math.sin(rot) * S * e;
    // string and knot first, then the tag, then its lettering
    useStitch(c, -s, s, c, ax, ay, cw, chh, 1 / (S * e), Math.min(1, t * 3), tilt.x, tilt.y);
    gl.bindVertexArray(tagV.vao); drawRange(tagV, 0, tag.string);
    gl.useProgram(tagP.p);
    gl.uniformMatrix2fv(tagP.u.uM, false, [c, s, -s, c]);
    gl.uniform2f(tagP.u.uO, ax, ay); gl.uniform2f(tagP.u.uRes, cw, chh); gl.uniform2f(tagP.u.uC, cx, cy); gl.uniform2f(tagP.u.uH, tag.hw, tag.hh);
    gl.uniform1f(tagP.u.uPx, 1 / (S * e)); gl.uniform1f(tagP.u.uAlpha, Math.min(1, t * 3));
    gl.bindTexture(gl.TEXTURE_2D, noiseTex); gl.uniform1i(tagP.u.uNoise, 0);
    gl.bindVertexArray(emptyVao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    useStitch(c, -s, s, c, ax, ay, cw, chh, 1 / (S * e), Math.min(1, t * 3), tilt.x, tilt.y);
    gl.bindVertexArray(tagV.vao); drawRange(tagV, tag.string, tag.n - tag.string);
  }
  gl.bindVertexArray(null);

  if (!ready) { ready = true; document.documentElement.dataset.ready = 'true'; }
  dirty = false;
  if (busy) invalidate();
}

// ------------------------------------------------------------------ hands
const pts = new Map();
let gesture = null, lastTap = { t: 0, x: 0, y: 0 };
canvas.addEventListener('pointerdown', (ev) => {
  canvas.setPointerCapture(ev.pointerId);
  pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  vel.on = false; anim = null;
  if (pts.size === 1) gesture = { kind: 'pan', x0: ev.clientX, y0: ev.clientY, t0: ev.timeStamp, moved: 0, lx: ev.clientX, ly: ev.clientY, lt: ev.timeStamp, vx: 0, vy: 0 };
  else if (pts.size === 2) { const [a, b] = [...pts.values()]; gesture = { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; }
});
canvas.addEventListener('pointermove', (ev) => {
  if (ev.pointerType === 'mouse' && !pts.size) { // the lamp follows the mouse a little
    tilt.mx = (ev.clientX / vw - 0.5) * 0.9; tilt.my = (ev.clientY / vh - 0.5) * 0.9; invalidate(); return;
  }
  const p = pts.get(ev.pointerId);
  if (!p || !gesture) return;
  p.x = ev.clientX; p.y = ev.clientY;
  if (gesture.kind === 'pan' && pts.size === 1) {
    const dx = ev.clientX - gesture.lx, dy = ev.clientY - gesture.ly, dtm = Math.max(1, ev.timeStamp - gesture.lt);
    gesture.moved += Math.hypot(dx, dy);
    view.x -= dx / view.s; view.y -= dy / view.s;
    gesture.vx = gesture.vx * 0.5 + (dx / dtm) * 0.5; gesture.vy = gesture.vy * 0.5 + (dy / dtm) * 0.5;
    gesture.lx = ev.clientX; gesture.ly = ev.clientY; gesture.lt = ev.timeStamp;
    tilt.tx = Math.max(-1, Math.min(1, gesture.vx * 0.45)); tilt.ty = Math.max(-1, Math.min(1, gesture.vy * 0.45));
    clampView(); invalidate();
  } else if (gesture.kind === 'pinch' && pts.size === 2) {
    const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    view.x -= (mx - gesture.mx) / view.s; view.y -= (my - gesture.my) / view.s;
    zoomAbout(mx, my, d / Math.max(1, gesture.d));
    gesture.d = d; gesture.mx = mx; gesture.my = my;
    invalidate();
  }
});
function release(ev) {
  if (!pts.has(ev.pointerId)) return;
  pts.delete(ev.pointerId);
  if (gesture && gesture.kind === 'pan' && pts.size === 0) {
    const g = gesture, quick = ev.timeStamp - g.t0 < 400 && g.moved < 9;
    if (quick && ev.type === 'pointerup') {
      const dbl = ev.timeStamp - lastTap.t < 320 && Math.hypot(ev.clientX - lastTap.x, ev.clientY - lastTap.y) < 32;
      lastTap = { t: dbl ? 0 : ev.timeStamp, x: ev.clientX, y: ev.clientY };
      if (dbl) { closeTag(); const s1 = view.s > MAX_S * 0.6 ? Math.max(minS / 0.8, view.s / 12) : Math.min(MAX_S, view.s * 2.8); anim = { t0: performance.now(), ms: 380, s0: view.s, s1, px: ev.clientX, py: ev.clientY }; invalidate(); }
      else { const pl = pick(ev.clientX, ev.clientY); if (pl && pl !== tag.place) openTag(pl); else closeTag(); }
    } else if (ev.timeStamp - g.lt < 80 && Math.hypot(g.vx, g.vy) > 0.05) { vel.x = g.vx; vel.y = g.vy; vel.on = true; invalidate(); }
  }
  if (pts.size === 1) { const [a] = [...pts.values()]; gesture = { kind: 'pan', x0: a.x, y0: a.y, t0: 0, moved: 99, lx: a.x, ly: a.y, lt: ev.timeStamp, vx: 0, vy: 0 }; }
  else if (pts.size === 0) gesture = null;
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('wheel', (ev) => {
  ev.preventDefault();
  anim = null;
  zoomAbout(ev.clientX, ev.clientY, Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.012 : 0.0016)));
  invalidate();
}, { passive: false });
window.addEventListener('keydown', (ev) => {
  const step = 60 / view.s;
  if (ev.key === '+' || ev.key === '=') zoomAbout(vw / 2, vh / 2, 1.3);
  else if (ev.key === '-') zoomAbout(vw / 2, vh / 2, 1 / 1.3);
  else if (ev.key === 'ArrowLeft') view.x -= step; else if (ev.key === 'ArrowRight') view.x += step;
  else if (ev.key === 'ArrowUp') view.y -= step; else if (ev.key === 'ArrowDown') view.y += step;
  else if (ev.key === 'Escape') closeTag(); else return;
  clampView(); invalidate();
});
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (raf) cancelAnimationFrame(raf); raf = 0; vel.on = false; } else invalidate(); });
canvas.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); location.reload(); });
new ResizeObserver(resize).observe(canvas);
resize();

// for the proposal's own checks
window.__brodat = { view, places, bench(n = 30) { const t0 = performance.now(); for (let i = 0; i < n; i++) { frame(performance.now()); gl.finish(); } const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return +((performance.now() - t0) / n).toFixed(2); }, zoomTo(x, y, s) { view.x = x; view.y = y; view.s = s; clampView(); invalidate(); }, open(name) { const pl = places.find((p) => p.n === name); if (pl) openTag(pl); }, stitches: stitchCount };
