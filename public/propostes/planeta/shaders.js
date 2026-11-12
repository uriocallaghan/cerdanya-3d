// GLSL for «Planeta». Everything is lit in planet-local space: the planet turns, the sun stays put.
export const NC = 12;                 // cumulus that cast shadows
export const H0 = 820, KH = 0.00014;  // radius = 1 + (metres − H0) · KH: relief pushed out ~2.4× for a crown of peaks

const COMMON = `
#define NC ${NC}
uniform float uS, uInvR;       // raster half-span (km), 1 / planet radius (km)
uniform vec3 uHQ;              // height decode: h = x + q * y
uniform vec3 uSunL;            // sun direction, planet-local
uniform vec4 uCl[NC];          // cloud centres (planet-local) + shadow radius
const float H0 = ${H0.toFixed(1)}, KH = ${KH};
// azimuthal-equidistant plane (km, x east / y north, origin Puigcerdà) → frame on the little planet
void frame(vec2 p, out vec3 up, out vec3 east, out vec3 north) {
  float d = length(p), th = d * uInvR; vec2 e = d > 1e-4 ? p / d : vec2(1., 0.);
  float s = sin(th), c = cos(th);
  up = vec3(s * e.x, c, -s * e.y);
  vec3 rad = vec3(c * e.x, -s, -c * e.y), cir = vec3(-e.y, 0., -e.x);
  east = e.x * rad - e.y * cir; north = e.y * rad + e.x * cir;
}
float cloudShade(vec3 P) {
  float s = 0.;
  for (int i = 0; i < NC; i++) {
    vec3 d = uCl[i].xyz - P; float t = dot(d, uSunL); vec3 q = d - uSunL * t; float r2 = uCl[i].w * uCl[i].w;
    s = max(s, step(0., t) * (1. - smoothstep(r2 * .7, r2, dot(q, q))));
  }
  return s;
}
`;

// ── one-off: object-space normal map of the displaced planet, from the height raster ─────────────
export const BAKE_VS = `#version 300 es
void main() { vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); gl_Position = vec4(p, 0., 1.); }`;

