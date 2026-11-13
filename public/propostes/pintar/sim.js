// «Per pintar» — WebGL2 watercolour: water + suspended pigment advection/diffusion on a grid,
// edge-driven evaporation (dark rims), paper-modulated settling (granulation), lift on re-wetting,
// soft containment by the colouring-book lines (barrier + region mask).

const VS = `#version 300 es
in vec2 aPos; uniform vec4 uRect; // x0,y0,x1,y1 in clip space
void main(){ gl_Position = vec4(mix(uRect.xy, uRect.zw, aPos), 0.0, 1.0); }`;

const COMMON = `#version 300 es
precision highp float; precision highp int;
uniform vec2 uSize; uniform float uLandTop;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y); }
float paper(vec2 p){ return 0.55*vnoise(p*0.45) + 0.3*vnoise(p*1.1+7.3) + 0.15*hash12(p); }
vec4 decodeMask(vec4 m){ float r = floor(m.r*255.0+0.5); return vec4(floor(r/16.0), mod(r,16.0)/15.0, m.g, m.b); } // id, barrier, shade, var
vec3 hx(int r, int g, int b){ return vec3(r,g,b)/255.0; }
vec3 regionColor(float id, float sh, float vr, vec2 tex){
  float n = vnoise(tex*0.018), n2 = vnoise(tex*0.07+3.1);
  float t = clamp((sh-0.3)/0.55, 0.0, 1.0);
  vec3 c;
  if (id < 0.5 && sh < 0.02) { // the page below the valley: a pale grey-lilac mist
    c = mix(hx(226,228,242), hx(240,236,226), n);
  } else if (id < 0.5) { // sky: azure above, warm cream at the horizon
    float h = pow(sh, 1.7);
    c = mix(hx(112,172,234), hx(255,242,204), h);
    c = mix(c, hx(150,196,240), (1.0-h)*n*0.4);
  } else if (id < 1.5) { // meadow
    vec3 lit = mix(hx(190,218,104), hx(204,226,118), vr*n2);
    vec3 mid = mix(hx(141,198,88), hx(112,182,86), vr);
    vec3 shd = mix(hx(70,142,98), hx(84,136,120), n);
    c = t > 0.55 ? mix(mid, lit, (t-0.55)/0.45) : mix(shd, mid, t/0.55);
  } else if (id < 2.5) { // fields: a patchwork per parcel
    vec3 a = vr < 0.42 ? hx(236,208,122) : vr < 0.7 ? hx(222,176,98) : vr < 0.88 ? hx(178,210,104) : hx(214,186,150);
    c = mix(a*vec3(0.86,0.9,1.0), a, t);
  } else if (id < 3.5) { // forest
    vec3 lit = hx(64,128,86), mid = mix(hx(47,107,79), hx(40,100,84), vr), shd = hx(31,85,80);
    c = t > 0.5 ? mix(mid, lit, (t-0.5)*2.0) : mix(shd, mid, t*2.0);
  } else if (id < 4.5) { // rock
    c = mix(hx(140,134,176), hx(200,188,204), t);
  } else if (id < 5.5) { // snow
    c = mix(hx(190,206,240), hx(246,249,255), t);
  } else if (id < 6.5) { // water
    c = mix(hx(70,160,214), hx(118,192,232), n2*0.8);
  } else if (id < 7.5) { // walls
    c = mix(hx(214,176,136), mix(hx(244,222,178), hx(240,200,160), vr), sh);
  } else if (id < 8.5) { // roofs
    c = mix(hx(176,62,44), mix(hx(222,84,52), hx(204,104,64), vr), sh);
  } else if (id < 9.5) { // clouds: white tops, lilac-blue bellies
    c = mix(hx(196,192,232), hx(255,254,252), smoothstep(0.25, 0.85, sh));
  } else if (id < 10.5) { c = hx(255,212,84); }
  else if (id < 11.5) { c = mix(hx(196,186,190), hx(250,244,226), sh); }
  else if (id < 12.5) { c = mix(hx(150,92,56), hx(176,112,66), sh); }
  else if (id < 13.5) { c = mix(hx(180,160,136), hx(224,206,170), sh); }
  else if (id < 14.5) { c = hx(140,96,64); }
  else { c = mix(hx(92,156,74), hx(132,186,84), vr); }
  // atmospheric perspective for the land: far rows go bluer and paler
  if (id > 0.5 && id < 9.0 || id > 10.5) { float far = clamp(1.0 - (tex.y - uLandTop)/360.0, 0.0, 1.0); c = mix(c, hx(186,204,236), 0.32*far*far); }
  c *= 1.0 + (n - 0.5)*0.08;
  return clamp(c, 0.02, 1.0);
}
vec3 absorb(vec3 c){ return -log(clamp(c, 0.02, 1.0)); }
`;

