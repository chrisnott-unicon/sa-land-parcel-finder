"""Unit tests for the rules build_layers.py applies (rules.py). Run: python3 -m unittest discover -s tools/procurement"""
import json, os, unittest

import rules

HERE = os.path.dirname(os.path.abspath(__file__))

# Every distinct enterprise type in src/st2.json on 11 Dec 2026, with the class it must get.
ETYPES = {
    'EME': 'EME', 'EME 1': 'EME', 'Emerging Enterprise': 'EME', 'Exempted Micro Enterprise': 'EME',
    'Exempted Micro Enterprise ': 'EME',
    'QSE': 'QSE', 'QSE 1': 'QSE', 'QSE 2': 'QSE', 'QSE1': 'QSE', 'QUALIFYING SMALL ENTERPRISE': 'QSE',
    'Qualifying small Enterprise': 'QSE', 'Qualifying Small Enterprise (QSE': 'QSE', 'Qualifying Small Enterprise (QSE)': 'QSE',
    'GEN': 'GEN', 'Generic': 'GEN', 'Generic ': 'GEN', 'Generic Enterprice': 'GEN', 'Generic enterprise': 'GEN',
    'Generic Enterprise.': 'GEN', 'Large Enterprise': 'GEN', 'LME': 'GEN',
    '': 'OTHER', 'Close Coperation ': 'OTHER', 'Close Corporation': 'OTHER', 'Close corporation ': 'OTHER',
    'Close Corporation ': 'OTHER', 'Company': 'OTHER', 'Exempt Micro  Enterprise': 'EME', 'EXEMPT MICRO ENTERPRISE ': 'EME',
    'Exempted enterprise': 'EME', 'F6': 'OTHER', 'GE': 'GEN', 'GVK SIYA ZAMA BUILDING CONTRACTORS (CAPE) PTY LTD': 'OTHER',
    'NDC General Building Construction  Services ': 'OTHER', 'Non compliant BBBEE Certificate': 'OTHER',
    'Person Liability Company': 'OTHER', 'Preduse Projects': 'OTHER', 'Private Company': 'OTHER', 'Private company': 'OTHER',
    'Private company ': 'OTHER', 'Private Company (Pty Ltd)': 'OTHER', 'Private Company (Pty)(Ltd)': 'OTHER',
    'Pty (Ltd)': 'OTHER', 'Pty(Ltd)': 'OTHER', 'SANAS Approved BBBEE Certificate ': 'OTHER', 'Semilson Group': 'OTHER',
    'SMME': 'OTHER',
}

SIYAZAMA = 'NEW REPLACEMENT SCHOOL AT SIYAKHULA SECONDARY SCHOOL IN UMKHANYAKUDE DISTRICT, KWAZULU-NATAL - 8 GB OR HIGHER'
KONTINENTAL = 'REPAIRS & REFURBISHMENT OF SITE 3, IN DIMBAZA INDUSTRIAL PARK'
MCWAP = ('ABSTRACTION WORKS, PUMPING STATIONS, RESERVOIRS, PIPELINE, RELATED MULTIDISCIPLINE WORKS, ANCILLARY WORKS FOR '
         'MOKOLO CROCODILE WATER (WEST) RIVER AUGMENTATION PROJECT PHASE 2 (MCWAP 2A)')


class EnterpriseType(unittest.TestCase):
    def test_every_raw_value(self):
        for raw, want in ETYPES.items():
            self.assertEqual(rules.etype(raw), want, repr(raw))
        self.assertEqual(rules.etype(None), 'OTHER')

    def test_table_covers_the_source(self):
        with open(os.path.join(HERE, 'src', 'st2.json'), encoding='utf-8') as fh:
            st2 = json.load(fh)
        raw = {a.get('etype') or '' for r in st2 for a in r['awards']}
        self.assertEqual(raw - set(ETYPES), set(), 'new enterprise types in st2.json: add them to ETYPES')


