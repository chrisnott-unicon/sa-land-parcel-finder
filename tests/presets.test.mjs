import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PRESETS, NEAR, NEAR_ABROAD, UTILITY, lineName, DEFAULT_CSG, SA_WITH_KZN, presetById, regionOfView, viewRegion, presetRefs, presetLayerIds, nearSources, distM, padBox,
  partsNear, nearestOf, inService, muniCode, fmtDistance, reportText, NEAR_KM,
} from '../js/presets.js';
import { LAYER_GROUPS } from '../js/config.js';
import { refSet, indexUrl, partUrl, levelsUrl, fileUrl, levelFiles, decodeFile, prepareLayer, featuresAt } from '../js/refs-data.js';
import { geodesicDistance, fmtNum } from '../js/geo.js';
import { t } from '../js/i18n.js';

const text = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const json = (f) => JSON.parse(text(f));
const cat = Object.fromEntries(['kzn', 'sa', 'sadc'].map((id) => [id, json(indexUrl(refSet(id)))]));
const meta = (set, id) => cat[set].layers.find((l) => l.id === id);

// Erf 648 Hilton, the help example, and points either side of the KZN border.
const HILTON = [-29.555, 30.305];
const HARRISMITH = [-28.2725, 29.1295];
const CAPE_TOWN = [-33.9249, 18.4241];
const PRETORIA = [-25.7479, 28.2293];

test('every layer a task names is in its set’s catalogue', () => {
  for (const [set, id] of presetLayerIds()) assert.ok(meta(set, id), `${set}/${id} is not in data/${set}/index.json`);
});

test('facilities come from point layers, and the tasks’ CSG layers exist', () => {
  for (const src of Object.values(NEAR)) for (const set of ['kzn', 'sa']) for (const id of src[set]) assert.equal(meta(set, id).kind, 'point', `${set}/${id}`);
  for (const { ids } of Object.values(NEAR_ABROAD)) for (const id of ids) assert.equal(meta('sadc', id).kind, 'point', `sadc/${id}`);
  const csg = new Set(LAYER_GROUPS.flatMap((g) => g.layers.map((l) => l.id)));
  for (const p of PRESETS) for (const id of p.csg) assert.ok(csg.has(id), `${p.id}: CSG layer ${id}`);
  assert.deepEqual(PRESETS.find((p) => p.id === 'buy').csg, DEFAULT_CSG);
});

test('every task, row and gap has wording', () => {
  const missingKey = (k) => t(k) === k;
  for (const p of PRESETS) {
    assert.ok(!missingKey(`preset_${p.id}`) && !missingKey(`presetHint_${p.id}`), p.id);
    for (const m of p.missing) assert.ok(!missingKey(`miss_${m}`), `miss_${m}`);
    for (const r of p.rows) if (r.startsWith('near:')) assert.ok(NEAR[r.slice(5)] && !missingKey(`repNear_${r.slice(5)}`), r);
    // Every task has a report for the other SADC states, from SADC layers only.
    assert.ok(p.abroad, `${p.id}: abroad`);
    assert.equal(p.abroad.rows[0], 'place', p.id);
    for (const m of p.abroad.missing) assert.ok(!missingKey(`miss_${m}`), `miss_${m}`);
    for (const r of p.abroad.rows) if (r.startsWith('near:')) assert.ok(NEAR_ABROAD[r.slice(5)] && !missingKey(`repNear_${r.slice(5)}`), r);
    for (const r of p.abroad.rows) assert.ok(!['municipality', 'audit', 'ward', 'servitudes', 'water', 'landreform'].includes(r), `${p.id}: ${r} is South African`);
  }
  assert.equal(presetById('buy').id, 'buy');
  assert.equal(presetById('nope'), null);
});

test('the view picks the KZN set, the national set or both', () => {
  const view = ([lat, lon], d = 0.05) => [lon - d, lat - d, lon + d, lat + d];
  assert.equal(regionOfView(view(HILTON)), 'kzn');
  assert.equal(regionOfView(view(CAPE_TOWN)), 'sa');
  assert.equal(regionOfView(view(HARRISMITH)), 'both');
  assert.equal(regionOfView([16, -35, 33, -22]), 'both');
  // A national or provincial view loads no facility layers yet.
  assert.equal(viewRegion([16, -35, 33, -22]), null);
  assert.equal(viewRegion(view(HILTON, 0.3)), 'kzn');
  assert.deepEqual(presetRefs(presetById('buy'), null), { kzn: [], sa: [], sadc: [] });
  assert.deepEqual(presetRefs(presetById('build'), null).sadc, ['mts-lines', 'power-lines']);
  const buy = presetById('buy');
  assert.deepEqual(presetRefs(buy, 'kzn').sa, []);
  // National layers that cover KZN stay on inside it.
  assert.deepEqual(presetRefs(presetById('build'), 'kzn').sa, ['hv-lines', 'mts-substations']);
  assert.deepEqual(presetRefs(presetById('community'), 'kzn').sa, ['sassa', 'post-offices']);
  assert.deepEqual(presetRefs(presetById('farm'), 'kzn').sa, ['dams-50k']);
  assert.deepEqual(presetRefs(buy, 'sa').kzn, []);
  assert.deepEqual(presetRefs(buy, 'both').kzn, buy.refs.kzn);
});

