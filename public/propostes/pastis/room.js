// The bakery around the cake: window light, porcelain cake stand, paper doily,
// gingham tablecloth (blurring with distance) and a soft, out-of-focus kitchen behind.
import * as THREE from 'three';
import { rng } from './util.js';

export const TABLE_Y = -1.72;
export const LIGHT_DIR = new THREE.Vector3(-0.72, 0.64, 0.12).normalize();

export function makeLights(scene) {
  const key = new THREE.DirectionalLight(0xffe9c8, 3.4);
  key.position.copy(LIGHT_DIR).multiplyScalar(30);
  key.castShadow = true;
  const sc = key.shadow.camera;
  sc.left = -8.5; sc.right = 8.5; sc.top = 8.5; sc.bottom = -8.5; sc.near = 5; sc.far = 60;
  key.shadow.bias = -0.0003; key.shadow.normalBias = 0.012;
  scene.add(key, key.target);
  const hemi = new THREE.HemisphereLight(0xfff1de, 0x8f9cd6, 0.38);
  scene.add(hemi);
  // a white card in front of the cake, as in a food photo: warm bounce on the cut faces
  const fill = new THREE.DirectionalLight(0xffeee0, 0.5);
  fill.position.set(4, 6, 16);
  scene.add(fill);
  return { key, hemi, fill };
}

// small bright room for reflections in glossy icing, porcelain and the knife
export function makeEnv(renderer) {
  const env = new THREE.Scene();
  const box = new THREE.Mesh(new THREE.BoxGeometry(30, 16, 30), new THREE.MeshBasicMaterial({ side: THREE.BackSide, vertexColors: true }));
  const pos = box.geometry.attributes.position, col = [];
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const c = y > 0 ? new THREE.Color(1.0, 0.92, 0.8) : new THREE.Color(0.6, 0.66, 0.85);
    col.push(c.r, c.g, c.b);
  }
  box.geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  box.position.y = 5;
  env.add(box);
  const win = new THREE.Mesh(new THREE.PlaneGeometry(9, 7), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 8.2, 7) }));
  win.position.copy(LIGHT_DIR).multiplyScalar(13); win.lookAt(0, 0, 0);
  env.add(win);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(1.4, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.6, 2) }));
  lamp.position.set(6, 11, 8); env.add(lamp);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(env, 0.035);
  pm.dispose();
  return rt.texture;
}

