// My map: features the user draws, imports or copies from a parcel during a
// visit. Measurements, file writers (KML, GeoJSON, GPX, DXF in Lo, CSV) and
// readers (KML, KMZ, GeoJSON, GPX, CSV). Pure functions: nothing is stored.

import { geodesicDistance, polygonArea, toLo, loZone, loScale, gridBearing, fmtLength, fmtArea, fmtNum } from './geo.js';
import { clipPolygonGeometry } from './project-data.js';

// Categorical palette, assigned to new features in this fixed order.
export const COLOURS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#e24d8b', '#008a17', '#6a4ce2', '#ec4647'];
export const KINDS = ['point', 'line', 'polygon', 'circle'];
export const MAX_IMPORT_FEATURES = 5000;
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;
// The ring below stays within 0,01 % of the radius up to here; beyond it a circle is no longer a site tool.
export const MAX_RADIUS = 100000;
const R_EARTH = 6371008.8;
const WGS84_A = 6378137;
const WGS84_E2 = 0.00669438;
const RAD = Math.PI / 180;

/** '#rrggbb' in lower case, from '#rgb' or '#rrggbb'; null for anything else. The colour ends up in markup. */
export function hexColour(c) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(c ?? '').trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join('') : m[1];
  return `#${h.toLowerCase()}`;
}

let seq = 0;
/** A feature: kind, name, notes, colour, a GeoJSON geometry and, for circles, a radius in metres. */
export function makeFeature(kind, geometry, { name = '', notes = '', color, radius, source = 'drawn' } = {}, index = 0) {
  seq += 1;
  return {
    id: `f${Date.now().toString(36)}${seq}`, kind, name, notes, color: hexColour(color) || COLOURS[index % COLOURS.length],
    geometry, radius: kind === 'circle' ? radius : undefined, source, visible: true,
  };
}

const kindOf = (type) => ({ Point: 'point', LineString: 'line', MultiLineString: 'line', Polygon: 'polygon', MultiPolygon: 'polygon' })[type];

/** Lines of a line or polygon feature as arrays of [lon, lat]. */
export function partsOf(f) {
  const g = f.geometry;
  if (g.type === 'LineString') return [g.coordinates];
  if (g.type === 'MultiLineString' || g.type === 'Polygon') return g.coordinates;
  if (g.type === 'MultiPolygon') return g.coordinates.flat();
  return [];
}

const outerRings = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);
const open = (r) => (r.length > 1 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1] ? r.slice(0, -1) : r);
const dist = (a, b) => geodesicDistance(a[1], a[0], b[1], b[0]);

/**
 * A circle as a closed ring of n points, offset with the ellipsoid's radii of
 * curvature at the centre: within 0,01 % of the radius up to MAX_RADIUS.
 */
export function circleRing(lon, lat, radius, n = 72) {
  const s2 = Math.sin(lat * RAD) ** 2;
  const M = (WGS84_A * (1 - WGS84_E2)) / (1 - WGS84_E2 * s2) ** 1.5; // north-south
  const N = WGS84_A / Math.sqrt(1 - WGS84_E2 * s2); // east-west
  const ring = [];
  for (let i = 0; i < n; i++) {
    const b = (2 * Math.PI * i) / n;
    const lat2 = lat + (radius * Math.cos(b)) / M / RAD;
    const lon2 = lon + (radius * Math.sin(b)) / (N * Math.cos(((lat + lat2) / 2) * RAD)) / RAD;
    ring.push([+lon2.toFixed(7), +lat2.toFixed(7)]);
  }
  ring.push(ring[0]);
  return ring;
}

/** The geometry to export: circles become polygons. */
export function exportGeometry(f) {
  if (f.kind === 'circle') return { type: 'Polygon', coordinates: [circleRing(...f.geometry.coordinates, f.radius)] };
  return f.geometry;
}

/** Segments of a path: ellipsoid length and Lo grid bearing from north. */
export function segments(coords, cm = loZone(coords[0][0])) {
  const out = [];
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1], b = coords[i];
    out.push({ from: i, to: i + 1, length: dist(a, b), bearing: gridBearing(toLo(a[1], a[0], cm), toLo(b[1], b[0], cm)) });
  }
  return out;
}

/** Measurements of a feature, in metres and square metres. */
export function measure(f) {
  const g = f.geometry;
  if (f.kind === 'point') {
    const [lon, lat] = g.coordinates;
    return { lat, lon, lo: toLo(lat, lon) };
  }
  if (f.kind === 'circle') {
    const [lon, lat] = g.coordinates;
    const r = f.radius;
    // Spherical cap area: exact on the sphere, within 0,5 % of the ellipsoid in South Africa.
    const area = 2 * Math.PI * R_EARTH * R_EARTH * (1 - Math.cos(r / R_EARTH));
    return { lat, lon, radius: r, area, perimeter: 2 * Math.PI * R_EARTH * Math.sin(r / R_EARTH) };
  }
  if (f.kind === 'line') {
    const parts = partsOf(f);
    const length = parts.reduce((s, p) => s + p.slice(1).reduce((t, c, i) => t + dist(p[i], c), 0), 0);
    return { length, vertices: parts.reduce((s, p) => s + p.length, 0) };
  }
  const polys = outerRings(g);
  let area = 0, gridArea = 0, perimeter = 0;
  for (const rings of polys) {
    area += polygonArea(rings);
    gridArea += polygonArea(rings, { grid: true });
    for (const r of rings) perimeter += r.slice(1).reduce((t, c, i) => t + dist(r[i], c), 0);
  }
  return { area, gridArea, perimeter, vertices: polys.reduce((s, rs) => s + rs.reduce((t, r) => t + open(r).length, 0), 0) };
}

