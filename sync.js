/* Copyright (c) 2026 ethanh-dev. All rights reserved. See LICENSE. */
// Talks to the local Garmin server through the Claude desktop app and stores results in the page's database.
const HOST = 'host:garmin', FOLDER = '~/garmin-data/activities/';
const Sync = { mcp: null, db: null, desk: null, busy: false, log: [], hostOk: null, last: null };
const say = (t, k = '') => { Sync.log.unshift({ t, k, at: new Date() }); Sync.log.length = Math.min(60, Sync.log.length); document.dispatchEvent(new Event('sync')); };
const WHY = { server_not_connected: '這裡連不到電腦上的 Garmin。請在電腦的 Claude 桌面版打開這個網站。', not_in_manifest: '你沒有允許這個網站使用 Garmin。', approval_required: '需要你允許這個網站使用 Garmin，再按一次同步就會詢問。', cancelled: '你取消了這次連線。', rate_limited: '抓太快了，等一下再試。', held_export: '這個畫面不能連 Garmin。', not_granted: '這個畫面不能連 Garmin。', capability_disabled: '這個畫面不能連 Garmin。' };
const why = e => WHY[e?.code] || e?.message || String(e);
async function tool(name, input) {
  for (let n = 0; ; n++) try {
    const r = await Sync.mcp.callTool(HOST, name, input); let p = r.payload; if (typeof p === 'string') { try { p = JSON.parse(p); } catch { } }
    if (p && p.error) throw Object.assign(new Error(`Garmin 工具回報錯誤：${p.detail || p.error}`), { code: 'garmin' }); return p;
  } catch (e) { if (n || !e.retryable) throw e; await new Promise(k => setTimeout(k, Math.min(e.retryAfterMs || 2500, 20000))); }
}
const same = (a, b) => { const f = o => JSON.stringify(Object.keys(o).sort().map(k => [k, o[k]])); return a && b && f(a) === f(b); };
const plus = (d, n) => iso(day(d) + n * DAY);
const localToday = () => iso(todayT());

async function fromDisk(path) { const u = await Sync.desk.fs.readFile(path); return E.trackFromZip(u instanceof Uint8Array ? u : new Uint8Array(u)); }
// The button. On the computer it pulls from Garmin; anywhere else it asks the computer to do it.
// On its own when the site is opened or comes back to the front: first what another device or the schedule already saved, then a check with Garmin.
// Remembered between visits, because every check uses a minute of GitHub's free time.
const AUTO = 10 * 6e4;
async function autoPwa(gap = AUTO) {
  if (!window.PWA || !PWA.cfg.on || !Sync.db || Sync.busy || document.hidden || !navigator.onLine) return; let at = 0; try { at = +localStorage.getItem('run-pwa:auto') || 0; } catch { }
  const now = Date.now(); if (now - at < gap || now - Date.parse(S.state.last || 0) < gap) return; try { localStorage.setItem('run-pwa:auto', now); } catch { return; }
  Sync.silent = true; await syncPwa(true); Sync.silent = false;
}
async function syncPwa(auto) {
  Sync.busy = true; const n = S.runs.length;
  try { const fresh = await PWA.sync(say, auto); if (fresh || !auto) await loadAll(); const d = S.runs.length - n; if (auto && d > 0) Sync.silent = false; say(d > 0 ? `新增 ${d} 筆活動` : '已是最新，沒有新的活動', 'ok'); if (d > 0) await maybeRediscover(); }
  catch (e) { if (auto && !e.offline && !/^GitHub 回應/.test(e.message)) Sync.silent = false; say(e.message, 'bad'); } finally { Sync.busy = false; document.dispatchEvent(new Event('sync')); }
}
async function syncButton() { if (Sync.busy) return; if (window.PWA) { if (!Sync.db) { location.hash = 'settings'; return; } return syncPwa(); } if (!Sync.db) { say('還沒連上資料庫，請稍等再按。', 'bad'); return; } if (Sync.mcp && Sync.hostOk !== false) await syncNow(); else await askComputer(); }
async function askComputer() {
  Sync.busy = true; const at = new Date().toISOString(); say('通知電腦去抓 Garmin 資料…');
  try {
    await Sync.db.doc('config/ask').set({ at }); let done = false;
    for (let i = 0; i < 45 && !done; i++) { await new Promise(k => setTimeout(k, 4000)); const d = (await Sync.db.doc('config/state').get()).data() || {}; if (d.last > at) done = true; else if (i === 5 && !(d.seenAsk >= at)) break; }
    if (done) { await loadAll(); say('同步完成', 'ok'); } else say('電腦沒有回應。請在電腦上打開「Repace」app，再按一次。', 'bad');
  } catch (e) { say('沒有送出：' + why(e), 'bad'); } finally { Sync.busy = false; document.dispatchEvent(new Event('sync')); }
}
let answered = '';
function listenForAsk() { Sync.db.doc('config/ask').onSnapshot(async s => { const at = s.data()?.at; if (!at || at === answered || Sync.busy || !Sync.mcp || Sync.hostOk === false || Date.now() - new Date(at) > 18e4 || (S.state.last || '') > at) return; answered = at; if (!Sync.desk?.fs && !Sync.hostOk) return; S.state.seenAsk = at; await Sync.db.doc('config/state').set({ ...S.state }).catch(() => { }); syncNow({ quiet: true }); }, () => { }); }
async function syncNow({ quiet } = {}) {
  if (Sync.busy || !Sync.db || !Sync.mcp) return; let remote = false;
  Sync.busy = true; let added = 0, gpsN = 0, wait = 0, fail = 0; document.dispatchEvent(new Event('sync'));
  try {
    const have = new Map(S.runs.map(r => [r.id, r])), end = localToday(); let from = S.runs.length ? plus(S.runs[S.runs.length - 1].a.s, -6) : '2026-01-01';
    if (S.state.last && S.state.last.slice(0, 10) < from) from = plus(S.state.last, -2);
    say(`抓取 ${from} 之後的活動…`); const got = [];
    for (let a = from; a <= end; a = plus(a, 31)) { const b = plus(a, 30) < end ? plus(a, 30) : end; let r; for (let i = 0; i < 6; i++) { r = await tool('search_activities', { start_date: a, end_date: b, max_results: 100, detail: true }); if (!r || !r.partial) break; } if (Array.isArray(r?.activities)) got.push(...r.activities); }
    Sync.hostOk = true;
    for (const x of got) { const a = E.normAct(x), id = String(a.id), old = have.get(id); if (!a.s || (old && same(old.a, a))) continue; const doc = { a }; if (old?.k) doc.k = old.k; await Sync.db.doc('runs/' + id).set(JSON.parse(JSON.stringify(doc))); have.set(id, { id, ...doc }); if (!old) { added++; say(`新活動：${a.s.slice(0, 16)} ${a.n || ''}`, 'ok'); } }
    // GPS files: Garmin server saves them to disk, the installed app reads them
    const need = [...have.values()].filter(r => /running/.test(r.a.ty || '') && !r.k && !r.a.nogps && (r.a.D || 0) > 300);
    let fsOk = !!Sync.desk?.fs; // never pop the file permission dialog from a background sync
    if (fsOk && quiet && await Sync.desk.permissions.state('full-access').catch(() => '') !== 'granted') fsOk = false;
    for (const r of need) { const p = FOLDER + `activity-${r.id}.zip`; let k = null;
      try {
        let there = false; if (fsOk) there = await Sync.desk.fs.exists(p);
        if (!there) { const d = await tool('download_activity', { activity_id: Number(r.id) }); if (!d?.saved_to) throw new Error('Garmin 沒有回傳檔案'); }
        if (!fsOk) { wait++; continue; }
        k = await fromDisk(p); await Sync.db.doc('runs/' + r.id).set(JSON.parse(JSON.stringify(k ? { a: r.a, k } : { a: { ...r.a, nogps: 1 } }))); if (k) { gpsN++; say(`讀取路線：${r.a.s.slice(0, 10)}`, 'ok'); }
      } catch (e) { fail++; say(`${r.a.s.slice(0, 10)} 的路線沒讀到：${why(e)}`, 'bad'); if (/^(EPERM|ENOTSUP)/.test(e.message || '')) break; }
    }
    await syncHealth(end);
    const last = new Date().toISOString(); await Sync.db.doc('config/state').set({ ...S.state, last }); S.state = { ...S.state, last };
    say(!added && !gpsN && !wait && !fail ? '已是最新，沒有新的活動' : `完成：新增 ${added} 筆活動、${gpsN} 條路線${wait ? `；${wait} 條 GPS 路線要在電腦 app 裡才讀得到` : ''}${fail ? `；${fail} 條失敗` : ''}`, fail ? 'bad' : 'ok');
    if (added || gpsN) { await loadAll(); await maybeRediscover(); }
    else if (!quiet) await loadAll();
  } catch (e) { if (['server_not_connected', 'held_export', 'not_granted', 'capability_disabled'].includes(e?.code)) { Sync.hostOk = false; remote = !quiet; if (quiet) return; } else say(why(e), 'bad'); }
  finally { Sync.busy = false; document.dispatchEvent(new Event('sync')); }
  if (remote) await askComputer();
}
async function syncHealth(end) {
  const ds = Object.keys(S.health).sort(); let from = ds.length ? plus(ds[ds.length - 1], -3) : plus(end, -60); const touched = {};
  for (let a = from; a <= end; a = plus(a, 28)) { const b = plus(a, 27) < end ? plus(a, 27) : end, q = { start_date: a, end_date: b }, part = [];
    for (const n of ['get_daily_summaries', 'get_hrv_summaries', 'get_sleep_summaries']) try { part.push(await tool(n, q)); } catch (e) { part.push(null); say(`${n.includes('hrv') ? 'HRV' : n.includes('sleep') ? '睡眠' : '每日摘要'} 沒抓到：${why(e)}`, 'bad'); }
    const d = E.normHealth({}, ...part); for (const k in d) (touched[k.slice(0, 7)] ||= {})[k] = d[k]; }
  for (const m in touched) { const days = {}; for (const k in S.health) if (k.startsWith(m)) days[k] = S.health[k]; let ch = false; for (const k in touched[m]) { const n = { ...days[k], ...touched[m][k] }; if (!same(n, days[k])) { days[k] = n; ch = true; } } if (ch) { await Sync.db.doc('health/' + m).set({ days }); for (const k in days) S.health[k] = days[k]; } }
}
// after enough new runs, look for newly repeated stretches
function rediscover() { return new Promise((ok, no) => { const w = new Worker('worker.js'), t = setTimeout(() => { w.terminate(); no(new Error('計算太久')); }, 90000); w.onmessage = e => { clearTimeout(t); w.terminate(); ok(e.data); }; w.onerror = e => { clearTimeout(t); no(new Error(e.message || '計算失敗')); }; w.postMessage({ tracks: S.runs.filter(r => r.k && isRun(r)).map(r => r.k) }); }); }
const overlap = (a, b) => { const n = a.la.filter((v, i) => b.la.some((w, j) => Math.abs(w - v) < 45 && Math.abs(b.lo[j] - a.lo[i]) < 45)).length; return n / a.la.length; };
const autoName = g => { const n = g.la.length - 1, y = g.la[n] - g.la[0], x = g.lo[n] - g.lo[0], w = ['東', '東北', '北', '西北', '西', '西南', '南', '東南'][(Math.round(Math.atan2(y, x) / (Math.PI / 4)) + 8) % 8]; return g.loop ? `繞圈 ${(g.len / 1000).toFixed(1)} 公里` : `往${w} ${(g.len / 1000).toFixed(1)} 公里`; };
// PWA: give automatic segments the names of the streets they follow, one gentle lookup at a time
async function nameSegs() {
  if (!window.PWA || PWA.stale || nameSegs.on) return; nameSegs.on = true; let n = 0;
  try {
    for (const s of S.segs.filter(x => x.auto && !x.named && /^(往|繞圈)/.test(x.name)).slice(0, 8)) {
      const k = s.la.length - 1, at = s.loop ? [[avg(s.la), avg(s.lo)]] : [.12, .5, .88].map(f => [s.la[Math.round(k * f)], s.lo[Math.round(k * f)]]), R = [];
      for (const [y, x] of at) { const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&accept-language=zh-TW&lat=${(y / 1e5).toFixed(5)}&lon=${(x / 1e5).toFixed(5)}`); if (!r.ok) return; const j = await r.json(), a = j.address || {}; R.push(s.loop ? a.park || a.leisure || a.road : a.road || a.park || a.pedestrian); await new Promise(z => setTimeout(z, window.PWA_WAIT || 1200)); }
      const u = [...new Set(R.filter(Boolean))], km = (s.len / 1000).toFixed(1); if (!S.segs.includes(s)) return; const { id, ...d } = s; await Sync.db.doc('segs/' + id).set({ ...d, named: 1, ...(u.length ? { name: (s.loop ? `${u[0]}繞圈` : u.length > 1 ? `${u[0]}到${u[u.length - 1]}` : u[0]).slice(0, 24) + ` ${km} 公里` } : {}) }); n++;
    }
  } catch { } finally { nameSegs.on = false; if (n) await loadAll(); }
}
async function maybeRediscover(force) {
  const n = gps().length; if (!force && n - (S.state.seen || 0) < 6) return 0; if (force) say('尋找重複跑過的路段…'); const found = await rediscover(); let add = 0;
  for (const g of found) { if (g.n < 4 || S.segs.some(s => Math.abs(s.len / g.len - 1) < .15 && overlap(g, s) > .7)) continue; const id = 'auto-' + Date.now().toString(36) + add; await Sync.db.doc('segs/' + id).set({ ...g, name: autoName(g), auto: 1, made: iso(todayT()) }); add++; }
  S.state.seen = n; await Sync.db.doc('config/state').set(S.state); if (add || force) say(add ? `找到 ${add} 個新路段` : '沒有新的重複路段', 'ok'); if (add) await loadAll(); return add;
}
async function loadAll() {
  const [pk, r, h, s, c, t, wx, pl] = await Promise.all([Sync.db.collection('pack').get(), Sync.db.collection('runs').limit(1000).get(), Sync.db.collection('health').get(), Sync.db.collection('segs').get(), Sync.db.doc('config/main').get(), Sync.db.doc('config/state').get(), Sync.db.doc('config/wx').get(), Sync.db.doc('config/plan').get()]);
  const all = Object.assign({}, ...pk.docs.map(d => d.data().runs || {})); for (const d of r.docs) all[d.id] = d.data(); // older runs are packed; single documents win
  setRuns(Object.keys(all).map(id => ({ id, ...all[id] })).filter(d => d.a?.s)); S.health = Object.assign({}, ...h.docs.map(d => d.data().days || {})); S.segs = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || (b.n || 0) - (a.n || 0)); S.cfg = { ...(c.data() || {}) }; S.wx = wx.data(); S.plan = pl.data(); S.state = { ...(t.data() || {}) }; document.dispatchEvent(new Event('data'));
}
