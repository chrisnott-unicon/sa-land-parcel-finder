// Plain-text forms of what the panels show, for the quick-copy buttons. They
// are kept free of the DOM so the tests can check them.

/** Non-breaking and narrow spaces become plain spaces, so pasted text does not carry odd characters. */
export const plain = (s) => String(s ?? '').replace(/[  ]/g, ' ').replace(/[ \t]+/g, ' ').trim();

/** A number for a South African spreadsheet: decimal comma, no thousands separator. */
export const sheetNum = (v, dp = 2) => (Number.isFinite(v) ? v.toFixed(dp).replace('.', ',') : '');

/** "Label: value" lines under a heading, with the source line last. */
export function summaryText(title, pairs, source) {
  return [plain(title), ...pairs.filter(([, v]) => plain(v) && plain(v) !== '–').map(([k, v]) => `${plain(k)}: ${plain(v)}`), source ? plain(source) : null]
    .filter(Boolean).join('\n');
}

/** A header row and one value row, tab-separated, to paste into a spreadsheet register. */
export function sheetRow(pairs) {
  const cell = (s) => plain(s).replace(/\t|\n/g, ' ');
  return `${pairs.map(([k]) => cell(k)).join('\t')}\n${pairs.map(([, v]) => cell(v === '–' ? '' : v)).join('\t')}`;
}

/** Boundary vertices as Vertex, Y, X rows in the parcel's Lo zone. */
export function verticesSheet(sched, labels) {
  return [[labels.vertex, `Y (Lo${sched.lo})`, `X (Lo${sched.lo})`].join('\t'),
    ...sched.vertices.map((v) => [v.label, sheetNum(v.y), sheetNum(v.x)].join('\t'))].join('\n');
}

/** Boundary sides as Side, length and direction; the length label carries its unit. */
export function sidesSheet(sched, labels, fmtAngle) {
  return [[labels.side, labels.length, labels.direction].join('\t'),
    ...sched.sides.map((s) => [`${s.from}${s.to}`, sheetNum(s.length), plain(fmtAngle(s.direction))].join('\t'))].join('\n');
}

/** A tender number without a leading "Tender No:", "Bid number" or similar label, so it reads once after the field name. */
export function bareTenderNo(s) {
  return String(s ?? '').replace(/^\s*(?:(?:tender|bid|rfq|rfb)\s*(?:no\b\.?|number\b|nr\b\.?)|tender\b(?=\s*[:.\-]))\s*[:.\-]?\s*/i, '').trim();
}
