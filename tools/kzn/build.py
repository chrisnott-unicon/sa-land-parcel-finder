"""Build the KwaZulu-Natal reference layers from the KZN GIS theme KMZ files.

Input: a folder holding the ten theme files "KZN GIS 01 Boundaries.kmz" to
"KZN GIS 10 Agriculture and land reform.kmz". Their placemarks carry their
attributes as a two-column HTML table, and their folders name the layers.

Output, in data/kzn/:
  index.json        the catalogue: themes, layers, counts, styles, sources, dates
  <layer id>.json   one GeoJSON file per layer, attributes as plain properties
Run from the command line, the build then hands the folder to tools/tiles/tile.py,
which cuts the line and area layers into zoom levels and grid cells for the map.

Cleaning: the "Source" row (the layer name) and any note shared by every
feature of a layer move to the catalogue; mobile numbers and e-mail addresses are removed,
since a school or office listing a cell phone usually gives a person's own
number; office landlines stay. Coordinates are rounded to 6 decimals for points and 5
(about 1 m) for lines and areas, and lines and areas are simplified to within
SIMPLIFY (about 2 m). Long MIG project descriptions are cut at DESCRIPTION_MAX
characters; the full text stays on the source service. Features more than OUTSIDE_KM
outside the province are dropped and listed in the catalogue. The build stops if a layer is not in LAYERS,
a feature has no geometry, or a mobile number or e-mail address is left.

Run: python3 tools/kzn/build.py <folder with the .kmz files> [<out dir>]
"""
import collections, glob, html, json, os, re, sys, zipfile
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
NS = '{http://www.opengis.net/kml/2.2}'

ROW = re.compile(r'<tr><td[^>]*>(.*?)</td><td[^>]*>(.*?)</td></tr>', re.S)
TAG = re.compile(r'<[^>]+>')
COUNT = re.compile(r'\s*\((?:\d[\d ]*)\)\s*$')
# Not when the digits continue a grouped amount such as "R2 075 195 2019".
MOBILE = re.compile(r'(?:\+27\s?|(?<!\d\s)(?<![\d.,])\b0)[6-8]\d[ -]?\d{3}[ -]?\d{4}\b')
# A real domain ends in letters, so "Fees@12.5%" in a cost table is not an address.
EMAIL = re.compile(r'[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}\b')

THEMES = [
    ('boundaries', 'Boundaries'), ('roads', 'Roads'), ('transport', 'Rail, air, ports and transport facilities'),
    ('bridges', 'Bridges'), ('water', 'Water and environment'), ('education', 'Schools and tertiary'),
    ('ecd', 'Early childhood development'), ('health', 'Health, safety and justice'),
    ('property', 'Government property and MIG projects'), ('agriculture', 'Agriculture and land reform'),
]

