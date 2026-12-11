// Public procurement layers and the Tenders tab: construction awards (clustered
// points), municipal shading and the restricted-supplier register.

import { h, fill, icon, download, debounce, copyChip } from './dom.js';
import { summaryText, bareTenderNo } from './copy-text.js';
import { t } from './i18n.js';
import { settings } from './store.js';
import { fmtNum } from './geo.js';
import { PROVINCES } from './parcel.js';
import { createTenderSites } from './tender-sites.js';
import { createOpenTenders } from './open-tenders.js';
import { createDeclutter } from './declutter.js';
import { distM } from './presets.js';
import { FIN_DATA, REPAIRS_NORM_PCT, capitalRows, functionRows, grantRows, grantTotals, telHref } from './muni-finance-data.js';
import {
  PROC_DATA, ETYPES, RESTRICTED_COLOR, METRICS, fmtRand, fmtRandShort, fmtIsoDate, fmtPct,
  indexMunicipalities, prepareAwards, emptyFilter, filterAwards, isFiltered, summarise, shade, legendRows,
  awardRadius, pointInGeometry, groupRestricted, awardsToCSV, EXCLUDED_RULE_KEY,
} from './procurement-data.js';

const LF = window.L;
// Below this zoom a click on the shading selects the municipality; from here on
// clicks go to the parcels underneath.
const PARCEL_ZOOM = 13;
// At street level the legend would cover the parcels, so it folds away until the user zooms out again.
const LEGEND_FOLD_ZOOM = 16;
const VALUE_STEPS = [0, 1e5, 5e5, 1e6, 5e6, 1e7, 5e7, 1e8, 5e8, 1e9];
const ETYPE_COLOR = Object.fromEntries(ETYPES.map((e) => [e.id, e.color]));
const PROC_LAYERS = ['awards', 'munis', 'restricted'];

export const PROC_CREDIT = [
  '<a href="https://www.etenders.gov.za" rel="noopener">eTenders</a>',
  '<a href="https://ocpo.treasury.gov.za" rel="noopener">OCPO</a>',
  '<a href="https://municipalmoney.gov.za" rel="noopener">Municipal Money</a> (National Treasury)',
  'MDB via geoBoundaries (CC BY 3.0 IGO)',
  'GeoNames (CC BY 4.0)',
];

