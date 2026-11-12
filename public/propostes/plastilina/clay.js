// Plastilina — the clay: a hand-modelled detail texture (thumbprints, finger dents,
// tool rakes, smudges) and a waxy clay shading model injected into three's
// standard material (wrap diffuse, warm scatter at the terminator, back translucency).
import * as THREE from './three.module.min.js';

// ---------- seeded random ----------
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// ---------- tileable value noise ----------
function makeNoise(N, cells, rand) {
  const g = new Float32Array(cells * cells); for (let i = 0; i < g.length; i++) g[i] = rand();
  return (x, y) => {
    const fx = (x / N) * cells, fy = (y / N) * cells; const ix = Math.floor(fx), iy = Math.floor(fy);
    const tx = fx - ix, ty = fy - iy; const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const x0 = ((ix % cells) + cells) % cells, y0 = ((iy % cells) + cells) % cells, x1 = (x0 + 1) % cells, y1 = (y0 + 1) % cells;
    const a = g[y0 * cells + x0], b = g[y0 * cells + x1], c = g[y1 * cells + x0], d = g[y1 * cells + x1];
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}

// ---------- the detail texture ----------
// RGBA8: RG = tangent normal of the clay surface marks, B = height (cavity), A = marbling streaks
export function makeDetailTexture(N = 512, seed = 7) {
  const rand = rng(seed);
  const H = new Float32Array(N * N);
  const wrap = (v) => ((v % N) + N) % N;
  const stamp = (cx, cy, R, fn) => { // fn(dx,dy) -> dh, applied with wrap-around
    const x0 = Math.floor(cx - R), x1 = Math.ceil(cx + R), y0 = Math.floor(cy - R), y1 = Math.ceil(cy + R);
    for (let y = y0; y <= y1; y++) { const row = wrap(y) * N; for (let x = x0; x <= x1; x++) { const v = fn(x - cx, y - cy); if (v) H[row + wrap(x)] += v; } }
  };
  // fine pores and soft unevenness
  const n1 = makeNoise(N, 64, rand), n2 = makeNoise(N, 16, rand), n3 = makeNoise(N, 128, rand);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) H[y * N + x] = (n2(x, y) - 0.5) * 1.1 + (n1(x, y) - 0.5) * 0.18 + (n3(x, y) - 0.5) * 0.08;
  // finger dents: broad shallow presses with a slightly raised rim
  for (let k = 0; k < 16; k++) {
    const cx = rand() * N, cy = rand() * N, a = 34 + rand() * 40, b = a * (0.55 + rand() * 0.35), th = rand() * Math.PI, c = Math.cos(th), s = Math.sin(th), d = 0.55 + rand() * 0.5;
    stamp(cx, cy, a * 1.25, (dx, dy) => { const u = (dx * c + dy * s) / a, v = (-dx * s + dy * c) / b; const e = u * u + v * v; if (e > 1.6) return 0; return e < 1 ? -d * (1 - e) * (1 - e) : d * 0.35 * Math.sin(((e - 1) / 0.6) * Math.PI); });
  }
  // thumbprints: elliptical whorls/loops of fine ridges
  for (let k = 0; k < 26; k++) {
    const cx = rand() * N, cy = rand() * N, a = 22 + rand() * 18, b = a * (0.62 + rand() * 0.2), th = rand() * Math.PI, c = Math.cos(th), s = Math.sin(th);
    const P = 3.6 + rand() * 1.0, loop = rand() * 1.6, ph = rand() * 6.28, amp = 0.16 + rand() * 0.12, dent = 0.35 + rand() * 0.35;
    stamp(cx, cy, a + 2, (dx, dy) => {
      const u = dx * c + dy * s, v = -dx * s + dy * c; const e = Math.sqrt((u / a) ** 2 + (v / b) ** 2); if (e >= 1) return 0;
      const r = Math.sqrt(u * u + (v * a / b) ** 2) + loop * Math.max(0, u) * 0.35; const ang = Math.atan2(v, u);
      const ridge = Math.sin((r / P) * 6.283 + ph + 1.1 * Math.sin(ang * 2 + ph));
      const env = 1 - e * e; const fade = Math.min(1, (1 - e) * 3.5);
      return -dent * env * env * 0.6 + ridge * amp * fade * (0.6 + 0.4 * env);
    });
  }
  // smudges: dragged finger, a long dent pushing a ridge of clay ahead of it
  for (let k = 0; k < 14; k++) {
    const cx = rand() * N, cy = rand() * N, L = 40 + rand() * 70, w = 7 + rand() * 9, th = rand() * Math.PI * 2, c = Math.cos(th), s = Math.sin(th), d = 0.4 + rand() * 0.4;
    stamp(cx, cy, L + w * 2, (dx, dy) => { const u = dx * c + dy * s, v = -dx * s + dy * c; if (u < -L || u > L + w * 1.5) return 0; const t = (u + L) / (2 * L); const vv = v / w; if (Math.abs(vv) > 2) return 0;
      const prof = Math.exp(-vv * vv * 1.2); const along = Math.sin(Math.min(1, t) * Math.PI); const bump = u > L ? Math.exp(-(((u - L) / w) ** 2) * 2) * Math.exp(-vv * vv) * 0.8 : 0;
      return (-d * prof * along + bump * d) + 0.12 * d * Math.sin(v * 1.9) * prof * along; });
  }
  // tool rakes: a modelling tool with teeth drawn across the clay
  for (let k = 0; k < 7; k++) {
    const cx = rand() * N, cy = rand() * N, L = 30 + rand() * 50, w = 10 + rand() * 8, th = rand() * Math.PI * 2, c = Math.cos(th), s = Math.sin(th), d = 0.25 + rand() * 0.2;
    stamp(cx, cy, L + w, (dx, dy) => { const u = dx * c + dy * s, v = -dx * s + dy * c; if (Math.abs(u) > L || Math.abs(v) > w) return 0; const env = Math.sin((1 - Math.abs(u) / L) * Math.PI / 2) * (1 - (v / w) ** 4);
      return d * env * Math.sin(v * 1.35) - d * 0.4 * env; });
  }
  // normalise height
  let mn = 1e9, mx = -1e9; for (const v of H) { if (v < mn) mn = v; if (v > mx) mx = v; }
  const data = new Uint8Array(N * N * 4);
  const K = 5.5 / (mx - mn);
  const m1 = makeNoise(N, 6, rand), m2 = makeNoise(N, 12, rand), m3 = makeNoise(N, 24, rand);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    const hx = (H[y * N + wrap(x + 1)] - H[y * N + wrap(x - 1)]) * K, hy = (H[wrap(y + 1) * N + x] - H[wrap(y - 1) * N + x]) * K;
    const l = Math.hypot(hx, hy, 1);
    data[i * 4] = Math.round((-hx / l * 0.5 + 0.5) * 255);
    data[i * 4 + 1] = Math.round((-hy / l * 0.5 + 0.5) * 255);
    data[i * 4 + 2] = Math.round(((H[i] - mn) / (mx - mn)) * 255);
    // kneaded marbling: warped stripes
    const wx = m1(x, y) * 3.2 + m2(x, y) * 1.4 + m3(x, y) * 0.5;
    const st = Math.sin((x / N) * Math.PI * 2 * 2 + (y / N) * Math.PI * 2 + wx * 4.0);
    data[i * 4 + 3] = Math.round((0.5 + 0.5 * st) * 255);
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true; tex.anisotropy = 4; tex.colorSpace = THREE.NoColorSpace; tex.needsUpdate = true;
  return tex;
}

