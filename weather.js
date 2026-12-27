/* Copyright (c) 2026 ethanh-dev. All rights reserved. See LICENSE. */
// ---------- 天氣：the next seven days hour by hour ----------
// Open-Meteo forecast. Only a position rounded to about 10 km is sent, never a route.
const Wx = {
  d: null, at: 0, err: '', busy: null,
  spot() { const r = gps().slice(-10), f = k => r.length ? med(r.map(x => x.tr[k][0])) / 1e5 : null; return [(f('la') ?? 22.6).toFixed(1), (f('lo') ?? 120.3).toFixed(1)]; },
  load() {
    if (Wx.d && Date.now() - Wx.at < 30 * 6e4) return Promise.resolve(); if (Wx.busy) return Wx.busy;
    try { const c = JSON.parse(localStorage.getItem('run-wx')); if (c && !Wx.d) { Wx.d = c.d; Wx.at = c.at; if (Date.now() - c.at < 30 * 6e4) return Promise.resolve(); } } catch { }
    const [a, b] = Wx.spot(); return Wx.busy = fetch(`https://api.open-meteo.com/v1/forecast?latitude=${a}&longitude=${b}&hourly=temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,uv_index&forecast_days=8&timezone=Asia%2FTaipei`, { signal: AbortSignal.timeout(20000) }).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(j => { if (!(j.hourly?.time?.length > 100)) throw new Error('資料不完整'); Wx.d = j.hourly; Wx.at = Date.now(); Wx.err = ''; try { localStorage.setItem('run-wx', JSON.stringify({ d: Wx.d, at: Wx.at })); } catch { } }).catch(e => { Wx.err = '讀不到最新預報'; throw e; }).finally(() => { Wx.busy = null; });
  },
};
const sky = c => c >= 95 ? '雷雨' : c >= 85 ? '雪' : c >= 80 ? '陣雨' : c >= 71 && c < 80 ? '雪' : c >= 61 ? '雨' : c >= 51 ? '毛毛雨' : c >= 45 ? '霧' : c === 3 ? '陰' : c ? '多雲' : '晴';
const WL = ['', '適合', '普通', '不建議'], WC = ['', 'good', 'warm', 'hot'];
function wxHours() {
  const D = Wx.d; if (!D) return []; const now = twNow(), cur = now.toISOString().slice(0, 13), out = [];
  D.time.forEach((t, i) => { if (t.slice(0, 13) < cur) return; const h = +t.slice(11, 13), n = i + 1 < D.time.length ? i + 1 : i; // rain is given for the hour that ends at the stamp, so this hour's rain and sky are on the next one
    const x = { t, day: t.slice(0, 10), h, c: Math.round(D.temperature_2m[i]), f: Math.round(D.apparent_temperature[i]), p: D.precipitation_probability[n] ?? 0, mm: D.precipitation[n] ?? 0, w: D.wind_speed_10m[i], uv: D.uv_index[i] ?? 0, code: D.weather_code[n] ?? D.weather_code[i] ?? 0 }; if (D.temperature_2m[i] == null) return;
    const bad = [], so = []; if (x.code >= 95) bad.push('雷雨'); if (x.mm >= .5 || x.p >= 60) bad.push('會下雨'); else if (x.mm >= .1 || x.p >= 30) so.push('可能下雨'); if (x.f >= 32) bad.push('太熱'); else if (x.f >= 27) so.push('偏熱'); if (x.f < 8) so.push('偏冷'); if (x.uv >= 8) bad.push('太曬'); else if (x.uv >= 5) so.push('曬'); if (x.w >= 35) bad.push('風太大'); else if (x.w >= 24) so.push('風大');
    x.k = bad.length ? 3 : so.length ? 2 : 1; x.why = [...bad, ...so]; out.push(x); });
  return out;
}
const wxDays = () => { const m = new Map(); for (const x of wxHours()) (m.get(x.day) || m.set(x.day, []).get(x.day)).push(x); return [...m].slice(0, 7).map(([d, l]) => ({ d, l, lo: Math.min(...l.map(x => x.c)), hi: Math.max(...l.map(x => x.c)), p: Math.max(...l.map(x => x.p)) })); };
const dayName = d => { const n = Math.round((Date.parse(d) - Date.parse(twNow().toISOString().slice(0, 10))) / DAY); return n === 0 ? '今天' : n === 1 ? '明天' : '週' + '日一二三四五六'[new Date(d + 'T00:00:00Z').getUTCDay()]; }, hh = h => String(h).padStart(2, '0') + ':00', mmT = v => v >= .05 ? `${v.toFixed(1)} mm` : '0';
let wxDay = '';
function weatherView() {
  main.innerHTML = `<div class="wrap"><div class="ptop"><h1>天氣</h1></div><p class="lede" id="wa" role="status">讀取中…</p></div><section><div class="wrap" id="wg"></div></section><section><div class="wrap" id="wd"></div></section>`;
  const draw = () => {
    if (!$('#wg')) return; const W = wxDays(); $('#wa').textContent = W.length ? `更新於 ${md(Wx.at + 8 * 36e5)} ${new Date(Wx.at).toTimeString().slice(0, 5)}${Wx.err ? '，' + Wx.err + '，先顯示上次的' : ''}` : Wx.err ? Wx.err + '，請稍後再試。' : '讀取中…';
    if (!W.length) { $('#wg').innerHTML = $('#wd').innerHTML = ''; $('#wg').parentNode.hidden = $('#wd').parentNode.hidden = true; return; } $('#wg').parentNode.hidden = $('#wd').parentNode.hidden = false; if (!W.some(x => x.d === wxDay)) wxDay = W[0].d;
    $('#wg').innerHTML = `<h2>未來 7 天</h2><p>一格是一小時，顏色看天氣適不適合跑。點一天看每小時。</p><div class="wk"><div class="wr hd" aria-hidden="true"><span></span><div class="cells">${[0, 6, 12, 18].map(h => `<i style="grid-column:${h + 1}/span 6">${h}</i>`).join('')}</div><span></span></div>${W.map(({ d, l, lo, hi, p }) => `<button class="wr" data-wd="${d}" aria-pressed="${d === wxDay}"><span><b>${dayName(d)}</b><small>${md(Date.parse(d))}</small></span><div class="cells">${[...Array(24).keys()].map(h => { const x = l.find(q => q.h === h); return `<i class="${x ? 'k' + x.k : 'gone'}"></i>`; }).join('')}</div><span><b>${lo}–${hi}°</b><small>降雨 ${p}%</small></span></button>`).join('')}</div>${legend([['var(--good)', '適合'], ['var(--warn)', '普通'], ['var(--hr)', '不建議']])}`;
    const { d, l, lo, hi, p } = W.find(x => x.d === wxDay), mm = l.reduce((a, x) => a + x.mm, 0);
    $('#wd').innerHTML = `<h2>${dayName(d)} ${md(Date.parse(d))}${d === W[0].d && l.length < 24 ? '，接下來' : ''}</h2><div class="stats">${fig(`${lo}–${hi}`, '°C', '氣溫')}${fig(mm.toFixed(1), 'mm', '總雨量')}${fig(p, '%', '最高降雨機率')}</div><div class="ch"><table class="wt"><thead><tr><th>時間</th><th class="t">天氣</th><th>氣溫</th><th>降雨機率</th><th>雨量</th><th class="hide">風速</th><th class="t">適合嗎</th></tr></thead><tbody>${l.map(x => `<tr><td>${hh(x.h)}</td><td class="t">${sky(x.code)}</td><td>${x.c}°<small>體感 ${x.f}°</small></td><td>${x.p}%</td><td>${mmT(x.mm)}</td><td class="hide">${Math.round(x.w)} km/h</td><td class="t"><b class="lv2 ${WC[x.k]}">${WL[x.k]}</b>${x.why.length ? `<small>${x.why.slice(0, 2).join('、')}</small>` : ''}</td></tr>`).join('')}</tbody></table></div><details><summary>怎麼判斷的</summary><p class="lede">不建議：雷雨、降雨機率 60% 以上、每小時雨量 0.5 mm 以上、體感 32°C 以上、紫外線 8 以上，或風速 35 km/h 以上。普通：降雨機率 30% 以上、有零星小雨、體感 27°C 以上或低於 8°C、紫外線 5 以上，或風速 24 km/h 以上。其他都算適合。</p><p class="lede" style="margin-top:8px">預報來自 Open-Meteo，越後面的日子越不準。</p></details>`;
  };
  $('#wg').onclick = e => { const b = e.target.closest('[data-wd]'); if (!b) return; wxDay = b.dataset.wd; draw(); $(`[data-wd="${wxDay}"]`)?.focus({ preventScroll: true }); const r = $('#wd').getBoundingClientRect(); if (r.top > innerHeight * .6) $('#wd').parentNode.scrollIntoView({ block: 'start' }); };
  const go2 = () => Wx.load().then(draw, draw); draw(); go2(); clearInterval(Wx.timer); Wx.timer = setInterval(() => { if (!$('#wg')) return clearInterval(Wx.timer); if (!document.hidden) go2(); }, 5 * 6e4);
}
// the next 24 hours
const weatherTile = () => { if (!Wx.d) { if (!Wx.asked) { Wx.asked = 1; const f = () => { const el = $('[data-tile=weather]'); if (el && !el.classList.contains('ed') && /^(#home)?$/.test(location.hash)) { const y = scrollY; route(); scrollTo(0, y); } }; Wx.load().then(f, () => { if (Wx.d) f(); else Wx.asked = 0; }); } return '<span class="ts">讀取中…</span>'; } const l = wxHours().slice(0, 24); return l.length ? num(l[0].c, '°C', `${sky(l[0].code)}，24 小時內降雨最高 ${Math.max(...l.map(x => x.p))}%`, '', `<div class="cells mini" aria-hidden="true">${l.map(x => `<i class="k${x.k}"></i>`).join('')}</div>`) : ''; };
