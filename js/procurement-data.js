// Public procurement data: construction awards from eTenders, the National
// Treasury restricted-supplier register and municipal finance figures.
// Pure functions only, so they can be tested without a browser.

import { provinceName } from './parcel.js';
import { fmtNum } from './geo.js';

export const PROC_DATA = {
  awards: 'data/procurement/awards.json',
  municipalities: 'data/procurement/municipalities.json',
  restricted: 'data/procurement/restricted.json',
  meta: 'data/procurement/meta.json',
  unplaced: 'data/procurement/unplaced_awards.csv',
  excluded: 'data/procurement/excluded_awards.csv',
};

// The scope rules in tools/procurement/rules.py, by the name the build records.
export const EXCLUDED_RULE_KEY = {
  'professional or other services': 'exclProfessional',
  'supply and delivery only': 'exclSupply',
  'radar equipment': 'exclRadar',
  'equipment maintenance': 'exclMaintenance',
  'consulting firm, no construction named': 'exclConsulting',
};

// Enterprise classes. Colours are the validated three-slot categorical set
// plus neutral grey for anything the award notice did not state clearly.
export const ETYPES = [
  { id: 'EME', key: 'etypeEME', color: '#257de0' },
  { id: 'QSE', key: 'etypeQSE', color: '#f47230' },
  { id: 'GEN', key: 'etypeGEN', color: '#00b894' },
  { id: 'OTHER', key: 'etypeOTHER', color: '#8a8a8a' },
];
export const RESTRICTED_COLOR = '#dc3c3d';

/** eTenders free-text enterprise type -> EME, QSE, GEN (generic/large) or OTHER. */
export function normaliseEtype(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  // Must match etype() in tools/procurement/build_layers.py. "Emerging" is the
  // name many bidders give an EME; company names and certificate notes stay Other.
  if (/\beme\b|\beme\d|exempt|emerging/.test(s)) return 'EME';
  if (/\bqse|qualifying small/.test(s)) return 'QSE';
  if (/^gen?\b|generic|\blme\b|^large/.test(s)) return 'GEN';
  return 'OTHER';
}

/** R 1 234 567,89 */
export function fmtRand(v, decimals = 2) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  return `R ${fmtNum(v, decimals)}`;
}

/** Compact amounts for labels: R 4,2 bn, R 312 m, R 4,6 m, R 10 m, R 57 000. */
export function fmtRandShort(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  const a = Math.abs(v);
  const short = (x, unit) => {
    const dp = Math.abs(x) < 9.95 && Math.round(Math.abs(x) * 10) % 10 !== 0 ? 1 : 0;
    return `R ${fmtNum(x, dp)} ${unit}`;
  };
  if (a >= 1e9) return short(v / 1e9, 'bn');
  if (a >= 1e6) return short(v / 1e6, 'm');
  return `R ${fmtNum(v, 0)}`;
}

