// The cake itself: a sculpted sponge cut to the territory outline.
// Top = smoothed DEM draped in fondant (marching squares on a 2-px grid, clipped by a soft mask);
// walls = the outline (and the slice cuts) extruded down, shaded as layered sponge / jam / cream;
// a piped buttercream shell border runs along the foot.
import * as THREE from 'three';
import { GLSL_NOISE } from './glsl.js';

const MASK_K = 8.7; // soft-mask → pixel distance

// wedge (slice) in z11-crop pixel space: apex, direction, half-angle
export function wedgeField(w) {
  const u1x = Math.cos(w.th - w.al), u1y = Math.sin(w.th - w.al);
  const u2x = Math.cos(w.th + w.al), u2y = Math.sin(w.th + w.al);
  return (px, py) => {
    const x = px - w.ax, y = py - w.ay;
    return Math.min(u1x * y - u1y * x, x * u2y - y * u2x);
  };
}

// Build one piece (sign = +1 → slice, -1 → the rest, 0 → whole)
export function buildPiece(T, wedge, sign, ST = 2) {
  const W = T.CW, H = T.CH;
  const GW = Math.floor((W - 1) / ST) + 1, GH = Math.floor((H - 1) / ST) + 1, NN = GW * GH;
  const dM = (px, py) => (T.m(px, py) - 0.5) * MASK_K;
  const field = (px, py) => {
    const a = dM(px, py);
    return sign === 0 ? a : Math.min(a, sign * wedge(px, py));
  };
  const F = new Float32Array(NN);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) F[j * GW + i] = field(i * ST, j * ST);

  const vid = new Int32Array(NN * 3).fill(-1);
  const kx = new Float32Array(NN * 3), ky = new Float32Array(NN * 3); // px coords of each key
  const pos = [], nrm = [], idx = [];
  const n = new THREE.Vector3();
  const vert = (key, px, py) => {
    if (vid[key] >= 0) return vid[key];
    kx[key] = px; ky[key] = py;
    const id = pos.length / 3;
    pos.push(T.wx(px), T.y(px, py), T.wz(py));
    T.normal(px, py, n); nrm.push(n.x, n.y, n.z);
    vid[key] = id; return id;
  };
  const nodeV = (i, j) => vert(j * GW + i, i * ST, j * ST);
  const cross = (key, i0, j0, i1, j1) => {
    if (vid[key] >= 0) return vid[key];
    const f0 = F[j0 * GW + i0], f1 = F[j1 * GW + i1];
    const t = f0 / (f0 - f1);
    return vert(key, (i0 + (i1 - i0) * t) * ST, (j0 + (j1 - j0) * t) * ST);
  };
  const segs = []; // [keyA, keyB] contour segments (in walk order)
  const poly = [], pkey = [], ptype = [];
  for (let j = 0; j < GH - 1; j++) for (let i = 0; i < GW - 1; i++) {
    const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
    const f = c.map(([a, b]) => F[b * GW + a]);
    const ins = f.map((v) => v > 0);
    if (!ins[0] && !ins[1] && !ins[2] && !ins[3]) continue;
    poly.length = 0; pkey.length = 0; ptype.length = 0;
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) & 3;
      if (ins[k]) { poly.push(nodeV(c[k][0], c[k][1])); pkey.push(-1); ptype.push(0); }
      if (ins[k] !== ins[k2]) {
        // canonical edge key + endpoints
        let key, a = c[k], b = c[k2];
        if (k === 0) key = NN + j * GW + i;
        else if (k === 1) key = 2 * NN + j * GW + (i + 1);
        else if (k === 2) { key = NN + (j + 1) * GW + i; a = c[3]; b = c[2]; }
        else { key = 2 * NN + j * GW + i; a = c[0]; b = c[3]; }
        poly.push(cross(key, a[0], a[1], b[0], b[1])); pkey.push(key); ptype.push(ins[k] ? 1 : 2); // 1 exit, 2 entry
      }
    }
    for (let k = 1; k < poly.length - 1; k++) idx.push(poly[0], poly[k + 1], poly[k]);
    for (let k = 0; k < poly.length; k++) {
      const k2 = (k + 1) % poly.length;
      if (ptype[k] === 1 && ptype[k2] === 2) segs.push([pkey[k], pkey[k2]]);
    }
  }
  const top = new THREE.BufferGeometry();
  top.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  top.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  top.setIndex(new THREE.Uint32BufferAttribute(idx, 1));
  top.computeBoundingSphere();

  // ---- walls
  const segN = segs.map(([a, b]) => {
    const dx = kx[b] - kx[a], dy = ky[b] - ky[a], L = Math.hypot(dx, dy) || 1;
    let nx = dy / L, ny = -dx / L;
    const mx = (kx[a] + kx[b]) / 2, my = (ky[a] + ky[b]) / 2;
    if (field(mx + nx * 0.6, my + ny * 0.6) > field(mx - nx * 0.6, my - ny * 0.6)) { nx = -nx; ny = -ny; }
    return [nx, ny];
  });
  const acc = new Map();
  segs.forEach(([a, b], s) => {
    for (const k of [a, b]) { const v = acc.get(k) || [0, 0]; v[0] += segN[s][0]; v[1] += segN[s][1]; acc.set(k, v); }
  });
  const wpos = [], wnrm = [], wtop = [], widx = [];
  const wv = new Map();
  const wallV = (k, nx, ny, own) => {
    const id = own ? -1 : wv.get(k);
    if (id !== undefined && id >= 0) return id;
    const x = T.wx(kx[k]), z = T.wz(ky[k]), y = T.y(kx[k], ky[k]);
    const base = wpos.length / 3;
    wpos.push(x, y, z, x, 0, z);
    wnrm.push(nx, 0, ny, nx, 0, ny);
    wtop.push(y, y);
    if (!own) wv.set(k, base);
    return base;
  };
  segs.forEach(([a, b], s) => {
    const [nx, ny] = segN[s];
    const ids = [a, b].map((k) => {
      const v = acc.get(k); const L = Math.hypot(v[0], v[1]) || 1;
      const ax = v[0] / L, ay = v[1] / L;
      return ax * nx + ay * ny > 0.82 ? wallV(k, ax, ay, false) : wallV(k, nx, ny, true);
    });
    const [A, B] = ids;
    // quad A(top,bottom) B(top,bottom) facing outward
    widx.push(A, A + 1, B, B, A + 1, B + 1);
  });
  // ensure outward winding: test the first quad
  const wall = new THREE.BufferGeometry();
  wall.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3));
  wall.setAttribute('normal', new THREE.Float32BufferAttribute(wnrm, 3));
  wall.setAttribute('aTop', new THREE.Float32BufferAttribute(wtop, 1));
  wall.setIndex(widx);
  fixWinding(wall);
  wall.computeBoundingSphere();

  // ---- outer contour chains (for the piped border)
  const outer = segs.map(([a, b]) => {
    const mx = (kx[a] + kx[b]) / 2, my = (ky[a] + ky[b]) / 2;
    return sign === 0 || dM(mx, my) <= sign * wedge(mx, my) + 0.3;
  });
  const next = new Map();
  segs.forEach(([a, b], s) => { if (outer[s]) next.set(a, b); });
  const used = new Set(), chains = [];
  const starts = [...next.keys()];
  const hasPrev = new Set(next.values());
  starts.sort((a, b) => (hasPrev.has(a) ? 1 : 0) - (hasPrev.has(b) ? 1 : 0)); // open chain starts first
  for (const s0 of starts) {
    if (used.has(s0)) continue;
    const ch = []; let k = s0;
    while (k !== undefined && !used.has(k)) { used.add(k); ch.push([kx[k], ky[k]]); k = next.get(k); }
    const closed = k === s0;
    if (k !== undefined && !closed) ch.push([kx[k], ky[k]]);
    if (ch.length > 8) chains.push({ pts: ch, closed });
  }
  return { top, wall, chains };
}

