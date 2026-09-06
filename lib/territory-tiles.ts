import maplibregl from 'maplibre-gl';
import type { Municipalities } from './catalogue';
import { territoryPolygons } from './territory';
let sequence = 0;
/** Crop imagery and elevations to exactly the same municipal footprint.
 * Tiles wholly outside the footprint never request upstream imagery or DEM.
 * Outside the footprint Terrarium RGB(128,0,0) is zero metres, not no-data.
 */
export function registerTerritoryTiles(data: Municipalities) {
  if (!data.features.length) throw new Error('Falta el contorn del territori');
  const protocol = `cerdanya${++sequence}`;
  const polygons = territoryPolygons(data).map((rings) => {
    const points = rings[0];
    return {
      rings,
      bounds: [
        Math.min(...points.map((p) => p[0])),
        Math.min(...points.map((p) => p[1])),
        Math.max(...points.map((p) => p[0])),
        Math.max(...points.map((p) => p[1])),
      ],
    };
  });
  maplibregl.addProtocol(protocol, async (params, abort) => {
    const [source, zText, xText, yText] = params.url.split('://')[1].split('/');
    const z = Number(zText),
      x = Number(xText),
      y = Number(yText),
      n = 2 ** z;
    const mask = new OffscreenCanvas(256, 256);
    const ctx = mask.getContext('2d')!;
    const rim = source === 'terrain' ? 6 / (256 * n) : 0;
    for (const { rings, bounds: b } of polygons) {
      if (
        b[0] - rim > (x + 1) / n ||
        b[2] + rim < x / n ||
        b[1] - rim > (y + 1) / n ||
        b[3] + rim < y / n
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
      // Keep the DEM drop outside the photograph: a small neutral rim prevents
      // texture stretching down the cut edge at different raster zoom levels.
      if (source === 'terrain') {
        ctx.lineWidth = 12;
        ctx.lineJoin = 'round';
        ctx.stroke();
      }
    }
    const occupied = ctx
      .getImageData(0, 0, 256, 256)
      .data.some((v, i) => i % 4 === 3 && v > 0);
    if (occupied) {
      const extent = 20037508.342789244;
      const bbox = [
        (x / n) * 2 * extent - extent,
        extent - ((y + 1) / n) * 2 * extent,
        ((x + 1) / n) * 2 * extent - extent,
        extent - (y / n) * 2 * extent,
      ].join(',');
      const url =
        source === 'terrain'
          ? `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`
          : source === 'ign'
            ? `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`
            : `https://geoserveis.icgc.cat/servei/catalunya/orto-territorial/wms?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=ortofoto_color_vigent&STYLES=&FORMAT=image/png&TRANSPARENT=TRUE&SRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX=${bbox}`;
      const response = await fetch(url, { signal: abort.signal });
      if (!response.ok) throw new Error(`Cartografia: ${response.status}`);
      const bitmap = await createImageBitmap(await response.blob());
      ctx.globalCompositeOperation = 'source-in';
      ctx.drawImage(bitmap, 0, 0, 256, 256);
      bitmap.close();
    }
    if (source === 'terrain') {
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = 'rgb(128,0,0)';
      ctx.fillRect(0, 0, 256, 256);
    }
    return {
      data: await (
        await mask.convertToBlob({ type: 'image/png' })
      ).arrayBuffer(),
    };
  });
  return {
    url: (source: string) => `${protocol}://${source}/{z}/{x}/{y}`,
    dispose: () => maplibregl.removeProtocol(protocol),
  };
}
