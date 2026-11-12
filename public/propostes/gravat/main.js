// Gravat — a hand-coloured line engraving of the Cerdanya.
// The burin lines are vector ribbons (WebGL2), crisp at any zoom; paper, plate mark and the
// hand-laid watercolour are a full-screen shader over a baked wash texture.

const IMG_W = 1200, IMG_H = 2400;
const PLATE = { x0: -78, y0: -84, x1: 1278, y1: 2628 };
const INK = [0.135, 0.112, 0.095];

const gl = document.getElementById('gl').getContext('webgl2', { antialias: true, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
const txt = document.getElementById('txt');
const tctx = txt.getContext('2d');
const stage = document.getElementById('stage');
const card = document.getElementById('card');
const hint = document.getElementById('hint');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

if (!gl) {
  document.body.insertAdjacentHTML('beforeend', '<p class="nojs">Aquest navegador no té WebGL2.</p>');
  throw new Error('no webgl2');
}

// ------------------------------------------------------------------ shaders
const PAPER_VS = `#version 300 es
in vec2 a; out vec2 v_s;
void main(){ v_s = a*0.5+0.5; gl_Position = vec4(a,0.,1.); }`;
const PAPER_FS = `#version 300 es
precision highp float;
in vec2 v_s; out vec4 o;
uniform vec2 u_res; uniform float u_s; uniform vec2 u_off; // device px per unit, device offset
uniform sampler2D u_wash; uniform float u_reveal; uniform float u_hasWash;
uniform vec4 u_plate; uniform vec2 u_img; uniform vec4 u_sheet; uniform float u_pxu;
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),u.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),u.x), u.y); }
float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*vn(p); p=p*2.03+vec2(17.1,3.7); a*=.5; } return s; }
void main(){
  vec2 dev = vec2(v_s.x*u_res.x, (1.-v_s.y)*u_res.y);
  vec2 p = (dev - u_off)/u_s;              // page units
  float px = 1./u_s;                        // units per device pixel
  // ---- paper: warm cream, fibres, laid + chain lines, foxing
  vec3 paper = vec3(0.945,0.905,0.80);
  float f1 = fbm(p*0.035), f2 = fbm(p*0.22+11.), f3 = fbm(vec2(p.x*0.9, p.y*0.09)+5.);
  paper *= 0.985 + 0.03*f1 - 0.012*f2;
  float laidA = smoothstep(0.5, 6.0, 1.0/px*1.0);   // only visible when the pixel is fine enough
  float laid = sin(p.y*6.2831/7.5 + 0.6*fbm(p*0.05))*0.5+0.5;
  float chain = smoothstep(0.9, 1.0, sin((p.x+40.)*6.2831/215.)*0.5+0.5);
  paper *= 1.0 - laidA*(0.012*laid + 0.012*f3*laid) + 0.006*chain*laidA;
  // fibre flecks
  float fl = smoothstep(0.86, 0.95, vn(vec2(p.x*0.6, p.y*3.1)+fbm(p*0.1)*4.));
  paper *= 1.0 - 0.025*fl*laidA;
  // foxing: scattered rust spots, more toward the sheet's edges
  vec2 cell = floor(p/150.); vec2 fc = fract(p/150.);
  float fox = 0.;
  for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++){
    vec2 c = cell+vec2(i,j);
    float hh = h21(c+3.1);
    vec2 sp = vec2(h21(c+7.7), h21(c+1.3));
    float rr = (0.02 + 0.05*h21(c+9.9))*(hh > 0.9 ? 1. : 0.);
    float d = length(fc - vec2(i,j) - sp);
    fox = max(fox, smoothstep(rr, rr*0.25, d) * (0.5+0.5*vn(p*0.4+c)));
  }
  vec2 edge = min(p - u_plate.xy, u_plate.zw - p);
  float outside = step(min(edge.x, edge.y), 0.);
  fox *= 0.55 + 0.6*outside;
  paper = mix(paper, paper*vec3(0.86,0.74,0.58), fox*0.45);
  // age toning toward the outer margins
  float far = clamp((-min(edge.x,edge.y))/500., 0., 1.);
  paper *= mix(vec3(1.), vec3(0.97,0.94,0.88), far);
  // ---- plate: pressed (smoother, a touch of plate tone) and its bevelled mark
  float ein = min(edge.x, edge.y);
  float inside = smoothstep(-px, px, ein);
  float tone = 0.02 + 0.025*fbm(p*0.012+2.) + 0.025*smoothstep(110., 0., ein);
  // wiping streaks
  tone += 0.012*(fbm(vec2(p.x*0.004+p.y*0.002, p.y*0.03))-0.5);
  paper = mix(paper, paper*(1.-tone)*vec3(0.995,0.99,0.985) + 0.006, inside);
  // bevel 0..7 units inside the edge, lit from the upper left
  float bev = smoothstep(7., 0., ein) * inside;
  vec2 nrm = vec2(edge.x < edge.y ? (p.x - u_plate.x < u_plate.z - p.x ? -1. : 1.) : 0., edge.y <= edge.x ? (p.y - u_plate.y < u_plate.w - p.y ? -1. : 1.) : 0.);
  float lit = dot(nrm, normalize(vec2(-0.6,-0.8)));
  paper *= 1. + bev*0.10*lit - bev*0.04;
  float rim = smoothstep(2.2*max(px,0.6), 0., abs(ein)) ;
  paper *= 1. - rim*0.16;
  // ---- watercolour wash over the image
  vec2 uv = p / u_img;
  if (u_hasWash > 0.5 && uv.x > 0. && uv.y > 0. && uv.x < 1. && uv.y < 1.) {
    vec4 w = texture(u_wash, clamp(uv, 0., 1.));
    // reveal: laid in as broad wet strokes, top to bottom
    float order = uv.y*0.8 + 0.22*fbm(p*vec2(0.004,0.012)+4.) + 0.04*vn(p*0.05);
    float front = u_reveal*1.25 - 0.08;
    float k = smoothstep(front, front - 0.06, order);
    float wet = smoothstep(front - 0.015, front - 0.05, order) * (1.-k) ;
    vec3 col = mix(vec3(1.), w.rgb, k);
    col *= mix(vec3(1.), w.rgb, clamp(wet*1.6, 0., 1.)*0.35); // the wet front gathers pigment
    // granulation in the pigment
    float gran = 0.96 + 0.08*vn(p*1.7) - 0.03*vn(p*0.31);
    col = mix(vec3(1.), col, clamp(gran,0.,1.2));
    paper *= col;
  }
  // the sheet lies on a dark cloth (seen on wide screens)
  vec2 se = min(p - u_sheet.xy, u_sheet.zw - p);
  float sd = min(se.x, se.y);
  if (sd < 0.) {
    vec3 cloth = vec3(0.17,0.15,0.12) * (0.9 + 0.12*fbm(p*0.02) + 0.05*vn(p*vec2(0.9,0.25)));
    float sh = smoothstep(-60., 0., sd) * 0.6;
    // shadow cast by the sheet toward the lower right
    vec2 q = p - vec2(10., 16.);
    vec2 qe = min(q - u_sheet.xy, u_sheet.zw - q);
    float sdq = min(qe.x, qe.y);
    cloth *= 1. - 0.55*smoothstep(-40., 6., sdq);
    paper = cloth;
  } else {
    // deckle: the edge of the sheet slightly darker and softly uneven
    paper *= 1. - 0.06*smoothstep(14., 0., sd + 6.*vn(p*0.05));
  }
  o = vec4(paper, 1.);
}`;

const INK_VS = `#version 300 es
layout(location=0) in vec2 a_pos;
layout(location=1) in vec2 a_nrm;
layout(location=2) in float a_w;
layout(location=3) in float a_side;
uniform vec2 u_res; uniform float u_s; uniform vec2 u_off;
out float v_d; out float v_hw; out vec2 v_p;
void main(){
  vec2 p = a_pos / 16.0 - 128.0;
  float hw = 0.5 * (a_w / 40.0) * u_s;
  float dr = max(hw, 0.5) + 1.0;
  vec2 dp = p * u_s + u_off + a_nrm * a_side * dr;
  v_d = a_side * dr; v_hw = hw; v_p = p;
  vec2 c = dp / u_res * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0., 1.);
}`;
const INK_FS = `#version 300 es
precision highp float;
in float v_d; in float v_hw; in vec2 v_p; out vec4 o;
uniform vec3 u_ink; uniform float u_s;
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),u.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),u.x), u.y); }
void main(){
  // ink spread: the edge wanders a little (visible only when zoomed in)
  float spread = (vn(v_p*2.7) - 0.5) * 0.22 * u_s * smoothstep(1.5, 5.0, u_s);
  float hw = max(v_hw + spread, 0.5);
  float cov = clamp(hw + 0.5 - abs(v_d), 0., 1.);
  float a = cov * clamp(v_hw * 2.0, 0., 1.);
  // ink film: very slightly uneven
  a *= 0.9 + 0.1 * vn(v_p * 0.05 + 3.0);
  o = vec4(u_ink * a, a);
}`;

function prog(vs, fs) {
  const p = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    gl.attachShader(p, sh);
  }
  gl.bindAttribLocation(p, 0, 'a');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}
const paperP = prog(PAPER_VS, PAPER_FS);
const inkP = prog(INK_VS, INK_FS);
const quadVao = gl.createVertexArray();
gl.bindVertexArray(quadVao);
const qb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, qb);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
gl.bindVertexArray(null);

