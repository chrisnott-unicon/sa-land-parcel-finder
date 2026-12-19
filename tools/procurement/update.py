"""Refresh the procurement layers in data/procurement.

    python3 update.py daily       awarded construction tenders on eTenders, recent ones, and the open tenders (open_tenders.py)
    python3 update.py weekly      Restricted Suppliers report, plus a full eTenders sweep
    python3 update.py quarterly   Municipal Money cubes (municipalities, uifwexp, audit_opinions),
                                  and data/procurement/muni_finance.json (muni_finance.py)
    python3 update.py backfill    full eTenders sweep; use it to create or rebuild src/st2.json

The scheduled workflow .github/workflows/refresh-procurement.yml runs it. Paths are
relative to this file, so it can be run from anywhere.

Exit codes. On any non-zero exit nothing is written and the published layers stay as they were.
  0  done, whether or not the layers changed; also a daily run that could not connect to eTenders at all,
     which writes nothing and sets unreachable=true (the workflow then keeps one issue open instead of failing)
  2  a source failed or returned nothing
  3  a safety check failed (the new layers lost too much data)
  4  the build failed

When the published layers change it writes:
  data/procurement/*      the layers, with meta.json "updated" set to today
  data/update_log.csv     one row for the run
  tools/procurement/src/  the refreshed inputs (st2.json, nom.json, restricted.json, ...)
The quarterly job also rebuilds data/procurement/muni_finance.json. If that fails, the run notes it,
keeps the published file and carries on: it never changes the exit code.
Every run, changed or not, writes its summary to GITHUB_STEP_SUMMARY and changed=true|false to GITHUB_OUTPUT.
"""
import csv, datetime as dt, filecmp, html, http.client, json, os, re, shutil, subprocess, sys, tempfile, time
import urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
SRC = os.path.join(HERE, 'src')
SITE = os.path.join(ROOT, 'data', 'procurement')
LOG = os.path.join(ROOT, 'data', 'update_log.csv')
LAYERS = ['awards.json', 'municipalities.json', 'restricted.json', 'unplaced_awards.csv', 'excluded_awards.csv']
PERIOD_FROM = '2023-12-01'            # build_layers.py drops earlier award dates

ETENDERS_PAGE = 'https://www.etenders.gov.za/Home/opportunities?id=2'
ETENDERS_API = 'https://www.etenders.gov.za/Home/TenderFilter/'
PAGE = 100                            # 500 works but takes about 45 s a page
# Daily runs stop at tenders published this long ago. Awards are slow: of construction award lines
# since Jan 2024, half came 177 days or more after closing and 99 % within 718 days (6 Dec 2026).
# The weekly full sweep picks up the rest.
LOOKBACK_DAYS = 900
PAUSE = 1.0
# Used only if the category list cannot be read from the eTenders page.
KNOWN_CATEGORIES = {13: 'Civil engineering', 27: 'Construction', 39: 'Construction of buildings',
                    49: 'Services: Civil', 76: 'Specialised construction activities',
                    78: 'Services: Building', 84: 'Services: Electrical'}

RESTRICTED_PDF = 'https://ocpo.treasury.gov.za/RestrictedSupplier/RestrictedSuppliersReport.pdf'
COMPANY_REG = re.compile(r'\d{4}/\d{6}/\d{2}')     # companies only: the report also lists people by ID number

MM = 'https://municipaldata.treasury.gov.za/api/cubes'
CUBES = {
    'munis.json': ('municipalities/facts', {'pagesize': 20000}, 'data'),
    'irr.json': ('uifwexp/aggregate', {'drilldown': 'demarcation.code|financial_year_end.year',
                                       'cut': 'item.code:irregular', 'aggregates': 'amount.sum', 'pagesize': 20000}, 'cells'),
    'ao.json': ('audit_opinions/aggregate', {'drilldown': 'demarcation.code|financial_year_end.year|opinion.label',
                                             'pagesize': 20000}, 'cells'),
}