test('the national layers marked as covering KZN are the ones the catalogue says reach it', () => {
  assert.deepEqual([...SA_WITH_KZN].sort(), cat.sa.layers.filter((l) => l.covers_kzn).map((l) => l.id).sort());
});

test('facility sources follow the province, and cross the KZN border only where both sides have data', () => {
  assert.deepEqual(nearSources('school', true, ...HILTON), [['kzn', 'schools']]);
  assert.deepEqual(nearSources('ecd', true, ...HILTON), [['kzn', 'ecd']]);
  assert.deepEqual(nearSources('sassa', true, ...HILTON), [['sa', 'sassa']]);
  assert.deepEqual(nearSources('post', true, ...HILTON), [['sa', 'post-offices']]);
  assert.deepEqual(nearSources('substation', true, ...HILTON), [['sa', 'mts-substations']]);
  assert.equal(nearSources('packhouse', false, ...CAPE_TOWN), 'none');
  assert.deepEqual(nearSources('school', false, ...HARRISMITH), [['kzn', 'schools'], ['sa', 'schools']]);
  assert.equal(nearSources('ecd', false, ...HARRISMITH), 'none');
  assert.deepEqual(nearSources('sassa', false, ...HARRISMITH), [['sa', 'sassa']]);
  assert.deepEqual(nearSources('school', false, ...CAPE_TOWN), [['sa', 'schools']]);
  // Kokstad lies in KZN but near the Eastern Cape, so both are searched.
  assert.deepEqual(nearSources('health', true, -30.547, 29.424), [['kzn', 'clinics'], ['kzn', 'hospitals'], ['sa', 'health']]);
  assert.equal(nearSources('unknown', true, ...HILTON), 'none');
});

test('distances agree with the ellipsoid to within half a percent', () => {
  for (const [a, b] of [[HILTON, PRETORIA], [HILTON, CAPE_TOWN], [HILTON, [-29.6, 30.38]]]) {
    const g = geodesicDistance(a[0], a[1], b[0], b[1]);
    assert.ok(Math.abs(distM(a[0], a[1], b[0], b[1]) - g) / g < 0.005, `${a} → ${b}`);
  }
  assert.equal(distM(...HILTON, ...HILTON), 0);
  const [w, s, e, n] = padBox(...HILTON, 10);
  assert.ok(Math.abs(distM(HILTON[0], HILTON[1], n, HILTON[1]) - 10000) < 50);
  assert.ok(Math.abs(distM(HILTON[0], HILTON[1], HILTON[0], e) - 10000) < 50);
  assert.ok(w < HILTON[1] && s < HILTON[0]);
});

test('the nearest point skips facilities that are not open, and parts are read only near the point', () => {
  const pt = (lon, lat, Status) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { name: `${lon}`, Status } });
  const fs = [pt(30.31, -29.555, 'PENDING OPEN'), pt(30.33, -29.555, 'OPEN'), pt(30.40, -29.555, 'Opened')];
  assert.equal(nearestOf(fs, ...HILTON).feature.properties.name, '30.33');
  assert.equal(nearestOf(fs, ...HILTON, () => true).feature.properties.name, '30.31');
  assert.equal(nearestOf([], ...HILTON), null);
  assert.ok(inService({ Status: 'Operational' }) && inService({}) && !inService({ Status: 'Closed' }));
  const schools = meta('sa', 'schools');
  assert.deepEqual(partsNear(schools, ...HILTON, NEAR_KM), []);
  assert.ok(partsNear(schools, ...PRETORIA, NEAR_KM).some((p) => p.id === 'gt'));
  assert.deepEqual(partsNear(meta('kzn', 'schools'), ...HILTON, NEAR_KM), [null]);
});

