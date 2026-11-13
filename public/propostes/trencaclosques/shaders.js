// GLSL for the table, the cardboard pieces, the assembled board / box lid, props and the "alive" picture.

const COMMON = /* glsl */ `#version 300 es
precision highp float;
uniform vec2 uView;      // viewport (device px)
uniform vec2 uCam;       // world point at the screen centre
uniform float uZoom;     // device px per world unit
uniform vec3 uLamp;      // lamp pool centre (world) + radius
float hash1(float n) { return fract(sin(n) * 43758.5453123); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), u.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), u.x), u.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 7.1; a *= 0.5; } return s / 0.9375; }
// warm pool of light from the lamp, dimmer and cooler towards the edges of the table
vec3 lampLight(vec2 w) {
  float d = length(w - uLamp.xy) / uLamp.z;
  float k = exp(-d * d * 1.25);
  return mix(vec3(0.58, 0.50, 0.46), vec3(1.0, 0.95, 0.86), k);
}
`;

const PICTURE = /* glsl */ `
uniform sampler2D uPic, uClouds, uAux;
uniform float uAnimT;      // advances only once the puzzle is complete
uniform float uAlive;      // 0..1
uniform float uCloudShift;
uniform vec4 uFlocks[24];
uniform int uNFlocks;
const vec2 PIC = vec2(2048.0, 1536.0);
const float CBAND = 720.0;
vec3 sheep(vec2 px, vec3 c) {
  float aa = max(fwidth(px.x), 0.35);
  for (int f = 0; f < 24; f++) {
    if (f >= uNFlocks) break;
    vec4 fl = uFlocks[f];
    float s = fl.z;
    vec2 d0 = px - fl.xy;
    if (dot(d0, d0) > s * s * 400.0) continue;
    float cow = step(100.0, fl.w);
    int n = int(mod(fl.w, 100.0));
    for (int i = 0; i < 16; i++) {
      if (i >= n) break;
      float fi = float(i) * 1.37 + float(f) * 17.3;
      vec2 h = vec2(hash1(fi * 1.7), hash1(fi * 3.1)) - 0.5;
      float t = uAnimT * (0.18 + 0.12 * hash1(fi * 5.3)) + fi * 2.0;
      vec2 wander = vec2(sin(t) + 0.5 * sin(t * 2.3), 0.5 * cos(t * 0.8)) * s * 2.2;
      float dir = cos(t) * (1.0 + 0.5 * cos(t * 2.3) * 2.3) >= 0.0 ? 1.0 : -1.0;
      if (uAlive < 0.01) dir = h.x > 0.0 ? 1.0 : -1.0;
      vec2 p = fl.xy + h * vec2(14.0, 6.0) * s + wander;
      vec2 rb = (cow > 0.5 ? vec2(1.7, 1.0) : vec2(1.2, 0.85)) * s * 0.9;
      vec2 q = px - p;
      // shadow (to the north-east like the painted trees)
      vec2 qs = (q - vec2(rb.x * 0.6, -rb.y * 0.15)) / (rb * vec2(1.1, 0.7));
      c = mix(c, c * vec3(0.62, 0.66, 0.92), (1.0 - smoothstep(1.0 - aa / rb.y, 1.0, length(qs))) * 0.55);
      vec2 qb = q / rb;
      float body = 1.0 - smoothstep(1.0 - aa / rb.y, 1.0, length(qb));
      vec3 wool = cow > 0.5 ? mix(vec3(0.55, 0.36, 0.25), vec3(0.98, 0.95, 0.9), step(0.5, hash1(fi * 9.1))) : vec3(1.0, 0.99, 0.95);
      wool = mix(wool * vec3(0.75, 0.76, 0.95), wool, smoothstep(0.35, -0.35, qb.y));
      c = mix(c, wool, body);
      vec2 qh = (q - vec2(dir * rb.x * 0.95, -rb.y * 0.25)) / (rb.y * 0.55);
      float head = 1.0 - smoothstep(1.0 - aa / (rb.y * 0.55), 1.0, length(qh));
      c = mix(c, cow > 0.5 ? vec3(0.32, 0.22, 0.18) : vec3(0.22, 0.2, 0.26), head);
    }
  }
  return c;
}
vec3 picture(vec2 px) {
  vec2 uv = px / PIC;
  vec3 c = texture(uPic, uv).rgb;
  // printed on glossy card: a touch more saturation and depth than the raw painting
  c = mix(vec3(dot(c, vec3(0.3, 0.55, 0.15))), c, 1.12) * 0.98;
  vec4 ax = texture(uAux, uv);
  if (px.y < CBAND) {
    vec4 cl = texture(uClouds, vec2(uv.x - uCloudShift, px.y / CBAND));
    float m = ax.r * (1.0 - ax.b);
    c = c * (1.0 - cl.a * m) + cl.rgb * m;
  }
  if (uAlive > 0.001) {
    float land = 1.0 - ax.r;
    // drifting cloud shadows over the land
    float cs = smoothstep(0.58, 0.72, fbm(px / 230.0 + vec2(uAnimT * 0.035, uAnimT * 0.01)));
    c = mix(c, c * vec3(0.78, 0.82, 0.98), cs * land * uAlive * 0.75 * step(px.y, 1530.0) * (1.0 - ax.b));
    // the river and lakes sparkle
    if (ax.g > 0.04) {
      float s = vnoise(px * 0.45 + vec2(uAnimT * 2.1, -uAnimT * 1.3)) * vnoise(px * 0.21 - vec2(uAnimT * 0.9, uAnimT * 1.7));
      c += ax.g * pow(smoothstep(0.42, 0.85, s), 2.0) * vec3(1.0, 0.98, 0.86) * 1.3 * uAlive;
    }
  }
  return sheep(px, c);
}
`;

