"""Build the national (eight provinces outside KZN) and SADC reference layers.

Input: one folder per set.
  sa    a folder holding the eight provinces' theme files ("<Province> GIS - Boundaries"
        and so on, eight per province), in any sub-folders. Each file's KML document
        name says which province and theme it holds.
  sadc  a folder holding the nine SADC theme files.
Placemarks carry their attributes as a two-column HTML table, and their folders name
the layers, as in the KZN set (tools/kzn/build.py), whose parsing this reuses.

Output, in data/<set>/:
  index.json                 the catalogue: themes, layers, counts, styles, sources, parts
  <layer id>.json            a layer small enough for one file
  <layer id>/<part>.json     a larger layer, one file per province (sa) or country (sadc),
                             so the map loads only the parts in view
Run from the command line, the build then hands the folder to tools/tiles/tile.py,
which cuts the line and area layers into zoom levels and grid cells for the map;
point layers keep the files above.

Cleaning, beyond the KZN rules (mobile numbers and e-mail addresses removed, coordinates
rounded, lines and areas simplified):
  - Telephone numbers lost their leading 0 in the source. Nine digits get it back; a
    number that then reads as a mobile (06, 07, 08) is removed, and so is any number
    that is not then a landline (area codes 010 to 058). "99" is the source's placeholder and goes.
  - "99" in Urban/rural and No-fee is the same placeholder and goes.
  - A value every feature of a layer shares (a note, a source citation, a status) moves
    to the catalogue once instead of repeating on every feature.
  - Islands in the 1:500 000 dam layer are left out, so they are not drawn as water.
  - Dams in the 1:50 000 layer whose "name" is the DWS feature number get no name; the
    number stays as "DWS no".
  - Features further than OUTSIDE_KM outside their province (sa) or the SADC states
    (sadc) are dropped and listed.

KwaZulu-Natal (sa, --kzn): the province files leave KZN out, so layers that come from a national
service stopped at its border. tools/sa/kzn_fill.py reads those services over KZN; --kzn adds
what it wrote as the part "kzn", cleaned as above, less any feature a province file already
holds (a line or area that crosses a border is whole in each file it touches).
SADC corrections:
  - --replace <layer id>=<GeoJSON> puts a layer read straight from its source in place of the
    theme file's copy. The airfields need it: the theme file lost Namibia, whose OurAirports code
    "NA" its compiler read as "not available" (tools/sa/sadc_airfields.py writes the file).
  - tools/sa/sadc_corrections.json gives the country and region of health facilities the theme file
    filed under a neighbouring state (tools/sa/maina_countries.py writes it from the source records).
    Each must match exactly one facility, with the country it corrects, or the build stops.
    maina_countries.py reads a build made with --no-corrections; run on a corrected build it would
    find nothing left to correct.

The build stops if a layer is not in LAYERS, a feature has no geometry, or a mobile
number or e-mail address is left.

Run: python3 tools/sa/build.py sa|sadc <folder> [<out dir>] [--kzn <kzn_fill.py output>]
                                                 [--replace <layer id>=<GeoJSON> ...] [--no-corrections]
"""
import collections, glob, html, importlib.util, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
_spec = importlib.util.spec_from_file_location('kzn_build', os.path.join(ROOT, 'tools', 'kzn', 'build.py'))
kzn = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(kzn)
NS, ROW, MOBILE, EMAIL, text, scrub = kzn.NS, kzn.ROW, kzn.MOBILE, kzn.EMAIL, kzn.text, kzn.scrub

PROVINCES = {
    'Eastern Cape': 'ec', 'Free State': 'fs', 'Gauteng': 'gt', 'Limpopo': 'lp',
    'Mpumalanga': 'mp', 'North West': 'nw', 'Northern Cape': 'nc', 'Western Cape': 'wc',
}
KZN = ('KwaZulu-Natal', 'kzn')

L = lambda **kw: kw
CORRECTIONS = os.path.join(HERE, 'sadc_corrections.json')

# OpenStreetMap road classes as the source labels them.
ROAD_CLASSES = [
    ('Motorway', 'Motorway', '#d7263d', 4), ('Trunk (national)', 'Trunk (national)', '#f47230', 3.4),
    ('Primary (main)', 'Primary (main)', '#f2a600', 2.6), ('Secondary', 'Secondary', '#8a8a8a', 1.8),
]
# Transmission in reds and sub-transmission in blues, darker and heavier with voltage.
MTS_CLASSES = [
    ('765', '765 kV', '#8b0a1f', 3.6), ('533', '533 kV DC (Cahora Bassa)', '#8b0a1f', 3.2, '8 5'),
    ('400', '400 kV', '#c0172d', 3), ('275', '275 kV', '#e0453f', 2.6), ('220', '220 kV', '#f08a6c', 2.2),
]
HV_CLASSES = [
    ('132', '132 kV', '#08519c', 2), ('110', '110 kV', '#2171b5', 1.8), ('88', '88 kV', '#4292c6', 1.6),
    ('66', '66 kV', '#5ba3d0', 1.4), ('50', '50 kV', '#6baed6', 1.3), ('44', '44 kV', '#8dbfdf', 1.2),
]

