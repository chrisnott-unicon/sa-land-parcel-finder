"""Build public procurement map layers (construction only) for the property viewer.

Inputs (all public):
  st2.json        eTenders awarded tenders (status=2) from
                  https://www.etenders.gov.za/Home/PaginatedTenderOpportunities?status=2
  restricted.json Parsed National Treasury Restricted Suppliers report (CSD register)
                  https://ocpo.treasury.gov.za/RestrictedSupplier/RestrictedSuppliersReport.pdf
  munis.json / irr.json / ao.json  Municipal Money API (municipaldata.treasury.gov.za)
  mun.geojson     geoBoundaries ZAF ADM3 (MDB 2020 local + metro boundaries, CC BY 3.0 IGO)
  ZA.txt          GeoNames postal places (CC BY 4.0)
  nom.json        Nominatim (OpenStreetMap, ODbL) cache for towns GeoNames missed

Outputs (EPSG:4326 GeoJSON):
  awards_construction.geojson, municipalities.geojson, restricted_suppliers.geojson,
  unplaced_awards.csv, excluded_awards.csv (award lines left out as not construction), build_meta.json

Award points: a place the description names (places.py), else the client municipality, else the tender town.
"""
import json, re, csv, collections, datetime as dt, sys, os
from shapely.geometry import shape, Point, mapping
from shapely.prepared import prep
from rules import SCOPE, out_of_scope, value_check, etype, supplier_name, scrub_contacts   # scope, value, enterprise-type and privacy rules
import places                                                                               # places named in descriptions

SRC = sys.argv[1] if len(sys.argv) > 1 else '.'
OUT = sys.argv[2] if len(sys.argv) > 2 else 'out'
os.makedirs(OUT, exist_ok=True)
P = lambda f: os.path.join(SRC, f)

# ---------- construction filter (same rule as the benchmark dashboard) ----------
CAT = re.compile(r'construct|civil engineering|services: (building|civil|electrical)', re.I)

def amt(s):
    if s is None: return None
    if isinstance(s, (int, float)): return float(s)
    x = re.sub(r'[^\d.,]', '', str(s))
    if not x: return None
    m = re.match(r'^(.*?)[.,](\d{1,2})$', x)
    try:
        return float(re.sub(r'[.,]', '', m.group(1)) + '.' + m.group(2)) if m else float(re.sub(r'[.,]', '', x))
    except ValueError:
        return None

CO = {'PTY', 'LTD', 'CC', 'THE', 'AND', 'TRADING', 'ENTERPRISE', 'ENTERPRISES', 'PROJECTS', 'HOLDINGS',
      'GROUP', 'JV', 'SA', 'T', 'A', 'INC'}
def cname(s):
    return ' '.join(w for w in re.sub(r'[^A-Z0-9 ]', ' ', (s or '').upper()).split() if w not in CO)

# ---------- municipalities ----------
MUN = {m['municipality.demarcation_code']: m for m in json.load(open(P('munis.json')))}
NAMEFIX = {'Big Five Hlabisa': 'KZN276', 'City of Cape Town': 'CPT', 'Dr Pixley Ka Isaka Seme': 'MP304',
           'Engcobo': 'EC137', 'Intsika Yethu': 'EC135', 'Mbizana': 'EC443', 'Mhlontlo': 'EC156',
           'Ubuhlebezwe': 'KZN434', 'Ventersdorp/Tlokwe': 'NW405', 'Chief Albert Luthuli': 'MP301',
           'Ekurhuleni': 'EKU', 'Greater Tubatse/Fetakgomo': 'LIM476', 'Khâi-Ma': 'NC067',
           'Lepele-Nkumpi': 'LIM355', 'Local Municipality of Madibeng': 'NW372',
           'Modimolle/Mookgophong': 'LIM368', 'Ngquza Hill': 'EC153', 'Nqutu': 'KZN242',
           'Sol Plaatjie': 'NC091', 'The Msunduzi': 'KZN225', 'Thembisile': 'MP315',
           # Names shared with municipalities disestablished in 2016; match the current one.
           'Mbombela': 'MP326', 'Naledi': 'NW392', 'Mahikeng': 'NW383'}
