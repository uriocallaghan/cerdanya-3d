// One full-screen pass: the hall, the hanging sheet, and the two glass slides projected on it.
const VS = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }`;

const FS = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uRes; uniform float uTime, uLamp, uLampB, uOn;
uniform sampler2D uA, uB, uSA, uSB;
uniform vec4 uImg;        // centre.xy, half.xy in q-space (q = (frag-0.5res)/res.y, y up)
uniform vec3 uView;       // zoom, pan.xy
uniform float uPush, uDiss, uAspT; // slide texture H/W
uniform vec4 uShA, uShB;  // hw, hh(in W units), rt, rb
uniform vec2 uShT;        // shape type A,B (0 round rect, 1 ellipse)
uniform vec4 uSlipA, uSlipB; // offset.xy (uv), angle, kind(0 none,1 clouds,2 move)
uniform vec4 uPiv;        // pivots A.xy, B.xy (uv)
uniform vec2 uMode;       // 1 = chromatrope
uniform float uChromo;
uniform float uLook;      // 0 = facing the sheet, 1 = looking back at the lantern

float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }

float sdShape(vec2 uv, vec4 sh, float t){
  vec2 p = (uv-.5)*vec2(1., uAspT);
  if (t > .5) { vec2 ab = vec2(sh.x, sh.y); return (length(p/ab)-1.)*min(ab.x,ab.y); }
  float r = p.y < 0. ? sh.z : sh.w;
  vec2 q = abs(p) - vec2(sh.x, sh.y) + r;
  return length(max(q,0.)) + min(max(q.x,q.y),0.) - r;
}

// one painted glass (+ its slipping glass) seen through its aperture
vec3 glass(sampler2D t, sampler2D s, vec4 slip, vec2 piv, vec4 sh, float st, float mode, vec2 uv, float bias, float fr){
  if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) return vec3(0.);
  float d = sdShape(uv, sh, st);
  float ap = 1. - smoothstep(-.004 - bias*.002, .003 + bias*.002, d);
  if (ap <= 0.) return vec3(0.);
  vec3 c;
  if (mode > .5) {
    // chromatrope: two painted discs turning against each other
    vec2 p = (uv-.5)*vec2(1., uAspT);
    vec2 u1 = rot(uChromo)*p, u2 = rot(-uChromo*1.37)*p;
    vec3 c1 = texture(t, u1*vec2(1.,1./uAspT)+.5, bias).rgb, c2 = texture(t, (u2*vec2(-1.,1.))*vec2(1.,1./uAspT)+.5, bias).rgb;
    c = c1*c2*1.15;
  } else {
    vec4 a = texture(t, uv, bias);
    c = a.rgb;
    // fringe of the cheap lens: red and blue drift apart towards the rim
    vec2 off = (uv-.5)*fr;
    c.r = texture(t, uv+off, bias+.4).r; c.b = texture(t, uv-off, bias+.4).b;
    if (slip.w > .5) {
      vec2 su = uv - slip.xy - piv; su = rot(slip.z)*su + piv;
      vec4 m = texture(s, su, bias);
      float k = slip.w < 1.5 ? 1. - smoothstep(.9972, .9992, a.a) : 1.;
      k *= smoothstep(-.03, -.036, d); // the moving glass slides behind the painted border
      c = c*(1.-m.a*k) + m.rgb*k;
    }
  }
  return c*ap;
}

float heads(vec2 q, out float rim){
  // a few heads of the audience, flat black silhouettes (sdf union)
  float y0 = -.5;
  float d = 1e5; rim = 0.;
  vec4 H[7] = vec4[7](vec4(-.62,.035,.04,0.), vec4(-.3,.06,.043,1.), vec4(-.02,.02,.036,2.), vec4(.27,.05,.042,0.), vec4(.56,.03,.04,3.), vec4(.86,.06,.043,0.), vec4(-.95,.06,.044,2.));
  for (int i=0;i<7;i++){
    vec4 h = H[i];
    vec2 c = vec2(h.x*max(.25, uRes.x/uRes.y*.5)*1.25, y0+h.y+.06);
    vec2 p = q - c;
    float r = h.z;
    float head = length(p/vec2(.86,1.)) - r;
    float sh = length((p - vec2(0.,-r*2.6))/vec2(2.7,1.15)) - r*1.3;
    float neck = max(abs(p.x)-r*.45, abs(p.y+r*1.2)-r*.6);
    float dd = min(min(head, sh), neck);
    if (h.w == 1.) { dd = min(dd, max(abs(p.x)-r*1.08, abs(p.y-r*.5)-r*.06)); dd = min(dd, length((p-vec2(0.,r*.7))/vec2(1.,.75))-r*.72); } // bowler hat
    else if (h.w == 2.) { dd = min(dd, length(p-vec2(-r*.15,r*1.05)) - r*.34); } // bun
    else if (h.w == 3.) { dd = min(dd, length((p-vec2(0.,r*.55))/vec2(1.12,.62))-r*.86); dd = min(dd, max(abs(p.x-r*.75)-r*.5, abs(p.y-r*.38)-r*.06)); } // flat cap
    d = min(d, dd);
  }
  return d;
}

void main(){
  vec2 fc = gl_FragCoord.xy;
  vec2 q = (fc - .5*uRes)/uRes.y;
  float A = uRes.x/uRes.y;
  float t = uTime;
  vec3 col = vec3(0.);
  // ---------------- the sheet
  vec2 w = q/uView.x + uView.yz;
  vec2 c = uImg.xy, hs = uImg.zw;
  float sx = hs.x*1.1 + .02, sTop = c.y + hs.y + .06, sBot = c.y - hs.y - .19;
  // hanging cloth: folds from the rings at the top + soft diagonal creases
  float ring = .09;
  float fx = w.x/ring;
  float hang = clamp((sTop - w.y)/(sTop - sBot), 0., 1.);
  float fold = .3*sin(fx*6.2832)*exp(-hang*8.)  // scallops under the rings
             + .35*sin(w.x*23. + sin(w.y*3.1)*1.7)*(.4+.6*hang)
             + .22*sin(w.x*41. - w.y*9. + 1.3)*(.3+hang)
             + .3*vn(w*vec2(9.,2.5))*hang;
  vec2 e = vec2(.002,0.);
  float f1 = .3*sin((w.x+e.x)/ring*6.2832)*exp(-hang*8.) + .35*sin((w.x+e.x)*23. + sin(w.y*3.1)*1.7)*(.4+.6*hang) + .22*sin((w.x+e.x)*41. - w.y*9. + 1.3)*(.3+hang) + .3*vn((w+e)*vec2(9.,2.5))*hang;
  float f2 = .3*sin(fx*6.2832)*exp(-hang*8.) + .35*sin(w.x*23. + sin((w.y+e.x)*3.1)*1.7)*(.4+.6*hang) + .22*sin(w.x*41. - (w.y+e.x)*9. + 1.3)*(.3+hang) + .3*vn((w+e.yx)*vec2(9.,2.5))*hang;
  vec2 grad = vec2(f1-fold, f2-fold)/e.x;
  float topEdge = sTop - .012*(1.-cos(fx*6.2832))*.5;
  float hem = sBot + .006*sin(w.x*17.) + .004*sin(w.x*41.);
  float inSheet = smoothstep(sx, sx-.004, abs(w.x)) * smoothstep(topEdge, topEdge-.003, w.y) * smoothstep(hem-.003, hem+.002, w.y);
  float shadeCloth = clamp(1. + dot(grad, vec2(-.6,.3))*.0045, .75, 1.2);
  vec2 disp = grad*.00011;
  // projected image (where the lantern's light lands on the cloth)
  vec2 wi = w + disp;
  vec2 uv = vec2((wi.x - c.x)/(2.*hs.x) + .5, .5 - (wi.y - c.y)/(2.*hs.y));
  float r = length((uv-.5)*vec2(1., 1./max(.5,uAspT)))*2.;
  float bias = -.25 + r*r*.9 + log2(max(1., uView.x))*.9;
  float fr = .0035 + r*r*.006;
  vec2 shiftA = vec2(uPush*1.12, 0.), shiftB = vec2((uPush - sign(uPush))*1.12, 0.);
  vec3 imgA = glass(uA, uSA, uSlipA, uPiv.xy, uShA, uShT.x, uMode.x, uv + shiftA, bias, fr);
  vec2 mis = (1.-uDiss)*vec2(.006, -.004)*step(.001, uDiss);
  vec3 imgB = glass(uB, uSB, uSlipB, uPiv.zw, uShB, uShT.y, uMode.y, uv + shiftB + mis, bias, fr);
  float dA = uPush != 0. ? 1. : 1. - uDiss, dB = uPush != 0. ? 1. : uDiss;
  vec3 light = imgA*dA*uLamp + imgB*dB*uLampB;
  // oil-lamp hot spot, warm tint, gentle fall-off
  float hot = mix(.7, 1.18, exp(-r*r*1.5));
  float lum = dot(light, vec3(.3,.55,.15));
  light = max(vec3(0.), mix(vec3(lum), light, 1.22));
  light = (light - .5*lum)*1.06 + .5*lum*1.0;
  light *= hot*vec3(1.04, 1., .9);
  // dust specks and a hair caught in the gate (projected, out of focus)
  vec2 gp = uv*vec2(1.,uAspT);
  float hair = abs(gp.y - .93*uAspT - .02*sin(gp.x*40. + 2.) - .01*sin(gp.x*97.)) ;
  hair = (1.-smoothstep(.0008, .0026, hair))*smoothstep(.1,.12,gp.x)*smoothstep(.26,.22,gp.x);
  light *= 1. - hair*.4;
  for (int i=0;i<5;i++){ vec2 sp = vec2(h21(vec2(float(i),3.)), h21(vec2(7.,float(i))))*vec2(1.,uAspT); sp += .002*vec2(sin(t*3.+float(i)), cos(t*2.3+float(i)))*step(.5, h21(vec2(floor(t*6.), float(i)))); light *= 1. - .35*(1.-smoothstep(.0015,.006,length(gp-sp))); }
  // cloth: weave visible when close, faint ambient spill everywhere on the sheet
  float weave = .96 + .04*sin(w.x*900.)*sin(w.y*900.)*clamp((uView.x-1.6)*.6,0.,1.);
  float lightSum = (uLamp+uLampB)*.5;
  vec3 glow = textureLod(uA, vec2(.5), 9.).rgb*(1.-uDiss) + textureLod(uB, vec2(.5), 9.).rgb*uDiss;
  float dRect = length(max(abs(w - c) - hs*.92, 0.));
  vec3 spill = (vec3(.05,.042,.034) + glow*vec3(.16,.14,.1)*exp(-dRect*8.))*lightSum*uOn;
  vec3 sheet = (light*1.05 + spill)*shadeCloth*weave;
  // the room: dark planks, the curtain pole with rings
  vec3 room = vec3(.018,.013,.011)*(.7+.3*vn(vec2(w.x*40., w.y*2.)));
  room += glow*vec3(.05,.04,.03)*exp(-length(max(abs(w-c)-hs,0.))*4.)*lightSum*uOn;
  float pole = smoothstep(.009, .006, abs(w.y - sTop - .012)) * step(abs(w.x), sx + .06);
  room = mix(room, vec3(.05,.035,.025)*(1.+glow*.4)*lightSum, pole);
  float rings = smoothstep(.007,.004, length(vec2(mod(w.x+ring*.5, ring)-ring*.5, w.y - sTop - .004))) * step(abs(w.x), sx);
  room += vec3(.12,.09,.05)*rings*lightSum;
  col = mix(room, sheet, inSheet);
  col += vec3(.05,.035,.022)*smoothstep(-.1,-.5,q.y)*lightSum*uOn*(.6+glow.g);
  // ---------------- beam in the dusty air (projector behind and above us)
  vec2 qc = (q/uView.x + uView.yz);
  vec2 pv = vec2(c.x, c.y - hs.y*2.6);
  float u = (c.y - pv.y)/max(1e-3, qc.y - pv.y);
  float xb = pv.x + (qc.x - pv.x)*u;
  float inBeam = (qc.y > c.y) ? smoothstep(hs.x*1.05, hs.x*.75, abs(xb - c.x)) : 0.;
  inBeam *= smoothstep(.0, .05, length(max(abs(qc - c) - hs, 0.)));
  float beyond = clamp((qc.y - (c.y + hs.y))*2.2, 0., 1.) + clamp((abs(qc.x - c.x) - hs.x)*2., 0., 1.);
  float ang = atan(qc.x - pv.x, qc.y - pv.y);
  float rays = .55 + .45*vn(vec2(ang*60., t*.15)) ;
  vec3 beam = vec3(1., .86, .62)*inBeam*.11*rays*(.3+beyond)*lightSum*uOn;
  // dust motes drifting through the beam
  vec2 g = q*22.; vec2 gi = floor(g); float mote = 0.;
  for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++){
    vec2 cell = gi + vec2(i,j); float hh = h21(cell);
    vec2 mp = cell + .5 + .45*vec2(sin(t*.21*(.5+hh) + hh*30.), cos(t*.17*(.5+hh) + hh*17.));
    float dd = length(g - mp);
    mote += (1.-smoothstep(.0, .018+hh*.02, dd))*step(.72, hh)*(.5+.5*sin(t*2.+hh*40.));
  }
  beam += vec3(1.,.9,.7)*mote*inBeam*.55*lightSum*uOn;
  col += beam;
  // ---------------- the audience
  float rim; vec2 hq = q - vec2(0., -(uView.x-1.)*.25);
  float hd = heads(hq, rim);
  float sil = 1. - smoothstep(0., .003, hd);
  float edge = (1.-smoothstep(.0, .01, abs(hd))) ;
  vec3 headCol = vec3(.006,.005,.006) + vec3(.3,.22,.14)*edge*smoothstep(-.02,.02, hq.y+.5-.0)*.0;
  // rim light from the bright sheet catches the top of heads and shoulders
  float hd2 = heads(hq + vec2(0., .006), rim);
  float rl = clamp((hd2 - hd)*170. - .2, 0., 1.)*sil*(1.-smoothstep(.0,.0028,-hd));
  headCol += vec3(.62,.46,.28)*rl*.28*lightSum*uOn*(.5+glow.g);
  col = mix(col, headCol, sil);
  // ---------------- looking back: the lantern on its table, its lens burning
  if (uLook > .001) {
    // looking back: the magic lantern on its table at the back of the hall, lens blazing at us
    vec2 lq = q*1.15 - vec2(0., -.02);
    float L = uLamp;
    vec3 back = vec3(.016,.011,.009)*(.8+.4*vn(vec2(lq.x*28., lq.y*1.5)));           // back wall planks
    back += vec3(.06,.04,.025)*exp(-length(lq - vec2(0.,.05))*3.5)*L;                  // warm glow on the wall
    // table
    float tableTop = -.2;
    if (lq.y < tableTop) { back = vec3(.03,.018,.01)*(.7+.6*vn(vec2(lq.x*3., lq.y*90.))); back += vec3(.25,.15,.07)*smoothstep(.012,.0,tableTop - lq.y)*L*.6; back *= .6 + .4*smoothstep(-.6,-.2,lq.y); }
    // body: mahogany box with brass bands
    vec2 bp = lq - vec2(0., -.06);
    float body = length(max(abs(bp) - vec2(.17,.125), 0.)) - .02;
    if (body < 0.) {
      vec3 wood = vec3(.16,.07,.035)*(.75+.5*vn(vec2(bp.x*6., bp.y*70.)));
      wood *= .55 + .9*smoothstep(-.14,.15, bp.y)*(.6+.4*smoothstep(.2,-.1,abs(bp.x)));
      float band = smoothstep(.006,.003, abs(abs(bp.y)-.105));
      wood = mix(wood, vec3(.55,.38,.14)*(.6+.6*smoothstep(-.1,.12,bp.y)), band);
      // pierced vents glowing on the side panels
      vec2 vp = vec2(mod(bp.x+.0125, .025)-.0125, bp.y - .07);
      float vent = step(.11, abs(bp.x))*step(abs(bp.x), .16)*(1.-smoothstep(.004,.006, length(vp)));
      wood += vec3(1.,.55,.2)*vent*L*.9;
      back = mix(back, wood, 1.-smoothstep(-.003,.0,body));
    }
    back = mix(back, vec3(.0), smoothstep(.006,.0,abs(body))*.6);
    // chimney with its cap
    vec2 cp = lq - vec2(.0, .17);
    float chim = max(abs(cp.x)-.035, abs(cp.y)-.095);
    float cap = max(abs(cp.x)-.06, abs(cp.y-.1)-.012);
    float ch = min(chim, cap);
    if (ch < 0.) { vec3 m = vec3(.09,.06,.04)*(.6+.8*smoothstep(.04,-.03,cp.x)); m += vec3(.5,.3,.1)*smoothstep(.0,-.004,cap)*.4; back = m; }
    vec2 hp = vec2(cp.x, mod(cp.y+.01,.02)-.01);
    back += vec3(1.,.6,.25)*(1.-smoothstep(.003,.005,length(hp)))*step(abs(cp.y-.03),.05)*step(ch, 0.)*L;
    // the slide carrier poking out at the side, glass glowing with the current slide's colour
    vec2 sp = lq - vec2(-.2, -.05);
    float carrier = max(abs(sp.x)-.06, abs(sp.y)-.055);
    if (carrier < 0.) back = mix(vec3(.12,.07,.035), glow*1.2*L, smoothstep(.0,-.012,carrier));
    // brass lens tube coming straight at us
    vec2 lp = lq - vec2(.0, -.05);
    float dl = length(lp);
    float tube = dl - .1;
    if (tube < 0.) {
      vec3 brass = vec3(.62,.44,.18)*(.45 + .8*smoothstep(-.1,.08, lp.y + lp.x*.4));
      brass *= .8 + .25*sin(dl*260.);
      back = brass;
      back = mix(back, vec3(.2,.12,.05), smoothstep(.074,.07,dl));
    }
    float lens = 1. - smoothstep(.058,.064,dl);
    back = mix(back, vec3(1.,.93,.75)*1.6*L, lens);
    back += vec3(1.,.86,.6)*(exp(-dl*7.)*.45 + exp(-dl*2.5)*.12)*L;
    // the beam comes towards us: soft radiating shafts and dust
    float an = atan(lp.x, lp.y);
    back += vec3(1.,.84,.58)*.14*pow(vn(vec2(an*11., t*.25)), 2.)*exp(-dl*1.6)*L*smoothstep(.06,.2,dl);
    back += vec3(1.,.9,.7)*mote*.5*exp(-dl*1.5);
    col = mix(col, back, uLook);
  }
  // film of the eye: soft vignette, warm low-light grain to avoid banding
  col *= 1. - .35*smoothstep(.45, 1.1, length(q*vec2(1./max(A,.6), 1.)));
  col = col/(1.+col*.18);
  col = pow(col, vec3(.96));
  col += (h21(fc + fract(t)*100.)-.5)/255.;
  o = vec4(col, 1.);
}`;

