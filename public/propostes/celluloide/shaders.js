// Every pixel of the picture is decided here. No map library, no engine:
// a height field, a handful of procedural textures and a painter's palette.

const hex = (h) => {
  const n = parseInt(h.slice(1), 16);
  return `vec3(${((n >> 16) / 255).toFixed(3)}, ${(((n >> 8) & 255) / 255).toFixed(3)}, ${((n & 255) / 255).toFixed(3)})`;
};
const palette = (o) => Object.entries(o).map(([k, v]) => `const vec3 ${k} = ${hex(v)};`).join('\n');

// The gouache box.
const PAINT = palette({
  M_SUN: '#b9d868', M_MID: '#8ccb5c', M_DEEP: '#62b25a',          // meadow
  A_SUN: '#d3df84', A_MID: '#a9cf6c',                             // high pasture
  F_0: '#4f9f55', F_1: '#7cc45c', F_2: '#b4d966', F_3: '#e9d273', F_4: '#f3e3a2', // field patchwork
  HEDGE: '#3d7f55',
  T_DARK: '#1c5248', T_MID: '#2d6c50', T_LIT: '#4b935c', T_HI: '#86bd68',        // fir woods
  R_LIGHT: '#e4dce6', R_MID: '#c2bbd6', R_DARK: '#9f99c0',        // rock
  SNOW: '#ffffff',
  WATER: '#4fa9e6', WATER_HI: '#a8dcf6',
  ROOF: '#d2603f', ROOF_SH: '#a4463c', WALL: '#fff1d2', LANE: '#ead9ae',
  FL_W: '#fffdf0', FL_Y: '#ffe060', FL_P: '#f7a3c4', FL_L: '#b9a2ee',
  CLIFF_A: '#e6d0ae', CLIFF_B: '#d2b9a8', CLIFF_C: '#a79dcb',
  SHADE: '#7f8fe0', SHADE_DEEP: '#4a5a9c',
  SUNLIGHT: '#fff3c4',
  MIST: '#f4f6ff', MIST_SH: '#b7c3ee',
  SEA_LIT: '#f3f6ff', SEA_SH: '#dde4fb', SEA_DEEP: '#c6d1f6',
  SKY_ZEN: '#2f7fdc', SKY_MID: '#4f9ae6', SKY_LOW: '#9ccdf3', SKY_HOR: '#f6efd9',
  C_LIT: '#fffef8', C_HALF: '#e6ebfb', C_SHADE: '#aebdec', C_DEEP: '#8b9cd6',
});

// Brush noise that keeps roughly the same size on screen at any zoom, yet is
// anchored to the ground: two neighbouring octaves, cross-faded.
const BRUSH = `
vec4 brush(vec2 w, float lw, float px){
  float l0 = floor(lw), f = lw - l0, T = exp2(l0);
  float lod = max(0., log2(256. * px / T));
  vec4 a = textureLod(uNoise, w / T + fract(l0 * .618) * vec2(1., .6), lod);
  vec4 b = textureLod(uNoise, w / (2. * T) + fract((l0 + 1.) * .618) * vec2(1., .6), max(0., lod - 1.));
  return (mix(a, b, f) - .5) / sqrt(f * f + (1. - f) * (1. - f)) + .5;
}`;

export const QUAD_VS = `#version 300 es
layout(location=0) in vec2 aPos;
out vec2 vUv;
void main(){ vUv = aPos * .5 + .5; gl_Position = vec4(aPos, 0., 1.); }`;

// ───────────────────────── start-up bakes ─────────────────────────

