// GLSL ES 3.00 sources for «Nit d'estiu». All lighting is linear HDR; tonemapping happens in the composite pass.

const COMMON = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uMoon;          // 1 = full moon, 0 = new moon
uniform vec3 uMoonDir;        // visible moon direction (to the moon)
uniform vec3 uLightDir;       // moonlight direction used for shading
uniform vec3 uCamPos;

float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float hash13(vec3 p3) { p3 = fract(p3 * .1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y); }
float vnoise3(vec3 p) { vec3 i = floor(p), f = fract(p); vec3 u = f * f * (3. - 2. * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), u.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), u.x), u.y),
             mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), u.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), u.x), u.y), u.z); }
const mat2 ROT = mat2(1.6, 1.2, -1.2, 1.6);
float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = ROT * p; a *= .5; } return s; }
float fbm3(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = ROT * p; a *= .5; } return s; }
float fbm3d(vec3 p) { float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * vnoise3(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= .5; } return s; }

vec3 moonCol() { return vec3(.62, .74, 1.0) * mix(.16, 1.0, uMoon); }

// night atmosphere colour seen along a direction (shared by sky, fog and reflections)
vec3 atmos(vec3 d) {
  float el = d.y;
  vec3 zen = mix(vec3(.0025, .004, .016), vec3(.005, .010, .036), uMoon);
  vec3 hor = mix(vec3(.010, .016, .042), vec3(.022, .038, .092), uMoon);
  vec3 c = mix(hor, zen, pow(clamp(el, 0., 1.), .45));
  if (el < 0.) c = mix(hor, hor * .7, clamp(-el * 4., 0., 1.));
  // the last warm afterglow of the midsummer sunset, low in the north-west
  vec2 gw = normalize(vec2(-.87, -.50));
  float wa = max(0., dot(normalize(d.xz + 1e-5), gw)) * smoothstep(.05, .3, length(d.xz));
  c += vec3(.16, .07, .028) * (pow(wa, 6.) + .22 * pow(wa, 1.5)) * exp(-max(el, 0.) * 10.) * smoothstep(-.25, .02, el);
  // moon glow in the haze
  float md = max(0., dot(d, uMoonDir));
  c += vec3(.08, .10, .18) * (pow(md, 16.) * .35 + pow(md, 120.) * .6) * uMoon;
  return c;
}
`;

export const fullVS = /* glsl */ `#version 300 es
layout(location=0) in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * .5 + .5; gl_Position = vec4(aPos, 0., 1.); }
`;

// ------------------------------------------------------------------ terrain
export const terrainVS = /* glsl */ `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uVP;
out vec3 vPos;
void main() { vPos = aPos; gl_Position = uVP * vec4(aPos, 1.); }
`;

export const terrainFS = /* glsl */ `#version 300 es
${COMMON}
uniform sampler2D tN;   // nx, nz, sdf, shadow
uniform sampler2D tC;   // forest, water, rock, tone
uniform sampler2D tL;   // village glow, curvature, mist, water proximity
uniform vec2 uWorld;    // grid size (px)
uniform float uHS;      // world units per metre
uniform float uCloudY;
uniform vec4 uFire;     // bonfire position + intensity
uniform vec4 uSelGlow;  // selected village xyz + amount
in vec3 vPos;
out vec4 frag;

vec3 waterShade(vec3 n0, vec3 V, float dist) {
  vec2 q = vPos.xz * .8;
  float t = uTime * .5;
  vec2 rip = vec2(vnoise(q + vec2(t, -t * .7)) - .5, vnoise(q * 1.3 + vec2(-t * .8, t)) - .5) * .18;
  rip *= .7 / (1. + dist * .004);
  vec3 n = normalize(vec3(rip.x, 1., rip.y));
  vec3 R = reflect(-V, n);
  R.y = abs(R.y);
  vec3 c = atmos(R) * 1.15 + vec3(.010, .016, .03);
  float g = max(0., dot(R, uMoonDir));
  c += moonCol() * (pow(g, 400.) * 7. + pow(g, 40.) * .7 + pow(g, 6.) * .10);
  return c;
}

