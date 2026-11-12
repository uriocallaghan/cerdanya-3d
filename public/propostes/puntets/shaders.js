// Puntillisme — shaders (GLSL ES 3.00; the #version line and #defines are added by main.js).

// One dot = one vertex (a point sprite), or one instance of a quad where point
// sprites are too small (QUAD). Everything alive happens here.
export const VS_DOTS = /* glsl */ `
precision highp float;
precision highp int;
layout(location=0) in uvec4 aPos;   // x, y, z (u16), w = size jitter | appear << 8
layout(location=1) in uvec4 aCol;   // pigment in the sun, in the shade, in the haze; village id
layout(location=2) in uvec4 aMisc;  // lit, r1, r2, flags
#ifdef QUAD
layout(location=3) in vec2 aCorner;
out vec2 vUv;
#endif
uniform mat4 uVP, uVPlag, uSky, uSkylag;
uniform vec4 uProj;   // focal (css px), dpr, depth A, depth B
uniform vec4 uGeo;    // E, YMAX, D0, camera distance
uniform vec4 uTime;   // clock, birth of this batch, spread of the rain, sky drift angle
uniform vec4 uSkyD;   // broad sky dot (radians), max point size, viewport w, h
uniform vec3 uPulse;  // village id, phase 0..1, motion on/off
uniform sampler2D uPal, uNoise;
out vec3 vCol;
flat out vec3 vDab;   // atlas cell x, y; edge sharpness

void main() {
  uint fl = aMisc.w;
  float level = float(fl & 7u);
  bool sky = (fl & 16u) != 0u;
  float lit = float(aMisc.x) / 255.0, r1 = (float(aMisc.y) + 0.5) / 256.0, r2 = (float(aMisc.z) + 0.5) / 256.0;
  float sv = float(aPos.w & 255u) / 255.0, ap = float(aPos.w >> 8u) / 32.0;
  float r3 = fract(r1 * 57.31 + r2 * 13.73);
  float t = uTime.x, live = uPulse.z;
  // the rain at the start: every dot falls in at its own moment
  float born = clamp((t - uTime.y - r3 * uTime.z) / 0.85, 0.0, 1.0);
  born = 1.0 - (1.0 - born) * (1.0 - born) * (1.0 - born);

  vec4 clip; float px; float litP; float w;
  uint ci;
  if (sky) {
    vec3 d = vec3(aPos.xyz) / 32767.0 - 1.0000305;
    float ca = cos(uTime.w), sa = sin(uTime.w);
    d = vec3(ca * d.x - sa * d.z, d.y, sa * d.x + ca * d.z);          // the whole sky drifts, very slowly
    d.y += (1.0 - born) * 0.35;
    vec4 c0 = uSky * vec4(d, 0.0), c1 = uSkylag * vec4(d, 0.0);
    w = c0.w;
    vec2 n0 = c0.xy / max(w, 0.02), n1 = c1.xy / max(c1.w, 0.02);
    float lag = 0.04 + 0.3 * r2 * r2;
    clip = vec4(mix(n0, n1, lag) * w, 0.9998 * w, w);
    float D = uSkyD.x * (level == 1.0 ? 0.62 : level == 2.0 ? 1.9 : level == 3.0 ? 0.5 : level == 4.0 ? 1.6 : level == 5.0 ? 0.42 : 1.0) * (0.86 + 0.4 * sv);
    px = D * uProj.x / max(w, 0.2);
    px *= 1.0 + live * 0.06 * sin(t * 0.9 + r1 * 6.283);
    litP = lit + live * 0.07 * sin(t * 0.23 + r2 * 6.283);
    ci = litP > r1 ? aCol.x : aCol.y;
    if (w < 0.05) px = 0.0;
  } else {
    vec3 p = vec3((float(aPos.x) / 65535.0 * 2.0 - 1.0) * uGeo.x, float(aPos.y) / 65535.0 * uGeo.y, (float(aPos.z) / 65535.0 * 2.0 - 1.0) * uGeo.x);
    float D = uGeo.z * exp2(-level) * (0.84 + 0.42 * sv);
    if ((fl & 128u) != 0u) D *= 0.62;                                   // flowers are small
    // wind: slow gusts roll down the valley; where one passes, the dots tremble and catch the light
    vec2 wd = vec2(0.86, -0.51);
    float gust = smoothstep(0.42, 0.8, texture(uNoise, p.xz / 13000.0 - wd * t * 0.012).r) * live;
    p.xz += wd * (D * 0.3 * gust * sin(t * 2.1 + r1 * 6.283));
    // cloud shadows: a drift of dots turning to their cool pigment
    float cloud = smoothstep(0.6, 0.74, texture(uNoise, p.xz / 33000.0 - wd * t * 0.0045 + 0.37).g);
    litP = lit * (1.0 - 0.62 * cloud) + 0.1 * (gust - 0.3 * live) + live * 0.035 * sin(t * 0.31 + r2 * 6.283);
    if ((fl & 32u) != 0u) litP = 0.62 + live * 0.4 * sin(t * (0.8 + r2) + r1 * 6.283);   // water glitters
    ci = litP > r1 ? aCol.x : aCol.y;
    p.y += (1.0 - born) * (1500.0 + 7000.0 * r1);
    vec4 c0 = uVP * vec4(p, 1.0), c1 = uVPlag * vec4(p, 1.0);
    w = c0.w;
    // size on screen (css px); a level appears dot by dot when its dots are big enough to read,
    // and retires when a finer level has taken over
    float pcss = D * uProj.x / max(w, 1.0);
    float th = ap * (1.0 + 0.4 * r3);
    float grow = level < 0.5 ? 1.0 : smoothstep(th * 0.86, th * 1.16, pcss);
    float gone = (fl & 8u) != 0u ? 1.0 - smoothstep(ap * 3.3, ap * 4.2, pcss) : 1.0;
    if (level < 0.5) pcss = max(pcss, 2.4);
    if ((fl & 8u) == 0u) pcss *= 1.0 + 0.28 * smoothstep(7.0, 15.0, pcss);   // the last level spreads a little to keep the ground covered up close
    pcss = min(pcss, (fl & 64u) != 0u ? 30.0 : 24.0);
    px = pcss * grow * gone * (1.0 + live * 0.05 * sin(t * 0.8 + r2 * 6.283));
    // loose particles: each dot trails the camera a little, by its own amount, and settles
    vec2 n0 = c0.xy / max(w, 1.0), n1 = c1.xy / max(c1.w, 1.0);
    float lag = 0.03 + 0.34 * r2 * r2;
    // depth: pulled towards the eye so a dot is not cut by the slope it sits on; finer levels on top
    float zb = w * (1.0 - 0.03 - 0.004 * level);
    clip = vec4(mix(n0, n1, lag) * w, (uProj.z * zb + uProj.w) / zb * w, w);
    // distance: more and more dots give way to pale blue, lilac, white
    float hz = clamp((w / uGeo.w - 0.92) * 0.4, 0.0, 0.4);
    if (hz > r3) ci = aCol.z;
    if (w < 1.0) px = 0.0;
  }
  vec3 col = texelFetch(uPal, ivec2(int(ci), 0), 0).rgb;
  if (uPulse.x > 0.5 && float(aCol.w) == uPulse.x) {
    float k = abs(sin(uPulse.y * 3.14159 * 5.0)) * (1.0 - uPulse.y);
    px *= 1.0 + 1.1 * k;
    col = mix(col, vec3(1.0, 0.97, 0.78), k * step(0.45, r2) * 0.8);
  }
  px *= born * uProj.y * 1.25;            // device px; the dab fills 80 % of its sprite
  px = min(px, uSkyD.y);
  if (px < 0.7) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; vCol = vec3(0.0); vDab = vec3(0.0);
#ifdef QUAD
    vUv = vec2(0.0);
#endif
    return; }
  vCol = col;
  float cell = floor(r2 * 16.0);
  vDab = vec3(mod(cell, 4.0), floor(cell / 4.0), max(px * 0.25, 1.7));
#ifdef QUAD
  clip.xy += aCorner * px / uSkyD.zw * clip.w;
  vUv = vec2(aCorner.x, -aCorner.y) * 0.5 + 0.5;
#endif
  gl_Position = clip;
  gl_PointSize = px;
}`;

