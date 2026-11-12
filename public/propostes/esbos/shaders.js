// Esbós — the four passes of the drawing, in the order a hand would work:
//   1. GEOMETRY  what is there (G-buffer): flat wash colour, normal, land-cover id, object-space pencil
//   2. LINES     where a pencil would draw a contour (depth, normal and land-cover discontinuities)
//   3. PAGE      the page itself: paper, sky, watercolour wash, graphite, frame
// Everything is RGBA8; no float targets.

const HASH = /* glsl */ `
float hash11(float x){ return fract(sin(x*127.1+311.7)*43758.5453123); }
float hash21(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); p3 += dot(p3, p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
`;

export const GEOM_VS = /* glsl */ `#version 300 es
layout(location=0) in vec4 aPos;      // xyz in km, w = elevation in metres
uniform mat4 uViewProj;
out vec3 vPos;
out float vH;
void main(){
  vPos = aPos.xyz; vH = aPos.w;
  gl_Position = uViewProj * vec4(aPos.xyz, 1.);
}`;

export const GEOM_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec3 vPos;
in float vH;
layout(location=0) out vec4 oWash;    // rgb = the transparent colour laid on the paper (white = bare paper), a = 1 where there is land
layout(location=1) out vec4 oInfo;    // r,g = normal x,z · b = land-cover id · a = pencil anchored to the ground (hatching, tree marks)

uniform sampler2D uRelief, uCover, uAigua, uNoise, uHatch;
uniform vec3 uSun;        // towards the sun
uniform vec3 uCam;
uniform vec2 uSize;       // km
uniform vec4 uScale;      // x = km per device pixel at the target · y = field subdivision levels · z = camera distance · w = device px per css px
uniform vec2 uOctHatch;   // x = hatch tile size in km (power of two) · y = blend towards the next octave
uniform vec2 uOctTree;
uniform vec2 uOctHouse;
uniform vec2 uBias;       // mip bias: x = land cover (generalise when far) · y = relief
${HASH}

const vec3 M_FRESH = vec3(.66,.86,.47);   // fresh valley green
const vec3 M_SUN   = vec3(.83,.91,.50);   // sunny yellow-green
const vec3 M_ALP   = vec3(.90,.91,.64);   // high pasture, drier
const vec3 FIR     = vec3(.40,.66,.50);   // deep blue-green
const vec3 FIR_LIT = vec3(.62,.80,.46);
const vec3 FIR_DK  = vec3(.27,.52,.46);
const vec3 ROCK    = vec3(.83,.80,.90);   // pale lilac-grey
const vec3 ROCK_W  = vec3(.93,.87,.80);
const vec3 SNOW_SH = vec3(.76,.84,.97);
const vec3 WATER   = vec3(.40,.66,.93);
const vec3 EARTH   = vec3(.88,.75,.57);
const vec3 SHADE   = vec3(.58,.65,.90);   // blue-violet, multiplied
const vec3 DEEP    = vec3(.74,.74,.93);
const vec3 HAZE    = vec3(.80,.87,.97);

vec3 nrm(vec2 e){ vec2 v = e*2.-1.; return vec3(v.x, sqrt(max(0.02, 1.-dot(v,v))), v.y); }

// Tonal art map lookup: 't' in 0..1 picks how many strokes are down.
float tam(vec2 uv, float t){
  vec4 h = texture(uHatch, uv);
  t = clamp(t, 0., 1.)*4.;
  return max(max(h.r*clamp(t,0.,1.), h.g*clamp(t-1.,0.,1.)), max(h.b*clamp(t-2.,0.,1.), h.a*clamp(t-3.,0.,1.)));
}
// Hatching whose strokes run down the slope ('dir'), from three fixed stroke directions so the pattern stays put on the ground.
float hatch(vec2 p, vec2 dir, float t){
  float acc = 0.;
  for(int k=0;k<3;k++){
    float th = 0.35 + float(k)*1.0472;
    vec2 a = vec2(cos(th), sin(th));
    float c = dot(dir, a);
    float w = clamp((2.*c*c-1.)*1.6 + .35, 0., 1.);
    vec2 q = vec2(dot(p,a), dot(p, vec2(-a.y,a.x)));
    float h0 = tam(q/uOctHatch.x + float(k)*.37, t*w);
    float h1 = tam(q/(uOctHatch.x*2.) + float(k)*.37 + .5, t*w);
    acc = max(acc, mix(h0, h1, uOctHatch.y));
  }
  return acc;
}

