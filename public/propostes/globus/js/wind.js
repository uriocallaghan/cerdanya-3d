// Wind layers: each altitude band blows its own way. Seeds and mist streaks make them visible.
import * as THREE from '../vendor/three.module.min.js';
import { EXAG } from './world.js';
import { shared, GLSL_NOISE, GLSL_HAZE } from './common.js';

// bands by real altitude (m a.s.l.); dir = where the wind blows TO (azimuth from north, clockwise)
export const BANDS = [
  { name: 'Brisa del Segre', sub: 'riu avall', lo: 0, hi: 1450, dir: 238, speed: 30 },
  { name: 'Vent de la plana', sub: 'cap a Puigcerdà', lo: 1450, hi: 1900, dir: 62, speed: 40 },
  { name: 'Tramuntaneta', sub: 'cap al Cadí', lo: 1900, hi: 2450, dir: 168, speed: 48 },
  { name: 'Vent de dalt', sub: 'cap al Carlit', lo: 2450, hi: 9999, dir: 336, speed: 56 },
];
export const bandOf = (alt) => (alt < 1450 ? 0 : alt < 1900 ? 1 : alt < 2450 ? 2 : 3);
export const dirVec = (deg) => [Math.sin(deg * Math.PI / 180), -Math.cos(deg * Math.PI / 180)];

