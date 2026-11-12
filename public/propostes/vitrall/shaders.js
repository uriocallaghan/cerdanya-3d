// GLSL for the window: light transmitted through coloured glass, grisaille, leads, stone.

export const FULL_VS = `
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// shared: glass shading as a function of window position p (window px)
export const GLASS_GLSL = `
uniform sampler2D uLabel, uPieces, uTrace, uMatte, uStain, uWin;
uniform vec2 uSun; uniform vec3 uSunCol; uniform vec3 uAmb; uniform float uSunI; uniform float uWarm;
uniform vec2 uLight; uniform float uSel; uniform float uTime;

float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
}
float fbm3(vec2 p) { return 0.5 * vnoise(p) + 0.3 * vnoise(p * 2.07 + 17.1) + 0.2 * vnoise(p * 4.13 + 41.7); }

float lancet(vec2 p) {
  if (p.y >= SPRING) return max(max(-p.x, p.x - WW), p.y - WH);
  float dl = length(p - vec2(ARCH_R, SPRING)) - ARCH_R;
  float dr = length(p - vec2(WW - ARCH_R, SPRING)) - ARCH_R;
  return max(max(dl, dr), max(-p.x, p.x - WW));
}

// what lies behind the glass: bright sky, with the sun somewhere behind the window
vec3 backdrop(vec2 q) {
  vec3 sky = uAmb * (0.92 + 0.22 * q.y / WH);
  vec2 d = q - uSun;
  float r2 = dot(d, d);
  float core = exp(-r2 / (2.0 * 210.0 * 210.0));
  float wide = exp(-sqrt(r2) / 560.0);
  return sky + uSunCol * uSunI * (2.8 * core + 0.8 * wide);
}

struct Glass { vec3 rad; float kind; float vill; float type; };

