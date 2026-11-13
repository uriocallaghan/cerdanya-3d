// The one "paint" every solid thing in the diorama is drawn with: flat gouache
// colour, two or three hard light steps (warm light, blue-violet shade), drifting
// cloud shadows, and a little blue air on what is far away.
// All colours are handled as plain sRGB values, like paint — no linear workflow.
import * as THREE from './vendor/three.module.min.js';

export const NCLOUD = 6;

export const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

// uniforms shared by every material
export const U = {
  uSun: { value: new THREE.Vector3(0.56, 0.54, 0.63).normalize() },
  uTime: { value: 0 },
  uClouds: { value: Array.from({ length: NCLOUD }, () => new THREE.Vector4(0, 0, 1, 0)) },
  uCam: { value: new THREE.Vector3() },
  uFog: { value: new THREE.Vector3(100, 60, 0.4) }, // start distance, range, strength
  uFogColor: { value: new THREE.Vector3(...hex('#cfe2f6')) },
  uNoise: { value: null },
  uMap: { value: null },
};

// small tiling noise used to roughen the edges of light and shade, like a dry brush
export function makeNoiseTexture() {
  const N = 128, d = new Uint8Array(N * N * 4);
  const rnd = (x, y, s) => { let h = Math.imul(x & (s - 1), 374761393) ^ Math.imul(y & (s - 1), 668265263) ^ (s * 977); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const vn = (x, y, cells) => { // tiling value noise with `cells` cells across
    const fx = (x / N) * cells, fy = (y / N) * cells, xi = Math.floor(fx), yi = Math.floor(fy);
    const u = fx - xi, v = fy - yi, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
    const a = rnd(xi, yi, cells), b = rnd(xi + 1, yi, cells), c = rnd(xi, yi + 1, cells), e = rnd(xi + 1, yi + 1, cells);
    return a + (b - a) * su + (c - a) * sv + (a - b - c + e) * su * sv;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const o = (y * N + x) * 4;
    d[o] = 255 * (vn(x, y, 8) * 0.5 + vn(x, y, 16) * 0.3 + vn(x, y, 32) * 0.2);
    d[o + 1] = 255 * (vn(x, y, 32) * 0.6 + vn(x, y, 64) * 0.4);
    d[o + 2] = 255 * vn(x, y, 4);
    d[o + 3] = 255;
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

const VERT = /* glsl */ `
attribute float aShade;
#ifdef GRAZE
attribute float aPhase;
#endif
#ifdef UNDER
attribute float aDepth;
varying float vDepth;
#endif
uniform vec3 uSun; uniform float uTime; uniform vec4 uClouds[${NCLOUD}];
varying vec3 vWorld; varying vec3 vN; varying vec3 vCol; varying float vShade; varying float vCloud; varying vec2 vUv;
void main() {
  vec3 p = position, n = normal;
  vec3 anchor = position;
  #ifdef USE_INSTANCING
    #ifdef SWAY
      float ph = instanceMatrix[3].x * 2.1 + instanceMatrix[3].z * 1.7;
      p.x += sin(uTime * 1.3 + ph) * 0.03 * p.y * p.y;
      p.z += cos(uTime * 1.1 + ph * 1.3) * 0.02 * p.y * p.y;
    #endif
    #ifdef GRAZE
      // the same timetable the page uses to walk the animal: walk, then stop and lower the head to the grass
      float gt = fract(uTime / GRAZE_P + aPhase);
      float g = smoothstep(GRAZE_W, GRAZE_W + 0.06, gt) * (1.0 - smoothstep(0.95, 1.0, gt));
      g *= 1.0 - 0.7 * smoothstep(0.55, 0.62, gt) * (1.0 - smoothstep(0.68, 0.75, gt)); // looks up once, chewing
      if (p.x > 0.45) {
        float a = -g * 0.95, c = cos(a), s = sin(a);
        vec2 q = p.xy - vec2(0.45, 0.5);
        p.xy = vec2(0.45, 0.5) + vec2(q.x * c - q.y * s, q.x * s + q.y * c);
        n.xy = vec2(n.x * c - n.y * s, n.x * s + n.y * c);
      }
    #endif
    p = (instanceMatrix * vec4(p, 1.0)).xyz; n = mat3(instanceMatrix) * n;
    anchor = instanceMatrix[3].xyz;
  #endif
  vec4 w = modelMatrix * vec4(p, 1.0);
  anchor = (modelMatrix * vec4(anchor, 1.0)).xyz;
  vWorld = w.xyz; vN = normalize(mat3(modelMatrix) * n); vUv = uv;
  vCol = vec3(1.0);
  #ifdef USE_COLOR
    vCol *= color;
  #endif
  #ifdef USE_INSTANCING_COLOR
    vCol *= instanceColor;
  #endif
  #ifdef UNDER
    vDepth = aDepth;
  #endif
  vShade = aShade;
  float cs = 0.0;
  for (int i = 0; i < ${NCLOUD}; i++) {
    vec4 c = uClouds[i];
    vec2 d = (anchor.xz - c.xy) / c.z; d.y *= 1.35;
    cs = max(cs, c.w * (1.0 - smoothstep(0.3, 1.0, length(d))));
  }
  vCloud = cs;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = /* glsl */ `
uniform sampler2D uMap, uNoise; uniform vec3 uSun, uFogColor, uCam, uFog; uniform vec2 uMapSize;
varying vec3 vWorld; varying vec3 vN; varying vec3 vCol; varying float vShade; varying float vCloud; varying vec2 vUv;
#ifdef UNDER
varying float vDepth;
#endif
void main() {
  vec3 alb = vCol;
  #ifdef USE_MAP
    alb *= texture2D(uMap, vUv).rgb; // plain bilinear: smooth edges when seen close
    alb *= 0.965 + 0.07 * texture2D(uNoise, vWorld.xz * 1.9).g;
  #endif
  #ifdef FLAT
    vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  #else
    vec3 n = normalize(vN);
  #endif
  vec2 gn = texture2D(uNoise, vWorld.xz * 0.19 + vWorld.y * 0.07).rg - 0.5;
  #ifdef UNDER
    // earth and rock in layers: turf, ochre soil, brown earth, then lilac stone going deep violet
    float wob = (texture2D(uNoise, vec2(vWorld.x + vWorld.z, vWorld.y * 3.0) * 0.045).r - 0.5) * 0.9 + gn.y * 0.25;
    float dd = vDepth + wob * (0.25 + vDepth * 0.35);
    alb = vec3(0.42, 0.62, 0.28);
    alb = mix(alb, vec3(0.90, 0.72, 0.42), step(0.16, dd));
    alb = mix(alb, vec3(0.78, 0.55, 0.36), step(0.55, dd));
    alb = mix(alb, vec3(0.64, 0.46, 0.40), step(1.15, dd));
    float yy = vWorld.y + wob * 0.8;
    alb = mix(alb, vec3(0.63, 0.55, 0.70), step(yy, -0.2) * step(0.5, dd));
    alb = mix(alb, vec3(0.52, 0.49, 0.72), step(yy, -2.6));
    alb = mix(alb, vec3(0.42, 0.43, 0.70), step(yy, -5.2));
    alb *= 0.96 + 0.08 * step(0.5, fract(yy * 1.7 + wob));
  #endif
  float ndl = dot(n, uSun);
  float lit = smoothstep(LIT - 0.03, LIT + 0.03, ndl + gn.x * GRAIN);
  lit *= smoothstep(0.44, 0.56, vShade + gn.x * 0.2);
  lit *= 1.0 - 0.8 * smoothstep(0.46, 0.54, vCloud + gn.y * 0.06);
  float hi = smoothstep(HI - 0.03, HI + 0.03, ndl + gn.y * GRAIN) * lit;
  // shade is blue-violet, never grey; a weak fill from the far side keeps forms readable inside it
  float fill = 0.5 + 0.5 * dot(n, normalize(vec3(-uSun.x, 0.35, -uSun.z)));
  vec3 shade = vec3(0.47, 0.56, 0.90) * (0.86 + 0.24 * fill);
  vec3 col = alb * mix(shade, mix(vec3(1.0, 0.985, 0.93), vec3(1.09, 1.07, 0.93), hi), lit);
  #ifdef UNDER
    col = mix(col, uFogColor, clamp((-vWorld.y - 1.5) * 0.045, 0.0, 0.35));
  #endif
  float f = clamp((length(vWorld - uCam) - uFog.x) / uFog.y, 0.0, 1.0) * uFog.z;
  col = mix(col, uFogColor, f);
  gl_FragColor = vec4(col, 1.0);
}`;

/** opts: { map, vertexColors, flat, under, sway, grain, side } */
export function paint(opts = {}) {
  const defines = { GRAIN: (opts.grain ?? 0.1).toFixed(3), LIT: (opts.lit ?? 0.15).toFixed(3), HI: (opts.hi ?? 0.8).toFixed(3) };
  if (opts.flat) defines.FLAT = 1;
  if (opts.under) defines.UNDER = 1;
  if (opts.sway) defines.SWAY = 1;
  if (opts.graze) { defines.GRAZE = 1; defines.GRAZE_P = opts.graze.period.toFixed(2); defines.GRAZE_W = opts.graze.walk.toFixed(2); }
  if (opts.map) defines.USE_MAP = 1;
  const m = new THREE.ShaderMaterial({
    uniforms: { ...U, uMap: { value: opts.map || null }, uMapSize: { value: opts.map ? new THREE.Vector2(opts.map.image.width, opts.map.image.height) : new THREE.Vector2(1, 1) } },
    vertexShader: VERT, fragmentShader: FRAG, defines,
    vertexColors: !!opts.vertexColors,
    side: opts.side ?? THREE.FrontSide,
  });
  // the shared uniform objects must stay shared (spread copies references, which is what we want)
  for (const k of Object.keys(U)) if (k !== 'uMap') m.uniforms[k] = U[k];
  return m;
}
