import maplibregl from 'maplibre-gl';
import type { Municipalities } from './catalogue';
import { territoryPolygons, mercator, TERRITORY_BOUNDS } from './territory';
import { TileStore } from './tile-store';
let sequence = 0;
const ROOT = '/tiles/v1';
/** Baked relief ships with the site, so MapLibre fetches and decodes it
 * natively; the source bounds already keep requests inside the territory. */
export const TERRAIN_TILES = `${ROOT}/dem/{z}/{x}/{y}.png`;
function localURL(source: string, z: number, x: number, y: number) {
  const n = 2 ** z,
    [west, south, east, north] = TERRITORY_BOUNDS,
    a = mercator(west, north),
    b = mercator(east, south);
  const name = source === 'terrain' ? 'dem' : 'imagery';
  if (
    x < Math.floor(a[0] * n) ||
    x > Math.floor(b[0] * n) ||
    y < Math.floor(a[1] * n) ||
    y > Math.floor(b[1] * n)
  )
    return `${ROOT}/empty-${name === 'dem' ? 'dem' : 'image'}.png`;
  return `${ROOT}/${name}/${z}/${x}/${y}.png`;
}
/** Terrain and overview photography are pre-rendered with the site. Only close
 * imagery needs live upstream requests, composited before entering MapLibre. */
