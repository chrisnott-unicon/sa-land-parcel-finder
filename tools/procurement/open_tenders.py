"""Publish the construction tenders that are open for bids on eTenders.

    python3 open_tenders.py                  fetch, build and publish
    python3 open_tenders.py --no-nominatim   the same, placing towns from GeoNames and nom.json only

update.py runs it at the end of the daily job. A failure there is noted in the run summary and the
published files stay as they were.

Source: the eTenders feed update.py reads for awards (www.etenders.gov.za/Home/TenderFilter/), with
status=1, the tenders eTenders lists as advertised, in the construction categories. The OCDS API
(ocds-api.etenders.gov.za) cannot be used: its releases have no category, province, town, status or
briefing (see README.md, Open tenders).

Writes, in data/procurement/, and only when the tenders differ from the published ones:
  open_tenders.json           GeoJSON points, one per open tender, with a "meta" member
  open_tenders_unplaced.csv   open tenders that could not be placed
  open_tenders_excluded.csv   open tenders in the construction categories left out by the scope rules in rules.py

Exit codes when run on its own: 0 done, 2 the source failed or returned nothing, 4 the build failed.
"""
import collections, csv, datetime as dt, json, os, re, shutil, sys, tempfile, time, urllib.parse

import places as described
import rules
import update

FILES = ['open_tenders.json', 'open_tenders_unplaced.csv', 'open_tenders_excluded.csv']
MUNIS = os.path.join(update.SITE, 'municipalities.json')
# eTenders gives local times without an offset, and the OCDS API labels the same times "Z".
SAST = dt.timezone(dt.timedelta(hours=2), 'SAST')
ETENDERS = 'https://www.etenders.gov.za/'
OPPORTUNITIES = ETENDERS + 'Home/opportunities?id=1'

EMAIL = re.compile(r'[\w.+-]+@[\w-]+(?:\.[\w-]+)+')
# Not next to a word, "/" or "-", so SANRAL contract numbers such as N.012-016-2026/1 are not taken for one.
PHONE = re.compile(r'(?<![\w/-])(?:(?:\+27 ?|0)[1-8]\d|\(0[1-8]\d\))[ -]?\d{3}[ -]?\d{4}(?![\w/-])')
PERSON = re.compile(r'\b(?:Mr|Mrs|Ms|Miss|Dr|Prof|MR|MRS|MS|MISS|DR|PROF)\.?\s+[A-Z]')
# Places named after people ("1 Dr Pixley Ka Isaka Seme Road") and Teams meetings are not a contact's name.
NOT_PERSON = re.compile(r'\b(?:Mr|Mrs|Ms|Miss|Dr|Prof)\.?(?:\s+[A-Z][\w\'.-]*){1,5}\s+(?:Road|Rd|Street|Str|St|Avenue|Ave|'
                        r'Drive|Boulevard|Hospital|School|High|Primary|Secondary|College|Hall|Building|Centre|Center|'
                        r'Stadium|Clinic|Library|House|Complex|Campus|Park)\b|\bMs\.? Teams\b', re.I)
CONTACT_KEY = re.compile(r'contact|mail|phone|tel|fax|user|person', re.I)
NONE_GIVEN = {'', 'N/A', 'NA', 'NONE', 'NULL', 'TBA', 'TBC', 'NOT APPLICABLE'}
GUID = re.compile(r'^[0-9a-fA-F-]{36}$')

FEATURE_KEYS = ['tender_id', 'tender_no', 'description', 'category', 'method', 'client', 'province', 'town', 'published',
                'closing', 'briefing', 'cidb_grade', 'etenders_url', 'documents']
UNPLACED_COLS = ['tender_no', 'client', 'province', 'town', 'category', 'closing', 'description']
EXCLUDED_COLS = ['tender_no', 'client', 'province', 'town', 'category', 'closing', 'rule', 'description']


class BuildError(Exception): pass


# ------------------------------------------------------------------ parsing

def ws(s):
    return re.sub(r'\s+', ' ', s or '').strip()


