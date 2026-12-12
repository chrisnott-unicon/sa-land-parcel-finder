// "What do you want to do?": one tap switches on the layers a task needs, and the
// property card adds a short site report for that task. No AI: the report is fixed
// wording filled from Bheka's own layers, and it says what Bheka does not hold.
// Pure data and functions, so they can be tested without a browser.

import { LYR, LAYER_GROUPS } from './config.js';
import { boxesMeet } from './refs-data.js';

const BEACONS = 25;
const GENERAL_PLANS = 7;

// The property lines every task starts from: the layers on by default.
export const DEFAULT_CSG = LAYER_GROUPS.flatMap((g) => g.layers.filter((l) => l.on).map((l) => l.id));

// Facilities more than this far away are reported as none nearby.
export const NEAR_KM = 30;
// Open tenders within this distance are listed for the work task.
export const TENDER_KM = 50;

// KwaZulu-Natal's extent, and a box wholly inside it. The KZN set covers only KwaZulu-Natal
// and most of the national set only the other eight provinces, so the box picks which to switch on.
export const KZN_BOX = [28.85, -31.1, 32.95, -26.8];
const KZN_INNER = [29.95, -30.3, 32.4, -27.5];

// National layers that cover KwaZulu-Natal too: they come from national services, and
// tools/sa/kzn_fill.py reads those over KZN. The rest of the national set stops at its border.
export const SA_WITH_KZN = new Set(['mts-lines', 'hv-lines', 'mts-substations', 'gcca', 'reea', 'post-offices', 'sassa', 'dams-50k']);

/**
 * Where a facility comes from: KZN layers, and the national layers for the other eight
 * provinces (and for KZN too where SA_WITH_KZN says so). An empty list means Bheka has no
 * source for that part of the country.
 */
export const NEAR = {
  school: { kzn: ['schools'], sa: ['schools'] },
  health: { kzn: ['clinics', 'hospitals'], sa: ['health'] },
  police: { kzn: ['police'], sa: ['police'] },
  ecd: { kzn: ['ecd'], sa: [] },
  sassa: { kzn: [], sa: ['sassa'] },
  post: { kzn: [], sa: ['post-offices'] },
  packhouse: { kzn: ['packhouses'], sa: [] },
  agrihub: { kzn: ['agri-hubs', 'fpsu'], sa: [] },
  substation: { kzn: [], sa: ['mts-substations'] },
};

/**
 * The tasks. csg: CSG layers; water: the surface water layer; refs: reference layers by set,
 * with kzn and sa switched on by region and sadc everywhere; proc: tender layers; rows: what
 * the report says, in order; missing: what Bheka does not hold and where to get it.
 */
export const PRESETS = [
  {
    id: 'buy',
    csg: DEFAULT_CSG,
    water: true,
    refs: { kzn: ['wards', 'schools', 'clinics', 'hospitals', 'police'], sa: ['wards', 'schools', 'health', 'police'], sadc: [] },
    proc: {},
    rows: ['municipality', 'audit', 'ward', 'servitudes', 'water', 'near:school', 'near:health', 'near:police'],
    missing: ['zoning', 'title', 'valuation', 'plans', 'flood', 'claims'],
  },
  {
    id: 'build',
    csg: [...DEFAULT_CSG, BEACONS, GENERAL_PLANS],
    water: true,
    refs: { kzn: [], sa: ['hv-lines', 'mts-substations'], sadc: ['mts-lines', 'power-lines'] },
    proc: {},
    rows: ['servitudes', 'power', 'near:substation', 'water', 'contours'],
    missing: ['plans', 'zoning', 'electricity', 'flood', 'geotech', 'heritage'],
  },
  {
    id: 'farm',
    csg: [...DEFAULT_CSG, LYR.STATE_LAND],
    water: true,
    refs: { kzn: ['land-reform', 'dams', 'roads', 'packhouses', 'agri-hubs', 'fpsu', 'dairies'], sa: ['dams', 'dams-50k', 'main-roads', 'tertiary-roads'], sadc: [] },
    proc: {},
    rows: ['landreform', 'water', 'road', 'servitudes', 'near:packhouse', 'near:agrihub'],
    missing: ['title', 'claims', 'waterUse', 'soils', 'zoning'],
  },
  {
    id: 'work',
    csg: DEFAULT_CSG,
    water: false,
    refs: { kzn: [], sa: [], sadc: [] },
    proc: { open: true, awards: true, restricted: true, sites: true },
    rows: ['municipality', 'tenders'],
    missing: ['csd', 'cidb'],
  },
  {
    id: 'community',
    csg: DEFAULT_CSG,
    water: false,
    refs: { kzn: ['wards', 'ecd', 'schools', 'clinics', 'hospitals', 'police'], sa: ['wards', 'schools', 'health', 'police', 'sassa', 'post-offices'], sadc: [] },
    proc: {},
    rows: ['ward', 'municipality', 'near:ecd', 'near:school', 'near:health', 'near:police', 'near:sassa', 'near:post'],
    missing: ['zoning', 'ecdReg'],
  },
];

export const presetById = (id) => PRESETS.find((p) => p.id === id) || null;

