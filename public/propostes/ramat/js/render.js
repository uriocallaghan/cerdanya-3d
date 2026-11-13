// WebGL2 renderer: the painted terrain (one shader paints meadows, fields with
// stone walls, forest floor, rock, snow, the Segre and its bridges, lakes,
// drove roads, folds, grazed grass, drifting cloud shadows), then instanced
// upright sprites (trees, houses, sheep, dog) over soft violet ground shadows,
// then puffs of dust and smoke, then the sky only where no land covers it.
import { W, H } from './world.js';

export const TILT = 35 * Math.PI / 180;
export const TC = Math.cos(TILT), TS = Math.sin(TILT);
export const FLOATS = 16; // per sprite instance

const COMMON = /* glsl */`
uniform vec4 uCam;   // cx, cy, cz, zoom (css px per unit)
uniform vec2 uView;  // css px
uniform vec2 uTilt;  // cos, sin
vec4 project(vec3 p) {
  vec2 s = vec2((p.x - uCam.x), (p.y - uCam.y) * uTilt.x - (p.z - uCam.z) * uTilt.y) * uCam.w;
  float dep = p.y * uTilt.y + p.z * uTilt.x;
  return vec4(s.x / uView.x * 2.0, -s.y / uView.y * 2.0, 1.0 - (dep + 120.0) / 640.0, 1.0);
}
`;
const NOISE = /* glsl */`
uniform sampler2D uNoise;
float nz(vec2 p) { return texture(uNoise, p / 256.0).r; }
float nz2(vec2 p) { return texture(uNoise, p / 256.0).g; }
float nzh(vec2 p) { return texture(uNoise, p / 256.0).b; }
float cloud(vec2 p, float t) {
  vec2 q = p * 0.0035 + vec2(t * 0.0035, t * 0.0012);
  float f = texture(uNoise, q).r * 0.62 + texture(uNoise, q * 2.3 + 0.3).g * 0.28 + texture(uNoise, q * 6.1).a * 0.1;
  return smoothstep(0.54, 0.62, f);
}
`;

const TERRAIN_VS = /* glsl */`#version 300 es
precision highp float;
in vec3 aPos;
out vec3 vW;
${COMMON}
void main() { vW = aPos; gl_Position = project(aPos); }
`;

