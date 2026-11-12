// «Joguines de fusta» — the Cerdanya as a set of natural wooden toys. Raw WebGL2, own renderer.
import * as S from './glsl.js';
import { buildBoard, THRESH } from './board.js';
import * as TY from './toys.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#c');
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
if (!gl) { $('#loading').textContent = 'Cal un navegador amb WebGL2.'; throw new Error('no webgl2'); }
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ------------------------------------------------------------------ small math
const m4 = {
  mul(a, b) { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; },
  persp(fy, as, n, f) { const t = 1 / Math.tan(fy / 2), o = new Float32Array(16); o[0] = t / as; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = (2 * f * n) / (n - f); return o; },
  ortho(l, r, b, t, n, f) { const o = new Float32Array(16); o[0] = 2 / (r - l); o[5] = 2 / (t - b); o[10] = -2 / (f - n); o[12] = -(r + l) / (r - l); o[13] = -(t + b) / (t - b); o[14] = -(f + n) / (f - n); o[15] = 1; return o; },
  look(e, c, u) {
    let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2]; let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
    let xx = u[1] * zz - u[2] * zy, xy = u[2] * zx - u[0] * zz, xz = u[0] * zy - u[1] * zx; l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0, -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1]);
  },
};
const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// ------------------------------------------------------------------ GL helpers
function prog(vs, fs) {
  const p = gl.createProgram();
  for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s), src.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n')); throw new Error('shader'); }
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(p)); throw new Error('link'); }
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); const name = info.name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}
function buf(data, target = gl.ARRAY_BUFFER, usage = gl.STATIC_DRAW) { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, usage); return b; }
function attr(loc, b, size, stride = 0, off = 0, div = 0) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off); if (div) gl.vertexAttribDivisor(loc, div); }

async function loadPixels(url) {
  const bmp = await createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0);
  return { w: bmp.width, h: bmp.height, data: g.getImageData(0, 0, bmp.width, bmp.height).data, bmp };
}

// ------------------------------------------------------------------ data
const [rel, cov, meta, places] = await Promise.all([
  loadPixels('./data/relief.webp'), loadPixels('./data/cover.webp'),
  fetch('./data/meta.json').then((r) => r.json()), fetch('/data/places.geojson').then((r) => r.json()),
]);
const GW = meta.w, GH = meta.h;
const H = new Float32Array(GW * GH), MK = new Float32Array(GW * GH);
for (let i = 0; i < GW * GH; i++) { H[i] = rel.data[i * 4] * 256 + rel.data[i * 4 + 1]; MK[i] = rel.data[i * 4 + 2] / 255; }
// soften the relief so every slab reads as a smooth jigsawed piece rather than a contour map
function blur(src, w, h, sigma) {
  const r = Math.ceil(sigma * 2.5), k = []; let ks = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(v); ks += v; }
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let i = -r; i <= r; i++) s += src[y * w + Math.min(w - 1, Math.max(0, x + i))] * k[i + r]; tmp[y * w + x] = s / ks; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let i = -r; i <= r; i++) s += tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x] * k[i + r]; out[y * w + x] = s / ks; }
  return out;
}
H.set(blur(H, GW, GH, 2.2));
const U = 10 / GW;           // world units per grid px (board is 10 wide)
const T = 0.072;             // slab thickness
const STEP = 3;
const tB0 = performance.now();
const board = buildBoard(H, MK, GW, GH, { step: STEP, U, T, R: 0.02 });
const NL = THRESH.length;
const tBuild = performance.now() - tB0;
const mercX = (lng) => ((lng + 180) / 360) * 256 * 2 ** meta.z - meta.x0;
const mercY = (lat) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** meta.z - meta.y0; };
const toWorld = (lng, lat) => [(mercX(lng) - GW / 2) * U, (mercY(lat) - GH / 2) * U];
const gridToWorld = (gx, gy) => [(gx - GW / 2) * U, (gy - GH / 2) * U];
const levelAt = (x, z) => {
  const i = Math.round((x / U + GW / 2) / STEP), j = Math.round((z / U + GH / 2) / STEP);
  if (i < 0 || j < 0 || i >= board.NX || j >= board.NY) return -1;
  return board.level[j * board.NX + i];
};
const flatLevel = (x, z, r) => {
  const l = levelAt(x, z); if (l < 0) return -1;
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; if (levelAt(x + Math.cos(a) * r, z + Math.sin(a) * r) !== l) return -1; }
  return l;
};
const coverAt = (x, z) => {
  const gx = Math.round(x / U + GW / 2), gy = Math.round(z / U + GH / 2);
  if (gx < 0 || gy < 0 || gx >= GW || gy >= GH) return [0, 0, 0];
  const i = (gy * GW + gx) * 4; return [cov.data[i] / 255, cov.data[i + 1] / 255, cov.data[i + 2] / 255];
};
const topY = (l) => (l + 1) * T;

// ------------------------------------------------------------------ GPU resources: board
const progBoard = prog(S.BOARD_VS, S.BOARD_FS), progToy = prog(S.TOY_VS, S.TOY_FS), progFloor = prog(S.FLOOR_VS, S.FLOOR_FS);
const progDepth = prog(S.DEPTH_VS, S.DEPTH_FS), progDepthToy = prog(S.DEPTH_TOY_VS, S.DEPTH_FS), progPost = prog(S.POST_VS, S.POST_FS);

const boardVao = gl.createVertexArray(); gl.bindVertexArray(boardVao);
attr(0, buf(board.pos), 3); attr(1, buf(board.nor), 3); attr(2, buf(board.att), 2);
buf(board.idx, gl.ELEMENT_ARRAY_BUFFER);
const boardCount = board.idx.length;

const floorVao = gl.createVertexArray(); gl.bindVertexArray(floorVao);
{ const F = 70; attr(0, buf(new Float32Array([-F, 0, -F, F, 0, -F, F, 0, F, -F, 0, -F, F, 0, F, -F, 0, F])), 3); }

