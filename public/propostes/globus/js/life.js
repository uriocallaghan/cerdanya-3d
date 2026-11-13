// Trees, villages and flocks — everything instanced.
import * as THREE from '../vendor/three.module.min.js';
import { EXAG } from './world.js';
import { shared, GLSL_NOISE, GLSL_HAZE, GLSL_MIST } from './common.js';
import { mulberry } from './sky.js';

const FOG = /* glsl */`
uniform float time;
${GLSL_MIST}
vec3 fogIt(vec3 c, vec3 wp){
  vec3 V = wp - cameraPosition; float d = length(V);
  c = mix(c, mistColor(.7), mistAmount(wp));
  return mix(c, hazeColor(V / d), hazeAmount(d, cameraPosition.y));
}`;

// ------------------------------------------------------------------ trees
function treeAtlas() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  const rnd = mulberry(11);
  g.fillStyle = '#fff';
  // cell 0: fir — stacked jagged tiers
  for (let k = 0; k < 7; k++) {
    const t = k / 6, y = 10 + t * 92, w = 8 + t * 44;
    g.beginPath(); g.moveTo(64, y - 16);
    for (let j = 0; j <= 8; j++) { const a = j / 8; g.lineTo(64 - w + a * w * 2, y + 14 + (j % 2 ? -5 : 2) + rnd() * 3); }
    g.closePath(); g.fill();
  }
  g.fillRect(60, 100, 8, 26);
  // cell 1: round broadleaf — clustered lobes
  for (let k = 0; k < 16; k++) {
    const a = rnd() * Math.PI * 2, d = rnd() * 26, r = 16 + rnd() * 14;
    g.beginPath(); g.arc(192 + Math.cos(a) * d, 54 + Math.sin(a) * d * 0.85, r, 0, Math.PI * 2); g.fill();
  }
  g.fillRect(188, 88, 8, 38);
  const t = new THREE.CanvasTexture(c);
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

