/* Copyright (c) 2026 ethanh-dev. All rights reserved. See LICENSE. */
// Finds repeated laps and stretches off the main thread.
importScripts('engine.js');
onmessage = e => {
  const E = RunEngine, runs = e.data.tracks.map(k => ({ tr: E.expand(k) })).sort((a, b) => a.tr.t0 - b.tr.t0);
  const loops = E.findLoops(runs), segs = E.discover(runs, { skip: loops, minRuns: 3, max: 8 });
  postMessage([...loops, ...segs].map(g => ({ la: g.la, lo: g.lo, at: g.at, len: Math.round(g.len), ref: Math.round(g.med || g.len), loop: g.loop || 0, dir: g.dir || '', n: g.n, ef: g.ef })));
};
