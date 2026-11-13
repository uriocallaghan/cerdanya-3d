// GLSL for «Maqueta del museu». Every surface shares one lighting model: afternoon sun through three
// tall arched windows (an analytic window "cookie", soft penumbra growing with distance), cool sky fill,
// warm floor bounce, sunbeams integrated along the view ray, ACES tone curve.
export function makeShaders(K) {
  const f = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
  const COMMON = /* glsl */ `
precision highp float;
uniform vec3 uSun; uniform vec3 uCam; uniform float uTime; uniform float uCase; uniform vec2 uRes;
uniform float uBeam; uniform float uExpo; uniform vec3 uCaseMin; uniform vec3 uCaseMax; uniform vec3 uCabMin; uniform vec3 uCabMax;
#define BEAMN ${K.BEAMN}
#define WX ${f(K.WX)}
#define RXE ${f(K.RXE)}
#define RZS ${f(K.RZS)}
#define RZN ${f(K.RZN)}
#define RH ${f(K.RH)}
#define WZ0 ${f(K.WZ0)}
#define WSP ${f(K.WSP)}
#define NW ${f(K.NW)}
#define WHW ${f(K.WHW)}
#define WY0 ${f(K.WY0)}
#define WY1 ${f(K.WY1)}
const vec3 SUNC = vec3(1.0, 0.80, 0.56) * 3.3;
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 h22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vn(vec2 p){ vec2 i = floor(p), q = fract(p); vec2 u = q * q * (3. - 2. * q);
  return mix(mix(h12(i), h12(i + vec2(1., 0.)), u.x), mix(h12(i + vec2(0., 1.)), h12(i + vec2(1., 1.)), u.x), u.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
vec3 toLin(vec3 c){ return pow(c, vec3(2.2)); }

// ---- windows -----------------------------------------------------------------------------------
float winSd(vec2 q){
  float dRect = max(abs(q.x) - WHW, max(WY0 - q.y, q.y - WY1));
  float dArc = max(length(vec2(q.x, q.y - WY1)) - WHW, WY1 - q.y);
  return min(dRect, dArc);
}
float barSd(vec2 q){
  float d = abs(q.x) - 0.045;
  d = min(d, abs(abs(q.x) - WHW * 0.5) - 0.024);
  if (q.y < WY1) d = min(d, abs(fract((q.y - WY0) / 0.4 + 0.5) - 0.5) * 0.4 - 0.022);
  d = min(d, abs(q.y - WY1) - 0.045);
  if (q.y > WY1) { float r = length(vec2(q.x, q.y - WY1)); d = min(d, abs(r - WHW * 0.55) - 0.016); }
  return d;
}
vec2 winLocal(vec2 p){ float k = clamp(floor((p.x - WZ0) / WSP + 0.5), 0., NW - 1.); return vec2(p.x - (WZ0 + k * WSP), p.y); }
float windowT(vec2 p, float soft){ vec2 q = winLocal(p); return (1. - smoothstep(-soft, soft, winSd(q))) * smoothstep(-soft, soft, barSd(q)); }
// light arriving through the windows at P (no occluders)
float winGate(vec3 P){
  float t = (WX - P.x) / uSun.x; if (t < 0.) return 0.;
  vec3 H = P + uSun * t; return windowT(H.zy, 0.003 + t * 0.0032);
}
// the glass case frame (posts and rails) shadows what lies inside it
float caseT(vec3 P){
  if (uCase < 0.01) return 1.;
  if (P.x < uCaseMin.x || P.z < uCaseMin.z || P.x > uCaseMax.x || P.z > uCaseMax.z || P.y > uCaseMax.y) return 1.;
  float tTop = (uCaseMax.y - P.y) / uSun.y, tX = (uCaseMin.x - P.x) / uSun.x, tZ = (uCaseMax.z - P.z) / uSun.z;
  float t = min(tTop, min(tX, tZ)); vec3 E = P + uSun * t; float R = 0.018, s = 0.003 + t * 0.012, bar;
  if (tTop <= min(tX, tZ)) { vec2 d = min(E.xz - uCaseMin.xz, uCaseMax.xz - E.xz); bar = min(d.x, d.y) - R; }
  else { float along = (tX < tZ) ? min(E.z - uCaseMin.z, uCaseMax.z - E.z) : min(E.x - uCaseMin.x, uCaseMax.x - E.x);
         bar = min(along - R, min(E.y - uCaseMin.y - 0.04, uCaseMax.y - E.y - R)); }
  return mix(1., mix(0.05, 0.9, smoothstep(-s, s, bar)), uCase);
}
float boxHit(vec3 ro, vec3 rd, vec3 bmin, vec3 bmax){
  vec3 inv = 1. / rd; vec3 t0 = (bmin - ro) * inv, t1 = (bmax - ro) * inv; vec3 a = min(t0, t1), b = max(t0, t1);
  float tn = max(max(a.x, a.y), a.z), tf = min(min(b.x, b.y), b.z); return tf > max(tn, 0.) ? 1. : 0.;
}
// sun on room surfaces (floor, walls, cabinet): windows + cabinet + glass case shadows
float sunRoom(vec3 P){
  float g = winGate(P); if (g <= 0.) return 0.;
  g *= 1. - boxHit(P + uSun * 0.002, uSun, uCabMin, uCabMax);
  g *= 1. - 0.2 * uCase * boxHit(P + uSun * 0.002, uSun, uCaseMin, uCaseMax);
  return g;
}
vec3 skyCol(float y){ return mix(vec3(4.6, 4.2, 3.6), vec3(2.7, 3.3, 4.4), clamp((y - 1.2) / 3.6, 0., 1.)); }
vec3 ambient(vec3 P, vec3 N){
  float w = clamp(-N.x * 0.5 + 0.5, 0., 1.);
  float up = clamp(N.y * 0.5 + 0.5, 0., 1.);
  float fall = mix(1.0, 0.5, clamp((P.x - WX) / (RXE - WX), 0., 1.));
  vec3 sky = vec3(0.36, 0.40, 0.58) * (0.4 + 0.8 * w) * (0.55 + 0.45 * up);
  vec3 bounce = vec3(0.58, 0.40, 0.25) * (0.3 + 0.7 * (1. - up));
  return (sky + bounce * 0.55) * fall;
}
float ggx(vec3 N, vec3 V, vec3 L, float r){
  vec3 H = normalize(V + L); float a = r * r, a2 = a * a, nh = max(dot(N, H), 0.), d = nh * nh * (a2 - 1.) + 1.;
  float nl = max(dot(N, L), 0.), nv = max(dot(N, V), 1e-3), k = a * 0.5;
  return a2 / (3.14159 * d * d) * nl / (nl * (1. - k) + k) / (nv * (1. - k) + k) * 0.25 * nl;
}
vec3 envRefl(vec3 P, vec3 R, float rough){
  vec3 c = mix(vec3(0.16, 0.11, 0.075), vec3(0.42, 0.36, 0.28), clamp(R.y * 0.5 + 0.5, 0., 1.));
  if (R.x < -0.02) { float t = (WX - P.x) / R.x; vec3 H = P + R * t;
    if (H.y > 0. && H.y < RH) c = mix(c, skyCol(H.y), windowT(H.zy, 0.01 + rough * t * 0.6)); }
  if (R.y < -0.05) { float t = -P.y / R.y; vec3 F = P + R * t; c += vec3(0.9, 0.62, 0.36) * winGate(F) * 0.35; }
  return c;
}
float fres(float c, float f0){ return f0 + (1. - f0) * pow(1. - clamp(c, 0., 1.), 5.); }
vec3 beams(vec3 P){
  vec3 d = P - uCam; float L = length(d); if (uBeam <= 0.) return vec3(0.);
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uTime * 0.0);
  float acc = 0.;
  for (int i = 0; i < BEAMN; i++) { vec3 X = uCam + d * ((float(i) + j) / float(BEAMN)); acc += winGate(X); }
  float cosT = dot(d / max(L, 1e-4), uSun); float phase = 0.35 + 1.6 * pow(max(cosT, 0.), 4.);
  return SUNC * (acc / float(BEAMN)) * min(L, 9.) * uBeam * phase;
}
vec3 finish(vec3 c){
  c *= uExpo;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  c = pow(clamp(c, 0., 1.), vec3(1. / 2.2));
  vec2 uv = gl_FragCoord.xy / uRes; vec2 q = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.);
  c *= mix(0.7, 1.0, smoothstep(1.0, 0.25, length(q) * 1.15));
  c = mix(c, c * vec3(1.03, 1.0, 0.95), 0.6);
  return c + (h12(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.;
}
`;

  const V_STD = /* glsl */ `
precision highp float;
attribute vec3 position; attribute vec3 normal; attribute vec2 uv;
#ifdef KIND
attribute vec4 color;
varying vec4 vK;
#endif
uniform mat4 world; uniform mat4 viewProjection;
varying vec3 vP; varying vec3 vN; varying vec2 vUV;
void main(){ vec4 wp = world * vec4(position, 1.); vP = wp.xyz; vN = normalize(mat3(world) * normal); vUV = uv;
#ifdef KIND
  vK = color;
#endif
  gl_Position = viewProjection * wp; }
`;

  // ---- the plaster relief ----------------------------------------------------------------------
  const F_TERRAIN = COMMON + /* glsl */ `
uniform sampler2D tPaint; uniform sampler2D tMask; uniform sampler2D tLines; uniform sampler2D tNorm;
uniform float uYS; uniform float uLayer; uniform float uDot;
varying vec3 vP; varying vec3 vN; varying vec2 vUV;
// hand-stippled forest: jittered beads of thick paint
vec4 stipple(vec2 q, float dens, float aa){
  vec2 c = floor(q), f = fract(q); float best = 0.; vec2 bump = vec2(0.); float sh = 0.;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 o = vec2(float(i), float(j)); vec2 h = h22(c + o);
    if (h12(c + o + 7.3) > dens * 1.18) continue;
    vec2 ctr = o + 0.22 + 0.56 * h; float r = 0.40 + 0.16 * h.x;
    vec2 dv = f - ctr; float d = length(dv);
    float cov = 1. - smoothstep(r - aa, r + aa, d);
    if (cov > best) { best = cov; bump = dv / r; sh = h.y; }
  }
  return vec4(best, bump, sh);
}
void main(){
  vec4 m = texture2D(tMask, vUV);
  float sd = (m.b * 255. - 128.) / 10.;
  if (sd < 0.) discard;
  vec3 N = normalize(texture2D(tNorm, vUV).xyz * 2. - 1.);
  vec3 alb = toLin(texture2D(tPaint, vUV).rgb);
  vec3 L = texture2D(tLines, vUV).rgb;
  vec3 V = normalize(uCam - vP);
  // paper-fine plaster grain and brush wash
  vec2 mp = vP.xz;
  float gw = fwidth(mp.x) * 900.;
  float grain = mix(vn(mp * 900.) - 0.5, 0., smoothstep(0.4, 1.2, gw));
  alb *= 1. + grain * 0.07 + (fbm(mp * 160.) - 0.5) * 0.06;
  // forest beads
  float dens = m.r;
  if (dens > 0.02) {
    vec2 q = mp / uDot; float aa = fwidth(q.x) * 0.8;
    vec4 st = stipple(q, dens, aa);
    float far = smoothstep(0.22, 0.55, aa);
    float cov = mix(st.x, dens * 0.55, far);
    vec3 tree = toLin(mix(vec3(0.115, 0.31, 0.26), vec3(0.20, 0.42, 0.29), st.w));
    tree = mix(tree, toLin(vec3(0.17, 0.37, 0.28)), far);
    alb = mix(alb, tree, cov);
    vec3 bn = vec3(st.y, 0., -st.z) * 0.95 * st.x * (1. - far);
    N = normalize(N + bn);
  }
  // roads: fine ochre lines
  alb = mix(alb, toLin(vec3(0.80, 0.60, 0.33)), smoothstep(0.15, 0.85, L.g) * 0.9);
  // water: Prussian blue under a varnish
  float water = smoothstep(0.2, 0.75, L.r);
  alb = mix(alb, toLin(vec3(0.10, 0.25, 0.43)), water);
  // lettering in sepia ink
  alb = mix(alb, toLin(vec3(0.24, 0.16, 0.10)), smoothstep(0.2, 0.8, L.b) * 0.88);
  // laminations: faint steps of the cardboard layers under the plaster
  float hl = (vP.y - uYS) / uLayer; float fw = fwidth(hl); float fr = fract(hl);
  float edge = 1. - smoothstep(0., fw * 1.2 + 0.18, fr);
  float lam = (1. - smoothstep(0.18, 0.6, fw));
  alb *= 1. - 0.13 * edge * lam;
  // painted rim: a slightly darker edge where the cut begins
  alb *= mix(0.86, 1., smoothstep(0.3, 2.2, sd));
  float lum = dot(alb, vec3(0.3, 0.59, 0.11)); alb = max(mix(vec3(lum), alb, 1.1), 0.);
  // light
  float sun = winGate(vP) * caseT(vP) * m.g;
  float ndl = dot(N, uSun);
  float wrap = max(0., (ndl + 0.18) / 1.18);
  vec3 col = alb * (SUNC * wrap * sun + ambient(vP, N) * 1.35);
  // varnish on the water: gloss and window reflections
  if (water > 0.01) {
    vec3 Nw = normalize(vec3((vn(mp * 2000.) - 0.5) * 0.04, 1., (vn(mp * 2000. + 9.) - 0.5) * 0.04));
    vec3 R = reflect(-V, Nw); float F = fres(dot(Nw, V), 0.05);
    col += water * (envRefl(vP, R, 0.08) * F * 0.9 + SUNC * ggx(Nw, V, uSun, 0.12) * sun);
  }
  // a whisper of sheen on the paint
  col += SUNC * ggx(N, V, uSun, 0.55) * sun * 0.035;
  col += beams(vP);
  gl_FragColor = vec4(finish(col), 1.);
}
`;

  // ---- plaster section of the cut edges ----------------------------------------------------------
  const F_WALL = COMMON + /* glsl */ `
uniform float uYS; uniform float uLayer; uniform sampler2D tMask; uniform vec4 uCropW;
varying vec3 vP; varying vec3 vN; varying vec2 vUV;
void main(){
  vec3 N = normalize(vN); vec3 V = normalize(uCam - vP);
  float hl = (vP.y - uYS) / uLayer; float fw = fwidth(hl);
  float band = h12(vec2(floor(hl), 3.1));
  vec3 alb = mix(vec3(0.90, 0.87, 0.80), vec3(0.85, 0.81, 0.73), band);
  float line = 1. - smoothstep(0., fw * 1.5 + 0.05, fract(hl));
  alb *= 1. - 0.10 * line * (1. - smoothstep(0.15, 0.5, fw));
  alb *= 0.985 + 0.03 * vn(vec2(vUV.x * 300., vP.y * 3000.));
  // the painted surface wraps over the top edge by a hair
  float top = vUV.y; alb = mix(alb, vec3(0.62, 0.70, 0.45), smoothstep(0.0012, 0.0002, top) * 0.6);
  alb = toLin(alb);
  vec2 cuv = vec2(vP.x / uCropW.x + 0.5, -vP.z / uCropW.y + 0.5);
  float sun = winGate(vP) * caseT(vP) * mix(1., texture2D(tMask, cuv).g, 0.6);
  float ndl = max(dot(N, uSun), 0.);
  vec3 col = alb * (SUNC * ndl * sun + ambient(vP, N) * 1.3);
  col += beams(vP);
  gl_FragColor = vec4(finish(col), 1.);
}
`;

  // ---- plaster slab with the engraved map margin ------------------------------------------------
  const F_SLAB = COMMON + /* glsl */ `
uniform sampler2D tSlab; uniform sampler2D tMask; uniform vec4 uCropW; uniform vec4 uSlab;
varying vec3 vP; varying vec3 vN; varying vec2 vUV;
void main(){
  vec3 N = normalize(vN); vec3 V = normalize(uCam - vP);
  vec3 alb;
  float vis = 1.;
  if (N.y > 0.5) {
    vec2 suv = vec2(vP.x / uSlab.x + 0.5, -vP.z / uSlab.y + 0.5);
    alb = texture2D(tSlab, suv).rgb;
    vec2 cuv = vec2(vP.x / uCropW.x + 0.5, -vP.z / uCropW.y + 0.5);
    if (cuv.x > 0. && cuv.y > 0. && cuv.x < 1. && cuv.y < 1.) vis = texture2D(tMask, cuv).g;
  } else {
    alb = vec3(0.90, 0.88, 0.82) * (0.96 + 0.05 * vn(vP.xz * 400. + vP.y * 800.));
  }
  alb = toLin(alb);
  float sun = winGate(vP) * caseT(vP) * vis;
  float ndl = max(dot(N, uSun), 0.);
  vec3 col = alb * (SUNC * ndl * sun + ambient(vP, N) * 1.25);
  col += SUNC * ggx(N, V, uSun, 0.5) * sun * 0.04;
  col += beams(vP);
  gl_FragColor = vec4(finish(col), 1.);
}
`;

  // ---- walnut (cabinet, case frame) ---------------------------------------------------------------
  // vK = (faceW, faceH, kind, 0): kind 0 cabinet panel face, 1 frame bar, 2 lectern
  const F_WOOD = COMMON + /* glsl */ `
varying vec3 vP; varying vec3 vN; varying vec2 vUV; varying vec4 vK;
#ifdef FADE
uniform float uFade;
#endif
void main(){
#ifdef FADE
  if (h12(floor(gl_FragCoord.xy * 0.5)) > uFade) discard;
#endif
  vec3 N = normalize(vN); vec3 V = normalize(uCam - vP);
  // grain runs along the longest face axis
  vec2 g = vUV; if (vK.y > vK.x) g = g.yx;
  float ring = fbm(vec2(g.x * 3.0, g.y * 46.) + fbm(g * vec2(1.5, 9.)) * 2.2);
  float fine = vn(vec2(g.x * 30., g.y * 700.));
  vec3 alb = mix(vec3(0.20, 0.105, 0.06), vec3(0.34, 0.19, 0.10), smoothstep(0.3, 0.75, ring));
  alb *= 0.9 + 0.2 * fine;
  float rough = 0.28;
  if (vK.z < 0.5 && vK.x > 0.3 && vK.y > 0.3) {
    // raised-and-fielded panels with a moulding, the cabinet maker's way
    vec2 p = vUV, s = vK.xy; float m = 0.075;
    vec2 d2 = min(p, s - p); float dEdge = min(d2.x, d2.y);
    float nP = max(1., floor(s.x / 0.75 + 0.5)); float pw = s.x / nP;
    float dx = abs(fract(p.x / pw) - 0.5) * pw; float inner = min(pw * 0.5 - dx, dEdge) - m;
    float mould = smoothstep(0.012, 0.0, abs(inner)) * 0.5 + smoothstep(0.004, 0.0, abs(inner - 0.02)) * 0.35;
    alb *= 1. - mould * 0.45;
    alb *= mix(0.92, 1., smoothstep(0.0, 0.03, inner));
  }
  if (vK.z > 0.5 && vK.z < 1.5) alb *= 0.85;
  if (vK.z > 2.5 && vK.z < 3.5) { // glazed doors: dark glass over shadowy shelves of specimens
    vec3 R = reflect(-V, N); float F = fres(dot(N, V), 0.05);
    float shelf = step(0.92, fract(vUV.y / 0.4)); vec3 inside = vec3(0.035, 0.028, 0.022) * (1. + 2.5 * shelf);
    inside += vec3(0.05, 0.04, 0.03) * vn(vUV * vec2(14., 3.)) * (1. - shelf);
    vec3 c = inside + envRefl(vP, R, 0.03) * (F + 0.04) + beams(vP);
    gl_FragColor = vec4(finish(c), 1.); return;
  }
  if (vK.z > 3.5) alb = vec3(0.16, 0.07, 0.05) * (0.9 + 0.2 * vn(vUV * 40.));
  alb = toLin(alb * 1.15);
  float sun = sunRoom(vP) * caseT(vP);
  float ndl = max(dot(N, uSun), 0.);
  vec3 col = alb * (SUNC * ndl * sun + ambient(vP, N));
  vec3 R = reflect(-V, N); float F = fres(dot(N, V), 0.045);
  col += envRefl(vP, R, rough) * F * 0.7 + SUNC * ggx(N, V, uSun, rough) * sun * 0.5;
  col += beams(vP);
  gl_FragColor = vec4(finish(col), 1.);
}
`;

  // ---- brass plaque and the paper label card (dynamic textures) ------------------------------------
  const F_PLATE = COMMON + /* glsl */ `
uniform sampler2D tTex; uniform float uMetal;
varying vec3 vP; varying vec3 vN; varying vec2 vUV;
void main(){
  vec3 N = normalize(vN); vec3 V = normalize(uCam - vP);
  vec4 t = texture2D(tTex, vUV);
  vec3 alb = toLin(t.rgb);
  float sun = sunRoom(vP);
  float ndl = max(dot(N, uSun), 0.);
  vec3 col;
  if (uMetal > 0.5) {
    float engr = t.a; float rough = mix(0.22, 0.6, engr);
    vec3 R = reflect(-V, N); vec3 F0 = alb;
    vec3 F = F0 + (1. - F0) * pow(1. - max(dot(N, V), 0.), 5.);
    col = envRefl(vP, R, rough) * F * mix(1.2, 0.3, engr) + alb * (ambient(vP, N) * 1.8 + vec3(0.55, 0.42, 0.24)) * mix(1.0, 0.35, engr) + SUNC * F * ggx(N, V, uSun, rough) * sun;
    col += alb * SUNC * ndl * sun * 0.25;
  } else {
    col = alb * (SUNC * max((ndl + 0.1) / 1.1, 0.) * sun + ambient(vP, N) * 1.1);
  }
  col += beams(vP);
  gl_FragColor = vec4(finish(col), 1.);
}
`;

  // ---- tiny houses and churches ---------------------------------------------------------------------
  const V_HOUSE = /* glsl */ `
precision highp float;
attribute vec3 position; attribute vec3 normal; attribute vec4 color;
uniform mat4 viewProjection;
varying vec3 vP; varying vec3 vN; varying vec4 vC;
void main(){ vP = position; vN = normal; vC = color; gl_Position = viewProjection * vec4(position, 1.); }
`;
  const F_HOUSE = COMMON + /* glsl */ `
uniform sampler2D tMask; uniform vec4 uCropW;
varying vec3 vP; varying vec3 vN; varying vec4 vC;
void main(){
  vec3 N = normalize(vN);
  vec2 cuv = vec2(vP.x / uCropW.x + 0.5, -vP.z / uCropW.y + 0.5);
  float sun = winGate(vP) * caseT(vP) * texture2D(tMask, cuv).g;
  vec3 alb = toLin(vC.rgb);
  float ndl = max(dot(N, uSun), 0.);
  vec3 col = alb * (SUNC * ndl * sun + ambient(vP, N) * 1.3);
  col += beams(vP);
  gl_FragColor = vec4(finish(col), 1.);
}
`;

  // ---- room: floor (herringbone parquet), walls with the windows, ceiling --------------------------
  // vK.z: 0 floor, 1 window wall, 2 plain wall, 3 ceiling
  const F_ROOM = COMMON + /* glsl */ `
varying vec3 vP; varying vec3 vN; varying vec2 vUV; varying vec4 vK;
vec3 outside(vec2 p, vec3 V){
  // what the windows frame: a pale golden afternoon, far blue mountains, poplars
  float y = p.y; vec3 c = skyCol(y);
  float hz = 1.75 + 0.35 * sin(p.x * 0.9 + 1.3) + 0.18 * sin(p.x * 2.3) + 0.08 * sin(p.x * 5.1);
  c = mix(c, vec3(2.3, 2.6, 3.2), smoothstep(hz + 0.02, hz - 0.02, y) * 0.85);
  float tz = 1.25 + 0.4 * fbm(vec2(p.x * 3.0, 1.)) + 0.25 * sin(p.x * 7.);
  c = mix(c, vec3(1.15, 1.45, 0.75), smoothstep(tz + 0.03, tz - 0.03, y) * 0.9);
  return c;
}
void main(){
  vec3 N = normalize(vN); vec3 V = normalize(uCam - vP);
  float kind = vK.z; vec3 col; float sun = sunRoom(vP);
  if (kind < 0.5) {
    // herringbone oak parquet, waxed
    vec2 p = vP.xz; float a = 0.7854; p = mat2(cos(a), -sin(a), sin(a), cos(a)) * p;
    float w = 0.072, n = 6.; vec2 q = p / w; vec2 c = floor(q); float t = mod(c.x + c.y, 2. * n);
    vec2 id; float along, across;
    if (t < n) { id = vec2(c.x - t, c.y); along = q.x - id.x; across = fract(q.y); }
    else { id = vec2(c.x + 0.5, c.y - (t - n)); along = q.y - id.y; across = fract(q.x); }
    float ph = h12(id * 1.3 + 0.7); float fa = clamp(fwidth(q.x) * 1.5, 0., 1.);
    vec3 alb = mix(vec3(0.46, 0.29, 0.15), vec3(0.62, 0.42, 0.22), ph);
    alb *= 0.88 + 0.22 * mix(vn(vec2(along * 1.2 + ph * 40., across * 9.)), 0.5, fa) + 0.06 * mix(vn(vec2(along * 9., across * 40.)), 0.5, smoothstep(0.05, 0.3, fa));
    float gw = 0.035 + fa; float gap = smoothstep(0.0, gw, across) * smoothstep(1.0, 1. - gw, across) * smoothstep(0., gw * 0.6, along) * smoothstep(n, n - gw * 0.6, along);
    alb *= mix(mix(0.55, 1., gap), 0.9, smoothstep(0.2, 0.9, fa));
    alb = toLin(alb);
    vec3 R = reflect(-V, N); float F = fres(dot(N, V), 0.04);
    col = alb * (SUNC * max(N.y * uSun.y, 0.) / max(uSun.y, 0.01) * uSun.y * sun + ambient(vP, N));
    col += envRefl(vP, R, 0.18) * F * 0.8 * gap;
    // soft contact shadow under the cabinet
    vec2 dc = max(abs(vP.xz - (uCabMin.xz + uCabMax.xz) * 0.5) - (uCabMax.xz - uCabMin.xz) * 0.5, 0.);
    col *= mix(0.45, 1., smoothstep(0.0, 0.35, length(dc)));
  } else if (kind < 2.5) {
    // plastered walls above oak wainscot
    float y = vP.y; vec2 wp = vec2(abs(N.x) > 0.5 ? vP.z : vP.x, y);
    vec3 alb = vec3(0.80, 0.77, 0.66) * (0.95 + 0.08 * fbm(wp * 3.));
    if (y < 1.1) { float px = abs(fract(wp.x / 0.9) - 0.5) * 0.9; float inner = min(min(0.45 - px, y - 0.18), 1.02 - y);
      alb = mix(vec3(0.27, 0.15, 0.08), vec3(0.33, 0.19, 0.10), vn(wp * vec2(2., 30.)));
      alb *= 1. - 0.35 * smoothstep(0.012, 0., abs(inner - 0.06)); }
    if (abs(y - 1.1) < 0.035) alb = vec3(0.24, 0.13, 0.07);
    if (y < 0.16) alb = vec3(0.16, 0.09, 0.05);
    if (y > RH - 0.45) alb = mix(alb, vec3(0.86, 0.83, 0.74), 0.6);
    alb = toLin(alb);
    col = alb * (SUNC * max(dot(N, uSun), 0.) * sun + ambient(vP, N) * 0.9);
    if (kind > 0.5 && kind < 1.5) {
      vec2 wl = vec2(vP.z, vP.y); vec2 q = winLocal(wl); float aa = fwidth(vP.y) * 1.5;
      float open = 1. - smoothstep(-aa, aa, winSd(q)); float glaz = smoothstep(-aa, aa, barSd(q));
      // window reveal: a band of light-catching plaster around the opening
      float rev = smoothstep(0.16, 0.0, winSd(q)) * (1. - open);
      col = mix(col, toLin(vec3(0.86, 0.80, 0.66)) * 1.4, rev * 0.8);
      float casing = smoothstep(0.0, aa, winSd(q)) * smoothstep(0.05 + aa, 0.05, winSd(q));
      col = mix(col, toLin(vec3(0.22, 0.15, 0.10)) * 0.9, casing);
      vec3 frame = toLin(vec3(0.30, 0.25, 0.20)) * 0.6;
      col = mix(col, mix(frame, outside(wl, V), glaz), open);
      // glow spilling from the windows onto the plaster
      col += vec3(1.0, 0.85, 0.6) * 0.5 * exp(-max(winSd(q), 0.) * 4.) * (1. - open);
    }
  } else {
    vec3 alb = toLin(vec3(0.70, 0.66, 0.58));
    col = alb * ambient(vP, N) * 0.7;
  }
  col += beams(vP);
  gl_FragColor = vec4(finish(col), 1.);
}
`;

  // ---- glass panes -----------------------------------------------------------------------------------
  const F_GLASS = COMMON + /* glsl */ `
uniform float uFade;
varying vec3 vP; varying vec3 vN; varying vec2 vUV; varying vec4 vK;
void main(){
  vec3 N = normalize(vN); vec3 V = normalize(uCam - vP); if (dot(N, V) < 0.) N = -N;
  float F = fres(dot(N, V), 0.045);
  vec3 R = reflect(-V, N);
  vec3 refl = envRefl(vP, R, 0.01);
  // bevelled edges catch the light
  vec2 d2 = min(vUV, vK.xy - vUV); float e = min(d2.x, d2.y);
  float edge = smoothstep(0.006, 0.0, e);
  float topP = step(0.9, abs(N.y));
  vec3 c = refl * F * mix(0.5, 0.22, topP) + vec3(1.0, 0.85, 0.6) * edge * (0.25 + 1.5 * winGate(vP));
  float a = clamp(0.03 + F * 0.25 + edge * 0.5, 0., 1.);
  c += vec3(0.06, 0.08, 0.07) * 0.2; // faint green of old glass
  vec3 o = finish(c * 1.2);
  gl_FragColor = vec4(o * uFade, a * uFade);
}
`;

  // ---- paper flags on pins ----------------------------------------------------------------------------
  const V_FLAG = /* glsl */ `
precision highp float;
attribute vec3 position; attribute vec2 uv; attribute vec2 uv2; attribute vec4 color; attribute float vis;
uniform mat4 viewProjection; uniform vec3 uCam; uniform vec3 uRight; uniform vec3 uUp; uniform vec3 uFlag;
varying vec2 vC; varying vec4 vRect; varying float vAsp; varying float vVis; varying float vPeak; varying vec3 vP;
void main(){
  float d = distance(uCam, position);
  float u = clamp(d * uFlag.x, uFlag.y, uFlag.z);
  float asp = uv2.x; float W = 0.12 + asp, H = 2.9;
  vec3 p = position + uRight * (uv.x * W * u) + uUp * (uv.y * H * u);
  vC = vec2(uv.x * W, uv.y * H); vRect = color; vAsp = asp; vVis = vis; vPeak = uv2.y; vP = p;
  gl_Position = viewProjection * vec4(p, 1.);
  gl_Position.z -= 0.0015 * gl_Position.w;
}
`;
  const F_FLAG = COMMON + /* glsl */ `
uniform sampler2D tFlags;
varying vec2 vC; varying vec4 vRect; varying float vAsp; varying float vVis; varying float vPeak; varying vec3 vP;
void main(){
  if (vVis < 0.01) discard;
  vec2 c = vC; float aa = fwidth(c.y) * 1.2;
  vec4 o = vec4(0.);
  // flag paper
  if (c.y > 1.85 && c.x > 0.07) {
    vec2 l = vec2((c.x - 0.07) / vAsp, (2.85 - c.y) / 1.0);
    if (l.x < 1. && l.y > 0. && l.y < 1.) { vec4 t = texture2D(tFlags, vRect.xy + l * vRect.zw); o = vec4(toLin(t.rgb) * (0.95 + 0.07 * vn(l * vec2(vAsp * 26., 30.)) + 0.05 * l.y), t.a); }
  }
  // the pin
  float pin = 1. - smoothstep(0.022 - aa, 0.022 + aa, abs(c.x - 0.06));
  pin *= step(c.y, 2.86);
  vec3 pinC = toLin(vec3(0.62, 0.58, 0.52)) * (0.8 + 0.4 * smoothstep(0.06, 0.04, c.x));
  o = mix(o, vec4(pinC, 1.), pin * (1. - o.a * 0.0));
  // bead head
  vec2 hd = c - vec2(0.06, 2.88); float hr = length(hd);
  float head = 1. - smoothstep(0.1 - aa, 0.1 + aa, hr);
  vec3 headC = vPeak > 0.5 ? vec3(0.13, 0.25, 0.55) : vec3(0.72, 0.10, 0.08);
  headC = toLin(headC) * (0.75 + 0.9 * smoothstep(0.08, 0.0, length(hd - vec2(-0.03, 0.03))));
  o = mix(o, vec4(headC, 1.), head);
  if (o.a < 0.01) discard;
  float sun = winGate(vP) * caseT(vP);
  vec3 col = o.rgb * (0.9 + 0.3 * sun);
  gl_FragColor = vec4(finish(col), o.a * vVis);
}
`;

  // ---- dust motes in the sunbeams ---------------------------------------------------------------------
  const V_MOTE = /* glsl */ `
precision highp float;
attribute vec3 position; attribute vec2 uv; attribute vec4 color;
uniform mat4 viewProjection; uniform vec3 uCam; uniform vec3 uRight; uniform vec3 uUp; uniform float uTime; uniform vec3 uSun;
varying vec2 vC; varying float vB;
#define WX ${f(K.WX)}
#define WZ0 ${f(K.WZ0)}
#define WSP ${f(K.WSP)}
#define NW ${f(K.NW)}
#define WHW ${f(K.WHW)}
#define WY0 ${f(K.WY0)}
#define WY1 ${f(K.WY1)}
float winSd(vec2 q){ float dRect = max(abs(q.x) - WHW, max(WY0 - q.y, q.y - WY1)); float dArc = max(length(vec2(q.x, q.y - WY1)) - WHW, WY1 - q.y); return min(dRect, dArc); }
void main(){
  vec4 s = color; float t = uTime * (0.05 + 0.05 * s.w);
  vec3 p = position + vec3(sin(t * 1.3 + s.x * 40.) * 0.25 + t * 0.06, sin(t * 0.7 + s.y * 30.) * 0.18 - fract(t * 0.03 + s.z) * 0.2, cos(t * 1.1 + s.z * 50.) * 0.25);
  float tt = (WX - p.x) / uSun.x; vec3 H = p + uSun * tt;
  float k = clamp(floor((H.z - WZ0) / WSP + 0.5), 0., NW - 1.);
  float inB = smoothstep(0.05, -0.05, winSd(vec2(H.z - (WZ0 + k * WSP), H.y)));
  float d = distance(uCam, p);
  float sz = max(0.0022 + 0.003 * s.x, d * 0.0016);
  vB = inB * (0.55 + 0.45 * sin(uTime * (1.5 + s.y * 2.) + s.x * 20.)) * clamp(0.0035 / sz, 0.15, 1.) * smoothstep(0.15, 0.6, d);
  vC = uv * 2. - 1.;
  vec3 q = p + (uRight * vC.x + uUp * vC.y) * sz;
  gl_Position = viewProjection * vec4(q, 1.);
}
`;
  const F_MOTE = /* glsl */ `
precision highp float;
varying vec2 vC; varying float vB;
void main(){ float r = length(vC); float a = smoothstep(1., 0.0, r); a *= a; if (vB * a < 0.003) discard; gl_FragColor = vec4(vec3(1.0, 0.86, 0.62) * a * vB * 0.9, 0.); }
`;
  return { V_STD, F_TERRAIN, F_WALL, F_SLAB, F_WOOD, F_PLATE, V_HOUSE, F_HOUSE, F_ROOM, F_GLASS, V_FLAG, F_FLAG, V_MOTE, F_MOTE };
}
