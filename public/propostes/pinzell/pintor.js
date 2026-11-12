// El pintor: agafa el fotograma que MapLibre acaba de dibuixar (el «model») i
// el torna a pintar a pinzellades. Tot passa en WebGL2, en cinc passades:
//
//   1. preparar   model → mitja resolució, despremultiplicat, amb els moments
//                 (mitjana i mitjana del quadrat de la llum) per a la següent;
//   2. difuminar  gaussiana separable dels moments (horitzontal + vertical);
//   3. tacar      Kuwahara generalitzat de vuit sectors llegit dels moments:
//                 cada píxel tria el veí més llis, i el detall es fon en taques
//                 de vora neta (vuit mostres per píxel en lloc de centenars);
//   4. (tornar a tacar, més ample, perquè les taques creixin);
//   5. quadre     a resolució de pantalla: pinzellades fixes a la pantalla que
//                 esqueixen les vores, paleta de gouache, tinta a les siluetes,
//                 cel pintat al darrere, llum càlida, gra de paper.
//
// El cel (cúmuls) i el tou de pinzellades es pinten un sol cop en textures.

const VERT = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const HEAD = `#version 300 es
precision highp float;
in vec2 vUv;
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
`;

// 1 — model (premultiplicat) o taques (sense premultiplicar) → color·alfa i moments.
const PREP = `${HEAD}
uniform sampler2D uSrc;
uniform float uFlip;
uniform float uPremult;
uniform vec2 uTexel;
layout(location = 0) out vec4 oCol;
layout(location = 1) out vec4 oMom;
vec4 fetch(vec2 uv) {
  vec4 s = texture(uSrc, uv);
  if (uPremult < 0.5) s.rgb *= s.a;
  return s;
}
void main() {
  vec2 uv = vec2(vUv.x, mix(vUv.y, 1.0 - vUv.y, uFlip));
  // Quatre mostres bilineals: un filtre de caixa suau en reduir.
  vec4 s = 0.25 * (fetch(uv + uTexel * vec2(-0.5, -0.5)) + fetch(uv + uTexel * vec2(0.5, -0.5)) +
                   fetch(uv + uTexel * vec2(-0.5, 0.5)) + fetch(uv + uTexel * vec2(0.5, 0.5)));
  float a = s.a;
  vec3 c = a > 0.003 ? s.rgb / a : vec3(0.0);
  float l = lum(c);
  oCol = vec4(c * a, a);
  oMom = vec4(l * a, l * l * a, 0.0, 1.0);
}`;

// 2 — gaussiana separable sobre les dues textures alhora.
const blurSrc = (taps) => `${HEAD}
uniform sampler2D uCol;
uniform sampler2D uMom;
uniform vec2 uDir;
uniform float uOff[${taps}];
uniform float uW[${taps}];
layout(location = 0) out vec4 oCol;
layout(location = 1) out vec4 oMom;
void main() {
  vec4 c = texture(uCol, vUv) * uW[0];
  vec4 m = texture(uMom, vUv) * uW[0];
  for (int i = 1; i < ${taps}; i++) {
    vec2 d = uDir * uOff[i];
    c += (texture(uCol, vUv + d) + texture(uCol, vUv - d)) * uW[i];
    m += (texture(uMom, vUv + d) + texture(uMom, vUv - d)) * uW[i];
  }
  oCol = c;
  oMom = m;
}`;

// 3 — Kuwahara generalitzat: vuit taques veïnes, guanya la més llisa.
const KUWA = `${HEAD}
uniform sampler2D uCol;
uniform sampler2D uMom;
uniform sampler2D uNoise;
uniform vec2 uTexel;
uniform float uRadius;
uniform vec2 uGrain;     // escala del soroll que fa girar els sectors
uniform vec4 uStroke;    // mat2: allarga les taques en el sentit del pinzell
out vec4 o;
void main() {
  float turn = texture(uNoise, gl_FragCoord.xy * uGrain).r * 6.2832;
  float cs = cos(turn), sn = sin(turn);
  mat2 rot = mat2(cs, sn, -sn, cs);
  mat2 stroke = mat2(uStroke.xy, uStroke.zw);
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  float cover = 0.0;
  for (int k = 0; k < 8; k++) {
    float an = float(k) * 0.7853982;
    vec2 d = stroke * (rot * vec2(cos(an), sin(an))) * uRadius * uTexel;
    vec4 c = texture(uCol, vUv + d);
    vec2 m = texture(uMom, vUv + d).rg;
    float a = max(c.a, 1e-4);
    float l = m.r / a;
    float v = max(m.g / a - l * l, 0.0);
    // (1 / variància)^4: selecció gairebé dura, vores netes.
    float w = c.a / pow(2e-5 + v, 4.0) * 1e-16;
    acc += (c.rgb / a) * w;
    wsum += w;
    cover += c.a;
  }
  vec4 centre = texture(uCol, vUv);
  vec3 col = wsum > 0.0 ? acc / wsum : vec3(0.0);
  o = vec4(col, smoothstep(0.02, 0.35, max(cover * 0.125, centre.a)));
}`;

