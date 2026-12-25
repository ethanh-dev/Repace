/* Copyright (c) 2026 ethanh-dev. All rights reserved. See LICENSE. */
// ---------- 訓練完備度：Garmin's own score, in plain words ----------
// a health day holds rd (latest score), rm (score on waking), ra (when), rt (minutes left to recover), rf [[what, percent, G good / M so-so / P poor / V very good]]
const RL = [[95, '最佳', 'good', '狀態很好，重點課可以放心跑。'], [75, '高', 'good', '恢復得不錯，可以跑重點課。'], [50, '中等', '', '照課表跑就好，不要再加量。'], [25, '低', 'bad', '還沒恢復，休息或只跑輕鬆的。'], [0, '差', 'bad', '很疲勞，今天先休息。']], readyLv = v => RL.find(x => v >= x[0]);
const RF = { sl: '昨晚的睡眠', rt: '恢復時間', sh: '近幾天的睡眠', ld: '近期訓練量', hv: 'HRV', st: '近幾天的壓力' }, RW = { V: ['很好', 'good'], G: ['良好', 'good'], M: ['普通', ''], P: ['差', 'bad'] };
const readyNow = () => { const h = hdays().filter(d => d.rd != null), l = h[h.length - 1]; return l && todayT() - l.T <= 10 * DAY ? l : null; };
// the recovery clock keeps running after the last sync
const readyLeft = d => { const left = d.rt - (twNow() - Date.parse(d.ra + ':00Z')) / 6e4; return left > 30 ? Math.round(left / 60) : 0; };
const readyAt = d => { const t = new Date(Date.parse(d.ra + ':00Z') + d.rt * 6e4); return `${dayName(t.toISOString().slice(0, 10))} ${t.getUTCHours()} 點左右`; };
const readyDrag = d => { const q = (d.rf || []).filter(x => x[2] === 'P' || x[2] === 'M').sort((a, b) => a[1] - b[1]).slice(0, 2); return q.length ? `分數主要被${q.map(x => RF[x[0]]).join('和')}拉低。` : ''; };
CARDS.ready = { n: '訓練完備度', w: 1, h: () => {
  const d = readyNow(); if (!d) return ''; const [, n, k, tip] = readyLv(d.rd), old = d.T < todayT(), left = readyLeft(d);
  return `<div class="rdy"><div><b class="big">${d.rd}</b><span class="tag ${k || 'flat'}">${n}</span>${meter(d.rd / 100)}<p class="lede">${old ? md(d.T) + ' ' : ''}${d.ra.slice(11)} 的分數，滿分 100${d.rm != null && d.rm !== d.rd ? `，起床時 ${d.rm}` : ''}</p></div><div><p class="say">${old ? '這是之前的分數，先按同步。' : tip}</p><p class="lede">${readyDrag(d)}${left ? `身體還要約 ${left} 小時恢復，到${readyAt(d)}。` : '身體已經恢復完。'}</p></div></div><ul class="rf">${(d.rf || []).map(([i, p, w]) => `<li><span>${RF[i]}</span>${meter(p / 100)}<b class="${RW[w]?.[1] || ''}">${RW[w]?.[0] || '–'}</b></li>`).join('')}</ul>`; } };
CARDS.readyday = { n: '每天起床時的完備度', w: 1, h: () => `<p class="lede">最近 30 天。75 以上適合跑重點課，低於 25 該休息。</p>${box}`, d: r => { const h = hdays().filter(d => d.rm != null && d.T > todayT() - 30 * DAY); chart(X(r), { h: 230, step: DAY, y0: 0, y1: 100, label: '起床時的完備度', empty: '還沒有資料', ref: [{ y: 75, text: '' }, { y: 25, text: '' }], series: [{ kind: 'bar', color: 'var(--a)', pts: h.map(d => [d.T, d.rm, `<b>${d.rm}</b> ${readyLv(d.rm)[1]}<br>${md(d.T)}`]) }] }); } };
TILES.ready = { n: '訓練完備度', s: '今天適不適合練', g: '體能', to: 'fitness-ready', h: () => { const d = readyNow(); if (!d) return ''; const [, n, k] = readyLv(d.rd), left = readyLeft(d); return num(d.rd, '', `${d.T < todayT() ? md(d.T) + '，' : ''}${n}${left ? `，再 ${left} 小時恢復` : ''}`, k, meter(d.rd / 100)); } };