// land cover (information only) as RGBA8
const texCov = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, texCov);
gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, cov.bmp);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
// tileable smooth value noise (period 16 lattice cells over 64 texels), replaces per-pixel hashing
const texNoise = gl.createTexture(); gl.bindTexture(gl.TEXTURE_3D, texNoise);
{
  const N = 64, C = 16, lat = new Float32Array(C * C * C), r = rng(11); for (let i = 0; i < lat.length; i++) lat[i] = r();
  const d = new Uint8Array(N * N * N), sm = (t) => t * t * (3 - 2 * t);
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = (x / N) * C, fy = (y / N) * C, fz = (z / N) * C, ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
    const tx = sm(fx - ix), ty = sm(fy - iy), tz = sm(fz - iz);
    const L = (a, b, c) => lat[((c % C) * C + (b % C)) * C + (a % C)];
    const v = (L(ix, iy, iz) * (1 - tx) + L(ix + 1, iy, iz) * tx) * (1 - ty) + (L(ix, iy + 1, iz) * (1 - tx) + L(ix + 1, iy + 1, iz) * tx) * ty;
    const w = (L(ix, iy, iz + 1) * (1 - tx) + L(ix + 1, iy, iz + 1) * tx) * (1 - ty) + (L(ix, iy + 1, iz + 1) * (1 - tx) + L(ix + 1, iy + 1, iz + 1) * tx) * ty;
    d[(z * N + y) * N + x] = Math.round((v * (1 - tz) + w * tz) * 255);
  }
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, N, N, N, 0, gl.RED, gl.UNSIGNED_BYTE, d);
  for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, p, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
}
// baked occlusion: R = at the foot of higher slabs, G = the board's contact shadow on the mat
const texAo = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, texAo);
{
  const lv = new Int8Array(GW * GH);
  for (let i = 0; i < GW * GH; i++) { if (MK[i] < 0.5) { lv[i] = -1; continue; } let l = 0; for (let k = 1; k < THRESH.length; k++) if (H[i] >= THRESH[k]) l++; lv[i] = l; }
  const at = (x, y) => (x < 0 || y < 0 || x >= GW || y >= GH ? -1 : lv[y * GW + x]);
  const d = new Uint8Array(GW * GH * 2), r1 = 0.045 / U, r2 = 0.06 / U;
  const dirs = [...Array(8).keys()].map((k) => [Math.cos(k * 0.785398), Math.sin(k * 0.785398)]);
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    const L = lv[y * GW + x]; let occ = 0, fo = 0;
    for (const [dx, dy] of dirs) {
      const a = at(Math.round(x + dx * r1), Math.round(y + dy * r1)), b = at(Math.round(x + dx * r1 * 2.2), Math.round(y + dy * r1 * 2.2));
      occ += Math.min(1, Math.max(0, a - L)) + 0.6 * Math.min(1, Math.max(0, b - L));
      fo += (at(Math.round(x + dx * r2), Math.round(y + dy * r2)) >= 0 ? 1 : 0) + 0.6 * (at(Math.round(x + dx * r2 * 2.5), Math.round(y + dy * r2 * 2.5)) >= 0 ? 1 : 0);
    }
    d[(y * GW + x) * 2] = Math.round((1 - (occ / 12.8) * 0.85) * 255);
    d[(y * GW + x) * 2 + 1] = Math.round((1 - (fo / 12.8) * 0.5) * 255);
  }
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, GW, GH, 0, gl.RG, gl.UNSIGNED_BYTE, d);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}
const mapU = [-GW / 2 * U - 0.5 * U, -GH / 2 * U - 0.5 * U, 1 / (GW * U), 1 / (GH * U)];

// ------------------------------------------------------------------ toys
const kinds = {};
function kind(name, geo, grain = 7) {
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  attr(0, buf(new Float32Array(geo.p)), 3); attr(1, buf(new Float32Array(geo.n)), 3); attr(2, buf(new Float32Array(geo.c)), 4);
  const ib = buf(new Uint32Array(geo.i), gl.ELEMENT_ARRAY_BUFFER);
  const inst = gl.createBuffer();
  attr(3, inst, 4, 32, 0, 1); attr(4, inst, 4, 32, 16, 1);
  if (geo.g) attr(5, buf(new Float32Array(geo.g)), 3);
  kinds[name] = { vao, ib, inst, n: geo.i.length, items: [], data: null, grain, useG: geo.g ? 1 : 0 };
  return kinds[name];
}
const R = rng(7);
const items = []; // pickable things
function removeItem(it) {
  const K = kinds[it.k]; K.items.splice(K.items.indexOf(it), 1); K.items.forEach((o, i) => { o.idx = i; });
  items.splice(items.indexOf(it), 1);
  if (it.village) it.village.toys.splice(it.village.toys.indexOf(it), 1);
}
function place(k, x, y, z, rot, scale, extra = {}) {
  const it = { k, x, y, z, rot, scale, seed: R(), hop: 0, tilt: 0, idx: kinds[k].items.length, ...extra };
  kinds[k].items.push(it); items.push(it); return it;
}
kind('fir', TY.makeFir(0), 10); kind('fir2', TY.makeFir(1), 10);
kind('lolly', TY.makeLolly(0)); kind('lolly2', TY.makeLolly(1));
kind('house0', TY.makeHouse(0), 11); kind('house1', TY.makeHouse(1), 11); kind('house2', TY.makeHouse(2), 11);
kind('church', TY.makeChurch());
kind('sheep', TY.makeSheep()); kind('cow', TY.makeCow(0)); kind('cow2', TY.makeCow(1));
kind('hay', TY.makeHay()); kind('balloon', TY.makeBalloon(), 5); kind('rainbow', TY.makeRainbow(), 3);
kind('cloud', TY.makeCloud(), 4); kind('stick', TY.makeStick(1.0), 5); kind('sun', TY.makeSun(), 4);
kind('loco', TY.makeLoco()); kind('carA', TY.makeCar(TY.COLORS.green)); kind('carB', TY.makeCar(TY.COLORS.yellow)); kind('carC', TY.makeCar(TY.COLORS.blue));

