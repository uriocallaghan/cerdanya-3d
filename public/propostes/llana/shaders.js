// Llana — every shader of the felt set. GLSL ES 3.00, written by hand.
// Colour is worked in display space on purpose: the palette is painted, not simulated.

const HEAD = `#version 300 es
precision highp float;
precision highp int;
`;

// lighting shared by everything that stands on the table: a warm lamp, a blue-violet fill
const COMMON = `
uniform vec3 uSun;      // direction to the key lamp
uniform vec3 uEye;
uniform vec3 uDof;      // x: strength, y: focus distance
uniform vec4 uCloud[8]; // x,y,z,radius of each cotton cloud
const vec3 KEY = vec3(0.66, 0.56, 0.31);
const vec3 SHADE = vec3(0.47, 0.50, 0.72);
float cloudShade(vec3 p) {
  float s = 1.0;
  for (int i = 0; i < 8; i++) {
    vec4 c = uCloud[i];
    float d = length(p.xz + uSun.xz * ((c.y - p.y) / uSun.y) - c.xz);
    s *= 1.0 - 0.30 * (1.0 - smoothstep(c.w * 0.5, c.w * 1.15 + 0.01, d));
  }
  return s;
}
float wrapLight(vec3 n) { return clamp((dot(n, uSun) + 0.42) / 1.42, 0.0, 1.0); }
float coc(float d) { return clamp(uDof.x * abs(d - uDof.y) / (d * uDof.y), 0.0, 1.0); }
`;

// the felt itself: which wool lies where. Used by the one-off albedo bake and by the base layer.
const FELT = `
uniform sampler2D uCover;   // r forest, g dry, b valley-floor patchwork
uniform sampler2D uFibre;   // r hair seeds, g strands, b clumps
uniform vec4 uMap;          // xz (km) → map uv
const vec3 C_MEADOW_SUN = vec3(0.77, 0.87, 0.43);
const vec3 C_MEADOW     = vec3(0.60, 0.80, 0.37);
const vec3 C_MEADOW_MID = vec3(0.40, 0.70, 0.36);
const vec3 C_ALP        = vec3(0.80, 0.83, 0.50);
const vec3 C_FOREST     = vec3(0.26, 0.56, 0.40);
const vec3 C_FOREST_D   = vec3(0.17, 0.44, 0.37);
const vec3 C_ROCK       = vec3(0.71, 0.67, 0.82);
const vec3 C_SNOW       = vec3(0.99, 0.985, 0.97);
const vec3 C_GOLD       = vec3(0.95, 0.80, 0.38);
const vec3 C_STRAW      = vec3(0.96, 0.89, 0.60);
const float CELL = 1.9;
const mat2 PROT = mat2(0.9063, 0.4226, -0.4226, 0.9063);
vec2 h22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
struct Felt { vec3 col; float fur; float seam; float thread; };

// valley-floor fields: irregular felt pieces (a jittered Voronoi), each sewn down with a running stitch
void patchwork(vec2 xz, out vec2 site, out float edge, out float along, out float id) {
  vec2 q = PROT * xz / CELL, n = floor(q), f = q - n, mg = vec2(0.0), mr = vec2(0.0);
  float md = 9.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j)), r = g + 0.14 + 0.72 * h22(n + g) - f; float d = dot(r, r);
    if (d < md) { md = d; mr = r; mg = g; }
  }
  edge = 9.0; vec2 en = vec2(1.0, 0.0);
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec2 g = mg + vec2(float(i), float(j)), r = g + 0.14 + 0.72 * h22(n + g) - f, dr = r - mr;
    if (dot(dr, dr) > 1e-4) { vec2 nn = normalize(dr); float d = dot(0.5 * (mr + r), nn); if (d < edge) { edge = d; en = nn; } }
  }
  along = dot(q, vec2(-en.y, en.x));
  site = (q + mr) * PROT * CELL;
  id = h22(n + mg + 17.3).x;
}
vec3 patchColor(float id, float dry) {
  float g = fract(id * 7.31);
  if (id < 0.24 + 0.45 * dry) return g < 0.6 ? C_GOLD : C_STRAW;
  if (id > 0.95) return vec3(0.87, 0.64, 0.47);
  return g < 0.26 ? vec3(0.80, 0.89, 0.47) : g < 0.52 ? C_MEADOW : g < 0.78 ? vec3(0.45, 0.72, 0.36) : vec3(0.69, 0.78, 0.38);
}
Felt feltAt(vec2 xz, float elev, float steep, vec4 w1, vec4 w2, float px) {
  Felt F; F.seam = 1.0; F.thread = 0.0;
  vec3 cov = texture(uCover, xz * uMap.xy + 0.5).rgb;
  float wisp = (w1.b - 0.5) * 0.55 + (w2.g - 0.3) * 0.16;      // needle-felted borders are never clean
  float e = elev + wisp * 240.0;
  vec3 col = mix(C_MEADOW_SUN, C_MEADOW, smoothstep(0.38, 0.62, w1.b + (w2.b - 0.5) * 0.2));
  col *= mix(vec3(1.05, 1.0, 0.86), vec3(0.94, 1.0, 1.06), w2.b);                 // tufts of slightly different wool, carded together
  col = mix(col, C_MEADOW_MID, smoothstep(1500.0, 1950.0, e) * 0.45);
  col = mix(col, C_ALP, smoothstep(2020.0, 2260.0, e));
  float fur = 0.5;
  float pl = cov.b + wisp * 0.12;
  if (pl > 0.42) {
    vec2 site; float edge, along, id; patchwork(xz, site, edge, along, id);
    float inP = smoothstep(0.44, 0.52, pl);
    float dry = textureLod(uCover, site * uMap.xy + 0.5, 0.0).g;
    vec3 pc = patchColor(id, dry) * (0.96 + 0.08 * fract(id * 31.7));
    col = mix(col, pc, inP); fur = mix(fur, 0.15, inP);
    F.seam = mix(1.0, smoothstep(0.0, 0.085, edge), inP);
    float pq = px / CELL;
    float st = smoothstep(0.026 + pq, 0.026 - pq * 0.5, abs(edge - 0.13)) * smoothstep(0.3 + pq * 4.5, 0.3 - pq * 2.0, abs(fract(along * 4.5) - 0.5));
    F.thread = st * inP * smoothstep(0.09, 0.02, pq);
  }
  float fo = smoothstep(0.40, 0.56, cov.r + wisp * 0.34);
  vec3 fc = mix(C_FOREST_D, C_FOREST, smoothstep(0.3, 0.7, w2.b));
  fc = mix(fc, vec3(0.40, 0.66, 0.42), smoothstep(0.55, 0.8, w1.b + (w2.g - 0.3) * 0.5) * 0.55);     // lighter dabs
  col = mix(col, fc, fo); fur = mix(fur, 0.85, fo);
  F.seam = mix(F.seam, 1.0, fo); F.thread *= 1.0 - fo;
  float ro = smoothstep(2170.0, 2260.0, e + steep * 380.0);
  col = mix(col, C_ROCK * (0.93 + 0.14 * w2.b), ro); fur = mix(fur, 0.22, ro);
  float sn = smoothstep(2440.0, 2510.0, e - steep * 200.0);
  col = mix(col, C_SNOW, sn); fur = mix(fur, 0.8, sn);
  F.col = col; F.fur = fur;
  return F;
}
`;

