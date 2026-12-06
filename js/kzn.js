// KwaZulu-Natal reference layers in the Layers tab. Point layers are clickable
// symbols. Lines and areas are drawn without taking clicks, so a click still
// identifies the parcel; the property card then lists the areas holding the
// spot and the nearest lines.

import { h, fill } from './dom.js';
import { t } from './i18n.js';
import { settings } from './store.js';
import { fmtNum } from './geo.js';
import { KZN_DATA, pathStyle, featureRows, prepareLayer, featuresAt, attributionFor, forTheme } from './kzn-data.js';

const LF = window.L;

export function createKzn({ map, isMobile }) {
  const st = {
    cat: null, loading: null, error: null,
    on: new Set(settings.get('kzn.on', [])),
    open: new Set(),
    layers: new Map(), // id -> { status: 'loading' | 'ready' | 'error', data, leaflet }
    card: null, // [lat, lon] of the property card
  };

  // Areas sit under the cadastre image, lines over it; neither takes pointer events.
  for (const [name, z] of [['kznAreas', 344], ['kznLines', 425]]) {
    const pane = map.createPane(name);
    pane.style.zIndex = z;
    pane.style.pointerEvents = 'none';
  }
  const areaRenderer = LF.canvas({ pane: 'kznAreas', padding: 0.3 });
  const lineRenderer = LF.canvas({ pane: 'kznLines', padding: 0.3 });
  const dark = () => document.documentElement.dataset.theme === 'dark';
  const meta = (id) => st.cat?.layers.find((l) => l.id === id);
  const label = (key, fallback) => { const s = t(key); return s === key ? fallback : s; };

  async function getJSON(url) {
    const r = await fetch(url, { credentials: 'omit' });
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.json();
  }

  function ensureCatalogue() {
    if (st.cat) return Promise.resolve(st.cat);
    if (!st.loading) {
      st.error = null;
      st.loading = getJSON(KZN_DATA.index)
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
      h('p', { class: 'pop-basis' }, [m.date ? t('kznAsAt', { date: m.date }) : null, m.note].filter(Boolean).join('. ')),
      m.source_url ? h('p', { class: 'pop-basis' }, h('a', { href: m.source_url, target: '_blank', rel: 'noopener' }, t('kznSource'))) : null);
  }

  const glyph = (m) => h('i', { class: 'kzn-glyph', style: `background:${m.color};color:${m.glyph_color}` }, m.glyph);

  function pointLayer(m, features) {
    const group = LF.markerClusterGroup({
      attribution: attributionFor(m),
      chunkedLoading: true,
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: true,
      disableClusteringAtZoom: 17,
      maxClusterRadius: 50,
      iconCreateFunction: (c) => LF.divIcon({ className: 'kzn-cluster', iconSize: [34, 34], html: `<span style="border-color:${m.color}">${fmtNum(c.getChildCount(), 0)}</span>` }),
    });
    const icon = LF.divIcon({ className: 'kzn-pt', iconSize: [20, 20], html: glyph(m).outerHTML });
    group.addLayers(features.map((f) => {
      const [lon, lat] = f.geometry.coordinates;
      const mk = LF.marker([lat, lon], { icon, alt: f.properties.name || m.name, riseOnHover: true });
      mk.bindTooltip(() => f.properties.name || m.name, { direction: 'top', offset: [0, -9] });
      mk.bindPopup(() => popup(m, f.properties), popupOptions());
      return mk;
    }));
    return group;
  }

  // Thinner lines when zoomed out, so the road network does not bury the map.
  const thin = () => { const z = map.getZoom(); return z < 10 ? 0.55 : z < 12 ? 0.8 : 1; };
  const styleFor = (m) => (f) => { const s = pathStyle(m, f.properties, dark()); return { ...s, weight: s.weight * thin() }; };

  function vectorLayer(m, features) {
    return LF.geoJSON({ type: 'FeatureCollection', features }, {
      renderer: m.fill ? areaRenderer : lineRenderer,
      interactive: false,
      attribution: attributionFor(m),
      style: styleFor(m),
    });
  }

  const restyle = () => { for (const [id, L] of st.layers) if (L.status === 'ready' && meta(id).kind !== 'point') L.leaflet.setStyle(styleFor(meta(id))); };
  let lastThin = thin();
  map.on('zoomend', () => { if (thin() !== lastThin) { lastThin = thin(); restyle(); } });
  // Dark outlines lighten on the dark map.
  new MutationObserver(() => { restyle(); rerender(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  async function apply(id) {
    const m = meta(id);
    let L = st.layers.get(id);
    if (!st.on.has(id)) {
      if (L?.leaflet && map.hasLayer(L.leaflet)) map.removeLayer(L.leaflet);
      return;
    }
    if (!L || L.status === 'error') {
      L = { status: 'loading' };
      st.layers.set(id, L);
      rerender();
      try {
        L.data = prepareLayer(await getJSON(KZN_DATA.layer(id)));
        L.leaflet = m.kind === 'point' ? pointLayer(m, L.data) : vectorLayer(m, L.data);
        L.status = 'ready';
      } catch {
        L.status = 'error';
        return;
      } finally {
        rerender();
      }
    }
    if (L.status === 'ready' && st.on.has(id) && !map.hasLayer(L.leaflet)) L.leaflet.addTo(map);
  }

  function setOn(id, on) {
    if (on) st.on.add(id); else st.on.delete(id);
    settings.set('kzn.on', [...st.on]);
    const done = apply(id);
    rerender();
    return done;
  }

  function clearAll() {
    for (const id of [...st.on]) setOn(id, false);
  }

  /** Switch on the layers left on last time. */
  function restore() {
    if (!st.on.size) return Promise.resolve();
    return ensureCatalogue().then(() => Promise.all([...st.on].map(apply))).catch(() => {});
  }

  // ------------------------------------------------------------ Layers tab

  function swatch(m) {
    if (m.kind === 'point') return h('span', { class: 'kzn-sw pt', 'aria-hidden': 'true' }, glyph(m));
    if (m.classed) return h('span', { class: 'kzn-sw line', 'aria-hidden': 'true', style: `border-top:3px solid ${forTheme(m.classes[1].color, dark())}` });
    const border = `${m.weight >= 2 ? 2 : 1.5}px ${m.dash ? 'dashed' : 'solid'} ${forTheme(m.color, dark())}`;
    if (m.kind === 'line') return h('span', { class: 'kzn-sw line', 'aria-hidden': 'true', style: `border-top:${border}` });
    return h('span', { class: 'kzn-sw area', 'aria-hidden': 'true', style: `border:${border};background:${m.fill ? `${m.fill}55` : 'transparent'}` });
  }

  function layerRow(m) {
    const L = st.layers.get(m.id);
    const on = st.on.has(m.id);
    return [
      h('label', { class: 'layer-row' },
        h('input', { type: 'checkbox', id: `kzn-${m.id}`, checked: on || null, onchange: (e) => setOn(m.id, e.target.checked) }),
        swatch(m),
        h('span', null, m.name, h('span', { class: 'kzn-meta' }, ` · ${fmtNum(m.count, 0)}${m.date ? ` · ${m.date}` : ''}`)),
        on && L?.status === 'loading' ? h('span', { class: 'scale-note', role: 'status' }, t('loading')) : null,
        on && L?.status === 'error' ? h('span', { class: 'scale-note bad', role: 'status' }, t('kznLoadFailed')) : null),
      on && m.classed ? h('ul', { class: 'legend-list kzn-classes' }, m.classes.map((c) => h('li', null,
        h('span', { class: 'kzn-sw line', style: `border-top:${Math.min(4, Math.max(2, c.weight))}px ${c.code === 'G' ? 'dashed' : 'solid'} ${c.color}` }), `${c.code} – ${c.label}`))) : null,
    ];
  }

  function section() {
    if (!st.cat) {
      if (!st.loading && !st.error) ensureCatalogue().then(rerender, rerender);
      return h('fieldset', { class: 'layer-group', id: 'kzn-layers' },
        h('legend', null, t('kznTitle')),
        st.error ? [h('p', { class: 'note' }, t('kznLoadFailed')), h('button', { type: 'button', class: 'btn small', onclick: () => { st.error = null; rerender(); } }, t('retry'))]
          : h('p', { class: 'skeleton', role: 'status' }, t('loading')));
    }
    return h('fieldset', { class: 'layer-group', id: 'kzn-layers' },
      h('legend', null, t('kznTitle')),
      h('p', { class: 'note' }, t('kznIntro', { n: fmtNum(st.cat.features, 0), layers: st.cat.layers.length })),
      st.cat.themes.map((th) => {
        const n = th.layers.filter((id) => st.on.has(id)).length;
        return h('details', { class: 'kzn-theme', 'data-theme-id': th.id, open: st.open.has(th.id) || n > 0 || null, ontoggle: (e) => { if (e.target.open) st.open.add(th.id); else st.open.delete(th.id); } },
          h('summary', null, label(`kznTheme_${th.id}`, th.name), n ? h('span', { class: 'kzn-on' }, ` (${t('kznOnCount', { n })})`) : null),
          h('div', { class: 'inner' }, th.layers.map((id) => layerRow(meta(id)))));
      }),
      st.on.size ? h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn small', onclick: clearAll }, t('kznClear'))) : null,
      h('p', { class: 'note' }, t('kznCardHint')),
      h('p', { class: 'note' }, t('kznCaveat')));
  }

  function rerender() {
    const el = document.getElementById('kzn-layers');
    if (el) el.replaceWith(section());
    if (st.card) fillCard(...st.card);
  }

  // ------------------------------------------------------------ property card

  /** Fill #kzn-here with what the switched-on line and area layers say about this point. */
  function fillCard(lat, lon) {
    st.card = [lat, lon];
    const host = document.getElementById('kzn-here');
    if (!host) return;
    const loaded = st.cat ? st.cat.layers.filter((m) => m.kind !== 'point' && st.on.has(m.id) && st.layers.get(m.id)?.status === 'ready') : [];
    if (!loaded.length) { fill(host); return; }
    const hits = featuresAt(lon, lat, loaded.map((m) => ({ meta: m, features: st.layers.get(m.id).data })));
    const show = (x) => LF.popup(popupOptions()).setLatLng([lat, lon]).setContent(popup(x.layer, x.feature.properties, x.distance)).openOn(map);
    fill(host,
      h('h3', { class: 'section-title' }, t('kznHere')),
      hits.length ? h('ul', { class: 'list-plain kzn-here' }, hits.map((x) => h('li', null,
        h('span', { class: 'muted' }, `${x.layer.name}: `),
        h('button', { type: 'button', class: 'link', onclick: () => show(x) }, x.feature.properties.name || '–'),
        x.distance !== undefined ? h('span', { class: 'muted' }, ` · ${t('kznDistance', { d: fmtNum(Math.round(x.distance), 0) })}`) : null)))
        : h('p', { class: 'note' }, t('kznNothingHere')));
  }

  return { section, restore, fillCard, setOn, ensureCatalogue, state: st };
}
