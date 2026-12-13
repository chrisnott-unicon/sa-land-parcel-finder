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

The other 15 SADC states get one file each, data/places/sadc/<code>.json, in the same form with
"country" added, loaded only for the country in view or named in a search; towns.json holds their
cities and towns, so that a town is found from anywhere; index.json lists the files.

Run: python3 tools/places/build.py <division.parquet> <release> [<out file>]   (needs pyarrow)
     python3 tools/places/build.py <division.parquet> <release> --sadc [<out dir>]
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


# The other SADC states, by Overture's country code, named as Bheka's SADC layers name them.
SADC = {
    'AO': 'Angola', 'BW': 'Botswana', 'KM': 'Comoros', 'CD': 'DR Congo', 'SZ': 'Eswatini', 'LS': 'Lesotho',
    'MG': 'Madagascar', 'MW': 'Malawi', 'MU': 'Mauritius', 'MZ': 'Mozambique', 'NA': 'Namibia', 'SC': 'Seychelles',
    'TZ': 'Tanzania', 'ZM': 'Zambia', 'ZW': 'Zimbabwe',
}
TOWN_KINDS = ('city', 'town')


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


def write(index, out):
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w', encoding='utf-8') as fh:
        json.dump(index, fh, ensure_ascii=False, separators=(',', ':'))
        fh.write('\n')
    return os.path.getsize(out)


def bbox(places):
    lats = [p[1] for p in places]
    lons = [p[2] for p in places]
    return [min(lons), min(lats), max(lons), max(lats)]


def towns(indexes):
    """The cities and towns of every state in one file, each context ending in its country."""
    contexts, cidx, places = [], {}, []
    for index in indexes:
        for name, lat, lon, kind, ctx in index['places']:
            if index['kinds'][kind] not in TOWN_KINDS:
                continue
            c = ', '.join(x for x in (index['contexts'][ctx], index['country']) if x)
            if c not in cidx:
                cidx[c] = len(contexts)
                contexts.append(c)
            places.append([name, lat, lon, kind, cidx[c]])
    first = indexes[0]
    return {'release': first['release'], 'built': first['built'], 'credit': first['credit'],
            'kinds': KINDS, 'contexts': contexts, 'places': places}


def build_sadc(path, release, out_dir, built):
    import pyarrow.parquet as pq
    cols = ['country', 'names', 'subtype', 'class', 'sources', 'hierarchies', 'geometry']
    table = pq.read_table(path, columns=cols, filters=[('country', 'in', sorted(SADC))])
    by = {}
    for r in table.to_pylist():
        by.setdefault(r['country'], []).append(r)
    indexes, listed = [], []
    for code in sorted(SADC, key=SADC.get):
        index = {'country': SADC[code], **build(by.get(code, []), release, built)}
        size = write(index, os.path.join(out_dir, f'{code.lower()}.json'))
        indexes.append(index)
        listed.append({'code': code.lower(), 'name': SADC[code], 'count': len(index['places']),
                       'bytes': size, 'bbox': [round(v, 2) for v in bbox(index['places'])]})
        print(f'{SADC[code]}: {len(index["places"])} places, {size:,} bytes')
    t = towns(indexes)
    size = write(t, os.path.join(out_dir, 'towns.json'))
    print(f'towns: {len(t["places"])} places, {size:,} bytes')
    write({'release': release, 'built': built, 'credit': indexes[0]['credit'], 'towns': 'towns.json',
           'countries': listed}, os.path.join(out_dir, 'index.json'))


def main(argv):
    if len(argv) < 3:
        sys.exit(__doc__)
    if len(argv) > 3 and argv[3] == '--sadc':
        out_dir = argv[4] if len(argv) > 4 else os.path.join(ROOT, 'data', 'places', 'sadc')
        build_sadc(argv[1], argv[2], out_dir, datetime.date.today().isoformat())
        return
    import pyarrow.parquet as pq
    cols = ['names', 'subtype', 'class', 'sources', 'hierarchies', 'geometry']
    rows = pq.read_table(argv[1], columns=cols, filters=[('country', '=', 'ZA')]).to_pylist()
    out = argv[3] if len(argv) > 3 else os.path.join(ROOT, 'data', 'places', 'za.json')
    index = build(rows, argv[2], datetime.date.today().isoformat())
    size = write(index, out)
    print(f'{len(index["places"])} places, {len(index["contexts"])} contexts, {size:,} bytes -> {out}')


if __name__ == '__main__':
    main(sys.argv)
