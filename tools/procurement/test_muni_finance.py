"""Unit tests for muni_finance.py and its hook in update.py, with no network.
Run: python3 -m unittest discover -s tools/procurement

FIXTURE holds Municipal Money API responses of 11 Dec 2026 (municipaldata.treasury.gov.za), cut down
to uMngeni, KZN222: the cells fetch_all() asks for, and the members lists trimmed to the codes used."""
import copy, datetime as dt, json, os, tempfile, unittest
from unittest import mock

import muni_finance as mf
import update

FIXTURE = json.loads(r'''
{
"cap_types": [
{"financial_year_end.year": 2023, "amount_type.code": "ACT", "amount_type.label": "Actual", "amount.sum": 104100898308.0},
{"financial_year_end.year": 2023, "amount_type.code": "ADJB", "amount_type.label": "Adjusted Budget", "amount.sum": 136960406099.0},
{"financial_year_end.year": 2023, "amount_type.code": "AUDA", "amount_type.label": "Audited Actual", "amount.sum": 214085691008.0},
{"financial_year_end.year": 2023, "amount_type.code": "ORGB", "amount_type.label": "Original Budget", "amount.sum": 133266218504.0},
{"financial_year_end.year": 2024, "amount_type.code": "ACT", "amount_type.label": "Actual", "amount.sum": 117268383183.0},
{"financial_year_end.year": 2024, "amount_type.code": "ADJB", "amount_type.label": "Adjusted Budget", "amount.sum": 150403841094.0},
{"financial_year_end.year": 2024, "amount_type.code": "AUDA", "amount_type.label": "Audited Actual", "amount.sum": 161761124363.0},
{"financial_year_end.year": 2024, "amount_type.code": "ORGB", "amount_type.label": "Original Budget", "amount.sum": 148571298945.0},
{"financial_year_end.year": 2025, "amount_type.code": "AUDA", "amount_type.label": "Audited Actual", "amount.sum": 309672127788.0},
{"financial_year_end.year": 2025, "amount_type.code": "ORGB", "amount_type.label": "Original Budget", "amount.sum": 150838912515.0},
{"financial_year_end.year": 2026, "amount_type.code": "ACT", "amount_type.label": "Actual", "amount.sum": 126275784651.0},
{"financial_year_end.year": 2026, "amount_type.code": "ADJB", "amount_type.label": "Adjusted Budget", "amount.sum": 165416446644.0},
{"financial_year_end.year": 2026, "amount_type.code": "AUDA", "amount_type.label": "Audited Actual", "amount.sum": 12304234638.0},
{"financial_year_end.year": 2026, "amount_type.code": "ORGB", "amount_type.label": "Original Budget", "amount.sum": 157665692575.0},
{"financial_year_end.year": 2027, "amount_type.code": "ACT", "amount_type.label": "Actual", "amount.sum": 13020328749.0},
{"financial_year_end.year": 2027, "amount_type.code": "ADJB", "amount_type.label": "Adjusted Budget", "amount.sum": 39950599147.0},
{"financial_year_end.year": 2027, "amount_type.code": "ORGB", "amount_type.label": "Original Budget", "amount.sum": 163660982202.0}
],
"cap_year": [
{"demarcation.code": "KZN222", "financial_year_end.year": 2023, "amount_type.code": "ADJB", "amount.sum": 69933046.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2023, "amount_type.code": "AUDA", "amount.sum": 43279846.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2023, "amount_type.code": "ORGB", "amount.sum": 41602688.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2024, "amount_type.code": "ADJB", "amount.sum": 104736994.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2024, "amount_type.code": "AUDA", "amount.sum": 44344966.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2024, "amount_type.code": "ORGB", "amount.sum": 83817650.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2025, "amount_type.code": "AUDA", "amount.sum": 28833757.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2025, "amount_type.code": "ORGB", "amount.sum": 79810523.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2026, "amount_type.code": "ADJB", "amount.sum": 128037364.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2026, "amount_type.code": "ORGB", "amount.sum": 117553835.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2027, "amount_type.code": "ORGB", "amount.sum": 86354668.0}
],
"cap_month": [
{"demarcation.code": "KZN222", "financial_period.period": 1, "amount.sum": 7268123.0},
{"demarcation.code": "KZN222", "financial_period.period": 2, "amount.sum": 1421164.0},
{"demarcation.code": "KZN222", "financial_period.period": 3, "amount.sum": 3759007.0}
],
"cap_function": [
{"demarcation.code": "KZN222", "financial_year_end.year": 2024, "function.code": "1120", "amount.sum": -176590.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2024, "function.code": "1204", "amount.sum": 18146617.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2024, "function.code": "1301", "amount.sum": 196090.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2024, "function.code": "2106", "amount.sum": 0.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2024, "function.code": "2114", "amount.sum": -80608.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2024, "function.code": "2203", "amount.sum": 100000.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2024, "function.code": "3105", "amount.sum": -100000.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2024, "function.code": "3205", "amount.sum": 7721211.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2024, "function.code": "4101", "amount.sum": 18538246.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2025, "function.code": "1120", "amount.sum": 51800.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2025, "function.code": "1204", "amount.sum": 9785555.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2025, "function.code": "1301", "amount.sum": 51291.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2025, "function.code": "2106", "amount.sum": 2447566.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2025, "function.code": "2203", "amount.sum": 435282.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2025, "function.code": "2303", "amount.sum": 332315.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2025, "function.code": "2307", "amount.sum": -78546.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2025, "function.code": "3105", "amount.sum": 10200.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2025, "function.code": "3205", "amount.sum": 5550174.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2025, "function.code": "4101", "amount.sum": 10616535.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2025, "function.code": "4403", "amount.sum": -368415.0}
],
"functions": [
{"function.code": "1120", "function.label": "Municipal Manager, Town Secretary and Chief Executive", "function.category_label": "Municipal governance and administration", "function.subcategory_label": "Executive and council"},
{"function.code": "1204", "function.label": "Finance", "function.category_label": "Municipal governance and administration", "function.subcategory_label": "Finance and administration"},
{"function.code": "1301", "function.label": "Governance Function", "function.category_label": "Municipal governance and administration", "function.subcategory_label": "Internal audit"},
{"function.code": "2106", "function.label": "Community Halls and Facilities", "function.category_label": "Community and public safety", "function.subcategory_label": "Community and social services"},
{"function.code": "2114", "function.label": "Libraries and Archives", "function.category_label": "Community and public safety", "function.subcategory_label": "Community and social services"},
{"function.code": "2203", "function.label": "Community Parks (including Nurseries)", "function.category_label": "Community and public safety", "function.subcategory_label": "Sport and recreation"},
{"function.code": "2303", "function.label": "Control of Public Nuisances", "function.category_label": "Community and public safety", "function.subcategory_label": "Civil Defence"},
{"function.code": "2307", "function.label": "Police Forces, Traffic and Street Parking Control", "function.category_label": "Community and public safety", "function.subcategory_label": "Civil Defence"},
{"function.code": "3105", "function.label": "Economic Development/Planning", "function.category_label": "Economic and environmental services", "function.subcategory_label": "Planning and development"},
{"function.code": "3205", "function.label": "Roads", "function.category_label": "Economic and environmental services", "function.subcategory_label": "Road transport"},
{"function.code": "4101", "function.label": "Electricity", "function.category_label": "Trading services", "function.subcategory_label": "Energy sources"},
{"function.code": "4403", "function.label": "Solid Waste Removal", "function.category_label": "Trading services", "function.subcategory_label": "Waste management"}
],
"grant_months": [
{"financial_year_end.year": 2026, "financial_period.period": 1, "amount.sum": 378891986.0},
{"financial_year_end.year": 2026, "financial_period.period": 2, "amount.sum": 2433844966.0},
{"financial_year_end.year": 2026, "financial_period.period": 3, "amount.sum": 3970811351.0},
{"financial_year_end.year": 2026, "financial_period.period": 4, "amount.sum": 4186776582.0},
{"financial_year_end.year": 2026, "financial_period.period": 5, "amount.sum": 4503141303.0},
{"financial_year_end.year": 2026, "financial_period.period": 6, "amount.sum": 5595607403.0},
{"financial_year_end.year": 2026, "financial_period.period": 7, "amount.sum": 2587894471.0},
{"financial_year_end.year": 2026, "financial_period.period": 8, "amount.sum": 4175076175.0},
{"financial_year_end.year": 2026, "financial_period.period": 9, "amount.sum": 3010945787.0},
{"financial_year_end.year": 2026, "financial_period.period": 10, "amount.sum": 2846857285.0},
{"financial_year_end.year": 2026, "financial_period.period": 11, "amount.sum": 3247690596.0},
{"financial_year_end.year": 2026, "financial_period.period": 12, "amount.sum": 5543697039.0},
{"financial_year_end.year": 2027, "financial_period.period": 1, "amount.sum": 753663585.0},
{"financial_year_end.year": 2027, "financial_period.period": 2, "amount.sum": 1332437307.0},
{"financial_year_end.year": 2027, "financial_period.period": 3, "amount.sum": 3098923257.0}
],
"grants": [
{"demarcation.code": "KZN222", "grant.code": "DRCG", "amount_type.code": "ACT", "amount.sum": 1692647.0},
{"demarcation.code": "KZN222", "grant.code": "ESG", "amount_type.code": "ADJB", "amount.sum": 110135000.0},
{"demarcation.code": "KZN222", "grant.code": "ESG", "amount_type.code": "ORGB", "amount.sum": 110135000.0},
{"demarcation.code": "KZN222", "grant.code": "FMG", "amount_type.code": "ACT", "amount.sum": 1900001.0},
{"demarcation.code": "KZN222", "grant.code": "FMG", "amount_type.code": "ADJB", "amount.sum": 1900000.0},
{"demarcation.code": "KZN222", "grant.code": "FMG", "amount_type.code": "ORGB", "amount.sum": 1900000.0},
{"demarcation.code": "KZN222", "grant.code": "FMG", "amount_type.code": "TRFR", "amount.sum": 1900000.0},
{"demarcation.code": "KZN222", "grant.code": "IN7G", "amount_type.code": "ADJB", "amount.sum": 245000.0},
{"demarcation.code": "KZN222", "grant.code": "IN7G", "amount_type.code": "ORGB", "amount.sum": 698000.0},
{"demarcation.code": "KZN222", "grant.code": "INEG", "amount_type.code": "ACT", "amount.sum": 26974835.0},
{"demarcation.code": "KZN222", "grant.code": "INEG", "amount_type.code": "ADJB", "amount.sum": 44412000.0},
{"demarcation.code": "KZN222", "grant.code": "INEG", "amount_type.code": "ORGB", "amount.sum": 44412000.0},
{"demarcation.code": "KZN222", "grant.code": "INEG", "amount_type.code": "TRFR", "amount.sum": 44412000.0},
{"demarcation.code": "KZN222", "grant.code": "MIG", "amount_type.code": "ACT", "amount.sum": 41403714.0},
{"demarcation.code": "KZN222", "grant.code": "MIG", "amount_type.code": "ADJB", "amount.sum": 47735000.0},
{"demarcation.code": "KZN222", "grant.code": "MIG", "amount_type.code": "ORGB", "amount.sum": 47735000.0},
{"demarcation.code": "KZN222", "grant.code": "MIG", "amount_type.code": "TRFR", "amount.sum": 47735000.0},
{"demarcation.code": "KZN222", "grant.code": "PWPG", "amount_type.code": "ACT", "amount.sum": 1584000.0},
{"demarcation.code": "KZN222", "grant.code": "PWPG", "amount_type.code": "ADJB", "amount.sum": 1584000.0},
{"demarcation.code": "KZN222", "grant.code": "PWPG", "amount_type.code": "ORGB", "amount.sum": 1584000.0},
{"demarcation.code": "KZN222", "grant.code": "PWPG", "amount_type.code": "TRFR", "amount.sum": 1584000.0}
],
"grant_names": [
{"grant.code": "DRCG", "grant.label": "Municipal Disaster Recovery Grant"},
{"grant.code": "ESG", "grant.label": "Local Government Equitable Share"},
{"grant.code": "FMG", "grant.label": "Local Government Financial Management Grant"},
{"grant.code": "IN7G", "grant.label": "Integrated National Electrification Programme (Allocation in-kind) Grant"},
{"grant.code": "INEG", "grant.label": "Integrated National Electrification Programme (Municipal) Grant"},
{"grant.code": "MIG", "grant.label": "Municipal Infrastructure Grant"},
{"grant.code": "PWPG", "grant.label": "Expanded Public Works Programme Integrated Grant (Municipality)"}
],
"grant_types": [
{"amount_type.code": "ACT", "amount_type.label": "Actual", "amount.sum": 42481234944.0},
{"amount_type.code": "ADJB", "amount_type.label": "Adjusted Budget", "amount.sum": 169511026000.0},
{"amount_type.code": "ORGB", "amount_type.label": "Original Budget", "amount.sum": 167638991000.0},
{"amount_type.code": "SCHD", "amount_type.label": "Approved payment schedule", "amount.sum": 53182947000.0},
{"amount_type.code": "TRFR", "amount_type.label": "Transferred from Provincial Departments to Municipalities", "amount.sum": 43537127000.0}
],
"rm": [
{"demarcation.code": "KZN222", "financial_year_end.year": 2023, "item.code": "6002", "amount.sum": 340590.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2023, "item.code": "6003", "amount.sum": 28298731.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2023, "item.code": "6004", "amount.sum": 70503.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2024, "item.code": "6002", "amount.sum": 496640.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2024, "item.code": "6003", "amount.sum": 21480750.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2024, "item.code": "6004", "amount.sum": 98960.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2025, "item.code": "6002", "amount.sum": 1407876.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2025, "item.code": "6003", "amount.sum": 31384875.0}
],
"rm_items": [
{"item.code": "6001", "item.label": "Employee Related Costs", "item.position_in_return_form": 1, "item.return_form_structure": "line_item", "item.composition": "6001"},
{"item.code": "6002", "item.label": "Inventory Consumed", "item.position_in_return_form": 2, "item.return_form_structure": "line_item", "item.composition": "6002"},
{"item.code": "6003", "item.label": "Contracted Services", "item.position_in_return_form": 3, "item.return_form_structure": "line_item", "item.composition": "6003"},
{"item.code": "6004", "item.label": "Operational Costs", "item.position_in_return_form": 4, "item.return_form_structure": "line_item", "item.composition": "6004"}
],
"ppe": [
{"demarcation.code": "KZN222", "financial_year_end.year": 2023, "amount_type.code": "ADJB", "amount.sum": 1048214940.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2023, "amount_type.code": "AUDA", "amount.sum": 982686564.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2023, "amount_type.code": "ORGB", "amount.sum": 1020832981.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2024, "amount_type.code": "ADJB", "amount.sum": 1027724250.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2024, "amount_type.code": "AUDA", "amount.sum": 1047754374.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2024, "amount_type.code": "ORGB", "amount.sum": 1075606477.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2025, "amount_type.code": "AUDA", "amount.sum": 1036086373.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2025, "amount_type.code": "ORGB", "amount.sum": 1033877080.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2026, "amount_type.code": "ADJB", "amount.sum": 1101759938.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2026, "amount_type.code": "ORGB", "amount.sum": 1142007175.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2027, "amount_type.code": "ORGB", "amount.sum": 1112148655.0}
],
"cap_rm": [
{"demarcation.code": "KZN222", "financial_year_end.year": 2023, "amount.sum": 28709824.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2024, "amount.sum": 22076350.0},
{"demarcation.code": "KZN222", "financial_year_end.year": 2025, "amount.sum": 32792751.0}
],
"munis": [
{"municipality.demarcation_code": "KZN222", "municipality.name": "uMngeni", "municipality.long_name": "uMngeni, Kwazulu-Natal", "municipality.parent_code": "DC22", "municipality.province_name": "Kwazulu-Natal", "municipality.province_code": "KZ", "municipality.category": "B", "municipality.miif_category": "B2", "municipality.postal_address_1": "PO BOX 5", "municipality.postal_address_2": "HOWICK", "municipality.postal_address_3": "3290", "municipality.street_address_1": "Municipal Buildings", "municipality.street_address_2": "C/O Sommer And Dicks Streets", "municipality.street_address_3": "Howick", "municipality.street_address_4": "3290", "municipality.phone_number": "033 239 9200", "municipality.fax_number": "033 330 4183", "municipality.url": "http://www.umngeni.gov.za", "area": 105069}
]
}
''')

