// Gouache: the valley is painted offline (scripts/propostes/gouache/paint.mjs)
// and only draped here over 3D terrain with MapLibre. The mountains around it
// carry on in greys (surround.mjs) until the haze takes them. The sky is CSS +
// a 2D canvas behind a transparent WebGL canvas.
import { paintSky, paintShadows } from './sky.js';
import { painted, extent } from './tiles/index.js';
import { bounds as WORLD, boxes } from './grey/index.js';

const BOUNDS = [1.55, 42.25, 2.19, 42.65];
const EXAGGERATION = 2;
const HAZE = 0.62; // how far the most distant ground goes towards the sky colour
const root = document.documentElement;
const dpr = Math.min(window.devicePixelRatio || 1, 2);
const abs = (p) => new URL(p, location.href).href;
const XYZ = '{z}/{x}/{y}.webp'; // kept out of URL(): it would escape the braces
const BLANK = abs('./tiles/blank.webp');

// ─────────────────────────────────────────────── sky
const skyEl = document.getElementById('sky'),
  turnEl = skyEl.querySelector('.turn'),
  driftEl = skyEl.querySelector('.drift');
let tileW = 0,
  skyUrl = null;
function buildSky() {
  const w = Math.max(innerWidth * 1.35, 760),
    h = innerHeight;
  tileW = Math.round(w);
  const canvas = paintSky(tileW, h, innerWidth, Math.min(dpr, 1.5));
  canvas.toBlob((blob) => {
    if (skyUrl) URL.revokeObjectURL(skyUrl);
    skyUrl = URL.createObjectURL(blob);
    skyEl.style.setProperty('--tile', tileW + 'px');
    driftEl.style.backgroundImage = `url(${skyUrl})`;
    turnSky();
  });
}
// the clouds slide a little with the compass, like a real backdrop would
function turnSky() {
  if (!tileW) return;
  const b = map.getBearing(),
    p = map.getPitch();
  const x = -((((b / 360) * tileW * 1.5) % tileW) + tileW) % tileW;
  turnEl.style.transform = `translate3d(${x.toFixed(1)}px, ${((p - START.pitch) * 2.2).toFixed(1)}px, 0)`;
}

// paper tooth over the whole picture: a tiny tile of light and dark specks
{
  const c = document.createElement('canvas');
  c.width = c.height = 192;
  const ctx = c.getContext('2d'),
    img = ctx.createImageData(192, 192),
    v = new Float32Array(192 * 192);
  let seed = 7;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
  for (let i = 0; i < v.length; i++) v[i] = rand();
  for (let y = 0; y < 192; y++)
    for (let x = 0; x < 192; x++) {
      // each speck leans on its neighbours (wrapping), so the grain has a little body
      const a = v[y * 192 + x],
        b = v[y * 192 + ((x + 1) % 192)],
        d = v[((y + 1) % 192) * 192 + x],
        t = a * 0.6 + b * 0.25 + d * 0.25,
        o = (y * 192 + x) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = t > 0 ? 255 : 30;
      img.data[o + 3] = Math.min(255, Math.abs(t) * (t > 0 ? 20 : 17));
    }
  ctx.putImageData(img, 0, 0);
  document.getElementById('paper').style.backgroundImage = `url(${c.toDataURL()})`;
}

// ─────────────────────────────────────────────── map
// Portrait screens look up the valley (it fits the tall frame); wide screens
// take the panorama, with the Carlit range standing against the clouds.
const portrait = innerHeight > innerWidth * 1.15;
const START = portrait
  ? { bearing: 58, pitch: 52, zoom: Math.log2(Math.min(innerWidth / 390, innerHeight / 700)) + 9.22 }
  : { bearing: -22, pitch: 56, zoom: Math.log2(Math.min(innerWidth / 1440, innerHeight / 760)) + 10.35 };
// The grisaille comes as one source per zoom level, each over a wider box than
// the one above it: coarse levels lie underneath and fill whatever the finer
// ones do not reach, so there is ground under every pixel at any distance.
const greyZooms = Object.keys(boxes).map(Number).sort((a, b) => a - b);
const greySources = {},
  greyLayers = [];
