// The site report on the property card: what Bheka's own layers say about a spot for the
// task chosen under "What do you want to do?", then what Bheka does not hold and where
// to get it. Fixed wording, no AI. Layers are read whether or not they are on the map.

import { h, fill, copyText } from './dom.js';
import { t } from './i18n.js';
import { fmtNum } from './geo.js';
import { fmtDate } from './parcel.js';
import { layerDate } from './refs-data.js';
import { PROC_DATA, auditClass, fmtIsoDate } from './procurement-data.js';
import { FIN_DATA, telHref } from './muni-finance-data.js';
import { PRESETS, presetById, nearSources, muniCode, fmtDistance, reportText, lineName, NEAR_KM, NEAR_ABROAD, UTILITY, TENDER_KM } from './presets.js';

const AUDIT_KEY = { clean: 'auditClean', findings: 'auditFindings', qualified: 'auditQualified', adverse: 'auditAdverse', outstanding: 'auditOutstanding' };
const TENDERS_LISTED = 3;

/** The task buttons, for the welcome panel, the Layers tab and the card. */
export function presetButtons(active, onPick) {
  return h('div', { class: 'presets', role: 'group', 'aria-label': t('presetsTitle') }, PRESETS.map((pr) => h('button', {
    type: 'button', class: 'preset', 'data-preset': pr.id, 'aria-pressed': String(active === pr.id), onclick: () => onPick(pr.id),
  }, h('span', { class: 'preset-name' }, t(`preset_${pr.id}`)), h('span', { class: 'preset-hint' }, t(`presetHint_${pr.id}`)))));
}