// Tree crowns seen from above: x = sunny dab, y = shadow crescent, z = pencil arc on the shadow side.
vec3 crowns(vec2 p, vec2 L){
  vec2 ip = floor(p), fp = fract(p);
  float best = 9.; vec2 br = vec2(0.); float bid = 0.;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
    vec2 g = vec2(float(i), float(j));
    vec2 o = .15 + .7*hash22(ip+g);
    vec2 r = fp - g - o;
    float d = dot(r,r);
    if(d < best){ best = d; br = r; bid = hash21(ip+g+7.7); }
  }
  float d = sqrt(best), rad = .34 + .14*bid;
  float side = dot(br/max(d,1e-4), L);
  float dab = 1.-smoothstep(.13,.20, length(br - L*rad*.42));
  float cres = smoothstep(rad*.35, rad*.8, d) * smoothstep(.1,-.5, side) * (1.-smoothstep(rad, rad+.06, d));
  float arc = (1.-smoothstep(.035,.075, abs(d-rad))) * smoothstep(.25,-.3, side) * step(.25, bid);
  return vec3(dab, cres, arc);
}

// Little houses: x = roof, y = hash of the house, z = the pale wall that faces the viewer.
vec3 houses(vec2 p, float dens, vec2 toCam){
  vec2 ip = floor(p), fp = fract(p) - .5;
  float h = hash21(ip+3.1);
  if(hash21(ip+5.7) > dens) return vec3(0., h, 0.);
  float ang = (h > .5 ? 1.5708 : 0.) + .5;
  float ca = cos(ang), sa = sin(ang);
  vec2 hs = vec2(.26 + .08*hash21(ip+9.3), .17 + .05*h);
  vec2 c = fp + (hash22(ip)-.5)*.12 - toCam*.07;
  vec2 r = vec2(ca*c.x + sa*c.y, -sa*c.x + ca*c.y);
  vec2 q = abs(r) - hs;
  float roof = step(max(q.x,q.y), 0.);
  vec2 c2 = c - toCam*.17;                                  // the same footprint, slid towards the viewer
  vec2 r2 = vec2(ca*c2.x + sa*c2.y, -sa*c2.x + ca*c2.y);
  vec2 q2 = abs(r2) - hs;
  float wall = step(max(q2.x,q2.y), 0.) * (1.-roof);
  return vec3(roof, h, wall);
}

vec3 fieldColour(float id, float ripe){
  float r = hash11(id*3.17+.4) - ripe*.45;
  float v = hash11(id*5.3+1.9);
  vec3 c = r < .16 ? vec3(.95,.84,.50)            // ripe wheat
         : r < .30 ? vec3(.96,.91,.66)            // straw
         : r < .40 ? vec3(.90,.76,.58)            // turned earth
         : r < .66 ? vec3(.74,.87,.44)            // sunny green
         : r < .88 ? vec3(.58,.80,.42)            // fresh green
         :           vec3(.45,.70,.44);           // lucerne, deeper
  return c * (.96 + .08*v);
}

