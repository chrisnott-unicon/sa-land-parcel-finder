import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normaliseEtype, fmtRand, fmtRandShort, fmtIsoDate, auditClass, METRICS, shade, legendRows, NO_DATA,
  pointInGeometry, indexMunicipalities, prepareAwards, emptyFilter, filterAwards, isFiltered, summarise,
  awardsToCSV, groupRestricted, awardRadius,
} from '../js/procurement-data.js';

const plain = (s) => s.replace(/ /g, ' ');
const load = (f) => JSON.parse(readFileSync(new URL(`../data/procurement/${f}`, import.meta.url), 'utf8'));

test('enterprise types from eTenders free text', () => {
  const cases = {
    EME: 'EME', 'EME 1': 'EME', 'Exempted enterprise': 'EME', 'EXEMPT MICRO ENTERPRISE ': 'EME', GE: 'GEN', SMME: 'OTHER', 'NDC General Building Construction  Services ': 'OTHER',
    QSE: 'QSE', 'QSE 1': 'QSE', QSE1: 'QSE', 'Qualifying small Enterprise': 'QSE', 'Qualifying Small Enterprise (QSE)': 'QSE',
    GEN: 'GEN', 'Generic ': 'GEN', 'Generic Enterprice': 'GEN', LME: 'GEN',
    SANAS: 'OTHER', 'Close Corporation': 'OTHER', 'Emerging Enterprise': 'EME', F6: 'OTHER', 'Semilson Group': 'OTHER',
  };
  for (const [raw, want] of Object.entries(cases)) assert.equal(normaliseEtype(raw), want, raw);
  assert.equal(normaliseEtype(null), 'OTHER');
});

test('money and dates in South African format', () => {
  assert.equal(plain(fmtRand(1234567.89)), 'R 1 234 567,89');
  assert.equal(plain(fmtRand(273447392440.92)), 'R 273 447 392 440,92');
  assert.equal(fmtRand(null), '–');
  assert.deepEqual([57000, 4.6e6, 1e7, 25.6e6, 1e9, 2.6e9, 12.06e9].map((v) => plain(fmtRandShort(v))),
    ['R 57 000', 'R 4,6 m', 'R 10 m', 'R 26 m', 'R 1 bn', 'R 2,6 bn', 'R 12 bn']);
  assert.equal(fmtIsoDate('2026-11-24'), '24 Nov 2026');
  assert.equal(fmtIsoDate('2023-12-01'), '1 Dec 2023');
  assert.equal(fmtIsoDate(''), '–');
});

test('audit outcome classes', () => {
  assert.equal(auditClass('Unqualified - No findings'), 'clean');
  assert.equal(auditClass('Unqualified - Emphasis of Matter items'), 'findings');
  assert.equal(auditClass('Qualified'), 'qualified');
  assert.equal(auditClass('Adverse opinion'), 'adverse');
  assert.equal(auditClass('Disclaimer of opinion'), 'adverse');
  assert.equal(auditClass('Outstanding'), 'outstanding');
  assert.equal(auditClass(null), null);
});

test('choropleth classes and legend', () => {
  const own = METRICS.find((m) => m.id === 'ownValue');
  assert.equal(shade(own, { own_awards_count: 0, own_awards_value: 0 }), NO_DATA);
  assert.equal(shade(own, { own_awards_count: 1, own_awards_value: 72500 }), own.colors[0]);
  assert.equal(shade(own, { own_awards_count: 3, own_awards_value: 10e6 }), own.colors[1]);
  assert.equal(shade(own, { own_awards_count: 9, own_awards_value: 19.3e9 }), own.colors[3]);
  const rows = legendRows(own, (k) => k).map((r) => plain(r.label));
  assert.deepEqual(rows, ['< R 10 m', 'R 10 m – R 50 m', 'R 50 m – R 200 m', '≥ R 200 m', 'shadeNoneOnETenders']);
  const audit = METRICS.find((m) => m.id === 'audit');
  assert.equal(shade(audit, { audit_outcome: 'Qualified' }), audit.categories.find((c) => c.id === 'qualified').color);
  assert.equal(shade(audit, { audit_outcome: null }), NO_DATA);
  const irr = METRICS.find((m) => m.id === 'irregular');
  assert.equal(shade(irr, { irregular_expenditure: { '2023/24': 0 } }), irr.colors[0]); // a reported zero is a value
  assert.equal(shade(irr, { irregular_expenditure: {} }), NO_DATA);
});

