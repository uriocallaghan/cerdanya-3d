// Plastilina — the "film camera": the set is shot into an MSAA target, then one pass does a
// cheap mip-based depth of field (thin-lens circle of confusion, golden-spiral taps on the
// mip chain), a soft filmic curve, a warm grade, vignette and per-frame grain/exposure flicker.
import * as THREE from './three.module.min.js';

export function makePost(renderer) {
  const depth = new THREE.DepthTexture(4, 4); depth.type = THREE.UnsignedIntType;
  const rt = new THREE.WebGLRenderTarget(4, 4, { samples: 4, type: THREE.HalfFloatType, depthTexture: depth, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  rt.texture.generateMipmaps = true; rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
  const u = {
    tColor: { value: rt.texture }, tDepth: { value: depth },
    uRes: { value: new THREE.Vector2(4, 4) }, uNear: { value: 1 }, uFar: { value: 1000 },
    uFocus: { value: 100 }, uAperture: { value: 6 }, uMaxBlur: { value: 18 },
    uSeed: { value: 0 }, uExposure: { value: 1 }, uGrain: { value: 0.03 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: u, depthTest: false, depthWrite: false,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor, tDepth; uniform vec2 uRes; uniform float uNear, uFar, uFocus, uAperture, uMaxBlur, uSeed, uExposure, uGrain;
float linD(vec2 uv){ float d = texture2D(tDepth, uv).x; float z = d * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
float coc(float D){ return clamp(uAperture * abs(D - uFocus) / max(D, 0.001) * (uRes.y / 844.0), 0.0, uMaxBlur); }
float hash(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main(){
  float D = linD(vUv);
  float c = coc(D);
  vec3 col = texture2D(tColor, vUv).rgb;
  if (c > 0.6) {
    float lod = clamp(log2(c * 0.55), 0.0, 5.0);
    vec3 acc = col * 0.5; float wsum = 0.5;
    const float GA = 2.39996323;
    for (int i = 0; i < 12; i++) {
      float fi = float(i) + 0.5;
      float r = sqrt(fi / 12.0) * c;
      vec2 o = vec2(cos(fi * GA), sin(fi * GA)) * r / uRes;
      vec2 suv = vUv + o;
      float sc = coc(linD(suv));
      // a sharp thing in front must not smear onto a blurred background
      float w = (linD(suv) < D) ? smoothstep(0.0, 1.0, sc / max(r, 0.5)) : 1.0;
      acc += textureLod(tColor, suv, lod).rgb * w; wsum += w;
    }
    col = acc / wsum;
  }
  col *= uExposure;
  // soft shoulder, keep the clay colours saturated
  vec3 tm = aces(col * 0.92);
  col = mix(tm, col / (1.0 + col * 0.35), 0.35);
  col = toSRGB(clamp(col, 0.0, 1.0));
  // grade: violet-blue in the shadows, cream in the light
  float L = dot(col, vec3(0.299, 0.587, 0.114));
  col += vec3(-0.01, -0.006, 0.03) * (1.0 - L) * (1.0 - L);
  col = mix(col, col * vec3(1.03, 1.0, 0.94), smoothstep(0.45, 1.0, L));
  // vignette
  vec2 q = vUv - 0.5; q.x *= uRes.x / uRes.y;
  col *= 1.0 - 0.32 * smoothstep(0.35, 0.95, length(q));
  // film grain, new every stop-motion frame
  col += (hash(vUv * uRes + uSeed * 37.1) - 0.5) * uGrain;
  gl_FragColor = vec4(col, 1.0);
}`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false;
  const pscene = new THREE.Scene(); pscene.add(quad);
  const pcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return {
    u, rt,
    setSize(w, h) { rt.setSize(w, h); u.uRes.value.set(w, h); },
    render(scene, camera) {
      u.uNear.value = camera.near; u.uFar.value = camera.far;
      renderer.setRenderTarget(rt); renderer.render(scene, camera);
      renderer.setRenderTarget(null); renderer.render(pscene, pcam);
    },
  };
}
