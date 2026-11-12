// Vol — the whole picture is one fragment shader: no meshes, every pixel marches a ray
// through the valley's height field, the cloud sea and the drifting cumulus.
import { EXAG, DATUM } from './bake.js';

export const VERT = `#version 300 es
void main(){ vec2 p = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)) * 4.0 - 1.0; gl_Position = vec4(p, 0.0, 1.0); }`;

export const SCENE = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uH;      // RG16F: y (km, exaggerated), signed distance to the coast (km, + outside)
uniform sampler2D uLand;   // forest, field tone, village, water
uniform sampler2D uNoise;  // tileable: fbm, billows, fine fbm, small domes
uniform vec3 uCam, uF, uR, uU, uSun;
uniform vec2 uRes, uInvW, uOff, uOutlet;
uniform vec4 uBox;         // land bbox xz min / max
uniform float uYMax, uPix, uShift, uCamDist, uTime, uHd, uPuffHole;
uniform int uSteps, uShadowSteps, uPuffSteps, uSeaSteps;
out vec4 o;

const float EXAG = ${EXAG.toFixed(3)};
const float TEXEL = 0.0564;
const float LIP = 1.45;
const float SEA = -4.4;            // cloud sea datum
const float SEATOP = 56.0;
const float PB = 5.4, PT = 7.7, PL = 4.7;   // base, top and lowest belly of the cumulus slab
const float BELLY = 0.3;    // fair-weather cumulus slab
const vec2  ISLE = vec2(38.2, 25.9);
const vec3  HAZE = vec3(0.86, 0.925, 0.985);

float sat(float x){ return clamp(x, 0.0, 1.0); }
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float lodAt(float t){ return clamp(log2(max(t * uPix / TEXEL, 1.0)), 0.0, 5.0); }
vec2 hs(vec2 xz, float lod){ return textureLod(uH, xz * uInvW, lod).rg; }
vec4 nz(vec2 p, float t, float sc){ return textureLod(uNoise, p * sc, log2(max(t * uPix * sc * 256.0, 1.0))); }

// ------------------------------------------------------------------ clouds as height fields
// Every cloud is the top of a pile of balls: an envelope dome carrying spherical lobes of two sizes
// (the noise atlas' G channel holds true spherical caps), so silhouettes come out as cauliflower arcs.
float seaH(vec2 xz, float t, float soft){
  vec2 q = xz + uOff;
  float pil = textureLod(uNoise, q * 0.021, log2(max(t * uPix * 0.021 * 256.0, 1.0)) + soft).g;
  float h = SEA + 1.7 * (pil - 0.69);
  // towering cumulus, far out: three stacked tiers of lobes, each a steep-sided dome. They keep clear of
  // the island and of the air between the eye and the valley, so they always stand behind it.
  float ring = smoothstep(62.0, 120.0, length(xz - ISLE)) * smoothstep(uHd + 35.0, uHd + 85.0, length(xz - uCam.xz));
  if (ring > 0.0) {
    float m = nz(q + vec2(17.0, 123.0), t, 0.0026).r;
    float lob = textureLod(uNoise, q * 0.0095 + 0.4, log2(max(t * uPix * 0.0095 * 256.0, 1.0)) + soft).g;
    float mm = m + 0.16 * (lob - 0.85);
    float t1 = sat((mm - 0.56) / 0.07), t2 = sat((mm - 0.65) / 0.07), t3 = sat((mm - 0.74) / 0.07);
    float tow = 9.0 * sqrt(t1 * (2.0 - t1)) + 11.0 * sqrt(t2 * (2.0 - t2)) + 11.0 * sqrt(t3 * (2.0 - t3));
    h += ring * (tow + 15.0 * (lob - 0.69) * t1);
  }
  return h;
}
float puffH(vec2 xz, float t, float soft){
  vec2 e = (xz - ISLE) / vec2(27.0, 22.0);
  float isle = 1.0 - smoothstep(1.2, 2.1, dot(e, e));
  if (isle <= 0.0) return 0.0;
  vec2 q = xz + uOff * 1.35 + vec2(7.0, 40.0);
  float m = nz(q, t, 0.027).r;
  float lob = textureLod(uNoise, q * 0.075, log2(max(t * uPix * 0.075 * 256.0, 1.0)) + soft).g;
  // the cumulus thin out and vanish while the eye crosses their layer (uPuffHole → 1), so it never flies blind
  float c = sat((m + 0.08 * (lob - 0.85) - 0.762 - 0.3 * uPuffHole) / 0.10) * isle * (1.0 - uPuffHole);
  return sqrt(c * (2.0 - c)) * (0.22 + 0.45 * c) + smoothstep(0.0, 0.3, c) * 3.0 * (lob - 0.69);
}
vec3 cloudPaint(float L, float w){
  vec3 c = vec3(0.60, 0.68, 0.93);
  c = mix(c, vec3(0.75, 0.81, 0.98), smoothstep(0.21 - w, 0.21 + w, L));
  c = mix(c, vec3(0.89, 0.93, 1.0), smoothstep(0.40 - w, 0.40 + w, L));
  c = mix(c, vec3(1.0, 0.995, 0.97), smoothstep(0.57 - w, 0.57 + w, L));
  return c;
}

