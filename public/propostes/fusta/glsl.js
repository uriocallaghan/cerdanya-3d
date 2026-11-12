// GLSL sources for «Joguines de fusta». One wood material, shared by the board and the toys.

export const COMMON = /* glsl */ `
precision highp float;
precision highp sampler2DShadow;
precision highp sampler3D;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uSkyCol;
uniform vec3 uBounceCol;
uniform vec3 uCamPos;
uniform mat4 uShadowMat;
uniform sampler2DShadow uShadow;
uniform float uShadowTexel;

uniform highp sampler3D uNoise; // tileable smooth value noise, period 16
float vnoise(vec3 p){ return texture(uNoise, p * 0.0625).r; }
float fbm(vec3 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a * vnoise(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }

// Solid wood. q is in "log space": the tree axis runs along +x, rings are around it.
// Returns albedo; tone = 0 earlywood .. 1 latewood (used to let grain print through paint).
vec3 wood(vec3 q, vec3 nLog, float seed, out float tone){
  vec3 qq = q + vec3(seed * 13.7, seed * 3.1, seed * 5.3);
  float warp = fbm(qq * vec3(0.18, 0.9, 0.9)) - 0.5;
  float wob = vnoise(qq * vec3(0.05, 0.35, 0.35));
  float r = length(qq.yz + vec2(6.0 + 3.0 * seed, 2.0)) + warp * 1.6 + wob * 0.8;
  float ring = r * 1.0;
  float fw = fwidth(ring);
  float f = fract(ring);
  // latewood: a darker, denser band at the end of each year
  float late = smoothstep(0.58, 0.86, f) * (1.0 - smoothstep(0.93, 1.0, f));
  late = mix(late, 0.24, smoothstep(0.25, 0.7, fw));
  // pores and rays: fine streaks along the grain, flecks across it
  float pores = vnoise(qq * vec3(0.7, 9.0, 9.0) + 3.0) * 0.5 + vnoise(qq * vec3(1.3, 19.0, 19.0)) * 0.5;
  float rays = smoothstep(0.78, 0.95, vnoise(vec3(qq.x * 9.0, atan(qq.z + 2.0, qq.y + 6.0 + 3.0 * seed) * 60.0, r * 0.6)));
  float detailFade = 1.0 - smoothstep(0.3, 1.2, fw * 20.0);
  float figure = fbm(qq * vec3(0.06, 0.25, 0.25));
  vec3 early = vec3(0.925, 0.80, 0.615);
  vec3 lateC = vec3(0.77, 0.575, 0.37);
  vec3 c = mix(early, lateC, late * 0.85);
  c *= 0.93 + 0.14 * figure;
  c *= 1.0 - detailFade * (0.07 * smoothstep(0.5, 0.8, pores) * (0.4 + late));
  c = mix(c, c * vec3(1.06, 1.03, 0.98), rays * detailFade * 0.6);
  // end grain (cut across the log) drinks more finish and looks darker, with crisper rings
  float endg = abs(nLog.x);
  c *= 1.0 - 0.17 * endg;
  c = mix(c, c * vec3(0.93, 0.88, 0.82), endg * late * 0.6);
  tone = late;
  return c;
}

// Water-based paint: thin, translucent, the grain prints through.
vec3 stain(vec3 woodC, float tone, vec3 paint, float amount){
  float lw = dot(woodC, vec3(0.3, 0.55, 0.15)) / 0.77;
  vec3 thin = paint * mix(1.0, lw, 0.9) * mix(vec3(1.0), woodC / vec3(0.88, 0.74, 0.55), 0.2) * 1.05;
  return mix(woodC, thin, amount);
}

float shadowAt(vec3 wp, vec3 n){
  vec4 sc = uShadowMat * vec4(wp + n * 0.012, 1.0);
  vec3 p = sc.xyz / sc.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return 1.0;
  float s = 0.0;
  float k = uShadowTexel * 1.6;
  s += texture(uShadow, vec3(p.xy + vec2(-0.94, -0.40) * k, p.z - 0.0012));
  s += texture(uShadow, vec3(p.xy + vec2( 0.95,  0.30) * k, p.z - 0.0012));
  s += texture(uShadow, vec3(p.xy + vec2(-0.09, -0.93) * k, p.z - 0.0012));
  s += texture(uShadow, vec3(p.xy + vec2( 0.34,  0.94) * k, p.z - 0.0012));
  s += texture(uShadow, vec3(p.xy + vec2(-0.82,  0.55) * k, p.z - 0.0012));
  s += texture(uShadow, vec3(p.xy + vec2( 0.80, -0.58) * k, p.z - 0.0012));
  s += texture(uShadow, vec3(p.xy, p.z - 0.0012)) * 2.0;
  return s / 8.0;
}

// Soft daylight with a waxed finish: wrapped diffuse, sky/bounce ambient, a broad satin highlight.
vec3 light(vec3 alb, vec3 n, vec3 wp, float rough, float waxy, float sh, float ao){
  vec3 V = normalize(uCamPos - wp);
  vec3 L = uSunDir;
  float ndl = dot(n, L);
  float diff = clamp((ndl + 0.25) / 1.25, 0.0, 1.0);
  vec3 amb = mix(uBounceCol, uSkyCol, n.y * 0.5 + 0.5);
  vec3 H = normalize(L + V);
  float nh = max(dot(n, H), 0.0);
  float a2 = rough * rough * rough * rough;
  float d = nh * nh * (a2 - 1.0) + 1.0;
  float D = a2 / (3.14159 * d * d);
  float F = 0.04 + 0.96 * pow(1.0 - max(dot(H, V), 0.0), 5.0);
  float spec = D * F * max(ndl, 0.0) * waxy;
  float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0) * 0.06 * waxy;
  vec3 col = alb * (uSunCol * diff * sh + amb * ao);
  col += uSunCol * spec * sh * 0.5 + amb * rim * ao;
  return col;
}
`;

