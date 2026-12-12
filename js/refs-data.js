// Reference layer sets (KwaZulu-Natal, the other eight provinces, the SADC region):
// where their files are, which parts or cells of a layer the view needs and how to
// decode them, styles, popup rows, and the geometry tests that tell the property card
// which areas and lines are at a point.
// Pure functions only, so they can be tested without a browser.

import { pointInGeometry } from './procurement-data.js';
import { OSM_CREDIT } from './config.js';

/**
 * The sets, in the order the Layers tab shows them. A point layer is one file, or, when
 * its catalogue entry lists parts (one per province or country), one file per part.
 * Line and area layers are tiled (tools/tiles/tile.py): <layer>/index.json lists levels
 * by map zoom, each either one file per part (level a) or a grid of cells, and the
 * last level holds every feature at full detail with its attributes.
 */
export const REF_SETS = [
  { id: 'kzn', dir: 'data/kzn', settingsKey: 'kzn.on' },
  { id: 'sa', dir: 'data/sa', settingsKey: 'sa.on' },
  { id: 'sadc', dir: 'data/sadc', settingsKey: 'sadc.on' },
];
export const refSet = (id) => REF_SETS.find((s) => s.id === id);
export const indexUrl = (set) => `${set.dir}/index.json`;
// The catalogue's version goes on every other data URL, so a cached file is kept until it changes.
const versioned = (url, version) => (version ? `${url}?v=${version}` : url);
export const partUrl = (set, layer, part = null, version = null) => versioned(part ? `${set.dir}/${layer.id}/${part.id}.json` : `${set.dir}/${layer.id}.json`, version);
export const levelsUrl = (set, layer, version = null) => versioned(`${set.dir}/${layer.id}/index.json`, version);
export const fileUrl = (set, layer, file, version = null) => versioned(`${set.dir}/${layer.id}/${file.path}`, version);

/** The level drawn at a zoom: the last one that starts at or below it; null below the first. */
export const levelFor = (levels, zoom) => levels.filter((l) => l.zoom <= zoom).at(-1) || null;

/** The files of a level that meet a [west, south, east, north] box: { key, path, box }, box null for a part. */
export function levelFiles(level, view) {
  if (level.parts) {
    return level.parts.filter((p) => boxesMeet(p.bbox, view)).map((p) => ({ key: `${level.id}/${p.id}`, path: `${level.id}/${p.id}.json`, box: null }));
  }
  const g = level.grid;
  const out = [];
  for (const [x, y] of level.cells) {
    const box = [x * g, y * g, (x + 1) * g, (y + 1) * g];
    if (boxesMeet(box, view)) out.push({ key: `${level.id}/${x}_${y}`, path: `${level.id}/${x}_${y}.json`, box });
  }
  return out;
}

/** A tiled file's geometry, whose rings and lines are integer steps of 1/scale, as GeoJSON. */
export function decodeGeometry({ type, coordinates }, scale) {
  const line = (flat) => {
    const out = new Array(flat.length / 2);
    let x = 0; let y = 0;
    for (let i = 0; i < flat.length; i += 2) {
      x += flat[i]; y += flat[i + 1];
      out[i / 2] = [x / scale, y / scale];
    }
    return out;
  };
  const walk = (c) => (!c.length || typeof c[0] === 'number' ? line(c) : c.map(walk));
  return { type, coordinates: walk(coordinates) };
}

/** GeoJSON features of a tiled file. Pieces of one source feature share its id. */
export const decodeFile = (file) => file.features.map((f) => ({
  type: 'Feature', id: f.id, properties: f.properties, geometry: decodeGeometry(f, file.scale),
}));

/**
 * The outline of an area as lines, leaving out the edges that the cut along a cell's
 * sides made, which are not boundaries. `box` is the cell, null for an uncut part.
 */
export function outlineOf(geometry, box) {
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  const onSide = (a, b) => !!box && ((a[0] === b[0] && (a[0] === box[0] || a[0] === box[2])) || (a[1] === b[1] && (a[1] === box[1] || a[1] === box[3])));
  const lines = [];
  for (const rings of polys) {
    for (const ring of rings) {
      let run = [ring[0]];
      for (let i = 1; i < ring.length; i++) {
        if (onSide(ring[i - 1], ring[i])) {
          if (run.length > 1) lines.push(run);
          run = [ring[i]];
        } else run.push(ring[i]);
      }
      if (run.length > 1) lines.push(run);
    }
  }
  return { type: 'MultiLineString', coordinates: lines };
}

/**
 * Whole features from the pieces of the full-detail level: one per id, its geometry
 * every piece together (cells do not overlap, so areas and lengths add up).
 */
