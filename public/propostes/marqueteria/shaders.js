// GLSL for the marquetry panel: procedural veneers, sand-shading, knife cuts, French polish.
import { speciesGLSL } from './species.js';

export const K = {
  W: 1920, H: 1632, // piece map (texels)
  PIC: [70, -420, 1850, 1660], // picture rectangle (panel coords, y down)
  FB: 120, // frame width
  T: 40, // panel thickness
  VZ: 0.0125, // bas-relief: texels of height per metre
  NZ: 0.014, // shading relief: exaggeration for normals
  SUN: [600, -238, 104],
  HORIZON: 780, MOUNT: [960, 1220], // sun centre + radius
  COMPASS: [1625, 1445, 128],
  FR: 150, // corner fan radius
};

const DEFS = () => `#define W_ ${K.W}.0
#define H_ ${K.H}.0
#define AW ${K.W / 2}
#define AH ${K.H / 2}
const vec4 PIC = vec4(${K.PIC.map((v) => v.toFixed(1)).join(',')});
#define FB ${K.FB.toFixed(1)}
#define THICK ${K.T.toFixed(1)}
#define VZ ${K.VZ}
#define NZ ${K.NZ}
const vec3 SUNC = vec3(${K.SUN.map((v) => v.toFixed(1)).join(',')});
const vec3 CMP = vec3(${K.COMPASS.map((v) => v.toFixed(1)).join(',')});
#define FR ${K.FR.toFixed(1)}
#define HORIZON ${K.HORIZON.toFixed(1)}
const vec2 MOUNTC = vec2(${K.MOUNT.map((v) => v.toFixed(1)).join(',')});
`;

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

// ---------------------------------------------------------------- relief (vertex stages)
const RELIEF = `
uniform sampler2D uAux;
vec2 auxAt(ivec2 c) {
  vec4 t = texelFetch(uAux, clamp(c, ivec2(0), ivec2(AW - 1, AH - 1)), 0);
  return vec2((t.g * 65280.0 + t.b * 255.0) / 16.0, (t.r * 255.0 - 128.0) / 4.0);
}
vec2 reliefRaw(vec2 p) { // elevation above the plain (m), outline distance (texels)
  if (p.x < 2.0 || p.y < 2.0 || p.x > W_ - 2.0 || p.y > H_ - 2.0) return vec2(0.0, -40.0);
  vec2 a = p * 0.5 - 0.5;
  ivec2 i = ivec2(floor(a));
  vec2 f = a - vec2(i);
  vec2 e = mix(mix(auxAt(i), auxAt(i + ivec2(1, 0)), f.x), mix(auxAt(i + ivec2(0, 1)), auxAt(i + ivec2(1, 1)), f.x), f.y);
  return vec2(max(e.x - 950.0, 0.0), e.y);
}
float relief(vec2 p) { vec2 r = reliefRaw(p); return r.x * smoothstep(-2.0, 90.0, r.y); }
`;

