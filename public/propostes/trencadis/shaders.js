// Trencadís — GLSL ES 3.0 shaders.

const COMMON = /* glsl */ `
precision highp float;
precision highp int;
uniform vec3 uEye;
uniform vec3 uSun;      // direction towards the sun
uniform vec3 uSunCol;
uniform float uFogK;
uniform float uFogStart;
uint hashu(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float h21(vec2 p) { ivec2 i = ivec2(floor(p)); uint h = hashu(uint(i.x + 40000) * 1973u ^ hashu(uint(i.y + 40000))); return float(h) * (1.0 / 4294967295.0); }
vec2 h22(vec2 p) { ivec2 i = ivec2(floor(p)); uint h = hashu(uint(i.x + 40000) * 1973u ^ hashu(uint(i.y + 40000))); uint g = hashu(h); return vec2(float(h), float(g)) * (1.0 / 4294967295.0); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
vec3 toLin(vec3 c) { return c * c * (0.3 + 0.7 * c); }
vec3 skyEnv(vec3 d) {
  float e = d.z;
  vec3 zen = vec3(0.07, 0.24, 0.72), mid = vec3(0.22, 0.5, 0.92), hor = vec3(0.72, 0.84, 0.96);
  vec3 c = mix(hor, mid, smoothstep(0.0, 0.25, e));
  c = mix(c, zen, smoothstep(0.25, 0.9, e));
  // towering clouds low on the horizon, seen in the glaze as bright soft bands
  float cl = smoothstep(0.02, 0.1, e) * (1.0 - smoothstep(0.2, 0.42, e));
  float az = atan(d.y, d.x);
  cl *= smoothstep(0.35, 0.75, vnoise(vec2(az * 2.6, 0.5)));
  c = mix(c, vec3(1.05, 1.03, 1.0), cl * 0.85);
  c = mix(c, vec3(0.62, 0.66, 0.58), smoothstep(0.0, -0.25, e)); // the valley floor seen in reflection
  float s = max(dot(d, uSun), 0.0);
  c += uSunCol * (pow(s, 900.0) * 10.0 + pow(s, 60.0) * 0.6 + pow(s, 6.0) * 0.1);
  return c;
}
vec3 fogMix(vec3 c, vec3 p) {
  float d = length(p - uEye);
  float f = 1.0 - exp(-max(d - uFogStart, 0.0) * uFogK);
  vec3 v = normalize(p - uEye);
  vec3 haze = mix(vec3(0.95, 1.3, 2.1), vec3(1.9, 1.85, 1.75), pow(max(dot(v, uSun), 0.0), 4.0) * 0.5);
  return mix(c, haze, f * 0.8);
}
vec3 tonemap(vec3 x) {
  x *= 0.72;
  vec3 y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  return pow(clamp(y, 0.0, 1.0), vec3(1.0 / 2.2));
}
`;

export const SHARD_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aNrm;
layout(location = 2) in vec4 aOut;
layout(location = 3) in vec4 aUv;
layout(location = 4) in vec4 aCol;
uniform mat4 uVP;
out vec3 vPos;
out vec3 vOut;
out float vEdge;
out vec2 vUv;
flat out vec3 vN;
flat out vec4 vCol;
flat out vec3 vMeta; // seed, size(px), class
void main() {
  vPos = aPos;
  vN = aNrm.xyz;
  vOut = aOut.xyz;
  vEdge = aOut.w;
  vUv = aUv.xy * (127.0 / 50.0);
  vCol = aCol;
  vMeta = vec3(aUv.z * 0.5 + 0.5, aUv.w * 127.0 / 4.0, aNrm.w * 127.0);
  gl_Position = uVP * vec4(aPos, 1.0);
}`;

export const SHARD_FS = /* glsl */ `#version 300 es
${COMMON}
in vec3 vPos;
in vec3 vOut;
in float vEdge;
in vec2 vUv;
flat in vec3 vN;
flat in vec4 vCol;
flat in vec3 vMeta;
out vec4 o;

