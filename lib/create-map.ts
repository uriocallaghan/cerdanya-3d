import {
  StableLabelLayout,
  cachedElevation,
  labelMoved,
  labelOnScreen,
} from './label-layout';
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
export type CameraState = {
  bearing: number;
  pitch: number;
  lat: number;
  lng: number;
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
  pitch: (n: number, instant?: boolean) => void;
  destroy: () => void;
};
/** Milliseconds without a camera change before the label cast is repacked. */
const SETTLE_MS = 180;
/** Minimum spacing between DEM cache invalidations while tiles stream in. */
const ELEVATION_COOLDOWN_MS = 220;
/** The map is considered unrecoverable if its style has not parsed by then. */
const LOAD_TIMEOUT_MS = 20000;
/** How long a parsed style may keep streaming before the map is shown anyway. */
const REVEAL_TIMEOUT_MS = 6000;
export function createMap(
  container: HTMLElement,
  places: Place[],
  municipalities: Municipalities,
  onSelect: (p: Place) => void,
  onReady: () => void,
  onError: (message: string) => void,
  onMove: (state: CameraState) => void,
  onFatal: () => void,
): MapController {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // A detached or zero-sized container would otherwise produce a NaN zoom.
  let viewWidth = Math.max(320, container.clientWidth || 320),
    viewHeight = Math.max(240, container.clientHeight || 240);
  const compact = () => viewWidth < 760;
  const homeView = () => ({
    ...HOME,
    zoom:
      HOME.zoom +
      Math.min(0, Math.log2(viewWidth / 1440)) +
      (compact() ? 0.7 : 0),
    bearing: compact() ? 55 : HOME.bearing,
    pitch: compact() ? 45 : HOME.pitch,
  });
  const floorZoom = () => Math.min(9.7, homeView().zoom - 0.35);
  const coarsePointer = !window.matchMedia('(hover: hover) and (pointer: fine)')
    .matches;
  const lightweight = coarsePointer || Math.max(viewWidth, viewHeight) < 900;
  const tiles = registerTerritoryTiles(municipalities, () =>
    onError(
      'Algunes fotografies de detall no estan disponibles. Es mostra la imatge general de la vall.',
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
      pixelRatio: Math.min(
        window.devicePixelRatio || 1,
        lightweight ? 1.25 : 1.5,
      ),
      maxTileCacheSize: lightweight ? 96 : 256,
      maxTileCacheZoomLevels: lightweight ? 6 : 8,
      transformCameraUpdate: ({ center }) => ({
        center: new maplibregl.LngLat(
          Math.max(1.58, Math.min(2.17, center.lng)),
          Math.max(42.27, Math.min(42.63, center.lat)),
        ),
      }),
      minZoom: floorZoom(),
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
  const overlay = document.createElement('div');
  try {
    // Mobile browsers fire a burst of resizes while the URL bar collapses.
    // Coalesce them into one layout pass per frame and skip no-op resizes.
    let resizeFrame = 0;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[entries.length - 1]?.contentRect;
      const width = Math.max(
          320,
          Math.round(rect?.width ?? container.clientWidth) || 320,
        ),
        height = Math.max(
          240,
          Math.round(rect?.height ?? container.clientHeight) || 240,
        );
      if (width === viewWidth && height === viewHeight) return;
      viewWidth = width;
      viewHeight = height;
      if (resizeFrame) return;
      resizeFrame = requestAnimationFrame(() => {
        resizeFrame = 0;
        if (destroyed) return;
        const floor = floorZoom();
        if (map.getMinZoom() !== floor) map.setMinZoom(floor);
        map.resize();
      });
    });
    observer.observe(container);
    map.on('remove', () => {
      observer.disconnect();
      cancelAnimationFrame(resizeFrame);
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
    overlay.className = 'map-labels';
    // On touch screens the labels must not swallow pans that begin on a name;
    // taps are resolved against the same boxes by the map's own click handler.
    if (coarsePointer) overlay.classList.add('is-passive');
    container.appendChild(overlay);
    const placeById = new Map(places.map((p) => [p.properties.id, p]));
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
      b.tabIndex = -1;
      overlay.appendChild(b);
      elements.set(p.properties.id, b);
    }
    let selected: string | null = null,
      visibleIds = new Set(places.map((p) => p.properties.id)),
      labelsVisible = true,
      showBoundaries = false,
      destroyed = false,
      ready = false;
    // Collision boxes from a character-count guess clip wide names at the edge
    // and pack neighbours badly. Measure once, and again when the webfont lands.
    const labelWidths = new Map<string, number>();
    const measureLabels = () => {
      for (const [id, el] of elements) {
        const width = el.offsetWidth;
        if (width > 0) labelWidths.set(id, width);
      }
      if (!destroyed) map.triggerRepaint();
    };
    measureLabels();
    void document.fonts?.ready.then(() => {
      if (!destroyed) measureLabels();
    });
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
    const dotPositions = new Float32Array(places.length * 3);
    const dotColors = new Float32Array(places.length * 4);
    dotGeometry.setAttribute(
      'position',
      new THREE.BufferAttribute(dotPositions, 3).setUsage(
        THREE.DynamicDrawUsage,
      ),
    );
    dotGeometry.setAttribute(
      'color',
      new THREE.BufferAttribute(dotColors, 4).setUsage(THREE.DynamicDrawUsage),
    );
    const dotMaterial = new THREE.PointsMaterial({
      vertexColors: true,
      color: '#f2edc2',
      // gl_PointSize is in device pixels, so match the canvas pixel ratio.
      size:
        4 * Math.min(window.devicePixelRatio || 1, lightweight ? 1.25 : 1.5),
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.95,
      depthTest: true,
      depthWrite: false,
    });
    const dots = new THREE.Points(dotGeometry, dotMaterial);
    dots.frustumCulled = false;
    scene.add(dots);
    let disposed3D = false;
    const dispose3D = () => {
      if (disposed3D) return;
      disposed3D = true;
      geometry.dispose();
      material.dispose();
      dotGeometry.dispose();
      dotMaterial.dispose();
      renderer?.dispose();
      renderer = undefined;
    };
    const layout = new StableLabelLayout();
    let elevationRevision = 0,
      elevationStale = false,
      elevationStamp = 0;
    map.on('sourcedata', (event) => {
      if (event.sourceId === 'terrain') elevationStale = true;
    });
    type LabelState = {
      ground?: number;
      revision: number;
      alpha: number;
      // Last values written to the DOM, so idle frames touch nothing.
      shown: number;
      x: number;
      y: number;
      interactive: boolean;
      active: boolean;
    };
    const labelStates = new Map<string, LabelState>();
    const newState = (): LabelState => ({
      alpha: 0,
      revision: -1,
      shown: -1,
      x: Number.NaN,
      y: Number.NaN,
      interactive: false,
      active: false,
    });
    const settling = {
      until: 0,
      timer: 0 as ReturnType<typeof setTimeout> | 0,
    };
    let lastFrame = performance.now();
    map.on('moveend', () => {
      settling.until = performance.now() + SETTLE_MS;
      clearTimeout(settling.timer);
      settling.timer = setTimeout(() => {
        if (!destroyed) map.triggerRepaint();
      }, SETTLE_MS + 10);
    });
    map.on('remove', () => clearTimeout(settling.timer));
    // Reused each frame: per-frame allocation is what makes rotation stutter.
    const projection = new THREE.Matrix4(),
      offset = new THREE.Matrix4(),
      clip = new THREE.Vector4(),
      probe = new maplibregl.LngLat(0, 0);
    offset.makeTranslation(origin.x, origin.y, 0);
    type Projected = {
      p: Place;
      base: maplibregl.MercatorCoordinate;
      top: maplibregl.MercatorCoordinate;
      x: number;
      y: number;
      box: number[];
      onscreen: boolean;
    };
    const projected: Projected[] = [];
    const candidates: {
      id: string;
      box: number[];
      priority: number;
      selected: boolean;
    }[] = [];
    /** Boxes of the labels drawn last frame, for touch hit-testing. */
    const hitboxes: { id: string; box: number[] }[] = [];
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
        projection.fromArray(args.defaultProjectionData.mainMatrix);
        camera.projectionMatrix.copy(projection).multiply(offset);
        const width = viewWidth,
          height = viewHeight;
        const now = performance.now(),
          dt = Math.min(64, now - lastFrame);
        lastFrame = now;
        // DEM arrivals invalidate cached ground heights, but re-sampling every
        // place on every streamed tile is what stalls the first seconds.
        let revisionPending = false;
        if (elevationStale) {
          if (now - elevationStamp >= ELEVATION_COOLDOWN_MS) {
            elevationStale = false;
            elevationStamp = now;
            elevationRevision++;
          } else revisionPending = true;
        }
        const current = selected ? placeById.get(selected) : undefined;
        const includeSelected = !!current && !visibleIds.has(selected!);
        projected.length = 0;
        candidates.length = 0;
        let animating = false,
          count = 0;
        for (const p of places) {
          const id = p.properties.id;
          let state = labelStates.get(id);
          if (!state) {
            state = newState();
            labelStates.set(id, state);
          }
          const eligible =
            (id === selected && (includeSelected || visibleIds.has(id))) ||
            (labelsVisible && visibleIds.has(id));
          if (!eligible && state.alpha < 0.002) continue;
          const ll = p.geometry.coordinates as [number, number];
          probe.lng = ll[0];
          probe.lat = ll[1];
          const ground = cachedElevation(state, elevationRevision, () =>
            map.terrain?.getElevationForLngLatZoom(probe, 12),
          );
          if (ground === undefined) continue;
          // Elevations change with DEM arrivals/exaggeration, never with rotation.
          const stem = Math.max(
            120,
            Math.min(1100, 600 * 2 ** (11 - map.getZoom())),
          );
          const base = maplibregl.MercatorCoordinate.fromLngLat(ll, ground + 3);
          const top = maplibregl.MercatorCoordinate.fromLngLat(
            ll,
            ground + stem,
          );
          clip.set(top.x, top.y, top.z, 1).applyMatrix4(projection);
          const x = ((clip.x / clip.w + 1) * width) / 2,
            y = ((1 - clip.y / clip.w) * height) / 2;
          const bw =
            labelWidths.get(id) ??
            Math.min(250, p.properties.name.length * 7.2 + 24);
          const onscreen = labelOnScreen(
            { w: clip.w, z: clip.z, x, y, width: bw },
            { width, height, compact: compact() },
          );
          const box = [x - bw / 2, y - 30, x + bw / 2, y + 3];
          projected.push({ p, base, top, x, y, box, onscreen });
          if (onscreen && eligible)
            candidates.push({
              id,
              box,
              priority: p.properties.priority,
              selected: id === selected,
            });
        }
        const chosen = layout.update(
          candidates,
          map.isMoving() || now < settling.until,
          width < 700 ? 16 : 34,
        );
        hitboxes.length = 0;
        for (const item of projected) {
          const id = item.p.properties.id,
            state = labelStates.get(id)!,
            el = elements.get(id)!;
          const target = item.onscreen && chosen.has(id) ? 1 : 0;
          state.alpha = reduced
            ? target
            : state.alpha + (target - state.alpha) * (1 - Math.exp(-dt / 90));
          if (Math.abs(target - state.alpha) < 0.005) state.alpha = target;
          else animating = true;
          const rounded = Math.round(state.alpha * 100) / 100;
          if (rounded !== state.shown) {
            state.shown = rounded;
            el.style.opacity = String(rounded);
            el.style.visibility = rounded > 0 ? 'visible' : 'hidden';
          }
          const interactive = target === 1;
          if (interactive !== state.interactive) {
            state.interactive = interactive;
            el.style.pointerEvents = interactive ? 'auto' : 'none';
            el.tabIndex = interactive ? 0 : -1;
          }
          if (state.alpha === 0) continue;
          if (labelMoved(state, item)) {
            state.x = item.x;
            state.y = item.y;
            el.style.transform = `translate(${item.x.toFixed(1)}px,${item.y.toFixed(1)}px) translate(-50%,-100%)`;
          }
          const active = id === selected;
          if (active !== state.active) {
            state.active = active;
            el.classList.toggle('is-selected', active);
          }
          if (interactive) hitboxes.push({ id, box: item.box });
          positions.set(
            [
              item.base.x - origin.x,
              item.base.y - origin.y,
              item.base.z,
              item.top.x - origin.x,
              item.top.y - origin.y,
              item.top.z,
            ],
            count * 6,
          );
          const c = active ? [1, 0.88, 0.42] : [0.94, 0.97, 0.91];
          colors.set([...c, state.alpha, ...c, state.alpha], count * 8);
          dotPositions.set(
            [item.base.x - origin.x, item.base.y - origin.y, item.base.z],
            count * 3,
          );
          dotColors.set([...c, state.alpha], count * 4);
          count++;
        }
        if (animating || revisionPending) map.triggerRepaint();
        geometry.setDrawRange(0, count * 2);
        geometry.attributes.position.needsUpdate = true;
        geometry.attributes.color.needsUpdate = true;
        dotGeometry.setDrawRange(0, count);
        dotGeometry.attributes.position.needsUpdate = true;
        dotGeometry.attributes.color.needsUpdate = true;
        renderer.resetState();
        renderer.render(scene, camera);
        renderer.resetState();
      },
      onRemove() {
        dispose3D();
        overlay.remove();
      },
    };
    // Touch taps land on the map canvas, so resolve them against the same boxes.
    map.on('click', (event) => {
      if (!coarsePointer || !hitboxes.length) return;
      const { x, y } = event.point;
      let best: string | null = null,
        bestDistance = Infinity;
      for (const { id, box } of hitboxes) {
        if (
          x < box[0] - 6 ||
          x > box[2] + 6 ||
          y < box[1] - 6 ||
          y > box[3] + 6
        )
          continue;
        const distance = Math.hypot(
          x - (box[0] + box[2]) / 2,
          y - (box[1] + box[3]) / 2,
        );
        if (distance < bestDistance) {
          bestDistance = distance;
          best = id;
        }
      }
      const place = best ? placeById.get(best) : undefined;
      if (place) onSelect(place);
    });
    let hovered = '',
      hoverFrame = 0,
      hoverTime = 0;
    const hoverStates = new Map<string, { value: number; target: number }>();
    const animateHover = (now: number) => {
      hoverFrame = 0;
      if (destroyed) return;
      const dt = Math.min(64, now - hoverTime);
      hoverTime = now;
      let pending = false;
      for (const [id, state] of hoverStates) {
        state.value = reduced
          ? state.target
          : state.value +
            (state.target - state.value) * (1 - Math.exp(-dt / 65));
        if (Math.abs(state.value - state.target) < 0.003)
          state.value = state.target;
        else pending = true;
        map.setFeatureState(
          { source: 'municipalities', id },
          { hoverOpacity: state.value },
        );
        if (state.value === 0 && state.target === 0) hoverStates.delete(id);
      }
      if (pending) hoverFrame = requestAnimationFrame(animateHover);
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
    // Hover highlighting is a pointer affordance; touch devices never need it.
    if (!coarsePointer) {
      map.on('mousemove', 'municipality-fill', (e) => {
        if (showBoundaries && !map.isMoving())
          highlight(e.features?.[0]?.properties.id ?? '');
      });
      map.on('mouseleave', 'municipality-fill', () => {
        if (ready) highlight('');
      });
    }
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
      if (!event.altKey || event.button !== 0 || event.pointerType === 'touch')
        return;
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
      if (!orbit || event.pointerId !== orbit.pointerId) return;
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
        if (!Number.isFinite(dx) || !Number.isFinite(dy)) break;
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
    canvas.addEventListener('lostpointercapture', up, true);
    window.addEventListener('blur', up);
    map.on('remove', () => {
      window.removeEventListener('blur', up);
      canvas.removeEventListener('pointerdown', down, true);
      canvas.removeEventListener('pointermove', move, true);
      canvas.removeEventListener('pointerup', up, true);
      canvas.removeEventListener('pointercancel', up, true);
      canvas.removeEventListener('lostpointercapture', up, true);
    });
    let styled = false,
      revealTimer: ReturnType<typeof setTimeout> | undefined;
    // A style that never arrives would otherwise leave the UI loading forever.
    // Once the style parses the map is viable, so the watchdog is disarmed then
    // rather than on `load`, which also waits for the first tiles.
    let watchdog: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
      watchdog = undefined;
      if (destroyed || styled) return;
      console.warn('Cartografia: el mapa no ha arrencat a temps.');
      destroyed = true;
      map.remove();
      overlay.remove();
      dispose3D();
      onFatal();
    }, LOAD_TIMEOUT_MS);
    const reveal = () => {
      clearTimeout(revealTimer);
      revealTimer = undefined;
      if (destroyed || ready) return;
      ready = true;
      onReady();
      map.fire('move');
    };
    map.on('load', reveal);
    map.on('remove', () => clearTimeout(revealTimer));
    map.on('style.load', () => {
      if (styled) return;
      styled = true;
      clearTimeout(watchdog);
      watchdog = undefined;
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
        // `load` waits for every initial tile; on a slow connection that is a
        // long blank screen, so reveal the map a few seconds in regardless.
        revealTimer = setTimeout(reveal, REVEAL_TIMEOUT_MS);
      } catch (error) {
        console.warn('Inicialització 3D:', error);
        destroyed = true;
        map.remove();
        overlay.remove();
        dispose3D();
        onFatal();
      }
    });
    let errorAt = 0;
    map.on('error', (event) => {
      const message =
        (event as { error?: { message?: string } }).error?.message ?? '';
      // Aborted tiles are routine: every pan cancels requests still in flight.
      if (/abort/i.test(message) || /no longer requested/i.test(message))
        return;
      if (Date.now() - errorAt < 15000) return;
      errorAt = Date.now();
      console.warn('Cartografia:', message || event);
      onError(
        'No s’ha pogut carregar una part del mapa. Comprova la connexió i torna-ho a provar.',
      );
    });
    // Camera reporting is coalesced to one frame and only sent when a rounded
    // value actually changes, so panning never re-renders the React tree.
    let cameraFrame = 0;
    const lastCamera: CameraState = {
      bearing: Number.NaN,
      pitch: Number.NaN,
      lat: Number.NaN,
      lng: Number.NaN,
    };
    const reportCamera = () => {
      cameraFrame = 0;
      if (destroyed) return;
      const c = map.getCenter();
      const next = {
        bearing: Math.round(map.getBearing() * 10) / 10,
        pitch: Math.round(map.getPitch() * 10) / 10,
        lat: Math.round(c.lat * 10000) / 10000,
        lng: Math.round(c.lng * 10000) / 10000,
      };
      if (
        next.bearing === lastCamera.bearing &&
        next.pitch === lastCamera.pitch &&
        next.lat === lastCamera.lat &&
        next.lng === lastCamera.lng
      )
        return;
      Object.assign(lastCamera, next);
      onMove(next);
    };
    const scheduleCamera = () => {
      if (!cameraFrame) cameraFrame = requestAnimationFrame(reportCamera);
    };
    map.on('move', scheduleCamera);
    map.on('moveend', scheduleCamera);
    map.on('remove', () => cancelAnimationFrame(cameraFrame));
    let selectionFlight: ReturnType<typeof setTimeout> | undefined;
    map.on('dragstart', () => clearTimeout(selectionFlight));
    map.on('remove', () => clearTimeout(selectionFlight));
    const fly = (opts: maplibregl.FlyToOptions) =>
      map.flyTo({ ...opts, duration: reduced ? 0 : 1500, essential: false });
    // Repeated taps on +/- must compound from the pending target, not from the
    // zoom the running animation happens to be passing through.
    let zoomTarget: number | null = null,
      zoomTimer: ReturnType<typeof setTimeout> | undefined;
    const releaseZoom = () => {
      zoomTarget = null;
      clearTimeout(zoomTimer);
    };
    map.on('wheel', releaseZoom);
    map.on('dragstart', releaseZoom);
    map.on('touchstart', releaseZoom);
    map.on('remove', () => clearTimeout(zoomTimer));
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
                left: Math.min(viewWidth * 0.65, viewWidth <= 760 ? 246 : 320),
                right: viewWidth <= 760 ? 12 : 88,
                top: 0,
                bottom: 0,
              },
            });
          }, 0);
        map.triggerRepaint();
      },
      filter(p) {
        visibleIds = new Set(p.map((place) => place.properties.id));
        layout.clear();
        map.triggerRepaint();
      },
      exaggerate(n) {
        const value = Math.max(1, Math.min(4, Number.isFinite(n) ? n : 2));
        if (map.getTerrain()?.exaggeration === value) return;
        map.stop();
        elevationStale = false;
        elevationStamp = 0;
        elevationRevision++;
        map.setTerrain({ source: 'terrain', exaggeration: value });
        // Forces the transform to resample the DEM at the unchanged camera.
        map.jumpTo({ center: map.getCenter(), zoom: map.getZoom() });
        map.triggerRepaint();
      },
      boundaries(v) {
        showBoundaries = v;
        if (!ready) return;
        highlight('');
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
        releaseZoom();
        fly({
          ...homeView(),
          padding: { top: 0, bottom: 0, left: 0, right: 0 },
        });
      },
      zoom(n) {
        const base = zoomTarget ?? map.getZoom();
        const next = Math.max(
          map.getMinZoom(),
          Math.min(map.getMaxZoom(), base + n),
        );
        if (next === zoomTarget) return;
        zoomTarget = next;
        map.easeTo({ zoom: next, duration: reduced ? 0 : 320 });
        clearTimeout(zoomTimer);
        zoomTimer = setTimeout(() => (zoomTarget = null), reduced ? 0 : 360);
      },
      north() {
        map.easeTo({ bearing: 0, duration: reduced ? 0 : 600 });
      },
      pitch(n, instant) {
        const value = Math.max(0, Math.min(70, Number.isFinite(n) ? n : 0));
        if (instant || reduced) map.jumpTo({ pitch: value });
        else map.easeTo({ pitch: value, duration: 450 });
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        clearTimeout(watchdog);
        map.remove();
        overlay.remove();
        dispose3D();
      },
    };
  } catch (error) {
    // Anything that fails while wiring the map up must not leave its canvas,
    // its label overlay or its GPU buffers behind for the fallback UI.
    try {
      map.remove();
    } catch {}
    overlay.remove();
    throw error;
  }
}
