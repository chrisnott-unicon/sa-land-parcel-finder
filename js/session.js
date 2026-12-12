// My map: draw placemarks, paths, polygons and circles, copy parcels, import
// files, measure, read elevations and export it all. Everything is kept in
// memory for this visit only; nothing is stored, and nothing leaves the
// browser except coordinates sent to Open-Meteo when the user asks for an elevation,
// and, for a project area, the terrain tiles and parcels fetched for that area.

import { h, fill, download } from './dom.js';
import { t } from './i18n.js';
import { fmtNum, fmtLength, fmtArea, fmtDms, toUtm, geodesicDistance, polygonArea, loZone } from './geo.js';
import { ringsToGeoJSON } from './export.js';
import {
  COLOURS, makeFeature, circleRing, measure, summary, totals, bounds, partsOf, segments, samplesAlong, elevationURL, profileStats,
  toSessionKML, toSessionGeoJSON, toGPX, toSessionDXF, toSessionCSV, sessionZone, readFile, ImportError, exportGeometry, clipFeature, MAX_RADIUS,
} from './session-data.js';
import { createProject } from './project.js';
import { outerRing } from './project-data.js';
import { withTimeout } from './fallback.js';

const LF = window.L;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const TOOLS = [['point', 'drawPlacemark', '●'], ['line', 'drawPath', '╱'], ['polygon', 'drawPolygon', '⬠'], ['circle', 'drawCircle', '◯']];
const EDIT_MAX = 500; // vertices; beyond this the handles would swamp the map
const AREA_COLOUR = '#16201b';
const CLOSE_PX = 10; // a click this close to a polygon's first corner closes it

