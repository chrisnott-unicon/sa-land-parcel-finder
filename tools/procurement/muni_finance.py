"""Municipal infrastructure finance and contact details from National Treasury's Municipal Money API.

    python3 muni_finance.py [out.json]     default: ../../data/procurement/muni_finance.json

update.py runs it in the quarterly job. It writes one entry per municipality (metros, locals and
districts), keyed by demarcation code:

  capital              capital_v2: total capital expenditure (new + renewal + upgrading) per year:
                       original budget, adjusted budget, audited actual or in-year actual to date,
                       and the spend as a share of the budget
  capital_by_function  capital_v2: the audited actual split by the cube's function classes
  grants               grants_v2: per grant, the adjusted allocation, transfers, spending and unspent share
  repairs              repmaint_v2: audited repairs and maintenance, and its share of PPE (financial_position_v2)
  contact              municipalities: switchboard, website, street and postal address

Years and amount types are chosen from the data (see choose_years); meta lists the ones used.
Nothing is written, and the exit code is 1, if a check fails: too few municipalities, or an output
field that holds a personal e-mail address or a mobile number.
"""
import datetime as dt, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'data', 'procurement', 'muni_finance.json'))
API = 'https://municipaldata.treasury.gov.za/api/cubes'
PAGE = 20000                         # the largest page the aggregate endpoint returns
UA = 'sa-land-parcel-finder muni finance (manual run)'

# The A5 schedule's total capital expenditure is new + renewal + upgrading. The cube's other capital
# types, depreciation and repairs and maintenance, are not capital spending.
CAPEX = ('NEW', 'RENEWAL', 'UPGRADING')
# An actual more than this many times its budget is not credible as one year's spending: eThekwini's
# 2024/25 audited capital is R 149 bn against a R 7,7 bn budget, more than twice its whole PPE. Such
# actuals are published as received, flagged, and left out of the spend share.
RATIO_LIMIT = 3
# Fewer than this means a source failed; the published file is kept.
MIN_MUNIS = 200
# The equitable share is unconditional; the other grants_v2 grants are conditional or in kind.
NOT_CONDITIONAL = {'ESG'}
PPE = '0230'                         # financial_position_v2 "Property, plant and equipment"
MONTHS = 'Jul Aug Sep Oct Nov Dec Jan Feb Mar Apr May Jun'.split()


class CheckError(Exception): pass


def fy(y):
    return f'{y - 1}/{str(y)[2:]}'


def money(x):
    """Rand rounded to cents; whole rands without the trailing .0 to keep the file small."""
    if x is None:
        return None
    x = round(x, 2)
    return int(x) if x == int(x) else x


def pct(a, b):
    return round(100 * a / b, 1) + 0.0 if a is not None and b else None      # + 0.0 turns -0.0 into 0.0


def times(a, b):
    r = a / b
    return f'{r:.0f}' if r >= 10 else f'{r:.1f}'


# ------------------------------------------------------------------ API

def http_json(url, params, tries=4):
    """Stand-alone fetcher. update.py passes its own, which keeps the connection open and retries longer."""
    full = url + '?' + urllib.parse.urlencode(params)
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(full, headers={'User-Agent': UA, 'Accept': 'application/json'})
            with urllib.request.urlopen(req, timeout=180) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            last = e
            if e.code in (400, 401, 403, 404, 410):
                break
        except (urllib.error.URLError, OSError, ValueError) as e:
            last = e
        if i < tries - 1:
            time.sleep(10 * (i + 1))
    raise RuntimeError(f'{full[:160]}: {last}')


def cut(**dims):
    """{'amount_type.code': ['AUDA']} -> 'amount_type.code:"AUDA"'. Keyword names use __ for the dot."""
    parts = []
    for k, vals in dims.items():
        vals = vals if isinstance(vals, (list, tuple, set)) else [vals]
        parts.append(k.replace('__', '.') + ':' + ';'.join(str(v) if isinstance(v, int) else f'"{v}"' for v in sorted(vals)))
    return '|'.join(parts)


