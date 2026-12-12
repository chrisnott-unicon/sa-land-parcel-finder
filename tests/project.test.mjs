import { test } from 'node:test';
import assert from 'node:assert/strict';
import { polygonArea, toLo } from '../js/geo.js';
import {
  PROJECT_MIN_M2, PROJECT_MAX_M2, MAX_TILES, TERRAIN, INDEX_EVERY,
  ringBBox, outerRing, checkArea, arcgisRing, makeClipper, clipRing, clipPolygonGeometry,
  lonToPx, latToPx, pxToLon, pxToLat, pixelMetres, gridPlan, choosePlan, decodeTerrarium, mosaic, gridLonLat,
  contourLines, ContourError, simplify, buildContours, heightPoints, heightStats, heightsCSV, pointPlan,
} from '../js/project-data.js';
import { makeFeature, clipFeature, toSessionDXF, toSessionKML, toSessionGeoJSON, toGPX, toSessionCSV } from '../js/session-data.js';

const LON = 30.30, LAT = -29.55, D = 0.001; // about 97 m east-west and 111 m north-south
const box = (x0, y0, x1, y1) => [[LON + x0 * D, LAT + y0 * D], [LON + x1 * D, LAT + y0 * D], [LON + x1 * D, LAT + y1 * D], [LON + x0 * D, LAT + y1 * D], [LON + x0 * D, LAT + y0 * D]];
const area = (r) => polygonArea([r]);
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} is not within ${tol} of ${b}`);

test('project area limits', () => {
  assert.equal(checkArea(box(0, 0, 0.2, 0.2)).reason, 'tooSmall'); // about 430 m²
  const ok = checkArea(box(0, 0, 10, 10));
  assert.ok(ok.ok, JSON.stringify(ok));
  near(ok.area, area(box(0, 0, 10, 10)), 1e-6);
  near(ok.span, 1108, 5);
  assert.equal(checkArea(box(0, 0, 60, 60)).reason, 'tooBig'); // about 39 km²
  assert.equal(checkArea(box(0, 0, 250, 0.5)).reason, 'tooLong'); // 24 km by 55 m
  assert.ok(PROJECT_MIN_M2 === 1000 && PROJECT_MAX_M2 === 25e6);
  // The largest polygon's outer ring, closed; holes dropped.
  const big = box(0, 0, 5, 5), small = box(10, 10, 11, 11);
  const ring = outerRing({ type: 'MultiPolygon', coordinates: [[small], [big, box(1, 1, 2, 2)]] });
  assert.deepEqual(ring, big);
  assert.deepEqual(outerRing({ type: 'Polygon', coordinates: [big.slice(0, -1)] }), big);
  assert.deepEqual(ringBBox(big), [LON, LAT, LON + 5 * D, LAT + 5 * D]);
});

test('ArcGIS rings are clockwise', () => {
  const ccw = box(0, 0, 1, 1); // east, then north: counter-clockwise
  assert.deepEqual(arcgisRing(ccw), [...ccw].reverse());
  assert.deepEqual(arcgisRing([...ccw].reverse()), [...ccw].reverse());
});

test('line clipping, including a concave boundary', () => {
  const clip = makeClipper(box(0, 0, 10, 10));
  assert.ok(clip.inside([LON + 5 * D, LAT + 5 * D]));
  assert.ok(!clip.inside([LON + 11 * D, LAT + 5 * D]));
  const parts = clip.clipLine([[LON - 5 * D, LAT + 5 * D], [LON + 15 * D, LAT + 5 * D]]);
  assert.equal(parts.length, 1);
  near(parts[0][0][0], LON, 1e-12);
  near(parts[0][1][0], LON + 10 * D, 1e-12);
  // A U shape: the line across the opening comes out in two pieces.
  const U = [[0, 0], [10, 0], [10, 10], [7, 10], [7, 3], [3, 3], [3, 10], [0, 10], [0, 0]].map(([x, y]) => [LON + x * D, LAT + y * D]);
  const u = makeClipper(U).clipLine([[LON - D, LAT + 5 * D], [LON + 11 * D, LAT + 5 * D]]);
  assert.equal(u.length, 2);
  // A line wholly inside stays one piece with all its vertices.
  assert.equal(clip.clipLine([[LON + D, LAT + D], [LON + 2 * D, LAT + 2 * D], [LON + 3 * D, LAT + D]])[0].length, 3);
});

test('polygon clipping: overlap, containment, shared edges and concave areas', () => {
  // Results are rounded to 7 decimals (1 cm), so areas agree to a square metre or two.
  const clip = makeClipper(box(0, 0, 10, 10));
  const overlap = clipRing(box(5, 5, 15, 15), clip);
  assert.equal(overlap.length, 1);
  near(area([...overlap[0], overlap[0][0]]), area(box(5, 5, 10, 10)), 2);
  assert.deepEqual(clipRing(box(2, 2, 4, 4), clip)[0].length, 4); // inside: unchanged
  near(area([...clipRing(box(-5, -5, 15, 15), clip)[0], clipRing(box(-5, -5, 15, 15), clip)[0][0]]), area(box(0, 0, 10, 10)), 2); // the area inside the shape
  assert.deepEqual(clipRing(box(20, 20, 30, 30), clip), []);
  const same = clipRing(box(0, 0, 10, 10), clip); // identical: the parcel the project was started from
  assert.equal(same.length, 1);
  near(area([...same[0], same[0][0]]), area(box(0, 0, 10, 10)), 2);
  const beside = clipRing(box(10, 0, 20, 10), clip); // shares an edge, lies outside
  assert.ok(beside.length === 0 || beside.every((r) => area([...r, r[0]]) < 1), JSON.stringify(beside));
  const half = clipRing(box(5, 0, 15, 10), clip); // shares two edge segments, half inside
  assert.equal(half.length, 1);
  near(area([...half[0], half[0][0]]), area(box(5, 0, 10, 10)), 2);
  // A bar across the opening of a U comes out as two pieces.
  const U = [[0, 0], [10, 0], [10, 10], [7, 10], [7, 3], [3, 3], [3, 10], [0, 10], [0, 0]].map(([x, y]) => [LON + x * D, LAT + y * D]);
  const bar = clipRing(box(-1, 5, 11, 7), makeClipper(U));
  assert.equal(bar.length, 2);
  near(bar.reduce((s, r) => s + area([...r, r[0]]), 0), 2 * area(box(0, 5, 3, 7)), 1);
});

test('polygon geometries with holes', () => {
  const clip = makeClipper(box(0, 0, 10, 10));
  const inHole = clipPolygonGeometry({ type: 'Polygon', coordinates: [box(-5, -5, 15, 15), box(4, 4, 6, 6)] }, clip);
  assert.equal(inHole.polygons.length, 1);
  assert.equal(inHole.polygons[0].length, 2); // the hole is kept
  const crossing = clipPolygonGeometry({ type: 'Polygon', coordinates: [box(-5, -5, 15, 15), box(8, 4, 12, 6)] }, clip);
  assert.ok(crossing.lines.length > 0); // a hole across the boundary: boundary lines only
});

test('My map features are cut at the project boundary', () => {
  const clip = makeClipper(box(0, 0, 10, 10));
  const pIn = makeFeature('point', { type: 'Point', coordinates: [LON + 5 * D, LAT + 5 * D] }, { name: 'in' });
  const pOut = makeFeature('point', { type: 'Point', coordinates: [LON + 50 * D, LAT + 5 * D] }, { name: 'out' });
  assert.equal(clipFeature(pIn, clip), pIn);
  assert.equal(clipFeature(pOut, clip), null);
  const line = clipFeature(makeFeature('line', { type: 'LineString', coordinates: [[LON - 5 * D, LAT + 5 * D], [LON + 15 * D, LAT + 5 * D]] }), clip);
  assert.deepEqual(line.geometry.coordinates, [[+LON.toFixed(7), +(LAT + 5 * D).toFixed(7)], [+(LON + 10 * D).toFixed(7), +(LAT + 5 * D).toFixed(7)]]);
  const poly = clipFeature(makeFeature('polygon', { type: 'Polygon', coordinates: [box(5, 5, 15, 15)] }, { name: 'p' }), clip);
  assert.equal(poly.kind, 'polygon');
  assert.equal(poly.name, 'p');
  near(polygonArea(poly.geometry.coordinates), area(box(5, 5, 10, 10)), 0.5);
  const small = makeFeature('circle', { type: 'Point', coordinates: [LON + 5 * D, LAT + 5 * D] }, { radius: 50 });
  assert.equal(clipFeature(small, clip), small);
  const big = clipFeature(makeFeature('circle', { type: 'Point', coordinates: [LON + 10 * D, LAT + 5 * D] }, { radius: 100 }), clip);
  assert.equal(big.kind, 'polygon');
  assert.equal(big.radius, undefined);
});

test('terrain tile maths', () => {
  near(pxToLon(lonToPx(30.3, 14), 14), 30.3, 1e-12);
  near(pxToLat(latToPx(-29.55, 14), 14), -29.55, 1e-12);
  assert.equal(Math.floor(lonToPx(30.3, 14) / 256), 9570); // 210,3 / 360 × 16 384 = 9 570,99
  assert.equal(Math.floor(latToPx(-29.55, 14) / 256), 9600);
  near(pixelMetres(-29.55, 14), 8.31, 0.01);
  near(pixelMetres(-29.55, 15), 4.16, 0.01);
  const bbox = ringBBox(box(0, 0, 10, 10));
  const plan = gridPlan(bbox, 15);
  // The grid covers the box, with a pixel to spare.
  const [w0, n0] = [pxToLon(plan.px0 + 0.5, 15), pxToLat(plan.py0 + 0.5, 15)];
  const [e1, s1] = [pxToLon(plan.px0 + plan.w - 0.5, 15), pxToLat(plan.py0 + plan.h - 0.5, 15)];
  assert.ok(w0 < bbox[0] && e1 > bbox[2] && n0 > bbox[3] && s1 < bbox[1]);
  assert.ok(plan.tiles.length >= 1 && plan.tiles.length <= 4);
  assert.equal(choosePlan(bbox).z, 15);
  assert.equal(choosePlan(ringBBox(box(0, 0, 40, 40))).z, 14);
  const corridor = choosePlan(ringBBox([[LON, LAT], [LON + 0.2, LAT + 0.1]]));
  assert.ok(corridor.tiles.length <= MAX_TILES);
  assert.equal(TERRAIN.url(14, 9571, 9600), 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/14/9571/9600.png');
});

test('Terrarium decoding and mosaics', () => {
  // 1 000 m = 33 768 − 32 768: R 131, G 232, B 0; B 128 adds half a metre.
  assert.deepEqual([...decodeTerrarium(new Uint8ClampedArray([131, 232, 0, 255, 131, 232, 128, 255, 128, 0, 0, 255]))], [1000, 1000.5, 0]);
  const plan = { z: 15, px0: 250, py0: 10, w: 10, h: 3, tiles: [{ x: 0, y: 0 }, { x: 1, y: 0 }] };
  const t0 = new Float32Array(256 * 256).fill(5), t1 = new Float32Array(256 * 256).fill(7);
  const g = mosaic(plan, new Map([['0/0', t0], ['1/0', t1]]));
  assert.deepEqual([...g.values.slice(0, 10)], [5, 5, 5, 5, 5, 5, 7, 7, 7, 7]);
  const missing = mosaic(plan, new Map([['0/0', t0]]));
  assert.ok(Number.isNaN(missing.values[9]));
  assert.deepEqual(gridLonLat(g, 0, 0), [pxToLon(250.5, 15), pxToLat(10.5, 15)]);
});

const synthetic = (w, h, f) => {
  const values = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) values[y * w + x] = f(x, y);
  return { w, h, values };
};

test('marching squares: a plane gives straight lines, a cone gives closed rings', () => {
  const plane = contourLines(synthetic(10, 10, (x) => x), 1);
  assert.deepEqual([...plane.keys()].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  for (const [L, lines] of plane) {
    assert.equal(lines.length, 1, `level ${L}`);
    assert.equal(lines[0].length, 10);
    assert.ok(lines[0].every(([x]) => Math.abs(x - L) < 1e-9));
  }
  const cone = contourLines(synthetic(41, 41, (x, y) => 100 - Math.hypot(x - 20, y - 20)), 5);
  for (const [L, lines] of cone) {
    if (L <= 80) continue; // radius above 20 runs off the grid
    assert.equal(lines.length, 1, `level ${L}`);
    const ring = lines[0];
    assert.deepEqual(ring[0], ring.at(-1));
    for (const [x, y] of ring) near(Math.hypot(x - 20, y - 20), 100 - L, 0.05, `level ${L}`);
  }
});

test('saddles, gaps and the detail limit', () => {
  const saddle = contourLines({ w: 2, h: 2, values: new Float32Array([1, 0, 0, 1]) }, 0.5);
  assert.equal(saddle.get(0.5).length, 2);
  const gap = synthetic(5, 5, (x) => x);
  gap.values[12] = NaN; // the centre node: its four cells are skipped
  const lines = contourLines(gap, 1);
  assert.ok([...lines.values()].flat().length > 4);
  assert.throws(() => contourLines(synthetic(50, 50, (x, y) => x + y), 1, { maxSegments: 100 }), ContourError);
});

test('simplification keeps corners and drops collinear points', () => {
  assert.deepEqual(simplify([[0, 0], [1, 0], [2, 0], [3, 0]], 0.1), [[0, 0], [3, 0]]);
  assert.deepEqual(simplify([[0, 0], [1, 0], [1, 1]], 0.1), [[0, 0], [1, 0], [1, 1]]);
});

// A real-looking grid near Hilton: rising 2 m a pixel to the north and 0,5 m to the east.
function hiltonGrid() {
  const plan = gridPlan(ringBBox(box(0, 0, 10, 10)), 15);
  const values = new Float32Array(plan.w * plan.h);
  for (let y = 0; y < plan.h; y++) for (let x = 0; x < plan.w; x++) values[y * plan.w + x] = 1000 - 2 * y + 0.5 * x;
  return { ...plan, values };
}

test('contours inside a project area', () => {
  const grid = hiltonGrid();
  const clip = makeClipper(box(1, 1, 9, 9));
  const c = buildContours(grid, 5, clip);
  assert.equal(c.major, 5 * INDEX_EVERY);
  assert.ok(c.lines.length > 5);
  for (const l of c.lines) {
    assert.equal(l.z % 5, 0);
    assert.equal(l.index, l.z % 25 === 0);
    for (const p of l.coords) assert.ok(clip.inside(p) || p[0] <= LON + D + 1e-7 || p[0] >= LON + 9 * D - 1e-7 || p[1] <= LAT + D + 1e-7 || p[1] >= LAT + 9 * D - 1e-7, JSON.stringify(p));
    assert.ok(l.coords.length >= 2);
  }
  assert.equal(c.vertices, c.lines.reduce((s, l) => s + l.coords.length, 0));
  assert.throws(() => buildContours(grid, 1, clip, { maxVertices: 50 }), ContourError);
  // Every metre of relief inside gives a 1 m contour.
  const h = heightPoints(grid, clip);
  const st = heightStats(h.points);
  const one = buildContours(grid, 1, clip);
  const levels = new Set(one.lines.map((l) => l.z));
  // Lines in the boundary cells can reach a level or two past the inside nodes.
  assert.ok(levels.size >= Math.floor(st.max - st.min) - 1 && levels.size <= Math.floor(st.max - st.min) + 3, `${levels.size} levels for ${st.min}–${st.max}`);
});

test('heights grid: points inside, thinned, and CSV in Lo', () => {
  const grid = hiltonGrid();
  const clip = makeClipper(box(1, 1, 9, 9));
  const all = heightPoints(grid, clip);
  assert.equal(all.step, 1);
  assert.ok(all.points.every((p) => clip.inside([p.lon, p.lat])));
  const thin = heightPoints(grid, clip, 50);
  assert.ok(thin.points.length <= 50 * 1.5 && thin.step > 1);
  const csv = heightsCSV(all.points.slice(0, 2)).trim().split('\r\n');
  assert.equal(csv[0], 'Point,Lo31 Y,Lo31 X,Z (m),Latitude,Longitude');
  const p = all.points[0];
  const lo = toLo(p.lat, p.lon, 31);
  assert.equal(csv[1], `1,${lo.y.toFixed(2)},${lo.x.toFixed(2)},${p.z.toFixed(2)},${p.lat.toFixed(7)},${p.lon.toFixed(7)}`);
});

test('project exports: DXF 3D contours, KML folders, GeoJSON layers and the GPX area', () => {
  const grid = hiltonGrid();
  const ring = box(1, 1, 9, 9);
  const contours = { ...buildContours(grid, 5, makeClipper(ring)), source: 'SRTM 30 m' };
  const parcels = [{ name: 'Erf 1 Test', code: 'N0FT01400000000100000', geometry: { type: 'Polygon', coordinates: [box(2, 2, 4, 4)] } }];
  const pin = makeFeature('point', { type: 'Point', coordinates: [LON + 5 * D, LAT + 5 * D] }, { name: 'Gate' });
  const extra = { area: ring, contours, parcels };

  const dxf = toSessionDXF([pin], extra).split('\r\n');
  for (const l of ['PROJECT_AREA', 'CONTOUR_MINOR', 'CONTOUR_MAJOR', 'CONTOUR_LABELS', 'PARCELS', 'PARCEL_LABELS']) assert.ok(dxf.includes(l), l);
  const layerTable = dxf.indexOf('LAYER');
  assert.equal(dxf[layerTable + 2], '12');
  const i = dxf.findIndex((x, k) => x === 'POLYLINE' && dxf[k + 2] === 'CONTOUR_MINOR');
  assert.ok(i > 0);
  assert.equal(dxf[i + 12], '8'); // 3D polyline flag
  const v = dxf.indexOf('VERTEX', i);
  assert.equal(Number(dxf[v + 8]), contours.lines.find((l) => !l.index).z); // vertex Z is the contour's elevation
  assert.ok(dxf.some((x, k) => x === 'TEXT' && dxf[k + 2] === 'CONTOUR_LABELS'));
  assert.ok(dxf.some((x) => /^Contours every 5 m \(index every 25 m\) from SRTM 30 m/.test(x)));

  const kml = toSessionKML([pin], extra);
  for (const f of ['My map', 'Project area', 'Contours (5 m)', 'Parcels']) assert.ok(kml.includes(`<Folder><name>${f}</name>`), f);
  assert.equal((kml.match(/<styleUrl>#c(Minor|Major)<\/styleUrl>/g) || []).length, contours.lines.length);

  const gj = JSON.parse(toSessionGeoJSON([pin], extra));
  const layers = gj.features.map((f) => f.properties.layer);
  assert.equal(layers.filter((l) => l === 'contour').length, contours.lines.length);
  assert.deepEqual([...new Set(layers)], ['my_map', 'project_area', 'contour', 'parcel']);
  assert.equal(gj.features.find((f) => f.properties.layer === 'parcel').properties.sg_code, 'N0FT01400000000100000');

  assert.ok(toGPX([pin], extra).includes('<trk><name>Project area</name>'));
  assert.ok(toSessionCSV([pin], extra).includes('Project area,polygon,1,1,'));
  // Without a project, the files are as before.
  assert.ok(!toSessionKML([pin]).includes('<Folder>'));
  assert.equal(JSON.parse(toSessionGeoJSON([pin])).features[0].properties.layer, undefined);
});

test('points are read from the right terrain tile and pixel, at a zoom that keeps the tiles few', () => {
  const near = pointPlan([{ lat: LAT, lon: LON }, { lat: LAT + 0.0005, lon: LON + 0.0005 }]);
  assert.equal(near.z, 14);
  for (const [k, c] of near.cells.entries()) {
    const pt = k ? { lat: LAT + 0.0005, lon: LON + 0.0005 } : { lat: LAT, lon: LON };
    const tl = near.tiles[c.tile];
    assert.equal(tl.x * TERRAIN.size + (c.i % TERRAIN.size), Math.floor(lonToPx(pt.lon, 14)));
    assert.equal(tl.y * TERRAIN.size + Math.floor(c.i / TERRAIN.size), Math.floor(latToPx(pt.lat, 14)));
  }
  // Durban to Johannesburg, 100 samples: far too many tiles at zoom 14, so the zoom drops.
  const long = Array.from({ length: 100 }, (_, i) => ({ lat: -29.86 + (3.66 * i) / 99, lon: 31.03 - (3.0 * i) / 99 }));
  const far = pointPlan(long);
  assert.ok(far.z < 14 && far.tiles.length <= 24, `${far.z}: ${far.tiles.length}`);
  assert.equal(far.cells.length, 100);
});
