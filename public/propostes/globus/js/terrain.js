// Chunked LOD terrain, displaced in the vertex shader, painted in the fragment shader.
import * as THREE from '../vendor/three.module.min.js';
import { W, H, PX, WORLD_W, WORLD_H, COVER } from './world.js';
import { shared, GLSL_NOISE, GLSL_HAZE, GLSL_MIST } from './common.js';

const CHUNK_PX = 128;
const LODS = [128, 64, 32, 16, 8];

function gridGeometry(n) {
  // (n+1)^2 surface vertices + a skirt ring (y = 1 marks skirt)
  const pos = [], idx = [];
  const v = (x, z, s) => { pos.push(x / n, s, z / n); return pos.length / 3 - 1; };
  const grid = [];
  for (let z = 0; z <= n; z++) for (let x = 0; x <= n; x++) grid.push(v(x, z, 0));
  const at = (x, z) => grid[z * (n + 1) + x];
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
    const a = at(x, z), b = at(x + 1, z), c = at(x, z + 1), d = at(x + 1, z + 1);
    if ((x + z) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b);
  }
  // skirts
  const ring = [];
  for (let x = 0; x <= n; x++) ring.push([x, 0]);
  for (let z = 1; z <= n; z++) ring.push([n, z]);
  for (let x = n - 1; x >= 0; x--) ring.push([x, n]);
  for (let z = n - 1; z >= 1; z--) ring.push([0, z]);
  ring.push([0, 0]);
  for (let i = 0; i < ring.length - 1; i++) {
    const [x0, z0] = ring[i], [x1, z1] = ring[i + 1];
    const a = at(x0, z0), b = at(x1, z1), c = v(x0, z0, 1), d = v(x1, z1, 1);
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0.5, 0.4, 0.5), 0.9);
  return g;
}

export const terrainVert = /* glsl */`
uniform sampler2D hTex;
uniform vec2 worldSize;
uniform float exag;
varying vec3 vW;
varying vec2 vUv;
void main(){
  vec4 wp = modelMatrix * vec4(position.x, 0., position.z, 1.);
  vec2 uv = wp.xz / worldSize + .5;
  float h = textureLod(hTex, uv, 0.).r;
  vW = vec3(wp.x, h * exag - position.y * 260., wp.z);
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.);
}`;

