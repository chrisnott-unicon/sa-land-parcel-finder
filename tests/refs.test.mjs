import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  REF_SETS, refSet, indexUrl, partUrl, partsFor, padView, boxesMeet, roadClass, classLabel, pathStyle, featureRows,
  bbox, prepareLayer, featuresAt, attributionFor,
} from '../js/refs-data.js';

const text = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const SA = refSet('sa');
const SADC = refSet('sadc');
const cat = { sa: JSON.parse(text(indexUrl(SA))), sadc: JSON.parse(text(indexUrl(SADC))) };
const meta = (set, id) => cat[set.id].layers.find((l) => l.id === id);
const cache = new Map();
const file = (set, layer, part) => {
  const url = partUrl(set, layer, part);
  if (!cache.has(url)) cache.set(url, JSON.parse(text(url)));
  return cache.get(url);
};
/** Every [part, features] of a layer; part is null for a single file. */
const filesOf = (set, l) => (l.parts || [null]).map((p) => [p, file(set, l, p).features]);
const featuresOf = (set, l) => filesOf(set, l).flatMap(([, fs]) => fs);

// The same patterns as tools/kzn/build.py.
const MOBILE = /(?:\+27\s?|(?<!\d\s)(?<![\d.,])\b0)[6-8]\d[ -]?\d{3}[ -]?\d{4}\b/;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}\b/;

test('the Layers tab lists KwaZulu-Natal, the other provinces and SADC in that order', () => {
  assert.deepEqual(REF_SETS.map((s) => s.id), ['kzn', 'sa', 'sadc']);
  assert.equal(new Set(REF_SETS.map((s) => s.settingsKey)).size, 3);
  assert.equal(partUrl(SA, { id: 'wards' }, { id: 'gt' }), 'data/sa/wards/gt.json');
  assert.equal(partUrl(SA, { id: 'ports' }), 'data/sa/ports.json');
});

