// Teatret — a paper toy theatre on a table performing the Cerdanya in five acts.
// Three.js: painted cardboard planes at real depths, a footlight spot with shadow mapping, a velvet curtain
// (vertex-animated cloth), wings sliding in their grooves, figures on wire slides. Render on demand.
import * as THREE from './vendor/three.module.min.js';
import * as P from './paint.js';

const $ = (s) => document.querySelector(s);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const D0 = 5.5, EYE = 0.78;            // ideal seat used to design the flats
const OW = 2.0, OH = 1.62;             // proscenium opening (stage units)
const PRO = { w: 2.5, h: 2.78, y0: -0.42, ow: OW, oh: OH };
const BOX = 1.25;                      // half width of the theatre box
const Z = { sky: -2.88, bands: [-1.55, -1.9, -2.25, -2.6], wings: [-0.3, -0.72, -1.08, -1.4], rows: [-0.52, -1.0], borders: [-0.62, -1.25] };

const PLAY = [
  { id: 'plana', act: 'I', title: 'La plana de Puigcerdà', mood: 'morning', wing: 'pollancres', border: 'fullatge',
    narr: 'Bon dia a la plana! El blat madura, el Segre s\'escola entre pollancres i, al fons, les serres encara guarden neu.',
    rows: [['blat', 0.2], ['tanca', 0.2]],
    figs: [{ kind: 'carro', z: -0.8, h: 0.25, x: -0.35, from: -1.5, to: 1.5, move: 'slide', enter: -1.5 }, { kind: 'vaca', z: -0.68, h: 0.15, x: 0.42, range: 0.16, move: 'graze' }, { kind: 'vaca', z: -0.74, h: 0.13, x: 0.7, range: 0.12, move: 'graze', flip: true }] },
  { id: 'cadi', act: 'II', title: 'Les pastures del Cadí', mood: 'noon', wing: 'avets', border: 'nuvols',
    narr: 'Dalt dels prats del Cadí el pastor mena el ramat. A sota, tota la vall: pobles, camps i el riu que la travessa.',
    rows: [['herba', 0.2], ['herba', 0.16]],
    figs: [{ kind: 'ovelles', z: -0.8, h: 0.16, x: -0.15, from: -1.6, to: 1.6, move: 'slide', group: 'ramat', enter: -1.6 }, { kind: 'gos', z: -0.78, h: 0.09, x: 0.22, from: -1.6, to: 1.6, move: 'slide', group: 'ramat', enter: -1.6 }, { kind: 'pastor', z: -0.82, h: 0.27, x: 0.36, from: -1.6, to: 1.6, move: 'slide', group: 'ramat', enter: -1.6 }, { kind: 'aliga', z: -1.45, h: 0.08, x: -0.5, y: 1.18, move: 'fly' }] },
  { id: 'tren', act: 'III', title: 'El Tren Groc', mood: 'afternoon', wing: 'pins', border: 'pins',
    narr: 'Per l\'alta Cerdanya passa el Tren Groc, petit i content, i els cavalls pasturen lliures pels prats de Font-romeu.',
    rows: [['via', 0.2], ['prat', 0.15]],
    figs: [{ kind: 'tren', z: -0.96, h: 0.17, x: 0.1, from: -2.2, to: 2.2, move: 'slide', rail: true, enter: -2.2 }, { kind: 'cavall', z: -0.66, h: 0.16, x: -0.45, range: 0.18, move: 'graze' }, { kind: 'cavall', z: -0.7, h: 0.14, x: 0.55, range: 0.14, move: 'graze', flip: true }] },
  { id: 'festa', act: 'IV', title: 'La festa de Bellver', mood: 'golden', wing: 'cases', border: 'fanalets',
    narr: 'Cau la tarda a Bellver: fanalets a la plaça, la cobla toca i tothom s\'agafa de les mans per ballar la sardana.',
    rows: [['placa', 0.13], ['facanes', 0.44]], rowZ: [-0.34, -1.32],
    figs: [{ kind: 'cobla', z: -1.12, h: 0.19, x: 0.5, move: 'bob' }, { kind: 'dansaires', ring: 8, z: -0.86, h: 0.19, move: 'ring' }] },
  { id: 'llivia', act: 'V', title: 'Llívia al vespre', mood: 'dusk', wing: 'cases-nit', border: 'nit',
    narr: 'Al vespre, Llívia encén les finestres al voltant de l\'església. Surt la lluna i la vall, a poc a poc, s\'adorm.',
    rows: [['mur', 0.17]], rowZ: [-0.5],
    figs: [{ kind: 'lluna', z: -2.45, h: 0.2, x: 0.62, y: 0.95, to: 1.24, move: 'rise' }, { kind: 'fanaler', z: -0.72, h: 0.24, x: -0.5, from: -1.5, to: 1.5, move: 'slide', enter: -1.5 }],
    piece: { kind: 'esglesia', place: 'Llívia', w: 0.34 } },
];
const LIGHT = {
  morning: { amb: [0xfff4e4, 0.66], top: [0xfff1d0, 0.3], foot: [0xffc98a, 0.5], bg: 0x24120f },
  noon: { amb: [0xfff8ec, 0.7], top: [0xffffff, 0.3], foot: [0xffcf90, 0.45], bg: 0x24120f },
  afternoon: { amb: [0xfff0dc, 0.66], top: [0xffecc8, 0.3], foot: [0xffc27a, 0.5], bg: 0x24120f },
  golden: { amb: [0xffe2c0, 0.62], top: [0xffd8a8, 0.26], foot: [0xffb466, 0.62], bg: 0x20100d },
  dusk: { amb: [0xc4c0ec, 0.5], top: [0xa8a8e0, 0.16], foot: [0xffa860, 0.75], bg: 0x140a0c },
};

// ------------------------------------------------------------------ renderer & base scene
const canvas = $('#stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
renderer.localClippingEnabled = true;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x24120f);
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 40);
const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());