// detail: 0..1, fades bubbles and fine streaks in when the glass is magnified
Glass glass(vec2 p, float detail) {
  Glass g; g.rad = vec3(0.0); g.kind = 0.0; g.vill = 0.0; g.type = 0.0;
  ivec2 ip = ivec2(clamp(floor(p), vec2(0.0), vec2(WW - 1.0, WH - 1.0)));
  vec4 L = texelFetch(uLabel, ip, 0);
  int id = int(L.r * 255.0 + 0.5) * 256 + int(L.g * 255.0 + 0.5);
  if (id == 0) return g;
  ivec2 pc = ivec2((id % 64) * 2, id / 64);
  vec4 A = texelFetch(uPieces, pc, 0), B = texelFetch(uPieces, pc + ivec2(1, 0), 0);
  int code = int(A.a * 255.0 + 0.5); int type = code / 32; int kind = code - type * 32;
  g.kind = float(kind); g.type = float(type); g.vill = floor(B.b * 255.0 + 0.5);
  vec3 base = pow(A.rgb, vec3(2.2));
  float ang = B.r * 3.14159265; float seed = B.g * 255.0;
  vec2 dir = vec2(cos(ang), sin(ang));
  vec2 uv = vec2(dot(p, dir), dot(p, vec2(-dir.y, dir.x))) + vec2(seed * 7.31, seed * 3.17);

  // ---- thickness / density of this sheet of glass
  float th = 1.0 + (hash12(vec2(seed, 3.1)) - 0.5) * 0.18;
  float st = 0.0;
  vec2 wob = vec2(0.0);
  if (type == 0) {            // streaky cathedral
    st = fbm3(uv * vec2(0.010, 0.16));
    th += (st - 0.5) * 0.75;
    wob = (vec2(fbm3(uv * vec2(0.012, 0.12) + 5.0), st) - 0.5) * 70.0;
  } else if (type == 1) {     // seedy
    st = fbm3(p * 0.035 + seed);
    th += (st - 0.5) * 0.45;
    wob = (vec2(st, fbm3(p * 0.03 + 9.0)) - 0.5) * 55.0;
  } else if (type == 2) {     // opalescent / milky
    st = fbm3(uv * vec2(0.018, 0.05));
    th += (st - 0.5) * 0.35;
  } else if (type == 3) {     // rippled water glass
    float rip = sin(uv.y * 0.85 + 2.5 * fbm3(uv * vec2(0.05, 0.12))) * 0.5 + 0.5;
    st = rip;
    th += (rip - 0.5) * 0.4;
    wob = vec2(0.0, (rip - 0.5) * 90.0);
  } else if (type == 4) {     // antique, long drawn streaks
    st = fbm3(uv * vec2(0.0045, 0.075));
    float s2 = vnoise(uv * vec2(0.002, 0.35));
    th += (st - 0.5) * 0.9 + (s2 - 0.5) * 0.25;
    wob = (vec2(st, s2) - 0.5) * 110.0;
  } else {                    // jewel: thick, rich
    st = fbm3(p * 0.06 + seed);
    th = 1.25 + (st - 0.5) * 0.45;
    wob = (vec2(st, fbm3(p * 0.05 + 3.0)) - 0.5) * 80.0;
  }
  vec2 q = p + wob + uLight * 0.35;
  vec3 back = backdrop(q);
  vec3 T = pow(base, vec3(th * 1.12));
  vec3 rad = back * T;
  if (type == 2) {
    // opal scatters: light averaged over a wide area, soft milky clouds in the sheet
    vec3 diffuse = backdrop(p * 0.6 + uSun * 0.4) * 0.8;
    float sw = fbm3(p * vec2(0.012, 0.02) + seed + fbm3(p * 0.03) * 2.0);
    rad = mix(rad, diffuse * T, 0.55) * (0.5 + 0.55 * sw);
    rad *= mix(vec3(1.0), vec3(0.93, 0.95, 1.06), smoothstep(0.4, 0.8, fbm3(p * 0.025 + 7.0)));
  }

  // ---- seeds / bubbles (visible when magnified)
  float bubbleDensity = type == 1 ? 0.6 : type == 4 ? 0.35 : type == 3 ? 0.15 : type == 2 ? 0.05 : 0.18;
  if (detail > 0.01) {
    vec2 cs = p / 7.0; vec2 cb = floor(cs - 0.5);
    for (int k = 0; k < 4; k++) {
      vec2 c = cb + vec2(float(k & 1), float(k >> 1));
      vec2 h = hash22(c + seed * 0.37);
      if (h.x > bubbleDensity) continue;
      vec2 ctr = (c + hash22(c * 1.7 + 4.0)) * 7.0;
      float r = 0.3 + 1.1 * h.y * h.y;
      vec2 dd = (p - ctr) * vec2(1.0, 1.0 + 0.6 * h.x);
      float d = length(dd);
      if (d < r + 0.6) {
        float inner = smoothstep(r, r * 0.25, d);
        float ring = smoothstep(r + 0.6, r, d) * (1.0 - smoothstep(r * 0.9, r * 0.45, d));
        rad *= mix(1.0, 1.0 + 0.7 * inner - 0.3 * ring, detail);
      }
    }
  }
  // fine surface reams: faint light lines along the drawing direction
  rad *= 1.0 + detail * 0.06 * (vnoise(uv * vec2(0.02, 1.4)) - 0.5);

  // ---- vitreous paint (grisaille), matting and silver stain
  vec2 tuv = p / vec2(WW, WH);
  float tr = texture(uTrace, tuv).r;
  float mt = texture(uMatte, tuv).r;
  float sn = texture(uStain, tuv).r;
  rad *= mix(vec3(1.0), vec3(1.05, 0.72, 0.18), sn);
  // matting is a thin wash: brushy, never fully opaque
  rad *= 1.0 - 0.82 * mt * (0.85 + 0.3 * vnoise(p * vec2(0.4, 0.12)));
  // trace paint: near-black brown, a little light leaks through thin strokes
  float paint = clamp(tr * 1.12, 0.0, 1.0);
  rad = mix(rad, rad * vec3(0.05, 0.04, 0.03), paint);

  // selected village glows
  if (uSel > 0.5 && abs(g.vill - uSel) < 0.5) rad *= 1.7 + 0.35 * sin(uTime * 3.2);
  g.rad = rad;
  return g;
}
`;

// low-resolution light map of the whole window (radiance / 4)
export const LIGHT_FS = `
out vec4 o;
void main() {
  vec2 p0 = gl_FragCoord.xy * 4.0;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 p = p0 + vec2(float(i & 1) * 2.0 - 1.0, float(i >> 1) * 2.0 - 1.0);
    if (lancet(p) < 0.0) acc += glass(p, 0.0).rad;
  }
  acc *= 0.25 * 0.82; // leads hide part of the glass
  o = vec4(acc * 0.25, 1.0);
}`;

export const MAIN_FS = `
uniform vec4 uView; uniform vec2 uRes;
out vec4 o;
vec3 tonemap(vec3 c) {
  c *= 0.9;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}

