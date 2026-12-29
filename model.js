/* Copyright (c) 2026 ethanh-dev. All rights reserved. See LICENSE. */
// Everything computed from the stored runs and health days. No drawing here.
const E = RunEngine, DAY = 864e5;
const S = { runs: [], health: {}, segs: [], cfg: {}, state: {} };
const day = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)), iso = t => new Date(t).toISOString().slice(0, 10);
const todayT = () => { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
const med = a => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }, avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const mmss = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), q = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${q}` : `${m}:${q}`; };
const wkd = t => '週' + '日一二三四五六'[new Date(typeof t === 'string' ? day(t) : t).getUTCDay()], wkt = t => `<span class="wkd">${wkd(t)}</span>`;
const md = t => { const d = new Date(t); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
const isRun = r => /running/.test(r.a.ty || ''), watch = r => r.a.man === 'GARMIN';
const HARD = /VO2MAX|ANAEROBIC|SPEED/;

function setRuns(list) {
  S.runs = list.map(r => ({ id: String(r.id), a: r.a, k: r.k, T: day(r.a.s), get tr() { const v = this.k ? E.expand(this.k) : null; Object.defineProperty(this, 'tr', { value: v }); return v; } })).sort((x, y) => x.a.s < y.a.s ? -1 : 1);
  S.memo = {};
}
const memo = (k, f) => S.memo[k] !== undefined ? S.memo[k] : S.memo[k] = f();
const jog = () => memo('jog', () => S.runs.filter(isRun)), gps = () => memo('gps', () => jog().filter(r => r.tr));

// One row per effort on a segment, oldest first
const efforts = seg => memo('ef' + seg.id, () => { seg.stops = 0; // laps: skip any with a stop over 30 s. Streets have traffic lights, so those use moving time
  if (!gps().length) return []; gps()[0].tr; const g = E.segFromDoc(seg), o = []; for (const r of gps()) E.matchAny(r.tr, g).forEach((e, i) => seg.loop && e.t - e.m > 30 ? seg.stops++ : o.push({ ...e, r, i, T: r.T, sec: seg.loop ? e.t : e.m, pace: (seg.loop ? e.t : e.m) / seg.ref * 1000 })); return o; });
const byRun = ef => { const m = new Map(); for (const e of ef) { if (!m.has(e.r)) m.set(e.r, []); m.get(e.r).push(e); } return [...m].map(([r, l]) => ({ r, T: r.T, l, med: med(l.map(e => e.sec)), best: Math.min(...l.map(e => e.sec)), hr: avg(l.filter(e => e.hr).map(e => e.hr)) })); };
// how muggy it was: mean of air temperature and dew point
const heat = r => r.a.wx ? (r.a.wx[0] + r.a.wx[1]) / 2 : null;
// air temperature: the watch's own sensor, or stored daily weather for older phone runs
const temp = r => watch(r) ? r.tr?.tp : S.wx?.t?.[(r.T - day(S.wx.from)) / DAY];
// change per 4 weeks with heart rate (and temperature, when known) held equal; one row per run so long runs do not dominate
function hrTrend(rows) {
  const q = rows.filter(x => x.hr > 100); if (q.length < 7) return null; const t0 = q[0].T, span = (q[q.length - 1].T - t0) / DAY / 7; if (span < 3) return null;
  const wx = q.every(x => x.r.a.wx), tp = q.map(x => wx ? heat(x.r) : temp(x.r)), hot = q.length > 9 && tp.every(v => v != null), mt = hot ? avg(tp) : 0, X = q.map((x, i) => [1, x.hr - 150, (x.T - t0) / DAY / 28, ...(hot ? [tp[i] - mt] : [])]), f = E.ols(X, q.map(x => x.v)); if (!f) return null;
  return { per4: f.b[2], ci: 2.1 * f.se[2], hrk: f.b[1], t0, span, n: q.length, hot, sure: Math.abs(f.b[2]) > 2.1 * f.se[2], at: (T, hr) => f.b[0] + f.b[1] * (hr - 150) + f.b[2] * (T - t0) / DAY / 28 };
}
const segTrend = (seg, w) => hrTrend(byRun(efforts(seg)).filter(x => watch(x.r) === w).map(x => ({ ...x, v: x.med })));

// steady kilometres -> one pace/heart-rate point per run
const steady = () => memo('steady', () => gps().filter(r => r.tr.h && !HARD.test(r.a.lab || '')).map(r => {
  const k = E.kms(r.tr).filter((x, i) => i && !x.part && x.hr > 125 && x.hr < 180 && x.t - x.m < 15 && x.pace < 600); return k.length > 1 ? { r, T: r.T, v: avg(k.map(x => x.pace)), hr: avg(k.map(x => x.hr)), n: k.length } : null;
}).filter(Boolean));
const aeroTrend = w => memo('aero' + w, () => hrTrend(steady().filter(x => watch(x.r) === w)));
const era = () => memo('era', () => steady().filter(x => watch(x.r)).length > 3); // use the watch once it has enough runs
// pace this run would have had at the reference heart rate
const atHR = (x, hr) => { const f = aeroTrend(watch(x.r)); return x.v + (f && f.hrk < 0 ? f.hrk : -3) * (hr - x.hr); };

const DIST = [[400, '400 m'], [1000, '1 km'], [3000, '3 km'], [5000, '5 km'], [10000, '10 km'], [15000, '15 km'], [21000, '21 km']];
const bests = L => memo('b' + L, () => gps().map(r => { const b = E.best(r.tr, L); return b && b.t / L * 1000 > 200 ? { r, T: r.T, t: b.t, ...b } : null; }).filter(Boolean));
function predict(m, since = 75) {
  let o = null; const from = todayT() - since * DAY; for (const [L] of DIST) if (L >= Math.max(3000, Math.min(5000, m / 3))) for (const b of bests(L)) if (b.T >= from) { const t = b.t * (m / L) ** 1.06; if (!o || t < o.fast) o = { fast: t, slow: b.t * (m / L) ** 1.1, from: b, L }; } return o;
}

// training load: heart-rate weighted minutes (Banister); runs without heart rate use the typical rate
function trimp(r) {
  const max = S.cfg.hrmax || 190, rest = 50, f = h => { const x = Math.max(0, Math.min(1, (h - rest) / (max - rest))); return x * .64 * Math.exp(1.92 * x); };
  if (r.tr && r.tr.h) { let s = 0; const t = r.tr; for (let i = 1; i < t.n; i++) if (t.h[i] > 60) s += Math.min(60, t.t[i] - t.t[i - 1]) / 60 * f(t.h[i]); return s; }
  return (r.a.mv || r.a.du || 0) / 60 * (r.a.hr ? f(r.a.hr) : isRun(r) ? f(160) : f(105));
}
const loadDays = () => memo('load', () => {
  if (!S.runs.length) return []; const m = {}; for (const r of S.runs) m[r.T] = (m[r.T] || 0) + trimp(r); let c = 0, a = 0; const o = [], end = todayT();
  for (let t = S.runs[0].T; t <= end; t += DAY) { const x = m[t] || 0; c += (x - c) / 42; a += (x - a) / 7; o.push({ T: t, x, fit: c, fat: a }); } return o;
});
const mon = t => t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;
// time spent easy / steady / hard, split at 89% and 95% of the lactate threshold heart rate
const LT = () => S.cfg.lthr || 174, CUT = () => [Math.round(LT() * .89), Math.round(LT() * .95)];
function levels(r) { const z = [0, 0, 0], t = r.tr, [a, b] = CUT(); if (!t || !t.h) return z; for (let i = 1; i < t.n; i++) if (t.h[i] >= 60) z[t.h[i] < a ? 0 : t.h[i] < b ? 1 : 2] += Math.min(30, t.t[i] - t.t[i - 1]); return z; }
const weeks = () => memo('weeks', () => { const o = []; if (!jog().length) return o; const m = {}, nw = () => ({ km: 0, sec: 0, n: 0, z: [0, 0, 0], long: 0 }); for (const r of jog()) { const w = m[mon(r.T)] ||= nw(), k = (r.a.D || 0) / 1000; w.km += k; w.sec += r.a.du || 0; w.n++; w.long = Math.max(w.long, k); levels(r).forEach((v, i) => w.z[i] += v); } for (let t = mon(jog()[0].T); t <= mon(todayT()); t += 7 * DAY) o.push({ T: t, ...(m[t] || nw()) }); return o; });
// second half vs first half, speed per heartbeat
function drift(r) { const t = r.tr; if (!t || !t.h || t.d[t.n - 1] < 7000) return null; let s = 0; while (t.d[s] < 1000) s++; const H = (t.d[s] + t.d[t.n - 1]) / 2; let m = s; while (t.d[m] < H) m++; const a = E.effort(t, s, m), b = E.effort(t, m, t.n - 1); return a.hr && b.hr ? { p: (1 - (1 / b.pace / b.hr) / (1 / a.pace / a.hr)) * 100, a, b } : null; }
// quality sessions: merge back-to-back work laps into repetitions
function reps(r) {
  const l = r.tr?.laps; if (!l || !l.some(x => x[4] === 4 || x[4] === 1 || x[4] === 2)) return null; const o = []; let c = null;
  for (const x of l) { if (x[4] === 5 || x[4] === 0) { if (!c) o.push(c = { t: 0, d: 0, h: 0, mx: 0 }); c.t += x[0]; c.d += x[1]; c.h += x[2] * x[0]; c.mx = Math.max(c.mx, x[3]); } else c = null; }
  const q = o.filter(x => x.t > 25 && x.d > 60 && x.d / x.t > 2.2).map(x => ({ t: x.t, d: x.d, pace: x.t / x.d * 1000, hr: x.h / x.t, mx: x.mx })); if (q.length < 2) return null;
  const T = q.reduce((a, x) => a + x.t, 0), D = q.reduce((a, x) => a + x.d, 0); return { r, q, pace: T / D * 1000, hr: q.reduce((a, x) => a + x.hr * x.t, 0) / T, len: med(q.map(x => x.t)), fade: q[q.length - 1].pace - q[0].pace };
}
const sessions = () => memo('sess', () => jog().map(reps).filter(Boolean));
// how this run compares with the previous steady runs at the same heart rate
function grade(r) { const q = steady(), i = q.findIndex(x => x.r === r); if (i < 0) return null; const p = q.slice(0, i).filter(x => watch(x.r) === watch(r)).slice(-6); if (p.length < 4) return null; const v = atHR(q[i], HR_REF), m = med(p.map(x => atHR(x, HR_REF))); return { diff: v - m, v, m, n: p.length }; }
// what was different that day. k: 'hurt' or 'help'. Only things actually measured.
function factors(r) {
  const o = [], add = (k, t) => o.push({ k, t }), i = jog().indexOf(r), prev = jog().slice(Math.max(0, i - 10), i), h = S.health[iso(r.T)] || {}, near = k => hdays().filter(d => d[k] != null && d.T < r.T && d.T >= r.T - 28 * DAY).map(d => d[k]);
  const H = heat(r), pH = prev.map(heat).filter(v => v != null); if (H != null && pH.length > 4) { const d = H - med(pH), s = `${Math.round(r.a.wx[0])}°C，濕度 ${Math.round(r.a.wx[2])}%`; if (d > 1.5) add('hurt', `天氣較悶熱（${s}）`); else if (d < -1.5) add('help', `天氣較涼爽（${s}）`); }
  if (r.a.wx?.[3] > 20) add('hurt', `風大（每小時 ${Math.round(r.a.wx[3])} 公里）`); if (r.a.wx?.[4] > 1) add('hurt', '下雨');
  if (h.sl) { const t = (h.sl / 60).toFixed(1); if (h.sl < 330) add('hurt', `前一晚只睡 ${t} 小時`); else if (h.sl >= 420) add('help', `前一晚睡了 ${t} 小時`); }
  if (h.hrv && h.hl && h.hrv < h.hl) add('hurt', `HRV ${h.hrv}，低於平常範圍`); const rh = near('rhr'); if (h.rhr && rh.length > 7 && h.rhr - med(rh) >= 4) add('hurt', `靜止心率比平常高 ${Math.round(h.rhr - med(rh))}`);
  const L = loadDays().find(x => x.T === r.T - DAY), last = jog()[i - 1], gap = last ? (r.T - last.T) / DAY : 0; if (L && L.fit > 8) { const q = L.fat / L.fit; if (q > 1.35) add('hurt', '前一週練得比平常多'); } if (last && gap <= 1 && last.a.D > 12000) add('hurt', '前一天剛跑長距離'); else if (gap >= 4) add(gap > 9 ? 'hurt' : 'help', `休息了 ${Math.round(gap)} 天`);
  const pd = prev.map(x => x.a.D).filter(Boolean); if (pd.length > 4 && r.a.D > 1.7 * med(pd)) add('hurt', '距離比平常長很多'); return o;
}
// one plain verdict for a run: [tone, tag, sentence]
function story(r) {
  const g = grade(r), q = reps(r), F = factors(r), bad = F.filter(f => f.k === 'hurt').map(f => f.t.replace(/（.*/, '')), good = F.filter(f => f.k === 'help').map(f => f.t.replace(/（.*/, '')), li = a => a.slice(0, 2).join('、');
  if (g) { const n = Math.abs(Math.round(g.diff)), base = `同心率下，每公里比前 ${g.n} 次${g.diff < 0 ? '快' : '慢'} ${n} 秒`;
    if (n < 8) return { k: 'flat', tag: '和平常差不多', text: `同心率下，配速和前 ${g.n} 次幾乎一樣${bad.length ? `。${li(bad)}，能維持算不錯` : ''}。`, F };
    if (g.diff < 0) return { k: 'good', tag: '比平常好', text: `${base}${bad.length ? `，而且當天${li(bad)}，是好訊號` : good.length ? `。${li(good)}，條件也有幫忙` : ''}。`, F };
    return { k: 'bad', tag: '比平常吃力', text: `${base}${bad.length ? `，可能和${li(bad)}有關` : '。天氣、睡眠和負荷都看不出原因，單次起伏不用太在意'}。`, F }; }
  if (q) { const s = sessions(), i = s.findIndex(x => x.r === r), p = s.slice(0, i).reverse().find(x => Math.abs(x.len / q.len - 1) < .25); return { k: p && q.pace < p.pace - 5 ? 'good' : 'flat', tag: '間歇課', text: `${q.q.length} 趟，平均 ${mmss(q.pace)}/km${p ? `，比 ${md(p.r.T)} 類似的課${q.pace < p.pace ? '快' : '慢'} ${Math.abs(Math.round(q.pace - p.pace))} 秒` : ''}${q.fade > 25 ? '。後面掉速較多，第一趟可以收一點' : ''}。`, F }; }
  return F.length ? { k: 'flat', tag: '當天狀況', text: '這次沒有足夠的穩定段可以和平常比。', F } : null;
}
// the last 28 days against the 28 before
function periods() {
  return memo('per', () => { const e = todayT() + DAY, P = [[e - 28 * DAY, e], [e - 56 * DAY, e - 28 * DAY]].map(([a, b]) => { const R = jog().filter(r => r.T >= a && r.T < b), st = steady().filter(x => x.T >= a && x.T < b && watch(x.r) === era()).map(x => atHR(x, HR_REF)), z = [0, 0, 0], hv = k => { const v = hdays().filter(d => d.T >= a && d.T < b && d[k] != null).map(d => d[k]); return v.length > 6 ? avg(v) : null; }; for (const r of R) levels(r).forEach((v, i) => z[i] += v); const t = z[0] + z[1] + z[2]; return { n: R.length / 4, km: R.reduce((x, r) => x + r.a.D / 1000, 0) / 4, long: Math.max(0, ...R.map(r => r.a.D / 1000)), hard: t ? z[2] / t * 100 : null, easy: t ? z[0] / t * 100 : null, sl: hv('sl'), hrv: hv('hrv'), rhr: hv('rhr'), st }; });
    const [x, y] = P; let d = null; if (x.st.length > 3 && y.st.length > 3) { const v = a => { const m = avg(a); return a.reduce((s, q) => s + (q - m) ** 2, 0) / (a.length - 1) / a.length; }; d = { diff: avg(x.st) - avg(y.st), ci: 2.1 * Math.sqrt(v(x.st) + v(y.st)) }; d.sure = Math.abs(d.diff) > d.ci; } return { now: x, was: y, d }; });
}
// time gap along a segment between two efforts, metre by metre
function ghost(a, b) { const at = (e, d) => { const t = e.r.tr, D = t.d[e.s] + d * (e.D / 100); let j = e.s; while (j < e.e && t.d[j] < D) j++; const i = Math.max(e.s, j - 1), w = t.d[j] - t.d[i] || 1; const c = e.sec === e.t ? t.t : t.m; return c[i] + (c[j] - c[i]) * Math.min(1, Math.max(0, (D - t.d[i]) / w)) - c[e.s]; }; return Array.from({ length: 51 }, (_, i) => [i * 2, at(a, i * 2) - at(b, i * 2)]); }
const HR_REF = 150;
const hdays = () => memo('hd', () => { const n = iso(todayT()); return Object.keys(S.health).sort().map(d => { const h = { d, T: day(d), ...S.health[d] }; if (d === n) delete h.bh; return h; }); }); // today's body battery is still moving
const lastN = (k, n, off = 0) => { const e = todayT() - off * DAY; return hdays().filter(h => h[k] != null && h.T > e - n * DAY && h.T <= e).map(h => h[k]); };
const vo2 = () => memo('vo2', () => jog().filter(r => r.a.vo2).map(r => ({ T: r.T, v: r.a.vo2, r })));

// seconds as 3 時 48 分
const hrs = s => { const m = Math.round(s / 60), h = Math.floor(m / 60); return h ? `${h} 時 ${m % 60} 分` : `${m} 分`; };