const amb = new THREE.AmbientLight(0xffffff, 1); scene.add(amb);
const topL = new THREE.DirectionalLight(0xffffff, 1); topL.position.set(0.6, 4, 3.5); topL.target.position.set(0, 0.6, -1.5); scene.add(topL, topL.target);
const foot = new THREE.SpotLight(0xffc98a, 1, 0, 1.15, 0.85, 0);
foot.position.set(0, 0.05, 0.32); foot.target.position.set(0, 1.05, -2.6); scene.add(foot, foot.target);
foot.castShadow = true; foot.shadow.mapSize.set(1024, 1024); foot.shadow.bias = -0.0006; foot.shadow.normalBias = 0.01; foot.shadow.camera.near = 0.3; foot.shadow.camera.far = 6; foot.shadow.radius = 3;
let lightCfg = LIGHT.morning;

function tex(c, { mip = true } = {}) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso;
  t.generateMipmaps = mip; t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; return t;
}
// everything on stage is clipped to the inside of the theatre box
const CLIP = [new THREE.Plane(new THREE.Vector3(-1, 0, 0), 1.25), new THREE.Plane(new THREE.Vector3(1, 0, 0), 1.25)];
function flatMat(t, opts = {}) {
  return new THREE.MeshLambertMaterial({ map: t, alphaTest: 0.5, side: THREE.DoubleSide, clippingPlanes: CLIP, ...opts });
}
// a plane in picture coordinates: (x0..x1, y0..y1) with origin at its bottom-left
function plane(t, x0, y0, w, h, { shadow = true, mat } = {}) {
  const g = new THREE.PlaneGeometry(w, h); g.translate(w / 2, h / 2, 0);
  const m = new THREE.Mesh(g, mat || flatMat(t)); m.position.set(x0, y0, 0);
  m.castShadow = shadow; m.receiveShadow = true; return m;
}
const sOf = (z) => (D0 - z) / D0;
const floorY = (z) => EYE * (1 - 1 / sOf(z));
function layer(z) { const s = sOf(z), g = new THREE.Group(); g.position.set(0, EYE * (1 - s), z); g.scale.set(s, s, 1); g.userData.z = z; return g; }

