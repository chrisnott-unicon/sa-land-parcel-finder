"""Read the KwaZulu-Natal part of the national layers that come from national services.

The national set (tools/sa/build.py) is built from one file set per province outside
KwaZulu-Natal, so its Eskom, GCCA, renewable energy, post office, SASSA and 1:50 000 dam
layers stopped at the KZN border, although each of them comes from a national service.
This reads each service over KwaZulu-Natal and writes what it finds there as GeoJSON, with
the attribute names and number formats of the province files, for
"build.py sa <folder> --kzn <this output>" to add as the part "kzn". The build drops any
feature a province file already holds (a line or area that crosses a border is whole in
each file it touches).

Input: the folder of KZN theme files (tools/kzn/build.py's input), for the province outline
and for the district and local municipality each point or area lies in, named as the
province files name them.
Output: <out>/<layer id>.geojson, <out>/province.geojson (the outline), and <out>/about.json
with the services, the date read and the counts.

Run: python3 tools/sa/kzn_fill.py <KZN .kmz folder> <out folder>
"""
import datetime, glob, json, os, sys, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
import build as sa_build  # noqa: E402  the national build: its KZN parsing helpers

kzn = sa_build.kzn

ESKOM = 'https://services8.arcgis.com/ZhTpwEGNVUBxG9VW/arcgis/rest/services'
REEA = 'https://dffeportal.environment.gov.za/hosting/rest/services/REEA/SA_REEA/MapServer'
NAME_MAX = 120   # the province files cut project titles at this length
PAGE = 1000      # the smallest page any of these services allows


def num(v):
    """'10 474' style: thousands set off by a space, as the province files print counts."""
    return f'{int(round(float(v))):,}'.replace(',', ' ')


def flt(v):
    """GCCA figures as the province files print them: as published, but always with a decimal."""
    return str(float(v))


def clean(v):
    return '' if v is None else str(v).strip()


def eskom_line(p):
    return {'name': clean(p.get('OHL_DESCRIPTION')), 'Voltage (kV)': clean(p.get('VOLTAGE')),
            'Status': clean(p.get('STATUS')), 'Eskom PSID': clean(p.get('OHL_PSID'))}


