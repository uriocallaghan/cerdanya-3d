// Herba al vent — GLSL (WebGL2). Everything is painted by these few programs.
// World: x east, z south, y up, metres. Heights are exaggerated by VE on screen.

export const makeCommon = ({ M, VE, HMIN, HRANGE, DW, DH }) => `
uniform sampler2D uHeight;   // R16F, (metres - HMIN) / HRANGE, linear
uniform sampler2D uNorm;     // rg: normal xz, b: inside the territory, a: lake
uniform sampler2D uCover;    // r: forest, g: tone (lush..gold), b: bare, a: village
uniform sampler2D uNoise;    // r,g: soft noise, b: brush dabs, a: grain
uniform vec4 uCoverRect;     // x0, y0, 1/w, 1/h in DEM px
uniform vec3 uCam;           // camera, world metres
uniform vec3 uSun;
uniform vec4 uWind;          // xy: direction, z: time, w: strength
uniform vec4 uFog;           // rgb: haze, a: density
const float M = ${M.toFixed(4)};
const vec2 DEM = vec2(${DW}.0, ${DH}.0);
const float VE = ${VE.toFixed(3)};
const float HMIN = ${HMIN.toFixed(1)};
const float HRANGE = ${HRANGE.toFixed(1)};
#ifdef VS
#define TX(s, uv) textureLod(s, uv, 0.0)
#else
#define TX(s, uv) texture(s, uv)
#endif

vec2 w2px(vec2 w) { return w / M + DEM * 0.5; }

// cubic B-spline through the DEM, four bilinear taps: the ground is smooth under the grass
float hgt(vec2 px) {
  vec2 c = px - 0.5;
  vec2 i = floor(c), f = c - i;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 p0 = (i + w1 / g0 - 0.5) / DEM;
  vec2 p1 = (i + w3 / g1 + 1.5) / DEM;
  float a = textureLod(uHeight, vec2(p0.x, p0.y), 0.0).r;
  float b = textureLod(uHeight, vec2(p1.x, p0.y), 0.0).r;
  float c2 = textureLod(uHeight, vec2(p0.x, p1.y), 0.0).r;
  float d = textureLod(uHeight, vec2(p1.x, p1.y), 0.0).r;
  return HMIN + HRANGE * (g0.y * (g0.x * a + g1.x * b) + g1.y * (g0.x * c2 + g1.x * d));
}
vec4 nrmAt(vec2 px) { return TX(uNorm, px / DEM); }
vec3 unpackN(vec4 t) { vec2 a = t.xy * 2.0 - 1.0; return vec3(a.x, sqrt(max(0.0, 1.0 - dot(a, a))), a.y); }
vec4 coverAt(vec2 px) { return TX(uCover, (px - uCoverRect.xy) * uCoverRect.zw); }

float cloudShade(vec2 w) {
  vec2 uv = w / 5600.0 - uWind.xy * uWind.z * 0.0032;
  float n = TX(uNoise, uv).r * 0.68 + TX(uNoise, uv * 2.9 + 0.31).g * 0.32;
  return smoothstep(0.6, 0.68, n);
}
const vec3 CLOUD_SHADE = vec3(0.64, 0.77, 0.92);
const float CLOUD_K = 0.7;
// travelling gusts: long fronts across the wind, smaller ripples riding on them
float gust(vec2 w) {
  float a = dot(w, uWind.xy), b = dot(w, vec2(-uWind.y, uWind.x));
  float t = uWind.z;
  float n = TX(uNoise, vec2(a / 230.0 - t * 0.052, b / 640.0)).g;
  float m = TX(uNoise, vec2(a / 61.0 - t * 0.13, b / 170.0) + 0.37).r;
  return smoothstep(0.3, 0.74, n * 0.62 + m * 0.38);
}

// The meadow as a painter mixes it: a few greens, gold stubble on the mown plain.
// 'len' is the blade length factor, 'mown' the mown-field amount.
vec3 meadow(vec2 w, float hm, vec4 cov, float dist, out float len, out float mown) {
  float n1 = TX(uNoise, w / 1700.0).g;
  float n2 = TX(uNoise, w / 190.0 + 0.5).r;
  float tone = cov.g + (n2 - 0.5) * 0.07 + (n1 - 0.5) * 0.06;
  vec3 c = mix(vec3(0.17, 0.47, 0.25), vec3(0.33, 0.66, 0.33), smoothstep(0.18, 0.23, tone));
  c = mix(c, vec3(0.52, 0.77, 0.34), smoothstep(0.31, 0.36, tone));
  c = mix(c, vec3(0.71, 0.84, 0.4), smoothstep(0.44, 0.49, tone));
  float plain = 1.0 - smoothstep(1260.0, 1480.0, hm);
  mown = smoothstep(0.555, 0.595, tone) * plain;
  float ang = floor(TX(uNoise, w / 2300.0 + 0.21).r * 7.0) * 0.9;
  float st = sin(dot(w, vec2(cos(ang), sin(ang))) * 0.7);
  float stripes = (1.0 - smoothstep(120.0, 420.0, dist)) * smoothstep(-0.2, 0.2, st);
  vec3 gold = mix(vec3(0.93, 0.82, 0.46), vec3(0.8, 0.84, 0.47), stripes * 0.75);
  c = mix(c, gold, mown);
  c *= 0.93 + 0.14 * n2;
  float alp = smoothstep(1750.0, 2250.0, hm);
  c = mix(c, vec3(0.68, 0.78, 0.43), alp * 0.75);
  len = mix(mix(0.72, 1.12, smoothstep(0.56, 0.2, tone)), 0.3 + 0.1 * stripes, mown) * mix(1.0, 0.45, alp);
  return c;
}

// cel light: a lit tone, a blue-violet shade, a cream highlight, and cloud shadows
vec3 lightIt(vec3 c, vec3 n, vec2 w, float wob) {
  float ndl = dot(n, uSun) + wob;
  float lit = smoothstep(0.34, 0.44, ndl);
  float hi = smoothstep(0.8, 0.9, ndl);
  c *= mix(vec3(0.55, 0.66, 0.92), vec3(1.0), lit);
  c = mix(c, c * vec3(1.1, 1.07, 0.9) + vec3(0.035, 0.03, 0.0), hi * 0.6);
  c *= mix(vec3(1.0), CLOUD_SHADE, cloudShade(w) * CLOUD_K);
  return c;
}
vec3 fogIt(vec3 c, vec3 rel) {
  float d = length(rel);
  float f = (1.0 - exp(-d * uFog.a)) * 0.9;
  vec3 haze = mix(uFog.rgb, vec3(0.86, 0.92, 0.97), smoothstep(8000.0, 45000.0, d) * 0.5);
  return mix(c, haze, f);
}
`;

