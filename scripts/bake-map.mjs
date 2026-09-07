// Reproducible regional snapshot. Upstream originals are cached only in work/.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
const data = JSON.parse(
  await fs.readFile('public/data/municipalities.geojson', 'utf8'),
);
const mercator = ([lng, lat]) => [
  (lng + 180) / 360,
  0.5 -
    Math.log(
      (1 + Math.sin((lat * Math.PI) / 180)) /
        (1 - Math.sin((lat * Math.PI) / 180)),
    ) /
      (4 * Math.PI),
];
const polygons = data.features
  .flatMap((f) =>
    f.geometry.type === 'Polygon'
      ? [f.geometry.coordinates]
      : f.geometry.coordinates,
  )
  .map((p) => p.map((r) => r.map(mercator)));
const west = 1.55,
  south = 42.25,
  east = 2.19,
  north = 42.65;
const bounds = (z) => {
  const n = 2 ** z,
    a = mercator([west, north]),
    b = mercator([east, south]);
  return [
    Math.floor(a[0] * n),
    Math.floor(a[1] * n),
    Math.floor(b[0] * n),
    Math.floor(b[1] * n),
  ];
};
const root = 'public/tiles/v1';
const blankDEM = createCanvas(256, 256);
const bc = blankDEM.getContext('2d');
bc.fillStyle = 'rgb(128,0,0)';
bc.fillRect(0, 0, 256, 256);
const blankImage = createCanvas(256, 256);
await fs.mkdir(root, { recursive: true });
await fs.writeFile(`${root}/empty-dem.png`, await blankDEM.encode('png'));
await fs.writeFile(`${root}/empty-image.png`, await blankImage.encode('png'));
async function get(source, z, x, y) {
  const filename = `work/upstream/${source}/${z}/${x}/${y}.png`;
  try {
    return await loadImage(await fs.readFile(filename));
  } catch {}
  const n = 2 ** z,
    E = 20037508.342789244,
    bbox = [
      (x / n) * 2 * E - E,
      E - ((y + 1) / n) * 2 * E,
      ((x + 1) / n) * 2 * E - E,
      E - (y / n) * 2 * E,
    ].join(',');
  const url =
    source === 'dem'
      ? `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`
      : source === 'ign'
        ? `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`
        : `https://geoserveis.icgc.cat/servei/catalunya/orto-territorial/wms?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=ortofoto_color_vigent&STYLES=&FORMAT=image/png&TRANSPARENT=TRUE&SRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX=${bbox}`;
  for (let attempt = 0; attempt < 3; attempt++)
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw Error(`${source}: ${response.status}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      const img = await loadImage(bytes);
      await fs.mkdir(path.dirname(filename), { recursive: true });
      await fs.writeFile(filename, bytes);
      return img;
    } catch (e) {
      if (attempt === 2) throw e;
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    }
}
function mask(z, x, y, dem) {
  const canvas = createCanvas(256, 256),
    ctx = canvas.getContext('2d'),
    n = 2 ** z;
  for (const rings of polygons) {
    ctx.beginPath();
    for (const ring of rings) {
      ring.forEach(([px, py], i) => {
        if (i === 0) ctx.moveTo((px * n - x) * 256, (py * n - y) * 256);
        else ctx.lineTo((px * n - x) * 256, (py * n - y) * 256);
      });
      ctx.closePath();
    }
    ctx.fill('evenodd');
    if (dem) {
      ctx.lineWidth = 12;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
  }
  return canvas;
}
async function write(source, z, x, y, canvas) {
  const file = `${root}/${source}/${z}/${x}/${y}.png`;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, await canvas.encode('png'));
}
const z = 12,
  b = bounds(z),
  tasks = [];
for (let x = b[0]; x <= b[2]; x++)
  for (let y = b[1]; y <= b[3]; y++) tasks.push([x, y]);
let completed = 0;
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (;;) {
      const tile = tasks.shift();
      if (!tile) break;
      const [x, y] = tile;
      const masks = { dem: mask(z, x, y, true), imagery: mask(z, x, y, false) };
      for (const source of ['dem', 'imagery']) {
        const canvas = masks[source],
          ctx = canvas.getContext('2d');
        const occupied = ctx
          .getImageData(0, 0, 256, 256)
          .data.some((v, i) => i % 4 === 3 && v > 0);
        if (occupied) {
          const photo = createCanvas(256, 256),
            pc = photo.getContext('2d');
          if (source === 'dem') pc.drawImage(await get('dem', z, x, y), 0, 0);
          else {
            pc.drawImage(await get('ign', z, x, y), 0, 0);
            pc.drawImage(await get('icgc', z, x, y), 0, 0);
          }
          ctx.globalCompositeOperation = 'source-in';
          ctx.drawImage(photo, 0, 0);
        }
        if (source === 'dem') {
          ctx.globalCompositeOperation = 'destination-over';
          ctx.fillStyle = 'rgb(128,0,0)';
          ctx.fillRect(0, 0, 256, 256);
        }
        await write(source, z, x, y, canvas);
      }
      console.log(`Prepared ${++completed}: ${z}/${x}/${y}`);
    }
  }),
);
// Parents are made from the same fixed geographic cut, not re-masked at each zoom.
for (let level = 11; level >= 0; level--) {
  const b = bounds(level);
  for (let x = b[0]; x <= b[2]; x++)
    for (let y = b[1]; y <= b[3]; y++)
      for (const source of ['dem', 'imagery']) {
        const canvas = createCanvas(256, 256),
          ctx = canvas.getContext('2d');
        if (source === 'dem') {
          ctx.fillStyle = 'rgb(128,0,0)';
          ctx.fillRect(0, 0, 256, 256);
          ctx.imageSmoothingEnabled = false;
        }
        for (let dx = 0; dx < 2; dx++)
          for (let dy = 0; dy < 2; dy++) {
            let image;
            try {
              image = await loadImage(
                await fs.readFile(
                  `${root}/${source}/${level + 1}/${x * 2 + dx}/${y * 2 + dy}.png`,
                ),
              );
            } catch {
              image = source === 'dem' ? blankDEM : blankImage;
            }
            ctx.drawImage(image, dx * 128, dy * 128, 128, 128);
          }
        await write(source, level, x, y, canvas);
      }
}
await fs.writeFile(
  `${root}/manifest.json`,
  JSON.stringify(
    {
      version: 1,
      generatedAt: new Date().toISOString(),
      maxzoom: 12,
      bounds: [west, south, east, north],
      baseTiles: completed,
      sources: [
        'Mapzen Terrain Tiles / SRTM',
        'ICGC — CC BY 4.0',
        'IGN BD ORTHO — Licence Ouverte 2.0',
      ],
    },
    null,
    2,
  ),
);
console.log('Regional DEM and imagery pyramid ready');
