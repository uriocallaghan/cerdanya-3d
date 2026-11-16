import {
  StableLabelLayout,
  labelBudget,
  cachedElevation,
  labelMoved,
  labelOnScreen,
  type LabelCandidate,
  type Viewport,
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
import { lookPaint, skyFor, type Look } from './looks';
export const HOME = {
  center: [1.872, 42.423] as [number, number],
  zoom: 10.35,
  pitch: 55,
  bearing: -22,
};
const attribution =
  '<a href="https://www.icgc.cat" target="_blank">ICGC</a> · <a href="https://geoservices.ign.fr" target="_blank">IGN</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap</a> · <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank">Mapzen / SRTM</a>';
const PHOTO_LAYERS = ['imagery-soft', 'imagery-base', 'imagery'] as const;
/** Which look ingredient each photo layer belongs to. */
const photoShown = (
  id: (typeof PHOTO_LAYERS)[number],
  visible: ReturnType<typeof lookPaint>['visible'],
  revealed: boolean,
) =>
  id === 'imagery-soft'
    ? visible.soft
    : visible.photo && (id === 'imagery-base' || revealed);
const makeStyle = (
  tiles: ReturnType<typeof registerTerritoryTiles>,
  fade: number,
  look: Look,
): StyleSpecification => {
  const paint = lookPaint(look);
  const shown = (on: boolean) =>
    on ? ('visible' as const) : ('none' as const);
  return {
  version: 8,
  // Everything under the terrain is painted once into a texture per tile,
  // and MapLibre repaints those textures when the style changes, not on
  // every frame of a paint transition: a fading colour would stay frozen at
  // its first frame. Looks switch instantly instead.
  transition: { duration: 0, delay: 0 },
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
    // The same relief for colouring and shading by height, but cut just
    // inside the outline instead of six pixels beyond it (see
    // scripts/bake-relief.mjs), so the wall takes neither colour nor shade.
    relief: {
      type: 'raster-dem',
      tiles: [bakedURL('inset')],
      bounds: TERRITORY_BOUNDS,
      tileSize: 256,
      encoding: 'terrarium',
      maxzoom: 11,
    },
    // The terrain's own relief, six pixels wider than the outline: painted
    // in one colour, it gives the floating territory sides of earth and a
    // fine rim, like a drawn outline.
    edge: {
      type: 'raster-dem',
      tiles: [bakedURL('dem')],
      bounds: TERRITORY_BOUNDS,
      tileSize: 256,
      encoding: 'terrarium',
      maxzoom: 11,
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
    // The same photographs stopped at zoom 12 and enlarged beyond it: soft
    // as a brush, for the painted looks. Its tiles are the overview's own,
    // already in the HTTP cache.
    'imagery-soft': {
      type: 'raster',
      tiles: [bakedURL('imagery')],
      tileSize: 256,
      maxzoom: 12,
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
      // The haze of the sky the page paints behind the canvas: the wall
      // around the territory and the ground below it melt into the mist.
      paint: { 'background-color': 'rgba(0,0,0,0)' },
    },
    {
      id: 'relief-edge',
      type: 'color-relief',
      source: 'edge',
      paint: paint.cliff as never,
    },
    // A wash of colour by height beneath the photograph.
    {
      id: 'relief-under',
      type: 'color-relief',
      source: 'relief',
      layout: { visibility: shown(paint.visible.under) },
      paint: paint.under as never,
    },
    ...PHOTO_LAYERS.map((id) => ({
      id,
      type: 'raster' as const,
      source: id,
      // A hidden layer requests nothing. MapLibre fetches sixteen images at
      // a time, and a slow close-up would hold up the overview behind it, so
      // the close-ups only start once the map is on screen. A look without
      // photography hides both, and the map then downloads no photo at all.
      layout: { visibility: shown(photoShown(id, paint.visible, false)) },
      paint: { ...paint.photo, 'raster-fade-duration': fade },
    })),
    {
      id: 'relief-color',
      type: 'color-relief',
      source: 'relief',
      layout: { visibility: shown(paint.visible.relief) },
      paint: paint.relief as never,
    },
    {
      id: 'relief-shade',
      type: 'hillshade',
      source: 'relief',
      layout: { visibility: shown(paint.visible.shade) },
      paint: paint.shade as never,
    },
  ],
  terrain: { source: 'terrain', exaggeration: 2 },
  sky: skyFor(look),
  };
};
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
/** What the terrain hands each draw call for one mesh tile, likewise private. */
type TerrainTileData = {
  texture: unknown;
  tile?: {
    needsTerrainPrepare?: boolean;
    demTexture?: { texture: unknown } | null;
  } | null;
};
type TerrainData = {
  getTerrainData?: (tileID: { key: string }) => TerrainTileData;
  _fboDepthTexture?: unknown;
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
  /** Flat map looking straight down, or back to the oblique view. */
  dimension: (threeD: boolean) => void;
  look: (look: Look) => void;
  /** Screen space covered by the interface, in CSS pixels: names stay out
   * of it and a flight to a village centres it in what is left. */
  insets: (insets: Insets, blocked?: number[][]) => void;
  /** The steepest tilt this device allows, for the control that sets it. */
  maxPitch: number;
  destroy: () => void;
};
export type Insets = { top: number; right: number; bottom: number; left: number };
export type MapOptions = {
  container: HTMLElement;
  places: Place[];
  municipalities: Municipalities;
  look: Look;
  insets: Insets;
  onSelect: (p: Place) => void;
  onDismiss: () => void;
  onReady: () => void;
  onError: (message: string) => void;
  onMove: (state: CameraState) => void;
  onFatal: () => void;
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
export function createMap({
  container,
  places,
  municipalities,
  look: initialLook,
  insets: initialInsets,
  onSelect,
  onDismiss,
  onReady,
  onError,
  onMove,
  onFatal,
}: MapOptions): MapController {
  let currentLook = initialLook;
  const insets = { ...initialInsets };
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
  // A close-up that fails falls back to the overview photograph, enlarged:
  // the map stays whole, so there is nothing to interrupt the visitor with.
  const tiles = registerTerritoryTiles(municipalities, () =>
    console.warn('Cartografia: fotografies de detall no disponibles.'),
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
      style: makeStyle(tiles, reduced ? 0 : lightweight ? 180 : 500, currentLook),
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
  // `?debug` exposes the map in the console, for inspecting the style.
  if (/[?&]debug\b/.test(location.search))
    (window as unknown as { map?: maplibregl.Map }).map = map;
  let appliedFov = fovAt(map.getPitch());
  map.setVerticalFieldOfView(appliedFov);
  // MapLibre wraps every touch and mouse event it sees in an event object
  // that carries the place under each finger. With terrain on, finding that
  // place means redrawing the whole terrain mesh twice more (into a depth
  // and a picking buffer) whenever the camera has moved, and then stalling
  // the pipeline on a GPU readback. The gestures move the camera on every
  // touchmove, so each event of a pinch paid for three such readbacks and
  // their redraws: on a phone's tiled GPU, a flushed frame each. Nothing in
  // this atlas reads those coordinates -- the gestures pin their ground
  // through the terrain themselves, once per gesture, and the tap zoom asks
  // the transform directly -- so events get the cheap answer: the plane
  // through the middle of the view.
  {
    const flat = map as unknown as {
      transform: {
        screenPointToLocation: (p: { x: number; y: number }) => maplibregl.LngLat;
      };
    };
    map.unproject = (point) =>
      flat.transform.screenPointToLocation(
        Array.isArray(point) ? { x: point[0], y: point[1] } : point,
      );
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
      // Each mesh tile hangs a skirt from its four edges, kilometres deep, to
      // hide cracks between tiles of different zooms. Here every tile is z12
      // over the same z11 relief, so neighbours share their edges exactly;
      // but under a floating territory the skirts hang in plain sight,
      // stripes of photograph and wall dangling below its sides. Fold them up.
      const frame = map.terrain as unknown as { getMeshFrameDelta?: () => number } | null;
      if (frame) frame.getMeshFrameDelta = () => 0;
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
        let signature = '',
          list: string[] | undefined,
          generation = 0;
        /** Bumps whenever the set of renderable terrain tiles changes. The
         * manager builds a new array every frame, so this joins once a
         * frame rather than once a tile. */
        const renderableGeneration = () => {
          const keys = inner._renderableTilesKeys ?? [];
          if (keys !== list) {
            list = keys;
            const next = keys.join(' ');
            if (next !== signature) {
              signature = next;
              generation++;
            }
          }
          return generation;
        };
        const compute = inner.getTerrainCoords?.bind(inner);
        if (compute) {
          let built = -1,
            cache = new Map<string, Record<string, unknown>>();
          inner.getTerrainCoords = (tileID, ranges) => {
            if (ranges) return compute(tileID, ranges);
            const current = renderableGeneration();
            if (current !== built) {
              built = current;
              cache = new Map();
            }
            let coords = cache.get(tileID.key);
            if (!coords) {
              coords = compute(tileID);
              cache.set(tileID.key, coords);
            }
            return coords;
          };
        }
        // Every pass that draws a terrain tile -- the picture, and the
        // depth and picking buffers when they refresh -- asks the terrain
        // for that tile's elevation data: a search for the covering DEM
        // tile and a fresh 4x4 matrix in a Float64Array. MapLibre means to
        // keep the matrices, but its cache is written under one key and
        // read under another, so it never hits. The answer depends only on
        // which DEM tile covers the mesh tile, which changes only when tiles
        // arrive or leave, so keep it until then.
        const terrainObject = map.terrain as unknown as TerrainData | null;
        const read = terrainObject?.getTerrainData?.bind(terrainObject);
        if (terrainObject && read) {
          let built = -1,
            dem = -1,
            depth: unknown = null,
            memo = new Map<string, TerrainTileData>();
          terrainObject.getTerrainData = (tileID) => {
            const current = renderableGeneration();
            if (
              current !== built ||
              dem !== demGeneration ||
              depth !== terrainObject._fboDepthTexture
            ) {
              built = current;
              dem = demGeneration;
              depth = terrainObject._fboDepthTexture;
              memo = new Map();
            }
            const hit = memo.get(tileID.key);
            if (
              hit &&
              (!hit.tile ||
                (!hit.tile.needsTerrainPrepare &&
                  hit.tile.demTexture?.texture === hit.texture))
            )
              return hit;
            const data = read(tileID);
            memo.set(tileID.key, data);
            return data;
          };
        }
      }
      map.triggerRepaint();
    };
    let demGeneration = 0;
    map.on('sourcedata', (event) => {
      if (event.sourceId === 'terrain') demGeneration++;
    });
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
    /** Stems and dots in the colours of the names they carry. */
    const INKS = {
      light: { stem: [244, 244, 238], active: [255, 255, 255], dot: [1, 1, 1] },
      dark: { stem: [32, 32, 34], active: [0, 0, 0], dot: [0.1, 0.1, 0.11] },
    } as const;
    let ink: (typeof INKS)[keyof typeof INKS] = INKS[currentLook.ink];
    overlay.dataset.ink = currentLook.ink;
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
    const view: Viewport = { width: 0, height: 0, insets, blocked: [] };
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
          const tone = active ? ink.active : ink.stem,
            r = tone[0],
            g = tone[1],
            b = tone[2],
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
        stems.draw(stemMatrix, count, dotSize, ink.dot);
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
      if (currentLook.photo && !currentLook.photo.soft)
        map.setLayoutProperty('imagery', 'visibility', 'visible');
      // The credits open by themselves until the first drag; on a phone
      // that is a bar across the map. Start them folded into their button.
      container
        .querySelector('.maplibregl-compact-show')
        ?.classList.remove('maplibregl-compact-show');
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
            'line-color': currentLook.ink === 'light' ? '#f4f2e4' : '#2a2a2c',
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
    let selectionFlight: ReturnType<typeof setTimeout> | undefined,
      boundaryFade: ReturnType<typeof setTimeout> | undefined;
    map.on('remove', () => clearTimeout(boundaryFade));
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
              pitch: map.getPitch() < 5 ? 0 : 62,
              padding: { ...insets },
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
        // The lines fade over 220 ms, but the terrain textures they are
        // painted into only refresh on style changes: refresh them once the
        // fade is over, or the lines stay as they were on its first frame.
        clearTimeout(boundaryFade);
        boundaryFade = setTimeout(() => {
          if (destroyed) return;
          map.terrain?.tileManager.freeRtt();
          map.triggerRepaint();
        }, reduced ? 0 : 260);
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
      dimension(threeD) {
        clearTimeout(selectionFlight);
        releaseZoom();
        // Looking straight down shows a little more ground at the same zoom
        // through the long lens, so the flat view needs no zoom change.
        map.easeTo({
          pitch: threeD ? (compact() ? 50 : HOME.pitch) : 0,
          duration: reduced ? 0 : 650,
        });
      },
      look(next) {
        if (next.id === currentLook.id) return;
        currentLook = next;
        ink = INKS[next.ink];
        overlay.dataset.ink = next.ink;
        if (!styled) return;
        const paint = lookPaint(next);
        const visible = (id: string, on: boolean) =>
          map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
        for (const id of PHOTO_LAYERS) {
          for (const [key, value] of Object.entries(paint.photo))
            map.setPaintProperty(id, key, value);
          visible(id, photoShown(id, paint.visible, ready));
        }
        for (const [key, value] of Object.entries(paint.relief))
          map.setPaintProperty('relief-color', key, value);
        for (const [key, value] of Object.entries(paint.cliff))
          map.setPaintProperty('relief-edge', key, value);
        for (const [key, value] of Object.entries(paint.under))
          map.setPaintProperty('relief-under', key, value);
        visible('relief-under', paint.visible.under);
        for (const [key, value] of Object.entries(paint.shade))
          map.setPaintProperty('relief-shade', key, value);
        visible('relief-color', paint.visible.relief);
        visible('relief-shade', paint.visible.shade);
        map.setSky(skyFor(next));
        map.setPaintProperty(
          'municipality-lines',
          'line-color',
          next.ink === 'light' ? '#f4f2e4' : '#2a2a2c',
        );
        map.triggerRepaint();
      },
      insets(next, blocked = []) {
        Object.assign(insets, next);
        view.blocked = blocked;
        map.triggerRepaint();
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