// ------------------------------------------------------------------ board (stacked jigsawed layers)
export const BOARD_VS = /* glsl */ `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNor;
layout(location=2) in vec2 aAttr; // layer, paint
uniform mat4 uViewProj;
out vec3 vPos; out vec3 vNor; out vec2 vAttr;
void main(){ vPos = aPos; vNor = aNor; vAttr = aAttr; gl_Position = uViewProj * vec4(aPos, 1.0); }
`;

export const BOARD_FS = /* glsl */ `#version 300 es
${COMMON}
in vec3 vPos; in vec3 vNor; in vec2 vAttr;
uniform sampler2D uCover;    // R forest, G rock, B water
uniform vec4 uMap;           // x0, z0, 1/width, 1/depth (world → uv)
uniform float uThick;
uniform sampler2D uAo;       // R: occlusion on slab tops, G: on the mat
uniform float uFocus;
uniform float uDofK;
out vec4 outCol;

vec3 hx(float r, float g, float b){ return vec3(r, g, b) / 255.0; }
vec3 layerPaint(float L, float h){
  // sunny greens low → deeper greens → alpine yellow-green → grey-lilac → whitewashed tops
  vec3 c = hx(196.0, 222.0, 104.0);
  c = mix(c, hx(184.0, 218.0, 98.0), step(0.5, L));
  c = mix(c, hx(162.0, 210.0, 92.0), step(1.5, L));
  c = mix(c, hx(136.0, 198.0, 88.0), step(2.5, L));
  c = mix(c, hx(110.0, 184.0, 86.0), step(3.5, L));
  c = mix(c, hx(92.0, 170.0, 88.0), step(4.5, L));
  c = mix(c, hx(98.0, 166.0, 92.0), step(5.5, L));
  c = mix(c, hx(134.0, 182.0, 96.0), step(6.5, L));
  c = mix(c, hx(166.0, 190.0, 112.0), step(7.5, L));
  c = mix(c, hx(184.0, 182.0, 160.0), step(8.5, L));
  c = mix(c, hx(196.0, 188.0, 214.0), step(9.5, L));
  c = mix(c, hx(232.0, 228.0, 240.0), step(10.5, L));
  c = mix(c, hx(252.0, 251.0, 248.0), step(11.5, L));
  return c;
}

void main(){
  vec3 n = normalize(vNor);
  float L = floor(vAttr.x + 0.5);
  float paintA = vAttr.y;
  vec2 uv = vec2((vPos.x - uMap.x) * uMap.z, (vPos.z - uMap.y) * uMap.w);
  // each layer is a different plank: rotate its log axis
  float ang = L * 2.39996 + 0.7;
  mat2 R = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
  vec2 xz = R * vPos.xz;
  float sd = fract(L * 0.618 + 0.13);
  vec3 q = vec3(xz.x * 2.2, vPos.y * 30.0 + sd * 40.0, xz.y * 9.0);
  vec2 nr = R * n.xz;
  vec3 nLog = normalize(vec3(nr.x, n.y, nr.y));
  float tone;
  vec3 wc = wood(q, nLog, sd, tone);
  wc *= 0.97 + 0.06 * sd;

  vec4 cov = texture(uCover, uv);
  vec3 paint = layerPaint(L, 0.0);
  // forest patches: a second, deeper green brushed over the layer colour
  float bn = fbm(vec3(vPos.xz * 7.0, 3.0));
  float forest = smoothstep(0.22, 0.42, cov.r + (bn - 0.5) * 0.3) * (1.0 - step(8.5, L));
  paint = mix(paint, mix(vec3(0.16, 0.44, 0.31), vec3(0.19, 0.42, 0.34), smoothstep(0.0, 7.0, L)), forest * 0.8);
  float rock = smoothstep(0.3, 0.55, cov.g + (bn - 0.5) * 0.3) * step(7.5, L) * (1.0 - step(10.5, L));
  paint = mix(paint, vec3(0.74, 0.71, 0.80), rock * 0.6);
  // brush strokes: thickness varies along the stroke
  float stroke = vnoise(vec3(vPos.x * 3.0 + vPos.z * 9.0, vPos.z * 3.0 - vPos.x * 9.0, L)) ;
  float amount = 0.86 + 0.12 * stroke;
  // ragged hand-painted edge on the sanded bevel
  float edgeN = vnoise(vPos * 90.0) * 0.6 + vnoise(vPos * 23.0) * 0.4;
  float pm = clamp((paintA - 0.55 + (edgeN - 0.5) * 0.55) * 9.0 + 0.5, 0.0, 1.0);
  vec3 alb = stain(wc, tone, paint, amount * pm);
  // the Segre and the lakes: an inlaid strip of blue-stained wood, its own grain running along it
  float water = cov.b;
  if (water > 0.3 && paintA > 0.98) {
    float t2;
    vec3 q2 = vec3(vPos.z * 2.0 + vPos.x * 1.2, vPos.y * 9.0 + 77.0, vPos.x * 10.0 - vPos.z * 4.0);
    vec3 w2 = wood(q2, vec3(0.0, 1.0, 0.0), 0.71, t2);
    vec3 blue = stain(w2, t2, vec3(0.32, 0.6, 0.88), 0.82);
    float inside = smoothstep(0.42, 0.5, water);
    float seam = smoothstep(0.30, 0.40, water) * (1.0 - smoothstep(0.42, 0.52, water));
    alb = mix(alb, blue, inside);
    alb *= 1.0 - seam * 0.35;
  }
  // contact occlusion at the foot of higher layers
  float ao;
  if (n.y > 0.9) ao = texture(uAo, uv).r;
  else {
    // walls: darker towards the foot of the step
    float base = (vPos.y - (L) * uThick) / uThick;
    ao = 0.72 + 0.28 * smoothstep(0.0, 0.9, base);
  }
  float sh = shadowAt(vPos, n);
  float waxy = mix(0.55, 0.85, pm);
  vec3 col = light(alb, n, vPos, mix(0.62, 0.5, pm), waxy, sh, ao);
  float d = length(uCamPos - vPos);
  outCol = vec4(col, clamp(0.5 + uDofK * (1.0 - uFocus / d), 0.0, 1.0));
}
`;