/** "2026-11-24" -> "24 Nov 2026" */
export function fmtIsoDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  if (!m) return '–';
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${Number(m[3])} ${M[Number(m[2]) - 1]} ${m[1]}`;
}

export const fmtPct = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : `${fmtNum(v, 1)} %`);

/** Index municipalities by code, with a clean province name. */
export function indexMunicipalities(fc) {
  const out = new Map();
  for (const f of fc.features) {
    const p = f.properties;
    out.set(p.code, { ...p, province: provinceName(p.province), geometry: f.geometry });
  }
  return out;
}

/**
 * Flatten the awards GeoJSON into records the UI filters, adding:
 * etype (normalised), plottedProvince, futureDate and duplicateOf (the date of
 * an earlier line with the same tender, supplier and value).
 */
export function prepareAwards(fc, munis, today = new Date().toISOString().slice(0, 10)) {
  const recs = fc.features.map((f, i) => {
    const p = f.properties;
    const [lon, lat] = f.geometry.coordinates;
    return {
      ...p,
      i,
      lat,
      lon,
      etype: normaliseEtype(p.enterprise_type),
      plottedProvince: munis.get(p.municipality_code)?.province || '',
      futureDate: (p.award_date || '') > today,
      duplicateOf: null,
    };
  });
  const seen = new Map();
  for (const r of [...recs].sort((a, b) => (a.award_date < b.award_date ? -1 : a.award_date > b.award_date ? 1 : a.i - b.i))) {
    const k = `${r.tender_id}|${r.supplier}|${r.award_value}`;
    if (seen.has(k)) r.duplicateOf = seen.get(k);
    else seen.set(k, r.award_date);
  }
  return recs;
}

export const emptyFilter = () => ({
  province: '', municipality: '', client: '', supplier: '',
  minValue: 0, maxValue: 0, from: '', to: '',
  etypes: new Set(ETYPES.map((e) => e.id)), restrictedOnly: false,
});

const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

export function filterAwards(recs, f) {
  const client = norm(f.client);
  const supplier = norm(f.supplier);
  return recs.filter((r) =>
    (!f.province || r.plottedProvince === f.province)
    && (!f.municipality || r.municipality_code === f.municipality)
    && (!client || norm(r.client).includes(client))
    && (!supplier || norm(r.supplier).includes(supplier))
    && (!f.minValue || r.award_value >= f.minValue)
    && (!f.maxValue || r.award_value < f.maxValue)
    && (!f.from || r.award_date >= f.from)
    && (!f.to || r.award_date <= f.to)
    && f.etypes.has(r.etype)
    && (!f.restrictedOnly || r.csd_restricted));
}

export function isFiltered(f) {
  const d = emptyFilter();
  return ['province', 'municipality', 'client', 'supplier', 'minValue', 'maxValue', 'from', 'to', 'restrictedOnly'].some((k) => f[k] !== d[k])
    || f.etypes.size !== d.etypes.size;
}

export function summarise(recs) {
  let value = 0;
  let eme = 0;
  let dupN = 0;
  let dupValue = 0;
  let restricted = 0;
  let flaggedN = 0;
  let flaggedValue = 0;
  const bySupplier = new Map();
  for (const r of recs) {
    const v = r.award_value || 0;
    if (r.csd_restricted) restricted++;
    // A value flagged as a likely capture error is reported on its own and kept
    // out of every total, share and ranking.
    if (r.value_check) { flaggedN++; flaggedValue += v; continue; }
    value += v;
    if (r.etype === 'EME') eme += v;
    if (r.duplicateOf) { dupN++; dupValue += v; }
    bySupplier.set(r.supplier, (bySupplier.get(r.supplier) || 0) + v);
  }
  const top = [...bySupplier].sort((a, b) => b[1] - a[1])[0] || null;
  return {
    count: recs.length,
    value: Math.round(value * 100) / 100,
    emeShare: value ? (100 * eme) / value : null,
    duplicates: dupN,
    duplicateValue: Math.round(dupValue * 100) / 100,
    restricted,
    flagged: flaggedN,
    flaggedValue: Math.round(flaggedValue * 100) / 100,
    suppliers: bySupplier.size,
    topSupplier: top ? { name: top[0], value: top[1], share: value ? (100 * top[1]) / value : null } : null,
  };
}

// ---------------------------------------------------------------- choropleth

// Sequential blue steps for magnitudes; the audit set is blue (clean) to red
// (adverse), checked for colour-blind separation. Grey means no figure.
const SEQ = ['#9dc8f7', '#519ced', '#2370cd', '#0e3d7e'];
export const NO_DATA = '#c9cdcb';

export const METRICS = [
  {
    id: 'ownValue', key: 'shadeOwnValue',
    value: (p) => (p.own_awards_count ? p.own_awards_value : null),
    breaks: [10e6, 50e6, 200e6], colors: SEQ, fmt: fmtRandShort, noDataKey: 'shadeNoneOnETenders',
  },
  {
    id: 'topShare', key: 'shadeTopShare',
    value: (p) => p.own_awards_top_supplier_share_pct ?? null,
    breaks: [25, 50, 75], colors: SEQ, fmt: (v) => `${fmtNum(v, 0)} %`, noDataKey: 'shadeNoneOnETenders',
  },
  {
    id: 'irregular', key: 'shadeIrregular',
    value: (p) => p.irregular_expenditure?.['2023/24'] ?? null,
    breaks: [10e6, 50e6, 200e6], colors: SEQ, fmt: fmtRandShort, noDataKey: 'shadeNoData',
  },
  {
    id: 'audit', key: 'shadeAudit',
    value: (p) => auditClass(p.audit_outcome),
    categories: [
      { id: 'clean', key: 'auditClean', color: '#1b64be' },
      { id: 'findings', key: 'auditFindings', color: '#6aabf1' },
      { id: 'qualified', key: 'auditQualified', color: '#ef7d7d' },
      { id: 'adverse', key: 'auditAdverse', color: '#a82425' },
      { id: 'outstanding', key: 'auditOutstanding', color: '#6b6f6d' },
    ],
    noDataKey: 'shadeNoData',
  },
];

/** Auditor-General outcome label -> one of the five classes on the map. */
export function auditClass(label) {
  const s = norm(label);
  if (!s) return null;
  if (s.includes('no findings') || s.includes('clean')) return 'clean';
  if (s.startsWith('unqualified')) return 'findings';
  if (s.startsWith('qualified')) return 'qualified';
  if (s.includes('adverse') || s.includes('disclaimer')) return 'adverse';
  if (s.includes('outstanding')) return 'outstanding';
  return null;
}

/** Colour for a municipality under a metric. */
export function shade(metric, props) {
  const v = metric.value(props);
  if (v === null || v === undefined) return NO_DATA;
  if (metric.categories) return metric.categories.find((c) => c.id === v)?.color || NO_DATA;
  let i = 0;
  while (i < metric.breaks.length && v >= metric.breaks[i]) i++;
  return metric.colors[i];
}

/** Legend rows: [{color, label}] with labels built from the breaks. */
export function legendRows(metric, t) {
  if (metric.categories) return [...metric.categories.map((c) => ({ color: c.color, label: t(c.key) })), { color: NO_DATA, label: t(metric.noDataKey) }];
  const b = metric.breaks;
  const f = metric.fmt;
  const rows = metric.colors.map((color, i) => ({
    color,
    label: i === 0 ? `< ${f(b[0])}` : i === b.length ? `≥ ${f(b[i - 1])}` : `${f(b[i - 1])} – ${f(b[i])}`,
  }));
  return [...rows, { color: NO_DATA, label: t(metric.noDataKey) }];
}

/** Marker radius in pixels: area grows with value, with a floor so small awards stay clickable. */
export function awardRadius(value, max = 12e9) {
  const v = Math.max(0, Math.min(value || 0, max));
  return Math.round((5 + 19 * Math.sqrt(v / max)) * 10) / 10;
}

// ---------------------------------------------------------------- geometry

function inRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Point in a GeoJSON Polygon or MultiPolygon (holes respected). */
export function pointInGeometry(lon, lat, g) {
  if (!g) return false;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.some((rings) => inRing(lon, lat, rings[0]) && !rings.slice(1).some((r) => inRing(lon, lat, r)));
}

export function municipalityAt(lon, lat, munis) {
  for (const m of munis.values()) if (pointInGeometry(lon, lat, m.geometry)) return m;
  return null;
}

// ---------------------------------------------------------------- restricted suppliers

/** Restricted suppliers with a place, grouped by point (one marker per restricting municipality). */
export function groupRestricted(fc) {
  const groups = new Map();
  const unplaced = [];
  for (const f of fc.features) {
    if (!f.geometry) { unplaced.push(f.properties); continue; }
    const [lon, lat] = f.geometry.coordinates;
    const k = `${lon},${lat}`;
    if (!groups.has(k)) groups.set(k, { lat, lon, by: f.properties.restricted_by, items: [] });
    groups.get(k).items.push(f.properties);
  }
  return { groups: [...groups.values()], unplaced };
}

// ---------------------------------------------------------------- export

const csvCell = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function awardsToCSV(recs) {
  const cols = ['tender_no', 'description', 'category', 'client', 'province', 'town', 'place', 'award_date', 'award_value', 'supplier',
    'enterprise_type', 'csd_restricted', 'value_check', 'municipality', 'municipality_code', 'location_basis', 'location_precision', 'latitude', 'longitude', 'possible_duplicate_of'];
  const rows = recs.map((r) => [r.tender_no, r.description, r.category, r.client, r.province, r.town, r.place || '', r.award_date, r.award_value?.toFixed(2), r.supplier,
    r.enterprise_type, r.csd_restricted ? 'yes' : 'no', r.value_check ? 'yes' : 'no', r.municipality, r.municipality_code, r.location_basis, r.location_precision, r.lat, r.lon, r.duplicateOf || '']);
  return [cols, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