void main(){
  vec2 uv = vPos.xz/uSize + .5;
  vec4 rel = texture(uRelief, uv, uBias.y);
  vec4 relB = texture(uRelief, uv, uBias.y + 2.6);
  vec4 cov = texture(uCover, uv, uBias.x);
  vec4 aig = texture(uAigua, uv);
  vec4 nLo = texture(uNoise, vPos.xz*.043);
  vec4 nMd = texture(uNoise, vPos.xz*.23 + .37);

  float sd = (rel.a - .5)*40.;
  if(sd < -2.55 + (nMd.r-.5)*1.3 + (nMd.a-.5)*.9) discard;
  bool wall = sd < 0.;

  vec3 n = nrm(rel.rg), nb = nrm(relB.rg);
  vec2 L2 = normalize(uSun.xz);
  float lamB = dot(nb, uSun), lamF = dot(n, uSun);
  float lam = mix(lamB, lamF, .32) + (nMd.g-.5)*.05;
  float shade = 1.-smoothstep(.40,.48, lam);
  float deep = 1.-smoothstep(.08,.17, lam);
  float h = vH + (nLo.r-.5)*280. + (nMd.b-.5)*120.;
  float steep = sqrt(max(0., 1.-n.y*n.y))/max(n.y, .05);
  float ridge = (rel.b-.5)*2.;
  float northness = -nb.z;
  vec2 fall = length(nb.xz) > .02 ? normalize(nb.xz) : vec2(.7,.7);
  float kmpx = uScale.x;
  float dcam = distance(vPos, uCam);
  // km of level ground under this pixel along the line of sight (where it is most stretched) — from the camera geometry, so it is smooth
  float foot = dcam*dcam*(uScale.x/uScale.z)/max(uCam.y - vPos.y, .06*dcam);

  // ---- meadow, the default ground
  float cls = 2., sub = 0., a = 1., tone = .8, pencil = 0.;
  float mt = h < 1500. ? 0. : (h < 2060. ? 1. : 2.);
  if(nLo.b > .62 && mt < 1.5) mt = 1. - mt;
  vec3 col = mt < .5 ? M_FRESH : (mt < 1.5 ? M_SUN : M_ALP);
  sub = mt;

  // grass ticks and flowers, only where nothing else will be drawn
  float tick = 0.; vec4 flower = vec4(0.);
  {
    vec2 gp = vPos.xz/(uOctTree.x*.5), gi = floor(gp), gf = fract(gp) - .5;
    float gh = hash21(gi + 1.3);
    vec2 jit = (hash22(gi + 4.1) - .5)*.5;
    vec2 q = gf - jit;
    // two short strokes, like a quick 'v'
    float st = min(abs(q.x - q.y*.45 - .06) , abs(q.x + q.y*.45 + .06)) ;
    tick = (1.-smoothstep(.03,.07, st)) * step(abs(q.y), .13) * step(gh, .16) * (1.-uOctTree.y);
    float fd = length(q*vec2(1.,1.15));
    float fl = (1.-smoothstep(.07,.11, fd)) * step(.86, gh) * (1.-uOctTree.y);
    float fh = hash21(gi + 8.8);
    flower = vec4(fh < .45 ? vec3(1.) : (fh < .75 ? vec3(1.,.93,.45) : vec3(.98,.72,.80)), fl);
  }

  // ---- patchwork of fields on the plain: a grid split again and again, one more time per zoom step
  bool plain = cov.g + (nMd.r-.5)*.14 > .5;
  if(plain){
    const float T = 3.4;
    float cs = cos(.42), sn = sin(.42);
    vec2 q = vec2(cs*vPos.x + sn*vPos.z, -sn*vPos.x + cs*vPos.z) + (nLo.rg-.5)*2.6 + (nMd.gb-.5)*.22;
    vec2 cell = floor(q/T), lo = cell*T, hi = lo + T;
    float id = hash21(cell), idC = id;
    vec2 loC = lo, hiC = hi;
    // how many times to split: the smallest patch stays ~15 css px wide wherever it is, so far-off and
    // foreshortened fields merge into bigger ones instead of crowding into a scribble
    float lv = clamp(2.*log2(3.4/(15.*uScale.w*max(foot, 1e-5))), 0., 8.999);
    lv = min(lv, uScale.y + 1.5);
    int full = int(floor(lv));
    float fade = fract(lv);                 // the last split is drawn in gradually
    for(int i=0;i<10;i++){
      if(i > full) break;
      if(i == full){ idC = id; loC = lo; hiC = hi; }
      vec2 size = hi - lo;
      bool ax = size.x > size.y*(.75 + .5*hash11(id+.31));
      float t = mix(.34,.66, hash11(id*1.73 + float(i)));
      if(ax){ float s = mix(lo.x,hi.x,t); if(q.x < s){ hi.x = s; id = hash11(id+.113); } else { lo.x = s; id = hash11(id+.571); } }
      else  { float s = mix(lo.y,hi.y,t); if(q.y < s){ hi.y = s; id = hash11(id+.113); } else { lo.y = s; id = hash11(id+.571); } }
    }
    // each patch takes its colour from what the orthophoto shows at its centre (ripe or green)
    vec2 ctr = (lo+hi)*.5, ctrC = (loC+hiC)*.5;
    float ripe = textureLod(uAigua, vec2(cs*ctr.x - sn*ctr.y, sn*ctr.x + cs*ctr.y)/uSize + .5, 1.).b;
    float ripeC = textureLod(uAigua, vec2(cs*ctrC.x - sn*ctrC.y, sn*ctrC.x + cs*ctrC.y)/uSize + .5, 1.).b;
    col = mix(fieldColour(idC, ripeC), fieldColour(id, ripe), fade);
    // the id slides from the parent patch's to the patch's own as the split fades in, so the border is drawn in gradually
    cls = 3.; sub = floor(mix(floor(hash11(idC*9.1)*15.99), floor(hash11(id*9.1)*15.99), fade) + .5);
    tone = .22;
    // furrows in some of them
    vec2 sz = hi - lo, szC = hiC - loC;
    float spF = min(sz.x,sz.y)/5., spC = min(szC.x,szC.y)/5.;
    float cF = (sz.x > sz.y ? q.y : q.x)/spF, cC = (szC.x > szC.y ? q.y : q.x)/spC;
    float fF = (1.-smoothstep(.0,1.2, abs(fract(cF)-.5)*spF/foot)) * (1.-smoothstep(.22,.45, foot/spF)) * step(.62, hash11(id*4.4));
    float fC = (1.-smoothstep(.0,1.2, abs(fract(cC)-.5)*spC/foot)) * (1.-smoothstep(.22,.45, foot/spC)) * step(.62, hash11(idC*4.4));
    pencil = max(pencil, mix(fC, fF, fade)*.22);
  }

  // ---- fir forest
  bool rock = (h > 2340. || steep > 1.9 + (nMd.a-.5)*.5) ;
  if(cov.r + (nMd.g-.5)*.22 > (plain ? .78 : .47) && h < 2390. && !rock){
    vec3 c0 = crowns(vPos.xz/uOctTree.x, L2);
    vec3 c1 = crowns(vPos.xz/(uOctTree.x*2.) + 3.3, L2);
    vec3 cr = mix(c0, c1, uOctTree.y);
    col = mix(FIR, FIR_LIT, clamp(cr.x*(1.-shade*.7)*.85 + smoothstep(.55,.85,lam)*.35, 0., 1.));
    col = mix(col, FIR_DK, cr.y*.5);
    pencil = max(pencil, cr.z*.7);
    cls = 4.; sub = 0.; tone = .68;
  }

  // ---- rock and snow
  if(rock){
    col = mix(ROCK, ROCK_W, smoothstep(.45,.65,nLo.g));
    cls = 5.; sub = 0.; tone = 1.;
    if(h > 2660. - northness*170.){ cls = 6.; col = mix(vec3(1.), SNOW_SH, shade); a = shade; tone = .30; }
  }

  // ---- water
  float wpx = max(.4, 1.25*kmpx/.0564);
  float riv = smoothstep(.9 - wpx*.1 - .02, .9 - wpx*.1 + .02, aig.r);
  if(cls < 5.) col = mix(col, WATER, riv*.9);
  if(aig.g > .5){ col = WATER; cls = 8.; sub = 0.; tone = .1; a = 1.; pencil = 0.; }

  // ---- villages: red-brown roofs on pale ground
  if(cov.b + (nMd.r-.5)*.16 + (nMd.a-.5)*.14 > .5 && cls != 8.){
    float dens = .34 + .56*smoothstep(.5,.78,cov.b);
    vec2 toCam = normalize(uCam.xz - vPos.xz);
    vec3 h0 = houses(vPos.xz/uOctHouse.x, dens, toCam), h1 = houses(vPos.xz/(uOctHouse.x*2.) + 1.7, dens, toCam);
    vec3 hh = uOctHouse.y < .5 ? h0 : h1;
    float roof = mix(h0.x, h1.x, smoothstep(.35,.65,uOctHouse.y));
    float wallK = mix(h0.z, h1.z, smoothstep(.35,.65,uOctHouse.y));
    vec3 rc = mix(vec3(.92,.60,.45), vec3(.84,.50,.42), hh.y);
    col = mix(col, vec3(.97,.91,.78), .42);
    col = mix(col, vec3(1.,.985,.95), wallK);
    col = mix(col, rc, roof);
    cls = 7.; sub = hh.x + hh.z > .5 ? 1. + floor(hh.y*13.99) : 0.; tone = .15; pencil *= .3;
  }

  if(cls == 2.){ pencil = max(pencil, tick*.42*(1.-shade*.5)); col = mix(col, flower.rgb, flower.a); }

  // ---- light
  float crest = smoothstep(.26,.50, ridge) * smoothstep(.60,.80, lamF);
  if(cls == 2. || cls == 5.) a *= 1. - .92*crest;
  if(cls == 4.) a *= 1. - .5*crest;
  if(cls != 6.){
    float sk = cls == 4. ? .62 : .88;
    col *= mix(vec3(1.), SHADE, shade*sk);
    col *= mix(vec3(1.), DEEP, deep*.6*sk);
    col = mix(col, col*vec3(1.04,1.01,.90), smoothstep(.62,.85,lam)*.6);
  }

  if(cls == 2. || cls == 4. || cls == 5.) sub += 4.*step(.5, shade);     // the edge of the shadow is a line too
  vec3 nOut = n;
  float haze = smoothstep(.9, 1.7, dcam/uScale.z);

  // ---- the earth edge of the island
  if(wall){
    float e = 1.2/960.;
    vec2 g = vec2(textureLod(uRelief, uv+vec2(e,0.), 0.).a - textureLod(uRelief, uv-vec2(e,0.), 0.).a,
                  textureLod(uRelief, uv+vec2(0.,e*960./816.), 0.).a - textureLod(uRelief, uv-vec2(0.,e*960./816.), 0.).a);
    vec2 outw = length(g) > 1e-4 ? -normalize(g) : vec2(0.,1.);
    nOut = normalize(vec3(outw.x, .25, outw.y));
    float lit = dot(nOut, uSun);
    float depth = clamp(-sd/2.6, 0., 1.);
    col = EARTH * mix(vec3(1.), SHADE, (1.-smoothstep(.1,.5,lit))*.75);
    a = 1.-smoothstep(.25,.95, depth + (nMd.b-.5)*.5);
    cls = 1.; sub = 0.;
    fall = outw; tone = mix(.55, .25, smoothstep(.1,.5,lit)) * (1.-smoothstep(.5,1.,depth)*.6);
    shade = 1.; pencil = 0.;
  }

  // ---- hatching, light: where the ground turns from the sun, heavier on rock
  float t = tone * (shade*.72 + deep*.38 + (cls == 5. ? .14 : 0.)) * (1.-haze*.5);
  pencil = max(pencil*(1.-haze*.6), hatch(vPos.xz, fall, t)*.9);

  col = mix(col, HAZE, haze*.38);
  oWash = vec4(mix(vec3(1.), col, clamp(a,0.,1.)), 1.);
  oInfo = vec4(nOut.x*.5+.5, nOut.z*.5+.5, (cls*16. + sub)/255., pencil);
}`;

export const QUAD_VS = /* glsl */ `#version 300 es
out vec2 vUv;
void main(){
  vec2 p = vec2(float((gl_VertexID<<1)&2), float(gl_VertexID&2));
  vUv = p;
  gl_Position = vec4(p*2.-1., 0., 1.);
}`;

// Where the pencil goes. r = contours (silhouettes, land-cover borders), g = creases, b = how far away (for lighter lines).
export const LINE_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
out vec4 o;
uniform sampler2D uInfo, uDepth;
uniform vec3 uDepthAB;   // a = f/(f-n), b = f·n/(f-n), camera distance
uniform float uThick;

const float E[9] = float[9](1., .95, 0., .40, .50, .30, .30, 0., .80);

// x = contour weight, y = soft line (the edge of a shadow)
vec2 edgeW(float ia, float ib){
  float ca = floor(ia/16.), cb = floor(ib/16.);
  if(ca != cb) return vec2(max(E[int(ca)], E[int(cb)]), 0.);
  float ds = abs(ia - ib);
  if(ca == 3.) return vec2(.5*clamp(ds/3., 0., 1.), 0.);
  if(ca == 7.) return vec2(ds > .5 ? .5 : 0., 0.);
  return vec2(0., ds > 3.5 ? .55 : 0.);
}
vec3 nrm(vec2 e){ vec2 v = e*2.-1.; return vec3(v.x, sqrt(max(0.02, 1.-dot(v,v))), v.y); }

void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 C = texelFetch(uInfo, p, 0);
  vec4 R = texelFetch(uInfo, p + ivec2(1,0), 0);
  vec4 D = texelFetch(uInfo, p + ivec2(0,-1), 0);
  float dC = texelFetch(uDepth, p, 0).r;
  float dL = texelFetch(uDepth, p + ivec2(-1,0), 0).r, dR = texelFetch(uDepth, p + ivec2(1,0), 0).r;
  float dU = texelFetch(uDepth, p + ivec2(0,1), 0).r, dD = texelFetch(uDepth, p + ivec2(0,-1), 0).r;

  // Depth: the buffer value is linear in screen space on any flat surface, so its second difference is
  // zero on slopes however oblique, and jumps only where one hill passes in front of another.
  float w = max(uDepthAB.x - dC, 1e-6);
  float lap = max(abs(dL + dR - 2.*dC), abs(dU + dD - 2.*dC)) / w;
  float sil = smoothstep(.004, .012, lap);
  // the sky behind a crest
  float bg = step(.9999, max(max(dL,dR),max(dU,dD))) * step(dC, .9999);
  sil = max(sil, bg);

  float iC = floor(C.b*255.+.5), iR = floor(R.b*255.+.5), iD = floor(D.b*255.+.5);
  vec2 border = max(edgeW(iC,iR), edgeW(iC,iD));
  vec3 nC = nrm(C.rg), nR = nrm(R.rg), nD = nrm(D.rg);
  float bend = max(1.-dot(nC,nR), 1.-dot(nC,nD));
  if(uThick > .5){                       // on dense screens one texel is too thin a pencil: look both ways
    vec4 Lf = texelFetch(uInfo, p + ivec2(-1,0), 0), Uf = texelFetch(uInfo, p + ivec2(0,1), 0);
    float iL = floor(Lf.b*255.+.5), iU = floor(Uf.b*255.+.5);
    border = max(border, max(edgeW(iC,iL), edgeW(iC,iU))*.5);
    bend = max(bend, max(1.-dot(nC,nrm(Lf.rg)), 1.-dot(nC,nrm(Uf.rg)))*.5);
  }
  if(dC > .9999) border = vec2(0.);
  float crease = max(smoothstep(.03, .15, bend), border.y) * step(dC, .9999);

  float z = uDepthAB.y / w;
  float haze = smoothstep(.9, 1.8, z/uDepthAB.z);
  o = vec4(max(sil*.95, border.x), crease, haze, 1.);
}`;