export const NORMAL_FS = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uHt; uniform float uN;
${COMMON}
out vec4 o;
float H(ivec2 q) { return texelFetch(uHt, clamp(q, ivec2(0), ivec2(int(uN) - 1)), 0).r; }
vec3 P(ivec2 q) {
  vec2 p = ((vec2(clamp(q, ivec2(0), ivec2(int(uN) - 1))) + .5) / uN - .5) * vec2(2. * uS, -2. * uS);
  vec3 u, e, n; frame(p, u, e, n); return u * (1. + (H(q) - H0) * KH);
}
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy);
  vec3 dx = P(q + ivec2(1, -1)) - P(q + ivec2(-1, -1)) + 2. * (P(q + ivec2(1, 0)) - P(q + ivec2(-1, 0))) + P(q + ivec2(1, 1)) - P(q + ivec2(-1, 1));
  vec3 dy = P(q + ivec2(-1, -1)) - P(q + ivec2(-1, 1)) + 2. * (P(q + ivec2(0, -1)) - P(q + ivec2(0, 1))) + P(q + ivec2(1, -1)) - P(q + ivec2(1, 1));
  vec3 n = normalize(cross(dx, dy));
  float m = (H(q + ivec2(5, 0)) + H(q - ivec2(5, 0)) + H(q + ivec2(0, 5)) + H(q - ivec2(0, 5)) + H(q + ivec2(4, 4)) + H(q - ivec2(4, 4)) + H(q + ivec2(4, -4)) + H(q + ivec2(-4, 4))) / 8.;
  o = vec4(n * .5 + .5, clamp(.5 + (H(q) - m) / 240., 0., 1.));
}`;

// ── one-off: the painted sky (gradient, stars, a bank of cumulus along the bottom) ───────────────
export const SKY_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
out vec4 o;
float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
vec2 h2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
// a row of overlapping discs = a cumulus skyline; returns signed inside distance and how much the winning disc faces the light
float puffs(vec2 p, float w, float base, float amp, float seed, out float lit) {
  float best = -1.; lit = 0.; float ci = floor(p.x / w);
  for (int k = -3; k <= 3; k++) {
    float i = ci + float(k); vec2 hs = h2(vec2(i, seed)); float hr = h1(i * 1.73 + seed * 3.1);
    float tower = pow(h1(i * .37 + seed), 3.);
    vec2 c = vec2((i + .5 + (hs.x - .5) * .9) * w, base + hs.y * amp + tower * amp * 1.6);
    float r = w * (.7 + hr * 1.1);
    vec2 d = p - c; float f = r - length(d);
    if (f > best) { best = f; lit = dot(d / (length(d) + 1e-5), normalize(vec2(-.55, .83))); }
  }
  return best;
}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes; float asp = uRes.x / uRes.y; float v = uv.y;
  vec3 hor = vec3(1., .955, .81), low = vec3(.70, .87, .975), mid = vec3(.36, .655, .94), zen = vec3(.165, .40, .80);
  vec3 c = mix(hor, low, smoothstep(.0, .26, v)); c = mix(c, mid, smoothstep(.2, .58, v)); c = mix(c, zen, smoothstep(.55, 1.02, v));
  // soft stars near the top
  vec2 g = vec2(uv.x * asp, uv.y) * 34.; vec2 id = floor(g), f = fract(g) - .5; vec2 hs = h2(id);
  float tw = h1(id.x * 7.1 + id.y * 3.3);
  float star = step(.80, tw) * (1. - smoothstep(0., .09 * (.4 + hs.x), length(f - (hs - .5) * .6)));
  star += step(.93, tw) * max(0., 1. - 26. * abs((f.x - (hs.x - .5) * .6) * (f.y - (hs.y - .5) * .6))) * (1. - smoothstep(0., .26, length(f - (hs - .5) * .6))) * .6;
  c += vec3(1., .97, .85) * star * smoothstep(.6, .98, v) * .85;
  // a bank of cumulus along the bottom, two depths: white heads, lilac bellies, sinking into haze
  vec2 p = vec2(uv.x * asp, uv.y);
  for (int L = 0; L < 2; L++) {
    float fl = float(L); float lit, lit2;
    float w = mix(.045, .07, fl), base = mix(.10, .03, fl), amp = mix(.026, .04, fl);
    float f = puffs(p + vec2(fl * 3.7, 0.), w, base, amp, 11. + fl * 5., lit);
    float f2 = puffs(p + vec2(fl * 1.3 + .5, 0.), w * .55, base + amp * .1, amp * .8, 31. + fl * 7., lit2);
    if (f2 > f) { f = f2; lit = 1.; }
    float body = (base + amp * .1) - p.y;
    float inside = max(f, body);
    if (inside > 0.) {
      vec3 white = mix(vec3(.95, .975, 1.), vec3(1., 1., .985), fl);
      vec3 lilac = mix(vec3(.80, .87, .98), vec3(.77, .80, .96), fl);
      float depth = clamp((base + amp * 1.5 - p.y) / (amp * 3.), 0., 1.);        // lower down everything melts together
      vec3 cc = mix(white, mix(white, lilac, .45), smoothstep(.3, 1., depth));
      cc = mix(cc, vec3(.93, .95, 1.), smoothstep(.6, 1., depth));
      cc = mix(cc, mix(hor, low, .6), (1. - fl) * .3);
      c = mix(c, cc, smoothstep(0., 2.5 / uRes.y, inside));
    }
  }
  o = vec4(c, 1.);
}`;

