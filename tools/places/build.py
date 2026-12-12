"""Build Bheka's own index of South African place names, so place search works without Nominatim.

Input: the Overture Maps "divisions / division" GeoParquet file of a release, e.g.
  https://overturemaps-us-west-2.s3.amazonaws.com/release/2026-11-18.0/theme=divisions/type=division/part-00000-….zstd.parquet
Overture's divisions are OpenStreetMap places with their district and province.

Output, data/places/za.json:
  {"release", "built", "credit", "kinds": [...], "contexts": [...],
   "places": [[name, lat, lon, kind index, context index], ...]}
The context is the district and province, kept once and referred to by index, which keeps
the file small.

Kept: towns, villages, suburbs and neighbourhoods named in OpenStreetMap (ODbL). Left out:
ward polygons, which Bheka has as layers; records from other sources, so that the file has
one licence; the country, provinces and districts, which the CSG and the layers cover.

Run: python3 tools/places/build.py <division.parquet> <release> [<out file>]   (needs pyarrow)
"""
import datetime, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))

# Search ranks a city above a town above a suburb when names tie; the order here is that rank.
# The same name within NEAR_DEG of a higher-ranked place is the same place (a town's node and its suburb outline).
KINDS = ['city', 'town', 'village', 'hamlet', 'locality', 'suburb', 'neighbourhood', 'place']
WARD = re.compile(r'\bWard\s*\d+\b', re.I)
NEAR_DEG = 0.05


def kind_of(subtype, cls):
    """The place kind search shows: Overture's class for localities, its subtype otherwise."""
    if subtype == 'locality':
        return cls if cls in ('city', 'town', 'village', 'hamlet') else 'locality'
    return {'macrohood': 'suburb', 'neighborhood': 'neighbourhood', 'microhood': 'place'}.get(subtype)


def context_of(hierarchy):
    """'District, Province' from the first hierarchy, dropping the country and the place itself."""
    by = {h['subtype']: h.get('name') for h in (hierarchy or [])}
    return ', '.join(n for n in (by.get('county'), by.get('region')) if n)


def keep(row):
    name = (row.get('names') or {}).get('primary')
    if not name or WARD.search(name):
        return False
    if not kind_of(row.get('subtype'), row.get('class')):
        return False
    return any(s.get('dataset') == 'OpenStreetMap' for s in row.get('sources') or [])


def point(wkb):
    """Lon, lat of a WKB point (little or big endian)."""
    import struct
    order = '<' if wkb[0] == 1 else '>'
    typ = struct.unpack(order + 'I', wkb[1:5])[0]
    if typ % 1000 != 1:
        raise ValueError(f'not a point: type {typ}')
    return struct.unpack(order + 'dd', wkb[5:21])


def build(rows, release, built):
    contexts, cidx, places = [], {}, []
    cands = []
    for r in rows:
        if not keep(r):
            continue
        lon, lat = point(r['geometry'])
        cands.append((KINDS.index(kind_of(r['subtype'], r.get('class'))), r['names']['primary'].strip(), lat, lon, r))
    cands.sort(key=lambda c: (c[0], c[1].lower(), c[2], c[3]))
    kept = {}
    for rank, name, lat, lon, r in cands:
        same = kept.setdefault(name.lower(), [])
        if any(abs(lat - a) < NEAR_DEG and abs(lon - b) < NEAR_DEG for a, b in same):
            continue
        same.append((lat, lon))
        kind = KINDS[rank]
        ctx = context_of((r.get('hierarchies') or [[]])[0])
        if ctx not in cidx:
            cidx[ctx] = len(contexts)
            contexts.append(ctx)
        places.append([name, round(lat, 5), round(lon, 5), KINDS.index(kind), cidx[ctx]])
    return {
        'release': release, 'built': built,
        'credit': '© OpenStreetMap contributors (ODbL), via Overture Maps Foundation',
        'kinds': KINDS, 'contexts': contexts, 'places': places,
    }


def main(argv):
    if len(argv) < 3:
        sys.exit(__doc__)
    import pyarrow.parquet as pq
    cols = ['names', 'subtype', 'class', 'sources', 'hierarchies', 'geometry']
    rows = pq.read_table(argv[1], columns=cols, filters=[('country', '=', 'ZA')]).to_pylist()
    out = argv[3] if len(argv) > 3 else os.path.join(ROOT, 'data', 'places', 'za.json')
    index = build(rows, argv[2], datetime.date.today().isoformat())
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w', encoding='utf-8') as fh:
        json.dump(index, fh, ensure_ascii=False, separators=(',', ':'))
        fh.write('\n')
    print(f'{len(index["places"])} places, {len(index["contexts"])} contexts, {os.path.getsize(out):,} bytes -> {out}')


if __name__ == '__main__':
    main(sys.argv)
