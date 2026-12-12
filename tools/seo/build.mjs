// Static pages for search engines and people arriving from them: guides,
// province and municipality pages, KwaZulu-Natal ward pages, sitemap.xml,
// robots.txt and 404.html, and the canonical link and structured data of the
// map page. The figures come from the site's own data files.
//
// Run on the assembled site: node tools/seo/build.mjs <site dir> <site URL>
// The site URL is where the site is served, ending in "/".

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fmtNum, polygonArea } from '../../js/geo.js';
import { PROVINCES, provinceName, fmtDate } from '../../js/parcel.js';
import { fmtRand, fmtRandShort, fmtIsoDate, pointInGeometry } from '../../js/procurement-data.js';
import { bbox, readLayer, REF_SETS, layerDate } from '../../js/refs-data.js';
import { GUIDES, GUIDES_UPDATED } from './guides.mjs';

// The layer-date wording of js/i18n.js (English), for the facility tables.
const EN_DATES = { refUpdated: 'Source updated {date}', refLatest: 'Newest record {date}', refNoDate: 'Source date not published' };
const enDate = (key, v = {}) => EN_DATES[key].replace('{date}', v.date);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BRAND = 'Bheka';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const slug = (s) => String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const clip = (s, n) => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/[\s,;.:–-]+\S*$/, '')}…`);
const codeIn = (s) => /\(([A-Z]{2,3}\d{0,3})\)\s*$/.exec(s || '')?.[1] || null;

/** Map view for the app's #map= hash: centre and a zoom that fits the box. */
export function mapLink(b, rel) {
  const [w, s, e, n] = b;
  const span = Math.max(e - w, (n - s) * 1.15, 0.002);
  const z = Math.max(6, Math.min(17, Math.round(Math.log2(360 / span))));
  return `${rel}#map=${z}/${((s + n) / 2).toFixed(5)}/${((w + e) / 2).toFixed(5)}`;
}

const areaOf = (g) => (g.type === 'Polygon' ? polygonArea(g.coordinates) : g.coordinates.reduce((t, rings) => t + polygonArea(rings), 0));
const readJSON = (root, f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));

// ---------------------------------------------------------------- page shell

