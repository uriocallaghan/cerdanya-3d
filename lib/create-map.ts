import {
  StableLabelLayout,
  labelBudget,
  cachedElevation,
  labelMoved,
  labelOnScreen,
  type LabelCandidate,
} from './label-layout';
import {
  registerTerritoryTiles,
  bakedURL,
  BAKED_ZOOM,
} from './territory-tiles';
import { attachGestures } from './gestures';
import { TERRITORY_BOUNDS } from './territory';
import {
  StemField,
  mercatorX,
  mercatorY,
  mercatorZPerMetre,
  translateMatrix,
} from './stems';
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
const makeStyle = (
  tiles: ReturnType<typeof registerTerritoryTiles>,
  fade: number,
): StyleSpecification => ({
  version: 8,
  sources: {
    terrain: {
      type: 'raster-dem',
      tiles: [bakedURL('dem')],
      bounds: TERRITORY_BOUNDS,
      tileSize: 256,
      encoding: 'terrarium',
      maxzoom: 11,
      attribution,
    },
    // The photography down to z14 ships with the site as WebP, so it arrives
    // with the relief, straight from the CDN and cached for good, and the map
    // can show the moment both are in. It stays beneath, enlarged, wherever
    // a close-up has not arrived yet.
    'imagery-base': {
      type: 'raster',
      tiles: [bakedURL('imagery')],
      tileSize: 256,
      maxzoom: BAKED_ZOOM,
      bounds: TERRITORY_BOUNDS,
    },
    // Close-ups come live from ICGC and IGN, seconds away on a slow line;
    // they fade in over the overview instead of holding up the map.
    imagery: {
      type: 'raster',
      tiles: [tiles.url],
      tileSize: 256,
      minzoom: BAKED_ZOOM + 1,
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
    ...(['imagery-base', 'imagery'] as const).map((id) => ({
      id,
      type: 'raster' as const,
      source: id,
      // A hidden layer requests nothing. MapLibre fetches sixteen images at
      // a time, and a slow close-up would hold up the overview behind it, so
      // the close-ups only start once the map is on screen.
      layout: {
        visibility: id === 'imagery' ? ('none' as const) : ('visible' as const),
      },
      paint: {
        'raster-saturation': -0.1,
        'raster-contrast': 0.04,
        'raster-fade-duration': fade,
      },
    })),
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
/** The private surface of MapLibre's painter that this adapter leans on. */
type Painter = {
  maybeDrawDepthAndCoords?: (requireExact: boolean) => void;
  context?: unknown;
  renderToTexture?: { pool?: RenderPool } | null;
};
/** MapLibre's pool of render-to-texture targets, likewise private. */
type RenderPool = { destruct: () => void };
type RenderPoolClass = new (
  context: unknown,
  size: number,
  tileSize: number,
) => RenderPool;
/** Render-to-texture targets kept alive at once. MapLibre keeps 30, and the
 * opening view alone drapes the photography over 46 terrain tiles. */
const RTT_POOL = 96;
/** The private surface of MapLibre's terrain tile manager, likewise. */
type TerrainTiles = {
  _renderableTilesKeys?: string[];
  _tiles?: Record<string, { tileID: maplibregl.OverscaledTileID }>;
  update?: (...args: never[]) => void;
  getTerrainCoords?: (
    tileID: { key: string },
    ranges?: unknown,
  ) => Record<string, unknown>;
};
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
  /** The steepest tilt this device allows, for the control that sets it. */
  maxPitch: number;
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
/** Extra reach around a name's box for a finger tap. */
const TAP_SLOP = 12;
/** Vertical field of view in degrees. MapLibre's default 36.87° frames the
 * valley like a long lens: the ridges crowd the edges and the far end of the
 * plain falls outside. A wider angle opens the sweep without changing the
 * scale at the centre, because the camera simply steps back to compensate. */
const FIELD_OF_VIEW = 58;
/** A phone pays for the extra distance twice, in tiles and in fill. */
const FIELD_OF_VIEW_COMPACT = 52;
/** Looking straight down, a wide angle is wrong in the other direction: it
 * shows the flank of every mountain away from the centre, so the valley reads
 * as a bowl seen from inside instead of a map seen from above. A long lens
 * flattens that out; by 20 degrees the view is near enough orthographic. */
const FIELD_OF_VIEW_OVERHEAD = 20;
/** The tilt at which the lens has opened all the way. */
const FIELD_OF_VIEW_PITCH = 50;
/** MapLibre's own default, which every stored zoom was framed against. */
const FIELD_OF_VIEW_DEFAULT = 36.87;
/** Zoom keeps the scale at the centre of the view, so a wider angle shows
 * proportionally more ground around it. Give that back, and the opening view
 * frames the same valley as before — only with far more depth to it. */
const fovZoomOffset = (fov: number) =>
  Math.log2(
    Math.tan((fov * Math.PI) / 360) /
      Math.tan((FIELD_OF_VIEW_DEFAULT * Math.PI) / 360),
  );
export function createMap(
  container: HTMLElement,
  places: Place[],
  municipalities: Municipalities,
  onSelect: (p: Place) => void,
  onDismiss: () => void,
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
      fovZoom +
      Math.min(0, Math.log2(viewWidth / 1440)) +
      (compact() ? 0.7 : 0),
    bearing: compact() ? 55 : HOME.bearing,
    pitch: compact() ? 45 : HOME.pitch,
  });
  /** The zoom at which the whole territory fits the viewport, looking straight
   * down. On a phone the valley is wider than the screen well before the
   * oblique floor, so without this a flat overhead view cannot frame the atlas
   * it is an atlas of, and the button to pull back further does nothing. */
  const fitZoom = () => {
    const [west, south, east, north] = TERRITORY_BOUNDS;
    const across = mercatorX(east) - mercatorX(west),
      down = Math.abs(mercatorY(south) - mercatorY(north));
    return Math.min(
      Math.log2(viewWidth / (512 * across)),
      Math.log2(viewHeight / (512 * down)),
    );
  };
  const floorZoom = () =>
    Math.min(9.7, homeView().zoom - 0.35, fitZoom() - 0.15);
  const coarsePointer = !window.matchMedia('(hover: hover) and (pointer: fine)')
    .matches;
  const lightweight = coarsePointer || Math.max(viewWidth, viewHeight) < 900;
  const terrainMesh = lightweight ? 64 : 128;
  // A near-horizon view multiplies the terrain tiles in flight, which a phone
  // pays for twice over; 85 is where MapLibre's projection still behaves.
  const maxPitch = lightweight ? 80 : 85;
  const fieldOfView = lightweight ? FIELD_OF_VIEW_COMPACT : FIELD_OF_VIEW;
  /** The lens opens with the tilt: wide and deep when the camera leans over
   * the valley, long and flat when it looks down on it. */
  const fovAt = (pitch: number) =>
    FIELD_OF_VIEW_OVERHEAD +
    (fieldOfView - FIELD_OF_VIEW_OVERHEAD) *
      Math.min(1, Math.max(0, pitch) / FIELD_OF_VIEW_PITCH);
  const fovZoom = fovZoomOffset(fovAt(compact() ? 45 : HOME.pitch));
  const tiles = registerTerritoryTiles(municipalities, () =>
    onError(
      'Algunes fotografies de detall no estan disponibles. Es mostra la imatge general de la vall.',
    ),
  );
  // Sixteen images in flight is MapLibre's default, and one slow close-up
  // from ICGC or IGN holds a slot the local overview could have used.
  maplibregl.setMaxParallelImageRequests(32);
  const pixelRatio = Math.min(
    window.devicePixelRatio || 1,
    lightweight ? 1.25 : 1.5,
  );
  let map: maplibregl.Map;
  try {
    map = new maplibregl.Map({
      container,
      // A long cross-fade keeps the whole raster layer repainting after the
      // camera has already stopped; a phone feels that on every pan.
      style: makeStyle(tiles, reduced ? 0 : lightweight ? 180 : 500),
      ...homeView(),
      renderWorldCopies: false,
      trackResize: false,
      pixelRatio,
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
      maxPitch,
      canvasContextAttributes: {
        antialias: false,
        powerPreference: 'high-performance',
      },
      attributionControl: false,
      // A finger never holds still the way a mouse does; 3px turns ordinary
      // taps into one-pixel drags that swallow the click.
      clickTolerance: 6,
      fadeDuration: reduced ? 0 : lightweight ? 120 : 250,
      refreshExpiredTiles: false,
      locale: {
        'AttributionControl.ToggleAttribution': 'Mostra les atribucions',
      },
    });
  } catch (error) {
    tiles.dispose();
    throw error;
  }
  let appliedFov = fovAt(map.getPitch());
  map.setVerticalFieldOfView(appliedFov);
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
    // Drags, pinches, twists, tilts, orbits and zooms hold the ground under
    // the pointer; MapLibre's own versions lose it once terrain is on.
    const gestures = attachGestures(map, container, {
      reduced,
      fieldOfView: fovAt,
    });
    const boundedManagers = new WeakSet<object>(),
      deferredPicking = new WeakSet<object>(),
      sizedPools = new WeakSet<object>();
    let previousPool: RenderPool | undefined;
    const configureTerrain = () => {
      // MapLibre uses DEM z = render z - 1. Fix render z12 and source z11
      // together; parent discovery must never decide the terrain resolution.
      const terrain = map.getSource('terrain');
      if (terrain) terrain.calculateTileZoom = () => 12;
      // Every frame of a camera move draws the terrain mesh three times: once
      // for the depth buffer, once for the picking coordinates and once for
      // the picture. The 128-cell mesh matches the DEM, but a phone cannot
      // show a quad two pixels wide, so there it is halved and the whole
      // vertex cost of all three passes drops fourfold. Must be set before
      // the first frame, because the mesh is built once and cached.
      if (map.terrain && map.terrain.meshSize !== terrainMesh)
        map.terrain.meshSize = terrainMesh;
      // Source bounds limit downloads, but MapLibre 5.21's terrain manager still
      // creates and draws a full viewport of blank meshes. Cull those meshes from
      // both the terrain draw passes and the render-to-texture pass. Keep the
      // original 128-cell mesh and fixed DEM so surface detail/anchors stay intact.
      // Each frame of a camera move redraws the terrain mesh into a depth and
      // a coords buffer as well as onto the screen, tripling the geometry.
      // Both buffers have exactly one reader: terrain.pointCoordinate, behind
      // unproject and queryRenderedFeatures, which refreshes them itself
      // first, and Marker opacity, and this atlas places no Marker. During an
      // animated move -- a flight, the zoom buttons, the inertia after a
      // fling, a gesture of our own, which pins its ground point once at the
      // start -- nothing reads them at all, so the refresh is pure waste.
      // A mouse drag keeps it: there the pointer events unproject as they
      // arrive, and they would each pay for a redraw instead.
      const painter = (map as unknown as { painter?: Painter }).painter;
      if (painter?.maybeDrawDepthAndCoords && !deferredPicking.has(painter)) {
        deferredPicking.add(painter);
        const refresh = painter.maybeDrawDepthAndCoords.bind(painter);
        painter.maybeDrawDepthAndCoords = (exact: boolean) => {
          if (!exact && (map.isEasing() || gestures.moving())) return;
          refresh(exact);
        };
      }
      // The photography is painted into one texture per terrain tile and the
      // mesh is drawn with those. MapLibre keeps 30 such textures, and the
      // opening view has 46 tiles: the pool overflowed every frame, so every
      // frame repainted all 46 from scratch -- some fifty million pixels --
      // instead of reusing them, and a drag on an M3 at 1.5x dropped to 33 ms
      // frames. A pool the view fits in repaints only the tiles that changed.
      // Each target was also 1024 px square for a tile that covers about
      // 512 CSS px at most, four times the pixels the screen can show and
      // shimmering when shrunk; sized to the canvas density, 96 of them take
      // less memory than MapLibre's 30. Every setTerrain (the relief control
      // calls it) builds a new pool and never frees the old one, so the
      // replaced pool is freed here.
      const rtt = painter?.renderToTexture;
      if (painter?.context && rtt?.pool && !sizedPools.has(rtt)) {
        sizedPools.add(rtt);
        const stock = rtt.pool,
          Pool = stock.constructor as RenderPoolClass;
        rtt.pool = new Pool(
          painter.context,
          RTT_POOL,
          Math.ceil((512 * pixelRatio) / 128) * 128,
        );
        stock.destruct();
        previousPool?.destruct();
        previousPool = rtt.pool;
        // Tiles remember their texture by pool slot; none of those survive.
        map.terrain?.tileManager.freeRtt();
      }
      const manager = map.terrain?.tileManager;
      if (manager && !boundedManagers.has(manager)) {
        boundedManagers.add(manager);
        const inner = manager as unknown as TerrainTiles;
        if (terrain?.hasTile) {
          const renderable = manager.getRenderableTiles.bind(manager);
          manager.getRenderableTiles = () =>
            renderable().filter((tile) => terrain.hasTile!(tile.tileID));
          // The list of renderable keys is what the per-frame matrix work
          // below walks, and it is not the same list as getRenderableTiles.
          // Drop the tiles outside the territory from it too: at a wide
          // angle most of the frame is empty sky and blank plateau.
          const update = inner.update?.bind(inner);
          if (update)
            inner.update = (...args) => {
              update(...args);
              const keys = inner._renderableTilesKeys,
                tiles = inner._tiles;
              if (!keys || !tiles) return;
              const kept = keys.filter((key) => {
                const tile = tiles[key];
                return !tile || terrain.hasTile!(tile.tileID);
              });
              if (kept.length !== keys.length)
                inner._renderableTilesKeys = kept;
            };
        }
        // For every visible source tile, MapLibre walks every renderable
        // terrain tile and builds a fresh 4x4 matrix for each pair -- two
        // typed arrays and a tile-id clone per pair, every frame. With some
        // fifty tiles of each that is thousands of allocations a frame, and
        // it measures as half of the whole frame. The matrices depend only
        // on the two tile ids, so they stay valid for as long as the set of
        // renderable tiles does; a changed set throws the whole cache away.
        const compute = inner.getTerrainCoords?.bind(inner);
        if (compute) {
          let signature = '',
            list: string[] | undefined,
            cache = new Map<string, Record<string, unknown>>();
          inner.getTerrainCoords = (tileID, ranges) => {
            if (ranges) return compute(tileID, ranges);
            const keys = inner._renderableTilesKeys ?? [];
            // The manager builds a new array every frame, so this joins
            // once a frame rather than once a tile.
            if (keys !== list) {
              list = keys;
              const next = keys.join(' ');
              if (next !== signature) {
                signature = next;
                cache = new Map();
              }
            }
            let coords = cache.get(tileID.key);
            if (!coords) {
              coords = compute(tileID);
              cache.set(tileID.key, coords);
            }
            return coords;
          };
        }
      }
      map.triggerRepaint();
    };
    map.on('style.load', configureTerrain);
    map.on('terrain', configureTerrain);
    map.addControl(
      new maplibregl.AttributionControl({ compact: true }),
      'bottom-right',
    );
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
    const labelWidths = new Float64Array(places.length);
    const measureLabels = () => {
      places.forEach((p, i) => {
        const measured = elements.get(p.properties.id)!.offsetWidth;
        labelWidths[i] =
          measured > 0
            ? measured
            : Math.min(250, p.properties.name.length * 7.2 + 24);
      });
      if (!destroyed) map.triggerRepaint();
    };
    measureLabels();
    void document.fonts?.ready.then(() => {
      if (!destroyed) measureLabels();
    });
    // Everything about a place that the frame loop needs, computed once.
    // Mercator x/y are fixed for a fixed coordinate, and the z scale is a
    // constant per latitude, so a frame only multiplies by the altitude.
    const anchors = places.map((p) => {
      const [lng, lat] = p.geometry.coordinates as [number, number];
      return {
        id: p.properties.id,
        priority: p.properties.priority,
        x: mercatorX(lng),
        y: mercatorY(lat),
        zPerMetre: mercatorZPerMetre(lat),
        lng,
        lat,
      };
    });
    const indexById = new Map(anchors.map((a, i) => [a.id, i]));
    const originX = mercatorX(HOME.center[0]),
      originY = mercatorY(HOME.center[1]);
    const field = { instance: null as StemField | null };
    const stemMatrix = new Float32Array(16);
    // gl_PointSize is in device pixels, so match the canvas pixel ratio.
    const dotSize =
      4 * Math.min(window.devicePixelRatio || 1, lightweight ? 1.25 : 1.5);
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
    // Nothing below allocates per frame: every buffer, record and box is
    // created once here and written in place, so a pan produces no garbage.
    const n = places.length;
    const frameTopX = new Float64Array(n),
      frameTopY = new Float64Array(n),
      frameTopZ = new Float64Array(n),
      frameFootZ = new Float64Array(n),
      frameScreenX = new Float64Array(n),
      frameScreenY = new Float64Array(n),
      frameOnscreen = new Uint8Array(n),
      pending = new Int32Array(n);
    const boxes: number[][] = places.map(() => [0, 0, 0, 0]);
    const candidatePool: LabelCandidate[] = places.map((p, i) => ({
      id: p.properties.id,
      box: boxes[i],
      priority: p.properties.priority,
      selected: false,
    }));
    const candidates: LabelCandidate[] = [];
    const probe = new maplibregl.LngLat(0, 0);
    const frame = { w: 0, z: 0, x: 0, y: 0, width: 0 };
    const view = { width: 0, height: 0, compact: false };
    const moved = { x: 0, y: 0 };
    /** Indices of the labels drawn last frame, for touch hit-testing. */
    const hitboxes: number[] = [];
    const states: LabelState[] = places.map(() => newState());
    const elementList = places.map((p) => elements.get(p.properties.id)!);
    const layer: CustomLayerInterface = {
      id: 'village-stems',
      type: 'custom',
      renderingMode: '3d',
      onAdd(_map, gl) {
        field.instance = new StemField(gl as WebGL2RenderingContext, n);
      },
      render(_gl, args: CustomRenderMethodInput) {
        const stems = field.instance;
        if (!stems || destroyed) return;
        const m = args.defaultProjectionData.mainMatrix;
        translateMatrix(stemMatrix, m, originX, originY);
        const width = (view.width = viewWidth),
          height = (view.height = viewHeight);
        view.compact = compact();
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
        const selectedIndex = selected ? (indexById.get(selected) ?? -1) : -1;
        // Stem height follows the zoom, not the place: compute it once.
        const stemHeight = Math.max(
          120,
          Math.min(1100, 600 * 2 ** (11 - map.getZoom())),
        );
        candidates.length = 0;
        let animating = false,
          pendingCount = 0;
        for (let i = 0; i < n; i++) {
          const state = states[i],
            anchor = anchors[i];
          const inFilter = visibleIds.has(anchor.id);
          const eligible = i === selectedIndex || (labelsVisible && inFilter);
          if (!eligible && state.alpha < 0.002) continue;
          probe.lng = anchor.lng;
          probe.lat = anchor.lat;
          const ground = cachedElevation(state, elevationRevision, () =>
            map.terrain?.getElevationForLngLatZoom(probe, 12),
          );
          if (ground === undefined) continue;
          // Elevations change with DEM arrivals/exaggeration, not with rotation.
          const ax = anchor.x,
            ay = anchor.y,
            topZ = (ground + stemHeight) * anchor.zPerMetre;
          frameTopX[i] = ax;
          frameTopY[i] = ay;
          frameTopZ[i] = topZ;
          frameFootZ[i] = (ground + 3) * anchor.zPerMetre;
          const clipX = m[0] * ax + m[4] * ay + m[8] * topZ + m[12],
            clipY = m[1] * ax + m[5] * ay + m[9] * topZ + m[13],
            clipZ = m[2] * ax + m[6] * ay + m[10] * topZ + m[14],
            clipW = m[3] * ax + m[7] * ay + m[11] * topZ + m[15];
          const sx = ((clipX / clipW + 1) * width) / 2,
            sy = ((1 - clipY / clipW) * height) / 2;
          frameScreenX[i] = sx;
          frameScreenY[i] = sy;
          const bw = labelWidths[i];
          frame.w = clipW;
          frame.z = clipZ;
          frame.x = sx;
          frame.y = sy;
          frame.width = bw;
          const onscreen = labelOnScreen(frame, view);
          frameOnscreen[i] = onscreen ? 1 : 0;
          const box = boxes[i];
          box[0] = sx - bw / 2;
          box[1] = sy - 27;
          box[2] = sx + bw / 2;
          box[3] = sy + 2;
          pending[pendingCount++] = i;
          if (onscreen && eligible) {
            const candidate = candidatePool[i];
            candidate.selected = i === selectedIndex;
            candidates.push(candidate);
          }
        }
        const chosen = layout.update(
          candidates,
          map.isMoving() || gestures.moving() || now < settling.until,
          labelBudget(width, height),
        );
        hitboxes.length = 0;
        const positions = stems.positions,
          colors = stems.colors;
        let count = 0;
        for (let k = 0; k < pendingCount; k++) {
          const i = pending[k],
            state = states[i],
            anchor = anchors[i],
            el = elementList[i];
          const target =
            frameOnscreen[i] === 1 && chosen.has(anchor.id) ? 1 : 0;
          state.alpha = reduced
            ? target
            : state.alpha + (target - state.alpha) * (1 - Math.exp(-dt / 90));
          if (Math.abs(target - state.alpha) < 0.005) state.alpha = target;
          else animating = true;
          const rounded = Math.round(state.alpha * 100) / 100;
          if (rounded !== state.shown) {
            state.shown = rounded;
            el.style.opacity = rounded === 1 ? '1' : String(rounded);
            el.style.visibility = rounded > 0 ? 'visible' : 'hidden';
          }
          const interactive = target === 1;
          if (interactive !== state.interactive) {
            state.interactive = interactive;
            el.style.pointerEvents = interactive ? 'auto' : 'none';
            el.tabIndex = interactive ? 0 : -1;
            // Promote only the names actually on screen: 160 composited
            // layers would cost far more GPU memory than they save.
            el.classList.toggle('is-live', interactive);
          }
          if (state.alpha === 0) continue;
          moved.x = frameScreenX[i];
          moved.y = frameScreenY[i];
          if (labelMoved(state, moved)) {
            state.x = moved.x;
            state.y = moved.y;
            el.style.transform =
              'translate(' +
              Math.round(moved.x * 10) / 10 +
              'px,' +
              Math.round(moved.y * 10) / 10 +
              'px) translate(-50%,-100%)';
          }
          const active = i === selectedIndex;
          if (active !== state.active) {
            state.active = active;
            el.classList.toggle('is-selected', active);
          }
          if (interactive) hitboxes.push(i);
          const v = count * 6,
            c = count * 8;
          positions[v] = anchor.x - originX;
          positions[v + 1] = anchor.y - originY;
          positions[v + 2] = frameFootZ[i];
          positions[v + 3] = anchor.x - originX;
          positions[v + 4] = anchor.y - originY;
          positions[v + 5] = frameTopZ[i];
          const r = active ? 255 : 240,
            g = active ? 224 : 247,
            b = active ? 107 : 232,
            a = (state.alpha * 255) | 0;
          colors[c] = r;
          colors[c + 1] = g;
          colors[c + 2] = b;
          colors[c + 3] = a;
          colors[c + 4] = r;
          colors[c + 5] = g;
          colors[c + 6] = b;
          colors[c + 7] = a;
          count++;
        }
        if (animating || revisionPending) map.triggerRepaint();
        stems.upload(count);
        stems.draw(stemMatrix, count, dotSize);
      },
      onRemove() {
        field.instance?.dispose();
        field.instance = null;
        overlay.remove();
      },
    };
    // A tap that only brings a fling to a stop is not a choice of village.
    let stoppedAnimation = false;
    map.on('touchstart', () => {
      stoppedAnimation =
        map.isEasing() || map.isMoving() || gestures.stoppedFling();
    });
    // Touch taps land on the map canvas, so resolve them against the same boxes.
    map.on('click', (event) => {
      if (!coarsePointer) return;
      if (stoppedAnimation) {
        stoppedAnimation = false;
        return;
      }
      const { x, y } = event.point;
      let best = -1,
        bestDistance = Infinity;
      for (const i of hitboxes) {
        const box = boxes[i];
        if (
          x < box[0] - TAP_SLOP ||
          x > box[2] + TAP_SLOP ||
          y < box[1] - TAP_SLOP ||
          y > box[3] + TAP_SLOP
        )
          continue;
        const distance = Math.hypot(
          x - (box[0] + box[2]) / 2,
          y - (box[1] + box[3]) / 2,
        );
        if (distance < bestDistance) {
          bestDistance = distance;
          best = i;
        }
      }
      // Tapping the open map is how a phone closes whatever panel covers it.
      if (best >= 0) onSelect(places[best]);
      else if (compact()) onDismiss();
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
    let hoverPoint: maplibregl.Point | null = null,
      hoverQuery = 0;
    map.on('remove', () => {
      cancelAnimationFrame(hoverFrame);
      cancelAnimationFrame(hoverQuery);
    });
    // Hover highlighting is a pointer affordance; touch devices never need it.
    // A layer listener would query the features under every mouse event, even
    // with the boundaries off and in the middle of a drag, and over terrain
    // each query redraws the picking buffers and reads them back from the
    // GPU, a stall that costs whole frames. Ask only when the answer can
    // show, and at most once a frame.
    if (!coarsePointer) {
      map.on('mousemove', (e) => {
        if (!showBoundaries || map.isMoving() || gestures.moving()) return;
        hoverPoint = e.point;
        hoverQuery ||= requestAnimationFrame(() => {
          hoverQuery = 0;
          if (destroyed || !hoverPoint || !map.getLayer('municipality-fill'))
            return;
          const [feature] = map.queryRenderedFeatures(hoverPoint, {
            layers: ['municipality-fill'],
          });
          highlight(feature?.properties.id ?? '');
        });
      });
      map.on('mouseout', () => {
        hoverPoint = null;
        if (ready) highlight('');
      });
    }
    map.on('movestart', () => {
      if (ready) highlight('');
    });

    let styled = false,
      revealTimer: ReturnType<typeof setTimeout> | undefined;
    // A style that never arrives would otherwise leave the UI loading forever.
    // Once the style parses the map is viable, so the watchdog is disarmed then
    // rather than on `load`, which also waits for the first tiles.
    const arm = (): ReturnType<typeof setTimeout> =>
      setTimeout(() => {
        watchdog = undefined;
        if (destroyed || styled) return;
        // A background tab freezes requestAnimationFrame, and that is exactly
        // what MapLibre defers the style load onto. Waiting is not failing:
        // give the map the same budget again once the tab is back in front.
        if (document.visibilityState === 'hidden') {
          watchdog = arm();
          return;
        }
        console.warn('Cartografia: el mapa no ha arrencat a temps.');
        destroyed = true;
        map.remove();
        overlay.remove();
        onFatal();
      }, LOAD_TIMEOUT_MS);
    let watchdog: ReturnType<typeof setTimeout> | undefined = arm();
    const reveal = () => {
      clearTimeout(revealTimer);
      revealTimer = undefined;
      if (destroyed || ready) return;
      ready = true;
      map.setLayoutProperty('imagery', 'visibility', 'visible');
      onReady();
      map.fire('move');
    };
    map.on('load', reveal);
    // `load` also waits for every live close-up. Show the map as soon as the
    // relief and the overview beneath it are in; the rest fades in on top.
    map.on('sourcedata', () => {
      if (ready || !styled) return;
      const loaded = (id: string) =>
        !!map.getSource(id) && map.isSourceLoaded(id);
      if (loaded('terrain') && loaded('imagery-base')) reveal();
    });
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
      // Riding the coalesced report keeps this to one adjustment per frame,
      // and the move it fires finds nothing left to change, so it stops here.
      const fov = fovAt(next.pitch);
      if (Math.abs(fov - appliedFov) > 0.1) {
        appliedFov = fov;
        // A long lens shows proportionally less ground at the same zoom, so
        // the floor has to drop with it: otherwise flattening the camera
        // would trap the valley half outside the frame, with the button to
        // pull back already greyed out.
        map.setVerticalFieldOfView(fov);
      }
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
      maxPitch,
      pitch(n, instant) {
        const value = Math.max(
          0,
          Math.min(map.getMaxPitch(), Number.isFinite(n) ? n : 0),
        );
        if (instant || reduced) map.jumpTo({ pitch: value });
        else map.easeTo({ pitch: value, duration: 450 });
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        clearTimeout(watchdog);
        map.remove();
        overlay.remove();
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
