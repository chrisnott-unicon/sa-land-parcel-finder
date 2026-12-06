"""Unit tests for build.py. Run: python3 -m unittest discover -s tools/sa"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build  # noqa: E402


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
                self.assertTrue(c.get('credit') and c.get('date'), c['id'])
                self.assertTrue(c.get('glyph') or c.get('line') or c.get('classed'), c['id'])
                if c.get('glyph'):
                    self.assertIn(c['theme'], build.THEME_COLOUR)
                if c.get('classed'):
                    self.assertTrue(c['classes'], c['id'])

    def test_health_files_merge_into_one_layer(self):
        target = 'Public health facilities (Maina et al. 2019)'
        self.assertEqual(set(build.SADC_FOLDER_ALIAS.values()), {target})
        self.assertIn(target, build.SETS['sadc']['layers'])

    def test_bounds_cover_every_coordinate(self):
        g = [{'type': 'LineString', 'coordinates': [[28.1, -26.2], [28.3, -25.9]]}, {'type': 'Point', 'coordinates': [27.9, -26.5]}]
        self.assertEqual(build.bbox_of(g), [27.9, -26.5, 28.3, -25.9])


if __name__ == '__main__':
    unittest.main()
