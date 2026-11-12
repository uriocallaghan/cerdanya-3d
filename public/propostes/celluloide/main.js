// Cel·luloide — the Cerdanya valley as a living background painting.
// A small real-time renderer in raw WebGL2: no map library, no dependencies.
import { TERRAIN_VS, TERRAIN_FS, SKY_VS, SKY_FS, CLOUD_VS, CLOUD_FS } from './shaders.js';
import { loadValley, program, texture, EXAG, KM, SEA } from './terrain.js';
import { makeNoise, makeDabs } from './noise.js';
import { makeCloudAtlas, cloudField, CLOUD_COLS, CLOUD_ROWS } from './clouds.js';
import { createCamera } from './camera.js';
import { createLabels } from './labels.js';

const RAD = Math.PI / 180;
const stage = document.getElementById('stage'), canvas = document.getElementById('cel'), veil = document.getElementById('veil');
// Optional start view in the hash, e.g. #at=Puigcerdà&d=14&b=20&p=66 (place, distance km, bearing°, pitch°).
const q = new URLSearchParams(location.hash.slice(1) || location.search.slice(1));
const num = (k, d) => (q.has(k) ? parseFloat(q.get(k)) : d);
const phone = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;

// The sun: a low, warm morning sun from the east-south-east. x east, y up, z south.
const SUN_AZ = num('sun', 115) * RAD, SUN_EL = num('el', 30) * RAD;
const SUN = new Float32Array([Math.sin(SUN_AZ) * Math.cos(SUN_EL), Math.sin(SUN_EL), -Math.cos(SUN_AZ) * Math.cos(SUN_EL)]);
const HAZE = new Float32Array([0.87, 0.925, 0.965]);

function fail(err) {
  console.error(err);
  veil.classList.add('err');
  veil.firstElementChild.textContent = 'No s’ha pogut pintar la vall en aquest dispositiu.';
}

