// Vol — a painted flight over the Cerdanya. No geometry: one fragment shader ray-marches the
// height map, a cloud sea and drifting cumulus; this file loads the data, flies the camera,
// keeps the frame budget and places the village names.
import { bake, makeNoise, W, H, KM_PER_PX, yToMetres } from './bake.js';
import { VERT, SCENE, UPSAMPLE } from './shaders.js';

const stage = document.getElementById('stage');
const canvas = document.getElementById('c');
const labelsEl = document.getElementById('labels');
const msg = document.getElementById('msg');
const TILES = '/tiles/v2/';
const TX0 = 1032, TY0 = 755, TNX = 5, TNY = 4, Z = 11;
const WORLD = [W * KM_PER_PX, H * KM_PER_PX];
const DEG = Math.PI / 180;
const VFOV = 50 * DEG, TH = Math.tan(VFOV / 2);
const SUN = (() => { const az = 152 * DEG, el = 37 * DEG; return [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)]; })();
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- data
async function loadGrid(kind, exact) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true });
  const jobs = [];
  for (let x = 0; x < TNX; x++) for (let y = 0; y < TNY; y++) jobs.push((async () => {
    const r = await fetch(`${TILES}${kind}/${Z}/${TX0 + x}/${TY0 + y}.webp`);
    if (!r.ok) return;
    const blob = await r.blob();
    let bmp;
    try { bmp = await createImageBitmap(blob, exact ? { colorSpaceConversion: 'none', premultiplyAlpha: 'none' } : undefined); }
    catch { bmp = await createImageBitmap(blob); }
    g.drawImage(bmp, x * 256, y * 256); bmp.close?.();
  })());
  await Promise.all(jobs);
  return g.getImageData(0, 0, W, H).data;
}
const lngLatToPx = (lng, lat) => {
  const s = 2 ** Z * 256;
  return [((lng + 180) / 360) * s - TX0 * 256, ((1 - Math.asinh(Math.tan(lat * DEG)) / Math.PI) / 2) * s - TY0 * 256];
};

// ---------------------------------------------------------------- GL helpers
function program(gl, vs, fs) {
  const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}