// ------------------------------------------------------------------ sky
vec3 skyGrad(vec3 rd){
  float y = max(rd.y, 0.0);
  float sunAz = max(dot(normalize(rd.xz), normalize(uSun.xz)), 0.0);
  vec3 hor = mix(vec3(0.80, 0.90, 0.99), vec3(1.0, 0.96, 0.84), 0.2 + 0.5 * sunAz * sunAz);
  vec3 col = mix(hor, vec3(0.50, 0.75, 0.97), smoothstep(0.0, 0.16, y));
  col = mix(col, vec3(0.247, 0.561, 0.878), smoothstep(0.08, 0.42, y));
  col = mix(col, vec3(0.15, 0.42, 0.82), smoothstep(0.4, 0.95, y));
  return col;
}
vec3 sky(vec3 rd){
  vec3 col = skyGrad(rd);
  vec3 hor = skyGrad(vec3(rd.x, 0.0, rd.z));
  float sd = max(dot(rd, uSun), 0.0);
  col += vec3(1.0, 0.86, 0.6) * (0.20 * pow(sd, 6.0) + 0.5 * pow(sd, 90.0));
  col = mix(col, vec3(1.0, 0.99, 0.93), smoothstep(0.9990, 0.9995, sd));
  float az = atan(rd.x, -rd.z) / 6.2831853;
  float el = rd.y / max(length(rd.xz), 1e-3);
  // high cirrus: a few dry-brush strokes
  vec2 ci = vec2(az * 5.0 + uTime * 0.0012, el * 1.9 - az * 1.3);
  float cir = textureLod(uNoise, ci * vec2(1.0, 4.0), 0.0).b * 0.5 + textureLod(uNoise, ci * vec2(0.5, 2.0) + 0.3, 0.0).r;
  col = mix(col, vec3(0.93, 0.96, 1.0), 0.5 * smoothstep(0.86, 1.12, cir) * smoothstep(0.13, 0.3, el) * smoothstep(2.6, 1.2, el));
  // painted backdrop: banks of cumulus standing on the horizon, far beyond the marched ones
  float saz = atan(uSun.x, -uSun.z) / 6.2831853;
  float dz = fract(saz - az + 0.5) - 0.5;
  vec2 sdir = normalize(vec2(dz * 6.28, uSun.y - el) + 1e-4);
  for (int k = 1; k >= 0; k--) {
    float fk = float(k);
    float u = az + uTime * (0.0004 + 0.00025 * fk) + fk * 0.37;
    float prof = textureLod(uNoise, vec2(u * (2.0 + fk), 0.23 + 0.31 * fk), 0.0).r;
    float top = (0.02 + 0.30 * sat((prof - 0.42) / 0.45)) * (1.0 - 0.5 * fk);
    float K = 12.0 + 9.0 * fk;
    vec2 cu = vec2(u * K, el * K / 6.2831853 + fk * 0.5);
    float g = textureLod(uNoise, cu, 0.0).g;
    float d = top + (0.13 - 0.05 * fk) * (g - 0.86) - el;
    float a = smoothstep(0.0, 0.004, d) * smoothstep(-0.02, 0.012, el);
    float gs = textureLod(uNoise, cu + sdir * vec2(1.0, 1.0) * 0.010, 0.5).g;
    float L = 0.50 + 5.0 * (g - gs) + 0.30 * sat(el / max(top, 0.03)) - 0.16 * sat(d * 9.0);
    vec3 cc = cloudPaint(L, 0.03);
    cc = mix(cc, hor, 0.14 + 0.26 * fk + 0.5 * smoothstep(0.07, 0.0, el));
    col = mix(col, cc, a);
  }
  return col;
}

// ------------------------------------------------------------------ terrain march
float wallBottom(vec2 xz){
  float a = textureLod(uNoise, xz * 0.021, 0.0).r, b = textureLod(uNoise, xz * 0.17, 0.0).b;
  return -0.7 - 1.1 * a - 0.7 * b * b;
}
// returns t (or -1). kind: 1 ground, 2 cliff
float marchLand(vec3 ro, vec3 rd, float tmax, out int kind){
  kind = 0;
  vec3 inv = 1.0 / (abs(rd) + 1e-6) * sign(rd + 1e-9);
  vec3 bmin = vec3(uBox.x, -3.6, uBox.y), bmax = vec3(uBox.z, uYMax, uBox.w);
  vec3 t0 = (bmin - ro) * inv, t1 = (bmax - ro) * inv;
  vec3 ta = min(t0, t1), tb = max(t0, t1);
  float tn = max(max(ta.x, ta.y), max(ta.z, 0.0)), tf = min(min(tb.x, tb.y), min(tb.z, tmax));
  if (tn >= tf) return -1.0;
  float hl = max(length(rd.xz), 1e-3);
  float t = tn, tp = tn; bool hit = false;
  for (int i = 0; i < 110; i++) {
    if (i >= uSteps) break;
    vec3 p = ro + rd * t;
    vec2 s = hs(p.xz, lodAt(t));
    float dt;
    if (s.g > 0.0) dt = s.g * 0.9 / hl;
    else {
      float g = p.y - s.r;
      if (g < 0.0) { hit = true; break; }
      dt = g / (LIP * hl - rd.y);
    }
    tp = t; t += max(dt, t * uPix * 0.8 + 0.004);
    if (t > tf) break;
  }
  if (!hit) return -1.0;
  float a = tp, b = t;
  for (int i = 0; i < 7; i++) {
    float mid = 0.5 * (a + b); vec3 p = ro + rd * mid; vec2 s = hs(p.xz, lodAt(mid));
    if (s.g < 0.0 && p.y < s.r) b = mid; else a = mid;
  }
  vec3 p = ro + rd * b; vec2 s = hs(p.xz, lodAt(b));
  float under = s.r - p.y;
  if (under > 0.03 + b * uPix * 1.5 && s.g > -0.35) {
    if (p.y < wallBottom(p.xz)) return -1.0;
    kind = 2;
  } else kind = 1;
  return b;
}