/** One line of text for lists: "1,234 km", "2,5000 ha", a radius or the Lo position. */
export function summary(f, m = measure(f)) {
  if (f.kind === 'point') return `${fmtNum(m.lat, 6)}; ${fmtNum(m.lon, 6)}`;
  if (f.kind === 'line') return fmtLength(m.length);
  if (f.kind === 'circle') return `r ${fmtLength(m.radius)} · ${fmtArea(m.area)}`;
  return fmtArea(m.area);
}

/** Totals for the list footer. */
export function totals(features) {
  const t = { count: features.length, length: 0, area: 0 };
  for (const f of features) {
    const m = measure(f);
    if (f.kind === 'line') t.length += m.length;
    if (f.kind === 'polygon' || f.kind === 'circle') t.area += m.area;
  }
  return t;
}

const r7 = (c) => [+c[0].toFixed(7), +c[1].toFixed(7)];

/**
 * A feature cut at a project boundary (a clipper from makeClipper): points
 * inside, lines and polygons cut at the boundary, a circle kept whole when it
 * is wholly inside. A polygon whose holes cross the boundary keeps only its
 * boundary lines. Null when nothing is inside.
 */
export function clipFeature(f, clip) {
  const g = f.geometry;
  if (f.kind === 'point') return clip.inside(g.coordinates) ? f : null;
  if (f.kind === 'line') {
    const parts = partsOf(f).flatMap((p) => clip.clipLine(p)).map((p) => p.map(r7));
    if (!parts.length) return null;
    return { ...f, geometry: parts.length === 1 ? { type: 'LineString', coordinates: parts[0] } : { type: 'MultiLineString', coordinates: parts } };
  }
  if (f.kind === 'circle' && circleRing(...g.coordinates, f.radius).every((p) => clip.inside(p))) return f;
  const r = clipPolygonGeometry(exportGeometry(f), clip);
  if (r.lines) {
    if (!r.lines.length) return null;
    return { ...f, kind: 'line', radius: undefined, geometry: { type: 'MultiLineString', coordinates: r.lines.map((l) => l.map(r7)) } };
  }
  if (!r.polygons.length) return null;
  return { ...f, kind: 'polygon', radius: undefined, geometry: r.polygons.length === 1 ? { type: 'Polygon', coordinates: r.polygons[0] } : { type: 'MultiPolygon', coordinates: r.polygons } };
}

/** Bounds [[south, west], [north, east]] of a feature, for zooming. */
export function bounds(f) {
  const g = exportGeometry(f);
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const walk = (c) => (typeof c[0] === 'number' ? (w = Math.min(w, c[0]), e = Math.max(e, c[0]), s = Math.min(s, c[1]), n = Math.max(n, c[1])) : c.forEach(walk));
  walk(g.coordinates);
  return [[s, w], [n, e]];
}

// ---------------------------------------------------------------- elevation

export const ELEVATION_API = 'https://api.open-meteo.com/v1/elevation';
export const ELEVATION_MAX = 100; // coordinates per request

/** n points spaced evenly along a path, each with its distance from the start. */
export function samplesAlong(coords, n = ELEVATION_MAX) {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + dist(coords[i - 1], coords[i]));
  const total = cum.at(-1);
  if (!total) return [{ lon: coords[0][0], lat: coords[0][1], d: 0 }];
  const out = [];
  let j = 1;
  for (let k = 0; k < n; k++) {
    const d = (total * k) / (n - 1);
    while (j < cum.length - 1 && cum[j] < d) j++;
    const seg = cum[j] - cum[j - 1];
    const t = seg ? (d - cum[j - 1]) / seg : 0;
    const a = coords[j - 1], b = coords[j];
    out.push({ lon: a[0] + (b[0] - a[0]) * t, lat: a[1] + (b[1] - a[1]) * t, d });
  }
  return out;
}

export const elevationURL = (pts) =>
  `${ELEVATION_API}?latitude=${pts.map((p) => p.lat.toFixed(5)).join(',')}&longitude=${pts.map((p) => p.lon.toFixed(5)).join(',')}`;

/** Lowest, highest, total climb and descent of a profile; a 1 m dead band keeps DEM noise out of the totals. */
export function profileStats(elev) {
  let gain = 0, loss = 0, ref = elev[0];
  for (const z of elev.slice(1)) {
    if (z - ref >= 1) { gain += z - ref; ref = z; } else if (ref - z >= 1) { loss += ref - z; ref = z; }
  }
  return { min: Math.min(...elev), max: Math.max(...elev), gain, loss, start: elev[0], end: elev.at(-1) };
}

