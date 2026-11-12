// GLSL for the embroidery: the cloth (linen, frame, wall), the thread, the
// far-away picture of the whole piece, and the little woven tag.

export const NPAL = 40;

// ---------------------------------------------------------------- cloth
export const BG_VS = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1.,-1.), vec2(3.,-1.), vec2(-1.,3.));
void main(){ gl_Position = vec4(P[gl_VertexID], 0., 1.); }`;

export const BG_FS = `#version 300 es
precision highp float;
uniform vec2 uRes, uOff, uSize, uTilt;
uniform float uPpc;
uniform sampler2D uNoise;
out vec4 o;
const float MG = 4.0, FW = 7.0, PI = 3.14159265;
float nz(vec2 p, float s){ return texture(uNoise, p / (256. * s)).r; }

vec3 linen(vec2 p, float px){
  vec2 g = p * 2.0;                      // two linen threads to a cell
  float fw = px * 2.0;                   // threads per pixel
  // slubs: every thread is a little thicker or thinner, darker or lighter, along its length
  float sH = texture(uNoise, vec2(p.x * 0.004, g.y / 256.)).g;
  float sV = texture(uNoise, vec2(g.x / 256., p.y * 0.004)).b;
  float streak = sH + sV - 1.0;
  vec2 id = floor(g), f = fract(g);
  float warp = mod(id.x + id.y, 2.0);
  float ac = mix(f.y, f.x, warp), al = mix(f.x, f.y, warp);
  float prof = sin(ac * PI), arc = sin(al * PI);
  float h = pow(prof, 0.6) * (0.45 + 0.55 * arc);
  float fib = texture(uNoise, vec2(ac * 0.35 + id.x * 0.173 + id.y * 0.311, al * 0.05 + (id.x - id.y) * 0.07)).a;
  float weave = 0.74 + 0.33 * h + 0.07 * (fib - 0.5) + 0.03 * warp;
  float detail = 1.0 - smoothstep(0.2, 0.62, fw);
  float shade = mix(0.93, weave, detail);
  shade *= 1.0 + (0.085 - 0.03 * detail) * streak;
  // the cloth is never perfectly flat: slow folds, which shift a little as it is moved
  vec2 q = p + uTilt * 9.0;
  shade *= 1.0 + 0.07 * (nz(q, 70.) - 0.5) + 0.045 * (nz(q.yx + 31., 27.) - 0.5);
  vec3 c = vec3(0.866, 0.812, 0.706) * shade;
  c = mix(c, c * vec3(1.03, 1.0, 0.95), nz(p, 45.));
  return c;
}