// ── per frame: sky blit + stylised sun + the pale-blue breath of air round the planet's limb ─────
export const BACK_FS = `#version 300 es
precision highp float;
uniform sampler2D uBg; uniform vec2 uRes; uniform vec2 uWin;   // sky window: offset, scale
uniform vec3 uCamP, uCamR, uCamU, uCamF; uniform vec3 uProj;    // tanX, tanY, lens shift
uniform vec3 uSun; uniform float uTime;                         // sun centre (uv) + radius (in heights)
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 c = texture(uBg, vec2(uv.x, uWin.x + uv.y * uWin.y)).rgb;
  vec2 d = (uv - uSun.xy) * vec2(uRes.x / uRes.y, 1.); float r = length(d) / uSun.z;
  if (r < 4.2) {
    float a = atan(d.y, d.x) + uTime * .04;
    float ray = pow(abs(cos(a * 6.)), 3.);
    c += vec3(1., .95, .70) * exp(-r * .95) * .55;                                         // warm glow
    float rays = (1. - smoothstep(1.42 + ray * .95, 1.47 + ray * .95, r)) * step(1.2, r);  // a crown of soft petals
    c = mix(c, vec3(1., .93, .60), rays * .92);
    c = mix(c, vec3(1., .78, .28), 1. - smoothstep(1.0, 1.03, r));
    c = mix(c, vec3(1., .90, .50), 1. - smoothstep(.84, .87, r));
    c = mix(c, vec3(1., .975, .80), 1. - smoothstep(.45, .5, length(d / uSun.z + vec2(.16, -.16))));
  }
  vec2 ndc = uv * 2. - 1.;
  vec3 dir = normalize(uCamF + uCamR * ndc.x * uProj.x + uCamU * (ndc.y - uProj.z) * uProj.y);
  float t = -dot(uCamP, dir); float b = sqrt(max(dot(uCamP, uCamP) - t * t, 0.));
  float g = t > 0. ? 1. - smoothstep(.98, 1.5, b) : 0.;
  c = mix(c, vec3(.86, .95, 1.), g * g * .8);
  c += vec3(.5, .7, 1.) * pow(g, 6.) * .25;
  o = vec4(c, 1.);
}`;

// ── the land: one draw call ───────────────────────────────────────────────────────────────────────
export const TERRAIN_VS = `#version 300 es
layout(location=0) in vec2 aUV;
layout(location=1) in vec2 aH;      // height, skirt coordinate
uniform mat4 uMVP;
${COMMON}
out vec2 vUV; out float vH; out float vSk; out vec3 vDir; out vec3 vP;
void main() {
  vec2 p = (aUV - .5) * vec2(2. * uS, -2. * uS);
  vec3 up, e, n; frame(p, up, e, n);
  float h = uHQ.x + aH.x * uHQ.y; vSk = 1. - aH.y;
  vec3 P = up * (1. + (h - H0) * KH);
  vUV = aUV; vH = h; vDir = up; vP = P;
  gl_Position = uMVP * vec4(P, 1.);
}`;