# Folder name in the KML -> id, theme, short name, data date, and how to draw it.
# `date` is the edition the source names, never the source's own name; `updated` is when the
# source service last changed its data. A layer without either shows "source date not published".
# A name another reference set also uses says which area this one covers.
# Points: a glyph on the theme colour. Lines and areas: stroke colour, weight,
# dash and fill. `note` replaces the note the source gives the layer.
L = lambda **kw: kw
LAYERS = {
    'Province - KwaZulu-Natal': L(id='province', theme='boundaries', name='Province', date=None, line='#191919', weight=3, fill=None),
    'District municipalities and eThekwini Metro': L(id='districts', theme='boundaries', name='District municipalities and metro', date='MDB 2016', line='#3d2a8c', weight=2.5, fill=None),
    'Local municipalities and eThekwini Metro': L(id='local-municipalities', theme='boundaries', name='Local municipalities and metro', date=None, line='#6a4ce2', weight=1.8, fill=None),
    'Wards 2026 (MDB final)': L(id='wards', theme='boundaries', name='Wards 2026 (KwaZulu-Natal)', date='MDB final, 4 Nov 2026', updated='2026-09-16', line='#56625c', weight=1, fill=None),
    'Magisterial districts': L(id='magisterial', theme='boundaries', name='Magisterial districts', date=None, line='#b03a7a', weight=1.5, dash='6 4', fill=None),
    'Provincial road network (N, P, D, L, G classes)': L(id='roads', theme='roads', name='Provincial road network', date='KZN DoT 2022', classed='Class',
                                                       note='KZN DoT RoadNetwork2022. Streets without a class are not included'),
    'Railway lines': L(id='railway', theme='transport', name='Railway lines (KwaZulu-Natal)', date=None, line='#3a3a3a', weight=2, dash='7 4'),
    'Ports': L(id='ports', theme='transport', name='Ports', glyph='⚓'),
    'Airports and airfields': L(id='airfields', theme='transport', name='Airports and airfields (KwaZulu-Natal)', glyph='✈', date=None),
    'Aerodrome areas (polygons)': L(id='aerodromes', theme='transport', name='Aerodrome areas', line='#257de0', weight=1.5, fill='#257de0'),
    'Taxi ranks': L(id='taxi-ranks', theme='transport', name='Taxi ranks', glyph='T'),
    'DoT facilities (area offices, depots, weighbridges)': L(id='dot-facilities', theme='transport', name='DoT offices, depots and weighbridges', glyph='D'),
    'Bridges 2020 (KZN DoT)': L(id='bridges', theme='bridges', name='Bridges', date='KZN DoT 2020', glyph='B'),
    'Major dams': L(id='dams', theme='water', name='Major dams (KwaZulu-Natal)', line='#1b64be', weight=1.2, fill='#6aabf1', fillOpacity=0.55),
    'Estuaries': L(id='estuaries', theme='water', name='Estuaries', glyph='E'),
    'Formal protected areas': L(id='protected-formal', theme='water', name='Formal protected areas', date='NPAES 2008', line='#008a17', weight=1.5, fill='#008a17'),
    'Informal protected areas': L(id='protected-informal', theme='water', name='Informal protected areas', date='NPAES 2008', line='#008a17', weight=1.5, dash='5 4', fill='#008a17', fillOpacity=0.08),
    'Public and independent schools (Q3 2023)': L(id='schools', theme='education', name='Public and independent schools (KwaZulu-Natal)', date='Q3 2023', glyph='S'),
    'Special needs schools': L(id='special-schools', theme='education', name='Special needs schools', glyph='SN'),
    'Universities': L(id='universities', theme='education', name='Universities', glyph='U'),
    'TVET college campuses': L(id='tvet', theme='education', name='TVET college campuses', glyph='TV'),
    'ECD centres (2021/22)': L(id='ecd', theme='ecd', name='ECD centres', date='2021/22', glyph='EC'),
    'Hospitals - national, regional and specialised': L(id='hospitals', theme='health', name='Hospitals', glyph='H'),
    'Clinics, CHCs and district hospitals': L(id='clinics', theme='health', name='Clinics, CHCs and district hospitals', glyph='C'),
    'SAPS police stations': L(id='police', theme='health', name='Police stations (KwaZulu-Natal)', glyph='P'),
    'Fire stations': L(id='fire', theme='health', name='Fire stations', glyph='F'),
    'Courts (DoJ&CD)': L(id='courts', theme='health', name='Courts', glyph='J'),
    'Provincial government offices': L(id='offices', theme='property', name='Provincial government offices', glyph='O'),
    'Provincial property register (DPWI facilities)': L(id='dpwi-property', theme='property', name='Provincial property register (DPWI)', glyph='PW'),
    'MIG municipal infrastructure projects (register c. 2017-2023)': L(id='mig', theme='property', name='MIG infrastructure projects', date='register c. 2017–2023', glyph='M'),
    'Packhouses and fresh produce facilities (COGTA funded)': L(id='packhouses', theme='agriculture', name='Packhouses and fresh produce facilities', glyph='PH'),
    'Milk dairies': L(id='dairies', theme='agriculture', name='Milk dairies', glyph='MD'),
    'Agri-hubs': L(id='agri-hubs', theme='agriculture', name='Agri-hubs', glyph='A'),
    'Farmer production support units (FPSU)': L(id='fpsu', theme='agriculture', name='Farmer production support units', glyph='FP'),
    'Land reform redistribution parcels (to Oct 2022)': L(id='land-reform', theme='agriculture', name='Land reform redistribution parcels', date='to Oct 2022', line='#8a5a00', weight=1, fill='#f2a600', fillOpacity=0.3),
}

