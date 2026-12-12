// Reference layer sets in the Layers tab: KwaZulu-Natal, the other eight provinces
// and the SADC region. Point layers are clickable symbols; a layer split by province
// or country loads only the parts in view. Lines and areas are tiled: the map loads
// only the cells in view, simplified to what the zoom can show, and drops what it
// no longer needs. They are drawn without taking clicks, so a click still identifies
// the parcel; the property card then lists the areas holding the spot and the nearest
// lines, read from the full-detail cells around it.

import { h, fill } from './dom.js';
import { t } from './i18n.js';
import { settings } from './store.js';
import { fmtNum } from './geo.js';
import { fmtDate } from './parcel.js';
import { partsNear, nearestOf, inService } from './presets.js';
import {
  indexUrl, partUrl, levelsUrl, fileUrl, levelFor, levelFiles, decodeFile, outlineOf, partsFor, padView, pathStyle,
  featureRows, prepareLayer, featuresAt, attributionFor, creditFor, forTheme, classLabel, classDashed, LINE_REACH_M,
  layerDate, layerDates,
} from './refs-data.js';

const LF = window.L;

// Cells of a tiled layer kept in memory beyond those in view, so panning back is quick.
const KEEP_FILES = 24;
// Full-detail cells the property card keeps, for the same spot or one nearby.
const CARD_FILES = 24;

// Areas sit under the cadastre image, lines over it; neither takes pointer events.
function panes(map) {
  for (const [name, z] of [['kznAreas', 344], ['kznLines', 425]]) {
    if (map.getPane(name)) continue;
    const pane = map.createPane(name);
    pane.style.zIndex = z;
    pane.style.pointerEvents = 'none';
  }
}

// One cluster group for the point layers of every set. A cluster of one layer wears its colour; a mixed one is grey.
const MIXED = '#6b7280';
const shared = new WeakMap();
function sharedPoints(map) {
  let g = shared.get(map);
  if (!g) {
    g = LF.markerClusterGroup({
      chunkedLoading: true,
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: true,
      disableClusteringAtZoom: 17,
      maxClusterRadius: 50,
      iconCreateFunction: (c) => {
        const kids = c.getAllChildMarkers();
        const color = kids[0]?.options.refColor;
        const one = kids.every((k) => k.options.refColor === color);
        return LF.divIcon({ className: 'kzn-cluster', iconSize: [34, 34], html: `<span style="border-color:${one ? color : MIXED}">${fmtNum(c.getChildCount(), 0)}</span>` });
      },
    }).addTo(map);
    shared.set(map, g);
  }
  return g;
}