const today = () => fmtIsoDate(new Date().toLocaleDateString('en-CA'));
// Shown without the scheme and in lower case: some municipal sites are listed as "Www.Name.Gov.Za".
const host = (url) => String(url || '').replace(/^https?:\/\//i, '').replace(/\/$/, '').toLowerCase();

export function createSiteReport({ refs, proc, getPreset, onPick, onClose, onRegion, showFeature, showTender }) {
  const bySet = Object.fromEntries(refs.map((r) => [r.id, r]));
  let current = null;
  let run = 0;

  // Shared files, read once; a failed read is tried again next time.
  const memo = (url, pick) => {
    let p = null;
    return () => (p ??= fetch(url, { credentials: 'omit' })
      .then((r) => { if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return r.json(); })
      .then(pick)
      .catch(() => { p = null; return null; }));
  };
  const munis = memo(PROC_DATA.municipalities, (fc) => new Map(fc.features.map((f) => [f.properties.code, f.properties])));
  const finance = memo(FIN_DATA, (doc) => doc.municipalities || {});

  // What a subject's layers say is read once per subject and kept on it.
  const get = (p, key, fn) => ((p.siteData ||= {})[key] ??= fn());

  /**
   * The ward at the point, and whether it is in KwaZulu-Natal (null when neither ward set answers).
   * abroad: the country, region and district when the spot is in another SADC state.
   */
  function baseOf(p) {
    return get(p, 'base', async () => {
      const [k, s] = await Promise.all([bySet.kzn.at('wards', p.lat, p.lon), bySet.sa.at('wards', p.lat, p.lon)]);
      const kw = k?.[0]?.feature || null;
      const sw = s?.[0]?.feature || null;
      return { ward: kw || sw, inKzn: kw ? true : sw ? false : null };
    }).then(async (b) => {
      if (b.inKzn !== null) return b;
      // No ward read: fall back on the province the CSG or the SG code gives.
      const prov = p.context?.munic?.PROVINCE_NAME || p.desc?.province || '';
      if (prov) return { ...b, inKzn: /kwazulu/i.test(prov) };
      return { ...b, inKzn: null, abroad: await get(p, 'abroad', () => abroadAt(p)) };
    });
  }

  // The SADC boundaries say which country a spot without a ward is in; South Africa's own gaps
  // (a ward layer that failed, the sea) keep the South African report.
  async function abroadAt(p) {
    const [r, d] = await Promise.all([bySet.sadc.at('regions', p.lat, p.lon), bySet.sadc.at('districts', p.lat, p.lon)]);
    const inside = (hits) => hits?.find((x) => x.distance === undefined)?.feature.properties;
    const region = inside(r);
    const district = inside(d);
    const country = region?.Country || district?.Country;
    if (!country || country === 'South Africa') return null;
    return { country, region: region?.name || null, district: district?.name || null };
  }

  const failed = (label) => ({ label, value: t('repFailed') });

  async function nearRow(kind, p, base) {
    const inKzn = base.inKzn === true;
    const abroad = base.abroad ? NEAR_ABROAD[kind] : null;
    const label = t(abroad?.label || `repNear_${kind}`);
    const src = abroad ? abroad.ids.map((id) => ['sadc', id]) : base.abroad ? 'none' : nearSources(kind, inKzn, p.lat, p.lon);
    if (src === 'none') return { label, value: t(inKzn || base.abroad ? 'repUnknown' : 'repNearKznOnly') };
    const km = abroad?.km ?? NEAR_KM;
    const hits = await get(p, `near:${kind}:${abroad ? 'abroad' : inKzn}`, () => Promise.all(src.map(([set, id]) =>
      bySet[set].nearest(id, p.lat, p.lon, km, abroad?.ok).then((x) => (x ? { ...x, set } : x)))));
    if (hits.every((x) => x === undefined)) return failed(label);
    const best = hits.filter(Boolean).sort((a, b) => a.distance - b.distance)[0];
    if (!best) return { label, value: t('repNearNone', { km }) };
    const value = t('repNearValue', { name: best.feature.properties.name || t('repUnnamed'), d: fmtDistance(best.distance, fmtNum) });
    return {
      label, value,
      node: h('button', { type: 'button', class: 'link', onclick: () => showFeature(best, p) }, value),
      source: `${best.layer.name}: ${layerDate(best.layer, t, fmtDate)}`,
    };
  }

  async function municipality(p, base) {
    const m = p.context?.munic;
    const code = m?.CAT_B || muniCode(base.ward?.properties.Municipality);
    const name = m ? `${m.MUNICNAME}${m.CAT_B ? ` (${m.CAT_B})` : ''}` : base.ward?.properties['Local municipality'] || base.ward?.properties.Municipality || null;
    return { code, name };
  }

  async function muniRow(p, base) {
    const label = t('repMunic');
    const { code, name } = await municipality(p, base);
    if (!name) return { label, value: p.context?.munic === undefined ? t('loading') : t('repUnknown') };
    const c = code ? (await get(p, 'fin', finance))?.[code]?.contact : null;
    const tel = c?.phone ? telHref(c.phone) : null;
    const bits = [name, c?.phone, c?.website ? host(c.website) : null].filter(Boolean);
    return {
      label, value: bits.join(' · '),
      node: [name,
        c?.phone ? [' · ', tel ? h('a', { href: tel }, c.phone) : c.phone] : null,
        c?.website ? [' · ', h('a', { href: c.website, target: '_blank', rel: 'noopener' }, host(c.website))] : null],
    };
  }

  async function auditRow(p, base) {
    const label = t('repAudit');
    const { code } = await municipality(p, base);
    if (!code) return { label, value: p.context?.munic === undefined ? t('loading') : t('repUnknown') };
    const ms = await get(p, 'munis', munis);
    if (!ms) return failed(label);
    const x = ms.get(code);
    if (!x?.audit_outcome) return { label, value: t('repUnknown') };
    const cls = auditClass(x.audit_outcome);
    return { label, value: t('repAuditValue', { outcome: cls ? t(AUDIT_KEY[cls]) : x.audit_outcome, year: x.audit_year || '–' }) };
  }

  function servRow(p) {
    const label = t('repServ');
    if (!p.rings?.length) return { label, value: t('repTapParcel') };
    const s = p.context?.servitudes;
    if (s === undefined) return { label, value: t('loading') };
    if (s === null) return failed(label);
    return { label, value: s.length ? t('repServSome', { n: fmtNum(s.length, 0) }) : t('repServNone') };
  }

  function waterRow(p) {
    const label = t('repWater');
    if (!p.rings?.length) return { label, value: t('repTapParcel') };
    return { label, value: p.waterText ?? t('loading'), note: p.waterText ? t('waterNote') : null };
  }

  /** The nearest line within reach in any of these layers; undefined when none could be read. */
  async function nearestLine(p, key, layers) {
    const hits = await get(p, key, () => Promise.all(layers.map(([set, id]) => bySet[set].at(id, p.lat, p.lon))));
    if (hits.every((x) => x === undefined)) return undefined;
    return hits.filter(Array.isArray).flat().sort((a, b) => a.distance - b.distance)[0] || null;
  }

  async function powerRow(p, base) {
    const label = t('repPower');
    // Lines across a border count too: a site near Botswana may be closest to a Botswana line.
    const best = await nearestLine(p, 'power', [['sadc', 'mts-lines'], ['sa', 'hv-lines'], ['sadc', 'power-lines']]);
    const note = t(base.abroad ? 'repPowerGapAbroad' : 'repPowerGap');
    if (best === undefined) return { ...failed(label), note };
    const none = t(base.abroad ? 'repPowerNoneAbroad' : 'repPowerNone');
    return { label, value: best ? t('repNearValue', { name: lineName(best.feature.properties), d: fmtDistance(best.distance, fmtNum) }) : none, note };
  }

  async function roadRow(p, base) {
    const label = t('repRoad');
    const inKzn = base.inKzn === true;
    const [key, layers] = base.abroad ? ['road:abroad', [['sadc', 'main-roads']]]
      : inKzn ? ['road:true', [['kzn', 'roads']]] : ['road:false', [['sa', 'main-roads'], ['sa', 'tertiary-roads']]];
    const best = await nearestLine(p, key, layers);
    if (best === undefined) return failed(label);
    if (!best) return { label, value: t(base.abroad ? 'repRoadNoneAbroad' : 'repRoadNone') };
    const pr = best.feature.properties;
    const name = pr['Main surface'] ? `${pr.name} (${pr['Main surface']})` : pr.name;
    return { label, value: t('repNearValue', { name, d: fmtDistance(best.distance, fmtNum) }) };
  }

  async function landRow(p, base) {
    const label = t('repLandReform');
    if (base.inKzn !== true) return { label, value: t('repLandReformKznOnly') };
    const hits = await get(p, 'landreform', () => bySet.kzn.at('land-reform', p.lat, p.lon));
    if (hits === undefined) return failed(label);
    const area = hits.find((x) => x.distance === undefined);
    if (!area) return { label, value: t('repLandReformOut') };
    const pr = area.feature.properties;
    return { label, value: t('repLandReformIn', { name: [pr.name, pr.Grant, pr['Year settled']].filter(Boolean).join(' · ') }) };
  }

  async function tenderRow(p, base) {
    const label = t('repTenders');
    if (base.abroad) return { label, value: t('repTendersSaOnly') };
    const list = await get(p, 'tenders', () => proc.openNear(p.lat, p.lon, TENDER_KM).catch(() => undefined));
    if (list === undefined) return failed(label);
    const value = list.length ? t('repTendersCount', { n: fmtNum(list.length, 0), km: TENDER_KM }) : t('repTendersNone', { km: TENDER_KM });
    const top = list.slice(0, TENDERS_LISTED);
    const line = ({ r, distance }) => t('repTenderItem', { no: r.tender_no || '–', what: r.description ? `${r.description.slice(0, 70)}${r.description.length > 70 ? '…' : ''}` : '', d: fmtDistance(distance, fmtNum), date: fmtIsoDate(r.closing) });
    return {
      label, value, note: t('repTendersNote'),
      list: top.map((x) => ({ text: line(x), run: () => showTender(x.r) })),
    };
  }

  function rowFor(key, p, base) {
    if (key.startsWith('near:')) return nearRow(key.slice(5), p, base);
    switch (key) {
      case 'municipality': return muniRow(p, base);
      case 'audit': return auditRow(p, base);
      case 'ward': return { label: t('repWard'), value: base.ward?.properties.name || t('repUnknown') };
      case 'servitudes': return servRow(p);
      case 'water': return waterRow(p);
      case 'power': return powerRow(p, base);
      case 'road': return roadRow(p, base);
      case 'landreform': return landRow(p, base);
      case 'contours': return { label: t('repContours'), value: t('repContoursValue') };
      case 'tenders': return tenderRow(p, base);
      case 'place': {
        const a = base.abroad;
        return { label: t('repPlace'), value: a ? [a.country, a.region, a.district].filter(Boolean).join(' · ') : t('repUnknown') };
      }
      default: return null;
    }
  }

  function picker(open) {
    return h('details', { class: 'rep-pick no-print', open: open || null },
      h('summary', null, t('repPick')),
      h('div', { class: 'inner' }, h('p', { class: 'note' }, t('repPickHint')), presetButtons(getPreset(), onPick)));
  }

  function head(pr) {
    return h('div', { class: 'rep-head' },
      h('h3', { class: 'section-title' }, t('repTitle', { name: t(`preset_${pr.id}`) })),
      h('span', { class: 'rep-tools no-print' },
        h('button', { type: 'button', class: 'link-btn', id: 'rep-change', onclick: () => { const el = document.getElementById('site-report'); if (el) fill(el, picker(true)); } }, t('repChange')),
        h('button', { type: 'button', class: 'link-btn', id: 'rep-close', onclick: onClose }, t('repClose'))));
  }

  async function draw(p) {
    const el = document.getElementById('site-report');
    if (!el || p !== current) return;
    const pr = presetById(getPreset());
    if (!pr) { delete el.dataset.preset; fill(el, picker(false)); return; }
    const r = ++run;
    if (el.dataset.preset !== pr.id) fill(el, head(pr), h('p', { class: 'skeleton', role: 'status' }, t('repLoading')));
    el.dataset.preset = pr.id;
    const base = await baseOf(p);
    if (base.inKzn !== null) onRegion?.(base.inKzn);
    // Another SADC state: its own rows, since the South African layers say nothing there.
    const plan = base.abroad && pr.abroad ? pr.abroad : pr;
    const rows = (await Promise.all(plan.rows.map((k) => Promise.resolve(rowFor(k, p, base)).catch(() => null)))).filter(Boolean);
    if (r !== run || p !== current || document.getElementById('site-report') !== el) return;
    const sources = [...new Set(rows.map((x) => x.source).filter(Boolean))];
    const notes = [t('repNotes'), sources.length ? t('repSources', { list: sources.join('; ') }) : null].filter(Boolean);
    const where = base.abroad ? { country: base.abroad.country, utility: UTILITY[base.abroad.country] || t('utilityAny') } : undefined;
    const missing = plan.missing.map((k) => t(`miss_${k}`, where));
    const text = () => reportText({
      title: t('repTitle', { name: t(`preset_${pr.id}`) }),
      subject: `${p.title} (${p.lat.toFixed(6)}, ${p.lon.toFixed(6)})`,
      date: t('repDate', { date: today() }),
      rows: rows.map((x) => ({ label: x.label, value: [x.value, ...(x.list || []).map((i) => `\n  - ${i.text}`), x.note ? `\n  ${x.note}` : ''].join('') })),
      missingTitle: t('repMissingTitle'),
      missing,
      notes: [...notes, t('disclaimerShort'), `Bheka: ${location.origin}${location.pathname}`],
    });
    fill(el,
      head(pr),
      h('dl', { class: 'facts rep-rows' }, rows.map((x) => [
        h('dt', null, x.label),
        h('dd', null,
          h('span', { class: 'val' }, x.node ?? x.value),
          x.list?.length ? h('ul', { class: 'list-plain rep-list' }, x.list.map((i) => h('li', null, h('button', { type: 'button', class: 'link', onclick: i.run }, i.text)))) : null,
          x.note ? h('span', { class: 'rep-note' }, x.note) : null),
      ])),
      h('h4', { class: 'rep-sub' }, t('repMissingTitle')),
      h('ul', { class: 'rep-missing' }, missing.map((m) => h('li', null, m))),
      notes.map((n) => h('p', { class: 'note' }, n)),
      h('div', { class: 'actions no-print' }, h('button', { type: 'button', class: 'btn small', id: 'rep-copy', onclick: () => copyText(text(), t('repCopied')) }, t('repCopy'))));
  }

  return {
    /** The report's place on the card; filled now and again as the card's facts arrive. */
    element(p) {
      current = p;
      const el = h('section', { id: 'site-report', class: 'site-report', 'aria-label': t('repPick') });
      queueMicrotask(() => draw(p));
      return el;
    },
    update(p) { if (p === current) draw(p); },
    refresh() { if (current) draw(current); },
    get current() { return current; },
  };
}