test('Erf 648 Hilton: the nearest school is close, and the KZN ward set holds the spot', () => {
  const kzn = refSet('kzn');
  const schools = json(partUrl(kzn, meta('kzn', 'schools'))).features;
  const best = nearestOf(schools, ...HILTON);
  assert.ok(best.distance < 3000, `${best.feature.properties.name} at ${best.distance} m`);
  const wards = meta('kzn', 'wards');
  const full = json(levelsUrl(kzn, wards)).levels.at(-1);
  const [lat, lon] = HILTON;
  const d = 0.003;
  const features = prepareLayer({ features: levelFiles(full, [lon - d, lat - d, lon + d, lat + d]).flatMap((f) => decodeFile(json(fileUrl(kzn, wards, f)))) });
  const hit = featuresAt(lon, lat, [{ meta: wards, features }]);
  assert.equal(hit.length >= 1, true);
  assert.equal(muniCode(hit[0].feature.properties.Municipality), 'KZN222');
});

test('municipality codes, distances and the plain-text report', () => {
  assert.equal(muniCode('uMngeni Local Municipality (KZN222)'), 'KZN222');
  assert.equal(muniCode('eThekwini Metropolitan Municipality (ETH)'), 'ETH');
  assert.equal(muniCode('Richtersveld Local Municipality (NC061)'), 'NC061');
  assert.equal(muniCode('no code'), null);
  assert.equal(fmtDistance(342, fmtNum), '340 m');
  assert.equal(fmtDistance(2449, fmtNum), '2,4 km');
  assert.equal(fmtDistance(23456, fmtNum), '23 km');
  // Rounded before the unit is chosen.
  assert.equal(fmtDistance(999.6, fmtNum), '1,0 km');
  assert.equal(fmtDistance(9960, fmtNum), '10 km');
  assert.equal(fmtDistance(994, fmtNum), '990 m');
  const out = reportText({
    title: 'Site report: Build', subject: 'Erf 648 Hilton', date: 'Prepared 11 Dec 2026',
    rows: [{ label: 'Servitudes', value: '2 in the CSG data' }, { label: 'Power lines', value: 'None' }],
    missingTitle: 'Not in Bheka', missing: ['Zoning: the municipality'], notes: ['Straight-line distances.'],
  });
  assert.equal(out, 'Site report: Build\nErf 648 Hilton\nPrepared 11 Dec 2026\n\nServitudes: 2 in the CSG data\nPower lines: None\n\nNot in Bheka\n- Zoning: the municipality\n\nStraight-line distances.');
});

test('outside South Africa: a utility for every other SADC state, and South African bodies stay out of the gaps', () => {
  const others = [...new Set(json('data/sadc/towns.json').features.map((f) => f.properties.Country))].filter((c) => c !== 'South Africa').sort();
  assert.equal(others.length, 15);
  assert.deepEqual(Object.keys(UTILITY).sort(), others);
  const sa = /Eskom|SAHRA|Deeds Office|CIDB|CSD|municipalit|Department of Water and Sanitation|Agricultural Research Council|Restitution/i;
  for (const p of PRESETS) for (const m of p.abroad.missing) {
    const s = t(`miss_${m}`, { country: 'Zambia', utility: UTILITY.Zambia });
    assert.ok(!sa.test(s), `miss_${m}: ${s}`);
    assert.ok(!/[{}]/.test(s), `miss_${m} leaves a placeholder`);
  }
  assert.match(t('miss_xElectricity', { utility: UTILITY.Zambia }), /ZESCO/);
});

test('outside South Africa a pharmacy, dentist or optician is not the nearest clinic', () => {
  const { ok } = NEAR_ABROAD.health;
  assert.equal(ok({ Amenity: 'pharmacy' }), false);
  assert.equal(ok({ Amenity: 'dentist', Healthcare: 'dentist' }), false);
  assert.equal(ok({ Healthcare: 'optometrist' }), false);
  assert.equal(ok({ Healthcare: 'yes' }), false);
  assert.equal(ok({ Amenity: 'clinic' }), true);
  assert.equal(ok({ Amenity: 'doctors', Healthcare: 'yes' }), true);
  assert.equal(ok({ Healthcare: 'hospital' }), true);
  // Maina et al.'s public facilities carry a type, not OpenStreetMap tags.
  assert.equal(ok({ name: 'Alto Zaza Health Post', Type: 'Posto de Saúde' }), true);
  assert.equal(ok({ Status: 'Closed' }), false);
});

test('a power line is named by its name, else its voltage', () => {
  assert.equal(lineName({ name: '220kV Maluku - Bandundu', 'Voltage (kV)': '220' }), '220kV Maluku - Bandundu');
  assert.equal(lineName({ Voltage: '132 kV' }), '132 kV');
  assert.equal(lineName({ 'Voltage (kV)': '330' }), '330 kV');
  assert.equal(lineName({ 'Voltage (kV)': 'unknown' }), '–');
});
