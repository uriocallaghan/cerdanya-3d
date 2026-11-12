// Storybook extras: the river pouring off the edge of the island, and a few
// crumbs of rock that float beside it.
import * as THREE from './vendor/three.module.min.js';
import { paint, hex, U } from './paint.js';
import { Kit, fir } from './things.js';

const rng = (seed) => { let s = seed >>> 0; return () => ((s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0), ((s ^ (s >>> 13)) >>> 0) / 4294967296); };

/** a ribbon of water falling from `spout` ({x, y, z, ox, oz}: a point on the cliff edge and the outward direction) */
export function makeWaterfall(spout) {
  const N = 14, W = 0.34, pos = [], uv = [], index = [];
  const tx = -spout.oz, tz = spout.ox; // along the cliff
  for (let i = 0; i <= N; i++) {
    const t = i / N, out = 0.12 + t * 0.9 + t * t * 0.5, y = spout.y - 0.03 - t * t * 9.5 - t * 1.2, w = W * (1 + t * 1.6);
    for (const s of [-1, 1]) { pos.push(spout.x + spout.ox * out + tx * w * s, y, spout.z + spout.oz * out + tz * w * s); uv.push(s * 0.5 + 0.5, t); }
    if (i < N) { const a = i * 2; index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2)); g.setIndex(index);
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uNoise: U.uNoise }, side: THREE.DoubleSide,
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform float uTime; uniform sampler2D uNoise;
      float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      void main() {
        float streak = texture2D(uNoise, vec2(vUv.x * 0.9, vUv.y * 0.55 - uTime * 0.22)).g;
        float edge = abs(vUv.x - 0.5) * 2.0;
        float keep = (1.0 - smoothstep(0.45, 1.0, vUv.y)) * (1.0 - smoothstep(0.75, 1.0, edge + (streak - 0.5) * 0.5));
        if (ign(gl_FragCoord.xy) > keep * 1.3) discard;                    // the water thins out into spray
        vec3 c = mix(vec3(0.45, 0.76, 0.95), vec3(1.0), step(0.52, streak + vUv.y * 0.35));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
  return mesh;
}

/** little islands of rock with a tuft of grass (and sometimes a fir) drifting beside the big one */
export function makeCrumbs(sizeKm) {
  const R = rng(4242), group = new THREE.Group(), list = [];
  const grass = hex('#8fca5b'), grass2 = hex('#b4d665'), soil = hex('#c99a5b'), rock = hex('#8f84b4'), deep = hex('#6a66a6');
  const mat = paint({ vertexColors: true, flat: true, lit: 0.05, hi: 0.75, grain: 0 }), firGeo = fir(), firMat = paint({ vertexColors: true, lit: 0.15, hi: 0.8, grain: 0.02 });
  const spots = [[0.35, 2.2], [1.25, 1.2], [2.3, 1.6], [2.95, 0.9], [3.75, 2.0], [4.5, 1.1], [5.3, 1.5], [5.95, 0.8]];
  for (const [a, s] of spots) {
    const k = new Kit(), seed = Math.floor(R() * 1e6), jag = rng(seed);
    const bump = new Map();
    k.blob({ detail: 1, colour: (ny) => (ny > 0.42 ? (jag() > 0.5 ? grass : grass2) : ny > 0.1 ? soil : ny > -0.45 ? rock : deep) });
    // squash the top flat, pull the bottom into a point, and knock the corners about
    for (let i = 0; i < k.p.length; i += 3) {
      const key = `${k.p[i].toFixed(3)},${k.p[i + 1].toFixed(3)},${k.p[i + 2].toFixed(3)}`;
      let b = bump.get(key); if (b === undefined) { b = 0.78 + jag() * 0.44; bump.set(key, b); }
      const y = k.p[i + 1], taper = y < 0 ? 1 + y * 0.55 : 1;
      k.p[i] *= b * taper; k.p[i + 2] *= b * taper; k.p[i + 1] = y > 0 ? y * 0.3 : y * 1.5 * b;
    }
    const m = new THREE.Mesh(k.build(), mat);
    const rad = 1.2 + R() * 0.16, x = Math.cos(a) * sizeKm[0] * 0.5 * rad, z = Math.sin(a) * sizeKm[1] * 0.5 * rad, y = -3.2 + R() * 3.6;
    m.position.set(x, y, z); m.scale.setScalar(s); m.rotation.y = R() * 6;
    if (s > 1) for (let i = 0; i < Math.round(s * 1.6); i++) {
      const t = new THREE.Mesh(firGeo, firMat), aa = R() * 6.28, rr = R() * 0.5;
      t.position.set(Math.cos(aa) * rr, 0.22, Math.sin(aa) * rr); t.scale.setScalar((0.34 + R() * 0.14) / s); m.add(t);
    }
    group.add(m); list.push({ m, y, ph: R() * 6.28, sp: 0.25 + R() * 0.2 });
  }
  return { group, update(time) { for (const c of list) { c.m.position.y = c.y + Math.sin(time * c.sp + c.ph) * 0.22; } } };
}

/** hot-air balloons idling over the plain; `anchors` are ground points ({x, y, z}) to circle above */
export function makeBalloons(anchors) {
  const group = new THREE.Group(), list = [];
  const mat = paint({ vertexColors: true, lit: 0.12, hi: 0.82, grain: 0 });
  const COLOURS = [['#e8533f', '#fff3d6'], ['#f4b83a', '#e8533f'], ['#3f8fe0', '#fff3d6'], ['#f08fb0', '#fff3d6']];
  anchors.forEach((a, n) => {
    const k = new Kit(), [c1, c2] = COLOURS[n % COLOURS.length].map(hex), basket = hex('#8a5c3c');
    k.blob({ detail: 2, colour: (ny, mid) => (mid[1] > 0.86 || Math.floor((Math.atan2(mid[2], mid[0]) / (Math.PI * 2) + 0.5) * 10) % 2 ? c1 : c2) });
    for (let i = 0; i < k.p.length; i += 3) { const y = k.p[i + 1]; if (y < 0) { const t = 1 + y * 0.62; k.p[i] *= t; k.p[i + 2] *= t; k.p[i + 1] = y * 1.3; } } // the envelope narrows to its mouth
    k.box({ y: -1.95, w: 0.34, h: 0.26, d: 0.34, col: basket, bottom: true });
    for (const [x, z] of [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]]) k.box({ x, z, y: -1.7, w: 0.03, h: 0.45, d: 0.03, col: basket });
    const m = new THREE.Mesh(k.build(), mat); m.scale.setScalar(0.42 + (n % 3) * 0.06);
    group.add(m); list.push({ m, a, ph: n * 2.1, r: 2.2 + n * 0.9, sp: (n % 2 ? -1 : 1) * (0.02 + n * 0.004), h: 2.5 + (n % 3) * 0.45 });
  });
  return { group, update(time) { for (const b of list) { const t = time * b.sp + b.ph; b.m.position.set(b.a.x + Math.cos(t) * b.r * 1.5, b.a.y + b.h + Math.sin(time * 0.3 + b.ph) * 0.18, b.a.z + Math.sin(t) * b.r * 0.7); b.m.rotation.y = t * 0.6; } } };
}
