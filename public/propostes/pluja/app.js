// «Xàfec d'estiu» — make it rain over the Cerdanya; the water follows the real drainage (D8 from the DEM).
import * as SH from './shaders.js';
import { Sound } from './sound.js';

const $ = (id) => document.getElementById(id);
const canvas = $('gl'), labCanvas = $('labels');
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
if (!gl) { $('fallback').style.display = 'grid'; throw new Error('no webgl2'); }
const lab = labCanvas.getContext('2d');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;
const floatOK = !!gl.getExtension('EXT_color_buffer_float');
let DPR = Math.min(2, window.devicePixelRatio || 1);
const sound = new Sound();

// ---------------------------------------------------------------- data
const meta = await (await fetch('data/meta.json')).json();
const WW = meta.W, WH = meta.H;
async function bmp(url) {
  const b = await (await fetch(url)).blob();
  return createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}
const [baseBmp, flowBmp, potBmp, placesJson, altJson] = await Promise.all([
  bmp('data/base.webp'), bmp('data/flow.webp'), bmp('data/pot.webp'),
  fetch('/data/places.geojson').then((r) => r.json()), fetch('data/alt.json').then((r) => r.json()),
]);
const flowCPU = (() => {
  const c = document.createElement('canvas'); c.width = WW; c.height = WH;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(flowBmp, 0, 0);
  return g.getImageData(0, 0, WW, WH).data;
})();
const WORLD = 2048 * 256;
function toWorld(lng, lat) {
  const s = Math.sin((lat * Math.PI) / 180);
  return [((lng + 180) / 360) * WORLD - meta.tx0 * 256 - meta.x0, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD - meta.ty0 * 256 - meta.y0];
}

// ---------------------------------------------------------------- GL helpers
function shader(type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => i + 1 + ': ' + l).join('\n'));
  return s;
}
function program(vs, fs) {
  const p = gl.createProgram(); gl.attachShader(p, shader(gl.VERTEX_SHADER, vs)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}
function texture(w, h, { src = null, internal = gl.RGBA8, format = gl.RGBA, type = gl.UNSIGNED_BYTE, filter = gl.LINEAR, mip = false, premul = false } = {}) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premul);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  if (src) gl.texImage2D(gl.TEXTURE_2D, 0, internal, format, type, src);
  else gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (mip) gl.generateMipmap(gl.TEXTURE_2D);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  return t;
}
function fbo(...texs) {
  const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  texs.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
  gl.drawBuffers(texs.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); return ok ? f : null;
}
function bindTex(unit, t) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }

// ---------------------------------------------------------------- resources
const tBase = texture(0, 0, { src: baseBmp, mip: true });
const tFlow = texture(0, 0, { src: flowBmp });
const tPot = texture(0, 0, { src: potBmp });
const emptyVao = gl.createVertexArray();

const PW = 128, PH = reduced ? 32 : coarse ? 64 : 128; // particles: 4k / 8k / 16k
const NP = PW * PH;
const TS = coarse && !reduced ? 1.5 : 2; // running-water texture: texels per world px
let sim = null;
if (floatOK) {
  const mk = () => texture(PW, PH, { internal: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT, filter: gl.NEAREST });
  const A = [mk(), mk()], B = [mk(), mk()];
  const trail = texture(WW * TS, WH * TS, { internal: gl.R16F, format: gl.RED, type: gl.HALF_FLOAT, mip: false });
  gl.bindTexture(gl.TEXTURE_2D, trail); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.generateMipmap(gl.TEXTURE_2D);
  const wet = texture(WW >> 1, WH >> 1, { internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT });
  sim = { A, B, i: 0, f: [fbo(A[0], B[0]), fbo(A[1], B[1])], trail, fTrail: fbo(trail), wet, fWet: fbo(wet) };
  if (!sim.f[0] || !sim.fTrail || !sim.fWet) sim = null;
}
if (!sim) { // still let it rain visually, just no ground water
  const wet = texture(WW >> 1, WH >> 1); const trail = texture(4, 4);
  sim = { none: true, wet, fWet: fbo(wet), trail };
}

const P = {
  sim: program(SH.FULL_VS, SH.SIM_FS),
  pts: program(SH.PTS_VS, SH.PTS_FS),
  fade: program(SH.FULL_VS, SH.FADE_FS),
  splat: program(SH.FULL_VS, SH.SPLAT_FS),
  view: program(SH.FULL_VS, SH.VIEW_FS),
  sprite: program(SH.SPRITE_VS, SH.SPRITE_FS),
  fx: program(SH.FX_VS, SH.FX_FS),
  sky: program(SH.FULL_VS, SH.SKY_FS),
};
// bake the noise texture once (paper grain, washes, cloud shadows)
const tNoise = texture(512, 512, { mip: false });
{
  const f = fbo(tNoise); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, 512, 512);
  const pg = program(SH.FULL_VS, SH.NOISEGEN_FS); gl.useProgram(pg.p); gl.bindVertexArray(emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, tNoise);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.generateMipmap(gl.TEXTURE_2D);
}