// ───────────────────────── terrain (clip levels + far mesh share this) ─────────────────────────
export const TERRAIN_VS = `
layout(location=0) in vec2 aG;
uniform mat4 uVP;
uniform vec4 uGrid;    // world origin x, z; spacing; coarse spacing (0: no morph)
uniform vec2 uMorph;   // start, end (metres from the camera)
out vec3 vRel; out vec2 vW; out float vHm;
float hw(vec2 w) { return hgt(w2px(w)); }
void main() {
  vec2 w = uGrid.xy + aG * uGrid.z;
  float h = hw(w);
  float k = uGrid.w > 0.0 ? smoothstep(uMorph.x, uMorph.y, distance(w, uCam.xz)) : 0.0;
  if (k > 0.0) {
    float cs = uGrid.w;
    vec2 c = w / cs, ci = floor(c + 1e-4), f = c - ci;
    f = clamp(f, 0.0, 1.0);
    float h00 = hw(ci * cs), h10 = hw((ci + vec2(1.0, 0.0)) * cs), h01 = hw((ci + vec2(0.0, 1.0)) * cs), h11 = hw((ci + 1.0) * cs);
    float hc = f.x + f.y < 1.0 ? h00 + f.x * (h10 - h00) + f.y * (h01 - h00)
                               : h11 + (1.0 - f.x) * (h01 - h11) + (1.0 - f.y) * (h10 - h11);
    h = mix(h, hc, k);
  }
  vHm = h; vW = w;
  vRel = vec3(w.x - uCam.x, h * VE - uCam.y, w.y - uCam.z);
  gl_Position = uVP * vec4(vRel, 1.0);
}`;