export const TERRAIN_FS = `#version 300 es
precision highp float;
in vec2 vUV; in float vH; in float vSk; in vec3 vDir; in vec3 vP;
uniform sampler2D uNorm, uCovA, uCovB, uNoise;
uniform vec3 uCamL; uniform float uTime;
${COMMON}
out vec4 o;
const vec3 MEAD_SUN = vec3(.722, .839, .44), MEAD_MID = vec3(.561, .776, .37), MEAD_FRESH = vec3(.385, .69, .37);
const vec3 FOR = vec3(.184, .42, .31), FOR_D = vec3(.122, .333, .275), FOR_L = vec3(.30, .56, .36);
const vec3 ROCK = vec3(.70, .69, .83), ROCK_L = vec3(.84, .83, .92), ROCK_D = vec3(.57, .56, .74);
const vec3 SNOW = vec3(.99, .99, 1.), WATER = vec3(.30, .60, .90), BANK = vec3(.80, .91, .96);
const vec3 GOLD = vec3(.94, .80, .40), STRAW = vec3(.96, .90, .62), OCHRE = vec3(.82, .64, .40);
vec2 h2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
// squarish Voronoi = the patchwork of fields; x: distance to the border, y/z: two hashes of the patch
vec3 patches(vec2 x) {
  vec2 n = floor(x), f = fract(x); float d1 = 8., d2 = 8.; vec2 id = vec2(0.);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j)); vec2 r = g + h2(n + g) * .76 + .12 - f;
    float d = max(abs(r.x), abs(r.y)) * .7 + length(r) * .3;
    if (d < d1) { d2 = d1; d1 = d; id = n + g; } else if (d < d2) d2 = d;
  }
  return vec3(d2 - d1, h2(id + 7.31));
}
void main() {
  vec2 pk = (vUV - .5) * vec2(2. * uS, -2. * uS);
  vec3 U = normalize(vDir);
  vec4 n1 = texture(uNoise, pk * .085);
  vec4 n2 = texture(uNoise, pk * .47 + n1.rg * .35);
  vec4 n3 = texture(uNoise, pk * 2.9 + n2.rg * .5);
  float wob = (n2.r - .5) * .7 + (n3.r - .5) * .35;
  vec2 jit = (n2.gb - .5) * .0036 + (n3.gb - .5) * .0012;
  vec3 ca = texture(uCovA, vUV + jit).rgb;
  vec3 cb = texture(uCovB, vUV + jit * .3).rgb;
  vec4 nm = texture(uNorm, vUV + jit * .2);
  vec3 N = normalize(nm.xyz * 2. - 1.);
  float relief = nm.a - .5, steep = 1. - dot(N, U), h = vH;
  float fw = fwidth(pk.x) + fwidth(pk.y);
  float sunny = dot(N, uSunL);

  // meadow: three flat greens laid in blotches
  float mt = n1.r * .5 + n2.g * .5 + (h - 1400.) / 4200. + relief * .25;
  vec3 col = mix(MEAD_FRESH, MEAD_MID, smoothstep(.40, .43, mt));
  col = mix(col, MEAD_SUN, smoothstep(.535, .565, mt));
  col = mix(col, vec3(.80, .83, .50), smoothstep(1950., 2350., h + wob * 300.) * .55);   // high pasture, paler and drier
  // flowers, only when you are close enough to see them
  float closeUp = 1. - smoothstep(.006, .022, fw);
  if (closeUp > 0.) {
    vec2 g = pk * 46.; vec2 id = floor(g); vec2 hs = h2(id); vec2 f = fract(g) - .5 - (hs - .5) * .6;
    float dot_ = (1. - smoothstep(.10, .17, length(f))) * step(.62, h2(id + 3.7).x) * step(.45, n2.b);
    vec3 fc = hs.y < .45 ? vec3(1., 1., .96) : hs.y < .75 ? vec3(1., .88, .30) : vec3(.98, .62, .72);
    col = mix(col, fc, dot_ * closeUp);
  }

  // the plain: a patchwork of fields with hedges
  float fm = ca.g + wob * .2;
  if (fm > .36) {
    vec2 q = mat2(.83, .56, -.56, .83) * pk * vec2(1.45, 2.2);
    vec3 v = patches(q + (n2.rg - .5) * .25);
    float k = v.y * .86 + (ca.b - .5) * .45 + .07;
    vec3 fc = k < .27 ? MEAD_FRESH * 1.04 : k < .48 ? MEAD_SUN : k < .60 ? GOLD : k < .76 ? MEAD_MID : k < .89 ? STRAW : OCHRE;
    float ang = v.z * 3.1416;
    fc *= 1. + .05 * sin(dot(pk, vec2(cos(ang), sin(ang))) * 70.) * (1. - smoothstep(.01, .035, fw));
    fc = mix(fc, FOR * 1.12, (1. - smoothstep(.035, .075, v.x)) * .8);
    col = mix(col, fc, smoothstep(.36, .42, fm));
  }
  // village ground
  col = mix(col, vec3(.93, .88, .68), smoothstep(.44, .50, cb.g + wob * .3) * .6);

  // fir forest in clumps, lighter dabs on the sunny side
  float land = 1. - smoothstep(.02, .3, vSk + wob * .05);        // 1 on the territory, 0 out on the skirt
  float fo = ca.r + wob * .3 - smoothstep(2150., 2400., h) * .7 - smoothstep(.15, .5, vSk) * .5;
  vec3 fc = mix(FOR, FOR_D, smoothstep(.50, .56, n2.a * .6 + n3.a * .2 + ca.r * .35));
  fc = mix(fc, FOR_L, smoothstep(.60, .64, n3.b * .55 + n2.b * .45) * smoothstep(.0, .3, sunny));
  col = mix(col, fc, smoothstep(.47, .52, fo));

  // rock and snow
  float rk = smoothstep(2260., 2330., h + (n1.g - .5) * 520. + wob * 170. + steep * 1100.);
  rk = max(rk, smoothstep(.2, .25, steep + wob * .06) * smoothstep(1500., 1900., h));
  vec3 rc = mix(ROCK, ROCK_L, smoothstep(.50, .54, n2.g + relief * 1.6));
  rc = mix(rc, ROCK_D, smoothstep(.58, .62, n3.a * .5 + n2.a * .5 - relief));
  col = mix(col, rc, rk * land);
  float sn = smoothstep(2430., 2490., h + (n1.b - .5) * 420. + wob * 140. - steep * 600. + relief * 500.);
  col = mix(col, SNOW, sn * land);

  // water
  col = mix(col, BANK, smoothstep(.20, .26, cb.r) * .85);
  col = mix(col, WATER, smoothstep(.34, .40, cb.r));
  col = mix(col, mix(WATER, vec3(.45, .74, .95), step(.55, n3.a) * .5), smoothstep(.42, .5, cb.b));

  // brush
  col *= .965 + .07 * n3.a * (1. - .6 * closeUp) + (n2.a - .5) * .08;
  // where the land sinks into the cloud sea
  col = mix(col, vec3(.95, .965, 1.), max((1. - smoothstep(790., 1010., h + wob * 90.)) * .9, smoothstep(.12, .85, vSk + wob * .12) * .95));

  // two-band light: warm sun, blue-violet shade
  float big = dot(U, uSunL);
  float lit = smoothstep(-.03, .05, sunny + (n3.a - .5) * .05 + (n2.a - .5) * .06 + relief * .3);
  lit = mix(lit, 1., smoothstep(.12, .6, vSk) * .8);
  float day = smoothstep(-.32, .18, big);
  float cs = cloudShade(vP + (n2.rgb - .5) * .014);
  float light = lit * day * (1. - .92 * cs);
  vec3 shade = col * vec3(.50, .55, .85) + vec3(.02, .03, .07);
  vec3 c = mix(shade, col * vec3(1.05, 1.01, .90) + vec3(.02, .015, 0.), light);
  c = mix(c, c * vec3(1.05, 1.05, .97) + .025, smoothstep(.78, .82, sunny + (n3.a - .5) * .1) * light * .7);
  c = mix(c * vec3(.62, .68, 1.), c, smoothstep(-.6, -.05, big));
  // air: far things go bluer and paler
  vec3 V = normalize(uCamL - vP);
  float fr = 1. - max(dot(U, V), 0.); fr = fr * fr * fr;
  c = mix(c, vec3(.78, .89, 1.), fr * .6);
  o = vec4(c, 1.);
}`;