// cloud sprite (painted procedurally): a summer cumulus — crisp sunlit lobes, lilac crescents, flat belly
function paintCloud(dark) {
  const W = 512, H = 300, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  let sd = dark ? 11 : 5; const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  const base = H * 0.78, puffs = [];
  const tower = [[0.5, 0.0, 74], [0.36, 0.22, 56], [0.63, 0.16, 60], [0.45, 0.42, 58], [0.27, 0.5, 44], [0.72, 0.45, 50], [0.58, 0.55, 54]];
  for (const [t, h, rad] of tower) puffs.push([W * (t + (r() - 0.5) * 0.04), base - 175 * (1 - h) + 30 - r() * 10, rad * (0.9 + r() * 0.2)]);
  for (let i = 0; i < 6; i++) { // skirts and front lobes
    const t = 0.18 + 0.64 * (i / 5) + (r() - 0.5) * 0.05, hump = Math.sin(t * Math.PI);
    const rad = 20 + hump * 34 + r() * 12;
    puffs.push([W * t, base - rad * 0.5 - hump * 22 - r() * 10, rad]);
  }
  puffs.sort((p, q) => p[1] - q[1]);
  const top = Math.min(...puffs.map((p) => p[1] - p[2]));
  const body = g.createLinearGradient(0, top, 0, base);
  body.addColorStop(0, '#ffffff'); body.addColorStop(0.5, '#fdfcff');
  body.addColorStop(0.8, dark ? '#d2cfee' : '#e8e6f7'); body.addColorStop(1, dark ? '#a9a6d8' : '#cdc9ec');
  const rimC = dark ? '120,116,190' : '150,144,210';
  for (const [x, y, rad] of puffs) { // back to front: each lobe repaints its body, then a soft lilac rim low-right
    g.fillStyle = body; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
    const rg = g.createRadialGradient(x - rad * 0.32, y - rad * 0.4, rad * 0.55, x - rad * 0.12, y - rad * 0.15, rad * 1.1);
    rg.addColorStop(0, `rgba(${rimC},0)`); rg.addColorStop(1, `rgba(${rimC},${dark ? 0.32 : 0.2})`);
    g.save(); g.beginPath(); g.arc(x, y, rad, 0, 7); g.clip(); g.fillStyle = rg; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    const hl = g.createRadialGradient(x - rad * 0.35, y - rad * 0.5, 0, x - rad * 0.35, y - rad * 0.5, rad * 0.6);
    hl.addColorStop(0, 'rgba(255,255,255,0.9)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = hl; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); g.restore();
  }
  g.globalCompositeOperation = 'destination-out'; g.fillRect(0, base, W, H);
  g.globalCompositeOperation = 'source-atop';
  const belly = g.createLinearGradient(0, base - 46, 0, base);
  belly.addColorStop(0, 'rgba(150,146,210,0)'); belly.addColorStop(1, dark ? 'rgba(118,116,180,0.9)' : 'rgba(176,170,226,0.75)');
  g.fillStyle = belly; g.fillRect(0, base - 46, W, 46);
  g.globalCompositeOperation = 'source-over';
  const out = document.createElement('canvas'); out.width = W; out.height = H; const o = out.getContext('2d');
  o.filter = 'blur(1.1px)'; o.drawImage(c, 0, 0);
  return out;
}
const cloudDark = paintCloud(true), cloudWhite = paintCloud(false);
const tCloud = texture(0, 0, { src: cloudDark, premul: true });
const tCloudW = texture(0, 0, { src: cloudWhite, premul: true });
// fair-weather cumulus drifting over the valley (world px), with their shadows on the meadows
const puffs = [
  { x: 0.16, y: 0.10, k: 1.0 }, { x: 0.86, y: 0.56, k: 0.8 }, { x: 0.40, y: 0.99, k: 0.9 },
].map((p) => ({ x: p.x * 900, y: p.y * 732, k: p.k }));
const puffU = new Float32Array(12);

// dynamic buffers
const spriteBuf = gl.createBuffer(), spriteVao = gl.createVertexArray(), spriteData = new Float32Array(24);
gl.bindVertexArray(spriteVao); gl.bindBuffer(gl.ARRAY_BUFFER, spriteBuf); gl.bufferData(gl.ARRAY_BUFFER, spriteData.byteLength, gl.DYNAMIC_DRAW);
gl.enableVertexAttribArray(gl.getAttribLocation(P.sprite.p, 'a')); gl.vertexAttribPointer(gl.getAttribLocation(P.sprite.p, 'a'), 4, gl.FLOAT, false, 16, 0);
const FXMAX = 900 * 6, fxBuf = gl.createBuffer(), fxVao = gl.createVertexArray(), fxData = new Float32Array(FXMAX * 8);
gl.bindVertexArray(fxVao); gl.bindBuffer(gl.ARRAY_BUFFER, fxBuf); gl.bufferData(gl.ARRAY_BUFFER, fxData.byteLength, gl.DYNAMIC_DRAW);
{ const la = gl.getAttribLocation(P.fx.p, 'a'), lc = gl.getAttribLocation(P.fx.p, 'c');
  gl.enableVertexAttribArray(la); gl.vertexAttribPointer(la, 4, gl.FLOAT, false, 32, 0);
  gl.enableVertexAttribArray(lc); gl.vertexAttribPointer(lc, 4, gl.FLOAT, false, 32, 16); }
gl.bindVertexArray(null);

// ---------------------------------------------------------------- view
const view = { cx: 0, cy: 0, s: 1, minS: 0.5, maxS: 9 };
let VW = 1, VH = 1; // device px
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  const w = innerWidth, h = innerHeight;
  VW = Math.round(w * DPR); VH = Math.round(h * DPR);
  canvas.width = VW; canvas.height = VH; labCanvas.width = VW; labCanvas.height = VH;
  const fit = Math.min(VW / 860, VH / 700);
  view.minS = fit * 0.85; view.maxS = 9 * DPR / 2 + 3;
  labelsDirty = true; wake();
}
function initialView() {
  const w = innerWidth, h = innerHeight;
  if (w / h < 0.9) { // portrait phone: the heart of the valley, Cadí below, Puigmal/Carlit above
    const [px, py] = toWorld(1.856, 42.412);
    view.cx = px; view.cy = py; view.s = (VW / 430);
  } else {
    view.cx = WW * 0.5 + 6; view.cy = WH * 0.5 + 6; view.s = Math.min(VW / 860, VH / 690);
  }
  clampView();
  // place the fair-weather clouds where the first view can enjoy them
  const P3 = [[-70, 92, 1.0], [150, 470, 0.78], [-330, 600, 0.9]];
  P3.forEach(([dx, y, k], i) => { puffs[i].x = view.cx + dx; puffs[i].y = y; puffs[i].k = k; });
}
function clampView() {
  view.s = Math.max(view.minS, Math.min(view.maxS, view.s));
  const hw = VW / 2 / view.s, hh = VH / 2 / view.s, m = 40;
  const lo = (a, b) => (a > b ? (a + b) / 2 : null);
  const cxMin = hw - m, cxMax = WW - hw + m, cyMin = hh - m, cyMax = WH - hh + m;
  view.cx = lo(cxMin, cxMax) ?? Math.max(cxMin, Math.min(cxMax, view.cx));
  view.cy = lo(cyMin, cyMax) ?? Math.max(cyMin, Math.min(cyMax, view.cy));
  labelsDirty = true;
}
const screenToWorld = (sx, sy) => [view.cx + (sx * DPR - VW / 2) / view.s, view.cy + (sy * DPR - VH / 2) / view.s];
const worldToScreen = (wx, wy) => [((wx - view.cx) * view.s + VW / 2) / DPR, ((wy - view.cy) * view.s + VH / 2) / DPR];