def aggregate(fetch, cube, drilldown, cut_=None):
    """Every cell of an aggregate query. The order makes the pages stable."""
    params = {'drilldown': '|'.join(drilldown), 'order': '|'.join(f'{d}:asc' for d in drilldown), 'pagesize': PAGE}
    if cut_:
        params['cut'] = cut_
    cells, page = [], 1
    while True:
        d = fetch(f'{API}/{cube}/aggregate', {**params, 'page': page})
        got = d.get('cells') or []
        cells += got
        if not got or len(cells) >= (d.get('total_cell_count') or 0):
            return cells
        page += 1


def members(fetch, cube, dim):
    return fetch(f'{API}/{cube}/members/{dim}', {'pagesize': PAGE}).get('data') or []


def fetch_all(fetch):
    """The raw cells, in the shapes build() reads. Years come from the data, not the calendar."""
    raw = {}
    raw['cap_types'] = aggregate(fetch, 'capital_v2', ['financial_year_end.year', 'amount_type.code', 'amount_type.label'])
    years = sorted({c['financial_year_end.year'] for c in raw['cap_types']})
    window = [y for y in years if y >= years[-1] - 4]
    raw['cap_year'] = aggregate(fetch, 'capital_v2', ['demarcation.code', 'financial_year_end.year', 'amount_type.code'],
                                cut(financial_year_end__year=window, amount_type__code=['ORGB', 'ADJB', 'AUDA'],
                                    capital_type__code=CAPEX, period_length__length='year'))
    y = choose_years(raw)
    raw['cap_month'] = aggregate(fetch, 'capital_v2', ['demarcation.code', 'financial_period.period'],
                                 cut(financial_year_end__year=y['capital_current'], amount_type__code='ACT',
                                     capital_type__code=CAPEX, period_length__length='month'))
    raw['cap_function'] = aggregate(fetch, 'capital_v2', ['demarcation.code', 'financial_year_end.year', 'function.code'],
                                    cut(financial_year_end__year=sorted({y['capital_audited'], y['capital_audited_adjusted']}),
                                        amount_type__code='AUDA', capital_type__code=CAPEX, period_length__length='year'))
    raw['functions'] = members(fetch, 'incexp_v2', 'function')     # the same government_functions_v2 table, with its classes

    raw['grant_months'] = aggregate(fetch, 'grants_v2', ['financial_year_end.year', 'financial_period.period'],
                                    cut(amount_type__code='ACT'))
    gy = grants_year(raw)
    raw['grants'] = aggregate(fetch, 'grants_v2', ['demarcation.code', 'grant.code', 'amount_type.code'],
                              cut(financial_year_end__year=gy, amount_type__code=['ORGB', 'ADJB', 'TRFR', 'ACT']))
    raw['grant_names'] = members(fetch, 'grants_v2', 'grant')
    raw['grant_types'] = aggregate(fetch, 'grants_v2', ['amount_type.code', 'amount_type.label'],
                                   cut(financial_year_end__year=gy))

    raw['rm'] = aggregate(fetch, 'repmaint_v2', ['demarcation.code', 'financial_year_end.year', 'item.code'],
                          cut(financial_year_end__year=window, amount_type__code='AUDA', period_length__length='year'))
    raw['rm_items'] = members(fetch, 'repmaint_v2', 'item')
    raw['ppe'] = aggregate(fetch, 'financial_position_v2', ['demarcation.code', 'financial_year_end.year', 'amount_type.code'],
                           cut(financial_year_end__year=window, item__code=PPE, amount_type__code=['AUDA', 'ORGB', 'ADJB'],
                               period_length__length='year'))
    raw['cap_rm'] = aggregate(fetch, 'capital_v2', ['demarcation.code', 'financial_year_end.year'],
                              cut(financial_year_end__year=window, amount_type__code='AUDA', capital_type__code='REPAIR_MNT',
                                  period_length__length='year'))
    raw['munis'] = fetch(f'{API}/municipalities/facts', {'pagesize': PAGE}).get('data') or []
    return raw


# ------------------------------------------------------------------ years