export function createRefSet({ map, isMobile, set, heading }) {
  const st = {
    cat: null, loading: null, error: null,
    on: new Set(settings.get(set.settingsKey, [])),
    open: new Set(),
    // Point layer: { status, parts: Map(key -> 'loading' | 'ready' | 'error'), leaflet }.
    // Tiled layer: { status, levels, levelsLoad, level, want: Set(key), files: Map(key -> file), group }.
    // status: 'loading' | 'ready' | 'error' | 'zoom'.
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
  const version = () => st.cat?.version || null;
  const tiled = (m) => m.kind !== 'point';

  async function getJSON(url, signal) {
    const r = await fetch(url, { credentials: 'omit', signal });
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
      h('p', { class: 'pop-basis' }, [...layerDates(m, st.cat?.built, t, fmtDate), m.note, m.credit].filter(Boolean).join('. ')),
      m.source_url ? h('p', { class: 'pop-basis' }, h('a', { href: m.source_url, target: '_blank', rel: 'noopener' }, t('kznSource'))) : null);
  }

  const glyph = (m) => h('i', { class: 'kzn-glyph', style: `background:${m.color};color:${m.glyph_color}` }, m.glyph);

  // The layer on the map holds only its credit; its markers go into the one cluster group all point
  // layers share, so clusters of different layers combine instead of piling up.
  function pointLayer(m) {
    return LF.layerGroup([], { attribution: attributionFor(m, set), credit: creditFor(m, set) });
  }

  function addPoints(m, L, features) {
    const icon = LF.divIcon({ className: 'kzn-pt', iconSize: [20, 20], html: glyph(m).outerHTML });
    const added = features.map((f) => {
      const [lon, lat] = f.geometry.coordinates;
      const mk = LF.marker([lat, lon], { icon, alt: f.properties.name || m.name, riseOnHover: true, refColor: m.color });
      mk.bindTooltip(() => h('span', null, f.properties.name || m.name), { direction: 'top', offset: [0, -9] });
      mk.bindPopup(() => popup(m, f.properties), popupOptions());
      return mk;
    });
    L.markers.push(...added);
    if (L.shown) sharedPoints(map).addLayers(added);
  }

  function showPoints(L, on) {
    if (L.shown === on) return;
    L.shown = on;
    if (on) { L.leaflet.addTo(map); sharedPoints(map).addLayers(L.markers); } else { map.removeLayer(L.leaflet); sharedPoints(map).removeLayers(L.markers); }
  }

  // Thinner lines when zoomed out, so the road network does not bury the map.
  const thin = () => { const z = map.getZoom(); return z < 10 ? 0.55 : z < 12 ? 0.8 : 1; };
  const lineStyle = (m) => (f) => { const s = pathStyle(m, f.properties, dark()); return { ...s, weight: s.weight * thin(), fill: false }; };
  const fillStyle = (m) => (f) => ({ ...pathStyle(m, f.properties, dark()), stroke: false });

  /** A tiled file on the map: areas as a fill and an outline that skips the cell's sides. */
  function drawFile(m, file, features) {
    const group = LF.featureGroup();
    if (m.kind === 'area') {
      if (m.fill) LF.geoJSON(features, { renderer: areaRenderer, interactive: false, style: fillStyle(m) }).addTo(group);
      const outlines = features.map((f) => ({ type: 'Feature', properties: f.properties, geometry: outlineOf(f.geometry, file.box) }));
      LF.geoJSON(outlines, { renderer: m.fill ? areaRenderer : lineRenderer, interactive: false, style: lineStyle(m) }).addTo(group);
    } else {
      LF.geoJSON(features, { renderer: lineRenderer, interactive: false, style: lineStyle(m) }).addTo(group);
    }
    return group;
  }

  function restyle() {
    for (const L of st.layers.values()) {
      for (const F of L.files?.values() || []) F.layer?.eachLayer((g) => g.setStyle(g.options.style));
    }
  }
  let lastThin = thin();
  map.on('zoomend', () => { if (thin() !== lastThin) { lastThin = thin(); restyle(); } });
  // Dark outlines lighten on the dark map.
  new MutationObserver(() => { restyle(); rerender(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  const view = () => { const b = map.getBounds(); return padView([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]); };

  function layerState(m) {
    let L = st.layers.get(m.id);
    if (!L) {
      L = tiled(m)
        ? { status: 'loading', levels: null, levelsLoad: null, level: null, want: new Set(), files: new Map(), group: LF.layerGroup([], { attribution: attributionFor(m, set), credit: creditFor(m, set) }), used: 0 }
        : { status: 'loading', parts: new Map(), leaflet: pointLayer(m), markers: [], shown: false };
      st.layers.set(m.id, L);
    }
    return L;
  }

  /** Change a layer's status; true when it changed, so the Layers tab is redrawn only then. */
  function setStatus(L, status) {
    if (L.status === status) return false;
    L.status = status;
    return true;
  }

  // ---- point layers: one file, or one per province or country in view

  function settlePoints(m, L) {
    const states = [...L.parts.values()];
    return setStatus(L, states.includes('loading') ? 'loading'
      : states.includes('error') ? 'error'
        : !states.length && m.min_zoom && map.getZoom() < m.min_zoom ? 'zoom' : 'ready');
  }

  async function loadPart(m, L, part) {
    L.parts.set(key(part), 'loading');
    try {
      const features = (await getJSON(partUrl(set, m, part, version()))).features;
      // Switched off (and its data released) while the part loaded.
      if (st.layers.get(m.id) !== L) return;
      addPoints(m, L, features);
      L.parts.set(key(part), 'ready');
    } catch {
      L.parts.set(key(part), 'error');
    }
  }

  async function applyPoints(m, L) {
    // A failed part is tried again when the layer is switched on again or the map moves.
    for (const [k, s] of L.parts) if (s === 'error') L.parts.delete(k);
    const todo = partsFor(m, view(), map.getZoom()).filter((p) => !L.parts.has(key(p)));
    showPoints(L, true);
    if (todo.length) {
      const loads = todo.map((p) => loadPart(m, L, p));
      settlePoints(m, L);
      rerender();
      await Promise.all(loads);
    }
    settlePoints(m, L);
    rerender();
  }

  // ---- tiled line and area layers

  function levelsOf(m, L) {
    if (L.levels) return Promise.resolve(L.levels);
    if (!L.levelsLoad) {
      L.levelsLoad = getJSON(levelsUrl(set, m, version()))
        .then((x) => { L.levels = x.levels; return x.levels; })
        .finally(() => { L.levelsLoad = null; });
    }
    return L.levelsLoad;
  }

  function settleTiled(L) {
    const wanted = [...L.want].map((k) => L.files.get(k)).filter(Boolean);
    return setStatus(L, !L.level ? 'zoom'
      : wanted.some((F) => F.state === 'loading') ? 'loading'
        : wanted.some((F) => F.state === 'error') ? 'error' : 'ready');
  }

  /**
   * Draw the wanted cells of the current level. Cells of the level the map has just
   * left stay until the new level's cells in view are in, so nothing blinks out; cells
   * not wanted leave the map, and beyond KEEP_FILES the longest unused are forgotten.
   */
  function show(L) {
    const pending = [...L.want].some((k) => L.files.get(k)?.state === 'loading');
    for (const F of L.files.values()) {
      if (!F.layer) continue;
      const draw = L.want.has(F.key) || (pending && F.level !== L.level && L.group.hasLayer(F.layer));
      if (draw && !L.group.hasLayer(F.layer)) L.group.addLayer(F.layer);
      if (!draw && L.group.hasLayer(F.layer)) L.group.removeLayer(F.layer);
    }
    const spare = [...L.files.values()].filter((F) => !L.want.has(F.key) && !(F.layer && L.group.hasLayer(F.layer))).sort((a, b) => a.used - b.used);
    for (const F of spare.slice(0, Math.max(0, spare.length - KEEP_FILES))) L.files.delete(F.key);
  }

  async function loadFile(m, L, F) {
    try {
      const features = decodeFile(await getJSON(fileUrl(set, m, F, version()), F.ctl.signal));
      if (L.files.get(F.key) !== F) return;
      F.layer = drawFile(m, F, features);
      F.state = 'ready';
    } catch (e) {
      if (L.files.get(F.key) !== F) return;
      if (e.name === 'AbortError') { L.files.delete(F.key); return; }
      F.state = 'error';
    }
    show(L);
    if (settleTiled(L)) rerender();
  }

  async function applyTiled(m, L) {
    if (!map.hasLayer(L.group)) L.group.addTo(map);
    if (!L.levels) {
      if (setStatus(L, 'loading')) rerender();
      try {
        await levelsOf(m, L);
      } catch {
        if (setStatus(L, 'error')) rerender();
        return;
      }
      if (!st.on.has(m.id) || st.layers.get(m.id) !== L) return;
    }
    const level = levelFor(L.levels, map.getZoom());
    const need = level ? levelFiles(level, view()) : [];
    L.level = level?.id || null;
    L.want = new Set(need.map((f) => f.key));
    L.used += 1;
    // Cells that left the view stop loading.
    for (const F of [...L.files.values()]) {
      if (F.state === 'loading' && !L.want.has(F.key)) { F.ctl.abort(); L.files.delete(F.key); }
    }
    const loads = [];
    for (const f of need) {
      let F = L.files.get(f.key);
      // A failed cell is tried again when the map moves or the layer is switched on again.
      if (F?.state === 'error') { L.files.delete(f.key); F = null; }
      if (!F) {
        F = { ...f, level: level.id, state: 'loading', ctl: new AbortController(), layer: null };
        L.files.set(f.key, F);
        loads.push(loadFile(m, L, F));
      }
      F.used = L.used;
    }
    show(L);
    if (settleTiled(L)) rerender();
    await Promise.all(loads);
  }

  function hideTiled(L) {
    for (const F of [...L.files.values()]) if (F.state === 'loading') { F.ctl.abort(); L.files.delete(F.key); }
    if (map.hasLayer(L.group)) map.removeLayer(L.group);
  }

  /** Bring a layer in line with its switch and the view: load what it lacks, show or hide it. */
  async function apply(id) {
    const m = meta(id);
    const L = st.layers.get(id);
    if (!st.on.has(id)) {
      // A layer switched off lets go of its data (with every layer on, a phone browser would close the tab);
      // switching it on again reads the files back, mostly from the browser's cache.
      if (L?.files) hideTiled(L);
      else if (L?.markers) showPoints(L, false);
      st.layers.delete(id);
      return undefined;
    }
    return tiled(m) ? applyTiled(m, layerState(m)) : applyPoints(m, layerState(m));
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

  // Tiled layers and split point layers follow the view; a fetch the view no longer
  // needs is stopped, so a quick pan or zoom does not queue work.
  map.on('moveend', () => {
    if (!st.cat) return;
    for (const id of st.on) {
      const m = meta(id);
      if (m && (tiled(m) || m.parts || m.min_zoom)) apply(id);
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
        h('span', null, m.name, h('span', { class: 'kzn-meta' }, ` · ${fmtNum(m.count, 0)} · ${layerDate(m, t, fmtDate)}`)),
        on && L?.status === 'loading' ? h('span', { class: 'scale-note', role: 'status' }, t('loading')) : null,
        on && L?.status === 'zoom' ? h('span', { class: 'scale-note', role: 'status' }, t('refZoomIn')) : null,
        on && L?.status === 'error' ? h('span', { class: 'scale-note bad', role: 'status' }, t('kznLoadFailed')) : null),
      on && m.classed ? h('ul', { class: 'legend-list kzn-classes' }, m.classes.map((c) => h('li', null,
        h('span', { class: 'kzn-sw line', style: `border-top:${Math.min(4, Math.max(2, c.weight))}px ${classDashed(c) ? 'dashed' : 'solid'} ${forTheme(c.color, dark())}` }), classLabel(c)))) : null,
    ];
  }

  const sectionId = `${set.id}-layers`;
  const title = () => t(`${set.id}Title`);

  // A theme's toggle event comes after the click that opens it, so a redraw in between (a layer
  // finishing its load) would shut it again: take the open themes from the page first.
  function keepOpen() {
    for (const d of document.querySelectorAll(`#${sectionId} details.kzn-theme`)) {
      if (d.open) st.open.add(d.dataset.themeId); else st.open.delete(d.dataset.themeId);
    }
  }

  function section() {
    keepOpen();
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

  const cardCache = new Map(); // url -> Promise of features with bounds
  const levelCache = new Map(); // layer id -> Promise of its full-detail level
  let cardRun = 0;

  // The full-detail level of a tiled layer, read without putting the layer on the map.
  function fullLevel(m) {
    const L = st.layers.get(m.id);
    if (L?.levels) return Promise.resolve(L.levels.at(-1));
    let p = levelCache.get(m.id);
    if (!p) {
      p = getJSON(levelsUrl(set, m, version())).then((x) => x.levels.at(-1));
      p.catch(() => levelCache.delete(m.id));
      levelCache.set(m.id, p);
    }
    return p;
  }

  function cardFile(m, file) {
    const url = fileUrl(set, m, file, version());
    let p = cardCache.get(url);
    if (!p) {
      p = getJSON(url).then((x) => prepareLayer({ features: decodeFile(x) }));
      p.catch(() => cardCache.delete(url));
      cardCache.set(url, p);
      if (cardCache.size > CARD_FILES) cardCache.delete(cardCache.keys().next().value);
    }
    return p;
  }

  /** The full-detail pieces of a layer within reach of a point; null if they cannot be read. */
  async function cardFeatures(m, lon, lat) {
    try {
      const full = await fullLevel(m);
      const dLat = LINE_REACH_M / 111320;
      const dLon = dLat / Math.cos((lat * Math.PI) / 180);
      const files = levelFiles(full, [lon - dLon, lat - dLat, lon + dLon, lat + dLat]);
      return (await Promise.all(files.map((f) => cardFile(m, f)))).flat();
    } catch {
      return null;
    }
  }

  /** Fill #<set>-here with what the switched-on line and area layers say about this point. */
  async function fillCard(lat, lon) {
    st.card = [lat, lon];
    const run = ++cardRun;
    const host = () => document.getElementById(`${set.id}-here`);
    if (!host()) return;
    const on = st.cat ? st.cat.layers.filter((m) => tiled(m) && st.on.has(m.id)) : [];
    const read = await Promise.all(on.map(async (m) => ({ meta: m, features: await cardFeatures(m, lon, lat) })));
    const el = host();
    if (run !== cardRun || !el) return;
    const layers = read.filter((x) => x.features);
    if (!layers.length) { fill(el); return; }
    // A spot on a cell's side lies in two pieces of the same area; list it once.
    const seen = new Set();
    const hits = featuresAt(lon, lat, layers).filter((x) => {
      const k = `${x.layer.id}:${x.feature.id}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    // A set covers only its own ground: say nothing about a point outside it.
    if (!hits.length && set.id !== 'kzn') { fill(el); return; }
    const show = (x) => LF.popup(popupOptions()).setLatLng([lat, lon]).setContent(popup(x.layer, x.feature.properties, x.distance)).openOn(map);
    // Each hit as layer name and feature, with its distance for a line.
    const pairs = () => hits.map((x) => [x.layer.name, `${x.feature.properties.name || '–'}${x.distance !== undefined ? ` · ${t('kznDistance', { d: fmtNum(Math.round(x.distance), 0) })}` : ''}`]);
    fill(el,
      heading ? heading(t(`${set.id}Here`), () => (hits.length ? pairs() : [[t(`${set.id}Here`), t('kznNothingHere')]])) : h('h3', { class: 'section-title' }, t(`${set.id}Here`)),
      hits.length ? h('ul', { class: 'list-plain kzn-here' }, hits.map((x) => h('li', null,
        h('span', { class: 'muted' }, `${x.layer.name}: `),
        h('button', { type: 'button', class: 'link', onclick: () => show(x) }, x.feature.properties.name || '–'),
        x.distance !== undefined ? h('span', { class: 'muted' }, ` · ${t('kznDistance', { d: fmtNum(Math.round(x.distance), 0) })}`) : null)))
        : h('p', { class: 'note' }, t('kznNothingHere')));
  }

  // ------------------------------------------------------------ site report

  const pointCache = new Map(); // url -> Promise of features
  function pointFile(m, part) {
    const url = partUrl(set, m, part, version());
    let p = pointCache.get(url);
    if (!p) {
      p = getJSON(url).then((x) => x.features);
      p.catch(() => pointCache.delete(url));
      pointCache.set(url, p);
      if (pointCache.size > 16) pointCache.delete(pointCache.keys().next().value);
    }
    return p;
  }

  /**
   * The nearest feature of a point layer within km of a point, whether or not the layer is on:
   * { feature, distance, layer }; null when there is none that close; undefined when the layer
   * is unknown or its files cannot be read.
   */
  async function nearest(id, lat, lon, km, ok = inService) {
    try {
      await ensureCatalogue();
      const m = meta(id);
      if (!m || tiled(m)) return undefined;
      const lists = await Promise.all(partsNear(m, lat, lon, km).map((part) => pointFile(m, part)));
      const best = nearestOf(lists.flat(), lat, lon, ok);
      return best && best.distance <= km * 1000 ? { ...best, layer: m } : null;
    } catch {
      return undefined;
    }
  }

  /** The areas of a line or area layer that hold a point, and its nearest line within reach; undefined if unreadable. */
  async function at(id, lat, lon) {
    try {
      await ensureCatalogue();
      const m = meta(id);
      if (!m || !tiled(m)) return undefined;
      const features = await cardFeatures(m, lon, lat);
      if (!features) return undefined;
      const seen = new Set();
      return featuresAt(lon, lat, [{ meta: m, features }]).filter((x) => !seen.has(x.feature.id) && seen.add(x.feature.id));
    } catch {
      return undefined;
    }
  }

  /** Open a point feature's popup where it stands. */
  function showPoint(m, f) {
    const [lon, lat] = f.geometry.coordinates;
    LF.popup(popupOptions()).setLatLng([lat, lon]).setContent(popup(m, f.properties)).openOn(map);
  }

  return { id: set.id, section, restore, fillCard, setOn, ensureCatalogue, nearest, at, showPoint, meta, state: st };
}