// ------------------------------------------------------------------ data
async function loadStrokes() {
  const raw = await (await fetch('strokes.bin.gz')).arrayBuffer();
  const h = new Uint8Array(raw, 0, 2);
  if (h[0] !== 0x1f || h[1] !== 0x8b) return raw; // the server already inflated it
  return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

// build an interleaved triangle strip: per vertex u16 x, u16 y, i8 nx, i8 ny, u8 w, i8 side (8 bytes)
function buildStrip(buf) {
  const dv = new DataView(buf);
  const nS = dv.getUint32(4, true), nP = dv.getUint32(8, true);
  let oN = 12, oL = oN + nS * 2, oF = oL + nS, oX = oF + nS * 4, oY = oX + (nP - nS), oW = oY + (nP - nS);
  const u8 = new Uint8Array(buf), i8 = new Int8Array(buf);
  const nV = nP * 2 + nS * 2;
  const out = new ArrayBuffer(nV * 8);
  const o16 = new Uint16Array(out), o8 = new Int8Array(out), ou8 = new Uint8Array(out);
  let v = 0;
  const xs = new Float32Array(65536), ys = new Float32Array(65536), ws = new Uint8Array(65536);
  const put = (x, y, nx, ny, w, side) => {
    o16[v * 4] = x; o16[v * 4 + 1] = y;
    o8[v * 8 + 4] = nx; o8[v * 8 + 5] = ny; ou8[v * 8 + 6] = w; o8[v * 8 + 7] = side;
    v++;
  };
  for (let s = 0; s < nS; s++) {
    const n = dv.getUint16(oN, true); oN += 2;
    let x = dv.getUint16(oF, true), y = dv.getUint16(oF + 2, true); oF += 4;
    xs[0] = x; ys[0] = y; ws[0] = u8[oW++];
    for (let i = 1; i < n; i++) { x += i8[oX++]; y += i8[oY++]; xs[i] = x; ys[i] = y; ws[i] = u8[oW++]; }
    for (let i = 0; i < n; i++) {
      const a = i > 0 ? i - 1 : 0, b = i < n - 1 ? i + 1 : n - 1;
      let tx = xs[b] - xs[a], ty = ys[b] - ys[a];
      const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      const nx = Math.round(-ty * 127), ny = Math.round(tx * 127);
      if (i === 0 && s > 0) put(xs[0], ys[0], nx, ny, ws[0], 1); // degenerate join
      put(xs[i], ys[i], nx, ny, ws[i], 1);
      put(xs[i], ys[i], nx, ny, ws[i], -1);
      if (i === n - 1 && s < nS - 1) put(xs[i], ys[i], nx, ny, ws[i], -1);
    }
  }
  return { data: new Uint8Array(out, 0, v * 8), count: v };
}

let inkVao = null, inkCount = 0, washTex = null, hasWash = 0;
let meta = { labels: [] };

// ------------------------------------------------------------------ view
const view = { s: 1, x: 0, y: 0 }; // css px per unit, css offset
let fitS = 1, dpr = 1, cw = 0, ch = 0;
let dirty = true;
const req = () => { dirty = true; };

function fit() {
  const topPad = 44, side = 12, bottom = 24;
  const wide = cw / ch > 0.78;
  const pw = PLATE.x1 - PLATE.x0 + (wide ? 340 : 30), ph = PLATE.y1 - PLATE.y0 + (wide ? 300 : 30);
  const s = Math.min((cw - side * 2) / pw, (ch - topPad - bottom) / ph);
  fitS = s;
  return { s, x: (cw - (PLATE.x1 + PLATE.x0) * s) / 2, y: topPad + (ch - topPad - bottom - (PLATE.y1 + PLATE.y0 + (wide ? 40 : 0)) * s) / 2 };
}
function resize() {
  document.documentElement.classList.toggle('wide', innerWidth / innerHeight > 0.78);
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  cw = innerWidth; ch = innerHeight;
  for (const c of [gl.canvas, txt]) { c.width = Math.round(cw * dpr); c.height = Math.round(ch * dpr); }
  const was = fitS, f = fit();
  if (!resize.done) { Object.assign(view, f); resize.done = true; }
  else {
    // keep relative zoom and centre
    const k = view.s / was;
    const cx = (cw / 2 - view.x) / view.s, cy = (ch / 2 - view.y) / view.s;
    view.s = f.s * k;
    view.x = cw / 2 - cx * view.s; view.y = ch / 2 - cy * view.s;
    clampView();
  }
  req();
}
function clampView() {
  view.s = Math.min(Math.max(view.s, fitS * 0.85), fitS * 16);
  const m = 60;
  const x0 = PLATE.x0 * view.s + view.x, x1 = PLATE.x1 * view.s + view.x, y0 = PLATE.y0 * view.s + view.y, y1 = PLATE.y1 * view.s + view.y;
  const w = x1 - x0, h = y1 - y0;
  if (w < cw) view.x += (cw - w) / 2 - x0; else { if (x0 > m) view.x -= x0 - m; if (x1 < cw - m) view.x += cw - m - x1; }
  if (h < ch) view.y += (ch - h) / 2 - y0 + (h < ch - 70 ? 10 : 0); else { if (y0 > m) view.y -= y0 - m; if (y1 < ch - m) view.y += ch - m - y1; }
}

// ------------------------------------------------------------------ render
let reveal = 0, revealStart = 0, readyDone = false;
function render(now) {
  const W = gl.canvas.width, H = gl.canvas.height;
  gl.viewport(0, 0, W, H);
  gl.disable(gl.BLEND);
  gl.useProgram(paperP.p);
  gl.uniform2f(paperP.u.u_res, W, H);
  gl.uniform1f(paperP.u.u_s, view.s * dpr);
  gl.uniform2f(paperP.u.u_off, view.x * dpr, view.y * dpr);
  gl.uniform4f(paperP.u.u_plate, PLATE.x0, PLATE.y0, PLATE.x1, PLATE.y1);
  gl.uniform2f(paperP.u.u_img, IMG_W, IMG_H);
  const wide = cw / ch > 0.78;
  if (wide) gl.uniform4f(paperP.u.u_sheet, PLATE.x0 - 150, PLATE.y0 - 190, PLATE.x1 + 150, PLATE.y1 + 230);
  else gl.uniform4f(paperP.u.u_sheet, -1e6, -1e6, 1e6, 1e6);
  gl.uniform1f(paperP.u.u_reveal, reveal);
  gl.uniform1f(paperP.u.u_hasWash, hasWash);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, washTex); gl.uniform1i(paperP.u.u_wash, 0);
  gl.bindVertexArray(quadVao);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  if (inkVao) {
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(inkP.p);
    gl.uniform2f(inkP.u.u_res, W, H);
    gl.uniform1f(inkP.u.u_s, view.s * dpr);
    gl.uniform2f(inkP.u.u_off, view.x * dpr, view.y * dpr);
    gl.uniform3f(inkP.u.u_ink, INK[0], INK[1], INK[2]);
    gl.bindVertexArray(inkVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, inkCount);
  }
  gl.bindVertexArray(null);
  drawText();
}