// ---------- 訓練狀態：what Garmin says the training is doing ----------
// tk status, ts since, tl [7-day load, from, to], tb [[kind, four-week load, from, to]]
const TS = { PRODUCTIVE: ['有成效', 'good', '體能在進步，照現在的方式練。'], PEAKING: ['巔峰', 'good', '狀態正好，適合跑出好成績。這種狀態撐不久。'], MAINTAINING: ['維持', '', '體能持平，沒有進步也沒有退步。'], RECOVERY: ['恢復中', '', '練得比較少，身體正在恢復。'], UNPRODUCTIVE: ['沒有成效', 'bad', '有在練，體能卻往下掉，可能是休息不夠。'], STRAINED: ['疲勞', 'bad', '恢復跟不上訓練，先減量。'], OVERREACHING: ['練過頭', 'bad', '負荷太高，先休息幾天。'], DETRAINING: ['體能下滑', 'bad', '練得太少，體能在往下掉。'], PAUSED: ['已暫停', '', '你在 Garmin 暫停了訓練狀態。'], NO_STATUS: ['還沒有狀態', '', '手錶要再多幾次紀錄才能判斷。'] }, tsOf = k => TS[k] || ['–', '', ''];
const TB = { low: ['低強度', '輕鬆跑、長跑'], high: ['高強度', '節奏、閾值'], an: ['無氧', '衝刺、短間歇'] };
const statusNow = () => { const h = hdays().filter(d => d.tk), l = h[h.length - 1]; return l && todayT() - l.T <= 10 * DAY ? l : null; };
// stretches of days with the same status, newest first
const statusRuns = () => { const o = []; for (const d of hdays().filter(d => d.tk && d.tk !== 'NO_STATUS')) { const p = o[o.length - 1]; if (p && p.k === d.tk) p.b = d.T; else o.push({ k: d.tk, a: d.T, b: d.T }); } return o.reverse(); };
const loadWord = ([v, a, b]) => v < a ? ['偏低', ''] : v > b ? ['偏高', 'bad'] : ['剛好', 'good'];
// a value on a track, with the part that suits marked
const range = (v, a, b) => { const m = Math.max(b * 1.25, v * 1.08); return `<div class="rng" aria-hidden="true"><s style="left:${(a / m * 100).toFixed(1)}%;width:${((b - a) / m * 100).toFixed(1)}%"></s><i style="left:${(v / m * 100).toFixed(1)}%"></i></div>`; };
CARDS.tstat = { n: '訓練狀態', h: () => {
  const d = statusNow(); if (!d) return ''; const [n, k, tip] = tsOf(d.tk), R = statusRuns();
  return `<p class="says ${k}">${n}</p><p class="lede">${d.T < todayT() ? md(d.T) + ' 的狀態。' : ''}${tip}</p>${R.length > 1 ? `<h3 style="margin-top:18px">最近的變化</h3><ul class="tsl">${R.slice(0, 6).map(r => `<li><span>${r.a === r.b ? md(r.a) : `${md(r.a)}–${md(r.b)}`}</span><b class="${tsOf(r.k)[1]}">${tsOf(r.k)[0]}</b></li>`).join('')}</ul>` : ''}`; } };
CARDS.tbal = { n: '練得均不均衡', h: () => {
  const q = hdays().filter(d => d.tb), d = q[q.length - 1]; if (!d || todayT() - d.T > 10 * DAY) return ''; const low = d.tb.filter(x => x[1] < x[2]).map(x => TB[x[0]][0]), hi = d.tb.filter(x => x[1] > x[3]).map(x => TB[x[0]][0]);
  return `<p class="lede">最近 4 週的負荷，淺色是適合的範圍。</p><ul class="tb">${d.tb.map(([i, v, a, b]) => { const w = v < a ? ['不足', ''] : v > b ? ['偏多', 'bad'] : ['剛好', 'good']; return `<li><b>${TB[i][0]}<small>${TB[i][1]}</small></b><b class="${w[1]}">${w[0]}</b>${range(v, a, b)}<small>${v}，適合 ${a}–${b}</small></li>`; }).join('')}</ul><p class="lede" style="margin-top:12px">${low.length || hi.length ? `${low.length ? low.join('、') + '練得比較少' : ''}${low.length && hi.length ? '，' : ''}${hi.length ? hi.join('、') + '練得比較多' : ''}。` : '三種都在適合的範圍。'}</p>`; } };
