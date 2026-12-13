import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  toLo, fromLo, toUtm, loZone, polygonArea, boundarySchedule, fmtNum, fmtArea, fmtLength, fmtDms, fmtAngle,
  parseAngle, geodesicDistance, vertexLabel, loDirection, gridBearing, fromUtm,
} from '../js/geo.js';
import { parseQuery, buildQueries, normaliseSgCode, sqlText, describeIntent, nameWords } from '../js/search.js';
import { describeParcel, provinceName, cleanFarmName, parseTag, splitSgCode, fmtDate, titleCase, degreeAreaStretch, areaCheck } from '../js/parcel.js';
import { toGeoJSON, toKML, toDXF, toCSV, ringsToGeoJSON, safeFileName } from '../js/export.js';

const erf648 = JSON.parse(fs.readFileSync(new URL('./fixtures/erf648.json', import.meta.url))).features[0];

// Trig beacons from the CSG Trig Beacons layer (702): published Lo31 and UTM values.
const TRIGS = [
  { name: 'BELFORT', lat: -29.5432581, lon: 30.36511512, y: 61536.9, x: 3269652.31, e: 244669.24, n: 6728927.43 },
  { name: 'EDENDALE', lat: -29.66544589, lon: 30.25424758, y: 72196.05, x: 3283260.75, e: 234242.52, n: 6715131.8 },
  { name: 'GLENLYN', lat: -29.55919653, lon: 30.44849014, y: 53447.16, x: 3271377.79, e: 252790.25, n: 6727341.02 },
];

test('Lo31 matches published trig beacon coordinates to 1 cm', () => {
  for (const t of TRIGS) {
    const lo = toLo(t.lat, t.lon, 31);
    assert.ok(Math.abs(lo.y - t.y) < 0.01, `${t.name} Y ${lo.y}`);
    assert.ok(Math.abs(lo.x - t.x) < 0.01, `${t.name} X ${lo.x}`);
  }
});

test('UTM 36S matches published trig beacon coordinates to 1 cm', () => {
  for (const t of TRIGS) {
    const u = toUtm(t.lat, t.lon);
    assert.equal(u.zone, 36);
    assert.ok(Math.abs(u.e - t.e) < 0.01 && Math.abs(u.n - t.n) < 0.01, t.name);
  }
});

test('Lo inverse round-trips to better than 1 mm', () => {
  for (const t of TRIGS) {
    const lo = toLo(t.lat, t.lon, 31);
    const p = fromLo(lo.y, lo.x, 31);
    assert.ok(Math.abs(p.lat - t.lat) < 1e-8 && Math.abs(p.lon - t.lon) < 1e-8);
  }
});

test('Lo zone selection', () => {
  assert.equal(loZone(30.3), 31);
  assert.equal(loZone(18.4), 19);
  assert.equal(loZone(28.2), 29);
  assert.equal(loZone(16.4), 17);
});

test('grid area of a CSG parcel matches its GEOM_AREA convention', () => {
  // Erf 648 Hilton has a known mismatch between its drawn boundary and its
  // recorded area; the grid area must still be a plain Lo shoelace area.
  const grid = polygonArea(erf648.geometry.rings, { grid: true });
  const ellipsoid = polygonArea(erf648.geometry.rings);
  assert.ok(Math.abs(grid - 3999.92) < 0.5, `grid ${grid}`);
  assert.ok(ellipsoid < grid && grid / ellipsoid < 1.0002);
});

test('boundary schedule closes and sums to the perimeter', () => {
  const s = boundarySchedule(erf648.geometry.rings[0]);
  assert.equal(s.lo, 31);
  assert.equal(s.vertices.length, 6);
  assert.equal(s.sides.at(-1).to, 'A');
  const total = s.sides.reduce((a, b) => a + b.length, 0);
  assert.ok(Math.abs(total - 249.84) < 0.05, `perimeter ${total}`);
});

