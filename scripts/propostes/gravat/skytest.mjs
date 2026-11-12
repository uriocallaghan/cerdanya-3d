// quick preview of the sky alone
import fs from 'node:fs';
import { loadTerrain } from './terrain.mjs';
import { landcover } from './landcover.mjs';
import { buildGBuffer } from './gbuffer.mjs';
import { VIEW } from './view.mjs';
import { makeSky } from './sky.mjs';
import { emitLine, rasterPreview } from './emit.mjs';
const T = await loadTerrain(); const lc = await landcover(T);
const G = buildGBuffer(T, lc, VIEW, 1200, 2400);
const sky = makeSky(1200, 2400, G);
const st = sky.strokes(emitLine);
fs.writeFileSync(process.argv[2], rasterPreview(st, 1200, 1000).toBuffer('image/png'));