export const FULL_VS = `${HEAD}
out vec2 vUV;
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); vUV = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }
`;

// one-off: paint the whole valley's wool colours into a texture for the fur shells to read
export const BAKE_FS = `${HEAD}${FELT}
uniform sampler2D uRelief;
uniform float uBakePx;   // relief texels per bake texel
uniform vec4 uHeight;   // hMin, hRange, km per texel x/y
in vec2 vUV; out vec4 o;
float elevAt(vec2 uv) { vec4 t = texture(uRelief, uv); return uHeight.x + (t.r * 65280.0 + t.g * 255.0) / 65535.0 * uHeight.y; }
void main() {
  vec2 uv = vec2(vUV.x, vUV.y), xz = (uv - 0.5) / uMap.xy;
  vec2 d = 1.0 / vec2(textureSize(uRelief, 0));
  float e = elevAt(uv);
  vec2 g = vec2(elevAt(uv + vec2(d.x, 0.0)) - elevAt(uv - vec2(d.x, 0.0)), elevAt(uv + vec2(0.0, d.y)) - elevAt(uv - vec2(0.0, d.y))) * uHeight.zw;
  float steep = 1.0 - 1.0 / sqrt(1.0 + dot(g, g));
  vec4 w1 = texture(uFibre, xz * 0.045), w2 = texture(uFibre, xz * 0.31);
  Felt F = feltAt(xz, e, steep, w1, w2, 0.5 * (1.0 / uMap.x) / float(textureSize(uRelief, 0).x) * uBakePx);
  vec3 thread = mix(vec3(1.0, 0.97, 0.86), vec3(0.66, 0.30, 0.20), step(0.84, F.col.r));
  o = vec4(mix(F.col, thread, F.thread * 0.85), F.fur * (0.12 + 0.88 * F.seam) * (1.0 - 0.8 * F.thread));
}
`;

