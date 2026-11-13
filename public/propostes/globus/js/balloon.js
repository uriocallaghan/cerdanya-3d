// The balloon: striped fabric envelope, wicker basket, ropes, burner and flame.
import * as THREE from '../vendor/three.module.min.js';
import { shared, GLSL_NOISE, GLSL_HAZE } from './common.js';

const PROFILE = [
  [1.55, 4.7], [2.2, 5.5], [3.3, 6.6], [4.8, 8.0], [6.3, 9.7], [7.5, 11.6], [8.3, 13.6], [8.7, 15.6],
  [8.7, 17.4], [8.3, 19.2], [7.4, 20.9], [6.0, 22.3], [4.2, 23.4], [2.1, 24.1], [0.0, 24.35],
];

function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export function envelopeGeometry(seg = 64, rows = 40) {
  const curve = new THREE.SplineCurve(PROFILE.map(([r, y]) => new THREE.Vector2(r, y)));
  const pts = curve.getPoints(rows);
  pts[pts.length - 1].x = 0.001;
  const g = new THREE.LatheGeometry(pts, seg);
  g.computeVertexNormals();
  return g;
}

const ENV_VERT = /* glsl */`
varying vec3 vN; varying vec3 vL; varying vec3 vW;
void main(){
  vL = position;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.);
  vW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const ENV_FRAG = /* glsl */`
