// Understands what people type into the search box and turns it into
// CSG queries. Pure functions, no DOM or network.

import { parseAngle, fromLo } from './geo.js';
import { LYR } from './config.js';
import { deedWords } from './parcel.js';

const ERF_WORDS = new Set(['ERF', 'ERVEN', 'STAND', 'STANDPLAAS', 'PLOT']);
const FARM_WORDS = new Set(['FARM', 'PLAAS', 'FARMS']);
const HOLDING_WORDS = new Set(['HOLDING', 'HOLDINGS', 'AH', 'A.H.', 'SMALLHOLDING', 'LANDBOUHOEWE', 'HOEWE']);
const PORTION_WORDS = new Set(['PORTION', 'PTN', 'PTN.', 'PT', 'GEDEELTE', 'GED', 'GED.']);
const REMAINDER_WORDS = new Set(['RE', 'REM', 'REM.', 'REMAINDER', 'RESTANT']);
const STOP_WORDS = new Set(['OF', 'THE', 'VAN', 'DIE', 'NO', 'NO.', 'NR', 'NR.', 'NUMBER', 'IN', 'AT', 'REGISTRATION', 'DIVISION']);
const NOT_DIVISIONS = new Set(['OF', 'NO', 'NR', 'RE', 'AH', 'PT', 'IN', 'AT', 'ST', 'DE', 'LE', 'LA', 'EN', 'TE', 'OP']);

/** Make a value safe inside a single-quoted SQL literal for the ArcGIS where clause. */
export function sqlText(s) {
  return String(s).toUpperCase().replace(/[^A-Z0-9 '\-.&()/]/g, '').replace(/'/g, "''").trim();
}

const SG_RE = /^[A-Z][0-9A-Z]{7}\d{13}$/;

export function normaliseSgCode(text) {
  const c = String(text).toUpperCase().replace(/[\s-]/g, '');
  if (SG_RE.test(c)) return c;
  // 26-character parcel key: 4-character prefix + SG code + check character.
  if (c.length === 26 && SG_RE.test(c.slice(4, 25))) return c.slice(4, 25);
  return null;
}

const inSaLat = (v) => v <= -21.5 && v >= -35.5;
const inSaLon = (v) => v >= 15.5 && v <= 33.5;

// A number as South Africans write it: 61536.9, 61536,9, 61 536,9 or 3 260 657,31, with
// a space or no-break space between thousands and a hyphen or minus sign.
const NUM = String.raw`[-\u2212]?\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d+)?|[-\u2212]?\d+(?:[.,]\d+)?`;
const LABELLED = new RegExp(String.raw`\b([YX])\s*[:=]?\s*(${NUM})`, 'g');
const toNumber = (s) => parseFloat(s.replace(/[ \u00a0\u202f]/g, '').replace('\u2212', '-').replace(',', '.'));
const isLo = (Y, X) => Number.isFinite(Y) && Number.isFinite(X) && Math.abs(Y) < 400000 && X > 2300000 && X < 4000000;

function parseCoordinates(raw, loZoneHint) {
  const t = raw.trim().toUpperCase();

  // Lo coordinates: "Lo31 Y 61536.9 X 3269652.31", "LO31 61536.9 3269652.31", or the site's
  // own "Y 75 975,23 · X 3 265 120,57", which carries no zone: the map's zone is used then.
  const lo = t.match(/\bLO\s*(1[5-9]|2\d|3[13])\b/);
  const rest = lo ? t.replace(lo[0], ' ') : t;
  const labels = {};
  for (const m of rest.matchAll(LABELLED)) labels[m[1]] ??= toNumber(m[2]);
  let Y = labels.Y;
  let X = labels.X;
  if (lo && !isLo(Y, X)) {
    const nums = [...rest.matchAll(new RegExp(NUM, 'g'))].map((m) => toNumber(m[0]));
    if (nums.length === 2) [Y, X] = nums;
  }
  if (lo || isLo(Y, X)) {
    const cm = lo ? parseInt(lo[1], 10) : loZoneHint;
    if (!isLo(Y, X) || (cm && cm % 2 !== 1)) return null;
    if (!cm) return { kind: 'hint', key: 'hintLoZone' };
    const p = fromLo(Y, X, cm);
    return { kind: 'point', lat: p.lat, lon: p.lon, source: 'lo', lo: { y: Y, x: X, cm }, zoneAssumed: !lo };
  }

  // Degrees, minutes, seconds with hemisphere letters.
  if (/[°'"′″]|\d\s*[NS]\b|\b[NS]\s*\d/.test(t) && /[EW]/.test(t)) {
    const m = t.match(/^(.*?[NS])\s*[,;]?\s*(.*?[EW])$/) || t.match(/^([NS].*?)\s*[,;]?\s*([EW].*)$/);
    if (m) {
      const lat = parseAngle(m[1]);
      const lon = parseAngle(m[2]);
      if (inSaLat(lat) && inSaLon(lon)) return { kind: 'point', lat, lon, source: 'dms' };
    }
  }

  // Decimal degrees: "-29.555, 30.305", "30.305 -29.555", "-29,555; 30,305"
  const dec = t.match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,; ]\s*(-?\d{1,2}(?:\.\d+)?)$/) ||
    t.match(/^(-?\d{1,2},\d+)\s*[; ]\s*(-?\d{1,2},\d+)$/);
  if (dec) {
    let a = parseFloat(dec[1].replace(',', '.'));
    let b = parseFloat(dec[2].replace(',', '.'));
    if (!dec[1].includes('.') && !dec[1].includes(',') && !dec[2].includes('.') && !dec[2].includes(',')) return null;
    // South Africa is entirely south of the equator, so a positive latitude typed
    // without a hemisphere is taken as south.
    const asLat = (v) => (v > 0 ? -v : v);
    if (inSaLat(asLat(a)) && inSaLon(b)) return { kind: 'point', lat: asLat(a), lon: b, source: 'decimal' };
    if (inSaLat(asLat(b)) && inSaLon(a)) return { kind: 'point', lat: asLat(b), lon: a, source: 'decimal' };
  }
  return null;
}