// ── things standing on the land (trees, houses, animals): instanced, standing radially ───────────
export const PROP_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNrm;
layout(location=2) in vec4 aCol;
layout(location=3) in vec4 iA;      // u, v, height, size<<8 | random   (normalised u16)
uniform mat4 uMVP; uniform float uScale, uTime; uniform vec4 uKind;   // spin on/off, sway, tint variation, melt-into-the-mass
${COMMON}
out vec3 vCol; out vec3 vN; out vec3 vP; out float vLight;
void main() {
  float pk = floor(iA.w * 65535. + .5); float size = floor(pk / 256.) / 255. * 2.; float rnd = mod(pk, 256.) / 255.;
  vec2 p = (iA.xy - .5) * vec2(2. * uS, -2. * uS);
  vec3 up, e, n; frame(p, up, e, n);
  float yaw = rnd * 6.2832 * uKind.x, cy = cos(yaw), sy = sin(yaw);
  vec3 l = aPos * size * uScale * uInvR;
  l.x += sin(uTime * 1.4 + rnd * 40.) * l.y * uKind.y;
  l.xz = vec2(cy * l.x + sy * l.z, -sy * l.x + cy * l.z);
  vec3 nn = vec3(cy * aNrm.x + sy * aNrm.z, aNrm.y, -sy * aNrm.x + cy * aNrm.z);
  vec3 base = up * (1. + (uHQ.x + iA.z * uHQ.y - H0) * KH);
  vec3 P = base + e * l.x + up * l.y - n * l.z;
  vN = e * nn.x + up * nn.y - n * nn.z;
  float t = fract(rnd * 7.3) - .5;
  vCol = aCol.rgb * (1. + t * uKind.z) + vec3(t, 0., -t) * uKind.z * .12;
  vP = P;
  vLight = smoothstep(-.32, .18, dot(up, uSunL)) * (1. - .9 * cloudShade(base));
  gl_Position = uMVP * vec4(P, 1.);
}`;

export const PROP_FS = `#version 300 es
precision highp float;
in vec3 vCol; in vec3 vN; in vec3 vP; in float vLight;
uniform vec3 uSunL, uCamL; uniform vec4 uKind; uniform float uFar;
out vec4 o;
void main() {
  vec3 N = normalize(vN); vec3 U = normalize(vP);
  float lit = mix(smoothstep(-.05, .06, dot(N, uSunL)), .72, uKind.w * uFar) * vLight;   // from afar a forest is one mass, not confetti
  vec3 c = mix(vCol * vec3(.58, .62, .88) + vec3(.03, .03, .08), vCol * vec3(1.06, 1.02, .90) + vec3(.02, .015, 0.), lit);
  c = mix(c * vec3(.62, .68, 1.), c, smoothstep(-.6, -.05, dot(U, uSunL)));
  float fr = 1. - max(dot(U, normalize(uCamL - vP)), 0.); fr = fr * fr * fr;
  o = vec4(mix(c, vec3(.78, .89, 1.), fr * .55), 1.);
}`;

// ── things in the air (cumulus puffs, the cloud sea, moon, balloon, birds): instanced, free-standing ─
export const BLOB_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNrm;
layout(location=2) in vec4 aCol;      // rgb + flap weight
layout(location=3) in vec4 iP;        // centre (planet-local) + scale
layout(location=4) in vec4 iQ;        // orientation quaternion
uniform mat4 uMVP; uniform float uTime, uFlat;
out vec3 vCol; out vec3 vN; out vec3 vP; out vec3 vUp;
vec3 rot(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vec3 v = aPos;
  v.y = mix(v.y, max(v.y, -.45), uFlat);                                  // cumulus sit on flat bottoms
  v.y += aCol.a * sin(uTime * 9. + iP.x * 90.) * abs(v.x) * .9;            // wings
  vec3 P = iP.xyz + rot(iQ, v) * iP.w;
  vN = rot(iQ, aNrm); vUp = rot(iQ, vec3(0., 1., 0.)); vCol = aCol.rgb; vP = P;
  gl_Position = uMVP * vec4(P, 1.);
}`;