// ------------------------------------------------------------------ the theatre (permanent parts)
const theatre = new THREE.Group(); scene.add(theatre);
const room = new THREE.Mesh(new THREE.PlaneGeometry(26, 14), new THREE.MeshBasicMaterial({ map: tex(P.paintRoom(1024, 560)) }));
room.position.set(0, 1.2, -7); scene.add(room);
{
  const tc = P.paintTable(1024, 1024), t = tex(tc); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2);
  const table = new THREE.Mesh(new THREE.PlaneGeometry(12, 9), new THREE.MeshLambertMaterial({ map: t }));
  table.rotation.x = -Math.PI / 2; table.position.set(0, PRO.y0 - 0.002, 1.2); table.receiveShadow = true; scene.add(table);
  // warm pool of footlight on the table
  const gc = P.mk(256, 128), gg = gc.getContext('2d'), gr = gg.createRadialGradient(128, 20, 4, 128, 20, 128); gr.addColorStop(0, 'rgba(255,190,110,0.55)'); gr.addColorStop(1, 'rgba(255,190,110,0)'); gg.fillStyle = gr; gg.fillRect(0, 0, 256, 128);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.1), new THREE.MeshBasicMaterial({ map: tex(gc), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.rotation.x = -Math.PI / 2; glow.position.set(0, PRO.y0 + 0.002, 0.95); scene.add(glow);
}
// box interior: dark walls, ceiling, stage floor with grooves
{
  const wallM = new THREE.MeshLambertMaterial({ color: 0x3a2420 });
  for (const sx of [-1, 1]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 2.3), wallM); w.rotation.y = sx * -Math.PI / 2; w.position.set(sx * BOX, 1.1, -1.5); w.receiveShadow = true; theatre.add(w); }
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(BOX * 2, 3.1), new THREE.MeshLambertMaterial({ color: 0x2a1814 })); ceil.rotation.x = Math.PI / 2; ceil.position.set(0, 2.2, -1.5); theatre.add(ceil);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(BOX * 2, 2.4), wallM); back.position.set(0, 1.1, -2.98); theatre.add(back);
  const zF = 0.24, zB = -2.98;
  const grooves = Z.wings.concat(Z.rows).map((z) => (zF - z) / (zF - zB));
  const ft = tex(P.paintFloor(1024, 1024, grooves));
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(BOX * 2, zF - zB), new THREE.MeshLambertMaterial({ map: ft }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, (zF + zB) / 2); floor.receiveShadow = true; theatre.add(floor);
  // front lip of the apron
  const lip = new THREE.Mesh(new THREE.PlaneGeometry(PRO.w, 0.03), new THREE.MeshLambertMaterial({ color: 0x8a5a2a })); lip.position.set(0, -0.015, zF); theatre.add(lip);
}
// proscenium front
const proTex = tex(P.paintProscenium(1280, Math.round((1280 * PRO.h) / PRO.w), PRO));
{
  const m = plane(proTex, -PRO.w / 2, PRO.y0, PRO.w, PRO.h, { shadow: false, mat: new THREE.MeshLambertMaterial({ map: proTex, alphaTest: 0.5, side: THREE.DoubleSide }) });
  m.position.z = 0.0; m.receiveShadow = false; theatre.add(m);
  // cardboard thickness edges around the opening (seen when the seat moves)
  const edgeM = new THREE.MeshLambertMaterial({ color: 0xcdb48a });
  for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.PlaneGeometry(0.06, OH), edgeM); e.rotation.y = Math.PI / 2; e.position.set(sx * (OW / 2 + 0.002), OH / 2, -0.03); theatre.add(e); }
}
// footlights: tin hood, little lamps and their glow
const lamps = [];
{
  const hc = P.mk(1024, 64), hg = hc.getContext('2d');
  const gr = hg.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0, '#f2cf6a'); gr.addColorStop(0.18, '#b8892e'); gr.addColorStop(0.22, '#2f4a3a'); gr.addColorStop(1, '#1d2e26');
  hg.fillStyle = gr; hg.fillRect(0, 0, 1024, 64);
  for (let k = 0; k < 9; k++) { const x = 57 + k * 113.7; hg.fillStyle = '#d9a441'; hg.beginPath(); hg.arc(x, 38, 9, 0, 7); hg.fill(); hg.strokeStyle = P.INK; hg.lineWidth = 2; hg.stroke(); }
  hg.strokeStyle = P.INK; hg.lineWidth = 3; hg.strokeRect(1, 1, 1022, 62);
  const hood = new THREE.Mesh(new THREE.PlaneGeometry(OW + 0.1, 0.075), new THREE.MeshLambertMaterial({ map: tex(hc) }));
  hood.position.set(0, 0.022, 0.2); hood.rotation.x = -0.25; theatre.add(hood);
  const gc = P.mk(128, 128), gg = gc.getContext('2d'), rg = gg.createRadialGradient(64, 64, 2, 64, 64, 64);
  rg.addColorStop(0, 'rgba(255,240,200,1)'); rg.addColorStop(0.18, 'rgba(255,200,120,0.8)'); rg.addColorStop(1, 'rgba(255,150,60,0)'); gg.fillStyle = rg; gg.fillRect(0, 0, 128, 128);
  const gm = new THREE.SpriteMaterial({ map: tex(gc), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  for (let k = 0; k < 9; k++) { const s = new THREE.Sprite(gm); s.position.set(-0.9 + k * 0.225, 0.075, 0.17); s.scale.set(0.16, 0.13, 1); s.renderOrder = 5; theatre.add(s); lamps.push(s); }
}

// ------------------------------------------------------------------ curtain (velvet cloth)
const curtainU = { uLift: { value: 0 }, uTime: { value: 0 }, uMove: { value: 0 }, uFoot: { value: new THREE.Color(0xffb870) } };
const curtain = new THREE.Mesh(new THREE.PlaneGeometry(OW + 0.14, OH + 0.12, 120, 36), new THREE.ShaderMaterial({
  uniforms: curtainU, side: THREE.DoubleSide,
  vertexShader: `
    uniform float uLift, uTime, uMove; varying vec2 vUv; varying float vF, vY, vG;
    void main(){
      vec3 p = position; vec2 uv0 = uv; float H = ${(OH + 0.12).toFixed(3)};
      float y = p.y + H*0.5;                       // 0 at hem, H at top
      float u = uv.x;
      float lift = uLift;
      // festoon: the middle of the hem rises a little faster than the sides
      float sw = lift*(1.0-lift)*0.55*(1.0-pow(abs(u*2.0-1.0),1.6));
      float k = clamp(lift + sw, 0.0, 1.0);
      float ny = H - (H - y)*(1.0 - k*0.985);
      // hem sway while moving
      ny += uMove*0.025*sin(u*17.0 + uTime*7.0)*(1.0-uv.y);
      float f = sin(u*3.14159*26.0 + sin(u*9.0)*0.9);
      float depth = 0.014 + k*0.035 + 0.01*(1.0-uv.y);
      p.y = ny - H*0.5; p.z += f*depth;
      vF = f; vUv = uv; vY = ny; vG = k;
      gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.0);
    }`,
  fragmentShader: `
    uniform vec3 uFoot; varying vec2 vUv; varying float vF, vY, vG;
    void main(){
      vec3 red = vec3(0.46,0.035,0.07);
      float lit = 0.5 + 0.5*vF;                    // fold crests catch the light
      float sheen = pow(1.0 - abs(vF), 3.0)*0.35;   // velvet: soft bright rim between folds
      vec3 c = red*(0.45 + 0.75*lit) + vec3(0.55,0.18,0.2)*sheen;
      // gold braid and fringe at the hem
      float hem = vUv.y;
      if (hem < 0.045) { float t = step(0.5, fract(vUv.x*150.0)); c = mix(vec3(0.62,0.42,0.12), vec3(0.98,0.82,0.42), t*0.7 + 0.3*lit); }
      else if (hem > 0.06 && hem < 0.075) c = mix(vec3(0.7,0.5,0.15), vec3(1.0,0.86,0.45), lit);
      // embroidered garland of little gold flowers
      vec2 q = vec2(vUv.x*24.0, vUv.y*10.0); vec2 cell = fract(q) - 0.5; float d = length(cell);
      if (vUv.y > 0.1 && vUv.y < 0.2 && d < 0.13) c = mix(c, vec3(0.95,0.75,0.35), 0.7);
      // footlight glow on the lower cloth
      c += uFoot*0.42*smoothstep(0.65, 0.0, vY)*(0.6+0.4*lit);
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`,
}));
curtain.position.set(0, (OH + 0.12) / 2 - 0.004, -0.06); theatre.add(curtain);

// ------------------------------------------------------------------ data
let DATA = null;
const labelCache = new Map();
async function loadLabels(id) {
  if (labelCache.has(id)) return labelCache.get(id);
  const sc = DATA.scenes.find((s) => s.id === id);
  const p = Promise.all(sc.bands.map(async (b) => {
    const blob = await (await fetch(`data/${b.img}`)).blob();
    const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const c = P.mk(bmp.width, bmp.height), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0); return g.getImageData(0, 0, bmp.width, bmp.height);
  }));
  labelCache.set(id, p); return p;
}
const yieldUI = () => new Promise((r) => setTimeout(r, 0));