export const TERRAIN_FS = `
in vec3 vRel; in vec2 vW; in float vHm;
uniform vec2 uClip;   // inner hole radius, outer radius
out vec4 o;
void main() {
  float dxz = length(vRel.xz);
  if (dxz < uClip.x || dxz > uClip.y) discard;
  vec2 px = w2px(vW);
  vec4 nt = nrmAt(px);
  vec3 n = unpackN(nt);
  vec4 cov = coverAt(px);
  float dist = length(vRel);
  // brush dabs at three scales, so the paint stays the size of a brush stroke at any distance
  float dn = texture(uNoise, vW / 7.0).b, dm = texture(uNoise, vW / 150.0).b, df = texture(uNoise, vW / 2100.0).b;
  float dab = mix(mix(dn, dm, smoothstep(30.0, 200.0, dist)), df, smoothstep(700.0, 3600.0, dist));
  float dab2 = mix(dm, df, smoothstep(300.0, 2500.0, dist));
  float hm = vHm, len, mown;
  vec3 mc = meadow(vW, hm, cov, dist, len, mown);
  mc = mix(mc * mix(vec3(0.4, 0.62, 0.52), vec3(0.86, 0.9, 0.8), mown), mc, smoothstep(4.0, 60.0, dist)) * (0.94 + 0.12 * dab);
  float gs = gust(vW) * (1.0 - smoothstep(500.0, 2200.0, dist)) * (1.0 - 0.6 * mown);
  mc = mc * (0.96 + 0.3 * gs) + vec3(0.08, 0.075, 0.015) * gs;
  // village ground: pale beaten earth
  mc = mix(mc, vec3(0.84, 0.82, 0.58) * (0.92 + 0.14 * dab), 0.62 * smoothstep(0.35, 0.6, cov.a + (dab - 0.5) * 0.5));
  // forest: deep blue-green mass with lighter dabs
  float fo = smoothstep(0.42, 0.54, cov.r + (dab2 - 0.5) * 0.3) * (1.0 - smoothstep(0.2, 0.5, cov.a));
  float ndl = dot(n, uSun);
  vec3 fc = mix(vec3(0.115, 0.32, 0.27), vec3(0.2, 0.45, 0.31), smoothstep(0.52, 0.66, dab) * smoothstep(0.3, 0.6, ndl));
  vec3 col = mix(mc, fc, fo);
  // rock above the trees and on steep faces: pale lilac
  float steep = smoothstep(0.7, 0.52, n.y) * smoothstep(1500.0, 2000.0, hm);
  float rock = max(smoothstep(2230.0, 2420.0, hm + (dab2 - 0.5) * 420.0 + cov.b * 260.0), steep * (0.55 + 0.45 * step(0.45, dab2)));
  vec3 rc = mix(vec3(0.68, 0.65, 0.8), vec3(0.78, 0.75, 0.86), step(0.5, dab));
  col = mix(col, rc, rock * (1.0 - 0.6 * fo));
  // snow on the highest ground, a little lower on north faces
  float snow = smoothstep(2620.0, 2720.0, hm + (dab2 - 0.5) * 330.0 - n.z * 260.0);
  col = mix(col, vec3(1.0, 1.0, 1.0), snow);
  col = lightIt(col, n, vW, (dab - 0.5) * 0.2);
  // lakes: flat azure with a pale rim of light
  float lake = smoothstep(0.45, 0.6, nt.a);
  col = mix(col, mix(vec3(0.2, 0.5, 0.8), vec3(0.45, 0.72, 0.92), step(0.62, dab2)), lake);
  // beyond the valley: blue distance
  col = mix(mix(vec3(0.5, 0.62, 0.84), vec3(0.42, 0.55, 0.8), step(0.5, df)) * (0.82 + 0.3 * smoothstep(0.3, 0.5, ndl)), col, smoothstep(0.35, 0.65, nt.b));
  o = vec4(fogIt(col, vRel), 1.0);
}`;

// ───────────────────────── grass ─────────────────────────
// one instance = one blade; the tile pattern repeats, the world-space noise does not
const BLADE_ROOT = `
layout(location=1) in vec4 aP;   // tile xy, r1, r2
layout(location=2) in vec4 aQ;   // r3..r6
uniform mat4 uVP;
uniform vec4 uTile;   // origin relative to the camera (x, z), size, hash
uniform vec4 uLod;    // near, near band, far, far band
uniform vec4 uBlade;  // angular width, base width, height, flower size
vec2 gP; vec4 gQ; float gR1, gR2;
void tileVary() {      // the same pattern, turned and reshuffled from tile to tile
  float h = uTile.w;
  gP = aP.xy;
  if (h > 0.5) gP = gP.yx;
  if (fract(h * 2.0) > 0.5) gP = 1.0 - gP;
  gQ = fract(aQ + h * vec4(3.1, 7.3, 5.7, 9.1));
  gR1 = fract(aP.z + h * 4.3); gR2 = fract(aP.w + h * 6.1);
}
`;