// ---------------------------------------------------------------- shared fragment code
const COMMON = () => `
${speciesGLSL()}
uniform sampler2D uNoise;
uniform vec3 uKey;     // key light direction (world, normalised)
uniform vec3 uLamp;    // lamp position for the polish highlight (world)
uniform vec3 uEye;
uniform float uKeyAz;  // key azimuth in panel coords
uniform vec2 uKeyFrom; // 2D direction towards the light (panel coords)
uniform vec4 uPool;    // warm lamp pool on the panel: centre (panel), radius, strength
uniform vec2 uRes;     // drawing-buffer size, for the vignette

struct Pc { int sp; float ang; float seed; float ed; vec2 eg; float tint; float sand; float mirror; };

vec4 nz(vec2 uv, vec2 gx, vec2 gy) { return textureGrad(uNoise, uv, gx, gy); }

// procedural veneer. p: panel coords (texels). returns albedo.
vec3 wood(int sp, vec2 p, vec2 dpx, vec2 dpy, float ang, float seed, float tint, out float sheen, out float pore) {
  vec3 base = SB[sp], dark = SD[sp];
  vec4 prm = SPRM[sp];
  vec2 dir = vec2(cos(ang), sin(ang)), per = vec2(-dir.y, dir.x);
  vec2 q = vec2(dot(p, dir), dot(p, per)) + vec2(fract(seed * 0.1373) * 3000.0, fract(seed * 0.0719) * 3000.0);
  vec2 qx = vec2(dot(dpx, dir), dot(dpx, per)), qy = vec2(dot(dpy, dir), dot(dpy, per));
  float fp = max(length(qx), length(qy));
  // the log's slow wander
  vec2 s1 = vec2(1.0 / 520.0, 1.0 / 110.0);
  vec4 w = nz(q * s1, qx * s1, qy * s1);
  float rs = prm.x * (0.75 + 0.5 * w.w);
  float rc = (q.y + (w.x - 0.5) * rs * 6.0 + (w.y - 0.5) * rs * 2.5) / rs;
  int fig = int(prm.z + 0.5);
  if (fig == 5) rc += 1.7 * sin(q.x / (rs * 16.0) + w.z * 4.0) + 0.8 * sin(q.x / (rs * 5.3) + w.y * 3.0);
  if (fig == 4) rc += 1.3 * sin(q.x / (rs * 3.2) + w.x * 7.0) + 0.5 * sin(q.x / (rs * 1.3) + w.z * 5.0);
  float t = fract(rc);
  // earlywood brightens slowly, latewood closes the ring with a darker band
  float late = 0.35 * t * t + smoothstep(0.5, 0.86, t) * (1.0 - smoothstep(0.9, 1.0, t)) * 0.75;
  float rpp = fp / rs; // rings per pixel
  late = mix(late, 0.3, smoothstep(0.2, 0.55, rpp));
  vec3 col = mix(base, dark, clamp(late * prm.y * 1.65, 0.0, 1.0));
  // coarse figure: the broad flames of a flat-sawn leaf, still visible from afar
  vec2 s7 = vec2(1.0 / 1100.0, 1.0 / 260.0);
  vec4 g = nz(q * s7 + vec2(seed * 0.013, seed * 0.029), qx * s7, qy * s7);
  float big = rs * 7.5;
  float fc = (q.y + (g.x - 0.5) * big * 3.5 + big * 0.9 * sin(q.x / (big * 6.0) + g.y * 6.0)) / big;
  float ft = fract(fc);
  float flame = smoothstep(0.05, 0.8, ft) * (1.0 - smoothstep(0.82, 1.0, ft));
  flame = mix(flame, 0.45, smoothstep(0.25, 0.6, fp / big));
  col *= 1.0 - (0.2 * prm.y + 0.05) * (flame - 0.45) * 1.6;
  // fibres: long streaks along the grain
  vec2 s2 = vec2(1.0 / 420.0, 1.0 / 6.5);
  vec4 f = nz(q * s2, qx * s2, qy * s2);
  col *= 0.92 + 0.16 * f.z;
  // mid-scale streaks: the long lines that make a leaf read as wood from across the room
  vec2 s8 = vec2(1.0 / 1500.0, 1.0 / 44.0);
  vec4 st8 = nz(q * s8 + vec2(0.31, seed * 0.07), qx * s8, qy * s8);
  col *= 0.9 + 0.2 * st8.z;
  // pores: short dark dashes
  vec2 s3 = vec2(1.0 / 28.0, 1.0 / 8.0);
  vec4 pr = nz(q * s3 + 0.37, qx * s3, qy * s3);
  pore = smoothstep(0.66, 0.84, pr.w) * (1.0 - smoothstep(0.5, 1.2, fp));
  col *= 1.0 - 0.2 * pore;
  // colour drift across the leaf
  vec2 s4 = vec2(1.0 / 380.0, 1.0 / 240.0);
  vec4 v = nz(q * s4 + seed * 0.37, qx * s4, qy * s4);
  col *= 0.88 + 0.24 * v.y;
  col *= 1.0 + (tint - 0.5) * 0.14;
  sheen = 0.0;
  if (fig == 1) { // fiddleback: ripples across the grain that flip with the light
    float fb = sin(q.x * 0.62 + (w.z - 0.5) * 9.0 + (f.x - 0.5) * 2.0);
    sheen = fb * prm.w * (1.0 - smoothstep(2.0, 6.0, fp * 0.62 * 3.0));
    sheen += (w.z - 0.5) * prm.w;
  } else if (fig == 2) { // burl: swirling figure and eyes
    vec2 s5 = vec2(1.0 / 110.0);
    vec2 qq = q + (vec2(w.x, w.y) - 0.5) * 60.0;
    vec4 b = nz(qq * s5, qx * s5, qy * s5);
    float bc = fract(b.x * 5.0 + b.y * 2.0);
    float bl = smoothstep(0.0, 0.14, bc) * smoothstep(0.38, 0.14, bc);
    bl = mix(bl, 0.24, smoothstep(0.25, 0.9, fp / 5.0));
    col = mix(col, dark * 0.86, bl * prm.w);
    vec2 s6 = vec2(1.0 / 60.0);
    vec4 e = nz(qq * s6 + 0.71, qx * s6, qy * s6);
    float eye = smoothstep(0.78, 0.9, e.w) * (1.0 - smoothstep(0.8, 2.0, fp));
    col = mix(col, dark * 0.62, eye * prm.w * 0.85);
    sheen = (b.z - 0.5) * prm.w * 1.6;
  } else if (fig == 3) { // ribbon stripe
    sheen = sin(q.y / (rs * 2.6) + w.x * 3.0) * prm.w * (1.0 - smoothstep(0.3, 0.8, fp / (rs * 2.6)));
  } else if (fig == 4) {
    sheen = sin(rc * 0.5) * prm.w * 0.6;
  } else if (fig == 5) {
    sheen = (w.y - 0.5) * prm.w * 1.5;
  }
  return col;
}

// sand-shading (scorched edges) + knife cut
vec3 cut(vec3 alb, Pc pc, float px) {
  float sw = min(3.6 + px * 1.1, 8.0) * (0.6 + 0.4 * min(pc.sand, 1.5));
  float s = exp(-max(pc.ed, 0.0) / max(sw, 0.01)) * (0.35 + 0.65 * min(pc.sand, 1.5)) * mix(1.0, 0.65, smoothstep(1.0, 3.0, px));
  float facing = -dot(-pc.eg, uKeyFrom); // >0 when the edge faces away from the light
  float k = (0.5 + 0.5 * facing) * 0.85 + 0.15;
  vec3 burnt = alb * vec3(0.56, 0.43, 0.33);
  alb = mix(alb, burnt, clamp(s * k * 0.8, 0.0, 1.0));
  float lw = max(0.22, px * 0.42);
  float line = smoothstep(lw * 0.45, lw * 1.35, pc.ed);
  float dark = mix(0.62, 0.4, smoothstep(0.7, 2.6, px)); // crisper close up, fainter from afar
  alb *= mix(1.0 - dark, 1.0, line);
  return alb;
}

vec3 shade(vec3 alb, vec3 N, vec3 wpos, float ang, float sheen, float pore, float gloss) {
  float rel = uKeyAz - ang;
  alb *= 1.0 + 0.11 * cos(2.0 * rel) + sheen * 0.17 * cos(rel);
  float ndl = dot(N, uKey);
  vec3 keyC = vec3(1.0, 0.93, 0.8);
  vec3 ambC = vec3(0.6, 0.64, 0.86);
  float wrap = max(ndl * 0.85 + 0.15, 0.0) / (uKey.z * 0.85 + 0.15);
  vec3 c = alb * (ambC * 0.34 + keyC * wrap * 0.8);
  vec3 V = normalize(uEye - wpos);
  vec3 Ld = normalize(uLamp - wpos);
  vec3 Hh = normalize(Ld + V);
  float nh = max(dot(N, Hh), 0.0);
  float fres = 0.05 + 0.95 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  float sp = pow(nh, 300.0) * 0.6 + pow(nh, 50.0) * 0.08 + pow(nh, 10.0) * 0.018;
  // the lamp mirrored in the shellac: a soft-edged glossy patch that follows the tilt
  vec3 R = reflect(-V, N);
  float ca = dot(R, Ld);
  float soft = smoothstep(0.99935, 0.99988, ca) * 0.15 + smoothstep(0.9975, 0.9999, ca) * 0.06;
  c += vec3(1.0, 0.94, 0.82) * (sp + soft) * gloss * (1.0 - pore * 0.7) * (0.55 + fres);
  vec2 pp = vec2(wpos.x, -wpos.y) - uPool.xy;
  c *= 1.0 + uPool.w * (exp(-dot(pp, pp) / (uPool.z * uPool.z)) - 0.55);
  vec2 sv = gl_FragCoord.xy / uRes - 0.5;
  c *= mix(vec3(1.0), vec3(0.78, 0.7, 0.62), smoothstep(0.32, 0.95, length(sv * vec2(1.25, 1.0))));
  return c;
}

float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
float sdTri(vec2 p, vec2 p0, vec2 p1, vec2 p2) {
  vec2 e0 = p1 - p0, e1 = p2 - p1, e2 = p0 - p2;
  vec2 v0 = p - p0, v1 = p - p1, v2 = p - p2;
  vec2 pq0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0);
  vec2 pq1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0);
  vec2 pq2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
  float s = sign(e0.x * e2.y - e0.y * e2.x);
  vec2 d = min(min(vec2(dot(pq0, pq0), s * (v0.x * e0.y - v0.y * e0.x)), vec2(dot(pq1, pq1), s * (v1.x * e1.y - v1.y * e1.x))), vec2(dot(pq2, pq2), s * (v2.x * e2.y - v2.y * e2.x)));
  return -sqrt(d.x) * sign(d.y);
}
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
`;

// ---------------------------------------------------------------- panel
export const panelVS = () => HEAD + DEFS() + RELIEF + `
in vec2 aP;
in float aK;   // 0 top surface, 1 side top edge, 2 side bottom edge
in vec3 aN;
uniform mat4 uVP;
out vec2 vP;
out vec3 vW;
out vec3 vN;
out float vK;
void main() {
  vec3 N;
  float z;
  if (aK < 0.5) {
    vec2 r0 = reliefRaw(aP);
    z = r0.x * smoothstep(-2.0, 90.0, r0.y) * VZ;
    float e = 5.0;
    float hx = reliefRaw(aP + vec2(e, 0.0)).x - reliefRaw(aP - vec2(e, 0.0)).x;
    float hy = reliefRaw(aP + vec2(0.0, e)).x - reliefRaw(aP - vec2(0.0, e)).x;
    float fadeN = smoothstep(-7.0, 1.0, r0.y);
    float dzdx = hx * NZ / (2.0 * e) * fadeN, dzdY = -hy * NZ / (2.0 * e) * fadeN;
    N = normalize(vec3(-dzdx, -dzdY, 1.0));
  } else {
    z = aK < 1.5 ? 0.0 : -THICK;
    N = aN;
  }
  vP = aP;
  vW = vec3(aP.x, -aP.y, z);
  vN = N;
  vK = aK;
  gl_Position = uVP * vec4(vW, 1.0);
}
`;

