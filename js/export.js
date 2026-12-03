// File writers for a selected parcel: GeoJSON, KML, DXF (Lo coordinates)
// and CSV. Pure functions returning strings.

import { boundarySchedule, loZone, fmtAngle } from './geo.js';

const signedArea = (ring) => {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
  return s / 2; // positive = clockwise in lon/lat
};

function pointInRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const closed = (r) => (r.length && (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1]) ? [...r, r[0]] : r);

/**
 * ArcGIS rings (outer clockwise, holes anticlockwise) to an RFC 7946
 * geometry (outer anticlockwise, holes clockwise).
 */
export function ringsToGeoJSON(rings) {
  const outers = [], holes = [];
  for (const r of rings.map(closed)) (signedArea(r) > 0 ? outers : holes).push(r);
  if (!outers.length) outers.push(...holes.splice(0));
  const polys = outers.map((o) => [o.slice().reverse()]);
  for (const h of holes) {
    const idx = outers.findIndex((o) => pointInRing(h[0], o));
    (polys[idx >= 0 ? idx : 0]).push(h.slice().reverse());
  }
  return polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
}

export function toGeoJSON(parcel) {
  return JSON.stringify(
    {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { description: parcel.title, sg_code: parcel.attributes.ID || null, ...parcel.attributes, source: 'Chief Surveyor-General, DLRRD' },
          geometry: ringsToGeoJSON(parcel.rings),
        },
      ],
    },
    null,
    1,
  );
}

const xml = (s) => String(s ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);

export function toKML(parcel) {
  const geo = ringsToGeoJSON(parcel.rings);
  const polys = geo.type === 'Polygon' ? [geo.coordinates] : geo.coordinates;
  const ring = (r) => r.map(([lon, lat]) => `${lon.toFixed(8)},${lat.toFixed(8)},0`).join(' ');
  const polyKml = (p) =>
    `<Polygon><tessellate>1</tessellate><outerBoundaryIs><LinearRing><coordinates>${ring(p[0])}</coordinates></LinearRing></outerBoundaryIs>` +
    p.slice(1).map((h) => `<innerBoundaryIs><LinearRing><coordinates>${ring(h)}</coordinates></LinearRing></innerBoundaryIs>`).join('') +
    `</Polygon>`;
  const geom = polys.length === 1 ? polyKml(polys[0]) : `<MultiGeometry>${polys.map(polyKml).join('')}</MultiGeometry>`;
  const rows = Object.entries(parcel.attributes)
    .filter(([, v]) => v !== null && v !== '' && v !== ' ')
    .map(([k, v]) => `<Data name="${xml(k)}"><value>${xml(v)}</value></Data>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
<Document>
<name>${xml(parcel.title)}</name>
<Style id="parcel"><LineStyle><color>ff0000ff</color><width>3</width></LineStyle><PolyStyle><color>330000ff</color></PolyStyle></Style>
<Placemark>
<name>${xml(parcel.title)}</name>
<description>${xml(`SG code ${parcel.attributes.ID || '–'}. Source: Chief Surveyor-General, DLRRD. Not for survey or legal use.`)}</description>
<styleUrl>#parcel</styleUrl>
<ExtendedData>${rows}</ExtendedData>
${geom}
</Placemark>
</Document>
</kml>
`;
}

/**
 * AutoCAD R12 DXF in Lo coordinates. Following South African CAD practice the
 * drawing uses x = -Y and y = -X, so north is up and east is right.
 */
export function toDXF(parcel) {
  const cm = loZone(parcel.rings[0][0][0]);
  const out = [];
  const g = (code, value) => out.push(String(code), String(value));
  const num = (v) => v.toFixed(3);

  g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1009'); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LTYPE'); g(70, 1);
  g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, 0); g(3, 'Solid line'); g(72, 65); g(73, 0); g(40, '0.0');
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, 3);
  for (const [name, colour] of [['BOUNDARY', 1], ['VERTEX_LABELS', 7], ['INFO', 8]]) {
    g(0, 'LAYER'); g(2, name); g(70, 0); g(62, colour); g(6, 'CONTINUOUS');
  }
  g(0, 'ENDTAB'); g(0, 'ENDSEC');

  g(0, 'SECTION'); g(2, 'ENTITIES');
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  parcel.rings.forEach((ring) => {
    const sched = boundarySchedule(ring, cm);
    g(0, 'POLYLINE'); g(8, 'BOUNDARY'); g(66, 1); g(10, '0.0'); g(20, '0.0'); g(30, '0.0'); g(70, 1);
    for (const v of sched.vertices) {
      const x = -v.y, y = -v.x;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      g(0, 'VERTEX'); g(8, 'BOUNDARY'); g(10, num(x)); g(20, num(y)); g(30, '0.0');
    }
    g(0, 'SEQEND'); g(8, 'BOUNDARY');
  });
  const size = Math.max(maxX - minX, maxY - minY);
  const h = Math.max(0.2, Math.min(50, size / 60));
  boundarySchedule(parcel.rings[0], cm).vertices.forEach((v) => {
    g(0, 'TEXT'); g(8, 'VERTEX_LABELS'); g(10, num(-v.y + h * 0.4)); g(20, num(-v.x + h * 0.4)); g(30, '0.0'); g(40, h.toFixed(3)); g(1, v.label);
  });
  const notes = [
    parcel.title,
    `SG code ${parcel.attributes.ID || '-'}`,
    `Lo${cm} Hartebeesthoek94, drawn as x = -Y, y = -X (metres)`,
    'Source: Chief Surveyor-General digital cadastre. Not for survey or legal use.',
  ];
  notes.forEach((t, i) => {
    g(0, 'TEXT'); g(8, 'INFO'); g(10, num(minX)); g(20, num(minY - h * 2 * (i + 1.5))); g(30, '0.0'); g(40, h.toFixed(3));
    g(1, t.replace(/[^\x20-\x7e]/g, '-'));
  });
  g(0, 'ENDSEC'); g(0, 'EOF');
  return out.join('\r\n') + '\r\n';
}

