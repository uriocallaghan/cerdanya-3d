// Plastilina — the Cerdanya modelled in plasticine on a tabletop and filmed in stop motion.
import * as THREE from './three.module.min.js';
import { makeDetailTexture, makeClay, clayShared, rng } from './clay.js';
import * as P from './props.js';
import { makePost } from './post.js';

const EXAG = 3.0, H0 = 900, BASE = -20, UNIT = 100;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isTouch = matchMedia('(pointer: coarse)').matches;
const rand = rng(2024);
const $ = (s) => document.querySelector(s);

// ---------------------------------------------------------------- renderer
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
const DPR = Math.min(window.devicePixelRatio || 1, isTouch ? 1.6 : 2);
renderer.setPixelRatio(DPR);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
const post = makePost(renderer);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, 1, 1, 4000);

// ---------------------------------------------------------------- data
const base = './data/';
async function bitmapPixels(url) {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
  return g.getImageData(0, 0, bmp.width, bmp.height).data;
}
const [fieldPx, coverPx, SD, places] = await Promise.all([
  bitmapPixels(base + 'field.webp'), bitmapPixels(base + 'cover.webp'),
  fetch(base + 'scene.json').then((r) => r.json()), fetch('/data/places.geojson').then((r) => r.json()),
]);
const G = SD.grid, GW = G.w, GH = G.h, S = G.mpp / G.unit;
const HM = new Float32Array(GW * GH), SDF = new Float32Array(GW * GH);
for (let i = 0; i < GW * GH; i++) { HM[i] = (fieldPx[i * 4] * 256 + fieldPx[i * 4 + 1]) / 16; SDF[i] = (fieldPx[i * 4 + 2] - 128) / 6; }
const yOf = (m) => ((m - H0) / UNIT) * EXAG;
function sampleGrid(arr, x, z) {
  const gx = Math.max(0, Math.min(GW - 1.001, (x / S + G.cx - G.x0) / G.step)), gy = Math.max(0, Math.min(GH - 1.001, (z / S + G.cy - G.y0) / G.step));
  const ix = Math.floor(gx), iy = Math.floor(gy), tx = gx - ix, ty = gy - iy, i = iy * GW + ix;
  return arr[i] * (1 - tx) * (1 - ty) + arr[i + 1] * tx * (1 - ty) + arr[i + GW] * (1 - tx) * ty + arr[i + GW + 1] * tx * ty;
}
const heightAt = (x, z) => yOf(sampleGrid(HM, x, z));
const metresAt = (x, z) => sampleGrid(HM, x, z);
const sdfAt = (x, z) => sampleGrid(SDF, x, z);
function toWorld(lng, lat) {
  const n = 2 ** G.z * 256; const px = ((lng + 180) / 360) * n - G.tx0 * 256;
  const s = Math.sin((lat * Math.PI) / 180); const py = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - G.ty0 * 256;
  return [(px - G.cx) * S, (py - G.cy) * S];
}

// ---------------------------------------------------------------- clay
clayShared.uDetail.value = makeDetailTexture(512, 7);
const coverTex = (() => {
  const d = new Uint8Array(GW * GH * 4);
  for (let i = 0; i < GW * GH; i++) { d[i * 4] = coverPx[i * 4]; d[i * 4 + 1] = coverPx[i * 4 + 1]; d[i * 4 + 2] = coverPx[i * 4 + 2]; d[i * 4 + 3] = fieldPx[i * 4 + 2]; }
  const t = new THREE.DataTexture(d, GW, GH); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
})();
const C = (h) => new THREE.Color(h);

// ---------------------------------------------------------------- lights: a studio around a tabletop
const keyDir = new THREE.Vector3(-0.7, 0.5, 0.5).normalize();
const key = new THREE.DirectionalLight(0xfff0cf, 3.1);
key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.06; key.shadow.radius = 3;
key.shadow.camera.near = 1; key.shadow.camera.far = 2000;
scene.add(key, key.target);
const fill = new THREE.DirectionalLight(0xbfd0ff, 0.55); fill.position.set(0.7, 0.35, 0.6); scene.add(fill);
const rim = new THREE.DirectionalLight(0xfff2e2, 1.35); rim.position.set(0.45, 0.55, -0.7); scene.add(rim);
const hemi = new THREE.HemisphereLight(0xa9cdf2, 0xc5b07c, 1.25); scene.add(hemi);

