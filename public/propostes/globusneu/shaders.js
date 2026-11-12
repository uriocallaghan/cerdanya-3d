// Shared GLSL and the room / base / glass materials.
import * as THREE from './vendor/three.module.min.js';

export const NOISE_GLSL = /* glsl */`
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
  float fbm(vec2 p){ return vnoise(p) * 0.55 + vnoise(p * 2.07 + 3.1) * 0.3 + vnoise(p * 4.31 + 7.7) * 0.15; }
`;

// gouache light: warm cream sun, violet-blue shade, never grey
export const PAINT_GLSL = /* glsl */`
  uniform vec3 uSun; uniform vec3 uSeason;
  vec3 S3(vec3 w, vec3 s, vec3 a){ return w * uSeason.x + s * uSeason.y + a * uSeason.z; }
  vec3 paint(vec3 alb, vec3 n, float sh, float ao){
    float d = dot(n, uSun);
    float lit = smoothstep(-0.08, 0.42, d) * sh;
    vec3 sunC = vec3(1.07, 1.0, 0.84) * S3(vec3(0.98, 1.0, 1.04), vec3(1.0), vec3(1.03, 0.99, 0.93));
    vec3 shadeC = vec3(0.56, 0.55, 0.80);
    vec3 L = mix(shadeC, sunC, lit);
    L += vec3(0.04, 0.05, 0.08) * (0.5 + 0.5 * n.y);
    L *= mix(0.78, 1.0, ao);
    return alb * L;
  }
`;

export const SUN = new THREE.Vector3(-0.55, 0.72, 0.42).normalize();

export function sharedUniforms() {
  return { uSun: { value: SUN.clone() }, uSeason: { value: new THREE.Vector3(1, 0, 0) }, uTime: { value: 0 } };
}

// --- the painted wall/window behind (unlit, already painted with light)
export function backdropMaterial(tex) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: tex } },
    side: THREE.BackSide,
    vertexShader: `varying vec2 vUv; void main(){ vUv = vec2(1.0 - uv.x, uv.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D map; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(map, vUv).rgb, 1.0); }`,
  });
}

// --- the windowsill: wood planks, warm light pool, analytic soft shadow + caustic of the water globe
export function tableMaterial(tex, shared) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, map: { value: tex }, uC: { value: new THREE.Vector3() }, uBase: { value: new THREE.Vector3(0, -1.12, 0) } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform sampler2D map; uniform vec3 uC, uBase;
      varying vec3 vW;
      ${PAINT_GLSL}
      void main(){
        vec2 uv = vec2(vW.x * 0.11, vW.z * 0.21 + 0.37);
        vec3 wood = texture2D(map, uv).rgb;
        // depth of field: fade the grain far away
        float far = smoothstep(2.0, 4.5, length(vW.xz - uC.xz));
        wood = mix(wood, vec3(0.74, 0.55, 0.36), far * 0.55);
        vec3 L = uSun;
        // globe: a ray from this point toward the sun — where does it pass the sphere?
        vec3 P = vW;
        float t = dot(uC - P, L); vec3 X = P + L * t; float d = length(uC - X);
        float inSphere = 1.0 - smoothstep(0.86, 1.06, d);
        float rimDark = smoothstep(0.55, 0.93, d) * inSphere;
        float island = smoothstep(-0.18, -0.34, X.y - uC.y) * inSphere;   // the miniature is opaque
        float caustic = (1.0 - smoothstep(0.0, 0.42, d)) * (1.0 - island);
        // base: sample its silhouette at three heights
        float base = 0.0;
        for (int k = 0; k < 3; k++) {
          float hh = float(k) * 0.24 + 0.04;
          vec2 q = P.xz + L.xz * (hh / L.y);
          float rr = mix(0.97, 0.80, float(k) / 2.0);
          base = max(base, 1.0 - smoothstep(rr - 0.06, rr + 0.10, length(q - uBase.xz)));
        }
        float occl = max(base, max(island * 0.95, rimDark * 0.75));
        float contact = 1.0 - smoothstep(0.93, 1.35, length(P.xz - uBase.xz));
        // the side window the sun comes through: its lit shape (with the cross of the mullions) lies on the sill
        float tw = (-6.0 - P.x) / L.x;
        vec2 wq = vec2(P.z + L.z * tw, P.y + L.y * tw);
        float win = smoothstep(-2.2, -0.8, wq.x) * (1.0 - smoothstep(8.2, 9.6, wq.x)) * smoothstep(2.0, 3.2, wq.y) * (1.0 - smoothstep(10.0, 11.2, wq.y));
        float mull = (1.0 - smoothstep(0.1, 0.5, abs(wq.x - 3.8))) + (1.0 - smoothstep(0.1, 0.5, abs(wq.y - 6.4)));
        win *= 1.0 - 0.18 * clamp(mull, 0.0, 1.0);
        float sh = (1.0 - occl) * mix(0.5, 1.0, win);
        vec3 c = paint(wood, vec3(0.0, 1.0, 0.0), sh, 1.0 - contact * 0.7);
        // the focused light of the water ball, with a hint of a rainbow fringe
        vec3 cc = vec3(1.0, 0.84, 0.48) * caustic * caustic * 1.5;
        float ring = smoothstep(0.30, 0.38, d) * (1.0 - smoothstep(0.38, 0.47, d)) * (1.0 - island);
        cc += vec3(0.25, 0.10, 0.35) * ring * 0.25 + vec3(0.1, 0.25, 0.1) * smoothstep(0.24, 0.31, d) * (1.0 - smoothstep(0.31, 0.37, d)) * (1.0 - island) * 0.3;
        c += cc * (1.0 - base);
        // a pool of warm light from the side window, falling off toward the edges
        float pool = 1.0 - smoothstep(1.5, 7.0, length(P.xz - vec2(-1.2, 0.6)));
        c *= mix(0.82, 1.06, pool);
        c = mix(c, vec3(0.62, 0.50, 0.42), smoothstep(5.0, 10.0, length(P.xz)) * 0.5);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
}