test('Lo direction is measured from grid south, bearing from grid north', () => {
  const p = { y: 0, x: 0 };
  assert.equal(loDirection(p, { y: 0, x: -10 }), 180); // due north
  assert.equal(gridBearing(p, { y: 0, x: -10 }), 0);
  assert.equal(gridBearing(p, { y: -10, x: 0 }), 90); // east: Y decreases
  assert.equal(loDirection(p, { y: -10, x: 0 }), 270);
});

test('geodesic distance (Vincenty) against a known value', () => {
  // One minute of latitude at 30°S is about 1 847.7 m.
  const d = geodesicDistance(-30, 30, -30 - 1 / 60, 30);
  assert.ok(Math.abs(d - 1847.7) < 1, `${d}`);
});

test('South African number and angle formatting', () => {
  assert.equal(fmtNum(1234567.891, 2), '1 234 567,89');
  assert.equal(fmtNum(-5, 1), '−5,0');
  assert.equal(fmtArea(4614.15), '4 614,15 m²');
  assert.match(fmtArea(269767.18), /^26,9767 ha/);
  assert.equal(fmtDms(-29.5432581, 'N', 'S'), '29°32′35,73″S');
  assert.equal(fmtAngle(245.17222), '245°10′20″');
  assert.equal(fmtAngle(359.99999), '0°00′00″');
  assert.ok(Math.abs(parseAngle('29 32 35.73S') + 29.543258) < 1e-6);
  assert.equal(vertexLabel(27), 'B1');
});

test('search: SG codes and parcel keys', () => {
  assert.deepEqual(parseQuery('N0FT01400000064800000'), [{ kind: 'sg', code: 'N0FT01400000064800000' }]);
  assert.deepEqual(parseQuery('n0ft 0140 00000648 00000'), [{ kind: 'sg', code: 'N0FT01400000064800000' }]);
  assert.equal(normaliseSgCode('K222N0FT014000000648000000'), 'N0FT01400000064800000');
  assert.equal(normaliseSgCode('N0FT0140'), null);
});

test('search: coordinates', () => {
  const [a] = parseQuery('-29.555, 30.305');
  assert.equal(a.kind, 'point');
  assert.equal(a.lat, -29.555);
  assert.equal(a.lon, 30.305);
  const [b] = parseQuery('30.305 -29.555');
  assert.deepEqual([b.lat, b.lon], [-29.555, 30.305]);
  const [c] = parseQuery('29.555, 30.305');
  assert.equal(c.lat, -29.555);
  const [d] = parseQuery(`29°32'35.73"S 30°21'54.41"E`);
  assert.ok(Math.abs(d.lat + 29.5432583) < 1e-6 && Math.abs(d.lon - 30.3651139) < 1e-6);
  const [e] = parseQuery('Lo31 Y 61536.9 X 3269652.31');
  assert.ok(Math.abs(e.lat + 29.5432581) < 1e-7 && Math.abs(e.lon - 30.36511512) < 1e-7);
  const [f] = parseQuery('-29,555; 30,305');
  assert.deepEqual([f.lat, f.lon], [-29.555, 30.305]);
});