// El cel: es pinta un cop en una textura que fa la volta sencera (u = rumb).
const SKY = `${HEAD}
out vec4 o;
const float PERIOD = 2.0;   // el món del cel fa 2 × 1 i es repeteix en x
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
// Soroll de valor periòdic en x (freq cel·les per unitat).
float vnoise(vec2 p, float freq) {
  p *= freq;
  float per = PERIOD * freq;
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float x0 = mod(i.x, per), x1 = mod(i.x + 1.0, per);
  float a = hash12(vec2(x0, i.y)), b = hash12(vec2(x1, i.y));
  float c = hash12(vec2(x0, i.y + 1.0)), d = hash12(vec2(x1, i.y + 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p, float freq) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p + float(i) * 7.3, freq); freq *= 2.0; a *= 0.5; }
  return s / 0.9375;
}
float fbm2(vec2 p, float freq) {
  return (vnoise(p, freq) + 0.5 * vnoise(p + 7.3, freq * 2.0)) / 1.5;
}
// El sobre d'un banc de cúmuls: fins on puja el núvol a cada columna.
// Base plana; on el soroll fa torre, el cim s'enfila.
float crest(float x, float base, float rise, float seed, float cover) {
  float tower = smoothstep(cover, cover + 0.3, fbm2(vec2(x, seed), 1.4));
  float lump = fbm2(vec2(x, seed + 3.0), 6.0);
  return base + rise * tower * (0.35 + 0.9 * lump);
}
// Discos sobre una graella, dins del sobre, pintats l'un damunt de l'altre
// com ho faria un pintor: els de baix tapen els de dalt, i cadascun porta la
// seva mitja lluna d'ombra. Torna (prioritat del disc de sobre, llum, cobert).
vec3 puffs(vec2 p, float cell, float base, float rise, float seed, float cover) {
  float best = -1e9, lam = 0.0, hit = 0.0;
  vec2 ip = floor(p / cell);
  float per = PERIOD / cell;
  vec3 L = normalize(vec3(-0.52, 0.76, 0.38));
  // El radi no passa mai d'1,15 cel·les: n'hi ha prou amb les nou veïnes.
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 id = ip + vec2(float(i), float(j));
      vec2 wid = vec2(mod(id.x, per), id.y);
      vec2 h = hash22(wid + seed);
      vec2 c = (id + 0.15 + 0.7 * h) * cell;
      float top = crest(c.x, base, rise, seed, cover);
      float t = (c.y - base) / max(top - base, 1e-3);
      if (top - base < cell * 0.6 || t < -0.1 || t > 1.0) continue;
      // Discos grossos al cor, petits cap al cim.
      float r = cell * (0.72 + 0.43 * hash12(wid + seed + 9.1)) * (1.0 - 0.4 * clamp(t, 0.0, 1.0));
      vec2 dlt = (p - c) / r;
      float d2 = dot(dlt, dlt);
      if (d2 >= 1.0) continue;
      float prio = -c.y + cell * 1.2 * hash12(wid + seed + 4.7);
      if (prio > best) {
        best = prio;
        lam = dot(normalize(vec3(dlt, sqrt(1.0 - d2))), L);
        hit = 1.0;
      }
    }
  }
  return vec3(best, lam, hit);
}
// Un banc: discos grossos que fan la massa i de petits que arrissen la
// vora. Torna (llum 0..1, posició vertical dins del núvol, 0, cobertura).
vec4 bank(vec2 p, float cell, float base, float rise, float seed, float cover, float form) {
  // Fora de la franja on pot haver-hi núvol, res a calcular.
  if (p.y < base - cell * 1.5 || p.y > base + rise * 1.3 + cell * 1.5) return vec4(0.0);
  vec3 a = puffs(p, cell, base, rise, seed, cover);
  vec3 b = puffs(p, cell * 0.42, base, rise, seed, cover);
  if (a.z + b.z < 0.5) return vec4(0.0);
  float top = crest(p.x, base, rise, seed, cover);
  float t = clamp((p.y - base) / max(top - base, 0.02), -0.2, 1.2);
  float wob = (fbm(p * 2.0 + seed, 8.0) - 0.5) * 0.16;
  // La llum ve de dalt a l'esquerra: el cim és blanc i el ventre lila, i
  // cada bony és clar del costat del sol i ombrívol de l'altre.
  float lam = a.z > 0.5 ? a.y : b.y;
  float light = form * t + (1.0 - form) * lam + wob;
  return vec4(light, t, 0.0, 1.0);
}
vec3 tones(float light, float warm) {
  // Tres tons de pintor: cim blanc lluminós, cos blau pàl·lid, ventre lila.
  vec3 belly = vec3(0.60, 0.66, 0.88);
  vec3 body = vec3(0.81, 0.87, 0.98);
  vec3 lit = mix(vec3(1.0), vec3(1.0, 0.98, 0.92), warm);
  vec3 c = mix(belly, body, smoothstep(0.20, 0.24, light));
  c = mix(c, lit, smoothstep(0.40, 0.44, light));
  return c;
}
void main() {
  vec2 p = vec2(vUv.x * PERIOD, vUv.y);
  // El blau: zenit net i fondo, pàl·lid i càlid a l'altura de l'horitzó,
  // i altre cop blau, més suau, per sota de la vall que sura.
  vec3 zen = vec3(0.20, 0.50, 0.87);
  vec3 mid = vec3(0.35, 0.64, 0.93);
  vec3 low = vec3(0.64, 0.83, 0.96);
  vec3 glow = vec3(0.97, 0.93, 0.82);
  vec3 under = vec3(0.56, 0.76, 0.94);
  vec3 deep = vec3(0.38, 0.61, 0.90);
  float y = p.y + (fbm(p * 1.5, 2.0) - 0.5) * 0.05;
  vec3 col = mix(deep, under, smoothstep(0.0, 0.2, y));
  col = mix(col, glow, smoothstep(0.16, 0.36, y));
  col = mix(col, low, smoothstep(0.36, 0.50, y));
  col = mix(col, mid, smoothstep(0.48, 0.72, y));
  col = mix(col, zen, smoothstep(0.68, 1.0, y));
  // Vels alts, molt lleus.
  float veil = fbm(vec2(p.x * 0.7, p.y * 3.0) + 5.0, 2.0);
  col = mix(col, vec3(1.0), smoothstep(0.55, 0.85, veil) * 0.16 * smoothstep(0.55, 0.8, p.y));

  // Tres bancs de cúmuls, de lluny a prop.
  vec4 far = bank(p, 0.040, 0.44, 0.17, 17.0, 0.22, 0.45);
  if (far.w > 0.0) col = mix(col, mix(tones(far.x, 0.7), glow, 0.3), smoothstep(-0.2, 0.15, far.y));
  vec4 tall = bank(p, 0.072, 0.45, 0.50, 3.0, 0.34, 0.45);
  if (tall.w > 0.0) col = mix(col, tones(tall.x, 0.5), smoothstep(-0.15, 0.08, tall.y));
  vec4 near = bank(p, 0.060, -0.06, 0.36, 41.0, 0.04, 0.42);
  if (near.w > 0.0) col = tones(near.x + 0.08, 0.3);
  o = vec4(col, 1.0);
}`;