export const FS_DOTS = /* glsl */ `
precision mediump float;
in vec3 vCol;
flat in vec3 vDab;
#ifdef QUAD
in vec2 vUv;
#endif
uniform sampler2D uDab;
out vec4 o;
void main() {
#ifdef QUAD
  vec2 uv = vUv;
#else
  vec2 uv = gl_PointCoord;
#endif
  vec2 d = texture(uDab, (vDab.xy + uv) * 0.25).rg;
  float a = clamp((d.r - 0.5) * vDab.z + 0.5, 0.0, 1.0);
#ifdef NOMSAA
  if (a < 0.5) discard;
  a = 1.0;
#endif
  // pure pigment, with the faintest relief of thick paint
  o = vec4(vCol * (0.87 + 0.26 * d.g), a);
}`;

// The ground tone under the dots: a pale wash that also gives the depth the dots are tested against.
export const VS_MESH = /* glsl */ `
precision highp float;
layout(location=0) in vec3 aP;
layout(location=1) in vec4 aC;
uniform mat4 uVP;
out vec4 vC;
void main() { vC = aC; gl_Position = uVP * vec4(aP, 1.0); }`;
export const FS_MESH = /* glsl */ `
precision mediump float;
in vec4 vC;
uniform vec2 uFade;
out vec4 o;
void main() {
  float a = vC.a * clamp((uFade.x - uFade.y) / 1.6, 0.0, 1.0);
#ifdef NOMSAA
  if (a < 0.5) discard;
  a = 1.0;
#endif
  o = vec4(vC.rgb, a);
}`;
