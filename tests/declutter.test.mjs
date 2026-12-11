import test from 'node:test';
import assert from 'node:assert/strict';
import { rowOffsets, GAP_PX } from '../js/declutter.js';

const award = (x, y, w = 48) => ({ rank: 0, x, y, w, h: w, vy: 0 });
const pin = (x, y, w = 34) => ({ rank: 2, x, y, w, h: w, vy: w / 2 - Math.round(w / 2 + w * 0.54) }); // tip on the point
const square = (x, y, w = 32) => ({ rank: 3, x, y, w, h: w, vy: 0 });

test('symbols of three layers on one town point line up to the right of the award cluster', () => {
  const out = rowOffsets([pin(100, 100), award(100, 100), square(100, 100)]);
  // The award cluster keeps the point.
  assert.deepEqual(out[1], { dx: 0, dy: 0, group: 0 });
  // The open-tender pin follows it, centred on the award's centre line.
  assert.equal(out[0].dx, 48 / 2 + GAP_PX + 34 / 2);
  assert.equal(out[0].dy, 18);
  // The project-site square comes last.
  assert.equal(out[2].dx, 48 / 2 + GAP_PX + 34 + GAP_PX + 32 / 2);
  assert.equal(out[2].dy, 0);
});

test('symbols that do not overlap, or overlap only within one layer, stay put', () => {
  assert.deepEqual(rowOffsets([award(100, 100), pin(200, 100)]).map((o) => o.group), [-1, -1]);
  assert.deepEqual(rowOffsets([square(100, 100), square(110, 100)]).map((o) => o.dx), [0, 0]);
});

test('a fixed award circle keeps the point even when another layer comes first in the list', () => {
  const circle = { rank: 0, x: 50, y: 50, w: 12, h: 12, vy: 0, fixed: true };
  const out = rowOffsets([square(52, 50), circle]);
  assert.equal(out[1].dx, 0);
  assert.equal(out[0].dx, 56 + GAP_PX + 16 - 52);
});

test('without an award, the open-tender pin keeps the point and the site steps aside', () => {
  const out = rowOffsets([square(100, 90), pin(100, 100)]);
  assert.deepEqual([out[1].dx, out[1].dy], [0, 0]);
  assert.ok(out[0].dx >= 34 / 2 + GAP_PX + 32 / 2 - 1);
});

test('zoomed out, clusters that only overlap their neighbours stay put instead of chaining into a row', () => {
  // A coast of award clusters with open-tender pins and sites between them, each 30 px from the next.
  const items = [];
  for (let k = 0; k < 12; k++) items.push([award, pin, square][k % 3](100 + k * 30, 300));
  const out = rowOffsets(items);
  assert.deepEqual(out.map((o) => o.dx), items.map(() => 0));
  assert.deepEqual(out.map((o) => o.dy), items.map(() => 0));
});

test('a row holds only the symbols on its own point, however many rows sit side by side', () => {
  const items = [award(100, 100), pin(100, 100), award(140, 100), pin(141, 100), square(142, 101)];
  const out = rowOffsets(items);
  // Same-layer awards never move; each pin joins the award on its point, not a longer row.
  assert.equal(out[0].dx, 0);
  assert.equal(out[2].dx, 0);
  assert.equal(out[1].group, out[0].group);
  assert.equal(out[3].group, out[2].group);
  assert.equal(out[4].group, out[2].group);
  assert.notEqual(out[0].group, out[2].group);
  assert.equal(out[3].dx, 140 + 24 + GAP_PX + 17 - 141);
  assert.ok(Math.max(...out.map((o) => Math.abs(o.dx))) <= 48 / 2 + GAP_PX + 34 + GAP_PX + 32);
});
