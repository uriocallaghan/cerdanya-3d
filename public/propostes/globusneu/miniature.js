// The miniature Cerdanya inside the globe: a rounded island built from the z11 DEM,
// painted in flat gouache masses, with fir forests, villages, flocks, cows and haystacks.
import * as THREE from './vendor/three.module.min.js';
import { rng } from './textures.js';
import { PAINT_GLSL, NOISE_GLSL } from './shaders.js';

export const RD = 1.0;        // half-size of the data square, in globe units (globe radius = 1)
export const R_ISL = 0.895;    // island edge, where it meets the glass
export const Y_F = -0.38;      // water floor
export const RW = 0.975;       // inner glass radius
const H0 = 950;                // metres at floor level

export async function loadData(base) {
  const [bin, js, img] = await Promise.all([
    fetch(base + 'data/terra.bin').then((r) => r.arrayBuffer()),
    fetch(base + 'data/llocs.json').then((r) => r.json()),
    fetch(base + 'data/cobertura.png').then((r) => r.blob()).then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).catch(() => createImageBitmap(b))),
  ]);
  const N = js.meta.N;
  const h16 = new Uint16Array(bin, 0, N * N), mask = new Uint8Array(bin, N * N * 2, N * N);
  const metres = new Float32Array(N * N); for (let i = 0; i < N * N; i++) metres[i] = h16[i] / 16;
  const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
  const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const cover = g.getImageData(0, 0, img.width, img.height).data;
  return { N, metres, mask, cover, C: img.width, coverBitmap: img, meta: js.meta, llocs: js.llocs };
}

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function makeField(data) {
  const { N, metres, mask, cover, C, meta } = data;
  const K = 2.5 * RD / (meta.RDISC * meta.metresPerPx); // vertical exaggeration 2.5
  const grid = (arr, n, u, v) => {
    const fx = Math.max(0, Math.min(n - 1.001, u * n - 0.5)), fy = Math.max(0, Math.min(n - 1.001, v * n - 0.5));
    const x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0, i = y0 * n + x0;
    return (arr[i] * (1 - ax) + arr[i + 1] * ax) * (1 - ay) + (arr[i + n] * (1 - ax) + arr[i + n + 1] * ax) * ay;
  };
  const metresAt = (x, z) => grid(metres, N, (x / RD + 1) / 2, (z / RD + 1) / 2);
  const maskAt = (x, z) => grid(mask, N, (x / RD + 1) / 2, (z / RD + 1) / 2) / 255;
  const coverAt = (x, z) => {
    const u = (x / RD + 1) / 2, v = (z / RD + 1) / 2;
    const px = Math.max(0, Math.min(C - 1, Math.round(u * C - 0.5))), py = Math.max(0, Math.min(C - 1, Math.round(v * C - 0.5)));
    const o = (py * C + px) * 4; return [cover[o] / 255, cover[o + 1] / 255, cover[o + 2] / 255];
  };
  const heightAt = (x, z) => {
    const r = Math.hypot(x, z);
    if (r >= R_ISL) return Y_F;
    const fade = 1 - smooth(0.68, R_ISL, r);
    const q = r / R_ISL;
    const dome = 0.075 * (1 - q * q);
    return Y_F + dome + Math.max(0, metresAt(x, z) - H0) * K * fade;
  };
  const SUN = new THREE.Vector3(-0.55, 0.72, 0.42).normalize();
  const shadowAt = (x, y, z) => {
    // march toward the sun over the height field; soft result 0 (shade) .. 1 (sun)
    let t = 0.006, s = 1;
    for (let k = 0; k < 30; k++) {
      const px = x + SUN.x * t, py = y + SUN.y * t, pz = z + SUN.z * t;
      if (py > Y_F + 0.26) break;
      const h = heightAt(px, pz);
      s = Math.min(s, Math.max(0, (py - h) / (t * 0.18) + 0.15));
      t *= 1.16; t += 0.002;
    }
    return Math.max(0, Math.min(1, s));
  };
  return { K, metresAt, maskAt, coverAt, heightAt, shadowAt, SUN };
}