// ---------------------------------------------------------------- places & labels
const places = placesJson.features
  .filter((f) => ['town', 'village', 'hamlet'].includes(f.properties.kind))
  .map((f) => {
    const p = f.properties; const [x, y] = toWorld(...f.geometry.coordinates);
    const alt = p.altitude ?? altJson[p.name] ?? 0;
    const desc = (p.description || '').split(/(?<=\.)\s/)[0];
    return { name: p.name, pr: p.priority, x, y, alt, desc };
  })
  .sort((a, b) => b.pr - a.pr);
// geographic labels so the valley reads at a glance
const geo = [
  { name: 'Serra del Cadí', at: toWorld(1.748, 42.311), kind: 'range' },
  { name: 'Moixeró', at: toWorld(1.872, 42.326), kind: 'range' },
  { name: 'Puigmal', at: toWorld(2.1167, 42.3833), kind: 'peak', alt: 2910 },
  { name: 'Carlit', at: toWorld(1.9311, 42.5714), kind: 'peak', alt: 2921 },
  { name: 'Segre', at: toWorld(1.815, 42.392), kind: 'river' },
  { name: 'Estany de Lanós', at: toWorld(1.92, 42.597), kind: 'lake', minS: 1.6 },
];
for (const g of geo) {
  if (g.kind !== 'river') continue;
  let [x, y] = g.at; let sx = 0, sy = 0;
  for (let k = 0; k < 9; k++) { // follow the stream a little to orient the letters
    const i = (Math.round(y) * WW + Math.round(x)) * 4; const dx = flowCPU[i] / 127.5 - 1, dy = flowCPU[i + 1] / 127.5 - 1;
    sx += dx; sy += dy; x += dx * 2; y += dy * 2;
  }
  let a = Math.atan2(sy, sx); if (Math.cos(a) < 0) a += Math.PI; g.angle = a;
}
let labelsDirty = true, labelBoxes = [], lastLabelT = 0;
const FONT = '"Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",Georgia,serif';
function drawLabels() {
  labelsDirty = false; lastLabelT = now;
  lab.setTransform(1, 0, 0, 1, 0, 0); lab.clearRect(0, 0, VW, VH);
  lab.setTransform(DPR, 0, 0, DPR, 0, 0);
  const boxes = [[0, 0, innerWidth, 66], [innerWidth / 2 - 150, innerHeight - 76, innerWidth / 2 + 150, innerHeight]]; labelBoxes = [];
  { const gr = $('gauge').getBoundingClientRect(); if ($('gauge').classList.contains('on')) boxes.push([gr.left, gr.top, gr.right, gr.bottom]); }
  const zoom = view.s / DPR; // css px per world px
  const hit = (b) => boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
  lab.textBaseline = 'middle'; lab.lineJoin = 'round';
  lab.letterSpacing = '0px';
  for (const p of places) {
    const need = p.pr >= 4 ? 0 : p.pr === 3 ? 0 : p.pr === 2 ? 0.75 : 2.3;
    if (zoom < need) continue;
    const [sx, sy] = worldToScreen(p.x, p.y);
    if (sx < -60 || sy < -20 || sx > innerWidth + 60 || sy > innerHeight + 20) continue;
    const size = p.pr >= 4 ? 19 : p.pr === 3 ? 16 : p.pr === 2 ? 13.5 : 12;
    lab.font = `${p.pr >= 3 ? '600 ' : ''}${size}px ${FONT}`;
    const w = lab.measureText(p.name).width;
    const ty = sy - 7 - size * 0.5 - Math.min(6, zoom * 2);
    const b = [sx - w / 2 - 3, ty - size * 0.6, sx + w / 2 + 3, ty + size * 0.6];
    if (hit(b)) continue;
    boxes.push(b); labelBoxes.push({ p, b });
    lab.textAlign = 'center';
    lab.strokeStyle = 'rgba(251,247,236,.35)'; lab.lineWidth = p.pr >= 3 ? 7 : 6; lab.strokeText(p.name, sx, ty);
    lab.strokeStyle = 'rgba(251,247,236,.85)'; lab.lineWidth = p.pr >= 3 ? 3.4 : 2.8; lab.strokeText(p.name, sx, ty);
    lab.fillStyle = p.pr >= 3 ? '#33356a' : '#3f4275'; lab.fillText(p.name, sx, ty);
    // tiny painted pin
    lab.fillStyle = 'rgba(251,247,236,.9)'; lab.beginPath(); lab.arc(sx, sy, p.pr >= 3 ? 3.4 : 2.6, 0, 7); lab.fill();
    lab.fillStyle = '#c4523c'; lab.beginPath(); lab.arc(sx, sy, p.pr >= 3 ? 2.2 : 1.6, 0, 7); lab.fill();
  }
  // geography (soft, spaced), only where it does not hide a village
  for (const g of geo) {
    if (g.minS && zoom < g.minS / 2 * 1.0) continue;
    const [sx, sy] = worldToScreen(...g.at);
    if (sx < -80 || sy < -30 || sx > innerWidth + 80 || sy > innerHeight + 30) continue;
    const gb = [sx - 60, sy - 12, sx + 60, sy + 12];
    if (g.kind !== 'range' && hit(gb)) continue;
    lab.save(); lab.translate(sx, sy);
    if (g.kind === 'range') {
      lab.font = `italic 600 ${zoom > 1.6 ? 15 : 13}px ${FONT}`; lab.letterSpacing = '0.32em';
      const w = lab.measureText(g.name.toUpperCase()).width;
      const nx = Math.max(w / 2 + 10, Math.min(innerWidth - w / 2 - 10, sx)); // a long range: keep its name on screen
      lab.translate(nx - sx, 0);
      lab.textAlign = 'center'; lab.strokeStyle = 'rgba(250,246,234,.75)'; lab.lineWidth = 3.5; lab.strokeText(g.name.toUpperCase(), 0, 0);
      lab.fillStyle = '#5b5591'; lab.fillText(g.name.toUpperCase(), 0, 0);
      boxes.push([nx - w / 2, sy - 9, nx + w / 2, sy + 9]);
    } else if (g.kind === 'peak') {
      lab.font = `italic 600 13.5px ${FONT}`; lab.letterSpacing = '0.04em'; lab.textAlign = 'left';
      lab.fillStyle = '#5b5591'; lab.beginPath(); lab.moveTo(-5, 4); lab.lineTo(0, -4.5); lab.lineTo(5, 4); lab.closePath();
      lab.strokeStyle = 'rgba(250,246,234,.9)'; lab.lineWidth = 3; lab.stroke(); lab.fill();
      const t = `${g.name}`, t2 = `${g.alt.toLocaleString('ca')} m`;
      lab.strokeText(t, 9, -1); lab.fillText(t, 9, -1);
      lab.font = `11px ${FONT}`; lab.fillStyle = '#6b6aa0'; lab.strokeText(t2, 9, 12); lab.fillText(t2, 9, 12);
      boxes.push([sx - 6, sy - 9, sx + 80, sy + 18]);
    } else if (g.kind === 'river' || g.kind === 'lake') {
      lab.rotate(g.angle || 0);
      lab.font = `italic ${g.kind === 'river' ? 16 : 12.5}px ${FONT}`; lab.letterSpacing = g.kind === 'river' ? '0.35em' : '0.05em';
      lab.textAlign = 'center';
      lab.strokeStyle = 'rgba(248,246,236,.8)'; lab.lineWidth = 3; lab.strokeText(g.name, 0, g.kind === 'river' ? -9 : 0);
      lab.fillStyle = '#2c6fae'; lab.fillText(g.name, 0, g.kind === 'river' ? -9 : 0);
      boxes.push([sx - 40, sy - 18, sx + 40, sy + 4]);
    }
    lab.restore();
  }
  lab.letterSpacing = '0px';
  // the clouds pass over the names
  lab.globalCompositeOperation = 'destination-out';
  for (const c of cloudSprites()) {
    const h = c.w * (300 / 512);
    lab.globalAlpha = Math.min(1, c.a * 1.1); lab.drawImage(c.img, c.x - c.w / 2, c.y - h * 0.45, c.w, h);
  }
  lab.globalAlpha = 1; lab.globalCompositeOperation = 'source-over';
}

