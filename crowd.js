/* Copyright (c) 2026 ethanh-dev. All rights reserved. See LICENSE. */
// ---------- 人潮：how crowded the usual routes probably are right now ----------
// Sources: city events (dates only) and bikes taken from or returned to nearby YouBike stations. The runs stay on this device.
const Crowd = {
  base: null, now: null, live: null, routes: null, err: '', at: 0,
  DATA: `https://raw.githubusercontent.com/${/\.github\.io$/.test(location.hostname) ? location.hostname.split('.')[0] + '/' + location.pathname.split('/')[1] : 'ethanh-dev/Repace'}/crowd/`, // follows the site when the repo is renamed
  BIKE: 'https://openapi.kcg.gov.tw/Api/Service/Get/b4dd9c40-9027-4125-8666-06bef1756092',
  async json(u) { const r = await fetch(u, { signal: AbortSignal.timeout(25000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); },
  async slow() { if (Crowd.at && Date.now() - Crowd.at < 5 * 6e4) return; const n = await Crowd.json(Crowd.DATA + 'now.json'); Crowd.now = n; Crowd.at = Date.now(); if (n.snap?.length && !Crowd.base) Crowd.base = await Crowd.json(Crowd.DATA + 'base.json').catch(() => null); },
  // every place in the city that suits running, rebuilt monthly from OpenStreetMap
  async paths() { if (!Crowd.routes) Crowd.routes = (await Crowd.json(Crowd.DATA + 'routes.json')).r; },
  async bikes() {
    const j = await Crowd.json(Crowd.BIKE), st = {}, b = {}, nm = {}; for (const x of j.data?.retVal || []) if (x.sno && +x.lat) { st[x.sno] = [+x.lat, +x.lng]; nm[x.sno] = String(x.sna || '').replace(/^YouBike[\d.]*_/, '').replace(/[(（].*$/, ''); if (+x.act === 1) b[x.sno] = +x.sbi; } if (Object.keys(b).length < 200) throw new Error('資料不完整');
    Crowd.live = { t: Date.now(), st, b, nm }; const l = Crowd.mine(), p = l[l.length - 1]; if (!p || Crowd.live.t - p.t > 4 * 6e4) { l.push({ t: Crowd.live.t, b }); try { localStorage.setItem('run-bikes', JSON.stringify(l.slice(-14))); } catch { } }
  },
  // counts seen by this device within the last hour
  mine() { try { return (JSON.parse(localStorage.getItem('run-bikes')) || []).filter(s => Date.now() - s.t < 65 * 6e4 && s.t <= Date.now()); } catch { return []; } },
};
const twNow = () => new Date(Date.now() + 8 * 36e5), dist = (a, b, c, d) => Math.hypot((a - c) * 111195, (b - d) * 102600);
const LV = [['還不知道', 'var(--mute)', ''], ['不多', 'var(--good)', 'good'], ['可能偏多', 'var(--warn)', 'warm'], ['可能很多', 'var(--hr)', 'hot']];
// everything that does not depend on the place, worked out once per refresh
function crowdNow() {
  const d = twNow(), h = d.getUTCHours(), today = d.toISOString().slice(0, 10), wk = [0, 6].includes(d.getUTCDay()) ? 1 : 0, key = `${wk}-${h}`, N = Crowd.now, B = Crowd.base, st = Crowd.live?.st || N?.st || {};
  const by = new Map(); for (const s of [...(N?.snap || []), ...Crowd.mine(), ...(Crowd.live ? [Crowd.live] : [])]) if (Date.now() - s.t < 65 * 6e4) by.set(Math.round(s.t / 6e4), s); const S0 = [...by.values()].sort((a, b) => a.t - b.t), S1 = []; for (const s of S0) if (!S1.length || s === S0[S0.length - 1] || s.t - S1[S1.length - 1].t > 4 * 6e4) S1.push(s); // steps of about five minutes, so every reading is spaced alike
  const span = S1.length > 1 ? (S1[S1.length - 1].t - S1[0].t) / 6e4 : 0, rate = {}; if (span >= 10) for (let i = 1; i < S1.length; i++) for (const id in S1[i].b) if (id in S1[i - 1].b) rate[id] = (rate[id] || 0) + Math.abs(S1[i].b[id] - S1[i - 1].b[id]); for (const id in rate) rate[id] *= 60 / span;
  const v = Object.values(rate), city = v.length ? avg(v) : 0, usual = {}; if (B && (B.days?.[key]?.n || 0) >= 3) B.ids.forEach((id, i) => { if (B.n[key]?.[i] >= 6) usual[id] = B.c[key][i]; });
  const box = new Map(); for (const id in st) if (id in rate) { const k = Math.floor(st[id][0] / .004) + ',' + Math.floor(st[id][1] / .004); (box.get(k) || box.set(k, []).get(k)).push(id); }
  const near = (la, lo) => { const a = Math.floor(la / .004), b = Math.floor(lo / .004), o = []; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) o.push(...(box.get((a + i) + ',' + (b + j)) || [])); return o; };
  return { h, today, span, rate, city, usual, st, near, ev: (N?.ev || []).filter(e => e.s <= today && e.e >= today) };
}
function crowdAt(la, lo, C) {
  const why = []; let k = 0, by = ''; for (const e of C.ev) if (e.big && dist(la, lo, e.la, e.lo) < 450) { const q = C.h >= 9 && C.h < 23 ? 2 : 1; k = Math.max(k, q); by ||= e.n; why.push(`「${e.n}」舉辦中${q === 1 ? '，這個時段通常沒有活動' : ''}`); }
  let now = 0, was = 0, wn = 0, n = 0; for (const id of C.near(la, lo)) if (dist(la, lo, ...C.st[id]) < 380) { now += C.rate[id]; n++; if (id in C.usual) { was += C.usual[id]; wn++; } }
  if (n > 1) { const own = wn === n, ref = own ? was : C.city * n, r = (now + 3) / (ref + 3), q = own ? (r >= 2 && now - ref >= 10 ? 3 : r >= 1.4 && now - ref >= 5 ? 2 : 1) : (r >= 3.5 && now - ref >= 14 ? 3 : r >= 2 && now - ref >= 8 ? 2 : 1); k = k === 2 && q === 2 ? 3 : Math.max(k, q); const f = now / Math.max(ref, .5), w = own ? '平常' : '全市平均'; why.push(`附近 YouBike 借還量${f < .7 ? `比${w}少` : f < 1.4 ? `和${w}差不多` : `是${w}的 ${f.toFixed(1)} 倍`}`); } else if (k > 1) why.push('只依活動推估，還沒有現場數據');
  return { k, why, by, live: n > 1 };
}
const gmap = (la, lo) => `https://www.google.com/maps/@${la.toFixed(5)},${lo.toFixed(5)},17z`;
const segCrowd = (s, C) => { let b = null; const n = s.la.length; for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 14))) { const la = s.la[i] / 1e5, lo = s.lo[i] / 1e5, c = crowdAt(la, lo, C); if (!b || c.k > b.k) b = { ...c, la, lo }; } return b; };
// pieces of the usual routes: squares of about 300 m that at least three runs crossed
const usualPieces = () => memo('cells', () => {
  const m = new Map(), R = gps().slice(-60); for (const r of R) { let k0 = '', a = 0; const t = r.tr, end = i => { if (k0) { let c = m.get(k0); if (!c) m.set(k0, c = { runs: new Set(), parts: [] }); c.runs.add(r); c.parts.push([r, a, i]); } }; for (let i = 0; i < t.n; i++) { const k = Math.floor(t.la[i] / 270) + ',' + Math.floor(t.lo[i] / 290); if (k !== k0) { end(i); k0 = k; a = i; } } end(t.n - 1); }
  return [...m.values()].filter(c => c.runs.size > 2).map(c => { const L = c.parts.slice(-6).map(([r, a, b]) => ({ la: r.tr.la.slice(a, b + 1), lo: r.tr.lo.slice(a, b + 1) })).filter(p => p.la.length > 1); return { L, la: avg(L.map(p => avg([...p.la]))) / 1e5, lo: avg(L.map(p => avg([...p.lo]))) / 1e5 }; }).filter(c => c.L.length);
});
const routeTabs = on => `<div class="seg tabs" role="group" aria-label="路段分類">${[['routes', '有沒有變快'], ['crowd', '現在人多嗎']].map(([h, t]) => `<a href="#${h}" ${h === on ? 'aria-current="true"' : ''}>${t}</a>`).join('')}</div>`;
const badge = k => `<span class="lv ${LV[k][2]}">${LV[k][0]}</span>`;
// the city's running paths cut into stretches of about 250 m, plus the streets this person runs often
function stretches() {
  if (Crowd.pieces && Crowd.pieces.of === S.memo) return Crowd.pieces.l; const o = [];
  for (const [n, , p] of Crowd.routes || []) { let la = p[0], lo = p[1], P = [[la, lo]], L = 0; const push = () => { if (P.length > 1) { const m = P[P.length >> 1]; o.push({ n, la: P.map(q => q[0]), lo: P.map(q => q[1]), at: [m[0] / 1e5, m[1] / 1e5] }); } P = [P[P.length - 1]]; L = 0; };
    for (let i = 2; i < p.length; i += 2) { const a = la + p[i], b = lo + p[i + 1], d = dist(la / 1e5, lo / 1e5, a / 1e5, b / 1e5), k = Math.max(1, Math.ceil(d / 120)); for (let j = 1; j <= k; j++) { P.push([la + (a - la) * j / k, lo + (b - lo) * j / k]); L += d / k; if (L >= 250) push(); } la = a; lo = b; } push(); }
  for (const c of usualPieces()) { if (o.some(x => dist(c.la, c.lo, ...x.at) < 130)) continue; const p = c.L[c.L.length - 1], s = S.segs.find(g => g.la.some((v, i) => dist(v / 1e5, g.lo[i] / 1e5, c.la, c.lo) < 160)); o.push({ n: s ? s.name : '', la: [...p.la], lo: [...p.lo], at: [c.la, c.lo] }); }
  Crowd.pieces = { of: S.memo, l: o }; return o;
}
// an unnamed path is called after the nearest bike station
const placeName = x => { if (x.n) return x.n; if (x.r.by) return x.r.by + '周邊'; let b = null, d0 = 700; const L0 = Crowd.live; if (L0) for (const id in L0.st) { const d = dist(...x.at, ...L0.st[id]); if (d < d0) { d0 = d; b = L0.nm[id]; } } return b ? b + '附近' : '沒有名稱的步道'; };
let crowdT;
function crowdView() {
  main.innerHTML = `<div class="wrap"><div class="ptop"><h1>路段</h1>${routeTabs('crowd')}</div><p class="lede" id="cs" role="status">讀取中…</p></div><section><div class="wrap"><div class="map" id="cm"></div>${legend([['var(--hr)', '可能很多人'], ['var(--warn)', '可能偏多']])}<p class="lede" id="cn" style="margin-top:6px"></p></div></section><div class="wrap"><h2 id="ct" style="margin-top:20px"></h2><div class="segs" id="cl"></div></div><section><div class="wrap" id="ce"></div></section><section><div class="wrap"><details><summary>怎麼判斷的</summary><p class="lede">這是推估，不是現場人數。看兩件事：附近有沒有大型活動，以及附近 YouBike 最近一小時借還的量。走路或搭捷運來的人算不到。活動資料只有日期，時段是推估的；沒登記的小活動也查不到。出門前可以按「Google 地圖」再確認一次。</p><p class="lede" style="margin-top:8px">適合跑步的路段來自 OpenStreetMap：公園步道、河岸和自行車道、田徑場，再加上你常跑的路。附近沒有 YouBike 站的地方，只能靠活動判斷。</p><p class="lede" id="cd" style="margin-top:8px"></p></details></div></section>`;
  let busy = [], C = null;
  // the list follows what the map shows
  const list = () => {
    const m = $('#cm')?._map; if (!m) return; const v = m.getBounds(), G = new Map(); for (const x of busy) if (v.contains(x.at)) { const n = placeName(x), g = G.get(n); if (!g) G.set(n, { n, x, c: 1 }); else { g.c++; if (x.r.k > g.x.r.k) g.x = x; } }
    const l = [...G.values()].sort((a, b) => b.x.r.k - a.x.r.k || b.c - a.c); $('#ct').textContent = C.span < 10 ? (l.length ? `目前只知道 ${l.length} 個地方有活動` : '這個範圍還沒有資料') : l.length ? `這個範圍有 ${l.length} 個地方人比較多` : '這個範圍沒發現人多的地方'; $('#cn').textContent = C.span < 10 ? '目前只標出有大型活動的地方。其他地方還沒有資料，不代表人少。' : '只標人多的地方。沒標的，是附近 YouBike 沒有明顯變多，或附近沒有站點。';
    $('#cl').innerHTML = l.slice(0, 12).map(({ n, x }) => `<div class="sg cr"><div><h2>${esc(n)}</h2>${badge(x.r.k)}<p>${x.r.why.map(esc).join('<br>')}</p><a class="gl" href="${gmap(...x.at)}" target="_blank" rel="noopener noreferrer">Google 地圖</a></div></div>`).join('') + (l.length > 12 ? `<p class="lede">還有 ${l.length - 12} 個，把地圖放大就看得到。</p>` : '');
  };
  const draw = () => {
    if (!$('#cm')) return; C = crowdNow(); busy = stretches().map(x => ({ ...x, r: crowdAt(...x.at, C) })).filter(x => x.r.k > 1).sort((a, b) => a.r.k - b.r.k);
    const own = usualPieces(), box = own.length ? own.map(c => ({ la: [c.la * 1e5], lo: [c.lo * 1e5] })) : S.segs.length ? S.segs : [{ la: [2260000, 2265000], lo: [12027000, 12033000] }];
    trackMap($('#cm'), busy.map(x => ({ la: x.la, lo: x.lo, color: LV[x.r.k][1], w: 3.9, op: .85 })), { h: Math.max(300, Math.min(520, Math.round(innerHeight * .55))), box, keep: 1, wheel: 1, marks: C.ev.filter(e => e.big).map(e => ({ la: e.la * 1e5, lo: e.lo * 1e5, text: e.n })) });
    const m = $('#cm')._map; if (m && !m._pick) { m._pick = 1; m.on('moveend', list); m.on('click', v => { const { lat, lng } = v.latlng, r = crowdAt(lat, lng, crowdNow()); L.popup({ className: 'cpop', autoPanPadding: [20, 20] }).setLatLng(v.latlng).setContent(`${badge(r.k)}<p>${r.why.map(esc).join('<br>') || '附近沒有查到大型活動'}</p><a href="${gmap(lat, lng)}" target="_blank" rel="noopener noreferrer">用 Google 地圖看</a>`).openOn(m); }); }
    list(); const near = C.ev.filter(e => own.some(c => dist(c.la, c.lo, e.la, e.lo) < 900) || e.big);
    $('#ce').innerHTML = `<h2>今天的活動</h2>${near.length ? `<div class="scroll ch"><table><tbody>${near.sort((a, b) => b.big - a.big).map(e => `<tr><td class="t"><b>${esc(e.n)}</b><br><span class="ts">${esc(e.at)}</span></td><td>到 ${+e.e.slice(5, 7)}/${+e.e.slice(8)}</td></tr>`).join('')}</tbody></table></div>` : `<p>${Crowd.now ? '今天沒有查到。' : '活動資料還沒讀到。'}</p>`}`;
    const hm = t => new Date(t).toTimeString().slice(0, 5); $('#cs').textContent = Crowd.live || Crowd.now ? `${Crowd.live ? `更新於 ${hm(Crowd.live.t)}` : `活動資料 ${hm(Crowd.now.t)}`}${Crowd.err ? '，' + Crowd.err : C.span < 10 ? `。正在收集 YouBike 的變化，還要約 ${Math.max(1, Math.ceil(10 - C.span))} 分鐘才看得出哪裡人多` : ''}` : Crowd.err || '讀取中…';
    $('#cd').textContent = Object.keys(C.usual).length ? 'YouBike 目前是和同一個時段的平常值比。' : 'YouBike 目前是和全市平均比，累積滿 3 天後會改成和同一個時段的平常值比。';
  };
  const tick = async () => { clearTimeout(crowdT); if (!$('#cm')) return; if (!document.hidden) { const r = await Promise.allSettled([Crowd.slow(), Crowd.bikes(), Crowd.paths()]), bad = r.map(x => x.status === 'rejected'); if (!bad[2]) Crowd.pieces = Crowd.pieces?.full ? Crowd.pieces : null; Crowd.err = bad[0] && bad[1] ? '讀不到即時資料，等一下會再試' : bad[1] ? 'YouBike 暫時讀不到' : bad[0] ? '活動資料暫時讀不到' : bad[2] ? '全市路段暫時讀不到，先看你常跑的路' : ''; draw(); if (Crowd.pieces && Crowd.routes) Crowd.pieces.full = 1; } if ($('#cm')) { clearTimeout(crowdT); crowdT = setTimeout(tick, 6e4); } };
  draw(); tick();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && $('#cm') && Date.now() - (Crowd.live?.t || 0) > 6e4) crowdView(); });
// the overview tile reads only the small file
const crowdTile = () => { const C = crowdNow(); if (!Crowd.now) { if (!Crowd.asked) { Crowd.asked = 1; Crowd.slow().then(() => { const el = $('[data-tile=crowd]'); if (el && !el.classList.contains('ed') && /^(#home)?$/.test(location.hash)) { const y = scrollY; route(); scrollTo(0, y); } }, () => { Crowd.asked = 0; }); } return '<span class="ts">讀取中…</span>'; } const l = S.segs.map(s => ({ s, r: segCrowd(s, C) })).filter(x => x.r).sort((a, b) => b.r.k - a.r.k), t = l[0]; if (!t) return ''; return `<b class="tv" style="font-size:22px">${LV[t.r.k][0]}</b><span class="ts">${t.r.k ? esc(t.s.name) : '附近沒有查到活動'}</span>`; };
// start collecting as soon as the site is open, on any page, so the map is ready sooner
const crowdKeep = () => { if (!document.hidden && !$('#cm') && S.runs?.length && Date.now() - (Crowd.live?.t || 0) > 4.5 * 6e4) Crowd.bikes().catch(() => { }); };
setTimeout(crowdKeep, 5000); setInterval(crowdKeep, 6e4);