test('search: coordinates outside South Africa, with a height, or with a typographic minus', () => {
  // London is not read as text ("515 -012"): it is a place outside the country.
  assert.deepEqual(parseQuery('51.5, -0.12')[0], { kind: 'hint', key: 'hintOutsideSa', vars: { v: '51.5, -0.12' } });
  assert.equal(parseQuery(`51°30'N 0°7'W`)[0].key, 'hintOutsideSa');
  assert.equal(parseQuery('40.7128 -74.006')[0].key, 'hintOutsideSa');
  // A GPS height after the pair is left out, not taken for an erf number.
  for (const q of ['-29.5550, 30.3050, 1100', '-29.5550 30.3050 1100 m', '-29,555; 30,305; 1100']) {
    const [p] = parseQuery(q);
    assert.equal(p.kind, 'point', q);
    assert.deepEqual([p.lat, p.lon], [-29.555, 30.305], q);
  }
  assert.deepEqual((({ lat, lon }) => [lat, lon])(parseQuery('\u221229.555, 30.305')[0]), [-29.555, 30.305]);
  // The other SADC states are points too: Kitwe as typed, with the minus left off, and either way round.
  for (const q of ['-12.81, 28.21', '12.81, 28.21', '28.21 -12.81', `12°48'36"S 28°12'36"E`]) {
    const [p] = parseQuery(q);
    assert.equal(p.kind, 'point', q);
    assert.ok(Math.abs(p.lat + 12.81) < 1e-9 && Math.abs(p.lon - 28.21) < 1e-9, q);
  }
  // North of the equator in the DR Congo (Gbadolite) stays north; Kampala is outside the SADC states.
  // The boxes are coarse: Nairobi lies in Tanzania's, so it opens, and the card says it is outside them.
  assert.deepEqual((({ lat, lon }) => [lat, lon])(parseQuery('4.28, 21.01')[0]), [4.28, 21.01]);
  assert.equal(parseQuery('0.35, 32.58')[0].key, 'hintOutsideSa');
  assert.equal(parseQuery('-20.16, 57.50')[0].kind, 'point');
  // Whole numbers alone stay a parcel search.
  assert.notEqual(parseQuery('648 1100')[0].kind, 'point');
  assert.notEqual(parseQuery('29 30')[0].kind, 'point');
});

test('search: UTM as the site shows it and in shorter forms', () => {
  const here = toUtm(-29.5432581, 30.36511512);
  assert.equal(`${here.zone}${here.hemi}`, '36S');
  const forms = [
    `UTM 36S E ${fmtNum(here.e, 1)} · N ${fmtNum(here.n, 1)}`,
    `36S ${here.e.toFixed(1)} ${here.n.toFixed(1)}`,
    `utm 36J ${Math.round(here.n)} ${Math.round(here.e)}`,
    `UTM 36 S E ${here.e.toFixed(2)} N ${here.n.toFixed(2)}`,
  ];
  for (const q of forms) {
    const [p] = parseQuery(q);
    assert.equal(p.kind, 'point', q);
    assert.equal(p.source, 'utm', q);
    assert.ok(Math.abs(p.lat + 29.5432581) < 1e-5 && Math.abs(p.lon - 30.36511512) < 1e-5, q);
  }
  // Round trip at a zone's central meridian and edge.
  for (const [lat, lon] of [[-27, 21], [-33.9, 18.42], [-25.75, 28.19], [-22.3, 31.9]]) {
    const u = toUtm(lat, lon);
    const back = fromUtm(u.zone, u.hemi === 'S', u.e, u.n);
    assert.ok(Math.abs(back.lat - lat) < 1e-9 && Math.abs(back.lon - lon) < 1e-9, `${lat} ${lon}`);
  }
  assert.equal(parseQuery('UTM 31N 699000 5710000')[0].key, 'hintOutsideSa');
  assert.equal(parseQuery('UTM 36S')[0].key, 'hintUtmZone');
  assert.equal(parseQuery('UTM 30S 254123 6727456')[0].key, 'hintUtmZone');
  // Kitwe, Zambia, in zone 35 south.
  const kitwe = toUtm(-12.81, 28.21);
  const [k] = parseQuery(`UTM ${kitwe.zone}${kitwe.hemi} E ${kitwe.e.toFixed(1)} N ${kitwe.n.toFixed(1)}`);
  assert.equal(k.kind, 'point');
  assert.ok(Math.abs(k.lat + 12.81) < 1e-5 && Math.abs(k.lon - 28.21) < 1e-5);
  // Degrees with hemisphere letters are not taken for a UTM zone.
  assert.equal(parseQuery('29S 30E')[0].source, 'dms');
  assert.equal(parseQuery('648 Hilton')[0].kind, 'erf');
});