for (const z of greyZooms) {
  greySources[`gris${z}`] = {
    type: 'raster',
    tiles: [abs(`./grey/`) + XYZ],
    tileSize: 256,
    minzoom: z === greyZooms[0] ? 0 : z,
    maxzoom: z,
    bounds: boxes[z],
  };
  greyLayers.push({
    id: `gris${z}`,
    type: 'raster',
    source: `gris${z}`,
    paint: { 'raster-fade-duration': 0, 'raster-resampling': 'linear' },
  });
}
const style = {
  version: 8,
  sources: {
    // each level covers a wider box than the one above it (surround.mjs),
    // sized so that every tile MapLibre asks for at the allowed views exists
    relleu: {
      type: 'raster-dem',
      tiles: [abs('./dem/') + XYZ],
      tileSize: 256,
      encoding: 'terrarium',
      minzoom: 6,
      maxzoom: 12,
      bounds: WORLD,
    },
    ...greySources,
    pintura: {
      type: 'raster',
      tiles: [abs('./tiles/') + XYZ],
      // tiles are 256 px; on dense screens ask for one level deeper so dabs stay crisp
      tileSize: dpr > 1.4 ? 128 : 256,
      minzoom: 8,
      maxzoom: 14,
      bounds: BOUNDS,
    },
  },
  layers: [
    ...greyLayers,
    {
      id: 'pintura',
      type: 'raster',
      source: 'pintura',
      paint: { 'raster-fade-duration': 0, 'raster-resampling': 'linear' },
    },
  ],
  terrain: { source: 'relleu', exaggeration: EXAGGERATION },
  // only the far ground is fogged (see vendor/README.txt): distance goes pale blue
  sky: {
    'sky-color': 'rgba(207, 232, 250, 0)',
    'horizon-color': '#dcecfb',
    'fog-color': '#bcd9f6',
    // fog depth runs 0 → 1 from the camera's target to the horizon
    'fog-ground-blend': 0.02,
    'horizon-fog-blend': 0.35,
    'sky-horizon-blend': 0.6,
    'atmosphere-blend': 0,
  },
};
const map = new maplibregl.Map({
  container: 'map',
  style,
  center: [1.872, 42.452],
  zoom: START.zoom,
  pitch: START.pitch,
  bearing: START.bearing,
  // close enough to see a single tree, never so far that the valley turns into a stamp
  minZoom: Number.isFinite(START.zoom) ? Math.max(8, START.zoom - 0.6) : 9.5,
  maxZoom: 13.2, // the painting is z14: past this it would only get blurrier
  maxPitch: 68,
  pixelRatio: dpr,
  attributionControl: false,
  renderWorldCopies: false,
  fadeDuration: 0,
  dragRotate: true,
  pitchWithRotate: true,
  touchPitch: true,
  canvasContextAttributes: { antialias: false },
  padding: { top: Math.round(innerHeight * (portrait ? 0.1 : 0.16)), bottom: 0, left: 0, right: 0 },
  transformRequest: (url) => {
    // painting tiles outside the outline were never written: answer them with one blank tile
    const m = /\/gouache\/tiles\/(\d+\/\d+\/\d+)\.webp$/.exec(url);
    if (m && !painted.has(m[1])) return { url: BLANK };
  },
});
map.touchZoomRotate.enable();
// keep the camera's target on the land
const [W0, S0, E0, N0] = [1.6, 42.29, 2.15, 42.62];
map.transformCameraUpdate = (next) => {
  const c = next.center;
  if (c.lng >= W0 && c.lng <= E0 && c.lat >= S0 && c.lat <= N0) return {};
  return {
    center: new maplibregl.LngLat(Math.min(E0, Math.max(W0, c.lng)), Math.min(N0, Math.max(S0, c.lat))),
  };
};
// Two small adjustments to MapLibre's terrain, made on the live objects:
function tuneTerrain() {
  // 1. it only fogs above 60° of pitch; here the haze is part of the picture at any angle
  const sky = map.style && map.style.sky;
  if (sky) sky.calculateFogBlendOpacity = () => HAZE;
  const terrain = map.terrain;
  if (!terrain || terrain.__tuned) return;
  terrain.__tuned = true;
  // 2. a tile whose relief is not loaded yet is culled as if it lay at the centre's
  //    height, so high ground at the screen edge never loads: give it the range of the Pyrenees
  const minMax = terrain.getMinMaxElevation.bind(terrain);
  terrain.getMinMaxElevation = (id) => {
    const r = minMax(id);
    if (r.minElevation == null) return { minElevation: 0, maxElevation: 3300 * EXAGGERATION };
    return r;
  };
}
map.on('style.load', tuneTerrain);
map.on('terrain', tuneTerrain);
window.__map = map;