const TERRAIN_FS = /* glsl */`#version 300 es
precision highp float;
in vec3 vW;
uniform sampler2D uShade, uLand, uLines, uGrass;
uniform float uTime, uGold, uMotion;
uniform vec4 uBridge[12];
uniform int uNB;
uniform vec4 uFold[8];   // x, y, r, gateAngle
uniform int uNF;
${COMMON}
${NOISE}
out vec4 outC;
const vec2 TEX = vec2(${W}.0, ${H}.0);
vec3 hex(float r, float g, float b) { return vec3(r, g, b) / 255.0; }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }

void main() {
  vec2 p = vW.xy;
  vec2 uv = p / TEX;
  float px = max(fwidth(p.x), fwidth(p.y)); // world units per pixel
  // organic warp for class edges
  vec2 warp = vec2(nz(p * 1.7) - 0.5, nz2(p * 1.7) - 0.5) * 1.6 + vec2(nzh(p * 6.0) - 0.5, nzh(p * 6.0 + 50.0) - 0.5) * 0.5;
  vec4 sh = texture(uShade, uv);
  vec3 n = vec3(sh.rg * 2.0 - 1.0, 0.0); n.z = sqrt(max(0.05, 1.0 - dot(n.xy, n.xy)));
  float elev = 900.0 + sh.b * 2100.0;
  vec4 land = texture(uLand, uv + warp / TEX);
  vec4 ln = texture(uLines, uv);
  float lo = nz(p * 0.35), mid = nz2(p * 1.3), hi = nzh(p * 4.0);

  // ---------------- meadow
  vec3 sunG = hex(184., 214., 106.), midG = hex(143., 198., 90.), freshG = hex(95., 174., 90.), alpG = hex(160., 186., 98.);
  vec3 col = mix(freshG, midG, smoothstep(0.3, 0.7, lo));
  col = mix(col, sunG, smoothstep(0.55, 0.85, mid) * 0.7);
  col = mix(col, alpG, smoothstep(1750.0, 2250.0, elev + (lo - 0.5) * 300.0) * 0.75);
  float pat = nz(p * 0.12 + 17.0);
  col = mix(col, hex(79., 150., 82.), smoothstep(0.55, 0.8, pat) * 0.45);           // lush hollows
  col = mix(col, hex(196., 200., 112.), smoothstep(0.62, 0.85, nz2(p * 0.18 + 5.0)) * 0.3); // dry golden patches
  // painterly strokes: streaks following the contour
  vec2 cdir = normalize(vec2(-n.y, n.x) + vec2(0.001, 0.0));
  mat2 rot = mat2(cdir.x, cdir.y, -cdir.y, cdir.x);
  vec2 sp = rot * p;
  float stroke = texture(uNoise, sp * vec2(1.2, 3.0) / 64.0).b;
  float stroke2 = texture(uNoise, p * 2.6 / 64.0 + 0.37).g;
  float brush = texture(uNoise, sp * vec2(0.18, 0.9) / 64.0 + 0.61).b;   // broad brush marks, a few units long
  float dab = nzh(p * 0.9 + vec2(stroke2 * 0.6, stroke * 0.6));     // broken, dabbed brush marks
  col *= 0.95 + 0.05 * stroke + 0.03 * stroke2 + 0.09 * smoothstep(0.45, 0.75, dab) - 0.05 * smoothstep(0.45, 0.2, dab);
  col = mix(col, col * vec3(0.88, 0.96, 1.03), smoothstep(0.6, 0.2, brush) * 0.3); // cooler strokes
  col = mix(col, col * vec3(1.05, 1.04, 0.92), smoothstep(0.55, 0.85, brush) * 0.4); // warm sunlit strokes
  // grass tufts close-up
  float tuft = texture(uNoise, sp * vec2(3.0, 0.8) / 16.0).b;
  col *= 1.0 + (tuft - 0.5) * 0.18 * smoothstep(0.5, 0.15, px);
  // grass map: grazed patches are shorter and a little darker
  float grass = texture(uGrass, uv).r;
  float grazed = 1.0 - smoothstep(0.55, 0.98, grass + (hi - 0.5) * 0.08);
  col = mix(col, col * vec3(0.80, 0.80, 0.70) + hex(14., 10., 0.), grazed * 0.85);
  // flowers when close
  float fl = smoothstep(0.92, 0.95, nzh(p * 9.0 + 11.0)) * smoothstep(0.35, 0.12, px) * (1.0 - grazed);
  vec3 flc = mix(vec3(1.0, 0.97, 0.88), mix(vec3(1.0, 0.86, 0.35), vec3(0.93, 0.62, 0.78), step(0.5, nz(p * 3.1))), step(0.45, nz2(p * 2.3)));
  col = mix(col, flc, fl * 0.85);

  // ---------------- fields of the plain (Voronoi patchwork, stone walls, hedges)
  float foldIn = 0.0;
  for (int k = 0; k < 8; k++) { if (k >= uNF) break; foldIn = max(foldIn, smoothstep(uFold[k].z + 3.0, uFold[k].z - 0.5, length(p - uFold[k].xy))); }
  float fieldM = smoothstep(0.42, 0.62, land.b + (lo - 0.5) * 0.15) * (1.0 - foldIn);
  if (fieldM > 0.001) {
    const float FS = 0.13;
    vec2 q = (mat2(0.94, 0.34, -0.34, 0.94) * p) * vec2(FS, FS * 2.3);
    vec2 ip = floor(q), fp = fract(q);
    float d1 = 9.0, d2 = 9.0; vec2 id = vec2(0.0), o1 = vec2(0.0), o2 = vec2(0.0);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(i, j); vec2 o = g + hash22(ip + g) * 0.8 + 0.1;
      float d = length(o - fp);
      if (d < d1) { d2 = d1; o2 = o1; d1 = d; o1 = o; id = ip + g; } else if (d < d2) { d2 = d; o2 = o; }
    }
    // distance to the cell border (perpendicular bisector), converted to world units
    vec2 m = (o1 + o2) * 0.5, nb = normalize(o2 - o1);
    float edge = dot(m - fp, nb) / (FS * 1.6);
    float h = hash12(id);
    vec3 fc = h < 0.2 ? hex(226., 207., 122.) : h < 0.42 ? hex(185., 216., 115.) : h < 0.6 ? hex(150., 200., 92.) : h < 0.78 ? hex(118., 178., 82.) : h < 0.88 ? hex(212., 180., 116.) : hex(232., 221., 160.);
    fc = mix(fc, col, 0.22);
    vec2 fd = normalize(hash22(id + 7.0) - 0.5);
    float rows = sin(dot(p, fd) * 7.0 + h * 20.0);
    if (h < 0.2 || h > 0.88) fc *= 0.96 + 0.06 * rows; else if (h > 0.78) fc *= 0.94 + 0.06 * smoothstep(-0.3, 0.3, rows); else fc *= 0.98 + 0.03 * rows * step(0.5, hash12(id + 3.0));
    // hay bales on golden fields
    if (h < 0.2 && px < 0.25) { vec2 cp = p * 0.8 + hash22(id) * 3.0; vec2 bp = fract(cp) - 0.5; float bd = length(bp * vec2(1.0, 1.3));
      if (hash12(floor(cp)) > 0.82) { fc = mix(fc, fc * vec3(0.7, 0.68, 0.86), smoothstep(0.2, 0.14, length((bp - vec2(0.07, -0.05)) * vec2(1.0, 1.3)))); fc = mix(fc, hex(238., 214., 140.) * (0.92 + 0.25 * (0.2 - bp.x - bp.y)), smoothstep(0.15, 0.12, bd)); } }
    fc *= 0.95 + 0.08 * stroke;
    float kind = hash12(floor((id + id.yx * 1.3) * 0.5) + 2.0); // border type per pair-ish
    float hedgeW = 0.13 + px * 0.5, wallW = 0.06 + px * 0.5;
    if (kind < 0.3) { // hedge of shrubs
      float bump = nzh(p * 6.0);
      float hd = smoothstep(hedgeW * (0.7 + 0.6 * bump), hedgeW * 0.4, abs(edge));
      fc = mix(fc, fc * vec3(0.8, 0.8, 0.94), smoothstep(hedgeW * 2.6, hedgeW, abs(edge)) * 0.35);
      fc = mix(fc, mix(hex(46., 102., 70.), hex(92., 150., 82.), smoothstep(0.4, 0.8, bump)), hd);
    } else if (kind < 0.5) { // dry-stone wall
      float wd = smoothstep(wallW, wallW * 0.4, abs(edge));
      fc = mix(fc, fc * vec3(0.78, 0.76, 0.92), smoothstep(wallW * 3.0, wallW, abs(edge)) * 0.4);
      fc = mix(fc, mix(hex(226., 216., 196.), hex(176., 166., 178.), smoothstep(0.35, 0.65, nzh(p * 18.0))), wd);
    }
    col = mix(col, fc, fieldM);
  }

  // ---------------- rock, scree, snow
  float rock = smoothstep(0.45, 0.78, land.g + (mid - 0.5) * 0.3);
  vec3 rc = mix(hex(214., 210., 204.), hex(170., 166., 180.), nzh(p * 2.0));
  rc = mix(rc, alpG * 0.95, smoothstep(0.55, 0.8, nz2(p * 0.8)) * 0.5); // grassy ledges
  rc *= 0.9 + 0.2 * texture(uNoise, p * 4.0 / 64.0).a;
  col = mix(col, rc, rock * 0.85);
  float snow = smoothstep(2580.0, 2720.0, elev + (mid - 0.5) * 260.0) * smoothstep(0.05, -0.35, n.y + (lo - 0.5) * 0.4);
  col = mix(col, hex(250., 251., 255.), snow * 0.95);

  // ---------------- forest floor (the crowns are sprites)
  float fv = land.r + (hi - 0.5) * 0.18;
  float forest = smoothstep(0.38, 0.55, fv);
  vec3 fc2 = mix(hex(47., 107., 79.), hex(66., 128., 80.), nz2(p * 2.5));
  fc2 = mix(fc2, hex(36., 88., 70.), smoothstep(0.6, 0.9, fv) * 0.6);
  fc2 *= 0.9 + 0.2 * nzh(p * 5.0);
  col = mix(col, fc2, forest);

  // ---------------- village yards
  float urb = smoothstep(0.25, 0.6, ln.a + (hi - 0.5) * 0.2);
  vec3 yc = mix(hex(222., 206., 170.), hex(200., 188., 160.), nzh(p * 7.0));
  col = mix(col, yc, urb * 0.8);

  // ---------------- drove roads (cabaneres)
  float pd = ln.g * 255.0 / 40.0 + (nzh(p * 3.0) - 0.5) * 0.06;
  float pw = 0.42;
  float path = 1.0 - smoothstep(pw - px, pw + px, pd);
  vec3 pc = mix(hex(222., 199., 150.), hex(205., 178., 128.), nzh(p * 6.0));
  pc = mix(pc, hex(190., 162., 116.), smoothstep(0.08, 0.0, abs(pd - 0.2)) * 0.3);   // ruts of hooves
  pc = mix(pc, mix(col, hex(150., 190., 90.), 0.3), smoothstep(0.07, 0.0, pd) * 0.5); // grassy crown
  col = mix(col, col * vec3(0.82, 0.8, 0.92), (1.0 - smoothstep(pw, pw + 0.18 + px, pd)) * (1.0 - path) * 0.6);
  col = mix(col, pc, path * (1.0 - forest * 0.3));

  // ---------------- folds (pletes): dry-stone ring with a gate
  for (int k = 0; k < 8; k++) {
    if (k >= uNF) break;
    vec4 f = uFold[k];
    vec2 d = p - f.xy; float r = length(d);
    float ang = atan(d.y, d.x);
    float gate = abs(mod(ang - f.w + 3.14159, 6.28318) - 3.14159);
    float wd = abs(r - f.z) - 0.34 - (nzh(p * 9.0) - 0.5) * 0.12;
    if (gate > 0.3 && wd < 1.2) {
      // stones: cells along the ring
      float t = ang * f.z / 0.42; float ci = floor(t); float ft = fract(t) - 0.5;
      float rr = (r - f.z) / 0.42;
      float sz = 0.36 + 0.14 * hash12(vec2(ci, f.x));
      float stone = length(vec2(ft, rr * 0.9 + (hash12(vec2(ci, 3.0)) - 0.5) * 0.3)) - sz;
      float stone2 = length(vec2(fract(t + 0.5) - 0.5, rr * 0.9 - 0.5)) - sz * 0.8;
      float sd = min(stone, stone2) * 0.42;
      col = mix(col, col * vec3(0.6, 0.58, 0.82), smoothstep(0.3, 0.0, sd - 0.06) * 0.55);
      vec3 stc = mix(hex(232., 224., 206.), hex(186., 176., 186.), smoothstep(-0.12, 0.05, dot(normalize(vec2(ft, rr) + 1e-4), vec2(0.6, 0.8)) * 0.1 + (nzh(p * 12.0) - 0.5) * 0.2));
      col = mix(col, stc, smoothstep(px, -px, sd));
    }
    if (r < f.z) col = mix(col, col * vec3(0.96, 1.04, 0.92), 0.5);
  }

  // ---------------- light: warm sun from the west-south-west, violet shade
  vec3 L = normalize(vec3(-0.62, 0.42, 0.66));
  float diff = dot(n, L);
  float lit = smoothstep(-0.15, 0.95, diff);
  vec3 shadeT = vec3(0.58, 0.58, 0.86), lightT = vec3(1.07, 1.02, 0.88);
  col *= mix(shadeT, lightT, lit);
  col += vec3(0.06, 0.045, 0.0) * smoothstep(0.7, 1.0, diff); // sunny glow on lit slopes

  // ---------------- water (after light: water reflects the sky)
  float rsd = (ln.r * 255.0 - 128.0) / 20.0 + (nzh(p * 5.0) - 0.5) * 0.05;
  float river = 1.0 - smoothstep(-px, px, rsd);
  vec3 wc = mix(hex(120., 200., 214.), hex(52., 128., 196.), smoothstep(0.0, -0.5, rsd));
  float spark = smoothstep(0.82, 0.92, nzh(p * vec2(4.0, 4.0) + vec2(uTime * 0.25 * uMotion, uTime * 0.11 * uMotion)));
  wc = mix(wc, vec3(1.0), spark * 0.65);
  float bank = (1.0 - smoothstep(0.0, 0.18 + px, rsd)) * (1.0 - river);
  float lush = (1.0 - smoothstep(0.2, 0.9, rsd)) * (1.0 - river) * (1.0 - urb);
  col = mix(col, col * vec3(0.72, 0.84, 0.74), lush * 0.6);
  col = mix(col, hex(236., 226., 196.), bank * 0.85);
  col = mix(col, wc, river);
  float lsd = (ln.b * 255.0 - 128.0) / 20.0 + (nzh(p * 3.0) - 0.5) * 0.12;
  float lake = 1.0 - smoothstep(-px, px, lsd);
  vec3 lc = mix(hex(128., 206., 214.), hex(40., 104., 178.), smoothstep(-0.1, -2.0, lsd));
  lc = mix(lc, hex(200., 230., 250.), smoothstep(0.6, 0.9, texture(uNoise, p * vec2(0.02, 0.2) + vec2(uTime * 0.003 * uMotion, 0.0)).g) * 0.35);
  lc = mix(lc, vec3(1.0), spark * 0.5 * smoothstep(-0.3, -1.0, lsd));
  col = mix(col, hex(236., 228., 200.), (1.0 - smoothstep(0.0, 0.2 + px, lsd)) * (1.0 - lake) * 0.8);
  col = mix(col, lc, lake);

  // ---------------- bridges
  for (int k = 0; k < 12; k++) {
    if (k >= uNB) break;
    vec4 b = uBridge[k];
    vec2 dir = vec2(cos(b.z), sin(b.z)), perp = vec2(-dir.y, dir.x);
    vec2 d = p - b.xy; float al = dot(d, dir), ac = dot(d, perp);
    float half_ = b.w + 0.9;
    if (abs(ac) < half_ && abs(al) < 0.75) {
      float deck = smoothstep(0.5 + px, 0.5 - px, abs(al)) * smoothstep(half_, half_ - 0.2, abs(ac));
      vec3 bc = mix(hex(226., 214., 190.), hex(196., 184., 166.), nzh(p * 16.0));
      bc = mix(bc, hex(150., 138., 150.), smoothstep(0.36, 0.5, abs(al)));
      col = mix(col, col * vec3(0.55, 0.55, 0.8), smoothstep(0.75, 0.5, abs(al - 0.25)) * (1.0 - deck) * step(0.0, al) * 0.7);
      col = mix(col, bc, deck);
    }
  }

  // ---------------- cloud shadows
  float cs = cloud(p, uTime * uMotion);
  col *= mix(vec3(1.0), vec3(0.78, 0.8, 0.94), cs * 0.8);

  // ---------------- outside the territory: dissolves into a pale painted mist
  float near = textureLod(uShade, uv, 3.0).a, far_ = textureLod(uShade, uv, 6.0).a;
  float ins = smoothstep(0.38, 0.62, sh.a + (mid - 0.5) * 0.25);
  vec3 haze = hex(233., 238., 226.);
  vec3 outside = mix(col * vec3(0.92, 0.97, 1.04), haze, 0.5 + 0.5 * (1.0 - smoothstep(0.05, 0.6, far_ + near * 0.5)));
  col = mix(outside, col, ins);
  col = mix(col, col * vec3(0.92, 0.88, 0.84), smoothstep(0.62, 0.5, sh.a + (mid - 0.5) * 0.25) * ins * 0.5);
  col = col * vec3(1.02, 1.0, 0.95) + vec3(0.012, 0.008, 0.0); // warm afternoon
  vec2 eb = min(p, TEX - p); // the box edges fade completely into the mist
  col = mix(haze, col, smoothstep(0.0, 120.0, min(eb.x, eb.y)));
  // golden hour
  col = mix(col, col * vec3(1.14, 0.98, 0.76) + vec3(0.07, 0.035, 0.0), uGold);
  outC = vec4(col, 1.0);
}
`;

