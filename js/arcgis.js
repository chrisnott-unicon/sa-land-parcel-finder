// Minimal ArcGIS REST client for the public CSG services.

import { CSG, REQUEST_TIMEOUT_MS, LYR, LAYER_GROUPS, CSG_DRAW_ORDER } from './config.js';

export class ServiceError extends Error {
  constructor(message, { status, offline } = {}) {
    super(message);
    this.status = status;
    this.offline = !!offline;
  }
}

/** GET for short requests, POST (a CORS "simple" request, so no preflight) for long ones. */
export async function arcgisRequest(url, params, { signal, retries = 1 } = {}) {
  const body = new URLSearchParams({ ...params, f: params.f || 'json' });
  const qs = body.toString();
  const useGet = qs.length < 1800;
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(new DOMException('timeout', 'TimeoutError')), REQUEST_TIMEOUT_MS);
    const onAbort = () => ctl.abort(signal.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const res = await fetch(useGet ? `${url}?${qs}` : url, {
        method: useGet ? 'GET' : 'POST',
        body: useGet ? undefined : body,
        signal: ctl.signal,
        credentials: 'omit',
      });
      if (!res.ok) throw new ServiceError(`HTTP ${res.status}`, { status: res.status });
      const json = await res.json();
      if (json.error) throw new ServiceError(json.error.message || 'Service error', { status: json.error.code });
      return json;
    } catch (err) {
      if (signal?.aborted) throw err;
      lastErr = err instanceof ServiceError ? err : new ServiceError(err.message || 'Network error', { offline: !navigator.onLine });
      // 4xx answers will not improve on retry.
      if (lastErr.status >= 400 && lastErr.status < 500) break;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
  throw lastErr;
}

export function queryLayer(layer, params, opts) {
  return arcgisRequest(`${CSG.mapServer}/${layer}/query`, {
    outFields: '*',
    returnGeometry: 'false',
    ...params,
  }, opts);
}

/** Features of a layer at a point (WGS84). */
export function queryAtPoint(layer, lat, lon, { geometry = true, opts } = {}) {
  return queryLayer(layer, {
    geometry: `${lon},${lat}`,
    geometryType: 'esriGeometryPoint',
    inSR: 4326,
    spatialRel: 'esriSpatialRelIntersects',
    returnGeometry: String(geometry),
    outSR: 4326,
    geometryPrecision: 8,
  }, opts);
}

/** Features of a layer touching a polygon given as ArcGIS rings in WGS84. */
export function queryByPolygon(layer, rings, params = {}, opts) {
  return queryLayer(layer, {
    geometry: JSON.stringify({ rings, spatialReference: { wkid: 4326 } }),
    geometryType: 'esriGeometryPolygon',
    inSR: 4326,
    spatialRel: 'esriSpatialRelIntersects',
    ...params,
  }, opts);
}

export function queryWhere(layer, where, { orderBy, count = 50, offset = 0, geometry = false, opts } = {}) {
  const p = { where, resultRecordCount: count, returnGeometry: String(geometry), outSR: 4326, geometryPrecision: 8 };
  if (orderBy) p.orderByFields = orderBy;
  if (offset) p.resultOffset = offset;
  return queryLayer(layer, p, opts);
}

export async function countWhere(layer, where, opts) {
  const json = await queryLayer(layer, { where, returnCountOnly: 'true' }, opts);
  return Number.isFinite(json.count) ? json.count : null;
}

/** Rough outlines, enough to place and frame search results. */
export function outlinesOf(layer, objectIds, opts) {
  return queryLayer(layer, {
    objectIds: objectIds.join(','), outFields: 'OBJECTID', returnGeometry: 'true', outSR: 4326,
    maxAllowableOffset: 0.0002, geometryPrecision: 5,
  }, opts);
}

export function extentOf(layer, where, opts) {
  return queryLayer(layer, { where, returnExtentOnly: 'true', outSR: 4326 }, opts);
}

export async function suggest(geocoder, text, opts) {
  const json = await arcgisRequest(`${geocoder.url}/suggest`, { text, maxSuggestions: 4 }, { ...opts, retries: 0 });
  return (json.suggestions || []).map((s) => ({ ...s, geocoder: geocoder.id }));
}