// ─────────────────────────────────────────────── drifting cloud shadows
// A small canvas draped over the land: the shadow tile slides across it and is
// cut to the land's silhouette, a dozen times a second. MapLibre does not
// repaint terrain for a canvas source by itself, hence the manual nudge.
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
async function cloudShadows() {
  const mask = new Image();
  mask.src = abs('./tiles/mask.webp');
  await mask.decode();
  const cw = mask.naturalWidth,
    ch = mask.naturalHeight,
    canvas = document.createElement('canvas'),
    tile = paintShadows(cw, ch);
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  const [w, s, e, n] = extent;
  const draw = (t) => {
    const x = ((t * 0.0032) % cw) - cw, // ≈ 3 px a second eastwards, a little north
      y = -((t * 0.0009) % ch);
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(tile, x, y);
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(tile, x + cw, y);
    ctx.drawImage(tile, x, y + ch);
    ctx.drawImage(tile, x + cw, y + ch);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(mask, 0, 0);
  };
  draw(0);
  map.addSource('ombres', {
    type: 'canvas',
    canvas,
    animate: false,
    coordinates: [
      [w, n],
      [e, n],
      [e, s],
      [w, s],
    ],
  });
  map.addLayer({ id: 'ombres', type: 'raster', source: 'ombres', paint: { 'raster-fade-duration': 0 } });
  if (still) return;
  const source = map.getSource('ombres');
  let last = 0,
    clock = 0,
    raf = 0;
  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    if (now - last < 80) return;
    clock += Math.min(250, now - last);
    last = now;
    draw(clock);
    source.play(); // uploads the canvas once …
    source.pause();
    if (map.terrain) map.terrain.tileManager.freeRtt(); // … and has the draped tiles redrawn
    map.triggerRepaint();
  };
  const run = () => {
    cancelAnimationFrame(raf);
    if (!document.hidden) raf = requestAnimationFrame(tick);
  };
  document.addEventListener('visibilitychange', run);
  run();
}

