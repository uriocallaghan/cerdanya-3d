import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mercator, TERRITORY_BOUNDS } from '../lib/territory.ts';
test('Every regional DEM and imagery parent exists locally, so zoom never requires an absent base tile', () => {
  const [w, s, e, n] = TERRITORY_BOUNDS;
  for (let z = 0; z <= 12; z++) {
    const scale = 2 ** z,
      [x0, y0] = mercator(w, n),
      [x1, y1] = mercator(e, s);
    for (let x = Math.floor(x0 * scale); x <= Math.floor(x1 * scale); x++)
      for (let y = Math.floor(y0 * scale); y <= Math.floor(y1 * scale); y++)
        for (const source of ['dem', 'imagery']) {
          const file = `public/tiles/v1/${source}/${z}/${x}/${y}.png`;
          assert.ok(fs.existsSync(file), file);
          assert.deepEqual(
            [...fs.readFileSync(file).subarray(0, 8)],
            [137, 80, 78, 71, 13, 10, 26, 10],
          );
        }
  }
});
