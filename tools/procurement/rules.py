"""Rules shared by build_layers.py: which award lines are construction, which values look like capture
errors, enterprise types and supplier names. Kept apart so test_build.py can check them without a build."""
import re

# ---------- construction scope ----------
EXCL = re.compile(r'consult|professional|psp|panel of|feasibility|design guidelines|catering|cleaning|'
                  r'security service|guarding|repair of portable|analyser|calibration|'
                  r'appointment of (an? )?((civil|structural|mechanical|electrical)( and structural)? )?engineers?\b|'
                  r'architectural services|environmental assessment practitioner|construction (monitoring|supervision)|'
                  r'quality verification|hydrogeological investigation', re.I)
# Work that makes a line construction even when it also supplies goods ("contruction" and "instanll" are in the data).
WORK = re.compile(r'\binsta|\berect|\bcons?truct(ion)? of\b|\bcons?truct\b|\bbuild(ing)? (of|works)\b|\bcivil|\bworks\b|'
                  r'repair|refurb|upgrad|rehabilit|renovat|replac|modif|demoli|paving|fenc|assembl|rigging|road marking', re.I)
SUPPLY = re.compile(r'\bsupply,? (and|&) deliver|\bsupply, deliver|^\W*(the )?(supply|purchase) of\b', re.I)
# Firms called "consulting" often build (a JV partner on TCTA's MCWAP-2A, school sanitation, housing), so a
# consulting firm's line goes only when its description names no construction at all.
BUILT = re.compile(WORK.pattern + r'|cons?truction|maint|road|hous|units?\b|toilet|sanit|borehole|drill|pipe|reservoir|'
                   r'water|electrif|\bbuild|gravel|earthworks|infrastructure|reticulation|tiles|storage', re.I)
# Work that eTenders lists under the construction categories but a contractor would not build.
NOT_BUILT = re.compile(r'cons?truct|\bbuild\b|\bbuilding\b|civil|\binsta(ll|la)', re.I)
STUDIES = re.compile(r'condition assessments?|\bconduct an? (\w+ ){0,2}assessment|\bvaluations?\b|\bstud(y|ies)\b', re.I)
# Design proposals are professional work unless the contractor also builds ("design and build", "design and construction").
DESIGN = re.compile(r'proposals? for the design', re.I)
OPERATIONS = re.compile(r'cargo handling|handling services|office accommodation|vending system|\blease of\b|\bleasing\b', re.I)
PLANT = re.compile(r'\b(maint|servic|repair)\w*\b.{0,80}\b(generators?|ups|uninterruptible|lifts?|escalators?|air[- ]?condition\w*|'
                   r'instrumentation|cctv|diesel engines?|telemetry|compressors?)\b', re.I)
PLANT_LABOUR = re.compile(r'(mechanical|c ?& ?i) maintenance|maintenance labour', re.I)
RENEWAL = re.compile(r'rehabilitat|upgrad|refurbish', re.I)

# Award lines and open tenders that are not construction work. The first rule that matches is the reason recorded.
SCOPE = [
    # A study or design that is part of building work stays in: "design and build", "installation ... including studies".
    ('professional or other services', lambda d, s: EXCL.search(d) or (STUDIES.search(d) and not NOT_BUILT.search(d)
                                                                       and not RENEWAL.search(d))
                                                    or (DESIGN.search(d) and not re.search(r'cons?truct|\bbuild\b', d, re.I))),
    ('supply and delivery only', lambda d, s: SUPPLY.search(d) and not WORK.search(d)),
    ('radar equipment', lambda d, s: re.search(r'\bradars?\b', d, re.I) and not re.search(r'tower|cons?truct', d, re.I)),
    ('operations, not construction', lambda d, s: OPERATIONS.search(d) and not WORK.search(d)),
    ('equipment maintenance', lambda d, s: (re.search(r'\b(maint|servic|repair)\w*\b.{0,60}\b(transformers?|switch ?gears?|'
                                                      r'locomotives?)\b', d, re.I) and not re.search(r'cons?truct|\bbuild|civil', d, re.I))
                                           or (PLANT.search(d) and not NOT_BUILT.search(d))
                                           # "mechanical maintenance and refurbishment of pump stations and treatment works" is works
                                           or (PLANT_LABOUR.search(d) and not NOT_BUILT.search(d) and not WORK.search(d))),
    ('consulting firm, no construction named', lambda d, s: re.search(r'consult', s, re.I) and not BUILT.search(d)),
]
def out_of_scope(desc, supplier):
    return next((name for name, test in SCOPE if test(desc, supplier)), None)

def open_out_of_scope(desc):
    return out_of_scope(desc, '')     # no supplier yet, so the consulting-firm rule never applies

