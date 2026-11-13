// GLSL for the wall, the glazed tiles and the painted lettering.
const common = /* glsl */ `
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + 1.), u.x), u.y); }
float sdRound(vec2 p, float b, float r) { vec2 q = abs(p) - (b - r); return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
`;

export const quadVS = /* glsl */ `#version 300 es
in vec2 aPos; out vec2 vUv;
void main() { vUv = aPos * .5 + .5; gl_Position = vec4(aPos, 0., 1.); }`;

// ------------------------------------------------------------------ lime-washed wall + grout bed
export const wallFS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform vec2 uRes; uniform vec3 uCam; // cx, cy, device px per tile
uniform vec3 uLight; uniform vec2 uGrid; uniform float uGap;
${common}
float fbmL(vec2 p, float px) { // octaves fade out below pixel size
  float s = 0., a = .5, w = 0.;
  for (int i = 0; i < 6; i++) { float k = smoothstep(.9, .35, px); s += a * vnoise(p) * k; w += a * k; p = p * 2.03 + 17.1; px *= 2.03; a *= .55; }
  return w > 0. ? s / w : .5;
}
float plaster(vec2 p, float px) {
  float big = vnoise(p * .23) * .9 + vnoise(p * .6 + 3.) * .5 + vnoise(p * 1.7 + 11.) * .35;
  float brush = vnoise(vec2(p.x * .9 + p.y * .5, p.y * 6. - p.x * 2.)) ;            // lime-wash brush marks
  float grit = fbmL(p * 4.5, px * 4.5);
  return big * .55 + brush * .18 + grit * .55;
}
void main() {
  vec2 frag = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 p = uCam.xy + (frag - uRes * .5) / uCam.z;           // world, tile units, y down
  float px = 1. / uCam.z;                                    // tile units per pixel
  float e = px * 1.5;
  float h0 = plaster(p, px), hx = plaster(p + vec2(e, 0), px), hy = plaster(p + vec2(0, e), px);
  vec3 n = normalize(vec3(-(hx - h0) / e * .07, -(hy - h0) / e * .07, 1.));
  vec3 L = normalize(uLight);
  // lime white, warm, with soft tide marks
  vec3 col = vec3(.975, .955, .915) * (.94 + .1 * vnoise(p * .35)) ;
  col = mix(col, vec3(.9, .88, .86), smoothstep(.62, .9, vnoise(p * .5 + 9.)) * .35);
  col *= .97 + .06 * fbmL(p * 22., px * 22.);
  // panel bed (mortar margin) and grout between tiles
  vec2 c = uGrid * .5; vec2 q = p - c;
  float dPanel;
  { vec2 dd = abs(q) - c; dPanel = length(max(dd, 0.)) + min(max(dd.x, dd.y), 0.); }
  vec2 g = abs(fract(p) - .5);
  float dg = .5 - max(g.x, g.y);                              // distance to nearest joint
  vec3 grout = vec3(.86, .84, .79) * (.88 + .2 * fbmL(p * 30., px * 30.));
  grout *= mix(.72, 1., smoothstep(0., uGap * .5 + .01, uGap * .5 + .012 - dg) );
  vec3 bed = vec3(.85, .825, .775) * (.85 + .25 * fbmL(p * 14., px * 14.));
  float bedW = .09 + .025 * vnoise(p * 7.);
  vec3 under = dPanel < 0. ? grout : bed;
  // a little shadow of the tiles on the mortar bed
  under *= dPanel > 0. ? mix(.7, 1., smoothstep(0., .05, dPanel)) : 1.;
  float wallK = smoothstep(bedW - px, bedW + px, dPanel);
  col = mix(under, col, wallK);
  // drop shadow of the proud panel onto the wall
  vec2 off = -L.xy / max(L.z, .3) * .1;
  vec2 d2 = abs(q - off) - c; float sd = length(max(d2, 0.)) + min(max(d2.x, d2.y), 0.);
  float sh = 1. - smoothstep(-.05, .3, sd);
  col *= 1. - .2 * sh * wallK;
  // light
  float lam = max(dot(n, L), 0.);
  col *= .55 + .52 * lam;
  // big soft falloff of the daylight across the wall + the eave's shadow at the top
  vec2 sv = (frag / uRes - .5);
  col *= 1.06 - .2 * dot(sv, sv) * 2.;
  float eave = smoothstep(.0, .09, frag.y / uRes.y - .02 - .05 * (frag.x / uRes.x) + .012 * sin(frag.x / uRes.x * 40.) );
  col *= mix(vec3(.66, .68, .8), vec3(1.), eave);
  col *= vec3(1.02, 1.0, .96);
  o = vec4(col, 1.);
}`;

// ------------------------------------------------------------------ tiles (instanced)
export const tileVS = /* glsl */ `#version 300 es
in vec2 aCorner;            // -0.5..0.5 (with margin)
in vec4 aTile;              // col, row, rot, unused
in vec4 aSeed;              // four randoms
in vec2 aOff;               // laying offset
uniform vec3 uCam; uniform vec2 uRes; uniform float uFace; uniform vec4 uHi;
out vec2 vLocal; out vec2 vWorld; flat out vec4 vSeed; flat out vec2 vCell; flat out float vHi;
void main() {
  float m = 1.06;
  vec2 l = aCorner * m;                    // local face coords
  float c = cos(aTile.z), s = sin(aTile.z);
  float hi = (abs(aTile.x - uHi.x) < .5 && abs(aTile.y - uHi.y) < .5) ? uHi.z : 0.;
  float face = uFace * (1. + hi * .035);
  vec2 w = aTile.xy + .5 + aOff + mat2(c, s, -s, c) * (l * face);
  vLocal = l; vWorld = w; vSeed = aSeed; vCell = aTile.xy; vHi = hi;
  vec2 sp = (w - uCam.xy) * uCam.z / (uRes * .5);
  gl_Position = vec4(sp.x, -sp.y, 0., 1.);
}`;

export const tileFS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vLocal; in vec2 vWorld; flat in vec4 vSeed; flat in vec2 vCell; flat in float vHi;
uniform sampler2D uPanel; uniform vec2 uGrid; uniform vec2 uTex;
uniform float uPass; uniform vec3 uLight; uniform vec3 uEye;
uniform vec3 uWin, uWinR, uWinU; uniform vec2 uWinSize;
uniform float uPxPerTile; uniform float uTime; uniform vec4 uHi;
out vec4 o;
float uPeel;
${common}
vec2 voro(vec2 x) { vec2 n = floor(x), f = fract(x); float d1 = 8., d2 = 8.;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 g = vec2(i, j); vec2 r = g + hash22(n + g) * .9 - f; float d = dot(r, r); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
  return vec2(sqrt(d1), sqrt(d2)); }
const float RAD = .045;
float bevel(vec2 uv) { float d = sdRound(uv, .5, RAD); float e = clamp(-d / .07, 0., 1.); return 1. - (1. - e) * (1. - e) * (1. - e); }
float H(vec2 uv) {
  float h = .022 * bevel(uv);
  h += dot(vSeed.xy - .5, uv) * .028 + (vSeed.z - .5) * .05 * dot(uv, uv) + (vSeed.w - .5) * .03 * uv.x * uv.y;
  vec2 pu = mat2(.8, .6, -.6, .8) * uv;
  h += uPeel * .0006 * (sin(pu.x * 21. + vSeed.x * 6. + sin(pu.y * 9. + vSeed.y * 5.) * 1.5) + .6 * sin(pu.y * 27. + vSeed.z * 6. + sin(pu.x * 13.) * 1.2));
  return h;
}
void main() {
  vec2 uv = vLocal;
  uPeel = smoothstep(90., 400., uPxPerTile);
  float aa = 1.6 / uPxPerTile;
  float d = sdRound(uv, .5, RAD);
  // corner chips
  float chipSel = hash12(vCell * 3.1 + 7.);
  float chip = 0.;
  if (chipSel < .3) {
    float k = floor(hash12(vCell + 1.7) * 4.);
    vec2 corner = vec2(k == 0. || k == 3. ? -.5 : .5, k < 2. ? -.5 : .5);
    vec2 dv = uv - corner; float ang = atan(dv.y, dv.x);
    float cs = .035 + .075 * hash12(vCell + 9.);
    float cd = length(dv) - cs * (.75 + .5 * vnoise(vec2(ang * 3., vCell.x)));
    chip = 1. - smoothstep(-aa, aa, cd);
    d = max(d, -cd - .0);
    d = mix(d, sdRound(uv, .5, RAD), 1.);   // keep the tile outline; chip shown as biscuit
  }
  float alpha = 1. - smoothstep(-aa, aa * .5, d);
  if (alpha <= 0.) discard;
  // surface normal
  float eps = .003;
  float h0 = H(uv), hx = H(uv + vec2(eps, 0)), hy = H(uv + vec2(0, eps));
  vec3 N = normalize(vec3(-(hx - h0) / eps, -(hy - h0) / eps, 1.));
  float bev = bevel(uv);
  // crazing of the glaze
  float crazeAmt = vSeed.w > .55 ? .6 + .4 * vSeed.x : .0;
  float crack = 0.;
  if (crazeAmt > 0. && uPxPerTile > 160.) {
    float fq = 16.;
    float cellPx = fq / uPxPerTile;
    vec2 cw = uv * fq + vSeed.xy * 17. + .35 * vec2(vnoise(uv * 9. + 3.), vnoise(uv * 9. + 8.));
    vec2 vv = voro(cw);
    crack = (1. - smoothstep(.35 * cellPx, 1.1 * cellPx, vv.y - vv.x)) * crazeAmt * smoothstep(.12, .03, cellPx);
  }
  // pinholes
  vec2 pc = uv * 26. + vSeed.zw * 9.; vec2 pci = floor(pc);
  float ph = hash12(pci + vCell * 1.3);
  float pin = 0.;
  if (ph > .985) { vec2 ctr = pci + .5 + (hash22(pci) - .5) * .5; float r = length(pc - ctr); pin = smoothstep(.25, .1, r) * smoothstep(.12, .03, 1. / uPxPerTile * 26.); N = normalize(N + vec3((pc - ctr) * pin * 1.5, 0.)); }
  vec3 L = normalize(uLight);
  if (uPass < .5) {
    // ---------------- diffuse: the painting seen through the tin glaze
    vec2 mis = (vSeed.yz - .5) * .012;
    vec2 cell = uv;                                   // face maps onto the whole painted cell
    vec2 puv = (vCell + .5 + cell + mis) / uGrid;
    float mag = uPxPerTile / 128.;
    float kz = smoothstep(1.2, 4., mag);
    vec2 tp = puv * uTex;
    puv += kz * (vec2(vnoise(tp * .45), vnoise(tp * .45 + 19.)) - .5) * 1.6 / uTex;
    vec3 tex = texture(uPanel, puv).rgb;
    vec3 glaze = vec3(.969, .945, .875);
    vec3 dens = clamp(1. - tex / glaze, 0., 1.);
    float gran = vnoise(tp * 1.4) * .55 + vnoise(tp * 3.3 + 5.) * .45;
    dens *= mix(1., .78 + .44 * gran, .25 + .75 * kz);
    dens *= .93 + .14 * vSeed.w;                       // firing strength
    vec3 gT = glaze * (1. + (vSeed.xyz - .5) * vec3(.025, .02, .045));
    vec3 col = gT * (1. - dens);
    // thinner glaze on the rounded edge shows the warm body
    col = mix(col * vec3(.96, .9, .84), col, smoothstep(.0, .7, bev));
    // chip: biscuit
    vec3 bisc = vec3(.84, .62, .48) * (.82 + .3 * vnoise(uv * 90.));
    float chipRim = chip * (1. - smoothstep(0., .02, chip - .5));
    col = mix(col, bisc, chip);
    col *= 1. - .07 * crack;
    col = mix(col, vec3(.45, .38, .34), pin * .7);
    float lam = max(dot(N, L), 0.);
    col *= .66 + .42 * lam;
    col *= 1. - mix(.08, .22, uPeel) * (1. - smoothstep(0., .5, bev)) * step(0., dot(N.xy, L.xy) * -1.);
    col += vHi * .06 * vec3(1., .95, .8);
    o = vec4(col, alpha);
  } else {
    // ---------------- glossy glaze: window reflection + glints (additive)
    vec3 P = vec3(vWorld, 0.);
    vec3 V = normalize(uEye - P);
    vec3 R = reflect(-V, N);
    float c = dot(R, uWin);
    float spec = 0.;
    if (c > 0.) {
      vec2 a = vec2(dot(R, uWinR), dot(R, uWinU)) / c;
      vec2 ws = uWinSize;
      float soft = .004 + .5 * aa / max(uEye.z, 1.);
      float box = (1. - smoothstep(ws.x - soft, ws.x + soft, abs(a.x))) * (1. - smoothstep(ws.y - soft, ws.y + soft, abs(a.y)));
      float mul = smoothstep(.003, .003 + soft, abs(a.x));
      spec = box * mul * .26;
      spec += .006 * exp(-dot(a, a) * 4.);                 // the bright room around the window
    }
    float NV = max(dot(N, V), 0.);
    float fres = .6 + 2.4 * pow(1. - NV, 5.);
    spec *= fres;
    vec3 Hh = normalize(L + V);
    spec += pow(max(dot(N, Hh), 0.), 60.) * .08 + pow(max(dot(N, Hh), 0.), 600.) * .5 * uPeel;
    spec *= (1. - chip) * (1. - .75 * crack) * (1. - .7 * pin);
    // tapped tile catches the light: a sweep of shine
    if (vHi > 0.) { float sw = (uv.x + uv.y) * .7 - (uHi.w * 2.4 - 1.2); spec += vHi * (exp(-sw * sw * 30.) * .6 + .07 + .4 * (1. - smoothstep(.2, .8, bev))); }
    spec = min(spec, .5);
    o = vec4(vec3(1., .985, .95) * spec * alpha, 1.);
  }
}`;

// ------------------------------------------------------------------ painted lettering (instanced quads)
export const labelVS = /* glsl */ `#version 300 es
in vec2 aCorner; in vec4 aRect; in vec4 aUV; in float aA;
uniform vec3 uCam; uniform vec2 uRes;
out vec2 vT; out float vA;
void main() {
  vec2 w = aRect.xy + aCorner * aRect.zw;
  vT = aUV.xy + (aCorner + .5) * aUV.zw; vA = aA;
  vec2 sp = (w - uCam.xy) * uCam.z / (uRes * .5);
  gl_Position = vec4(sp.x, -sp.y, 0., 1.);
}`;
export const labelFS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vT; in float vA; uniform sampler2D uAtlas; uniform float uPass; out vec4 o;
void main() {
  if (uPass < .5) { float h = texture(uAtlas, vT + vec2(0., .5)).a; o = vec4(vec3(.965, .94, .87), h * .6 * vA); }
  else { vec4 t = texture(uAtlas, vT); o = vec4(mix(vec3(1.), t.rgb, t.a * vA), 1.); }
}`;
