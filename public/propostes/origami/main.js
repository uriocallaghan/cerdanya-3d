// Origami — the Cerdanya folded from a single printed sheet. Raw WebGL2, no libraries.
// The page reads a baked adaptive triangulation of the valley, prints it, folds it, lights it like paper
// under a soft lamp, and lets you turn the model in your hands.
import { program, vao, instances, mat4, ortho, lookAt, multiply } from './glu.js';
import { sheetVS, sheetFS, depthFS, thingVS, thingFS, stageVS, stageFS, threadVS, threadFS } from './shaders.js';
import { buildSheet, STRIDE, LIFT, THICK, BASE_M } from './sheet.js';
import { printAtlas, printLines, printFootprint, CELLS } from './print.js';
import { MODELS, place } from './things.js';
import { Camera } from './camera.js';
import { Labels } from './labels.js';

const canvas = document.getElementById('scene');
const wait = document.getElementById('wait');
const foldButton = document.getElementById('fold');
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance' });
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const STAGE_R = 47;             // km: where the table sheet folds up into the sky
const MOTIF_KM = 0.6;           // size of one printed motif on the ground
const FIBRE_KM = 3.4;           // size of the fibre tile
const SUN_AZ = (150 * Math.PI) / 180, SUN_EL = (37 * Math.PI) / 180; // from the south-south-east, mid-morning
const SUN = [Math.sin(SUN_AZ) * Math.cos(SUN_EL), Math.cos(SUN_AZ) * Math.cos(SUN_EL), Math.sin(SUN_EL)];
const STAGGER = 0.9, OVERSHOOT = 1.15;

if (!gl) {
  wait.textContent = 'Aquest navegador no pot dibuixar la maqueta (cal WebGL 2).';
} else {
  start().catch((e) => { console.error(e); wait.textContent = 'No s’ha pogut plegar el paper.'; });
}