export const panelFS = () => HEAD + DEFS() + COMMON() + `
uniform sampler2D uPieces;
uniform sampler2D uTable;
in vec2 vP;
in vec3 vW;
in vec3 vN;
in float vK;
out vec4 outC;

// territory pieces: two-candidate signed distance reconstruction from the 2x2 neighbourhood
int pieceAt(vec2 p, out float ed, out vec2 eg) {
  vec2 t = p - 0.5;
  ivec2 i0 = ivec2(floor(t));
  vec2 f = t - vec2(i0);
  int ids[4];
  float ds[4];
  for (int k = 0; k < 4; k++) {
    ivec2 c = i0 + ivec2(k & 1, k >> 1);
    if (c.x < 0 || c.y < 0 || c.x >= int(W_) || c.y >= int(H_)) { ids[k] = 0; ds[k] = 31.0; continue; }
    vec4 v = texelFetch(uPieces, c, 0);
    ids[k] = int(v.r * 255.0 + 0.5) + 256 * int(v.g * 255.0 + 0.5);
    ds[k] = v.b * 255.0 / 8.0;
  }
  float best = -1e9;
  int pid = ids[0];
  vec2 g = vec2(0.0, 1.0);
  for (int j = 0; j < 4; j++) {
    int c = ids[j];
    float s0 = ids[0] == c ? ds[0] : -ds[0];
    float s1 = ids[1] == c ? ds[1] : -ds[1];
    float s2 = ids[2] == c ? ds[2] : -ds[2];
    float s3 = ids[3] == c ? ds[3] : -ds[3];
    float s = mix(mix(s0, s1, f.x), mix(s2, s3, f.x), f.y);
    if (s > best) {
      best = s; pid = c;
      g = vec2(mix(s1 - s0, s3 - s2, f.y), mix(s2 - s0, s3 - s1, f.x));
    }
  }
  ed = best;
  eg = length(g) > 1e-4 ? normalize(g) : vec2(0.0, 1.0);
  return pid;
}

// cumulus inlaid in pale ash: 5 clouds x 5 circles
const vec3 CC[25] = vec3[25](
  vec3(175.0, 352.0, 62.0), vec3(262.0, 300.0, 88.0), vec3(356.0, 338.0, 66.0), vec3(112.0, 384.0, 42.0), vec3(424.0, 376.0, 40.0),
  vec3(1400.0, -258.0, 60.0), vec3(1486.0, -312.0, 88.0), vec3(1578.0, -270.0, 66.0), vec3(1654.0, -240.0, 46.0), vec3(1326.0, -232.0, 38.0),
  vec3(985.0, -330.0, 40.0), vec3(1046.0, -362.0, 56.0), vec3(1108.0, -334.0, 44.0), vec3(1156.0, -316.0, 28.0), vec3(934.0, -314.0, 26.0),
  vec3(150.0, -60.0, 42.0), vec3(214.0, -96.0, 58.0), vec3(280.0, -64.0, 42.0), vec3(328.0, -46.0, 28.0), vec3(100.0, -42.0, 28.0),
  vec3(1700.0, 78.0, 42.0), vec3(1760.0, 42.0, 58.0), vec3(1822.0, 74.0, 42.0), vec3(1658.0, 98.0, 28.0), vec3(1860.0, 98.0, 24.0));
const float CBASE[5] = float[5](418.0, -196.0, -298.0, -20.0, 114.0);

void cloud(vec2 p, inout Pc pc) {
  for (int c = 0; c < 5; c++) {
    float d = 1e9;
    float top = 1e9;
    for (int k = 0; k < 5; k++) {
      vec3 ci = CC[c * 5 + k];
      d = smin(d, length(p - ci.xy) - ci.z, 16.0);
      top = min(top, ci.y - ci.z);
    }
    float base = CBASE[c];
    d = max(d, p.y - base);
    if (d < 0.0) {
      float h = base - top;
      float split = base - h * 0.34 + 7.0 * sin(p.x * 0.045 + float(c) * 2.0);
      bool under = p.y > split;
      pc.sp = under ? S_CLOUDSHADE : S_CLOUD;
      pc.ang = 0.0;
      pc.seed = 50.0 + float(c) * 3.0 + (under ? 1.0 : 0.0);
      float de = -d;
      float dsp = abs(p.y - split);
      pc.ed = min(de, dsp);
      pc.eg = de < dsp ? vec2(0.0, 1.0) : vec2(0.0, under ? 1.0 : -1.0);
      pc.sand = 1.6;
      return;
    }
  }
}

void compass(vec2 p, inout Pc pc) {
  vec2 v = p - CMP.xy;
  float r = length(v);
  float R = CMP.z;
  if (r > R + 2.0) return;
  float a = atan(v.y, v.x);
  float st = 0.78539816;
  float kf = floor(a / st + 0.5);
  float th = kf * st;
  int k = int(mod(kf + 8.0, 8.0));
  bool main4 = (k % 2) == 0;
  float tipR = main4 ? R : R * 0.62;
  float c = cos(th), s = sin(th);
  vec2 q = vec2(c * v.x + s * v.y, -s * v.x + c * v.y);
  float ri = R * 0.2;
  vec2 B = vec2(ri * cos(0.3927), ri * sin(0.3927));
  vec2 T = vec2(tipR, 0.0);
  vec2 qa = vec2(q.x, abs(q.y));
  vec2 e = T - B;
  vec2 nrm = normalize(vec2(e.y, -e.x));
  float dEdge = dot(qa - B, nrm);
  // ring behind the star
  float ringR = R * 0.7;
  bool inStar = dEdge > 0.0 && qa.x > 0.0;
  if (inStar) {
    bool upper = q.y > 0.0;
    pc.sp = upper ? (main4 ? S_HOLLY : S_BOXWOOD) : (main4 ? S_EBONY : S_CROSSBAND);
    if (k == 6 && upper) pc.sp = S_SUN; // north point (panel -y) in gold
    pc.ang = th;
    pc.seed = 80.0 + float(k) * 2.0 + (upper ? 1.0 : 0.0);
    pc.ed = min(dEdge, qa.y);
    pc.eg = dEdge < qa.y ? nrm * vec2(1.0, upper ? 1.0 : -1.0) : vec2(-s, c) * (upper ? 1.0 : -1.0);
    pc.eg = -pc.eg;
    pc.sand = 1.3;
    return;
  }
  float rr = abs(r - ringR);
  if (rr < 6.0) {
    pc.sp = rr < 3.0 ? S_HOLLY : S_EBONY;
    pc.ang = a + 1.5708;
    pc.seed = 90.0;
    pc.ed = rr < 3.0 ? 3.0 - rr : 6.0 - rr;
    pc.eg = normalize(v);
    pc.sand = 0.0;
  }
}

void fan(vec2 p, inout Pc pc) {
  vec2 cs[4] = vec2[4](PIC.xy, PIC.zy, PIC.xw, PIC.zw);
  for (int i = 0; i < 4; i++) {
    vec2 v = p - cs[i];
    float r = length(v);
    if (r > FR) continue;
    vec2 sg = vec2(i == 1 || i == 3 ? -1.0 : 1.0, i >= 2 ? -1.0 : 1.0);
    vec2 u = v * sg;
    float a = atan(u.y, u.x);
    if (r < 24.0) { pc.sp = S_EBONY; pc.ang = 0.0; pc.seed = 7.0; pc.ed = 24.0 - r; pc.eg = -normalize(v + 1e-4); pc.sand = 0.0; return; }
    float n = 9.0, st = 1.5707963 / n;
    float k = clamp(floor(a / st), 0.0, n - 1.0);
    float loc = a - (k + 0.5) * st;
    float lobe = (FR - 10.0) - 13.0 * (1.0 - sqrt(max(0.0, 1.0 - pow(abs(loc) / (st * 0.5), 2.0)))); // scalloped shell rim
    if (r > lobe) {
      if (r > FR - 10.0 || r > lobe + 0.0) {
        if (r < FR - 10.0) { pc.sp = S_EBONY; pc.ang = a; pc.seed = 9.0; pc.ed = min(r - lobe, FR - 10.0 - r); pc.eg = normalize(v); pc.sand = 0.0; return; }
      }
      float t = r - (FR - 10.0);
      pc.sp = (t > 3.0 && t < 7.0) ? S_HOLLY : S_EBONY;
      pc.ang = a; pc.seed = 8.0; pc.ed = t < 3.0 ? min(t, 3.0 - t) : (t < 7.0 ? min(t - 3.0, 7.0 - t) : min(t - 7.0, 10.0 - t));
      pc.eg = normalize(v); pc.sand = 0.0; return;
    }
    pc.sp = mod(k, 2.0) < 0.5 ? S_FANA : S_FANB;
    vec2 dirv = normalize(v + 1e-4);
    pc.ang = atan(dirv.y, dirv.x);
    pc.seed = 10.0 + k + float(i) * 10.0;
    float dSeg = r * sin(st * 0.5 - abs(loc));
    float dIn = r - 24.0, dOut = lobe - r;
    pc.ed = min(dSeg, min(dIn, dOut));
    pc.eg = dSeg < min(dIn, dOut) ? vec2(-dirv.y, dirv.x) * -sign(loc) * vec2(sg.x * sg.y) : (dIn < dOut ? dirv : -dirv);
    pc.sand = 1.4;
    return;
  }
}

Pc background(vec2 p) {
  Pc pc;
  pc.mirror = 0.0;
  if (p.y > HORIZON) {
    // four-way book-matched leaves of figured ash below the horizon
    pc.sp = S_MOUNT; pc.ang = 0.35; pc.seed = 61.0; pc.tint = 0.5; pc.sand = 0.5; pc.mirror = 1.0;
    float dx = abs(p.x - MOUNTC.x), dy = abs(p.y - MOUNTC.y), dh = p.y - HORIZON;
    pc.ed = min(min(dx, dy), dh);
    pc.eg = dx < min(dy, dh) ? vec2(sign(p.x - MOUNTC.x), 0.0) : (dy < dh ? vec2(0.0, sign(p.y - MOUNTC.y)) : vec2(0.0, 1.0));
    compass(p, pc);
    fan(p, pc);
    return pc;
  }
  vec2 v = p - SUNC.xy;
  float r = length(v);
  float a = atan(v.y, v.x);
  float n = 44.0, st = 6.2831853 / n;
  float k = floor(a / st);
  float loc = a - (k + 0.5) * st;
  pc.sp = mod(k, 2.0) < 0.5 ? S_SKYA : S_SKYBLUE;
  pc.ang = (k + 0.5) * st;
  pc.seed = 20.0 + k;
  pc.ed = min(r * sin(st * 0.5 - abs(loc)), HORIZON - p.y);
  vec2 tg = vec2(-sin(a), cos(a));
  pc.eg = -sign(loc) * tg;
  pc.tint = 0.5;
  pc.sand = 1.5;
  if (r < SUNC.z + 7.0) {
    if (r < SUNC.z * 0.36) { pc.sp = S_SUN; pc.ang = 0.6; pc.seed = 3.0; pc.ed = SUNC.z * 0.36 - r; pc.eg = -v / max(r, 1e-3); pc.sand = 1.6; }
    else if (r < SUNC.z) {
      float ns = 16.0, ss = 6.2831853 / ns;
      float ks = floor((a + 0.11) / ss);
      float ls = (a + 0.11) - (ks + 0.5) * ss;
      pc.sp = mod(ks, 2.0) < 0.5 ? S_HAY : S_SUN;
      pc.ang = a; pc.seed = 140.0 + ks;
      float dSeg = r * sin(ss * 0.5 - abs(ls));
      pc.ed = min(dSeg, min(r - SUNC.z * 0.36, SUNC.z - r));
      pc.eg = dSeg < min(r - SUNC.z * 0.36, SUNC.z - r) ? -sign(ls) * vec2(-sin(a), cos(a)) : (r - SUNC.z * 0.36 < SUNC.z - r ? v / r : -v / r);
      pc.sand = 1.6;
    }
    else { pc.sp = S_EBONY; pc.ang = a; pc.seed = 4.0; pc.ed = min(r - SUNC.z, SUNC.z + 7.0 - r); pc.eg = v / r; pc.sand = 0.0; }
  }
  cloud(p, pc);
  compass(p, pc);
  fan(p, pc);
  return pc;
}

Pc frame(vec2 p, out vec3 nTilt) {
  Pc pc;
  pc.tint = 0.5;
  pc.sand = 1.0;
  pc.mirror = 0.0;
  nTilt = vec3(0.0);
  float dl = PIC.x - p.x, dr = p.x - PIC.z, dt = PIC.y - p.y, db = p.y - PIC.w;
  float d = max(max(dl, dr), max(dt, db));
  bool vert = max(dl, dr) >= max(dt, db); // left/right side
  float along = vert ? p.y : p.x;
  vec2 outw = vert ? vec2(dl > dr ? -1.0 : 1.0, 0.0) : vec2(0.0, dt > db ? -1.0 : 1.0); // panel coords
  // mitre at the corners
  float dA = max(dl, dr), dB = max(dt, db);
  float mitre = (dA > 0.0 && dB > 0.0) ? abs(dA - dB) * 0.7071 : 1e9;
  float side = vert ? (dl > dr ? 0.0 : 1.0) : (dt > db ? 2.0 : 3.0);
  // bands from the picture outwards
  float e0 = 2.0, e1 = 5.5, e2 = 7.5, e3 = 72.0, e4 = 74.0, e5 = 77.5, e6 = 79.5, e7 = FB - 26.0;
  float lo, hi;
  if (d < e0) { pc.sp = S_EBONY; lo = 0.0; hi = e0; }
  else if (d < e1) { pc.sp = S_HOLLY; lo = e0; hi = e1; }
  else if (d < e2) { pc.sp = S_EBONY; lo = e1; hi = e2; }
  else if (d < e3) { pc.sp = S_CROSSBAND; lo = e2; hi = e3; }
  else if (d < e4) { pc.sp = S_EBONY; lo = e3; hi = e4; }
  else if (d < e5) { pc.sp = S_HOLLY; lo = e4; hi = e5; }
  else if (d < e6) { pc.sp = S_EBONY; lo = e5; hi = e6; }
  else if (d < e7) { pc.sp = S_TULIP; lo = e6; hi = e7; }
  else { pc.sp = S_MOULDING; lo = e7; hi = FB; }
  pc.ed = min(d - lo, hi - d);
  pc.eg = (d - lo < hi - d) ? outw : -outw;
  bool cross = pc.sp == S_CROSSBAND;
  pc.ang = (cross ? (vert ? 0.0 : 1.5708) : (vert ? 1.5708 : 0.0));
  float seg = cross ? 74.0 : 400.0;
  float sid = floor(along / seg);
  pc.seed = 30.0 + side * 37.0 + sid * 1.7 + (cross ? 0.0 : 0.5);
  if (cross) {
    float ds = abs(mod(along, seg) - seg * 0.5);
    float dseam = seg * 0.5 - ds;
    if (dseam < pc.ed) { pc.ed = dseam; pc.eg = vec2(vert ? 0.0 : 1.0, vert ? 1.0 : 0.0) * (mod(along, seg) < seg * 0.5 ? 1.0 : -1.0); }
    pc.tint = fract(sid * 0.618);
    pc.sand = 0.6;
  }
  if (pc.sp == S_HOLLY || pc.sp == S_EBONY) pc.sand = 0.0;
  if (mitre < pc.ed && pc.sp != S_HOLLY && pc.sp != S_EBONY) { pc.ed = mitre; }
  if (pc.sp == S_MOULDING) {
    float t = clamp((d - e7) / (FB - e7), 0.0, 1.0);
    float ph = t * 1.35;
    nTilt = vec3(outw.x, -outw.y, 0.0) * sin(ph) + vec3(0.0, 0.0, cos(ph) - 1.0);
    pc.sand = 0.0;
    pc.ed = min(pc.ed, mitre);
  }
  return pc;
}

void main() {
  vec2 p = vP;
  vec2 dpx = dFdx(p), dpy = dFdy(p);
  float px = max(length(dpx), length(dpy));
  vec3 N = normalize(vN);
  Pc pc;
  pc.tint = 0.5; pc.sand = 1.0; pc.eg = vec2(0.0, 1.0); pc.ed = 99.0; pc.mirror = 0.0;
  float gloss = 1.0;
  if (vK > 0.5) {
    pc.sp = S_MOULDING; pc.ang = abs(N.x) > 0.5 ? 1.5708 : 0.0; pc.seed = 5.0; pc.sand = 0.0;
    // edge of the panel: show the veneer layers near the top
    float depth = -vW.z;
    if (depth < 1.5) { pc.sp = S_HOLLY; }
    vec2 sp2 = abs(N.x) > 0.5 ? vec2(p.y, vW.z * 3.0) : vec2(p.x, vW.z * 3.0);
    p = sp2;
    dpx = dFdx(p); dpy = dFdy(p);
    gloss = 0.5;
  } else if (p.x < PIC.x || p.x > PIC.z || p.y < PIC.y || p.y > PIC.w) {
    vec3 nt;
    pc = frame(p, nt);
    N = normalize(N + nt);
  } else {
    float ed; vec2 eg;
    int pid = pieceAt(p, ed, eg);
    if (pid > 0) {
      vec4 t = texelFetch(uTable, ivec2(pid % 256, pid / 256), 0);
      pc.sp = int(t.r * 255.0 + 0.5);
      pc.ang = t.g * 3.14159265;
      pc.tint = t.b;
      pc.seed = t.a * 255.0 + 100.0;
      pc.ed = ed; pc.eg = eg;
      int s = pc.sp;
      pc.sand = s <= S_ALPSHADE ? 0.55 : s <= S_LIME ? 0.4 : s <= S_WALNUT ? 1.1 : s <= S_ROCKSHADE ? 1.0 : s == S_SNOW ? 0.9 : 0.3;
    } else {
      // stringing around the territory outline, then the sunburst background
      if (ed < 5.6) {
        float lo = ed < 1.4 ? 0.0 : (ed < 4.2 ? 1.4 : 4.2), hi = ed < 1.4 ? 1.4 : (ed < 4.2 ? 4.2 : 5.6);
        pc.sp = (ed >= 1.4 && ed < 4.2) ? S_HOLLY : S_EBONY;
        pc.ang = atan(eg.y, eg.x) + 1.5708; pc.seed = 6.0;
        pc.ed = min(ed - lo, hi - ed); pc.eg = eg; pc.sand = 0.0;
      } else {
        pc = background(p);
        pc.ed = min(pc.ed, ed - 5.6);
      }
    }
  }
  float sheen, pore;
  vec2 pw = p;
  if (pc.mirror > 0.5) {
    vec2 sg = sign(p - MOUNTC);
    pw = MOUNTC + abs(p - MOUNTC);
    dpx *= sg; dpy *= sg;
  }
  vec3 alb = wood(pc.sp, pw, dpx, dpy, pc.ang, pc.seed, pc.tint, sheen, pore);
  if (pc.sp == S_SKYBLUE || pc.sp == S_SKYA) {
    float zen = smoothstep(560.0, -420.0, p.y);
    alb *= pc.sp == S_SKYBLUE ? mix(vec3(1.04, 1.02, 0.96), vec3(0.8, 0.9, 1.04), zen) : mix(vec3(1.0), vec3(0.97, 0.97, 1.0), zen);
  }
  alb = cut(alb, pc, px);
  vec3 c = shade(alb, N, vW, pc.ang, sheen, pore, gloss);
  outC = vec4(c, 1.0);
}
`;

