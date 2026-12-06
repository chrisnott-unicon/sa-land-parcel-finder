"""Unit tests for build.py. Run: python3 -m unittest discover -s tools/tender_sites"""
import unittest

import build


class Build(unittest.TestCase):
    def test_public_id_is_stable_and_hides_the_folder(self):
        fid = '1PXJkFIQOJ1EMnPdIljOra_uyH_ZpgQRI'
        self.assertEqual(build.site_id(fid), build.site_id(fid))
        self.assertEqual(len(build.site_id(fid)), 10)
        self.assertNotIn(build.site_id(fid), fid)

    def test_labels_lose_names_and_phone_numbers(self):
        self.assertEqual(build.clean_label('Building / facility: 1 | TARDI Dr. N. Person 072 430 0970', 'Building / facility'), 'Building / facility')
        self.assertEqual(build.clean_label('Site / locality: Mr A Person, Snr Civil Engineer', 'Site / locality'), 'Site / locality')
        self.assertEqual(build.clean_label('Setting-out point: PI57', 'Setting-out point'), 'Setting-out point: PI57')
        self.assertEqual(build.clean_label('Site / locality: a.person@dept.gov.za', 'Site / locality'), 'Site / locality')

    def test_tender_numbers_are_not_phone_numbers(self):
        self.assertFalse(build.personal('SANRAL X.002-063-2018/1-C08'))
        self.assertTrue(build.personal('call 031 123 4567'))
        self.assertTrue(build.personal('+27 82 123 4567'))

    def test_raw_text_keeps_the_coordinates(self):
        self.assertEqual(build.clean_raw('27°06’03.74”S 32°09’10.55E'), '27°06’03.74”S 32°09’10.55E')
        self.assertEqual(build.clean_raw('Y -12 345.6 X 3 210 987.6 tel 082 123 4567'), 'Y -12 345.6 X 3 210 987.6 tel [number removed]')

    def test_province_names_are_normalised(self):
        self.assertEqual(build.province('Kwazulu-Natal'), 'KwaZulu-Natal')
        self.assertEqual(build.province('north  west'), 'North West')
        self.assertEqual(build.province('National / not stated'), 'National / not stated')
        self.assertEqual(build.province(None), '')


if __name__ == '__main__':
    unittest.main()
