"""Power lines of the SADC states outside South Africa, from OpenStreetMap via Overture, for build.py.

The SADC theme files have transmission lines for South Africa only (Eskom's). The World Bank's
Africa grid map (2017) and its country files are the usual open source for the rest, but they are
old and their file host cannot be reached from the build machine. OpenStreetMap maps the high
voltage network of the region well, with voltages, and Overture publishes it as GeoParquet.

This reads Overture's base / infrastructure files with HTTP range requests, fetching only the row
groups whose bounding boxes reach the SADC states, and keeps OpenStreetMap power lines
(power=line; distribution lines, power=minor_line, are left out). Each line goes to the state that
holds most of its length; lines in South Africa (the Eskom layer has them) or outside the member
states are left out.

Attributes: name, voltage band (for the style), voltage as tagged, operator, circuits, reference,
the OpenStreetMap way, and the state.

Input: the Overture release, and the regions.geojson that tools/sa/sadc_codab.py writes (the
member states' outlines). Results per Overture file are kept in <cache dir>, so a rerun only
fetches files it has not read.

Run: python3 -I tools/sa/sadc_powerlines.py <release, e.g. 2026-11-18.0> <regions.geojson> <out.geojson> <cache dir>
"""
import io, json, os, re, sys, urllib.request

BUCKET = 'https://overturemaps-us-west-2.s3.amazonaws.com/'
OSM = '© OpenStreetMap contributors (ODbL)'
LEFT_OUT = {'South Africa'}
# Highest voltage on the line (kV) -> the band build.py styles: (code, lowest kV).
BANDS = [('400', 400), ('330', 300), ('220', 200), ('132', 100), ('66', 1)]


class RangeFile(io.RawIOBase):
    """A read-only file over HTTP range requests, so pyarrow reads only the parts it needs."""
    def __init__(self, url, size):
        self.url, self.size, self.pos, self.fetched = url, size, 0, 0

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, off, whence=0):
        self.pos = off if whence == 0 else self.pos + off if whence == 1 else self.size + off
        return self.pos

    def read(self, n=-1):
        if n is None or n < 0:
            n = self.size - self.pos
        if n == 0 or self.pos >= self.size:
            return b''
        end = min(self.size, self.pos + n) - 1
        for attempt in range(4):
            try:
                req = urllib.request.Request(self.url, headers={'Range': f'bytes={self.pos}-{end}'})
                with urllib.request.urlopen(req, timeout=180) as r:
                    b = r.read()
                break
            except OSError:
                if attempt == 3:
                    raise
        self.pos += len(b)
        self.fetched += len(b)
        return b

    def readinto(self, buf):
        b = self.read(len(buf))
        buf[:len(b)] = b
        return len(b)


def parts(release):
    prefix = f'release/{release}/theme=base/type=infrastructure/'
    with urllib.request.urlopen(f'{BUCKET}?list-type=2&prefix={prefix}', timeout=60) as r:
        x = r.read().decode()
    found = re.findall(r'<Key>([^<]+\.parquet)</Key>.*?<Size>(\d+)</Size>', x, re.S)
    if not found:
        raise SystemExit(f'no infrastructure files for release {release}')
    return [(BUCKET + k, int(s)) for k, s in found]


def kv(v):
    """'330000;132000' or '330 kV' -> the voltages in kV, highest first."""
    out = []
    for t in re.split(r'[;,/]', v or ''):
        m = re.search(r'\d+(?:\.\d+)?', t.replace(' ', ''))
        if m and float(m.group()) > 0:      # DC electrode lines are tagged 0
            n = float(m.group())
            out.append(n / 1000 if n >= 1000 else n)
    return sorted(set(out), reverse=True)


def band(volts):
    top = volts[0] if volts else None
    if top is None:
        return 'unknown'
    return next((code for code, low in BANDS if top >= low), 'unknown')


def number(v):
    return f'{v:g}'


