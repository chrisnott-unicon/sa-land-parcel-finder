"""Cut the line and area layers of a reference set into zoom levels and grid cells,
so the map downloads only what is in view, at the detail its zoom can show.

Levels, by map zoom:
  a  0 to 8    one file per part (province, country or the whole layer), simplified
               to A_TOL (about 200 m, under half a pixel at zoom 8)
  b  9 to 11   grid cells, simplified to B_TOL (about 30 m, half a pixel at zoom 11)
  c  12 and up grid cells at full detail, one feature per source feature with every
               attribute; the property card reads these
Levels a and b only draw: features with the same style are merged into one (lines
joined where they meet), only the attribute that sets the style is kept, and lines
and areas too small to show at the level's deepest zoom are left out. A layer
with a minimum zoom skips the levels below it. Geometry is clipped to the cells, so
nothing is stored twice; the map does not draw area outlines that run along a cell
edge. Each level's cell size is the largest in GRIDS whose cells stay under TARGET
bytes at the 95th percentile and MAX_CELL at most, measured at the smallest grid
and added up.

Files are JSON: {"scale": s, "features": [{"id", "properties", "type", "coordinates"}]}
with GeoJSON geometry types, but each ring or line is a flat list of integers: the
first point times s, then the change from the point before. That is about half the
size of GeoJSON, and a third smaller once compressed. js/refs-data.js decodes it.

Input: a set folder as the build scripts write it (index.json, <layer>.json or
<layer>/<part>.json). It is converted in place. Point layers are left as they are;
a line or area layer's flat files are replaced by <layer>/index.json, which lists
the levels and cells, and <layer>/a|b|c/. The catalogue gains `version`, a hash of
the set's files, which the map adds to its data URLs so a cached file is kept until
it changes. An area without size, or smaller than the full-detail precision, cannot
be drawn or found, so it is dropped, taken off the counts and listed under
`degenerate_dropped`. A line shorter than that precision, or of no length, is kept
at full detail as a line of two equal points, so the property card still finds it.

Run: python3 tools/tiles/tile.py <set folder> <decimals at full detail>
"""
import collections
import hashlib
import json
import math
import os
import shutil
import sys

import shapely
from shapely.geometry import shape

A_TOL, A_DP = 0.002, 3
B_TOL, B_DP = 0.0003, 4
LEVELS = (('a', 0), ('b', 9), ('c', 12))
GRIDS = {'b': (1, 2, 4, 8), 'c': (0.25, 0.5, 1, 2, 4, 8)}
TARGET = 100_000
MAX_CELL = 300_000


class TileError(Exception):
    pass


def dump(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(',', ':'))


def write(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    data = (dump(obj) + '\n').encode('utf-8')
    with open(path, 'wb') as fh:
        fh.write(data)
    return len(data)


def simple_parts(g):
    """The polygons and line strings inside any geometry, collections included."""
    if g.is_empty:
        return
    if hasattr(g, 'geoms'):
        for x in g.geoms:
            yield from simple_parts(x)
    else:
        yield g


def _clean(coords, scale):
    out = []
    for x, y in coords:
        p = (round(x * scale), round(y * scale))
        if not out or p != out[-1]:
            out.append(p)
    return out


def _ring(coords, scale):
    r = _clean(coords, scale)
    if len(r) < 4 or r[0] != r[-1]:
        return None
    area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(r, r[1:]))
    return r if area else None


def _delta(points):
    out, px, py = [], 0, 0
    for x, y in points:
        out += (x - px, y - py)
        px, py = x, y
    return out


def encode(g, kind, scale):
    """{type, coordinates} of a shapely geometry in integer steps of 1/scale, with
    collapsed parts dropped; None if nothing is left."""
    polys, lines = [], []
    for p in simple_parts(g):
        if kind == 'area' and p.geom_type == 'Polygon':
            ext = _ring(p.exterior.coords, scale)
            if ext:
                polys.append([_delta(ext)] + [_delta(r) for r in (_ring(i.coords, scale) for i in p.interiors) if r])
        elif kind == 'line' and p.geom_type in ('LineString', 'LinearRing'):
            line = _clean(p.coords, scale)
            if len(line) >= 2:
                lines.append(_delta(line))
    if polys:
        return {'type': 'Polygon', 'coordinates': polys[0]} if len(polys) == 1 else {'type': 'MultiPolygon', 'coordinates': polys}
    if lines:
        return {'type': 'LineString', 'coordinates': lines[0]} if len(lines) == 1 else {'type': 'MultiLineString', 'coordinates': lines}
    return None


