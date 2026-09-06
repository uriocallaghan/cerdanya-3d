import maplibregl, {
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type StyleSpecification,
} from 'maplibre-gl';
import * as THREE from 'three';
import {
  intersects,
  labelCandidates,
  type Place,
  type Municipalities,
} from './catalogue';
export const HOME = {
  center: [1.872, 42.423] as [number, number],
  zoom: 10.85,
  pitch: 61,
  bearing: -22,
};
const DEM =
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const IGN =
  'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}';
const ICGC =
  'https://geoserveis.icgc.cat/servei/catalunya/orto-territorial/wms?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=ortofoto_color_vigent&STYLES=&FORMAT=image/png&TRANSPARENT=TRUE&SRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX={bbox-epsg-3857}';
const attribution =
  '<a href="https://www.icgc.cat" target="_blank">ICGC</a> · <a href="https://geoservices.ign.fr" target="_blank">IGN</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap</a> · <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank">Mapzen / SRTM</a>';
const style: StyleSpecification = {
  version: 8,
  sources: {
    terrain: {
      type: 'raster-dem',
      tiles: [DEM],
      tileSize: 256,
      encoding: 'terrarium',
      maxzoom: 15,
      attribution,
    },
    ign: {
      type: 'raster',
      tiles: [IGN],
      tileSize: 256,
      maxzoom: 19,
      bounds: [1.4, 42.2, 2.4, 42.8],
    },
    icgc: {
      type: 'raster',
      tiles: [ICGC],
      tileSize: 256,
      maxzoom: 19,
      bounds: [1.4, 42.2, 2.4, 42.8],
    },
  },
  layers: [
    {
      id: 'background',
      type: 'background',
      paint: { 'background-color': '#45564e' },
    },
    {
      id: 'ign',
      type: 'raster',
      source: 'ign',
      paint: {
        'raster-saturation': -0.15,
        'raster-contrast': 0.06,
        'raster-fade-duration': 250,
      },
    },
    {
      id: 'icgc',
      type: 'raster',
      source: 'icgc',
      paint: {
        'raster-saturation': -0.15,
        'raster-contrast': 0.06,
        'raster-fade-duration': 250,
      },
    },
  ],
  terrain: { source: 'terrain', exaggeration: 2 },
  sky: {
    'sky-color': '#aec7cd',
    'horizon-color': '#e4ebdf',
    'fog-color': '#c5d2c7',
    'sky-horizon-blend': 0.8,
    'horizon-fog-blend': 0.65,
    'fog-ground-blend': 0.18,
  },
};
export type MapController = {
  select: (p: Place | null) => void;
  filter: (p: Place[]) => void;
  exaggerate: (n: number) => void;
  boundaries: (v: boolean) => void;
  labels: (v: boolean) => void;
  home: () => void;
  zoom: (n: number) => void;
  north: () => void;
  pitch: (n: number) => void;
  destroy: () => void;
};
export function createMap(
  container: HTMLElement,
  places: Place[],
  municipalities: Municipalities,
  onSelect: (p: Place) => void,
  onReady: () => void,
  onError: (message: string) => void,
  onMove: (state: {
    bearing: number;
    pitch: number;
    lat: number;
    lng: number;
  }) => void,
  onFatal: () => void,
): MapController {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const map = new maplibregl.Map({
    container,
    style,
    ...HOME,
    maxBounds: [
      [1.42, 42.18],
      [2.33, 42.78],
    ],
    minZoom: 9,
    maxZoom: 16.5,
    maxPitch: 78,
    canvasContextAttributes: { antialias: true },
    attributionControl: false,
    fadeDuration: reduced ? 0 : 250,
  });
  map.addControl(
    new maplibregl.AttributionControl({ compact: true }),
    'bottom-right',
  );
  map.touchZoomRotate.enableRotation();
  map.touchPitch.enable();
  map
    .getCanvas()
    .setAttribute(
      'aria-label',
      'Mapa 3D de la Cerdanya. Fletxes per desplaçar, més i menys per al zoom.',
    );
  const overlay = document.createElement('div');
  overlay.className = 'map-labels';
  container.appendChild(overlay);
  const elements = new Map<string, HTMLButtonElement>();
  for (const p of places) {
    const b = document.createElement('button');
    b.className = 'village-label';
    b.textContent = p.properties.name;
    b.title = `Explora ${p.properties.name}`;
    b.setAttribute('aria-label', `Explora ${p.properties.name}`);
    b.addEventListener('click', () => onSelect(p));
    b.style.display = 'none';
    overlay.appendChild(b);
    elements.set(p.properties.id, b);
  }
  let selected: string | null = null,
    visible = places,
    labelsVisible = true,
    showBoundaries = false,
    destroyed = false,
    ready = false;
  const scene = new THREE.Scene(),
    camera = new THREE.Camera();
  const origin = maplibregl.MercatorCoordinate.fromLngLat(HOME.center);
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(places.length * 6);
  const colors = new Float32Array(places.length * 6);
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage),
  );
  geometry.setAttribute(
    'color',
    new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage),
  );
  const material = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.85,
    depthTest: true,
    depthWrite: false,
  });
  const lines = new THREE.LineSegments(geometry, material);
  lines.frustumCulled = false;
  scene.add(lines);
  const dotGeometry = new THREE.BufferGeometry();
  dotGeometry.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array(places.length * 3), 3).setUsage(
      THREE.DynamicDrawUsage,
    ),
  );
  const dotMaterial = new THREE.PointsMaterial({
    color: '#f2edc2',
    size: 4,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.95,
    depthTest: true,
    depthWrite: false,
  });
  const dots = new THREE.Points(dotGeometry, dotMaterial);
  dots.frustumCulled = false;
  scene.add(dots);
  let renderer: THREE.WebGLRenderer | undefined;
  const layer: CustomLayerInterface = {
    id: 'village-stems',
    type: 'custom',
    renderingMode: '3d',
    onAdd(_map, gl) {
      renderer = new THREE.WebGLRenderer({
        canvas: map.getCanvas(),
        context: gl as WebGL2RenderingContext,
        antialias: true,
      });
      renderer.autoClear = false;
    },
    render(_gl, args: CustomRenderMethodInput) {
      if (!renderer || destroyed) return;
      const m = new THREE.Matrix4().fromArray(
        args.defaultProjectionData.mainMatrix,
      );
      camera.projectionMatrix
        .copy(m)
        .multiply(new THREE.Matrix4().makeTranslation(origin.x, origin.y, 0));
      const width = container.clientWidth,
        height = container.clientHeight;
      const boxes: number[][] = [];
      let count = 0;
      for (const e of elements.values()) e.style.display = 'none';
      const current = places.find((p) => p.properties.id === selected);
      const candidates =
        current && !visible.includes(current) ? [current, ...visible] : visible;
      for (const p of labelCandidates(candidates, selected)) {
        const active = p.properties.id === selected;
        if (!labelsVisible && !active) continue;
        if (count > (width < 700 ? 20 : 42) && !active) continue;
        const ll = p.geometry.coordinates as [number, number];
        const ground = map.queryTerrainElevation(ll);
        if (ground === null || !Number.isFinite(ground)) continue;
        // queryTerrainElevation already includes exaggeration. Never multiply twice.
        const stem = Math.max(
          70,
          Math.min(650, 360 * 2 ** (11 - map.getZoom())),
        );
        const base = maplibregl.MercatorCoordinate.fromLngLat(ll, ground + 3);
        const top = maplibregl.MercatorCoordinate.fromLngLat(ll, ground + stem);
        const clip = new THREE.Vector4(top.x, top.y, top.z, 1).applyMatrix4(m);
        if (clip.w <= 0) continue;
        const x = ((clip.x / clip.w + 1) * width) / 2,
          y = ((1 - clip.y / clip.w) * height) / 2;
        const bw = Math.min(250, p.properties.name.length * 7.2 + 24);
        const box = [x - bw / 2 - 6, y - 32, x + bw / 2 + 6, y + 6];
        if (
          x < 18 ||
          x > width - 18 ||
          y < 78 ||
          y > height - 55 ||
          clip.z / clip.w > 1
        )
          continue;
        if (!active && boxes.some((b) => intersects(b, box))) continue;
        boxes.push(box);
        const el = elements.get(p.properties.id)!;
        el.style.display = 'block';
        el.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`;
        el.classList.toggle('is-selected', active);
        positions.set(
          [
            base.x - origin.x,
            base.y - origin.y,
            base.z,
            top.x - origin.x,
            top.y - origin.y,
            top.z,
          ],
          count * 6,
        );
        const c = active ? [1, 0.88, 0.42] : [0.94, 0.97, 0.91];
        colors.set([...c, ...c], count * 6);
        (dotGeometry.attributes.position.array as Float32Array).set(
          [base.x - origin.x, base.y - origin.y, base.z],
          count * 3,
        );
        count++;
      }
      geometry.setDrawRange(0, count * 2);
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.color.needsUpdate = true;
      dotGeometry.setDrawRange(0, count);
      dotGeometry.attributes.position.needsUpdate = true;
      renderer.resetState();
      renderer.render(scene, camera);
      renderer.resetState();
    },
    onRemove() {
      geometry.dispose();
      material.dispose();
      dotGeometry.dispose();
      dotMaterial.dispose();
      renderer?.dispose();
      overlay.remove();
    },
  };
  map.on('load', () => {
    if (destroyed) return;
    try {
      map.addSource('municipalities', {
        type: 'geojson',
        data: municipalities,
      });
      map.addLayer({
        id: 'municipality-fill',
        type: 'fill',
        source: 'municipalities',
        paint: {
          'fill-color': '#f1dd8c',
          'fill-opacity': ['case', ['==', ['get', 'id'], ''], 0.13, 0],
        },
      });
      map.addLayer({
        id: 'municipality-lines',
        type: 'line',
        source: 'municipalities',
        layout: { visibility: showBoundaries ? 'visible' : 'none' },
        paint: {
          'line-color': '#efedc9',
          'line-width': 1.2,
          'line-opacity': 0.65,
          'line-dasharray': [4, 3],
        },
      });
      map.addLayer(layer);
      ready = true;
      onReady();
    } catch (error) {
      console.warn('Inicialització 3D:', error);
      destroyed = true;
      map.remove();
      overlay.remove();
      onFatal();
    }
  });
  let errorAt = 0;
  map.on('error', (e) => {
    if (Date.now() - errorAt < 15000) return;
    errorAt = Date.now();
    console.warn('Cartografia:', e.error.message);
    onError(
      'No s’ha pogut carregar una part del mapa. Comprova la connexió i torna-ho a provar.',
    );
  });
  map.on('move', () => {
    const c = map.getCenter();
    onMove({
      bearing: map.getBearing(),
      pitch: map.getPitch(),
      lat: c.lat,
      lng: c.lng,
    });
  });
  const fly = (opts: maplibregl.FlyToOptions) =>
    map.flyTo({ ...opts, duration: reduced ? 0 : 1500, essential: false });
  return {
    select(p) {
      selected = p?.properties.id ?? null;
      if (ready)
        map.setPaintProperty('municipality-fill', 'fill-opacity', [
          'case',
          ['==', ['get', 'id'], p?.properties.municipalityId ?? ''],
          0.13,
          0,
        ]);
      if (p)
        fly({
          center: p.geometry.coordinates as [number, number],
          zoom: 13.25,
          pitch: 62,
          padding: {
            left: window.innerWidth > 760 ? 260 : 0,
            right: 0,
            top: 0,
            bottom: window.innerWidth > 760 ? 0 : 180,
          },
        });
      map.triggerRepaint();
    },
    filter(p) {
      visible = p;
      map.triggerRepaint();
    },
    exaggerate(n) {
      if (map.getTerrain()?.exaggeration === n) return;
      map.stop();
      map.setTerrain({ source: 'terrain', exaggeration: n });
      map.jumpTo({ center: map.getCenter(), zoom: map.getZoom() });
      map.triggerRepaint();
    },
    boundaries(v) {
      showBoundaries = v;
      if (ready)
        map.setLayoutProperty(
          'municipality-lines',
          'visibility',
          v ? 'visible' : 'none',
        );
    },
    labels(v) {
      labelsVisible = v;
      map.triggerRepaint();
    },
    home() {
      fly({ ...HOME, padding: { top: 0, bottom: 0, left: 0, right: 0 } });
    },
    zoom(n) {
      map.zoomTo(map.getZoom() + n, { duration: reduced ? 0 : 350 });
    },
    north() {
      map.rotateTo(0, { duration: reduced ? 0 : 600 });
    },
    pitch(n) {
      map.easeTo({ pitch: n, duration: reduced ? 0 : 450 });
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      map.remove();
      overlay.remove();
    },
  };
}
