// Geodesy for South African cadastral work: the Lo (Gauss Conform) system,
// UTM, distances, areas and number formatting. Pure functions, no DOM.
//
// Hartebeesthoek94 uses the WGS84 ellipsoid and differs from WGS84 by well
// under a metre, so WGS84 coordinates are treated as Hartebeesthoek94.

const A_AXIS = 6378137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const E = Math.sqrt(E2);
const N = F / (2 - F);
const N2 = N * N, N3 = N2 * N, N4 = N3 * N, N5 = N4 * N, N6 = N5 * N;
const RECT_A = (A_AXIS / (1 + N)) * (1 + N2 / 4 + N4 / 64 + N6 / 256);

// Krüger series to sixth order (Karney 2011), sub-millimetre within a zone.
const ALPHA = [
  N / 2 - (2 * N2) / 3 + (5 * N3) / 16 + (41 * N4) / 180 - (127 * N5) / 288 + (7891 * N6) / 37800,
  (13 * N2) / 48 - (3 * N3) / 5 + (557 * N4) / 1440 + (281 * N5) / 630 - (1983433 * N6) / 1935360,
  (61 * N3) / 240 - (103 * N4) / 140 + (15061 * N5) / 26880 + (167603 * N6) / 181440,
  (49561 * N4) / 161280 - (179 * N5) / 168 + (6601661 * N6) / 7257600,
  (34729 * N5) / 80640 - (3418889 * N6) / 1995840,
  (212378941 * N6) / 319334400,
];
const BETA = [
  N / 2 - (2 * N2) / 3 + (37 * N3) / 96 - N4 / 360 - (81 * N5) / 512 + (96199 * N6) / 604800,
  N2 / 48 + N3 / 15 - (437 * N4) / 1440 + (46 * N5) / 105 - (1118711 * N6) / 3870720,
  (17 * N3) / 480 - (37 * N4) / 840 - (209 * N5) / 4480 + (5569 * N6) / 90720,
  (4397 * N4) / 161280 - (11 * N5) / 504 - (830251 * N6) / 7257600,
  (4583 * N5) / 161280 - (108847 * N6) / 3991680,
  (20648693 * N6) / 638668800,
];

const RAD = Math.PI / 180;

/** Transverse Mercator forward: returns easting/northing from the central meridian and equator. */
export function tmForward(lat, lon, cm, k0 = 1) {
  const phi = lat * RAD;
  const lam = (lon - cm) * RAD;
  const tau = Math.tan(phi);
  const sigma = Math.sinh(E * Math.atanh((E * tau) / Math.sqrt(1 + tau * tau)));
  const tauP = tau * Math.sqrt(1 + sigma * sigma) - sigma * Math.sqrt(1 + tau * tau);
  const xiP = Math.atan2(tauP, Math.cos(lam));
  const etaP = Math.asinh(Math.sin(lam) / Math.sqrt(tauP * tauP + Math.cos(lam) ** 2));
  let xi = xiP, eta = etaP;
  for (let j = 1; j <= 6; j++) {
    xi += ALPHA[j - 1] * Math.sin(2 * j * xiP) * Math.cosh(2 * j * etaP);
    eta += ALPHA[j - 1] * Math.cos(2 * j * xiP) * Math.sinh(2 * j * etaP);
  }
  return { e: k0 * RECT_A * eta, n: k0 * RECT_A * xi };
}