def scrub(s):
    """Free text with e-mail addresses and phone numbers taken out: descriptions quote them, often with a name."""
    return PHONE.sub('[number removed]', EMAIL.sub('[e-mail address removed]', ws(s)))


def given(s):
    s = ws(s)
    return s if s.strip(' .-').upper() not in NONE_GIVEN else None


def named(s):
    """A person's name left in the text: a title followed by a capital, unless it names a place."""
    return bool(s) and bool(PERSON.search(NOT_PERSON.sub('', s)))


def sast(s):
    """An eTenders time as SAST, or None. Any offset is ignored: the site gives none and OCDS's "Z" is wrong."""
    m = re.match(r'(\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?)', s or '')
    if not m:
        return None
    try:
        t = dt.datetime.fromisoformat(m.group(1))
    except ValueError:
        return None
    return t.replace(tzinfo=SAST) if t.year >= 2000 else None


def iso(t):
    return t.isoformat() if t else None


def venue(s):
    v = given(scrub(s))
    return None if named(v) else v


def doc_url(d):
    """The eTenders download link of a tender document, in the form the OCDS API publishes it."""
    blob, ext = str(d.get('supportDocumentID') or ''), str(d.get('extension') or '')
    if not GUID.match(blob) or not re.fullmatch(r'\.\w{1,5}', ext):
        return None
    name = urllib.parse.quote(ws(d.get('fileName')) or blob + ext)
    return f'{ETENDERS}home/Download?blobName={blob}{ext}&downloadedFileName={name}'


def parse(x):
    """The published fields of one eTenders record. Contact person, e-mail, telephone, fax, the capturing user and
    document uploaders are never read. Of the bid delivery address, build() reads only the suburb, to place a
    tender whose town cannot be placed, and does not publish it."""
    docs = [d for d in (x.get('supportDocument') or []) if d.get('active', True)]
    links = [u for u in map(doc_url, docs) if u]
    when = sast(x.get('compulsory_briefing_session'))
    briefing = ({'date': iso(when), 'compulsory': bool(x.get('briefingCompulsory')), 'venue': venue(x.get('briefingVenue'))}
                if x.get('briefingSession') or when else None)
    return {
        'tender_id': x['id'],
        'tender_no': ws(x.get('tender_No')),
        'description': scrub(x.get('description')),
        'category': ws(x.get('category')),
        'method': ws(x.get('type')) or None,
        'client': ws(x.get('organ_of_State')),
        'province': ws(x.get('province')) or None,
        'town': scrub(x.get('town')),
        'published': (x.get('date_Published') or '')[:10] or None,
        'closing': sast(x.get('closing_Date')),
        'briefing': briefing,
        # Many notices give the grade only in their special conditions.
        'cidb_grade': rules.cidb_grade(x.get('description')) or rules.cidb_grade(x.get('conditions')),
        'etenders_url': links[0] if links else OPPORTUNITIES,
        'documents': len(docs),
    }


# ------------------------------------------------------------------ placing

