// The air around the island: a painted azure backdrop and chunky cumulus built
// from fused balls, white on top and blue-lilac underneath, drifting on the wind.
import * as THREE from './vendor/three.module.min.js';
import { U, NCLOUD } from './paint.js';

const rng = (seed) => { let s = seed >>> 0; return () => ((s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0), ((s ^ (s >>> 13)) >>> 0) / 4294967296); };

// ───────────── backdrop: one big triangle behind everything ─────────────
export function makeBackdrop() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uShift: { value: 0 }, uAspect: { value: 1 }, uTime: U.uTime, uNoise: U.uNoise },
    depthTest: false, depthWrite: false,
    vertexShader: `varying vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vP; uniform float uShift, uAspect, uTime; uniform sampler2D uNoise;
      void main() {
        float y = vP.y * 0.5 + 0.5 + uShift;
        vec3 zen = vec3(0.235, 0.545, 0.890), mid = vec3(0.46, 0.72, 0.95), low = vec3(0.80, 0.90, 0.97), warm = vec3(0.99, 0.95, 0.84);
        vec3 c = mix(warm, low, smoothstep(-0.05, 0.22, y));
        c = mix(c, mid, smoothstep(0.18, 0.58, y));
        c = mix(c, zen, smoothstep(0.5, 1.05, y));
        // a far sea of cloud along the bottom, in two flat tones
        vec2 q = vec2(vP.x * uAspect, y);
        float n = texture2D(uNoise, vec2(q.x * 0.22 + uTime * 0.0016, 0.3)).r * 0.6 + texture2D(uNoise, vec2(q.x * 0.6 - uTime * 0.0022, 0.7)).g * 0.25;
        float top = 0.02 + n * 0.22;
        c = mix(c, vec3(0.90, 0.93, 0.99), smoothstep(top + 0.012, top, y) * 0.9);
        float n2 = texture2D(uNoise, vec2(q.x * 0.31 + 0.5 - uTime * 0.0012, 0.1)).r * 0.5 + texture2D(uNoise, vec2(q.x * 0.8, 0.5)).g * 0.2;
        float top2 = -0.08 + n2 * 0.2;
        c = mix(c, vec3(1.0, 0.995, 0.97), smoothstep(top2 + 0.01, top2, y));
        c += vec3(0.10, 0.085, 0.03) * smoothstep(1.5, 0.0, distance(vec2(vP.x * min(uAspect, 1.0), vP.y), vec2(0.85, 1.0))); // the sun is somewhere up there
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = -10;
  return mesh;
}

// ───────────── clouds ─────────────
const cloudMat = () => new THREE.ShaderMaterial({
  uniforms: { uSun: U.uSun },
  vertexShader: /* glsl */ `
    varying vec3 vN; varying float vH;
    void main() { vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vH = position.y; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: /* glsl */ `
    uniform vec3 uSun; varying vec3 vN; varying float vH;
    void main() {
      vec3 n = normalize(vN);
      // light comes from the sun and from above; the lower a ball sits in the heap, the more it is in shade
      float t = dot(n, uSun) * 0.46 + n.y * 0.3 + (vH - 0.6) * 1.0;
      float w = fwidth(t) * 0.75 + 0.003;
      vec3 c = vec3(0.55, 0.63, 0.90);                                          // deep underside
      c = mix(c, vec3(0.71, 0.78, 0.96), smoothstep(-0.4 - w, -0.4 + w, t));  // blue-lilac shade
      c = mix(c, vec3(0.88, 0.92, 1.0), smoothstep(-0.1 - w, -0.1 + w, t));     // pale
      c = mix(c, vec3(1.0, 1.0, 1.0), smoothstep(0.17 - w, 0.17 + w, t));       // white
      gl_FragColor = vec4(c, 1.0);
    }`,
});