const TERRAIN_VARY = (io) => `
${io} vec2 vXZ; ${io} float vH; ${io} vec3 vLit; ${io} float vRim; ${io} float vDist; ${io} vec3 vNor; ${io} float vElev; ${io} vec2 vAux;
`;
export const TERRAIN_VS = `${HEAD}${COMMON}
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec3 aFur; // length, ao, sun
uniform mat4 uVP; uniform float uShells; uniform float uBase; uniform vec2 uElevK; uniform float uFurK;
${TERRAIN_VARY('out')}
void main() {
  float h = uBase > 0.5 ? 0.0 : (float(gl_InstanceID) + 1.0) / uShells;
  vec3 n = aNor;
  vec3 comb = vec3(n.x, -0.22, n.z) * 0.6;                    // combed downhill, drooping a little
  vec3 p = aPos + (n * h + comb * h * h) * aFur.x * uFurK;
  float cs = cloudShade(aPos);
  vec3 v = normalize(uEye - p);
  float rim = pow(clamp(1.0 - abs(dot(n, v)), 0.0, 1.0), 2.2);
  vLit = SHADE * (0.42 + 0.58 * aFur.y) + KEY * wrapLight(n) * aFur.z * cs;
  vRim = rim * (0.35 + 0.65 * aFur.z * cs) * (0.5 + 0.9 * pow(max(dot(-v, uSun), 0.0), 2.0));
  vXZ = aPos.xz; vH = h; vNor = n; vElev = aPos.y * uElevK.x + uElevK.y; vAux = vec2(aFur.y, aFur.z * cs);
  gl_Position = uVP * vec4(p, 1.0); vDist = gl_Position.w;
}
`;
export const TERRAIN_BASE_FS = `${HEAD}${COMMON}${FELT}
${TERRAIN_VARY('in')}
uniform vec3 uFib;
out vec4 o;
void main() {
  vec3 n = normalize(vNor);
  vec4 w1 = texture(uFibre, vXZ * 0.045), w2 = texture(uFibre, vXZ * 0.31);
  float strand = mix(texture(uFibre, vXZ * uFib.x).g, texture(uFibre, vXZ * uFib.x * 2.0).g, uFib.z);   // fibres stay visible at every zoom
  float px = max(fwidth(vXZ.x), fwidth(vXZ.y));
  Felt F = feltAt(vXZ, vElev, 1.0 - n.y, w1, w2, px);
  vec3 col = F.col * mix(vec3(0.76, 0.82, 0.92), vec3(1.15, 1.12, 0.93), strand * 0.8 + w2.b * 0.2);   // heathered, matted strands
  col *= mix(0.6, 1.0, F.seam);                                                // the quilted groove
  vec3 thread = mix(vec3(1.0, 0.97, 0.86), vec3(0.66, 0.30, 0.20), step(0.84, F.col.r));    // cream on the greens, russet on the gold
  col = mix(col, thread * (0.9 + 0.2 * strand), F.thread);
  vec3 lit = SHADE * (0.42 + 0.58 * vAux.x) + KEY * wrapLight(n) * vAux.y;
  o = vec4(col * lit + vRim * vec3(0.20, 0.18, 0.12), coc(vDist));
}
`;
export const TERRAIN_SHELL_FS = `${HEAD}
uniform sampler2D uAlbedo; uniform sampler2D uFibre; uniform vec4 uMap;
uniform vec3 uFib;      // fibre octave, (unused), blend to the next octave
uniform vec2 uBoil;
${TERRAIN_VARY('in')}
out vec4 o;
void main() {
  vec4 alb = texture(uAlbedo, vXZ * uMap.xy + 0.5);
  float curl = 0.45 + smoothstep(0.58, 0.8, alb.a);                            // firs (and snow) are curlier wool
  vec2 b0 = vXZ * uFib.x;
  float ph = dot(b0, vec2(21.0, 29.0));                                        // every fibre curls its own way
  vec2 lean = curl * 0.011 * vec2(sin(vH * 6.5 + ph), cos(vH * 5.0 + ph * 1.3)) * vH + uBoil * vH * vH;
  vec2 fuv = b0 + lean;
  vec4 fa = texture(uFibre, fuv), fb = texture(uFibre, fuv * 2.0);
  vec2 sd = mix(fa.rg, fb.rg, uFib.z);
  float seed = max(sd.r, sd.g * 0.62);                                          // loose hairs over a tangle of lying strands
  float tpp = max(fwidth(fuv.x), fwidth(fuv.y)) * 512.0 * (1.0 + uFib.z);      // texels per pixel
  float soft = clamp(0.08 + 0.11 * log2(max(tpp, 1.0)), 0.08, 0.55);
  float dens = (0.82 + 0.5 * alb.a) * smoothstep(0.015, 0.12, alb.a);
  float a = smoothstep(vH - soft, vH + soft, seed * dens * 1.2) * dens;
  a *= 1.0 - vH * vH * 0.4;
  if (a < 0.015) discard;
  vec3 col = alb.rgb * mix(0.76, 1.07, vH) * mix(vec3(0.90, 0.94, 1.02), vec3(1.08, 1.05, 0.93), sd.g);   // dark roots, heathered
  o = vec4(col * vLit + vRim * (0.25 + 0.75 * vH) * vec3(0.34, 0.30, 0.20), min(a, 0.92));
}
`;