/** Transverse Mercator inverse. */
export function tmInverse(e, n, cm, k0 = 1) {
  const xi = n / (k0 * RECT_A);
  const eta = e / (k0 * RECT_A);
  let xiP = xi, etaP = eta;
  for (let j = 1; j <= 6; j++) {
    xiP -= BETA[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    etaP -= BETA[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }
  const sinhEtaP = Math.sinh(etaP);
  const sinXiP = Math.sin(xiP), cosXiP = Math.cos(xiP);
  const tauP = sinXiP / Math.sqrt(sinhEtaP * sinhEtaP + cosXiP * cosXiP);
  let tau = tauP;
  for (let i = 0; i < 20; i++) {
    const sigma = Math.sinh(E * Math.atanh((E * tau) / Math.sqrt(1 + tau * tau)));
    const tauI = tau * Math.sqrt(1 + sigma * sigma) - sigma * Math.sqrt(1 + tau * tau);
    const d = ((tauP - tauI) / Math.sqrt(1 + tauI * tauI)) * ((1 + (1 - E2) * tau * tau) / ((1 - E2) * Math.sqrt(1 + tau * tau)));
    tau += d;
    if (Math.abs(d) < 1e-14) break;
  }
  return { lat: Math.atan(tau) / RAD, lon: cm + Math.atan2(sinhEtaP, cosXiP) / RAD };
}

/** The Lo zone (odd central meridian, 17..33) normally used at a longitude. */
export function loZone(lon) {
  const cm = 2 * Math.round((lon - 1) / 2) + 1;
  return Math.min(33, Math.max(17, cm));
}

/**
 * South African Lo coordinates (Gauss Conform, Hartebeesthoek94):
 * Y is positive west of the central meridian, X positive south of the equator.
 */
export function toLo(lat, lon, cm = loZone(lon)) {
  const { e, n } = tmForward(lat, lon, cm, 1);
  return { y: -e, x: -n, lo: cm };
}

export function fromLo(y, x, cm) {
  return tmInverse(-y, -x, cm, 1);
}

export function toUtm(lat, lon) {
  const zone = Math.floor((lon + 180) / 6) + 1;
  const cm = zone * 6 - 183;
  const { e, n } = tmForward(lat, lon, cm, 0.9996);
  return { zone, hemi: lat < 0 ? 'S' : 'N', e: 500000 + e, n: lat < 0 ? n + 10000000 : n };
}

/** UTM to latitude and longitude. South applies the southern hemisphere's false northing of 10 000 000 m. */
export function fromUtm(zone, south, e, n) {
  return tmInverse(e - 500000, south ? n - 10000000 : n, zone * 6 - 183, 0.9996);
}

/** Point scale factor of the Lo projection, used to turn grid lengths into ellipsoid lengths. */
export function loScale(lat, lon, cm) {
  const d = 0.0001;
  const p = tmForward(lat, lon, cm), q = tmForward(lat, lon + d, cm);
  const grid = Math.hypot(q.e - p.e, q.n - p.n);
  return grid / geodesicDistance(lat, lon, lat, lon + d);
}

/** Vincenty inverse on WGS84; falls back to a spherical result for near-antipodal points. */
export function geodesicDistance(lat1, lon1, lat2, lon2) {
  if (lat1 === lat2 && lon1 === lon2) return 0;
  const b = A_AXIS * (1 - F);
  const L = (lon2 - lon1) * RAD;
  const U1 = Math.atan((1 - F) * Math.tan(lat1 * RAD));
  const U2 = Math.atan((1 - F) * Math.tan(lat2 * RAD));
  const sinU1 = Math.sin(U1), cosU1 = Math.cos(U1), sinU2 = Math.sin(U2), cosU2 = Math.cos(U2);
  let lam = L, lamP, iter = 0;
  let sinSig, cosSig, sig, cosSqAlpha, cos2SigM;
  do {
    const sinLam = Math.sin(lam), cosLam = Math.cos(lam);
    sinSig = Math.sqrt((cosU2 * sinLam) ** 2 + (cosU1 * sinU2 - sinU1 * cosU2 * cosLam) ** 2);
    if (sinSig === 0) return 0;
    cosSig = sinU1 * sinU2 + cosU1 * cosU2 * cosLam;
    sig = Math.atan2(sinSig, cosSig);
    const sinAlpha = (cosU1 * cosU2 * sinLam) / sinSig;
    cosSqAlpha = 1 - sinAlpha * sinAlpha;
    cos2SigM = cosSqAlpha !== 0 ? cosSig - (2 * sinU1 * sinU2) / cosSqAlpha : 0;
    const C = (F / 16) * cosSqAlpha * (4 + F * (4 - 3 * cosSqAlpha));
    lamP = lam;
    lam = L + (1 - C) * F * sinAlpha * (sig + C * sinSig * (cos2SigM + C * cosSig * (-1 + 2 * cos2SigM * cos2SigM)));
  } while (Math.abs(lam - lamP) > 1e-12 && ++iter < 200);
  if (iter >= 200) return haversine(lat1, lon1, lat2, lon2);
  const uSq = (cosSqAlpha * (A_AXIS * A_AXIS - b * b)) / (b * b);
  const A = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
  const B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
  const dSig = B * sinSig * (cos2SigM + (B / 4) * (cosSig * (-1 + 2 * cos2SigM * cos2SigM) - (B / 6) * cos2SigM * (-3 + 4 * sinSig * sinSig) * (-3 + 4 * cos2SigM * cos2SigM)));
  return b * A * (sig - dSig);
}

function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371008.8;
  const dLat = (lat2 - lat1) * RAD, dLon = (lon2 - lon1) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Length of a path of [lon, lat] points in metres. */
export function pathLength(coords) {
  let s = 0;
  for (let i = 1; i < coords.length; i++) s += geodesicDistance(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
  return s;
}

function ringGridArea(pts) {
  let s = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += pts[j].e * pts[i].n - pts[i].e * pts[j].n;
  return s / 2;
}

/**
 * Area in square metres of polygon rings of [lon, lat], with holes (rings
 * wound opposite to the largest ring) subtracted. Rings are projected to the
 * Lo zone of the first vertex. grid: true returns the plane Lo area, which is
 * how the CSG's GEOM_AREA and SG diagram areas are computed; otherwise the
 * scale factor is removed to give the ellipsoid area.
 */
export function polygonArea(rings, { grid = false } = {}) {
  if (!rings || !rings.length || !rings[0].length) return 0;
  const [lon0, lat0] = rings[0][0];
  const cm = loZone(lon0);
  const k = grid ? 1 : loScale(lat0, lon0, cm);
  const signed = rings.map((r) => ringGridArea(r.map(([lon, lat]) => tmForward(lat, lon, cm))));
  const outer = signed.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);
  let total = 0;
  for (const a of signed) total += Math.sign(a) === Math.sign(outer) ? Math.abs(a) : -Math.abs(a);
  return Math.abs(total) / (k * k);
}

/** Bearing from north, clockwise, in degrees, of the grid line between two Lo points. */
export function gridBearing(p, q) {
  // Lo axes point west (Y) and south (X); easting = -Y, northing = -X.
  const b = Math.atan2(-(q.y - p.y), -(q.x - p.x)) / RAD;
  return (b + 360) % 360;
}

/** SG-diagram style direction: clockwise from grid south (the +X axis), tan(d) = dY/dX. */
export function loDirection(p, q) {
  const d = Math.atan2(q.y - p.y, q.x - p.x) / RAD;
  return (d + 360) % 360;
}

/**
 * Boundary schedule for a ring of [lon, lat]: lettered vertices with Lo
 * coordinates and the sides between them. Side lengths are Lo grid lengths,
 * as on SG diagrams; groundLength removes the projection scale factor.
 */
export function boundarySchedule(ring, cm = loZone(ring[0][0])) {
  const pts = ring.slice();
  if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
  const vertices = pts.map(([lon, lat], i) => ({ label: vertexLabel(i), lat, lon, ...toLo(lat, lon, cm) }));
  const sides = vertices.map((v, i) => {
    const w = vertices[(i + 1) % vertices.length];
    const k = loScale((v.lat + w.lat) / 2, (v.lon + w.lon) / 2, cm);
    const grid = Math.hypot(w.y - v.y, w.x - v.x);
    return { from: v.label, to: w.label, length: grid, groundLength: grid / k, direction: loDirection(v, w), bearing: gridBearing(v, w) };
  });
  return { lo: cm, vertices, sides };
}

/** A, B, ... Z, A1, B1 ... as used on SG diagrams. */
export function vertexLabel(i) {
  const letter = String.fromCharCode(65 + (i % 26));
  const round = Math.floor(i / 26);
  return round ? `${letter}${round}` : letter;
}

export function centroidOfRing(ring) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    a += f;
    cx += (ring[j][0] + ring[i][0]) * f;
    cy += (ring[j][1] + ring[i][1]) * f;
  }
  if (Math.abs(a) < 1e-18) return ring[0];
  return [cx / (3 * a), cy / (3 * a)];
}

