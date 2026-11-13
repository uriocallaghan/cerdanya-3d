// Morning sky dome, layered-billboard cumulus, birds.
import * as THREE from '../vendor/three.module.min.js';
import { shared, GLSL_NOISE, GLSL_HAZE } from './common.js';
import { lngLatToWorld, EXAG } from './world.js';

export function makeSky() {
  const g = new THREE.SphereGeometry(1, 48, 24);
  const m = new THREE.ShaderMaterial({
    uniforms: { sunDir: shared.sunDir },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      ${GLSL_HAZE}
      void main(){
        vec3 d = normalize(vDir);
        float el = d.y;
        vec3 hz = hazeColor(d);
        vec3 mid = vec3(.52, .74, .94), zen = vec3(.25, .56, .88);
        vec3 c = mix(hz, mid, smoothstep(.0, .2, el));
        c = mix(c, zen, smoothstep(.18, .75, el));
        float s = max(dot(d, sunDir), 0.);
        c += vec3(1., .86, .6) * (pow(s, 6.) * .22 + pow(s, 60.) * .35);
        c = mix(c, vec3(1., .99, .93), smoothstep(.9993, .9996, s));
        if (el < 0.) c = mix(hz, mix(hz, vec3(.72, .8, .9), .3), smoothstep(0., -.3, el));
        gl_FragColor = vec4(c, 1.);
      }`,
    side: THREE.BackSide, depthWrite: false, depthTest: false,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.scale.setScalar(1000);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

// ------------------------------------------------------------ clouds
function puffTexture() {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s;
  const g = c.getContext('2d');
  // a bumpy cauliflower blob: overlapping soft discs
  const rnd = mulberry(7);
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2, r = 18 + rnd() * 22, d = rnd() * 26;
    const x = s / 2 + Math.cos(a) * d, y = s / 2 + Math.sin(a) * d * 0.85;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.65, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
export function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export class Clouds {
  constructor(scene) {
    const rnd = mulberry(42);
    const clouds = [];
    const add = (lng, lat, R, T, base) => { const [x, z] = lngLatToWorld(lng, lat); clouds.push({ x, z, R, T, base: base * EXAG }); };
    // towering cumulus standing behind the ranges all around the valley (anime-sky giants)
    const giants = [
      [1.70, 42.18, 5200, 7600], [1.92, 42.14, 6000, 9000], [2.18, 42.24, 5000, 7000], [2.36, 42.40, 5600, 8200],
      [2.30, 42.62, 5000, 6800], [2.02, 42.76, 6000, 8600], [1.74, 42.74, 5200, 7200], [1.40, 42.58, 5600, 8000],
      [1.36, 42.36, 5000, 7000], [1.50, 42.20, 4600, 6200],
    ];
    for (const [lng, lat, R, T] of giants) add(lng, lat, R, T, 3000 + rnd() * 300);
    // middling cumulus over the Cadí, Puigmal and Carlit
    add(1.80, 42.285, 2600, 3800, 3150); add(2.10, 42.37, 2400, 3400, 3250); add(1.95, 42.585, 2600, 3600, 3200);
    add(1.62, 42.31, 2200, 3000, 3250); add(2.12, 42.55, 2000, 2800, 3300);
    // fair-weather puffs over the valley
    for (let i = 0; i < 14; i++) {
      const lng = 1.6 + rnd() * 0.55, lat = 42.3 + rnd() * 0.3;
      add(lng, lat, 600 + rnd() * 800, 500 + rnd() * 800, 3350 + rnd() * 400);
    }
    const puffs = [];
    for (const c of clouds) {
      const n = Math.round(9 + Math.min(34, c.T / 230));
      for (let k = 0; k < n; k++) {
        const t = Math.pow(rnd(), 1.4);
        const rad = c.R * (1 - 0.6 * t);
        const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * rad * 0.62;
        const size = c.R * (0.62 - 0.28 * t) * (0.75 + rnd() * 0.5);
        const y = c.base + t * c.T + size * 0.35;
        puffs.push({ x: c.x + Math.cos(a) * d, y, z: c.z + Math.sin(a) * d * 0.8, s: size, base: c.base, top: c.base + c.T + c.R * .4, seed: rnd() });
      }
    }
    this.puffs = puffs;
    const N = puffs.length;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
    this.aExt = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
    this.aPos.setUsage(THREE.DynamicDrawUsage); this.aExt.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.aPos); geo.setAttribute('iExt', this.aExt);
    geo.instanceCount = N;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: puffTexture() }, sunDir: shared.sunDir, time: shared.time },
      vertexShader: /* glsl */`
        attribute vec4 iPos; attribute vec4 iExt;
        varying vec2 vUv; varying vec3 vN; varying float vH, vFade; varying vec3 vWorld;
        uniform float time;
        void main(){
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 c = iPos.xyz + vec3(sin(time * .01 + iExt.w * 6.) * 60., 0., 0.);
          float s = iPos.w;
          vec3 wp = c + (right * position.x + up * position.y) * s;
          vUv = position.xy;
          vec3 toCam = normalize(cameraPosition - c);
          vN = normalize(right * position.x * .8 + up * position.y * .9 + toCam * .55);
          vH = clamp((wp.y - iExt.x) / max(1., iExt.y - iExt.x), 0., 1.);
          float dc = length(cameraPosition - c);
          vFade = smoothstep(s * .6, s * 1.6, dc);
          vWorld = wp;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.);
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D map;
        varying vec2 vUv; varying vec3 vN; varying float vH, vFade; varying vec3 vWorld;
        ${GLSL_HAZE}
        void main(){
          vec4 t = texture(map, vUv * .5 + .5);
          float a = smoothstep(.28, .62, t.a);
          if (a < .01) discard;
          float l = dot(normalize(vN), sunDir) * .5 + .5;
          vec3 under = vec3(.66, .67, .84), midc = vec3(.86, .87, .95), lit = vec3(1., .985, .95);
          float band = smoothstep(.38, .52, l);
          vec3 c = mix(under, midc, smoothstep(.15, .45, l));
          c = mix(c, lit, band);
          c = mix(c * vec3(.86, .87, .97), c, smoothstep(.0, .35, vH));     // lilac undersides
          c += vec3(.06, .04, 0.) * smoothstep(.75, .95, l);                // warm sunny tops
          // flat-ish bases
          a *= smoothstep(-.02, .06, vH + vUv.y * .02) ;
          vec3 V = vWorld - cameraPosition; float d = length(V);
          c = mix(c, hazeColor(V / d), clamp(1. - exp(-pow(d / 70000., 1.4)), 0., .85));
          a *= vFade;
          gl_FragColor = vec4(c * a, a);
        }`,
      transparent: true, depthWrite: false, premultipliedAlpha: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
    this.order = puffs.map((_, i) => i);
    this.dist = new Float32Array(N);
    this.frame = 0;
    this.sort(new THREE.Vector3());
  }
  sort(cam) {
    const P = this.puffs, D = this.dist;
    for (let i = 0; i < P.length; i++) { const p = P[i]; D[i] = (p.x - cam.x) ** 2 + (p.y - cam.y) ** 2 + (p.z - cam.z) ** 2; }
    this.order.sort((a, b) => D[b] - D[a]);
    const ap = this.aPos.array, ae = this.aExt.array;
    for (let k = 0; k < this.order.length; k++) {
      const p = P[this.order[k]];
      ap[k * 4] = p.x; ap[k * 4 + 1] = p.y; ap[k * 4 + 2] = p.z; ap[k * 4 + 3] = p.s;
      ae[k * 4] = p.base; ae[k * 4 + 1] = p.top; ae[k * 4 + 2] = 0; ae[k * 4 + 3] = p.seed;
    }
    this.aPos.needsUpdate = true; this.aExt.needsUpdate = true;
  }
  update(cam) { if ((this.frame++ % 6) === 0) this.sort(cam); }
}

// ------------------------------------------------------------ birds
export class Birds {
  constructor(scene) {
    const N = 9;
    const geo = new THREE.InstancedBufferGeometry();
    // two wings: x in [-1,1]; tip flag in uv
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.25, -1, 0, 0, 0, 0, -0.35, 0, 0, 0.25, 1, 0, 0, 0, 0, -0.35], 3));
    this.aB = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
    for (let i = 0; i < N; i++) { this.aB.array[i * 4] = Math.random() * 6.28; this.aB.array[i * 4 + 1] = 0.5 + Math.random(); this.aB.array[i * 4 + 2] = (Math.random() - 0.5); this.aB.array[i * 4 + 3] = Math.random(); }
    geo.setAttribute('iB', this.aB);
    geo.instanceCount = N;
    this.uniforms = { center: { value: new THREE.Vector3() }, time: shared.time };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */`
        attribute vec4 iB; uniform vec3 center; uniform float time;
        void main(){
          float ph = iB.x, r = 260. + iB.y * 160.;
          float ang = time * (.09 + iB.w * .05) + ph;
          vec3 c = center + vec3(cos(ang) * r, 70. + iB.z * 90. + sin(time * .3 + ph) * 10., sin(ang) * r * .8);
          vec3 fwd = normalize(vec3(-sin(ang), 0., cos(ang) * .8));
          vec3 side = normalize(cross(vec3(0., 1., 0.), fwd));
          float flap = sin(time * 9. + ph * 3.) * abs(position.x) * .55;
          float span = 1.6;
          vec3 p = c + side * position.x * span + fwd * position.z * span + vec3(0., flap * span, 0.);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
        }`,
      fragmentShader: `void main(){ gl_FragColor = vec4(.24, .26, .36, 1.); }`,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
}
