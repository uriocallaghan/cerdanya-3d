// «Món» — the Cerdanya as the world map of a hand-painted adventure.
// Raw WebGL2: one flat painted ground plane that bends away to a close, curved horizon, and every
// mountain, tree, village and cloud standing up on it as a painted sprite that always faces you.
// Sprites live in one atlas; their data sits in a float texture and one instanced draw call paints
// them back to front (a counting sort by depth, redone only when the camera or something moves).
import { SKY_VS, SKY_FS, GROUND_VS, GROUND_FS, DECAL_VS, DECAL_FS, SPRITE_VS, SPRITE_FS } from './shaders.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#scene'), labelsEl = $('#labels'), nearEl = $('#near'), plaqueEl = $('#plaque'), compassEl = $('#compass');
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance' });
if (!gl) { $('#wait').textContent = 'Aquest navegador no pot pintar el mapa (cal WebGL2).'; throw new Error('WebGL2 unavailable'); }
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const DATA = './data/';

// ───────────────────────── loading ─────────────────────────
const image = (src) => new Promise((ok, no) => { const im = new Image(); im.decoding = 'async'; im.onload = () => ok(im); im.onerror = () => no(new Error('no es pot carregar ' + src)); im.src = src; });
const [world, atlasMeta, thingsBuf, groundImg, atlasImg, skyImg, infoImg] = await Promise.all([
  fetch(DATA + 'world.json').then((r) => r.json()), fetch(DATA + 'atlas.json').then((r) => r.json()), fetch(DATA + 'things.bin').then((r) => r.arrayBuffer()),
  image(DATA + 'ground.webp'), image(DATA + 'atlas.webp'), image(DATA + 'sky.webp'), image(DATA + 'info.png'),
]);
const WW = world.w, WH = world.h, places = world.places;
const coarse = matchMedia('(pointer: coarse)').matches;

// land mask + elevations for the traveller's feet
const info = (() => { const c = document.createElement('canvas'); c.width = WW; c.height = WH; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(infoImg, 0, 0, WW, WH); return x.getImageData(0, 0, WW, WH).data; })();
const isLand = (x, z) => x >= 0 && z >= 0 && x < WW && z < WH && info[((z | 0) * WW + (x | 0)) * 4] > 140;
const elevAt = (x, z) => (x >= 0 && z >= 0 && x < WW && z < WH ? info[((z | 0) * WW + (x | 0)) * 4 + 1] * 12 : 0);

// ───────────────────────── GL helpers ─────────────────────────
function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
  return { p, u };
}
const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
function texture(src, { premultiply = false, repeat = false, format = gl.RGBA, maxSize = 4096 } = {}) {
  const limit = Math.min(maxSize, gl.getParameter(gl.MAX_TEXTURE_SIZE));
  if (src.width > limit || src.height > limit) { // shrink for modest GPUs
    const k = limit / Math.max(src.width, src.height), c = document.createElement('canvas'); c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); src = c;
  }
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, format, format, gl.UNSIGNED_BYTE, src);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat === true ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  return t;
}

// a small tiling texture of brush grain (R fine bristle marks, G broad blotches, B soft cloud noise)
function detailCanvas() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  let seed = 7; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const im = x.createImageData(S, S), d = im.data, f = new Float32Array(S * S * 3).fill(0.5);
  const splat = (ch, px, py, rx, ry, ang, amp) => { // soft elliptical dab, wrapped
    const r = Math.ceil(Math.max(rx, ry)), ca = Math.cos(ang), sa = Math.sin(ang);
    for (let yy = -r; yy <= r; yy++) for (let xx = -r; xx <= r; xx++) {
      const u = (xx * ca + yy * sa) / rx, v = (-xx * sa + yy * ca) / ry, q = u * u + v * v; if (q >= 1) continue;
      const X = ((px + xx) % S + S) % S | 0, Y = ((py + yy) % S + S) % S | 0; f[(Y * S + X) * 3 + ch] += amp * (1 - q) * (1 - q);
    }
  };
  for (let i = 0; i < 2600; i++) splat(0, R() * S, R() * S, 5 + R() * 9, 0.8 + R() * 1.1, -0.5 + (R() - 0.5) * 1.2, (R() - 0.5) * 0.5);
  for (let i = 0; i < 260; i++) splat(1, R() * S, R() * S, 14 + R() * 26, 8 + R() * 14, R() * 3.14, (R() - 0.5) * 0.34);
  for (let i = 0; i < 150; i++) splat(2, R() * S, R() * S, 22 + R() * 40, 16 + R() * 26, R() * 3.14, (R() - 0.5) * 0.42);
  for (let i = 0; i < S * S; i++) { d[i * 4] = clamp(f[i * 3]) * 255; d[i * 4 + 1] = clamp(f[i * 3 + 1]) * 255; d[i * 4 + 2] = clamp(f[i * 3 + 2]) * 255; d[i * 4 + 3] = 255; }
  x.putImageData(im, 0, 0); return c;
}

// tufts of grass and little flowers, tiling, for the meadows seen from close
function floraCanvas() {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  let seed = 31; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const wrap = (px, py, f) => { for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) { if (px + dx < -30 || px + dx > S + 30 || py + dy < -30 || py + dy > S + 30) continue; x.save(); x.translate(px + dx, py + dy); f(); x.restore(); } };
  x.lineCap = 'round';
  for (let i = 0; i < 230; i++) { // tufts: three short blades
    const dark = R() < 0.55, col = dark ? 'rgba(62,140,84,0.55)' : 'rgba(222,236,140,0.6)', sc = 0.7 + R() * 0.7;
    wrap(R() * S, R() * S, () => { x.strokeStyle = col; x.lineWidth = 2.2 * sc; for (const a of [-0.5, 0, 0.5]) { x.beginPath(); x.moveTo(a * 5 * sc, 0); x.lineTo(a * 13 * sc, -9 * sc); x.stroke(); } });
  }
  const cols = ['#ffffff', '#fff3a0', '#ffc4d8', '#fff8dc', '#ffe06a', '#d9c8ff'];
  for (let i = 0; i < 46; i++) { // little drifts of flowers
    const col = cols[(R() * cols.length) | 0], n = 3 + ((R() * 6) | 0), pts = []; for (let k = 0; k < n; k++) pts.push([(R() - 0.5) * 34, (R() - 0.5) * 22, 1.6 + R() * 1.3]);
    wrap(R() * S, R() * S, () => { for (const [dx, dy, r] of pts) { x.fillStyle = 'rgba(70,130,90,0.35)'; x.beginPath(); x.arc(dx + 0.8, dy + 1.2, r, 0, 7); x.fill(); x.fillStyle = col; x.beginPath(); x.arc(dx, dy, r, 0, 7); x.fill(); } });
  }
  return c;
}
const texGround = texture(groundImg, { format: gl.RGB, maxSize: coarse ? 3072 : 4096 });
const texAtlas = texture(atlasImg, { premultiply: true }); gl.texParameterf(gl.TEXTURE_2D, gl.TEXTURE_MAX_LOD, 4);
const texSky = texture(skyImg, { premultiply: true, repeat: 'x' });
const texInfo = texture(infoImg, { format: gl.RGB });
const texDetail = texture(detailCanvas(), { repeat: true, format: gl.RGB });
const texFlora = texture(floraCanvas(), { repeat: true, premultiply: true });

