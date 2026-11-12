// The press: composites the nine carved blocks onto washi paper in WebGL2.
// Water-based pigment is modelled as a transparent multiplicative layer whose density is modulated by
// paper absorbency (fibres, mottling), the wood grain of each block (mokume), pooling at the block edges
// and a small registration error per block. The keyblock is thresholded against the paper tooth so that
// its carved edges stay crisp and slightly broken when magnified.
import { SW, SH } from './carve.js';

const VS = `#version 300 es
in vec2 aP; void main(){ gl_Position = vec4(aP, 0.0, 1.0); }`;

const FS = `#version 300 es
precision highp float;
uniform sampler2D tA, tB, tC, tN;
uniform vec2 uRes;      // drawing buffer px
uniform vec3 uView;     // origin (buffer px) and scale (buffer px per sheet px)
uniform vec2 uSheet;
uniform float uProg[9];
uniform vec2 uOff[9];
uniform vec3 uInk[9];
uniform float uPress;   // index of the block being pressed (or -1)
uniform float uFront;   // its progress 0..1
uniform float uLift;    // 0..1 while the sheet is peeled off the block
out vec4 o;
float US = 0.0;
float sh(float c, float n, float r){ return clamp(c + (c - n) * US, 0.0, 1.0) * (1.0 + 0.5 * r); }

float wipe(int i, float s){
  float p = uProg[i];
  if (p >= 1.0) return 1.0;
  if (p <= 0.0) return 0.0;
  return smoothstep(s - 0.015, s + 0.015, p * 1.16 - 0.08);
}
float grain(vec2 p, float k, float a){
  // flat-sawn cherry: long wavy rings, slightly different on every block
  float c = cos(a), s = sin(a);
  vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  float w = texture(tN, q * vec2(0.0007, 0.0021) + k).a;
  float r = sin((q.y + w * 140.0 + k * 50.0) * 0.43);
  return smoothstep(0.55, 1.0, r) * (0.6 + 0.4 * texture(tN, q * 0.004 + k * 3.1).b);
}

void main(){
  vec2 fc = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 p = (fc - uView.xy) / uView.z;           // sheet px
  float mag = uView.z;                          // buffer px per sheet px
  vec3 desk = vec3(0.80, 0.765, 0.70);
  if (p.x < 0.0 || p.y < 0.0 || p.x > uSheet.x || p.y > uSheet.y) {
    vec2 q = clamp(p, vec2(0.0), uSheet);
    float dd = length(p - q - vec2(9.0, 14.0)) ;
    float sh = 0.30 * exp(-dd * mag / 22.0) * step(0.0, 1.0);
    vec2 g = fc / 3.0;
    float n = texture(tN, g / 512.0).g * 0.04 + texture(tN, g / 1500.0).b * 0.05;
    o = vec4(desk * (1.0 - sh) * (0.97 + n), 1.0);
    return;
  }
  vec2 uv = p / uSheet;
  vec4 n1 = texture(tN, p / 512.0);
  vec4 n2 = texture(tN, p / 1900.0 + 0.37);
  vec4 n3 = texture(tN, p / 150.0 + 0.71);
  // washi: warm, with kozo fibres and a soft cloudiness
  vec3 paper = vec3(0.958, 0.932, 0.866);
  paper *= 0.975 + 0.035 * n2.b;
  paper += vec3(0.022, 0.02, 0.016) * smoothstep(0.25, 0.9, n1.r) - vec3(0.012, 0.013, 0.016) * (1.0 - smoothstep(0.0, 0.2, n1.r));
  paper -= vec3(0.03, 0.032, 0.035) * smoothstep(0.82, 1.0, n3.r) * 0.6;
  float tooth = n1.g;
  float fib = smoothstep(0.25, 0.9, n1.r);
  float absorb = 0.86 + 0.1 * n2.b + 0.07 * n1.b - 0.07 * smoothstep(0.6, 0.95, n1.r);

  // edge pooling: compare with a small neighbourhood (shared per block texture)
  vec2 e = vec2(1.6) / uSheet;
  vec4 a0 = texture(tA, uv), b0 = texture(tB, uv), c0 = texture(tC, uv);
  vec4 aN = (texture(tA, uv + vec2(e.x, 0)) + texture(tA, uv - vec2(e.x, 0)) + texture(tA, uv + vec2(0, e.y)) + texture(tA, uv - vec2(0, e.y))) * 0.25;
  vec4 bN = (texture(tB, uv + vec2(e.x, 0)) + texture(tB, uv - vec2(e.x, 0)) + texture(tB, uv + vec2(0, e.y)) + texture(tB, uv - vec2(0, e.y))) * 0.25;
  vec4 cN = (texture(tC, uv + vec2(e.x, 0)) + texture(tC, uv - vec2(e.x, 0)) + texture(tC, uv + vec2(0, e.y)) + texture(tC, uv - vec2(0, e.y))) * 0.25;
  vec4 rA = max(a0 - aN, 0.0), rB = max(b0 - bN, 0.0), rC = max(c0 - cN, 0.0);
  US = 1.4 * clamp((mag - 0.9) / 2.0, 0.0, 1.0);

  float s = (p.y / uSheet.y) * 0.78 + (p.x / uSheet.x) * 0.22 + (n2.b - 0.5) * 0.05 + (n1.g - 0.5) * 0.01;
  vec3 col = paper;
  float cov[9];
  cov[0] = sh(texture(tA, (p + uOff[0]) / uSheet).r, aN.r, rA.r);
  cov[1] = sh(texture(tA, (p + uOff[1]) / uSheet).g, aN.g, rA.g);
  cov[2] = sh(texture(tA, (p + uOff[2]) / uSheet).b, aN.b, rA.b);
  cov[3] = sh(texture(tB, (p + uOff[3]) / uSheet).r, bN.r, rB.r);
  cov[4] = sh(texture(tB, (p + uOff[4]) / uSheet).g, bN.g, rB.g);
  cov[5] = sh(texture(tB, (p + uOff[5]) / uSheet).b, bN.b, rB.b);
  cov[6] = sh(texture(tC, (p + uOff[6]) / uSheet).r, cN.r, rC.r);
  cov[7] = sh(texture(tC, (p + uOff[7]) / uSheet).g, cN.g, rC.g);
  float k = texture(tC, (p + uOff[8]) / uSheet).b;

  for (int i = 0; i < 8; i++) {
    float c = cov[i];
    if (c <= 0.002) continue;
    float fi = float(i);
    float gr = grain(p, fi * 0.137 + 0.05, (fi - 3.5) * 0.035);
    // pigment soaks unevenly: more where the fibres drink, a sesame speckle where the baren skipped
    float d = c * absorb * (1.0 - 0.18 * gr) * (1.0 - 0.16 * smoothstep(0.6, 0.9, tooth) * (1.0 - c * 0.3)) * (1.0 - 0.06 * fib);
    d *= wipe(i, s);
    col *= mix(vec3(1.0), uInk[i], clamp(d, 0.0, 1.0));
  }
  // keyblock: sumi, thresholded against the tooth when magnified so the carved edge stays sharp
  float sharp = clamp((mag - 0.7) / 1.2, 0.0, 1.0);
  float kt = k + (tooth - 0.5) * 0.12 + (n3.r - 0.5) * 0.06;
  float wdt = 0.5 / max(mag, 0.5) + 0.04;
  float ks = smoothstep(0.3 - wdt, 0.3 + wdt, kt);
  float kk = mix(k, ks, sharp) * (0.9 + 0.1 * absorb);
  kk *= wipe(8, s);
  col *= mix(vec3(1.0), uInk[8], clamp(kk, 0.0, 1.0));

  // the baren pressing line of the block being printed
  if (uPress >= 0.0 && uFront > 0.0 && uFront < 1.0) {
    float f = uFront * 1.16 - 0.08;
    float band = exp(-pow((s - f) / 0.018, 2.0));
    col *= 1.0 - 0.07 * band;
    col += 0.03 * exp(-pow((s - f + 0.04) / 0.03, 2.0));
  }
  // lifting the sheet: a soft shadow and sheen travel from the far corner as the paper peels away
  if (uLift > 0.0 && uLift < 1.0) {
    float q = 1.0 - ((uSheet.y - p.y) / uSheet.y * 0.7 + (uSheet.x - p.x) / uSheet.x * 0.3);
    float lf = uLift * 1.3 - 0.15;
    col *= 1.0 - 0.10 * exp(-pow((q - lf) / 0.05, 2.0));
    col += 0.035 * exp(-pow((q - lf + 0.07) / 0.05, 2.0));
  }
  // embossed paper tooth catches the light a little
  col *= 0.985 + 0.03 * tooth;
  o = vec4(col, 1.0);
}`;