// the cut edge of the slab: layers of coloured wool, like sediments
export const WALL_VS = `${HEAD}${COMMON}
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in float aU;
uniform mat4 uVP; uniform float uShells; uniform float uBase; uniform float uFurLen;
out vec3 vP; out float vU; out float vH; out vec3 vLit; out float vRim; out float vDist;
void main() {
  float h = uBase > 0.5 ? 0.0 : (float(gl_InstanceID) + 1.0) / uShells;
  vec3 p = aPos + (aNor * h + vec3(0.0, -0.3, 0.0) * h * h) * uFurLen;
  vec3 v = normalize(uEye - p);
  vLit = SHADE * 0.82 + KEY * wrapLight(aNor) * cloudShade(aPos);
  vRim = pow(clamp(1.0 - abs(dot(normalize(aNor), v)), 0.0, 1.0), 2.2);
  vP = aPos; vU = aU; vH = h;
  gl_Position = uVP * vec4(p, 1.0); vDist = gl_Position.w;
}
`;
export const WALL_FS = `${HEAD}${COMMON}
uniform sampler2D uFibre; uniform float uBase; uniform vec2 uBoil;
in vec3 vP; in float vU; in float vH; in vec3 vLit; in float vRim; in float vDist;
out vec4 o;
void main() {
  vec4 w = texture(uFibre, vec2(vU * 0.05, vP.y * 0.21));
  vec4 f = texture(uFibre, vec2(vU * 0.33, vP.y * 0.9) + uBoil * vH * vH);
  float y = vP.y + (w.b - 0.5) * 0.5 + (f.g - 0.3) * 0.07;
  vec3 c = vec3(0.93, 0.87, 0.74);                                  // the cream slab everything is felted onto
  c = mix(c, vec3(0.83, 0.47, 0.34), smoothstep(0.50, 0.55, y));    // terracotta
  c = mix(c, vec3(0.93, 0.74, 0.36), smoothstep(0.98, 1.03, y));    // ochre
  c = mix(c, vec3(0.62, 0.76, 0.40), smoothstep(1.50, 1.55, y));    // moss
  c = mix(c, vec3(0.29, 0.55, 0.45), smoothstep(2.15, 2.20, y));    // fir
  c = mix(c, vec3(0.66, 0.62, 0.80), smoothstep(2.95, 3.00, y));    // lilac
  c = mix(c, vec3(0.97, 0.96, 0.95), smoothstep(3.90, 3.95, y));    // snow
  if (uBase > 0.5) {
    c *= 0.78 + 0.34 * f.g;
    c *= mix(0.72, 1.0, smoothstep(0.0, 0.35, vP.y));              // contact with the mat
    o = vec4(c * vLit + vRim * vec3(0.16, 0.14, 0.10), coc(vDist));
  } else {
    float tpp = max(fwidth(vU), fwidth(vP.y)) * 0.33 * 512.0;
    float soft = clamp(0.07 + 0.11 * log2(max(tpp, 1.0)), 0.07, 0.55);
    float a = smoothstep(vH - soft, vH + soft, f.r * 1.2) * (1.0 - vH * vH * 0.4);
    if (a < 0.015) discard;
    o = vec4(c * mix(0.74, 1.14, vH) * vLit + vRim * vH * vec3(0.3, 0.26, 0.18), min(a, 0.9));
  }
}
`;

