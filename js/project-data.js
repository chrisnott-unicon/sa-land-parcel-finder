// Project area: a demarcated boundary that contours are generated in and that
// every My map export is clipped to. Limits, terrain-tile maths, contours by
// marching squares, line and polygon clipping, and a heights grid. Pure
// functions, shared by the browser and the tests.

import { polygonArea, geodesicDistance, loZone, toLo } from './geo.js';

export const PROJECT_MIN_M2 = 1000; // 0,1 ha
export const PROJECT_MAX_M2 = 25e6; // 2 500 ha
export const PROJECT_MAX_SPAN_M = 20000; // longest side of the bounding box
export const INTERVALS = [40, 20, 10, 5, 2, 1];
export const INDEX_EVERY = 5; // every fifth contour is an index contour
export const MAX_TILES = 40;
export const MAX_SEGMENTS = 2e6; // marching-squares segments before simplifying
export const MAX_CONTOUR_VERTICES = 300000; // after simplifying and clipping
export const MAX_HEIGHT_POINTS = 50000;
export const MAX_PARCELS = 2000;

// Terrain Tiles on the Registry of Open Data on AWS (Mapzen/Tilezen), Terrarium
// encoding. Over South Africa the source is SRTM: a 30 m grid of 90 m nominal quality.
export const TERRAIN = {
  url: (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`,
  maxZoom: 15,
  minZoom: 12,
  size: 256,
  source: 'SRTM 30 m',
};

const RAD = Math.PI / 180;
const EARTH_CIRC = 40075016.686; // m, WGS84 equator

// ---------------------------------------------------------------- the area

const close = (r) => (r.length && (r[0][0] !== r.at(-1)[0] || r[0][1] !== r.at(-1)[1]) ? [...r, r[0]] : r);

/** Bounding box [west, south, east, north] of a ring. */
export function ringBBox(ring) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of ring) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
  return [w, s, e, n];
}

/**
 * The outer ring of a polygon geometry, closed. For a multipolygon, the largest
 * polygon's outer ring: a project area is one boundary, and holes are ignored.
 */
export function outerRing(geometry) {
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  if (!polys.length) return null;
  const best = polys.reduce((a, b) => (polygonArea([b[0]]) > polygonArea([a[0]]) ? b : a));
  return close(best[0].map(([x, y]) => [x, y]));
}

/** Size of a project area and whether it is within the limits. */
export function checkArea(ring) {
  const area = polygonArea([ring]);
  const [w, s, e, n] = ringBBox(ring);
  const mid = (s + n) / 2;
  const span = Math.max(geodesicDistance(mid, w, mid, e), geodesicDistance(s, w, n, w));
  let reason = null;
  if (!(area >= PROJECT_MIN_M2)) reason = 'tooSmall';
  else if (area > PROJECT_MAX_M2) reason = 'tooBig';
  else if (span > PROJECT_MAX_SPAN_M) reason = 'tooLong';
  return { ok: !reason, reason, area, span, bbox: [w, s, e, n] };
}

/** Signed area in degrees² (positive counter-clockwise). */
const signedArea = (r) => { let a = 0; for (let i = 1; i < r.length; i++) a += r[i - 1][0] * r[i][1] - r[i][0] * r[i - 1][1]; return a / 2; };

/** The ring as ArcGIS wants an outer ring: clockwise. */
export const arcgisRing = (ring) => (signedArea(ring) > 0 ? [...ring].reverse() : ring);

// ---------------------------------------------------------------- clipping

/**
 * A clipper for one closed ring. Edges are bucketed in latitude bands so that
 * point tests and segment crossings look only at nearby edges.
 */
export function makeClipper(ringIn) {
  const ring = close(ringIn);
  const [w, s, e, n] = ringBBox(ring);
  const NB = Math.max(1, Math.min(256, Math.round(ring.length / 4)));
  const bh = (n - s) / NB || 1;
  const band = (y) => Math.max(0, Math.min(NB - 1, Math.floor((y - s) / bh)));
  const edges = [];
  const bands = Array.from({ length: NB }, () => []);
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1], b = ring[i];
    const k = edges.push([a[0], a[1], b[0], b[1]]) - 1;
    for (let j = band(Math.min(a[1], b[1])); j <= band(Math.max(a[1], b[1])); j++) bands[j].push(k);
  }
  const stamp = new Uint32Array(edges.length);
  let tick = 0;

  function inside([x, y]) {
    if (x < w || x > e || y < s || y > n) return false;
    let c = false;
    for (const k of bands[band(y)]) {
      const [ax, ay, bx, by] = edges[k];
      if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) c = !c;
    }
    return c;
  }

  /** Parameters t in (0, 1) where segment a–b crosses the ring. */
  function crossings(a, b) {
    const out = [];
    if (Math.max(a[0], b[0]) < w || Math.min(a[0], b[0]) > e || Math.max(a[1], b[1]) < s || Math.min(a[1], b[1]) > n) return out;
    tick += 1;
    const rx = b[0] - a[0], ry = b[1] - a[1];
    for (let j = band(Math.min(a[1], b[1])); j <= band(Math.max(a[1], b[1])); j++) {
      for (const k of bands[j]) {
        if (stamp[k] === tick) continue;
        stamp[k] = tick;
        const [qx, qy, q2x, q2y] = edges[k];
        const sx = q2x - qx, sy = q2y - qy;
        const den = rx * sy - ry * sx;
        if (den === 0) continue;
        const dx = qx - a[0], dy = qy - a[1];
        const t = (dx * sy - dy * sx) / den;
        const u = (dx * ry - dy * rx) / den;
        if (t > 0 && t < 1 && u >= 0 && u <= 1) out.push(t);
      }
    }
    return out.sort((p, q) => p - q);
  }

  /** The parts of a line inside the ring. */
  function clipLine(coords) {
    const out = [];
    let cur = [];
    const flush = () => { if (cur.length > 1) out.push(cur); cur = []; };
    const at = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    for (let i = 1; i < coords.length; i++) {
      const a = coords[i - 1], b = coords[i];
      const ts = [0, ...crossings(a, b), 1];
      for (let k = 1; k < ts.length; k++) {
        if (ts[k] - ts[k - 1] < 1e-12) continue;
        if (inside(at(a, b, (ts[k - 1] + ts[k]) / 2))) {
          const p0 = at(a, b, ts[k - 1]), p1 = at(a, b, ts[k]);
          const last = cur.at(-1);
          if (!last || Math.abs(last[0] - p0[0]) > 1e-12 || Math.abs(last[1] - p0[1]) > 1e-12) { flush(); cur.push(p0); }
          cur.push(p1);
        } else flush();
      }
    }
    flush();
    return out;
  }

  return { ring, bbox: [w, s, e, n], inside, crossings, clipLine };
}

const round7 = (p) => [+p[0].toFixed(7), +p[1].toFixed(7)];
function dedupe(r) {
  const out = [];
  for (const p of r) { const q = round7(p); const l = out.at(-1); if (!l || l[0] !== q[0] || l[1] !== q[1]) out.push(q); }
  if (out.length > 1 && out[0][0] === out.at(-1)[0] && out[0][1] === out.at(-1)[1]) out.pop();
  return out;
}

/** True when every vertex of r is inside or on the clip ring and no edge of r properly crosses it. */
function containedIn(r, clip, eps) {
  for (let i = 0; i < r.length; i++) {
    if (!clip.inside(r[i]) && !onRing(r[i], clip.ring, eps)) return false;
    if (i && clip.crossings(r[i - 1], r[i]).some((t) => t > 1e-9 && t < 1 - 1e-9)) {
      // A crossing that is only a touch at a shared vertex or edge is not a crossing:
      // check the middle of each piece.
      const a = r[i - 1], b = r[i];
      const ts = [0, ...clip.crossings(a, b), 1];
      for (let k = 1; k < ts.length; k++) {
        const m = (ts[k - 1] + ts[k]) / 2;
        const p = [a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m];
        if (!clip.inside(p) && !onRing(p, clip.ring, eps)) return false;
      }
    }
  }
  return true;
}

function onRing(p, ring, eps) {
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = ring[i - 1], [bx, by] = ring[i];
    const dx = bx - ax, dy = by - ay;
    const L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / L)) : 0;
    if (Math.hypot(p[0] - (ax + t * dx), p[1] - (ay + t * dy)) <= eps) return true;
  }
  return false;
}

/**
 * Intersection of a simple polygon ring with the clip ring (Greiner–Hormann).
 * Shapes wholly inside are returned unchanged; touching and shared edges are
 * resolved by shifting the subject by about 0,1 mm, below the 7-decimal
 * (1 cm) precision the result is rounded to. Returns rings, or null if the
 * shapes stay degenerate.
 */
export function clipRing(subjectIn, clip) {
  const EPS = 1e-9;
  const subject = close(subjectIn);
  const [sw, ss, se, sn] = ringBBox(subject);
  const [cw, cs, ce, cn] = clip.bbox;
  if (se < cw || sw > ce || sn < cs || ss > cn) return [];
  if (containedIn(subject, clip, EPS)) return [dedupe(subject)];
  const subjClip = makeClipper(subject);
  if (containedIn(clip.ring, subjClip, EPS)) return [dedupe(clip.ring)];

  for (const [fx, fy] of [[1.3e-9, 0.7e-9], [-0.9e-9, 1.1e-9], [0.4e-9, -1.7e-9]]) {
    const S = subject.slice(0, -1).map(([x, y]) => [x + fx, y + fy]);
    const C = clip.ring.slice(0, -1);
    if (S.some((p) => onRing(p, clip.ring, 1e-12)) || C.some((p) => onRing(p, close(S), 1e-12))) continue;
    const res = greinerHormann(S, C, clip, makeClipper(close(S)));
    if (res) return res.map(dedupe).filter((r) => r.length >= 3 && polygonArea([close(r)]) > 0.01);
  }
  return null;
}

function greinerHormann(S, C, clipS, clipC) {
  const list = (pts) => pts.map((p) => ({ p, next: null, prev: null, isect: false, entry: false, neighbour: null, alpha: 0, seen: false }));
  const link = (nodes) => nodes.forEach((v, i) => { v.next = nodes[(i + 1) % nodes.length]; v.prev = nodes[(i - 1 + nodes.length) % nodes.length]; });
  const s = list(S), c = list(C);
  // Intersections on each original edge, sorted along the edge.
  const sCuts = S.map(() => []), cCuts = C.map(() => []);
  let found = 0;
  for (let i = 0; i < S.length; i++) {
    const a = S[i], b = S[(i + 1) % S.length];
    for (let j = 0; j < C.length; j++) {
      const q = C[j], q2 = C[(j + 1) % C.length];
      const rx = b[0] - a[0], ry = b[1] - a[1], sx = q2[0] - q[0], sy = q2[1] - q[1];
      const den = rx * sy - ry * sx;
      if (den === 0) continue;
      const dx = q[0] - a[0], dy = q[1] - a[1];
      const t = (dx * sy - dy * sx) / den, u = (dx * ry - dy * rx) / den;
      if (t <= 0 || t >= 1 || u <= 0 || u >= 1) continue;
      const p = [a[0] + rx * t, a[1] + ry * t];
      const vs = { p, isect: true, entry: false, neighbour: null, alpha: t, seen: false };
      const vc = { p, isect: true, entry: false, neighbour: vs, alpha: u, seen: false };
      vs.neighbour = vc;
      sCuts[i].push(vs); cCuts[j].push(vc);
      found += 1;
    }
  }
  if (!found) return [];
  if (found % 2) return null;
  const weave = (base, cuts) => base.flatMap((v, i) => [v, ...cuts[i].sort((x, y) => x.alpha - y.alpha)]);
  const sAll = weave(s, sCuts), cAll = weave(c, cCuts);
  link(sAll); link(cAll);
  // Entry/exit flags alternate from whether the first vertex is inside the other polygon.
  let inS = !clipS.inside(S[0]);
  for (const v of sAll) if (v.isect) { v.entry = inS; inS = !inS; }
  let inC = !clipC.inside(C[0]);
  for (const v of cAll) if (v.isect) { v.entry = inC; inC = !inC; }

  const out = [];
  for (const start of sAll) {
    if (!start.isect || start.seen) continue;
    const ring = [];
    let v = start;
    let guard = 0;
    do {
      v.seen = true; v.neighbour.seen = true;
      ring.push(v.p);
      if (v.entry) { do { v = v.next; ring.push(v.p); } while (!v.isect); }
      else { do { v = v.prev; ring.push(v.p); } while (!v.isect); }
      v.seen = true;
      v = v.neighbour;
      if (++guard > 1e6) return null;
    } while (v !== start && v.neighbour !== start);
    out.push(ring);
  }
  return out;
}

/**
 * A GeoJSON polygon or multipolygon clipped to the clip ring. Returns
 * { polygons: [rings, …] } or, if holes cross the boundary or the shapes stay
 * degenerate, { lines } with the boundary inside the area.
 */
export function clipPolygonGeometry(g, clip) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  const polygons = [];
  for (const rings of polys) {
    const outer = clipRing(rings[0], clip);
    if (outer === null) return { lines: polys.flat().flatMap((r) => clip.clipLine(close(r))) };
    const holes = [];
    for (const hole of rings.slice(1)) {
      if (containedIn(close(hole), clip, 1e-9)) holes.push(dedupe(close(hole)));
      else if (hole.some((p) => clip.inside(p)) || clip.ring.some((p) => makeClipper(hole).inside(p))) return { lines: polys.flat().flatMap((r) => clip.clipLine(close(r))) };
    }
    for (const r of outer) {
      const rc = makeClipper(close(r));
      polygons.push([close(r), ...holes.filter((hl) => rc.inside(hl[0])).map(close)]);
    }
  }
  return { polygons };
}

// ---------------------------------------------------------------- terrain tiles

const world = (z) => TERRAIN.size * 2 ** z;
export const lonToPx = (lon, z) => ((lon + 180) / 360) * world(z);
export function latToPx(lat, z) {
  const s = Math.sin(lat * RAD);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * world(z);
}
export const pxToLon = (px, z) => (px / world(z)) * 360 - 180;
export const pxToLat = (py, z) => Math.atan(Math.sinh(Math.PI * (1 - (2 * py) / world(z)))) / RAD;
/** Ground size of a pixel at a latitude, in metres. */
export const pixelMetres = (lat, z) => (EARTH_CIRC * Math.cos(lat * RAD)) / world(z);

/** Pixel window and tiles covering a box at a zoom, with a one-pixel margin. */
export function gridPlan([w, s, e, n], z) {
  const px0 = Math.floor(lonToPx(w, z) - 0.5) - 1, px1 = Math.ceil(lonToPx(e, z) - 0.5) + 1;
  const py0 = Math.floor(latToPx(n, z) - 0.5) - 1, py1 = Math.ceil(latToPx(s, z) - 0.5) + 1;
  const tiles = [];
  for (let ty = Math.floor(py0 / TERRAIN.size); ty <= Math.floor(py1 / TERRAIN.size); ty++) {
    for (let tx = Math.floor(px0 / TERRAIN.size); tx <= Math.floor(px1 / TERRAIN.size); tx++) tiles.push({ x: tx, y: ty });
  }
  return { z, px0, py0, w: px1 - px0 + 1, h: py1 - py0 + 1, tiles };
}

/** The most detailed zoom whose tiles fit the limit; small areas get zoom 15, larger ones 14 or less. */
export function choosePlan(bbox) {
  const mid = (bbox[1] + bbox[3]) / 2;
  const spanM = Math.max(geodesicDistance(mid, bbox[0], mid, bbox[2]), geodesicDistance(bbox[1], bbox[0], bbox[3], bbox[0]));
  // The source grid is 30 m: pixels finer than about 4 m add nothing but size.
  let z = spanM <= 1500 ? 15 : 14;
  let plan = gridPlan(bbox, z);
  while (plan.tiles.length > MAX_TILES && z > TERRAIN.minZoom) plan = gridPlan(bbox, --z);
  return plan.tiles.length > MAX_TILES ? null : plan;
}

/**
 * The tiles and pixels that hold a list of points, at the most detailed zoom (14 at most, about
 * 8 m pixels over a 30 m source) whose tiles number no more than `maxTiles`.
 */
export function pointPlan(pts, maxTiles = 24) {
  for (let z = 14; ; z--) {
    const tiles = new Map();
    const cells = pts.map(({ lat, lon }) => {
      const px = Math.floor(lonToPx(lon, z)), py = Math.floor(latToPx(lat, z));
      const x = Math.floor(px / TERRAIN.size), y = Math.floor(py / TERRAIN.size);
      const key = `${x}/${y}`;
      if (!tiles.has(key)) tiles.set(key, { x, y, n: tiles.size });
      return { tile: tiles.get(key).n, i: (py - y * TERRAIN.size) * TERRAIN.size + (px - x * TERRAIN.size) };
    });
    if (tiles.size <= maxTiles || z === 8) return { z, tiles: [...tiles.values()].map(({ x, y }) => ({ x, y })), cells };
  }
}

/** Elevations from a Terrarium tile's RGBA pixels: (R × 256 + G + B / 256) − 32768 metres. */
export function decodeTerrarium(rgba) {
  const n = rgba.length / 4;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = rgba[i * 4] * 256 + rgba[i * 4 + 1] + rgba[i * 4 + 2] / 256 - 32768;
  return out;
}

/** Assemble decoded tiles ("x/y" → Float32Array) into the plan's grid. Missing tiles leave NaN. */
export function mosaic(plan, tiles) {
  const { w, h, px0, py0 } = plan;
  const S = TERRAIN.size;
  const values = new Float32Array(w * h).fill(NaN);
  for (let j = 0; j < h; j++) {
    const py = py0 + j, ty = Math.floor(py / S), iy = py - ty * S;
    for (let i = 0; i < w; i++) {
      const px = px0 + i, tx = Math.floor(px / S);
      const t = tiles.get(`${tx}/${ty}`);
      if (t) values[j * w + i] = t[iy * S + (px - tx * S)];
    }
  }
  return { ...plan, values };
}

/** Longitude and latitude of a grid position (node i, j is the centre of its pixel). */
export const gridLonLat = (grid, x, y) => [pxToLon(grid.px0 + x + 0.5, grid.z), pxToLat(grid.py0 + y + 0.5, grid.z)];

// ---------------------------------------------------------------- contours

// Edges of a cell: 0 top, 1 right, 2 bottom, 3 left. Pairs per case
// (corners tl 8, tr 4, br 2, bl 1 set when at or above the level).
const CASES = [[], [[3, 2]], [[2, 1]], [[3, 1]], [[0, 1]], null, [[0, 2]], [[3, 0]],
  [[3, 0]], [[0, 2]], null, [[0, 1]], [[3, 1]], [[2, 1]], [[3, 2]], []];

export class ContourError extends Error {}

/**
 * Contour lines of a grid at multiples of the interval, in grid coordinates.
 * Returns Map(level → [[x, y], …][]) with lines joined across cells.
 */
export function contourLines(grid, interval, { maxSegments = MAX_SEGMENTS } = {}) {
  const { w, h, values: v } = grid;
  const HOFF = w * h; // vertical edge ids follow horizontal ones
  const segs = new Map(); // level -> flat [key1, x1, y1, key2, x2, y2, …]
  let count = 0;
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const tl = v[y * w + x], tr = v[y * w + x + 1], br = v[(y + 1) * w + x + 1], bl = v[(y + 1) * w + x];
      if (Number.isNaN(tl + tr + br + bl)) continue;
      const mn = Math.min(tl, tr, br, bl), mx = Math.max(tl, tr, br, bl);
      for (let k = Math.floor(mn / interval) + 1; k * interval <= mx; k++) {
        const L = k * interval;
        const c = (tl >= L ? 8 : 0) | (tr >= L ? 4 : 0) | (br >= L ? 2 : 0) | (bl >= L ? 1 : 0);
        let pairs = CASES[c];
        if (!pairs) {
          const high = (tl + tr + br + bl) / 4 >= L;
          pairs = c === 5 ? (high ? [[3, 0], [2, 1]] : [[0, 1], [3, 2]]) : (high ? [[0, 1], [3, 2]] : [[3, 0], [2, 1]]);
        }
        let arr = segs.get(L);
        if (!arr) segs.set(L, (arr = []));
        for (const [ea, eb] of pairs) {
          for (const ed of [ea, eb]) {
            let key, px, py, a, b;
            if (ed === 0) { key = y * w + x; a = tl; b = tr; px = x + (L - a) / (b - a); py = y; }
            else if (ed === 2) { key = (y + 1) * w + x; a = bl; b = br; px = x + (L - a) / (b - a); py = y + 1; }
            else if (ed === 3) { key = HOFF + y * w + x; a = tl; b = bl; px = x; py = y + (L - a) / (b - a); }
            else { key = HOFF + y * w + x + 1; a = tr; b = br; px = x + 1; py = y + (L - a) / (b - a); }
            arr.push(key, px, py);
          }
          if (++count > maxSegments) throw new ContourError('tooDetailed');
        }
      }
    }
  }
  const out = new Map();
  for (const [L, arr] of segs) out.set(L, stitch(arr));
  return out;
}

/** Join cell segments that share an edge crossing into polylines. */
function stitch(arr) {
  const n = arr.length / 6;
  const ends = new Map(); // key -> [segment, segment]
  for (let i = 0; i < n; i++) {
    for (const o of [0, 3]) {
      const k = arr[i * 6 + o];
      const e = ends.get(k);
      if (e) e.push(i); else ends.set(k, [i]);
    }
  }
  const used = new Uint8Array(n);
  const lines = [];
  const walk = (seg, fromKey) => {
    const line = [];
    let i = seg, key = fromKey;
    while (i !== undefined && !used[i]) {
      used[i] = 1;
      const o = arr[i * 6] === key ? 0 : 3, p = 3 - o;
      if (!line.length) line.push([arr[i * 6 + o + 1], arr[i * 6 + o + 2]]);
      line.push([arr[i * 6 + p + 1], arr[i * 6 + p + 2]]);
      key = arr[i * 6 + p];
      i = ends.get(key).find((j) => j !== i && !used[j]);
    }
    return line;
  };
  // Open lines start at an end used once (the grid edge); the rest are loops.
  for (const [k, segsAt] of ends) if (segsAt.length === 1 && !used[segsAt[0]]) lines.push(walk(segsAt[0], k));
  for (let i = 0; i < n; i++) if (!used[i]) lines.push(walk(i, arr[i * 6]));
  return lines;
}

/** Douglas–Peucker simplification with a tolerance in the line's own units. */
export function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  const t2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    let best = -1, far = t2;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      let d;
      if (!L) d = (px - ax) ** 2 + (py - ay) ** 2;
      else { const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)); d = (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2; }
      if (d > far) { far = d; best = i; }
    }
    if (best > 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/**
 * Contours of a grid inside a project area: [{ z, index, coords: [[lon, lat], …] }],
 * simplified to a fifth of a pixel and clipped to the area.
 */
export function buildContours(grid, interval, clip, { maxVertices = MAX_CONTOUR_VERTICES, maxSegments = MAX_SEGMENTS } = {}) {
  const levels = contourLines(grid, interval, { maxSegments });
  const lines = [];
  let vertices = 0;
  const major = interval * INDEX_EVERY;
  for (const [z, polylines] of [...levels].sort((a, b) => a[0] - b[0])) {
    const index = Math.abs(z / major - Math.round(z / major)) < 1e-9;
    for (const pl of polylines) {
      const ll = simplify(pl, 0.2).map(([x, y]) => gridLonLat(grid, x, y));
      for (const part of clip.clipLine(ll)) {
        const coords = part.map(round7);
        vertices += coords.length;
        if (vertices > maxVertices) throw new ContourError('tooDetailed');
        lines.push({ z: +z.toFixed(3), index, coords });
      }
    }
  }
  return { lines, vertices, interval, major };
}

/** Grid nodes inside the area, thinned to at most max points: [{ lon, lat, z }]. */
export function heightPoints(grid, clip, max = MAX_HEIGHT_POINTS) {
  const inside = [];
  for (let y = 0; y < grid.h; y++) {
    for (let x = 0; x < grid.w; x++) {
      const z = grid.values[y * grid.w + x];
      if (Number.isNaN(z)) continue;
      const [lon, lat] = gridLonLat(grid, x, y);
      if (clip.inside([lon, lat])) inside.push({ x, y, lon, lat, z });
    }
  }
  const step = Math.max(1, Math.ceil(Math.sqrt(inside.length / max)));
  const pts = step === 1 ? inside : inside.filter((p) => p.x % step === 0 && p.y % step === 0);
  return { points: pts.map(({ lon, lat, z }) => ({ lon, lat, z })), step, all: inside.length };
}

/** Lowest, highest and mean elevation of the points. */
export function heightStats(points) {
  let min = Infinity, max = -Infinity, sum = 0;
  for (const p of points) { if (p.z < min) min = p.z; if (p.z > max) max = p.z; sum += p.z; }
  return points.length ? { min, max, mean: sum / points.length } : null;
}

/** Heights as CSV in Lo, for terrain models in CAD: one row per grid point. */
export function heightsCSV(points) {
  const cm = points.length ? loZone(points[0].lon) : 31;
  const rows = [['Point', `Lo${cm} Y`, `Lo${cm} X`, 'Z (m)', 'Latitude', 'Longitude']];
  points.forEach((p, i) => {
    const lo = toLo(p.lat, p.lon, cm);
    rows.push([i + 1, lo.y.toFixed(2), lo.x.toFixed(2), p.z.toFixed(2), p.lat.toFixed(7), p.lon.toFixed(7)]);
  });
  return rows.map((r) => r.join(',')).join('\r\n') + '\r\n';
}