const STEP = COMMON + `
uniform sampler2D uWet, uDep, uMask;
uniform float uK, uKd, uEvap, uSettle, uLift;
layout(location=0) out vec4 oWet; layout(location=1) out vec4 oDep;
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy); ivec2 mx = ivec2(uSize) - 1;
  vec4 W0 = texelFetch(uWet, c, 0), D0 = texelFetch(uDep, c, 0); vec4 M0 = decodeMask(texelFetch(uMask, c, 0));
  float w0 = W0.a; vec3 p0 = W0.rgb; vec3 c0 = p0 / max(w0, 0.03);
  float dw = 0.0, wsum = 0.0; vec3 dp = vec3(0.0);
  vec2 fc = vec2(c);
  for (int k = 0; k < 4; k++) {
    ivec2 o = k == 0 ? ivec2(1,0) : k == 1 ? ivec2(-1,0) : k == 2 ? ivec2(0,1) : ivec2(0,-1);
    ivec2 cn = clamp(c + o, ivec2(0), mx);
    vec4 Wn = texelFetch(uWet, cn, 0); vec4 Mn = decodeMask(texelFetch(uMask, cn, 0));
    float wn = Wn.a; wsum += wn;
    float b = max(M0.y, Mn.y);
    float perm = 1.0 - b*0.94; perm *= perm;
    perm *= abs(Mn.x - M0.x) < 0.5 ? 1.0 : 0.05;
    float gate = max(clamp(min(w0, wn)/0.05, 0.0, 1.0), clamp((max(w0, wn) - 0.42)/0.3, 0.0, 1.0));
    perm *= gate * (0.78 + 0.44*paper(fc + vec2(o)*0.5 + 0.5));
    float f = uK * perm * (wn - w0);
    dw += f;
    dp += f > 0.0 ? f * (Wn.rgb / max(wn, 0.03)) : f * c0;
    dp += uKd * perm * (Wn.rgb - p0);
  }
  float w = w0 + dw; vec3 p = max(p0 + dp, 0.0);
  float edge = clamp((w0 - wsum*0.25) * 10.0, 0.0, 1.0);
  w = max(0.0, w - uEvap * (1.0 + 3.5*edge));
  float g = paper(fc);
  float settle = uSettle * (0.75 + 0.5*g) + edge*0.012 + (w < 0.08 ? (0.08 - w)*1.6 : 0.0);
  if (w < 0.004) settle = 1.0;
  vec3 d = p * clamp(settle, 0.0, 1.0);
  p -= d; vec3 D = D0.rgb + d;
  float lift = uLift * clamp((w - 0.18)/0.5, 0.0, 1.0);
  vec3 l = D * lift; D -= l; p += l;
  oWet = vec4(p, min(w, 1.1)); oDep = vec4(D, 1.0);
}`;

