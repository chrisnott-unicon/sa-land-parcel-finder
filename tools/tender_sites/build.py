"""Build the project-site layers from a tender-library location bundle.

Input: the unzipped bundle (project_sites.geojson, project_sites_approximate.geojson,
project_elements.geojson, projects_status.csv), WGS84 points read from the tender
documents of each project.

Output, in data/tender_sites/:
  sites.json     GeoJSON, one anchor per project (located and approximate), with a "meta" member
  points.json    GeoJSON, every point read from the documents
  points.csv     the same points as a table
  projects.csv   every project in the bundle with its status, located or not

The bundle links each project to its folder on a private shared drive and its
contact details are copied from the documents; neither belongs on a public site,
so folder links are dropped, ids are hashed, and names and phone numbers are
removed from the point labels. The build stops if a count fails to reconcile or
a point falls outside South Africa's municipalities.

Run: python3 tools/tender_sites/build.py <bundle dir> [<out dir>]
"""
import csv, hashlib, json, os, re, sys, collections

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
MUNIS = os.path.join(ROOT, 'data', 'procurement', 'municipalities.json')

PHONE = re.compile(r'(?:\+27\s?|\b0)[1-8]\d[ -]?\d{3}[ -]?\d{4}\b')
EMAIL = re.compile(r'[\w.+-]+@[\w-]+(?:\.[\w-]+)+')
PERSON = re.compile(r'\b(?:Mr|Mrs|Ms|Miss|Dr|Prof)\.?\s+[A-Z]')
LINK = re.compile(r'https?://', re.I)

FREE_TEXT = {'label', 'raw', 'source_file'}
COAST_TOLERANCE = 0.01  # degrees, about 1 km

PROVINCES = ['Eastern Cape', 'Free State', 'Gauteng', 'KwaZulu-Natal', 'Limpopo', 'Mpumalanga',
             'North West', 'Northern Cape', 'Western Cape']


class BuildError(Exception):
    pass


def site_id(folder_id):
    """A stable public id that does not reveal the private folder it came from."""
    return hashlib.sha256(str(folder_id).encode()).hexdigest()[:10]


def province(name):
    s = re.sub(r'[\s-]+', ' ', str(name or '')).strip().lower()
    for p in PROVINCES:
        if re.sub(r'[\s-]+', ' ', p).lower() == s:
            return p
    return str(name).strip() if name else ''


def personal(s):
    return bool(s) and bool(PHONE.search(s) or EMAIL.search(s) or PERSON.search(s))


def clean_label(element, element_type):
    """The point's label without names or phone numbers: kept whole when clean, else the type alone."""
    return element_type if personal(element) else element


def clean_raw(s):
    """The coordinate text as published, with any phone number or e-mail address taken out."""
    if not s:
        return s
    return PHONE.sub('[number removed]', EMAIL.sub('[e-mail address removed]', s))


def r6(x):
    return round(float(x), 6)


def load(path):
    with open(path, encoding='utf-8') as fh:
        return json.load(fh)


class Municipalities:
    def __init__(self, path):
        from shapely.geometry import shape, Point
        from shapely.strtree import STRtree
        self.Point = Point
        fc = load(path)
        self.props = [f['properties'] for f in fc['features']]
        self.geoms = [shape(f['geometry']) for f in fc['features']]
        self.tree = STRtree(self.geoms)

    def at(self, lon, lat):
        """The municipality holding the point. The boundaries are simplified along the coast,
        so a point within COAST_TOLERANCE of one is taken as inside it."""
        pt = self.Point(lon, lat)
        for i in self.tree.query(pt, predicate='intersects'):
            return self.props[int(i)], False
        i = int(self.tree.nearest(pt))
        if self.geoms[i].distance(pt) <= COAST_TOLERANCE:
            return self.props[i], True
        return None, False


