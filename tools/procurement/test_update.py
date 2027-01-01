"""Unit tests for update.py that need no network. Run: python3 -m unittest discover -s tools/procurement"""
import unittest

import update


def rec(id, tender_no, *awards):
    return {'id': id, 'tender_No': tender_no, 'description': 'Road', 'organ_of_State': 'X', 'province': 'Gauteng',
            'town': 'PRETORIA', 'category': 'Construction', 'closing_Date': '2025-01-01T11:00:00',
            'tenderAmount': None, 'status': 'Awarded',
            'awards': [{'company': c, 'amt': v, 'date': d, 'etype': 'EME'} for c, v, d in awards]}


class Update(unittest.TestCase):
    def test_amounts_in_etenders_format(self):
        self.assertEqual(update.amt('R10 279,00'), 10279.0)
        self.assertEqual(update.amt('R 1 234 567,89'), 1234567.89)
        self.assertIsNone(update.amt(''))

    def test_record_shape_drops_contact_details_and_deleted_awards(self):
        x = {'id': 1, 'tender_No': 'T1', 'description': 'd', 'organ_of_State': 'o', 'province': 'p', 'town': 't',
             'category': 'Construction', 'closing_Date': 'c', 'tenderAmount': 'R1,00', 'status': 'Awarded',
             'contactPerson': 'A Person', 'email': 'a@b.c', 'telephone': '012',
             'awards': [{'company': 'ACME', 'tenderAmount': 'R5,00', 'awardDate': '2025-01-02T00:00:00',
                         'enterpriseType': 'QSE', 'contactPerson': 'B', 'contactNumber': '082', 'isDeleted': False},
                        {'company': 'GONE', 'tenderAmount': 'R6,00', 'awardDate': '2025-01-02T00:00:00',
                         'enterpriseType': 'EME', 'isDeleted': True}]}
        r = update.to_st2(x)
        self.assertEqual(list(r), ['id', 'tender_No', 'description', 'organ_of_State', 'province', 'town', 'category',
                                   'closing_Date', 'tenderAmount', 'status', 'awards'])
        self.assertEqual(r['awards'], [{'company': 'ACME', 'amt': 'R5,00', 'date': '2025-01-02T00:00:00', 'etype': 'QSE'}])
        self.assertNotIn('082', str(r))
        x['description'] = 'Site visit @ 10h00 at the depot @IXOPO; queries to a.person@dept.gov.za.'
        self.assertEqual(update.to_st2(x)['description'], 'Site visit @ 10h00 at the depot @IXOPO; queries to [e-mail address removed].')

    def test_merge_replaces_by_id_and_drops_repeats_keeping_the_earliest(self):
        stored = [rec(1, 'T 1', ('ACME', 'R100 000,00', '2025-01-10')),
                  rec(2, 'T2', ('BETA', 'R200 000,00', '2025-02-01'))]
        fresh = [rec(2, 'T2', ('BETA', 'R250 000,00', '2025-02-01')),                 # corrected value
                 rec(3, 't 1 ', ('acme ', 'R100 000,00', '2025-01-05')),               # same award, earlier capture
                 rec(4, 'T4', ('GAMMA', 'R1,00', '2025-03-01'), ('GAMMA', 'R1,00', '2025-03-02'))]
        merged, dropped = update.merge(stored, fresh)
        by = {r['id']: r for r in merged}
        self.assertEqual([r['id'] for r in merged], [1, 2, 3, 4])
        self.assertEqual(by[1]['awards'], [])                                         # the later repeat goes
        self.assertEqual(len(by[3]['awards']), 1)
        self.assertEqual(by[2]['awards'][0]['amt'], 'R250 000,00')
        self.assertEqual(len(by[4]['awards']), 1)
        self.assertEqual(dropped, 2)

    def test_restricted_report_compared_without_row_numbers(self):
        a = [{'n': 1, 'name': 'X', 'reg': '2012/000001/07'}, {'n': 2, 'name': 'Y', 'reg': '2013/000002/07'}]
        b = [{'n': 5, 'name': 'Y', 'reg': '2013/000002/07'}, {'n': 9, 'name': 'X', 'reg': '2012/000001/07'}]
        self.assertTrue(update.same_restricted(a, b))
        self.assertFalse(update.same_restricted(a, b[:1]))

    def test_construction_rule_comes_from_build_layers(self):
        self.assertTrue(update.CAT.search('Services: Building'))
        self.assertTrue(update.CAT.search('Specialised construction activities'))
        self.assertFalse(update.CAT.search('Services: Professional'))
        self.assertFalse(update.CAT.search('Services to buildings and landscape activities'))

    def test_safety_check_stops_a_collapse(self):
        old = {'awards_placed': 4800, 'municipalities': 213, 'restricted_companies': 165}
        update.safety(old, {**old, 'awards_placed': 4400}, 'daily')
        with self.assertRaises(update.SafetyError):
            update.safety(old, {**old, 'awards_placed': 100}, 'daily')
        with self.assertRaises(update.SafetyError):
            update.safety(old, {**old, 'restricted_companies': 10}, 'weekly')

    def test_only_a_daily_run_that_cannot_reach_etenders_passes(self):
        down = update.Unreachable('x: timed out', update.ETENDERS_HOST)
        self.assertTrue(update.tolerated('daily', down))
        for mode in ('weekly', 'quarterly', 'backfill'):
            self.assertFalse(update.tolerated(mode, down))
        self.assertFalse(update.tolerated('daily', update.SourceError('eTenders returned no awarded construction tenders')))
        self.assertFalse(update.tolerated('daily', update.Unreachable('x: timed out', 'nominatim.openstreetmap.org')))

    def test_a_refused_connection_is_unreachable_but_an_http_error_is_not(self):
        class Client:
            def __init__(self, exc): self.exc = exc
            def get(self, url, timeout, accept): raise self.exc
        saved, sleep = update.CLIENT, update.time.sleep
        update.time.sleep = lambda s: None
        try:
            update.CLIENT = Client(TimeoutError('_ssl.c:994: The handshake operation timed out'))
            with self.assertRaises(update.Unreachable) as c:
                update.get(update.ETENDERS_API, tries=2)
            self.assertEqual(c.exception.host, update.ETENDERS_HOST)
            update.CLIENT = Client(update.HTTPStatus(503, update.ETENDERS_API))
            with self.assertRaises(update.SourceError) as c:
                update.get(update.ETENDERS_API, tries=2)
            self.assertNotIsInstance(c.exception, update.Unreachable)
        finally:
            update.CLIENT, update.time.sleep = saved, sleep

    def test_daily_run_that_cannot_reach_etenders_exits_0_and_says_so(self):
        import os, sys, tempfile
        def down(mode, work): raise update.Unreachable('https://www.etenders.gov.za/x: timed out', update.ETENDERS_HOST)
        saved, argv = update.refresh, sys.argv
        fd, out = tempfile.mkstemp()
        os.close(fd)
        os.environ['GITHUB_OUTPUT'] = out
        try:
            update.refresh = down
            sys.argv = ['update.py', 'daily']
            self.assertEqual(update.main(), 0)
            sys.argv = ['update.py', 'weekly']
            self.assertEqual(update.main(), 2)
        finally:
            update.refresh, sys.argv = saved, argv
            del os.environ['GITHUB_OUTPUT']
        lines = open(out).read().splitlines()
        os.unlink(out)
        self.assertIn('unreachable=true', lines)
        self.assertIn('problem=https://www.etenders.gov.za/x: timed out', lines)
        self.assertEqual(lines.count('changed=false'), 2)


if __name__ == '__main__':
    unittest.main()
