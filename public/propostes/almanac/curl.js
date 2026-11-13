// Page curl in WebGL (own code): the page is a grid mesh wrapped around a cylinder whose axis is the fold line.
// Front shows the printed page with lambert + sheen; the back shows the paper with faint print-through.
// A second pass darkens the page underneath near the fold. Geometry is in page units (600 × 1000).

const VS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
attribute vec2 aPos;
uniform vec2 uSize;      // page size in units
uniform vec2 uP;         // a point on the fold line
uniform vec2 uD;         // unit vector toward the lifted side
uniform float uR;        // cylinder radius
uniform vec2 uOrigin;    // page top-left in css px
uniform float uScale;    // css px per unit
uniform vec2 uView;      // viewport css px
varying vec2 vUV;
varying vec3 vN;
varying vec3 vW;
varying float vDist;
const float PI = 3.14159265;
void main(){
  vec2 p = aPos * uSize;
  float d = dot(p - uP, uD);
  vec3 pos; vec3 n;
  vec2 base = p - uD * d;
  if (d <= 0.0) { pos = vec3(p, 0.0); n = vec3(0.0, 0.0, 1.0); }
  else if (d < PI * uR) {
    float a = d / uR;
    pos = vec3(base + uD * uR * sin(a), uR * (1.0 - cos(a)));
    n = vec3(-uD * sin(a), cos(a));
  } else {
    pos = vec3(base - uD * (d - PI * uR), 2.0 * uR);
    n = vec3(0.0, 0.0, -1.0);
  }
  vUV = aPos; vN = n; vW = pos; vDist = d;
  vec2 css = uOrigin + pos.xy * uScale;
  float zc = pos.z * uScale;
  vec2 c = uOrigin + uSize * uScale * vec2(0.5, 0.35);
  float k = 1.0 / (1.0 - zc / 1800.0);
  css = c + (css - c) * k;
  gl_Position = vec4(css.x / uView.x * 2.0 - 1.0, 1.0 - css.y / uView.y * 2.0, -zc / 3000.0, 1.0);
}`;

const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uTex;
uniform vec2 uSize;
uniform vec2 uP;
uniform vec2 uD;
uniform float uR;
varying vec2 vUV;
varying vec3 vN;
varying vec3 vW;
varying float vDist;
const float PI = 3.14159265;
void main(){
  vec4 t = texture2D(uTex, vUV);
  vec3 N = normalize(vN);
  vec3 L = normalize(vec3(-0.35, -0.55, 1.0));
  vec3 col;
  if (N.z >= 0.0) {
    float diff = clamp(dot(N, L), 0.0, 1.0) / L.z;
    float spec = pow(max(dot(reflect(-L, N), vec3(0.0, 0.0, 1.0)), 0.0), 14.0);
    col = t.rgb * (0.42 + 0.58 * diff) + spec * 0.10 * step(0.001, vDist);
    // shadow cast by the lifted part onto the still-flat front
    if (vDist < 0.0) {
      float s = -vDist;
      vec2 q = vUV * uSize + uD * (2.0 * s + PI * uR);
      float sdf = min(min(q.x, uSize.x - q.x), min(q.y, uSize.y - q.y));
      float cover = smoothstep(-30.0, 4.0, sdf) * smoothstep(-60.0, 0.0, vUV.y * uSize.y - (2.0 * s + PI * uR) * 0.0);
      col *= 1.0 - 0.28 * cover * smoothstep(0.0, 30.0, uR * 3.0);
    }
  } else {
    vec3 M = -N;
    float diff = clamp(dot(M, L), 0.0, 1.0) / L.z;
    vec3 paper = vec3(0.95, 0.90, 0.80);
    float lum = dot(t.rgb, vec3(0.3, 0.55, 0.15));
    vec3 through = mix(paper, paper * (0.82 + 0.18 * lum), 0.9);
    col = through * (0.55 + 0.45 * diff);
    // soft darkening at the far edge of the back near the cylinder
    col *= 0.92 + 0.08 * smoothstep(0.0, 40.0, vDist - PI * uR);
  }
  float a = t.a * smoothstep(-34.0, -3.0, vW.y);
  gl_FragColor = vec4(col * a, a);
}`;

