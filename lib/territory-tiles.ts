import maplibregl from 'maplibre-gl';
import type { Municipalities } from './catalogue';
import { territoryPolygons, mercator, TERRITORY_BOUNDS } from './territory';
import { TileStore, type TileData } from './tile-store';
import { classifyTile, NORTH, SOUTH, type Coverage } from './coverage';
let sequence = 0;
const ROOT = '/tiles/v2';
/** The relief, rebaked with walls and a floor (scripts/bake-walls.mjs). Baked
 * tiles are cached for good, so a new bake takes a new path; the photography
 * and the proposals under /propostes/ stay on v2. */
const RELIEF_ROOT = '/tiles/v3';
/** The deepest level baked with the site; closer photography streams live. */
export const BAKED_ZOOM = 14;
/** Resolution of the territory coverage raster. 512 keeps it at 256 KiB while
 * still resolving a single close-up tile. */
const COVERAGE_CELLS = 512;
/** iOS Safari before 17.4 ships neither helper; without a fallback every tile
 * request throws and the whole map degrades to the textual catalogue. */
function anySignal(signals: AbortSignal[]): AbortSignal {
  if (typeof AbortSignal.any === 'function') return AbortSignal.any(signals);
  const controller = new AbortController();
  const stop = (signal: AbortSignal) => () => {
    controller.abort(signal.reason);
    for (const [s, listener] of listeners)
      s.removeEventListener('abort', listener);
  };
  const listeners: [AbortSignal, () => void][] = [];
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort(signal.reason);
      return controller.signal;
    }
    const listener = stop(signal);
    listeners.push([signal, listener]);
    signal.addEventListener('abort', listener, { once: true });
  }
  return controller.signal;
}
function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(
    () => controller.abort(new DOMException('Temps excedit', 'TimeoutError')),
    ms,
  );
  return controller.signal;
}
/** The one fully transparent tile is reused instead of refetched per request. */
const BOUNDS_RECT: Municipalities = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        id: 'territory',
        name: 'Cerdanya',
        officialName: 'Cerdanya',
        sector: 'baixa',
        sourceUrl: '',
      },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [TERRITORY_BOUNDS[0], TERRITORY_BOUNDS[1]],
            [TERRITORY_BOUNDS[2], TERRITORY_BOUNDS[1]],
            [TERRITORY_BOUNDS[2], TERRITORY_BOUNDS[3]],
            [TERRITORY_BOUNDS[0], TERRITORY_BOUNDS[3]],
            [TERRITORY_BOUNDS[0], TERRITORY_BOUNDS[1]],
          ],
        ],
      },
    },
  ],
};
/** A baked tile, from the same origin and cached for good by its path. */
export function bakedURL(source: 'dem' | 'inset' | 'imagery') {
  return `${location.origin}${source === 'imagery' ? ROOT : RELIEF_ROOT}/${source}/{z}/{x}/{y}.webp`;
}
/** Terrain and overview photography are pre-rendered with the site and go
 * straight to MapLibre. Only close imagery needs live upstream requests,
 * composited before entering MapLibre. */