class ValueCheck(unittest.TestCase):
    def test_cidb_grade(self):
        self.assertEqual(rules.cidb_grade(SIYAZAMA), 8)
        self.assertEqual(rules.cidb_grade('CIDB Grading required 8GB'), 8)
        self.assertEqual(rules.cidb_grade('ROADS (GRADE 7CE OR HIGHER)'), 7)
        self.assertEqual(rules.cidb_grade('contractor with cidb grade 6'), 6)
        self.assertEqual(rules.cidb_grade('BID 8/2/2/412 (6CE 5CE PE OR HIGHER)'), 6)
        self.assertEqual(rules.cidb_grade('CIDB LEVEL 8 CEPE OR HIGHER'), 8)
        self.assertEqual(rules.cidb_grade('UPGRADE 11KV SWITCHGEAR, LEVEL 1 B-BBEE, 30 MPA CONCRETE'), None)
        self.assertEqual(rules.cidb_grade('WTE 192 CE: supply of a tank'), None)

    def test_capture_errors_are_flagged(self):
        self.assertTrue(rules.value_check(7626578965.0, SIYAZAMA))          # SIYAZAMA HOUSING, R 7,6 bn for a school
        self.assertTrue(rules.value_check(9490178177.0, KONTINENTAL))       # KONTINENTAL ENGINEERING, R 9,5 bn
        self.assertTrue(rules.value_check(1612032832.0, 'CONSTRUCTION OF ZWELIHLE MULTIPURPOSE COMMUNITY CENTRE '
                                                         'AT GOSS HILL REQUIRED GRADING 6GB OR HIGHER'))
        self.assertTrue(rules.value_check(1.2e9, 'Construction of a new clinic'))       # small asset, no grade
        self.assertTrue(rules.value_check(1.1e9, 'Road repairs in ward 4'))

    def test_plausible_values_are_not_flagged(self):
        self.assertFalse(rules.value_check(76265789.0, SIYAZAMA))           # Siyazama's other line, within grade 8
        self.assertFalse(rules.value_check(12058802873.72, MCWAP))          # grade not stated, not a small asset
        self.assertFalse(rules.value_check(6.15e9, 'UPGRADE OF NATIONAL ROUTE 3 - CIDB GRADE 9CE OR HIGHER'))
        self.assertFalse(rules.value_check(65.65e6, 'BID 8/2/2/412 (6CE 5CE PE OR HIGHER) TO APPOINT A SERVICE PROVIDER '
                                                    'FOR THE UPGRADING OF ROADS FROM GRAVEL TO SURFACE ON AN AS AND WHEN REQUIRED BASIS'))
        self.assertFalse(rules.value_check(0.9e9, 'Construction of a new school'))       # under R 1 bn

    def test_grade_limits_are_one_named_table(self):
        self.assertEqual(sorted(rules.CIDB_GRADE_LIMIT), list(range(1, 10)))
        self.assertIsNone(rules.CIDB_GRADE_LIMIT[9])
        limits = [rules.CIDB_GRADE_LIMIT[g] for g in range(1, 9)]
        self.assertEqual(limits, sorted(limits))