// one cumulus = a heap of balls: a long row at the bottom, a shorter one on it, a tower or two;
// the underside is pressed flat. About 3.2 wide and 1.2–2 tall before scaling.
const BALLS = new Map(); // unit balls with shared corners, per level of detail
function unitBall(detail) {
  if (BALLS.has(detail)) return BALLS.get(detail);
  const g = new THREE.IcosahedronGeometry(1, detail), a = g.getAttribute('position'), seen = new Map(), pos = [], index = [];
  for (let i = 0; i < a.count; i++) {
    const key = `${Math.round(a.getX(i) * 1e4)},${Math.round(a.getY(i) * 1e4)},${Math.round(a.getZ(i) * 1e4)}`;
    let j = seen.get(key); if (j === undefined) { j = pos.length / 3; seen.set(key, j); pos.push(a.getX(i), a.getY(i), a.getZ(i)); }
    index.push(j);
  }
  g.dispose();
  const ball = { pos, index, count: pos.length / 3 }; BALLS.set(detail, ball); return ball;
}
function cloudGeometry(R, tower, detail) {
  const ball = unitBall(detail);
  const balls = [], n = 5 + Math.floor(R() * 3);
  for (let i = 0; i < n; i++) {
    const u = (i / (n - 1)) * 2 - 1, r = (0.6 - 0.3 * u * u) * (0.85 + R() * 0.3);
    balls.push([u * 1.3, r * 0.72, (R() - 0.5) * 0.45, r]);
  }
  for (let i = 0; i < 4; i++) { const u = (R() * 2 - 1) * 0.85, r = 0.3 + R() * 0.16; balls.push([u * 1.25, r * 0.7, (R() < 0.5 ? -1 : 1) * (0.32 + R() * 0.25), r]); }
  const m = 3 + Math.floor(R() * 2), lean = (R() - 0.5) * 0.5;
  for (let i = 0; i < m; i++) { const u = (((i + 0.5) / m) * 2 - 1) * 0.62, r = 0.42 + R() * 0.2; balls.push([u * 1.15 + lean, 0.7 + R() * 0.16, (R() - 0.5) * 0.3, r]); }
  for (let i = 0; i < tower; i++) balls.push([lean * 1.6 + (R() - 0.5) * 0.5, 1.12 + i * 0.36 + R() * 0.1, (R() - 0.5) * 0.2, 0.4 + R() * 0.12 - i * 0.05]);
  const pos = new Float32Array(balls.length * ball.count * 3), nor = new Float32Array(pos.length), index = [];
  let o = 0, base = 0;
  for (const [x, y, z, r] of balls) {
    for (let i = 0; i < ball.count; i++, o += 3) {
      const nx = ball.pos[i * 3], ny = ball.pos[i * 3 + 1], nz = ball.pos[i * 3 + 2];
      let py = y + ny * r; if (py < 0.14) py = 0.14 + (py - 0.14) * 0.16;
      pos[o] = x + nx * r; pos[o + 1] = py; pos[o + 2] = z + nz * r;
      nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz;
    }
    for (const j of ball.index) index.push(base + j);
    base += ball.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(index);
  return g;
}

export function makeClouds(az = 0) {
  const R = rng(77), group = new THREE.Group(), clouds = [];
  const deckMat = cloudMat(), farMat = cloudMat();
  const add = (x, y, z, size, tower, deck, speed) => {
    const mesh = new THREE.Mesh(cloudGeometry(R, tower, size >= 6 && size < 9 ? 3 : 2), deck ? deckMat : farMat);
    mesh.position.set(x, y, z); mesh.rotation.y = (R() - 0.5) * 0.8; mesh.matrixAutoUpdate = true;
    group.add(mesh); clouds.push({ mesh, x, y, z, size, deck, speed });
  };
  // a few small ones low over the land: these are the ones that cast shadows
  for (const [x, y, z, s] of [[-14, 8.6, -7, 1.5], [13, 9.2, 8, 1.9], [17, 8.4, -10, 1.3], [-4, 9.4, 12, 1.4], [-20, 8.2, 7, 1.2], [1, 8.8, -13, 1.1]]) add(x, y, z, s, 1, true, 0.13 + R() * 0.1);
  // the ones that frame the opening view, placed as the camera first sees them: [right, forward, height, size, towers]
  const rx = Math.cos(az), rz = -Math.sin(az), fx = -Math.sin(az), fz = -Math.cos(az);
  for (const [u, f, y, s, t] of [[-17, 44, 3, 6.5, 2], [15, 52, 9, 8, 2], [27, 14, -3, 3.8, 1], [-15, -36, -11, 6, 1], [13, -47, -15, 7.5, 2], [-30, 6, -7, 4.5, 1], [-2, -62, -20, 8.5, 2], [38, -22, -10, 5, 1], [-40, 30, 2, 6, 2]])
    add(rx * u + fx * f, y, rz * u + fz * f, s, t, false, 0.03 + R() * 0.03);
  // and more standing in the air all around, for when the island is turned: a near ring low beside the cliffs, a far ring high behind
  for (let i = 0; i < 13; i++) {
    if (i % 2) continue;
    const a = (i / 13) * Math.PI * 2 + R() * 0.3, rad = 40 + R() * 10;
    add(Math.cos(a) * rad * 1.15, -9 + R() * 12, Math.sin(a) * rad, 4.2 + R() * 2.6, 1 + Math.floor(R() * 2), false, 0.04 + R() * 0.04);
  }
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + R() * 0.5, rad = 72 + R() * 16;
    add(Math.cos(a) * rad * 1.1, -2 + R() * 16, Math.sin(a) * rad, 7.5 + R() * 4, 2, false, 0.03 + R() * 0.03);
  }
  const sun = U.uSun.value;
  return {
    group, deckMat,
    update(time, zoomFade) {
      let k = 0;
      for (const c of clouds) {
        const span = c.deck ? 34 : 110;
        let x = c.x + time * c.speed; x = ((((x + span) % (2 * span)) + 2 * span) % (2 * span)) - span;
        const edge = Math.min(1, (span - Math.abs(x)) / (c.deck ? 6 : 14));  // puff in and out at the ends of the run
        const s = c.size * (0.2 + 0.8 * edge * (2 - edge));
        // the low clouds melt away as the camera comes down among them; their shadows stay on the ground
        const shown = c.deck ? s * zoomFade : s;
        c.mesh.position.x = x; c.mesh.scale.setScalar(Math.max(shown, 1e-3)); c.mesh.visible = edge > 0.02 && shown > 0.03;
        if (c.deck && k < NCLOUD) {
          const drop = (c.y - 1.5) / sun.y; // where its shadow lands on the ground
          U.uClouds.value[k++].set(x - sun.x * drop * 0.45, c.z - sun.z * drop * 0.45, s * 2.6, edge);
        }
      }
      for (; k < NCLOUD; k++) U.uClouds.value[k].w = 0;
    },
  };
}