// ---------------------------------------------------------------- weather state
const W8 = {
  rain: 0, target: 0, finger: null, // finger: css px
  cloudX: 0, cloudY: 0, cloudA: 0, cloudScale: 1, drift: 0,
  lastRainT: -1e9, rainSum: 0, cx: 0, cy: 0, cw: 0, // centroid (world)
  bow: 0, held: 0, bowT: -1e9, bowW: [0, 0], sun: 0, mist: 0, litres: 0, chirped: true,
};
const drops = []; const ripples = [];
let now = performance.now() / 1000, frame = 0;
const cloudFootR = () => 58; // css px radius of the shower footprint

function rainWorld() { // rain disc in world px under the finger
  const [wx, wy] = screenToWorld(W8.finger[0], W8.finger[1]);
  return [wx, wy, (cloudFootR() * DPR) / view.s];
}

// ---------------------------------------------------------------- frame
let raf = 0, lastT = performance.now() / 1000, idleAcc = 0;
function wake() { if (!raf) { lastT = performance.now() / 1000; raf = requestAnimationFrame(tick); } }
function busy() { return W8.rain > 0.001 || W8.target > 0 || now - W8.lastRainT < 75 || W8.bow > 0.002 || W8.cloudA > 0.002 || gestureActive(); }

function tick() {
  raf = 0;
  const t = performance.now() / 1000; let dt = Math.min(1 / 20, t - lastT);
  const isBusy = busy();
  if (!isBusy) {
    if (reduced) { if (labelsDirty || needDraw) { render(0); needDraw = false; } return; }
    idleAcc += t - lastT; lastT = t;
    if (idleAcc < 1 / 24) { raf = requestAnimationFrame(tick); return; }
    dt = Math.min(1 / 20, idleAcc); idleAcc = 0;
  } else { lastT = t; }
  now = t; frame++;
  step(dt);
  render(dt);
  if (!document.hidden) raf = requestAnimationFrame(tick);
}
let needDraw = true;
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });

function step(dt) {
  if (inertia) { // fling after a pan
    view.cx -= (inertia.vx * 1000 * dt * DPR) / view.s; view.cy -= (inertia.vy * 1000 * dt * DPR) / view.s; clampView();
    inertia.vx *= Math.exp(-dt * 5); inertia.vy *= Math.exp(-dt * 5);
    if (Math.hypot(inertia.vx, inertia.vy) < 0.02) inertia = null;
  }
  if (!reduced) for (const p of puffs) { p.x += dt * 3.2; if (p.x > WW + 160) p.x = -160; }
  if (now - lastLabelT > (W8.cloudA > 0.003 ? 0 : 0.25) && cloudSprites().length) labelsDirty = true;
  // rain intensity eases in/out
  const k = 1 - Math.exp(-dt * (W8.target > W8.rain ? 5 : 3));
  W8.rain += (W8.target - W8.rain) * k; if (W8.rain < 0.002 && !W8.target) W8.rain = 0;
  if (W8.finger) {
    const [fx, fy] = W8.finger;
    const tx = fx, ty = fy - 74; // the cloud floats above its footprint
    const kk = 1 - Math.exp(-dt * 10);
    W8.cloudX += (tx - W8.cloudX) * kk; W8.cloudY += (ty - W8.cloudY) * kk;
    W8.cloudA += (1 - W8.cloudA) * (1 - Math.exp(-dt * 6)); W8.drift = 0;
  } else if (W8.cloudA > 0) {
    W8.drift += dt; W8.cloudX += dt * 70 * Math.min(1, W8.drift); W8.cloudY -= dt * 26 * Math.min(1, W8.drift);
    if (W8.drift > 1.0) W8.cloudA = Math.max(0, W8.cloudA - dt * 0.45);
  }
  if (W8.rain > 0.01 && W8.finger) {
    W8.lastRainT = now;
    const [wx, wy, wr] = rainWorld();
    const wgt = W8.rain * dt;
    W8.cx = (W8.cx * W8.cw + wx * wgt) / (W8.cw + wgt); W8.cy = (W8.cy * W8.cw + wy * wgt) / (W8.cw + wgt); W8.cw += wgt;
    W8.rainSum += wgt;
    // litres: footprint area (m²) × 0.6 mm/s of a heavy summer shower
    const area = Math.PI * (wr * 60) * (wr * 60 * 0.85);
    W8.litres += area * 0.6 * W8.rain * dt;
    W8.sun = Math.max(0, W8.sun - dt * 1.2); W8.mist = Math.max(0, W8.mist - dt); W8.held += dt;
    W8.chirped = false;
  }
  const since = now - W8.lastRainT;
  // after the shower: sun, rainbow, mist
  if (!W8.finger && since > 2.2 && W8.rainSum > 0.9) { W8.bowT = now; W8.bowW = [W8.cx, W8.cy]; W8.rainSum = 0; W8.cw = 0; }
  const bowAge = now - W8.bowT;
  if (!W8.finger) W8.held = 0;
  let bowTarget = !W8.target && bowAge < 16 ? Math.min(1, bowAge / 2.5) * (bowAge > 11 ? Math.max(0, 1 - (bowAge - 11) / 5) : 1) : 0;
  if (W8.finger && W8.held > 2.5) { // the sun peeks through: a bow begins to form while it still pours
    bowTarget = Math.max(bowTarget, Math.min(0.5, ((W8.held - 2.5) / 3) * 0.5)); W8.bowW = [W8.cx, W8.cy];
  }
  W8.bow += (bowTarget - W8.bow) * (1 - Math.exp(-dt * 2));
  const sunT = !W8.target && since > 1.8 && since < 40 ? Math.min(1, (since - 1.8) / 2) * (since > 26 ? Math.max(0, 1 - (since - 26) / 14) : 1) : 0;
  W8.sun += (sunT - W8.sun) * (1 - Math.exp(-dt * 1.5));
  const mistT = !W8.target && since > 2 && since < 30 ? Math.min(1, (since - 2) / 3) * (since > 14 ? Math.max(0, 1 - (since - 14) / 16) : 1) : 0;
  W8.mist += (mistT - W8.mist) * (1 - Math.exp(-dt * 1.2));
  if (!W8.chirped && W8.bow > 0.4) { W8.chirped = true; sound.chirp(); setTimeout(() => sound.chirp(), 1400); }

  // raindrops (screen space, css px)
  if (W8.rain > 0.02 && W8.finger) {
    const n = Math.min(40, (reduced ? 90 : 380) * W8.rain * dt * (1 + Math.random()));
    for (let i = 0; i < n; i++) {
      if (drops.length > 380) break;
      const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * cloudFootR();
      const gx = W8.finger[0] + Math.cos(a) * rr, gy = W8.finger[1] + Math.sin(a) * rr * 0.6;
      const sy = W8.cloudY + 18 + Math.random() * 10;
      drops.push({ x: gx + (gy - sy) * 0.12, y: sy, gx, gy, v: 480 + Math.random() * 200, len: 13 + Math.random() * 12 });
    }
  }
  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i]; const ny = d.y + d.v * dt;
    d.x += (d.gx - d.x) * Math.min(1, (d.v * dt) / Math.max(1, d.gy - d.y));
    d.y = ny;
    if (d.y >= d.gy) {
      if (ripples.length < 70 && Math.random() < 0.5) ripples.push({ x: d.gx, y: d.gy, t: 0, s: 0.7 + Math.random() * 0.6 });
      if (Math.random() < 0.08) sound.drip(0.5 + W8.rain * 0.5);
      drops[i] = drops[drops.length - 1]; drops.pop();
    }
  }
  for (let i = ripples.length - 1; i >= 0; i--) { const r = ripples[i]; r.t += dt; if (r.t > 0.6) { ripples[i] = ripples[ripples.length - 1]; ripples.pop(); } }
  sound.update(W8.rain, Math.max(0, Math.min(1, 1 - since / 30)) * (W8.cw > 0 || since < 30 ? 1 : 0));
  updateGauge();
}

