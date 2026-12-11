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
      // Township extension letters stay capitals: Soshanguve-AA, Soshanguve AA, Mabopane-U.
      if (i > 0 && /^([A-Z])\1$/.test(u)) return u;
      const tail = u.match(/-([A-Z])\1?$/);
      return u
        .toLowerCase()
        .replace(/(^|[-'’(])([a-zà-ÿ])/g, (m, p, c) => p + c.toUpperCase())
        .replace(/-[a-z]+$/i, (m) => (tail ? m.toUpperCase() : m));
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

// isiZulu "of": the possessive joins onto the noun that follows (ya + ipulazi → yepulazi; ye-Erf for loanwords).
const zuOf = (b) => (b.startsWith('ipulazi') ? `yepulazi${b.slice(7)}` : `ye-${b}`);

/** The words of a parcel description, per language. English and Afrikaans follow deeds-office style. */
const DEED = {
  en: {
    rem: (b) => `Remainder of ${b}`,
    por: (n, b) => `Portion ${n} of ${b}`,
    remPor: (n, b) => `Remainder of Portion ${n} of ${b}`,
    farm: (name, no) => (name ? `the Farm ${name} No. ${no}` : `Farm No. ${no}`),
    farmQ: (name, no) => `Farm ${name ? name + ' ' : ''}No. ${no}`,
    erf: 'Erf', holding: 'Holding', street: 'Street', publicPlace: ' (public place)', stateLand: 'Unalienated State land', parcel: 'Land parcel',
    sg: 'SG code', townStarts: (t) => `township starting “${t}”`,
  },
  af: {
    rem: (b) => `Restant van ${b}`,
    por: (n, b) => `Gedeelte ${n} van ${b}`,
    remPor: (n, b) => `Restant van Gedeelte ${n} van ${b}`,
    farm: (name, no) => (name ? `die plaas ${name} No. ${no}` : `Plaas No. ${no}`),
    farmQ: (name, no) => `Plaas ${name ? name + ' ' : ''}No. ${no}`,
    erf: 'Erf', holding: 'Hoewe', street: 'Straat', publicPlace: ' (openbare plek)', stateLand: 'Onvervreemde staatsgrond', parcel: 'Grondperseel',
    sg: 'LG-kode', townStarts: (t) => `dorp wat begin met “${t}”`,
  },
  zu: {
    rem: (b) => `Insalela ${zuOf(b)}`,
    por: (n, b) => `Ingxenye ${n} ${zuOf(b)}`,
    remPor: (n, b) => `Insalela yengxenye ${n} ${zuOf(b)}`,
    farm: (name, no) => (name ? `ipulazi i-${name} No. ${no}` : `ipulazi No. ${no}`),
    farmQ: (name, no) => `ipulazi ${name ? 'i-' + name + ' ' : ''}No. ${no}`,
    erf: 'Erf', holding: 'Holding', street: 'Umgwaqo', publicPlace: ' (indawo yomphakathi)', stateLand: 'Umhlaba kahulumeni ongakabiwa', parcel: 'Isiqephu somhlaba',
    sg: 'Ikhodi ye-SG', townStarts: (t) => `ilokishi eliqala ngo-“${t}”`,
  },
};
export const deedWords = (lang) => DEED[lang] || DEED.en;

/**
 * Plain-language description of a parcel, following deeds-office style:
 * "Remainder of Portion 8 of the Farm Langkloof No. 950".
 * Returns { title, kindKey, place, division, province }.
 */
export function describeParcel(a, layerId, lang = 'en') {
  const w = deedWords(lang);
  const kindKey = LAYER_KIND[layerId] || PARCEL_KIND[a.PRCL_TYPE] || 'kindParcel';
  const tag = parseTag(a.TAG_VALUE);
  const portion = Number.isFinite(a.PORTION) && a.PORTION > 0 ? a.PORTION : tag.portion;
  const remainder = tag.remainder;
  const no = a.PARCEL_NO;
  const province = provinceName(a.PROVINCE);
  const division = String(a.MAJ_REGION || '').trim();
  const town = titleCase(a.MIN_REGION);
  const prefix = (base) => {
    if (remainder && portion) return w.remPor(portion, base);
    if (remainder) return w.rem(base);
    if (portion) return w.por(portion, base);
    return base;
  };
  let title;
  let place = town;
  switch (layerId) {
    case LYR.FARM_PORTION:
    case LYR.PARENT_FARM: {
      const name = layerId === LYR.PARENT_FARM ? cleanFarmName(a.TAG_VALUE, no, division) : cleanFarmName(a.FARM_NAME, no, division);
      const farm = w.farm(name, no);
      title = layerId === LYR.PARENT_FARM ? capitalise(farm) : capitalise(prefix(farm));
      place = name;
      break;
    }
    case LYR.HOLDING:
      title = prefix(`${w.holding} ${no}${town ? ' ' + town : ''}`);
      break;
    case LYR.STREET:
      title = `${w.street} ${a.TAG_VALUE || no || ''}${town ? ', ' + town : ''}`.trim();
      break;
    case LYR.PUBLIC_PLACE:
      title = prefix(`${w.erf} ${no}${town ? ' ' + town : ''}`) + w.publicPlace;
      break;
    case LYR.STATE_LAND:
      title = `${w.stateLand}${a.TAG_VALUE && a.TAG_VALUE.trim() ? ' ' + a.TAG_VALUE.trim() : ''}`;
      break;
    default:
      title = no ? prefix(`${w.erf} ${no}${town ? ' ' + town : ''}`) : a.TAG_VALUE || w.parcel;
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

const WGS84_A = 6378137;
const WGS84_E2 = 0.00669438;
const RAD = Math.PI / 180;
const DEGREE_M = (2 * Math.PI * WGS84_A) / 360; // 111 319,49 m, a degree at the equator

/**
 * How much too large an area comes out when it is worked out in square degrees and
 * multiplied by the square of a degree at the equator: 1,154 at Hilton, 1,208 at Cape Town.
 * Many erven carry a GEOM_AREA made that way; 562 such erven sampled in Dec 2026 matched it within 0,03 %.
 */
export function degreeAreaStretch(lat) {
  const s2 = Math.sin(lat * RAD) ** 2;
  const N = WGS84_A / Math.sqrt(1 - WGS84_E2 * s2); // east-west radius of curvature
  const M = (WGS84_A * (1 - WGS84_E2)) / (1 - WGS84_E2 * s2) ** 1.5; // north-south
  return (DEGREE_M * DEGREE_M) / (N * Math.cos(lat * RAD) * RAD * (M * RAD));
}

/**
 * The CSG's area against the drawn boundary's. inDegrees: the CSG figure is the same
 * boundary's area worked out in degrees (see degreeAreaStretch), so it says nothing
 * against the boundary; otherwise mismatch is the relative difference.
 */
export function areaCheck(recorded, computed, lat) {
  const stretch = degreeAreaStretch(lat);
  if (!(recorded > 0) || !(computed > 0)) return { mismatch: 0, inDegrees: false, stretch };
  if (Math.abs(recorded / computed / stretch - 1) < 0.003) return { mismatch: 0, inDegrees: true, stretch };
  return { mismatch: areaMismatch(recorded, computed), inDegrees: false, stretch };
}
