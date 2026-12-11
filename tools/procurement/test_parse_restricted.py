"""Unit tests for parse_restricted.py. Run: python3 -m unittest discover -s tools/procurement"""
import unittest

import parse_restricted as pr

# Two pages laid out as pdftotext -layout does: the second page is wider, so every column starts further right,
# and its row numbers are indented by more than 12 spaces. Row 2 wraps its name, row 3 is a person, and row 4
# has a single space between its name and its registration number.
PAGE1 = '''\
                                     National Treasury
                                     Restricted Suppliers Report
    No   Name of Person /            Identity /            Type                  Reason                               From        To          Restricted By
         Supplier                    Registration Number
    1    EMERALD SKY TRADING         2012/000001/07        Restricted Supplier   Fraud                                2025-09-19  2035-09-18  Amatola Water Board
    2    Ensemble Trading 2053 CC    1999/000002/23        Restricted Supplier   Misrepresentation of information     2017-09-19  2027-09-18  Midvaal Local Municipality
         (Pty) Ltd
    3    DOE, JOHN                    0001010000000         Tender Defaulter      Fraud                                2020-09-15  2030-09-15  DTIC
    4    SANCROWIZ SANDTRONICS PROJECTS 2011/000004/07     Restricted Supplier   Supplier submitted a fraudulent      2019-11-19  2029-11-18  Correctional Services -
                                                                                 BBBEE Certificate                                            National
Generated on: 2026-09-15 15:56:03                                                                                                       Page 1 of 35
'''
PAGE2 = '''\
                 No    Name of Supplier                Registration Number    Type                   Reason                                    From         To           Restricted By
                 5     ENVIRON IMPACT SOLUTIONS        2010/000005/23         Restricted Supplier    Poor performance overcharging and         2017-09-19   2027-09-18   Eskom
                                                                                                     taking assets
                 6     HLOMUKANHLANHLA IDS INDUSTRY    2014/000006/07         Tender Defaulter       Collusive bidding and fronting            2026-01-11   2036-01-10   City of Ekurhuleni
                       SERVICE AND PLANT                                                                                                                                 Metropolitan Municipality
                       CONSTRUCTION AFRICA
Generated on: 2026-09-15 15:56:03                                                                                                                    Page 2 of 35
'''


class Parse(unittest.TestCase):
    def setUp(self):
        self.rows = pr.parse(PAGE1 + '\f' + PAGE2)

    def test_one_record_per_row_number(self):
        self.assertEqual([r['n'] for r in self.rows], [1, 2, 3, 4, 5, 6])

    def test_wrapped_cells_stay_with_their_row(self):
        by = {r['n']: r for r in self.rows}
        self.assertEqual(by[2]['name'], 'Ensemble Trading 2053 CC (Pty) Ltd')
        self.assertEqual(by[2]['by'], 'Midvaal Local Municipality')
        self.assertEqual({k: by[5][k] for k in pr.FIELDS}, {
            'n': 5, 'name': 'ENVIRON IMPACT SOLUTIONS', 'reg': '2010/000005/23', 'type': 'Restricted Supplier',
            'reason': 'Poor performance overcharging and taking assets', 'frm': '2017-09-19', 'to': '2027-09-18', 'by': 'Eskom'})
        self.assertEqual(by[6]['name'], 'HLOMUKANHLANHLA IDS INDUSTRY SERVICE AND PLANT CONSTRUCTION AFRICA')
        self.assertEqual(by[6]['by'], 'City of Ekurhuleni Metropolitan Municipality')
        self.assertEqual(by[6]['type'], 'Tender Defaulter')
        self.assertEqual((by[4]['name'], by[4]['reg']), ('SANCROWIZ SANDTRONICS PROJECTS', '2011/000004/07'))
        self.assertEqual((by[4]['reason'], by[4]['by']),
                         ('Supplier submitted a fraudulent BBBEE Certificate', 'Correctional Services - National'))

    def test_a_row_carried_over_a_page_keeps_its_end(self):
        top = '''\
                 No    Name of Supplier                Registration Number    Type                   Reason                                    From         To           Restricted By
                                                                                                     overcharging
                 7     ZERBACRAFT                      2015/000007/07         Restricted Supplier    Poor performance                          2024-01-01   2034-01-01   Eskom
'''
        rows = pr.parse(PAGE1 + '\f' + top)
        self.assertEqual(rows[-2]['reason'], 'Supplier submitted a fraudulent BBBEE Certificate overcharging')
        self.assertEqual(rows[-1]['name'], 'ZERBACRAFT')

    def test_a_wrapped_type_is_joined(self):
        page = PAGE2.replace('Restricted Supplier    Poor', 'Restricted             Poor').replace(
            ' ' * 101 + 'taking assets', ' ' * 78 + 'Supplier' + ' ' * 15 + 'taking assets')
        self.assertEqual(pr.parse(page)[0]['type'], 'Restricted Supplier')
        self.assertEqual(pr.parse(page)[0]['reason'], 'Poor performance overcharging and taking assets')

    def test_centred_cells_wrap_above_and_below_the_row_number(self):
        page = '''\
     No     Name of Person / Supplier          Identity / Registration   Type         Reason                                   From         To           Restricted By
                                               Number

     12     DOE, JOHN                          0001010000000             Restricted   Fraud                                    2023-01-11   2033-01-10   Eskom
                                                                         Supplier

            INDUSTRY CONSTRUCTION
     13                                        2012/000013/23            Tender                                                2023-09-13   2033-05-15
            HLOMUKANHLANHLA INDUSTRY                                                  Poor performance overcharging
                                                                         Defaulter    and taking assets
            PROJECTS PLANT

Generated on: 2026-09-15 15:56:03                                                                                                       Page 2 of 35
'''
        rows = pr.parse(page)
        self.assertEqual([r['n'] for r in rows], [12, 13])
        self.assertEqual({k: rows[1][k] for k in pr.FIELDS}, {
            'n': 13, 'name': 'INDUSTRY CONSTRUCTION HLOMUKANHLANHLA INDUSTRY PROJECTS PLANT', 'reg': '2012/000013/23',
            'type': 'Tender Defaulter', 'reason': 'Poor performance overcharging and taking assets', 'frm': '2023-09-13',
            'to': '2033-05-15', 'by': ''})

    def test_people_are_never_kept(self):
        kept = pr.companies(self.rows)
        self.assertEqual([r['n'] for r in kept], [1, 2, 4, 5, 6])
        self.assertNotIn('DOE, JOHN', repr(kept))
        self.assertNotIn('0001010000000', repr(kept))

    def test_clean_rows_pass_the_check(self):
        pr.check(self.rows)