function fixWinding(g) {
  const P = g.attributes.position, N = g.attributes.normal, I = g.index.array;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const ux = P.getX(b) - P.getX(a), uy = P.getY(b) - P.getY(a), uz = P.getZ(b) - P.getZ(a);
    const vx = P.getX(c) - P.getX(a), vy = P.getY(c) - P.getY(a), vz = P.getZ(c) - P.getZ(a);
    const cx = uy * vz - uz * vy, cz = ux * vy - uy * vx;
    if (cx * N.getX(a) + cz * N.getZ(a) < 0) { I[t + 1] = c; I[t + 2] = b; }
  }
}

// ---------- piped buttercream shell border along chains
export function shellBorder(T, chains, r0 = 0.058, onTop = false) {
  const pos = [], nrm = [], idx = [];
  const SEG = onTop ? 8 : 10, STEP = onTop ? 0.009 : 0.011, SHELL = onTop ? 0.05 : 0.105;
  for (const { pts, closed } of chains) {
    // to world, smooth (Chaikin ×2), resample
    let P = pts.map(([x, y]) => [T.wx(x), T.wz(y)]);
    for (let it = 0; it < 3; it++) {
      const Q = []; const n = P.length;
      for (let i = 0; i < (closed ? n : n - 1); i++) {
        const a = P[i], b = P[(i + 1) % n];
        Q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
      }
      if (!closed) { Q.unshift(P[0]); Q.push(P[n - 1]); }
      P = Q;
    }
    const R = [P[0]]; let carry = 0;
    for (let i = 1; i < P.length + (closed ? 1 : 0); i++) {
      const a = P[i - 1], b = P[i % P.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let d = STEP - carry;
      while (d <= L) { R.push([a[0] + ((b[0] - a[0]) * d) / L, a[1] + ((b[1] - a[1]) * d) / L]); d += STEP; }
      carry = L - (d - STEP);
    }
    const n = R.length; if (n < 4) continue;
    const base = pos.length / 3;
    for (let i = 0; i < n; i++) {
      const a = R[Math.max(0, i - 1)], b = R[Math.min(n - 1, i + 1)];
      const ca = closed ? R[(i - 1 + n) % n] : a, cb = closed ? R[(i + 1) % n] : b;
      let tx = cb[0] - ca[0], tz = cb[1] - ca[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      // outward = towards lower mask
      let nx = tz, nz = -tx;
      if (T.mw(R[i][0] + nx * 0.05, R[i][1] + nz * 0.05) > T.mw(R[i][0] - nx * 0.05, R[i][1] - nz * 0.05)) { nx = -nx; nz = -nz; }
      const s = i * STEP, t = (s / SHELL) % 1;
      const prof = onTop ? Math.pow(Math.sin(Math.PI * t), 0.5) : Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.08)), 0.65) * (1 - 0.5 * t);
      const r = r0 * (onTop ? 0.45 + 0.55 * prof : 0.3 + 0.7 * prof);
      const yb = onTop ? T.yw(R[i][0] - nx * 0.01, R[i][1] - nz * 0.01) : 0;
      const cx = R[i][0] + nx * r * (onTop ? -0.1 : 0.45), cy = yb + r * (onTop ? 0.3 : 0.62), cz = R[i][1] + nz * r * (onTop ? -0.1 : 0.45);
      for (let k = 0; k <= SEG; k++) {
        const a2 = (k / SEG) * Math.PI * 2;
        const ridge = 1 + 0.12 * Math.cos(6 * a2 + s * 55);
        const ox = Math.cos(a2), oy = Math.sin(a2);
        pos.push(cx + nx * ox * r * ridge, Math.max(onTop ? yb - r : 0.0, cy + oy * r * ridge), cz + nz * ox * r * ridge);
        nrm.push(nx * ox, oy, nz * ox);
      }
    }
    for (let i = 0; i < n - 1 + (closed ? 1 : 0); i++) {
      const i2 = (i + 1) % n;
      for (let k = 0; k < SEG; k++) {
        const a = base + i * (SEG + 1) + k, b = base + i2 * (SEG + 1) + k;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(new THREE.Uint32BufferAttribute(idx, 1));
  fixTube(g);
  return g;
}
function fixTube(g) { // make triangles face along their normals
  const P = g.attributes.position, N = g.attributes.normal, I = g.index.array;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const ux = P.getX(b) - P.getX(a), uy = P.getY(b) - P.getY(a), uz = P.getZ(b) - P.getZ(a);
    const vx = P.getX(c) - P.getX(a), vy = P.getY(c) - P.getY(a), vz = P.getZ(c) - P.getZ(a);
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * N.getX(a) + cy * N.getY(a) + cz * N.getZ(a) < 0) { I[t + 1] = c; I[t + 2] = b; }
  }
}