function shell({ rel, url, title, description, h1, crumbs = [], body, jsonld = [], noindex = false }) {
  const crumbLD = crumbs.length ? [{
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: crumbs.map(([name, href], i) => ({ '@type': 'ListItem', position: i + 1, name, item: href })),
  }] : [];
  const ld = [...crumbLD, ...jsonld].map((o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('\n');
  return `<!doctype html>
<html lang="en-ZA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'none'; base-uri 'self'; form-action 'none'">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${esc(url)}">`}
<meta property="og:site_name" content="${BRAND}">
<meta property="og:title" content="${esc(h1)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(SITE)}icons/og.png">
<meta property="og:locale" content="en_ZA">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0b5d45">
<link rel="icon" href="${rel}icons/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="${rel}icons/icon-192.png">
<link rel="stylesheet" href="${rel}css/pages.css">
${ld}
</head>
<body>
<header class="site">
<a class="brand" href="${rel}"><img src="${rel}icons/icon.svg" alt="" width="32" height="32">${BRAND}</a>
<nav aria-label="Site"><a href="${rel}guides/">Guides</a><a href="${rel}municipalities/">Municipalities</a><a class="cta" href="${rel}">Open the map</a></nav>
</header>
${crumbs.length > 1 ? `<nav class="crumbs" aria-label="Breadcrumb"><ol>${crumbs.map(([name, href], i) => (i === crumbs.length - 1 ? `<li aria-current="page">${esc(name)}</li>` : `<li><a href="${esc(relHref(rel, href))}">${esc(name)}</a></li>`)).join('')}</ol></nav>` : ''}
<main>
<h1>${esc(h1)}</h1>
${body}
</main>
<footer class="foot">
<nav aria-label="More"><a href="${rel}">Map</a><a href="${rel}guides/">Guides</a><a href="${rel}municipalities/">Municipalities by province</a><a href="${rel}guides/construction-tenders-map/">Tenders map</a></nav>
<p>${BRAND} (isiZulu for “look”) is a free, unofficial map of South African property boundaries using the Chief Surveyor-General's public data. It is not a government website, and is run by Unicon Africa (Pty) Ltd. Boundaries are indicative: the SG diagram or general plan is the legal record.</p>
</footer>
</body>
</html>
`;
}

// Breadcrumb links are written absolute for structured data; on the page they are relative.
let SITE = '';
const relHref = (rel, href) => (href.startsWith(SITE) ? rel + href.slice(SITE.length) : href);

// ---------------------------------------------------------------- data

function loadData(root) {
  const munisFC = readJSON(root, 'data/procurement/municipalities.json');
  const awardsFC = readJSON(root, 'data/procurement/awards.json');
  const meta = readJSON(root, 'data/procurement/meta.json');
  const kzn = readJSON(root, 'data/kzn/index.json');
  const sa = readJSON(root, 'data/sa/index.json');
  const layer = (id) => readLayer((f) => readJSON(root, f), REF_SETS[0], kzn.layers.find((l) => l.id === id));

  const munis = munisFC.features.map((f) => {
    const p = f.properties;
    const province = provinceName(p.province);
    return { ...p, province, provinceSlug: slug(province), slug: `${p.code.toLowerCase()}-${slug(p.name)}`, bbox: bbox(f.geometry), awards: [] };
  });
  const byCode = new Map(munis.map((m) => [m.code, m]));
  for (const f of awardsFC.features) {
    const m = byCode.get(f.properties.municipality_code);
    if (m) m.awards.push(f.properties);
  }

  // KwaZulu-Natal: districts, wards and facilities by municipality and ward.
  const districts = new Map(layer('districts').map((f) => [f.properties.Code, f.properties.name.replace(/\s*\([^)]*\)\s*$/, '')]));
  for (const f of layer('local-municipalities')) {
    const m = byCode.get(f.properties['MDB code']);
    if (m) { m.district = districts.get(f.properties['District code']) || null; m.kznArea = f.properties['Area (km²)']; }
  }
  const wards = layer('wards').map((f) => {
    const p = f.properties;
    // The MDB's own municipality field first: the source's 'Local municipality' tag is
    // wrong for three wards, and the MDB field lacks the code only for Mthonjaneni.
    const code = codeIn(p.Municipality) || codeIn(p['Local municipality']);
    const n = Number(/Ward (\d+)\s*$/.exec(p.name)?.[1] ?? Number(String(p['Ward ID']).slice(-3)));
    return { ...p, code, n, geometry: f.geometry, bbox: bbox(f.geometry), area: areaOf(f.geometry), facilities: new Map() };
  });
  for (const w of wards) {
    const m = byCode.get(w.code);
    if (!m) throw new Error(`ward ${w.name}: municipality ${w.code} is not in the procurement municipalities`);
    (m.wards ||= []).push(w);
    w.muni = m;
  }
  for (const m of munis) {
    m.wards?.sort((a, b) => a.n - b.n);
    m.wards?.forEach((w, i, a) => { if (i && a[i - 1].n === w.n) throw new Error(`${m.code} has two wards numbered ${w.n}`); });
  }

  // Facilities are placed by point in ward, and counted for the ward's municipality,
  // so the municipality and ward pages agree.
  // These pages are about KwaZulu-Natal, so a name's "(KwaZulu-Natal)", there to tell it from the national layer, goes.
  const pointLayers = kzn.layers.filter((l) => l.kind === 'point').map((l) => ({ ...l, name: l.name.replace(/ \(KwaZulu-Natal\)$/, '') }));
  for (const l of pointLayers) {
    for (const f of layer(l.id)) {
      const [lon, lat] = f.geometry.coordinates;
      const w = wards.find((x) => lon >= x.bbox[0] && lon <= x.bbox[2] && lat >= x.bbox[1] && lat <= x.bbox[3] && pointInGeometry(lon, lat, x.geometry));
      if (!w) continue;
      const list = w.facilities.get(l.id) || [];
      list.push(f.properties);
      w.facilities.set(l.id, list);
      const c = (w.muni.facilityCounts ||= new Map());
      c.set(l.id, (c.get(l.id) || 0) + 1);
    }
  }
  return { munis, byCode, wards, meta, kzn, sa, pointLayers };
}

// Province counts for the national reference layers, from the parts of the split layers.
const SA_COUNTED = [
  ['wards', 'wards (2026)'], ['schools', 'schools'], ['health', 'public health facilities'], ['dams-50k', 'dams of 2 ha and more'],
  ['protected', 'protected areas'], ['hv-lines', 'Eskom sub-transmission lines'], ['reea', 'renewable energy applications'],
];
function saCounts(sa, prov) {
  const code = Object.keys(sa.parts).find((c) => sa.parts[c] === prov);
  if (!code) return null;
  return SA_COUNTED.map(([id, label]) => {
    const part = sa.layers.find((l) => l.id === id)?.parts?.find((p) => p.id === code);
    return part ? `${fmtNum(part.count, 0)} ${label}` : null;
  }).filter(Boolean);
}

// ---------------------------------------------------------------- page bodies

const dl = (rows) => `<dl class="facts">${rows.filter(Boolean).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;
const table = (head, rows, numCols = []) => `<div class="table-wrap"><table><thead><tr>${head.map((x, i) => `<th${numCols.includes(i) ? ' class="num"' : ''}>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${numCols.includes(i) ? ' class="num"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const sum = (xs) => xs.reduce((a, b) => a + b, 0);

function muniBody(m, rel, d) {
  const own = m.own_awards_count || 0;
  const placed = m.awards;
  const placedValue = sum(placed.map((a) => a.award_value || 0));
  const top = [...placed].sort((a, b) => (b.award_value || 0) - (a.award_value || 0)).slice(0, 15);
  const ie = Object.entries(m.irregular_expenditure || {}).sort();
  const kind = m.category === 'Metro' || /metro/i.test(m.category) ? 'metropolitan' : 'local';
  const fc = m.facilityCounts;
  const parts = [];
  parts.push(`<p class="lead">${esc(m.name)} (${esc(m.code)}) is a ${kind} municipality in ${esc(m.province)}${m.district ? `, in the ${esc(m.district)} district` : ''}. Look up any erf or farm in it on the map, and see its construction tenders and audit results below.</p>`);
  parts.push(`<div class="actions"><a class="cta" href="${mapLink(m.bbox, rel)}">Open ${esc(m.name)} on the map</a><a class="cta secondary" href="${rel}guides/find-an-erf/">How to find an erf</a></div>`);
  parts.push('<h2>Key facts</h2>');
  parts.push(dl([
    ['Municipal code', esc(m.code)],
    ['Province', `<a href="../">${esc(m.province)}</a>`],
    m.district ? ['District', esc(m.district)] : null,
    m.wards ? ['Wards (2026)', fmtNum(m.wards.length, 0)] : null,
    m.kznArea ? ['Area', `${esc(m.kznArea)} km²`] : null,
    m.audit_outcome ? [`Audit outcome (${m.audit_year || ''})`, esc(m.audit_outcome)] : null,
    ...ie.map(([y, v]) => [`Irregular expenditure ${y}`, esc(fmtRand(v, 0))]),
    ['Suppliers restricted by the municipality', fmtNum(m.suppliers_restricted_by_municipality || 0, 0)],
  ]));
  parts.push('<h2>Construction tenders awarded</h2>');
  parts.push(`<p>Construction contracts published on the National Treasury's eTenders portal, dated from 1 Dec 2023, up to ${esc(fmtIsoDate(d.meta.updated))}.</p>`);
  parts.push(dl([
    ['Awarded by the municipality itself', own ? `${fmtNum(own, 0)} worth ${esc(fmtRand(m.own_awards_value, 2))}` : 'None published on eTenders'],
    own ? ['Share to EMEs (by value)', `${fmtNum(m.own_awards_eme_share_pct, 1)} %`] : null,
    own && m.own_awards_top_supplier ? ['Largest supplier', `${esc(m.own_awards_top_supplier)} (${fmtNum(m.own_awards_top_supplier_share_pct, 1)} % of value)`] : null,
    own ? ['To suppliers now restricted', fmtNum(m.own_awards_to_restricted_suppliers || 0, 0)] : null,
    ['All awards placed in the municipality', placed.length ? `${fmtNum(placed.length, 0)} worth ${esc(fmtRand(placedValue, 2))}` : 'None'],
  ]));
  if (top.length) {
    parts.push(`<h3>${top.length === placed.length ? 'Awards' : `The ${top.length} largest awards`}</h3>`);
    parts.push(table(['Date', 'Tender', 'Client', 'Supplier', 'Value'], top.map((a) => [
      esc(fmtIsoDate(a.award_date)), `${esc(a.tender_no)}<br><span class="note">${esc(clip(a.description || '', 140))}</span>`, esc(a.client), esc(a.supplier), esc(fmtRand(a.award_value, 2)),
    ]), [4]));
    parts.push('<p class="note">Awards are placed at the tender\'s town on eTenders, which is often the client\'s office rather than the site. A concentration of awards is not a finding of wrongdoing.</p>');
  } else {
    parts.push('<p class="note">Most municipalities publish their awards on their own portals rather than on eTenders, so none shown here does not mean nothing was spent.</p>');
  }
  if (fc) {
    const rows = d.pointLayers.filter((l) => fc.get(l.id)).map((l) => [esc(l.name), fmtNum(fc.get(l.id), 0), esc(layerDate(l, enDate, fmtDate))]);
    parts.push('<h2>Public facilities</h2>');
    parts.push(`<p>From the KwaZulu-Natal provincial GIS. Switch these layers on in the Layers tab of <a href="${mapLink(m.bbox, rel)}">the map</a>.</p>`);
    parts.push(table(['Facility', 'Number', 'Data date'], rows, [1]));
  }
  if (m.wards) {
    parts.push(`<h2>Wards</h2><p>The Municipal Demarcation Board's ward boundaries for the 2026 local government elections.</p>`);
    parts.push(`<ul class="cols">${m.wards.map((w) => `<li><a href="ward-${w.n}/">Ward ${w.n}</a></li>`).join('')}</ul>`);
  }
  parts.push(`<h2>Sources</h2><p class="note">Boundaries: Chief Surveyor-General (map) and Municipal Demarcation Board. Tenders: eTenders, National Treasury. Audit outcomes and irregular expenditure: <a href="${esc(m.municipal_money_url)}" rel="noopener">Municipal Money</a>. Data checked ${esc(fmtIsoDate(d.meta.updated))}.</p>`);
  return parts.join('\n');
}

// Lists on ward pages: what to show beside each name. ECD centres, taxi ranks
// and bridges are counted only: many ECD centres are homes, and the others are codes.
const WARD_LISTS = [
  ['schools', (p) => [p.Phase, p.Sector].filter(Boolean).join(', ').toLowerCase()],
  ['special-schools', (p) => (p.Specialisation || '').toLowerCase()],
  ['universities'], ['tvet'],
  ['hospitals', (p) => p.Type], ['clinics', (p) => p.Type],
  ['police'], ['fire'], ['courts', (p) => p['Court type']],
  ['offices', (p) => p.Department], ['dpwi-property', (p) => [p.Type, p['User department']].filter(Boolean).join(', ').toLowerCase()],
  ['dot-facilities', (p) => p.Type],
  ['mig', (p) => [p.Type, p['Status (at register date)'], p['Total project cost']].filter(Boolean).join(' · ')],
  ['packhouses', (p) => p.Produce], ['dairies'], ['agri-hubs'], ['fpsu'], ['estuaries'], ['ports'], ['airfields', (p) => p.IATA || p['ICAO/ident']],
];
const WARD_COUNTS = ['ecd', 'taxi-ranks', 'bridges'];

function wardBody(w, rel, d) {
  const m = w.muni;
  const meta = (id) => d.pointLayers.find((l) => l.id === id);
  const parts = [];
  parts.push(`<p class="lead">Ward ${w.n} of ${esc(m.name)} (${esc(m.code)})${m.district ? `, ${esc(m.district)} district` : ''}, KwaZulu-Natal, on the Municipal Demarcation Board's ward boundaries for the 2026 local government elections.</p>`);
  parts.push(`<div class="actions"><a class="cta" href="${mapLink(w.bbox, rel)}">Open ward ${w.n} on the map</a><a class="cta secondary" href="../">${esc(m.name)}</a></div>`);
  parts.push(dl([
    ['Ward', `${esc(w.name)}`],
    ['Ward ID', esc(w['Ward ID'])],
    ['Municipality', `<a href="../">${esc(m.name)} (${esc(m.code)})</a>`],
    m.district ? ['District', esc(m.district)] : null,
    ['Area', `${fmtNum(w.area / 1e6, 2)} km²`],
    w['MDB date'] ? ['Boundary date', esc(w['MDB date'])] : null,
  ]));
  const lists = WARD_LISTS.filter(([id]) => w.facilities.get(id)?.length);
  const counts = WARD_COUNTS.filter((id) => w.facilities.get(id)?.length);
  if (lists.length || counts.length) {
    parts.push('<h2>Public facilities in the ward</h2>');
    parts.push('<p>From the KwaZulu-Natal provincial GIS; each layer has its own data date.</p>');
    for (const [id, detail] of lists) {
      const l = meta(id);
      const items = [...w.facilities.get(id)].sort((a, b) => String(a.name).localeCompare(String(b.name)));
      parts.push(`<h3>${esc(l.name)} (${fmtNum(items.length, 0)})</h3>`);
      parts.push(`<ul>${items.slice(0, 60).map((p) => { const x = detail?.(p); return `<li>${esc(p.name)}${x ? ` <span class="note">– ${esc(x)}</span>` : ''}</li>`; }).join('')}</ul>`);
      if (items.length > 60) parts.push(`<p class="note">And ${fmtNum(items.length - 60, 0)} more on the map.</p>`);
    }
    if (counts.length) parts.push(dl(counts.map((id) => [meta(id).name, fmtNum(w.facilities.get(id).length, 0)])));
  } else {
    parts.push('<p>No facilities from the provincial layers fall inside this ward.</p>');
  }
  const i = m.wards.indexOf(w);
  const near = [m.wards[i - 1], m.wards[i + 1]].filter(Boolean);
  if (near.length) parts.push(`<p>Other wards: ${near.map((x) => `<a href="../ward-${x.n}/">Ward ${x.n}</a>`).join(' · ')} · <a href="../#wards">all ${fmtNum(m.wards.length, 0)} wards</a></p>`);
  parts.push('<h2>Sources</h2><p class="note">Ward boundaries: Municipal Demarcation Board. Facilities: KwaZulu-Natal provincial GIS (schools Q3 2023, ECD centres 2021/22, bridges 2020, MIG register c. 2017–2023). Property boundaries on the map: Chief Surveyor-General.</p>');
  return parts.join('\n');
}

function provinceBody(prov, munis, rel, d) {
  const value = sum(munis.map((m) => sum(m.awards.map((a) => a.award_value || 0))));
  const n = sum(munis.map((m) => m.awards.length));
  const outcomes = new Map();
  for (const m of munis) if (m.audit_outcome) outcomes.set(m.audit_outcome, (outcomes.get(m.audit_outcome) || 0) + 1);
  const all = munis.flatMap((m) => [m.bbox]);
  const box = [Math.min(...all.map((b) => b[0])), Math.min(...all.map((b) => b[1])), Math.max(...all.map((b) => b[2])), Math.max(...all.map((b) => b[3]))];
  const parts = [];
  parts.push(`<p class="lead">The ${fmtNum(munis.length, 0)} local and metropolitan municipalities of ${esc(prov)}: property maps, construction tenders and audit outcomes.</p>`);
  parts.push(`<div class="actions"><a class="cta" href="${mapLink(box, rel)}">Open ${esc(prov)} on the map</a></div>`);
  parts.push(`<p>Since 1 Dec 2023, eTenders lists ${fmtNum(n, 0)} construction awards worth ${esc(fmtRandShort(value))} placed in ${esc(prov)}'s municipalities.</p>`);
  parts.push(table(['Municipality', 'Code', 'Audit outcome', 'Own awards', 'Awards placed here'],
    munis.map((m) => [`<a href="${m.slug}/">${esc(m.name)}</a>`, esc(m.code), esc(m.audit_outcome ? `${m.audit_outcome} (${m.audit_year})` : '–'), fmtNum(m.own_awards_count || 0, 0), fmtNum(m.awards.length, 0)]), [3, 4]));
  if (outcomes.size) parts.push(`<h2>Audit outcomes</h2><ul>${[...outcomes.entries()].sort((a, b) => b[1] - a[1]).map(([o, c]) => `<li>${esc(o)}: ${fmtNum(c, 0)}</li>`).join('')}</ul>`);
  const counts = saCounts(d.sa, prov);
  if (counts?.length && prov !== 'KwaZulu-Natal') {
    parts.push(`<h2>${esc(prov)} reference layers</h2><p>The map's Layers tab also carries ${esc(prov)} layers from a national GIS set (sources and dates per layer on the Data page), among them ${counts.slice(0, -1).join(', ')} and ${counts.at(-1)}, with municipal and education district boundaries, main and tertiary roads, railways, airfields, Eskom transmission lines and substations, grid connection capacity, power stations, police stations, post offices, SASSA pay points and mines.</p>`);
  }
  if (prov === 'KwaZulu-Natal') {
    parts.push(`<h2>KwaZulu-Natal reference layers</h2><p>For KwaZulu-Natal the map also carries ${fmtNum(d.kzn.features, 0)} features from the provincial GIS in ${fmtNum(d.kzn.layers.length, 0)} layers: 2026 wards, provincial roads, schools, clinics, police and fire stations, courts, bridges, dams, protected areas, government property, MIG projects and agricultural facilities. Each municipality's page lists its wards, and each ward's page the facilities inside it.</p>`);
    if (counts?.length) parts.push(`<p>From national services it adds ${counts.slice(0, -1).join(', ')} and ${counts.at(-1)} for KwaZulu-Natal, with Eskom transmission lines and substations, grid connection capacity, post offices and SASSA pay points.</p>`);
  }
  parts.push(`<p class="note">Tenders from eTenders (National Treasury); audit outcomes from Municipal Money. Data checked ${esc(fmtIsoDate(d.meta.updated))}.</p>`);
  return parts.join('\n');
}

// ---------------------------------------------------------------- build

export function build(siteDir, siteUrl, { root = ROOT } = {}) {
  if (!/^https?:\/\/.+\/$/.test(siteUrl)) throw new Error(`site URL must be absolute and end in "/": ${siteUrl}`);
  SITE = siteUrl;
  const indexIn = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  if (!indexIn.includes('<!-- seo:head') || !indexIn.includes('<!-- seo:links -->')) throw new Error('index.html lacks the seo:head or seo:links marker (was the site already built?)');
  const d = loadData(root);
  const pages = [];
  const write = (rel, { lastmod, ...page }) => {
    const depth = rel.split('/').filter(Boolean).length;
    const up = '../'.repeat(depth);
    const url = siteUrl + rel;
    const html = shell({ ...page, rel: up, url });
    const file = path.join(siteDir, rel, 'index.html');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, html);
    pages.push({ loc: url, lastmod, title: page.title, file });
  };
  const home = [BRAND, siteUrl];
  const dataDate = d.meta.updated;

  // Guides
  write('guides/', {
    title: `Guides: erven, farms, SG codes and Lo coordinates – ${BRAND}`,
    description: 'Plain guides to finding South African properties: erven and farm portions, the 21-digit SG code, Lo coordinates, measuring and exporting, and the tenders map.',
    h1: 'Guides', crumbs: [home, ['Guides', `${siteUrl}guides/`]], lastmod: GUIDES_UPDATED,
    body: `<ul class="cards">${GUIDES.map((g) => `<li><a href="${g.slug}/">${esc(g.title)}</a><p>${esc(g.description)}</p></li>`).join('')}</ul>`,
  });
  for (const g of GUIDES) {
    const url = `${siteUrl}guides/${g.slug}/`;
    const related = g.related.map((s) => GUIDES.find((x) => x.slug === s)).filter(Boolean);
    write(`guides/${g.slug}/`, {
      title: `${g.title} – ${BRAND}`, description: g.description, h1: g.title, lastmod: GUIDES_UPDATED,
      crumbs: [home, ['Guides', `${siteUrl}guides/`], [g.title, url]],
      body: g.body.replaceAll('{rel}', '../../') + (related.length ? `\n<h2>Related guides</h2><ul>${related.map((x) => `<li><a href="../${x.slug}/">${esc(x.title)}</a></li>`).join('')}</ul>` : '')
        + '\n<div class="actions"><a class="cta" href="../../">Open the map</a></div>',
      jsonld: [{
        '@context': 'https://schema.org', '@type': 'TechArticle', headline: g.title, description: g.description, inLanguage: 'en-ZA',
        dateModified: GUIDES_UPDATED, mainEntityOfPage: url, author: { '@type': 'Organization', name: BRAND, url: siteUrl },
        publisher: { '@type': 'Organization', name: BRAND, url: siteUrl, logo: { '@type': 'ImageObject', url: `${siteUrl}icons/icon-512.png` } },
      }],
    });
  }

  // Provinces and municipalities
  const byProv = new Map(PROVINCES.map((p) => [p, []]));
  for (const m of d.munis) (byProv.get(m.province) || byProv.set(m.province, []).get(m.province)).push(m);
  for (const list of byProv.values()) list.sort((a, b) => a.name.localeCompare(b.name));
  write('municipalities/', {
    title: `South African municipalities: property maps, tenders and audits – ${BRAND}`,
    description: `All ${d.munis.length} local and metropolitan municipalities by province, each with its property map, construction tenders from eTenders and audit outcome.`,
    h1: 'Municipalities by province', crumbs: [home, ['Municipalities', `${siteUrl}municipalities/`]], lastmod: dataDate,
    body: [...byProv.entries()].filter(([, l]) => l.length).map(([p, l]) => `<h2><a href="${slug(p)}/">${esc(p)}</a></h2><ul class="cols">${l.map((m) => `<li><a href="${slug(p)}/${m.slug}/">${esc(m.name)}</a></li>`).join('')}</ul>`).join('\n'),
  });
  for (const [prov, list] of byProv) {
    if (!list.length) continue;
    const ps = slug(prov);
    const provCrumb = [prov, `${siteUrl}municipalities/${ps}/`];
    write(`municipalities/${ps}/`, {
      title: `${prov} municipalities: property maps, tenders and audits – ${BRAND}`,
      description: clip(`Property maps, construction tenders and audit outcomes for the ${list.length} municipalities of ${prov}, from Chief Surveyor-General, eTenders and Municipal Money data.`, 160),
      h1: `${prov} municipalities`, lastmod: dataDate,
      crumbs: [home, ['Municipalities', `${siteUrl}municipalities/`], provCrumb],
      body: provinceBody(prov, list, '../../', d),
      jsonld: [{ '@context': 'https://schema.org', '@type': 'AdministrativeArea', name: prov, containedInPlace: { '@type': 'Country', name: 'South Africa' } }],
    });
    for (const m of list) {
      const murl = `${siteUrl}municipalities/${ps}/${m.slug}/`;
      const awards = m.awards.length ? `${m.awards.length} construction awards since Dec 2023` : 'construction tenders';
      write(`municipalities/${ps}/${m.slug}/`, {
        title: `${m.name} (${m.code}) property map, tenders and audit – ${BRAND}`,
        description: clip(`${m.name} municipality, ${prov}: find any erf or farm on the map${m.wards ? `, its ${m.wards.length} wards` : ''}, ${awards} and the ${m.audit_year || ''} audit outcome.`.replace(/\s+/g, ' '), 160),
        h1: `${m.name} (${m.code})`, lastmod: dataDate,
        crumbs: [home, ['Municipalities', `${siteUrl}municipalities/`], provCrumb, [m.name, murl]],
        body: muniBody(m, '../../../', d),
        jsonld: [{
          '@context': 'https://schema.org', '@type': 'AdministrativeArea', name: `${m.name} Municipality`, identifier: m.code, url: murl,
          containedInPlace: { '@type': 'AdministrativeArea', name: prov },
          geo: { '@type': 'GeoShape', box: `${m.bbox[1].toFixed(4)} ${m.bbox[0].toFixed(4)} ${m.bbox[3].toFixed(4)} ${m.bbox[2].toFixed(4)}` },
        }],
      });
      for (const w of m.wards || []) {
        const wurl = `${murl}ward-${w.n}/`;
        const fac = WARD_LISTS.map(([id]) => [id, w.facilities.get(id)?.length || 0]).filter(([, n]) => n);
        const bits = fac.slice(0, 3).map(([id, n]) => `${n} ${d.pointLayers.find((l) => l.id === id).name.toLowerCase()}`);
        write(`municipalities/${ps}/${m.slug}/ward-${w.n}/`, {
          title: `${m.name} Ward ${w.n}: ward map, schools and clinics – ${BRAND}`,
          description: clip(`Map of ${m.name} Ward ${w.n} (${w['Ward ID']}), KwaZulu-Natal, on the 2026 ward boundaries${bits.length ? `, with ${bits.join(', ')}` : ''} and the property boundaries inside it.`, 160),
          h1: `${m.name} Ward ${w.n}`, lastmod: d.kzn.built,
          crumbs: [home, ['Municipalities', `${siteUrl}municipalities/`], provCrumb, [m.name, murl], [`Ward ${w.n}`, wurl]],
          body: wardBody(w, '../../../../', d),
          jsonld: [{
            '@context': 'https://schema.org', '@type': 'AdministrativeArea', name: `${m.name} Ward ${w.n}`, identifier: w['Ward ID'], url: wurl,
            containedInPlace: { '@type': 'AdministrativeArea', name: `${m.name} Municipality`, url: murl },
          }],
        });
      }
    }
  }

  // The map page: canonical, share image, structured data and links into the pages above.
  const head = [
    `<link rel="canonical" href="${siteUrl}">`,
    `<meta property="og:url" content="${siteUrl}">`,
    `<meta property="og:image" content="${siteUrl}icons/og.png">`,
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    `<meta name="twitter:image" content="${siteUrl}icons/og.png">`,
    `<script type="application/ld+json">${JSON.stringify([
      { '@context': 'https://schema.org', '@type': 'WebSite', name: BRAND, alternateName: 'Bheka property map', url: siteUrl, inLanguage: ['en-ZA', 'af', 'zu'] },
      {
        '@context': 'https://schema.org', '@type': 'WebApplication', name: BRAND, url: siteUrl, applicationCategory: 'UtilitiesApplication', operatingSystem: 'Any (web browser)',
        isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'ZAR' }, inLanguage: ['en-ZA', 'af', 'zu'],
        description: 'Free map of South African property boundaries: find erven, farms and holdings by number, name, SG code or coordinates; see areas, servitudes and Lo coordinates; draw, measure and export to KML, DXF and GPX.',
        featureList: ['Erf and farm search', '21-digit SG code lookup', 'Lo coordinate conversion', 'Area and distance measurement', 'Elevation profiles', 'KML, GeoJSON, GPX, DXF and CSV export', 'Construction tenders map', 'KwaZulu-Natal wards and facilities'],
      },
    ]).replace(/</g, '\\u003c')}</script>`,
  ].join('\n  ');
  const links = '<a class="link" href="guides/" data-i18n="footerGuides">Guides</a>\n      <a class="link" href="municipalities/" data-i18n="footerMunicipalities">Municipalities</a>';
  fs.writeFileSync(path.join(siteDir, 'index.html'), indexIn.replace(/<!-- seo:head[^>]*-->/, head).replace('<!-- seo:links -->', links));

  // 404, robots and sitemap
  fs.writeFileSync(path.join(siteDir, '404.html'), shell({
    rel: siteUrl, url: `${siteUrl}404.html`, noindex: true, title: `Page not found – ${BRAND}`, description: 'This page does not exist.', h1: 'Page not found',
    body: `<p>This page does not exist. <a href="${siteUrl}">Open the map</a>, read the <a href="${siteUrl}guides/">guides</a> or browse <a href="${siteUrl}municipalities/">municipalities</a>.</p>`,
  }));
  fs.writeFileSync(path.join(siteDir, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}sitemap.xml\n`);
  const urls = [{ loc: siteUrl, lastmod: dataDate }, ...pages];
  fs.writeFileSync(path.join(siteDir, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${esc(u.loc)}</loc><lastmod>${u.lastmod}</lastmod></url>`).join('\n')}\n</urlset>\n`);
  return { pages, urls };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [siteDir, siteUrl] = process.argv.slice(2);
  if (!siteDir || !siteUrl) { console.error('usage: node tools/seo/build.mjs <site dir> <site URL ending in />'); process.exit(2); }
  const url = siteUrl.endsWith('/') ? siteUrl : `${siteUrl}/`;
  const { pages } = build(siteDir, url, { root: siteDir });
  console.log(`${pages.length} pages, sitemap with ${pages.length + 1} URLs, for ${url}`);
}
