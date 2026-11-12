// Aquarel·la — the watercolour engine (raw WebGL2, no libraries).
//
// State, per sheet pixel, in two ping-pong pairs of textures:
//   A = (pigment suspended in water · rgb optical density, water)
//   D = (pigment deposited in the paper · rgb optical density, dampness of the paper)
// Each step: water levels out between wet cells (never onto dry paper, so the
// edge of a wash stays crisp; freely into damp paper, so wet-in-wet blooms),
// carrying pigment with it; a capillary flow pushes pigment towards the rim of
// every wash (edge darkening); water pools in the valleys of the paper as it
// dries and pigment settles there (granulation); what is left deposits as the
// cell dries. Colour = paper · exp(−density): subtractive, transparent.

const NOISE = `
uint hu(uvec2 p){ p *= uvec2(1597334673u, 3812015801u); uint h = p.x ^ p.y; h *= 1597334673u; h ^= h >> 15; h *= 2246822519u; h ^= h >> 13; return h; }
float hash(vec2 p){ return float(hu(uvec2(ivec2(floor(p)) + 65536))) / 4294967295.0; }
vec2 hash2(vec2 p){ uint h = hu(uvec2(ivec2(floor(p)) + 65536)); return vec2(float(h & 65535u), float(h >> 16)) / 65535.0; }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a*vnoise(p); p = p*2.03 + 17.3; a *= 0.5; } return s/0.9375; }
// Cold-pressed paper: rounded bumps with pits between them. q in paper units (sheet width = 1000).
float paperH(vec2 q){
  vec2 g = q/5.6, i = floor(g), f = fract(g); float d1 = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){ vec2 o = vec2(float(x), float(y)); vec2 r = o + hash2(i+o) - f; d1 = min(d1, dot(r,r)); }
  float pits = smoothstep(0.0, 0.5, sqrt(d1));               // small pits between broad, flat bumps
  float h = 0.24*pits + 0.30*vnoise(q/2.3 + 11.0) + 0.24*vnoise(q/5.1 + 3.0) + 0.22*vnoise(q/14.0 + 5.0);
  return clamp(h*1.5 - 0.22, 0.0, 1.0);
}`;

const VS_FULL = `#version 300 es
out vec2 vUv;
void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); vUv = p; gl_Position = vec4(p*2.0-1.0, 0.0, 1.0); }`;

const FS_PAPER = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o; uniform float uHs;
${NOISE}
void main(){ o = vec4(paperH(vec2(vUv.x, vUv.y*uHs)*1000.0), 0.0, 0.0, 1.0); }`;

// quarter-resolution blur of (wet gate, dampness); dir = one texel of the SOURCE of this pass
const FS_BLUR = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uA, uD; uniform vec2 uDir; uniform int uFirst;
vec2 tap(vec2 uv){ if (uFirst == 1) return vec2(smoothstep(0.0, 0.12, texture(uA, uv).a), texture(uD, uv).a); return texture(uA, uv).rg; }
void main(){
  vec2 s = tap(vUv)*0.375 + (tap(vUv+uDir)+tap(vUv-uDir))*0.25 + (tap(vUv+2.0*uDir)+tap(vUv-2.0*uDir))*0.0625;
  o = vec4(s, 0.0, 1.0);
}`;

const FS_STEP = `#version 300 es
precision highp float;
in vec2 vUv;
layout(location=0) out vec4 oA;
layout(location=1) out vec4 oD;
uniform sampler2D uA, uD, uB, uP;
uniform vec2 uPx;
uniform float uEvap, uGran, uEnc, uDither, uFrame;
${NOISE}
const float KW = 0.20, KE = 0.48, KD = 0.045, KDEP = 0.011, KLIFT = 0.0035, ALPHA = 0.11;
float gate(float w){ return smoothstep(0.0, 0.12, w); }
void main(){
  vec4 a = texture(uA, vUv), d = texture(uD, vUv);
  vec3 c = a.rgb/uEnc, dep = d.rgb/uEnc;
  float w = a.a, damp = d.a;
  float h = texture(uP, vUv).r;
  vec2 bb = texture(uB, vUv).rg;
  float b = bb.r;
  float gi = gate(w), si = w + ALPHA*h;
  // dry paper takes no water; damp paper does, more easily in its valleys
  float reci = max(gi, smoothstep(0.25, 0.7, damp) * (0.55 + 0.45*(1.0-h)));
  vec3 dc = vec3(0.0); float dw = 0.0;
  for (int n = 0; n < 4; n++){
    vec2 o = n == 0 ? vec2(uPx.x, 0.0) : n == 1 ? vec2(-uPx.x, 0.0) : n == 2 ? vec2(0.0, uPx.y) : vec2(0.0, -uPx.y);
    vec4 an = texture(uA, vUv+o); vec3 cn = an.rgb/uEnc; float wn = an.a;
    float hn = texture(uP, vUv+o).r; vec2 bn = texture(uB, vUv+o).rg;
    float gj = gate(wn);
    float recj = max(gj, smoothstep(0.25, 0.7, bn.g) * (0.55 + 0.45*(1.0-hn)));
    float f = KW*(si - (wn + ALPHA*hn));
    float fo = min(max(f, 0.0)*gi*recj, w*0.22), fi = min(max(-f, 0.0)*gj*reci, wn*0.22);
    dw += fi - fo;
    dc += cn*(fi/max(wn, 1e-3)) - c*(fo/max(w, 1e-3));
    float ge = min(gi, gj);
    float u = KE*(b - bn.r)*ge;                 // towards the rim of the wash
    dc += u > 0.0 ? -c*min(u, 0.2) : cn*min(-u, 0.2);
    dc += KD*ge*(cn - c);
  }
  w = max(w + dw, 0.0); c = max(c + dc, 0.0);
  w = max(w - uEvap*(1.0 + 0.7*(1.0-b)), 0.0);       // the rim dries first
  float g2 = gate(w);
  damp = w > 0.01 ? min(1.0, damp + 0.04) : max(0.0, damp - 0.02*(uEvap/0.005));
  float rate = mix(1.0, clamp(KDEP*(1.0 + uGran*(1.0 - 2.0*h)) + 0.07*smoothstep(0.55, 0.15, w), 0.0, 1.0), g2);   // most settles before the film breaks up
  vec3 settle = c*rate, lift = dep*KLIFT*g2*smoothstep(0.3, 0.9, damp);
  c += lift - settle; dep += settle - lift;
  float dz = uDither*(hash(gl_FragCoord.xy + uFrame*17.0) - 0.5)/255.0;
  oA = vec4(max(c, 0.0)*uEnc + dz, w);
  oD = vec4(max(dep, 0.0)*uEnc + dz, damp);
}`;

