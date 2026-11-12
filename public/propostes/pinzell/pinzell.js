// Pinzell — la Cerdanya pintada en directe.
//
// MapLibre dibuixa la vall en 3D (el «model»): relleu, ortofoto pujada de
// color i, al damunt, una imatge cuita amb la paleta per alçada i la llum de
// tarda (ombres projectades, tres valors). Ningú no veu mai aquest dibuix: a cada fotograma el pintor (pintor.js) el repinta a pinzellades,
// hi posa tinta, cel i gra de paper. Els noms dels pobles són DOM per sobre.
import { Pintor } from './pintor.js';

/* global maplibregl */
const BOUNDS = [1.55, 42.25, 2.19, 42.65];
const params = new URLSearchParams(location.search);
// Dos motors: «compartit» pinta dins del mateix context WebGL de MapLibre
// (cap còpia entre contextos); «copia» pinta en un segon canvas i hi puja el
// del model amb texImage2D.
const motor = params.get('motor') === 'copia' ? 'copia' : 'compartit';
document.documentElement.dataset.motor = motor;
const DPR = Math.min(window.devicePixelRatio || 1, Number(params.get('dpr')) || 2);
const CLEAR = 'rgba(0,0,0,0)';

const DEM = `${new URL('./dem/', import.meta.url).href}{z}/{x}/{y}.webp`;

const ramp = (stops) => ['interpolate', ['linear'], ['elevation'], ...stops.flat()];
const style = {
  version: 8,
  // Tot el que va sota el relleu es pinta un cop per tessel·la: res de foses.
  transition: { duration: 0, delay: 0 },
  sources: {
    // El relleu estès cap enfora (scripts/propostes/pinzell/bake-dem.mjs): la
    // vall acaba en un full net, sense paret; el gruix de terra el pinta el pintor.
    terrain: { type: 'raster-dem', tiles: [DEM], bounds: BOUNDS, tileSize: 256, encoding: 'terrarium', maxzoom: 11 },
    // El mateix relleu tallat just per dins del contorn: fa de màscara i de
    // paleta per alçada.
    relief: { type: 'raster-dem', tiles: ['/tiles/v2/inset/{z}/{x}/{y}.webp'], bounds: BOUNDS, tileSize: 256, encoding: 'terrarium', maxzoom: 11 },
    // La llum del quadre, cuita fora de línia (scripts/propostes/pinzell/bake-light.mjs):
    // sol de tarda, ombres projectades, tres valors.
    llum: {
      type: 'image',
      url: new URL('./llum.webp', import.meta.url).href,
      coordinates: [[1.5483856201171875, 42.651131867449], [2.1917724609375, 42.651131867449], [2.1917724609375, 42.24885170072095], [1.5483856201171875, 42.24885170072095]],
    },
    imagery: { type: 'raster', tiles: ['/tiles/v2/imagery/{z}/{x}/{y}.webp'], bounds: BOUNDS, tileSize: 256, maxzoom: 14 },
  },
  layers: [
    { id: 'fons', type: 'background', paint: { 'background-color': CLEAR } },
    // Sota la foto, els verds per alçada: si una foto encara no ha arribat,
    // el pintor ja té color.
    {
      id: 'verds-sota',
      type: 'color-relief',
      source: 'relief',
      paint: { 'color-relief-color': ramp(greens(1)), 'color-relief-opacity': 1 },
    },
    {
      id: 'foto',
      type: 'raster',
      source: 'imagery',
      paint: {
        'raster-saturation': 0.45,
        'raster-contrast': 0.12,
        'raster-brightness-min': 0.16,
        'raster-brightness-max': 1,
        'raster-fade-duration': 0,
        'raster-resampling': 'linear',
      },
    },
    // La paleta i la llum, cuites en una sola imatge.
    { id: 'llum', type: 'raster', source: 'llum', paint: { 'raster-fade-duration': 0, 'raster-resampling': 'linear' } },
  ],
  terrain: { source: 'terrain', exaggeration: 2 },
};

