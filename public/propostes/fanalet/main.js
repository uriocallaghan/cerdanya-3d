// Fanalet — a revolving paper lantern projecting the Cerdanya onto the walls of an attic at night.
// Raw WebGL2. One static cube shadow map from the candle; every lit fragment in the room looks up
// the lantern paper analytically (ray from the flame -> cylinder -> painted texture), blurred with
// distance. Labels are cut into the paper; tapping them is resolved by projecting the same rays.
import { paintLantern, TEX_W, TEX_H } from './paint.js';
import { buildRoom, buildLantern, ROOM, WIN, LANT, M } from './scene.js';

const cv = document.getElementById('gl');
const gl = cv.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
const $ = (id) => document.getElementById(id);
if (!gl) { $('fallback').hidden = false; throw new Error('no webgl2'); }
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- shaders
const COMMON = `#version 300 es
precision highp float;
precision highp samplerCube;
uniform vec3 uCandle; uniform float uTheta, uFlick, uDay, uGain, uIntro, uTime;
uniform sampler2D uTrans; uniform samplerCube uShadow;
uniform vec3 uCam;
const float LR = ${LANT.r.toFixed(3)}, LH = ${LANT.h.toFixed(3)};
const float TAU = 6.2831853;
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ return 0.5*vnoise(p)+0.25*vnoise(p*2.07+3.1)+0.125*vnoise(p*4.3+7.7); }
vec3 candleCol(){ return mix(vec3(1.0,0.74,0.48), vec3(1.0,0.86,0.64), clamp((uFlick-0.86)*5.,0.,1.)); }
`;

const ROOM_VS = `#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aUV; layout(location=3) in float aM;
uniform mat4 uVP;
out vec3 vP; out vec3 vN; out vec2 vUV; flat out int vM;
void main(){ vP=aP; vN=aN; vUV=aUV; vM=int(aM+0.5); gl_Position = uVP*vec4(aP,1.); }`;

// Transmission of the lantern along direction d (from the flame), with blur level lod.
const LANTERN_FN = `
vec3 capTop(vec2 q){
  float r = length(q), a = atan(q.x, -q.y) - uTheta;
  if (r < 0.028) return vec3(0.45, 0.38, 0.3);
  // tiny star holes pierced in the cap
  float s1 = fract(a/TAU*9.), s2 = fract(a/TAU*14.+0.25);
  float h1 = smoothstep(0.0028, 0.0012, length(vec2((s1-0.5)*r*TAU/9., r-0.09)));
  float h2 = smoothstep(0.0024, 0.001, length(vec2((s2-0.5)*r*TAU/14., r-0.15)));
  return vec3(0.008,0.007,0.006) + vec3(1.0,0.92,0.75)*max(h1,h2);
}
vec3 capBottom(vec2 q){
  float r = length(q), a = atan(q.x, -q.y) - uTheta;
  if (r < 0.02) return vec3(0.02);
  // dark card base pierced with a ring of little flowers, and a thin green tissue ring
  float sa = fract(a/TAU*12.);
  vec2 fp = vec2((sa-0.5)*r*TAU/12., r-0.14);
  float pet = abs(cos(atan(fp.y, fp.x)*2.5));
  float fl = smoothstep(0.0075, 0.005, length(fp)*(1.2-0.4*pet));
  float ring = smoothstep(0.006, 0.003, abs(r-0.075));
  return vec3(0.01) + vec3(1.0,0.95,0.8)*fl;
}
vec3 lanternT(vec3 d, float lod){
  float hor = max(length(d.xz), 1e-4);
  float y = d.y / hor * LR;
  if (abs(y) < LH*0.5) {
    float b = atan(d.x, -d.z);
    vec2 uv = vec2(fract((b - uTheta)/TAU), 0.5 - y/LH);
    // soft penumbra: four taps on a rotated grid at a finer mip (smoother than one coarse mip)
    float bt = exp2(lod) * 0.55;
    vec2 px = vec2(1./${TEX_W}., 1./${TEX_H}.) * bt;
    float l2 = max(lod - 1.2, 0.);
    vec3 acc = textureLod(uTrans, uv + px*vec2( 0.8, 0.3), l2).rgb + textureLod(uTrans, uv + px*vec2(-0.3, 0.8), l2).rgb
             + textureLod(uTrans, uv + px*vec2(-0.8,-0.3), l2).rgb + textureLod(uTrans, uv + px*vec2( 0.3,-0.8), l2).rgb;
    return pow(acc*0.25, vec3(2.3));
  }
  float t = (LH*0.5) / abs(d.y);
  vec2 q = d.xz * t;
  return d.y > 0. ? capTop(q) : capBottom(q);
}
float unpackD(vec4 c){ return (c.r + c.g/255.) * 12.; }
float shadowVis(vec3 P, vec3 N){
  vec3 L = P - uCandle; float dist = length(L);
  vec3 Ln = L/dist;
  vec3 t1 = normalize(cross(Ln, abs(Ln.y) < 0.9 ? vec3(0,1,0) : vec3(1,0,0))), t2 = cross(Ln, t1);
  float bias = 0.04 + 0.02*dist;
  float r = 0.012;
  float s = 0.;
  s += step(dist, unpackD(texture(uShadow, Ln + (t1*0.7+t2*0.3)*r)) + bias);
  s += step(dist, unpackD(texture(uShadow, Ln + (-t1*0.3+t2*0.7)*r)) + bias);
  s += step(dist, unpackD(texture(uShadow, Ln + (-t1*0.7-t2*0.3)*r)) + bias);
  s += step(dist, unpackD(texture(uShadow, Ln + (t1*0.3-t2*0.7)*r)) + bias);
  return s*0.25;
}`;

