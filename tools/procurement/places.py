"""Places named in a tender description, used by build_layers.py (awards) and open_tenders.py (open tenders).

The eTenders town is usually the client's office, so a record is moved to a place its description names when
that can be done reliably:
- names are GeoNames postal places (ZA.txt) and settlements in the Nominatim cache (nom.json), matched as whole
  words, case and accents ignored, the longest name at each position, 4 letters or more;
- province names, district names, municipal names that are no place's name, and the words in STOP never count,
  nor does a name that is part of a longer one: after NEW, PORT, MOUNT and the other PREFIX words ("New Hanover"),
  before STREET, RIVER, LOCAL MUNICIPALITY and the other SUFFIX words ("Dube TradePort", "Pongola River"), in a
  list that ends in MUNICIPALITIES, or at the ends of a PRASA corridor ("Corridor 10 Roodepoort to Industria");
- a place must lie in a municipality of the tender's province and, when the client is a municipality, in that
  municipality, or else in a municipality the description names ("... Local Municipality", "City of ...");
- a name is skipped when its points that pass are more than 10 km apart, or when GeoNames has more of its points
  in other provinces than in the tender's;
- if the places left are only the tender town, nothing changes. Several places within 50 km of each other are
  plotted between them, others at the first named.
"""
import math, re, unicodedata

# Never a site: provinces and their spellings in the data.
PROVINCES = {'EASTERN CAPE', 'WESTERN CAPE', 'NORTHERN CAPE', 'FREE STATE', 'GAUTENG', 'KWAZULU NATAL', 'KWA ZULU NATAL',
             'KWAZULU', 'NATAL', 'KZN', 'LIMPOPO', 'MPUMALANGA', 'NORTH WEST', 'NORTHWEST', 'SOUTH AFRICA'}
PROVFIX = {'KZN': 'KwaZulu-Natal'}
# GeoNames places whose name is, in these descriptions, an ordinary word, a region, or the name of a facility,
# person or line elsewhere. Found by reading the matches in the awards and open tenders of 11 Dec 2026.
STOP = {
    'CENTRAL', 'INDUSTRIA', 'STATION', 'NORTH', 'SOUTH', 'EAST', 'WEST',
    'RUGBY',          # "Sports Ground (Rugby Field)"
    'HIGHVELD',       # a region, and "Highveld Line"
    'BEDFORD',        # Bedford Orthopaedic Unit, Mthatha, not the town Bedford
    'DUBE',           # Dube TradePort, and schools named after John Dube
}
# A word before a name that makes it a different place ("New Hanover" is not Hanover, "Farm Middleburg 231" is a
# farm) or an office the work is administered from ("under Vryheid Zululand District", "under cost centre Newcastle").
PREFIX = {'NEW', 'PORT', 'FORT', 'MOUNT', 'MT', 'EAST', 'WEST', 'NORTH', 'SOUTH', 'UPPER', 'LOWER', 'GREAT', 'GREATER',
          'LITTLE', 'OLD', 'KWA', 'LAKE', 'FARM', 'UNDER'}
# A word after a name that makes it a street, a firm, a river, a rail corridor, a client's office or a whole
# municipality or region rather than the site: "Pretoria Street", "Pongola River", "East London Corridor",
# "Nelspruit Regional Office", "Estcourt Cost Centre", "Ulundi Local Municipality", "Durban Region".
SUFFIX = {'STREET', 'ST', 'STR', 'ROAD', 'RD', 'AVENUE', 'AVE', 'DRIVE', 'LANE', 'CRESCENT', 'BOULEVARD', 'PARK',
          'TRADEPORT', 'RIVER', 'CORRIDOR', 'REGIONAL', 'COST', 'LOCAL', 'LM', 'DM', 'MUNICIPALITY', 'MUNICIPALITIES',
          'MUNICIPAL', 'METRO', 'METROPOLITAN', 'DISTRICT', 'DISTRICTS', 'REGION', 'REGIONS', 'PROVINCE', 'CLUSTER',
          'CIRCUIT'}