// ---------- materials
export function topMaterial(T, cover, info, lightDir) {
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.78, metalness: 0,
    sheen: 0.55, sheenRoughness: 0.55, sheenColor: new THREE.Color('#fff1dc'),
  });
  const U = {
    uCover: { value: cover }, uInfo: { value: info },
    uSize: { value: new THREE.Vector2(T.CW * T.S, T.CH * T.S) },
    uLightDir: { value: lightDir }, uGlint: { value: 1.0 },
  };
  m.userData.U = U;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLoc; varying vec3 vWPos; varying vec3 vNW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position; vWPos = (modelMatrix * vec4(position,1.0)).xyz; vNW = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vLoc; varying vec3 vWPos; varying vec3 vNW;
uniform sampler2D uCover; uniform sampler2D uInfo; uniform vec2 uSize; uniform vec3 uLightDir; uniform float uGlint;
${GLSL_NOISE}
vec3 patchPick(vec3 hint, float h){
  // pastel fondant palette, biased by the orthophoto hint at the patch centre
  vec3 lemon = vec3(0.95,0.86,0.42), apricot = vec3(0.97,0.70,0.48), matcha = vec3(0.62,0.78,0.36),
       pist = vec3(0.76,0.86,0.52), mint = vec3(0.70,0.87,0.70), cream = vec3(0.98,0.93,0.74), rose = vec3(0.97,0.76,0.70);
  vec3 c = hint;
  float r = fract(h*7.13);
  if (r < 0.16) c = lemon; else if (r < 0.30) c = apricot; else if (r < 0.44) c = matcha; else if (r < 0.54) c = pist;
  else if (r < 0.62) c = mint; else if (r < 0.68) c = cream; else if (r < 0.72) c = rose;
  c = mix(c, hint, 0.2);
  return max(mix(vec3(dot(c, vec3(0.3,0.59,0.11))), c, 1.2), 0.0);
}`)
      .replace('#include <map_fragment>', `
