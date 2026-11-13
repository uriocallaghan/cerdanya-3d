// Geography, data loading and CPU-side samplers.
import * as THREE from '../vendor/three.module.min.js';

export const W = 1792, H = 1536;           // domain grid (z11 px), tiles x 1031..1037, y 754..759
export const PX = 56.37;                   // metres per grid px
export const EXAG = 1.6;                   // vertical exaggeration
export const TX0 = 1031, TY0 = 754;
export const WORLD_W = W * PX, WORLD_H = H * PX;
// the cover grid (z12) spans grid px 256..1536 × 256..1280
export const COVER = { x0: 256 / W, y0: 256 / H, sx: 1280 / W, sy: 1024 / H, w: 2560, h: 2048 };

export function lngLatToGrid(lng, lat) {
  const n = 256 * 2048;
  const px = (lng + 180) / 360 * n;
  const s = Math.sin(lat * Math.PI / 180);
  const py = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  return [px - TX0 * 256, py - TY0 * 256];
}
export const gridToWorld = (gx, gy) => [(gx - W / 2) * PX, (gy - H / 2) * PX];
export const worldToGrid = (x, z) => [x / PX + W / 2, z / PX + H / 2];
export function lngLatToWorld(lng, lat) { const [gx, gy] = lngLatToGrid(lng, lat); return gridToWorld(gx, gy); }

async function pixels(url) {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0);
  const d = g.getImageData(0, 0, bmp.width, bmp.height);
  bmp.close?.();
  return d;
}