// painted motifs on "found" broken plates. returns ink colour (rgb, linear) and coverage (a)
vec4 motif(int id, vec2 uv, float seed) {
  vec4 r = vec4(0.0);
  float aa = max(fwidth(uv.x), fwidth(uv.y)) * 1.2 + 1e-4;
  if (id == 1 || id == 8) { // flowers (cobalt / lilac) on a grid
    vec2 g = uv * 3.2 + seed * 7.0; vec2 c = floor(g) + 0.5; vec2 q = g - c;
    float a = atan(q.y, q.x), d = length(q);
    float petal = 0.27 * (0.62 + 0.38 * cos(5.0 * a + seed * 6.0));
    float m = 1.0 - smoothstep(petal - aa * 3.2, petal + aa * 3.2, d);
    float leaf = 1.0 - smoothstep(0.03 - aa * 3.0, 0.03 + aa * 3.0, abs(q.y + q.x * 0.9 - 0.0) ) ;
    leaf *= step(0.3, d) * step(d, 0.48);
    vec3 ink = id == 1 ? vec3(0.03, 0.09, 0.42) : vec3(0.32, 0.2, 0.55);
    float centre = 1.0 - smoothstep(0.07 - aa * 3.0, 0.07 + aa * 3.0, d);
    r = vec4(ink, max(m, leaf * 0.8));
    if (centre > 0.0) r = vec4(mix(r.rgb, vec3(0.95, 0.68, 0.1), centre), max(r.a, centre));
  } else if (id == 2 || id == 3 || id == 7) { // stripes
    float s = fract(uv.x * 2.4 + seed);
    float w = 0.28 + 0.12 * step(0.5, fract(seed * 13.0));
    float m = smoothstep(0.0, aa * 2.4, s) * (1.0 - smoothstep(w, w + aa * 2.4, s));
    float thin = 1.0 - smoothstep(0.03, 0.03 + aa * 2.4, abs(s - w - 0.16));
    vec3 ink = id == 2 ? vec3(0.03, 0.1, 0.45) : id == 3 ? vec3(0.06, 0.32, 0.12) : vec3(0.85, 0.5, 0.05);
    r = vec4(ink, max(m, thin));
  } else if (id == 4) { // gold rim + cobalt filet of a plate
    float d = length(uv - vec2(1.2, 0.4) * (seed - 0.5) * 2.0);
    float R = 0.9 + seed * 0.5;
    float gold = smoothstep(R - aa * 2.0, R, d) * (1.0 - smoothstep(R + 0.09, R + 0.09 + aa * 2.0, d));
    float filet = 1.0 - smoothstep(0.018, 0.018 + aa * 2.0, abs(d - R + 0.14));
    r = gold > 0.01 ? vec4(vec3(0.75, 0.5, 0.12), gold) : vec4(vec3(0.03, 0.1, 0.45), filet);
    r.a = max(gold, filet);
    if (gold > 0.5) r.rgb = vec3(0.75, 0.5, 0.12);
  } else if (id == 5) { // leaf sprigs
    vec2 g = uv * 2.6 + seed * 3.0; vec2 c = floor(g) + 0.5; vec2 q = g - c;
    float an = h21(c) * 6.283; mat2 m2 = mat2(cos(an), -sin(an), sin(an), cos(an)); q = m2 * q;
    float l = length(vec2(q.x * 2.4, q.y)) ;
    float m = 1.0 - smoothstep(0.32 - aa * 4.0, 0.32 + aa * 4.0, l + abs(q.x) * 0.0);
    float vein = 1.0 - smoothstep(0.012, 0.012 + aa * 2.0, abs(q.x));
    r = vec4(mix(vec3(0.05, 0.3, 0.1), vec3(0.6, 0.8, 0.4), vein * m), m);
  } else if (id == 6) { // dots
    vec2 g = uv * 4.5 + seed * 5.0; vec2 q = fract(g) - 0.5;
    float m = 1.0 - smoothstep(0.17 - aa * 4.5, 0.17 + aa * 4.5, length(q));
    r = vec4(vec3(0.62, 0.08, 0.04), m);
  } else if (id == 9) { // tiny checks
    vec2 g = floor(uv * 6.0 + seed * 4.0);
    float m = mod(g.x + g.y, 2.0);
    r = vec4(vec3(0.08, 0.38, 0.2), m * 0.9);
  }
  return r;
}

