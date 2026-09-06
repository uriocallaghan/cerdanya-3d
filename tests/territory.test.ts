import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  mercator,
  territoryPolygons,
  TERRITORY_BOUNDS,
} from '../lib/territory.ts';
import type { Municipalities } from '../lib/catalogue.ts';
const data: Municipalities = JSON.parse(
  fs.readFileSync('public/data/municipalities.geojson', 'utf8'),
);
test('Tile coverage contains every municipal vertex, including the Llívia enclave', () => {
  const [west, south, east, north] = TERRITORY_BOUNDS;
  const [minX, minY] = mercator(west, north),
    [maxX, maxY] = mercator(east, south);
  for (const polygon of territoryPolygons(data))
    for (const ring of polygon)
      for (const [x, y] of ring) {
        assert.ok(x >= minX && x <= maxX && y >= minY && y <= maxY);
      }
});
test('Mercator mask retains polygon holes and multipolygon islands', () => {
  const outer = [
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
      [0, 0],
    ],
    hole = [
      [0.5, 0.5],
      [0.5, 1],
      [1, 1],
      [1, 0.5],
      [0.5, 0.5],
    ];
  const sample = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'MultiPolygon',
          coordinates: [[outer, hole], [outer]],
        },
      },
    ],
  } as Municipalities;
  const polygons = territoryPolygons(sample);
  assert.equal(polygons.length, 2);
  assert.equal(polygons[0].length, 2);
  assert.deepEqual(polygons[0][1][0], mercator(0.5, 0.5));
  assert.deepEqual(mercator(0, 0), [0.5, 0.5]);
});