test('search: the name words that suggestions must carry', () => {
  assert.deepEqual(nameWords(parseQuery('648 Hilton')), ['HILTON']);
  assert.deepEqual(nameWords(parseQuery('farm Stocklands 878')), ['STOCKLANDS']);
  assert.deepEqual(nameWords(parseQuery('Erf 648')), []);
  assert.deepEqual(nameWords(parseQuery('878 FT')), []);
});

test('search: Lo coordinates in South African number format', () => {
  const near = (i, lat, lon, tol = 1e-6) => assert.ok(i.kind === 'point' && Math.abs(i.lat - lat) < tol && Math.abs(i.lon - lon) < tol, JSON.stringify(i));
  const ref = fromLo(61536.9, 3260657.31, 31);
  const [a] = parseQuery('Lo31 Y 61 536,9 X 3260657,31');
  near(a, ref.lat, ref.lon);
  assert.deepEqual(a.lo, { y: 61536.9, x: 3260657.31, cm: 31 });
  near(parseQuery('Lo31 Y 61\u00a0536,9 · X 3\u202f260\u202f657,31')[0], ref.lat, ref.lon);
  near(parseQuery('lo31 y=61536.9 x=3260657.31')[0], ref.lat, ref.lon);
  near(parseQuery('Lo31 61 536,9 3 260 657,31')[0], ref.lat, ref.lon);
  // The property panel's own text, copied without the zone, takes the zone of the map view.
  const [b] = parseQuery('Y 75 975,23 · X 3 265 120,57', { loZone: 31 });
  const refB = fromLo(75975.23, 3265120.57, 31);
  near(b, refB.lat, refB.lon);
  assert.equal(b.zoneAssumed, true);
  assert.deepEqual(parseQuery('Y 75 975,23 · X 3 265 120,57'), [{ kind: 'hint', key: 'hintLoZone' }]);
  // West of the central meridian Y is positive; east of it the panel shows a minus sign (U+2212).
  const [c] = parseQuery('Lo29 Y \u221212 345,6 X 3 300 000,0');
  const refC = fromLo(-12345.6, 3300000, 29);
  near(c, refC.lat, refC.lon);
  assert.ok(c.lon > 29);
  // Every point copied from the panel or the coordinate box searches back to itself.
  for (const [lat, lon] of [[-29.5432581, 30.3651151], [-25.7479, 28.2293], [-33.9249, 18.4241], [-22.95, 30.48]]) {
    const lo = toLo(lat, lon);
    near(parseQuery(`Y ${fmtNum(lo.y, 2)} · X ${fmtNum(lo.x, 2)}`, { loZone: lo.lo })[0], lat, lon, 1e-6);
    near(parseQuery(`Lo${lo.lo} Y ${lo.y.toFixed(2)} X ${lo.x.toFixed(2)}`)[0], lat, lon, 1e-6);
    near(parseQuery(`Lo${lo.lo} Y ${fmtNum(lo.y, 2)} · X ${fmtNum(lo.x, 2)}`, { loZone: lo.lo === 31 ? 19 : 31 })[0], lat, lon, 1e-6);
    near(parseQuery(`${fmtNum(lat, 5)}; ${fmtNum(lon, 5)}  ·  Lo${lo.lo} Y ${fmtNum(lo.y, 0)} X ${fmtNum(lo.x, 0)}`)[0], lat, lon, 1e-4);
  }
  // Even-numbered zones do not exist, and an erf search is not mistaken for a coordinate.
  assert.equal(parseQuery('Lo30 Y 61 536,9 X 3 260 657,31')[0].kind, 'hint');
  assert.equal(parseQuery('Erf 75 Howick')[0].kind, 'erf');
  assert.equal(parseQuery('-29,501583; 30,216478')[0].lat, -29.501583);
});

