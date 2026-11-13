// WebGL2 chalk renderer: a slate-green board with a procedural tooth, and
// strokes whose chalk only deposits on the peaks of that tooth.
// Strokes are triangle ribbons; every vertex knows the time at which the
// teacher's hand passes over it, so the whole drawing animates with one uniform.

export const KIND = { line: 0, side: 1, smudge: 2, ghost: 3, halo: 4 };
const STRIDE = 48; // bytes per vertex

const NOISE = /* glsl */ `
float h21(vec2 p){ p = fract(p * vec2(233.34, 851.73)); p += dot(p, p + 23.45); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.), f.x), f.y); }
uniform float uPx;      // device px per world unit
// board tooth: world-anchored, but keeps a ~1 px grain at any zoom (two blended octaves)
float tooth(vec2 w){
  float L = log2(uPx / 0.9); float l0 = floor(L); float f = L - l0;
  float a = vn(w * exp2(l0)), b = vn(w * exp2(l0 + 1.) + 31.7);
  float c = vn(w * exp2(l0 - 2.) + 5.1);
  // the slate's own tooth, fixed on the board: it shows when you come close
  float d = vn(w * 1.7 + 11.3), e = vn(w * 0.45 + 2.9);
  float near = smoothstep(1.2, 3.5, uPx);
  return mix(mix(a, b, f) * 0.72 + c * 0.28, d * 0.55 + e * 0.2 + mix(a, b, f) * 0.25, near);
}
// eraser path: three sweeping arcs across the screen
float wipeT(vec2 s){
  float nb = 3.; float yy = s.y * nb; float k = min(floor(yy), nb - 1.); float fy = yy - k;
  float x = mod(k, 2.) < .5 ? s.x : 1. - s.x;
  x += 0.07 * sin(fy * 3.14159) - 0.035;
  return clamp((k + x) / nb, 0., 1.);
}
`;

const VS = /* glsl */ `#version 300 es
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aUV;
layout(location=2) in vec4 aInfo;   // halfwidth, length, t, seed
layout(location=3) in vec4 aCol;    // rgb, pressure
layout(location=4) in vec4 aKind;   // kind, group, flags, -
layout(location=5) in vec2 aOff;    // screen-scaled offset (labels)
uniform vec2 uRes; uniform vec2 uTrans; uniform float uScale; uniform float uLabelScale;
uniform sampler2D uGroups;
out vec2 vUV; out vec4 vInfo; out vec4 vCol; out vec2 vWorld; flat out vec4 vKind; flat out vec2 vGroup;
void main(){
  float flags = aKind.z;
  bool label = mod(floor(flags / 2.), 2.) > .5;
  vec2 sp = aPos * uScale + uTrans;
  if (label) sp += aOff * uLabelScale;
  vWorld = label ? aPos + aOff * uLabelScale / uScale : aPos;
  vUV = aUV; vInfo = aInfo; vCol = aCol; vKind = aKind;
  vGroup = texelFetch(uGroups, ivec2(int(aKind.y), 0), 0).rg;
  vec2 c = sp / uRes * 2. - 1.;
  gl_Position = vec4(c.x, -c.y, 0, 1);
}`;

const FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV; in vec4 vInfo; in vec4 vCol; in vec2 vWorld; flat in vec4 vKind; flat in vec2 vGroup;
uniform vec2 uRes; uniform float uProg; uniform float uWipe; uniform float uGhost; uniform vec3 uBoard;
out vec4 o;
${NOISE}
void main(){
  int kind = int(vKind.x + .5);
  bool ghostStroke = mod(vKind.z, 2.) > .5;
  float group = vKind.y;
  float hw = vInfo.x, L = vInfo.y, t = vInfo.z, seed = vInfo.w;
  float prog = group < .5 ? uProg : vGroup.x;
  float vis = group < .5 ? 1. : vGroup.y;
  bool drawn = ghostStroke || t <= prog;
  vec2 sc = gl_FragCoord.xy / uRes; sc.y = 1. - sc.y;
  float erased = (uWipe > 0. && wipeT(sc) < uWipe) ? 1. : 0.;
  float show = drawn ? 1. - erased : 0.;
  if (!ghostStroke) show = max(show, uGhost * (1. - erased * 0.3));
  if (show * vis <= 0.002) discard;
  float u = vUV.x, v = abs(vUV.y);
  float press = vCol.a;
  // pressure wanders along the stroke, ends taper like a real chalk landing and lifting
  press *= 0.78 + 0.4 * vn(vec2(u * 0.09 / max(hw, .5) + seed * 17., seed * 3.));
  float tl = hw * 0.9;
  press *= smoothstep(-tl, tl * 0.4, u) * smoothstep(L + tl, L - tl * 0.4, u);
  float a;
  vec3 col = vCol.rgb;
  float g = tooth(vWorld);
  if (kind == 2) {                       // finger smudge: soft, almost no tooth
    float prof = exp(-v * v * 3.2);
    a = press * prof * (0.75 + 0.35 * vn(vWorld * 0.06 + seed)) * (0.85 + 0.3 * g);
  } else if (kind == 4) {                // finger-cleared halo behind lettering
    float prof = 1. - smoothstep(0.25, 1.0, v);
    a = press * prof; col = uBoard * (0.96 + 0.08 * g);
  } else {
    float edgeN = (vn(vec2(u * 0.6 / max(hw, .4), seed * 7.)) - 0.5) * 0.22;
    float core = 1. - smoothstep(0.5, 0.7, v + edgeN);
    float th = g;
    float cov;
    if (kind == 1) {                     // side of the chalk: broad, broken, streaky
      float streak = vn(vec2(u * 0.22, vUV.y * hw * 1.1 + seed * 9.));
      float streak2 = vn(vec2(u * 0.05, vUV.y * hw * 0.35 + seed * 5.));
      th = g * 0.55 + streak * 0.3 + streak2 * 0.15;
      core = 1. - smoothstep(0.42, 0.72, v + edgeN * 1.6);
      cov = press * core * 1.08 - 0.06;
    } else {
      cov = press * core * 1.22 - 0.04;
    }
    float nearG = smoothstep(1.4, 4.0, uPx);
    cov -= nearG * (kind == 1 ? 0.16 : 0.08);
    a = smoothstep(th - 0.1 + nearG * 0.05, th + 0.1 - nearG * 0.05, cov);
    // chalk dust caught just outside the stroke
    float dust = step(0.9, h21(floor(vWorld * uPx / 1.4) + seed)) * (1. - smoothstep(0.55, 1.0, v)) * step(0.55, v);
    a = max(a, dust * press * 0.35);
    if (kind == 3) {                     // half-erased old lesson
      float m = smoothstep(0.25, 0.75, vn(vWorld * 0.011 + 3.)) * (0.6 + 0.4 * vn(vWorld * 0.05));
      a = smoothstep(th - 0.3, th + 0.3, press * core * 1.1 + 0.3) * press * m;
    }
    col *= 0.9 + 0.16 * g;
  }
  a *= show * vis;
  if (a <= 0.003) discard;
  o = vec4(col * a, a);
}`;

const BVS = /* glsl */ `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0, 1); }`;
const BFS = /* glsl */ `#version 300 es
precision highp float;
uniform vec2 uRes; uniform vec2 uTrans; uniform float uScale; uniform vec3 uBoard; uniform float uWet; uniform float uWipe;
out vec4 o;
${NOISE}
void main(){
  vec2 fc = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 w = (fc - uTrans) / uScale;
  vec2 sc = fc / uRes;
  vec3 c = uBoard;
  // large slow mottling of the slate paint
  float m = vn(w * 0.004) * 0.6 + vn(w * 0.017 + 9.) * 0.4;
  c *= 0.9 + 0.16 * m;
  // years of chalk dust rubbed into the surface
  float film = smoothstep(0.35, 0.95, vn(w * 0.0065 + 2.) * 0.7 + vn(w * 0.03) * 0.3);
  c = mix(c, vec3(0.62, 0.68, 0.64), film * 0.10);
  // tooth: lighter specks of old dust caught in the pores
  float g = tooth(w);
  c += (g - 0.5) * 0.035;
  c += step(0.985, h21(floor(w * uPx / 1.5))) * 0.05;
  // daylight from a window on the upper left
  float light = 1.0 - 0.22 * length((sc - vec2(0.15, -0.1)) * vec2(0.9, 1.1));
  c *= 0.9 + 0.22 * light;
  // freshly wiped: damp arcs, darker, drying
  if (uWet > 0.) {
    float wt = wipeT(sc);
    float wetHere = (uWipe > 0. ? step(wt, uWipe) : 1.) * uWet;
    float arcs = 0.5 + 0.5 * sin((sc.y * 3. - floor(sc.y * 3.)) * 40. + sin(sc.x * 9.) * 2.);
    c *= 1. - wetHere * (0.16 + 0.05 * arcs);
  }
  o = vec4(c, 1);
}`;

function compile(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
  return { p, u };
}

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

// Builds ribbon geometry for a list of strokes.
// stroke: { k, c: [r,g,b] (0..255), w, p (0..1), t0, dur, pts: [[x,y]...], group, flags, off?: [[ox,oy]...] }
export function buildGeometry(strokes) {
  let nv = 0, ni = 0;
  for (const s of strokes) { const n = (s.off || s.pts).length; if (n < 2) continue; nv += (n + 2) * 2; ni += (n + 1) * 6; }
  const buf = new ArrayBuffer(nv * STRIDE), f = new Float32Array(buf), b = new Uint8Array(buf);
  const idx = new Uint32Array(ni);
  let v = 0, ii = 0;
  for (const s of strokes) {
    const isLabel = !!s.off;
    const Q = isLabel ? s.off : s.pts; // geometry built in the space the stroke lives in
    const n = Q.length; if (n < 2) continue;
    const hw = (s.w / 2) * (s.k === 1 ? 1.25 : s.k === 2 || s.k === 4 ? 1.0 : 1.5);
    // cumulative length
    const cum = new Float32Array(n); for (let k = 1; k < n; k++) cum[k] = cum[k - 1] + Math.hypot(Q[k][0] - Q[k - 1][0], Q[k][1] - Q[k - 1][1]);
    const L = Math.max(cum[n - 1], 1e-3);
    const seed = Math.random();
    const base = v;
    const cap = hw * 0.9;
    const emit = (k, ext) => {
      // point index k (clamped), extended along the tangent by ext
      const a = Q[Math.max(0, k - 1)], c = Q[Math.min(n - 1, k + 1)];
      let tx = c[0] - a[0], ty = c[1] - a[1]; const m = Math.hypot(tx, ty) || 1; tx /= m; ty /= m;
      const q = Q[k];
      const px = q[0] + tx * ext, py = q[1] + ty * ext;
      const u = cum[k] + ext;
      const t = s.t0 + s.dur * Math.min(1, Math.max(0, u / L));
      for (const side of [-1, 1]) {
        const o = v * 12; // 48 bytes = 12 floats
        const nx = -ty * hw * side, ny = tx * hw * side;
        if (isLabel) { f[o] = s.anchor[0]; f[o + 1] = s.anchor[1]; f[o + 10] = px + nx; f[o + 11] = py + ny; }
        else { f[o] = px + nx; f[o + 1] = py + ny; f[o + 10] = 0; f[o + 11] = 0; }
        f[o + 2] = u; f[o + 3] = side;
        f[o + 4] = hw; f[o + 5] = L; f[o + 6] = t; f[o + 7] = seed;
        const bo = o * 4 + 32;
        b[bo] = s.c[0]; b[bo + 1] = s.c[1]; b[bo + 2] = s.c[2]; b[bo + 3] = Math.round(s.p * 255);
        b[bo + 4] = s.k; b[bo + 5] = s.group || 0; b[bo + 6] = s.flags || 0; b[bo + 7] = 0;
        v++;
      }
    };
    emit(0, -cap);
    for (let k = 0; k < n; k++) emit(k, 0);
    emit(n - 1, cap);
    const segs = n + 1;
    for (let k = 0; k < segs; k++) {
      const a = base + k * 2;
      idx[ii++] = a; idx[ii++] = a + 1; idx[ii++] = a + 2; idx[ii++] = a + 1; idx[ii++] = a + 3; idx[ii++] = a + 2;
    }
  }
  return { data: buf, idx: idx.subarray(0, ii), count: ii };
}

export class ChalkBoard {
  constructor(canvas, boardHex) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 no disponible');
    this.gl = gl; this.canvas = canvas;
    this.board = hex(boardHex).map((x) => x / 255);
    this.sp = compile(gl, VS, FS);
    this.bp = compile(gl, BVS, BFS);
    this.layers = new Map();
    this.groups = new Float32Array(256 * 2);
    this.gtex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.gtex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, 256, 1, 0, gl.RG, gl.FLOAT, this.groups);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
    this.emptyVao = gl.createVertexArray();
  }
  setLayer(name, geo) {
    const gl = this.gl;
    let L = this.layers.get(name);
    if (!L) {
      L = { vao: gl.createVertexArray(), vb: gl.createBuffer(), ib: gl.createBuffer(), count: 0 };
      gl.bindVertexArray(L.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, L.vb);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, STRIDE, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, STRIDE, 8);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, STRIDE, 16);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, STRIDE, 32);
      gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, false, STRIDE, 36);
      gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 2, gl.FLOAT, false, STRIDE, 40);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, L.ib);
      gl.bindVertexArray(null);
      this.layers.set(name, L);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, L.vb);
    gl.bufferData(gl.ARRAY_BUFFER, geo.data, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, L.ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geo.idx, gl.STATIC_DRAW);
    L.count = geo.count;
  }
  setGroup(i, prog, alpha) { this.groups[i * 2] = prog; this.groups[i * 2 + 1] = alpha; this.groupsDirty = true; }
  render(view, st, order) {
    const gl = this.gl, W = this.canvas.width, H = this.canvas.height;
    gl.viewport(0, 0, W, H);
    if (this.groupsDirty) {
      gl.bindTexture(gl.TEXTURE_2D, this.gtex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RG, gl.FLOAT, this.groups);
      this.groupsDirty = false;
    }
    // board
    const B = this.bp; gl.useProgram(B.p);
    gl.disable(gl.BLEND);
    gl.uniform2f(B.u.uRes, W, H); gl.uniform2f(B.u.uTrans, view.tx, view.ty); gl.uniform1f(B.u.uScale, view.s);
    gl.uniform1f(B.u.uPx, view.s); gl.uniform3fv(B.u.uBoard, this.board); gl.uniform1f(B.u.uWet, st.wet); gl.uniform1f(B.u.uWipe, st.wipe);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // strokes
    const P = this.sp; gl.useProgram(P.p);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2f(P.u.uRes, W, H); gl.uniform2f(P.u.uTrans, view.tx, view.ty); gl.uniform1f(P.u.uScale, view.s);
    gl.uniform1f(P.u.uPx, view.s); gl.uniform1f(P.u.uLabelScale, view.label);
    gl.uniform1f(P.u.uProg, st.prog); gl.uniform1f(P.u.uWipe, st.wipe); gl.uniform1f(P.u.uGhost, st.ghost);
    gl.uniform3fv(P.u.uBoard, this.board);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.gtex); gl.uniform1i(P.u.uGroups, 0);
    for (const name of order) {
      const L = this.layers.get(name); if (!L || !L.count) continue;
      gl.bindVertexArray(L.vao);
      gl.drawElements(gl.TRIANGLES, L.count, gl.UNSIGNED_INT, 0);
    }
    gl.bindVertexArray(null);
  }
}
export { hex };