// ───────────────────────── instances ─────────────────────────
const SPR = atlasMeta.sprites, AW = atlasMeta.w, AH = atlasMeta.h;
const UV = {}; for (const name in SPR) { const [x, y, w, h] = SPR[name]; UV[name] = [(x + 0.75) / AW, (y + 0.75) / AH, (x + w - 0.75) / AW, (y + h - 0.75) / AH]; }
const uvOf = (name) => UV[name];
const aspectOf = (name) => SPR[name][2] / SPR[name][3];
const DYN = 256;                               // slots reserved for moving things (first row of the data texture)
const NSTATIC0 = world.count;
const smokeFor = places.map((p, i) => (p.pr >= 2 || (i * 7919) % 5 < 2) && p.kind !== 'isolated_dwelling');
const NS = NSTATIC0 + smokeFor.filter(Boolean).length;
const N = DYN + NS, TW = 1024, TH = Math.ceil((N * 4) / TW);
const inst = new Float32Array(TW * TH * 4);    // 4 texels per instance: (x, z, h, w) (u0, v0, u1, v1) (boost, sway, lift, alt) (alpha, nearFade, tint, 0)
const px = new Float32Array(N), pz = new Float32Array(N), plod = new Uint8Array(N), pcls = new Uint8Array(N), pbias = new Float32Array(N);
function setInst(i, x, z, h, name, o = {}) {
  const k = i * 16, uv = uvOf(name), w = (o.w ?? h * aspectOf(name)) * (o.flip ? -1 : 1);
  inst[k] = x; inst[k + 1] = z; inst[k + 2] = h; inst[k + 3] = w;
  inst[k + 4] = uv[0]; inst[k + 5] = uv[1]; inst[k + 6] = uv[2]; inst[k + 7] = uv[3];
  inst[k + 8] = o.boost ?? 0; inst[k + 9] = o.sway ?? 0; inst[k + 10] = o.lift ?? 0; inst[k + 11] = o.alt ?? 0;
  inst[k + 12] = o.alpha ?? 1; inst[k + 13] = o.squash ?? 0; inst[k + 14] = o.glass ?? 0; inst[k + 15] = 0;
  px[i] = x; pz[i] = z;
}
// static things, grouped by tile so whole tiles can be skipped
const TILE = 32, TX = Math.ceil(WW / TILE), TZ = Math.ceil(WH / TILE), tileStart = new Uint32Array(TX * TZ + 1);
{
  const dv = new DataView(thingsBuf), list = [];
  for (let n = 0; n < NSTATIC0; n++) {
    const x = dv.getUint16(n * 8, true) / 64, z = dv.getUint16(n * 8 + 2, true) / 64, name = world.kinds[dv.getUint8(n * 8 + 4)], h = dv.getUint8(n * 8 + 5) / 4;
    let lod = dv.getUint8(n * 8 + 6), cls, o;
    if (/^(m\d|hill)/.test(name)) { cls = 0; o = { squash: 1, glass: 1 }; }
    else if (/^(fir|leaf|poplar|bush)/.test(name)) { cls = 1; o = { boost: 0.7, sway: name.startsWith('fir') ? 0.012 : 0.022, glass: 1 }; }
    else if (/^(hamlet|village|town|puig|chapel)/.test(name)) { cls = 3; o = { boost: 1, glass: 1 }; lod = places[n].pr >= 2 ? 0 : 255; }
    else if (name.startsWith('mist')) { cls = 4; o = { alpha: 0.9, sway: 0.03 }; }
    else { cls = 2; o = { boost: 0.85, glass: 1 }; }
    list.push({ x, z, h, name, lod, cls, o });
    if (n < places.length && smokeFor[n]) list.push({ x: x + h * 0.12, z, h: h * 0.5, name: 'smoke', lod, cls: 3, o: { boost: 1, sway: 0.16, lift: h * 0.62, alpha: 0.85 } });
  }
  const tileOf = (t) => Math.min(TZ - 1, (t.z / TILE) | 0) * TX + Math.min(TX - 1, (t.x / TILE) | 0);
  list.forEach((t, i) => { t.tile = tileOf(t); t.i = i; });
  list.sort((a, b) => a.tile - b.tile || a.i - b.i);
  list.forEach((t, k) => { const i = DYN + k; setInst(i, t.x, t.z, t.h, t.name, t.o); plod[i] = t.lod; pcls[i] = t.cls; tileStart[t.tile + 1] = k + 1; });
  for (let t = 1; t <= TX * TZ; t++) if (tileStart[t] < tileStart[t - 1]) tileStart[t] = tileStart[t - 1];
}
const texInst = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, texInst);
gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, TW, TH, 0, gl.RGBA, gl.FLOAT, inst);
for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
const dynRow = inst.subarray(0, TW * 4);

