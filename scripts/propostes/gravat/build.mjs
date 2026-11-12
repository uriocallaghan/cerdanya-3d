// Build the engraving: G-buffer -> tone -> hatch layers + objects -> strokes.bin, wash.webp, meta.json
// run from the repo root: node scripts/propostes/gravat/build.mjs [previewDir]
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { loadTerrain } from './terrain.mjs';
import { landcover } from './landcover.mjs';
import { buildGBuffer } from './gbuffer.mjs';
import { VIEW } from './view.mjs';
import { compose } from './compose.mjs';
import { PUB } from './data.mjs';

const prevDir = process.argv[2];
const t0 = Date.now();
const lap = (m) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${m}`);
const W = 1200, H = 2400;
const T = await loadTerrain(); lap('terrain');
const lc = await landcover(T); lap('landcover');
const G = buildGBuffer(T, lc, VIEW, W, H); lap('gbuffer');
const res = await compose(T, lc, G, { prevDir, lap });
const outDir = path.join(PUB, 'propostes/gravat');
fs.mkdirSync(outDir, { recursive: true });
const gz = zlib.gzipSync(res.bin, { level: 9 });
fs.writeFileSync(path.join(outDir, 'strokes.bin.gz'), gz);
lap(`gzip ${(gz.length / 1024).toFixed(0)} KB`);
if (res.wash) fs.writeFileSync(path.join(outDir, 'wash.webp'), res.wash);
fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify(res.meta));
lap(`wrote ${(res.bin.length / 1024).toFixed(0)} KB strokes, ${res.meta.nStrokes} strokes, ${res.meta.nPoints} points`);