def decode(geometry, scale):
    """GeoJSON geometry from encode()'s output; the tests use it."""
    def line(flat):
        out, x, y = [], 0, 0
        for i in range(0, len(flat), 2):
            x += flat[i]
            y += flat[i + 1]
            out.append([x / scale, y / scale])
        return out
    def walk(c):
        return line(c) if not c or isinstance(c[0], int) else [walk(x) for x in c]
    return {'type': geometry['type'], 'coordinates': walk(geometry['coordinates'])}


def cut(geom, x0, y0, nx, ny, grid, out):
    """Clip geom to the cells [x0, x0 + nx) x [y0, y0 + ny) of size grid, halving the
    range each step so a large feature is clipped a few times, not once per cell."""
    if geom.is_empty:
        return
    if nx == 1 and ny == 1:
        out[(x0, y0)] = geom
        return
    if nx >= ny:
        h = nx // 2
        halves = ((x0, y0, h, ny), (x0 + h, y0, nx - h, ny))
    else:
        h = ny // 2
        halves = ((x0, y0, nx, h), (x0, y0 + h, nx, ny - h))
    for a, b, w, d in halves:
        cut(clip(geom, a * grid, b * grid, (a + w) * grid, (b + d) * grid), a, b, w, d, grid, out)


def clip(geom, x0, y0, x1, y1):
    try:
        return shapely.clip_by_rect(geom, x0, y0, x1, y1)
    except shapely.errors.GEOSException:
        # The fast clip trips on some rings it made itself; the general one does not.
        return shapely.make_valid(geom).intersection(shapely.box(x0, y0, x1, y1))


def cells_of(geom, grid):
    """{(x, y): piece} for a geometry cut at a grid."""
    if geom.is_empty:
        return {}
    minx, miny, maxx, maxy = geom.bounds
    x0, y0 = math.floor(minx / grid), math.floor(miny / grid)
    out = {}
    cut(geom, x0, y0, math.floor(maxx / grid) - x0 + 1, math.floor(maxy / grid) - y0 + 1, grid, out)
    return out


def layout(work, kind, grid, scale):
    """{(x, y): [feature]} for (id or None, properties, geometry) items cut at a grid."""
    cells = collections.defaultdict(list)
    for fid, props, g in work:
        for cell, piece in cells_of(g, grid).items():
            enc = encode(piece, kind, scale)
            if enc:
                cells[cell].append({'properties': props, **enc} if fid is None else {'id': fid, 'properties': props, **enc})
    return cells