// 5 — el quadre.
const FINAL = `${HEAD}
uniform sampler2D uPaint;
uniform sampler2D uSrc;
uniform sampler2D uSky;
uniform sampler2D uDab;
uniform sampler2D uNoise;
uniform vec2 uRes;
uniform float uFlip;
uniform vec4 uSkyMap;      // escala x, y; desplaçament x, y
uniform float uDabPx;      // píxels de pantalla per repetició del tou de pinzellades
uniform float uPush;       // quant esqueixa cada pinzellada les vores (px)
uniform float uInk;        // amplada de la tinta (px)
uniform float uHaze;       // calitja de la llunyania, 0..1 (segons la inclinació)
uniform float uOnlySky;
uniform float uRaw;
uniform float uSlab;      // gruix de terra sota la vall (px)
out vec4 o;
float srcA(vec2 uv) {
  return texture(uSrc, vec2(uv.x, mix(uv.y, 1.0 - uv.y, uFlip))).a;
}
vec3 gouache(vec3 c, float tone, vec2 jit) {
  float l = lum(c);
  // Més color: els verds són els protagonistes.
  c = mix(vec3(l), c, 1.4);
  float green = clamp((c.g - max(c.r, c.b)) * 6.0, 0.0, 1.0);
  c = mix(c, c * vec3(0.95, 1.08, 0.88), green * 0.6);
  // Ombres blaves i violetes, mai grises; llums de crema.
  c = mix(c, c * vec3(0.62, 0.80, 1.22) + vec3(0.01, 0.03, 0.08), smoothstep(0.40, 0.10, l) * 0.7);
  c += vec3(0.08, 0.06, -0.03) * smoothstep(0.5, 0.9, l);
  // Cada pinzellada porta una mica més de groc o de blau a la punta.
  c *= 1.0 + jit.x * vec3(0.05, 0.0, -0.06) + jit.y * vec3(-0.02, 0.03, 0.0);
  // Pocs valors, clars: la llum salta d'un graó a l'altre, i cada
  // pinzellada cau en un graó o en el veí. Així es veuen les taques.
  float n = 6.0;
  float q = (l + tone * 0.11) * n, f = fract(q);
  float lq = (floor(q) + smoothstep(0.36, 0.64, f)) / n;
  c *= mix(1.0, lq / max(l, 0.03), 0.85);
  return clamp(c, 0.0, 1.0);
}
void main() {
  vec2 px = gl_FragCoord.xy;
  if (uRaw > 0.5) {
    // Taller: el model tal com surt de MapLibre, sobre gris.
    vec4 s = texture(uSrc, vec2(vUv.x, mix(vUv.y, 1.0 - vUv.y, uFlip)));
    o = vec4(s.rgb + vec3(0.5) * (1.0 - s.a), 1.0);
    return;
  }
  vec4 dab = texture(uDab, px / uDabPx);
  vec2 jit = dab.gb * 2.0 - 1.0;
  vec2 push = jit * uPush / uRes;
  vec2 uv = vUv + push;

  vec2 skyUv = (vUv - 0.5) * uSkyMap.xy + uSkyMap.zw + push * 0.6 * uSkyMap.xy;
  vec3 sky = texture(uSky, skyUv).rgb;
  vec3 col = sky;
  float ink = 0.0;
  float a = 0.0;
  if (uOnlySky < 0.5) {
    vec4 p = texture(uPaint, uv);
    a = srcA(uv);
    vec3 g = gouache(p.rgb, dab.r - 0.5, jit);
    // Llunyania: cap amunt de la pantalla tot es torna més blau i més pàl·lid.
    float far = smoothstep(0.42, 1.0, vUv.y) * uHaze;
    g = mix(g, mix(vec3(lum(g)), g, 0.8) * 0.72 + vec3(0.2, 0.25, 0.34), far);

    // Tinta: vores fortes de llum i silueta contra el cel, amb pols tremolós.
    vec3 nz = texture(uNoise, px / 173.0).rgb;
    vec2 e = uInk / uRes;
    vec2 uw = vUv + (nz.rg - 0.5) * 3.0 / uRes + push * 0.5;
    vec4 pl = texture(uPaint, uw - vec2(e.x, 0.0)), pr = texture(uPaint, uw + vec2(e.x, 0.0));
    vec4 pd = texture(uPaint, uw - vec2(0.0, e.y)), pu = texture(uPaint, uw + vec2(0.0, e.y));
    float gl = length(vec2(lum(pr.rgb) - lum(pl.rgb), lum(pu.rgb) - lum(pd.rgb)));
    float al = srcA(uw - vec2(e.x, 0.0)), ar = srcA(uw + vec2(e.x, 0.0));
    float ad = srcA(uw - vec2(0.0, e.y)), au = srcA(uw + vec2(0.0, e.y));
    float ga = max(max(al, ar), max(ad, au)) - min(min(al, ar), min(ad, au));
    float press = 0.55 + 0.45 * nz.b;
    ink = smoothstep(0.10, 0.24, gl) * 0.42 * press * a;
    ink = max(ink, smoothstep(0.35, 0.8, ga) * 0.8 * press * smoothstep(0.15, 0.6, a));

    col = mix(sky, g, a);

    // El gruix de la vall que sura: sota la vora de baix, quatre franges de
    // terra (ocre, bru rosat, lila) que es desfan en el cel. El model no té
    // parets; aquest tall el posa el pintor mirant quanta terra té al damunt.
    // (Només on no hi ha terra a sota: als entrants de la carena no hi va.)
    if (a < 0.98 && srcA(uv - vec2(0.0, uSlab * 0.5 / uRes.y)) + srcA(uv - vec2(0.0, uSlab * 1.4 / uRes.y)) < 0.1) {
      float rough = texture(uNoise, vec2(px.x / 9000.0, 0.37)).r + 0.5 * texture(uNoise, vec2(px.x / 3300.0, 0.71)).g;
      float hgt = uSlab * (0.5 + 0.7 * rough) / uRes.y;
      vec2 su = uv;
      float a1 = srcA(su + vec2(0.0, hgt * 0.22));
      float a2 = srcA(su + vec2(0.0, hgt * 0.48));
      float a3 = srcA(su + vec2(0.0, hgt * 0.74));
      float a4 = srcA(su + vec2(0.0, hgt));
      vec4 earth = vec4(0.0);
      earth = mix(earth, vec4(0.72, 0.70, 0.86, 0.55), step(0.5, a4));
      earth = mix(earth, vec4(0.58, 0.50, 0.66, 0.9), step(0.5, a3));
      earth = mix(earth, vec4(0.66, 0.47, 0.40, 1.0), step(0.5, a2));
      earth = mix(earth, vec4(0.80, 0.62, 0.42, 1.0), step(0.5, a1));
      earth.rgb *= 1.0 + (dab.r - 0.5) * 0.25;
      col = mix(col, earth.rgb, earth.a * (1.0 - a));
    }
  }
  col = mix(col, col * vec3(0.20, 0.27, 0.22), ink);

  // La pasta: cada pinzellada una mica més clara o més fosca, amb pèls.
  float tone = dab.r - 0.5;
  col *= 1.0 + tone * 0.09;
  // Llum de sol que entra per dalt a l'esquerra.
  vec2 sun = vUv - vec2(0.08, 1.02);
  sun.x *= uRes.x / uRes.y;
  col += vec3(1.0, 0.86, 0.58) * 0.26 * exp(-dot(sun, sun) * 2.6);
  // Paper: gra fi fix a la pantalla i una mica d'ombra a les vores.
  float grain = texture(uNoise, px / 256.0).g + texture(uNoise, px / 97.0 + 0.37).b - 1.0;
  col *= 1.0 + grain * 0.07;
  vec2 v = vUv - 0.5;
  col *= 1.0 - dot(v, v) * 0.28;
  o = vec4(col, 1.0);
}`;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** El tou de pinzellades: milers de traços curts, cadascun amb un to (R) i
 * una empenta (G, B) propis. Es repeteix sense costura. */