// The page.
export const PAGE_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
out vec4 o;
uniform sampler2D uWash, uInfo, uLine, uPaper, uNoise;
uniform vec2 uRes;        // device px
uniform float uPx;        // device px per css px
uniform vec4 uSeed;       // xy: pencil tremor (re-seeded when the line boils) · zw: wash
uniform vec4 uFrame;      // left, bottom, right, top of the sketched frame, device px
uniform float uDebug;
uniform vec3 uSky;        // x = horizontal scroll · y = lower edge of the sky wash, device px from the bottom · z = top of the sky, device px
${HASH}

const vec3 PAPER  = vec3(.972,.948,.895);
const vec3 PENCIL = vec3(.33,.295,.28);
const vec3 SKY_HI = vec3(.46,.71,.96);
const vec3 SKY_LO = vec3(.89,.95,.985);
const vec3 CLOUD_SH = vec3(.80,.82,.94);

// Kubelka–Munk-flavoured darkening/lightening of a wash by pigment density (Bousseau et al.)
vec3 pigment(vec3 c, float d){ return clamp(c - (c - c*c)*(d-1.), 0., 1.); }

// Big cumulus as unions of discs with a flat base. Returns the multiplied sky colour; 'pencil' gets the outlines.
vec3 sky(vec2 fc, vec4 nA, vec4 nB, float tooth, out float pencil){
  float H = min(uRes.y, uRes.x*1.45);                     // the unit clouds are measured in
  vec2 s = vec2((fc.x - uRes.x*.5)/H + uSky.x, (fc.y - uSky.y)/H);
  s += (nA.rg-.5)*.010 + (nB.rg-.5)*.004;                 // the hand
  float room = max(.08, (uSky.z - uSky.y)/H);              // height of sky there is to fill
  float lw = 1.0*uPx/H;
  const float PERIOD = .47;
  float cell = floor(s.x/PERIOD);
  float d = 9., inner = 9., under = 0., baseLine = 9.;
  for(int k=-1;k<=1;k++){
    float ci = cell + float(k);
    float h1 = hash11(ci*1.31+.2), h2 = hash11(ci*2.71+.6), h3 = hash11(ci*.37+.9);
    float wd = min(.15 + h3*h3*.24, room*.62);              // a few big ones among smaller
    float cx = (ci + .5 + (h1-.5)*.5)*PERIOD;
    float by = room*(.16 + h2*.30);
    float m1 = 9., m2 = 9.;
    for(int j=0;j<9;j++){
      float fj = float(j), hj = hash11(ci*7.3 + fj*3.1), hk = hash11(ci*5.1 + fj*1.7);
      vec2 c; float r;
      if(j < 5){                                           // along the flat base
        float t = (fj-2.)/2.;
        r = wd*(.16 + .10*(1.-t*t))*(.8 + .4*hj);
        c = vec2(cx + t*wd*.58 + (hk-.5)*wd*.08, by + r*.42);
      } else if(j < 8){                                    // the shoulders
        float t = (fj-6.)*.9 + (hk-.5)*.5;
        r = wd*(.20 + .08*hj);
        c = vec2(cx + t*wd*.30, by + wd*(.30 + .10*hk));
      } else {                                             // the tower
        r = wd*(.19 + .07*hj);
        c = vec2(cx + (hk-.5)*wd*.34, by + wd*(.56 + .14*hj));
      }
      float dj = length(s-c) - r;
      if(dj < m1){ m2 = m1; m1 = dj; } else if(dj < m2){ m2 = dj; }
    }
    float base = by - s.y + (nB.r-.5)*.010;                // > 0 below the flat base
    float dc = max(m1, base);
    if(dc < d){
      d = dc;
      inner = max(m2, base + .008);
      under = (s.y - by)/(wd*.8);
      baseLine = max(abs(base), m1 + .015);
    }
  }
  // the wash: deep at the top, pale and streaky where it runs out
  float streak = (textureLod(uNoise, vec2(s.x*.55, s.y*5.) + .13, 0.).r - .5);
  float low = smoothstep(-.02, .09, s.y + streak*.11 + (nA.b-.5)*.05);
  float g = clamp(s.y/room*.95 + streak*.25, 0., 1.);
  vec3 blue = mix(SKY_LO, SKY_HI, pow(g, 1.15));
  float gap = smoothstep(-.004, .003, d + (nB.g-.5)*.006 - .002);        // paint stops short of (or runs over) the outline
  float pool = (1.-smoothstep(.0, .022, d))*.5;
  float dens = 1. + pool + (.5-tooth)*.22 + (nB.b-.5)*.30 + streak*1.1;
  vec3 wash = mix(vec3(1.), pigment(blue, dens), low*gap);
  // lilac underside inside the cloud
  float sh = (1.-smoothstep(.16,.46, under + (nB.a-.5)*.25)) * (1.-smoothstep(-.012,-.004, d));
  wash *= mix(vec3(1.), pigment(CLOUD_SH, 1. + (.5-tooth)*.6), sh*.9);
  // pencil: the scalloped outline, lighter along the base, and short hooks where one puff passes behind another
  float outline = 1.-smoothstep(lw*.5, lw*1.6, abs(d));
  float hooks = (1.-smoothstep(lw*.4, lw*1.4, abs(inner))) * smoothstep(-.045, -.008, d) * step(d, -lw) * smoothstep(.10, .22, under);
  float isBase = 1.-smoothstep(lw, lw*3., baseLine);
  pencil = max(outline*mix(1., .45, isBase), hooks*.6) * smoothstep(-.01,.03, s.y) ;
  return wash;
}