const SPLAT = COMMON + `
uniform sampler2D uMask, uDep;
uniform vec2 uA, uB; uniform float uR, uWater, uLoad, uSeed; uniform int uMode; uniform vec3 uFree;
uniform float uM0, uM1;
out vec4 o;
void main(){
  vec2 p = gl_FragCoord.xy;
  vec4 M = decodeMask(texelFetch(uMask, ivec2(p), 0));
  float a, water = uWater;
  if (uMode == 3) { // magic wash band
    float u = (p.x/uSize.x)*0.86 + (p.y/uSize.y)*0.14 + (vnoise(p*0.011)-0.5)*0.12 + (vnoise(p*0.06)-0.5)*0.035;
    a = step(uM0, u) * (1.0 - step(uM1, u));
    if (M.x < 0.5 && M.z < 0.02) a = 0.0;
    water *= 0.55 + 0.9*vnoise(p*0.025 + 11.0);
  } else if (uMode == 4) { // half-coloured page: some items and patches, inside an ellipse
    float id = M.x;
    bool item = id > 1.5 && id < 2.5 || id > 6.5 && id < 8.5 || id > 10.5;
    float sel = item ? hash12(vec2(floor(M.w*255.0 + 0.5), id*7.0 + uSeed)) : vnoise(p*0.014 + uSeed) * 0.8 + vnoise(p*0.05) * 0.2;
    vec2 d = (p - uA) / uB;
    a = step(sel, uM0 + (item ? 0.08 : 0.0)) * step(0.0, 1.0 - dot(d, d) + (vnoise(p*0.015 + 9.0) - 0.5)*0.9);
    if (id < 0.5 && M.z < 0.02) a = 0.0;
    water *= 0.7 + 0.6*vnoise(p*0.03);
  } else {
    vec2 ab = uB - uA; float h = clamp(dot(p - uA, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
    float d = length(p - uA - ab*h);
    float rough = (vnoise(p*0.32 + uSeed*13.0) - 0.5) * 0.22 + (vnoise(p*0.07 + uSeed*7.0) - 0.5) * 0.3;
    a = smoothstep(uR, uR*0.45, d + rough*uR);
  }
  if (uMode >= 3 && M.x < 0.5) { // washes fade out irregularly before the edges of the page
    float e = min(min(p.x, uSize.x - p.x), p.y) + (vnoise(p*0.025) - 0.5)*80.0 + (vnoise(p*0.11) - 0.5)*16.0;
    a *= smoothstep(10.0, 70.0, e);
  }
  if (a <= 0.0) discard;
  vec3 A;
  if (uMode == 2) A = vec3(0.0);
  else if (uMode == 1) A = uFree * (1.0 + (vnoise(p*0.05 + uSeed)-0.5)*0.3);
  else {
    vec3 col = regionColor(M.x, M.z, M.w, p);
    col *= 1.0 + (vec3(hash12(vec2(uSeed, 1.0)), hash12(vec2(uSeed, 2.0)), hash12(vec2(uSeed, 3.0))) - 0.5)*0.06;
    A = absorb(col);
  }
  float load = uLoad * (1.0 - M.y*0.65);
  if (uMode >= 3) {
    vec3 D = texture(uDep, p/uSize).rgb; float have = dot(D, vec3(0.333)) / max(dot(A, vec3(0.333)), 0.05);
    load *= clamp(1.0 - have*0.85, 0.0, 1.0) * (0.75 + 0.5*vnoise(p*0.02 + 5.0));
  }
  o = vec4(A * load * a, water * a);
}`;

const COMPOSE = COMMON + `
uniform sampler2D uWet, uDep, uMask;
uniform vec2 uWorld; uniform vec3 uView; // scale (device px per world unit), tx, ty (device px)
uniform float uH; // canvas height in device px
out vec4 o;
vec4 bicubic(sampler2D t, vec2 uv){
  vec2 sz = vec2(textureSize(t, 0)); vec2 st = uv*sz - 0.5; vec2 i = floor(st), f = st - i;
  vec2 f2 = f*f, f3 = f2*f;
  vec2 w0 = (1.0 - 3.0*f + 3.0*f2 - f3)/6.0, w1 = (4.0 - 6.0*f2 + 3.0*f3)/6.0, w2 = (1.0 + 3.0*f + 3.0*f2 - 3.0*f3)/6.0, w3 = f3/6.0;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 h0 = (i - 0.5 + w1/g0)/sz, h1 = (i + 1.5 + w3/g1)/sz;
  return g0.y*(g0.x*texture(t, vec2(h0.x, h0.y)) + g1.x*texture(t, vec2(h1.x, h0.y))) + g1.y*(g0.x*texture(t, vec2(h0.x, h1.y)) + g1.x*texture(t, vec2(h1.x, h1.y)));
}
void main(){
  vec2 fp = vec2(gl_FragCoord.x, uH - gl_FragCoord.y);
  vec2 w = (fp - uView.yz) / uView.x;
  vec2 uv = w / uWorld;
  vec3 paperC = hx(253,250,241);
  // paper tooth, faded when zoomed far out
  float fade = clamp(uView.x*1.2 - 0.2, 0.0, 1.0);
  float tooth = vnoise(w*0.9) * 0.6 + vnoise(w*2.3 + 4.0) * 0.4;
  float fib = vnoise(vec2(w.x*0.18 + w.y*0.05, w.y*1.6));
  vec3 A = vec3(0.0); float wet = 0.0;
  if (uv.x >= 0.0 && uv.y >= 0.0 && uv.x <= 1.0 && uv.y <= 1.0) {
    vec4 D = bicubic(uDep, uv), Wt = bicubic(uWet, uv);
    wet = Wt.a;
    A = D.rgb + Wt.rgb * 1.05;
    // granulation: pigment collects in the paper's valleys
    float gr = vnoise(w*0.75 + 2.0)*0.55 + vnoise(w*2.1)*0.45;
    A *= mix(1.0, 0.7 + 0.6*gr, 0.55 + 0.45*fade) * (1.0 + (1.0 - tooth)*0.12*fade);
  }
  vec3 col = paperC * (1.0 - fade*(0.03*tooth + 0.02*fib)) * exp(-A);
  // wet paint: slightly deeper, with a soft sheen
  col *= 1.0 - 0.07*smoothstep(0.03, 0.45, wet);
  col += 0.025*smoothstep(0.35, 0.9, wet) * vnoise(w*0.12);
  o = vec4(col, 1.0);
}`;