export class Projector {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2');
    this.gl = gl;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    this.pr = pr; gl.useProgram(pr);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.u = {};
    for (const n of ['uRes', 'uTime', 'uLamp', 'uLampB', 'uOn', 'uA', 'uB', 'uSA', 'uSB', 'uImg', 'uView', 'uPush', 'uDiss', 'uAspT', 'uShA', 'uShB', 'uShT', 'uSlipA', 'uSlipB', 'uPiv', 'uMode', 'uChromo', 'uLook']) this.u[n] = gl.getUniformLocation(pr, n);
    gl.uniform1i(this.u.uA, 0); gl.uniform1i(this.u.uB, 1); gl.uniform1i(this.u.uSA, 2); gl.uniform1i(this.u.uSB, 3);
    // 1x1 transparent placeholder
    this.blank = this.texture(null);
  }
  texture(src, premul = false) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premul);
    if (src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    return t;
  }
  drop(t) { if (t && t !== this.blank) this.gl.deleteTexture(t); }
  draw(s) {
    const gl = this.gl, u = this.u;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform2f(u.uRes, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform1f(u.uTime, s.time); gl.uniform1f(u.uLamp, s.lamp); gl.uniform1f(u.uLampB, s.lampB); gl.uniform1f(u.uOn, s.on);
    gl.uniform4f(u.uImg, ...s.img); gl.uniform3f(u.uView, s.zoom, s.panX, s.panY);
    gl.uniform1f(u.uPush, s.push); gl.uniform1f(u.uDiss, s.diss); gl.uniform1f(u.uAspT, s.aspT);
    gl.uniform4f(u.uShA, ...s.shA); gl.uniform4f(u.uShB, ...s.shB); gl.uniform2f(u.uShT, s.shTA, s.shTB);
    gl.uniform4f(u.uSlipA, ...s.slipA); gl.uniform4f(u.uSlipB, ...s.slipB); gl.uniform4f(u.uPiv, ...s.piv);
    gl.uniform2f(u.uMode, s.modeA, s.modeB); gl.uniform1f(u.uChromo, s.chromo); gl.uniform1f(u.uLook, s.look);
    const bind = (unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t || this.blank); };
    bind(0, s.texA); bind(1, s.texB); bind(2, s.slipTexA); bind(3, s.slipTexB);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