float sunShadow(vec3 p, float t){
  float res = 1.0, st = 0.07 + t * uPix * 2.0, tt = st * 1.5, lod = lodAt(t) + 0.7;
  for (int i = 0; i < 24; i++) {
    if (i >= uShadowSteps) break;
    vec3 q = p + uSun * tt;
    if (q.y > uYMax) break;
    vec2 s = hs(q.xz, lod);
    if (s.g > 0.25) break;
    float g = q.y - s.r;
    res = min(res, 7.0 * g / tt);
    if (res < 0.0) break;
    tt += max(st, g * 0.55);
  }
  return sat(res);
}
float puffShadow(vec3 p, float t){
  vec2 q = p.xz + uSun.xz * ((PB + 0.4 - p.y) / uSun.y);
  return smoothstep(0.02, 0.5, puffH(q, t + 6.0, 1.0));
}

// Chebyshev Voronoi: a patchwork of blocky fields. x: id hash, y: edge distance, zw: offset to the cell centre
vec4 patchwork(vec2 x){
  vec2 n = floor(x), f = fract(x); float d1 = 9.0, d2 = 9.0; vec2 id = n, ctr = vec2(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j));
    vec2 r = g + 0.12 + 0.76 * hash22(n + g) - f;
    float d = max(abs(r.x) * 1.35, abs(r.y));
    if (d < d1) { d2 = d1; d1 = d; id = n + g; ctr = r; } else if (d < d2) d2 = d;
  }
  return vec4(hash12(id + 3.7), d2 - d1, ctr);
}

vec3 fieldColour(float h, float tone){
  h = fract(h + tone * 0.35);
  vec3 c = vec3(0.56, 0.78, 0.35);
  c = mix(c, vec3(0.72, 0.84, 0.42), step(0.26, h));
  c = mix(c, vec3(0.40, 0.70, 0.36), step(0.44, h));
  c = mix(c, vec3(0.80, 0.86, 0.47), step(0.58, h));
  c = mix(c, vec3(0.93, 0.83, 0.46), step(0.70, h));
  c = mix(c, vec3(0.86, 0.68, 0.40), step(0.88, h));
  c = mix(c, vec3(0.50, 0.76, 0.40), step(0.95, h));
  return c;
}

