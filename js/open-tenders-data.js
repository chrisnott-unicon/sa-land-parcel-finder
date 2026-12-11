// Pure helpers for the open construction tenders: dates in SAST, filtering and the CSV.

import { fmtIsoDate } from './procurement-data.js';

export const OT_DATA = {
  open: 'data/procurement/open_tenders.json',
  unplaced: 'data/procurement/open_tenders_unplaced.csv',
  excluded: 'data/procurement/open_tenders_excluded.csv',
};

const SAST_MS = 2 * 3600 * 1000;
const DAY_MS = 86400 * 1000;

/** The SAST calendar day of an instant, as days since 1970, so "closes today" follows the clock in South Africa. */
const sastDay = (ms) => Math.floor((ms + SAST_MS) / DAY_MS);

/** Whole SAST calendar days from now to the closing date: 0 closes today, 1 tomorrow. */
export function daysLeft(closingIso, now = Date.now()) {
  const ms = Date.parse(closingIso);
  return Number.isFinite(ms) ? sastDay(ms) - sastDay(now) : null;
}

/** Closing time as shown on eTenders: the SAST date and time. */
export function fmtClosing(iso) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(iso || '');
  return m ? `${fmtIsoDate(m[1])}, ${m[2]}:${m[3]}` : fmtIsoDate(iso);
}

/**
 * The same tenders as time passes on an open page: those past their closing time drop out, and the days
 * left and urgency of the rest are worked out again. changed lists the indexes whose urgency changed.
 */
export function refreshOpen(recs, now = Date.now()) {
  const out = [];
  const changed = [];
  for (const r of recs) {
    if (r.closesAt <= now) continue;
    const days = daysLeft(r.closing, now);
    const u = urgency(days);
    if (u !== r.urgency) changed.push(r.i);
    out.push(days === r.days && u === r.urgency ? r : { ...r, days, urgency: u });
  }
  return { recs: out, dropped: recs.length - out.length, changed };
}

/** "23:30" from a SAST ISO time. */
export function closingTime(iso) {
  const m = /T(\d{2}):(\d{2})/.exec(iso || '');
  return m ? `${m[1]}:${m[2]}` : '';
}

// Closing within three days needs a bid already in hand; within a week is still workable.
export function urgency(days) {
  if (days === null || days === undefined) return 'later';
  if (days <= 3) return 'soon';
  if (days <= 7) return 'week';
  return 'later';
}

export const URGENCY = [
  { id: 'soon', color: '#c62828', key: 'otLegendSoon' },
  { id: 'week', color: '#e08a00', key: 'otLegendWeek' },
  { id: 'later', color: '#1b7f4b', key: 'otLegendLater' },
];

/** Records for the map and the list; tenders that closed since the daily build are left out. */
export function prepareOpen(fc, now = Date.now()) {
  const recs = [];
  for (const f of fc?.features || []) {
    const p = f.properties || {};
    const closesAt = Date.parse(p.closing);
    if (!Number.isFinite(closesAt) || closesAt <= now) continue;
    const [lon, lat] = f.geometry?.coordinates || [];
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const days = daysLeft(p.closing, now);
    recs.push({ ...p, i: recs.length, lat, lon, closesAt, days, urgency: urgency(days),
      hay: [p.tender_no, p.description, p.client, p.town, p.place, p.municipality, p.category].filter(Boolean).join(' ').toLowerCase() });
  }
  return recs;
}

export const emptyOpenFilter = () => ({ q: '', province: '', within: '', grade: '' });

/**
 * Tenders that match: text in the number, description, client or place; province; closing within
 * n days; and a CIDB grade the bidder holds (grade g passes tenders asking for g or lower, or none).
 */
export function filterOpen(recs, f) {
  const words = (f.q || '').toLowerCase().split(/\s+/).filter(Boolean);
  const within = f.within === '' ? null : Number(f.within);
  const grade = f.grade === '' ? null : Number(f.grade);
  return recs.filter((r) => (!words.length || words.every((w) => r.hay.includes(w)))
    && (!f.province || r.province === f.province)
    && (within === null || (r.days !== null && r.days <= within))
    && (grade === null || !r.cidb_grade || r.cidb_grade <= grade));
}

export const openOrder = (a, b) => a.closesAt - b.closesAt || String(a.tender_no).localeCompare(String(b.tender_no));

const cell = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function openToCSV(recs) {
  const cols = ['tender_no', 'description', 'category', 'client', 'province', 'town', 'place', 'municipality', 'published', 'closing',
    'briefing_date', 'briefing_compulsory', 'briefing_venue', 'cidb_grade', 'etenders_url', 'location_precision', 'latitude', 'longitude'];
  const rows = recs.map((r) => [r.tender_no, r.description, r.category, r.client, r.province, r.town, r.place || '', r.municipality, r.published, r.closing,
    r.briefing?.date || '', r.briefing ? (r.briefing.compulsory ? 'yes' : 'no') : '', r.briefing?.venue || '', r.cidb_grade || '',
    r.etenders_url, r.location_precision, r.lat, r.lon]);
  return [cols, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