void main() {
  vec2 uv = (vPos.xz + uWorld * .5) / uWorld;
  vec4 a = texture(tN, uv), b = texture(tC, uv), l = texture(tL, uv);
  float sd = (a.z * 255. - 128.) / 8.;
  vec3 n = vec3(a.x * 2. - 1., 0., a.y * 2. - 1.); n.y = sqrt(max(.02, 1. - dot(n.xz, n.xz))); n = normalize(n);
  vec3 dpx = dFdx(vPos), dpy = dFdy(vPos);
  vec3 ng = normalize(cross(dpy, dpx));
  if (sd < .5) n = normalize(mix(ng, n, clamp(sd + .5, 0., 1.)));
  float elev = vPos.y / uHS;
  vec3 Vd = uCamPos - vPos; float dist = length(Vd); vec3 V = Vd / dist;
  float pxw = length(dpx) + length(dpy);   // world size of a pixel → painterly LOD

  float forest = b.r, water = b.g, rock = b.b, tone = b.a;
  float curv = (l.g * 255. - 128.) * 2.;
  float shadow = a.w;

  // --- painted albedo
  float n1 = fbm3(vPos.xz * .05), n2 = vnoise(vPos.xz * .35);
  float alpine = smoothstep(1850., 2250., elev + (n1 - .5) * 220.);
  vec3 meadow = mix(vec3(.036, .094, .088), vec3(.070, .150, .118), smoothstep(.15, .75, tone + (n2 - .5) * .25));
  // hay fields & cut meadows on the plain read lighter under the moon
  float hay = smoothstep(.62, .9, tone) * (1. - alpine) * smoothstep(1500., 1150., elev);
  meadow = mix(meadow, vec3(.15, .18, .13), hay * .75);
  meadow = mix(meadow, vec3(.075, .110, .125), alpine);
  {
    float plain = smoothstep(1420., 1250., elev) * smoothstep(.75, .9, n.y) * (1. - alpine);
    if (plain > 0.) {
      float an = vnoise(vPos.xz * .015) * 3.1;
      vec2 fp = mat2(cos(an), sin(an), -sin(an), cos(an)) * vPos.xz * vec2(.26, .44);
      vec2 fi = floor(fp), ff = fract(fp); float f1 = 9., f2 = 9.; vec2 id = fi;
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
        vec2 o = vec2(i, j); vec2 c = o + hash22(fi + o) * .9 + .05 - ff; float dd = dot(c, c);
        if (dd < f1) { f2 = f1; f1 = dd; id = fi + o; } else if (dd < f2) f2 = dd;
      }
      float ph = hash12(id);
      float lodF = 1. - smoothstep(.2, .8, pxw);
      meadow *= 1. + (ph - .5) * .26 * plain * (.3 + .7 * lodF);
      meadow = mix(meadow, vec3(.12, .145, .10), step(.84, ph) * plain * .55 * (.4 + .6 * lodF));
      float border = 1. - smoothstep(.0, .05 + pxw * .05, sqrt(f2) - sqrt(f1));
      meadow = mix(meadow, vec3(.012, .035, .04), border * plain * lodF * step(.55, hash12(id + 7.)) * .45);
    }
  }
  vec3 forestC = vec3(.012, .036, .046);
  vec3 rockC = mix(vec3(.13, .15, .20), vec3(.20, .23, .30), n2);
  vec3 alb = meadow;
  alb = mix(alb, rockC, smoothstep(.15, .6, rock + alpine * .25 * (1. - forest)));
  float fo = smoothstep(.30, .42, forest + (n1 - .5) * .25 + (n2 - .5) * .08) * (1. - alpine * .7);
  alb = mix(alb, forestC, fo);

  // --- light
  float ndl = dot(n, uLightDir);
  float lit = smoothstep(-.12, .80, ndl);
  lit = mix(lit, floor(lit * 3. + .5) / 3., .25);           // a hint of painted banding
  lit *= 1. - shadow * .8;
  float ao = clamp(1. + curv * .006, .45, 1.25);
  vec3 amb = mix(vec3(.010, .018, .045), vec3(.025, .040, .095), uMoon) * (.55 + .45 * n.y) * ao;
  vec3 col = alb * (amb * .95 + moonCol() * lit * 1.0);

  // forest canopies: dark domes with silver rims on the moon side (only when they are big enough on screen)
  float clumpLod = 1. - smoothstep(.5, 1.6, pxw);
  if (fo > .05) {
    vec2 g = vPos.xz * 1.1; vec2 gi = floor(g), gf = fract(g);
    float best = 9.; vec2 bo = vec2(0.);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(i, j); vec2 c = o + hash22(gi + o) * .8 + .1 - gf; float d = dot(c, c); if (d < best) { best = d; bo = c; }
    }
    vec3 cn = normalize(vec3(-bo.x * 1.4, .7, -bo.y * 1.4) + n * .6);
    float rim = smoothstep(.45, .9, dot(cn, uLightDir)) * smoothstep(.45, .05, best);
    vec3 crown = moonCol() * vec3(.40, .55, .62) * rim * .05 * fo * (1. - shadow * .7);
    col += crown * clumpLod;
    col *= mix(1., .6 + .5 * sqrt(best), clumpLod * fo);
    // far away: a soft silvery sheen on the lit side of forested slopes
    col += moonCol() * vec3(.10, .16, .20) * fo * pow(max(0., ndl), 2.) * .12 * (1. - clumpLod) * (1. - shadow);
  }
  // silver rim where a forest edge faces the moon
  {
    float fAhead = texture(tC, uv + uLightDir.xz / uWorld * 2.2).r;
    float edge = smoothstep(.08, .30, forest - fAhead) * fo * (1. - fo) * 4.;
    col += moonCol() * vec3(.30, .42, .50) * edge * .07 * smoothstep(-.1, .4, ndl) * (1. - shadow * .8);
  }
  // ridges catch the moon
  col += moonCol() * vec3(.18, .22, .30) * smoothstep(20., 70., curv) * smoothstep(.0, .5, ndl) * .25 * (1. - shadow);

  // snow patches in the high north-facing hollows glow softly
  float snow = smoothstep(2520., 2700., elev + (fbm3(vPos.xz * .12) - .5) * 300.) * smoothstep(-.1, .3, -n.z + .1) * smoothstep(.75, .55, 1. - n.y + .2);
  snow *= smoothstep(-10., -40., -curv) + .3;
  col = mix(col, vec3(.30, .40, .62) * (.35 + .9 * lit) * mix(.45, 1., uMoon) + vec3(.012, .018, .04), clamp(snow, 0., 1.) * .9);

  // cliffs of the floating island: blue-grey strata, lit edge
  if (sd < .2) {
    float k = clamp((.2 - sd) * .5, 0., 1.);
    float streak = .7 + .3 * fbm3(vec2((vPos.x + vPos.z) * .5, vPos.y * .15));
    float strata = .8 + .2 * sin(vPos.y * 1.3 + fbm3(vPos.xz * .25) * 5.);
    vec3 cliff = mix(vec3(.016, .022, .040), vec3(.034, .042, .068), smoothstep(.45, .75, fbm3(vPos.xz * .2 + vPos.y * .05))) * streak * strata * (amb.b * 12. + moonCol().b * smoothstep(-.1, .7, dot(ng, uLightDir)) * 1.2);
    col = mix(col, cliff, k);
  }

  // rivers & lakes: silver ribbons
  float w = smoothstep(.30, .55, water);
  if (w > 0.) col = mix(col, waterShade(n, V, dist), w);
  // a faint moonlit bank along the water
  col += vec3(.05, .08, .10) * smoothstep(.05, .3, water) * (1. - w) * .3 * uMoon;

  // warm lamplight pooling around villages
  vec3 lamp = vec3(1., .52, .18);
  col += lamp * pow(l.r, 1.6) * .10 * (.3 + alb.g * 6.);
  // the selected village glows warmer
  { float d = length(vPos.xz - uSelGlow.xz); col += lamp * uSelGlow.w * .10 * exp(-d * d * .02); }
  // bonfire light
  { vec3 fd = uFire.xyz - vPos; float d2 = dot(fd, fd);
    col += vec3(1., .45, .12) * uFire.w * (max(0., dot(n, fd * inversesqrt(d2))) * .7 + .3) / (1. + d2 * .9) * 1.2; }

  // valley mist glowing faintly under the moon
  float mistField = fbm3(vPos.xz * vec2(.012, .02) + vec2(uTime * .008, uTime * .003)) + .25 * vnoise(vPos.xz * .08 - uTime * .01);
  float mist = l.b * smoothstep(.36, .80, mistField) * min(.85, .30 / max(.05, V.y)) * .9;
  col = mix(col, vec3(.15, .20, .32) * mix(.4, 1., uMoon) + lamp * l.r * .12, mist);

  // clouds piling up against the island's flanks
  {
    float cn = fbm3(vPos.xz * .07 + vec2(uTime * .006, -uTime * .004));
    float collar = smoothstep(-.5, -7., sd + (cn - .5) * 9.) * smoothstep(uCloudY + 30. + cn * 14., uCloudY + 6., vPos.y);
    vec3 cc = mix(vec3(.042, .058, .112), vec3(.16, .20, .31) * mix(.3, 1., uMoon), clamp(smoothstep(-.3, .8, dot(ng, uLightDir)) * .6 + cn * .5, 0., 1.));
    col = mix(col, cc, collar);
  }
  // sea of clouds swallowing the base of the island
  float sea = smoothstep(uCloudY + 16. + (fbm3(vPos.xz * .04 + uTime * .003) - .5) * 14., uCloudY - 1., vPos.y);
  col = mix(col, vec3(.045, .062, .12) * mix(.45, 1., uMoon), sea);

  // aerial perspective: far = bluer, paler
  float fog = 1. - exp(-dist * .00045);
  col = mix(col, atmos(normalize(vec3(-V.x, .03 + max(.0, .15 - length(V.xz)), -V.z))), fog * .85);
  frag = vec4(col, 1.);
}
`;

// ------------------------------------------------------------------ sea of clouds
export const seaVS = /* glsl */ `#version 300 es
layout(location=0) in vec2 aPos;
uniform mat4 uVP;
uniform float uCloudY, uTime;
out vec3 vPos;
float h(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5), b = fract(sin(dot(i + vec2(1, 0), vec2(127.1, 311.7))) * 43758.5);
  float c = fract(sin(dot(i + vec2(0, 1), vec2(127.1, 311.7))) * 43758.5), d = fract(sin(dot(i + vec2(1, 1), vec2(127.1, 311.7))) * 43758.5);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y); }