export function wholeFeatures(pieces) {
  const byId = new Map();
  for (const f of pieces) {
    const w = byId.get(f.id);
    if (w) w.parts.push(f.geometry); else byId.set(f.id, { id: f.id, properties: f.properties, parts: [f.geometry] });
  }
  return [...byId.values()].sort((a, b) => a.id - b.id).map(({ id, properties, parts }) => {
    const area = parts[0].type.endsWith('Polygon');
    const coords = parts.flatMap((g) => (g.type.startsWith('Multi') ? g.coordinates : [g.coordinates]));
    const type = area ? (coords.length === 1 ? 'Polygon' : 'MultiPolygon') : (coords.length === 1 ? 'LineString' : 'MultiLineString');
    return { type: 'Feature', id, properties, geometry: { type, coordinates: coords.length === 1 ? coords[0] : coords } };
  });
}

/**
 * Every feature of a layer, whole, read with `read(path)`, which returns parsed JSON
 * at once: a point layer's files as they are, a tiled layer from its full-detail level.
 * For the SEO page builder and the tests, which read files from disk.
 */
export function readLayer(read, set, layer) {
  if (layer.kind === 'point') {
    const files = layer.parts ? layer.parts.map((p) => partUrl(set, layer, p)) : [partUrl(set, layer)];
    return files.flatMap((f) => read(f).features);
  }
  const full = read(levelsUrl(set, layer)).levels.at(-1);
  return wholeFeatures(full.cells.flatMap(([x, y]) => decodeFile(read(fileUrl(set, layer, { path: `${full.id}/${x}_${y}.json` })))));
}

// Kept for the SEO page builder and the KZN tests.
export const KZN_DATA = {
  index: indexUrl(REF_SETS[0]),
  layer: (id) => partUrl(REF_SETS[0], { id }),
};

/** Do two [west, south, east, north] boxes overlap? */
export const boxesMeet = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/**
 * The parts of a layer to load for a view: none below the layer's minimum zoom,
 * the single file of an unsplit layer, or the parts whose bounds meet the view.
 */
export function partsFor(layer, view, zoom) {
  if (layer.min_zoom && zoom < layer.min_zoom) return [];
  if (!layer.parts) return [null];
  return layer.parts.filter((p) => boxesMeet(p.bbox, view));
}

/** The view's [west, south, east, north], widened by `pad` of its size on each side. */
export function padView([w, s, e, n], pad = 0.25) {
  const dx = (e - w) * pad; const dy = (n - s) * pad;
  return [w - dx, s - dy, e + dx, n + dy];
}

// Lines nearer than this to the point are listed in the property card.
export const LINE_REACH_M = 250;

// Dark outlines would vanish on the dark map, so they lighten there.
const ON_DARK = { '#191919': '#ececec', '#3d2a8c': '#b9a8ff', '#56625c': '#b5beb9', '#3a3a3a': '#d0d0d0', '#8b0a1f': '#ff7a8f', '#08519c': '#6fb1f2' };
export const forTheme = (colour, dark) => (dark && ON_DARK[colour]) || colour;

export const roadClass = (layer, code) => layer.classes.find((c) => c.code === code) || layer.classes.at(-1);
// KZN road class G is a DoT code whose meaning is not published; it is drawn dashed.
const classDash = (c) => c.dash || (c.code === 'G' ? '4 3' : null);
export const classDashed = (c) => !!classDash(c);

