import test from 'node:test';
import assert from 'node:assert/strict';
import { csgDynamicLayers, exportImageUrl } from '../js/arcgis.js';

const base = { bbox: [1, 2, 3, 4], width: 100, height: 80, dpi: 96 };
const params = (url) => new URL(url).searchParams;

test('township labels are asked for once per name, with a halo; other layers keep the service drawing', () => {
  const dl = csgDynamicLayers([1, 3, 2, 42, 14, 5]);
  // Service drawing order, top first: erven, farm portions, parent farms, provinces, townships, streets.
  assert.deepEqual(dl.map((l) => l.id), [2, 3, 5, 14, 1, 42]);
  const town = dl.find((l) => l.id === 1);
  const lab = town.drawingInfo.labelingInfo[0];
  assert.equal(lab.removeDuplicates, 'all');
  assert.equal(lab.deconflictionStrategy, 'dynamic');
  assert.equal(lab.symbol.haloSize, 1);
  assert.equal(lab.maxScale, 8000); // not drawn on top of a single erf when zoomed right in
  assert.equal(town.minScale, 100000);
  for (const l of dl.filter((x) => x.id !== 1)) assert.equal(l.drawingInfo, undefined);
  assert.equal(dl.find((l) => l.id === 2).minScale, 30000);
  assert.equal(dl.find((l) => l.id === 14).minScale, undefined); // always drawn
  assert.deepEqual(dl.find((l) => l.id === 3).source, { type: 'mapLayer', mapLayerId: 3 });
});

test('the export uses dynamic layers only when townships are shown, and can fall back to the plain request', () => {
  const withTown = params(exportImageUrl({ ...base, layers: [2, 1] }));
  assert.equal(withTown.get('layers'), null);
  assert.deepEqual(JSON.parse(withTown.get('dynamicLayers')).map((l) => l.id), [2, 1]);
  const plain = params(exportImageUrl({ ...base, layers: [2, 1], plain: true }));
  assert.equal(plain.get('layers'), 'show:2,1');
  assert.equal(plain.get('dynamicLayers'), null);
  const noTown = params(exportImageUrl({ ...base, layers: [2, 3] }));
  assert.equal(noTown.get('layers'), 'show:2,3');
  assert.equal(noTown.get('f'), 'image');
});

test('the default layer set stays well inside a GET URL limit', () => {
  const url = exportImageUrl({ bbox: [3363000.12, -3436000.12, 3369000.12, -3431000.12], width: 2560, height: 1720, dpi: 192, layers: [2, 4, 3, 5, 22, 42, 12, 13, 1, 14] });
  assert.ok(url.length < 4000, String(url.length));
});