test('award marker size grows with the square root of value', () => {
  assert.equal(awardRadius(0), 5);
  assert.equal(awardRadius(12e9), 24);
  assert.ok(Math.abs(awardRadius(3e9) - (5 + 19 * 0.5)) < 0.1);
});

test('point in polygon with holes and multipolygons', () => {
  const square = { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]] };
  assert.ok(pointInGeometry(1, 1, square));
  assert.ok(!pointInGeometry(5, 5, square)); // in the hole
  assert.ok(!pointInGeometry(11, 5, square));
  const multi = { type: 'MultiPolygon', coordinates: [square.coordinates, [[[20, 20], [22, 20], [22, 22], [20, 22], [20, 20]]]] };
  assert.ok(pointInGeometry(21, 21, multi));
});

const pt = (lon, lat, props) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: props });
const base = {
  tender_id: 1, tender_no: 'T1', description: 'Road, "phase 2"', category: 'Construction', client: 'Msunduzi Local Municipality', province: 'KwaZulu-Natal', town: 'Pietermaritzburg',
  award_date: '2025-01-10', award_value: 1000000, supplier: 'ACME CIVILS', enterprise_type: 'EME', csd_restricted: false, csd_restriction: null, value_check: false,
  client_municipality_code: 'KZN225', municipality_code: 'KZN225', municipality: 'Msunduzi', location_basis: 'x', location_precision: 'town',
};
const munisFC = { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[30, -30], [31, -30], [31, -29], [30, -29], [30, -30]]] }, properties: { code: 'KZN225', name: 'Msunduzi', province: 'Kwazulu-Natal' } }] };
const sample = () => {
  const munis = indexMunicipalities(munisFC);
  const fc = { features: [
    pt(30.4, -29.6, base),
    pt(30.4, -29.6, { ...base, award_date: '2025-03-01' }), // same tender, supplier and value: a repeat
    pt(30.5, -29.5, { ...base, tender_id: 2, supplier: 'BETA BUILD', enterprise_type: 'QSE 1', award_value: 5e9, value_check: true, award_date: '2027-10-29' }),
    pt(30.6, -29.4, { ...base, tender_id: 3, supplier: 'GAMMA', enterprise_type: null, award_value: 250000, csd_restricted: true, client: 'SANRAL' }),
  ] };
  return { munis, recs: prepareAwards(fc, munis, '2026-12-06') };
};

test('awards are prepared with clean provinces, repeats and future dates marked', () => {
  const { munis, recs } = sample();
  assert.equal(munis.get('KZN225').province, 'KwaZulu-Natal');
  assert.deepEqual(recs.map((r) => r.etype), ['EME', 'EME', 'QSE', 'OTHER']);
  assert.equal(recs[0].duplicateOf, null);
  assert.equal(recs[1].duplicateOf, '2025-01-10');
  assert.equal(recs[2].futureDate, true);
  assert.equal(recs[0].plottedProvince, 'KwaZulu-Natal');
});

test('filters', () => {
  const { recs } = sample();
  const f = emptyFilter();
  assert.equal(isFiltered(f), false);
  assert.equal(filterAwards(recs, f).length, 4);
  assert.equal(filterAwards(recs, { ...f, province: 'Gauteng' }).length, 0);
  assert.equal(filterAwards(recs, { ...f, province: 'KwaZulu-Natal', municipality: 'KZN225' }).length, 4);
  assert.equal(filterAwards(recs, { ...f, client: 'sanral' }).length, 1);
  assert.equal(filterAwards(recs, { ...f, supplier: 'beta' }).length, 1);
  assert.equal(filterAwards(recs, { ...f, minValue: 1e6 }).length, 3);
  assert.equal(filterAwards(recs, { ...f, maxValue: 1e6 }).length, 1);
  assert.equal(filterAwards(recs, { ...f, from: '2025-02-01', to: '2026-12-31' }).length, 1);
  assert.equal(filterAwards(recs, { ...f, etypes: new Set(['QSE']) }).length, 1);
  assert.equal(filterAwards(recs, { ...f, restrictedOnly: true }).length, 1);
  assert.equal(isFiltered({ ...f, restrictedOnly: true }), true);
});