const SKY_VS = /* glsl */`#version 300 es
in vec2 aP; out vec2 vP;
void main() { vP = aP; gl_Position = vec4(aP, 0.9999, 1.0); }
`;
const SKY_FS = /* glsl */`#version 300 es
precision highp float;
in vec2 vP; uniform float uTime, uGold; uniform vec2 uView; uniform vec4 uCam;
uniform sampler2D uNoise;
out vec4 o;
float fbm(vec2 p) { return texture(uNoise, p).r * 0.62 + texture(uNoise, p * 2.1 + 0.3).g * 0.28 + texture(uNoise, p * 4.3 + 0.7).a * 0.1; }
void main() {
  // horizon = where the far (north) edge of the map sits on screen
  float sy = (1.0 - vP.y) * 0.5 * uView.y;                        // css px from top
  float hy = uView.y * 0.5 + ((0.0 - uCam.y) * ${TC.toFixed(4)} - (20.0 - uCam.z) * ${TS.toFixed(4)}) * uCam.w; // north edge
  float above = (hy - sy) / uView.y;                               // >0 above the horizon
  vec3 haze = vec3(233., 238., 226.) / 255.0;
  vec3 zen = vec3(63., 143., 224.) / 255.0, hor = vec3(206., 226., 236.) / 255.0;
  vec3 sky = mix(haze, hor, smoothstep(0.0, 0.12, above));
  sky = mix(sky, zen, smoothstep(0.08, 0.6, above));
  vec2 p = vec2(vP.x * uView.x / uView.y * 0.5, above) + vec2(uCam.x * 0.0003 + uTime * 0.002, 0.0);
  float band = smoothstep(0.02, 0.12, above) * smoothstep(0.75, 0.2, above);
  float c = fbm(p * vec2(1.3, 2.4)) - (1.0 - band) * 0.5 + 0.03;
  float cl = smoothstep(0.5, 0.56, c);
  float lift = fbm((p + vec2(0.0, -0.03)) * vec2(1.3, 2.4)) - (1.0 - band) * 0.5;
  vec3 cc = mix(vec3(0.74, 0.74, 0.9), vec3(1.0, 0.99, 0.95), smoothstep(0.48, 0.6, lift));
  sky = mix(sky, cc, cl);
  vec3 col = mix(haze, sky, smoothstep(-0.05, 0.04, above));
  col = mix(col, col * vec3(1.12, 0.94, 0.74) + vec3(0.08, 0.03, 0.0), uGold);
  o = vec4(col, 1.0);
}
`;
const SPRITE_VS = /* glsl */`#version 300 es
precision highp float;
in vec2 aC;
in vec4 iPos;   // x, y, z, sway
in vec4 iUV;    // u0, v0, u1, v1
in vec4 iSize;  // w, h, ax, ay
in vec4 iMisc;  // flip, bright, alpha, minPx
uniform float uTime, uMotion;
out vec2 vUV; out vec3 vTint; out float vA;
${COMMON}
${NOISE}
void main() {
  vec4 b = project(iPos.xyz);
  float s = max(1.0, iMisc.w / max(1e-3, iSize.y * uCam.w));
  float w = iSize.x * s, h = iSize.y * s;
  float lx = (aC.x - iSize.z) * w * iMisc.x;
  float ly = (iSize.w - aC.y) * h;
  float up = max(0.0, ly / h);
  lx += sin(uTime * 1.3 * uMotion + iPos.x * 0.7 + iPos.y * 0.3) * 0.06 * h * up * up * iPos.w;
  gl_Position = b + vec4(lx * uCam.w / uView.x * 2.0, ly * uCam.w / uView.y * 2.0, -0.0004, 0.0);
  vUV = vec2(mix(iUV.x, iUV.z, aC.x), mix(iUV.y, iUV.w, aC.y));
  float cs = cloud(iPos.xy, uTime * uMotion);
  vTint = vec3(iMisc.y) * mix(vec3(1.0), vec3(0.8, 0.82, 0.95), cs * 0.6);
  vA = abs(iMisc.z);
}
`;
const SPRITE_FS = /* glsl */`#version 300 es
precision highp float;
in vec2 vUV; in vec3 vTint; in float vA;
uniform sampler2D uAtlas; uniform float uGold, uSoft;
out vec4 o;
void main() {
  vec4 c = texture(uAtlas, vUV);
  if (uSoft < 0.5 && c.a < 0.42) discard;
  c.rgb *= vTint;
  c.rgb = mix(c.rgb, c.rgb * vec3(1.12, 0.98, 0.78) + vec3(0.06, 0.03, 0.0) * c.a, uGold);
  o = c * vA;
}
`;
const SHADOW_VS = /* glsl */`#version 300 es
precision highp float;
in vec2 aC;
in vec4 iPos; in vec4 iUV; in vec4 iSize; in vec4 iMisc;
out vec2 vL; out float vA;
${COMMON}
void main() {
  float s = max(1.0, iMisc.w / max(1e-3, iSize.y * uCam.w));
  float w = iSize.x * s * 0.38;
  vec2 c = (aC - 0.5) * 2.0;
  vec3 p = iPos.xyz + vec3(c.x * w + w * 0.35, c.y * w * 0.62 - w * 0.25, 0.0);
  gl_Position = project(p) + vec4(0.0, 0.0, -0.0002, 0.0);
  if (iMisc.z < 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vL = c; vA = abs(iMisc.z);
}
`;
const SHADOW_FS = /* glsl */`#version 300 es
precision highp float;
in vec2 vL; in float vA; out vec4 o;
void main() { float r = dot(vL, vL); float a = smoothstep(1.0, 0.25, r) * 0.32 * vA; o = vec4(vec3(0.16, 0.14, 0.34) * a, a); }
`;