uniform vec3 cA, cB, cC, cD;
uniform float burn, time, hazeOn;
varying vec3 vN; varying vec3 vL; varying vec3 vW;
${GLSL_NOISE}
${GLSL_HAZE}
void main(){
  float ang = atan(vL.z, vL.x) / 6.2831853 + .5;
  float y = vL.y;
  float g = ang * 16.;
  float gi = floor(g), gf = fract(g);
  // antialiased painted pattern: blue crown, stripes, a scalloped equator band, stripes, red skirt
  float aG = 3.14159 * fwidth(g) * .8;
  float odd = 1. - smoothstep(-aG, aG, sin(3.14159 * g));
  float aY = fwidth(y) * .8 + .002;
  #define ABOVE(y0) smoothstep((y0) - aY, (y0) + aY, y)
  float scal = 12.55 - .75 * sin(gf * 3.14159);
  vec3 col = cB * .92;
  col = mix(col, mix(cB, cA, odd), ABOVE(6.1));
  col = mix(col, cD, ABOVE(11.0));
  col = mix(col, cC, ABOVE(11.25));
  col = mix(col, cA, ABOVE(scal));
  col = mix(col, mix(cA, cB, odd), ABOVE(12.6));
  col = mix(col, cA, ABOVE(20.7));
  col = mix(col, cC, ABOVE(21.6));
  vec2 dp = vec2(gf - .5, (y - 22.9) * .55);
  float aD = fwidth(length(dp)) + .001;
  col = mix(col, cD, (1. - smoothstep(.17 - aD, .17 + aD, length(dp))) * ABOVE(21.6) * (1. - ABOVE(24.)));

  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  // gore bulge + load tapes + seams
  float bulge = .9 + .1 * sin(gf * 3.14159);
  float tape = smoothstep(.0, .035, gf) * smoothstep(1., .965, gf);
  float seam = smoothstep(.0, .05, abs(fract(y / 1.55) - .5) * 2. - .9);
  float ndl = dot(N, sunDir);
  float w = ndl * .5 + .5;
  float lit = smoothstep(.36, .5, w + (gf - .5) * .06);
  float hi = smoothstep(.8, .9, w);
  vec3 shadeC = col * vec3(.7, .7, .9) + vec3(.04, .04, .1);
  vec3 litC = col * vec3(1.04, 1.0, .93) * (1. + hi * .08);
  shadeC *= .9 + .1 * smoothstep(6., 18., y);   // cooler, deeper towards the mouth
  vec3 c = mix(shadeC, litC, lit) * bulge;
  c *= mix(.84, 1., smoothstep(5., 13., y));                 // deeper towards the mouth
  c += vec3(.02, .04, .09) * max(N.y, 0.) * (1. - lit * .5); // sky light on the crown
  c *= mix(.86, 1., tape);
  c *= mix(.93, 1., 1. - seam * .5);
  vec3 V = normalize(cameraPosition - vW);
  float fr = pow(1. - max(dot(N, V), 0.), 3.);
  c += vec3(1., .9, .7) * fr * .18 * lit;
  // light through the fabric, seen from inside / against the sun
  float trans = max(0., -ndl);
  if (!gl_FrontFacing) {
    c = col * (.35 + .45 * smoothstep(-.2, .6, dot(-N, sunDir))) * bulge * mix(.8, 1., tape);
    c += col * vec3(1., .65, .3) * burn * .9;
  } else {
    c += col * trans * .12;
  }
  // burner glow near the mouth
  c += vec3(1., .55, .2) * burn * smoothstep(9., 4.7, y) * .35;
  if (hazeOn > .5) {
    vec3 Vd = vW - cameraPosition; float d = length(Vd);
    c = mix(c, hazeColor(Vd / d), hazeAmount(d, cameraPosition.y));
  }
  gl_FragColor = vec4(c, 1.);
}`;

export function envelopeMaterial(palette, hazeOn = false) {
  return new THREE.ShaderMaterial({
    uniforms: {
      cA: { value: new THREE.Color(palette[0]) }, cB: { value: new THREE.Color(palette[1]) },
      cC: { value: new THREE.Color(palette[2]) }, cD: { value: new THREE.Color(palette[3]) },
      burn: { value: 0 }, time: shared.time, sunDir: shared.sunDir, hazeOn: { value: hazeOn ? 1 : 0 },
    },
    vertexShader: ENV_VERT, fragmentShader: ENV_FRAG, side: THREE.DoubleSide,
  });
}

// generic soft-toon material for the hardware (wicker, suede, steel)
const TOON_FRAG = /* glsl */`
uniform vec3 base; uniform float kind, burn;
varying vec3 vN; varying vec3 vL; varying vec3 vW; varying vec2 vUv;
${GLSL_NOISE}
uniform vec3 sunDir;
void main(){
  vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
  vec3 col = base;
  if (kind > .5 && kind < 1.5) {
    // wicker: rounded horizontal weavers going over and under vertical stakes
    float u = (abs(N.x) > abs(N.z) ? vL.z : vL.x) * 24.;
    float v = vL.y * 52.;
    float row = floor(v), sh = mod(row, 2.) * .5;
    float bump = sin(3.14159 * fract(v));
    float over = .7 + .3 * sin(6.2832 * (u + sh));
    col *= .5 + .5 * pow(bump, .7) * over;
    col *= .92 + .16 * hash12(vec2(row, floor(u + sh)));
  } else if (kind > 1.5 && kind < 2.5) {
    // suede/leather: soft mottling + a stitched seam catching the light
    col *= .92 + .12 * vnoise(vL.xy * 40. + vL.z * 30.);
    col *= .78 + .32 * (N.y * .5 + .5);
    col = mix(col, col * 1.3 + .06, smoothstep(.8, .97, N.y) * .6);
  } else if (kind > 2.5) {
    // brushed metal
    col *= .9 + .2 * smoothstep(.3, 1., N.y * .5 + .5);
  }
  float ndl = dot(N, sunDir);
  float lit = smoothstep(-.05, .2, ndl);
  // foreground objects: generous warm bounce in the shade so they stay readable
  vec3 shade = col * vec3(.86, .8, .86) + vec3(.045, .035, .05);
  vec3 c = mix(shade, col * vec3(1.08, 1.03, .94), lit);
  c += vec3(.03, .04, .07) * N.y;
  c += col * vec3(.12, .1, .04) * max(-N.y, 0.);
  vec3 nv = normalize((viewMatrix * vec4(N, 0.)).xyz);
  c *= .74 + .3 * abs(nv.z);
  c += vec3(1., .6, .25) * burn * .25 * smoothstep(1.5, 3.2, vW.y);
  gl_FragColor = vec4(c, 1.);
}`;
const TOON_VERT = /* glsl */`
varying vec3 vN; varying vec3 vL; varying vec3 vW; varying vec2 vUv;
void main(){
  vL = position; vUv = uv;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.);
  vW = (modelMatrix * vec4(position, 1.)).xyz - (modelMatrix * vec4(0., 0., 0., 1.)).xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const toon = (hex, kind = 0, burnU) => new THREE.ShaderMaterial({
  uniforms: { base: { value: new THREE.Color(hex) }, kind: { value: kind }, sunDir: shared.sunDir, burn: burnU },
  vertexShader: TOON_VERT, fragmentShader: TOON_FRAG, side: THREE.DoubleSide,
});

function tube(a, b, r, mat, seg = 8) {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r, r, d.length(), seg, 1, true);
  const m = new THREE.Mesh(g, mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}

