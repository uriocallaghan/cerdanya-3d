// «Maqueta del museu» — a 1927 hand-painted plaster relief of the Cerdanya, under glass, in golden window light.
import { Engine, Scene, FreeCamera, Vector3, Matrix, Color4, Mesh, VertexData, ShaderMaterial, Effect, Texture, RawTexture, DynamicTexture, Constants } from './vendor/babylon-8.56.2.js';
import { makeShaders } from './shaders.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#c');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DPR = Math.min(window.devicePixelRatio || 1, 1.75);

// ---- room & furniture layout (metres; x east, y up, z north) -------------------------------------
const K = { WX: -3.8, RXE: 5.4, RZS: -7.4, RZN: 6.2, RH: 5.6, WZ0: -1.85, WSP: 3.1, NW: 3, WHW: 1.0, WY0: 1.0, WY1: 4.1 };
const CAB = { hx: 1.13, hz: 0.93, top: 0.84 };
const YS = CAB.top + 0.03; // slab top
K.BEAMN = matchMedia('(pointer: coarse)').matches ? 6 : 9;
const SH = makeShaders(K);
for (const [k, v] of Object.entries(SH)) Effect.ShadersStore[(k.startsWith('V_') ? 'm' + k.slice(2).toLowerCase() + 'VertexShader' : 'm' + k.slice(2).toLowerCase() + 'FragmentShader')] = v;

const engine = new Engine(canvas, true, { stencil: false, antialias: true, powerPreference: 'high-performance', premultipliedAlpha: false, preserveDrawingBuffer: false, doNotHandleContextLost: true }, false);
engine.setHardwareScalingLevel(1 / DPR);
const scene = new Scene(engine);
scene.clearColor = new Color4(0.06, 0.045, 0.035, 1);
scene.skipPointerMovePicking = true; scene.detachControl();
scene.blockMaterialDirtyMechanism = false;
const cam = new FreeCamera('cam', new Vector3(0, 3, -4), scene);
cam.minZ = 0.004; cam.maxZ = 40; cam.inputs.clear();

// ---- data ------------------------------------------------------------------------------------------
async function bitmap(url) { const r = await fetch(url); if (!r.ok) throw new Error(url); return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }
function pixels(bm, w = bm.width, h = bm.height) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0); return g.getImageData(0, 0, w, h).data; }

const model = await (await fetch('data/model.json')).json();
const C = model.crop, CW = C.w, CH = C.h;
const S = model.mpp / model.scale; // model metres per crop px
const MW = CW * S, MD = CH * S; // model rect size
const hY = (h) => YS + (Math.max(h, model.h0) - model.h0) * model.exag / model.scale;
const SUN = new Vector3(...model.sun);
// DEM (shared tiles)
const demC = document.createElement('canvas'); demC.width = 1280; demC.height = 1024;
{
  const g = demC.getContext('2d', { willReadFrequently: true }); const jobs = [];
  for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 5; tx++) jobs.push(bitmap(`/tiles/v2/dem/11/${C.tx0 + tx}/${C.ty0 + ty}.webp`).then((b) => g.drawImage(b, tx * 256, ty * 256)).catch(() => {}));
  await Promise.all(jobs);
}
const demPx = demC.getContext('2d').getImageData(C.x0, C.y0, CW, CH).data;
const HZ = new Float32Array(CW * CH);
for (let i = 0; i < CW * CH; i++) { const m = demPx[i * 4] * 256 + demPx[i * 4 + 1] + demPx[i * 4 + 2] / 256 - 32768; HZ[i] = m < 1 ? 0 : m; }
const maskBm = await bitmap('data/mask.webp');
const maskPx = pixels(maskBm); const MW2 = maskBm.width, MH2 = maskBm.height;
const sdfAt = (px, py) => { const x = Math.max(0, Math.min(MW2 - 1, Math.round((px + 0.5) * 2 - 0.5))), y = Math.max(0, Math.min(MH2 - 1, Math.round((py + 0.5) * 2 - 0.5))); return (maskPx[(y * MW2 + x) * 4 + 2] - 128) / 10; };

// crop px <-> world
const wx = (px) => ((px + 0.5) / CW - 0.5) * MW;
const wz = (py) => -((py + 0.5) / CH - 0.5) * MD;
const pxOf = (x) => (x / MW + 0.5) * CW - 0.5;
const pyOf = (z) => (-z / MD + 0.5) * CH - 0.5;

// ---- terrain mesh -------------------------------------------------------------------------------------
const STEP = 2, GW = Math.floor((CW - 1) / STEP) + 1, GH = Math.floor((CH - 1) / STEP) + 1;
const GY = new Float32Array(GW * GH);
for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) GY[j * GW + i] = hY(HZ[j * STEP * CW + i * STEP]);
function gridY(px, py) { // bilinear on the mesh grid (crop px)
  const gx = Math.max(0, Math.min(GW - 1.001, px / STEP)), gy = Math.max(0, Math.min(GH - 1.001, py / STEP));
  const i = gx | 0, j = gy | 0, fx = gx - i, fy = gy - j, k = j * GW + i;
  return (GY[k] * (1 - fx) + GY[k + 1] * fx) * (1 - fy) + (GY[k + GW] * (1 - fx) + GY[k + GW + 1] * fx) * fy;
}
function insideModel(px, py) { return px >= 0 && py >= 0 && px < CW - 1 && py < CH - 1 && sdfAt(px, py) > 0; }
{
  const pos = new Float32Array(GW * GH * 3), uv = new Float32Array(GW * GH * 2), nrm = new Float32Array(GW * GH * 3);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const k = j * GW + i, px = i * STEP, py = j * STEP;
    pos[k * 3] = wx(px); pos[k * 3 + 1] = GY[k]; pos[k * 3 + 2] = wz(py); nrm[k * 3 + 1] = 1;
    uv[k * 2] = (px + 0.5) / CW; uv[k * 2 + 1] = (py + 0.5) / CH;
  }
  const keep = new Uint8Array(GW * GH); for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) keep[j * GW + i] = sdfAt(i * STEP, j * STEP) > -5 ? 1 : 0;
  const idx = [];
  for (let j = 0; j < GH - 1; j++) for (let i = 0; i < GW - 1; i++) {
    const a = j * GW + i, b = a + 1, c = a + GW, d = c + 1;
    if (!(keep[a] || keep[b] || keep[c] || keep[d])) continue;
    idx.push(a, c, b, b, c, d);
  }
  const vd = new VertexData(); vd.positions = pos; vd.normals = nrm; vd.uvs = uv; vd.indices = new Uint32Array(idx);
  var terrain = new Mesh('terrain', scene); vd.applyToMesh(terrain);
}
// normals texture from the full-resolution DEM (exaggerated, model units)
let normTex;
{
  const d = new Uint8Array(CW * CH * 4); const Y = (x, y) => hY(HZ[Math.max(0, Math.min(CH - 1, y)) * CW + Math.max(0, Math.min(CW - 1, x))]);
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
    const hx = (Y(x + 1, y) - Y(x - 1, y)) / (2 * S), hy = (Y(x, y + 1) - Y(x, y - 1)) / (2 * S);
    let nx = -hx, ny = 1, nz = hy; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const k = (y * CW + x) * 4; d[k] = (nx * 0.5 + 0.5) * 255; d[k + 1] = (ny * 0.5 + 0.5) * 255; d[k + 2] = (nz * 0.5 + 0.5) * 255; d[k + 3] = 255;
  }
  normTex = RawTexture.CreateRGBATexture(d, CW, CH, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  normTex.wrapU = normTex.wrapV = Texture.CLAMP_ADDRESSMODE;
}