// Normals, the cast shadow of the low sun and ridge/gully curvature.
export const RELIEF_FS = `#version 300 es
precision highp float;
uniform sampler2D uH; uniform vec3 uSun; uniform float uExag, uKm;
in vec2 vUv; out vec4 o;
const vec2 PX = 1. / vec2(1280., 1024.);
float H(vec2 uv){ return texture(uH, uv).r * uExag; }
void main(){
  float h0 = H(vUv), hl = H(vUv - vec2(PX.x, 0.)), hr = H(vUv + vec2(PX.x, 0.)), hu = H(vUv - vec2(0., PX.y)), hd = H(vUv + vec2(0., PX.y));
  vec3 n = normalize(vec3(hl - hr, 2. * uKm, hu - hd));
  vec2 dir = normalize(uSun.xz); float rise = uSun.y / length(uSun.xz);
  float sh = 1., t = .09;
  for (int i = 0; i < 80; i++) {
    float hh = H(vUv + dir * (t / uKm) * PX);
    sh = min(sh, (h0 + .012 + rise * t - hh) / t * 7.);
    t = t * 1.06 + .03;
  }
  float curv = (hl + hr + hu + hd - 4. * h0) / uKm;
  o = vec4(n.x * .5 + .5, n.z * .5 + .5, clamp(sh, 0., 1.), clamp(.5 - curv * .9, 0., 1.));
}`;

// Reads the orthophoto as information (never shown): where the woods are,
// how light or golden a field is, where parcels meet, where there is water.
export const CLASS_FS = `#version 300 es
precision highp float;
uniform sampler2D uPhoto, uSector, uH, uSplat;
in vec2 vUv; out vec4 o;
const vec2 PP = 1. / vec2(2560., 2048.);
float lum(vec3 c){ return dot(c, vec3(.3, .59, .11)); }
void main(){
  vec3 c0 = texture(uPhoto, vUv).rgb;
  vec3 cl = texture(uPhoto, vUv - vec2(PP.x, 0.)).rgb, cr = texture(uPhoto, vUv + vec2(PP.x, 0.)).rgb;
  vec3 cu = texture(uPhoto, vUv - vec2(0., PP.y)).rgb, cd = texture(uPhoto, vUv + vec2(0., PP.y)).rgb;
  vec3 c = (c0 * 2. + cl + cr + cu + cd) / 6.;
  vec3 wide = (textureLod(uPhoto, vUv, 2.5).rgb + c) * .5;
  float s = texture(uSector, vUv).r;                       // which photo: 1 = baixa, 0 = alta
  float mean = mix(.352, .262, s), sd = .132;
  vec3 avg = mix(vec3(.353, .360, .305), vec3(.290, .262, .181), s);
  float Ln = (lum(c) - mean) / sd, Lw = (lum(wide) - mean) / sd;
  vec3 cb = c / avg;
  float warm = cb.r - cb.g;                                // > 0 straw and stubble, < 0 grass
  float h = texture(uH, vUv).r;
  vec2 e = vec2(1.5 / 1280., 0.);
  float sx = texture(uH, vUv + e.xy).r - texture(uH, vUv - e.xy).r, sz = texture(uH, vUv + e.yx * 1.25).r - texture(uH, vUv - e.yx * 1.25).r;
  float slope = length(vec2(sx, sz)) / (3. * .0564);        // rise over run
  float flatland = smoothstep(1.38, 1.26, h) * smoothstep(.2, .09, slope);
  // woods: dark in the photo, between the plain and the tree line
  float forest = smoothstep(-.3, -.85, Lw * .6 + Ln * .4);
  forest *= smoothstep(2.45, 2.2, h);
  forest *= mix(1., smoothstep(-.75, -1.25, Lw), flatland);
  // field tone: 0 deep green … 1 pale straw
  float tone = clamp(.5 + Ln * .26 + warm * 1.1, 0., 1.);
  // parcel edges
  float ed = length(vec2(lum(cr) - lum(cl), lum(cd) - lum(cu))) / sd;
  float hedge = smoothstep(.55, 1.5, ed);
  // tarns: dead flat and dark, up high
  float water = smoothstep(.02, .008, slope) * smoothstep(-.75, -1.15, Ln) * smoothstep(1.55, 1.65, h);
  float built = texture(uSplat, vUv).r;
  float evidence = smoothstep(.1, 1., Ln) * (1. - smoothstep(.1, .5, abs(warm)));
  built = clamp(built * (.75 + .5 * evidence), 0., 1.);
  o = vec4(forest, tone, hedge, .5 + .5 * built - .5 * water);
}`;

// ───────────────────────── the valley ─────────────────────────

