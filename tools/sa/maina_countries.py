"""Find health facilities the SADC theme file put in the wrong country, for build.py.

The theme file's compiler gave each facility of Maina et al. (2019) the country and region its point
falls in on a coarse outline, so clinics a few kilometres from a border were filed under the
neighbour: Lomahasha Clinic (Eswatini) under Mozambique, Botswana's health posts along the
Molopo under South Africa, and so on. Maina's own records say which ministry's list each facility
came from. This reads them from the Esri service the theme file cites and writes, for every facility
whose country differs, the country and region (Admin1) of the source record.

Input: a build of the SADC set made with build.py --no-corrections (its health/*.json files).
A corrected build has nothing left to correct, so the script stops if it finds no correction.
Output: tools/sa/sadc_corrections.json, which build.py applies.

Run: python3 tools/sa/maina_countries.py <SADC build folder> [<out.json>] [--date YYYY-MM-DD]
"""
import collections, datetime, json, os, sys, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
SERVICE = 'https://services7.arcgis.com/jbdCPRrwkIrZb0KZ/arcgis/rest/services/Nature_HST_Health_Care_Facilities/FeatureServer/0'
# Maina's country names -> the names the SADC layers use.
NAMES = {'Democratic Republic of the Congo': 'DR Congo', 'eSwatini': 'Eswatini', 'Zanzibar': 'Tanzania'}
SOURCE_COUNTRIES = ['Angola', 'Botswana', 'Comoros', 'Democratic Republic of the Congo', 'eSwatini', 'Lesotho', 'Madagascar',
                    'Malawi', 'Mauritius', 'Namibia', 'Seychelles', 'South Africa', 'Tanzania', 'Zanzibar', 'Zambia', 'Zimbabwe']


def pull():
    where = 'Country IN (%s)' % ','.join("'%s'" % c for c in SOURCE_COUNTRIES)
    rows, offset = [], 0
    while True:
        q = urllib.parse.urlencode({'f': 'json', 'where': where, 'outFields': 'FID,Country,Admin1,Facility_n,Lat,Long', 'returnGeometry': 'false',
                                    'orderByFields': 'FID', 'resultOffset': offset, 'resultRecordCount': 2000})
        with urllib.request.urlopen(f'{SERVICE}/query?{q}', timeout=120) as r:
            j = json.load(r)
        if 'error' in j:
            raise SystemExit(f'service error: {j["error"]}')
        got = [f['attributes'] for f in j['features']]
        rows += got
        offset += len(got)
        if not got or not j.get('exceededTransferLimit'):
            return rows


def key(name, lon, lat):
    return ((name or '').strip().lower(), round(lon, 3), round(lat, 3))


def corrections(features, source):
    """Facilities matched to one source record by name and position (to about 100 m) whose country differs."""
    by = collections.defaultdict(list)
    for r in source:
        if r['Lat'] is not None and r['Long'] is not None:
            by[key(r['Facility_n'], r['Long'], r['Lat'])].append(r)
    out, unmatched = [], 0
    for f in features:
        lon, lat = f['geometry']['coordinates']
        p = f['properties']
        hits = by.get(key(p.get('name'), lon, lat), [])
        if len({(h['Country'], h['Admin1']) for h in hits}) != 1:
            unmatched += 1
            continue
        h = hits[0]
        country = NAMES.get(h['Country'], h['Country'])
        if country != p.get('Country'):
            out.append({'name': p.get('name'), 'lon': lon, 'lat': lat, 'was': p.get('Country'), 'Country': country,
                        'Region / province': h['Admin1'], 'source_fid': h['FID']})
    out.sort(key=lambda c: (c['was'] or '', c['Country'], c['name']))
    return out, unmatched


def main(argv):
    date = datetime.date.today().isoformat()
    if '--date' in argv:
        i = argv.index('--date')
        date = argv[i + 1]
        del argv[i:i + 2]
    if not argv:
        sys.exit(__doc__)
    folder = os.path.join(argv[0], 'health')
    out = argv[1] if len(argv) > 1 else os.path.join(HERE, 'sadc_corrections.json')
    features = [f for fn in sorted(os.listdir(folder)) for f in json.load(open(os.path.join(folder, fn), encoding='utf-8'))['features']]
    found, unmatched = corrections(features, pull())
    if not found:
        sys.exit('No corrections found. Is this a build made with --no-corrections? The corrections file is unchanged.')
    doc = {
        'about': 'Countries and regions of SADC health facilities that the theme file filed under a neighbouring state, '
                 'corrected from the source records of Maina et al. (2019). Written by tools/sa/maina_countries.py; build.py applies them.',
        'source': SERVICE,
        'read': date,
        'health': found,
    }
    with open(out, 'w', encoding='utf-8') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write('\n')
    print(f'{len(found)} corrections of {len(features)} facilities; {unmatched} not matched to one source record')
    for (was, now), n in collections.Counter((c['was'], c['Country']) for c in found).most_common():
        print(f'  {was} -> {now}: {n}')


if __name__ == '__main__':
    main(sys.argv[1:])