export const terrainFrag = /* glsl */`
uniform sampler2D hTex, auxTex, coverTex;
uniform vec2 texel;
uniform vec4 coverRect;
uniform float exag, px, time;
uniform vec3 balloon;
varying vec3 vW;
varying vec2 vUv;
${GLSL_NOISE}
${GLSL_HAZE}
${GLSL_MIST}
void main(){
  vec2 uv = vUv;
  float h = texture(hTex, uv).r;
  float hl = texture(hTex, uv - vec2(texel.x, 0.)).r, hr = texture(hTex, uv + vec2(texel.x, 0.)).r;
  float hu = texture(hTex, uv - vec2(0., texel.y)).r, hd = texture(hTex, uv + vec2(0., texel.y)).r;
  vec3 n = normalize(vec3((hl - hr) * exag, 2. * px, (hu - hd) * exag));
  vec4 aux = texture(auxTex, uv);
  vec2 cuv = (uv - coverRect.xy) / coverRect.zw;
  vec4 cov = texture(coverTex, cuv);
  if (cuv.x < 0. || cuv.y < 0. || cuv.x > 1. || cuv.y > 1.) cov = vec4(0.);
  vec2 p = vW.xz;
  float n1 = fbm3(p / 2600.);
  float n2 = vnoise(p / 260.);
  float n3 = vnoise(p / 55.);
  float inside = smoothstep(.9, 1., aux.g);
  // beyond the border: invented forest/meadow from noise
  cov.r = mix(smoothstep(.45, .7, fbm3(p / 1400. + 3.)) * .9, cov.r, inside);
  cov.ba *= inside;

  // ---------- painted albedo
  vec3 valley = vec3(.70, .84, .40), mid = vec3(.55, .77, .35), fresh = vec3(.43, .71, .37), high = vec3(.68, .73, .42), alpine = vec3(.71, .68, .58);
  vec3 col = mix(valley, mid, smoothstep(1100., 1450., h + n1 * 120.));
  col = mix(col, fresh, smoothstep(1450., 1800., h + n1 * 200.) * .7);
  col = mix(col, high, smoothstep(1850., 2250., h + n1 * 150.));
  col = mix(col, alpine, smoothstep(2350., 2650., h + n2 * 120.));
  col *= .93 + .14 * n1;
  col = mix(col, col * vec3(1.08, 1.04, .82), smoothstep(.55, .8, n2) * .5);

  // fields: an elongated patchwork, each parcel its own crop
  float fa = smoothstep(.3, .62, cov.g + (n2 - .5) * .2);
  vec2 q = mat2(.88, .47, -.47, .88) * p;
  vec2 cell = q / vec2(190., 105.);
  vec2 cid = floor(cell + vec2(floor(cell.y) * .37, 0.));
  float hv = hash12(cid);
  vec3 fc = hv < .3 ? vec3(.92, .79, .43) : hv < .52 ? vec3(.89, .86, .55) : hv < .74 ? vec3(.69, .82, .40) : hv < .88 ? vec3(.80, .85, .47) : vec3(.86, .72, .45);
  vec2 cf = fract(cell + vec2(floor(cell.y) * .37, 0.));
  float edge = smoothstep(.0, .06, min(min(cf.x, 1. - cf.x) * 1.8, min(cf.y, 1. - cf.y)));
  fc *= .9 + .1 * edge;
  fc *= .96 + .08 * vnoise(q / vec2(30., 6.));      // furrows / mowing rows
  col = mix(col, fc, fa);

  // village grounds: warm trodden earth, kitchen gardens and little walled plots
  float ub = smoothstep(.15, .55, aux.b + (n3 - .5) * .2);
  vec2 gq = mat2(.94, .34, -.34, .94) * p / 38.;
  float plot = hash12(floor(gq));
  vec3 vg = plot < .35 ? vec3(.86, .80, .64) : plot < .6 ? vec3(.62, .78, .40) : plot < .8 ? vec3(.80, .74, .56) : vec3(.70, .80, .45);
  vg *= .92 + .08 * smoothstep(.0, .1, min(min(fract(gq.x), 1. - fract(gq.x)), min(fract(gq.y), 1. - fract(gq.y))));
  col = mix(col, vg, ub * .85);
  cov.r *= 1. - ub;

  // forests: deep blue-green with lighter sunny dabs
  float fo = smoothstep(.32, .62, cov.r + (n3 - .5) * .28);
  vec3 fcol = mix(vec3(.16, .36, .30), vec3(.20, .43, .33), n2);
  col = mix(col, fcol, fo);

  // rock & scree, lilac-grey; high steep cliffs win over forest (the Cadí wall)
  float steep = length(n.xz) / max(n.y, .05);
  float cliff = smoothstep(.75, 1.15, steep + (n3 - .5) * .3) * smoothstep(1850., 2100., h);
  fo *= 1. - cliff;
  float ro = max(smoothstep(.3, .65, cov.b + (n2 - .5) * .25) * (1. - fo), cliff);
  ro = max(ro, smoothstep(.85, 1.25, length(n.xz) / max(n.y, .05)) * (1. - fo) * .85);
  vec3 rc = mix(vec3(.66, .62, .70), vec3(.78, .74, .76), vnoise(vec2(p.x / 30., p.y / 180.)));
  col = mix(col, rc, ro);

  // snow on the highest, shady faces
  float sn = smoothstep(2620., 2760., h + (n2 - .5) * 260. + (n.z) * 120.) * smoothstep(.35, .7, n.y);
  col = mix(col, vec3(.97, .97, 1.), sn);

  float sl = length(n.xz);
  vec2 dn = sl > .001 ? n.xz / sl : vec2(.8, .6);
  // ---------- light: soft toon bands, blue-violet shadows
  float ndl = dot(n, sunDir);
  float lam = smoothstep(-.04, .2, ndl + (n3 - .5) * .05);
  float hi = smoothstep(.42, .56, ndl);
  vec2 cdrift = vec2(-.41, -.91) * time * 40.;
  float cs = smoothstep(.5, .62, fbm3((p + cdrift) / 3800.));
  float shade = lam * smoothstep(.3, .72, aux.r) * (1. - .45 * cs);
  // our own balloon's long morning shadow
  vec3 tb = balloon - vW;
  float dp = length(tb - dot(tb, sunDir) * sunDir);
  shade *= 1. - .7 * smoothstep(11., 7., dp) * step(0., dot(tb, sunDir));
  // forest canopy: dabs catch light, gaps fall into shade
  float dab = smoothstep(.45, .62, n3 + ndl * .5);
  vec3 lit = col * vec3(1.06, 1.02, .9) * (.94 + .1 * hi);
  lit = mix(lit, lit * vec3(1.18, 1.16, .95) + vec3(.03, .04, 0.), fo * dab * .7);
  vec3 dark = col * vec3(.58, .66, .86) + vec3(.05, .07, .15);
  dark = mix(dark, dark * .86, fo * (1. - dab));
  // limestone stays pale in the shade: the Cadí wall reads as a lilac band above dark forest
  float gully = mix(.5, vnoise(vec2(dot(p, vec2(-dn.y, dn.x)) / 14., dot(p, dn) / 120.)), smoothstep(.45, .9, sl));
  vec3 rockShade = mix(vec3(.56, .55, .72), vec3(.66, .64, .79), gully);
  dark = mix(dark, rockShade, ro * .85);
  lit = mix(lit, lit * (.9 + .2 * gully), ro);
  vec3 c = mix(dark, lit, shade);
  c += vec3(.01, .03, .07) * n.y;

  // water: sky-blue glints
  float wa = smoothstep(.42, .62, cov.a);
  vec3 V = vW - cameraPosition; float d = length(V); vec3 vd = V / d;
  vec3 rv = reflect(vd, vec3(0., 1., 0.));
  float spark = pow(max(dot(rv, sunDir), 0.), 60.) * shade * .45;
  vec3 wc = mix(vec3(.33, .58, .80), vec3(.62, .82, .95), smoothstep(-.1, .5, rv.y)) + spark * vec3(1., .9, .7);
  c = mix(c, wc * mix(.78, 1., shade), wa);

  vec2 sp = vec2(dot(p, vec2(-dn.y, dn.x)), dot(p, dn));
  // painterly dabs: lighter sunny tufts and darker grass clumps on the meadows
  float dA = smoothstep(.55, .78, vnoise(p / 34. + 3.1) * .7 + vnoise(p / 9.) * .3);
  float dB = smoothstep(.6, .8, vnoise(p / 21. + 17.) * .7 + vnoise(p / 7. + 5.) * .3);
  float meadow = (1. - fo) * (1. - ro) * (1. - wa) * (1. - sn);
  c = mix(c, c * vec3(1.07, 1.08, .9) + vec3(.02, .02, 0.), dA * meadow * .7);
  c = mix(c, c * vec3(.86, .92, .98), dB * meadow * .55);
  // fine grass texture close to the basket
  float near = 1. - smoothstep(300., 1400., distance(vW, cameraPosition));
  if (near > 0.) {
    float g1 = vnoise(p / 3.2) * .5 + vnoise(p / 7.5 + 4.) * .5;
    c = mix(c, c * (.9 + .2 * g1), near * meadow);
  }

  // ---------- valley mist (pools in the low plain, burns away)
  c = mix(c, mistColor(.4 + .6 * smoothstep(-.2, .3, ndl)), mistAmount(vW));

  // ---------- outside the territory: dissolve into painted haze
  float o = 1. - smoothstep(.55, .97, aux.g + (n2 - .5) * .12);
  vec3 hz = hazeColor(vd);
  c = mix(c, mix(hz, vec3(.72, .78, .9), .25) * (.9 + .1 * shade), o * .82);

  // ---------- aerial perspective
  c = mix(c, hz, hazeAmount(d, cameraPosition.y));
  gl_FragColor = vec4(c, 1.);
}`;