function render(dt) {
  const s = sim;
  const active = now - W8.lastRainT < 75 || W8.rain > 0;
  gl.disable(gl.DEPTH_TEST);
  if (!s.none && active && dt > 0) {
    // 1) particles
    const src = s.i, dst = 1 - s.i;
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.f[dst]); gl.viewport(0, 0, PW, PH); gl.disable(gl.BLEND);
    gl.useProgram(P.sim.p); gl.bindVertexArray(emptyVao);
    bindTex(0, s.A[src]); bindTex(1, s.B[src]); bindTex(2, tFlow); bindTex(3, tPot);
    const u = P.sim.u;
    gl.uniform1i(u.u_s0, 0); gl.uniform1i(u.u_s1, 1); gl.uniform1i(u.u_flow, 2); gl.uniform1i(u.u_pot, 3);
    gl.uniform2f(u.u_world, WW, WH); gl.uniform1f(u.u_dt, dt); gl.uniform1ui(u.u_frame, frame);
    const raining = W8.rain > 0.01 && W8.finger;
    const rw = raining ? rainWorld() : [0, 0, 1];
    const areaK = Math.max(0.06, Math.min(1.6, (rw[2] / 64) ** 2)); // same rain per km² at any zoom
    gl.uniform1f(u.u_rain, raining ? W8.rain : 0); gl.uniform1f(u.u_spawn, (reduced ? 0.25 : 0.35) * areaK);
    gl.uniform3f(u.u_cloud, rw[0], rw[1], rw[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    s.i = dst;
    // 2) trail: fade then splat particles
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.fTrail); gl.viewport(0, 0, Math.round(WW * TS), Math.round(WH * TS));
    gl.enable(gl.BLEND); gl.blendFunc(gl.ZERO, gl.CONSTANT_COLOR);
    const fT = Math.exp(-dt / 0.9); gl.blendColor(fT, fT, fT, fT);
    gl.useProgram(P.fade.p); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.blendFunc(gl.ONE, gl.ONE);
    drawPoints(1.4 * TS, [0.1 * TS * dt * 60, 0, 0, 0]);
    gl.bindTexture(gl.TEXTURE_2D, s.trail); gl.generateMipmap(gl.TEXTURE_2D);
  }
  if (active && dt > 0) {
    // 3) wetness: dry out, rain splat, water paths moisten
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.fWet); gl.viewport(0, 0, WW >> 1, WH >> 1);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ZERO, gl.CONSTANT_COLOR);
    gl.blendColor(Math.pow(0.5, dt / 9), Math.pow(0.5, dt / 70), Math.pow(0.5, dt / 6), 1);
    gl.useProgram(P.fade.p); gl.bindVertexArray(emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.blendFunc(gl.ONE, gl.ONE);
    if (W8.rain > 0.01 && W8.finger) {
      const [wx, wy, wr] = rainWorld();
      gl.useProgram(P.splat.p);
      gl.uniform2f(P.splat.u.u_world, WW, WH); gl.uniform3f(P.splat.u.u_cloud, wx, wy, wr);
      const a = W8.rain * dt;
      gl.uniform4f(P.splat.u.u_amt, a * 1.1, a * 1.1, a, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (!s.none) drawPoints(1.5, [0.012 * dt * 60, 0.012 * dt * 60, 0, 0]);
  }
  // 4) the painted view
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, VW, VH); gl.disable(gl.BLEND);
  gl.useProgram(P.view.p); gl.bindVertexArray(emptyVao);
  bindTex(0, tBase); bindTex(1, tFlow); bindTex(2, s.trail); bindTex(3, s.wet); bindTex(4, tPot); bindTex(5, tNoise);
  const v = P.view.u;
  gl.uniform1i(v.u_base, 0); gl.uniform1i(v.u_flow, 1); gl.uniform1i(v.u_trail, 2); gl.uniform1i(v.u_wet, 3); gl.uniform1i(v.u_pot, 4); gl.uniform1i(v.u_noise, 5);
  gl.uniform2f(v.u_world, WW, WH); gl.uniform2f(v.u_res, VW, VH); gl.uniform2f(v.u_center, view.cx, view.cy);
  gl.uniform1f(v.u_scale, view.s); gl.uniform1f(v.u_time, reduced ? 0 : now % 1000);
  const cw = W8.finger ? rainWorld() : (() => { const [x, y] = screenToWorld(W8.cloudX, W8.cloudY + 74); return [x, y, (cloudFootR() * DPR) / view.s]; })();
  gl.uniform3f(v.u_cloud, cw[0], cw[1], cw[2]);
  gl.uniform1f(v.u_cloudA, W8.cloudA * (0.35 + 0.65 * Math.max(W8.rain, W8.finger ? 0.3 : 0)));
  gl.uniform1f(v.u_rain, W8.rain); gl.uniform1f(v.u_sun, W8.sun); gl.uniform1f(v.u_mist, W8.mist);
  gl.uniform1f(v.u_shadows, reduced ? 0.6 : 1);
  { const pa = puffAlpha(); puffs.forEach((p, k) => { puffU[k * 4] = p.x + 34 * p.k; puffU[k * 4 + 1] = p.y + 30 * p.k + 30; puffU[k * 4 + 2] = 62 * p.k; puffU[k * 4 + 3] = pa * 0.8; }); }
  gl.uniform4fv(v['u_puff[0]'], puffU);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  // 5) rain streaks + ripples
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  let n = 0;
  const put = (x, y, lx, ly, r, g, b, a) => { const o = n * 8; fxData[o] = x * DPR; fxData[o + 1] = VH - y * DPR; fxData[o + 2] = lx; fxData[o + 3] = ly; fxData[o + 4] = r; fxData[o + 5] = g; fxData[o + 6] = b; fxData[o + 7] = a; n++; };
  for (const r of ripples) {
    if (n + 6 > FXMAX) break;
    const k = r.t / 0.6, rad = (2 + 9 * k) * r.s, a = (1 - k) * 0.5;
    const x0 = r.x - rad, x1 = r.x + rad, y0 = r.y - rad * 0.55, y1 = r.y + rad * 0.55;
    put(x0, y0, -1, -1, 0.9, 0.95, 1, a); put(x1, y0, 1, -1, 0.9, 0.95, 1, a); put(x1, y1, 1, 1, 0.9, 0.95, 1, a);
    put(x0, y0, -1, -1, 0.9, 0.95, 1, a); put(x1, y1, 1, 1, 0.9, 0.95, 1, a); put(x0, y1, -1, 1, 0.9, 0.95, 1, a);
  }
  if (W8.cloudA > 0.01 && W8.rain > 0.01) { // the grey-blue veil of falling rain under the cloud
    const top = W8.cloudY + 22, bot = (W8.finger ? W8.finger[1] : W8.cloudY + 74) + 18, hw = cloudFootR() * 1.15;
    const cx = W8.cloudX, a = W8.rain * W8.cloudA * 0.32, col = [0.55, 0.58, 0.82];
    put(cx - hw, top, 20, 0, ...col, a); put(cx + hw, top, 22, 0, ...col, a); put(cx + hw * 0.95, bot, 22, 1, ...col, a);
    put(cx - hw, top, 20, 0, ...col, a); put(cx + hw * 0.95, bot, 22, 1, ...col, a); put(cx - hw * 0.95, bot, 20, 1, ...col, a);
  }
  for (const d of drops) {
    if (n + 6 > FXMAX) break;
    const dx = -(d.gx - d.x) / Math.max(1, d.gy - d.y) * d.len, w = 0.9;
    const xa = d.x, ya = d.y, xb = d.x + dx, yb = d.y - d.len;
    const c = [0.86, 0.91, 1.0, 0.8];
    put(xa - w, ya, 6, 0, ...c); put(xa + w, ya, 6, 1, ...c); put(xb + w, yb, 6, 1, c[0], c[1], c[2], 0);
    put(xa - w, ya, 6, 0, ...c); put(xb + w, yb, 6, 1, c[0], c[1], c[2], 0); put(xb - w, yb, 6, 0, c[0], c[1], c[2], 0);
  }
  if (n) {
    gl.useProgram(P.fx.p); gl.uniform2f(P.fx.u.u_res, VW, VH);
    gl.bindVertexArray(fxVao); gl.bindBuffer(gl.ARRAY_BUFFER, fxBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, fxData, 0, n * 8);
    gl.drawArrays(gl.TRIANGLES, 0, n);
  }
  // 6) rainbow + sunbeams
  if (W8.bow > 0.002 || W8.sun > 0.002) {
    gl.useProgram(P.sky.p); gl.bindVertexArray(emptyVao);
    const [bx, by] = worldToScreen(W8.bowW[0], W8.bowW[1]);
    const R = Math.min(innerWidth, innerHeight) * (innerWidth > 760 ? 0.33 : 0.42) * DPR;
    gl.uniform2f(P.sky.u.u_res, VW, VH); gl.uniform3f(P.sky.u.u_bow, bx * DPR, VH - by * DPR - R * 0.12, R);
    gl.uniform1f(P.sky.u.u_bowA, W8.bow); gl.uniform1f(P.sky.u.u_sun, W8.sun); gl.uniform1f(P.sky.u.u_time, now % 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  // 7) clouds: the drifting cumulus, then the shower's own cloud
  for (const c of cloudSprites()) drawSprite(c.tex, c.x * DPR, VH - c.y * DPR, c.w * DPR, c.a);
  gl.disable(gl.BLEND); gl.bindVertexArray(null);
  if (labelsDirty) drawLabels();
  if (!document.documentElement.dataset.ready) requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; });
}
function cloudSprites() { // css-px rectangles of every cloud on screen (also used to clear labels beneath)
  const out = [];
  const pa = puffAlpha();
  if (pa > 0.01) for (const p of puffs) {
    const [x, y] = worldToScreen(p.x, p.y); const w = 165 * p.k * view.s / DPR;
    if (x < -w || x > innerWidth + w || y < -w || y > innerHeight + w) continue;
    out.push({ x, y, w, a: pa, tex: tCloudW, img: cloudWhite });
  }
  if (W8.cloudA > 0.003) out.push({ x: W8.cloudX, y: W8.cloudY, w: 200 * (coarse ? 0.92 : 1.1), a: W8.cloudA, tex: W8.rain > 0.1 ? tCloud : tCloudW, img: W8.rain > 0.1 ? cloudDark : cloudWhite });
  return out;
}
function puffAlpha() { const z = view.s / DPR; return 0.95 * Math.max(0, Math.min(1, (2.4 - z) / 1.0)); }
function drawSprite(tex, cx, cy, sw, a) {
  const sh = sw * (300 / 512);
  const x0 = cx - sw / 2, x1 = cx + sw / 2, y0 = cy - sh * 0.55, y1 = cy + sh * 0.45;
  spriteData.set([x0, y0, 0, 1, x1, y0, 1, 1, x1, y1, 1, 0, x0, y0, 0, 1, x1, y1, 1, 0, x0, y1, 0, 0]);
  gl.useProgram(P.sprite.p); gl.uniform2f(P.sprite.u.u_res, VW, VH);
  gl.bindVertexArray(spriteVao); gl.bindBuffer(gl.ARRAY_BUFFER, spriteBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, spriteData);
  bindTex(0, tex); gl.uniform1i(P.sprite.u.u_tex, 0); gl.uniform1f(P.sprite.u.u_a, a);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
}
function drawPoints(size, amt) {
  gl.useProgram(P.pts.p); gl.bindVertexArray(emptyVao);
  bindTex(0, sim.A[sim.i]); bindTex(1, sim.B[sim.i]);
  gl.uniform1i(P.pts.u.u_s0, 0); gl.uniform1i(P.pts.u.u_s1, 1); gl.uniform2f(P.pts.u.u_world, WW, WH);
  gl.uniform1i(P.pts.u.u_pw, PW); gl.uniform1f(P.pts.u.u_size, size); gl.uniform4f(P.pts.u.u_amt, ...amt);
  gl.drawArrays(gl.POINTS, 0, NP);
}