const ROOM_FS = COMMON + `
in vec3 vP; in vec3 vN; in vec2 vUV; flat in int vM;
uniform float uBlur, uExposure;
uniform vec3 uMoonDir;
out vec4 o;
${LANTERN_FN}
vec3 plaster(vec3 p, vec3 n){
  vec2 q = abs(n.x) > 0.5 ? p.zy : (abs(n.z) > 0.5 ? p.xy : p.xz);
  float m = fbm(q*2.3), f = fbm(q*14.);
  vec3 c = mix(vec3(0.76,0.73,0.68), vec3(0.88,0.86,0.80), m);
  c *= 0.93 + 0.07*f;
  // the stones under the lime wash, faintly
  vec2 s = q*vec2(2.6,3.4); s.x += floor(s.y)*0.5;
  vec2 g = abs(fract(s)-0.5);
  c *= 1. - 0.05*smoothstep(0.42, 0.5, max(g.x, g.y*1.15))*smoothstep(0.3,0.7,fbm(q*3.));
  return c;
}
vec3 woodGrain(vec2 q, float id, vec3 base){
  float h = hash(vec2(id, 3.1));
  vec3 c = base * (0.82 + 0.3*h);
  float gr = fbm(vec2(q.x*1.2, q.y*28.) + id*7.);
  c *= 0.82 + 0.3*gr;
  c *= 0.92 + 0.08*sin(q.y*90. + gr*9.);
  return c;
}
vec3 floorCol(vec3 p){
  float w = 0.17; float row = floor(p.z / w);
  float x = p.x + hash(vec2(row, 1.)) * 3.;
  float seg = floor(x / 1.9);
  vec3 c = woodGrain(vec2(x, p.z), row*13. + seg, vec3(0.50,0.34,0.20));
  float e = min(fract(p.z/w), 1.-fract(p.z/w))*w;
  c *= mix(0.45, 1., smoothstep(0.0, 0.006, e));
  float ex = min(fract(x/1.9), 1.-fract(x/1.9))*1.9;
  c *= mix(0.55, 1., smoothstep(0.0, 0.005, ex));
  // a striped woollen rug beside the bed, fringed
  vec2 rq = p.xz - vec2(-0.05, 1.55);
  if (abs(rq.x) < 0.55 && abs(rq.y) < 0.95) {
    float sy = rq.y * 9.;
    float band = floor(sy), fb = fract(sy);
    float hb = hash(vec2(band, 2.));
    vec3 rc = mod(band, 2.) == 0. ? vec3(0.84,0.78,0.64) : hb < 0.4 ? vec3(0.60,0.20,0.14) : hb < 0.7 ? vec3(0.30,0.40,0.52) : vec3(0.76,0.55,0.26);
    rc *= 0.85 + 0.15*step(0.5, fract(rq.x*60. + step(0.5, fract(rq.y*30.))*0.5));
    float edge = smoothstep(0.55, 0.53, abs(rq.x));
    c = mix(c, rc*0.75, edge);
  } else if (abs(rq.x) < 0.5 && abs(rq.y) < 1.03) {
    c = mix(c, vec3(0.8,0.75,0.62)*0.7, step(0.5, fract(rq.x*70.)));
  }
  return c;
}
vec3 quilt(vec2 q){
  vec2 cell = floor(q / 0.19);
  vec2 f = fract(q / 0.19);
  float h = hash(cell + 11.);
  vec3 c = h < 0.2 ? vec3(0.66,0.20,0.15) : h < 0.4 ? vec3(0.86,0.66,0.30) : h < 0.6 ? vec3(0.42,0.56,0.36) : h < 0.8 ? vec3(0.26,0.34,0.56) : vec3(0.88,0.82,0.68);
  float h2 = hash(cell + 3.7);
  if (h2 < 0.33) c *= 0.85 + 0.15*step(0.5, fract((f.x+f.y)*5.));
  else if (h2 < 0.66) { vec2 g = fract(f*4.)-0.5; c = mix(c, vec3(0.95,0.9,0.8), 0.6*step(length(g), 0.14)); }
  // stitches
  vec2 e = min(f, 1.-f);
  c *= 1. - 0.35*step(min(e.x, e.y), 0.03)*step(0.5, fract((f.x+f.y)*14.));
  c *= 0.9 + 0.1*fbm(q*40.);
  return c;
}
vec3 skyOutside(vec3 p){
  // world-locked view through the window: night sky, a moonlit ridge with snow
  vec3 dir = normalize(p - uCam);
  float el = dir.y, az = atan(dir.x, -dir.z);
  vec3 night = mix(vec3(0.015,0.025,0.075), vec3(0.06,0.09,0.18), smoothstep(0.25, -0.02, el));
  vec2 sc = floor(vec2(az, el)*260.);
  float st = step(0.975, hash(sc));
  night += vec3(0.8,0.85,1.0)*st*(0.4+0.6*sin(uTime*2.+hash(sc+1.)*30.)*0.5+0.3);
  float ridge = -0.035 + 0.06*fbm(vec2(az*9., 1.)) + 0.04*smoothstep(0.12,0.,abs(az+0.02));
  float m = smoothstep(ridge, ridge-0.003, el);
  float snow = smoothstep(ridge-0.012, ridge-0.002, el)*step(-0.005, ridge);
  vec3 mtn = mix(vec3(0.02,0.035,0.07), vec3(0.30,0.36,0.52), snow);
  float vill = step(0.93, hash(floor(vec2(az*400., el*400.))))*smoothstep(-0.032,-0.04,el)*smoothstep(-0.06,-0.045,el);
  vec3 nightC = mix(night, mtn, m) + vec3(1.,0.7,0.3)*vill*m*1.2;
  float md = length(vec2(az-0.07, el-0.115));
  nightC += vec3(0.95,0.93,0.82)*smoothstep(0.016, 0.013, md)*1.6*(1.-m);
  nightC += vec3(0.20,0.24,0.40)*exp(-md*14.)*0.6*(1.-m);
  vec3 day = mix(vec3(0.70,0.84,0.95), vec3(0.28,0.56,0.90), clamp(el*4., 0., 1.));
  float cl = smoothstep(0.5, 0.72, fbm(vec2(az*6., el*9.) + 2.)) * smoothstep(-0.02, 0.06, el);
  day = mix(day, vec3(1.0,0.98,0.94), cl);
  vec3 dmtn = mix(vec3(0.30,0.52,0.28), vec3(0.95,0.97,1.0), snow);
  day = mix(day, dmtn, m);
  return mix(nightC, day*1.3, uDay);
}
// light coming in through the window along direction m (moon or sun)
float rectSoft(vec2 q, vec2 lo, vec2 hi, float e){
  vec2 a = smoothstep(lo - e, lo + e, q) * (1. - smoothstep(hi - e, hi + e, q));
  return a.x * a.y;
}
float throughWindow(vec3 P, vec3 m){
  if (m.z <= 0.01) return 0.;
  float t = (P.z - (${WIN.z.toFixed(3)})) / m.z;
  if (t < 0.) return 1.;
  vec3 q = P - m*t;
  float e = 0.004 + 0.012*t;   // penumbra grows with distance from the window
  vec2 lo = vec2(${WIN.x0.toFixed(3)}, ${WIN.y0.toFixed(3)}), hi = vec2(${WIN.x1.toFixed(3)}, ${WIN.y1.toFixed(3)});
  float tin = rectSoft(q.xy, lo, hi, e);
  vec3 q2 = q - m*((${(WIN.depth - 0.05).toFixed(3)})/m.z);
  float tout = rectSoft(q2.xy, lo, hi, e);
  float bars = smoothstep(0.022 - e, 0.022 + e, abs(q2.x - (${WIN.mx.toFixed(3)}))) * smoothstep(0.02 - e, 0.02 + e, abs(q2.y - (${WIN.my.toFixed(3)})));
  return tin*tout*bars;
}
void main(){
  vec3 N = normalize(vN);
  vec3 P = vP;
  if (vM == ${M.SKY}) {
    vec3 c = skyOutside(P);
    c = 1. - exp(-c*1.2);
    o = vec4(pow(c, vec3(1./2.2)), 1.); return;
  }
  vec3 alb;
  if (vM == ${M.PLASTER}) alb = plaster(P, N);
  else if (vM == ${M.FLOOR}) alb = floorCol(P);
  else if (vM == ${M.CEIL}) { float row = floor(P.x/0.21); alb = woodGrain(vec2(P.z, P.x), row, vec3(0.36,0.25,0.16)); alb *= mix(0.5,1.,smoothstep(0.,0.008,min(fract(P.x/0.21),1.-fract(P.x/0.21))*0.21)); }
  else if (vM == ${M.DARKWOOD}) alb = woodGrain(vec2(vUV.x+vUV.y*0.3, vUV.y + P.y), 4., vec3(0.30,0.20,0.13));
  else if (vM == ${M.WOOD}) alb = woodGrain(vec2(vUV.x, vUV.y), 9., vec3(0.56,0.38,0.22));
  else if (vM == ${M.QUILT}) alb = quilt(vUV);
  else if (vM == ${M.LINEN}) alb = vec3(0.88,0.85,0.78)*(0.94+0.06*fbm(P.xz*30.));
  else if (vM == ${M.CAT}) {
    float s = sin(P.x*90. + fbm(P.xz*20.)*4.);
    alb = mix(vec3(0.86,0.52,0.24), vec3(0.62,0.32,0.14), smoothstep(0.2, 0.9, s));
    alb = mix(alb, vec3(0.95,0.88,0.76), smoothstep(-0.2, -0.75, N.y));
  }
  else if (vM == ${M.CLAY}) alb = vec3(0.66,0.36,0.22)*(0.9+0.1*fbm(P.xy*30.));
  else if (vM == ${M.BOOK}) { float h = hash(floor(P.yy*60.)); alb = h < 0.5 ? vec3(0.45,0.16,0.12) : vec3(0.22,0.30,0.42); }
  else if (vM == ${M.IRON}) alb = vec3(0.12);
  else if (vM == ${M.WOOL}) alb = vec3(0.80,0.74,0.62)*(0.85+0.15*step(0.5,fract(P.x*30.)));
  else alb = vec3(0.5);

  // --- the lantern's projection ---
  vec3 L = uCandle - P; float dist = length(L); vec3 Ld = L/dist;
  float ndl = max(dot(N, Ld), 0.);
  float lod = clamp(log2(1. + dist*uBlur) + 0.3, 0., 7.);
  vec3 T = lanternT(-Ld, lod);
  float vis = ndl > 0. ? shadowVis(P, N) : 0.;
  vec3 Lc = candleCol() * uFlick * uIntro;
  vec3 proj = Lc * T * uGain * ndl * vis / (0.08 + dist*dist*0.62);

  // --- soft ambient: warm bounce from the glowing room, cool moon fill ---
  vec3 rp = vec3(min(P.x-(${ROOM.x0.toFixed(2)}), (${ROOM.x1.toFixed(2)})-P.x), min(P.y, (${ROOM.h.toFixed(2)})-P.y), min(P.z-(${ROOM.z0.toFixed(2)}), (${ROOM.z1.toFixed(2)})-P.z));
  float a1 = min(rp.x, min(rp.y, rp.z)), a3 = max(rp.x, max(rp.y, rp.z)), a2 = rp.x+rp.y+rp.z-a1-a3;
  float ao = 1. - 0.45*(1.-smoothstep(0., 0.5, a1))*(1.-smoothstep(0., 0.5, a2));
  if (P.y < 0.02) ao *= 0.6 + 0.4*smoothstep(0.0, 0.25, length(max(abs(P.xz - vec2(-1.28, 1.96)) - vec2(0.6, 1.05), 0.)));
  vec3 bounce = Lc * vec3(0.012, 0.008, 0.005) * (0.75 + 0.25*N.y) * (1.1 - 0.12*dist);
  vec3 moon = vec3(0.07, 0.10, 0.24) * (0.6 + 0.4*max(N.y, 0.)) * 0.16;
  float mw = throughWindow(P, uMoonDir) * max(dot(N, -uMoonDir), 0.);
  moon += vec3(0.16, 0.30, 0.85) * mw * 2.2;
  // --- daylight: the room lamp on and the sun through the window ---
  vec3 sunDir = normalize(vec3(0.35, -0.62, 0.72));
  float sw = throughWindow(P, sunDir) * max(dot(N, -sunDir), 0.);
  vec3 day = (vec3(0.92,0.80,0.62)*(0.55 + 0.35*N.y) * ao + vec3(1.0,0.86,0.62)*sw*1.6
             + vec3(1.0,0.82,0.55)*0.6*max(dot(N, Ld),0.)/(0.5+dist*dist*0.2)) * uDay;
  vec3 E = proj*(1.-0.92*uDay) + (bounce*ao + moon*ao)*(1.-uDay) + day*1.15;
  vec3 c = alb * E;
  // warm haze: light scattered by the air between the eye and this surface (point-light in-scattering, analytic)
  vec3 Vr = P - uCam; float tf = length(Vr); vec3 rd = Vr/tf;
  vec3 oc = uCandle - uCam; float tc = dot(oc, rd); float hh = max(length(oc - rd*tc), 0.06);
  float insc = (atan((tf - tc)/hh) + atan(tc/hh))/hh;
  c += Lc*vec3(1.0,0.62,0.30)*insc*0.022*(1.-uDay);
  // a whisper of the flame's glow in the air near the lantern (seen against far walls)
  c = 1. - exp(-c * uExposure);
  c = pow(c, vec3(0.92, 0.96, 1.04));
  c = mix(c, c*c*(3.-2.*c), 0.55*(1.-uDay));
  o = vec4(pow(c, vec3(1./2.2)), 1.);
}`;