# Current names where Municipal Money still has the old one; munis.json is replaced every quarter, so rename here.
RENAME = {'NW383': 'Mahikeng'}
nk = lambda s: re.sub(r'[^a-z]', '', s.lower())
byname = {nk(m['municipality.name']): c for c, m in MUN.items() if m['municipality.category'] in ('A', 'B')}
G = json.load(open(P('mun.geojson')))
POLY = []
for f in G['features']:
    nm = f['properties']['shapeName']; geom = shape(f['geometry'])
    if nm == 'Emalahleni':
        code = 'EC136' if geom.centroid.y < -29 else 'MP312'
    else:
        code = NAMEFIX.get(nm) or byname.get(nk(nm))
    if not code: raise SystemExit(f'Unmatched boundary: {nm}')
    POLY.append((code, geom, prep(geom)))
PROVNAME = {c: MUN[c]['municipality.province_name'] for c, _, _ in POLY}
NAMES = {c: {MUN[c]['municipality.name'].split(' (')[0]} for c in PROVNAME}   # every name a client or register may use
for c, nm in RENAME.items():
    if c in MUN:
        MUN[c]['municipality.name'] = nm
        NAMES.setdefault(c, set()).add(nm)
REP = {c: g.representative_point() for c, g, _ in POLY}
def muni_of(lat, lon):
    pt = Point(lon, lat)
    for code, g, pg in POLY:
        if pg.contains(pt): return code
    return None

# ---------- client is a municipality? ----------
MNAMES = sorted(((nm, c) for c in PROVNAME for nm in NAMES[c]), key=lambda x: -len(x[0]))
def client_muni(client):
    cl = client or ''
    if not re.search(r'municipal|metro|city of', cl, re.I) or re.search(r'district', cl, re.I): return None
    for nm, c in MNAMES:
        if len(nm) > 3 and re.search(r'\b' + re.escape(nm) + r'\b', cl, re.I): return c
    return None

# ---------- geocoder ----------
GN = collections.defaultdict(list)
for l in open(P('ZA.txt'), encoding='utf-8'):
    p = l.rstrip('\n').split('\t')
    GN[p[2].strip().upper()].append((float(p[9]), float(p[10])))
NOM = json.load(open(P('nom.json'))) if os.path.exists(P('nom.json')) else {}
PROVFIX = {'KZN': 'KwaZulu-Natal', 'Kwazulu-Natal': 'KwaZulu-Natal'}
def geocode(town, prov):
    t = re.sub(r'\s+', ' ', (town or '')).strip().upper()
    if not t: return None
    cands = [(la, lo, 'GeoNames') for la, lo in GN.get(t, [])]
    if NOM.get(t): cands.append((NOM[t][0], NOM[t][1], 'OpenStreetMap'))
    best = None
    for la, lo, src in cands:
        c = muni_of(la, lo)
        if not c: continue
        ok = prov and PROVNAME.get(c, '').lower() == PROVFIX.get(prov, prov).lower()
        if ok: return la, lo, c, src, 'town'
        best = best or (la, lo, c, src, 'town (province differs from tender - check)')
    return best
PLACES = places.Places(GN, NOM, [(c, m['municipality.name']) for c, m in MUN.items()], muni_of, PROVNAME.get)

# ---------- restricted suppliers (CSD register) ----------
RS = json.load(open(P('restricted.json')))
RCO = [e for e in RS if re.match(r'\d{4}/\d{6}/\d{2}', e['reg'])]   # companies only: no ID numbers, no natural persons
for e in RCO:
    e['by'] = re.sub(r'\s*Generated on:.*$', '', e['by']).strip()
RIDX = {cname(e['name']): e for e in RCO}

# ---------- awards ----------
A = json.load(open(P('st2.json')))
today = dt.date.today().isoformat()

def date_check(d, closing):
    """Award date after the build date, or more than a year before the tender closed: probably a capture error."""
    if d > today: return True
    try:
        return d < (dt.date.fromisoformat((closing or '')[:10]) - dt.timedelta(days=365)).isoformat()
    except ValueError:
        return False