export class Trees {
  constructor(world, scene) {
    const rnd = mulberry(3);
    const { cw, ch, forest, field, rock, water } = world;
    const data = [];
    const push = (cx, cy, type, sc) => {
      const [x, z] = world.coverToWorld(cx, cy);
      const h = world.heightAt(x, z);
      data.push(x, h * EXAG, z, sc, type, world.lightAt(x, z), rnd(), 0);
    };
    const step = 3.4;
    for (let y = 2; y < ch - 2; y += step) for (let x = 2; x < cw - 2; x += step) {
      const cx = x + (rnd() - 0.5) * step, cy = y + (rnd() - 0.5) * step;
      const i = (cy | 0) * cw + (cx | 0);
      const f = forest[i] / 255;
      if (f > 0.42 && rnd() < (f - 0.32) * 1.25) { push(cx, cy, rnd() < 0.8 ? 0 : 1, 0.8 + rnd() * 0.5); continue; }
      const fl = field[i] / 255;
      if (fl > 0.05 && fl < 0.95) {
        // hedgerows along parcel edges in the plain
        const gx = Math.abs(field[i + 2] - field[i - 2]) + Math.abs(field[i + 2 * cw] - field[i - 2 * cw]);
        if (gx > 110 && rnd() < 0.55) { push(cx, cy, 2, 0.7 + rnd() * 0.4); continue; }
      }
      if (water[i] > 120 && rnd() < 0.7) { push(cx + (rnd() - 0.5) * 3, cy + (rnd() - 0.5) * 3, 2, 0.75 + rnd() * 0.4); continue; }
      if (f < 0.2 && fl < 0.3 && rock[i] < 60 && water[i] < 20 && rnd() < 0.012) push(cx, cy, rnd() < 0.5 ? 2 : 0, 0.8 + rnd() * 0.4);
    }
    const N = data.length / 8;
    this.count = N;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const ib = new THREE.InstancedInterleavedBuffer(new Float32Array(data), 8);
    geo.setAttribute('iPos', new THREE.InterleavedBufferAttribute(ib, 4, 0));
    geo.setAttribute('iInfo', new THREE.InterleavedBufferAttribute(ib, 4, 4));
    geo.instanceCount = N;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: treeAtlas() }, sunDir: shared.sunDir, mist: shared.mist, time: shared.time },
      vertexShader: /* glsl */`
        attribute vec4 iPos; attribute vec4 iInfo;
        varying vec2 vUv; varying vec3 vN; varying float vType, vLight; varying vec3 vW;
        uniform float time;
        void main(){
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 up = normalize(mix(vec3(0., 1., 0.), camUp, .45));
          float d = distance(cameraPosition, iPos.xyz);
          float fade = smoothstep(9500., 7000., d);
          float type = iInfo.x;
          float hgt = (type < .5 ? 42. : type < 1.5 ? 32. : 27.) * iPos.w * fade;
          float wid = (type < .5 ? 19. : type < 1.5 ? 22. : 26.) * iPos.w * fade;
          vec3 wp = iPos.xyz + right * position.x * wid + up * (position.y * hgt - 3.);
          vUv = vec2(position.x + .5, position.y);
          vType = type; vLight = iInfo.y;
          vec3 toCam = normalize(cameraPosition - iPos.xyz);
          vN = normalize(right * position.x * 1.4 + vec3(0., 1., 0.) * (position.y - .35) + toCam * .6);
          vW = wp;
          gl_Position = fade <= 0. ? vec4(2., 2., 2., 1.) : projectionMatrix * viewMatrix * vec4(wp, 1.);
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D map;
        varying vec2 vUv; varying vec3 vN; varying float vType, vLight; varying vec3 vW;
        ${GLSL_NOISE}
        ${GLSL_HAZE}
        ${FOG}
        void main(){
          float cell = vType < 1.5 ? 0. : .5;
          float a = texture(map, vec2(cell + vUv.x * .5, 1. - vUv.y)).a;
          if (a < .5) discard;
          vec3 base = vType < .5 ? vec3(.15, .37, .31) : vType < 1.5 ? vec3(.20, .43, .33) : vec3(.38, .62, .30);
          if (vUv.y < .14 && abs(vUv.x - .5) < .05) base = vec3(.35, .25, .2);
          float l = dot(normalize(vN), sunDir);
          float lit = smoothstep(-.05, .25, l) * smoothstep(.2, .8, vLight);
          vec3 c = mix(base * vec3(.55, .6, .85) + vec3(.02, .04, .1), base * vec3(1.2, 1.15, .9) + vec3(.03, .04, 0.), lit);
          c *= .92 + .14 * vnoise(vUv * 9.);
          gl_FragColor = vec4(fogIt(c, vW), 1.);
        }`,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
}