vec3 shadeLand(vec3 p, vec3 rd, float t){
  float lod = lodAt(t);
  float e = max(TEXEL * 0.75, t * uPix * 1.2);
  float hx0 = hs(p.xz - vec2(e, 0.0), lod).r, hx1 = hs(p.xz + vec2(e, 0.0), lod).r;
  float hz0 = hs(p.xz - vec2(0.0, e), lod).r, hz1 = hs(p.xz + vec2(0.0, e), lod).r;
  vec3 n = normalize(vec3(hx0 - hx1, 2.0 * e, hz0 - hz1));
  float elev = p.y / EXAG * 1000.0 + ${DATUM.toFixed(1)};
  float slope = length(n.xz) / max(n.y, 0.05) / EXAG;      // tan of the real slope
  vec4 land = textureLod(uLand, p.xz * uInvW, lod);
  float fp = t * uPix;                                     // pixel footprint, km

  // brush grain that keeps roughly the same size on screen at any distance
  float lt = log2(max(t, 0.5)) * 0.5, li = floor(lt), lf = lt - li;
  float s0 = 2.6 * exp2(-2.0 * li);
  float brush = mix(nz(p.xz, t, s0).b, nz(p.xz + 3.3, t, s0 * 0.25).b, lf) - 0.5;
  float wash = nz(p.xz + 9.0, t, 0.031).r - 0.5;           // large soft variation
  float blot = nz(p.xz + 2.0, t, 0.16).r - 0.5;

  // ---- local colour ------------------------------------------------------------------
  // meadow: two or three flat greens, yellower on the sunny dry side, paler with altitude
  float sunny = sat(dot(normalize(n.xz + 1e-4), normalize(uSun.xz)) * 0.5 + 0.5);
  float mv = wash * 1.4 + blot * 0.9 + brush * 0.5 + (sunny - 0.5) * 0.5;
  vec3 col = mix(vec3(0.50, 0.75, 0.36), vec3(0.62, 0.81, 0.38), smoothstep(-0.12, -0.06, mv));
  col = mix(col, vec3(0.74, 0.85, 0.43), smoothstep(0.10, 0.16, mv));
  float alp = smoothstep(1850.0, 2250.0, elev + 500.0 * blot);
  col = mix(col, mix(vec3(0.72, 0.80, 0.47), vec3(0.83, 0.84, 0.53), smoothstep(0.0, 0.06, mv)), alp);
  float isMeadow = 1.0;

  // patchwork of fields on the plain (whole fields are in or out: crisp polygon edges)
  vec2 fx = mat2(0.906, 0.423, -0.423, 0.906) * p.xz / 0.46;
  vec4 pw = patchwork(fx);
  vec2 ctr = p.xz + (mat2(0.906, -0.423, 0.423, 0.906) * pw.zw) * 0.46;
  float cg = textureLod(uLand, ctr * uInvW, 0.0).g;
  if (cg > 0.15) {
    float tone = sat((cg - 0.3) / 0.7);
    vec3 fc = fieldColour(pw.x, tone);
    // mowing / ploughing lines, only when close
    float ang = pw.x * 40.0; vec2 dir = vec2(cos(ang), sin(ang));
    float rows = sin(dot(p.xz, dir) * 260.0) * smoothstep(0.012, 0.004, fp);
    fc *= 1.0 + 0.045 * rows + 0.05 * brush;
    float hedge = smoothstep(0.05 + fp * 1.2, 0.02 + fp * 0.6, pw.y) * smoothstep(0.30, 0.10, fp);
    fc = mix(fc, vec3(0.27, 0.52, 0.33), hedge * 0.85);
    col = fc; isMeadow = 0.35;
  }

  // rock and snow
  float rk = smoothstep(2240.0, 2330.0, elev + 520.0 * blot + 260.0 * brush + 600.0 * (slope - 0.55));
  rk = max(rk, smoothstep(0.80, 0.95, slope + 0.2 * brush) * smoothstep(1500.0, 1800.0, elev));
  vec3 rock = mix(vec3(0.74, 0.71, 0.84), vec3(0.83, 0.80, 0.88), smoothstep(-0.02, 0.04, brush + blot * 0.6));
  rock = mix(rock, vec3(0.63, 0.60, 0.78), smoothstep(0.06, 0.12, -blot - brush * 0.7));
  col = mix(col, rock, rk); isMeadow *= 1.0 - rk;
  float northness = -n.z;
  float sn = smoothstep(2580.0, 2640.0, elev + 300.0 * northness + 420.0 * blot + 200.0 * brush - 500.0 * max(slope - 0.7, 0.0));
  col = mix(col, vec3(1.0, 1.0, 0.99), sn); isMeadow *= 1.0 - sn;

  // fir forest: dark blue-green masses with scalloped edges and lighter dabs on the sunny side of each clump
  float farF = smoothstep(0.015, 0.08, fp);
  vec2 sdir2 = normalize(uSun.xz);
  // crowns close by, whole clumps from afar: two fixed scales cross-faded, so nothing swims while zooming
  float crown = mix(nz(p.xz, t, 1.0 / 1.5).a, nz(p.xz, t, 1.0 / 13.0).a, farF);
  float crownS = mix(nz(p.xz + sdir2 * 0.022, t, 1.0 / 1.5).a, nz(p.xz + sdir2 * 0.19, t, 1.0 / 13.0).a, farF);
  float fo = land.r + 0.42 * (crown - 0.55) + 0.25 * blot;
  float isForest = smoothstep(0.47, 0.50, fo) * (1.0 - sn) * (1.0 - smoothstep(0.5, 0.9, rk));
  vec3 fir = mix(vec3(0.12, 0.33, 0.27), vec3(0.18, 0.42, 0.31), smoothstep(0.35, 0.5, crown));
  fir = mix(fir, vec3(0.30, 0.56, 0.36), smoothstep(0.03, 0.09, crown - crownS) * smoothstep(0.3, 0.5, crown));
  fir = mix(fir, vec3(0.16, 0.40, 0.31), smoothstep(0.04, 0.16, fp) * 0.45);
  col = mix(col, fir, isForest); isMeadow *= 1.0 - isForest;

  // water: the Segre and its streams, the high lakes
  float wth = mix(0.5, 0.3, smoothstep(0.03, 0.12, fp));
  float wa = smoothstep(wth - 0.06, wth + 0.02, land.a + 0.12 * brush);
  vec3 wcol = mix(vec3(0.36, 0.66, 0.90), vec3(0.50, 0.78, 0.96), smoothstep(wth + 0.10, wth + 0.14, land.a + 0.2 * brush));
  wcol = mix(wcol, vec3(0.86, 0.96, 1.0), smoothstep(0.16, 0.2, brush + 0.25 * (land.a - wth)) * smoothstep(wth + 0.12, wth + 0.2, land.a));
  col = mix(col, wcol, wa * (1.0 - sn)); isMeadow *= 1.0 - wa;

  // villages: little red-brown roofs with cream walls; a warm blot from far away
  float vm = land.b + 0.35 * blot + 0.2 * brush;
  if (vm > 0.22) {
    float cell = 0.10;
    vec2 gq = p.xz / cell, gi = floor(gq), gf = fract(gq) - 0.5;
    vec2 hh = hash22(gi);
    float dens = smoothstep(0.18, 0.6, vm);
    float ang = hh.x * 6.28; mat2 rot = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
    vec2 hp = rot * (gf - (hh - 0.5) * 0.3);
    vec2 hsz = vec2(0.33, 0.21) * (0.8 + 0.45 * hh.y);
    float aa = fp / cell * 1.2 + 0.01;
    float house = (1.0 - smoothstep(hsz.x - aa, hsz.x + aa, abs(hp.x))) * (1.0 - smoothstep(hsz.y - aa, hsz.y + aa, abs(hp.y)));
    house *= step(hash12(gi + 9.1), dens * 1.15);
    vec3 roof = mix(vec3(0.84, 0.40, 0.27), vec3(0.66, 0.27, 0.20), step(0.0, hp.y * (rot[0][1] * uSun.x + rot[1][1] * uSun.z)));
    roof = mix(roof, vec3(0.92, 0.55, 0.36), step(0.8, hh.y));
    float wallm = (1.0 - smoothstep(hsz.x + 0.06 - aa, hsz.x + 0.06 + aa, abs(hp.x))) * (1.0 - smoothstep(hsz.y + 0.09 - aa, hsz.y + 0.09 + aa, abs(hp.y)));
    vec3 near = mix(col, vec3(0.98, 0.93, 0.80), wallm * step(hash12(gi + 9.1), dens * 1.15));
    near = mix(near, roof, house);
    vec3 blotc = mix(vec3(0.90, 0.56, 0.40), vec3(0.98, 0.90, 0.76), smoothstep(-0.05, 0.05, brush));
    float k = smoothstep(0.3, 1.0, fp / cell);
    float blotm = smoothstep(0.42, 0.50, vm);
    col = mix(near, mix(col, blotc, blotm), k);
    isMeadow *= 1.0 - max(house, blotm * k);
  }

  // flowers, up close
  float fl = smoothstep(0.0045, 0.0015, fp) * isMeadow;
  if (fl > 0.01) {
    vec2 fq = p.xz / 0.012, fi = floor(fq), ff = fract(fq) - 0.5;
    vec2 fh = hash22(fi);
    float drift = smoothstep(0.02, 0.2, nz(p.xz + 4.0, t, 0.9).r - 0.45);
    float dot_ = smoothstep(0.24, 0.16, length(ff - (fh - 0.5) * 0.5)) * step(fh.x, 0.5 * drift + 0.06);
    vec3 fcol = fh.y < 0.45 ? vec3(1.0, 1.0, 0.96) : fh.y < 0.75 ? vec3(1.0, 0.88, 0.32) : fh.y < 0.9 ? vec3(0.98, 0.62, 0.76) : vec3(0.74, 0.62, 0.95);
    col = mix(col, fcol, dot_ * fl);
  }
  // gouache mottling
  col *= 1.0 + 0.07 * brush + 0.035 * step(0.1, blot) ;

  // ---- light: two or three flat bands, warm sun, blue-violet shade ---------------------------
  float ndl = dot(n, uSun);
  float sh = sunShadow(p + n * (0.03 + fp), t);
  float ps = puffShadow(p, t);
  float wob = brush * 0.22;
  float cloudSh = smoothstep(0.42, 0.58, ps + wob);
  float lit = smoothstep(0.06, 0.12, ndl + wob * 0.5) * smoothstep(0.30, 0.42, sh + wob) * (1.0 - cloudSh);
  float half_ = smoothstep(0.30, 0.36, ndl + wob * 0.5);
  float own = 1.0 - smoothstep(0.06, 0.12, ndl + wob * 0.5) * smoothstep(0.30, 0.42, sh + wob);   // terrain's own shade is deeper than a cloud's
  vec3 shade = mix(col * vec3(0.60, 0.66, 0.93) + vec3(0.03, 0.03, 0.10), col * vec3(0.44, 0.52, 0.88) + vec3(0.03, 0.02, 0.09), own);
  shade = mix(shade, col * vec3(0.52, 0.56, 0.86), sn * 0.6);
  vec3 lighted = col * mix(vec3(0.90, 0.93, 0.96), mix(vec3(1.07, 1.03, 0.90), vec3(1.0, 0.995, 0.97), sn), half_);
  col = mix(shade, lighted, lit);
  // bounce: slopes turned to the sky stay a little lighter in shade
  col += (1.0 - lit) * vec3(0.02, 0.035, 0.07) * n.y;
  return col;
}