class Scope(unittest.TestCase):
    def test_not_construction(self):
        cases = [
            ('Acquisition, installation, and commissioning of two (2) solid state, dual-polarized X-Band Weather Radars '
             'in the Western Cape', 'HENSOLDT SOUTH AFRICA', 'radar equipment'),
            ('Provision of repairs, refurbishment and maintenance of transformers and switchgear including breaker '
             'replacement programme', 'ESKOM ROTEK INDUSTRIES', 'equipment maintenance'),
            ('TERM TENDER FOR MANUFACTURE, SUPPLY AND DELIVERY OF PREFABRICATED CONCRETE PLINTHS/BASES FOR EQUIPMENT '
             'FOR ENERGY DIRECTORATE', "SAKH'IKHAYA SUPPLIERS", 'supply and delivery only'),
            ('Supply and Deliver Roads and Storm Water Related Construction Materials', 'TOSAS', 'supply and delivery only'),
            ('Appointment of Civil and Structural Engineers for the Implementation of Flush Maintenance Programme',
             'NAIDU CONSULTING', 'professional or other services'),
            ('TENDER FOR B/SM: 117/24: APPOINTMENT OF AN EXPERIENCE SERVICE PROVIDER TO READ METERS REMOTELY',
             'LIVEWIRE ENGINEERING AND CONSULTING', 'consulting firm, no construction named'),
        ]
        for desc, supplier, rule in cases:
            self.assertEqual(rules.out_of_scope(desc, supplier), rule, supplier)

    def test_construction_stays(self):
        cases = [
            (MCWAP, 'ENTSIKA CONSULTING SERVICES'),               # the JV partner's share of the MCWAP-2A contract
            (MCWAP, 'SINOHYDRO REPRESENTATIVE OFFICE IN SOUTH AFRICA INCORPORATED IN (CHINA)'),
            ('CONSTRUCTION OF VTS RADAR TOWER AND ANCILLARY INFRASTRUCTURE IN THE PORT OF DURBAN', 'LONDACORP TRADING'),
            ('Supply, Delivery and Contruction of a Shearing Shed at Zweledinga Village', 'HASILLE INVESTMENT'),
            ('SUPPLY, DELIVER AND INSTANLL 11KV ABC ARIEL BUNDLE BETWEEN NEW CANADA AND LAWLEY STATION', 'ILANGA LETHU PROJECTS'),
            ('CONSTRUCTION OF SANITATION FACILITIES AT LUNDINI PRIMARY SCHOOL', 'VUMILE CONSULTING AND PROJECTS'),
            ('THE APPOINTMENT OF A TURNKEY CONTRACTOR FOR BULK EARTHWORKS AT DRIFTSANDS', 'NARIAN CONSULTING AND PROJECTS'),
            ('Appointment of one to five (1-5) contractors for Construction, Maintenance and Repairs of (H.V/ M.V) '
             'Sub-station and Sub-stations transformers', 'SOLAR KASI'),
        ]
        for desc, supplier in cases:
            self.assertIsNone(rules.out_of_scope(desc, supplier), supplier)


class SupplierName(unittest.TestCase):
    def test_brackets(self):
        cases = {
            "(SAKH'IKHAYA SUPPLIERS)": "SAKH'IKHAYA SUPPLIERS",
            '(AFRICAN WEALTH EMPOWERMENT NETWORK (AWEN))': 'AFRICAN WEALTH EMPOWERMENT NETWORK (AWEN)',
            'SINOHYDRO REPRESENTATIVE OFFICE IN SOUTH AFRICA INCORPORATED IN (CHINA)':
                'SINOHYDRO REPRESENTATIVE OFFICE IN SOUTH AFRICA INCORPORATED IN (CHINA)',
            'Rumdel  Construction (Cape) ': 'RUMDEL CONSTRUCTION (CAPE)',
            'MBB CONSULTING SERVICES (EASTERN CAPE': 'MBB CONSULTING SERVICES (EASTERN CAPE)',
            'ACME) TRADING': 'ACME TRADING',
            '(PTY) LTD BUILDERS': '(PTY) LTD BUILDERS',
            None: '',
        }
        for raw, want in cases.items():
            self.assertEqual(rules.supplier_name(raw), want, repr(raw))