void main() {
  vec3 p = vec3(aPos.x, uCloudY, aPos.y);
  vec2 q = p.xz * .006 + vec2(uTime * .002, 0.);
  p.y += (h(q) * .7 + h(q * 2.3) * .3) * 16. - 8.;
  vPos = p; gl_Position = uVP * vec4(p, 1.);
}
`;

export const seaFS = /* glsl */ `#version 300 es
${COMMON}
uniform float uCloudY;
in vec3 vPos;
out vec4 frag;
float billowN(vec2 p, float lod) {
  float s = 0., a = .55;
  for (int i = 0; i < 5; i++) { float n = vnoise(p); s += a * n * n * (3. - 2. * n) * (i < 2 ? 1. : lod); p = ROT * p + vec2(3.1, 1.7); a *= .5; }
  return s;
}
void main() {
  vec3 Vd = uCamPos - vPos; float dist = length(Vd); vec3 V = Vd / dist;
  vec2 p = vPos.xz * .0085 + vec2(uTime * .002, uTime * .0008);
  float lod = 1. - smoothstep(500., 2200., dist);
  vec2 warp = vec2(vnoise(p * .45 + 3.), vnoise(p * .45 + 9.)) - .5;
  float h0 = billowN(p + warp * 2.2, lod) * .95 + vnoise(p * .3) * .3;
  // world-space gradient from screen derivatives (cheap normal)
  vec2 dx = dFdx(vPos.xz), dy = dFdy(vPos.xz); float hx = dFdx(h0), hy = dFdy(h0);
  float det = dx.x * dy.y - dx.y * dy.x;
  vec2 g = abs(det) > 1e-6 ? vec2(hx * dy.y - hy * dx.y, hy * dx.x - hx * dy.x) / det : vec2(0.);
  vec3 n = normalize(vec3(-g.x * 18. * lod, 1., -g.y * 18. * lod));
  float lit = smoothstep(-.2, .8, dot(n, uLightDir));
  float puff = smoothstep(.30, .85, h0);
  vec3 gap = vec3(.020, .030, .064), shade = vec3(.042, .058, .112), top = vec3(.16, .20, .31) * mix(.3, 1., uMoon);
  vec3 col = mix(gap, mix(shade, top, lit), puff);
  vec3 D = -V;
  float fwd = pow(max(0., dot(normalize(D.xz + 1e-4), normalize(uMoonDir.xz))), 6.) * smoothstep(.0, .3, length(D.xz));
  col += moonCol() * fwd * .07 * (.4 + puff) * uMoon;
  float fog = 1. - exp(-dist * .00045 - dist * dist * 2e-8);
  col = mix(col, atmos(normalize(vec3(D.x, max(.0, .15 - length(D.xz)), D.z) + vec3(0., 1e-4, 0.))), clamp(fog, 0., 1.));
  frag = vec4(col, 1.);
}
`;

// ------------------------------------------------------------------ sky
export const skyVS = /* glsl */ `#version 300 es
layout(location=0) in vec2 aPos;
uniform mat4 uInvVP;
out vec3 vDir;
void main() {
  vec4 w = uInvVP * vec4(aPos, 1., 1.);
  vDir = w.xyz / w.w;
  gl_Position = vec4(aPos, 1., 1.);
}
`;

export const skyFS = /* glsl */ `#version 300 es
${COMMON}
uniform float uPix;      // radians per pixel
uniform vec4 uMeteorA;   // start dir + progress
uniform vec4 uMeteorB;   // end dir + alpha
uniform vec3 uPole;      // milky way pole
in vec3 vDir;
out vec4 frag;

