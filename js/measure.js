// Distance and area measurement on the ellipsoid.

import { geodesicDistance, polygonArea, fmtLength, fmtArea } from './geo.js';

export function createMeasure(map, { onChange }) {
  const LF = window.L;
  const group = LF.layerGroup().addTo(map);
  let points = [];
  let closed = false;
  let active = false;

  function render() {
    group.clearLayers();
    if (!points.length) { onChange({ distance: null, area: null }); return; }
    const style = { color: '#e8590c', weight: 3, dashArray: closed ? null : '6 6' };
    if (closed && points.length >= 3) LF.polygon(points, { ...style, fillOpacity: 0.12, interactive: false }).addTo(group);
    else if (points.length >= 2) LF.polyline(points, { ...style, interactive: false }).addTo(group);
    points.forEach((p, i) => {
      const m = LF.circleMarker(p, { radius: i === 0 ? 7 : 5, color: '#e8590c', weight: 2, fillColor: '#fff', fillOpacity: 1, bubblingMouseEvents: false });
      if (i === 0 && !closed && points.length >= 3) m.on('click', close);
      m.addTo(group);
    });
    let distance = 0;
    const ring = closed ? [...points, points[0]] : points;
    for (let i = 1; i < ring.length; i++) {
      const d = geodesicDistance(ring[i - 1].lat, ring[i - 1].lng, ring[i].lat, ring[i].lng);
      distance += d;
      const mid = LF.latLng((ring[i - 1].lat + ring[i].lat) / 2, (ring[i - 1].lng + ring[i].lng) / 2);
      LF.marker(mid, { interactive: false, icon: LF.divIcon({ className: '', html: `<span class="measure-label">${fmtLength(d)}</span>`, iconSize: null }) }).addTo(group);
    }
    const area = closed && points.length >= 3 ? polygonArea([points.map((p) => [p.lng, p.lat])]) : null;
    onChange({ distance, area, distanceText: fmtLength(distance), areaText: area ? fmtArea(area) : '' });
  }

  function onClick(e) {
    if (closed) { points = []; closed = false; }
    points.push(e.latlng);
    render();
  }

  function close() {
    if (points.length >= 3) { closed = true; render(); }
  }

  return {
    get active() { return active; },
    /** The points so far as LatLngs, and whether they close an area. */
    get shape() { return { points: points.slice(), closed }; },
    start() { active = true; map.on('click', onClick); map.getContainer().style.cursor = 'crosshair'; render(); },
    stop() { active = false; map.off('click', onClick); map.getContainer().style.cursor = ''; points = []; closed = false; render(); },
    undo() { if (closed) closed = false; else points.pop(); render(); },
    clear() { points = []; closed = false; render(); },
    close,
  };
}
