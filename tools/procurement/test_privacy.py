import unittest

from rules import scrub_contacts, has_contacts, REMOVED


class ScrubContacts(unittest.TestCase):
    def test_name_line_before_a_number_goes_with_it(self):
        s = 'Roads in Ward 81 Cluster,\r\nSettlement at eMlaza CX1\r\n\r\n\r\nPatson Tumba\r\n(t) 031-266 8382'
        out = scrub_contacts(s)
        self.assertNotIn('Patson', out)
        self.assertNotIn('8382', out)
        self.assertIn('Settlement at eMlaza CX1', out)
        self.assertIn(REMOVED, out)

    def test_sentence_with_numbers_is_cut(self):
        s = ('Repair of the step up transformer to the furnace. For site viewing contact Mthunzi on 0723575722 or '
             'Frans Malete on 0678413486/0783901280 or office number (012) 380 0430 or via e-mail x.y@dept.gov.za')
        out = scrub_contacts(s)
        self.assertEqual(out, f'Repair of the step up transformer to the furnace. {REMOVED}')
        self.assertFalse(has_contacts(out))

    def test_numbers_that_are_not_phones_stay(self):
        for s in ('Bid 8/2/2/403 (2023-2026)', 'Upgrade of 1 200 m of road 0123/2024', 'Tender ZNT 0310 266/2024',
                  'Supply of 2 x 0,4 kV transformers', 'Project 2024/25 phase 1',
                  'Contract N.012-016-2026/1', 'SANRAL N.002-240-2018/1C'):
            self.assertEqual(scrub_contacts(s), s, s)
            self.assertFalse(has_contacts(s), s)

    def test_international_and_bracketed_forms(self):
        for s in ('Call +27 31 266 8382.', 'Tel: (031) 266-8382', 'Phone 0312668382'):
            self.assertTrue(has_contacts(s), s)


if __name__ == '__main__':
    unittest.main()