// ---------------------------------------------------------------- the slab: terrain top
const UVs = new THREE.Vector2(1 / (S * G.step * GW), 1 / (S * G.step * GH));
const UVo = new THREE.Vector2(((G.cx - G.x0) / G.step + 0.5) / GW, ((G.cy - G.y0) / G.step + 0.5) / GH);
const terrainMat = makeClay({
  key: 'terrain', roughness: 0.55, scale: 0.075, amp: 1.1, wrap: 0.28, scatter: 0xff9c6a, rim: 0.6,
  extra: {
    uniforms: {
      uCover: { value: coverTex }, uUVs: { value: UVs }, uUVo: { value: UVo }, uEx: { value: EXAG },
      cLo: { value: C('#86c255') }, cHi: { value: C('#b4d468') }, cAlp: { value: C('#bfc46a') }, cFor: { value: C('#2c6a4c') },
      cRock: { value: C('#a796ab') }, cRock2: { value: C('#bba68c') }, cSnow: { value: C('#fbf8f1') }, cUrb: { value: C('#dcc69c') },
      cF: { value: ['#9cca55', '#b7d862', '#dcc75e', '#7fbb54', '#aed36c', '#c9d966', '#8fc35c', '#6eae4f'].map(C) },
    },
    fragHead: `
uniform sampler2D uCover; uniform vec2 uUVs, uUVo; uniform float uEx;
uniform vec3 cLo, cHi, cAlp, cFor, cRock, cRock2, cSnow, cUrb; uniform vec3 cF[8];
vec2 h22(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
float h21(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// voronoi: x = distance to the nearest border, yz = vector to own seed, w = cell hash
vec4 voro(vec2 x, out vec2 bn){
  vec2 n = floor(x), f = fract(x), mg = vec2(0.0), mr = vec2(0.0); float md = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 g = vec2(float(i), float(j)); vec2 o = h22(n + g) * 0.92 + 0.04; vec2 r = g + o - f; float d = dot(r, r); if (d < md) { md = d; mr = r; mg = g; } }
  float ed = 8.0; bn = vec2(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 g = mg + vec2(float(i), float(j)); vec2 o = h22(n + g) * 0.92 + 0.04; vec2 r = g + o - f; vec2 dr = r - mr; if (dot(dr, dr) > 1e-5) { float d = dot(0.5 * (mr + r), normalize(dr)); if (d < ed) { ed = d; bn = normalize(dr); } } }
  return vec4(ed, mr, h21(n + mg));
}
const mat2 FROT = mat2(0.8, 0.6, -0.6, 0.8);
float tSeam = 0.0, tField = 0.0, tSnow = 0.0, tSnowEdge = 0.0; vec2 tBn = vec2(0.0), tToC = vec2(0.0);
`,
    colorBody: `
{
  vec3 W = vClayW;
  float hm = W.y / uEx * 100.0 + 900.0;
  vec4 cv = texture2D(uCover, W.xz * uUVs + uUVo);
  float sdf = (cv.a * 255.0 - 128.0) / 6.0;
  if (sdf < 0.55) discard;
  float ny = clayN0.y;
  float nzA = texture2D(uDetail, W.xz * 0.011).z;
  float nzB = texture2D(uDetail, W.xz * 0.027 + 0.37).w;
  vec3 col = mix(cLo, cHi, smoothstep(1150.0, 1850.0, hm + (nzA - 0.5) * 260.0));
  col = mix(col, cAlp, smoothstep(2050.0, 2450.0, hm + (nzA - 0.5) * 300.0));
  col = mix(col, col * vec3(0.84, 1.03, 0.86), smoothstep(0.45, 0.62, nzB) * 0.55);
  // the plain: flattened patches of clay pressed side by side
  vec2 fq = FROT * W.xz; fq *= vec2(1.0 / 7.5, 1.0 / 4.6); fq += (texture2D(uDetail, W.xz * 0.019 + 0.5).zw - 0.5) * 0.55;
  vec2 bn; vec4 vr = voro(fq, bn);
  vec2 cellW = W.xz + transpose(FROT) * (vr.yz * vec2(7.5, 4.6));
  float fAt = texture2D(uCover, cellW * uUVs + uUVo).g;
  tField = step(0.42, fAt) * (1.0 - smoothstep(1330.0, 1400.0, hm));
  int ci = int(floor(vr.w * 7.999));
  vec3 fc = cF[0];
  for (int k = 1; k < 8; k++) if (k == ci) fc = cF[k];
  fc *= 0.94 + 0.12 * h21(floor(fq) + 7.0);
  col = mix(col, fc, tField);
  tSeam = (1.0 - smoothstep(0.0, 0.055, vr.x)) * tField;
  tBn = transpose(FROT) * (bn * vec2(7.5, 4.6)); tToC = transpose(FROT) * (vr.yz * vec2(7.5, 4.6));
  col *= 1.0 - 0.3 * tSeam;
  // forests: deep blue-green clay under the trees
  float fo = smoothstep(0.40, 0.56, cv.r + (nzA - 0.5) * 0.3) * (1.0 - tField * 0.7);
  col = mix(col, cFor * (0.85 + 0.3 * nzB), fo);
  // bare rock high and steep
  float rk = smoothstep(0.82, 0.66, ny + (nzA - 0.5) * 0.18) * smoothstep(1850.0, 2150.0, hm);
  rk = max(rk, smoothstep(2380.0, 2520.0, hm + (nzA - 0.5) * 300.0) * smoothstep(0.9, 0.7, ny + nzB * 0.2));
  col = mix(col, mix(cRock, cRock2, smoothstep(0.3, 0.7, nzB)), rk * (1.0 - fo));
  // villages sit on pale ochre clay
  float ur = smoothstep(0.42, 0.62, cv.b + (nzA - 0.5) * 0.25);
  col = mix(col, cUrb, ur * 0.8);
  // snow pressed on the highest peaks
  float sv = hm + (nzA - 0.5) * 240.0 + (ny - 0.75) * 260.0;
  tSnow = smoothstep(2665.0, 2680.0, sv);
  tSnowEdge = smoothstep(2645.0, 2665.0, sv) * (1.0 - tSnow);
  col = mix(col, cSnow, tSnow);
  col *= 1.0 - 0.18 * tSnowEdge;
  diffuseColor.rgb = col;
}`,
    normalBody: `
  // finger-pressed seams between field patches, each patch a soft pillow
  vec3 tb = vec3(tBn.x, 0.0, tBn.y);
  clayNW = normalize(clayNW + tb * tSeam * 0.9 - vec3(tToC.x, 0.0, tToC.y) * 0.035 * tField);
  clayNW = normalize(clayNW + clayB * tSnow * 0.6);
  // big soft thumb presses that read even in the wide shot
  { vec4 bt = texture2D(uDetail, vClayW.xz * 0.0135 + vec2(0.21, 0.67)); vec2 bb = bt.xy * 2.0 - 1.0;
    clayNW = normalize(clayNW + vec3(bb.x, 0.0, bb.y) * 0.55); }
`,
  },
});
let terrain;
{
  const pos = new Float32Array(GW * GH * 3);
  for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
    const i = gy * GW + gx; const x = (G.x0 + gx * G.step - G.cx) * S, z = (G.y0 + gy * G.step - G.cy) * S;
    pos[i * 3] = x; pos[i * 3 + 1] = yOf(HM[i]); pos[i * 3 + 2] = z;
  }
  const idx = [];
  for (let gy = 0; gy < GH - 1; gy++) for (let gx = 0; gx < GW - 1; gx++) {
    const a = gy * GW + gx, b = a + 1, c = a + GW, d = c + 1;
    if (Math.max(SDF[a], SDF[b], SDF[c], SDF[d]) < -0.5) continue;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  terrain = new THREE.Mesh(g, terrainMat); terrain.castShadow = true; terrain.receiveShadow = true; scene.add(terrain);
}