/** "N – National" for a coded class; the label alone when it already holds the code ("400 kV", "Motorway"). */
export function classLabel(c) {
  const code = c.code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|\\W)${code}(\\W|$)`).test(c.label) ? c.label : `${c.code} – ${c.label}`;
}

/** Leaflet path style for a line or area feature. */
export function pathStyle(layer, props, dark = false) {
  if (layer.classed) {
    const c = roadClass(layer, props[layer.classed]);
    return { color: forTheme(c.color, dark), weight: c.weight, opacity: 0.95, dashArray: classDash(c) };
  }
  return {
    color: forTheme(layer.color, dark), weight: layer.weight, opacity: 0.95, dashArray: layer.dash || null,
    fill: !!layer.fill, fillColor: layer.fill || null, fillOpacity: layer.fill ? layer.fill_opacity : 0,
  };
}

/**
 * Popup rows: every attribute but the name, with classes spelt out, then the
 * values every feature of the layer shares (kept once in the catalogue).
 */
export function featureRows(layer, props) {
  const own = Object.entries(props).filter(([k]) => k !== 'name').map(([k, v]) => {
    if (layer.classed && k === layer.classed) return [k, classLabel(roadClass(layer, v))];
    return [k, String(v)];
  });
  return [...own, ...Object.entries(layer.common || {}).filter(([k]) => !(k in props))];
}

const eachCoord = (c, fn) => (typeof c[0] === 'number' ? fn(c) : c.forEach((x) => eachCoord(x, fn)));

/** [west, south, east, north] of a GeoJSON geometry. */
export function bbox(g) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  eachCoord(g.coordinates, ([x, y]) => {
    if (x < b[0]) b[0] = x;
    if (y < b[1]) b[1] = y;
    if (x > b[2]) b[2] = x;
    if (y > b[3]) b[3] = y;
  });
  return b;
}

/** Features with their bounding boxes, ready for featuresAt. */
export const prepareLayer = (fc) => fc.features.map((f) => ({ ...f, bbox: bbox(f.geometry) }));

const M_PER_DEG = 111320;

/**
 * Metres from a point to a LineString or MultiLineString, on a flat local
 * approximation: well under 1 % out at the few hundred metres it is used for.
 */
export function distanceToLine(lon, lat, g) {
  const kx = M_PER_DEG * Math.cos((lat * Math.PI) / 180);
  const ky = M_PER_DEG;
  const parts = g.type === 'LineString' ? [g.coordinates] : g.coordinates;
  let best = Infinity;
  for (const line of parts) {
    for (let i = 1; i < line.length; i++) {
      const ax = (line[i - 1][0] - lon) * kx; const ay = (line[i - 1][1] - lat) * ky;
      const bx = (line[i][0] - lon) * kx; const by = (line[i][1] - lat) * ky;
      const dx = bx - ax; const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const tt = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
      const px = ax + tt * dx; const py = ay + tt * dy;
      const d = Math.sqrt(px * px + py * py);
      if (d < best) best = d;
    }
  }
  return best;
}

/**
 * What the loaded line and area layers say about a point: every area that holds
 * it, and per line layer the nearest line within LINE_REACH_M.
 * `layers` is [{ meta, features }] in catalogue order; returns [{ layer, feature, distance? }].
 */
export function featuresAt(lon, lat, layers) {
  const out = [];
  const padLat = LINE_REACH_M / M_PER_DEG;
  const padLon = padLat / Math.cos((lat * Math.PI) / 180);
  for (const { meta, features } of layers) {
    if (meta.kind === 'area') {
      for (const f of features) {
        const [w, s, e, n] = f.bbox;
        if (lon >= w && lon <= e && lat >= s && lat <= n && pointInGeometry(lon, lat, f.geometry)) out.push({ layer: meta, feature: f });
      }
    } else if (meta.kind === 'line') {
      let best = null;
      for (const f of features) {
        const [w, s, e, n] = f.bbox;
        if (lon < w - padLon || lon > e + padLon || lat < s - padLat || lat > n + padLat) continue;
        const d = distanceToLine(lon, lat, f.geometry);
        if (d <= LINE_REACH_M && (!best || d < best.distance)) best = { layer: meta, feature: f, distance: d };
      }
      if (best) out.push(best);
    }
  }
  return out;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// A catalogue date (yyyy-mm-dd) as a time, at noon so no time zone moves its day.
const isoMs = (d) => Date.parse(`${d}T12:00:00Z`);

/**
 * A layer's date for its row in the Layers tab: the edition its source names, else when the
 * source last changed its data, else its newest record, else that the source gives no date.
 */
export function layerDate(m, t, fmtDate) {
  if (m.date) return m.date;
  if (m.updated) return t('refUpdated', { date: fmtDate(isoMs(m.updated)) });
  if (m.latest) return t('refLatest', { date: fmtDate(isoMs(m.latest)) });
  return t('refNoDate');
}

/** Every date the catalogue holds for a layer, for its popups, ending with the day Bheka copied it. */
export function layerDates(m, built, t, fmtDate) {
  return [
    m.date ? t('kznAsAt', { date: m.date }) : null,
    m.updated ? t('refUpdated', { date: fmtDate(isoMs(m.updated)) }) : null,
    m.latest ? t('refLatest', { date: fmtDate(isoMs(m.latest)) }) : null,
    m.date || m.updated || m.latest ? null : t('refNoDate'),
    built ? t('refCopied', { date: fmtDate(isoMs(built)) }) : null,
  ].filter(Boolean);
}

const fromOsm = (layer, set) => (set.id === 'kzn' ? layer.id === 'railway' : !!layer.osm);

/** The map-corner credit: OpenStreetMap's, for layers derived from it (ODbL), else none. */
export function attributionFor(layer, set = REF_SETS[0]) {
  return fromOsm(layer, set) ? OSM_CREDIT : undefined;
}

/**
 * The footer credits for a layer, one entry per source so that sources shared by several
 * layers or sets are named once. OpenStreetMap is credited on the map instead.
 */
export function creditFor(layer, set = REF_SETS[0]) {
  if (fromOsm(layer, set)) return [];
  if (set.id === 'kzn') {
    if (layer.id === 'airfields') return ['OurAirports'];
    return ['<a href="https://gis.kznpidh.gov.za/hosting/rest/services" rel="noopener">KZN provincial GIS</a>', 'Municipal Demarcation Board'];
  }
  return layer.credit ? [esc(layer.credit)] : [];
}