vec3 starLayer(vec3 d, float cells, float prob, float bright, float seed) {
  float az = atan(d.z, d.x), el = asin(clamp(d.y, -1., 1.));
  vec2 g = vec2(az * cells / 6.2831853 * 2., el * cells / 3.14159 );
  float cl = max(.2, cos(el));
  g.x *= cl;
  vec2 gi = floor(g), gf = fract(g);
  float h = hash12(gi + seed);
  if (h > prob) return vec3(0.);
  vec2 c = hash22(gi + seed * 1.7) * .7 + .15;
  vec2 dd = (gf - c);
  float cellRad = 3.14159 / cells;                  // angular size of one cell (radians)
  float r = length(dd) * cellRad / uPix;            // distance in pixels
  float m = pow(hash12(gi + seed + 7.), 6.);        // power-law magnitude
  float tw = .65 + .35 * sin(uTime * (2. + h * 9.) + h * 80.);
  float core = exp(-r * r * .9);
  vec3 tint = mix(vec3(.75, .85, 1.25), vec3(1.25, 1.0, .75), hash12(gi + seed + 3.));
  return tint * core * bright * (.15 + m * 3.) * tw;
}

void main() {
  vec3 d = normalize(vDir - uCamPos);
  vec3 col = atmos(d);
  float el = d.y;
  float above = smoothstep(-.02, .06, el);
  float clear = mix(.55, 1.15, 1. - uMoon);             // more stars without the moon

  // milky way: a soft cloudy band across the sky with dark dust lanes
  vec3 pole = uPole;
  float bd = dot(d, pole);
  float band = exp(-bd * bd * 22.);
  float mw = fbm3d(d * 5.5) ; float dust = fbm3d(d * 11. + 4.);
  float milky = band * smoothstep(.28, .66, mw) * (1. - smoothstep(.45, .75, dust) * .75 * exp(-bd * bd * 120.));
  col += vec3(.10, .105, .14) * milky * clear * 2.2 * above;
  col += vec3(.022, .024, .040) * band * clear * above;

  // stars
  vec3 st = starLayer(d, 260., .30, .9, 1.3) + starLayer(d, 110., .45, 2.4, 7.1) + starLayer(d, 520., .28 + band * .5, .45, 3.9);
  col += st * clear * above * smoothstep(.0, .25, el + .05);

  // the moon: a big painterly disc with a halo
  vec3 md = uMoonDir;
  vec3 rt = normalize(cross(md, vec3(0., 1., 0.))), up = cross(rt, md);
  float R = .045;
  vec2 q = vec2(dot(d, rt), dot(d, up)) / R;
  float r = length(q);
  float cosm = dot(d, md);
  if (cosm > 0.) {
    float edge = 1. - smoothstep(1. - uPix / R * 1.5, 1. + uPix / R * 1.5, r);
    float maria = fbm3(q * 1.7 + 3.) ;
    vec3 surf = mix(vec3(1.25, 1.22, 1.08), vec3(.62, .68, .80), smoothstep(.42, .66, maria) * .85);
    surf *= .80 + .20 * sqrt(max(0., 1. - r * r));
    surf += vec3(.25, .22, .15) * smoothstep(.6, .9, vnoise(q * 9.)) * .3;
    float cres = smoothstep(.96, 1.04, length(q - vec2(-.20, .09)));
    vec3 newm = col * .82 + vec3(.002, .003, .006) + surf * cres * .9;
    vec3 disc = mix(newm, surf * 1.05, uMoon);
    // clouds that cross the moon are drawn below; disc first
    col = mix(col, disc, edge);
    float halo = exp(-max(0., r - 1.) * 3.) * .10 + exp(-max(0., r - 1.) * .6) * .025;
    col += vec3(.55, .65, .90) * halo * (1. - edge) * mix(.08, 1., uMoon);
  }

  // long moonlit cloud banks drifting across the sky, silver-lined where they face the moon
  if (el > -.01 && el < .42) {
    vec3 drift = vec3(uTime * .004, 0., uTime * .0015);
    vec3 cp = vec3(d.x * 4.2, el * 26., d.z * 4.2) + drift;
    float shape = smoothstep(.0, .06, el) * (1. - smoothstep(.20, .40, el));
    float clearMoon = .45 * pow(max(0., cosm), 500.);
    float dens = fbm3d(cp) + .35 * fbm3d(cp * 3.1 + 5.) - .78 + shape * .22 - clearMoon;
    if (dens > -.08) {
      vec3 toM = normalize(md - d * dot(md, d) + 1e-5);
      vec3 d2 = normalize(d + toM * .012);
      float el2 = asin(clamp(d2.y, -1., 1.));
      vec3 cp2 = vec3(d2.x * 4.2, el2 * 26., d2.z * 4.2) + drift;
      float shape2 = smoothstep(.0, .06, el2) * (1. - smoothstep(.20, .40, el2));
      float dens2 = fbm3d(cp2) + .35 * fbm3d(cp2 * 3.1 + 5.) - .78 + shape2 * .22 - clearMoon;
      float a = smoothstep(.0, .07, dens);
      float nearMoon = pow(max(0., cosm), 90.) * 1.6 + pow(max(0., cosm), 12.) * .25;
      float lining = smoothstep(.0, .06, dens - dens2) * (1. - smoothstep(.04, .16, dens));
      vec3 body = mix(vec3(.008, .012, .028), vec3(.024, .034, .070), smoothstep(-.02, .25, el)) * mix(.55, 1., uMoon);
      body += moonCol() * .02 * smoothstep(.05, .25, dens) * uMoon;
      vec3 cc = body + moonCol() * uMoon * (lining * (.05 + nearMoon * 1.3) + nearMoon * .10 * (1. - smoothstep(.0, .25, dens)));
      col = mix(col, cc, a * .95);
    }
  }

  // an occasional shooting star
  if (uMeteorB.w > 0.) {
    vec3 hd = normalize(mix(uMeteorA.xyz, uMeteorB.xyz, uMeteorA.w));
    vec3 tl = normalize(mix(uMeteorA.xyz, uMeteorB.xyz, max(0., uMeteorA.w - .3)));
    vec3 ab = hd - tl; float t = clamp(dot(d - tl, ab) / dot(ab, ab), 0., 1.);
    float dd = length(d - (tl + ab * t)) / uPix;
    col += vec3(.8, .9, 1.2) * exp(-dd * dd * .5) * t * t * uMeteorB.w * 4. * above;
  }
  frag = vec4(col, 1.);
}
`;

// ------------------------------------------------------------------ emissive points: windows, towers, lanterns, fire, sparks
export const lightsVS = /* glsl */ `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aCol;    // rgb HDR colour, a = kind (0 window, 1 tower, 2 lantern, 3 flame, 4 spark)
layout(location=2) in vec4 aPar;    // world size, phase, flicker, village id
uniform mat4 uVP;
uniform float uTime, uPxScale, uMinPx, uSel, uSelAmt;
out vec3 vCol;
out float vKind;
void main() {
  vec3 p = aPos; float kind = aCol.a, ph = aPar.y; float I = 1.; float size = aPar.x; vec3 c = aCol.rgb;
  if (kind < .5) {
    // windows: most steady, a few flicker like a hearth or a television
    float f = step(.82, fract(ph * 13.7));
    I = 1. - aPar.z * f * (.35 + .35 * sin(uTime * (3. + ph * 5.) + ph * 40.) * sin(uTime * 1.7 + ph * 9.));
  } else if (kind < 2.5) {
    I = .9 + .1 * sin(uTime * 2. + ph * 30.);
  } else if (kind < 3.5) {
    float l = fract(uTime * (1.0 + .7 * fract(ph * 7.1)) + ph);
    p += vec3(sin(ph * 50. + uTime * 4.) * .18 * l, l * 1.9, cos(ph * 31. + uTime * 3.3) * .18 * l);
    size *= 1. - l * .65;
    c = mix(vec3(9., 6.5, 2.6), vec3(6., 1.4, .25), smoothstep(0., .8, l));
    I = (1. - l) * (.8 + .2 * sin(uTime * 23. + ph * 9.));
  } else {
    float l = fract(uTime * (.16 + .14 * fract(ph * 5.3)) + ph);
    p += vec3(sin(ph * 20. + l * 7.) * .9 * l + l * l * 4., l * 11. * (.6 + .4 * fract(ph * 3.3)), cos(ph * 13. + l * 5.) * .9 * l - l * l * 2.);
    I = (1. - l) * (1. - l) * (.4 + .6 * step(.4, fract(uTime * 6. + ph * 17.)));
  }
  if (abs(aPar.w - uSel) < .5) { I *= 1. + 2.2 * uSelAmt; size *= 1. + .4 * uSelAmt; }
  vec4 cp = uVP * vec4(p, 1.);
  float px = size * uPxScale / max(cp.w, .01);
  float s = max(px, uMinPx);
  I *= max(.22, min(1., (px * px) / (s * s)));
  gl_PointSize = s * 4.;
  vCol = c * I; vKind = kind;
  cp.z -= .0015 * cp.w;
  gl_Position = cp;
}
`;

export const lightsFS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vCol;
in float vKind;
out vec4 frag;
void main() {
  vec2 q = gl_PointCoord * 2. - 1.;
  q *= 4.;                                  // core occupies the central quarter of the sprite
  float r2 = dot(q, q);
  float core = vKind < .5 ? exp(-pow(max(abs(q.x) * 1.15, abs(q.y)), 4.) * 1.6) : exp(-r2 * 1.4);
  float halo = exp(-r2 * .28) * .16 + exp(-sqrt(r2) * 1.1) * .05;
  float a = core + halo;
  if (a < .003) discard;
  frag = vec4(vCol * a, 1.);
}
`;

