// Sets the theme before first paint (no flash). External file so the CSP needs no inline script.
try { var t = localStorage.getItem('hive-theme') || 'system'; document.documentElement.dataset.theme = t === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : t; } catch (e) {}
