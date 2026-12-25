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
TABS.ready = ['完備度', ['ready', 'readyday']];
