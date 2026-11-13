// GLSL for «Xàfec d'estiu»: GPU water particles on the real drainage field, and the painted view.
const H = '#version 300 es\nprecision highp float;\nprecision highp int;\n';

const NOISE = `
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, t = 0.; for (int i = 0; i < 4; i++){ t += a * vn(p); p = p * 2.03 + 17.1; a *= .5; } return t / .9375; }
`;

export const FULL_VS = H + `
out vec2 v_uv;
void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); v_uv = p; gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

// ---- particle update (MRT ping-pong). s0 = (x, y, vx, vy) world px ; s1 = (age, life, alive, kind)
export const SIM_FS = H + `
uniform sampler2D u_s0, u_s1, u_flow, u_pot;
uniform vec2 u_world; uniform float u_dt, u_rain, u_spawn; uniform vec3 u_cloud; uniform uint u_frame;
layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1;
uint ih(uint x){ x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float rnd(inout uint s){ s = ih(s); return float(s >> 8) / 16777216.; }
void main(){
  ivec2 ij = ivec2(gl_FragCoord.xy);
  vec4 s0 = texelFetch(u_s0, ij, 0), s1 = texelFetch(u_s1, ij, 0);
  uint seed = ih(uint(ij.x) * 1973u + uint(ij.y) * 9277u + u_frame * 26699u);
  if (s1.z < .5) {
    if (u_rain > 0. && rnd(seed) < u_spawn * u_dt * u_rain) {
      float a = rnd(seed) * 6.2831853, d = sqrt(rnd(seed)) * u_cloud.z;
      vec2 p = u_cloud.xy + vec2(cos(a), sin(a) * .85) * d;
      if (texture(u_pot, p / u_world).g > .5) {
        float k = rnd(seed);
        float life = k < .5 ? .6 + rnd(seed) * 1.8 : 4. + rnd(seed) * 6.;
        o0 = vec4(p, 0., 0.); o1 = vec4(0., life, 1., k); return;
      }
    }
    o0 = s0; o1 = s1; return;
  }
  vec2 p = s0.xy, v = s0.zw, uv = p / u_world, px = 1. / u_world;
  vec3 f = texture(u_flow, uv).rgb;
  vec2 dir = f.xy * 2. - 1.;
  float acc = f.b;
  float sl = texture(u_pot, uv).b * 1.275;
  float pr = texture(u_pot, uv + vec2(px.x, 0.)).r, pl = texture(u_pot, uv - vec2(px.x, 0.)).r;
  float pd = texture(u_pot, uv + vec2(0., px.y)).r, pu = texture(u_pot, uv - vec2(0., px.y)).r;
  vec2 gp = vec2(pr - pl, pd - pu);
  float chan = smoothstep(.42, .62, acc);
  float speed = mix(16., 38., clamp(sl * 2.2, 0., 1.)) + chan * 34.;
  vec2 target = dir * speed + gp * 340. * (1. - chan * .4);
  v = mix(v, target, 1. - exp(-u_dt * 6.));
  p += v * u_dt;
  float age = s1.x + u_dt, life = s1.y;
  if (chan > .55) life = max(life, age + 3.);
  bool dead = age > life || age > 70. || texture(u_pot, p / u_world).g < .5 || p.x < 1. || p.y < 1. || p.x > u_world.x - 1. || p.y > u_world.y - 1.;
  o0 = vec4(p, v); o1 = vec4(age, life, dead ? 0. : 1., s1.w);
}`;

// particles splatted as points into world-space textures (trail / wetness)
export const PTS_VS = H + `
uniform sampler2D u_s0, u_s1; uniform vec2 u_world; uniform int u_pw; uniform float u_size;
out float v_a;
void main(){
  ivec2 ij = ivec2(gl_VertexID % u_pw, gl_VertexID / u_pw);
  vec4 s0 = texelFetch(u_s0, ij, 0), s1 = texelFetch(u_s1, ij, 0);
  if (s1.z < .5) { gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 1.; v_a = 0.; return; }
  gl_Position = vec4(s0.xy / u_world * 2. - 1., 0., 1.);
  gl_PointSize = u_size;
  v_a = smoothstep(0., .4, s1.x) * (1. - smoothstep(s1.y - .6, s1.y, s1.x));
}`;
export const PTS_FS = H + `
in float v_a; uniform vec4 u_amt; out vec4 o;
void main(){ float r = length(gl_PointCoord * 2. - 1.); o = u_amt * v_a * clamp(1. - r, 0., 1.); }`;

// multiply-fade pass (blend: dst * constant)
export const FADE_FS = H + `out vec4 o; void main(){ o = vec4(0.); }`;

// rain splat into wetness (additive)
export const SPLAT_FS = H + NOISE + `
in vec2 v_uv; uniform vec2 u_world; uniform vec3 u_cloud; uniform vec4 u_amt; out vec4 o;
void main(){
  vec2 w = v_uv * u_world;
  vec2 d = (w - u_cloud.xy) / u_cloud.z; d.y /= .85;
  float r = length(d) + (fbm(w * .08) - .5) * .35;
  o = u_amt * smoothstep(1.05, .35, r);
}`;

// one-off: periodic noise texture (R = 4-octave fbm over 32 cells, G = value noise over 64 cells)
export const NOISEGEN_FS = H + `
in vec2 v_uv; out vec4 o;
float hp(vec2 i, float P){ i = mod(i, P); vec3 q = fract(vec3(i.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vp(vec2 p, float P){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hp(i, P), hp(i+vec2(1,0), P), f.x), mix(hp(i+vec2(0,1), P), hp(i+vec2(1,1), P), f.x), f.y); }
void main(){
  vec2 p = v_uv * 32.; float a = .5, t = 0., P = 32.;
  for (int i = 0; i < 4; i++) { t += a * vp(p, P); p *= 2.; P *= 2.; a *= .5; }
  o = vec4(t / .9375, vp(v_uv * 64., 64.), 0., 1.);
}`;

// ---- the painted view ----
export const VIEW_FS = H + NOISE + `
in vec2 v_uv;
uniform sampler2D u_base, u_flow, u_trail, u_wet, u_pot, u_noise;
uniform vec2 u_world, u_res, u_center; uniform float u_scale, u_time;
uniform vec3 u_cloud; uniform float u_rain, u_sun, u_mist, u_shadows, u_cloudA; uniform vec4 u_puff[3];
out vec4 o;
float nf(vec2 p){ return texture(u_noise, p / 32.).r; }
float nv(vec2 p){ return texture(u_noise, p / 64.).g; }
vec3 paperCol(vec2 w, vec2 sc){
  float g = nf(w * .9) * .55 + nv(sc * .55) * .45;
  float stain = nf(w * .012 + 3.1);
  vec3 c = vec3(.957, .925, .846) - (g - .5) * .05;
  c = mix(c, c * vec3(.97, .965, 1.), smoothstep(.55, .75, stain));
  return c;
}
void main(){
  vec2 sc = gl_FragCoord.xy;
  vec2 w = u_center + (sc - u_res * .5) * vec2(1., -1.) / u_scale;
  vec2 uv = w / u_world;
  vec4 base = texture(u_base, uv);
  vec3 col = base.rgb;
  float lum = dot(col, vec3(.3, .59, .11));
  vec4 wt = texture(u_wet, uv);
  float wet = clamp(wt.r, 0., 1.3);
  float green = clamp((col.g - max(col.r, col.b)) * 6. + .3, 0., 1.);
  // soaked ground: deeper, lusher green, a little blue in the shade
  vec3 lush = col * vec3(.64, .80, .72);
  lush = mix(vec3(dot(lush, vec3(.3, .59, .11))), lush, 1.28) + vec3(-.01, .015, .0) * green;
  col = mix(col, lush, min(wet, 1.) * .9);
  // wet sheen glints while it is soaked
  // drifting fair-weather cloud shadows (blue-violet)
  float cs = smoothstep(.56, .78, nf(w * .0065 + vec2(u_time * .006, u_time * .0025)));
  float psh = 0.;
  for (int k = 0; k < 3; k++) {
    vec4 p = u_puff[k];
    vec2 d = (w - p.xy) / vec2(p.z, p.z * .62);
    psh += smoothstep(1., .25, length(d) + (nf(w * .012 + float(k) * 7.) - .5) * .35) * p.w;
  }
  col *= mix(vec3(1.), vec3(.80, .82, .97), clamp(cs * .3 * u_shadows + psh * .6, 0., .7));
  // the shower's shadow
  vec2 cd = (w - u_cloud.xy) / (u_cloud.z * 1.6);
  float csh = u_cloudA > 0. ? smoothstep(1.2, .2, length(cd) + (nf(w * .05) - .5) * .4) * u_cloudA : 0.;
  col *= mix(vec3(1.), vec3(.70, .73, .90), csh * .62);
  // sunshine after the rain
  col = mix(col, col * vec3(1.06, 1.04, .94) + vec3(.035, .03, .0), u_sun);
  // flowers open where the rain soaked the meadows, as it dries
  float bloom = clamp(wt.g - wt.r * .95, 0., 1.);
  float meadow = green * step(.36, lum) * (1. - smoothstep(.45, .6, texture(u_flow, uv).b));
  float fvis = smoothstep(2.6, 4.5, u_scale);
  if (bloom * meadow * fvis > .01) {
    vec2 fc = w * .55, ci = floor(fc), fr = fract(fc) - .5;
    float hh = h21(ci + 11.3);
    vec2 off = (vec2(h21(ci + 7.1), h21(ci + 3.3)) - .5) * .5;
    float open = clamp(bloom * meadow * 2.4 - hh * 1.6, 0., 1.);
    vec2 q = fr - off; float r = length(q);
    float k = h21(ci + 1.7);
    vec3 fcol = k < .35 ? vec3(1., .98, .94) : k < .6 ? vec3(1., .83, .28) : k < .8 ? vec3(.98, .6, .78) : vec3(.70, .58, .93);
    float ang = atan(q.y, q.x) + hh * 6.;
    float petals = .75 + .25 * cos(ang * 5.);
    float sz = .27 * open * petals;
    float on = step(.02, open) * fvis;
    col *= 1. - .22 * smoothstep(sz + .09, sz, length(q - vec2(.03, .04))) * on;
    float fa = smoothstep(sz + .035, sz - .01, r) * on;
    col = mix(col, fcol, fa);
    col = mix(col, vec3(1., .80, .28), smoothstep(.08, .0, r) * fa * step(k, .35));
  }
  // running water: halo, body, bright core
  float tr = texture(u_trail, uv).r;
  vec2 tx = 1.5 / u_world;
  float halo = (textureLod(u_trail, uv + vec2(tx.x, 0.), 1.5).r + textureLod(u_trail, uv - vec2(tx.x, 0.), 1.5).r
              + textureLod(u_trail, uv + vec2(0., tx.y), 1.5).r + textureLod(u_trail, uv - vec2(0., tx.y), 1.5).r) * .25;
  vec3 glow = vec3(.27, .62, .98);
  col = mix(col, col * .8 + vec3(.09, .24, .40), smoothstep(.04, .35, halo) * .5);
  col = mix(col, glow, smoothstep(.10, .5, tr) * .9);
  float shimmer = .75 + .25 * sin(u_time * 7. + w.x * .9 - w.y * .7);
  col = mix(col, vec3(.86, .97, 1.), smoothstep(.7, 2.4, tr) * .9 * shimmer);
  // river glints (idle, sunny): small round twinkles
  float riv = texture(u_flow, uv).b;
  float rg = smoothstep(.62, .76, riv);
  if (rg > 0.) {
    vec2 gc = w * .8, gi = floor(gc), gf = fract(gc) - .5;
    float gh = h21(gi + 5.5);
    float tw = pow(max(0., sin(u_time * (1.2 + gh) + gh * 40.)), 12.);
    float gr = length(gf - (vec2(h21(gi + 2.), h21(gi + 9.)) - .5) * .6);
    col += vec3(1., .98, .9) * smoothstep(.16, .0, gr) * tw * step(.55, gh) * rg * (.6 + .4 * u_sun) * smoothstep(1.5, 3., u_scale);
  }
  // rising mist after the shower
  float mist = u_mist * smoothstep(.1, .7, wet) * smoothstep(.35, .75, nf(w * .022 + vec2(u_time * .015, -u_time * .03)));
  col = mix(col, vec3(.96, .95, 1.), clamp(mist * .75, 0., .55));
  // paper
  vec3 paper = paperCol(w, sc);
  col = mix(paper, col, base.a);
  float grain = .965 + .07 * nv(w * 3.2) + .03 * (nv(sc * .9) - .5);
  col *= mix(1., grain, .7);
  // warm vignette
  vec2 q = sc / u_res - .5;
  col *= mix(1., .9, smoothstep(.35, .85, length(q * vec2(u_res.x / u_res.y, 1.) * 1.2)));
  o = vec4(col, 1.);
}`;

// screen-space textured quad (cloud sprite) – premultiplied
export const SPRITE_VS = H + `
in vec4 a; uniform vec2 u_res; out vec2 v_uv;
void main(){ v_uv = a.zw; gl_Position = vec4(a.xy / u_res * 2. - 1., 0., 1.); }`;
export const SPRITE_FS = H + `
in vec2 v_uv; uniform sampler2D u_tex; uniform float u_a; out vec4 o;
void main(){ o = texture(u_tex, v_uv) * u_a; }`;

// rain streaks & ripples (one stream of colored triangles; a.z = local coord for rings)
export const FX_VS = H + `
in vec4 a; in vec4 c; uniform vec2 u_res; out vec4 v_c; out vec2 v_l;
void main(){ v_c = c; v_l = a.zw; gl_Position = vec4(a.xy / u_res * 2. - 1., 0., 1.); }`;
export const FX_FS = H + `
in vec4 v_c; in vec2 v_l; out vec4 o;
void main(){
  float a;
  if (v_l.x > 15.) { // rain veil: soft sides, streaky, fading to the ground
    float x = (v_l.x - 21.); float side = 1. - x * x;
    float st = .55 + .45 * sin(gl_FragCoord.x * .45 + sin(gl_FragCoord.y * .02) * 2.);
    a = side * side * (1. - v_l.y * .8) * st;
  }
  else if (v_l.x > 5.) { a = 1. - abs(v_l.y * 2. - 1.); a = a * a; }  // streak: soft across its width
  else { float r = length(v_l); a = smoothstep(.62, .82, r) * smoothstep(1., .88, r) + .18 * smoothstep(.8, 0., r); }
  o = vec4(v_c.rgb, 1.) * v_c.a * a;
}`;

// rainbow, sun beams
export const SKY_FS = H + NOISE + `
uniform vec2 u_res; uniform vec3 u_bow; uniform float u_bowA, u_sun, u_time; out vec4 o;
vec3 spec(float t){ // t: 0 outer red -> 1 inner violet
  vec3 c = mix(vec3(.95,.32,.30), vec3(1.,.62,.25), smoothstep(0.,.2,t));
  c = mix(c, vec3(1.,.92,.35), smoothstep(.18,.38,t));
  c = mix(c, vec3(.45,.85,.42), smoothstep(.36,.56,t));
  c = mix(c, vec3(.32,.62,.98), smoothstep(.55,.76,t));
  c = mix(c, vec3(.56,.40,.88), smoothstep(.76,.98,t));
  return c;
}
void main(){
  vec2 sc = gl_FragCoord.xy;
  vec4 acc = vec4(0.);
  if (u_bowA > .002) {
    vec2 d = (sc - u_bow.xy) / u_bow.z;
    float r = length(d);
    float up = smoothstep(-.12, .55, d.y);         // feet fade into the land
    float paint = .75 + .5 * fbm(sc * .012 + vec2(u_time * .02, 0.));
    float t = (1. - r) / .15;                       // primary band
    if (t > 0. && t < 1.) { float a = sin(t * 3.14159) * .72 * up * paint * u_bowA; acc += vec4(spec(t) * a, a); }
    float t2 = (r - 1.28) / .13;                    // faint secondary, reversed
    if (t2 > 0. && t2 < 1.) { float a = sin(t2 * 3.14159) * .16 * up * paint * u_bowA; acc += vec4(spec(1. - t2) * a, a); }
    float inside = smoothstep(.85, .6, r) * up * .07 * u_bowA; acc += vec4(vec3(1.) * inside, inside);
  }
  if (u_sun > .002) { // soft beams from the upper left
    vec2 s = vec2(-.15, 1.15) * u_res;
    vec2 d = sc - s; float ang = atan(d.y, d.x);
    float ray = pow(vn(vec2(ang * 22., u_time * .05)), 3.) * .9 + pow(vn(vec2(ang * 9. + 3., u_time * .03)), 2.) * .4;
    float fall = smoothstep(1.4, .1, length(d) / length(u_res));
    float a = ray * fall * .16 * u_sun; acc += vec4(vec3(1., .96, .8) * a, a);
  }
  o = acc;
}`;