vec3 shadeWall(vec3 p, float t){
  float lod = lodAt(t);
  vec2 s = hs(p.xz, lod);
  float e = TEXEL * 1.5;
  vec3 n = normalize(vec3(hs(p.xz + vec2(e, 0.0), 1.0).g - hs(p.xz - vec2(e, 0.0), 1.0).g, 0.0, hs(p.xz + vec2(0.0, e), 1.0).g - hs(p.xz - vec2(0.0, e), 1.0).g) + 1e-5);
  float d = s.r - p.y;                       // depth below the turf
  float along = dot(p.xz, vec2(-n.z, n.x));  // coordinate running along the cliff
  vec2 wc = vec2(along, p.y * 2.6);
  float b1 = nz(wc, t, 0.11).r - 0.5, b2 = nz(wc * vec2(1.0, 0.2), t, 0.6).b - 0.5, b3 = nz(wc * vec2(0.3, 1.0), t, 0.33).b - 0.5;
  float bot = wallBottom(p.xz);
  vec3 col = vec3(0.36, 0.60, 0.33);                                                   // turf lip
  float earth = smoothstep(0.035, 0.05, d + 0.03 * b2);
  col = mix(col, vec3(0.84, 0.62, 0.40), earth);                                        // warm earth
  col = mix(col, vec3(0.72, 0.49, 0.34), earth * smoothstep(0.0, 0.05, b3 + 0.4 * b1));
  float rk = smoothstep(0.22, 0.27, d + 0.35 * b1 + 0.08 * b2);
  float strata = sin(p.y * 7.0 + b1 * 7.0 + b3 * 2.0);
  vec3 rock = mix(vec3(0.70, 0.64, 0.74), vec3(0.81, 0.76, 0.82), smoothstep(-0.1, 0.1, strata));
  rock = mix(rock, vec3(0.56, 0.50, 0.66), smoothstep(0.12, 0.2, -b2 - 0.3 * b3));       // vertical clefts
  col = mix(col, rock, rk);
  float ndl = dot(n, normalize(vec3(uSun.x, 0.25, uSun.z)));
  float lit = smoothstep(0.02, 0.10, ndl + 0.3 * b1);
  col = mix(col * vec3(0.58, 0.60, 0.86) + vec3(0.02, 0.02, 0.06), col * vec3(1.05, 1.02, 0.92), lit);
  // the waterfall where the Segre leaves the valley: white water widening into spray
  float wf = smoothstep(0.30, 0.18, length(p.xz - uOutlet) - 0.10 * d + 0.12 * b2);
  float fall = nz(vec2(along * 3.0, p.y * 0.6 + uTime * 0.35), t, 0.5).b;
  col = mix(col, mix(vec3(0.72, 0.86, 0.99), vec3(1.0, 1.0, 1.0), smoothstep(0.42, 0.5, fall)), wf * 0.95);
  // roots dissolve into the mist of the cloud sea
  float deep = smoothstep(bot + 1.5, bot, p.y);
  col = mix(col, vec3(0.62, 0.68, 0.90), deep * 0.75);
  return col;
}