const LVS = `#version 300 es
in vec2 aP; in vec2 aT; in float aA;
uniform vec2 uRes; uniform vec3 uView;
out vec2 vT; out float vA; out vec2 vP;
void main(){
  vec2 s = uView.xy + aP * uView.z;
  gl_Position = vec4(s.x / uRes.x * 2.0 - 1.0, 1.0 - s.y / uRes.y * 2.0, 0.0, 1.0);
  vT = aT; vA = aA; vP = aP;
}`;
const LFS = `#version 300 es
precision highp float;
uniform sampler2D tL, tN; uniform vec3 uInkBg; uniform vec3 uInkK; uniform vec3 uInkR; uniform float uBg; uniform float uK; uniform float uR;
in vec2 vT; in float vA; in vec2 vP; out vec4 o;
void main(){
  vec4 a = texture(tL, vT);
  vec4 n1 = texture(tN, vP / 512.0);
  vec4 n2 = texture(tN, vP / 1900.0 + 0.37);
  vec3 paper = vec3(0.958, 0.932, 0.866) * (0.975 + 0.035 * n2.b) + vec3(0.02) * smoothstep(0.55, 0.95, n1.r);
  float bg = a.g * uBg * (0.82 + 0.16 * n2.b);
  vec3 col = paper * mix(vec3(1.0), uInkBg, bg);
  float k = clamp(a.r + (n1.g - 0.5) * 0.15, 0.0, 1.0) * uK;
  col *= mix(vec3(1.0), uInkR, a.b * uR * (0.85 + 0.15 * n2.b));
  col *= mix(vec3(1.0), uInkK, k);
  float al = max(max(step(0.02, a.g) * smoothstep(0.0, 0.1, a.g), a.r), a.b) * vA;
  o = vec4(col * al, al);
}`;