# OpenStreetMap lines outside South Africa, banded by their highest voltage (tools/sa/sadc_powerlines.py).
OSM_LINE_CLASSES = [
    ('400', '400 kV and above', '#8b0a1f', 3.2), ('330', '300–399 kV', '#c0172d', 2.8), ('220', '200–299 kV', '#e0453f', 2.4),
    ('132', '100–199 kV', '#2171b5', 1.8), ('66', 'Below 100 kV', '#6baed6', 1.3), ('unknown', 'Voltage not tagged', '#8a8a8a', 1.2, '4 3'),
]
OSM = '© OpenStreetMap contributors (ODbL)'
OSM_DATE = 'OSM, 3 Dec 2026'

# Dates, so that no layer shows a source name where its date belongs:
#   date     the edition the source names (a quarter, a year, an export date), or None;
#   updated  when the source service last changed its data (editingInfo.dataLastEditDate,
#            read 12 Dec 2026), for a source that names no edition;
#   latest   the attribute whose newest value says how recent the records are.
# A layer with none of these shows "source date not published" with the date it was copied.

SETS = {
    'sa': {
        'title': 'South Africa: the other eight provinces',
        'source_note': 'National GIS set compiled 6 Dec 2026, one file set per province outside KwaZulu-Natal',
        'files': 64,
        'simplify': 0.00002, 'dp': 5,          # about 2 m and 1 m
        'outside_km': 50,
        'themes': [
            ('boundaries', 'Boundaries'), ('roads', 'Roads'), ('transport', 'Rail, airports and ports'),
            ('water', 'Water and environment'), ('energy', 'Electricity and energy'), ('education', 'Schools'),
            ('health', 'Health, safety and services'), ('mining', 'Mining'),
        ],
        'layers': {
            'Province': L(id='provinces', theme='boundaries', name='Provinces', date=None, credit='Municipal Demarcation Board via DFFE', line='#191919', weight=3),
            'District and metro municipalities': L(id='districts', theme='boundaries', name='District and metro municipalities', date=None, credit='Municipal Demarcation Board via DFFE', line='#3d2a8c', weight=2.5),
            'Local and metro municipalities': L(id='local-municipalities', theme='boundaries', name='Local and metro municipalities', date=None, credit='Municipal Demarcation Board via DFFE', line='#6a4ce2', weight=1.8),
            'Wards 2026 (MDB final)': L(id='wards', theme='boundaries', name='Wards 2026 (outside KwaZulu-Natal)', date='MDB final, 4 Nov 2026', updated='2026-09-16', credit='Municipal Demarcation Board', line='#56625c', weight=1, min_zoom=9),
            'Education districts (DBE)': L(id='education-districts', theme='boundaries', name='Education districts', date=None, updated='2022-07-18', credit='Department of Basic Education via Esri South Africa', line='#b03a7a', weight=1.5, dash='6 4'),
            'Main roads - OSM (motorway to secondary)': L(id='main-roads', theme='roads', name='Main roads (motorway to secondary)', date=OSM_DATE, credit=OSM, classed='Class', classes=ROAD_CLASSES),
            'Tertiary roads - OSM': L(id='tertiary-roads', theme='roads', name='Tertiary roads', date=OSM_DATE, credit=OSM, line='#a08a6a', weight=1.2, min_zoom=9),
            'Railway lines - OSM': L(id='railway', theme='transport', name='Railway lines (outside KwaZulu-Natal)', date=OSM_DATE, credit=OSM, line='#3a3a3a', weight=2, dash='7 4'),
            'Railway stations - OSM': L(id='stations', theme='transport', name='Railway stations', date=OSM_DATE, credit=OSM, glyph='R'),
            'Airports and airfields (OurAirports)': L(id='airfields', theme='transport', name='Airports and airfields (outside KwaZulu-Natal)', date=None, credit='OurAirports (public domain)', glyph='✈'),
            'Ports and harbours - OSM': L(id='ports', theme='transport', name='Ports and harbours', date=OSM_DATE, credit=OSM, glyph='⚓'),
            'Major dams (DWS 1:500 000)': L(id='dams', theme='water', name='Major dams (1:500 000)', date=None, updated='2023-05-17', credit='Department of Water and Sanitation', line='#1b64be', weight=1.2, fill='#6aabf1', fillOpacity=0.55),
            'Named dams 2 ha and larger (DWS 1:50 000)': L(id='dams-50k', theme='water', name='Dams 2 ha and larger (1:50 000)', date=None, updated='2024-10-16', credit='Department of Water and Sanitation', line='#1b64be', weight=0.8, fill='#6aabf1', fillOpacity=0.45, min_zoom=9),
            'Protected areas (SAPAD, DFFE)': L(id='protected', theme='water', name='Protected areas (SAPAD)', date=None, latest='Declared', credit='DFFE South African Protected Areas Database', line='#008a17', weight=1.5, fill='#008a17'),
            'Eskom main transmission lines (220-765 kV)': L(id='mts-lines', theme='energy', name='Eskom transmission lines (220–765 kV)', date=None, updated='2025-02-26', credit='Eskom via University of Pretoria', classed='Voltage (kV)', classes=MTS_CLASSES),
            'Eskom HV sub-transmission lines (44-132 kV)': L(id='hv-lines', theme='energy', name='Eskom sub-transmission lines (44–132 kV)', date=None, updated='2022-03-17', credit='Eskom via University of Pretoria', classed='Voltage (kV)', classes=HV_CLASSES),
            'Eskom main transmission substations': L(id='mts-substations', theme='energy', name='Eskom transmission substations', date=None, updated='2022-03-17', credit='Eskom via University of Pretoria', glyph='SS'),
            'Eskom GCCA 2022 substation capacity': L(id='gcca', theme='energy', name='Grid connection capacity (GCCA 2022)', date='GCCA 2022', updated='2020-09-06', credit='Eskom Generation Connection Capacity Assessment 2022', glyph='GC'),
            'Power stations (WRI Global Power Plant Database)': L(id='power-stations', theme='energy', name='Power stations (outside KwaZulu-Natal)', date='WRI GPPD v1.3, 2021', credit='World Resources Institute (CC BY 4.0)', glyph='PS'),
            'Renewable energy EIA applications (DFFE REEA)': L(id='reea', theme='energy', name='Renewable energy EIA applications', date=None, latest='Application received', credit='DFFE Renewable Energy EIA Applications', line='#c2185b', weight=1.2, fill='#e24d8b', fillOpacity=0.12),
            'Public and independent schools (DBE masterlist Q2 2025)': L(id='schools', theme='education', name='Public and independent schools (outside KwaZulu-Natal)', date='Q2 2025', credit='Department of Basic Education EMIS masterlist', glyph='S'),
            'Public health facilities (Maina et al. 2019)': L(id='health', theme='health', name='Public health facilities (outside KwaZulu-Natal)', date='2019', updated='2021-10-25', credit='Maina et al. 2019 via Esri South Africa', glyph='H'),
            'SAPS police stations': L(id='police', theme='health', name='Police stations (outside KwaZulu-Natal)', date=None, updated='2022-03-01', latest='Record date', credit='SAPS via Esri South Africa', glyph='P'),
            'Post offices (SAPO)': L(id='post-offices', theme='health', name='Post offices', date=None, updated='2022-06-15', credit='SAPO via Esri South Africa', glyph='PO'),
            'SASSA pay points': L(id='sassa', theme='health', name='SASSA pay points', date=None, updated='2020-11-04', credit='SASSA via Esri South Africa', glyph='SP'),
            'Mines and mineral processing (USGS 2018-2020)': L(id='mines', theme='mining', name='Mines and mineral processing (outside KwaZulu-Natal)', date='USGS 2018–2020', credit='US Geological Survey (public domain)', glyph='M'),
        },
    },
    'sadc': {
        'title': 'SADC region',
        'source_note': 'SADC regional GIS set compiled 6 Dec 2026 for the 16 member states',
        'files': 9,
        'simplify': 0.0001, 'dp': 4,           # about 10 m: a regional overview
        'outside_km': 400,          # the Seychelles outer islands and Saint Brandon (Mauritius, 365 km) lie well off the Natural Earth outline
        'themes': [
            ('boundaries', 'Boundaries and towns'), ('roads', 'Roads'), ('transport', 'Rail, airports and ports'),
            ('energy', 'Energy and dams'), ('mining', 'Mining'), ('health', 'Health'),
        ],
        'layers': {
            'SADC member states (16)': L(id='states', theme='boundaries', name='Member states', date=None, credit='Natural Earth (public domain)', line='#191919', weight=2.5),
            'Provinces and regions (admin level 1)': L(id='regions', theme='boundaries', name='Provinces and regions', date=None, credit='Natural Earth (public domain)', line='#6a4ce2', weight=1.2),
            # Not in the theme files: build.py --replace districts=<sadc_codab.py output> adds it.
            'Districts (admin level 2)': L(id='districts', theme='boundaries', name='Districts (outside South Africa)', date=None, credit='OCHA COD-AB via HDX (CC BY-IGO)', line='#9a86ee', weight=0.8, dash='4 3',
                                           extra=True, note='South Africa: see the district municipality layers'),
            'Cities and towns': L(id='towns', theme='boundaries', name='Cities and towns', date=None, credit='Natural Earth (public domain)', glyph='•'),
            'Main roads - OSM (ZA: motorway and trunk only; others to secondary)': L(id='main-roads', theme='roads', name='Main roads', date=OSM_DATE, credit=OSM, classed='Class', classes=ROAD_CLASSES,
                                                                                    note='South Africa: motorways and trunk roads only; the province layers have the rest'),
            'Railway lines - OSM': L(id='railway', theme='transport', name='Railway lines (SADC)', date=OSM_DATE, credit=OSM, line='#3a3a3a', weight=2, dash='7 4'),
            'Railway stations - OSM (excl. South Africa)': L(id='stations', theme='transport', name='Railway stations (outside South Africa)', date=OSM_DATE, credit=OSM, glyph='R'),
            'Airports and airfields (OurAirports)': L(id='airfields', theme='transport', name='Airports and airfields (SADC)', date=None, credit='OurAirports (public domain)', glyph='✈'),
            'Sea and river ports (World Port Index)': L(id='ports', theme='transport', name='Sea and river ports', date=None, credit='NGA World Port Index (public domain)', glyph='⚓'),
            'Power stations (WRI Global Power Plant Database)': L(id='power-stations', theme='energy', name='Power stations (SADC)', date='WRI GPPD v1.3, 2021', credit='World Resources Institute (CC BY 4.0)', glyph='PS'),
            'Large dams (World Bank / ESMAP dams database)': L(id='dams', theme='energy', name='Large dams', date=None, updated='2020-07-28', credit='World Bank / ESMAP global dams database (energydata.info)', glyph='D'),
            'Eskom main transmission lines (South Africa, for cross-border context)': L(id='mts-lines', theme='energy', name='Eskom transmission lines (all of South Africa)', date=None, updated='2025-02-26', credit='Eskom via University of Pretoria', classed='Voltage (kV)', classes=MTS_CLASSES),
            # Not in the theme files: build.py --replace power-lines=<sadc_powerlines.py output> adds it.
            'Power lines (OpenStreetMap, outside South Africa)': L(id='power-lines', theme='energy', name='Power lines (outside South Africa)', date=None, credit=OSM, classed='Voltage (kV)', classes=OSM_LINE_CLASSES,
                                                                   extra=True, note='South Africa: see the Eskom transmission lines layer'),
            'Mines and mineral processing (USGS 2018-2020)': L(id='mines', theme='mining', name='Mines and mineral processing (SADC)', date='USGS 2018–2020', credit='US Geological Survey (public domain)', glyph='M'),
            'Public health facilities (Maina et al. 2019)': L(id='health', theme='health', name='Public health facilities (SADC)', date='2019', updated='2021-10-25', credit='Maina et al. 2019 via Esri South Africa', glyph='H',
                                                              note='Mozambique is not in this dataset; see the Mozambique layer'),
            'Health facilities - Mozambique (OSM; not in Maina dataset)': L(id='health-moz', theme='health', name='Health facilities, Mozambique', date=OSM_DATE, credit=OSM, glyph='H'),
        },
    },
}
# The health set arrives in four files for size; they are one dataset.
SADC_FOLDER_ALIAS = {
    'Public health facilities - DR Congo (A to K provinces)': 'Public health facilities (Maina et al. 2019)',
    'Public health facilities - DR Congo (remaining provinces)': 'Public health facilities (Maina et al. 2019)',
    'Public health facilities (Maina et al. 2019) - Tanzania incl. Zanzibar, and Madagascar': 'Public health facilities (Maina et al. 2019)',
    'Public health facilities (Maina et al. 2019) - Angola, Botswana, Comoros, Eswatini, Lesotho, Malawi, Mauritius, Namibia, Seychelles, Zambia, Zimbabwe': 'Public health facilities (Maina et al. 2019)',
}