// ------------------------------------------------------------------ toys (instanced)
export const TOY_VS = /* glsl */ `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNor;
layout(location=2) in vec4 aCol;
layout(location=3) in vec4 iPos;  // xyz, rotY
layout(location=4) in vec4 iPar;  // scale, hop, seed, tilt
layout(location=5) in vec3 aGrain; // optional grain coordinates (the track runs its grain along its length)
uniform mat4 uViewProj;
uniform float uUseGrain;
out vec3 vPos; out vec3 vNor; out vec4 vCol; out vec3 vLocal; out float vSeed;
void main(){
  float c = cos(iPos.w), s = sin(iPos.w);
  vec3 p = aPos;
  // hop: a little squash & stretch around the base
  float hop = iPar.y;
  float st = 1.0 + clamp(hop * 2.5, -0.12, 0.10);
  p.y *= st; p.xz *= 1.0 / sqrt(st);
  float tl = iPar.w;
  vec3 pr = vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
  pr.xy = vec2(pr.x + pr.y * tl, pr.y);
  vec3 nr = vec3(c * aNor.x + s * aNor.z, aNor.y, -s * aNor.x + c * aNor.z);
  vPos = iPos.xyz + pr * iPar.x + vec3(0.0, max(hop, 0.0), 0.0);
  vNor = nr;
  vCol = aCol;
  vLocal = uUseGrain > 0.5 ? aGrain : aPos;
  vSeed = iPar.z;
  gl_Position = uViewProj * vec4(vPos, 1.0);
}
`;