export function createProcurement({ map, pane, showTab, focusMap, isMobile, baseLegend = () => null }) {
  const st = {
    loaded: false,
    loading: null,
    error: null,
    recs: [],
    munis: new Map(),
    muniFC: null,
    rs: { groups: [], unplaced: [] },
    meta: {},
    filter: emptyFilter(),
    filtered: [],
    // Only layers the user ticked are kept between visits (a new key: the old one also held the
    // layers the Tenders tab switched on by itself, which made every later visit open as a tender map).
    on: settings.get('proc.layers', null),
    chosen: settings.get('proc.layers', null) || {},
    metric: settings.get('proc.metric', 'ownValue'),
    selected: null,
    registerQuery: '',
  };
  const metric = () => METRICS.find((m) => m.id === st.metric) || METRICS[0];

  map.createPane('procMuni').style.zIndex = 340; // under the cadastre image
  map.createPane('procPoints').style.zIndex = 430; // above it, under the selected-parcel outline

  // ------------------------------------------------------------ map layers

  const cluster = LF.markerClusterGroup({
    credit: PROC_CREDIT,
    chunkedLoading: true,
    showCoverageOnHover: false,
    // Many awards share one town point, so clusters stay on at every zoom and
    // fan out when clicked rather than stacking.
    spiderfyOnMaxZoom: true,
    maxClusterRadius: (z) => (z < 9 ? 60 : 44),
    iconCreateFunction: (c) => {
      const kids = c.getAllChildMarkers();
      let v = 0;
      for (const m of kids) v += m.options.value || 0;
      const n = kids.length;
      const size = n < 10 ? 40 : n < 100 ? 48 : n < 1000 ? 56 : 64;
      return LF.divIcon({ className: 'proc-cluster', iconSize: [size, size], html: `<span class="n">${fmtNum(n, 0)}</span><span class="v">${fmtRandShort(v)}</span>` });
    },
  });
  const markers = [];
  const muniLayers = new Map();
  let muniLayer = null;
  const rsLayer = LF.layerGroup([], { credit: PROC_CREDIT });
  const layerOf = (name) => ({ awards: cluster, munis: muniLayer, restricted: rsLayer }[name]);
  const procOn = () => PROC_LAYERS.some((k) => st.on?.[k]);

  // Project sites load on their own, so the tab and the procurement layers do not wait for them.
  const ts = createTenderSites({
    map,
    focusMap,
    isMobile,
    requestOn: () => { setLayer('sites', true); return ts.state.showing; },
    onLoad: () => {
      renderLegend();
      const host = document.getElementById('ts-host');
      if (host) fill(host, ts.section());
    },
  });

  const ot = createOpenTenders({
    map,
    focusMap,
    isMobile,
    requestOn: () => { setLayer('open', true); return ot.state.showing; },
    onLoad: () => {
      renderLegend();
      const host = document.getElementById('ot-host');
      if (host) fill(host, ot.section());
    },
  });

  // Awards keep their point; restricted-supplier badges, open tenders and project sites step aside.
  createDeclutter(map, [
    { layer: cluster, rank: 0 },
    { layer: rsLayer, rank: 1 },
    { layer: ot.layer, rank: 2 },
    ...ts.layers.map((layer) => ({ layer, rank: 3 })),
  ]);

  function awardMarker(r) {
    const m = LF.circleMarker([r.lat, r.lon], {
      pane: 'procPoints',
      // A value flagged as a probable capture error gets the smallest circle, not the biggest.
      radius: awardRadius(r.value_check ? 0 : r.award_value),
      value: r.value_check ? 0 : r.award_value,
      color: r.csd_restricted ? RESTRICTED_COLOR : r.value_check ? '#2b2b2b' : '#ffffff',
      weight: r.csd_restricted ? 3 : r.value_check ? 2 : 1.5,
      dashArray: r.value_check ? '3 3' : null,
      fillColor: ETYPE_COLOR[r.etype],
      fillOpacity: 0.88,
      bubblingMouseEvents: false,
    });
    m.bindTooltip(() => h('span', null, `${r.supplier} · ${fmtRandShort(r.award_value)}${r.value_check ? ` (${t('valueToCheck')})` : ''}`), { direction: 'top', offset: [0, -4] });
    m.bindPopup(() => awardPopup(r), { maxWidth: 320, minWidth: 240, maxHeight: isMobile() ? Math.round(window.innerHeight * 0.42) : null, className: 'proc-popup', autoPanPaddingTopLeft: [16, 70], autoPanPaddingBottomRight: [16, isMobile() ? 160 : 40] });
    return m;
  }

  function muniStyle(p) {
    const sel = p.code === st.selected;
    return {
      pane: 'procMuni',
      color: sel ? '#111111' : '#ffffff',
      weight: sel ? 3 : 0.8,
      opacity: 0.95,
      fillColor: shade(metric(), p),
      fillOpacity: map.getZoom() >= PARCEL_ZOOM ? 0.18 : 0.6,
    };
  }
  const restyleMunis = () => { if (muniLayer) muniLayer.setStyle((f) => muniStyle(f.properties)); };

  function buildMuniLayer() {
    muniLayer = LF.geoJSON(st.muniFC, {
      credit: PROC_CREDIT,
      pane: 'procMuni',
      style: (f) => muniStyle(f.properties),
      onEachFeature: (f, layer) => {
        muniLayers.set(f.properties.code, layer);
        layer.bindTooltip(() => muniTooltip(st.munis.get(f.properties.code)), { sticky: true, direction: 'top', className: 'proc-tip' });
        layer.on('click', (e) => {
          if (map.getZoom() >= PARCEL_ZOOM) return; // let the click identify the parcel
          LF.DomEvent.stopPropagation(e);
          selectMunicipality(f.properties.code);
        });
      },
    });
  }

  function buildRestrictedLayer() {
    for (const g of st.rs.groups) {
      const n = g.items.length;
      const m = LF.marker([g.lat, g.lon], {
        icon: LF.divIcon({ className: 'proc-rs', iconSize: [30, 30], html: `<span>${n}</span>` }),
        title: t('rsMarkerTitle', { n, by: g.by }),
        zIndexOffset: 600,
        riseOnHover: true,
      });
      m.bindPopup(() => restrictedPopup(g), { maxWidth: 340, className: 'proc-popup' });
      rsLayer.addLayer(m);
    }
  }

  // ------------------------------------------------------------ map legend

  const legend = LF.control({ position: 'bottomright' });
  let legendEl = null;
  legend.onAdd = () => {
    legendEl = h('div', { class: 'proc-legend leaflet-control' });
    LF.DomEvent.disableClickPropagation(legendEl);
    LF.DomEvent.disableScrollPropagation(legendEl);
    fillLegend();
    return legendEl;
  };
  // The data date stays visible when the legend is folded away, as it is when the map opens.
  const fillLegend = () => {
    const open = legendEl.querySelector('details')?.open ?? false;
    fill(legendEl,
      h('details', { open: open || null }, h('summary', null, t('legend')), legendBlocks()),
      st.loaded && procOn() ? h('p', { class: 'lg-updated' }, t('dataUpdated', { date: fmtIsoDate(updatedOn()) })) : null);
  };
  const updatedOn = () => st.meta?.updated || st.meta?.published || st.meta?.built;

  function legendBlocks() {
    const blocks = [baseLegend()].filter(Boolean);
    if (!st.loaded) return [...blocks, ot.legendBlock(), ts.legendBlock()].filter(Boolean);
    if (st.on?.munis) {
      blocks.push(h('div', { class: 'lg-block' },
        h('div', { class: 'lg-title' }, t(metric().key)),
        legendRows(metric(), t).map((r) => h('div', { class: 'lg-row' }, h('span', { class: 'lg-sw', style: `background:${r.color}` }), r.label))));
    }
    if (st.on?.awards) {
      blocks.push(h('div', { class: 'lg-block' },
        h('div', { class: 'lg-title' }, t('procLayerAwards')),
        ETYPES.map((e) => h('div', { class: 'lg-row' }, h('span', { class: 'lg-dot', style: `background:${e.color}` }), t(e.key))),
        h('div', { class: 'lg-row' }, h('span', { class: 'lg-dot ring' }), t('legendRestricted')),
        h('div', { class: 'lg-row' }, h('span', { class: 'lg-dot dash' }), t('legendValueCheck')),
        h('div', { class: 'lg-note' }, t('legendSize'))));
    }
    if (st.on?.restricted) {
      blocks.push(h('div', { class: 'lg-block' }, h('div', { class: 'lg-row' }, h('span', { class: 'lg-rs' }, 'n'), t('legendRsMarker'))));
    }
    for (const b of [ot.legendBlock(), ts.legendBlock()]) if (b) blocks.push(b);
    return blocks;
  }

  function renderLegend() {
    const show = !!baseLegend() || (st.loaded && procOn()) || !!ts.legendBlock() || !!ot.legendBlock();
    const onMap = !!legendEl?.parentNode;
    if (!show) { if (onMap) legend.remove(); return; }
    if (onMap) fillLegend(); else legend.addTo(map);
  }

  // ------------------------------------------------------------ popups and tooltips

  const etypeLabel = (r) => {
    if (r.etype !== 'OTHER') return t(ETYPES.find((e) => e.id === r.etype).key);
    return r.enterprise_type ? t('etypePublishedAs', { v: String(r.enterprise_type).trim() }) : t('etypeNotStated');
  };

  function awardPopup(r) {
    const rs = r.csd_restriction;
    const notes = [];
    if (rs) {
      notes.push(h('p', { class: 'pop-flag bad' }, icon('i-warn'),
        h('span', null, t('popRestricted', { by: rs.by, from: fmtIsoDate(rs.from), reason: rs.reason }), ' ',
          t(rs.restricted_after_award ? 'popRestrictedAfter' : 'popRestrictedBefore'), ' ', t('popNameMatch'))));
    }
    if (r.value_check) notes.push(h('p', { class: 'pop-flag' }, icon('i-warn'), h('span', null, t('popValueCheck'))));
    else if (r.award_value >= 1e9) notes.push(h('p', { class: 'pop-flag' }, icon('i-warn'), h('span', null, t('popLargeValue'))));
    if (r.duplicateOf) notes.push(h('p', { class: 'pop-flag' }, icon('i-warn'), h('span', null, t('popDuplicate', { date: fmtIsoDate(r.duplicateOf) }))));
    if (r.futureDate) notes.push(h('p', { class: 'pop-flag' }, icon('i-warn'), h('span', null, t('popFuture'))));
    else if (r.date_check) notes.push(h('p', { class: 'pop-flag' }, icon('i-warn'), h('span', null, t('popDateCheck'))));
    if (/province differs/.test(r.location_precision || '')) notes.push(h('p', { class: 'pop-flag' }, icon('i-warn'), h('span', null, t('popProvinceDiffers', { prov: r.province }))));
    return h('div', { class: 'proc-pop' },
      h('p', { class: 'pop-kicker' }, `${t('popTender')} ${bareTenderNo(r.tender_no) || '–'}`),
      h('h3', null, r.description),
      h('dl', null,
        h('dt', null, t('popClient')), h('dd', null, r.client),
        h('dt', null, t('popSupplier')), h('dd', null, r.supplier, h('span', { class: 'pop-et' }, ` (${etypeLabel(r)})`)),
        h('dt', null, t('popValue')), h('dd', { class: 'num' }, fmtRand(r.award_value)),
        h('dt', null, t('popDate')), h('dd', null, awardDate(r)),
        h('dt', null, t('popCategory')), h('dd', null, r.category),
        h('dt', null, t('popPlace')), h('dd', null, [r.place || r.town, r.municipality].filter(Boolean).join(', ')),
      ),
      h('p', { class: 'pop-basis' }, r.location_basis),
      notes,
      h('div', { class: 'quick-copy' },
        copyChip(t('qcDetails'), () => awardText(r), t('copiedWhat', { what: t('qcDetails') })),
        r.tender_no ? copyChip(t('qcTenderNo'), bareTenderNo(r.tender_no), t('copiedWhat', { what: t('qcTenderNo') })) : null,
        copyChip(t('qcSupplier'), r.supplier, t('copiedWhat', { what: t('qcSupplier') }))),
    );
  }

  function awardText(r) {
    return summaryText(`${t('popTender')} ${bareTenderNo(r.tender_no) || '–'}: ${r.description}`, [
      [t('popClient'), r.client],
      [t('popSupplier'), `${r.supplier} (${etypeLabel(r)})`],
      [t('popValue'), `${fmtRand(r.award_value)}${r.value_check ? ` (${t('valueToCheck')})` : ''}`],
      [t('popDate'), awardDate(r)],
      [t('popCategory'), r.category],
      [t('popPlace'), [r.place || r.town, r.municipality].filter(Boolean).join(', ')],
      r.csd_restricted ? [t('legendRestricted'), r.csd_restriction?.by || ''] : null,
    ].filter(Boolean), t('copySourceTenders', { date: fmtIsoDate(new Date().toISOString().slice(0, 10)) }));
  }

  // A date in the future or flagged by the build is shown with a warning, never as a plain award date.
  const awardDate = (r) => (r.futureDate || r.date_check ? t('dateToCheck', { d: fmtIsoDate(r.award_date) }) : fmtIsoDate(r.award_date));
  const awardLine = (r) => h('button', { type: 'button', class: 'result', onclick: () => openAward(r) },
    h('span', { class: 't' }, r.supplier),
    h('span', { class: 's' }, `${fmtRandShort(r.award_value)} · ${r.client} · ${awardDate(r)}`));

  function restrictedPopup(g) {
    return h('div', { class: 'proc-pop' },
      h('p', { class: 'pop-kicker' }, t('rsRestrictedBy')),
      h('h3', null, g.by),
      h('ul', { class: 'pop-list' }, g.items.map((it) => h('li', null,
        h('strong', null, it.supplier), h('span', { class: 'mono' }, ` ${it.registration_no}`),
        h('div', null, it.reason),
        h('div', { class: 'muted' }, `${fmtIsoDate(it.from)} – ${fmtIsoDate(it.to)}`)))),
      h('p', { class: 'pop-basis' }, t('rsSource')),
    );
  }

  function muniTooltip(m) {
    if (!m) return '';
    const mt = metric();
    const v = mt.value(m);
    let txt;
    if (mt.categories) txt = m.audit_outcome ? `${m.audit_outcome} (${m.audit_year})` : t(mt.noDataKey);
    else if (v === null || v === undefined) txt = t(mt.noDataKey);
    else txt = mt.id === 'topShare' ? `${fmtPct(v)} · ${m.own_awards_top_supplier}` : mt.fmt(v);
    return h('div', null, h('strong', null, m.name), h('div', null, `${t(mt.key)}: ${txt}`));
  }

  // ------------------------------------------------------------ data

  async function getJSON(url) {
    const r = await fetch(url, { credentials: 'omit' });
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.json();
  }

  function ensureLoaded() {
    if (st.loaded) return Promise.resolve();
    if (st.loading) return st.loading;
    st.error = null;
    st.loading = Promise.all([getJSON(PROC_DATA.awards), getJSON(PROC_DATA.municipalities), getJSON(PROC_DATA.restricted), getJSON(PROC_DATA.meta)])
      .then(([awards, munis, restricted, meta]) => {
        st.meta = meta;
        st.muniFC = munis;
        st.munis = indexMunicipalities(munis);
        st.recs = prepareAwards(awards, st.munis);
        st.rs = groupRestricted(restricted);
        for (const g of st.rs.groups) {
          for (const m of st.munis.values()) if (pointInGeometry(g.lon, g.lat, m.geometry)) { g.code = m.code; break; }
        }
        for (const r of st.recs) markers[r.i] = awardMarker(r);
        buildMuniLayer();
        buildRestrictedLayer();
        st.filtered = filterAwards(st.recs, st.filter);
        st.loaded = true;
      })
      .catch((e) => { st.error = e; throw e; })
      .finally(() => { st.loading = null; });
    return st.loading;
  }

  function refreshCluster() {
    cluster.clearLayers();
    cluster.addLayers(st.filtered.map((r) => markers[r.i]));
  }

  function applyLayers() {
    ts.setVisible(!!st.on?.sites).then(renderLegend);
    ot.setVisible(!!st.on?.open).then(renderLegend);
    for (const name of PROC_LAYERS) {
      const layer = layerOf(name);
      if (!layer) continue;
      const on = !!st.on?.[name];
      if (on && !map.hasLayer(layer)) {
        if (name === 'awards') refreshCluster();
        layer.addTo(map);
      } else if (!on && map.hasLayer(layer)) map.removeLayer(layer);
    }
    renderLegend();
  }

  function setLayer(name, on) {
    st.on = { ...(st.on || {}), [name]: on };
    // Only this box is remembered, not the ones the tab switched on for the visit.
    st.chosen = { ...st.chosen, [name]: on };
    settings.set('proc.layers', st.chosen);
    applyLayers();
  }

  function applyFilters() {
    st.filtered = filterAwards(st.recs, st.filter);
    if (st.on?.awards) refreshCluster();
    renderResults();
  }
  const applyFiltersSoon = debounce(applyFilters, 250);

  let zoomedIn = map.getZoom() >= PARCEL_ZOOM;
  let detail = map.getZoom() >= LEGEND_FOLD_ZOOM;
  let folded = false;
  const markZoom = () => map.getContainer().classList.toggle('parcel-zoom', map.getZoom() >= PARCEL_ZOOM);
  markZoom();
  map.on('zoomend', () => {
    markZoom();
    const now = map.getZoom() >= PARCEL_ZOOM;
    if (now !== zoomedIn && muniLayer && map.hasLayer(muniLayer)) restyleMunis();
    zoomedIn = now;
    const nowDetail = map.getZoom() >= LEGEND_FOLD_ZOOM;
    const d = legendEl?.querySelector('details');
    if (d && nowDetail && !detail && d.open) { d.open = false; folded = true; }
    else if (d && !nowDetail && detail && folded) { d.open = true; folded = false; }
    detail = nowDetail;
    // The property key lists only the lines drawn at this zoom.
    renderLegend();
  });

  // ------------------------------------------------------------ municipality

  function selectMunicipality(code, { zoom = false } = {}) {
    if (!st.munis.has(code)) return;
    st.selected = code;
    restyleMunis();
    render();
    showTab();
    if (zoom && muniLayers.get(code)) map.fitBounds(muniLayers.get(code).getBounds(), { padding: [24, 24] });
    document.getElementById('proc-muni-title')?.focus({ preventScroll: true });
  }

  function closeMunicipality() {
    st.selected = null;
    restyleMunis();
    render();
  }

  function irregularChart(ie) {
    const yrs = Object.keys(ie || {}).sort();
    if (!yrs.length) return h('p', { class: 'note' }, t('shadeNoData'));
    const NS = 'http://www.w3.org/2000/svg';
    const el = (tag, attrs, text) => {
      const n = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      if (text !== undefined) n.textContent = text;
      return n;
    };
    const W = 300;
    const H = 150;
    const top = 22;
    const base = H - 22;
    const max = Math.max(...yrs.map((y) => ie[y] || 0), 1);
    const bw = 56;
    const gap = (W - yrs.length * bw) / (yrs.length + 1);
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'bar-chart', role: 'img', 'aria-label': `${t('muniIrregular')}: ${yrs.map((y) => `${y} ${fmtRand(ie[y], 0)}`).join('; ')}` });
    svg.append(el('line', { x1: 0, x2: W, y1: base, y2: base, class: 'axis' }));
    yrs.forEach((y, i) => {
      const v = ie[y] || 0;
      const hgt = Math.max(0, ((base - top) * v) / max);
      const x = gap + i * (bw + gap);
      if (hgt > 0) {
        const r = Math.min(4, hgt, bw / 2);
        const yTop = base - hgt;
        const bar = el('path', { class: 'bar', d: `M${x},${base}V${yTop + r}Q${x},${yTop} ${x + r},${yTop}H${x + bw - r}Q${x + bw},${yTop} ${x + bw},${yTop + r}V${base}Z` });
        bar.append(el('title', {}, `${y}: ${fmtRand(v, 0)}`));
        svg.append(bar);
      }
      svg.append(el('text', { x: x + bw / 2, y: base - hgt - 6, class: 'val' }, fmtRandShort(v)));
      svg.append(el('text', { x: x + bw / 2, y: H - 6, class: 'lbl' }, y));
    });
    return svg;
  }

  function municipalityCard(code) {
    const m = st.munis.get(code);
    const own = st.recs.filter((r) => r.client_municipality_code === code).sort((a, b) => (a.award_date < b.award_date ? 1 : -1));
    const restricted = st.rs.groups.filter((g) => g.code === code).flatMap((g) => g.items);
    const row = (label, value) => [h('dt', null, label), h('dd', null, h('span', { class: 'val' }, value))];
    const muniText = () => summaryText(`${m.name} (${m.code}, ${m.province})`,
      [...document.querySelectorAll('#proc-muni-card dl.facts > dt')].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent || '']),
      t('copySourceMuni', { date: fmtIsoDate(new Date().toISOString().slice(0, 10)) }));
    return h('section', { class: 'muni-card', id: 'proc-muni-card', 'aria-labelledby': 'proc-muni-title' },
      h('div', { class: 'muni-head' },
        h('h3', { id: 'proc-muni-title', tabindex: '-1' }, m.name),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('close'), title: t('close'), onclick: closeMunicipality }, icon('i-x'))),
      h('p', { class: 'note' }, `${m.category === 'Metro' ? t('muniMetro') : t('muniLocal')} · ${m.province} · ${m.code}`),
      h('dl', { class: 'facts' },
        row(t('muniAudit', { year: m.audit_year || '–' }), m.audit_outcome || t('shadeNoData')),
        row(t('muniOwnAwards'), m.own_awards_count ? `${fmtNum(m.own_awards_count, 0)} · ${fmtRand(m.own_awards_value)}` : t('muniOwnNone')),
        m.own_awards_count ? row(t('muniEmeShare'), fmtPct(m.own_awards_eme_share_pct)) : null,
        m.own_awards_count ? row(t('muniTopSupplier'), `${m.own_awards_top_supplier} (${fmtPct(m.own_awards_top_supplier_share_pct)})`) : null,
        row(t('muniToRestricted'), fmtNum(m.own_awards_to_restricted_suppliers || 0, 0)),
        row(t('muniRestrictedBy'), fmtNum(m.suppliers_restricted_by_municipality || 0, 0)),
      ),
      h('div', { class: 'quick-copy' }, copyChip(t('qcDetails'), muniText, t('copiedWhat', { what: m.name }))),
      h('h4', null, t('muniIrregular')),
      irregularChart(m.irregular_expenditure),
      h('p', { class: 'note' }, t('muniIrregularNote')),
      h('div', { id: 'proc-muni-fin' }, h('p', { class: 'skeleton', role: 'status' }, t('loading'))),
      own.length ? [
        h('h4', null, t('muniOwnAwardsList', { n: fmtNum(own.length, 0) })),
        h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
          h('thead', null, h('tr', null, h('th', null, t('popSupplier')), h('th', null, t('popDate')), h('th', null, t('popValue')))),
          h('tbody', null, own.slice(0, 50).map((r) => h('tr', null,
            h('td', null, h('button', { type: 'button', class: 'link', onclick: () => openAward(r) }, r.supplier)),
            h('td', null, awardDate(r)),
            h('td', null, r.value_check ? `${fmtRandShort(r.award_value)} (${t('valueToCheck')})` : fmtRandShort(r.award_value))))))),
        own.length > 50 ? h('p', { class: 'note' }, t('muniOwnMore', { n: own.length - 50 })) : null,
      ] : null,
      restricted.length ? [
        h('h4', null, t('muniRestrictedList', { n: restricted.length })),
        h('ul', { class: 'list-plain rs-list' }, restricted.map(rsItem)),
      ] : null,
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn small', onclick: () => {
          st.filter = { ...emptyFilter(), province: m.province, municipality: code };
          if (!st.on?.awards) setLayer('awards', true);
          render();
          applyFilters();
          zoomToFiltered();
        } }, icon('i-zoom'), t('muniShowAwards')),
        h('a', { class: 'btn small', href: m.municipal_money_url, target: '_blank', rel: 'noopener' }, t('muniProfile')),
      ),
    );
  }

  // ------------------------------------------------------------ municipal finance

  // Loaded the first time a municipality is opened; a failed load is tried again next time.
  let finLoad = null;
  const loadFinance = () => (finLoad ??= fetch(FIN_DATA, { credentials: 'omit' })
    .then((r) => { if (!r.ok) throw new Error(`${FIN_DATA}: HTTP ${r.status}`); return r.json(); })
    .catch(() => { finLoad = null; return null; }));

  function fillFinance(code) {
    loadFinance().then((doc) => {
      const host = document.getElementById('proc-muni-fin');
      if (!host || st.selected !== code) return;
      const e = doc?.municipalities?.[code];
      fill(host, e ? financeSection(e, doc.meta, code) : h('p', { class: 'note' }, t(doc ? 'finNone' : 'finLoadFailed')));
    });
  }

  function financeSection(e, meta, code) {
    const cap = capitalRows(e);
    const fn = functionRows(e);
    const grants = grantRows(e, meta);
    const gt = grantTotals(grants);
    const rep = e.repairs;
    const c = e.contact;
    const m = st.munis.get(code) || { name: e.name };
    const money = (v) => (Number.isFinite(v) ? fmtRandShort(v) : '–');
    // Amounts stay on one line; what qualifies them goes on a small line below.
    const sub = (text) => (text ? h('span', { class: 'sub' }, text) : null);
    const table = (head, rows, foot) => h('div', { class: 'table-wrap' }, h('table', { class: 'data fin' },
      h('thead', null, h('tr', null, head.map((x, i) => h('th', { class: i ? 'num' : null }, x)))),
      h('tbody', null, rows.map((r) => h('tr', null, r.map((x, i) => h('td', { class: i ? 'num' : null }, x))))),
      foot ? h('tfoot', null, h('tr', null, foot.map((x, i) => h('td', { class: i ? 'num' : null }, x)))) : null));
    const contactText = () => [m.name, ...[[t('finSwitchboard'), c.phone], [t('finWebsite'), c.website], [t('finStreet'), c.street], [t('finPostal'), c.postal]]
      .filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`)].join('\n');
    return [
      h('h4', null, t('finCapital')),
      cap.length ? table([t('finColYear'), t('finColBudget'), t('finColActual'), t('finColShare')], cap.map((r) => [
        [r.year, sub(r.toDate === null ? t('finAudited') : null)],
        [money(r.budget), sub(r.budgetKind === 'original' ? t('finOriginal') : null)],
        [money(r.actual), sub(r.toDate ? t('finToDate', { m: r.toDate }) : null), sub(r.check ? t('valueToCheck') : null)],
        r.spentPct === null ? '–' : fmtPct(r.spentPct)])) : h('p', { class: 'note' }, t('finNoCapital')),
      cap.some((r) => r.check) ? h('p', { class: 'note' }, t('finCapitalCheck')) : null,
      fn ? [
        h('h4', null, t('finByFunction', { year: fn.year })),
        h('ul', { class: 'list-plain fin-bars' }, fn.rows.map((r) => h('li', null,
          h('span', { class: 'fin-name' }, r.name || t('finOther', { n: r.count })),
          h('span', { class: 'fin-val' }, `${money(r.amount)} · ${fmtPct(r.pct)}`),
          h('span', { class: 'fin-bar', 'aria-hidden': 'true' }, h('i', { style: `width:${Math.max(0, Math.min(100, r.pct || 0)).toFixed(1)}%` }))))),
      ] : null,
      grants.length ? [
        h('h4', null, t('finGrants', { year: meta?.years?.grants || '' })),
        table([t('finColGrant'), t('finColAllocation'), t('finColActual'), t('finColUnspent')], grants.map((g) => [
          h('span', { title: g.code }, g.name),
          money(g.allocation),
          [money(g.spent), sub(g.check ? t('valueToCheck') : null)],
          Number.isFinite(g.unspent_pct) ? fmtPct(g.unspent_pct) : '–']),
          gt.count > 1 ? [t('finGrantsTotal', { n: gt.count }), '', money(gt.spent), fmtPct(gt.unspentPct)] : null),
        h('p', { class: 'note' }, t('finGrantsNote')),
      ] : null,
      rep ? [
        h('h4', null, t('finRepairs')),
        h('dl', { class: 'facts' },
          h('dt', null, t('finRepairsAmount', { year: rep.year })), h('dd', null, h('span', { class: 'val' }, `${money(rep.amount)}${rep.check ? ` (${t('valueToCheck')})` : ''}`)),
          Number.isFinite(rep.pct_of_ppe) ? [h('dt', null, t('finRepairsPpe')), h('dd', null, h('span', { class: 'val' }, t('finRepairsNorm', { pct: fmtPct(rep.pct_of_ppe), norm: REPAIRS_NORM_PCT })))] : null),
        rep.ppe_note ? h('p', { class: 'note' }, t('finRepairsNoPpe')) : null,
      ] : null,
      c ? [
        h('h4', null, t('finContact')),
        h('dl', { class: 'facts' },
          c.phone ? [h('dt', null, t('finSwitchboard')), h('dd', null, h('span', { class: 'val' }, telHref(c.phone) ? h('a', { href: telHref(c.phone) }, c.phone) : c.phone))] : null,
          c.website ? [h('dt', null, t('finWebsite')), h('dd', null, h('span', { class: 'val' }, h('a', { href: c.website, target: '_blank', rel: 'noopener' }, c.website.replace(/^https?:\/\//, '').replace(/\/$/, ''))))] : null,
          c.street ? [h('dt', null, t('finStreet')), h('dd', null, h('span', { class: 'val' }, c.street))] : null,
          c.postal ? [h('dt', null, t('finPostal')), h('dd', null, h('span', { class: 'val' }, c.postal))] : null),
        h('div', { class: 'quick-copy' }, copyChip(t('qcContact'), contactText, t('copiedWhat', { what: t('qcContact') }))),
      ] : null,
      h('p', { class: 'note' }, t('finSource', { date: fmtIsoDate(meta?.built) })),
    ];
  }

  // ------------------------------------------------------------ the pane

  function rsItem(it) {
    return h('li', null,
      h('div', null, h('strong', null, it.supplier), h('span', { class: 'mono muted' }, ` ${it.registration_no}`),
        it.registration_no ? copyChip(t('qcRegNo'), it.registration_no, t('copiedWhat', { what: `${t('qcRegNo')} ${it.registration_no}` })) : null),
      h('div', { class: 'small' }, it.reason),
      h('div', { class: 'small muted' }, `${it.restricted_by} · ${fmtIsoDate(it.from)} – ${fmtIsoDate(it.to)}`));
  }

  function openAward(r) {
    const m = markers[r.i];
    if (!st.on?.awards) setLayer('awards', true);
    if (!cluster.hasLayer(m)) {
      st.filter = emptyFilter();
      render();
      applyFilters();
    }
    focusMap();
    cluster.zoomToShowLayer(m, () => m.openPopup());
  }

  function zoomToFiltered() {
    if (!st.filtered.length) return;
    const b = LF.latLngBounds(st.filtered.map((r) => [r.lat, r.lon]));
    focusMap();
    map.fitBounds(b.pad(0.05), { maxZoom: 13, padding: [30, 30] });
  }

  function select(id, label, options, value, onchange) {
    return h('label', { class: 'field' }, h('span', null, label),
      h('select', { id, 'aria-label': label, onchange }, options.map(([v, text]) => h('option', { value: String(v), selected: String(v) === String(value) || null }, text))));
  }

  function filterForm() {
    const f = st.filter;
    const provinces = PROVINCES.map((p) => [p, p]);
    const munis = [...st.munis.values()].filter((m) => !f.province || m.province === f.province).sort((a, b) => a.name.localeCompare(b.name));
    const clients = [...new Set(st.recs.map((r) => r.client))].sort();
    const dates = st.recs.map((r) => r.award_date).sort();
    const valueOpts = VALUE_STEPS.map((v) => [v, v ? fmtRandShort(v) : t('any')]);
    const set = (k, v) => { st.filter = { ...st.filter, [k]: v }; };
    return h('details', { class: 'proc-filters', open: !isMobile() || isFiltered(f) || null },
      h('summary', null, t('filterTitle')),
      h('div', { class: 'inner filter-grid' },
        select('proc-province', t('filterProvince'), [['', t('any')], ...provinces], f.province, (e) => { set('province', e.target.value); set('municipality', ''); renderFilters(); applyFilters(); }),
        select('proc-muni', t('filterMunicipality'), [['', t('any')], ...munis.map((m) => [m.code, m.name])], f.municipality, (e) => { set('municipality', e.target.value); applyFilters(); }),
        h('label', { class: 'field wide' }, h('span', null, t('filterClient')),
          h('input', { id: 'proc-client', type: 'search', list: 'proc-clients', value: f.client, autocomplete: 'off', oninput: (e) => { set('client', e.target.value); applyFiltersSoon(); } }),
          h('datalist', { id: 'proc-clients' }, clients.map((c) => h('option', { value: c })))),
        h('label', { class: 'field wide' }, h('span', null, t('filterSupplier')),
          h('input', { id: 'proc-supplier', type: 'search', value: f.supplier, autocomplete: 'off', oninput: (e) => { set('supplier', e.target.value); applyFiltersSoon(); } })),
        select('proc-min', t('filterMin'), valueOpts, f.minValue, (e) => { set('minValue', Number(e.target.value)); applyFilters(); }),
        select('proc-max', t('filterMax'), valueOpts, f.maxValue, (e) => { set('maxValue', Number(e.target.value)); applyFilters(); }),
        h('label', { class: 'field' }, h('span', null, t('filterFrom')),
          h('input', { id: 'proc-from', type: 'date', value: f.from, min: dates[0], max: dates.at(-1), onchange: (e) => { set('from', e.target.value); applyFilters(); } })),
        h('label', { class: 'field' }, h('span', null, t('filterTo')),
          h('input', { id: 'proc-to', type: 'date', value: f.to, min: dates[0], max: dates.at(-1), onchange: (e) => { set('to', e.target.value); applyFilters(); } })),
        h('fieldset', { class: 'field wide etypes' }, h('legend', null, t('filterEtype')),
          ETYPES.map((e) => h('label', { class: 'check' },
            h('input', { type: 'checkbox', value: e.id, checked: f.etypes.has(e.id) || null, onchange: (ev) => {
              const s = new Set(st.filter.etypes);
              if (ev.target.checked) s.add(e.id); else s.delete(e.id);
              set('etypes', s);
              applyFilters();
            } }),
            h('span', { class: 'lg-dot', style: `background:${e.color}` }), t(e.key)))),
        h('label', { class: 'check wide' },
          h('input', { id: 'proc-restricted', type: 'checkbox', checked: f.restrictedOnly || null, onchange: (e) => { set('restrictedOnly', e.target.checked); applyFilters(); } }),
          t('filterRestrictedOnly')),
        h('div', { class: 'wide' }, h('button', { type: 'button', id: 'proc-reset', class: 'btn small', onclick: () => { st.filter = emptyFilter(); renderFilters(); applyFilters(); } }, t('filterReset'))),
      ),
    );
  }

  function renderFilters() {
    const host = document.getElementById('proc-filter-host');
    if (!host) return;
    const focused = host.contains(document.activeElement) ? document.activeElement.id : null;
    fill(host, filterForm());
    if (focused) document.getElementById(focused)?.focus();
  }

  function renderResults() {
    const host = document.getElementById('proc-results');
    if (!host) return;
    const s = summarise(st.filtered);
    const byValue = [...st.filtered].sort((a, b) => b.award_value - a.award_value);
    const top = byValue.filter((r) => !r.value_check).slice(0, 15);
    const flagged = byValue.filter((r) => r.value_check);
    fill(host,
      h('div', { class: 'proc-summary', id: 'proc-summary', role: 'status', 'aria-live': 'polite' },
        h('p', { class: 'big' }, t('sumAwards', { n: fmtNum(s.count, 0), v: fmtRand(s.value) })),
        s.count ? h('ul', { class: 'list-plain compact' },
          h('li', null, t('sumSuppliers', { n: fmtNum(s.suppliers, 0) })),
          h('li', null, t('sumEme', { p: fmtPct(s.emeShare) })),
          s.topSupplier ? h('li', null, t('sumTopSupplier', { name: s.topSupplier.name, v: fmtRandShort(s.topSupplier.value), p: fmtPct(s.topSupplier.share) })) : null,
          s.restricted ? h('li', null, t('sumRestricted', { n: s.restricted })) : null,
          s.flagged ? h('li', null, t('sumFlagged', { n: s.flagged, v: fmtRand(s.flaggedValue, 0) })) : null,
          s.duplicates ? h('li', null, t('sumDuplicates', { n: s.duplicates, v: fmtRandShort(s.duplicateValue) })) : null,
        ) : h('p', { class: 'note' }, t('noAwardsMatch')),
        !st.on?.awards ? h('p', { class: 'note' }, t('awardsLayerOff')) : null,
      ),
      s.count ? h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn small', onclick: zoomToFiltered }, icon('i-zoom'), t('zoomToAwards')),
        h('button', { type: 'button', class: 'btn small', onclick: () => download('construction-awards.csv', awardsToCSV(st.filtered), 'text/csv') }, icon('i-download'), t('downloadCsv')),
      ) : null,
      top.length ? [
        h('h3', { class: 'section-title' }, t('largestAwards')),
        h('div', { id: 'proc-top' }, top.map(awardLine)),
      ] : null,
      flagged.length ? h('details', { class: 'proc-flagged' },
        h('summary', null, t('flaggedAwards', { n: flagged.length })),
        h('p', { class: 'note' }, t('flaggedAwardsNote')),
        h('div', { id: 'proc-flagged' }, flagged.map(awardLine))) : null,
    );
  }

  function registerList() {
    const q = st.registerQuery.toLowerCase().trim();
    const all = [...st.rs.groups.flatMap((g) => g.items), ...st.rs.unplaced].sort((a, b) => a.supplier.localeCompare(b.supplier));
    const shown = q ? all.filter((it) => `${it.supplier} ${it.registration_no} ${it.restricted_by} ${it.reason}`.toLowerCase().includes(q)) : all;
    return [h('p', { class: 'note' }, t('registerCount', { n: shown.length, total: all.length })), h('ul', { class: 'list-plain rs-list' }, shown.map(rsItem))];
  }

  function render() {
    if (!st.loaded) {
      if (st.error) {
        fill(pane, h('p', { class: 'note' }, t('procLoadFailed')), h('button', { type: 'button', class: 'btn', onclick: () => open() }, t('retry')));
      } else {
        fill(pane, h('p', { class: 'skeleton', role: 'status' }, t('procLoading')));
      }
      return;
    }
    const meta = st.meta;
    const layerRow = (name, key) => h('label', { class: 'layer-row' },
      h('input', { type: 'checkbox', id: `proc-layer-${name}`, checked: st.on?.[name] || null, onchange: (e) => { setLayer(name, e.target.checked); if (name === 'awards') renderResults(); } }),
      h('span', null, t(key)));
    fill(pane,
      h('div', { class: 'proc' },
        h('h2', null, t('procTitle')),
        h('p', null, t('procIntro', { from: fmtIsoDate(meta.period_from), built: fmtIsoDate(updatedOn()) })),
        h('p', { class: 'warn info' }, icon('i-warn'), h('span', null, t('procDisclaimer'))),
        st.selected ? municipalityCard(st.selected) : null,
        h('fieldset', { class: 'layer-group' },
          h('legend', null, t('procLayers')),
          layerRow('awards', 'procLayerAwards'),
          layerRow('munis', 'procLayerMunis'),
          h('div', { class: 'indent' },
            select('proc-metric', t('procShading'), METRICS.map((m) => [m.id, t(m.key)]), st.metric, (e) => {
              st.metric = e.target.value;
              settings.set('proc.metric', st.metric);
              restyleMunis();
              renderLegend();
              fill(document.getElementById('proc-shade-legend'), shadeLegend());
            }),
            h('div', { id: 'proc-shade-legend' }, shadeLegend())),
          layerRow('restricted', 'procLayerRestricted'),
          layerRow('sites', 'procLayerSites'),
          layerRow('open', 'procLayerOpen'),
          h('p', { class: 'note' }, t('clickMuniHint')),
        ),
        h('div', { id: 'ot-host' }, ot.section()),
        h('div', { id: 'proc-filter-host' }, filterForm()),
        h('div', { id: 'proc-results' }),
        h('div', { id: 'ts-host' }, ts.section()),
        h('details', { id: 'proc-register' },
          h('summary', null, t('registerTitle', { n: st.rs.groups.reduce((n, g) => n + g.items.length, 0) + st.rs.unplaced.length })),
          h('div', { class: 'inner' },
            h('p', { class: 'note' }, t('registerBody')),
            h('label', { class: 'field' }, h('span', null, t('registerSearch')),
              h('input', { type: 'search', id: 'proc-register-q', value: st.registerQuery, oninput: debounce((e) => { st.registerQuery = e.target.value; fill(document.getElementById('proc-register-list'), registerList()); }, 200) })),
            h('div', { id: 'proc-register-list' }, registerList()))),
        h('details', null,
          h('summary', null, t('unplacedTitle', { n: fmtNum(meta.awards_unplaced, 0) })),
          h('div', { class: 'inner' },
            h('p', null, t('unplacedBody', { n: fmtNum(meta.awards_unplaced, 0), v: fmtRand(meta.awards_value_unplaced), placed: fmtRand(meta.awards_value_placed), total: fmtRand(Math.round((meta.awards_value_placed + meta.awards_value_unplaced) * 100) / 100) })),
            h('a', { class: 'btn small', href: PROC_DATA.unplaced, download: 'unplaced_awards.csv' }, icon('i-download'), t('downloadCsv')))),
        meta.awards_excluded_not_construction ? h('details', null,
          h('summary', null, t('excludedTitle', { n: fmtNum(meta.awards_excluded_not_construction, 0) })),
          h('div', { class: 'inner' },
            h('p', null, t('excludedBody', { n: fmtNum(meta.awards_excluded_not_construction, 0), v: fmtRand(meta.awards_value_excluded_not_construction) })),
            h('ul', { class: 'list-plain compact' }, Object.entries(meta.awards_excluded_by_rule || {}).map(([rule, x]) =>
              h('li', null, `${EXCLUDED_RULE_KEY[rule] ? t(EXCLUDED_RULE_KEY[rule]) : rule}: ${fmtNum(x.count, 0)} · ${fmtRandShort(x.value)}`))),
            h('a', { class: 'btn small', href: PROC_DATA.excluded, download: 'excluded_awards.csv' }, icon('i-download'), t('downloadCsv')))) : null,
        h('div', { class: 'disclaimer' },
          h('p', null, t('procCaveats')),
          h('p', null, t('procCredits')),
          meta.corrections?.length ? h('p', null, t('procCorrections', { list: meta.corrections.join('; ') })) : null),
      ),
    );
    renderResults();
    if (st.selected) fillFinance(st.selected);
  }

  // Counted from the data, which the scheduled refresh changes.
  const publishing = () => {
    const all = [...(st.munis?.values() || [])];
    return { n: fmtNum(all.filter((m) => m.own_awards_count > 0).length, 0), total: fmtNum(all.length, 0) };
  };

  function shadeLegend() {
    const mt = metric();
    return [
      h('ul', { class: 'legend-list' }, legendRows(mt, t).map((r) => h('li', null, h('span', { class: 'lg-sw', style: `background:${r.color}` }), r.label))),
      mt.id === 'ownValue' || mt.id === 'topShare' ? h('p', { class: 'note' }, t('shadeZeroNote', publishing())) : null,
      mt.id === 'topShare' ? h('p', { class: 'note' }, t('shadeShareNote')) : null,
    ];
  }

  /**
   * Called when the Tenders tab opens. Until the user ticks a layer, the tab shows them all for
   * this visit only, so the next visit opens on the property map.
   */
  async function open() {
    if (st.on === null || st.on.sites === undefined || st.on.open === undefined) {
      st.on = { awards: true, munis: true, restricted: true, sites: true, open: true, ...(st.on || {}) };
    }
    render();
    ts.ensureLoaded().catch(() => {});
    ot.ensureLoaded().catch(() => {});
    try {
      await ensureLoaded();
    } catch {
      render();
      return;
    }
    applyLayers();
    render();
  }

  /** Switch the tender layers to exactly these and remember them, as if the user had ticked them. */
  function setLayers(on) {
    st.on = { ...on };
    st.chosen = { ...on };
    settings.set('proc.layers', st.chosen);
    if (procOn()) ensureLoaded().then(applyLayers, applyLayers);
    else applyLayers();
  }

  /** Open tenders placed within km of a point, nearest first, as { r, distance }. */
  async function openNear(lat, lon, km) {
    await ot.ensureLoaded();
    return ot.state.recs
      .map((r) => ({ r, distance: distM(lat, lon, r.lat, r.lon) }))
      .filter((x) => x.distance <= km * 1000)
      .sort((a, b) => a.distance - b.distance);
  }

  /** Restore layers the user left on, without opening the tab. */
  function restore() {
    if (procOn()) ensureLoaded().then(applyLayers).catch(() => {});
    else {
      if (st.on?.sites) ts.setVisible(true).then(renderLegend);
      if (st.on?.open) ot.setVisible(true).then(renderLegend);
    }
  }

  return {
    open,
    restore,
    render: () => { if (st.loaded || st.loading || st.error) render(); renderLegend(); },
    renderLegend,
    selectMunicipality,
    setLayers,
    openNear,
    openTender: (r) => ot.openTender(r),
    state: st,
  };
}
