// Project sites read from tender documents: one anchor per project and the points
// (setting-out points, boreholes, chainages and the like) its documents give.
// Pure functions only, so they can be tested without a browser.

export const TS_DATA = {
  sites: 'data/tender_sites/sites.json',
  points: 'data/tender_sites/points.json',
  pointsCsv: 'data/tender_sites/points.csv',
  projectsCsv: 'data/tender_sites/projects.csv',
};

// Below this zoom each located project is one anchor; from here on its points show.
export const SITE_ZOOM = 11;

// The 15 point types fold into four coloured groups. The hues are categorical slots
// 4 to 7, which pass the colour-blind checks against each other on every pair and
// stay clear of the award colours (slots 1 to 3) and the restricted red. General and
// unclassified points are drawn hollow rather than in a fifth colour, since grey and
// magenta merge for deuteranopes.
export const TS_GROUPS = [
  { id: 'survey', key: 'tsGroupSurvey', color: '#6a4ce2', types: ['Setting-out point', 'Survey control / benchmark'] },
  { id: 'linear', key: 'tsGroupLinear', color: '#f2a600', types: ['Road / pipeline chainage', 'Bridge / culvert'] },
  { id: 'water', key: 'tsGroupWater', color: '#008a17', types: ['Borehole', 'Pump station', 'Reservoir / tank', 'Treatment works', 'Abstraction / weir / dam', 'Manhole / chamber / valve'] },
  { id: 'building', key: 'tsGroupBuilding', color: '#e24d8b', types: ['Building / facility', 'Substation / tower / line'] },
  { id: 'general', key: 'tsGroupGeneral', color: null, types: ['Site / locality', 'Site meeting point', 'Point (unclassified)'] },
];
const GROUP_OF = new Map(TS_GROUPS.flatMap((g) => g.types.map((type) => [type, g.id])));
export const groupOf = (type) => GROUP_OF.get(type) || 'general';
export const groupById = (id) => TS_GROUPS.find((g) => g.id === id);

/** Join the points to their projects. Sites keep the order of the file; each gets its points in `pts`. */
export function prepareSites(sitesFC, pointsFC) {
  const sites = sitesFC.features.map((f, i) => ({ ...f.properties, i, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], pts: [] }));
  const byId = new Map(sites.map((s) => [s.id, s]));
  const points = pointsFC.features.map((f, i) => {
    const p = { ...f.properties, i, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], group: groupOf(f.properties.type) };
    byId.get(p.site)?.pts.push(p);
    return p;
  });
  return { sites, byId, points, meta: sitesFC.meta || {} };
}

/** The part of a label after its type ("Setting-out point: PI57" -> "PI57"), or '' when it adds nothing. */
export function pointDetail(p) {
  const label = String(p.label || '').trim();
  const rest = label.startsWith(`${p.type}:`) ? label.slice(p.type.length + 1).trim() : label;
  return rest === p.type ? '' : rest;
}

/** How the coordinate reached WGS84: 'published', 'converted' (Lo, zone stated) or 'inferred' (Lo, zone guessed). */
export function crsKind(crs) {
  const s = String(crs || '');
  if (/zone inferred/i.test(s)) return 'inferred';
  if (/^Hartebeesthoek94/i.test(s)) return 'converted';
  return 'published';
}

export const emptySiteFilter = () => ({ q: '', library: '' });

const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

export function filterSites(sites, f) {
  const q = norm(f.q);
  return sites.filter((s) => (!f.library || s.library === f.library)
    && (!q || norm(`${s.project} ${s.tender_no} ${s.client} ${s.town || ''} ${s.municipality} ${s.category}`).includes(q)));
}

/** Located first, then by project name. */
export const siteOrder = (a, b) => (a.located === b.located ? a.project.localeCompare(b.project) : a.located ? -1 : 1);

/** [[south, west], [north, east]] of a project's points, or of its anchor when it has none. */
export function siteBounds(s) {
  const pts = s.pts.length ? s.pts : [s];
  let s0 = 90; let w = 180; let n = -90; let e = -180;
  for (const p of pts) {
    s0 = Math.min(s0, p.lat); n = Math.max(n, p.lat);
    w = Math.min(w, p.lon); e = Math.max(e, p.lon);
  }
  return [[s0, w], [n, e]];
}