// ------------------------------------------------------------------ fireflies (one draw call)
export const fliesVS = /* glsl */ `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aPar;    // phase, rate, drift radius, warmth
uniform mat4 uVP;
uniform float uTime, uPxScale, uMinPx, uMoon;
out vec3 vCol;
void main() {
  float ph = aPar.x, t = uTime;
  vec3 p = aPos;
  float r = aPar.z;
  p += vec3(sin(t * .31 + ph * 6.28) + .5 * sin(t * .73 + ph * 17.), .45 * sin(t * .47 + ph * 11.), cos(t * .27 + ph * 9.) + .5 * cos(t * .61 + ph * 23.)) * r;
  // slow waves of synchronised blinking roll across the meadows
  float wave = dot(aPos.xz, vec2(.021, .013));
  float cyc = fract(t * aPar.y + ph + wave * .35);
  float on = smoothstep(0., .07, cyc) * (1. - smoothstep(.10, .38, cyc));
  float I = .05 + on;
  vec3 c = mix(vec3(2.8, 5.4, 1.0), vec3(5.0, 4.8, 1.2), aPar.w) * mix(1.25, 1., uMoon);
  vec4 cp = uVP * vec4(p, 1.);
  float px = .21 * uPxScale / max(cp.w, .01);
  float s = max(px, uMinPx);
  I *= max(.10, min(1., (px * px) / (s * s))) * (1. - .55 * smoothstep(250., 1100., cp.w));
  gl_PointSize = s * 4.;
  vCol = c * I;
  gl_Position = cp;
}
`;