async function main() {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) { msg.textContent = 'Aquest navegador no pot pintar la vall (cal WebGL 2).'; msg.classList.add('err'); return; }

  const [dem, inset, photo, placesJson] = await Promise.all([
    loadGrid('dem', true), loadGrid('inset', true), loadGrid('imagery', false),
    fetch('/data/places.geojson').then((r) => r.json()),
  ]);
  const places = placesJson.features.map((f) => {
    const [px, py] = lngLatToPx(f.geometry.coordinates[0], f.geometry.coordinates[1]);
    return { px, py, name: f.properties.name, priority: f.properties.priority || 1, altitude: f.properties.altitude };
  }).filter((p) => p.px > 0 && p.py > 0 && p.px < W - 1 && p.py < H - 1);
  const B = bake(dem, inset, photo, places);
  const yCPU = B.yCPU, coarse = B.mips[3];

  const groundY = (x, z) => { // bilinear, km → y
    const fx = Math.min(W - 1.001, Math.max(0, x / KM_PER_PX - 0.5)), fy = Math.min(H - 1.001, Math.max(0, z / KM_PER_PX - 0.5));
    const x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0, i = y0 * W + x0;
    return (yCPU[i] * (1 - ax) + yCPU[i + 1] * ax) * (1 - ay) + (yCPU[i + W] * (1 - ax) + yCPU[i + W + 1] * ax) * ay;
  };
  const smoothY = (x, z) => {
    const fx = Math.min(coarse.w - 1.001, Math.max(0, (x / WORLD[0]) * coarse.w - 0.5)), fy = Math.min(coarse.h - 1.001, Math.max(0, (z / WORLD[1]) * coarse.h - 0.5));
    const x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0, i = (y0 * coarse.w + x0) * 2, d = coarse.data, r = coarse.w * 2;
    return (d[i] * (1 - ax) + d[i + 2] * ax) * (1 - ay) + (d[i + r] * (1 - ax) + d[i + r + 2] * ax) * ay;
  };
  const sdfPx = B.sdfPx;
  const sdfAt = (x, z) => { // signed distance to the coast, in grid pixels (+ outside)
    const fx = Math.min(W - 1.001, Math.max(0, x / KM_PER_PX - 0.5)), fy = Math.min(H - 1.001, Math.max(0, z / KM_PER_PX - 0.5));
    const x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0, i = y0 * W + x0;
    return (sdfPx[i] * (1 - ax) + sdfPx[i + 1] * ax) * (1 - ay) + (sdfPx[i + W] * (1 - ax) + sdfPx[i + W + 1] * ax) * ay;
  };
  for (const p of places) {
    p.x = p.px * KM_PER_PX; p.z = p.py * KM_PER_PX; p.y = groundY(p.x, p.z);
    if (p.altitude == null) p.altitude = Math.round(yToMetres(p.y));
  }

  // ---- textures
  const tex = (unit, target = gl.TEXTURE_2D) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, t); return t; };
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  tex(0);
  B.mips.forEach((m, l) => gl.texImage2D(gl.TEXTURE_2D, l, gl.RG16F, m.w, m.h, 0, gl.RG, gl.FLOAT, m.data));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, B.mips.length - 1);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  tex(1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, B.land);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  tex(2);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, makeNoise(256));
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  B.mips.length = 0; B.land = null;      // uploaded: let the big arrays go
  const lowTex = tex(3);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fbo = gl.createFramebuffer();

  const scene = program(gl, VERT, SCENE), up = program(gl, VERT, UPSAMPLE);
  gl.bindVertexArray(gl.createVertexArray());
  gl.useProgram(scene.p);
  gl.uniform1i(scene.u.uH, 0); gl.uniform1i(scene.u.uLand, 1); gl.uniform1i(scene.u.uNoise, 2);
  gl.uniform2f(scene.u.uInvW, 1 / WORLD[0], 1 / WORLD[1]);
  gl.uniform3fv(scene.u.uSun, SUN);
  const box = { x0: (B.box.x0 - 2) * KM_PER_PX, z0: (B.box.y0 - 2) * KM_PER_PX, x1: (B.box.x1 + 3) * KM_PER_PX, z1: (B.box.y1 + 3) * KM_PER_PX };
  gl.uniform4f(scene.u.uBox, box.x0, box.z0, box.x1, box.z1);
  gl.uniform1f(scene.u.uYMax, B.yMax + 0.05);
  gl.uniform2f(scene.u.uOutlet, B.outlet ? (B.outlet.px + 0.5) * KM_PER_PX : -99, B.outlet ? (B.outlet.py + 0.5) * KM_PER_PX : -99);
  gl.useProgram(up.p);
  gl.uniform1i(up.u.uTex, 3); gl.uniform1i(up.u.uNoise, 2);

  // ---- camera: orbit around a ground target
  const centre = { x: (box.x0 + box.x1) / 2, z: (box.z0 + box.z1) / 2 };
  const cam = { x: centre.x, z: centre.z, y: 0.6, d: 110, az: 62 * DEG, el: 20 * DEG };
  let dGoal = cam.d, dMax = 160, shift = -0.3;
  let cssW = 1, cssH = 1, fullW = 1, fullH = 1, aspect = 1;
  const f = [0, 0, 0], r = [0, 0, 0], u = [0, 0, 0], pos = [0, 0, 0];
  function basis() {
    const ce = Math.cos(cam.el), se = Math.sin(cam.el), sa = Math.sin(cam.az), ca = Math.cos(cam.az);
    f[0] = sa * ce; f[1] = -se; f[2] = -ca * ce;
    r[0] = ca; r[1] = 0; r[2] = sa;
    u[0] = sa * se; u[1] = ce; u[2] = -ca * se;
    pos[0] = cam.x - f[0] * cam.d; pos[1] = cam.y - f[1] * cam.d; pos[2] = cam.z - f[2] * cam.d;
  }
  const scr = [0, 0, 0];
  function project(x, y, z) { // → css px + depth
    const vx = x - pos[0], vy = y - pos[1], vz = z - pos[2];
    const zc = vx * f[0] + vy * f[1] + vz * f[2];
    scr[2] = zc; if (zc < 0.05) return false;
    const nx = (vx * r[0] + vy * r[1] + vz * r[2]) / (zc * TH * aspect), ny = (vx * u[0] + vy * u[1] + vz * u[2]) / (zc * TH) + shift;
    scr[0] = (nx * 0.5 + 0.5) * cssW; scr[1] = (0.5 - ny * 0.5) * cssH; return true;
  }
  const ray = [0, 0, 0];
  function rayAt(sx, sy) {
    const nx = (sx / cssW) * 2 - 1, ny = 1 - (sy / cssH) * 2 - shift;
    for (let i = 0; i < 3; i++) ray[i] = f[i] + r[i] * TH * aspect * nx + u[i] * TH * ny;
  }
  // the ground point (on the horizontal plane through the target) under a screen position
  function groundUnder(sx, sy, out) {
    rayAt(sx, sy);
    let s = ray[1] < -1e-3 ? (cam.y - pos[1]) / ray[1] : 1e9;
    s = Math.min(s, cam.d * 2.6);        // towards the horizon the plane runs away: keep the grip finite
    out[0] = pos[0] + ray[0] * s; out[1] = pos[2] + ray[2] * s;
  }
  function clampCam() {
    cam.el = Math.min(78 * DEG, Math.max(9 * DEG, cam.el));
    cam.d = Math.min(dMax, Math.max(2.4, cam.d));
    cam.x = Math.min(box.x1 - 1, Math.max(box.x0 + 1, cam.x)); cam.z = Math.min(box.z1 - 1, Math.max(box.z0 + 1, cam.z));
    for (let k = 0; k < 5; k++) { // keep the target over the land itself, not just its bounding box
      const s = sdfAt(cam.x, cam.z); if (s <= -3) break;
      const e = 2 * KM_PER_PX, gx = sdfAt(cam.x + e, cam.z) - sdfAt(cam.x - e, cam.z), gz = sdfAt(cam.x, cam.z + e) - sdfAt(cam.x, cam.z - e), gl_ = Math.hypot(gx, gz) || 1;
      cam.x -= (gx / gl_) * (s + 3.5) * KM_PER_PX; cam.z -= (gz / gl_) * (s + 3.5) * KM_PER_PX;
    }
    cam.y = Math.max(0, smoothY(cam.x, cam.z));
    basis();
    // never let the eye sink into a mountain
    for (let k = 0; k < 12; k++) {
      const inside = pos[0] > box.x0 && pos[0] < box.x1 && pos[2] > box.z0 && pos[2] < box.z1;
      if (!inside || pos[1] > groundY(pos[0], pos[2]) + 0.35 || cam.el > 77 * DEG) break;
      cam.el += 1.5 * DEG; basis();
    }
  }
  function fitDistance() {
    const pts = [];
    for (let y = B.box.y0; y <= B.box.y1; y += 6) for (let x = B.box.x0; x <= B.box.x1; x += 6) {
      const i = y * W + x; if (!B.inside[i]) continue;
      if (B.sdfPx[i] > -7 || yCPU[i] > 2.2) pts.push((x + 0.5) * KM_PER_PX, yCPU[i], (y + 0.5) * KM_PER_PX);
    }
    const keep = cam.d; let lo = 20, hi = 500;
    const fits = (d) => {
      cam.d = d; basis();
      for (let i = 0; i < pts.length; i += 3) {
        if (!project(pts[i], pts[i + 1], pts[i + 2])) return false;
        if (scr[0] < cssW * 0.03 || scr[0] > cssW * 0.97 || scr[1] > cssH * 0.94 || scr[1] < cssH * 0.2) return false;
      }
      return true;
    };
    for (let k = 0; k < 18; k++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
    cam.d = keep; basis();
    return hi;
  }

  // ---- labels
  const labels = places.map((p) => {
    const el = document.createElement('button');
    el.type = 'button'; el.className = `lb p${p.priority}`;
    el.innerHTML = '<span class="nm"></span><span class="alt"></span>';
    el.firstChild.textContent = p.name;
    el.lastChild.textContent = `${p.altitude.toLocaleString('ca-ES')} m`;
    labelsEl.appendChild(el);
    return { p, el, w: 0, h: 0, shown: false, sx: 0, sy: 0, on: false };
  });
  labels.sort((a, b) => b.p.priority - a.p.priority || a.p.name.localeCompare(b.p.name));
  const measure = () => { for (const l of labels) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; } };
  measure();
  const placed = new Float32Array(labels.length * 4);
  function hidden(p) { // is the place behind a ridge?
    const dx = pos[0] - p.x, dy = pos[1] - (p.y + 0.06), dz = pos[2] - p.z, len = Math.hypot(dx, dy, dz);
    const n = Math.min(40, Math.ceil(len / 0.35)), st = Math.min(len, 22) / n;
    for (let i = 1; i <= n; i++) {
      const t = (i * st) / len, x = p.x + dx * t, z = p.z + dz * t, y = p.y + 0.06 + dy * t;
      if (y > B.yMax) break;
      if (x < box.x0 || x > box.x1 || z < box.z0 || z > box.z1) break;
      if (groundY(x, z) > y + 0.02) return true;
    }
    return false;
  }
  let selected = null, farLabels = false;
  function layoutLabels() {
    let n = 0;
    const far = cam.d > dMax * 0.62, minPri = cam.d > 45 ? 2 : 1;      // hamlets join in once the valley fills the screen
    if (far !== farLabels) { farLabels = far; labelsEl.classList.toggle('far', far); measure(); }
    for (const l of labels) {
      let show = l.on || l.p.priority >= minPri;
      if (show) show = project(l.p.x, l.p.y + 0.05, l.p.z) && scr[0] > -40 && scr[0] < cssW + 40 && scr[1] > 30 && scr[1] < cssH + 20;
      let x = 0, y = 0;
      if (show) {
        x = scr[0] - l.w / 2; y = scr[1] - l.h + 4;
        if (!l.on && hidden(l.p)) show = false;
      }
      if (show && !l.on) {
        const pad = l.p.priority >= 3 ? 1 : 3;
        for (let k = 0; k < n; k++) { const j = k * 4; if (x < placed[j + 2] + pad && x + l.w + pad > placed[j] && y < placed[j + 3] + pad && y + l.h + pad > placed[j + 1]) { show = false; break; } }
      }
      if (show) { const j = n++ * 4; placed[j] = x; placed[j + 1] = y; placed[j + 2] = x + l.w; placed[j + 3] = y + l.h; }
      if (show) { l.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`; }
      if (show !== l.shown) { l.shown = show; l.el.classList.toggle('show', show); }
    }
  }
  function select(l) {
    if (selected && selected !== l) { selected.on = false; selected.el.classList.remove('on'); }
    if (l) { l.on = !l.on; l.el.classList.toggle('on', l.on); selected = l.on ? l : null; } else selected = null;
    measure(); camDirty = true; kick();
  }

  // ---- size & quality
  let motionPx = 170000, idlePx = 430000, lowW = 1, lowH = 1, allocW = 0, allocH = 0;
  function resize() {
    cssW = stage.clientWidth; cssH = stage.clientHeight; aspect = cssW / cssH;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    fullW = Math.max(2, Math.round(cssW * dpr)); fullH = Math.max(2, Math.round(cssH * dpr));
    if (canvas.width !== fullW || canvas.height !== fullH) { canvas.width = fullW; canvas.height = fullH; }
    if (allocW !== fullW || allocH !== fullH) {
      allocW = fullW; allocH = fullH;
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, lowTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, allocW, allocH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, lowTex, 0);
    }
    shift = aspect < 1 ? -0.34 : -0.3;
    const fit = fitDistance(); dMax = fit * 1.12;
    if (!started) { cam.d = dGoal = fit; }
    clampCam(); camDirty = true; kick();
  }

  let cloudX = 40, cloudZ = 10, time = 0;
  function render(moving) {
    const budget = moving ? motionPx : idlePx;
    const sc = Math.min(1, Math.sqrt(budget / (fullW * fullH)));
    lowW = Math.max(48, Math.round(fullW * sc)); lowH = Math.max(48, Math.round(fullH * sc));
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, lowW, lowH);
    gl.useProgram(scene.p);
    const s = scene.u;
    gl.uniform3f(s.uCam, pos[0], pos[1], pos[2]); gl.uniform3f(s.uF, f[0], f[1], f[2]);
    gl.uniform3f(s.uR, r[0] * TH * aspect, r[1] * TH * aspect, r[2] * TH * aspect); gl.uniform3f(s.uU, u[0] * TH, u[1] * TH, u[2] * TH);
    gl.uniform2f(s.uRes, lowW, lowH); gl.uniform2f(s.uOff, cloudX, cloudZ);
    gl.uniform1f(s.uPix, (2 * TH) / lowH); gl.uniform1f(s.uShift, shift); gl.uniform1f(s.uCamDist, cam.d); gl.uniform1f(s.uTime, time); gl.uniform1f(s.uHd, cam.d * Math.cos(cam.el));
    { const k = 1 - Math.min(1, Math.max(0, Math.max(4.4 - pos[1], pos[1] - 8.0)) / 3.0); gl.uniform1f(s.uPuffHole, k * k * (3 - 2 * k)); }
    gl.uniform1i(s.uSteps, moving ? 72 : 110); gl.uniform1i(s.uShadowSteps, moving ? 10 : 22); gl.uniform1i(s.uPuffSteps, moving ? 30 : 52); gl.uniform1i(s.uSeaSteps, moving ? 56 : 80);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, fullW, fullH);
    gl.useProgram(up.p);
    gl.uniform2f(up.u.uLow, lowW, lowH); gl.uniform2f(up.u.uFull, fullW, fullH); gl.uniform1f(up.u.uSharp, Math.max(1, fullH / lowH / 1.25));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // ---- gestures
  const pointers = new Map();
  const grab = [0, 0], tmp = [0, 0];
  let vx = 0, vz = 0, lastMoveT = 0, tapLabel = null, downX = 0, downY = 0, moved = false, mode = null;
  let pinch = null, camDirty = true, lastInput = 0;
  const touchInput = () => { lastInput = performance.now(); camDirty = true; kick(); };
  function panTo(sx, sy) { // move the target so that the grabbed ground point sits under (sx, sy)
    groundUnder(sx, sy, tmp);
    cam.x += grab[0] - tmp[0]; cam.z += grab[1] - tmp[1];
  }
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('a')) return;
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
    vx = vz = 0;
    if (pointers.size === 1) {
      downX = e.clientX; downY = e.clientY; moved = false;
      const lb = e.target.closest('.lb'); tapLabel = lb ? labels.find((l) => l.el === lb) : null;
      mode = e.pointerType === 'mouse' && (e.button === 2 || e.ctrlKey || e.shiftKey) ? 'orbit' : 'pan';
      basis(); groundUnder(e.clientX, e.clientY, grab);
      stage.classList.add('drag');
    } else if (pointers.size === 2) {
      const [a, b] = pointers.values();
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, kind: null, acc: 0 };
      for (const p of pointers.values()) { p.sx = p.x; p.sy = p.y; }
      moved = true; mode = 'pinch';
    }
    e.preventDefault();
  });
  stage.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId); if (!p) return;
    const px = p.x, py = p.y; p.x = e.clientX; p.y = e.clientY;
    const now = performance.now();
    if (pointers.size === 1) {
      if (!moved && Math.hypot(e.clientX - downX, e.clientY - downY) < 7) return;
      moved = true;
      if (mode === 'orbit') { cam.az -= (p.x - px) * 0.006; cam.el += (p.y - py) * 0.005; }
      else {
        const ox = cam.x, oz = cam.z; basis(); panTo(p.x, p.y); clampCam();
        const dt = Math.max(4, now - lastMoveT) / 1000; const k = 0.5;
        vx = vx * (1 - k) + ((cam.x - ox) / dt) * k; vz = vz * (1 - k) + ((cam.z - oz) / dt) * k;
      }
      lastMoveT = now;
    } else if (pointers.size === 2 && pinch) {
      const [a, b] = pointers.values();
      const dist = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      if (!pinch.kind) { // decide once: tilt (two fingers sliding vertically together) or pinch / twist / pan
        const day = a.y - a.sy, dby = b.y - b.sy, dax = a.x - a.sx, dbx = b.x - b.sx;
        const travel = Math.max(Math.hypot(dax, day), Math.hypot(dbx, dby));
        if (travel > 9) {
          const together = day * dby > 0 && Math.abs(day) > 1.6 * Math.abs(dax) && Math.abs(dby) > 1.6 * Math.abs(dbx);
          const startDist = Math.hypot(a.sx - b.sx, a.sy - b.sy);
          pinch.kind = together && Math.abs(dist - startDist) < 0.5 * Math.abs(day + dby) * 0.5 + 6 ? 'tilt' : 'pinch';
          pinch.dist = dist; pinch.ang = ang; pinch.cx = cx; pinch.cy = cy;
        }
      } else if (pinch.kind === 'tilt') {
        cam.el += (cy - pinch.cy) * 0.0045; pinch.cy = cy; pinch.cx = cx;
      } else {
        basis(); groundUnder(pinch.cx, pinch.cy, grab);
        cam.d *= pinch.dist / Math.max(dist, 1); dGoal = cam.d;
        let da = ang - pinch.ang; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
        cam.az -= da;
        clampCam(); dGoal = cam.d; panTo(cx, cy);
        pinch.dist = dist; pinch.ang = ang; pinch.cx = cx; pinch.cy = cy;
      }
    }
    clampCam(); touchInput();
  });
  const end = (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size === 0) {
      stage.classList.remove('drag');
      if (!moved && e.type === 'pointerup') { select(tapLabel); vx = vz = 0; }
      else if (mode !== 'pan' || performance.now() - lastMoveT > 90) { vx = vz = 0; }
      pinch = null; touchInput();
    } else if (pointers.size === 1) {
      const [p] = pointers.values(); pinch = null; mode = 'pan'; vx = vz = 0;
      basis(); groundUnder(p.x, p.y, grab);
    }
  };
  stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
  stage.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('gesturestart', (e) => e.preventDefault());   // older iOS: no page zoom
  let wheelX = 0, wheelY = 0, wheeling = false;
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
    if (e.ctrlKey && !Number.isInteger(e.deltaY)) dGoal *= Math.exp(dy * 0.012); else dGoal *= Math.exp(dy * 0.0016);
    dGoal = Math.min(dMax, Math.max(2.4, dGoal));
    wheelX = e.clientX; wheelY = e.clientY; wheeling = true; touchInput();
  }, { passive: false });
  window.addEventListener('keydown', (e) => {
    const k = e.key; let used = true;
    if (k === 'ArrowLeft') cam.az -= 6 * DEG; else if (k === 'ArrowRight') cam.az += 6 * DEG;
    else if (k === 'ArrowUp') cam.el -= 3 * DEG; else if (k === 'ArrowDown') cam.el += 3 * DEG;
    else if (k === '+' || k === '=') dGoal *= 0.8; else if (k === '-') dGoal *= 1.25; else used = false;
    if (used) { dGoal = Math.min(dMax, Math.max(2.4, dGoal)); clampCam(); touchInput(); }
  });

  // ---- the loop: full rate while the camera moves, a slow cloud tick when it rests, nothing when hidden
  let raf = 0, timer = 0, lastT = 0, wasMoving = false, ema = 16.7, fastRun = 0, started = false, first = true;
  function kick() { if (!raf && !document.hidden && started) { clearTimeout(timer); timer = 0; raf = requestAnimationFrame(frame); } }
  function frame(now) {
    raf = 0;
    const dtMs = lastT ? now - lastT : 16.7; lastT = now;
    const dt = Math.min(dtMs, 100) / 1000;
    // camera easing and inertia
    let moving = pointers.size > 0 && (now - lastInput < 140);
    if (Math.abs(dGoal - cam.d) > cam.d * 0.002) {
      basis(); if (wheeling) groundUnder(wheelX, wheelY, grab);
      cam.d += (dGoal - cam.d) * (1 - Math.exp(-dt * 12));
      clampCam(); if (wheeling) { panTo(wheelX, wheelY); clampCam(); }
      moving = true;
    } else wheeling = false;
    if (pointers.size === 0 && (Math.abs(vx) + Math.abs(vz)) > cam.d * 0.004) {
      cam.x += vx * dt; cam.z += vz * dt; const k = Math.exp(-dt * 4.2); vx *= k; vz *= k; clampCam(); moving = true;
    } else if (pointers.size === 0) vx = vz = 0;
    if (camDirty) { moving = moving || (now - lastInput < 60); }
    // clouds drift; faster in absolute terms from far away so the drift reads the same on screen
    if (!reduceMotion) { const sp = 0.0032 * cam.d + 0.012; cloudX += sp * dt * 0.93; cloudZ += sp * dt * 0.36; time += dt; }
    basis();
    if (moving && wasMoving) { // adapt the marching resolution to what the device manages
      ema += (dtMs - ema) * 0.12;
      if (ema > 24) { motionPx = Math.max(70000, motionPx * 0.9); idlePx = Math.min(idlePx, motionPx * 3); ema = 19; fastRun = 0; }
      else if (ema < 17.6) { if (++fastRun > 50) { motionPx = Math.min(300000, motionPx * 1.1); fastRun = 0; } } else fastRun = 0;
    }
    render(moving);
    if (!moving) watchIdleCost(now);
    if (camDirty || moving) { layoutLabels(); camDirty = false; }
    wasMoving = moving;
    if (first) { first = false; document.documentElement.dataset.ready = 'true'; }
    if (document.hidden) return;
    if (moving) raf = requestAnimationFrame(frame);
    else if (!reduceMotion) timer = setTimeout(() => { timer = 0; lastT = 0; cloudStep(); raf = requestAnimationFrame(frame); }, 60);
  }
  // Resting frames are marched at a higher resolution; a GPU fence tells how long one really takes,
  // and the resolution follows so that the slow cloud tick never keeps the GPU busy.
  let fence = null, fenceT = 0, calm = 0, late = 0, warmUntil = 0;
  function watchIdleCost(now) {
    if (!warmUntil) warmUntil = now + 2500;                 // the first frames pay for shader warm-up: don't judge them
    if (fence) {
      const st = gl.clientWaitSync(fence, 0, 0), done = st === gl.ALREADY_SIGNALED || st === gl.CONDITION_SATISFIED;
      const waited = now - fenceT;
      if (!done) {
        if (waited > 45) { gl.deleteSync(fence); fence = null; calm = 0; if (++late >= 2 && now > warmUntil) { idlePx = Math.max(motionPx, idlePx * 0.8); late = 0; } }
        return;
      }
      gl.deleteSync(fence); fence = null; late = 0;
      if (waited < 90 && ++calm > 60 && idlePx < 700000) { idlePx = Math.min(700000, idlePx * 1.08); calm = 0; }
    }
    fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); fenceT = now;
  }
  // between ticks no frames are counted, so advance the clouds by the tick length
  function cloudStep() { const dt = 0.06, sp = 0.0032 * cam.d + 0.012; cloudX += sp * dt * 0.93; cloudZ += sp * dt * 0.36; time += dt; }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; clearTimeout(timer); timer = 0; lastT = 0; } else kick(); });
  gl.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); cancelAnimationFrame(raf); clearTimeout(timer); });
  gl.canvas.addEventListener('webglcontextrestored', () => location.reload());

  // deep-link / test hook: ?v=x,z,d,az,el  (km, km, km, degrees, degrees)
  const setView = (v) => { if (v.x != null) cam.x = v.x; if (v.z != null) cam.z = v.z; if (v.d != null) cam.d = dGoal = v.d; if (v.az != null) cam.az = v.az * DEG; if (v.el != null) cam.el = v.el * DEG; clampCam(); dGoal = cam.d; touchInput(); };
  // timing probe for development: milliseconds of GPU work per frame (forces a sync, so only on demand)
  const bench = (moving, n = 20) => { const px = new Uint8Array(4); render(moving); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const t0 = performance.now(); for (let i = 0; i < n; i++) { render(moving); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } return { ms: +((performance.now() - t0) / n).toFixed(2), lowW, lowH }; };
  window.__vol = { cam, setView, places, bench, stats: () => ({ lowW, lowH, fullW, fullH, motionPx, idlePx, ema }) };

  new ResizeObserver(resize).observe(stage);
  resize();
  const q = new URLSearchParams(location.search).get('v');
  started = true;
  if (q) { const [x, z, d, az, el] = q.split(',').map(Number); setView({ x, z, d, az, el }); }
  kick();
}

main().catch((err) => { console.error(err); msg.textContent = 'No s’ha pogut pintar la vall.'; msg.classList.add('err'); });
