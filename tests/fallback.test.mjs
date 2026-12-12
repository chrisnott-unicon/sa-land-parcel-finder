import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextBasemap, createTileWatch, createBreaker, withTimeout, BASEMAP_FALLBACK } from '../js/fallback.js';
import { BASEMAPS } from '../js/config.js';

test('a failed base map gives way to the others in a fixed order, then to none', () => {
  assert.equal(nextBasemap('streets', []), 'streets');
  assert.equal(nextBasemap('streets', ['streets']), 'topo');
  assert.equal(nextBasemap('streets', ['streets', 'topo']), 'imagery');
  assert.equal(nextBasemap('streets', ['streets', 'topo', 'imagery']), 'none');
  assert.equal(nextBasemap('imagery', ['imagery']), 'streets');
  assert.equal(nextBasemap('none', []), 'none');
  const ids = BASEMAPS.filter((b) => b.url).map((b) => b.id);
  for (const id of ids) assert.deepEqual([id, ...BASEMAP_FALLBACK[id]].sort(), [...ids].sort(), id);
});

test('a tile layer is down only after several errors close together with no tile loading', () => {
  let clock = 0;
  const w = createTileWatch({ minErrors: 3, windowMs: 1000, now: () => clock });
  assert.equal(w.error(), false);
  assert.equal(w.error(), false);
  w.load();
  assert.equal(w.error(), false);
  assert.equal(w.error(), false);
  assert.equal(w.error(), true);
  const slow = createTileWatch({ minErrors: 3, windowMs: 1000, now: () => clock });
  for (let i = 0; i < 5; i++) { clock += 600; assert.equal(slow.error(), false); }
});

test('a breaker skips a failed service for its cooling time', () => {
  let clock = 0;
  const b = createBreaker({ coolMs: 1000, now: () => clock });
  assert.equal(b.open, false);
  b.fail();
  assert.equal(b.open, true);
  clock = 999;
  assert.equal(b.open, true);
  clock = 1000;
  assert.equal(b.open, false);
  b.fail();
  b.reset();
  assert.equal(b.open, false);
});

test('a timed signal aborts with its parent or on time', async () => {
  const parent = new AbortController();
  const s = withTimeout(parent.signal, 10000);
  assert.equal(s.aborted, false);
  parent.abort();
  assert.equal(s.aborted, true);
  const t = withTimeout(new AbortController().signal, 5);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(t.aborted, true);
});
