"""Copy the built procurement layers into the website's data folder.

Usage: python3 publish.py <build_layers output dir> <src dir> <site data dir>
       python3 publish.py out src ../../data/procurement

- Writes .json names so GitHub Pages serves them compressed.
- Rounds coordinates to 5 decimals (about 1 m), which is finer than the
  boundaries' own accuracy and halves the municipal file.
- Corrects two boundaries that build_layers.py before 6 Dec 2026 matched to
  municipalities disestablished in 2016 (Mbombela MP322 -> MP326 and Naledi
  FS164 -> NW392). The fixed build_layers.py no longer produces them, so this
  step then changes nothing.
"""
import json, os, shutil, sys, datetime as dt
from rules import has_contacts

BUILD, SRC, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(OUT, exist_ok=True)
load = lambda d, f: json.load(open(os.path.join(d, f), encoding='utf-8'))

FIX = {'MP322': 'MP326', 'FS164': 'NW392'}
MUN = {m['municipality.demarcation_code']: m for m in load(SRC, 'munis.json')}
IRR, AO = {}, {}
for c in load(SRC, 'irr.json'):
    IRR.setdefault(c['demarcation.code'], {})[c['financial_year_end.year']] = c['amount.sum']
for c in load(SRC, 'ao.json'):
    AO.setdefault(c['demarcation.code'], {})[c['financial_year_end.year']] = c['opinion.label']
fy = lambda y: f'{y-1}/{str(y)[2:]}'


def rnd(c):
    return [rnd(x) for x in c] if isinstance(c[0], list) else [round(c[0], 5), round(c[1], 5)]


def write(name, obj):
    with open(os.path.join(OUT, name), 'w', encoding='utf-8') as fh:
        json.dump(obj, fh, ensure_ascii=False, separators=(',', ':'))


fixed = []
munis = load(BUILD, 'municipalities.geojson')
for f in munis['features']:
    f['geometry']['coordinates'] = rnd(f['geometry']['coordinates'])
    p = f['properties']
    new = FIX.get(p['code'])
    if not new:
        continue
    m, irr, ao = MUN[new], IRR.get(new, {}), AO.get(new, {})
    ly = max(ao) if ao else None
    fixed.append(f"{p['code']} {p['name']} -> {new} {m['municipality.name']}")
    p.update({'code': new, 'name': m['municipality.name'], 'province': m['municipality.province_name'],
              'irregular_expenditure': {fy(y): round(irr[y], 2) for y in sorted(irr)[-3:] if irr[y] is not None},
              'audit_outcome': ao.get(ly), 'audit_year': fy(ly) if ly else None,
              'municipal_money_url': f'https://municipalmoney.gov.za/profiles/municipality-{new}/'})
write('municipalities.json', munis)

prov = {f['properties']['code']: f['properties']['province'].lower() for f in munis['features']}
awards = load(BUILD, 'awards_construction.geojson')
for f in awards['features']:
    p = f['properties']
    new = FIX.get(p['municipality_code'])
    if new:
        p['municipality_code'], p['municipality'] = new, MUN[new]['municipality.name']
        if p['location_precision'].startswith('town') and (p['province'] or '').lower() == prov[new]:
            p['location_precision'] = 'town'
# Officials' phone numbers and e-mail addresses in notices are scrubbed by the build; publish nothing if one got through.
leaks = [p['tender_no'] for f in awards['features'] for p in [f['properties']]
         if any(has_contacts(p.get(k)) for k in ('description', 'client', 'supplier', 'town'))]
if leaks:
    sys.exit(f'publish: contact details left in awards {leaks[:5]}; nothing written')
write('awards.json', awards)

write('restricted.json', load(BUILD, 'restricted_suppliers.geojson'))
for name in ('unplaced_awards.csv', 'excluded_awards.csv'):
    shutil.copy(os.path.join(BUILD, name), os.path.join(OUT, name))
meta = load(BUILD, 'build_meta.json')
meta['published'] = dt.date.today().isoformat()
# The site and the SEO pages date the data by 'updated'. update.py sets it again only when a layer changed.
meta['updated'] = meta['published']
meta['corrections'] = fixed
write('meta.json', meta)
print('\n'.join(fixed) or 'no corrections needed')