# Point colours by theme: categorical slots, with the glyph carrying identity as well.
THEME_COLOUR = {
    'transport': '#257de0', 'bridges': '#f47230', 'water': '#00b894', 'education': '#f2a600',
    'ecd': '#e24d8b', 'health': '#ec4647', 'property': '#6a4ce2', 'agriculture': '#008a17',
}
DARK_GLYPH = {'#f2a600'}  # white text fails on yellow

ROAD_CLASSES = [
    ('N', 'National', '#d7263d', 4), ('P', 'Provincial main', '#f47230', 3), ('D', 'District', '#f2a600', 2.2),
    ('L', 'Local', '#8a8a8a', 1.5), ('G', 'Class G (DoT code, meaning not published)', '#b4b4b4', 1.2),
]

# Columns copied raw from a service: dropped, or renamed to plain words.
DROP = {'Source', 'Tel code', 'OBJECTID', 'OBJECTID_1', 'OBJECTID_2', 'PROVINCE', 'PROVNAME', 'GPS_EAST', 'GPS_SOUTH',
        'MUNICIPALI', 'DISTRICT', 'MUN_CODE', 'SEAT_POP', 'Label'}
RENAME = {'MDNAME': 'Magisterial district', 'SEAT_NAME': 'Seat', 'SEAT_TYPE': 'Seat type', 'OFFICIAL_N': 'Official name',
          'STREET_ADR': 'Address', 'TOWN': 'Town', 'FOMERLY_KN': 'Formerly known as', 'ALSO_KNOWN': 'Also known as'}


SIMPLIFY = 0.00002          # degrees, about 2 m
DESCRIPTION_MAX = 700
# Features further than this outside the province outline are misplaced in the source
# (a head office in Centurion, a Pietermaritzburg project plotted in Johannesburg) and are
# dropped. Matatiele and Cedarville, which left KZN in 2006, are nearer and stay.
OUTSIDE_KM = 50
KM_PER_DEG = 100            # rough, at KZN's latitude; only used against OUTSIDE_KM


class BuildError(Exception):
    pass


def text(s):
    return re.sub(r'\s+', ' ', html.unescape(TAG.sub('', s or ''))).strip()


def scrub(v):
    """Remove mobile numbers and e-mail addresses; returns the cleaned value ('' when nothing is left) and how many went."""
    n = len(MOBILE.findall(v)) + len(EMAIL.findall(v))
    if not n:
        return v, 0
    rest = EMAIL.sub('[e-mail address removed]', v)
    rest = MOBILE.sub('', rest)
    rest = re.sub(r'^[\s/,;&]+|[\s/,;&]+$', '', rest)
    rest = re.sub(r'\s*[/,;]\s*[/,;]\s*', ' / ', rest)
    return rest, n


def coords(s, dp):
    out = []
    for c in (s or '').split():
        x, y = c.split(',')[:2]
        out.append([round(float(x), dp), round(float(y), dp)])
    return out


def geometry(pm):
    pts = pm.findall('.//' + NS + 'Point')
    lines = pm.findall('.//' + NS + 'LineString')
    polys = pm.findall('.//' + NS + 'Polygon')
    if pts:
        c = coords(pts[0].find(NS + 'coordinates').text, 6)[0]
        return {'type': 'Point', 'coordinates': c}
    if lines:
        parts = [coords(l.find(NS + 'coordinates').text, 5) for l in lines]
        return {'type': 'LineString', 'coordinates': parts[0]} if len(parts) == 1 else {'type': 'MultiLineString', 'coordinates': parts}
    if polys:
        out = []
        for p in polys:
            outer = coords(p.find(f'{NS}outerBoundaryIs/{NS}LinearRing/{NS}coordinates').text, 5)
            inner = [coords(r.text, 5) for r in p.findall(f'{NS}innerBoundaryIs/{NS}LinearRing/{NS}coordinates')]
            out.append([outer] + inner)
        return {'type': 'Polygon', 'coordinates': out[0]} if len(out) == 1 else {'type': 'MultiPolygon', 'coordinates': out}
    return None