// crazing: a fine net of cracks in the glaze
float craze(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float d1 = 9.0, d2 = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y); vec2 o = h22(i + g) * 0.8 + 0.1; vec2 r = g + o - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return sqrt(d2) - sqrt(d1);
}

void main() {
  float seed = vMeta.x;
  int klass = int(vMeta.z + 0.5);
  vec3 V = normalize(uEye - vPos);
  vec3 N0 = normalize(vN);
  vec3 od = vOut; float ol = length(od); od = ol > 1e-4 ? od / ol : vec3(0.0);
  float e = vEdge;
  // edges roll over a little (rounded, glaze pooled), the top is flat with a slight wave
  float efw = fwidth(e);
  float near = smoothstep(0.09, 0.02, efw);
  float bev = (1.0 - smoothstep(0.0, 0.2, e)) * near;
  vec3 N = normalize(N0 + od * bev * bev * 1.6);
  vec2 wq = vUv * 9.0 + seed * 31.0;
  float w1 = vnoise(wq), w2 = vnoise(wq + vec2(5.2, 1.3));
  N = normalize(N + (vec3(w1, w2, 0.0) - 0.5) * 0.06);

  vec3 base = toLin(vCol.rgb);
  int pat = int(vCol.a * 255.0 + 0.5);
  float metal = 0.0;
  if (pat > 0) {
    vec4 m = motif(pat, vUv, seed);
    base = mix(base, m.rgb, m.a);
    if (pat == 4 && m.a > 0.5 && m.r > 0.5) metal = m.a;
  }
  // glaze: colour varies, pools and deepens at the edges, the fired body shows at chipped rims
  float tone = vnoise(vUv * 2.2 + seed * 11.0);
  base *= 0.9 + 0.2 * tone;
  float pool = 1.0 - smoothstep(0.0, 0.16, e);
  base = mix(base, base * base * 1.6 + base * 0.15, pool * (0.25 + 0.3 * near));
  float chip = 1.0 - smoothstep(0.0, 0.035, e);
  chip *= smoothstep(0.06, 0.012, efw); // only when it is big enough to be seen
  base = mix(base, vec3(0.82, 0.78, 0.7), chip * 0.6);

  // crazing, visible only close up
  float cz = 0.0;
  vec2 cp = vUv * 22.0 + seed * 17.0;
  float cfw = fwidth(cp.x) + fwidth(cp.y);
  if (cfw < 0.6) {
    float c = craze(cp);
    cz = (1.0 - smoothstep(0.0, 0.03 + cfw * 0.6, c)) * (1.0 - smoothstep(0.2, 0.6, cfw)) * 0.5;
  }

  vec3 L = uSun;
  float ndl = dot(N, L);
  float diff = max(ndl, 0.0);
  float wrap = max(ndl * 0.5 + 0.5, 0.0);
  vec3 amb = mix(vec3(0.33, 0.37, 0.48), vec3(0.5, 0.62, 0.86), N.z * 0.5 + 0.5);
  vec3 col = base * (uSunCol * (diff * 0.82 + wrap * 0.12) + amb * 0.62);
  col *= 1.0 - cz * 0.35;
  col *= 1.0 - metal * 0.6;

  // glossy glaze: sky reflection + sharp sun glint + broad sheen
  vec3 H = normalize(L + V);
  float ndh = max(dot(N, H), 0.0);
  float ndv = max(dot(N, V), 0.0);
  float F = min(0.45, 0.045 + 0.955 * pow(1.0 - ndv, 5.0));
  vec3 R = reflect(-V, N);
  vec3 env = skyEnv(R);
  float gl = 1.0 - cz * 0.6;
  vec3 specCol = mix(vec3(1.0), base * 2.2 + 0.2, metal);
  col += env * F * 0.6 * gl * mix(1.0, 2.5, metal);
  col += uSunCol * specCol * (pow(ndh, 1400.0) * 24.0 + pow(ndh, 300.0) * 1.6 + pow(ndh, 30.0) * 0.08) * gl * step(0.0, ndl);
  col = fogMix(col, vPos);
  o = vec4(tonemap(col), 1.0);
}`;

export const MORTAR_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aNrm;
uniform mat4 uVP;
out vec3 vPos;
out vec3 vN;
void main() { vPos = aPos; vN = aNrm.xyz; gl_Position = uVP * vec4(aPos, 1.0); }`;

