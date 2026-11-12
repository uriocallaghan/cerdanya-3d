// The "weather" inside the water: flakes, glitter, cherry and meadow petals, golden leaves.
// CPU integration (typed arrays, no allocations per frame) of buoyant particles in a
// decaying swirl + vortices + curl-noise flow; GPU instanced quads for drawing.
import * as THREE from './vendor/three.module.min.js';
import { rng, paintAtlas } from './textures.js';
import { RW, R_ISL, Y_F } from './miniature.js';

// kind: 0 flake, 1 glitter, 2 cherry petal, 3 small flower, 4 leaf, 5 round meadow petal
const PH = [
  { sink: [0.028, 0.050], k: 3.4, fl: 0.012, spin: 0.8, size: [0.008, 0.017] },
  { sink: [0.070, 0.110], k: 2.4, fl: 0.000, spin: 7.0, size: [0.010, 0.016] },
  { sink: [0.040, 0.065], k: 3.0, fl: 0.050, spin: 3.0, size: [0.015, 0.022] },
  { sink: [0.040, 0.065], k: 3.0, fl: 0.040, spin: 2.4, size: [0.014, 0.019] },
  { sink: [0.050, 0.080], k: 2.7, fl: 0.070, spin: 3.4, size: [0.019, 0.028] },
  { sink: [0.040, 0.065], k: 3.0, fl: 0.045, spin: 3.0, size: [0.011, 0.016] },
];
const MIX = [
  [[0, 0.86], [1, 0.14]],                       // hivern
  [[2, 0.46], [3, 0.14], [5, 0.22], [1, 0.18]], // primavera
  [[4, 0.82], [1, 0.18]],                       // tardor
];
const WALL = RW - 0.02;