test('summary totals reconcile', () => {
  const { recs } = sample();
  const s = summarise(recs);
  assert.equal(s.count, 4);
  // The flagged R 5 bn line is counted, but its value stays out of the totals.
  assert.equal(s.value, 1e6 + 1e6 + 250000);
  assert.equal(s.duplicates, 1);
  assert.equal(s.duplicateValue, 1e6);
  assert.equal(s.flagged, 1);
  assert.equal(s.flaggedValue, 5e9);
  assert.equal(s.restricted, 1);
  assert.equal(s.topSupplier.name, 'ACME CIVILS');
  assert.equal(s.suppliers, 2);
  assert.ok(Math.abs(s.emeShare - (100 * 2e6) / s.value) < 1e-9);
});

test('CSV export quotes text with commas and quotes', () => {
  const { recs } = sample();
  const csv = awardsToCSV(recs.slice(0, 1));
  const [head, row] = csv.trim().split('\r\n');
  assert.ok(head.startsWith('tender_no,description,'));
  assert.ok(row.startsWith('T1,"Road, ""phase 2""",Construction,'));
  assert.ok(row.includes(',1000000.00,'));
});

// ------------------------------------------------------------ the published data files

test('published data: counts and totals match the build record', () => {
  const meta = load('meta.json');
  const awards = load('awards.json');
  const munis = load('municipalities.json');
  const restricted = load('restricted.json');
  assert.equal(awards.features.length, meta.awards_placed);
  assert.equal(munis.features.length, meta.municipalities);
  assert.equal(restricted.features.length, meta.restricted_companies);
  assert.equal(restricted.features.filter((f) => f.geometry).length, meta.restricted_with_location);
  const cents = awards.features.reduce((s, f) => s + Math.round(f.properties.award_value * 100), 0);
  assert.equal(cents, Math.round(meta.awards_value_placed * 100));
  assert.equal(awards.features.filter((f) => f.properties.csd_restricted).length, meta.awards_to_restricted);
});

test('published data: every award sits in a known municipality inside South Africa', () => {
  const codes = new Set(load('municipalities.json').features.map((f) => f.properties.code));
  for (const f of load('awards.json').features) {
    const [lon, lat] = f.geometry.coordinates;
    assert.ok(codes.has(f.properties.municipality_code), f.properties.municipality_code);
    assert.ok(lat < -22 && lat > -35.2 && lon > 16 && lon < 33.2, `${lat},${lon}`);
  }
});

test('published data: no municipality carries a disestablished code or stale audit year', () => {
  const munis = load('municipalities.json').features.map((f) => f.properties);
  assert.equal(new Set(munis.map((m) => m.code)).size, munis.length);
  // Audits finish at different times, so allow one year behind the latest; an older year means a defunct code.
  const start = (m) => Number((m.audit_year || '0').slice(0, 4));
  const latest = Math.max(...munis.map(start));
  for (const m of munis) {
    assert.ok(!['MP322', 'FS164'].includes(m.code), m.code);
    assert.ok(start(m) >= latest - 1, `${m.code} ${m.name} ${m.audit_year}`);
  }
  assert.equal(munis.find((m) => m.code === 'NW392').province, 'North West');
});

test('published data: restricted register holds companies only (POPIA)', () => {
  const { groups, unplaced } = groupRestricted(load('restricted.json'));
  const all = [...groups.flatMap((g) => g.items), ...unplaced];
  assert.equal(all.length, load('meta.json').restricted_companies);
  for (const r of all) {
    assert.match(r.registration_no, /^\d{4}\/\d{6}\/\d{2}$/, r.supplier);
    assert.ok(!/\b\d{13}\b/.test(JSON.stringify(r)), `ID number in ${r.supplier}`);
  }
});