function makeDabs(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  x.fillStyle = 'rgb(128,128,128)';
  x.fillRect(0, 0, size, size);
  const rnd = mulberry32(1974);
  for (let i = 0; i < 2400; i++) {
    const px = rnd() * size;
    const py = rnd() * size;
    const ang = 0.28 + (rnd() - 0.5) * 1.3;
    const len = 18 + rnd() * 30;
    const wid = 7 + rnd() * 9;
    const tone = 128 + (rnd() - 0.5) * 170;
    const gx = (rnd() * 255) | 0;
    const gy = (rnd() * 255) | 0;
    const hairs = 2 + ((rnd() * 4) | 0);
    const hairTone = [];
    for (let h = 0; h < hairs; h++) hairTone.push([(rnd() - 0.5) * wid * 0.8, tone + (rnd() - 0.5) * 60, 0.8 + rnd()]);
    for (let oy = -size; oy <= size; oy += size) {
      for (let ox = -size; ox <= size; ox += size) {
        const cx = px + ox;
        const cy = py + oy;
        if (cx < -40 || cy < -40 || cx > size + 40 || cy > size + 40) continue;
        x.save();
        x.translate(cx, cy);
        x.rotate(ang);
        x.fillStyle = `rgb(${tone | 0},${gx},${gy})`;
        x.beginPath();
        x.roundRect(-len / 2, -wid / 2, len, wid, [wid * 0.5, wid * 0.25, wid * 0.5, wid * 0.3]);
        x.fill();
        for (const [off, t, w] of hairTone) {
          x.strokeStyle = `rgb(${Math.max(0, Math.min(255, t)) | 0},${gx},${gy})`;
          x.lineWidth = w;
          x.beginPath();
          x.moveTo(-len / 2 + wid * 0.5, off);
          x.lineTo(len / 2 - wid * 0.5, off);
          x.stroke();
        }
        x.restore();
      }
    }
  }
  return c;
}