// ---------------------------------------------------------------- table (workbench under the panel)
export const tableVS = () => HEAD + `
in vec2 aP;
out vec2 vNdc;
void main() { vNdc = aP; gl_Position = vec4(aP, 0.0, 1.0); }
`;
export const tableFS = () => HEAD + DEFS() + COMMON() + `
uniform mat4 uInvVP;
uniform vec4 uOuter; // panel outer rect (panel coords)
in vec2 vNdc;
out vec4 outC;
// loose veneer leaves and a marquetry knife lying on the bench
const int NL = 11;
const vec4 LF[NL] = vec4[NL](
  vec4(520.0, -1190.0, 540.0, 118.0), vec4(660.0, -1050.0, 470.0, 104.0), vec4(1520.0, -1130.0, 470.0, 128.0), vec4(1640.0, -1000.0, 410.0, 96.0),
  vec4(430.0, 2190.0, 520.0, 116.0), vec4(560.0, 2060.0, 450.0, 102.0), vec4(1720.0, 2150.0, 400.0, 122.0),
  vec4(-560.0, 260.0, 330.0, 100.0), vec4(-470.0, 1250.0, 300.0, 104.0), vec4(2420.0, 900.0, 150.0, 58.0), vec4(2560.0, 1010.0, 120.0, 50.0));
const vec3 LR[NL] = vec3[NL](
  vec3(-0.07, float(S_POPLARSHADE), 0.0), vec3(0.05, float(S_HAY), 1.0), vec3(0.12, float(S_WALNUT), 2.0), vec3(-0.04, float(S_MEADOWSUN), 3.0),
  vec3(0.06, float(S_WATER), 4.0), vec3(-0.08, float(S_CHERRY), 5.0), vec3(0.17, float(S_HOLLY), 6.0),
  vec3(1.48, float(S_TULIP), 7.0), vec3(1.66, float(S_ROCKSUN), 8.0), vec3(0.3, float(S_BOXWOOD), 19.0), vec3(-0.5, float(S_HOLLY), 20.0));
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
void main() {
  vec4 a = uInvVP * vec4(vNdc, -1.0, 1.0);
  vec4 b = uInvVP * vec4(vNdc, 1.0, 1.0);
  a.xyz /= a.w; b.xyz /= b.w;
  vec3 d = b.xyz - a.xyz;
  float t = (-THICK - a.z) / d.z;
  vec3 hit = a.xyz + d * t;
  vec2 p = vec2(hit.x, -hit.y);
  vec2 dpx = dFdx(p), dpy = dFdy(p);
  float px = max(length(dpx), length(dpy));
  // oak planks running east-west
  float pw = 340.0;
  float pl = floor(p.y / pw);
  float seed = pl * 3.7 + 200.0;
  float sheen, pore;
  vec3 alb = wood(S_OAK, p * 0.7 + vec2(pl * 517.0, 0.0), dpx * 0.7, dpy * 0.7, 0.0, seed, fract(pl * 0.37), sheen, pore);
  float seam = abs(mod(p.y, pw) - pw * 0.5);
  float sd = pw * 0.5 - seam;
  alb *= mix(0.45, 1.0, smoothstep(0.6, 3.0 + px, sd));
  float gloss = 0.3, ang = 0.0;
  vec2 off = -uKeyFrom * 14.0;
  float shadow = 1.0;
  // veneer leaves (matte, unpolished)
  int top = -1; float topD = 0.0;
  for (int i = 0; i < NL; i++) {
    vec2 q = rot(-LR[i].x) * (p - LF[i].xy);
    float rag = (texture(uNoise, q * vec2(0.002, 0.03) + LR[i].z).w - 0.5) * 14.0;
    float dd = sdBox(q, LF[i].zw - vec2(abs(q.y) * 0.02, 0.0)) + (abs(q.x) > LF[i].z - 30.0 ? rag : 0.0);
    vec2 qs = rot(-LR[i].x) * (p - LF[i].xy - off);
    float ds = sdBox(qs, LF[i].zw);
    shadow *= mix(1.0, 0.55, 1.0 - smoothstep(-3.0, 18.0, ds));
    if (dd < 0.0) { top = i; topD = -dd; shadow = 1.0; }
  }
  if (top >= 0) {
    int spc = int(LR[top].y + 0.5);
    ang = LR[top].x;
    float sh2, po2;
    alb = wood(spc, p * 0.8, dpx * 0.8, dpy * 0.8, ang, 500.0 + LR[top].z * 13.0, 0.5, sh2, po2);
    alb *= 0.8 + 0.2 * smoothstep(0.0, 3.0 + px, topD);
    alb = mix(alb, vec3(dot(alb, vec3(0.33))) * vec3(1.08, 1.0, 0.88), 0.22) * 1.06;
    if (LR[top].z > 18.0) { // offcuts already shaded in the hot sand: scorched towards one end
      vec2 q = rot(-LR[top].x) * (p - LF[top].xy);
      float sc = smoothstep(-0.2, 1.0, q.x / LF[top].z);
      alb = mix(alb, alb * vec3(0.45, 0.32, 0.22), sc * sc);
    }
    sheen = sh2 * 0.5; pore = po2; gloss = 0.05;
  }
  // a tin of fine sand, the marquetarian's stove for scorching the edges
  vec2 tc = p - vec2(2470.0, 470.0);
  float tr = length(tc);
  shadow *= mix(1.0, 0.5, 1.0 - smoothstep(180.0, 240.0, length(tc - off * 3.0)));
  vec3 Nt = vec3(0.0, 0.0, 1.0);
  if (tr < 200.0) {
    shadow = 1.0;
    if (tr > 176.0) {
      float rr = (tr - 188.0) / 12.0;
      Nt = normalize(vec3(tc.x / tr * rr, -tc.y / tr * rr, 1.0));
      alb = vec3(0.6, 0.6, 0.62) * (0.9 + 0.1 * texture(uNoise, tc * 0.01).z);
      gloss = 2.2; sheen = 0.0; pore = 0.0;
    } else {
      vec2 gu = tc / 9.0;
      vec4 gr = textureGrad(uNoise, gu, dpx / 9.0, dpy / 9.0);
      vec4 gr2 = textureGrad(uNoise, tc / 240.0, dpx / 240.0, dpy / 240.0);
      alb = mix(vec3(0.9, 0.78, 0.55), vec3(0.7, 0.55, 0.36), gr.w * 0.7 + gr2.x * 0.5);
      alb *= 0.72 + 0.28 * smoothstep(176.0, 120.0, tr);
      gloss = 0.0; sheen = 0.0; pore = 0.0;
      Nt = normalize(vec3((gr2.xy - 0.5) * 0.6, 1.0));
    }
  }
  // marquetry knife on the near side
  vec2 kq = rot(-0.42) * (p - vec2(1240.0, 2030.0));
  float handle = sdBox(kq - vec2(-120.0, 0.0), vec2(170.0, 19.0)) - 6.0;
  float ferrule = sdBox(kq - vec2(62.0, 0.0), vec2(22.0, 21.0)) - 3.0;
  float blade = sdTri(kq, vec2(84.0, -15.0), vec2(84.0, 15.0), vec2(250.0, -15.0));
  vec2 ksh = rot(-0.42) * (p - vec2(1240.0, 2030.0) - off * 2.2);
  float kshadow = min(sdBox(ksh - vec2(-40.0, 0.0), vec2(290.0, 22.0)), 1e9);
  shadow *= mix(1.0, 0.5, 1.0 - smoothstep(-6.0, 26.0, kshadow));
  vec3 N = Nt;
  if (handle < 0.0) {
    float sh3, po3;
    alb = wood(S_WALNUT, p, dpx, dpy, -0.42, 900.0, 0.6, sh3, po3);
    float r = clamp(kq.y / 25.0, -1.0, 1.0);
    N = normalize(vec3(rot(0.42) * vec2(0.0, -r) * vec2(1.0, -1.0), 1.0 - r * r * 0.5));
    gloss = 1.4; shadow = 1.0;
  } else if (ferrule < 0.0) {
    float r = clamp(kq.y / 24.0, -1.0, 1.0);
    alb = mix(vec3(0.86, 0.66, 0.3), vec3(1.0, 0.86, 0.5), 0.5 + 0.5 * cos(r * 2.4));
    N = normalize(vec3(rot(0.42) * vec2(0.0, -r) * vec2(1.0, -1.0), 1.0 - r * r * 0.5));
    gloss = 3.0; shadow = 1.0;
  } else if (blade < 0.0) {
    alb = mix(vec3(0.62, 0.64, 0.68), vec3(0.85, 0.87, 0.9), smoothstep(-15.0, 15.0, kq.y)) * (0.92 + 0.08 * texture(uNoise, kq * vec2(0.002, 0.2)).z);
    gloss = 2.5; shadow = 1.0;
  }
  // soft shadow of the panel (thrown away from the lamp)
  vec2 c = (uOuter.xy + uOuter.zw) * 0.5, hs = (uOuter.zw - uOuter.xy) * 0.5;
  float dr = sdBox(p - c + uKeyFrom * 46.0, hs);
  float sh = 1.0 - 0.62 * (1.0 - smoothstep(-30.0, 120.0, dr));
  float contact = 1.0 - 0.5 * (1.0 - smoothstep(0.0, 22.0, sdBox(p - c, hs)));
  // the lamp pool: the bench fades into the warm workshop dark
  float r = length((p - c) / vec2(1.2, 1.0));
  float pool = 0.3 + 0.9 * exp(-pow(r / 2400.0, 2.0));
  vec3 col = shade(alb, N, hit, ang, sheen, pore, gloss) * sh * contact * pool * shadow;
  col = mix(col, col * vec3(0.92, 0.84, 0.76), 0.35);
  outC = vec4(col, 1.0);
}
`;