// ───────────────────────── geometry ─────────────────────────
const progSky = program(SKY_VS, SKY_FS), progGround = program(GROUND_VS, GROUND_FS), progDecal = program(DECAL_VS, DECAL_FS), progSprite = program(SPRITE_VS, SPRITE_FS);
const vaoSky = gl.createVertexArray();
{ gl.bindVertexArray(vaoSky); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); }
const vaoGround = gl.createVertexArray(); let groundCount = 0;
{
  const G = 80, v = new Float32Array((G + 1) * (G + 1) * 2), ix = new Uint16Array(G * G * 6);
  for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) { v[(j * (G + 1) + i) * 2] = (i / G) * 2 - 1; v[(j * (G + 1) + i) * 2 + 1] = (j / G) * 2 - 1; }
  let k = 0; for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const a = j * (G + 1) + i; ix[k++] = a; ix[k++] = a + G + 1; ix[k++] = a + 1; ix[k++] = a + 1; ix[k++] = a + G + 1; ix[k++] = a + G + 2; }
  gl.bindVertexArray(vaoGround);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const e = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, e); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW); groundCount = ix.length;
}
const quad = new Float32Array([-0.5, 0, 0.5, 0, -0.5, 1, 0.5, 1]);
const vaoSprite = gl.createVertexArray(), orderBuf = gl.createBuffer(), order = new Float32Array(N);
{
  gl.bindVertexArray(vaoSprite);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, orderBuf); gl.bufferData(gl.ARRAY_BUFFER, order.byteLength, gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(1, 1);
}
// flat decals on the ground: trail dabs (static) and soft shadows of moving things (dynamic)
const DECAL_F = 10; // x, z, sx, sz, u0, v0, u1, v1, alpha, rot
function decalVao(data, usage) {
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ib); gl.bufferData(gl.ARRAY_BUFFER, data, usage);
  const st = DECAL_F * 4; [[1, 4, 0], [2, 4, 16], [3, 2, 32]].forEach(([loc, n, off]) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, st, off); gl.vertexAttribDivisor(loc, 1); });
  return { vao, buf: ib };
}
const dots = (() => {
  const out = [], seen = new Set(), uv = uvOf('dot'), step = 1.15;
  for (const t of world.trails) {
    let carry = 0;
    for (let k = 0; k + 3 < t.pts.length; k += 2) {
      const ax = t.pts[k], az = t.pts[k + 1], bx = t.pts[k + 2], bz = t.pts[k + 3], l = Math.hypot(bx - ax, bz - az);
      for (let s = carry; s < l; s += step) {
        const x = ax + ((bx - ax) * s) / l, z = az + ((bz - az) * s) / l, key = Math.round(x / 0.8) * 4096 + Math.round(z / 0.8);
        if (seen.has(key) || !isLand(x, z)) continue; seen.add(key);
        out.push(x, z, 0.5, 0.42, ...uv, 0.95, Math.atan2(bz - az, bx - ax));
      }
      carry = (carry - l) % step; if (carry < 0) carry += step;
    }
  }
  return new Float32Array(out);
})();
const dotVao = decalVao(dots, gl.STATIC_DRAW), dotCount = dots.length / DECAL_F;
const MAXSH = 64, shData = new Float32Array(MAXSH * DECAL_F), shVao = decalVao(shData, gl.DYNAMIC_DRAW); let shCount = 0;
const uvShadow = uvOf('shadow'), uvMarker = uvOf('marker');
function pushDecal(x, z, sx, sz, uv, alpha, rot = 0) { if (shCount >= MAXSH) return; const d = shData, k = shCount++ * DECAL_F; d[k] = x; d[k + 1] = z; d[k + 2] = sx; d[k + 3] = sz; d[k + 4] = uv[0]; d[k + 5] = uv[1]; d[k + 6] = uv[2]; d[k + 7] = uv[3]; d[k + 8] = alpha; d[k + 9] = rot; }

// ───────────────────────── camera ─────────────────────────
const puig = places.find((p) => p.name === 'Puigcerdà');
const cam = { x: puig.x - 1.5, z: puig.z + 7.5, D: 0, yaw: 0, pitch: 0, R: 1, curv: 0, fovY: 0, shift: 0, d0: 1, eye: [0, 0, 0], f: [0, -1], r: [1, 0], up: [0, 1, 0], vp: new Float32Array(16), tanX: 1, tanY: 1, W: 1, H: 1, DMIN: 30, DMAX: 1500 };
let dpr = 1, dprCap = 2, slow = 0;
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, dprCap);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); cam.W = w; cam.H = h;
  const portrait = h > w;
  cam.fovY = ((portrait ? 54 : 40) * Math.PI) / 180;
  cam.tanY = Math.tan(cam.fovY / 2); cam.tanX = cam.tanY * (w / h);
  cam.DMAX = Math.max((WW * 0.56) / cam.tanX, (WH * 0.62) / cam.tanY) * 0.92;
  cam.DMIN = portrait ? 30 : 36;
  if (!cam.D) cam.D = portrait ? 72 : 100;
  cam.D = clamp(cam.D, cam.DMIN, cam.DMAX);
  dirty = true;
}
function updateCamera() {
  const t = clamp(Math.log(cam.D / cam.DMIN) / Math.log(cam.DMAX / cam.DMIN));
  cam.zt = t;
  cam.w = smooth(clamp((t - 0.72) / 0.28)) * 0.78; cam.x = lerp(trav.x, WW * 0.5, cam.w); cam.z = lerp(trav.z, WH * 0.5, cam.w);
  cam.pitch = lerp(0.45, 0.96, smooth(t));
  cam.shift = lerp(cam.H > cam.W ? -0.33 : -0.42, -0.1, t);
  cam.R = 520 + cam.D * 0.95; cam.curv = 1 / (2 * cam.R);
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), fx = Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
  cam.f[0] = fx; cam.f[1] = fz; cam.r[0] = -fz; cam.r[1] = fx;
  const ex = cam.x - fx * cam.D * cp, ey = cam.D * sp, ez = cam.z - fz * cam.D * cp;
  cam.eye[0] = ex; cam.eye[1] = ey; cam.eye[2] = ez;
  // view basis: right (r.x, 0, r.z), up (f*sp, cp), back (-f*cp, sp)
  const rx = cam.r[0], rz = cam.r[1], ux = fx * sp, uy = cp, uz = fz * sp, bx = -fx * cp, by = sp, bz = -fz * cp;
  cam.up[0] = ux; cam.up[1] = uy; cam.up[2] = uz;
  const near = cam.D * 0.08, far = cam.D * 4 + 4200, f = 1 / cam.tanY, a = cam.W / cam.H, A = (far + near) / (near - far), B = (2 * far * near) / (near - far);
  // view matrix rows: right, up, back; translation -dot(axis, eye)
  const tx = -(rx * ex + rz * ez), ty = -(ux * ex + uy * ey + uz * ez), tz = -(bx * ex + by * ey + bz * ez);
  // vp = P * V, with P = [f/a 0 0 0; 0 f -shift 0; 0 0 A B; 0 0 -1 0] (shift moves the picture down)
  const m = cam.vp, s = cam.shift;
  m[0] = (f / a) * rx; m[4] = 0; m[8] = (f / a) * rz; m[12] = (f / a) * tx;
  m[1] = f * ux - s * bx; m[5] = f * uy - s * by; m[9] = f * uz - s * bz; m[13] = f * ty - s * tz;
  m[2] = A * bx; m[6] = A * by; m[10] = A * bz; m[14] = A * tz + B;
  m[3] = -bx; m[7] = -by; m[11] = -bz; m[15] = -tz;
  // where the bent ground turns away from the eye: the horizon, measured from the focus along the view
  const dc = -cam.D * cp; cam.d0 = dc + Math.sqrt(dc * dc + 2 * cam.R * ey);
  cam.horizon = -Math.atan(cam.d0 / cam.R);
  cam.boost = 1 + smooth(clamp((cam.D - 150) / 900)) * 1.9;
}
const curveY = (x, z) => -((x - cam.x) ** 2 + (z - cam.z) ** 2) * cam.curv;
const scr = [0, 0, 0];
function project(x, y, z) { // world → css px; scr[2] = clip w (≤ 0 means behind)
  const m = cam.vp, cx = m[0] * x + m[4] * y + m[8] * z + m[12], cy = m[1] * x + m[5] * y + m[9] * z + m[13], cw = m[3] * x + m[7] * y + m[11] * z + m[15];
  scr[0] = (cx / cw * 0.5 + 0.5) * cam.W; scr[1] = (0.5 - cy / cw * 0.5) * cam.H; scr[2] = cw; return scr;
}
const hit = [0, 0];
function groundAt(sx, sy) { // css px → the point of the bent ground under it (or null: sky)
  const nx = (sx / cam.W) * 2 - 1, ny = 1 - (sy / cam.H) * 2, a = nx * cam.tanX, b = (ny - cam.shift) * cam.tanY;
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), fx = cam.f[0], fz = cam.f[1];
  const dx = fx * cp + cam.r[0] * a + cam.up[0] * b, dy = -sp + cam.up[1] * b, dz = fz * cp + cam.r[1] * a + cam.up[2] * b;
  if (dy > -1e-3) return null;
  let y = 0, X = 0, Z = 0;
  for (let i = 0; i < 8; i++) { const t = (y - cam.eye[1]) / dy; X = cam.eye[0] + dx * t; Z = cam.eye[2] + dz * t; const ny2 = curveY(X, Z); if (Math.abs(ny2 - y) < 0.01) { y = ny2; break; } y = lerp(y, ny2, 0.85); }
  if (Math.hypot(X - cam.x, Z - cam.z) > cam.d0 * 0.97) return null;
  hit[0] = X; hit[1] = Z; return hit;
}

