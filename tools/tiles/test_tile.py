"""Unit tests for tile.py. Run: python3 -m unittest discover -s tools/tiles"""
import json
import os
import sys
import tempfile
import unittest

import shapely
from shapely.geometry import shape

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tile  # noqa: E402


def square(x0, y0, x1, y1):
    return {'type': 'Polygon', 'coordinates': [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]}


def write_json(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as fh:
        json.dump(obj, fh)


def fc(features):
    return {'type': 'FeatureCollection', 'features': [{'type': 'Feature', 'properties': p, 'geometry': g} for p, g in features]}


class Encoding(unittest.TestCase):
    def test_round_trip_keeps_holes_and_parts(self):
        g = shape({'type': 'Polygon', 'coordinates': [
            [[30.0, -29.0], [30.5, -29.0], [30.5, -28.5], [30.0, -28.5], [30.0, -29.0]],
            [[30.1, -28.9], [30.1, -28.8], [30.2, -28.8], [30.1, -28.9]]]})
        enc = tile.encode(g, 'area', 10 ** 5)
        self.assertEqual(enc['coordinates'][0][:4], [3000000, -2900000, 50000, 0])
        back = tile.decode(enc, 10 ** 5)
        self.assertAlmostEqual(shape(back).area, g.area, places=9)
        lines = shape({'type': 'MultiLineString', 'coordinates': [[[28, -26], [28.00002, -26.00001]], [[29, -25], [29.5, -25]]]})
        self.assertEqual(tile.decode(tile.encode(lines, 'line', 10 ** 5), 10 ** 5)['coordinates'][0], [[28, -26], [28.00002, -26.00001]])

    def test_parts_that_collapse_at_the_precision_are_dropped(self):
        tiny = shape(square(30, -29, 30.00001, -28.99999))
        self.assertIsNone(tile.encode(tiny, 'area', 10 ** 3))
        self.assertIsNone(tile.encode(shape({'type': 'LineString', 'coordinates': [[30, -29], [30.0001, -29]]}), 'line', 10 ** 3))


class Cutting(unittest.TestCase):
    def test_an_area_cut_at_a_grid_keeps_its_size_and_stays_in_its_cells(self):
        g = shape(square(30.1, -29.9, 30.9, -29.1))
        cells = tile.cells_of(g, 0.25)
        self.assertEqual(len(cells), 16)
        self.assertAlmostEqual(sum(p.area for p in cells.values()), g.area, places=9)
        for (x, y), p in cells.items():
            self.assertTrue(shapely.box(x * 0.25, y * 0.25, (x + 1) * 0.25, (y + 1) * 0.25).buffer(1e-9).contains(p))

    def test_a_line_cut_at_a_grid_keeps_its_length(self):
        g = shape({'type': 'LineString', 'coordinates': [[27.9, -26.4], [28.6, -25.6]]})
        cells = tile.cells_of(g, 0.25)
        self.assertAlmostEqual(sum(p.length for p in cells.values()), g.length, places=9)
        self.assertGreater(len(cells), 3)

    def test_the_grid_grows_while_cells_stay_small(self):
        small = {(x, y): [{'p': 'x' * 100}] for x in range(8) for y in range(8)}
        self.assertEqual(tile.choose_grid(small, (0.25, 0.5, 1, 2)), 2)
        big = {(0, 0): [{'p': 'x' * (tile.MAX_CELL + 1)}]}
        self.assertEqual(tile.choose_grid(big, (0.25, 0.5, 1, 2)), 0.25)


class TileSet(unittest.TestCase):
    def build(self, root):
        cat = {'built': '2026-12-06', 'features': 6, 'themes': [], 'layers': [
            {'id': 'wards', 'kind': 'area', 'count': 3, 'parts': [{'id': 'gt', 'count': 2, 'bytes': 1}, {'id': 'nw', 'count': 1, 'bytes': 1}]},
            {'id': 'roads', 'kind': 'line', 'count': 2, 'classed': 'Class'},
            {'id': 'schools', 'kind': 'point', 'count': 1},
        ]}
        write_json(os.path.join(root, 'index.json'), cat)
        write_json(os.path.join(root, 'wards', 'gt.json'), fc([
            ({'name': 'Ward 1'}, square(28.0, -26.3, 28.3, -26.0)),
            ({'name': 'Ward 2'}, square(28.0, -26.0, 28.0, -26.0)),
        ]))
        write_json(os.path.join(root, 'wards', 'nw.json'), fc([({'name': 'Ward 3'}, square(27.0, -26.0, 27.4, -25.7))]))
        write_json(os.path.join(root, 'roads.json'), fc([
            ({'name': 'N1', 'Class': 'N'}, {'type': 'LineString', 'coordinates': [[27.9, -26.4], [28.6, -25.6]]}),
            ({'name': 'Bridge', 'Class': 'P'}, {'type': 'LineString', 'coordinates': [[28.1, -26.1], [28.1, -26.1]]}),
        ]))
        write_json(os.path.join(root, 'schools.json'), fc([({'name': 'A'}, {'type': 'Point', 'coordinates': [28.1, -26.1]})]))

    def test_a_set_is_converted_in_place(self):
        with tempfile.TemporaryDirectory() as root:
            self.build(root)
            cat = tile.tile_set(root, 5)
            self.assertFalse(os.path.exists(os.path.join(root, 'roads.json')))
            self.assertFalse(os.path.exists(os.path.join(root, 'wards', 'gt.json')))
            self.assertTrue(os.path.exists(os.path.join(root, 'schools.json')))
            self.assertRegex(cat['version'], r'^[0-9a-f]{12}$')
            # The ward of no size is dropped and taken off every count.
            self.assertEqual([d['name'] for d in cat['degenerate_dropped']], ['Ward 2'])
            wards = cat['layers'][0]
            self.assertEqual((wards['count'], wards['parts'][0]['count'], cat['features']), (2, 1, 5))
            self.assertNotIn('bytes', wards['parts'][0])
            with open(os.path.join(root, 'roads', 'index.json')) as fh:
                levels = json.load(fh)['levels']
            self.assertEqual([lv['id'] for lv in levels], ['a', 'b', 'c'])
            # Full detail: every road once per cell it crosses, the zero-length bridge as a point.
            c = levels[2]
            pieces = []
            for x, y, n in c['cells']:
                path = os.path.join(root, 'roads', 'c', f'{x}_{y}.json')
                self.assertEqual(os.path.getsize(path), n)
                with open(path) as fh:
                    pieces += json.load(fh)['features']
            self.assertEqual({p['id'] for p in pieces}, {0, 1})
            bridge = next(p for p in pieces if p['id'] == 1)
            self.assertEqual(bridge['coordinates'][2:], [0, 0])
            self.assertEqual(bridge['properties'], {'name': 'Bridge', 'Class': 'P'})
            # Drawing levels keep only the style attribute, and have nothing to draw for the bridge.
            with open(os.path.join(root, 'roads', 'a', 'all.json')) as fh:
                self.assertEqual([f['properties'] for f in json.load(fh)['features']], [{'Class': 'N'}])

    def test_a_set_that_is_already_tiled_is_refused(self):
        with tempfile.TemporaryDirectory() as root:
            self.build(root)
            tile.tile_set(root, 5)
            with self.assertRaises(tile.TileError):
                tile.tile_set(root, 5)

    def test_a_minimum_zoom_skips_the_overview(self):
        with tempfile.TemporaryDirectory() as root:
            self.build(root)
            with open(os.path.join(root, 'index.json')) as fh:
                cat = json.load(fh)
            cat['layers'][0]['min_zoom'] = 9
            write_json(os.path.join(root, 'index.json'), cat)
            tile.tile_set(root, 5)
            with open(os.path.join(root, 'wards', 'index.json')) as fh:
                self.assertEqual([(lv['id'], lv['zoom']) for lv in json.load(fh)['levels']], [('b', 9), ('c', 12)])


if __name__ == '__main__':
    unittest.main()