TILES.tstat = { n: '訓練狀態', s: '有成效、維持或練過頭', g: '體能', to: 'fitness-tstat', h: () => { const d = statusNow(); if (!d) return ''; const [n, k] = tsOf(d.tk), R = statusRuns()[0]; return `<b class="tv pn ${k}">${n}</b><span class="ts">${d.T < todayT() ? md(d.T) + '的狀態' : R ? `從 ${md(R.a)} 開始` : ''}${d.tl ? `<br>負荷${loadWord(d.tl)[0]}` : ''}</span>`; } };
TABS.ready = ['狀態', ['ready', 'tstat', 'tbal', 'readyday']];
// training load: Garmin's own numbers once the watch has two weeks of them, my estimate before that
const loadG = () => { const h = hdays().filter(d => d.tl); return h.length > 13 && todayT() - h[h.length - 1].T <= 10 * DAY ? h : null; }, loadOld = { c: CARDS.load, t: TILES.load.h };
CARDS.load = { n: '訓練負荷', w: 1, h: () => { const h = loadG(); if (!h) return loadOld.c.h(); const [v, a, b] = h[h.length - 1].tl, w = loadWord([v, a, b]); return `<p class="lede">線是最近 7 天的負荷，色帶是適合你的範圍。</p><div class="stats">${fig(v, '', `最近 7 天，<b class="${w[1]}" style="display:inline;font:inherit;font-weight:700">${w[0]}</b>`)}${fig(`${a}–${b}`, '', '適合的範圍')}</div>${box}`; }, d: r => { const h = loadG(); if (!h) return loadOld.c.d(r); chart(X(r), { h: 270, near: 'x', label: '訓練負荷', y0: 0, series: [{ kind: 'band', color: 'var(--a)', pts: h.map(d => [d.T, d.tl[1], null, null, d.tl[2]]) }, { kind: 'line', color: 'var(--b)', w: 2.5, pts: h.map(d => [d.T, d.tl[0], `<b>${d.tl[0]}</b> ${loadWord(d.tl)[0]}<br>${md(d.T)}，適合 ${d.tl[1]}–${d.tl[2]}`]) }] }); } };
TILES.load.h = () => { const h = loadG(); if (!h) return loadOld.t(); const l = h[h.length - 1].tl, w = loadWord(l); return num(l[0], '', `${w[0]}，適合 ${l[1]}–${l[2]}`, w[1] === 'bad' ? 'bad' : '', spark(h.slice(-42).map(d => d.tl[0]), { color: 'var(--b)' })); };

// ---------- 總覽的格子：every row is filled, whatever the person puts on it ----------
// 4 columns on a computer, 2 on a phone. A row that is not full stretches; a lone small tile at the end takes one from the row above.
function fitTiles(el) {
  if (!el) return; const cols = innerWidth > 860 ? 4 : 2, L = [...el.children].filter(x => x.classList.contains('tile')), u = x => x.classList.contains('all') ? cols : x.classList.contains('wide') ? 2 : 1, sum = r => r.reduce((a, x) => a + u(x), 0), rows = [];
  for (const x of L) { const r = rows[rows.length - 1]; if (r && sum(r) + u(x) <= cols) r.push(x); else rows.push([x]); }
  for (let i = rows.length - 1; i > 0; i--) { const r = rows[i], p = rows[i - 1]; if (cols === 4 && sum(r) === 1 && p.length > 2 && u(p[p.length - 1]) === 1) r.unshift(p.pop()); }
  for (const r of rows) for (const x of r) x.style.gridColumn = `span ${12 * u(x) / sum(r)}`;
}
matchMedia('(min-width:861px)').addEventListener('change', () => fitTiles($('.tiles')));