export const TERRAIN_VS = `#version 300 es
layout(location=0) in vec2 aPos;                // z11 pixel coordinates
uniform sampler2D uH;                           // R = metres/1000, G = signed distance to the outline (px)
uniform mat4 uVP; uniform vec3 uEye; uniform vec4 uG;  // bend, exaggeration, km per px, base level
uniform vec2 uFwd;                              // where the camera looks, on the ground
out vec3 vW; out vec2 vUv; out float vDist; out float vHm;
void main(){
  vec2 uv = aPos / vec2(1280., 1024.);
  vec2 hs = texture(uH, uv).rg;
  float h = mix(uG.w, hs.r, smoothstep(-2.6, -.6, hs.g));   // the edge falls away as a cliff
  vec3 w = vec3(aPos.x * uG.z, h * uG.y, aPos.y * uG.z);
  float d2 = dot(w.xz - uEye.xz, uFwd); d2 *= d2;
  vec3 p = vec3(w.x, w.y - uG.x * d2 * d2, w.z);           // the world rolls away from the viewer
  gl_Position = uVP * vec4(p, 1.);
  vW = w; vUv = uv; vDist = distance(p, uEye); vHm = h;
}`;

export const TERRAIN_FS = `#version 300 es
precision highp float;
uniform sampler2D uH, uRelief, uClass, uNoise, uDabs;
uniform vec3 uEye, uSun, uHaze;
uniform vec4 uP;                                // time, radians per pixel, horizon distance, sea level
uniform vec4 uG;                                // bend, exaggeration, km per px, base level
uniform float uDebug; uniform vec2 uFwd;
in vec3 vW; in vec2 vUv; in float vDist; in float vHm;
out vec4 o;
${PAINT}
const vec2 INV_WORLD = 1. / (vec2(1280., 1024.) * .0564);

float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }

${BRUSH}
// The same idea for dabs (tree crowns, roofs, flowers): cell size in km.
void dabs(vec2 w, float cell, float px, out vec4 a, out vec4 b, out float f){
  float lw = log2(cell * 20.), l0 = floor(lw); f = lw - l0; float T = exp2(l0);
  float lod = max(0., log2(512. * px / T));
  a = textureLod(uDabs, w / T + fract(l0 * .618) * vec2(.7, 1.), lod);
  b = textureLod(uDabs, w / (2. * T) + fract((l0 + 1.) * .618) * vec2(.7, 1.), max(0., lod - 1.));
}
vec3 crown(vec4 d, vec2 sunxz, out float dome){
  vec2 off = d.rg * 2. - 1.;
  dome = 1. - smoothstep(0., .62, d.b);
  float side = dot(off, sunxz);
  vec3 c = T_MID;
  c = mix(c, T_DARK, smoothstep(.5, .3, dome + side * .7));
  c = mix(c, T_LIT, smoothstep(.06, .12, side) * smoothstep(.25, .38, dome));
  c = mix(c, T_HI, smoothstep(.2, .25, side) * smoothstep(.5, .6, dome) * step(.45, d.a));
  return c;
}
// A house: a two-tone roof and a cream wall on the side that faces the viewer.
vec4 house(vec4 d, vec2 sunxz, vec2 fwd, float built, float thr){
  vec2 off = d.rg * 2. - 1.; float a = floor(d.a * 4.) * .7 + .3;
  mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a));
  vec2 r = R * off;
  float box = max(abs(r.x) * .78, abs(r.y)), wallBox = max(abs(r.x) * .78, abs((R * (off + fwd * .16)).y));
  float here = step(thr, built + (fract(d.a * 9.7) - .5) * .3) * step(fract(d.a * 5.3), .72);
  float sz = .2 + .09 * fract(d.a * 3.1);
  vec2 sideN = vec2(0., sign(r.y)) * R;
  vec3 c = mix(ROOF_SH, ROOF, step(0., dot(sideN, sunxz)));
  float roof = 1. - smoothstep(sz, sz + .03, box), wall = (1. - smoothstep(sz + .01, sz + .04, wallBox)) * (1. - roof);
  c = mix(c, WALL, wall);
  return vec4(c, here * max(roof, wall));
}

void main(){
  float seaY = uP.w, px = vDist * uP.y;         // px: kilometres covered by one pixel here
  float dxz = dot(vW.xz - uEye.xz, uFwd);            // distance ahead of the eye

  vec4 n = brush(vW.xz, log2(px * 300.), px);
  vec4 nB = brush(vW.xz + 31.7, log2(px * 300.) + 2., px);
  vec2 warp = (n.rg - .5) * max(px * 8., .035) + (nB.rg - .5) * .03;   // never let the data's own grid show
  vec2 wuv = vUv + warp * INV_WORLD;
  vec4 rel = texture(uRelief, vUv + warp * .6 * INV_WORLD, .5);
  vec4 cls = texture(uClass, wuv), cls2 = textureLod(uClass, wuv, max(2., log2(px / .0282) + 2.));   // a broader reading of the same data
  vec2 hs = texture(uH, vUv).rg;

  // behind the curve of the world, or sunk in the cloud sea: not painted
  float Hs = uEye.y - seaY, rise = vW.y - seaY;
  float bent = uG.x * dxz * dxz * dxz * dxz;
  float m = (Hs - rise + bent) / max(dxz, 1e-3), sStar = pow(max(m, 0.) / (4. * uG.x), 1. / 3.);
  if (dxz > 0. && sStar < dxz && .75 * m * sStar > Hs) discard;
  float mistY = seaY + .1 + (nB.b - .5) * .5;
  if (vW.y < mistY - .12 && hs.g < 0.) discard;

  vec3 N = vec3(rel.r * 2. - 1., 0., rel.g * 2. - 1.);
  N.y = sqrt(max(.02, 1. - N.x * N.x - N.z * N.z)); N = normalize(N);
  float forestD = mix(cls.r, cls2.r, smoothstep(.03, .008, px)), tone = cls.g, hedge = cls.b, tone2 = cls2.g;   // up close, read the data more broadly
  float built = clamp(cls.a * 2. - 1., 0., 1.), water = clamp(1. - cls.a * 2., 0., 1.);
  float h = vHm, hN = h + (nB.b - .5) * .24 + (n.b - .5) * .07;
  float slope = 1. - N.y;
  vec2 sunxz = normalize(uSun.xz);

  // ── meadow: three greens, laid on in dabs
  float md = n.b * .55 + nB.b * .45;
  vec3 col = mix(M_MID, M_SUN, smoothstep(.49, .53, md));
  col = mix(col, M_DEEP, smoothstep(.36, .33, md));
  vec3 alp = mix(A_MID, A_SUN, smoothstep(.46, .5, md));
  col = mix(col, alp, smoothstep(1.75, 2.15, hN));
  float isMeadow = 1.;

  // ── the plain: a patchwork of fields, some green, some gold
  float plain = smoothstep(1.36, 1.27, hN) * smoothstep(.07, .035, slope);
  if (plain > .01) {
    vec2 q = mat2(.83, .56, -.56, .83) * vW.xz * 3.1 + (nB.rg - .5) * .7;
    vec2 cell = floor(q), fq = fract(q);
    float pf = smoothstep(.04, .018, px);                      // single parcels only when near enough
    float edge = min(min(fq.x, 1. - fq.x), min(fq.y, 1. - fq.y));
    // near enough, each parcel takes one flat tone, read from the photo at its centre
    vec2 cw = (cell + .5 - (nB.rg - .5) * .7) * mat2(.83, .56, -.56, .83) / 3.1;
    float tCell = textureLod(uClass, cw * INV_WORLD, 2.5).g + (hash21(cell) - .5) * .5;
    float t = clamp(mix(mix(tone2, tone, .35) + (nB.a - .5) * .1, tCell, pf) + .05, 0., .999) * 5.;
    vec3 f = t < 1. ? F_0 : t < 2. ? F_1 : t < 3. ? F_2 : t < 4. ? F_3 : F_4;
    f = mix(f, f * vec3(.94, .97, .9), step(.56, n.b) * .55);  // a second pass of the brush
    float hd = max(smoothstep(.55, .8, hedge) * .45, pf * smoothstep(.06, .035, edge + (n.a - .5) * .03) * step(.3, hash21(cell + 7.)) * .8);
    f = mix(f, HEDGE, hd);
    col = mix(col, f, plain);
    isMeadow = 1. - plain * step(2., t);
  }

  // ── woods: clumps of round crowns, dark, with a lit side
  vec4 da, db; float df; dabs(vW.xz, max(px * 9., .03), px, da, db, df);
  float domeA, domeB; vec3 ca = crown(da, sunxz, domeA), cb = crown(db, sunxz, domeB);
  float dome = mix(domeA, domeB, df);
  float woods = smoothstep(.6, .66, forestD * 1.25 + (dome - .5) * .32 + (nB.b - .5) * .25 + (n.b - .5) * .22);
  woods *= smoothstep(2.42, 2.3, hN);
  col = mix(col, mix(ca, cb, df), woods);
  isMeadow *= 1. - woods;

  // ── rock above the pastures and on the steepest faces
  float rock = max(smoothstep(2.32, 2.38, hN), smoothstep(.34, .38, slope + (n.b - .5) * .14 + (nB.a - .5) * .1) * smoothstep(1.6, 1.75, hN));
  vec3 rc = mix(R_LIGHT, R_MID, smoothstep(.5, .54, n.b * .6 + n.a * .4));
  rc = mix(rc, R_DARK, smoothstep(.42, .3, rel.a + (n.a - .5) * .2) * .8);        // gullies
  col = mix(col, rc, rock * (1. - woods * step(h, 2.25)));
  isMeadow *= 1. - rock;

  // ── snow on the highest ground
  float snow = smoothstep(2.6, 2.64, hN - slope * .25 + (rel.a - .5) * .5);
  col = mix(col, SNOW, snow);
  isMeadow *= 1. - snow;

  // ── tarns
  float wt = smoothstep(.45, .55, water);
  col = mix(col, mix(WATER, WATER_HI, step(.62, n.b)), wt);
  isMeadow *= 1. - wt;

  // ── villages: red roofs, cream walls, pale lanes
  if (built > .03) {
    vec4 ha, hb; float hf; dabs(vW.xz, clamp(px * 13., .055, .24), px, ha, hb, hf);
    float thr = .46 + .24 * smoothstep(.03, .09, px);         // from far away only the larger places show their roofs
    vec4 xa = house(ha, sunxz, uFwd, built, thr), xb = house(hb, sunxz, uFwd, built, thr);
    float town = smoothstep(thr - .08, thr + .02, built + (n.b - .5) * .25);
    col = mix(col, LANE, town * smoothstep(.5, .46, n.a) * .7);
    vec4 hx = mix(xa, xb, smoothstep(.35, .65, hf));
    col = mix(col, hx.rgb, hx.a);
    isMeadow *= 1. - step(.3, built);
  }

  // ── flowers, when you come close
  float fl = smoothstep(.012, .005, px) * isMeadow;
  if (fl > .01) {
    vec4 fa, fb; float ff; dabs(vW.xz, px * 8., px, fa, fb, ff);
    vec4 d = ff < .5 ? fa : fb;
    float dotm = smoothstep(.25, .19, d.b) * step(.45, d.a) * step(.4, nB.a);
    float k = fract(d.a * 7.3);
    vec3 fc = k < .4 ? FL_W : k < .7 ? FL_Y : k < .88 ? FL_P : FL_L;
    col = mix(col, fc, dotm * fl);
  }

  // ── the island's edge: a cliff of ochre and violet rock
  float wall = smoothstep(.03, .08, hs.r - vHm) * step(hs.g, 1.5);
  if (wall > 0.) {
    float e = 4. / 1280.;
    vec2 g = vec2(textureLod(uH, vUv + vec2(e, 0.), 0.).g - textureLod(uH, vUv - vec2(e, 0.), 0.).g,
                  textureLod(uH, vUv + vec2(0., e * 1.25), 0.).g - textureLod(uH, vUv - vec2(0., e * 1.25), 0.).g);
    vec3 wn = normalize(vec3(-g.x, .12, -g.y) + 1e-5);
    // broad strata, brushed along the face; lilac towards the foot
    vec4 wb = brush(vec2((vW.x + vW.z) * .5, vW.y * 2.2), log2(px * 300.) + 2., px);
    float up = (vW.y - seaY) / max(.3, hs.r * uG.y - seaY);
    vec3 wc = mix(CLIFF_A, CLIFF_B, smoothstep(.6, .64, fract(vW.y * 1.15 + wb.b * .5)));
    wc = mix(wc, CLIFF_C, smoothstep(.56, .5, up + (wb.a - .5) * .5));
    N = mix(N, wn, wall); col = mix(col, wc, wall); isMeadow *= 1. - wall;
  }

  // ── light: two flat bands and a cast shadow, with a brushed edge between
  float wob = (n.a - .5) * .14 + (nB.a - .5) * .08;
  float ndl = dot(N, uSun);
  float lit = smoothstep(.05, .1, ndl + wob) * smoothstep(.42, .5, mix(rel.b, 1., wall) + wob);
  float high = smoothstep(.56, .62, ndl + wob);
  // cloud shadows drifting over the valley
  vec2 cw = vW.xz / 95. + uP.x * vec2(.0026, .0011);
  float cn = textureLod(uNoise, cw, 0.).b * .62 + textureLod(uNoise, cw * 2.7 + .31, 0.).a * .38;
  float cs = smoothstep(.6, .64, cn + (n.a - .5) * .05);
  // a little wind: pale gusts brushing across the grass
  float gust = textureLod(uNoise, vW.xz / 7. + uP.x * vec2(.05, .021), 0.).r;
  col = mix(col, col * vec3(1.07, 1.06, .98) + .015, smoothstep(.6, .66, gust + (n.b - .5) * .1) * isMeadow * (1. - woods));
  vec3 shade = mix(col * SHADE, SHADE_DEEP, .16);
  vec3 sunny = col * mix(vec3(1.), mix(SUNLIGHT * 1.07, vec3(1.03, 1., .96), max(rock, snow)), high);
  sunny = mix(sunny, mix(sunny * vec3(.78, .83, 1.), SHADE, .14), cs);
  col = mix(shade, sunny, lit);

  // ── a little ink where the ground turns away from the eye
  vec3 V = normalize(uEye - vec3(vW.x, vW.y - bent, vW.z));
  col = mix(col, col * vec3(.42, .42, .68), smoothstep(.1, .03, dot(N, V)) * .55 * (1. - wall));

  // ── mist where the cliffs meet the cloud sea
  float mist = smoothstep(mistY + .35, mistY - .1, vW.y);
  col = mix(col, mix(MIST_SH, MIST, lit * .7 + .3), mist * wall);

  // ── air: distance goes pale and blue
  float hz = smoothstep(.3, 1., dxz / uP.z);
  col = mix(col, uHaze, hz * hz * .88);

  if (uDebug > .5) col = uDebug < 1.5 ? vec3(cls.rgb) : uDebug < 2.5 ? vec3(built, water, cls.g) : rel.rgb;
  o = vec4(col, 1.);
}`;

