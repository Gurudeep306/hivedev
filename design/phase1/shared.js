/* Hive — phase 1 design drafts. Shared content + renderers.
   Static mock-ups with sample data only. Nothing here talks to a server. */
(function () {
  const q = new URLSearchParams(location.search);
  const DIR = document.documentElement.dataset.dir; // A | B | C
  const theme = q.get('theme') || 'light';
  const screen = q.get('screen') || 'home';
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.screen = screen;

  /* ---------- helpers ---------- */
  const NS = 'http://www.w3.org/2000/svg';
  const h = (tag, attrs = {}, ...kids) => {
    const el = tag.startsWith('svg:') ? document.createElementNS(NS, tag.slice(4)) : document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === false || v == null) continue;
      if (k === 'html') el.innerHTML = v; else el.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat()) if (k != null) el.append(k.nodeType ? k : document.createTextNode(k));
    return el;
  };
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  /* deterministic random */
  function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
  function hash(str) { let x = 2166136261; for (const c of str) x = Math.imul(x ^ c.charCodeAt(0), 16777619); return x >>> 0; }

  /* ---------- textures (generated, free) ---------- */
  function grainTile(alpha) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'); const img = g.createImageData(128, 128); const r = rng(7);
    for (let i = 0; i < img.data.length; i += 4) { const v = r() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = alpha; }
    g.putImageData(img, 0, 0); return c.toDataURL('image/png');
  }
  document.documentElement.style.setProperty('--grain', `url(${grainTile(theme === 'dark' ? 14 : 18)})`);

  /* ---------- status shapes ---------- */
  const SHAPES = {
    needs: { label: 'Needs you', d: 'M6 1 L11 6 L6 11 L1 6 Z', fill: true },
    live: { label: 'Live', circle: true, half: true },
    ok: { label: 'Done', circle: true, fill: true },
    warn: { label: 'Warning', d: 'M6 1.5 L11 10.5 L1 10.5 Z', fill: true },
    fail: { label: 'Failed', d: 'M2 2 H10 V10 H2 Z', fill: true },
    idle: { label: 'Idle', circle: true },
  };
  function shape(kind, size = 12) {
    const s = SHAPES[kind];
    const svg = h('svg:svg', { width: size, height: size, viewBox: '0 0 12 12', class: `shape shape-${kind}`, 'aria-hidden': 'true' });
    if (s.circle) {
      svg.append(h('svg:circle', { cx: 6, cy: 6, r: 4.6, fill: s.fill ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': 1.4 }));
      if (s.half) svg.append(h('svg:path', { d: 'M6 1.4 A4.6 4.6 0 0 1 6 10.6 Z', fill: 'currentColor' }));
    } else svg.append(h('svg:path', { d: s.d, fill: 'currentColor' }));
    return svg;
  }
  const status = (kind, text) => h('span', { class: `status st-${kind}` }, shape(kind), h('span', {}, text || SHAPES[kind].label));

  /* ---------- icons (inline stroke SVG) ---------- */
  const ICONS = {
    home: 'M3 10.5 L12 3.5 L21 10.5 M5.5 9 V20 H18.5 V9',
    runs: 'M7 5 L19 12 L7 19 Z',
    projects: 'M3 6.5 H9.5 L11.5 8.5 H21 V19 H3 Z',
    fuel: 'M4 17 A8.5 8.5 0 1 1 20 17 M12 17 L16 10',
    keyring: 'M8.5 15.5 A4.5 4.5 0 1 1 12 11 L20 3 M16.5 6.5 L19 9 M14 9 L16 11',
    bridge: 'M3 16 H21 M6 16 V10 M18 16 V10 M3 10 Q12 3 21 10 M10 16 V12 M14 16 V12',
    agents: 'M8 8 H16 V16 H8 Z M12 3 V8 M12 16 V21 M3 12 H8 M16 12 H21',
    control: 'M12 3 L19.5 6 V12 C19.5 16.5 16 19.5 12 21 C8 19.5 4.5 16.5 4.5 12 V6 Z',
    settings: 'M12 9 A3 3 0 1 0 12 15 A3 3 0 1 0 12 9 M12 2.5 V5 M12 19 V21.5 M2.5 12 H5 M19 12 H21.5 M5.3 5.3 L7 7 M17 17 L18.7 18.7 M5.3 18.7 L7 17 M17 7 L18.7 5.3',
    search: 'M10.5 4 A6.5 6.5 0 1 0 10.5 17 A6.5 6.5 0 1 0 10.5 4 M15.5 15.5 L20.5 20.5',
    inbox: 'M3 13 L6 5 H18 L21 13 V19 H3 Z M3 13 H8 L9.5 15.5 H14.5 L16 13 H21',
    key: 'M7.5 14.5 A4 4 0 1 1 11 10 L19 10 V13 M16 10 V12.5',
    terminal: 'M4 5 H20 V19 H4 Z M7.5 9.5 L10 12 L7.5 14.5 M12 15 H16',
    check: 'M5 12.5 L10 17 L19 7',
    laptop: 'M5 6 H19 V15 H5 Z M3 18 H21',
    arrow: 'M5 12 H19 M14 7 L19 12 L14 17',
  };
  const icon = (name, size = 18) => h('svg:svg', { width: size, height: size, viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, h('svg:path', { d: ICONS[name] }));
  const kbd = (t) => h('kbd', {}, t);

  /* ---------- sample data (clearly sample) ---------- */
  const NOW = 'Mon 14 Dec · 10:42 IST';
  const NEEDS = [
    { kind: 'approval', agent: 'Claude Agent', via: 'MacBook', run: 'Run 41 · nexora', title: 'Wants to run a command', code: 'pnpm add zod@4', note: 'Adds 1 package · licence MIT · 31 M weekly downloads', actions: ['Approve once', 'Always for this project', 'Reject'] },
    { kind: 'order', agent: 'Master · Claude Agent', run: 'Work Order 42 · hivedev', title: 'Ready to sign: Bridge pairing flow', note: '3 workers · Claude Agent, Codex, Copilot · budget ₹0 (plans only) · about 40 min', actions: ['Review and sign', 'Later'] },
  ];
  const RUNS = [
    { id: 'Run 41', project: 'nexora', title: 'GST invoice export', master: 'Claude Agent', step: 4, of: 7, kind: 'live', state: 'Building' },
    { id: 'Run 40', project: 'hivedev', title: 'Fuel ledger reconciliation', master: 'Codex', step: 6, of: 6, kind: 'live', state: 'CI running' },
    { id: 'Run 39', project: 'hivedev-docs', title: 'Install guide for Windows', master: 'Copilot cloud', step: 5, of: 5, kind: 'needs', state: 'Waiting for review' },
    { id: 'Run 38', project: 'nexora', title: 'Fix rounding in cart totals', master: 'Claude Agent', step: 5, of: 5, kind: 'ok', state: 'Merged' },
  ];
  const FUEL = [
    { name: 'Claude Max', route: 'via Bridge · MacBook', window: '5-hour window', pct: 38, reset: 'resets 14:20', cost: 'plan' },
    { name: 'ChatGPT Plus', route: 'via Bridge · Codex', window: 'Weekly', pct: 54, reset: 'resets Thu 09:00', cost: 'plan' },
    { name: 'GitHub Copilot Pro', route: 'CLI + cloud agent', window: 'AI credits · Dec', pct: 27, reset: 'resets 1 Jan', cost: 'plan' },
    { name: 'OpenRouter', route: 'key “hivedev” · cap $10', window: 'Key cap', pct: 31, reset: 'resets weekly · Mon', cost: '$3.12' },
  ];
  const LEDGER = [
    ['10:38', 'Run 41', 'Claude Agent', 'claude-opus (plan)', '182 k', '9.4 k', '₹0', 'plan'],
    ['10:31', 'Run 40', 'Codex', 'gpt (plan)', '96 k', '6.1 k', '₹0', 'plan'],
    ['10:24', 'Run 41', 'OpenRouter', 'qwen-coder :free', '12 k', '1.8 k', '₹0', 'free'],
    ['10:09', 'Run 39', 'Copilot cloud', 'copilot agent', '—', '—', '3 credits', 'plan'],
    ['09:52', 'Review', 'OpenRouter', 'deepseek-chat', '41 k', '2.2 k', '$0.04', 'paid'],
    ['09:40', 'Run 38', 'Claude Agent', 'claude-sonnet (plan)', '64 k', '4.0 k', '₹0', 'plan'],
  ];
  const BRIEF = 'Overnight the hive merged one change to nexora — the cart rounding fix — and opened two runs. Claude is at 38% of its five-hour window and resets at 14:20. Nothing failed. Two things are waiting for you.';

  /* ---------- decorative generators ---------- */
  // Guilloché rosette: layered hypotrochoids, deterministic from a name.
  function rosette(size, seed, layers = 4) {
    const r = rng(hash(seed));
    const svg = h('svg:svg', { viewBox: `-1 -1 2 2`, width: size, height: size, class: 'rosette', 'aria-hidden': 'true' });
    for (let L = 0; L < layers; L++) {
      const R = 1, rr = [0.21, 0.27, 0.33, 0.38][L % 4] + r() * 0.02, d = 0.18 + r() * 0.22;
      const scale = 0.94 - L * 0.13; let pts = '';
      const turns = 60, steps = 2400;
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * Math.PI * 2 * turns * 0.25;
        const x = (R - rr) * Math.cos(t) + d * Math.cos(((R - rr) / rr) * t);
        const y = (R - rr) * Math.sin(t) - d * Math.sin(((R - rr) / rr) * t);
        const m = scale / (R - rr + d);
        pts += `${i ? 'L' : 'M'}${(x * m).toFixed(4)} ${(y * m).toFixed(4)}`;
      }
      svg.append(h('svg:path', { d: pts, fill: 'none', stroke: 'currentColor', 'stroke-width': 0.0028 + L * 0.0004, opacity: 0.9 - L * 0.12 }));
    }
    return svg;
  }
  // Topographic contours for Cartographer.
  function contours(w, hgt, seed) {
    const r = rng(hash(seed));
    const svg = h('svg:svg', { viewBox: `0 0 ${w} ${hgt}`, width: '100%', height: '100%', preserveAspectRatio: 'xMidYMid slice', class: 'contours', 'aria-hidden': 'true' });
    const centers = Array.from({ length: 4 }, () => ({ x: r() * w, y: r() * hgt, k: [r() * 6, r() * 6, r() * 6] }));
    for (const c of centers) {
      for (let lvl = 1; lvl <= 14; lvl++) {
        const base = lvl * 34; let d = '';
        for (let i = 0; i <= 180; i++) {
          const a = (i / 180) * Math.PI * 2;
          const rad = base * (1 + 0.16 * Math.sin(3 * a + c.k[0]) + 0.09 * Math.sin(5 * a + c.k[1] + lvl * 0.2) + 0.05 * Math.sin(9 * a + c.k[2]));
          d += `${i ? 'L' : 'M'}${(c.x + rad * Math.cos(a)).toFixed(1)} ${(c.y + rad * 0.8 * Math.sin(a)).toFixed(1)}`;
        }
        svg.append(h('svg:path', { d: d + 'Z', fill: 'none', stroke: 'currentColor', 'stroke-width': lvl % 5 === 0 ? 1.1 : 0.6 }));
      }
    }
    return svg;
  }

  /* ---------- dials (one per direction) ---------- */
  function dialEngraved(f, size = 168) {
    const svg = h('svg:svg', { viewBox: '-100 -100 200 150', width: size, height: size * 0.75, class: 'dial', role: 'img', 'aria-label': `${f.name}: ${f.pct}% of ${f.window}` });
    const a0 = -210, a1 = 30, ang = (p) => ((a0 + (a1 - a0) * p / 100) * Math.PI) / 180;
    const P = (p, rad) => [Math.cos(ang(p)) * rad, Math.sin(ang(p)) * rad];
    const arc = (p0, p1, rad) => { const [x0, y0] = P(p0, rad), [x1, y1] = P(p1, rad); return `M${x0} ${y0} A${rad} ${rad} 0 ${p1 - p0 > 75 ? 1 : 0} 1 ${x1} ${y1}`; };
    svg.append(h('svg:path', { d: arc(0, 100, 82), class: 'dial-track', fill: 'none' }));
    svg.append(h('svg:path', { d: arc(0, Math.min(f.pct, 80), 82), class: 'dial-used', fill: 'none' }));
    if (f.pct > 80) svg.append(h('svg:path', { d: arc(80, Math.min(f.pct, 100), 82), class: 'dial-hot', fill: 'none' }));
    for (let p = 0; p <= 100; p += 2.5) {
      const major = p % 10 === 0, [x0, y0] = P(p, 80), [x1, y1] = P(p, major ? 68 : 74);
      svg.append(h('svg:line', { x1: x0, y1: y0, x2: x1, y2: y1, class: major ? 'tick major' : 'tick' }));
      if (p % 50 === 0) { const [tx, ty] = P(p, 56); svg.append(h('svg:text', { x: tx, y: ty + 3, class: 'dial-num', 'text-anchor': 'middle' }, String(p))); }
    }
    const [nx, ny] = P(f.pct, 74);
    svg.append(h('svg:line', { x1: 0, y1: 0, x2: nx, y2: ny, class: 'needle' }));
    svg.append(h('svg:circle', { cx: 0, cy: 0, r: 5.5, class: 'needle-cap' }));
    svg.append(h('svg:text', { x: 0, y: 36, class: 'dial-read', 'text-anchor': 'middle' }, `${f.pct}%`));
    return svg;
  }
  function dialInstrument(f) {
    const seg = 24, on = Math.round((f.pct / 100) * seg);
    const bar = h('div', { class: 'ledbar', role: 'img', 'aria-label': `${f.name}: ${f.pct}%` });
    for (let i = 0; i < seg; i++) bar.append(h('i', { class: i < on ? (i >= seg * 0.8 ? 'on hot' : 'on') : '' }));
    return h('div', { class: 'instr' }, h('div', { class: 'lcd' }, h('span', { class: 'lcd-num' }, String(f.pct).padStart(3, ' ')), h('span', { class: 'lcd-unit' }, '%')), bar, h('div', { class: 'scale' }, h('span', {}, '0'), h('span', {}, '50'), h('span', {}, '80'), h('span', {}, '100')));
  }
  function dialCompass(f, size = 150) {
    const svg = h('svg:svg', { viewBox: '-100 -100 200 200', width: size, height: size, class: 'dial compass', role: 'img', 'aria-label': `${f.name}: ${f.pct}%` });
    svg.append(h('svg:circle', { r: 84, class: 'dial-track', fill: 'none' }));
    for (let i = 0; i < 72; i++) { const a = (i / 72) * Math.PI * 2 - Math.PI / 2, major = i % 9 === 0; svg.append(h('svg:line', { x1: Math.cos(a) * 92, y1: Math.sin(a) * 92, x2: Math.cos(a) * (major ? 80 : 86), y2: Math.sin(a) * (major ? 80 : 86), class: major ? 'tick major' : 'tick' })); }
    const a = (f.pct / 100) * Math.PI * 2, large = f.pct > 50 ? 1 : 0;
    svg.append(h('svg:path', { d: `M0 -84 A84 84 0 ${large} 1 ${Math.sin(a) * 84} ${-Math.cos(a) * 84}`, class: f.pct > 80 ? 'dial-arc hot' : 'dial-arc', fill: 'none' }));
    svg.append(h('svg:text', { x: 0, y: 10, class: 'dial-read', 'text-anchor': 'middle' }, `${f.pct}%`));
    svg.append(h('svg:text', { x: 0, y: 34, class: 'dial-num', 'text-anchor': 'middle' }, f.window.toUpperCase()));
    return svg;
  }
  const dial = (f, small) => DIR === 'A' ? dialEngraved(f, small ? 132 : 176) : DIR === 'B' ? dialInstrument(f) : dialCompass(f, small ? 118 : 150);

  /* ---------- shell ---------- */
  const NAV = [['home', 'Home'], ['runs', 'Runs'], ['projects', 'Projects'], ['fuel', 'Fuel Station'], ['keyring', 'Keyring'], ['bridge', 'Bridge'], ['agents', 'Agents & Models'], ['control', 'Control Room'], ['settings', 'Settings']];
  function shell(active, main) {
    const rail = h('nav', { class: 'rail', 'aria-label': 'Main' },
      h('div', { class: 'brand' }, h('span', { class: 'brand-mark' }, DIR === 'A' ? rosette(26, 'hive', 2) : hexMark()), h('span', { class: 'brand-name' }, 'Hive')),
      h('ul', {}, NAV.map(([k, t]) => h('li', {}, h('a', { href: '#', class: k === active ? 'active' : '', 'aria-current': k === active ? 'page' : false }, icon(k), h('span', {}, t), k === 'home' ? h('span', { class: 'count needs' }, '2') : null)))),
      h('div', { class: 'rail-foot' }, h('div', { class: 'me' }, h('span', { class: 'avatar' }, 'GD'), h('span', {}, h('b', {}, 'Gurudeep'), h('small', {}, 'Owner · hivedev.in')))));
    const top = h('header', { class: 'topbar' },
      h('div', { class: 'crumbs' }, h('span', {}, 'hivedev.in'), h('span', { class: 'sep' }, '/'), h('b', {}, active === 'fuel' ? 'Fuel Station' : 'Home')),
      h('button', { class: 'cmdk', type: 'button' }, icon('search', 16), h('span', {}, 'Search or ask the hive'), h('span', { class: 'keys' }, kbd('⌘'), kbd('K'))),
      h('div', { class: 'top-right' },
        h('div', { class: 'fuel-mini', title: 'Fuel today' }, h('span', { class: 'mini-label' }, 'Fuel'), h('span', { class: 'mini-bars' }, h('i', { style: '--p:38%' }), h('i', { style: '--p:54%' }))),
        h('span', { class: 'pill bridge' }, shape('live'), h('span', {}, 'Bridge · MacBook')),
        h('a', { href: '#', class: 'pill inbox' }, shape('needs'), h('span', {}, '2 need you')),
        h('span', { class: 'avatar sm' }, 'GD')));
    return h('div', { class: 'app' }, rail, h('div', { class: 'main' }, top, main));
  }
  function hexMark() {
    const svg = h('svg:svg', { viewBox: '-12 -12 24 24', width: 26, height: 26, 'aria-hidden': 'true' });
    const hex = (r) => Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 3 * i - Math.PI / 2; return `${(Math.cos(a) * r).toFixed(2)},${(Math.sin(a) * r).toFixed(2)}`; }).join(' ');
    svg.append(h('svg:polygon', { points: hex(10.5), fill: 'none', stroke: 'currentColor', 'stroke-width': 1.4 }), h('svg:polygon', { points: hex(5), fill: 'currentColor' }));
    return svg;
  }

  /* ---------- screens ---------- */
  function signIn() {
    const art = DIR === 'A' ? h('div', { class: 'signin-art' }, rosette(620, 'hivedev.in', 5)) : DIR === 'C' ? h('div', { class: 'signin-art' }, contours(1440, 900, 'sign-in')) : h('div', { class: 'signin-art' });
    const form = h('form', { class: 'signin', onsubmit: 'return false' },
      DIR === 'B' ? h('div', { class: 'plate' }, h('span', { class: 'screw' }), h('span', { class: 'screw' }), h('span', { class: 'screw' }), h('span', { class: 'screw' })) : null,
      h('div', { class: 'signin-mark' }, DIR === 'A' ? rosette(64, 'hive', 3) : hexMark()),
      h('p', { class: 'kicker' }, DIR === 'C' ? 'Survey station · hivedev.in' : 'hivedev.in'),
      h('h1', { class: 'display-xl' }, 'Hive'),
      h('p', { class: 'lede' }, DIR === 'B' ? 'Mission console for every AI you pay for.' : 'Your mission room for building with every AI you pay for.'),
      h('label', { class: 'field' }, h('span', { class: 'label' }, 'Email or username'), h('input', { type: 'text', autocomplete: 'username webauthn', value: 'gurudeep', 'aria-describedby': 'pk-hint' })),
      h('button', { class: 'btn primary lg', type: 'submit' }, icon('key', 18), h('span', {}, 'Sign in with passkey')),
      h('p', { class: 'hint', id: 'pk-hint' }, 'Touch ID, Windows Hello or your phone.'),
      h('div', { class: 'alt' }, h('a', { href: '#' }, 'Use password instead'), h('span', { class: 'dot' }, '·'), h('a', { href: '#' }, 'Use a recovery code')));
    const foot = h('footer', { class: 'signin-foot' }, h('span', {}, 'Open source · AGPL-3.0'), h('span', {}, 'v0.1.0 · draft'), h('span', {}, NOW));
    return h('main', { class: 'signin-page' }, art, form, foot);
  }

  function needsCard(n) {
    return h('article', { class: 'card needs-card' },
      h('div', { class: 'card-kicker' }, status('needs'), h('span', { class: 'muted' }, n.run)),
      h('h3', {}, n.title),
      h('p', { class: 'byline' }, h('span', { class: 'agent-mono' }, n.agent.split(' ').map((w) => w[0]).join('').slice(0, 2)), h('span', {}, n.agent), n.via ? h('span', { class: 'muted' }, `· via Bridge · ${n.via}`) : null),
      n.code ? h('pre', { class: 'well' }, h('code', {}, '$ ' + n.code)) : null,
      h('p', { class: 'note' }, n.note),
      h('div', { class: 'actions' }, n.actions.map((a, i) => h('button', { type: 'button', class: i === 0 ? 'btn primary' : i === n.actions.length - 1 && n.actions.length > 2 ? 'btn ghost danger' : 'btn secondary' }, a))));
  }
  function runsTable() {
    return h('table', { class: 'ledger runs' },
      h('thead', {}, h('tr', {}, ['Run', 'Project', 'Task', 'Master', 'Progress', 'State'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, RUNS.map((r) => h('tr', {},
        h('td', { class: 'mono' }, r.id), h('td', {}, r.project), h('td', { class: 'strong' }, r.title), h('td', {}, r.master),
        h('td', {}, h('span', { class: 'steps', role: 'img', 'aria-label': `step ${r.step} of ${r.of}` }, Array.from({ length: r.of }, (_, i) => h('i', { class: i < r.step ? 'done' : '' }))), h('span', { class: 'num muted' }, ` ${r.step}/${r.of}`)),
        h('td', {}, status(r.kind, r.state))))));
  }

  function home() {
    const mast = DIR === 'A'
      ? h('div', { class: 'masthead' }, h('p', { class: 'kicker' }, 'Monday, 14 December 2026 · Morning edition'), h('h1', { class: 'display' }, 'The Hive'), h('p', { class: 'kicker right' }, 'hivedev.in · 3 projects · 1 Bridge online'))
      : DIR === 'B'
        ? h('div', { class: 'masthead console' }, h('div', {}, h('p', { class: 'kicker' }, 'Console · Monday 14 December'), h('h1', { class: 'display' }, 'Good morning, Gurudeep')), h('div', { class: 'lcd clock' }, h('span', { class: 'lcd-num' }, '10:42'), h('span', { class: 'lcd-unit' }, 'IST')))
        : h('div', { class: 'masthead survey' }, h('div', {}, h('p', { class: 'kicker' }, 'Daily survey · 14 December 2026'), h('h1', { class: 'display' }, 'Where the hive stands')), h('p', { class: 'coords' }, '3 projects · 4 routes · 1 station online'));
    const brief = h('section', { class: 'card brief', 'aria-labelledby': 'brief-h' }, h('h2', { id: 'brief-h', class: 'label' }, DIR === 'C' ? 'Field notes' : 'The brief'), h('p', { class: 'lede-text' }, BRIEF));
    const fuel = h('section', { class: 'card fuel-today', 'aria-labelledby': 'fuel-h' },
      h('div', { class: 'section-head' }, h('h2', { id: 'fuel-h', class: 'label' }, 'Fuel today'), h('a', { href: '#', class: 'link' }, 'Fuel Station')),
      h('div', { class: 'mini-dials' }, FUEL.slice(0, 3).map((f) => h('div', { class: 'mini-dial' }, dial(f, true), h('b', {}, f.name), h('small', { class: 'muted' }, `${f.window} · ${f.reset}`)))));
    return shell('home', h('main', { class: 'content home' }, mast,
      h('div', { class: 'grid' },
        h('div', { class: 'col-main' },
          h('section', { 'aria-labelledby': 'needs-h' }, h('div', { class: 'section-head' }, h('h2', { id: 'needs-h', class: 'title' }, 'Needs you'), h('span', { class: 'count needs' }, '2')), h('div', { class: 'needs-list' }, NEEDS.map(needsCard))),
          h('section', { 'aria-labelledby': 'floor-h' }, h('div', { class: 'section-head' }, h('h2', { id: 'floor-h', class: 'title' }, DIR === 'B' ? 'Active channels' : DIR === 'C' ? 'Expeditions' : 'On the floor'), h('a', { href: '#', class: 'link' }, 'All runs')), h('div', { class: 'card flush' }, runsTable()))),
        h('aside', { class: 'col-side' }, brief, fuel))));
  }

  function fuelStation() {
    const head = h('div', { class: 'page-head' }, h('div', {}, h('p', { class: 'kicker' }, 'Every limit in one place · sample data'), h('h1', { class: 'display' }, 'Fuel Station')),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Range' }, ['Today', 'Week', 'Month'].map((t, i) => h('button', { type: 'button', 'aria-pressed': i === 0 ? 'true' : 'false' }, t))));
    const dials = h('div', { class: 'dials' }, FUEL.map((f) => h('article', { class: 'card source' },
      h('div', { class: 'source-head' }, h('span', { class: 'agent-mono lg' }, f.name.split(' ').map((w) => w[0]).join('').slice(0, 2)), h('div', {}, h('h3', {}, f.name), h('small', { class: 'muted' }, f.route))),
      h('div', { class: 'source-dial' }, dial(f)),
      h('dl', { class: 'facts' }, h('div', {}, h('dt', {}, 'Window'), h('dd', {}, f.window)), h('div', {}, h('dt', {}, 'Resets'), h('dd', { class: 'num' }, f.reset.replace('resets ', ''))), h('div', {}, h('dt', {}, 'Cost'), h('dd', { class: 'num' }, f.cost === 'plan' ? '₹0 · plan' : f.cost))),
      h('p', { class: 'fresh' }, h('span', { class: 'muted' }, 'last read 1 min ago')))));
    // reset ruler (24 h IST)
    const marks = [[5.5, 'OpenRouter free · 05:30'], [13.5, 'Gemini · 13:30'], [14.33, 'Claude 5-h · 14:20']];
    const ruler = h('section', { class: 'card ruler-card', 'aria-labelledby': 'reset-h' }, h('div', { class: 'section-head' }, h('h2', { id: 'reset-h', class: 'label' }, 'Resets today · IST'), h('span', { class: 'muted' }, 'now 10:42')),
      h('div', { class: 'ruler' }, Array.from({ length: 25 }, (_, i) => h('span', { class: i % 6 === 0 ? 'rt major' : 'rt', style: `left:${(i / 24) * 100}%` }, i % 6 === 0 ? h('em', {}, String(i).padStart(2, '0')) : null)),
        h('span', { class: 'now', style: `left:${(10.7 / 24) * 100}%` }), marks.map(([t, l], i) => h('span', { class: 'mark', style: `left:${(t / 24) * 100}%;height:${64 - (i % 3) * 20}px` }, h('b', {}, l)))));
    const forecast = h('section', { class: 'card forecast', 'aria-labelledby': 'fc-h' }, h('h2', { id: 'fc-h', class: 'label' }, 'Forecast'),
      h('ul', {}, h('li', {}, status('ok'), h('span', {}, 'Claude lasts until the 14:20 reset at today’s pace.')), h('li', {}, status('warn'), h('span', {}, 'ChatGPT weekly reaches 80% on Wednesday afternoon.')), h('li', {}, status('ok'), h('span', {}, 'OpenRouter key stays under its $10 cap this week (~$5.40).'))));
    const table = h('section', { class: 'card flush', 'aria-labelledby': 'led-h' }, h('div', { class: 'section-head pad' }, h('h2', { id: 'led-h', class: 'label' }, 'Ledger'), h('a', { href: '#', class: 'link' }, 'Export CSV')),
      h('table', { class: 'ledger' }, h('thead', {}, h('tr', {}, ['Time', 'Run', 'Source', 'Model', 'In', 'Out', 'Cost'].map((t, i) => h('th', { scope: 'col', class: i >= 4 ? 'r' : '' }, t)))),
        h('tbody', {}, LEDGER.map((r) => h('tr', {}, h('td', { class: 'num muted' }, r[0]), h('td', { class: 'mono' }, r[1]), h('td', {}, r[2]), h('td', { class: 'mono sm' }, r[3]), h('td', { class: 'num r' }, r[4]), h('td', { class: 'num r' }, r[5]), h('td', { class: 'num r' }, h('span', { class: `cost c-${r[7]}` }, r[6]))))),
        h('tfoot', {}, h('tr', {}, h('td', { colspan: 6 }, 'Total today'), h('td', { class: 'num r total' }, '$0.04 + plans')))));
    return shell('fuel', h('main', { class: 'content fuel' }, head, dials, h('div', { class: 'fuel-row' }, ruler, forecast), table));
  }

  const root = document.getElementById('root');
  root.append(screen === 'signin' ? signIn() : screen === 'fuel' ? fuelStation() : home());
  document.fonts.ready.then(() => document.documentElement.classList.add('ready'));
})();