THEME_COLOUR = {
    'boundaries': '#3d2a8c', 'transport': '#257de0', 'water': '#00b894', 'energy': '#f47230',
    'education': '#f2a600', 'health': '#ec4647', 'mining': '#8a5a00',
}
DARK_GLYPH = {'#f2a600'}  # white text fails on yellow

DROP = {'Source'}
PLACEHOLDER = {'Telephone': {'99'}, 'Urban/rural': {'99'}, 'No-fee': {'99'}}
SPLIT_BYTES = 300_000       # a layer bigger than this as one file is split into parts
COMMON_MIN = 5              # a value shared by at least this many features moves to the catalogue
KM_PER_DEG = 100            # rough; only used against outside_km


class BuildError(Exception):
    pass


MONTHS = {m: i for i, m in enumerate(('Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'), 1)}


def iso_date(v):
    """'2025/03/07', '20211118' or '9 Sep 2018' as '2025-03-07'; None for anything else."""
    v = (v or '').strip()
    m = re.fullmatch(r'(\d{4})[/-]?(\d{2})[/-]?(\d{2})', v)
    if m:
        return '-'.join(m.groups())
    m = re.fullmatch(r'(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})', v)
    if m and m.group(2) in MONTHS:
        return f'{m.group(3)}-{MONTHS[m.group(2)]:02d}-{int(m.group(1)):02d}'
    return None


