import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { geodesicDistance, polygonArea, toLo, loScale } from '../js/geo.js';
import {
  COLOURS, makeFeature, circleRing, exportGeometry, segments, measure, summary, totals, bounds,
  samplesAlong, elevationURL, profileStats, ELEVATION_API,
  toSessionKML, toSessionGeoJSON, toGPX, toSessionCSV, sessionZone, toSessionDXF,
  ImportError, fromGeoJSON, fromCSV, kmlFromKMZ, readFile, MAX_IMPORT_BYTES, MAX_RADIUS, hexColour,
} from '../js/session-data.js';

// Around Hilton, KwaZulu-Natal (Lo31).
const LON = 30.305, LAT = -29.555;
const square = [[LON, LAT], [LON + 0.001, LAT], [LON + 0.001, LAT + 0.001], [LON, LAT + 0.001], [LON, LAT]];
const poly = makeFeature('polygon', { type: 'Polygon', coordinates: [square] }, { name: 'Site, north' }, 0);
const path = makeFeature('line', { type: 'LineString', coordinates: [[LON, LAT], [LON + 0.01, LAT], [LON + 0.01, LAT + 0.01]] }, { name: 'Pipe "A"' }, 1);
const circle = makeFeature('circle', { type: 'Point', coordinates: [LON, LAT] }, { name: 'Buffer', radius: 100 }, 2);
const pin = makeFeature('point', { type: 'Point', coordinates: [LON, LAT] }, { name: 'Gate', notes: 'Locked & chained' }, 3);
const all = [poly, path, circle, pin];
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} is not within ${tol} of ${b}`);

test('features take the categorical colours in order and have unique ids', () => {
  assert.deepEqual(all.map((f) => f.color), COLOURS.slice(0, 4));
  assert.equal(makeFeature('point', pin.geometry, {}, 9).color, COLOURS[1]);
  assert.equal(new Set(all.map((f) => f.id)).size, 4);
  assert.equal(circle.radius, 100);
  assert.equal(pin.radius, undefined);
});

test('colours are checked before they reach the map markup', () => {
  assert.equal(hexColour('#E24D8B'), '#e24d8b');
  assert.equal(hexColour('f80'), '#ff8800');
  for (const bad of ['red', '#12345', '"><img src=x>', null, undefined, 'url(#a)']) assert.equal(hexColour(bad), null, String(bad));
  assert.equal(makeFeature('point', pin.geometry, { color: '#00B894' }, 0).color, '#00b894');
  assert.equal(makeFeature('point', pin.geometry, { color: '"><b>x</b>' }, 2).color, COLOURS[2]);
});

test('the circle ring holds its accuracy up to the largest radius allowed', () => {
  for (const r of [10, 10000, MAX_RADIUS]) {
    for (const [x, y] of circleRing(LON, LAT, r)) near(geodesicDistance(LAT, LON, y, x), r, Math.max(r * 1e-4, 0.02), `r ${r}`); // 7 decimals are about 1 cm
  }
});

test('circle rings are closed and every point is at the radius', () => {
  const ring = circleRing(LON, LAT, 250);
  assert.equal(ring.length, 73);
  assert.deepEqual(ring[0], ring.at(-1));
  for (const [lon, lat] of ring) near(geodesicDistance(LAT, LON, lat, lon), 250, 0.02);
  for (const [lon, lat] of circleRing(LON, LAT, 10000, 36)) near(geodesicDistance(LAT, LON, lat, lon), 10000, 1);
  assert.equal(exportGeometry(circle).type, 'Polygon');
  assert.equal(exportGeometry(poly), poly.geometry);
});

test('measurements match the geodesic functions', () => {
  const m = measure(poly);
  assert.equal(m.area, polygonArea([square]));
  assert.equal(m.vertices, 4);
  near(m.perimeter, [0, 1, 2, 3].reduce((s, i) => s + geodesicDistance(square[i][1], square[i][0], square[i + 1][1], square[i + 1][0]), 0), 1e-6);
  // Grid area differs from the ellipsoid area by the square of the Lo scale factor.
  near(m.gridArea / m.area, loScale(LAT, LON, 31) ** 2, 1e-4);
  const l = measure(path);
  near(l.length, geodesicDistance(LAT, LON, LAT, LON + 0.01) + geodesicDistance(LAT, LON + 0.01, LAT + 0.01, LON + 0.01), 1e-6);
  assert.equal(l.vertices, 3);
  const c = measure(circle);
  near(c.area, Math.PI * 100 * 100, 0.01);
  near(c.perimeter, 2 * Math.PI * 100, 0.001);
  const p = measure(pin);
  assert.deepEqual(p.lo, toLo(LAT, LON));
  assert.match(summary(circle), /^r 100,00\sm · 3,1416\sha/);
  const t = totals(all);
  assert.equal(t.count, 4);
  near(t.length, l.length, 1e-9);
  near(t.area, m.area + c.area, 1e-6);
  const [[s, w], [n, e]] = bounds(circle);
  assert.ok(s < LAT && n > LAT && w < LON && e > LON);
});

test('segments give lengths and grid bearings from north', () => {
  const seg = segments(path.geometry.coordinates);
  assert.equal(seg.length, 2);
  // Within the grid convergence (about 0,3° here) of east and north.
  near(seg[0].bearing, 90, 1);
  near(((seg[1].bearing + 180) % 360) - 180, 0, 1);
  assert.equal(seg[1].to, 3);
});

test('elevation samples, request and profile statistics', () => {
  const pts = samplesAlong(path.geometry.coordinates, 11);
  assert.equal(pts.length, 11);
  assert.equal(pts[0].d, 0);
  near(pts.at(-1).d, measure(path).length, 1e-6);
  near(pts.at(-1).lon, LON + 0.01, 1e-9);
  near(pts.at(-1).lat, LAT + 0.01, 1e-9);
  assert.ok(pts.every((p, i) => !i || p.d > pts[i - 1].d));
  assert.equal(samplesAlong([[LON, LAT], [LON, LAT]]).length, 1);
  const url = elevationURL([{ lat: LAT, lon: LON }, { lat: -29.5, lon: 30.3061234 }]);
  assert.equal(url, `${ELEVATION_API}?latitude=-29.55500,-29.50000&longitude=30.30500,30.30612`);
  // The 1 m dead band ignores the 0,5 m wobbles.
  assert.deepEqual(profileStats([100, 100.5, 102, 101.5, 99, 105]), { min: 99, max: 105, gain: 8, loss: 3, start: 100, end: 105 });
});

test('KML escapes text, uses aabbggrr colours and exports circles as polygons', () => {
  const kml = toSessionKML(all);
  assert.ok(kml.includes('<name>Pipe &quot;A&quot;</name>'));
  assert.ok(kml.includes('Locked &amp; chained'));
  assert.ok(kml.includes('<color>ffe07d25</color>')); // #257de0
  assert.ok(kml.includes('<color>40e07d25</color>'));
  assert.equal((kml.match(/<Placemark>/g) || []).length, 4);
  const circleKml = kml.split('<Placemark>').find((p) => p.includes('<name>Buffer</name>'));
  assert.ok(circleKml.includes('<Polygon>'));
  assert.equal(circleKml.match(/<coordinates>([^<]*)</)[1].split(' ').length, 73);
});

test('GPX puts waypoints before tracks', () => {
  const gpx = toGPX(all);
  assert.ok(gpx.indexOf('<wpt') < gpx.indexOf('<trk>'));
  assert.equal((gpx.match(/<trk>/g) || []).length, 3);
  assert.ok(gpx.includes('<desc>Locked &amp; chained</desc>'));
});

test('CSV lists every vertex once with Lo coordinates and quotes commas', () => {
  const csv = toSessionCSV(all).trim().split('\r\n');
  assert.equal(csv[0], 'Feature,Kind,Part,Vertex,Latitude,Longitude,Lo31 Y,Lo31 X,Notes');
  assert.equal(csv.filter((r) => r.startsWith('"Site, north"')).length, 4);
  assert.equal(csv.filter((r) => r.startsWith('"Pipe ""A"""')).length, 3);
  const gate = csv.find((r) => r.startsWith('Gate,')).split(',');
  const lo = toLo(LAT, LON, 31);
  assert.equal(gate[6], lo.y.toFixed(2));
  assert.equal(gate[7], lo.x.toFixed(2));
  assert.ok(csv.some((r) => r.startsWith('Buffer,circle r=100.00 m,')));
});

test('DXF is R12 in Lo with north up and true circles', () => {
  const dxf = toSessionDXF(all);
  const lines = dxf.split('\r\n');
  assert.equal(lines[1], 'SECTION');
  assert.ok(dxf.includes('AC1009'));
  assert.equal(lines.at(-2), 'EOF');
  for (const l of ['POINTS', 'LINES', 'POLYGONS', 'CIRCLES', 'LABELS', 'INFO']) assert.ok(lines.includes(l), l);
  const i = lines.indexOf('CIRCLE');
  const lo = toLo(LAT, LON, 31);
  near(Number(lines[i + 4]), -lo.y, 0.001);
  near(Number(lines[i + 6]), -lo.x, 0.001);
  near(Number(lines[i + 10]), 100 * loScale(LAT, LON, 31), 0.001);
  assert.ok(!/[^\x00-\x7f]/.test(dxf));
});

test('the Lo zone of a session follows most features', () => {
  const west = makeFeature('point', { type: 'Point', coordinates: [28.9, -26] }, {}, 0);
  assert.deepEqual(sessionZone(all), { lo: 31, mixed: false });
  assert.deepEqual(sessionZone([...all, west]), { lo: 31, mixed: true });
  assert.deepEqual(sessionZone([]), { lo: 31, mixed: false });
});

test('GeoJSON export reads back in with its colours and circles', () => {
  const back = fromGeoJSON(JSON.parse(toSessionGeoJSON(all)));
  assert.deepEqual(back.map((r) => r[0]), ['polygon', 'line', 'circle', 'point']);
  assert.deepEqual(back.map((r) => r[2]), ['Site, north', 'Pipe "A"', 'Buffer', 'Gate']);
  assert.equal(back[3][3], 'Locked & chained');
  assert.deepEqual(back.map((r) => r[4].color), all.map((f) => f.color));
  assert.deepEqual(back[2][1], { type: 'Point', coordinates: [LON, LAT] });
  assert.equal(back[2][4].radius, 100);
  const gj = JSON.parse(toSessionGeoJSON([poly]));
  assert.ok(gj.features[0].properties.lo_grid_area_m2 > 0);
  // Multi-points split, bad coordinates dropped and counted, collections walked.
  const skip = { n: 0 };
  const rows = fromGeoJSON({ type: 'GeometryCollection', geometries: [{ type: 'MultiPoint', coordinates: [[30, -29], [300, -29], [31, -28]] }, { type: 'LineString', coordinates: [[30, -29]] }, { type: 'Point', coordinates: [200, 95] }] }, skip);
  assert.equal(rows.length, 2);
  assert.equal(skip.n, 2);
  // A circle too large, or without a centre, comes in as the polygon it was drawn as.
  const big = JSON.parse(toSessionGeoJSON([circle]));
  big.features[0].properties.radius_m = MAX_RADIUS + 1;
  assert.equal(fromGeoJSON(big)[0][0], 'polygon');
  delete big.features[0].properties.centre_lat;
  big.features[0].properties.radius_m = 100;
  assert.equal(fromGeoJSON(big)[0][0], 'polygon');
});

test('KML export keeps notes apart and the circle as data', () => {
  const kml = toSessionKML([circle, pin]);
  assert.match(kml, /<Data name="kind"><value>circle<\/value><\/Data><Data name="notes"><value><\/value><\/Data><Data name="radius_m"><value>100\.00<\/value><\/Data><Data name="centre_lon"><value>30\.305<\/value><\/Data><Data name="centre_lat"><value>-29\.555<\/value><\/Data>/);
  assert.match(kml, /<Data name="notes"><value>Locked &amp; chained<\/value><\/Data>/);
});

test('CSV import takes semicolons with decimal commas and Afrikaans headers', () => {
  const skip = { n: 0 };
  const rows = fromCSV('﻿Naam;Breedtegraad;Lengtegraad\r\nHek;-29,5550;30,3050\r\nSlegte ry;;\r\n', skip);
  assert.equal(rows.length, 1);
  assert.equal(skip.n, 1);
  assert.deepEqual(rows[0], ['point', { type: 'Point', coordinates: [30.305, -29.555] }, 'Hek', '']);
  const quoted = fromCSV('name,lat,lon,notes\n"Gate, east",-29.5,30.3,"said ""hi"""\n');
  assert.equal(quoted[0][2], 'Gate, east');
  assert.equal(quoted[0][3], 'said "hi"');
  assert.throws(() => fromCSV('a,b\n1,2\n'), (e) => e instanceof ImportError && e.message === 'csvNoColumns');
  assert.throws(() => fromCSV('lat,lon\n'), (e) => e.message === 'csvNoRows');
});

/** A minimal zip archive with deflated entries, as Google Earth writes KMZ files. */
function zip(files) {
  const local = [], central = [];
  let offset = 0;
  for (const [name, text] of files) {
    const nameBuf = Buffer.from(name), raw = Buffer.from(text), data = deflateRawSync(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nameBuf.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nameBuf.length, 28); ch.writeUInt32LE(offset, 42);
    local.push(lh, nameBuf, data);
    central.push(ch, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  const buf = Buffer.concat([...local, cd, end]);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length);
}

test('KMZ archives give up their KML', async () => {
  const kml = toSessionKML([pin]);
  assert.equal(await kmlFromKMZ(zip([['files/readme.txt', 'x'], ['doc.kml', kml]])), kml);
  await assert.rejects(kmlFromKMZ(zip([['readme.txt', 'x']])), ImportError);
  await assert.rejects(kmlFromKMZ(new ArrayBuffer(10)), ImportError);
});

test('readFile checks size, type and content', async () => {
  const enc = (s) => new TextEncoder().encode(s).buffer;
  const { rows, skipped } = await readFile('site.geojson', enc(toSessionGeoJSON(all)), null);
  assert.equal(rows.length, 4);
  assert.equal(skipped, 0);
  assert.deepEqual(rows.map((r) => r[0]), ['polygon', 'line', 'circle', 'point']);
  const some = await readFile('a.csv', enc('name,lat,lon\nok,-29.5,30.3\nbad,95,200\n'), null);
  assert.deepEqual([some.rows.length, some.skipped], [1, 1]);
  await assert.rejects(readFile('a.csv', enc('name,lat,lon\nbad,95,200\n'), null), (e) => e.message === 'allInvalid');
  await assert.rejects(readFile('a.shp', enc('x'), null), (e) => e.message === 'badType');
  await assert.rejects(readFile('a.json', enc('{nope'), null), (e) => e.message === 'badFile');
  await assert.rejects(readFile('a.json', enc('{"type":"FeatureCollection","features":[]}'), null), (e) => e.message === 'nothingFound');
  await assert.rejects(readFile('a.csv', new ArrayBuffer(MAX_IMPORT_BYTES + 1), null), (e) => e.message === 'tooBig');
  const parsed = [];
  await readFile('a.kml', enc('<kml/>'), (text) => { parsed.push(text); return { getElementsByTagName: () => [1] }; }).catch((e) => parsed.push(e.message));
  assert.deepEqual(parsed, ['<kml/>', 'badFile']);
});