class Check(unittest.TestCase):
    def row(self, **kw):
        r = {'n': 1, 'name': 'ACME TRADING 389', 'reg': '2012/000001/07', 'type': 'Restricted Supplier',
             'reason': 'Fraud', 'frm': '2025-09-19', 'to': '2035-09-18', 'by': 'Eskom'}
        r.update(kw)
        return r

    def test_merged_rows_fail(self):
        for bad in [{'by': 'Midvaal Local Municipality 2027-09-18 Eskom'},
                    {'name': 'Ensemble Trading 2053 CC ENVIRON IMPACT SOLUTIONS 20'},
                    {'name': 'REAGETSWE TRADING 261 DOE, JOHN'},
                    {'name': 'THATO YA BAGOTSI INVESTMENT f 35 Name of Person'},
                    {'by': 'Eskom Generated on: 2026-09-15 15:56:03'},
                    {'frm': ''}]:
            with self.assertRaises(pr.MergedRows, msg=repr(bad)):
                pr.check([self.row(**bad)])

    def test_misread_layouts_fail(self):
        no_number = PAGE1.replace('    1    EMERALD', '         EMERALD')            # a row whose number is not read
        footer_piece = PAGE1.replace('Generated on', '  1 of\nGenerated on')          # a piece of the page footer
        for text in (no_number, footer_piece):
            with self.assertRaises(pr.MergedRows):
                pr.check(pr.parse(text))

    def test_unclear_pages_fail(self):
        centred_tight = '''\
   No     Name of Person / Supplier           Identity / Registration Number Type               Reason                    From         To           Restricted By
   1                                          2012/000001/07                 Restricted                                   2017-07-18   2027-05-10
          EMERALD SKY TRADING                                                               Fraud                                                   Eskom
                                                                             Supplier
   2                                          1999/000002/23                 Restricted                                   2020-01-14   2030-05-13
          ENSEMBLE TRADING 2053 CC                                                          Fraud                                                   DTIC
                                                                             Supplier
'''
        unread = PAGE1 + '\f' + PAGE2.replace('2017-09-19   2027-09-18', '19/09/2017   18/09/2027').replace(
            '2026-01-11   2036-01-10', '11/01/2026   10/01/2036')
        for text in (centred_tight, unread):
            with self.assertRaises(pr.MergedRows):
                pr.check(pr.parse(text))

    def test_a_missed_row_fails(self):
        with self.assertRaises(pr.MergedRows):
            pr.check([self.row(n=1), self.row(n=3)])

    def test_numbered_names_pass(self):
        for name in ['ACME TRADING 389', 'Ensemble Trading 2053 CC', 'ROSPA TRADING 28', 'VUKUKHANYE ENTERPRISES 2014',
                     'The Delphic Oracle 80 CC']:
            pr.check([self.row(name=name)])


if __name__ == '__main__':
    unittest.main()