// ---------------------------------------------------------------- pictorial inlays (houses, trees, flocks)
export const motifVS = () => HEAD + DEFS() + RELIEF + `
in vec2 aC;
in vec4 iA; // x, y, type, size
in float iS;
uniform mat4 uVP;
uniform float uMinSize; // hide motifs smaller than this (texels per pixel based)
out vec2 vL;
out vec2 vP;
out vec3 vW;
flat out int vT;
out float vS;
void main() {
  float s = iA.w;
  vec2 l = aC * s * 1.4;
  vec2 p = iA.xy + vec2(l.x, -l.y);
  float z = relief(iA.xy) * VZ + 0.8;
  if (iA.z > 7.5) { // birds are inlaid into the sky, slightly tilted
    float a = (iS - 0.5) * 0.5;
    l = mat2(cos(a), sin(a), -sin(a), cos(a)) * l;
    p = iA.xy + vec2(l.x, -l.y);
    l = aC * s * 1.4;
  }
  vL = l / s;
  vP = p;
  vW = vec3(p.x, -p.y, z);
  vT = int(iA.z + 0.5);
  vS = iS;
  gl_Position = uVP * vec4(vW, 1.0);
}
`;
export const motifFS = () => HEAD + DEFS() + COMMON() + `
in vec2 vL;
in vec2 vP;
in vec3 vW;
flat in int vT;
in float vS;
out vec4 outC;
// each motif returns the outer sdf (units of motif size) and fills the piece
float house(vec2 u, inout Pc pc) {
  float walls = sdBox(u - vec2(0.0, -0.17), vec2(0.34, 0.2));
  float roof = sdTri(u, vec2(-0.45, 0.02), vec2(0.45, 0.02), vec2(0.0, 0.38));
  float chim = sdBox(u - vec2(0.2, 0.27), vec2(0.04, 0.09));
  float door = sdBox(u - vec2(0.11, -0.27), vec2(0.06, 0.1));
  float win = sdBox(u - vec2(-0.16, -0.13), vec2(0.055, 0.05));
  float outer = min(min(walls, roof), chim);
  if (door < 0.0) { pc.sp = S_WALNUT; pc.ed = -door; pc.ang = 1.57; }
  else if (win < 0.0) { pc.sp = S_EBONY; pc.ed = -win; }
  else if (roof < 0.0) { bool l = u.x < 0.0; pc.sp = l ? S_ROOF : S_ROOFSHADE; pc.ed = min(-roof, abs(u.x)); pc.ang = l ? -0.68 : 0.68; pc.eg = vec2(0.0, -1.0); }
  else if (chim < 0.0) { pc.sp = S_ROOFSHADE; pc.ed = -chim; }
  else { pc.sp = S_BOXWOOD; pc.ed = min(-walls, min(door, win)); pc.ang = 0.0; }
  return outer;
}
float church(vec2 u, inout Pc pc) {
  float tower = sdBox(u - vec2(-0.12, -0.08), vec2(0.15, 0.36));
  float spire = sdTri(u, vec2(-0.3, 0.27), vec2(0.06, 0.27), vec2(-0.12, 0.6));
  float nave = sdBox(u - vec2(0.2, -0.27), vec2(0.2, 0.17));
  float naveRoof = sdTri(u, vec2(0.0, -0.11), vec2(0.44, -0.11), vec2(0.44, 0.06));
  float bell = sdBox(u - vec2(-0.12, 0.13), vec2(0.05, 0.07));
  float outer = min(min(tower, spire), min(nave, naveRoof));
  if (bell < 0.0) { pc.sp = S_EBONY; pc.ed = -bell; }
  else if (spire < 0.0) { bool l = u.x < -0.12; pc.sp = l ? S_SLATE : S_EBONY; if (l) pc.sp = S_SLATE; pc.ed = min(-spire, abs(u.x + 0.12)); pc.ang = 1.2; }
  else if (tower < 0.0) { bool l = u.x < -0.12; pc.sp = l ? S_BOXWOOD : S_WALLSHADE; pc.ed = min(min(-tower, abs(u.x + 0.12)), bell); pc.ang = 1.5708; }
  else if (naveRoof < 0.0) { pc.sp = S_ROOFSHADE; pc.ed = -naveRoof; pc.ang = 0.37; }
  else { pc.sp = S_WALLSHADE; pc.ed = min(-nave, tower); }
  return outer;
}
float fir(vec2 u, inout Pc pc) {
  float t1 = sdTri(u, vec2(-0.36, -0.28), vec2(0.36, -0.28), vec2(0.0, 0.12));
  float t2 = sdTri(u, vec2(-0.28, -0.06), vec2(0.28, -0.06), vec2(0.0, 0.32));
  float t3 = sdTri(u, vec2(-0.19, 0.16), vec2(0.19, 0.16), vec2(0.0, 0.5));
  float trunk = sdBox(u - vec2(0.0, -0.36), vec2(0.045, 0.09));
  float crown = min(min(t1, t2), t3);
  float outer = min(crown, trunk);
  if (crown < 0.0) { bool l = u.x < 0.0; pc.sp = l ? S_FIRLIGHT : S_FIR; pc.ed = min(-crown, abs(u.x)); pc.ang = 1.5708; pc.eg = vec2(l ? -1.0 : 1.0, 0.0); }
  else { pc.sp = S_WALNUT; pc.ed = -trunk; pc.ang = 1.5708; }
  return outer;
}
float tree(vec2 u, inout Pc pc) {
  float c1 = length(u - vec2(0.0, 0.08)) - 0.27;
  float c2 = length(u - vec2(-0.17, -0.02)) - 0.17;
  float c3 = length(u - vec2(0.17, -0.0)) - 0.18;
  float crown = smin(smin(c1, c2, 0.06), c3, 0.06);
  float trunk = sdBox(u - vec2(0.0, -0.3), vec2(0.045, 0.12));
  float outer = min(crown, trunk);
  if (crown < 0.0) { float sx = u.x + u.y * 0.4 + 0.02; bool l = sx < 0.0; pc.sp = l ? S_TREELIGHT : S_TREE; pc.ed = min(-crown, abs(sx) * 0.9); pc.ang = 0.8; }
  else { pc.sp = S_WALNUT; pc.ed = -trunk; pc.ang = 1.5708; }
  return outer;
}
float poplar(vec2 u, inout Pc pc) {
  vec2 q = (u - vec2(0.0, 0.08)) / vec2(0.15, 0.44);
  float crown = (length(q) - 1.0) * 0.15;
  float trunk = sdBox(u - vec2(0.0, -0.38), vec2(0.035, 0.08));
  float outer = min(crown, trunk);
  if (crown < 0.0) { bool l = u.x < 0.0; pc.sp = l ? S_TREELIGHT : S_TREE; pc.ed = min(-crown, abs(u.x)); pc.ang = 1.5708; }
  else { pc.sp = S_WALNUT; pc.ed = -trunk; pc.ang = 1.5708; }
  return outer;
}
float sheep(vec2 u, inout Pc pc, float flip) {
  u.x *= flip;
  vec2 q = u / vec2(0.36, 0.23);
  float body = (length(q) - 1.0) * 0.23;
  float head = length(u - vec2(0.36, 0.08)) - 0.12;
  float legs = min(sdBox(u - vec2(-0.18, -0.27), vec2(0.035, 0.08)), sdBox(u - vec2(0.18, -0.27), vec2(0.035, 0.08)));
  float outer = min(min(body, head), legs);
  if (head < 0.0) { pc.sp = S_EBONY; pc.ed = -head; }
  else if (body < 0.0) { pc.sp = S_HOLLY; pc.ed = -body; pc.ang = 0.0; }
  else { pc.sp = S_EBONY; pc.ed = -legs; }
  return outer;
}
float cow(vec2 u, inout Pc pc, float flip) {
  u.x *= flip;
  float body = sdBox(u - vec2(-0.03, 0.0), vec2(0.3, 0.15)) - 0.05;
  float head = sdBox(u - vec2(0.36, 0.1), vec2(0.08, 0.09)) - 0.02;
  float legs = min(sdBox(u - vec2(-0.24, -0.24), vec2(0.04, 0.1)), sdBox(u - vec2(0.18, -0.24), vec2(0.04, 0.1)));
  float spot = length(u - vec2(-0.08, 0.04)) - 0.11;
  float outer = min(min(body, head), legs);
  if (body < 0.0 && spot < 0.0) { pc.sp = S_HOLLY; pc.ed = min(-spot, -body); }
  else if (body < 0.0 || head < 0.0) { pc.sp = S_COW; pc.ed = body < 0.0 ? min(-body, spot) : -head; pc.ang = 0.0; }
  else { pc.sp = S_EBONY; pc.ed = -legs; }
  return outer;
}
float bird(vec2 u, inout Pc pc, float flip) {
  u.x = abs(u.x);
  float outer1 = length(u - vec2(0.24, -0.18)) - 0.26;
  float inner1 = length(u - vec2(0.24, -0.3)) - 0.3;
  float w = max(outer1, -inner1);
  w = max(w, -u.y - 0.12);
  pc.sp = S_EBONY; pc.ed = -w; pc.ang = 0.0; pc.sand = 0.0;
  return w;
}
float hay(vec2 u, inout Pc pc) {
  float dome = max(length(u - vec2(0.0, -0.18)) - 0.42, -(u.y + 0.2));
  pc.sp = S_HAY; pc.ed = -dome; pc.ang = 0.0;
  return dome;
}
void main() {
  vec2 u = vL;
  Pc pc;
  pc.ang = 0.0; pc.seed = vS * 977.0 + 300.0; pc.tint = vS; pc.eg = vec2(0.0, 1.0); pc.sand = 1.0; pc.ed = 1.0; pc.sp = S_BOXWOOD;
  float flip = vS > 0.5 ? 1.0 : -1.0;
  float o;
  if (vT == 0) o = house(u, pc);
  else if (vT == 1) o = church(u, pc);
  else if (vT == 2) o = fir(u, pc);
  else if (vT == 3) o = tree(u, pc);
  else if (vT == 4) o = poplar(u, pc);
  else if (vT == 5) o = sheep(u, pc, flip);
  else if (vT == 6) o = cow(u, pc, flip);
  else if (vT == 8) o = bird(u, pc, flip);
  else o = hay(u, pc);
  vec2 dpx = dFdx(vP), dpy = dFdy(vP);
  float px = max(length(dpx), length(dpy));
  float s = length(dFdx(u)) + length(dFdy(u)); // motif units per pixel
  float cov = clamp(0.5 - o / max(s * 0.7, 1e-4), 0.0, 1.0);
  float sizePx = 2.0 / max(s, 1e-5);
  if (vT >= 2 && vT <= 4) cov *= mix(0.25, 1.0, smoothstep(5.0, 11.0, sizePx)); // trees melt into the veneer from afar
  if (vT >= 5 && vT <= 7) cov *= smoothstep(3.0, 6.0, sizePx);
  if (cov <= 0.002) discard;
  // piece edges measured in texels
  float sizeT = px / max(s * 0.5, 1e-5);
  pc.ed = pc.ed * sizeT;
  pc.sand *= 0.45;
  float sheen, pore;
  vec3 alb = wood(pc.sp, vP * 1.6, dpx * 1.6, dpy * 1.6, pc.ang, pc.seed, pc.tint, sheen, pore);
  alb = cut(alb, pc, px);
  // outer knife line
  float ol = smoothstep(0.0, max(s * 1.4, 0.06), -o);
  alb *= mix(0.45, 1.0, ol);
  vec3 c = shade(alb, vec3(0.0, 0.0, 1.0), vW, pc.ang, sheen, pore, 1.0);
  outC = vec4(c * cov, cov);
}
`;