export const MORTAR_FS = /* glsl */ `#version 300 es
${COMMON}
in vec3 vPos;
in vec3 vN;
out vec4 o;
void main() {
  vec3 N = normalize(vN);
  float g = vnoise(vPos.xy * 260.0) * 0.6 + vnoise(vPos.xy * 900.0) * 0.4;
  vec3 base = vec3(0.74, 0.72, 0.66) * (0.88 + 0.2 * g);
  float diff = max(dot(N, uSun), 0.0);
  vec3 amb = mix(vec3(0.33, 0.37, 0.48), vec3(0.5, 0.62, 0.86), N.z * 0.5 + 0.5);
  vec3 col = base * (uSunCol * diff * 0.62 + amb * 0.55);
  col = fogMix(col, vPos);
  o = vec4(tonemap(col), 1.0);
}`;

export const GROUND_VS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec2 aXY;
uniform mat4 uVP;
uniform float uZ;
uniform vec4 uBox;
out vec3 vPos;
uint hashu(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float h21(vec2 p) { ivec2 i = ivec2(floor(p)); uint h = hashu(uint(i.x + 40000) * 1973u ^ hashu(uint(i.y + 40000))); return float(h) * (1.0 / 4294967295.0); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float ridged(vec2 p) {
  float s = 0.0, a = 0.55, t = 0.0;
  for (int o = 0; o < 4; o++) {
    float an = 0.7 + float(o) * 1.3; mat2 m = mat2(cos(an), -sin(an), sin(an), cos(an));
    vec2 q = m * p;
    float g = 1.0 - abs(vnoise(q) * 2.0 - 1.0);
    s += a * g * g; t += a; a *= 0.5; p *= 2.05;
  }
  return s / t;
}
void main() {
  vec2 dq = max(vec2(uBox.x, uBox.y) - aXY, aXY - vec2(uBox.z, uBox.w));
  float dout = length(max(dq, 0.0));
  float rise = smoothstep(0.0, 12.0, dout);
  float n = ridged(aXY / 38.0 + 3.0);
  float big = vnoise(aXY / 70.0 + 7.0);
  float h = rise * (0.8 + 4.6 * n * n * (0.45 + 0.9 * big));
  vPos = vec3(aXY, uZ + h);
  gl_Position = uVP * vec4(vPos, 1.0);
}`;

// the far white ranges around the bench: big pale shards, procedural, fading into the haze
export const GROUND_FS = /* glsl */ `#version 300 es
${COMMON}
in vec3 vPos;
uniform vec4 uBox; // modelled area (km): draw only outside it
uniform float uZ;
out vec4 o;
void main() {
  if (vPos.x > uBox.x && vPos.x < uBox.z && vPos.y > uBox.y && vPos.y < uBox.w) discard;
  if (dot(vPos.xy, vPos.xy) > 62.0 * 62.0) discard;
  vec2 q = vPos.xy / 1.6;
  vec2 iq = floor(q), fq = fract(q);
  float d1 = 9.0; vec2 c1 = vec2(0.0), r1 = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y); vec2 off = h22(iq + g) * 0.8 + 0.1; vec2 r = g + off - fq; float dd = dot(r, r);
    if (dd < d1) { d1 = dd; c1 = iq + g; r1 = r; }
  }
  float bd = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y); if (iq + g == c1) continue;
    vec2 off = h22(iq + g) * 0.8 + 0.1; vec2 r = g + off - fq;
    bd = min(bd, dot(0.5 * (r1 + r), normalize(r - r1)));
  }
  float rnd = h21(c1 * 1.3 + 2.0), rnd2 = h21(c1 * 2.9 + 7.0);
  float hgt = vPos.z - uZ;
  vec2 dq = max(vec2(uBox.x, uBox.y) - vPos.xy, vPos.xy - vec2(uBox.z, uBox.w));
  float dout = length(max(dq, 0.0));
  // same glazes as the modelled surroundings (blue-lilac, a few whites)
  vec3 c = rnd < 0.2 ? vec3(0.62, 0.72, 0.88) : rnd < 0.4 ? vec3(0.72, 0.78, 0.92) : rnd < 0.55 ? vec3(0.56, 0.66, 0.85) : rnd < 0.7 ? vec3(0.7, 0.69, 0.88) : rnd < 0.85 ? vec3(0.64, 0.77, 0.81) : vec3(0.93, 0.94, 0.97);
  if (hgt > 2.6 + rnd * 0.7) c = vec3(0.97, 0.98, 1.0) * (0.96 + 0.04 * rnd2); // snowy tops
  if (rnd2 > 0.95) c = vec3(0.55, 0.72, 0.9);
  if (rnd2 < 0.03) c = vec3(0.95, 0.83, 0.5);
  c = toLin(c) * (0.92 + 0.12 * rnd2);
  vec3 Nf = normalize(cross(dFdx(vPos), dFdy(vPos)));
  if (Nf.z < 0.0) Nf = -Nf;
  vec2 tl = (h22(c1 + 5.0) - 0.5) * 0.25;
  vec3 N = normalize(Nf + vec3(tl, 0.0));
  float fw = fwidth(q.x) + fwidth(q.y);
  float m = 1.0 - smoothstep(0.035 - fw * 0.5, 0.035 + fw * 0.5, bd);
  m *= 1.0 - smoothstep(0.1, 0.4, fw);
  vec3 alb = mix(c, toLin(vec3(0.8, 0.78, 0.72)), m);
  vec3 V = normalize(uEye - vPos);
  vec3 amb = mix(vec3(0.33, 0.37, 0.48), vec3(0.5, 0.62, 0.86), N.z * 0.5 + 0.5);
  vec3 col = alb * (uSunCol * max(dot(N, uSun), 0.0) * 0.82 + amb * 0.62);
  vec3 H = normalize(uSun + V);
  col += uSunCol * pow(max(dot(N, H), 0.0), 300.0) * 3.0 * (1.0 - m);
  col = fogMix(col, vPos);
  o = vec4(tonemap(col), 1.0);
}`;

export const SKY_VS = /* glsl */ `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vNdc;
void main() { vNdc = P[gl_VertexID]; gl_Position = vec4(P[gl_VertexID], 1.0, 1.0); }`;

export const SKY_FS = /* glsl */ `#version 300 es
${COMMON}
in vec2 vNdc;
uniform mat4 uInvVP;
uniform float uPx; // radians per device pixel (for antialiasing)
out vec4 o;
const float NX = 300.0;
const float TAU = 6.2831853;