class Places:
    """Tenders to points the way build_layers.py places awards: at a place the description names, if places.py
    finds one; else at the town, from GeoNames postal places, then the Nominatim cache, keeping the first candidate
    inside a municipality of the tender's province; a client that is a municipality and is not where the town fell
    is placed at that municipality instead."""

    def __init__(self, munis, mm_names, gazetteer, nom):
        from shapely.geometry import shape, Point
        from shapely.prepared import prep
        self.Point = Point
        self.poly, self.prov, self.name, self.rep = [], {}, {}, {}
        for f in munis['features']:
            p, g = f['properties'], shape(f['geometry'])
            self.poly.append((p['code'], prep(g)))
            self.prov[p['code']], self.name[p['code']] = p['province'], p['name']
            self.rep[p['code']] = g.representative_point()
        names = {c: {n.split(' (')[0]} for c, n in self.name.items()}
        for c, n in mm_names.items():
            if c in names:
                names[c].add(n.split(' (')[0])
        self.mnames = sorted(((n, c) for c in names for n in names[c]), key=lambda x: -len(x[0]))
        self.gn, self.nom = gazetteer, nom
        self.described = described.Places(gazetteer, nom, list(self.name.items()) + list(mm_names.items()),
                                          self.muni_of, self.prov.get)

    @classmethod
    def from_files(cls, nom):
        gn = collections.defaultdict(list)
        with open(os.path.join(update.SRC, 'ZA.txt'), encoding='utf-8') as fh:
            for l in fh:
                p = l.rstrip('\n').split('\t')
                gn[p[2].strip().upper()].append((float(p[9]), float(p[10])))
        mm = {m['municipality.demarcation_code']: m['municipality.name'] for m in update.load(os.path.join(update.SRC, 'munis.json'))}
        return cls(update.load(MUNIS), mm, gn, nom)

    def muni_of(self, lat, lon):
        pt = self.Point(lon, lat)
        return next((code for code, pg in self.poly if pg.contains(pt)), None)

    def client_muni(self, client):
        cl = client or ''
        if not re.search(r'municipal|metro|city of', cl, re.I) or re.search(r'district', cl, re.I):
            return None
        return next((c for nm, c in self.mnames if len(nm) > 3 and re.search(r'\b' + re.escape(nm) + r'\b', cl, re.I)), None)

    def geocode(self, town, prov):
        t = update.town_key(town)
        if not t:
            return None
        cands = [(la, lo, 'GeoNames') for la, lo in self.gn.get(t, [])]
        if self.nom.get(t):
            cands.append((self.nom[t][0], self.nom[t][1], 'OpenStreetMap'))
        prov = {'KZN': 'KwaZulu-Natal', 'Kwazulu-Natal': 'KwaZulu-Natal'}.get(prov, prov)
        best = None
        for la, lo, src in cands:
            c = self.muni_of(la, lo)
            if not c:
                continue
            if prov and self.prov.get(c, '').lower() == prov.lower():
                return la, lo, c, src, 'town'
            best = best or (la, lo, c, src, 'town (province differs from tender - check)')
        return best

    def place(self, town, prov, client, suburb=None, desc=None):
        """(lat, lon, municipality code, location_basis, location_precision, place), or None; place is the names
        of the places in the description the point is at, else None. A town that cannot be placed falls back to the
        suburb of the bid delivery address, but only inside the tender's province: suburb names such as "CBD"
        recur across the country."""
        cm = self.client_muni(client)
        gc, basis = self.geocode(town, prov), 'Tender town on eTenders ({}); often the client office, not the site'
        if not gc and suburb:
            g = self.geocode(suburb, prov)
            if g and g[4] == 'town':
                gc, basis = g[:4] + ('suburb',), 'Suburb of the bid delivery address on eTenders ({}); often the client office, not the site'
        # A place the description names comes first: it is inside the client municipality, if there is one.
        dp = self.described.locate(desc, prov, cm, town, gc[:2] if gc else None)
        if dp:
            return dp
        if cm and (not gc or gc[2] != cm):
            return self.rep[cm].y, self.rep[cm].x, cm, 'Client municipality', 'municipality (approximate point)', None
        if not gc:
            return None
        la, lo, code, src, prec = gc
        return la, lo, code, basis.format(src), prec, None


# ------------------------------------------------------------------ build

def select(listed, now):
    """Parsed records whose closing time is after now (SAST), split into in scope and left out by rules.py,
    and the numbers listed but past closing and listed outside the construction categories."""
    keep, excluded, not_open, other = [], [], 0, 0
    for x in listed:
        r = parse(x)
        if not update.CAT.search(r['category']):
            other += 1
            continue
        if not r['closing'] or r['closing'] <= now:
            not_open += 1
            continue
        why = rules.open_out_of_scope(r['description'])        # no supplier yet, so the consulting-firm rule never applies
        if why:
            excluded.append({**r, 'rule': why})
        else:
            keep.append((r, x))
    order = lambda r: (r['closing'], r['tender_no'], r['tender_id'])
    keep.sort(key=lambda rx: order(rx[0]))
    excluded.sort(key=order)
    return keep, excluded, not_open, other