// ---------------------------------------------------------------- gauge
const litresEl = $('litres'), gaugeEl = $('gauge'), gbar = $('gbar');
let lastGauge = 0, shownL = -1;
function updateGauge() {
  if (now - lastGauge < 0.1) return; lastGauge = now;
  const L = Math.round(W8.litres);
  if (L !== shownL) {
    shownL = L;
    litresEl.textContent = L >= 1e6 ? `${(L / 1e6).toLocaleString('ca', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} milions` : L.toLocaleString('ca');
    gaugeEl.classList.toggle('on', L > 0);
  }
  gbar.style.transform = `scaleX(${W8.rain.toFixed(2)})`;
}

// ---------------------------------------------------------------- interaction
let mode = 'rain';
const pointers = new Map();
let gesture = null; // {kind:'pan'|'pinch'|'rain', ...}
let tapInfo = null, inertia = null;
function gestureActive() { return pointers.size > 0 || !!inertia; }
function setMode(m) {
  mode = m; $('m-rain').setAttribute('aria-pressed', m === 'rain'); $('m-move').setAttribute('aria-pressed', m === 'move');
  document.body.classList.toggle('move', m === 'move');
  $('hint').textContent = m === 'rain' ? HINT_RAIN : 'Arrossega per moure · toca un poble';
  $('hint').classList.remove('gone'); clearTimeout(hintT); hintT = setTimeout(() => $('hint').classList.add('gone'), 3200);
}
let hintT = 0;
const HINT_RAIN = coarse ? 'Mantén el dit per fer ploure · dos dits per moure' : 'Mantén premut per fer ploure · roda per apropar';
$('hint').textContent = HINT_RAIN;
$('m-rain').onclick = () => setMode('rain');
$('m-move').onclick = () => setMode('move');
$('mute').onclick = () => { const m = !sound.muted; sound.setMuted(m); $('mute').setAttribute('aria-pressed', m); };
$('card').querySelector('button').onclick = () => $('card').classList.remove('on');