// ─────────────────────────────────────────────── village names
const labelsEl = document.getElementById('labels');
const labels = [];
let selected = null;
const fmt = new Intl.NumberFormat('ca-ES', { maximumFractionDigits: 0 });
async function loadPlaces() {
  const data = await (await fetch(abs('/data/places.geojson'))).json();
  const measure = document.createElement('canvas').getContext('2d');
  const sizes = { 4: '700 18px', 3: '600 15px', 2: 'italic 12.5px', 1: 'italic 12px' };
  const family = getComputedStyle(root).getPropertyValue('--serif');
  for (const f of data.features) {
    const p = f.properties,
      pr = Math.max(1, Math.min(4, p.priority || 1));
    const el = document.createElement('div');
    el.className = `lab p${pr}`;
    const inner = document.createElement('div');
    inner.className = 'in';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = p.name;
    const alt = document.createElement('span');
    alt.className = 'alt';
    const house = document.createElement('i');
    house.className = 'house';
    inner.append(name, alt, house);
    el.append(inner);
    labelsEl.append(el);
    measure.font = `${sizes[pr]} ${family}`;
    const fs = parseFloat(sizes[pr].match(/([\d.]+)px/)[1]);
    labels.push({
      el,
      alt,
      p,
      pr,
      lngLat: f.geometry.coordinates,
      w: measure.measureText(p.name).width + 8,
      h: fs * 1.15 + 14,
      on: false,
      x: 0,
      y: 0,
    });
  }
  labels.sort((a, b) => b.pr - a.pr || (b.p.altitude ? 1 : 0) - (a.p.altitude ? 1 : 0));
  placeLabels();
}
// Two passes. While the map moves, the labels that are up only follow their
// places (and step aside at the screen edge): nothing pops in or out under
// the finger. Once it settles, the full placement runs again, and the labels
// already up keep their place ahead of newcomers, so the set barely changes.
const taken = [];
let settled = true;
function placeLabels() {
  queued = false;
  if (!labels.length) return;
  const zoom = map.getZoom(),
    w = innerWidth,
    h = innerHeight;
  if (!settled) {
    for (const l of labels) {
      if (!l.on) continue;
      const pt = map.project(l.lngLat);
      l.x = pt.x;
      l.y = pt.y;
      if (pt.x > -60 && pt.x < w + 60 && pt.y > -20 && pt.y < h + 40)
        l.el.style.transform = `translate3d(${l.x.toFixed(1)}px,${l.y.toFixed(1)}px,0)`;
      else {
        l.on = false;
        l.el.classList.remove('on');
      }
    }
    return;
  }
  taken.length = 0;
  const order = [
    ...(selected ? [selected] : []),
    ...labels.filter((l) => l !== selected && l.on),
    ...labels.filter((l) => l !== selected && !l.on),
  ];
  for (const l of order) {
    let show = l === selected || l.pr >= 2 || zoom > 11;
    if (show) {
      const pt = map.project(l.lngLat);
      l.x = pt.x;
      l.y = pt.y;
      show = pt.x > -20 && pt.x < w + 20 && pt.y > 10 && pt.y < h + 20;
    }
    if (show) {
      const big = l === selected ? 1.2 : 1,
        x0 = l.x - (l.w / 2) * big,
        x1 = l.x + (l.w / 2) * big,
        y0 = l.y - l.h * big - (l === selected ? 24 : 0),
        y1 = l.y + 4;
      for (let i = 0; i < taken.length; i += 4)
        if (x0 < taken[i + 1] && x1 > taken[i] && y0 < taken[i + 3] && y1 > taken[i + 2]) {
          show = l === selected;
          break;
        }
      if (show) taken.push(x0, x1, y0, y1);
    }
    if (show) l.el.style.transform = `translate3d(${l.x.toFixed(1)}px,${l.y.toFixed(1)}px,0)`;
    if (show !== l.on) {
      l.on = show;
      l.el.classList.toggle('on', show);
    }
  }
}
let queued = false,
  settleTimer = 0;
const queueLabels = () => {
  if (!queued) {
    queued = true;
    requestAnimationFrame(placeLabels);
  }
};
map.on('movestart', () => {
  settled = false;
  clearTimeout(settleTimer);
});
map.on('move', () => {
  queueLabels();
  turnSky();
});
map.on('moveend', () => {
  clearTimeout(settleTimer);
  settleTimer = setTimeout(() => {
    settled = true;
    queueLabels();
  }, 140);
});
map.on('idle', () => {
  if (settled) queueLabels();
});
map.on('click', (e) => {
  let best = null,
    bd = 38;
  for (const l of labels) {
    if (!l.on) continue;
    const d = Math.hypot(e.point.x - l.x, e.point.y - (l.y - l.h * 0.45));
    if (d < bd) {
      bd = d;
      best = l;
    }
  }
  if (selected) selected.el.classList.remove('sel');
  selected = best && best !== selected ? best : null;
  if (selected) {
    let m = selected.p.altitude;
    if (m == null && map.terrain) {
      const e2 = map.queryTerrainElevation(selected.lngLat);
      // queryTerrainElevation is exaggerated and relative to the centre's elevation
      if (e2 != null) m = (e2 + map.transform.elevation) / EXAGGERATION;
    }
    const where = selected.p.municipality && selected.p.municipality !== selected.p.name ? ` · ${selected.p.municipality}` : '';
    selected.alt.textContent = (m != null ? `${fmt.format(Math.round(m))} m` : '') + where;
    selected.el.classList.add('sel');
  }
  queueLabels();
});

// ─────────────────────────────────────────────── life cycle
let ready = false;
const markReady = () => {
  if (ready) return;
  ready = true;
  requestAnimationFrame(() => (root.dataset.ready = 'true'));
};
map.once('idle', markReady);
setTimeout(markReady, 12000);
map.on('load', loadPlaces);
map.on('load', () => cloudShadows().catch((e) => console.warn('ombres', e)));
buildSky();
let resizeTimer = 0;
addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(buildSky, 250);
});
document.addEventListener('visibilitychange', () => root.classList.toggle('paused', document.hidden));
// no page zoom or scroll, ever: the gestures belong to the map
for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });
