// Everything computed from the stored runs and health days. No drawing here.
const E = RunEngine, DAY = 864e5;
const S = { runs: [], health: {}, segs: [], cfg: {}, state: {} };
const day = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)), iso = t => new Date(t).toISOString().slice(0, 10);
const todayT = () => { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
const med = a => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }, avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const mmss = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), q = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${q}` : `${m}:${q}`; };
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
// air temperature: the watch's own sensor, or stored daily weather for older phone runs
const temp = r => watch(r) ? r.tr?.tp : S.wx?.t?.[(r.T - day(S.wx.from)) / DAY];
// change per 4 weeks with heart rate (and temperature, when known) held equal; one row per run so long runs do not dominate
function hrTrend(rows) {
  const q = rows.filter(x => x.hr > 100); if (q.length < 7) return null; const t0 = q[0].T, span = (q[q.length - 1].T - t0) / DAY / 7; if (span < 3) return null;
  const tp = q.map(x => temp(x.r)), hot = q.length > 9 && tp.every(v => v != null), mt = hot ? avg(tp) : 0, X = q.map((x, i) => [1, x.hr - 150, (x.T - t0) / DAY / 28, ...(hot ? [tp[i] - mt] : [])]), f = E.ols(X, q.map(x => x.v)); if (!f) return null;
  return { per4: f.b[2], ci: 2.1 * f.se[2], hrk: f.b[1], t0, span, n: q.length, hot, sure: Math.abs(f.b[2]) > 2.1 * f.se[2], at: (T, hr) => f.b[0] + f.b[1] * (hr - 150) + f.b[2] * (T - t0) / DAY / 28 };
}
const segTrend = (seg, w) => hrTrend(byRun(efforts(seg)).filter(x => watch(x.r) === w).map(x => ({ ...x, v: x.med })));

// steady kilometres -> one pace/heart-rate point per run
const steady = () => memo('steady', () => gps().filter(r => r.tr.h && !HARD.test(r.a.lab || '')).map(r => {
  const k = E.kms(r.tr).filter((x, i) => i && !x.part && x.hr > 125 && x.hr < 180 && x.t - x.m < 15 && x.pace < 600); return k.length > 1 ? { r, T: r.T, v: avg(k.map(x => x.pace)), hr: avg(k.map(x => x.hr)), n: k.length } : null;
}).filter(Boolean));
const aeroTrend = w => memo('aero' + w, () => hrTrend(steady().filter(x => watch(x.r) === w)));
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
const weeks = () => memo('weeks', () => { const o = []; if (!jog().length) return o; const m = {}; for (const r of S.runs) { const k = mon(r.T), w = m[k] || (m[k] = { km: 0, n: 0, load: 0, z: [0, 0, 0, 0, 0], sec: 0, long: 0 }); if (isRun(r)) { w.km += (r.a.D || 0) / 1000; w.n++; w.sec += r.a.mv || r.a.du || 0; w.long = Math.max(w.long, (r.a.D || 0) / 1000); } w.load += trimp(r); zones(r).forEach((z, i) => w.z[i] += z); } for (let t = mon(jog()[0].T); t <= mon(todayT()); t += 7 * DAY) o.push({ T: t, ...(m[t] || { km: 0, n: 0, load: 0, z: [0, 0, 0, 0, 0], sec: 0, long: 0 }) }); return o; });
const zf = () => S.cfg.zones || [122, 136, 150, 164, 178];
function zones(r) { if (!r.tr || !r.tr.h) return r.a.z || [0, 0, 0, 0, 0]; const z = [0, 0, 0, 0, 0], f = zf(), t = r.tr; for (let i = 1; i < t.n; i++) { const h = t.h[i]; let k = 0; while (k < 4 && h >= f[k + 1]) k++; if (h >= 60) z[k] += Math.min(30, t.t[i] - t.t[i - 1]); } return z; }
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
// time gap along a segment between two efforts, metre by metre
function ghost(a, b) { const at = (e, d) => { const t = e.r.tr, D = t.d[e.s] + d * (e.D / 100); let j = e.s; while (j < e.e && t.d[j] < D) j++; const i = Math.max(e.s, j - 1), w = t.d[j] - t.d[i] || 1; const c = e.sec === e.t ? t.t : t.m; return c[i] + (c[j] - c[i]) * Math.min(1, Math.max(0, (D - t.d[i]) / w)) - c[e.s]; }; return Array.from({ length: 51 }, (_, i) => [i * 2, at(a, i * 2) - at(b, i * 2)]); }
const HR_REF = 150;
const hdays = () => memo('hd', () => { const n = iso(todayT()); return Object.keys(S.health).sort().map(d => { const h = { d, T: day(d), ...S.health[d] }; if (d === n) delete h.bh; return h; }); }); // today's body battery is still moving
const lastN = (k, n, off = 0) => { const e = todayT() - off * DAY; return hdays().filter(h => h[k] != null && h.T > e - n * DAY && h.T <= e).map(h => h[k]); };
const vo2 = () => memo('vo2', () => jog().filter(r => r.a.vo2).map(r => ({ T: r.T, v: r.a.vo2, r })));
