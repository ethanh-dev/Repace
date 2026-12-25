/* Copyright (c) 2026 ethanh-dev. All rights reserved. See LICENSE. */
// Runs before the page draws, so the wrong colours never flash. Light unless the person picks another.
const Theme = {
  get: () => { try { return localStorage.getItem('run-theme') || 'light'; } catch { return 'light'; } },
  apply() { const t = Theme.get(), d = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme:dark)').matches); document.documentElement.dataset.theme = d ? 'dark' : 'light'; let m = document.querySelector('meta[name=theme-color]'); if (!m) { m = document.createElement('meta'); m.name = 'theme-color'; document.head.append(m); } m.content = d ? '#1c1f24' : '#ffffff'; },
  set(t) { try { localStorage.setItem('run-theme', t); } catch { } Theme.apply(); document.dispatchEvent(new Event('theme')); },
};
Theme.apply(); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => { if (Theme.get() === 'auto') Theme.set('auto'); });
