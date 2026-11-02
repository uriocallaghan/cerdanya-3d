// Reproducible regional snapshot. Upstream originals are cached only in work/.
// Needs `cwebp` (libwebp) on the PATH: Skia's own WebP encoder makes lossless
// files three times larger, and the relief is the one layer that must be exact.
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createCanvas, loadImage } from '@napi-rs/canvas';
const run = promisify(execFile);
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
const shapes = (features) =>
  features
    .flatMap((f) =>
      f.geometry.type === 'Polygon'
        ? [f.geometry.coordinates]
        : f.geometry.coordinates,
    )
    .map((p) => p.map((r) => r.map(mercator)));
const polygons = shapes(data.features);
// ICGC photographs Catalonia, Llívia included; IGN photographs France.
const south = shapes(
  data.features.filter((f) => f.properties.sector !== 'alta'),
);
const north = shapes(
  data.features.filter((f) => f.properties.sector === 'alta'),
);
const WEST = 1.55,
  SOUTH = 42.25,
  EAST = 2.19,
  NORTH = 42.65;
const bounds = (z) => {
  const n = 2 ** z,
    a = mercator([WEST, NORTH]),
    b = mercator([EAST, SOUTH]);
  return [
    Math.floor(a[0] * n),
    Math.floor(a[1] * n),
    Math.floor(b[0] * n),
    Math.floor(b[1] * n),
  ];
};
/** Photography is baked down to this level; closer views stream live. */
const IMAGERY_ZOOM = 14;
/** MapLibre drapes a z12 mesh over z11 relief, so z12 is only a source. */
const DEM_ZOOM = 12;
const DEM_MAX = 11;
const root = 'public/tiles/v2';
const work = 'work/bake';
const blankDEM = createCanvas(256, 256);
const bc = blankDEM.getContext('2d');
bc.fillStyle = 'rgb(128,0,0)';
bc.fillRect(0, 0, 256, 256);
const blankImage = createCanvas(256, 256);
async function get(source, z, x, y) {
  const filename = `work/upstream/${source}/${z}/${x}/${y}`;
  try {
    return await loadImage(await fs.readFile(filename));
  } catch {}
  const url =
    source === 'dem'
      ? `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`
      : source === 'ign'
        ? `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`
        : `https://geoserveis.icgc.cat/icc_mapesmultibase/noutm/wmts/orto/GRID3857/${z}/${x}/${y}.jpeg`;
  for (let attempt = 0; attempt < 4; attempt++)
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw Error(`${source}: ${response.status}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      const img = await loadImage(bytes);
      await fs.mkdir(path.dirname(filename), { recursive: true });
      await fs.writeFile(filename, bytes);
      return img;
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
}
function trace(ctx, list, z, x, y) {
  const n = 2 ** z;
  for (const rings of list) {
    ctx.beginPath();
    for (const ring of rings) {
      ring.forEach(([px, py], i) => {
        if (i === 0) ctx.moveTo((px * n - x) * 256, (py * n - y) * 256);
        else ctx.lineTo((px * n - x) * 256, (py * n - y) * 256);
      });
      ctx.closePath();
    }
    ctx.fill('evenodd');
  }
}
function mask(z, x, y, list, dem) {
  const canvas = createCanvas(256, 256),
    ctx = canvas.getContext('2d'),
    n = 2 ** z;
  trace(ctx, list, z, x, y);
  if (dem) {
    // A six-pixel apron keeps the relief's fall outside the photograph.
    ctx.lineWidth = 12;
    ctx.lineJoin = 'round';
    for (const rings of list) {
      ctx.beginPath();
      for (const ring of rings) {
        ring.forEach(([px, py], i) => {
          if (i === 0) ctx.moveTo((px * n - x) * 256, (py * n - y) * 256);
          else ctx.lineTo((px * n - x) * 256, (py * n - y) * 256);
        });
        ctx.closePath();
      }
      ctx.stroke();
    }
  }
  return canvas;
}
const occupied = (canvas) =>
  canvas
    .getContext('2d')
    .getImageData(0, 0, 256, 256)
    .data.some((v, i) => i % 4 === 3 && v > 0);
/** Whole metres are far below what a 76 m relief cell can show, and dropping
 * the fractional byte makes the lossless tile four times smaller. */
function quantise(canvas) {
  const ctx = canvas.getContext('2d'),
    image = ctx.getImageData(0, 0, 256, 256),
    d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const h = Math.round(d[i] * 256 + d[i + 1] + d[i + 2] / 256);
    d[i] = h >> 8;
    d[i + 1] = h & 255;
    d[i + 2] = 0;
    d[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
}
async function write(source, z, x, y, canvas) {
  // The lossless intermediate feeds the parent level, so lossy encoding is
  // applied exactly once per published tile.
  const intermediate = `${work}/${source}/${z}/${x}/${y}.png`;
  await fs.mkdir(path.dirname(intermediate), { recursive: true });
  await fs.writeFile(intermediate, await canvas.encode('png'));
  if (source === 'dem' && z > DEM_MAX) return;
  const file = `${root}/${source}/${z}/${x}/${y}.webp`;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await run(
    'cwebp',
    source === 'dem'
      ? ['-quiet', '-lossless', '-z', '9', '-exact', intermediate, '-o', file]
      : [
          '-quiet',
          '-q',
          '78',
          '-m',
          '6',
          '-sharp_yuv',
          intermediate,
          '-o',
          file,
        ],
  );
}
async function pool(tasks, size, work) {
  let done = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      for (;;) {
        const task = tasks.shift();
        if (!task) break;
        await work(task);
        if (++done % 50 === 0) console.log(`  ${done}`);
      }
    }),
  );
  return done;
}
async function leaf(source, z) {
  const b = bounds(z),
    tasks = [];
  for (let x = b[0]; x <= b[2]; x++)
    for (let y = b[1]; y <= b[3]; y++) tasks.push([x, y]);
  console.log(`${source} z${z}: ${tasks.length} tiles`);
  return pool(tasks, 6, async ([x, y]) => {
    const canvas = mask(z, x, y, polygons, source === 'dem'),
      ctx = canvas.getContext('2d');
    if (occupied(canvas)) {
      const photo = createCanvas(256, 256),
        pc = photo.getContext('2d');
      if (source === 'dem') pc.drawImage(await get('dem', z, x, y), 0, 0);
      else {
        // The ICGC tiles are JPEG and paint France white, so each provider is
        // clipped to its own side of the border.
        if (occupied(mask(z, x, y, north, false)))
          pc.drawImage(await get('ign', z, x, y), 0, 0);
        const own = mask(z, x, y, south, false);
        if (occupied(own)) {
          const oc = own.getContext('2d');
          oc.globalCompositeOperation = 'source-in';
          oc.drawImage(await get('icgc', z, x, y), 0, 0);
          pc.drawImage(own, 0, 0);
        }
      }
      ctx.globalCompositeOperation = 'source-in';
      ctx.drawImage(photo, 0, 0);
    }
    if (source === 'dem') {
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = 'rgb(128,0,0)';
      ctx.fillRect(0, 0, 256, 256);
      quantise(canvas);
    }
    await write(source, z, x, y, canvas);
  });
}
// Parents are made from the same fixed geographic cut, not re-masked at each zoom.
async function parents(source, from) {
  for (let level = from - 1; level >= 0; level--) {
    const b = bounds(level);
    for (let x = b[0]; x <= b[2]; x++)
      for (let y = b[1]; y <= b[3]; y++) {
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
                  `${work}/${source}/${level + 1}/${x * 2 + dx}/${y * 2 + dy}.png`,
                ),
              );
            } catch {
              image = source === 'dem' ? blankDEM : blankImage;
            }
            ctx.drawImage(image, dx * 128, dy * 128, 128, 128);
          }
        if (source === 'dem') quantise(canvas);
        await write(source, level, x, y, canvas);
      }
  }
}
await fs.rm(root, { recursive: true, force: true });
await fs.rm(work, { recursive: true, force: true });
await fs.mkdir(root, { recursive: true });
await fs.mkdir(work, { recursive: true });
await fs.writeFile(`${work}-empty.png`, await blankImage.encode('png'));
await run('cwebp', [
  '-quiet',
  '-lossless',
  `${work}-empty.png`,
  '-o',
  `${root}/empty-image.webp`,
]);
await fs.rm(`${work}-empty.png`);
const baseTiles = await leaf('dem', DEM_ZOOM);
await parents('dem', DEM_ZOOM);
const imageryTiles = await leaf('imagery', IMAGERY_ZOOM);
await parents('imagery', IMAGERY_ZOOM);
await fs.writeFile(
  `${root}/manifest.json`,
  JSON.stringify(
    {
      version: 2,
      generatedAt: new Date().toISOString(),
      demMaxzoom: DEM_MAX,
      imageryMaxzoom: IMAGERY_ZOOM,
      bounds: [WEST, SOUTH, EAST, NORTH],
      baseTiles,
      imageryTiles,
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
