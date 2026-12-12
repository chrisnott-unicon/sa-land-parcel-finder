"""Provinces and districts of the 16 SADC states from OCHA's COD-AB, for build.py --replace.

The SADC theme file's admin level 1 layer is Natural Earth's, which is out of date: it still has
DR Congo's 11 provinces of before 2015 (there are 26) and Malawi's districts in place of its
regions. OCHA's Common Operational Datasets of administrative boundaries (COD-AB) are the
boundaries the UN and aid agencies use, each from the country's own source (Stats SA and the MDB
for South Africa, for example) with stable p-codes. HDX publishes them under CC BY-IGO.

This reads each state's COD-AB from HDX and writes two files:
  - regions.geojson: admin level 1 (provinces and regions), in place of Natural Earth's;
  - districts.geojson: admin level 2, a layer the theme file lacks. South Africa is left out: its
    districts are in the national and KwaZulu-Natal sets. A state whose COD-AB stops at level 1
    has no districts.
Each feature keeps its p-code, the date its boundaries took effect, and the national source.
Geometry is simplified to about 2,5 m here; build.py simplifies to the set's 10 m.

The downloads are 0,5 to 85 MB per state, 0,8 GB in all. Each goes in its own folder under
<download dir> and is read as data only; a file already there at the published size is reused.

Run: python3 -I tools/sa/sadc_codab.py <download dir> <out dir> <read date, YYYY-MM-DD>
"""
import datetime, json, os, sys, urllib.request, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from build import simplify  # noqa: E402

API = 'https://data.humdata.org/api/3/action/package_show?id=cod-ab-'
HDX = 'https://data.humdata.org/organization/ocha-fiss'
# ISO 3166 alpha-3 -> the name the SADC layers use for that member state.
STATES = {
    'AGO': 'Angola', 'BWA': 'Botswana', 'COM': 'Comoros', 'COD': 'DR Congo', 'SWZ': 'Eswatini', 'LSO': 'Lesotho',
    'MDG': 'Madagascar', 'MWI': 'Malawi', 'MUS': 'Mauritius', 'MOZ': 'Mozambique', 'NAM': 'Namibia', 'SYC': 'Seychelles',
    'ZAF': 'South Africa', 'TZA': 'Tanzania', 'ZMB': 'Zambia', 'ZWE': 'Zimbabwe',
}
NO_DISTRICTS = {'ZAF'}
TOL, DP = 0.000025, 5


def fetch_json(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        return json.load(r)


def download(url, path, size):
    if os.path.exists(path) and os.path.getsize(path) == size:
        return
    tmp = path + '.part'
    with urllib.request.urlopen(url, timeout=120) as r, open(tmp, 'wb') as fh:
        while True:
            block = r.read(1 << 20)
            if not block:
                break
            fh.write(block)
    if os.path.getsize(tmp) != size:
        raise SystemExit(f'{url}: {os.path.getsize(tmp)} bytes, HDX lists {size}')
    os.replace(tmp, path)


def text(v):
    return str(v).strip() if v not in (None, '') else ''


def feature(f, level, iso, source):
    p = f['properties']
    g = simplify(f['geometry'], TOL, DP) if f.get('geometry') else None
    if not g or not g['coordinates']:
        return None
    a = f'adm{level}'
    props = {'name': text(p.get(f'{a}_name'))}
    others = [text(p.get(f'{a}_name{i}')) for i in (1, 2, 3)]
    others = [o for o in others if o and o != props['name']]
    if others:
        props['Other names'] = '; '.join(others)
    if text(p.get(f'{a}_type')):
        props['Type'] = text(p.get(f'{a}_type'))
    props['P-code'] = text(p.get(f'{a}_pcode'))
    if level == 2:
        props['Region / province'] = text(p.get('adm1_name'))
    props['Country'] = STATES[iso]
    if text(p.get('valid_from')):
        props['Valid from'] = text(p.get('valid_from'))
    props['Boundary source'] = source
    return {'type': 'Feature', 'geometry': g, 'properties': props}


def main(argv):
    if len(argv) != 3:
        sys.exit(__doc__)
    dl, out, read = argv
    datetime.date.fromisoformat(read)
    os.makedirs(out, exist_ok=True)
    levels = {1: [], 2: []}
    countries = []
    for iso, name in STATES.items():
        meta = fetch_json(API + iso.lower())['result']
        res = next(r for r in meta['resources'] if r['format'] == 'GeoJSON')
        folder = os.path.join(dl, iso.lower())
        os.makedirs(folder, exist_ok=True)
        path = os.path.join(folder, f'{iso.lower()}_admin_boundaries.geojson.zip')
        download(res['url'], path, int(res['size']))
        source = text(meta.get('dataset_source'))
        counts = {}
        with zipfile.ZipFile(path) as z:
            for level in (1, 2):
                if level == 2 and iso in NO_DISTRICTS:
                    continue
                member = next((m for m in z.namelist() if m.endswith(f'_admin{level}.geojson')), None)
                if member is None:
                    print(f'{iso}: no admin level {level} in the COD-AB')
                    continue
                with z.open(member) as fh:
                    feats = json.load(fh)['features']
                kept = [x for x in (feature(f, level, iso, source) for f in feats) if x]
                if len(kept) != len(feats):
                    print(f'{iso} admin{level}: {len(feats) - len(kept)} features without geometry left out')
                levels[level] += kept
                counts[f'admin{level}'] = len(kept)
        countries.append({'iso3': iso, 'name': name, 'dataset': f'https://data.humdata.org/dataset/{meta["name"]}',
                          'source': source, 'dataset_date': meta.get('dataset_date'), 'licence': meta.get('license_id'),
                          'file_modified': (res.get('last_modified') or '')[:10], **counts})
        print(f'{iso} {name}: {counts}')
    stamp = datetime.date.fromisoformat(read).strftime('%-d %b %Y')
    for level, fname, title in ((1, 'regions.geojson', 'Provinces and regions (OCHA COD-AB)'),
                                (2, 'districts.geojson', 'Districts (OCHA COD-AB)')):
        doc = {'type': 'FeatureCollection', 'source_name': title, 'source_url': HDX,
               'date': f'OCHA COD-AB, read {stamp}', 'credit': 'OCHA COD-AB via HDX (CC BY-IGO)',
               'note': 'Boundaries take effect on different dates in each state (see Valid from)',
               'countries': countries, 'features': levels[level]}
        with open(os.path.join(out, fname), 'w', encoding='utf-8') as fh:
            json.dump(doc, fh, ensure_ascii=False, separators=(',', ':'))
            fh.write('\n')
        print(f'{fname}: {len(levels[level])} features')


if __name__ == '__main__':
    main(sys.argv[1:])