// --- turned wooden base with varnish and the brass plaque
export function woodMaterial(tex, shared) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, map: { value: tex }, uCam: { value: new THREE.Vector3() } },
    vertexShader: `varying vec3 vW, vN; varying vec2 vUv; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vUv = uv; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform sampler2D map; uniform vec3 uCam;
      varying vec3 vW, vN; varying vec2 vUv;
      ${PAINT_GLSL}
      void main(){
        vec3 n = normalize(vN), v = normalize(uCam - vW);
        vec3 wood = texture2D(map, vec2(vUv.x * 2.0, vUv.y * 0.9)).rgb * 1.12;
        vec3 c = paint(wood, n, 1.0, 1.0);
        vec3 h = normalize(uSun + v);
        float spec = pow(max(dot(n, h), 0.0), 70.0) * 0.55 + pow(max(dot(n, h), 0.0), 12.0) * 0.08;
        float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        c += vec3(1.0, 0.92, 0.78) * spec + vec3(0.95, 0.88, 0.75) * fres * 0.22 * (0.5 + 0.5 * n.y);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
}

export function brassMaterial(tex, shared) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, map: { value: tex }, uCam: { value: new THREE.Vector3() } },
    transparent: true,
    vertexShader: `varying vec3 vW, vN; varying vec2 vUv; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vUv = uv; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform sampler2D map; uniform vec3 uCam;
      varying vec3 vW, vN; varying vec2 vUv;
      ${PAINT_GLSL}
      void main(){
        vec4 t = texture2D(map, vUv);
        if (t.a < 0.1) discard;
        vec3 n = normalize(vN), v = normalize(uCam - vW);
        vec3 r = reflect(-v, n);
        float d = max(dot(n, uSun), 0.0);
        vec3 c = t.rgb * (0.55 + 0.6 * d);
        float spec = pow(max(dot(r, uSun), 0.0), 30.0);
        c += vec3(1.0, 0.9, 0.6) * spec * 0.7 * t.rgb;
        c += t.rgb * 0.25 * smoothstep(-0.2, 0.6, r.y);
        gl_FragColor = vec4(c, t.a);
      }`,
  });
}

// --- full-screen copy of the scene render
export function quadMaterial(tex) {
  return new THREE.ShaderMaterial({
    uniforms: { tScene: { value: tex } },
    depthTest: false, depthWrite: false,
    vertexShader: `varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `uniform sampler2D tScene; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(tScene, vUv).rgb, 1.0); }`,
  });
}