vec2 ring(float az, float k) { return vec2(cos(az), sin(az)) * k; } // periodic in azimuth
float ridgeAt(float az) {
  float n = vnoise(ring(az, 2.2) + 7.0) * 0.55 + vnoise(ring(az, 6.0) + 3.0) * 0.3 + vnoise(ring(az, 17.0)) * 0.15;
  return 0.012 + 0.085 * pow(n, 1.6);
}
// towering cumulus built from stacked round puffs; returns coverage (x) and height in the cloud (y)
vec2 cloudAt(float az, float el) {
  const float SEC = 0.62;
  float best = 0.0, hh = 0.0;
  float k0 = floor(az / SEC);
  for (int j = -1; j <= 1; j++) {
    float k = k0 + float(j);
    float kk = mod(k, floor(6.2831853 / SEC));
    vec2 hc = h22(vec2(kk, 3.0));
    if (hc.y < 0.35) continue;                 // a gap of blue sky
    float cx = (k + 0.2 + 0.6 * hc.x) * SEC;   // centre azimuth of this cloud
    float size = 0.6 + 0.7 * hc.y;
    float base = 0.045;
    for (int i = 0; i < 14; i++) {
      vec2 hp = h22(vec2(kk * 13.0 + float(i), 7.0));
      float t = float(i) / 13.0;            // 0 = bottom row of puffs, 1 = the crown
      float spread = 0.42 * size * (1.0 - 0.6 * t);
      float px = cx + (hp.x - 0.5) * spread;
      float py = base + 0.03 * size + t * 0.22 * size * (0.8 + 0.4 * hp.y);
      float r = (0.06 - 0.018 * t) * size * (0.8 + 0.45 * hp.y);
      vec2 d = vec2((az - px) * 0.9, el - py);
      if (length(d) < r && el > base) { best = 1.0; hh = max(hh, (el - base) / (0.25 * size)); }
    }
  }
  return vec2(best, hh);
}

