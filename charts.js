/* Copyright (c) 2026 ethanh-dev. All rights reserved. See LICENSE. */
// Small SVG chart kit: dots, lines, bars, bands, one shared tooltip.
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const tipEl = document.getElementById('tip');
const showTip = (html, x, y) => { tipEl.innerHTML = html; tipEl.hidden = false; const w = tipEl.offsetWidth, h = tipEl.offsetHeight; tipEl.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + 'px'; tipEl.style.top = (y - h - 14 < 8 ? y + 18 : y - h - 14) + 'px'; };
const hideTip = () => { tipEl.hidden = true; for (const g of document.querySelectorAll('.ch .cur')) g.innerHTML = ''; };
// a finger leaves the number on screen until the next tap elsewhere or a scroll
document.addEventListener('pointerdown', e => { if (!tipEl.hidden && !e.target.closest?.('.ch svg')) hideTip(); });
addEventListener('scroll', hideTip, { passive: true });
function ticks(a, b, n, steps) { const raw = (b - a) / n || 1; let st = steps ? steps.find(s => s >= raw) || steps[steps.length - 1] : null; if (!st) { const p = 10 ** Math.floor(Math.log10(raw)); st = [1, 2, 5, 10].map(k => k * p).find(s => s >= raw); } const o = []; for (let v = Math.ceil(a / st) * st; v <= b + 1e-9; v += st) o.push(+v.toFixed(6)); return o; }
const TSTEP = [5, 10, 15, 30, 60, 90, 120, 180, 300, 600, 900, 1800, 3600];
const charts = new Map(), ro = new ResizeObserver(l => { for (const e of l) { const c = charts.get(e.target); if (c && Math.abs(c.w - e.target.clientWidth) > 2) draw(e.target); } });
/* spec: {h, label, time, inv, y0, y1, fmt, dur, xnum, xf, series:[{kind,color,pts:[[x,y,tip,id,y2]],w,r,op,dash}], ref:[{y,text}], xmin,xmax} */
function chart(el, spec) { if (!el) return; charts.set(el, { spec, w: 0 }); ro.observe(el); draw(el); }
function dropCharts() { window.streetMap?.sweep(); for (const el of charts.keys()) if (!el.isConnected) { ro.unobserve(el); charts.delete(el); } }
// phones: the scale column is only as wide as its longest number, and the drawing reaches into the card's padding
const slim = matchMedia('(max-width:700px)'), pen = document.createElement('canvas').getContext('2d'), textW = (t, font) => { pen.font = font; return pen.measureText(t).width; };
function draw(el) {
  const c = charts.get(el), s = c.spec; el.classList.add('cv'); const W = c.w = el.clientWidth, H = s.h || 240; if (!W) return;
  const all = s.series.flatMap(q => q.pts), Tp = s.split ? 20 : 14, B = 26; if (!all.length) { el.innerHTML = `<p class="none">${esc(s.empty || '還沒有足夠的資料')}</p>`; return; }
  let x0 = s.xmin ?? Math.min(...all.map(p => p[0])), x1 = s.xmax ?? Math.max(...all.map(p => p[0])); if (x0 === x1) { x0 -= s.xnum ? 1 : 3 * DAY; x1 += s.xnum ? 1 : 3 * DAY; }
  const bars = s.series.some(q => q.kind === 'bar'), ys = all.flatMap(p => p[4] != null ? [p[1], p[4]] : [p[1]]).concat((s.ref || []).map(r => r.y));
  let y0 = s.y0 ?? Math.min(...ys), y1 = s.y1 ?? Math.max(...ys); if (bars) y0 = 0; const pad = (y1 - y0 || 1) * .08; if (s.y0 == null && !bars) y0 -= pad; if (s.y1 == null) y1 += pad;
  const f = s.fmt || (v => Math.round(v * 10) / 10), yt = ticks(y0, y1, 4, s.dur ? TSTEP : null), face = getComputedStyle(document.documentElement).getPropertyValue('--num'), wide = t => textW(t, '500 13px ' + face);
  const L = slim.matches ? Math.ceil(Math.max(12, ...yt.map(t => wide(String(f(t)))))) + 8 : 46, R = slim.matches ? 2 : 14, mid = (x, half) => Math.max(half, Math.min(W - half, x)).toFixed(1), at = (x, t) => mid(x, wide(String(t)) / 2 + 1);
  const slot = bars ? (W - L - R) / Math.max(1, Math.round((x1 - x0) / (s.step || 7 * DAY)) + 1) : 0, px = bars ? slot / 2 : 6, X = v => L + px + (v - x0) / (x1 - x0) * (W - L - R - 2 * px), Y = v => { const k = (v - y0) / (y1 - y0); return Tp + (s.inv ? k : 1 - k) * (H - Tp - B); };
  let o = '';
  for (const t of yt) o += `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}" class="grid"/><text x="${L - 7}" y="${Y(t) + 4}" class="ax" text-anchor="end">${esc(f(t))}</text>`;
  if (s.split) o += `<line x1="${X(s.split.x)}" x2="${X(s.split.x)}" y1="${Tp}" y2="${H - B}" class="ref"/><text x="${at(X(s.split.x), s.split.text)}" y="${Tp - 2}" class="ax" text-anchor="middle">${esc(s.split.text)}</text>`;
  if (s.xt) { const e = Math.ceil(s.xt.length / Math.max(2, W / 60)); s.xt.forEach(([t, n], i) => { if ((s.xt.length - 1 - i) % e === 0) o += `<text x="${at(X(t), n)}" y="${H - 7}" class="ax" text-anchor="middle">${esc(n)}</text>`; }); }
  else if (s.xnum) for (const t of ticks(x0, x1, Math.max(2, Math.min(8, W / 90)))) { const n = (s.xf || (v => v))(t); o += `<text x="${at(X(t), n)}" y="${H - 7}" class="ax" text-anchor="middle">${esc(n)}</text>`; }
  else { const span = (x1 - x0) / DAY, n = Math.max(2, Math.floor(W / 78)); if (span > 75) { let k = 0; const d = new Date(x0), ms = []; for (let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); t <= x1; t = Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth() + 1, 1)) ms.push(t); const e = Math.ceil(ms.length / n); for (const t of ms) if (k++ % e === 0) { const n = new Date(t).getUTCMonth() + 1 + ' 月'; o += `<text x="${at(X(t), n)}" y="${H - 7}" class="ax" text-anchor="middle">${n}</text>`; } } else { const st = Math.max(1, Math.ceil(span / n)); for (let t = x0; t <= x1; t += st * DAY) o += `<text x="${at(X(t), md(t))}" y="${H - 7}" class="ax" text-anchor="middle">${md(t)}</text>`; } }
  for (const r of s.ref || []) o += `<line x1="${L}" x2="${W - R}" y1="${Y(r.y)}" y2="${Y(r.y)}" class="ref"/><text x="${W - R}" y="${Y(r.y) - 5}" class="ax strong" text-anchor="end">${esc(r.text)}</text>`;
  const hit = [];
  for (const q of s.series) {
    const col = q.color || 'var(--a)', P = q.pts;
    if (q.kind === 'line' && P.length) o += `<path d="${P.map((p, i) => (i && !(q.gap && p[0] - P[i - 1][0] > q.gap) ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join('')}" fill="none" stroke="${col}" stroke-width="${q.w || 2}" stroke-linejoin="round" stroke-linecap="round" ${q.dash ? 'stroke-dasharray="5 5"' : ''} opacity="${q.op || 1}"/>`;
    if (q.kind === 'band' && P.length) o += `<path d="${P.map((p, i) => (i ? 'L' : 'M') + X(p[0]) + ' ' + Y(p[1])).join('')}${[...P].reverse().map(p => 'L' + X(p[0]) + ' ' + Y(p[4])).join('')}Z" fill="${col}" opacity=".14"/>`;
    if (q.kind === 'dot') for (const p of P) o += `<circle cx="${X(p[0]).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="${q.r || 4}" fill="${q.open ? 'var(--card)' : col}" stroke="${q.open ? col : 'var(--card)'}" stroke-width="${q.open ? 1.8 : 1}" opacity="${q.op || 1}"/>`;
    if (q.tags && P.length * 52 < W) for (const p of P) o += `<text x="${mid(X(p[0]), textW(String(f(p[1])), '700 15px ' + face) / 2 + 2)}" y="${(Y(p[1]) - 13).toFixed(1)}" class="ptag" text-anchor="middle">${esc(f(p[1]))}</text>`;
    if (q.kind === 'bar') for (const p of P) { const y = Y(p[1]), y2 = Y(p[4] ?? 0), w = Math.max(2, Math.min(34, slot - Math.max(2, slot * .24))), h = Math.max(0, y2 - y - (p[4] ? 2 : 0)), r = Math.min(4, w / 2, h); if (h > 0) o += `<path d="M${X(p[0]) - w / 2} ${y + h}v${-(h - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}z" fill="${col}" opacity="${q.op || 1}"/>`; }
    for (const p of P) if (p[2]) hit.push([X(p[0]), bars ? null : Y(p[1]), p, col]);
  }
  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="${esc(s.label || '')}">${o}<g class="cur"></g></svg>`;
  const svg = el.firstChild, cur = svg.lastChild; let now = null;
  const pick = ev => { if (ev.type === 'pointerdown') hideTip(); const b = svg.getBoundingClientRect(), mx = ev.clientX - b.left, my = ev.clientY - b.top; let m = null, bd = 1e9; for (const h of hit) { const d = Math.abs(h[0] - mx) + (h[1] == null || s.near === 'x' ? 0 : Math.abs(h[1] - my) * .6); if (d < bd) { bd = d; m = h; } } now = m; if (!m) return; const y = m[1] ?? Y(m[2][1]); cur.innerHTML = `<line x1="${m[0]}" x2="${m[0]}" y1="${Tp}" y2="${H - B}" class="ref"/>${bars ? '' : `<circle cx="${m[0]}" cy="${y}" r="6.5" fill="none" stroke="${m[3]}" stroke-width="2"/>`}`; showTip(m[2][2], b.left + m[0], b.top + y); };
  svg.onpointermove = pick; svg.onpointerdown = pick; svg.onpointerleave = e => { if (e.pointerType === 'mouse') hideTip(); };
  svg.onclick = () => { if (now && now[2][3] && matchMedia('(hover:hover)').matches) { hideTip(); location.hash = now[2][3]; } };
  if (hit.some(h => h[2][3])) svg.style.cursor = 'pointer';
}
// Track drawing: tracks = [{la,lo,color,w,op}] in 1e-5 degrees
function trackMap(el, tracks, { h = 300, pad = 18, box, marks = [], grad, plain, keep, wheel } = {}) {
  if (window.streetMap && !plain) return streetMap(el, tracks, { h, box, marks, grad, keep, wheel });
  const W = el.clientWidth || 300, pts = box || tracks; let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (const t of pts) for (let i = 0; i < t.la.length; i++) { a = Math.min(a, t.la[i]); b = Math.max(b, t.la[i]); c = Math.min(c, t.lo[i]); d = Math.max(d, t.lo[i]); }
  const k = Math.cos((a + b) / 2e5 * Math.PI / 180), z = Math.min((W - 2 * pad) / ((d - c) * k || 1), (h - 2 * pad) / (b - a || 1)), ox = (W - (d - c) * k * z) / 2, oy = (h - (b - a) * z) / 2, X = v => (ox + (v - c) * k * z).toFixed(1), Y = v => (oy + (b - v) * z).toFixed(1);
  const path = (t, s = 0, e = t.la.length - 1) => { let p = ''; for (let i = s; i <= e; i++) p += (i > s ? 'L' : 'M') + X(t.lo[i]) + ' ' + Y(t.la[i]); return p; };
  let o = tracks.map(t => `<path d="${path(t)}" fill="none" stroke="${t.color || 'var(--a)'}" stroke-width="${t.w || 1.5}" stroke-linejoin="round" stroke-linecap="round" opacity="${t.op ?? 1}"/>`).join('');
  if (grad) for (const g of grad.parts) o += `<path d="${path(grad.t, g.s, g.e)}" fill="none" stroke="${g.color}" stroke-width="4" stroke-linecap="round"/>`;
  for (const m of marks) o += `<circle cx="${X(m.lo)}" cy="${Y(m.la)}" r="${m.r || 6}" fill="${m.fill || 'var(--card)'}" stroke="${m.color || 'var(--ink)'}" stroke-width="2.5"/>${m.text ? `<text x="${+X(m.lo) + (+X(m.lo) > W - 60 ? -11 : 11)}" y="${+Y(m.la) + 5}" text-anchor="${+X(m.lo) > W - 60 ? 'end' : 'start'}" class="mk">${esc(m.text)}</text>` : ''}`;
  const m100 = z / 1.11195 * 1000, len = [50, 100, 200, 500, 1000, 2000, 5000].filter(v => v * m100 / 1000 < W / 3).pop() || 50, bw = len * m100 / 1000;
  if (!plain) o += `<g class="scale"><path d="M${W - 14 - bw} ${h - 12}h${bw}" stroke="currentColor" stroke-width="2"/><text x="${W - 14}" y="${h - 18}" text-anchor="end">${len >= 1000 ? len / 1000 + ' 公里' : len + ' 公尺'}</text></g>`;
  el.innerHTML = `<svg width="${W}" height="${h}" role="img" aria-label="路線圖，上方為北">${o}</svg>`;
}
