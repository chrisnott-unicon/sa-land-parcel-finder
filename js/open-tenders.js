// Construction tenders open for bids on eTenders: map points coloured by how soon they
// close, and a list in the Tenders tab. The daily refresh replaces the file.

import { h, fill, icon, download, debounce, copyChip } from './dom.js';
import { t } from './i18n.js';
import { fmtNum } from './geo.js';
import { summaryText, bareTenderNo } from './copy-text.js';
import { PROVINCES } from './parcel.js';
import { fmtIsoDate } from './procurement-data.js';
import { OT_DATA, URGENCY, prepareOpen, emptyOpenFilter, filterOpen, openOrder, fmtClosing, openToCSV, refreshOpen, closingTime } from './open-tenders-data.js';

const LF = window.L;
const LIST_MAX = 40;
const COLOR = Object.fromEntries(URGENCY.map((u) => [u.id, u.color]));

export const OT_CREDIT = '<a href="https://www.etenders.gov.za" rel="noopener">eTenders</a> (open tenders)';

export function createOpenTenders({ map, focusMap, isMobile, requestOn, onLoad }) {
  const st = { loaded: false, loading: null, error: null, showing: null, on: false, sectionOpen: false, recs: [], meta: {}, filter: emptyOpenFilter(), shown: [] };

  // Open tenders often share a town point with award circles; their own pane keeps the pins on top.
  if (!map.getPane('otPoints')) map.createPane('otPoints').style.zIndex = 610;
  // A pin points at the place with its tip, so its body stands clear of the award circle on the same point.
  const tip = (size) => [size / 2, Math.round(size / 2 + size * 0.54)];
  const cluster = LF.markerClusterGroup({
    credit: OT_CREDIT,
    clusterPane: 'otPoints',
    chunkedLoading: true,
    showCoverageOnHover: false,
    spiderfyOnMaxZoom: true,
    maxClusterRadius: (z) => (z < 9 ? 50 : 36),
    // A cluster takes the colour of its most urgent tender.
    iconCreateFunction: (c) => {
      const kids = c.getAllChildMarkers();
      const u = URGENCY.find((x) => kids.some((m) => m.options.urgency === x.id))?.id || 'later';
      const n = kids.length;
      const size = n < 10 ? 34 : n < 100 ? 40 : 46;
      return LF.divIcon({ className: `ot-cluster ${u}`, iconSize: [size, size], iconAnchor: tip(size), html: `<span>${fmtNum(n, 0)}</span>` });
    },
  });
  const markers = [];

  // On a phone the map shows above the bottom sheet only, so a long popup scrolls inside itself.
  const popupOptions = () => ({ maxWidth: 330, minWidth: 240, maxHeight: isMobile() ? Math.round(window.innerHeight * 0.42) : null, className: 'proc-popup', autoPanPaddingTopLeft: [16, 70], autoPanPaddingBottomRight: [16, isMobile() ? 160 : 40] });

  const closesIn = (r) => (r.days <= 0 ? t('otClosesToday') : r.days === 1 ? t('otClosesTomorrow') : t('otClosesIn', { n: fmtNum(r.days, 0) }));
  // With the time: "closes today, 23:30"; further out, the date too.
  const closesWhen = (r) => (r.days <= 1 ? `${closesIn(r)}, ${closingTime(r.closing)}` : `${closesIn(r)} · ${fmtClosing(r.closing)}`);
  const briefingText = (b) => (b ? [b.date ? fmtClosing(b.date) : null, b.date && Date.parse(b.date) < Date.now() ? t('otBriefingHeld') : null,
    b.compulsory ? t('otBriefingCompulsory') : t('otBriefingOptional'), b.venue].filter(Boolean).join(' · ') : null);
  const gradeText = (g) => (g ? t('otGradeValue', { g }) : null);

  function marker(r) {
    const m = LF.marker([r.lat, r.lon], {
      icon: LF.divIcon({ className: `ot-pin ${r.urgency}`, iconSize: [16, 16], iconAnchor: tip(16), tooltipAnchor: [0, -22], popupAnchor: [0, -20], html: '<i></i>' }),
      pane: 'otPoints',
      urgency: r.urgency,
      riseOnHover: true,
      alt: bareTenderNo(r.tender_no) || r.client,
    });
    m.bindTooltip(() => h('span', null, `${bareTenderNo(r.tender_no) || r.client} · ${closesWhen(r)}`), { direction: 'top', offset: [0, -2] });
    m.bindPopup(() => popup(r), popupOptions());
    return m;
  }

  // ------------------------------------------------------------ popup

  const row = (label, value) => (value === null || value === undefined || value === '' ? null : [h('dt', null, label), h('dd', null, value)]);
  const chip = (key, text) => copyChip(t(key), text, t('copiedWhat', { what: t(key) }));

  const tenderText = (r) => summaryText(`${t('popTender')} ${bareTenderNo(r.tender_no) || '–'}: ${r.description}`, [
    [t('popClient'), r.client],
    [t('popCategory'), r.category],
    [t('otClosing'), `${fmtClosing(r.closing)} (${closesIn(r)})`],
    [t('otBriefing'), briefingText(r.briefing)],
    [t('otGrade'), gradeText(r.cidb_grade)],
    [t('popPlace'), [r.place || r.town, r.municipality].filter(Boolean).join(', ')],
    [t('province'), r.province],
    [t('otPublished'), r.published ? fmtIsoDate(r.published) : null],
    [t('otNotice'), r.etenders_url],
  ], t('copySourceOpen', { date: fmtIsoDate(new Date().toISOString().slice(0, 10)) }));

  function popup(r) {
    return h('div', { class: 'proc-pop' },
      h('p', { class: `pop-kicker ot-kicker ${r.urgency}` }, `${t('otKicker')} · ${closesWhen(r)}`),
      h('h3', null, r.description),
      h('dl', null,
        row(t('popTender'), bareTenderNo(r.tender_no)),
        row(t('popClient'), r.client),
        row(t('popCategory'), r.category),
        row(t('otClosing'), fmtClosing(r.closing)),
        row(t('otBriefing'), briefingText(r.briefing)),
        row(t('otGrade'), gradeText(r.cidb_grade)),
        row(t('popPlace'), [r.place || r.town, r.municipality].filter(Boolean).join(', ')),
        row(t('otPublished'), r.published ? fmtIsoDate(r.published) : null)),
      h('p', { class: 'pop-basis' }, r.location_precision === 'place in description' ? t('otPlaceDesc', { place: r.place })
        : t(/^municipality/.test(r.location_precision || '') ? 'otPlaceMuni' : 'otPlaceBasis')),
      /province differs/.test(r.location_precision || '') ? h('p', { class: 'pop-flag' }, icon('i-warn'), h('span', null, t('popProvinceDiffers', { prov: r.province }))) : null,
      h('div', { class: 'actions' },
        h('a', { class: 'btn small', href: r.etenders_url, target: '_blank', rel: 'noopener' }, t(r.documents ? 'otOpenDocs' : 'otOpenEtenders'))),
      h('div', { class: 'quick-copy' },
        chip('qcDetails', () => tenderText(r)),
        r.tender_no ? chip('qcTenderNo', bareTenderNo(r.tender_no)) : null,
        chip('qcClosing', `${fmtClosing(r.closing)}`)),
    );
  }

  // ------------------------------------------------------------ data and layer

  function ensureLoaded() {
    if (st.loaded) return Promise.resolve();
    if (st.loading) return st.loading;
    st.error = null;
    st.loading = fetch(OT_DATA.open, { credentials: 'omit' })
      .then((r) => { if (!r.ok) throw new Error(`${OT_DATA.open}: HTTP ${r.status}`); return r.json(); })
      .then((fc) => {
        st.meta = fc.meta || {};
        st.recs = prepareOpen(fc);
        for (const r of st.recs) markers[r.i] = marker(r);
        st.loaded = true;
        fillCluster();
        setInterval(tick, 60000);
      })
      .catch((e) => { st.error = e; throw e; })
      .finally(() => { st.loading = null; onLoad?.(); });
    return st.loading;
  }

  // A page left open drops tenders as they close, and moves the rest on a day at midnight.
  function tick() {
    const { recs, dropped, changed } = refreshOpen(st.recs);
    if (!dropped && !changed.length) return;
    st.recs = recs;
    const byI = new Map(recs.map((r) => [r.i, r]));
    for (const i of changed) markers[i] = marker(byI.get(i));
    fillCluster();
    onLoad?.();
  }

  function fillCluster() {
    st.shown = filterOpen(st.recs, st.filter).sort(openOrder);
    cluster.clearLayers();
    cluster.addLayers(st.shown.map((r) => markers[r.i]));
  }

  function setVisible(on) {
    st.on = on;
    if (!on) {
      if (map.hasLayer(cluster)) map.removeLayer(cluster);
      st.showing = Promise.resolve();
    } else {
      st.showing = ensureLoaded().then(() => { if (st.on && !map.hasLayer(cluster)) cluster.addTo(map); }).catch(() => {});
    }
    return st.showing;
  }

  async function openTender(r) {
    if (!st.on) await requestOn();
    await st.showing;
    focusMap();
    // Several tenders often share a town point; a cluster would only show them at street level,
    // so the popup opens at the point at town scale.
    map.setView([r.lat, r.lon], Math.max(map.getZoom(), 11), { animate: false });
    map.openPopup(LF.popup(popupOptions()).setLatLng([r.lat, r.lon]).setContent(popup(r)));
  }

  // ------------------------------------------------------------ legend and pane

  function legendBlock() {
    if (!st.on || !st.loaded) return null;
    return h('div', { class: 'lg-block' },
      h('div', { class: 'lg-title' }, t('procLayerOpen')),
      URGENCY.map((u) => h('div', { class: 'lg-row' }, h('span', { class: `lg-ot ${u.id}` }), t(u.key))));
  }

  function list() {
    const rows = st.shown;
    return [
      h('p', { class: 'note', role: 'status' }, t('otCount', { n: fmtNum(rows.length, 0), total: fmtNum(st.recs.length, 0) })),
      rows.slice(0, LIST_MAX).map((r) => h('button', { type: 'button', class: 'result', onclick: () => openTender(r) },
        h('span', { class: 't' }, r.description),
        h('span', { class: 's' }, h('span', { class: `ot-due ${r.urgency}` }, closesWhen(r)), ' · ',
          [bareTenderNo(r.tender_no), r.client, r.town, r.cidb_grade ? t('otGradeShort', { g: r.cidb_grade }) : null].filter(Boolean).join(' · ')))),
      rows.length > LIST_MAX ? h('p', { class: 'note' }, t('otMore', { n: fmtNum(rows.length - LIST_MAX, 0) })) : null,
    ];
  }

  function applyFilter() {
    fillCluster();
    const host = document.getElementById('ot-list');
    if (host) fill(host, list());
  }
  const set = (k) => (e) => { st.filter = { ...st.filter, [k]: e.target.value }; applyFilter(); };
  const select = (id, label, options, value, onchange) => h('label', { class: 'field' }, h('span', null, label),
    h('select', { id, onchange }, options.map(([v, text]) => h('option', { value: v, selected: v === value || null }, text))));

  function body() {
    if (!st.loaded) {
      if (!st.error) return h('p', { class: 'skeleton', role: 'status' }, t('otLoading'));
      return [h('p', { class: 'note' }, t('otLoadFailed')),
        h('button', { type: 'button', class: 'btn small', onclick: () => { ensureLoaded().catch(() => {}); } }, t('retry'))];
    }
    const m = st.meta;
    const n = (v) => fmtNum(v || 0, 0);
    // eTenders also lists "National" for national departments.
    const given = new Set(st.recs.map((r) => r.province).filter(Boolean));
    const provinces = [...PROVINCES.filter((p) => given.delete(p)), ...[...given].sort()];
    return [
      h('p', null, t('otIntro', { open: n(st.recs.length), unplaced: n(m.unplaced), excluded: n(m.excluded), built: fmtClosing(m.built) })),
      h('div', { class: 'filter-grid' },
        h('label', { class: 'field wide' }, h('span', null, t('otSearch')),
          h('input', { id: 'ot-q', type: 'search', value: st.filter.q, autocomplete: 'off', oninput: debounce(set('q'), 200) })),
        select('ot-province', t('province'), [['', t('any')], ...provinces.map((p) => [p, p])], st.filter.province, set('province')),
        select('ot-within', t('otWithin'), [['', t('any')], ['3', t('otWithinN', { n: 3 })], ['7', t('otWithinN', { n: 7 })], ['14', t('otWithinN', { n: 14 })], ['30', t('otWithinN', { n: 30 })]], st.filter.within, set('within')),
        select('ot-grade', t('otMyGrade'), [['', t('any')], ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((g) => [String(g), t('otGradeUpTo', { g })])], st.filter.grade, set('grade'))),
      h('div', { id: 'ot-list' }, list()),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn small', onclick: () => download('open_tenders.csv', openToCSV(st.shown), 'text/csv') }, icon('i-download'), t('otDownloadShown')),
        m.unplaced ? h('a', { class: 'btn small', href: OT_DATA.unplaced, download: 'open_tenders_unplaced.csv' }, icon('i-download'), t('otDownloadUnplaced', { n: n(m.unplaced) })) : null),
      h('p', { class: 'disclaimer' }, t('otCaveats')),
    ];
  }

  function section() {
    return h('details', { id: 'ot-section', open: st.sectionOpen || null, ontoggle: (e) => { st.sectionOpen = e.target.open; } },
      h('summary', null, st.loaded ? t('otTitle', { n: fmtNum(st.recs.length, 0) }) : t('procLayerOpen')),
      h('div', { class: 'inner', id: 'ot-inner' }, body()));
  }

  return { ensureLoaded, setVisible, legendBlock, section, openTender, state: st, layer: cluster };
}