const SVS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
attribute vec2 aPos;
uniform vec2 uSize; uniform vec2 uOrigin; uniform float uScale; uniform vec2 uView;
varying vec2 vP;
void main(){ vec2 p = aPos * uSize; vP = p; vec2 css = uOrigin + p * uScale; gl_Position = vec4(css.x / uView.x * 2.0 - 1.0, 1.0 - css.y / uView.y * 2.0, 0.5, 1.0); }`;
const SFS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uP; uniform vec2 uD; uniform float uR; uniform float uK;
varying vec2 vP;
void main(){
  float d = dot(vP - uP, uD);
  float a = d > 0.0 ? 0.55 * exp(-d / (uR * 1.1 + 16.0)) : 0.0;
  a *= uK;
  gl_FragColor = vec4(0.12, 0.07, 0.03, 1.0) * a;
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs)); gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
  return { p, u, a: gl.getAttribLocation(p, 'aPos') };
}

export class Curl {
  constructor(canvas, size) {
    this.canvas = canvas;
    this.size = size;
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, depth: true });
    if (!gl) throw new Error('no webgl');
    this.gl = gl;
    this.prog = program(gl, VS, FS);
    this.sprog = program(gl, SVS, SFS);
    // mesh grid
    const nx = 40, ny = 66, verts = [], idx = [];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) verts.push(i / nx, j / ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    this.count = idx.length;
    this.vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    this.ibo = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    this.quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.texSource = null;
  }
  resize(w, h, dpr) {
    this.vw = w; this.vh = h;
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
  }
  setTexture(src) {
    if (this.texSource === src) return;
    const gl = this.gl; this.texSource = src;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  }
  clear() { const gl = this.gl; gl.viewport(0, 0, this.canvas.width, this.canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); }
  // G: grab point (page units, on the bottom edge), F: where it is now. origin/scale map page units → css px.
  draw(G, F, origin, scale, shadowK = 1) {
    const gl = this.gl, [W, H] = this.size;
    let vx = G[0] - F[0], vy = G[1] - F[1];
    let len = Math.hypot(vx, vy);
    if (len < 0.5) { this.clear(); return; }
    let D = [vx / len, vy / len];
    // keep the fold from tilting too far for a hanging calendar
    const maxTilt = 0.62;
    const ang = Math.atan2(D[0], D[1]);
    if (Math.abs(ang) > maxTilt) { const a = Math.sign(ang) * maxTilt; D = [Math.sin(a), Math.cos(a)]; }
    const R = Math.min(64, 5 + len * 0.085);
    const d = (len + Math.PI * R) / 2;
    const P = [G[0] - D[0] * d, G[1] - D[1] * d];
    this.clear();
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // shadow on the page beneath
    gl.disable(gl.DEPTH_TEST);
    const s = this.sprog; gl.useProgram(s.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad); gl.enableVertexAttribArray(s.a); gl.vertexAttribPointer(s.a, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(s.u.uSize, W, H); gl.uniform2f(s.u.uOrigin, origin[0], origin[1]); gl.uniform1f(s.u.uScale, scale); gl.uniform2f(s.u.uView, this.vw, this.vh);
    gl.uniform2f(s.u.uP, P[0], P[1]); gl.uniform2f(s.u.uD, D[0], D[1]); gl.uniform1f(s.u.uR, R); gl.uniform1f(s.u.uK, shadowK);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // the curling page
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    const p = this.prog; gl.useProgram(p.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo); gl.enableVertexAttribArray(p.a); gl.vertexAttribPointer(p.a, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.uniform1i(p.u.uTex, 0);
    gl.uniform2f(p.u.uSize, W, H); gl.uniform2f(p.u.uP, P[0], P[1]); gl.uniform2f(p.u.uD, D[0], D[1]); gl.uniform1f(p.u.uR, R);
    gl.uniform2f(p.u.uOrigin, origin[0], origin[1]); gl.uniform1f(p.u.uScale, scale); gl.uniform2f(p.u.uView, this.vw, this.vh);
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
  }
}
