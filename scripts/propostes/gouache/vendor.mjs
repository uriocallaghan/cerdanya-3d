#!/usr/bin/env node
// Vendors MapLibre GL JS (the version installed in the repo) into the proposal,
// with ONE documented change to the terrain fragment shader:
//
//   1. MapLibre fogs every terrain fragment, also the transparent ground
//      outside the territory, which would paint a flat haze over the CSS sky
//      behind the canvas. The fog colour is multiplied by the surface alpha, so
//      only painted ground fades and the land keeps floating in the sky.
//   2. Its fog grows with the square of the depth towards the horizon, which
//      leaves a 50 km valley untouched. The curve is made to rise early and
//      level off (1 − e^(−2.6·depth)), so the far ranges go pale blue.
//
//   node scripts/propostes/gouache/vendor.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SRC = path.join(ROOT, 'node_modules/maplibre-gl/dist');
const DST = path.join(ROOT, 'public/propostes/gouache/vendor');
fs.mkdirSync(DST, { recursive: true });
const version = JSON.parse(fs.readFileSync(path.join(SRC, '../package.json'), 'utf8')).version;
let js = fs.readFileSync(path.join(SRC, 'maplibre-gl.js'), 'utf8');
const from = 'mix(surface_color_linear,fog_horizon_color_linear,pow(factor_fog,2.0)*u_fog_ground_blend_opacity)';
const to =
  'mix(surface_color_linear,fog_horizon_color_linear*surface_color.a,(1.0-exp(-2.6*factor_fog))*u_fog_ground_blend_opacity)';
if (js.split(from).length !== 2) throw new Error('terrain fog shader not found: MapLibre changed, review the patch');
js = js.replace(from, to).replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n');
fs.writeFileSync(path.join(DST, 'maplibre-gl.js'), js);
fs.copyFileSync(path.join(SRC, 'maplibre-gl.css'), path.join(DST, 'maplibre-gl.css'));
fs.copyFileSync(path.join(SRC, 'LICENSE.txt'), path.join(DST, 'LICENSE.txt'));
fs.writeFileSync(
  path.join(DST, 'README.txt'),
  `MapLibre GL JS ${version} (BSD-3-Clause, see LICENSE.txt), copied from node_modules by\nscripts/propostes/gouache/vendor.mjs with one change to the terrain fragment shader: fog is multiplied by the\nsurface alpha (the transparent ground outside the territory is not fogged) and rises early\ninstead of with the square of the depth, so the far side of the valley goes pale.\n`,
);
console.log('vendored maplibre-gl', version);