// everything settles: used once when the painting is finished
const FS_FIX = `#version 300 es
precision highp float;
in vec2 vUv;
layout(location=0) out vec4 oA;
layout(location=1) out vec4 oD;
uniform sampler2D uA, uD;
void main(){ vec4 a = texture(uA, vUv), d = texture(uD, vUv); oA = vec4(0.0); oD = vec4(d.rgb + a.rgb, 0.0); }`;

// ---------------------------------------------------------------------------
// Washes: one program, one branch per kind of mark the painter makes.
const FS_WASH = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uDepth, uMapA, uMapB, uAux, uP;
uniform int uKind;
uniform vec2 uT, uG, uO, uR, uF, uMapC, uMapSize, uDR;
uniform float uHs, uS, uMargin, uHorizon, uSeed, uWater, uEnc, uFront, uSoft;
uniform vec3 uCol, uCol2;
uniform vec4 uPar;
${NOISE}
float depthAt(vec2 gp){
  vec2 f = gp - 0.5; ivec2 i = ivec2(floor(f)); vec2 t = fract(f); ivec2 mx = ivec2(uG) - 1;
  float d00 = texelFetch(uDepth, clamp(i, ivec2(0), mx), 0).r, d10 = texelFetch(uDepth, clamp(i+ivec2(1,0), ivec2(0), mx), 0).r;
  float d01 = texelFetch(uDepth, clamp(i+ivec2(0,1), ivec2(0), mx), 0).r, d11 = texelFetch(uDepth, clamp(i+ivec2(1,1), ivec2(0), mx), 0).r;
  float dn = t.x < 0.5 ? (t.y < 0.5 ? d00 : d01) : (t.y < 0.5 ? d10 : d11);
  vec4 dd = vec4(d00, d10, d01, d11), wg = vec4((1.0-t.x)*(1.0-t.y), t.x*(1.0-t.y), (1.0-t.x)*t.y, t.x*t.y);
  wg *= step(abs(dd - dn), vec4(4.0));
  return dot(dd, wg)/max(dot(wg, vec4(1.0)), 1e-4);
}
float box(vec2 p, vec2 c, vec2 hs, float r){ vec2 q = abs(p - c) - hs + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
vec3 dens(vec3 rgb, float k){ return -log(rgb)*k; }
void main(){
  vec2 sp = vec2(vUv.x, vUv.y*uHs);
  float ph = texture(uP, vUv).r;
  float wob = fbm(sp*46.0 + uSeed) - 0.5, wob2 = fbm(sp*210.0 + uSeed*1.7) - 0.5;
  // the clean line the tape leaves, a hair uneven where paint crept under it
  float rect = 1.0 - smoothstep(-0.0012, 0.0012, box(sp, vec2(0.5, uHs*0.5), vec2(0.5 - uMargin, uHs*0.5 - uMargin), 0.002) + wob2*0.0016);
  float cov = texture(uDepth, vUv).g;
  float gnd = smoothstep(0.42, 0.58, cov + wob2*0.22);
  vec4 aux = texture(uAux, vUv);
  float mask = 0.0, water = uWater, tc = 0.0; vec3 pig = uCol;
  float sweepX = (sp.x - uMargin)/(1.0 - 2.0*uMargin);

  if (uKind <= 4) {
    float cl = aux.r + wob*0.10 + wob2*0.05;
    float cloud = smoothstep(0.47, 0.53, cl);
    float yh = uHorizon;
    float gy = clamp((sp.y - uMargin)/(yh - uMargin), 0.0, 1.0);
    if (uKind == 0) {            // clean water: lower sky, or the underside of the clouds
      if (uPar.x < 0.5) { mask = rect*(1.0-gnd)*smoothstep(yh-0.22, yh-0.08, sp.y + wob*0.10)*(1.0 - smoothstep(yh+0.08, yh+0.2, sp.y + wob*0.12)); }
      else { mask = smoothstep(0.30, 0.62, aux.g + wob*0.25)*smoothstep(0.50, 0.60, cl)*rect; }
      pig = vec3(0.0); tc = sweepX;
    } else if (uKind == 1) {     // the azure wash, laid in bands from the top, clouds left as paper
      float low = smoothstep(yh - 0.05, yh + 0.17, sp.y + wob*0.16);
      mask = rect*(1.0-gnd)*(1.0-cloud)*(1.0-low);
      pig = uCol*mix(1.0, 0.30, pow(gy, 0.85)) + uCol2*smoothstep(0.5, 1.0, gy);
      pig *= 0.85 + 0.3*fbm(sp*6.0 + uSeed);
      float band = floor(gy*6.0), bx = mod(band, 2.0) < 0.5 ? sweepX : 1.0 - sweepX;
      tc = (band + bx)/6.0;
    } else if (uKind == 2) {     // a second, deeper charge dropped into the wet top of the sky
      float blot = smoothstep(0.42, 0.75, fbm(sp*vec2(3.2, 5.0) + uSeed*3.0));
      mask = rect*(1.0-gnd)*(1.0 - smoothstep(0.46, 0.5, cl))*blot*(1.0 - smoothstep(0.15, 0.6, gy));
      tc = sweepX;
    } else if (uKind == 3) {     // lilac undersides of the cumulus
      mask = smoothstep(0.25, 0.95, aux.g + wob*0.35)*smoothstep(0.56, 0.68, cl)*rect;
      pig = uCol*(0.7 + 0.6*fbm(sp*14.0 + uSeed));
      tc = sweepX;
    } else {                     // far ranges, pale and blue, behind the valley
      float x = sp.x*uPar.z + uSeed;
      float ridge = yh + uPar.x - uPar.y*(0.55*fbm(vec2(x, uSeed)) + 0.45*(1.0 - abs(2.0*vnoise(vec2(x*2.3, 4.0 + uSeed)) - 1.0)));
      float below = smoothstep(ridge - 0.0012, ridge + 0.0012, sp.y + wob2*0.004);
      float fade = 1.0 - smoothstep(ridge + uPar.w*0.35, ridge + uPar.w, sp.y + wob*0.07);
      mask = rect*(1.0-gnd)*below*fade*(1.0 - cloud);
      pig = uCol*(0.8 + 0.4*fbm(sp*9.0 + uSeed));
      tc = sweepX;
    }
  } else if (uKind == 11) {      // rivers and lakes
    mask = smoothstep(0.30, 0.50, aux.b + wob2*0.12)*rect;
    pig = uCol*mix(0.4, 1.0, smoothstep(0.62, 0.95, aux.b));
    tc = 1.0 - clamp((sp.y - uHorizon)/(uHs - uHorizon), 0.0, 1.0);
  } else if (uKind == 12) {      // colour tests in the margin
    float sd = box(sp, uPar.xy, uPar.zw, 0.006) + wob*0.012 + wob2*0.004;
    float gx = clamp((sp.x - (uPar.x - uPar.z))/(2.0*uPar.z), 0.0, 1.0);
    mask = (1.0 - smoothstep(-0.001, 0.001, sd));
    pig = uCol*mix(1.35, 0.18, pow(gx, 0.8));
    tc = gx;
  } else {
    // ---- the ground: where on the map is this bit of paper? ----
    vec2 gp = vUv*uG;
    float d = depthAt(gp);
    vec2 mp = uMapC + ((gp.x - uO.x)/uS)*uR + d*uF;
    vec2 muv = mp/uMapSize;
    vec4 ma = texture(uMapA, muv), mc = textureLod(uMapA, muv, 2.0), mb = texture(uMapB, muv), mbc = textureLod(uMapB, muv, 2.0);
    float elevF = ma.r*2100.0 + 900.0, elevC = mc.r*2100.0 + 900.0;
    float shF = ma.g, shC = ma.b, forC = mc.a, forF = ma.a;
    float far = clamp((uDR.y - d)/(uDR.y - uDR.x), 0.0, 1.0);
    float e2 = elevC + wob*300.0 + wob2*90.0;
    float snow = smoothstep(2390.0, 2470.0, elevF + (0.55 - shF)*520.0 + wob2*150.0);
    tc = sweepX*0.7 + 0.3*(1.0 - far);
    if (uKind == 5) {            // bare rock above the trees, snow left as paper
      mask = gnd*smoothstep(1990.0, 2110.0, e2)*(1.0 - snow);
      pig = mix(uCol, uCol2, smoothstep(0.50, 0.78, shF))*mix(1.0, 0.62, far)*(0.8 + 0.4*fbm(sp*12.0 + uSeed));
    } else if (uKind == 6) {     // first light green over all the low ground
      mask = gnd*(1.0 - smoothstep(1960.0, 2180.0, e2))*mix(1.0, uPar.x, smoothstep(0.3, 0.7, mbc.g));
      float cool = smoothstep(0.62, 0.36, shC);
      pig = mix(uCol, uCol2, clamp(cool*0.8 + far*0.35, 0.0, 1.0))*mix(1.0, 0.72, far)*(0.72 + 0.56*fbm(sp*7.0 + uSeed));
      mask *= 0.9 + 0.1*step(0.16, ph);                       // a sparkle of paper on the grain
    } else if (uKind == 7) {     // high pasture, dropped in while the others are damp
      mask = gnd*smoothstep(1780.0, 1900.0, e2)*(1.0 - smoothstep(2150.0, 2330.0, e2))*(1.0 - snow)*(1.0 - smoothstep(0.35, 0.6, forC));
      pig = uCol*mix(1.0, 0.7, far)*(0.7 + 0.6*fbm(sp*10.0 + uSeed));
    } else if (uKind == 8) {     // blue-violet shadow glaze on the slopes turned from the sun
      float s = mix(shF, shC, uPar.y);
      float sm = smoothstep(uPar.x + 0.035, uPar.x - 0.035, s + wob*0.07 + wob2*0.03);
      float relief = smoothstep(0.05, 0.2, mbc.b);
      mask = gnd*sm*relief*mix(uPar.z, 1.0, smoothstep(1250.0, 2150.0, elevF));
      pig = uCol*mix(1.0, 0.62, far)*(0.8 + 0.4*fbm(sp*15.0 + uSeed));
      mask *= mix(1.0, 0.55, snow)*mix(1.0, uPar.w, smoothstep(0.3, 0.7, forC));
    } else if (uKind == 9) {     // the patchwork of the plain
      vec2 fp = mp/uPar.x, ip = floor(fp), ff = fract(fp);
      float d1 = 9.0, d2 = 9.0; vec2 cid = ip, cpos = vec2(0.0);
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){
        vec2 oo = vec2(float(x), float(y)); vec2 jit = 0.12 + 0.76*hash2(ip + oo + uSeed);
        vec2 r = oo + jit - ff; float dd = max(abs(r.x)*0.9 + abs(r.y)*0.45, abs(r.y));
        if (dd < d1){ d2 = d1; d1 = dd; cid = ip + oo; cpos = (ip + oo + jit)*uPar.x; } else if (dd < d2) d2 = dd;
      }
      vec4 cb = texture(uMapB, cpos/uMapSize);
      float rnd = hash(cid + 3.7 + uSeed), rnd2 = hash(cid*1.31 + 9.1 + uSeed), rnd3 = hash(cid*0.77 + 21.3);
      float gap = 0.05 + 0.10*rnd3;
      float cell = smoothstep(gap, gap + 0.05, d2 - d1 + wob2*0.10);
      mask = gnd*cell*smoothstep(0.22, 0.4, mb.g + wob2*0.2)*step(0.3, cb.g)*step(uPar.y, rnd);
      float t = cb.r*0.7 + rnd2*0.55;                      // how golden this field is
      vec3 gold = dens(vec3(0.95, 0.80, 0.36), 0.95), straw = dens(vec3(0.96, 0.90, 0.60), 0.9);
      vec3 fresh = dens(vec3(0.42, 0.72, 0.34), 0.95), ygreen = dens(vec3(0.70, 0.84, 0.36), 1.0), ochre = dens(vec3(0.84, 0.62, 0.34), 0.8);
      pig = t < 0.22 ? fresh : t < 0.42 ? ygreen : t < 0.62 ? straw : t < 0.88 ? gold : ochre;
      pig *= (0.7 + 0.6*rnd)*mix(1.0, 0.75, far);
      tc = fract(sweepX*0.6 + rnd*0.4);
    } else if (uKind == 10) {    // the mass of the forest
      mask = gnd*smoothstep(uPar.x - 0.06, uPar.x + 0.06, mix(forC, forF, 0.6) + wob*0.22 + wob2*0.12)*(1.0 - snow);
      float shade = smoothstep(0.66, 0.38, shC);
      pig = mix(uCol, uCol2, shade)*mix(1.0, 0.6, far)*(0.75 + 0.5*fbm(sp*18.0 + uSeed));
    }
  }
  float fw = uFront;
  float s1 = smoothstep(tc, tc + fw, uT.y*(1.0 + fw)), s0 = smoothstep(tc, tc + fw, uT.x*(1.0 + fw));
  float dS = s1 - s0;
  if (mask < 0.004 || s1 <= 0.0) discard;
  o = vec4(pig*mask*dS*uEnc, water*mix(smoothstep(0.0, 0.3, mask), mask*mask, uSoft)*step(0.02, s1));
}`;

const VS_DAB = `#version 300 es
layout(location=0) in vec2 aPos;     // sheet units
layout(location=1) in vec4 aShape;   // half width, half height, rotation, seed
layout(location=2) in vec4 aCol;     // density rgb, water
layout(location=3) in float aT;
uniform vec2 uT; uniform float uHs;
out vec2 vL; out vec4 vCol; out float vSeed;
void main(){
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1))*2.0 - 1.0;
  float cs = cos(aShape.z), sn = sin(aShape.z);
  vec2 off = c*aShape.xy*1.35; off = vec2(off.x*cs - off.y*sn, off.x*sn + off.y*cs);
  vec2 sp = aPos + off;
  bool on = aT > uT.x && aT <= uT.y;
  gl_Position = on ? vec4(sp.x*2.0 - 1.0, sp.y/uHs*2.0 - 1.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  vL = c*1.35; vCol = aCol; vSeed = aShape.w;
}`;
const FS_DAB = `#version 300 es
precision highp float;
in vec2 vL; in vec4 vCol; in float vSeed; out vec4 o;
uniform sampler2D uP; uniform vec2 uSim; uniform float uEnc, uDry;
${NOISE}
void main(){
  float r = length(vL) + (fbm(vL*2.2 + vSeed*37.0) - 0.5)*0.55;
  float m = 1.0 - smoothstep(0.82, 1.0, r);
  float ph = texture(uP, gl_FragCoord.xy/uSim).r;
  m *= mix(1.0, smoothstep(0.25, 0.45, ph + (1.0 - r)*0.25), uDry);   // a drier brush skips the pits
  if (m < 0.01) discard;
  o = vec4(vCol.rgb*m*uEnc, vCol.a*m);
}`;

// ---------------------------------------------------------------------------
const FS_SHOW = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uD, uA, uPen;
uniform vec2 uRes, uSim, uPenT;
uniform vec3 uView;
uniform float uHs, uEnc, uWet, uMag, uTape;
${NOISE}
vec4 cubic(float v){ vec4 n = vec4(1.0, 2.0, 3.0, 4.0) - v; vec4 s = n*n*n; float x = s.x, y = s.y - 4.0*s.x, z = s.z - 4.0*s.y + 6.0*s.x; return vec4(x, y, z, 6.0 - x - y - z)/6.0; }
vec4 bicubic(sampler2D t, vec2 uv){
  vec2 tc = uv*uSim - 0.5, f = fract(tc); tc -= f;
  vec4 xc = cubic(f.x), yc = cubic(f.y);
  vec4 c = tc.xxyy + vec2(-0.5, 1.5).xyxy, s = vec4(xc.xz + xc.yw, yc.xz + yc.yw);
  vec4 off = (c + vec4(xc.yw, yc.yw)/s)/uSim.xxyy;
  float sx = s.x/(s.x + s.y), sy = s.z/(s.z + s.w);
  return mix(mix(textureLod(t, off.yw, 0.0), textureLod(t, off.xw, 0.0), sx), mix(textureLod(t, off.yz, 0.0), textureLod(t, off.xz, 0.0), sx), sy);
}
float obox(vec2 p, vec2 c, vec2 hs, float ang, out vec2 l){ float cs = cos(ang), sn = sin(ang); vec2 q = p - c; l = vec2(q.x*cs + q.y*sn, -q.x*sn + q.y*cs); vec2 dd = abs(l) - hs; return max(dd.x, dd.y); }
void main(){
  vec2 q = vec2(vUv.x, 1.0 - vUv.y)*uRes;
  vec2 p = (q - uView.xy)/uView.z;
  float px = 1.0/uView.z;
  vec2 c = vec2(0.5, uHs*0.5);
  // the sheet, with a deckled edge
  vec2 dd = abs(p - c) - c;
  float sd = max(dd.x, dd.y);
  if (sd > -0.02 && sd < 0.02) sd += (fbm(p*34.0) - 0.5)*0.012 + (fbm(p*140.0) - 0.5)*0.005;
  float inside = 1.0 - smoothstep(-px*0.75, px*0.75, sd);
  vec3 col = vec3(0.0);
  if (inside < 1.0) {
    // the drawing board, and the soft shadow of the sheet on it
    float grain = fbm(vec2(p.x*2.2, p.y*38.0) + 3.0), grain2 = fbm(vec2(p.x*7.0, p.y*160.0));
    col = mix(vec3(0.69, 0.57, 0.43), vec3(0.80, 0.69, 0.54), grain)*(0.94 + 0.10*grain2);
    col *= 0.90 + 0.10*smoothstep(0.42, 0.5, fract(p.x*1.37 + 0.1));
    vec2 ds = abs(p - c - vec2(0.004, 0.009)) - c;
    float sdS = length(max(ds, 0.0)) + min(max(ds.x, ds.y), 0.0);
    col *= 1.0 - 0.36*exp(-max(sdS, 0.0)/0.016);
  }
  if (inside > 0.0) {
    vec2 uv = p/vec2(1.0, uHs);
    float h = paperH(p*1000.0);
    float detail = clamp(1.7/(px*1000.0), 0.0, 1.0);          // fade the tooth when it would alias
    vec2 gr = vec2(dFdx(h), dFdy(h))/(px*1000.0);
    float lit = clamp(dot(gr, vec2(-0.7, -0.7))*0.55, -1.0, 1.0)*detail;
    vec3 paper = vec3(0.976, 0.966, 0.940)*(1.0 + 0.045*lit)*(0.985 + 0.03*fbm(p*5.0));
    paper *= 1.0 - 0.05*smoothstep(-0.012, 0.0, sd);          // the thinned, slightly grey deckle
    vec4 D = uMag > 1.05 ? bicubic(uD, uv) : texture(uD, uv);
    vec3 dn = D.rgb/uEnc;
    if (uMag > 1.05 && uWet < 0.5) {                          // looked at closely: keep the dried edges crisp
      vec3 soft = textureLod(uD, uv, 1.6).rgb/uEnc;
      dn = max(dn + (dn - soft)*min(0.9, (uMag - 1.0)*0.6), dn*0.7);
    }
    dn *= 1.0 + (0.5 - h)*0.22*detail;                        // pigment sits in the pits
    if (uWet > 0.5) { vec4 A = texture(uA, uv); float g = smoothstep(0.0, 0.25, A.a); dn = dn*(1.0 + 0.10*g) + A.rgb/uEnc*(1.0 + 0.12*g); paper *= 1.0 - 0.035*g; }
    vec3 pc = paper*exp(-dn);
    // pencil: graphite catches on the tooth of the paper
    vec4 pn = texture(uPen, uv);                              // premultiplied: (clock, time)·a, a
    vec2 rg = pn.a > 0.004 ? pn.rg/pn.a : vec2(0.0, 1.0);
    float T = rg.r < 0.5 ? uPenT.x : uPenT.y;
    float vis = pn.a*step(0.004, T)*smoothstep(rg.g - 0.03, rg.g + 0.01, T*1.04)*(0.62 + 0.55*h*detail + 0.38*(1.0 - detail));
    pc = mix(pc, pc*vec3(0.34, 0.32, 0.37), clamp(vis, 0.0, 1.0)*0.82);
    col = mix(col, pc, inside);
  }
  // masking tape on the corners
  for (int i = 0; i < 4; i++){
    vec2 cc = vec2(i == 0 || i == 2 ? 0.035*uTape : 1.0 - 0.035*uTape, i < 2 ? 0.035*uTape : uHs - 0.035*uTape);
    float ang = (i == 0 || i == 3 ? -0.785 : 0.785) + (float(i) - 1.5)*0.07;
    vec2 l; float sdT = obox(p, cc, vec2(0.105, 0.027)*uTape, ang, l); l /= uTape;
    float torn = (vnoise(vec2(l.y*260.0, float(i)*9.0)) - 0.5)*0.012;
    float tm = (1.0 - smoothstep(-px, px, (abs(l.x) - 0.105 + torn)*uTape))*(1.0 - smoothstep(-px, px, (abs(l.y) - 0.027)*uTape));
    if (tm > 0.0) {
      float crepe = 0.96 + 0.05*vnoise(vec2(l.x*520.0, l.y*30.0 + float(i))) + 0.03*sin(l.x*2300.0);
      vec3 tape = vec3(0.925, 0.865, 0.685)*crepe*(1.0 - 0.07*smoothstep(0.017, 0.027, abs(l.y)));
      col = mix(col, mix(col, tape, 0.90), tm);
    }
  }
  o = vec4(col, 1.0);
}`;

