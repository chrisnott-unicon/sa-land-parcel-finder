// Bheka's own index of place names (tools/places/build.py), searched when Nominatim does not
// answer, so place search keeps working without it: South Africa in one file, and the other SADC
// states one file each, read only for the country in view or named in the search.
// Pure functions only, so they can be tested without a browser.

export const PLACES_URL = 'data/places/za.json';
export const SADC_PLACES = 'data/places/sadc/index.json';
export const sadcPlacesUrl = (file) => `data/places/sadc/${file}`;

// Other names people type for a country, as norm() gives them.
const ALIASES = {
  cd: ['drc', 'congo', 'democratic republic of the congo', 'rdc', 'rd congo'],
  sz: ['swaziland'],
  mz: ['mocambique'],
  tz: ['tanzania united republic of'],
};

/** Lower case, without accents, apostrophes or punctuation: "Môreson" and "moreson" match. */
export function norm(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

/** The index as search wants it: each place with its name and context ready to compare. */
export function prepare(index) {
  // A country's own file names the country once; each place's context carries it, so "Kitwe, Zambia" finds Kitwe.
  const contexts = index.contexts.map((c) => [c, index.country].filter(Boolean).join(', ')).map((c) => ({ text: c, n: norm(c) }));
  return {
    release: index.release, credit: index.credit,
    places: index.places.map(([name, lat, lon, kind, ctx]) => ({
      name, lat, lon, kind: index.kinds[kind], rank: kind, context: contexts[ctx].text,
      n: norm(name), words: norm(name).split(' '), cn: contexts[ctx].n,
    })),
  };
}

/** Prepared indexes joined into one; a place listed in two of them (a town file and its country's) is kept once. */
export function combine(list) {
  const seen = new Set();
  const places = [];
  for (const ix of list) for (const p of ix.places) {
    const key = `${p.name}|${p.lat}|${p.lon}`;
    if (seen.has(key)) continue;
    seen.add(key);
    places.push(p);
  }
  return { release: list[0]?.release, credit: list[0]?.credit, places };
}

/**
 * The SADC countries whose full lists a search needs, by file code: those named in the query
 * ("Kitwe, Zambia", "chipata zambia") and the one the map is centred on.
 */
export function countriesFor(catalogue, query, center) {
  const q = ` ${norm(query)} `;
  const out = [];
  for (const c of catalogue.countries) {
    const named = [c.name, ...(ALIASES[c.code] || [])].some((n) => q.includes(` ${norm(n)} `));
    const [w, s, e, n] = c.bbox;
    const here = center && center.lon >= w && center.lon <= e && center.lat >= s && center.lat <= n;
    if (named || here) out.push(c.code);
  }
  return out;
}

/**
 * Places matching a query, best first: the whole name, then the start of the name, then the
 * start of a word in it; words after a comma, or that the name does not hold, must be in the
 * district or province ("Hilton, KwaZulu-Natal"). Ties go to cities before towns before suburbs.
 */
export function searchPlaces(prepared, query, limit = 6) {
  const [head, ...rest] = String(query).split(',');
  const q = norm(head);
  if (!q) return [];
  const where = norm(rest.join(' ')).split(' ').filter(Boolean);
  const qWords = q.split(' ');
  const hits = [];
  for (const p of prepared.places) {
    if (where.length && !where.every((w) => p.cn.split(' ').some((x) => x.startsWith(w)))) continue;
    let score = 0;
    if (p.n === q) score = 100;
    else if (p.n.startsWith(q)) score = 80;
    else if (p.words.some((w) => w.startsWith(q))) score = 60;
    else if (qWords.length > 1) {
      // "hilton kwazulu": the name's words first, the rest in the district or province.
      const all = `${p.n} ${p.cn}`.split(' ');
      if (p.words.some((w) => w.startsWith(qWords[0])) && qWords.every((w) => all.some((x) => x.startsWith(w)))) score = 40;
    }
    if (score) hits.push({ p, score });
  }
  hits.sort((a, b) => b.score - a.score || a.p.rank - b.p.rank || a.p.name.length - b.p.name.length || a.p.name.localeCompare(b.p.name));
  return hits.slice(0, limit).map(({ p }) => ({ name: p.name, lat: p.lat, lon: p.lon, kind: p.kind, context: p.context }));
}