export const TABLE_VS = `#version 300 es
in vec2 aPos; out vec2 vNdc;
void main() { vNdc = aPos; gl_Position = vec4(aPos, 0.0, 1.0); }`;

export const TABLE_FS = COMMON + /* glsl */ `
in vec2 vNdc; out vec4 o;
uniform vec4 uBoard;   // backing board rect (x0,y0,x1,y1) world
uniform float uBoardA; // backing board visibility
float sdBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
void main() {
  vec2 w = uCam + vec2(vNdc.x, -vNdc.y) * uView * 0.5 / uZoom;
  // warm wood: planks along x with grain, knots, and slightly different tones
  float plankH = 330.0;
  float row = floor(w.y / plankH);
  float off = hash1(row * 7.3) * 2000.0;
  float px = w.x + off;
  float seg = floor(px / 2400.0);
  float tone = hash1(row * 3.1 + seg * 11.7);
  vec2 gp = vec2(px * 0.0016, (w.y - row * plankH) * 0.02 + row * 3.7);
  float grain = fbm(vec2(gp.x * 0.6, gp.y * 0.35 + fbm(gp * 0.7) * 1.8));
  float rings = sin((gp.y + fbm(gp * vec2(0.5, 0.25)) * 4.0) * 6.2832 * 1.4);
  float fine = vnoise(vec2(px * 0.08, w.y * 0.9));
  vec3 woodA = vec3(0.70, 0.45, 0.26), woodB = vec3(0.56, 0.33, 0.18), woodC = vec3(0.80, 0.55, 0.33);
  vec3 col = mix(woodB, woodA, grain);
  col = mix(col, woodC, smoothstep(0.55, 1.0, rings) * 0.35);
  col *= 0.9 + tone * 0.18 + (fine - 0.5) * 0.06;
  // plank seams
  float sy = abs(w.y - row * plankH); sy = min(sy, plankH - sy);
  float sx = abs(mod(px, 2400.0)); sx = min(sx, 2400.0 - sx);
  float seam = 1.0 - smoothstep(0.0, 5.0, min(sy, sx));
  col = mix(col, vec3(0.24, 0.13, 0.08), seam * 0.75);
  // varnish sheen near the lamp
  float sheen = exp(-pow(length(w - uLamp.xy - vec2(220.0, 160.0)) / (uLamp.z * 0.55), 2.0));
  col += vec3(0.16, 0.11, 0.06) * sheen * (0.6 + 0.4 * grain);
  // kraft backing board under the puzzle
  vec2 bc = (uBoard.xy + uBoard.zw) * 0.5, bh = (uBoard.zw - uBoard.xy) * 0.5;
  float d = sdBox(w - bc, bh, 10.0);
  float ds = sdBox(w - bc - vec2(16.0, 22.0), bh, 10.0);
  col *= 1.0 - (1.0 - smoothstep(-10.0, 50.0, ds)) * 0.35 * uBoardA;
  float kraftN = fbm(w * 0.05) * 0.6 + vnoise(w * 0.6) * 0.4;
  vec3 kraft = mix(vec3(0.74, 0.60, 0.43), vec3(0.82, 0.69, 0.52), kraftN);
  kraft *= 1.0 - (1.0 - smoothstep(-60.0, 0.0, d)) * 0.0 + smoothstep(-30.0, 0.0, d) * 0.08;
  col = mix(col, kraft, (1.0 - smoothstep(-1.0, 1.0, d)) * uBoardA);
  col *= lampLight(w);
  // vignette
  vec2 sv = vNdc * vec2(uView.x / uView.y, 1.0);
  col *= 1.0 - 0.22 * smoothstep(0.6, 1.6, length(sv));
  o = vec4(col, 1.0);
}`;

