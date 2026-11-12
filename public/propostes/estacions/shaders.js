// Estacions — GLSL. One painter, driven by the month.
const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
`;

// shared uniforms + helpers (fragment and vertex)
const COMMON = `
#define H0 900.0
#define MPU 31.3485
uniform sampler2D uNoise;
uniform sampler2D uLUT;
uniform vec3 uCam;
uniform vec3 uSun;
uniform vec3 uSunCol;
uniform vec3 uShadeCol;
uniform vec3 uFogCol;
uniform vec3 uGrade;
uniform float uFogDen;
uniform float uMonth;
uniform float uTime;
uniform float uMist;
uniform float uSnowline;
uniform float uMelt;
uniform vec2 uSize;
float metres(float y){ return y * MPU + H0; }
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
vec4 lut(float row, float m){ return textureLod(uLUT, vec2(fract(m / 12.0), (row + 0.5) / 12.0), 0.0); }
float mistTop(vec2 xz){
  return 1235.0 + (textureLod(uNoise, xz * 0.0031 + vec2(uTime * 0.0011, 0.0), 0.0).r - 0.5) * 210.0;
}
// valley mist: thick milky layer that sits on the plain
float mistAt(vec3 w){
  if (uMist < 0.003) return 0.0;
  float top = mistTop(w.xz);
  float wisp = textureLod(uNoise, w.xz * 0.0105 - vec2(uTime * 0.004, uTime * 0.0017), 0.0).g;
  float d = top - metres(w.y) + (wisp - 0.5) * 90.0;
  return uMist * smoothstep(-10.0, 110.0, d) * 0.93;
}
vec3 fogApply(vec3 c, vec3 w){
  float d = length(w - uCam);
  float f = 1.0 - exp(-d * uFogDen * 0.00062);
  f *= 0.72 + 0.28 * smoothstep(60.0, -6.0, w.y);
  return mix(c, uFogCol, clamp(f, 0.0, 0.85));
}
vec3 mistApply(vec3 c, vec3 w){
  float m = mistAt(w);
  vec3 mc = mix(vec3(0.95, 0.955, 0.97), uSunCol, 0.12);
  return mix(c, mc, m);
}
`;

const COMMON_FS = COMMON + `
vec3 finish(vec3 c, vec3 w){
  c = mistApply(c, w);
  c = fogApply(c, w);
  c *= uGrade;
  // paper tooth: a fixed grain in screen space
  float g = hash12(floor(gl_FragCoord.xy));
  float g2 = textureLod(uNoise, gl_FragCoord.xy / 512.0 + 0.31, 0.0).b;
  c *= 0.985 + 0.03 * g + 0.035 * (g2 - 0.5);
  return c;
}
// three-tone gouache light: violet shade, mid, warm light
vec3 paint(vec3 base, float l, float bn){
  float t1 = smoothstep(0.02, 0.09, l + bn * 0.13);
  float t2 = smoothstep(0.50, 0.57, l + bn * 0.12);
  vec3 dark = mix(base * uShadeCol * 0.8, uShadeCol * 0.42, 0.16);
  vec3 mid = base * mix(vec3(1.0), uSunCol, 0.55) * 0.98;
  vec3 hi = base * uSunCol * 1.10;
  return mix(mix(dark, mid, t1), hi, t2);
}
`;

// ---------------- terrain ----------------
export const terrainVS = HEAD + `
in vec3 aPos;
uniform mat4 uVP;
out vec3 vW;
void main(){ vW = aPos; gl_Position = uVP * vec4(aPos, 1.0); }
`;

export const terrainFS = HEAD + COMMON_FS + `
in vec3 vW;
out vec4 o;
uniform sampler2D uNrm;    // nx, nz, sdf, river distance
uniform sampler2D uCov;    // forest, field, rock, water
uniform sampler2D uShadow;
uniform float uCloudShadow;
uniform vec3 uSeaLit;
uniform vec3 uSeaShade;

uniform sampler2D uHgt;
uniform sampler2D uWat;
uniform sampler2D uHeaps;
vec3 cliff(vec3 w){
  vec2 tuv = w.xz / uSize, e = vec2(1.5 / uSize.x, 0.0), f = vec2(0.0, 1.5 / uSize.y);
  vec2 sg = vec2(textureLod(uNrm, tuv + e, 0.0).b - textureLod(uNrm, tuv - e, 0.0).b, textureLod(uNrm, tuv + f, 0.0).b - textureLod(uNrm, tuv - f, 0.0).b);
  vec3 gN = length(sg) > 1e-4 ? normalize(vec3(-sg.x, 0.0, -sg.y)) : normalize(cross(dFdx(w), dFdy(w)));
  float top = textureLod(uHgt, tuv, 0.0).r;
  float n = textureLod(uNoise, vec2(w.x + w.z, w.y * 2.0) * 0.012, 0.0).r;
  float n2 = textureLod(uNoise, vec2(w.x - w.z, w.y) * 0.06, 0.0).b;
  float band = fract(w.y * 0.085 + n * 0.8);
  vec3 c = band < 0.4 ? vec3(0.70, 0.55, 0.40) : band < 0.72 ? vec3(0.60, 0.45, 0.36) : vec3(0.52, 0.45, 0.48);
  vec3 rk = mix(vec3(0.62, 0.58, 0.62), vec3(0.72, 0.68, 0.68), step(0.5, fract(w.y * 0.05 + n)));
  c = mix(c, rk, smoothstep(6.0, 16.0, w.y + (n - 0.5) * 8.0));
  float sn = smoothstep(uSnowline - 80.0, uSnowline + 80.0, metres(w.y) + (n2 - 0.5) * 200.0) * step(0.0, gN.y + 0.4);
  c = mix(c, vec3(0.95, 0.96, 1.0), sn * 0.85);
  c *= 0.92 + 0.16 * n2;
  float lip = smoothstep(1.4, 0.5, top - w.y + (n2 - 0.5) * 0.8);
  c = mix(c, vec3(0.36, 0.42, 0.26), lip);
  float l = dot(gN, uSun);
  c = paint(c, l, n2 - 0.5);
  // the island's flanks sink into billowing cloud (the same heaps as the cloud sea)
  float dl = top - w.y;
  float along = dot(w.xz, normalize(vec2(-gN.z, gN.x) + 1e-4));
  float scal = abs(sin(along * 0.55 + floor(along * 0.18) * 1.7)) * 1.6 + (n - 0.5) * 2.5;
  float cm = smoothstep(2.4, 2.7, dl - scal);
  vec4 hp = texture(uHeaps, vec2(along, w.y * 1.4 + uTime * 0.3) / 130.0);
  vec3 hn = normalize(gN * 0.55 + (hp.r * 2.0 - 1.0) * vec3(-gN.z, 0.0, gN.x) * 1.2 + (hp.g * 2.0 - 1.0) * vec3(0.0, 1.0, 0.0) * 1.2 + vec3(0.0, 0.3, 0.0));
  float cl = dot(hn, uSun);
  vec3 lit = uSeaLit * mix(vec3(1.0), uSunCol, 0.12);
  vec3 cc = mix(mix(uSeaShade, lit, 0.12), mix(uSeaShade, lit, 0.68), smoothstep(0.02, 0.1, cl));
  cc = mix(cc, lit, smoothstep(0.45, 0.53, cl));
  cc *= mix(0.8, 1.0, hp.a);
  c = mix(c, cc, cm);
  return c;
}

