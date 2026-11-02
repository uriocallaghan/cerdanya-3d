import { test } from 'node:test';
import assert from 'node:assert/strict';
import { labelBudget, labelMoved, labelOnScreen } from '../lib/label-layout.ts';
const desktop = { width: 1440, height: 900, compact: false };
const phone = { width: 375, height: 812, compact: true };
const anchor = (over: Partial<Parameters<typeof labelOnScreen>[0]> = {}) => ({
  w: 1,
  z: 0.5,
  x: 700,
  y: 400,
  width: 120,
  ...over,
});
test('A name is never clipped by the edge it is centred against', () => {
  assert.ok(labelOnScreen(anchor(), desktop));
  // Centre still inside the viewport, but half the word hangs off the edge.
  assert.ok(!labelOnScreen(anchor({ x: 1430 }), desktop));
  assert.ok(!labelOnScreen(anchor({ x: 10 }), desktop));
  assert.ok(labelOnScreen(anchor({ x: 1440 - 6 - 61 }), desktop));
});
test('Anchors behind the camera or past the far plane never draw a name', () => {
  assert.ok(!labelOnScreen(anchor({ w: -1 }), desktop));
  assert.ok(!labelOnScreen(anchor({ w: 0 }), desktop));
  assert.ok(!labelOnScreen(anchor({ z: 1.2 }), desktop));
  assert.ok(labelOnScreen(anchor({ z: 1, w: 1 }), desktop));
});
test('On a phone, names keep clear of the tool rail and of the header cards', () => {
  const underRail = anchor({ x: 375 - 6 - 46 - 50, width: 120 });
  assert.ok(!labelOnScreen(underRail, phone));
  assert.ok(labelOnScreen({ ...underRail, x: 200, y: 500 }, phone));
  // Top-left corner is covered by the brand and the search card.
  assert.ok(!labelOnScreen(anchor({ x: 120, y: 120, width: 60 }), phone));
  assert.ok(labelOnScreen(anchor({ x: 120, y: 300, width: 60 }), phone));
});
test('The first placement always writes, and later sub-pixel drift does not', () => {
  // A never-placed label starts with no numeric position: it must still write,
  // otherwise every name stacks unpositioned in the corner.
  assert.ok(labelMoved({ x: Number.NaN, y: Number.NaN }, { x: 10, y: 20 }));
  assert.ok(!labelMoved({ x: 10, y: 20 }, { x: 10.1, y: 20.1 }));
  assert.ok(labelMoved({ x: 10, y: 20 }, { x: 10.5, y: 20 }));
  assert.ok(labelMoved({ x: 10, y: 20 }, { x: 10, y: 20.5 }));
});

test('The label budget follows the viewport, and never collapses or runs away', () => {
  assert.equal(labelBudget(375, 812), 34);
  assert.equal(labelBudget(1440, 900), 110);
  assert.equal(labelBudget(320, 240), 18);
  assert.ok(labelBudget(768, 1024) > labelBudget(375, 812));
});