def build(listed, now, places):
    """The layer (with its meta), the unplaced rows and the excluded rows."""
    keep, excluded, not_open, other = select(listed, now)
    feats, unplaced = [], []
    for r, x in keep:
        props = {k: r[k] for k in FEATURE_KEYS}
        props['closing'] = iso(r['closing'])
        pl = places.place(x.get('town'), x.get('province'), r['client'], x.get('surburb'), r['description'])   # sic
        if not pl:
            unplaced.append({c: props[c] for c in UNPLACED_COLS})
            continue
        la, lo, code, basis, prec, place = pl
        props.update({'municipality_code': code, 'municipality': places.name[code],
                      'location_basis': basis, 'location_precision': prec, 'place': place})
        feats.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [round(lo, 5), round(la, 5)]},
                      'properties': props})
    rows = [{**{c: r[c] for c in EXCLUDED_COLS}, 'closing': iso(r['closing'])} for r in excluded]
    closings = sorted(p['closing'] for p in [f['properties'] for f in feats] + unplaced)
    withheld = sum(1 for r, x in keep if named(given(scrub(x.get('briefingVenue')))) and r['briefing'])
    meta = {
        'built': iso(now.astimezone(SAST).replace(microsecond=0)),
        'source': 'eTenders (National Treasury), tenders advertised in the construction categories',
        'listed': len(listed), 'listed_other_category': other, 'listed_not_open': not_open,
        'open': len(feats) + len(unplaced), 'placed': len(feats), 'unplaced': len(unplaced),
        'excluded': len(rows), 'excluded_by_rule': {name: sum(e['rule'] == name for e in rows) for name, _ in rules.SCOPE},
        'closing_earliest': closings[0] if closings else None, 'closing_latest': closings[-1] if closings else None,
        'briefing_venues_withheld': withheld,
    }
    layer = {'type': 'FeatureCollection', 'name': 'open_tenders', 'meta': meta, 'features': feats}
    return layer, unplaced, rows


def leaves(obj, key=''):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield from leaves(v, k)
    elif isinstance(obj, list):
        for v in obj:
            yield from leaves(v, key)
    else:
        yield key, obj


def guard(layer, unplaced, excluded):
    """Stop the build if anything private is left: an e-mail address or phone number in any field, a contact
    field, a person's name as briefing venue, or a link that is not on eTenders. The value is not printed."""
    items = [(f'{FILES[0]} feature {i}', f['properties']) for i, f in enumerate(layer['features'])]
    items += [(f'{FILES[1]} row {i + 1}', r) for i, r in enumerate(unplaced)]
    items += [(f'{FILES[2]} row {i + 1}', r) for i, r in enumerate(excluded)] + [(f'{FILES[0]} meta', layer['meta'])]
    for where, obj in items:
        for k, v in leaves(obj):
            if CONTACT_KEY.search(k):
                raise BuildError(f'{where}: contact field {k}')
            if not isinstance(v, str):
                continue
            if EMAIL.search(v) or PHONE.search(v):
                raise BuildError(f'{where}: {k} holds an e-mail address or phone number')
            if k == 'venue' and named(v):
                raise BuildError(f"{where}: the briefing venue holds a person's name")
            if k == 'etenders_url' and not v.startswith(ETENDERS):
                raise BuildError(f'{where}: etenders_url is not an eTenders link')


# ------------------------------------------------------------------ fetch and publish

