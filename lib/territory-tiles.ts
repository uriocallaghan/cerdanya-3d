import maplibregl from 'maplibre-gl';
import type { Municipalities } from './catalogue';
import { territoryPolygons, mercator, TERRITORY_BOUNDS } from './territory';
import { TileStore } from './tile-store';
let sequence = 0;
const ROOT = '/tiles/v1';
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
  const polygons = territoryPolygons(data).map((rings) => ({
    rings,
    bounds: [
      Math.min(...rings[0].map((p) => p[0])),
      Math.min(...rings[0].map((p) => p[1])),
      Math.max(...rings[0].map((p) => p[0])),
      Math.max(...rings[0].map((p) => p[1])),
    ],
  }));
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
  maplibregl.addProtocol(protocol, async (params, abort) => {
    const [source, zText, xText, yText] = params.url.split('://')[1].split('/');
    const z = Number(zText),
      x = Number(xText),
      y = Number(yText);
    const bytes = await store.get(
      `${source}/${z}/${x}/${y}`,
      async (signal) => {
        if (lifetime.signal.aborted || signal.aborted)
          throw new DOMException('Disposed', 'AbortError');
        if (z <= 12 || source === 'terrain')
          return request(localURL(source, z, x, y), 0, signal);
        const n = 2 ** z,
          canvas = new OffscreenCanvas(256, 256),
          ctx = canvas.getContext('2d')!;
        for (const { rings, bounds: b } of polygons) {
          if (
            b[0] > (x + 1) / n ||
            b[2] < x / n ||
            b[1] > (y + 1) / n ||
            b[3] < y / n
          )
            continue;
          ctx.beginPath();
          for (const ring of rings) {
            ring.forEach(([px, py], i) => {
              const tx = (px * n - x) * 256,
                ty = (py * n - y) * 256;
              if (i === 0) ctx.moveTo(tx, ty);
              else ctx.lineTo(tx, ty);
            });
            ctx.closePath();
          }
          ctx.fill('evenodd');
        }
        if (
          !ctx
            .getImageData(0, 0, 256, 256)
            .data.some((v, i) => i % 4 === 3 && v > 0)
        )
          return request(`${ROOT}/empty-image.png`, 0, signal);
        const E = 20037508.342789244,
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
            urls.map((url) => request(url, 1, signal)),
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
            parent = await request(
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
        return (
          await canvas.convertToBlob({ type: 'image/png' })
        ).arrayBuffer();
      },
      abort.signal,
    );
    if (abort.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    return { data: bytes };
  });
  return {
    url: (source: string) => `${protocol}://${source}/{z}/{x}/{y}`,
    dispose: () => {
      lifetime.abort();
      store.clear();
      maplibregl.removeProtocol(protocol);
    },
  };
}
