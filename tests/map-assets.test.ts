import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mercator, TERRITORY_BOUNDS } from '../lib/territory.ts';
const levels = { dem: 11, inset: 11, imagery: 14 };
test('Every regional DEM and imagery parent exists locally, so zoom never requires an absent base tile', () => {
  const [w, s, e, n] = TERRITORY_BOUNDS;
  for (const [source, deepest] of Object.entries(levels))
    for (let z = 0; z <= deepest; z++) {
      const scale = 2 ** z,
        [x0, y0] = mercator(w, n),
        [x1, y1] = mercator(e, s);
      for (let x = Math.floor(x0 * scale); x <= Math.floor(x1 * scale); x++)
        for (let y = Math.floor(y0 * scale); y <= Math.floor(y1 * scale); y++) {
          const file = `public/tiles/${source === 'imagery' ? 'v2' : 'v3'}/${source}/${z}/${x}/${y}.webp`;
          assert.ok(fs.existsSync(file), file);
          const head = fs.readFileSync(file).subarray(0, 12);
          assert.equal(head.toString('latin1', 0, 4), 'RIFF', file);
          assert.equal(head.toString('latin1', 8, 12), 'WEBP', file);
        }
    }
});