export class Balloon {
  constructor() {
    this.group = new THREE.Group();        // swings from the load ring
    this.burnU = { value: 0 };
    const env = envelopeMaterial(['#fbf0d6', '#e65a43', '#5aa6e0', '#f3c450']);
    env.uniforms.burn = this.burnU;
    this.envMat = env;
    const envelope = new THREE.Mesh(envelopeGeometry(72, 46), env);
    this.group.add(envelope);

    const wicker = toon('#d9a865', 1, this.burnU), suede = toon('#d29a68', 2, this.burnU), sleeve = toon('#b07a4e', 2, this.burnU);
    const steel = toon('#c3c7cf', 3, this.burnU), rope = toon('#d9c7a0', 2, this.burnU), dark = toon('#5c4433', 2, this.burnU), tank = toon('#c9604a', 3, this.burnU);
    // basket walls (open top)
    const bw = 1.3, bh = 1.12;
    const walls = new THREE.BoxGeometry(bw, bh, bw, 1, 1, 1);
    // remove top face (indices 12..17 are +y)
    const idx = Array.from(walls.index.array); idx.splice(12, 6); walls.setIndex(idx);
    const basket = new THREE.Mesh(walls, wicker); basket.position.y = bh / 2;
    this.group.add(basket);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(bw * .98, bw * .98).rotateX(-Math.PI / 2), dark); floor.position.y = 0.03;
    this.group.add(floor);
    // padded suede rim
    const h2 = bw / 2, R = 0.04;
    const C = [[-h2, -h2], [h2, -h2], [h2, h2], [-h2, h2]];
    for (let i = 0; i < 4; i++) {
      const [x0, z0] = C[i], [x1, z1] = C[(i + 1) % 4];
      this.group.add(tube(new THREE.Vector3(x0, bh, z0), new THREE.Vector3(x1, bh, z1), R, suede, 10));
      const s = new THREE.Mesh(new THREE.SphereGeometry(R, 10, 8), suede); s.position.set(x0, bh, z0); this.group.add(s);
    }
    // corner poles in blue sleeves up to the burner frame
    const fy = 3.0, fr = 0.42;
    for (const [x, z] of C) {
      this.group.add(tube(new THREE.Vector3(x * .96, bh, z * .96), new THREE.Vector3(Math.sign(x) * fr, fy, Math.sign(z) * fr), 0.024, sleeve, 10));
    }
    // burner frame + double burner
    for (let i = 0; i < 4; i++) {
      const [x0, z0] = C[i], [x1, z1] = C[(i + 1) % 4];
      this.group.add(tube(new THREE.Vector3(Math.sign(x0) * fr, fy, Math.sign(z0) * fr), new THREE.Vector3(Math.sign(x1) * fr, fy, Math.sign(z1) * fr), 0.025, steel, 6));
    }
    for (const dx of [-0.13, 0.13]) {
      const can = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.42, 14), steel); can.position.set(dx, fy + 0.18, 0); this.group.add(can);
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.022, 6, 16).rotateX(Math.PI / 2), steel); coil.position.set(dx, fy + 0.3, 0); this.group.add(coil);
    }
    // gas tanks in two corners
    for (const [x, z] of [[-0.42, -0.42], [0.42, 0.42]]) {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.85, 14), tank); t.position.set(x, 0.45, z); this.group.add(t);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), tank); cap.position.set(x, 0.875, z); this.group.add(cap);
    }
    // cables: frame corners -> mouth ring
    const mouth = [];
    for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; mouth.push(new THREE.Vector3(Math.cos(a) * 1.55, 4.7, Math.sin(a) * 1.55)); }
    for (let k = 0; k < 16; k++) {
      const m = mouth[k];
      const cx = Math.sign(m.x || 1) * fr, cz = Math.sign(m.z || 1) * fr;
      this.group.add(tube(new THREE.Vector3(cx, fy, cz), m, 0.012, steel, 4));
    }
    // a coiled drop line and a little pennant of bunting on one side
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.035, 6, 18), rope);
    coil.position.set(h2 + 0.04, 0.78, 0.1); coil.rotation.y = Math.PI / 2; this.group.add(coil);
    // a little bunch of wildflowers tied to the front rim with a red ribbon
    const stem = toon('#5c9a48', 2, this.burnU);
    const flowerCols = ['#e0533d', '#f6d24a', '#fbf6ea', '#5f8fe0', '#e0533d', '#c98ad8', '#fbf6ea', '#f6d24a', '#fbf6ea'];
    const rf = mulberry32(5);
    const knot = new THREE.Vector3(0.3, 1.13, -0.64);
    for (let i = 0; i < 9; i++) {
      const a = rf() * 6.28, lean = 0.02 + rf() * 0.05;
      const base = new THREE.Vector3(0.3, 1.02, -0.66);
      const top = new THREE.Vector3(0.3 + Math.cos(a) * lean, 1.21 + rf() * 0.07, -0.64 + Math.sin(a) * lean * 0.5);
      this.group.add(tube(base, top, 0.0035, stem, 3));
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.011 + rf() * 0.006, 8, 6), toon(flowerCols[i], 2, this.burnU));
      head.position.copy(top); head.scale.y = 0.6; this.group.add(head);
    }
    const ribbon = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.006, 6, 12).rotateX(Math.PI / 2), toon('#e0533d', 2, this.burnU));
    ribbon.position.copy(knot); this.group.add(ribbon);

    // flame
    const fg = new THREE.ConeGeometry(0.32, 2.6, 16, 6, true); fg.translate(0, 1.3, 0);
    this.flameU = { burn: this.burnU, time: shared.time };
    const fm = new THREE.ShaderMaterial({
      uniforms: this.flameU,
      vertexShader: /* glsl */`
        uniform float time, burn; varying vec2 vUv; varying float vY;
        void main(){ vUv = uv; vec3 p = position; float t = p.y / 2.6; vY = t;
          p.xz *= (1. - t * .55) * (.8 + .4 * burn) * (1. + .15 * sin(time * 40. + p.y * 6.));
          p.y *= .5 + .7 * burn;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
      fragmentShader: /* glsl */`
        uniform float time, burn; varying vec2 vUv; varying float vY;
        ${GLSL_NOISE}
        void main(){ float n = vnoise(vec2(vUv.x * 8., vY * 6. - time * 18.));
          float a = (1. - vY) * (.55 + .6 * n) * burn;
          vec3 c = mix(vec3(1., .95, .7), vec3(1., .45, .12), smoothstep(.1, .7, vY + n * .2));
          c = mix(vec3(.55, .7, 1.), c, smoothstep(.0, .12, vY));
          gl_FragColor = vec4(c * a, 0.); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.flame = new THREE.Group();
    for (const dx of [-0.13, 0.13]) { const f = new THREE.Mesh(fg, fm); f.position.set(dx, fy + 0.42, 0); this.flame.add(f); }
    // a warm halo around the burner, seen from inside the basket
    const hc = document.createElement('canvas'); hc.width = hc.height = 64;
    const hg = hc.getContext('2d'), gr = hg.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,240,200,1)'); gr.addColorStop(0.3, 'rgba(255,170,70,.6)'); gr.addColorStop(1, 'rgba(255,120,40,0)');
    hg.fillStyle = gr; hg.fillRect(0, 0, 64, 64);
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(hc), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true }));
    this.halo.position.set(0, fy + 0.7, 0); this.halo.scale.setScalar(1.8);
    this.flame.add(this.halo);
    this.group.add(this.flame);
    this.flame.visible = false;
  }
  setBurn(v) { this.burnU.value = v; this.flame.visible = v > 0.02; this.halo.material.opacity = Math.min(1, v * 1.2); this.halo.scale.setScalar(1.4 + v * 0.8); }
}