/** Which reference sets a view needs: 'kzn' inside KwaZulu-Natal, 'sa' away from it, 'both' across its border. */
export function regionOfView([w, s, e, n]) {
  if (!boxesMeet(KZN_BOX, [w, s, e, n])) return 'sa';
  const [iw, is, ie, ine] = KZN_INNER;
  return w >= iw && s >= is && e <= ie && n <= ine ? 'kzn' : 'both';
}

// A view wider than this (degrees of longitude) is a province or more: the facility layers wait
// until the map is zoomed in or a property is open, rather than load a whole province's points.
export const WIDE_VIEW = 2.5;

/** The region a view's facility layers are for; null while the view is too wide to say. */
export function viewRegion(view) {
  return view[2] - view[0] > WIDE_VIEW ? null : regionOfView(view);
}

/** The reference layers a task switches on in a region (null: none yet), by set. */
export function presetRefs(preset, region) {
  const sa = region === 'sa' || region === 'both' ? preset.refs.sa : region === 'kzn' ? preset.refs.sa.filter((id) => SA_WITH_KZN.has(id)) : [];
  return {
    kzn: region === 'kzn' || region === 'both' ? preset.refs.kzn : [],
    sa,
    sadc: preset.refs.sadc,
  };
}

/** Every reference layer a task names, as [set, id], for the catalogue test. */
export function presetLayerIds() {
  const out = [];
  for (const p of PRESETS) for (const [set, ids] of Object.entries(p.refs)) for (const id of ids) out.push([set, id]);
  for (const src of Object.values(NEAR)) for (const set of ['kzn', 'sa']) for (const id of src[set]) out.push([set, id]);
  return out;
}

// Whether a layer holds features for KwaZulu-Natal (inKzn) or for the other eight provinces.
const covers = (set, id, inKzn) => (set === 'kzn' ? inKzn : !inKzn || SA_WITH_KZN.has(id));

/**
 * The sources to search for a facility at a point: none ('none') when Bheka has no source for
 * the point's province, else [set, id] pairs. Near the KZN border both sides are searched, so
 * the nearest may lie across it; a KZN-only source is not used for a point outside KZN.
 */
export function nearSources(kind, inKzn, lat, lon) {
  const src = NEAR[kind];
  if (!src) return 'none';
  const all = [...src.kzn.map((id) => ['kzn', id]), ...src.sa.map((id) => ['sa', id])];
  if (!all.some(([set, id]) => covers(set, id, inKzn))) return 'none';
  const box = padBox(lat, lon, NEAR_KM);
  const [iw, is, ie, ine] = KZN_INNER;
  // Within reach of the border, the other side's layers count too.
  const across = inKzn ? !(box[0] >= iw && box[1] >= is && box[2] <= ie && box[3] <= ine) : boxesMeet(KZN_BOX, box);
  return all.filter(([set, id]) => covers(set, id, inKzn) || (across && covers(set, id, !inKzn)));
}

const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;

/** Great-circle distance in metres; within 0,5 % of the ellipsoid, plenty for "how far is the school". */
export function distM(lat1, lon1, lat2, lon2) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** [west, south, east, north] reaching km from a point. */
export function padBox(lat, lon, km) {
  const dLat = km / 111.32;
  const dLon = dLat / Math.max(0.01, Math.cos(rad(lat)));
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}

/** The parts of a point layer that can hold a feature within km of a point; [null] for a layer in one file. */
export function partsNear(layer, lat, lon, km) {
  if (!layer.parts) return [null];
  const box = padBox(lat, lon, km);
  return layer.parts.filter((p) => boxesMeet(p.bbox, box));
}

// A school or clinic that is planned, pending or closed is not one you can use.
export const inService = (props) => !/pending|closed|not open|planned|proposed/i.test(props?.Status || '');

/** The nearest point feature that passes ok: { feature, distance } or null. */
export function nearestOf(features, lat, lon, ok = inService) {
  let best = null;
  for (const f of features) {
    if (!ok(f.properties || {})) continue;
    const [x, y] = f.geometry.coordinates;
    const d = distM(lat, lon, y, x);
    if (!best || d < best.distance) best = { feature: f, distance: d };
  }
  return best;
}

/** The municipality code at the end of a ward's "Municipality" text, e.g. "uMngeni Local Municipality (KZN222)". */
export function muniCode(text) {
  const m = /\(([A-Z]{2,3}\d{0,3})\)\s*$/.exec(String(text || ''));
  return m ? m[1] : null;
}

/** Distance for people: metres to 1 km, then km to one decimal below 10 km. */
export function fmtDistance(m, fmtNum) {
  if (m < 1000) return `${fmtNum(Math.round(m / 10) * 10, 0)} m`;
  return `${fmtNum(m / 1000, m < 10000 ? 1 : 0)} km`;
}

/** The report as plain text: a heading, one line per row, then what Bheka does not hold. */
export function reportText({ title, subject, date, rows, missingTitle, missing, notes }) {
  const lines = [title, subject, date, ''];
  for (const r of rows) lines.push(r.value ? `${r.label}: ${r.value}` : r.label);
  if (missing.length) {
    lines.push('', missingTitle);
    for (const m of missing) lines.push(`- ${m}`);
  }
  if (notes.length) lines.push('', ...notes);
  return lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n').trim();
}