def by_muni(cells, *keys):
    out = {}
    for c in cells:
        if c.get('amount.sum') is None:
            continue
        out.setdefault(c['demarcation.code'], {})[tuple(c[k] for k in keys) if len(keys) > 1 else c[keys[0]]] = c['amount.sum']
    return out


def choose_years(raw):
    """capital_audited           the latest year with audited actuals for at least half the municipalities
       capital_audited_adjusted  the latest such year that also has adjusted budgets, so the spend share
                                 against the adjusted budget can be given (in Dec 2026 the cube had no
                                 adjusted budgets for 2024/25, the latest audited year)
       capital_current           the latest year with original budgets for at least half: the budget year"""
    cap = by_muni(raw['cap_year'], 'financial_year_end.year', 'amount_type.code')
    half = len(cap) / 2
    have = lambda y, *types: sum(1 for v in cap.values() if all((y, t) in v for t in types)) >= half
    years = sorted({y for v in cap.values() for y, _ in v})
    audited = [y for y in years if have(y, 'AUDA')]
    if not audited:
        raise CheckError('capital_v2 has no year with audited actuals for half the municipalities')
    adjusted = [y for y in audited if have(y, 'AUDA', 'ADJB')]
    current = [y for y in years if have(y, 'ORGB') and y > audited[-1]]
    if not adjusted or not current:
        raise CheckError('capital_v2 has no audited year with adjusted budgets, or no budget year after the audited one')
    return {'capital_audited': audited[-1], 'capital_audited_adjusted': adjusted[-1], 'capital_current': current[-1]}


def grants_year(raw):
    """The latest year whose twelfth month of grant spending is in the cube: the latest complete year."""
    ys = [c['financial_year_end.year'] for c in raw['grant_months'] if c['financial_period.period'] == 12 and c.get('amount.sum') is not None]
    if not ys:
        raise CheckError('grants_v2 has no complete year of spending')
    return max(ys)


# ------------------------------------------------------------------ contacts and privacy

GENERIC_MAILBOX = {'info', 'enquiries', 'enquiry', 'admin', 'records', 'reception', 'customercare', 'customer', 'care',
                   'service', 'services', 'feedback', 'communications', 'media', 'webmaster', 'contact', 'queries',
                   'complaints', 'helpdesk', 'mail', 'office', 'registry'}
EMAIL = re.compile(r'[\w.+-]+@[\w-]+(?:\.[\w-]+)+')
# 06x, 07x and 08x numbers, with or without +27 / 0027 / (0), in any spacing. 08x also catches
# shared-cost and VoIP lines (086x, 087x); those are withheld too rather than guessed about.
MOBILE = re.compile(r'(?<!\d)\(?(?:(?:\+|00)?27[\s-]*(?:\(0\)[\s-]*)?|0)\(?[678](?:[\s\-)]*\d){8}(?!\d)')


def personal_email(s):
    """An e-mail address is taken as personal unless its mailbox is a generic office word."""
    for m in EMAIL.finditer(s):
        local = m.group(0).split('@')[0].lower()
        if not all(w in GENERIC_MAILBOX for w in re.split(r'[\W_\d]+', local) if w):
            return m.group(0)
    return None


def privacy_check(obj, path=''):
    """Raise CheckError if any string in the output holds a personal e-mail address or a mobile number."""
    if isinstance(obj, dict):
        for k, v in obj.items():
            privacy_check(k, path)
            privacy_check(v, f'{path}.{k}' if path else k)
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            privacy_check(v, f'{path}[{i}]')
    elif isinstance(obj, str):
        if personal_email(obj):
            raise CheckError(f'{path} holds an e-mail address that may be personal')
        if MOBILE.search(obj):
            raise CheckError(f'{path} holds a number that matches the 06x/07x/08x mobile pattern')


def clean(s):
    s = re.sub(r'\s+', ' ', s or '').strip(' ,')
    return s or None


