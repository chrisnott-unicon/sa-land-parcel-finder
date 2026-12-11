import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lonLatToPixel, pixelSize, ringsBox, tilesFor, tileUrl, occurrence, waterStats } from '../js/water.js';

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

test('water: Web Mercator pixels and pixel size', () => {
  assert.deepEqual(lonLatToPixel(0, 0, 0), [128, 128]);
  const [x, y] = lonLatToPixel(30.25, -29.5, 13);
  assert.equal(Math.floor(x / 256), 4784);
  assert.equal(Math.floor(y / 256), 4799);
  near(pixelSize(-29.5, 13), 16.63, 0.01);
});

test('water: tiles for a small parcel and for a large farm', () => {
  const erf = tilesFor([30.30, -29.556, 30.301, -29.555]);
  assert.equal(erf.z, 13);
  assert.equal(erf.tiles.length, 1);
  assert.equal(tileUrl(erf.tiles[0]), 'https://storage.googleapis.com/global-surface-water/tiles2021/occurrence/13/4785/4800.png');
  const farm = tilesFor([30.0, -29.8, 30.4, -29.4]);
  assert.ok(farm.z < 13 && farm.tiles.length <= 9, JSON.stringify(farm));
  assert.deepEqual(ringsBox([[[1, 2], [3, -1], [2, 5]]]), [1, -1, 3, 5]);
});

test('water: alpha to per cent of observations', () => {
  assert.equal(occurrence(0), 0);
  assert.equal(occurrence(128), 50);
  assert.equal(occurrence(255), 100);
});

// A square parcel of 10 × 10 tile pixels whose western half is always water.
function square(z, gx0, gy0, n) {
  const size = 256 * 2 ** z;
  const lon = (gx) => (gx / size) * 360 - 180;
  const lat = (gy) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * gy) / size))) * 180) / Math.PI;
  return [[lon(gx0), lat(gy0)], [lon(gx0 + n), lat(gy0)], [lon(gx0 + n), lat(gy0 + n)], [lon(gx0), lat(gy0 + n)], [lon(gx0), lat(gy0)]];
}

test('water: a parcel half covered by water', () => {
  const z = 13, gx0 = 4784 * 256 + 20, gy0 = 4799 * 256 + 40;
  const st = waterStats([square(z, gx0, gy0, 10)], z, (gx) => (gx < gx0 + 5 ? 255 : 0));
  assert.equal(st.cells, 100);
  assert.equal(st.waterCells, 50);
  assert.equal(st.oftenCells, 50);
  assert.equal(st.maxOccurrence, 100);
  assert.equal(st.share, 0.5);
  near(st.waterArea, 50 * 16.63 ** 2, 50 * 16.63 ** 2 * 0.002);
});

test('water: holes are left out and a tiny parcel reads one pixel', () => {
  const z = 13, gx0 = 4784 * 256 + 20, gy0 = 4799 * 256 + 40;
  const holed = waterStats([square(z, gx0, gy0, 10), square(z, gx0 + 2, gy0 + 2, 4)], z, () => 64);
  assert.equal(holed.cells, 84);
  assert.equal(holed.maxOccurrence, 25);
  assert.equal(holed.oftenCells, 0);
  const tiny = waterStats([square(z, gx0 + 0.2, gy0 + 0.2, 0.3)], z, () => 0);
  assert.equal(tiny.cells, 1);
  assert.equal(tiny.waterCells, 0);
  assert.equal(tiny.share, 0);
});
