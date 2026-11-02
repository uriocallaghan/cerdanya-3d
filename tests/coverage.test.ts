import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyTile, NORTH, SOUTH, type Coverage } from '../lib/coverage.ts';
/** 8x8 cells over the unit square: the south owns a 4x4 block in the middle. */
const build = (paint: (cx: number, cy: number) => number): Coverage => {
  const size = 8,
    bits = new Uint8Array(size * size);
  for (let cy = 0; cy < size; cy++)
    for (let cx = 0; cx < size; cx++) bits[cy * size + cx] = paint(cx, cy);
  return { size, bits, x0: 0, y0: 0, spanX: 1, spanY: 1 };
};
const middle = build((cx, cy) =>
  cx >= 2 && cx <= 5 && cy >= 2 && cy <= 5 ? SOUTH : 0,
);
const tile = (x0: number, y0: number, x1: number, y1: number) =>
  [x0 / 8, y0 / 8, x1 / 8, y1 / 8] as const;
test('A tile deep inside one sector needs neither mask nor second provider', () => {
  const r = classifyTile(middle, ...tile(3.1, 3.1, 4.9, 4.9));
  assert.equal(r.providers, SOUTH);
  assert.equal(r.full, true);
});
test('A tile on the outline is never reported as fully covered', () => {
  const r = classifyTile(middle, ...tile(1.1, 3.1, 2.9, 4.9));
  assert.equal(r.providers, SOUTH);
  assert.equal(r.full, false);
});
test('A tile clear of the territory asks for no photography at all', () => {
  const r = classifyTile(middle, ...tile(7.1, 7.1, 7.9, 7.9));
  assert.equal(r.providers, 0);
  assert.equal(r.full, false);
});
test('Rasterisation error can only widen the answer, never shrink it', () => {
  // One cell beyond the painted block: the margin must still see the border,
  // so this tile keeps the masked path instead of being silently unmasked.
  const r = classifyTile(middle, ...tile(5.1, 3.1, 5.9, 4.9));
  assert.equal(r.providers, SOUTH);
  assert.equal(r.full, false);
});
test('A tile straddling the border collects both providers', () => {
  const split = build((cx, cy) =>
    cx < 1 || cx > 6 ? 0 : cy >= 1 && cy <= 3 ? NORTH : cy <= 6 ? SOUTH : 0,
  );
  const r = classifyTile(split, ...tile(3.1, 3.1, 4.9, 4.9));
  assert.equal(r.providers, NORTH | SOUTH);
  assert.equal(r.full, true);
});