// ---------------------------------------------------------------- writers

const xml = (s) => String(s ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);
const ll = (c) => `${+c[0].toFixed(7)},${+c[1].toFixed(7)}`;

/** Measurements as plain text, for descriptions and file properties. */
export function measureText(f, m = measure(f)) {
  if (f.kind === 'point') return `Lo${m.lo.lo} Y ${m.lo.y.toFixed(2)} X ${m.lo.x.toFixed(2)}`;
  if (f.kind === 'line') return `Length ${fmtLength(m.length)}`;
  if (f.kind === 'circle') return `Radius ${fmtLength(m.radius)}, area ${fmtArea(m.area)}`;
  return `Area ${fmtArea(m.area)}, perimeter ${fmtLength(m.perimeter)}`;
}

const kmlColour = (hex, alpha) => `${alpha}${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`;

function kmlGeometry(g) {
  const coords = (r) => `<coordinates>${r.map(ll).join(' ')}</coordinates>`;
  const poly = (rings) => `<Polygon><outerBoundaryIs><LinearRing>${coords(rings[0])}</LinearRing></outerBoundaryIs>${rings.slice(1).map((r) => `<innerBoundaryIs><LinearRing>${coords(r)}</LinearRing></innerBoundaryIs>`).join('')}</Polygon>`;
  if (g.type === 'Point') return `<Point>${coords([g.coordinates])}</Point>`;
  if (g.type === 'LineString') return `<LineString><tessellate>1</tessellate>${coords(g.coordinates)}</LineString>`;
  if (g.type === 'MultiLineString') return `<MultiGeometry>${g.coordinates.map((l) => `<LineString><tessellate>1</tessellate>${coords(l)}</LineString>`).join('')}</MultiGeometry>`;
  if (g.type === 'Polygon') return poly(g.coordinates);
  return `<MultiGeometry>${g.coordinates.map(poly).join('')}</MultiGeometry>`;
}

/**
 * KML of the features and, for a project, folders for the project area,
 * contours (named by elevation) and parcels.
 */
