import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  REF_SETS, refSet, indexUrl, partUrl, levelsUrl, fileUrl, levelFor, levelFiles, decodeFile, decodeGeometry, outlineOf,
  wholeFeatures, readLayer, partsFor, padView, boxesMeet, roadClass, classLabel, pathStyle, featureRows,
  bbox, prepareLayer, featuresAt, attributionFor, creditFor, layerDate, layerDates,
} from '../js/refs-data.js';
import { fmtDate } from '../js/parcel.js';
import { KZN_BOX } from '../js/presets.js';

const text = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const exists = (f) => existsSync(new URL(`../${f}`, import.meta.url));
const SA = refSet('sa');
const SADC = refSet('sadc');
const KZN = refSet('kzn');
const cat = { kzn: JSON.parse(text(indexUrl(KZN))), sa: JSON.parse(text(indexUrl(SA))), sadc: JSON.parse(text(indexUrl(SADC))) };
const meta = (set, id) => cat[set.id].layers.find((l) => l.id === id);
const cache = new Map();
const read = (url) => {
  if (!cache.has(url)) cache.set(url, JSON.parse(text(url)));
  return cache.get(url);
};
const levelsOf = (set, l) => read(levelsUrl(set, l)).levels;
/** Every [part, features] of a point layer; part is null for a single file. */
const pointFiles = (set, l) => (l.parts || [null]).map((p) => [p, read(partUrl(set, l, p)).features]);
const wholeCache = new Map();
/** Every feature of a layer, whole: point layers as stored, tiled layers from their full-detail cells. */
const featuresOf = (set, l) => {
  const k = `${set.id}/${l.id}`;
  if (!wholeCache.has(k)) wholeCache.set(k, readLayer(read, set, l));
  return wholeCache.get(k);
};
/** Full-detail pieces of a tiled layer near a point, as the property card reads them. */
const near = (set, l, lon, lat, d = 0.003) => prepareLayer({
  features: levelFiles(levelsOf(set, l).at(-1), [lon - d, lat - d, lon + d, lat + d]).flatMap((f) => decodeFile(read(fileUrl(set, l, f)))),
});

// The same patterns as tools/kzn/build.py.
const MOBILE = /(?:\+27\s?|(?<!\d\s)(?<![\d.,])\b0)[6-8]\d[ -]?\d{3}[ -]?\d{4}\b/;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}\b/;

test('the Layers tab lists KwaZulu-Natal, the other provinces and SADC in that order', () => {
  assert.deepEqual(REF_SETS.map((s) => s.id), ['kzn', 'sa', 'sadc']);
  assert.equal(new Set(REF_SETS.map((s) => s.settingsKey)).size, 3);
  assert.equal(partUrl(SA, { id: 'wards' }, { id: 'gt' }), 'data/sa/wards/gt.json');
  assert.equal(partUrl(SA, { id: 'ports' }), 'data/sa/ports.json');
  assert.equal(partUrl(SA, { id: 'ports' }, null, 'abc123'), 'data/sa/ports.json?v=abc123');
  assert.equal(fileUrl(SA, { id: 'wards' }, { path: 'c/56_-53.json' }, 'abc123'), 'data/sa/wards/c/56_-53.json?v=abc123');
});