def simplify(g):
    from shapely.geometry import shape, mapping
    s = shape(g).simplify(SIMPLIFY, preserve_topology=True)
    out = mapping(s)
    rnd = lambda c: [round(c[0], 5), round(c[1], 5)]
    def walk(c):
        return rnd(c) if isinstance(c[0], float) else [walk(x) for x in c]
    return {'type': out['type'], 'coordinates': walk(json.loads(json.dumps(out['coordinates'])))}


def placemarks(el, path):
    for ch in el:
        tag = ch.tag.replace(NS, '')
        if tag in ('Folder', 'Document'):
            nm = ch.find(NS + 'name')
            yield from placemarks(ch, path + [COUNT.sub('', nm.text or '') if nm is not None else ''])
        elif tag == 'Placemark':
            yield path, ch


def read_kml(path):
    if path.lower().endswith('.kmz'):
        with zipfile.ZipFile(path) as z:
            name = next(n for n in z.namelist() if n.lower().endswith('.kml'))
            return ET.fromstring(z.read(name))
    return ET.parse(path).getroot()


def build(src, out):
    files = sorted(glob.glob(os.path.join(src, '*.kmz')))
    if len(files) != 10:
        raise BuildError(f'expected the 10 theme files in {src}, found {len(files)}')
    layers = collections.OrderedDict()
    stats = collections.Counter()
    for fn in files:
        root = read_kml(fn)
        for path, pm in placemarks(root, []):
            if len(path) < 2 or path[1].startswith('00 About'):
                continue
            folder = path[1]
            if folder.startswith('09 Live map layers'):
                continue
            cfg = LAYERS.get(folder)
            if cfg is None:
                raise BuildError(f'layer not in LAYERS: {folder!r}')
            g = geometry(pm)
            if g is None:
                raise BuildError(f'{folder}: a feature has no geometry')
            if g['type'] != 'Point':
                g = simplify(g)
            d = pm.find(NS + 'description')
            desc = d.text if d is not None else ''
            nm = pm.find(NS + 'name')
            props = {'name': text(nm.text) if nm is not None else ''}
            for k, v in ROW.findall(desc or ''):
                k, v = text(k), text(v)
                if k in DROP or not v:
                    continue
                k = RENAME.get(k, k)
                v, n = scrub(v)
                stats['contacts_removed'] += n
                if k == 'Description' and len(v) > DESCRIPTION_MAX:
                    v = v[:DESCRIPTION_MAX].rsplit(' ', 1)[0] + ' …'
                    stats['descriptions_cut'] += 1
                if v:
                    props[k] = v
            entry = layers.setdefault(cfg['id'], {'cfg': cfg, 'folder': folder, 'features': [], 'links': collections.Counter()})
            entry['features'].append({'type': 'Feature', 'geometry': g, 'properties': props})
            for u in re.findall(r'href="([^"]+)"', desc or ''):
                entry['links'][html.unescape(u)] += 1

    missing = [c['id'] for c in LAYERS.values() if c['id'] not in layers]
    if missing:
        raise BuildError(f'layers with no features: {missing}')
    source_features = sum(len(e['features']) for e in layers.values())

    from shapely.geometry import shape
    province = shape(layers['province']['features'][0]['geometry'])
    dropped = []
    for lid, e in layers.items():
        keep = []
        for f in e['features']:
            km = shape(f['geometry']).distance(province) * KM_PER_DEG
            if km > OUTSIDE_KM:
                dropped.append({'layer': lid, 'name': f['properties'].get('name'), 'km_outside': round(km)})
            else:
                keep.append(f)
        e['features'] = keep

    os.makedirs(out, exist_ok=True)
    catalogue = {'built': '2026-12-06', 'source_note': 'KZN GIS set compiled 6 Dec 2026', 'themes': [], 'layers': []}
    by_theme = collections.defaultdict(list)
    for lid, e in layers.items():
        cfg, feats = e['cfg'], e['features']
        # A note on every feature of a layer belongs to the layer.
        notes = collections.Counter(f['properties'].get('Note') for f in feats)
        note = None
        if len(notes) == 1 and None not in notes:
            note = next(iter(notes))
            for f in feats:
                f['properties'].pop('Note', None)
        note = cfg.get('note', note)
        for f in feats:
            for k, v in f['properties'].items():
                if MOBILE.search(v) or EMAIL.search(v):
                    raise BuildError(f'{lid}: {k} still holds a mobile number or e-mail address: {v!r}')
        geom = collections.Counter(f['geometry']['type'].replace('Multi', '') for f in feats)
        kind = {'Point': 'point', 'LineString': 'line', 'Polygon': 'area'}[geom.most_common(1)[0][0]]
        meta = {
            'id': lid, 'theme': cfg['theme'], 'name': cfg['name'], 'source_name': e['folder'], 'kind': kind,
            'count': len(feats), 'date': cfg.get('date'), 'note': note,
            'source_url': e['links'].most_common(1)[0][0] if e['links'] else None,
        }
        if cfg.get('updated'):
            meta['updated'] = cfg['updated']
        if kind == 'point':
            meta['glyph'] = cfg['glyph']
            meta['color'] = THEME_COLOUR[cfg['theme']]
            meta['glyph_color'] = '#0b0b0b' if meta['color'] in DARK_GLYPH else '#ffffff'
        elif cfg.get('classed'):
            meta['classed'] = cfg['classed']
            meta['classes'] = [{'code': c, 'label': lab, 'color': col, 'weight': w} for c, lab, col, w in ROAD_CLASSES]
            # The class label repeats on every segment; keep its code and put the label in the catalogue.
            for f in feats:
                f['properties'][cfg['classed']] = (f['properties'].get(cfg['classed']) or '?')[:1]
            unknown = {f['properties'][cfg['classed']] for f in feats} - {c for c, *_ in ROAD_CLASSES}
            if unknown:
                raise BuildError(f'{lid}: road classes without a style: {unknown}')
        else:
            meta.update({'color': cfg['line'], 'weight': cfg['weight'], 'dash': cfg.get('dash'),
                         'fill': cfg.get('fill'), 'fill_opacity': cfg.get('fillOpacity', 0.15 if cfg.get('fill') else 0)})
        path = os.path.join(out, f'{lid}.json')
        with open(path, 'w', encoding='utf-8') as fh:
            json.dump({'type': 'FeatureCollection', 'features': feats}, fh, ensure_ascii=False, separators=(',', ':'))
            fh.write('\n')
        meta['bytes'] = os.path.getsize(path)
        catalogue['layers'].append(meta)
        by_theme[cfg['theme']].append(lid)
        stats['features'] += len(feats)

    order = {tid: i for i, (tid, _) in enumerate(THEMES)}
    catalogue['layers'].sort(key=lambda m: (order[m['theme']], list(LAYERS.values()).index(next(c for c in LAYERS.values() if c['id'] == m['id']))))
    catalogue['themes'] = [{'id': tid, 'name': name, 'layers': [m['id'] for m in catalogue['layers'] if m['theme'] == tid]} for tid, name in THEMES]
    catalogue['source_features'] = source_features
    catalogue['features'] = stats['features']
    catalogue['dropped_outside'] = dropped
    catalogue['contacts_removed'] = stats['contacts_removed']
    catalogue['descriptions_cut'] = stats['descriptions_cut']
    with open(os.path.join(out, 'index.json'), 'w', encoding='utf-8') as fh:
        json.dump(catalogue, fh, ensure_ascii=False, indent=1)
        fh.write('\n')
    return catalogue


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'data', 'kzn')
    try:
        cat = build(sys.argv[1], out)
    except BuildError as e:
        sys.exit(f'build stopped: {e}')
    for m in cat['layers']:
        print(f"{m['theme']:12} {m['id']:22} {m['kind']:5} {m['count']:6} {m['bytes']/1024:9.0f} KB")
    print('features', cat['features'], 'mobile numbers and e-mail addresses removed', cat['contacts_removed'])
    sys.path.insert(0, os.path.join(ROOT, 'tools', 'tiles'))
    import tile
    tiled = tile.tile_set(out, 5)
    print('tiled: version', tiled['version'], '| areas dropped', len(tiled['degenerate_dropped']))