def website(url):
    """Repairs the capture errors seen in the cube: a doubled scheme, a mailbox written into the
    host ('http://name@host' is host 'host'), and a bare 'http://'."""
    u = clean(url)
    if not u:
        return None
    u = re.sub(r'^(https?://)+(?=https?://)', '', u, flags=re.I)
    p = urllib.parse.urlsplit(u if re.match(r'^https?://', u, re.I) else 'http://' + u)
    host = p.netloc.rsplit('@', 1)[-1]
    if '.' not in host:
        return None
    return urllib.parse.urlunsplit((p.scheme, host, p.path, p.query, ''))


def contact(row, notes):
    code = row['municipality.demarcation_code']
    phone = clean(row.get('municipality.phone_number'))
    if phone and MOBILE.search(phone):
        notes.append(f'{code}: switchboard number not published, it matches the 06x/07x/08x mobile pattern')
        phone = None
    url = website(row.get('municipality.url'))
    raw_url = clean(row.get('municipality.url'))
    if raw_url and url != raw_url and raw_url != 'http://':
        notes.append(f'{code}: website repaired from the cube value')
    out = {'phone': phone, 'website': url,
           'street': clean(', '.join(clean(row.get(f'municipality.street_address_{i}')) or '' for i in range(1, 5))),
           'postal': clean(', '.join(clean(row.get(f'municipality.postal_address_{i}')) or '' for i in range(1, 4)))}
    return {k: v for k, v in out.items() if v}


# ------------------------------------------------------------------ build

def capital_row(original, adjusted, actual, actual_key='actual'):
    row = {'original': money(original), 'adjusted': money(adjusted), actual_key: money(actual)}
    base, base_name = (adjusted, 'adjusted') if adjusted is not None else (original, 'original')
    if actual is not None:
        if actual < 0:
            row['check'] = f'negative {actual_key.replace("_", " ")}'
        elif base and base > 0 and actual > RATIO_LIMIT * base:
            row['check'] = f'{actual_key.replace("_", " ")} is {times(actual, base)} times the {base_name} budget'
        elif base and base > 0:
            row[f'spent_pct_{base_name}'] = pct(actual, base)
    for k, v in (('original', original), ('adjusted', adjusted)):
        if v is not None and v < 0:
            row['check'] = (row.get('check', '') + '; ' if row.get('check') else '') + f'negative {k} budget'
    return {k: v for k, v in row.items() if v is not None}