export const GRASS_VS = `
layout(location=0) in vec2 aV;   // side, t
${BLADE_ROOT}
out vec3 vCol; out float vSide;
void main() {
  tileVary();
  vec2 rel = uTile.xy + gP * uTile.z;
  vec2 w = uCam.xz + rel;
  vec2 px = w2px(w);
  float hm = hgt(px);
  vec3 root = vec3(rel.x, hm * VE - uCam.y, rel.y);
  float d = length(root);
  float kin = uLod.y > 0.0 ? smoothstep(uLod.x, uLod.x + uLod.y, d) : 1.0;
  float kout = 1.0 - smoothstep(uLod.z - uLod.w, uLod.z, d);
  float k = clamp((kin * 1.25 - gR1) * 4.0, 0.0, 1.0) * clamp((kout * 1.25 - gQ.x) * 4.0, 0.0, 1.0);
  gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
  if (k < 0.01) return;
  vec4 cov = coverAt(px);
  vec4 nt = nrmAt(px);
  vec3 n = unpackN(nt);
  float steep = smoothstep(0.7, 0.52, n.y) * smoothstep(1500.0, 2000.0, hm);
  float ok = (1.0 - smoothstep(0.46, 0.6, cov.r)) * (1.0 - smoothstep(0.25, 0.5, cov.a)) * smoothstep(0.5, 0.8, nt.b)
           * (1.0 - smoothstep(2150.0, 2400.0, hm + cov.b * 260.0)) * (1.0 - steep) * (1.0 - smoothstep(0.3, 0.5, nt.a));
  k *= smoothstep(gQ.y * 0.8, gQ.y * 0.8 + 0.2, ok);
  if (k < 0.01) return;
  float len, mown;
  vec3 base = meadow(w, hm, cov, d, len, mown);
  float g = gust(w) * (1.0 - 0.6 * mown);
  float seed = step(0.945, gQ.z) * (1.0 - mown);          // a few tall straw-coloured seed stems
  float hb = uBlade.z * len * (0.55 + 0.8 * gR2 + 0.5 * seed) * k;
  float wd = max(uBlade.y * (0.65 + 0.7 * gQ.z) * (1.0 - 0.5 * seed), d * uBlade.x);
  float a = gQ.w * 6.2832;
  vec2 rd = vec2(cos(a), sin(a));
  vec2 vp = normalize(vec2(-root.z, root.x));
  vec2 wdir = normalize(mix(rd, vp * (dot(rd, vp) < 0.0 ? -1.0 : 1.0), 0.7));
  vec2 ld = normalize(uWind.xy + rd * 0.6);
  float th = 0.22 + 0.55 * gR2 + g * 1.15 * uWind.w + sin(uWind.z * (2.4 + gR2 * 2.2) + gQ.w * 40.0) * 0.07 * (0.4 + g);
  float t = aV.y, tt = th * t;
  float up = hb * sin(tt) / th, out_ = hb * (1.0 - cos(tt)) / th;
  vec3 p = root + vec3(ld.x * out_, up, ld.y * out_) + vec3(wdir.x, 0.0, wdir.y) * (aV.x * wd * 0.5 * (1.0 - t * 0.5));
  vec3 lightK = lightIt(vec3(1.0), n, w, 0.0);
  vec3 c = base * lightK;
  vec3 rootC = mix(mix(c * vec3(0.42, 0.62, 0.5), vec3(0.07, 0.3, 0.17) * lightK, 0.55), c * vec3(0.84, 0.86, 0.74), mown);
  vec3 tipC = c * (0.94 + 0.42 * g) + vec3(0.12, 0.11, 0.02) * g;
  tipC = mix(tipC, tipC * vec3(1.12, 1.02, 0.74), gQ.y * 0.35);
  tipC = mix(tipC, vec3(0.9, 0.82, 0.52) * lightK, seed * 0.8);
  vec3 col = mix(rootC, tipC, smoothstep(0.0, 0.85, t)) * (0.88 + 0.24 * gR1);
  col = mix(col, c * (0.96 + 0.3 * g) + vec3(0.08, 0.075, 0.015) * g, smoothstep(50.0, 220.0, d) * 0.85);   // far blades melt into the painted ground
  vCol = fogIt(col, p);
  vSide = aV.x;
  gl_Position = uVP * vec4(p, 1.0);
}`;

export const GRASS_FS = `
in vec3 vCol; in float vSide;
out vec4 o;
void main() { o = vec4(vCol * (1.0 - 0.13 * vSide * vSide), 1.0); }`;