vec3 shadeCloud(vec3 p, float t, bool puff){
  float e = max(0.45, t * uPix * 2.5);
  vec3 n; float L, wsoft = 0.035;
  float brush = nz(p.xz + p.y * 0.7, t, 0.06).b - 0.5;
  // small billows break the edge between light and shade into scallops
  float bil = nz(p.xz + p.y * vec2(0.83, 0.41), t, puff ? 0.16 : 0.034).g - 0.86;
  // probes towards the sun: is this lobe in the shade of a bigger one?
  float occ = 0.0;
  for (int i = 1; i <= 5; i++) {
    float fi = float(i);
    float tt = puff ? 0.3 + 0.4 * fi * fi : 0.5 + 1.25 * fi * fi;
    vec3 q = p + uSun * tt;
    float hq = puff ? (q.y < PT && q.y > PB ? PB + puffH(q.xz, t + 4.0, 1.0) : -99.0) : seaH(q.xz, t + 4.0, 1.0);
    occ = max(occ, smoothstep(0.0, 0.5 + 0.12 * tt, hq - q.y));
  }
  if (puff) {
    float h0 = puffH(p.xz, t, 1.0), hx = puffH(p.xz + vec2(e, 0.0), t, 1.0), hz = puffH(p.xz + vec2(0.0, e), t, 1.0);
    float d = p.y - PB, under = smoothstep(0.12, -0.02, d / max(h0, 0.05));
    n = normalize(mix(vec3(h0 - hx, e * 0.9, h0 - hz), vec3((hx - h0) * BELLY, -e, (hz - h0) * BELLY), under));
    float hgt = sat(d / 1.3);
    vec2 pq = p.xz + uOff * 1.35 + vec2(7.0, 40.0);
    float crease = 1.0 - smoothstep(0.70, 0.86, nz(pq, t, 0.075).g);
    L = min(0.46 + 0.40 * dot(n, uSun) + 0.20 * hgt, 0.74) - 0.22 * occ + 0.05 * brush + 0.8 * bil - 0.26 * crease;
    L = mix(L, 0.30 + 0.22 * dot(n, uSun) + 0.5 * bil + 0.1 * sat(-d / 0.5), under);
  } else {
    float above = sat((p.y - SEA - 1.6) / 2.5);                 // 0 on the sea, 1 up a tower
    float e2 = mix(e, max(1.3, t * uPix * 3.0), above);
    float hx0 = seaH(p.xz - vec2(e2, 0.0), t, 1.0), hx1 = seaH(p.xz + vec2(e2, 0.0), t, 1.0);
    float hz0 = seaH(p.xz - vec2(0.0, e2), t, 1.0), hz1 = seaH(p.xz + vec2(0.0, e2), t, 1.0);
    n = normalize(vec3(hx0 - hx1, 1.8 * e2, hz0 - hz1));
    // folds and the feet of the taller lobes stay in soft shade whatever the sun does
    float ao = clamp(((hx0 + hx1 + hz0 + hz1) * 0.25 - p.y) / (2.5 * e2), -1.0, 1.0);
    float pil = sat((p.y - SEA) / 1.5);                           // crest of a pillow
    float seaL = 0.47 + 0.20 * pil + 0.16 * dot(n, uSun);
    float hf = sat((p.y - SEA) / 30.0);
    float fold = 1.0 - smoothstep(0.70, 0.88, nz(p.xz + p.y * vec2(0.83, 0.41) + uOff, t, 0.0115).g);   // big scallops, whatever the light
    float towL = min(0.55 + 0.36 * dot(n, uSun) + 0.10 * hf, 0.70) - 0.50 * max(ao, 0.0) + 0.06 * max(-ao, 0.0) + 0.5 * bil - 0.20 * fold;
    L = mix(seaL, towL, above) - mix(0.26, 0.17, above) * occ + 0.05 * brush;
    wsoft = mix(0.11, 0.035, above);
    // shadows the things above cast on the sea: drifting cumulus and the island itself
    L -= 0.20 * puffShadow(p, t);
    vec2 q = p.xz + uSun.xz * ((-0.4 - p.y) / uSun.y);
    float isl = hs(q, 2.5).g;
    L -= 0.24 * smoothstep(1.4, -1.6, isl) * (1.0 - above);
  }
  return cloudPaint(L, wsoft);
}