for (const set of [SA, SADC]) {
  test(`${set.id}: catalogue counts reconcile with the layer files, parts and themes`, () => {
    const c = cat[set.id];
    assert.equal(c.layers.reduce((s, l) => s + l.count, 0), c.features);
    assert.equal(c.features + c.dropped_outside.length + c.islands_dropped, c.source_features);
    for (const l of c.layers) {
      assert.equal(featuresOf(set, l).length, l.count, l.id);
      if (l.parts) {
        assert.equal(l.parts.reduce((s, p) => s + p.count, 0), l.count, `${l.id} parts`);
        assert.equal(new Set(l.parts.map((p) => p.id)).size, l.parts.length, `${l.id} part ids`);
        for (const p of l.parts) assert.equal(file(set, l, p).features.length, p.count, `${l.id}/${p.id}`);
        // No single file is left beside the parts.
        assert.ok(!existsSync(new URL(`../${partUrl(set, l)}`, import.meta.url)), l.id);
      }
    }
    const listed = c.themes.flatMap((th) => th.layers);
    assert.deepEqual([...listed].sort(), c.layers.map((l) => l.id).sort());
    assert.equal(new Set(listed).size, listed.length);
  });

  test(`${set.id}: no mobile number or e-mail address is left`, () => {
    const c = cat[set.id];
    for (const l of c.layers) {
      for (const f of featuresOf(set, l)) {
        for (const [k, v] of Object.entries(f.properties)) assert.ok(!MOBILE.test(v) && !EMAIL.test(v), `${l.id}: ${k} = ${v}`);
      }
      for (const v of [l.note, ...Object.values(l.common || {})].filter(Boolean)) assert.ok(!MOBILE.test(v) && !EMAIL.test(v), l.id);
    }
  });

  test(`${set.id}: every feature has its layer's geometry and lies inside its part's bounds`, () => {
    const kinds = { point: ['Point'], line: ['LineString', 'MultiLineString'], area: ['Polygon', 'MultiPolygon'] };
    for (const l of cat[set.id].layers) {
      for (const [p, fs] of filesOf(set, l)) {
        const box = p ? p.bbox : l.bbox;
        for (const f of fs) {
          assert.ok(kinds[l.kind].includes(f.geometry.type), `${l.id}: ${f.geometry.type}`);
          const [w, s, e, n] = bbox(f.geometry);
          // Part bounds are rounded to 4 decimals.
          assert.ok(w >= box[0] - 1e-4 && s >= box[1] - 1e-4 && e <= box[2] + 1e-4 && n <= box[3] + 1e-4, `${l.id}${p ? `/${p.id}` : ''}: ${f.properties.name}`);
        }
      }
    }
  });

  test(`${set.id}: every layer has a style the map can draw`, () => {
    for (const l of cat[set.id].layers) {
      assert.ok(l.credit && l.date, `${l.id} credit and date`);
      if (l.kind === 'point') {
        assert.ok(l.glyph && /^#[0-9a-f]{6}$/.test(l.color) && /^#[0-9a-f]{6}$/.test(l.glyph_color), l.id);
      } else if (l.classed) {
        const codes = new Set(featuresOf(set, l).map((f) => f.properties[l.classed]));
        for (const code of codes) assert.equal(roadClass(l, code).code, code, `${l.id}: class ${code}`);
      } else {
        assert.ok(/^#[0-9a-f]{6}$/.test(l.color) && l.weight > 0, l.id);
      }
    }
  });
}

test('sa: counts match the eight provinces’ source files', () => {
  const c = cat.sa;
  const n = Object.fromEntries(c.layers.map((l) => [l.id, l.count]));
  assert.equal(c.source_features, 64481);
  assert.deepEqual(
    [n.provinces, n.districts, n['local-municipalities'], n.wards, n['education-districts'], n.schools, n['dams-50k'], n.health, n.police, n['post-offices'], n.sassa],
    [8, 41, 169, 3564, 74, 19125, 17471, 3545, 972, 1264, 1385],
  );
  // 518 source features less 120 islands.
  assert.equal(n.dams, 398);
  assert.equal(c.islands_dropped, 120);
  assert.deepEqual(Object.keys(c.parts).sort(), ['ec', 'fs', 'gt', 'lp', 'mp', 'nc', 'nw', 'wc']);
  for (const l of c.layers) for (const p of l.parts || []) assert.ok(p.id in c.parts, `${l.id}/${p.id}`);
});

test('sa: features are in or near their province', () => {
  const provinces = Object.fromEntries(meta(SA, 'provinces').parts.map((p) => [p.id, p.bbox]));
  const pad = 0.5; // about 50 km
  for (const l of cat.sa.layers) {
    for (const [p, fs] of filesOf(SA, l)) {
      const boxes = p ? [provinces[p.id]] : Object.values(provinces);
      for (const f of fs) {
        // A point lies within the padded province; a line or area (the Cradle of Humankind spans three provinces) reaches into it.
        const fb = bbox(f.geometry);
        const ok = (b) => (l.kind === 'point'
          ? fb[0] >= b[0] - pad && fb[1] >= b[1] - pad && fb[2] <= b[2] + pad && fb[3] <= b[3] + pad
          : boxesMeet(fb, [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad]));
        assert.ok(boxes.some(ok), `${l.id}: ${f.properties.name}`);
      }
    }
  }
});

test('sa: school telephone numbers are landlines with their leading 0 restored', () => {
  for (const f of featuresOf(SA, meta(SA, 'schools'))) {
    const v = f.properties.Telephone;
    if (v !== undefined) assert.match(v, /^0[1-5]\d \d{3} \d{4}$/, f.properties.name);
    for (const k of ['Urban/rural', 'No-fee']) assert.notEqual(f.properties[k], '99', k);
  }
  assert.ok(cat.sa.phones_removed > 0 && cat.sa.placeholders_removed > 0);
});

test('sa: dams carry no islands and no feature numbers as names', () => {
  for (const f of featuresOf(SA, meta(SA, 'dams'))) assert.notEqual(f.properties.Type, 'ISLAND');
  for (const f of featuresOf(SA, meta(SA, 'dams-50k'))) {
    assert.doesNotMatch(f.properties.name, /^#?[\d:]+$/);
    if (!f.properties.name) assert.ok(f.properties['DWS no'], 'an unnamed dam keeps its DWS number');
  }
});

test('sadc: counts match the regional source files', () => {
  const c = cat.sadc;
  const n = Object.fromEntries(c.layers.map((l) => [l.id, l.count]));
  assert.equal(c.source_features, 40735);
  assert.deepEqual(
    [n.states, n.regions, n.towns, n['main-roads'], n.railway, n.stations, n.airfields, n.ports, n['power-stations'], n.dams, n['mts-lines'], n.mines, n['health-moz']],
    [16, 236, 470, 3296, 192, 1093, 1811, 67, 226, 859, 405, 1172, 1212],
  );
  // 8 623 + 5 952 + 9 106 + 5 999 from four files, less one point 1 565 km from any member state.
  assert.equal(n.health, 29679);
  assert.deepEqual(c.dropped_outside.map((d) => [d.layer, d.name]), [['health', 'Nkangani Postes de Santé']]);
});

test('sadc: features lie in the region, from the Atlantic coast to Rodrigues', () => {
  for (const l of cat.sadc.layers) {
    const [w, s, e, n] = l.bbox;
    assert.ok(w >= 11 && e <= 64 && s >= -47.5 && n <= 6, `${l.id}: ${l.bbox}`);
  }
});

test('only the parts in view load, and dense layers wait for zoom', () => {
  const schools = meta(SA, 'schools');
  const capeTown = [18.3, -34.1, 18.6, -33.8];
  assert.deepEqual(partsFor(schools, capeTown, 12).map((p) => p.id), ['wc']);
  assert.ok(partsFor(schools, [16, -35, 33, -22], 6).length === 8);
  const wards = meta(SA, 'wards');
  assert.equal(wards.min_zoom, 9);
  assert.deepEqual(partsFor(wards, capeTown, 8), []);
  assert.deepEqual(partsFor(wards, capeTown, 9).map((p) => p.id), ['wc']);
  assert.deepEqual(partsFor(meta(SA, 'ports'), capeTown, 12), [null]);
  assert.deepEqual(padView([18, -34, 19, -33], 0.25), [17.75, -34.25, 19.25, -32.75]);
  assert.equal(boxesMeet([0, 0, 1, 1], [1, 1, 2, 2]), true);
  assert.equal(boxesMeet([0, 0, 1, 1], [1.1, 0, 2, 1]), false);
});

test('the property card finds the Johannesburg municipality, ward and nearest main road', () => {
  const load = (id) => ({ meta: meta(SA, id), features: prepareLayer(file(SA, meta(SA, id), meta(SA, id).parts?.find((p) => p.id === 'gt'))) });
  const hits = featuresAt(28.0473, -26.2041, ['provinces', 'districts', 'local-municipalities', 'wards', 'main-roads'].map(load));
  assert.deepEqual(hits.map((x) => [x.layer.id, x.feature.properties.name]), [
    ['provinces', 'Gauteng'], ['districts', 'City of Johannesburg Metro (JHB)'], ['local-municipalities', 'City of Johannesburg (JHB)'],
    ['wards', 'City of Johannesburg Ward 59'], ['main-roads', 'Von Weilligh Street'],
  ]);
  assert.ok(hits.at(-1).distance < 10);
});

test('classes read as the legend shows them', () => {
  const mts = meta(SA, 'mts-lines');
  assert.equal(classLabel(roadClass(mts, '400')), '400 kV');
  assert.equal(pathStyle(mts, { 'Voltage (kV)': '533' }).dashArray, '8 5');
  assert.equal(pathStyle(mts, { 'Voltage (kV)': '400' }).dashArray, null);
  const roads = meta(SA, 'main-roads');
  assert.equal(classLabel(roadClass(roads, 'Trunk (national)')), 'Trunk (national)');
  assert.equal(classLabel({ code: 'N', label: 'National' }), 'N – National');
  assert.deepEqual(featureRows(mts, { name: 'x', 'Voltage (kV)': '275', Status: 'commissioned' }), [['Voltage (kV)', '275 kV'], ['Status', 'commissioned']]);
});

test('values every feature shares show in the popup once, from the catalogue', () => {
  const wards = meta(SA, 'wards');
  assert.equal(wards.common['MDB date'], '4 Nov 2026');
  const f = featuresOf(SA, wards)[0];
  assert.equal(f.properties['MDB date'], undefined);
  assert.deepEqual(featureRows(wards, f.properties).at(-1), ['MDB date', '4 Nov 2026']);
});

test('each national and SADC layer credits its source, and OpenStreetMap layers link the ODbL', () => {
  assert.match(attributionFor(meta(SA, 'main-roads'), SA), /openstreetmap\.org\/copyright.*ODbL/);
  assert.match(attributionFor(meta(SA, 'schools'), SA), /Department of Basic Education/);
  assert.match(attributionFor(meta(SADC, 'towns'), SADC), /Natural Earth/);
  assert.match(attributionFor(meta(SADC, 'power-stations'), SADC), /CC BY 4\.0/);
  for (const set of [SA, SADC]) {
    for (const l of cat[set.id].layers) assert.equal(l.osm, /OpenStreetMap/.test(l.credit), l.id);
  }
});