export const fliesFS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vCol;
out vec4 frag;
void main() {
  vec2 q = (gl_PointCoord * 2. - 1.) * 4.;
  float r2 = dot(q, q);
  float a = exp(-r2 * 1.3) + exp(-r2 * .25) * .12;
  if (a < .004) discard;
  frag = vec4(vCol * a, 1.);
}
`;

// ------------------------------------------------------------------ bloom + composite
export const downFS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D tSrc;
uniform vec2 uTexel;     // source texel size
uniform float uPrefilter;
in vec2 vUv;
out vec4 frag;
vec3 pf(vec3 c) {
  float br = max(c.r, max(c.g, c.b));
  float thr = .45, knee = .35;
  float soft = clamp(br - thr + knee, 0., 2. * knee); soft = soft * soft / (4. * knee + 1e-4);
  return c * max(soft, br - thr) / max(br, 1e-4);
}
void main() {
  vec2 o = uTexel;
  vec3 s = texture(tSrc, vUv).rgb * 4.;
  s += texture(tSrc, vUv + vec2(-o.x, -o.y)).rgb + texture(tSrc, vUv + vec2(o.x, -o.y)).rgb
     + texture(tSrc, vUv + vec2(-o.x, o.y)).rgb + texture(tSrc, vUv + vec2(o.x, o.y)).rgb;
  s /= 8.;
  if (uPrefilter > .5) s = pf(s);
  frag = vec4(min(s, vec3(200.)), 1.);
}
`;