LAYERS = {
    'mts-lines': {'url': f'{ESKOM}/Main_Transmission_System_Lines/FeatureServer/9', 'map': eskom_line, 'muni': False},
    'hv-lines': {'url': f'{ESKOM}/High_Voltage_Transmission_Lines/FeatureServer/10', 'map': eskom_line, 'muni': False},
    'mts-substations': {
        'url': f'{ESKOM}/Main_Transmission_System_Stations/FeatureServer/2',
        'map': lambda p: {'name': clean(p.get('DESCRIPTIO')), 'Type': clean(p.get('TYPE')),
                          'Voltage (kV)': clean(p.get('VOLTAGE')), 'Status': clean(p.get('STATUS'))}},
    'gcca': {
        'url': 'https://services.arcgis.com/YRCamkWhTj3BDxHv/arcgis/rest/services/MTS_Subs2022/FeatureServer/0',
        'map': lambda p: {
            'name': clean(p.get('Substati_1')), 'Supply area': clean(p.get('Supply_Are')),
            'Transformation (kV)': clean(p.get('Transforme')), 'No. of transformers': clean(p.get('NoOfTrfrs')),
            'Transformer size (MVA)': clean(p.get('TrfrSizeMV')), 'Installed transformation (MVA)': clean(p.get('InstalledT')),
            'Status': clean(p.get('Status')), 'GCCA LightLoad': flt(p['LightLoad']), 'GCCA MVLimitLL2': flt(p['MVLimitLL2']),
            'GCCA HVLimitLL2': flt(p['HVLimitLL2']), 'GCCA HVAreaLimi': flt(p['HVAreaLimi']), 'GCCA CLNLimitLL': clean(p.get('CLNLimitLL')),
            'Note': 'GCCA field names kept as published; check the Eskom GCCA 2022 report before relying on capacities'}},
    'reea': {
        'url': [f'{REEA}/{i}' for i in range(9)],
        # Applicant names are left out (POPIA), as in the province files.
        'map': lambda p: {
            'name': clean(p.get('PROJ_TITLE'))[:NAME_MAX].strip(), 'Technology': clean(p.get('TECHNOLOGY')),
            'Capacity (MW)': clean(p.get('MEGAWATT')), 'EIA process': clean(p.get('EIA_PROCES')),
            'Application received': clean(p.get('APP_RECEIV')), 'DFFE reference': clean(p.get('DEA_REF')),
            'NEAS reference': clean(p.get('NEAS_REF')), 'EAP': clean(p.get('EAP')),
            'Note': 'Application sites, not built plants. Applicant names removed (POPIA).'}},
    'post-offices': {
        'url': 'https://services7.arcgis.com/jbdCPRrwkIrZb0KZ/arcgis/rest/services/Post_Offices/FeatureServer/0',
        'map': lambda p: {'name': clean(p.get('Name'))}},
    'sassa': {
        'url': 'https://services7.arcgis.com/jbdCPRrwkIrZb0KZ/arcgis/rest/services/SASSA_Pay_Points/FeatureServer/0',
        'map': lambda p: {'name': clean(p.get('Name')),
                          **({'Beneficiaries': num(p['number_of_beneficiaries'])} if p.get('number_of_beneficiaries') is not None else {})}},
    'dams-50k': {
        'url': 'https://services3.arcgis.com/QdLJLZBqzVAhCil8/arcgis/rest/services/DWS_Dams_50k/FeatureServer/0',
        # The province files hold dams of 2 ha and more that carry a name or a DWS number.
        'where': "Hectares >= 2 AND Dam_Name IS NOT NULL AND Dam_Name <> ' ' AND Dam_Name <> ''",
        'need_name': True,
        'map': lambda p: {
            'name': clean(p.get('Dam_Name')), 'Class': clean(p.get('Dam_Class')),
            'Area (ha)': f'{float(p["Hectares"]):.1f}'.replace('.', ','), 'Quaternary catchment': clean(p.get('Quat_No')),
            '1:50 000 sheet': clean(p.get('Mapsheet50')), 'Map year': clean(p.get('Year_OfPUB')),
            **({'River': clean(p['Riv_Name'])} if clean(p.get('Riv_Name')) else {})}},
}


def get(url, params, tries=4):
    q = url + '/query?' + urllib.parse.urlencode(params)
    for i in range(tries):
        try:
            with urllib.request.urlopen(q, timeout=180) as r:
                d = json.load(r)
            if 'error' in d:
                raise RuntimeError(f'{url}: {d["error"]}')
            return d
        except (OSError, ValueError) as e:
            if i == tries - 1:
                raise
            print(f'  retry after {e}', file=sys.stderr)
            time.sleep(5 * (i + 1))


def read(url, box, where):
    """Every feature of a layer that meets the box, in pages."""
    feats, off = [], 0
    while True:
        d = get(url, {'where': where, 'geometry': ','.join(map(str, box)), 'geometryType': 'esriGeometryEnvelope',
                      'inSR': 4326, 'spatialRel': 'esriSpatialRelIntersects', 'outFields': '*', 'outSR': 4326,
                      'f': 'geojson', 'resultOffset': off, 'resultRecordCount': PAGE})
        fs = d.get('features', [])
        feats += fs
        more = d.get('exceededTransferLimit') or d.get('properties', {}).get('exceededTransferLimit')
        if not fs or (len(fs) < PAGE and not more):
            return feats
        off += len(fs)