async function start() {
  const small = Math.min(innerWidth, innerHeight) < 700;
  const query = new URLSearchParams(location.search);
  const level = query.get('mesh') ?? (small ? 's' : 'm');
  const [buf, extras, geo, lines] = await Promise.all([
    fetch(`./data/mesh-${level}.bin`).then((r) => r.arrayBuffer()),
    fetch('./data/extras.json').then((r) => r.json()),
    fetch('/data/places.geojson').then((r) => r.json()),
    fetch('./data/lines.webp').then((r) => r.blob()).then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).catch(() => createImageBitmap(b))),
  ]);
  const sheet = buildSheet(buf, extras);
  const places = [];
  for (const f of geo.features) {
    const [x, y] = sheet.project(f.geometry.coordinates[0], f.geometry.coordinates[1]);
    const z = sheet.heightAt(x, y); if (z === null) continue;
    const measured = typeof f.properties.altitude === 'number';
    places.push({ name: f.properties.name, x, y, z, priority: f.properties.priority ?? 1, measured, altitude: measured ? f.properties.altitude : (z / sheet.exag) * 1000 + BASE_M });
  }

  // ---- programs -------------------------------------------------------------------------------------------
  const SHEET_ATTR = ['aPos', 'aGrad', 'aAlt', 'aFold', 'aCol', 'aPrint', 'aDrop'];
  const THING_ATTR = ['aPos', 'aNor', 'aCol', 'iA', 'iB'];
  const pSheet = program(gl, sheetVS(false), sheetFS, SHEET_ATTR), pSheetDepth = program(gl, sheetVS(true), depthFS, SHEET_ATTR);
  const pThing = program(gl, thingVS(false), thingFS, THING_ATTR), pThingDepth = program(gl, thingVS(true), depthFS, THING_ATTR);
  const pStage = program(gl, stageVS, stageFS, ['aPos']), pThread = program(gl, threadVS, threadFS, ['aPos', 'aPhase']);

  // ---- geometry -------------------------------------------------------------------------------------------
  const facets = vao(gl, sheet.data, STRIDE, [[0, 3, 0], [1, 2, 3], [2, 3, 5], [3, 3, 8], [4, 3, 11], [5, 4, 14]]);
  const facetCount = sheet.nT * 3;
  const rim = vao(gl, sheet.side, 4, [[0, 3, 0], [6, 1, 3]]);
  const rimCount = sheet.side.length / 4;

  const budget = small ? { firs: 2.3, herds: 12 } : { firs: 3.0, herds: 18 };
  const placed = place(sheet, places, extras, budget);
  const groups = [];
  let sunBuffer = null;
  for (const [name, make] of Object.entries(MODELS)) {
    const inst = placed[name]; if (!inst || !inst.length) continue;
    const mesh = make(), v = vao(gl, mesh, 9, [[0, 3, 0], [1, 3, 3], [2, 3, 6]]);
    const ib = instances(gl, v.va, inst, 8, [[3, 4, 0], [4, 4, 4]]);
    if (name === 'sun') sunBuffer = { buf: ib, data: inst };
    groups.push({ name, va: v.va, verts: mesh.length / 9, count: inst.length / 8, mode: name === 'sun' ? 2 : name.startsWith('cloud') ? 1 : 0, glow: name === 'sun' ? 1 : name.startsWith('cloud') ? 0.5 : 0 });
  }
  const threads = vao(gl, placed.threads, 5, [[0, 4, 0], [1, 1, 4]]);
  const threadCount = placed.threads.length / 5;

  // stage: the table, and the sheet of sky that turns up behind the valley (placed by the shader, always facing us)
  const stage = vao(gl, new Float32Array([-900, -900, 0, 900, -900, 0, 900, 900, 0, -900, -900, 0, 900, 900, 0, -900, 900, 0, -1, 0, 1, 1, 0, 1, 1, 1, 1, -1, 0, 1, 1, 1, 1, -1, 1, 1]), 3, [[0, 3, 0]]);
  const stageCount = 12;

  // ---- textures -------------------------------------------------------------------------------------------
  const texPrint = printAtlas(gl);
  const texOver = printLines(gl, lines);
  const texFoot = printFootprint(gl, sheet);
  const SHADOW = small ? 1536 : 2048;
  const texShadow = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texShadow);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  const fbShadow = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbShadow);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texShadow, 0);
  gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  // the lamp: an orthographic view that holds the sheet and everything hanging over it
  const lightVP = mat4();
  {
    const view = mat4(), proj = mat4(), E = 160;
    lookAt(view, SUN[0] * E, SUN[1] * E, SUN[2] * E, 0, 0, 0, 0, 0, 1);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let c = 0; c < 8; c++) {
      const x = c & 1 ? 38 : -38, y = c & 2 ? 36 : -36, z = c & 4 ? 26 : -0.5;
      const lx = view[0] * x + view[4] * y + view[8] * z + view[12], ly = view[1] * x + view[5] * y + view[9] * z + view[13], lz = view[2] * x + view[6] * y + view[10] * z + view[14];
      x0 = Math.min(x0, lx); x1 = Math.max(x1, lx); y0 = Math.min(y0, ly); y1 = Math.max(y1, ly); z0 = Math.min(z0, lz); z1 = Math.max(z1, lz);
    }
    ortho(proj, x0, x1, y0, y1, -z1 - 1, -z0 + 1);
    multiply(lightVP, proj, view);
  }

  // ---- camera, names ---------------------------------------------------------------------------------------
  let dirty = true, shadowDirty = true, running = false;
  const invalidate = () => { dirty = true; if (!running) { running = true; lastFrame = 0; requestAnimationFrame(frame); } };
  const camera = new Camera(canvas, () => { kick(); shadowDirty = true; invalidate(); });
  const labels = new Labels(document.getElementById('labels'), places);
  let fitDist = 120, sunAt = [7, 19];
  const frameCamera = (first) => {
    const dpr = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    camera.resize(w, h);
    const tall = h > w * 1.15;
    const keep = { h: camera.heading, p: camera.pitch, t: [...camera.target], d: camera.dist };
    camera.heading = tall ? 1.02 : 0.24; camera.pitch = tall ? 0.76 : 0.45;
    // a lens shift sets the sheet low in the frame, so the sky shows above it
    camera.shift = tall ? 0.2 : 0.27; camera.target[0] = 0; camera.target[1] = 0; camera.target[2] = 1.3;
    sunAt = tall ? [7, 19.5] : [29, 10.5];
    fitDist = fitTo(camera, sheet, tall ? [0.03, 0.2, 0.1] : [0.045, 0.2, 0.045]);
    camera.maxDist = fitDist * 1.45; camera.minDist = 13;
    if (first) camera.dist = fitDist;
    else { camera.heading = keep.h; camera.pitch = keep.p; camera.target = keep.t; camera.dist = Math.min(keep.d, camera.maxDist); }
    camera.reach = sheet.radius * 0.8;
    invalidate();
  };

  // ---- folding ---------------------------------------------------------------------------------------------
  let folded = true, foldT = calm ? 1 : 0, over = OVERSHOOT, drop = calm ? 0 : 1, opened = 0;
  let swayEnergy = 0, swayAmp = 0, swayTime = 0;
  const kick = () => { if (!calm) swayEnergy = Math.max(swayEnergy, 1); };
  const foldAt = (x, y) => {
    const d = Math.min(1, Math.hypot(x, y) / sheet.radius), t = Math.min(1, Math.max(0, foldT * (1 + STAGGER) - d * STAGGER)) - 1;
    return 1 + (over + 1) * t * t * t + over * t * t;
  };
  foldButton.addEventListener('click', () => {
    folded = !folded; over = folded ? OVERSHOOT : 0;
    foldButton.setAttribute('aria-pressed', String(folded));
    foldButton.querySelector('span').textContent = folded ? 'Desplega' : 'Plega';
    if (calm) foldT = folded ? 1 : 0;
    shadowDirty = true; kick(); invalidate();
  });

  // a tap (not a drag) on a name opens it
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener('pointerup', (e) => {
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8 && performance.now() - down.t < 500 && labels.tap(e.clientX, e.clientY)) invalidate();
    down = null;
  });

  // ---- drawing ---------------------------------------------------------------------------------------------
  const foldU = new Float32Array(4), swayU = new Float32Array(4);
  const overRect = [sheet.rect[0], sheet.rect[1], 1 / sheet.rect[2], 1 / sheet.rect[3]];
  const footRect = [sheet.rect[0] - 0.125 * sheet.rect[2], sheet.rect[1] - 0.125 * sheet.rect[3], 0.8 / sheet.rect[2], 0.8 / sheet.rect[3]];
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, texPrint);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texOver);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, texShadow);
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, texFoot);

  const common = (P, vp) => {
    gl.useProgram(P.p);
    gl.uniformMatrix4fv(P.u.uVP, false, vp);
    if (P.u.uFoldU) gl.uniform4fv(P.u.uFoldU, foldU);
    if (P.u.uLift) gl.uniform1f(P.u.uLift, LIFT);
    if (P.u.uThick) gl.uniform1f(P.u.uThick, THICK);
    if (P.u.uSway) gl.uniform4fv(P.u.uSway, swayU);
    if (P.u.uSun) gl.uniform3fv(P.u.uSun, SUN);
    if (P.u.uLightVP) gl.uniformMatrix4fv(P.u.uLightVP, false, lightVP);
    if (P.u.uShadow) gl.uniform1i(P.u.uShadow, 2);
    if (P.u.uShadowTexel) gl.uniform1f(P.u.uShadowTexel, 1 / SHADOW);
    if (P.u.uPrint) gl.uniform1i(P.u.uPrint, 0);
    if (P.u.uEye) gl.uniform3fv(P.u.uEye, camera.eye);
    if (P.u.uSeen) { gl.uniform4f(P.u.uSeen, camera.target[0], camera.target[1], Math.sin(camera.heading), Math.cos(camera.heading)); gl.uniform1f(P.u.uPitch, camera.pitch); }
  };
  const drawSheet = (P, vp) => {
    common(P, vp);
    if (P.u.uOver) { gl.uniform1i(P.u.uOver, 1); gl.uniform4fv(P.u.uOverRect, overRect); gl.uniform2f(P.u.uOverTexel, extras.lines.size[0], 0.5 / extras.lines.range); gl.uniform2f(P.u.uTile, 1 / (MOTIF_KM * CELLS), 1 / FIBRE_KM); gl.uniform1f(P.u.uSide, 0); }
    gl.bindVertexArray(facets.va); gl.drawArrays(gl.TRIANGLES, 0, facetCount);
    if (P.u.uSide) gl.uniform1f(P.u.uSide, 1);
    gl.bindVertexArray(rim.va); gl.drawArrays(gl.TRIANGLES, 0, rimCount);
  };
  const drawThings = (P, vp) => {
    common(P, vp);
    gl.uniform2f(P.u.uFace, Math.cos(camera.heading), -Math.sin(camera.heading));
    for (const g of groups) {
      gl.uniform1i(P.u.uMode, g.mode);
      if (P.u.uGlow) gl.uniform1f(P.u.uGlow, g.glow);
      gl.bindVertexArray(g.va); gl.drawArraysInstanced(gl.TRIANGLES, 0, g.verts, g.count);
    }
  };

  // the paper sun is pinned to the backdrop, so it follows it round as the camera turns
  let sunHeading = NaN;
  const threadTail = placed.threads.subarray(placed.threads.length - 10);
  function pinSun() {
    if (!sunBuffer || (camera.heading === sunHeading && sunBuffer.z === sunAt[1])) return;
    sunHeading = camera.heading; sunBuffer.z = sunAt[1];
    const s = Math.sin(camera.heading), c = Math.cos(camera.heading), d = STAGE_R - 4.5;
    const x = s * d + c * sunAt[0], y = c * d - s * sunAt[0], z = sunAt[1], size = sunBuffer.data[3];
    sunBuffer.data[0] = x; sunBuffer.data[1] = y; sunBuffer.data[2] = z;
    gl.bindBuffer(gl.ARRAY_BUFFER, sunBuffer.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, sunBuffer.data);
    threadTail[0] = threadTail[5] = x; threadTail[1] = threadTail[6] = y; threadTail[2] = z + size * 1.9;
    gl.bindBuffer(gl.ARRAY_BUFFER, threads.buf); gl.bufferSubData(gl.ARRAY_BUFFER, (placed.threads.length - 10) * 4, threadTail);
  }

  function render() {
    foldU[0] = foldT; foldU[1] = over; foldU[2] = 1 / sheet.radius; foldU[3] = STAGGER;
    swayU[0] = swayAmp * 0.7; swayU[1] = swayTime; swayU[2] = drop * drop * 60;
    pinSun();
    if (shadowDirty) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbShadow);
      gl.viewport(0, 0, SHADOW, SHADOW);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3);
      drawSheet(pSheetDepth, lightVP); drawThings(pThingDepth, lightVP);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      shadowDirty = false;
    }
    camera.update();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.24, 0.53, 0.86, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    drawSheet(pSheet, camera.vp);
    drawThings(pThing, camera.vp);
    common(pStage, camera.vp);
    gl.uniform1i(pStage.u.uFoot, 3); gl.uniform4fv(pStage.u.uOverRect, footRect); gl.uniform1f(pStage.u.uRadius, STAGE_R); gl.uniform1f(pStage.u.uFlat, 1 - Math.min(1, foldT)); gl.uniform2f(pStage.u.uAhead, Math.sin(camera.heading), Math.cos(camera.heading));
    gl.bindVertexArray(stage.va); gl.drawArrays(gl.TRIANGLES, 0, stageCount);
    common(pThread, camera.vp);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    gl.bindVertexArray(threads.va); gl.drawArrays(gl.LINES, 0, threadCount);
    gl.depthMask(true); gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    labels.layout(camera, fitDist / camera.dist, foldAt);
  }

  let lastFrame = 0, ready = false;
  function frame(now) {
    const dt = lastFrame ? Math.min(0.05, (now - lastFrame) / 1000) : 0.016; lastFrame = now;
    let busy = camera.step(dt);
    if (busy) dirty = shadowDirty = true;
    const goal = folded ? 1 : 0;
    if (foldT !== goal) {
      foldT = folded ? Math.min(1, foldT + dt / 2.1) : Math.max(0, foldT - dt / 1.6);
      shadowDirty = dirty = busy = true;
    }
    if (ready && drop > 0) { opened += dt; drop = Math.max(0, 1 - Math.max(0, opened - 0.15) / 1.8); shadowDirty = dirty = busy = true; }
    if (swayEnergy > 0.004 || swayAmp > 0.004) {
      swayTime += dt; swayAmp += (swayEnergy - swayAmp) * (1 - Math.exp(-dt * 2.5)); swayEnergy *= Math.exp(-dt / 1.7);
      shadowDirty = dirty = busy = true;
    }
    if (dirty) { dirty = false; render(); }
    if (!ready) {
      ready = true; document.documentElement.dataset.ready = 'true';
      if (!calm) { kick(); busy = true; }
    }
    if (busy || dirty) requestAnimationFrame(frame); else running = false;
  }

  addEventListener('resize', () => frameCamera(false));
  document.addEventListener('visibilitychange', () => { lastFrame = 0; if (!document.hidden) invalidate(); });
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => location.reload());
  frameCamera(true);
  // for looking around while designing: ?h=heading&p=pitch&z=zoom&x=..&y=..&flat
  if (query.has('h')) camera.heading = +query.get('h');
  if (query.has('p')) camera.pitch = +query.get('p');
  if (query.has('z')) camera.dist = fitDist / +query.get('z');
  if (query.has('x')) { camera.target[0] = +query.get('x'); camera.target[1] = +query.get('y'); }
  if (query.has('flat')) { foldT = 0.001; foldButton.click(); }
  if (query.has('debug')) window.__origami = { camera, sheet, places, placed, invalidate, draw: () => { shadowDirty = true; render(); gl.finish(); } };
}

/** Distance from which every corner of the folded sheet falls inside the padded view. pad = [sides, top, bottom]. */
function fitTo(camera, sheet, [padX, padTop, padBottom]) {
  const out = [0, 0, 0], { X, Y, Z } = sheet;
  let lo = 20, hi = 500;
  for (let i = 0; i < 24; i++) {
    camera.dist = (lo + hi) / 2; camera.update();
    let ok = true;
    for (let v = 0; v < X.length && ok; v++) {
      if (!camera.project(X[v], Y[v], Z[v] + LIFT, out)) { ok = false; break; }
      ok = out[0] > camera.width * padX && out[0] < camera.width * (1 - padX) && out[1] > camera.height * padTop && out[1] < camera.height * (1 - padBottom);
    }
    if (ok) hi = camera.dist; else lo = camera.dist;
  }
  return hi;
}
