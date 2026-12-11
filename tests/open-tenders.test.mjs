import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daysLeft, fmtClosing, urgency, prepareOpen, filterOpen, emptyOpenFilter, openOrder, openToCSV } from '../js/open-tenders-data.js';

// 11 Dec 2026 at 23:30 SAST is 21:30 UTC.
const NOW = Date.parse('2026-12-11T21:30:00Z');

const feature = (no, closing, extra = {}) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [30.38, -29.6] },
  properties: { tender_no: no, description: `Road works ${no}`, client: 'uMngeni Municipality', province: 'KwaZulu-Natal', town: 'Howick', closing, ...extra },
});

test('open tenders: days left follow the SAST calendar', () => {
  assert.equal(daysLeft('2026-12-11T23:45:00+02:00', NOW), 0);
  // Fifteen minutes on, but the next SAST day.
  assert.equal(daysLeft('2026-12-12T00:15:00+02:00', NOW), 1);
  assert.equal(daysLeft('2026-12-18T11:00:00+02:00', NOW), 7);
  assert.equal(daysLeft('not a date', NOW), null);
  assert.equal(fmtClosing('2026-12-18T11:00:00+02:00'), '18 Dec 2026, 11:00');
  assert.deepEqual([0, 3, 4, 7, 8, null].map(urgency), ['soon', 'soon', 'week', 'week', 'later', 'later']);
});

test('open tenders: closed ones drop out, the rest are ready for the map', () => {
  const recs = prepareOpen({ features: [
    feature('A1', '2026-12-11T12:00:00+02:00'),
    feature('B2', '2026-12-14T11:00:00+02:00', { cidb_grade: 6 }),
    feature('C3', '2027-01-20T11:00:00+02:00', { province: 'Gauteng', town: 'Pretoria', cidb_grade: 8 }),
    { ...feature('D4', '2026-12-20T11:00:00+02:00'), geometry: null },
  ] }, NOW);
  assert.deepEqual(recs.map((r) => r.tender_no), ['B2', 'C3']);
  assert.equal(recs[0].days, 3);
  assert.equal(recs[0].urgency, 'soon');
  assert.equal(recs[0].lat, -29.6);
  assert.equal(recs[1].i, 1);

  const f = (x) => filterOpen(recs, { ...emptyOpenFilter(), ...x }).map((r) => r.tender_no);
  assert.deepEqual(f({}), ['B2', 'C3']);
  assert.deepEqual(f({ q: 'road pretoria' }), ['C3']);
  assert.deepEqual(f({ province: 'KwaZulu-Natal' }), ['B2']);
  assert.deepEqual(f({ within: '7' }), ['B2']);
  // A grade 6 contractor sees tenders for grade 6 or lower, and those that state none.
  assert.deepEqual(f({ grade: '6' }), ['B2']);
  assert.deepEqual([...recs].reverse().sort(openOrder).map((r) => r.tender_no), ['B2', 'C3']);
});

test('open tenders: CSV quotes text and keeps the briefing', () => {
  const [r] = prepareOpen({ features: [feature('E5', '2026-12-30T11:00:00+02:00', {
    description: 'Upgrade, "phase 2"', briefing: { date: '2026-12-15T10:00:00+02:00', compulsory: true, venue: 'Howick Civic Centre' },
  })] }, NOW);
  const lines = openToCSV([r]).trim().split('\r\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith('tender_no,description,'));
  assert.ok(lines[1].startsWith('E5,"Upgrade, ""phase 2""",'), lines[1]);
  assert.match(lines[1], /,2026-12-15T10:00:00\+02:00,yes,Howick Civic Centre,/);
});

test('an open page drops tenders at their closing time and moves the rest on at midnight', async () => {
  const { refreshOpen, prepareOpen, closingTime } = await import('../js/open-tenders-data.js');
  const fc = { features: [
    { geometry: { coordinates: [31, -29.8] }, properties: { tender_no: 'A', closing: '2026-12-11T23:30:00+02:00' } },
    { geometry: { coordinates: [31, -29.8] }, properties: { tender_no: 'B', closing: '2026-12-15T11:00:00+02:00' } },
  ] };
  const at = (iso) => Date.parse(iso);
  const recs = prepareOpen(fc, at('2026-12-11T18:10:00+02:00'));
  assert.deepEqual(recs.map((r) => [r.tender_no, r.days, r.urgency]), [['A', 0, 'soon'], ['B', 4, 'week']]);
  assert.equal(closingTime(recs[0].closing), '23:30');
  // Still open at 23:29, gone at 23:30.
  assert.equal(refreshOpen(recs, at('2026-12-11T23:29:00+02:00')).dropped, 0);
  const late = refreshOpen(recs, at('2026-12-11T23:30:00+02:00'));
  assert.deepEqual([late.dropped, late.recs.map((r) => r.tender_no)], [1, ['B']]);
  // Past midnight SAST, B has three days left and turns "soon".
  const next = refreshOpen(late.recs, at('2026-12-12T00:05:00+02:00'));
  assert.deepEqual([next.recs[0].days, next.recs[0].urgency, next.changed], [3, 'soon', [late.recs[0].i]]);
});