// ───────────────────────── flowers ─────────────────────────
export const FLOWER_VS = `
layout(location=0) in vec2 aV;   // quad corner
${BLADE_ROOT}
uniform vec3 uCamR, uCamU;
out vec2 vUV; out vec3 vLight; out float vFog; flat out float vType;
void main() {
  tileVary();
  vec2 rel = uTile.xy + gP * uTile.z;
  vec2 w = uCam.xz + rel;
  vec2 px = w2px(w);
  float hm = hgt(px);
  vec3 root = vec3(rel.x, hm * VE - uCam.y, rel.y);
  float d = length(root);
  float kin = uLod.y > 0.0 ? smoothstep(uLod.x, uLod.x + uLod.y, d) : 1.0;
  float kout = 1.0 - smoothstep(uLod.z - uLod.w, uLod.z, d);
  float k = clamp((kin * 1.25 - gR1) * 4.0, 0.0, 1.0) * clamp((kout * 1.25 - gQ.x) * 4.0, 0.0, 1.0);
  gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
  if (k < 0.01) return;
  vec4 cov = coverAt(px);
  vec4 nt = nrmAt(px);
  float len, mown;
  meadow(w, hm, cov, d, len, mown);
  vec4 dr = TX(uNoise, w / 72.0);
  vec4 dr2 = TX(uNoise, w / 310.0 + 0.6);
  // which flower: buttercups and daisies everywhere, poppies by the fields, gentians up high
  float ty, mask;
  float high = smoothstep(1500.0, 1800.0, hm);
  if (gQ.y < 0.36) { ty = 0.0; mask = dr.r * 0.7 + dr2.g * 0.3; }
  else if (gQ.y < 0.66) { ty = 1.0; mask = dr.g * 0.7 + (1.0 - dr2.r) * 0.3; }
  else if (gQ.y < 0.86) { ty = gQ.z < high ? 3.0 : 2.0; mask = (1.0 - dr.r) * 0.72 + dr2.r * 0.28; }
  else { ty = 4.0; mask = (1.0 - dr.g) * 0.7 + dr2.g * 0.3; }
  float ok = (1.0 - smoothstep(0.36, 0.5, cov.r)) * (1.0 - smoothstep(0.2, 0.45, cov.a)) * smoothstep(0.5, 0.8, nt.b)
           * (1.0 - smoothstep(2100.0, 2350.0, hm)) * (1.0 - smoothstep(0.3, 0.5, nt.a));
  ok *= ty == 2.0 ? 1.0 - 0.55 * mown : 1.0 - mown;
  k *= ok * smoothstep(0.6, 0.7, mask - gQ.z * 0.1);
  if (k < 0.02) return;
  float g = gust(w) * (1.0 - 0.6 * mown);
  float hb = uBlade.z * len * (0.92 + 0.42 * gR2) + 0.05;
  vec2 ld = normalize(uWind.xy + vec2(cos(gQ.w * 6.2832), sin(gQ.w * 6.2832)) * 0.5);
  float th = 0.16 + g * 0.8 * uWind.w + sin(uWind.z * (2.0 + gR2 * 2.0) + gQ.w * 40.0) * 0.08;
  vec3 head = root + vec3(ld.x * hb * (1.0 - cos(th)) / th, hb * sin(th) / th, ld.y * hb * (1.0 - cos(th)) / th);
  float s = max(uBlade.w * (0.7 + 0.6 * gQ.x) * (ty == 2.0 ? 1.35 : 1.0), d * uBlade.x * 1.1) * k;
  vec3 p = head + (uCamR * aV.x + uCamU * aV.y) * s;
  vUV = aV; vType = ty;
  vLight = lightIt(vec3(1.0), unpackN(nt), w, 0.0);
  vFog = (1.0 - exp(-length(p) * uFog.a)) * 0.9;
  gl_Position = uVP * vec4(p, 1.0);
}`;

export const FLOWER_FS = `
in vec2 vUV; in vec3 vLight; in float vFog; flat in float vType;
out vec4 o;
void main() {
  float r = length(vUV), a = atan(vUV.y, vUV.x);
  float fw = fwidth(r) * 1.2 + 0.001;
  vec3 petal, centre; float n, cr, depth;
  if (vType < 0.5) { petal = vec3(0.99, 0.84, 0.16); centre = vec3(0.93, 0.62, 0.08); n = 5.0; cr = 0.26; depth = 0.3; }        // buttercup
  else if (vType < 1.5) { petal = vec3(1.0, 0.99, 0.95); centre = vec3(0.98, 0.78, 0.14); n = 11.0; cr = 0.34; depth = 0.24; }  // daisy
  else if (vType < 2.5) { petal = vec3(0.92, 0.2, 0.13); centre = vec3(0.2, 0.1, 0.16); n = 4.0; cr = 0.2; depth = 0.16; }       // poppy
  else if (vType < 3.5) { petal = vec3(0.2, 0.3, 0.86); centre = vec3(0.86, 0.9, 1.0); n = 5.0; cr = 0.2; depth = 0.42; }        // gentian
  else { petal = vec3(0.97, 0.6, 0.76); centre = vec3(0.99, 0.84, 0.9); n = 6.0; cr = 0.3; depth = 0.2; }                         // clover pink
  float edge = 1.0 - depth * (1.0 - pow(abs(cos(a * n * 0.5)), 0.7));
  float alpha = 1.0 - smoothstep(edge - fw, edge, r);
  if (alpha < 0.08) discard;
  vec3 c = mix(centre, petal * (0.86 + 0.14 * smoothstep(cr, 1.0, r) + 0.08 * vUV.y), smoothstep(cr - fw, cr, r));
  o = vec4(mix(c * vLight, uFog.rgb, vFog), alpha);
}`;

// ───────────────────────── things: trees, animals, haystacks, fences (tile instanced) ─────────────────────────
const THING_HEAD = `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNrm;
layout(location=2) in vec3 aCol;
layout(location=3) in vec2 aFlag;   // x: animation weight, y: tint weight
uniform mat4 uVP;
out vec3 vCol; out float vNdl; out vec3 vRel; out float vSh; out float vWob;
`;