// ───────────────────────── sky and cloud sea ─────────────────────────

export const SKY_VS = `#version 300 es
layout(location=0) in vec2 aPos;
out vec2 vNdc;
void main(){ vNdc = aPos; gl_Position = vec4(aPos, 1., 1.); }`;

export const SKY_FS = `#version 300 es
precision highp float;
uniform sampler2D uNoise;
uniform vec3 uCamR, uCamU, uCamF, uEye, uSun, uHaze;
uniform vec4 uP;                                // time, radians per pixel, bend, sea level
uniform vec2 uShift, uFwd;
in vec2 vNdc; out vec4 o;
${PAINT}
${BRUSH}
float swell(vec2 w, float px){ return brush(w, log2(px * 1500.), px).b * .62 + brush(w + 17.3, log2(px * 420.), px).a * .38; }
void main(){
  vec3 rd = normalize(uCamF + (vNdc.x - uShift.x) * uCamR + (vNdc.y - uShift.y) * uCamU);
  float c = max(abs(dot(rd.xz, uFwd)), 1e-4), m = -rd.y / c;
  float Hs = max(uEye.y - uP.w, .01), sh = pow(Hs / (3. * uP.z), .25), mh = 4. / 3. * Hs / sh;
  vec2 sunxz = normalize(uSun.xz);
  vec3 col;
  if (m < mh) {
    float t = atan(mh) - atan(m);               // radians above the horizon
    col = mix(SKY_HOR, SKY_LOW, smoothstep(0., .075, t));
    col = mix(col, SKY_MID, smoothstep(.05, .2, t));
    col = mix(col, SKY_ZEN, smoothstep(.18, .5, t));
    float sa = max(dot(normalize(rd.xz), sunxz), 0.);
    col += vec3(.1, .07, 0.) * pow(sa, 5.) * exp(-t * 7.);
  } else {
    float d = Hs / m;                            // where the ray meets the cloud sea (distance ahead)
    for (int i = 0; i < 5; i++) { float s3 = d * d * d; d = min(sh, d + (uP.z * s3 * d - m * d + Hs) / max(m - 4. * uP.z * s3, 1e-4)); }
    float tr = d / c;
    vec2 w = uEye.xz + rd.xz * tr + uP.x * vec2(.05, .018);
    float px = length(vec2(tr, Hs)) * uP.y;
    float v = swell(w, px), v2 = swell(w + sunxz * px * 9., px), side = v - v2;
    col = mix(SEA_SH, SEA_LIT, smoothstep(-.012, .012, side));
    col = mix(col, SEA_DEEP, smoothstep(.43, .39, v));
    col = mix(col, C_LIT, smoothstep(.58, .61, v) * smoothstep(-.01, .01, side));
    float far = smoothstep(.2, 1., d / sh);
    col = mix(col, SEA_LIT, 1. - smoothstep(.03, .3, m));        // seen at a grazing angle the billows merge
    col = mix(col, uHaze, far * (2. - far) * .97);
  }
  o = vec4(col, 1.);
}`;