DAY = dt.date(2026, 12, 11)


class FakeAPI:
    """Serves FIXTURE the way the API does: aggregate cells in pages, members and facts as 'data'."""
    AGGREGATES = {
        ('capital_v2', 'financial_year_end.year|amount_type.code|amount_type.label'): 'cap_types',
        ('capital_v2', 'demarcation.code|financial_year_end.year|amount_type.code'): 'cap_year',
        ('capital_v2', 'demarcation.code|financial_period.period'): 'cap_month',
        ('capital_v2', 'demarcation.code|financial_year_end.year|function.code'): 'cap_function',
        ('capital_v2', 'demarcation.code|financial_year_end.year'): 'cap_rm',
        ('grants_v2', 'financial_year_end.year|financial_period.period'): 'grant_months',
        ('grants_v2', 'demarcation.code|grant.code|amount_type.code'): 'grants',
        ('grants_v2', 'amount_type.code|amount_type.label'): 'grant_types',
        ('repmaint_v2', 'demarcation.code|financial_year_end.year|item.code'): 'rm',
        ('financial_position_v2', 'demarcation.code|financial_year_end.year|amount_type.code'): 'ppe',
    }
    MEMBERS = {('incexp_v2', 'function'): 'functions', ('grants_v2', 'grant'): 'grant_names', ('repmaint_v2', 'item'): 'rm_items'}

    def __init__(self, raw, page=4):
        self.raw, self.page, self.calls = raw, page, []

    def __call__(self, url, params):
        parts = url.split('/api/cubes/')[1].split('/')
        self.calls.append((parts, dict(params)))
        if parts[1] == 'members':
            return {'data': self.raw[self.MEMBERS[(parts[0], parts[2])]]}
        if parts[1] == 'facts':
            return {'data': self.raw['munis']}
        cells, p = self.raw[self.AGGREGATES[(parts[0], params['drilldown'])]], params['page']
        return {'cells': cells[(p - 1) * self.page:p * self.page], 'total_cell_count': len(cells), 'page': p}