// ───────────────────────── the traveller, the dog, clouds, birds ─────────────────────────
const SLOT = { trav: 0, dog: 1, cloud: 2 }, NC = 24, NB = 15; SLOT.bird = SLOT.cloud + NC;
const trav = { x: cam.x, z: cam.z, dir: 'D', flip: false, phase: 0, moving: 0, path: null, s: 0, t: 0, dur: 0, len: 0, target: -1 };
const dogS = { x: cam.x - 2, z: cam.z + 0.6, flip: false, phase: 0, moving: 0 };
const clouds = [];
{ let seed = 99; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < NC; i++) clouds.push({ x: -220 + R() * (WW + 440), z: -160 + R() * (WH + 320), h: 17 + R() * 15, alt: 62 + R() * 22, v: (R() * 4) | 0, sp: 1.1 + R() * 0.9 });
  // one fair-weather cloud just behind the opening view
  clouds[0].x = cam.x + 60; clouds[0].z = cam.z - 95; clouds[1].x = cam.x - 120; clouds[1].z = cam.z - 150; }
const flocks = [[puig.x - 30, puig.z - 20, 46], [WW * 0.3, WH * 0.62, 60], [WW * 0.72, WH * 0.4, 70]];
let time = 0;
function travHeight() { return Math.max(4.8, cam.D * 0.042); }
function updateDynamic(dt) {
  shCount = 0;
  const th = travHeight();
  // traveller
  const f = trav.moving > 0 ? [1, 0, 2, 0][Math.floor(trav.phase) & 3] : 0;
  setInst(SLOT.trav, trav.x, trav.z, th, 't' + trav.dir + f, { flip: trav.flip }); pbias[SLOT.trav] = th * 0.35; pcls[SLOT.trav] = 5;
  pushDecal(trav.x + th * 0.1, trav.z - th * 0.02, th * 0.62, th * 0.26, uvShadow, 0.75, -0.25);
  // dog: trots behind, sits close when the walker stops
  const k = th / 4.8, tx = trav.x - dogS.ox * 2.1 * k + dogS.oz * 0.8 * k, tz = trav.z - dogS.oz * 2.1 * k - dogS.ox * 0.8 * k, ddx = tx - dogS.x, ddz = tz - dogS.z, dd = Math.hypot(ddx, ddz);
  if (dd > 0.15 * k) { const stp = Math.min(dd, Math.max(dd * 6, 7 * k) * dt); dogS.x += (ddx / dd) * stp; dogS.z += (ddz / dd) * stp; dogS.phase += (stp / k) * 2.4; dogS.moving = 0.15; const sxs = ddx * cam.r[0] + ddz * cam.r[1]; if (Math.abs(sxs) > 0.02 * dd) dogS.flip = sxs < 0; if (dd > 60 * k) { dogS.x = tx; dogS.z = tz; } }
  else dogS.moving -= dt;
  const dh = th * 0.42;
  setInst(SLOT.dog, dogS.x, dogS.z, dh, 'dog' + (dogS.moving > 0 ? Math.floor(dogS.phase) & 1 : 0), { flip: dogS.flip }); pbias[SLOT.dog] = dh * 0.3; pcls[SLOT.dog] = 5;
  pushDecal(dogS.x + dh * 0.1, dogS.z, dh * 1.1, dh * 0.4, uvShadow, 0.7, -0.25);
  if (trav.path) { const p = trav.path, e = p.length - 2, ms = 1.6 * Math.max(1, cam.D / 110); pushDecal(p[e], p[e + 1], ms, ms, uvMarker, 0.95, time * 0.8); }
  // clouds drift east and wrap; their shadows slide over the ground
  for (let i = 0; i < NC; i++) {
    const c = clouds[i]; c.x += c.sp * dt; if (c.x > WW + 240) c.x = -240;
    setInst(SLOT.cloud + i, c.x, c.z, c.h, 'cloud' + c.v, { alt: c.alt, glass: 1, boost: 0.7 }); pbias[SLOT.cloud + i] = c.alt * 0.9; pcls[SLOT.cloud + i] = 5;
    const w = c.h * 1.78; pushDecal(c.x + c.alt * 0.45, c.z - c.alt * 0.12, w * 1.05, w * 0.55, uvShadow, 0.6, -0.1);
  }
  for (let i = 0; i < NB; i++) {
    const fl = flocks[(i / 5) | 0], j = i % 5, a = time * 0.11 * (1 + ((i / 5) | 0) * 0.2) + ((i / 5) | 0) * 2.1, row = (j + 1) >> 1, side = j % 2 ? 1 : -1;
    const bx = fl[0] + Math.cos(a) * fl[2] - Math.sin(a) * row * -2.2 + Math.cos(a) * side * row * 1.6, bz = fl[1] + Math.sin(a) * fl[2] * 0.7 + Math.cos(a) * row * -2.2 * 0.7 + Math.sin(a) * side * row * 1.6;
    const flap = (Math.floor(time * 3.2 + i * 0.7) & 1);
    setInst(SLOT.bird + i, bx, bz, 1.25, 'bird' + flap, { alt: 15 + j * 0.6, boost: 0.8, flip: Math.sin(a) * cam.r[0] - Math.cos(a) * 0.7 * cam.r[1] > 0 }); pbias[SLOT.bird + i] = 12; pcls[SLOT.bird + i] = 5;
  }
  for (let i = SLOT.bird + NB; i < DYN; i++) { inst[i * 16 + 2] = 0; inst[i * 16 + 3] = 0; pcls[i] = 6; }
  gl.bindTexture(gl.TEXTURE_2D, texInst); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TW, 1, gl.RGBA, gl.FLOAT, dynRow);
  gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, shVao.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, shData.subarray(0, shCount * DECAL_F));
}
dogS.ox = 0; dogS.oz = 1;