export class Weather {
  constructor(count, heightAt, shared) {
    this.n = count; this.heightAt = heightAt;
    const n = count;
    this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3);
    this.rest = new Uint8Array(n); this.kind = new Uint8Array(n); this.next = new Uint8Array(n);
    this.seed = new Float32Array(n); this.sink = new Float32Array(n); this.size = new Float32Array(n);
    this.spin = new Float32Array(n); this.swapT = new Float32Array(n).fill(-1); this.scale = new Float32Array(n).fill(1);
    this.r = rng(9);
    // ground lookup grid (fast)
    const G = 160; this.G = G; this.grid = new Float32Array(G * G);
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const x = (i / (G - 1) * 2 - 1) * R_ISL, z = (j / (G - 1) * 2 - 1) * R_ISL; this.grid[j * G + i] = heightAt(x, z); }
    // fluid
    this.omega = new Float32Array(3);
    this.vort = Array.from({ length: 5 }, () => ({ c: new Float32Array(3), a: new Float32Array(3), s: 0, r: 0.4, tau: 1 }));
    this.turb = 0; this.time = 0; this.season = 0; this.lastMoving = count; this.calm = false; this.plume = new Float32Array(3);
    this.u = new Float32Array(3);
    for (let i = 0; i < n; i++) {
      this.seed[i] = this.r();
      this.kind[i] = this.next[i] = this.pickKind(0);
      this.applyKind(i);
    }
    this.scatter(0.9);
    // GPU side
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.aA = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aB = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iA', this.aA); geo.setAttribute('iB', this.aB);
    geo.instanceCount = n;
    const atlas = new THREE.CanvasTexture(paintAtlas(128)); atlas.flipY = false; atlas.colorSpace = THREE.NoColorSpace; atlas.generateMipmaps = true; atlas.minFilter = THREE.LinearMipmapLinearFilter;
    this.material = new THREE.ShaderMaterial({
      uniforms: { ...shared, tAtlas: { value: atlas }, uPx: { value: 1 } },
      transparent: true, depthWrite: false,
      vertexShader: /* glsl */`
        attribute vec4 iA, iB;
        uniform vec3 uSun; uniform vec3 uSeason;
        varying vec2 vUv; varying float vKind, vSeed, vLight, vFlash, vFade;
        vec3 rot(vec3 v, vec3 k, float a){ return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - cos(a)); }
        void main(){
          float kind = iB.x, seed = iB.y, size = iB.z, spin = iA.w;
          vec3 c = (modelMatrix * vec4(iA.xyz, 1.0)).xyz;
          vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 camF = cross(camU, camR);
          vec3 e1, e2;
          vFlash = 0.0;
          if (kind < 1.5 && iB.w > 0.5) {
            // settled flake / glitter: lying on the ground
            float a = seed * 6.283;
            e1 = vec3(cos(a), 0.0, sin(a)); e2 = vec3(-sin(a), 0.0, cos(a));
            vLight = 1.0;
            if (kind > 0.5) { float f = pow(0.5 + 0.5 * sin(dot(c, vec3(37.0, 11.0, 23.0)) + dot(cameraPosition, vec3(9.0, 7.0, 5.0))), 18.0); vFlash = f; size *= 0.6 + 0.8 * f; }
          } else if (kind < 1.5) {
            float a = spin * 0.4 + seed * 6.283;
            e1 = camR * cos(a) + camU * sin(a); e2 = -camR * sin(a) + camU * cos(a);
            vLight = 1.0;
            if (kind > 0.5) { float f = pow(0.5 + 0.5 * sin(spin * 1.3 + seed * 40.0), 14.0); vFlash = f; size *= 0.55 + 0.9 * f; }
          } else if (iB.w > 0.5) {
            // lying on the miniature
            float a = spin + seed * 6.283;
            e1 = vec3(cos(a), 0.0, sin(a)); e2 = vec3(-sin(a), 0.0, cos(a));
            vLight = 0.8 + 0.3 * uSun.y;
          } else {
            vec3 ax = normalize(vec3(sin(seed * 91.0), cos(seed * 47.0) * 0.6 + 0.4, sin(seed * 13.0 + 1.0)));
            vec3 t1 = normalize(cross(ax, vec3(0.3, 0.1, 1.0)));
            vec3 t2 = cross(ax, t1);
            e1 = rot(t1, ax, spin); e2 = rot(normalize(t2 + ax * 0.6), ax, spin);
            e2 = normalize(e2 - e1 * dot(e1, e2));
            vec3 nn = cross(e1, e2);
            float ln = dot(nn, uSun);
            vLight = 0.62 + 0.38 * abs(ln) + 0.25 * step(0.0, -ln * dot(nn, camF)); // translucent when back-lit
          }
          vec3 w = c + (e1 * position.x + e2 * position.y) * size;
          vUv = position.xy * 0.5 + 0.5; vKind = kind; vSeed = seed; vFade = smoothstep(0.35, 0.8, distance(cameraPosition, c));
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D tAtlas; uniform vec3 uSeason;
        varying vec2 vUv; varying float vKind, vSeed, vLight, vFlash, vFade;
        void main(){
          float k = floor(vKind + 0.5);
          float cell = k;
          vec2 uv = vec2((mod(cell, 4.0) + vUv.x) / 4.0, (floor(cell / 4.0) + 1.0 - vUv.y) / 2.0);
          vec4 t = texture2D(tAtlas, uv);
          if (t.a < 0.04) discard;
          float s = fract(vSeed * 7.13);
          vec3 tint;
          if (k < 0.5) { float l = dot(vUv - 0.5, vec2(-0.7, 0.7)); tint = mix(vec3(0.80, 0.80, 0.95), vec3(1.0, 0.99, 0.95), smoothstep(-0.32, 0.12, l)); }
          else if (k < 1.5) {
            vec3 w = mix(vec3(0.86, 0.93, 1.0), vec3(1.0), s);
            vec3 sp = mix(vec3(1.0, 0.86, 0.55), vec3(1.0, 0.80, 0.86), s);
            vec3 au = mix(vec3(1.0, 0.80, 0.38), vec3(1.0, 0.90, 0.55), s);
            tint = (w * uSeason.x + sp * uSeason.y + au * uSeason.z) * (0.75 + 1.4 * vFlash);
          }
          else if (k < 2.5) tint = mix(vec3(0.99, 0.70, 0.80), vec3(1.0, 0.88, 0.92), s);
          else if (k < 3.5) tint = s < 0.4 ? vec3(1.0, 0.99, 0.95) : s < 0.7 ? vec3(1.0, 0.86, 0.36) : vec3(0.82, 0.74, 0.98);
          else if (k < 4.5) tint = s < 0.3 ? vec3(0.98, 0.76, 0.24) : s < 0.55 ? vec3(0.95, 0.54, 0.18) : s < 0.8 ? vec3(0.99, 0.86, 0.38) : vec3(0.80, 0.34, 0.20);
          else tint = s < 0.5 ? vec3(1.0, 1.0, 0.96) : s < 0.75 ? vec3(0.98, 0.82, 0.92) : vec3(0.78, 0.84, 1.0);
          vec3 c = t.rgb * tint * vLight;
          gl_FragColor = vec4(c, t.a * vFade);
        }`,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
    this.upload();
  }

  pickKind(season) {
    const x = this.r(); let acc = 0;
    for (const [k, w] of MIX[season]) { acc += w; if (x < acc) return k; }
    return MIX[season][0][0];
  }
  applyKind(i) {
    const P = PH[this.kind[i]], s = this.seed[i];
    this.sink[i] = P.sink[0] + (P.sink[1] - P.sink[0]) * ((s * 13.7) % 1);
    this.size[i] = P.size[0] + (P.size[1] - P.size[0]) * ((s * 31.3) % 1);
  }
  ground(x, z) {
    const G = this.G, fx = Math.max(0, Math.min(G - 1.001, ((x / R_ISL + 1) / 2) * (G - 1))), fz = Math.max(0, Math.min(G - 1.001, ((z / R_ISL + 1) / 2) * (G - 1)));
    const i = fx | 0, j = fz | 0, ax = fx - i, az = fz - j, o = j * G + i, g = this.grid;
    return (g[o] * (1 - ax) + g[o + 1] * ax) * (1 - az) + (g[o + G] * (1 - ax) + g[o + G + 1] * ax) * az;
  }
  // spread particles through the water (as if the globe was shaken a moment ago)
  scatter(fill = 0.9) {
    const r = this.r;
    for (let i = 0; i < this.n; i++) {
      let x, y, z;
      for (;;) { x = (r() * 2 - 1) * WALL; y = (r() * 2 - 1) * WALL; z = (r() * 2 - 1) * WALL; if (x * x + y * y + z * z < WALL * WALL && y > this.ground(x, z) + 0.02 && r() < fill) break; }
      this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
      this.v[i * 3] = this.v[i * 3 + 2] = 0; this.v[i * 3 + 1] = -this.sink[i];
      this.rest[i] = 0; this.spin[i] = r() * 50;
    }
    this.turb = 0.35;
  }
  settleAll() { // used for reduced motion: everything already lying on the ground
    for (let i = 0; i < this.n; i++) { const x = this.p[i * 3], z = this.p[i * 3 + 2]; this.p[i * 3 + 1] = this.ground(x, z) + 0.003; this.rest[i] = 1; }
    this.turb = 0; this.omega.fill(0); for (const v of this.vort) v.s = 0;
    this.upload();
  }
  energy() { let e = Math.hypot(this.omega[0], this.omega[1], this.omega[2]) + this.turb + this.plume[1]; for (const v of this.vort) e += Math.abs(v.s); return e; }

  shake(dx, dy, dz, strength = 1) {
    const r = this.r;
    const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
    // swirl around a horizontal axis perpendicular to the shake (water sloshes over itself)
    let ax = dz, az = -dx; const al = Math.hypot(ax, az);
    if (al < 0.2) { const a = r() * 6.283; ax = Math.cos(a); az = Math.sin(a); } else { ax /= al; az /= al; }
    const s = (1.1 + r() * 0.6) * strength;
    this.omega[0] += ax * s; this.omega[1] += (r() - 0.5) * 0.8 * strength; this.omega[2] += az * s;
    for (const v of this.vort) {
      for (;;) { v.c[0] = (r() * 2 - 1) * 0.6; v.c[1] = (r() * 2 - 1) * 0.5; v.c[2] = (r() * 2 - 1) * 0.6; if (v.c[0] ** 2 + v.c[1] ** 2 + v.c[2] ** 2 < 0.4) break; }
      const a0 = r() * 2 - 1, a1 = r() * 2 - 1, a2 = r() * 2 - 1, aL = Math.hypot(a0, a1, a2) || 1;
      v.a[0] = a0 / aL; v.a[1] = a1 / aL; v.a[2] = a2 / aL;
      v.s = (2 + r() * 2.5) * strength * (r() < 0.5 ? -1 : 1); v.r = 0.22 + r() * 0.22; v.tau = 0.6 + r() * 1.0;
    }
    this.turb = Math.min(2.0, this.turb + 1.2 * strength);
    // a gentle upwelling through the middle
    this.plume[0] = -dx * 0.25 * strength; this.plume[1] = 0.2 * strength; this.plume[2] = -dz * 0.25 * strength;
    for (let i = 0; i < this.n; i++) {
      // inertia: the water lags behind the glass, plus a random tumble for each flake
      const k = (0.4 + r() * 0.8) * strength;
      let qx = r() * 2 - 1, qy = r() * 2 - 1, qz = r() * 2 - 1; const q = (0.3 + r() * 0.7) * strength / (Math.hypot(qx, qy, qz) || 1);
      this.v[i * 3] += -dx * k + qx * q; this.v[i * 3 + 1] += -dy * k + qy * q; this.v[i * 3 + 2] += -dz * k + qz * q;
      const px = this.p[i * 3], py = this.p[i * 3 + 1], pz = this.p[i * 3 + 2];
      const gy = this.ground(px, pz);
      if (this.rest[i] || py < gy + 0.05) {
        // snow lying on the miniature is thrown up and spread through the whole height of the water
        const top = Math.sqrt(Math.max(0, WALL * WALL - px * px - pz * pz)) * 0.92;
        const target = gy + 0.04 + r() * Math.max(0.05, top - gy - 0.04);
        this.rest[i] = 0; this.v[i * 3 + 1] = (target - py) * PH[this.kind[i]].k * (0.6 + 0.4 * strength); this.p[i * 3 + 1] += 0.006;
      }
    }
  }
  setSeason(s, now) {
    this.season = s;
    for (let i = 0; i < this.n; i++) { this.next[i] = this.pickKind(s); this.swapT[i] = now + 0.15 + this.r() * 1.1; }
  }
  flow(x, y, z, t) {
    const u = this.u, o = this.omega;
    // solid-body swirl of the whole water mass (stays inside the sphere)
    u[0] = o[1] * z - o[2] * y; u[1] = o[2] * x - o[0] * z; u[2] = o[0] * y - o[1] * x;
    for (const v of this.vort) {
      if (Math.abs(v.s) < 0.01) continue;
      const rx = x - v.c[0], ry = y - v.c[1], rz = z - v.c[2];
      const d = rx * v.a[0] + ry * v.a[1] + rz * v.a[2];
      const px = rx - v.a[0] * d, py = ry - v.a[1] * d, pz = rz - v.a[2] * d;
      const f = v.s * Math.exp(-(px * px + py * py + pz * pz) / (v.r * v.r) - d * d / 0.25);
      u[0] += f * (v.a[1] * rz - v.a[2] * ry); u[1] += f * (v.a[2] * rx - v.a[0] * rz); u[2] += f * (v.a[0] * ry - v.a[1] * rx);
    }
    const pl = this.plume;
    if (pl[1] > 0.01) { const f = Math.max(0, 1 - (x * x + z * z) * 0.8 - y * y * 0.3) * 0.7; u[0] += pl[0] * f; u[1] += pl[1] * f; u[2] += pl[2] * f; }
    if (this.turb > 0.005) {
      // curl of (sin(3.1y+1.7z+t), sin(2.7z+3.3x+1.3t), sin(3.5x+2.3y+0.7t))
      const A = this.turb * 0.09;
      const a = Math.cos(3.1 * y + 1.7 * z + t), b = Math.cos(2.7 * z + 3.3 * x + 1.3 * t), c = Math.cos(3.5 * x + 2.3 * y + 0.7 * t);
      u[0] += A * (2.3 * c - 2.7 * b); u[1] += A * (1.7 * a - 3.5 * c); u[2] += A * (3.3 * b - 3.1 * a);
    }
    // keep the flow tangent to the glass near the wall
    const rr = x * x + y * y + z * z;
    if (rr > 0.6) { const l = Math.sqrt(rr), nx = x / l, ny = y / l, nz = z / l, dn = u[0] * nx + u[1] * ny + u[2] * nz; if (dn > 0) { const w = Math.min(1, (l - 0.77) / 0.18); u[0] -= nx * dn * w; u[1] -= ny * dn * w; u[2] -= nz * dn * w; } }
    return u;
  }
  step(dt, now) {
    this.time += dt; const t = this.time;
    const o = this.omega, dOm = Math.exp(-dt / 1.6);
    o[0] *= dOm; o[1] *= dOm; o[2] *= dOm;
    for (const v of this.vort) v.s *= Math.exp(-dt / v.tau);
    this.turb *= Math.exp(-dt / 2.4);
    const dp = Math.exp(-dt / 0.55); this.plume[0] *= dp; this.plume[1] *= dp; this.plume[2] *= dp;
    const E = this.energy();
    const P = this.p, V = this.v;
    let moving = 0;
    const tail = this.lastMoving < this.n * 0.06 && E < 0.05 ? 3 : 1; // the last stragglers drop a little faster
    for (let i = 0; i < this.n; i++) {
      // season morph
      if (this.swapT[i] > 0) {
        const d = now - this.swapT[i];
        if (d >= 0 && this.kind[i] !== this.next[i]) { this.kind[i] = this.next[i]; this.applyKind(i); }
        this.scale[i] = Math.min(1, Math.abs(d) / 0.22);
        if (d > 0.22) { this.swapT[i] = -1; this.scale[i] = 1; }
        moving++;
      }
      const i3 = i * 3;
      let x = P[i3], y = P[i3 + 1], z = P[i3 + 2];
      if (this.rest[i]) {
        if (E < 0.12) continue;
        const u = this.flow(x, y, z, t);
        if (u[0] * u[0] + u[1] * u[1] + u[2] * u[2] < 0.05) continue;
        this.rest[i] = 0; V[i3] = u[0]; V[i3 + 1] = Math.abs(u[1]) + 0.05; V[i3 + 2] = u[2];
      }
      const k = PH[this.kind[i]];
      const u = this.flow(x, y, z, t);
      // the floor turns the current upward: shaken snow is lifted off the miniature
      const gH = (x * x + z * z < R_ISL * R_ISL) ? this.ground(x, z) : Y_F;
      const near = y - gH;
      if (near < 0.08 && u[1] < 0) { const w = 1 - Math.max(0, near) / 0.08; u[1] *= 1 - 0.85 * w; }
      const s = this.seed[i];
      const ph = t * (1.6 + s * 1.2) + s * 40;
      const fl = k.fl * Math.sin(ph), fa = s * 6.283 + t * 0.25;
      const tx = u[0] + fl * Math.cos(fa), ty = u[1] - this.sink[i] * tail * (1 + 0.25 * Math.cos(ph * 2) * (k.fl > 0 ? 1 : 0)), tz = u[2] + fl * Math.sin(fa);
      const a = Math.min(1, k.k * dt);
      V[i3] += (tx - V[i3]) * a; V[i3 + 1] += (ty - V[i3 + 1]) * a; V[i3 + 2] += (tz - V[i3 + 2]) * a;
      x += V[i3] * dt; y += V[i3 + 1] * dt; z += V[i3 + 2] * dt;
      // glass wall
      const rr = Math.sqrt(x * x + y * y + z * z);
      if (rr > WALL) { const nx = x / rr, ny = y / rr, nz = z / rr; x = nx * WALL; y = ny * WALL; z = nz * WALL; const vn = V[i3] * nx + V[i3 + 1] * ny + V[i3 + 2] * nz; if (vn > 0) { V[i3] -= nx * vn * 1.5; V[i3 + 1] -= ny * vn * 1.5; V[i3 + 2] -= nz * vn * 1.5; } }
      // the miniature below
      const g = gH;
      const sp = Math.abs(V[i3]) + Math.abs(V[i3 + 1]) + Math.abs(V[i3 + 2]);
      this.spin[i] += dt * k.spin * (0.4 + sp * 4) * (s < 0.5 ? 1 : -1);
      if (y < g + 0.003) {
        y = g + 0.003;
        const uu = u[0] * u[0] + u[1] * u[1] + u[2] * u[2];
        if (uu < 0.03 && E < 0.7) { this.rest[i] = 1; V[i3] = V[i3 + 1] = V[i3 + 2] = 0; }
        else { V[i3 + 1] = Math.abs(V[i3 + 1]) * 0.3; }
      }
      P[i3] = x; P[i3 + 1] = y; P[i3 + 2] = z;
      if (!this.rest[i]) moving++;
    }
    this.upload();
    this.lastMoving = moving; this.calm = E < 0.05;
    return moving > 0 || E > 0.02;
  }
  upload() {
    const A = this.aA.array, B = this.aB.array;
    for (let i = 0; i < this.n; i++) {
      A[i * 4] = this.p[i * 3]; A[i * 4 + 1] = this.p[i * 3 + 1]; A[i * 4 + 2] = this.p[i * 3 + 2]; A[i * 4 + 3] = this.spin[i];
      B[i * 4] = this.kind[i]; B[i * 4 + 1] = this.seed[i]; B[i * 4 + 2] = this.size[i] * this.scale[i] * (this.rest[i] ? 1.25 : 1); B[i * 4 + 3] = this.rest[i];
    }
    this.aA.needsUpdate = true; this.aB.needsUpdate = true;
  }
}