// ---------------------------------------------------------------- the slab: cut edge, layered like a cake
{
  const O = SD.outline, n = O.length; let area = 0;
  for (let i = 0; i < n; i++) { const [ax, az] = O[i], [bx, bz] = O[(i + 1) % n]; area += ax * bz - bx * az; }
  const R = 1.3, ROWS = 7, pos = [], nor = [], dep = [], uu = [], idx = []; let acc = 0;
  for (let i = 0; i <= n; i++) {
    const p = O[i % n], a = O[(i - 1 + n) % n], b = O[(i + 1) % n];
    let tx = b[0] - a[0], tz = b[1] - a[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    let nx = tz, nz = -tx; if (area < 0) { nx = -nx; nz = -nz; }
    if (sdfAt(p[0] + nx, p[1] + nz) > sdfAt(p[0] - nx, p[1] - nz)) { nx = -nx; nz = -nz; }
    if (i > 0) acc += Math.hypot(p[0] - O[(i - 1) % n][0], p[1] - O[(i - 1) % n][1]);
    const top = heightAt(p[0] - nx * R, p[1] - nz * R) + 0.06; const yc = top - R * 0.85;
    const rows = [[0, BASE, 1, 0]];
    for (let k = 0; k <= 5; k++) { const ang = (k / 5) * Math.PI / 2; rows.push([R * (1 - Math.cos(ang)), yc + (top - yc) * Math.sin(ang), Math.cos(ang), Math.sin(ang)]); }
    for (const [inw, y, cn, sn] of rows) {
      pos.push(p[0] - nx * inw, y, p[1] - nz * inw); const l = Math.hypot(cn, sn);
      nor.push((nx * cn) / l, sn / l, (nz * cn) / l); dep.push(top - y); uu.push(acc);
    }
  }
  for (let i = 0; i < n; i++) for (let r = 0; r < ROWS - 1; r++) { const a = i * ROWS + r, b = a + 1, c = a + ROWS, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aDepth', new THREE.Float32BufferAttribute(dep, 1)); g.setAttribute('aU', new THREE.Float32BufferAttribute(uu, 1)); g.setIndex(idx);
  // make sure the faces point outward
  const wallMat = makeClay({
    key: 'wall', roughness: 0.6, scale: 0.09, amp: 0.45, side: THREE.DoubleSide, scatter: 0xff8a5c,
    extra: {
      uniforms: { cL: { value: ['#dba44c', '#f1e2bf', '#c66a47', '#8a5a3e', '#e6c27c', '#b9ac80', '#b5583b', '#efd6a8'].map(C) }, cSkin: { value: C('#86c255') }, cSoil: { value: C('#6e4a34') }, uBase: { value: BASE } },
      vertexHead: 'attribute float aDepth; attribute float aU; varying float vDepth; varying float vU;',
      vertexBody: 'vDepth = aDepth; vU = aU;',
      fragHead: `uniform vec3 cL[8]; uniform vec3 cSkin, cSoil; uniform float uBase; varying float vDepth; varying float vU; float wStri = 0.0; float wLine = 0.0;`,
      colorBody: `
{
  float wob = (texture2D(uDetail, vec2(vU * 0.006, 0.31)).w - 0.5) * 0.9 + sin(vU * 0.031) * 0.35;
  float y = vClayW.y - uBase + wob;
  float band = y / 3.1; float bi = floor(band); float bf = fract(band);
  int ci = int(mod(bi * 3.0, 8.0));
  vec3 lc = cL[0]; for (int k = 1; k < 8; k++) if (k == ci) lc = cL[k];
  vec3 col = lc * (0.94 + 0.1 * clayMarbleV);
  wLine = 1.0 - smoothstep(0.0, 0.07, min(bf, 1.0 - bf));
  float d = vDepth + wob * 0.25;
  col = mix(col, cSoil, smoothstep(2.9, 2.75, d));
  col = mix(col, cSkin, smoothstep(0.95, 0.8, d));
  wLine = max(wLine * step(2.9, d), (1.0 - smoothstep(0.0, 0.08, abs(d - 2.85))) + (1.0 - smoothstep(0.0, 0.08, abs(d - 0.9))));
  col *= 1.0 - 0.32 * wLine;
  wStri = sin(vClayW.y * 9.0 + wob * 3.0);
  diffuseColor.rgb = col;
}`,
      normalBody: `clayNW = normalize(clayNW + vec3(0.0, 1.0, 0.0) * (wStri * 0.12 * step(2.9, vDepth)) );`,
    },
  });
  const wall = new THREE.Mesh(g, wallMat); wall.castShadow = true; wall.receiveShadow = true; scene.add(wall);
}

// ---------------------------------------------------------------- the studio: wooden table + painted card sky
const stage = new THREE.Group(); scene.add(stage);
function woodTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024; const g = c.getContext('2d'); const r = rng(5);
  const planks = 6; const ph = 1024 / planks;
  for (let k = 0; k < planks; k++) {
    const hue = 30 + r() * 6, lit = 52 + r() * 8;
    g.fillStyle = `hsl(${hue},48%,${lit}%)`; g.fillRect(0, k * ph, 1024, ph);
    for (let s = 0; s < 70; s++) { const y = k * ph + r() * ph; g.strokeStyle = `hsla(${hue - 6},50%,${lit - 14 - r() * 10}%,${0.08 + r() * 0.16})`; g.lineWidth = 0.6 + r() * 2.2; g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= 1024; x += 64) g.lineTo(x, y + Math.sin(x * 0.006 + s) * (2 + r() * 4)); g.stroke(); }
    g.fillStyle = 'rgba(60,35,20,.45)'; g.fillRect(0, k * ph, 1024, 2);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); t.anisotropy = 4; return t;
}
{
  const table = new THREE.Mesh(new THREE.CircleGeometry(600, 64), new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.55, color: 0xf2e3cc }));
  table.rotation.x = -Math.PI / 2; table.position.y = BASE - 0.02; table.receiveShadow = true; scene.add(table);
}
function skyCard() {
  const W = 2048, H = 1024, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); const r = rng(77);
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#2a70cc'); gr.addColorStop(0.55, '#3a8ade'); gr.addColorStop(0.78, '#62a4e8'); gr.addColorStop(0.89, '#a2caef'); gr.addColorStop(0.955, '#eee8d6'); gr.addColorStop(1, '#f8eed4');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const wrapDraw = (fn) => { for (const o of [-W, 0, W]) { g.save(); g.translate(o, 0); fn(); g.restore(); } };
  // big soft brush strokes
  for (let k = 0; k < 900; k++) {
    const x = r() * W, y = r() * H * 0.9, len = 40 + r() * 160, w = 4 + r() * 16, t = y / H;
    const col = t < 0.5 ? `hsla(${208 + r() * 12},${60 + r() * 20}%,${48 + t * 40 + r() * 10}%,${0.05 + r() * 0.08})` : `hsla(${40 + r() * 170},${30 + r() * 30}%,${78 + r() * 12}%,${0.05 + r() * 0.07})`;
    wrapDraw(() => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + len / 2, y + (r() - 0.5) * 18, x + len, y + (r() - 0.5) * 12); g.stroke(); });
  }
  // painted far hills
  const hills = (yb, amp, col, seed) => { const rr = rng(seed); const ph = [rr() * 6, rr() * 6, rr() * 6]; wrapDraw(() => { g.fillStyle = col; g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W; x += 8) { const a = (x / W) * Math.PI * 2; g.lineTo(x, yb - amp * (0.55 * Math.sin(a * 3 + ph[0]) + 0.3 * Math.sin(a * 7 + ph[1]) + 0.15 * Math.sin(a * 17 + ph[2]) + 0.5)); }
    g.lineTo(W, H); g.closePath(); g.fill(); }); };
  hills(H * 0.94, 30, 'rgba(170,186,226,0.5)', 3); hills(H * 0.97, 18, 'rgba(150,178,206,0.6)', 9); hills(H * 0.995, 10, 'rgba(136,172,156,0.7)', 13);
  // little painted clouds
  for (let k = 0; k < 16; k++) {
    const x = r() * W, y = H * (0.5 + r() * 0.3), s = 10 + r() * 20;
    wrapDraw(() => { for (let j = 0; j < 7; j++) { const bx = x + (j - 3) * s * 0.8, by = y - Math.sin((j / 6) * Math.PI) * s * 0.7, rad = s * (0.6 + Math.sin((j / 6) * Math.PI) * 0.5);
      const gg = g.createRadialGradient(bx, by - rad * 0.3, rad * 0.1, bx, by, rad); gg.addColorStop(0, 'rgba(255,255,255,0.9)'); gg.addColorStop(0.7, 'rgba(240,240,252,0.7)'); gg.addColorStop(1, 'rgba(200,196,230,0)');
      g.fillStyle = gg; g.beginPath(); g.arc(bx, by, rad, 0, 7); g.fill(); } });
  }
  // card grain
  const im = g.getImageData(0, 0, W, H), d = im.data; for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 10; d[i] += n; d[i + 1] += n; d[i + 2] += n; } g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; return t;
}
{
  // the painted card is an arc that the crew keeps behind the set, whichever way the camera looks
  const cyc = new THREE.Mesh(new THREE.CylinderGeometry(365, 365, 560, 72, 1, true, Math.PI - 1.5, 3.0), new THREE.MeshBasicMaterial({ map: skyCard(), side: THREE.BackSide, color: 0xf4f4f4 }));
  cyc.position.y = BASE + 280; stage.add(cyc);
}

// ---------------------------------------------------------------- instancing helpers
const dummy = new THREE.Object3D(), tmpC = new THREE.Color();
function instanced(geo, mat, items, set, { chunks = 1, shadow = true } = {}) {
  const out = [];
  if (!items.length) return out;
  const groups = new Map();
  if (chunks > 1) { for (const it of items) { const k = Math.floor((it.x + 260) / (520 / chunks)) + ',' + Math.floor((it.z + 220) / (440 / chunks)); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); } }
  else groups.set('0', items);
  for (const list of groups.values()) {
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => { set(it, dummy, tmpC, i); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); m.setColorAt(i, tmpC); });
    m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.castShadow = shadow; m.receiveShadow = true; m.computeBoundingSphere(); scene.add(m); out.push(m);
  }
  return out;
}
const mixExtra = (mixHex, more = {}) => ({
  uniforms: { uMixC: { value: C(mixHex) }, ...(more.uniforms || {}) },
  vertexHead: 'attribute float aMix; varying float vMix; varying vec2 vSeed;' + (more.vertexHead || ''),
  vertexBody: `vMix = aMix; vSeed = vec2(0.0);
#ifdef USE_INSTANCING
  vSeed = instanceMatrix[3].xz;
#endif
` + (more.vertexBody || ''),
  fragHead: 'uniform vec3 uMixC; varying float vMix; varying vec2 vSeed;' + (more.fragHead || ''),
  colorBody: 'diffuseColor.rgb = mix(diffuseColor.rgb, uMixC, smoothstep(0.5, 0.6, vMix));' + (more.colorBody || ''),
  normalBody: more.normalBody || '',
});
const near = (list, x, z, d) => list.some((p) => Math.hypot(p.x - x, p.z - z) < d);