def build(src, out, munis_path=MUNIS):
    E = load(os.path.join(src, 'project_elements.geojson'))['features']
    S = load(os.path.join(src, 'project_sites.geojson'))['features']
    A = load(os.path.join(src, 'project_sites_approximate.geojson'))['features']
    with open(os.path.join(src, 'projects_status.csv'), encoding='utf-8-sig', newline='') as fh:
        status = list(csv.DictReader(fh))

    # ---- reconcile the bundle before anything is written
    counts = collections.Counter(r['status'] for r in status)
    if counts['Located from documents'] != len(S) or counts['Approximate only'] != len(A):
        raise BuildError(f'status table {dict(counts)} does not match {len(S)} located and {len(A)} approximate sites')
    if sum(int(f['properties']['points']) for f in S) != len(E):
        raise BuildError('site point counts do not add up to the points')
    located = {f['properties']['fid'] for f in S}
    if {f['properties']['project_id'] for f in E} != located:
        raise BuildError('points and located sites name different projects')
    if located & {f['properties']['project_id'] for f in A}:
        raise BuildError('a project is both located and approximate')
    ids = {}
    for fid in located | {f['properties']['project_id'] for f in A}:
        ids[fid] = site_id(fid)
    if len(set(ids.values())) != len(ids):
        raise BuildError('two projects share a public id')

    mz = Municipalities(munis_path)

    on_coast = []

    def place(lon, lat, what):
        m, coast = mz.at(lon, lat)
        if not m:
            raise BuildError(f'{what} at {lat}, {lon} is outside every South African municipality')
        if coast:
            on_coast.append(what)
        return m

    # ---- points
    scrubbed = 0
    muni_differs = 0
    points = []
    for f in E:
        p = f['properties']
        lon, lat = (r6(c) for c in f['geometry']['coordinates'][:2])
        m = place(lon, lat, f'point of {p["project"]}')
        label = clean_label(p['element'], p['element_type'])
        scrubbed += label != p['element']
        if p.get('municipality') and p['municipality'] != m['name']:
            muni_differs += 1
        props = {
            'site': ids[p['project_id']],
            'label': label,
            'type': p['element_type'],
            'raw': clean_raw(p['raw_text']),
            'crs': p['coord_system'],
            'confidence': p['confidence'],
            'source_file': p['source_file'],
            'source_page': p['source_page'],
            'from_drawing': bool(p['from_drawing']),
            'ocr': bool(p['ocr']),
            'municipality': m['name'],
            'municipality_code': m['code'],
            'province': province(m['province']),
        }
        if p.get('cape_datum_mentioned'):
            props['cape_datum'] = True
        points.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [lon, lat]}, 'properties': props})

    # ---- sites: located anchors, then approximate ones
    sites = []
    for f in S:
        p = f['properties']
        lon, lat = (r6(c) for c in f['geometry']['coordinates'][:2])
        m = place(lon, lat, f'site of {p["project"]}')
        sites.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [lon, lat]}, 'properties': {
            'id': ids[p['fid']], 'located': True,
            'project': p['project'], 'tender_no': p['tender_no'], 'client': p['client'],
            'library': p['library'], 'category': p['category'],
            'province': province(p['province']), 'town': p['town'] or '',
            'municipality': m['name'], 'municipality_code': m['code'],
            'points': int(p['points']), 'drawing_points': int(p['drawing_points'] or 0),
            'dropped_far': int(p['dropped_far'] or 0), 'refs_excluded': int(p['refs_excluded'] or 0),
            'flag': p['flag'] or '',
        }})
    for f in A:
        p = f['properties']
        lon, lat = (r6(c) for c in f['geometry']['coordinates'][:2])
        m = place(lon, lat, f'approximate site of {p["project"]}')
        sites.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [lon, lat]}, 'properties': {
            'id': ids[p['project_id']], 'located': False,
            'project': p['project'], 'tender_no': p['tender_no'], 'client': p['client'],
            'library': p['library'], 'category': p['category'],
            'province': province(p['province']),
            'municipality': m['name'], 'municipality_code': m['code'],
            'basis': re.sub(r'^APPROXIMATE:\s*', '', p['location_basis'] or ''),
        }})

    # ---- nothing private may leave the build (tender numbers look like phone numbers, so only free text is checked for those)
    for f in sites + points:
        for k, v in f['properties'].items():
            if isinstance(v, str) and (LINK.search(v) or EMAIL.search(v) or (k in FREE_TEXT and personal(v))):
                raise BuildError(f'{k} still holds a link, e-mail address, name or phone number: {v!r}')
            if isinstance(v, str) and any(fid in v for fid in ids):
                raise BuildError(f'{k} still holds a private folder id')

    crs = collections.Counter(p['properties']['crs'] for p in points)
    # The same site often appears in more than one tender, so points repeat across projects.
    same = collections.Counter(tuple(p['geometry']['coordinates']) for p in points)
    meta = {
        'source': 'Coordinates read from the tender documents of public-sector construction tenders',
        'compiled': '2026-12-06',
        'projects': len(status),
        'located': len(S),
        'approximate': len(A),
        'not_located': counts['Not located'],
        'points': len(points),
        'points_published_wgs84': sum(v for k, v in crs.items() if k.startswith('WGS84')),
        'points_converted_lo': sum(v for k, v in crs.items() if k.startswith('Hartebeesthoek94')),
        'points_zone_inferred': sum(v for k, v in crs.items() if 'zone inferred' in k),
        'points_from_drawings': sum(p['properties']['from_drawing'] for p in points),
        'points_ocr': sum(p['properties']['ocr'] for p in points),
        'points_cape_datum': sum(1 for p in points if p['properties'].get('cape_datum')),
        'points_repeating_another_project': sum(n - 1 for n in same.values() if n > 1),
        'confidence': dict(collections.Counter(p['properties']['confidence'] for p in points).most_common()),
        'points_dropped_far': sum(s['properties'].get('dropped_far', 0) for s in sites),
        'points_refs_excluded': sum(s['properties'].get('refs_excluded', 0) for s in sites),
        'labels_cleaned': scrubbed,
        'points_municipality_differs_from_bundle': muni_differs,
        'placed_by_coast_tolerance': len(on_coast),
        'sites_flagged': sum(1 for s in sites if s['properties'].get('flag')),
    }

    os.makedirs(out, exist_ok=True)

    def dump(name, obj):
        with open(os.path.join(out, name), 'w', encoding='utf-8') as fh:
            json.dump(obj, fh, ensure_ascii=False, separators=(',', ':'))
            fh.write('\n')

    dump('sites.json', {'type': 'FeatureCollection', 'meta': meta, 'features': sites})
    dump('points.json', {'type': 'FeatureCollection', 'features': points})

    by_id = {s['properties']['id']: s['properties'] for s in sites}
    with open(os.path.join(out, 'points.csv'), 'w', encoding='utf-8', newline='') as fh:
        w = csv.writer(fh)
        w.writerow(['project', 'tender_no', 'client', 'label', 'type', 'latitude', 'longitude', 'as_published', 'coordinate_system',
                    'confidence', 'source_file', 'source_page', 'from_drawing', 'ocr', 'municipality', 'province'])
        for f in points:
            p = f['properties']
            s = by_id[p['site']]
            lon, lat = f['geometry']['coordinates']
            w.writerow([s['project'], s['tender_no'], s['client'], p['label'], p['type'], lat, lon, p['raw'], p['crs'],
                        p['confidence'], p['source_file'], p['source_page'], 'yes' if p['from_drawing'] else 'no',
                        'yes' if p['ocr'] else 'no', p['municipality'], p['province']])

    with open(os.path.join(out, 'projects.csv'), 'w', encoding='utf-8', newline='') as fh:
        w = csv.writer(fh)
        w.writerow(['status', 'project', 'tender_no', 'client', 'library', 'category', 'province', 'town', 'points', 'drawing_points',
                    'latitude', 'longitude', 'municipality', 'flag'])
        order = {'Located from documents': 0, 'Approximate only': 1, 'Not located': 2}
        for r in sorted(status, key=lambda r: (order.get(r['status'], 3), r['library'], r['project'])):
            w.writerow([r['status'], r['project'], r['tender_no'], r['client'], r['library'], r['category'], province(r['province']),
                        r['town'], r['points'], r['drawing_points'], r['anchor_lat'], r['anchor_lon'], r['anchor_municipality'], r['flag']])
    return meta


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    try:
        meta = build(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'data', 'tender_sites'))
    except BuildError as e:
        sys.exit(f'build stopped: {e}')
    print(json.dumps(meta, indent=1))