def raw():
    return copy.deepcopy(FIXTURE)


def entry(r=None):
    return mf.build(r or raw(), DAY)['municipalities']['KZN222']


class Fetch(unittest.TestCase):
    def test_cut_quotes_codes_and_not_years(self):
        self.assertEqual(mf.cut(financial_year_end__year=[2025, 2024], amount_type__code=['AUDA', 'ADJB']),
                         'financial_year_end.year:2024;2025|amount_type.code:"ADJB";"AUDA"')

    def test_aggregate_reads_every_page(self):
        api = FakeAPI(raw(), page=4)
        cells = mf.aggregate(api, 'capital_v2', ['demarcation.code', 'financial_year_end.year', 'function.code'])
        self.assertEqual(cells, FIXTURE['cap_function'])
        self.assertEqual([c[1]['page'] for c in api.calls], [1, 2, 3, 4, 5])

    def test_fetch_all_asks_for_capital_spending_only_and_the_chosen_years(self):
        api = FakeAPI(raw(), page=7)
        r = mf.fetch_all(api)
        self.assertEqual({k: len(v) for k, v in r.items()}, {k: len(v) for k, v in FIXTURE.items()})
        cuts = {(c[0][0], c[1]['drilldown']): c[1].get('cut') for c in api.calls if 'drilldown' in c[1]}
        self.assertIn('capital_type.code:"NEW";"RENEWAL";"UPGRADING"', cuts['capital_v2', 'demarcation.code|financial_year_end.year|amount_type.code'])
        self.assertIn('financial_year_end.year:2027|amount_type.code:"ACT"', cuts['capital_v2', 'demarcation.code|financial_period.period'])
        self.assertIn('financial_year_end.year:2024;2025|amount_type.code:"AUDA"', cuts['capital_v2', 'demarcation.code|financial_year_end.year|function.code'])
        self.assertIn('financial_year_end.year:2026|', cuts['grants_v2', 'demarcation.code|grant.code|amount_type.code'])
        self.assertIn('item.code:"0230"', cuts['financial_position_v2', 'demarcation.code|financial_year_end.year|amount_type.code'])