// ---------- porcelain cake stand with a scalloped rim
export function makeStand() {
  const R = 6.15;
  const prof = [
    [0.0, 0.0], [R - 0.15, 0.0], [R, 0.025], [R + 0.08, 0.075], [R + 0.13, 0.06], [R + 0.12, -0.03], [R + 0.05, -0.1],
    [R - 0.3, -0.16], [2.0, -0.2], [1.0, -0.24], [0.75, -0.32], [0.58, -0.55], [0.5, -0.85], [0.56, -1.05], [0.72, -1.2],
    [0.95, -1.35], [1.6, -1.52], [2.25, -1.62], [2.4, -1.66], [2.38, TABLE_Y + 0.004], [0.0, TABLE_Y + 0.004],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(prof, 160);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), y = p.getY(i), r = Math.hypot(x, z);
    if (r > R - 0.4 && y > -0.18) {
      const a = Math.atan2(z, x);
      const sc = Math.pow(Math.abs(Math.cos(a * 15)), 0.6) * 0.09 * Math.min(1, (r - (R - 0.4)) / 0.4);
      const k = (r + sc) / r; p.setX(i, x * k); p.setZ(i, z * k);
    }
  }
  g.computeVertexNormals();
  const m = new THREE.MeshPhysicalMaterial({ color: 0xfbf4ec, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08, sheen: 0.2, sheenColor: new THREE.Color('#ffffff') });
  const mesh = new THREE.Mesh(g, m);
  mesh.castShadow = true; mesh.receiveShadow = true;
  // a thin gold line along the rim
  const ring = new THREE.Mesh(new THREE.TorusGeometry(R + 0.055, 0.012, 6, 220), new THREE.MeshStandardMaterial({ color: 0xd9b25a, metalness: 1, roughness: 0.3 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = -0.045;
  const grp = new THREE.Group(); grp.add(mesh, ring);
  return grp;
}

// ---------- paper lace doily
export function makeDoily(radius = 5.9) {
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'); const C = S / 2, k = S / 2 / radius;
  g.fillStyle = '#fffdf8';
  g.beginPath();
  const n = 72;
  for (let i = 0; i <= n * 8; i++) {
    const a = (i / (n * 8)) * Math.PI * 2;
    const r = (radius - 0.12 + 0.1 * Math.pow(Math.abs(Math.sin((a * n) / 2)), 0.5)) * k;
    i ? g.lineTo(C + Math.cos(a) * r, C + Math.sin(a) * r) : g.moveTo(C + Math.cos(a) * r, C + Math.sin(a) * r);
  }
  g.fill();
  g.globalCompositeOperation = 'destination-out';
  const ring = (rr, count, size, shape) => {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const x = C + Math.cos(a) * rr * k, y = C + Math.sin(a) * rr * k;
      g.save(); g.translate(x, y); g.rotate(a);
      g.beginPath();
      if (shape === 'petal') g.ellipse(0, 0, size * k * 1.6, size * k * 0.6, 0, 0, Math.PI * 2);
      else g.arc(0, 0, size * k, 0, Math.PI * 2);
      g.fill(); g.restore();
    }
  };
  ring(radius - 0.25, 72, 0.045, 'dot');
  ring(radius - 0.48, 48, 0.09, 'petal');
  ring(radius - 0.72, 96, 0.03, 'dot');
  ring(radius - 0.9, 36, 0.1, 'petal');
  ring(radius - 1.15, 72, 0.035, 'dot');
  g.globalCompositeOperation = 'source-over';
  // embossed line rings
  g.strokeStyle = 'rgba(220,205,190,0.55)'; g.lineWidth = 2;
  for (const rr of [radius - 0.36, radius - 0.6, radius - 1.02]) { g.beginPath(); g.arc(C, C, rr * k, 0, Math.PI * 2); g.stroke(); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const m = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, roughness: 0.95, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 128), m);
  mesh.rotation.x = -Math.PI / 2; mesh.position.y = 0.004;
  mesh.receiveShadow = true;
  return mesh;
}