// ---------- terrain ----------
export function buildTerrain(data, field, shared) {
  const RINGS = 176, SEG = 384, SKIRT = 7;
  const nv = 1 + (RINGS + SKIRT) * SEG;
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), ele = new Float32Array(nv), msk = new Float32Array(nv), sh = new Float32Array(nv), ao = new Float32Array(nv);
  const { heightAt, metresAt, maskAt, shadowAt } = field;
  const put = (i, x, z, skirtY) => {
    const y = skirtY ?? heightAt(x, z);
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    if (skirtY !== undefined) {
      const r = Math.hypot(x, z) || 1; nor[i * 3] = x / r; nor[i * 3 + 1] = -0.2; nor[i * 3 + 2] = z / r; ele[i] = -1; msk[i] = 0; sh[i] = 0.7; ao[i] = 0.6; return;
    }
    const e = 0.0035;
    const nx = heightAt(x - e, z) - heightAt(x + e, z), nz = heightAt(x, z - e) - heightAt(x, z + e), ny = 2 * e;
    const l = Math.hypot(nx, ny, nz); nor[i * 3] = nx / l; nor[i * 3 + 1] = ny / l; nor[i * 3 + 2] = nz / l;
    ele[i] = Math.hypot(x, z) < R_ISL ? metresAt(x, z) : 1600;
    msk[i] = maskAt(x, z);
    sh[i] = shadowAt(x, y, z);
    // concavity AO
    let occ = 0; for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; for (const rr of [0.02, 0.05]) { const d = heightAt(x + Math.cos(a) * rr, z + Math.sin(a) * rr) - y; occ += Math.max(0, d / rr); } }
    ao[i] = Math.max(0, Math.min(1, 1 - occ * 0.09));
  };
  put(0, 0, 0);
  let i = 1;
  for (let rI = 1; rI <= RINGS; rI++) {
    const r = R_ISL * Math.pow(rI / RINGS, 0.92);
    for (let s = 0; s < SEG; s++) { const a = (s / SEG) * Math.PI * 2; put(i++, Math.cos(a) * r, Math.sin(a) * r); }
  }
  for (let k = 1; k <= SKIRT; k++) {
    const y = Y_F - (k / SKIRT) * 0.2; const r = Math.sqrt(Math.max(0, RW * RW - y * y)) - 0.004;
    for (let s = 0; s < SEG; s++) { const a = (s / SEG) * Math.PI * 2; put(i++, Math.cos(a) * r, Math.sin(a) * r, y); }
  }
  const idx = [];
  for (let s = 0; s < SEG; s++) idx.push(0, 1 + ((s + 1) % SEG), 1 + s);
  for (let rI = 0; rI < RINGS + SKIRT - 1; rI++) {
    const a0 = 1 + rI * SEG, b0 = a0 + SEG;
    for (let s = 0; s < SEG; s++) { const s1 = (s + 1) % SEG; idx.push(a0 + s, a0 + s1, b0 + s, a0 + s1, b0 + s1, b0 + s); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('aElev', new THREE.BufferAttribute(ele, 1));
  geo.setAttribute('aMask', new THREE.BufferAttribute(msk, 1));
  geo.setAttribute('aSh', new THREE.BufferAttribute(sh, 1));
  geo.setAttribute('aAO', new THREE.BufferAttribute(ao, 1));
  geo.setIndex(nv > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  const tex = new THREE.Texture(data.coverBitmap); tex.flipY = false; tex.needsUpdate = true; tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.anisotropy = 4;
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...shared, tCover: { value: tex }, uRD: { value: RD } },
    vertexShader: /* glsl */`
      attribute float aElev, aMask, aSh, aAO;
      varying vec3 vL, vN, vNl; varying float vE, vMask, vSh, vAO; varying vec2 vUv;
      void main(){
        vL = position; vNl = normal; vN = normalize(mat3(modelMatrix) * normal);
        vE = aElev; vMask = aMask; vSh = aSh; vAO = aAO;
        vUv = (position.xz / ${RD.toFixed(3)} + 1.0) * 0.5;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D tCover;
      varying vec3 vL, vN, vNl; varying float vE, vMask, vSh, vAO; varying vec2 vUv;
      ${NOISE_GLSL}
      ${PAINT_GLSL}
      vec3 fieldColor(float h){
        // patchwork: hay, fresh green, mown, ploughed-ochre, deep green
        vec3 a = S3(vec3(0.84,0.80,0.50), vec3(0.74,0.86,0.40), vec3(0.92,0.78,0.38));
        vec3 b = S3(vec3(0.64,0.74,0.44), vec3(0.52,0.77,0.33), vec3(0.78,0.74,0.36));
        vec3 c = S3(vec3(0.90,0.84,0.62), vec3(0.90,0.88,0.52), vec3(0.96,0.84,0.52));
        vec3 d = S3(vec3(0.74,0.60,0.44), vec3(0.42,0.68,0.32), vec3(0.78,0.54,0.32));
        vec3 e = S3(vec3(0.56,0.68,0.42), vec3(0.64,0.84,0.42), vec3(0.70,0.72,0.34));
        if (h < 0.22) return a; if (h < 0.44) return b; if (h < 0.62) return c; if (h < 0.78) return e; return d;
      }
      void main(){
        vec4 cov = texture2D(tCover, vUv);
        vec2 p = vL.xz;
        float e = vE;
        float slope = 1.0 - normalize(vNl).y;
        float n1 = fbm(p * 14.0), n2 = vnoise(p * 90.0), n3 = fbm(p * 38.0 + 4.0);
        float procForest = smoothstep(0.52, 0.70, fbm(p * 7.0 + 1.3)) * smoothstep(0.03, 0.10, slope + 0.05);
        float forest = mix(procForest * 0.0, cov.r, smoothstep(0.4, 0.9, vMask));
        float rock = cov.g * vMask;
        float water = cov.b * step(0.5, vMask);
        // meadows by altitude
        vec3 plainC = S3(vec3(0.70,0.76,0.48), vec3(0.66,0.82,0.38), vec3(0.79,0.77,0.42));
        vec3 slopeC = S3(vec3(0.55,0.68,0.43), vec3(0.45,0.73,0.35), vec3(0.68,0.70,0.36));
        vec3 alpC   = S3(vec3(0.68,0.68,0.52), vec3(0.64,0.76,0.42), vec3(0.84,0.73,0.44));
        float tAlt = smoothstep(1230.0, 1650.0, e + (n1 - 0.5) * 260.0);
        float tAlp = smoothstep(1900.0, 2250.0, e + (n1 - 0.5) * 300.0);
        vec3 col = mix(plainC, slopeC, tAlt);
        col = mix(col, alpC, tAlp);
        col *= 0.95 + 0.1 * n3;
        // patchwork fields in the plain
        float plain = (1.0 - smoothstep(1240.0, 1360.0, e)) * (1.0 - smoothstep(0.04, 0.12, slope)) * smoothstep(0.3, 0.7, vMask);
        if (plain > 0.001) {
          float an = 0.5 + (vnoise(p * 3.0) - 0.5) * 0.8;
          mat2 R = mat2(cos(an), -sin(an), sin(an), cos(an));
          vec2 q = R * p * vec2(46.0, 72.0);
          q.x += hash(vec2(floor(q.y), 3.1)) * 3.0;
          vec2 cell = floor(q), f = fract(q);
          float h = hash(cell);
          vec3 fc = fieldColor(h) * (0.94 + 0.12 * hash(cell + 7.0));
          // furrow stripes on some fields
          fc *= 1.0 - 0.06 * step(0.7, hash(cell + 3.0)) * step(0.5, fract(f.x * 6.0));
          float edge = min(min(f.x, 1.0 - f.x) / 46.0 * 72.0, min(f.y, 1.0 - f.y));
          float hedge = 1.0 - smoothstep(0.03, 0.11, edge);
          col = mix(col, fc, plain * 0.92);
          vec3 hedgeC = S3(vec3(0.42,0.52,0.36), vec3(0.33,0.56,0.30), vec3(0.55,0.50,0.28));
          col = mix(col, hedgeC, hedge * plain * 0.55 * step(0.35, hash(cell + 11.0)));
        }
        // spring flowers in meadows / autumn russet dabs
        float fl = step(0.965, hash(floor(p * 260.0))) * (1.0 - forest) * (1.0 - plain * 0.6) * (1.0 - tAlp * 0.5);
        vec3 flC = mix(vec3(1.0, 0.95, 0.55), vec3(1.0, 0.86, 0.92), step(0.5, hash(floor(p * 260.0) + 5.0)));
        col = mix(col, flC, fl * uSeason.y * 0.8);
        // forest floor (the trees stand on it)
        vec3 forC = S3(vec3(0.19,0.36,0.31), vec3(0.17,0.40,0.30), vec3(0.25,0.38,0.27));
        col = mix(col, forC * (0.9 + 0.2 * n2), smoothstep(0.28, 0.62, forest));
        // rock and scree
        float steepRock = smoothstep(0.42, 0.62, slope) * smoothstep(1900.0, 2150.0, e);
        vec3 rockC = mix(vec3(0.70, 0.64, 0.70), vec3(0.84, 0.79, 0.80), n2);
        col = mix(col, rockC, smoothstep(0.25, 0.6, max(rock, steepRock)));
        // snow (winter only)
        float snowLine = 2230.0 + (n1 - 0.5) * 300.0;
        float snow = uSeason.x * smoothstep(snowLine, snowLine + 130.0, e) * (1.0 - 0.55 * smoothstep(0.5, 0.8, slope));
        snow = max(snow, uSeason.x * 0.8 * smoothstep(0.62, 0.66, n3) * smoothstep(1950.0, 2100.0, e) * (1.0 - smoothstep(0.3, 0.6, slope)));
        col = mix(col, vec3(0.985, 0.98, 1.0), snow);
        // river and lakes
        float wm = smoothstep(0.40, 0.52, water);
        float bank = smoothstep(0.26, 0.40, water) * (1.0 - wm);
        col = mix(col, col * vec3(0.86, 0.92, 0.80), bank * 0.6);
        vec3 waterC = S3(vec3(0.44,0.64,0.86), vec3(0.32,0.62,0.88), vec3(0.36,0.58,0.80));
        col = mix(col, waterC * (0.92 + 0.16 * n2), wm);
        // the earth skirt under the floor (seen through the glass)
        if (e < 0.0) col = mix(vec3(0.43, 0.30, 0.22), vec3(0.55, 0.40, 0.28), n3);
        // gouache brush mottling
        col *= 0.95 + 0.1 * fbm(p * 55.0 + 9.0);
        vec3 n = normalize(vN);
        vec3 c = paint(col, n, vSh, vAO);
        c += wm * vec3(0.10, 0.13, 0.16) * (0.5 + 0.5 * n2);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}

// ---------- props (instanced) ----------
function partGeo(parts) {
  // parts: [{ geo, part }] — merged, non-indexed, with an aPart attribute
  const P = [], Nn = [], A = [];
  for (const { geo, part } of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo; g.computeVertexNormals();
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i++) { P.push(p[i]); Nn.push(n[i]); }
    for (let i = 0; i < p.length / 3; i++) A.push(part);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(A, 1));
  return g;
}
const T = (geo, f) => { f(geo); return geo; };

function propMaterial(shared, mode) {
  return new THREE.ShaderMaterial({
    uniforms: shared,
    defines: { MODE: mode },
    vertexShader: /* glsl */`
      attribute float aPart;
      attribute vec3 iOff; attribute vec4 iRS; attribute vec3 iC0; attribute vec3 iC1; attribute vec2 iSh;
      varying vec3 vN, vC; varying float vSh, vPart, vY, vSeed, vE;
      uniform vec3 uSeason;
      void main(){
        float c = cos(iRS.x), s = sin(iRS.x);
        vec3 p = position * iRS.yzw;
        p = vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
        vec3 n = normal / iRS.yzw; n = vec3(c * n.x + s * n.z, n.y, -s * n.x + c * n.z);
        vN = normalize(mat3(modelMatrix) * n);
        vC = aPart < 0.5 ? iC0 : iC1; vPart = aPart; vSh = iSh.x; vE = iSh.y; vY = position.y; vSeed = iC1.z;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p + iOff, 1.0);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vN, vC; varying float vSh, vPart, vY, vSeed, vE;
      ${NOISE_GLSL}
      ${PAINT_GLSL}
      void main(){
        vec3 n = normalize(vN);
        vec3 col = vC;
        float sh = vSh;
        #if MODE == 1
          // fir: deep blue-green, sunny side dabs, snow-dusted tops in winter
          if (vPart > 0.5) col = vec3(0.36, 0.25, 0.18);
          float up = n.y;
          float snow = uSeason.x * smoothstep(0.15, 0.6, up) * smoothstep(1900.0, 2200.0, vE + vSeed * 300.0);
          col = mix(col, vec3(0.97, 0.97, 1.0), snow * 0.9);
          vec3 c = paint(col, n, sh, 0.85 + 0.15 * vY);
          float lit = smoothstep(0.1, 0.7, dot(n, uSun)) * sh;
          c += vec3(0.12, 0.16, 0.05) * lit * (1.0 - snow) * step(0.5, fract(vY * 3.0 + vSeed));
        #elif MODE == 2
          // round deciduous tree, season-dependent
          if (vPart > 0.5) col = vec3(0.40, 0.29, 0.22);
          else {
            vec3 green = col;
            vec3 blossom = mix(vec3(1.0, 0.80, 0.86), vec3(1.0, 0.94, 0.96), fract(vSeed * 7.0));
            vec3 spring = vSeed < 0.5 ? blossom : green * vec3(1.05, 1.12, 0.95);
            vec3 autumn = mix(vec3(0.96, 0.70, 0.22), vec3(0.90, 0.46, 0.18), fract(vSeed * 5.3));
            autumn = mix(autumn, vec3(0.98, 0.84, 0.36), step(0.7, fract(vSeed * 11.0)));
            vec3 winter = mix(vec3(0.62, 0.52, 0.52), vec3(0.72, 0.62, 0.56), fract(vSeed * 3.1));
            col = S3(winter, spring, autumn);
          }
          vec3 c = paint(col, n, sh, 0.85 + 0.15 * vY);
        #else
          vec3 c = paint(col, n, sh, 1.0);
        #endif
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
}

function instanced(geo, list, mat) {
  const n = list.length;
  const off = new Float32Array(n * 3), rs = new Float32Array(n * 4), c0 = new Float32Array(n * 3), c1 = new Float32Array(n * 3), sh = new Float32Array(n * 2);
  list.forEach((o, i) => { off.set(o.p, i * 3); rs.set([o.rot, o.s[0], o.s[1], o.s[2]], i * 4); c0.set(o.c0, i * 3); c1.set(o.c1, i * 3); sh.set([o.sh, o.e ?? 0], i * 2); });
  geo.setAttribute('iOff', new THREE.InstancedBufferAttribute(off, 3));
  geo.setAttribute('iRS', new THREE.InstancedBufferAttribute(rs, 4));
  geo.setAttribute('iC0', new THREE.InstancedBufferAttribute(c0, 3));
  geo.setAttribute('iC1', new THREE.InstancedBufferAttribute(c1, 3));
  geo.setAttribute('iSh', new THREE.InstancedBufferAttribute(sh, 2));
  geo.instanceCount = n;
  const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; return m;
}

const hex = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

export function buildProps(data, field, shared) {
  const r = rng(42);
  const { heightAt, coverAt, metresAt, maskAt, shadowAt } = field;
  const group = new THREE.Group();
  const slopeAt = (x, z) => { const e = 0.006; return Math.hypot(heightAt(x + e, z) - heightAt(x - e, z), heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e); };
  const noise = (x, z) => Math.sin(x * 23.1 + Math.sin(z * 17.3)) * 0.5 + Math.sin(z * 19.7 + Math.sin(x * 13.1) * 1.3) * 0.5;

  // villages first (trees keep clear of them)
  const villages = [];
  for (const l of data.llocs) {
    const x = (l.u * 2 - 1) * RD, z = (l.v * 2 - 1) * RD;
    if (Math.hypot(x, z) > R_ISL - 0.03) continue;
    villages.push({ ...l, x, z, y: heightAt(x, z) });
  }
  const nearVillage = (x, z, d) => villages.some((v) => (v.x - x) ** 2 + (v.z - z) ** 2 < d * d * (v.p >= 3 ? 2.2 : 1));

  // ---- fir forests
  const firs = [], rounds = [];
  const SP = 0.0105;
  for (let gz = -R_ISL; gz < R_ISL; gz += SP) for (let gx = -R_ISL; gx < R_ISL; gx += SP) {
    const x = gx + (r() - 0.5) * SP * 0.95, z = gz + (r() - 0.5) * SP * 0.95;
    const rad = Math.hypot(x, z); if (rad > R_ISL - 0.025) continue;
    const m = maskAt(x, z), [fc, rk, wt] = coverAt(x, z);
    const proc = Math.max(0, Math.min(1, (noise(x * 0.42, z * 0.42) * 0.5 + 0.5 - 0.52) / 0.18));
    let f = fc * m + proc * (1 - m) * 0.85;
    const e = metresAt(x, z);
    if (e > 2280) f *= Math.max(0, 1 - (e - 2280) / 120);
    if (wt > 0.25 || rk > 0.4) f = 0;
    if (r() > Math.pow(f, 1.25) * 1.05) continue;
    if (nearVillage(x, z, 0.022)) continue;
    const y = heightAt(x, z);
    const h = 0.017 + r() * 0.013, w = h * (0.33 + r() * 0.08);
    const tint = r();
    const c = tint < 0.5 ? hex(0x2f6b4f) : tint < 0.85 ? hex(0x245c4a) : hex(0x3a7a52);
    firs.push({ p: [x, y - 0.002, z], rot: r() * 6.28, s: [w, h, w], c0: c, c1: [0, 0, r()], sh: shadowAt(x, y + h * 0.6, z), e });
  }
  // ---- round trees along the rivers and around villages
  for (let k = 0; k < 9000 && rounds.length < 900; k++) {
    const x = (r() * 2 - 1) * R_ISL, z = (r() * 2 - 1) * R_ISL;
    if (Math.hypot(x, z) > R_ISL - 0.03) continue;
    const [, , wt] = coverAt(x, z); const e = metresAt(x, z);
    const byRiver = wt > 0.12 && wt < 0.4 && e < 1500;
    const byVillage = nearVillage(x, z, 0.04) && !nearVillage(x, z, 0.012) && e < 1600;
    if (!(byRiver || (byVillage && r() < 0.35))) continue;
    const y = heightAt(x, z), s = 0.0065 + r() * 0.004;
    rounds.push({ p: [x, y, z], rot: r() * 6.28, s: [s, s * 1.15, s], c0: r() < 0.5 ? hex(0x5fae5a) : hex(0x6fb85c), c1: [0, 0, r()], sh: shadowAt(x, y + s, z), e });
  }
  const firGeo = partGeo([
    { geo: T(new THREE.ConeGeometry(1, 0.62, 6, 1, true), (g) => g.translate(0, 0.39, 0)), part: 0 },
    { geo: T(new THREE.ConeGeometry(0.74, 0.55, 6, 1, true), (g) => g.translate(0, 0.70, 0)), part: 0 },
    { geo: T(new THREE.ConeGeometry(0.46, 0.42, 6, 1, true), (g) => g.translate(0, 0.94, 0)), part: 0 },
    { geo: T(new THREE.CylinderGeometry(0.1, 0.12, 0.12, 4, 1, true), (g) => g.translate(0, 0.06, 0)), part: 1 },
  ]);
  group.add(instanced(firGeo, firs, propMaterial(shared, 1)));
  const roundGeo = partGeo([
    { geo: T(new THREE.IcosahedronGeometry(1, 1), (g) => g.translate(0, 1.25, 0)), part: 0 },
    { geo: T(new THREE.CylinderGeometry(0.14, 0.18, 0.6, 5, 1, true), (g) => g.translate(0, 0.3, 0)), part: 1 },
  ]);
  group.add(instanced(roundGeo, rounds, propMaterial(shared, 2)));

  // ---- villages: houses with red roofs, church towers for the larger ones
  const houses = [], towers = [];
  const walls = [0xf4ecdc, 0xefe2c8, 0xe8dcc6, 0xf6efe2, 0xdccbb0].map(hex);
  const roofs = [0xc4553d, 0xb8483a, 0xcf6a43, 0xa94436, 0xd27650].map(hex);
  for (const v of villages) {
    const cnt = { 4: 38, 3: 16, 2: 8, 1: 3 }[v.p] ?? 2;
    const spread = 0.0045 * Math.sqrt(cnt) + 0.003;
    const vr = rng(Math.round(v.u * 1e5 + v.v * 7e3));
    let placed = 0;
    for (let k = 0; k < cnt * 6 && placed < cnt; k++) {
      const a = vr() * 6.283, d = Math.sqrt(vr()) * spread;
      const x = v.x + Math.cos(a) * d, z = v.z + Math.sin(a) * d;
      if (coverAt(x, z)[2] > 0.3) continue;
      if (slopeAt(x, z) > 0.9) continue;
      if (houses.some((h) => (h.p[0] - x) ** 2 + (h.p[2] - z) ** 2 < 0.0052 ** 2)) continue;
      const y = heightAt(x, z);
      const w = 0.0058 + vr() * 0.002;
      houses.push({ p: [x, y - 0.0015, z], rot: Math.round(vr() * 4) * 1.5708 + (vr() - 0.5) * 0.3 + v.u * 3, s: [w, w * (0.85 + vr() * 0.3), w * 0.78], c0: walls[(vr() * walls.length) | 0], c1: roofs[(vr() * roofs.length) | 0], sh: shadowAt(x, y + 0.004, z) });
      placed++;
    }
    if (v.p >= 3) {
      const x = v.x + 0.002, z = v.z - 0.002, y = heightAt(x, z), s = v.p >= 4 ? 0.0065 : 0.0052;
      towers.push({ p: [x, y - 0.002, z], rot: 0.3, s: [s, s, s], c0: hex(0xe9dcc4), c1: hex(0xa94436), sh: shadowAt(x, y + 0.01, z) });
    }
  }
  const houseGeo = partGeo([
    { geo: T(new THREE.BoxGeometry(1, 0.8, 1), (g) => g.translate(0, 0.4, 0)), part: 0 },
    { geo: T(new THREE.CylinderGeometry(0.72, 0.72, 1.12, 3, 1), (g) => { g.rotateZ(Math.PI / 2); g.rotateX(Math.PI); g.scale(1, 0.62, 1.0); g.translate(0, 0.8 + 0.22, 0); }), part: 1 },
  ]);
  group.add(instanced(houseGeo, houses, propMaterial(shared, 0)));
  const towerGeo = partGeo([
    { geo: T(new THREE.BoxGeometry(1, 3.4, 1), (g) => g.translate(0, 1.7, 0)), part: 0 },
    { geo: T(new THREE.ConeGeometry(0.86, 1.5, 4), (g) => { g.rotateY(Math.PI / 4); g.translate(0, 3.4 + 0.75, 0); }), part: 1 },
  ]);
  group.add(instanced(towerGeo, towers, propMaterial(shared, 0)));

  // ---- flocks of sheep on the summer pastures, cows and haystacks on the plain
  const sheep = [], cows = [], hay = [];
  const pick = (test, tries = 4000) => { for (let k = 0; k < tries; k++) { const x = (r() * 2 - 1) * R_ISL * 0.92, z = (r() * 2 - 1) * R_ISL * 0.92; if (Math.hypot(x, z) > R_ISL - 0.05) continue; if (test(x, z)) return [x, z]; } return null; };
  const pasture = (x, z) => { const e = metresAt(x, z), [f, rk, w] = coverAt(x, z); return maskAt(x, z) > 0.8 && e > 1500 && e < 2250 && f < 0.12 && rk < 0.2 && w < 0.05 && slopeAt(x, z) < 0.55 && !nearVillage(x, z, 0.03); };
  const meadowLow = (x, z) => { const e = metresAt(x, z), [f, , w] = coverAt(x, z); return maskAt(x, z) > 0.8 && e < 1320 && f < 0.1 && w < 0.05 && slopeAt(x, z) < 0.25 && !nearVillage(x, z, 0.014); };
  for (let fI = 0; fI < 16; fI++) {
    const c = pick(pasture); if (!c) break;
    const n = 9 + ((r() * 12) | 0);
    for (let k = 0; k < n; k++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * 0.016;
      const x = c[0] + Math.cos(a) * d, z = c[1] + Math.sin(a) * d * 0.7, y = heightAt(x, z);
      const s = 0.0026 + r() * 0.0006;
      sheep.push({ p: [x, y + s * 0.2, z], rot: r() * 6.28, s: [s, s, s], c0: hex(r() < 0.92 ? 0xfbf8ef : 0x6b5a50), c1: hex(0x4a3b35), sh: shadowAt(x, y + 0.003, z) });
    }
  }
  for (let gI = 0; gI < 10; gI++) {
    const c = pick(meadowLow); if (!c) break;
    const n = 3 + ((r() * 4) | 0);
    for (let k = 0; k < n; k++) {
      const x = c[0] + (r() - 0.5) * 0.02, z = c[1] + (r() - 0.5) * 0.02, y = heightAt(x, z), s = 0.0034;
      const kind = r();
      cows.push({ p: [x, y, z], rot: r() * 6.28, s: [s, s, s], c0: hex(kind < 0.5 ? 0x8a5a3b : kind < 0.8 ? 0xf3ecdf : 0x5e4030), c1: hex(0xf6efe4), sh: shadowAt(x, y + 0.003, z) });
    }
  }
  for (let k = 0; k < 70; k++) {
    const c = pick(meadowLow, 300); if (!c) continue;
    const y = heightAt(c[0], c[1]), s = 0.0032 + r() * 0.0012;
    hay.push({ p: [c[0], y - 0.0005, c[1]], rot: r() * 6.28, s: [s, s * 1.1, s], c0: hex(0xe3c26a), c1: hex(0xc9a24e), sh: shadowAt(c[0], y + 0.003, c[1]) });
  }
  const sheepGeo = partGeo([
    { geo: T(new THREE.SphereGeometry(1, 7, 5), (g) => { g.scale(1.25, 0.9, 0.85); g.translate(0, 1.0, 0); }), part: 0 },
    { geo: T(new THREE.SphereGeometry(0.45, 6, 4), (g) => g.translate(1.25, 1.25, 0)), part: 1 },
  ]);
  group.add(instanced(sheepGeo, sheep, propMaterial(shared, 0)));
  const cowGeo = partGeo([
    { geo: T(new THREE.BoxGeometry(2.0, 0.95, 0.9), (g) => g.translate(0, 1.15, 0)), part: 0 },
    { geo: T(new THREE.BoxGeometry(0.55, 0.55, 0.55), (g) => g.translate(1.2, 1.5, 0)), part: 1 },
    { geo: T(new THREE.BoxGeometry(1.7, 0.7, 0.7), (g) => g.translate(0, 0.35, 0)), part: 0 },
  ]);
  group.add(instanced(cowGeo, cows, propMaterial(shared, 0)));
  const hayGeo = partGeo([
    { geo: T(new THREE.SphereGeometry(1, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), (g) => g.scale(1, 1.3, 1)), part: 0 },
    { geo: T(new THREE.CylinderGeometry(1, 1, 0.3, 8, 1, true), (g) => g.translate(0, 0.0, 0)), part: 1 },
  ]);
  group.add(instanced(hayGeo, hay, propMaterial(shared, 0)));

  return { group, villages, counts: { firs: firs.length, rounds: rounds.length, houses: houses.length, sheep: sheep.length, cows: cows.length, hay: hay.length } };
}