def fetch_listed(cats):
    """Every tender eTenders lists as advertised in the construction categories. The list is short (about
    300 on 11 Dec 2026, 3 pages), so it is read whole; closing dates are checked afterwards."""
    base = {'status': 1, 'category': ','.join(str(c) for c in sorted(cats)), 'length': update.PAGE}
    rows, start, total = {}, 0, None
    while True:
        d = update.get_json(update.ETENDERS_API, {**base, 'draw': start // update.PAGE + 1, 'start': start}, timeout=120, tries=4)
        page = d.get('data') or []
        total = d.get('recordsFiltered') if total is None else total
        for x in page:
            rows[x['id']] = x
        start += len(page)
        if not page or start >= (d.get('recordsFiltered') or 0):
            break
        time.sleep(update.PAUSE)
    if not rows or not total:
        raise update.SourceError('eTenders listed no advertised construction tenders')
    if len(rows) < 0.98 * total:
        raise update.SourceError(f'eTenders returned {len(rows)} of {total} advertised construction tenders')
    return list(rows.values())


def geocode_towns(keep, nom):
    """Towns of open tenders that neither GeoNames nor nom.json knows go to Nominatim through update.py's
    geocoder, which caches them in nom.json. It reads award records, so each town is passed as one."""
    recs = [{'town': x.get('town'), 'province': x.get('province'), 'awards': [{'date': update.TODAY.isoformat()}]}
            for _, x in keep if re.search(r'[A-Za-z]{3}', x.get('town') or '')]
    return update.geocode_new_towns(recs, nom)


def write(out, layer, unplaced, excluded):
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, FILES[0]), 'w', encoding='utf-8') as fh:
        json.dump(layer, fh, ensure_ascii=False, separators=(',', ':'))
    for name, rows, cols in ((FILES[1], unplaced, UNPLACED_COLS), (FILES[2], excluded, EXCLUDED_COLS)):
        with open(os.path.join(out, name), 'w', newline='', encoding='utf-8') as fh:
            w = csv.writer(fh)
            w.writerow(cols)
            w.writerows([r[c] for c in cols] for r in rows)


def same(out, site):
    """The new files hold the same tenders as the published ones; only the build time differs."""
    def content(d):
        layer = update.load(os.path.join(d, FILES[0]))
        if layer is None or not all(os.path.exists(os.path.join(d, f)) for f in FILES[1:]):
            return None
        layer.get('meta', {}).pop('built', None)
        texts = []
        for f in FILES[1:]:
            with open(os.path.join(d, f), encoding='utf-8') as fh:
                texts.append(fh.read())
        return layer, texts
    old = content(site)
    return old is not None and old == content(out)


def refresh(work, nominatim=True, now=None):
    """Fetch, build, check and publish. Returns the published files changed and the inputs written in src,
    for update.py's commit rule."""
    now = now or dt.datetime.now(SAST)
    listed = fetch_listed(update.construction_categories())
    nom_path = os.path.join(update.SRC, 'nom.json')
    nom = update.load(nom_path, {})
    geocoded = geocode_towns(select(listed, now)[0], nom) if nominatim else 0
    layer, unplaced, excluded = build(listed, now, Places.from_files(nom))
    guard(layer, unplaced, excluded)
    out = os.path.join(work, 'open_tenders')
    write(out, layer, unplaced, excluded)
    m = layer['meta']
    update.note(f"open tenders: {m['open']} open ({m['placed']} placed, {m['unplaced']} unplaced), {m['excluded']} left out "
                f"by the scope rules, {m['listed_not_open']} listed but past closing"
                + (f", {m['listed_other_category']} outside the construction categories" if m['listed_other_category'] else ''))
    changed, written = [], []
    if same(out, update.SITE):
        update.note('open tenders unchanged, so the published files stay')
    else:
        for f in FILES:
            shutil.copy(os.path.join(out, f), os.path.join(update.SITE, f))
        changed = list(FILES)
    if geocoded:
        with open(nom_path, 'w', encoding='utf-8') as fh:
            json.dump(nom, fh, ensure_ascii=False)
        written.append('nom.json')
    return changed, written


def main():
    nominatim = '--no-nominatim' not in sys.argv[1:]
    with tempfile.TemporaryDirectory() as work:
        try:
            changed, written = refresh(work, nominatim)
        except update.SourceError as e:
            code, msg = 2, f'source failed or returned nothing: {e}'
        except BuildError as e:
            code, msg = 4, f'build failed: {e}'
        else:
            print('changed:', ', '.join(changed + [f'src/{w}' for w in written]) or 'nothing')
            return 0
    print(f'open tenders FAILED: {msg}\nThe published files were not changed.', file=sys.stderr)
    return code


if __name__ == '__main__':
    sys.exit(main())
