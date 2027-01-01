"""Keep one GitHub issue open while the daily procurement refresh cannot reach eTenders.

    python3 source_issue.py open     after a daily run that could not connect (update.py set unreachable=true)
    python3 source_issue.py close    after a daily run that reached eTenders

The issue carries the label source-down, like the hourly health check's, and its own marker, which the health
check does not read (tools/health/check.mjs only handles <!-- source:... --> issues), so neither closes the
other's. While it stays open the step fails once a week, on the 7th, 14th, ... day, so that GitHub e-mails a
reminder that the published awards are getting old; on the other days the run passes.
Needs GITHUB_TOKEN (or GH_TOKEN) and GITHUB_REPOSITORY; PROBLEM, if set, goes into a new issue.
"""
import datetime as dt, json, os, sys, urllib.request

LABEL = 'source-down'
MARKER = '<!-- refresh:etenders -->'
TITLE = 'Source down: eTenders (daily procurement refresh)'
REMIND_DAYS = 7


def sast(t):
    """'13 Dec 2026 12:22 SAST': South Africa is UTC+2 all year."""
    t = t.astimezone(dt.timezone(dt.timedelta(hours=2)))
    return f"{t.day} {t.strftime('%b %Y %H:%M')} SAST"


def ours(issues):
    return next((i for i in issues if MARKER in (i.get('body') or '') and 'pull_request' not in i), None)


def plan(action, issue, now, problem=''):
    """What to do on GitHub, as a list of (verb, details); 'fail' means fail the step to send a reminder."""
    if action == 'close':
        if not issue:
            return []
        return [('comment', {'number': issue['number'], 'body': f'eTenders answered the daily refresh again at {sast(now)}.'}),
                ('close', {'number': issue['number']})]
    if not issue:
        body = '\n'.join([MARKER,
                          f'The daily procurement refresh could not connect to **eTenders** at {sast(now)}.', '',
                          f'- Result: {problem or "no connection on any try"}',
                          '- Affects: the awards and open tenders layers. The published files stay as they were.', '',
                          'The daily run passes while this issue is open. Once a week it fails, so that GitHub '
                          'e-mails a reminder that the awards are getting old. This issue closes itself when a '
                          'daily refresh reaches eTenders again.'])
        return [('open', {'title': TITLE, 'body': body, 'labels': [LABEL]})]
    since = dt.datetime.fromisoformat(issue['created_at'].replace('Z', '+00:00'))
    days = (now - since).days
    if days >= REMIND_DAYS and days % REMIND_DAYS == 0:
        return [('fail', {'message': f'eTenders has been unreachable from the daily refresh for {days} days '
                                     f'(issue #{issue["number"]}); the published awards are that old.'})]
    return []


def github(path, method='GET', body=None):
    token = os.environ.get('GITHUB_TOKEN') or os.environ['GH_TOKEN']
    req = urllib.request.Request(f"https://api.github.com/repos/{os.environ['GITHUB_REPOSITORY']}{path}", method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Authorization': f'Bearer {token}', 'Accept': 'application/vnd.github+json',
                                          'User-Agent': 'sa-land-parcel-finder procurement refresh',
                                          'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read() or b'null')


def main(action):
    if action not in ('open', 'close'):
        raise SystemExit(__doc__)
    issue = ours(github(f'/issues?labels={LABEL}&state=open&per_page=100'))
    code = 0
    for verb, d in plan(action, issue, dt.datetime.now(dt.timezone.utc), os.environ.get('PROBLEM', '')):
        if verb == 'open':
            print(f"opened #{github('/issues', 'POST', d)['number']}: {d['title']}")
        elif verb == 'comment':
            github(f"/issues/{d['number']}/comments", 'POST', {'body': d['body']})
        elif verb == 'close':
            github(f"/issues/{d['number']}", 'PATCH', {'state': 'closed', 'state_reason': 'completed'})
            print(f"closed #{d['number']}")
        elif verb == 'fail':
            print(f"::error::{d['message']}")
            code = 1
    return code


if __name__ == '__main__':
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else ''))
