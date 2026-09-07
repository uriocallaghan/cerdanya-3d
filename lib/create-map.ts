import { StableLabelLayout, cachedElevation } from './label-layout';
import { registerTerritoryTiles } from './territory-tiles';
import { TERRITORY_BOUNDS } from './territory';
import maplibregl, {
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type StyleSpecification,
} from 'maplibre-gl';
import * as THREE from 'three';
import { type Place, type Municipalities } from './catalogue';
export const HOME = {
  center: [1.872, 42.423] as [number, number],
  zoom: 10.35,
  pitch: 55,
  bearing: -22,
};
const attribution =
  '<a href="https://www.icgc.cat" target="_blank">ICGC</a> · <a href="https://geoservices.ign.fr" target="_blank">IGN</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap</a> · <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank">Mapzen / SRTM</a>';
const makeStyle = (
  tiles: ReturnType<typeof registerTerritoryTiles>,
): StyleSpecification => ({
  version: 8,
  sources: {
    terrain: {
      type: 'raster-dem',
      tiles: [tiles.url('terrain')],
      bounds: TERRITORY_BOUNDS,
      tileSize: 256,
      encoding: 'terrarium',
      maxzoom: 11,
      attribution,
    },
    imagery: {
      type: 'raster',
      tiles: [tiles.url('imagery')],
      tileSize: 256,
      maxzoom: 18,
      bounds: TERRITORY_BOUNDS,
    },
  },
  layers: [
    {
      id: 'background',
      type: 'background',
      paint: { 'background-color': '#eef2f3' },
    },
    {
      id: 'imagery',
      type: 'raster',
      source: 'imagery',
      paint: {
        'raster-saturation': -0.1,
        'raster-contrast': 0.04,
        'raster-fade-duration': 500,
      },
    },
  ],
  terrain: { source: 'terrain', exaggeration: 2 },
  sky: {
    'sky-color': '#eef2f3',
    'horizon-color': '#eef2f3',
    'fog-color': '#eef2f3',
    'sky-horizon-blend': 0,
    'horizon-fog-blend': 0,
    'fog-ground-blend': 0,
  },
});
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
  const homeView = () => ({
    ...HOME,
    zoom:
      HOME.zoom +
      Math.min(0, Math.log2(container.clientWidth / 1440)) +
      (container.clientWidth < 760 ? 0.7 : 0),
    bearing: container.clientWidth < 760 ? 55 : HOME.bearing,
    pitch: container.clientWidth < 760 ? 45 : HOME.pitch,
  });
  const tiles = registerTerritoryTiles(municipalities, () =>
    onError(
      'El detall fotogràfic triga a carregar. Es manté visible la base del territori.',
    ),
  );
  let map: maplibregl.Map;
  try {
    map = new maplibregl.Map({
      container,
      style: makeStyle(tiles),
      ...homeView(),
      renderWorldCopies: false,
      trackResize: false,
      pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
      maxTileCacheSize: 256,
      maxTileCacheZoomLevels: 8,
      transformCameraUpdate: ({ center }) => ({
        center: new maplibregl.LngLat(
          Math.max(1.58, Math.min(2.17, center.lng)),
          Math.max(42.27, Math.min(42.63, center.lat)),
        ),
      }),
      minZoom: Math.min(9.7, homeView().zoom - 0.35),
      maxZoom: 16.5,
      maxPitch: 70,
      canvasContextAttributes: {
        antialias: false,
        powerPreference: 'high-performance',
      },
      attributionControl: false,
      fadeDuration: reduced ? 0 : 250,
      locale: {
        'AttributionControl.ToggleAttribution': 'Mostra les atribucions',
      },
    });
  } catch (error) {
    tiles.dispose();
    throw error;
  }
  const observer = new ResizeObserver(() => {
    map.setMinZoom(Math.min(9.7, homeView().zoom - 0.35));
    map.resize();
  });
  observer.observe(container);
  map.on('remove', () => {
    observer.disconnect();
    tiles.dispose();
  });
  const boundedManagers = new WeakSet<object>();
  const configureTerrain = () => {
    // MapLibre uses DEM z = render z - 1. Fix render z12 and source z11
    // together; parent discovery must never decide the terrain resolution.
    const terrain = map.getSource('terrain');
    if (terrain) terrain.calculateTileZoom = () => 12;
    // Source bounds limit downloads, but MapLibre 5.21's terrain manager still
    // creates and draws a full viewport of blank meshes. Cull those meshes from
    // both the terrain draw passes and the render-to-texture pass. Keep the
    // original 128-cell mesh and fixed DEM so surface detail/anchors stay intact.
    const manager = map.terrain?.tileManager;
    if (manager && terrain?.hasTile && !boundedManagers.has(manager)) {
      boundedManagers.add(manager);
      const renderable = manager.getRenderableTiles.bind(manager);
      manager.getRenderableTiles = () =>
        renderable().filter((tile) => terrain.hasTile!(tile.tileID));
    }
    map.triggerRepaint();
  };
  map.on('style.load', configureTerrain);
  map.on('terrain', configureTerrain);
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
    b.style.opacity = '0';
    b.style.visibility = 'hidden';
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
  const colors = new Float32Array(places.length * 8);
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage),
  );
  geometry.setAttribute(
    'color',
    new THREE.BufferAttribute(colors, 4).setUsage(THREE.DynamicDrawUsage),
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
  dotGeometry.setAttribute(
    'color',
    new THREE.BufferAttribute(new Float32Array(places.length * 4), 4).setUsage(
      THREE.DynamicDrawUsage,
    ),
  );
  const dotMaterial = new THREE.PointsMaterial({
    vertexColors: true,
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
  const layout = new StableLabelLayout();
  let elevationRevision = 0;
  map.on('sourcedata', (event) => {
    if (event.sourceId === 'terrain') elevationRevision++;
  });
  const labelStates = new Map<
    string,
    { ground?: number; revision: number; alpha: number }
  >();
  const settling = { until: 0, timer: 0 as ReturnType<typeof setTimeout> | 0 };
  let lastFrame = performance.now();
  map.on('moveend', () => {
    settling.until = performance.now() + 180;
    clearTimeout(settling.timer);
    settling.timer = setTimeout(() => map.triggerRepaint(), 190);
  });
  let renderer: THREE.WebGLRenderer | undefined;
  const layer: CustomLayerInterface = {
    id: 'village-stems',
    type: 'custom',
    renderingMode: '3d',
    onAdd(_map, gl) {
      renderer = new THREE.WebGLRenderer({
        canvas: map.getCanvas(),
        context: gl as WebGL2RenderingContext,
        antialias: false,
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
      const now = performance.now(),
        dt = Math.min(64, now - lastFrame);
      lastFrame = now;
      const current = places.find((p) => p.properties.id === selected);
      const candidates =
        current && !visible.includes(current) ? [current, ...visible] : visible;
      const eligible = new Set(
        candidates
          .filter((p) => labelsVisible || p.properties.id === selected)
          .map((p) => p.properties.id),
      );
      const projected: {
        p: Place;
        base: maplibregl.MercatorCoordinate;
        top: maplibregl.MercatorCoordinate;
        x: number;
        y: number;
        box: number[];
        onscreen: boolean;
      }[] = [];
      let animating = false,
        count = 0;
      for (const p of places) {
        const id = p.properties.id;
        const state = labelStates.get(id) ?? { alpha: 0, revision: -1 };
        labelStates.set(id, state);
        if (!eligible.has(id) && state.alpha < 0.002) continue;
        const ll = p.geometry.coordinates as [number, number];
        const ground = cachedElevation(state, elevationRevision, () =>
          map.terrain?.getElevationForLngLatZoom(
            new maplibregl.LngLat(...ll),
            12,
          ),
        );
        if (ground === undefined) continue;
        // Elevations change with DEM arrivals/exaggeration, never with rotation.
        const stem = Math.max(
          70,
          Math.min(650, 360 * 2 ** (11 - map.getZoom())),
        );
        const base = maplibregl.MercatorCoordinate.fromLngLat(ll, ground + 3);
        const top = maplibregl.MercatorCoordinate.fromLngLat(ll, ground + stem);
        const clip = new THREE.Vector4(top.x, top.y, top.z, 1).applyMatrix4(m);
        const x = ((clip.x / clip.w + 1) * width) / 2,
          y = ((1 - clip.y / clip.w) * height) / 2;
        const bw = Math.min(250, p.properties.name.length * 7.2 + 24);
        projected.push({
          p,
          base,
          top,
          x,
          y,
          box: [x - bw / 2, y - 30, x + bw / 2, y + 3],
          onscreen:
            clip.w > 0 &&
            clip.z / clip.w <= 1 &&
            x > 10 &&
            x < width - 10 &&
            y > 25 &&
            y < height - 25,
        });
      }
      const chosen = layout.update(
        projected
          .filter((p) => p.onscreen && eligible.has(p.p.properties.id))
          .map((p) => ({
            id: p.p.properties.id,
            box: p.box,
            priority: p.p.properties.priority,
            selected: p.p.properties.id === selected,
          })),
        map.isMoving() || now < settling.until,
        width < 700 ? 16 : 34,
      );
      for (const p of projected) {
        const id = p.p.properties.id,
          state = labelStates.get(id)!,
          el = elements.get(id)!;
        const target = p.onscreen && eligible.has(id) && chosen.has(id) ? 1 : 0;
        state.alpha = reduced
          ? target
          : state.alpha + (target - state.alpha) * (1 - Math.exp(-dt / 90));
        if (Math.abs(target - state.alpha) < 0.005) state.alpha = target;
        else animating = true;
        if (state.alpha === 0 && el.style.visibility === 'hidden') continue;
        el.style.opacity = String(state.alpha);
        el.style.visibility = state.alpha > 0 ? 'visible' : 'hidden';
        el.style.pointerEvents = target ? 'auto' : 'none';
        el.tabIndex = target ? 0 : -1;
        el.style.transform = `translate(${p.x}px,${p.y}px) translate(-50%,-100%)`;
        const active = id === selected;
        el.classList.toggle('is-selected', active);
        if (state.alpha === 0) continue;
        positions.set(
          [
            p.base.x - origin.x,
            p.base.y - origin.y,
            p.base.z,
            p.top.x - origin.x,
            p.top.y - origin.y,
            p.top.z,
          ],
          count * 6,
        );
        const c = active ? [1, 0.88, 0.42] : [0.94, 0.97, 0.91];
        colors.set([...c, state.alpha, ...c, state.alpha], count * 8);
        (dotGeometry.attributes.position.array as Float32Array).set(
          [p.base.x - origin.x, p.base.y - origin.y, p.base.z],
          count * 3,
        );
        (dotGeometry.attributes.color.array as Float32Array).set(
          [...c, state.alpha],
          count * 4,
        );
        count++;
      }
      if (animating) map.triggerRepaint();
      dotGeometry.attributes.color.needsUpdate = true;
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
      clearTimeout(settling.timer);
      geometry.dispose();
      material.dispose();
      dotGeometry.dispose();
      dotMaterial.dispose();
      renderer?.dispose();
      overlay.remove();
    },
  };
  let hovered = '',
    hoverFrame = 0,
    hoverTime = 0;
  const hoverStates = new Map<string, { value: number; target: number }>();
  const animateHover = (now: number) => {
    const dt = Math.min(64, now - hoverTime);
    hoverTime = now;
    let pending = false;
    for (const [id, state] of hoverStates) {
      state.value = reduced
        ? state.target
        : state.value + (state.target - state.value) * (1 - Math.exp(-dt / 65));
      if (Math.abs(state.value - state.target) < 0.003)
        state.value = state.target;
      else pending = true;
      map.setFeatureState(
        { source: 'municipalities', id },
        { hoverOpacity: state.value },
      );
      if (state.value === 0 && state.target === 0) hoverStates.delete(id);
    }
    hoverFrame = pending ? requestAnimationFrame(animateHover) : 0;
  };
  const highlight = (id: string) => {
    if (id === hovered) return;
    if (hovered && hoverStates.has(hovered))
      hoverStates.get(hovered)!.target = 0;
    hovered = id;
    if (id) {
      const state = hoverStates.get(id) ?? { value: 0, target: 0.3 };
      state.target = 0.3;
      hoverStates.set(id, state);
    }
    if (!hoverFrame) {
      hoverTime = performance.now();
      hoverFrame = requestAnimationFrame(animateHover);
    }
  };
  map.on('remove', () => cancelAnimationFrame(hoverFrame));
  map.on('mousemove', 'municipality-fill', (e) => {
    if (showBoundaries && !map.isMoving())
      highlight(e.features?.[0]?.properties.id ?? '');
  });
  map.on('mouseleave', 'municipality-fill', () => {
    if (ready) highlight('');
  });
  map.on('movestart', () => {
    if (ready) highlight('');
  });

  // Option/Alt + left drag orbits about the terrain point under the cursor.
  const canvas = map.getCanvas();
  let orbit: {
    pivot: maplibregl.LngLat;
    x: number;
    y: number;
    bearing: number;
    pitch: number;
    pointerId: number;
    anchor: [number, number];
  } | null = null;
  const down = (event: PointerEvent) => {
    if (!event.altKey || event.button !== 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    map.stop();
    map.dragPan.disable();
    map.dragRotate.disable();
    const rect = canvas.getBoundingClientRect();
    orbit = {
      pivot: map.unproject([
        event.clientX - rect.left,
        event.clientY - rect.top,
      ]),
      x: event.clientX,
      y: event.clientY,
      bearing: map.getBearing(),
      pitch: map.getPitch(),
      pointerId: event.pointerId,
      anchor: [event.clientX - rect.left, event.clientY - rect.top],
    };
    canvas.setPointerCapture(event.pointerId);
    canvas.style.cursor = 'grabbing';
  };
  const move = (event: PointerEvent) => {
    if (!orbit) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    map.easeTo({
      around: orbit.pivot,
      bearing: orbit.bearing + (event.clientX - orbit.x) * 0.3,
      pitch: Math.max(
        0,
        Math.min(70, orbit.pitch - (event.clientY - orbit.y) * 0.25),
      ),
      duration: 0,
    });
    // MapLibre's `around` works in the flat plane. Correct with terrain-aware
    // project() so the elevated point remains at the original cursor position.
    for (let i = 0; i < 4; i++) {
      const point = map.project(orbit.pivot);
      const dx = point.x - orbit.anchor[0],
        dy = point.y - orbit.anchor[1];
      if (Math.hypot(dx, dy) < 0.5) break;
      map.panBy([dx, dy], { duration: 0 });
    }
  };
  const up = () => {
    if (!orbit) return;
    if (canvas.hasPointerCapture(orbit.pointerId))
      canvas.releasePointerCapture(orbit.pointerId);
    orbit = null;
    canvas.style.cursor = '';
    map.dragPan.enable();
    map.dragRotate.enable();
  };
  canvas.addEventListener('pointerdown', down, true);
  canvas.addEventListener('pointermove', move, true);
  canvas.addEventListener('pointerup', up, true);
  canvas.addEventListener('pointercancel', up, true);
  window.addEventListener('blur', up);
  map.on('remove', () => {
    window.removeEventListener('blur', up);
    canvas.removeEventListener('pointerdown', down, true);
    canvas.removeEventListener('pointermove', move, true);
    canvas.removeEventListener('pointerup', up, true);
    canvas.removeEventListener('pointercancel', up, true);
  });
  map.on('load', () => {
    if (destroyed) return;
    try {
      map.addSource('municipalities', {
        type: 'geojson',
        data: municipalities,
        promoteId: 'id',
      });
      map.addLayer({
        id: 'municipality-fill',
        type: 'fill',
        source: 'municipalities',
        paint: {
          'fill-color': '#f1dd8c',
          'fill-opacity': ['coalesce', ['feature-state', 'hoverOpacity'], 0],
        },
      });
      map.addLayer({
        id: 'municipality-lines',
        type: 'line',
        source: 'municipalities',
        paint: {
          'line-color': '#efedc9',
          'line-width': 1.2,
          'line-opacity': showBoundaries ? 0.65 : 0,
          'line-opacity-transition': { duration: reduced ? 0 : 220 },
          'line-dasharray': [4, 3],
        },
      });
      map.addLayer(layer);
      ready = true;
      onReady();
      map.fire('move');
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
  let lastCameraUpdate = 0;
  const reportCamera = () => {
    lastCameraUpdate = performance.now();
    const c = map.getCenter();
    onMove({
      bearing: map.getBearing(),
      pitch: map.getPitch(),
      lat: c.lat,
      lng: c.lng,
    });
  };
  map.on('move', () => {
    if (performance.now() - lastCameraUpdate >= 80) reportCamera();
  });
  map.on('moveend', reportCamera);
  let selectionFlight: ReturnType<typeof setTimeout> | undefined;
  map.on('dragstart', () => clearTimeout(selectionFlight));
  map.on('remove', () => clearTimeout(selectionFlight));
  const fly = (opts: maplibregl.FlyToOptions) =>
    map.flyTo({ ...opts, duration: reduced ? 0 : 1500, essential: false });
  return {
    select(p) {
      selected = p?.properties.id ?? null;
      clearTimeout(selectionFlight);
      if (p)
        selectionFlight = setTimeout(() => {
          if (destroyed) return;
          fly({
            center: p.geometry.coordinates as [number, number],
            zoom: 13.25,
            pitch: 62,
            padding: {
              left: Math.min(
                container.clientWidth * 0.65,
                container.clientWidth <= 760 ? 246 : 320,
              ),
              right: container.clientWidth <= 760 ? 12 : 88,
              top: 0,
              bottom: 0,
            },
          });
        }, 0);
      map.triggerRepaint();
    },
    filter(p) {
      visible = p;
      layout.clear();
      map.triggerRepaint();
    },
    exaggerate(n) {
      if (map.getTerrain()?.exaggeration === n) return;
      map.stop();
      elevationRevision++;
      map.setTerrain({ source: 'terrain', exaggeration: n });
      map.jumpTo({ center: map.getCenter(), zoom: map.getZoom() });
      map.triggerRepaint();
    },
    boundaries(v) {
      showBoundaries = v;
      if (ready) highlight('');
      if (ready)
        map.setPaintProperty(
          'municipality-lines',
          'line-opacity',
          v ? 0.65 : 0,
        );
    },
    labels(v) {
      labelsVisible = v;
      map.triggerRepaint();
    },
    home() {
      clearTimeout(selectionFlight);
      fly({ ...homeView(), padding: { top: 0, bottom: 0, left: 0, right: 0 } });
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