NOMINATIM = 'https://nominatim.openstreetmap.org/search'
GEOCODE_LIMIT = 300                   # new towns per run, at one request a second
PROVINCES = {'Eastern Cape', 'Free State', 'Gauteng', 'KwaZulu-Natal', 'Kwazulu-Natal', 'Limpopo',
             'Mpumalanga', 'North West', 'Northern Cape', 'Western Cape'}

_repo = os.environ.get('GITHUB_REPOSITORY')
UA = (f"sa-land-parcel-finder procurement refresh (+{os.environ.get('GITHUB_SERVER_URL', 'https://github.com')}/{_repo})"
      if _repo else 'sa-land-parcel-finder procurement refresh (manual run)')

# The construction rule lives in build_layers.py; read it from there so the two cannot drift.
CAT = re.compile(re.search(r"CAT = re\.compile\(r'([^']+)'", open(os.path.join(HERE, 'build_layers.py')).read()).group(1), re.I)

TODAY = dt.date.today()


class SourceError(Exception): pass
class Unreachable(SourceError):
    """No connection to the host could be made or kept on any try: the source is down or refuses the runner,
    as opposed to answering with an error or with nothing."""
    def __init__(self, msg, host):
        super().__init__(msg)
        self.host = host
class SafetyError(Exception): pass
class BuildError(Exception): pass


NOTES = []
def note(msg):
    NOTES.append(msg)
    print('note:', msg, flush=True)


# ------------------------------------------------------------------ http

CONNECT_TIMEOUT = 30
RETRY_WAIT = [5, 10, 20, 40, 60, 60]


class HTTPStatus(Exception):
    def __init__(self, code, url):
        super().__init__(f'HTTP {code}')
        self.code = code


class Client:
    """Keeps one HTTPS connection open per host. From GitHub's runners most new connections to
    eTenders time out (6 Dec 2026), so each page on a fresh connection cost minutes of retries.
    eTenders keeps connections alive, so after one connection succeeds the pages follow quickly."""

    def __init__(self):
        self.conns = {}

    def _connect(self, host, timeout):
        proxy = urllib.request.getproxies().get('https')
        if proxy and not urllib.request.proxy_bypass(host):
            p = urllib.parse.urlsplit(proxy)
            conn = http.client.HTTPSConnection(p.hostname, p.port or 80, timeout=CONNECT_TIMEOUT)
            conn.set_tunnel(host)
        else:
            conn = http.client.HTTPSConnection(host, timeout=CONNECT_TIMEOUT)
        conn.connect()
        conn.sock.settimeout(timeout)               # reads may be slow; connecting should not be
        return conn

    def drop(self, host):
        conn = self.conns.pop(host, None)
        if conn:
            conn.close()

    def get(self, url, timeout, accept):
        for _ in range(5):                           # redirects
            u = urllib.parse.urlsplit(url)
            conn = self.conns.get(u.netloc) or self._connect(u.netloc, timeout)
            self.conns[u.netloc] = conn
            try:
                conn.request('GET', u.path + ('?' + u.query if u.query else ''),
                             headers={'User-Agent': UA, 'Accept': accept})
                r = conn.getresponse()
                body = r.read()
            except Exception:
                self.drop(u.netloc)
                raise
            if (r.getheader('Connection') or '').lower() == 'close':
                self.drop(u.netloc)
            if r.status in (301, 302, 303, 307, 308) and r.getheader('Location'):
                url = urllib.parse.urljoin(url, r.getheader('Location'))
                continue
            if r.status >= 400:
                raise HTTPStatus(r.status, url)
            return body
        raise HTTPStatus(310, url)


CLIENT = Client()


def get(url, params=None, timeout=180, tries=len(RETRY_WAIT) + 1, accept='application/json'):
    if params:
        url += '?' + urllib.parse.urlencode(params)
    last = None
    for i in range(tries):
        try:
            return CLIENT.get(url, timeout, accept)
        except HTTPStatus as e:
            last = e
            if e.code in (400, 401, 403, 404, 410):
                break
        except (http.client.HTTPException, OSError) as e:
            last = e
        if i < tries - 1:
            wait = RETRY_WAIT[min(i, len(RETRY_WAIT) - 1)]
            print(f'retry {i + 1} in {wait} s: {url[:100]}: {last!r}', flush=True)
            time.sleep(wait)
    if isinstance(last, HTTPStatus):
        raise SourceError(f'{url[:160]}: {last}')
    raise Unreachable(f'{url[:160]}: {last}', urllib.parse.urlsplit(url).hostname)


def get_json(url, params=None, **kw):
    body = get(url, params, **kw)
    try:
        return json.loads(body)
    except ValueError:
        raise SourceError(f'{url[:160]}: not JSON ({body[:80]!r})')


# ------------------------------------------------------------------ eTenders

def amt(s):
    """Same parsing as build_layers.amt: 'R10 279,00' -> 10279.0."""
    if s is None: return None
    if isinstance(s, (int, float)): return float(s)
    x = re.sub(r'[^\d.,]', '', str(s))
    if not x: return None
    m = re.match(r'^(.*?)[.,](\d{1,2})$', x)
    try:
        return float(re.sub(r'[.,]', '', m.group(1)) + '.' + m.group(2)) if m else float(re.sub(r'[.,]', '', x))
    except ValueError:
        return None


def construction_categories():
    """eTenders category ids whose names match the build's construction rule."""
    try:
        page = get(ETENDERS_PAGE, timeout=90, accept='text/html').decode('utf-8', 'replace')
        sel = re.search(r'<select[^>]*id="categorieslist".*?</select>', page, re.S)
        opts = re.findall(r'<option value="(\d+)"[^>]*>([^<]*)</option>', sel.group(0)) if sel else []
    except SourceError as e:
        opts = []
        note(f'could not read the eTenders category list ({e}); using the known construction categories')
    cats = {int(i): html.unescape(n).strip() for i, n in opts if CAT.search(html.unescape(n))}
    if not cats:
        return dict(KNOWN_CATEGORIES)
    if cats != KNOWN_CATEGORIES:
        note('eTenders construction categories differ from the known list: '
             + '; '.join(f'{i} {n}' for i, n in sorted(cats.items())))
    return cats