export class Wind {
  constructor(scene, reduced) {
    this.speedK = reduced ? 0.55 : 1;
    this.offsets = BANDS.map(() => new THREE.Vector2());
    this.vel = BANDS.map((b) => { const [x, z] = dirVec(b.dir); return new THREE.Vector2(x * b.speed * this.speedK, z * b.speed * this.speedK); });
    // ---- dandelion seeds around the balloon
    const N = 520, base = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      base[i * 4] = Math.random(); base[i * 4 + 1] = Math.random();
      base[i * 4 + 2] = Math.random(); // vertical position in the box
      base[i * 4 + 3] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    g.setAttribute('seed', new THREE.BufferAttribute(base, 4));
    this.uniforms = {
      center: { value: new THREE.Vector3() }, box: { value: new THREE.Vector3(520, 420, 520) },
      offs: { value: this.offsets }, time: shared.time, pxScale: { value: 400 }, sunDir: shared.sunDir,
    };
    const m = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */`
        attribute vec4 seed;
        uniform vec3 center, box; uniform vec2 offs[4]; uniform float time, pxScale;
        varying float vA, vRot;
        void main(){
          float y = center.y + (seed.z - .5) * box.y * 2.;
          float alt = y / ${EXAG.toFixed(2)};
          int b = alt < 1450. ? 0 : alt < 1900. ? 1 : alt < 2450. ? 2 : 3;
          vec2 o = offs[b];
          vec2 rel = mod(seed.xy * box.xz * 2. + o - center.xz + box.xz, box.xz * 2.) - box.xz;
          vec3 p = vec3(center.x + rel.x, y + sin(time * .7 + seed.w * 30.) * 6., center.z + rel.y);
          vec4 mv = viewMatrix * vec4(p, 1.);
          float d = -mv.z;
          float edge = 1. - smoothstep(.75, 1., max(abs(rel.x) / box.x, abs(rel.y) / box.z));
          vA = edge * smoothstep(8., 30., d) * (1. - smoothstep(380., 600., d));
          vRot = seed.w * 6.28 + time * (.3 + seed.w);
          gl_PointSize = clamp(pxScale * 4. / d, 0., 64.);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        varying float vA, vRot;
        void main(){
          vec2 q = gl_PointCoord - .5;
          float c = cos(vRot), s = sin(vRot);
          q = mat2(c, -s, s, c) * q;
          float r = length(q);
          float ang = atan(q.y, q.x);
          float rays = pow(abs(cos(ang * 6.)), 18.) * smoothstep(.5, .15, r) * smoothstep(.02, .08, r);
          float puff = smoothstep(.5, .2, r) * .25;
          float core = smoothstep(.07, .03, length(q + vec2(0., .02)));
          float a = clamp(rays * .9 + puff + core, 0., 1.) * vA;
          if (a < .02) discard;
          vec3 col = mix(vec3(1., .99, .94), vec3(.62, .5, .38), core);
          gl_FragColor = vec4(col * a, a);
        }`,
      transparent: true, depthWrite: false, premultipliedAlpha: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    scene.add(this.points);

    // ---- mist streaks: long soft ribbons drawn along each band's wind
    const S = 44;
    const sg = new THREE.InstancedBufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    sg.setIndex([0, 1, 2, 0, 2, 3]);
    const sa = new Float32Array(S * 4);
    for (let i = 0; i < S; i++) { sa[i * 4] = Math.random(); sa[i * 4 + 1] = Math.random(); sa[i * 4 + 2] = i % 4; sa[i * 4 + 3] = Math.random(); }
    sg.setAttribute('iS', new THREE.InstancedBufferAttribute(sa, 4));
    sg.instanceCount = S;
    this.sUniforms = { center: { value: new THREE.Vector3() }, offs: { value: this.offsets }, dirs: { value: this.vel.map((v) => v.clone().normalize()) }, time: shared.time, sunDir: shared.sunDir, focus: { value: 1 } };
    const sm = new THREE.ShaderMaterial({
      uniforms: this.sUniforms,
      vertexShader: /* glsl */`
        attribute vec4 iS;
        uniform vec3 center; uniform vec2 offs[4]; uniform vec2 dirs[4]; uniform float time, focus;
        varying vec2 vUv; varying float vA; varying vec3 vW;
        void main(){
          int b = int(iS.z + .5);
          float mids[4] = float[4](1330., 1680., 2180., 2800.);
          float y = (mids[b] + (iS.w - .5) * 220.) * ${EXAG.toFixed(2)};
          vec2 box = vec2(5200.);
          vec2 rel = mod(iS.xy * box * 2. + offs[b] - center.xz + box, box * 2.) - box;
          vec3 c = vec3(center.x + rel.x, y, center.z + rel.y);
          vec3 dir = vec3(dirs[b].x, 0., dirs[b].y);
          vec3 toCam = normalize(cameraPosition - c);
          vec3 side = normalize(cross(dir, toCam));
          float L = 700. + iS.w * 800., T = 70. + iS.x * 60.;
          vec3 wp = c + dir * position.x * L + side * position.y * T;
          vUv = position.xy;
          float d = length(cameraPosition - c);
          vA = (1. - smoothstep(.7, 1., length(rel) / box.x)) * smoothstep(60., 400., d) * (.55 + .45 * focus);
          vW = wp;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.);
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying float vA; varying vec3 vW;
        uniform float time;
        ${GLSL_NOISE}
        ${GLSL_HAZE}
        void main(){
          float n = vnoise(vec2(vUv.x * 3. - time * .2, vUv.y * 2.) + vW.xz * .001);
          float a = (1. - smoothstep(.2, 1., abs(vUv.y))) * (1. - smoothstep(.3, 1., abs(vUv.x))) * (.45 + .55 * n) * vA * .62;
          vec3 V = vW - cameraPosition; float d = length(V);
          vec3 c = mix(vec3(.97, .98, 1.), hazeColor(V / d), hazeAmount(d, cameraPosition.y) * .5);
          gl_FragColor = vec4(c * a, a);
        }`,
      transparent: true, depthWrite: false, premultipliedAlpha: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.streaks = new THREE.Mesh(sg, sm);
    this.streaks.frustumCulled = false;
    this.streaks.renderOrder = 4;
    scene.add(this.streaks);
  }
  // per frame: advance each band's offset
  step(dt) { for (let i = 0; i < 4; i++) this.offsets[i].addScaledVector(this.vel[i], dt); }
  setCenter(v) { this.uniforms.center.value.copy(v); this.sUniforms.center.value.copy(v); }
}