def newest(feats, key):
    """The newest date in a layer's attribute, as yyyy-mm-dd."""
    dates = [d for d in (iso_date(f['properties'].get(key)) for f in feats) if d]
    if not dates:
        raise BuildError(f'no dates in {key!r}')
    return max(dates)


def phone(v):
    """A school telephone number with its lost leading 0 restored; ('', 1) when it is a mobile or not a landline."""
    d = re.sub(r'\D', '', v)
    if len(d) == 9:
        d = '0' + d
    # South African landline area codes run from 010 to 058.
    if len(d) == 10 and d[0] == '0' and d[1] in '12345':
        return f'{d[:3]} {d[3:6]} {d[6:]}', 0
    return '', 1


def simplify(g, tol, dp):
    from shapely.geometry import shape, mapping
    s = shape(g)
    if tol:
        s = s.simplify(tol, preserve_topology=True)
    rnd = lambda c: [round(c[0], dp), round(c[1], dp)]
    def walk(c):
        return rnd(c) if isinstance(c[0], (int, float)) else [walk(x) for x in c]
    out = mapping(s)
    return drop_collapsed({'type': out['type'], 'coordinates': walk(json.loads(json.dumps(out['coordinates'])))})


def drop_collapsed(g):
    """Rounding can shrink a tiny island or hole to a line or a point, which no tool can repair: drop such rings."""
    if g['type'] not in ('Polygon', 'MultiPolygon'):
        return g
    ring_ok = lambda r: len({tuple(c) for c in r}) >= 3
    polys = [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']
    kept = [[p[0]] + [r for r in p[1:] if ring_ok(r)] for p in polys if ring_ok(p[0])]
    if not kept or kept == polys:
        return g
    return {'type': 'Polygon', 'coordinates': kept[0]} if len(kept) == 1 else {'type': 'MultiPolygon', 'coordinates': kept}


def bbox_of(geoms):
    b = [180, 90, -180, -90]
    def walk(c):
        if isinstance(c[0], (int, float)):
            b[0], b[1], b[2], b[3] = min(b[0], c[0]), min(b[1], c[1]), max(b[2], c[0]), max(b[3], c[1])
        else:
            for x in c:
                walk(x)
    for g in geoms:
        walk(g['coordinates'])
    return [round(x, 4) for x in b]


def doc_name(root):
    d = root.find(NS + 'Document')
    nm = d.find(NS + 'name') if d is not None else None
    return text(nm.text) if nm is not None else ''


def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')


def same_key(lid, f):
    """What makes two copies of a feature the same, across the province files and the KZN fill."""
    p, g = f['properties'], f['geometry']
    if p.get('Eskom PSID'):
        # One line can have several records under one PSID; its ends tell them apart.
        c = g['coordinates'] if g['type'] == 'LineString' else [x for part in g['coordinates'] for x in part]
        return (p['Eskom PSID'], tuple(round(v, 3) for v in c[0]), tuple(round(v, 3) for v in c[-1]))
    if p.get('DFFE reference'):
        return (p['DFFE reference'], p.get('name'))
    if lid == 'dams-50k':
        return (p.get('name') or p.get('DWS no'), p.get('1:50 000 sheet'), p.get('Area (ha)'))
    if g['type'] == 'Point':
        return (p.get('name'), round(g['coordinates'][0], 4), round(g['coordinates'][1], 4))
    return None


def correct_countries(feats, fixes, lid):
    """Moves each feature a correction names to its country. Returns the number moved."""
    by = collections.defaultdict(list)
    for f in feats:
        lon, lat = f['geometry']['coordinates']
        by[(f['properties'].get('name'), round(lon, 4), round(lat, 4))].append(f)
    for c in fixes:
        hits = by.get((c['name'], round(c['lon'], 4), round(c['lat'], 4)), [])
        if len(hits) != 1 or hits[0]['properties'].get('Country') != c['was']:
            raise BuildError(f'{lid}: the correction for {c["name"]!r} ({c["was"]} to {c["Country"]}) matches {len(hits)} facilities in {c["was"]}')
        f = hits[0]
        f['properties']['Country'] = c['Country']
        f['properties']['Region / province'] = c['Region / province']
        f['_part'] = c['Country']
    return len(fixes)


def build(set_id, src, out, kzn_fill=None, replace=None, corrections=CORRECTIONS):
    S = SETS[set_id]
    files = sorted(glob.glob(os.path.join(src, '**', '*.kmz'), recursive=True))
    if len(files) != S['files']:
        raise BuildError(f'expected {S["files"]} theme files in {src}, found {len(files)}')
    layers = collections.OrderedDict()
    stats = collections.Counter()
    provinces = {}

    def add(cfg, folder_label, g, props, part, count=True):
        """Add a cleaned feature to its layer; the entry it went into."""
        if cfg['id'] == 'dams-50k' and re.fullmatch(r'#?[\d:]+', props['name']):
            props['DWS no'] = props['name'].lstrip('#')
            props['name'] = ''
        if g['type'] == 'Point':
            g = {'type': 'Point', 'coordinates': [round(g['coordinates'][0], 6), round(g['coordinates'][1], 6)]}
        else:
            g = simplify(g, S['simplify'], S['dp'])
        entry = layers.setdefault(cfg['id'], {'cfg': cfg, 'folders': collections.Counter(), 'features': [], 'links': collections.Counter()})
        if count:
            entry['folders'][folder_label] += 1
        entry['features'].append({'type': 'Feature', 'geometry': g, 'properties': props, '_part': part or 'Other'})
        return entry
    for fn in files:
        root = kzn.read_kml(fn)
        doc = doc_name(root)
        prov = None
        if set_id == 'sa':
            prov = next((code for name, code in PROVINCES.items() if doc.startswith(name + ' GIS')), None)
            if prov is None:
                raise BuildError(f'{fn}: no province in the document name {doc!r}')
        for path, pm in kzn.placemarks(root, []):
            if len(path) < 2 or path[1].startswith('00 About'):
                continue
            folder = path[1]
            if folder.startswith('Live map layers') or 'internet needed' in folder:
                continue
            if set_id == 'sa' and folder.startswith('Province - '):
                folder = 'Province'
            folder = SADC_FOLDER_ALIAS.get(folder, folder) if set_id == 'sadc' else folder
            cfg = S['layers'].get(folder)
            if cfg is None:
                raise BuildError(f'layer not in LAYERS: {folder!r}')
            g = kzn.geometry(pm)
            if g is None:
                raise BuildError(f'{folder}: a feature has no geometry')
            nm = pm.find(NS + 'name')
            props = {'name': text(nm.text) if nm is not None else ''}
            d = pm.find(NS + 'description')
            desc = d.text if d is not None else ''
            for k, v in ROW.findall(desc or ''):
                k, v = text(k), text(v)
                if not v:
                    continue
                if k == 'Source':
                    # The layer name repeats on every feature; anything else is a citation.
                    if v == folder or v == path[1] or COUNT_RE.sub('', v) == COUNT_RE.sub('', path[1]):
                        continue
                    k = 'Reference'
                if v in PLACEHOLDER.get(k, ()):
                    stats['placeholders_removed'] += 1
                    continue
                if k == 'Telephone':
                    v, n = phone(v)
                    stats['phones_removed'] += n
                    if not v:
                        continue
                v, n = scrub(v)
                stats['contacts_removed'] += n
                if v:
                    props[k] = v
            if cfg['id'] == 'dams' and props.get('Type') == 'ISLAND':
                stats['islands_dropped'] += 1
                continue
            # Unnamed features carry the layer's name in the source, sometimes without its note in brackets.
            if props['name'] in (path[1], path[1].split(' (')[0], folder, 'Major dams'):
                props['name'] = ''
            part = prov
            if set_id == 'sadc':
                part = props.get('Country') or props.get('name') if cfg['id'] == 'states' else props.get('Country')
            entry = add(cfg, path[1], g, props, part)
            for u in re.findall(r'href="([^"]+)"', desc or ''):
                entry['links'][html.unescape(u)] += 1
            if set_id == 'sa' and cfg['id'] == 'provinces':
                provinces[prov] = entry['features'][-1]['geometry']

    replaced = {}
    for lid, path in (replace or {}).items():
        if set_id != 'sadc':
            raise BuildError('--replace is for the SADC set only')
        cfg = next((c for c in S['layers'].values() if c['id'] == lid), None)
        if cfg is None or (lid not in layers and not cfg.get('extra')):
            raise BuildError(f'--replace: {lid} is not a layer of this set')
        with open(path, encoding='utf-8') as fh:
            doc = json.load(fh)
        replaced[lid] = {'source': doc['source_name'], 'date': doc['date'], 'theme_file_features': len(layers.pop(lid, {'features': []})['features'])}
        cfg = {**cfg, 'date': doc['date'], 'credit': doc.get('credit', cfg['credit']),
               'note': '. '.join(n for n in (doc.get('note'), cfg.get('note')) if n) or None}
        for f in doc['features']:
            props = {}
            for k, v in f['properties'].items():
                v, n = scrub(text(v))
                stats['contacts_removed'] += n
                if v:
                    props[k] = v
            props.setdefault('name', '')
            entry = add(cfg, doc['source_name'], f['geometry'], props, props.get('Country'))
        entry['links'][doc['source_url']] += 1
        replaced[lid]['features'] = len(entry['features'])

    corrected = collections.Counter()
    if set_id == 'sadc' and corrections:
        with open(corrections, encoding='utf-8') as fh:
            fixes = json.load(fh)
        for lid in ('health',):
            corrected[lid] = correct_countries(layers[lid]['features'], fixes[lid], lid)

    kzn_added, kzn_held = collections.Counter(), collections.Counter()
    if kzn_fill:
        if set_id != 'sa':
            raise BuildError('--kzn is for the national set only')
        by_id = {c['id']: c for c in S['layers'].values()}
        with open(os.path.join(kzn_fill, 'about.json'), encoding='utf-8') as fh:
            about = json.load(fh)
        for lid in about['layers']:
            cfg = by_id.get(lid)
            if cfg is None or lid not in layers:
                raise BuildError(f'--kzn: {lid} is not a national layer with province features')
            held = {same_key(lid, f) for f in layers[lid]['features']}
            with open(os.path.join(kzn_fill, f'{lid}.geojson'), encoding='utf-8') as fh:
                fill = json.load(fh)['features']
            for f in fill:
                props = {}
                for k, v in f['properties'].items():
                    v, n = scrub(text(v))
                    stats['contacts_removed'] += n
                    if v:
                        props[k] = v
                props.setdefault('name', '')
                entry = add(cfg, layers[lid]['cfg']['name'], f['geometry'], props, KZN[1], count=False)
                if same_key(lid, entry['features'][-1]) in held:
                    entry['features'].pop()
                    kzn_held[lid] += 1
                else:
                    kzn_added[lid] += 1
        with open(os.path.join(kzn_fill, 'province.geojson'), encoding='utf-8') as fh:
            provinces[KZN[1]] = json.load(fh)['features'][0]['geometry']

    missing = [c['id'] for c in S['layers'].values() if c['id'] not in layers and not c.get('extra')]
    if missing:
        raise BuildError(f'layers with no features: {missing}')
    for c in S['layers'].values():
        if c['id'] not in layers:
            print(f'{c["id"]}: not built; it comes only from --replace {c["id"]}=<file>')
    source_features = sum(len(e['features']) for e in layers.values()) + stats['islands_dropped'] + sum(kzn_held.values())

    # Misplaced features: further than outside_km from their province, or from every SADC state.
    import shapely
    from shapely.geometry import shape
    if set_id == 'sa':
        if set(provinces) - {KZN[1]} != set(PROVINCES.values()):
            raise BuildError(f'province outlines missing: {set(PROVINCES.values()) - set(provinces)}')
        area_of = {p: shape(g) for p, g in provinces.items()}
    else:
        region = shapely.union_all([shape(f['geometry']) for f in layers['states']['features']])
        iso = {f['properties']['name']: f['properties'].get('ISO code') for f in layers['states']['features']}
    dropped = []
    for lid, e in layers.items():
        keep = []
        geoms = [shape(f['geometry']) for f in e['features']]
        if set_id == 'sa':
            dist = [g.distance(area_of[f['_part']]) for g, f in zip(geoms, e['features'])]
        else:
            dist = list(shapely.distance(geoms, region))
        for f, dd in zip(e['features'], dist):
            km = dd * KM_PER_DEG
            if km > S['outside_km']:
                dropped.append({'layer': lid, 'part': f['_part'], 'name': f['properties'].get('name'), 'km_outside': round(km)})
            else:
                keep.append(f)
        e['features'] = keep

    os.makedirs(out, exist_ok=True)
    catalogue = {'set': set_id, 'title': S['title'], 'built': '2026-12-06', 'source_note': S['source_note'], 'themes': [], 'layers': []}
    order = list(S['layers'].values())
    for lid, e in layers.items():
        cfg, feats = e['cfg'], e['features']
        latest = newest(feats, cfg['latest']) if cfg.get('latest') else None
        # A value every feature shares belongs to the layer.
        common = {}
        if len(feats) >= COMMON_MIN:
            keys = set().union(*(f['properties'].keys() for f in feats)) - {'name'}
            for k in sorted(keys):
                vals = {f['properties'].get(k) for f in feats}
                if len(vals) == 1 and None not in vals and not (cfg.get('classed') == k):
                    common[k] = vals.pop()
                    for f in feats:
                        f['properties'].pop(k)
        note = '. '.join(n.rstrip('.') for n in (common.pop('Note', None), cfg.get('note')) if n) or None
        for f in feats:
            for k, v in f['properties'].items():
                if MOBILE.search(v) or EMAIL.search(v):
                    raise BuildError(f'{lid}: {k} still holds a mobile number or e-mail address: {v!r}')
        for k, v in common.items():
            if MOBILE.search(v) or EMAIL.search(v):
                raise BuildError(f'{lid}: shared {k} holds a mobile number or e-mail address')
        geom = collections.Counter(f['geometry']['type'].replace('Multi', '') for f in feats)
        kind = {'Point': 'point', 'LineString': 'line', 'Polygon': 'area'}[geom.most_common(1)[0][0]]
        meta = {
            'id': lid, 'theme': cfg['theme'], 'name': cfg['name'], 'source_name': ' + '.join(COUNT_RE.sub('', f) for f in e['folders']),
            'kind': kind, 'count': len(feats), 'date': cfg.get('date'), 'note': note, 'credit': cfg['credit'],
            'osm': cfg['credit'] == OSM,
            'source_url': e['links'].most_common(1)[0][0] if e['links'] else None,
        }
        for k, v in (('updated', cfg.get('updated')), ('latest', latest)):
            if v:
                meta[k] = v
        if common:
            meta['common'] = common
        if cfg.get('min_zoom'):
            meta['min_zoom'] = cfg['min_zoom']
        if kzn_added[lid]:
            meta['covers_kzn'] = True
        if kind == 'point':
            meta['glyph'] = cfg['glyph']
            meta['color'] = THEME_COLOUR[cfg['theme']]
            meta['glyph_color'] = '#0b0b0b' if meta['color'] in DARK_GLYPH else '#ffffff'
        elif cfg.get('classed'):
            k = cfg['classed']
            meta['classed'] = k
            meta['classes'] = [{'code': c[0], 'label': c[1], 'color': c[2], 'weight': c[3], **({'dash': c[4]} if len(c) > 4 else {})} for c in cfg['classes']]
            codes = {c[0] for c in cfg['classes']}
            unknown = {f['properties'].get(k) for f in feats} - codes
            if unknown:
                raise BuildError(f'{lid}: classes without a style: {unknown}')
        else:
            meta.update({'color': cfg['line'], 'weight': cfg['weight'], 'dash': cfg.get('dash'),
                         'fill': cfg.get('fill'), 'fill_opacity': cfg.get('fillOpacity', 0.15 if cfg.get('fill') else 0)})

        # One file, or one per province or country when that is too big for every view.
        def dump(path, fs):
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, 'w', encoding='utf-8') as fh:
                json.dump({'type': 'FeatureCollection', 'features': [{k: v for k, v in f.items() if k != '_part'} for f in fs]},
                          fh, ensure_ascii=False, separators=(',', ':'))
                fh.write('\n')
            return os.path.getsize(path)
        single = os.path.join(out, f'{lid}.json')
        size = dump(single, feats)
        by_part = collections.OrderedDict()
        for f in feats:
            by_part.setdefault(f['_part'], []).append(f)
        if size > SPLIT_BYTES and len(by_part) > 1:
            os.remove(single)
            meta['parts'] = []
            total = 0
            for p, fs in sorted(by_part.items(), key=lambda kv: kv[0]):
                pid = p if set_id == 'sa' else (iso.get(p) or slug(p) or 'other').lower()
                b = dump(os.path.join(out, lid, f'{pid}.json'), fs)
                total += b
                meta['parts'].append({'id': pid, 'name': p, 'count': len(fs), 'bytes': b, 'bbox': bbox_of([f['geometry'] for f in fs])})
            meta['bytes'] = total
            # A part the data no longer has would linger and change the set's version.
            keep = {p['id'] + '.json' for p in meta['parts']} | {'index.json'}
            for name in os.listdir(os.path.join(out, lid)):
                if name.endswith('.json') and name not in keep:
                    os.remove(os.path.join(out, lid, name))
        else:
            meta['bytes'] = size
        meta['bbox'] = bbox_of([f['geometry'] for f in feats])
        catalogue['layers'].append(meta)
        stats['features'] += len(feats)

    theme_order = {tid: i for i, (tid, _) in enumerate(S['themes'])}
    pos = {c['id']: i for i, c in enumerate(order)}
    catalogue['layers'].sort(key=lambda m: (theme_order[m['theme']], pos[m['id']]))
    catalogue['themes'] = [{'id': tid, 'name': name, 'layers': [m['id'] for m in catalogue['layers'] if m['theme'] == tid]} for tid, name in S['themes']]
    if set_id == 'sa':
        catalogue['parts'] = {code: name for name, code in PROVINCES.items()}
        if kzn_fill:
            catalogue['parts'][KZN[1]] = KZN[0]
            catalogue['kzn_fill'] = {'read': about['read'], 'added': dict(kzn_added), 'already_in_province_files': dict(kzn_held),
                                     'sources': {lid: v['source'] for lid, v in about['layers'].items()}}
    if replaced:
        catalogue['replaced'] = replaced
    if corrected:
        catalogue['countries_corrected'] = dict(corrected)
    catalogue['source_features'] = source_features
    catalogue['features'] = stats['features']
    catalogue['dropped_outside'] = dropped
    catalogue['islands_dropped'] = stats['islands_dropped']
    catalogue['contacts_removed'] = stats['contacts_removed']
    catalogue['phones_removed'] = stats['phones_removed']
    catalogue['placeholders_removed'] = stats['placeholders_removed']
    with open(os.path.join(out, 'index.json'), 'w', encoding='utf-8') as fh:
        json.dump(catalogue, fh, ensure_ascii=False, indent=1)
        fh.write('\n')
    return catalogue