// ---------- formatting (South African conventions: space groups, decimal comma)

const NBSP = ' ';

export function fmtNum(x, dp = 0) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '–';
  const neg = x < 0;
  const fixed = Math.abs(x).toFixed(dp);
  const [int, frac] = fixed.split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  return (neg ? '−' : '') + grouped + (frac ? ',' + frac : '');
}

export function fmtArea(m2) {
  if (!Number.isFinite(m2)) return '–';
  if (m2 >= 10000) return `${fmtNum(m2 / 10000, 4)}${NBSP}ha (${fmtNum(m2, 0)}${NBSP}m²)`;
  return `${fmtNum(m2, 2)}${NBSP}m²`;
}

/** Lengths are always in metres to the centimetre, as on SG diagrams, so sides and perimeters compare at a glance. */
export function fmtLength(m) {
  if (!Number.isFinite(m)) return '–';
  return `${fmtNum(m, 2)}${NBSP}m`;
}

/** 29°33′17,82″S style. */
export function fmtDms(value, posHemi, negHemi, secDp = 2) {
  const hemi = value < 0 ? negHemi : posHemi;
  let v = Math.abs(value);
  let d = Math.floor(v);
  let m = Math.floor((v - d) * 60);
  let s = ((v - d) * 60 - m) * 60;
  if (Number(s.toFixed(secDp)) >= 60) { s = 0; m += 1; }
  if (m >= 60) { m = 0; d += 1; }
  return `${d}°${String(m).padStart(2, '0')}′${fmtNum(s, secDp).padStart(secDp ? secDp + 3 : 2, '0')}″${hemi}`;
}

/** Angle as 245°10′20″. */
export function fmtAngle(deg) {
  let total = Math.round(deg * 3600);
  total = ((total % 1296000) + 1296000) % 1296000;
  const d = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${d}°${String(m).padStart(2, '0')}′${String(s).padStart(2, '0')}″`;
}

/** Parse "29 33 35.7S", "29°33'35.7\"S", "-29.5543" into decimal degrees. */
export function parseAngle(text) {
  const t = String(text).trim().toUpperCase().replace(/,/g, '.');
  const hemi = (t.match(/[NSEW]/) || [''])[0];
  const nums = t.match(/-?\d+(?:\.\d+)?/g);
  if (!nums || nums.length > 3) return NaN;
  const [d, m = '0', s = '0'] = nums;
  const deg = Math.abs(parseFloat(d)) + parseFloat(m) / 60 + parseFloat(s) / 3600;
  if (parseFloat(m) >= 60 || parseFloat(s) >= 60) return NaN;
  const neg = d.startsWith('-') || hemi === 'S' || hemi === 'W';
  return neg ? -deg : deg;
}