export function toSessionKML(features, extra = {}) {
  const { title = 'Bheka – my map', area, contours, parcels = [] } = typeof extra === 'string' ? { title: extra } : extra;
  const colours = [...new Set(features.map((f) => f.color))];
  const styles = colours.map((c, i) => `<Style id="s${i}"><IconStyle><color>${kmlColour(c, 'ff')}</color></IconStyle><LineStyle><color>${kmlColour(c, 'ff')}</color><width>3</width></LineStyle><PolyStyle><color>${kmlColour(c, '40')}</color></PolyStyle></Style>`);
  const marks = features.map((f) => {
    const desc = [f.notes, measureText(f)].filter(Boolean).join('\n');
    // The description also carries the measurements; these fields let a re-import restore notes and circles exactly.
    const data = { kind: f.kind, notes: f.notes || '' };
    if (f.kind === 'circle') Object.assign(data, { radius_m: f.radius.toFixed(2), centre_lon: f.geometry.coordinates[0], centre_lat: f.geometry.coordinates[1] });
    const ext = `<ExtendedData>${Object.entries(data).map(([k, v]) => `<Data name="${k}"><value>${xml(v)}</value></Data>`).join('')}</ExtendedData>`;
    return `<Placemark><name>${xml(f.name)}</name><description>${xml(desc)}</description><styleUrl>#s${colours.indexOf(f.color)}</styleUrl>${ext}${kmlGeometry(exportGeometry(f))}</Placemark>`;
  });
  const folder = (name, items) => (items.length ? `<Folder><name>${xml(name)}</name>\n${items.join('\n')}\n</Folder>` : '');
  const project = [];
  if (area) {
    styles.push(`<Style id="area"><LineStyle><color>ff1b2016</color><width>3</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>`);
    project.push(folder('Project area', [`<Placemark><name>Project area</name><description>${xml(`Area ${fmtArea(polygonArea([area]))}`)}</description><styleUrl>#area</styleUrl>${kmlGeometry({ type: 'Polygon', coordinates: [area] })}</Placemark>`]));
  }
  if (contours?.lines.length) {
    styles.push(`<Style id="cMinor"><LineStyle><color>${kmlColour(CONTOUR_COLOUR, 'b0')}</color><width>1</width></LineStyle></Style>`, `<Style id="cMajor"><LineStyle><color>${kmlColour(CONTOUR_COLOUR, 'ff')}</color><width>2</width></LineStyle></Style>`);
    project.push(folder(`Contours (${contours.interval} m)`, contours.lines.map((l) => `<Placemark><name>${l.z} m</name><styleUrl>#${l.index ? 'cMajor' : 'cMinor'}</styleUrl><LineString><tessellate>1</tessellate><coordinates>${l.coords.map(ll).join(' ')}</coordinates></LineString></Placemark>`)));
  }
  if (parcels.length) {
    styles.push(`<Style id="parcel"><LineStyle><color>${kmlColour(PARCEL_COLOUR, 'ff')}</color><width>2</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>`);
    project.push(folder('Parcels', parcels.map((p) => `<Placemark><name>${xml(p.name)}</name><description>${xml(p.code ? `SG ${p.code}` : '')}</description><styleUrl>#parcel</styleUrl>${kmlGeometry(p.geometry)}</Placemark>`)));
  }
  const body = project.length ? [folder('My map', marks), ...project].filter(Boolean).join('\n') : marks.join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(title)}</name>\n${styles.join('\n')}\n${body}\n</Document></kml>\n`;
}

export function toSessionGeoJSON(features, { area, contours, parcels = [] } = {}) {
  const project = !!(area || contours || parcels.length);
  const out = features.map((f) => {
    const m = measure(f);
    const props = { name: f.name, notes: f.notes || undefined, kind: f.kind, stroke: f.color };
    if (project) props.layer = 'my_map';
    if (f.kind === 'circle') Object.assign(props, { radius_m: +m.radius.toFixed(2), centre_lon: m.lon, centre_lat: m.lat, area_m2: +m.area.toFixed(2) });
    if (f.kind === 'line') props.length_m = +m.length.toFixed(2);
    if (f.kind === 'polygon') Object.assign(props, { area_m2: +m.area.toFixed(2), lo_grid_area_m2: +m.gridArea.toFixed(2), perimeter_m: +m.perimeter.toFixed(2) });
    return { type: 'Feature', properties: props, geometry: exportGeometry(f) };
  });
  if (area) out.push({ type: 'Feature', properties: { name: 'Project area', layer: 'project_area', area_m2: +polygonArea([area]).toFixed(2) }, geometry: { type: 'Polygon', coordinates: [area] } });
  for (const l of contours?.lines || []) out.push({ type: 'Feature', properties: { layer: 'contour', elevation_m: l.z, index: l.index }, geometry: { type: 'LineString', coordinates: l.coords } });
  for (const p of parcels) out.push({ type: 'Feature', properties: { name: p.name, layer: 'parcel', sg_code: p.code || undefined }, geometry: p.geometry });
  // Contour sets are large: one feature per line keeps the file readable without indenting.
  return JSON.stringify({ type: 'FeatureCollection', features: out }, null, contours?.lines.length ? 0 : 1);
}

/** GPX of the features, with the project area as a track. Contours and parcels are left out. */
export function toGPX(features, { area } = {}) {
  const pt = (tag, c) => `<${tag} lat="${+c[1].toFixed(7)}" lon="${+c[0].toFixed(7)}"/>`;
  const out = ['<?xml version="1.0" encoding="UTF-8"?>', '<gpx version="1.1" creator="Bheka" xmlns="http://www.topografix.com/GPX/1/1">'];
  // GPX 1.1 wants every waypoint before the first track.
  const ordered = [...features.filter((f) => f.kind === 'point'), ...features.filter((f) => f.kind !== 'point')];
  for (const f of ordered) {
    const g = exportGeometry(f);
    const meta = `<name>${xml(f.name)}</name>${f.notes ? `<desc>${xml(f.notes)}</desc>` : ''}`;
    if (g.type === 'Point') {
      const [lon, lat] = g.coordinates;
      out.push(`<wpt lat="${+lat.toFixed(7)}" lon="${+lon.toFixed(7)}">${meta}</wpt>`);
    } else {
      const segs = g.type === 'LineString' ? [g.coordinates] : g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiLineString' ? g.coordinates : g.coordinates.map((p) => p[0]);
      out.push(`<trk>${meta}${segs.map((s) => `<trkseg>${s.map((c) => pt('trkpt', c)).join('')}</trkseg>`).join('')}</trk>`);
    }
  }
  if (area) out.push(`<trk><name>Project area</name><trkseg>${area.map((c) => pt('trkpt', c)).join('')}</trkseg></trk>`);
  out.push('</gpx>');
  return out.join('\n') + '\n';
}

const csvCell = (v) => {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One row per vertex, with Lo coordinates in the zone of the first feature. */
export function toSessionCSV(features, { area } = {}) {
  if (area) features = [...features, { name: 'Project area', kind: 'polygon', notes: '', geometry: { type: 'Polygon', coordinates: [area] } }];
  const cm = area ? loZone(area[0][0]) : features.length ? loZone(firstCoord(features[0])[0]) : 31;
  const rows = [['Feature', 'Kind', 'Part', 'Vertex', 'Latitude', 'Longitude', `Lo${cm} Y`, `Lo${cm} X`, 'Notes']];
  for (const f of features) {
    const parts = f.kind === 'point' || f.kind === 'circle' ? [[f.geometry.coordinates]] : partsOf(f).map((p) => (f.kind === 'polygon' ? open(p) : p));
    parts.forEach((p, pi) => p.forEach((c, vi) => {
      const lo = toLo(c[1], c[0], cm);
      rows.push([f.name, f.kind === 'circle' ? `circle r=${f.radius.toFixed(2)} m` : f.kind, pi + 1, vi + 1, c[1].toFixed(7), c[0].toFixed(7), lo.y.toFixed(2), lo.x.toFixed(2), vi === 0 && pi === 0 ? f.notes : '']);
    }));
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

const firstCoord = (f) => (f.geometry.type === 'Point' ? f.geometry.coordinates : partsOf(f)[0][0]);

/** The Lo zone most features fall in, and whether any fall in another. */
export function sessionZone(features) {
  const counts = new Map();
  for (const f of features) { const z = loZone(firstCoord(f)[0]); counts.set(z, (counts.get(z) || 0) + 1); }
  const [lo] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] || [31];
  return { lo, mixed: counts.size > 1 };
}

const DXF_LAYERS = [['POINTS', 1], ['LINES', 5], ['POLYGONS', 3], ['CIRCLES', 6], ['LABELS', 7], ['INFO', 8],
  ['PROJECT_AREA', 2], ['CONTOUR_MINOR', 8], ['CONTOUR_MAJOR', 34], ['CONTOUR_LABELS', 34], ['PARCELS', 6], ['PARCEL_LABELS', 6]];
export const CONTOUR_COLOUR = '#a0522d';
export const PARCEL_COLOUR = '#6a4ce2';

/**
 * Plain DXF (R12) in Lo coordinates, drawn as x = -Y, y = -X so that north is up,
 * the same convention as the parcel download. Circles are true CIRCLE entities
 * with the radius on the grid.
 */
export function toSessionDXF(features, { area, contours, parcels = [] } = {}) {
  const cm = area ? loZone(area[0][0]) : sessionZone(features).lo;
  const out = [];
  const g = (code, value) => out.push(String(code), String(value));
  const num = (v) => v.toFixed(3);
  const ascii = (s) => String(s ?? '').replace(/[^\x20-\x7e]/g, '-');
  const xy = (c) => { const p = toLo(c[1], c[0], cm); return [-p.y, -p.x]; };

  g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1009'); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LTYPE'); g(70, 1);
  g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, 0); g(3, 'Solid line'); g(72, 65); g(73, 0); g(40, '0.0');
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, DXF_LAYERS.length);
  for (const [name, colour] of DXF_LAYERS) { g(0, 'LAYER'); g(2, name); g(70, 0); g(62, colour); g(6, 'CONTINUOUS'); }
  g(0, 'ENDTAB'); g(0, 'ENDSEC');

  g(0, 'SECTION'); g(2, 'ENTITIES');
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const grow = ([x, y]) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); };
  const poly = (layer, pts, closed) => {
    g(0, 'POLYLINE'); g(8, layer); g(66, 1); g(10, '0.0'); g(20, '0.0'); g(30, '0.0'); g(70, closed ? 1 : 0);
    for (const c of pts) { const p = xy(c); grow(p); g(0, 'VERTEX'); g(8, layer); g(10, num(p[0])); g(20, num(p[1])); g(30, '0.0'); }
    g(0, 'SEQEND'); g(8, layer);
  };
  const labels = [];
  if (area) poly('PROJECT_AREA', area.slice(0, -1), true);
  const contourLabels = [];
  for (const l of contours?.lines || []) {
    // 3D polylines (flag 8) so CAD terrain tools read the elevation from every vertex.
    g(0, 'POLYLINE'); g(8, l.index ? 'CONTOUR_MAJOR' : 'CONTOUR_MINOR'); g(66, 1); g(10, '0.0'); g(20, '0.0'); g(30, '0.0'); g(70, 8);
    const pts = l.coords.map(xy);
    for (const p of pts) { grow(p); g(0, 'VERTEX'); g(8, l.index ? 'CONTOUR_MAJOR' : 'CONTOUR_MINOR'); g(10, num(p[0])); g(20, num(p[1])); g(30, num(l.z)); g(70, 32); }
    g(0, 'SEQEND'); g(8, l.index ? 'CONTOUR_MAJOR' : 'CONTOUR_MINOR');
    if (l.index && pts.length > 1) {
      const i = Math.floor((pts.length - 1) / 2);
      let a = (Math.atan2(pts[i + 1][1] - pts[i][1], pts[i + 1][0] - pts[i][0]) * 180) / Math.PI;
      if (a > 90) a -= 180; else if (a < -90) a += 180;
      contourLabels.push([pts[i], a, l.z]);
    }
  }
  for (const p of parcels) {
    const g2 = p.geometry;
    const rings = g2.type === 'Polygon' ? g2.coordinates : g2.type === 'MultiPolygon' ? g2.coordinates.flat() : [];
    rings.forEach((r) => poly('PARCELS', open(r), true));
    if (g2.type === 'MultiLineString') g2.coordinates.forEach((l) => poly('PARCELS', l, false));
    const first = rings[0]?.[0] || g2.coordinates?.[0]?.[0];
    if (first && p.name) labels.push([xy(first), p.name, 'PARCEL_LABELS']);
  }
  for (const f of features) {
    if (f.kind === 'point') {
      const p = xy(f.geometry.coordinates); grow(p);
      g(0, 'POINT'); g(8, 'POINTS'); g(10, num(p[0])); g(20, num(p[1])); g(30, '0.0');
      labels.push([p, f.name]);
    } else if (f.kind === 'circle') {
      const [lon, lat] = f.geometry.coordinates;
      const p = xy(f.geometry.coordinates);
      const r = f.radius * loScale(lat, lon, cm);
      grow([p[0] - r, p[1] - r]); grow([p[0] + r, p[1] + r]);
      g(0, 'CIRCLE'); g(8, 'CIRCLES'); g(10, num(p[0])); g(20, num(p[1])); g(30, '0.0'); g(40, num(r));
      labels.push([p, f.name]);
    } else {
      const parts = partsOf(f);
      parts.forEach((pt) => poly(f.kind === 'line' ? 'LINES' : 'POLYGONS', f.kind === 'polygon' ? open(pt) : pt, f.kind === 'polygon'));
      labels.push([xy(parts[0][0]), f.name]);
    }
  }
  if (!Number.isFinite(minX)) { minX = minY = maxX = maxY = 0; }
  const h = Math.max(0.2, Math.min(50, Math.max(maxX - minX, maxY - minY) / 80));
  for (const [[x, y], name, layer = 'LABELS'] of labels) {
    if (!name) continue;
    g(0, 'TEXT'); g(8, layer); g(10, num(x + h * 0.5)); g(20, num(y + h * 0.5)); g(30, '0.0'); g(40, h.toFixed(3)); g(1, ascii(name));
  }
  for (const [[x, y], angle, z] of contourLabels) {
    g(0, 'TEXT'); g(8, 'CONTOUR_LABELS'); g(10, num(x)); g(20, num(y)); g(30, num(z)); g(40, (h * 0.6).toFixed(3)); g(1, String(z)); g(50, angle.toFixed(2));
  }
  const info = [`Bheka - my map, ${features.length} features`, `Lo${cm} Hartebeesthoek94, drawn as x = -Y, y = -X (metres)`];
  if (area) info.push(`Project area ${ascii(fmtArea(polygonArea([area])))}; contents clipped to it`);
  if (contours?.lines.length) info.push(`Contours every ${contours.interval} m (index every ${contours.major} m) from ${contours.source}, 3D polylines; indicative only, not survey`);
  if (parcels.length) info.push(`${parcels.length} parcels from the Chief Surveyor-General digital cadastre`);
  info.push('For display and planning only, not for survey or legal use.');
  info
    .forEach((t, i) => { g(0, 'TEXT'); g(8, 'INFO'); g(10, num(minX)); g(20, num(minY - h * 2 * (i + 1.5))); g(30, '0.0'); g(40, h.toFixed(3)); g(1, ascii(t)); });
  g(0, 'ENDSEC'); g(0, 'EOF');
  return out.join('\r\n') + '\r\n';
}

// ---------------------------------------------------------------- readers

export class ImportError extends Error {}

const round7 = (c) => [+(+c[0]).toFixed(7), +(+c[1]).toFixed(7)];
const validCoord = (c) => Array.isArray(c) && Number.isFinite(+c[0]) && Number.isFinite(+c[1]) && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90;

/** Positions on the globe, rounded; the rest are counted in skip.n so the import can say so. */
function keepValid(coords, skip) {
  return coords.filter((c) => {
    if (validCoord(c)) return true;
    skip.n += 1;
    return false;
  }).map(round7);
}

/** A circle as toSessionKML and toSessionGeoJSON write it: kind, radius and centre, read through get(name). */
function circleOf(get) {
  if (get('kind') !== 'circle') return null;
  const r = Number(get('radius_m'));
  const c = [Number(get('centre_lon')), Number(get('centre_lat'))];
  if (!(r > 0 && r <= MAX_RADIUS) || !validCoord(c)) return null;
  return { geometry: { type: 'Point', coordinates: round7(c) }, radius: r };
}

/** Features from a GeoJSON object: multi-points and collections are split, altitudes dropped. */
export function fromGeoJSON(obj, skip = { n: 0 }) {
  const out = [];
  const add = (g, props = {}) => {
    if (!g) return;
    const name = String(props.name ?? props.Name ?? props.title ?? props.NAME ?? '');
    const notes = String(props.notes ?? props.description ?? props.desc ?? '');
    // simplestyle-spec colours; this site writes 'stroke'.
    const extra = { color: hexColour(props.stroke ?? props['marker-color'] ?? props.fill) || undefined };
    const circle = g.type === 'Polygon' ? circleOf((k) => props[k]) : null;
    if (circle) {
      out.push(['circle', circle.geometry, name, notes, { ...extra, radius: circle.radius }]);
      return;
    }
    const geo = (type, coordinates) => ({ type, coordinates });
    // depth 1 is a list of positions, 2 a list of those, and so on.
    const clean = (c, depth) => (depth > 1 ? c.map((x) => clean(x, depth - 1)) : keepValid(c, skip));
    const row = (kind, type, coordinates) => out.push([kind, geo(type, coordinates), name, notes, extra]);
    switch (g.type) {
      case 'Point':
        if (validCoord(g.coordinates)) row('point', 'Point', round7(g.coordinates));
        else skip.n += 1;
        break;
      case 'MultiPoint': clean(g.coordinates, 1).forEach((c) => row('point', 'Point', c)); break;
      case 'LineString': { const c = clean(g.coordinates, 1); if (c.length > 1) row('line', 'LineString', c); break; }
      case 'MultiLineString': { const c = clean(g.coordinates, 2).filter((l) => l.length > 1); if (c.length) row('line', 'MultiLineString', c); break; }
      case 'Polygon': { const c = clean(g.coordinates, 2).filter((r) => r.length > 2); if (c.length) row('polygon', 'Polygon', c); break; }
      case 'MultiPolygon': { const c = clean(g.coordinates, 3).map((p) => p.filter((r) => r.length > 2)).filter((p) => p.length); if (c.length) row('polygon', 'MultiPolygon', c); break; }
      case 'GeometryCollection': g.geometries.forEach((x) => add(x, props)); break;
      default: break;
    }
  };
  if (obj?.type === 'FeatureCollection') obj.features.forEach((f) => add(f.geometry, f.properties || {}));
  else if (obj?.type === 'Feature') add(obj.geometry, obj.properties || {});
  else add(obj);
  return out;
}

/** Points from CSV with latitude and longitude columns; semicolon files may use decimal commas. */
export function fromCSV(text, skip = { n: 0 }) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new ImportError('csvNoRows');
  const sep = (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ';' : lines[0].includes('\t') ? '\t' : ',';
  const split = (line) => {
    const cells = []; let cur = ''; let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === sep) { cells.push(cur); cur = ''; } else cur += ch;
    }
    cells.push(cur);
    return cells.map((c) => c.trim());
  };
  const head = split(lines[0]).map((h) => h.toLowerCase());
  const col = (...names) => head.findIndex((h) => names.includes(h));
  const iLat = col('lat', 'latitude', 'y_lat', 'breedtegraad');
  const iLon = col('lon', 'lng', 'long', 'longitude', 'x_lon', 'lengtegraad');
  if (iLat < 0 || iLon < 0) throw new ImportError('csvNoColumns');
  const iName = col('name', 'label', 'title', 'naam', 'description');
  const iNotes = col('notes', 'note', 'desc', 'comment');
  const num = (s) => (!s || !s.trim() ? NaN : Number(sep === ';' ? s.replace(/\s/g, '').replace(',', '.') : s));
  const out = [];
  for (const line of lines.slice(1)) {
    const c = split(line);
    const p = [num(c[iLon]), num(c[iLat])];
    if (!validCoord(p)) { skip.n += 1; continue; }
    out.push(['point', { type: 'Point', coordinates: round7(p) }, iName >= 0 ? c[iName] || '' : '', iNotes >= 0 ? c[iNotes] || '' : '']);
  }
  return out;
}

const KML_NS = 'http://www.opengis.net/kml/2.2';
const childText = (el, tag) => {
  for (const c of el.children) if (c.localName === tag) return c.textContent.trim();
  return '';
};
const childEl = (el, tag) => [...el.children].find((c) => c.localName === tag) || null;
const textOnly = (s) => s.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const kmlCoords = (s, skip) => keepValid(s.trim().split(/\s+/).filter(Boolean).map((t) => t.split(',').slice(0, 2).map(Number)), skip);

/** '#rrggbb' of a KML Style: its line colour, else its icon or fill colour. KML writes aabbggrr. */
function kmlStyleColour(style) {
  for (const tag of ['LineStyle', 'IconStyle', 'PolyStyle']) {
    const el = style && childEl(style, tag);
    const c = el ? childText(el, 'color') : '';
    if (/^[0-9a-f]{8}$/i.test(c)) return `#${c.slice(6, 8)}${c.slice(4, 6)}${c.slice(2, 4)}`.toLowerCase();
  }
  return undefined;
}