void main(){
  vec2 ndc = gl_FragCoord.xy / uRes * 2.0 - 1.0;
  vec3 rd = normalize(uF + uR * ndc.x + uU * (ndc.y - uShift));
  vec3 ro = uCam;
  float tBest = 420.0; int kind = 0;
  int lk; float tl = marchLand(ro, rd, tBest, lk);
  if (tl > 0.0) { tBest = tl; kind = lk; }

  float mist = 0.0;
  // fair-weather cumulus: domed tops over a shallow, rounded belly
  if (abs(rd.y) > 1e-4) {
    float ta = (PL - ro.y) / rd.y, tb = (PT - ro.y) / rd.y;
    float tin = max(min(ta, tb), 2.0), tout = min(max(ta, tb), tBest);
    // only the air over the island holds these clouds: clip the ray to that cylinder
    vec2 oc = ro.xz - ISLE; float hl2 = dot(rd.xz, rd.xz), bq = dot(oc, rd.xz), cq = dot(oc, oc) - 41.0 * 41.0, disc = bq * bq - hl2 * cq;
    if (disc > 0.0 && hl2 > 1e-6) { float sq = sqrt(disc); tin = max(tin, (-bq - sq) / hl2); tout = min(tout, (-bq + sq) / hl2); } else if (cq > 0.0) tout = -1.0;
    if (tout > tin) {
      float stMin = max((tout - tin) / float(uPuffSteps), 0.12), t = tin, tp = tin, hl = length(rd.xz); bool hit = false, skipping = true;
      for (int i = 0; i < 56; i++) {
        if (i >= uPuffSteps) break;
        vec3 p = ro + rd * t; float ph = puffH(p.xz, t, 0.0), d = p.y - PB;
        bool inside = ph > 0.0 && d < ph && d > -BELLY * ph;
        if (inside && !skipping) { hit = true; break; }
        if (inside) { mist += 0.35; tp = t; t += 0.35; }           // the eye is inside a cloud: fly out of it through a veil
        else {
          skipping = false;
          float dist = d >= 0.0 ? d - ph : -BELLY * ph - d;        // vertical clearance to the nearest cloud surface
          tp = t; t += max(stMin, dist / (2.0 * hl + abs(rd.y)));
        }
        if (t > tout) break;
      }
      if (hit) {
        float a = tp, b = t;
        for (int i = 0; i < 6; i++) { float m = 0.5 * (a + b); vec3 p = ro + rd * m; float ph = puffH(p.xz, m, 0.0), d = p.y - PB; if (ph > 0.0 && d < ph && d > -BELLY * ph) b = m; else a = m; }
        tBest = b; kind = 4;
      }
    }
  }
  // the cloud sea and its towers
  {
    float t = 0.0;
    if (ro.y > SEATOP) t = rd.y < 0.0 ? (SEATOP - ro.y) / rd.y : 1e9;
    float hl = length(rd.xz), tp = t; bool hit = false;
    float down = max(-rd.y, 0.0);
    if (t < tBest) for (int i = 0; i < 80; i++) {
      if (i >= uSeaSteps) break;
      vec3 p = ro + rd * t;
      float ring = smoothstep(62.0, 120.0, length(p.xz - ISLE)) * smoothstep(uHd + 35.0, uHd + 85.0, length(p.xz - uCam.xz));
      float g = p.y - (SEA + 0.56), cap = 2.0 + 0.045 * t;
      if (ring > 0.0 || g < 0.05) { g = p.y - seaH(p.xz, t, 0.0); cap = ring > 0.0 ? 1.0 + 0.02 * t : cap; }
      else g = max(g, 0.2);
      if (g < 0.0) { hit = true; break; }
      if (p.y > SEATOP && rd.y > 0.0) break;
      tp = t; t += clamp(g / (ring > 0.0 ? 1.6 * hl + down : down + 0.02), t * uPix + 0.03, cap);
      if (t > tBest) break;
    }
    if (hit) {
      float a = tp, b = t;
      for (int i = 0; i < 6; i++) { float m = 0.5 * (a + b); vec3 p = ro + rd * m; if (p.y < seaH(p.xz, m, 0.0)) b = m; else a = m; }
      if (b < tBest) { tBest = b; kind = 3; }
    }
  }

  vec3 col; vec3 p = ro + rd * tBest;
  vec3 skyc = sky(rd);
  if (kind == 0) col = skyc;
  else {
    vec3 hz = skyGrad(vec3(rd.x, 0.0, rd.z));
    if (kind == 1) col = shadeLand(p, rd, tBest);
    else if (kind == 2) col = shadeWall(p, tBest);
    else col = shadeCloud(p, tBest, kind == 4);
    // atmospheric perspective: far things go paler and bluer; the haze lies low, so cloud tops stay crisp
    vec3 hazec = mix(vec3(0.74, 0.84, 0.97), hz, 0.55);
    if (kind >= 3) {
      float low = exp(-max(p.y - SEA - 1.0, 0.0) / 9.0);
      float f = (1.0 - exp(-max(tBest - 0.72 * uCamDist, 0.0) * 0.0075)) * low;
      f = max(f, smoothstep(170.0, 420.0, tBest) * (0.25 + 0.75 * low));
      col = mix(col, hazec, f * 0.92);
    } else {
      float f = 1.0 - exp(-max(tBest - 0.72 * uCamDist, 0.0) * 0.9 / (uCamDist + 14.0));
      col = mix(col, hazec, f * 0.8);
    }
  }
  float sd = max(dot(rd, uSun), 0.0);
  col += vec3(1.0, 0.85, 0.6) * 0.10 * pow(sd, 5.0);
  col = mix(col, vec3(0.96, 0.975, 1.0), 1.0 - exp(-mist * 0.22));
  o = vec4(col, 1.0);
}`;

// Painterly upsample: the march runs at a fraction of the screen; edges are rebuilt from the
// bilinear field (its iso-contour is smooth), with a faint brush wobble and paper grain.
export const UPSAMPLE = `#version 300 es
precision highp float;
uniform sampler2D uTex, uNoise;
uniform vec2 uLow, uFull;
uniform float uSharp;
out vec4 o;
float luma(vec3 c){ return dot(c, vec3(0.3, 0.55, 0.15)); }
void main(){
  vec2 fc = gl_FragCoord.xy;
  vec4 nzv = texture(uNoise, fc / 256.0 * 0.83);
  vec2 lp = fc / uFull * uLow - 0.5 + (nzv.rb - 0.5) * 0.55;
  ivec2 i = ivec2(floor(lp)), mx = ivec2(uLow) - 1; vec2 f = fract(lp);
  vec3 c00 = texelFetch(uTex, clamp(i, ivec2(0), mx), 0).rgb;
  vec3 c10 = texelFetch(uTex, clamp(i + ivec2(1, 0), ivec2(0), mx), 0).rgb;
  vec3 c01 = texelFetch(uTex, clamp(i + ivec2(0, 1), ivec2(0), mx), 0).rgb;
  vec3 c11 = texelFetch(uTex, clamp(i + ivec2(1, 1), ivec2(0), mx), 0).rgb;
  vec3 bl = mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
  float l00 = luma(c00), l10 = luma(c10), l01 = luma(c01), l11 = luma(c11);
  vec3 A = c00, B = c00; float la = l00, lb = l00;
  if (l10 < la) { la = l10; A = c10; } if (l10 > lb) { lb = l10; B = c10; }
  if (l01 < la) { la = l01; A = c01; } if (l01 > lb) { lb = l01; B = c01; }
  if (l11 < la) { la = l11; A = c11; } if (l11 > lb) { lb = l11; B = c11; }
  vec3 ab = B - A; float q = clamp(dot(bl - A, ab) / max(dot(ab, ab), 1e-5), 0.0, 1.0);
  float w = 0.5 / uSharp;
  vec3 crisp = mix(A, B, smoothstep(0.5 - w, 0.5 + w, q));
  vec3 col = mix(bl, crisp, smoothstep(0.035, 0.10, lb - la));
  col *= 0.985 + 0.03 * nzv.b;                 // paper tooth
  vec2 v = fc / uFull - 0.5; col *= 1.0 - 0.10 * dot(v, v);
  o = vec4(col, 1.0);
}`;
