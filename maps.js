/* Copyright (c) 2026 ethanh-dev. All rights reserved. See LICENSE. */
// Street maps (OpenStreetMap) for the PWA. The tracks still draw when there is no network.
const css = c => { const m = /var\((--[\w-]+)\)/.exec(c || ''); if (!m) return c; const p = document.createElement('i'); p.style.color = c; document.body.append(p); const v = getComputedStyle(p).color; p.remove(); return v; };
function streetMap(el, tracks, { h = 300, box, marks = [], grad, keep, wheel } = {}) {
  let m = el._map; const P = t => { const o = []; for (let i = 0; i < t.la.length; i++) o.push([t.la[i] / 1e5, t.lo[i] / 1e5]); return o; };
  if (!m) {
    el.innerHTML = ''; el.style.height = h + 'px'; el.classList.add('street'); const touch = matchMedia('(hover:none)').matches;
    m = el._map = L.map(el, { scrollWheelZoom: !!wheel, minZoom: 11, wheelPxPerZoomLevel: 90, dragging: !touch, preferCanvas: true, fadeAnimation: false, zoomAnimation: false, markerZoomAnimation: false, zoomSnap: .5, attributionControl: false }); L.control.attribution({ prefix: false }).addTo(m);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(m); L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(m);
    m._own = L.layerGroup().addTo(m); streetMap.all.add(el);
    if (touch) { const b = document.createElement('button'); b.className = 'unlock'; b.type = 'button'; b.textContent = '移動地圖'; b.onclick = e => { e.stopPropagation(); const on = m.dragging.enabled(); m.dragging[on ? 'disable' : 'enable'](); b.textContent = on ? '移動地圖' : '完成'; el.classList.toggle('free', !on); }; L.DomEvent.disableClickPropagation(b); el.append(b); }
    new ResizeObserver(() => { if (el.isConnected && el._map) el._map.invalidateSize(); }).observe(el);
  }
  const g = m._own; g.clearLayers(); const line = (p, o) => L.polyline(p, { lineCap: 'round', lineJoin: 'round', interactive: false, ...o }).addTo(g), halo = css('var(--card)');
  for (const t of tracks) { const p = P(t); if ((t.w || 1.5) >= 4) line(p, { color: halo, weight: t.w + 4, opacity: .9 }); line(p, { color: css(t.color || 'var(--a)'), weight: t.w || 1.5, opacity: t.op ?? 1 }); }
  if (grad) { const p = P(grad.t); line(p, { color: halo, weight: 9, opacity: .9 }); for (const s of grad.parts) line(p.slice(s.s, s.e + 1), { color: css(s.color), weight: 5 }); }
  for (const k of marks) { const c = L.circleMarker([k.la / 1e5, k.lo / 1e5], { radius: 7, color: css('var(--ink)'), weight: 3, fillColor: halo, fillOpacity: 1, interactive: false }).addTo(g); if (k.text) c.bindTooltip(esc(k.text), { permanent: true, direction: 'auto', className: 'mklabel' }); }
  if (!m._fit || !keep) { const b = L.latLngBounds((box || tracks).flatMap(P)); m.fitBounds(b, { padding: [26, 26], animate: false }); m._fit = 1; }
}
streetMap.all = new Set();
streetMap.sweep = () => { for (const el of streetMap.all) if (!el.isConnected) { el._map.remove(); el._map = null; streetMap.all.delete(el); } };