class Build(unittest.TestCase):
    def test_years_come_from_the_data(self):
        self.assertEqual(mf.choose_years(raw()), {'capital_audited': 2025, 'capital_audited_adjusted': 2024, 'capital_current': 2027})
        self.assertEqual(mf.grants_year(raw()), 2026)
        meta = mf.build(raw(), DAY)['meta']
        self.assertEqual(meta['years']['capital_audited'], '2024/25')
        self.assertEqual(meta['years']['grants'], '2025/26')
        self.assertEqual(meta['years']['repairs'], {'2024/25': 1})

    def test_capital_from_saved_responses(self):
        self.assertEqual(entry()['capital'], {
            '2023/24': {'original': 83817650, 'adjusted': 104736994, 'actual': 44344966, 'spent_pct_adjusted': 42.3},
            '2024/25': {'original': 79810523, 'actual': 28833757, 'spent_pct_original': 36.1},
            '2026/27': {'original': 86354668, 'actual_ytd': 12448294, 'spent_pct_original': 14.4, 'ytd_to': 'Sep 2026'}})

    def test_capital_by_function_reconciles_with_the_total(self):
        e = entry()
        split = e['capital_by_function']
        self.assertEqual(split['year'], '2024/25')
        self.assertLessEqual(abs(sum(split['actual'].values()) - e['capital']['2024/25']['actual']), 1)
        self.assertEqual(split['actual']['Road transport'], 5550174)
        self.assertEqual(split['actual']['Waste management'], -368415)     # negative, kept as received

    def test_function_split_that_does_not_reconcile_is_left_out_and_reported(self):
        r = raw()
        r['cap_function'] = [c for c in r['cap_function'] if not (c['financial_year_end.year'] == 2025 and c['function.code'] == '4101')]
        doc = mf.build(r, DAY)
        self.assertNotIn('capital_by_function', doc['municipalities']['KZN222'])
        self.assertEqual(doc['meta']['checks']['capital_by_function_vs_total']['mismatched'], ['KZN222 2024/25'])

    def test_implausible_or_negative_actuals_are_flagged_not_dropped(self):
        r = raw()
        a = next(c for c in r['cap_year'] if c['financial_year_end.year'] == 2025 and c['amount_type.code'] == 'AUDA')
        a['amount.sum'] = 10 * 79810523
        doc = mf.build(r, DAY)
        row = doc['municipalities']['KZN222']['capital']['2024/25']
        self.assertEqual(row, {'original': 79810523, 'actual': 798105230, 'check': 'actual is 10 times the original budget'})
        self.assertEqual(doc['municipalities']['KZN222']['capital_by_function']['year'], '2023/24')   # falls back
        self.assertIn('KZN222 2024/25', doc['meta']['notes'][0])
        a['amount.sum'] = -5
        row = mf.build(r, DAY)['municipalities']['KZN222']['capital']['2024/25']
        self.assertEqual(row['check'], 'negative actual')
        self.assertNotIn('spent_pct_original', row)

    def test_grants(self):
        g = entry()['grants']
        self.assertNotIn('ESG', g)                                            # not a conditional grant
        self.assertEqual(g['MIG'], {'allocation': 47735000, 'transferred': 47735000, 'spent': 41403714, 'unspent_pct': 13.3})
        self.assertEqual(g['FMG']['unspent_pct'], 0.0)                        # R 1 over is within the tolerance
        self.assertEqual(g['DRCG'], {'spent': 1692647, 'check': 'spent, no transfer in the cube'})
        self.assertEqual(g['IN7G'], {'allocation': 245000})                   # in kind: allocation only

    def test_grant_spent_above_transferred_is_flagged(self):
        r = raw()
        next(c for c in r['grants'] if c['grant.code'] == 'MIG' and c['amount_type.code'] == 'ACT')['amount.sum'] = 50000000
        doc = mf.build(r, DAY)
        self.assertEqual(doc['municipalities']['KZN222']['grants']['MIG'],
                         {'allocation': 47735000, 'transferred': 47735000, 'spent': 50000000, 'check': 'spent more than transferred'})
        self.assertEqual(doc['meta']['checks']['flagged']['grants'], 2)

    def test_repairs_share_of_ppe_only_on_the_same_basis(self):
        self.assertEqual(entry()['repairs'], {'year': '2024/25', 'amount': 32792751, 'ppe': 1036086373, 'pct_of_ppe': 3.2})
        r = raw()
        next(c for c in r['ppe'] if c['financial_year_end.year'] == 2025 and c['amount_type.code'] == 'AUDA')['amount.sum'] = 51000000
        rep = entry(r)['repairs']
        self.assertNotIn('pct_of_ppe', rep)
        self.assertEqual(rep['ppe_note'], 'audited PPE is 0.0 times the budgeted year-end PPE, so not on the same basis')

    def test_contact_and_amounts(self):
        e = entry()
        self.assertEqual(e['contact'], {'phone': '033 239 9200', 'website': 'http://www.umngeni.gov.za',
                                        'street': 'Municipal Buildings, C/O Sommer And Dicks Streets, Howick, 3290',
                                        'postal': 'PO BOX 5, HOWICK, 3290'})
        self.assertEqual((e['name'], e['category']), ('uMngeni', 'B'))
        self.assertEqual(mf.money(1234.5678), 1234.57)
        self.assertEqual(mf.money(1234.0), 1234)

    def test_websites_repaired(self):
        self.assertEqual(mf.website('http://http://tokologo.org.za/'), 'http://tokologo.org.za/')
        self.assertEqual(mf.website('http://https://lesedi-lm.gauteng.gov.za/pages/index.aspx'), 'https://lesedi-lm.gauteng.gov.za/pages/index.aspx')
        self.assertEqual(mf.website('http://koukamma@koukamma.gov.za'), 'http://koukamma.gov.za')
        self.assertIsNone(mf.website('http://'))
        self.assertEqual(mf.website('http://www.Durban.Gov.Za'), 'http://www.Durban.Gov.Za')