// ------------------------------------------------------------------ lettering
const SERIF = '"Iowan Old Style", "Baskerville", "Hoefler Text", "Palatino", "Book Antiqua", Georgia, "Times New Roman", serif';
const DIDONE = '"Didot", "Bodoni 72", "Bodoni MT", "Baskerville", "Iowan Old Style", Georgia, "Times New Roman", serif';
const inkCss = `rgb(${INK.map((v) => Math.round(v * 255)).join(',')})`;
let shown = [];
const knock = (() => {
  // a soft cream lozenge (gradient, so it needs no canvas filters)
  const k = document.createElement('canvas'); k.width = 128; k.height = 48;
  const g = k.getContext('2d');
  g.setTransform(64 / 24, 0, 0, 1, 64, 24);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 24);
  gr.addColorStop(0, 'rgba(239,229,203,1)'); gr.addColorStop(0.55, 'rgba(239,229,203,0.95)'); gr.addColorStop(1, 'rgba(239,229,203,0)');
  g.fillStyle = gr; g.fillRect(-24, -24, 48, 48);
  return k;
})();
function drawText() {
  const c = tctx, s = view.s;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, txt.width, txt.height);
  c.setTransform(dpr * s, 0, 0, dpr * s, dpr * view.x, dpr * view.y);
  c.fillStyle = inkCss; c.textBaseline = 'alphabetic';
  // plate lettering (under the image, inside the plate mark)
  c.textAlign = 'left'; c.font = `italic 17px ${SERIF}`; c.globalAlpha = 0.86;
  c.fillText('Dibuixat del natural', 4, IMG_H + 40);
  c.textAlign = 'right';
  c.fillText('Gravat al burí i acolorit a mà', IMG_W - 4, IMG_H + 40);
  c.textAlign = 'center';
  c.globalAlpha = 0.93;
  c.font = `400 58px ${DIDONE}`;
  spaced(c, 'LA CERDANYA', IMG_W / 2, IMG_H + 118, 14);
  c.font = `italic 25px ${SERIF}`;
  c.fillText('Vista des dels prats d’Urús, amb Puigcerdà i el massís del Carlit', IMG_W / 2, IMG_H + 163);
  c.font = `italic 15px ${SERIF}`; c.textAlign = 'right'; c.globalAlpha = 0.8;
  c.fillText('Làm. IV', IMG_W + 2, -26);
  c.textAlign = 'left';
  c.fillText('Pàg. 48', -2, -26);
  c.globalAlpha = 1;
  // village names engraved on the plate
  shown = [];
  const zoom = s / fitS;
  const boxes = [];
  const ls = meta.labels || [];
  for (const L of ls) {
    if (L.pri < 2 && zoom < 1.9) continue;
    if (L.pri < 1.5 && zoom < 1.9) continue;
    const minPx = L.pri >= 4 ? 12.5 : L.pri >= 3 ? 10.5 : L.pri >= 2 ? 9 : 9;
    const size = Math.max((L.pri >= 4 ? 30 : L.pri >= 3 ? 23 : L.pri >= 2 ? 18 : 15) / Math.pow(zoom, 0.55), minPx / s);
    const caps = L.pri >= 3;
    c.font = caps ? `400 ${size}px ${DIDONE}` : `italic ${size}px ${SERIF}`;
    const label = caps ? L.name.toUpperCase() : L.name;
    const w = c.measureText(label).width * (caps ? 1.12 : 1);
    const x = L.x, y = L.y - size * 0.55 - (L.lift || 0);
    const box = [x - w / 2 - size * 0.2, y - size * 0.85, x + w / 2 + size * 0.2, y + size * 0.25];
    if (boxes.some((b) => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) continue;
    boxes.push(box);
    shown.push({ L, box });
    // knock out the hatching behind the letters, as the engraver would have
    c.globalAlpha = 0.8;
    c.drawImage(knock, box[0] - size * 0.25, box[1] - size * 0.15, box[2] - box[0] + size * 0.5, box[3] - box[1] + size * 0.35);
    c.globalAlpha = 1;
    c.fillStyle = inkCss;
    c.textAlign = 'center';
    if (caps) spaced(c, label, x, y, size * 0.12); else c.fillText(label, x, y);
  }
}
function spaced(c, s, x, y, sp) {
  const chars = [...s];
  const ws = chars.map((ch) => c.measureText(ch).width);
  const total = ws.reduce((a, b) => a + b, 0) + sp * (chars.length - 1);
  let cx = x - total / 2;
  const al = c.textAlign; c.textAlign = 'left';
  chars.forEach((ch, i) => { c.fillText(ch, cx, y); cx += ws[i] + sp; });
  c.textAlign = al;
}