function compile(gl, vs, fs) {
  const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => i + 1 + ': ' + l).join('\n').slice(0, 3000)); return s; };
  const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); const name = info.name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}

function makeNoise() { // tileable value-noise layers, 256²
  const S = 256, out = new Uint8Array(S * S * 4);
  const layer = (seed, cells, octs) => {
    const a = new Float32Array(S * S);
    let s = seed; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    let amp = 1, tot = 0;
    for (let o = 0; o < octs; o++) {
      const c = cells << o, g = new Float32Array(c * c); for (let i = 0; i < c * c; i++) g[i] = r();
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const fx = (x / S) * c, fy = (y / S) * c, x0 = fx | 0, y0 = fy | 0; let tx = fx - x0, ty = fy - y0;
        tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
        const x1 = (x0 + 1) % c, y1 = (y0 + 1) % c;
        const v = (g[y0 * c + x0] * (1 - tx) + g[y0 * c + x1] * tx) * (1 - ty) + (g[y1 * c + x0] * (1 - tx) + g[y1 * c + x1] * tx) * ty;
        a[y * S + x] += v * amp;
      }
      tot += amp; amp *= 0.5;
    }
    let mn = 1e9, mx = -1e9; for (let i = 0; i < S * S; i++) { a[i] /= tot; mn = Math.min(mn, a[i]); mx = Math.max(mx, a[i]); }
    for (let i = 0; i < S * S; i++) a[i] = (a[i] - mn) / (mx - mn);
    return a;
  };
  const L = [layer(11, 4, 5), layer(23, 6, 4), layer(37, 32, 3), layer(51, 16, 2)];
  for (let i = 0; i < S * S; i++) for (let k = 0; k < 4; k++) out[i * 4 + k] = L[k][i] * 255;
  return out;
}

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('webgl2');
    this.gl = gl; this.canvas = canvas;
    this.terr = compile(gl, TERRAIN_VS, TERRAIN_FS);
    this.sky = compile(gl, SKY_VS, SKY_FS);
    this.spr = compile(gl, SPRITE_VS, SPRITE_FS);
    this.shd = compile(gl, SHADOW_VS, SHADOW_FS);
    this.noiseTex = this.tex(256, 256, makeNoise(), { repeat: true, mip: true });
    this.time = 0; this.gold = 0; this.motion = 1;
    this.bridges = []; this.folds = []; this.bd = new Float32Array(48); this.fd = new Float32Array(32);
  }
  tex(w, h, data, { repeat = false, mip = false, fmt = 'rgba', nearest = false } = {}) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (fmt === 'r') gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, data);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    return t;
  }
  setWorld(world, mesh) {
    const gl = this.gl;
    this.shadeTex = this.tex(W, H, world.shade, { mip: true });
    this.landTex = this.tex(W, H, new Uint8Array(world.land.buffer, world.land.byteOffset, world.land.length), { mip: true });
    this.linesTex = this.tex(W, H, new Uint8Array(world.lines.buffer, world.lines.byteOffset, world.lines.length), { mip: false });
    this.grassW = W >> 1; this.grassH = H >> 1;
    this.grassTex = this.tex(this.grassW, this.grassH, new Uint8Array(this.grassW * this.grassH).fill(255), { fmt: 'r' });
    // terrain mesh
    this.vaoT = gl.createVertexArray(); gl.bindVertexArray(this.vaoT);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, mesh.pos, gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.terr.p, 'aPos'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.idx, gl.STATIC_DRAW);
    this.nIdx = mesh.idx.length; this.meshCols = mesh.cols; this.meshRows = mesh.rows;
    gl.bindVertexArray(null);
    // sky quad
    this.vaoS = gl.createVertexArray(); gl.bindVertexArray(this.vaoS);
    const sb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, sb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const sl = gl.getAttribLocation(this.sky.p, 'aP'); gl.enableVertexAttribArray(sl); gl.vertexAttribPointer(sl, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  }
  setAtlas(canvas) {
    const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 4);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.atlas = t;
  }
  // a sprite batch: VAO over an instance buffer for both sprite and shadow programs
  batch(capacity, dynamic) {
    const gl = this.gl, buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, capacity * FLOATS * 4, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    const locs = [];
    const mk = (prog) => {
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
      const lc = gl.getAttribLocation(prog.p, 'aC'); gl.enableVertexAttribArray(lc); gl.vertexAttribPointer(lc, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      const ls = [];
      ['iPos', 'iUV', 'iSize', 'iMisc'].forEach((n, k) => { const l = gl.getAttribLocation(prog.p, n); if (l < 0) return; ls.push([l, k]); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 4, gl.FLOAT, false, FLOATS * 4, k * 16); gl.vertexAttribDivisor(l, 1); });
      locs.push([vao, ls]);
      gl.bindVertexArray(null); return vao;
    };
    return { buf, vao: mk(this.spr), vaoShadow: mk(this.shd), count: 0, first: 0, bound: 0, locs, capacity, data: new Float32Array(capacity * FLOATS) };
  }
  // draw only instances [first, first + count): rebind the instance attributes at an offset
  range(b, first, count) {
    const gl = this.gl; b.first = first; b.drawCount = count;
    if (b.bound === first) return;
    b.bound = first;
    for (const [vao, ls] of b.locs) {
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, b.buf);
      for (const [l, k] of ls) gl.vertexAttribPointer(l, 4, gl.FLOAT, false, FLOATS * 4, first * FLOATS * 4 + k * 16);
    }
    gl.bindVertexArray(null);
  }
  upload(b, n) { const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, b.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, b.data, 0, n * FLOATS); b.count = n; b.drawCount = n; }
  updateGrass(g) { const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, this.grassTex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.grassW, this.grassH, gl.RED, gl.UNSIGNED_BYTE, g); }
  resize(wCss, hCss, dpr) {
    const c = this.canvas, w = Math.round(wCss * dpr), h = Math.round(hCss * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    this.wCss = wCss; this.hCss = hCss;
  }
  camUniforms(prog, cam) {
    const gl = this.gl, u = prog.u;
    gl.uniform4f(u.uCam, cam.x, cam.y, cam.z, cam.zoom);
    gl.uniform2f(u.uView, this.wCss, this.hCss);
    if (u.uTilt) gl.uniform2f(u.uTilt, TC, TS);
  }
  draw(cam, batches, puffs) {
    const gl = this.gl, c = this.canvas;
    gl.viewport(0, 0, c.width, c.height);
    gl.clearColor(0.86, 0.9, 0.88, 1); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND);
    // terrain
    const T = this.terr; gl.useProgram(T.p); this.camUniforms(T, cam);
    gl.uniform1f(T.u.uTime, this.time); gl.uniform1f(T.u.uGold, this.gold); gl.uniform1f(T.u.uMotion, this.motion);
    const texs = [['uShade', this.shadeTex], ['uLand', this.landTex], ['uLines', this.linesTex], ['uGrass', this.grassTex], ['uNoise', this.noiseTex]];
    texs.forEach(([n, t], k) => { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(T.u[n], k); });
    const bd = this.bd; bd.fill(0); this.bridges.slice(0, 12).forEach((b, k) => bd.set([b.x, b.y, b.dir, b.w], k * 4));
    gl.uniform4fv(T.u.uBridge, bd); gl.uniform1i(T.u.uNB, Math.min(12, this.bridges.length));
    const fd = this.fd; fd.fill(0); this.folds.slice(0, 8).forEach((f, k) => fd.set([f.x, f.y, f.r, f.gate], k * 4));
    gl.uniform4fv(T.u.uFold, fd); gl.uniform1i(T.u.uNF, Math.min(8, this.folds.length));
    const rowIdx = this.meshCols * 6, r0 = Math.max(0, this.rows ? this.rows[0] : 0), r1 = Math.min(this.meshRows, this.rows ? this.rows[1] : this.meshRows);
    gl.bindVertexArray(this.vaoT); if (r1 > r0) gl.drawElements(gl.TRIANGLES, (r1 - r0) * rowIdx, gl.UNSIGNED_INT, r0 * rowIdx * 4);
    // shadows
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    const S = this.shd; gl.useProgram(S.p); this.camUniforms(S, cam);
    for (const b of batches) if (b.drawCount) { gl.bindVertexArray(b.vaoShadow); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.drawCount); }
    // sprites
    gl.depthMask(true);
    const P = this.spr; gl.useProgram(P.p); this.camUniforms(P, cam);
    gl.uniform1f(P.u.uTime, this.time); gl.uniform1f(P.u.uGold, this.gold); gl.uniform1f(P.u.uMotion, this.motion); gl.uniform1f(P.u.uSoft, 0);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.atlas); gl.uniform1i(P.u.uAtlas, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.noiseTex); gl.uniform1i(P.u.uNoise, 1);
    for (const b of batches) if (b.drawCount) { gl.bindVertexArray(b.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.drawCount); }
    // puffs
    if (puffs && puffs.count) { gl.depthMask(false); gl.uniform1f(P.u.uSoft, 1); gl.bindVertexArray(puffs.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, puffs.count); }
    // sky only where no land
    gl.disable(gl.BLEND); gl.depthMask(false);
    const K = this.sky; gl.useProgram(K.p); gl.uniform1f(K.u.uTime, this.time); gl.uniform1f(K.u.uGold, this.gold);
    gl.uniform2f(K.u.uView, this.wCss, this.hCss); gl.uniform4f(K.u.uCam, cam.x, cam.y, cam.z, cam.zoom);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.noiseTex); gl.uniform1i(K.u.uNoise, 0);
    gl.bindVertexArray(this.vaoS); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null); gl.depthMask(true);
  }
}