class DescriptionPlace(unittest.TestCase):
    """places.py, which both build_layers.py and open_tenders.py use, on made-up square municipalities."""
    SQUARES = [('ETH', 'eThekwini', 'KwaZulu-Natal', 30, -30), ('KZN225', 'Msunduzi', 'KwaZulu-Natal', 29, -30),
               ('KZN252', 'Newcastle', 'KwaZulu-Natal', 29, -28), ('KZN254', 'Dannhauser', 'KwaZulu-Natal', 30, -28),
               ('JHB', 'City of Johannesburg', 'Gauteng', 27, -27)]
    GN = {'HAMMARSDALE': [(-29.8, 30.65)], 'CATO RIDGE': [(-29.73, 30.58)], 'PIETERMARITZBURG': [(-29.6, 29.4)],
          'SCOTTSVILLE': [(-29.62, 29.42)], 'NEWCASTLE': [(-27.75, 29.93)], 'UTRECHT': [(-27.65, 30.33)],
          'NATAL': [(-29.5, 30.5)], 'HANOVER': [(-29.4, 30.5)], 'DUBE': [(-29.6, 30.9)],
          'TWINVILLE': [(-29.2, 30.2), (-29.9, 29.9)], 'DURBAN': [(-29.86, 30.98), (-29.88, 30.95), (-26.12, 27.05)],
          'ROODEPOORT': [(-26.15, 27.87)], 'UMGUNGUNDLOVU': [(-29.6, 29.9)], 'AMERSFOORT': [(-26.9833, 28.85)]}
    NOM = {'NOMVILLE': [-29.3, 30.3, 'Nomville, eThekwini', 'suburb'], 'CAPE': [-33.9, 18.4, 'Cape Town, City of Cape Town', 'city'],
           'MKHUZE': [-29.8, 30.9, 'Mkhuze Road, eThekwini', 'road'], 'GONE': None}
    HAMMARSDALE = ('SANRAL N.003-020-2023/1 - FOR THE UPGRADE OF NATIONAL ROUTE 3, SECTION 2, FROM HAMMARSDALE INTERCHANGE '
                   '(KM 8.825) to UITKOMST (KM 15.500)')
    KZN = 'KwaZulu-Natal'

    def setUp(self):
        import places
        self.places = places
        prov = {c: p for c, _, p, _, _ in self.SQUARES}
        muni_of = lambda la, lo: next((c for c, _, _, x, y in self.SQUARES if x <= lo < x + 1 and y <= la < y + 1), None)
        munis = [(c, n) for c, n, _, _, _ in self.SQUARES] + [('DC22', 'Umgungundlovu'), ('KZN253', 'Emadlangeni')]
        self.p = places.Places(self.GN, self.NOM, munis, muni_of, prov.get)

    def test_hammarsdale(self):
        # SANRAL's N3 upgrade was plotted at its Pietermaritzburg office
        self.assertEqual(self.p.locate(self.HAMMARSDALE, self.KZN, None, 'Pietermaritzburg', (-29.6, 29.4)),
                         (-29.8, 30.65, 'ETH', 'Place named in the description (GeoNames): Hammarsdale', 'place in description',
                          'Hammarsdale'))

    def test_word_rules(self):
        names = self.p.names
        self.assertEqual(names('REPAIRS IN KWAZULU-NATAL AND AT THE NATAL MUSEUM'), [])          # province names
        self.assertEqual(names('IN UMGUNGUNDLOVU'), [])                                           # district names
        self.assertEqual(names('NEW HANOVER SCHOOL'), [])
        self.assertEqual(names('HANOVER SCHOOL'), ['HANOVER'])
        self.assertEqual(names('Block A cold room located at Dube TradePort Corporation'), [])
        self.assertEqual(names('JOHN DUBE SECONDARY SCHOOL'), [])                                  # STOP
        self.assertEqual(names('HAMMARSDALE ROAD, PIETERMARITZBURG REGIONAL OFFICE'), [])
        self.assertEqual(names('Centre, Hammarsdale'), ['HAMMARSDALE'])                            # a comma parts the words
        self.assertEqual(names('ROAD L1429 WITHIN UTRECHT AREA OFFICE UNDER COST CENTRE NEWCASTLE'), ['UTRECHT'])
        self.assertEqual(names('Newcastle Cost Centre'), [])
        self.assertEqual(names('CORRIDOR 10 ROODEPOORT TO INDUSTRIA: NEW STATION'), [])           # the line's ends
        self.assertEqual(names('ROODEPOORT STATION'), ['ROODEPOORT'])
        self.assertEqual(names('NEWCASTLE, DANNHAUSER & EMADLANGENI MUNICIPALITIES - CLUSTER 3'), [])
        self.assertEqual(names('NEWCASTLE HOSPITAL, NEWCASTLE'), ['NEWCASTLE'])

    def test_gazetteers(self):
        self.assertEqual(self.p.at['NOMVILLE'], [(-29.3, 30.3, 'OpenStreetMap')])
        for k in ('CAPE', 'MKHUZE', 'GONE', 'AMERSFOORT'):      # not the settlement of that name, or a GeoNames point found wrong
            self.assertNotIn(k, self.p.at)
        self.assertEqual(self.p.label['CATO RIDGE'], 'Cato Ridge')

    def test_ambiguous_names_are_skipped(self):
        self.assertIsNone(self.p.locate('TWINVILLE CLINIC', self.KZN))                     # two points 110 km apart
        self.assertEqual(self.p.locate('TWINVILLE CLINIC', self.KZN, 'ETH')[:3], (-29.2, 30.2, 'ETH'))
        # more of the name's points in another province than in the tender's
        self.assertIsNone(self.p.locate('DURBAN TO JOHANNESBURG PIPELINE', 'Gauteng'))
        self.assertEqual(self.p.locate('DURBAN HARBOUR', self.KZN)[:3], (-29.86, 30.98, 'ETH'))

    def test_several_places(self):
        la, lo, code, basis, prec, place = self.p.locate('FROM CATO RIDGE TO HAMMARSDALE', self.KZN)
        self.assertEqual((round(la, 3), round(lo, 3), code), (-29.765, 30.615, 'ETH'))
        self.assertEqual(basis, 'Places named in the description (GeoNames): Cato Ridge, Hammarsdale; plotted between them')
        self.assertEqual(place, 'Cato Ridge, Hammarsdale')
        self.assertEqual(self.p.locate('NEWCASTLE AND HAMMARSDALE CLINICS', self.KZN),
                         (-27.75, 29.93, 'KZN252', 'Places named in the description (GeoNames): Newcastle, Hammarsdale; plotted '
                          'at the first', 'place in description', 'Newcastle, Hammarsdale'))
        self.assertEqual(self.p.locate('NOMVILLE AND HAMMARSDALE HALLS', self.KZN)[3][:62],
                         'Places named in the description (OpenStreetMap, GeoNames): Nom')

    def test_the_town_alone_changes_nothing(self):
        pmb = ('Pietermaritzburg', (-29.6, 29.4))
        self.assertIsNone(self.p.locate('PIETERMARITZBURG CITY HALL', self.KZN, None, *pmb))
        self.assertIsNone(self.p.locate('SCOTTSVILLE POOL', self.KZN, None, *pmb))         # 3 km from where the town is plotted
        self.assertIsNone(self.p.locate('CONSTRUCTION OF A COMMUNITY HALL', self.KZN, None, *pmb))

    def test_guards(self):
        self.assertIsNone(self.p.locate(self.HAMMARSDALE, 'Gauteng'))                        # another province
        self.assertIsNone(self.p.locate(self.HAMMARSDALE, self.KZN, 'KZN225'))               # the client is Msunduzi
        self.assertEqual(self.p.locate(self.HAMMARSDALE, self.KZN, 'ETH')[2], 'ETH')
        # a municipality the description names
        self.assertIsNone(self.p.locate('HAMMARSDALE HALL, MSUNDUZI LOCAL MUNICIPALITY', self.KZN))
        self.assertEqual(self.p.locate('HAMMARSDALE HALL, ETHEKWINI MUNICIPALITY', self.KZN)[2], 'ETH')
        self.assertEqual(self.p.scan('ROODEPOORT DEPOT, CITY OF JOHANNESBURG'), (['ROODEPOORT'], {'JHB'}))
        self.assertEqual(self.p.scan('NEWCASTLE, DANNHAUSER & EMADLANGENI MUNICIPALITIES')[1], {'KZN252', 'KZN254', 'KZN253'})


if __name__ == '__main__':
    unittest.main()