/**
 * Parse search text into intents, most likely first. Kinds:
 *   sg {code}, point {lat, lon}, erf {number, portion, remainder, town},
 *   farm {number, portion, remainder, division, name}, holding {...},
 *   name {text}, hint {key}
 */
export function parseQuery(raw, { loZone = null } = {}) {
  const text = String(raw || '').trim();
  if (!text) return [];

  const code = normaliseSgCode(text);
  if (code) return [{ kind: 'sg', code }];

  const point = parseCoordinates(text, loZone);
  if (point) return [point];

  const tokens = text
    .toUpperCase()
    .replace(/[,;]/g, ' ')
    .replace(/\bNO\.(?=\d)/g, 'NO. ')
    .split(/\s+/)
    .filter(Boolean);

  let type = null;
  let number = null;
  let portion = null;
  let remainder = false;
  let division = null;
  const nameParts = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const next = tokens[i + 1];
    if (ERF_WORDS.has(tok)) { type = type || 'erf'; continue; }
    if (FARM_WORDS.has(tok)) { type = 'farm'; continue; }
    if (HOLDING_WORDS.has(tok)) { type = 'holding'; continue; }
    if (REMAINDER_WORDS.has(tok) && !/\//.test(tok)) { remainder = true; continue; }
    if (PORTION_WORDS.has(tok) && next && /^\d+$/.test(next)) { portion = parseInt(next, 10); i++; continue; }
    const slash = tok.match(/^(?:(RE|REM)\/)?(?:(\d+)\/)?(\d+)$/);
    if (slash && (slash[1] || slash[2])) {
      if (slash[1]) remainder = true;
      if (slash[2]) portion = parseInt(slash[2], 10);
      number = parseInt(slash[3], 10);
      continue;
    }
    if (/^\d+$/.test(tok) && number === null) {
      number = parseInt(tok, 10);
      continue;
    }
    if (STOP_WORDS.has(tok)) continue;
    if (/^[A-Z]{2}$/.test(tok) && !NOT_DIVISIONS.has(tok) && i === tokens.length - 1 && number !== null) {
      division = tok;
      continue;
    }
    nameParts.push(tok.replace(/[^A-Z0-9'\-]/g, ''));
  }
  const name = nameParts.filter(Boolean).join(' ') || null;
  const base = { number, portion, remainder };

  if (number === null) {
    if (name && name.length >= 2) return [{ kind: 'name', text: name }];
    return [{ kind: 'hint', key: 'hintNeedMore' }];
  }
  if (type === 'erf') return name ? [{ kind: 'erf', ...base, town: name }] : [{ kind: 'hint', key: 'hintAddTownship' }];
  if (type === 'farm' || division) return [{ kind: 'farm', ...base, division, name }];
  if (type === 'holding') return [{ kind: 'holding', ...base, name }];
  if (name) return [{ kind: 'erf', ...base, town: name }, { kind: 'farm', ...base, division, name }, { kind: 'holding', ...base, name }];
  return [{ kind: 'farm', ...base, division: null, name: null }];
}

function portionClause(i) {
  const parts = [];
  if (i.portion !== null && i.portion !== undefined) parts.push(`PORTION = ${i.portion | 0}`);
  else if (i.remainder) parts.push('PORTION = 0');
  if (i.remainder) parts.push("TAG_VALUE LIKE 'RE%'");
  return parts;
}

/**
 * ArcGIS query requests ({layer, where, orderBy}) for an intent.
 * Numbers are forced to integers and text goes through sqlText.
 */
export function buildQueries(intent) {
  const n = intent.number | 0;
  switch (intent.kind) {
    case 'sg':
      return [LYR.ERVEN, LYR.HOLDING, LYR.FARM_PORTION, LYR.PUBLIC_PLACE, LYR.STREET, LYR.PARENT_FARM].map((layer) => ({
        layer,
        where: `ID = '${sqlText(intent.code)}'`,
      }));
    case 'erf': {
      const w = [`PARCEL_NO = ${n}`, `MIN_REGION LIKE '${sqlText(intent.town)}%'`, ...portionClause(intent)];
      return [{ layer: LYR.ERVEN, where: w.join(' AND '), orderBy: 'MIN_REGION,PORTION' }, { layer: LYR.PUBLIC_PLACE, where: w.join(' AND '), orderBy: 'MIN_REGION,PORTION' }];
    }
    case 'holding': {
      const w = [`PARCEL_NO = ${n}`, ...portionClause(intent)];
      if (intent.name) w.push(`MIN_REGION LIKE '${sqlText(intent.name)}%'`);
      return [{ layer: LYR.HOLDING, where: w.join(' AND '), orderBy: 'MIN_REGION,PORTION' }];
    }
    case 'farm': {
      const common = [`PARCEL_NO = ${n}`];
      if (intent.division) common.push(`MAJ_REGION = '${sqlText(intent.division)}'`);
      const out = [];
      const wantPortion = intent.portion !== null && intent.portion !== undefined;
      if (!wantPortion && !intent.remainder) {
        const w = [...common];
        if (intent.name) w.push(`TAG_VALUE LIKE '${sqlText(intent.name)}%'`);
        out.push({ layer: LYR.PARENT_FARM, where: w.join(' AND '), orderBy: 'PROVINCE,MAJ_REGION' });
      }
      const w = [...common, ...portionClause(intent)];
      if (intent.name) w.push(`FARM_NAME LIKE '${sqlText(intent.name)}%'`);
      out.push({ layer: LYR.FARM_PORTION, where: w.join(' AND '), orderBy: 'MAJ_REGION,PORTION' });
      return out;
    }
    case 'name':
      return [
        { layer: LYR.TOWNSHIP, where: `TAG_VALUE LIKE '${sqlText(intent.text)}%'`, orderBy: 'TAG_VALUE', township: true },
        { layer: LYR.PARENT_FARM, where: `TAG_VALUE LIKE '${sqlText(intent.text)}%'`, orderBy: 'TAG_VALUE' },
      ];
    default:
      return [];
  }
}

/** Short human description of an intent, shown above results. */
export function describeIntent(i, lang = 'en') {
  const w = deedWords(lang);
  const por = (b) => (i.remainder ? (i.portion ? w.remPor(i.portion, b) : w.rem(b)) : i.portion ? w.por(i.portion, b) : b);
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  switch (i.kind) {
    case 'sg': return `${w.sg} ${i.code}`;
    case 'point': return i.lo ? `Lo${i.lo.cm} Y ${i.lo.y} X ${i.lo.x}` : `${i.lat.toFixed(6)}, ${i.lon.toFixed(6)}`;
    case 'erf': return `${por(`${w.erf} ${i.number}`)}, ${w.townStarts(i.town)}`;
    case 'farm': return cap(por(w.farmQ(i.name, i.number))) + (i.division ? ' ' + i.division : '');
    case 'holding': return por(`${w.holding} ${i.number}${i.name ? ' ' + i.name : ''}`);
    case 'name': return `“${i.text}”`;
    default: return '';
  }
}