const hf = new Float32Array(1), hi = new Int32Array(hf.buffer);
/** float32 → float16 bits */
function toHalf(v) {
  hf[0] = v; const x = hi[0], s = (x >> 16) & 0x8000, e = ((x >> 23) & 0xff) - 112; let m = x & 0x7fffff;
  if (e <= 0) { if (e < -10) return s; m = (m | 0x800000) >> (1 - e); return s | ((m + 0x1000) >> 13); }
  if (e >= 31) return s | 0x7c00;
  return s | ((e << 10) + ((m + 0x1000) >> 13));
}

export function createPainter(canvas, { force8 = false } = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 no disponible');
  const canFloat = !force8 && !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  const ENC = canFloat ? 1 : 0.2;   // 8-bit fallback: densities are stored scaled
  const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);

  const compile = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n')); return s; };
  const program = (vs, fs) => {
    const p = gl.createProgram(); gl.attachShader(p, compile(gl.VERTEX_SHADER, vs)); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const inf = gl.getActiveUniform(p, i); u[inf.name] = gl.getUniformLocation(p, inf.name); }
    return { p, u };
  };
  const P = {
    paper: program(VS_FULL, FS_PAPER), blur: program(VS_FULL, FS_BLUR), step: program(VS_FULL, FS_STEP), fix: program(VS_FULL, FS_FIX),
    wash: program(VS_FULL, FS_WASH), dab: program(VS_DAB, FS_DAB), show: program(VS_FULL, FS_SHOW),
  };
  const vaoFull = gl.createVertexArray();

  const tex = (w, h, internal, format, type, filter, data = null, wrap = gl.CLAMP_TO_EDGE) => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter === gl.NEAREST ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return t;
  };
  const fbo = (...texs) => {
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    texs.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers(texs.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    return f;
  };
  const bind = (unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); };
  const full = () => { gl.bindVertexArray(vaoFull); gl.drawArrays(gl.TRIANGLES, 0, 3); };

  let S = null;            // simulation resources
  let scene = null;        // scene resources (textures + uniforms)
  let cur = 0, frame = 0;
  const dabSets = [];

  function simFormat() { return canFloat ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE]; }

  /** ms per megapixel-step, measured on a small target. */
  function benchmark() {
    const w = 768, h = 768;
    allocSim(w, h, 1);
    const px = new Uint8Array(4);
    const run = (n) => { for (let i = 0; i < n; i++) stepOnce(0.005, 0.5); gl.bindFramebuffer(gl.FRAMEBUFFER, S.fboB[1]); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
    run(3); let ms = 1e9;
    for (let k = 0; k < 3; k++) { const t0 = performance.now(); run(6); ms = Math.min(ms, (performance.now() - t0) / 6); }
    freeSim();
    return ms / ((w * h) / 1e6);
  }

  function freeSim() {
    if (!S) return;
    for (const t of [...S.A, ...S.D, ...S.B, S.P]) gl.deleteTexture(t);
    for (const f of [...S.fboStep, ...S.fboA, ...S.fboB, S.fboP]) gl.deleteFramebuffer(f);
    S = null;
  }

  function allocSim(w, h, Hs) {
    freeSim();
    const [int, fmt, type] = simFormat();
    const mk = () => tex(w, h, int, fmt, type, gl.LINEAR);
    const A = [mk(), mk()], D = [mk(), mk()];
    const bw = Math.ceil(w / 4), bh = Math.ceil(h / 4);
    const B = [tex(bw, bh, gl.RG8, gl.RG, gl.UNSIGNED_BYTE, gl.LINEAR), tex(bw, bh, gl.RG8, gl.RG, gl.UNSIGNED_BYTE, gl.LINEAR)];
    const Pp = tex(w, h, gl.R8, gl.RED, gl.UNSIGNED_BYTE, gl.LINEAR);
    S = { w, h, Hs, A, D, B, P: Pp, bw, bh, fboStep: [fbo(A[0], D[0]), fbo(A[1], D[1])], fboA: [fbo(A[0]), fbo(A[1])], fboB: [fbo(B[0]), fbo(B[1])], fboP: fbo(Pp), mip: false };
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('framebuffer incomplet');
    gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, S.fboP); gl.viewport(0, 0, w, h); gl.useProgram(P.paper.p); gl.uniform1f(P.paper.u.uHs, Hs); full();
    clearSim(); cur = 0;
  }

  function clearSim() {
    gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0);
    for (const f of S.fboStep) { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.clear(gl.COLOR_BUFFER_BIT); }
    for (const f of S.fboB) { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.clear(gl.COLOR_BUFFER_BIT); }
    setMip(false); cur = 0;
  }

  function setMip(on) {
    if (!S || S.mip === on) return; S.mip = on;
    bind(0, S.D[cur]);
    if (on) gl.generateMipmap(gl.TEXTURE_2D);
    for (const t of S.D) { gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, on ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); }
    if (on) { gl.bindTexture(gl.TEXTURE_2D, S.D[cur]); gl.generateMipmap(gl.TEXTURE_2D); }
  }

  // rect (sim px, y from the top row of the texture) limits the work to a region
  function scissor(rect, scale = 1) {
    if (!rect) { gl.disable(gl.SCISSOR_TEST); return; }
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(Math.floor(rect.x * scale), Math.floor(rect.y * scale), Math.ceil(rect.w * scale) + 1, Math.ceil(rect.h * scale) + 1);
  }

  function stepOnce(evap, gran, rect = null) {
    gl.disable(gl.BLEND);
    // blurred wetness / dampness at quarter resolution
    gl.useProgram(P.blur.p); gl.viewport(0, 0, S.bw, S.bh); scissor(rect && { x: rect.x - 16, y: rect.y - 16, w: rect.w + 32, h: rect.h + 32 }, 0.25);
    gl.bindFramebuffer(gl.FRAMEBUFFER, S.fboB[0]); bind(0, S.A[cur]); bind(1, S.D[cur]);
    gl.uniform1i(P.blur.u.uA, 0); gl.uniform1i(P.blur.u.uD, 1); gl.uniform1i(P.blur.u.uFirst, 1); gl.uniform2f(P.blur.u.uDir, 1 / S.bw, 0); full();
    gl.bindFramebuffer(gl.FRAMEBUFFER, S.fboB[1]); bind(0, S.B[0]);
    gl.uniform1i(P.blur.u.uFirst, 0); gl.uniform2f(P.blur.u.uDir, 0, 1 / S.bh); full();
    // the step itself
    const u = P.step.u; gl.useProgram(P.step.p); gl.viewport(0, 0, S.w, S.h); scissor(rect);
    gl.bindFramebuffer(gl.FRAMEBUFFER, S.fboStep[1 - cur]);
    bind(0, S.A[cur]); bind(1, S.D[cur]); bind(2, S.B[1]); bind(3, S.P);
    gl.uniform1i(u.uA, 0); gl.uniform1i(u.uD, 1); gl.uniform1i(u.uB, 2); gl.uniform1i(u.uP, 3);
    gl.uniform2f(u.uPx, 1 / S.w, 1 / S.h); gl.uniform1f(u.uEvap, evap); gl.uniform1f(u.uGran, gran);
    gl.uniform1f(u.uEnc, ENC); gl.uniform1f(u.uDither, canFloat ? 0 : 1); gl.uniform1f(u.uFrame, frame++ % 1024);
    full(); cur = 1 - cur; gl.disable(gl.SCISSOR_TEST);
  }

  /** Everything suspended settles; both sides of the ping-pong end up identical. */
  function settle() {
    gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST); gl.useProgram(P.fix.p); gl.viewport(0, 0, S.w, S.h);
    for (let i = 0; i < 2; i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, S.fboStep[1 - cur]); bind(0, S.A[cur]); bind(1, S.D[cur]);
      gl.uniform1i(P.fix.u.uA, 0); gl.uniform1i(P.fix.u.uD, 1); full(); cur = 1 - cur;
    }
  }

  function setScene(sc) {
    // sc: { G:{w,h,depth Float32 (d), cov Float32}, map:{w,h,A,B}, aux canvas/ImageData, pencil canvas, uniforms }
    if (scene) for (const t of [scene.depth, scene.mapA, scene.mapB, scene.aux, scene.pen]) gl.deleteTexture(t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    const n = sc.G.w * sc.G.h, half = new Uint16Array(n * 2);
    for (let i = 0; i < n; i++) { half[i * 2] = toHalf(sc.G.depth[i]); half[i * 2 + 1] = sc.G.cov[i] > 0.5 ? 15360 : 0; }
    const depth = tex(sc.G.w, sc.G.h, gl.RG16F, gl.RG, gl.HALF_FLOAT, gl.LINEAR, half);
    const mk = (data) => { const t = tex(sc.map.w, sc.map.h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR_MIPMAP_LINEAR, data); gl.generateMipmap(gl.TEXTURE_2D); return t; };
    const mapA = mk(sc.map.A), mapB = mk(sc.map.B);
    const aux = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, aux);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, sc.aux);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const pen = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, pen);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);      // so filtering never mixes in the colour of empty pixels
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, sc.pencil);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    scene = { depth, mapA, mapB, aux, pen, u: sc.uniforms, G: sc.G, map: sc.map };
    for (const d of dabSets.splice(0)) { gl.deleteBuffer(d.buf); gl.deleteVertexArray(d.vao); }
  }

  /** data: Float32Array of [x, y, hw, hh, rot, seed, r, g, b, water, t] per dab. */
  function addDabs(data) {
    const vao = gl.createVertexArray(), buf = gl.createBuffer(), stride = 44;
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    [[0, 2, 0], [1, 4, 8], [2, 4, 24], [3, 1, 40]].forEach(([loc, size, off]) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off); gl.vertexAttribDivisor(loc, 1); });
    gl.bindVertexArray(null);
    dabSets.push({ vao, buf, count: data.length / 11 });
    return dabSets.length - 1;
  }

  function additive() { gl.enable(gl.BLEND); gl.blendEquationSeparate(gl.FUNC_ADD, gl.MAX); gl.blendFunc(gl.ONE, gl.ONE); }

  function wash(k, t0, t1, rect = null) {
    const u = P.wash.u, su = scene.u; gl.useProgram(P.wash.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, S.fboA[cur]); gl.viewport(0, 0, S.w, S.h); scissor(rect); additive();
    bind(0, scene.depth); bind(1, scene.mapA); bind(2, scene.mapB); bind(3, scene.aux); bind(4, S.P);
    gl.uniform1i(u.uDepth, 0); gl.uniform1i(u.uMapA, 1); gl.uniform1i(u.uMapB, 2); gl.uniform1i(u.uAux, 3); gl.uniform1i(u.uP, 4);
    gl.uniform1i(u.uKind, k.kind); gl.uniform2f(u.uT, t0, t1);
    gl.uniform2f(u.uG, scene.G.w, scene.G.h); gl.uniform2f(u.uO, su.ox, su.oy); gl.uniform1f(u.uS, su.s);
    gl.uniform2f(u.uR, su.Rx, su.Ry); gl.uniform2f(u.uF, su.Fx, su.Fy); gl.uniform2f(u.uMapC, su.cx, su.cy);
    gl.uniform2f(u.uMapSize, scene.map.w, scene.map.h); gl.uniform2f(u.uDR, su.d0, su.d1);
    gl.uniform1f(u.uHs, S.Hs); gl.uniform1f(u.uMargin, su.margin); gl.uniform1f(u.uHorizon, su.horizon);
    gl.uniform1f(u.uSeed, k.seed ?? 1); gl.uniform1f(u.uWater, k.water ?? 1); gl.uniform1f(u.uEnc, ENC); gl.uniform1f(u.uFront, k.front ?? 0.18); gl.uniform1f(u.uSoft, k.soft ?? 0);
    gl.uniform3fv(u.uCol, k.col ?? [0, 0, 0]); gl.uniform3fv(u.uCol2, k.col2 ?? k.col ?? [0, 0, 0]); gl.uniform4fv(u.uPar, k.par ?? [0, 0, 0, 0]);
    full(); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
  }

  function dabs(set, t0, t1, dry = 0) {
    const d = dabSets[set], u = P.dab.u; if (!d || !d.count) return;
    gl.useProgram(P.dab.p); gl.bindFramebuffer(gl.FRAMEBUFFER, S.fboA[cur]); gl.viewport(0, 0, S.w, S.h); additive();
    bind(0, S.P); gl.uniform1i(u.uP, 0); gl.uniform2f(u.uSim, S.w, S.h); gl.uniform2f(u.uT, t0, t1); gl.uniform1f(u.uHs, S.Hs); gl.uniform1f(u.uEnc, ENC); gl.uniform1f(u.uDry, dry);
    gl.bindVertexArray(d.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, d.count); gl.bindVertexArray(null); gl.disable(gl.BLEND);
  }

  /** One wet touch dropped anywhere (used for the tap on a village). */
  const one = new Float32Array(11); let oneSet = -1;
  function touch(x, y, r, col, water) {
    one.set([x, y, r, r * (0.8 + 0.3 * Math.random()), Math.random() * 6.28, Math.random(), col[0], col[1], col[2], water, 0.5]);
    if (oneSet < 0) oneSet = addDabs(one); else { gl.bindBuffer(gl.ARRAY_BUFFER, dabSets[oneSet].buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, one); }
    setMip(false);
    dabs(oneSet, 0, 1, 0);
  }

  function show(view, penT, wet) {
    const u = P.show.u; gl.useProgram(P.show.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
    bind(0, S.D[cur]); bind(1, S.A[cur]); bind(2, scene.pen);
    gl.uniform1i(u.uD, 0); gl.uniform1i(u.uA, 1); gl.uniform1i(u.uPen, 2);
    gl.uniform2f(u.uRes, canvas.width, canvas.height); gl.uniform2f(u.uSim, S.w, S.h); gl.uniform2f(u.uPenT, penT[0], penT[1]);
    gl.uniform3f(u.uView, view.x, view.y, view.z); gl.uniform1f(u.uHs, S.Hs); gl.uniform1f(u.uEnc, ENC);
    gl.uniform1f(u.uWet, wet ? 1 : 0); gl.uniform1f(u.uMag, view.z / S.w); gl.uniform1f(u.uTape, scene.u.tape);
    full();
  }

  return {
    gl, canFloat, maxTex, benchmark, allocSim, clearSim, setScene, addDabs, stepOnce, settle, wash, dabs, touch, show, setMip,
    get sim() { return S; },
  };
}