def fetch_awarded(full):
    """Awarded construction tenders, newest publication first. Daily runs stop at LOOKBACK_DAYS."""
    cats = construction_categories()
    base = {'status': 2, 'category': ','.join(str(c) for c in sorted(cats)), 'length': PAGE}
    cutoff = (TODAY - dt.timedelta(days=LOOKBACK_DAYS)).isoformat()
    rows, start, total = {}, 0, None
    while True:
        t0 = time.time()
        d = get_json(ETENDERS_API, {**base, 'draw': start // PAGE + 1, 'start': start})
        page = d.get('data') or []
        print(f'eTenders page {start // PAGE + 1}: {len(page)} tenders in {time.time() - t0:.0f} s', flush=True)
        total = d.get('recordsFiltered') if total is None else total
        for x in page:
            rows[x['id']] = x
        start += len(page)
        if not page or start >= (d.get('recordsFiltered') or 0):
            break
        if not full and max((x.get('date_Published') or '')[:10] for x in page) < cutoff:
            break
        time.sleep(PAUSE)
    if not rows or not total:
        raise SourceError('eTenders returned no awarded construction tenders')
    if full and len(rows) < 0.98 * total:
        raise SourceError(f'eTenders sweep returned {len(rows)} of {total} tenders')
    print(f'eTenders: {len(rows)} awarded construction tenders fetched of {total}', flush=True)
    deleted = sum(1 for x in rows.values() for a in (x.get('awards') or []) if a.get('isDeleted'))
    if deleted:
        note(f'{deleted} award lines that eTenders marks as deleted are left out')
    return [to_st2(x) for x in rows.values()], total


EMAIL = re.compile(r'[\w.+-]+@[\w-]+(?:\.[\w-]+)+')


def to_st2(x):
    """An eTenders record in the st2.json shape. Contact fields are dropped, and e-mail addresses
    quoted in descriptions are removed because they often carry an official's name."""
    awards = [{'company': a.get('company'), 'amt': a.get('tenderAmount'), 'date': a.get('awardDate'),
               'etype': a.get('enterpriseType')}
              for a in (x.get('awards') or x.get('company') or []) if not a.get('isDeleted')]
    desc = x.get('description')
    return {'id': x['id'], 'tender_No': x.get('tender_No'), 'description': EMAIL.sub('[e-mail address removed]', desc) if desc else desc,
            'organ_of_State': x.get('organ_of_State'), 'province': x.get('province'), 'town': x.get('town'),
            'category': x.get('category'), 'closing_Date': x.get('closing_Date'),
            'tenderAmount': x.get('tenderAmount'), 'status': x.get('status'), 'awards': awards}


def norm(s):
    return re.sub(r'\s+', ' ', s or '').strip().upper()


def award_key(r, a):
    """Tender number + supplier + value: the de-duplication key."""
    v = amt(a.get('amt'))
    return norm(r.get('tender_No')), norm(a.get('company')).strip('()'), round(v, 2) if v is not None else None


def merge(stored, fresh):
    """Fresh records replace stored ones with the same eTenders id; then award lines that repeat
    tender number + supplier + value are dropped, keeping the earliest award date."""
    by_id = {r['id']: r for r in stored}
    by_id.update({r['id']: r for r in fresh})
    recs = [by_id[i] for i in sorted(by_id)]
    lines = sorted(((a.get('date') or '', r['id'], j) for r in recs for j, a in enumerate(r['awards'])))
    seen, keep = set(), set()
    pos = {r['id']: r for r in recs}
    for date, rid, j in lines:
        k = award_key(pos[rid], pos[rid]['awards'][j])
        if k in seen:
            continue
        seen.add(k)
        keep.add((rid, j))
    dropped = 0
    out = []
    for r in recs:
        kept = [a for j, a in enumerate(r['awards']) if (r['id'], j) in keep]
        dropped += len(r['awards']) - len(kept)
        out.append({**r, 'awards': kept})
    return out, dropped


def dump_rows(path, rows):
    """One record per line, so the daily commits show small diffs."""
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write('[\n' + ',\n'.join(json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in rows) + '\n]\n')


# ------------------------------------------------------------------ geocoding

def town_key(t):
    return re.sub(r'\s+', ' ', t or '').strip().upper()


def geocode_new_towns(st2, nom):
    """Add towns that neither GeoNames (ZA.txt) nor the Nominatim cache knows. A miss is cached as null."""
    known = {l.split('\t')[2].strip().upper() for l in open(os.path.join(SRC, 'ZA.txt'), encoding='utf-8') if l.strip()}
    todo = {}
    for r in st2:
        if not any((a.get('date') or '')[:10] >= PERIOD_FROM for a in r['awards']):
            continue
        k = town_key(r.get('town'))
        if k and k not in known and k not in nom and k not in todo:
            todo[k] = (r.get('town'), r.get('province'))
    done = 0
    for k, (town, prov) in list(todo.items())[:GEOCODE_LIMIT]:
        q = ', '.join(p for p in (town.strip(' ,.'), prov if prov in PROVINCES else None, 'South Africa') if p)
        try:
            res = get_json(NOMINATIM, {'q': q, 'format': 'jsonv2', 'limit': 1, 'countrycodes': 'za'}, timeout=60, tries=2)
        except SourceError as e:
            note(f'Nominatim stopped after {done} towns ({e}); the rest wait for the next run')
            break
        nom[k] = [float(res[0]['lat']), float(res[0]['lon']), res[0].get('display_name'), res[0].get('type')] if res else None
        done += 1
        time.sleep(1.1)                                   # Nominatim policy: at most one request a second
    if len(todo) > done:
        note(f'{len(todo) - done} new towns left to geocode')
    return done


# ------------------------------------------------------------------ restricted suppliers

def fetch_restricted(work):
    pdf, txt, out = (os.path.join(work, f) for f in ('rs.pdf', 'rs.txt', 'rs.json'))
    body = get(RESTRICTED_PDF, timeout=120, accept='application/pdf')
    if not body.startswith(b'%PDF'):
        raise SourceError('the Restricted Suppliers report is not a PDF')
    open(pdf, 'wb').write(body)
    run(['pdftotext', '-layout', pdf, txt])
    run([sys.executable, os.path.join(HERE, 'parse_restricted.py'), txt, out])
    rows = [e for e in json.load(open(out)) if COMPANY_REG.match(e['reg'])]
    if not rows:
        raise SourceError('the Restricted Suppliers report parsed to no companies')
    return rows


def same_restricted(a, b):
    """The report renumbers its rows; compare the entries, not the row numbers."""
    key = lambda rows: sorted(json.dumps({k: v for k, v in e.items() if k != 'n'}, sort_keys=True) for e in rows)
    return key(a) == key(b)


# ------------------------------------------------------------------ Municipal Money

def fetch_cubes():
    out = {}
    for name, (path, params, field) in CUBES.items():
        d = get_json(f'{MM}/{path}', params, timeout=180)
        rows = d.get(field) or []
        if not rows:
            raise SourceError(f'Municipal Money {path} returned nothing')
        out[name] = rows
    return out


FINANCE = 'muni_finance.json'


def build_finance(work, fetch=None):
    """Build muni_finance.json into the work folder. Returns its path if it differs from the published
    file, else None. Any failure is noted and the published file kept, so it cannot stop the layers."""
    try:
        import muni_finance
        fetch = fetch or (lambda url, params: get_json(url, params, timeout=180, tries=3))
        doc = muni_finance.build(muni_finance.fetch_all(fetch), TODAY)
        path = os.path.join(work, FINANCE)
        if not muni_finance.write(doc, path, previous=os.path.join(SITE, FINANCE)):
            note(f'{FINANCE} unchanged')
            return None
    except Exception as e:                # a bug as much as a bad source: either way keep the published file
        note(f'{FINANCE} not rebuilt, the published file is kept: {e!r}'[:500])
        return None
    note(muni_finance.summary(doc))
    return path


# ------------------------------------------------------------------ build and compare

def run(cmd):
    name = os.path.basename(cmd[1] if cmd[0] == sys.executable else cmd[0])
    try:
        p = subprocess.run(cmd, cwd=HERE, capture_output=True, text=True)
    except OSError as e:
        raise BuildError(f'{name} could not run: {e}')
    if p.stdout.strip():
        print(p.stdout.strip()[-3000:], flush=True)
    if p.returncode:
        raise BuildError(f'{name} failed: {p.stderr.strip()[-1500:]}')
    return p.stdout


def load(path, default=None):
    if not os.path.exists(path):
        return default
    with open(path, encoding='utf-8') as fh:
        return json.load(fh)


def layer_keys(site):
    """Award lines in a published build, placed and unplaced, by tender number + supplier + value."""
    keys = set()
    a = load(os.path.join(site, 'awards.json'), {'features': []})
    for f in a['features']:
        p = f['properties']
        keys.add((norm(p['tender_no']), norm(p['supplier']), round(p['award_value'] or 0, 2)))
    path = os.path.join(site, 'unplaced_awards.csv')
    if os.path.exists(path):
        for row in csv.DictReader(open(path, encoding='utf-8')):
            keys.add((norm(row['tender_no']), norm(row['supplier']), round(float(row['award_value'] or 0), 2)))
    return keys


def safety(old, new, mode):
    if not old:
        return
    if new['awards_placed'] < 0.9 * old['awards_placed']:
        raise SafetyError(f"placed awards would fall from {old['awards_placed']} to {new['awards_placed']}")
    if new['municipalities'] < old['municipalities'] - 5:
        raise SafetyError(f"municipalities would fall from {old['municipalities']} to {new['municipalities']}")
    if new['restricted_companies'] < 0.5 * old['restricted_companies']:
        raise SafetyError(f"restricted companies would fall from {old['restricted_companies']} to {new['restricted_companies']}")


LOG_COLS = ['date', 'job', 'tenders_fetched', 'added', 'removed', 'date_check', 'value_check', 'unplaced',
            'awards_placed', 'awards_value_placed', 'restricted_companies']


def summary(mode, row, changed, written):
    lines = [f'### Procurement refresh: {mode}, {TODAY.isoformat()}', '',
             '| ' + ' | '.join(LOG_COLS[2:]) + ' |', '|' + '---|' * (len(LOG_COLS) - 2),
             '| ' + ' | '.join(str(row.get(c, '')) for c in LOG_COLS[2:]) + ' |', '',
             f"Layers changed: {', '.join(changed) if changed else 'none, so nothing is committed'}"]
    if written:
        lines.append(f"Inputs refreshed: {', '.join(written)}")
    lines += [f'- {n}' for n in NOTES]
    text = '\n'.join(lines) + '\n'
    print(text)
    if os.environ.get('GITHUB_STEP_SUMMARY'):
        open(os.environ['GITHUB_STEP_SUMMARY'], 'a').write(text)
    if os.environ.get('GITHUB_OUTPUT'):
        open(os.environ['GITHUB_OUTPUT'], 'a').write(f"changed={'true' if changed else 'false'}\n")


def refresh(mode, work):
    wsrc = os.path.join(work, 'src')
    shutil.copytree(SRC, wsrc)
    inputs = {}                                           # file name in src -> new content
    row = {'date': TODAY.isoformat(), 'job': mode}

    st2_path = os.path.join(SRC, 'st2.json')
    stored = load(st2_path)
    if stored is None and mode != 'backfill':
        raise SourceError('src/st2.json is missing: run the backfill job first (workflow_dispatch, mode backfill)')

    if mode in ('daily', 'weekly', 'backfill'):
        fresh, _ = fetch_awarded(full=mode != 'daily')
        row['tenders_fetched'] = len(fresh)
        merged, dropped = merge(stored or [], fresh)
        if dropped:
            note(f'{dropped} award lines repeat an earlier tender number + supplier + value and are left out')
        nom = load(os.path.join(SRC, 'nom.json'), {})
        if geocode_new_towns(merged, nom):
            inputs['nom.json'] = nom
        inputs['st2.json'] = merged

    if mode == 'weekly':
        rs = fetch_restricted(work)
        if not same_restricted(rs, load(os.path.join(SRC, 'restricted.json'), [])):
            inputs['restricted.json'] = rs
            note(f'Restricted Suppliers report changed: {len(rs)} companies')
        else:
            note('Restricted Suppliers report unchanged')

    finance = None
    if mode == 'quarterly':
        for name, rows in fetch_cubes().items():
            if rows != load(os.path.join(SRC, name)):
                inputs[name] = rows
                note(f'Municipal Money {name} changed: {len(rows)} rows')
        if not inputs:
            note('Municipal Money cubes unchanged')
        finance = build_finance(work)

    for name, content in inputs.items():
        path = os.path.join(wsrc, name)
        if name == 'st2.json':
            dump_rows(path, content)
        else:
            json.dump(content, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=0 if name == 'restricted.json' else None)

    out, site = os.path.join(work, 'out'), os.path.join(work, 'site')
    run([sys.executable, os.path.join(HERE, 'build_layers.py'), wsrc, out])
    run([sys.executable, os.path.join(HERE, 'publish.py'), out, wsrc, site])

    old_meta, meta = load(os.path.join(SITE, 'meta.json')), load(os.path.join(site, 'meta.json'))
    safety(old_meta, meta, mode)
    old_keys, new_keys = layer_keys(SITE), layer_keys(site)
    row.update({'added': len(new_keys - old_keys), 'removed': len(old_keys - new_keys),
                'date_check': meta.get('awards_date_check'), 'value_check': meta.get('awards_value_check'),
                'unplaced': meta['awards_unplaced'], 'awards_placed': meta['awards_placed'],
                'awards_value_placed': f"{meta['awards_value_placed']:.2f}",
                'restricted_companies': meta['restricted_companies']})

    changed = [f for f in LAYERS if not os.path.exists(os.path.join(SITE, f))
               or not filecmp.cmp(os.path.join(site, f), os.path.join(SITE, f), shallow=False)]
    written = []
    if changed:
        meta['updated'] = TODAY.isoformat()
        json.dump(meta, open(os.path.join(site, 'meta.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
        os.makedirs(SITE, exist_ok=True)
        for f in LAYERS + ['meta.json']:
            shutil.copy(os.path.join(site, f), os.path.join(SITE, f))
        for name in inputs:
            if not os.path.exists(os.path.join(SRC, name)) or not filecmp.cmp(os.path.join(wsrc, name), os.path.join(SRC, name), shallow=False):
                shutil.copy(os.path.join(wsrc, name), os.path.join(SRC, name))
                written.append(name)
        new_log = not os.path.exists(LOG)
        with open(LOG, 'a', newline='', encoding='utf-8') as fh:
            w = csv.DictWriter(fh, LOG_COLS, extrasaction='ignore')
            if new_log:
                w.writeheader()
            w.writerow(row)
    if finance:
        # After the layers, so that meta.json "updated" and the update log keep to the procurement layers.
        shutil.copy(finance, os.path.join(SITE, FINANCE))
        changed.append(FINANCE)
    if mode == 'daily':
        open_changed, open_written = refresh_open_tenders(work)
        changed, written = changed + open_changed, written + [f for f in open_written if f not in written]
    summary(mode, row, changed, written)


def refresh_open_tenders(work):
    """The open construction tenders (open_tenders.py). Any failure is noted and their published files stay
    as they were, so it never stops the award refresh."""
    try:
        import open_tenders
        return open_tenders.refresh(work)
    except Exception as e:
        note(f'open tenders not refreshed, their published files stay as they were: {e}')
        return [], []


ETENDERS_HOST = urllib.parse.urlsplit(ETENDERS_API).hostname


def tolerated(mode, e):
    """A daily run that cannot reach eTenders at all ends without failing: the published layers stay as they
    were and the workflow keeps one issue open until eTenders answers again. eTenders has refused GitHub's
    runners for days at a time (12 and 13 Dec 2026), and a failed run e-mails the owner every day. Any other
    failure, and every failure of the weekly, quarterly and backfill jobs, still fails the run."""
    return mode == 'daily' and isinstance(e, Unreachable) and e.host == ETENDERS_HOST


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else ''
    if mode not in ('daily', 'weekly', 'quarterly', 'backfill'):
        raise SystemExit(__doc__)
    with tempfile.TemporaryDirectory() as work:
        try:
            refresh(mode, work)
        except SourceError as e:
            if tolerated(mode, e):
                text = (f'### Procurement refresh {mode}: eTenders unreachable\n\nNo connection to eTenders could be made: {e}\n\n'
                        'The published layers were not changed. The run passes; an issue labelled source-down stays open '
                        'until a daily refresh reaches eTenders again.\n')
                print(text, flush=True)
                if os.environ.get('GITHUB_STEP_SUMMARY'):
                    open(os.environ['GITHUB_STEP_SUMMARY'], 'a').write(text)
                if os.environ.get('GITHUB_OUTPUT'):
                    open(os.environ['GITHUB_OUTPUT'], 'a').write(f"changed=false\nunreachable=true\nproblem={' '.join(str(e).split())[:300]}\n")
                return 0
            code, msg = 2, f'source failed or returned nothing: {e}'
        except SafetyError as e:
            code, msg = 3, f'safety check failed: {e}'
        except BuildError as e:
            code, msg = 4, f'build failed: {e}'
        else:
            return 0
    text = f'### Procurement refresh {mode} FAILED\n\n{msg}\n\nThe published layers were not changed.\n'
    print(text, file=sys.stderr)
    if os.environ.get('GITHUB_STEP_SUMMARY'):
        open(os.environ['GITHUB_STEP_SUMMARY'], 'a').write(text)
    if os.environ.get('GITHUB_OUTPUT'):
        open(os.environ['GITHUB_OUTPUT'], 'a').write('changed=false\n')
    return code


if __name__ == '__main__':
    sys.modules['update'] = sys.modules[__name__]      # open_tenders.py imports update: share this run's connection and notes
    sys.exit(main())