// ------------------------------------------------------------------ interaction
const ptrs = new Map();
let vel = { x: 0, y: 0 }, lastMove = 0, pinch = null, tapCand = null, lastTap = 0, anim = null;
stage.addEventListener('pointerdown', (e) => {
  stage.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  vel = { x: 0, y: 0 }; anim = null;
  if (ptrs.size === 1) tapCand = { x: e.clientX, y: e.clientY, t: performance.now() };
  else { tapCand = null; startPinch(); }
  hideHint();
});
stage.addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId);
  if (!p) return;
  const nx = e.clientX, ny = e.clientY;
  if (ptrs.size === 1) {
    const dx = nx - p.x, dy = ny - p.y;
    view.x += dx; view.y += dy;
    const now = performance.now(), dt = Math.max(1, now - lastMove);
    vel = { x: 0.8 * (dx / dt) + 0.2 * vel.x, y: 0.8 * (dy / dt) + 0.2 * vel.y };
    lastMove = now;
    if (tapCand && Math.hypot(nx - tapCand.x, ny - tapCand.y) > 8) tapCand = null;
    clampView(); req();
  }
  p.x = nx; p.y = ny;
  if (ptrs.size === 2 && pinch) {
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const ns = Math.min(Math.max(pinch.s * d / pinch.d, fitS * 0.85), fitS * 16);
    view.s = ns;
    view.x = mx - pinch.ux * ns; view.y = my - pinch.uy * ns;
    clampView(); req();
  }
});
const up = (e) => {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (ptrs.size === 1) { pinch = null; vel = { x: 0, y: 0 }; }
  if (ptrs.size === 0) {
    const now = performance.now();
    if (tapCand && now - tapCand.t < 350) {
      if (now - lastTap < 320 && Math.hypot(e.clientX - lastTapPos.x, e.clientY - lastTapPos.y) < 30) { doubleTap(e.clientX, e.clientY); lastTap = 0; clearTimeout(tapTimer); }
      else { lastTap = now; lastTapPos = { x: e.clientX, y: e.clientY }; const x = e.clientX, y = e.clientY; tapTimer = setTimeout(() => singleTap(x, y), 260); }
    } else if (now - lastMove < 80 && Math.hypot(vel.x, vel.y) > 0.05 && !reduced) {
      anim = { type: 'fling' };
    }
    tapCand = null;
    req();
  }
};
let lastTapPos = { x: 0, y: 0 }, tapTimer = 0;
stage.addEventListener('pointerup', up);
stage.addEventListener('pointercancel', up);
function startPinch() {
  const [a, b] = [...ptrs.values()];
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  pinch = { d: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), s: view.s, ux: (mx - view.x) / view.s, uy: (my - view.y) / view.s };
}
stage.addEventListener('wheel', (e) => {
  e.preventDefault();
  hideHint();
  const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022));
  zoomAt(e.clientX, e.clientY, view.s * k);
}, { passive: false });
function zoomAt(x, y, ns) {
  ns = Math.min(Math.max(ns, fitS * 0.85), fitS * 16);
  const ux = (x - view.x) / view.s, uy = (y - view.y) / view.s;
  view.s = ns; view.x = x - ux * ns; view.y = y - uy * ns;
  clampView(); req();
}
function doubleTap(x, y) {
  const target = view.s > fitS * 2.2 ? null : view.s * 2.8;
  const from = { ...view };
  let to;
  if (!target) to = fit();
  else { const ux = (x - view.x) / view.s, uy = (y - view.y) / view.s; to = { s: target, x: x - ux * target, y: y - uy * target }; }
  anim = { type: 'zoom', from, to, t0: performance.now(), dur: reduced ? 1 : 420 };
  req();
}
function singleTap(x, y) {
  // label or village anchor under the finger?
  const ux = (x - view.x) / view.s, uy = (y - view.y) / view.s;
  let best = null, bd = 1e9;
  for (const { L, box } of shown) {
    const inBox = ux >= box[0] && ux <= box[2] && uy >= box[1] && uy <= box[3];
    const d = Math.hypot(ux - L.x, uy - L.y) * view.s;
    const score = inBox ? 0 : d;
    if ((inBox || d < 26) && score < bd) { bd = score; best = L; }
  }
  if (!best) for (const L of meta.labels || []) {
    const d = Math.hypot(ux - L.x, uy - L.y) * view.s;
    if (d < 16 && d < bd) { bd = d; best = L; }
  }
  if (best) showCard(best, x, y); else hideCard();
}
function showCard(L, x, y) {
  card.querySelector('.card-name').textContent = L.name;
  card.querySelector('.card-alt').textContent = L.alt ? `${L.alt.toLocaleString('ca')} m` : (L.kind || '');
  card.querySelector('.card-desc').textContent = L.desc || '';
  card.hidden = false;
  const r = card.getBoundingClientRect();
  let left = x - r.width / 2, top = y + 22;
  if (top + r.height > innerHeight - 12) top = y - r.height - 22;
  left = Math.max(10, Math.min(innerWidth - r.width - 10, left));
  card.style.left = `${left}px`; card.style.top = `${Math.max(10, top)}px`;
}
function hideCard() { card.hidden = true; }
let hintTimer = 0;
function hideHint() { hint.classList.remove('on'); clearTimeout(hintTimer); }