// ---------- pieces (instanced) ----------
export const PIECE_VS = `#version 300 es
precision highp float;
uniform vec2 uView; uniform vec2 uCam; uniform float uZoom;
uniform vec2 uCell;        // cell size (world)
uniform float uShadow;     // 1 for the shadow pass
in vec2 aQ;                // quad corner -1..1
in vec4 aA;                // pos.xy, rot, lift
in vec4 aB;                // atlas cell (col,row), home.xy is computed from it
in vec4 aC;                // scale, tilt.xy, alpha
out vec2 vLocal; out vec2 vWorld; flat out vec4 vA; flat out vec4 vB; flat out vec4 vC;
void main() {
  float lift = aA.w;
  float sc = aC.x * (1.0 + 0.045 * lift);
  vec2 local = aQ * uCell * 0.5 * (uShadow > 0.5 ? 1.25 : 1.0);
  float c = cos(aA.z), s = sin(aA.z);
  vec2 rl = vec2(c * local.x - s * local.y, s * local.x + c * local.y) * sc;
  vec2 w = aA.xy + rl;
  vLocal = local; vWorld = w; vA = aA; vB = aB; vC = aC;
  vec2 ndc = (w - uCam) * uZoom / (uView * 0.5);
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}`;

export const PIECE_FS = COMMON + PICTURE + /* glsl */ `
uniform sampler2D uSdf;
uniform vec2 uAtlasCells;  // cols, rows of the atlas
uniform vec2 uCell;
uniform vec2 uPieceSize;
uniform float uRange;      // world units encoded on each side of the sdf
uniform float uShadow;
uniform float uThick;      // cardboard thickness (world)
in vec2 vLocal; in vec2 vWorld; flat in vec4 vA; flat in vec4 vB; flat in vec4 vC;
out vec4 o;
float sdf(vec2 local) {
  vec2 t = clamp(local / uCell + 0.5, 0.002, 0.998);
  vec2 uv = (vB.xy + t) / uAtlasCells;
  return (texture(uSdf, uv).r - 0.5) * 2.0 * uRange;
}
vec2 rotInv(vec2 v) { float c = cos(vA.z), s = sin(vA.z); return vec2(c * v.x + s * v.y, -s * v.x + c * v.y); }
void main() {
  float lift = vA.w;
  float alpha = vC.w;
  vec3 L = lampLight(vWorld);
  if (uShadow > 0.5) {
    // soft drop shadow away from the lamp; lifted pieces cast a bigger, softer, further shadow
    vec2 off = rotInv(vec2(10.0, 15.0) * (1.0 + lift * 5.0)) ;
    float blur = 5.0 + lift * 26.0;
    float d = sdf(vLocal - off);
    float sh = 1.0 - smoothstep(-blur, blur, d);
    float contact = 1.0 - smoothstep(-1.5, 4.0, sdf(vLocal - rotInv(vec2(2.0, 3.0))));
    float a = (sh * (0.42 + lift * 0.1) + contact * 0.35 * (1.0 - lift)) * alpha;
    o = vec4(vec3(0.10, 0.04, 0.03) * a * 0.85, a * 0.85);
    return;
  }
  float d = sdf(vLocal);
  float aa = max(fwidth(d), 0.001) * 0.75;
  // cardboard side wall seen from slightly south: the body swept downwards (screen +y) by the thickness
  vec2 down = rotInv(vec2(0.0, uThick * (1.0 + lift * 0.35)));
  float ds = min(min(sdf(vLocal - down * 0.34), sdf(vLocal - down * 0.67)), sdf(vLocal - down));
  float shape = min(d, ds);
  float cover = 1.0 - smoothstep(-aa, aa, shape);
  if (cover <= 0.0) discard;
  // side colour: grey-blue board, darker towards the bottom, a pale print layer on top
  vec2 gw = rotInv(vec2(0.0, 1.0));
  float sideK = clamp((ds + uThick) / max(uThick, 1.0), 0.0, 1.0);
  vec3 side = mix(vec3(0.56, 0.60, 0.70), vec3(0.37, 0.40, 0.52), smoothstep(0.0, 1.0, -d / uThick));
  side *= 0.9 + 0.2 * vnoise(vWorld * 0.9);
  side = mix(side, vec3(0.93, 0.92, 0.88), (1.0 - smoothstep(0.0, uThick * 0.18, d)) * 0.7);
  // top surface: the printed picture
  vec2 px = (vB.zw) + vLocal;
  vec3 top = picture(px);
  // bevel: the die-cut edge is rounded; light from the lamp (upper-left, above)
  float bw = uPieceSize.x * 0.03 + 2.0;
  float hb = clamp(-d / bw, 0.0, 1.0);
  vec2 e = vec2(1.0, 0.0);
  vec2 grad = normalize(vec2(sdf(vLocal + e.xy) - sdf(vLocal - e.xy), sdf(vLocal + e.yx) - sdf(vLocal - e.yx)) + 1e-5);
  // grad is in local space; rotate to world
  float cr = cos(vA.z), sr = sin(vA.z);
  vec2 gwld = vec2(cr * grad.x - sr * grad.y, sr * grad.x + cr * grad.y);
  float slope = (1.0 - hb) * (1.0 - hb) * 1.25;
  vec3 N = normalize(vec3(gwld * slope, 1.0) + vec3(vC.yz, 0.0));
  // subtle linen emboss of the print, fading out when zoomed far out
  float linenFade = 1.0 - smoothstep(0.6, 1.4, fwidth(vWorld.x));
  vec2 lw = vLocal * 1.7;
  N.xy += vec2(sin(lw.x * 3.1) * 0.5 + (vnoise(lw * 1.3) - 0.5), sin(lw.y * 3.1) * 0.5 + (vnoise(lw.yx * 1.3) - 0.5)) * 0.035 * linenFade;
  N = normalize(N);
  vec3 Ld = normalize(vec3(-0.45, -0.55, 0.75));
  float diff = dot(N, Ld) / Ld.z;
  top *= mix(0.7, 1.0, clamp(diff, 0.0, 1.0)) + max(diff - 1.0, 0.0) * 0.45;
  // glossy print: soft reflection of the lamp + crisp highlight on the bevel rim
  vec3 H = normalize(Ld + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(N, H), 0.0), 60.0) * (1.0 - hb) * 0.5;
  float sheen = exp(-pow(length(vWorld - uLamp.xy - vec2(260.0, 200.0)) / (uLamp.z * 0.32), 2.0)) * 0.06;
  sheen *= 1.0 + lift * 0.8;
  top = top * L + vec3(1.0, 0.95, 0.85) * (spec + sheen);
  // the cut line itself is a hair darker (crushed fibres)
  top *= 1.0 - (1.0 - smoothstep(0.0, 1.6, -d)) * 0.25;
  vec3 col = mix(side * L, top, 1.0 - smoothstep(-aa, aa, d));
  float a = cover * alpha;
  o = vec4(col * a, a);
}`;