// instanced felt things: firs, round trees, houses, sheep, cows, cotton clouds, the yarn river
export const THING_VS = `${HEAD}${COMMON}
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec4 aCol; layout(location=3) in vec2 aUV;
layout(location=4) in vec4 iA;   // x, y, z, scale
layout(location=5) in vec4 iB;   // yaw, phase, animation, tint
uniform mat4 uVP; uniform float uShells; uniform float uBase; uniform float uFurLen; uniform float uTick; uniform int uKind; uniform float uLift; uniform float uCloudK[8];
out vec3 vCol; out vec3 vLit; out float vRim; out vec2 vUV; out vec3 vObj; out vec3 vN; out float vH; out float vDist; out float vFur; out float vNy;
void main() {
  float h = uBase > 0.5 ? 0.0 : (float(gl_InstanceID % int(uShells)) + 1.0) / uShells;
  float yaw = iB.x, ph = iB.y; int anim = int(iB.z + 0.5);
  vec3 off = vec3(0.0);
  if (anim == 1) {                                             // a sheep: now and then a little hop
    float g = fract(uTick * 0.09 + ph * 7.13);
    if (g < 0.08) off.y = sin(g * 39.27) * 0.42 * iA.w;
    yaw += sin(uTick * 0.6 + ph * 40.0) * 0.07;
  } else if (anim == 2) {                                      // a cloud swinging on its thread
    float a = uTick * 0.42 + ph * 6.283;
    off = vec3(sin(a) * 0.5, sin(a * 1.7 + 1.0) * 0.14, cos(a * 0.8) * 0.32);
  }
  float c = cos(yaw), s = sin(yaw);
  vec3 lp = aPos + (aNor * h + vec3(0.0, -0.25, 0.0) * h * h * float(uKind != 2)) * (uFurLen * aCol.a);
  float sc = iA.w; vec3 at = iA.xyz;
  if (uKind == 2) {                                            // a cloud in the shot's way is drawn up on its thread, out of frame
    int ci = int(iB.w + 0.5); float k = uCloudK[ci]; vec3 cc = uCloud[ci].xyz;
    sc *= k; at = mix(vec3(cc.x, cc.y + 14.0, cc.z), at, k);
  }
  vec3 wp = vec3(c * lp.x + s * lp.z, lp.y, -s * lp.x + c * lp.z) * sc + at + off + vec3(0.0, uLift, 0.0);
  vec3 wn = normalize(vec3(c * aNor.x + s * aNor.z, aNor.y, -s * aNor.x + c * aNor.z));
  vec3 v = normalize(uEye - wp);
  float nl = wrapLight(wn);
  vRim = pow(clamp(1.0 - abs(dot(wn, v)), 0.0, 1.0), 2.4);
  if (uKind == 2) {
    vLit = mix(vec3(0.70, 0.76, 0.97), vec3(1.07, 1.05, 1.0), clamp(nl * 0.75 + wn.y * 0.45 + 0.12, 0.0, 1.0));
  } else {
    float ground = uKind == 0 ? mix(0.66, 1.0, smoothstep(0.0, 0.55, aPos.y)) : 0.72 + 0.28 * wn.y;
    vLit = (SHADE * 0.95 + KEY * nl * cloudShade(wp)) * ground;
  }
  vCol = uKind == 2 ? aCol.rgb : mix(aCol.rgb, aCol.rgb * vec3(1.16, 1.04, 0.74), iB.w);
  vUV = aUV; vObj = aPos; vN = aNor; vH = h; vFur = aCol.a; vNy = wn.y;
  gl_Position = uVP * vec4(wp, 1.0); vDist = gl_Position.w;
}
`;
export const THING_FS = `${HEAD}${COMMON}
uniform sampler2D uFibre; uniform float uBase; uniform int uKind; uniform float uFibScale; uniform vec2 uBoil; uniform float uSoft;
in vec3 vCol; in vec3 vLit; in float vRim; in vec2 vUV; in vec3 vObj; in vec3 vN; in float vH; in float vDist; in float vFur; in float vNy;
out vec4 o;
void main() {
  vec3 an = abs(vN);
  vec2 fuv = (an.y > 0.62 ? vObj.xz : (an.x > an.z ? vObj.zy : vObj.xy)) * uFibScale;
  if (uKind == 1) fuv = vec2(vUV.x * 0.9, vUV.y * 0.5);
  vec3 col = vCol;
  if (uKind == 1) {                                            // two-ply yarn: a twist of lighter and darker blue
    float t = sin(vUV.x * 5.0 + vUV.y * 6.2832);
    col *= mix(vec3(0.80, 0.88, 1.0), vec3(1.12, 1.10, 1.02), smoothstep(-0.15, 0.15, t)) * (0.60 + 0.48 * pow(abs(t), 0.5));
  }
  if (uBase > 0.5) {
    vec4 f = texture(uFibre, fuv);
    col *= 0.84 + 0.30 * f.g;
    if (uKind != 1 && vUV.y > -0.5) {                          // blanket stitch along a sewn edge
      float w = fwidth(vUV.x) * 14.0 + 0.001;
      float su = abs(fract(vUV.x * 14.0) - 0.5);
      float tooth = smoothstep(0.13 + w, 0.13 - w, su) * step(vUV.y, 0.36) * step(0.03, vUV.y);
      float wy = fwidth(vUV.y) + 0.001;
      float rail = smoothstep(0.05 + wy, 0.05 - wy, abs(vUV.y - 0.36));
      col = mix(col, vec3(1.0, 0.95, 0.80), max(tooth, rail) * 0.92 * smoothstep(0.45, 0.12, w));
    }
    o = vec4(col * vLit + vRim * vec3(0.26, 0.23, 0.16), coc(vDist));
  } else {
    if (vFur < 0.02) discard;
    vec2 q = fuv + uBoil * vH * vH;
    float seed = texture(uFibre, q).r;
    float tpp = max(fwidth(q.x), fwidth(q.y)) * 512.0;
    float soft = clamp(0.08 + 0.11 * log2(max(tpp, 1.0)), 0.08, 0.55);
    float a = smoothstep(vH - soft, vH + soft, seed * 1.3) * (1.0 - vH * vH * 0.4);
    a = max(a, uSoft * (1.0 - vH)) * (1.0 - vH * uSoft);                // cotton and pompoms are denser, cloudier
    if (a < 0.015) discard;
    o = vec4(col * mix(0.92, 1.12, vH) * vLit + vRim * (0.3 + 0.7 * vH) * vec3(0.3, 0.27, 0.2), min(a, 0.92));
  }
}
`;

