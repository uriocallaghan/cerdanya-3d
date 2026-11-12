// Llana — the Cerdanya as a needle-felted miniature on a craft table, filmed in stop motion.
// Raw WebGL2. The wool is shell fur: the slab is drawn again and again, each copy pushed a little further
// out along its normal and cut by a fibre texture, so every surface ends in loose fibres.
import { program, texture, clamp, sstep } from './gl.js';
import * as S from './shaders.js';
import { makeFibre } from './fibres.js';
import { loadSet, buildSlab, pressFur, castShadows, FUR } from './terrain.js';
import { buildThings } from './things.js';
import { createCamera } from './camera.js';
import { createLabels } from './labels.js';

const canvas = document.getElementById('scene'), stage = document.getElementById('stage'), wait = document.getElementById('wait');
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
const coarse = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const Q = new URLSearchParams(location.search);

async function boot() {
  if (!gl) { wait.textContent = 'Aquest navegador no pot cosir la maqueta (cal WebGL 2).'; return; }
  const T = await loadSet('./data/');
  T.tableY = -0.42;
  const slab = buildSlab(T);
  T.matR = slab.maxR + 1.6; T.matC = slab.centre; T.modelR = slab.maxR;

  // ---- textures ----
  const tFibre = texture(gl, makeFibre(512), { repeat: true });
  const ext = gl.getExtension('EXT_texture_filter_anisotropic');
  if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  const tCover = texture(gl, T.cover.bmp, { mips: false });
  const tRelief = texture(gl, T.relief.bmp, { mips: false });
  const tLight = texture(gl, T.light.bmp, { mips: false });
  const bind = (unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); };

  // ---- programs ----
  const P = {
    bake: program(gl, S.FULL_VS, S.BAKE_FS),
    base: program(gl, S.TERRAIN_VS, S.TERRAIN_BASE_FS),
    shell: program(gl, S.TERRAIN_VS, S.TERRAIN_SHELL_FS),
    wall: program(gl, S.WALL_VS, S.WALL_FS),
    thing: program(gl, S.THING_VS, S.THING_FS),
    thread: program(gl, S.THREAD_VS, S.THREAD_FS),
    table: program(gl, S.STAGE_VS, S.TABLE_FS),
    mat: program(gl, S.STAGE_VS, S.MAT_FS),
    sky: program(gl, S.STAGE_VS, S.SKY_FS),
    post: program(gl, S.FULL_VS, S.POST_FS),
  };

  // ---- the wool colours of the whole valley, painted once into a texture for the shells ----
  const AW = coarse ? 1024 : 2048, AH = Math.round((AW * T.set.h) / T.set.w);
  const tAlbedo = texture(gl, null, { w: AW, h: AH });
  {
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tAlbedo, 0);
    gl.viewport(0, 0, AW, AH); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    const p = P.bake; gl.useProgram(p.p);
    bind(0, tFibre); bind(1, tCover); bind(4, tRelief);
    gl.uniform1i(p.u.uFibre, 0); gl.uniform1i(p.u.uCover, 1); gl.uniform1i(p.u.uRelief, 4);
    gl.uniform4fv(p.u.uMap, T.map); gl.uniform1f(p.u.uBakePx, T.relief.w / AW);
    const kx = T.wKm / T.relief.w, kz = T.hKm / T.relief.h;      // km per relief texel
    gl.uniform4f(p.u.uHeight, T.set.hMin, T.set.hRange, (T.EX / 1000) / (2 * kx), (T.EX / 1000) / (2 * kz));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb);
    gl.bindTexture(gl.TEXTURE_2D, tAlbedo); gl.generateMipmap(gl.TEXTURE_2D);
  }

  // ---- geometry ----
  const mkVao = (data, layout, index) => {
    const v = gl.createVertexArray(); gl.bindVertexArray(v);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const stride = layout.reduce((a, n) => a + n, 0) * 4; let off = 0;
    layout.forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride, off); off += n * 4; });
    if (index) { const e = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, e); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW); }
    gl.bindVertexArray(null); return v;
  };
  const things = buildThings(gl, T);
  pressFur(slab.verts, things.press);
  castShadows(slab.verts, things.casters, T.set.sun);
  const vSlab = mkVao(slab.verts, [3, 3, 3], slab.index);
  const vWall = mkVao(slab.wallVerts, [3, 3, 1], slab.wallIndex);
  const RAD = 88, SEG = 96, [mcx, mcz] = T.matC;
  const tableV = new Float32Array([-1500, T.tableY, -1500, 1500, T.tableY, -1500, -1500, T.tableY, 1500, 1500, T.tableY, 1500]);
  const matV = [], skyV = [];
  for (let k = 0; k <= SEG; k++) {
    const a = (k / SEG) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    matV.push(mcx, 0, mcz, mcx + c * T.matR, 0, mcz + s * T.matR);
    skyV.push(mcx + c * RAD, T.tableY, mcz + s * RAD, mcx + c * RAD, 130, mcz + s * RAD);
  }
  const matSide = [];
  for (let k = 0; k <= SEG; k++) { const a = (k / SEG) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); matSide.push(mcx + c * T.matR, 0, mcz + s * T.matR, mcx + c * (T.matR + 0.12), T.tableY, mcz + s * (T.matR + 0.12)); }
  const vTable = mkVao(tableV, [3]), vMat = mkVao(new Float32Array(matV), [3]), vMatSide = mkVao(new Float32Array(matSide), [3]), vSky = mkVao(new Float32Array(skyV), [3]);
  const vThread = (() => {
    const v = gl.createVertexArray(); gl.bindVertexArray(v);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, 0, 1, 0, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ib); gl.bufferData(gl.ARRAY_BUFFER, things.threads, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(4, 1);
    gl.bindVertexArray(null); return v;
  })();

  // ---- camera, labels ----
  let dirty = true, camDirty = true;
  const cam = createCamera(stage, T, () => { dirty = camDirty = true; });
  const labels = createLabels(document.getElementById('labels'), T, cam);
  const landscape = () => stage.clientWidth >= stage.clientHeight;
  // portrait looks up the valley from the west so the long axis runs away from the lens; landscape looks north across it
  Object.assign(cam, landscape() ? { yaw: -0.36, pitch: 0.42 } : { yaw: -0.88, pitch: 0.68 }, { target: [T.matC[0] + 0.5, 1.4, T.matC[1] + 0.5] });
  const SUN_AT = [-cam.yaw + 0.12, 7.4];

  // ---- render targets: multisampled scene → texture with mips → lens pass ----
  let W = 0, H = 0, dpr = 1, scale = 1, fbScene = null, fbResolve = null, tScene = null, rbC = null, rbD = null;
  // phones and dense screens skip multisampling: the shells already cost them their fill rate, and the lens softens edges anyway
  const samples = Math.min(Q.has('msaa') ? +Q.get('msaa') : coarse || devicePixelRatio > 1.25 ? 1 : 4, gl.getParameter(gl.MAX_SAMPLES));
  function resize() {
    const cw = stage.clientWidth, chh = stage.clientHeight;
    dpr = Math.min(devicePixelRatio || 1, coarse ? 1.5 : 2, Math.sqrt(2.6e6 / Math.max(1, cw * chh))) * scale;   // never more than ~2.6 MP of wool
    const w = Math.max(2, Math.round(cw * dpr)), h = Math.max(2, Math.round(chh * dpr));
    cam.resize(cw, chh); labels.top = document.querySelector('header').getBoundingClientRect().bottom + 4; labels.dirty = true;
    if (w === W && h === H) return;
    W = canvas.width = w; H = canvas.height = h;
    for (const t of [tScene]) t && gl.deleteTexture(t);
    for (const r of [rbC, rbD]) r && gl.deleteRenderbuffer(r);
    for (const f of [fbScene, fbResolve]) f && gl.deleteFramebuffer(f);
    tScene = texture(gl, null, { w: W, h: H });
    fbResolve = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbResolve);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tScene, 0);
    rbC = gl.createRenderbuffer(); rbD = gl.createRenderbuffer();
    fbScene = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbScene);
    gl.bindRenderbuffer(gl.RENDERBUFFER, rbD);
    if (samples > 1) {
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, W, H);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rbD);
      gl.bindRenderbuffer(gl.RENDERBUFFER, rbC); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, W, H);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rbC);
    } else {
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, W, H);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rbD);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tScene, 0);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    dirty = camDirty = true;
  }
  new ResizeObserver(resize).observe(stage); resize();
  cam.dist = cam.fit * (landscape() ? 0.84 : 0.53);

  // ---- per-frame state ----
  const cloudU = new Float32Array(32), cloudK = new Float32Array(8), sun = T.set.sun, boil = [0, 0], fib = [0.31, 0, 0];
  let tick = 0, quality = 1, ema = 16, lastFrame = 0, slow = 0, shellsNow = 0;
  const common = (p) => {
    gl.uniformMatrix4fv(p.u.uVP, false, cam.vp);
    if (p.u.uSun) gl.uniform3fv(p.u.uSun, sun);
    if (p.u.uEye) gl.uniform3fv(p.u.uEye, cam.eye);
    if (p.u.uDof) gl.uniform3f(p.u.uDof, 0.55 * Math.pow(cam.dist, 0.8) * (Q.has('nodof') ? 0 : 1), cam.dist, 0);
    if (p.u.uCloud) gl.uniform4fv(p.u.uCloud, cloudU);
    if (p.u.uCloudK) gl.uniform1fv(p.u.uCloudK, cloudK);
    if (p.u.uFibre) gl.uniform1i(p.u.uFibre, 0);
    if (p.u.uCover) gl.uniform1i(p.u.uCover, 1);
    if (p.u.uAlbedo) gl.uniform1i(p.u.uAlbedo, 2);
    if (p.u.uLight) gl.uniform1i(p.u.uLight, 3);
    if (p.u.uRelief) gl.uniform1i(p.u.uRelief, 4);
    if (p.u.uMap) gl.uniform4fv(p.u.uMap, T.map);
    if (p.u.uBoil) gl.uniform2fv(p.u.uBoil, boil);
    if (p.u.uTick) gl.uniform1f(p.u.uTick, tick / 12);
    if (p.u.uMat) gl.uniform1f(p.u.uMat, T.matR);
    if (p.u.uMatC) gl.uniform2fv(p.u.uMatC, T.matC);
  };
  const planes = new Float32Array(24);
  const frustum = () => {
    const m = cam.vp;
    for (let i = 0; i < 6; i++) { const r = i >> 1, s = i & 1 ? -1 : 1; let a = m[3] + s * m[r], b = m[7] + s * m[4 + r], c = m[11] + s * m[8 + r], d = m[15] + s * m[12 + r]; const l = Math.hypot(a, b, c); planes[i * 4] = a / l; planes[i * 4 + 1] = b / l; planes[i * 4 + 2] = c / l; planes[i * 4 + 3] = d / l; }
  };
  const visible = (c, r) => { for (let i = 0; i < 24; i += 4) if (planes[i] * c[0] + planes[i + 1] * c[1] + planes[i + 2] * c[2] + planes[i + 3] < -r) return false; return true; };
  const order = slab.parts.slice();

  function render() {
    cam.update();
    const kmPerPx = (2 * cam.dist * Math.tan(cam.fovy / 2)) / H;
    // on the wide shot the wool is let grow a little, so the silhouette stays fuzzy on a phone
    const furK = clamp((kmPerPx * dpr * 7) / (FUR * 0.5), 1, 2.2);
    const shells = Math.round(clamp(((FUR * 0.62 * furK) / kmPerPx / 2.2) * quality, coarse ? 7 : 9, coarse ? 20 : 26));
    shellsNow = shells;
    // keep the wool fibres about two pixels wide whatever the zoom: pick the two nearest octaves of the fibre texture
    const L = Math.log2(clamp(0.0015 / kmPerPx, 0.012, 1.24) / 1.24), k = Math.floor(L);
    fib[0] = 1.24 * 2 ** k; fib[2] = L - k;
    things.clouds.forEach((c, i) => {
      // is this cloud between the lens and what it is looking at? then it shrinks away on its thread
      const e = cam.eye, t = cam.target, dx = t[0] - e[0], dy = t[1] - e[1], dz = t[2] - e[2];
      const u = clamp(((c.x - e[0]) * dx + (c.y - e[1]) * dy + (c.z - e[2]) * dz) / (dx * dx + dy * dy + dz * dz), 0, 1.15);
      const d = Math.hypot(e[0] + dx * u - c.x, e[1] + dy * u - c.y, e[2] + dz * u - c.z);
      const hl = Math.hypot(dx, dz) || 1, side = ((c.x - t[0]) * -dx + (c.z - t[2]) * -dz) / hl;      // + = on the camera's side of the subject
      const goal = Math.min(sstep(c.r * 0.6 + cam.dist * 0.06, c.r + 3 + cam.dist * 0.12, d), sstep(9, 20, Math.hypot(c.x - e[0], c.y - e[1], c.z - e[2])), 1 - sstep(-3, 5, side));
      if (still || c.k === undefined) c.k = goal; else if (c.tick !== tick) { c.tick = tick; c.k += (goal - c.k) * 0.3; }      // eased on twos
      cloudK[i] = c.k;
      const a = (tick / 12) * 0.42 + c.ph * 6.283; cloudU.set([c.x + Math.sin(a) * 0.5, c.y, c.z + Math.cos(a * 0.8) * 0.32, c.r * c.k], i * 4);
    });

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbScene); gl.viewport(0, 0, W, H);
    gl.clearColor(0.2, 0.17, 0.16, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    bind(0, tFibre); bind(1, tCover); bind(2, tAlbedo); bind(3, tLight); bind(4, tRelief);

    // opaque: the felt roots, the cut edge, the things, then mat, table and sky cloth behind them
    let p = P.base; gl.useProgram(p.p); common(p);
    gl.uniform1f(p.u.uBase, 1); gl.uniform1f(p.u.uShells, 1); gl.uniform2fv(p.u.uElevK, T.elevK); gl.uniform3fv(p.u.uFib, fib); gl.uniform1f(p.u.uFurK, furK);
    gl.bindVertexArray(vSlab); gl.drawElements(gl.TRIANGLES, slab.index.length, gl.UNSIGNED_INT, 0);
    p = P.wall; gl.useProgram(p.p); common(p);
    gl.uniform1f(p.u.uBase, 1); gl.uniform1f(p.u.uShells, 1); gl.uniform1f(p.u.uFurLen, 0.2);
    gl.bindVertexArray(vWall); gl.drawElements(gl.TRIANGLES, slab.wallIndex.length, gl.UNSIGNED_INT, 0);
    p = P.thing; gl.useProgram(p.p); common(p); gl.uniform1f(p.u.uBase, 1); gl.uniform1f(p.u.uShells, 1);
    for (const g of things.groups) {
      if (!g.count) continue;
      gl.bindVertexArray(g.v); gl.vertexAttribDivisor(4, 1); gl.vertexAttribDivisor(5, 1);
      gl.uniform1i(p.u.uKind, g.kind); gl.uniform1f(p.u.uFibScale, g.size ? fib[0] * g.size * 2.0 : g.fib); gl.uniform1f(p.u.uFurLen, g.fur); gl.uniform1f(p.u.uLift, g.kind === 2 || g.fixed ? 0 : (furK - 1) * 0.2);
      gl.drawElementsInstanced(gl.TRIANGLES, g.n, gl.UNSIGNED_SHORT, 0, g.count);
    }
    p = P.mat; gl.useProgram(p.p); common(p);
    gl.bindVertexArray(vMat); gl.drawArrays(gl.TRIANGLE_STRIP, 0, (SEG + 1) * 2);
    gl.bindVertexArray(vMatSide); gl.drawArrays(gl.TRIANGLE_STRIP, 0, (SEG + 1) * 2);
    p = P.table; gl.useProgram(p.p); common(p);
    gl.bindVertexArray(vTable); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    p = P.sky; gl.useProgram(p.p); common(p); gl.uniform1f(p.u.uRad, RAD); gl.uniform2f(p.u.uSunAt, SUN_AT[0], SUN_AT[1]);
    gl.bindVertexArray(vSky); gl.drawArrays(gl.TRIANGLE_STRIP, 0, (SEG + 1) * 2);

    // the wool: blended shells, roots to tips, far chunks first
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.depthMask(false);
    p = P.wall; gl.useProgram(p.p); gl.uniform1f(p.u.uBase, 0);
    const ws = Math.max(4, Math.round(shells * 0.5)); gl.uniform1f(p.u.uShells, ws);
    gl.bindVertexArray(vWall); gl.drawElementsInstanced(gl.TRIANGLES, slab.wallIndex.length, gl.UNSIGNED_INT, 0, ws);
    p = P.shell; gl.useProgram(p.p); common(p);
    gl.uniform1f(p.u.uBase, 0); gl.uniform1f(p.u.uShells, shells); gl.uniform2fv(p.u.uElevK, T.elevK); gl.uniform1f(p.u.uFurK, furK);
    gl.uniform3fv(p.u.uFib, fib);
    frustum();
    for (const c of order) c.depth = Math.hypot(c.c[0] - cam.eye[0], c.c[1] - cam.eye[1], c.c[2] - cam.eye[2]);
    order.sort((a, b) => b.depth - a.depth);
    gl.bindVertexArray(vSlab);
    for (const c of order) if (visible(c.c, c.r)) gl.drawElementsInstanced(gl.TRIANGLES, c.count, gl.UNSIGNED_INT, c.first * 4, shells);
    p = P.thing; gl.useProgram(p.p); gl.uniform1f(p.u.uBase, 0);
    for (const g of things.groups) {
      if (!g.count || !g.shells) continue;
      const n = Math.max(3, Math.round(g.shells * Math.min(1, quality + 0.2) * (g.kind === 2 ? clamp(40 / cam.dist + 0.55, 0.6, 1.6) : clamp(26 / cam.dist, 1, 2.6))));
      gl.bindVertexArray(g.v); gl.vertexAttribDivisor(4, n); gl.vertexAttribDivisor(5, n);
      gl.uniform1i(p.u.uKind, g.kind); gl.uniform1f(p.u.uFibScale, g.size ? fib[0] * g.size * 2.0 : g.fib); gl.uniform1f(p.u.uFurLen, g.fur * (g.kind === 2 ? 1 : Math.min(furK, 1.6))); gl.uniform1f(p.u.uShells, n); gl.uniform1f(p.u.uSoft, g.soft); gl.uniform1f(p.u.uLift, g.kind === 2 || g.fixed ? 0 : (furK - 1) * 0.2);
      gl.drawElementsInstanced(gl.TRIANGLES, g.furN, gl.UNSIGNED_SHORT, 0, g.count * n);
    }
    p = P.thread; gl.useProgram(p.p); common(p);
    gl.bindVertexArray(vThread); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, things.threads.length / 4);
    gl.depthMask(true); gl.disable(gl.BLEND);

    // resolve, build the blur pyramid, and through the lens to the screen
    if (samples > 1) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fbScene); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fbResolve); gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.disable(gl.DEPTH_TEST);
    bind(5, tScene); gl.generateMipmap(gl.TEXTURE_2D);
    p = P.post; gl.useProgram(p.p);
    gl.uniform1i(p.u.uScene, 5); gl.uniform2f(p.u.uPx, 1 / W, 1 / H); gl.uniform3f(p.u.uLens, 11 * dpr, Q.has('nodof') ? 0 : 1.6 * dpr, (tick % 64) * 17.0);
    gl.bindVertexArray(null); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // ---- loop: camera at full rate, everything alive on twos (12 fps) ----
  let prev = performance.now(), ready = false;
  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) { prev = now; return; }
    const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
    if (cam.step(dt)) dirty = camDirty = true;
    const t = still ? 0 : Math.floor((now / 1000) * 12);
    if (t !== tick) { tick = t; if (tick % 2 === 0) { boil[0] = (Math.random() - 0.5) * 0.0036; boil[1] = (Math.random() - 0.5) * 0.0036; } dirty = true; }
    if (!dirty) return;
    const moving = camDirty; dirty = camDirty = false;
    render();
    if (cam.settling) dirty = camDirty = true;
    if (moving || labels.dirty) labels.update();
    if (moving) {                                              // adapt the wool to the device while it is being handled
      const d = now - lastFrame; if (d < 120) { ema += (d - ema) * 0.1; if (ema > 25) { if (++slow > 12) { slow = 0; if (quality > 0.5) quality -= 0.12; else if (scale > 0.75) { scale -= 0.125; resize(); } } } else { slow = 0; if (ema < 17.5 && quality < 1) quality += 0.01; } }
    }
    lastFrame = now;
    if (!ready) { ready = true; labels.update(); document.documentElement.dataset.ready = 'true'; }
  }
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); });
  canvas.addEventListener('webglcontextrestored', () => location.reload());
  window.__llana = { cam, things, slab, T, stats: () => ({ shells: shellsNow, quality, scale, ema: Math.round(ema * 10) / 10, W, H, samples, tris: slab.triangles, counts: things.counts }), poke: () => { dirty = camDirty = true; },
    bench: (n = 30) => { const px = new Uint8Array(4); render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const t0 = performance.now(); for (let i = 0; i < n; i++) { cam.yaw += 0.002; render(); } gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return Math.round(((performance.now() - t0) / n) * 100) / 100; } };
  requestAnimationFrame(frame);
}
boot().catch((e) => { console.error(e); wait.textContent = 'No s’ha pogut muntar la maqueta.'; });