vec2 uvC = vLoc.xz / uSize + 0.5;
vec3 baseC = texture2D(uCover, uvC).rgb;
vec4 inf = texture2D(uInfo, uvC);
baseC = max(mix(vec3(dot(baseC, vec3(0.3,0.59,0.11))), baseC, 1.25), 0.0);
diffuseColor.rgb *= baseC;
vec2 P = vLoc.xz;
float fw = max(length(fwidth(P)), 1e-5);
float hgt = 0.0;
// fondant: soft hand-rolled undulation
hgt += (vnoise(P*30.0)-0.5)*0.0016 + (vnoise(P*90.0+7.0)-0.5)*0.0006;
float fieldM = smoothstep(0.15, 0.85, inf.r);
float sugarM = inf.b;
float rough = inf.g;
if (fieldM > 0.001) {
  const float PS = 0.17;
  vec2 q = P / PS;
  vec2 n0 = floor(q), f0 = fract(q);
  vec2 mg = vec2(0.0), mr = vec2(0.0); float md = 8.0;
  for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++){
    vec2 g = vec2(float(i),float(j)); vec2 o = 0.12 + 0.76*h22(n0+g); vec2 r = g + o - f0; float d = dot(r,r);
    if (d < md) { md = d; mr = r; mg = g; }
  }
  float ed = 8.0; vec2 en = vec2(1.0,0.0);
  for (int j=-2;j<=2;j++) for (int i=-2;i<=2;i++){
    vec2 g = mg + vec2(float(i),float(j)); vec2 o = 0.12 + 0.76*h22(n0+g); vec2 r = g + o - f0;
    vec2 dd = r - mr;
    if (dot(dd,dd) > 1e-5) { float e = dot(0.5*(mr+r), normalize(dd)); if (e < ed) { ed = e; en = normalize(dd); } }
  }
  vec2 cid = n0 + mg; float ch = h12(cid);
  vec2 cuv = ((q + mr) * PS) / uSize + 0.5;
  vec3 hint = texture2D(uCover, cuv).rgb;
  vec3 pc = patchPick(hint, ch);
  pc *= 0.94 + 0.1*vnoise(P*14.0 + ch*30.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, pc, fieldM);
  float edW = ed * PS;                        // world distance to patch edge
  float seamW = max(0.0045, fw*1.3);
  float seam = 1.0 - smoothstep(0.0, seamW, edW);
  hgt -= seam * 0.004 * fieldM;
  diffuseColor.rgb *= 1.0 - seam*0.22*fieldM;
  // running stitches parallel to the edge
  float stF = 1.0 - smoothstep(0.0025, 0.007, fw);
  vec2 tg = vec2(-en.y, en.x);
  float along = dot(P, tg);
  float dash = smoothstep(0.30, 0.22, abs(fract(along/0.017) - 0.5));
  float band = smoothstep(0.0095, 0.0115, edW) * (1.0 - smoothstep(0.0135, 0.0155, edW));
  float st = band * dash * stF * fieldM;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.97, 0.9), st);
  hgt += st * 0.0012;
  // quilted diamonds
  float ang = ch * 3.14159;
  mat2 rot = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
  vec2 qq = rot * P / 0.034;
  float l1 = abs(fract(qq.x + qq.y) - 0.5), l2 = abs(fract(qq.x - qq.y) - 0.5);
  float qF = 1.0 - smoothstep(0.004, 0.012, fw);
  float quilt = (smoothstep(0.42, 0.5, max(l1, l2))) * qF * smoothstep(0.016, 0.03, edW);
  hgt -= quilt * 0.0016 * fieldM;
  diffuseColor.rgb *= 1.0 - quilt*0.06*fieldM;
}
// meringue / whipped snow: swirled peaks
float snow = smoothstep(0.35, 0.85, sugarM);
if (snow > 0.001) {
  vec2 sw = P*16.0; sw += vec2(vnoise(sw*0.7), vnoise(sw*0.7+5.0))*2.0;
  float w = vnoise(sw) * 0.6 + vnoise(sw*2.3) * 0.4;
  hgt += snow * w * 0.010;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.99, 0.97), snow*0.5);
}
`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(rough, roughness, 0.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
  float dhx = dFdx(hgt), dhy = dFdy(hgt);
  vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
  normal = normalize(abs(det) * normal - grad);
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  // soft glow of fondant (cheap subsurface): warm albedo lift
  totalEmissiveRadiance += diffuseColor.rgb * vec3(0.06, 0.045, 0.03);
  // sugar crystals: sparse facets that flash toward the window light
  vec3 Vw = normalize(cameraPosition - vWPos);
  vec3 Hw = normalize(uLightDir + Vw);
  float nl = max(dot(vNW, uLightDir), 0.0);
  float gl = 0.0;
  float fwl = max(length(fwidth(vLoc)), 1e-5);
  for (int s = 0; s < 2; s++) {
    float sc = s == 0 ? 70.0 : 260.0;
    float vis = s == 0 ? (1.0 - smoothstep(0.004, 0.02, fwl)) * 0.8 + 0.2 : 1.0 - smoothstep(0.0015, 0.005, fwl);
    vec3 gp = vLoc * sc; vec3 gi = floor(gp);
    float hs = h13(gi);
    float thr = mix(0.985, 0.90, sugarM);
    if (hs > thr) {
      vec3 cn = normalize((h33(gi + 3.7) * 2.0 - 1.0) * 0.55 + vNW);
      float sp = pow(max(dot(cn, Hw), 0.0), 120.0);
      float pt = smoothstep(0.5, 0.15, length(fract(gp) - 0.5));
      gl += sp * pt * vis;
    }
  }
  totalEmissiveRadiance += vec3(1.0, 0.96, 0.88) * gl * uGlint * (0.35 + 1.8*sugarM) * nl;
}`);
  };
  return m;
}

