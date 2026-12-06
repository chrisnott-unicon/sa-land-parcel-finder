// Reference layer sets in the Layers tab: KwaZulu-Natal, the other eight provinces
// and the SADC region. Point layers are clickable symbols. Lines and areas are drawn
// without taking clicks, so a click still identifies the parcel; the property card
// then lists the areas holding the spot and the nearest lines. A layer split by
// province or country loads only the parts in view, and more as the map moves.

import { h, fill } from './dom.js';
import { t } from './i18n.js';
import { settings } from './store.js';
import { fmtNum } from './geo.js';
import {
  indexUrl, partUrl, partsFor, padView, pathStyle, featureRows, prepareLayer, featuresAt, attributionFor, forTheme,
  classLabel, classDashed,
} from './refs-data.js';

const LF = window.L;

// Areas sit under the cadastre image, lines over it; neither takes pointer events.
function panes(map) {
  for (const [name, z] of [['kznAreas', 344], ['kznLines', 425]]) {
    if (map.getPane(name)) continue;
    const pane = map.createPane(name);
    pane.style.zIndex = z;
    pane.style.pointerEvents = 'none';
  }
}

export function createRefSet({ map, isMobile, set }) {
  const st = {
    cat: null, loading: null, error: null,
    on: new Set(settings.get(set.settingsKey, [])),
    open: new Set(),
    // id -> { status: 'loading' | 'ready' | 'error' | 'zoom', parts: Map(key -> 'loading' | 'ready' | 'error'), data: [], leaflet }
    layers: new Map(),
    card: null, // [lat, lon] of the property card
  };
  const key = (part) => (part ? part.id : '*');

  panes(map);
  const areaRenderer = LF.canvas({ pane: 'kznAreas', padding: 0.3 });
  const lineRenderer = LF.canvas({ pane: 'kznLines', padding: 0.3 });
  const dark = () => document.documentElement.dataset.theme === 'dark';
  const meta = (id) => st.cat?.layers.find((l) => l.id === id);
  const label = (k, fallback) => { const s = t(k); return s === k ? fallback : s; };

  async function getJSON(url) {
    const r = await fetch(url, { credentials: 'omit' });
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.json();
  }

  function ensureCatalogue() {
    if (st.cat) return Promise.resolve(st.cat);
    if (!st.loading) {
      st.error = null;
      st.loading = getJSON(indexUrl(set))
        .then((c) => { st.cat = c; for (const id of [...st.on]) if (!meta(id)) st.on.delete(id); return c; })
        .catch((e) => { st.error = e; throw e; })
        .finally(() => { st.loading = null; });
    }
    return st.loading;
  }

  // ------------------------------------------------------------ map layers

  const popupOptions = () => ({ maxWidth: 340, minWidth: 240, maxHeight: 380, className: 'proc-popup', autoPanPaddingTopLeft: [16, 70], autoPanPaddingBottomRight: [16, isMobile() ? 160 : 40] });

  function popup(m, props, distance) {
    return h('div', { class: 'proc-pop' },
      h('p', { class: 'pop-kicker' }, m.name),
      h('h3', null, props.name || m.name),
      distance !== undefined ? h('p', { class: 'note' }, t('kznDistance', { d: fmtNum(Math.round(distance), 0) })) : null,
      h('dl', null, featureRows(m, props).map(([k, v]) => [h('dt', null, k), h('dd', null, v)])),
      h('p', { class: 'pop-basis' }, [m.date ? t('kznAsAt', { date: m.date }) : null, m.note, m.credit].filter(Boolean).join('. ')),
      m.source_url ? h('p', { class: 'pop-basis' }, h('a', { href: m.source_url, target: '_blank', rel: 'noopener' }, t('kznSource'))) : null);
  }

  const glyph = (m) => h('i', { class: 'kzn-glyph', style: `background:${m.color};color:${m.glyph_color}` }, m.glyph);

  function pointLayer(m) {
    return LF.markerClusterGroup({
      attribution: attributionFor(m, set),
      chunkedLoading: true,
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: true,
      disableClusteringAtZoom: 17,
      maxClusterRadius: 50,
      iconCreateFunction: (c) => LF.divIcon({ className: 'kzn-cluster', iconSize: [34, 34], html: `<span style="border-color:${m.color}">${fmtNum(c.getChildCount(), 0)}</span>` }),
    });
  }

  function addPoints(m, group, features) {
    const icon = LF.divIcon({ className: 'kzn-pt', iconSize: [20, 20], html: glyph(m).outerHTML });
    group.addLayers(features.map((f) => {
      const [lon, lat] = f.geometry.coordinates;
      const mk = LF.marker([lat, lon], { icon, alt: f.properties.name || m.name, riseOnHover: true });
      mk.bindTooltip(() => f.properties.name || m.name, { direction: 'top', offset: [0, -9] });
      mk.bindPopup(() => popup(m, f.properties), popupOptions());
      return mk;
    }));
  }

  // Thinner lines when zoomed out, so the road network does not bury the map.
  const thin = () => { const z = map.getZoom(); return z < 10 ? 0.55 : z < 12 ? 0.8 : 1; };
  const styleFor = (m) => (f) => { const s = pathStyle(m, f.properties, dark()); return { ...s, weight: s.weight * thin() }; };

  function vectorLayer(m) {
    return LF.geoJSON(null, {
      renderer: m.fill ? areaRenderer : lineRenderer,
      interactive: false,
      attribution: attributionFor(m, set),
      style: styleFor(m),
    });
  }

  const restyle = () => { for (const [id, L] of st.layers) if (L.leaflet && meta(id).kind !== 'point') L.leaflet.setStyle(styleFor(meta(id))); };
  let lastThin = thin();
  map.on('zoomend', () => { if (thin() !== lastThin) { lastThin = thin(); restyle(); } });
  // Dark outlines lighten on the dark map.
  new MutationObserver(() => { restyle(); rerender(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  const view = () => { const b = map.getBounds(); return padView([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]); };

  /** The layer's state from its parts: still loading, failed, waiting for the user to zoom in, or ready. */
  function settle(m, L) {
    const states = [...L.parts.values()];
    L.status = states.includes('loading') ? 'loading'
      : states.includes('error') ? 'error'
        : !states.length && m.min_zoom && map.getZoom() < m.min_zoom ? 'zoom' : 'ready';
  }

  async function loadPart(m, L, part) {
    L.parts.set(key(part), 'loading');
    try {
      const features = prepareLayer(await getJSON(partUrl(set, m, part)));
      if (m.kind === 'point') addPoints(m, L.leaflet, features);
      else L.leaflet.addData({ type: 'FeatureCollection', features });
      L.data.push(...features);
      L.parts.set(key(part), 'ready');
    } catch {
      L.parts.set(key(part), 'error');
    }
  }

  /** Bring a layer in line with its switch and the view: load the parts it lacks, show or hide it. */
  async function apply(id) {
    const m = meta(id);
    let L = st.layers.get(id);
    if (!st.on.has(id)) {
      if (L?.leaflet && map.hasLayer(L.leaflet)) map.removeLayer(L.leaflet);
      return;
    }
    if (!L) {
      L = { status: 'loading', parts: new Map(), data: [], leaflet: m.kind === 'point' ? pointLayer(m) : vectorLayer(m) };
      st.layers.set(id, L);
    }
    // A failed part is tried again when the layer is switched on again or the map moves.
    for (const [k, s] of L.parts) if (s === 'error') L.parts.delete(k);
    const todo = partsFor(m, view(), map.getZoom()).filter((p) => !L.parts.has(key(p)));
    if (!map.hasLayer(L.leaflet)) L.leaflet.addTo(map);
    if (todo.length) {
      const loads = todo.map((p) => loadPart(m, L, p));
      settle(m, L);
      rerender();
      await Promise.all(loads);
    }
    settle(m, L);
    rerender();
  }

  function setOn(id, on) {
    if (on) st.on.add(id); else st.on.delete(id);
    settings.set(set.settingsKey, [...st.on]);
    const done = apply(id);
    rerender();
    return done;
  }

  function clearAll() {
    for (const id of [...st.on]) setOn(id, false);
  }

  // Split layers fetch the provinces or countries that come into view.
  map.on('moveend', () => {
    if (!st.cat) return;
    for (const id of st.on) {
      const m = meta(id);
      if (m && (m.parts || m.min_zoom)) apply(id);
    }
  });

  /** Switch on the layers left on last time. */
  function restore() {
    if (!st.on.size) return Promise.resolve();
    return ensureCatalogue().then(() => Promise.all([...st.on].map(apply))).catch(() => {});
  }

  // ------------------------------------------------------------ Layers tab

  function swatch(m) {
    if (m.kind === 'point') return h('span', { class: 'kzn-sw pt', 'aria-hidden': 'true' }, glyph(m));
    if (m.classed) return h('span', { class: 'kzn-sw line', 'aria-hidden': 'true', style: `border-top:3px solid ${forTheme(m.classes[Math.min(1, m.classes.length - 1)].color, dark())}` });
    const border = `${m.weight >= 2 ? 2 : 1.5}px ${m.dash ? 'dashed' : 'solid'} ${forTheme(m.color, dark())}`;
    if (m.kind === 'line') return h('span', { class: 'kzn-sw line', 'aria-hidden': 'true', style: `border-top:${border}` });
    return h('span', { class: 'kzn-sw area', 'aria-hidden': 'true', style: `border:${border};background:${m.fill ? `${m.fill}55` : 'transparent'}` });
  }

  function layerRow(m) {
    const L = st.layers.get(m.id);
    const on = st.on.has(m.id);
    return [
      h('label', { class: 'layer-row' },
        h('input', { type: 'checkbox', id: `${set.id}-${m.id}`, checked: on || null, onchange: (e) => setOn(m.id, e.target.checked) }),
        swatch(m),
        h('span', null, m.name, h('span', { class: 'kzn-meta' }, ` · ${fmtNum(m.count, 0)}${m.date ? ` · ${m.date}` : ''}`)),
        on && L?.status === 'loading' ? h('span', { class: 'scale-note', role: 'status' }, t('loading')) : null,
        on && L?.status === 'zoom' ? h('span', { class: 'scale-note', role: 'status' }, t('refZoomIn')) : null,
        on && L?.status === 'error' ? h('span', { class: 'scale-note bad', role: 'status' }, t('kznLoadFailed')) : null),
      on && m.classed ? h('ul', { class: 'legend-list kzn-classes' }, m.classes.map((c) => h('li', null,
        h('span', { class: 'kzn-sw line', style: `border-top:${Math.min(4, Math.max(2, c.weight))}px ${classDashed(c) ? 'dashed' : 'solid'} ${forTheme(c.color, dark())}` }), classLabel(c)))) : null,
    ];
  }

  const sectionId = `${set.id}-layers`;
  const title = () => t(`${set.id}Title`);

  function section() {
    if (!st.cat) {
      if (!st.loading && !st.error) ensureCatalogue().then(rerender, rerender);
      return h('fieldset', { class: 'layer-group', id: sectionId },
        h('legend', null, title()),
        st.error ? [h('p', { class: 'note' }, t('kznLoadFailed')), h('button', { type: 'button', class: 'btn small', onclick: () => { st.error = null; rerender(); } }, t('retry'))]
          : h('p', { class: 'skeleton', role: 'status' }, t('loading')));
    }
    return h('fieldset', { class: 'layer-group', id: sectionId },
      h('legend', null, title()),
      h('p', { class: 'note' }, t(`${set.id}Intro`, { n: fmtNum(st.cat.features, 0), layers: st.cat.layers.length })),
      st.cat.themes.map((th) => {
        const n = th.layers.filter((id) => st.on.has(id)).length;
        return h('details', { class: 'kzn-theme', 'data-theme-id': th.id, open: st.open.has(th.id) || n > 0 || null, ontoggle: (e) => { if (e.target.open) st.open.add(th.id); else st.open.delete(th.id); } },
          h('summary', null, label(`${set.id}Theme_${th.id}`, th.name), n ? h('span', { class: 'kzn-on' }, ` (${t('kznOnCount', { n })})`) : null),
          h('div', { class: 'inner' }, th.layers.map((id) => layerRow(meta(id)))));
      }),
      st.on.size ? h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn small', onclick: clearAll }, t('kznClear'))) : null,
      set.id === 'kzn' ? [h('p', { class: 'note' }, t('kznCardHint')), h('p', { class: 'note' }, t('kznCaveat'))] : null,
      set.id === 'sa' ? h('p', { class: 'note' }, t('saGap')) : null);
  }

  function rerender() {
    const el = document.getElementById(sectionId);
    if (el) el.replaceWith(section());
    if (st.card) fillCard(...st.card);
  }

  // ------------------------------------------------------------ property card

  /** Fill #<set>-here with what the switched-on line and area layers say about this point. */
  function fillCard(lat, lon) {
    st.card = [lat, lon];
    const host = document.getElementById(`${set.id}-here`);
    if (!host) return;
    const loaded = st.cat ? st.cat.layers.filter((m) => m.kind !== 'point' && st.on.has(m.id) && st.layers.get(m.id)?.data.length) : [];
    if (!loaded.length) { fill(host); return; }
    const hits = featuresAt(lon, lat, loaded.map((m) => ({ meta: m, features: st.layers.get(m.id).data })));
    // A set covers only its own ground: say nothing about a point outside it.
    if (!hits.length && set.id !== 'kzn') { fill(host); return; }
    const show = (x) => LF.popup(popupOptions()).setLatLng([lat, lon]).setContent(popup(x.layer, x.feature.properties, x.distance)).openOn(map);
    fill(host,
      h('h3', { class: 'section-title' }, t(`${set.id}Here`)),
      hits.length ? h('ul', { class: 'list-plain kzn-here' }, hits.map((x) => h('li', null,
        h('span', { class: 'muted' }, `${x.layer.name}: `),
        h('button', { type: 'button', class: 'link', onclick: () => show(x) }, x.feature.properties.name || '–'),
        x.distance !== undefined ? h('span', { class: 'muted' }, ` · ${t('kznDistance', { d: fmtNum(Math.round(x.distance), 0) })}`) : null)))
        : h('p', { class: 'note' }, t('kznNothingHere')));
  }

  return { id: set.id, section, restore, fillCard, setOn, ensureCatalogue, state: st };
}