feats, unplaced, excluded, seen = [], [], [], set()
for r in A:
    if not CAT.search(r.get('category') or ''): continue
    desc = re.sub(r'\s+', ' ', scrub_contacts(r.get('description') or '')).strip()
    for a in (r.get('awards') or []):
        d = (a.get('date') or a.get('awardDate') or '')[:10]
        if d < '2023-12-01': continue
        win = supplier_name(a.get('company'))
        v = amt(a.get('amt') or a.get('tenderAmount'))
        if not v or v < 10000 or v > 2e10: continue
        key = (r['id'], win, v, d)
        if key in seen: continue          # eTenders repeats some award lines
        seen.add(key)
        why = out_of_scope(desc, win)
        if why:
            excluded.append({'tender_no': (r.get('tender_No') or '').strip(), 'client': (r.get('organ_of_State') or '').strip(),
                             'award_date': d, 'award_value': round(v, 2), 'supplier': win, 'rule': why, 'description': desc})
            continue
        rs = RIDX.get(cname(win))
        props = {
            'tender_id': r['id'], 'tender_no': (r.get('tender_No') or '').strip(),
            'description': desc,
            'category': r.get('category'), 'client': (r.get('organ_of_State') or '').strip(),
            'province': r.get('province'), 'town': (r.get('town') or '').strip(),
            'award_date': d, 'award_value': round(v, 2) if v else None,
            'supplier': win, 'enterprise_type': (a.get('etype') or a.get('enterpriseType') or '').strip() or None,
            'csd_restricted': bool(rs),
            'csd_restriction': ({'reason': rs['reason'], 'from': rs['frm'], 'to': rs['to'],
                                 'by': rs['by'], 'active': rs['frm'] <= today <= rs['to'],
                                 'restricted_after_award': rs['frm'] > d} if rs else None),
        }
        props['value_check'] = value_check(v, desc)
        props['date_check'] = date_check(d, r.get('closing_Date'))
        cm = client_muni(props['client'])
        props['client_municipality_code'] = cm
        gc = geocode(r.get('town'), r.get('province'))
        # A place the description names comes first: it is inside the client municipality, if there is one.
        dp = PLACES.locate(desc, r.get('province'), cm, r.get('town'), gc[:2] if gc else None)
        if dp:
            gc = dp[:3] + ('description', dp[4])
        elif cm and (not gc or gc[2] != cm):
            rp = REP[cm]; gc = (rp.y, rp.x, cm, 'client municipality', 'municipality (approximate point)')
        if not gc:
            unplaced.append(props); continue
        la, lo, code, src, prec = gc
        props.update({'municipality_code': code, 'municipality': MUN[code]['municipality.name'],
                      'location_basis': dp[3] if dp else 'Client municipality' if src == 'client municipality' else f'Tender town on eTenders ({src}); often the client office, not the site', 'location_precision': prec,
                      'place': dp[5] if dp else None})
        feats.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [round(lo, 5), round(la, 5)]},
                      'properties': props})

json.dump({'type': 'FeatureCollection', 'name': 'awards_construction', 'features': feats},
          open(os.path.join(OUT, 'awards_construction.geojson'), 'w'), ensure_ascii=False)
with open(os.path.join(OUT, 'unplaced_awards.csv'), 'w', newline='', encoding='utf-8') as fh:
    w = csv.writer(fh); cols = ['tender_no', 'client', 'province', 'town', 'award_date', 'award_value', 'supplier', 'description']
    w.writerow(cols); [w.writerow([u[c] for c in cols]) for u in unplaced]
with open(os.path.join(OUT, 'excluded_awards.csv'), 'w', newline='', encoding='utf-8') as fh:
    w = csv.writer(fh); cols = ['tender_no', 'client', 'award_date', 'award_value', 'supplier', 'rule', 'description']
    w.writerow(cols); [w.writerow([x[c] for c in cols]) for x in excluded]

# ---------- municipal polygons ----------
IRR = collections.defaultdict(dict)
for c in json.load(open(P('irr.json'))):
    IRR[c['demarcation.code']][c['financial_year_end.year']] = c['amount.sum']
AO = collections.defaultdict(dict)
for c in json.load(open(P('ao.json'))):
    AO[c['demarcation.code']][c['financial_year_end.year']] = c['opinion.label']
agg = collections.defaultdict(lambda: {'n': 0, 'v': 0.0, 'eme': 0.0, 'sup': collections.Counter(), 'rs': 0})
for f in feats + [{'properties': u} for u in unplaced]:
    p = f['properties']
    if not p.get('client_municipality_code') or p.get('value_check'): continue
    g = agg[p['client_municipality_code']]; v = p['award_value'] or 0
    g['n'] += 1; g['v'] += v; g['sup'][p['supplier']] += v
    if etype(p['enterprise_type']) == 'EME': g['eme'] += v
    if p['csd_restricted']: g['rs'] += 1
