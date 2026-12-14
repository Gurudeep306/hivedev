/* Hive · Phase 1 v2 stills. ?screen=signin|home|fuel|logo&theme=dark|light. Sample data only. */
(() => {
  const q = new URLSearchParams(location.search);
  const screen = q.get('screen') || 'home';
  document.documentElement.dataset.theme = q.get('theme') || 'dark';
  const NS = 'http://www.w3.org/2000/svg';

  function h(tag, attrs, ...kids) {
    const svg = tag.startsWith('svg:');
    const el = svg ? document.createElementNS(NS, tag.slice(4)) : document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'html') el.innerHTML = v; else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(Infinity)) { if (c == null || c === false) continue; el.append(c.nodeType ? c : document.createTextNode(String(c))); }
    return el;
  }
  // seeded random
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  const ICONS = {
    home: '<path d="M3.5 10.5 12 3.5l8.5 7"/><path d="M5.5 9v11h13V9"/><path d="M10 20v-5h4v5"/>',
    inbox: '<path d="M3 13.5h5l1.5 2.5h5l1.5-2.5h5"/><path d="M5.8 5h12.4L21 13.5V19H3v-5.5z"/>',
    runs: '<path d="M7 5v14l11-7z"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    fuel: '<path d="M4.5 20V6a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v14"/><path d="M3 20h12"/><path d="M13.5 10h2a2 2 0 0 1 2 2v3.5a1.5 1.5 0 0 0 3 0V8L18 5.5"/><path d="M7.5 8h3"/>',
    agents: '<rect x="4.5" y="7.5" width="15" height="11.5" rx="3"/><path d="M12 4v3.5M9.5 12.5v1.5M14.5 12.5v1.5"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8.5-8.5M16.5 6.5l2.5 2.5M14.5 8.5l1.8 1.8"/>',
    plug: '<path d="M9 3.5v4.5M15 3.5v4.5"/><path d="M6.5 8h11v3a5.5 5.5 0 0 1-11 0z"/><path d="M12 16.5v4"/>',
    shield: '<path d="M12 3.5 5 6.2v5.3c0 4.2 3 7.6 7 9 4-1.4 7-4.8 7-9V6.2z"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    chev: '<path d="m8 9.5 4 4 4-4"/>',
    updown: '<path d="m8 9 4-4 4 4M8 15l4 4 4-4"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    passkey: '<circle cx="9" cy="8" r="4"/><path d="M3 20a6 6 0 0 1 9.5-4.9"/><circle cx="17.5" cy="14.5" r="2.5"/><path d="M17.5 17v4.5M17.5 19.5H19"/>',
    github: '<path d="M9 19c-4 1.3-4-2-5.5-2.5M14.5 21v-3.2a2.8 2.8 0 0 0-.8-2.2c2.6-.3 5.3-1.3 5.3-5.8a4.5 4.5 0 0 0-1.2-3.1 4.2 4.2 0 0 0-.1-3.1s-1-.3-3.3 1.2a11.3 11.3 0 0 0-6 0C6.1 3.3 5.1 3.6 5.1 3.6a4.2 4.2 0 0 0-.1 3.1 4.5 4.5 0 0 0-1.2 3.1c0 4.5 2.7 5.5 5.3 5.8a2.8 2.8 0 0 0-.8 2.2V21"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5s1-5.9 3.5-8.5"/>',
  };
  const icon = (n) => h('svg:svg', { class: 'i', viewBox: '0 0 24 24', 'aria-hidden': 'true', html: ICONS[n] });
  const st = (k) => h('span', { class: `st ${k}`, 'aria-hidden': 'true' });

  // ── hex geometry ──
  const hexPts = (cx, cy, r, pointy = true) => Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 180 * (60 * i + (pointy ? -90 : 0)); return `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`; }).join(' ');

  // ── logo concepts ──
  // 1 · Cell H: a flat-top cell with the H cut out of it — the brand mark.
  const CELL_H = (() => { const r = 10, y = 8.66, n = 2.55, d = 2.5; return `M${r} 0 L5 ${y} L${n} ${y} L${n} ${d} L${-n} ${d} L${-n} ${y} L-5 ${y} L${-r} 0 L-5 ${-y} L${-n} ${-y} L${-n} ${-d} L${n} ${-d} L${n} ${-y} L5 ${-y} Z`; })();
  const markCell = (s) => h('svg:svg', { class: 'mark', viewBox: '-12 -12 24 24', width: s, height: s, 'aria-hidden': 'true' }, h('svg:path', { d: CELL_H, class: 'kh', stroke: 'currentColor', 'stroke-width': 0, 'stroke-linejoin': 'round' }));
  const markCellRound = (s) => h('svg:svg', { class: 'mark', viewBox: '-12 -12 24 24', width: s, height: s, 'aria-hidden': 'true' }, h('svg:path', { d: CELL_H, class: 'kh', style: 'stroke: var(--honey); stroke-width: 1.6; stroke-linejoin: round' }));
  // 2 · Cube: one cell seen in depth; honey top face.
  const markCube = (s) => { const t = [0, -10], ur = [8.66, -5], lr = [8.66, 5], b = [0, 10], ll = [-8.66, 5], ul = [-8.66, -5], c = [0, 0]; const P = (...p) => p.map((x) => x.join(',')).join(' ');
    return h('svg:svg', { class: 'mark', viewBox: '-12 -12 24 24', width: s, height: s, 'aria-hidden': 'true' },
      h('svg:polygon', { points: P(t, ur, c, ul), class: 'kh', transform: 'translate(0 -0.6)' }), h('svg:polygon', { points: P(ul, c, b, ll), class: 'k1', transform: 'translate(-0.5 0.3)' }), h('svg:polygon', { points: P(c, ur, lr, b), class: 'k2', transform: 'translate(0.5 0.3)' })); };
  // 3 · Trio: three cells, the top one lit.
  const markTrio = (s) => h('svg:svg', { class: 'mark', viewBox: '-12 -12 24 24', width: s, height: s, 'aria-hidden': 'true' },
    h('svg:polygon', { points: hexPts(0, -4.4, 5.3), class: 'kh' }), h('svg:polygon', { points: hexPts(-4.75, 3.85, 5.3), class: 'k1' }), h('svg:polygon', { points: hexPts(4.75, 3.85, 5.3), class: 'k1' }));
  // 4 · Open cell: a cell with an open side and a lit core — the Bridge.
  const markOpen = (s) => h('svg:svg', { class: 'mark', viewBox: '-12 -12 24 24', width: s, height: s, 'aria-hidden': 'true' },
    h('svg:path', { d: 'M8.66 1.5 V5 L0 10 L-8.66 5 V-5 L0 -10 L8.66 -5 V-1.5', fill: 'none', stroke: 'currentColor', 'stroke-width': 3.2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }), h('svg:polygon', { points: hexPts(0, 0, 3.6), class: 'kh' }));
  // 5 · Comb: seven cells, the Master at the centre.
  const markComb = (s) => { const cells = [[0, 0]]; for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i; cells.push([Math.cos(a) * 7.4, Math.sin(a) * 7.4]); }
    return h('svg:svg', { class: 'mark', viewBox: '-12 -12 24 24', width: s, height: s, 'aria-hidden': 'true' }, cells.map(([x, y], i) => h('svg:polygon', { points: hexPts(x, y, 3.9), class: i ? 'k2' : 'kh' }))); };
  // 6 · Stack: the H drawn as two cells joined by a bridge.
  const markStack = (s) => h('svg:svg', { class: 'mark', viewBox: '-12 -12 24 24', width: s, height: s, 'aria-hidden': 'true' },
    h('svg:polygon', { points: hexPts(-5.6, 0, 6.2), class: 'k1' }), h('svg:polygon', { points: hexPts(5.6, 0, 6.2), class: 'kh' }));

  const MARK = markCell;

  // ── sample data ──
  const NEEDS = [
    { title: 'Claude Agent wants to run a command', meta: ['Run 41', 'nexora', 'step 4 of 7'], cmd: 'pnpm add zod@4', note: 'Adds 1 package · MIT licence · 31 M weekly downloads · no install scripts', acts: [['Reject', 'quiet danger'], ['Always allow', 'ghost'], ['Approve', 'primary']] },
    { title: 'Plan ready to sign: Bridge pairing flow', meta: ['Work order 42', 'hivedev', 'Master · Claude Agent'], note: '3 workers — Claude Agent, Codex, Copilot · ₹0 on plans · about 40 minutes · 2 decisions recorded', acts: [['Later', 'quiet'], ['Review plan', 'primary']] },
  ];
  const RUNS = [
    { t: 'GST invoice export', p: 'nexora', id: 41, a: ['CA', 'Claude Agent'], s: 'live', d: 3, of: 7, lab: 'Building', time: '12m' },
    { t: 'Fuel ledger reconciliation', p: 'hivedev', id: 40, a: ['CX', 'Codex'], s: 'live', d: 5, of: 6, lab: 'CI running', time: '31m' },
    { t: 'Install guide for Windows', p: 'hivedev-docs', id: 39, a: ['GH', 'Copilot'], s: 'need', d: 5, of: 5, lab: 'Your review', time: '1h' },
    { t: 'Cart rounding fix', p: 'nexora', id: 38, a: ['CA', 'Claude Agent'], s: 'done', d: 5, of: 5, lab: 'Merged #212', time: '7h' },
  ];
  const FUEL = [
    { n: 'Claude Max', ab: 'C', r: 'Claude Agent · Bridge on MacBook', u: 38, win: '5-hour window', at: '14:20', inn: 'in 3 h 38 m', cost: '₹0', cs: 'plan' },
    { n: 'ChatGPT Plus', ab: 'G', r: 'Codex · Bridge on MacBook', u: 54, win: 'Weekly', at: 'Thu 09:00', inn: 'in 2 d 22 h', cost: '₹0', cs: 'plan' },
    { n: 'GitHub Copilot Pro', ab: 'GH', r: 'Copilot CLI + cloud agent', u: 27, win: 'Premium requests', at: '1 Jan', inn: 'in 18 days', cost: '₹0', cs: 'plan' },
    { n: 'OpenRouter', ab: 'OR', r: 'Key “hivedev” · $10 cap', u: 31, win: 'Key cap', at: 'Mon 05:30', inn: 'in 7 days', cost: '$3.12', cs: 'this month' },
    { n: 'Groq', ab: 'GQ', r: 'Free tier · Llama models', u: 12, win: 'Daily tokens', at: '05:30', inn: 'in 18 h 48 m', cost: 'Free', cs: '' },
    { n: 'GitHub Actions', ab: 'GA', r: 'hivedev · private minutes', u: 84, win: 'Monthly minutes', at: '1 Jan', inn: 'in 18 days', cost: '₹0', cs: 'free tier' },
  ];
  const LEDGER = [
    ['10:38', 'Run 41', 'Claude Agent', '182 k', '₹0'], ['10:31', 'Run 40', 'Codex', '96 k', '₹0'], ['10:12', 'Run 41', 'OpenRouter · deepseek', '41 k', '$0.04'],
    ['09:50', 'Run 39', 'Copilot', '1 req', '₹0'], ['09:05', 'Brief', 'Groq · llama', '12 k', 'Free'], ['08:40', 'CI', 'GitHub Actions', '6 min', '₹0'],
  ];

  // ── shell ──
  function shell(active, crumb, body) {
    const nav = (id, ic, label, count) => h('a', { href: '#', class: id === active ? 'on' : null }, icon(ic), label, count);
    const side = h('aside', { class: 'side canvas-tex' },
      h('button', { class: 'ws' }, MARK(22), h('div', {}, h('div', { class: 'ws-name' }, 'Hive'), h('div', { class: 'ws-sub' }, 'hivedev.in')), icon('updown')),
      h('button', { class: 'search' }, icon('search'), h('span', {}, 'Search or ask'), h('kbd', {}, '⌘K')),
      h('nav', { class: 'nav' },
        nav('home', 'home', 'Home'), nav('inbox', 'inbox', 'Inbox', h('span', { class: 'count need' }, '2')), nav('runs', 'runs', 'Runs', h('span', { class: 'count' }, '3')), nav('projects', 'folder', 'Projects'),
        h('div', { class: 'nav-label' }, 'Resources'),
        nav('fuel', 'fuel', 'Fuel'), nav('agents', 'agents', 'Agents'), nav('keys', 'key', 'Keyring'), nav('bridge', 'plug', 'Bridges'),
        h('div', { class: 'nav-label' }, 'Admin'),
        nav('control', 'shield', 'Control room'), nav('settings', 'gear', 'Settings')),
      h('div', { class: 'side-foot' },
        h('div', { class: 'bridge-card' }, h('b', {}, st('live'), 'MacBook Bridge'), h('span', { class: 'faint', style: 'font-size:12px' }, 'Online · Claude Agent, Codex, Copilot')),
        h('div', { class: 'me' }, h('span', { class: 'avatar' }, 'GD'), h('div', {}, h('b', {}, 'Gurudeep'), h('small', {}, 'Owner')))));
    const bar = h('header', { class: 'bar' },
      h('div', { class: 'crumbs' }, 'hivedev', h('span', {}, '/'), h('b', {}, crumb)),
      h('div', { class: 'right' }, h('span', { class: 'pill' }, st('live'), '3 live'), h('span', { class: 'pill need' }, st('need'), '2 need you'), h('button', { class: 'btn ghost' }, icon('plus'), 'New run')));
    return h('div', { class: 'app' }, side, h('div', { class: 'panel' }, bar, h('div', { class: 'scroll' }, h('main', { class: 'page' }, body))));
  }

  // ── home ──
  function hiveComb() {
    const size = 19, cells = [];
    for (let qq = -2; qq <= 2; qq++) for (let r = Math.max(-2, -qq - 2); r <= Math.min(2, -qq + 2); r++) cells.push([qq, r]);
    cells.sort((a, b) => (Math.abs(a[0]) + Math.abs(a[1]) + Math.abs(a[0] + a[1])) - (Math.abs(b[0]) + Math.abs(b[1]) + Math.abs(b[0] + b[1])) || Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]));
    const states = ['core', 'live', 'live', 'need', 'live', 'done', 'done', 'need', 'done', '', 'done', '', '', '', 'done', '', '', '', ''];
    const svg = h('svg:svg', { class: 'comb', viewBox: '-100 -92 200 184', width: 236, height: 217, role: 'img', 'aria-label': 'Hive: 3 workers live, 2 need you, 5 done' });
    cells.forEach(([qq, r], i) => { const x = size * Math.sqrt(3) * (qq + r / 2), y = size * 1.5 * r; svg.append(h('svg:polygon', { points: hexPts(x, y, size - 2.2), class: `c ${states[i]}`, rx: 2 })); });
    svg.append(h('svg:g', { transform: 'translate(-9 -9) scale(.75)', style: 'color: var(--honey)' }, h('svg:path', { d: CELL_H, class: 'kh', transform: 'translate(12 12)' })));
    return svg;
  }
  function home() {
    const hello = h('section', { class: 'hello' },
      h('p', { class: 'eyebrow' }, 'MON 14 DEC · 10:42 IST'),
      h('h1', { class: 'h1' }, 'Good morning, Gurudeep'),
      h('p', { class: 'lede' }, 'Overnight the hive ', h('b', {}, 'merged the cart rounding fix'), ' into nexora. Three runs are live, ', h('b', {}, 'two things need you'), ', and Claude’s 5-hour window resets at 14:20.'));
    const pulse = h('div', { class: 'pulse' },
      [['live', 'Live runs', '3', 'of 4 today'], ['need', 'Needs you', '2', 'oldest 12 m'], ['done', 'Merged this week', '7', '+2 vs last'], ['', 'Spent today', '₹0', '$0.04 on keys']].map(([s, k, v, sm]) =>
        h('div', {}, h('span', { class: 'k' }, s ? st(s) : icon('fuel'), k), h('span', { class: 'v' }, v, h('small', {}, sm)))));
    const needs = h('div', { class: 'list need-list' }, NEEDS.map((n) =>
      h('article', { class: 'item' }, st('need'),
        h('div', {}, h('h3', {}, n.title), h('div', { class: 'meta' }, n.meta.map((m, i) => h('span', { class: i ? 'dot' : null }, m)))),
        h('div', { class: 'acts' }, n.acts.map(([t, c]) => h('button', { class: `btn ${c}` }, t))),
        h('div', { class: 'body' }, n.cmd ? h('div', { class: 'cmd' }, h('span', { class: 'p' }, '$'), n.cmd) : null, h('p', { class: 'note' }, n.note)))));
    const runs = h('div', { class: 'list' }, RUNS.map((r) =>
      h('div', { class: 'run' }, st(r.s),
        h('div', { style: 'min-width:0' }, h('h3', {}, r.t), h('div', { class: 'sub' }, h('span', { class: 'mono' }, `#${r.id}`), r.p, h('span', {}, '·'), r.lab)),
        h('div', { class: 'agent' }, h('span', { class: 'agent-chip' }, r.a[0]), r.a[1]),
        h('div', { class: `steps ${r.s === 'need' ? 'need' : ''}` }, Array.from({ length: r.of }, (_, i) => h('i', { class: i < r.d ? 'd' : i === r.d && r.s === 'live' ? 'c' : '' }))),
        h('time', {}, r.time))));
    const left = h('div', {},
      h('div', { class: 'sec' }, h('h2', { class: 'h2' }, 'Needs you'), h('a', { href: '#' }, 'Open inbox', icon('arrow'))), needs,
      h('div', { class: 'sec' }, h('h2', { class: 'h2' }, 'Runs'), h('a', { href: '#' }, 'All runs', icon('arrow'))), runs);
    const comb = h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', { class: 'h2' }, 'The hive'), h('a', { href: '#' }, '9 workers')),
      h('div', { class: 'comb-wrap' }, hiveComb()),
      h('div', { class: 'legend' }, h('span', {}, st('live'), 'Live 3'), h('span', {}, st('need'), 'Needs you 2'), h('span', {}, st('done'), 'Done 5')));
    const fuel = h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', { class: 'h2' }, 'Fuel'), h('a', { href: '#' }, 'Open')),
      FUEL.slice(0, 4).map((f) => h('div', { class: 'tank' }, h('div', { class: 'row' }, h('b', {}, f.n), h('span', { class: 'num' }, `${f.u}%`)),
        h('div', { class: `meter ${f.u >= 80 ? 'hot' : ''}` }, h('i', { style: `width:${f.u}%` })), h('small', {}, `${f.win} · resets ${f.at}`))));
    return shell('home', 'Home', [hello, pulse, h('div', { class: 'cols' }, left, h('div', { style: 'padding-top:64px' }, comb, fuel))]);
  }

  // ── fuel ──
  function gauge(u) {
    return h('div', { class: `gauge ${u >= 80 ? 'hot' : ''}`, role: 'img', 'aria-label': `${u}% used` },
      h('div', { class: 'track' }), [25, 50, 75].map((t) => h('span', { class: 'tick', style: `left:${t}%` })), h('span', { class: 'tick limit', style: 'left:80%' }), h('div', { class: 'fill', style: `width:${u}%` }));
  }
  function fuel() {
    const head = h('div', { class: 'head' },
      h('div', { class: 'hello' }, h('p', { class: 'eyebrow' }, 'FUEL · 6 SOURCES · READ 1 MIN AGO'), h('h1', { class: 'h1' }, 'Every limit, one gauge'), h('p', { class: 'lede' }, 'Plans you already pay for come first. Paid keys only run when you allow them, and stop at the cap you set.')),
      h('div', { class: 'actions' }, h('div', { class: 'seg' }, h('button', { class: 'on' }, 'Today'), h('button', {}, 'Week'), h('button', {}, 'Month')), h('button', { class: 'btn ghost' }, icon('plus'), 'Add source')));
    const sum = h('div', { class: 'sum' },
      h('div', { class: 'card' }, h('span', { class: 'k' }, 'Spent this month'), h('span', { class: 'v' }, '₹0 ', h('em', {}, '+ $3.12')), h('span', { class: 's' }, 'Plans covered 96% of work · keys covered the rest')),
      h('div', { class: 'card' }, h('span', { class: 'k' }, 'Next reset'), h('span', { class: 'v' }, '3 h 38 m'), h('span', { class: 's' }, 'Claude Max · 5-hour window at 14:20')),
      h('div', { class: 'card' }, h('span', { class: 'k', style: 'display:flex;gap:8px;align-items:center' }, st('warn'), 'Running low'), h('span', { class: 'v' }, '84%'), h('span', { class: 's' }, 'GitHub Actions minutes · resets 1 Jan')));
    const list = h('div', { class: 'list sources' }, FUEL.map((f) =>
      h('div', { class: 'src' },
        h('div', { class: 'who' }, h('span', { class: 'logo-tile' }, f.ab), h('div', { style: 'min-width:0' }, h('b', {}, f.n), h('small', {}, f.r))),
        gauge(f.u),
        h('span', { class: `pct ${f.u >= 80 ? 'hot' : ''}` }, `${f.u}%`),
        h('div', { class: 'when' }, `${f.win}`, h('small', {}, `resets ${f.at} · ${f.inn}`)),
        h('div', { class: 'cost' }, h('b', {}, f.cost), f.cs ? h('small', {}, f.cs) : null))));
    const hrs = Array.from({ length: 25 }, (_, i) => h('span', { class: `hr ${i % 6 === 0 ? 'm' : ''}`, style: `left:${i / 24 * 100}%` }, i % 6 === 0 ? h('em', {}, String(i).padStart(2, '0')) : null));
    const evs = [[5.5, 'Free tiers', '05:30', 64, 'l'], [14.33, 'Claude 5-hour', '14:20', 40, ''], [19.33, 'Claude 5-hour', '19:20', 72, 'l']].map(([t, l, at, ht, side]) => h('span', { class: `ev ${side}`, style: `left:${t / 24 * 100}%;height:${ht}px` }, h('b', {}, l, h('small', {}, at))));
    const tl = h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', { class: 'h2' }, 'Resets today'), h('span', { class: 'faint', style: 'font-size:12px' }, 'IST')),
      h('div', { class: 'timeline' }, h('div', { class: 'past', style: `width:${10.7 / 24 * 100}%` }), h('div', { class: 'axis' }), hrs, evs, h('span', { class: 'now', style: `left:${10.7 / 24 * 100}%` })));
    const led = h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', { class: 'h2' }, 'Ledger'), h('a', { href: '#' }, 'Export CSV')),
      h('table', { class: 'ledger' }, h('thead', {}, h('tr', {}, ['Time', 'For', 'Source', 'Tokens', 'Cost'].map((c, i) => h('th', { class: i > 2 ? 'r' : null }, c)))),
        h('tbody', {}, LEDGER.map((r) => h('tr', {}, r.map((c, i) => h('td', { class: i === 0 ? 'mono' : i > 2 ? 'r mono' : null }, c)))))));
    return shell('fuel', 'Fuel', [head, h('div', { class: 'sum-wrap' }, sum), h('div', { class: 'sec' }, h('h2', { class: 'h2' }, 'Sources'), h('a', { href: '#' }, 'How readings work', icon('arrow'))), list,
      h('div', { class: 'duo', style: 'margin-top:16px' }, tl, led)]);
  }

  // ── sign in ──
  function field() {
    const W = 760, H = 900, r = 21, w = Math.sqrt(3) * r, rh = 1.5 * r;
    const svg = h('svg:svg', { class: 'field', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' });
    seed = 11;
    for (let row = -1; row * rh < H + r; row++) for (let col = -1; col * w < W + w; col++) {
      const x = col * w + (row % 2 ? w / 2 : 0), y = row * rh;
      // a band sweeping from top-right toward the left; cells shrink like a halftone as they leave it
      const cy = 60 + (W - x) * 0.6 + Math.sin(x / 120) * 46, d = Math.abs(y - cy), v = Math.exp(-(d * d) / (2 * 58 * 58));
      const fade = Math.min(1, (y / H) * 4) * Math.min(1, ((H - y) / H) * 2.4) * (0.9 + rnd() * 0.2);
      const k = v * fade;
      svg.append(h('svg:polygon', { points: hexPts(x, y, r - 2), class: 'cell' }));
      if (k > 0.2) svg.append(h('svg:polygon', { points: hexPts(x, y, (r - 2) * Math.min(1, (k - 0.16) * 1.3)), class: 'cell f' }));
    }
    return svg;
  }
  function signIn() {
    const art = h('div', { class: 'art canvas-tex' }, field(),
      h('div', { class: 'brand' }, MARK(26), 'Hive'),
      h('div', { class: 'claim' }, h('h2', {}, 'Every AI you pay for, ', h('span', {}, 'working as one hive.')),
        h('p', {}, h('span', {}, icon('lock'), 'Private by default'), h('span', {}, icon('github'), 'Open source'), h('span', {}, icon('fuel'), 'Plans first, ₹0 extra'))));
    const form = h('div', { class: 'form-side' },
      h('form', { class: 'form', onsubmit: 'return false' },
        MARK(40),
        h('h1', {}, 'Sign in to Hive'),
        h('p', { class: 'sub' }, 'hivedev.in · private instance'),
        h('button', { class: 'btn primary lg' }, icon('passkey'), 'Continue with passkey'),
        h('button', { class: 'btn ghost lg' }, icon('github'), 'Continue with GitHub'),
        h('div', { class: 'or' }, 'or use your email'),
        h('label', { class: 'l', for: 'em' }, 'Email or username'),
        h('input', { id: 'em', class: 'input', value: 'gurudeep', autocomplete: 'username' }),
        h('button', { class: 'btn ghost lg' }, 'Continue'),
        h('p', { class: 'fine' }, 'New here? Hive is invite-only on this instance. ', h('a', { href: '#' }, 'Ask the owner'), ' or ', h('a', { href: '#' }, 'run your own'), '.')),
      h('div', { class: 'form-foot' }, h('span', {}, 'v0.1 · draft'), h('span', {}, 'AGPL-3.0'), h('span', {}, 'Status: all systems normal')));
    return h('main', { class: 'signin' }, art, form);
  }

  // ── logo sheet ──
  function logos() {
    const C = [
      ['Cell H', markCell, 'One honeycomb cell with the H cut out of it. Reads as “H” and “hive” at once, holds up at 16 px, works in one colour.', true],
      ['Cube', markCube, 'One cell seen in depth: three faces, honey on top. Feels solid and built, but cube marks are common.'],
      ['Trio', markTrio, 'Three cells, one lit: a Master and its workers. Friendly; less ownable.'],
      ['Open cell', markOpen, 'A cell left open on one side with a lit core: the Bridge reaching your machine.'],
      ['Comb', markComb, 'Seven cells around a lit centre: the hive with the Master in the middle. Busy below 20 px.'],
      ['Pair', markStack, 'Two cells side by side, one lit: you and the hive. Simple; weak as an H.'],
    ];
    return h('main', { class: 'sheet' },
      h('p', { class: 'eyebrow' }, 'HIVE · LOGO CONCEPTS · ROUND 2'), h('h1', { class: 'h1', style: 'margin-top:8px' }, 'Six marks, one recommended'),
      h('p', { class: 'lede', style: 'margin-top:10px' }, 'Each mark is shown on light and dark, then at 48, 24 and 16 px — the favicon size is where most marks fail.'),
      h('div', { class: 'concepts' }, C.map(([n, f, d, rec]) => h('article', { class: 'concept' },
        h('div', { class: 'stage' }, h('div', { class: 'lt' }, f(92)), h('div', { class: 'dk' }, f(92))),
        h('div', { class: 'info' }, h('b', {}, n, rec ? h('span', { class: 'rec' }, 'RECOMMENDED') : null), h('p', {}, d), h('div', { class: 'sizes' }, f(48), f(24), f(16)))))),
      h('h2', { class: 'h2', style: 'margin-top:40px' }, 'Cell H · lockups and app icon'),
      h('div', { class: 'lockups' },
        h('div', { class: 'lockup lt' }, h('div', { class: 'lk' }, markCell(52), 'Hive')),
        h('div', { class: 'lockup dk' }, h('div', { class: 'lk' }, markCell(52), 'Hive')),
        h('div', { class: 'appicons' }, h('div', { class: 'appicon a' }, markCell(56)), h('span', { class: 'faint', style: 'font-size:12px' }, 'App icon · favicon'))));
  }

  const root = document.getElementById('root');
  root.append(screen === 'signin' ? signIn() : screen === 'fuel' ? fuel() : screen === 'logo' ? logos() : home());
  document.fonts.ready.then(() => document.documentElement.classList.add('ready'));
})();
