// KwaZulu-Natal reference layers: styles, popup rows and the geometry tests that
// tell the property card which areas and lines are at a point.
// Pure functions only, so they can be tested without a browser.

import { pointInGeometry } from './procurement-data.js';

export const KZN_DATA = {
  index: 'data/kzn/index.json',
  layer: (id) => `data/kzn/${id}.json`,
};

// Lines nearer than this to the point are listed in the property card.
export const LINE_REACH_M = 250;

// Dark outlines would vanish on the dark map, so they lighten there.
const ON_DARK = { '#191919': '#ececec', '#3d2a8c': '#b9a8ff', '#56625c': '#b5beb9', '#3a3a3a': '#d0d0d0' };
export const forTheme = (colour, dark) => (dark && ON_DARK[colour]) || colour;

/** Leaflet path style for a line or area feature. */
export function pathStyle(layer, props, dark = false) {
  if (layer.classed) {
    const c = roadClass(layer, props[layer.classed]);
    return { color: forTheme(c.color, dark), weight: c.weight, opacity: 0.95, dashArray: c.code === 'G' ? '4 3' : null };
  }
  return {
    color: forTheme(layer.color, dark), weight: layer.weight, opacity: 0.95, dashArray: layer.dash || null,
    fill: !!layer.fill, fillColor: layer.fill || null, fillOpacity: layer.fill ? layer.fill_opacity : 0,
  };
}

export const roadClass = (layer, code) => layer.classes.find((c) => c.code === code) || layer.classes.at(-1);

/** Popup rows: every attribute but the name, with road class codes spelt out. */
export function featureRows(layer, props) {
  return Object.entries(props).filter(([k]) => k !== 'name').map(([k, v]) => {
    if (layer.classed && k === layer.classed) return [k, `${v} – ${roadClass(layer, v).label}`];
    return [k, String(v)];
  });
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

/** Attribution for a layer: the provincial service, plus OpenStreetMap or OurAirports where the data came from there. */
export function attributionFor(layer) {
  const base = 'KZN layers: <a href="https://gis.kznpidh.gov.za/hosting/rest/services" rel="noopener">KZN provincial GIS</a>, Municipal Demarcation Board';
  if (layer.id === 'railway') return `${base}; railways © <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap</a> contributors (ODbL)`;
  if (layer.id === 'airfields') return `${base}; airfields from OurAirports`;
  return base;
}