# After a list of names, a plural that makes them all municipalities or regions: "Msukaligwa, Mkhondo, Chief Albert
# Luthuli Municipalities".
PLURAL = {'MUNICIPALITIES', 'DISTRICTS', 'REGIONS'}
# Municipal names that Municipal Money (munis.json, the names both scripts are given) does not use but the boundary
# file and the descriptions do: "Msukaligwa, Mkhondo, Chief Albert Luthuli Municipalities".
MUNICIPAL_ALSO = {'Chief Albert Luthuli': 'MP301', 'Dr Pixley Ka Isaka Seme': 'MP304', 'Big Five Hlabisa': 'KZN276',
                  'Greater Tubatse': 'LIM476', 'Fetakgomo': 'LIM476', 'Lepele-Nkumpi': 'LIM355', 'Modimolle': 'LIM368',
                  'Mookgophong': 'LIM368', 'Ngquza Hill': 'EC153', 'Intsika Yethu': 'EC135', 'Mhlontlo': 'EC156',
                  'Ubuhlebezwe': 'KZN434', 'Tlokwe': 'NW405', 'Thembisile': 'MP315', 'Sol Plaatjie': 'NC091',
                  'The Msunduzi': 'KZN225', 'Mahikeng': 'NW383', 'Umjindi': 'MP326'}
# A word after a municipal name that makes it the municipality: "Bushbuckridge Local Municipality".
MUNI_WORDS = {'LOCAL', 'LM', 'MUNICIPALITY', 'MUNICIPALITIES', 'MUNICIPAL', 'METRO', 'METROPOLITAN'}
# GeoNames postal points far from the place they name, found by checking every place accepted on 11 Dec 2026.
WRONG = {
    ('AMERSFOORT', -26.9833, 28.85),        # in Dipaleseng; Amersfoort is 100 km east, in Dr Pixley Ka Isaka Seme
    ('JOUBERTINA', -30.85, 26.6833),        # near Burgersdorp; Joubertina and Kareedouw are in Kou-Kamma
    ('KAREEDOUW', -30.7833, 25.85),
    ('ELANDSFONTEIN', -26.3833, 27.8667),   # south of Soweto; postcode 1429 is Elandsfontein in Ekurhuleni
    ('DUNDONALD', -26.5333, 29.9833),       # Ermelo; Dundonald is in Chief Albert Luthuli
    ('MKHUHLU', -25.3917, 30.9917),         # near White River; Mkhuhlu is in Bushbuckridge
    ('KABOKWENI', -25.3917, 30.9917),       # Kabokweni is 15 km north-east of this, and nowhere near the next
    ('KABOKWENI', -24.9333, 31.0917),
}
# Nominatim results that are settlements; rivers, peaks, offices, roads and municipalities are not.
NOM_KINDS = {'city', 'town', 'village', 'hamlet', 'suburb', 'quarter', 'neighbourhood', 'locality', 'residential', 'railway'}
AMBIGUOUS_KM = 10       # one name, points further apart than this inside the guard: skip the name
BETWEEN_KM = 50         # several places this close together: plot between them, else at the first named
SAME_KM = 5             # a place this close to where the town is plotted is the town


def plain(s):
    """Upper case, with accents and apostrophes dropped."""
    s = ''.join(c for c in unicodedata.normalize('NFKD', s or '') if not unicodedata.combining(c)).upper()
    return re.sub(r"['’`]", '', s)


def key(s):
    """plain(), with anything that is not a letter or digit a space: "Bela-Bela" and "BELA BELA" are one name."""
    return re.sub(r'[^A-Z0-9]+', ' ', plain(s)).strip()


def words(s):
    """The words of a text, and for each the text between it and the word before."""
    toks, gaps, gap = [], [], ''
    for m in re.finditer(r'[A-Z0-9]+|[^A-Z0-9]+', plain(s)):
        if m.group()[0].isalnum():
            toks.append(m.group())
            gaps.append(gap)
            gap = ''
        else:
            gap = m.group()
    return toks, gaps


def glued(gap):
    """Only spaces or a hyphen between two words: "Centre, New Brighton" does not make "Centre" the word before
    "New Brighton"."""
    return re.fullmatch(r'\s*-?\s*', gap) is not None