def build(raw, today=None):
    today = today or dt.date.today()
    notes, checks = [], {}
    years = choose_years(raw)
    ya, yb, yc = years['capital_audited'], years['capital_audited_adjusted'], years['capital_current']
    gy = grants_year(raw)

    cap = by_muni(raw['cap_year'], 'financial_year_end.year', 'amount_type.code')
    months = by_muni(raw['cap_month'], 'financial_period.period')
    fn_class = {f['function.code']: f.get('function.subcategory_label') or f.get('function.category_label')
                for f in raw['functions']}
    fn = by_muni(raw['cap_function'], 'financial_year_end.year', 'function.code')
    grants = by_muni(raw['grants'], 'grant.code', 'amount_type.code')
    grant_names = {g['grant.code']: clean(g.get('grant.label')) for g in raw['grant_names']}
    line_items = {i['item.code'] for i in raw['rm_items'] if i.get('item.return_form_structure', 'line_item') == 'line_item'}
    rm = by_muni(raw['rm'], 'financial_year_end.year', 'item.code')
    ppe = by_muni(raw['ppe'], 'financial_year_end.year', 'amount_type.code')
    cap_rm = by_muni(raw['cap_rm'], 'financial_year_end.year')
    mrows = {r['municipality.demarcation_code']: r for r in raw['munis']}

    # The current municipalities are those with a budget in the budget year or grants in the grant year;
    # the municipalities cube also lists the 35 disestablished in 2016.
    codes = sorted({m for m, v in cap.items() if (yc, 'ORGB') in v} | set(grants))
    flagged = {'capital': [], 'grants': [], 'repairs': []}
    fn_mismatch, fn_checked, unclassified = [], 0, set()
    repair_years, rm_compare = {}, {}
    out = {}
    for code in codes:
        e = {}
        row = mrows.get(code)
        if row:
            e['name'] = clean(row.get('municipality.name'))
            e['category'] = clean(row.get('municipality.category'))
        else:
            notes.append(f'{code}: not in the municipalities cube, so no name or contact details')

        # capital
        v, rows = cap.get(code, {}), {}
        for y in sorted({yb, ya}):
            if (y, 'AUDA') in v:
                rows[fy(y)] = capital_row(v.get((y, 'ORGB')), v.get((y, 'ADJB')), v[(y, 'AUDA')])
        if (yc, 'ORGB') in v or (yc, 'ADJB') in v or code in months:
            m = months.get(code, {})
            r = capital_row(v.get((yc, 'ORGB')), v.get((yc, 'ADJB')), sum(m.values()) if m else None, 'actual_ytd')
            if m:
                last = max(m)
                r['ytd_to'] = f'{MONTHS[last - 1]} {yc - 1 if last <= 6 else yc}'
            rows[fy(yc)] = r
        for y, r in rows.items():
            if 'check' in r:
                flagged['capital'].append(f'{code} {y}')
        if rows:
            e['capital'] = rows

        # capital by function: the latest audited year whose actual passed the checks
        f = fn.get(code, {})
        for y in sorted({ya, yb}, reverse=True):
            r = rows.get(fy(y))
            if not r or 'check' in r or 'actual' not in r:
                continue
            split = {}
            for (fy_, fcode), amount in f.items():
                if fy_ == y:
                    cls = fn_class.get(fcode)
                    if not cls:
                        unclassified.add(fcode)
                        cls = f'Function {fcode}'
                    split[cls] = split.get(cls, 0) + amount
            fn_checked += 1
            if abs(sum(split.values()) - v[(y, 'AUDA')]) > 1:
                fn_mismatch.append(f'{code} {fy(y)}')
            else:
                e['capital_by_function'] = {'year': fy(y), 'actual': {k: money(split[k]) for k in sorted(split, key=lambda k: -abs(split[k])) if round(split[k], 2)}}
            break

        # grants
        g, gout = grants.get(code, {}), {}
        for gc in sorted({k[0] for k in g} - NOT_CONDITIONAL):
            alloc, orig, trf, spent = (g.get((gc, t)) for t in ('ADJB', 'ORGB', 'TRFR', 'ACT'))
            if not any((alloc, orig, trf, spent)):
                continue
            r = {'allocation': money(alloc), 'transferred': money(trf), 'spent': money(spent)}
            problems = [f'negative {k}' for k, x in (('allocation', alloc), ('transferred', trf), ('spending', spent)) if x is not None and x < 0]
            if spent and spent > 0 and not problems:
                if not trf:
                    problems.append('spent, no transfer in the cube')
                elif spent > trf + 1:
                    problems.append('spent more than transferred')
            if trf and trf > 0 and spent is not None and not problems:
                r['unspent_pct'] = pct(trf - spent, trf)
            if problems:
                r['check'] = '; '.join(problems)
                flagged['grants'].append(f'{code} {gc}')
            gout[gc] = {k: x for k, x in r.items() if x is not None}
        if gout:
            e['grants'] = gout

        # repairs and maintenance in the municipality's latest audited year, and PPE on the same basis:
        # audited, same year, and a year-end balance
        rmv = {k: x for k, x in rm.get(code, {}).items() if k[1] in line_items}
        if rmv:
            ry = max(k[0] for k in rmv)
            amount = sum(x for k, x in rmv.items() if k[0] == ry)
            r = {'year': fy(ry), 'amount': money(amount)}
            repair_years[fy(ry)] = repair_years.get(fy(ry), 0) + 1
            p = ppe.get(code, {})
            audited, budget = p.get((ry, 'AUDA')), p.get((ry, 'ORGB'), p.get((ry, 'ADJB')))
            if (code, ry) not in rm_compare and ry in cap_rm.get(code, {}):
                rm_compare[(code, ry)] = (amount, cap_rm[code][ry])
            if amount < 0:
                r['check'] = 'negative amount'
                flagged['repairs'].append(code)
            if audited is None:
                r['ppe_note'] = 'no audited PPE in the cube for this year'
            elif not budget or budget <= 0:
                r['ppe_note'] = 'no budgeted PPE to confirm the audited figure is a year-end balance'
            elif audited <= 0:
                r['ppe_note'] = 'audited PPE is zero or negative'
            elif not 0.5 <= audited / budget <= 2:
                r['ppe_note'] = f'audited PPE is {times(audited, budget)} times the budgeted year-end PPE, so not on the same basis'
            elif 'check' not in r:
                r['ppe'] = money(audited)
                r['pct_of_ppe'] = pct(amount, audited)
            e['repairs'] = r

        if row:
            e['contact'] = contact(row, notes)
        out[code] = {k: x for k, x in e.items() if x}

    # cross-check: repmaint_v2 against capital_v2's own repairs-and-maintenance capital type
    agree = [k for k, (a, b) in rm_compare.items() if abs(a - b) <= max(1, 0.01 * abs(b))]
    checks['repairs_vs_capital_v2_repair_mnt'] = {'compared': len(rm_compare), 'within_1pct': len(agree)}
    checks['capital_by_function_vs_total'] = {'compared': fn_checked, 'within_R1': fn_checked - len(fn_mismatch), 'mismatched': fn_mismatch}
    checks['flagged'] = {k: len(v) for k, v in flagged.items()}
    if unclassified:
        notes.append(f'capital_v2 function codes with no class in incexp_v2: {", ".join(sorted(unclassified))}')

    grant_checks = [g.get('check', '') for e in out.values() for g in e.get('grants', {}).values()]
    published = {gc for e in out.values() for gc in e.get('grants', {})}
    never_transferred = sorted(published - {gc for v in grants.values() for (gc, t), x in v.items() if t == 'TRFR' and x})
    neg_classes = sum(1 for e in out.values() for x in e.get('capital_by_function', {}).get('actual', {}).values() if x < 0)
    notes[:0] = [
        f'Capital: actuals more than {RATIO_LIMIT} times the budget, or negative, are published as received with a "check" and no spend share: '
        + (', '.join(flagged['capital']) or 'none') + '.',
        f'Capital: {fy(yb)} is the latest audited year with adjusted budgets in the cube.' if ya == yb else
        f'Capital: the latest audited year is {fy(ya)}; the cube has no adjusted budgets for it, so its spend share is against the original budget. '
        f'{fy(yb)} is the latest audited year with adjusted budgets.',
        f'Capital: {fy(yc)} actual_ytd is the sum of the monthly in-year actuals (ACT) reported so far; ytd_to is the last month reported. '
        'The next budget year has only MTREF forecasts in the cube and is not published.',
        f'Capital by function: {neg_classes} classes have a negative audited amount; they are published as received.',
        f'Grants: {sum("more than transferred" in c for c in grant_checks)} grant lines spent more than was transferred, which can include roll-overs from earlier years, '
        f'and {sum("no transfer" in c for c in grant_checks)} have spending but no transfer in the cube; they carry a "check" and no unspent share. '
        f'Grants with no transfer for any municipality: {", ".join(never_transferred) or "none"}.',
        'Grants: the equitable share (ESG) is left out because it is not a conditional grant.',
        'Repairs: pct_of_ppe is given only when the audited PPE is between half and twice the budgeted year-end PPE, '
        'because for some municipalities and years the cube holds the year\'s movement instead of the balance.',
    ]
    meta = {
        'built': today.isoformat(),
        'source': {'api': API, 'cubes': {k: f'{API}/{k}' for k in ('capital_v2', 'grants_v2', 'repmaint_v2', 'financial_position_v2', 'municipalities', 'incexp_v2')},
                   'docs': 'https://municipaldata.treasury.gov.za/docs', 'terms': 'https://municipalmoney.gov.za/terms',
                   'publisher': 'National Treasury, Municipal Money'},
        'years': {'capital_audited': fy(ya), 'capital_audited_adjusted_budget': fy(yb), 'capital_budget_year': fy(yc),
                  'capital_by_function': f'{fy(ya)}, or {fy(yb)} where {fy(ya)} is flagged',
                  'grants': fy(gy), 'repairs': dict(sorted(repair_years.items(), reverse=True))},
        'amount_types': {
            'capital': {r['amount_type.code']: r['amount_type.label'] for r in raw['cap_types'] if r['amount_type.code'] in ('ORGB', 'ADJB', 'AUDA', 'ACT')},
            'grants': {r['amount_type.code']: r['amount_type.label'] for r in raw['grant_types'] if r['amount_type.code'] in ('ADJB', 'TRFR', 'ACT')}},
        'fields': {
            'category': 'A metro, B local, C district (municipalities cube)',
            'capital': 'per year: original (ORGB), adjusted (ADJB), actual (AUDA) or actual_ytd (ACT months summed, ytd_to the last month with a figure), '
                       'spent_pct_adjusted or, with no adjusted budget, spent_pct_original; capital types NEW + RENEWAL + UPGRADING. '
                       'check says why a value is flagged',
            'capital_by_function': 'audited actual by the function subcategory of the government_functions_v2 table (read from incexp_v2, which shares it)',
            'grants': 'allocation = ADJB, transferred = TRFR, spent = ACT summed over the 12 months, unspent_pct = (transferred - spent) / transferred',
            'repairs': 'repmaint_v2 line items, audited (AUDA), in the latest year the municipality has them; ppe = financial_position_v2 item 0230 AUDA, same year. '
                       'Treasury\'s 8 % norm (MFMA Circular 71) also counts investment property, so pct_of_ppe is not that ratio.',
            'contact': 'municipalities cube: phone_number, url, street_address_1-4, postal_address_1-3. The officials cube is not used.'},
        'grant_names': {gc: grant_names.get(gc) for gc in sorted({gc for e in out.values() for gc in e.get('grants', {})})},
        'checks': checks,
        'notes': notes,
    }
    doc = {'meta': meta, 'municipalities': out}
    privacy_check(doc)
    return doc