export function createSession({ map, pane, isMobile, showTab, focusMap, toast, stopOthers, forwardClick, queryParcels, fitOptions }) {
  const st = {
    features: [], selected: null, tool: null, draft: [], hover: null, editing: null, unsaved: false,
    profiles: new Map(), // feature id -> { status, samples, elev, stats }
    seq: {}, // kind -> last number given, so untitled features are told apart in the list and in exports
    undo: null, // { f, index } of the last feature deleted
  };
  map.createPane('sessionPane').style.zIndex = 455;
  const renderer = LF.svg({ pane: 'sessionPane' });
  map.createPane('sessionCorners').style.zIndex = 456; // draft corners above the draft shape
  const cornerRenderer = LF.svg({ pane: 'sessionCorners' });
  const shapes = LF.layerGroup().addTo(map);
  const draftLayer = LF.layerGroup().addTo(map);
  const cornerLayer = LF.layerGroup().addTo(map);
  const editLayer = LF.layerGroup().addTo(map);
  const cursor = LF.circleMarker([0, 0], { radius: 6, color: '#fff', weight: 2, fillColor: '#16201b', fillOpacity: 1, interactive: false, pane: 'markerPane' });
  const byId = new Map(); // id -> leaflet layer
  const find = (id) => st.features.find((f) => f.id === id);
  const nameOf = (f) => f.name || cap(t('sessUntitled', { kind: t(`kind_${f.kind}`), n: f.no }));
  const dirty = () => { st.unsaved = st.features.length > 0 || project.active; };
  const changed = dirty;
  const project = createProject({
    map, toast, isMobile, focusMap, queryParcels, fitOptions, rerender: () => render(),
    changed: () => { st.unsaved = true; },
    // With the project closed and no shapes left, there is nothing to lose on leaving.
    closed: () => { if (!st.features.length) st.unsaved = false; },
  });
  // The project area is drawn like a polygon, then handed to the project.
  const isPoly = () => st.tool === 'polygon' || st.tool === 'area';

  // ------------------------------------------------------------ drawing on the map

  const box = h('div', { class: 'measure-box draw-box', id: 'draw-box', hidden: true });
  map.getContainer().parentElement.append(box);
  let dblWasOn = true;

  function startTool(kind) {
    if (st.tool === kind) { endTool(); return; }
    endTool(); stopEdit(); stopOthers?.();
    st.tool = kind; st.draft = []; st.hover = null;
    dblWasOn = map.doubleClickZoom.enabled();
    map.doubleClickZoom.disable();
    map.getContainer().classList.add('drawing');
    map.on('click', onDrawClick).on('mousemove', onDrawMove).on('dblclick', finishDraft);
    document.addEventListener('keydown', onKey);
    if (isMobile()) focusMap?.();
    drawDraft();
    render();
  }

  function endTool() {
    if (!st.tool) return;
    map.off('click', onDrawClick).off('mousemove', onDrawMove).off('dblclick', finishDraft);
    if (dblWasOn) map.doubleClickZoom.enable();
    map.getContainer().classList.remove('drawing');
    document.removeEventListener('keydown', onKey);
    st.tool = null; st.draft = []; st.hover = null;
    draftLayer.clearLayers();
    cornerLayer.clearLayers();
    box.hidden = true;
    render();
  }

  function onKey(e) {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.key === 'Escape') { e.preventDefault(); endTool(); }
    else if (e.key === 'Enter' && st.draft.length) { e.preventDefault(); finishDraft(); }
    else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); undoPoint(); }
  }

  function onDrawMove(e) { st.hover = e.latlng; if (st.draft.length) drawLive(); }

  // The first corner closes a polygon on its own click; a click just beside it lands on the map,
  // and is taken as closing too rather than as a new corner on top of the first.
  function onDrawClick(e) {
    if (isPoly() && st.draft.length >= 3 && e.containerPoint) {
      const first = map.latLngToContainerPoint([st.draft[0][1], st.draft[0][0]]);
      if (first.distanceTo(e.containerPoint) <= CLOSE_PX) { finishDraft(); return; }
    }
    addDraftPoint(e.latlng);
  }

  function addDraftPoint(ll) {
    const c = [+ll.lng.toFixed(7), +ll.lat.toFixed(7)];
    if (st.tool === 'point') { add('point', { type: 'Point', coordinates: c }); endTool(); return; }
    if (st.tool === 'circle' && st.draft.length) {
      const r = geodesicDistance(st.draft[0][1], st.draft[0][0], c[1], c[0]);
      // Too large a circle keeps the centre, so a second click nearer in finishes it.
      if (r > MAX_RADIUS) { toast(t('sessRadiusRange', { max: fmtLength(MAX_RADIUS) })); return; }
      if (r > 0) add('circle', { type: 'Point', coordinates: st.draft[0] }, { radius: +r.toFixed(2) });
      endTool();
      return;
    }
    st.draft.push(c);
    drawDraft();
  }

  function undoPoint() { st.draft.pop(); drawDraft(); }

  // A double-click also fires two clicks; drop the repeated points it adds, and a
  // last corner put on top of the first, which the closing ring repeats anyway.
  function cleanDraft() {
    const px = (c) => map.latLngToContainerPoint([c[1], c[0]]);
    const pts = st.draft.filter((c, i, a) => !i || px(c).distanceTo(px(a[i - 1])) > 4);
    if (isPoly()) while (pts.length > 3 && px(pts.at(-1)).distanceTo(px(pts[0])) <= 4) pts.pop();
    return pts;
  }

  function finishDraft() {
    const pts = cleanDraft();
    if (st.tool === 'line' && pts.length >= 2) add('line', { type: 'LineString', coordinates: pts });
    else if (st.tool === 'polygon' && pts.length >= 3) add('polygon', { type: 'Polygon', coordinates: [[...pts, pts[0]]] });
    else if (st.tool === 'area' && pts.length >= 3) {
      // Outside the limits the draft stays, so it can be corrected or cancelled.
      if (!project.setArea([...pts, pts[0]])) return;
    } else return;
    endTool();
  }

  const draftColour = () => (st.tool === 'area' ? AREA_COLOUR : COLOURS[st.features.length % COLOURS.length]);

  /** The corners, redrawn only when one is added or taken away, so a click never lands on a marker being replaced. */
  function drawCorners() {
    cornerLayer.clearLayers();
    const colour = draftColour();
    // Only the first corner of a polygon takes clicks (to close it); the rest let
    // clicks and double-clicks through to the map.
    st.draft.forEach(([lon, lat], i) => {
      const closer = i === 0 && isPoly();
      const m = LF.circleMarker([lat, lon], { radius: i === 0 ? 7 : 5, color: colour, weight: 2, fillColor: '#fff', fillOpacity: 1, interactive: closer, bubblingMouseEvents: false, renderer: cornerRenderer });
      if (closer) m.on('click', () => (st.draft.length >= 3 ? finishDraft() : null));
      m.addTo(cornerLayer);
    });
  }

  function drawDraft() {
    drawCorners();
    drawLive();
  }

  /** The shape so far, out to the mouse, and its length, area or radius. */
  function drawLive() {
    draftLayer.clearLayers();
    const colour = draftColour();
    const ll = st.draft.map(([lon, lat]) => [lat, lon]);
    const live = st.hover && ll.length ? [...ll, st.hover] : ll;
    const style = { color: colour, weight: 3, dashArray: '6 6', interactive: false, renderer };
    let text = '';
    if (st.tool === 'circle' && ll.length) {
      // Ellipsoid distance and ring, as for the finished circle and its export.
      const r = st.hover ? geodesicDistance(ll[0][0], ll[0][1], st.hover.lat, st.hover.lng) : 0;
      if (r > 0) LF.polygon(ringLatLngs(st.draft[0], r), { ...style, fillOpacity: 0.1 }).addTo(draftLayer);
      text = `${t('sessRadius')}: ${fmtLength(r)}`;
    } else if (isPoly() && live.length >= 3) {
      LF.polygon(live, { ...style, fillOpacity: 0.1 }).addTo(draftLayer);
      text = `${t('sessArea')}: ${fmtArea(polygonArea([live.map((p) => [LF.latLng(p).lng, LF.latLng(p).lat])]))}`;
    } else if (live.length >= 2) {
      LF.polyline(live, style).addTo(draftLayer);
      let d = 0;
      for (let i = 1; i < live.length; i++) d += LF.latLng(live[i - 1]).distanceTo(live[i]);
      text = `${t('sessLength')}: ${fmtLength(d)}`;
    }
    fill(box,
      h('p', { class: 'measure-hint' }, t(`drawHint_${st.tool}`)),
      h('p', { class: 'measure-result', 'aria-live': 'polite' }, text),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn small', onclick: () => addDraftPoint(map.getCenter()) }, t('sessAddCentre')),
        st.tool === 'line' || isPoly() ? h('button', { type: 'button', class: 'btn small', disabled: !st.draft.length || null, onclick: undoPoint }, t('undo')) : null,
        h('button', { type: 'button', class: 'btn small', onclick: endTool }, t('cancel')),
        st.tool === 'line' || isPoly() ? h('button', { type: 'button', class: 'btn small primary', id: 'draw-finish', disabled: st.draft.length < (st.tool === 'line' ? 2 : 3) || null, onclick: finishDraft }, t('finish')) : null));
    box.hidden = !st.tool;
  }

  // ------------------------------------------------------------ features on the map

  const pin = (colour) => LF.divIcon({
    className: 'sess-pin', iconSize: [24, 32], iconAnchor: [12, 31], tooltipAnchor: [10, -18],
    html: `<svg viewBox="0 0 24 32" aria-hidden="true"><path d="M12 31s10-11.3 10-19a10 10 0 0 0-20 0c0 7.7 10 19 10 19z" fill="${colour}" stroke="#fff" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="#fff"/></svg>`,
  });

  const ringLatLngs = ([lon, lat], r) => circleRing(lon, lat, r).slice(0, -1).map(([x, y]) => [y, x]);

  function shapeFor(f) {
    const sel = f.id === st.selected;
    const style = { color: f.color, weight: sel ? 5 : 3, opacity: 1, fillColor: f.color, fillOpacity: f.kind === 'line' ? 0 : sel ? 0.28 : 0.16, renderer, bubblingMouseEvents: false };
    const [lon, lat] = f.geometry.type === 'Point' ? f.geometry.coordinates : [0, 0];
    let L;
    if (f.kind === 'point') L = LF.marker([lat, lon], { icon: pin(f.color), title: nameOf(f), alt: nameOf(f), bubblingMouseEvents: false, zIndexOffset: sel ? 500 : 0 });
    else if (f.kind === 'circle') L = LF.polygon(ringLatLngs([lon, lat], f.radius), style);
    else L = LF.geoJSON(f.geometry, { ...style, style: () => style });
    L.on('click', (e) => {
      LF.DomEvent.stop(e);
      if (st.tool) onDrawClick(e);
      else if (forwardClick?.(e.latlng)) return;
      else select(f.id, { show: true });
    });
    // As text: a name from an imported file is not markup.
    if (f.name) L.bindTooltip(h('span', null, f.name), { permanent: f.kind === 'point', direction: 'right', className: 'sess-label', offset: f.kind === 'point' ? [0, 0] : [10, 0] });
    return L;
  }

  function drawShapes() {
    shapes.clearLayers();
    byId.clear();
    for (const f of st.features) {
      if (!f.visible) continue;
      const L = shapeFor(f);
      byId.set(f.id, L);
      shapes.addLayer(L);
    }
  }

  function refresh(f) {
    const old = byId.get(f.id);
    if (old) shapes.removeLayer(old);
    if (!f.visible) { byId.delete(f.id); return; }
    const L = shapeFor(f);
    byId.set(f.id, L);
    shapes.addLayer(L);
  }

  // ------------------------------------------------------------ editing shapes

  function partRefs(g) {
    if (g.type === 'LineString') return [{ arr: g.coordinates, closed: false }];
    if (g.type === 'MultiLineString') return g.coordinates.map((arr) => ({ arr, closed: false }));
    if (g.type === 'Polygon') return g.coordinates.map((arr) => ({ arr, closed: true }));
    if (g.type === 'MultiPolygon') return g.coordinates.flat().map((arr) => ({ arr, closed: true }));
    return [];
  }

  const handleIcon = (cls) => LF.divIcon({ className: `sess-handle ${cls}`, iconSize: cls === 'mid' ? [10, 10] : [14, 14] });

  function geometryMoved(f) {
    st.profiles.delete(f.id);
    changed();
    refresh(f);
  }

  function startEdit(id) {
    const f = find(id);
    stopEdit();
    endTool();
    st.editing = id;
    editLayer.clearLayers();
    const handle = (ll, cls, on) => {
      const m = LF.marker(ll, { icon: handleIcon(cls), draggable: true, keyboard: false, bubblingMouseEvents: false, zIndexOffset: 1000 });
      for (const [ev, fn] of Object.entries(on)) m.on(ev, fn);
      return m.addTo(editLayer);
    };
    if (f.kind === 'point' || f.kind === 'circle') {
      const c = f.geometry.coordinates;
      handle([c[1], c[0]], 'vertex', {
        drag: (e) => { f.geometry.coordinates = [+e.latlng.lng.toFixed(7), +e.latlng.lat.toFixed(7)]; geometryMoved(f); },
        dragend: () => startEdit(id),
      });
      if (f.kind === 'circle') {
        const [elon, elat] = circleRing(c[0], c[1], f.radius, 4)[1];
        handle([elat, elon], 'radius', {
          drag: (e) => { f.radius = +Math.min(MAX_RADIUS, geodesicDistance(c[1], c[0], e.latlng.lat, e.latlng.lng)).toFixed(2); geometryMoved(f); },
          dragend: () => { startEdit(id); render(); },
        });
      }
    } else {
      for (const part of partRefs(f.geometry)) {
        const n = part.closed ? part.arr.length - 1 : part.arr.length;
        const set = (i, ll) => {
          part.arr[i] = [+ll.lng.toFixed(7), +ll.lat.toFixed(7)];
          if (part.closed && i === 0) part.arr[part.arr.length - 1] = part.arr[0];
        };
        for (let i = 0; i < n; i++) {
          handle([part.arr[i][1], part.arr[i][0]], 'vertex', {
            drag: (e) => { set(i, e.latlng); geometryMoved(f); },
            dragend: () => { startEdit(id); render(); },
            contextmenu: (e) => {
              LF.DomEvent.stop(e);
              if (n <= (part.closed ? 3 : 2)) return;
              part.arr.splice(i, 1);
              if (part.closed && i === 0) part.arr[part.arr.length - 1] = part.arr[0];
              geometryMoved(f); startEdit(id); render();
            },
          });
        }
        for (let i = 0; i < (part.closed ? n : n - 1); i++) {
          const a = part.arr[i], b = part.arr[i + 1];
          let at = null;
          handle([(a[1] + b[1]) / 2, (a[0] + b[0]) / 2], 'mid', {
            dragstart: (e) => { at = i + 1; part.arr.splice(at, 0, [e.target.getLatLng().lng, e.target.getLatLng().lat]); },
            drag: (e) => { set(at, e.latlng); geometryMoved(f); },
            dragend: () => { startEdit(id); render(); },
          });
        }
      }
    }
  }

  function stopEdit() {
    if (!st.editing) return;
    st.editing = null;
    editLayer.clearLayers();
  }

  // ------------------------------------------------------------ adding, selecting, removing

  function add(kind, geometry, opts = {}, { select: sel = true, quiet = false } = {}) {
    const f = makeFeature(kind, geometry, opts, st.features.length);
    f.no = st.seq[kind] = (st.seq[kind] || 0) + 1;
    st.features.push(f);
    st.undo = null;
    changed();
    refresh(f);
    if (sel) select(f.id, { show: true });
    else if (!quiet) render();
    return f;
  }

  function select(id, { show = false, zoom = false } = {}) {
    if (st.editing && st.editing !== id) stopEdit();
    const prev = st.selected;
    st.selected = id;
    for (const fid of [prev, id]) { const f = fid && find(fid); if (f) refresh(f); }
    if (zoom && id) zoomTo(find(id));
    if (show) showTab?.();
    render();
  }

  function zoomTo(f) {
    if (f.kind === 'point') map.setView([f.geometry.coordinates[1], f.geometry.coordinates[0]], Math.max(map.getZoom(), 17));
    else map.fitBounds(bounds(f), { padding: [40, 40], maxZoom: 19 });
    if (isMobile()) focusMap?.();
  }

  function remove(id) {
    const i = st.features.findIndex((f) => f.id === id);
    if (i < 0) return;
    if (st.editing === id) stopEdit();
    const [f] = st.features.splice(i, 1);
    const L = byId.get(f.id);
    if (L) shapes.removeLayer(L);
    byId.delete(f.id);
    st.profiles.delete(id);
    if (st.selected === id) { st.selected = null; map.removeLayer(cursor); }
    st.undo = { f, index: i };
    dirty();
    render();
  }

  function undoDelete() {
    if (!st.undo) return;
    const { f, index } = st.undo;
    st.undo = null;
    st.features.splice(Math.min(index, st.features.length), 0, f);
    changed();
    refresh(f);
    select(f.id);
  }

  // Everything on My map goes, the project with it.
  function clearAll() {
    if (!st.features.length && !project.active) return;
    const n = st.features.length;
    if (!window.confirm(t(!project.active ? 'sessClearConfirm' : n ? 'sessClearConfirmProj' : 'sessClearProjOnly', { n }))) return;
    stopEdit();
    st.features = []; st.selected = null; st.undo = null; st.profiles.clear();
    map.removeLayer(cursor);
    drawShapes();
    if (project.active) project.clear();
    dirty();
    render();
  }

  // ------------------------------------------------------------ import and export

  async function importFiles(files) {
    // One message for all the files, so the first file's result is not covered by the next.
    const lines = [];
    const added = [];
    for (const file of files) {
      try {
        const { rows, skipped } = await readFile(file.name, await file.arrayBuffer(), (s) => new DOMParser().parseFromString(s, 'application/xml'));
        const got = rows.map(([kind, geometry, name, notes, extra]) => add(kind, geometry, { name, notes, source: 'import', ...extra }, { select: false, quiet: true }));
        added.push(...got);
        lines.push([t('sessImported', { n: fmtNum(got.length, 0), file: file.name }), skipped ? t('sessImportSkipped', { n: fmtNum(skipped, 0) }) : ''].filter(Boolean).join(' '));
      } catch (e) {
        const msg = t(`sessImportErr_${e instanceof ImportError ? e.message : 'badFile'}`);
        lines.push(files.length > 1 ? `${file.name}: ${msg}` : msg);
      }
    }
    if (lines.length) toast(lines.join('\n'), 3200 + 1600 * (lines.length - 1));
    if (added.length) map.fitBounds(LF.latLngBounds(added.flatMap(bounds)), { padding: [40, 40], maxZoom: 18 });
    render();
  }

  const FORMATS = [
    ['KML', 'kml', 'application/vnd.google-earth.kml+xml', toSessionKML],
    ['GeoJSON', 'geojson', 'application/geo+json', toSessionGeoJSON],
    ['GPX', 'gpx', 'application/gpx+xml', toGPX],
    ['DXF (Lo)', 'dxf', 'application/dxf', toSessionDXF],
    ['CSV', 'csv', 'text/csv', toSessionCSV],
  ];

  function exportAs([label, ext, type, write]) {
    const stamp = new Date().toISOString().slice(0, 10);
    // Untitled features go out under the name the list shows, so their rows can be told apart.
    let list = st.features.filter((f) => f.visible).map((f) => (f.name ? f : { ...f, name: nameOf(f) }));
    if (project.active) {
      // A project exports only what lies inside its area: shapes are cut at the boundary.
      list = list.map((f) => clipFeature(f, project.clip)).filter(Boolean);
      toast(t('projExported', { n: fmtNum(list.length, 0), fmt: label }));
      download(`bheka-project-${stamp}.${ext}`, write(list, project.extra()), type);
      st.unsaved = false;
      return;
    }
    if (!list.length) return;
    if ((ext === 'dxf' || ext === 'csv') && sessionZone(list).mixed) toast(t('sessMixedZones', { lo: sessionZone(list).lo }));
    else toast(t('sessExported', { n: fmtNum(list.length, 0), fmt: label }));
    download(`bheka-my-map-${stamp}.${ext}`, write(list), type);
    st.unsaved = false;
  }

  function projectSection() {
    const sel = st.selected && find(st.selected);
    const shape = sel && (sel.kind === 'polygon' || sel.kind === 'circle') ? sel : null;
    return project.section({
      selectedShape: shape,
      drawArea: () => startTool('area'),
      useSelected: () => { if (shape) project.setArea(outerRing(exportGeometry(shape))); },
    });
  }

  // ------------------------------------------------------------ elevation

  // Open-Meteo first; when it does not answer, the SRTM terrain tiles that contours use.
  async function fetchElevation(pts) {
    try {
      const r = await fetch(elevationURL(pts), { credentials: 'omit', signal: withTimeout(new AbortController().signal, 10000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      if (!Array.isArray(j.elevation) || j.elevation.length !== pts.length) throw new Error('bad response');
      return { elev: j.elevation.map(Number), source: 'dem' };
    } catch {
      return { elev: await project.heightsAt(pts), source: 'srtm' };
    }
  }

  async function loadElevation(f) {
    const P = { status: 'loading' };
    st.profiles.set(f.id, P);
    render();
    try {
      if (f.kind === 'line') {
        const longest = partsOf(f).reduce((a, b) => (b.length > a.length ? b : a));
        P.samples = samplesAlong(longest);
      } else {
        const [lon, lat] = f.geometry.coordinates;
        P.samples = [{ lon, lat, d: 0 }];
      }
      Object.assign(P, await fetchElevation(P.samples));
      P.stats = profileStats(P.elev);
      P.status = 'ready';
    } catch {
      P.status = 'error';
    }
    if (st.profiles.get(f.id) === P) render();
  }

  function profileChart(f, P) {
    const W = 320, H = 150, L = 44, R = 8, T = 10, B = 24;
    const { samples, elev, stats } = P;
    const total = samples.at(-1).d;
    const span = Math.max(10, stats.max - stats.min);
    const step = niceStep(span / 3);
    const lo = Math.floor(stats.min / step) * step, hi = Math.ceil(stats.max / step) * step || lo + step;
    const x = (d) => L + ((W - L - R) * d) / (total || 1);
    const y = (z) => T + ((H - T - B) * (hi - z)) / (hi - lo || 1);
    const km = total >= 2000;
    const dStep = niceStep((km ? total / 1000 : total) / 4) * (km ? 1000 : 1);
    const NS = 'http://www.w3.org/2000/svg';
    const el = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; return e; };
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'profile', role: 'img',
      'aria-label': t('profAria', { len: fmtLength(total), start: `${fmtNum(stats.start, 0)} m`, end: `${fmtNum(stats.end, 0)} m`, min: `${fmtNum(stats.min, 0)} m`, max: `${fmtNum(stats.max, 0)} m` }) });
    for (let z = lo; z <= hi + 1e-9; z += step) {
      svg.append(el('line', { x1: L, x2: W - R, y1: y(z), y2: y(z), class: 'grid' }));
      svg.append(el('text', { x: L - 6, y: y(z) + 4, class: 'tick', 'text-anchor': 'end' }, `${fmtNum(z, 0)} m`));
    }
    for (let d = 0; d <= total + 1e-9; d += dStep) {
      svg.append(el('text', { x: x(d), y: H - 6, class: 'tick', 'text-anchor': d === 0 ? 'start' : 'middle' }, km ? `${fmtNum(d / 1000, d % 1000 ? 1 : 0)} km` : `${fmtNum(d, 0)} m`));
    }
    const pts = samples.map((s, i) => `${x(s.d).toFixed(1)},${y(elev[i]).toFixed(1)}`);
    svg.append(el('path', { d: `M${x(0)},${y(lo)} L${pts.join(' L')} L${x(total)},${y(lo)} Z`, class: 'area', fill: f.color }));
    svg.append(el('path', { d: `M${pts.join(' L')}`, class: 'line', stroke: f.color }));
    const guide = el('line', { y1: T, y2: H - B, class: 'guide', visibility: 'hidden' });
    const dot = el('circle', { r: 4, class: 'dot', visibility: 'hidden', fill: f.color });
    const tip = el('text', { y: T + 10, class: 'tip', visibility: 'hidden' });
    svg.append(guide, dot, tip);
    const hit = el('rect', { x: L, y: T, width: W - L - R, height: H - T - B, class: 'hit' });
    const show = (ev) => {
      const box = svg.getBoundingClientRect();
      const d = Math.max(0, Math.min(total, (((ev.clientX - box.left) / box.width) * W - L) / (W - L - R) * total));
      let i = 0;
      while (i < samples.length - 1 && samples[i + 1].d <= d) i++;
      const s = samples[i];
      const px = x(s.d);
      for (const [n, v] of [['x1', px], ['x2', px]]) guide.setAttribute(n, v);
      dot.setAttribute('cx', px); dot.setAttribute('cy', y(elev[i]));
      tip.textContent = `${km ? `${fmtNum(s.d / 1000, 2)} km` : `${fmtNum(s.d, 0)} m`} · ${fmtNum(elev[i], 0)} m`;
      tip.setAttribute('x', px > W / 2 ? px - 6 : px + 6);
      tip.setAttribute('text-anchor', px > W / 2 ? 'end' : 'start');
      for (const e of [guide, dot, tip]) e.setAttribute('visibility', 'visible');
      cursor.setLatLng([s.lat, s.lon]).addTo(map);
    };
    const hide = () => { for (const e of [guide, dot, tip]) e.setAttribute('visibility', 'hidden'); map.removeLayer(cursor); };
    hit.addEventListener('pointermove', show);
    hit.addEventListener('pointerdown', show);
    hit.addEventListener('pointerleave', hide);
    svg.append(hit);
    return svg;
  }

  function niceStep(x) {
    const p = 10 ** Math.floor(Math.log10(x || 1));
    const m = x / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
  }

  function profileCSV(P) {
    const rows = [['distance_m', 'latitude', 'longitude', 'elevation_m'], ...P.samples.map((s, i) => [s.d.toFixed(1), s.lat.toFixed(6), s.lon.toFixed(6), P.elev[i]])];
    return rows.map((r) => r.join(',')).join('\r\n') + '\r\n';
  }

  // ------------------------------------------------------------ the My map pane

  function toolbar() {
    return h('div', { class: 'sess-tools', role: 'toolbar', 'aria-label': t('sessDrawTools') },
      TOOLS.map(([kind, key, glyph]) => h('button', { type: 'button', class: 'btn sess-tool', id: `draw-${kind}`, 'aria-pressed': String(st.tool === kind), onclick: () => startTool(kind) },
        h('span', { class: 'glyph', 'aria-hidden': 'true' }, glyph), t(key))));
  }

  function listRow(f) {
    const m = measure(f);
    return h('li', { class: `sess-item${f.id === st.selected ? ' sel' : ''}` },
      h('input', { type: 'checkbox', checked: f.visible || null, 'aria-label': `${t('sessShow')}: ${nameOf(f)}`, onchange: (e) => { f.visible = e.target.checked; refresh(f); } }),
      h('span', { class: `sess-sw ${f.kind}`, style: `--c:${f.color}`, 'aria-hidden': 'true' }),
      h('button', { type: 'button', class: 'link sess-name', 'aria-current': f.id === st.selected ? 'true' : null, onclick: () => select(f.id === st.selected ? null : f.id, { zoom: f.id !== st.selected }) }, nameOf(f)),
      h('span', { class: 'muted sess-sum' }, summary(f, m)));
  }

  function detail(f) {
    const m = measure(f);
    const P = st.profiles.get(f.id);
    const row = (k, v) => [h('dt', null, k), h('dd', null, v)];
    const facts = [];
    if (f.kind === 'point') {
      const utm = toUtm(m.lat, m.lon);
      facts.push(row(t('decimalDeg'), `${fmtNum(m.lat, 6)}; ${fmtNum(m.lon, 6)}`), row(t('dms'), `${fmtDms(m.lat, 'N', 'S')} ${fmtDms(m.lon, 'E', 'W')}`),
        row(t('loCoordsLabel'), `Lo${m.lo.lo} Y ${fmtNum(m.lo.y, 2)} · X ${fmtNum(m.lo.x, 2)}`), row(t('utm', { zone: utm.zone, hemi: utm.hemi }), `E ${fmtNum(utm.e, 1)} · N ${fmtNum(utm.n, 1)}`),
        row(t('sessElevation'), P?.status === 'ready' ? `${fmtNum(P.elev[0], 0)} m` : P?.status === 'loading' ? t('sessElevLoading') : P?.status === 'error' ? t('sessElevFailed')
          : h('button', { type: 'button', class: 'link', id: 'sess-elev', onclick: () => loadElevation(f) }, t('sessGetElevation'))));
    } else if (f.kind === 'line') {
      facts.push(row(t('sessLength'), fmtLength(m.length)), row(t('sessVertices'), fmtNum(m.vertices, 0)));
    } else if (f.kind === 'polygon') {
      facts.push(row(t('sessArea'), fmtArea(m.area)), row(t('sessAreaGrid'), fmtArea(m.gridArea)), row(t('sessPerimeter'), fmtLength(m.perimeter)), row(t('sessVertices'), fmtNum(m.vertices, 0)));
    } else {
      facts.push(row(t('sessCentre'), `${fmtNum(m.lat, 6)}; ${fmtNum(m.lon, 6)}`), row(t('sessArea'), fmtArea(m.area)), row(t('sessCircumference'), fmtLength(m.perimeter)));
    }
    const segs = f.kind === 'line' || f.kind === 'polygon' ? partsOf(f).slice(0, 1).flatMap((p) => segments(p)) : [];
    const editable = f.kind === 'point' || f.kind === 'circle' || m.vertices <= EDIT_MAX;
    return h('div', { class: 'sess-detail', id: 'sess-detail' },
      h('div', { class: 'field' }, h('label', { for: 'sess-name' }, t('sessName')),
        h('input', { id: 'sess-name', type: 'text', value: f.name, maxlength: '120', placeholder: nameOf(f), oninput: (e) => { f.name = e.target.value; changed(); }, onchange: () => { refresh(f); render(); } })),
      h('div', { class: 'field' }, h('label', { for: 'sess-notes' }, t('sessNotes')),
        h('textarea', { id: 'sess-notes', rows: '2', maxlength: '2000', oninput: (e) => { f.notes = e.target.value; changed(); } }, f.notes)),
      h('fieldset', { class: 'sess-colours' }, h('legend', null, t('sessColour')),
        COLOURS.map((c, i) => h('label', { class: 'sess-colour', style: `--c:${c}` },
          h('input', { type: 'radio', name: 'sess-colour', value: c, checked: f.color === c || null, 'aria-label': `${t('sessColour')} ${i + 1}`, onchange: () => { f.color = c; changed(); refresh(f); render(); } })))),
      f.kind === 'circle' ? h('div', { class: 'field' }, h('label', { for: 'sess-radius' }, t('sessRadius')),
        h('input', { id: 'sess-radius', type: 'number', min: '0.1', max: String(MAX_RADIUS), step: '0.1', value: String(f.radius), onchange: (e) => {
          const r = Number(e.target.value);
          if (!(r > 0 && r <= MAX_RADIUS)) { toast(t('sessRadiusRange', { max: fmtLength(MAX_RADIUS) })); e.target.value = String(f.radius); return; }
          f.radius = r; geometryMoved(f); if (st.editing) startEdit(f.id); render();
        } })) : null,
      h('dl', { class: 'facts' }, facts),
      segs.length ? h('details', { class: 'sess-segs' }, h('summary', null, `${t('sessSegments')} (${fmtNum(segs.length, 0)})`),
        h('div', { class: 'inner' }, h('table', { class: 'data' },
          h('thead', null, h('tr', null, h('th', null, t('sessSegment')), h('th', null, t('sessLength')), h('th', null, t('sessBearing')))),
          h('tbody', null, segs.slice(0, 300).map((s) => h('tr', null, h('td', null, `${s.from}–${s.to}`), h('td', { class: 'mono' }, fmtLength(s.length)), h('td', { class: 'mono' }, `${fmtNum(s.bearing, 2)}°`))))))) : null,
      f.kind === 'line' ? h('div', { class: 'sess-profile' },
        h('h4', null, t('sessProfile')),
        !P ? h('button', { type: 'button', class: 'btn small', id: 'sess-profile-btn', onclick: () => loadElevation(f) }, t('sessGetProfile'))
          : P.status === 'loading' ? h('p', { class: 'skeleton', role: 'status' }, t('sessElevLoading'))
            : P.status === 'error' ? [h('p', { class: 'note' }, t('sessElevFailed')), h('button', { type: 'button', class: 'btn small', onclick: () => loadElevation(f) }, t('retry'))]
              : [profileChart(f, P),
                h('dl', { class: 'facts compact' }, row(t('profLowest'), `${fmtNum(P.stats.min, 0)} m`), row(t('profHighest'), `${fmtNum(P.stats.max, 0)} m`),
                  row(t('profClimb'), `${fmtNum(P.stats.gain, 0)} m`), row(t('profDescent'), `${fmtNum(P.stats.loss, 0)} m`)),
                h('button', { type: 'button', class: 'btn small', onclick: () => download(`bheka-profile-${new Date().toISOString().slice(0, 10)}.csv`, profileCSV(P), 'text/csv') }, t('profDownload'))]) : null,
      P?.source === 'srtm' ? h('p', { class: 'note warn', id: 'sess-elev-fallback' }, t('sessElevFallback')) : null,
      f.kind === 'line' || f.kind === 'point' ? h('p', { class: 'note' }, t('sessElevNote'), ' ', h('a', { href: 'https://open-meteo.com/en/docs/elevation-api', target: '_blank', rel: 'noopener' }, 'Open-Meteo'), ' (CC BY 4.0). ', t('sessElevTwo')) : null,
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn small', onclick: () => zoomTo(f) }, t('sessZoom')),
        editable ? h('button', { type: 'button', class: 'btn small', id: 'sess-edit', 'aria-pressed': String(st.editing === f.id), onclick: () => { if (st.editing === f.id) stopEdit(); else startEdit(f.id); render(); } }, t('sessEdit')) : null,
        h('button', { type: 'button', class: 'btn small', onclick: () => remove(f.id) }, t('sessDelete'))),
      st.editing === f.id ? h('p', { class: 'note' }, t('sessEditHint')) : !editable ? h('p', { class: 'note' }, t('sessEditTooBig')) : null);
  }

  function render() {
    const tot = totals(st.features);
    const sel = st.selected && find(st.selected);
    const file = h('input', { type: 'file', id: 'sess-file', class: 'sr-only', multiple: true, accept: '.kml,.kmz,.geojson,.json,.gpx,.csv,.txt', onchange: (e) => { importFiles([...e.target.files]); e.target.value = ''; } });
    fill(pane,
      h('h2', { class: 'pane-title' }, t('sessTitle')),
      h('p', { class: 'note' }, t('sessIntro')),
      // An open project leads; otherwise the drawing tools come first and the project offer waits below.
      project.active ? projectSection() : null,
      h('h3', { class: 'section-title' }, t('sessShapes')),
      toolbar(),
      h('div', { class: 'actions' },
        h('label', { class: 'btn small', for: 'sess-file' }, t('sessImport')), file,
        st.features.length || project.active ? h('button', { type: 'button', class: 'btn small', id: 'sess-clear', onclick: clearAll }, t('sessClear')) : null),
      h('p', { class: 'note' }, t('sessImportHint')),
      st.undo ? h('p', { class: 'note sess-undo', role: 'status' }, t('sessDeleted', { name: nameOf(st.undo.f) }), ' ',
        h('button', { type: 'button', class: 'link', id: 'sess-undo', onclick: undoDelete }, t('undo'))) : null,
      st.features.length
        ? [h('ul', { class: 'list-plain sess-list', id: 'sess-list' }, st.features.map(listRow)),
          h('p', { class: 'note', id: 'sess-totals' }, [t('sessTotals', { n: fmtNum(tot.count, 0) }), tot.length ? t('sessTotalLength', { v: fmtLength(tot.length) }) : null, tot.area ? t('sessTotalArea', { v: fmtArea(tot.area) }) : null].filter(Boolean).join(' · '))]
        : h('p', { class: 'note sess-empty' }, t('sessEmpty')),
      sel ? detail(sel) : null,
      project.active ? null : projectSection(),
      st.features.length || project.active ? h('div', { class: 'sess-export', id: 'sess-export' },
        h('h3', { class: 'section-title' }, t(project.active ? 'projExport' : 'sessExport')),
        h('div', { class: 'actions' }, FORMATS.map((fmt) => h('button', { type: 'button', class: 'btn small', 'data-format': fmt[1], onclick: () => exportAs(fmt) }, fmt[0]))),
        h('p', { class: 'note' }, project.active
          ? t('projExportNote', { lo: loZone((project.state.info.bbox[0] + project.state.info.bbox[2]) / 2) })
          : t('sessExportNote', { lo: sessionZone(st.features).lo }))) : null);
  }

  window.addEventListener('beforeunload', (e) => {
    if (!st.unsaved) return;
    e.preventDefault();
    e.returnValue = '';
  });

  return {
    render,
    get drawing() { return !!st.tool || !!st.editing; },
    get unsaved() { return st.unsaved; },
    cancelDraw: () => { endTool(); stopEdit(); },
    /** Copy a parcel's boundary onto My map. */
    addParcel(p) {
      const f = add('polygon', ringsToGeoJSON(p.rings), { name: p.title, notes: p.attributes.ID ? `SG ${p.attributes.ID}` : '', source: 'parcel' }, { select: false });
      toast(t('sessAdded'));
      return f;
    },
    /** Start a project with a parcel's boundary as the area. */
    projectFromParcel(p) {
      const ring = p.rings.length ? outerRing(ringsToGeoJSON(p.rings)) : null;
      if (!ring) return false;
      if (st.tool) endTool();
      // The tab first, so the area is fitted above the sheet it opens.
      showTab?.();
      return project.setArea(ring);
    },
    addPoint(lat, lon, name = '') { return add('point', { type: 'Point', coordinates: [+lon.toFixed(7), +lat.toFixed(7)] }, { name }); },
    /** Keep a measurement: a path, or a polygon when it was closed. */
    addMeasured(latlngs, closed) {
      const c = latlngs.map((p) => [+p.lng.toFixed(7), +p.lat.toFixed(7)]);
      if (closed && c.length >= 3) return add('polygon', { type: 'Polygon', coordinates: [[...c, c[0]]] }, { source: 'measure' });
      if (c.length >= 2) return add('line', { type: 'LineString', coordinates: c }, { source: 'measure' });
      return null;
    },
    select,
    startTool,
    importFiles,
    project,
    state: st,
  };
}