function makeNoise(size) {
  const data = new Uint8Array(size * size * 4);
  const rnd = mulberry32(42);
  for (let i = 0; i < data.length; i++) data[i] = (rnd() * 256) | 0;
  return data;
}

function gaussTaps(sigma, taps) {
  // Mostres bilineals aparellades d'una gaussiana discreta.
  const radius = (taps - 1) * 2;
  const w = [];
  let sum = 0;
  for (let i = 0; i <= radius; i++) {
    w[i] = Math.exp((-i * i) / (2 * sigma * sigma));
    sum += i === 0 ? w[i] : 2 * w[i];
  }
  const off = new Float32Array(taps);
  const wt = new Float32Array(taps);
  wt[0] = w[0] / sum;
  for (let i = 1; i < taps; i++) {
    const a = w[2 * i - 1];
    const b = w[2 * i];
    wt[i] = (a + b) / sum;
    off[i] = ((2 * i - 1) * a + 2 * i * b) / (a + b);
  }
  return { off, wt };
}

const BLUR_TAPS = 4;

export class Pintor {
  /**
   * @param {WebGL2RenderingContext} gl
   * @param {{shared: boolean}} options shared: el context és el de MapLibre i
   *   el model es copia del framebuffer; si no, es puja des d'un altre canvas.
   */
  constructor(gl, { shared }) {
    this.gl = gl;
    this.shared = shared;
    this.ready = false;
    this.w = 0;
    this.h = 0;
    this.pw = 0;
    this.ph = 0;
    this.srcW = 0;
    this.srcH = 0;
    this.scale = 0.66;
    this.passes = 2;
    this.onlySky = 0;
    this.raw = 0;
    this.skyMap = new Float32Array(4);
    this.stroke = new Float32Array(4);
    this.g1 = gaussTaps(1.5, BLUR_TAPS);
    this.g2 = gaussTaps(2.2, BLUR_TAPS);
  }