// ---------------------------------------------------------------- trees
const firMat = makeClay({ key: 'fir', roughness: 0.6, scale: 0.55, amp: 0.65, marble: 0.55, marbleTint: 0xc8f0b4, scatter: 0xb8e070, extra: mixExtra('#6b4630') });
const ballMat = makeClay({ key: 'ball', roughness: 0.55, scale: 0.5, amp: 0.7, marble: 0.6, marbleTint: 0xe6f7a8, scatter: 0xc8e878, extra: mixExtra('#7a5236') });
const firItems = SD.firs.filter(([x, z]) => sdfAt(x, z) > 1.6).map(([x, z, s]) => ({ x, z, s }));
const ballItems = SD.balls.filter(([x, z]) => sdfAt(x, z) > 1.6).map(([x, z, s]) => ({ x, z, s }));
const firGreens = ['#2d6e4e', '#2a644a', '#357a52', '#24594a', '#3d7f4f', '#2f7356'].map(C);
const ballGreens = ['#5fae5a', '#79b950', '#8cc456', '#4f9f55', '#a3c85a', '#69ad4c'].map(C);
for (const it of firItems) { it.ry = rand() * 6.28; it.tx = (rand() - 0.5) * 0.08; it.tz = (rand() - 0.5) * 0.08; it.sy = 0.9 + rand() * 0.25; it.c = Math.floor(rand() * firGreens.length); }
const firSet = (it, d, c) => { const s = Math.max(0.45, it.s) * 1.35; d.position.set(it.x, heightAt(it.x, it.z) - 0.15, it.z); d.rotation.set(it.tx, it.ry, it.tz); d.scale.set(s, s * it.sy, s); c.copy(firGreens[it.c]); };
// two levels of detail: knife-notched tiers close up, plain tiers for the wide shot
const firNear = instanced(P.firGeometry(0), firMat, firItems, firSet, { chunks: 4 });
const firFar = instanced(P.firGeometry(1), firMat, firItems, firSet, { chunks: 4 });
let lodFar = null;
function setLod(far) { if (far === lodFar) return; lodFar = far; firNear.forEach((m) => (m.visible = !far)); firFar.forEach((m) => (m.visible = far)); }
instanced(P.ballTreeGeometry(), ballMat, ballItems, (it, d, c) => {
  const s = it.s * 1.3; d.position.set(it.x, heightAt(it.x, it.z) - 0.1, it.z); d.rotation.set(0, rand() * 6.28, 0); d.scale.set(s, s, s);
  c.copy(ballGreens[Math.floor(rand() * ballGreens.length)]);
}, { chunks: 3 });

// ---------------------------------------------------------------- villages
const placeList = places.features.map((f) => {
  const [x, z] = toWorld(...f.geometry.coordinates); const p = f.properties;
  return { ...p, x, z, alt: p.altitude ?? Math.round(metresAt(x, z) / 5) * 5, altEst: p.altitude == null };
}).filter((p) => sdfAt(p.x, p.z) > 0.8);
const houses = [], towers = [];
for (const pl of placeList) {
  const n = [0, 3, 7, 13, 34][pl.priority] + (pl.kind === 'neighbourhood' ? -1 : 0);
  const r0 = (0.9 + Math.sqrt(n) * 1.25) * (pl.priority === 4 ? 1.15 : 1);
  const ang0 = rand() * Math.PI;
  if (pl.priority >= 2 && pl.kind !== 'neighbourhood') { const tx = pl.x + 0.4, tz = pl.z - 0.3; towers.push({ x: tx, z: tz, a: ang0, s: pl.priority === 4 ? 1.5 : pl.priority === 3 ? 1.2 : 1 }); }
  let placed = 0;
  for (let t = 0; t < n * 30 && placed < n; t++) {
    const rr = r0 * Math.sqrt(rand()), th = rand() * Math.PI * 2; const x = pl.x + Math.cos(th) * rr, z = pl.z + Math.sin(th) * rr;
    if (sdfAt(x, z) < 1.5 || near(houses, x, z, 1.95) || near(towers, x, z, 1.9)) continue;
    houses.push({ x, z, a: ang0 + (rand() < 0.5 ? 0 : Math.PI / 2) + (rand() - 0.5) * 0.25, s: (0.85 + rand() * 0.3) * (pl.priority >= 3 ? 1.1 : 1), tall: pl.priority >= 3 && rand() < 0.45 ? 1.4 : 1, wc: Math.floor(rand() * 7), rc: rand() < 0.14 ? 6 : Math.floor(rand() * 6), pl }); placed++;
  }
}
const wallCols = ['#efe3c6', '#e3d2ae', '#f4eee2', '#d6c09a', '#ecd2b8', '#e8dcc0', '#cdb894'].map(C);
const roofCols = ['#c65538', '#b9492f', '#d26a40', '#c25e3c', '#a9442e', '#d4743f', '#6e6f80'].map(C);
const houseMat = makeClay({ key: 'house', roughness: 0.48, scale: 0.24, amp: 1.0, marble: 0.35, marbleTint: 0xf0d8c0, extra: mixExtra('#5b3d30') });
const roofMat = makeClay({
  key: 'roof', roughness: 0.42, scale: 0.24, amp: 0.8, marble: 0.4, marbleTint: 0xffb894, scatter: 0xff7a50,
  extra: { fragHead: 'float rTile = 0.0;', colorBody: `
  { float row = vClayO.y * 9.5; float rf = fract(row); float col = fract(vClayO.x * 4.2 + floor(row) * 0.5);
    rTile = (1.0 - smoothstep(0.0, 0.14, rf)) + (1.0 - smoothstep(0.0, 0.05, min(col, 1.0 - col))) * 0.6;
    diffuseColor.rgb *= 1.0 - 0.3 * clamp(rTile, 0.0, 1.0); }`,
  normalBody: 'clayNW = normalize(clayNW + vec3(0.0, 1.0, 0.0) * clamp(rTile, 0.0, 1.0) * 0.35);' },
});
const houseSet = (it, d) => { d.position.set(it.x, heightAt(it.x, it.z) - 0.12, it.z); d.rotation.set(0, it.a, 0); d.scale.set(it.s, it.s * it.tall, it.s); };
instanced(P.houseBodyGeometry(), houseMat, houses, (it, d, c) => { houseSet(it, d); c.copy(wallCols[it.wc]); }, { chunks: 2 });
instanced(P.roofGeometry(), roofMat, houses, (it, d, c) => { houseSet(it, d); c.copy(roofCols[it.rc]); }, { chunks: 2 });
const stoneMat = makeClay({ key: 'stone', roughness: 0.5, scale: 0.24, amp: 1.0, marble: 0.35, marbleTint: 0xf0e4d0, extra: mixExtra('#4a3530') });
const towerSet = (it, d) => { d.position.set(it.x, heightAt(it.x, it.z) - 0.15, it.z); d.rotation.set(0, it.a, 0); d.scale.setScalar(it.s); };
instanced(P.towerGeometry(), stoneMat, towers, (it, d, c) => { towerSet(it, d); c.set('#d9c7a2'); });
instanced(P.towerRoofGeometry(), roofMat, towers, (it, d, c) => { towerSet(it, d); c.set('#b8492f'); });