// ---- geometry helpers ------------------------------------------------------------------------------------
function quadsToMesh(name, P, N, U, Kd, I) {
  const vd = new VertexData(); vd.positions = P; vd.normals = N; vd.uvs = U; vd.indices = I; if (Kd) vd.colors = Kd;
  const m = new Mesh(name, scene); vd.applyToMesh(m); return m;
}
// boxes as separate faces; uv in metres on each face; color = (faceW, faceH, kind, 0)
function boxFaces(acc, min, max, kind, skip = '') {
  const [x0, y0, z0] = min, [x1, y1, z1] = max;
  const faces = [
    ['px', [1, 0, 0], [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], z1 - z0, y1 - y0],
    ['nx', [-1, 0, 0], [[x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1]], z1 - z0, y1 - y0],
    ['py', [0, 1, 0], [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], x1 - x0, z1 - z0],
    ['ny', [0, -1, 0], [[x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]], x1 - x0, z1 - z0],
    ['pz', [0, 0, 1], [[x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1]], x1 - x0, y1 - y0],
    ['nz', [0, 0, -1], [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], x1 - x0, y1 - y0],
  ];
  for (const [id, n, q, fw, fh] of faces) {
    if (skip.includes(id)) continue;
    const b = acc.P.length / 3;
    q.forEach((p) => acc.P.push(...p)); for (let i = 0; i < 4; i++) acc.N.push(...n);
    acc.U.push(0, 0, fw, 0, fw, fh, 0, fh); for (let i = 0; i < 4; i++) acc.K.push(fw, fh, kind, 0);
    // Babylon is left-handed: wind clockwise seen from the outside
    acc.I.push(b, b + 2, b + 1, b, b + 3, b + 2);
  }
}
const newAcc = () => ({ P: [], N: [], U: [], K: [], I: [] });
const accMesh = (name, a) => quadsToMesh(name, new Float32Array(a.P), new Float32Array(a.N), new Float32Array(a.U), new Float32Array(a.K), new Uint32Array(a.I));

// ---- materials --------------------------------------------------------------------------------------------
const tex = (url, mip = true) => { const t = new Texture(url, scene, !mip, false, mip ? Texture.TRILINEAR_SAMPLINGMODE : Texture.BILINEAR_SAMPLINGMODE); t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE; t.anisotropicFilteringLevel = 8; return t; };
const tPaint = tex('data/paint.webp'), tMask = tex('data/mask.webp'), tLines = tex('data/lines.webp'), tFlags = tex('data/flags.webp');
const COMMON_U = ['uSun', 'uCam', 'uTime', 'uCase', 'uRes', 'uBeam', 'uExpo', 'uCaseMin', 'uCaseMax', 'uCabMin', 'uCabMax'];
const mats = [];
function mat(name, vs, fs, extraU = [], samplers = [], attributes = ['position', 'normal', 'uv'], opts = {}) {
  const m = new ShaderMaterial(name, scene, { vertex: vs, fragment: fs }, { attributes, uniforms: ['world', 'viewProjection', ...COMMON_U, ...extraU], samplers, defines: opts.defines || [], needAlphaBlending: !!opts.blend });
  m.backFaceCulling = opts.cull === true; mats.push(m); return m;
}
const matTerrain = mat('terrain', 'mstd', 'mterrain', ['uYS', 'uLayer', 'uDot'], ['tPaint', 'tMask', 'tLines', 'tNorm']);
matTerrain.setTexture('tPaint', tPaint); matTerrain.setTexture('tMask', tMask); matTerrain.setTexture('tLines', tLines); matTerrain.setTexture('tNorm', normTex);
matTerrain.setFloat('uYS', YS); matTerrain.setFloat('uLayer', (20 * model.exag) / model.scale); matTerrain.setFloat('uDot', 0.00175);
matTerrain.backFaceCulling = false;
terrain.material = matTerrain;
const cropW = { x: MW, y: MD, z: 0, w: 0 };

// ---- cut edges: plaster section along the outline -----------------------------------------------------
{
  const P = [], N = [], U = [], I = [];
  for (const ring of model.outline) {
    let pts = ring.map(([x, y]) => [x - 0.25, y - 0.25]);
    // orientation: outward normals
    let area = 0; for (let i = 0; i < pts.length; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length]; area += x0 * y1 - x1 * y0; }
    let run = 0; const segN = []; const base = N.length;
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
      const A = [wx(ax), gridY(ax, ay) + 0.0004, wz(ay)], B = [wx(bx), gridY(bx, by) + 0.0004, wz(by)];
      const dx = B[0] - A[0], dz = B[2] - A[2], L = Math.hypot(dx, dz) || 1e-6;
      // outward normal in world xz: for a ring in crop px (y down -> z up flips handedness)
      let nx = dz / L, nz = -dx / L; if (area < 0) { nx = -nx; nz = -nz; }
      // test against the sdf (inside is positive): step along normal must decrease it
      if (i === 0) { const mx = (ax + bx) / 2, my = (ay + by) / 2; const s0 = sdfAt(mx + nx * 3 / S * S, my - nz * 3); if (s0 > sdfAt(mx, my)) { area = -area; nx = -nx; nz = -nz; } }
      const b = P.length / 3;
      P.push(A[0], YS - 0.0005, A[2], B[0], YS - 0.0005, B[2], B[0], B[1], B[2], A[0], A[1], A[2]);
      segN.push([nx, nz]);
      for (let k = 0; k < 4; k++) N.push(nx, 0, nz);
      U.push(run, A[1] - YS, run + L, B[1] - YS, run + L, 0, run, 0);
      run += L;
      I.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const n = segN.length, R = 6; // vertex normals: smoothed over a window of segments (the outline is pixel-stepped)
    const sm = segN.map((_, i) => { let x = 0, z = 0; for (let k = -R; k <= R; k++) { const q = segN[(i + k + n) % n], w = R + 1 - Math.abs(k); x += q[0] * w; z += q[1] * w; } const l = Math.hypot(x, z) || 1; return [x / l, z / l]; });
    for (let i = 0; i < n; i++) { const A = sm[i], B = sm[(i + 1) % n]; const o = base + i * 12;
      N[o] = A[0]; N[o + 2] = A[1]; N[o + 3] = B[0]; N[o + 5] = B[1]; N[o + 6] = B[0]; N[o + 8] = B[1]; N[o + 9] = A[0]; N[o + 11] = A[1]; }
  }
  var walls = quadsToMesh('cut', new Float32Array(P), new Float32Array(N), new Float32Array(U), null, new Uint32Array(I));
  const mW = mat('cutwall', 'mstd', 'mwall', ['uYS', 'uLayer', 'uCropW'], ['tMask']);
  mW.setFloat('uYS', YS); mW.setFloat('uLayer', (20 * model.exag) / model.scale); mW.setTexture('tMask', tMask); mW.setVector4('uCropW', cropW);
  mW.backFaceCulling = false; walls.material = mW;
}