/** Shared styles by id; a StyleMap takes the colour of its normal style. */
function kmlStyles(doc) {
  const byId = new Map();
  for (const st of doc.getElementsByTagNameNS('*', 'Style')) if (st.getAttribute('id')) byId.set(st.getAttribute('id'), kmlStyleColour(st));
  for (const m of doc.getElementsByTagNameNS('*', 'StyleMap')) {
    const normal = [...m.getElementsByTagNameNS('*', 'Pair')].find((p) => childText(p, 'key') === 'normal');
    const url = normal ? childText(normal, 'styleUrl') : '';
    if (m.getAttribute('id') && url) byId.set(m.getAttribute('id'), byId.get(url.split('#').pop()));
  }
  return byId;
}

/** Features from a parsed KML document (from DOMParser). */
export function fromKML(doc, skip = { n: 0 }) {
  if (doc.getElementsByTagName('parsererror').length) throw new ImportError('badFile');
  const out = [];
  const styles = kmlStyles(doc);
  for (const pm of doc.getElementsByTagNameNS('*', 'Placemark')) {
    const name = childText(pm, 'name');
    const data = new Map();
    for (const d of pm.getElementsByTagNameNS('*', 'Data')) if (d.getAttribute('name')) data.set(d.getAttribute('name'), childText(d, 'value'));
    // This site's own files keep the notes apart from the measurements in the description.
    const notes = data.has('notes') ? data.get('notes') : textOnly(childText(pm, 'description'));
    const extra = { color: kmlStyleColour(childEl(pm, 'Style')) || styles.get(childText(pm, 'styleUrl').split('#').pop()) };
    const all = (tag) => [...pm.getElementsByTagNameNS('*', tag)];
    const coords = (el) => kmlCoords(el.getElementsByTagNameNS('*', 'coordinates')[0]?.textContent || '', skip);
    for (const p of all('Point')) {
      const c = coords(p);
      if (c.length) out.push(['point', { type: 'Point', coordinates: c[0] }, name, notes, extra]);
    }
    const lines = all('LineString').map(coords).filter((c) => c.length > 1);
    if (lines.length) out.push(['line', lines.length === 1 ? { type: 'LineString', coordinates: lines[0] } : { type: 'MultiLineString', coordinates: lines }, name, notes, extra]);
    const polys = all('Polygon').map((p) => {
      const ring = (sel) => [...p.getElementsByTagNameNS('*', sel)].map(coords);
      return [...ring('outerBoundaryIs'), ...ring('innerBoundaryIs')].filter((r) => r.length > 2);
    }).filter((p) => p.length);
    const circle = polys.length === 1 ? circleOf((k) => data.get(k)) : null;
    if (circle) out.push(['circle', circle.geometry, name, notes, { ...extra, radius: circle.radius }]);
    else if (polys.length) out.push(['polygon', polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys }, name, notes, extra]);
  }
  return out;
}