function compile(gl, vs, fs) {
  const mk = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) + '\n' + s.split('\n').map((l, i) => i + 1 + ': ' + l).join('\n')); return sh; };
  const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
  gl.bindAttribLocation(p, 0, 'aPos'); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}

export class Watercolour {
  constructor(canvas, maskBitmap, art) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, premultipliedAlpha: false });
    if (!gl) throw new Error('webgl2');
    this.gl = gl; this.art = art;
    const PW = art.PW, PH = art.PH; this.PW = PW; this.PH = PH;
    const fext = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
    this.half = !!fext;
    const ifmt = fext ? gl.RGBA16F : gl.RGBA8, type = fext ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    const tex = (w, h, f, t, filter, data = null) => { const tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx); gl.texImage2D(gl.TEXTURE_2D, 0, f, w, h, 0, f === gl.RGBA8 ? gl.RGBA : gl.RGBA, t, data); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return tx; };
    this.wet = [tex(PW, PH, ifmt, type, gl.LINEAR), tex(PW, PH, ifmt, type, gl.LINEAR)];
    this.dep = [tex(PW, PH, ifmt, type, gl.LINEAR), tex(PW, PH, ifmt, type, gl.LINEAR)];
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    this.mask = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.mask);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, maskBitmap);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.fbo = [0, 1].map((i) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.wet[i], 0); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.dep[i], 0); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); return f; });
    this.wfbo = [0, 1].map((i) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.wet[i], 0); return f; });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.cur = 0;
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.pStep = compile(gl, VS, STEP); this.pSplat = compile(gl, VS, SPLAT); this.pComp = compile(gl, VS, COMPOSE);
    // a rough "land top" row for atmospheric perspective
    const lt = art.landTop.filter((v) => v < PH); this.landTop = lt.reduce((a, b) => a + b, 0) / lt.length;
    this.clear();
    this.active = []; // wet rectangles {x0,y0,x1,y1,until}
    this.dry = 1; // drying speed multiplier
  }
  clear() {
    const gl = this.gl;
    for (const f of this.fbo) { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.active = [];
  }
  rect(x0, y0, x1, y1) { // texel rect -> clip-space rect for the quad
    const { PW, PH } = this;
    return [(x0 / PW) * 2 - 1, (y0 / PH) * 2 - 1, (x1 / PW) * 2 - 1, (y1 / PH) * 2 - 1];
  }
  markWet(x0, y0, x1, y1, ms) {
    const now = performance.now();
    this.active.push({ x0: Math.max(0, Math.floor(x0) - 6), y0: Math.max(0, Math.floor(y0) - 6), x1: Math.min(this.PW, Math.ceil(x1) + 6), y1: Math.min(this.PH, Math.ceil(y1) + 6), until: now + ms });
  }
  get wetBox() {
    const now = performance.now();
    this.active = this.active.filter((r) => r.until > now);
    if (!this.active.length) return null;
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (const r of this.active) { x0 = Math.min(x0, r.x0); y0 = Math.min(y0, r.y0); x1 = Math.max(x1, r.x1); y1 = Math.max(y1, r.y1); }
    return [x0, y0, x1, y1];
  }
  dryMs() { return 9000 / this.dry; }
  // brush segment in texel coords
  splat(ax, ay, bx, by, r, mode, opts = {}) {
    const gl = this.gl, P = this.pSplat;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.wfbo[this.cur]); gl.viewport(0, 0, this.PW, this.PH);
    gl.useProgram(P.p); gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    let x0 = Math.min(ax, bx) - r * 1.6, y0 = Math.min(ay, by) - r * 1.6, x1 = Math.max(ax, bx) + r * 1.6, y1 = Math.max(ay, by) + r * 1.6;
    if (mode >= 3) { x0 = opts.x0 ?? 0; x1 = opts.x1 ?? this.PW; y0 = 0; y1 = this.PH; }
    gl.uniform4fv(P.u.uRect, this.rect(x0, y0, x1, y1));
    gl.uniform2f(P.u.uSize, this.PW, this.PH); gl.uniform1f(P.u.uLandTop, this.landTop);
    gl.uniform2f(P.u.uA, ax, ay); gl.uniform2f(P.u.uB, bx, by); gl.uniform1f(P.u.uR, r);
    gl.uniform1f(P.u.uWater, opts.water ?? 0.4); gl.uniform1f(P.u.uLoad, opts.load ?? 0.3); gl.uniform1f(P.u.uSeed, opts.seed ?? 0);
    gl.uniform1i(P.u.uMode, mode); gl.uniform3fv(P.u.uFree, opts.free || [0, 0, 0]);
    gl.uniform1f(P.u.uM0, opts.m0 ?? 0); gl.uniform1f(P.u.uM1, opts.m1 ?? 0);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.mask); gl.uniform1i(P.u.uMask, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.dep[this.cur]); gl.uniform1i(P.u.uDep, 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.BLEND);
    this.markWet(x0, y0, x1, y1, this.dryMs() * (mode === 2 ? 0.8 : 1));
  }
  step(n = 1) {
    const box = this.wetBox; if (!box) return false;
    const gl = this.gl, P = this.pStep;
    gl.useProgram(P.p); gl.bindVertexArray(this.vao);
    gl.uniform4fv(P.u.uRect, this.rect(...box));
    gl.uniform2f(P.u.uSize, this.PW, this.PH); gl.uniform1f(P.u.uLandTop, this.landTop);
    gl.uniform1f(P.u.uK, 0.2); gl.uniform1f(P.u.uKd, 0.02);
    gl.uniform1f(P.u.uEvap, 0.00042 * this.dry); gl.uniform1f(P.u.uSettle, 0.0016 * Math.sqrt(this.dry)); gl.uniform1f(P.u.uLift, 0.004);
    gl.viewport(0, 0, this.PW, this.PH);
    for (let k = 0; k < n; k++) {
      const s = this.cur, d = 1 - s;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo[d]);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.wet[s]); gl.uniform1i(P.u.uWet, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.dep[s]); gl.uniform1i(P.u.uDep, 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.mask); gl.uniform1i(P.u.uMask, 2);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      this.cur = d;
    }
    return true;
  }
  // draw the painting for a view: device px per world unit, translation in device px
  compose(w, h, s, tx, ty, fbo = null) {
    const gl = this.gl, P = this.pComp;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, w, h);
    gl.useProgram(P.p); gl.bindVertexArray(this.vao);
    gl.uniform4fv(P.u.uRect, [-1, -1, 1, 1]);
    gl.uniform2f(P.u.uWorld, this.art.W, this.art.H); gl.uniform3f(P.u.uView, s, tx, ty); gl.uniform1f(P.u.uH, h);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.wet[this.cur]); gl.uniform1i(P.u.uWet, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.dep[this.cur]); gl.uniform1i(P.u.uDep, 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  // full-resolution snapshot (RGBA bytes, top row first) for saving
  snapshot(w, h) {
    const gl = this.gl;
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    this.compose(w, h, w / this.art.W, 0, 0, f);
    const px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); gl.deleteTexture(t);
    // compose() flips y so that row 0 of the framebuffer is the world bottom; readPixels returns bottom row first
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) out.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    return out;
  }
}