// ------------------------------------------------------------------ houses and church towers
function houseGeometry(withTower) {
  // unit house: walls 1×1×1 (x width, y height, z depth), gable roof on top (ridge along x)
  const pos = [], nor = [], part = [];
  const quad = (a, b, c, d, n, p) => { for (const v of [a, b, c, a, c, d]) { pos.push(...v); nor.push(...n); part.push(p); } };
  const tri = (a, b, c, n, p) => { for (const v of [a, b, c]) { pos.push(...v); nor.push(...n); part.push(p); } };
  const box = (x0, x1, y0, y1, z0, z1, p) => {
    quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], p);
    quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], p);
    quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], p);
    quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], p);
  };
  if (!withTower) {
    box(-0.5, 0.5, -0.6, 1, -0.5, 0.5, 0);
    const r = 1.55, o = 0.08; // ridge height, overhang
    const s = Math.SQRT1_2;
    quad([-0.5 - o, 1, 0.5 + o], [0.5 + o, 1, 0.5 + o], [0.5 + o, r, 0], [-0.5 - o, r, 0], [0, s, s], 1);
    quad([0.5 + o, 1, -0.5 - o], [-0.5 - o, 1, -0.5 - o], [-0.5 - o, r, 0], [0.5 + o, r, 0], [0, s, -s], 1);
    tri([0.5, 1, 0.5], [0.5, 1, -0.5], [0.5, r, 0], [1, 0, 0], 0);
    tri([-0.5, 1, -0.5], [-0.5, 1, 0.5], [-0.5, r, 0], [-1, 0, 0], 0);
  } else {
    // bell tower: tall shaft + pyramid spire
    box(-0.5, 0.5, -0.6, 3.2, -0.5, 0.5, 0);
    const t = 3.2, top = 4.6, o = 0.06;
    const n = 0.7;
    tri([-0.5 - o, t, 0.5 + o], [0.5 + o, t, 0.5 + o], [0, top, 0], [0, n, n], 1);
    tri([0.5 + o, t, -0.5 - o], [-0.5 - o, t, -0.5 - o], [0, top, 0], [0, n, -n], 1);
    tri([0.5 + o, t, 0.5 + o], [0.5 + o, t, -0.5 - o], [0, top, 0], [n, n, 0], 1);
    tri([-0.5 - o, t, -0.5 - o], [-0.5 - o, t, 0.5 + o], [0, top, 0], [-n, n, 0], 1);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
  return g;
}

const HOUSE_VERT = /* glsl */`
attribute float part; attribute vec4 iPos; attribute vec4 iDim;
varying vec3 vN; varying float vPart, vSeed, vLight; varying vec3 vW; varying vec3 vL;
void main(){
  float c = cos(iPos.w), s = sin(iPos.w);
  vec3 p = position * iDim.xyz;
  p = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
  vec3 n = vec3(c * normal.x - s * normal.z, normal.y, s * normal.x + c * normal.z);
  vec3 wp = iPos.xyz + p;
  vN = n; vPart = part; vSeed = fract(iDim.w); vLight = floor(iDim.w) / 255.; vW = wp; vL = position;
  float d = distance(cameraPosition, iPos.xyz);
  gl_Position = d > 16000. ? vec4(2., 2., 2., 1.) : projectionMatrix * viewMatrix * vec4(wp, 1.);
}`;
const HOUSE_FRAG = /* glsl */`
varying vec3 vN; varying float vPart, vSeed, vLight; varying vec3 vW; varying vec3 vL;
${GLSL_NOISE}
${GLSL_HAZE}
${FOG}
void main(){
  vec3 wall = vSeed < .55 ? vec3(.97, .95, .89) : vSeed < .8 ? vec3(.94, .88, .76) : vec3(.84, .79, .71);
  vec3 roof = vSeed < .45 ? vec3(.80, .33, .24) : vSeed < .72 ? vec3(.72, .29, .22) : vSeed < .87 ? vec3(.86, .45, .30) : vec3(.40, .42, .50);
  vec3 base = vPart > .5 ? roof : wall;
  if (vPart > .5) base *= .9 + .1 * step(.5, fract(vL.x * 6.));            // tile rows
  else if (vL.y > .25 && vL.y < .7 && abs(fract(vL.x * 2.5 + .5) - .5) < .12 && abs(vN.y) < .5) base *= vec3(.45, .45, .55); // windows
  vec3 N = normalize(vN);
  float l = dot(N, sunDir);
  float lit = smoothstep(-.02, .15, l) * smoothstep(.2, .8, vLight);
  vec3 c = mix(base * vec3(.68, .7, .86) + vec3(.03, .04, .09), base * vec3(1.06, 1.02, .93), lit);
  gl_FragColor = vec4(fogIt(c, vW), 1.);
}`;