export const THING_VS = `
${THING_HEAD}
layout(location=4) in vec4 aI;   // tile xy, r1, r2
layout(location=5) in vec4 aJ;   // r3, r4, group xy (tile units)
uniform vec4 uTile;   // origin relative to camera (x, z), size, hash
uniform vec4 uLod;    // near, near band, far, far band
uniform vec4 uKind;   // kind, base scale, scale boost with distance, -
uniform vec2 uPivot;  // neck pivot of the grazing animals
void main() {
  int kind = int(uKind.x + 0.5);
  vec2 rel = uTile.xy + aI.xy * uTile.z;
  vec2 w = uCam.xz + rel;
  vec2 px = w2px(w);
  float hm = hgt(px);
  vec3 root = vec3(rel.x, hm * VE - uCam.y, rel.y);
  float d = length(root);
  float kin = uLod.y > 0.0 ? smoothstep(uLod.x, uLod.x + uLod.y, d) : 1.0;
  float kout = 1.0 - smoothstep(uLod.z - uLod.w, uLod.z, d);
  float k = clamp((kin * 1.3 - aI.z) * 3.0, 0.0, 1.0) * clamp((kout * 1.3 - aI.w) * 3.0, 0.0, 1.0);
  gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
  if (k < 0.02) return;
  vec4 cov = coverAt(px);
  vec4 nt = nrmAt(px);
  float inside = step(0.75, nt.b) * (1.0 - step(0.25, cov.a)) * (1.0 - step(0.3, nt.a));
  float flat_ = smoothstep(0.86, 0.93, unpackN(nt).y);
  float hsh = fract(sin(uTile.w * 91.7 + aJ.z * 37.1 + aJ.w * 17.3) * 43758.5453);
  vec2 gw = uCam.xz + uTile.xy + aJ.zw * uTile.z;           // group centre (herd, fence run)
  vec4 gcov = coverAt(w2px(gw));
  vec4 herd = TX(uNoise, gw / 2600.0 + 0.13);
  float ok = 0.0, sc = uKind.y * (kind == 5 ? 1.0 : 0.78 + 0.44 * aJ.y);
  float low = 1.0 - smoothstep(1180.0, 1330.0, hm + (aJ.y - 0.5) * 120.0);     // the plain: broadleaf country
  float fr = smoothstep(0.34, 0.62, cov.r) ;
  if (kind == 0) ok = step(aJ.y * 0.9 + 0.08, fr) * (1.0 - low) * (1.0 - smoothstep(2250.0, 2420.0, hm));
  else if (kind == 1) ok = max(step(aJ.y * 0.9 + 0.08, fr) * low, step(aI.w, 0.05) * step(0.62, herd.a) * step(cov.r, 0.3) * (1.0 - smoothstep(1400.0, 1700.0, hm)) * step(cov.g, 0.56));
  else if (kind == 2) ok = step(0.6, herd.g) * step(gcov.r, 0.3) * step(cov.r, 0.3) * flat_ * step(hsh, 0.6) * (1.0 - smoothstep(2000.0, 2200.0, hm)) * step(cov.g, 0.56);
  else if (kind == 3) ok = step(0.58, herd.r) * step(gcov.r, 0.3) * step(cov.r, 0.3) * smoothstep(0.75, 0.85, unpackN(nt).y) * step(hsh, 0.55) * (1.0 - smoothstep(2200.0, 2350.0, hm));
  else if (kind == 4) ok = step(0.6, cov.g) * step(cov.r, 0.25) * (1.0 - smoothstep(1260.0, 1400.0, hm)) * flat_ * step(aJ.y, 0.6);
  else ok = step(gcov.r, 0.3) * step(cov.r, 0.36) * step(hsh, 0.5) * (1.0 - smoothstep(1500.0, 1800.0, hm)) * flat_;
  ok *= inside;
  if (ok < 0.5) return;
  sc *= k * (1.0 + uKind.z * smoothstep(uLod.x, uLod.z, d));
  float yaw = aJ.x * 6.2832;
  if (kind == 5) yaw = aJ.x;                                 // fence segments carry their real heading
  float cy = cos(yaw), sy = sin(yaw);
  vec3 lp = aPos;
  float g = gust(w);
  if (aFlag.x > 0.5 && kind >= 2 && kind <= 3) {             // grazing: the head dips and lifts
    float ph = aI.z * 6.2832 + aJ.y * 20.0;
    float ang = mix(-0.95, 0.15, smoothstep(0.55, 0.9, sin(uWind.z * 0.33 + ph) * 0.5 + 0.5)) + sin(uWind.z * 3.1 + ph) * 0.035;
    vec2 q = lp.xy - uPivot;
    lp.xy = uPivot + vec2(q.x * cos(ang) - q.y * sin(ang), q.x * sin(ang) + q.y * cos(ang));
  }
  vec3 p = vec3(lp.x * cy - lp.z * sy, lp.y, lp.x * sy + lp.z * cy) * sc;
  if (kind <= 1) p.xz += uWind.xy * (g * 0.035 + sin(uWind.z * 1.3 + aI.z * 9.0) * 0.008) * p.y * aFlag.x;   // tree tops sway
  vec3 nn = vec3(aNrm.x * cy - aNrm.z * sy, aNrm.y, aNrm.x * sy + aNrm.z * cy);
  vec3 wp = root + p;
  if (kind == 5) wp.y = hgt(w2px(w + p.xz)) * VE - uCam.y + p.y;   // fences follow the ground post by post
  vec3 col = aCol;
  if (aFlag.y > 0.5) {
    vec3 tint = kind == 2 ? (aJ.y < 0.4 ? vec3(0.55, 0.36, 0.25) : aJ.y < 0.7 ? vec3(0.97, 0.94, 0.86) : vec3(0.78, 0.6, 0.42))
                          : mix(vec3(0.9, 0.98, 0.9), vec3(1.08, 1.04, 0.86), aJ.y);
    col *= tint;
  }
  vCol = col; vNdl = dot(nn, uSun); vRel = wp; vSh = cloudShade(w); vWob = kind <= 1 ? aFlag.x : 0.12;
  gl_Position = uVP * vec4(wp, 1.0);
}`;