test('published data: the refresh date and log are well formed', () => {
  const meta = load('meta.json');
  const day = /^\d{4}-\d{2}-\d{2}$/;
  assert.match(meta.built, day);
  if (meta.updated) assert.match(meta.updated, day);
  const log = new URL('../data/update_log.csv', import.meta.url);
  let text = '';
  try { text = readFileSync(log, 'utf8'); } catch { return; }
  const [head, ...rows] = text.trim().split(/\r?\n/);
  assert.equal(head, 'date,job,tenders_fetched,added,removed,date_check,value_check,unplaced,awards_placed,awards_value_placed,restricted_companies');
  for (const r of rows) assert.match(r, /^\d{4}-\d{2}-\d{2},(daily|weekly|quarterly|backfill),/);
});

// ------------------------------------------------------------ data checks added with the procurement data fixes

test('published data: award dates after the build date are flagged as doubtful', () => {
  const { built } = load('meta.json');
  for (const f of load('awards.json').features) {
    const p = f.properties;
    if (p.award_date > built) assert.equal(p.date_check, true, `${p.tender_no} ${p.supplier} ${p.award_date}`);
  }
});

test('published data: restricted register rows are not run together', () => {
  for (const { properties: r } of load('restricted.json').features) {
    assert.ok(!/\d{4}-\d\d-\d\d/.test(r.restricted_by), `date in restricted_by: ${r.restricted_by}`);
    assert.ok(!/Generated on|Name of (Supplier|Person)/i.test(`${r.supplier} ${r.restricted_by} ${r.reason}`), r.supplier);
    // A name ending in " 20" or " 201" ends in a piece of another row's registration number;
    // "SURNAME, F" is a person's row run into a company's.
    assert.ok(!/\s(19|20)\d?$/.test(r.supplier), `stray number in ${r.supplier}`);
    assert.ok(!/\b[A-Z][A-Z'-]+, [A-Z]/.test(r.supplier), `person's name in row ${r.registration_no}`);
    assert.match(r.from, /^\d{4}-\d\d-\d\d$/);
    assert.match(r.to, /^\d{4}-\d\d-\d\d$/);
  }
});

test('published data: excluded award lines are recorded in meta', () => {
  const meta = load('meta.json');
  const rules = Object.values(meta.awards_excluded_by_rule);
  assert.equal(rules.reduce((s, r) => s + r.count, 0), meta.awards_excluded_not_construction);
  const cents = rules.reduce((s, r) => s + Math.round(r.value * 100), 0);
  assert.equal(cents, Math.round(meta.awards_value_excluded_not_construction * 100));
  const csv = readFileSync(new URL('../data/procurement/excluded_awards.csv', import.meta.url), 'utf8').trim().split(/\r?\n/);
  assert.equal(csv[0], 'tender_no,client,award_date,award_value,supplier,rule,description');
  assert.equal(csv.length - 1, meta.awards_excluded_not_construction);
});

test('published data: supplier names, enterprise types and municipality names are clean', () => {
  for (const { properties: p } of load('awards.json').features) {
    const open = (p.supplier.match(/\(/g) || []).length;
    assert.equal(open, (p.supplier.match(/\)/g) || []).length, p.supplier);
    if (p.enterprise_type !== null) assert.equal(p.enterprise_type, p.enterprise_type.trim());
  }
  const nw383 = load('municipalities.json').features.find((f) => f.properties.code === 'NW383');
  assert.equal(nw383.properties.name, 'Mahikeng');
});

test('published data: known capture errors in award values are flagged', () => {
  const awards = load('awards.json').features.map((f) => f.properties);
  for (const re of [/SIYAKHULA SECONDARY SCHOOL/, /SITE 3, IN DIMBAZA/]) {
    const big = awards.filter((p) => re.test(p.description) && p.award_value >= 1e9);
    assert.ok(big.length > 0, String(re));
    for (const p of big) assert.equal(p.value_check, true, `${p.tender_no} ${p.supplier}`);
  }
});