// ───────────────────────── back-to-front order ─────────────────────────
const cand = new Uint32Array(N), ckey = new Float32Array(N), NBUCKET = 2048, bcount = new Uint32Array(NBUCKET + 1);
let drawCount = 0;
function sortSprites() {
  const fx = cam.f[0], fz = cam.f[1], ex = cam.eye[0], ez = cam.eye[2], D = cam.D, tanP = Math.tan(cam.pitch);
  const keepTree = D < 230 ? 255 : D < 420 ? 165 : D < 760 ? 105 : 70, keepLife = D < 380 ? 255 : 150, keepVillage = D < 620 ? 255 : 100;
  const reach = cam.d0 * 1.08 + 70, m = cam.vp;
  let n = 0, kmin = 1e9, kmax = -1e9;
  const push = (i) => { const k = (px[i] - ex) * fx + (pz[i] - ez) * fz - pbias[i]; cand[n] = i; ckey[n++] = k; if (k < kmin) kmin = k; if (k > kmax) kmax = k; };
  for (let i = 0; i < SLOT.bird + NB; i++) push(i);
  const mx = TILE * 0.72 + 46;
  for (let tz = 0; tz < TZ; tz++) for (let tx = 0; tx < TX; tx++) {
    const t = tz * TX + tx, a = tileStart[t], b = tileStart[t + 1]; if (a === b) continue;
    const cx = (tx + 0.5) * TILE, cz = (tz + 0.5) * TILE, dfx = cx - cam.x, dfz = cz - cam.z;
    if (dfx * dfx + dfz * dfz > reach * reach) continue;
    const y = curveY(cx, cz), cw = m[3] * cx + m[7] * y + m[11] * cz + m[15];
    if (cw < -mx) continue;
    const w = Math.max(cw, mx * 0.5), ccx = m[0] * cx + m[4] * y + m[8] * cz + m[12], ccy = m[1] * cx + m[5] * y + m[9] * cz + m[13];
    const rx = mx / cam.tanX / w, ry = mx / cam.tanY / w;
    if (Math.abs(ccx / w) > 1 + rx || ccy / w > 1 + ry || ccy / w < -1 - ry * 2.4) continue;
    for (let k = a; k < b; k++) {
      const i = DYN + k, c = pcls[i];
      if (c === 1) { if (plod[i] > keepTree) continue; } else if (c === 2) { if (plod[i] > keepLife) continue; } else if (c === 3) { if (plod[i] > keepVillage) continue; }
      push(i);
    }
  }
  bcount.fill(0);
  const sc = (NBUCKET - 1) / Math.max(1e-3, kmax - kmin);
  for (let j = 0; j < n; j++) bcount[((kmax - ckey[j]) * sc) | 0]++;
  let acc = 0; for (let b = 0; b < NBUCKET; b++) { const c = bcount[b]; bcount[b] = acc; acc += c; }
  for (let j = 0; j < n; j++) order[bcount[((kmax - ckey[j]) * sc) | 0]++] = cand[j];
  drawCount = n;
  gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, orderBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, order.subarray(0, n));
}

// ───────────────────────── frame ─────────────────────────
function draw() {
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(false);
  const haze = [0.87, 0.93, 0.98];
  // sky
  gl.useProgram(progSky.p); let u = progSky.u;
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  gl.uniform3f(u.u_fwd, cam.f[0] * cp, -sp, cam.f[1] * cp); gl.uniform3f(u.u_right, cam.r[0] * cam.tanX, 0, cam.r[1] * cam.tanX); gl.uniform3f(u.u_up, cam.up[0] * cam.tanY, cam.up[1] * cam.tanY, cam.up[2] * cam.tanY);
  gl.uniform1f(u.u_shift, cam.shift); gl.uniform1f(u.u_horizon, cam.horizon); gl.uniform1f(u.u_time, time);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texSky); gl.uniform1i(u.u_sky, 0);
  gl.bindVertexArray(vaoSky); gl.drawArrays(gl.TRIANGLES, 0, 3);
  // ground
  gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.useProgram(progGround.p); u = progGround.u;
  gl.uniformMatrix4fv(u.u_vp, false, cam.vp); gl.uniform2f(u.u_focus, cam.x, cam.z); gl.uniform1f(u.u_curv, cam.curv);
  gl.uniform1f(u.u_ext, Math.min(cam.d0 * 1.2, 4200)); gl.uniform2f(u.u_size, WW, WH); gl.uniform2f(u.u_fog, cam.d0 * 0.38, cam.d0 * 1.02); gl.uniform3fv(u.u_haze, haze);
  gl.uniform1f(u.u_time, time); gl.uniform1f(u.u_close, 1 - smooth(clamp((cam.D - 45) / 190)));
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texGround); gl.uniform1i(u.u_ground, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texInfo); gl.uniform1i(u.u_info, 1);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, texDetail); gl.uniform1i(u.u_detail, 2);
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, texFlora); gl.uniform1i(u.u_flora, 3);
  gl.bindVertexArray(vaoGround); gl.drawElements(gl.TRIANGLES, groundCount, gl.UNSIGNED_SHORT, 0);
  // decals
  gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -4);
  gl.useProgram(progDecal.p); u = progDecal.u;
  gl.uniformMatrix4fv(u.u_vp, false, cam.vp); gl.uniform2f(u.u_focus, cam.x, cam.z); gl.uniform1f(u.u_curv, cam.curv); gl.uniform2f(u.u_fog, cam.d0 * 0.38, cam.d0 * 1.02); gl.uniform3fv(u.u_haze, haze);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texAtlas); gl.uniform1i(u.u_atlas, 0);
  const dotA = 1 - smooth(clamp((cam.D - 300) / 260));
  if (dotA > 0.01) { gl.uniform1f(u.u_scale, Math.max(1, cam.D / 120)); gl.uniform1f(u.u_alpha, dotA); gl.bindVertexArray(dotVao.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, dotCount); }
  gl.uniform1f(u.u_scale, 1); gl.uniform1f(u.u_alpha, 1); gl.bindVertexArray(shVao.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, shCount);
  gl.disable(gl.POLYGON_OFFSET_FILL);
  // sprites
  gl.useProgram(progSprite.p); u = progSprite.u;
  gl.uniformMatrix4fv(u.u_vp, false, cam.vp); gl.uniform2f(u.u_focus, cam.x, cam.z); gl.uniform1f(u.u_curv, cam.curv); gl.uniform2f(u.u_fog, cam.d0 * 0.42, cam.d0 * 1.05); gl.uniform3f(u.u_haze, 0.72, 0.82, 0.96);
  gl.uniform3f(u.u_right, cam.r[0], 0, cam.r[1]); gl.uniform3f(u.u_up, cam.up[0], cam.up[1], cam.up[2]); gl.uniform3f(u.u_eye, cam.eye[0], cam.eye[1], cam.eye[2]); gl.uniform3f(u.u_back, -cam.f[0] * cp, sp, -cam.f[1] * cp);
  gl.uniform2f(u.u_fwd, cam.f[0], cam.f[1]); gl.uniform2f(u.u_travPos, trav.x, trav.z); gl.uniform3f(u.u_trav, sp, cp, travHeight()); gl.uniform1f(u.u_dist, cam.D); gl.uniform1f(u.u_boost, cam.boost); gl.uniform1f(u.u_time, time); gl.uniform1f(u.u_squash, lerp(1, 0.8, cam.zt));
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texAtlas); gl.uniform1i(u.u_atlas, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texInst); gl.uniform1i(u.u_inst, 1);
  gl.bindVertexArray(vaoSprite); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, drawCount);
}

