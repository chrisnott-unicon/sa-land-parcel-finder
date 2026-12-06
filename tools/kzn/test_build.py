"""Unit tests for build.py. Run: python3 -m unittest discover -s tools/kzn"""
import unittest
import xml.etree.ElementTree as ET

import build


class Build(unittest.TestCase):
    def test_mobile_numbers_go_and_landlines_stay(self):
        self.assertEqual(build.scrub('033 345 6789 / 082 123 4567'), ('033 345 6789', 1))
        self.assertEqual(build.scrub('+27 72 123 4567'), ('', 1))
        self.assertEqual(build.scrub('031 260 1234'), ('031 260 1234', 0))

    def test_amounts_and_fees_are_not_contacts(self):
        self.assertEqual(build.scrub('R2 075 195 2019'), ('R2 075 195 2019', 0))
        self.assertEqual(build.scrub('Fees@12.5% of R1 000 000'), ('Fees@12.5% of R1 000 000', 0))

    def test_email_addresses_are_replaced(self):
        self.assertEqual(build.scrub('Consultant: a.person@example.co.za'), ('Consultant: [e-mail address removed]', 1))

    def test_text_drops_tags_and_entities(self):
        self.assertEqual(build.text('<b>Dam &amp; weir</b>\n  wall'), 'Dam & weir wall')

    def test_folder_counts_are_stripped(self):
        self.assertEqual(build.COUNT.sub('', 'Bridges 2020 (KZN DoT) (1 234)'), 'Bridges 2020 (KZN DoT)')
        self.assertEqual(build.COUNT.sub('', 'Bridges 2020 (KZN DoT)'), 'Bridges 2020 (KZN DoT)')

    def test_geometry_reads_points_lines_and_polygons(self):
        ns = build.NS[1:-1]
        pm = lambda body: ET.fromstring(f'<Placemark xmlns="{ns}">{body}</Placemark>')
        self.assertEqual(build.geometry(pm('<Point><coordinates>30.1234567,-29.7654321,0</coordinates></Point>')),
                         {'type': 'Point', 'coordinates': [30.123457, -29.765432]})
        two = pm('<MultiGeometry><LineString><coordinates>30,-29 30.1,-29</coordinates></LineString>'
                 '<LineString><coordinates>31,-29 31.1,-29</coordinates></LineString></MultiGeometry>')
        self.assertEqual(build.geometry(two)['type'], 'MultiLineString')
        poly = pm('<Polygon><outerBoundaryIs><LinearRing><coordinates>30,-29 30.1,-29 30.1,-29.1 30,-29</coordinates>'
                  '</LinearRing></outerBoundaryIs></Polygon>')
        self.assertEqual(build.geometry(poly)['type'], 'Polygon')
        self.assertIsNone(build.geometry(pm('<name>no geometry</name>')))

    def test_every_layer_has_a_known_theme_and_a_style(self):
        themes = {t for t, _ in build.THEMES}
        ids = [c['id'] for c in build.LAYERS.values()]
        self.assertEqual(len(ids), len(set(ids)))
        for c in build.LAYERS.values():
            self.assertIn(c['theme'], themes)
            self.assertTrue(c.get('glyph') or c.get('line') or c.get('classed'), c['id'])
            if c.get('glyph'):
                self.assertIn(c['theme'], build.THEME_COLOUR)


if __name__ == '__main__':
    unittest.main()