export class Villages {
  constructor(world, scene) {
    const rnd = mulberry(9);
    const houses = [], towers = [];
    const S = 1.3;
    for (const p of world.places) {
      if (world.maskAt(p.x, p.z) < 0.99) continue;
      const n = p.priority >= 4 ? 190 : p.priority === 3 ? 64 : p.priority === 2 ? 26 : p.kind === 'neighbourhood' ? 6 : 9;
      // compact village: a slightly wobbly street grid, denser at the core
      const G = 27 * S / 1.3;                       // grid step
      const R = G * Math.sqrt(n / Math.PI) * 1.25;   // village radius
      const ang = rnd() * Math.PI, ca = Math.cos(ang), sa = Math.sin(ang);
      const K = Math.ceil(R / G) + 1;
      const cells = [];
      for (let j = -K; j <= K; j++) for (let i = -K; i <= K; i++) {
        const u = i * G + (j % 2) * G * 0.35, v = j * G * 0.92;
        const r = Math.hypot(u, v) / R;
        if (r > 1.15) continue;
        if (Math.abs(u - 8) < G * 1.1 && Math.abs(v + 6) < G * 0.8) continue; // the church square
        cells.push([u, v, r]);
      }
      let made = 0;
      for (const [u, v, r] of cells) {
        if (made >= n) break;
        if (rnd() > 1.02 - r * r * 0.8) continue;
        const ju = u + (rnd() - 0.5) * G * 0.14, jv = v + (rnd() - 0.5) * G * 0.14;
        const x = p.x + ju * ca - jv * sa, z = p.z + ju * sa + jv * ca;
        const ci = world.coverIndex(x, z);
        if (ci >= 0 && world.water[ci] > 100) continue;
        made++;
        const w = (13 + rnd() * 7) * S, d = (9 + rnd() * 3) * S, h = (6.5 + rnd() * 4.5) * S;
        const y = world.heightAt(x, z) * EXAG;
        const rot = -ang + (rnd() < 0.18 ? Math.PI / 2 : 0) + (rnd() - 0.5) * 0.08;
        houses.push(x, y, z, rot, w, h, d, Math.round(world.lightAt(x, z) * 255) + rnd() * 0.999);
      }
      if (p.priority >= 2 || p.kind === 'village' || p.kind === 'town') {
        // church: a long nave + a bell tower
        const x = p.x + 8, z = p.z - 6, y = world.heightAt(x, z) * EXAG, rot = rnd() * Math.PI;
        const lt = Math.round(world.lightAt(x, z) * 255);
        houses.push(x, y, z, rot, 30 * S, 11 * S, 13 * S, lt + 0.2);
        towers.push(x + Math.cos(rot) * 17 * S, y, z - Math.sin(rot) * 17 * S, rot, 7 * S, 7.5 * S, 7 * S, lt + 0.3);
      }
    }
    const mk = (arr, tower) => {
      const g = houseGeometry(tower);
      const ib = new THREE.InstancedInterleavedBuffer(new Float32Array(arr), 8);
      g.setAttribute('iPos', new THREE.InterleavedBufferAttribute(ib, 4, 0));
      g.setAttribute('iDim', new THREE.InterleavedBufferAttribute(ib, 4, 4));
      g.instanceCount = arr.length / 8;
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { sunDir: shared.sunDir, mist: shared.mist, time: shared.time }, vertexShader: HOUSE_VERT, fragmentShader: HOUSE_FRAG }));
      m.frustumCulled = false; scene.add(m); return m;
    };
    this.houses = mk(houses, false); this.towers = mk(towers, true);
    this.count = houses.length / 8;
  }
}