def boundaries(kmz_folder):
    """The KZN outline, and the districts and local municipalities as the province files name them."""
    from shapely.geometry import shape
    files = sorted(glob.glob(os.path.join(kmz_folder, '*.kmz')))
    outline, districts, locals_ = None, [], []
    for fn in files:
        root = kzn.read_kml(fn)
        for path, pm in kzn.placemarks(root, []):
            if len(path) < 2:
                continue
            folder = path[1]
            if not (folder.startswith('Province') or folder.startswith('District municipalities') or folder.startswith('Local municipalities')):
                continue
            nm = kzn.text(pm.find(kzn.NS + 'name').text)
            g = shape(kzn.geometry(pm)).buffer(0)
            if folder.startswith('Province'):
                outline = g
            elif folder.startswith('District'):
                districts.append((sa_build.COUNT_RE.sub('', nm).rsplit(' (', 1)[0], g))   # "Amajuba (DC25)" -> "Amajuba"
            else:
                locals_.append((nm, g))
        if outline is not None and districts and locals_:
            break
    if outline is None or len(districts) != 11 or len(locals_) != 44:
        raise SystemExit(f'KZN boundaries not found in {kmz_folder}: outline {outline is not None}, {len(districts)} districts, {len(locals_)} local municipalities')
    return outline, districts, locals_


def main(kmz_folder, out):
    from shapely.geometry import shape
    outline, districts, locals_ = boundaries(kmz_folder)
    from shapely.prepared import prep
    inside = prep(outline)
    pad = 0.01
    x0, y0, x1, y1 = outline.bounds
    box = [round(x0 - pad, 4), round(y0 - pad, 4), round(x1 + pad, 4), round(y1 + pad, 4)]
    os.makedirs(out, exist_ok=True)
    # The outline, for the build's check that every KZN feature lies in or near KZN.
    from shapely.geometry import mapping
    with open(os.path.join(out, 'province.geojson'), 'w', encoding='utf-8') as fh:
        json.dump({'type': 'FeatureCollection', 'features': [{'type': 'Feature', 'properties': {'name': 'KwaZulu-Natal'},
                   'geometry': mapping(outline.simplify(0.0005))}]}, fh)
    about = {'read': datetime.date.today().isoformat(), 'box': box, 'layers': {}}
    for lid, cfg in LAYERS.items():
        urls = cfg['url'] if isinstance(cfg['url'], list) else [cfg['url']]
        raw = []
        for u in urls:
            raw += read(u, box, cfg.get('where', '1=1'))
        feats = []
        for f in raw:
            if not f.get('geometry'):
                continue
            g = shape(f['geometry'])
            if g.is_empty or not inside.intersects(g):
                continue
            props = {k: v for k, v in cfg['map'](f['properties']).items() if v != ''}
            if cfg.get('need_name') and not props.get('name'):
                continue
            if cfg.get('muni', True):
                at = g if g.geom_type == 'Point' else g.representative_point()
                d = next((n for n, a in districts if a.contains(at)), None)
                m = next((n for n, a in locals_ if a.contains(at)), None)
                if d is None or m is None:
                    # An area that only reaches into KZN: its point lies in the next province.
                    at = (g.buffer(0) if g.geom_type != 'Point' else g).intersection(outline).representative_point()
                    d = next((n for n, a in districts if a.contains(at)), None)
                    m = next((n for n, a in locals_ if a.contains(at)), None)
                if d:
                    props['District'] = d
                if m:
                    props['Local municipality'] = m
            feats.append({'type': 'Feature', 'geometry': f['geometry'], 'properties': props})
        with open(os.path.join(out, f'{lid}.geojson'), 'w', encoding='utf-8') as fh:
            json.dump({'type': 'FeatureCollection', 'features': feats}, fh, ensure_ascii=False)
        about['layers'][lid] = {'source': urls, 'read_in_box': len(raw), 'in_kzn': len(feats)}
        print(f'{lid:16} {len(raw):6} in the box, {len(feats):6} in KZN')
    with open(os.path.join(out, 'about.json'), 'w', encoding='utf-8') as fh:
        json.dump(about, fh, indent=1)


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
