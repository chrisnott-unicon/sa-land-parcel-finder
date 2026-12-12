// Bheka's own index of South African place names (tools/places/build.py), searched when
// Nominatim does not answer, so place search keeps working without it.
// Pure functions only, so they can be tested without a browser.

export const PLACES_URL = 'data/places/za.json';

/** Lower case, without accents, apostrophes or punctuation: "Môreson" and "moreson" match. */
export function norm(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

/** The index as search wants it: each place with its name and context ready to compare. */
export function prepare(index) {
  const contexts = index.contexts.map((c) => ({ text: c, n: norm(c) }));
  return {
    release: index.release, credit: index.credit,
    places: index.places.map(([name, lat, lon, kind, ctx]) => ({
      name, lat, lon, kind: index.kinds[kind], rank: kind, context: contexts[ctx].text,
      n: norm(name), words: norm(name).split(' '), cn: contexts[ctx].n,
    })),
  };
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