// ------------------------------------------------------------------ flocks of sheep (and a few cows)
export class Flocks {
  constructor(world, scene) {
    const rnd = mulberry(21);
    const data = [];
    let flocks = 0, tries = 0;
    const centers = [];
    while (flocks < 34 && tries++ < 6000) {
      const cx = 40 + rnd() * (world.cw - 80), cy = 40 + rnd() * (world.ch - 80);
      const i = (cy | 0) * world.cw + (cx | 0);
      const [x, z] = world.coverToWorld(cx, cy);
      if (world.maskAt(x, z) < 1) continue;
      const h = world.heightAt(x, z);
      const cows = flocks % 4 === 3;
      if (world.forest[i] > 70 || world.rock[i] > 90 || world.water[i] > 10) continue;
      if (cows ? (h > 1500 || world.field[i] > 140) : (h < 1450 || h > 2350)) continue;
      const sl = Math.abs(world.heightAt(x + 60, z) - world.heightAt(x - 60, z)) + Math.abs(world.heightAt(x, z + 60) - world.heightAt(x, z - 60));
      if (sl > 70) continue;
      flocks++;
      centers.push([x, z, cows]);
      const n = cows ? 8 + Math.floor(rnd() * 8) : 22 + Math.floor(rnd() * 26);
      for (let k = 0; k < n; k++) {
        const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * (cows ? 70 : 55) * (0.6 + rnd() * 0.6);
        const sx = x + Math.cos(a) * r, sz = z + Math.sin(a) * r * 0.7;
        data.push(sx, world.heightAt(sx, sz) * EXAG, sz, rnd() * 6.28, cows ? 1 : 0, world.lightAt(sx, sz), rnd(), 0);
      }
    }
    this.centers = centers;
    const geo = new THREE.InstancedBufferGeometry();
    const s = new THREE.SphereGeometry(1, 8, 6);
    geo.index = s.index; geo.setAttribute('position', s.getAttribute('position')); geo.setAttribute('normal', s.getAttribute('normal'));
    const ib = new THREE.InstancedInterleavedBuffer(new Float32Array(data), 8);
    geo.setAttribute('iPos', new THREE.InterleavedBufferAttribute(ib, 4, 0));
    geo.setAttribute('iInfo', new THREE.InterleavedBufferAttribute(ib, 4, 4));
    geo.instanceCount = data.length / 8;
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { sunDir: shared.sunDir, mist: shared.mist, time: shared.time },
      vertexShader: /* glsl */`
        attribute vec4 iPos; attribute vec4 iInfo; uniform float time;
        varying vec3 vN; varying float vCow, vLight, vSeed; varying vec3 vW;
        void main(){
          float cow = iInfo.x;
          float a = iPos.w + sin(time * .05 + iInfo.z * 20.) * .6;
          vec3 drift = vec3(sin(time * .021 + iInfo.z * 40.), 0., cos(time * .017 + iInfo.z * 30.)) * 6.;
          vec3 sc = cow > .5 ? vec3(4.2, 2.8, 2.2) : vec3(2.9, 2.0, 1.9);
          vec3 p = position * sc;
          float c = cos(a), s = sin(a);
          p = vec3(c * p.x - s * p.z, p.y + sc.y * .7, s * p.x + c * p.z);
          vec3 wp = iPos.xyz + drift + p;
          vN = vec3(c * normal.x - s * normal.z, normal.y, s * normal.x + c * normal.z);
          vCow = cow; vLight = iInfo.y; vSeed = iInfo.z; vW = wp;
          float d = distance(cameraPosition, iPos.xyz);
          gl_Position = d > 9000. ? vec4(2., 2., 2., 1.) : projectionMatrix * viewMatrix * vec4(wp, 1.);
        }`,
      fragmentShader: /* glsl */`
        varying vec3 vN; varying float vCow, vLight, vSeed; varying vec3 vW;
        ${GLSL_NOISE}
        ${GLSL_HAZE}
        ${FOG}
        void main(){
          vec3 base = vCow > .5 ? (vSeed < .5 ? vec3(.62, .43, .30) : vec3(.93, .9, .84)) : vec3(.98, .96, .9);
          float lit = smoothstep(-.05, .2, dot(normalize(vN), sunDir)) * smoothstep(.2, .8, vLight);
          vec3 c = mix(base * vec3(.76, .78, .9) + vec3(.03, .04, .07), base * vec3(1.05, 1.02, .95), lit);
          gl_FragColor = vec4(fogIt(c, vW), 1.);
        }`,
    }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.count = data.length / 8;
  }
}