def dumps(doc):
    """Compact JSON with one municipality per line, so quarterly commits show readable diffs."""
    head = json.dumps(doc['meta'], ensure_ascii=False, separators=(',', ':'))
    rows = ',\n'.join(json.dumps(k) + ':' + json.dumps(v, ensure_ascii=False, separators=(',', ':')) for k, v in doc['municipalities'].items())
    return '{"meta":' + head + ',\n"municipalities":{\n' + rows + '\n}}\n'


def write(doc, path, previous=None):
    """Write doc to path unless it equals the previous file apart from the build date. Returns True if written."""
    prev = None
    if previous and os.path.exists(previous):
        with open(previous, encoding='utf-8') as fh:
            prev = json.load(fh)
    if prev:
        if len(doc['municipalities']) < len(prev.get('municipalities', {})) - 5:
            raise CheckError(f"municipalities would fall from {len(prev['municipalities'])} to {len(doc['municipalities'])}")
        same = lambda d: {**d, 'meta': {k: v for k, v in d['meta'].items() if k != 'built'}}
        if same(prev) == same(json.loads(dumps(doc))):
            return False
    if len(doc['municipalities']) < MIN_MUNIS:
        raise CheckError(f"only {len(doc['municipalities'])} municipalities")
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write(dumps(doc))
    return True


def summary(doc):
    m, c = doc['municipalities'], doc['meta']['checks']
    return (f"muni_finance.json: {len(m)} municipalities; years {doc['meta']['years']['capital_audited']} audited capital, "
            f"{doc['meta']['years']['grants']} grants, repairs years {doc['meta']['years']['repairs']}; flagged {c['flagged']}")


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else OUT
    try:
        doc = build(fetch_all(http_json))
        written = write(doc, path, previous=path)
    except (CheckError, RuntimeError, ValueError, OSError) as e:
        print(f'muni_finance: FAILED, nothing written: {e}', file=sys.stderr)
        return 1
    print(summary(doc) + ('' if written else ' (unchanged, not written)'))
    return 0


if __name__ == '__main__':
    sys.exit(main())