export function wallMaterial(T, cover) {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.8, sheen: 0.3, sheenRoughness: 0.6, sheenColor: new THREE.Color('#fff0d0') });
  const U = { uCover: { value: cover }, uSize: { value: new THREE.Vector2(T.CW * T.S, T.CH * T.S) } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aTop; varying float vTop; varying vec3 vLoc;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTop = aTop; vLoc = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vTop; varying vec3 vLoc; uniform sampler2D uCover; uniform vec2 uSize;
${GLSL_NOISE}`)
      .replace('#include <map_fragment>', `
vec3 L = vLoc;
float dt = vTop - L.y;
vec2 P = L.xz;
float along = P.x * 0.73 + P.y * 0.68;
float wob = (vnoise(vec2(along*9.0, 1.3))-0.5)*0.018 + (vnoise(vec2(along*37.0, 4.1))-0.5)*0.005;
float y2 = L.y + wob;
const float PER = 0.47;
float ph = mod(y2 - 0.1, PER);
vec3 col; float rough = 0.85; float hgt = 0.0; float jamGlow = 0.0;
// sponge with crumb pores
vec3 q = vec3(along*1.0, y2, dot(P, vec2(-0.68,0.73))) ;
float fwl = length(fwidth(L));
// crumb: round air pockets of varied size (cellular noise), fading out when they are too small to see
float pores = 0.0, rim = 0.0;
{
  vec3 q = L * vec3(170.0, 210.0, 170.0); q.xz += vnoise3(L * 40.0) * 0.8; vec3 qi = floor(q), qf = fract(q);
  float best = 9.0, rad = 0.3;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 o = h33(qi + g);
    float d = length(g + o - qf) / (0.08 + 0.34 * o.x * o.x);
    if (d < best) { best = d; }
  }
  float vis = 1.0 - smoothstep(0.002, 0.006, fwl);
  pores = (1.0 - smoothstep(0.55, 1.0, best)) * vis;
  rim = smoothstep(0.85, 1.0, best) * (1.0 - smoothstep(1.0, 1.25, best)) * vis;
}
vec3 sponge = mix(vec3(1.0, 0.74, 0.34), vec3(1.0, 0.84, 0.48), vnoise3(L*18.0));
sponge = mix(sponge, vec3(0.78, 0.48, 0.2), pores*0.6) * (1.0 + rim * 0.06);
hgt = -pores * 0.0016 + (vnoise3(L*60.0)-0.5)*0.0008;
col = sponge;
float crumbEdge = 0.012;
if (ph < crumbEdge) col = mix(vec3(0.86, 0.6, 0.3), col, ph/crumbEdge);   // golden crust under each layer
float jamTop = PER - 0.07, jamBot = PER - 0.118;
if (ph > jamBot && ph < jamTop) {
  float j = vnoise(vec2(along*40.0, y2*40.0));
  col = mix(vec3(0.70, 0.07, 0.17), vec3(0.86, 0.18, 0.28), j);
  rough = 0.18; hgt = (j-0.5)*0.0008 - 0.002 * sin(3.14159 * (ph - jamBot) / (jamTop - jamBot)); jamGlow = 1.0;
  // seeds
  float seed = smoothstep(0.82, 0.9, vnoise3(L*210.0));
  col = mix(col, vec3(0.45, 0.04, 0.08), seed);
} else if (ph >= jamTop) {
  col = mix(vec3(1.0, 0.96, 0.86), vec3(1.0, 0.93, 0.80), vnoise3(L*40.0)); jamGlow = -0.4;
  rough = 0.5; hgt = (vnoise3(L*70.0)-0.5)*0.0012 + 0.006 * sin(3.14159 * (ph - jamTop) / (PER - jamTop));
}
// bottom crust
if (L.y < 0.03) col = mix(vec3(0.82, 0.55, 0.27), col, L.y/0.03);
// crumb coat + fondant skin at the top edge
float fondT = 0.026, crumbT = 0.044;
if (dt < crumbT) { col = vec3(1.0, 0.97, 0.91); rough = 0.55; hgt = (vnoise3(L*90.0)-0.5)*0.0008; jamGlow = 0.0; }
if (dt < fondT) {
  vec3 fc = texture2D(uCover, P / uSize + 0.5).rgb;
  col = fc; rough = 0.75; hgt = -smoothstep(fondT-0.004, fondT, dt)*0.002;
}
diffuseColor.rgb *= col;
`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
  float dhx = dFdx(hgt), dhy = dFdy(hgt);
  vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
  normal = normalize(abs(det) * normal - grad);
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * (vec3(0.12,0.08,0.03) + max(jamGlow, 0.0) * vec3(0.22, 0.03, 0.04) + max(-jamGlow, 0.0) * vec3(0.25, 0.23, 0.2));`);
  };
  return m;
}
