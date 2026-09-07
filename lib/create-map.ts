import {
  StableLabelLayout,
  cachedElevation,
  type LabelCandidate,
} from './label-layout';
import { registerTerritoryTiles, TERRAIN_TILES } from './territory-tiles';
import { TERRITORY_BOUNDS } from './territory';
import { createStemRenderer, type StemRenderer } from './stem-renderer';
import maplibregl, {
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type StyleSpecification,
} from 'maplibre-gl';
import { type Place, type Municipalities } from './catalogue';
export const HOME = {
  center: [1.872, 42.423] as [number, number],
  zoom: 10.35,
  pitch: 55,
  bearing: -22,
};
const attribution =
  '<a href="https://www.icgc.cat" target="_blank">ICGC</a> · <a href="https://geoservices.ign.fr" target="_blank">IGN</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap</a> · <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank">Mapzen / SRTM</a>';
/** Terrain is baked into the site, so it loads straight from its own URL: a
 * custom protocol would add a fetch, a copy and a decode per DEM tile without
 * changing a byte of the result. */
const makeStyle = (
  tiles: ReturnType<typeof registerTerritoryTiles>,
): StyleSpecification => ({
  version: 8,
  sources: {
    terrain: {
      type: 'raster-dem',
      tiles: [TERRAIN_TILES],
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
  onMove: (bearing: number, pitch: number) => void,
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
  const tiles = registerTerritoryTiles(municipalities);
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
      // Every tile ships with the site and never expires, so skip the
      // revalidation path and let the browser decode images natively.
      refreshExpiredTiles: false,
      transformCameraUpdate: ({ center }) => {
        const lng = Math.max(1.58, Math.min(2.17, center.lng));
        const lat = Math.max(42.27, Math.min(42.63, center.lat));
        return lng === center.lng && lat === center.lat
          ? { center }
          : { center: new maplibregl.LngLat(lng, lat) };
      },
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
  let viewWidth = container.clientWidth || 1,
    viewHeight = container.clientHeight || 1;
  const observer = new ResizeObserver(() => {
    viewWidth = container.clientWidth || 1;
    viewHeight = container.clientHeight || 1;
    map.setMinZoom(Math.min(9.7, homeView().zoom - 0.35));
    map.resize();
  });
  observer.observe(container);
  map.on('remove', () => {
    observer.disconnect();
    tiles.dispose();
  });
  // Below this zoom the terrain is gridded one level coarser and each mesh is
  // subdivided further, so a tile still samples the DEM about every 60 m —
  // the same ground detail, on a quarter of the tiles.
  const COARSE_GRID_ZOOM = 11;
  const MESH_CELLS = { coarse: 240, fine: 128 };
  const coarseGrid = () => map.getZoom() < COARSE_GRID_ZOOM;
  const patched = new WeakSet<object>();
  const configureTerrain = () => {
    const terrain = map.getSource('terrain');
    // MapLibre derives both the DEM grid and the render-to-texture grid from
    // this one function. Clamping it to [11, 12] keeps the DEM pinned at its
    // maximum zoom — parent discovery never decides terrain resolution — while
    // the wide valley view drops from 42 terrain tiles to 16. Each tile costs a
    // texture pass plus a depth, a coords and a surface draw, and staying under
    // MapLibre's 30-texture render pool is what lets those textures survive
    // from one frame to the next instead of being redrawn on every one.
    if (terrain)
      terrain.calculateTileZoom = (zoom: number) =>
        Math.min(12, Math.max(COARSE_GRID_ZOOM, zoom + 1));
    const engine = map.terrain;
    if (engine && !patched.has(engine)) {
      patched.add(engine);
      // MapLibre keeps one mesh for every tile, so switching resolution means
      // swapping the cached mesh. Both are kept: the relief is re-gridded
      // whenever the valley is crossed at zoom 11, and rebuilding a 58k-vertex
      // mesh mid-gesture would stutter.
      const buildMesh = engine.getTerrainMesh.bind(engine);
      const meshes = new Map<number, ReturnType<typeof buildMesh>>();
      engine.getTerrainMesh = (tileID) => {
        const cells = coarseGrid() ? MESH_CELLS.coarse : MESH_CELLS.fine;
        const cached = meshes.get(cells);
        if (cached) return cached;
        engine.meshSize = cells;
        engine._meshCache = {};
        const mesh = buildMesh(tileID);
        meshes.set(cells, mesh);
        return mesh;
      };
      map.on('remove', () => {
        // MapLibre disposes whichever mesh its own cache still holds.
        for (const mesh of meshes.values())
          if (mesh.vertexBuffer) mesh.destroy();
        meshes.clear();
      });
    }
    // Source bounds limit downloads, but MapLibre 5.21's terrain manager still
    // creates and draws a full viewport of meshes. Keep only the tiles that
    // actually meet a municipality — the bounds are a rectangle drawn around a
    // diagonal valley, so its corners hold nothing. The filtered list is
    // cached per tileset revision: it is read several times per frame.
    const manager = engine?.tileManager;
    if (manager && !patched.has(manager)) {
      patched.add(manager);
      const renderable = manager.getRenderableTiles.bind(manager);
      let cacheKeys: unknown = null;
      let cached: ReturnType<typeof renderable> = [];
      manager.getRenderableTiles = () => {
        const keys = (manager as unknown as { _renderableTilesKeys: string[] })
          ._renderableTilesKeys;
        if (keys !== cacheKeys) {
          cacheKeys = keys;
          cached = renderable().filter(({ tileID: { canonical: c } }) =>
            tiles.covers(c.z, c.x, c.y),
          );
        }
        return cached;
      };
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
  const count = places.length;
  const ids = places.map((p) => p.properties.id);
  /** Per-label DOM node plus the last values written to it. Style writes are
   * the most expensive thing this overlay does, so none is repeated. */
  type LabelView = {
    el: HTMLButtonElement;
    alpha: number;
    x: number;
    y: number;
    shown: boolean;
    interactive: boolean;
    active: boolean;
  };
  const views: LabelView[] = places.map((p) => {
    const el = document.createElement('button');
    el.className = 'village-label';
    el.textContent = p.properties.name;
    el.title = `Explora ${p.properties.name}`;
    el.setAttribute('aria-label', `Explora ${p.properties.name}`);
    el.addEventListener('click', () => onSelect(p));
    el.style.opacity = '0';
    el.style.visibility = 'hidden';
    el.tabIndex = -1;
    overlay.appendChild(el);
    return {
      el,
      alpha: 0,
      x: NaN,
      y: NaN,
      shown: false,
      interactive: false,
      active: false,
    };
  });
  let selected: string | null = null,
    visible = places,
    labelsVisible = true,
    showBoundaries = false,
    destroyed = false,
    ready = false;

  // Mercator position and the altitude→mercator scale never change for a
  // settlement, so the trigonometry runs once instead of once per frame.
  const mercX = new Float64Array(count),
    mercY = new Float64Array(count),
    mercZ = new Float64Array(count),
    halfWidth = new Float64Array(count),
    demTile: string[] = [];
  for (let i = 0; i < count; i++) {
    const ll = places[i].geometry.coordinates as [number, number];
    const ground = maplibregl.MercatorCoordinate.fromLngLat(ll, 0);
    mercX[i] = ground.x;
    mercY[i] = ground.y;
    mercZ[i] = maplibregl.MercatorCoordinate.fromLngLat(ll, 1).z - ground.z;
    halfWidth[i] =
      Math.min(250, places[i].properties.name.length * 7.2 + 24) / 2;
    demTile.push(
      `${Math.floor(ground.x * 2048)}/${Math.floor(ground.y * 2048)}`,
    );
  }
  const origin = maplibregl.MercatorCoordinate.fromLngLat(HOME.center);

  const layout = new StableLabelLayout();
  // A DEM tile only moves the settlements standing on it, and exaggeration
  // moves all of them. Stamps stay monotonic so a cached sample is never
  // mistaken for a fresh one.
  let stamp = 1,
    groundStamp = 1;
  const tileStamp = new Map<string, number>();
  const revisionFor = (i: number) =>
    Math.max(groundStamp, tileStamp.get(demTile[i]) ?? 0);
  map.on('sourcedata', (event) => {
    if (event.sourceId !== 'terrain' || !event.tile) return;
    const { x, y, z } = event.tile.tileID.canonical as {
      x: number;
      y: number;
      z: number;
    };
    const shift = 11 - z;
    if (shift <= 0) {
      tileStamp.set(`${x >> -shift}/${y >> -shift}`, ++stamp);
      return;
    }
    // A coarse parent covers a block of z11 keys; invalidate the block.
    const span = 1 << shift,
      x0 = x << shift,
      y0 = y << shift,
      next = ++stamp;
    for (let dx = 0; dx < span; dx++)
      for (let dy = 0; dy < span; dy++)
        tileStamp.set(`${x0 + dx}/${y0 + dy}`, next);
  });
  const labelStates = places.map(() => ({
    ground: undefined as number | undefined,
    revision: -1,
    alpha: 0,
  }));
  const sampleGround = places.map((p) => {
    const lngLat = new maplibregl.LngLat(
      ...(p.geometry.coordinates as [number, number]),
    );
    return () => map.terrain?.getElevationForLngLatZoom(lngLat, 12);
  });
  const settling = { until: 0, timer: 0 as ReturnType<typeof setTimeout> | 0 };
  let lastFrame = performance.now();
  map.on('moveend', () => {
    settling.until = performance.now() + 180;
    clearTimeout(settling.timer);
    settling.timer = setTimeout(() => map.triggerRepaint(), 190);
  });

  // Scratch space for the render loop; nothing below allocates per frame.
  const projIndex = new Int32Array(count),
    projBaseZ = new Float64Array(count),
    projTopZ = new Float64Array(count),
    projX = new Float64Array(count),
    projY = new Float64Array(count),
    projOnscreen = new Uint8Array(count),
    boxPool: number[][] = places.map(() => [0, 0, 0, 0]),
    candidatePool: LabelCandidate[] = places.map(() => ({
      id: '',
      box: [0, 0, 0, 0],
      priority: 0,
      selected: false,
    })),
    candidates: LabelCandidate[] = [],
    stemMatrix = new Float32Array(16);
  const eligible = new Set<string>();
  let eligibleDirty = true;
  const refreshEligible = () => {
    eligible.clear();
    if (labelsVisible) for (const p of visible) eligible.add(p.properties.id);
    if (selected) eligible.add(selected);
    eligibleDirty = false;
  };

  let stems: StemRenderer | undefined;
  const layer: CustomLayerInterface = {
    id: 'village-stems',
    type: 'custom',
    renderingMode: '3d',
    onAdd(_map, gl) {
      stems = createStemRenderer(gl, count);
    },
    render(_gl, args: CustomRenderMethodInput) {
      if (!stems || destroyed) return;
      const m = args.defaultProjectionData.mainMatrix;
      const ox = origin.x,
        oy = origin.y;
      for (let i = 0; i < 12; i++) stemMatrix[i] = m[i];
      stemMatrix[12] = m[0] * ox + m[4] * oy + m[12];
      stemMatrix[13] = m[1] * ox + m[5] * oy + m[13];
      stemMatrix[14] = m[2] * ox + m[6] * oy + m[14];
      stemMatrix[15] = m[3] * ox + m[7] * oy + m[15];
      const width = viewWidth,
        height = viewHeight;
      const now = performance.now(),
        dt = Math.min(64, now - lastFrame);
      lastFrame = now;
      if (eligibleDirty) refreshEligible();
      // Elevations change with DEM arrivals/exaggeration, never with rotation.
      const stem = Math.max(
        120,
        Math.min(1100, 600 * 2 ** (11 - map.getZoom())),
      );
      let animating = false,
        projected = 0,
        chosenCount = 0;
      for (let i = 0; i < count; i++) {
        const state = labelStates[i];
        const wanted = eligible.has(ids[i]);
        if (!wanted && state.alpha < 0.002) continue;
        const ground = cachedElevation(state, revisionFor(i), sampleGround[i]);
        if (ground === undefined) continue;
        const zScale = mercZ[i],
          mx = mercX[i],
          my = mercY[i],
          topZ = (ground + stem) * zScale;
        const cw = m[3] * mx + m[7] * my + m[11] * topZ + m[15];
        const cx = m[0] * mx + m[4] * my + m[8] * topZ + m[12];
        const cy = m[1] * mx + m[5] * my + m[9] * topZ + m[13];
        const cz = m[2] * mx + m[6] * my + m[10] * topZ + m[14];
        const x = ((cx / cw + 1) * width) / 2,
          y = ((1 - cy / cw) * height) / 2;
        const k = projected++;
        projIndex[k] = i;
        projBaseZ[k] = (ground + 3) * zScale;
        projTopZ[k] = topZ;
        projX[k] = x;
        projY[k] = y;
        const onscreen =
          cw > 0 &&
          cz / cw <= 1 &&
          x > 10 &&
          x < width - 10 &&
          y > 25 &&
          y < height - 25;
        projOnscreen[k] = onscreen ? 1 : 0;
        if (onscreen && wanted) {
          const box = boxPool[k];
          box[0] = x - halfWidth[i];
          box[1] = y - 30;
          box[2] = x + halfWidth[i];
          box[3] = y + 3;
          const candidate = candidatePool[chosenCount++];
          candidate.id = ids[i];
          candidate.box = box;
          candidate.priority = places[i].properties.priority;
          candidate.selected = ids[i] === selected;
          candidates[chosenCount - 1] = candidate;
        }
      }
      candidates.length = chosenCount;
      const chosen = layout.update(
        candidates,
        map.isMoving() || now < settling.until,
        width < 700 ? 16 : 34,
      );
      const vertices = stems.vertices;
      let drawn = 0;
      for (let k = 0; k < projected; k++) {
        const i = projIndex[k],
          state = labelStates[i],
          view = views[i],
          id = ids[i];
        const target =
          projOnscreen[k] && eligible.has(id) && chosen.has(id) ? 1 : 0;
        state.alpha = reduced
          ? target
          : state.alpha + (target - state.alpha) * (1 - Math.exp(-dt / 90));
        if (Math.abs(target - state.alpha) < 0.005) state.alpha = target;
        else animating = true;
        const alpha = state.alpha;
        if (alpha === 0 && !view.shown) continue;
        if (view.alpha !== alpha) {
          view.alpha = alpha;
          view.el.style.opacity = alpha === 1 ? '1' : alpha.toFixed(3);
        }
        const show = alpha > 0;
        if (view.shown !== show) {
          view.shown = show;
          view.el.style.visibility = show ? 'visible' : 'hidden';
          // Only the names actually on the relief are worth a compositor layer.
          view.el.style.willChange = show ? 'transform' : '';
        }
        const interactive = target === 1;
        if (view.interactive !== interactive) {
          view.interactive = interactive;
          view.el.style.pointerEvents = interactive ? 'auto' : 'none';
          view.el.tabIndex = interactive ? 0 : -1;
        }
        const x = projX[k],
          y = projY[k];
        if (view.x !== x || view.y !== y) {
          view.x = x;
          view.y = y;
          view.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`;
        }
        const active = id === selected;
        if (view.active !== active) {
          view.active = active;
          view.el.classList.toggle('is-selected', active);
        }
        if (alpha === 0) continue;
        const r = active ? 1 : 0.94,
          g = active ? 0.88 : 0.97,
          b = active ? 0.42 : 0.91;
        let o = drawn * 14;
        vertices[o] = mercX[i] - origin.x;
        vertices[o + 1] = mercY[i] - origin.y;
        vertices[o + 2] = projBaseZ[k];
        vertices[o + 3] = r;
        vertices[o + 4] = g;
        vertices[o + 5] = b;
        vertices[o + 6] = alpha;
        o += 7;
        vertices[o] = mercX[i] - origin.x;
        vertices[o + 1] = mercY[i] - origin.y;
        vertices[o + 2] = projTopZ[k];
        vertices[o + 3] = r;
        vertices[o + 4] = g;
        vertices[o + 5] = b;
        vertices[o + 6] = alpha;
        drawn++;
      }
      if (animating) map.triggerRepaint();
      stems.draw(stemMatrix, drawn);
    },
    onRemove() {
      clearTimeout(settling.timer);
      stems?.destroy();
      stems = undefined;
      overlay.remove();
    },
  };
  let hovered = '',
    hoverFrame = 0,
    hoverTime = 0;
  const hoverStates = new Map<
    string,
    { value: number; sent: number; target: number }
  >();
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
      // Each feature-state write rebuilds and re-uploads the fill's paint
      // buffer, so only send a value the shader can tell apart.
      const step = Math.round(state.value * 32) / 32;
      if (step !== state.sent) {
        state.sent = step;
        map.setFeatureState(
          { source: 'municipalities', id },
          { hoverOpacity: step },
        );
      }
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
      const state = hoverStates.get(id) ?? { value: 0, sent: -1, target: 0.3 };
      state.target = 0.3;
      hoverStates.set(id, state);
    }
    if (!hoverFrame && hoverStates.size) {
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
  let orbitFrame = 0,
    orbitX = 0,
    orbitY = 0;
  const applyOrbit = () => {
    orbitFrame = 0;
    if (!orbit) return;
    map.easeTo({
      around: orbit.pivot,
      bearing: orbit.bearing + (orbitX - orbit.x) * 0.3,
      pitch: Math.max(0, Math.min(70, orbit.pitch - (orbitY - orbit.y) * 0.25)),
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
  // Pointer devices report far faster than the map can draw; fold every move
  // into the next frame so one drag never queues a backlog of camera updates.
  const move = (event: PointerEvent) => {
    if (!orbit) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    orbitX = event.clientX;
    orbitY = event.clientY;
    if (!orbitFrame) orbitFrame = requestAnimationFrame(applyOrbit);
  };
  const up = () => {
    if (!orbit) return;
    if (canvas.hasPointerCapture(orbit.pointerId))
      canvas.releasePointerCapture(orbit.pointerId);
    orbit = null;
    cancelAnimationFrame(orbitFrame);
    orbitFrame = 0;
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
  // Panning changes neither bearing nor pitch, so the readouts beside the map
  // are only told about the rotations they actually display.
  let lastBearing = NaN,
    lastPitch = NaN;
  const reportCamera = () => {
    const bearing = map.getBearing(),
      pitch = map.getPitch();
    if (
      Math.abs(bearing - lastBearing) < 0.05 &&
      Math.abs(pitch - lastPitch) < 0.05
    )
      return;
    lastBearing = bearing;
    lastPitch = pitch;
    onMove(bearing, pitch);
  };
  map.on('move', reportCamera);
  map.on('moveend', reportCamera);
  map.on('load', () => {
    if (destroyed) return;
    try {
      map.addSource('municipalities', {
        type: 'geojson',
        data: municipalities,
        promoteId: 'id',
      });
      // A transparent fill is not a free fill: MapLibre cannot prove that a
      // feature-state opacity evaluates to zero, so the layer would be drawn
      // into every terrain tile texture on every frame even while invisible.
      // It only joins the render list once boundaries are switched on.
      map.addLayer({
        id: 'municipality-fill',
        type: 'fill',
        source: 'municipalities',
        layout: { visibility: 'none' },
        paint: {
          'fill-color': '#f1dd8c',
          'fill-opacity': ['coalesce', ['feature-state', 'hoverOpacity'], 0],
        },
      });
      // Line opacity is a plain constant, which MapLibre does skip at zero, so
      // this layer stays addressable and keeps its fade in and out.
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
      reportCamera();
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
  let selectionFlight: ReturnType<typeof setTimeout> | undefined;
  map.on('dragstart', () => clearTimeout(selectionFlight));
  map.on('remove', () => clearTimeout(selectionFlight));
  const fly = (opts: maplibregl.FlyToOptions) =>
    map.flyTo({ ...opts, duration: reduced ? 0 : 1500, essential: false });
  return {
    select(p) {
      selected = p?.properties.id ?? null;
      eligibleDirty = true;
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
      eligibleDirty = true;
      layout.clear();
      map.triggerRepaint();
    },
    exaggerate(n) {
      if (map.getTerrain()?.exaggeration === n) return;
      map.stop();
      groundStamp = ++stamp;
      map.setTerrain({ source: 'terrain', exaggeration: n });
      map.jumpTo({ center: map.getCenter(), zoom: map.getZoom() });
      map.triggerRepaint();
    },
    boundaries(v) {
      showBoundaries = v;
      if (!ready) return;
      if (!v) {
        // Nothing may keep animating a layer that is about to leave the
        // render list, so the highlight is dropped rather than faded out.
        hovered = '';
        cancelAnimationFrame(hoverFrame);
        hoverFrame = 0;
        for (const id of hoverStates.keys())
          map.setFeatureState(
            { source: 'municipalities', id },
            { hoverOpacity: 0 },
          );
        hoverStates.clear();
      }
      map.setLayoutProperty(
        'municipality-fill',
        'visibility',
        v ? 'visible' : 'none',
      );
      map.setPaintProperty('municipality-lines', 'line-opacity', v ? 0.65 : 0);
    },
    labels(v) {
      labelsVisible = v;
      eligibleDirty = true;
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