const occupied = []; // [x, z, r]
// ------------------------------------------------------------------ the little railway (on risers where the board steps)
const track = (() => {
  const [bx, bz] = toWorld(1.772, 42.372), [qx, qz] = toWorld(1.912, 42.427);
  const cx = (bx + qx) / 2, cz = (bz + qz) / 2, ax = (qx - bx) / 2, az = (qz - bz) / 2;
  const la = Math.hypot(ax, az) + 0.14, ux = ax / Math.hypot(ax, az), uz = az / Math.hypot(ax, az);
  const lb = 0.4, pts = [];
  // a rounded "stadium" oval, slightly bowed like the valley
  for (let k = 0; k < 160; k++) {
    const t = (k / 160) * Math.PI * 2, c = Math.cos(t), sn = Math.sin(t);
    const sq = c, sq2 = sn;
    const u = sq * la, v = sq2 * lb + 0.12 * (1 - (u / la) ** 2);
    pts.push([cx + ux * u - uz * v, cz + uz * u + ux * v]);
  }
  // resample evenly (closed)
  const L = []; let tot = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; L.push(tot); tot += Math.hypot(q[0] - p[0], q[1] - p[1]); }
  const ds = 0.02, N = Math.floor(tot / ds), P = [];
  let j = 0;
  for (let k = 0; k < N; k++) { const s = (k / N) * tot; while (j + 1 < pts.length && L[j + 1] < s) j++; const p = pts[j], q = pts[(j + 1) % pts.length]; const seglen = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; const t = (s - L[j]) / seglen; P.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  // relax the loop a little more
  for (let it = 0; it < 40; it++) { const Q = P.map((p, i) => { const a3 = P[(i + N - 1) % N], b3 = P[(i + 1) % N]; return [(a3[0] + b3[0] + p[0] * 2) / 4, (a3[1] + b3[1] + p[1] * 2) / 4]; }); P.splice(0, N, ...Q); }
  const ground = P.map(([x, z]) => topY(Math.max(0, levelAt(x, z))));
  // riser heights: dilate then smooth into ramps
  const W1 = 18, hh = ground.map((_, i) => { let m = 0; for (let d = -W1; d <= W1; d++) m = Math.max(m, ground[(i + d + N) % N]); return m; });
  const W2 = 14, hs = hh.map((_, i) => { let s = 0; for (let d = -W2; d <= W2; d++) s += hh[(i + d + N) % N]; return s / (2 * W2 + 1); });
  const hy = hs.map((h) => h + 0.012); // dilation (±16) ≥ smoothing (±14): never below the board, no steps
  return { P, ground, hy, N, len: N * ds };
})();
for (let i = 0; i < track.N; i += 3) occupied.push([track.P[i][0], track.P[i][1], 0.05]);

// villages
const isFree = (x, z, r) => occupied.every(([ox, oz, or]) => (ox - x) ** 2 + (oz - z) ** 2 > (or + r) ** 2);
const villages = [];
const feats = places.features.filter((f) => f.geometry && f.geometry.type === 'Point').sort((a, b) => b.properties.priority - a.properties.priority);
const HS = 0.15; // house scale
for (const f of feats) {
  const p = f.properties; const [lng, lat] = f.geometry.coordinates;
  let [x, z] = toWorld(lng, lat);
  if (levelAt(x, z) < 0) continue;
  // nudge onto a flat spot
  let best = null;
  for (let r = 0; r < 0.3 && !best; r += 0.03) for (let a = 0; a < 12; a++) {
    const xx = x + Math.cos(a * 0.52) * r, zz = z + Math.sin(a * 0.52) * r;
    if (flatLevel(xx, zz, 0.07) >= 0) { best = [xx, zz]; break; }
    if (r === 0) break;
  }
  if (best) [x, z] = best;
  const lvl = Math.max(0, levelAt(x, z));
  const v = { name: p.name, alt: p.altitude, desc: p.description || '', prio: p.priority, x, z, y: topY(lvl), toys: [], elev: Math.round(H[Math.round(mercY(lat)) * GW + Math.round(mercX(lng))]) };
  const n = p.priority >= 4 ? 6 : p.priority === 3 ? 4 : p.priority === 2 ? 2 : 1;
  const spots = [];
  if (p.priority >= 3) spots.push(['church', 0, 0]);
  const rr = R;
  for (let i = spots.length; i < n + (p.priority >= 3 ? 1 : 0); i++) {
    const a = i * 2.4 + rr() * 0.6, r = (p.priority >= 3 ? 0.12 : 0.07) + (i > 3 ? 0.07 : 0) + rr() * 0.03;
    spots.push(['house' + Math.floor(rr() * 3), n === 1 ? 0 : Math.cos(a) * r, n === 1 ? 0 : Math.sin(a) * r * 0.8]);
  }
  for (const [k, dx, dz] of spots) {
    const xx = x + dx, zz = z + dz;
    const l = levelAt(xx, zz); if (l < 0) continue;
    if (!isFree(xx, zz, 0.045)) continue;
    const scale = k === 'church' ? HS * 1.05 : HS * (0.85 + rr() * 0.2);
    const it = place(k, xx, topY(l), zz, (rr() - 0.5) * 0.9 + (k === 'church' ? 0.2 : 0), scale, { village: v });
    occupied.push([xx, zz, 0.06]); v.toys.push(it);
  }
  if (v.toys.length) villages.push(v);
}

// river polylines (world) for riparian trees and the train track
const rivers = meta.rivers.map((r) => r.map(([gx, gy, a]) => [...gridToWorld(gx, gy), a]));

// the big set pieces
{
  const at = (lng, lat) => { const [x, z] = toWorld(lng, lat); const l = Math.max(0, levelAt(x, z)); return [x, topY(l), z]; };
  let [x, y, z] = at(1.86, 42.40);
  place('balloon', x, y, z, 0.3, 0.32, { big: true, name: 'globus' }); occupied.push([x, z, 0.16]);
  [x, y, z] = at(2.02, 42.54); place('rainbow', x, y - 0.02, z, -0.75, 0.95, { big: true });
  for (let u = -1.25; u <= 1.25; u += 0.12) if (Math.abs(u) > 0.2) {
    const fx = x + Math.cos(-0.75) * u * 0.95, fz = z - Math.sin(-0.75) * u * 0.95;
    occupied.push([fx, fz, 0.12]);
    // lift away any little house standing where the rainbow's feet go
    for (let k = items.length - 1; k >= 0; k--) { const it = items[k]; if (!it.big && !it.train && !it.static && (it.x - fx) ** 2 + (it.z - fz) ** 2 < 0.16 ** 2) removeItem(it); }
  }
  const cloud = (lng, lat, h, rot, sc) => { const [x2, y2, z2] = at(lng, lat); const st = place('stick', x2, y2, z2, 0, h, { big: true }); occupied.push([x2, z2, 0.2]); const cl = place('cloud', x2, y2 + h, z2, rot, sc, { big: true, pair: st }); st.pair = cl; };
  cloud(2.1, 42.43, 0.6, -0.75, 0.55); cloud(1.75, 42.47, 0.55, -0.6, 0.5); cloud(1.97, 42.6, 0.75, -0.9, 0.46);
  if (innerHeight > innerWidth) place('sun', 5.2, 0, -3.6, -0.75, 0.82, { big: true }); else place('sun', 2.6, 0, 3.7, -0.75, 0.82, { big: true });
}

