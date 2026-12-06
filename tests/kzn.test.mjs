import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  KZN_DATA, REF_SETS, LINE_REACH_M, forTheme, pathStyle, roadClass, featureRows, bbox, prepareLayer, distanceToLine, featuresAt, attributionFor, creditFor,
  readLayer,
} from '../js/refs-data.js';

const text = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const CAT = JSON.parse(text(KZN_DATA.index));
const meta = (id) => CAT.layers.find((l) => l.id === id);
const cache = new Map();
// Whole features: point layers as stored, line and area layers put together from their full-detail cells.
const layer = (id) => {
  if (!cache.has(id)) cache.set(id, { features: readLayer((f) => JSON.parse(text(f)), REF_SETS[0], meta(id)) });
  return cache.get(id);
};

// The same patterns as tools/kzn/build.py.
const MOBILE = /(?:\+27\s?|(?<!\d\s)(?<![\d.,])\b0)[6-8]\d[ -]?\d{3}[ -]?\d{4}\b/;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}\b/;

test('catalogue counts reconcile with the layer files and the source', () => {
  assert.equal(CAT.layers.length, 35);
  assert.equal(CAT.layers.reduce((s, l) => s + l.count, 0), CAT.features);
  assert.equal(CAT.features + CAT.dropped_outside.length + CAT.degenerate_dropped.length, CAT.source_features);
  assert.equal(CAT.source_features, 39802);
  for (const l of CAT.layers) assert.equal(layer(l.id).features.length, l.count, l.id);
  const listed = CAT.themes.flatMap((th) => th.layers);
  assert.deepEqual([...listed].sort(), CAT.layers.map((l) => l.id).sort());
  assert.equal(new Set(listed).size, listed.length);
});

test('no mobile number or e-mail address is left in any layer', () => {
  for (const l of CAT.layers) {
    for (const f of layer(l.id).features) {
      for (const [k, v] of Object.entries(f.properties)) {
        assert.ok(!MOBILE.test(v) && !EMAIL.test(v), `${l.id}: ${k} = ${v}`);
      }
    }
    if (l.note) assert.ok(!MOBILE.test(l.note) && !EMAIL.test(l.note), l.id);
  }
});

test('every feature is in or near KwaZulu-Natal and has the geometry its layer says', () => {
  const kinds = { point: ['Point'], line: ['LineString', 'MultiLineString'], area: ['Polygon', 'MultiPolygon'] };
  for (const l of CAT.layers) {
    for (const f of layer(l.id).features) {
      assert.ok(kinds[l.kind].includes(f.geometry.type), `${l.id}: ${f.geometry.type}`);
      const [w, s, e, n] = bbox(f.geometry);
      assert.ok(w > 28 && e < 33.5 && s > -31.5 && n < -26, `${l.id}: ${f.properties.name} ${[w, s, e, n]}`);
    }
  }
});

test('every layer has a style the map can draw', () => {
  for (const l of CAT.layers) {
    if (l.kind === 'point') {
      assert.ok(l.glyph && /^#[0-9a-f]{6}$/.test(l.color) && /^#[0-9a-f]{6}$/.test(l.glyph_color), l.id);
    } else if (l.classed) {
      const codes = new Set(layer(l.id).features.map((f) => f.properties[l.classed]));
      for (const c of codes) assert.equal(roadClass(l, c).code, c, `${l.id}: class ${c}`);
    } else {
      assert.ok(/^#[0-9a-f]{6}$/.test(l.color) && l.weight > 0, l.id);
    }
  }
});

test('road classes and dark-theme outlines are styled as the legend shows', () => {
  const roads = meta('roads');
  assert.deepEqual(pathStyle(roads, { Class: 'N' }), { color: '#d7263d', weight: 4, opacity: 0.95, dashArray: null });
  assert.equal(pathStyle(roads, { Class: 'G' }).dashArray, '4 3');
  assert.equal(pathStyle(roads, { Class: 'X' }).color, roads.classes.at(-1).color);
  const province = meta('province');
  assert.equal(pathStyle(province, {}).color, '#191919');
  assert.equal(pathStyle(province, {}, true).color, '#ececec');
  assert.equal(pathStyle(province, {}).fill, false);
  assert.equal(forTheme('#257de0', true), '#257de0');
  const dams = meta('dams');
  assert.equal(pathStyle(dams, {}).fill, true);
  assert.equal(pathStyle(dams, {}).fillOpacity, dams.fill_opacity);
});

test('popup rows leave out the name and spell out road classes', () => {
  const roads = meta('roads');
  assert.deepEqual(featureRows(roads, { name: 'P1', Class: 'P', 'Road key': '7' }), [['Class', 'P – Provincial main'], ['Road key', '7']]);
});

test('distance to a line is measured in metres', () => {
  const g = { type: 'LineString', coordinates: [[30.9, -29.8], [31.0, -29.8]] };
  assert.ok(Math.abs(distanceToLine(30.95, -29.799, g) - 111.3) < 1);
  // Beyond the end the distance is to the end point.
  const d = distanceToLine(31.001, -29.8, g);
  assert.ok(Math.abs(d - 111320 * Math.cos((29.8 * Math.PI) / 180) * 0.001) < 1, d);
  const multi = { type: 'MultiLineString', coordinates: [[[30, -29], [30.1, -29]], g.coordinates] };
  assert.ok(Math.abs(distanceToLine(30.95, -29.799, multi) - 111.3) < 1);
});

test('the property card finds the Durban municipality, ward and the nearest road', () => {
  const load = (id) => ({ meta: meta(id), features: prepareLayer(layer(id)) });
  const hits = featuresAt(31.0218, -29.8587, ['province', 'districts', 'local-municipalities', 'wards'].map(load));
  assert.deepEqual(hits.map((x) => [x.layer.id, x.feature.properties.name]), [
    ['province', 'KwaZulu-Natal'], ['districts', 'eThekwini Metro (ETH)'], ['local-municipalities', 'eThekwini (ETH)'], ['wards', 'eThekwini Ward 28'],
  ]);

  const roads = load('roads');
  const [lon, lat] = roads.features[0].geometry.type === 'LineString' ? roads.features[0].geometry.coordinates[0] : roads.features[0].geometry.coordinates[0][0];
  const near = featuresAt(lon, lat + 0.001, [roads]);
  assert.equal(near.length, 1);
  assert.ok(near[0].distance <= 112, near[0].distance);
  // 50 m beyond reach north of the segment's northern edge.
  const north = roads.features[0].bbox[3] + (LINE_REACH_M + 50) / 111320;
  assert.equal(featuresAt(lon, north, [{ meta: roads.meta, features: [roads.features[0]] }]).length, 0);
});

test('railways credit OpenStreetMap on the map; other layers name their sources for the footer', () => {
  assert.match(attributionFor(meta('railway')), /openstreetmap\.org\/copyright/);
  assert.deepEqual(creditFor(meta('railway')), []);
  assert.equal(attributionFor(meta('schools')), undefined);
  assert.deepEqual(creditFor(meta('airfields')), ['OurAirports']);
  const schools = creditFor(meta('schools'));
  assert.equal(schools.length, 2);
  assert.match(schools[0], /KZN provincial GIS/);
  assert.equal(schools[1], 'Municipal Demarcation Board');
});