test('lengths stay in metres and areas switch to hectares at 1 ha', () => {
  const plain = (s) => s.replace(/[\u00a0\u202f]/g, ' ');
  assert.equal(plain(fmtLength(530.345)), '530,35 m');
  assert.equal(plain(fmtLength(1026.4)), '1 026,40 m');
  assert.equal(plain(fmtArea(9999.4)), '9 999,40 m²');
  assert.equal(plain(fmtArea(12345)), '1,2345 ha (12 345 m²)');
});

test('search: erven', () => {
  assert.deepEqual(parseQuery('Erf 648 Hilton'), [{ kind: 'erf', number: 648, portion: null, remainder: false, town: 'HILTON' }]);
  assert.deepEqual(parseQuery('RE/648 Hilton')[0], { kind: 'erf', number: 648, portion: null, remainder: true, town: 'HILTON' });
  assert.deepEqual(parseQuery('Portion 1 of Erf 648, Hilton')[0], { kind: 'erf', number: 648, portion: 1, remainder: false, town: 'HILTON' });
  assert.deepEqual(parseQuery('Erf 648'), [{ kind: 'hint', key: 'hintAddTownship' }]);
  const amb = parseQuery('648 Hilton');
  assert.deepEqual(amb.map((i) => i.kind), ['erf', 'farm', 'holding']);
});

test('search: farms', () => {
  assert.deepEqual(parseQuery('Portion 2 of the farm 878 FT')[0], { kind: 'farm', number: 878, portion: 2, remainder: false, division: 'FT', name: null });
  assert.deepEqual(parseQuery('2/878 FT')[0], { kind: 'farm', number: 878, portion: 2, remainder: false, division: 'FT', name: null });
  assert.deepEqual(parseQuery('RE/8/950')[0].portion, 8);
  assert.deepEqual(parseQuery('Farm Elands Kop 1377')[0], { kind: 'farm', number: 1377, portion: null, remainder: false, division: null, name: 'ELANDS KOP' });
  assert.deepEqual(parseQuery('Elands Kop'), [{ kind: 'name', text: 'ELANDS KOP' }]);
});

test('search: SQL is built from integers and escaped text only', () => {
  const q = buildQueries({ kind: 'erf', number: 648, portion: 1, remainder: false, town: "O'KIEP%; DROP" });
  assert.equal(q[0].where, "PARCEL_NO = 648 AND MIN_REGION LIKE 'O''KIEP DROP%' AND PORTION = 1");
  assert.equal(sqlText("it's"), "IT''S");
  const f = buildQueries({ kind: 'farm', number: 878, portion: null, remainder: false, division: 'FT', name: null });
  assert.deepEqual(f.map((x) => x.layer), [5, 3]);
  assert.equal(f[1].where, "PARCEL_NO = 878 AND MAJ_REGION = 'FT'");
});

test('parcel descriptions follow deeds-office style', () => {
  assert.equal(describeParcel(erf648.attributes, 2).title, 'Remainder of Erf 648 Hilton');
  assert.equal(describeParcel({ ...erf648.attributes, TAG_VALUE: '1/648', PORTION: 1 }, 2).title, 'Portion 1 of Erf 648 Hilton');
  const fp = { TAG_VALUE: '2/878', PORTION: 2, PARCEL_NO: 878, MAJ_REGION: 'FT', FARM_NAME: 'STOCKLANDS AND OATLANDS 878  FT', PROVINCE: 'KWAZULU' };
  assert.equal(describeParcel(fp, 3).title, 'Portion 2 of the Farm Stocklands and Oatlands No. 878');
  assert.equal(describeParcel(fp, 3).province, 'KwaZulu-Natal');
  const re = { TAG_VALUE: 'RE/8/950', PORTION: 8, PARCEL_NO: 950, MAJ_REGION: 'FT', FARM_NAME: 'FARM 950', PROVINCE: 'KWAZULU' };
  assert.equal(describeParcel(re, 3).title, 'Remainder of Portion 8 of Farm No. 950');
  const pf = { TAG_VALUE: 'ELANDS KOP BEEN No. 326', PARCEL_NO: 326, MAJ_REGION: 'GORDONIA', PROVINCE: 'NORTHER' };
  assert.equal(describeParcel(pf, 5).title, 'The Farm Elands Kop Been No. 326');
  assert.equal(describeParcel(pf, 5).province, 'Northern Cape');
});