// ---------- shared uniforms (the "boil" is a re-seed of the fine print layer) ----------
export const clayShared = {
  uDetail: { value: null },
  uBoil: { value: new THREE.Vector2(0, 0) },
};

// ---------- the clay material ----------
// opts: color, roughness, scale (detail tiles per world unit), amp (normal strength),
//       marble (0..1), marbleTint (Color), scatter (Color), wrap, rim, extra = {uniforms, vertexHead, vertexBody, fragHead, colorBody, normalBody}
const LIGHT_CHUNK = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
  'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
  `float clayNL = dot( geometryNormal, directLight.direction );
	float clayWrapNL = saturate( ( clayNL + uClayWrap ) / ( 1.0 + uClayWrap ) );
	vec3 clayScat = uClayScatter * ( clayWrapNL - saturate( clayNL ) ) * 1.35;
	float clayRim = 1.0 - saturate( dot( geometryNormal, geometryViewDir ) );
	float clayBack = pow( saturate( dot( geometryViewDir, - directLight.direction ) ), 3.0 ) * clayRim * clayRim;
	reflectedLight.directDiffuse += directLight.color * ( vec3( clayWrapNL ) + clayScat + uClayScatter * clayBack * uClayRim ) * BRDF_Lambert( material.diffuseColor );`
);

