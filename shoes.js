/* Copyright (c) 2026 ethanh-dev. All rights reserved. See LICENSE. */
// ---------- 鞋子：every run goes to a pair by itself ----------
// S.cfg.shoes = { list: [{ id, n, km: distance at `from`, from, since: added, max, use: all | easy | fast, off: retired }], of: { run id: shoe id or '' } }
const USE = { all: '每次都穿', easy: '輕鬆跑和長跑', fast: '快課' }, FAST = /節奏|閾值|攝氧|無氧|衝刺|間歇|速度|指標/;
const Shoes = {
  get: () => ({ list: S.cfg.shoes?.list || [], of: S.cfg.shoes?.of || {} }),
  now: () => new Date(twNow()).toISOString().slice(0, 19).replace('T', ' '),
  // a workout with a warm-up and a main part, or one named after a hard session
  fast: r => FAST.test(`${Plan.of(r)?.n || ''} ${r.a.n || ''}`) || new Set(Plan.flat(Plan.of(r)?.st).map(s => s[0])).size > 1,
  // what the person picked wins; then the pair meant for this kind of run, then one for every run, then whatever is in use
  for(r) {
    const { list, of } = Shoes.get(); if (Object.hasOwn(of, r.id)) return list.find(s => s.id === of[r.id]) || null;
    const L = list.filter(s => s.since <= r.a.s && !(s.off && s.off <= r.a.s)).reverse(), k = Shoes.fast(r) ? 'fast' : 'easy'; return L.find(s => s.use === k) || L.find(s => s.use === 'all') || L[0] || null;
  },
  runs: s => jog().filter(r => r.a.s > s.from && Shoes.for(r)?.id === s.id),
  km: s => (s.km || 0) + Shoes.runs(s).reduce((t, r) => t + (r.a.D || 0) / 1000, 0),
  // weeks left at the pace of the last four weeks, once there is enough to go on
  weeks(s) { const q = Shoes.runs(s), days = Math.min(28, (Date.parse(Shoes.now().replace(' ', 'T') + 'Z') - Date.parse(s.from.replace(' ', 'T') + 'Z')) / DAY), k = q.filter(r => r.T > todayT() - 28 * DAY).reduce((t, r) => t + r.a.D / 1000, 0); return q.length > 2 && days >= 14 && k > 0 ? Math.max(0, (s.max - Shoes.km(s)) / (k / days * 7)) : null; },
  state: s => { const p = Shoes.km(s) / s.max; return p >= 1 ? ['bad', '該換了'] : p >= .9 ? ['bad', '快到壽命'] : ['', '']; },
  // write down who wore what so far, so a new rule only counts from here on
  freeze() { const { list, of } = Shoes.get(), o = { ...of }, a = list.map(s => s.since).sort()[0]; if (a) for (const r of jog()) if (r.a.s >= a && !Object.hasOwn(o, r.id)) o[r.id] = Shoes.for(r)?.id || ''; return o; },
  async save(list, of) { const c = { ...S.cfg, ...((await Sync.db.doc('config/main').get()).data() || {}), shoes: { list, of } }; await Sync.db.doc('config/main').set(c); S.cfg = c; },
};
const shoeLeft = s => { const l = s.max - Shoes.km(s), w = Shoes.weeks(s); return l <= 0 ? `超過 ${Math.round(-l)} 公里` : `還有 ${Math.round(l)} 公里${w != null ? `，約 ${w < 1 ? '不到 1' : Math.round(w)} 週` : ''}`; };
const shoeBar = s => { const p = Shoes.km(s) / s.max; return `<div class="${p >= .9 ? 'worn' : ''}">${meter(p)}</div>`; };
const shoeOn = () => Shoes.get().list.filter(s => !s.off);
TILES.shoes = { n: '鞋子', s: '跑了多少、還能跑多久', g: '跑步', to: 'shoes', h: () => { const l = shoeOn(); return l.length ? `<div class="shl">${l.slice(-3).reverse().map(s => `<div><p><b>${esc(s.n)}</b><span class="${Shoes.state(s)[0]}">${Math.round(Shoes.km(s))} / ${s.max}</span></p>${shoeBar(s)}</div>`).join('')}</div>` : '<span class="ts">點這裡加上你的鞋子</span>'; } };
// a pair near its end is mentioned on the overview, unless its tile is already there
const shoeNote = () => homeIds().includes('shoes') ? '' : shoeOn().filter(s => Shoes.state(s)[0]).map(s => `<a class="shn" href="#shoes"><b class="bad">${Shoes.state(s)[1]}</b>${esc(s.n)}，${Math.round(Shoes.km(s))} 公里</a>`).join('');
function shoesView() {
  const { list, of } = Shoes.get(), on = shoeOn().reverse(), off = list.filter(s => s.off).reverse();
  const form = s => `<form class="shf" data-id="${s?.id || ''}"><div class="form"><label class="f">名稱<input type="text" name="n" maxlength="40" required value="${esc(s?.n || '')}" placeholder="例如 Novablast"></label><label class="f">目前跑了幾公里<input type="number" name="km" min="0" max="9999" step="0.1" inputmode="decimal" required value="${s ? +Shoes.km(s).toFixed(1) : ''}"></label><label class="f">壽命上限（公里）<input type="number" name="max" min="50" max="5000" step="1" inputmode="numeric" required value="${s?.max || 700}"></label><label class="f">什麼時候穿<select name="use">${Object.entries(USE).map(([k, t]) => `<option value="${k}" ${(s?.use || 'all') === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div><div class="row" style="margin-top:14px"><button class="btn main">${s ? '儲存' : '加入'}</button>${s ? `<button class="btn" type="button" data-act="off">${s.off ? '重新使用' : '退役'}</button><button class="btn" type="button" data-act="del">刪除</button>` : ''}<span class="lede" role="status"></span></div></form>`;
  const card = s => { const [k, t] = Shoes.state(s), q = Shoes.runs(s); return `<div class="card shoe" data-shoe="${s.id}"><h3>${esc(s.n)}${!s.off && t ? `<span class="tag ${k}">${t}</span>` : ''}</h3><p class="lede">${s.off ? '已退役' : USE[s.use]}</p><p><b class="big">${Shoes.km(s).toFixed(1)}</b> / ${s.max} 公里</p>${shoeBar(s)}<p class="lede">${s.off ? '' : shoeLeft(s) + '。'}${q.length ? `最近一次 ${md(q[q.length - 1].T)}，${kmf(q[q.length - 1])} 公里。` : ''}</p><details><summary>修改</summary>${form(s)}</details></div>`; };
  main.innerHTML = `<div class="wrap"><div class="ptop"><h1>鞋子</h1></div><p class="lede">每次跑步會自動算到對應的鞋子，不用自己選。穿錯雙時，到那次跑步的頁面改就好。</p><div class="shoes">${on.map(card).join('')}</div><div class="card" style="margin-top:14px"><details ${list.length ? '' : 'open'}><summary>加一雙鞋</summary><p class="lede">公里數填 Strava 現在顯示的數字，之後的跑步會自動加上。</p>${form()}</details></div>${off.length ? `<details style="margin-top:20px"><summary>已退役 ${off.length} 雙</summary><div class="shoes">${off.map(card).join('')}</div></details>` : ''}<p class="lede" style="margin-top:18px">跑鞋一般能跑 500–800 公里，體重、路面和鞋款都會影響。鞋底磨平或跑起來變硬時，就算還沒到上限也該換。</p></div>`;
  main.querySelectorAll('.shf').forEach(f => {
    const id = f.dataset.id, s = list.find(x => x.id === id), st = f.querySelector('[role=status]'), put = async (l, o) => { f.querySelectorAll('button').forEach(b => b.disabled = true); st.textContent = '儲存中…'; try { await Shoes.save(l, o); if (location.hash === '#shoes') shoesView(); } catch (x) { st.textContent = '沒有存成功：' + why(x); f.querySelectorAll('button').forEach(b => b.disabled = false); } };
    f.onsubmit = e => {
      e.preventDefault(); const v = Object.fromEntries(new FormData(f)), now = Shoes.now(), n = v.n.trim(), km = +v.km, max = Math.round(+v.max); if (!n || !(km >= 0) || !(max >= 50)) { st.textContent = '請填名稱、公里數和上限。'; return; }
      if (!s) return put([...list, { id: 's' + Date.now().toString(36), n, km, from: now, since: now, max, use: v.use }], Shoes.freeze());
      put(list.map(x => x !== s ? x : { ...x, n, max, use: v.use, ...(Math.abs(km - +Shoes.km(s).toFixed(1)) > .04 ? { km, from: now } : {}) }), v.use === s.use ? of : Shoes.freeze()); };
    f.querySelectorAll('[data-act]').forEach(b => b.onclick = () => {
      const o = Shoes.freeze(); if (b.dataset.act === 'off') { const { off: was, ...x } = s; return put(list.map(y => y !== s ? y : was ? x : { ...s, off: Shoes.now() }), o); }
      if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '確定刪除？'; return; } for (const r in o) if (o[r] === id) o[r] = ''; put(list.filter(y => y !== s), o); });
  });
}
// on a run's own page
const runShoe = r => { const { list } = Shoes.get(), s = Shoes.for(r); if (!list.some(x => x.since <= r.a.s)) return ''; const L = list.filter(x => !x.off || x === s); return `<div class="row rs"><label for="rsh">鞋子</label><select id="rsh">${L.map(x => `<option value="${x.id}" ${x === s ? 'selected' : ''}>${esc(x.n)}</option>`).join('')}<option value="" ${s ? '' : 'selected'}>不計算</option></select><span class="lede" role="status"></span></div>`; };
main.addEventListener('change', async e => { if (e.target.id !== 'rsh') return; const t = e.target, st = t.parentNode.querySelector('[role=status]'), id = location.hash.slice(5), { list, of } = Shoes.get(); t.disabled = true; st.textContent = '儲存中…'; try { await Shoes.save(list, { ...of, [id]: t.value }); st.textContent = '已改'; } catch (x) { st.textContent = '沒有存成功：' + why(x); } t.disabled = false; });
