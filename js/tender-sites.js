// Project sites read from tender documents: anchors when zoomed out, each
// project's points when zoomed in, and the project list in the Tenders tab.

import { h, fill, icon, debounce, copyChip } from './dom.js';
import { t } from './i18n.js';
import { fmtNum, toLo } from './geo.js';
import { summaryText, bareTenderNo } from './copy-text.js';
import { fmtIsoDate } from './procurement-data.js';
import {
  TS_DATA, SITE_ZOOM, TS_GROUPS, groupById, prepareSites, pointDetail, crsKind, emptySiteFilter, filterSites, siteOrder, siteBounds,
} from './tender-sites-data.js';

const LF = window.L;
const LIST_MAX = 40;

export const TS_CREDIT = 'tender documents (project sites)';

export function createTenderSites({ map, focusMap, isMobile, requestOn, onLoad }) {
  const st = {
    loaded: false, loading: null, error: null, showing: null, on: false, sectionOpen: false,
    sites: [], byId: new Map(), points: [], meta: {}, filter: emptySiteFilter(), shown: [],
  };

  // Zoomed out: one anchor per project. Zoomed in: the points, plus anchors of projects
  // placed only approximately. A marker can belong to one cluster group only, so those
  // anchors are made twice. Clusters take the shape of what they hold: diamonds for
  // projects, squares for points.
  const group = (shape) => LF.markerClusterGroup({
    credit: TS_CREDIT,
    chunkedLoading: true,
    showCoverageOnHover: false,
    spiderfyOnMaxZoom: true,
    maxClusterRadius: (z) => (z < SITE_ZOOM ? 40 : z < 15 ? 28 : 14),
    iconCreateFunction: (c) => {
      const n = c.getChildCount();
      const size = n < 10 ? 32 : n < 100 ? 38 : 44;
      return LF.divIcon({ className: `ts-cluster ${shape}`, iconSize: [size, size], html: `<span>${fmtNum(n, 0)}</span>` });
    },
  });
  const low = group('projects');
  const high = group('points');
  const anchorsLow = [];
  const anchorsHigh = [];
  const pins = [];

  const popupOptions = () => ({ maxWidth: 320, minWidth: 240, maxHeight: isMobile() ? Math.round(window.innerHeight * 0.42) : null, className: 'proc-popup', autoPanPaddingTopLeft: [16, 70], autoPanPaddingBottomRight: [16, isMobile() ? 160 : 40] });

  function anchorMarker(s) {
    const m = LF.marker([s.lat, s.lon], {
      icon: LF.divIcon({ className: s.located ? 'ts-site' : 'ts-site approx', iconSize: [18, 18] }),
      riseOnHover: true,
      alt: s.project,
    });
    m.bindTooltip(() => h('span', null, s.located ? s.project : `${s.project} (${t('tsApproxShort')})`), { direction: 'top', offset: [0, -8] });
    m.bindPopup(() => sitePopup(s), popupOptions());
    return m;
  }

  function pointMarker(p) {
    const g = groupById(p.group);
    const m = LF.marker([p.lat, p.lon], {
      icon: LF.divIcon({ className: g.color ? 'ts-pt' : 'ts-pt hollow', iconSize: [12, 12], html: g.color ? `<i style="background:${g.color}"></i>` : '<i></i>' }),
      riseOnHover: true,
      alt: p.type,
    });
    m.bindTooltip(() => h('span', null, [p.type, pointDetail(p)].filter(Boolean).join(': ')), { direction: 'top', offset: [0, -6] });
    m.bindPopup(() => pointPopup(p), popupOptions());
    return m;
  }

  // ------------------------------------------------------------ popups

  const row = (label, value, attrs) => (value === null || value === undefined || value === '' ? null : [h('dt', null, label), h('dd', attrs || null, value)]);
  const flag = (text) => (text ? h('p', { class: 'pop-flag' }, icon('i-warn'), h('span', null, text)) : null);

  const chip = (key, text) => copyChip(t(key), text, t('copiedWhat', { what: t(key) }));
  const siteText = (s) => summaryText(s.project, [
    [t('popTender'), bareTenderNo(s.tender_no)], [t('popClient'), s.client], [t('tsPopWork'), [s.library, s.category].filter(Boolean).join(' · ')],
    [t('tsPopTown'), s.town], [t('tsPopMunicipality'), s.municipality]]);

  function sitePopup(s) {
    return h('div', { class: 'proc-pop' },
      h('p', { class: 'pop-kicker' }, t(s.located ? 'tsKickerLocated' : 'tsKickerApprox')),
      h('h3', null, s.project),
      h('dl', null,
        row(t('popTender'), bareTenderNo(s.tender_no)),
        row(t('popClient'), s.client),
        row(t('tsPopWork'), [s.library, s.category].filter(Boolean).join(' · ')),
        row(t('tsPopTown'), s.town),
        row(t('tsPopMunicipality'), s.municipality),
        s.located ? row(t('tsPopPoints'), s.drawing_points ? t('tsPopPointsDrawn', { n: fmtNum(s.points, 0), d: fmtNum(s.drawing_points, 0) }) : fmtNum(s.points, 0)) : null),
      s.located ? null : h('p', { class: 'pop-basis' }, t('tsPopBasis')),
      flag(/some points/i.test(s.flag || '') ? t('tsFlagSome', { prov: s.province }) : s.flag ? t('tsFlagProvince', { prov: s.province }) : null),
      s.located ? h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn small', onclick: () => showSite(s) }, icon('i-zoom'), t('tsShowPoints', { n: fmtNum(s.points, 0) }))) : null,
      h('div', { class: 'quick-copy' }, chip('qcDetails', () => siteText(s)), s.tender_no ? chip('qcTenderNo', bareTenderNo(s.tender_no)) : null),
    );
  }

  function pointPopup(p) {
    const s = st.byId.get(p.site);
    return h('div', { class: 'proc-pop' },
      h('p', { class: 'pop-kicker' }, p.type),
      h('h3', null, s.project),
      h('dl', null,
        row(t('tsPopLabel'), pointDetail(p)),
        row(t('tsPopRaw'), p.raw, { class: 'mono' }),
        row(t('tsPopCrs'), p.crs),
        row(t('decimalDeg'), `${fmtNum(p.lat, 6)}; ${fmtNum(p.lon, 6)}`, { class: 'mono' }),
        row(t('tsPopConfidence'), t(`tsConf${p.confidence}`)),
        row(t('tsPopSource'), p.from_drawing ? t('tsPopSourceDrawing', { file: p.source_file, page: p.source_page }) : t('tsPopSourceVal', { file: p.source_file, page: p.source_page })),
        row(t('popTender'), [bareTenderNo(s.tender_no), s.client].filter(Boolean).join(' · ')),
        row(t('tsPopMunicipality'), p.municipality)),
      flag(crsKind(p.crs) === 'inferred' ? t('tsZoneInferred') : null),
      flag(p.confidence === 'Low' ? t('tsLowConfidence') : null),
      flag(p.ocr ? t('tsOcr') : null),
      flag(p.cape_datum ? t('tsCapeDatum') : null),
      s.points > 1 ? h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn small', onclick: () => showSite(s) }, icon('i-zoom'), t('tsShowProject', { n: fmtNum(s.points, 0) }))) : null,
      h('div', { class: 'quick-copy' },
        chip('qcCoords', `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`),
        chip('loCoordsLabel', () => { const lo = toLo(p.lat, p.lon); return `Lo${lo.lo} Y ${lo.y.toFixed(2)} X ${lo.x.toFixed(2)}`; }),
        chip('qcDetails', () => `${siteText(s)}\n${p.type}: ${pointDetail(p)}\n${t('decimalDeg')}: ${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`)),
    );
  }

  // ------------------------------------------------------------ data and layers

  async function getJSON(url) {
    const r = await fetch(url, { credentials: 'omit' });
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.json();
  }

  function ensureLoaded() {
    if (st.loaded) return Promise.resolve();
    if (st.loading) return st.loading;
    st.error = null;
    st.loading = Promise.all([getJSON(TS_DATA.sites), getJSON(TS_DATA.points)])
      .then(([sitesFC, pointsFC]) => {
        Object.assign(st, prepareSites(sitesFC, pointsFC));
        for (const s of st.sites) {
          anchorsLow[s.i] = anchorMarker(s);
          if (!s.located) anchorsHigh[s.i] = anchorMarker(s);
        }
        for (const p of st.points) pins[p.i] = pointMarker(p);
        st.loaded = true;
        fillGroups();
      })
      .catch((e) => { st.error = e; throw e; })
      .finally(() => { st.loading = null; onLoad?.(); });
    return st.loading;
  }

  function fillGroups() {
    st.shown = filterSites(st.sites, st.filter);
    low.clearLayers();
    high.clearLayers();
    low.addLayers(st.shown.map((s) => anchorsLow[s.i]));
    high.addLayers(st.shown.flatMap((s) => (s.located ? s.pts.map((p) => pins[p.i]) : [anchorsHigh[s.i]])));
  }

  function applyZoom() {
    if (!st.on || !st.loaded) return;
    const [show, hide] = map.getZoom() >= SITE_ZOOM ? [high, low] : [low, high];
    if (map.hasLayer(hide)) map.removeLayer(hide);
    if (!map.hasLayer(show)) map.addLayer(show);
  }
  map.on('zoomend', applyZoom);

  function setVisible(on) {
    st.on = on;
    if (!on) {
      for (const g of [low, high]) if (map.hasLayer(g)) map.removeLayer(g);
      st.showing = Promise.resolve();
    } else {
      st.showing = ensureLoaded().then(applyZoom).catch(() => {});
    }
    return st.showing;
  }

  // ------------------------------------------------------------ moving the map

  /** Fit the project's points, never zooming out so far that they turn back into an anchor. */
  function showSite(s) {
    map.closePopup();
    focusMap();
    const b = LF.latLngBounds(siteBounds(s));
    const z = Math.max(SITE_ZOOM, Math.min(16, map.getBoundsZoom(b.pad(0.15))));
    map.setView(b.getCenter(), z);
  }

  async function openSite(s) {
    if (!st.on) await requestOn();
    await st.showing;
    if (s.located) { showSite(s); return; }
    focusMap();
    map.setView([s.lat, s.lon], Math.max(map.getZoom(), 13), { animate: false });
    const m = anchorsHigh[s.i];
    high.zoomToShowLayer(m, () => m.openPopup());
  }

  // ------------------------------------------------------------ legend and pane

  function legendBlock() {
    if (!st.on || !st.loaded) return null;
    return h('div', { class: 'lg-block' },
      h('div', { class: 'lg-title' }, t('tsLegendTitle')),
      h('div', { class: 'lg-row' }, h('span', { class: 'lg-site' }), t('tsLegendLocated')),
      h('div', { class: 'lg-row' }, h('span', { class: 'lg-site approx' }), t('tsLegendApprox')),
      TS_GROUPS.map((g) => h('div', { class: 'lg-row' }, h('span', { class: g.color ? 'lg-sq' : 'lg-sq hollow', style: g.color ? `background:${g.color}` : null }), t(g.key))),
      h('div', { class: 'lg-note' }, t('tsLegendZoom')));
  }

  function list() {
    const rows = [...st.shown].sort(siteOrder);
    return [
      h('p', { class: 'note', role: 'status' }, t('tsCount', { n: fmtNum(rows.length, 0), total: fmtNum(st.sites.length, 0) })),
      rows.slice(0, LIST_MAX).map((s) => h('button', { type: 'button', class: 'result', onclick: () => openSite(s) },
        h('span', { class: 't' }, s.project),
        h('span', { class: 's' }, [bareTenderNo(s.tender_no), s.client, s.located ? t('tsPointsN', { n: fmtNum(s.points, 0) }) : t('tsApproxShort')].filter(Boolean).join(' · ')))),
      rows.length > LIST_MAX ? h('p', { class: 'note' }, t('tsMore', { n: fmtNum(rows.length - LIST_MAX, 0) })) : null,
    ];
  }

  function applyFilter() {
    fillGroups();
    const host = document.getElementById('ts-list');
    if (host) fill(host, list());
  }

  function body() {
    if (!st.loaded) {
      if (!st.error) return h('p', { class: 'skeleton', role: 'status' }, t('tsLoading'));
      return [h('p', { class: 'note' }, t('tsLoadFailed')),
        h('button', { type: 'button', class: 'btn small', onclick: () => { ensureLoaded().catch(() => {}); } }, t('retry'))];
    }
    const m = st.meta;
    const n = (v) => fmtNum(v || 0, 0);
    const libraries = [...new Set(st.sites.map((s) => s.library))].sort();
    return [
      h('p', null, t('tsIntro', { projects: n(m.projects), located: n(m.located), points: n(m.points), approx: n(m.approximate), none: n(m.not_located), date: fmtIsoDate(m.compiled) })),
      h('p', { class: 'warn info' }, icon('i-warn'), h('span', null, t('tsDisclaimer'))),
      h('div', { class: 'filter-grid' },
        h('label', { class: 'field wide' }, h('span', null, t('tsSearch')),
          h('input', { id: 'ts-q', type: 'search', value: st.filter.q, autocomplete: 'off', oninput: debounce((e) => { st.filter = { ...st.filter, q: e.target.value }; applyFilter(); }, 200) })),
        h('label', { class: 'field wide' }, h('span', null, t('tsLibrary')),
          h('select', { id: 'ts-library', 'aria-label': t('tsLibrary'), onchange: (e) => { st.filter = { ...st.filter, library: e.target.value }; applyFilter(); } },
            [['', t('any')], ...libraries.map((l) => [l, l])].map(([v, text]) => h('option', { value: v, selected: v === st.filter.library || null }, text))))),
      h('div', { id: 'ts-list' }, list()),
      h('div', { class: 'actions' },
        h('a', { class: 'btn small', href: TS_DATA.pointsCsv, download: 'project_site_points.csv' }, icon('i-download'), t('tsDownloadPoints')),
        h('a', { class: 'btn small', href: TS_DATA.points, download: 'project_site_points.geojson' }, icon('i-download'), t('tsDownloadGeo')),
        h('a', { class: 'btn small', href: TS_DATA.projectsCsv, download: 'tender_projects.csv' }, icon('i-download'), t('tsDownloadProjects', { n: n(m.projects) }))),
      h('div', { class: 'disclaimer' },
        h('p', null, t('tsMethodPoints', { wgs: n(m.points_published_wgs84), lo: n(m.points_converted_lo), inferred: n(m.points_zone_inferred) })),
        h('p', null, t('tsMethodSources', { drawings: n(m.points_from_drawings), ocr: n(m.points_ocr), far: n(m.points_dropped_far), refs: n(m.points_refs_excluded) })),
        h('p', null, t('tsMethodConfidence', { high: n(m.confidence?.High), medium: n(m.confidence?.Medium), low: n(m.confidence?.Low) })),
        h('p', null, t('tsMethodPrivacy'))),
    ];
  }

  function section() {
    return h('details', { id: 'ts-section', open: st.sectionOpen || null, ontoggle: (e) => { st.sectionOpen = e.target.open; } },
      h('summary', null, st.loaded ? t('tsTitle', { n: fmtNum(st.sites.length, 0) }) : t('procLayerSites')),
      h('div', { class: 'inner', id: 'ts-inner' }, body()));
  }

  return { ensureLoaded, setVisible, legendBlock, section, openSite, state: st, layers: [low, high] };
}