const LANT_VS = `#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aUV; layout(location=3) in float aM;
uniform mat4 uVP; uniform float uTheta; uniform vec3 uLPos;
out vec3 vP; out vec3 vL; out vec3 vN; flat out int vM;
void main(){
  float c = cos(uTheta), s = sin(uTheta);
  vec3 p = vec3(aP.x*c - aP.z*s, aP.y, aP.z*c + aP.x*s);
  vec3 n = vec3(aN.x*c - aN.z*s, aN.y, aN.z*c + aN.x*s);
  vL = aP; vN = n; vM = int(aM+0.5);
  vP = p + uLPos;
  gl_Position = uVP*vec4(vP,1.);
}`;

const LANT_FS = COMMON + `
in vec3 vP; in vec3 vL; in vec3 vN; flat in int vM;
uniform float uExposure; uniform vec3 uLPos;
out vec4 o;
${LANTERN_FN}
void main(){
  vec3 N = normalize(vN);
  vec3 V = normalize(uCam - vP);
  vec3 Lc = candleCol() * uFlick * uIntro;
  vec3 c;
  vec3 dayL = vec3(1.0,0.92,0.80)*(0.55 + 0.45*max(dot(N, normalize(vec3(-0.4,0.6,0.7))),0.)) + vec3(0.25,0.22,0.2);
  if (vM == ${M.PAPER}) {
    if (dot(N, V) < 0.) discard;
    float a = atan(vL.x, -vL.z);
    float u = a / TAU; u = fract(u);
    vec2 uv = vec2(u, 0.5 - vL.y/LH);
    // continuous derivatives across the seam
    float ua = a / TAU, ub = fract(ua);
    float dxa = dFdx(ua), dxb = dFdx(ub), dya = dFdy(ua), dyb = dFdy(ub);
    vec2 dx = vec2(abs(dxa) < abs(dxb) ? dxa : dxb, dFdx(uv.y)), dy = vec2(abs(dya) < abs(dyb) ? dya : dyb, dFdy(uv.y));
    vec3 T = pow(textureGrad(uTrans, uv, dx, dy).rgb, vec3(1.5));
    // seen in daylight from outside, the lantern-maker's lettering reads the right way round
    vec3 T0 = uDay > 0.001 ? textureGrad(uTrans, vec2(1.-uv.x, uv.y), -dx, -dy).rgb : T;
    // paper fibres
    float fib = fbm(vec2(u*900., uv.y*320.));
    vec3 fl = uCandle - uLPos; // flame offset in world (jitter)
    vec3 toP = vP - uCandle;
    float d2 = dot(toP, toP);
    float I = (LR*LR) / d2;
    float lobe = pow(max(dot(normalize(toP), V), 0.), 6.);
    vec3 emit = Lc * T * (I*1.0 + lobe*1.1) * (0.9 + 0.2*fib) * 1.25;
    // the bright smudge of the flame seen through the paper
    emit += Lc * vec3(1.0,0.7,0.35) * pow(max(dot(normalize(toP), V),0.), 40.) * 0.9 * (0.4 + 0.6*dot(T, vec3(0.33)));
    // day: the painting seen in reflected light (cut card is black, tissue pastel, holes dark)
    float lum = dot(T0, vec3(0.3,0.5,0.2));
    vec3 alb = mix(vec3(0.10,0.075,0.06), mix(vec3(0.97,0.93,0.84), pow(T0, vec3(1.25)), 0.86), smoothstep(0.035, 0.12, lum));
    alb = mix(alb, vec3(0.12,0.09,0.07), smoothstep(0.93, 0.995, min(T0.r, min(T0.g, T0.b))));
    alb *= 0.92 + 0.12*fib;
    c = mix(emit, alb*dayL, uDay);
  } else if (vM == ${M.LBOTTOM}) {
    vec2 q = vL.xz; float r = length(q);
    vec3 T = capBottom(vec2(q.x, q.y));
    c = mix(Lc*T*1.4, (0.3+0.7*T)*dayL*0.8, uDay);
  } else if (vM == ${M.CAP}) {
    vec2 q = vL.xz; float a = atan(q.x, -q.y);
    float holes = step(0.6, sin(a*20.))*step(abs(vL.y - LH*0.5 - 0.06), 0.012);
    vec3 w = vec3(0.16,0.10,0.06);
    c = mix(w*Lc*0.06 + Lc*holes*vec3(1.,0.85,0.6), w*dayL*1.4, uDay);
  } else if (vM == ${M.TASSEL}) {
    vec3 alb = vec3(0.62,0.12,0.10);
    c = mix(alb*Lc*0.14 + alb*vec3(0.02,0.03,0.06), alb*dayL, uDay);
  } else {
    vec3 alb = vec3(0.32,0.20,0.12);
    float rim = pow(1. - abs(dot(N, V)), 2.);
    c = mix(alb*Lc*(0.08 + 0.25*rim), alb*dayL*1.2, uDay);
  }
  c = 1. - exp(-c * uExposure);
  o = vec4(pow(c, vec3(1./2.2)), 1.);
}`;