void main(){
  vec2 uv = vW.xz / uSize;
  vec4 nr = texture(uNrm, uv);
  float sdf = (nr.b * 255.0 - 128.0) / 12.0;
  vec3 gN = cross(dFdx(vW), dFdy(vW));
  float gy = abs(normalize(gN).y);
  if (sdf < -0.06 || gy < 0.22) { o = vec4(finish(cliff(vW), vW), 1.0); return; }

  vec3 N = vec3(nr.r * 2.0 - 1.0, 0.0, nr.g * 2.0 - 1.0);
  N.y = sqrt(max(0.0, 1.0 - dot(N.xz, N.xz)));
  float hm = metres(vW.y);
  vec4 cv = texture(uCov, uv);
  vec2 wp = vW.xz;
  float slopeDeg = degrees(acos(clamp(N.y, 0.0, 1.0)));

  float nLo = texture(uNoise, wp * 0.0021).r;
  float nMid = texture(uNoise, wp * 0.011).g;
  float nHi = texture(uNoise, wp * 0.06).b;
  // brush strokes laid along the contours
  vec2 Nl = textureLod(uNrm, uv, 3.0).rg * 2.0 - 1.0;
  float sl = length(Nl);
  vec2 tdir = sl > 0.04 ? vec2(-Nl.y, Nl.x) / sl : vec2(0.8, 0.6);
  vec2 sp = vec2(dot(wp, tdir), dot(wp, vec2(-tdir.y, tdir.x)));
  float stroke = texture(uNoise, sp * vec2(0.03, 0.2)).g;
  float bn = (stroke - 0.5) * 1.2 + (nMid - 0.5) * 0.6;

  float mj = uMonth + (nLo - 0.5) * 0.7 + (nMid - 0.5) * 0.3;

  // ---- meadow: valley ↔ alpine, flowers in drifts ----
  float alp = smoothstep(1450.0, 1950.0, hm + (nMid - 0.5) * 220.0);
  float patchN = smoothstep(0.3, 0.7, texture(uNoise, wp * 0.0042 + 0.71).g);
  float mjm = mj + (patchN - 0.5) * 1.3;
  vec4 mv = lut(0.0, mjm), ma = lut(2.0, mjm);
  vec3 ground = mix(mv.rgb, ma.rgb, alp);
  // close up: visible brush marks
  float fine = texture(uNoise, sp * vec2(0.12, 0.9)).b;
  float closeK = 1.0 - smoothstep(0.08, 0.5, fwidth(wp.x));
  ground *= 1.0 + (fine - 0.5) * 0.24 * closeK;
  ground *= 0.93 + 0.12 * nMid + 0.05 * (stroke - 0.5);
  ground = mix(ground, ground * vec3(1.07, 1.05, 0.88), smoothstep(0.58, 0.78, nLo));
  float fl = mix(mv.a, ma.a, alp);
  vec3 flc = mix(lut(1.0, mj).rgb, lut(3.0, mj).rgb, alp);
  float drift = smoothstep(0.38, 0.72, texture(uNoise, wp * 0.0075 + 0.37).r);
  float fd = fl * drift;
  vec2 fc = wp * 5.0; vec2 fi = floor(fc);
  vec2 ff = fract(fc) - 0.5 - (vec2(hash12(fi + 7.1), hash12(fi + 3.7)) - 0.5) * 0.45;
  float dotm = smoothstep(0.27, 0.17, length(ff)) * step(hash12(fi), fd * 0.95);
  float detail = 1.0 - smoothstep(0.12, 0.45, fwidth(fc.x));
  ground = mix(ground, flc, mix(fd * 0.3, dotm, detail));

  // ---- the patchwork of the plain ----
  float fieldM = smoothstep(0.32, 0.55, cv.g + (nMid - 0.5) * 0.25);
  if (fieldM > 0.001) {
    vec2 rq = wp + (texture(uNoise, wp * 0.004).rg - 0.5) * 14.0;
    vec2 rid = floor(rq / 34.0);
    float ang = hash12(rid + 0.5) * 3.14159;
    vec2 cs = vec2(3.4 + hash12(rid + 9.0) * 2.2, 1.7 + hash12(rid + 4.0) * 1.0);
    mat2 R = mat2(cos(ang), sin(ang), -sin(ang), cos(ang));
    vec2 q = R * wp;
    float row = floor(q.y / cs.y);
    q.x += hash11(row + rid.x * 7.0 + rid.y * 13.0) * cs.x;
    vec2 cid = vec2(floor(q.x / cs.x), row) + rid * 101.0;
    vec2 cf = fract(q / cs);
    float typ = hash12(cid + 3.3), ph = hash12(cid + 17.7);
    float mp = uMonth + (ph - 0.5) * 0.55;
    vec4 fcol; float stripeF;
    if (typ < 0.42) { fcol = lut(5.0, mp); stripeF = 1.6; }
    else if (typ < 0.76) { fcol = lut(4.0, mp); stripeF = 4.0; }
    else { fcol = lut(6.0, mp); stripeF = 3.0; }
    vec3 pc = fcol.rgb * (0.9 + 0.2 * hash12(cid + 5.5));
    float st = sin(cf.y * cs.y * stripeF * 6.2832);
    float sdet = 1.0 - smoothstep(0.08, 0.3, fwidth(cf.y * cs.y * stripeF));
    pc *= 1.0 + st * fcol.a * 0.11 * sdet;
    // a few flowers in the hay before the cut
    if (typ < 0.42) pc = mix(pc, flc, mix(fd * 0.22, dotm, detail) * 0.8);
    // borders: hedgerows of deciduous trees on some, pale lanes on others
    vec2 e2 = min(cf, 1.0 - cf) * cs;
    float e = min(e2.x, e2.y);
    float hedgeOn = step(0.55, hash12(floor(q / cs + 0.5) + rid));
    vec4 dl = lut(7.0, mp);
    vec3 hedge = mix(vec3(0.46, 0.38, 0.40), dl.rgb * 0.82, dl.a);
    float lw = 0.11 + 0.05 * nHi;
    float border = 1.0 - smoothstep(lw, lw + 0.08 + fwidth(e), e);
    pc = mix(pc, mix(pc * 0.86, hedge, hedgeOn), border);
    ground = mix(ground, pc, fieldM);
  }

  // ---- forest floor (the canopy is painted by the tree cards on top) ----
  vec4 wt = texture(uWat, uv);
  float riv = wt.r * 255.0 / 28.0;
  float rsz = wt.b * 255.0 / 85.0;
  float dec = clamp((1400.0 - hm) / 240.0, 0.0, 1.0) * 0.75 + (1.0 - smoothstep(2.0, 5.0, riv)) * 0.5;
  dec = clamp(dec, 0.0, 1.0);
  vec4 dl = lut(7.0, mj);
  vec3 decC = mix(vec3(0.48, 0.40, 0.40), dl.rgb * 0.78, dl.a);
  vec3 forC = mix(lut(9.0, mj).rgb * 0.86, decC, dec);
  float clump = texture(uNoise, wp * 0.33).b;
  forC *= 0.86 + 0.26 * clump;
  float forM = smoothstep(0.34, 0.52, cv.r + bn * 0.18);
  // close up, the forest becomes a mosaic of painted crowns
  float crownK = 1.0 - smoothstep(0.035, 0.11, fwidth(wp.x));
  float crownLit = -1.0;
  if (crownK > 0.0 && forM > 0.0) {
    vec2 cp = wp / 0.45; vec2 ci = floor(cp);
    float bz = -1.0; vec3 cn = vec3(0.0, 1.0, 0.0); vec2 cid = ci;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 c = ci + vec2(i, j);
      vec2 d = cp - c - 0.5 - (vec2(hash12(c), hash12(c + 9.1)) - 0.5) * 0.7;
      float r = 0.55 + 0.25 * hash12(c + 4.3);
      float q = r * r - dot(d, d);
      if (q > 0.0) { float z = sqrt(q) + hash12(c + 2.2) * 0.3; if (z > bz) { bz = z; cn = normalize(vec3(d.x, sqrt(q) * 1.1, d.y)); cid = c; } }
    }
    float ch = hash12(cid + 7.7);
    bool decid = ch < dec;
    vec3 cc = lut(9.0, mj).rgb * (0.85 + 0.3 * hash12(cid + 1.3));
    if (decid) {
      vec4 a7 = lut(7.0, mj + (ch - 0.5) * 0.6), a8 = lut(8.0, mj);
      cc = mix(a7.rgb, a8.rgb, hash12(cid + 3.9) * 0.85);
      cc = mix(vec3(0.5, 0.41, 0.44), cc, smoothstep(0.1, 0.5, a7.a));
      if (hash12(cid + 5.1) < a8.a * 0.8) cc = mix(vec3(1.0, 0.86, 0.9), vec3(0.98, 0.97, 0.95), hash12(cid));
    }
    float cl = dot(cn, uSun);
    vec3 crownC = bz < 0.0 ? forC * 0.62 : cc * mix(0.62, 1.0, smoothstep(0.0, 0.4, bz));
    crownC = mix(crownC, crownC * vec3(1.18, 1.2, 1.05) + vec3(0.03, 0.03, 0.0), smoothstep(0.45, 0.6, cl) * 0.8);
    forC = mix(forC, crownC, crownK);
    crownLit = bz < 0.0 ? 0.0 : cl;
  }
  ground = mix(ground, forC, forM);

  // ---- rock & scree ----
  vec3 rockC = lut(10.0, mj).rgb * (0.82 + 0.24 * nMid + 0.1 * (stroke - 0.5));
  float rockM = smoothstep(0.32, 0.6, cv.b + (nMid - 0.5) * 0.35);
  ground = mix(ground, rockC, rockM);

  // ---- snow: line from the season, held by north slopes in the melt ----
  float hor = length(N.xz);
  float north = hor > 0.02 ? -N.z / hor * smoothstep(0.03, 0.2, hor) : 0.0;
  float line = uSnowline - uMelt * 330.0 * north + (nMid - 0.5) * 240.0 + (nHi - 0.5) * 80.0 + (nLo - 0.5) * 120.0;
  float snow = smoothstep(line - 25.0, line + 25.0, hm);
  snow *= 1.0 - 0.8 * smoothstep(40.0, 58.0, slopeDeg);
  vec3 snowC = vec3(0.965, 0.975, 1.0) * (0.97 + 0.04 * stroke);
  vec3 snowGround = mix(snowC, forC, forM * mix(0.38, 0.75 - 0.4 * smoothstep(0.2, 0.6, crownLit), crownK));
  ground = mix(ground, snowGround, snow);

  // ---- lakes (ice in winter) ----
  float lakeM = smoothstep(0.4, 0.6, wt.g);
  if (lakeM > 0.0) {
    float ice = smoothstep(uSnowline - 50.0, uSnowline + 150.0, hm);
    vec3 lw = mix(vec3(0.2, 0.42, 0.62), vec3(0.42, 0.66, 0.8), smoothstep(0.62, 0.45, wt.g));
    lw += smoothstep(0.62, 0.7, texture(uNoise, wp * vec2(0.05, 0.4) + uTime * 0.01).b) * 0.12;
    lw = mix(lw, vec3(0.86, 0.91, 0.97), ice);
    ground = mix(ground, lw, lakeM);
  }

  // ---- the Segre and its tributaries ----
  vec4 rl = lut(11.0, mj);
  float big = clamp(rsz / 1.7, 0.0, 1.0);
  float width = rl.a * 2.0 * (0.85 + 0.3 * nMid) * mix(0.55, 1.0, big);
  float aa = fwidth(riv) * 0.9 + 0.02;
  float inR = (1.0 - smoothstep(width - aa, width + aa, riv)) * mix(0.55, 1.0, smoothstep(0.1, 0.6, big + (1.0 - smoothstep(0.02, 0.08, fwidth(wp.x) / 40.0))));
  float bank = (1.0 - smoothstep(width * 1.25, width * 2.2, riv)) * (1.0 - inR);
  ground = mix(ground, ground * vec3(0.78, 0.86, 0.8), bank * (1.0 - snow * 0.6) * 0.8);
  vec3 rc = rl.rgb * (0.95 + 0.1 * nMid) * mix(0.82, 1.0, big);
  float flow = texture(uNoise, vec2(wp.x * 0.25 + wp.y * 0.25, (wp.y - wp.x) * 0.25) + vec2(uTime * 0.015, -uTime * 0.01)).b;
  rc += smoothstep(0.68, 0.78, flow) * 0.14;

  // ---- light ----
  float sh = texture(uShadow, uv).r;
  float cl = texture(uNoise, wp * 0.0017 + vec2(uTime * 0.0011, uTime * 0.0005)).g;
  float cshadow = smoothstep(0.56, 0.63, cl) * uCloudShadow;
  float ndl = dot(N, uSun);
  float l = ndl * sh * (1.0 - cshadow * 0.9);
  vec3 c = paint(ground, l, bn);
  // snow in shade turns blue, in light a touch warm
  // water is a flat mirror of sky: keep it out of the cel light
  vec3 rlit = mix(rc * uShadeCol * 0.95, rc * mix(vec3(1.0), uSunCol, 0.4), smoothstep(0.0, 0.1, sh * (1.0 - cshadow)));
  c = mix(c, rlit, inR);
  o = vec4(finish(c, vW), 1.0);
}
`;

// ---------------- sun shadows in heightmap space ----------------
export const quadVS = HEAD + `
in vec2 aC;
out vec2 vUV;
void main(){ vUV = aC * 0.5 + 0.5; gl_Position = vec4(aC, 0.0, 1.0); }
`;
export const shadowFS = HEAD + `
in vec2 vUV;
out vec4 o;
uniform sampler2D uHgt;
uniform vec2 uSize;
uniform vec3 uSun;
void main(){
  vec2 p = vUV * uSize;
  float h0 = textureLod(uHgt, vUV, 0.0).r + 0.15;
  vec2 d = normalize(uSun.xz);
  float rise = uSun.y / length(uSun.xz);
  float occ = 0.0, t = 0.7;
  for (int i = 0; i < 44; i++) {
    vec2 q = p + d * t;
    float hh = textureLod(uHgt, q / uSize, 0.0).r;
    float ray = h0 + t * rise;
    occ = max(occ, (hh - ray) / (0.35 + t * 0.045));
    t *= 1.085; t += 0.15;
  }
  o = vec4(1.0 - smoothstep(0.0, 1.0, occ), 0.0, 0.0, 1.0);
}
`;

// ---------------- sky ----------------
export const skyFS = HEAD + COMMON_FS + `
in vec2 vUV;
out vec4 o;
uniform mat4 uInvVP;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform float uRainbow;
uniform vec3 uBowDir;
void main(){
  vec4 a = uInvVP * vec4(vUV * 2.0 - 1.0, 1.0, 1.0);
  vec3 rd = normalize(a.xyz / a.w - uCam);
  float y = rd.y;
  vec3 c = mix(uHorizon, uZenith, pow(smoothstep(-0.01, 0.32, y), 0.65));
  float sd = max(dot(rd, uSun), 0.0);
  c = mix(c, uSunCol * 1.04, pow(sd, 18.0) * 0.45);
  // high thin strokes of cirrus
  float ci = texture(uNoise, vec2(rd.x / (y + 0.25), rd.z / (y + 0.25)) * vec2(0.18, 0.9) + uTime * 0.0006).g;
  c = mix(c, vec3(1.0), smoothstep(0.62, 0.8, ci) * smoothstep(0.05, 0.3, y) * 0.22);
  // rainbow: 42° around the antisolar point
  if (uRainbow > 0.01) {
    float ang = degrees(acos(clamp(dot(rd, uBowDir), -1.0, 1.0)));
    float r = (ang - 40.6) / 2.0;
    if (r > -0.2 && r < 1.2) {
      vec3 bow = clamp(vec3(1.5 - abs(r * 4.0 - 3.6), 1.5 - abs(r * 4.0 - 2.0), 1.5 - abs(r * 4.0 - 0.4)), 0.0, 1.0);
      bow = mix(bow, vec3(1.0), 0.25);
      float m = smoothstep(-0.2, 0.2, r) * smoothstep(1.2, 0.8, r) * uRainbow * 0.2 * smoothstep(-0.01, 0.06, y) * mix(1.0, 0.35, smoothstep(0.05, 0.4, y));
      c = mix(c, bow, m);
    }
  }
  c *= uGrade;
  c *= 0.99 + 0.02 * hash12(floor(gl_FragCoord.xy));
  o = vec4(c, 1.0);
}
`;

// ---------------- cloud sea (a field of lit puffs) ----------------
export const seaVS = HEAD + `
in vec2 aC;
uniform mat4 uVP;
uniform vec3 uCenter;
out vec3 vW;
void main(){ vW = uCenter + vec3(aC.x, 0.0, aC.y) * 4200.0; gl_Position = uVP * vec4(vW, 1.0); }
`;
export const seaFS = HEAD + COMMON_FS + `
in vec3 vW;
out vec4 o;
uniform vec3 uSeaLit;
uniform vec3 uSeaShade;
uniform vec3 uHorizon;
uniform sampler2D uHeaps;
void main(){
  vec2 p = vW.xz + vec2(uTime * 0.5, uTime * 0.2);
  float dist = length(vW - uCam);
  float px = fwidth(p.x);
  vec4 A = texture(uHeaps, p / 900.0);
  vec4 B = texture(uHeaps, mat2(0.8, 0.6, -0.6, 0.8) * p / 330.0 + 0.37);
  float undul = texture(uNoise, p * 0.0004).r;
  // big heaps carry the small ones
  float hb = B.b * 0.5 + (undul - 0.5) * 0.3;
  vec2 nxz = (A.rg * 2.0 - 1.0) * 1.0;
  float w = smoothstep(0.35, 0.75, hb + 0.15);
  nxz = mix(nxz, B.rg * 2.0 - 1.0, w * 0.6);
  float ao = mix(A.a, B.a, w * 0.6);
  float h = A.b + (undul - 0.5) * 0.5;
  vec3 n = normalize(vec3(nxz.x, 0.75, nxz.y));
  float l = dot(n, uSun) + (texture(uNoise, p * 0.004).g - 0.5) * 0.1;
  float far = smoothstep(5.0, 20.0, px);
  l = mix(l, 0.45, far); ao = mix(ao, 0.9, far);
  float t1 = smoothstep(0.02, 0.14, l);
  float t2 = smoothstep(0.42, 0.56, l);
  vec3 lit = uSeaLit * mix(vec3(1.0), uSunCol, 0.12);
  vec3 c = mix(mix(uSeaShade, lit, 0.15), mix(uSeaShade, lit, 0.66), t1);
  c = mix(c, lit, t2);
  c *= mix(0.86, 1.0, ao);
  c = mix(c, uSeaShade * 0.97, smoothstep(0.35, 0.0, h) * 0.45 * (1.0 - far));
  c = mix(c, mix(uHorizon, vec3(1.0), 0.5), smoothstep(700.0, 4000.0, dist) * 0.9);
  c *= uGrade;
  c *= 0.985 + 0.03 * hash12(floor(gl_FragCoord.xy));
  o = vec4(c, 1.0);
}
`;

// ---------------- billboard cards: trees, haystacks, animals ----------------
// aP: x, y, z, seed   aT: kind, scale, a, b
// kind: 0 fir, 1 broadleaf, 2 poplar, 3 haystack, 4 sheep, 5 cow
export const cardVS = HEAD + COMMON + `
in vec2 aC;
in vec4 aP;
in vec4 aT;
in vec4 aM;    // movers: valley xz, pasture xz (animals only)
uniform mat4 uVP;
uniform vec3 uRight;
uniform vec3 uUp;
uniform sampler2D uHgt;
uniform sampler2D uShadow;
uniform float uHay;
uniform float uTrans;
uniform float uLowGraze;
out vec2 vC;
flat out vec4 vT;
flat out vec4 vCol;
flat out vec4 vCol2;
flat out float vSnow;
flat out float vSh;
out vec3 vW;
void main(){
  float kind = aT.x, sc = aT.y;
  vec3 base = aP.xyz;
  float seed = aP.w;
  vec2 size = vec2(0.5, 1.5);
  float show = 1.0;
  vCol = vec4(0.0); vCol2 = vec4(0.0);
  float mj = uMonth + (seed - 0.5) * 0.7 - (metres(base.y) - 1150.0) / 2400.0;
  if (kind < 0.5) { size = vec2(0.62, 2.1); vCol = lut(9.0, mj); }
  else if (kind < 2.5) {
    size = kind < 1.5 ? vec2(0.95, 1.55) : vec2(0.42, 2.2);
    vec4 a = lut(7.0, mj), b = lut(8.0, mj);
    vCol = vec4(mix(a.rgb, b.rgb, aT.z * 0.85), a.a);
    vCol2 = b;
  }
  else if (kind < 3.5) { size = vec2(0.4, 0.55); show = step(aT.z, uHay * 1.02 - 0.02); }
  else {
    // transhumance: valley ↔ high pasture along the drove road, in a file
    float k = aT.z;            // place in the file 0..1
    float pr = clamp(uTrans * 1.6 - k * 0.6, 0.0, 1.0);
    pr = pr * pr * (3.0 - 2.0 * pr);
    vec2 a = aM.xy, b = aM.zw;
    vec2 dir = normalize(b - a + 1e-4);
    vec2 side = vec2(-dir.y, dir.x);
    float settle = smoothstep(0.85, 1.0, pr) + smoothstep(0.15, 0.0, pr);
    float wob = sin(pr * 40.0 + seed * 6.0) * 0.15;
    vec2 scatter = (vec2(hash11(seed * 91.0), hash11(seed * 37.0)) - 0.5) * vec2(5.0, 5.0);
    vec2 xz = mix(a, b, pr) + side * wob + scatter * settle;
    // graze slowly
    xz += vec2(sin(uTime * 0.05 + seed * 30.0), cos(uTime * 0.04 + seed * 17.0)) * 0.12 * settle;
    base = vec3(xz.x, textureLod(uHgt, xz / uSize, 0.0).r, xz.y);
    float onPasture = step(0.02, uTrans) + uLowGraze * step(uTrans, 0.02);
    show = min(1.0, onPasture) * step(hash11(seed * 13.0), 0.999);
    size = kind < 4.5 ? vec2(0.3, 0.26) : vec2(0.42, 0.3);
  }
  size *= sc;
  vec2 c = aC;
  float sway = (c.y * c.y) * sin(uTime * 1.3 + seed * 20.0) * 0.025 * step(kind, 2.5);
  vec3 p = base + uRight * (c.x * size.x + sway) + uUp * (c.y * size.y);
  p.y -= 0.04;
  vC = c; vT = vec4(kind, seed, aT.z, aT.w); vW = base + vec3(0.0, size.y * 0.5, 0.0);
  float hm = metres(base.y);
  float line = uSnowline + (seed - 0.5) * 200.0;
  vSnow = smoothstep(line - 60.0, line + 60.0, hm + size.y * 40.0);
  vSh = textureLod(uShadow, base.xz / uSize, 0.0).r;
  gl_Position = show > 0.5 ? uVP * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const cardFS = HEAD + COMMON_FS + `
in vec2 vC;
flat in vec4 vT;
flat in vec4 vCol;
flat in vec4 vCol2;
flat in float vSnow;
flat in float vSh;
in vec3 vW;
out vec4 o;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uFwd;
float sunOn(vec3 n){ return dot(n.x * uRight + n.y * uUp - n.z * uFwd, uSun); }
void main(){
  float kind = vT.x, seed = vT.y;
  vec2 c = vC;           // x -1..1, y 0..1
  vec3 col; float a = 0.0; float l = 0.0; float bn = 0.0;
  if (kind < 0.5) {
    // fir: three tiers, jagged
    float y = c.y;
    float trunk = step(abs(c.x), 0.09) * step(y, 0.1);
    float t = fract((y - 0.06) * 3.1 + seed);
    float hw = pow(max(0.0, 1.0 - y), 0.95) * mix(1.0, 0.68, t) * 0.98;
    hw += (hash12(vec2(floor(y * 18.0), seed * 50.0)) - 0.5) * 0.12 * (1.0 - y);
    float inside = step(0.07, y) * smoothstep(hw + 0.04, hw - 0.04, abs(c.x));
    a = max(inside, trunk);
    vec3 n = normalize(vec3(c.x / max(hw, 0.05) * 0.9, 0.45 + 0.4 * (1.0 - t), 0.6));
    l = sunOn(n);
    bn = hash12(floor(c * vec2(5.0, 12.0)) + seed) - 0.5;
    col = vCol.rgb * (0.9 + 0.2 * seed);
    // light dabs on the sunny side
    col = mix(col, col * vec3(1.25, 1.3, 1.05) + vec3(0.04, 0.05, 0.0), step(0.55, l + bn * 0.4) * 0.6);
    float sn = vSnow * step(t, 0.42) * smoothstep(0.15, 0.7, abs(c.x) / max(hw, 0.05) + bn * 0.5);
    sn = max(sn, vSnow * step(0.86, y));
    col = mix(col, vec3(0.97, 0.98, 1.0), clamp(sn, 0.0, 1.0));
    if (trunk > 0.5 && inside < 0.5) col = vec3(0.36, 0.27, 0.25);
  } else if (kind < 2.5) {
    // broadleaf: billowing crown of puffs; poplar: a column
    vec2 p = c;
    vec3 n = vec3(0.0, 0.0, 1.0); float best = -1.0;
    if (kind < 1.5) {
      for (int i = 0; i < 4; i++) {
        float fi = float(i);
        vec2 ctr = vec2((hash11(seed * 7.0 + fi) - 0.5) * 0.85, 0.48 + hash11(seed * 3.0 + fi * 5.0) * 0.3);
        if (i == 0) ctr = vec2(0.0, 0.62);
        float r = 0.36 + hash11(seed * 11.0 + fi) * 0.16;
        vec2 d = (p - ctr) / vec2(r, r * 0.62);
        float q = 1.0 - dot(d, d);
        if (q > best) { best = q; n = vec3(d.x, d.y, sqrt(max(q, 0.0))); }
      }
    } else {
      vec2 d = (p - vec2(0.0, 0.56)) / vec2(0.82, 0.46);
      best = 1.0 - dot(d, d) - (hash12(vec2(floor(p.y * 14.0), seed)) - 0.5) * 0.12;
      n = vec3(d.x * 1.4, d.y * 0.6, sqrt(max(best, 0.0)));
    }
    n = normalize(n);
    float edgeN = (hash12(floor(p * vec2(9.0, 14.0)) + seed * 31.0) - 0.5) * 0.18;
    float crown = smoothstep(-0.05, 0.05, best + edgeN);
    float leaf = vCol.a;
    // bare / thinning crowns: twiggy, broken masses
    float tw = texture(uNoise, p * vec2(0.8, 1.2) * 0.12 + seed).b;
    float keep = mix(0.5, 1.0, leaf);
    float twig = step(1.0 - keep, tw * 0.75 + 0.25 * hash12(floor(p * 18.0) + seed));
    float trunk = step(abs(p.x + (p.y - 0.2) * 0.1), 0.06 + 0.02 * (1.0 - p.y)) * step(p.y, 0.62 - 0.25 * leaf);
    if (kind > 1.5) trunk *= step(p.y, 0.25);
    a = max(crown * twig, trunk);
    l = sunOn(n);
    bn = edgeN * 3.0;
    vec3 bare = vec3(0.58, 0.47, 0.5);
    col = mix(bare, vCol.rgb, smoothstep(0.08, 0.5, leaf));
    col = mix(col, col * vec3(1.18, 1.2, 1.05) + vec3(0.03, 0.03, 0.0), step(0.5, l + bn * 0.3) * 0.5);
    // blossom dabs
    float bl = vCol2.a * vT.w;
    float dab = step(1.0 - bl * 0.9, hash12(floor(p * vec2(10.0, 16.0)) + seed * 3.0));
    col = mix(col, mix(vec3(1.0, 0.86, 0.9), vec3(0.99, 0.97, 0.95), hash11(seed * 9.0)), dab * crown);
    // snow on branches
    col = mix(col, vec3(0.96, 0.97, 1.0), vSnow * step(0.35, n.y + bn * 0.3) * crown * (1.0 - leaf * 0.6));
    if (trunk > 0.5 && crown * twig < 0.5) col = vec3(0.36, 0.28, 0.28);
  } else if (kind < 3.5) {
    // haystack: a rounded rick with a pole
    vec2 d = vec2(c.x, c.y * 1.25);
    float r = length(vec2(d.x, max(d.y - 0.35, 0.0) * 1.5));
    float body = step(d.y, 1.12) * smoothstep(0.98, 0.9, abs(d.x) + max(0.0, d.y - 0.35) * 0.9 + (hash12(floor(c * 11.0)) - 0.5) * 0.08);
    float pole = step(abs(c.x), 0.05) * step(c.y, 1.0);
    a = max(body, pole);
    vec3 n = normalize(vec3(c.x, 0.5, 0.6));
    l = sunOn(n);
    col = vec3(0.86, 0.73, 0.38) * (1.0 + 0.08 * sin(c.y * 40.0));
    if (pole > 0.5 && body < 0.5) col = vec3(0.4, 0.3, 0.26);
  } else {
    // animals: sheep = fleece puff; cow = russet & white
    bool cow = kind > 4.5;
    float fx = hash11(seed * 3.0) > 0.5 ? 1.0 : -1.0;
    vec2 p = vec2(c.x * fx, c.y);
    float body = step(length((p - vec2(0.0, 0.55)) / vec2(0.82, 0.38)), 1.0);
    float head = step(length((p - vec2(0.82, 0.68)) / vec2(0.26, 0.24)), 1.0);
    float legs = step(abs(fract(p.x * 2.0 + 0.25) - 0.5), 0.12) * step(p.y, 0.32) * step(abs(p.x), 0.7);
    a = max(max(body, head), legs);
    l = sunOn(normalize(vec3(p.x, 0.7, 0.5)));
    if (cow) {
      col = hash11(seed * 7.0) > 0.4 ? vec3(0.62, 0.38, 0.24) : vec3(0.94, 0.92, 0.88);
      col = mix(col, vec3(0.95, 0.93, 0.9), step(0.6, hash12(floor(p * 4.0) + seed)) * body);
      if (head > 0.5) col = vec3(0.45, 0.3, 0.22);
    } else {
      col = vec3(0.97, 0.95, 0.9);
      if (head > 0.5 && body < 0.5) col = vec3(0.25, 0.22, 0.24);
    }
    if (legs > 0.5 && body < 0.5 && head < 0.5) col = vec3(0.28, 0.24, 0.26);
  }
  if (a < 0.5) discard;
  float li = l * vSh;
  vec3 cc = paint(col, li, bn);
  o = vec4(finish(cc, vW), 1.0);
}
`;

// ---------------- houses & bell towers (instanced solids) ----------------
export const houseVS = HEAD + COMMON + `
in vec3 aV;
in vec3 aN;
in float aRoof;
in vec4 aP;     // x, y, z, rot
in vec4 aS;     // w, d, h, variant
uniform mat4 uVP;
uniform sampler2D uShadow;
out vec3 vW;
out vec3 vN;
out vec3 vL;
flat out float vRoof;
flat out float vVar;
flat out float vSh;
void main(){
  float cs = cos(aP.w), sn = sin(aP.w);
  vec3 v = aV * vec3(aS.x, aS.z, aS.y);
  vec3 r = vec3(v.x * cs - v.z * sn, v.y, v.x * sn + v.z * cs);
  vec3 n = aN / vec3(aS.x, aS.z, aS.y);
  n = normalize(vec3(n.x * cs - n.z * sn, n.y, n.x * sn + n.z * cs));
  vW = aP.xyz + r - vec3(0.0, 0.08, 0.0);
  vN = n; vL = aV; vRoof = aRoof; vVar = aS.w;
  vSh = textureLod(uShadow, aP.xz / uSize, 0.0).r;
  gl_Position = uVP * vec4(vW, 1.0);
}
`;
export const houseFS = HEAD + COMMON_FS + `
in vec3 vW;
in vec3 vN;
in vec3 vL;
flat in float vRoof;
flat in float vVar;
flat in float vSh;
out vec4 o;
void main(){
  vec3 n = normalize(vN);
  float v = vVar;
  vec3 wall = v < 0.4 ? vec3(0.93, 0.87, 0.76) : v < 0.75 ? vec3(0.87, 0.78, 0.62) : vec3(0.8, 0.76, 0.72);
  vec3 roof = fract(v * 7.3) < 0.72 ? mix(vec3(0.78, 0.33, 0.22), vec3(0.68, 0.28, 0.2), fract(v * 13.1)) : vec3(0.38, 0.4, 0.48);
  vec3 col = vRoof > 0.5 ? roof : wall;
  // little dark windows and a door
  if (vRoof < 0.5 && abs(n.y) < 0.5) {
    vec2 f = vec2(abs(n.x) > abs(n.z) ? vL.z : vL.x, vL.y);
    vec2 g = fract(f * vec2(3.0, 2.2) + vec2(0.5, 0.1));
    float win = step(abs(g.x - 0.5), 0.14) * step(abs(g.y - 0.55), 0.17) * step(0.25, vL.y);
    col = mix(col, vec3(0.3, 0.26, 0.32), win);
  }
  float hm = metres(vW.y);
  float snow = smoothstep(uSnowline - 60.0, uSnowline + 40.0, hm) * step(0.5, vRoof) * step(0.3, n.y);
  col = mix(col, vec3(0.97, 0.975, 1.0), snow);
  float l = dot(n, uSun) * vSh;
  vec3 c = paint(col, l, 0.0);
  o = vec4(finish(c, vW), 1.0);
}
`;

// ---------------- soft things: chimney smoke, mist banks ----------------
export const softVS = HEAD + COMMON + `
in vec2 aC;
in vec4 aP;      // x y z seed
in vec4 aT;      // kind (0 smoke, 1 mist), w, h, threshold
uniform mat4 uVP;
uniform vec3 uRight;
uniform vec3 uUp;
uniform float uSmoke;
out vec2 vC;
flat out vec4 vT;
flat out float vA;
out vec3 vW;
void main(){
  float kind = aT.x;
  float amt = kind < 0.5 ? uSmoke : uMist;
  float show = step(aT.w, amt);
  vec3 up = kind < 0.5 ? vec3(0.0, 1.0, 0.0) : normalize(mix(vec3(0.0, 1.0, 0.0), uUp, 0.5));
  vec3 base = aP.xyz;
  if (kind > 0.5) base.xz += vec2(uTime * 0.35, uTime * 0.12) * (0.6 + aP.w);
  vec3 p = base + uRight * aC.x * aT.y + up * aC.y * aT.z;
  vC = aC; vT = vec4(kind, aP.w, aT.y, aT.z);
  vA = amt; vW = p;
  gl_Position = show > 0.5 ? uVP * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;
export const softFS = HEAD + COMMON_FS + `
in vec2 vC;
flat in vec4 vT;
flat in float vA;
in vec3 vW;
out vec4 o;
void main(){
  float seed = vT.y;
  if (vT.x < 0.5) {
    // smoke column: puffs rise, widen and lean with the wind
    float y = vC.y;
    float lean = y * y * 1.1 + sin(uTime * 0.6 + seed * 9.0) * y * 0.15;
    float x = vC.x - lean;
    float w = 0.12 + y * 0.42;
    float n = texture(uNoise, vec2(vC.x * 0.12 + seed, y * 0.35 - uTime * 0.035)).r;
    float puff = smoothstep(w, w * 0.25, abs(x) + (n - 0.5) * 0.35 * (0.3 + y));
    float a = puff * smoothstep(1.0, 0.4, y) * smoothstep(0.0, 0.05, y) * smoothstep(0.3, 0.55, n + 0.1) * 0.48 * vA;
    vec3 c = mix(vec3(0.5, 0.52, 0.64), vec3(0.82, 0.82, 0.88), smoothstep(0.0, 0.9, y));
    c = fogApply(c, vW) * uGrade;
    o = vec4(c * a, a);
  } else {
    // a low bank of morning mist
    vec2 p = vC;
    float n = texture(uNoise, p * vec2(0.16, 0.16) + seed + vec2(uTime * 0.002, 0.0)).r;
    float d = length(p * vec2(1.0, 1.6) - vec2(0.0, 0.62));
    float a = smoothstep(1.0, 0.2, d + (n - 0.5) * 0.5) * 0.34 * vA;
    vec3 c = mix(vec3(0.95, 0.955, 0.97), uSunCol, 0.12);
    c *= uGrade;
    o = vec4(c * a, a);
  }
}
`;

// ---------------- towering cumulus around the island ----------------
export const cloudVS = HEAD + COMMON + `
in vec2 aC;
in vec4 aP;      // x y z seed
in vec4 aT;      // width, tower, shower flag, high (floating)
uniform mat4 uVP;
uniform vec3 uRight;
uniform float uCumulus;
uniform float uTower;
out vec2 vC;
flat out vec4 vT;
flat out float vSeed;
flat out float vTow;
out vec3 vW;
void main(){
  float w = aT.x * mix(0.65, 1.0, uCumulus);
  float tow = aT.y * uTower;
  vec2 c = vec2(aC.x * 1.5, mix(-0.9, tow * 1.15 + 0.15, aC.y));
  vec3 p = aP.xyz + uRight * c.x * w + vec3(0.0, 1.0, 0.0) * c.y * w;
  vC = c; vT = aT; vSeed = aP.w; vTow = tow; vW = aP.xyz;
  gl_Position = uVP * vec4(p, 1.0);
}
`;
export const cloudFS = HEAD + COMMON_FS + `
in vec2 vC;
flat in vec4 vT;
flat in float vSeed;
flat in float vTow;
in vec3 vW;
out vec4 o;
uniform vec3 uRight;
uniform vec3 uFwd;
uniform vec3 uHorizon;
uniform float uCumulus;
uniform float uShower;
void main(){
  vec2 p = vC;
  float F = 0.0; vec2 grad = vec2(0.0); float dom = 0.0; vec3 nd = vec3(0.0, 0.0, 1.0);
  for (int i = 0; i < 18; i++) {
    float fi = float(i);
    float h1 = hash11(vSeed * 13.0 + fi), h2 = hash11(vSeed * 7.0 + fi * 3.0), h3 = hash11(vSeed * 3.0 + fi * 5.0);
    vec2 ctr; float r;
    if (i < 6) { ctr = vec2((fi - 2.5) * 0.42 + (h1 - 0.5) * 0.14, 0.18 + h2 * 0.1); r = 0.22 + h3 * 0.1; }
    else if (i < 13) { float t = (fi - 6.0) / 6.0; ctr = vec2((h1 - 0.5) * 1.4 * (1.0 - t * 0.55) + (hash11(vSeed) - 0.5) * 0.5 * t, 0.3 + t * vTow * 0.62); r = (0.24 + h3 * 0.1) * (1.0 + 0.25 * vTow * (1.0 - t)); }
    else { float t = (fi - 13.0) / 4.0; ctr = vec2((h1 - 0.5) * 0.7 + (hash11(vSeed) - 0.5) * 0.5, 0.3 + vTow * (0.56 + t * 0.36)); r = 0.2 + h3 * 0.08; }
    r *= (0.8 + 0.2 * uCumulus);
    vec2 d = p - ctr;
    float w = exp(-dot(d, d) / (r * r));
    F += w; grad += w * (-2.0 * d / (r * r));
    if (w > dom) { dom = w; vec2 q = d / (r * 1.35); nd = vec3(q, sqrt(max(0.0, 1.0 - dot(q, q)))); }
  }
  float edge = (texture(uNoise, p * 0.22 + vSeed).b - 0.5) * 0.1;
  float body = smoothstep(0.44, 0.5, F + edge) * smoothstep(-0.02, 0.05, p.y);
  vec3 nm = normalize(vec3(-grad * 0.12, 0.6 + 0.5 * clamp(F - 0.45, 0.0, 1.0)));
  vec3 n = normalize(mix(nm, normalize(nd), 0.3));
  vec3 wn = n.x * uRight + n.y * vec3(0.0, 1.0, 0.0) - n.z * uFwd;
  float l = dot(wn, uSun) + edge * 0.6 + (p.y / max(vTow, 0.5)) * 0.25;
  vec3 shade = mix(uShadeCol, vec3(0.86, 0.87, 0.95), 0.4);
  shade = mix(shade, shade * vec3(0.8, 0.82, 0.88), uShower * vT.z);
  vec3 lit = mix(vec3(1.0), uSunCol, 0.12);
  float s1 = smoothstep(-0.1, 0.05, l) * 0.55 + smoothstep(0.25, 0.4, l) * 0.45;
  vec3 c = mix(shade, lit, s1);
  c = mix(c, shade * 0.96, smoothstep(0.3, 0.06, p.y) * (1.0 - smoothstep(0.3, 0.5, l)));
  float a = body;
  // rain curtain under shower clouds
  if (p.y < 0.12 && uShower * vT.z > 0.01) {
    float sx = abs(p.x + p.y * 0.25);
    float streak = texture(uNoise, vec2(p.x * 2.5 + p.y * 0.6, p.y * 0.18 + uTime * 0.04)).b;
    float rain = smoothstep(0.7, 0.3, sx) * smoothstep(-0.9, -0.15, p.y) * (0.45 + 0.55 * smoothstep(0.35, 0.75, streak));
    rain *= uShower * vT.z * 0.45 * (1.0 - body);
    c = mix(c, vec3(0.64, 0.66, 0.76), rain / max(a + rain, 1e-3));
    a = max(a, rain);
  }
  float dist = length(vW - uCam);
  c = mix(c, uHorizon, smoothstep(1200.0, 4200.0, dist) * 0.5);
  c *= uGrade;
  o = vec4(c * a, a);
}
`;

// ---------------- weather particles (in a slab in front of the camera) ----------------
export const partVS = HEAD + `
in vec2 aC;
in vec4 aS;      // randoms
in float aK;     // 0 petal 1 fluff 2 butterfly 3 leaf 4 snow
uniform mat4 uProj;
uniform vec2 uTan;
uniform float uDist;
uniform float uTime;
uniform vec4 uW;     // petals fluff butterflies leaves
uniform float uSnowW;
uniform vec2 uWind;
out vec2 vC;
flat out float vK;
flat out vec4 vS;
out float vAng;
void main(){
  float k = aK;
  float w = k < 0.5 ? uW.x : k < 1.5 ? uW.y : k < 2.5 ? uW.z : k < 3.5 ? uW.w : uSnowW;
  float show = step(aS.w, w);
  float d = mix(0.16, 0.92, aS.z) * uDist;
  float fall = k > 3.5 ? 0.055 : k > 2.5 ? 0.04 : k > 1.5 ? -0.004 : k > 0.5 ? 0.008 : 0.028;
  float spd = 0.6 + aS.z * 0.8;
  vec2 drift = vec2(uWind.x * 0.02 * spd, -fall * spd);
  vec2 wob = vec2(sin(uTime * (0.7 + aS.x) + aS.y * 30.0), cos(uTime * (0.9 + aS.y) + aS.x * 20.0)) * (k > 1.5 && k < 2.5 ? 0.06 : 0.02);
  vec2 s = fract(aS.xy + drift * uTime + wob * 0.2) * 2.2 - 1.1;
  if (k > 0.5 && k < 2.5) s.y = s.y * 0.55 - 0.45;
  float size = (k > 3.5 ? 0.0028 : k > 2.5 ? 0.0032 : k > 1.5 ? 0.0034 : k > 0.5 ? 0.003 : 0.0028) * d * (0.7 + 0.6 * aS.x);
  float ang = uTime * (k > 2.5 && k < 3.5 ? 2.2 : 1.2) * (aS.y - 0.5) * 3.0 + aS.x * 6.28;
  vec3 v = vec3(s.x * d * uTan.x, s.y * d * uTan.y, -d);
  v.xy += aC * size;
  vC = aC; vK = k; vS = aS; vAng = ang;
  gl_Position = show > 0.5 ? uProj * vec4(v, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;
export const partFS = HEAD + `
in vec2 vC;
flat in float vK;
flat in vec4 vS;
in float vAng;
out vec4 o;
uniform float uTime;
uniform vec3 uGrade;
void main(){
  vec2 p = vC;
  float k = vK;
  float a = 0.0; vec3 c = vec3(1.0);
  float cs = cos(vAng), sn = sin(vAng);
  vec2 r = mat2(cs, sn, -sn, cs) * p;
  if (k < 0.5) {
    r.x *= 0.6 + 0.4 * abs(sin(vAng * 1.7));
    a = smoothstep(1.0, 0.8, length(r / vec2(0.7, 1.0)));
    c = mix(vec3(1.0, 0.86, 0.9), vec3(1.0, 0.97, 0.96), vS.y);
    c *= 0.92 + 0.08 * step(0.0, r.x);
  } else if (k < 1.5) {
    float ang = atan(r.y, r.x);
    float rays = smoothstep(0.25, 0.0, abs(fract(ang * 1.9) - 0.5)) * step(length(r), 0.95);
    a = max(rays * 0.65, smoothstep(0.32, 0.18, length(r)));
    c = vec3(1.0, 0.99, 0.95);
  } else if (k < 2.5) {
    float flap = abs(sin(uTime * 13.0 + vS.x * 40.0));
    vec2 q = vec2(abs(p.x) / max(flap, 0.15), p.y);
    float wing = smoothstep(1.0, 0.85, length((q - vec2(0.45, 0.2)) / vec2(0.5, 0.55)));
    wing = max(wing, smoothstep(1.0, 0.85, length((q - vec2(0.38, -0.38)) / vec2(0.36, 0.34))));
    float body = step(abs(p.x), 0.07) * step(abs(p.y), 0.55);
    a = max(wing, body);
    float pick = fract(vS.y * 5.3);
    c = pick < 0.35 ? vec3(1.0, 0.86, 0.3) : pick < 0.6 ? vec3(1.0, 0.98, 0.94) : pick < 0.8 ? vec3(0.98, 0.56, 0.22) : vec3(0.55, 0.66, 1.0);
    if (body > 0.5) c = vec3(0.25, 0.2, 0.22);
  } else if (k < 3.5) {
    r.x *= 0.3 + 0.7 * abs(cos(vAng * 0.9));
    float leaf = 1.0 - length(r / vec2(0.55, 1.0)) - abs(r.x) * 0.25;
    a = smoothstep(0.0, 0.1, leaf);
    float pick = fract(vS.y * 7.1);
    c = pick < 0.4 ? vec3(0.98, 0.72, 0.18) : pick < 0.75 ? vec3(0.92, 0.45, 0.16) : vec3(0.78, 0.25, 0.14);
    c *= 0.88 + 0.12 * step(0.0, r.x);
    c = mix(c, c * 0.7, smoothstep(0.08, 0.0, abs(r.x)) * step(abs(r.y), 0.8));
  } else {
    a = smoothstep(1.0, 0.45, length(p));
    c = vec3(1.0);
  }
  a *= 0.92;
  c *= uGrade;
  if (a < 0.01) discard;
  o = vec4(c * a, a);
}
`;