// trees: firs on forested slabs, lollipop trees by the water and in the low meadows
{
  const sp = 0.075;
  for (let gz = -4.4; gz < 4.4; gz += sp) for (let gx = -5.2; gx < 5.2; gx += sp) {
    const x = gx + (R() - 0.5) * sp * 0.9, z = gz + (R() - 0.5) * sp * 0.9;
    const l = flatLevel(x, z, 0.022); if (l < 0) continue;
    const [fo, ro, wa] = coverAt(x, z);
    if (wa > 0.2) continue;
    if (!isFree(x, z, 0.03)) continue;
    if (fo > 0.28 && l <= 9 && R() < 0.45 + fo * 0.8) {
      place(R() < 0.5 ? 'fir' : 'fir2', x, topY(l), z, R() * 6.28, 0.11 + R() * 0.05 + (l > 6 ? -0.015 : 0));
      occupied.push([x, z, 0.03]);
    } else if (l <= 2 && fo < 0.3 && R() < 0.035) {
      place(R() < 0.5 ? 'lolly' : 'lolly2', x, topY(l), z, R() * 6.28, 0.12 + R() * 0.04);
      occupied.push([x, z, 0.035]);
    }
  }
  // poplars/alders along the Segre
  for (const rv of rivers.slice(0, 4)) for (let k = 0; k < rv.length; k += 2) {
    const [x0, z0] = rv[k]; const side = R() < 0.5 ? -1 : 1;
    const nx = rv[Math.min(rv.length - 1, k + 1)][1] - rv[Math.max(0, k - 1)][1], nz = -(rv[Math.min(rv.length - 1, k + 1)][0] - rv[Math.max(0, k - 1)][0]);
    const l2 = Math.hypot(nx, nz) || 1; const x = x0 + (nx / l2) * side * 0.08, z = z0 + (nz / l2) * side * 0.08;
    const l = flatLevel(x, z, 0.03); if (l < 0 || l > 5 || coverAt(x, z)[2] > 0.25 || !isFree(x, z, 0.04)) continue;
    if (R() < 0.6) { place(R() < 0.6 ? 'lolly' : 'lolly2', x, topY(l), z, R() * 6.28, 0.11 + R() * 0.04); occupied.push([x, z, 0.04]); }
  }
}
// flocks of sheep on the high pastures, cows and haystacks on the plain
function scatterGroup(kindsList, n, want, tries = 4000, spread = 0.12, scale = 0.075) {
  let groups = 0;
  for (let t = 0; t < tries && groups < n; t++) {
    const x = (R() - 0.5) * 10, z = (R() - 0.5) * 8.4;
    const l = flatLevel(x, z, 0.08); if (l < 0 || !want(l, coverAt(x, z))) continue;
    if (!isFree(x, z, 0.12)) continue;
    groups++;
    const m = 3 + Math.floor(R() * 4);
    for (let i = 0; i < m; i++) {
      const xx = x + (R() - 0.5) * spread * 2, zz = z + (R() - 0.5) * spread * 2;
      if (flatLevel(xx, zz, 0.055) !== l || !isFree(xx, zz, 0.035)) continue;
      place(kindsList[Math.floor(R() * kindsList.length)], xx, topY(l), zz, R() * 6.28, scale * (0.9 + R() * 0.2));
      occupied.push([xx, zz, 0.035]);
    }
  }
}
scatterGroup(['sheep'], 14, (l, c) => l >= 3 && l <= 8 && c[0] < 0.3 && c[2] < 0.1, 6000, 0.12, 0.08);
scatterGroup(['cow', 'cow2'], 10, (l, c) => l <= 2 && c[0] < 0.25 && c[2] < 0.1, 6000, 0.1, 0.085);
scatterGroup(['hay'], 9, (l, c) => l <= 1 && c[0] < 0.2 && c[2] < 0.1, 6000, 0.14, 0.08);