class Privacy(unittest.TestCase):
    def test_landlines_websites_and_office_mailboxes_pass(self):
        mf.privacy_check({'phone': '033 239 9200', 'x': '042 288 0303 / 7200', 'website': 'http://www.umngeni.gov.za',
                          'postal': 'PRIVATE BAG X9181, CAPE TOWN, 8000', 'm': 'info@umngeni.gov.za', 'n': 'customer.care@x.gov.za'})

    def test_personal_mail_and_mobile_numbers_fail(self):
        for s in ('thandi.mokoena@umngeni.gov.za', 'Contact jsmith@x.gov.za', 'tmokoena2@gmail.com',
                  '082 123 4567', '0821234567', '+27 82 123 4567', '+27 (0)72 555 1234', '0027 61 555 1234',
                  '(072) 555-1234', '060 123 4567', '084-123-4567'):
            with self.assertRaises(mf.CheckError, msg=s):
                mf.privacy_check({'contact': {'street': s}})

    def test_build_fails_on_personal_mail_in_any_field(self):
        r = raw()
        r['munis'][0]['municipality.street_address_2'] = 'Attention thandi.mokoena@umngeni.gov.za'
        with self.assertRaises(mf.CheckError):
            mf.build(r, DAY)

    def test_mobile_switchboard_is_withheld_and_noted(self):
        r = raw()
        r['munis'][0]['municipality.phone_number'] = '082 555 1234'
        doc = mf.build(r, DAY)
        self.assertNotIn('phone', doc['municipalities']['KZN222']['contact'])
        self.assertIn('KZN222: switchboard number not published, it matches the 06x/07x/08x mobile pattern', doc['meta']['notes'])