// villages: houses and churches at their real places, drawn larger the farther they are so they read from afar
export const HOUSE_VS = `
${THING_HEAD}
layout(location=4) in vec4 aC;   // village centre (world x, z), offset from it (x, z)
layout(location=5) in vec4 aS;   // yaw, size x, y, z
layout(location=6) in vec2 aT;   // wall tint, roof tint
uniform float uGrow;
void main() {
  vec3 cRel = vec3(aC.x - uCam.x, 0.0, aC.y - uCam.z);
  cRel.y = hgt(w2px(aC.xy)) * VE - uCam.y;
  float S = 1.0 + uGrow * smoothstep(250.0, 6000.0, length(cRel));
  vec2 wc = aC.xy + aC.zw * S;
  float y0 = hgt(w2px(wc)) * VE;
  float cy = cos(aS.x), sy = sin(aS.x);
  vec3 lp = aPos * aS.yzw * S;
  vec3 p = vec3(lp.x * cy - lp.z * sy, lp.y, lp.x * sy + lp.z * cy);
  vec3 nn = vec3(aNrm.x * cy - aNrm.z * sy, aNrm.y, aNrm.x * sy + aNrm.z * cy);
  vec3 wp = vec3(wc.x - uCam.x + p.x, y0 - uCam.y + p.y, wc.y - uCam.z + p.z);
  vec3 col = aCol;
  if (aFlag.y > 1.5) col *= mix(vec3(1.0, 0.92, 0.9), vec3(0.86, 0.72, 0.7), aT.y);          // roofs
  else if (aFlag.y > 0.5) col *= mix(vec3(1.0), vec3(0.93, 0.84, 0.72), aT.x);               // walls
  vCol = col; vNdl = dot(nn, uSun); vRel = wp; vSh = cloudShade(wc); vWob = -0.1;
  gl_Position = uVP * vec4(wp, 1.0);
}`;

export const THING_FS = `
in vec3 vCol; in float vNdl; in vec3 vRel; in float vSh; in float vWob;
out vec4 o;
void main() {
  vec3 wp = vRel + uCam;
  float sc = 0.05 / (1.0 + length(vRel) * 0.004);
  float dab = texture(uNoise, wp.xz * sc + wp.y * sc * 0.7).b - 0.5;
  float nd = vNdl + dab * 0.5 * abs(vWob);
  float lit = smoothstep(0.08, 0.16, nd), hi = smoothstep(0.66, 0.74, nd);
  vec3 c = vCol * mix(vWob < 0.0 ? vec3(0.68, 0.68, 0.87) : vec3(0.54, 0.62, 0.9), vec3(1.0), lit);
  c = mix(c, c * vec3(1.12, 1.08, 0.94) + vec3(0.04, 0.035, 0.0), hi * 0.7);
  c *= mix(vec3(1.0), CLOUD_SHADE, vSh * CLOUD_K);
  o = vec4(fogIt(c, vRel), 1.0);
}`;

// ───────────────────────── sky and clouds ─────────────────────────
export const SKY_VS = `
layout(location=0) in vec2 aV;
uniform vec3 uCamR, uCamU, uCamF;   // right * tanX, up * tanY, forward
out vec3 vDir;
void main() { vDir = uCamF + uCamR * aV.x + uCamU * aV.y; gl_Position = vec4(aV, 1.0, 1.0); }`;

export const SKY_FS = `
in vec3 vDir;
out vec4 o;
void main() {
  vec3 d = normalize(vDir);
  float e = d.y;
  vec3 col = mix(vec3(0.82, 0.91, 0.97), vec3(0.47, 0.72, 0.95), smoothstep(0.0, 0.2, e));
  col = mix(col, vec3(0.25, 0.56, 0.88), smoothstep(0.14, 0.62, e));
  col = mix(col, vec3(0.17, 0.44, 0.82), smoothstep(0.55, 1.0, e));
  col = mix(col, vec3(0.97, 0.95, 0.86), (1.0 - smoothstep(-0.02, 0.07, e)) * 0.6);     // warm pale horizon
  float s = max(dot(d, uSun), 0.0);
  col += vec3(1.0, 0.95, 0.8) * (pow(s, 900.0) * 1.5 + pow(s, 40.0) * 0.22 + pow(s, 5.0) * 0.08);
  col = mix(uFog.rgb, col, smoothstep(-0.12, 0.0, e));
  o = vec4(col, 1.0);
}`;

