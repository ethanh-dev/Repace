/* Copyright (c) 2026 ethanh-dev. All rights reserved. See LICENSE. */
// Pure functions: parsing Garmin files, compacting tracks, matching segments, fitness maths.
(function (root) {
  const R = 6371000, rad = Math.PI / 180;
  const hav = (a, b, c, d) => { const x = (d - b) * rad * Math.cos((a + c) / 2 * rad), y = (c - a) * rad; return Math.sqrt(x * x + y * y) * R; };

  // ---------- zip ----------
  async function unzipFirst(u8) {
    const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let e = u8.length - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('不是有效的 ZIP');
    let p = v.getUint32(e + 16, true);
    const n = v.getUint16(e + 10, true), td = new TextDecoder();
    for (let i = 0; i < n; i++) {
      const m = v.getUint16(p + 10, true), cs = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true),
        xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
      const name = td.decode(u8.subarray(p + 46, p + 46 + nl));
      if (/\.(fit|gpx|tcx)$/i.test(name)) {
        const s = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true);
        let d = u8.slice(s, s + cs);
        if (m === 8) d = new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
        return { name, data: d };
      }
      p += 46 + nl + xl + cl;
    }
    throw new Error('ZIP 裡沒有活動檔');
  }

  // ---------- FIT ----------
  function parseFit(u8) {
    const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), hs = u8[0], end = hs + v.getUint32(4, true);
    let p = hs; const defs = {}, pts = [], laps = []; let lastTs = 0;
    const rd = (o, bt, sz, le) => {
      switch (bt & 31) {
        case 0: case 2: case 13: { const x = u8[o]; return x === 255 ? null : x; }
        case 10: return u8[o] || null;
        case 1: { const x = v.getInt8(o); return x === 127 ? null : x; }
        case 3: { const x = v.getInt16(o, le); return x === 32767 ? null : x; }
        case 4: case 11: { const x = v.getUint16(o, le); return x === 65535 ? null : x; }
        case 5: { const x = v.getInt32(o, le); return x === 0x7fffffff ? null : x; }
        case 6: case 12: { const x = v.getUint32(o, le); return x === 0xffffffff ? null : x; }
        default: return null;
      }
    };
    while (p < end) {
      const h = u8[p++]; let lt, ts = null;
      if (h & 128) { lt = (h >> 5) & 3; ts = (lastTs & ~31) + (h & 31); if (ts < lastTs) ts += 32; }
      else lt = h & 15;
      if (!(h & 128) && (h & 64)) {
        const le = u8[p + 1] === 0, g = v.getUint16(p + 2, le), n = u8[p + 4]; p += 5; const f = []; let size = 0;
        for (let i = 0; i < n; i++) { f.push([u8[p], u8[p + 1], u8[p + 2]]); size += u8[p + 1]; p += 3; }
        if (h & 32) { const k = u8[p++]; for (let i = 0; i < k; i++) { size += u8[p + 1]; p += 3; } }
        defs[lt] = { le, g, f, size }; continue;
      }
      const d = defs[lt]; if (!d) throw new Error('FIT 格式錯誤');
      if (d.g === 20 || d.g === 19) {
        const r = {}; let o = p;
        for (const [num, sz, bt] of d.f) { r[num] = rd(o, bt, sz, d.le); o += sz; }
        if (r[253] != null) ts = r[253]; if (ts) lastTs = ts;
        if (d.g === 20) {
          const sc = 180 / 2147483648;
          pts.push({ t: ts + 631065600, la: r[0] == null ? null : r[0] * sc, lo: r[1] == null ? null : r[1] * sc,
            el: (r[78] ?? r[2]) == null ? null : (r[78] ?? r[2]) / 5 - 500, hr: r[3], cad: r[4] == null ? null : (r[4] + (r[53] || 0) / 128) * 2,
            d: r[5] == null ? null : r[5] / 100, pw: r[7], tp: r[13], gct: r[41] == null ? null : r[41] / 10, vo: r[39] == null ? null : r[39] / 10 });
        } else laps.push({ t0: (r[2] || 0) + 631065600, dur: (r[8] || r[7] || 0) / 1000, d: (r[9] || 0) / 100, hr: r[15], mx: r[16], it: r[23] });
      } else { const f = d.f.find(x => x[0] === 253); if (f) { let o = p; for (const [num, sz, bt] of d.f) { if (num === 253) lastTs = rd(o, bt, sz, d.le) || lastTs; o += sz; } } }
      p += d.size;
    }
    return { pts, laps };
  }
  function parseGpx(u8) {
    const s = new TextDecoder().decode(u8), pts = [];
    for (const m of s.matchAll(/<trkpt\s+([^>]*)>([\s\S]*?)<\/trkpt>/g)) {
      const g = (re, x) => { const q = re.exec(x); return q ? +q[1] : null; }, t = /<time>([^<]+)</.exec(m[2]);
      if (!t) continue;
      pts.push({ t: Date.parse(t[1]) / 1000, la: g(/lat="([^"]+)"/, m[1]), lo: g(/lon="([^"]+)"/, m[1]), el: g(/<ele>([^<]+)</, m[2]), hr: g(/:hr>(\d+)</, m[2]), cad: null, d: null, pw: null });
    }
    return { pts, laps: [] };
  }

  // Resample to one point per ~10 m. t = elapsed s, m = moving s, d = metres.
  function compact(raw) {
    const P = raw.pts.filter(p => p.la != null && p.lo != null && Math.abs(p.la) > .01);
    if (P.length < 30) return null;
    // drop GPS teleports
    const Q = [P[0]];
    for (let i = 1; i < P.length; i++) { const a = Q[Q.length - 1], b = P[i], dt = b.t - a.t; if (dt <= 0) continue; if (hav(a.la, a.lo, b.la, b.lo) / dt > 8 && dt < 20) continue; Q.push(b); }
    const useD = Q.filter(p => p.d != null).length > Q.length * .9;
    let dist = 0, mv = 0; const C = [];
    // smooth positions for phone GPX so jitter does not inflate distance
    if (!useD) for (let i = 2; i < Q.length - 2; i++) { let a = 0, o = 0; for (let k = -2; k <= 2; k++) { a += Q[i + k].la; o += Q[i + k].lo; } Q[i].sa = a / 5; Q[i].so = o / 5; }
    for (let i = 0; i < Q.length; i++) {
      const q = Q[i]; if (q.sa) { q.la = q.sa; q.lo = q.so; }
      if (i) { const b = Q[i - 1], dt = q.t - b.t, dd = useD && q.d != null && b.d != null ? Math.max(0, q.d - b.d) : hav(b.la, b.lo, q.la, q.lo); dist += dd; if (dt > 0 && dd / dt > .6) mv += Math.min(dt, 15); }
      C.push({ ...q, D: dist, M: mv });
    }
    const T0 = C[0].t, o = { la: [], lo: [], t: [], m: [], d: [], h: [], e: [], c: [], p: [] };
    let next = 0, sH = 0, nH = 0, sC = 0, nC = 0, sP = 0, nP = 0;
    for (let i = 0; i < C.length; i++) {
      const c = C[i]; if (c.hr) { sH += c.hr; nH++; } if (c.cad) { sC += c.cad; nC++; } if (c.pw) { sP += c.pw; nP++; }
      if (c.D >= next || i === C.length - 1) {
        o.la.push(Math.round(c.la * 1e5)); o.lo.push(Math.round(c.lo * 1e5)); o.t.push(Math.round(c.t - T0)); o.m.push(Math.round(c.M)); o.d.push(Math.round(c.D));
        o.h.push(nH ? Math.round(sH / nH) : 0); o.c.push(nC ? Math.round(sC / nC) : 0); o.p.push(nP ? Math.round(sP / nP) : 0); o.e.push(c.el == null ? 0 : Math.round(c.el * 10));
        sH = nH = sC = nC = sP = nP = 0; next = c.D + 10;
      }
    }
    const enc = a => a.map((x, i) => i ? x - a[i - 1] : x), any = a => a.some(x => x);
    const out = { v: 1, t0: T0, la: enc(o.la), lo: enc(o.lo), t: enc(o.t), m: enc(o.m), d: enc(o.d) };
    if (any(o.h)) out.h = enc(o.h); if (any(o.c)) out.c = enc(o.c); if (any(o.p)) out.p = enc(o.p); if (any(o.e)) out.e = enc(o.e);
    const tp = P.filter(p => p.tp != null).map(p => p.tp); if (tp.length) out.tp = Math.round(tp.reduce((a, b) => a + b, 0) / tp.length * 10) / 10;
    if (raw.laps.length) out.laps = raw.laps.filter(l => l.d > 1 || l.dur > 5).map(l => [Math.round(l.dur * 10) / 10, Math.round(l.d), l.hr || 0, l.mx || 0, l.it ?? -1]);
    return out;
  }
  async function trackFromZip(u8) { const f = await unzipFirst(u8); return compact(/fit$/i.test(f.name) ? parseFit(f.data) : parseGpx(f.data)); }

  function expand(c) {
    const cum = a => { if (!a) return null; const r = new Float64Array(a.length); let s = 0; for (let i = 0; i < a.length; i++) r[i] = s += a[i]; return r; };
    const o = { n: c.la.length, la: cum(c.la), lo: cum(c.lo), t: cum(c.t), m: cum(c.m), d: cum(c.d), h: cum(c.h), c: cum(c.c), p: cum(c.p), e: cum(c.e), tp: c.tp, laps: c.laps, t0: c.t0 };
    // metres on a local plane around the first point ever seen, shared by all tracks
    if (!E.origin) E.origin = [o.la[0], o.lo[0]];
    const kx = 1.11195 * Math.cos(E.origin[0] / 1e5 * rad), ky = 1.11195;
    o.x = o.lo.map(v => (v - E.origin[1]) * kx); o.y = o.la.map(v => (v - E.origin[0]) * ky);
    return o;
  }

  // ---------- segments ----------
  const CELL = 40, key = (x, y) => Math.floor(x / CELL) * 100003 + Math.floor(y / CELL);
  function index(tr) { if (tr.ix) return tr.ix; const m = new Map(); for (let i = 0; i < tr.n; i++) { const k = key(tr.x[i], tr.y[i]); let a = m.get(k); if (!a) m.set(k, a = []); a.push(i); } return tr.ix = m; }
  // runs of consecutive indices near a point -> the closest index of each pass
  function passes(tr, x, y, r) {
    const ix = index(tr), c = Math.floor(x / CELL), q = Math.floor(y / CELL), hit = [];
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const a = ix.get((c + i) * 100003 + q + j); if (a) for (const k of a) { const D = (tr.x[k] - x) ** 2 + (tr.y[k] - y) ** 2; if (D <= r * r) hit.push([k, D]); } }
    hit.sort((a, b) => a[0] - b[0]); const out = []; let best = null, prev = -99;
    for (const h of hit) { if (h[0] - prev > 6) { if (best) out.push(best[0]); best = h; } else if (h[1] < best[1]) best = h; prev = h[0]; }
    if (best) out.push(best[0]); return out;
  }
  // seg: {x:[],y:[],len} sampled about every 50 m
  function matchSeg(tr, seg, r = 28) {
    const N = seg.x.length, S = passes(tr, seg.x[0], seg.y[0], r); if (!S.length) return [];
    const out = []; let after = -1;
    for (const s of S) {
      if (s <= after) continue; let i = s, ok = true, miss = 0, e = s;
      for (let k = 1; k < N; k++) {
        const target = tr.d[i] + (seg.at[k] - seg.at[k - 1]); let b = -1, bd = 1e9;
        for (let j = i; j < tr.n && tr.d[j] <= target + 60; j++) { const D = Math.hypot(tr.x[j] - seg.x[k], tr.y[j] - seg.y[k]) + Math.abs(tr.d[j] - target) * .15; if (D < bd) { bd = D; b = j; } }
        if (b < 0) { ok = false; break; }
        const dd = Math.hypot(tr.x[b] - seg.x[k], tr.y[b] - seg.y[k]);
        if (dd > r) { if (k === N - 1 || ++miss > N * .1) { ok = false; break; } let j = i; while (j < tr.n - 1 && tr.d[j] < target) j++; i = j; } else i = b;
        e = i;
      }
      if (!ok) continue;
      const len = tr.d[e] - tr.d[s]; if (Math.abs(len / seg.len - 1) > .1) continue;
      out.push(effort(tr, s, e)); after = e - 2;
    }
    return out;
  }
  const reverse = g => ({ ...g, x: [...g.x].reverse(), y: [...g.y].reverse(), at: [...g.at].reverse().map(v => g.len - v) });
  // loops count in both directions; everything else only as drawn
  function matchAny(tr, g) {
    const a = matchSeg(tr, g).map(e => ({ ...e, dir: g.dir })); if (!g.loop) return a;
    const b = matchSeg(tr, reverse(g)).map(e => ({ ...e, dir: g.dir === 'cw' ? 'ccw' : 'cw' }));
    const all = [...a, ...b].sort((p, q) => p.s - q.s), o = []; for (const e of all) if (!o.length || e.s >= o[o.length - 1].e - 4) o.push(e); return o;
  }
  function effort(tr, s, e) {
    const D = tr.d[e] - tr.d[s], m = tr.m[e] - tr.m[s], t = tr.t[e] - tr.t[s]; let sh = 0, nh = 0, mh = 0, sc = 0, nc = 0, sp = 0, np = 0;
    for (let i = s + 1; i <= e; i++) { const w = tr.t[i] - tr.t[i - 1]; if (tr.h && tr.h[i] > 60) { sh += tr.h[i] * w; nh += w; mh = Math.max(mh, tr.h[i]); } if (tr.c && tr.c[i] > 60) { sc += tr.c[i] * w; nc += w; } if (tr.p && tr.p[i]) { sp += tr.p[i] * w; np += w; } }
    return { s, e, D, m, t, hr: nh ? sh / nh : 0, mh, cad: nc ? sc / nc : 0, pw: np ? sp / np : 0, pace: m / D * 1000 };
  }
  function makeSeg(tr, s, e) {
    const x = [], y = [], at = [], la = [], lo = []; let nx = tr.d[s];
    for (let i = s; i <= e; i++) if (tr.d[i] >= nx || i === e) { x.push(tr.x[i]); y.push(tr.y[i]); la.push(tr.la[i]); lo.push(tr.lo[i]); at.push(tr.d[i] - tr.d[s]); nx = tr.d[i] + 50; }
    return { x, y, at, la, lo, len: tr.d[e] - tr.d[s] };
  }
  const segFromDoc = (d, k = 1.11195) => { const kx = k * Math.cos(E.origin[0] / 1e5 * rad); return { ...d, x: d.la.map((v, i) => (d.lo[i] - E.origin[1]) * kx), y: d.la.map(v => (v - E.origin[0]) * k) }; };
  // find the stretches repeated by the most runs
  function discover(runs, { lens = [1000, 2000, 500, 3000], max = 14, minRuns = 4, skip = [] } = {}) {
    const chosen = [], cover = {}, taken = new Set(); for (const g of skip) g.x.forEach((x, i) => { for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) taken.add((Math.round(x / 50) + a) + ',' + (Math.round(g.y[i] / 50) + b)); });
    for (const L of lens) {
      const cand = [];
      for (const r of runs) {
        const tr = r.tr; let nx = 150;
        for (let s = 0; s < tr.n; s++) {
          if (tr.d[s] < nx) continue; nx = tr.d[s] + Math.max(100, L / 8); let e = s; while (e < tr.n && tr.d[e] - tr.d[s] < L) e++; if (e >= tr.n) break;
          const g = makeSeg(tr, s, e); let c = 0; if (g.x.filter((x, i) => taken.has(Math.round(x / 50) + ',' + Math.round(g.y[i] / 50))).length > g.x.length * .4) continue;
          const m = Math.floor(g.x.length / 2), q = [0, m, g.x.length - 1];
          for (const o of runs) if (q.every(k => passes(o.tr, g.x[k], g.y[k], 28).length)) c++;
          if (c >= minRuns) cand.push([c, g]);
        }
      }
      cand.sort((a, b) => b[0] - a[0]); let got = 0, tried = 0;
      for (const [c, g] of cand) {
        if (got >= Math.ceil(max / lens.length) || tried > 60) break;
        const cells = new Set(g.x.map((x, i) => { const j = Math.min(i + 1, g.x.length - 1), k = Math.max(0, i - 1), dir = Math.abs(g.x[j] - g.x[k]) > Math.abs(g.y[j] - g.y[k]) ? (g.x[j] > g.x[k] ? 'E' : 'W') : (g.y[j] > g.y[k] ? 'N' : 'S'); return Math.round(x / 60) + ',' + Math.round(g.y[i] / 60) + dir; }));
        const seen = cover[L] || (cover[L] = new Set()); let ov = 0; for (const k of cells) if (seen.has(k)) ov++; if (ov > cells.size * .25) continue;
        tried++; let n = 0, ef = 0; for (const o of runs) { const m = matchSeg(o.tr, g); if (m.length) n++; ef += m.length; }
        if (n < minRuns) continue; for (const k of cells) seen.add(k); got++; chosen.push({ ...g, n, ef });
      }
    }
    return chosen.sort((a, b) => b.n - a.n);
  }

  // closed laps: shortest stretch that returns to its own start, heading the same way
  function findLoops(runs, { min = 350, max = 3000, minRuns = 3, keep = 3 } = {}) {
    const cand = [];
    for (const r of runs) {
      const tr = r.tr; let nx = 100;
      for (let s = 2; s < tr.n - 40; s++) {
        if (tr.d[s] < nx) continue; nx = tr.d[s] + 150; const hx = tr.x[s + 2] - tr.x[s - 2], hy = tr.y[s + 2] - tr.y[s - 2];
        const e = passes(tr, tr.x[s], tr.y[s], 18).find(i => { const L = tr.d[i] - tr.d[s]; if (L < min || L > max || i + 2 >= tr.n) return false; return (tr.x[i + 2] - tr.x[i - 2]) * hx + (tr.y[i + 2] - tr.y[i - 2]) * hy > 0; });
        if (!e) continue; const g = makeSeg(tr, s, e), n = g.x.length;
        let A = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; A += g.x[i] * g.y[j] - g.x[j] * g.y[i]; }
        if (Math.abs(A / 2) < g.len * g.len * .02) continue; // out-and-back, not a loop
        g.loop = 1; g.dir = A > 0 ? 'ccw' : 'cw'; cand.push(g);
      }
    }
    // group by length and centre (either direction); score a few members of each group
    const G = []; for (const g of cand) { const cx = g.x.reduce((a, b) => a + b, 0) / g.x.length, cy = g.y.reduce((a, b) => a + b, 0) / g.x.length; let q = G.find(q => Math.abs(q.len / g.len - 1) < .09 && Math.hypot(q.cx - cx, q.cy - cy) < 60); if (!q) G.push(q = { len: g.len, cx, cy, m: [] }); q.m.push(g); }
    const out = []; for (const q of G.sort((a, b) => b.m.length - a.m.length).slice(0, 8)) {
      let top = null; const step = Math.max(1, Math.floor(q.m.length / 24));
      for (let i = 0; i < q.m.length; i += step) { const g = q.m[i]; let n = 0, ef = 0; const Ds = []; for (const r of runs) { const k = matchAny(r.tr, g); if (k.length) n++; ef += k.length; for (const e of k) Ds.push(e.D); } if (!top || ef > top.ef) { Ds.sort((a, b) => a - b); top = { ...g, n, ef, med: Ds[Ds.length >> 1] }; } }
      const near = (o, x, y) => o.x.some((v, i) => Math.hypot(v - x, o.y[i] - y) < 45);
      if (top && top.n >= minRuns && !out.some(o => top.x.filter((x, i) => near(o, x, top.y[i])).length > top.x.length * .6)) out.push(top);
    }
    return out.sort((a, b) => b.ef - a.ef).slice(0, keep);
  }

  // ---------- fitness ----------
  // fastest time over a distance (elapsed time, so standing still counts)
  function best(tr, L) { let j = 0, b = null; for (let i = 0; i < tr.n; i++) { while (j < tr.n && tr.d[j] - tr.d[i] < L) j++; if (j >= tr.n) break; const D = tr.d[j] - tr.d[i], t = (tr.t[j] - tr.t[i]) * L / D; if (!b || t < b.t) b = { t, s: i, e: j }; } return b; }
  function kms(tr) { const o = []; let s = 0; for (let i = 1; i < tr.n; i++) if (tr.d[i] - tr.d[s] >= 1000) { o.push(effort(tr, s, i)); s = i; } if (tr.d[tr.n - 1] - tr.d[s] > 200) o.push({ ...effort(tr, s, tr.n - 1), part: 1 }); return o; }
  function lin(xs, ys) { const n = xs.length; if (n < 3) return null; const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; } if (!sxx) return null; const b = sxy / sxx, a = my - b * mx, r2 = syy ? sxy * sxy / sxx / syy : 0, se = Math.sqrt(Math.max(0, (syy - b * sxy) / (n - 2)) / sxx); return { a, b, r2, se, n }; }
  // least squares with several predictors, returns coefficients and standard errors
  function ols(X, y) {
    const n = X.length, k = X[0].length; if (n <= k + 1) return null; const A = Array.from({ length: k }, () => new Float64Array(2 * k)), v = new Float64Array(k);
    for (let i = 0; i < n; i++) for (let a = 0; a < k; a++) { v[a] += X[i][a] * y[i]; for (let b = 0; b < k; b++) A[a][b] += X[i][a] * X[i][b]; }
    for (let a = 0; a < k; a++) A[a][k + a] = 1;
    for (let c = 0; c < k; c++) { let p = c; for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; if (Math.abs(A[p][c]) < 1e-9) return null;[A[c], A[p]] = [A[p], A[c]]; const d = A[c][c]; for (let j = 0; j < 2 * k; j++) A[c][j] /= d; for (let r = 0; r < k; r++) if (r !== c) { const f = A[r][c]; if (f) for (let j = 0; j < 2 * k; j++) A[r][j] -= f * A[c][j]; } }
    const b = Array.from({ length: k }, (_, a) => { let s = 0; for (let j = 0; j < k; j++) s += A[a][k + j] * v[j]; return s; }); let ss = 0; for (let i = 0; i < n; i++) { let e = y[i]; for (let a = 0; a < k; a++) e -= X[i][a] * b[a]; ss += e * e; }
    return { b, se: b.map((_, a) => Math.sqrt(ss / (n - k) * A[a][k + a])), n };
  }
  // ---------- Garmin records -> small rows ----------
  const r1 = (v, k = 1) => v == null || isNaN(v) ? undefined : Math.round(v * k) / k, clean = o => { for (const k in o) if (o[k] === undefined || o[k] === null) delete o[k]; return o; };
  function normAct(a) {
    return clean({ id: a.activityId, n: a.activityName, s: a.startTimeLocal, ty: a.activityType?.typeKey, D: r1(a.distance), du: r1(a.duration), mv: r1(a.movingDuration), el: r1(a.elapsedDuration), hr: r1(a.averageHR), mx: r1(a.maxHR), cad: r1(a.averageRunningCadenceInStepsPerMinute), pw: r1(a.avgPower), np: r1(a.normPower), up: r1(a.elevationGain), cal: r1(a.calories), load: r1(a.activityTrainingLoad), ae: r1(a.aerobicTrainingEffect, 10), an: r1(a.anaerobicTrainingEffect, 10), lab: a.trainingEffectLabel, vo2: a.vO2MaxValue, z: a.hrTimeInZone_1 == null ? undefined : [1, 2, 3, 4, 5].map(i => Math.round(a['hrTimeInZone_' + i] || 0)), gct: r1(a.avgGroundContactTime), vo: r1(a.avgVerticalOscillation, 10), vr: r1(a.avgVerticalRatio, 10), sl: r1(a.avgStrideLength), bb: a.differenceBodyBattery, st: a.steps, man: a.manufacturer || undefined, loc: a.locationName, pr: a.isPR || a.pr ? 1 : undefined });
  }
  function normHealth(days, daily, hrv, sleep) {
    const D = d => days[d] || (days[d] = {});
    for (const g of [].concat(daily || [])) for (const x of g.data || []) { if (!x.calendarDate) continue; const o = D(x.calendarDate); Object.assign(o, clean({ rhr: x.heartRate?.restingValue, st: x.stress?.avgLevel > 0 ? x.stress.avgLevel : undefined, bh: x.bodyBattery?.maxValue, bl: x.bodyBattery?.minValue, steps: x.movement?.steps?.value })); }
    for (const g of [].concat(hrv || [])) for (const x of g.hrvSummaries || []) Object.assign(D(x.calendarDate), clean({ hrv: x.lastNightAvg, hw: x.weeklyAvg, hs: x.status === 'NONE' ? undefined : x.status, hl: x.baseline?.balancedLow, hh: x.baseline?.balancedUpper }));
    for (const x of [].concat(sleep || [])) { if (!x.sleepTimeSeconds) continue; const m = v => v == null ? undefined : Math.round(v / 60), b = x.sleepStartTimestampLocal ? new Date(x.sleepStartTimestampLocal) : null; Object.assign(D(x.calendarDate), clean({ sl: m(x.sleepTimeSeconds), sd: m(x.deepSleepSeconds), sr: m(x.remSleepSeconds), sa: m(x.awakeSleepSeconds), ss: x.sleepScores?.overall?.value, bed: b ? b.getUTCHours() * 60 + b.getUTCMinutes() : undefined })); }
    for (const d in days) if (!Object.keys(days[d]).length) delete days[d]; return days;
  }
  const E = { origin: null, normAct, normHealth, unzipFirst, parseFit, parseGpx, compact, trackFromZip, expand, passes, matchSeg, makeSeg, matchAny, reverse, segFromDoc, discover, findLoops, effort, best, kms, lin, ols, hav };
  root.RunEngine = E; if (typeof module !== 'undefined') module.exports = E;
})(typeof self !== 'undefined' ? self : globalThis);
