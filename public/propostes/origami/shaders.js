// GLSL for the paper model. Everything is lit by the same soft key light: paper facing it goes warm white,
// paper turned away takes a blue-violet shade, and thin paper with the sun behind it glows a little.

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2DArray;
precision highp sampler2DShadow;
`;

/** How far a point of the sheet has folded up: 0 flat, 1 folded, with a small overshoot on the way up. */
const FOLD = `
uniform vec4 uFoldU; // progress 0…1, overshoot, 1/radius, stagger
float foldAt(vec2 xy) {
  float d = clamp(length(xy) * uFoldU.z, 0.0, 1.0);
  float t = clamp(uFoldU.x * (1.0 + uFoldU.w) - d * uFoldU.w, 0.0, 1.0) - 1.0;
  return 1.0 + (uFoldU.y + 1.0) * t * t * t + uFoldU.y * t * t;
}
`;

const SEEN = `
// Things that hang are lifted out of the way when they would come between the camera and the valley.
uniform vec4 uSeen; // what the camera looks at (x, y), the way it looks (x, y)
uniform float uPitch;
float seen(vec2 xy) {
  float behind = dot(xy - uSeen.xy, uSeen.zw);
  return smoothstep(-15.0, -5.0, behind) * (length(xy) < 28.0 ? 1.0 - smoothstep(0.92, 1.2, uPitch) : 1.0);
}
`;

const LIGHT = `
uniform vec3 uSun;
uniform mat4 uLightVP;
uniform sampler2DShadow uShadow;
uniform float uShadowTexel;
float shadowAt(vec3 wp, float spread) {
  vec4 sc = uLightVP * vec4(wp, 1.0);
  vec3 s = sc.xyz * 0.5 + 0.5;
  if (s.x < 0.0 || s.y < 0.0 || s.x > 1.0 || s.y > 1.0) return 1.0;
  float r = uShadowTexel * spread;
  float a = texture(uShadow, s);
  a += texture(uShadow, s + vec3( r,  r * 0.4, 0.0));
  a += texture(uShadow, s + vec3(-r * 0.4,  r, 0.0));
  a += texture(uShadow, s + vec3(-r, -r * 0.4, 0.0));
  a += texture(uShadow, s + vec3( r * 0.4, -r, 0.0));
  return a * 0.2;
}
vec3 paperLight(vec3 base, vec3 n, vec3 wp, float ao, float printed) {
  float ndl = dot(n, uSun) + printed;
  float sh = shadowAt(wp + n * 0.10 + uSun * 0.04, 1.6);
  float d = clamp(ndl * 1.06 + 0.03, 0.0, 1.0) * sh;
  float sky = 0.70 + 0.30 * n.z;
  vec3 light = vec3(0.47, 0.55, 0.86) * sky * mix(0.58, 1.0, ao) + vec3(0.86, 0.70, 0.22) * d;
  // warm light bounced up from the sunlit paper around
  light += vec3(0.10, 0.08, 0.03) * (1.0 - n.z) * ao;
  // paper lets light through: a facet with the sun behind it, and nothing but itself in the way, glows
  vec4 far = uLightVP * vec4(wp + uSun * 1.1, 1.0);
  float through = clamp(-ndl, 0.0, 1.0) * texture(uShadow, far.xyz * 0.5 + 0.5);
  return base * light + sqrt(base) * vec3(0.22, 0.17, 0.04) * through;
}
`;

// ---------------------------------------------------------------------------------------------------- sheet
export const sheetVS = (depth) => `${HEAD}
in vec3 aPos;    // x, y (km), folded height (km)
in vec2 aGrad;   // slope of the facet when folded
in vec3 aAlt;    // heights of the triangle, to measure the distance to each fold
in vec3 aFold;   // fold on the edge opposite each corner: + mountain, - valley, 2 = cut edge
in vec3 aCol;    // printed colour
in vec4 aPrint;  // pattern layer, fir density, seed, ambient light at this corner
in float aDrop;  // 1 on the lower rim of the paper's thickness
uniform mat4 uVP;
uniform float uLift, uThick;
${FOLD}
${depth ? '' : `
out vec3 vWorld; out vec3 vBary; out vec2 vUV; out vec2 vPlan; out float vAO; out float vF;
flat out vec3 vAlt; flat out vec3 vFold; flat out vec3 vCol; flat out vec3 vPrint; flat out vec3 vRelief;`}
void main() {
  float f = foldAt(aPos.xy);
  vec3 p = vec3(aPos.xy, aPos.z * f + uLift - aDrop * uThick);
  gl_Position = uVP * vec4(p, 1.0);
${depth ? '' : `
  vWorld = p; vPlan = aPos.xy; vAO = aPrint.w; vF = f;
  int k = gl_VertexID % 3;
  vBary = vec3(k == 0, k == 1, k == 2);
  // coordinates in the plane of the facet: u along the contour, v up the slope
  float g = length(aGrad);
  vec2 up = g > 1e-4 ? aGrad / g : vec2(0.0, 1.0);
  float s = g * f;
  vUV = vec2(dot(aPos.xy, vec2(-up.y, up.x)), (dot(aPos.xy, up) + aPos.z * f * s) / sqrt(1.0 + s * s));
  vAlt = aAlt; vFold = aFold; vCol = aCol; vPrint = aPrint.xyz;
  vRelief = normalize(vec3(-aGrad, 1.0));`}
}`;

export const depthFS = `${HEAD}
void main() {}`;

export const sheetFS = `${HEAD}
in vec3 vWorld; in vec3 vBary; in vec2 vUV; in vec2 vPlan; in float vAO; in float vF;
flat in vec3 vAlt; flat in vec3 vFold; flat in vec3 vCol; flat in vec3 vPrint; flat in vec3 vRelief;
uniform sampler2DArray uPrint;
uniform sampler2D uOver;
uniform vec4 uOverRect;  // plan → uv of the line work
uniform vec2 uOverTexel; // texels across the line work, value per texel
uniform vec3 uEye;
uniform vec2 uTile;      // 1 / pattern tile (km), 1 / fibre tile (km)
uniform float uSide;     // 1 when drawing the white edge of the paper
out vec4 o;
${LIGHT}
void main() {
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (dot(n, uEye - vWorld) < 0.0) n = -n;
  vec2 pulp = texture(uPrint, vec3(vUV * uTile.y, 7.0)).rg;
  float fibre = pulp.r;
  vec3 col;
  if (uSide > 0.5) {
    // the cut edge: bare paper
    o = vec4(paperLight(vec3(0.985, 0.97, 0.93) * (0.95 + 0.08 * fibre), n, vWorld, 0.85, 0.0), 1.0);
    return;
  }
  if (!gl_FrontFacing) {
    // the back of the sheet: bare paper in its own shade, with a little light thrown up by the table
    o = vec4(vec3(0.60, 0.67, 0.88) * (0.9 + 0.1 * fibre) * (0.9 - 0.25 * n.z), 1.0);
    return;
  }
  float layer = vPrint.x, firs = vPrint.y, seed = vPrint.z;
  col = vCol;
  vec2 uv = vUV * uTile.x + vec2(seed * 7.13, seed * 3.71);
  vec4 ink = texture(uPrint, vec3(uv, layer));
  float want = layer < 0.5 ? firs : 0.2 + 0.7 * fract(seed * 9.7);
  float gate = smoothstep(ink.a - 0.1, ink.a + 0.1, want + 0.05);
  vec3 dark = layer > 4.5 ? col * vec3(0.80, 0.87, 1.0) : col * vec3(0.66, 0.76, 0.80);
  vec3 pale = mix(col, vec3(1.0, 0.98, 0.84), 0.5);
  float pick = fract(seed * 5.3);
  vec3 accent = pick < 0.34 ? vec3(1.0, 0.99, 0.93) : pick < 0.62 ? vec3(1.0, 0.86, 0.30) : pick < 0.84 ? vec3(0.97, 0.63, 0.74) : vec3(0.93, 0.36, 0.25);
  if (layer > 5.5) accent = vec3(1.0);
  col = mix(col, dark, ink.r * gate * 0.9);
  col = mix(col, pale, ink.g * gate * 0.85);
  col = mix(col, accent, ink.b * gate);
  if (layer > 0.5 && layer < 1.5 && firs > 0.22) {
    // a few printed firs where the wood thins out into pasture
    vec4 fir = texture(uPrint, vec3(uv + 0.37, 0.0));
    float g2 = smoothstep(fir.a - 0.1, fir.a + 0.1, firs * 0.95);
    col = mix(col, vec3(0.17, 0.40, 0.30), fir.r * g2 * 0.9);
    col = mix(col, vec3(0.42, 0.64, 0.40), fir.g * g2 * 0.8);
  }
  // what was printed across the whole sheet before folding: streams, and a round mark for each village
  vec2 luv = (vPlan - uOverRect.xy) * uOverRect.zw;
  vec2 sd = texture(uOver, vec2(luv.x, 1.0 - luv.y)).rg;
  float lpx = max(length(dFdx(luv)), length(dFdy(luv))) * uOverTexel.x * uOverTexel.y; // value across one pixel
  float aa = clamp(lpx * 0.75, 0.004, 0.3), fat = min(0.17, lpx * 0.45);
  col = mix(col, vec3(0.93, 0.965, 1.0), 0.6 * smoothstep(0.5 - aa, 0.5 + aa, sd.r + fat + 0.1));
  col = mix(col, vec3(0.33, 0.645, 0.92), smoothstep(0.5 - aa, 0.5 + aa, sd.r + fat));
  col = mix(col, vec3(0.985, 0.95, 0.85), 0.55 * smoothstep(0.5 - aa, 0.5 + aa, sd.g + 0.34));
  col = mix(col, vec3(0.83, 0.34, 0.23), 0.9 * smoothstep(0.5 - aa, 0.5 + aa, sd.g));
  // paper: fibres, and a little sheen that changes from facet to facet
  col *= 0.90 + 0.16 * fibre + 0.05 * texture(uPrint, vec3(vUV * uTile.y * 0.23 + 0.31, 7.0)).g;
  col *= 1.0 + 0.085 * dot(vBary - 0.3333, vec3(sin(seed * 40.0), sin(seed * 71.0 + 1.0), sin(seed * 113.0 + 2.0)));
  // folds: a pale worn line on mountain folds, a dark crease with gathered shade in valley folds
  float wpp = max(length(dFdx(vWorld)), length(dFdy(vWorld)));
  vec3 dist = vBary * vAlt;
  float fs = mix(0.35, 1.0, clamp(vF, 0.0, 1.0));
  for (int i = 0; i < 3; i++) {
    float F = vFold[i], d = dist[i];
    if (F > 1.5) {
      float w = max(0.07, 1.3 * wpp);
      col = mix(col, vec3(1.0, 0.99, 0.95), (1.0 - smoothstep(w * 0.5, w, d)) * 0.75);
    } else {
      float w = max(0.030, 0.8 * wpp);
      float a = 1.0 - smoothstep(w * 0.35, w, d);
      float m = max(F, 0.0), v = max(-F, 0.0);
      col = mix(col, col * 0.55 + vec3(0.52, 0.51, 0.47), a * min(1.0, m * 1.5) * 0.6 * fs);
      col *= 1.0 - a * min(1.0, v * 1.6) * 0.42 * fs;
      col *= 1.0 - v * 0.30 * fs * exp(-d / 0.38);
      col *= 1.0 + m * 0.07 * fs * exp(-d / 0.30);
    }
  }
  // while the sheet lies flat it is a map: the relief it will fold into is printed on it as soft hill shading
  float lying = 1.0 - clamp(vF, 0.0, 1.0);
  float relief = (dot(vRelief, uSun) - uSun.z) * 0.62 * lying;
  o = vec4(paperLight(col, n, vWorld, mix(1.0, vAO, 1.0 - 0.45 * lying), relief), 1.0);
}`;

// --------------------------------------------------------------------------------------------------- things
export const thingVS = (depth) => `${HEAD}
in vec3 aPos; in vec3 aNor; in vec3 aCol;
in vec4 iA;   // x, y, folded height, size
in vec4 iB;   // cos, sin of the turn, seed, phase
uniform mat4 uVP;
uniform float uLift;
uniform int uMode;      // 0 glued to the sheet, 1 hanging from a thread, 2 hanging and turned to face us
uniform vec2 uFace;     // cos, sin of the turn that faces the camera
uniform vec4 uSway;     // amplitude (km), time, drop (km), -
${FOLD}
${SEEN}
${depth ? '' : 'out vec3 vWorld; out vec3 vNor; out vec3 vCol;'}
void main() {
  vec3 lp = aPos * iA.w;
  vec2 turn = uMode == 2 ? uFace : iB.xy;
  vec2 r = vec2(lp.x * turn.x - lp.y * turn.y, lp.x * turn.y + lp.y * turn.x);
  vec3 p;
  if (uMode == 0) {
    float f = foldAt(iA.xy);
    float pop = clamp((f - 0.5) / 0.5, 0.0, 1.12);
    p = vec3(iA.xy + r * pop, iA.z * f + uLift + lp.z * pop);
  } else {
    float ph = iB.w * 6.2832;
    vec2 sw = uSway.x * vec2(sin(uSway.y * 1.1 + ph), 0.6 * cos(uSway.y * 0.83 + ph * 1.7));
    float vis = seen(iA.xy);
    p = vec3(iA.xy + r * vis + sw, iA.z + lp.z * vis + uSway.z * (0.6 + 0.8 * iB.w) + (1.0 - vis) * 30.0);
  }
  gl_Position = uVP * vec4(p, 1.0);
${depth ? '' : `
  vWorld = p;
  vNor = vec3(aNor.x * turn.x - aNor.y * turn.y, aNor.x * turn.y + aNor.y * turn.x, aNor.z);
  vCol = aCol * mix(0.86, 1.08, iB.z);`}
}`;

export const thingFS = `${HEAD}
in vec3 vWorld; in vec3 vNor; in vec3 vCol;
uniform vec3 uEye;
uniform float uGlow;
out vec4 o;
${LIGHT}
void main() {
  vec3 n = normalize(vNor);
  if (dot(n, uEye - vWorld) < 0.0) n = -n;
  vec3 lit = paperLight(vCol, n, vWorld, 1.0, 0.0);
  o = vec4(mix(lit, vCol * (0.86 + 0.14 * n.z + 0.12 * dot(n, uSun)), uGlow), 1.0);
}`;

// ---------------------------------------------------------------------------------------------------- stage
export const stageVS = `${HEAD}
in vec3 aPos; // table: x, y, 0 · backdrop: across (-1…1), up (0…1), 1
uniform mat4 uVP;
uniform vec2 uAhead;   // the way the camera looks, on the ground
uniform float uRadius; // how far behind the valley the sheet turns up
out vec3 vWorld; out float vKind;
void main() {
  vKind = aPos.z;
  vWorld = aPos.z < 0.5 ? vec3(aPos.xy, 0.0) : vec3(uAhead * uRadius + vec2(uAhead.y, -uAhead.x) * aPos.x * 700.0, aPos.y * 160.0);
  gl_Position = uVP * vec4(vWorld, 1.0);
}`;

export const stageFS = `${HEAD}
in vec3 vWorld; in float vKind;
uniform sampler2DArray uPrint;
uniform sampler2D uFoot;
uniform vec4 uOverRect;
uniform vec2 uAhead;
uniform float uRadius, uFlat;
out vec4 o;
${LIGHT}
const vec3 HORIZON = vec3(0.965, 0.955, 0.915);
void main() {
  vec3 col;
  if (vKind < 0.5) {
    // one sheet of azure paper lies on the table and turns up into the sky: pale where it folds
    float s = dot(vWorld.xy, uAhead) / uRadius;
    col = mix(vec3(0.58, 0.78, 0.955), HORIZON, smoothstep(0.3, 1.0, s));
    col = mix(col, vec3(0.50, 0.73, 0.94), smoothstep(-0.6, -2.2, s));
    float fibre = texture(uPrint, vec3(vWorld.xy / 9.0, 7.0)).g;
    col *= 0.965 + 0.07 * fibre;
    // soft shadows: whatever casts them floats well above the table
    float sh = 0.0;
    for (int i = 0; i < 3; i++) {
      float a = float(i) * 2.1 + 0.4, k = 0.25 + 0.3 * float(i);
      sh += shadowAt(vWorld + vec3(cos(a), sin(a), 0.0) * k, 3.0 + 4.5 * float(i));
    }
    sh /= 3.0;
    col *= mix(vec3(0.66, 0.73, 0.93), vec3(1.0), mix(sh, 1.0, smoothstep(0.5, 0.97, s)));
    // the soft dark under the sheet itself
    float under = textureLod(uFoot, (vWorld.xy - uOverRect.xy) * uOverRect.zw, 3.0).r;
    col *= 1.0 - mix(0.16, 0.34, uFlat) * smoothstep(0.1, 0.95, under);
    col *= 1.0 - 0.05 * smoothstep(0.985, 1.0, s);            // the crease of the fold
  } else {
    float z = vWorld.z;
    col = mix(HORIZON, vec3(0.68, 0.845, 0.97), smoothstep(0.0, 7.5, z));
    col = mix(col, vec3(0.36, 0.64, 0.92), smoothstep(4.0, 27.0, z));
    col = mix(col, vec3(0.245, 0.545, 0.875), smoothstep(22.0, 64.0, z));
    float fibre = texture(uPrint, vec3(vec2(dot(vWorld.xy, vec2(uAhead.y, -uAhead.x)), z) / 9.0, 7.0)).g;
    col *= 0.97 + 0.06 * fibre;
    col *= 1.0 - 0.06 * exp(-z / 0.5);
  }
  o = vec4(col, 1.0);
}`;

// -------------------------------------------------------------------------------------------------- threads
export const threadVS = `${HEAD}
in vec4 aPos; // xyz, 1 at the hanging end
in float aPhase;
uniform mat4 uVP;
uniform vec4 uSway;
${SEEN}
out float vVis;
void main() {
  vVis = seen(aPos.xy);
  float ph = aPhase * 6.2832;
  vec2 sw = uSway.x * vec2(sin(uSway.y * 1.1 + ph), 0.6 * cos(uSway.y * 0.83 + ph * 1.7)) * aPos.w;
  gl_Position = uVP * vec4(aPos.xy + sw, aPos.z + uSway.z * (0.6 + 0.8 * aPhase) * aPos.w, 1.0);
}`;

export const threadFS = `${HEAD}
in float vVis;
out vec4 o;
void main() { o = vec4(1.0, 1.0, 1.0, 0.55 * vVis); }`;