// glow around the lantern + motes of dust drifting in its light
const HALO_VS = `#version 300 es
layout(location=0) in vec2 aQ;
uniform mat4 uVP; uniform vec3 uCenter, uRight, uUp; uniform float uSize;
out vec2 vQ;
void main(){ vQ = aQ; vec3 p = uCenter + (uRight*aQ.x + uUp*aQ.y)*uSize; gl_Position = uVP*vec4(p,1.); }`;
const HALO_FS = `#version 300 es
precision highp float;
in vec2 vQ; uniform float uAmt; uniform vec3 uCol;
out vec4 o;
void main(){ float r = length(vQ); float g = exp(-r*r*5.)*0.55 + exp(-r*r*28.)*0.5; o = vec4(uCol*g*uAmt, 1.); }`;

const MOTE_VS = COMMON + `
layout(location=0) in vec3 aS;
uniform mat4 uVP; uniform float uPx;
out vec3 vC;
${LANTERN_FN}
void main(){
  vec3 p = vec3(-2.3, 0.15, -2.5) + aS*vec3(4.4, 2.4, 4.8);
  p += vec3(sin(uTime*0.11 + aS.y*40.), sin(uTime*0.07 + aS.z*30.)*0.6 + uTime*0.012, cos(uTime*0.09 + aS.x*50.))*0.18;
  p.y = 0.15 + mod(p.y - 0.15, 2.4);
  vec3 L = p - uCandle; float d = length(L);
  vec3 T = lanternT(L/d, 2.5);
  float tw = 0.6 + 0.4*sin(uTime*1.3 + aS.x*90.);
  vC = candleCol()*uFlick*uIntro*T*tw*0.10/(0.05 + d*d) * (1.-uDay);
  vec4 cp = uVP*vec4(p,1.);
  gl_Position = cp;
  gl_PointSize = clamp(uPx*0.018/cp.w, 1.5, 5.);
}`;
const MOTE_FS = `#version 300 es
precision mediump float;
in vec3 vC; out vec4 o;
void main(){ vec2 q = gl_PointCoord*2.-1.; float a = max(0., 1.-dot(q,q)); o = vec4(vC*a*a, 1.); }`;
const SHADOW_VS = `#version 300 es
layout(location=0) in vec3 aP;
uniform mat4 uVP; out vec3 vP;
void main(){ vP = aP; gl_Position = uVP*vec4(aP,1.); }`;
const SHADOW_FS = `#version 300 es
precision highp float;
in vec3 vP; uniform vec3 uCandle; out vec4 o;
void main(){ float x = clamp(length(vP-uCandle)/12., 0., 0.9999); float r = floor(x*255.)/255.; o = vec4(r, fract(x*255.), 0., 1.); }`;

