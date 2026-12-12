import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SOURCES, checkSource, checkAll, planIssues, sourceOf, sast } from '../tools/health/check.mjs';

const reply = (status, type, body = '') => async () => new Response(body, { status, headers: { 'content-type': type } });
const src = (kind, extra = {}) => ({ id: 'x', name: 'X', url: 'https://example.invalid/', kind, affects: 'X.', ...extra });

test('every source has an id, a name, an https address and what it affects', () => {
  const ids = SOURCES.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const s of SOURCES) assert.ok(/^[\w-]+$/.test(s.id) && s.name && s.url.startsWith('https://') && s.affects.endsWith('.'), s.id);
});

test('a source is up only with the right status, content type and data', async () => {
  const json = src('json', { test: (j) => Array.isArray(j.elevation) });
  assert.equal((await checkSource(json, { fetchImpl: reply(200, 'application/json', '{"elevation":[1118]}') })).ok, true);
  const empty = await checkSource(json, { fetchImpl: reply(200, 'application/json', '{"error":"x"}') });
  assert.deepEqual([empty.ok, empty.error], [false, 'answer did not hold the expected data']);
  const down = await checkSource(src('image'), { fetchImpl: reply(503, 'text/html') });
  assert.deepEqual([down.ok, down.status, down.error], [false, 503, 'HTTP 503']);
  const page = await checkSource(src('image'), { fetchImpl: reply(200, 'text/html', '<p>blocked</p>') });
  assert.match(page.error, /unexpected content type/);
  assert.equal((await checkSource(src('image'), { fetchImpl: reply(200, 'image/png', 'png') })).ok, true);
  const refused = await checkSource(src('html'), { fetchImpl: async () => { throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }); } });
  assert.deepEqual([refused.ok, refused.error], [false, 'ECONNREFUSED']);
  const slow = await checkSource(src('html'), { timeoutMs: 20, fetchImpl: (u, o) => new Promise((_, no) => o.signal.addEventListener('abort', () => no(o.signal.reason))) });
  assert.equal(slow.error, 'no answer in 0.02 s');
});

test('a source that fails once and then answers is up', async () => {
  let calls = 0;
  const fetchImpl = async () => (++calls === 1 ? new Response('', { status: 502 }) : new Response('<p>Bheka</p>', { headers: { 'content-type': 'text/html' } }));
  const [r] = await checkAll([src('html')], { retryMs: 1, fetchImpl });
  assert.deepEqual([r.ok, calls], [true, 2]);
});

test('an issue opens for a newly failed source and closes when it is back', () => {
  const now = Date.UTC(2026, 11, 12, 12, 5);
  assert.equal(sast(now), '12 Dec 2026 14:05 SAST');
  const down = { id: 'csg', name: 'Chief Surveyor-General map service', url: 'https://csggis.dlrrd.gov.za/', ok: false, status: 503, ms: 900, error: 'HTTP 503' };
  const [open] = planIssues([down], [], now);
  assert.equal(open.type, 'open');
  assert.equal(open.title, 'Source down: Chief Surveyor-General map service');
  assert.equal(sourceOf(open.body), 'csg');
  assert.match(open.body, /twice in a row at 12 Dec 2026 14:05 SAST[\s\S]*HTTP 503[\s\S]*Parcel boundaries/);
  const issue = { number: 7, body: open.body };
  assert.deepEqual(planIssues([down], [issue], now), [], 'no second issue or comment while it stays down');
  const [close] = planIssues([{ ...down, ok: true, status: 200, error: null }], [issue], now);
  assert.deepEqual(close, { type: 'close', number: 7, comment: 'Back up at 12 Dec 2026 14:05 SAST (HTTP 200, 0.9 s).' });
  assert.deepEqual(planIssues([{ ...down, ok: true }], [{ number: 3, body: 'someone else' }], now), []);
  const [gone] = planIssues([], [{ number: 1, body: '<!-- source:etenders -->' }], now);
  assert.deepEqual([gone.type, gone.number], ['close', 1]);
});