// ---------------------------------------------------------------- inlaid lettering
export const labelVS = () => HEAD + DEFS() + RELIEF + `
in vec2 aC;
in vec4 iA; // anchor x,y (panel), half size w,h (texels)
in vec4 iB; // atlas rect u0 v0 u1 v1
in vec3 iC; // alpha, rotation, style (0 boxwood plaque, 1 ebony plaque)
uniform mat4 uVP;
flat out float vStyle;
out vec2 vUV;
out vec2 vP;
out vec3 vW;
out float vA;
out vec2 vL;
void main() {
  vec2 l = aC * iA.zw * 2.0;
  float c = cos(iC.y), s = sin(iC.y);
  vec2 r = vec2(c * l.x - s * l.y, s * l.x + c * l.y);
  vec2 p = iA.xy + vec2(r.x, -r.y);
  float z = relief(iA.xy) * VZ + 1.2;
  vUV = mix(iB.xy, iB.zw, vec2(aC.x + 0.5, 0.5 - aC.y));
  vP = p;
  vL = aC;
  vW = vec3(p.x, -p.y, z);
  vA = iC.x;
  vStyle = iC.z;
  gl_Position = uVP * vec4(vW, 1.0);
}
`;
export const labelFS = () => HEAD + DEFS() + COMMON() + `
uniform sampler2D uAtlas;
in vec2 vUV;
in vec2 vP;
in vec3 vW;
in float vA;
in vec2 vL;
flat in float vStyle;
out vec4 outC;
void main() {
  vec4 m = texture(uAtlas, vUV);
  if (m.r < 0.004 || vA < 0.004) discard;
  vec2 dpx = dFdx(vP), dpy = dFdy(vP);
  float px = max(length(dpx), length(dpy));
  float sheen, pore, sh2, po2;
  bool dark = vStyle > 0.5;
  vec3 plaque = wood(dark ? S_EBONY : S_BOXWOOD, vP * 2.0, dpx * 2.0, dpy * 2.0, 0.0, 400.0, 0.6, sheen, pore);
  vec3 ink = wood(dark ? S_HOLLY : S_EBONY, vP * 2.0, dpx * 2.0, dpy * 2.0, 0.0, 401.0, 0.5, sh2, po2);
  if (dark) plaque *= 1.35;
  // sand-scorched rim of the cartouche
  plaque = mix(plaque, plaque * vec3(0.6, 0.47, 0.36), (1.0 - smoothstep(0.35, 0.95, m.a)) * 0.85);
  vec3 alb = mix(plaque, ink, max(m.g, m.b));
  // knife lines at every boundary
  float edge = 1.0 - abs(m.g - 0.5) * 2.0;
  float edge2 = 1.0 - abs(m.r - 0.5) * 2.0;
  alb *= 1.0 - 0.35 * max(edge, edge2);
  vec3 c = shade(alb, vec3(0.0, 0.0, 1.0), vW, 0.0, sheen, pore, 1.0);
  float a = m.r * vA;
  outC = vec4(c * a, a);
}
`;