// the threads the clouds hang from
export const THREAD_VS = `${HEAD}
layout(location=0) in vec2 aC;        // side, t
layout(location=4) in vec4 iA;        // cloud x, top y, z, phase
uniform mat4 uVP; uniform vec3 uEye; uniform float uTick; uniform float uCloudK[8];
out float vT; out float vK;
void main() {
  float a = uTick * 0.42 + iA.w * 6.283;
  vec3 sw = vec3(sin(a) * 0.5, sin(a * 1.7 + 1.0) * 0.14, cos(a * 0.8) * 0.32) * (1.0 - aC.y);
  vec3 p = iA.xyz + sw + vec3(0.0, aC.y * 90.0, 0.0);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), uEye - p));
  vec4 clip = uVP * vec4(p, 1.0);
  p += right * aC.x * max(0.012, 0.00055 * clip.w);
  gl_Position = uVP * vec4(p, 1.0); vT = aC.y; vK = uCloudK[gl_InstanceID / 2];
}
`;
export const THREAD_FS = `${HEAD}
in float vT; in float vK; out vec4 o;
void main() { o = vec4(0.97, 0.96, 0.99, 0.42 * (1.0 - vT * 0.8) * vK); }
`;

// table, felt mat and the sky cloth share a vertex shader
export const STAGE_VS = `${HEAD}
layout(location=0) in vec3 aPos;
uniform mat4 uVP;
out vec3 vP; out float vDist;
void main() { vP = aPos; gl_Position = uVP * vec4(aPos, 1.0); vDist = gl_Position.w; }
`;
export const TABLE_FS = `${HEAD}${COMMON}
uniform sampler2D uFibre; uniform float uMat; uniform vec2 uMatC;   // mat radius, centre
in vec3 vP; in float vDist; out vec4 o;
float h1(float x) { return fract(sin(x * 127.1) * 43758.5453); }
void main() {
  vec2 p = vP.xz;
  float row = floor(p.y / 17.0), offs = h1(row) * 120.0, colI = floor((p.x + offs) / 120.0), pid = h1(row * 7.3 + colI * 13.7);
  vec2 l = vec2(fract((p.x + offs) / 120.0) * 120.0, fract(p.y / 17.0) * 17.0);
  float gap = smoothstep(0.0, 0.16, min(l.y, 17.0 - l.y)) * smoothstep(0.0, 0.16, min(l.x, 120.0 - l.x));
  float g = texture(uFibre, vec2(p.x * 0.0035 + pid * 7.0, p.y * 0.03 + pid * 3.0)).b;
  float fine = texture(uFibre, vec2(p.x * 0.012 + pid, p.y * 0.21)).g;
  float rings = sin((p.y + g * 9.0) * 1.7 + pid * 40.0) * 0.5 + 0.5;
  vec3 wood = mix(vec3(0.80, 0.62, 0.42), vec3(0.95, 0.80, 0.58), g);
  wood *= (0.93 + 0.09 * rings) * (0.90 + 0.18 * pid) * (0.94 + 0.10 * fine) * mix(0.5, 1.0, gap);
  float r = length(p - uMatC - vec2(-uSun.x, -uSun.z) * 2.2);
  float sh = 1.0 - smoothstep(uMat - 1.0, uMat + 4.5, r);
  wood *= 1.0 - 0.5 * sh;
  wood *= mix(1.0, 0.62, smoothstep(40.0, 110.0, length(p - uMatC)));          // the lamp only reaches so far
  wood *= SHADE * 0.9 + KEY * 0.95 * cloudShade(vP);
  o = vec4(wood, coc(vDist));
}
`;
export const MAT_FS = `${HEAD}${COMMON}
uniform sampler2D uFibre; uniform sampler2D uLight; uniform sampler2D uRelief; uniform vec4 uMap; uniform float uMat; uniform vec2 uMatC;
in vec3 vP; in float vDist; out vec4 o;
void main() {
  vec2 p = vP.xz; float r = length(p - uMatC);
  vec4 f = texture(uFibre, p * 0.31), w = texture(uFibre, p * 0.045), f3 = texture(uFibre, p * 1.7);
  vec3 col = mix(vec3(0.86, 0.80, 0.66), vec3(0.93, 0.88, 0.76), w.b) * (0.80 + 0.20 * f.g + 0.14 * f3.g);
  col = mix(col, vec3(0.62, 0.55, 0.48), step(0.93, f.g) * 0.35);                 // heathered flecks
  // blanket stitch round the rim, in the red of the roofs
  float arc = atan(p.y - uMatC.y, p.x - uMatC.x) * uMat, e = uMat - r;
  float wpx = fwidth(r) + 0.0005;
  float tooth = smoothstep(0.075 + wpx, 0.075 - wpx, abs(fract(arc / 0.95) - 0.5) * 0.95) * step(e, 1.05) * step(0.0, vP.y + 0.02);
  float rail = smoothstep(0.075 + wpx, 0.075 - wpx, abs(e - 1.05));
  float st = max(tooth, rail) * smoothstep(0.35, 0.1, wpx) * step(vP.y, 0.01) * step(-0.01, vP.y);
  col = mix(col, vec3(0.80, 0.30, 0.22) * (0.85 + 0.3 * f3.g), st);
  // the shadow of the valley on its mat
  vec2 uv = p * uMap.xy + 0.5;
  vec2 inb = step(vec2(0.0), uv) * step(uv, vec2(1.0));
  float sh = texture(uLight, uv).b * inb.x * inb.y;
  float sd = (texture(uRelief, uv).b * 255.0 - 128.0) / 3.0;                        // px, + inside the slab
  float ao = (1.0 - smoothstep(-16.0, 1.0, -sd) * 0.0) * smoothstep(-13.0, 0.0, sd) * inb.x * inb.y;
  col *= 1.0 - 0.42 * sh - 0.25 * ao;
  float side = step(vP.y, -0.01);
  col *= mix(1.0, 0.72 + 0.28 * smoothstep(-0.5, 0.0, vP.y), side);
  col *= SHADE * 0.95 + KEY * 0.98 * cloudShade(vP);
  o = vec4(col, coc(vDist));
}
`;
export const SKY_FS = `${HEAD}${COMMON}
uniform sampler2D uFibre; uniform float uRad; uniform vec2 uSunAt; uniform vec2 uMatC;   // azimuth (rad), height
in vec3 vP; in float vDist; out vec4 o;
float h1(float x) { return fract(sin(x * 127.1) * 43758.5453); }
float cloudShape(vec2 q, float s) {          // a flat felt cumulus: a row of circles on a straight base
  float d = 1e3;
  for (int i = 0; i < 5; i++) { float k = float(i); vec2 c = vec2((k - 2.0) * 7.5 * s, (2.5 + 4.5 * h1(k * 3.1 + s * 9.0)) * s * (1.0 - abs(k - 2.0) * 0.22)); d = min(d, length(q - c) - (6.0 + 3.5 * h1(k + s * 5.0)) * s * (1.0 - abs(k - 2.0) * 0.16)); }
  return max(d, -q.y);
}
void main() {
  vec2 rel = vP.xz - uMatC;
  if (dot(rel, uEye.xz - vP.xz) > 0.0) discard;                         // the set is open on the camera's side
  float th = atan(rel.x, -rel.y), y = vP.y, t = clamp(y / 95.0, 0.0, 1.0);
  const float K = 0.24;
  vec2 sw = vec2(th * uRad, y);                                         // unrolled cloth, in km
  vec3 col = mix(vec3(0.97, 0.93, 0.80), vec3(0.72, 0.87, 0.96), smoothstep(0.0, 0.14, t));
  col = mix(col, vec3(0.36, 0.64, 0.93), smoothstep(0.08, 0.5, t));
  col = mix(col, vec3(0.22, 0.52, 0.88), smoothstep(0.4, 1.0, t));
  float weave = sin(sw.x * 7.0) * sin(sw.y * 7.0);
  vec4 f = texture(uFibre, sw * 0.02);
  col *= 0.975 + 0.028 * weave * smoothstep(0.6, 0.2, fwidth(sw.y) * 7.0) + 0.05 * (f.b - 0.5) + 0.03 * sin(th * 11.0 + sin(y * 0.05) * 1.5);   // weave, slubs, soft folds
  // appliqué clouds sewn onto the cloth
  for (int i = 0; i < 7; i++) {
    float k = float(i), a = -2.6 + k * 2.2 + h1(k) * 0.5, s = (i < 3 ? 0.55 : 1.0) + h1(k + 2.0) * 0.7;
    float da = th - a; da -= 6.2832 * floor(da / 6.2832 + 0.5);
    vec2 q = vec2(da * uRad, y - (i < 3 ? 9.0 + 7.0 * h1(k + 7.0) : 26.0 + 34.0 * h1(k + 7.0))) / K;
    float d = cloudShape(q, s), ds = cloudShape(q + vec2(-2.0, 2.5), s);
    col *= 1.0 - 0.16 * (1.0 - smoothstep(-1.0, 4.0, ds));
    vec3 cc = mix(vec3(0.80, 0.85, 0.97), vec3(1.0, 0.99, 0.97), smoothstep(0.0, 9.0 * s, q.y)) * (0.93 + 0.1 * f.g);
    float stitch = smoothstep(0.5, 0.25, abs(d + 1.6)) * step(0.5, fract((q.x + q.y) * 0.22));
    cc = mix(cc, vec3(0.55, 0.68, 0.92), stitch);
    col = mix(col, cc, 1.0 - smoothstep(-0.15, 0.15, d));
  }
  // the felt sun, pinned up
  float da = th - uSunAt.x; da -= 6.2832 * floor(da / 6.2832 + 0.5);
  vec2 q = vec2(da * uRad, y - uSunAt.y) / K; float d = length(q), ang = atan(q.y, q.x);
  float ray = abs(fract(ang / 6.2832 * 14.0) - 0.5) * 2.0;             // 0 at a ray's axis
  float rayD = d - (17.5 + 10.5 * (1.0 - ray)) ;
  vec2 qs = q + vec2(-2.2, 2.6); float ds = length(qs);
  col *= 1.0 - 0.2 * (1.0 - smoothstep(13.0, 24.0, ds));
  vec3 rc = vec3(1.0, 0.70, 0.26) * (0.92 + 0.12 * f.g);
  col = mix(col, rc, (1.0 - smoothstep(-0.15, 0.15, rayD)) * step(16.0, d));
  vec3 sc = vec3(1.0, 0.85, 0.36) * (0.92 + 0.12 * f.g);
  sc = mix(sc, vec3(1.0, 0.97, 0.80), smoothstep(0.45, 0.2, abs(d - 12.6)) * step(0.45, fract(ang * 7.0)));   // running stitch
  col = mix(col, sc, 1.0 - smoothstep(14.85, 15.15, d));
  float pin = length(q - vec2(0.0, 10.0));
  col = mix(col, mix(vec3(0.80, 0.16, 0.16), vec3(1.0, 0.75, 0.7), smoothstep(0.7, 0.0, length(q - vec2(-0.45, 10.5)))), 1.0 - smoothstep(1.25, 1.45, pin));
  col *= mix(0.78, 1.0, smoothstep(0.0, 9.0, y));                      // where the cloth meets the table
  o = vec4(col, coc(vDist));
}
`;

