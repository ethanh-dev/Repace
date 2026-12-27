/* Copyright (c) 2026 ethanh-dev. All rights reserved. See LICENSE. */
// PWA storage. Reads the private data repository through GitHub's API, keeps a copy on the phone, and starts the sync job.
// It offers the same db calls the pages already use, so the rest of the app does not know the difference.
(() => {
  const API = 'https://api.github.com', K = 'run-pwa'; let cfg = {}; try { cfg = JSON.parse(localStorage.getItem(K)) || {}; } catch { }
  const idb = new Promise(ok => { const r = indexedDB.open('run-pwa', 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); });
  const op = async (m, f) => { const d = await idb; if (!d) return null; return new Promise(ok => { const t = d.transaction('f', m), q = f(t.objectStore('f')); t.oncomplete = () => ok(q?.result ?? null); t.onerror = t.onabort = () => ok(null); }); };
  const load = k => op('readonly', s => s.get(k)), save = (k, v) => op('readwrite', s => s.put(v, k));
  const FAIL = { 401: 'GitHub 金鑰無效或過期，請到設定重新填寫。', 403: 'GitHub 金鑰的權限不夠，請檢查 Contents 和 Actions 權限。', 404: '找不到資料 repo，請檢查名稱和金鑰權限。' };
  async function gh(path, o = {}) {
    let r; try { r = await fetch(API + '/repos/' + cfg.repo + path, { ...o, cache: 'no-store', headers: { Authorization: 'Bearer ' + cfg.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...o.headers } }); } catch { throw Object.assign(new Error('目前沒有網路。'), { offline: 1 }); }
    if (!r.ok) throw Object.assign(new Error(FAIL[r.status] || `GitHub 回應 ${r.status}`), { status: r.status }); return r;
  }
  let D = {}, userSha = null, stale = false; // D: path -> document
  const b64 = s => { const u = new TextEncoder().encode(s); let o = ''; for (let i = 0; i < u.length; i += 8192) o += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(o); };
  async function pull() {
    let list, files = {}; stale = false;
    try { list = (await (await gh('/contents/data')).json()).filter(f => f.name.endsWith('.json')).map(f => ({ n: f.name, sha: f.sha })); await save('list', list); }
    catch (e) { if (!e.offline) throw e; list = await load('list'); if (!list) throw e; stale = true; }
    await Promise.all(list.map(async f => { const c = await load('f:' + f.n); if (c && c.sha === f.sha) { files[f.n] = c.d; return; } if (stale) { if (c) files[f.n] = c.d; return; } const d = await (await gh('/contents/data/' + f.n, { headers: { Accept: 'application/vnd.github.raw+json' } })).json(); files[f.n] = d; await save('f:' + f.n, { sha: f.sha, d }); }));
    const N = {}; for (const n in files) { if (n.startsWith('runs-')) N['pack/' + n.slice(5, -5)] = { runs: files[n] }; else if (n === 'health.json') for (const d in files[n]) (N['health/' + d.slice(0, 7)] ||= { days: {} }).days[d] = files[n][d]; else if (n === 'plan.json') N['config/plan'] = files[n]; else if (n === 'user.json' || n === 'state.json') Object.assign(N, files[n]); }
    let seen; try { seen = +localStorage.getItem(K + ':seen') || 0; } catch { } if (N['config/state']) N['config/state'].seen = seen; D = N; userSha = list.find(f => f.n === 'user.json')?.sha || null;
  }
  // settings and segments live in user.json, which only this app writes
  const mine = p => /^(segs\/|config\/(main|wx)$)/.test(p); let chain = Promise.resolve();
  const write = (p, d) => chain = chain.catch(() => { }).then(async () => {
    for (let i = 0; ; i++) {
      const doc = {}; for (const k in D) if (mine(k)) doc[k] = D[k]; if (d === undefined) delete doc[p]; else doc[p] = d;
      try { const r = await (await gh('/contents/data/user.json', { method: 'PUT', body: JSON.stringify({ message: '更新設定', content: b64(JSON.stringify(doc)), ...(userSha ? { sha: userSha } : {}) }) })).json(); userSha = r.content.sha; if (d === undefined) delete D[p]; else D[p] = d; await save('f:user.json', { sha: userSha, d: doc }); const l = await load('list'); if (l) { const f = l.find(x => x.n === 'user.json'); if (f) f.sha = userSha; else l.push({ n: 'user.json', sha: userSha }); await save('list', l); } return; }
      catch (e) { if ((e.status !== 409 && e.status !== 422) || i) throw e; await pull(); }
    }
  });
  const snap = (id, d) => ({ id, exists: d !== undefined, data: () => d, metadata: { fromCache: stale } });
  const doc = p => ({ get: async () => snap(p.split('/').pop(), D[p]), set: async d => { d = JSON.parse(JSON.stringify(d)); if (mine(p)) await write(p, d); else { D[p] = d; if (d.seen) try { localStorage.setItem(K + ':seen', d.seen); } catch { } } }, delete: async () => { if (mine(p)) await write(p, undefined); else delete D[p]; }, onSnapshot: () => () => { } });
  const collection = c => ({ limit() { return this; }, doc: i => doc(c + '/' + i), get: async () => ({ docs: Object.keys(D).filter(k => k.startsWith(c + '/')).map(k => snap(k.slice(c.length + 1), D[k])) }) });
  // name the step that failed, so the message says what to do
  async function reason(id) {
    let n = ''; try { const j = (await (await gh(`/actions/runs/${id}/jobs`)).json()).jobs || []; n = j.flatMap(x => x.steps || []).find(x => x.conclusion === 'failure')?.name || ''; } catch { }
    if (n.includes('解開')) return '還沒設定 Garmin 登入。請在電腦執行 garmin-login.bat，照指示貼上兩段內容。';
    if (n.includes('抓 Garmin')) return 'Garmin 登入過期，或 Garmin 暫時不讓連。先等一小時再試；還是不行，就重新執行 garmin-login.bat。';
    if (n.includes('存回')) return '資料抓到了但沒存成功，再按一次同步。';
    return `這次沒抓成功${n ? `，停在「${n}」` : ''}。再按一次；還是不行就看資料 repo 的 Actions 頁。`;
  }
  const wait = ms => new Promise(k => setTimeout(k, ms));
  window.PWA = {
    get cfg() { return { repo: cfg.repo, on: !!cfg.token }; }, get stale() { return stale; }, pull,
    async connect(repo, token) { const old = cfg; cfg = { repo: repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, ''), token: token.trim() }; try { await pull(); localStorage.setItem(K, JSON.stringify(cfg)); } catch (e) { cfg = old; throw e; } },
    async disconnect() { localStorage.removeItem(K); cfg = {}; D = {}; await op('readwrite', s => s.clear()); },
    // Starts the job, or joins one that is already on its way. Shows the data the moment it is saved, without waiting for GitHub to tidy up.
    async sync(say, auto) {
      const wf = '/actions/workflows/sync.yml', runs = async () => (await (await gh(wf + '/runs?per_page=6')).json()).workflow_runs || [], head = async () => { try { return (await (await gh('/git/ref/heads/main')).json()).object?.sha; } catch { return null; } }, last = () => D['config/state']?.last;
      say('正在同步…'); const [l, h0] = await Promise.all([runs(), head()]), was = last(), old = new Set(l.map(x => x.id)); let lock = 0; try { lock = +localStorage.getItem(K + ':go') || 0; } catch { }
      let run = l.find(x => x.status !== 'completed' && (auto || Date.now() - Date.parse(x.created_at) < 15e3)) || null;
      const go = async () => { try { localStorage.setItem(K + ':go', Date.now()); } catch { } await gh(wf + '/dispatches', { method: 'POST', body: JSON.stringify({ ref: 'main', ...(auto ? { inputs: { auto: 'app' } } : {}) }) }); }, done = v => { try { localStorage.removeItem(K + ':go'); } catch { } return v; };
      let sent = !!run || Date.now() - lock > 5e3; if (!run && sent) await go(); // another tab pressed a moment ago: wait for its run, and only start one if none turns up
      let id = run?.id, told = 0;
      for (let i = 0; i < (window.PWA_TRIES || 200); i++) {
        await wait(window.PWA_WAIT || 1500); const [q, h] = await Promise.all([runs(), head()]), r = q.find(x => x.id === id) || q.filter(x => !old.has(x.id)).pop(); id = r?.id; if (!r && !sent && i === 5) { sent = true; await go(); }
        if (r?.status === 'in_progress' && !told++) say('正在抓 Garmin 資料…');
        if (h && h0 && h !== h0 && r) { await pull(); if (last() !== was) return done(true); }
        if (r?.status === 'completed') { done(); if (r.conclusion !== 'success') throw new Error(await reason(r.id)); await pull(); return last() !== was; }
      }
      throw new Error('等太久了，稍後再打開看看。');
    }
  };
  window.claude = { use: async n => { if (n !== 'db' || !cfg.token) return null; await pull(); return { doc, collection }; } };
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
})();