// ───────────────────────── names ─────────────────────────
const names = places.map((p, i) => { const el = document.createElement('div'); el.className = 'name p' + p.pr; el.textContent = p.name; labelsEl.appendChild(el); return { el, p, i, w: 0, h: 0, on: false, x: 0, y: 0, sx: 0, sy: 0, vis: false }; });
function measureNames() { for (const n of names) { n.w = n.el.offsetWidth; n.h = n.el.offsetHeight; } }
const byRank = [...names].sort((a, b) => b.p.pr - a.p.pr || a.i - b.i);
function updateNames() {
  const placed = [], D = cam.D, showP1 = D < 300, maxD = cam.d0 * 0.8;
  for (let k = -1; k < byRank.length; k++) {
    const n = k < 0 ? selected : byRank[k]; if (!n || (k >= 0 && n === selected)) continue; // the village we are at always keeps its name
    const p = n.p; let on = false;
    const s = 1 + (cam.boost - 1), hh = p.h * s * lerp(1, 0.8, cam.zt);
    const dx = p.x - cam.x, dz = p.z - cam.z, dist = Math.hypot(dx, dz);
    if ((p.pr >= 2 || showP1 || n.i === trav.target || n === selected) && dist < maxD) {
      const y = curveY(p.x, p.z);
      project(p.x + cam.up[0] * hh, y + cam.up[1] * hh, p.z + cam.up[2] * hh);
      if (scr[2] > 0) {
        const x = scr[0], yy = scr[1] - 3; n.sx = x; n.sy = yy + (hh * 0.5 * cam.H) / (2 * scr[2] * cam.tanY) * 2;
        const x0 = x - n.w / 2 - 3, x1 = x + n.w / 2 + 3, y0 = yy - n.h - 1, y1 = yy + 1;
        if (x1 > 0 && x0 < cam.W && y1 > 44 && y0 < cam.H) {
          on = true;
          for (const q of placed) if (x0 < q[2] && x1 > q[0] && y0 < q[3] && y1 > q[1]) { on = false; break; }
          if (on) { placed.push([x0, y0, x1, y1]); n.x = x - n.w / 2; n.y = yy - n.h; n.el.style.transform = `translate3d(${n.x.toFixed(1)}px,${n.y.toFixed(1)}px,0)`; }
        }
      }
      n.vis = scr[2] > 0;
    } else n.vis = false;
    if (on !== n.on) { n.on = on; n.el.classList.toggle('on', on); }
  }
}