test('parcel descriptions and the search reading follow the chosen language', () => {
  assert.equal(describeParcel(erf648.attributes, 2, 'af').title, 'Restant van Erf 648 Hilton');
  assert.equal(describeParcel(erf648.attributes, 2, 'zu').title, 'Insalela ye-Erf 648 Hilton');
  const fp = { TAG_VALUE: '2/878', PORTION: 2, PARCEL_NO: 878, MAJ_REGION: 'FT', FARM_NAME: 'STOCKLANDS AND OATLANDS 878  FT', PROVINCE: 'KWAZULU' };
  assert.equal(describeParcel(fp, 3, 'af').title, 'Gedeelte 2 van die plaas Stocklands and Oatlands No. 878');
  assert.equal(describeParcel(fp, 3, 'zu').title, 'Ingxenye 2 yepulazi i-Stocklands and Oatlands No. 878');
  const re = { TAG_VALUE: 'RE/8/950', PORTION: 8, PARCEL_NO: 950, MAJ_REGION: 'FT', FARM_NAME: 'FARM 950', PROVINCE: 'KWAZULU' };
  assert.equal(describeParcel(re, 3, 'af').title, 'Restant van Gedeelte 8 van Plaas No. 950');
  assert.equal(describeParcel(re, 3, 'zu').title, 'Insalela yengxenye 8 yepulazi No. 950');
  assert.equal(describeParcel(erf648.attributes, 2, 'xx').title, 'Remainder of Erf 648 Hilton');
  const [erf] = parseQuery('RE/648 Hilton');
  assert.equal(describeIntent(erf), 'Remainder of Erf 648, township starting “HILTON”');
  assert.equal(describeIntent(erf, 'af'), 'Restant van Erf 648, dorp wat begin met “HILTON”');
  const farm = parseQuery('Portion 2 of farm 878 FT').find((i) => i.kind === 'farm');
  assert.equal(describeIntent(farm), 'Portion 2 of Farm No. 878 FT');
  assert.equal(describeIntent(farm, 'zu'), 'Ingxenye 2 yepulazi No. 878 FT');
});

test('parcel helpers', () => {
  assert.equal(provinceName('KWAZULU-NATA'), 'KwaZulu-Natal');
  assert.equal(provinceName('FREE ST'), 'Free State');
  assert.equal(provinceName('NORTH W'), 'North West');
  assert.equal(cleanFarmName('GOEDGEDACHT 878 KS', 878, 'KS'), 'Goedgedacht');
  assert.equal(cleanFarmName('BIESJESFONTEIN III No. 878', 878, 'X'), 'Biesjesfontein III');
  assert.equal(titleCase('VAN DER MERWESKRAAL'), 'Van der Merweskraal');
  assert.equal(titleCase('SOSHANGUVE-AA'), 'Soshanguve-AA');
  assert.equal(titleCase('SOSHANGUVE AA'), 'Soshanguve AA');
  assert.equal(titleCase('MABOPANE-U'), 'Mabopane-U');
  assert.equal(titleCase('GA-RANKUWA UNIT 1'), 'Ga-Rankuwa Unit 1');
  assert.equal(titleCase('KWA-THEMA'), 'Kwa-Thema');
  assert.deepEqual(parseTag('RE/648'), { remainder: true, portion: 0 });
  assert.deepEqual(splitSgCode('N0FT01400000064800001'), { office: 'N', division: '0FT', township: '0140', parcel: 648, portion: 1 });
  assert.equal(fmtDate(1795737600000), '27 Nov 2026');
});

const parcel = { title: 'Remainder of Erf 648 Hilton', attributes: erf648.attributes, rings: erf648.geometry.rings };