export const TOY_FS = /* glsl */ `#version 300 es
${COMMON}
in vec3 vPos; in vec3 vNor; in vec4 vCol; in vec3 vLocal; in float vSeed;
uniform float uFocus;
uniform float uDofK;
uniform float uGrain;
out vec4 outCol;
void main(){
  vec3 n = normalize(vNor);
  // toys are turned from a plank whose axis is vertical (grain runs up the toy)
  vec3 q = vec3(vLocal.y, vLocal.x, vLocal.z) * uGrain;
  float tone;
  vec3 wc = wood(q, vec3(0.0, 1.0, 0.0) * 0.0 + vec3(abs(n.y), 0.0, 0.0), fract(vSeed * 7.13), tone);
  float edgeN = vnoise(vLocal * 38.0 + vSeed * 9.0) * 0.6 + vnoise(vLocal * 11.0) * 0.4;
  float pm = clamp((min(vCol.a, 1.0) - 0.5 + (edgeN - 0.5) * 0.45) * 10.0 + 0.5, 0.0, 1.0);
  pm *= step(0.001, vCol.a);
  float stroke = vnoise(vec3(vLocal.x * 4.0, vLocal.y * 22.0, vLocal.z * 4.0 + vSeed));
  // toy paint is a little more generous than the board stain, but the grain still prints through
  vec3 paintC = vCol.rgb;
  if (vCol.a > 1.5) { // cow spots
    float sp = vnoise(vLocal * vec3(5.0, 6.0, 5.0) + vSeed * 17.0);
    paintC = mix(vec3(0.97, 0.95, 0.9), vec3(0.24, 0.2, 0.19), smoothstep(0.58, 0.62, sp));
    if (vCol.r < 0.9) paintC = mix(vec3(0.97, 0.94, 0.88), vec3(0.62, 0.38, 0.22), smoothstep(0.55, 0.6, sp));
  }
  float lw = dot(wc, vec3(0.3, 0.55, 0.15)) / 0.77;
  vec3 thin = paintC * mix(1.0, lw, 0.6) * mix(vec3(1.0), wc / vec3(0.88, 0.74, 0.55), 0.12) * 1.04;
  vec3 alb = mix(wc, thin, pm * (0.9 + 0.08 * stroke));
  // tiny hue jitter from hand mixing
  alb *= 0.96 + 0.08 * fract(vSeed * 3.71);
  float sh = shadowAt(vPos, n);
  float ao = 0.78 + 0.22 * smoothstep(0.0, 0.35, vLocal.y);
  vec3 col = light(alb, n, vPos, mix(0.55, 0.42, pm), mix(0.6, 1.0, pm), sh, ao);
  float d = length(uCamPos - vPos);
  outCol = vec4(col, clamp(0.5 + uDofK * (1.0 - uFocus / d), 0.0, 1.0));
}
`;

// ------------------------------------------------------------------ floor: a cotton play mat on a pale floor
export const FLOOR_VS = /* glsl */ `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uViewProj;
out vec3 vPos;
void main(){ vPos = aPos; gl_Position = uViewProj * vec4(aPos, 1.0); }
`;
export const FLOOR_FS = /* glsl */ `#version 300 es
${COMMON}
in vec3 vPos;
uniform sampler2D uAo;
uniform vec4 uMap;
uniform float uFocus;
uniform float uDofK;
out vec4 outCol;
void main(){
  vec2 p = vPos.xz;
  // a soft gingham cotton cloth: sky-blue and cream, woven tooth
  float bw = 0.9;
  float sx = step(0.5, fract(p.x / bw)), sz = step(0.5, fract(p.y / bw));
  float aa = clamp(fwidth(p.x / bw) * 2.0, 0.0, 1.0);
  sx = mix(sx, 0.5, aa); sz = mix(sz, 0.5, aa);
  float weave = 0.5 + 0.5 * sin(p.x * 300.0) * sin(p.y * 300.0);
  float fib = vnoise(vec3(p * 30.0, 1.0));
  vec3 cream = vec3(0.98, 0.95, 0.88), blue = vec3(0.62, 0.78, 0.92);
  vec3 mat = mix(cream, blue, (sx + sz) * 0.3);
  mat = mix(mat, mat * vec3(0.9, 0.95, 1.0), sx * sz * 0.6);
  mat *= (0.975 + 0.025 * weave * (1.0 - aa)) * (0.97 + 0.05 * fib);
  float r = length(p * vec2(1.0, 1.12));
  // beyond the mat: pale waxed floorboards
  float plank = floor(p.x / 1.1);
  float tone;
  vec3 fw = wood(vec3(p.y * 0.6 + plank * 13.0, plank * 3.7, p.x * 2.4), vec3(0.0), fract(plank * 0.37), tone);
  fw = mix(fw, vec3(0.93, 0.87, 0.78), 0.45);
  fw *= 1.0 - 0.25 * smoothstep(0.47, 0.5, abs(fract(p.x / 1.1) - 0.5));
  float edge = smoothstep(9.6, 9.75, r);
  vec3 alb = mix(mat, fw, edge);
  alb = mix(alb, vec3(0.82, 0.72, 0.64), (smoothstep(9.45, 9.5, r) - smoothstep(9.55, 9.6, r)) * 0.6);
  // contact shadow from the board standing on the mat
  vec2 uv = vec2((vPos.x - uMap.x) * uMap.z, (vPos.z - uMap.y) * uMap.w);
  float ao = texture(uAo, uv).g;
  vec3 n = vec3(0.0, 1.0, 0.0);
  float sh = shadowAt(vPos, n);
  vec3 col = light(alb, n, vPos, 0.85, 0.15, sh, ao);
  float d = length(uCamPos - vPos);
  outCol = vec4(col, clamp(0.5 + uDofK * (1.0 - uFocus / d), 0.0, 1.0));
}
`;

