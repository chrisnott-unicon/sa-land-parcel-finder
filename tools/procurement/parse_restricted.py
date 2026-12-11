"""Parse the National Treasury Restricted Suppliers report into restricted.json.
Usage: curl -sL https://ocpo.treasury.gov.za/RestrictedSupplier/RestrictedSuppliersReport.pdf -o rs.pdf
       pdftotext -layout rs.pdf rs.txt && python3 parse_restricted.py rs.txt restricted.json

pdftotext places the columns differently on each page, sometimes leaves a single space between a long name
and the registration number, and wraps long cells over several lines. So a row is found by the line that
holds both its number and its two dates. On that line the number, registration, type and dates are found by
their pattern, and the text between them by where it lies. A wrapped line goes with the row that blank lines
group it with, or else with the row line above it, and to the column where it starts, with the columns taken
from that page's row lines.

Only companies are written: the report also lists people by name and ID number, and those are never kept.
The rows are checked for text run together from other rows, and the parse fails rather than write them.
"""
import json, re, sys

DATE = r'\d{4}-\d\d-\d\d'
DATES = re.compile(rf'({DATE})\s+({DATE})')
NUM = re.compile(r'\s*(\d{1,4})\s')
TYPE = re.compile(r'Restricted(\s+Supplier)?|Tender(\s+Defaulter)?')    # the second word may wrap to the next line
COMPANY = re.compile(r'^\d{4}/\d{6}/\d{2}$')
REG = re.compile(r'\b(\d{4}/\d{6}/\d{2}|\d{13})\b')
HEADER = re.compile(r'\b(Name of (Supplier|Person)|Supplier Name|Registration|Identity|Number|Restricted By|Restriction'
                    r'|Reason|Date|From|To|Type|No\.?)(?!\S)')
FOOTER = re.compile(r'Generated on|Page \d+ of \d+|^\s*(Page\s*)?\d+\s*(of|/)\s*\d+\s*$')
# Header or footer text inside a cell means rows were run together.
STRAY = re.compile(r'Name of (Supplier|Person)|Registration Number|Identity Number|Generated on|Page \d+ of \d+')
FIELDS = ['n', 'name', 'reg', 'type', 'reason', 'frm', 'to', 'by']


def runs(line):
    """(start, text) of each run of text; runs are split at two or more spaces."""
    return [(m.start(), m.group(0)) for m in re.finditer(r'\S+(?: \S+)*', line)]


def row_line(line):
    return bool(NUM.match(line) and DATES.search(line))


def row_cells(line):
    """A row line's cells, and where each starts."""
    n, d = NUM.match(line), DATES.search(line)
    r, t = REG.search(line, n.end(1), d.start()), TYPE.search(line, n.end(1), d.start())
    name_end = r.start() if r else t.start() if t else d.start()
    spans = {'n': n.span(1), 'name': (n.end(1), name_end), 'reg': r.span() if r else None, 'type': t.span() if t else None,
             'reason': (t.end() if t else r.end() if r else name_end, d.start()), 'frm': d.span(1), 'to': d.span(2),
             'by': (d.end(), len(line))}
    if r and t:
        spans['reg'] = (r.start(), t.start())       # anything between the two fails the check
    out, starts = {}, {}
    for k, span in spans.items():
        text = line[span[0]:span[1]] if span else ''
        out[k] = text.strip()
        if out[k]:
            starts[k] = span[0] + len(text) - len(text.lstrip())
    return out, starts


def columns(lines):
    """Start of each column on one page, from its row lines."""
    starts = {}
    for line in filter(row_line, lines):
        for k, v in row_cells(line)[1].items():
            starts[k] = min(starts.get(k, v), v)
        starts.setdefault('after_n', NUM.match(line).end(1) + 1)
    if 'name' not in starts and 'after_n' in starts:
        starts['name'] = starts['after_n']          # every name wraps around its row number, as when cells are centred
    starts.pop('after_n', None)
    starts['n'] = 0
    return starts


def cells(line, cols):
    """A wrapped line's text by column, from where each run of text starts."""
    out, order = {}, sorted(cols.items(), key=lambda kv: kv[1])
    for start, text in runs(line):
        key = [k for k, s in order if start >= s - 2][-1]
        # Where a page's row lines give no start for the reason or Restricted By, their text lands one column early.
        if key == 'type' and not re.fullmatch(r'(Restricted|Tender)? ?(Supplier|Defaulter)?', text):
            key = 'reason'
        if key in ('frm', 'to') and not re.fullmatch(DATE, text):
            key = 'by'
        out[key] = out[key] + ' ' + text if key in out else text
    return out


def body(lines):
    """The lines of one page between its column headings and its footer, blank lines kept."""
    rows = [i for i, line in enumerate(lines) if row_line(line)]
    if not rows:
        return []
    top = max([i for i in range(rows[0]) if HEADER.search(lines[i])], default=-1) + 1
    end = next((i for i in range(rows[-1] + 1, len(lines)) if FOOTER.search(lines[i])), len(lines))
    return lines[top:end]