export const CLOUD_VS = `
layout(location=0) in vec2 aV;      // quad 0..1
layout(location=1) in vec4 aA;      // azimuth, base elevation, width, height (radians)
layout(location=2) in vec4 aB;      // atlas u0, v0, drift speed, haze
uniform mat4 uVP;
uniform float uTime; uniform float uSunAz;
out vec2 vUV; out float vHaze; out float vY;
void main() {
  float az = aA.x + aB.z * uTime;
  vec3 dir = vec3(sin(az) * cos(aA.y), sin(aA.y), -cos(az) * cos(aA.y));
  vec3 right = vec3(cos(az), 0.0, sin(az));
  vec3 up = normalize(cross(right, dir));
  vec3 p = dir + right * ((aV.x - 0.5) * aA.z) + up * (aV.y * aA.w);
  float rel = sin(az - uSunAz);                 // which side of the sun: flip so the light side faces it
  float u = rel > 0.0 ? 1.0 - aV.x : aV.x;
  vUV = aB.xy + vec2(u, 1.0 - aV.y) * vec2(0.25, 0.5);
  vHaze = aB.w; vY = aV.y;
  gl_Position = (uVP * vec4(p * 1000.0, 1.0)).xyww;
}`;

export const CLOUD_FS = `
in vec2 vUV; in float vHaze; in float vY;
uniform sampler2D uTex;
out vec4 o;
void main() {
  vec4 t = texture(uTex, vUV);
  vec3 haze = vec3(0.8, 0.89, 0.97);
  float h = clamp(vHaze + (1.0 - vY) * 0.18, 0.0, 1.0);
  o = vec4(mix(t.rgb, haze * t.a, h), t.a);
}`;

// ───────────────────────── seed fluff and butterflies ─────────────────────────
export const MOTE_VS = `
layout(location=0) in vec2 aV;
layout(location=1) in vec4 aM;   // seed xyz, r
uniform mat4 uVP;
uniform vec3 uCamR, uCamU;
uniform vec4 uBox;  // box size xz, y span, ground y - cam y, mode
out vec2 vUV; out vec3 vCol;
void main() {
  float t = uWind.z;
  float mode = uBox.w;
  vec2 drift = uWind.xy * t * (mode < 0.5 ? 2.2 : 0.5);
  vec2 xz = mod(aM.xz * uBox.x + drift + vec2(sin(t * 0.3 + aM.w * 9.0), cos(t * 0.23 + aM.w * 7.0)) * 2.0 - uCam.xz, uBox.x) - uBox.x * 0.5;
  float y = uBox.z + 0.7 + aM.y * uBox.y + sin(t * (0.6 + aM.w) + aM.w * 30.0) * 0.5;
  vec3 c = vec3(xz.x, y, xz.y);
  float fade = (1.0 - smoothstep(uBox.x * 0.36, uBox.x * 0.5, length(xz))) * smoothstep(1.5, 5.0, length(c));
  vec3 p;
  if (mode < 0.5) {
    p = c + (uCamR * aV.x + uCamU * aV.y) * (0.035 + 0.035 * aM.w) * fade;
    vCol = vec3(1.0, 0.99, 0.93);
  } else {
    float flap = sin(t * (11.0 + aM.w * 6.0) + aM.w * 50.0);
    float a = flap * 1.1;
    float hd = aM.w * 6.2832 + sin(t * 0.7 + aM.y * 9.0) * 1.2;
    vec3 fw = vec3(cos(hd), 0.0, sin(hd)), sd = vec3(-fw.z, 0.0, fw.x);
    float s = 0.16 * fade;
    p = c + fw * (aV.y * s * 0.8) + sd * (aV.x * cos(a) * s) + vec3(0.0, abs(aV.x) * sin(a) * s + flap * 0.03, 0.0);
    vCol = aM.w < 0.3 ? vec3(1.0, 0.98, 0.9) : aM.w < 0.6 ? vec3(0.99, 0.82, 0.2) : aM.w < 0.82 ? vec3(0.96, 0.52, 0.16) : vec3(0.42, 0.6, 0.96);
  }
  vUV = aV;
  gl_Position = uVP * vec4(p, 1.0);
}`;

export const MOTE_FS = `
in vec2 vUV; in vec3 vCol;
uniform vec4 uBox;
out vec4 o;
void main() {
  if (uBox.w < 0.5) {
    float a = 1.0 - smoothstep(0.25, 1.0, length(vUV));
    o = vec4(vCol * a * 0.9, a * 0.9);
  } else {
    float r = length(vec2((abs(vUV.x) - 0.52) * 1.9, vUV.y * 1.15));
    if (r > 1.0) discard;
    o = vec4(vCol * (0.8 + 0.2 * step(r, 0.55)), 1.0);
  }
}`;