COUNT_RE = re.compile(r'\s*\((?:\d[\d ]*)\)\s*$')

if __name__ == '__main__':
    args = sys.argv[1:]
    fill = None
    if '--kzn' in args:
        i = args.index('--kzn')
        fill = args[i + 1]
        del args[i:i + 2]
    fixes = CORRECTIONS
    if '--no-corrections' in args:
        args.remove('--no-corrections')
        fixes = None
    swaps = {}
    while '--replace' in args:
        i = args.index('--replace')
        lid, _, path = args[i + 1].partition('=')
        swaps[lid] = path
        del args[i:i + 2]
    if len(args) < 2 or args[0] not in SETS:
        sys.exit(__doc__)
    set_id = args[0]
    out = args[2] if len(args) > 2 else os.path.join(ROOT, 'data', set_id)
    try:
        cat = build(set_id, args[1], out, fill, swaps, fixes)
    except BuildError as e:
        sys.exit(f'build stopped: {e}')
    for m in cat['layers']:
        parts = len(m.get('parts', [])) or 1
        print(f"{m['theme']:11} {m['id']:22} {m['kind']:5} {m['count']:6} {m['bytes']/1024:9.0f} KB  {parts} file(s)")
    print('features', cat['features'], 'of', cat['source_features'], '| dropped outside', len(cat['dropped_outside']),
          '| islands', cat['islands_dropped'], '| contacts removed', cat['contacts_removed'],
          '| phones removed', cat['phones_removed'], '| placeholders', cat['placeholders_removed'])
    for lid, r in cat.get('replaced', {}).items():
        print(f"replaced {lid}: {r['features']} features from {r['source']} ({r['date']}) for the theme file's {r['theme_file_features']}")
    if cat.get('countries_corrected'):
        print('countries corrected', cat['countries_corrected'])
    if cat.get('kzn_fill'):
        print('KZN added', cat['kzn_fill']['added'], '| already in province files', cat['kzn_fill']['already_in_province_files'])
    sys.path.insert(0, os.path.join(ROOT, 'tools', 'tiles'))
    import tile
    tiled = tile.tile_set(out, SETS[set_id]['dp'])
    print('tiled: version', tiled['version'], '| areas dropped', len(tiled['degenerate_dropped']))
