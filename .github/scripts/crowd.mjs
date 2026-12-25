// Copyright (c) 2026 ethanh-dev. All rights reserved. See LICENSE.
// Collects city events and, when a TDX key is set, city-wide YouBike counts, and learns how busy each station usually is.
// Everything here is public open data for all of Kaohsiung. Nothing about any person goes in or out.
// usage: node crowd.mjs <folder with now.json and base.json>
import fs from 'node:fs';
const DIR = process.argv[2] || 'out', TDX = process.env.TDX_URL || 'https://tdx.transportdata.tw', { TDX_ID, TDX_SECRET } = process.env, EVENTS = process.env.EVENT_URL || 'https://khh.travel/zh-tw/OpenData/EventNgisXML';
const T = process.env.NOW ? +new Date(process.env.NOW) : Date.now(), read = (f, d) => { try { return JSON.parse(fs.readFileSync(`${DIR}/${f}`, 'utf8')); } catch { return d; } };
const get = async (u, o = {}) => { for (let i = 0; ; i++) try { const r = await fetch(u, { ...o, headers: { 'user-agent': 'running-dashboard (open data)', ...o.headers }, signal: AbortSignal.timeout(40000) }); if (!r.ok) throw new Error(`${new URL(u).hostname} 回應 ${r.status}`); return await r.text(); } catch (e) { if (i > 1) throw e; await new Promise(k => setTimeout(k, 4000)); } };
const tw = t => new Date(t + 8 * 36e5), date = t => tw(t).toISOString().slice(0, 10), kind = t => { const d = tw(t).getUTCDay(); return d === 0 || d === 6 ? 1 : 0; }, hour = t => tw(t).getUTCHours();
const metres = (a, b, c, d) => Math.hypot((a - c) * 111195, (b - d) * 102600);

const SMALL = /展|課程|手作|講座|打卡|好禮|優惠|徵|展覽|大飯店|導覽|工作坊/, BIG = /聖誕|耶誕|跨年|雄嗨|燈會|燈節|煙火|焰火|音樂節|演唱會|音樂會|嘉年華|市集|啤酒節|生活節|美食節|文化節|藝術節|旗津.*節|祭|遶境|馬拉松|路跑|龍舟|園遊會|廟會|花季/;
const un = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
function events(xml) {
  const o = []; for (const m of xml.matchAll(/<Info\s([^>]*?)\/?>/g)) { const a = {}; for (const x of m[1].matchAll(/(\w+)="([^"]*)"/g)) a[x[1]] = un(x[2]); const s = (a.Start || '').slice(0, 10).replace(/\//g, '-'), e = (a.End || '').slice(0, 10).replace(/\//g, '-'), la = +a.Py, lo = +a.Px, n = (a.Name || '').trim();
    if (!n || !/^\d{4}-\d\d-\d\d$/.test(s) || !/^\d{4}-\d\d-\d\d$/.test(e) || !(la > 22 && la < 24 && lo > 120 && lo < 121.2) || e < date(T) || s > date(T + 45 * 864e5)) continue;
    const days = (Date.parse(e) - Date.parse(s)) / 864e5; o.push({ n: n.slice(0, 60), s, e, la, lo, at: (a.Add || '').replace(/^\D*\d+/, '').slice(0, 40), big: BIG.test(n) && !SMALL.test(n) && days < 100 ? 1 : 0 }); }
  return o;
}

const now = read('now.json', { snap: [] }), base = read('base.json', { ids: [], days: {}, c: {}, n: {} });
if (!now.evAt || T - now.evAt > 5.5 * 36e5) try { const ev = events(await get(EVENTS)); if (ev.length) { now.ev = ev; now.evAt = T; } } catch (e) { console.log('活動沒抓到，沿用上次的：', e.message); }
// TDX (Ministry of Transportation) needs a free member key; the city's own feed does not answer servers abroad
async function bikes() {
  const { access_token } = JSON.parse(await get(TDX + '/auth/realms/TDXConnect/protocol/openid-connect/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: TDX_ID, client_secret: TDX_SECRET }) })), H = { headers: { authorization: 'Bearer ' + access_token } }, api = p => get(`${TDX}/api/basic/v2/Bike/${p}/City/Kaohsiung?%24format=JSON`, H).then(JSON.parse);
  if (!now.st || !now.stAt || T - now.stAt > 24 * 36e5) { now.st = Object.fromEntries((await api('Station')).filter(x => x.StationPosition?.PositionLat).map(x => [String(x.StationID), [+x.StationPosition.PositionLat.toFixed(5), +x.StationPosition.PositionLon.toFixed(5)]])); now.stAt = T; }
  const cur = {}; for (const x of await api('Availability')) if (x.ServiceStatus === 1 && now.st[x.StationID]) cur[x.StationID] = x.AvailableRentBikes; if (Object.keys(cur).length < 200) throw new Error('YouBike 資料太少：' + Object.keys(cur).length); return cur;
}
const save = () => { now.t = T; fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(`${DIR}/now.json`, JSON.stringify(now)); fs.writeFileSync(`${DIR}/base.json`, JSON.stringify(base)); console.log(`${(now.ev || []).length} 個活動，${now.snap.length} 份 YouBike 快照`); };
if (!TDX_ID || !TDX_SECRET) { console.log('還沒設定 TDX 金鑰，只收集活動'); save(); process.exit(0); }
const cur = await bikes(), at = Object.fromEntries(base.ids.map((id, i) => [id, i])); for (const id in cur) if (!(id in at)) { at[id] = base.ids.length; base.ids.push(id); }

const last = now.snap[now.snap.length - 1], gap = last ? (T - last.t) / 6e4 : 0;
if (gap >= 8 && gap <= 50) { // bikes in or out per hour, averaged slowly so old habits fade
  const k = `${kind(T)}-${hour(T)}`, c = base.c[k] ||= [], n = base.n[k] ||= [], today = date(T), D = base.days[k] ||= { n: 0 }; if (D.last !== today) { D.last = today; D.n++; }
  const big = (now.ev || []).filter(e => e.big && e.s <= today && e.e >= today); let used = 0;
  for (const id in cur) { const i = at[id]; if (!(id in last.b)) continue; if (big.some(e => metres(...now.st[id], e.la, e.lo) < 500)) continue; // an event is not a usual day
    const x = Math.abs(cur[id] - last.b[id]) / gap * 60, m = Math.min(60, (n[i] || 0) + 1); c[i] = Math.round(((c[i] || 0) + (x - (c[i] || 0)) / m) * 100) / 100; n[i] = m; used++; }
  for (let i = 0; i < base.ids.length; i++) { c[i] ??= 0; n[i] ??= 0; } console.log(`平常值 ${k}：${used} 站，第 ${D.n} 天`);
}
if (!last || gap >= 3) now.snap.push({ t: T, b: cur }); now.snap = now.snap.filter(s => T - s.t < 150 * 6e4 && s.t <= T);
save();