async function start() {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 not available');
  const dprCap = phone ? 1.5 : 2;
  const quad = gl.createVertexArray(); gl.bindVertexArray(quad);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const card = gl.createVertexArray(); gl.bindVertexArray(card);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  const terrainP = program(gl, TERRAIN_VS, TERRAIN_FS, 'terrain'), skyP = program(gl, SKY_VS, SKY_FS, 'sky'), cloudP = program(gl, CLOUD_VS, CLOUD_FS, 'cloud');
  const noiseTex = texture(gl, { width: 256, height: 256, data: makeNoise(256), mips: true, repeat: true });
  const dabsTex = texture(gl, { width: 512, height: 512, data: makeDabs(512, 20), mips: true, repeat: true });
  const atlas = makeCloudAtlas(phone ? 384 : 512);
  const atlasTex = texture(gl, { width: atlas.width, height: atlas.height, data: atlas.data, mips: true });
  const clouds = cloudField();

  const valley = await loadValley(gl, quad, { sun: SUN, cell: phone ? 3 : 2 });
  const cam = createCamera(stage, valley);
  const labels = createLabels(document.getElementById('labels'), valley.places);
  cam.onTap = (e, target) => { const lb = target?.closest?.('.lb'); labels.select(lb || null); if (!lb) cam.doubleTap(e); labelsDirty = true; };

  let labelsDirty = true, debug = num('debug', 0);
  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight, dpr = Math.min(devicePixelRatio || 1, dprCap);
    canvas.width = Math.max(2, Math.round(w * dpr)); canvas.height = Math.max(2, Math.round(h * dpr));
    cam.resize(w, h);
  }
  resize();
  const tall = stage.clientWidth < stage.clientHeight;      // on a phone, look up the valley; on a wide screen, across it
  cam.frame(num('b', tall ? 55 : 12) * RAD, num('p', tall ? 40 : 45) * RAD);
  {
    const pl = q.has('at') && valley.places.find((p) => p.name === q.get('at'));
    if (pl || q.has('d')) cam.jump({ ...(pl ? { tx: pl.x, tz: pl.z } : {}), dist: num('d', cam.s.dist) });
  }
  let sized = `${stage.clientWidth}x${stage.clientHeight}`;
  new ResizeObserver(() => {
    const now = `${stage.clientWidth}x${stage.clientHeight}`; if (now === sized) return; sized = now;
    const keep = { ...cam.s }; resize(); cam.frame(cam.s.bearing, cam.s.pitch); cam.jump(keep); labelsDirty = true;
  }).observe(stage);

  const L = new Float32Array(3), terrainTex = [valley.heightTex, valley.reliefTex, valley.classTex, noiseTex, dabsTex];
  function draw(time) {
    const t = (time / 1000) % 4000, u = terrainP.u, e = cam.eye;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    const radPerPx = (2 * cam.tanY) / canvas.height;

    // the valley
    gl.useProgram(terrainP.p);
    for (let i = 0; i < 5; i++) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, terrainTex[i]); }
    gl.uniform1i(u.uH, 0); gl.uniform1i(u.uRelief, 1); gl.uniform1i(u.uClass, 2); gl.uniform1i(u.uNoise, 3); gl.uniform1i(u.uDabs, 4);
    gl.uniformMatrix4fv(u.uVP, false, cam.vp); gl.uniform3fv(u.uEye, e); gl.uniform3fv(u.uSun, SUN); gl.uniform3fv(u.uHaze, HAZE);
    gl.uniform4f(u.uP, t, radPerPx, cam.horizon, cam.seaY); gl.uniform4f(u.uG, cam.bend, EXAG, KM, SEA - 0.45); gl.uniform1f(u.uDebug, debug); gl.uniform2fv(u.uFwd, cam.fwdH);
    gl.bindVertexArray(valley.vao); gl.drawElements(gl.TRIANGLES, valley.count, gl.UNSIGNED_INT, 0);

    // sky and cloud sea, behind everything
    gl.depthMask(false);
    gl.useProgram(skyP.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    gl.uniform1i(skyP.u.uNoise, 0); gl.uniform2fv(skyP.u.uFwd, cam.fwdH);
    gl.uniform3fv(skyP.u.uCamR, cam.camR); gl.uniform3fv(skyP.u.uCamU, cam.camU); gl.uniform3fv(skyP.u.uCamF, cam.fwd);
    gl.uniform3fv(skyP.u.uEye, e); gl.uniform3fv(skyP.u.uSun, SUN); gl.uniform3fv(skyP.u.uHaze, HAZE);
    gl.uniform4f(skyP.u.uP, t, radPerPx, cam.bend, cam.seaY); gl.uniform2f(skyP.u.uShift, 0, cam.shift);
    gl.bindVertexArray(quad); gl.drawArrays(gl.TRIANGLES, 0, 3);

    // the cumulus, standing on the horizon
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(cloudP.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, atlasTex); gl.uniform1i(cloudP.u.uAtlas, 0);
    gl.uniformMatrix4fv(cloudP.u.uVPr, false, cam.vpRot); gl.uniform3fv(cloudP.u.uHaze, HAZE);
    gl.uniform2f(cloudP.u.uHor, cam.horizonSlope, cam.s.bearing);
    gl.bindVertexArray(card);
    for (const c of clouds) {
      const az = c.az + t * c.drift;
      // is it in view at all? compare with where the camera looks
      let da = (az - cam.s.bearing) % (2 * Math.PI); if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
      if (Math.abs(da) > Math.atan(cam.tanY * cam.aspect) + c.w * 0.5 + 0.1) continue;
      // light in the cloud's own frame (x right, y up, z towards us), pushed a little overhead so every heap shows its modelling
      const lx = SUN[0] * Math.cos(az) + SUN[2] * Math.sin(az), lz = -(SUN[0] * Math.sin(az) - SUN[2] * Math.cos(az));
      L[0] = lx * 0.75; L[1] = SUN[1] + 0.42; L[2] = lz * 0.3 + 0.32;
      const ll = Math.hypot(L[0], L[1], L[2]); L[0] /= ll; L[1] /= ll; L[2] /= ll;
      gl.uniform3fv(cloudP.u.uL, L); gl.uniform2f(cloudP.u.uFar, c.far, c.lift);
      gl.uniform4f(cloudP.u.uCloud, az, c.w, c.h, c.lift);
      gl.uniform4f(cloudP.u.uRect, (c.shape % CLOUD_COLS) / CLOUD_COLS, Math.floor(c.shape / CLOUD_COLS) / CLOUD_ROWS, 1 / CLOUD_COLS, 1 / CLOUD_ROWS);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.BLEND); gl.depthMask(true); gl.bindVertexArray(null);
  }

  // Render at full rate while something moves; otherwise only the slow
  // ambient drift (cloud shadows, clouds, gusts) at a film-like 20 frames a
  // second, or not at all if the visitor prefers stillness.
  const ambient = matchMedia('(prefers-reduced-motion: reduce)').matches ? Infinity : 48;
  let last = 0, lastDraw = -1e9, raf = 0, first = true;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    const moving = cam.update(dt);
    if (!moving && !labelsDirty && now - lastDraw < ambient) return;
    lastDraw = now;
    draw(now);
    if (moving || labelsDirty) { labels.update(cam); labelsDirty = false; }
    if (first) {
      first = false;
      requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; performance.mark('cel-ready'); veil.classList.add('gone'); setTimeout(() => veil.remove(), 900); });
    }
  }
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(raf);
    if (!document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); }
  });
  document.addEventListener('gesturestart', (e) => e.preventDefault());   // iOS: no page zoom
  document.getElementById('labels').addEventListener('click', (e) => { if (e.detail === 0) { labels.select(e.target.closest('.lb')); labelsDirty = true; } });   // keyboard
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); cancelAnimationFrame(raf); });
  canvas.addEventListener('webglcontextrestored', () => location.reload());
  raf = requestAnimationFrame(frame);
  window.__cel = { cam, labels, redraw: () => { cam.compute(); cam.touch(); labelsDirty = true; }, set debug(v) { debug = v; } };
}

start().catch(fail);