void main(){
  vec2 fc = gl_FragCoord.xy;
  vec2 texel = 1./uRes;
  vec2 uv = fc*texel;
  vec4 paper = texture(uPaper, fc/(512.*max(1., uPx/1.25)));
  float tooth = paper.r;
  vec4 nA = texture(uNoise, fc/(310.*uPx) + uSeed.zw);
  vec4 nB = texture(uNoise, fc/(88.*uPx) + uSeed.zw*1.7 + .31);
  vec4 tA = texture(uNoise, fc/(260.*uPx) + uSeed.xy);
  vec4 tB = texture(uNoise, fc/(70.*uPx) + uSeed.xy*1.3 + .57);

  // ---- the sketched frame: the drawing lives inside it, loosely
  float fd = min(min(fc.x - uFrame.x, uFrame.z - fc.x), min(fc.y - uFrame.y, uFrame.w - fc.y))/uPx;   // css px, > 0 inside
  float inWash = smoothstep(-5., 3., fd + (nB.r-.5)*13. + (nA.g-.5)*9.);
  float inPencil = smoothstep(-16., -1., fd + (nB.g-.5)*16.);

  // ---- watercolour
  // Two layers of paint that do not quite register: where two colours meet they either overlap (a darker seam)
  // or miss each other (a sliver of bare paper), changing along the boundary as a hand would.
  vec2 wuv = uv + ((nA.rg-.5)*5.0 + (nB.ba-.5)*2.2 + vec2(1.6,-1.2))*uPx*texel;
  vec2 off = vec2(.95,.65)*uPx*texel;
  vec4 ca = texture(uWash, wuv - off), cb = texture(uWash, wuv + off);
  vec2 r = 2.9*uPx*texel;
  vec4 c1 = texture(uWash, wuv + vec2(r.x, r.y*.4)), c2 = texture(uWash, wuv - vec2(r.x, r.y*.4));
  vec4 c3 = texture(uWash, wuv + vec2(-r.x*.4, r.y)), c4 = texture(uWash, wuv - vec2(-r.x*.4, r.y));
  vec4 bl = (c1+c2+c3+c4)*.25;
  float diff = length(ca.rgb - cb.rgb);
  float seamKind = smoothstep(.42,.58, nA.a*.6 + nB.r*.4);
  vec3 overlap = min(ca.rgb, cb.rgb);
  vec3 miss = mix((ca.rgb+cb.rgb)*.5, vec3(1.), smoothstep(.12,.45, diff)*.5);
  vec3 w = mix(miss, mix((ca.rgb+cb.rgb)*.5, overlap, .7), max(seamKind, .25));
  w = mix(w, bl.rgb, .22);
  float land = smoothstep(.34, .62, mix((ca.a+cb.a)*.5, bl.a, .5) + (tooth-.5)*.22);
  float wet = 1. - min(w.r, min(w.g, w.b));                 // how much paint is here at all
  float wetMin = 1. - max(max(min(c1.r,min(c1.g,c1.b)), min(c2.r,min(c2.g,c2.b))), max(min(c3.r,min(c3.g,c3.b)), min(c4.r,min(c4.g,c4.b))));
  float rim = smoothstep(.04,.22, wet - wetMin) * smoothstep(.10,.03, wetMin);   // paint pooling where a wash stops on bare paper
  float dens = 1. + rim*.55 + ((.5-tooth)*.42 + (.5-paper.a)*.20 + (nB.b-.5)*.30 + (nA.b-.5)*.34)*smoothstep(.0,.10,wet);
  w = pigment(w, dens);
  // dry-brush: on the peaks of the paper a light wash skips
  w = mix(w, vec3(1.), smoothstep(.66,.84, paper.a)*smoothstep(.55,.25, wet)*.5);

  float skyPencil = 0.;
  vec3 layer = vec3(1.);
  if(land < .995) layer = sky(fc, nA, nB, tooth, skyPencil);
  layer = mix(layer, w, land);
  layer = mix(vec3(1.), layer, inWash);

  vec3 col = PAPER * (1. + (tooth-.5)*.055 + (paper.g-.5)*.07 + (paper.b-.5)*.035);
  col *= layer;

  // ---- pencil: every line is looked for twice
  vec2 j1 = ((tA.rg-.5)*3.4 + (tB.rg-.5)*1.5)*uPx*texel;
  vec2 j2 = ((tA.ba-.5)*4.4 + (tB.ba-.5)*1.9 + vec2(-.9,.8))*uPx*texel;
  vec4 l1 = texture(uLine, uv + j1), l2 = texture(uLine, uv + j2);
  float p1 = .34 + .66*smoothstep(.30,.72, tA.b*.6 + tB.g*.4);
  float p2 = .25 + .60*smoothstep(.35,.75, tA.r*.5 + tB.a*.5);
  float farK = 1. - .55*l1.b;
  float line = min(1., max(l1.r, l1.g*.62)*1.5)*p1*farK;
  float line2 = min(1., max(l2.r*.72, l2.g*.40)*1.5)*p2*farK;
  float ground = texture(uInfo, uv + j1*.6).a * (.75 + .25*p1);
  float graphite = 1. - (1.-line)*(1.-line2)*(1.-ground*.85);
  graphite = max(graphite*land, skyPencil*(.55+.4*p1)*(1.-land)) ;
  graphite *= inPencil;

  // the frame itself: two passes of the pencil per side, overshooting the corners
  {
    vec2 q = fc/uPx; vec4 F = uFrame/uPx;
    float wob = (tA.r-.5)*3.2, wob2 = (tA.g-.5)*4.2 + 1.6;
    float over = 9.;
    float fl = 0.;
    float lx = smoothstep(F.x-over-3., F.x-over+4., q.x) * (1.-smoothstep(F.z+over*.6-3., F.z+over*.6+4., q.x));
    float ly = smoothstep(F.y-over*.7-3., F.y-over*.7+4., q.y) * (1.-smoothstep(F.w+over-3., F.w+over+4., q.y));
    fl = max(fl, (1.-smoothstep(.35,1.1, abs(q.y - F.w + wob)))*lx);
    fl = max(fl, (1.-smoothstep(.35,1.1, abs(q.y - F.y + wob2*.6)))*lx);
    fl = max(fl, (1.-smoothstep(.35,1.1, abs(q.x - F.x + wob)))*ly);
    fl = max(fl, (1.-smoothstep(.35,1.1, abs(q.x - F.z - wob2*.6)))*ly);
    float fl2 = 0.;
    fl2 = max(fl2, (1.-smoothstep(.3,1., abs(q.y - F.w + wob2 - 2.6)))*lx);
    fl2 = max(fl2, (1.-smoothstep(.3,1., abs(q.x - F.x - wob2 + 2.4)))*ly);
    graphite = max(graphite, max(fl*(.45+.3*p1), fl2*.3*p2));
  }

  // a ruled horizon behind everything, the way a layout starts
  {
    float hy = (fc.y - uSky.y)/uPx - 5. + (tA.g-.5)*2.2;
    float hl = (1.-smoothstep(.3,1., abs(hy))) * (1.-land) * step(-6., fd);
    graphite = max(graphite, hl*.2*(.5+.5*p2));
  }
  // colour trials in the bottom margin
  {
    vec2 q = fc/uPx - vec2(uFrame.x/uPx + 13., uFrame.y/uPx - 21.);
    float i = clamp(floor(q.x/19. + .5), 0., 4.);
    vec2 d2 = q - vec2(i*19., (hash11(i*3.7)-.5)*3.);
    float rr = length(d2*vec2(1., 1.12)) + (nB.r-.5)*3.2 + (tooth-.5)*1.2;
    float inside = 1.-smoothstep(5.6, 7.0, rr);
    vec3 sw = i < .5 ? vec3(.83,.91,.50) : i < 1.5 ? vec3(.66,.86,.47) : i < 2.5 ? vec3(.40,.66,.50) : i < 3.5 ? vec3(.95,.84,.50) : vec3(.46,.71,.96);
    float pool = smoothstep(3.6, 6.2, rr)*.5;
    col *= mix(vec3(1.), pigment(sw, 1. + pool + (.5-tooth)*.4 + (nB.b-.5)*.3), inside);
  }

  // graphite sits on the tooth of the paper: light pressure leaves a broken, grainy line
  float grain = smoothstep(.18, .78, tooth*.9 + paper.a*.35);
  float dep = clamp(graphite*(.55 + 1.0*grain) - (1.-grain)*.08, 0., 1.);
  col = mix(col, col*PENCIL, dep*.92);

  // the page darkens a little towards its edges
  vec2 v = uv - .5;
  col *= 1. - dot(v,v)*.10;
  if(uDebug > .5 && uDebug < 1.5) col = vec3(1.) - texture(uLine, uv).rgb*vec3(1.,1.,0.);
  if(uDebug > 1.5 && uDebug < 2.5) col = texture(uWash, uv).rgb;
  if(uDebug > 2.5) col = vec3(1.-texture(uInfo, uv).a);
  o = vec4(col, 1.);
}`;