function compile(vs, fs) {
  const p = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(sh), s.split('\n').map((l, i) => i + 1 + ': ' + l).join('\n')); throw new Error('shader'); }
    gl.attachShader(p, sh);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
  return { p, u };
}
function vao(data, stride = 9) {
  const v = gl.createVertexArray(); gl.bindVertexArray(v);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  const sz = [3, 3, 2, 1]; let off = 0;
  if (stride === 9) for (let i = 0; i < 4; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, sz[i], gl.FLOAT, false, 36, off); off += sz[i] * 4; }
  else { gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0); }
  gl.bindVertexArray(null);
  return { v, n: data.length / stride };
}

// ---------------------------------------------------------------- math
const mat = {
  persp(fovy, asp, n, f) { const t = 1 / Math.tan(fovy / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]); },
  look(e, c, up) {
    let z = [e[0] - c[0], e[1] - c[1], e[2] - c[2]]; let l = Math.hypot(...z); z = z.map((v) => v / l);
    let x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]]; l = Math.hypot(...x); x = x.map((v) => v / l);
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -(x[0] * e[0] + x[1] * e[1] + x[2] * e[2]), -(y[0] * e[0] + y[1] * e[1] + y[2] * e[2]), -(z[0] * e[0] + z[1] * e[1] + z[2] * e[2]), 1]);
  },
  mul(a, b, o = new Float32Array(16)) {
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; }
    return o;
  },
};

// ---------------------------------------------------------------- state
const st = {
  theta: 0.6, omega: 0, omega0: reduced ? (Math.PI * 2) / 300 : (Math.PI * 2) / 110, stopped: false, held: false,
  yaw: 0, pitch: 0, fov: 0, day: 0, dayTarget: 0, intro: 0, time: 0,
  flick: 1, cand: [LANT.x, LANT.y, LANT.z], gyro: null, sel: null, lastInteract: 0,
};
st.omega = st.omega0;
const CAM_NIGHT = [-1.25, 1.12, 2.5];
const camPos = CAM_NIGHT.slice();
// initial view: towards the lantern, a little to the right so the window sits at the left
{ const dx = LANT.x - camPos[0] - 0.42, dz = LANT.z - camPos[2]; st.yaw = Math.atan2(dx, -dz); st.pitch = 0.05; }
const yaw0 = st.yaw, pitch0 = st.pitch;

let W = 1, H = 1, dpr = 1;
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 1.75) * qualityScale;
  W = Math.round(innerWidth * dpr); H = Math.round(innerHeight * dpr);
  cv.width = W; cv.height = H;
  invalidate();
}
let qualityScale = 1;

// ---------------------------------------------------------------- load
const pano = await (await fetch('pano.json')).json();
const painted = paintLantern(pano);
const labels = painted.labels;

const tex = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, tex);
gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, painted.canvas);
gl.generateMipmap(gl.TEXTURE_2D);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
painted.canvas.width = 1; // free the canvas memory

const room = buildRoom();
const roomV = vao(room.walls), castV = vao(room.cast), lantV = vao(buildLantern());
const haloV = vao(new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), 2);
const P_MOTE = compile(MOTE_VS, MOTE_FS);
const moteV = (() => { const n = reduced ? 90 : 220, a = new Float32Array(n * 3); let r = 9; for (let i = 0; i < a.length; i++) { r = (r * 16807) % 2147483647; a[i] = r / 2147483647; } const v = gl.createVertexArray(); gl.bindVertexArray(v); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0); gl.bindVertexArray(null); return { v, n }; })();
const P_ROOM = compile(ROOM_VS, ROOM_FS), P_LANT = compile(LANT_VS, LANT_FS), P_HALO = compile(HALO_VS, HALO_FS), P_SH = compile(SHADOW_VS, SHADOW_FS);

// ---- static cube shadow map from the candle (furniture & beams), rendered once ----
const SHS = 512;
const shTex = gl.createTexture();
gl.bindTexture(gl.TEXTURE_CUBE_MAP, shTex);
for (let f = 0; f < 6; f++) gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, 0, gl.RGBA8, SHS, SHS, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_CUBE_MAP, k, v);
{
  const fb = gl.createFramebuffer(), rb = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, SHS, SHS);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
  const c = [LANT.x, LANT.y, LANT.z];
  const dirs = [[[1, 0, 0], [0, -1, 0]], [[-1, 0, 0], [0, -1, 0]], [[0, 1, 0], [0, 0, 1]], [[0, -1, 0], [0, 0, -1]], [[0, 0, 1], [0, -1, 0]], [[0, 0, -1], [0, -1, 0]]];
  const pr = mat.persp(Math.PI / 2, 1, 0.05, 12);
  gl.useProgram(P_SH.p); gl.uniform3fv(P_SH.u.uCandle, c);
  gl.viewport(0, 0, SHS, SHS); gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
  for (let f = 0; f < 6; f++) {
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, shTex, 0);
    gl.clearColor(1, 1, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const [d, up] = dirs[f];
    gl.uniformMatrix4fv(P_SH.u.uVP, false, mat.mul(pr, mat.look(c, [c[0] + d[0], c[1] + d[1], c[2] + d[2]], up)));
    gl.bindVertexArray(castV.v); gl.drawArrays(gl.TRIANGLES, 0, castV.n);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(fb); gl.deleteRenderbuffer(rb);
}

