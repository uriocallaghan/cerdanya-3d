// «Reflex» — a still mountain lake in the Cerdanya that mirrors a painted panorama.
// Raw WebGL2, no libraries.
//  • sim pass: height-field wave equation on the GPU (ping-pong, RGBA16F or packed RGBA8),
//    in the viewer's local ground plane, rotated with the view when you pan; the shore stones
//    are reflective obstacles, lily pads damp, the far side is a sponge.
//  • scene pass: sky + painted cumulus + three parallax layers of the baked DEM panorama
//    into a mip-mapped texture (everything above the waterline).
//  • final pass: the waterline splits the screen; below it each pixel is a point on the lake
//    plane — the mirror image is looked up along the reflected ray bent by the wave normals,
//    blended by Fresnel with the stony lake bed seen through clear water (refraction, caustics,
//    fish shadows); sun glints, breeze cat's-paws, lily pads, shore stones, reeds, a jumping
//    fish and dragonflies are drawn analytically in the same pass.
import { makeLife } from './life.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#gl');
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
if (!gl) { document.body.insertAdjacentHTML('beforeend', '<p style="position:fixed;top:40%;width:100%;text-align:center;color:#fff">Cal WebGL2 per veure el llac.</p>'); throw new Error('no webgl2'); }
const HALF = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const TOUCH = matchMedia('(pointer: coarse)').matches;

let PPD = 28; const H_EYE = 1.6, SIM_N = TOUCH ? 384 : 512;

// ---------------------------------------------------------------- GL helpers
function sh(type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); console.error(log, src.split('\n').map((l, i) => (i + 1) + ': ' + l).join('\n')); throw new Error(log); }
  return s;
}
function program(fs) {
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, `#version 300 es\nin vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); const name = info.name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}
const quad = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
function tex(w, h, { internal = gl.RGBA8, format = gl.RGBA, type = gl.UNSIGNED_BYTE, filter = gl.LINEAR, wrap = gl.CLAMP_TO_EDGE, data = null, mip = false } = {}) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
function imgTex(img, wrap = gl.CLAMP_TO_EDGE) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
function fbo(t) { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return f; }

// ---------------------------------------------------------------- shared GLSL
const COMMON = `
precision highp float;
uniform float uSeed, uShore;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y); }
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
// the shore: we stand on a stony point; stones ring us at ~2.4 m, a few boulders lie further out
float shoreR(vec2 w){ float a = atan(w.x, w.y); return uShore + 0.38*sin(a*4.0 + uSeed) + 0.22*sin(a*9.0 + 2.1*uSeed) + 0.12*sin(a*17.0 + uSeed*3.); }
// x: height above the water (<=0: water), y: stone id, zw: height gradient (world)
vec4 stones(vec2 w){
  const float CS = 0.42;
  vec2 g = floor(w / CS);
  vec4 res = vec4(-1., 0., 0., 0.);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 c = g + vec2(i, j);
    vec2 o = hash22(c + uSeed);
    vec2 cp = (c + 0.15 + 0.7 * o) * CS;
    float r = length(cp), pr = hash12(c + 7.1 + uSeed);
    float s = shoreR(cp);
    bool near = r < s + 0.3 * pr - 0.1;
    bool boulder = pr < 0.02 && r > s + 0.6 && r < 9.0;
    if (!(near || boulder)) continue;
    float rad = CS * (0.5 + 0.35 * hash12(c + 3.3)) * (boulder ? 1.5 : 1.0) * (r < s - 0.4 ? 1.25 : 1.);
    float ang = hash12(c + 1.7) * 6.28;
    vec2 dd = rot(ang) * (w - cp); float sq = 0.7 + 0.55 * o.x; dd.x *= sq;
    // lumpy outline
    float a = atan(dd.y, dd.x);
    float lump = 1. + 0.12 * sin(a * 3. + pr * 20.) + 0.06 * sin(a * 5. + o.y * 30.);
    float q = length(dd) / (rad * lump);
    if (q < 1.) {
      float top = 0.5 + 0.5 * pr;
      float hgt = (1. - q * q) * top;
      if (hgt > res.x) {
        vec2 gl = -2. * top * dd / (rad * rad * lump * lump); gl.x *= sq;
        vec2 gw = rot(-ang) * gl;
        res = vec4(hgt, hash12(c + 9.9), gw * rad * 1.4);
      }
    }
  }
  return res;
}
`;

// ---------------------------------------------------------------- sim
const SIM_FS = `#version 300 es
${COMMON}
uniform sampler2D uState;
uniform vec2 uTexel;
uniform vec4 uDom;     // x0, z0, sizeX, sizeZ  (view-local metres)
uniform float uYaw, uDYaw, uC2, uDamp;
uniform vec4 uDrops[12]; uniform int uNDrops;
uniform vec4 uPads[16]; uniform int uNPads;
out vec4 o;
#ifdef PACK
vec2 rd(vec2 uv){ vec4 t = texture(uState, uv); return vec2(t.r + t.g/255., t.b + t.a/255.) * 2. - 1.; }
vec4 wr(vec2 v){ v = clamp(v*.5+.5, 0., .99998); vec2 a = floor(v*255.)/255.; return vec4(a.x, (v.x-a.x)*255., a.y, (v.y-a.y)*255.); }
#else
vec2 rd(vec2 uv){ return texture(uState, uv).rg; }
vec4 wr(vec2 v){ return vec4(v, 0., 1.); }
#endif
void main(){
  vec2 uv = gl_FragCoord.xy * uTexel;
  vec2 p = uDom.xy + uv * uDom.zw;           // view-local position of this cell
  vec2 q = rot(-uDYaw) * p;                   // where this water was before the view turned
  vec2 uq = (q - uDom.xy) / uDom.zw;
  vec2 c = rd(uq);
  float n = rd(uq + vec2(uTexel.x, 0.)).x + rd(uq - vec2(uTexel.x, 0.)).x + rd(uq + vec2(0., uTexel.y)).x + rd(uq - vec2(0., uTexel.y)).x;
  float h = (2. * c.x - c.y + uC2 * (n - 4. * c.x));
  float damp = uDamp;
  // sponge on the far and side edges
  float e = min(min(uv.x, 1. - uv.x) * 2.5, 1. - uv.y);
  damp *= mix(0.9, 1., smoothstep(0.0, 0.08, e));
  vec2 w = rot(-uYaw) * p;                    // world position
  for (int i = 0; i < 16; i++) { if (i >= uNPads) break; vec4 pd = uPads[i]; if (length(w - pd.xy) < abs(pd.z)) damp *= 0.93; }
  for (int i = 0; i < 12; i++) { if (i >= uNDrops) break; vec4 d = uDrops[i];
    float r = length(p - d.xy) / d.z; if (r < 1.) h -= d.w * (0.5 + 0.5 * cos(3.14159 * r)); }
  h *= damp;
  if (stones(w).x > 0.) h = 0.;
  o = wr(vec2(h, c.x));
}`;

// ---------------------------------------------------------------- scene (above the waterline)
const SCENE_FS = `#version 300 es
${COMMON}
uniform vec2 uRes; uniform float uHor, uScale, uCx, uC0, uF, uTime, uHP, uWP;
uniform sampler2D uFar, uMid, uNear, uClouds;
uniform vec2 uCloudSize;
uniform float uFade;
out vec4 o;
vec3 sky(float e){ // e = elevation (rad)
  vec3 hz = vec3(0.93, 0.93, 0.88), lo = vec3(0.70, 0.83, 0.95), mi = vec3(0.42, 0.66, 0.92), zen = vec3(0.24, 0.53, 0.87);
  vec3 c = mix(hz, lo, smoothstep(0.0, 0.10, e));
  c = mix(c, mi, smoothstep(0.08, 0.38, e));
  c = mix(c, zen, smoothstep(0.35, 0.85, e));
  return c;
}
vec4 layer(sampler2D t, float px, float py){
  vec2 uv = vec2(px / uWP, py / uHP);
  vec4 c = texture(t, uv);   // sampled unconditionally: derivatives stay sane at the band edges
  return (uv.y < 1.5 / uHP || uv.x < 0. || uv.x > 1.) ? vec4(0.) : c;
}
void main(){
  vec2 s = vec2(gl_FragCoord.x, uHor - gl_FragCoord.y);   // device px, y down, 0 at top of screen (fbo height = horizon)
  float e = (uHor - s.y) / uF;
  vec3 c = sky(e);
  // faint warm glow toward the sun side
  c += vec3(0.06, 0.04, 0.0) * exp(-e * 6.) * smoothstep(-0.2, 1., (s.x / uRes.x));
  float px = uCx + (s.x - uRes.x * 0.5) / uScale;
  float py = uHP - (uHor - s.y) / uScale;
  // clouds (wrap around, drift slowly, a touch of parallax)
  const float CK = 1.05; // cloud texels per pano px
  float k6 = 600. / uHP;  // clouds are laid out in units of a 600 px band
  float cu = ((px * 0.93 + uC0 * 0.07) * k6 * CK + uTime * 3.) / uCloudSize.x;
  float cv = (((py - uHP) * k6 + 330.) * CK + uCloudSize.y) / uCloudSize.y;
  vec4 cl = texture(uClouds, vec2(cu, clamp(cv, 0., 1.))) * smoothstep(0.995, 0.975, cv) * smoothstep(0.004, 0.02, cv);
  c = c * (1. - cl.a) + cl.rgb;
  // painted land, far → near with parallax
  float par = (uCx - uC0);
  vec4 l;
  l = layer(uFar, px, py);                 c = c * (1. - l.a) + l.rgb;
  l = layer(uMid, px + par * 0.035, py);   c = c * (1. - l.a) + l.rgb;
  l = layer(uNear, px + par * 0.085, py);  c = c * (1. - l.a) + l.rgb;
  // the thinnest breath of haze right on the waterline
  c = mix(c, vec3(0.86, 0.9, 0.93), 0.18 * exp(-(uHor - s.y) / (6. * uScale)));
  o = vec4(c, 1.);
}`;

// ---------------------------------------------------------------- final
const FINAL_FS = `#version 300 es
${COMMON}
uniform vec2 uRes; uniform float uHor, uScale, uF, uTime, uYaw, uHP, uLod;
uniform sampler2D uScene, uState, uLabels;
uniform vec2 uLabelShift;
uniform vec4 uDom; uniform vec2 uSimTexel;
uniform vec3 uSun;          // world-ish sun dir (x right of pano centre, y up, z forward)
uniform vec2 uWind;         // breeze drift (m/s), strength in |.|
uniform float uBreeze;
uniform vec4 uPads[16]; uniform int uNPads;
uniform vec4 uReeds[6]; uniform int uNReeds;
uniform vec4 uFish[3];
uniform vec4 uJump;         // x, z (world), phase (-1 off), heading
uniform vec4 uFly[2];       // x, y(height), z, heading
uniform float uFade;
out vec4 o;
#ifdef PACK
float hAt(vec2 uv){ vec4 t = texture(uState, uv); return (t.r + t.g/255.) * 2. - 1.; }
#else
float hAt(vec2 uv){ return texture(uState, uv).r; }
#endif
vec3 skyE(float e){
  vec3 hz = vec3(0.93, 0.93, 0.88), lo = vec3(0.70, 0.83, 0.95), mi = vec3(0.42, 0.66, 0.92), zen = vec3(0.24, 0.53, 0.87);
  vec3 c = mix(hz, lo, smoothstep(0.0, 0.10, e)); c = mix(c, mi, smoothstep(0.08, 0.38, e)); return mix(c, zen, smoothstep(0.35, 0.85, e));
}
vec2 toWorld(vec2 p){ return rot(-uYaw) * p; }
vec2 toView(vec2 w){ return rot(uYaw) * w; }
const float H_EYE = ${H_EYE.toFixed(2)};
vec2 projW(vec3 pw){ vec2 v = toView(pw.xz); return vec2(uRes.x * 0.5 + v.x * uF / v.y, uHor + (H_EYE - pw.y) * uF / v.y); }