for (const set of [SA, SADC]) {
  test(`${set.id}: catalogue counts reconcile with the layer files, parts and themes`, () => {
    const c = cat[set.id];
    assert.equal(c.layers.reduce((s, l) => s + l.count, 0), c.features);
    const held = Object.values(c.kzn_fill?.already_in_province_files || {}).reduce((s, n) => s + n, 0);
    assert.equal(c.features + c.dropped_outside.length + c.islands_dropped + c.degenerate_dropped.length + held, c.source_features);
    for (const l of c.layers) {
      assert.equal(featuresOf(set, l).length, l.count, l.id);
      if (l.parts) {
        assert.equal(l.parts.reduce((s, p) => s + p.count, 0), l.count, `${l.id} parts`);
        assert.equal(new Set(l.parts.map((p) => p.id)).size, l.parts.length, `${l.id} part ids`);
        if (l.kind === 'point') for (const p of l.parts) assert.equal(read(partUrl(set, l, p)).features.length, p.count, `${l.id}/${p.id}`);
      }
      // A split point layer has no single file beside its parts; a tiled layer has neither.
      if (l.parts || l.kind !== 'point') assert.ok(!exists(partUrl(set, l)), l.id);
      if (l.kind !== 'point') for (const p of l.parts || []) assert.ok(!exists(partUrl(set, l, p)), `${l.id}/${p.id}`);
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

  test(`${set.id}: every feature has its layer's geometry and lies inside its part's or layer's bounds`, () => {
    const kinds = { point: ['Point'], line: ['LineString', 'MultiLineString'], area: ['Polygon', 'MultiPolygon'] };
    for (const l of cat[set.id].layers) {
      const files = l.kind === 'point' ? pointFiles(set, l) : [[null, featuresOf(set, l)]];
      for (const [p, fs] of files) {
        const box = p ? p.bbox : l.bbox;
        for (const f of fs) {
          assert.ok(kinds[l.kind].includes(f.geometry.type), `${l.id}: ${f.geometry.type}`);
          const [w, s, e, n] = bbox(f.geometry);
          // Bounds are rounded to 4 decimals.
          assert.ok(w >= box[0] - 1e-4 && s >= box[1] - 1e-4 && e <= box[2] + 1e-4 && n <= box[3] + 1e-4, `${l.id}${p ? `/${p.id}` : ''}: ${f.properties.name}`);
        }
      }
    }
  });

  test(`${set.id}: every layer has a style the map can draw`, () => {
    for (const l of cat[set.id].layers) {
      assert.ok(l.credit, `${l.id} credit`);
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

test('no two reference layers share a name, so a popup or a filtered list says which set it is from', () => {
  const seen = new Map();
  for (const set of REF_SETS) {
    for (const l of cat[set.id].layers) {
      const k = l.name.toLowerCase();
      assert.ok(!seen.has(k), `"${l.name}" is in ${seen.get(k)} and ${set.id}`);
      seen.set(k, set.id);
    }
  }
});

test('a layer date is an edition, a source update or a newest record, never the name of the source', () => {
  for (const set of REF_SETS) {
    for (const l of cat[set.id].layers) {
      assert.ok(l.date === null || /\d/.test(l.date), `${set.id}/${l.id}: date ${JSON.stringify(l.date)}`);
      for (const k of ['updated', 'latest']) if (k in l) assert.match(l[k], /^20\d\d-\d\d-\d\d$/, `${set.id}/${l.id}: ${k}`);
      if (set.id !== 'kzn') assert.ok(l.date || l.updated || l.latest || !l.source_url?.includes('/rest/services/') || /dffeportal|MDB_Boundaries|Mineral_facilities/.test(l.source_url), `${set.id}/${l.id}: a service layer without a date`);
    }
  }
  const tt = (k, v = {}) => `${k}${v.date ? ` ${v.date}` : ''}`;
  assert.equal(layerDate(meta(SA, 'schools'), tt, fmtDate), 'Q2 2025');
  assert.equal(layerDate(meta(SA, 'post-offices'), tt, fmtDate), 'refUpdated 15 Jun 2022');
  assert.equal(layerDate(meta(SA, 'reea'), tt, fmtDate), 'refLatest 7 Mar 2025');
  assert.equal(layerDate(meta(SA, 'provinces'), tt, fmtDate), 'refNoDate');
  assert.deepEqual(layerDates(meta(SA, 'police'), '2026-12-06', tt, fmtDate), ['refUpdated 1 Mar 2022', 'refLatest 18 Nov 2021', 'refCopied 6 Dec 2026']);
  assert.deepEqual(layerDates(meta(KZN, 'hospitals'), cat.kzn.built, tt, fmtDate), ['refNoDate', 'refCopied 6 Dec 2026']);
});

test('sa: counts match the eight provinces’ source files, plus KwaZulu-Natal from the national services', () => {
  const c = cat.sa;
  const n = Object.fromEntries(c.layers.map((l) => [l.id, l.count]));
  const add = c.kzn_fill.added;
  // 64 481 features in the province files; the KZN fill read 2 431, of which 12 were already there.
  assert.equal(c.source_features, 64481 + 2431);
  assert.deepEqual(add, { 'mts-lines': 53, 'hv-lines': 235, 'mts-substations': 24, gcca: 24, reea: 49, 'post-offices': 238, sassa: 355, 'dams-50k': 1441 });
  assert.deepEqual(c.kzn_fill.already_in_province_files, { 'mts-lines': 3, 'hv-lines': 8, 'dams-50k': 1 });
  assert.deepEqual(
    [n.provinces, n.districts, n['local-municipalities'], n.wards, n['education-districts'], n.schools, n['dams-50k'] - add['dams-50k'], n.health, n.police, n['post-offices'] - add['post-offices'], n.sassa - add.sassa],
    [8, 41, 169, 3564, 74, 19125, 17471, 3545, 972, 1264, 1385],
  );
  // 518 source features less 120 islands.
  assert.equal(n.dams, 398);
  assert.equal(c.islands_dropped, 120);
  assert.deepEqual(Object.keys(c.parts).sort(), ['ec', 'fs', 'gt', 'kzn', 'lp', 'mp', 'nc', 'nw', 'wc']);
  for (const l of c.layers) for (const p of l.parts || []) assert.ok(p.id in c.parts, `${l.id}/${p.id}`);
  // Only the layers from national services reach into KZN.
  assert.deepEqual(c.layers.filter((l) => l.covers_kzn).map((l) => l.id).sort(), Object.keys(add).sort());
  for (const l of c.layers) for (const p of l.parts || []) assert.ok(p.id !== 'kzn' || l.covers_kzn, `${l.id} has a KZN part`);
});

test('sa: features are in or near their province', () => {
  const provinces = Object.fromEntries(meta(SA, 'provinces').parts.map((p) => [p.id, p.bbox]));
  provinces.kzn = KZN_BOX;
  const pad = 0.5; // about 50 km
  const padded = (b) => [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
  for (const l of cat.sa.layers) {
    if (l.kind === 'point') {
      for (const [p, fs] of pointFiles(SA, l)) {
        const boxes = p ? [provinces[p.id]] : Object.values(provinces);
        for (const f of fs) {
          const [x, y] = f.geometry.coordinates;
          assert.ok(boxes.some((b) => x >= b[0] - pad && y >= b[1] - pad && x <= b[2] + pad && y <= b[3] + pad), `${l.id}: ${f.properties.name}`);
        }
      }
      continue;
    }
    // A line or area reaches into a province (the Cradle of Humankind spans three), and each
    // part's overview into its own.
    for (const f of featuresOf(SA, l)) assert.ok(Object.values(provinces).some((b) => boxesMeet(bbox(f.geometry), padded(b))), `${l.id}: ${f.properties.name}`);
    const overview = levelsOf(SA, l).find((lv) => lv.parts);
    for (const p of overview?.parts || []) if (p.id !== 'all') assert.ok(boxesMeet(p.bbox, padded(provinces[p.id])), `${l.id}/${p.id}`);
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
  // 40 735 in the theme files, less their 1 811 airfields and 236 Natural Earth regions, plus 2 105
  // airfields from OurAirports, 209 regions and 1 492 districts from COD-AB and 3 087 OSM power lines.
  assert.equal(c.source_features, 45581);
  assert.deepEqual(
    [n.states, n.regions, n.districts, n.towns, n['main-roads'], n.railway, n.stations, n.airfields, n.ports, n['power-stations'], n.dams, n['mts-lines'], n['power-lines'], n.mines, n['health-moz']],
    [16, 209, 1492, 470, 3296, 192, 1093, 2105, 67, 226, 859, 405, 3087, 1172, 1212],
  );
  // 8 623 + 5 952 + 9 106 + 5 999 from four files, less one point 1 565 km from any member state.
  assert.equal(n.health, 29679);
  assert.deepEqual(c.dropped_outside.map((d) => [d.layer, d.name]), [['health', 'Nkangani Postes de Santé']]);
});

test('sadc: airfields include Namibia and health facilities sit under the country their source gives', () => {
  const c = cat.sadc;
  assert.deepEqual(c.replaced.airfields, { source: 'Airports and airfields (OurAirports)', date: 'OurAirports, 12 Dec 2026', theme_file_features: 1811, features: 2105 });
  const parts = (id) => Object.fromEntries(meta(SADC, id).parts.map((p) => [p.id, p.count]));
  const air = parts('airfields');
  assert.equal(air.nam, 294);
  assert.equal(air.other, undefined, 'every airfield has a member state');
  assert.ok(featuresOf(SADC, meta(SADC, 'airfields')).some((f) => f.properties.ICAO === 'FYWH' && f.properties.Country === 'Namibia'), 'Hosea Kutako International');
  // Mozambique's facilities are the OpenStreetMap layer and South Africa's are in the national set.
  assert.deepEqual(c.countries_corrected, { health: 78 });
  const health = parts('health');
  assert.equal(health.moz, undefined);
  assert.equal(health.zaf, undefined);
  const lomahasha = featuresOf(SADC, meta(SADC, 'health')).filter((f) => f.properties.name === 'Lomahasha Clinic');
  assert.ok(lomahasha.length && lomahasha.every((f) => f.properties.Country === 'Eswatini'));
});

test('sadc: regions and districts are the current COD-AB boundaries, with p-codes', () => {
  const regions = meta(SADC, 'regions');
  const districts = meta(SADC, 'districts');
  assert.equal(regions.credit, 'OCHA COD-AB via HDX (CC BY-IGO)');
  assert.equal(districts.credit, 'OCHA COD-AB via HDX (CC BY-IGO)');
  const count = (m) => Object.fromEntries(m.parts.map((p) => [p.id, p.count]));
  assert.equal(count(regions).cod, 26, 'DR Congo has had 26 provinces since 2015');
  assert.equal(count(regions).mwi, 3, 'Malawi: three regions; its districts are level 2');
  assert.equal(count(districts).zaf, undefined, "South Africa's districts are in the national and KZN sets");
  assert.match(districts.note, /South Africa/);
  for (const f of featuresOf(SADC, regions).slice(0, 200)) {
    assert.match(f.properties['P-code'], /^[A-Z]{3}\.\d{3}$/);
    assert.ok(f.properties['Boundary source']);
  }
  const kitwe = featuresOf(SADC, districts).find((f) => f.properties.name === 'Kitwe');
  assert.deepEqual([kitwe.properties['Region / province'], kitwe.properties.Country], ['Copperbelt', 'Zambia']);
});

test('sadc: power lines outside South Africa come from OpenStreetMap, styled by voltage', () => {
  const m = meta(SADC, 'power-lines');
  assert.equal(m.osm, true);
  assert.equal(m.parts.find((p) => p.id === 'zaf'), undefined, 'Eskom lines cover South Africa');
  const codes = new Set(m.classes.map((c) => c.code));
  const feats = featuresOf(SADC, m);
  for (const f of feats) assert.ok(codes.has(f.properties['Voltage (kV)']), f.properties['Voltage (kV)']);
  const caprivi = feats.find((f) => f.properties.name === 'HVDC Caprivi Link Interconnector');
  assert.deepEqual([caprivi.properties.Voltage, caprivi.properties.Current, caprivi.properties.Country], ['350 kV', 'DC', 'Namibia']);
  assert.ok(feats.every((f) => !/^0 /.test(f.properties.Voltage || '')), 'no line reads 0 kV');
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
  assert.deepEqual(partsFor(meta(SA, 'ports'), capeTown, 12), [null]);
  // Tiled: below the minimum zoom nothing, then the medium cells, then full detail in smaller cells.
  const wards = levelsOf(SA, meta(SA, 'wards'));
  assert.equal(meta(SA, 'wards').min_zoom, 9);
  assert.equal(levelFor(wards, 8), null);
  assert.equal(levelFor(wards, 9).id, 'b');
  assert.equal(levelFor(wards, 11).id, 'b');
  assert.equal(levelFor(wards, 12).id, 'c');
  assert.equal(levelFor(wards, 18).id, 'c');
  const atC = levelFiles(levelFor(wards, 14), capeTown);
  assert.ok(atC.length >= 1 && atC.length <= 4, `${atC.length} cells`);
  for (const f of atC) assert.match(f.path, /^c\/-?\d+_-?\d+\.json$/);
  // The overview of a split layer is one file per province.
  const provinces = levelsOf(SA, meta(SA, 'provinces'));
  assert.deepEqual(levelFiles(levelFor(provinces, 6), capeTown).map((f) => f.path), ['a/wc.json']);
  assert.deepEqual(padView([18, -34, 19, -33], 0.25), [17.75, -34.25, 19.25, -32.75]);
  assert.equal(boxesMeet([0, 0, 1, 1], [1, 1, 2, 2]), true);
  assert.equal(boxesMeet([0, 0, 1, 1], [1.1, 0, 2, 1]), false);
});

test('the property card finds the Johannesburg municipality, ward and nearest main road', () => {
  const load = (id) => ({ meta: meta(SA, id), features: near(SA, meta(SA, id), 28.0473, -26.2041) });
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

test('each national and SADC layer credits its source in the footer, and OpenStreetMap layers on the map', () => {
  assert.match(attributionFor(meta(SA, 'main-roads'), SA), /openstreetmap\.org\/copyright/);
  assert.deepEqual(creditFor(meta(SA, 'main-roads'), SA), []);
  assert.equal(attributionFor(meta(SA, 'schools'), SA), undefined);
  assert.match(creditFor(meta(SA, 'schools'), SA)[0], /Department of Basic Education/);
  assert.match(creditFor(meta(SADC, 'towns'), SADC)[0], /Natural Earth/);
  assert.match(creditFor(meta(SADC, 'power-stations'), SADC)[0], /CC BY 4\.0/);
  // Layers from one source give the same entry, so the footer names it once.
  const mdb = cat.sa.layers.filter((l) => /^Municipal Demarcation Board$/.test(l.credit)).map((l) => creditFor(l, SA)[0]);
  assert.ok(mdb.length >= 1 && mdb.every((c) => c === 'Municipal Demarcation Board'), mdb.join());
  for (const set of [SA, SADC]) {
    for (const l of cat[set.id].layers) assert.equal(l.osm, /OpenStreetMap/.test(l.credit), l.id);
  }
});

for (const set of REF_SETS) {
  test(`${set.id}: every tiled level's files are there, at the sizes listed, and full detail holds every feature`, () => {
    for (const l of cat[set.id].layers.filter((x) => x.kind !== 'point')) {
      const levels = levelsOf(set, l);
      assert.deepEqual(levels.map((lv) => lv.zoom), [...levels.map((lv) => lv.zoom)].sort((a, b) => a - b), l.id);
      assert.equal(levels[0].zoom, l.min_zoom || 0, l.id);
      assert.equal(levels.at(-1).zoom, 12, l.id);
      assert.deepEqual(l.levels.map((lv) => lv.id), levels.map((lv) => lv.id), l.id);
      for (const lv of levels) {
        const files = lv.parts ? lv.parts.map((p) => [`${lv.id}/${p.id}.json`, p.bytes]) : lv.cells.map(([x, y, n]) => [`${lv.id}/${x}_${y}.json`, n]);
        for (const [path, n] of files) assert.equal(Buffer.byteLength(text(fileUrl(set, l, { path }))), n, `${l.id}/${path}`);
      }
      const ids = new Set(levels.at(-1).cells.flatMap(([x, y]) => read(fileUrl(set, l, { path: `c/${x}_${y}.json` })).features.map((f) => f.id)));
      assert.equal(ids.size, l.count, l.id);
    }
  });
}

test('cells hold only what lies in them, and drawing levels keep only the style', () => {
  for (const [set, id] of [[SA, 'wards'], [KZN, 'roads'], [SADC, 'railway']]) {
    const l = meta(set, id);
    for (const lv of levelsOf(set, l).filter((x) => x.cells)) {
      for (const [x, y] of lv.cells.slice(0, 40)) {
        const g = lv.grid;
        const fc = read(fileUrl(set, l, { path: `${lv.id}/${x}_${y}.json` }));
        for (const f of decodeFile(fc)) {
          const [w, s, e, n] = bbox(f.geometry);
          const tol = 1.5 / fc.scale;
          assert.ok(w >= x * g - tol && s >= y * g - tol && e <= (x + 1) * g + tol && n <= (y + 1) * g + tol, `${id} ${lv.id} ${x}_${y}`);
          if (lv.id !== 'c') assert.deepEqual(Object.keys(f.properties), l.classed ? [l.classed] : [], `${id} ${lv.id}`);
        }
      }
    }
  }
});

test('tiled coordinates decode from steps, and cut edges are left out of outlines', () => {
  assert.deepEqual(decodeGeometry({ type: 'LineString', coordinates: [2800000, -2600000, 2, -1, -1, 0] }, 1e5).coordinates,
    [[28, -26], [28.00002, -26.00001], [28.00001, -26.00001]]);
  const cut = { type: 'Polygon', coordinates: [[[0.25, 0.1], [0.5, 0.1], [0.5, 0.4], [0.3, 0.4], [0.25, 0.1]]] };
  // The side on x = 0.5 is the cell's; the rest is the area's own boundary.
  assert.deepEqual(outlineOf(cut, [0.25, 0, 0.5, 0.5]).coordinates, [[[0.25, 0.1], [0.5, 0.1]], [[0.5, 0.4], [0.3, 0.4], [0.25, 0.1]]]);
  assert.deepEqual(outlineOf(cut, null).coordinates, [cut.coordinates[0]]);
  const whole = wholeFeatures([
    { id: 3, properties: { name: 'W' }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } },
    { id: 3, properties: { name: 'W' }, geometry: { type: 'Polygon', coordinates: [[[1, 0], [2, 0], [2, 1], [1, 0]]] } },
  ]);
  assert.equal(whole.length, 1);
  assert.equal(whole[0].geometry.type, 'MultiPolygon');
  assert.equal(whole[0].geometry.coordinates.length, 2);
});

test('the catalogues carry a version for the data URLs, and the tiler lists what it dropped', () => {
  for (const set of REF_SETS) assert.match(cat[set.id].version, /^[0-9a-f]{12}$/, set.id);
  assert.deepEqual(cat.kzn.degenerate_dropped.map((d) => [d.layer, d.name, d.reason]), [['land-reform', 'Parcel REM/1331', 'area without size']]);
  assert.deepEqual(cat.sa.degenerate_dropped, []);
  assert.deepEqual(cat.sadc.degenerate_dropped, []);
});