// ---------------------------------------------------------------- camera
const vp = new Float32Array(16);
let fwd = [0, 0, -1], right = [1, 0, 0], upv = [0, 1, 0], fovy = 1;
function camBasis() {
  const day = smooth(st.day);
  let yaw = st.yaw, pitch = st.pitch;
  if (st.gyro) { yaw += st.gyro.yaw; pitch += st.gyro.pitch; }
  pitch = Math.max(-1.2, Math.min(1.35, pitch));
  // night: free look from the bed; day: close to the lantern
  const nf = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
  const dd = W / H < 1 ? 1.45 : 1.4;
  const dayEye = [LANT.x - dd * Math.sin(st.dayYaw), LANT.y - 0.1 + 0.5 * st.dayTilt, LANT.z + dd * Math.cos(st.dayYaw)];
  const dayLook = [LANT.x - dayEye[0], LANT.y - 0.02 - dayEye[1], LANT.z - dayEye[2]];
  { const l = Math.hypot(...dayLook); for (let i = 0; i < 3; i++) dayLook[i] /= l; }
  for (let i = 0; i < 3; i++) camPos[i] = CAM_NIGHT[i] + (dayEye[i] - CAM_NIGHT[i]) * day;
  const f = [0, 0, 0]; for (let i = 0; i < 3; i++) f[i] = nf[i] + (dayLook[i] - nf[i]) * day;
  const l = Math.hypot(...f); fwd = f.map((v) => v / l);
  right = [-fwd[2], 0, fwd[0]]; const rl = Math.hypot(...right); right = right.map((v) => v / rl);
  upv = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
  const asp = W / H;
  const baseFov = asp < 1 ? 70 : 58;
  fovy = ((st.fov || baseFov) * (1 - day) + (asp < 1 ? 62 : 46) * day) * (Math.PI / 180);
  const pr = mat.persp(fovy, asp, 0.03, 30);
  mat.mul(pr, mat.look(camPos, [camPos[0] + fwd[0], camPos[1] + fwd[1], camPos[2] + fwd[2]], [0, 1, 0]), vp);
}
st.dayYaw = 0; st.dayTilt = 0;
const smooth = (t) => t * t * (3 - 2 * t);
function project(p) {
  const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12], y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13], w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
  if (w <= 0.01) return null;
  return [((x / w) * 0.5 + 0.5) * innerWidth, (0.5 - (y / w) * 0.5) * innerHeight];
}
function screenRay(sx, sy) {
  const nx = (sx / innerWidth) * 2 - 1, ny = 1 - (sy / innerHeight) * 2, t = Math.tan(fovy / 2), asp = innerWidth / innerHeight;
  const d = [0, 0, 0]; for (let i = 0; i < 3; i++) d[i] = fwd[i] + right[i] * nx * t * asp + upv[i] * ny * t;
  const l = Math.hypot(...d); return d.map((v) => v / l);
}
function hitLantern(sx, sy) {
  const d = screenRay(sx, sy), o = camPos;
  const ox = o[0] - LANT.x, oz = o[2] - LANT.z, R = LANT.r + 0.08;
  const a = d[0] * d[0] + d[2] * d[2], b = 2 * (ox * d[0] + oz * d[2]), c = ox * ox + oz * oz - R * R;
  const disc = b * b - 4 * a * c; if (disc < 0) return false;
  const t = (-b - Math.sqrt(disc)) / (2 * a); if (t < 0) return false;
  const y = o[1] + d[1] * t - LANT.y; return Math.abs(y) < LANT.h / 2 + 0.12;
}
// where a label cut in the paper lands in the room (ray from the flame to the walls/floor/ceiling)
function labelWorld(lb) {
  if (st.day > 0.5) {
    const a = (1 - lb.u) * Math.PI * 2 + st.theta, y = (0.5 - lb.v) * LANT.h;
    return [LANT.x + Math.sin(a) * LANT.r, LANT.y + y, LANT.z - Math.cos(a) * LANT.r];
  }
  const b = lb.u * Math.PI * 2 + st.theta, s = ((0.5 - lb.v) * LANT.h) / LANT.r;
  const d = [Math.sin(b), s, -Math.cos(b)];
  let t = Infinity;
  const c = st.cand;
  const cand = [[0, d[0] > 0 ? ROOM.x1 : ROOM.x0], [1, d[1] > 0 ? ROOM.h : 0], [2, d[2] > 0 ? ROOM.z1 : ROOM.z0]];
  for (const [ax, pl] of cand) if (Math.abs(d[ax]) > 1e-4) t = Math.min(t, (pl - c[ax]) / d[ax]);
  return [c[0] + d[0] * t, c[1] + d[1] * t, c[2] + d[2] * t];
}