function startRain(x, y) {
  W8.finger = [x, y]; W8.target = 1;
  if (W8.cloudA < 0.05) { W8.cloudX = x; W8.cloudY = y - 74; }
  $('hint').classList.add('gone');
  wake();
}
function stopRain() { W8.target = 0; W8.finger = null; }
function pinchState() {
  const [a, b] = [...pointers.values()];
  return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
}
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  sound.init();
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  inertia = null;
  if (pointers.size === 1) {
    tapInfo = { x: e.clientX, y: e.clientY, t: performance.now() };
    const panBtn = e.pointerType === 'mouse' && (e.button === 1 || e.button === 2);
    if (mode === 'move' || panBtn) gesture = { kind: 'pan', lx: e.clientX, ly: e.clientY, vx: 0, vy: 0, lt: performance.now() };
    else { gesture = { kind: 'rain' }; startRain(e.clientX, e.clientY); }
  } else if (pointers.size === 2) {
    if (gesture?.kind === 'rain') stopRain();
    tapInfo = null;
    const ps = pinchState(); const [wx, wy] = screenToWorld(ps.mx, ps.my);
    gesture = { kind: 'pinch', wx, wy, s0: view.s, d0: ps.d };
  }
  wake();
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId); if (!p) return;
  p.x = e.clientX; p.y = e.clientY;
  if (tapInfo && Math.hypot(e.clientX - tapInfo.x, e.clientY - tapInfo.y) > 8) tapInfo = null;
  if (!gesture) return;
  if (gesture.kind === 'rain') { W8.finger = [e.clientX, e.clientY]; }
  else if (gesture.kind === 'pan') {
    const t = performance.now(), dx = e.clientX - gesture.lx, dy = e.clientY - gesture.ly;
    view.cx -= (dx * DPR) / view.s; view.cy -= (dy * DPR) / view.s; clampView();
    const dtm = Math.max(1, t - gesture.lt); gesture.vx = gesture.vx * 0.6 + (dx / dtm) * 0.4; gesture.vy = gesture.vy * 0.6 + (dy / dtm) * 0.4;
    gesture.lx = e.clientX; gesture.ly = e.clientY; gesture.lt = t;
  } else if (gesture.kind === 'pinch' && pointers.size >= 2) {
    const ps = pinchState();
    view.s = gesture.s0 * (ps.d / gesture.d0); clampView();
    view.cx = gesture.wx - (ps.mx * DPR - VW / 2) / view.s; view.cy = gesture.wy - (ps.my * DPR - VH / 2) / view.s; clampView();
  }
  wake();
});
function endPointer(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  const wasTap = tapInfo && performance.now() - tapInfo.t < 330;
  if (gesture?.kind === 'rain') stopRain();
  if (wasTap) { const hitP = pick(tapInfo.x, tapInfo.y); if (hitP) { showCard(hitP); if (gesture?.kind === 'rain') { W8.target = 0; } } else $('card').classList.remove('on'); }
  tapInfo = null;
  if (pointers.size === 1) { // pinch -> continue as pan with the remaining finger
    const [q] = pointers.values(); gesture = { kind: 'pan', lx: q.x, ly: q.y, vx: 0, vy: 0, lt: performance.now() };
  } else if (pointers.size === 0) {
    if (gesture?.kind === 'pan' && Math.hypot(gesture.vx, gesture.vy) > 0.15 && !reduced) inertia = { vx: gesture.vx, vy: gesture.vy };
    gesture = null;
  }
  wake();
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const [wx, wy] = screenToWorld(e.clientX, e.clientY);
  view.s *= Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)); clampView();
  view.cx = wx - (e.clientX * DPR - VW / 2) / view.s; view.cy = wy - (e.clientY * DPR - VH / 2) / view.s; clampView();
  wake();
}, { passive: false });
function pick(x, y) {
  for (const { p, b } of labelBoxes) if (x >= b[0] - 4 && x <= b[2] + 4 && y >= b[1] - 4 && y <= b[3] + 4) return p;
  let best = null, bd = 26;
  for (const { p } of labelBoxes) { const [sx, sy] = worldToScreen(p.x, p.y); const d = Math.hypot(sx - x, sy - y); if (d < bd) { bd = d; best = p; } }
  return best;
}
function showCard(p) {
  const c = $('card');
  c.querySelector('h2').textContent = p.name;
  c.querySelector('.alt').textContent = `${Math.round(p.alt).toLocaleString('ca')} m d'altitud`;
  c.querySelector('p').textContent = p.desc;
  c.classList.add('on');
}
addEventListener('resize', () => { resize(); clampView(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') $('card').classList.remove('on'); });

// ---------------------------------------------------------------- go
resize(); initialView();
setTimeout(() => $('hint').classList.add('gone'), 6000);
// clear sim textures
if (!sim.none) {
  gl.clearColor(0, 0, 0, 0);
  for (const f of [...sim.f, sim.fTrail]) { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.clear(gl.COLOR_BUFFER_BIT); }
}
gl.bindFramebuffer(gl.FRAMEBUFFER, sim.fWet); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
gl.bindFramebuffer(gl.FRAMEBUFFER, null);
wake();

// test hooks (used for screenshots)
window.__pluja = {
  rainAt(x, y) { startRain(x, y); }, stop() { stopRain(); }, view, W8,
  setView(cx, cy, s) { view.cx = cx; view.cy = cy; view.s = s * DPR; clampView(); wake(); },
  toWorld,
};