vec3 stone(vec2 p, vec2 toWin) {
  // coursed limestone ashlar: courses of varying height, blocks of varying length
  float rowH = 84.0;
  float r = floor(p.y / rowH);
  float hr = 0.75 + 0.5 * hash12(vec2(r, 1.0));
  float y0 = r * rowH, ly = p.y - y0;
  float bw = 190.0 + 110.0 * hash12(vec2(r, 3.0));
  float xo = p.x + hash12(vec2(r, 7.0)) * 300.0;
  float c = floor(xo / bw);
  float bL = c * bw + (hash12(vec2(c, r)) - 0.5) * bw * 0.5;
  float bR = (c + 1.0) * bw + (hash12(vec2(c + 1.0, r)) - 0.5) * bw * 0.5;
  float id = c;
  if (xo < bL) { bR = bL; bL = (c - 1.0) * bw + (hash12(vec2(c - 1.0, r)) - 0.5) * bw * 0.5; id = c - 1.0; }
  else if (xo > bR) { bL = bR; bR = (c + 2.0) * bw + (hash12(vec2(c + 2.0, r)) - 0.5) * bw * 0.5; id = c + 1.0; }
  vec2 e2 = vec2(min(xo - bL, bR - xo), min(ly, rowH - ly));
  float edge = min(e2.x, e2.y);
  float h = hash12(vec2(id, r * 1.3));
  vec3 col = mix(vec3(0.50, 0.43, 0.35), vec3(0.60, 0.52, 0.42), h);
  col = mix(col, vec3(0.47, 0.44, 0.40), hash12(vec2(id + 9.0, r)) * 0.5);
  float n = fbm3(p * 0.045 + h * 30.0) * 0.55 + fbm3(p * 0.22) * 0.3 + vnoise(p * 0.9) * 0.15;
  col *= 0.74 + 0.42 * n;
  // pits and tool marks
  col *= 1.0 - 0.18 * smoothstep(0.72, 0.9, vnoise(p * 0.16 + h * 11.0));
  // rounded arrises: the edge facing the window catches its light
  vec2 inward = vec2((xo - bL) < (bR - xo) ? 1.0 : -1.0, ly < rowH * 0.5 ? 1.0 : -1.0);
  float rim = 1.0 - smoothstep(2.0, 9.0, edge);
  vec2 en = e2.x < e2.y ? vec2(-inward.x, 0.0) : vec2(0.0, -inward.y);
  col *= 1.0 + rim * 0.35 * dot(en, toWin);
  float mortar = 1.0 - smoothstep(1.2, 3.2, edge);
  col = mix(col, vec3(0.20, 0.18, 0.16), mortar * 0.9);
  return col;
}