function greens(alpha) {
  const c = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${alpha})`;
  };
  return [
    [0, CLEAR],
    [850, 'rgba(184,214,106,0)'],
    [900, c('#b4d466')],
    [1150, c('#bcd96c')],
    [1300, c('#8fc65a')],
    [1500, c('#5fae5a')],
    [1750, c('#2f7a50')],
    [2050, c('#1f5f48')],
    [2250, c('#7fa860')],
    [2400, c('#a9a6c2')],
    [2650, c('#c9c6de')],
    [2800, c('#ffffff')],
    [3200, c('#ffffff')],
  ];
}

const avis = document.getElementById('avis');
const fail = (text) => {
  avis.textContent = text;
  avis.hidden = false;
  // Sense pintor no hi ha quadre: el model no s'ensenya mai tal qual.
  document.documentElement.dataset.motor = 'cap';
  document.documentElement.dataset.ready = 'true';
};

const map = new maplibregl.Map({
  container: 'model',
  style,
  center: [1.872, 42.423],
  zoom: 9,
  pitch: 55,
  bearing: -22,
  minZoom: 8,
  maxZoom: 14.2,
  maxPitch: 62,
  pixelRatio: DPR,
  attributionControl: false,
  fadeDuration: 0,
  renderWorldCopies: false,
  maxTileCacheZoomLevels: 4,
  canvasContextAttributes: { antialias: false, powerPreference: 'high-performance' },
});
// El centre no surt mai del territori.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
map.transformCameraUpdate = (next) => {
  const c = next.center;
  if (c.lng >= BOUNDS[0] && c.lng <= BOUNDS[2] && c.lat >= BOUNDS[1] && c.lat <= BOUNDS[3]) return {};
  return { center: new maplibregl.LngLat(clamp(c.lng, BOUNDS[0], BOUNDS[2]), clamp(c.lat, BOUNDS[1], BOUNDS[3])) };
};
map.touchZoomRotate.enable({ around: 'pinch' });
map.touchPitch.enable();
map.keyboard.enable();

/** Enquadra tota la vall, inclinada, tant en un mòbil dret com en un monitor. */
function home() {
  const w = map.getContainer().clientWidth;
  const h = map.getContainer().clientHeight;
  const portrait = h > w * 1.15;
  map.jumpTo({ center: [1.872, 42.42], zoom: 9, pitch: 55, bearing: -22 });
  const corners = [[BOUNDS[0], BOUNDS[1]], [BOUNDS[2], BOUNDS[1]], [BOUNDS[2], BOUNDS[3]], [BOUNDS[0], BOUNDS[3]]];
  for (let k = 0; k < 3; k++) {
    let x0 = 1e9;
    let x1 = -1e9;
    let y0 = 1e9;
    let y1 = -1e9;
    for (const c of corners) {
      const p = map.project(c);
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      y0 = Math.min(y0, p.y);
      y1 = Math.max(y1, p.y);
    }
    // En un mòbil dret la vall omple l'amplada i se'n surt una mica pels costats.
    const want = portrait ? w * FIT_W : Math.min(w * 0.8, h * 1.45);
    const zoom = map.getZoom() + Math.log2(want / (x1 - x0));
    const centre = map.unproject([(x0 + x1) / 2, h / 2 + ((y0 + y1) / 2 - h * FIT_Y)]);
    map.jumpTo({ center: centre, zoom });
  }
}
const FIT_W = 2.1;
const FIT_Y = 0.56;
home();

// MapLibre penja de cada tessel·la de relleu una faldilla de quilòmetres per
// tapar les juntes entre nivells de detall; sota una vall que sura, es veu.
// Aquí totes les tessel·les del relleu van al mateix nivell (no hi ha juntes
// per tapar) i la faldilla queda en no res.
map.on('style.load', () => {
  try {
    const source = map.getSource('terrain');
    source.calculateTileZoom = (centreZoom) => (centreZoom < 10 ? 10 : centreZoom + 0.5);
    const terrain = map.terrain;
    const frame = terrain.getMeshFrameDelta.bind(terrain);
    terrain.getMeshFrameDelta = (zoom) => frame(zoom) / 80;
  } catch (error) {
    console.warn('relleu:', error);
  }
});

// ── El pintor ───────────────────────────────────────────────────────────
const quadre = document.getElementById('quadre');
let pintor = null;
let frames = 0;
let paintMs = 0;
const mapCanvas = map.getCanvas();

function paintNow() {
  const t0 = performance.now();
  if (motor === 'copia') {
    if (quadre.width !== mapCanvas.width || quadre.height !== mapCanvas.height) {
      quadre.width = mapCanvas.width;
      quadre.height = mapCanvas.height;
    }
    pintor.resize(quadre.width, quadre.height);
    pintor.paint(mapCanvas, map.getBearing(), map.getPitch(), map.getZoom());
  } else {
    pintor.resize(mapCanvas.width, mapCanvas.height);
    pintor.paint(null, map.getBearing(), map.getPitch(), map.getZoom());
  }
  frames++;
  paintMs += performance.now() - t0;
  govern(t0);
}

// Si el mòbil no arriba a pintar prou de pressa mentre el mapa es mou, el
// pintor s'ho pren amb un pinzell més gros: menys píxels, mai menys pintura.
const LEVELS = [
  { dpr: 2, scale: 0.66, passes: 2 },
  { dpr: 1.5, scale: 0.66, passes: 2 },
  { dpr: 1.5, scale: 0.5, passes: 2 },
  { dpr: 1.25, scale: 0.5, passes: 1 },
];
let level = Math.max(0, Math.min(LEVELS.length - 1, Number(params.get('nivell')) || 0));
let lastFrame = 0;
let moving = 0;
let slow = 0;
function applyLevel() {
  const q = LEVELS[level];
  const dpr = Math.min(window.devicePixelRatio || 1, q.dpr, DPR);
  pintor.dpr = dpr;
  pintor.passes = q.passes;
  pintor.setScale(q.scale);
  if (map.getPixelRatio() !== dpr) map.setPixelRatio(dpr);
}
function govern(now) {
  const dt = now - lastFrame;
  lastFrame = now;
  if (!map.isMoving() || dt > 200) return;
  moving++;
  if (dt > 27) slow++;
  if (moving < 50) return;
  if (slow > 30 && level < LEVELS.length - 1) {
    level++;
    // Fora del fotograma en curs: canviar la mida del canvas a mig pintar no.
    setTimeout(applyLevel, 0);
  }
  moving = 0;
  slow = 0;
}

try {
  if (motor === 'copia') {
    const gl = quadre.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2');
    pintor = new Pintor(gl, { shared: false });
    applyLevel();
    // Just després que MapLibre hagi dibuixat, dins del mateix fotograma: el
    // seu canvas encara té la imatge i es pot llegir com a textura.
    map.on('render', paintNow);
  } else {
    map.on('style.load', () => {
      map.addLayer({
        id: 'pintor',
        type: 'custom',
        renderingMode: '2d',
        onAdd(_map, gl) {
          if (!(gl instanceof WebGL2RenderingContext)) {
            fail('Aquest navegador no té WebGL2: el pintor no pot treballar.');
            return;
          }
          pintor = new Pintor(gl, { shared: true });
          applyLevel();
        },
        render() {
          if (!pintor) return;
          try {
            paintNow();
          } catch (error) {
            pintor = null;
            console.error(error);
            fail('El pintor no ha pogut començar en aquest aparell.');
          }
        },
      });
    });
  }
} catch (error) {
  fail('Aquest navegador no té WebGL2: el pintor no pot treballar.');
  console.error(error);
}

// Paràmetres de taller (per provar i mesurar).
if (params.has('cel')) map.once('render', () => pintor && (pintor.onlySky = 1));
if (params.has('cru')) map.once('render', () => pintor && (pintor.raw = 1));

// ── Els noms ────────────────────────────────────────────────────────────
const noms = document.getElementById('noms');
/** @type {{el: HTMLElement, lngLat: [number, number], p: number, name: string, alt: number|null, w: number, h: number, x: number, y: number, on: boolean, shown: boolean}[]} */
let llocs = [];
let tocat = null;
let tocatTimer = 0;

const fmt = new Intl.NumberFormat('ca', { maximumFractionDigits: 0 });

async function loadPlaces() {
  const res = await fetch('/data/places.geojson');
  const json = await res.json();
  const frag = document.createDocumentFragment();
  llocs = json.features
    .map((f) => ({
      lngLat: f.geometry.coordinates,
      p: f.properties.priority,
      name: f.properties.name,
      alt: f.properties.altitude,
    }))
    // Primer els importants: guanyen el lloc quan dos noms es trepitgen.
    .sort((a, b) => b.p - a.p || a.name.localeCompare(b.name, 'ca'))
    .map((l) => {
      const el = document.createElement('div');
      el.className = `lloc p${l.p}`;
      const dot = document.createElement('i');
      const b = document.createElement('b');
      b.textContent = l.name;
      const small = document.createElement('small');
      el.append(dot, b, small);
      frag.append(el);
      return { ...l, el, small, w: 0, h: 0, x: 0, y: 0, on: false, shown: false };
    });
  noms.append(frag);
  addRoofs(json.features);
  for (const l of llocs) {
    const r = l.el.querySelector('b').getBoundingClientRect();
    l.w = r.width;
    l.h = r.height;
  }
  layoutLabels();
}

// Caixes ja col·locades, reutilitzades a cada fotograma.
const boxes = new Float32Array(160 * 4);
function layoutLabels() {
  if (!llocs.length) return;
  const zoom = map.getZoom();
  const w = noms.clientWidth;
  const h = noms.clientHeight;
  // De lluny, només viles i pobles principals; de prop, tothom.
  const minP = zoom < 11.7 ? 2 : 1;
  const top = 44;
  let n = 0;
  for (const l of llocs) {
    let on = l.p >= minP || l === tocat;
    if (on) {
      const pt = map.project(l.lngLat);
      l.x = pt.x;
      l.y = pt.y;
      // Un nom tallat per la vora no es llegeix: o hi cap sencer o no hi és.
      on = pt.x - l.w / 2 > 4 && pt.x + l.w / 2 < w - 4 && pt.y - l.h * 1.5 > top && pt.y < h - 4;
    }
    if (on) {
      // La caixa del nom, centrada sobre el punt.
      const x0 = l.x - l.w / 2 - 5;
      const x1 = l.x + l.w / 2 + 5;
      const y0 = l.y - l.h * 1.5 - 3;
      const y1 = l.y + 5;
      for (let i = 0; i < n; i++) {
        const k = i * 4;
        if (x0 < boxes[k + 2] && x1 > boxes[k] && y0 < boxes[k + 3] && y1 > boxes[k + 1]) {
          on = l === tocat;
          break;
        }
      }
      if (on && n < 160) {
        const k = n++ * 4;
        boxes[k] = x0;
        boxes[k + 1] = y0;
        boxes[k + 2] = x1;
        boxes[k + 3] = y1;
      }
    }
    if (on) l.el.style.transform = `translate3d(${l.x.toFixed(1)}px,${l.y.toFixed(1)}px,0)`;
    if (on !== l.shown) {
      l.shown = on;
      l.el.classList.toggle('es-veu', on);
    }
  }
}
map.on('move', layoutLabels);
map.on('resize', layoutLabels);
// Quan arriba relleu nou, els punts pugen o baixen amb el terreny.
map.on('idle', layoutLabels);

function touch(l) {
  if (tocat) tocat.el.classList.remove('tocat');
  clearTimeout(tocatTimer);
  tocat = l;
  if (!l) return;
  let alt = l.alt;
  if (alt == null) {
    const e = map.queryTerrainElevation(l.lngLat);
    if (e != null) alt = e / 2;
  }
  l.small.textContent = alt == null ? l.name : `${fmt.format(Math.round(alt))} m`;
  l.el.classList.add('tocat');
  tocatTimer = setTimeout(() => touch(null), 4000);
}
map.on('click', (e) => {
  let best = null;
  let bestD = 1e9;
  for (const l of llocs) {
    if (!l.shown) continue;
    const dx = Math.abs(e.point.x - l.x);
    const dy = e.point.y - (l.y - l.h * 0.75);
    if (dx > l.w / 2 + 12 || dy < -l.h - 8 || dy > l.h + 12) continue;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = l;
    }
  }
  touch(best);
});

loadPlaces();

// Les teulades: al model, cada poble és un grapat de punts vermellosos i de
// calç sobre el relleu. El pintor els fon en una taca de teulada.
function roofs(features) {
  let seed = 7;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const colours = ['#a06a54', '#ad775c', '#93604c', '#b88a6c', '#a06a54', '#eadfc4'];
  const out = [];
  for (const f of features) {
    const p = f.properties.priority;
    const [lng, lat] = f.geometry.coordinates;
    const n = p >= 4 ? 70 : p === 3 ? 34 : p === 2 ? 16 : 7;
    const spread = p >= 4 ? 520 : p === 3 ? 330 : p === 2 ? 190 : 110; // metres
    for (let i = 0; i < n; i++) {
      const r = spread * Math.sqrt(rnd()) * (0.5 + 0.5 * rnd());
      const a = rnd() * Math.PI * 2;
      out.push({
        type: 'Feature',
        properties: { c: colours[(rnd() * colours.length) | 0], s: 0.7 + 0.6 * rnd() },
        geometry: { type: 'Point', coordinates: [lng + (Math.cos(a) * r) / 82000, lat + (Math.sin(a) * r * 0.8) / 111000] },
      });
    }
  }
  return { type: 'FeatureCollection', features: out };
}
function addRoofs(features) {
  const add = () => {
    if (map.getSource('teulades')) return;
    map.addSource('teulades', { type: 'geojson', data: roofs(features) });
    map.addLayer(
      {
        id: 'teulades',
        type: 'circle',
        source: 'teulades',
        paint: {
          'circle-color': ['get', 'c'],
          'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 8, ['*', 0.6, ['get', 's']], 11, ['*', 1.5, ['get', 's']], 13, ['*', 4.2, ['get', 's']], 14.2, ['*', 8.5, ['get', 's']]],
          'circle-pitch-alignment': 'map',
          'circle-pitch-scale': 'map',
        },
      },
      map.getLayer('pintor') ? 'pintor' : undefined,
    );
  };
  if (map.isStyleLoaded()) add();
  else map.once('load', add);
}

// ── A punt ──────────────────────────────────────────────────────────────
map.once('idle', () => {
  // Un fotograma més amb totes les tessel·les al seu lloc, i ja és un quadre.
  map.triggerRepaint();
  requestAnimationFrame(() => requestAnimationFrame(() => (document.documentElement.dataset.ready = 'true')));
});
map.on('error', (e) => console.warn('mapa:', e.error?.message || e));

// Taller: mesures.
window.__pinzell = {
  map,
  get pintor() {
    return pintor;
  },
  /** Fa girar la càmera `ms` mil·lisegons i torna fotogrames per segon i el
   * temps de CPU del pintor per fotograma. */
  spin(ms = 3000) {
    return new Promise((resolve) => {
      const f0 = frames;
      const p0 = paintMs;
      const t0 = performance.now();
      map.easeTo({ bearing: map.getBearing() + 40, duration: ms, easing: (t) => t });
      map.once('moveend', () => {
        const dt = performance.now() - t0;
        resolve({ fps: +(((frames - f0) * 1000) / dt).toFixed(1), cpuMsPerFrame: +((paintMs - p0) / (frames - f0)).toFixed(2), frames: frames - f0 });
      });
    });
  },
  /** Temps de GPU del pintor sol: n pintades seguides i un readPixels que
   * obliga a acabar-les. */
  bench(n = 60) {
    const gl = pintor.gl;
    const px = new Uint8Array(4);
    const run = (k) => {
      const t0 = performance.now();
      for (let i = 0; i < k; i++) paintNow();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return performance.now() - t0;
    };
    run(3);
    return { msPerPaint: +(run(n) / n).toFixed(2), size: [pintor.w, pintor.h], paintSize: [pintor.pw, pintor.ph] };
  },
};