// ---------------------------------------------------------------- render
let raf = 0, last = performance.now(), needOne = true, lastFrameAt = 0;
const frameTimes = [];
function invalidate() { needOne = true; if (!raf && !document.hidden) raf = requestAnimationFrame(frame); }
function animating() {
  return !st.stopped || Math.abs(st.omega) > 1e-4 || st.held || Math.abs(st.day - st.dayTarget) > 1e-3 || st.intro < 1 || st.gyro || dragging;
}
function frame(now) {
  raf = 0;
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  st.time += dt;
  // lantern spin: settles back to the slow drift of the candle's warm air
  if (st.held) st.omega *= Math.pow(0.0005, dt);
  else if (!dragLantern) {
    const target = st.stopped ? 0 : st.omega0;
    st.omega = target + (st.omega - target) * Math.pow(st.stopped ? 0.05 : 0.45, dt);
  }
  if (!dragLantern) st.theta += st.omega * dt;
  st.day += Math.sign(st.dayTarget - st.day) * Math.min(Math.abs(st.dayTarget - st.day), dt / 1.3);
  if (st.intro < 1) st.intro = Math.min(1, st.intro + dt / (reduced ? 0.4 : 1.6));
  // candle flicker (several incommensurate wobbles), and the flame swaying a few millimetres
  const t = st.time;
  if (!reduced) {
    st.flick = 0.93 + 0.045 * Math.sin(t * 7.3) + 0.03 * Math.sin(t * 13.1 + 1.3) + 0.02 * Math.sin(t * 23.7 + 0.4) + 0.025 * Math.sin(t * 1.7);
    st.cand[0] = LANT.x + 0.0025 * Math.sin(t * 3.1) + 0.0015 * Math.sin(t * 8.3);
    st.cand[2] = LANT.z + 0.0025 * Math.cos(t * 2.7) + 0.0015 * Math.sin(t * 7.1);
    st.cand[1] = LANT.y + 0.0015 * Math.sin(t * 5.3);
  }
  draw();
  if (st.intro >= 1 && document.documentElement.dataset.ready !== 'true') document.documentElement.dataset.ready = 'true';
  // adaptive resolution if the phone struggles
  frameTimes.push(dt); if (frameTimes.length > 40) frameTimes.shift();
  if (frameTimes.length === 40 && st.intro >= 1) {
    const avg = frameTimes.reduce((a, b) => a + b) / 40;
    if (avg > 0.034 && qualityScale > 0.6) { qualityScale *= 0.85; frameTimes.length = 0; resize(); }
  }
  if (animating()) raf = requestAnimationFrame(frame);
  else if (!reduced) setTimeout(() => { if (!raf && !document.hidden) raf = requestAnimationFrame(frame); }, 80); // the flame still breathes, cheaply
}
function draw() {
  camBasis();
  gl.viewport(0, 0, W, H);
  gl.clearColor(0.01, 0.01, 0.02, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.depthMask(true);
  const exposure = 1.25 - 0.5 * smooth(st.day);
  for (const [P, v] of [[P_ROOM, roomV], [P_ROOM, castV], [P_LANT, lantV]]) {
    gl.useProgram(P.p);
    const u = P.u;
    gl.uniformMatrix4fv(u.uVP, false, vp);
    gl.uniform3fv(u.uCandle, st.cand); gl.uniform1f(u.uTheta, st.theta); gl.uniform1f(u.uFlick, st.flick);
    gl.uniform1f(u.uDay, smooth(st.day)); gl.uniform1f(u.uGain, 4.8); gl.uniform1f(u.uIntro, smooth(st.intro)); gl.uniform1f(u.uTime, st.time);
    gl.uniform3fv(u.uCam, camPos); gl.uniform1f(u.uExposure, exposure);
    if (u.uBlur) gl.uniform1f(u.uBlur, 0.7);
    if (u.uMoonDir) gl.uniform3fv(u.uMoonDir, MOON);
    if (u.uLPos) gl.uniform3fv(u.uLPos, [LANT.x, LANT.y, LANT.z]);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(u.uTrans, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_CUBE_MAP, shTex); gl.uniform1i(u.uShadow, 1);
    gl.bindVertexArray(v.v); gl.drawArrays(gl.TRIANGLES, 0, v.n);
  }
  // halo
  gl.useProgram(P_HALO.p);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); gl.disable(gl.DEPTH_TEST);
  const toC = [LANT.x - camPos[0], LANT.y - camPos[1], LANT.z - camPos[2]], dl = Math.hypot(...toC);
  const cpos = [LANT.x - (toC[0] / dl) * 0.3, LANT.y - (toC[1] / dl) * 0.3, LANT.z - (toC[2] / dl) * 0.3];
  gl.uniformMatrix4fv(P_HALO.u.uVP, false, vp);
  gl.uniform3fv(P_HALO.u.uCenter, cpos); gl.uniform3fv(P_HALO.u.uRight, right); gl.uniform3fv(P_HALO.u.uUp, upv);
  gl.uniform1f(P_HALO.u.uSize, 1.25);
  gl.uniform1f(P_HALO.u.uAmt, (0.42 * st.flick * smooth(st.intro)) * (1 - smooth(st.day)));
  gl.uniform3fv(P_HALO.u.uCol, [1.0, 0.62, 0.30]);
  gl.bindVertexArray(haloV.v); gl.drawArrays(gl.TRIANGLES, 0, 6);
  if (st.day < 0.99) {
    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(P_MOTE.p); const u = P_MOTE.u;
    gl.uniformMatrix4fv(u.uVP, false, vp); gl.uniform1f(u.uPx, H / Math.tan(fovy / 2));
    gl.uniform3fv(u.uCandle, st.cand); gl.uniform1f(u.uTheta, st.theta); gl.uniform1f(u.uFlick, st.flick); gl.uniform1f(u.uDay, smooth(st.day));
    gl.uniform1f(u.uIntro, smooth(st.intro)); gl.uniform1f(u.uTime, reduced ? 0 : st.time);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(u.uTrans, 0);
    gl.bindVertexArray(moteV.v); gl.drawArrays(gl.POINTS, 0, moteV.n);
  }
  gl.depthMask(true); gl.disable(gl.BLEND);
  updateSelRing();
}
const MOON = (() => { const m = [0.5, -0.5, 0.71], l = Math.hypot(...m); return m.map((v) => v / l); })();

