// Awards, open tenders and project sites are often placed at the same town point, each by its own
// cluster layer, so their symbols stack. After every redraw, symbols of different layers that overlap
// step aside into a row: the first layer's symbol keeps the point, the others line up to its right.
// Only the drawing moves (CSS translate); positions, popups and clustering are untouched.
// While one cluster is fanned out, the other layers' symbols on its point fade out of the way.

export const GAP_PX = 4;

/**
 * items: { rank, x, y, w, h, vy, fixed } in screen pixels. x, y is the point the symbol marks;
 * x, y + vy the centre of what is drawn; w, h its size. fixed items cannot move.
 * Returns, per item, { dx, dy, group } with group the index of its overlap set, or -1 if it overlaps
 * nothing of another layer.
 */
export function rowOffsets(items, gap = GAP_PX) {
  const n = items.length;
  const parent = items.map((_, i) => i);
  const root = (i) => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const cy = (it) => it.y + (it.vy || 0);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = items[i];
      const b = items[j];
      if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(cy(a) - cy(b)) < (a.h + b.h) / 2) parent[root(i)] = root(j);
    }
  }
  const sets = new Map();
  items.forEach((_, i) => {
    const r = root(i);
    if (!sets.has(r)) sets.set(r, []);
    sets.get(r).push(i);
  });
  const out = items.map(() => ({ dx: 0, dy: 0, group: -1 }));
  let g = 0;
  for (const idx of sets.values()) {
    if (idx.length < 2 || new Set(idx.map((i) => items[i].rank)).size < 2) continue;
    idx.sort((i, j) => (items[j].fixed ? 1 : 0) - (items[i].fixed ? 1 : 0) || items[i].rank - items[j].rank || items[i].x - items[j].x);
    const first = items[idx[0]];
    let right = first.x + first.w / 2;
    const midY = cy(first);
    for (const i of idx) {
      const it = items[i];
      out[i].group = g;
      if (i === idx[0] || it.fixed) {
        right = Math.max(right, it.x + it.w / 2);
        continue;
      }
      const x = right + gap + it.w / 2;
      out[i].dx = Math.round(x - it.x);
      out[i].dy = Math.round(midY - cy(it));
      right = x + it.w / 2;
    }
    g++;
  }
  return out;
}

/** layers: [{ layer, rank }] — marker cluster groups or plain layer groups, first rank keeps the point. */
export function createDeclutter(map, layers) {
  const moved = new Set();
  const dimmed = new Set();
  let spider = null; // { cluster, rank } while a cluster is fanned out
  let frame = 0;

  const shown = (layer) => (map.hasLayer(layer) ? (layer._featureGroup || layer).getLayers() : []);

  function item(l, rank) {
    const el = l._icon;
    const p = map.latLngToContainerPoint(l.getLatLng());
    if (el) {
      const o = l.options.icon?.options || {};
      const size = Array.isArray(o.iconSize) ? o.iconSize : [el.offsetWidth, el.offsetHeight];
      const anchor = Array.isArray(o.iconAnchor) ? o.iconAnchor : [size[0] / 2, size[1] / 2];
      return { rank, x: p.x, y: p.y, w: size[0], h: size[1], vy: size[1] / 2 - anchor[1], el, l };
    }
    if (typeof l.getRadius === 'function') {
      const d = 2 * l.getRadius();
      return { rank, x: p.x, y: p.y, w: d, h: d, vy: 0, fixed: true, l };
    }
    return null;
  }

  function run() {
    frame = 0;
    const size = map.getSize();
    const items = [];
    for (const { layer, rank } of layers) {
      for (const l of shown(layer)) {
        if (typeof l.getLatLng !== 'function') continue;
        const it = item(l, rank);
        if (!it || it.x < -80 || it.y < -80 || it.x > size.x + 80 || it.y > size.y + 80) continue;
        if (spider && l === spider.cluster) it.spider = true;
        items.push(it);
      }
    }
    const live = items.filter((it) => !it.spider);
    const offsets = rowOffsets(live);
    const now = new Set();
    live.forEach((it, i) => {
      const { dx, dy } = offsets[i];
      if (!it.el) return;
      if (dx || dy) {
        it.el.style.translate = `${dx}px ${dy}px`;
        now.add(it.el);
      }
    });
    for (const el of moved) if (!now.has(el)) el.style.translate = '';
    moved.clear();
    now.forEach((el) => moved.add(el));

    // A fanned-out cluster: fade the other layers' symbols on its point, so its legs and pins read clearly.
    const dimNow = new Set();
    const s = spider && items.find((it) => it.spider);
    if (s) {
      for (const it of live) {
        if (it.rank === s.rank || !it.el) continue;
        if (Math.abs(it.x - s.x) < (it.w + s.w) / 2 + 8 && Math.abs(it.y + it.vy - (s.y + s.vy)) < (it.h + s.h) / 2 + 8) dimNow.add(it.el);
      }
    }
    for (const el of dimmed) if (!dimNow.has(el)) el.classList.remove('dc-dim');
    dimNow.forEach((el) => el.classList.add('dc-dim'));
    dimmed.clear();
    dimNow.forEach((el) => dimmed.add(el));
  }

  const schedule = () => { if (!frame) frame = requestAnimationFrame(run); };
  map.on('moveend zoomend resize layeradd layerremove', schedule);
  for (const { layer, rank } of layers) {
    layer.on?.('animationend', schedule);
    layer.on?.('spiderfied', (e) => { spider = { cluster: e.cluster, rank }; schedule(); });
    layer.on?.('unspiderfied', () => { spider = null; schedule(); });
  }
  return { refresh: schedule };
}