rby = collections.Counter()
for e in RCO:
    if 'municipal' not in e['by'].lower(): continue
    for nm, code in MNAMES:
        if len(nm) > 3 and re.search(r'\b' + re.escape(nm) + r'\b', e['by'], re.I):
            rby[code] += 1; e['by_code'] = code; break
mf = []
fy = lambda y: f'{y-1}/{str(y)[2:]}'
for code, geom, _ in POLY:
    m = MUN[code]; g = agg.get(code); irr = IRR.get(code, {}); ao = AO.get(code, {})
    yrs = sorted(irr)[-3:]; ly = max(ao) if ao else None
    if ly and ly < dt.date.today().year - 3:
        print(f'Check boundary {code} {m["municipality.name"]}: latest audit {ly}, possibly a disestablished municipality')
    top = g['sup'].most_common(1)[0] if g and g['sup'] else (None, 0)
    mf.append({'type': 'Feature', 'geometry': mapping(geom), 'properties': {
        'code': code, 'name': m['municipality.name'], 'province': m['municipality.province_name'],
        'category': 'Metro' if m['municipality.category'] == 'A' else 'Local',
        'own_awards_count': g['n'] if g else 0, 'own_awards_value': round(g['v'], 2) if g else 0,
        'own_awards_eme_share_pct': round(100 * g['eme'] / g['v'], 1) if g and g['v'] else None,
        'own_awards_top_supplier': top[0], 'own_awards_top_supplier_share_pct': round(100 * top[1] / g['v'], 1) if g and g['v'] else None,
        'own_awards_to_restricted_suppliers': g['rs'] if g else 0,
        'irregular_expenditure': {fy(y): round(irr[y], 2) for y in yrs if irr[y] is not None},
        'audit_outcome': ao.get(ly), 'audit_year': fy(ly) if ly else None,
        'suppliers_restricted_by_municipality': rby.get(code, 0),
        'municipal_money_url': f'https://municipalmoney.gov.za/profiles/municipality-{code}/'}})
json.dump({'type': 'FeatureCollection', 'name': 'municipalities', 'features': mf},
          open(os.path.join(OUT, 'municipalities.geojson'), 'w'), ensure_ascii=False)

# ---------- restricted suppliers layer ----------
cent = {code: geom.representative_point() for code, geom, _ in POLY}
rf = []
for e in RCO:
    c = e.get('by_code')
    rf.append({'type': 'Feature',
               'geometry': {'type': 'Point', 'coordinates': [round(cent[c].x, 5), round(cent[c].y, 5)]} if c else None,
               'properties': {'supplier': e['name'], 'registration_no': e['reg'], 'reason': e['reason'],
                              'from': e['frm'], 'to': e['to'], 'restricted_by': e['by'],
                              'active': e['frm'] <= today <= e['to'],
                              'location_basis': 'Restricting municipality' if c else 'No location (national/provincial body)'}})
json.dump({'type': 'FeatureCollection', 'name': 'restricted_suppliers', 'features': rf},
          open(os.path.join(OUT, 'restricted_suppliers.geojson'), 'w'), ensure_ascii=False)

meta = {'built': today, 'awards_placed': len(feats), 'awards_unplaced': len(unplaced),
        'awards_value_placed': round(sum((f['properties']['award_value'] or 0) for f in feats), 2),
        'awards_value_unplaced': round(sum((u['award_value'] or 0) for u in unplaced), 2),
        'awards_to_restricted': sum(f['properties']['csd_restricted'] for f in feats),
        'awards_date_check': sum(p['date_check'] for p in [f['properties'] for f in feats] + unplaced),
        'awards_value_check': sum(p['value_check'] for p in [f['properties'] for f in feats] + unplaced),
        'restricted_companies': len(RCO), 'restricted_with_location': sum(1 for f in rf if f['geometry']),
        'municipalities': len(mf), 'period_from': '2023-12-01',
        'awards_excluded_not_construction': len(excluded),
        'awards_value_excluded_not_construction': round(sum(x['award_value'] for x in excluded), 2),
        'awards_excluded_by_rule': {name: {'count': sum(x['rule'] == name for x in excluded),
                                           'value': round(sum(x['award_value'] for x in excluded if x['rule'] == name), 2)}
                                    for name, _ in SCOPE}}
json.dump(meta, open(os.path.join(OUT, 'build_meta.json'), 'w'), indent=1)
print(json.dumps(meta, indent=1))