void main(){
  vec2 fc = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 p = (fc - uOff) / uPpc;
  float px = 1.0 / uPpc;
  vec2 c = uSize * 0.5, q = abs(p - c) - (c + MG);
  float d = max(q.x, q.y);
  vec3 col;
  if (d < 0.0) {
    col = linen(p, px);
    // the frame keeps the light off the edge of the cloth
    float dt = p.y + MG, dl = p.x + MG, db = uSize.y + MG - p.y, dr = uSize.x + MG - p.x;
    col *= 1.0 - 0.34 * exp(-dt / 2.2) - 0.28 * exp(-dl / 2.2) - 0.1 * exp(-db / 1.2) - 0.1 * exp(-dr / 1.2);
  } else if (d < FW) {
    bool hz = q.y > q.x;
    float t = d / FW;
    vec2 gp = hz ? vec2(p.x, p.y * 14.) : vec2(p.y, p.x * 14.);
    float gr = nz(gp + 13., 3.0) * 0.6 + nz(gp * vec2(1., 2.7), 1.1) * 0.4;
    vec3 wood = mix(vec3(0.36, 0.22, 0.12), vec3(0.56, 0.37, 0.21), gr);
    vec2 outw = hz ? vec2(0., sign(p.y - c.y)) : vec2(sign(p.x - c.x), 0.);
    float slope = t < 0.22 ? -1.0 : t > 0.8 ? 1.0 : (t < 0.3 ? 0.6 : 0.0);
    float lit = dot(outw * slope, normalize(vec2(-0.55, -0.83)));
    wood *= 1.0 + 0.42 * lit + 0.1 * (1. - abs(t - 0.55) * 2.);
    wood *= 1.0 - 0.35 * smoothstep(0.16, 0.0, abs(q.x - q.y) - px);   // mitre joint
    wood *= 0.9 + 0.1 * smoothstep(0.0, 0.06, abs(t - 0.26));           // a fine groove
    col = wood;
  } else {
    // whitewashed wall, with the frame's shadow
    vec2 q2 = abs(p - vec2(1.6, 2.6) - c) - (c + MG + FW);
    float sd = length(max(q2, 0.)) + min(max(q2.x, q2.y), 0.);
    float sh = 1.0 - smoothstep(-1.5, 4.5, sd);
    col = vec3(0.925, 0.895, 0.835) * (1.0 + 0.035 * (nz(p, 11.) - 0.5) + 0.03 * (nz(p, 90.) - 0.5));
    col *= 1.0 - 0.36 * sh;
    col *= 1.0 - 0.1 * smoothstep(0., 1., (fc.y / uRes.y - 0.5) * 0.6 + length(fc / uRes - 0.5) * 0.6);
  }
  o = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------- thread
export const ST_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 aSeg;
layout(location=2) in vec4 aPar;
uniform mat2 uM;
uniform vec2 uO, uRes, uLight, uTilt;
uniform float uPx, uFat;
uniform vec3 uPal[${NPAL}];
out vec2 vUV;
flat out vec4 vInfo;
flat out vec3 vCol;
flat out vec4 vLs;
void main(){
  vec2 a = aSeg.xy, b = aSeg.zw, dd = b - a;
  float L = length(dd);
  vec2 t = L > 1e-4 ? dd / L : vec2(1., 0.), n = vec2(-t.y, t.x);
  float r = max(aPar.x / 400. * uFat, uPx * 0.55);
  float ext = r * 2.1 + 1.5 * uPx;
  vec2 uv = vec2((aCorner.x * 0.5 + 0.5) * L + aCorner.x * ext, aCorner.y * ext);
  vec2 px = uM * (a + t * uv.x + n * uv.y) + uO;
  gl_Position = vec4(px.x / uRes.x * 2. - 1., 1. - px.y / uRes.y * 2., 0., 1.);
  vUV = uv;
  float seed = aPar.w / 255.;
  vInfo = vec4(L, r, aPar.z, seed);
  vCol = uPal[int(aPar.y + 0.5)] * (0.95 + 0.1 * seed);
  vLs = vec4(dot(uLight, t), dot(uLight, n), dot(uTilt, t), dot(uTilt, n));
}`;

export const ST_FS = `#version 300 es
precision highp float;
in vec2 vUV;
flat in vec4 vInfo;
flat in vec3 vCol;
flat in vec4 vLs;
uniform float uPx, uAlpha;
uniform sampler2D uNoise;
out vec4 o;
const float PI = 3.14159265;
void main(){
  float L = vInfo.x, r = vInfo.y, kind = vInfo.z, seed = vInfo.w;
  vec3 Ld = normalize(vec3(vLs.xy * 0.66, 0.75));
  vec3 Hh = normalize(Ld + normalize(vec3(vLs.zw * 0.55, 1.0)));
  float aa = uPx * 0.75;
  vec3 col; float cover, shadow;
  if (kind > 1.5) {
    // French knot: the thread wound round the needle, a little dome that stands proud
    vec2 q = vUV / r; float rad = length(q);
    cover = smoothstep(1.0 + aa / r, 1.0 - aa / r, rad);
    float ang = atan(q.y, q.x);
    float fs = fract(rad * 2.1 - ang / (2. * PI) + seed * 7.);
    float bump = sin(fs * PI);
    float hz = sqrt(max(0.0, 1.0 - rad * rad * 0.9));
    vec2 rd = rad > 1e-3 ? q / rad : vec2(0.);
    vec3 N = normalize(vec3(rd * (rad * 0.95 + 0.45 * cos(fs * PI) * hz), hz + 0.15));
    float diff = max(0.0, dot(N, Ld));
    vec3 T = vec3(-rd.y, rd.x, 0.);
    float tt = dot(T, Hh);
    float sp = pow(max(0.0, 1.0 - tt * tt), 22.) * 0.2 * hz;
    col = vCol * (0.6 + 0.7 * diff) * (0.6 + 0.4 * pow(bump, 0.55)) * (0.72 + 0.5 * texture(uNoise, vec2((floor(rad * 2.1 - ang / (2. * PI) + seed * 7.) * 11. + fs * 6.) / 256., ang * 2.5 / 256. + seed)).g) + sp;
    shadow = smoothstep(1.55, 0.5, length(vUV + vLs.xy * r * 0.8) / r) * 0.5;
  } else {
    float u = vUV.x, v = vUV.y, e = min(u, L - u);
    float wool = step(0.5, kind);
    float nzA = texture(uNoise, vec2((u / r * 0.45 + seed * 251.) / 256., seed)).r;
    float rr = r * (0.7 + 0.3 * smoothstep(-r * 0.7, r * 1.6, e)) * (1.0 + (0.06 + 0.12 * wool) * (nzA - 0.5));
    float d = length(vec2(u - clamp(u, 0., L), v));
    cover = smoothstep(rr + aa, rr - aa, d);
    float x = clamp(v / rr, -1., 1.), hz = sqrt(1.0 - x * x);
    // stranded cotton: two strands lie side by side (wool is one fat strand), wandering a little
    float ns = mix(2.0, 1.0, wool);
    float xw = clamp(x + (1.0 - wool) * 0.1 * sin(u / r * 0.55 + seed * 40.), -0.999, 0.999);
    float sx = (xw * 0.5 + 0.5) * ns, si = floor(sx), xs = fract(sx) * 2.0 - 1.0;
    float ths = asin(xs), hs = cos(ths);
    // each strand is two plies twisted round each other: helical ridges
    float np = 2.0, pitch = r * mix(5.2, 6.5, wool);
    float s = np * (ths / (2. * PI) + u / pitch) + si * 0.41 + seed * 5.;
    float fs = fract(s), bump = sin(fs * PI);
    float ta = mix(0.42, 0.62, wool);
    vec3 T = normalize(vec3(cos(ta), -sin(ta) * hs, sin(ta) * xs));
    vec3 Nc = normalize(vec3(0., x * 0.55 + xs * 0.6, hz * 0.55 + hs * 0.55));
    vec3 B = cross(Nc, T);
    float dive = (1.0 - smoothstep(0., r * 1.8, e)) * sign(u - L * 0.5);
    vec3 N = normalize(Nc + B * 0.55 * cos(fs * PI) + vec3(0.55 * dive, 0., 0.));
    float diff = max(0.0, dot(N, Ld));
    // fibres: fine streaks that follow the twist, and a little fuzz across them
    float fib = texture(uNoise, vec2((si * 37. + floor(s) * 13. + fs * mix(7., 5., wool)) / 256., u / r * 0.22 / 256. + seed)).g;
    float fib2 = texture(uNoise, vec2((floor(s) * 5. + fs * 2.) / 256., u / r * 0.07 / 256. + seed * 0.7)).a;
    float fuzz = texture(uNoise, vec2(u / r * 3.1 / 256., (x * 4. + seed * 200.) / 256.)).b;
    float tt = dot(T, Hh);
    float sp = pow(max(0.0, 1.0 - tt * tt), mix(22., 8., wool)) * mix(0.22, 0.05, wool) * hs * hz;
    float groove = (0.5 + 0.5 * pow(bump, 0.45)) * (0.5 + 0.5 * pow(hs, 0.55));
    float lum = (0.7 + 0.6 * diff) * mix(1.0, groove, 0.78) * (0.68 + 0.44 * fib + 0.14 * fib2 + 0.1 * fuzz);
    col = vCol * lum + sp * mix(vec3(1.), vCol, 0.4) * (0.5 + fib);
    col *= 0.62 + 0.38 * smoothstep(-r * 0.5, r * 1.3, e);
    vec2 so = vec2(u, v) + vLs.xy * r * 0.75;
    float ds = length(vec2(so.x - clamp(so.x, 0., L), so.y));
    shadow = smoothstep(rr * 1.75, rr * 0.4, ds) * 0.36;
  }
  shadow *= 1.0 - cover;
  o = vec4(col * cover + vec3(0.13, 0.085, 0.06) * shadow, cover + shadow) * uAlpha;
}`;

// ---------------------------------------------------------------- the whole piece from afar
export const MIP_VS = `#version 300 es
precision highp float;
uniform vec2 uRes, uOff, uSize;
uniform float uPpc;
out vec2 vT;
void main(){
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 px = c * uSize * uPpc + uOff;
  vT = vec2(c.x, 1. - c.y);
  gl_Position = vec4(px.x / uRes.x * 2. - 1., 1. - px.y / uRes.y * 2., 0., 1.);
}`;
export const MIP_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform float uAlpha;
in vec2 vT;
out vec4 o;
void main(){ o = texture(uTex, vT) * uAlpha; }`;

// ---------------------------------------------------------------- the woven tag
export const TAG_VS = `#version 300 es
precision highp float;
uniform mat2 uM;
uniform vec2 uO, uRes, uC, uH;
out vec2 vP;
void main(){
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vP = c * (uH + 3.0);
  vec2 px = uM * (uC + vP) + uO;
  gl_Position = vec4(px.x / uRes.x * 2. - 1., 1. - px.y / uRes.y * 2., 0., 1.);
}`;
export const TAG_FS = `#version 300 es
precision highp float;
uniform vec2 uH;
uniform float uPx, uAlpha;
uniform sampler2D uNoise;
in vec2 vP;
out vec4 o;
float box(vec2 p, vec2 h){
  h.x -= 0.5 * abs(fract(p.y / 1.5 + 0.25) * 2. - 1.);   // pinked ends
  vec2 q = abs(p) - h + 0.25;
  return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - 0.25;
}
void main(){
  float d = box(vP, uH), aa = uPx;
  float cover = smoothstep(aa, -aa, d);
  float sh = (1. - smoothstep(-0.6, 1.9, box(vP - vec2(0.5, 0.8), uH))) * 0.42;
  float rib = sin(vP.y * 6.2831 * 1.6), wale = sin(vP.x * 6.2831 * 3.2);
  float fine = 1. - smoothstep(0.08, 0.3, uPx);
  float n = texture(uNoise, vP * vec2(0.012, 0.15)).r;
  vec3 c = vec3(0.972, 0.945, 0.872) * (0.94 + 0.045 * rib * fine + 0.02 * wale * fine + 0.05 * (n - 0.5));
  c *= 0.9 + 0.1 * smoothstep(0., 0.9, -d);          // selvedge
  c *= 1.0 - 0.1 * smoothstep(0.3, 1., abs(vP.y) / uH.y) ;
  o = vec4(c * cover + vec3(0.1, 0.07, 0.05) * sh * (1. - cover), cover + sh * (1. - cover)) * uAlpha;
}`;

// ---------------------------------------------------------------- daylight from a window, laid over everything
export const SUN_FS = `#version 300 es
precision highp float;
uniform vec2 uRes, uOff, uSize, uTilt;
uniform float uPpc;
out vec4 o;
float pane(vec2 q, vec2 c, vec2 h, float soft){ vec2 d = abs(q - c) - h; return 1.0 - smoothstep(-soft, soft, max(d.x, d.y)); }
void main(){
  vec2 fc = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 p = (fc - uOff) / uPpc - uSize * 0.5 + uTilt * 5.0;
  // the window's patch of sun falls across the wall at a slant
  vec2 q = vec2(p.x * 0.88 + p.y * 0.47, -p.x * 0.47 + p.y * 0.88) + vec2(30., 40.);
  float soft = 16.0, l = 0.0;
  for (int i = 0; i < 2; i++) for (int j = 0; j < 3; j++) l += pane(q, vec2(-74. + 148. * float(i), -170. + 170. * float(j)), vec2(66., 76.), soft);
  l = min(l, 1.0);
  vec3 c = mix(vec3(0.925, 0.93, 0.955), vec3(1.07, 1.045, 0.985), l);
  o = vec4(c, 1.0);
}`;