// ---------------------------------------------------------------- rolled snakes: rivers and the railway
function snake(points, radiusAt, flat, radial = 8) {
  // points: [[x,z]...] (world); resample every ~0.8 units, drape on the clay
  const pts = [];
  for (let k = 0; k < points.length - 1; k++) { const [ax, az] = points[k], [bx, bz] = points[k + 1]; const L = Math.hypot(bx - ax, bz - az); const n = Math.max(1, Math.ceil(L / 0.8));
    for (let j = 0; j < n; j++) pts.push([ax + ((bx - ax) * j) / n, az + ((bz - az) * j) / n]); }
  pts.push(points[points.length - 1]);
  const N = pts.length, pos = [], nor = [], idx = [];
  let total = 0; const along = [0]; for (let k = 1; k < N; k++) { total += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); along.push(total); }
  for (let k = 0; k < N; k++) {
    const a = pts[Math.max(0, k - 1)], b = pts[Math.min(N - 1, k + 1)]; let tx = b[0] - a[0], tz = b[1] - a[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const sx = -tz, sz = tx; const r = radiusAt(along[k] / total, along[k]) * Math.sqrt(Math.min(1, 0.06 + along[k] / 2.2) * Math.min(1, 0.06 + (total - along[k]) / 2.2));
    const y = Math.min(heightAt(pts[k][0], pts[k][1]), heightAt(pts[k][0] + sx * r, pts[k][1] + sz * r), heightAt(pts[k][0] - sx * r, pts[k][1] - sz * r)) + r * flat * 0.45;
    for (let j = 0; j <= radial; j++) { const ang = (j / radial) * Math.PI * 2; const cs = Math.cos(ang), sn = Math.sin(ang);
      pos.push(pts[k][0] + sx * cs * r, y + sn * r * flat, pts[k][1] + sz * cs * r);
      const nx = sx * cs, ny = (sn) / Math.max(0.3, flat), nz = sz * cs; const l = Math.hypot(nx, ny, nz); nor.push(nx / l, ny / l, nz / l); }
  }
  for (let k = 0; k < N - 1; k++) for (let j = 0; j < radial; j++) { const a = k * (radial + 1) + j, b = a + 1, c = a + radial + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}
const waterMat = makeClay({ key: 'water', color: '#3f97dc', roughness: 0.32, scale: 0.6, amp: 0.5, marble: 0.75, marbleTint: 0xa8e4ff, scatter: 0x7fd0ff, wrap: 0.6 });
for (const r of SD.rivers) {
  const w = 0.55 + r.w * 0.95;
  const g = snake(r.p, (t, s) => w * Math.min(1, 0.45 + s / 8), 0.55);
  const m = new THREE.Mesh(g, waterMat); m.receiveShadow = true; m.castShadow = false; scene.add(m);
}
// lakes: flattened discs of blue clay pressed into the hollows (+ the town lake of Puigcerdà)
{
  const [ex, ez] = toWorld(1.92585, 42.43555);
  const lakes = [...SD.lakes, { x: ex, z: ez, a: 1.35, b: 0.9, r: 0.6 }];
  for (const l of lakes) {
    const g = P.ball(1, 3, 0.02, 4); g.scale(Math.max(1.0, l.a) * 1.15, 0.22, Math.max(0.8, l.b) * 1.15); g.rotateY(-l.r);
    const m = new THREE.Mesh(g, waterMat); let hmin = 1e9; for (let k = 0; k < 9; k++) { const a = (k / 9) * 6.28; hmin = Math.min(hmin, heightAt(l.x + Math.cos(a) * l.a, l.z + Math.sin(a) * l.b)); }
    m.position.set(l.x, Math.min(hmin, heightAt(l.x, l.z)) + 0.05, l.z); m.receiveShadow = true; scene.add(m);
  }
}

// ---------------------------------------------------------------- animals and hay
const woolMat = makeClay({ key: 'wool', roughness: 0.72, scale: 1.6, amp: 0.9, scatter: 0xffc0a0, rim: 1.1 });
const blackMat = makeClay({ key: 'black', color: '#2b2626', roughness: 0.45, scale: 1.4, amp: 0.5, scatter: 0x704040 });
const cowMat = makeClay({ key: 'cow', roughness: 0.55, scale: 1.0, amp: 0.55, scatter: 0xffa080,
  extra: mixExtra('#e8a0a0', { colorBody: 'float spot = smoothstep(0.58, 0.64, texture2D(uDetail, vClayO.xy * 0.42 + vClayO.zx * 0.21 + vSeed * 0.37).w); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.07, 0.04), spot * (1.0 - vMix) * step(0.5, diffuseColor.g));' }) });
const cowHeadMat = makeClay({ key: 'cowhead', roughness: 0.55, scale: 1.0, amp: 0.55, extra: mixExtra('#e9a7a0') });
const hayMat = makeClay({ key: 'hay', color: '#e8bf55', roughness: 0.7, scale: 1.2, amp: 0.6, marble: 0.5, marbleTint: 0xfff0a0, scatter: 0xffa040,
  extra: { fragHead: 'float hS = 0.0;', colorBody: 'hS = sin(atan(vClayO.z, vClayO.x) * 22.0 + vClayO.y * 3.0); diffuseColor.rgb *= 0.9 + 0.1 * hS;', normalBody: 'clayNW = normalize(clayNW + cross(clayN0, vec3(0.0, 1.0, 0.0)) * hS * 0.25);' } });
const sheep = [], cows = [], stacks = [];
const pasture = (x, z) => sdfAt(x, z) > 2 && !near(houses, x, z, 2.2);
for (const [fx, fz] of SD.flocks) { const n = 7 + Math.floor(rand() * 7); for (let k = 0; k < n; k++) { const x = fx + (rand() - 0.5) * 9, z = fz + (rand() - 0.5) * 9; if (pasture(x, z) && !near(sheep, x, z, 1.1)) sheep.push({ x, z, a: rand() * 6.28, g: 0, s: 0.95 + rand() * 0.15 }); } }
for (const [fx, fz] of SD.herds) { const n = 3 + Math.floor(rand() * 4); for (let k = 0; k < n; k++) { const x = fx + (rand() - 0.5) * 8, z = fz + (rand() - 0.5) * 8; if (pasture(x, z) && !near(cows, x, z, 1.8)) cows.push({ x, z, a: rand() * 6.28, g: 0, s: 0.95 + rand() * 0.1, c: rand() < 0.35 ? 1 : 0 }); } }
for (const [x, z] of SD.bales) if (pasture(x, z)) stacks.push({ x, z, s: 0.85 + rand() * 0.35 });
// the big villages get their own close-up life: a herd, a flock and haystacks round the edge
for (const pl of placeList.filter((p) => p.priority >= 3)) {
  for (let k = 0; k < 40 && stacks.length < 200; k++) { const th = rand() * 6.28, rr = 9 + rand() * 9; const x = pl.x + Math.cos(th) * rr, z = pl.z + Math.sin(th) * rr; if (pasture(x, z) && !near(stacks, x, z, 2.5) && k % 4 === 0) stacks.push({ x, z, s: 0.85 + rand() * 0.3 }); }
  const th = rand() * 6.28, cx = pl.x + Math.cos(th) * 11, cz = pl.z + Math.sin(th) * 11;
  for (let k = 0; k < 6; k++) { const x = cx + (rand() - 0.5) * 6, z = cz + (rand() - 0.5) * 6; if (pasture(x, z) && !near(cows, x, z, 1.8)) cows.push({ x, z, a: rand() * 6.28, g: 0, s: 1, c: rand() < 0.35 ? 1 : 0 }); }
  const sx = pl.x - Math.cos(th) * 12, sz = pl.z - Math.sin(th) * 12;
  for (let k = 0; k < 12; k++) { const x = sx + (rand() - 0.5) * 7, z = sz + (rand() - 0.5) * 7; if (pasture(x, z) && !near(sheep, x, z, 1.1)) sheep.push({ x, z, a: rand() * 6.28, g: 0, s: 1 }); }
}
const animalSet = (it, d) => { d.position.set(it.x, heightAt(it.x, it.z) - 0.06, it.z); d.rotation.set(0, it.a, 0); d.scale.setScalar(it.s); };
const NECK = new THREE.Vector3(0.45, 0.75, 0); const mA = new THREE.Matrix4(), mB = new THREE.Matrix4(), mC = new THREE.Matrix4();
function headMatrix(it, d, neckX, neckY) { animalSet(it, d); d.updateMatrix(); mA.makeTranslation(neckX, neckY, 0); mB.makeRotationZ(-it.g); mC.makeTranslation(-neckX, -neckY, 0); return d.matrix.clone().multiply(mA).multiply(mB).multiply(mC); }
const sheepBody = instanced(P.sheepBodyGeometry(), woolMat, sheep, (it, d, c) => { animalSet(it, d); c.set(rand() < 0.1 ? '#e8dccb' : '#fbf8f0'); })[0];
const sheepHead = instanced(P.sheepHeadGeometry(), blackMat, sheep, (it, d, c) => { animalSet(it, d); c.set('#ffffff'); })[0];
const cowBody = instanced(P.cowBodyGeometry(), cowMat, cows, (it, d, c) => { animalSet(it, d); c.set(it.c ? '#b9783f' : '#f7f1e6'); })[0];
const cowHead = instanced(P.cowHeadGeometry(), cowHeadMat, cows, (it, d, c) => { animalSet(it, d); c.set(it.c ? '#a96a38' : '#f2ece2'); })[0];
instanced(P.stackGeometry(), hayMat, stacks, (it, d, c) => { d.position.set(it.x, heightAt(it.x, it.z), it.z); d.rotation.set(0, rand() * 6, 0); d.scale.setScalar(it.s); c.set('#ffffff'); });

// ---------------------------------------------------------------- clay cumulus on wires
const cloudMat = makeClay({ key: 'cloud', roughness: 0.75, scale: 0.12, amp: 0.6, wrap: 0.7, scatter: 0xffd6c0, rim: 1.4, extra: mixExtra('#c7c2ea', { colorBody: 'diffuseColor.rgb = mix(vec3(1.0), uMixC, smoothstep(0.25, 0.95, vMix));' }) });
const clouds = [];
{
  const geos = [P.cloudGeometry(3), P.cloudGeometry(8), P.cloudGeometry(15)];
  const wirePts = [];
  const NCL = 11;
  for (let k = 0; k < NCL; k++) {
    const ang = -Math.PI / 2 + ((k + 0.5) / NCL - 0.5) * 2.2 + (rand() - 0.5) * 0.1, rad = 270 + rand() * 70;
    const m = new THREE.Mesh(geos[k % 3], cloudMat); const s = 1.1 + rand() * 0.9;
    m.position.set(Math.cos(ang) * rad, 58 + (k % 3) * 20 + rand() * 18, Math.sin(ang) * rad); m.rotation.y = -ang - Math.PI / 2 + (rand() - 0.5) * 0.6; m.scale.set(s, s * (0.9 + rand() * 0.3), s);
    m.castShadow = false; m.receiveShadow = false; stage.add(m);
    clouds.push({ m, y0: m.position.y, ph: rand() * 6.28, sp: 0.5 + rand() * 0.6 });
    for (const off of [-14, 16]) { const wx = m.position.x + Math.cos(m.rotation.y) * off * s, wz = m.position.z - Math.sin(m.rotation.y) * off * s; wirePts.push(wx, m.position.y + 18 * s, wz, wx, 700, wz); }
  }
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wirePts, 3));
  const wires = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x55606e, transparent: true, opacity: 0.45 }));
  stage.add(wires); clouds.wires = wires; clouds.wirePts = wirePts;
}