// ---- slab with the painted margin ------------------------------------------------------------------------
const SLAB = { hx: MW / 2 + 0.03, hz: MD / 2 + 0.03 };
const slabTex = new DynamicTexture('slabTex', { width: 2048, height: Math.round(2048 * SLAB.hz / SLAB.hx) }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
drawSlab(slabTex);
{
  const a = newAcc(); boxFaces(a, [-SLAB.hx, YS - 0.03, -SLAB.hz], [SLAB.hx, YS, SLAB.hz], 0, 'ny');
  const m = accMesh('slab', a);
  const ms = mat('slab', 'mstd', 'mslab', ['uCropW', 'uSlab'], ['tSlab', 'tMask']);
  ms.setTexture('tSlab', slabTex); ms.setTexture('tMask', tMask); ms.setVector4('uCropW', cropW); ms.setVector4('uSlab', { x: SLAB.hx * 2, y: SLAB.hz * 2, z: 0, w: 0 });
  m.material = ms;
}
function drawSlab(dt) {
  const g = dt.getContext(), W = dt.getSize().width, H = dt.getSize().height;
  const sx = W / (SLAB.hx * 2), sz = H / (SLAB.hz * 2);
  const X = (x) => (x + SLAB.hx) * sx, Z = (z) => (SLAB.hz - z) * sz; // world -> canvas
  g.fillStyle = '#d9d0b6'; g.fillRect(0, 0, W, H);
  // mottled distemper
  let seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 900; i++) { const x = r() * W, y = r() * H, rad = 8 + r() * 60; const gr = g.createRadialGradient(x, y, 0, x, y, rad); const c = r() < 0.5 ? '120,100,70' : '255,250,235'; gr.addColorStop(0, `rgba(${c},${0.025 + r() * 0.03})`); gr.addColorStop(1, `rgba(${c},0)`); g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); }
  // lng/lat -> world
  const n = 2 ** C.z * 256;
  const llw = (lng, lat) => { const px = ((lng + 180) / 360) * n - C.tx0 * 256 - C.x0; const s = Math.sin((lat * Math.PI) / 180); const py = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - C.ty0 * 256 - C.y0; return [wx(px - 0.5), wz(py - 0.5)]; };
  const ink = 'rgba(70,48,28,0.85)';
  // neat lines
  const m0 = 0.012; g.strokeStyle = ink; g.lineWidth = 5; g.strokeRect(X(-SLAB.hx + m0), Z(SLAB.hz - m0), (SLAB.hx - m0) * 2 * sx, (SLAB.hz - m0) * 2 * sz);
  g.lineWidth = 1.6; const m1 = 0.022; g.strokeRect(X(-SLAB.hx + m1), Z(SLAB.hz - m1), (SLAB.hx - m1) * 2 * sx, (SLAB.hz - m1) * 2 * sz);
  // graticule every 5'
  g.save(); g.beginPath(); g.rect(X(-SLAB.hx + m1), Z(SLAB.hz - m1), (SLAB.hx - m1) * 2 * sx, (SLAB.hz - m1) * 2 * sz); g.clip();
  g.strokeStyle = 'rgba(90,64,40,0.35)'; g.lineWidth = 1.4;
  for (let lng = 1.5; lng <= 2.25; lng += 5 / 60) { g.beginPath(); for (let lat = 42.2; lat <= 42.7; lat += 0.05) { const [x, z] = llw(lng, lat); lat === 42.2 ? g.moveTo(X(x), Z(z)) : g.lineTo(X(x), Z(z)); } g.stroke(); }
  for (let lat = 42.2; lat <= 42.7; lat += 5 / 60) { g.beginPath(); for (let lng = 1.5; lng <= 2.25; lng += 0.05) { const [x, z] = llw(lng, lat); lng === 1.5 ? g.moveTo(X(x), Z(z)) : g.lineTo(X(x), Z(z)); } g.stroke(); }
  g.restore();
  // degree labels in the margin
  g.fillStyle = ink; g.font = 'italic 17px Baskerville, Georgia, "Times New Roman", serif'; g.textAlign = 'center';
  const deg = (v) => { const d = Math.floor(v + 1e-9), mn = Math.round((v - d) * 60); return `${d}°${String(mn).padStart(2, '0')}′`; };
  for (let k = 0; k * 5 / 60 + 1.5 <= 2.25; k++) { const lng = 1.5 + k * 5 / 60; const [x] = llw(lng, 42.45); if (Math.abs(x) > SLAB.hx - 0.04) continue; g.fillText(deg(lng), X(x), Z(-SLAB.hz + 0.004) - 4); g.fillText(deg(lng), X(x), Z(SLAB.hz - 0.004) + 15); }
  g.textAlign = 'left';
  for (let k = 0; k * 5 / 60 + 42.2 <= 42.7; k++) { const lat = 42.2 + k * 5 / 60; const [, z] = llw(1.9, lat); if (Math.abs(z) > SLAB.hz - 0.04) continue; g.save(); g.translate(X(-SLAB.hx + 0.004) + 6, Z(z)); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.fillText(deg(lat), 0, 8); g.restore(); }
  // cartouche (NW corner)
  g.save(); g.translate(X(-SLAB.hx + 0.06), Z(SLAB.hz - 0.06));
  g.strokeStyle = ink; g.lineWidth = 2; g.strokeRect(0, 0, 420, 150); g.lineWidth = 0.8; g.strokeRect(7, 7, 406, 136);
  g.fillStyle = 'rgba(70,48,28,0.92)'; g.textAlign = 'center';
  g.font = '600 40px Baskerville, Georgia, "Times New Roman", serif'; g.fillText('L A   C E R D A N Y A', 210, 58);
  g.font = 'italic 21px Baskerville, Georgia, serif'; g.fillText('Relleu topogràfic de la vall i les serres', 210, 92);
  g.font = '16px Baskerville, Georgia, serif'; g.fillText('Escala 1 : 25.000  ·  alçades exagerades × 2', 210, 122);
  g.restore();
  // scale bar + compass (SE corner)
  const kmPx = (1000 / model.mpp) * S * sx; const bx = X(SLAB.hx - 0.06) - kmPx * 5, by = Z(-SLAB.hz + 0.07);
  for (let k = 0; k < 5; k++) { g.fillStyle = k % 2 ? '#d9d0b6' : 'rgba(60,40,24,0.9)'; g.fillRect(bx + k * kmPx, by, kmPx, 9); }
  g.strokeStyle = ink; g.lineWidth = 1.2; g.strokeRect(bx, by, kmPx * 5, 9);
  g.fillStyle = ink; g.font = '15px Baskerville, Georgia, serif'; g.textAlign = 'center';
  for (let k = 0; k <= 5; k++) g.fillText(String(k), bx + k * kmPx, by - 6); g.fillText('quilòmetres', bx + kmPx * 2.5, by + 30);
  const cx = X(SLAB.hx - 0.11), cy = Z(-SLAB.hz + 0.2);
  g.save(); g.translate(cx, cy); g.fillStyle = 'rgba(60,40,24,0.88)';
  for (let k = 0; k < 4; k++) { g.rotate(Math.PI / 2); g.beginPath(); g.moveTo(0, -62); g.lineTo(9, 0); g.lineTo(-9, 0); g.closePath(); k === 3 ? g.fill() : (g.lineWidth = 1.4, g.strokeStyle = ink, g.stroke()); }
  g.beginPath(); g.arc(0, 0, 30, 0, Math.PI * 2); g.lineWidth = 1; g.stroke();
  g.font = '600 26px Baskerville, Georgia, serif'; g.textAlign = 'center'; g.fillText('N', 0, -70);
  g.restore();
  dt.update(false);
}

