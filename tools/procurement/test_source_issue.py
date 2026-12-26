"""Unit tests for source_issue.py (no network). Run: python3 -m unittest discover -s tools/procurement"""
import datetime as dt, unittest

import source_issue as si

NOW = dt.datetime(2026, 12, 20, 10, 30, tzinfo=dt.timezone.utc)


def issue(n, created, body=si.MARKER):
    return {'number': n, 'created_at': created, 'body': body}


class SourceIssue(unittest.TestCase):
    def test_finds_only_its_own_issue_not_the_health_checks(self):
        health = issue(1, '2026-12-19T00:00:00Z', '<!-- source:csg -->')
        self.assertIsNone(si.ours([health]))
        self.assertEqual(si.ours([health, issue(2, '2026-12-19T00:00:00Z')])['number'], 2)
        self.assertIsNone(si.ours([issue(3, '2026-12-19T00:00:00Z') | {'pull_request': {}}]))

    def test_opens_one_issue_then_leaves_it(self):
        [(verb, d)] = si.plan('open', None, NOW, 'handshake timed out')
        self.assertEqual(verb, 'open')
        self.assertIn(si.MARKER, d['body'])
        self.assertIn('handshake timed out', d['body'])
        self.assertIn('20 Dec 2026 12:30 SAST', d['body'])
        self.assertEqual(d['labels'], ['source-down'])
        self.assertEqual(si.plan('open', issue(5, '2026-12-18T10:00:00Z'), NOW), [])

    def test_fails_once_a_week_while_open(self):
        for created, fails in [('2026-12-13T10:00:00Z', True), ('2026-12-14T10:00:00Z', False),
                               ('2026-12-06T10:00:00Z', True), ('2026-12-07T10:00:00Z', False)]:
            verbs = [v for v, _ in si.plan('open', issue(5, created), NOW)]
            self.assertEqual(verbs == ['fail'], fails, created)

    def test_closes_with_a_comment_when_etenders_answers(self):
        self.assertEqual(si.plan('close', None, NOW), [])
        self.assertEqual([v for v, _ in si.plan('close', issue(5, '2026-12-13T10:00:00Z'), NOW)], ['comment', 'close'])


if __name__ == '__main__':
    unittest.main()
