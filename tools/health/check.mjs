// Hourly check of the third-party sources Bheka depends on. Each is asked for one small thing;
// one that fails twice in a row gets a GitHub issue labelled source-down, which closes itself
// when the source answers again. Run: node tools/health/check.mjs [--issues]
// --issues needs GITHUB_TOKEN and GITHUB_REPOSITORY (the Actions workflow sets both).

const UA = 'Bheka-health-check/1.0 (+https://github.com/chrisnott-unicon/sa-land-parcel-finder)';
export const LABEL = 'source-down';

// A tile over Hilton, KZN, at zoom 10 (x 598, y 600) or 12 (x 2392, y 2400).
// eTenders and the Restricted Suppliers report are left out: from GitHub's runners most new connections
// to eTenders time out at first (tools/procurement/update.py retries them for minutes), so an hourly
// check would raise false alarms. The procurement refresh reports them instead: its daily job keeps its own
// source-down issue (tools/procurement/source_issue.py, marker refresh:etenders, which planIssues ignores).
export const SOURCES = [
  { id: 'csg', name: 'Chief Surveyor-General map service', url: 'https://csggis.dlrrd.gov.za/server/rest/services/Property_Viewer/MapServer?f=json', kind: 'json', test: (j) => Array.isArray(j.layers) && !j.error, affects: 'Parcel boundaries, the property card and parcel search.' },
  { id: 'osm-tiles', name: 'OpenStreetMap tiles', url: 'https://tile.openstreetmap.org/10/598/600.png', kind: 'image', affects: 'Streets base map, the default. Bheka switches to another base map while it is down.' },
  { id: 'esri-imagery', name: 'Esri World Imagery', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/10/600/598', kind: 'image', affects: 'Satellite base map. Bheka switches to another base map while it is down.' },
  { id: 'opentopomap', name: 'OpenTopoMap', url: 'https://a.tile.opentopomap.org/10/598/600.png', kind: 'image', affects: 'Topographic base map. Bheka switches to another base map while it is down.' },
  { id: 'nominatim', name: 'Nominatim place search', url: 'https://nominatim.openstreetmap.org/search?q=Hilton&countrycodes=za&format=jsonv2&limit=1', kind: 'json', test: (j) => Array.isArray(j) && j.length > 0, affects: 'Place and address search. Bheka searches its own list of towns and suburbs while it is down.' },
  { id: 'aws-terrain', name: 'AWS Terrain Tiles', url: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/2392/2400.png', kind: 'image', affects: 'Contours, and heights while Open-Meteo is down.' },
  { id: 'open-meteo', name: 'Open-Meteo elevation', url: 'https://api.open-meteo.com/v1/elevation?latitude=-29.55&longitude=30.3', kind: 'json', test: (j) => Array.isArray(j.elevation) && Number.isFinite(j.elevation[0]), affects: 'Point heights and profiles. Bheka reads the terrain tiles instead while it is down.' },
  { id: 'jrc-water', name: 'JRC Global Surface Water tiles', url: 'https://storage.googleapis.com/global-surface-water/tiles2021/occurrence/10/598/600.png', kind: 'image', affects: 'The surface water layer and the parcel water reading.' },
  { id: 'municipal-money', name: 'Municipal Money API', url: 'https://municipaldata.treasury.gov.za/api/cubes', kind: 'json', test: (j) => Array.isArray(j.data) && j.data.length > 0, affects: 'The quarterly municipal finance refresh. Published figures stay on the site.' },
  { id: 'site', name: 'Bheka on GitHub Pages', url: 'https://chrisnott-unicon.github.io/sa-land-parcel-finder/', kind: 'html', test: (s) => s.includes('Bheka'), affects: 'The whole site.' },
];

const TYPES = { json: /json|javascript/, image: /^image\//, html: /html/ };

/** One request to a source: { id, ok, status, ms, error }. Never throws. */
export async function checkSource(src, { fetchImpl = fetch, timeoutMs = 30000 } = {}) {
  const t0 = Date.now();
  // A plain timer, not AbortSignal.timeout, whose timer does not keep Node running. It covers the body too.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  const done = (ok, status, error = null) => {
    clearTimeout(timer);
    return { id: src.id, name: src.name, url: src.url, ok, status, ms: Date.now() - t0, error };
  };
  let res;
  try {
    res = await fetchImpl(src.url, { headers: { 'user-agent': UA, accept: '*/*' }, redirect: 'follow', signal: ctl.signal });
  } catch (e) {
    return done(false, null, ctl.signal.aborted ? `no answer in ${timeoutMs / 1000} s` : String(e?.cause?.code || e?.message || e));
  }
  if (!res.ok) { await res.body?.cancel?.(); return done(false, res.status, `HTTP ${res.status}`); }
  const type = res.headers.get('content-type') || '';
  if (!TYPES[src.kind].test(type)) { await res.body?.cancel?.(); return done(false, res.status, `unexpected content type "${type}"`); }
  // An image only needs its headers.
  if (src.kind === 'image') { await res.body?.cancel?.(); return done(true, res.status); }
  try {
    const body = src.kind === 'json' ? await res.json() : await res.text();
    if (src.test && !src.test(body)) return done(false, res.status, 'answer did not hold the expected data');
  } catch (e) {
    return done(false, res.status, ctl.signal.aborted ? `answer cut off after ${timeoutMs / 1000} s` : `unreadable answer: ${e.message}`);
  }
  return done(true, res.status);
}

/** Checks every source, and checks again after `retryMs` those that failed, so one dropped request is not an outage. */
export async function checkAll(sources = SOURCES, { retryMs = 30000, ...opts } = {}) {
  const first = await Promise.all(sources.map((s) => checkSource(s, opts)));
  const failed = sources.filter((s, i) => !first[i].ok);
  if (!failed.length) return first;
  await new Promise((r) => setTimeout(r, retryMs));
  const again = new Map((await Promise.all(failed.map((s) => checkSource(s, opts)))).map((r) => [r.id, r]));
  return first.map((r) => again.get(r.id) || r);
}

const MON = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
/** "12 Dec 2026 14:05 SAST": South Africa is UTC+2 all year. */
export function sast(ms) {
  const d = new Date(ms + 2 * 3600e3);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} SAST`;
}

const marker = (id) => `<!-- source:${id} -->`;
export const sourceOf = (body) => /<!-- source:([\w-]+) -->/.exec(body || '')?.[1] ?? null;

/** What to do on GitHub: open an issue for a newly failed source, close the issue of one that is back or no longer checked. */
export function planIssues(results, openIssues, now = Date.now()) {
  const open = new Map(openIssues.map((i) => [sourceOf(i.body), i]).filter(([id]) => id));
  const src = new Map(SOURCES.map((s) => [s.id, s]));
  const actions = [];
  for (const r of results) {
    const issue = open.get(r.id);
    if (!r.ok && !issue) {
      actions.push({
        type: 'open',
        title: `Source down: ${r.name}`,
        body: [
          marker(r.id),
          `**${r.name}** failed the hourly check twice in a row at ${sast(now)}.`,
          '',
          `- Checked: ${r.url}`,
          `- Result: ${r.error}`,
          `- Affects: ${src.get(r.id)?.affects ?? 'see the README'}`,
          '',
          'This issue closes itself when the source answers again.',
        ].join('\n'),
      });
    } else if (r.ok && issue) {
      actions.push({ type: 'close', number: issue.number, comment: `Back up at ${sast(now)} (HTTP ${r.status}, ${(r.ms / 1000).toFixed(1)} s).` });
    }
  }
  for (const [id, issue] of open) {
    if (!src.has(id)) actions.push({ type: 'close', number: issue.number, comment: 'This source is no longer checked hourly, so this issue is closed.' });
  }
  return actions;
}

async function github(path, { method = 'GET', body } = {}) {
  const r = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}${path}`, {
    method,
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': UA, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`GitHub ${method} ${path}: HTTP ${r.status} ${await r.text()}`);
  return r.status === 204 ? null : r.json();
}

async function syncIssues(results) {
  const open = await github(`/issues?labels=${LABEL}&state=open&per_page=100`);
  for (const a of planIssues(results, open)) {
    if (a.type === 'open') {
      const i = await github('/issues', { method: 'POST', body: { title: a.title, body: a.body, labels: [LABEL] } });
      console.log(`opened #${i.number}: ${a.title}`);
    } else {
      await github(`/issues/${a.number}/comments`, { method: 'POST', body: { body: a.comment } });
      await github(`/issues/${a.number}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'completed' } });
      console.log(`closed #${a.number}`);
    }
  }
}

function summary(results) {
  const rows = results.map((r) => `| ${r.ok ? 'up' : '**down**'} | ${r.name} | ${r.status ?? '–'} | ${(r.ms / 1000).toFixed(1)} s | ${r.error ?? ''} |`);
  return ['| | Source | HTTP | Time | Problem |', '|---|---|---|---|---|', ...rows].join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const results = await checkAll();
  const table = summary(results);
  console.log(table);
  if (process.env.GITHUB_STEP_SUMMARY) (await import('node:fs')).appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n`);
  if (process.argv.includes('--issues')) await syncIssues(results);
}
