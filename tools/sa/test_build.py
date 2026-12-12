"""Unit tests for build.py. Run: python3 -m unittest discover -s tools/sa"""
import json
import os
import re
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build  # noqa: E402
import kzn_fill  # noqa: E402


class Build(unittest.TestCase):
    def test_lost_leading_zeros_come_back_on_landlines(self):
        self.assertEqual(build.phone('312345678'), ('031 234 5678', 0))
        self.assertEqual(build.phone('0123456789'), ('012 345 6789', 0))

    def test_mobiles_and_numbers_that_are_not_landlines_go(self):
        self.assertEqual(build.phone('834115609'), ('', 1))   # 083 ...
        self.assertEqual(build.phone('0721234567'), ('', 1))
        self.assertEqual(build.phone('948835084'), ('', 1))   # no 09 area code
        self.assertEqual(build.phone('7983556'), ('', 1))     # too short to tell
        self.assertEqual(build.phone('13826828125'), ('', 1))

    def test_every_layer_has_a_known_theme_a_style_and_a_credit(self):
        for set_id, s in build.SETS.items():
            themes = {t for t, _ in s['themes']}
            ids = [c['id'] for c in s['layers'].values()]
            self.assertEqual(len(ids), len(set(ids)), set_id)
            for c in s['layers'].values():
                self.assertIn(c['theme'], themes, c['id'])
                self.assertTrue(c.get('credit'), c['id'])
                # A date names an edition; a source that names none gives its last update or its newest record.
                self.assertTrue(c['date'] is None or re.search(r'\d', c['date']), c['id'])
                if c.get('updated'):
                    self.assertRegex(c['updated'], r'^20\d\d-\d\d-\d\d$', c['id'])
                self.assertTrue(c.get('glyph') or c.get('line') or c.get('classed'), c['id'])
                if c.get('glyph'):
                    self.assertIn(c['theme'], build.THEME_COLOUR)
                if c.get('classed'):
                    self.assertTrue(c['classes'], c['id'])

    def test_names_differ_across_sets_and_dates_parse(self):
        names = [c['name'].lower() for s in build.SETS.values() for c in s['layers'].values()]
        self.assertEqual(len(names), len(set(names)))
        self.assertEqual(build.iso_date('2025/03/07'), '2025-03-07')
        self.assertEqual(build.iso_date('20211118'), '2021-11-18')
        self.assertEqual(build.iso_date('9 Sep 2018'), '2018-09-09')
        self.assertIsNone(build.iso_date('Unknown'))
        feats = [{'properties': {'d': v}} for v in ('1 Apr 1984', '24 Jul 2026', '9 Sep 2018', '')]
        self.assertEqual(build.newest(feats, 'd'), '2026-07-24')

    def test_health_files_merge_into_one_layer(self):
        target = 'Public health facilities (Maina et al. 2019)'
        self.assertEqual(set(build.SADC_FOLDER_ALIAS.values()), {target})
        self.assertIn(target, build.SETS['sadc']['layers'])

    def test_a_correction_moves_one_facility_to_its_country(self):
        pt = lambda lon, lat: {'type': 'Point', 'coordinates': [lon, lat]}
        feats = [{'geometry': pt(32.12344, -26.5), 'properties': {'name': 'Clinic A', 'Country': 'Mozambique', 'Region / province': 'Maputo'}},
                 {'geometry': pt(32.2, -26.6), 'properties': {'name': 'Clinic A', 'Country': 'Mozambique'}}]
        fix = {'name': 'Clinic A', 'lon': 32.123441, 'lat': -26.5, 'was': 'Mozambique', 'Country': 'Eswatini', 'Region / province': 'Lubombo'}
        self.assertEqual(build.correct_countries(feats, [fix], 'health'), 1)
        self.assertEqual((feats[0]['properties']['Country'], feats[0]['properties']['Region / province'], feats[0]['_part']), ('Eswatini', 'Lubombo', 'Eswatini'))
        self.assertEqual(feats[1]['properties']['Country'], 'Mozambique')

    def test_a_correction_that_matches_nothing_or_the_wrong_country_stops_the_build(self):
        feats = [{'geometry': {'type': 'Point', 'coordinates': [32.1, -26.5]}, 'properties': {'name': 'Clinic A', 'Country': 'Eswatini'}}]
        fix = {'name': 'Clinic A', 'lon': 32.1, 'lat': -26.5, 'was': 'Mozambique', 'Country': 'Eswatini', 'Region / province': 'Lubombo'}
        with self.assertRaises(build.BuildError):
            build.correct_countries(feats, [fix], 'health')
        with self.assertRaises(build.BuildError):
            build.correct_countries(feats, [{**fix, 'name': 'Clinic B', 'was': 'Eswatini'}], 'health')

    def test_the_corrections_file_names_countries_of_the_set(self):
        with open(build.CORRECTIONS, encoding='utf-8') as fh:
            fixes = json.load(fh)
        states = {'Angola', 'Botswana', 'Comoros', 'DR Congo', 'Eswatini', 'Lesotho', 'Madagascar', 'Malawi', 'Mauritius',
                  'Mozambique', 'Namibia', 'Seychelles', 'South Africa', 'Tanzania', 'Zambia', 'Zimbabwe'}
        self.assertTrue(fixes['health'])
        for c in fixes['health']:
            self.assertIn(c['Country'], states)
            self.assertNotEqual(c['Country'], c['was'])

    def test_airfields_keep_namibia_and_its_regions(self):
        import sadc_airfields
        self.assertEqual(sadc_airfields.COUNTRIES['NA'], 'Namibia')
        self.assertEqual(sadc_airfields.COUNTRIES['CD'], 'DR Congo')

    def test_rounding_drops_islands_and_holes_that_collapse(self):
        big = [[30, -10], [30.1, -10], [30.1, -9.9], [30, -9.9], [30, -10]]
        speck = [[31.00001, -10.00001], [31.00002, -10.00001], [31.00002, -10.00002], [31.00001, -10.00001]]
        hole = [[30.05001, -9.95001], [30.05002, -9.95001], [30.05002, -9.95002], [30.05001, -9.95001]]
        g = build.simplify({'type': 'MultiPolygon', 'coordinates': [[big, hole], [speck]]}, 0, 4)
        self.assertEqual(g, {'type': 'Polygon', 'coordinates': [big]})
        self.assertEqual(build.simplify({'type': 'Polygon', 'coordinates': [big]}, 0, 4), {'type': 'Polygon', 'coordinates': [big]})

    def test_bounds_cover_every_coordinate(self):
        g = [{'type': 'LineString', 'coordinates': [[28.1, -26.2], [28.3, -25.9]]}, {'type': 'Point', 'coordinates': [27.9, -26.5]}]
        self.assertEqual(build.bbox_of(g), [27.9, -26.5, 28.3, -25.9])


    def test_a_line_is_the_same_line_by_its_psid_and_its_ends(self):
        line = lambda c, psid='100': {'type': 'Feature', 'properties': {'name': 'A/B 1', 'Eskom PSID': psid},
                                      'geometry': {'type': 'LineString', 'coordinates': c}}
        a = line([[29.84654, -28.93666], [29.9, -28.9], [30.1, -28.8]])
        # The KZN fill has the service's own vertices; the province file's are simplified.
        b = line([[29.8465385920001, -28.93666096], [30.0, -28.85], [30.1000001, -28.8]])
        self.assertEqual(build.same_key('mts-lines', a), build.same_key('mts-lines', b))
        # Another record under the same PSID, or another PSID, is another line.
        self.assertNotEqual(build.same_key('mts-lines', a), build.same_key('mts-lines', line([[29.74535, -27.09787], [30.1, -28.8]])))
        self.assertNotEqual(build.same_key('mts-lines', a), build.same_key('mts-lines', line(a['geometry']['coordinates'], '101')))
        multi = {'type': 'Feature', 'properties': {'Eskom PSID': '100'},
                 'geometry': {'type': 'MultiLineString', 'coordinates': [[[29.84654, -28.93666], [29.9, -28.9]], [[29.95, -28.85], [30.1, -28.8]]]}}
        self.assertEqual(build.same_key('mts-lines', multi), build.same_key('mts-lines', a))

    def test_kzn_fill_writes_the_province_files_names_and_formats(self):
        self.assertEqual(kzn_fill.num(10474), '10 474')
        self.assertEqual(kzn_fill.num(24), '24')
        self.assertEqual(kzn_fill.flt(117), '117.0')
        self.assertEqual(kzn_fill.flt(326.6), '326.6')
        dam = kzn_fill.LAYERS['dams-50k']['map']({'Dam_Name': '#008:11141150', 'Dam_Class': 'Other', 'Hectares': 14.01667668,
                                                  'Quat_No': 'C22F', 'Mapsheet50': '2627DB', 'Year_OfPUB': '1979', 'Riv_Name': ' '})
        self.assertEqual(dam, {'name': '#008:11141150', 'Class': 'Other', 'Area (ha)': '14,0', 'Quaternary catchment': 'C22F',
                               '1:50 000 sheet': '2627DB', 'Map year': '1979'})
        sassa = kzn_fill.LAYERS['sassa']['map']({'Name': 'SEEISOVILLE', 'number_of_beneficiaries': 10474})
        self.assertEqual(sassa, {'name': 'SEEISOVILLE', 'Beneficiaries': '10 474'})
        reea = kzn_fill.LAYERS['reea']['map']({'PROJ_TITLE': 'x' * 200, 'APPLICANT': 'A Person', 'DEA_REF': '14/12/16/3/3/2/2074'})
        self.assertEqual(len(reea['name']), kzn_fill.NAME_MAX)
        self.assertNotIn('A Person', reea.values())
        line = kzn_fill.LAYERS['hv-lines']['map']({'OHL_DESCRIPTION': 'AFREX - NATREF 1 88kV Overhead Line', 'VOLTAGE': 88, 'STATUS': 'commissioned', 'OHL_PSID': '100724432'})
        self.assertEqual(line, {'name': 'AFREX - NATREF 1 88kV Overhead Line', 'Voltage (kV)': '88', 'Status': 'commissioned', 'Eskom PSID': '100724432'})


if __name__ == '__main__':
    unittest.main()
