import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  StableLabelLayout,
  retainedElevation,
  cachedElevation,
} from '../lib/label-layout.ts';
test('An elevation tile transition never clears a previously visible settlement', () => {
  let elevation: number | undefined;
  for (const sample of [1200, null, NaN, null, 1202]) {
    elevation = retainedElevation(sample, elevation);
    assert.ok(elevation !== undefined);
  }
  assert.equal(elevation, 1202);
  assert.equal(retainedElevation(null, undefined), undefined);
});
test('Camera jitter near collision boundaries does not alternate competing labels', () => {
  const layout = new StableLabelLayout();
  const a = { id: 'a', box: [0, 0, 90, 24], priority: 2, selected: false };
  const b = { id: 'b', box: [85, 0, 175, 24], priority: 1, selected: false };
  assert.deepEqual([...layout.update([a, b], false, 20)], ['a']);
  for (let i = 0; i < 60; i++)
    assert.deepEqual(
      [
        ...layout.update(
          [{ ...a, box: [0, 0, 90 + (i % 2), 24] }, b],
          true,
          20,
        ),
      ],
      ['a'],
    );
  assert.deepEqual([...layout.update([a, b], false, 20)], ['a']);
});
test('New labels wait for space; selected localities remain visible', () => {
  const layout = new StableLabelLayout(),
    a = { id: 'a', box: [0, 0, 90, 24], priority: 2, selected: false };
  layout.update([a], false, 20);
  const b = { id: 'b', box: [92, 0, 182, 24], priority: 1, selected: false };
  assert.deepEqual([...layout.update([a, b], false, 20)], ['a']);
  // Clear of the breathing room a newcomer is asked for, it joins the cast.
  assert.deepEqual(
    [...layout.update([a, { ...b, box: [98, 0, 188, 24] }], false, 20)],
    ['a', 'b'],
  );
  assert.ok(layout.update([a, { ...b, selected: true }], true, 20).has('b'));
  assert.deepEqual(
    [...layout.update([a, { ...b, selected: true }], false, 1)],
    ['b'],
  );
});

test('Rotating for 240 frames reads each unchanged elevation only once', () => {
  const state = { revision: -1 };
  let reads = 0;
  for (let frame = 0; frame < 240; frame++) {
    assert.equal(
      cachedElevation(state, 1, () => {
        reads++;
        return 1200;
      }),
      1200,
    );
  }
  assert.equal(reads, 1);
  assert.equal(
    cachedElevation(state, 2, () => {
      reads++;
      return 2400;
    }),
    2400,
  );
  assert.equal(reads, 2);
});

test('A temporarily missing DEM is retried while its previous altitude stays visible', () => {
  const state = { revision: -1 };
  assert.equal(
    cachedElevation(state, 1, () => 0),
    undefined,
  );
  assert.equal(
    cachedElevation(state, 1, () => 1200),
    1200,
  );
  for (const missing of [0, undefined, NaN]) {
    assert.equal(
      cachedElevation(state, 2, () => missing),
      1200,
    );
    assert.equal(state.revision, 1);
  }
  assert.equal(
    cachedElevation(state, 2, () => 2400),
    2400,
  );
  assert.equal(state.revision, 2);
});