// lake-bed: stones of two sizes bedded in sand, a little weed
vec4 stoneLayer(vec2 w, float cs, float dens, float seed){
  vec2 g = floor(w / cs); float best = 9.; float id = 0.; vec2 dv = vec2(0.);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 c = g + vec2(i, j); vec2 cp = (c + 0.2 + 0.6 * hash22(c + seed)) * cs;
    vec2 dd = w - cp; float h = hash12(c + seed * 1.3); dd = rot(h * 6.28) * dd; dd.x *= 0.7 + 0.6 * h;
    float d = length(dd); if (d < best) { best = d; id = h; dv = dd; } }
  float rad = cs * (0.28 + 0.16 * fract(id * 7.13));
  float pm = smoothstep(rad, rad * 0.85, best) * step(1. - dens, fract(id * 3.7));
  float lit = clamp(dot(normalize(dv + 1e-5), vec2(0.6, -0.8)) * (best / rad), -1., 1.);
  return vec4(pm, id, lit, smoothstep(rad * 1.5, rad, best));
}
vec3 bed(vec2 w, out float cell){
  vec3 sand = mix(vec3(0.78, 0.72, 0.57), vec3(0.68, 0.65, 0.55), vnoise(w * 1.3));
  vec3 c = sand;
  vec4 a = stoneLayer(w, 0.075, 0.7, 1.);
  vec3 pa = mix(vec3(0.70, 0.65, 0.58), vec3(0.60, 0.58, 0.62), a.y) * (0.94 + 0.08 * a.z);
  c = mix(c * (1. - 0.08 * a.w), pa, a.x * 0.8);
  vec4 b = stoneLayer(w, 0.32, 0.45, 5.);
  vec3 pb = mix(vec3(0.74, 0.68, 0.60), vec3(0.62, 0.60, 0.66), b.y) * (0.9 + 0.14 * b.z);
  c = mix(c * (1. - 0.12 * b.w), pb, b.x);
  cell = a.x;
  c = mix(c, vec3(0.46, 0.56, 0.36), smoothstep(0.72, 0.86, vnoise(w * 0.5 + 11.)) * 0.3);
  return c;
}
float caustic(vec2 p, float t){
  float a = vnoise(p * 3.1 + vec2(t * 0.35, -t * 0.2)), b = vnoise(p * 3.7 + 7.3 + vec2(-t * 0.25, t * 0.3));
  float ra = 1. - abs(a * 2. - 1.), rb = 1. - abs(b * 2. - 1.);
  return pow(ra, 6.) + pow(rb, 6.) * 0.8;
}
// breeze wavelets: slope field + roughness, in world metres
vec3 breeze(vec2 w, float foot){
  vec2 wd = normalize(uWind + 1e-4);
  vec2 drift = uWind * uTime;
  // cat's-paws: drifting patches where the breeze touches the water
  float paw = smoothstep(0.52, 0.8, vnoise((w - drift) * 0.07) * 0.75 + vnoise((w - drift * 1.4) * 0.23) * 0.4);
  paw *= uBreeze;
  vec2 s = vec2(0.);
  float t = uTime;
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    vec2 d = rot((fi - 1.5) * 0.5 + 0.3 * sin(fi * 7.3)) * wd;
    float lam = 0.07 + 0.06 * fi;
    float k = 6.2832 / lam;
    float fade = smoothstep(lam * 0.4, lam * 0.12, foot);
    float ph = dot(w, d) * k - t * sqrt(9.8 * k) * 0.5 + fi * 1.7 + vnoise(w * 1.7 + fi) * 2.5;
    s += d * cos(ph) * fade * (0.0035 + 0.055 * paw);
  }
  // a long, slow swell so the mirror is never frozen
  s += wd * cos(dot(w, wd) * 1.4 - t * 1.3) * 0.0018 + rot(1.2) * wd * cos(dot(w, rot(1.2) * wd) * 2.3 - t * 1.9) * 0.0011;
  float rough = paw * smoothstep(0.015, 0.12, foot) * 0.8;
  return vec3(s, rough);
}
void main(){
  vec2 sp = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);   // device px, y down
  float v = sp.y - uHor;
  vec3 col;
  bool onWater = v > 0.;
  if (v <= 0.) {
    col = textureLod(uScene, vec2(sp.x / uRes.x, 1. - sp.y / uHor), 0.).rgb;
    vec4 lb = textureLod(uLabels, vec2((sp.x - uLabelShift.x) / uRes.x, (sp.y) / uHor), 0.);
    col = mix(col, lb.rgb / max(lb.a, 1e-3), lb.a);
  } else {
    // ------------------------------------------------ the lake
    float z = H_EYE * uF / v;
    float x = (sp.x - uRes.x * 0.5) * z / uF;
    vec2 pv = vec2(x, z);
    vec2 w = toWorld(pv);
    float foot = z * z / (H_EYE * uF);               // metres per pixel (depth direction)
    // simulated ripples
    vec2 suv = (pv - uDom.xy) / uDom.zw;
    vec2 slope = vec2(0.);
    float hgt = 0.;
    if (suv.x > 0. && suv.x < 1. && suv.y > 0. && suv.y < 1.) {
      float hx1 = hAt(suv + vec2(uSimTexel.x, 0.)), hx0 = hAt(suv - vec2(uSimTexel.x, 0.));
      float hz1 = hAt(suv + vec2(0., uSimTexel.y)), hz0 = hAt(suv - vec2(0., uSimTexel.y));
      hgt = hAt(suv);
      float cell = uDom.z * uSimTexel.x;
      vec2 sv = vec2(hx1 - hx0, hz1 - hz0) / (2. * cell) * 0.03;
      float edge = smoothstep(0., 0.06, min(min(suv.x, 1. - suv.x), 1. - suv.y));
      sv *= edge * smoothstep(cell * 5., cell * 1.2, foot);
      slope = rot(-uYaw) * sv;   // into world axes
    }
    vec3 bz = breeze(w, foot);
    slope += bz.xy;
    float rough = bz.z;
    // reflected ray (view-local), flat vs. disturbed, → displacement in the mirror image
    vec2 slv = rot(uYaw) * slope;
    vec3 n = normalize(vec3(-slv.x, 1., -slv.y));
    vec3 d = normalize(vec3(x, -H_EYE, z));
    vec3 r = reflect(d, n);
    float e0 = atan(H_EYE, length(vec2(x, z)));
    float e1 = atan(r.y, length(r.xz));
    float a0 = atan(x, z), a1 = atan(r.x, r.z);
    vec2 m = vec2(sp.x + (a1 - a0) * uF, uHor - v - (e1 - e0) * uF);
    float lod = uLod + rough * 3.5 + clamp(log2(1. + abs(e1 - e0) * 18.), 0., 1.5);
    vec3 refl;
    if (m.y > 1.) {
      refl = textureLod(uScene, vec2(m.x / uRes.x, 1. - m.y / uHor), lod).rgb;
      vec4 lb = textureLod(uLabels, vec2((m.x - uLabelShift.x) / uRes.x, m.y / uHor), 0.);
      refl = mix(refl, lb.rgb / max(lb.a, 1e-3), lb.a * 0.22);
    } else refl = skyE((uHor - m.y) / uF);
    // rough patches reflect a paler, bluer average of the sky
    refl = mix(refl, skyE(0.25 + rough * 0.3) * 0.96, clamp(rough * 0.55, 0., 0.5));
    refl *= vec3(0.9, 0.94, 0.97);
    // Fresnel (painterly: the mirror keeps hold even close by)
    float cosi = clamp(H_EYE / length(vec3(x, H_EYE, z)) * n.y + dot(-d, n) * 0. , 0., 1.);
    cosi = clamp(dot(-d, n), 0., 1.);
    float F = 0.02 + 0.98 * pow(1. - cosi, 5.);
    F = mix(0.34, 1., smoothstep(0.0, 1.0, pow(F, 0.36)));
    // under the surface: refracted bed
    float sr = shoreR(w);
    float dep = clamp((length(w) - sr + 0.6) * 0.36, 0.05, 5.) * (0.8 + 0.4 * vnoise(w * 0.4 + 5.));
    vec2 wb = w + slope * dep * 2.2 + normalize(w) * dep * 0.15;
    float cid;
    vec3 b = bed(wb, cid);
    float cs = caustic(wb + vec2(vnoise(wb * 0.8), vnoise(wb * 0.8 + 3.)) * 0.4, uTime * 1.1) * exp(-dep * 1.1) * smoothstep(0.3, 0.7, vnoise(wb * 0.5 + uTime * 0.05));
    float lap = 0.;
    b *= 0.78 + cs * 0.55 + clamp(hgt * -0.5, -0.2, 0.3) * exp(-dep);
    // fish shadows on the bed (offset away from the sun), and their bodies a little above
    for (int i = 0; i < 3; i++) {
      vec4 f = uFish[i]; if (f.w <= 0.) continue;
      vec2 sh = vec2(-uSun.x, -uSun.z) * dep * 0.6;
      for (int k = 0; k < 2; k++) {
        vec2 q = rot(-f.z) * (wb - f.xy - (k == 0 ? sh : vec2(0.)));
        q.x += 0.06 * f.w * sin(uTime * 6. + q.y * 12. + float(i));
        float body = length(vec2(q.x * 3.2, q.y)) / f.w;
        float tail = length(vec2(q.x * 1.6, q.y + f.w * 1.05)) / (f.w * 0.42);
        float s = 1. - smoothstep(0.7, 1.0, min(body, tail));
        if (k == 0) b *= 1. - s * 0.42; else b = mix(b, vec3(0.36, 0.38, 0.36), s * 0.55 * exp(-dep * 0.6));
      }
    }
    vec3 deepC = vec3(0.09, 0.27, 0.31);
    vec3 absorb = exp(-dep * vec3(0.95, 0.38, 0.30));
    vec3 under = b * absorb + deepC * (1. - absorb) * 0.95;
    col = mix(under, refl, F);
    // sun glints
    vec3 sunV = vec3(rot(uYaw) * uSun.xz, 0.).xzy; sunV = normalize(vec3(sunV.x, uSun.y, sunV.z));
    float sd = max(dot(r, sunV), 0.);
    float spec = pow(sd, 900.) * 10. + pow(sd, 60.) * 0.22 * (rough + 0.15);
    float glit = step(0.985, hash12(floor(sp / 2.5) + floor(uTime * 9.))) * smoothstep(0.86, 0.97, sd) * (rough * 2. + length(slope) * 4.);
    col += vec3(1., 0.97, 0.86) * (spec + glit) * F;
    // ------------------------------------------------ lily pads
    for (int i = 0; i < 16; i++) {
      if (i >= uNPads) break;
      vec4 pd = uPads[i];
      float R = abs(pd.z);
      vec2 q = w - pd.xy + slope * 0.02;
      float dl = length(q);
      if (dl > R * 1.05) continue;
      q = rot(pd.w) * q;
      float ang = atan(q.y, q.x);
      float notch = step(abs(ang), 0.22) * step(dl, R) ;
      float edgeW = foot * 1.3;
      float inside = 1. - smoothstep(R - edgeW, R, dl);
      inside *= 1. - smoothstep(0.17, 0.24, 0.24 - abs(ang)) * step(0.0, 1.0) * (1. - step(0.24, abs(ang)));
      if (abs(ang) < 0.22 && dl > R * 0.08) inside = 0.;
      if (inside <= 0.) continue;
      vec3 pc = mix(vec3(0.33, 0.56, 0.28), vec3(0.46, 0.66, 0.31), vnoise(q * 30. + float(i)));
      float lit = dot(normalize(vec3(slope.x * 3., 1., slope.y * 3.)), normalize(uSun));
      pc *= 0.78 + 0.35 * lit;
      pc = mix(pc, vec3(0.62, 0.78, 0.40), smoothstep(R * 0.72, R * 0.97, dl) * 0.6);        // sunny rim
      pc = mix(pc, vec3(0.24, 0.42, 0.26), smoothstep(R * 0.95, R, dl) * 0.7);
      pc *= 1. - 0.12 * smoothstep(0.6, 1., abs(sin(ang * 9.)) ) * smoothstep(R * 0.15, R * 0.5, dl); // veins
      pc = mix(pc, refl * 0.8, 0.08);
      col = mix(col, pc, inside);
    }
    // ------------------------------------------------ water-lily flowers (stand a little above their pads)
    for (int i = 0; i < 16; i++) {
      if (i >= uNPads) break;
      vec4 pd = uPads[i];
      if (pd.z >= 0.) continue;
      vec2 c = pd.xy + vec2(0.03, -0.02);
      vec2 vb = toView(c); if (vb.y < 0.8) continue;
      float s = uF / vb.y;
      vec2 cs = vec2(uRes.x * 0.5 + vb.x * s, uHor + (H_EYE - 0.035 - hgt * 0.) * s);
      vec2 q = (sp - cs) / s;   // metres, y down
      if (dot(q, q) > 0.012) continue;
      float rr = length(vec2(q.x, q.y * 1.6));
      float a = atan(q.y * 1.6, q.x);
      float petals = 0.055 * (0.55 + 0.45 * abs(cos(a * 4. + pd.w)));
      float cup = step(rr, petals) * step(q.y, 0.012);          // upper cup
      float back = step(length(vec2(q.x, (q.y - 0.01) * 3.2)), 0.07);  // flat outer petals
      float fl = max(cup, back);
      if (fl > 0.) {
        vec3 pc = mix(vec3(1., 0.97, 0.95), vec3(0.96, 0.70, 0.78), smoothstep(0.02, 0.065, rr) * 0.6);
        pc *= 0.86 + 0.18 * step(0., -q.x * sign(uSun.x + 1e-3));
        if (rr < 0.014 && q.y < 0.01) pc = vec3(1., 0.84, 0.32);
        col = pc;
        onWater = false;
      }
    }
    // ------------------------------------------------ shore stones (granite, painted in three tones)
    vec4 st = stones(w);
    if (st.x > 0.) {
      vec3 nrm = normalize(vec3(-st.z, 1.0, -st.w));
      vec3 sunW = normalize(uSun);
      float lam = dot(nrm, sunW) * 0.8 + 0.2 + (vnoise(w * 5.) - 0.5) * 0.06 - 0.25 * smoothstep(0.35, 0.0, st.x);
      vec3 base = mix(vec3(0.78, 0.73, 0.65), vec3(0.66, 0.65, 0.68), st.y);
      base = mix(base, vec3(0.84, 0.76, 0.62), step(0.8, st.y) * 0.7);
      // granite speckle, lichen and moss caps
      base *= 0.96 + 0.06 * step(0.6, hash12(floor(w * 120.))) + 0.05 * (vnoise(w * 40.) - 0.5);
      base = mix(base, vec3(0.86, 0.82, 0.62), smoothstep(0.8, 0.86, vnoise(w * 22. + st.y * 40.)) * 0.35);
      base = mix(base, vec3(0.50, 0.62, 0.33), smoothstep(0.8, 0.86, vnoise(w * 16. + st.y * 9.)) * step(0.55, st.y) * smoothstep(0.25, 0.6, st.x) * 0.8);
      vec3 lit = mix(base, vec3(1., 0.95, 0.80), 0.28);
      vec3 shd = mix(base * 0.72, vec3(0.42, 0.45, 0.62), 0.38);
      vec3 sc = mix(shd, base * 0.92, smoothstep(0.36, 0.42, lam));
      sc = mix(sc, lit, smoothstep(0.74, 0.8, lam));
      // wet dark skirt where the stone meets the water + bright meniscus
      float wet = smoothstep(0.16, 0.0, st.x);
      sc = mix(sc, sc * vec3(0.52, 0.55, 0.62), wet);
      sc = mix(sc, vec3(0.9, 0.95, 1.), smoothstep(0.035, 0.0, st.x) * 0.35);
      float aa = smoothstep(0., foot * 3.0 + 0.003, st.x);
      col = mix(col, sc, aa);
      if (aa > 0.5) onWater = false;
    }
  }
  // ------------------------------------------------ reeds (screen space, rooted in the world), with reflections
  for (int i = 0; i < 6; i++) {
    if (i >= uNReeds) break;
    vec4 rd = uReeds[i];
    vec2 vb = toView(rd.xy);
    if (vb.y < 0.6) continue;
    float s = uF / vb.y;                                   // px per metre
    vec2 base = vec2(uRes.x * 0.5 + vb.x * s, uHor + H_EYE * s);
    float u = (sp.x - base.x) / s;
    float hh = (base.y - sp.y) / s;                         // metres above the water (negative = reflection)
    float H = rd.z;
    if (abs(u) > 0.6 || hh > H * 1.15 || hh < -H * 1.15) continue;
    bool refl = hh < 0.;
    float hy = abs(hh);
    if (refl) { u += (sin(hy * 9. + uTime * 2.1) * 0.012 + 0.) ; }
    vec4 acc = vec4(0.);
    for (int k = 0; k < 9; k++) {
      float fk = float(k);
      float sd = hash12(vec2(rd.w, fk));
      float bh = H * (0.55 + 0.6 * sd);
      if (hy > bh) continue;
      float t = hy / bh;
      float sway = sin(uTime * (1.1 + sd * 0.6) + rd.w * 3. + fk) * 0.04 * (REDUCED_M) * uBreeze * 2. + sin(uTime * 0.7 + fk) * 0.01;
      float cx = (hash12(vec2(fk, rd.w + 2.)) - 0.5) * 0.36 + (sd - 0.5) * 0.5 * t * t + sway * t * t;
      float wid = mix(0.011, 0.002, t) * (0.8 + 0.5 * sd) + 0.6 / s;
      float dx = u - cx;
      if (abs(dx) < wid) {
        vec3 c = mix(vec3(0.27, 0.42, 0.22), vec3(0.62, 0.70, 0.30), t * 0.8);
        c = mix(c, c * 1.3 + vec3(0.06, 0.05, 0.), step(0., dx) * 0.6);  // lit side
        // cattail head on a few
        acc = vec4(c, 1.);
      }
      if (sd > 0.62 && abs(t - 0.83) < 0.07 && abs(dx) < wid * 2.6) acc = vec4(0.46, 0.30, 0.20, 1.);
    }
    if (acc.a > 0.) {
      vec3 c = acc.rgb;
      if (refl) { if (onWater) col = mix(col, c * vec3(0.62, 0.72, 0.78), 0.55); }
      else col = c;
    }
  }
  // ------------------------------------------------ dragonflies
  for (int i = 0; i < 2; i++) {
    vec4 f = uFly[i]; if (f.y <= 0.) continue;
    vec2 v = toView(f.xz); if (v.y < 0.8) continue;
    float s = uF / v.y;
    vec2 c = vec2(uRes.x * 0.5 + v.x * s, uHor + (H_EYE - f.y) * s);
    vec2 q = (sp - c) / s / 1.4;     // metres, y down (drawn a touch larger than life)
    if (dot(q, q) > 0.01) continue;
    q = rot(f.w) * q;
    float body = step(abs(q.y), 0.0028 + 0.002 * step(0.018, -q.x)) * step(abs(q.x + 0.004), 0.034);
    float flap = sin(uTime * 60. + float(i) * 2.) * 0.5 + 0.5;
    float wing = 0.;
    for (int k = 0; k < 2; k++) {
      float side = k == 0 ? 1. : -1.;
      vec2 w1 = q - vec2(-0.006, side * 0.016 * (0.6 + 0.4 * flap));
      wing = max(wing, 1. - smoothstep(0.8, 1., length(vec2(w1.x / 0.009, w1.y / 0.016))));
      vec2 w2 = q - vec2(0.006, side * 0.015 * (0.6 + 0.4 * flap));
      wing = max(wing, 1. - smoothstep(0.8, 1., length(vec2(w2.x / 0.008, w2.y / 0.015))));
    }
    col = mix(col, vec3(0.92, 0.96, 1.), wing * 0.45);
    col = mix(col, vec3(0.16, 0.42, 0.56), body);
  }
  // ------------------------------------------------ a fish leaping
  if (uJump.z >= 0.) {
    float ph = uJump.z;
    vec2 dir = vec2(sin(uJump.w), cos(uJump.w));
    vec2 gp = uJump.xy + dir * (ph - 0.5) * 0.55;
    float y = sin(3.14159 * ph) * 0.32;
    vec2 v = toView(gp);
    if (v.y > 1.) {
      float s = uF / v.y;
      vec2 c = vec2(uRes.x * 0.5 + v.x * s, uHor + (H_EYE - y) * s);
      vec2 q = (sp - c) / s;
      if (dot(q, q) < 0.06) {
        float pitch = atan(cos(3.14159 * ph) * 0.32 * 3.14159, 0.55);
        vec2 dv = rot(uYaw) * dir;
        float dirx = sign(dv.x + 1e-3);
        q = rot(-pitch * dirx) * q; q.x *= dirx;
        q /= 1.35; float body = length(vec2(q.x / 0.075, q.y / 0.022));
        vec2 tq = q + vec2(0.085, 0.);
        float tail = step(abs(tq.y), 0.028 * smoothstep(0.0, -0.035, tq.x)) * step(-0.04, tq.x) * step(tq.x, 0.0);
        float a = max(1. - smoothstep(0.85, 1., body), tail);
        vec3 fc = mix(vec3(0.85, 0.86, 0.80), vec3(0.32, 0.42, 0.42), smoothstep(-0.006, 0.01, -q.y));
        fc = mix(fc, vec3(0.86, 0.48, 0.52), smoothstep(0.004, 0.0, abs(q.y)) * 0.5);   // a pink stripe
        col = mix(col, fc, a);
        // droplets
        for (int k = 0; k < 5; k++) { vec2 dp = vec2(hash12(vec2(float(k), 1.)) - 0.5, hash12(vec2(float(k), 2.)) - 0.6) * 0.18 * (0.3 + ph); if (length(q - dp) < 0.009) col = mix(col, vec3(1.), 0.85); }
      }
    }
  }
  // gentle vignette + fade-in
  vec2 uvn = sp / uRes - 0.5;
  col *= 1. - 0.12 * dot(uvn, uvn) * 1.6;
  col = mix(vec3(0.87, 0.91, 0.95), col, uFade);
  o = vec4(col, 1.);
}`.replace('(REDUCED_M)', REDUCED ? '0.25' : '1.0');

const defs = HALF ? '' : '#define PACK\n';
const pre = (src) => src.replace('#version 300 es\n', '#version 300 es\n' + defs);
const simP = program(pre(SIM_FS));
const sceneP = program(pre(SCENE_FS));
const finalP = program(pre(FINAL_FS));

// ---------------------------------------------------------------- state
const S = {
  views: [], view: null, viewIdx: 0, tex: {}, clouds: null, cloudSize: [2400, 720],
  W: 0, H: 0, dpr: 1, hor: 0, scale0: 1, zoom: 1, cx: 0, yaw: 0, prevYaw: 0, f: 1,
  dom: [0, 0, 1, 1], simA: null, simB: null, fbA: null, fbB: null, sceneT: null, sceneF: null, sceneW: 0, sceneH: 0,
  labelsT: null, labelsCx: 0, labelsZoom: 1, labelsDirty: true,
  drops: [], time: 0, fade: 0, ready: false, life: null,
};

// ---------------------------------------------------------------- layout
function layout() {
  const cssW = innerWidth, cssH = innerHeight;
  const dprMax = TOUCH ? 1.75 : 2;
  S.dpr = Math.min(devicePixelRatio || 1, dprMax) * (S.quality || 1);
  S.W = Math.round(cssW * S.dpr); S.H = Math.round(cssH * S.dpr);
  canvas.width = S.W; canvas.height = S.H;
  const portrait = cssH > cssW;
  S.hor = Math.round(S.H * (portrait ? 0.5 : 0.56));
  if (!S.view) return;
  const V = S.view;
  S.scale0 = Math.max(S.W / (0.9 * V.span * PPD), 0.6 * S.hor / V.height);
  applyZoom();
  // sim domain: covers the screen at zoom 1 out to 30 m
  const f0 = PPD * 57.29578 * S.scale0;
  const z0 = 1.3, z1 = 30;
  const wx = Math.min(38, (S.W * 0.5) * z1 / f0 * 0.9);
  S.dom = [-wx, z0, 2 * wx, z1 - z0];
  S.shore = Math.max(2.1, Math.min(3.4, H_EYE * f0 / (0.84 * (S.H - S.hor))));
  // scene target (everything above the waterline), mip-mapped for blurry reflections
  if (S.sceneW !== S.W || S.sceneH !== S.hor) {
    if (S.sceneT) { gl.deleteTexture(S.sceneT); gl.deleteFramebuffer(S.sceneF); gl.deleteTexture(S.labelsT); }
    S.sceneW = S.W; S.sceneH = S.hor;
    S.sceneT = tex(S.W, S.hor, { mip: true }); S.sceneF = fbo(S.sceneT);
    gl.generateMipmap(gl.TEXTURE_2D);
    S.labelsT = tex(S.W, S.hor, { filter: gl.LINEAR });
    labelCanvas.width = S.W; labelCanvas.height = S.hor;
  }
  S.labelsDirty = true;
  if (!S.simA) makeSim();
}
function applyZoom() {
  const V = S.view;
  S.zoom = Math.min(2.6, Math.max(1, S.zoom));
  const scale = S.scale0 * S.zoom;
  const half = S.W * 0.5 / scale;
  S.cx = Math.min(V.width - half - 6, Math.max(half + 6, S.cx));
  if (half * 2 > V.width - 12) S.cx = V.width / 2;
  S.f = PPD * 57.29578 * scale;
  S.yaw = (S.cx - V.width / 2) / PPD * Math.PI / 180;
}
function makeSim() {
  const o = HALF ? { internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT, filter: gl.LINEAR } : { filter: gl.NEAREST };
  const zero = HALF ? null : new Uint8Array(SIM_N * SIM_N * 4).map((v, i) => (i % 2 === 0 ? 127 : 128));
  S.simA = tex(SIM_N, SIM_N, { ...o, data: zero }); S.simB = tex(SIM_N, SIM_N, { ...o, data: zero });
  S.fbA = fbo(S.simA); S.fbB = fbo(S.simB);
  if (HALF) for (const f of [S.fbA, S.fbB]) { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
}

// ---------------------------------------------------------------- labels (painted serif lettering, reflected faintly)
const labelCanvas = document.createElement('canvas');
const lg = labelCanvas.getContext('2d');
let labelHits = [];
let selected = null;
function drawLabels() {
  const V = S.view; if (!V) return;
  const scale = S.scale0 * S.zoom, W = S.W, Hh = S.hor, dpr = S.dpr;
  lg.clearRect(0, 0, W, Hh);
  labelHits = [];
  const toScreen = (p) => {
    const par = p.d < 2600 ? 0.085 : p.d < 9500 ? 0.035 : 0;
    const px = p.x - (S.cx - V.width / 2) * par;
    return [W / 2 + (px - S.cx) * scale, Hh - (V.height - p.y) * scale];
  };
  const placed = [];
  const maxN = S.zoom > 1.6 ? 40 : S.zoom > 1.25 ? 22 : 12;
  let n = 0;
  const fs = Math.round((TOUCH ? 15 : 17) * dpr * Math.min(1.25, 0.9 + S.zoom * 0.12));
  for (const p of V.places) {
    if (n >= maxN) break;
    if (p.pr < 2 && S.zoom < 1.4 && p.kind !== 'peak') continue;
    const [x, y] = toScreen(p);
    if (x < -40 || x > W + 40) continue;
    const isPeak = p.kind === 'peak';
    const font = isPeak ? `italic ${Math.round(fs * 0.86)}px "Iowan Old Style", Palatino, Georgia, serif` : `${p.pr >= 3 ? fs * 1.08 | 0 : fs}px "Iowan Old Style", Palatino, Georgia, serif`;
    lg.font = font;
    const text = isPeak ? p.name : p.name;
    const tw = lg.measureText(text).width;
    // try leader heights until it fits
    let ok = false, ly = 0, lx = 0;
    for (const lead of [26, 44, 62, 80, 98, 116].map(v => v * dpr)) {
      ly = y - lead; lx = Math.min(W - tw / 2 - 8 * dpr, Math.max(tw / 2 + 8 * dpr, x));
      if (ly < 70 * dpr) break;
      const box = [lx - tw / 2 - 6 * dpr, ly - fs, lx + tw / 2 + 6 * dpr, ly + 6 * dpr];
      if (!placed.some(b => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) { placed.push(box); ok = true; break; }
    }
    if (!ok) continue;
    n++;
    const sel = selected && selected.name === p.name;
    // leader line: a thin brushed ink line with a dot at the place
    lg.lineCap = 'round';
    lg.strokeStyle = 'rgba(255,250,236,0.55)'; lg.lineWidth = 2.6 * dpr;
    lg.beginPath(); lg.moveTo(x, y - 3 * dpr); lg.lineTo(x, ly + 5 * dpr); lg.stroke();
    lg.strokeStyle = sel ? 'rgba(120,40,40,0.9)' : 'rgba(46,44,96,0.72)'; lg.lineWidth = 1.1 * dpr;
    lg.beginPath(); lg.moveTo(x, y - 3 * dpr); lg.lineTo(x, ly + 5 * dpr); lg.stroke();
    lg.fillStyle = 'rgba(255,250,236,0.95)'; lg.beginPath(); lg.arc(x, y - 1 * dpr, (isPeak ? 2.2 : 2.8) * dpr, 0, 7); lg.fill();
    lg.fillStyle = sel ? 'rgba(150,40,40,0.95)' : 'rgba(46,44,96,0.85)'; lg.beginPath(); lg.arc(x, y - 1 * dpr, (isPeak ? 1.2 : 1.6) * dpr, 0, 7); lg.fill();
    lg.textAlign = 'center'; lg.textBaseline = 'alphabetic';
    lg.font = font;
    lg.lineJoin = 'round';
    lg.strokeStyle = 'rgba(46,52,104,0.55)'; lg.lineWidth = 3.2 * dpr; lg.strokeText(text, lx, ly);
    lg.fillStyle = sel ? '#fff6d8' : '#fffdf4'; lg.fillText(text, lx, ly);
    labelHits.push({ p, box: [lx - tw / 2 - 10 * dpr, ly - fs - 6 * dpr, lx + tw / 2 + 10 * dpr, Math.max(ly + 8 * dpr, y + 6 * dpr)], x });
  }
  gl.bindTexture(gl.TEXTURE_2D, S.labelsT);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, labelCanvas);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  S.labelsCx = S.cx; S.labelsZoom = S.zoom; S.labelsDirty = false;
}

// ---------------------------------------------------------------- views
const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.decoding = 'async'; i.onload = () => res(i); i.onerror = rej; i.src = src; });
async function loadView(idx) {
  const V = S.views[idx];
  PPD = V.ppd || PPD;
  const [far, mid, near] = await Promise.all(['far', 'mid', 'near'].map(l => loadImg('./pano/' + V.layers[l])));
  for (const k of ['far', 'mid', 'near']) if (S.tex[k]) gl.deleteTexture(S.tex[k]);
  S.tex = { far: imgTex(far), mid: imgTex(mid), near: imgTex(near) };
  S.view = V; S.viewIdx = idx;
  S.cx = V.start != null ? (V.start - (V.az - V.span / 2)) / V.span * V.width : V.width / 2; S.zoom = 1;
  layout();
  V.shoreScale = S.shore / 2.45;
  S.life = makeLife(V, idx);
  S.prevYaw = S.yaw;
  if (S.fbA) for (const f of [S.fbA, S.fbB]) { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.clearColor(HALF ? 0 : 127 / 255, HALF ? 0 : 128 / 255, HALF ? 0 : 127 / 255, HALF ? 0 : 128 / 255); gl.clear(gl.COLOR_BUFFER_BIT); }
  buildSign();
  S.labelsDirty = true;
}

// ---------------------------------------------------------------- signpost
const sign = $('#sign');
function buildSign() {
  sign.querySelectorAll('button').forEach(b => b.remove());
  const order = [S.viewIdx, ...S.views.map((_, i) => i).filter(i => i !== S.viewIdx)];
  order.forEach((i, k) => {
    const b = document.createElement('button');
    b.textContent = S.views[i].name.replace('Estany de ', '').replace('Estanyol de ', '').replace("Estany de l'", '');
    b.title = S.views[i].name;
    if (k === 0) b.className = 'cur'; else if (k % 2 === 0) b.className = 'left';
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (k === 0) { sign.classList.toggle('open'); return; }
      sign.classList.remove('open');
      switchView(i);
    });
    sign.appendChild(b);
  });
}
async function switchView(i) {
  $('#fade').classList.remove('off');
  hideCard();
  await new Promise(r => setTimeout(r, REDUCED ? 0 : 650));
  await loadView(i);
  requestAnimationFrame(() => $('#fade').classList.add('off'));
}

// ---------------------------------------------------------------- interaction
const pointers = new Map();
let dragMode = null, lastPinch = 0, moved = 0, downAt = 0, touchedWater = false;
function devXY(e) { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * S.dpr, (e.clientY - r.top) * S.dpr]; }
function waterPoint(x, y) { // device px → view-local water plane (m), or null
  const v = y - S.hor; if (v < 2) return null;
  const z = H_EYE * S.f / v; return [(x - S.W / 2) * z / S.f, z];
}
function drop(x, z, r, s) { if (S.drops.length < 12) S.drops.push([x, z, r, s]); }
export function dropWorld(X, Z, r, s) { const c = Math.cos(-S.yaw), sn = Math.sin(-S.yaw); drop(X * c + Z * sn, -X * sn + Z * c, r, s); }
let audio = null;
function plip(strength = 1, dist = 3) {
  try {
    if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
    const t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
    const f0 = 900 + Math.random() * 500;
    o.type = 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * 2.4, t + 0.07);
    const vol = Math.min(0.12, 0.08 * strength / Math.max(1, dist * 0.35));
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.2);
  } catch { /* audio is a nicety */ }
}
window.__plip = plip;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  const [x, y] = devXY(e);
  pointers.set(e.pointerId, { x, y, x0: x, y0: y });
  sign.classList.remove('open');
  moved = 0; downAt = performance.now();
  if (pointers.size === 2) { dragMode = 'pinch'; const [a, b] = [...pointers.values()]; lastPinch = Math.hypot(a.x - b.x, a.y - b.y); return; }
  const wp = waterPoint(x, y);
  if (wp && y > S.hor + 4) {
    dragMode = 'water';
    drop(wp[0], wp[1], 0.11 + Math.random() * 0.03, 2.2);
    plip(1, wp[1]);
    if (!touchedWater) { touchedWater = true; $('#hint').classList.add('off'); }
  } else dragMode = 'pan';
});
canvas.addEventListener('pointermove', (e) => {
  const [x, y] = devXY(e);
  const p = pointers.get(e.pointerId);
  if (!p) { canvas.classList.toggle('water', y > S.hor); return; }
  const dx = x - p.x, dy = y - p.y;
  moved += Math.hypot(dx, dy);
  if (dragMode === 'pinch' && pointers.size >= 2) {
    p.x = x; p.y = y;
    const [a, b] = [...pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (lastPinch > 0) { zoomAt((a.x + b.x) / 2, d / lastPinch); }
    lastPinch = d; return;
  }
  if (dragMode === 'pan') {
    S.cx -= dx / (S.scale0 * S.zoom); applyZoom();
  } else if (dragMode === 'water') {
    // a gentle wake along the finger
    const steps = Math.min(6, Math.ceil(Math.hypot(dx, dy) / (10 * S.dpr)));
    for (let k = 1; k <= steps; k++) {
      const wp = waterPoint(p.x + dx * k / steps, p.y + dy * k / steps);
      if (wp) drop(wp[0], wp[1], 0.07, Math.min(0.7, 0.06 + Math.hypot(dx, dy) / S.dpr * 0.008));
    }
  }
  p.x = x; p.y = y;
});
function endPointer(e) {
  const p = pointers.get(e.pointerId); pointers.delete(e.pointerId);
  if (!p) return;
  if (dragMode === 'pan' && moved < 8 * S.dpr && performance.now() - downAt < 450) tapAt(p.x0, p.y0);
  if (pointers.size === 0) dragMode = null;
  else if (dragMode === 'pinch') dragMode = 'pan';
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const [x] = devXY(e);
  if (e.ctrlKey || Math.abs(e.deltaY) > Math.abs(e.deltaX)) zoomAt(x, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
  else { S.cx += e.deltaX / (S.scale0 * S.zoom); applyZoom(); }
}, { passive: false });
addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') { S.cx -= 60 / S.zoom; applyZoom(); }
  if (e.key === 'ArrowRight') { S.cx += 60 / S.zoom; applyZoom(); }
  if (e.key === '+' || e.key === '=') zoomAt(S.W / 2, 1.15);
  if (e.key === '-') zoomAt(S.W / 2, 1 / 1.15);
});
function zoomAt(x, k) {
  const before = S.cx + (x - S.W / 2) / (S.scale0 * S.zoom);
  S.zoom *= k; applyZoom();
  S.cx = before - (x - S.W / 2) / (S.scale0 * S.zoom); applyZoom();
}
function tapAt(x, y) {
  for (const h of labelHits) {
    const sx = h.x !== undefined ? (S.cx - S.labelsCx) * S.scale0 * S.zoom : 0;
    const b = h.box;
    if (x + sx >= b[0] && x + sx <= b[2] && y >= b[1] && y <= b[3]) { showCard(h.p); return; }
  }
  hideCard();
}
const card = $('#card');
let cardTimer = 0;
function showCard(p) {
  selected = p; S.labelsDirty = true;
  card.querySelector('b').textContent = p.name;
  const km = p.d >= 1000 ? (p.d / 1000).toLocaleString('ca', { maximumFractionDigits: 1 }) + ' km' : Math.round(p.d / 10) * 10 + ' m';
  card.querySelector('.m').textContent = `${p.alt.toLocaleString('ca')} m · a ${km}${p.muni && p.muni !== p.name ? ' · ' + p.muni : ''}`;
  const first = ((p.desc || '').split(/(?<=\.)\s/)[0] || '').replace(/'/g, '’');
  card.querySelector('p').textContent = first;
  card.classList.add('on');
  clearTimeout(cardTimer); cardTimer = setTimeout(hideCard, 9000);
}
function hideCard() { card.classList.remove('on'); if (selected) { selected = null; S.labelsDirty = true; } }

// ---------------------------------------------------------------- frame
let last = performance.now(), acc = 0, hidden = false, frameN = 0, slowFrames = 0;
document.addEventListener('visibilitychange', () => { hidden = document.hidden; if (!hidden) { last = performance.now(); requestAnimationFrame(frame); } });
addEventListener('resize', () => { layout(); });

function step(dt) {
  const V = S.view;
  // sim steps at a fixed 60 Hz
  acc += Math.min(dt, 0.1);
  let n = 0;
  const dyawTotal = S.yaw - S.prevYaw;
  const nSteps = Math.min(4, Math.floor(acc * 60));
  acc -= nSteps / 60;
  gl.useProgram(simP.p);
  gl.viewport(0, 0, SIM_N, SIM_N);
  gl.uniform2f(simP.u.uTexel, 1 / SIM_N, 1 / SIM_N);
  gl.uniform4fv(simP.u.uDom, S.dom);
  gl.uniform1f(simP.u.uC2, 0.05);
  gl.uniform1f(simP.u.uDamp, 0.9965);
  gl.uniform1f(simP.u.uSeed, S.viewIdx * 1.7 + 0.3); gl.uniform1f(simP.u.uShore, S.shore);
  const life = S.life;
  gl.uniform4fv(simP.u.uPads, life.padsU); gl.uniform1i(simP.u.uNPads, life.nPads);
  for (n = 0; n < nSteps; n++) {
    const dd = new Float32Array(48);
    const k = n === 0 ? Math.min(12, S.drops.length) : 0;
    for (let i = 0; i < k; i++) dd.set(S.drops[i], i * 4);
    if (n === 0) S.drops.length = 0;
    gl.uniform4fv(simP.u.uDrops, dd); gl.uniform1i(simP.u.uNDrops, k);
    const dy = n === 0 ? dyawTotal : 0;
    gl.uniform1f(simP.u.uDYaw, dy);
    gl.uniform1f(simP.u.uYaw, S.yaw);
    gl.bindFramebuffer(gl.FRAMEBUFFER, S.fbB);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, S.simA); gl.uniform1i(simP.u.uState, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    [S.simA, S.simB] = [S.simB, S.simA]; [S.fbA, S.fbB] = [S.fbB, S.fbA];
  }
  if (nSteps > 0) S.prevYaw = S.yaw;
}
const dropsBuf = new Float32Array(48);
function render() {
  const V = S.view, scale = S.scale0 * S.zoom;
  // scene
  gl.useProgram(sceneP.p);
  gl.bindFramebuffer(gl.FRAMEBUFFER, S.sceneF);
  gl.viewport(0, 0, S.W, S.hor);
  const u = sceneP.u;
  gl.uniform2f(u.uRes, S.W, S.H); gl.uniform1f(u.uHor, S.hor); gl.uniform1f(u.uScale, scale); gl.uniform1f(u.uCx, S.cx); gl.uniform1f(u.uC0, V.width / 2);
  gl.uniform1f(u.uF, S.f); gl.uniform1f(u.uTime, S.time); gl.uniform1f(u.uHP, V.height); gl.uniform1f(u.uWP, V.width);
  gl.uniform2f(u.uCloudSize, S.cloudSize[0], S.cloudSize[1]);
  const bindT = (unit, t, loc) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(loc, unit); };
  bindT(0, S.tex.far, u.uFar); bindT(1, S.tex.mid, u.uMid); bindT(2, S.tex.near, u.uNear); bindT(3, S.clouds, u.uClouds);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.bindTexture(gl.TEXTURE_2D, S.sceneT); gl.generateMipmap(gl.TEXTURE_2D);
  // final
  gl.useProgram(finalP.p);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, S.W, S.H);
  const f = finalP.u, life = S.life;
  gl.uniform2f(f.uRes, S.W, S.H); gl.uniform1f(f.uHor, S.hor); gl.uniform1f(f.uScale, scale); gl.uniform1f(f.uF, S.f);
  gl.uniform1f(f.uTime, S.time); gl.uniform1f(f.uYaw, S.yaw); gl.uniform1f(f.uHP, V.height); gl.uniform1f(f.uLod, 0.35);
  gl.uniform1f(f.uSeed, S.viewIdx * 1.7 + 0.3); gl.uniform1f(f.uShore, S.shore);
  gl.uniform4fv(f.uDom, S.dom); gl.uniform2f(f.uSimTexel, 1 / SIM_N, 1 / SIM_N);
  gl.uniform3fv(f.uSun, life.sun);
  gl.uniform2fv(f.uWind, life.wind); gl.uniform1f(f.uBreeze, life.breeze);
  gl.uniform4fv(f.uPads, life.padsU); gl.uniform1i(f.uNPads, life.nPads);
  gl.uniform4fv(f.uReeds, life.reedsU); gl.uniform1i(f.uNReeds, life.nReeds);
  gl.uniform4fv(f.uFish, life.fishU); gl.uniform4fv(f.uJump, life.jumpU); gl.uniform4fv(f.uFly, life.flyU);
  gl.uniform1f(f.uFade, S.fade);
  gl.uniform2f(f.uLabelShift, -(S.cx - S.labelsCx) * scale, 0);
  bindT(0, S.sceneT, f.uScene); bindT(1, S.simA, f.uState); bindT(2, S.labelsT, f.uLabels);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}
let idleSkip = false, lastInteract = 0, labelTimer = 0;
function frame(now) {
  if (hidden) return;
  requestAnimationFrame(frame);
  if (!S.view) return;
  const interacting = pointers.size > 0 || S.drops.length > 0;
  if (interacting) lastInteract = now;
  // idle: ~30 fps
  if (!interacting && now - lastInteract > 1500) { idleSkip = !idleSkip; if (idleSkip) return; }
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  S.time += dt;
  S.fade = Math.min(1, S.fade + dt * 1.6);
  S.life.update(dt, S, dropWorld, plip);
  // labels: re-letter when the view settles (cheap shift while panning)
  const moving = Math.abs(S.cx - S.labelsCx) > 0.5 || Math.abs(S.zoom - S.labelsZoom) > 1e-3;
  if (S.labelsDirty || (moving && (pointers.size === 0 || now - labelTimer > 220))) { drawLabels(); labelTimer = now; }
  step(dt);
  render();
  frameN++;
  if (!S.ready && frameN > 2) { S.ready = true; document.documentElement.dataset.ready = 'true'; }
  // adaptive resolution if the device struggles
  if (dt > 0.05 && frameN > 30) { if (++slowFrames > 40 && (S.quality || 1) > 0.6) { S.quality = (S.quality || 1) * 0.8; slowFrames = 0; layout(); } } else slowFrames = Math.max(0, slowFrames - 1);
}

// ---------------------------------------------------------------- boot
(async () => {
  S.views = await (await fetch('./pano/views.json')).json();
  const cl = await loadImg('./pano/clouds.webp');
  S.clouds = imgTex(cl, gl.REPEAT); S.cloudSize = [cl.width, cl.height];
  const q = new URLSearchParams(location.search);
  const want = S.views.findIndex(v => v.id === q.get('v'));
  layout();
  await loadView(want >= 0 ? want : 0);
  $('#fade').classList.add('off');
  requestAnimationFrame(frame);
})();
window.__S = S;
