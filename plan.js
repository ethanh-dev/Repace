/* Copyright (c) 2026 ethanh-dev. All rights reserved. See LICENSE. */
// ---------- 課表：Garmin Coach, day by day ----------
// S.plan = { at, on, phases: [[from, to, key]], days: { date: [workout] }, runs: { run id: workout or 0 } }
// workout = { n: name, s: seconds, st: steps, key, done, rest, sp: not a run }; step = [kind, seconds, metres, target, low, high] or [times, [steps]]
const PHASE = { BASE: '基礎期', BUILD: '強化期', PEAK: '巔峰期', TAPER: '減量期', RECOVERY: '恢復期' }, STEP = { w: '暖身', i: '跑', r: '慢跑', e: '休息', c: '緩和' };
const Plan = {
  day: d => S.plan?.days?.[d] || [], of: r => S.plan?.runs?.[r.id] || null,
  flat: st => (st || []).flatMap(s => typeof s[0] === 'number' ? Array(Math.min(60, s[0])).fill(s[1]).flat() : [s]),
  sec: w => { const f = Plan.flat(w.st), t = f.reduce((a, s) => a + s[1], 0); return f.length && f.every(s => s[1]) ? t : w.s || 0; },
  goal: w => { const q = Plan.flat(w.st).filter(s => s[0] === 'i' && s[3]); if (!q.length) return null; const m = q.reduce((a, b) => b[1] + b[2] > a[1] + a[2] ? b : a); return q.every(s => s[3] === m[3] && s[4] === m[4] && s[5] === m[5]) ? m : null; },
  runsOn: d => jog().filter(r => r.a.s.slice(0, 10) === d),
};
const durT = s => { const m = Math.floor(Math.round(s) / 60), x = Math.round(s) % 60; return m ? `${m} 分${x ? ` ${x} 秒` : ''}` : `${x} 秒`; }, lenT = m => m >= 1000 ? `${+(m / 1000).toFixed(2)} 公里` : `${Math.round(m)} 公尺`;
const aim = s => s?.[3] === 'hr' ? `心率 ${s[4]}–${s[5]}` : s?.[3] === 'v' ? `配速 ${pc(1000 / s[5])}–${pc(1000 / s[4])}` : '';
const stepLi = (s, rep) => `<li><b>${rep && s[0] === 'i' ? '快跑' : STEP[s[0]] || '跑'}</b><span>${s[1] ? durT(s[1]) : s[2] ? lenT(s[2]) : '按下 Lap 鍵才結束'}</span><span>${aim(s)}</span></li>`;
const stepsHtml = st => `<ol class="steps">${st.map(s => typeof s[0] === 'number' ? `<li class="rep"><b>重複 ${s[0]} 次</b><ol>${s[1].map(x => stepLi(x, 1)).join('')}</ol></li>` : stepLi(s)).join('')}</ol>`;
// the shape of a workout: wider is longer, taller is harder
const shape = st => { const f = Plan.flat(st); if (f.length < 2) return ''; const H = s => s[0] === 'e' ? 14 : s[3] === 'hr' ? Math.max(20, Math.min(100, ((s[4] + s[5]) / 2 / LT() - .62) / .46 * 100)) : { w: 40, c: 40, r: 30 }[s[0]] || 80; return `<div class="shape" aria-hidden="true">${f.map(s => `<i class="${s[0] === 'i' ? '' : 'lo'}" style="flex-grow:${Math.max(20, s[1] || s[2] * .42 || 60)};height:${H(s).toFixed(0)}%"></i>`).join('')}</div>`; };
// did the main part of the run land in the target? Short repetitions end before the heart catches up, so those use the peak of each one
function hit(r, w) {
  const g = Plan.goal(w); if (!g) return null; const f = Plan.flat(w.st), one = f.every(s => s[0] === 'i'), l = (r.tr?.laps || []).filter(x => (x[4] === 5 || x[4] === 0) && x[2] > 60 && x[0] > 25), short = !one && g[1] > 0 && g[1] < 240;
  if (!one && !l.length) return null; const T = l.reduce((a, x) => a + x[0], 0);
  if (g[3] === 'v') { const p = one ? (r.a.mv || r.a.du) / r.a.D * 1000 : T / l.reduce((a, x) => a + x[1], 0) * 1000, a = Math.round(1000 / g[5]), b = Math.round(1000 / g[4]), n = Math.round(p); if (!(p > 100 && p < 1500)) return null; const [k, t] = n < a - 3 ? ['bad', `快 ${a - n} 秒`] : n > b + 3 ? ['flat', `慢 ${n - b} 秒`] : ['good', '達標']; return { v: pc(n), lo: pc(a), hi: pc(b), k, t, name: one ? '平均配速' : '主課平均配速', say: k === 'good' ? '配速達標' : k === 'bad' ? '比目標快' : '比目標慢' }; }
  const v = one ? r.a.hr : short ? avg(l.map(x => x[3])) : l.reduce((a, x) => a + x[2] * x[0], 0) / T; if (!v) return null;
  const n = Math.round(v), [k, t] = n > g[5] + 2 ? ['bad', `高 ${n - g[5]}`] : n < g[4] - 2 ? ['flat', `低 ${g[4] - n}`] : ['good', '達標']; return { v: n, lo: g[4], hi: g[5], k, t, name: one ? '平均心率' : short ? '每趟最高心率平均' : '主課平均心率', say: k === 'good' ? '心率達標' : k === 'bad' ? '心率比目標高' : '心率比目標低' };
}
// what each past day was meant to be: the workout inside the run itself first, then the stored plan
const planPast = () => memo('planPast', () => jog().map(r => ({ r, w: Plan.of(r) })).filter(x => x.w?.st?.length).reverse());
const planDays = () => { const t = todayT(); return [...Array(7).keys()].map(i => iso(t + i * DAY)).map(d => ({ d, l: Plan.day(d) })); };
// say so when the run was a quarter longer or shorter than asked
const off = (r, w) => { const s = Plan.sec(w), d = Math.round(((r.a.du || 0) - s) / 60); return s && Math.abs(d) >= 5 && Math.abs(d) * 60 > s * .25 ? `<small>${d > 0 ? '多' : '少'} ${Math.abs(d)} 分</small>` : ''; };
const minutes = w => { const s = Plan.sec(w); return s ? `${Math.round(s / 60)} 分` : ''; };
const ranToday = d => { const q = Plan.runsOn(d); return q.find(r => Plan.of(r)?.st?.length) || null; };
function planNext() { for (const { d, l } of planDays()) { if (ranToday(d)) continue; const w = l.find(x => !x.rest && !x.done); if (w) return { d, w }; } return null; }
const planTile = () => { if (!S.plan?.on) return S.plan ? '<span class="ts">目前沒有進行中的課表</span>' : ''; const x = planNext(); if (!x) return '<span class="ts">這幾天沒有排課</span>'; const g = Plan.goal(x.w); return `<b class="tv pn">${esc(x.w.n)}</b><span class="ts">${dayName(x.d)}，${minutes(x.w)}${g ? `<br>${aim(g)}` : ''}</span>${shape(x.w.st)}`; };
let planOpen = '';
function planView() {
  const P = S.plan; if (!P?.at) { main.innerHTML = '<div class="wrap"><div class="ptop"><h1>課表</h1></div><div class="card" style="margin-top:14px"><p>還沒有課表資料。</p><p class="lede">按一次「同步」，就會抓你的 Garmin Coach 課表。</p></div></div>'; return; }
  const n = iso(todayT()), ph = P.phases.find(x => x[0] <= n && x[1] >= n), D = P.on ? planDays() : [], past = planPast(), M = d => md(day(d));
  const row = ({ d, l }) => {
    const ran = ranToday(d), w = l.find(x => !x.rest) || null, head = `<span class="pd"><b>${dayName(d)}</b><small>${M(d)}</small></span>`;
    if (ran) return `<a class="pl" href="#${go(ran)}">${head}<span class="pw"><b>${esc(Plan.of(ran).n || w?.n || '跑步')}</b><small class="good">已完成，跑了 ${kmf(ran)} 公里</small></span></a>`;
    if (!w) return `<div class="pl rest">${head}<span class="pw"><b>${l.length ? '休息' : '還沒排'}</b></span></div>`;
    const g = Plan.goal(w), more = l.filter(x => !x.rest && x !== w);
    return `<details class="pl" data-pd="${d}" ${(planOpen || planNext()?.d) === d ? 'open' : ''}><summary>${head}<span class="pw"><b>${esc(w.n)}${w.key ? '<em>重點課</em>' : ''}</b><small>${minutes(w)}${g ? '，' + aim(g) : ''}${w.done ? '<br>Garmin 標記已完成' : ''}</small></span><span class="pt" data-best="${w.done || w.sp ? '' : d}"></span></summary><div class="pb">${w.st?.length ? shape(w.st) + stepsHtml(w.st) : '<p class="lede">Garmin 沒有給這堂課的分段內容。</p>'}${more.map(x => `<p><b>${esc(x.n)}</b>，${minutes(x)}</p>`).join('')}</div></details>`;
  };
  const len = x => (day(x[1]) - day(x[0])) / DAY + 1, H = past.map(({ r, w }) => ({ r, w, h: hit(r, w) }));
  main.innerHTML = `<div class="wrap"><div class="ptop"><h1>課表</h1></div><p class="lede">Garmin Coach 會依你的狀況每天調整，同步後就是最新的。更新於 ${new Date(P.at).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}。</p></div>${P.on ? `<section><div class="wrap"><h2>未來 7 天</h2><p>點一堂課看內容。右邊是那天天氣最適合跑的時間。</p><div class="pls">${D.map(row).join('')}</div></div></section>` : '<section><div class="wrap"><h2>目前沒有進行中的課表</h2><p>在 Garmin Connect 開始新的 Coach 計畫後，同步就會出現。</p></div></section>'}${P.on && P.phases.length ? `<section><div class="wrap"><h2>${ph ? `現在是${PHASE[ph[2]] || '訓練期'}` : '訓練階段'}</h2><p>${ph ? `到 ${M(ph[1])}，還有 ${Math.round((day(ph[1]) - todayT()) / DAY)} 天。` : ''}</p><div class="phs">${P.phases.map(x => `<div class="${x === ph ? 'on' : x[1] < n ? 'past' : ''}" style="flex-grow:${len(x)}"><i${x === ph ? ` style="--p:${((todayT() - day(x[0])) / DAY + 1) / len(x) * 100}%"` : ''}></i><b>${PHASE[x[2]] || '訓練期'}</b><small>${M(x[0])} 起</small></div>`).join('')}</div></div></section>` : ''}<section><div class="wrap"><h2>跑過的課</h2><p>預定和實際跑的差多少。</p><div id="ph"></div></div></section>`;
  let all = false; const hist = () => { $('#ph').innerHTML = H.length ? `<div class="ch"><table class="wt"><thead><tr><th>日期</th><th class="t">課</th><th>預定</th><th>實際</th><th>強度</th></tr></thead><tbody>${(all ? H : H.slice(0, 10)).map(({ r, w, h }) => `<tr data-go="${go(r)}"><td>${r.a.s.slice(5, 10).replace('-', '/')}</td><td class="t">${esc(w.n || '自訂課')}</td><td>${minutes(w) || '–'}</td><td>${Math.round((r.a.du || 0) / 60)} 分${off(r, w)}</td><td>${h ? `<b class="${h.k}">${h.t}</b><small>${h.v}／${h.lo}–${h.hi}</small>` : '–'}</td></tr>`).join('')}</tbody></table></div>${!all && H.length > 10 ? `<button class="btn" id="pm2" style="margin-top:14px">顯示全部 ${H.length} 堂</button>` : ''}<details><summary>強度怎麼看</summary><p class="lede">小字是你跑出來的數字和目標範圍，大多是心率，少數課是配速。一般的課看主課的平均心率，不算暖身和緩和。每趟不到 4 分鐘的間歇，看每趟最高心率的平均，因為心率要一段時間才會升上來。差 2 下以內算達標，配速是 3 秒。</p></details>` : '<p class="none">還沒有照課表跑的紀錄。</p>'; const b = $('#pm2'); if (b) b.onclick = () => { all = true; hist(); }; }; hist();
  main.querySelectorAll('[data-pd]').forEach(x => x.ontoggle = () => { if (x.open) planOpen = x.dataset.pd; });
  const best = () => { const W = wxDays(); main.querySelectorAll('[data-best]').forEach(el => { const b = W.find(x => x.d === el.dataset.best)?.best; el.innerHTML = !b ? '' : b.k < 3 ? `<b>${hh(b.h)}</b><small>${b.c}°</small>` : '<b>–</b><small>天氣差</small>'; }); }; best(); Wx.load().then(best, best);
}
// on a run's own page: the workout it was made from
const runPlan = r => { const w = Plan.of(r); if (!w?.st?.length) return ''; const h = hit(r, w); return `<section><div class="wrap"><h2>這次的課：${esc(w.n || '自訂課')}</h2>${h ? `<p><span class="tag ${h.k}">${h.say}</span>，${h.name} ${h.v}，目標 ${h.lo}–${h.hi}</p>` : ''}${shape(w.st)}${stepsHtml(w.st)}</div></section>`; };