let matId = 0;
export function makeClay(o = {}) {
  const mat = new THREE.MeshStandardMaterial({
    color: o.color ?? 0xffffff, roughness: o.roughness ?? 0.62, metalness: 0,
    vertexColors: !!o.vertexColors, side: o.side ?? THREE.FrontSide,
  });
  const u = {
    uDetail: clayShared.uDetail, uBoil: clayShared.uBoil,
    uScale: { value: o.scale ?? 0.35 }, uAmp: { value: o.amp ?? 0.7 },
    uMarble: { value: o.marble ?? 0.0 }, uMarbleTint: { value: new THREE.Color(o.marbleTint ?? 0xffffff) },
    uClayWrap: { value: o.wrap ?? 0.45 }, uClayScatter: { value: new THREE.Color(o.scatter ?? 0xff8a5c) }, uClayRim: { value: o.rim ?? 0.9 },
    ...(o.extra?.uniforms || {}),
  };
  mat.userData.u = u;
  const id = ++matId;
  mat.customProgramCacheKey = () => 'clay' + (o.key || id);
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vClayW; varying vec3 vClayWN; varying vec3 vClayO;
${o.extra?.vertexHead || ''}`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
{
  vec4 cw = vec4( transformed, 1.0 );
  vec3 cn = objectNormal;
  #ifdef USE_INSTANCING
    mat3 cim = mat3( instanceMatrix ); cw = instanceMatrix * cw; cn /= vec3( dot( cim[0], cim[0] ), dot( cim[1], cim[1] ), dot( cim[2], cim[2] ) ); cn = cim * cn;
  #endif
  cw = modelMatrix * cw;
  vClayW = cw.xyz; vClayWN = normalize( mat3( modelMatrix ) * cn ); vClayO = position;
}
${o.extra?.vertexBody || ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vClayW; varying vec3 vClayWN; varying vec3 vClayO;
uniform sampler2D uDetail; uniform vec2 uBoil; uniform float uScale, uAmp, uMarble; uniform vec3 uMarbleTint;
uniform float uClayWrap, uClayRim; uniform vec3 uClayScatter;
float clayCavity = 0.5;
float clayMarbleV = 0.5;
vec3 clayBumpW( vec3 p, vec3 n, float sc, vec2 off ) {
  vec3 w = pow( abs( n ), vec3( 4.0 ) ); w /= ( w.x + w.y + w.z );
  vec3 q = p * sc;
  vec4 tx = texture2D( uDetail, q.zy + off );
  vec4 ty = texture2D( uDetail, q.xz + off * 1.31 );
  vec4 tz = texture2D( uDetail, q.xy + off * 0.73 );
  vec2 nx = tx.xy * 2.0 - 1.0, ny = ty.xy * 2.0 - 1.0, nz = tz.xy * 2.0 - 1.0;
  clayCavity = tx.z * w.x + ty.z * w.y + tz.z * w.z;
  clayMarbleV = tx.w * w.x + ty.w * w.y + tz.w * w.z;
  return w.x * vec3( 0.0, nx.y, nx.x ) + w.y * vec3( ny.x, 0.0, ny.y ) + w.z * vec3( nz.x, nz.y, 0.0 );
}
${o.extra?.fragHead || ''}`)
      .replace('#include <lights_physical_pars_fragment>', LIGHT_CHUNK)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 clayN0 = normalize( vClayWN );
vec3 clayB = clayBumpW( vClayW, clayN0, uScale, uBoil );
diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * uMarbleTint, uMarble * smoothstep( 0.2, 0.9, clayMarbleV ) );
${o.extra?.colorBody || ''}
diffuseColor.rgb *= 0.9 + 0.2 * clayCavity;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec3 clayNW = normalize( clayN0 + clayB * uAmp );
  ${o.extra?.normalBody || ''}
  normal = normalize( ( viewMatrix * vec4( clayNW, 0.0 ) ).xyz );
  #ifdef DOUBLE_SIDED
    normal *= faceDirection;
  #endif
}`);
  };
  return mat;
}