// distant balloons drifting in the world scene
export class FarBalloons {
  constructor(scene) {
    const pals = [
      ['#fff1c8', '#f2b136', '#3f9f6a', '#e0533d'], ['#ffffff', '#4f8fcf', '#f3c450', '#e0533d'],
      ['#ffe3cf', '#9a6cc0', '#f39a4a', '#fff1c8'], ['#f7f1e0', '#5fae5a', '#e0533d', '#f3c450'],
      ['#fff4d8', '#e86a8a', '#5aa6e0', '#fff4d8'], ['#fdf2d4', '#f08a3c', '#2f6fae', '#fdf2d4'],
    ];
    const geo = envelopeGeometry(32, 22);
    const bgeo = new THREE.BoxGeometry(1.4, 1.2, 1.4); bgeo.translate(0, 0.6, 0);
    const bmat = new THREE.ShaderMaterial({ vertexShader: 'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'void main(){gl_FragColor=vec4(.45,.33,.22,1.);}' });
    this.list = pals.map((p, i) => {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(geo, envelopeMaterial(p, true)));
      g.add(new THREE.Mesh(bgeo, bmat));
      g.scale.setScalar(2.4);
      scene.add(g);
      return { g, alt: 1500 + i * 260 + (i % 2) * 120, seed: i * 1.7 };
    });
  }
}