// ------------------------------------------------------------------ building a scene ("set")
async function buildSet(idx) {
  const def = PLAY[idx], sc = DATA.scenes.find((s) => s.id === def.id), labs = await loadLabels(def.id);
  const PX = DATA.cols / DATA.picW, picW = DATA.picW;
  const set = { idx, def, root: new THREE.Group(), wings: [], rows: [], borders: [], bands: [], figs: [], signs: [], minor: [], textures: [], pickables: [] };
  const keep = (t) => (set.textures.push(t), t);
  // sky backcloth
  {
    const L = layer(Z.sky), W = 2.5, H = 2.0, cw = 1024, ch = Math.round((cw * H) / W);
    const hor = ch - (sc.yH + 0.02) * (ch / H);
    const t = keep(tex(P.paintSky(def.mood, cw, ch, hor, idx * 13 + 5)));
    const m = plane(t, -W / 2, 0, W, H, { shadow: false, mat: new THREE.MeshLambertMaterial({ map: t, clippingPlanes: CLIP }) });
    L.add(m); set.root.add(L); set.sky = L;
  }
  await yieldUI();
  // the real-view band flats
  const tops = []; // picture-space top profile per band (for sign placement)
  for (let b = 3; b >= 0; b--) {
    const lab = labs[b], L = layer(Z.bands[b]);
    const pl = sc.places.filter((p) => p.band === b);
    const c = P.paintBand(lab, b, def.mood, pl, { picW, px: PX, near: sc.bands[b].near, far: sc.bands[b].far, scale: 1.5 });
    const t = keep(tex(c));
    const h = lab.height / PX;
    const m = plane(t, -picW / 2, 0, picW, h); L.add(m); set.root.add(L); set.bands[b] = L;
    const top = new Float32Array(lab.width).fill(0);
    for (let x = 0; x < lab.width; x++) for (let y = 0; y < lab.height; y++) if (lab.data[(y * lab.width + x) * 4 + 3]) { top[x] = (lab.height - y) / PX; break; }
    tops[b] = top;
    await yieldUI();
  }
  // set piece (Llívia church on its hill)
  if (def.piece) {
    const p = sc.places.find((q) => q.name === def.piece.place);
    if (p) {
      // the hill rises from behind the front ground row up to the real spot of the village
      const L = layer(Z.bands[0] + 0.06), c = P.paintFigure(def.piece.kind, def.mood), t = keep(tex(c));
      const base = 0.24, h = Math.max(0.18, (p.y + 0.05 - base) / 0.75), w = (h * c.width) / c.height;
      const m = plane(t, p.x - w / 2, base, w, h); L.add(m); set.root.add(L);
    }
  }
  // village signs, placed greedily without overlaps
  {
    const topAt = (b, x) => { const c = Math.max(0, Math.min(DATA.cols - 1, Math.round((x / picW + 0.5) * DATA.cols))); return tops[b] ? tops[b][c] : 0; };
    const placed = [];
    const list = sc.places.filter((p) => p.sign || p.minor).sort((a, b) => (b.sign - a.sign) || (b.pr - a.pr) || (a.d - b.d));
    for (const p of list) {
      const minor = !p.sign, { canvas: sc2, aspect } = P.paintSign(p.name, minor);
      const h = minor ? 0.05 : 0.068, w = h * aspect;
      const b = Math.max(0, p.band);
      let occ = 0.3; for (let bb = 0; bb < b; bb++) occ = Math.max(occ, topAt(bb, p.x));
      const xc = Math.max(-0.7 + w / 2, Math.min(0.7 - w / 2, p.x));
      const y0 = Math.max(p.y + 0.03, occ + 0.018);
      const free = (x, y) => y + h < 1.4 && x - w / 2 > -0.74 && x + w / 2 < 0.74 && !placed.some((r) => x - w / 2 < r[2] + 0.01 && x + w / 2 > r[0] - 0.01 && y < r[3] + 0.008 && y + h > r[1] - 0.008);
      let best = null;
      for (let lv = 0; lv < 5; lv++) for (const m of [0, 1, -1, 2, -2, 3, -3]) {
        const x = xc + m * (w * 0.35 + 0.02), y = y0 + lv * (h + 0.012), cost = lv * 1.0 + Math.abs(m) * 0.7;
        if ((!best || cost < best[2]) && free(x, y)) best = [x, y, cost];
      }
      if (!best && minor) continue;
      const [x, y] = best || [xc, y0];
      placed.push([x - w / 2, y, x + w / 2, y + h]);
      const L = layer(Z.bands[b] + 0.03);
      const t = keep(tex(sc2));
      const board = plane(t, x - w / 2, y, w, h, { shadow: false }); board.userData = { kind: 'sign', name: p.name };
      const postM = new THREE.MeshLambertMaterial({ color: 0x5a3a2a, clippingPlanes: CLIP });
      const pl = Math.max(0.01, Math.hypot(x - p.x, y - p.y));
      const post = new THREE.Mesh(new THREE.PlaneGeometry(0.006, pl), postM);
      post.position.set((x + p.x) / 2, (y + p.y) / 2, -0.002); post.rotation.z = Math.atan2(p.x - x, y - p.y);
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.008, 10), new THREE.MeshBasicMaterial({ color: 0xb33b32 })); dot.position.set(p.x, p.y, 0.001);
      L.add(board, post, dot); set.root.add(L);
      (minor ? set.minor : set.signs).push(L); set.pickables.push(board);
    }
  }
  await yieldUI();
  // ground rows
  const rowZ = def.rowZ || Z.rows.slice().reverse();
  def.rows.forEach(([type, h], k) => {
    const z = rowZ[k], L = layer(z), W = 2.7, cw = 1600, ch = Math.round((cw * h) / W);
    const t = keep(tex(P.paintRow(type, def.mood, cw, ch, idx * 7 + k)));
    const m = plane(t, -W / 2, floorY(z) - 0.01, W, h + 0.01); L.add(m); set.root.add(L);
    set.rows.push({ L, m, dir: k % 2 ? 1 : -1 });
  });
  // wings, left and right, in their grooves
  for (let k = 0; k < Z.wings.length; k++) {
    for (const side of [-1, 1]) {
      const z = Z.wings[k], L = layer(z), W = 0.62, H = 1.85 - k * 0.06, cw = 360, ch = Math.round((cw * H) / W);
      const t = keep(tex(P.paintWing(def.wing, def.mood, cw, ch, idx * 31 + k * 2 + (side > 0 ? 1 : 0))));
      const inner = 0.74 + k * 0.045;
      const m = plane(t, 0, floorY(z) - 0.02, W, H);
      const holder = new THREE.Group(); holder.add(m);
      if (side < 0) m.position.x = -W; else { m.scale.x = -1; m.position.x = W; }
      holder.position.x = side * inner + side * (side < 0 ? 0 : 0);
      // left wing: canvas right edge at -inner. right wing: mirrored, its left edge at +inner
      holder.position.x = side < 0 ? -inner : inner;
      L.add(holder); set.root.add(L);
      set.wings.push({ L, holder, side, home: holder.position.x });
    }
    await yieldUI();
  }
  // borders hanging from the flies
  Z.borders.forEach((z, k) => {
    const L = layer(z), W = 2.6, H = 0.42, cw = 1600, ch = Math.round((cw * H) / W);
    const t = keep(tex(P.paintBorder(def.border, def.mood, cw, ch, idx * 5 + k)));
    const m = plane(t, -W / 2, 1.3 + k * 0.04, W, H); L.add(m); set.root.add(L);
    set.borders.push({ L, m, home: m.position.y });
  });
  // figures on wire slides
  const figTex = new Map();
  for (const f of def.figs) {
    const n = f.ring || 1;
    for (let i = 0; i < n; i++) {
      const key = f.kind + (f.ring ? i % 3 : '');
      if (!figTex.has(key)) { const c = P.paintFigure(f.kind, def.mood); figTex.set(key, [keep(tex(c)), c.width / c.height]); }
      const [t, asp] = figTex.get(key);
      const h = f.h, w = h * asp;
      const L = layer(f.ring ? f.z : f.z);
      const holder = new THREE.Group();
      const body = plane(t, -w / 2, 0, w, h); body.userData = { kind: 'fig', fig: null };
      if (f.flip) body.scale.x = -1, body.position.x = w / 2;
      holder.add(body);
      // the wire: from the figure's foot off into the wings (or up into the flies)
      const wireM = new THREE.MeshBasicMaterial({ color: 0x2a2228, clippingPlanes: [...CLIP, new THREE.Plane(new THREE.Vector3(0, -1, 0), 1.8)] });
      let wire;
      if (f.move === 'rise' || f.move === 'fly') { wire = new THREE.Mesh(new THREE.PlaneGeometry(0.004, 2.0), wireM); wire.position.set(0, h * 0.9 + 1.0, -0.003); }
      else if (!f.ring) { wire = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.004), wireM); wire.position.set(-1.2 - w * 0.3, h * 0.06, -0.003); }
      if (wire) holder.add(wire);
      // stand just behind the ground row in front (so the figure reads above it), else on the floor
      let gy = floorY(f.z);
      def.rows.forEach(([, rh], k) => { const rz = rowZ[k]; if (rz > f.z && rz - f.z < 0.45) gy = Math.max(gy, floorY(rz) + rh * 0.62 - h * 0.12); });
      const fig = { def: f, L, holder, body, w, h, x: f.x ?? 0, y: f.y ?? gy, dir: 1, t: 0, busy: false, i, n };
      if (f.rail) { const rz = rowZ[0]; fig.y = floorY(rz) + def.rows[0][1] * 0.5 + 0.004; }
      body.userData.fig = fig;
      L.add(holder); set.root.add(L);
      set.figs.push(fig); set.pickables.push(body);
    }
  }
  return set;
}
function disposeSet(set) {
  if (!set) return;
  set.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  for (const t of set.textures) t.dispose();
  stageRoot.remove(set.root);
}