def centred(pages):
    """Whether cells sit in the middle of their rows rather than at the top. Then a row line can lack the name
    or the registration number, or the first word of a type can stand on a line of its own; at the top, never."""
    for cols, lines in pages:
        for line in filter(str.strip, lines):
            if row_line(line):
                c = row_cells(line)[0]
                if not (c['name'] and c['reg']):
                    return True
            elif re.match(r'(Restricted|Tender)\b', cells(line, cols).get('type', '')):
                return True
    return False


def blocks(lines, parted):
    """The rows on one page as groups of lines, and whether blank lines part the rows. Where they do, a group
    holds a row's wrapped lines above and below its number; otherwise a row runs from one number to the next.
    A page with one row cannot show which, so it goes as the page before."""
    groups = [[]]
    for line in lines:
        if line.strip():
            groups[-1].append(line)
        elif groups[-1]:
            groups.append([])
    groups = [g for g in groups if g]
    if sum(map(row_line, lines)) > 1:
        parted = all(sum(map(row_line, g)) <= 1 for g in groups)
    if parted:
        return groups, parted
    groups = []
    for line in filter(str.strip, lines):
        if row_line(line) or not groups:
            groups.append([])
        groups[-1].append(line)
    return groups, parted


def parse(text):
    """Every row of the report, people included, as dicts with the keys in FIELDS and any stray text."""
    pages = [(columns(lines), lines) for lines in (page.split('\n') for page in text.split('\f'))]
    mid = centred([(cols, body(lines)) for cols, lines in pages])
    rows, cur, parted = [], None, False
    for cols, lines in pages:
        part = body(lines)
        if not part and any(REG.search(line) for line in lines):
            rows.append({k: '' for k in FIELDS} | {'stray': 'a page with numbers but no row read'})
        groups, parted = blocks(part, parted)
        if mid and not parted and part:
            # Centred cells spill above their row number, so without blank lines a wrapped line could belong to
            # the row above or below; fail rather than guess.
            rows.append({k: '' for k in FIELDS} | {'stray': 'centred cells and no blank lines between rows'})
        for group in groups:
            if any(map(row_line, group)) or cur is None:
                cur = {k: '' for k in FIELDS + ['stray']}   # text before the first row number fails the check
                rows.append(cur)
            for line in group:
                if row_line(line):
                    c = row_cells(line)[0]
                else:
                    c = cells(line, cols)
                    c['stray'] = c.pop('n', '')              # text left of the names: a piece of a footer or another row
                for k, v in c.items():
                    if v:
                        cur[k] = (cur[k] + ' ' + v).strip()
    for r in rows:
        r['n'] = int(r['n'] or 0)
        r['type'] = re.sub(r'\s+', ' ', r['type'])
    return rows


class MergedRows(ValueError):
    pass


def stray_number(name):
    """A piece of a registration number (it starts with the year, 19.. or 20..) left at the end of a name.
    Numbered company names such as "Greystone Trading 389" or "Ensemble Trading 2053 CC" are not caught."""
    return bool(re.search(r'\s(19|20)\d?$', name))


def check(rows):
    """Fail if any row looks run together with another, rather than publish it."""
    bad, prev = [], 0
    for r in rows:
        if not any(r[k] for k in FIELDS):
            bad.append(r['stray'])
            continue
        problems = [] if r['n'] else ['no row number']
        if r['n'] and r['n'] != prev + 1:
            problems.append(f'follows row {prev}: the report numbers its rows 1, 2, 3, ..., so a row was missed or misread')
        prev = r['n'] or prev
        if not (re.fullmatch(DATE, r['frm']) and re.fullmatch(DATE, r['to'])):
            problems.append('dates')
        if not REG.fullmatch(r['reg']):
            problems.append('registration or ID number')
        if r['type'] not in ('Restricted Supplier', 'Tender Defaulter'):
            problems.append('type')
        if not r['name']:
            problems.append('no name')
        if any(re.search(DATE, r[k]) for k in ('name', 'reason', 'by')):
            problems.append('a date in a text column')
        if any(STRAY.search(r[k]) for k in ('name', 'reason', 'by')):
            problems.append('page header or footer text')
        if r.get('stray'):
            problems.append(f"text left of the name column ({r['stray'][:20]!r})")
        if COMPANY.match(r['reg']) and stray_number(r['name']):
            problems.append('a stray number at the end of the name')
        if COMPANY.match(r['reg']) and re.search(r"\b[A-Z][A-Z'-]+, [A-Z]", r['name']):
            problems.append("a person's name")
        if problems:
            bad.append(f"row {r['n']} {r['name'][:60]!r}: {', '.join(problems)}")
    if bad:
        raise MergedRows('rows run together or misread:\n' + '\n'.join(bad))


def companies(rows):
    return [{k: r[k] for k in FIELDS} for r in rows if COMPANY.match(r['reg'])]


def main(src, out):
    with open(src, encoding='utf-8', errors='replace') as fh:
        rows = parse(fh.read())
    check(rows)
    keep = companies(rows)
    with open(out, 'w') as fh:
        json.dump(keep, fh, indent=0)
    print(len(rows), 'rows,', len(keep), 'companies')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'rs.txt', sys.argv[2] if len(sys.argv) > 2 else 'restricted.json')