// the camera: depth of field from the blur amount stored in alpha, edge softness, vignette, grain
export const POST_FS = `${HEAD}
uniform sampler2D uScene; uniform vec2 uPx; uniform vec3 uLens;   // max blur (px), edge softness (px), grain seed
in vec2 vUV; out vec4 o;
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec4 c = texture(uScene, vUV);
  vec2 d = vUV - 0.5; float rr = dot(d, d);
  float r = c.a * uLens.x + smoothstep(0.10, 0.5, rr) * uLens.y;
  vec3 col = c.rgb;
  if (r > 0.5) {
    float lod = clamp(log2(r) - 0.3, 0.0, 6.0); vec2 s = uPx * r * 0.75;
    vec3 b = textureLod(uScene, vUV, lod).rgb * 0.2
      + textureLod(uScene, vUV + vec2(0.92, 0.38) * s, lod).rgb * 0.2 + textureLod(uScene, vUV + vec2(-0.38, 0.92) * s, lod).rgb * 0.2
      + textureLod(uScene, vUV + vec2(-0.92, -0.38) * s, lod).rgb * 0.2 + textureLod(uScene, vUV + vec2(0.38, -0.92) * s, lod).rgb * 0.2;
    col = mix(col, b, smoothstep(0.5, 1.4, r));
  }
  col *= vec3(1.035, 1.0, 0.95);                                        // a warm lamp
  col = col * (1.0 + 0.10 * (1.0 - col)) * 1.0;                         // gentle lift
  col *= mix(1.0, 0.70, smoothstep(0.16, 0.62, rr));                    // vignette
  col += (h(gl_FragCoord.xy + uLens.z) - 0.5) * 0.022;                  // grain, re-seeded on twos
  o = vec4(col, 1.0);
}
`;