// ------------------------------------------------------------------ figure motion
function placeFig(f, time) {
  const d = f.def;
  if (d.move === 'ring') {
    const a = f.ringA + (f.i / f.n) * Math.PI * 2;
    const x = Math.sin(a) * 0.4, dz = Math.cos(a) * 0.2;
    f.L.position.z = d.z + dz; const s = sOf(d.z + dz); f.L.scale.set(s, s, 1); f.L.position.y = EYE * (1 - s);
    f.holder.position.set(x, floorY(d.z + dz) + Math.abs(Math.sin(time * 6 + f.i)) * f.hop, 0);
    return;
  }
  f.holder.position.set(f.x, f.y + (f.bob || 0), 0);
}
function setFigInitial(set) {
  for (const f of set.figs) {
    f.ringA = 0; f.hop = 0; f.bob = 0;
    if (f.def.enter !== undefined) f.x = f.def.enter;
    placeFig(f, 0);
  }
}
const tweens = [];
function tween(dur, fn, done, delay = 0) { const t = { t0: performance.now() + delay, dur, fn, done }; tweens.push(t); schedule(); return t; }
const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const easeOut = (k) => 1 - Math.pow(1 - k, 3);

function moveFig(f, target, dur, after) {
  if (f.busy) return; f.busy = true;
  const x0 = f.x, dir = Math.sign(target - x0) || 1, kind = f.def.kind;
  const flipBase = f.def.flip ? -1 : 1;
  f.body.scale.x = dir < 0 ? -flipBase : flipBase; f.body.position.x = f.body.scale.x < 0 ? f.w / 2 : -f.w / 2;
  f.body.position.x = f.body.scale.x < 0 ? f.w / 2 : -f.w / 2;
  tween(dur, (k) => {
    const e = kind === 'tren' ? k : ease(k);
    f.x = x0 + (target - x0) * e;
    f.bob = kind === 'tren' ? Math.sin(k * 140) * 0.0015 : Math.abs(Math.sin(k * dur * 0.011)) * (kind === 'carro' ? 0.006 : 0.012);
    placeFig(f, 0);
  }, () => { f.bob = 0; placeFig(f, 0); f.busy = false; after && after(); });
}
function poke(f) {
  const d = f.def, set = current;
  if (d.move === 'slide') {
    const group = d.group ? set.figs.filter((g) => g.def.group === d.group) : [f];
    if (group.some((g) => g.busy)) return;
    // walk across to the other side, then come back to the middle from the far wing
    const goRight = f.x < 0.2;
    for (const g of group) {
      const off = g.def.x - d.x;
      const far = goRight ? g.def.to : g.def.from;
      moveFig(g, far + off * 0.2, (d.kind === 'tren' ? 5200 : 4200) * Math.abs(far - g.x) / 2.4 + 400, () => {
        g.x = goRight ? g.def.from : g.def.to; placeFig(g, 0);
        moveFig(g, g.def.x, (d.kind === 'tren' ? 3800 : 3600) * Math.abs(g.def.x - g.x) / 2.0);
      });
    }
  } else if (d.move === 'graze') {
    const tx = f.x === d.x ? d.x + (Math.random() < 0.5 ? -1 : 1) * d.range : d.x;
    moveFig(f, tx, 1600);
  } else if (d.move === 'rise') {
    if (f.busy) return; f.busy = true; const y0 = f.y, y1 = Math.abs(f.y - d.y) < 0.01 ? d.to : d.y;
    tween(2600, (k) => { f.y = y0 + (y1 - y0) * ease(k); placeFig(f, 0); }, () => (f.busy = false));
  } else if (d.move === 'fly') {
    if (f.busy) return; f.busy = true; const x0 = f.x;
    tween(5200, (k) => { const a = k * Math.PI * 2; f.x = x0 + Math.sin(a) * 0.55; f.y = d.y + Math.sin(a * 2) * 0.06; f.body.scale.x = Math.cos(a) >= 0 ? 1 : -1; f.body.position.x = f.body.scale.x < 0 ? f.w / 2 : -f.w / 2; placeFig(f, 0); }, () => { f.x = x0; f.busy = false; });
  } else if (d.move === 'ring') {
    const ring = set.figs.filter((g) => g.def.move === 'ring');
    if (ring[0].busy) return; ring.forEach((g) => (g.busy = true));
    const a0 = ring[0].ringA;
    tween(6000, (k) => { const t = k * 6; for (const g of ring) { g.ringA = a0 + ease(k) * Math.PI * 1.5; g.hop = 0.02 * Math.sin(Math.PI * k); placeFig(g, t); } }, () => ring.forEach((g) => { g.busy = false; g.hop = 0; placeFig(g, 0); }));
  } else if (d.move === 'bob') {
    if (f.busy) return; f.busy = true;
    tween(2400, (k) => { f.bob = Math.abs(Math.sin(k * 18)) * 0.012; placeFig(f, 0); }, () => { f.bob = 0; placeFig(f, 0); f.busy = false; });
  }
}