// ---------------------------------------------------------------- chimney smoke: grey clay puffs
const smokeSources = houses.filter((h) => h.pl.priority >= 2 && rand() < (h.pl.priority >= 3 ? 0.3 : 0.14)).sort((a, b) => b.pl.priority - a.pl.priority).slice(0, 30).map((h) => {
  // chimney top in world space (body geometry: chimney at local (0.48, 1.85, -0.18))
  const c = Math.cos(h.a), s = Math.sin(h.a); const lx = 0.48 * h.s, lz = -0.18 * h.s;
  return { x: h.x + lx * c + lz * s, z: h.z - lx * s + lz * c, y: heightAt(h.x, h.z) - 0.12 + 1.85 * h.s * h.tall, ph: Math.floor(rand() * 24) };
});
const PUFFS = 4;
const puffMat = makeClay({ key: 'puff', color: '#a8a4b2', roughness: 0.8, scale: 1.5, amp: 0.7, scatter: 0xffd0c0 });
const puffMesh = new THREE.InstancedMesh(P.puffGeometry(), puffMat, Math.max(1, smokeSources.length * PUFFS)); puffMesh.castShadow = true; puffMesh.receiveShadow = true; scene.add(puffMesh);
function updateSmoke(tick) {
  let i = 0;
  for (const s of smokeSources) for (let k = 0; k < PUFFS; k++) {
    const age = (tick + s.ph + k * 6) % 24; const t = age / 24;
    const sc = Math.sin(Math.min(1, t * 1.15) * Math.PI) * (0.35 + t * 0.55);
    dummy.position.set(s.x + t * 1.6 + Math.sin(age * 0.9 + k) * 0.08, s.y + 0.15 + t * 3.4, s.z - t * 0.6); dummy.rotation.set(age * 0.3, k, 0); dummy.scale.setScalar(Math.max(0.001, sc)); dummy.updateMatrix();
    puffMesh.setMatrixAt(i++, dummy.matrix);
  }
  puffMesh.instanceMatrix.needsUpdate = true; puffMesh.computeBoundingSphere();
}
updateSmoke(0);

// ---------------------------------------------------------------- the little yellow train
const byName = new Map(placeList.map((p) => [p.name, p]));
const trainStops = ['la Tor de Querol', 'Bena', 'Ur', "la Guingueta d'Ix", 'Santa Llocaia', 'Sallagosa', 'Estavar', 'Odelló', 'Vià', 'Font-romeu', 'Bolquera', 'Montlluís'].map((n) => byName.get(n)).filter(Boolean);
let train = null;
if (trainStops.length > 4) {
  const curve = new THREE.CatmullRomCurve3(trainStops.map((p) => new THREE.Vector3(p.x + 1.5, 0, p.z + 1.5)), false, 'centripetal');
  const L = curve.getLength(); const NPT = Math.ceil(L / 0.7); const route = [];
  for (let k = 0; k <= NPT; k++) { const v = curve.getPointAt(k / NPT); route.push([v.x, v.z]); }
  const trackMat = makeClay({ key: 'track', color: '#6a4a3a', roughness: 0.6, scale: 1.0, amp: 0.6 });
  const track = new THREE.Mesh(snake(route, () => 0.42, 0.28, 6), trackMat); track.receiveShadow = true; scene.add(track);
  const carMat = makeClay({ key: 'car', color: '#f2c230', roughness: 0.45, scale: 1.0, amp: 0.5, scatter: 0xffa040,
    extra: mixExtra('#3b2c2a', { colorBody: `{ float y = vClayO.y; float band = smoothstep(0.42, 0.45, y) * (1.0 - smoothstep(0.55, 0.58, y));
      float win = smoothstep(0.78, 0.8, y) * (1.0 - smoothstep(1.0, 1.02, y)) * step(0.25, fract(vClayO.x * 1.6 + 0.1)) * step(abs(vClayO.z), 0.6) * step(abs(vClayO.x), 0.85);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.1, 0.07), band * (1.0 - vMix));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.07, 0.09), win * (1.0 - vMix)); }` }) });
  const cars = [P.carGeometry(true), P.carGeometry(false), P.carGeometry(false)].map((g) => { const m = new THREE.Mesh(g, carMat); m.castShadow = true; m.receiveShadow = true; scene.add(m); return m; });
  train = { route, L, cars, s: L * 0.3, dir: 1 };
}
function routeAt(s) { // position along the route (units)
  const r = train.route; const f = Math.max(0, Math.min(r.length - 1.001, (s / train.L) * (r.length - 1))); const i = Math.floor(f), t = f - i;
  return [r[i][0] + (r[i + 1][0] - r[i][0]) * t, r[i][1] + (r[i + 1][1] - r[i][1]) * t];
}
function updateTrain() {
  if (!train) return;
  train.cars.forEach((m, k) => {
    const s = train.s - k * 2.55 * train.dir; const [x, z] = routeAt(s); const [x2, z2] = routeAt(s + 0.6 * train.dir);
    m.position.set(x, heightAt(x, z) + 0.12, z); m.rotation.set(0, Math.atan2(-(z2 - z), x2 - x), 0);
  });
}
updateTrain();

