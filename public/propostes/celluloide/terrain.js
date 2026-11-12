// Loads the valley: elevation tiles → one height field, the inset tiles → the
// island's outline, the orthophoto → a land-cover reading (the photo itself is
// thrown away once read). Also builds the mesh and the start-up bakes.
import { QUAD_VS, RELIEF_FS, CLASS_FS } from './shaders.js';

export const W = 1280, H = 1024;                 // the z11 mosaic, in pixels
export const KM = 0.0564;                        // kilometres per z11 pixel at this latitude
export const EXAG = 1.8;                         // vertical exaggeration
export const SEA = 0.83;                         // level of the cloud sea, km (true)
const Z = 11, X0 = 1032, Y0 = 755, NX = 5, NY = 4;
const TILES = '/tiles/v2';

export function lngLatToPx(lng, lat) {
  const s = Math.sin((lat * Math.PI) / 180), n = 2 ** Z;
  return [(((lng + 180) / 360) * n - X0) * 256, ((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - Y0) * 256];
}

async function bitmap(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return createImageBitmap(await r.blob());
}

async function mosaic(kind) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const jobs = [];
  for (let x = 0; x < NX; x++) for (let y = 0; y < NY; y++) {
    jobs.push(bitmap(`${TILES}/${kind}/${Z}/${X0 + x}/${Y0 + y}.webp`).then((b) => { ctx.drawImage(b, x * 256, y * 256); b.close(); }));
  }
  await Promise.all(jobs);
  return ctx.getImageData(0, 0, W, H).data;
}

// Distance (px) from every pixel to the nearest pixel where `on` is set.
function distanceTo(on) {
  const d = new Float32Array(W * H), BIG = 1e5, D = Math.SQRT2;
  for (let i = 0; i < d.length; i++) d[i] = on[i] ? 0 : BIG;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; let v = d[i]; if (!v) continue;
    if (x > 0) v = Math.min(v, d[i - 1] + 1);
    if (y > 0) { v = Math.min(v, d[i - W] + 1); if (x > 0) v = Math.min(v, d[i - W - 1] + D); if (x < W - 1) v = Math.min(v, d[i - W + 1] + D); }
    d[i] = v;
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x; let v = d[i]; if (!v) continue;
    if (x < W - 1) v = Math.min(v, d[i + 1] + 1);
    if (y < H - 1) { v = Math.min(v, d[i + W] + 1); if (x < W - 1) v = Math.min(v, d[i + W + 1] + D); if (x > 0) v = Math.min(v, d[i + W - 1] + D); }
    d[i] = v;
  }
  return d;
}

function buildMesh(sdf, cell) {
  const gw = Math.floor(W / cell), gh = Math.floor(H / cell), id = new Int32Array((gw + 1) * (gh + 1)).fill(-1);
  const at = (i, j) => sdf[Math.min(H - 1, j * cell) * W + Math.min(W - 1, i * cell)];
  const pos = [], idx = [];
  const vert = (i, j) => { const k = j * (gw + 1) + i; if (id[k] < 0) { id[k] = pos.length / 2; pos.push(i * cell, j * cell); } return id[k]; };
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    if (Math.max(at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)) < -3.2) continue;
    const a = vert(i, j), b = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1);
    if ((i + j) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b);
  }
  return { pos: new Uint16Array(pos), idx: new Uint32Array(idx) };
}

export function program(gl, vs, fs, name) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`${name}: ${gl.getShaderInfoLog(s)}`);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`${name}: ${gl.getProgramInfoLog(p)}`);
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}

export function texture(gl, { width, height, data = null, internal = gl.RGBA8, format = gl.RGBA, type = gl.UNSIGNED_BYTE, mips = false, repeat = false, source = null }) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  if (source) gl.texImage2D(gl.TEXTURE_2D, 0, internal, format, type, source);
  else gl.texImage2D(gl.TEXTURE_2D, 0, internal, width, height, 0, format, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  if (mips) gl.generateMipmap(gl.TEXTURE_2D);
  return t;
}

function bake(gl, quad, prog, width, height, bind) {
  const tex = texture(gl, { width, height });
  const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.viewport(0, 0, width, height); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
  gl.useProgram(prog.p); bind(prog.u);
  gl.bindVertexArray(quad); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.generateMipmap(gl.TEXTURE_2D);
  return tex;
}