// ---- cabinet, glass case frame, lectern (walnut) -----------------------------------------------------
const CASE = { hx: SLAB.hx + 0.03, hz: SLAB.hz + 0.03, y0: CAB.top, y1: YS + 0.40 };
const woodMat = mat('wood', 'mstd', 'mwood', [], [], ['position', 'normal', 'uv', 'color'], { defines: ['#define KIND'] });
{
  const a = newAcc();
  boxFaces(a, [-CAB.hx + 0.04, 0, -CAB.hz + 0.04], [CAB.hx - 0.04, 0.12, CAB.hz - 0.04], 1); // plinth
  boxFaces(a, [-CAB.hx + 0.025, 0.12, -CAB.hz + 0.025], [CAB.hx - 0.025, CAB.top - 0.045, CAB.hz - 0.025], 0); // body (panelled)
  boxFaces(a, [-CAB.hx, CAB.top - 0.045, -CAB.hz], [CAB.hx, CAB.top, CAB.hz], 1); // top board
  boxFaces(a, [-CAB.hx - 0.01, 0.12, -CAB.hz - 0.01], [CAB.hx + 0.01, 0.15, CAB.hz + 0.01], 1); // base moulding
  const cab = accMesh('cabinet', a); cab.material = woodMat;
}
const caseFrame = (() => {
  const a = newAcc(), r = 0.018, { hx, hz, y0, y1 } = CASE;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) boxFaces(a, [sx * hx - (sx > 0 ? r : 0), y0, sz * hz - (sz > 0 ? r : 0)], [sx * hx + (sx < 0 ? r : 0), y1, sz * hz + (sz < 0 ? r : 0)], 1);
  for (const [yy, hh] of [[y0, 0.04], [y1 - r, r]]) {
    boxFaces(a, [-hx, yy, -hz], [hx, yy + hh, -hz + r], 1); boxFaces(a, [-hx, yy, hz - r], [hx, yy + hh, hz], 1);
    boxFaces(a, [-hx, yy, -hz], [-hx + r, yy + hh, hz], 1); boxFaces(a, [hx - r, yy, -hz], [hx, yy + hh, hz], 1);
  }
  const m = accMesh('caseFrame', a); m.material = mat('caseFrameM', 'mstd', 'mwood', ['uFade'], [], ['position', 'normal', 'uv', 'color'], { defines: ['#define KIND', '#define FADE'] }); m.material.setFloat('uFade', 1); return m;
})();
// wall display cabinet (north wall) and a visitors' bench by the windows
{
  const a = newAcc(); const z1 = K.RZN - 0.02, z0 = z1 - 0.5;
  for (const [x0, x1] of [[-3.55, -1.15], [1.1, 3.6]]) {
    boxFaces(a, [x0, 0, z0], [x1, 0.85, z1], 0); // base with panels
    boxFaces(a, [x0 + 0.03, 0.85, z0 + 0.03], [x1 - 0.03, 2.55, z1], 1); // upper case frame
    boxFaces(a, [x0 - 0.03, 2.55, z0 - 0.03], [x1 + 0.03, 2.66, z1], 1); // cornice
    const nd = Math.round((x1 - x0) / 0.8);
    for (let k = 0; k < nd; k++) { const dx = (x1 - x0 - 0.06) / nd; boxFaces(a, [x0 + 0.03 + k * dx + 0.03, 0.9, z0 + 0.025], [x0 + 0.03 + (k + 1) * dx - 0.03, 2.5, z0 + 0.03], 3, 'pxnxpynypz'); }
  }
  // bench: leather seat on turned legs
  const bx = -2.85, bz = 0.25;
  boxFaces(a, [bx - 0.22, 0.38, bz - 0.85], [bx + 0.22, 0.47, bz + 0.85], 4);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) boxFaces(a, [bx + sx * 0.17 - 0.025, 0, bz + sz * 0.78 - 0.025], [bx + sx * 0.17 + 0.025, 0.38, bz + sz * 0.78 + 0.025], 1);
  boxFaces(a, [bx - 0.03, 0.12, bz - 0.78], [bx + 0.03, 0.16, bz + 0.78], 1);
  const m = accMesh('furniture', a); m.material = woodMat;
}
// lectern with the museum label card
const LECT = { x: 1.05, z: -1.6, rot: -0.35 };
{
  const a = newAcc(); boxFaces(a, [-0.025, 0, -0.025], [0.025, 0.98, 0.025], 2); boxFaces(a, [-0.16, 0, -0.12], [0.16, 0.03, 0.12], 2);
  const lec = accMesh('lectern', a); lec.material = woodMat; lec.position.set(LECT.x, 0, LECT.z); lec.rotation.y = LECT.rot;
  const b = newAcc(); boxFaces(b, [-0.2, -0.012, -0.14], [0.2, 0.012, 0.14], 2);
  const top = accMesh('lecternTop', b); top.material = woodMat; top.parent = lec; top.position.set(0, 1.0, 0); top.rotation.x = -0.6;
  var lecternTop = top;
}