// ------------------------------------------------------------------ scene changes
const stageRoot = new THREE.Group(); scene.add(stageRoot);
let current = null, busy = false, sceneIdx = 0;
const prepared = new Map();
function prepare(idx) { if (!prepared.has(idx)) prepared.set(idx, buildSet(idx)); return prepared.get(idx); }
function applyLight(mood) {
  const L = LIGHT[mood]; lightCfg = L;
  amb.color.setHex(L.amb[0]); amb.intensity = L.amb[1] * Math.PI;
  topL.color.setHex(L.top[0]); topL.intensity = L.top[1] * Math.PI;
  foot.color.setHex(L.foot[0]); foot.intensity = L.foot[1] * Math.PI;
  curtainU.uFoot.value.setHex(L.foot[0]);
  scene.background.setHex(L.bg);
}
function showLibretto(def, idx) {
  $('#act').textContent = `Acte ${def.act}`;
  $('#title').textContent = def.title;
  $('#narr').textContent = def.narr;
  document.querySelectorAll('#prog li').forEach((li, i) => li.classList.toggle('on', i === idx));
  const lib = $('#libretto'); lib.classList.remove('in'); void lib.offsetWidth; lib.classList.add('in');
}
function wingsOut(set, k) { // k: 0 home .. 1 offstage
  for (const w of set.wings) w.holder.position.x = w.home + w.side * 0.9 * k;
  set.rows.forEach((r) => (r.m.position.x = -1.35 + r.dir * 2.9 * k));
  for (const b of set.borders) b.m.position.y = b.home + 0.6 * k;
}
function curtainTo(target, dur, done) {
  const from = curtainU.uLift.value;
  return tween(dur, (k) => { const e = ease(k); curtainU.uLift.value = from + (target - from) * e; curtainU.uMove.value = Math.sin(Math.PI * k); }, () => { curtainU.uMove.value = 0; done && done(); });
}
async function goTo(idx, first = false) {
  if (busy) return; busy = true; hideCard();
  idx = (idx + PLAY.length) % PLAY.length;
  const slow = reduced ? 0.45 : 1;
  const nextP = prepare(idx);
  if (current && !first) {
    const old = current;
    await new Promise((res) => { tween(800 * slow, (k) => wingsOut(old, ease(k))); curtainTo(0, 950 * slow, res); });
  }
  const set = await nextP;
  disposeSet(current); if (current) prepared.delete(current.idx);
  current = set; sceneIdx = idx; stageRoot.add(set.root);
  applyLight(set.def.mood); setFigInitial(set); wingsOut(set, 1); updateMinor();
  for (const b of set.bands) b.position.y += 0; // bands are in place behind the curtain
  showLibretto(set.def, idx);
  renderer.shadowMap.needsUpdate = true;
  await new Promise((r) => requestAnimationFrame(() => r()));
  // the curtain rises while the wings slide in from both sides, back to front
  await new Promise((res) => {
    curtainTo(1, 1300 * slow, res);
    set.wings.forEach((w, i) => { const k0 = Math.floor(i / 2); tween(900 * slow, (k) => { w.holder.position.x = w.home + w.side * 0.9 * (1 - easeOut(k)); }, null, (250 + (3 - k0) * 170) * slow); });
    set.rows.forEach((r, i) => tween(1000 * slow, (k) => { r.m.position.x = -1.35 + r.dir * 2.9 * (1 - easeOut(k)); }, null, (350 + i * 200) * slow));
    set.borders.forEach((b, i) => tween(900 * slow, (k) => { b.m.position.y = b.home + 0.6 * (1 - easeOut(k)); }, null, (150 + i * 120) * slow));
  });
  busy = false;
  // the figures make their entrance
  if (!reduced) setTimeout(() => { if (current !== set) return; const seen = new Set(); for (const f of set.figs) { if (f.def.enter !== undefined && !f.busy) { const g = f.def.group; if (g && seen.has(g)) continue; if (g) seen.add(g); enter(f, set); } } }, 200);
  else for (const f of set.figs) if (f.def.enter !== undefined) { f.x = f.def.x; placeFig(f, 0); }
  if (first) setTimeout(() => (document.documentElement.dataset.ready = 'true'), reduced ? 100 : 900);
  // paint the next act quietly in the background
  setTimeout(() => prepare((idx + 1) % PLAY.length), 1200);
}
function enter(f, set) {
  const group = f.def.group ? set.figs.filter((g) => g.def.group === f.def.group) : [f];
  for (const g of group) moveFig(g, g.def.x, (g.def.kind === 'tren' ? 4200 : 3400) * Math.abs(g.def.x - g.x) / 2.0);
}
function updateMinor() { if (!current) return; const on = zoom > 1.32; for (const m of current.minor) m.visible = on; }