// --- the glass sphere full of water: screen-space refraction with per-channel IOR,
// Fresnel reflection of the room (the sunny side window, the window behind, the sill) and the sun glint.
export const IOR = [1.318, 1.333, 1.352];
export function glassMaterial(tex, shared) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared, tScene: { value: tex }, uVP: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() }, uC: { value: new THREE.Vector3() },
      uIor: { value: new THREE.Vector3(...IOR) },
    },
    vertexShader: `varying vec3 vW, vN; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform sampler2D tScene; uniform mat4 uVP; uniform vec3 uCam, uC, uIor, uSun;
      varying vec3 vW, vN;
      vec2 proj(vec3 p){ vec4 c = uVP * vec4(p, 1.0); return clamp(c.xy / c.w * 0.5 + 0.5, 0.001, 0.999); }
      vec2 refr(vec3 P, vec3 V, vec3 N, vec3 F, float n){
        vec3 d = refract(V, N, 1.0 / n);
        float t = max(0.0, dot(uC - P, F) / max(0.08, dot(d, F)));
        return proj(P + d * t);
      }
      float box(vec2 p, vec2 h, float s){ vec2 q = abs(p) - h; return 1.0 - smoothstep(-s, s, max(q.x, q.y)); }
      vec3 env(vec3 R){
        // the room around: warm plaster, the sill below
        vec3 c = mix(vec3(0.42, 0.30, 0.20), vec3(0.62, 0.56, 0.50), smoothstep(-0.35, 0.15, R.y));
        c = mix(c, vec3(0.80, 0.74, 0.66), smoothstep(0.1, 0.8, R.y));
        // the sunny side window (where the light comes from)
        vec3 lx = normalize(cross(vec3(0.0, 1.0, 0.0), uSun)), ly = cross(uSun, lx);
        float dl = dot(R, uSun);
        if (dl > 0.0) {
          vec2 q = vec2(dot(R, lx), dot(R, ly)) / dl;
          float w = box(q - vec2(0.0, 0.05), vec2(0.42, 0.62), 0.03);
          float mull = max(1.0 - smoothstep(0.018, 0.04, abs(q.x)), 1.0 - smoothstep(0.018, 0.04, abs(q.y - 0.18)));
          vec3 sky = mix(vec3(0.62, 0.80, 0.55) * 3.5, vec3(0.92, 0.96, 1.0) * 7.0, smoothstep(-0.25, 0.1, q.y));
          c = mix(c, mix(sky, vec3(0.9, 0.85, 0.75) * 1.2, mull), w);
        }
        // the window behind the globe (seen in the grazing rim)
        float back = box(vec2(R.x / max(0.2, -R.z), (R.y - 0.25) / max(0.2, -R.z)), vec2(0.75, 0.55), 0.08) * step(0.0, -R.z);
        vec3 bsky = mix(vec3(0.80, 0.88, 0.74) * 1.5, vec3(0.86, 0.93, 1.0) * 2.4, smoothstep(-0.25, 0.05, R.y));
        c = mix(c, bsky, back);
        return c;
      }
      void main(){
        vec3 N = normalize(vN);
        vec3 V = normalize(vW - uCam);
        float cosi = clamp(dot(-V, N), 0.0, 1.0);
        float rim = 1.0 - cosi;
        vec3 F = normalize(uC - uCam);
        // dispersion only toward the rim, where the glass is seen at a grazing angle
        float disp = smoothstep(0.35, 0.95, rim);
        vec3 col = vec3(texture2D(tScene, refr(vW, V, N, F, mix(uIor.y, uIor.x, disp))).r,
                        texture2D(tScene, refr(vW, V, N, F, uIor.y)).g,
                        texture2D(tScene, refr(vW, V, N, F, mix(uIor.y, uIor.z, disp))).b);
        // water + thick glass: faint aqua tint, darker toward the silhouette
        col *= mix(vec3(0.985, 1.0, 1.0), vec3(0.70, 0.84, 0.86), smoothstep(0.55, 1.0, rim));
        float fres = 0.03 + 0.97 * pow(rim, 5.0);
        vec3 R = reflect(V, N);
        vec3 refl = env(R);
        col = col * (1.0 - fres) + refl * fres;
        // a thin bright line where the glass thickness catches the light
        col += vec3(0.95, 0.97, 1.0) * smoothstep(0.86, 0.97, rim) * (1.0 - smoothstep(0.97, 1.0, rim)) * 0.22;
        float rs = max(dot(R, uSun), 0.0);
        col += vec3(1.0, 0.97, 0.9) * (pow(rs, 1400.0) * 7.0 + pow(rs, 90.0) * 0.25 + pow(rs, 16.0) * 0.06);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

// --- the far side of the water: the window view, as the water ball shows it (soft, magnified, bright)
export function innerSkyMaterial(tex, cyl) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, uC: { value: new THREE.Vector3() } },
    side: THREE.BackSide,
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform sampler2D map; uniform vec3 uC;
      varying vec3 vW;
      void main(){
        vec3 v = normalize(vW - cameraPosition);
        float h = vW.y - uC.y;
        // always look out of the window behind (the water ball gathers the brightest view)
        vec2 hz = normalize(mix(normalize(v.xz), vec2(0.0, -1.0), 0.7));
        vec3 d = normalize(vec3(hz.x * 0.55, v.y * 0.25 + 0.16 + h * 0.75, hz.y));
        // hit the backdrop cylinder (radius R around the globe axis)
        vec2 o = vW.xz - uC.xz, dd = d.xz;
        float a = dot(dd, dd), b = dot(o, dd), c = dot(o, o) - ${(cyl.R * cyl.R).toFixed(3)};
        float t = (-b + sqrt(max(0.0, b * b - a * c))) / max(1e-4, a);
        vec3 X = vW + d * t;
        float th = atan(X.x - uC.x, X.z - uC.z); if (th < 0.0) th += 6.2831853;
        vec2 uv = vec2(1.0 - (th - ${(cyl.start).toFixed(5)}) / ${cyl.arc.toFixed(5)}, (X.y - ${cyl.y0.toFixed(3)}) / ${cyl.h.toFixed(3)});
        uv.y = max(uv.y, 0.06);
        vec3 col = texture2D(map, uv, 2.5).rgb;
        col = mix(col * vec3(0.97, 1.02, 1.04) * 1.04, vec3(0.70, 0.84, 0.92), 0.22);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}