export async function findCandidate(geocoder, text, magicKey, opts) {
  const p = { SingleLine: text, outSR: 4326, maxLocations: 1, outFields: 'Match_addr,Addr_type' };
  if (magicKey) p.magicKey = magicKey;
  const json = await arcgisRequest(`${geocoder.url}/findAddressCandidates`, p, opts);
  return (json.candidates || [])[0] || null;
}

/** URL of a map image of the given layers for a Web Mercator box. */
// The service labels every part of a township, so one town can read "HOWICK" four times in a view, with
// labels free to overlap. Asked for as a dynamic layer, the township layer labels each name once, with a
// halo. Every other layer keeps the service's own symbols and labels.
// Township names stop at 1:8 000 (zoom 17 and closer): there the one label lands on a single erf and reads as that erf's name.
const TOWNSHIP_LABELS = [{
  labelExpression: '[TAG_VALUE]', labelPlacement: 'esriServerPolygonPlacementAlwaysHorizontal', useCodedValues: true,
  deconflictionStrategy: 'dynamic', removeDuplicates: 'all', removeDuplicatesDistance: 0, multiPart: 'labelLargest', minScale: 0, maxScale: 8000,
  symbol: { type: 'esriTS', color: [0, 0, 0, 255], haloColor: [255, 255, 255, 230], haloSize: 1,
    font: { family: 'Arial', size: 8, style: 'normal', weight: 'normal', decoration: 'none' } },
}];
const MIN_SCALE = new Map(LAYER_GROUPS.flatMap((g) => g.layers.map((l) => [l.id, l.minScale])));

/** The dynamicLayers value for these layer ids: service drawing order, the service's scale limits. */
export function csgDynamicLayers(layers) {
  const rank = (id) => { const i = CSG_DRAW_ORDER.indexOf(id); return i < 0 ? CSG_DRAW_ORDER.length : i; };
  return [...new Set(layers)].sort((a, b) => rank(a) - rank(b)).map((id) => ({
    id,
    source: { type: 'mapLayer', mapLayerId: id },
    ...(MIN_SCALE.get(id) ? { minScale: MIN_SCALE.get(id) } : {}),
    ...(id === LYR.TOWNSHIP ? { drawingInfo: { showLabels: true, labelingInfo: TOWNSHIP_LABELS } } : {}),
  }));
}

/** plain: the service's default drawing, the fallback if a dynamic layer request fails. */
export function exportImageUrl({ bbox, width, height, dpi, layers, plain = false }) {
  const p = new URLSearchParams({
    bbox: bbox.join(','),
    bboxSR: 3857,
    imageSR: 3857,
    size: `${width},${height}`,
    dpi: String(dpi),
    format: 'png32',
    transparent: 'true',
    f: 'image',
  });
  if (!plain && layers.includes(LYR.TOWNSHIP)) p.set('dynamicLayers', JSON.stringify(csgDynamicLayers(layers)));
  else p.set('layers', `show:${layers.join(',')}`);
  return `${CSG.mapServer}/export?${p}`;
}

export async function serviceHealth(opts) {
  const t0 = performance.now();
  await arcgisRequest(CSG.mapServer, {}, { ...opts, retries: 0 });
  return Math.round(performance.now() - t0);
}

/** Data currency and counts from the CSG's national metadata item. */
export async function nationalMetadata(opts) {
  const json = await arcgisRequest(`${CSG.portalItem}/${CSG.nationalMetadataItem}`, {}, { ...opts, retries: 0 });
  const snippet = String(json.snippet || '');
  const date = (snippet.match(/(\d{1,2} [A-Z][a-z]+ \d{4})/) || [])[1] || null;
  const dm = date && date.match(/^(\d{1,2}) ([A-Z][a-z]{2})[a-z]* (\d{4})$/);
  const mi = dm ? 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(dm[2]) / 3 : -1;
  const dateMs = mi >= 0 && Number.isInteger(mi) ? Date.UTC(Number(dm[3]), mi, Number(dm[1])) : null;
  const counts = {};
  for (const m of snippet.matchAll(/([A-Za-z ]+?)\s*=\s*([\d  ]+)/g)) counts[m[1].trim()] = parseInt(m[2].replace(/\s/g, ''), 10);
  return { date, dateMs, counts, modified: json.modified };
}