// ---- brass plaque & label card --------------------------------------------------------------------------
function plateMat(name, dt, metal) { const m = mat(name, 'mstd', 'mplate', ['uMetal'], ['tTex']); m.setTexture('tTex', dt); m.setFloat('uMetal', metal); return m; }
{
  const dt = new DynamicTexture('plaque', { width: 1024, height: 256 }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  const g = dt.getContext(); const gr = g.createLinearGradient(0, 0, 1024, 256); gr.addColorStop(0, '#d9b25e'); gr.addColorStop(0.5, '#e8c878'); gr.addColorStop(1, '#c49a48'); g.fillStyle = gr; g.fillRect(0, 0, 1024, 256);
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,240,200' : '120,80,30'},0.05)`; g.fillRect(0, Math.random() * 256, 1024, 1); }
  // alpha marks engraving (rougher, darker)
  const eg = document.createElement('canvas'); eg.width = 1024; eg.height = 256; const e = eg.getContext('2d');
  e.fillStyle = '#000'; e.fillRect(0, 0, 1024, 256); e.fillStyle = '#fff'; e.strokeStyle = '#fff'; e.textAlign = 'center';
  e.lineWidth = 4; e.strokeRect(18, 18, 988, 220); e.lineWidth = 1.5; e.strokeRect(30, 30, 964, 196);
  e.font = '600 74px Baskerville, Georgia, "Times New Roman", serif'; e.fillText('LA  CERDANYA', 512, 118);
  e.font = 'italic 40px Baskerville, Georgia, serif'; e.fillText('Relleu a escala 1:25.000, 1927', 512, 186);
  const gd = g.getImageData(0, 0, 1024, 256), ed = e.getImageData(0, 0, 1024, 256).data;
  for (let i = 0; i < 1024 * 256; i++) { const k = ed[i * 4] / 255; gd.data[i * 4] *= 1 - k * 0.55; gd.data[i * 4 + 1] *= 1 - k * 0.6; gd.data[i * 4 + 2] *= 1 - k * 0.65; gd.data[i * 4 + 3] = 255 * k; }
  g.putImageData(gd, 0, 0); dt.update(false); dt.hasAlpha = false;
  const a = newAcc(); boxFaces(a, [-0.26, 0.5, -CAB.hz + 0.02], [0.26, 0.63, -CAB.hz + 0.025], 0, 'pxnxpynypz');
  const m = quadsToMesh('plaque', new Float32Array(a.P), new Float32Array(a.N), new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]), null, new Uint32Array(a.I));
  m.material = plateMat('plaqueM', dt, 1);
}
{
  const dt = new DynamicTexture('card', { width: 1024, height: 720 }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  const g = dt.getContext(); g.fillStyle = '#efe5cb'; g.fillRect(0, 0, 1024, 720);
  for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(110,80,40,${Math.random() * 0.05})`; g.fillRect(Math.random() * 1024, Math.random() * 720, 1 + Math.random() * 3, 1); }
  const gr = g.createRadialGradient(512, 360, 200, 512, 360, 700); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(120,80,30,0.25)'); g.fillStyle = gr; g.fillRect(0, 0, 1024, 720);
  g.strokeStyle = 'rgba(90,60,30,0.7)'; g.lineWidth = 3; g.strokeRect(36, 36, 952, 648);
  g.fillStyle = '#2b2118'; g.textAlign = 'left';
  const tw = '"American Typewriter", "Courier New", Courier, monospace';
  g.font = `600 30px ${tw}`; g.fillText('SALA III  ·  GEOGRAFIA FÍSICA', 80, 110); g.fillText('Núm. 27', 800, 110);
  g.fillRect(80, 130, 864, 2);
  g.font = `600 50px ${tw}`; g.fillText('Relleu de la Cerdanya', 80, 215);
  g.font = `29px ${tw}`;
  ['Guix modelat sobre capes de cartró', 'i pintat a mà amb gouatxe.', 'Escala horitzontal 1:25.000;', 'alçades exagerades dues vegades.', 'Taller de modelatge del museu, 1927.'].forEach((l, i) => g.fillText(l, 80, 300 + i * 56));
  g.font = `italic 26px ${tw}`; g.fillText('Es prega no recolzar-se a la vitrina.', 80, 630);
  dt.update(false);
  const a = newAcc(); boxFaces(a, [-0.17, 0.0125, -0.115], [0.17, 0.014, 0.115], 0, 'pxnxnypznz');
  const m = quadsToMesh('card', new Float32Array(a.P), new Float32Array(a.N), new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]), null, new Uint32Array(a.I));
  m.parent = lecternTop; m.material = plateMat('cardM', dt, 0);
}

// ---- glass panes ---------------------------------------------------------------------------------------------
const glass = (() => {
  const a = newAcc(); const { hx, hz, y0, y1 } = CASE; const e = 0.004;
  boxFaces(a, [-hx + e, y0 + 0.04, -hz + e], [hx - e, y1 - e, hz - e], 3, 'ny');
  const m = accMesh('glass', a);
  const gm = mat('glass', 'mstd', 'mglass', ['uFade'], [], ['position', 'normal', 'uv', 'color'], { defines: ['#define KIND'], blend: true, cull: false });
  gm.alphaMode = Constants.ALPHA_PREMULTIPLIED; gm.setFloat('uFade', 1); gm.disableDepthWrite = true;
  m.material = gm; m.alphaIndex = 10; return m;
})();

// ---- room ----------------------------------------------------------------------------------------------------------
{
  const a = newAcc(); const { WX, RXE, RZS, RZN, RH } = K;
  const quad = (p0, p1, p2, p3, n, kind, w, h) => { const b = a.P.length / 3; a.P.push(...p0, ...p1, ...p2, ...p3); for (let i = 0; i < 4; i++) { a.N.push(...n); a.K.push(w, h, kind, 0); } a.U.push(0, 0, w, 0, w, h, 0, h); a.I.push(b, b + 2, b + 1, b, b + 3, b + 2); };
  quad([WX, 0, RZN], [RXE, 0, RZN], [RXE, 0, RZS], [WX, 0, RZS], [0, 1, 0], 0, RXE - WX, RZN - RZS); // floor
  quad([WX, 0, RZS], [WX, 0, RZN], [WX, RH, RZN], [WX, RH, RZS], [1, 0, 0], 1, RZN - RZS, RH); // west (windows)
  quad([RXE, 0, RZN], [RXE, 0, RZS], [RXE, RH, RZS], [RXE, RH, RZN], [-1, 0, 0], 2, RZN - RZS, RH); // east
  quad([WX, 0, RZN], [RXE, 0, RZN], [RXE, RH, RZN], [WX, RH, RZN], [0, 0, -1], 2, RXE - WX, RH); // north
  quad([RXE, 0, RZS], [WX, 0, RZS], [WX, RH, RZS], [RXE, RH, RZS], [0, 0, 1], 2, RXE - WX, RH); // south
  quad([WX, RH, RZS], [RXE, RH, RZS], [RXE, RH, RZN], [WX, RH, RZN], [0, -1, 0], 3, RXE - WX, RZN - RZS); // ceiling
  const room = accMesh('room', a);
  // flip winding so the inside faces are front faces
  room.material = mat('room', 'mstd', 'mroom', [], [], ['position', 'normal', 'uv', 'color'], { defines: ['#define KIND'], cull: false });
}

// ---- houses and churches -----------------------------------------------------------------------------------
{
  const P = [], N = [], Cc = [], I = [];
  const col = (hex, j = 0) => { const v = parseInt(hex.slice(1), 16); return [((v >> 16) & 255) / 255 * (1 + j), ((v >> 8) & 255) / 255 * (1 + j), (v & 255) / 255 * (1 + j), 1]; };
  let ctr = [0, 0, 0];
  function tri(a, b, c, color) { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; const mx = (a[0] + b[0] + c[0]) / 3 - ctr[0], my = (a[1] + b[1] + c[1]) / 3 - ctr[1], mz = (a[2] + b[2] + c[2]) / 3 - ctr[2]; if (nx * mx + ny * my + nz * mz < 0) { nx = -nx; ny = -ny; nz = -nz; } const o = P.length / 3; P.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) { N.push(nx, ny, nz); Cc.push(...color); } I.push(o, o + 1, o + 2); }
  function quadT(a, b, c, d, color) { tri(a, b, c, color); tri(a, c, d, color); }
  function block(cx, cy, cz, rot, L, Wd, Hh, ridge, wallC, roofC, hip = false) {
    const cr = Math.cos(rot), sr = Math.sin(rot); const T = (x, y, z) => [cx + x * cr - z * sr, cy + y, cz + x * sr + z * cr];
    const l = L / 2, w = Wd / 2; ctr = [cx, cy + Hh * 0.45, cz]; const c = [T(-l, 0, -w), T(l, 0, -w), T(l, 0, w), T(-l, 0, w)], t = [T(-l, Hh, -w), T(l, Hh, -w), T(l, Hh, w), T(-l, Hh, w)];
    for (let k = 0; k < 4; k++) quadT(c[k], c[(k + 1) % 4], t[(k + 1) % 4], t[k], wallC);
    const o = 0.00025;
    if (hip) { const apex = T(0, Hh + ridge, 0); const e = [T(-l - o, Hh, -w - o), T(l + o, Hh, -w - o), T(l + o, Hh, w + o), T(-l - o, Hh, w + o)]; for (let k = 0; k < 4; k++) tri(e[k], e[(k + 1) % 4], apex, roofC); return; }
    const r0 = T(-l - o, Hh + ridge, 0), r1 = T(l + o, Hh + ridge, 0);
    const e0 = T(-l - o, Hh - 0.0002, -w - o), e1 = T(l + o, Hh - 0.0002, -w - o), e2 = T(l + o, Hh - 0.0002, w + o), e3 = T(-l - o, Hh - 0.0002, w + o);
    quadT(e0, e1, r1, r0, roofC); quadT(e2, e3, r0, r1, roofC);
    tri(t[0], r0, t[3], wallC); tri(t[1], t[2], r1, wallC);
  }
  const rnd = ((s) => () => ((s = (s * 16807) % 2147483647) / 2147483647))(11);
  const ROOFS = ['#b8462f', '#c25638', '#a9432f', '#c8653f', '#b5503a'], WALLS = ['#f1e8d4', '#ebe0c6', '#f5eedf', '#e6d6b8'];
  const k = 1.0;
  for (const [x, y, rot, s, big] of model.houses) {
    const X = wx(x), Z = wz(y), Y = gridY(x, y) - 0.0003;
    const L = (big ? 0.0034 : 0.0024) * s * k, Wd = 0.0016 * s * k, Hh = (big ? 0.0013 : 0.0015) * s * k;
    block(X, Y, Z, -rot, L, Wd, Hh, 0.0009 * s * k, col(WALLS[(rnd() * WALLS.length) | 0], (rnd() - 0.5) * 0.06), col(ROOFS[(rnd() * ROOFS.length) | 0], (rnd() - 0.5) * 0.1));
  }
  for (const [x, y, rot, s] of model.churches) {
    const X = wx(x), Z = wz(y), Y = gridY(x, y) - 0.0003; const cr = Math.cos(-rot), sr = Math.sin(-rot);
    block(X, Y, Z, -rot, 0.0036 * s, 0.0018 * s, 0.0017 * s, 0.0010 * s, col('#e9dcc0'), col('#9c4a34'));
    const tx = X + 0.0021 * s * cr, tz = Z + 0.0021 * s * sr;
    block(tx, Y, tz, -rot, 0.0013 * s, 0.0013 * s, 0.0046 * s, 0.0016 * s, col('#ddd0b4'), col('#6e5a4c'), true);
  }
  const vd = new VertexData(); vd.positions = new Float32Array(P); vd.normals = new Float32Array(N); vd.colors = new Float32Array(Cc); vd.indices = new Uint32Array(I);
  const m = new Mesh('houses', scene); vd.applyToMesh(m);
  const hm = mat('houses', 'mhouse', 'mhouse', ['uCropW'], ['tMask'], ['position', 'normal', 'color']);
  hm.setTexture('tMask', tMask); hm.setVector4('uCropW', cropW); hm.backFaceCulling = false; m.material = hm;
}

// ---- flags ---------------------------------------------------------------------------------------------------------
const PEAK_INFO = {
  Carlit: [2921, 'El sostre del massís que tanca la Cerdanya pel nord, amb els estanys de Lanós i les Bulloses als seus peus.'],
  'Puigpedrós': [2914, 'Cim rodó i nevat fins ben entrada la primavera, guaita de Meranges i de la vall de la Llosa.'],
  'Tossa Plana de Lles': [2916, 'Gran esquena de pastures altes on estiuen els ramats de Lles i d’Arànser.'],
  Puigmal: [2910, 'La gran muntanya de la solana, que vigila Er, Llo i la plana des del sud-est.'],
  'Vulturó (Cadí)': [2648, 'Punt més alt de la serra del Cadí, la muralla de roca que tanca la vall pel sud.'],
  'Tosa d’Alp': [2531, 'Cim de pastures sobre Alp i la Molina, a la carena que uneix el Cadí amb el Puigmal.'],
};
const flags = [];
model.places.forEach((p, i) => flags.push({ name: p.n, x: p.x, y: p.y, pr: p.k === 'town' ? 5 : p.p, alt: p.a, desc: p.d, kind: p.k, rect: model.flags[i], peak: false }));
model.peaks.forEach((p, i) => { const info = PEAK_INFO[p.name]; if (!info) return; flags.push({ name: p.name.replace(' (Cadí)', ''), x: p.x, y: p.y, pr: 2.5, alt: info[0], desc: info[1], kind: 'peak', rect: model.flags[model.places.length + i], peak: true }); });
const [AW, AH] = model.flagsAtlas;
let flagMesh, flagVis, flagAlpha;
{
  const n = flags.length, P = new Float32Array(n * 12), U = new Float32Array(n * 8), U2 = new Float32Array(n * 8), Cc = new Float32Array(n * 16), I = new Uint32Array(n * 6);
  flags.forEach((f, k) => {
    f.P = new Vector3(wx(f.x), gridY(f.x, f.y) + 0.0006, wz(f.y));
    const [x0, y0, w, h] = f.rect; const asp = w / h; f.asp = asp;
    for (let c = 0; c < 4; c++) {
      const v = k * 4 + c; P.set([f.P.x, f.P.y, f.P.z], v * 3);
      U.set([[0, 0], [1, 0], [1, 1], [0, 1]][c], v * 2); U2.set([asp, f.peak ? 1 : 0], v * 2);
      Cc.set([x0 / AW, y0 / AH, w / AW, h / AH], v * 4);
    }
    I.set([k * 4, k * 4 + 2, k * 4 + 1, k * 4, k * 4 + 3, k * 4 + 2], k * 6);
  });
  const vd = new VertexData(); vd.positions = P; vd.uvs = U; vd.uvs2 = U2; vd.colors = Cc; vd.indices = I;
  flagMesh = new Mesh('flags', scene); vd.applyToMesh(flagMesh, true);
  flagVis = new Float32Array(n * 4); flagAlpha = new Float32Array(n);
  flagMesh.setVerticesData('vis', flagVis, true, 1);
  flagMesh.alwaysSelectAsActiveMesh = true;
  const fm = mat('flags', 'mflag', 'mflag', ['uRight', 'uUp', 'uFlag'], ['tFlags'], ['position', 'uv', 'uv2', 'color', 'vis'], { blend: true, cull: false });
  fm.setTexture('tFlags', tFlags); fm.alphaMode = Constants.ALPHA_COMBINE; flagMesh.material = fm; flagMesh.alphaIndex = 5;
}

// ---- dust motes ------------------------------------------------------------------------------------------------------
const motes = (() => {
  const n = reduceMotion ? 0 : 520; if (!n) return null;
  const P = new Float32Array(n * 12), U = new Float32Array(n * 8), Cc = new Float32Array(n * 16), I = new Uint32Array(n * 6);
  const r = ((s) => () => ((s = (s * 16807) % 2147483647) / 2147483647))(5);
  for (let k = 0; k < n; k++) {
    const p = [-3.6 + r() * 5.6, 0.9 + r() * 3.2, -2.6 + r() * 6.2]; const sd = [r(), r(), r(), r()];
    for (let c = 0; c < 4; c++) { const v = k * 4 + c; P.set(p, v * 3); U.set([[0, 0], [1, 0], [1, 1], [0, 1]][c], v * 2); Cc.set(sd, v * 4); }
    I.set([k * 4, k * 4 + 2, k * 4 + 1, k * 4, k * 4 + 3, k * 4 + 2], k * 6);
  }
  const vd = new VertexData(); vd.positions = P; vd.uvs = U; vd.colors = Cc; vd.indices = I;
  const m = new Mesh('motes', scene); vd.applyToMesh(m); m.alwaysSelectAsActiveMesh = true;
  const mm = new ShaderMaterial('motes', scene, { vertex: 'mmote', fragment: 'mmote' }, { attributes: ['position', 'uv', 'color'], uniforms: ['viewProjection', 'uCam', 'uRight', 'uUp', 'uTime', 'uSun'], needAlphaBlending: true });
  mm.alphaMode = Constants.ALPHA_ONEONE; mm.disableDepthWrite = true; mm.backFaceCulling = false; m.material = mm; m.alphaIndex = 20; return m;
})();

// ---- camera control -------------------------------------------------------------------------------------------------
const portrait = () => engine.getRenderWidth() < engine.getRenderHeight();
const HOME = () => (portrait() ? { t: new Vector3(-0.1, 1.0, 0.0), yaw: 0.45, pitch: 0.68, r: 3.55 } : { t: new Vector3(-0.15, 1.0, 0.1), yaw: 0.5, pitch: 0.46, r: 3.7 });
const camS = (() => { const h = HOME(); return reduceMotion ? { t: h.t.clone(), yaw: h.yaw, pitch: h.pitch, r: h.r } : { t: h.t.add(new Vector3(-0.2, 0.25, 0.1)), yaw: h.yaw + 0.32, pitch: h.pitch - 0.16, r: h.r * 1.42 }; })();
let introStart = 0, introDone = reduceMotion;
const camGoal = (() => { const h = HOME(); return { t: h.t.clone(), yaw: h.yaw, pitch: h.pitch, r: h.r }; })();
const R_MIN = 0.09, R_MAX = 6.2;
function terrainYAt(x, z) { const px = pxOf(x), py = pyOf(z); if (insideModel(px, py)) return gridY(px, py); if (Math.abs(x) < CAB.hx && Math.abs(z) < CAB.hz) return YS; return 0; }
function applyCam() {
  const { t, yaw, pitch, r } = camS; const cp = Math.cos(pitch);
  let p = new Vector3(t.x + r * Math.sin(yaw) * cp, t.y + r * Math.sin(pitch), t.z - r * Math.cos(yaw) * cp);
  p.x = Math.max(K.WX + 0.3, Math.min(K.RXE - 0.3, p.x)); p.z = Math.max(K.RZS + 0.3, Math.min(K.RZN - 0.3, p.z)); p.y = Math.min(K.RH - 0.3, Math.max(terrainYAt(p.x, p.z) + 0.012, p.y, 0.3));
  cam.position.copyFrom(p); cam.setTarget(t);
  const w = engine.getRenderWidth(), h = engine.getRenderHeight(), asp = w / h;
  cam.fovMode = 0; cam.fov = asp < 1 ? 2 * Math.atan(Math.tan((38 / 2) * Math.PI / 180) / asp) : (44 * Math.PI) / 180;
}
function ray(clientX, clientY) {
  const rect = canvas.getBoundingClientRect(); const x = ((clientX - rect.left) / rect.width) * 2 - 1, y = 1 - ((clientY - rect.top) / rect.height) * 2;
  const vp = cam.getViewMatrix().multiply(cam.getProjectionMatrix()); const inv = Matrix.Invert(vp);
  const a = Vector3.TransformCoordinates(new Vector3(x, y, 0), inv), b = Vector3.TransformCoordinates(new Vector3(x, y, 1), inv);
  return { o: a, d: b.subtract(a).normalize() };
}
function hit(clientX, clientY) {
  const { o, d } = ray(clientX, clientY);
  // march to the relief / slab / floor
  let tPrev = 0; for (let t = 0.01; t < 14; t *= 1.03) { const p = o.add(d.scale(t)); if (p.y <= terrainYAt(p.x, p.z)) { let lo = tPrev, hi = t; for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2, q = o.add(d.scale(m)); if (q.y <= terrainYAt(q.x, q.z)) hi = m; else lo = m; } return o.add(d.scale(hi)); } tPrev = t; }
  return null;
}
function clampGoal() {
  camGoal.pitch = Math.max(0.1, Math.min(1.48, camGoal.pitch)); camGoal.r = Math.max(R_MIN, Math.min(R_MAX, camGoal.r));
  const t = camGoal.t; t.x = Math.max(-SLAB.hx, Math.min(SLAB.hx, t.x)); t.z = Math.max(-SLAB.hz, Math.min(SLAB.hz, t.z)); t.y = Math.max(0.3, Math.min(1.4, t.y));
}
function zoomAt(factor, cx, cy) {
  const before = camGoal.r, after = Math.max(R_MIN, Math.min(R_MAX, before / factor)); if (after === before) return;
  const p = factor > 1 ? hit(cx, cy) : null;
  if (p) { camGoal.t = p.add(camGoal.t.subtract(p).scale(after / before)); }
  if (factor < 1) { const home = HOME(); const k = Math.min(1, Math.max(0, (after - 1.6) / 2.2)); camGoal.t = Vector3.Lerp(camGoal.t, home.t, k * 0.35 + (after > 3 ? 0.15 : 0)); }
  camGoal.r = after; clampGoal(); wake();
}
const pointers = new Map(); let gesture = null, tapStart = null;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button });
  if (pointers.size === 1) tapStart = { x: e.clientX, y: e.clientY, t: performance.now() }; else tapStart = null;
  gesture = null; hideHint(); wake();
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId); if (!p) return;
  const pts = [...pointers.values()];
  if (pointers.size === 1) {
    const dx = e.clientX - p.x, dy = e.clientY - p.y; const s = 1 / Math.max(260, Math.min(innerWidth, innerHeight));
    if (p.b === 2 || e.shiftKey) pan(dx, dy); else { camGoal.yaw -= dx * s * 3.1; camGoal.pitch += dy * s * 2.4; }
    if (tapStart && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) > 8) { tapStart = null; card.classList.remove('on'); }
  } else if (pointers.size === 2) {
    const [a, b] = pts; const d0 = Math.hypot(a.x - b.x, a.y - b.y), m0 = [(a.x + b.x) / 2, (a.y + b.y) / 2];
    p.x = e.clientX; p.y = e.clientY; const [a2, b2] = [...pointers.values()]; const d1 = Math.hypot(a2.x - b2.x, a2.y - b2.y), m1 = [(a2.x + b2.x) / 2, (a2.y + b2.y) / 2];
    if (d0 > 0) zoomAt(d1 / d0, m1[0], m1[1]); pan(m1[0] - m0[0], m1[1] - m0[1]);
  }
  p.x = e.clientX; p.y = e.clientY; clampGoal(); wake();
});
const endPtr = (e) => {
  if (!pointers.has(e.pointerId)) return; pointers.delete(e.pointerId);
  if (tapStart && pointers.size === 0 && performance.now() - tapStart.t < 450) onTap(e.clientX, e.clientY);
  tapStart = null;
};
canvas.addEventListener('pointerup', endPtr); canvas.addEventListener('pointercancel', endPtr);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), e.clientX, e.clientY); }, { passive: false });
function pan(dx, dy) {
  const s = camGoal.r * 0.0019 * (portrait() ? 1.6 : 1); const yaw = camGoal.yaw;
  const right = new Vector3(Math.cos(yaw), 0, Math.sin(yaw)), fwd = new Vector3(-Math.sin(yaw), 0, Math.cos(yaw));
  camGoal.t.addInPlace(right.scale(-dx * s)).addInPlace(fwd.scale(dy * s)); clampGoal();
  const ty = terrainYAt(camGoal.t.x, camGoal.t.z); if (camGoal.r < 1.2) camGoal.t.y = camGoal.t.y + (ty - camGoal.t.y) * 0.3;
}
for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault());

// ---- flags: culling, picking -------------------------------------------------------------------------------------
const flagScreen = [];
function updateFlags(dt) {
  const w = engine.getRenderWidth() / DPR, h = engine.getRenderHeight() / DPR;
  const vp = cam.getViewMatrix().multiply(cam.getProjectionMatrix());
  const r = Vector3.Distance(cam.position, camS.t); const close = r < 1.3, veryClose = r < 0.55;
  const order = flags.map((f, i) => i).sort((a, b) => flags[b].pr - flags[a].pr);
  const boxes = []; flagScreen.length = 0;
  const fovK = 1 / Math.tan(cam.fov / 2); const pxPerUnit = (h / 2) * fovK; FLAGK = 19 / pxPerUnit;
  for (const i of order) {
    const f = flags[i]; let want = 0;
    const minPr = veryClose ? 1 : close ? 1.5 : 2;
    if (f.pr >= minPr) {
      const sp = Vector3.Project(f.P, Matrix.IdentityReadOnly, vp, { x: 0, y: 0, width: w, height: h });
      const d = Vector3.Distance(cam.position, f.P); const u = Math.min(Math.max(d * FLAGK, FLAGMIN), FLAGMAX);
      const sz = (u / d) * pxPerUnit; // px per flag unit
      if (sp.z > 0 && sp.z < 1 && sp.x > -50 && sp.x < w + 50 && sp.y > 0 && sp.y < h + 20) {
        const box = [sp.x - 4, sp.y - 2.95 * sz, sp.x + (0.12 + f.asp) * sz + 2, sp.y - 1.75 * sz];
        const pinBox = [sp.x - 6, sp.y - 2.95 * sz, sp.x + 6, sp.y];
        if (!boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]) && !occluded(f.P)) {
          boxes.push(box); want = 1; flagScreen.push([i, box, pinBox]);
        }
      }
    }
    const a = flagAlpha[i] + (want - flagAlpha[i]) * Math.min(1, dt * 7);
    flagAlpha[i] = Math.abs(a - want) < 0.01 ? want : a;
    if (flagAlpha[i] !== want) animUntil = Math.max(animUntil, performance.now() + 100);
    for (let c = 0; c < 4; c++) flagVis[i * 4 + c] = flagAlpha[i];
  }
  flagMesh.updateVerticesData('vis', flagVis);
}
function occluded(P) {
  const o = cam.position, d = P.subtract(o); const L = d.length(); d.scaleInPlace(1 / L);
  for (let t = L * 0.04; t < L - 0.004; t += Math.max(0.003, L * 0.012)) { const q = o.add(d.scale(t)); if (q.y < terrainYAt(q.x, q.z) - 0.0015) return true; }
  return false;
}
const card = $('#card');
function onTap(x, y) {
  const rect = canvas.getBoundingClientRect(); const lx = x - rect.left, ly = y - rect.top;
  let best = null;
  for (const [i, b, pb] of flagScreen) { if ((lx > b[0] - 6 && lx < b[2] + 6 && ly > b[1] - 6 && ly < b[3] + 6) || (lx > pb[0] && lx < pb[2] && ly > pb[1] && ly < pb[3])) { best = i; break; } }
  if (best === null) { card.classList.remove('on'); return; }
  showCard(flags[best]);
}
const KIND = { town: 'vila', village: 'poble', hamlet: 'llogaret', neighbourhood: 'veïnat', isolated_dwelling: 'mas', peak: 'cim' };
function showCard(f) {
  const alt = f.alt ? `${Math.round(f.alt).toLocaleString('ca-ES').replace(/\s/g, '.')} m` : '';
  const desc = (f.desc || '').split(/(?<=\.)\s/)[0];
  card.querySelector('.n').textContent = f.name;
  card.querySelector('.k').textContent = `${KIND[f.kind] || ''}${alt ? ' · ' + alt + ' d’altitud' : ''}`;
  card.querySelector('.d').textContent = desc;
  card.querySelector('.no-r').textContent = `Núm. ${String(27).padStart(3, '0')}.${String(flags.indexOf(f) + 1).padStart(3, '0')}`;
  card.classList.add('on');
}
card.addEventListener('click', () => card.classList.remove('on'));

// ---- glass toggle ----------------------------------------------------------------------------------------------------
let glassOn = 1, glassAnim = 1; // 1 = in place
const btn = $('#glass');
btn.addEventListener('click', () => { glassOn = glassOn ? 0 : 1; btn.textContent = glassOn ? 'Treure el vidre' : 'Tornar a posar el vidre'; btn.setAttribute('aria-pressed', String(!glassOn)); wake(); });
let glassFade = 1;

// ---- frame loop ---------------------------------------------------------------------------------------------------------
let animUntil = performance.now() + 1500, lastT = performance.now(), timeAcc = 0, dirty = true, idleMotesUntil = performance.now() + 25000;
function wake() { dirty = true; animUntil = Math.max(animUntil, performance.now() + 400); idleMotesUntil = performance.now() + 25000; }
addEventListener('resize', () => { engine.resize(); dirty = true; });
let FLAGK = 0.03; let EXPO = 0.85; const FLAGMIN = 0.004, FLAGMAX = 0.5;
const right = new Vector3(), up = new Vector3();
function setUniforms() {
  const w = engine.getRenderWidth(), h = engine.getRenderHeight();
  const caseY = (1 - glassAnim) * 0.45;
  caseFrame.material.setFloat('uFade', Math.pow(glassAnim, 1.3)); caseFrame.isVisible = glassAnim > 0.01;
  glass.position.y = caseY; caseFrame.position.y = caseY;
  // fade the glass when leaning inside it
  const cp = cam.position; const inside = Math.abs(cp.x) < CASE.hx + 0.06 && Math.abs(cp.z) < CASE.hz + 0.06 && cp.y < CASE.y1 + caseY + 0.08;
  const near = Math.min(1, Math.max(0, (Vector3.Distance(cp, camS.t) - 0.5) / 0.6));
  const gfTarget = (inside ? 0 : 1) * near * Math.max(0, glassAnim * 1.4 - 0.4);
  glassFade += (gfTarget - glassFade) * 0.25; if (Math.abs(gfTarget - glassFade) > 0.005) animUntil = Math.max(animUntil, performance.now() + 50);
  glass.isVisible = glassFade > 0.01;
  const v = cam.getViewMatrix(); right.set(v.m[0], v.m[4], v.m[8]); up.set(v.m[1], v.m[5], v.m[9]);
  const caseMin = new Vector3(-CASE.hx, CASE.y0 + caseY, -CASE.hz), caseMax = new Vector3(CASE.hx, CASE.y1 + caseY, CASE.hz);
  for (const m of mats) {
    m.setVector3('uSun', SUN); m.setVector3('uCam', cam.position); m.setFloat('uTime', timeAcc); m.setFloat('uCase', glassAnim * glassAnim); m.setVector2('uRes', { x: w, y: h });
    m.setFloat('uBeam', 0.0075); m.setFloat('uExpo', EXPO); m.setVector3('uCaseMin', caseMin); m.setVector3('uCaseMax', caseMax);
    m.setVector3('uCabMin', new Vector3(-CAB.hx, 0, -CAB.hz)); m.setVector3('uCabMax', new Vector3(CAB.hx, CAB.top, CAB.hz));
  }
  glass.material.setFloat('uFade', glassFade);
  const fm = flagMesh.material; fm.setVector3('uRight', right); fm.setVector3('uUp', up); fm.setVector3('uFlag', new Vector3(FLAGK, FLAGMIN, FLAGMAX));
  if (motes) { const mm = motes.material; mm.setVector3('uCam', cam.position); mm.setVector3('uRight', right); mm.setVector3('uUp', up); mm.setFloat('uTime', timeAcc); mm.setVector3('uSun', SUN); }
}
let ready = false, frames = 0;
function loop() {
  const now = performance.now(); const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  // ease camera toward the goal
  if (!introStart && scene.isReady() && frames > 1) introStart = now;
  if (!introDone && (!introStart || now - introStart > 3200 || pointers.size)) { if (introStart || pointers.size) introDone = !!introStart || pointers.size > 0; }
  const k = introDone ? 1 - Math.pow(0.0001, dt) : (introStart ? 1 - Math.pow(0.35, dt) : 0);
  const moving = Math.abs(camS.yaw - camGoal.yaw) + Math.abs(camS.pitch - camGoal.pitch) + Math.abs(camS.r - camGoal.r) / camGoal.r + Vector3.Distance(camS.t, camGoal.t) / camGoal.r > 0.0005;
  if (moving) { camS.yaw += (camGoal.yaw - camS.yaw) * k; camS.pitch += (camGoal.pitch - camS.pitch) * k; camS.r = Math.exp(Math.log(camS.r) + (Math.log(camGoal.r) - Math.log(camS.r)) * k); camS.t = Vector3.Lerp(camS.t, camGoal.t, k); dirty = true; }
  const gTarget = glassOn; if (Math.abs(glassAnim - gTarget) > 0.001) { glassAnim += (gTarget - glassAnim) * Math.min(1, dt * 2.6); dirty = true; } else glassAnim = gTarget;
  const motesOn = motes && now < idleMotesUntil && !document.hidden;
  if (motesOn) { timeAcc += dt; dirty = true; }
  if (!dirty && now > animUntil) return;
  applyCam(); updateFlags(dt); setUniforms();
  scene.render(); dirty = false; frames++;
  if (frames === 3) document.documentElement.classList.add('lit');
  if (!ready && frames > 2 && scene.isReady() && (introDone || (introStart && now - introStart > 2600))) { ready = true; requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; }); }
}
engine.runRenderLoop(loop);
document.addEventListener('visibilitychange', () => { if (document.hidden) engine.stopRenderLoop(); else { lastT = performance.now(); wake(); engine.runRenderLoop(loop); } });

// ---- hint ---------------------------------------------------------------------------------------------------------------
const hint = $('#hint'); let hintOff = false;
function hideHint() { if (hintOff) return; hintOff = true; hint.classList.add('off'); }
setTimeout(hideHint, 7000);
window.__museu = { flagScreen, camGoal, camS, flags, zoomAt, wake, showCard, setExpo: (e) => { EXPO = e; wake(); } };