// ------------------------------------------------------------------ the little railway (on risers where the board steps)
function trackGeo() {
  const g = new TY.Geo();
  const w = 0.075, th = 0.022, e = 0.006, gr = 0.012, gd = 0.006, gx = 0.022;
  const prof = [[-w / 2, -th], [-w / 2, -e], [-w / 2 + e, 0], [-gx - gr / 2, 0], [-gx - gr / 2, -gd], [-gx + gr / 2, -gd], [-gx + gr / 2, 0], [gx - gr / 2, 0], [gx - gr / 2, -gd], [gx + gr / 2, -gd], [gx + gr / 2, 0], [w / 2 - e, 0], [w / 2, -e], [w / 2, -th]];
  const nrm2 = prof.map((p, k) => { const a = prof[Math.max(0, k - 1)], b = prof[Math.min(prof.length - 1, k + 1)]; const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; });
  const { P, hy, N } = track;
  g.g = [];
  for (let i = 0; i <= N; i++) {
    const p = P[i % N], a = P[(i + N - 1) % N], b = P[(i + 1) % N];
    let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    const sx = -tz, sz = tx; const y = hy[i % N];
    prof.forEach(([u, v], k) => { const inG = k >= 3 && k <= 10 && v < 0; g.g.push(u * 3, i * 0.02, v * 3); g.v(p[0] + sx * u, y + v, p[1] + sz * u, sx * nrm2[k][0], nrm2[k][1], sz * nrm2[k][0], inG ? [0.55, 0.4, 0.28, 0.35] : TY.BARE); });
  }
  const K = prof.length;
  for (let i = 0; i < N; i++) for (let k = 0; k < K - 1; k++) { const a = i * K + k, b = a + K; g.i.push(a, b, b + 1, a, b + 1, a + 1); }
  // risers: little turned posts wherever the track floats above the board
  for (let i = 0; i < N; i += 9) {
    const gap = hy[i] - track.ground[i]; if (gap < 0.03) continue;
    const p = P[i];
    const post = TY.lathe(TY.pegProf(0.016, gap - 0.02, 0.006, TY.BARE), 10);
    const pb = g.count;
    g.add(post, TY.M(p[0], track.ground[i], p[1]));
    for (let k = pb; k < g.count; k++) g.g.push(g.p[k * 3] * 3, g.p[k * 3 + 1] * 3, g.p[k * 3 + 2] * 3);
  }
  return g;
}
{
  const tg = trackGeo();
  kind('track', tg, 6);
  place('track', 0, 0, 0, 0, 1, { static: true });
}
const train = { s: 0, cars: [] };
{
  const [px, pz] = toWorld(1.93, 42.43); let bi = 0, bd = 1e9; track.P.forEach(([x, z], i) => { const d = (x - px) ** 2 + (z - pz) ** 2; if (d < bd) { bd = d; bi = i; } });
  train.s0 = bi * 0.02; train.s = train.s0;
  const sc = 0.1;
  train.cars.push(place('loco', 0, 0, 0, 0, sc, { train: true }));
  for (const k of ['carA', 'carB', 'carC']) train.cars.push(place(k, 0, 0, 0, 0, sc, { train: true }));
}
function trackAt(s) {
  const { P, hy, N } = track; const f = ((s / 0.02) % N + N) % N, i = Math.floor(f), t = f - i;
  const a = P[i], b = P[(i + 1) % N];
  const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, y = hy[i] + (hy[(i + 1) % N] - hy[i]) * t;
  const p0 = P[(i + N - 2) % N], p1 = P[(i + 3) % N];
  return [x, y, z, Math.atan2(-(p1[1] - p0[1]), p1[0] - p0[0])];
}
function placeTrain() {
  train.cars.forEach((c, k) => { const [x, y, z, r] = trackAt(train.s - k * 0.105); c.x = x; c.y = y; c.z = z; c.rot = r; writeInst(c); });
}

// instance buffers
function writeInst(it) {
  const K = kinds[it.k]; const o = it.idx * 8, d = K.data;
  d[o] = it.x; d[o + 1] = it.y; d[o + 2] = it.z; d[o + 3] = it.rot; d[o + 4] = it.scale; d[o + 5] = it.hop; d[o + 6] = it.seed; d[o + 7] = it.tilt;
  K.dirty = true;
}
for (const K of Object.values(kinds)) { K.data = new Float32Array(K.items.length * 8); for (const it of K.items) writeInst(it); }
placeTrain();
function flushInst() {
  for (const K of Object.values(kinds)) if (K.dirty) { gl.bindBuffer(gl.ARRAY_BUFFER, K.inst); gl.bufferData(gl.ARRAY_BUFFER, K.data, gl.DYNAMIC_DRAW); K.dirty = false; }
}
flushInst();

// ------------------------------------------------------------------ lights + shadow map
const sunDir = (() => { const v = [-0.74, 0.56, -0.26]; const l = Math.hypot(...v); return v.map((a) => a / l); })();
const SHADOW = 2048;
const shadowTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, shadowTex);
gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
const shadowFb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFb);
gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0);
gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
const shadowVP = (() => {
  const c = [0, 0.4, 0], e = [c[0] + sunDir[0] * 20, c[1] + sunDir[1] * 20, c[2] + sunDir[2] * 20];
  return m4.mul(m4.ortho(-7.2, 7.2, -6.4, 6.4, 8, 32), m4.look(e, c, [0, 1, 0]));
})();
let shadowDirty = true;

// ------------------------------------------------------------------ scene targets (MSAA → resolve → DOF)
let W = 0, Hh = 0, dpr = 1, msFb, msRb, msDepth, resFb, resTex;
const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
  if (w === W && h === Hh) return; W = w; Hh = h;
  canvas.width = W; canvas.height = Hh;
  if (msFb) { gl.deleteFramebuffer(msFb); gl.deleteRenderbuffer(msRb); gl.deleteRenderbuffer(msDepth); gl.deleteFramebuffer(resFb); gl.deleteTexture(resTex); }
  msFb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, msFb);
  msRb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, msRb); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, W, Hh);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, msRb);
  msDepth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, msDepth); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, W, Hh);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, msDepth);
  resFb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, resFb);
  resTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, resTex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, W, Hh);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, resTex, 0);
  requestRender();
}

// ------------------------------------------------------------------ camera
const [pcx, pcz] = toWorld(1.93, 42.425);
const portrait = innerHeight > innerWidth;
const cam = { tx: pcx * 0.5 - 0.2, ty: 0.15, tz: pcz * 0.5, dist: portrait ? 15.5 : 13.2, az: -0.75, el: portrait ? 0.76 : 0.86 };
const LIM = { dMin: 1.1, dMax: 17, elMin: 0.42, elMax: 1.35, azMin: -1.3, azMax: 1.5 };
let view, proj, viewProj, eye;
function updateCam() {
  cam.dist = Math.min(LIM.dMax, Math.max(LIM.dMin, cam.dist));
  cam.el = Math.min(LIM.elMax, Math.max(LIM.elMin, cam.el));
  cam.az = Math.min(LIM.azMax, Math.max(LIM.azMin, cam.az));
  cam.tx = Math.min(5, Math.max(-5, cam.tx)); cam.tz = Math.min(4.3, Math.max(-4.3, cam.tz));
  // keep the target resting on the board surface
  const l = levelAt(cam.tx, cam.tz); const ty = l >= 0 ? topY(l) : 0; cam.ty += (ty * 0.8 - cam.ty) * 0.25;
  const ce = Math.cos(cam.el);
  eye = [cam.tx + Math.sin(cam.az) * ce * cam.dist, cam.ty + Math.sin(cam.el) * cam.dist, cam.tz + Math.cos(cam.az) * ce * cam.dist];
  const asp = W / Hh, fov = (asp < 1 ? 38 : 30) * Math.PI / 180;
  view = m4.look(eye, [cam.tx, cam.ty, cam.tz], [0, 1, 0]);
  proj = m4.persp(fov, asp, Math.max(0.05, cam.dist * 0.05), cam.dist * 6 + 30);
  viewProj = m4.mul(proj, view);
}
function project(x, y, z) {
  const m = viewProj; const cx = m[0] * x + m[4] * y + m[8] * z + m[12], cy = m[1] * x + m[5] * y + m[9] * z + m[13], cw = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (cw <= 0) return null; return [(cx / cw * 0.5 + 0.5) * innerWidth, (0.5 - cy / cw * 0.5) * innerHeight, cw];
}