// ------------------------------------------------------------------ loop
let lastT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(50, now - (lastT || now)); lastT = now;
  if (anim && anim.type === 'fling') {
    view.x += vel.x * dt; view.y += vel.y * dt;
    const f = Math.pow(0.0035, dt / 1000);
    vel.x *= f; vel.y *= f;
    clampView();
    if (Math.hypot(vel.x, vel.y) < 0.01) anim = null;
    dirty = true;
  } else if (anim && anim.type === 'zoom') {
    let t = Math.min(1, (now - anim.t0) / anim.dur);
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const ls = Math.log(anim.from.s) + (Math.log(anim.to.s) - Math.log(anim.from.s)) * e;
    const s = Math.exp(ls);
    // interpolate the unit point at the screen centre for a steady zoom
    const fc = { x: (cw / 2 - anim.from.x) / anim.from.s, y: (ch / 2 - anim.from.y) / anim.from.s };
    const tc = { x: (cw / 2 - anim.to.x) / anim.to.s, y: (ch / 2 - anim.to.y) / anim.to.s };
    const cx = fc.x + (tc.x - fc.x) * e, cy = fc.y + (tc.y - fc.y) * e;
    view.s = s; view.x = cw / 2 - cx * s; view.y = ch / 2 - cy * s;
    if (t >= 1) { anim = null; clampView(); }
    dirty = true;
  }
  if (revealStart && reveal < 1) {
    reveal = reduced ? 1 : Math.min(1, (now - revealStart) / 2600);
    dirty = true;
    if (reveal >= 1 && !readyDone) { readyDone = true; document.documentElement.dataset.ready = 'true'; }
  }
  if (dirty) { dirty = false; render(now); }
}