# ---------- checks for capture errors ----------
# Upper tender value limit of each CIDB contractor grade, in rand (grade 9: none). Believed to be the limits of the
# 2019 adjustment of the Construction Industry Development Regulations (Government Gazette 42561, 5 July 2019,
# in force 7 October 2019), but not yet checked against the gazette: confirm them before relying on the flag.
CIDB_GRADE_LIMIT = {1: 500e3, 2: 1e6, 3: 3e6, 4: 6e6, 5: 10e6, 6: 20e6, 7: 60e6, 8: 200e6, 9: None}
# Values include VAT and escalation, and term or as-and-when contracts total several orders at the grade
# (Midvaal's three-year terms reach 3 to 5,4 times the limit, and the 5,4 one is flagged), while the capture
# errors found were 38 to 88 times it.
GRADE_MARGIN = 5
GRADE = re.compile(r'\b([1-9]) ?(?:GB|CE|EB|EP|ME|S[A-Q])(?: ?-? ?PE)?\b|\bgrad(?:e|ing) *:? *([1-9])\b(?! *(?:mpa|kv|mm|m\b|km|%))', re.I)
SMALL_ASSET = re.compile(r'\bschools?\b|\bclassrooms?\b|\bclinics?\b|\bhalls?\b|\bcr[eè]ches?\b|\bhouses?\b|housing units?|'
                         r'\btoilets?\b|\bablutions?\b|\blibrar(y|ies)\b|community cent(re|er)|multi-?purpose cent(re|er)|'
                         r'road repairs?|repairs? (of|to) (the )?roads?|potholes?', re.I)
REPAIR = re.compile(r'repair|refurb|maint|renovat|site \d', re.I)

def cidb_grade(desc):
    """Highest CIDB grade a description asks for ("8 GB or higher", "7CE", "grade 6"), or None."""
    g = [int(a or b) for a, b in GRADE.findall(desc or '')]
    return max(g) if g else None

def value_check(v, desc):
    """A value that is probably a capture error: far above the CIDB grade the tender asks for,
    or R 1 bn or more for repair work or a small asset such as a school or clinic."""
    g = cidb_grade(desc)
    if g and CIDB_GRADE_LIMIT[g] and v > GRADE_MARGIN * CIDB_GRADE_LIMIT[g]: return True
    return v >= 1e9 and bool(SMALL_ASSET.search(desc) or REPAIR.search(desc))

def etype(raw):
    """EME, QSE, GEN or OTHER from eTenders' free-text enterprise type. The front end's normaliseEtype in
    js/procurement-data.js should give the same: change both together."""
    s = (raw or '').strip().lower()
    if re.search(r'\beme\b|\beme\d|exempt|emerging', s): return 'EME'
    if re.search(r'\bqse|qualifying small', s): return 'QSE'
    if re.search(r'^gen?\b|generic|\blme\b|^large', s): return 'GEN'
    return 'OTHER'

def supplier_name(s):
    """Upper case, single spaces, brackets balanced. eTenders wraps many names in brackets and cuts some off inside one."""
    s = re.sub(r'\s+', ' ', s or '').strip().upper()
    depth, wrapped = 0, s[:1] == '(' and s[-1:] == ')'
    for i, ch in enumerate(s):
        depth += (ch == '(') - (ch == ')')
        if depth == 0 and i < len(s) - 1: wrapped = False
    if wrapped: s = s[1:-1].strip()
    out, depth = [], 0
    for ch in s:
        if ch == ')' and not depth: continue
        depth += (ch == '(') - (ch == ')')
        out.append(ch)
    return ''.join(out).strip() + ')' * depth

# South African phone numbers as written in tender notices: 0xx xxx xxxx, +27 xx xxx xxxx, (0xx) xxx xxxx,
# with spaces, dashes or nothing between the groups.
PHONE = re.compile(r'(?:\+27\s?\(?0?|\(0|(?<![\w/.-])0)\d{2}\)?[\s-]?\d{3}[\s-]?\d{4}(?![\w-])')
EMAIL = re.compile(r'[\w.+-]+@[\w-]+(?:\.[\w-]+)+')
_NAME_LINE = re.compile(r"^\s*(?:(?:mr|mrs|ms|dr|prof)\.?\s+)?[A-Z][a-z'’-]+(?:\s+[A-Z][a-z'’-]+){0,3}\s*$", re.I)
_SENTENCE = re.compile(r'[^.!?;\n]*(?:[.!?;]|$)')
REMOVED = '[contact details removed]'

def scrub_contacts(text):
    """A description without the phone numbers and e-mail addresses quoted in it, which name officials.
    A line with a number goes from the start of its sentence; a short name on the line before goes too."""
    if not text: return text
    lines = re.split(r'\r?\n', text)
    out = []
    for line in lines:
        if PHONE.search(line) or EMAIL.search(line):
            if out and _NAME_LINE.match(out[-1]) and not re.search(r'\d', out[-1]): out.pop()
            kept = []
            for m in _SENTENCE.finditer(line):
                part = m.group(0)
                if not part: continue
                if PHONE.search(part) or EMAIL.search(part):
                    kept.append(' ' + REMOVED)
                    break
                kept.append(part)
            line = ''.join(kept).strip()
        out.append(line)
    return '\n'.join(out)

def has_contacts(text):
    return bool(text) and bool(PHONE.search(text) or EMAIL.search(text))
