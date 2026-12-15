// Sets the theme before first paint (no flash). External file so the CSP needs no inline script.
try { var t = localStorage.getItem('hive-theme') || 'dark'; document.documentElement.dataset.theme = t === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : t;
  var m = document.querySelector("meta[name=theme-color]"); if (m) m.setAttribute("content", document.documentElement.dataset.theme === "light" ? "#f3f1ec" : "#0b0a09"); } catch (e) {}