export async function loadValley(gl, quad, { sun, cell }) {
  const placesJob = fetch('/data/places.geojson').then((r) => r.json());
  const sectorJob = bitmap(new URL('./sector.png', import.meta.url));
  // the orthophoto goes straight to the GPU; it is only ever read by the land-cover bake
  const photo = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, photo);
  gl.texStorage2D(gl.TEXTURE_2D, 12, gl.RGBA8, 2560, 2048);
  const photoJobs = [];
  for (let x = 2065; x <= 2072; x++) for (let y = 1510; y <= 1516; y++) {
    photoJobs.push(bitmap(`${TILES}/imagery/12/${x}/${y}.webp`).then((b) => {
      gl.bindTexture(gl.TEXTURE_2D, photo);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, (x - 2064) * 256, (y - 1510) * 256, gl.RGBA, gl.UNSIGNED_BYTE, b); b.close();
    }));
  }
  const [dem, inset] = await Promise.all([mosaic('dem'), mosaic('inset')]);

  // heights (km) and the island's outline
  const hgt = new Float32Array(W * H), inside = new Uint8Array(W * H), outside = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    hgt[i] = Math.max(0, (dem[i * 4] * 256 + dem[i * 4 + 1] + dem[i * 4 + 2] / 256 - 32768) / 1000);
    const hi = inset[i * 4] * 256 + inset[i * 4 + 1] + inset[i * 4 + 2] / 256 - 32768;
    inside[i] = hi > 1 ? 1 : 0; outside[i] = 1 - inside[i];
  }
  const dOut = distanceTo(outside), dIn = distanceTo(inside), sdf = dOut;
  const hs = new Float32Array(W * H * 2);
  for (let i = 0; i < W * H; i++) { sdf[i] = inside[i] ? dOut[i] - 0.5 : 0.5 - dIn[i]; hs[i * 2] = hgt[i]; hs[i * 2 + 1] = Math.max(-40, Math.min(40, sdf[i])); }
  const heightTex = texture(gl, { width: W, height: H, data: hs, internal: gl.RG16F, format: gl.RG, type: gl.FLOAT });

  // mesh: only the cells the island touches
  const mesh = buildMesh(sdf, cell);
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, mesh.pos, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.UNSIGNED_SHORT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.idx, gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  // relief bake: normals, the cast shadow of the low sun, curvature
  const reliefProg = program(gl, QUAD_VS, RELIEF_FS, 'relief');
  const reliefTex = bake(gl, quad, reliefProg, W, H, (u) => {
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, heightTex); gl.uniform1i(u.uH, 0);
    gl.uniform3fv(u.uSun, sun); gl.uniform1f(u.uExag, EXAG); gl.uniform1f(u.uKm, KM);
  });
  gl.deleteProgram(reliefProg.p);

  // places: where they are, and a soft splat so every named village gets its roofs
  const geo = await placesJob;
  const heightAt = (x, y) => {
    const fx = Math.max(0, Math.min(W - 1.001, x)), fy = Math.max(0, Math.min(H - 1.001, y)), ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy, i = iy * W + ix;
    return (hgt[i] * (1 - tx) + hgt[i + 1] * tx) * (1 - ty) + (hgt[i + W] * (1 - tx) + hgt[i + W + 1] * tx) * ty;
  };
  const sdfAt = (x, y) => sdf[Math.max(0, Math.min(H - 1, Math.round(y))) * W + Math.max(0, Math.min(W - 1, Math.round(x)))];
  const places = geo.features.map((f) => {
    const [px, py] = lngLatToPx(f.geometry.coordinates[0], f.geometry.coordinates[1]), p = f.properties, hm = heightAt(px, py);
    return { name: p.name, prio: p.priority, kind: p.kind, alt: p.altitude, hm, px, py, x: px * KM, z: py * KM, y: hm * EXAG };
  }).filter((p) => sdfAt(p.px, p.py) > 0);
  const sc = document.createElement('canvas'); sc.width = 640; sc.height = 512;
  const sx = sc.getContext('2d'); sx.fillStyle = '#000'; sx.fillRect(0, 0, 640, 512); sx.globalCompositeOperation = 'lighter';
  for (const p of places) {
    const r = ([0.2, 0.22, 0.38, 0.58, 0.82][p.prio] / KM) * 0.5, x = p.px * 0.5, y = p.py * 0.5;
    const top = [0, 158, 205, 255, 255][p.prio], grey = (v) => `rgb(${v},${v},${v})`;   // hamlets only show their roofs from nearby
    const g = sx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, grey(top)); g.addColorStop(0.45, grey(Math.round(top * 0.73))); g.addColorStop(1, '#000');
    sx.fillStyle = g; sx.beginPath(); sx.arc(x, y, r, 0, 7); sx.fill();
  }
  const splatTex = texture(gl, { source: sc });

  // land-cover bake from the photo
  await Promise.all(photoJobs);
  gl.bindTexture(gl.TEXTURE_2D, photo);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.generateMipmap(gl.TEXTURE_2D);
  const sectorTex = texture(gl, { source: await sectorJob });
  const classProg = program(gl, QUAD_VS, CLASS_FS, 'class');
  const classTex = bake(gl, quad, classProg, 2560, 2048, (u) => {
    [[photo, u.uPhoto], [sectorTex, u.uSector], [heightTex, u.uH], [splatTex, u.uSplat]].forEach(([t, loc], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(loc, i); });
  });
  gl.deleteProgram(classProg.p); gl.deleteTexture(photo); gl.deleteTexture(sectorTex); gl.deleteTexture(splatTex);

  // a few points on the outline, for framing the whole valley
  const rim = [];
  for (let y = 4; y < H; y += 8) for (let x = 4; x < W; x += 8) { const s = sdf[y * W + x]; if (s > 0 && s < 9) rim.push(x * KM, hgt[y * W + x] * EXAG, y * KM); }

  return {
    heightTex, reliefTex, classTex, vao, count: mesh.idx.length, places, rim,
    heightAt: (wx, wz) => heightAt(wx / KM, wz / KM),          // km, true
    // keep a point inside the island: walk up the distance field
    clampInside(pt) {
      for (let k = 0; k < 6; k++) {
        const x = pt[0] / KM, y = pt[1] / KM, s = sdfAt(x, y);
        if (s >= 6) return;
        const gx = sdfAt(x + 3, y) - sdfAt(x - 3, y), gy = sdfAt(x, y + 3) - sdfAt(x, y - 3), l = Math.hypot(gx, gy) || 1;
        pt[0] += (gx / l) * (6.5 - s) * KM; pt[1] += (gy / l) * (6.5 - s) * KM;
      }
      pt[0] = Math.max(20 * KM, Math.min((W - 20) * KM, pt[0])); pt[1] = Math.max(20 * KM, Math.min((H - 20) * KM, pt[1]));
    },
  };
}