// ───────────────────────── walking ─────────────────────────
const adj = places.map(() => []);
world.trails.forEach((t, k) => { let l = 0; for (let i = 0; i + 3 < t.pts.length; i += 2) l += Math.hypot(t.pts[i + 2] - t.pts[i], t.pts[i + 3] - t.pts[i + 1]); adj[t.a].push([t.b, k, false, l]); adj[t.b].push([t.a, k, true, l]); });
function route(a, b) { // Dijkstra over the trail graph → flat [x, z, …]
  const n = places.length, dist = new Float32Array(n).fill(1e9), prev = new Int32Array(n).fill(-1), via = new Array(n), done = new Uint8Array(n); dist[a] = 0;
  for (;;) { let u = -1, best = 1e9; for (let i = 0; i < n; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; } if (u < 0 || u === b) break; done[u] = 1; for (const e of adj[u]) if (dist[u] + e[3] < dist[e[0]]) { dist[e[0]] = dist[u] + e[3]; prev[e[0]] = u; via[e[0]] = e; } }
  if (prev[b] < 0) return null;
  const legs = []; for (let v = b; v !== a; v = prev[v]) legs.push(via[v]); legs.reverse();
  const out = [];
  for (const [, k, rev] of legs) { const pts = world.trails[k].pts; if (rev) for (let i = pts.length - 2; i >= 0; i -= 2) out.push(pts[i], pts[i + 1]); else for (let i = 0; i < pts.length; i += 2) out.push(pts[i], pts[i + 1]); }
  return out;
}
function walkTo(x, z, placeIdx = -1) {
  let pts = [trav.x, trav.z];
  if (placeIdx >= 0) {
    const P = places[placeIdx], direct = Math.hypot(P.x - trav.x, P.z - trav.z);
    let s = -1, ds = 1e9; places.forEach((p, i) => { const d = Math.hypot(p.x - trav.x, p.z - trav.z); if (d < ds) { ds = d; s = i; } });
    const r = direct > 16 && s !== placeIdx && ds < 45 ? route(s, placeIdx) : null;
    if (r) { let from = 0; if (ds < 1.2) from = 2; pts.push(...r.slice(from)); } else pts.push(P.x, P.z);
  } else pts.push(x, z);
  // round the corners a little
  for (let it = 0; it < 2 && pts.length > 4; it++) { const q = [pts[0], pts[1]]; for (let i = 0; i + 3 < pts.length; i += 2) { const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3]; q.push(ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25, ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75); } q.push(pts[pts.length - 2], pts[pts.length - 1]); pts = q; }
  const cum = [0]; for (let i = 0; i + 3 < pts.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]));
  const len = cum[cum.length - 1]; if (len < 0.3) { if (placeIdx >= 0) arrive(placeIdx); return; }
  closePlaque();
  trav.path = pts; trav.cum = cum; trav.len = len; trav.t = 0; trav.seg = 0; trav.target = placeIdx;
  trav.dur = clamp(len / (13 + cam.D * 0.2), 0.7, 5.5);
  vel[0] = vel[1] = 0; dirty = true;
}
function moveTraveller(nx, nz, dt) { // shared by dragging, keys and routes
  const dx = nx - trav.x, dz = nz - trav.z, d = Math.hypot(dx, dz); if (d < 1e-5) return;
  const sx = dx * cam.r[0] + dz * cam.r[1], sy = dx * cam.f[0] + dz * cam.f[1]; // screen right / screen up
  if (Math.abs(sx) > Math.abs(sy) * 1.15) { trav.dir = 'S'; trav.flip = sx < 0; } else { trav.dir = sy > 0 ? 'U' : 'D'; trav.flip = false; }
  trav.phase += clamp((d / travHeight()) * 2.6, 0, 0.5) + dt * 3; trav.moving = 0.14;
  dogS.ox = dx / d; dogS.oz = dz / d;
  trav.x = nx; trav.z = nz; updateCamera(); dirty = true;
}
function stepWalk(dt) {
  if (!trav.path) return;
  trav.t = Math.min(1, trav.t + dt / trav.dur);
  const e = trav.t < 0.5 ? 2 * trav.t * trav.t : 1 - 2 * (1 - trav.t) * (1 - trav.t), s = e * trav.len, c = trav.cum, p = trav.path;
  while (trav.seg < c.length - 2 && c[trav.seg + 1] < s) trav.seg++;
  const k = trav.seg, u = clamp((s - c[k]) / Math.max(1e-6, c[k + 1] - c[k]));
  moveTraveller(lerp(p[k * 2], p[k * 2 + 2], u), lerp(p[k * 2 + 1], p[k * 2 + 3], u), dt);
  if (trav.t >= 1) { const t = trav.target; trav.path = null; trav.dir = 'D'; trav.flip = false; if (t >= 0) arrive(t); }
}
let selected = null;
function arrive(i) {
  const p = places[i];
  plaqueEl.querySelector('h2').textContent = p.name;
  const where = p.sector === 'alta' ? 'Alta Cerdanya' : 'Baixa Cerdanya';
  plaqueEl.querySelector('.meta').textContent = `${p.alt.toLocaleString('ca-ES')} m · ${p.mun && p.mun !== p.name ? p.mun + ' · ' : ''}${where}`;
  plaqueEl.querySelector('.desc').textContent = p.desc || '';
  plaqueEl.hidden = false; plaqueEl.style.animation = 'none'; void plaqueEl.offsetWidth; plaqueEl.style.animation = '';
  document.body.classList.add('plaque-open');
  if (selected) selected.el.classList.remove('sel'); selected = names[i]; selected.el.classList.add('sel');
}
function closePlaque() { if (plaqueEl.hidden) return; plaqueEl.hidden = true; document.body.classList.remove('plaque-open'); if (selected) { selected.el.classList.remove('sel'); selected = null; } trav.target = -1; }
plaqueEl.querySelector('.close').addEventListener('click', closePlaque);
let nearName = '';
function updateNear() {
  let best = -1, bd = 12 * Math.max(1, cam.D / 140);
  for (let i = 0; i < places.length; i++) { const d = Math.hypot(places[i].x - trav.x, places[i].z - trav.z); if (d < bd) { bd = d; best = i; } }
  const txt = best >= 0 ? places[best].name : '';
  if (txt !== nearName) { nearName = txt; nearEl.innerHTML = ''; if (txt) { nearEl.append('Ets a prop de '); const b = document.createElement('b'); b.textContent = txt; nearEl.append(b, ` · ${Math.round(elevAt(trav.x, trav.z) / 10) * 10} m`); } }
}