// ------------------------------------------------------------------ render
let dirty = true, raf = 0;
function requestRender() { dirty = true; if (!raf) raf = requestAnimationFrame(frame); }

function setCommon(P) {
  const u = P.u;
  gl.uniform3fv(u.uSunDir, sunDir);
  gl.uniform3f(u.uSunCol, 1.22, 1.1, 0.9);
  gl.uniform3f(u.uSkyCol, 0.42, 0.50, 0.68);
  gl.uniform3f(u.uBounceCol, 0.52, 0.44, 0.36);
  gl.uniform3fv(u.uCamPos, eye);
  gl.uniformMatrix4fv(u.uShadowMat, false, shadowVP);
  gl.uniform1f(u.uShadowTexel, 1 / SHADOW);
  gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, shadowTex); gl.uniform1i(u.uShadow, 0);
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_3D, texNoise); gl.uniform1i(u.uNoise, 3);
  const focus = cam.dist; gl.uniform1f(u.uFocus, focus); gl.uniform1f(u.uDofK, 0.5);
}
function drawToys(depthOnly) {
  for (const K of Object.values(kinds)) {
    if (!K.items.length) continue;
    if (!depthOnly) { gl.uniform1f(progToy.u.uGrain, K.grain); gl.uniform1f(progToy.u.uUseGrain, K.useG); }
    gl.bindVertexArray(K.vao);
    gl.drawElementsInstanced(gl.TRIANGLES, K.n, gl.UNSIGNED_INT, 0, K.items.length);
  }
}
function render() {
  updateCam();
  flushInst();
  gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
  if (shadowDirty) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFb); gl.viewport(0, 0, SHADOW, SHADOW);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2);
    gl.useProgram(progDepth.p); gl.uniformMatrix4fv(progDepth.u.uViewProj, false, shadowVP);
    gl.bindVertexArray(boardVao); gl.drawElements(gl.TRIANGLES, boardCount, gl.UNSIGNED_INT, 0);
    gl.useProgram(progDepthToy.p); gl.uniformMatrix4fv(progDepthToy.u.uViewProj, false, shadowVP);
    drawToys(true);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    shadowDirty = false;
  }
  // while a finger is on the glass, draw the scene a little smaller (the DOF pass upsamples it)
  const rs = interacting && dpr > 1.3 ? 0.7 : 1, w = Math.round(W * rs), h = Math.round(Hh * rs);
  gl.bindFramebuffer(gl.FRAMEBUFFER, msFb); gl.viewport(0, 0, w, h);
  gl.clearColor(0.9, 0.86, 0.78, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  // board
  gl.useProgram(progBoard.p); setCommon(progBoard);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texAo); gl.uniform1i(progBoard.u.uAo, 1);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, texCov); gl.uniform1i(progBoard.u.uCover, 2);
  gl.uniform4fv(progBoard.u.uMap, mapU); gl.uniform1f(progBoard.u.uThick, T);
  gl.bindVertexArray(boardVao); gl.drawElements(gl.TRIANGLES, boardCount, gl.UNSIGNED_INT, 0);
  // toys
  gl.useProgram(progToy.p); setCommon(progToy);
  drawToys(false);
  // floor
  gl.useProgram(progFloor.p); setCommon(progFloor);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texAo); gl.uniform1i(progFloor.u.uAo, 1);
  gl.uniform4fv(progFloor.u.uMap, mapU);
  gl.bindVertexArray(floorVao); gl.drawArrays(gl.TRIANGLES, 0, 6);
  // resolve + DOF
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msFb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, resFb);
  gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, Hh);
  gl.disable(gl.DEPTH_TEST);
  gl.useProgram(progPost.p);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, resTex); gl.uniform1i(progPost.u.uTex, 0);
  gl.uniform2f(progPost.u.uTexel, 1 / W, 1 / Hh);
  gl.uniform2f(progPost.u.uScale, w / W, h / Hh);
  const close = 1 - Math.min(1, Math.max(0, (cam.dist - 1) / 12));
  gl.uniform1f(progPost.u.uMaxR, (5.5 + 8 * close * close) * dpr * rs);
  gl.uniform1i(progPost.u.uTaps, interacting ? 16 : 32);
  gl.bindVertexArray(null);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  updateLabels();
}

