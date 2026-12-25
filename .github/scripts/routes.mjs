// Copyright (c) 2026 ethanh-dev. All rights reserved. See LICENSE.
// All places in Kaohsiung that suit running, from OpenStreetMap: park paths, riverside and cycle paths, running tracks.
// usage: node routes.mjs <folder>. Rebuilt about once a month; a failure keeps the old file.
import fs from 'node:fs';
const DIR = process.argv[2] || 'out', F = `${DIR}/routes.json`, B = '22.48,120.17,22.90,120.47', OUT = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
try { if (Date.now() - JSON.parse(fs.readFileSync(F, 'utf8')).t < 30 * 864e5 && !process.env.FORCE) { console.log('路段資料還新，不用重抓'); process.exit(0); } } catch { }
const Q = `[out:json][timeout:170];(
way[highway=cycleway](${B});
way[highway~"^(footway|path|pedestrian|track)$"][footway!~"sidewalk|crossing|traffic_island|access_aisle"][indoor!=yes][tunnel!=yes](${B});
way[leisure=track](${B});
way[leisure~"^(park|garden|nature_reserve)$"][name](${B});
way[amenity~"^(school|university|college)$"][name](${B});
way[leisure~"^(sports_centre|stadium)$"][name](${B});
relation[leisure=park][name](${B}););out tags geom;`;
let j; for (const u of OUT) try { const r = await fetch(u, { method: 'POST', body: new URLSearchParams({ data: Q }), headers: { 'user-agent': 'repace-routes (github.com/ethanh-dev/Repace)' }, signal: AbortSignal.timeout(200000) }); if (!r.ok) throw new Error('HTTP ' + r.status); j = await r.json(); break; } catch (e) { console.log(new URL(u).hostname, e.message); }
if (!j?.elements?.length) { console.log('路段資料沒抓到，沿用舊的'); process.exit(0); }
const metres = (a, b) => Math.hypot((a.lat - b.lat) * 111195, (a.lon - b.lon) * 102600), len = g => g.reduce((t, p, i) => t + (i ? metres(g[i - 1], p) : 0), 0);
const areas = []; for (const e of j.elements) { const t = e.tags || {}; if (!t.name || !(t.leisure && t.leisure !== 'track' || t.amenity)) continue; for (const g of e.type === 'relation' ? (e.members || []).filter(m => m.role === 'outer' && m.geometry).map(m => m.geometry) : [e.geometry]) if (g?.length > 3) areas.push({ n: t.name, park: !t.amenity, g, a: Math.min(...g.map(p => p.lat)), b: Math.max(...g.map(p => p.lat)), c: Math.min(...g.map(p => p.lon)), d: Math.max(...g.map(p => p.lon)) }); }
const inside = (p, g) => { let c = false; for (let i = 0, k = g.length - 1; i < g.length; k = i++) if ((g[i].lat > p.lat) !== (g[k].lat > p.lat) && p.lon < (g[k].lon - g[i].lon) * (p.lat - g[i].lat) / (g[k].lat - g[i].lat) + g[i].lon) c = !c; return c; };
const holder = g => { const p = g[g.length >> 1]; return areas.filter(a => p.lat >= a.a && p.lat <= a.b && p.lon >= a.c && p.lon <= a.d && inside(p, a.g)).sort((x, y) => (x.b - x.a) - (y.b - y.a))[0]; };
function thin(g, tol = 7) { if (g.length < 3) return g; const a = g[0], b = g[g.length - 1], X = p => [(p.lon - a.lon) * 102600, (p.lat - a.lat) * 111195], [bx, by] = X(b), L = Math.hypot(bx, by); let m = 0, k = 0; for (let i = 1; i < g.length - 1; i++) { const [x, y] = X(g[i]), d = L ? Math.abs(x * by - y * bx) / L : Math.hypot(x, y); if (d > m) { m = d; k = i; } } return m > tol ? [...thin(g.slice(0, k + 1), tol).slice(0, -1), ...thin(g.slice(k), tol)] : [a, b]; }
const r = []; for (const e of j.elements) {
  const t = e.tags || {}, g = e.geometry; if (e.type !== 'way' || !g || !(t.highway || t.leisure === 'track')) continue; if (/^(no|private|customers)$/.test(t.access || '') || /^-/.test(t.level || t.layer || '') || (t.sport && t.leisure === 'track' && !/running|athletics/.test(t.sport))) continue;
  const h = holder(g), L = len(g); if (t.highway === 'track' && !h?.park) continue; if (L < (h?.park ? 60 : t.highway === 'cycleway' ? 150 : t.leisure ? 150 : 300)) continue; // short bits outside parks are alleys and station exits
  if (!t.leisure && h && !h.park) continue; const n = (t['name:zh'] || t.name || '').replace(/[（(].*?[）)]/g, '').trim(), p = thin(g).flatMap(q => [Math.round(q.lat * 1e5), Math.round(q.lon * 1e5)]); for (let i = p.length - 1; i > 1; i--) p[i] -= p[i - 2];
  r.push([h?.park ? h.n : t.leisure === 'track' && h ? h.n + '跑道' : n, t.leisure === 'track' ? 2 : h?.park ? 0 : 1, p]);
}
if (r.length < 100) { console.log('路段太少，不採用：' + r.length); process.exit(0); }
fs.writeFileSync(F, JSON.stringify({ t: Date.now(), r })); console.log(`${r.length} 段，${(fs.statSync(F).size / 1024).toFixed(0)} KB`);
