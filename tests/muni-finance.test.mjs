import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capitalRows, functionRows, grantRows, grantTotals, telHref } from '../js/muni-finance-data.js';

const DOC = JSON.parse(readFileSync(new URL('../data/procurement/muni_finance.json', import.meta.url), 'utf8'));

test('finance: the file covers every municipality on the map', () => {
  const munis = JSON.parse(readFileSync(new URL('../data/procurement/municipalities.json', import.meta.url), 'utf8'));
  const missing = munis.features.map((f) => f.properties.code).filter((c) => !DOC.municipalities[c]);
  assert.deepEqual(missing, []);
});

test('finance: capital rows, oldest first, with the budget the share is measured against', () => {
  const e = { capital: {
    '2026/27': { original: 86354668, actual_ytd: 12448294, spent_pct_original: 14.4, ytd_to: 'Sep 2026' },
    '2023/24': { original: 83817650, adjusted: 104736994, actual: 44344966, spent_pct_adjusted: 42.3 },
    '2024/25': { original: 7680538000, actual: 149159040864, check: 'actual is 19,4 times the original budget' },
  } };
  const rows = capitalRows(e);
  assert.deepEqual(rows.map((r) => r.year), ['2023/24', '2024/25', '2026/27']);
  assert.deepEqual(rows[0], { year: '2023/24', budget: 104736994, budgetKind: 'adjusted', actual: 44344966, toDate: null, spentPct: 42.3, check: null });
  assert.equal(rows[1].budgetKind, 'original');
  assert.equal(rows[1].spentPct, null);
  assert.match(rows[1].check, /times/);
  assert.equal(rows[2].toDate, 'Sep 2026');
  assert.equal(rows[2].actual, 12448294);
  assert.deepEqual(capitalRows({}), []);
});

test('finance: functions largest first, the rest folded, shares of the total', () => {
  const fn = functionRows({ capital_by_function: { year: '2024/25', actual: { A: 50, B: 30, C: 15, D: 10, E: -5 } } }, 3);
  assert.equal(fn.total, 100);
  assert.deepEqual(fn.rows.map((r) => [r.name, r.amount, r.pct]), [['A', 50, 50], ['B', 30, 30], ['C', 15, 15], [null, 5, 5]]);
  assert.equal(fn.rows[3].count, 2);
  assert.equal(functionRows({}), null);
});

test('finance: grants named from the file, totals over those that pass the checks', () => {
  const e = DOC.municipalities.KZN222;
  const rows = grantRows(e, DOC.meta);
  assert.ok(rows.length >= 3);
  assert.ok(rows.every((g, i) => i === 0 || (rows[i - 1].allocation || 0) >= (g.allocation || 0)));
  assert.ok(rows.every((g) => typeof g.name === 'string' && g.name.length));
  const tot = grantTotals([
    { code: 'MIG', transferred: 100, spent: 80 },
    { code: 'WSIG', transferred: 50, spent: 50 },
    { code: 'X', transferred: 10, spent: 30, check: 'spent more than transferred' },
    { code: 'Y', allocation: 5 },
  ]);
  assert.deepEqual(tot, { count: 2, transferred: 150, spent: 130, unspentPct: (100 * 20) / 150 });
});

test('finance: switchboard numbers become tel links', () => {
  assert.equal(telHref('033 239 9200'), 'tel:+27332399200');
  assert.equal(telHref('+27 31 311 1111'), 'tel:+27313111111');
  assert.equal(telHref('033 239'), null);
  assert.equal(telHref(null), null);
});
