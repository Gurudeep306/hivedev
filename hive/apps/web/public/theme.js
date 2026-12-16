// Sets the theme and look before first paint (no flash). External file so the CSP needs no inline script.
try { var t = localStorage.getItem('hive-theme') || 'dark', r = document.documentElement; r.dataset.theme = t === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : t;
  var m = document.querySelector("meta[name=theme-color]"); if (m) m.setAttribute("content", r.dataset.theme === "light" ? "#f3f1ec" : "#0b0a09");
  var l = JSON.parse(localStorage.getItem('hive-look') || '{}'); if (l.text) r.dataset.text = l.text; if (l.width) r.dataset.width = l.width; if (l.motion) r.dataset.motion = l.motion; } catch (e) {}
