// Turns raw CSG parcel attributes into plain-language descriptions.
// Pure functions, no DOM.

import { LYR } from './config.js';

export const PROVINCES = [
  'Eastern Cape', 'Free State', 'Gauteng', 'KwaZulu-Natal', 'Limpopo',
  'Mpumalanga', 'North West', 'Northern Cape', 'Western Cape',
];

const squash = (s) => String(s || '').toUpperCase().replace(/[^A-Z]/g, '');

/** The CSG truncates PROVINCE in some layers ("KWAZULU", "NORTHER"). */
export function provinceName(raw) {
  const key = squash(raw);
  if (!key) return '';
  const hits = PROVINCES.filter((p) => squash(p).startsWith(key));
  return hits.length === 1 ? hits[0] : titleCase(raw);
}

const SMALL = new Set(['AND', 'OF', 'THE', 'EN', 'VAN', 'DER', 'DE', 'DEN', 'TE', 'OP', 'IN']);
const ROMAN = /^(?=[IVXLC]+$)M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;

export function titleCase(raw) {
  const s = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!s) return '';
  if (squash(s) === 'KWAZULUNATAL') return 'KwaZulu-Natal';
  return s
    .split(' ')
    .map((w, i) => {
      const u = w.toUpperCase();
      if (i > 0 && SMALL.has(u)) return u.toLowerCase();
      if (i > 0 && /^[IVX]{1,4}$/.test(u) && ROMAN.test(u)) return u;
      if (/^\d/.test(w)) return u;
      return u
        .toLowerCase()
        .replace(/(^|[-'’(])([a-zà-ÿ])/g, (m, p, c) => p + c.toUpperCase());
    })
    .join(' ');
}

export const PARCEL_KIND = {
  E: 'kindErf',
  FP: 'kindFarmPortion',
  F: 'kindFarm',
  H: 'kindHolding',
  AH: 'kindHolding',
  PK: 'kindPublicPlace',
  STR: 'kindStreet',
};

export const LAYER_KIND = {
  [LYR.ERVEN]: 'kindErf',
  [LYR.FARM_PORTION]: 'kindFarmPortion',
  [LYR.PARENT_FARM]: 'kindFarm',
  [LYR.HOLDING]: 'kindHolding',
  [LYR.PUBLIC_PLACE]: 'kindPublicPlace',
  [LYR.STREET]: 'kindStreet',
  [LYR.STATE_LAND]: 'kindStateLand',
};

/**
 * Legal status codes. "R" is confirmed by the service's own "Registered - R"
 * layers. For everything else the layer descriptions only say the parcel is
 * surveyed and SG-approved but not necessarily registered.
 */
export function legalStatusKey(code) {
  if (code === 'R') return 'statusRegistered';
  if (code === 'S') return 'statusSurveyed';
  return null;
}

/** Strip the trailing number and registration division the CSG appends to farm names. */
export function cleanFarmName(raw, parcelNo, division) {
  let s = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!s) return '';
  const div = String(division || '').trim();
  if (div && s.toUpperCase().endsWith(' ' + div.toUpperCase())) s = s.slice(0, -div.length).trim();
  if (parcelNo !== undefined && parcelNo !== null) {
    const re = new RegExp(`\\s*(?:NO\\.?|NR\\.?)?\\s*${parcelNo}$`, 'i');
    s = s.replace(re, '').trim();
  }
  if (/^FARM$/i.test(s)) return '';
  return titleCase(s);
}

/** Parse "RE/8/950", "2/878", "648" into remainder flag and portion number. */
export function parseTag(tag) {
  const t = String(tag || '').trim().toUpperCase();
  const remainder = t.startsWith('RE/') || t.startsWith('REM/');
  const parts = t.replace(/^REM?\//, '').split('/').filter(Boolean);
  const portion = parts.length >= 2 ? parseInt(parts[0], 10) : 0;
  return { remainder, portion: Number.isFinite(portion) ? portion : 0 };
}

/** Is the MAJ_REGION a two-letter registration division (FT, JR) rather than a district name? */
const isDivisionCode = (s) => /^[A-Z]{2}$/.test(String(s || '').trim());

/**
 * Plain-language description of a parcel, following deeds-office style:
 * "Remainder of Portion 8 of the Farm Langkloof No. 950".
 * Returns { title, kindKey, place, division, province }.
 */
export function describeParcel(a, layerId) {
  const kindKey = LAYER_KIND[layerId] || PARCEL_KIND[a.PRCL_TYPE] || 'kindParcel';
  const tag = parseTag(a.TAG_VALUE);
  const portion = Number.isFinite(a.PORTION) && a.PORTION > 0 ? a.PORTION : tag.portion;
  const remainder = tag.remainder;
  const no = a.PARCEL_NO;
  const province = provinceName(a.PROVINCE);
  const division = String(a.MAJ_REGION || '').trim();
  const town = titleCase(a.MIN_REGION);
  const prefix = (base) => {
    if (remainder && portion) return `Remainder of Portion ${portion} of ${base}`;
    if (remainder) return `Remainder of ${base}`;
    if (portion) return `Portion ${portion} of ${base}`;
    return base;
  };
  let title;
  let place = town;
  switch (layerId) {
    case LYR.FARM_PORTION:
    case LYR.PARENT_FARM: {
      const name = layerId === LYR.PARENT_FARM ? cleanFarmName(a.TAG_VALUE, no, division) : cleanFarmName(a.FARM_NAME, no, division);
      const farm = name ? `the Farm ${name} No. ${no}` : `Farm No. ${no}`;
      title = layerId === LYR.PARENT_FARM ? capitalise(farm) : capitalise(prefix(farm));
      place = name;
      break;
    }
    case LYR.HOLDING:
      title = prefix(`Holding ${no}${town ? ' ' + town : ''}`);
      break;
    case LYR.STREET:
      title = `Street ${a.TAG_VALUE || no || ''}${town ? ', ' + town : ''}`.trim();
      break;
    case LYR.PUBLIC_PLACE:
      title = prefix(`Erf ${no}${town ? ' ' + town : ''}`) + ' (public place)';
      break;
    case LYR.STATE_LAND:
      title = `Unalienated State land${a.TAG_VALUE && a.TAG_VALUE.trim() ? ' ' + a.TAG_VALUE.trim() : ''}`;
      break;
    default:
      title = no ? prefix(`Erf ${no}${town ? ' ' + town : ''}`) : a.TAG_VALUE || 'Land parcel';
  }
  return {
    title,
    kindKey,
    place,
    division,
    divisionIsCode: isDivisionCode(division),
    province,
    scheme: a.SS_NAME && String(a.SS_NAME).trim() ? { name: titleCase(a.SS_NAME), number: a.SS_NO, sr: a.SR_NO, dsg: a.DSG_NO } : null,
  };
}

const capitalise = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Split a 21-digit SG code into its parts. Returns null if it is not one. */
export function splitSgCode(code) {
  const c = String(code || '').trim().toUpperCase();
  if (!/^[A-Z][0-9A-Z]{7}\d{13}$/.test(c)) return null;
  return {
    office: c[0],
    division: c.slice(1, 4),
    township: c.slice(4, 8),
    parcel: parseInt(c.slice(8, 16), 10),
    portion: parseInt(c.slice(16, 21), 10),
  };
}

/** 24 Nov 2026. CSG dates are stored as UTC midnight. */
export function fmtDate(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '–';
  const d = new Date(ms);
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d.getUTCDate()} ${M[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** Relative difference between the recorded area and the area of the drawn boundary. */
export function areaMismatch(recorded, computed) {
  if (!(recorded > 0) || !(computed > 0)) return 0;
  return (computed - recorded) / recorded;
}
