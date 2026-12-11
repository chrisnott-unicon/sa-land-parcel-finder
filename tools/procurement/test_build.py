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


if __name__ == '__main__':
    unittest.main()