export class World {
  async load(renderer, onStep = () => {}) {
    const [ter, mask, cover, water, places, mini] = await Promise.all([
      pixels('./data/terrain.webp'), pixels('./data/mask.webp'), pixels('./data/cover.webp'), pixels('./data/water.webp'),
      fetch('/data/places.geojson').then((r) => r.json()),
      new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = './data/mini.webp'; }),
    ]);
    onStep();
    const n = W * H;
    this.height = new Float32Array(n);
    this.light = new Uint8Array(n);
    this.mask = new Uint8Array(n);
    const aux = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      const r = ter.data[i * 4], g = ter.data[i * 4 + 1];
      this.height[i] = r * 256 + g;
      this.light[i] = ter.data[i * 4 + 2];
      this.mask[i] = mask.data[i * 4];
      aux[i * 4] = this.light[i]; aux[i * 4 + 1] = this.mask[i]; aux[i * 4 + 3] = 255;
    }
    // height texture: float if linear-filterable, else half float
    const gl = renderer.getContext();
    const floatLinear = !!gl.getExtension('OES_texture_float_linear');
    let hTex;
    if (floatLinear) hTex = new THREE.DataTexture(this.height, W, H, THREE.RedFormat, THREE.FloatType);
    else {
      const half = new Uint16Array(n);
      for (let i = 0; i < n; i++) half[i] = THREE.DataUtils.toHalfFloat(this.height[i]);
      hTex = new THREE.DataTexture(half, W, H, THREE.RedFormat, THREE.HalfFloatType);
    }
    hTex.magFilter = hTex.minFilter = THREE.LinearFilter;
    hTex.wrapS = hTex.wrapT = THREE.ClampToEdgeWrapping;
    hTex.generateMipmaps = false; hTex.needsUpdate = true;
    this.hTex = hTex;
    const auxTex = new THREE.DataTexture(aux, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
    auxTex.magFilter = THREE.LinearFilter; auxTex.minFilter = THREE.LinearMipmapLinearFilter; auxTex.generateMipmaps = true; auxTex.needsUpdate = true;
    this.auxTex = auxTex;

    // cover (forest, fields, rock) + water
    const cw = cover.width, chh = cover.height, cn = cw * chh;
    const cov = new Uint8Array(cn * 4);
    this.forest = new Uint8Array(cn); this.field = new Uint8Array(cn); this.rock = new Uint8Array(cn); this.water = new Uint8Array(cn);
    for (let i = 0; i < cn; i++) {
      const r = cover.data[i * 4], g = cover.data[i * 4 + 1], b = cover.data[i * 4 + 2], w = water.data[i * 4];
      cov[i * 4] = r; cov[i * 4 + 1] = g; cov[i * 4 + 2] = b; cov[i * 4 + 3] = w;
      this.forest[i] = r; this.field[i] = g; this.rock[i] = b; this.water[i] = w;
    }
    // village grounds -> aux.b at domain resolution (2×2 cover px per domain px)
    for (let y = 0; y < chh; y += 2) for (let x = 0; x < cw; x += 2) {
      const u = (water.data[(y * cw + x) * 4 + 1] + water.data[(y * cw + x + 1) * 4 + 1] + water.data[((y + 1) * cw + x) * 4 + 1] + water.data[((y + 1) * cw + x + 1) * 4 + 1]) >> 2;
      const di = ((y >> 1) + 256) * W + (x >> 1) + 256;
      aux[di * 4 + 2] = u;
    }
    auxTex.needsUpdate = true;
    const covTex = new THREE.DataTexture(cov, cw, chh, THREE.RGBAFormat, THREE.UnsignedByteType);
    covTex.magFilter = THREE.LinearFilter; covTex.minFilter = THREE.LinearMipmapLinearFilter; covTex.generateMipmaps = true;
    covTex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    covTex.needsUpdate = true;
    this.coverTex = covTex;
    this.cw = cw; this.ch = chh;
    this.miniImg = mini;

    // places
    this.places = places.features.map((f) => {
      const p = f.properties; const [lng, lat] = f.geometry.coordinates;
      const [x, z] = lngLatToWorld(lng, lat);
      const ground = this.heightAt(x, z);
      return { name: p.name, kind: p.kind, priority: p.priority || 1, desc: p.description || '', alt: p.altitude ?? Math.round(ground / 5) * 5, lng, lat, x, z, ground };
    });
    // landmarks: summits, the Cadí wall and the river, lettered like the villages
    const marks = [
      ['Serra del Cadí', 1.705, 42.287, 2550, 'La gran muralla calcària que tanca la Cerdanya pel sud: un mur de roca pàl·lida damunt de boscos foscos de pi negre, que al matí queda a l’ombra.'],
      ['Puigmal', 2.1167, 42.3831, 2910, 'El cim arrodonit que vigila la plana des de l’est, amb tarteres i prats alpins on pasturen ramats a l’estiu.'],
      ['Puig Carlit', 1.9311, 42.5703, 2921, 'El sostre del Carlit, envoltat d’estanys d’alta muntanya com el de Lanós i les Bulloses.'],
      ['Puigpedrós', 1.7894, 42.4853, 2914, 'Cim de la carena de la Tosa, entre Meranges i la Cerdanya francesa, amb estanys glacials als seus peus.'],
      ['riu Segre', 1.758, 42.372, null, 'El riu de la Cerdanya: neix a l’est, travessa la plana de Llívia a Martinet i dibuixa meandres entre prats i fileres de freixes.'],
      ['riu Segre', 1.955, 42.448, null, 'El Segre a tocar de Puigcerdà, abans d’entrar a la plana ample de la Baixa Cerdanya.'],
    ];
    for (const [name, lng, lat, alt, desc] of marks) {
      const [x, z] = lngLatToWorld(lng, lat);
      const ground = this.heightAt(x, z);
      this.places.push({ name, kind: alt ? 'peak' : 'river', priority: alt ? 3 : 2, landmark: true, desc, alt: alt ?? Math.round(ground), lng, lat, x, z, ground });
    }
    onStep();
    return this;
  }
  // bilinear real height (m) at world x,z
  heightAt(x, z) {
    let gx = x / PX + W / 2 - 0.5, gy = z / PX + H / 2 - 0.5;
    gx = Math.max(0, Math.min(W - 1.001, gx)); gy = Math.max(0, Math.min(H - 1.001, gy));
    const x0 = gx | 0, y0 = gy | 0, ax = gx - x0, ay = gy - y0, i = y0 * W + x0, h = this.height;
    return (h[i] * (1 - ax) + h[i + 1] * ax) * (1 - ay) + (h[i + W] * (1 - ax) + h[i + W + 1] * ax) * ay;
  }
  maskAt(x, z) {
    const gx = Math.max(0, Math.min(W - 1, Math.round(x / PX + W / 2 - 0.5))), gy = Math.max(0, Math.min(H - 1, Math.round(z / PX + H / 2 - 0.5)));
    return this.mask[gy * W + gx] / 255;
  }
  lightAt(x, z) {
    const gx = Math.max(0, Math.min(W - 1, Math.round(x / PX + W / 2 - 0.5))), gy = Math.max(0, Math.min(H - 1, Math.round(z / PX + H / 2 - 0.5)));
    return this.light[gy * W + gx] / 255;
  }
  // cover sample index for world x,z (or -1 outside)
  coverIndex(x, z) {
    const gx = x / PX + W / 2, gy = z / PX + H / 2;
    const cx = Math.floor((gx - 256) * 2), cy = Math.floor((gy - 256) * 2);
    if (cx < 0 || cy < 0 || cx >= this.cw || cy >= this.ch) return -1;
    return cy * this.cw + cx;
  }
  coverToWorld(cx, cy) { return gridToWorld(cx / 2 + 256, cy / 2 + 256); }
}