// ------------------------------------------------------------------ camera: your seat in the audience
let seatX = 0, seatY = 0, zoom = 1, view = { cy: 1, vHalf: 1.6, hw: 1.3, D: 6 };
function layout() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false);
  const aspect = w / h, D = 6.0;
  const fitW = aspect < 0.8 ? 2.42 : 2.62, fitH = aspect < 0.8 ? 3.15 : 3.6;
  const vHalf = Math.max(fitH / 2, fitW / 2 / aspect);
  const topMargin = aspect < 0.8 ? Math.min(0.75, vHalf * 2 - PRO.h - 2.0) : 0.24;
  const cy = PRO.y0 + PRO.h + topMargin - vHalf;
  view = { cy, vHalf, hw: vHalf * aspect, D, aspect };
  updateCamera();
}
function updateCamera() {
  const { cy, vHalf, hw, D } = view;
  const z = zoom;
  const focusY = 0.82, focusX = 0;
  const wcx = focusX + (0 - focusX) / z + seatX * 0.25, wcy = focusY + (cy - focusY) / z;
  const hh = vHalf / z, hwz = hw / z;
  const Dz = D * (0.55 + 0.45 / z);
  const ex = seatX * 0.95, ey = EYE + 0.35 + seatY * 0.35;
  camera.position.set(ex, ey, Dz);
  camera.rotation.set(0, 0, 0);
  const n = camera.near;
  const l = (n * (wcx - hwz - ex)) / Dz, r = (n * (wcx + hwz - ex)) / Dz, t = (n * (wcy + hh - ey)) / Dz, b = (n * (wcy - hh - ey)) / Dz;
  camera.projectionMatrix.makePerspective(l, r, t, b, n, camera.far);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.updateMatrixWorld();
  // keep the HTML libretto just under the stage
  const v = new THREE.Vector3(0, PRO.y0, 0).project(camera);
  const yPx = ((1 - v.y) / 2) * innerHeight;
  document.documentElement.style.setProperty('--stage-bottom', `${Math.round(yPx)}px`);
  schedule();
}

// ------------------------------------------------------------------ render on demand
let raf = 0, lastFlick = 0;
function schedule() { if (!raf) raf = requestAnimationFrame(frame); }
function frame(now) {
  raf = 0;
  let moving = false;
  for (let i = tweens.length - 1; i >= 0; i--) {
    const t = tweens[i]; if (now < t.t0) { moving = true; continue; }
    const k = Math.min(1, (now - t.t0) / t.dur); t.fn(k);
    if (k >= 1) { tweens.splice(i, 1); t.done && t.done(); } else moving = true;
  }
  curtainU.uTime.value = now / 1000;
  flicker(now);
  if (moving) renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);
  if (moving || tweens.length) schedule();
}
function flicker(now) {
  const L = lightCfg; if (!L) return;
  const f = reduced ? 1 : 1 + 0.035 * Math.sin(now * 0.013) * Math.sin(now * 0.0071 + 1.3) + 0.02 * Math.sin(now * 0.031);
  foot.intensity = L.foot[1] * Math.PI * f;
  for (let i = 0; i < lamps.length; i++) { const s = 0.15 + 0.012 * Math.sin(now * 0.02 + i * 1.7); lamps[i].scale.set(s, s * 0.8, 1); }
}
// a slow, gentle flicker while idle (a few frames per second only)
setInterval(() => { if (!document.hidden && !reduced && !raf && current) schedule(); }, 160);
document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(); });