uniform float uZBase;
const float RW = 62.0; // the mosaic wall (a cyclorama) that rings the bench
void main() {
  vec4 p = uInvVP * vec4(vNdc, 1.0, 1.0);
  vec3 d = normalize(p.xyz / p.w - uEye);
  float az = atan(d.y, d.x), el = asin(clamp(d.z, -1.0, 1.0));
  {
    float a = dot(d.xy, d.xy), b = 2.0 * dot(uEye.xy, d.xy), c = dot(uEye.xy, uEye.xy) - RW * RW;
    float disc = b * b - 4.0 * a * c;
    if (a > 1e-5 && disc > 0.0) {
      float t = (-b + sqrt(disc)) / (2.0 * a);
      vec3 P = uEye + d * t;
      az = atan(P.y, P.x);
      el = atan(P.z - uZBase, RW);
    }
  }
  // mosaic coordinates (wrap around in azimuth)
  vec2 q = vec2((az / TAU + 0.5) * NX, el * NX / TAU * 1.05);
  vec2 iq = floor(q), fq = fract(q);
  float d1 = 9.0, d2 = 9.0; vec2 c1 = vec2(0.0), r1 = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y); vec2 id = iq + g; id.x = mod(id.x, NX);
    vec2 off = h22(id) * 0.78 + 0.11;
    vec2 r = g + off - fq; float dd = dot(r, r);
    if (dd < d1) { d2 = d1; d1 = dd; c1 = id; r1 = r; } else if (dd < d2) d2 = dd;
  }
  // exact border distance
  float bd = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y); vec2 id = iq + g; id.x = mod(id.x, NX);
    if (id == c1) continue;
    vec2 off = h22(id) * 0.78 + 0.11;
    vec2 r = g + off - fq;
    bd = min(bd, dot(0.5 * (r1 + r), normalize(r - r1)));
  }
  // fracture cut through the cell
  vec2 hh = h22(c1 + 17.0);
  float ang = hh.x * 3.1416; vec2 nrm = vec2(cos(ang), sin(ang));
  float cutd = dot(-r1, nrm) - (hh.y - 0.5) * 0.4;
  bool hasCut = h21(c1 + 3.0) < 0.55;
  float side = hasCut && cutd > 0.0 ? 1.0 : 0.0;
  if (hasCut) bd = min(bd, abs(cutd));
  // site position in sky angles → colour
  vec2 site = (q - r1 * -1.0);
  site = q + r1; // centre of the cell in mosaic coords
  float saz = (site.x / NX - 0.5) * TAU, sel = site.y * TAU / NX / 1.05;
  float rnd = h21(c1 * 1.7 + side * 5.0);
  float rnd2 = h21(c1 * 2.3 + side * 9.0 + 1.0);
  vec3 zen = toLin(vec3(0.10, 0.27, 0.70)), mid = toLin(vec3(0.22, 0.52, 0.88)), hor = toLin(vec3(0.62, 0.8, 0.96));
  float t = clamp(sel / 0.5, 0.0, 1.0);
  vec3 c = mix(hor, mid, smoothstep(0.0, 0.3, t + (rnd - 0.5) * 0.2));
  c = mix(c, zen, smoothstep(0.3, 1.0, t + (rnd2 - 0.5) * 0.3));
  c *= 0.86 + 0.28 * rnd;
  if (rnd2 > 0.965) c = mix(c, toLin(vec3(0.28, 0.72, 0.82)), 0.7); // turquoise sparks
  vec2 clh = cloudAt(saz, sel);
  float cl = clh.x;
  if (cl > 0.5) {
    float b = clh.y * 0.25;
    float lit = 0.5 + 0.5 * dot(normalize(vec2(cos(saz), sin(saz))), normalize(uSun.xy + 1e-4));
    vec3 top = vec3(2.2, 2.18, 2.1), side_ = vec3(1.45, 1.5, 1.68), under = toLin(vec3(0.72, 0.74, 0.9)) * 1.1;
    vec3 cc = mix(under, side_, smoothstep(0.0, 0.07, b + (rnd - 0.5) * 0.04));
    cc = mix(cc, top, smoothstep(0.05, 0.2, b + (rnd2 - 0.5) * 0.06) * (0.55 + 0.45 * lit));
    if (rnd < 0.06) cc = vec3(2.0, 1.85, 1.5);
    c = cc * (0.95 + 0.08 * rnd2);
  }
  // distant mountains painted on the mural, below them the hazy far plain
  float rd = ridgeAt(saz);
  if (sel < rd) {
    vec3 m1 = toLin(vec3(0.66, 0.70, 0.86)), m2 = toLin(vec3(0.76, 0.78, 0.92)), m3 = toLin(vec3(0.58, 0.66, 0.82));
    c = rnd < 0.33 ? m1 : rnd < 0.66 ? m2 : m3;
    c *= 0.94 + 0.12 * rnd2;
    if (sel > rd - 0.008 - 0.006 * rnd && rd > 0.03) c = toLin(vec3(0.97, 0.97, 1.0)) * (0.95 + 0.05 * rnd2);
    c = mix(c, vec3(0.95, 1.3, 2.1) / 1.4, smoothstep(0.012, -0.006, sel) * 0.9);
  }
  // glaze: per-shard sheen towards the sun, slight gloss gradient across the shard
  float sh = pow(max(dot(d, uSun), 0.0), 3.0);
  c *= 1.0 + 0.12 * dot(r1, vec2(0.7, 0.7)) + sh * 0.25;
  vec3 col = c * 1.05;
  // mortar joints
  float w = 0.032 + 0.02 * h21(c1 + 9.0);
  float aa = uPx * NX / TAU * 1.2;
  float m = 1.0 - smoothstep(w - aa, w + aa, bd);
  vec3 mortar = toLin(vec3(0.86, 0.84, 0.79));
  col = mix(col, mortar, m);
  o = vec4(tonemap(col * 1.4), 1.0);
}`;