// ───────────────────────── input ─────────────────────────
const pointers = new Map(); let anchor = null, tapStart = null, gesture = null; const vel = [0, 0]; let lastMove = 0, yawAnim = null;
function tryMove(nx, nz, dt) { // keep the traveller on land, sliding along the border
  if (isLand(nx, nz)) moveTraveller(nx, nz, dt); else if (isLand(nx, trav.z)) moveTraveller(nx, trav.z, dt); else if (isLand(trav.x, nz)) moveTraveller(trav.x, nz, dt); else return false;
  return true;
}
function panTo(sx, sy, dt) {
  if (!anchor) return; const g = groundAt(sx, gripY(sy)); if (!g) return;
  const ox = trav.x, oz = trav.z, k = 1 / (1 - cam.w); tryMove(trav.x + (anchor[0] - g[0]) * k, trav.z + (anchor[1] - g[1]) * k, dt);
  if (dt > 0) { const k = Math.min(1, dt * 12); vel[0] = lerp(vel[0], (trav.x - ox) / dt, k); vel[1] = lerp(vel[1], (trav.z - oz) / dt, k); const v = Math.hypot(vel[0], vel[1]), vmax = cam.D * 2.2; if (v > vmax) { vel[0] *= vmax / v; vel[1] *= vmax / v; } }
}
// Near the horizon a finger's width is a league of ground: keep the grip on the nearer part of the plane.
function gripY(sy) { const d = cam.d0 * 0.4, x = cam.x + cam.f[0] * d, z = cam.z + cam.f[1] * d; project(x, curveY(x, z), z); return Math.max(sy, scr[1]); }
function setAnchor(sx, sy) { const g = groundAt(sx, gripY(sy)); anchor = g ? [g[0], g[1]] : null; }
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, [e.clientX, e.clientY]); yawAnim = null;
  if (pointers.size === 1) { tapStart = [e.clientX, e.clientY, performance.now()]; setAnchor(e.clientX, e.clientY); gesture = e.button === 2 || e.shiftKey ? 'turn' : 'pan'; vel[0] = vel[1] = 0; canvas.classList.add('grabbing'); }
  else if (pointers.size === 2) { tapStart = null; const [a, b] = [...pointers.values()]; gesture = { d: Math.hypot(b[0] - a[0], b[1] - a[1]), a: Math.atan2(b[1] - a[1], b[0] - a[0]) }; setAnchor((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); }
  lastMove = performance.now();
});
canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  const prev = pointers.get(e.pointerId), now = performance.now(), dt = Math.min(0.05, (now - lastMove) / 1000); lastMove = now;
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pointers.size === 1) {
    if (tapStart && Math.hypot(e.clientX - tapStart[0], e.clientY - tapStart[1]) > 7) { tapStart = null; trav.path = null; closePlaque(); }
    if (tapStart) return;
    if (gesture === 'turn') { cam.yaw -= (e.clientX - prev[0]) * 0.006; updateCamera(); dirty = true; }
    else panTo(e.clientX, e.clientY, dt);
  } else if (pointers.size === 2 && gesture && gesture.d) {
    const [a, b] = [...pointers.values()], d = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    trav.path = null; panTo(mx, my, 0);                          // the pair of fingers drags the ground…
    cam.D = clamp(cam.D * (gesture.d / Math.max(20, d)), cam.DMIN, cam.DMAX); let da = ang - gesture.a; if (da > Math.PI) da -= Math.PI * 2; if (da < -Math.PI) da += Math.PI * 2; cam.yaw -= da;
    gesture.d = Math.max(20, d); gesture.a = ang; updateCamera(); setAnchor(mx, my); dirty = true; // …and zooms and turns the world around the traveller
  }
});
function pointerEnd(e) {
  if (!pointers.has(e.pointerId)) return; pointers.delete(e.pointerId);
  if (pointers.size === 1) { const [p] = [...pointers.values()]; setAnchor(p[0], p[1]); gesture = 'pan'; vel[0] = vel[1] = 0; }
  if (pointers.size === 0) {
    canvas.classList.remove('grabbing');
    if (tapStart && e.type === 'pointerup' && performance.now() - tapStart[2] < 500) tap(e.clientX, e.clientY);
    else if (performance.now() - lastMove > 90) vel[0] = vel[1] = 0;
    tapStart = null; gesture = null; anchor = null;
  }
}
canvas.addEventListener('pointerup', pointerEnd); canvas.addEventListener('pointercancel', pointerEnd);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  e.preventDefault(); yawAnim = null;
  if (e.shiftKey) { cam.yaw += e.deltaY * 0.0025; updateCamera(); dirty = true; return; }
  cam.D = clamp(cam.D * Math.exp(clamp(e.deltaY, -120, 120) * (e.ctrlKey ? 0.01 : 0.0022)), cam.DMIN, cam.DMAX); updateCamera(); dirty = true;
}, { passive: false });
function tap(sx, sy) {
  // a name or a village under the finger?
  let best = -1, bd = 1e9;
  for (const n of names) {
    if (!n.vis) continue;
    if (n.on && sx > n.x - 6 && sx < n.x + n.w + 6 && sy > n.y - 6 && sy < n.y + n.h + 6) { best = n.i; bd = -1; break; }
    const d = Math.hypot(sx - n.sx, sy - n.sy); if (d < 26 && d < bd && (n.on || cam.D < 300)) { bd = d; best = n.i; }
  }
  if (best >= 0) { walkTo(places[best].x, places[best].z, best); return; }
  const g = groundAt(sx, sy); if (!g) return;
  if (isLand(g[0], g[1])) walkTo(g[0], g[1]);
}
const keys = new Set();
addEventListener('keydown', (e) => { if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'q', 'e', '+', '-', '='].includes(e.key)) { keys.add(e.key); e.preventDefault(); dirty = true; } if (e.key === 'Escape') closePlaque(); });
addEventListener('keyup', (e) => keys.delete(e.key));
function stepKeys(dt) {
  if (!keys.size) return;
  const mx = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0), my = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
  if (mx || my) { const sp = (7 + cam.D * 0.35) * dt / Math.hypot(mx, my); trav.path = null; closePlaque(); tryMove(trav.x + (cam.r[0] * mx + cam.f[0] * my) * sp, trav.z + (cam.r[1] * mx + cam.f[1] * my) * sp, dt); }
  if (keys.has('q')) cam.yaw -= dt * 1.2; if (keys.has('e')) cam.yaw += dt * 1.2;
  if (keys.has('+') || keys.has('=')) cam.D = clamp(cam.D * Math.exp(-dt * 1.4), cam.DMIN, cam.DMAX); if (keys.has('-')) cam.D = clamp(cam.D * Math.exp(dt * 1.4), cam.DMIN, cam.DMAX);
  dirty = true;
}
compassEl.addEventListener('click', () => { let y = cam.yaw % (Math.PI * 2); if (y > Math.PI) y -= Math.PI * 2; if (y < -Math.PI) y += Math.PI * 2; cam.yaw = y; yawAnim = { from: y, t: 0 }; dirty = true; });

// ───────────────────────── loop ─────────────────────────
let dirty = true, last = performance.now(), lastDraw = 0, first = true, lastYaw = 1e9;
function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden) { last = now; return; }
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  stepKeys(dt); stepWalk(dt);
  if (yawAnim) { yawAnim.t = Math.min(1, yawAnim.t + dt * 2.2); cam.yaw = yawAnim.from * (1 - smooth(yawAnim.t)); if (yawAnim.t >= 1) yawAnim = null; dirty = true; }
  if (!pointers.size && !trav.path && (Math.abs(vel[0]) > 0.4 || Math.abs(vel[1]) > 0.4)) { // glide to a stop
    if (!tryMove(trav.x + vel[0] * dt, trav.z + vel[1] * dt, dt)) vel[0] = vel[1] = 0; const k = Math.exp(-dt * 4.5); vel[0] *= k; vel[1] *= k;
  }
  if (trav.moving > 0) { trav.moving -= dt; if (trav.moving <= 0) dirty = true; }
  const busy = dirty || trav.path || pointers.size || dogS.moving > 0;
  if (!busy && now - lastDraw < 66) return; // idle: a slow ambient tick for clouds, smoke and wind
  // a phone that cannot keep up gets a slightly softer picture rather than a stuttering one
  if (busy && !first) { slow = dt > 0.03 ? slow + 1 : Math.max(0, slow - 2); if (slow > 24 && dprCap > 1.01) { dprCap = Math.max(1, dprCap - 0.35); slow = 0; resize(); } }
  time += Math.min(0.1, (now - lastDraw) / 1000); lastDraw = now;
  updateCamera(); updateDynamic(Math.min(0.1, busy ? dt : 0.066)); sortSprites(); draw();
  if (dirty || trav.path) { updateNames(); updateNear(); }
  if (cam.yaw !== lastYaw) { lastYaw = cam.yaw; compassEl.style.setProperty('--yaw', (-cam.yaw * 180 / Math.PI).toFixed(1) + 'deg'); }
  dirty = false;
  if (first) { first = false; document.documentElement.dataset.ready = 'true'; }
}
addEventListener('resize', () => { resize(); measureNames(); });
resize(); measureNames(); updateCamera();
requestAnimationFrame(frame);
// for poking at it from the console / tests
window.__mon = { cam, trav, places, get drawn() { return drawCount; }, walkTo: (name) => { const i = places.findIndex((p) => p.name === name); if (i >= 0) walkTo(places[i].x, places[i].z, i); }, set: (o) => { if (o.x !== undefined) { trav.x = o.x; trav.z = o.z; dogS.x = o.x - 2; dogS.z = o.z + 0.6; } if (o.D) cam.D = clamp(o.D, cam.DMIN, cam.DMAX); if (o.yaw !== undefined) cam.yaw = o.yaw; dirty = true; } };