test('GeoJSON output is RFC 7946 (anticlockwise outer ring)', () => {
  const g = JSON.parse(toGeoJSON(parcel));
  const ring = g.features[0].geometry.coordinates[0];
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++) s += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  assert.ok(s > 0, 'outer ring must be anticlockwise');
  assert.deepEqual(ring[0], ring.at(-1));
  assert.equal(g.features[0].properties.sg_code, 'N0FT01400000064800000');
  const multi = ringsToGeoJSON([erf648.geometry.rings[0], erf648.geometry.rings[0].map(([x, y]) => [x + 0.01, y])]);
  assert.equal(multi.type, 'MultiPolygon');
});

test('KML escapes text and carries the boundary', () => {
  const k = toKML({ ...parcel, title: 'A & B <test>' });
  assert.match(k, /<name>A &amp; B &lt;test&gt;<\/name>/);
  assert.match(k, /<coordinates>30\.30477384,-29\.55532115,0 /);
});

test('DXF is R12 with Lo coordinates drawn as -Y, -X', () => {
  const d = toDXF(parcel);
  assert.match(d, /AC1009/);
  assert.equal((d.match(/\r\nVERTEX\r\n/g) || []).length, 6);
  const lo = boundarySchedule(erf648.geometry.rings[0]).vertices[0];
  assert.ok(d.includes(`\r\n10\r\n${(-lo.y).toFixed(3)}\r\n20\r\n${(-lo.x).toFixed(3)}\r\n`));
  assert.ok(d.trimEnd().endsWith('EOF'));
});

test('CSV has the vertex and side tables', () => {
  const c = toCSV(parcel);
  assert.match(c, /Vertex,Latitude,Longitude,Y \(Lo31\),X \(Lo31\)/);
  assert.match(c, /\r\nAB,69\.13,/);
  assert.equal(safeFileName('Remainder of Erf 648 Hilton', 'N0FT01400000064800000'), 'Remainder-of-Erf-648-Hilton_N0FT01400000064800000');
});

test('every interface string is translated into Afrikaans and isiZulu', async () => {
  const { missingKeys } = await import('../js/i18n.js');
  assert.deepEqual(missingKeys('af'), []);
  assert.deepEqual(missingKeys('zu'), []);
});

test('CSG areas worked out in degrees are recognised, not flagged', () => {
  // Stretch: (111 319,49 m)² over the size of a square degree at the latitude.
  assert.ok(Math.abs(degreeAreaStretch(0) - 1.0068) < 0.0005, String(degreeAreaStretch(0)));
  assert.ok(Math.abs(degreeAreaStretch(-26.103) - 1.1182) < 0.0005);
  assert.ok(Math.abs(degreeAreaStretch(-29.555) - 1.1536) < 0.0005);
  assert.ok(Math.abs(degreeAreaStretch(-33.925) - 1.2082) < 0.0005);
  // Portion 1 of Erf 648 Hilton: CSG 5 968,82 m², boundary 5 174,82 m².
  const hilton = areaCheck(5968.82, 5174.82, -29.555);
  assert.equal(hilton.inDegrees, true);
  assert.equal(hilton.mismatch, 0);
  // A right area, and a real difference, at the same place.
  assert.deepEqual([areaCheck(5174.82, 5174.82, -29.555).inDegrees, areaCheck(5174.82, 5174.82, -29.555).mismatch], [false, 0]);
  const off = areaCheck(5500, 5174.82, -29.555);
  assert.equal(off.inDegrees, false);
  assert.ok(Math.abs(off.mismatch - (5174.82 - 5500) / 5500) < 1e-12);
  // 1 % away from the stretch is a real difference, not the degree artefact.
  assert.equal(areaCheck(5174.82 * degreeAreaStretch(-29.555) * 1.01, 5174.82, -29.555).inDegrees, false);
  assert.equal(areaCheck(null, 5174.82, -29.555).mismatch, 0);
});
