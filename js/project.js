// Project area on My map: a demarcated boundary with contours from terrain
// tiles, the cadastral parcels inside it, and a heights grid. Kept in memory
// for the visit, like the rest of My map. The heavy work runs in the browser:
// GitHub only serves the site's files.

import { h, download } from './dom.js';
import { t } from './i18n.js';
import { fmtNum, fmtArea, fmtLength, loZone } from './geo.js';
import {
  INTERVALS, INDEX_EVERY, MAX_PARCELS, TERRAIN, checkArea, makeClipper, choosePlan, decodeTerrarium, mosaic, buildContours,
  heightPoints, heightStats, heightsCSV, pixelMetres, ContourError, clipPolygonGeometry, pointPlan,
} from './project-data.js';
import { CONTOUR_COLOUR, PARCEL_COLOUR } from './session-data.js';

const LF = window.L;
const SOURCE = `${TERRAIN.source} via Terrain Tiles`;

export function createProject({ map, toast, changed, closed, rerender, queryParcels, isMobile, focusMap, fitOptions }) {
  const st = {
    ring: null, info: null, clip: null,
    interval: 5, grid: null, contours: null, cStatus: null, cError: null, progress: null, showContours: true,
    parcels: null, pStatus: null, truncated: false, partial: false, showParcels: true,
    heights: null,
    // The no-project intro is folded away until wanted; after a project is closed it stays open for the next.
    introOpen: false,
  };
  const tiles = new Map(); // "z/x/y" -> Float32Array, kept for the visit so other intervals reuse them

  map.createPane('projectPane').style.zIndex = 452;
  const renderer = LF.canvas({ pane: 'projectPane', padding: 0.5 });
  const layer = LF.layerGroup().addTo(map);
  const contourLayer = LF.layerGroup().addTo(map);
  const parcelLayer = LF.layerGroup().addTo(map);
  const ll = (r) => r.map(([x, y]) => [y, x]);

  function drawArea() {
    layer.clearLayers();
    if (!st.ring) return;
    // Dim everything outside the area so the demarcation reads at a glance.
    const world = [[-89, -179.9], [-89, 179.9], [89, 179.9], [89, -179.9]];
    LF.polygon([world, ll(st.ring)], { renderer, interactive: false, stroke: false, fillColor: '#16201b', fillOpacity: 0.28 }).addTo(layer);
    LF.polygon(ll(st.ring), { renderer, interactive: false, color: '#16201b', weight: 3, dashArray: '10 6', fill: false }).addTo(layer);
  }

  function drawContours() {
    contourLayer.clearLayers();
    if (!st.contours || !st.showContours) return;
    const minor = st.contours.lines.filter((l) => !l.index).map((l) => ll(l.coords));
    const major = st.contours.lines.filter((l) => l.index).map((l) => ll(l.coords));
    if (minor.length) LF.polyline(minor, { renderer, interactive: false, color: CONTOUR_COLOUR, weight: 1, opacity: 0.75 }).addTo(contourLayer);
    if (major.length) LF.polyline(major, { renderer, interactive: false, color: CONTOUR_COLOUR, weight: 2.2, opacity: 0.95 }).addTo(contourLayer);
  }

  function drawParcels() {
    parcelLayer.clearLayers();
    if (!st.parcels || !st.showParcels) return;
    for (const p of st.parcels) {
      LF.geoJSON(p.geometry, { renderer, interactive: false, style: () => ({ color: PARCEL_COLOUR, weight: 1.6, fill: false }) }).addTo(parcelLayer);
    }
  }

  /** Set the project area. Returns false, with a message, when it is outside the limits. */
  function setArea(ring, { zoom = true } = {}) {
    const info = checkArea(ring);
    if (!info.ok) {
      toast(t(`projErr_${info.reason}`, { area: fmtArea(info.area), span: fmtLength(info.span) }));
      return false;
    }
    Object.assign(st, { ring, info, clip: makeClipper(ring), grid: null, contours: null, cStatus: null, cError: null, parcels: null, pStatus: null, truncated: false, heights: null });
    drawArea(); drawContours(); drawParcels();
    // The pane stays open on a phone, so the contour and parcel buttons are in reach.
    if (zoom) zoomTo({ focus: false });
    toast(t('projSet', { area: fmtArea(info.area) }));
    changed();
    rerender();
    return true;
  }

  function clear() {
    Object.assign(st, { ring: null, info: null, clip: null, grid: null, contours: null, cStatus: null, cError: null, parcels: null, pStatus: null, heights: null, introOpen: true });
    drawArea(); drawContours(); drawParcels();
    closed?.();
    rerender();
  }

  function zoomTo({ focus = true } = {}) {
    if (!st.ring) return;
    if (focus && isMobile()) focusMap?.();
    // Clear of the bottom sheet on a phone, where the area would otherwise sit under it.
    map.fitBounds(LF.latLngBounds(ll(st.ring)), fitOptions?.(18) || { padding: [30, 30], maxZoom: 18 });
  }

  // ------------------------------------------------------------ elevation tiles and contours

  let canvas = null;
  async function loadTile(z, x, y) {
    const key = `${z}/${x}/${y}`;
    if (tiles.has(key)) return tiles.get(key);
    const r = await fetch(TERRAIN.url(z, x, y), { credentials: 'omit' });
    if (r.status === 404) { tiles.set(key, null); return null; }
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    // No colour management or premultiplying: the colours are numbers.
    const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    canvas ||= document.createElement('canvas');
    canvas.width = TERRAIN.size; canvas.height = TERRAIN.size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, TERRAIN.size, TERRAIN.size);
    ctx.drawImage(bmp, 0, 0);
    bmp.close?.();
    const values = decodeTerrarium(ctx.getImageData(0, 0, TERRAIN.size, TERRAIN.size).data);
    tiles.set(key, values);
    return values;
  }

  /** Heights at points from the terrain tiles, for when the elevation service does not answer. */
  async function heightsAt(pts) {
    const plan = pointPlan(pts);
    const values = await Promise.all(plan.tiles.map((tl) => loadTile(plan.z, tl.x, tl.y)));
    const out = plan.cells.map((c) => values[c.tile]?.[c.i]);
    if (out.some((v) => !Number.isFinite(v))) throw new Error('no terrain');
    return out.map((v) => Math.round(v * 10) / 10);
  }

  async function loadGrid() {
    const plan = choosePlan(st.info.bbox);
    if (!plan) throw new ContourError('tooManyTiles');
    const got = new Map();
    let done = 0;
    st.progress = { done, total: plan.tiles.length };
    rerender();
    const queue = [...plan.tiles];
    const worker = async () => {
      while (queue.length) {
        const tl = queue.shift();
        const v = await loadTile(plan.z, tl.x, tl.y);
        if (v) got.set(`${tl.x}/${tl.y}`, v);
        st.progress = { done: ++done, total: plan.tiles.length };
        rerender();
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, plan.tiles.length) }, worker));
    if (!got.size) throw new ContourError('tiles');
    return mosaic(plan, got);
  }

  async function generate() {
    if (!st.ring || st.cStatus === 'loading') return;
    const ring = st.ring;
    st.cStatus = 'loading'; st.cError = null; st.progress = null;
    rerender();
    try {
      const grid = st.grid || (await loadGrid());
      if (st.ring !== ring) return; // the area changed meanwhile
      st.grid = grid;
      st.heights ||= heightPoints(grid, st.clip);
      const c = buildContours(grid, st.interval, st.clip);
      const stats = heightStats(st.heights.points);
      const midLat = (st.info.bbox[1] + st.info.bbox[3]) / 2;
      st.contours = { ...c, source: SOURCE, stats, z: grid.z, pixel: pixelMetres(midLat, grid.z) };
      st.cStatus = 'ready';
      st.showContours = true;
      changed();
    } catch (e) {
      st.cStatus = 'error';
      st.cError = e instanceof ContourError ? e.message : 'tiles';
      st.contours = null;
    }
    st.progress = null;
    drawContours();
    rerender();
  }

  async function loadParcels() {
    if (!st.ring || st.pStatus === 'loading') return;
    const ring = st.ring;
    st.pStatus = 'loading';
    rerender();
    try {
      const { parcels, truncated, partial = false } = await queryParcels(ring);
      if (st.ring !== ring) return;
      // Cut at the project boundary, like everything else that leaves the area.
      st.parcels = parcels.map((p) => {
        const r = clipPolygonGeometry(p.geometry, st.clip);
        const geometry = r.lines ? { type: 'MultiLineString', coordinates: r.lines }
          : r.polygons.length === 1 ? { type: 'Polygon', coordinates: r.polygons[0] } : { type: 'MultiPolygon', coordinates: r.polygons };
        return { ...p, geometry, empty: r.lines ? !r.lines.length : !r.polygons.length };
      }).filter((p) => !p.empty);
      st.truncated = truncated;
      st.partial = partial;
      st.pStatus = 'ready';
      st.showParcels = true;
      changed();
    } catch {
      st.pStatus = 'error';
    }
    drawParcels();
    rerender();
  }

  function downloadHeights() {
    if (!st.heights) return;
    download(`bheka-heights-${new Date().toISOString().slice(0, 10)}.csv`, heightsCSV(st.heights.points), 'text/csv');
  }

  // ------------------------------------------------------------ the pane section

  function section({ selectedShape, drawArea: startDraw, useSelected }) {
    const row = (k, v) => [h('dt', null, k), h('dd', null, v)];
    if (!st.ring) {
      return h('details', { class: 'proj proj-intro', id: 'project', open: st.introOpen || null, ontoggle: (e) => { st.introOpen = e.target.open; } },
        h('summary', { id: 'proj-title' }, h('strong', null, t('projTitle')), h('span', { class: 'note' }, ` · ${t('projTeaser')}`)),
        h('p', { class: 'note' }, t('projIntro')),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'btn small primary', id: 'project-draw', onclick: startDraw }, t('projDraw')),
          h('button', { type: 'button', class: 'btn small', id: 'project-use', disabled: !selectedShape || null, onclick: useSelected }, t('projUseSelected'))),
        h('p', { class: 'note' }, t('projFromCard')));
    }
    const c = st.contours;
    const P = st.progress;
    return h('section', { class: 'proj', id: 'project', 'aria-labelledby': 'proj-title' },
      h('h3', { class: 'section-title', id: 'proj-title' }, t('projTitle')),
      h('dl', { class: 'facts compact', id: 'proj-facts' },
        row(t('projArea'), fmtArea(st.info.area)), row(t('projSpan'), fmtLength(st.info.span)), row(t('projZone'), `Lo${loZone((st.info.bbox[0] + st.info.bbox[2]) / 2)}`)),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn small', onclick: () => zoomTo() }, t('projZoom')),
        h('button', { type: 'button', class: 'btn small', id: 'project-clear', onclick: clear }, t('projClear'))),
      h('p', { class: 'note' }, t('projClipNote')),

      h('h4', null, t('contTitle')),
      h('div', { class: 'proj-row' },
        h('label', { for: 'contour-interval' }, t('contInterval')),
        h('select', { id: 'contour-interval', onchange: (e) => { st.interval = Number(e.target.value); rerender(); } },
          INTERVALS.map((i) => h('option', { value: String(i), selected: i === st.interval || null }, `${i} m`))),
        h('button', { type: 'button', class: 'btn small primary', id: 'contour-run', disabled: st.cStatus === 'loading' || null, onclick: generate }, c ? t('contRerun') : t('contRun'))),
      h('p', { class: 'note', id: 'contour-status', role: 'status' },
        st.cStatus === 'loading' ? (P ? t('contLoading', { n: fmtNum(P.done, 0), total: fmtNum(P.total, 0) }) : t('contWorking'))
          : st.cStatus === 'error' ? t(`contErr_${st.cError}`)
            : c ? [t('contDone', { n: fmtNum(c.lines.length, 0), i: fmtNum(c.interval, 0), major: fmtNum(c.major, 0), min: fmtNum(c.stats?.min ?? 0, 0), max: fmtNum(c.stats?.max ?? 0, 0) }), ' ',
              t('contGrid', { px: fmtLength(c.pixel), z: c.z, src: c.source })] : null),
      c ? h('div', { class: 'proj-row' },
        h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'contour-show', checked: st.showContours || null, onchange: (e) => { st.showContours = e.target.checked; drawContours(); } }), t('contShow')),
        h('button', { type: 'button', class: 'btn small', id: 'project-heights', onclick: downloadHeights }, t('contHeights'))) : null,
      c && st.heights ? h('p', { class: 'note' }, t('contHeightsNote', { n: fmtNum(st.heights.points.length, 0), step: fmtLength(c.pixel * st.heights.step) })) : null,
      h('p', { class: 'note warn-note' }, t('contNote')),
      h('p', { class: 'note' }, t('contSource'), ' ', h('a', { href: 'https://registry.opendata.aws/terrain-tiles/', target: '_blank', rel: 'noopener' }, 'Terrain Tiles'), '.'),

      h('h4', null, t('parcTitle')),
      h('div', { class: 'proj-row' },
        h('button', { type: 'button', class: 'btn small', id: 'project-parcels', disabled: st.pStatus === 'loading' || null, onclick: loadParcels }, t('parcRun')),
        st.parcels?.length ? h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'parcel-show', checked: st.showParcels || null, onchange: (e) => { st.showParcels = e.target.checked; drawParcels(); } }), t('parcShow')) : null),
      h('p', { class: 'note', id: 'parcel-status', role: 'status' },
        st.pStatus === 'loading' ? t('parcLoading') : st.pStatus === 'error' ? t('parcFailed')
          : st.parcels ? [st.parcels.length === 1 ? t('parcDone1') : st.parcels.length ? t('parcDone', { n: fmtNum(st.parcels.length, 0) }) : t('parcNone'), st.truncated ? ` ${t('parcTruncated', { max: fmtNum(MAX_PARCELS, 0) })}` : '', st.partial ? ` ${t('parcPartial')}` : ''] : null));
  }

  return {
    get active() { return !!st.ring; },
    get clip() { return st.clip; },
    get ring() { return st.ring; },
    /** What a project adds to an export: the area, and the contours and parcels that are switched on. */
    extra() {
      if (!st.ring) return {};
      return { area: st.ring, contours: st.contours && st.showContours ? st.contours : null, parcels: st.parcels && st.showParcels ? st.parcels : [] };
    },
    setArea, clear, zoomTo, generate, loadParcels, section, heightsAt,
    INDEX_EVERY,
    state: st,
  };
}