export const CLOUD_VS = `#version 300 es
layout(location=0) in vec2 aPos;                // x −1..1, y −1..1
uniform mat4 uVPr; uniform vec4 uCloud;         // azimuth, width, height, lift (radians)
uniform vec2 uHor;                              // horizon slope straight ahead, camera bearing
uniform vec4 uRect;                             // atlas rect
out vec2 vUv; out float vEl;
void main(){
  vec2 c = aPos * .5 + .5;
  float az = uCloud.x + (c.x - .5) * uCloud.y, el = uCloud.w - atan(uHor.x * cos(az - uHor.y)) + c.y * uCloud.z;
  vec3 dir = vec3(sin(az) * cos(el), sin(el), -cos(az) * cos(el));
  gl_Position = uVPr * vec4(dir, 1.); gl_Position.z = gl_Position.w * .99999;
  vUv = uRect.xy + vec2(c.x, 1. - c.y) * uRect.zw; vEl = c.y * uCloud.z;
}`;

export const CLOUD_FS = `#version 300 es
precision highp float;
uniform sampler2D uAtlas;
uniform vec3 uL, uHaze; uniform vec2 uFar;       // light in the cloud's own frame; (far-layer amount, lift)
in vec2 vUv; in float vEl; out vec4 o;
${PAINT}
void main(){
  vec4 t = texture(uAtlas, vUv);
  if (t.a < .01) discard;
  vec3 n = vec3(t.r * 2. - 1., t.g * 2. - 1., 0.); n.z = sqrt(max(0., 1. - dot(n.xy, n.xy)));
  float d = min(dot(n, uL), n.y * 1.15 + .46);     // bellies stay in shade wherever the sun is
  vec3 col = mix(C_SHADE, C_HALF, smoothstep(-.02, .04, d));
  col = mix(col, C_LIT, smoothstep(.2, .26, d));
  col = mix(col, C_DEEP, smoothstep(-.3, -.42, d) * (1. - t.b) );
  col = mix(col, SUNLIGHT, smoothstep(.84, .88, d) * .3);
  float el = vEl + uFar.y;                       // radians above the horizon
  col = mix(col, uHaze, clamp(uFar.x * .28 + smoothstep(.045, -.005, el) * .8, 0., 1.));
  float a = t.a * smoothstep(-.004, .002, el);
  o = vec4(col * a, a);
}`;