def read_part(url, size, box):
    import pyarrow.compute as pc
    import pyarrow.parquet as pq
    f = RangeFile(url, size)
    pf = pq.ParquetFile(f, pre_buffer=True)
    md = pf.metadata
    want = []
    for i in range(md.num_row_groups):
        g = md.row_group(i)
        st = {}
        for j in range(g.num_columns):
            c = g.column(j)
            if c.statistics is not None and c.statistics.has_min_max:
                st[c.path_in_schema] = (c.statistics.min, c.statistics.max)
        try:
            inside = st['bbox.xmin'][0] <= box[2] and st['bbox.xmax'][1] >= box[0] and st['bbox.ymin'][0] <= box[3] and st['bbox.ymax'][1] >= box[1]
            power = st['subtype'][0] <= 'power' <= st['subtype'][1] and st['class'][0] <= 'power_line' <= st['class'][1]
        except KeyError:
            inside = power = True
        if inside and power:
            want.append(i)
    rows = []
    for i in want:
        t = pf.read_row_group(i, columns=['id', 'geometry', 'subtype', 'class', 'names', 'source_tags', 'sources', 'bbox'])
        m = pc.and_(pc.equal(t['subtype'], 'power'), pc.equal(t['class'], 'power_line'))
        t = t.filter(m)
        if not t.num_rows:
            continue
        bb = t['bbox'].combine_chunks()
        xmin, xmax, ymin, ymax = (bb.field(k) for k in ('xmin', 'xmax', 'ymin', 'ymax'))
        m = pc.and_(pc.and_(pc.less_equal(xmin, box[2]), pc.greater_equal(xmax, box[0])),
                    pc.and_(pc.less_equal(ymin, box[3]), pc.greater_equal(ymax, box[1])))
        t = t.filter(m)
        for r in t.to_pylist():
            tags = dict(r['source_tags'] or [])
            rec = next((s.get('record_id') for s in (r['sources'] or []) if s.get('dataset') == 'OpenStreetMap'), None)
            rows.append({'wkb': r['geometry'].hex(), 'name': ((r['names'] or {}).get('primary') or ''),
                         'tags': {k: tags[k] for k in ('voltage', 'operator', 'circuits', 'ref', 'line', 'frequency') if tags.get(k)},
                         'osm': rec})
    return rows, len(want), md.num_row_groups, f.fetched


def main(argv):
    if len(argv) != 4:
        sys.exit(__doc__)
    release, regions_path, out, cache = argv
    import shapely
    from shapely.geometry import mapping, shape
    with open(regions_path, encoding='utf-8') as fh:
        regions = json.load(fh)['features']
    by_state = {}
    for f in regions:
        # Simplified outlines can touch themselves; repair before the union.
        by_state.setdefault(f['properties']['Country'], []).append(shapely.make_valid(shape(f['geometry'])))
    states = {k: shapely.union_all(v).simplify(0.001) for k, v in by_state.items()}
    box = [min(s.bounds[0] for s in states.values()), min(s.bounds[1] for s in states.values()),
           max(s.bounds[2] for s in states.values()), max(s.bounds[3] for s in states.values())]
    names = list(states)
    tree = shapely.STRtree([states[n] for n in names])
    os.makedirs(cache, exist_ok=True)
    rows = []
    for url, size in parts(release):
        cpath = os.path.join(cache, os.path.basename(url) + '.json')
        if os.path.exists(cpath):
            with open(cpath, encoding='utf-8') as fh:
                got = json.load(fh)
        else:
            got_rows, n, total, fetched = read_part(url, size, box)
            got = {'rows': got_rows, 'row_groups_read': n, 'row_groups': total, 'bytes': fetched}
            with open(cpath, 'w', encoding='utf-8') as fh:
                json.dump(got, fh)
        print(f'{os.path.basename(url)[:10]}: {len(got["rows"])} lines from {got["row_groups_read"]} of {got["row_groups"]} row groups, {got["bytes"] / 1e6:.0f} MB')
        rows += got['rows']
    seen, feats, left = set(), [], {'South Africa': 0, 'outside': 0}
    for r in rows:
        if r['osm'] in seen:
            continue
        seen.add(r['osm'])
        g = shapely.from_wkb(bytes.fromhex(r['wkb']))
        if g.geom_type in ('Polygon', 'MultiPolygon'):     # a closed way read as an area
            g = g.boundary
        share = {}
        for i in tree.query(g):
            share[names[i]] = g.intersection(states[names[i]]).length
        state = max(share, key=share.get) if share and max(share.values()) > 0 else None
        if state is None:
            left['outside'] += 1
            continue
        if state in LEFT_OUT:
            left[state] += 1
            continue
        volts = kv(r['tags'].get('voltage'))
        props = {'name': r['name'], 'Voltage (kV)': band(volts)}
        if volts:
            props['Voltage'] = '; '.join(number(v) for v in volts) + ' kV'
        for k, label in (('operator', 'Operator'), ('circuits', 'Circuits'), ('ref', 'Reference')):
            if r['tags'].get(k):
                props[label] = r['tags'][k]
        if r['tags'].get('frequency') == '0':
            props['Current'] = 'DC'
        if r['osm']:
            props['OpenStreetMap'] = 'way/' + r['osm'].lstrip('w').split('@')[0]
        props['Country'] = state
        feats.append({'type': 'Feature', 'geometry': mapping(g), 'properties': props})
    doc = {'type': 'FeatureCollection', 'source_name': 'Power lines (OpenStreetMap via Overture)',
           'source_url': 'https://docs.overturemaps.org/guides/base/', 'date': f'OSM via Overture {release}',
           'credit': OSM, 'features': feats}
    with open(out, 'w', encoding='utf-8') as fh:
        json.dump(doc, fh, ensure_ascii=False, separators=(',', ':'))
        fh.write('\n')
    print(f'{len(feats)} lines; left out: {left["South Africa"]} in South Africa, {left["outside"]} outside the member states')


if __name__ == '__main__':
    main(sys.argv[1:])