// ---------- gingham tablecloth: texture bias grows with distance for a soft depth of field
export function makeTable(maxAniso) {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#fbf6ee'; g.fillRect(0, 0, S, S);
  const col = 'rgba(92, 146, 212, 0.5)';
  g.fillStyle = col; g.fillRect(0, 0, S / 2, S); g.fillRect(0, 0, S, S / 2);
  // weave
  const r = rng(7);
  for (let i = 0; i < 2600; i++) {
    const x = r() * S, y = r() * S; g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(30,40,90,0.06)';
    g.fillRect(x, y, r() < 0.5 ? 3 : 1, r() < 0.5 ? 1 : 3);
  }
  for (let y = 0; y < S; y += 2) { g.fillStyle = 'rgba(0,0,0,0.025)'; g.fillRect(0, y, S, 1); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = maxAniso;
  const CHECK = 0.95, TW = 36, TD = 38, TZ = -2, DROP = 10;
  tex.repeat.set(1 / CHECK, 1 / CHECK);
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix*vec4(position,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <map_fragment>', `
float dist = length(vWp.xz);
float bias = clamp((dist - 7.0) / 3.2, 0.0, 7.0);
vec4 sampledDiffuseColor = texture( map, vMapUv, bias );
diffuseColor *= sampledDiffuseColor;
diffuseColor.rgb *= 0.97 + 0.03 * sin(vWp.x * 0.35 + sin(vWp.z * 0.2) * 2.0);`);
  };
  // the cloth uses world-scaled UVs so the checks run continuously over the edge and down the drop
  const geo = new THREE.BufferGeometry();
  const P = [], N = [], UVs = [], I = [];
  const quad = (a, b, c, d, n) => { const k = P.length / 3; for (const v of [a, b, c, d]) { P.push(...v); N.push(...n); } I.push(k, k + 1, k + 2, k, k + 2, k + 3); };
  const x0 = -TW / 2, x1 = TW / 2, z0 = TZ - TD / 2, z1 = TZ + TD / 2, y = TABLE_Y, yd = TABLE_Y - DROP;
  quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0]);
  quad([x1, yd, z0], [x0, yd, z0], [x0, y, z0], [x1, y, z0], [0, 0, -1]);
  quad([x1, yd, z1], [x0, yd, z1], [x0, y, z1], [x1, y, z1], [0, 0, 1]);
  quad([x0, yd, z1], [x0, yd, z0], [x0, y, z0], [x0, y, z1], [-1, 0, 0]);
  quad([x1, yd, z0], [x1, yd, z1], [x1, y, z1], [x1, y, z0], [1, 0, 0]);
  for (let i = 0; i < P.length; i += 3) {
    const nx = N[i], nz = N[i + 2];
    if (N[i + 1] > 0.5) UVs.push(P[i], -P[i + 2]);
    else if (Math.abs(nz) > 0.5) UVs.push(P[i], P[i + 1]);
    else UVs.push(P[i + 2], P[i + 1]);
    void nx;
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(UVs, 2));
  geo.setIndex(I);
  const mesh = new THREE.Mesh(geo, m);
  mesh.receiveShadow = true;
  return mesh;
}

export const FLOOR_Y = TABLE_Y - 25;
export function makeFloor() {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const r = rng(4);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    g.fillStyle = `hsl(${16 + r() * 8}, ${48 + r() * 10}%, ${62 + r() * 8}%)`;
    g.fillRect(x * 32 + 1, y * 32 + 1, 30, 30);
  }
  g.fillStyle = '#efe3d3';
  for (let k = 0; k <= 4; k++) { g.fillRect(k * 32 - 1, 0, 2, S); g.fillRect(0, k * 32 - 1, S, 2); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 });
  m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', 'vec4 sampledDiffuseColor = texture( map, vMapUv, 4.0 ); diffuseColor *= sampledDiffuseColor;'); };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), m);
  mesh.rotation.x = -Math.PI / 2; mesh.position.y = FLOOR_Y;
  return mesh;
}

// ---------- the kitchen behind: painted small and soft, wrapped on a far cylinder
export function makeKitchen() {
  const W = 1024, H = 320, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const r = rng(21);
  const wall = g.createLinearGradient(0, 0, 0, H);
  wall.addColorStop(0, '#f4dcc0'); wall.addColorStop(0.6, '#f7e4cb'); wall.addColorStop(1, '#f0d4b8');
  g.fillStyle = wall; g.fillRect(0, 0, W, H);
  // window azimuth from the light direction (u = angle around the cylinder)
  const az = Math.atan2(LIGHT_DIR.z, LIGHT_DIR.x);
  const uOf = (a) => ((((-a / (Math.PI * 2)) + 0.25) % 1) + 1) % 1; // matches cylinder uv orientation below
  const wx = uOf(az + 1.25) * W; // the window sits a little north of the light so it shows behind the cake
  const counterY = H * 0.48;
  // tiles below the shelves
  g.fillStyle = '#f8f3ec'; g.fillRect(0, H * 0.3, W, counterY - H * 0.3);
  g.strokeStyle = 'rgba(200,185,165,0.6)'; g.lineWidth = 1;
  for (let y = H * 0.3; y < counterY; y += 9) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  for (let x = 0; x < W; x += 9) { g.beginPath(); g.moveTo(x, H * 0.3); g.lineTo(x, counterY); g.stroke(); }
  // counter and pastel cabinets
  g.fillStyle = '#c08a5a'; g.fillRect(0, counterY, W, 10);
  for (let x = 0; x < W; x += 64) {
    g.fillStyle = ['#f6dccb', '#f3d2c4', '#f8e4cf'][(x / 64) % 3];
    g.fillRect(x + 2, counterY + 12, 60, H - counterY - 12);
    g.fillStyle = '#e9d9b0'; g.fillRect(x + 28, counterY + 22, 8, 3);
  }
  // shelves with jars, bowls, copper pans
  for (const sy of [H * 0.12, H * 0.26]) {
    g.fillStyle = '#b98455'; g.fillRect(0, sy, W, 5);
    for (let x = 6; x < W; x += 10 + r() * 22) {
      if (Math.abs(x - wx) < 120) continue;
      const kind = r();
      const hh = 14 + r() * 18, ww = 9 + r() * 12;
      if (kind < 0.55) {
        g.fillStyle = ['#f6c6cf', '#f9e3a6', '#cfe7c6', '#d9cdf2', '#fbd7b5', '#c9e4f2'][(r() * 6) | 0];
        g.beginPath(); g.roundRect(x, sy - hh, ww, hh, 3); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(x + 2, sy - hh + 3, 2, hh - 6);
        g.fillStyle = '#d9b07a'; g.fillRect(x - 1, sy - hh - 3, ww + 2, 4);
      } else if (kind < 0.8) {
        g.fillStyle = ['#ffffff', '#f2efe9', '#f7dede'][(r() * 3) | 0];
        g.beginPath(); g.ellipse(x + ww, sy - 6, ww, 6, 0, 0, Math.PI * 2); g.fill();
      } else {
        g.fillStyle = '#c47a45'; g.beginPath(); g.arc(x + 10, sy - 30, 11, 0, Math.PI * 2); g.fill();
        g.fillStyle = 'rgba(255,220,180,0.5)'; g.beginPath(); g.arc(x + 7, sy - 33, 4, 0, Math.PI * 2); g.fill();
      }
    }
  }
  // festive bunting along the top
  for (let x = 0; x < W; x += 22) {
    const y = 20 + Math.sin((x / W) * Math.PI * 12) * 6;
    g.fillStyle = ['#f4a7b9', '#fbe08a', '#a8dcc0', '#b9c8f2', '#f8c49a'][(x / 22) % 5];
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + 16, y + 1); g.lineTo(x + 8, y + 18); g.fill();
  }
  // the window: bright, with muslin curtains and pots of herbs on the sill
  const ww = 260, wh = 150, wy = H * 0.03;
  for (const dx of [-W, 0, W]) {
    const x0 = wx - ww / 2 + dx;
    const glow = g.createRadialGradient(x0 + ww / 2, wy + wh / 2, 10, x0 + ww / 2, wy + wh / 2, ww);
    glow.addColorStop(0, 'rgba(255,250,235,0.9)'); glow.addColorStop(1, 'rgba(255,245,225,0)');
    g.fillStyle = glow; g.fillRect(x0 - ww, wy - wh, ww * 3, wh * 3);
    g.fillStyle = '#fffdf6'; g.fillRect(x0, wy, ww, wh);
    // a hint of garden outside
    const sky = g.createLinearGradient(0, wy, 0, wy + wh);
    sky.addColorStop(0, '#e9f4ff'); sky.addColorStop(0.6, '#fbfff2'); sky.addColorStop(1, '#d9efb8');
    g.fillStyle = sky; g.fillRect(x0 + 6, wy + 6, ww - 12, wh - 12);
    g.fillStyle = '#ffffff'; g.fillRect(x0 + ww / 2 - 3, wy, 6, wh); g.fillRect(x0, wy + wh / 2 - 3, ww, 6);
    g.fillStyle = 'rgba(255,240,240,0.85)';
    g.beginPath(); g.moveTo(x0 - 18, wy - 6); g.quadraticCurveTo(x0 + 30, wy + wh * 0.5, x0 + 4, wy + wh + 6); g.lineTo(x0 - 18, wy + wh + 6); g.fill();
    g.beginPath(); g.moveTo(x0 + ww + 18, wy - 6); g.quadraticCurveTo(x0 + ww - 30, wy + wh * 0.5, x0 + ww - 4, wy + wh + 6); g.lineTo(x0 + ww + 18, wy + wh + 6); g.fill();
    g.fillStyle = '#e6d2b8'; g.fillRect(x0 - 10, wy + wh, ww + 20, 8);
    for (let k = 0; k < 4; k++) {
      const px = x0 + 30 + k * 55;
      g.fillStyle = '#d98c63'; g.fillRect(px - 9, wy + wh - 14, 18, 14);
      g.fillStyle = ['#7fbf6a', '#94cc78', '#6fb062', '#a7d37f'][k];
      g.beginPath(); g.arc(px, wy + wh - 22, 13, 0, Math.PI * 2); g.fill();
      if (k % 2) { g.fillStyle = '#f39bb0'; g.beginPath(); g.arc(px + 4, wy + wh - 28, 4, 0, Math.PI * 2); g.fill(); }
    }
  }
  // blur: shrink and grow back (works everywhere, no ctx.filter needed)
  const s = document.createElement('canvas'); s.width = W / 4; s.height = H / 4;
  const sg = s.getContext('2d'); sg.imageSmoothingQuality = 'high'; sg.drawImage(c, 0, 0, s.width, s.height);
  g.clearRect(0, 0, W, H); g.imageSmoothingQuality = 'high'; g.drawImage(s, 0, 0, W, H);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping;
  const RAD = 62, HH = 50;
  const geo = new THREE.CylinderGeometry(RAD, RAD, HH, 96, 1, true);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, color: new THREE.Color(1.05, 1.0, 0.96), fog: false }));
  mesh.position.y = TABLE_Y - 25 + HH / 2;
  mesh.rotation.y = 0;
  return mesh;
}

// ---------- out-of-focus props on the far side of the table (painted, pre-blurred billboards)
export function makeProps() {
  const grp = new THREE.Group();
  const paint = (w, h, fn) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); fn(g, w, h);
    // out of focus: a real blur where canvas filters exist, otherwise repeated down/up sampling
    const o = document.createElement('canvas'); o.width = w; o.height = h;
    const og = o.getContext('2d');
    if ('filter' in og) { og.filter = `blur(${Math.round(w / 26)}px)`; og.drawImage(c, 0, 0); }
    if (!('filter' in og) || og.filter === 'none') {
      let src = c;
      for (const k of [2, 4, 8]) { const s = document.createElement('canvas'); s.width = w / k; s.height = h / k; const sg = s.getContext('2d'); sg.imageSmoothingQuality = 'high'; sg.drawImage(src, 0, 0, s.width, s.height); src = s; }
      og.imageSmoothingQuality = 'high'; og.drawImage(src, 0, 0, w, h);
    }
    const t = new THREE.CanvasTexture(o); t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  const blob = (g, x, y, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  const vase = paint(256, 384, (g, w, h) => {
    for (let i = 0; i < 26; i++) { const a = -Math.PI / 2 + (Math.sin(i * 7.3) * 0.9); const d = 60 + (i * 37) % 70; blob(g, w / 2 + Math.cos(a) * d, 150 + Math.sin(a) * d, 13, ['#7fbf6a', '#9ad07a', '#5f9e55'][i % 3]); }
    for (let i = 0; i < 22; i++) { const a = -Math.PI / 2 + Math.sin(i * 3.1) * 1.0; const d = 50 + (i * 53) % 80; blob(g, w / 2 + Math.cos(a) * d, 140 + Math.sin(a) * d, 12, ['#ffffff', '#f04d4d', '#ffffff', '#c7a8f0', '#ffd23f'][i % 5]); }
    g.fillStyle = '#f4f7fb'; g.beginPath(); g.moveTo(80, 200); g.quadraticCurveTo(40, 300, 70, 384); g.lineTo(186, 384); g.quadraticCurveTo(216, 300, 176, 200); g.fill();
    g.fillStyle = '#8fb7e6'; g.fillRect(60, 300, 136, 10);
  });
  const jar = paint(192, 256, (g, w, h) => {
    g.fillStyle = 'rgba(235,245,250,0.9)'; g.beginPath(); g.roundRect(30, 50, 132, 206, 24); g.fill();
    for (let i = 0; i < 30; i++) blob(g, 50 + (i * 37) % 95, 110 + ((i * 53) % 130), 14, ['#ffd1df', '#fff3c4', '#d7f0dd', '#e6dbfb'][i % 4]);
    g.fillStyle = '#e7c98f'; g.fillRect(24, 34, 144, 22);
  });
  const pot = paint(256, 256, (g, w, h) => {
    g.fillStyle = '#bfe6d2'; g.beginPath(); g.ellipse(128, 160, 92, 82, 0, 0, 7); g.fill();
    g.fillRect(200, 120, 50, 18); g.beginPath(); g.ellipse(128, 82, 40, 14, 0, 0, 7); g.fill();
    blob(g, 128, 62, 12, '#bfe6d2'); g.fillStyle = 'rgba(255,255,255,0.6)'; g.beginPath(); g.ellipse(95, 135, 18, 34, 0.4, 0, 7); g.fill();
  });
  const bread = paint(320, 192, (g, w, h) => {
    g.fillStyle = '#c99a62'; g.beginPath(); g.roundRect(20, 90, 280, 100, 30); g.fill();
    for (let i = 0; i < 5; i++) { g.fillStyle = ['#e2a65c', '#d9944a', '#eab06a'][i % 3]; g.beginPath(); g.ellipse(70 + i * 46, 86, 34, 24, -0.3 + i * 0.15, 0, 7); g.fill(); }
  });
  const bottle = paint(128, 320, (g, w, h) => {
    g.fillStyle = '#fbfbf8'; g.beginPath(); g.roundRect(24, 110, 80, 210, 18); g.fill(); g.fillRect(44, 40, 40, 80);
    g.fillStyle = '#f39bb0'; g.fillRect(40, 30, 48, 16); g.fillStyle = '#9fd2f5'; g.fillRect(24, 200, 80, 40);
  });
  const glow = paint(256, 256, (g, w, h) => { const r = g.createRadialGradient(128, 128, 0, 128, 128, 128); r.addColorStop(0, 'rgba(255,248,230,0.9)'); r.addColorStop(1, 'rgba(255,248,230,0)'); g.fillStyle = r; g.fillRect(0, 0, w, h); });
  const put = (t, x, z, hgt, asp, op = 1) => {
    const m = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, opacity: op, color: new THREE.Color(1.0, 0.97, 0.94) });
    const s = new THREE.Sprite(m); s.center.set(0.5, 0); s.scale.set(hgt * asp, hgt, 1); s.position.set(x, TABLE_Y, z); grp.add(s);
  };
  put(vase, -8.5, -15, 9.5, 256 / 384);
  put(jar, -3.6, -17.5, 4.6, 192 / 256);
  put(pot, 3.2, -16.5, 5.0, 1);
  put(bread, 9.0, -14.5, 4.6, 320 / 192);
  put(bottle, 0.4, -20, 6.2, 128 / 320);
  put(jar, 13.5, -19, 4.2, 192 / 256);
  put(pot, -14, -19, 4.6, 1);
  for (let i = 0; i < 9; i++) put(glow, -16 + i * 4.2 + Math.sin(i * 3.1) * 2, -23 - (i % 3) * 2, 1.6 + (i % 3) * 0.8, 1, 0.55);
  return grp;
}

// ---------- dessert plate on the cloth (the slice is served here)
export function makePlate() {
  const R = 1.75;
  const prof = [[0, 0.05], [R - 0.55, 0.05], [R - 0.35, 0.09], [R - 0.1, 0.16], [R, 0.18], [R + 0.02, 0.15], [R - 0.1, 0.1], [R - 0.6, 0.03], [0.7, 0.03], [0.65, 0.01], [0, 0.01]].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(prof, 96);
  g.computeVertexNormals();
  const m = new THREE.MeshPhysicalMaterial({ color: '#fdf8f2', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(g, m); mesh.castShadow = true; mesh.receiveShadow = true;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R - 0.04, 0.012, 6, 120), new THREE.MeshStandardMaterial({ color: '#f29ab6', roughness: 0.4 }));
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.175;
  const grp = new THREE.Group(); grp.add(mesh, rim);
  grp.userData.top = 0.05;
  return grp;
}

// ---------- a little silver cake fork
export function makeFork() {
  const m = new THREE.MeshStandardMaterial({ color: '#f2f2f6', metalness: 1, roughness: 0.18 });
  const grp = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 1.1, 4, 10), m);
  handle.rotation.z = Math.PI / 2; handle.scale.set(1, 1, 0.35); handle.position.set(-0.75, 0.03, 0);
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.025, 0.2), m); neck.position.set(-0.05, 0.03, 0);
  grp.add(handle, neck);
  for (let k = 0; k < 4; k++) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.022, 0.035), m); t.position.set(0.36, 0.03, -0.075 + k * 0.05); grp.add(t); }
  grp.traverse((o) => { o.castShadow = true; });
  return grp;
}