export function createPress(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('webgl2');
  const prog = link(gl, VS, FS), lprog = link(gl, LVS, LFS);
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const loc = gl.getAttribLocation(prog, 'aP'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  const U = uniforms(gl, prog, ['tA', 'tB', 'tC', 'tN', 'uRes', 'uView', 'uSheet', 'uProg', 'uOff', 'uInk', 'uPress', 'uFront', 'uLift']);
  const LU = uniforms(gl, lprog, ['tL', 'tN', 'uRes', 'uView', 'uInkBg', 'uInkK', 'uInkR', 'uBg', 'uK', 'uR']);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

  const blank = tex(gl, 1, 1, new Uint8Array([0, 0, 0, 255]));
  const T = { A: blank, B: blank, C: blank, N: noiseTexture(gl), L: null };
  const lab = { vao: gl.createVertexArray(), buf: gl.createBuffer(), n: 0 };

  return {
    gl,
    setLayer(i, source) {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      T['ABC'[i]] = t;
    },
    setLabelAtlas(source) {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      T.L = t;
    },
    setLabels(arr) { // Float32Array of [x,y,u,v,a] * 6 per quad
      gl.bindVertexArray(lab.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, lab.buf);
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.DYNAMIC_DRAW);
      const s = 20;
      const lp = gl.getAttribLocation(lprog, 'aP'), lt = gl.getAttribLocation(lprog, 'aT'), la = gl.getAttribLocation(lprog, 'aA');
      gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 2, gl.FLOAT, false, s, 0);
      gl.enableVertexAttribArray(lt); gl.vertexAttribPointer(lt, 2, gl.FLOAT, false, s, 8);
      gl.enableVertexAttribArray(la); gl.vertexAttribPointer(la, 1, gl.FLOAT, false, s, 16);
      gl.bindVertexArray(null);
      lab.n = arr.length / 5;
    },
    draw(st) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(prog);
      bind(gl, 0, T.A, U.tA); bind(gl, 1, T.B, U.tB); bind(gl, 2, T.C, U.tC); bindN(gl, 3, T.N, U.tN);
      gl.uniform2f(U.uRes, canvas.width, canvas.height);
      gl.uniform3f(U.uView, st.ox, st.oy, st.scale);
      gl.uniform2f(U.uSheet, SW, SH);
      gl.uniform1fv(U.uProg, st.prog);
      gl.uniform2fv(U.uOff, st.off);
      gl.uniform3fv(U.uInk, st.ink);
      gl.uniform1f(U.uPress, st.press);
      gl.uniform1f(U.uFront, st.front);
      gl.uniform1f(U.uLift, st.lift);
      gl.bindVertexArray(vao);
      gl.disable(gl.BLEND);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (T.L && lab.n && st.prog[8] > 0) {
        gl.useProgram(lprog);
        bind(gl, 0, T.L, LU.tL); bindN(gl, 1, T.N, LU.tN);
        gl.uniform2f(LU.uRes, canvas.width, canvas.height);
        gl.uniform3f(LU.uView, st.ox, st.oy, st.scale);
        gl.uniform3fv(LU.uInkBg, st.ink.subarray(0, 3));
        gl.uniform3fv(LU.uInkK, st.ink.subarray(24, 27));
        gl.uniform1f(LU.uBg, Math.min(1, st.prog[8]));
        gl.uniform1f(LU.uK, Math.min(1, st.prog[8]));
        gl.uniform3fv(LU.uInkR, st.ink.subarray(21, 24));
        gl.uniform1f(LU.uR, Math.min(1, st.prog[7]));
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.bindVertexArray(lab.vao);
        gl.drawArrays(gl.TRIANGLES, 0, lab.n);
        gl.disable(gl.BLEND);
      }
      gl.bindVertexArray(null);
    },
  };
}