class Write(unittest.TestCase):
    def test_write_skips_a_rebuild_that_only_changes_the_date_and_refuses_a_collapse(self):
        doc = mf.build(raw(), DAY)
        with tempfile.TemporaryDirectory() as d, mock.patch.object(mf, 'MIN_MUNIS', 1):
            path = os.path.join(d, 'muni_finance.json')
            self.assertTrue(mf.write(doc, path))
            with open(path) as fh:
                self.assertEqual(json.load(fh)['municipalities']['KZN222'], doc['municipalities']['KZN222'])
            later = mf.build(raw(), DAY + dt.timedelta(days=90))
            self.assertFalse(mf.write(later, os.path.join(d, 'new.json'), previous=path))
            big = {**doc, 'municipalities': {f'X{i}': {} for i in range(20)}}
            mf.write(big, path)
            with self.assertRaises(mf.CheckError):
                mf.write(doc, os.path.join(d, 'new.json'), previous=path)
        with tempfile.TemporaryDirectory() as d, self.assertRaises(mf.CheckError):
            mf.write(doc, os.path.join(d, 'x.json'))                             # 1 municipality < MIN_MUNIS


class Hook(unittest.TestCase):
    def setUp(self):
        update.NOTES.clear()

    def test_a_failure_is_noted_and_the_published_file_kept(self):
        def down(url, params):
            raise update.SourceError('municipaldata.treasury.gov.za: timed out')
        with tempfile.TemporaryDirectory() as work:
            self.assertIsNone(update.build_finance(work, down))
            self.assertEqual(os.listdir(work), [])
        self.assertIn('muni_finance.json not rebuilt, the published file is kept', update.NOTES[-1])

    def test_a_good_build_goes_to_the_work_folder(self):
        with tempfile.TemporaryDirectory() as work, tempfile.TemporaryDirectory() as site, \
                mock.patch.object(update, 'SITE', site), mock.patch.object(mf, 'MIN_MUNIS', 1):
            path = update.build_finance(work, FakeAPI(raw()))
            self.assertEqual(path, os.path.join(work, 'muni_finance.json'))
            with open(path) as fh:
                self.assertIn('KZN222', json.load(fh)['municipalities'])
            self.assertEqual(os.listdir(site), [])


if __name__ == '__main__':
    unittest.main()