export const BLOB_FS = `#version 300 es
precision highp float;
in vec3 vCol; in vec3 vN; in vec3 vP; in vec3 vUp;
uniform vec3 uSunL, uCamL; uniform vec4 uTone;   // x: radial 'up' (cloud sea), y: underside strength, z: rim, w: night dimming
uniform vec3 uShade;
out vec4 o;
void main() {
  vec3 N = normalize(vN); vec3 U = normalize(vP); vec3 up = mix(normalize(vUp), U, uTone.x);
  float ndl = dot(N, uSunL);
  float lit = smoothstep(-.08, .0, ndl);
  vec3 c = mix(vCol * uShade, vCol * vec3(1., .995, .965), lit);
  float under = (1. - smoothstep(-.55, -.15, dot(N, up))) * uTone.y;
  c = mix(c, vCol * uShade * vec3(.86, .88, .97), max(under, (1. - smoothstep(-.75, -.6, ndl)) * uTone.y));
  c = mix(c * mix(vec3(1.), vec3(.66, .72, 1.), uTone.w), c, smoothstep(-.6, -.05, dot(U, uSunL)));
  float fr = 1. - max(dot(N, normalize(uCamL - vP)), 0.);
  c = mix(c, vec3(.80, .90, 1.), fr * fr * fr * uTone.z);
  o = vec4(c, 1.);
}`;