// a tiny handle for testing and for the curious
window.gravat = { view, at: (ux, uy) => [view.x + ux * view.s, view.y + uy * view.s], go(ux, uy, k) { const s = fitS * k; view.s = s; view.x = cw / 2 - ux * s; view.y = ch / 2 - uy * s; clampView(); req(); } };
addEventListener('resize', resize);
resize();
requestAnimationFrame(frame);

(async () => {
  const [buf, m, wash] = await Promise.all([
    loadStrokes(),
    fetch('meta.json').then((r) => r.json()),
    fetch('wash.webp').then((r) => (r.ok ? r.blob() : null)).then((b) => (b ? createImageBitmap(b) : null)).catch(() => null),
  ]);
  meta = m;
  const strip = buildStrip(buf);
  inkVao = gl.createVertexArray();
  gl.bindVertexArray(inkVao);
  const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.bufferData(gl.ARRAY_BUFFER, strip.data, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.UNSIGNED_SHORT, false, 8, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.BYTE, true, 8, 4);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.UNSIGNED_BYTE, false, 8, 6);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.BYTE, false, 8, 7);
  gl.bindVertexArray(null);
  inkCount = strip.count;
  washTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, washTex);
  if (wash) {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, wash);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    hasWash = 1;
  } else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  await document.fonts?.ready;
  req();
  revealStart = performance.now() + 250;
  hintTimer = setTimeout(() => hint.classList.add('on'), 3600);
  setTimeout(() => hideHint(), 9000);
})().catch((e) => { console.error(e); document.body.insertAdjacentHTML('beforeend', `<p class="nojs">No s'ha pogut carregar la làmina.</p>`); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) req(); });
