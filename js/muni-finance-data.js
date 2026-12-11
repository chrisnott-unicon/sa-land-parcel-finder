// Pure helpers for the municipal infrastructure-finance figures from Municipal Money
// (data/procurement/muni_finance.json, built by tools/procurement/muni_finance.py).

export const FIN_DATA = 'data/procurement/muni_finance.json';

// National Treasury's norm for repairs and maintenance: 8 % of the carrying value of property,
// plant and equipment and investment property (MFMA Circular No. 71, 2014).
export const REPAIRS_NORM_PCT = 8;

const yearKey = (y) => Number(String(y).slice(0, 4));

/**
 * Capital spending by year, oldest first: the budget the spend is measured against (adjusted if
 * there is one), the actual or the actual to date, and the share spent. A flagged actual keeps its
 * flag and gets no share.
 */
export function capitalRows(entry) {
  return Object.entries(entry?.capital || {})
    .sort(([a], [b]) => yearKey(a) - yearKey(b))
    .map(([year, r]) => ({
      year,
      budget: r.adjusted ?? r.original ?? null,
      budgetKind: r.adjusted !== undefined ? 'adjusted' : r.original !== undefined ? 'original' : null,
      actual: r.actual ?? r.actual_ytd ?? null,
      toDate: r.actual_ytd !== undefined ? (r.ytd_to || '') : null,
      spentPct: r.check ? null : (r.spent_pct_adjusted ?? r.spent_pct_original ?? null),
      check: r.check || null,
    }));
}

/** Audited capital by function, largest first, with each one's share of the total; the rest folded into one row beyond `top`. */
export function functionRows(entry, top = 6) {
  const fn = entry?.capital_by_function;
  if (!fn?.actual) return null;
  const rows = Object.entries(fn.actual).map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const shown = rows.slice(0, top);
  const rest = rows.slice(top);
  if (rest.length) shown.push({ name: null, amount: rest.reduce((s, r) => s + r.amount, 0), count: rest.length });
  return { year: fn.year, total, rows: shown.map((r) => ({ ...r, pct: total > 0 ? (100 * r.amount) / total : null })) };
}

/** Conditional grants, the biggest allocation first, named from the file's own grant list. */
export function grantRows(entry, meta) {
  return Object.entries(entry?.grants || {})
    .map(([code, g]) => ({ code, name: meta?.grant_names?.[code] || code, ...g }))
    .sort((a, b) => (b.allocation || 0) - (a.allocation || 0) || a.code.localeCompare(b.code));
}

/** Totals over the grants that pass the checks, so one flagged grant does not skew the share unspent. */
export function grantTotals(rows) {
  const ok = rows.filter((g) => !g.check && Number.isFinite(g.transferred) && Number.isFinite(g.spent));
  const transferred = ok.reduce((s, g) => s + g.transferred, 0);
  const spent = ok.reduce((s, g) => s + g.spent, 0);
  return { count: ok.length, transferred, spent, unspentPct: transferred > 0 ? (100 * (transferred - spent)) / transferred : null };
}

/** A tel: link for a South African switchboard number as the cube gives it. */
export function telHref(phone) {
  const d = String(phone || '').replace(/[^\d+]/g, '');
  if (/^\+27\d{9}$/.test(d)) return `tel:${d}`;
  if (/^0\d{9}$/.test(d)) return `tel:+27${d.slice(1)}`;
  return null;
}