export function registerTerritoryTiles(
  data: Municipalities,
  onDegraded: () => void = () => {},
) {
  // A missing boundary file must not cost the whole 3D map: fall back to the
  // regional rectangle so terrain and photography still render.
  const outline = data.features.length ? data : BOUNDS_RECT;
  const protocol = `cerdanya${++sequence}`,
    store = new TileStore<TileData>(32 * 1024 * 1024, 8),
    lifetime = new AbortController();
  let warned = false;
  const withBounds = (rings: [number, number][][]) => ({
    rings,
    bounds: [
      Math.min(...rings[0].map((p) => p[0])),
      Math.min(...rings[0].map((p) => p[1])),
      Math.max(...rings[0].map((p) => p[0])),
      Math.max(...rings[0].map((p) => p[1])),
    ],
  });
  const polygons = territoryPolygons(outline).map(withBounds);
  const sectorPolygons: Record<number, ReturnType<typeof withBounds>[]> = {
    [SOUTH]: territoryPolygons({
      ...outline,
      features: outline.features.filter((f) => f.properties.sector !== 'alta'),
    }).map(withBounds),
    [NORTH]: territoryPolygons({
      ...outline,
      features: outline.features.filter((f) => f.properties.sector === 'alta'),
    }).map(withBounds),
  };
  /** Fills `shapes` into `ctx`, mapping normalised Mercator onto the canvas
   * with `(value - origin) * scale`, and skipping shapes outside the window. */
  const trace = (
    ctx: OffscreenCanvasRenderingContext2D,
    shapes: ReturnType<typeof withBounds>[],
    window: [number, number, number, number],
    scaleX: number,
    scaleY: number,
  ) => {
    const [x0, y0, x1, y1] = window;
    for (const { rings, bounds: b } of shapes) {
      if (b[0] > x1 || b[2] < x0 || b[1] > y1 || b[3] < y0) continue;
      ctx.beginPath();
      for (const ring of rings) {
        for (let i = 0; i < ring.length; i++) {
          const tx = (ring[i][0] - x0) * scaleX,
            ty = (ring[i][1] - y0) * scaleY;
          if (i === 0) ctx.moveTo(tx, ty);
          else ctx.lineTo(tx, ty);
        }
        ctx.closePath();
      }
      ctx.fill('evenodd');
    }
  };
  // Built on the first close-up tile, never for a visitor who only looks at
  // the valley from above.
  let coverage: Coverage | undefined;
  const territoryCoverage = () => {
    if (coverage) return coverage;
    const size = COVERAGE_CELLS;
    const [west, south, east, north] = TERRITORY_BOUNDS;
    const topLeft = mercator(west, north),
      bottomRight = mercator(east, south);
    const spanX = bottomRight[0] - topLeft[0],
      spanY = bottomRight[1] - topLeft[1];
    const bits = new Uint8Array(size * size);
    const canvas = new OffscreenCanvas(size, size),
      ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    for (const flag of [SOUTH, NORTH] as const) {
      ctx.clearRect(0, 0, size, size);
      trace(
        ctx,
        sectorPolygons[flag],
        [topLeft[0], topLeft[1], bottomRight[0], bottomRight[1]],
        size / spanX,
        size / spanY,
      );
      const { data } = ctx.getImageData(0, 0, size, size);
      for (let i = 0; i < bits.length; i++)
        if (data[i * 4 + 3] > 0) bits[i] |= flag;
    }
    coverage = { size, bits, x0: topLeft[0], y0: topLeft[1], spanX, spanY };
    return coverage;
  };
  const request = async (
    url: string,
    retries = 0,
    signal: AbortSignal = lifetime.signal,
  ): Promise<ArrayBuffer> => {
    for (let i = 0; ; i++)
      try {
        const r = await fetch(url, {
          signal: anySignal([lifetime.signal, signal, timeoutSignal(10000)]),
        });
        if (!r.ok) throw Error(`Cartografia ${r.status}`);
        return await r.arrayBuffer();
      } catch (e) {
        if (lifetime.signal.aborted || signal.aborted || i >= retries) throw e;
        await new Promise((r) => setTimeout(r, 250));
      }
  };
  const decode = async (bytes: ArrayBuffer) =>
    createImageBitmap(new Blob([bytes]));
  /** Upstream photography for the providers that actually own this tile.
   * ICGC paints France white, so beside the border it is clipped to its own
   * side; IGN underneath fills the rest. */
  const compose = async (
    layers: { url: string; clip?: ReturnType<typeof withBounds>[] }[],
    window: [number, number, number, number],
    scale: number,
    signal: AbortSignal,
  ) => {
    const buffers = await Promise.all(
      layers.map(({ url }) => request(url, 1, signal)),
    );
    const canvas = new OffscreenCanvas(256, 256),
      ctx = canvas.getContext('2d')!;
    for (let i = 0; i < buffers.length; i++) {
      const image = await decode(buffers[i]),
        clip = layers[i].clip;
      if (clip) {
        const own = new OffscreenCanvas(256, 256),
          oc = own.getContext('2d')!;
        trace(oc, clip, window, scale, scale);
        oc.globalCompositeOperation = 'source-in';
        oc.drawImage(image, 0, 0);
        ctx.drawImage(own, 0, 0);
      } else ctx.drawImage(image, 0, 0);
      image.close();
    }
    return canvas;
  };
  /** The deepest baked photography, enlarged: real imagery beats a blank
   * tile when a provider is slow or unavailable. */
  const parentCrop = async (
    z: number,
    x: number,
    y: number,
    signal: AbortSignal,
  ) => {
    const factor = 2 ** (z - BAKED_ZOOM);
    const bytes = await request(
      `${ROOT}/imagery/${BAKED_ZOOM}/${Math.floor(x / factor)}/${Math.floor(y / factor)}.webp`,
      0,
      signal,
    );
    const image = await decode(bytes);
    const canvas = new OffscreenCanvas(256, 256),
      ctx = canvas.getContext('2d')!;
    ctx.drawImage(
      image,
      ((x % factor) * 256) / factor,
      ((y % factor) * 256) / factor,
      256 / factor,
      256 / factor,
      0,
      0,
      256,
      256,
    );
    image.close();
    return canvas;
  };
  /** A composited tile goes to MapLibre as the picture it already is.
   * Encoding it (a PNG along the border, to keep the mask) only for MapLibre
   * to decode it again cost a phone 10–20 ms of main thread per close-up. */
  const finish = (canvas: OffscreenCanvas) =>
    typeof canvas.transferToImageBitmap === 'function'
      ? canvas.transferToImageBitmap()
      : createImageBitmap(canvas);
  maplibregl.addProtocol(protocol, async (params, abort) => {
    const [, zText, xText, yText] = params.url.split('://')[1].split('/');
    const z = Number(zText),
      x = Number(xText),
      y = Number(yText);
    const bytes = await store.get(
      `${z}/${x}/${y}`,
      async (signal) => {
        if (lifetime.signal.aborted || signal.aborted)
          throw new DOMException('Disposed', 'AbortError');
        const n = 2 ** z;
        const window: [number, number, number, number] = [
          x / n,
          y / n,
          (x + 1) / n,
          (y + 1) / n,
        ];
        const { providers, full } = classifyTile(
          territoryCoverage(),
          ...window,
        );
        if (!providers)
          return emptyImage(() =>
            request(`${ROOT}/empty-image.webp`, 0, signal),
          );
        const layers: Parameters<typeof compose>[0] = [];
        if (providers & NORTH)
          layers.push({
            url: `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`,
          });
        // The cached tile pyramid, not the WMS: the same photograph, already
        // cut and compressed, a tenth of the bytes and of the wait.
        if (providers & SOUTH)
          layers.push({
            url: `https://geoserveis.icgc.cat/icc_mapesmultibase/noutm/wmts/orto/GRID3857/${z}/${x}/${y}.jpeg`,
            clip: providers & NORTH ? sectorPolygons[SOUTH] : undefined,
          });
        let photo: OffscreenCanvas;
        try {
          // Deep inside one provider's area nothing has to be masked or
          // recompressed: its bytes are already the finished tile.
          if (full && layers.length === 1)
            return await request(layers[0].url, 1, signal);
          photo = await compose(layers, window, n * 256, signal);
        } catch (error) {
          if (lifetime.signal.aborted || signal.aborted) throw error;
          photo = await parentCrop(z, x, y, signal);
          if (!warned) {
            warned = true;
            onDegraded();
          }
        }
        if (full) return finish(photo);
        // Along the border the photography is clipped to the municipal
        // outline, which is the only case that needs a mask and an alpha
        // channel to carry it.
        const canvas = new OffscreenCanvas(256, 256),
          ctx = canvas.getContext('2d')!;
        trace(ctx, polygons, window, n * 256, n * 256);
        ctx.globalCompositeOperation = 'source-in';
        ctx.drawImage(photo, 0, 0);
        return finish(canvas);
      },
      abort.signal,
    );
    if (abort.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    return { data: bytes };
  });
  return {
    url: `${protocol}://imagery/{z}/{x}/{y}`,
    dispose: () => {
      lifetime.abort();
      store.clear();
      maplibregl.removeProtocol(protocol);
    },
  };
}

let emptyTile: Promise<ArrayBuffer> | undefined;
function emptyImage(load: () => Promise<ArrayBuffer>) {
  emptyTile ??= load().catch((error) => {
    emptyTile = undefined;
    throw error;
  });
  return emptyTile.then((buffer) => buffer.slice(0));
}