// ---------- assembled board (crossfade when complete) & box lid ----------
export const RECT_VS = `#version 300 es
precision highp float;
uniform vec2 uView; uniform vec2 uCam; uniform float uZoom;
uniform vec4 uRect;   // centre.xy, half.xy (world)
uniform vec2 uRot;    // rot, lift
uniform float uPad;   // extra quad size for shadows
in vec2 aQ; out vec2 vLocal; out vec2 vWorld;
void main() {
  vec2 local = aQ * (uRect.zw + uPad);
  float c = cos(uRot.x), s = sin(uRot.x);
  float sc = 1.0 + 0.03 * uRot.y;
  vec2 w = uRect.xy + vec2(c * local.x - s * local.y, s * local.x + c * local.y) * sc;
  vLocal = local; vWorld = w;
  vec2 ndc = (w - uCam) * uZoom / (uView * 0.5);
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}`;

export const RECT_FS = COMMON + PICTURE + /* glsl */ `
uniform vec4 uRect; uniform vec2 uRot; uniform float uAlpha; uniform float uThick;
uniform float uLid;       // 1 = box lid (printed border + deeper rim)
uniform float uShadowA;
in vec2 vLocal; in vec2 vWorld; out vec4 o;
float sdBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
vec2 rotInv(vec2 v) { float c = cos(uRot.x), s = sin(uRot.x); return vec2(c * v.x + s * v.y, -s * v.x + c * v.y); }
void main() {
  float lift = uRot.y;
  vec2 hs = uRect.zw;
  float rad = uLid > 0.5 ? hs.x * 0.012 : 3.0;
  float d = sdBox(vLocal, hs, rad);
  vec3 L = lampLight(vWorld);
  // shadow
  vec2 off = rotInv(vec2(12.0, 18.0) * (1.0 + lift * 4.0) * (uLid > 0.5 ? 1.6 : 1.0));
  float blur = (uLid > 0.5 ? 16.0 : 6.0) + lift * 40.0;
  float sh = (1.0 - smoothstep(-blur, blur, sdBox(vLocal - off, hs, rad))) * (0.45 - lift * 0.08) * uShadowA;
  vec2 down = rotInv(vec2(0.0, uThick));
  float ds = min(sdBox(vLocal - down * 0.5, hs, rad), sdBox(vLocal - down, hs, rad));
  float aa = max(fwidth(d), 0.001) * 0.75;
  float shape = min(d, ds);
  float cover = 1.0 - smoothstep(-aa, aa, shape);
  vec3 side = uLid > 0.5 ? mix(vec3(0.20, 0.40, 0.31), vec3(0.13, 0.27, 0.21), smoothstep(0.0, 1.0, -d / uThick))
                         : mix(vec3(0.56, 0.60, 0.70), vec3(0.37, 0.40, 0.52), smoothstep(0.0, 1.0, -d / uThick));
  if (uLid > 0.5) side = mix(side, vec3(0.84, 0.68, 0.33), (1.0 - smoothstep(0.0, 2.5, abs(d + uThick * 0.55))) * 0.8);
  vec3 top;
  if (uLid > 0.5) {
    // printed box lid: green border with a gold line, the picture inset
    float bwid = hs.x * 0.05;
    vec2 inner = hs - bwid;
    vec2 pq = vLocal / inner;
    float di = sdBox(vLocal, inner, 1.0);
    vec3 border = vec3(0.18, 0.36, 0.28) * (0.92 + 0.12 * vnoise(vLocal * 0.2));
    border = mix(border, vec3(0.86, 0.70, 0.36), 1.0 - smoothstep(0.6, 1.8, abs(di - bwid * 0.45)));
    vec3 pic = picture((pq * 0.5 + 0.5) * PIC);
    top = mix(pic, border, smoothstep(-1.0, 1.0, di));
  } else {
    top = picture((vLocal / hs * 0.5 + 0.5) * PIC);
  }
  // rounded rim
  float bwid2 = 4.0 + hs.x * 0.004;
  float hb = clamp(-d / bwid2, 0.0, 1.0);
  vec2 gq = abs(vLocal) - hs;
  vec2 gl = gq.x > gq.y ? vec2(sign(vLocal.x), 0.0) : vec2(0.0, sign(vLocal.y));
  float cr = cos(uRot.x), sr = sin(uRot.x);
  vec2 gw = vec2(cr * gl.x - sr * gl.y, sr * gl.x + cr * gl.y);
  vec3 N = normalize(vec3(gw * (1.0 - hb) * (1.0 - hb) * 1.2, 1.0));
  vec3 Ld = normalize(vec3(-0.45, -0.55, 0.75));
  float diff = dot(N, Ld) / Ld.z;
  top *= mix(0.72, 1.0, clamp(diff, 0.0, 1.3)) + max(diff - 1.0, 0.0) * 0.6;
  float sheen = exp(-pow(length(vWorld - uLamp.xy - vec2(260.0, 200.0)) / (uLamp.z * 0.42), 2.0)) * (uLid > 0.5 ? 0.12 : 0.085);
  top = top * L + vec3(1.0, 0.95, 0.85) * sheen;
  vec3 col = mix(side * L, top, 1.0 - smoothstep(-aa, aa, d));
  float a = cover * uAlpha;
  float sa = sh * (1.0 - cover) * uAlpha;
  o = vec4(col * a, a + sa);
}`;

// ---------- props (sprites with baked soft shadows, premultiplied) ----------
export const PROP_VS = `#version 300 es
precision highp float;
uniform vec2 uView; uniform vec2 uCam; uniform float uZoom;
uniform vec4 uRect; uniform float uRotP; uniform vec4 uUV;
in vec2 aQ; out vec2 vUV; out vec2 vWorld;
void main() {
  vec2 local = aQ * uRect.zw;
  float c = cos(uRotP), s = sin(uRotP);
  vec2 w = uRect.xy + vec2(c * local.x - s * local.y, s * local.x + c * local.y);
  vUV = mix(uUV.xy, uUV.zw, aQ * 0.5 + 0.5); vWorld = w;
  vec2 ndc = (w - uCam) * uZoom / (uView * 0.5);
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}`;
export const PROP_FS = COMMON + /* glsl */ `
uniform sampler2D uTex; uniform float uAlpha;
in vec2 vUV; in vec2 vWorld; out vec4 o;
void main() { vec4 t = texture(uTex, vUV); vec3 L = lampLight(vWorld); o = vec4(t.rgb * L, t.a) * uAlpha; }`;