// ------------------------------------------------------------------ animation: hops, train
const hops = new Map();
let trainRun = null;
function frame(t) {
  raf = 0;
  const now = t / 1000;
  let anim = false;
  for (const [it, h] of hops) {
    const u = (now - h.t0) / h.dur;
    if (u >= 1) { it.hop = 0; it.tilt = 0; hops.delete(it); writeInst(it); continue; }
    // a hop, a squash on landing and a little second bounce
    let y;
    if (u < 0.62) { const v = u / 0.62; y = h.amp * 4 * v * (1 - v); }
    else if (u < 0.7) y = -0.025 * Math.sin(((u - 0.62) / 0.08) * Math.PI);
    else { const v = (u - 0.7) / 0.3; y = h.amp * 0.22 * 4 * v * (1 - v); }
    it.hop = y; it.tilt = Math.sin(u * Math.PI * 3) * 0.06 * (1 - u); writeInst(it); anim = true;
  }
  if (trainRun) {
    const u = Math.min(1, (now - trainRun.t0) / trainRun.dur);
    const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    train.s = train.s0 + track.len * e;
    train.cars.forEach((c, k) => { c.hop = Math.abs(Math.sin(now * 18 + k)) * 0.004 * (u < 1 ? 1 : 0); });
    placeTrain();
    if (u >= 1) { trainRun = null; train.cars.forEach((c) => { c.hop = 0; writeInst(c); }); }
    anim = true;
  }
  if (anim) shadowDirty = true;
  if (dirty || anim) { dirty = false; render(); }
  if (anim) raf = requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ sound: a wooden «toc»
let actx = null;
function toc(pitch = 1, vol = 0.5) {
  try {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const t = actx.currentTime, out = actx.createGain(); out.gain.value = vol; out.connect(actx.destination);
    // a few inharmonic modes of a small block, and a tick of noise for the strike
    for (const [f, a, d] of [[1, 1, 0.09], [2.76, 0.5, 0.05], [5.4, 0.25, 0.03]]) {
      const o = actx.createOscillator(), g = actx.createGain();
      o.frequency.value = 620 * pitch * f; o.type = 'sine';
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a * 0.5, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + d + 0.02);
    }
    const n = actx.createBufferSource(), b = actx.createBuffer(1, 800, actx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / 90);
    n.buffer = b; const bp = actx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400 * pitch; bp.Q.value = 1.4;
    const ng = actx.createGain(); ng.gain.value = 0.6; n.connect(bp); bp.connect(ng); ng.connect(out); n.start(t);
  } catch (e) { /* audio is a bonus */ }
}
function tocTrain() { for (let i = 0; i < 6; i++) setTimeout(() => toc(i % 2 ? 0.8 : 0.95, 0.25), i * 140); }

// ------------------------------------------------------------------ labels (wooden signs) + the tag
const labelLayer = $('#labels');
for (const v of villages) {
  const el = document.createElement('div'); el.className = `sign p${v.prio}`;
  el.innerHTML = `<i></i><b></b>`; el.querySelector('b').textContent = v.name;
  el.addEventListener('click', (e) => { e.stopPropagation(); openTag(v); hopVillage(v); });
  labelLayer.appendChild(el); v.el = el; v.w = 0;
}
const shown = [];
function setHidden(v, h) { if (v.hidden !== h) { v.hidden = h; v.el.classList.toggle('hide', h); } }
function updateLabels() {
  shown.length = 0;
  const zoom = cam.dist;
  const maxPrio = zoom > 2.8 ? 2 : 1;
  const cand = [];
  for (const v of villages) {
    const p = project(v.x, v.y + 0.12, v.z);
    if (!p || p[0] < -40 || p[0] > innerWidth + 40 || p[1] < 40 || p[1] > innerHeight + 10 || v.prio < maxPrio) { setHidden(v, true); continue; }
    v.sx = p[0]; v.sy = p[1]; cand.push(v);
  }
  cand.sort((a, b) => b.prio - a.prio || a.sy - b.sy);
  for (const v of cand) {
    if (!v.w) { setHidden(v, false); const r = v.el.querySelector('b').getBoundingClientRect(); v.w = r.width; v.h = r.height; }
    // the sign stands behind its village; if that spot is taken (and the place matters), it hangs in front
    let ok = null;
    for (const pos of v.prio >= 3 ? ['', 'low', 'right', 'left'] : v.prio >= 2 ? ['', 'low'] : ['']) {
      const { sx, sy, w, h } = v;
      const box = pos === 'low' ? [sx - w / 2 - 3, sy + 2, sx + w / 2 + 3, sy + h + 14] : pos === 'right' ? [sx + 4, sy - h - 2, sx + w + 16, sy + 2]
        : pos === 'left' ? [sx - w - 16, sy - h - 2, sx - 4, sy + 2] : [sx - w / 2 - 3, sy - h - 18, sx + w / 2 + 3, sy];
      if (!shown.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) { shown.push(box); ok = pos; break; }
    }
    if (ok === null) { setHidden(v, true); continue; }
    setHidden(v, false);
    if (v.pos !== ok) { if (v.pos) v.el.classList.remove(v.pos); if (ok) v.el.classList.add(ok); v.pos = ok; }
    const tr = `translate(${v.sx.toFixed(1)}px, ${v.sy.toFixed(1)}px)`;
    if (tr !== v.tr) { v.tr = tr; v.el.style.transform = tr; }
  }
  if (tagFor) placeTag();
}
const tag = $('#tag'); let tagFor = null;
function openTag(v) {
  tagFor = v;
  tag.querySelector('h2').textContent = v.name;
  const alt = v.alt || v.elev;
  tag.querySelector('.alt').textContent = `${alt ? `${alt} m d'altitud` : ''}`;
  const first = (v.desc.match(/^.*?[.!?](\s|$)/) || [v.desc])[0].trim();
  tag.querySelector('p').textContent = first;
  tag.classList.add('on');
  placeTag();
}
function placeTag() {
  const p = project(tagFor.x, tagFor.y + 0.1, tagFor.z); if (!p) return;
  const w = tag.offsetWidth, h = tag.offsetHeight;
  let x = p[0] - w / 2, y = p[1] - h - 34;
  if (y < 60) y = p[1] + 26;
  x = Math.max(10, Math.min(innerWidth - w - 10, x)); y = Math.max(56, Math.min(innerHeight - h - 50, y));
  tag.style.transform = `translate(${x}px, ${y}px)`;
}
function closeTag() { tagFor = null; tag.classList.remove('on'); setTimeout(() => { if (!tagFor) tag.style.transform = 'translate(-9999px,0)'; }, 260); }
tag.querySelector('button').addEventListener('click', closeTag);