def choose_grid(cells, grids):
    """The largest grid whose cells stay under TARGET bytes at the 95th percentile and
    MAX_CELL at most, from the sizes of `cells` (cut at grids[0]) added up; the smallest
    when none does. Adding up overstates a little, since joined pieces lose their edges."""
    sizes = {k: len(dump(fs)) for k, fs in cells.items()}
    best = grids[0]
    for g in grids:
        r = round(g / grids[0])
        agg = collections.Counter()
        for (x, y), b in sizes.items():
            agg[(x // r, y // r)] += b
        vals = sorted(agg.values())
        if vals and (vals[int(0.95 * (len(vals) - 1))] > TARGET or vals[-1] > MAX_CELL):
            break
        best = g
    return best


def p95(vals):
    vals = sorted(vals)
    return vals[int(0.95 * (len(vals) - 1))] if vals else 0


def flat_files(folder, meta):
    if meta.get('parts'):
        return [(p['id'], os.path.join(folder, meta['id'], p['id'] + '.json')) for p in meta['parts']]
    return [('all', os.path.join(folder, meta['id'] + '.json'))]


def merged(geoms, kind, tol):
    """One geometry for drawing: lines joined where they meet, then simplified;
    areas simplified one by one, so neighbours keep their shared edges. Lines and
    areas under 2 x tol across, about a pixel at the deepest zoom the level serves,
    would not show, so they are left out (full detail keeps them)."""
    if kind == 'line':
        lines = [p for g in geoms for p in simple_parts(g) if p.geom_type in ('LineString', 'LinearRing')]
        joined = shapely.line_merge(shapely.MultiLineString(lines)).simplify(tol, preserve_topology=False)
        return shapely.MultiLineString([p for p in simple_parts(joined) if p.length >= 2 * tol])
    big = lambda p: max(p.bounds[2] - p.bounds[0], p.bounds[3] - p.bounds[1]) >= 2 * tol
    polys = [p for g in geoms for p in simple_parts(g.simplify(tol, preserve_topology=True)) if p.geom_type == 'Polygon' and big(p)]
    return shapely.GeometryCollection(polys)


def tile_layer(folder, meta, scale):
    files = flat_files(folder, meta)
    missing = [fn for _, fn in files if not os.path.exists(fn)]
    if missing:
        raise TileError(f'{meta["id"]}: no flat file {missing[0]}; is the set already tiled?')
    parts = []
    for pid, fn in files:
        with open(fn, encoding='utf-8') as fh:
            parts.append((pid, json.load(fh)['features']))
    kind = meta['kind']
    style_key = meta.get('classed')
    style = lambda props: {style_key: props[style_key]} if style_key else {}
    feats, dropped = [], []  # feats: (id, part, properties, shapely geometry)
    for pid, fs in parts:
        for f in fs:
            g = shape(f['geometry'])
            if kind == 'area' and not g.is_valid:
                g = shapely.make_valid(g)
            if kind == 'area' and g.area == 0:
                dropped.append({'layer': meta['id'], 'part': pid, 'name': f['properties'].get('name') or '', 'reason': 'area without size'})
                continue
            feats.append((len(feats), pid, f['properties'], g))
    if len(feats) + len(dropped) != meta['count']:
        raise TileError(f'{meta["id"]}: {len(feats) + len(dropped)} features in the files, {meta["count"]} in the catalogue')
    for _, fn in files:
        os.remove(fn)
    base = os.path.join(folder, meta['id'])
    # Cells of an earlier tiling that this one does not write would linger and change the version.
    for lid, _ in LEVELS:
        shutil.rmtree(os.path.join(base, lid), ignore_errors=True)
    styles = collections.OrderedDict()
    for _, pid, props, g in feats:
        styles.setdefault(dump(style(props)), []).append((pid, g))

    levels, ids_c = [], set()
    min_zoom = meta.get('min_zoom') or 0
    for i, (lid, zoom) in enumerate(LEVELS):
        top = LEVELS[i + 1][1] if i + 1 < len(LEVELS) else 99
        if min_zoom >= top:
            continue
        zoom = max(zoom, min_zoom)
        if lid == 'a':
            sc = 10 ** A_DP
            out_parts = []
            for pid, _ in parts:
                fs = []
                for key, items in styles.items():
                    g = merged([g for p, g in items if p == pid], kind, A_TOL)
                    enc = encode(g, kind, sc)
                    if enc:
                        fs.append({'properties': json.loads(key), **enc})
                if fs:
                    b = shapely.total_bounds([g for _, p, _, g in feats if p == pid])
                    n = write(os.path.join(base, 'a', f'{pid}.json'), {'scale': sc, 'features': fs})
                    out_parts.append({'id': pid, 'bbox': [round(float(x), 4) for x in b], 'bytes': n})
            levels.append({'id': 'a', 'zoom': zoom, 'parts': out_parts})
            continue
        if lid == 'b':
            sc = 10 ** B_DP
            work = [(None, json.loads(key), merged([g for _, g in items], kind, B_TOL)) for key, items in styles.items()]
        else:
            sc = scale
            work = [(fid, props, g) for fid, _, props, g in feats]
        cells = layout(work, kind, GRIDS[lid][0], sc)
        grid = choose_grid(cells, GRIDS[lid])
        if grid != GRIDS[lid][0]:
            cells = layout(work, kind, grid, sc)
        if lid == 'c':
            have = {f['id'] for fs in cells.values() for f in fs}
            for fid, pid, props, g in feats:
                if fid in have:
                    continue
                if kind == 'line':
                    p = g.interpolate(0.5, normalized=True)
                    cells[(math.floor(p.x / grid), math.floor(p.y / grid))].append(
                        {'id': fid, 'properties': props, 'type': 'LineString', 'coordinates': [round(p.x * sc), round(p.y * sc), 0, 0]})
                else:
                    dropped.append({'layer': meta['id'], 'part': pid, 'name': props.get('name') or '', 'reason': 'area smaller than the precision'})
                have.add(fid)
            ids_c = have
        out_cells = []
        for (x, y), fs in sorted(cells.items()):
            n = write(os.path.join(base, lid, f'{x}_{y}.json'), {'scale': sc, 'features': fs})
            out_cells.append([x, y, n])
        levels.append({'id': lid, 'zoom': zoom, 'grid': grid, 'cells': out_cells})
    lost = len(feats) - len(ids_c)
    if lost:
        raise TileError(f'{meta["id"]}: {lost} features have no geometry at full detail')
    write(os.path.join(base, 'index.json'), {'levels': levels})
    summary = []
    for lv in levels:
        sizes = [p['bytes'] for p in lv['parts']] if 'parts' in lv else [c[2] for c in lv['cells']]
        summary.append({'id': lv['id'], 'zoom': lv['zoom'], 'grid': lv.get('grid'), 'files': len(sizes),
                        'bytes': sum(sizes), 'p95_bytes': p95(sizes), 'max_bytes': max(sizes)})
    return summary, dropped


def set_hash(folder):
    h = hashlib.sha1()
    for root, dirs, names in os.walk(folder):
        dirs.sort()
        for name in sorted(names):
            path = os.path.join(root, name)
            rel = os.path.relpath(path, folder)
            if rel == 'index.json':
                continue
            h.update(rel.encode())
            with open(path, 'rb') as fh:
                h.update(fh.read())
    return h


def tile_set(folder, dp):
    with open(os.path.join(folder, 'index.json'), encoding='utf-8') as fh:
        cat = json.load(fh)
    degenerate = []
    for meta in cat['layers']:
        if meta['kind'] == 'point':
            continue
        meta['levels'], dropped = tile_layer(folder, meta, 10 ** dp)
        meta['bytes'] = sum(lv['bytes'] for lv in meta['levels'])
        meta['count'] -= len(dropped)
        cat['features'] -= len(dropped)
        for p in meta.get('parts', []):
            p.pop('bytes', None)
            p['count'] -= sum(1 for d in dropped if d['part'] == p['id'])
        degenerate += dropped
    cat['degenerate_dropped'] = degenerate
    cat.pop('version', None)
    h = set_hash(folder)
    h.update(dump(cat).encode())
    cat['version'] = h.hexdigest()[:12]
    with open(os.path.join(folder, 'index.json'), 'w', encoding='utf-8') as fh:
        json.dump(cat, fh, ensure_ascii=False, indent=1)
        fh.write('\n')
    return cat


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    try:
        cat = tile_set(sys.argv[1], int(sys.argv[2]))
    except TileError as e:
        sys.exit(f'tiling stopped: {e}')
    for m in cat['layers']:
        for lv in m.get('levels', []):
            print(f"{m['id']:22} {lv['id']} z{lv['zoom']:<2} grid {str(lv['grid'] or '-'):5} {lv['files']:5} files "
                  f"{lv['bytes'] / 1e6:7.2f} MB  p95 {lv['p95_bytes'] / 1e3:6.0f} kB  max {lv['max_bytes'] / 1e3:6.0f} kB")
    for d in cat['degenerate_dropped']:
        print('dropped', d)
    print('version', cat['version'])
