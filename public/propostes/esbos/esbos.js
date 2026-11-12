// Esbós — an animator's image board of the Cerdanya: soft pencil and loose watercolour on warm paper,
// drawn in real time on the terrain. Raw WebGL2, three passes (see shaders.js):
//   G-buffer (wash colour · normal · land-cover id · ground-anchored pencil · depth)
//   → pencil contours from the discontinuities of that buffer
//   → the page: paper, sky, watercolour with its accidents, graphite, a sketched frame.
import { GEOM_VS, GEOM_FS, QUAD_VS, LINE_FS, PAGE_FS } from './shaders.js';
import { makeNoise, makePaper, makeHatch } from './procedural.js';
import { loadTerrain, decode, lngToPx, latToPx, pxToWorldX, pxToWorldZ } from './terrain.js';
import { Camera } from './camera.js';
import { Labels } from './labels.js';

const canvas = document.getElementById('dibuix');
const stage = document.getElementById('full');
const nota = document.getElementById('nota');
const avis = document.getElementById('avis');
const DEG = Math.PI / 180;
const bench = new URLSearchParams(location.search).has('bench'); // redraw everything every frame and time it
const debug = Number(new URLSearchParams(location.search).get('debug') ?? 0); // 1 lines · 2 flat wash · 3 ground pencil
const coarse = matchMedia('(pointer: coarse)').matches;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const fail = (msg, err) => {
  if (err) console.error(String(err?.stack ?? err));
  avis.textContent = msg; avis.hidden = false;
  document.documentElement.dataset.ready = 'true';
};

const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });

// ---- small GL helpers ---------------------------------------------------------------------------------------------
function program(vs, fs, name) {
  const mk = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`${name}: ${gl.getShaderInfoLog(s)}`);
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`${name}: ${gl.getProgramInfoLog(p)}`);
  const u = {};
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    u[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}
function texture({ data, w, h, source, filter = gl.LINEAR, mip = false, wrap = gl.CLAMP_TO_EDGE }) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  if (mip) gl.generateMipmap(gl.TEXTURE_2D);
  return t;
}
const image = (url) => fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(url)))).then(decode);
async function main() {
  const [terrain, coverBmp, aiguaBmp, places] = await Promise.all([
    loadTerrain(), image('./cover.png'), image('./aigua.png'),
    fetch('/data/places.geojson').then((r) => r.json()),
  ]);

  // ---- programs, static textures, mesh ---------------------------------------------------------------------------
  const geom = program(GEOM_VS, GEOM_FS, 'geometry');
  const lines = program(QUAD_VS, LINE_FS, 'lines');
  const page = program(QUAD_VS, PAGE_FS, 'page');

  const noise = makeNoise(), paper = makePaper(), hatch = makeHatch();
  const T = {
    relief: texture({ data: terrain.relief, w: terrain.W, h: terrain.H, mip: true }),
    cover: texture({ source: coverBmp, mip: true }),
    aigua: texture({ source: aiguaBmp, mip: true }),
    noise: texture({ data: noise.data, w: noise.size, h: noise.size, mip: true, wrap: gl.REPEAT }),
    paper: texture({ data: paper.data, w: paper.size, h: paper.size, mip: true, wrap: gl.REPEAT }),
    hatch: texture({ data: hatch.data, w: hatch.size, h: hatch.size, mip: true, wrap: gl.REPEAT }),
  };
  coverBmp.close?.(); aiguaBmp.close?.();

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, terrain.mesh.positions, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, terrain.mesh.indices, gl.STATIC_DRAW);
  const indexCount = terrain.mesh.indices.length;
  gl.bindVertexArray(null);
  const quad = gl.createVertexArray();

  // ---- render targets (rebuilt on resize) -----------------------------------------------------------------------
  const R = { w: 0, h: 0, dpr: 1, gbuf: null, wash: null, info: null, depth: null, lineFbo: null, line: null };
  const target = (filter, internal = gl.RGBA8, format = gl.RGBA, type = gl.UNSIGNED_BYTE) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, R.w, R.h, 0, format, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const frame = { css: [0, 0, 1, 1] };
  let quality = 1; // lowered if the device cannot keep up while the map is being moved
  function resize() {
    const cw = stage.clientWidth, ch = stage.clientHeight;
    let dpr = Math.max(0.85, Math.min(window.devicePixelRatio || 1, 1.5) * quality);
    const budget = coarse ? 1.9e6 : 2.6e6; // pixels per pass
    if (cw * ch * dpr * dpr > budget) dpr = Math.sqrt(budget / (cw * ch));
    const w = Math.max(2, Math.round(cw * dpr)), h = Math.max(2, Math.round(ch * dpr));
    if (w === R.w && h === R.h) return;
    for (const t of [R.wash, R.info, R.depth, R.line]) if (t) gl.deleteTexture(t);
    for (const f of [R.gbuf, R.lineFbo]) if (f) gl.deleteFramebuffer(f);
    R.w = canvas.width = w; R.h = canvas.height = h; R.dpr = w / cw;
    R.wash = target(gl.LINEAR); R.info = target(gl.NEAREST);
    R.depth = target(gl.NEAREST, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT);
    R.gbuf = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.gbuf);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, R.wash, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, R.info, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, R.depth, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    R.line = target(gl.LINEAR);
    R.lineFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.lineFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, R.line, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // the sketched frame, read from the CSS margins so the handwriting and the drawing agree
    const cs = getComputedStyle(document.documentElement), num = (v) => parseFloat(cs.getPropertyValue(v)) || 0;
    const probe = getComputedStyle(document.querySelector('.capcalera'));
    const safeT = (parseFloat(probe.paddingTop) || 0) - (cw >= 760 ? 15 : 11), safeL = (parseFloat(probe.paddingLeft) || 0) - (cw >= 760 ? 30 : 18);
    const nb = getComputedStyle(nota), safeB = (parseFloat(nb.bottom) || 0) - (cw >= 760 ? 14 : 10), safeR = (parseFloat(nb.right) || 0) - (cw >= 760 ? 34 : 20);
    frame.css = [num('--marge') + safeL, num('--marge-dalt') + safeT, cw - num('--marge') - safeR, ch - num('--marge-baix') - safeB];
    cam.resize(cw, ch);
    dirty = 2;
  }

  // ---- camera, labels -------------------------------------------------------------------------------------------
  const world = (lng, lat) => [pxToWorldX(lngToPx(lng)), pxToWorldZ(latToPx(lat))];
  let dirty = 2; // 2 = redraw everything, 1 = only the page (line boil)
  let lastTouch = performance.now();
  const cam = new Camera(stage, {
    bounds: [terrain.sizeKm[0] * 0.44, terrain.sizeKm[1] * 0.42],
    onChange: () => { dirty = 2; lastTouch = performance.now(); schedule(); },
    onTap: (el) => { labels.select(el?.closest?.('.lloc') ?? null); dirty = Math.max(dirty, 1); labelsDirty = true; schedule(); },
  });
  const labels = new Labels(document.getElementById('noms'), places.features, terrain, world);
  let labelsDirty = true;
  document.getElementById('noms').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); labels.select(e.target); labelsDirty = true; schedule(); }
  });

  // opening view: from the south, the plain in the middle; closer on a phone so the valley fills the page
  {
    // A wide page looks north from the south; a tall one looks up the valley from the south-west,
    // so the plain runs away into the page instead of lying across it.
    const narrow = stage.clientWidth < stage.clientHeight * 0.9;
    cam.target = narrow ? [4.5, -4.0] : [1.5, 0.5];
    cam.yaw = (narrow ? -48 : 0) * DEG;
    cam.pitch = (narrow ? 29 : 31) * DEG;
    cam._openingNarrow = narrow;
  }
  resize();
  cam.dist = cam._openingNarrow ? (terrain.sizeKm[0] * 0.235) / cam.tanX : Math.min((terrain.sizeKm[0] * 0.49) / cam.tanX, (terrain.sizeKm[1] * 0.46) / cam.tanY);
  {
    // ?v=yaw,pitch,dist,x,z — a view to open on (degrees, km), handy for looking at a particular spot
    const v = new URLSearchParams(location.search).get('v')?.split(',').map(Number);
    if (v?.length === 5 && v.every(Number.isFinite)) { cam.yaw = v[0] * DEG; cam.pitch = v[1] * DEG; cam.dist = v[2]; cam.target = [v[3], v[4]]; }
  }
  cam.update();
  window.__cam = cam;

  const sun = (() => { const v = [-0.55, 0.52, 0.50], l = Math.hypot(...v); return v.map((c) => c / l); })();
  const octave = (want) => { const l = Math.log2(want), f = Math.floor(l); return [2 ** f, l - f]; };
  const seed = new Float32Array([0.13, 0.71, 0.42, 0.87]);
  const tmp = [0, 0, 0];
  const NAMES = ['sud', 'sud-est', 'est', 'nord-est', 'nord', 'nord-oest', 'oest', 'sud-oest'];
  let noteIdx = -1;

  const bind = (unit, tex, loc) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(loc, unit); };

  function drawGeometry() {
    const kmpx = cam.kmPerPx / R.dpr; // km per device pixel
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.gbuf);
    gl.viewport(0, 0, R.w, R.h);
    gl.clearBufferfv(gl.COLOR, 0, [1, 1, 1, 0]);
    gl.clearBufferfv(gl.COLOR, 1, [0.5, 0.5, 0, 0]);
    gl.clearBufferfv(gl.DEPTH, 0, [1]);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true);
    gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.useProgram(geom.p);
    const u = geom.u;
    gl.uniformMatrix4fv(u.uViewProj, false, cam.viewProj);
    gl.uniform3fv(u.uSun, sun);
    gl.uniform3fv(u.uCam, cam.eye);
    gl.uniform2fv(u.uSize, terrain.sizeKm);
    // fields: the finest patch is ~15 css px wide; each level halves the area of a 3.4 km cell
    const finest = 15 * cam.kmPerPx;
    const levels = Math.max(0, Math.min(8.999, 2 * Math.log2(3.4 / finest)));
    gl.uniform4f(u.uScale, kmpx, levels, cam.dist, R.dpr);
    gl.uniform2fv(u.uOctHatch, octave(512 * 0.55 * cam.kmPerPx));
    gl.uniform2fv(u.uOctTree, octave(10 * cam.kmPerPx));
    gl.uniform2f(u.uBias, Math.max(0, Math.min(3.2, Math.log2(cam.kmPerPx / 0.014))), Math.max(0.4, Math.min(1.6, Math.log2(cam.kmPerPx / 0.03))));
    gl.uniform2fv(u.uOctHouse, octave(Math.max(0.04, 15 * cam.kmPerPx)));
    bind(0, T.relief, u.uRelief); bind(1, T.cover, u.uCover); bind(2, T.aigua, u.uAigua); bind(3, T.noise, u.uNoise); bind(4, T.hatch, u.uHatch);
    gl.bindVertexArray(vao);
    gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_INT, 0);

    // pencil contours
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.lineFbo);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(lines.p);
    bind(0, R.info, lines.u.uInfo); bind(1, R.depth, lines.u.uDepth);
    const n = cam.near, f = cam.far;
    gl.uniform3f(lines.u.uDepthAB, f / (f - n), (f * n) / (f - n), cam.dist);
    gl.uniform1f(lines.u.uThick, R.dpr >= 1.35 ? 1 : 0);
    gl.bindVertexArray(quad);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function drawPage() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, R.w, R.h);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(page.p);
    const u = page.u;
    bind(0, R.wash, u.uWash); bind(1, R.info, u.uInfo); bind(2, R.line, u.uLine); bind(3, T.paper, u.uPaper); bind(4, T.noise, u.uNoise);
    gl.uniform2f(u.uRes, R.w, R.h);
    gl.uniform1f(u.uPx, R.dpr);
    gl.uniform4fv(u.uSeed, seed);
    gl.uniform1f(u.uDebug, debug);
    const [l, t, r, b] = frame.css, ch = stage.clientHeight;
    gl.uniform4f(u.uFrame, l * R.dpr, (ch - b) * R.dpr, r * R.dpr, (ch - t) * R.dpr);
    // the sky wash begins a little below the far edge of the island
    let far = 0;
    const [hx, hz] = [terrain.sizeKm[0] / 2, terrain.sizeKm[1] / 2];
    for (const [x, z] of [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz], [0, -hz], [0, hz], [-hx, 0], [hx, 0]]) {
      if (cam.project(x * 0.8, 0.6, z * 0.8, tmp)) far = Math.max(far, ch - tmp[1]);
    }
    const skyY = Math.max(ch * 0.36, Math.min(ch * 0.74, far - ch * 0.10));
    gl.uniform3f(u.uSky, cam.yaw / (2 * cam.tanY) + 0.31, skyY * R.dpr, (ch - t) * R.dpr);
    gl.bindVertexArray(quad);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function updateNote() {
    const i = ((Math.round(cam.yaw / (Math.PI / 4)) % 8) + 8) % 8;
    if (i !== noteIdx) { noteIdx = i; nota.textContent = `la Cerdanya — vista des del ${NAMES[i]}`.replace('del est', 'de l’est').replace('del oest', 'de l’oest'); }
  }

  // ---- the loop: nothing is drawn unless something changed ------------------------------------------------------------
  let raf = 0, prev = 0, boilAt = 0, boilTimer = 0, first = true, benchMs = 0, benchQ = null, slow = 0;
  const BOIL_MS = 150;                       // the line "boils" at ~7 fps while nobody touches it
  const boilFor = calm ? 0 : coarse ? 14000 : Infinity; // phones: only for a moment after each touch, to spare the battery
  function schedule() { if (!raf && !document.hidden) raf = requestAnimationFrame(tick); }
  function tick(now) {
    raf = 0;
    const dt = Math.min(50, prev ? now - prev : 16);
    prev = now;
    if (cam.tick(dt)) { dirty = 2; labelsDirty = true; }
    if (bench) {
      // GPU time of a whole frame (all three passes), via a timer query when the browser offers one
      dirty = 2;
      const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
      if (ext) {
        if (benchQ && gl.getQueryParameter(benchQ, gl.QUERY_RESULT_AVAILABLE)) {
          const ms = gl.getQueryParameter(benchQ, gl.QUERY_RESULT) / 1e6;
          benchMs = benchMs ? benchMs * 0.9 + ms * 0.1 : ms; window.__ms = benchMs;
          gl.deleteQuery(benchQ); benchQ = null;
        }
        if (!benchQ) { benchQ = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, benchQ); drawGeometry(); drawPage(); gl.endQuery(ext.TIME_ELAPSED_EXT); }
      }
    }
    const idle = now - lastTouch;
    if (dirty < 2 && cam.pointers.size === 0 && idle > 400 && idle < boilFor && now - boilAt > BOIL_MS - 20) {
      boilAt = now;
      seed[0] = 0.13 + Math.random() * 0.03; seed[1] = 0.71 + Math.random() * 0.03; // a small step: the line trembles, it does not jump
      dirty = Math.max(dirty, 1);
    }
    if (dirty === 2) { drawGeometry(); labelsDirty = true; }
    if (dirty >= 1) drawPage();
    if (labelsDirty) { labels.update(cam, terrain, frame.css); updateNote(); labelsDirty = false; }
    const more = dirty === 2 && (cam.pointers.size > 0 || cam.zoomTarget != null || Math.hypot(cam.vel[0], cam.vel[1]) > 0);
    // Too slow while moving? Draw fewer pixels from now on (the pencil gets a little softer, nothing else changes).
    if (dirty === 2 && !first && !bench) {
      slow = dt > 30 ? slow + 1 : Math.max(0, slow - 0.5);
      if (slow > 24 && quality > 0.6) { quality *= 0.82; slow = 0; resize(); }
    }
    dirty = 0;
    if (first) { first = false; document.documentElement.dataset.ready = 'true'; }
    if (more || bench) schedule();
    else {
      prev = 0;
      if (idle < boilFor && !boilTimer) boilTimer = setTimeout(() => { boilTimer = 0; schedule(); }, BOIL_MS);
    }
  }

  new ResizeObserver(() => { resize(); labels.measure(); schedule(); }).observe(stage);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { prev = 0; dirty = 2; lastTouch = performance.now(); schedule(); } });
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => location.reload());
  document.fonts?.ready?.then(() => { labels.measure(); labelsDirty = true; schedule(); });
  schedule();
}

if (!gl) fail('Aquest navegador no pot dibuixar l’esbós (cal WebGL 2).');
else main().catch((e) => fail('No s’ha pogut carregar el dibuix.', e));