// ------------------------------------------------------------------ picking + hops
function hop(it, amp, paired) {
  if (hops.has(it) || it.static) return;
  if (it.pair && !paired) hop(it.pair, amp, true);
  hops.set(it, { t0: performance.now() / 1000, dur: reduceMotion ? 0.3 : 0.62, amp: reduceMotion ? 0.015 : amp });
  requestRender();
}
function hopVillage(v) { v.toys.forEach((it, k) => setTimeout(() => hop(it, 0.07), k * 70)); toc(1.05, 0.45); }
function pick(sx, sy) {
  let best = null, bd = 1e9;
  for (const it of items) {
    if (it.static) continue;
    const h = it.big ? (it.k === 'balloon' ? 3.0 : it.k === 'rainbow' ? 0.8 : it.k === 'sun' ? 1.9 : it.k === 'cloud' ? 0.35 : 0.5) : 0.45;
    const p = project(it.x, it.y + h * it.scale, it.z); if (!p) continue;
    const rad = Math.max(16, (it.scale * (it.big ? 1.2 : 0.7)) / p[2] * innerHeight * 1.6);
    const d = Math.hypot(p[0] - sx, p[1] - sy);
    if (d < rad && d / rad + p[2] * 0.002 < bd) { bd = d / rad + p[2] * 0.002; best = it; }
  }
  return best;
}
function onTap(sx, sy) {
  const it = pick(sx, sy);
  if (!it) { closeTag(); return; }
  if (it.village) { openTag(it.village); hopVillage(it.village); return; }
  if (it.train) {
    if (!trainRun) { trainRun = { t0: performance.now() / 1000, dur: reduceMotion ? 6 : 16 }; tocTrain(); requestRender(); }
    return;
  }
  const big = it.big;
  hop(it, big ? 0.12 : 0.07);
  const pitch = { sheep: 1.25, cow: 0.85, cow2: 0.85, fir: 1.1, fir2: 1.1, hay: 1.2, rainbow: 0.7, sun: 0.75, balloon: 0.8, cloud: 0.9, lolly: 1.15, lolly2: 1.15 }[it.k] || 1;
  toc(pitch * (0.95 + Math.random() * 0.1), 0.5);
}

// ------------------------------------------------------------------ input: orbit, pinch-zoom, two-finger pan
const pts = new Map(); let gest = null, interacting = false, tapStart = null;
function pStart(id, x, y) {
  pts.set(id, [x, y]);
  if (pts.size === 1) tapStart = { x, y, t: performance.now(), moved: false }; else tapStart = null;
  gest = null; interacting = true; hideHint();
}
function pMove(id, x, y, pan) {
  if (!pts.has(id)) return;
  const prev = pts.get(id); const cur = [x, y];
  if (pts.size === 1) {
    const dx = cur[0] - prev[0], dy = cur[1] - prev[1];
    if (tapStart && Math.hypot(cur[0] - tapStart.x, cur[1] - tapStart.y) > 8) tapStart.moved = true;
    if (!tapStart || tapStart.moved) {
      if (pan) panBy(dx, dy); else { cam.az -= dx * 0.006; cam.el += dy * 0.004; }
      requestRender();
    }
    pts.set(id, cur);
  } else if (pts.size === 2) {
    pts.set(id, cur);
    const [a, b] = [...pts.values()];
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, d = Math.hypot(a[0] - b[0], a[1] - b[1]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    if (gest) {
      cam.dist *= gest.d / Math.max(d, 1);
      panBy(mx - gest.mx, my - gest.my);
      let da = ang - gest.ang; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
      cam.az -= da;
      requestRender();
    }
    gest = { mx, my, d, ang };
  }
}
function pEnd(id, x, y, up) {
  if (!pts.has(id)) return;
  pts.delete(id);
  if (up && tapStart && !tapStart.moved && performance.now() - tapStart.t < 450) onTap(x, y);
  tapStart = null; gest = null;
  if (!pts.size) { interacting = false; requestRender(); }
}
function panBy(dx, dy) {
  const k = cam.dist * 0.0016 * (innerHeight > innerWidth ? 1.15 : 0.75);
  const s = Math.sin(cam.az), c = Math.cos(cam.az);
  cam.tx -= (c * dx - s * dy / Math.max(0.5, Math.sin(cam.el))) * k;
  cam.tz -= (-s * dx - c * dy / Math.max(0.5, Math.sin(cam.el))) * k;
}
// touch: all fingers at once (reliable multi-touch everywhere); mouse/pen: pointer events
const opt = { passive: false };
canvas.addEventListener('touchstart', (e) => { e.preventDefault(); for (const t of e.changedTouches) pStart(t.identifier, t.clientX, t.clientY); }, opt);
canvas.addEventListener('touchmove', (e) => { e.preventDefault(); for (const t of e.touches) if (!pts.has(t.identifier)) pStart(t.identifier, t.clientX, t.clientY); for (const t of e.changedTouches) pMove(t.identifier, t.clientX, t.clientY, false); }, opt);
canvas.addEventListener('touchend', (e) => { e.preventDefault(); for (const t of e.changedTouches) pEnd(t.identifier, t.clientX, t.clientY, true); }, opt);
canvas.addEventListener('touchcancel', (e) => { for (const t of e.changedTouches) pEnd(t.identifier, t.clientX, t.clientY, false); }, opt);
canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') return; canvas.setPointerCapture(e.pointerId); pStart('m', e.clientX, e.clientY); });
canvas.addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; pMove('m', e.clientX, e.clientY, !!(e.buttons & 2) || e.shiftKey); });
canvas.addEventListener('pointerup', (e) => { if (e.pointerType === 'touch') return; pEnd('m', e.clientX, e.clientY, true); });
canvas.addEventListener('pointercancel', (e) => { if (e.pointerType === 'touch') return; pEnd('m', e.clientX, e.clientY, false); });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => { e.preventDefault(); cam.dist *= Math.exp(e.deltaY * 0.0012); requestRender(); }, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());
let hintT = 0; function hideHint() { if (!hintT) hintT = setTimeout(() => { $('#hint').style.opacity = 0; }, 2500); }
addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => { if (!document.hidden) requestRender(); });

// debug/screenshot hooks
window.__fusta = { tBuild, cam, requestRender, villages, items, onTap, project, train, kinds, board,
  bench(n = 20, sh = true) { const px = new Uint8Array(4); render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const t0 = performance.now(); for (let i = 0; i < n; i++) { shadowDirty = sh; render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } return (performance.now() - t0) / n; } };

resize();
updateCam();
render();
$('#loading').style.opacity = 0;
requestAnimationFrame(() => requestAnimationFrame(() => { window.__fusta.tReady = performance.now(); document.documentElement.dataset.ready = 'true'; }));