/** Features from a parsed GPX document: waypoints, routes and tracks. */
export function fromGPX(doc, skip = { n: 0 }) {
  if (doc.getElementsByTagName('parsererror').length) throw new ImportError('badFile');
  const out = [];
  const pt = (el) => [Number(el.getAttribute('lon') ?? NaN), Number(el.getAttribute('lat') ?? NaN)];
  const tags = (el, tag) => [...el.getElementsByTagNameNS('*', tag)];
  for (const w of tags(doc, 'wpt')) {
    const c = keepValid([pt(w)], skip);
    if (c.length) out.push(['point', { type: 'Point', coordinates: c[0] }, childText(w, 'name'), childText(w, 'desc')]);
  }
  for (const r of tags(doc, 'rte')) {
    const c = keepValid(tags(r, 'rtept').map(pt), skip);
    if (c.length > 1) out.push(['line', { type: 'LineString', coordinates: c }, childText(r, 'name'), childText(r, 'desc')]);
  }
  for (const t of tags(doc, 'trk')) {
    const segs = tags(t, 'trkseg').map((s) => keepValid(tags(s, 'trkpt').map(pt), skip)).filter((s) => s.length > 1);
    if (segs.length) out.push(['line', segs.length === 1 ? { type: 'LineString', coordinates: segs[0] } : { type: 'MultiLineString', coordinates: segs }, childText(t, 'name'), childText(t, 'desc')]);
  }
  return out;
}

