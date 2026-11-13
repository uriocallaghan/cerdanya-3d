// Shared light, palette and GLSL snippets — one painted morning for every material.
import * as THREE from '../vendor/three.module.min.js';

// Sun: azimuth 118° (ESE, morning), elevation 15° — must match the baked shadows.
const az = 118 * Math.PI / 180, el = 15 * Math.PI / 180;
export const SUN = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();

export const shared = {
  sunDir: { value: SUN },
  time: { value: 0 },
  mist: { value: 1 },
  exag: { value: 1.6 },
  balloon: { value: new THREE.Vector3(0, -1e6, 0) },
};

export const GLSL_NOISE = /* glsl */`
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1., 0.)), u.x), mix(hash12(i + vec2(0., 1.)), hash12(i + 1.), u.x), u.y); }
float fbm3(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= .5; } return s / .875; }
`;

// Haze/horizon colour for a view direction — shared by sky, terrain and everything fogged.
export const GLSL_HAZE = /* glsl */`
uniform vec3 sunDir;
vec3 hazeColor(vec3 vd){
  float s = max(dot(normalize(vec3(vd.x, 0., vd.z) + vec3(0., .001, 0.)), normalize(vec3(sunDir.x, 0., sunDir.z))), 0.);
  vec3 c = mix(vec3(.78, .86, .93), vec3(.99, .91, .78), pow(s, 3.) * .75);
  return c;
}
// distance + altitude haze amount (world metres)
float hazeAmount(float d, float y){
  float dens = mix(1.0, .55, smoothstep(2000., 5500., y));
  float a = 1. - exp(-pow(d / 40000., 1.4) * dens);
  return clamp(a, 0., .97);
}
`;

// Valley mist: exponential height fog pooled in the plain (needs GLSL_NOISE, uniforms mist + time).
export const GLSL_MIST = /* glsl */`
uniform float mist;
float mistAmount(vec3 wp){
  if (mist <= 0.001) return 0.;
  const float y0 = 1090. * 1.6, Hs = 140. * 1.6;
  vec3 cam = cameraPosition;
  float d = distance(wp, cam);
  float fc = exp(min(8., -(cam.y - y0) / Hs)), fp = exp(min(8., -(wp.y - y0) / Hs));
  float dy = wp.y - cam.y;
  float I = abs(dy) > 2. ? (fc - fp) * d * Hs / dy : d * fp;
  float ptch = smoothstep(.25, .75, vnoise(wp.xz / 2600. + vec2(time * .006, 0.))) * 1.15;
  return clamp((1. - exp(-I / 1300.)) * mist * ptch, 0., .9);
}
vec3 mistColor(float lit){ return mix(vec3(.86, .88, .95), vec3(1., .985, .95), lit); }
`;