void main() {
  vec2 css = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uView.w;
  vec2 p = (css - uView.yz) / uView.x;
  float pxw = 1.0 / (uView.x * uView.w);         // window px per device px
  float sd = lancet(p);
  vec3 winAvg = textureLod(uWin, vec2(0.5), 12.0).rgb * 4.0;
  vec3 col;
  vec2 wuv = p / vec2(WW, WH);
  if (sd < 4.0) {
    float detail = smoothstep(0.75, 0.25, pxw);
    Glass g = glass(p, detail);
    vec3 rad = g.rad;
    // bloom / halation from the light map
    vec3 b1 = textureLod(uWin, wuv, 2.5).rgb * 4.0, b2 = textureLod(uWin, wuv, 4.5).rgb * 4.0;
    rad += max(b1 - 0.55, 0.0) * 0.16 + max(b2 - 0.45, 0.0) * 0.22;
    col = tonemap(rad);
  } else {
    // ---- the deep splayed reveal around the window, then the wall
    float J = 64.0;
    vec2 e = vec2(1.0, 0.0);
    vec2 grad = normalize(vec2(lancet(p + e.xy) - lancet(p - e.xy), lancet(p + e.yx) - lancet(p - e.yx)) + 1e-5);
    vec2 qn = p - grad * sd;                       // nearest point on the outline
    vec2 quv = clamp(qn / vec2(WW, WH), 0.0, 1.0);
    vec3 spill = textureLod(uWin, quv, 4.0).rgb * 4.0;
    vec3 halo = textureLod(uWin, quv, 6.0).rgb * 4.0;
    vec3 c;
    float ambient = 0.035;
    bool sill = p.y > WH - 2.0 && p.y < WH + 86.0 && p.x > -J - (p.y - WH) * 0.6 && p.x < WW + J + (p.y - WH) * 0.6;
    if (sill) {
      // the stone sill: catches a pool of coloured light projected from the window
      float f = (p.y - WH) / 86.0;
      vec3 s = vec3(0.55, 0.49, 0.42) * (0.82 + 0.3 * fbm3(p * vec2(0.03, 0.12)));
      float shift = (uSun.x / WW - 0.5) * -0.55 * f;
      vec2 puv = vec2((p.x / WW - 0.5) * (1.0 - 0.25 * f) + 0.5 + shift, 1.0 - f * 0.55);
      vec3 pool = textureLod(uWin, clamp(puv, 0.0, 1.0), 3.2).rgb * 4.0;
      float inside = smoothstep(0.02, -0.04, abs(puv.x - 0.5) - 0.5);
      c = s * (ambient + 0.12 * winAvg + pool * inside * (1.5 - 0.6 * f) * smoothstep(0.0, 0.25, uSunI - 0.3));
      c *= 1.0 - 0.35 * smoothstep(0.75, 1.0, f);
      float lip = smoothstep(84.0, 86.0, p.y - WH);
      c *= 1.0 - 0.6 * lip;
    } else if (sd < J) {
      // reveal: voussoir-like stones, lit by the window
      float t = sd / J;
      float sAlong = p.y < SPRING ? atan(p.y - SPRING, p.x - WW * 0.5) * 300.0 : p.y;
      float joint = 1.0 - smoothstep(1.2, 3.5, abs(mod(sAlong, 92.0) - 46.0) - 42.0);
      vec3 s = vec3(0.58, 0.52, 0.45) * (0.85 + 0.25 * fbm3(p * 0.09));
      s = mix(s, vec3(0.33, 0.29, 0.26), joint * 0.8);
      float facing = 0.55 + 0.45 * (1.0 - t);
      c = s * (ambient + 0.12 * winAvg + spill * 0.6 * facing * (1.0 - t) + halo * 0.22);
      // inner chamfer line
      c *= 0.8 + 0.2 * smoothstep(0.0, 6.0, sd);
      c *= 1.0 - 0.25 * smoothstep(J - 4.0, J, sd);
    } else {
      vec2 toWin = normalize(vec2(WW * 0.5, WH * 0.45) - p);
      vec3 s = stone(p, toWin);
      float fall = 1.0 / (1.0 + pow((sd - J) / 300.0, 2.0));
      float wl = dot(winAvg, vec3(0.3, 0.5, 0.2));
      vec3 warmLight = mix(vec3(wl), winAvg, 0.35) * vec3(1.0, 0.94, 0.84);
      c = s * (vec3(0.03, 0.026, 0.022) + warmLight * 0.2 * fall + halo * 0.22 * exp(-(sd - J) / 150.0));
    }
    // glow of the bright glass spilling into the room air (halo)
    c += max(halo - 0.2, 0.0) * 0.3 * exp(-sd / 90.0);
    col = tonemap(c);
  }
  // light streaming into the dusty chapel air: rays radiating from the sun behind the glass
  {
    vec2 toS = uSun - p;
    float acc = 0.0; vec3 accC = vec3(0.0);
    float jitter = hash12(gl_FragCoord.xy);
    for (int i = 0; i < 14; i++) {
      float f = (float(i) + jitter) / 14.0;
      vec2 q = p + toS * f * 0.85;
      float inside = step(lancet(q), 0.0);
      vec3 l = textureLod(uWin, q / vec2(WW, WH), 2.0).rgb * 4.0;
      accC += max(l - 0.5, 0.0) * inside * (1.0 - f * 0.6);
    }
    accC /= 14.0;
    float dist = length(toS) / WH;
    float k = sd < 0.0 ? 0.05 : 0.2;
    vec3 rays = accC * k * smoothstep(0.0, 0.15, dist) * (0.6 + 0.4 * vnoise(vec2(atan(toS.y, toS.x) * 40.0, 0.0)));
    col = 1.0 - (1.0 - col) * exp(-rays * 1.6);
  }
  // vignette
  vec2 sv = gl_FragCoord.xy / uRes - 0.5;
  col *= 1.0 - 0.45 * dot(sv, sv) * 1.4;
  o = vec4(col, 1.0);
}`;

export const LEAD_VS = `
in vec4 aAB; in vec2 aWT; in vec2 aC;
uniform vec4 uView; uniform vec2 uCss;
out vec2 vP; flat out vec4 vAB; flat out vec2 vWT;
void main() {
  vec2 A = aAB.xy, B = aAB.zw;
  vec2 d = B - A; float l = length(d);
  vec2 dir = l > 1e-4 ? d / l : vec2(1.0, 0.0);
  vec2 n = vec2(-dir.y, dir.x);
  float pad = 1.5 / (uView.x * uView.w);
  float r = aWT.x * 0.5 + pad;
  vec2 P = (aC.x < 0.0 ? A : B) + dir * aC.x * r + n * aC.y * r;
  vP = P; vAB = aAB; vWT = aWT;
  vec2 css = P * uView.x + uView.yz;
  gl_Position = vec4(css.x / uCss.x * 2.0 - 1.0, 1.0 - css.y / uCss.y * 2.0, 0.0, 1.0);
}`;

export const LEAD_FS = `
uniform vec4 uView; uniform sampler2D uWin; uniform float uSunI; uniform vec3 uAmb; uniform vec3 uSunCol;
in vec2 vP; flat in vec4 vAB; flat in vec2 vWT;
out vec4 o;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  vec2 A = vAB.xy, B = vAB.zw; vec2 ab = B - A; float l2 = dot(ab, ab);
  float t = l2 > 1e-6 ? clamp(dot(vP - A, ab) / l2, 0.0, 1.0) : 0.0;
  vec2 c = A + ab * t; vec2 dv = vP - c; float d = length(dv);
  int type = int(vWT.y + 0.5);
  float r = vWT.x * 0.5;
  float px = 1.0 / (uView.x * uView.w);
  float alpha = 1.0 - smoothstep(r - px * 0.6, r + px * 0.6, d);
  if (alpha <= 0.0) discard;
  float x = clamp(d / r, 0.0, 1.0);
  // came seen from inside: a flat leaf with rounded edges; solder a soft dome; iron flat
  float edgeW = type == 2 ? 0.25 : type == 1 ? 0.75 : 0.45;
  float tilt = smoothstep(1.0 - edgeW, 1.0, x);
  vec2 g2 = d > 1e-4 ? dv / d : vec2(0.0);
  vec3 n = normalize(vec3(g2 * tilt * 1.6, 1.0));
  vec3 Ld = normalize(vec3(-0.45, -0.6, 0.66));
  float diff = max(dot(n, Ld), 0.0);
  float spec = pow(max(dot(reflect(-Ld, n), vec3(0.0, 0.0, 1.0)), 0.0), type == 1 ? 10.0 : 16.0);
  vec3 winAvg = textureLod(uWin, vec2(0.5), 12.0).rgb * 4.0;
  float room = 0.12 + 0.38 * dot(winAvg, vec3(0.3, 0.5, 0.2));
  vec3 base = type == 2 ? vec3(0.07, 0.055, 0.045) : type == 1 ? vec3(0.13, 0.13, 0.135) : vec3(0.055, 0.055, 0.062);
  // faint lengthwise drawing marks on the lead
  float marks = 0.9 + 0.2 * hash12(floor(vP * vec2(0.5, 0.5)));
  vec3 col = base * (0.55 + 0.6 * diff) * room * marks + spec * room * (type == 1 ? 0.55 : type == 2 ? 0.08 : 0.3);
  col *= 1.0 - 0.45 * smoothstep(0.8, 1.0, x);
  // halation: bright glass light wrapping over the edges of the came
  vec2 wuv = vP / vec2(WW, WH);
  vec3 glow = textureLod(uWin, wuv, 1.5).rgb * 4.0;
  col += glow * (type == 2 ? 0.04 : 0.12) * x * x * x;
  col *= 0.9; col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
  float layer = type == 2 ? 0.1 : type == 3 ? 0.3 : type == 1 ? 0.45 : 0.5;
  gl_FragDepth = layer + x * 0.09;
  o = vec4(col, alpha);
}`;