// ---------------------------------------------------------------- labels: card flags on toothpicks
const labelLayer = $('#labels');
const cardStock = ['#fbf2da', '#fde7b8', '#f9d6cf', '#dcebf6', '#e5f0cf', '#f6e0f0'];
const labelled = placeList.filter((p) => p.priority >= 1).sort((a, b) => b.priority - a.priority);
const lr = rng(404);
for (const p of labelled) {
  const el = document.createElement('div'); el.className = 'flag p' + p.priority;
  const j = () => (lr() * 6).toFixed(1);
  const clip = `polygon(0 ${j()}%, 100% ${j()}%, ${88 + lr() * 4}% 50%, 100% ${100 - j()}%, 0 ${100 - j()}%)`;
  const stick = p.priority >= 4 ? 30 : p.priority === 3 ? 24 : p.priority === 2 ? 18 : 14;
  el.innerHTML = `<div class="pick" style="height:${stick}px"></div><div class="cut" style="bottom:${stick - 3}px;--clip:${clip};--bg:${cardStock[Math.floor(lr() * cardStock.length)]};--tilt:${((lr() - 0.5) * 3).toFixed(1)}deg"><span></span></div>`;
  el.querySelector('span').textContent = p.name;
  el.querySelector('.cut').addEventListener('click', (e) => { e.stopPropagation(); select(p); });
  labelLayer.appendChild(el);
  p.el = el; p.stick = stick; p.y = heightAt(p.x, p.z) + 0.6; p.w = 0; p.h = 0; p.on = false;
}
const proj = new THREE.Vector3();
function rayClear(p) { // is the flag tip visible over the clay hills?
  const ex = camera.position.x, ey = camera.position.y, ez = camera.position.z; const tx = p.x, ty = p.y + 2.5, tz = p.z;
  for (let k = 1; k < 28; k++) { const t = k / 28; const x = tx + (ex - tx) * t, y = ty + (ey - ty) * t, z = tz + (ez - tz) * t; if (Math.abs(x) > 300 || Math.abs(z) > 260) break; if (heightAt(x, z) > y + 0.3) return false; }
  return true;
}
function layoutLabels() {
  const w = innerWidth, h = innerHeight; const placed = [];
  const dist = cur.dist; const minP = dist > 75 ? 2 : 1;
  for (const p of labelled) {
    let show = p.priority >= minP && (p.priority >= 3 || dist > 150 || Math.hypot(p.x - cur.target.x, p.z - cur.target.z) < dist * (p.priority >= 2 ? 1.6 : 0.8));
    if (show) { proj.set(p.x, p.y, p.z).project(camera); if (proj.z > 1 || proj.z < -1) show = false; }
    let sx = 0, sy = 0;
    if (show) { sx = (proj.x * 0.5 + 0.5) * w; sy = (-proj.y * 0.5 + 0.5) * h; if (sx < -40 || sx > w + 10 || sy < 50 || sy > h + 10) show = false; }
    if (show && !rayClear(p)) show = false;
    if (show) {
      if (!p.w) { const c = p.el.querySelector('.cut'); p.w = c.offsetWidth; p.h = c.offsetHeight; }
      const box = [sx - 2, sy - p.stick - p.h, sx + p.w, sy - p.stick + 4];
      if (box[0] < 4 || box[2] > w - 4 || box[1] < 56 || (box[2] > w - 250 && box[1] < 92)) show = false;
      if (show && placed.some((b) => box[0] < b[2] + 3 && box[2] > b[0] - 3 && box[1] < b[3] + 2 && box[3] > b[1] - 2)) show = false; else placed.push(box);
    }
    if (show) p.el.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px)`;
    if (show !== p.on) { p.on = show; p.el.classList.toggle('on', show); }
  }
}
const card = $('#card');
let selected = null;
function select(p) {
  if (selected) selected.el.classList.remove('sel');
  selected = p; p.el.classList.remove('sel'); void p.el.offsetWidth; p.el.classList.add('sel');
  card.querySelector('h2').textContent = p.name;
  const alt = (p.altEst ? '≈ ' : '') + p.alt.toLocaleString('ca-ES') + ' m';
  card.querySelector('.alt').textContent = `${alt} · ${p.municipality}${p.sector ? ' · ' + (p.sector === 'alta' ? 'Alta Cerdanya' : 'Baixa Cerdanya') : ''}`;
  const first = (p.description || '').split(/(?<=[.!?])\s+/)[0] || '';
  card.querySelector('p').textContent = first;
  card.classList.add('on');
  // glide the camera over to the village; come closer if we are far
  des.target.set(p.x, heightAt(p.x, p.z), p.z); if (des.dist > 70) des.dist = 52;
  wake();
}
function unselect() { if (selected) selected.el.classList.remove('sel'); selected = null; card.classList.remove('on'); }

// ---------------------------------------------------------------- camera: a tabletop rig
const [pgx, pgz] = toWorld(1.9278693, 42.4317966);
const cur = { target: new THREE.Vector3(-5, heightAt(-5, 40), 40), az: -0.75, el: 0.42, dist: 320 };
const des = { target: cur.target.clone(), az: cur.az, el: cur.el, dist: cur.dist };
const LIM = { elMin: 0.2, elMax: 1.22, dMin: 9, dMax: 470 };
function clampDes() {
  des.el = Math.max(LIM.elMin, Math.min(LIM.elMax, des.el)); des.dist = Math.max(LIM.dMin, Math.min(LIM.dMax, des.dist));
  des.target.x = Math.max(-235, Math.min(235, des.target.x)); des.target.z = Math.max(-190, Math.min(190, des.target.z));
}
function applyCamera() {
  const t = cur.target; const ce = Math.cos(cur.el);
  camera.position.set(t.x + cur.dist * ce * Math.sin(cur.az), t.y + cur.dist * Math.sin(cur.el), t.z + cur.dist * ce * Math.cos(cur.az));
  const gy = heightAt(camera.position.x, camera.position.z) + 1.5; if (camera.position.y < gy) camera.position.y = gy;
  const hr = Math.hypot(camera.position.x, camera.position.z); if (hr > 545) { camera.position.x *= 545 / hr; camera.position.z *= 545 / hr; }
  camera.lookAt(t); camera.rotateX((camera.aspect < 0.8 ? 0.05 : 0.025) * Math.min(1, cur.dist / 150));
  camera.near = Math.max(0.3, cur.dist * 0.03); camera.far = cur.dist * 3 + 2600; camera.updateProjectionMatrix();
}
// ground under a screen point (march the clay)
const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2();
function groundAt(sx, sy) {
  ndc.set((sx / innerWidth) * 2 - 1, -(sy / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera);
  const o = ray.ray.origin, d = ray.ray.direction; let t = 0, prev = 0;
  for (let k = 0; k < 500; k++) { const step = Math.max(0.25, t * 0.012); t += step; const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
    if (Math.abs(x) > 400 || Math.abs(z) > 400 || y < BASE) break;
    if (y < heightAt(x, z)) { let a = prev, b = t; for (let j = 0; j < 12; j++) { const m = (a + b) / 2; const yy = o.y + d.y * m; if (yy < heightAt(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m; } return new THREE.Vector3(o.x + d.x * b, o.y + d.y * b, o.z + d.z * b); }
    prev = t; }
  // fall back to the table plane through the target height
  const tt = (cur.target.y - o.y) / d.y; return tt > 0 ? new THREE.Vector3(o.x + d.x * tt, cur.target.y, o.z + d.z * tt) : null;
}
function zoomAt(f, sx, sy) {
  const old = des.dist; des.dist = Math.max(LIM.dMin, Math.min(LIM.dMax, des.dist * f)); const k = 1 - des.dist / old;
  const g = sx == null ? null : groundAt(sx, sy);
  if (g && k > 0) { des.target.x += (g.x - des.target.x) * k; des.target.z += (g.z - des.target.z) * k; }
  else if (k < 0) { /* zooming out: drift back toward the middle of the set */ des.target.x += (0 - des.target.x) * -k * 0.25; des.target.z += (20 - des.target.z) * -k * 0.25; }
  clampDes(); wake();
}
function panBy(dx, dy) {
  const wpp = (2 * cur.dist * Math.tan((camera.fov * Math.PI) / 360)) / innerHeight;
  const fx = -Math.sin(cur.az), fz = -Math.cos(cur.az); const rx = Math.cos(cur.az), rz = -Math.sin(cur.az);
  const k = wpp / Math.max(0.45, Math.sin(cur.el) + 0.25);
  des.target.x += -dx * wpp * rx + dy * k * fx; des.target.z += -dx * wpp * rz + dy * k * fz; clampDes(); wake();
}
// pointers
const pts = new Map(); let gesture = null; let downInfo = null;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  downInfo = pts.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now(), moved: false } : null;
  gesture = null; hideHint();
});
canvas.addEventListener('pointermove', (e) => {
  const p = pts.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (downInfo && Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y) > 7) downInfo.moved = true;
  if (pts.size === 1) {
    if (e.pointerType === 'mouse' && (e.buttons & 2 || e.shiftKey)) panBy(dx, dy);
    else { des.az -= dx * 0.0055; des.el += dy * 0.0045; clampDes(); wake(); }
  } else if (pts.size === 2) {
    const [a, b] = [...pts.values()]; const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, d = Math.hypot(a.x - b.x, a.y - b.y);
    if (gesture) { if (gesture.d > 0 && d > 0) zoomAt(gesture.d / d, cx, cy); panBy(cx - gesture.cx, cy - gesture.cy); }
    gesture = { cx, cy, d };
  }
}, { passive: true });
const endPointer = (e) => {
  if (!pts.has(e.pointerId)) return; pts.delete(e.pointerId); gesture = null;
  if (downInfo && !downInfo.moved && e.type === 'pointerup' && performance.now() - downInfo.t < 400 && pts.size === 0) tapAt(e.clientX, e.clientY);
  if (pts.size === 0) downInfo = null;
};
canvas.addEventListener('pointerup', endPointer); canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(Math.exp(e.deltaY * (e.deltaMode ? 0.05 : 0.0016)), e.clientX, e.clientY); hideHint(); }, { passive: false });
function tapAt(x, y) {
  let best = null, bd = 34;
  for (const p of labelled) { if (!p.on) continue; proj.set(p.x, p.y, p.z).project(camera); const sx = (proj.x * 0.5 + 0.5) * innerWidth, sy = (-proj.y * 0.5 + 0.5) * innerHeight; const d = Math.hypot(sx - x, sy - y); if (d < bd) { bd = d; best = p; } }
  if (best) select(best); else unselect();
}
document.addEventListener('keydown', (e) => {
  const k = e.key; if (k === 'ArrowLeft') des.az += 0.12; else if (k === 'ArrowRight') des.az -= 0.12; else if (k === 'ArrowUp') des.el += 0.08; else if (k === 'ArrowDown') des.el -= 0.08;
  else if (k === '+' || k === '=') zoomAt(0.8); else if (k === '-') zoomAt(1.25); else if (k === 'Escape') unselect(); else return; clampDes(); wake();
});
let hintT = 0; const hint = $('#hint'); setTimeout(() => hideHint(), 9000); function hideHint() { if (!hintT) { hintT = 1; hint.classList.add('off'); } }

// ---------------------------------------------------------------- stop-motion ticks (on twos: 12 fps)
let tickN = 0;
const boilSeeds = [[0, 0], [0.37, 0.61], [0.71, 0.18]];
function tick() {
  tickN++;
  // clay boil: the fine thumbprints shift as if re-touched between frames
  if (tickN % 3 === 0) { const b = boilSeeds[(tickN / 3) % 3]; clayShared.uBoil.value.set(b[0] * 0.012, b[1] * 0.012); }
  for (const c of clouds) c.m.position.y = c.y0 + Math.sin(tickN * 0.09 * c.sp + c.ph) * 1.6;
  // sheep and cows: now and then one shuffles, turns, or lowers its head to graze
  let moved = false;
  for (const s of sheep) { if (rand() < 0.03) { s.a += (rand() - 0.5) * 0.7; s.x += Math.cos(s.a) * 0.12; s.z -= Math.sin(s.a) * 0.12; moved = true; } else if (rand() < 0.03) { s.g = s.g ? 0 : 0.45; moved = true; } }
  for (const s of cows) { if (rand() < 0.02) { s.a += (rand() - 0.5) * 0.4; s.x += Math.cos(s.a) * 0.1; s.z -= Math.sin(s.a) * 0.1; moved = true; } else if (rand() < 0.025) { s.g = s.g ? 0 : 0.5; moved = true; } }
  if (moved) refreshAnimals();
  updateSmoke(tickN);
  if (train) { train.s += 0.55 * train.dir; if (train.s > train.L - 1 || train.s < 6) train.dir *= -1; updateTrain(); }
  post.u.uSeed.value = tickN % 97; post.u.uExposure.value = 1 + (rand() - 0.5) * 0.018;
}
function refreshAnimals() {
  sheep.forEach((it, i) => { animalSet(it, dummy); dummy.updateMatrix(); sheepBody.setMatrixAt(i, dummy.matrix); sheepHead.setMatrixAt(i, headMatrix(it, dummy, 0.45, 0.75)); });
  cows.forEach((it, i) => { animalSet(it, dummy); dummy.updateMatrix(); cowBody.setMatrixAt(i, dummy.matrix); cowHead.setMatrixAt(i, headMatrix(it, dummy, 0.7, 1.0)); });
  for (const m of [sheepBody, sheepHead, cowBody, cowHead]) if (m) m.instanceMatrix.needsUpdate = true;
}

// ---------------------------------------------------------------- shadows follow the shot
function fitShadow() {
  const t = cur.target; const r = Math.max(28, Math.min(330, cur.dist * 0.95));
  key.target.position.copy(t); key.position.copy(t).addScaledVector(keyDir, 700);
  const sc = key.shadow.camera; sc.left = -r; sc.right = r; sc.top = r; sc.bottom = -r; sc.near = 300; sc.far = 1200; sc.updateProjectionMatrix();
  key.shadow.normalBias = 0.02 + r * 0.0006;
}

// ---------------------------------------------------------------- loop
function resize() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); post.setSize(Math.round(w * DPR), Math.round(h * DPR));
  camera.aspect = w / h; camera.fov = camera.aspect < 0.8 ? 48 : 34; camera.updateProjectionMatrix(); dirty = true; labelsDirty = true;
}
let dirty = true, labelsDirty = true, lastT = performance.now(), lastTick = 0, running = false;
function wake() { dirty = true; if (!running) { running = true; requestAnimationFrame(frame); } }
function frame(t) {
  const dt = Math.min(0.05, (t - lastT) / 1000); lastT = t;
  const k = 1 - Math.exp(-dt * 9);
  let moving = false;
  for (const key2 of ['az', 'el', 'dist']) { const d = des[key2] - cur[key2]; if (Math.abs(d) > (key2 === 'dist' ? cur.dist * 0.0006 : 0.0004)) { cur[key2] += d * k; moving = true; } else cur[key2] = des[key2]; }
  des.target.y = heightAt(des.target.x, des.target.z) * 0.85 + 4 * 0.15;
  if (cur.target.distanceTo(des.target) > 0.01) { cur.target.lerp(des.target, k); moving = true; } else cur.target.copy(des.target);
  if (moving) { dirty = true; labelsDirty = true; }
  const animate = !reduced && !document.hidden;
  if (animate && t - lastTick >= 1000 / 12) { lastTick = t; tick(); dirty = true; }
  if (dirty) {
    applyCamera(); fitShadow(); stage.rotation.y = cur.az; setLod(cur.dist > 150);
    const d = cur.dist; post.u.uFocus.value = camera.position.distanceTo(cur.target);
    post.u.uAperture.value = d < 40 ? 11 : d < 120 ? 11 - ((d - 40) / 80) * 5 : 6 - Math.min(1, (d - 120) / 200) * 2.6;
    renderer.shadowMap.needsUpdate = true; post.render(scene, camera); dirty = false;
    if (labelsDirty) { layoutLabels(); labelsDirty = false; }
    if (!document.documentElement.dataset.ready) { document.documentElement.dataset.ready = 'true'; $('#load').classList.add('off'); }
  }
  if (animate || moving) requestAnimationFrame(frame); else running = false;
}
addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { lastT = performance.now(); wake(); } });
clampDes(); resize(); refreshAnimals(); applyCamera();
const qv = new URLSearchParams(location.search).get('v');
if (qv) { const [a, e, d, x, z] = qv.split(',').map(Number); cur.az = des.az = a; cur.el = des.el = e; cur.dist = des.dist = d; cur.target.set(x, heightAt(x, z), z); des.target.copy(cur.target); }
window.__plast = { smokeAt: () => smokeSources.slice(0, 3), smoke: () => smokeSources.length, train: () => train && [train.L, train.cars[0].position.toArray()], W: (n) => { const p = byName.get(n); return p && [p.x.toFixed(1), p.z.toFixed(1), p.y.toFixed(1)]; }, cur, des, camera, select: (n) => select(byName.get(n)), wake, scene, renderer, counts: { firs: firItems.length, balls: ballItems.length, houses: houses.length, sheep: sheep.length, cows: cows.length } };
wake();