export class Terrain {
  constructor(world, scene) {
    this.world = world;
    this.geoms = LODS.map(gridGeometry);
    this.uniforms = {
      hTex: { value: world.hTex }, auxTex: { value: world.auxTex }, coverTex: { value: world.coverTex },
      worldSize: { value: new THREE.Vector2(WORLD_W, WORLD_H) },
      texel: { value: new THREE.Vector2(1 / W, 1 / H) },
      coverRect: { value: new THREE.Vector4(COVER.x0, COVER.y0, COVER.sx, COVER.sy) },
      px: { value: PX },
      exag: shared.exag, sunDir: shared.sunDir, time: shared.time, mist: shared.mist, balloon: shared.balloon,
    };
    this.material = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: terrainVert, fragmentShader: terrainFrag });
    this.chunks = [];
    const nx = W / CHUNK_PX, nz = H / CHUNK_PX, size = CHUNK_PX * PX;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const m = new THREE.Mesh(this.geoms[2], this.material);
      m.position.set(-WORLD_W / 2 + i * size, 0, -WORLD_H / 2 + j * size);
      m.scale.setScalar(size);
      m.matrixAutoUpdate = false; m.updateMatrix();
      m.userData.cx = m.position.x + size / 2; m.userData.cz = m.position.z + size / 2;
      m.userData.lod = 2;
      // max real height in chunk, for LOD distance
      let hmax = 0;
      for (let y = j * CHUNK_PX; y < (j + 1) * CHUNK_PX; y += 4) for (let x = i * CHUNK_PX; x < (i + 1) * CHUNK_PX; x += 4) hmax = Math.max(hmax, world.height[y * W + x]);
      m.userData.hmax = hmax;
      scene.add(m); this.chunks.push(m);
    }
    this.size = size;
  }
  update(cam) {
    const half = this.size / 2;
    for (const m of this.chunks) {
      const dx = Math.max(0, Math.abs(cam.x - m.userData.cx) - half), dz = Math.max(0, Math.abs(cam.z - m.userData.cz) - half);
      const dy = Math.max(0, cam.y - m.userData.hmax * 1.6);
      const d = Math.hypot(dx, dz, dy * 0.6);
      const lod = d < 3500 ? 0 : d < 9000 ? 1 : d < 20000 ? 2 : d < 38000 ? 3 : 4;
      if (lod !== m.userData.lod) { m.userData.lod = lod; m.geometry = this.geoms[lod]; }
    }
  }
}