const csvCell = (v) => {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Boundary schedule as CSV (machine-readable: decimal point, no grouping). */
export function toCSV(parcel) {
  const cm = loZone(parcel.rings[0][0][0]);
  const lines = [];
  const row = (...cells) => lines.push(cells.map(csvCell).join(','));
  row('Description', parcel.title);
  row('SG code', parcel.attributes.ID || '');
  row('Coordinate system', `Lo${cm} (Hartebeesthoek94); Y positive west; X positive south`);
  row('Source', 'Chief Surveyor-General digital cadastre - not for survey or legal use');
  row();
  parcel.rings.forEach((ring, ri) => {
    const s = boundarySchedule(ring, cm);
    if (parcel.rings.length > 1) row(`Ring ${ri + 1}`);
    row('Vertex', 'Latitude', 'Longitude', `Y (Lo${cm})`, `X (Lo${cm})`);
    s.vertices.forEach((v) => row(v.label, v.lat.toFixed(8), v.lon.toFixed(8), v.y.toFixed(3), v.x.toFixed(3)));
    row();
    row('Side', 'Length (m, Lo grid)', 'Direction (Lo, from grid south)', 'Bearing (from grid north)');
    s.sides.forEach((d) => row(`${d.from}${d.to}`, d.length.toFixed(2), fmtAngle(d.direction), fmtAngle(d.bearing)));
    row();
  });
  return lines.join('\r\n') + '\r\n';
}

/** Saved properties list as CSV. */
export function savedToCSV(items) {
  const lines = [['Description', 'SG code', 'Latitude', 'Longitude', 'Saved'].join(',')];
  for (const it of items) {
    lines.push([it.title, it.id, it.lat.toFixed(7), it.lon.toFixed(7), new Date(it.savedAt).toISOString().slice(0, 10)].map(csvCell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

export function safeFileName(title, code) {
  const base = String(title || 'parcel').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  return code ? `${base}_${code}` : base;
}