def km(a, b):
    (la1, lo1), (la2, lo2) = a, b
    p1, p2 = math.radians(la1), math.radians(la2)
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lo2 - lo1) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def same_province(a, b):
    return bool(a and b) and key(PROVFIX.get(a, a)) == key(PROVFIX.get(b, b))


class Places:
    """The rule, given the gazetteers and the municipal boundaries.

    gazetteer  GeoNames postal places: name -> [(lat, lon)], as both scripts read ZA.txt
    nom        the Nominatim cache: name -> [lat, lon, display name, kind] or None
    munis      (demarcation code, name) of every municipality, districts included
    muni_of    (lat, lon) -> the code of the local or metro municipality the point falls in, or None
    province   code -> province name
    """

    def __init__(self, gazetteer, nom, munis, muni_of, province):
        self.muni_of, self.province = muni_of, province
        self.at, self.label = {}, {}
        for name, pts in gazetteer.items():
            k = key(name)
            pts = [(la, lo) for la, lo in pts if (k, round(la, 4), round(lo, 4)) not in WRONG]
            if len(re.sub(r'[^A-Z]', '', k)) >= 4 and pts:
                self.at.setdefault(k, [])
                self.at[k] += [(la, lo, 'GeoNames') for la, lo in pts]
                # Both scripts upper-case ZA.txt names; "KING WILLIAM'S TOWN" -> "King William's Town", "BELA-BELA" -> "Bela-Bela"
                self.label.setdefault(k, re.sub(r"(^|[\s-])([a-z])", lambda m: m.group(1) + m.group(2).upper(), name.strip().lower()))
        for name, v in (nom or {}).items():
            k = key(name)
            # The cache keys are eTenders town fields; keep only those Nominatim matched to a settlement of that name.
            if (not v or k in self.at or len(re.sub(r'[^A-Z]', '', k)) < 4 or len(v) < 4 or v[3] not in NOM_KINDS
                    or key(str(v[2]).split(',')[0]) != k or 'MUNICIPALITY' in k):
                continue
            self.at[k] = [(v[0], v[1], 'OpenStreetMap')]
            self.label[k] = str(v[2]).split(',')[0].strip()
        # Names matched so that no shorter name inside them counts, and then dropped: provinces, districts, the
        # words in STOP, and municipal names that are no place's name ("City of Cape Town", "Msukaligwa").
        self.never = set(PROVINCES) | {key(s) for s in STOP}
        self.code = {}      # municipal name -> the local or metropolitan municipalities of that name
        for code, name in list(munis) + [(c, n) for n, c in MUNICIPAL_ALSO.items()]:
            k = key(re.sub(r'^City of\s+|\s*\(.*$|\s+DM$|\s+City Council$', '', name or '', flags=re.I))
            if not k:
                continue
            self.never.add('CITY OF ' + k)
            if re.match(r'DC\d', code or ''):
                self.never.add(k)
                continue
            self.code.setdefault(k, set()).add(code)
            if k not in self.at:
                self.never.add(k)
        self.longest = max(len(k.split()) for k in list(self.at) + list(self.never))

    def names(self, desc):
        """Gazetteer names in the description, in the order first named, that pass the word rules."""
        return self.scan(desc)[0]

    def scan(self, desc):
        """names(), and the codes of the local and metropolitan municipalities the description names."""
        toks, gaps = words(desc)
        g = [i > 0 and glued(gaps[i]) for i in range(len(toks))]
        word = lambda i: toks[i] if 0 <= i < len(toks) and g[i] else ''
        # PRASA's "Corridor 10 Roodepoort to Industria" names the line's ends, not the station being built.
        ends = set()
        for j, t in enumerate(toks):
            if t == 'CORRIDOR' and 'TO' in toks[j + 1:j + 6]:
                ends.update(range(j + 1, toks.index('TO', j + 1) + 3))
        spans, i = [], 0
        while i < len(toks):
            for n in range(min(self.longest, len(toks) - i), 0, -1):
                k = ' '.join(toks[i:i + n])
                if k in self.at or k in self.never:
                    spans.append((i, n, k))
                    break
            else:
                n = 1
            i += n
        # "eMalahleni, Emakhazeni & Steve Tshwete Municipalities" names three municipalities, not three towns.
        listed = set()
        for s, (i, n, k) in enumerate(spans):
            e = i + n + (word(i + n) == 'LOCAL')
            if word(e) not in PLURAL:
                continue
            listed.add(s)
            while s > 0:
                (pi, pn, _), ci = spans[s - 1], spans[s][0]
                if not (pi + pn == ci and re.fullmatch(r'\s*[,&/]\s*', gaps[ci])
                        or pi + pn == ci - 1 and toks[ci - 1] == 'AND' and g[ci - 1] and g[ci]):
                    break
                s -= 1
                listed.add(s)
        out, named = [], set()
        for s, (i, n, k) in enumerate(spans):
            if k.startswith('CITY OF ') and k[8:] in self.code:
                named |= self.code[k[8:]]
            elif k in self.code and (s in listed or word(i + n) in MUNI_WORDS):
                named |= self.code[k]
            before = toks[i - 1] if i and g[i] else ''
            cost_centre = toks[i - 2:i] == ['COST', 'CENTRE'] and g[i - 1] and g[i]
            if (k not in self.never and before not in PREFIX and word(i + n) not in SUFFIX and not cost_centre
                    and i not in ends and s not in listed and k not in out):
                out.append(k)
        return out, named

    def passes(self, la, lo, prov, within):
        """The municipality a point falls in, if it is one of the tender's province and, when within is given, one
        of those municipalities."""
        c = self.muni_of(la, lo)
        return c if c and same_province(self.province(c), prov) and (not within or c in within) else None

    def where(self, k, prov, within):
        """(lat, lon, code, source) of a name inside the guard, or None. The name is skipped when
        - its points inside the guard, with any that fall in no municipality (just off the coast), are more than
          AMBIGUOUS_KM apart: GeoNames puts two of its three "Saldanha" postcodes off the coast at Saldanha and one
          near Bredasdorp;
        - or GeoNames has more distinct points for it in other provinces than inside the guard: the description
          then most likely means the place elsewhere ("Durban" in a Gauteng pipeline tender: one of GeoNames'
          five Durban points is in Johannesburg)."""
        inside, loose, other = [], [], 0
        for la, lo, src in dict.fromkeys(self.at[k]):
            c = self.muni_of(la, lo)
            if not c:
                loose.append((la, lo))
            elif self.passes(la, lo, prov, within):
                inside.append((la, lo, c, src))
            elif not same_province(self.province(c), prov):
                other += 1
        pts = [p[:2] for p in inside] + loose
        if not inside or other > len(inside) or any(km(a, b) > AMBIGUOUS_KM for a in pts for b in pts):
            return None
        return inside[0]

    def locate(self, desc, prov, cm=None, town=None, town_at=None):
        """(lat, lon, municipality code, location_basis, location_precision, place) for the places the description
        names, or None when it names none that passes, or only the tender town. town_at is where the town is plotted.
        A place must lie in the client municipality cm, if there is one, or else in a municipality the description
        names, if it names any: GeoNames puts Dundonald, "under Chief Albert Luthuli Local Municipality", at Ermelo."""
        places, named = self.scan(desc)
        within = {cm} if cm else named or None
        found = []
        for k in places:
            w = self.where(k, prov, within)
            if w:
                found.append((k, w))
        same = lambda k, w: k == key(town) or (town_at and km(w[:2], town_at) <= SAME_KM)
        if not found or all(same(k, w) for k, w in found):
            return None
        names = [self.label[k] for k, _ in found]
        srcs = ', '.join(dict.fromkeys(w[3] for _, w in found))
        la, lo, code, _ = found[0][1]
        if len(found) == 1:
            return la, lo, code, f'Place named in the description ({srcs}): {names[0]}', 'place in description', names[0]
        how = 'plotted at the first'
        pts = [w[:2] for _, w in found]
        if all(km(a, b) <= BETWEEN_KM for a in pts for b in pts):
            mla, mlo = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
            c = self.passes(mla, mlo, prov, within)
            # The point between them must itself pass the guard (a bay can put it at sea).
            if c:
                la, lo, code, how = mla, mlo, c, 'plotted between them'
        return (la, lo, code, f'Places named in the description ({srcs}): {", ".join(names)}; {how}',
                'place in description', ', '.join(names))