export const upFS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uWeight;
in vec2 vUv;
out vec4 frag;
void main() {
  vec2 o = uTexel;
  vec3 s = texture(tSrc, vUv + vec2(-o.x * 2., 0.)).rgb + texture(tSrc, vUv + vec2(o.x * 2., 0.)).rgb
         + texture(tSrc, vUv + vec2(0., -o.y * 2.)).rgb + texture(tSrc, vUv + vec2(0., o.y * 2.)).rgb;
  s += (texture(tSrc, vUv + vec2(-o.x, o.y)).rgb + texture(tSrc, vUv + vec2(o.x, o.y)).rgb
      + texture(tSrc, vUv + vec2(-o.x, -o.y)).rgb + texture(tSrc, vUv + vec2(o.x, -o.y)).rgb) * 2.;
  frag = vec4(s / 12. * uWeight, 1.);
}
`;

export const compFS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D tScene, tBloom;
uniform float uBloom, uExposure, uTime, uScale;
uniform vec2 uRes;
in vec2 vUv;
out vec4 frag;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
float h(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  vec3 c = texture(tScene, vUv).rgb * uScale;
  vec3 b = texture(tBloom, vUv).rgb * uScale;
  c += b * uBloom;
  c += vec3(.002, .004, .012);                         // blue-lifted shadows
  vec2 v = vUv - .5; v.x *= uRes.x / uRes.y;
  float vig = smoothstep(1.05, .25, length(v * vec2(.9, 1.)));
  c *= mix(.62, 1., vig);
  c = aces(c * uExposure);
  // gentle grade: blues in the shadows, warm in the lights
  float l = dot(c, vec3(.299, .587, .114));
  c = mix(c, c * vec3(.86, .96, 1.18), (1. - smoothstep(.0, .45, l)) * .5);
  c = pow(c, vec3(1. / 2.2));
  c += (h(gl_FragCoord.xy + fract(uTime) * 61.) - .5) / 255. * 1.6;   // dither against banding
  frag = vec4(c, 1.);
}
`;