// ---------------------------------------------------------------- interaction
let dragging = false, dragLantern = false, pid = null, sx0 = 0, sy0 = 0, lx = 0, ly = 0, lt = 0, vel = 0, downAt = 0, moved = 0;
const pts = new Map(); let pinch0 = 0, fov0 = 0;
cv.addEventListener('pointerdown', (e) => {
  cv.setPointerCapture(e.pointerId);
  pts.set(e.pointerId, [e.clientX, e.clientY]);
  if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); fov0 = st.fov || (W / H < 1 ? 74 : 58); dragging = false; dragLantern = false; st.held = false; return; }
  pid = e.pointerId; sx0 = lx = e.clientX; sy0 = ly = e.clientY; lt = performance.now(); downAt = lt; moved = 0; vel = 0;
  dragging = true;
  dragLantern = st.day > 0.5 || hitLantern(e.clientX, e.clientY);
  if (dragLantern && st.day <= 0.5) { st.held = true; holdTimer = setTimeout(() => { if (st.held && moved < 8) { st.stopped = true; hint(st.stopped ? 'aturat · toca\'l per tornar-lo a fer girar' : ''); } }, 380); }
  invalidate();
});
let holdTimer = 0;
cv.addEventListener('pointermove', (e) => {
  if (!pts.has(e.pointerId)) return;
  pts.set(e.pointerId, [e.clientX, e.clientY]);
  if (pts.size === 2) {
    const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    st.fov = Math.max(30, Math.min(82, fov0 * (pinch0 / d))); invalidate(); return;
  }
  if (e.pointerId !== pid) return;
  const now = performance.now(), dx = e.clientX - lx, dy = e.clientY - ly;
  moved += Math.abs(dx) + Math.abs(dy);
  lx = e.clientX; ly = e.clientY;
  if (dragLantern) {
    const k = st.day > 0.5 ? 0.012 : 0.02;
    st.held = false;
    st.theta -= dx * k;
    if (st.day > 0.5) st.dayTilt = Math.max(-0.8, Math.min(0.8, st.dayTilt + dy * 0.004));
    const inst = (-dx * k) / Math.max(0.008, (now - lt) / 1000);
    vel = vel * 0.6 + inst * 0.4;
  } else {
    const k = (fovy / innerHeight) * 1.1;
    st.yaw -= dx * k; st.pitch += dy * k;
    st.pitch = Math.max(-1.1, Math.min(1.3, st.pitch));
  }
  lt = now;
  invalidate();
});
function endPointer(e) {
  pts.delete(e.pointerId);
  if (e.pointerId !== pid) return;
  clearTimeout(holdTimer);
  const quick = performance.now() - downAt < 300 && moved < 8;
  if (dragLantern) {
    if (moved > 8) { st.omega = Math.max(-6, Math.min(6, performance.now() - lt < 90 ? vel : vel * 0.3)); st.stopped = false; hideHint(); }
    else if (quick && st.day <= 0.5) {
      if (st.stopped) { st.stopped = false; st.omega = st.omega0 * 4; hideHint(); }
      else tapAt(e.clientX, e.clientY);
    }
  } else if (quick) tapAt(e.clientX, e.clientY);
  st.held = false; dragging = false; dragLantern = false; pid = null;
  invalidate();
}
cv.addEventListener('pointerup', endPointer);
cv.addEventListener('pointercancel', endPointer);
cv.addEventListener('wheel', (e) => { e.preventDefault(); st.fov = Math.max(30, Math.min(82, (st.fov || (W / H < 1 ? 74 : 58)) * Math.exp(e.deltaY * 0.001))); invalidate(); }, { passive: false });
addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') st.yaw -= 0.08; else if (e.key === 'ArrowRight') st.yaw += 0.08;
  else if (e.key === 'ArrowUp') st.pitch += 0.06; else if (e.key === 'ArrowDown') st.pitch -= 0.06;
  else if (e.key === ' ') { st.stopped = !st.stopped; } else if (e.key === 'Escape') closeCard(); else return;
  invalidate();
});

// tap a projected name
function tapAt(x, y) {
  camBasis();
  let best = null, bd = 34;
  for (const lb of labels) {
    const s = project(labelWorld(lb)); if (!s) continue;
    const d = Math.hypot(s[0] - x, (s[1] - y) * 1.3);
    if (d < bd) { bd = d; best = lb; }
  }
  if (best) openCard(best); else closeCard();
}
const card = $('card');
function openCard(lb) {
  hideHint();
  const p = lb.p;
  $('cName').textContent = p.name;
  const alt = p.alt ? `${p.altKnown ? '' : 'c. '}${p.alt.toLocaleString('ca')} m` : '';
  $('cMeta').textContent = [alt, p.mun && p.mun !== p.name ? p.mun : '', `a ${(p.d / 1000).toLocaleString('ca', { maximumFractionDigits: 1 })} km del llit`].filter(Boolean).join(' · ');
  const s = (p.desc || '').split(/(?<=[.!?])\s/)[0];
  $('cDesc').textContent = s;
  card.hidden = false; requestAnimationFrame(() => card.classList.add('on'));
  st.sel = lb; invalidate();
}
function closeCard() { card.classList.remove('on'); st.sel = null; setTimeout(() => { if (!st.sel) card.hidden = true; }, 300); $('ring').style.opacity = 0; }
$('cClose').addEventListener('click', closeCard);
function updateSelRing() {
  const r = $('ring');
  if (!st.sel) { r.style.opacity = 0; return; }
  const s = project(labelWorld(st.sel));
  if (!s || s[0] < -40 || s[0] > innerWidth + 40 || s[1] < -40 || s[1] > innerHeight + 40) { r.style.opacity = 0; return; }
  r.style.opacity = 1; r.style.transform = `translate(${s[0]}px, ${s[1]}px)`;
}

// light switch
const sw = $('switch');
sw.addEventListener('click', () => {
  st.dayTarget = st.dayTarget ? 0 : 1;
  sw.classList.toggle('on', !!st.dayTarget);
  sw.querySelector('span').textContent = st.dayTarget ? 'apaga el llum' : 'encén el llum';
  document.body.classList.toggle('day', !!st.dayTarget);
  if (st.dayTarget) { st.dayYaw = Math.atan2(camPos[0] - LANT.x, camPos[2] - LANT.z) * -1; st.dayTilt = 0; }
  closeCard(); invalidate();
});

// gyroscope (after a tap, iOS asks permission)
const gy = $('gyro');
if (typeof DeviceOrientationEvent !== 'undefined' && matchMedia('(pointer: coarse)').matches) gy.hidden = false;
let g0 = null;
function onOrient(e) {
  if (e.alpha == null) return;
  const a = (e.alpha * Math.PI) / 180, b = (e.beta * Math.PI) / 180;
  if (!g0) g0 = { a, b };
  let da = a - g0.a; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
  st.gyro = { yaw: -da, pitch: b - g0.b };
  invalidate();
}
gy.addEventListener('click', async () => {
  if (st.gyro || gy.classList.contains('on')) {
    removeEventListener('deviceorientation', onOrient); st.yaw += st.gyro ? st.gyro.yaw : 0; st.pitch += st.gyro ? st.gyro.pitch : 0; st.gyro = null; g0 = null; gy.classList.remove('on'); invalidate(); return;
  }
  try { if (DeviceOrientationEvent.requestPermission) { const r = await DeviceOrientationEvent.requestPermission(); if (r !== 'granted') return; } } catch { return; }
  addEventListener('deviceorientation', onOrient); gy.classList.add('on');
});

// hints
let hintT = 0;
function hint(t) { const h = $('hint'); h.textContent = t; h.classList.add('on'); clearTimeout(hintT); hintT = setTimeout(hideHint, 3200); }
function hideHint() { $('hint').classList.remove('on'); }
setTimeout(() => hint('arrossega per mirar · fes girar el fanalet · toca un nom'), 1800);

document.addEventListener('visibilitychange', () => { if (!document.hidden) { last = performance.now(); invalidate(); } });
addEventListener('resize', resize);
resize();
window.__fanalet = { st, labels, project, labelWorld, camBasis };