/** The first .kml file in a KMZ (zip) archive, inflated with the browser's DecompressionStream. */
export async function kmlFromKMZ(buf) {
  const v = new DataView(buf);
  const u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new ImportError('badFile');
  let p = v.getUint32(eocd + 16, true);
  const entries = v.getUint16(eocd + 10, true);
  for (let n = 0; n < entries; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!/\.kml$/i.test(name)) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = u8.subarray(start, start + size);
    if (method === 0) return new TextDecoder().decode(data);
    if (method !== 8) throw new ImportError('badFile');
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).text();
  }
  throw new ImportError('badFile');
}

/**
 * Read an imported file into { rows, skipped }: rows of [kind, geometry, name, notes, { color, radius }],
 * and the number of coordinates left out because they are not on the globe.
 * parseXML turns text into a DOM Document (DOMParser in the browser).
 */
export async function readFile(name, buf, parseXML) {
  if (buf.byteLength > MAX_IMPORT_BYTES) throw new ImportError('tooBig');
  const ext = (name.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
  const text = () => new TextDecoder().decode(buf);
  const skip = { n: 0 };
  let rows;
  if (ext === 'kmz') rows = fromKML(parseXML(await kmlFromKMZ(buf)), skip);
  else if (ext === 'kml') rows = fromKML(parseXML(text()), skip);
  else if (ext === 'gpx') rows = fromGPX(parseXML(text()), skip);
  else if (ext === 'geojson' || ext === 'json') {
    try { rows = fromGeoJSON(JSON.parse(text()), skip); } catch (e) { if (e instanceof ImportError) throw e; throw new ImportError('badFile'); }
  } else if (ext === 'csv' || ext === 'txt') rows = fromCSV(text(), skip);
  else throw new ImportError('badType');
  if (!rows.length) throw new ImportError(skip.n ? 'allInvalid' : 'nothingFound');
  if (rows.length > MAX_IMPORT_FEATURES) throw new ImportError('tooMany');
  return { rows: rows.map(([kind, geometry, n, notes, extra = {}]) => [kind || kindOf(geometry.type), geometry, n, notes, extra]), skipped: skip.n };
}