  init() {
    const gl = this.gl;
    this.float = !!(gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'));
    this.vao = gl.createVertexArray();
    const vs = this.compile(gl.VERTEX_SHADER, VERT);
    this.prog = {
      prep: this.link(vs, PREP),
      blur: this.link(vs, blurSrc(BLUR_TAPS)),
      kuwa: this.link(vs, KUWA),
      sky: this.link(vs, SKY),
      final: this.link(vs, FINAL),
    };
    this.resetStore();
    // Soroll i pinzellades.
    this.noise = this.texture(256, 256, gl.RGBA8, gl.REPEAT, gl.LINEAR);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 256, gl.RGBA, gl.UNSIGNED_BYTE, makeNoise(256));
    this.dab = this.texture(512, 512, gl.RGBA8, gl.REPEAT, gl.LINEAR);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, makeDabs(512));
    // El cel, un sol cop.
    const big = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 2048);
    this.sky = this.texture(big, big / 2, gl.RGBA8, gl.CLAMP_TO_EDGE, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.sky, 0);
    this.state();
    gl.viewport(0, 0, big, big / 2);
    gl.useProgram(this.prog.sky.p);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    this.src = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.src);
    this.params(gl.CLAMP_TO_EDGE, gl.LINEAR);
    this.ready = true;
  }

  compile(type, source) {
    const gl = this.gl;
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + source);
    return s;
  }

  link(vs, fragment) {
    const gl = this.gl;
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, this.compile(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, '');
      u[name] = gl.getUniformLocation(p, name);
    }
    return { p, u };
  }

  resetStore() {
    const gl = this.gl;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    // El canvas del model ja és premultiplicat: demanar-lo així estalvia que
    // el navegador el desfaci a la CPU.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  }

  params(wrap, filter) {
    const gl = this.gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  }

  texture(w, h, format, wrap, filter) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    this.params(wrap, filter);
    return t;
  }

  /** Un parell de textures (color, moments) amb el seu framebuffer. */
  pair(w, h) {
    const gl = this.gl;
    const col = this.texture(w, h, gl.RGBA8, gl.CLAMP_TO_EDGE, gl.LINEAR);
    const mom = this.texture(w, h, this.float ? gl.RG16F : gl.RGBA8, gl.CLAMP_TO_EDGE, gl.LINEAR);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, col, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, mom, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    if (this.float && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      // Aquest aparell no pinta en mig flotant: moments en 8 bits.
      this.float = false;
      gl.deleteTexture(col);
      gl.deleteTexture(mom);
      gl.deleteFramebuffer(fb);
      return this.pair(w, h);
    }
    return { col, mom, fb };
  }

  single(w, h) {
    const gl = this.gl;
    const col = this.texture(w, h, gl.RGBA8, gl.CLAMP_TO_EDGE, gl.LINEAR);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, col, 0);
    return { col, fb };
  }

  /** Mida de sortida en píxels; refà les teles intermèdies si ha canviat. */
  resize(w, h) {
    if (w === this.w && h === this.h) return;
    const gl = this.gl;
    this.w = w;
    this.h = h;
    const pw = Math.max(8, Math.round(w * this.scale));
    const ph = Math.max(8, Math.round(h * this.scale));
    if (pw === this.pw && ph === this.ph) return;
    this.pw = pw;
    this.ph = ph;
    for (const t of [this.a, this.b, this.c, this.d]) {
      if (!t) continue;
      gl.deleteTexture(t.col);
      if (t.mom) gl.deleteTexture(t.mom);
      gl.deleteFramebuffer(t.fb);
    }
    this.a = this.pair(pw, ph);
    this.b = this.pair(pw, ph);
    this.c = this.single(pw, ph);
    this.d = this.single(pw, ph);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Canvia la resolució interna del pintor (fracció de la de sortida). */
  setScale(scale) {
    if (scale === this.scale) return;
    this.scale = scale;
    this.w = 0;
    this.pw = 0;
  }

  state() {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.CULL_FACE);
    gl.colorMask(true, true, true, true);
    gl.depthMask(false);
  }

  bind(unit, tex, loc) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(loc, unit);
  }

  /** Mitjana i variància al voltant de cada píxel: prepara + difumina. */
  moments(input, premult, flip, texelW, texelH, taps) {
    const gl = this.gl;
    const { prep, blur } = this.prog;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.a.fb);
    gl.useProgram(prep.p);
    this.bind(0, input, prep.u.uSrc);
    gl.uniform1f(prep.u.uFlip, flip);
    gl.uniform1f(prep.u.uPremult, premult);
    gl.uniform2f(prep.u.uTexel, texelW, texelH);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.useProgram(blur.p);
    gl.uniform1fv(blur.u.uOff, taps.off);
    gl.uniform1fv(blur.u.uW, taps.wt);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.b.fb);
    this.bind(0, this.a.col, blur.u.uCol);
    this.bind(1, this.a.mom, blur.u.uMom);
    gl.uniform2f(blur.u.uDir, 1 / this.pw, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.a.fb);
    this.bind(0, this.b.col, blur.u.uCol);
    this.bind(1, this.b.mom, blur.u.uMom);
    gl.uniform2f(blur.u.uDir, 0, 1 / this.ph);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  kuwahara(target, radius, grain, along, across) {
    const gl = this.gl;
    const { kuwa } = this.prog;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
    gl.useProgram(kuwa.p);
    this.bind(0, this.a.col, kuwa.u.uCol);
    this.bind(1, this.a.mom, kuwa.u.uMom);
    this.bind(2, this.noise, kuwa.u.uNoise);
    gl.uniform2f(kuwa.u.uTexel, 1 / this.pw, 1 / this.ph);
    gl.uniform1f(kuwa.u.uRadius, radius);
    gl.uniform2f(kuwa.u.uGrain, grain / 256, grain / 256);
    // Taques allargades en el sentit de la pinzellada (uns 16° amunt).
    const an = 0.28;
    const c = Math.cos(an);
    const s = Math.sin(an);
    const m = this.stroke;
    m[0] = c * c * along + s * s * across;
    m[1] = c * s * (along - across);
    m[2] = m[1];
    m[3] = s * s * along + c * c * across;
    gl.uniform4fv(kuwa.u.uStroke, m);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /**
   * Pinta un fotograma.
   * @param {HTMLCanvasElement|null} source el canvas del model (motor «còpia»)
   * @param {number} bearing graus
   * @param {number} pitch graus
   * @param {number} zoom
   */
  paint(source, bearing, pitch, zoom) {
    const gl = this.gl;
    if (!this.ready) this.init();
    if (!this.a) return;
    this.state();
    // El model, a una textura.
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.src);
    let sw;
    let sh;
    if (this.shared) {
      sw = this.w;
      sh = this.h;
      if (sw !== this.srcW || sh !== this.srcH) {
        gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 0, 0, sw, sh, 0);
      } else {
        gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, sw, sh);
      }
    } else {
      sw = source.width;
      sh = source.height;
      this.resetStore();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }
    this.srcW = sw;
    this.srcH = sh;
    const flip = this.shared ? 0 : 1;

    gl.viewport(0, 0, this.pw, this.ph);
    this.moments(this.src, 1, flip, 1 / sw, 1 / sh, this.g1);
    // De lluny les taques són més fines, perquè la vall sencera hi càpiga;
    // de prop, de pinzell ample.
    const near = Math.min(1, Math.max(0, (zoom - 9.2) / 2.5));
    this.kuwahara(this.c, 2.2 + 0.7 * near, 0.9, 1.25, 0.85);
    let painted = this.c;
    if (this.passes > 1) {
      this.moments(this.c.col, 0, 0, 0, 0, this.g2);
      this.kuwahara(this.d, 3.0 + 1.6 * near, 0.35, 1.5, 0.8);
      painted = this.d;
    }

    // El quadre, a la pantalla.
    const { final } = this.prog;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.w, this.h);
    gl.useProgram(final.p);
    this.bind(0, painted.col, final.u.uPaint);
    this.bind(1, this.src, final.u.uSrc);
    this.bind(2, this.sky, final.u.uSky);
    this.bind(3, this.dab, final.u.uDab);
    this.bind(4, this.noise, final.u.uNoise);
    gl.uniform2f(final.u.uRes, this.w, this.h);
    gl.uniform1f(final.u.uFlip, flip);
    const dpr = this.dpr || 1;
    const spanY = 0.9;
    const m = this.skyMap;
    m[0] = ((this.w / this.h) * spanY) / 2;
    m[1] = spanY;
    // El desplaçament posa una torre de cúmuls darrere les serres en obrir.
    m[2] = 0.68 + bearing / 360;
    m[3] = Math.min(1 - spanY / 2, Math.max(spanY / 2, 0.5 + ((pitch - 55) / 60) * 0.12));
    gl.uniform4fv(final.u.uSkyMap, m);
    gl.uniform1f(final.u.uDabPx, 512 * (dpr / 1.5));
    gl.uniform1f(final.u.uPush, 1.6 * dpr);
    gl.uniform1f(final.u.uInk, 0.9 * dpr);
    gl.uniform1f(final.u.uHaze, Math.min(1, Math.max(0, (pitch - 20) / 40)) * 0.55);
    gl.uniform1f(final.u.uOnlySky, this.onlySky);
    gl.uniform1f(final.u.uRaw, this.raw);
    gl.uniform1f(final.u.uSlab, Math.min(110, Math.max(16, 30 * 2 ** (zoom - 9.2))) * dpr);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }
}