export function registerTerritoryTiles(
  data: Municipalities,
  onDegraded: () => void = () => {},
) {
  if (!data.features.length) throw Error('Falta el contorn del territori');
  const protocol = `cerdanya${++sequence}`,
    store = new TileStore(),
    lifetime = new AbortController();
  let warned = false;
  // Rings are flattened once: tracing a mask from packed coordinates avoids
  // ~14k array reads and destructurings for every close-up tile.
  const polygons = territoryPolygons(data).map((rings) => {
    const flat = rings.map((ring) => {
      const packed = new Float64Array(ring.length * 2);
      for (let i = 0; i < ring.length; i++) {
        packed[i * 2] = ring[i][0];
        packed[i * 2 + 1] = ring[i][1];
      }
      return packed;
    });
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (let i = 0; i < flat[0].length; i += 2) {
      if (flat[0][i] < minX) minX = flat[0][i];
      if (flat[0][i] > maxX) maxX = flat[0][i];
      if (flat[0][i + 1] < minY) minY = flat[0][i + 1];
      if (flat[0][i + 1] > maxY) maxY = flat[0][i + 1];
    }
    return { rings: flat, bounds: [minX, minY, maxX, maxY] };
  });
  /** True when a tile overlaps at least one municipality. The source bounds
   * are a rectangle around an elongated valley, so its corners hold nothing
   * but empty relief; this trims those tiles from the terrain grid. */
  const covers = (z: number, x: number, y: number) => {
    const n = 2 ** z,
      west = x / n,
      east = (x + 1) / n,
      north = y / n,
      south = (y + 1) / n;
    for (const { bounds: b } of polygons)
      if (b[0] <= east && b[2] >= west && b[1] <= south && b[3] >= north)
        return true;
    return false;
  };
  const request = async (
    url: string,
    retries = 0,
    signal: AbortSignal = lifetime.signal,
  ): Promise<ArrayBuffer> => {
    for (let i = 0; ; i++)
      try {
        const r = await fetch(url, {
          signal: AbortSignal.any([
            lifetime.signal,
            signal,
            AbortSignal.timeout(10000),
          ]),
        });
        if (!r.ok) throw Error(`Cartografia ${r.status}`);
        return await r.arrayBuffer();
      } catch (e) {
        if (lifetime.signal.aborted || signal.aborted || i >= retries) throw e;
        await new Promise((r) => setTimeout(r, 250));
      }
  };
  /** Upstream photography goes through the shared, bounded store, keyed on its
   * URL so a recomposed tile never repeats a round trip. Tiles baked into the
   * site skip it: they are immutable and the browser cache already holds them,
   * so a second copy in JavaScript memory would only cost. */
  const fetchTile = (url: string, retries: number, signal: AbortSignal) =>
    store.get(url, (s) => request(url, retries, s), signal);
  const traceTerritory = (
    ctx: OffscreenCanvasRenderingContext2D,
    z: number,
    x: number,
    y: number,
  ) => {
    const n = 2 ** z;
    let traced = false;
    for (const { rings, bounds: b } of polygons) {
      if (
        b[0] > (x + 1) / n ||
        b[2] < x / n ||
        b[1] > (y + 1) / n ||
        b[3] < y / n
      )
        continue;
      traced = true;
      ctx.beginPath();
      for (const ring of rings) {
        ctx.moveTo((ring[0] * n - x) * 256, (ring[1] * n - y) * 256);
        for (let i = 2; i < ring.length; i += 2)
          ctx.lineTo((ring[i] * n - x) * 256, (ring[i + 1] * n - y) * 256);
        ctx.closePath();
      }
      ctx.fill('evenodd');
    }
    return traced;
  };
  /** True when the mask left at least one opaque pixel. Reading the alpha
   * channel as packed words costs a quarter of the per-component scan. */
  const hasCoverage = (ctx: OffscreenCanvasRenderingContext2D) => {
    const pixels = new Uint32Array(
      ctx.getImageData(0, 0, 256, 256).data.buffer,
    );
    for (let i = 0; i < pixels.length; i++) if (pixels[i] !== 0) return true;
    return false;
  };
  maplibregl.addProtocol(protocol, async (params, abort) => {
    const [source, zText, xText, yText] = params.url.split('://')[1].split('/');
    const z = Number(zText),
      x = Number(xText),
      y = Number(yText);
    const signal = abort.signal;
    if (lifetime.signal.aborted || signal.aborted)
      throw new DOMException('Disposed', 'AbortError');
    if (z <= 12 || source === 'terrain')
      return { data: await request(localURL(source, z, x, y), 0, signal) };
    const canvas = new OffscreenCanvas(256, 256),
      ctx = canvas.getContext('2d')!;
    if (traceTerritory(ctx, z, x, y) && hasCoverage(ctx)) {
      const n = 2 ** z,
        E = 20037508.342789244,
        bbox = [
          (x / n) * 2 * E - E,
          E - ((y + 1) / n) * 2 * E,
          ((x + 1) / n) * 2 * E - E,
          E - (y / n) * 2 * E,
        ].join(',');
      try {
        const urls = [
          `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`,
          `https://geoserveis.icgc.cat/servei/catalunya/orto-territorial/wms?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=ortofoto_color_vigent&STYLES=&FORMAT=image/png&TRANSPARENT=TRUE&SRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX=${bbox}`,
        ];
        const buffers = await Promise.all(
          urls.map((url) => fetchTile(url, 1, signal)),
        );
        const photo = new OffscreenCanvas(256, 256),
          pc = photo.getContext('2d')!;
        for (const b of buffers) {
          const image = await createImageBitmap(new Blob([b]));
          pc.drawImage(image, 0, 0);
          image.close();
        }
        ctx.globalCompositeOperation = 'source-in';
        ctx.drawImage(photo, 0, 0);
      } catch (error) {
        if (lifetime.signal.aborted || signal.aborted) throw error;
        // Preserve actual photography when a provider is slow/unavailable.
        const factor = 2 ** (z - 12),
          parent = await fetchTile(
            localURL(
              'imagery',
              12,
              Math.floor(x / factor),
              Math.floor(y / factor),
            ),
            0,
            signal,
          );
        const image = await createImageBitmap(new Blob([parent]));
        ctx.globalCompositeOperation = 'source-in';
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
        if (!warned) {
          warned = true;
          onDegraded();
        }
      }
    }
    // MapLibre accepts a bitmap straight from a protocol, so the composite
    // never has to be encoded to PNG and decoded again on the way in.
    const bitmap = canvas.transferToImageBitmap();
    if (lifetime.signal.aborted || signal.aborted) {
      bitmap.close();
      throw new DOMException('Aborted', 'AbortError');
    }
    return { data: bitmap };
  });
  return {
    url: (source: string) => `${protocol}://${source}/{z}/{x}/{y}`,
    covers,
    dispose: () => {
      lifetime.abort();
      store.clear();
      maplibregl.removeProtocol(protocol);
    },
  };
}