// ------------------------------------------------------------------ shadow depth (board, floor-less)
export const DEPTH_VS = /* glsl */ `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uViewProj;
void main(){ gl_Position = uViewProj * vec4(aPos, 1.0); }
`;
export const DEPTH_TOY_VS = /* glsl */ `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=3) in vec4 iPos;
layout(location=4) in vec4 iPar;
uniform mat4 uViewProj;
void main(){
  float c = cos(iPos.w), s = sin(iPos.w);
  vec3 p = aPos;
  float hop = iPar.y;
  float st = 1.0 + clamp(hop * 2.5, -0.12, 0.10);
  p.y *= st; p.xz *= 1.0 / sqrt(st);
  vec3 pr = vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
  pr.xy = vec2(pr.x + pr.y * iPar.w, pr.y);
  gl_Position = uViewProj * vec4(iPos.xyz + pr * iPar.x + vec3(0.0, max(hop, 0.0), 0.0), 1.0);
}
`;
export const DEPTH_FS = /* glsl */ `#version 300 es
precision mediump float;
out vec4 o;
void main(){ o = vec4(1.0); }
`;

// ------------------------------------------------------------------ post: depth of field + grade
export const POST_VS = /* glsl */ `#version 300 es
out vec2 vUv;
void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); vUv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }
`;
export const POST_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform vec2 uScale;   // part of the target actually drawn
uniform float uMaxR;   // px
uniform int uTaps;
out vec4 o;
float coc(vec4 s){ return (s.a - 0.5) * 2.0; }
void main(){
  vec2 uv0 = vUv * uScale, lim = uScale - uTexel;
  vec4 c0 = texture(uTex, uv0);
  float r0 = abs(coc(c0)) * uMaxR;
  vec3 acc = c0.rgb; float wsum = 1.0;
  float ga = 2.39996;
  for (int i = 1; i < 40; i++) {
    if (i >= uTaps) break;
    float fi = float(i);
    float rr = sqrt(fi / float(uTaps)) * uMaxR;
    vec2 off = vec2(cos(fi * ga), sin(fi * ga)) * rr;
    vec4 s = texture(uTex, clamp(uv0 + off * uTexel, vec2(0.0), lim));
    float rs = abs(coc(s)) * uMaxR;
    // a sample spreads onto us if its own blur disc reaches; background never bleeds over sharp foreground
    float w = smoothstep(rr - 1.5, rr + 0.5, min(rs, max(r0, rs * step(coc(s), coc(c0) + 0.05))));
    acc += s.rgb * w; wsum += w;
  }
  vec3 col = acc / wsum;
  // gentle filmic curve + warm grade + vignette
  col = col / (1.0 + col * 0.18) * 1.12;
  col = pow(col, vec3(0.96, 0.98, 1.02));
  vec2 v = vUv - 0.5;
  col *= 1.0 - dot(v, v) * 0.45;
  col = mix(col, col * vec3(1.03, 1.0, 0.95), 0.5);
  float lum = dot(col, vec3(0.3, 0.55, 0.15));
  col = mix(vec3(lum), col, 1.12);
  o = vec4(col, 1.0);
}
`;
