import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bareTenderNo, plain, sheetNum, summaryText, sheetRow, verticesSheet, sidesSheet } from '../js/copy-text.js';

test('copy: plain spaces and spreadsheet numbers', () => {
  assert.equal(plain('1 234,5 m²  '), '1 234,5 m²');
  assert.equal(sheetNum(75975.234), '75975,23');
  assert.equal(sheetNum(-12345.6), '-12345,60');
  assert.equal(sheetNum(NaN), '');
});

test('copy: summary skips empty and dash values and ends with the source', () => {
  const s = summaryText('Erf 648 Hilton', [['SG code', 'N0FT01400000064800000'], ['Scheme', '–'], ['Area', '1 234 m²'], ['Note', '']], 'Source: CSG');
  assert.equal(s, 'Erf 648 Hilton\nSG code: N0FT01400000064800000\nArea: 1 234 m²\nSource: CSG');
});

test('copy: spreadsheet row has one header and one value line with matching columns', () => {
  const r = sheetRow([['Description', 'Erf 648 Hilton'], ['Area', '1 234 m²'], ['Scheme', '–'], ['Note', 'a\tb']]);
  const [head, vals] = r.split('\n');
  assert.equal(head, 'Description\tArea\tScheme\tNote');
  assert.equal(vals, 'Erf 648 Hilton\t1 234 m²\t\ta b');
  assert.equal(head.split('\t').length, vals.split('\t').length);
});

test('copy: boundary vertices and sides as tab-separated rows', () => {
  const sched = { lo: 31, vertices: [{ label: 'A', y: 61536.904, x: 3269652.311 }, { label: 'B', y: 61600, x: 3269700.5 }], sides: [{ from: 'A', to: 'B', length: 80.5049, direction: 52.9 }] };
  assert.equal(verticesSheet(sched, { vertex: 'Vertex' }), 'Vertex\tY (Lo31)\tX (Lo31)\nA\t61536,90\t3269652,31\nB\t61600,00\t3269700,50');
  assert.equal(sidesSheet(sched, { side: 'Side', length: 'Length (m)', direction: 'Direction' }, (d) => `${d}°`), 'Side\tLength (m)\tDirection\nAB\t80,50\t52.9°');
});

test('copy: tender numbers lose a leading label but keep their own prefix', () => {
  assert.equal(bareTenderNo('TENDER NO 054/2024/PMID/MCWAP2/RFB'), '054/2024/PMID/MCWAP2/RFB');
  assert.equal(bareTenderNo('Tender No. SC2431/2023'), 'SC2431/2023');
  assert.equal(bareTenderNo('TENDER: T08 - 2023 / 2024'), 'T08 - 2023 / 2024');
  assert.equal(bareTenderNo('Bid Number : SAWS-362/23'), 'SAWS-362/23');
  assert.equal(bareTenderNo('RFQ NUMBER: WCR 15/2024'), 'WCR 15/2024');
  assert.equal(bareTenderNo('RFB 2804/2023'), 'RFB 2804/2023');
  assert.equal(bareTenderNo('BID 8/2/2/403'), 'BID 8/2/2/403');
  assert.equal(bareTenderNo('TENDERS/2024/01'), 'TENDERS/2024/01');
  assert.equal(bareTenderNo(null), '');
});
