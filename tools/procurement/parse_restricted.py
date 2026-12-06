"""Parse the National Treasury Restricted Suppliers report into restricted.json.
Usage: curl -sL https://ocpo.treasury.gov.za/RestrictedSupplier/RestrictedSuppliersReport.pdf -o rs.pdf
       pdftotext -layout rs.pdf rs.txt && python3 parse_restricted.py rs.txt restricted.json
"""
import re, json, sys
src = sys.argv[1] if len(sys.argv) > 1 else 'rs.txt'
out = sys.argv[2] if len(sys.argv) > 2 else 'restricted.json'
E, cur = [], None
ROW = re.compile(r'\s{0,12}(\d{1,4})\s+(\S.*?)\s{2,}(\S+)\s{2,}(Restricted Supplier|Tender Defaulter)\s{2,}(.*?)\s{2,}'
                 r'(\d{4}-\d\d-\d\d)\s+(\d{4}-\d\d-\d\d)\s+(.*)$')
for line in open(src, encoding='utf-8', errors='replace').read().split('\n'):
    m = ROW.match(line)
    if m:
        cur = dict(n=int(m.group(1)), name=m.group(2).strip(), reg=m.group(3), type=m.group(4),
                   reason=m.group(5).strip(), frm=m.group(6), to=m.group(7), by=m.group(8).strip())
        E.append(cur); continue
    if cur and line.strip() and not re.search(r'Name of Supplier|Registration Number|Report|Page \d', line):
        nm, rs, by = line[10:38].strip(), line[78:120].strip(), line[150:].strip()
        if nm: cur['name'] += ' ' + nm
        if rs: cur['reason'] += ' ' + rs
        if by: cur['by'] += ' ' + by
json.dump(E, open(out, 'w'), indent=0)
print(len(E), 'entries')