// ------------------------------------------------------------------ input: drag = seat, flick = change act, tap = signs/figures, pinch/wheel = lean in
const pointers = new Map(); let gesture = null;
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) gesture = { x0: e.clientX, y0: e.clientY, t0: performance.now(), sx: seatX, sy: seatY, moved: false };
  else if (pointers.size === 2) { const [a, b] = [...pointers.values()]; gesture = { pinch: Math.hypot(a.x - b.x, a.y - b.y), z0: zoom }; }
  $('#hint').classList.add('gone');
});
canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId) || !gesture) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (gesture.pinch && pointers.size === 2) {
    const [a, b] = [...pointers.values()]; zoom = Math.max(1, Math.min(2.2, gesture.z0 * Math.hypot(a.x - b.x, a.y - b.y) / gesture.pinch));
    updateMinor(); updateCamera(); return;
  }
  const dx = e.clientX - gesture.x0, dy = e.clientY - gesture.y0;
  if (Math.hypot(dx, dy) > 8) gesture.moved = true;
  const span = Math.min(innerWidth, 700);
  seatX = Math.max(-1, Math.min(1, gesture.sx - (dx / span) * 1.6));
  seatY = Math.max(-0.6, Math.min(1, gesture.sy + (dy / span) * 1.2));
  updateCamera();
});
function endPointer(e) {
  if (!pointers.has(e.pointerId)) return; pointers.delete(e.pointerId);
  if (!gesture) return;
  if (gesture.pinch) { if (pointers.size === 0) gesture = null; return; }
  const dt = performance.now() - gesture.t0, dx = e.clientX - gesture.x0, dy = e.clientY - gesture.y0;
  if (!gesture.moved && dt < 500) tap(e.clientX, e.clientY);
  else if (dt < 320 && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) {
    // a quick flick changes the act; the seat returns to where it was
    const sx = gesture.sx, sy = gesture.sy, x0 = seatX, y0 = seatY;
    tween(300, (k) => { seatX = x0 + (sx - x0) * k; seatY = y0 + (sy - y0) * k; updateCamera(); });
    goTo(sceneIdx + (dx < 0 ? 1 : -1));
  }
  gesture = null;
}
canvas.addEventListener('pointerup', endPointer); canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom = Math.max(1, Math.min(2.2, zoom * Math.exp(-e.deltaY * 0.0015))); updateMinor(); updateCamera(); }, { passive: false });
canvas.addEventListener('dblclick', () => { const z0 = zoom, z1 = zoom > 1.3 ? 1 : 1.8; tween(500, (k) => { zoom = z0 + (z1 - z0) * ease(k); updateMinor(); updateCamera(); }); });
function tap(cx, cy) {
  if (!current || busy) return;
  ndc.set((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(current.pickables.filter((o) => o.parent && isVisible(o)), false);
  for (const h of hits) {
    if (!alphaHit(h)) continue;
    const u = h.object.userData;
    if (u.kind === 'sign') { showCard(u.name); return; }
    if (u.kind === 'fig') { poke(u.fig); hideCard(); return; }
  }
  hideCard();
}
function isVisible(o) { while (o) { if (!o.visible) return false; o = o.parent; } return true; }
function alphaHit(h) { // respect the cut-out shape of figures
  const img = h.object.material.map && h.object.material.map.image; if (!img || !h.uv || h.object.userData.kind === 'sign') return true;
  const c = img.__ctx || (img.__ctx = img.getContext('2d', { willReadFrequently: true }));
  const x = Math.floor(h.uv.x * img.width), y = Math.floor((1 - h.uv.y) * img.height);
  try { return c.getImageData(x, y, 1, 1).data[3] > 40; } catch { return true; }
}
document.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') goTo(sceneIdx + 1); if (e.key === 'ArrowLeft') goTo(sceneIdx - 1); if (e.key === 'Escape') hideCard(); });

// ------------------------------------------------------------------ cards & programme
function showCard(name) {
  const info = DATA.placeInfo[name] || {};
  $('#cname').textContent = name;
  $('#calt').textContent = info.alt ? `${Math.round(info.alt).toLocaleString('ca-ES')} m d'altitud` : '';
  const d = (info.desc || '').split(/(?<=\.)\s/)[0] || '';
  $('#cdesc').textContent = d;
  const card = $('#card'); card.hidden = false; card.classList.remove('in'); void card.offsetWidth; card.classList.add('in');
}
function hideCard() { $('#card').hidden = true; }
$('#card').addEventListener('click', hideCard);
$('#next').addEventListener('click', () => goTo(sceneIdx + 1));
$('#prev').addEventListener('click', () => goTo(sceneIdx - 1));
{
  const ol = $('#prog ol');
  PLAY.forEach((p, i) => { const li = document.createElement('li'); li.innerHTML = `<b>${p.act}</b><span>${p.title}</span>`; li.addEventListener('click', () => { $('#prog').classList.remove('open'); if (i !== sceneIdx) goTo(i); }); ol.appendChild(li); });
  $('#progBtn').addEventListener('click', () => $('#prog').classList.toggle('open'));
}

// ------------------------------------------------------------------ go
addEventListener('resize', layout);
layout();
applyLight('morning');
renderer.shadowMap.needsUpdate = true; schedule();
DATA = await (await fetch('data/scenes.json')).json();
window.__teatre = { goTo, poke: (i) => current && poke(current.figs[i]), get current() { return current; }, setSeat: (x, y = 0) => { seatX = x; seatY = y; updateCamera(); }, setZoom: (z) => { zoom = z; updateMinor(); updateCamera(); }, card: showCard, signAt: (name) => { const o = current.pickables.find((m) => m.userData.name === name); if (!o) return null; o.geometry.computeBoundingBox(); const v = o.geometry.boundingBox.getCenter(new THREE.Vector3()); o.localToWorld(v); v.project(camera); return [Math.round((v.x + 1) / 2 * innerWidth), Math.round((1 - v.y) / 2 * innerHeight)]; }, build: async (i) => { const t = performance.now(); await buildSet(i); return Math.round(performance.now() - t); }, curtain: (v) => { curtainU.uLift.value = v; schedule(); } };
await goTo(0, true);