function bind(gl, unit, t, u) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u, unit); }
function bindN(gl, unit, t, u) { bind(gl, unit, t, u); }
function tex(gl, w, h, data) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  return t;
}
function uniforms(gl, p, names) { const o = {}; for (const n of names) o[n] = gl.getUniformLocation(p, n); return o; }
function link(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}

// 512² tileable texture: R kozo fibres, G paper tooth, B cloudy absorbency, A low-frequency warp for the grain
function noiseTexture(gl) {
  const S = 512;
  const c = document.createElement('canvas'); c.width = S; c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  let seed = 7;
  const R = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
  g.lineCap = 'round';
  for (let i = 0; i < 2600; i++) {
    const x = R() * S, y = R() * S, a = R() * Math.PI * 2, len = 10 + R() * 80, bend = (R() - 0.5) * 34;
    const w = 0.4 + R() * 1.4, v = 150 + R() * 105;
    g.strokeStyle = `rgba(${v},${v},${v},${0.45 + R() * 0.55})`; g.lineWidth = w;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      g.beginPath(); g.moveTo(x + ox, y + oy);
      g.quadraticCurveTo(x + ox + Math.cos(a) * len / 2 - Math.sin(a) * bend, y + oy + Math.sin(a) * len / 2 + Math.cos(a) * bend, x + ox + Math.cos(a) * len, y + oy + Math.sin(a) * len);
      g.stroke();
    }
  }
  const fib = g.getImageData(0, 0, S, S).data;
  const out = new Uint8Array(S * S * 4);
  const pn = (x, y, P, sd) => { // periodic value noise
    const xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const h = (a, b) => { a = ((a % P) + P) % P; b = ((b % P) + P) % P; let t = a * 374761393 + b * 668265263 + sd * 1442695041; t = Math.imul(t ^ (t >>> 13), 1274126177); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; };
    const A = h(xi, yi), B = h(xi + 1, yi), C = h(xi, yi + 1), D = h(xi + 1, yi + 1);
    return A + (B - A) * fx + (C - A) * fy + (A - B - C + D) * fx * fy;
  };
  const fb = (x, y, P, oct, sd) => { let v = 0, a = 0.5, n = 0; for (let o = 0; o < oct; o++) { v += a * pn(x, y, P, sd + o); n += a; x *= 2; y *= 2; P *= 2; a *= 0.5; } return v / n; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    out[i] = fib[i];
    out[i + 1] = Math.min(255, (pn(x / 1.5, y / 1.5, S / 1.5, 3) * 0.6 + pn(x / 4, y / 4, S / 4, 5) * 0.4) * 255);
    out[i + 2] = fb(x / 64, y / 64, S / 64, 4, 11) * 255;
    out[i + 3] = fb(x / 128, y / 128, S / 128, 3, 21) * 255;
  }
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, S, S, 0, gl.RGBA, gl.UNSIGNED_BYTE, out);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return t;
}
