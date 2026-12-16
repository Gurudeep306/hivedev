// Starting points for the Builder. Plain files, no build step: the web ones open in the live preview as they are,
// and anything that needs a server runs on your computer (through Bridge) or in your free cloud box.
import type { BuildKind } from '../db/schema.js';

export type Template = { kind: BuildKind; name: string; blurb: string; files: Record<string, string> };

const SITE: Record<string, string> = {
  'index.html': String.raw`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Lumen Studio</title>
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <header class="top">
    <a class="brand" href="#">Lumen Studio</a>
    <nav><a href="#work">Work</a><a href="#pricing">Pricing</a><a class="cta" href="#contact">Get in touch</a></nav>
  </header>
  <main>
    <section class="hero">
      <p class="eyebrow">Design and build</p>
      <h1>Websites that feel calm and load fast.</h1>
      <p class="lede">We plan, design and ship small sites for shops, studios and clinics. Two weeks, one fixed price.</p>
      <div class="row"><a class="cta big" href="#contact">Start a project</a><a class="ghost" href="#work">See our work</a></div>
    </section>
    <section id="work" class="grid">
      <article><h3>Plan</h3><p>One call to agree what the site must do, and for whom.</p></article>
      <article><h3>Design</h3><p>Two directions to pick from, then one round of changes.</p></article>
      <article><h3>Ship</h3><p>Hosted on a free plan, with your own domain and analytics.</p></article>
    </section>
    <section id="pricing" class="price">
      <h2>One price</h2>
      <p class="amount">₹24,000</p>
      <p class="faint">Up to five pages. Changes in the first month are free.</p>
    </section>
    <section id="contact" class="contact">
      <h2>Tell us about it</h2>
      <form id="contact-form">
        <label>Your name <input name="name" required></label>
        <label>Email <input name="email" type="email" required></label>
        <label>What do you need? <textarea name="msg" rows="3"></textarea></label>
        <button type="submit">Send</button>
        <p id="thanks" class="thanks" hidden>Thanks. We’ll write back within a day.</p>
      </form>
    </section>
  </main>
  <footer>© Lumen Studio</footer>
  <script src="script.js"></script>
</body>
</html>
`,
  'styles.css': String.raw`:root { --bg: #0f0f10; --fg: #f2efe9; --mute: #a19d96; --line: #2a2928; --accent: #e8a33d; font-family: system-ui, sans-serif; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); line-height: 1.55; }
a { color: inherit; text-decoration: none; }
.top { display: flex; justify-content: space-between; align-items: center; padding: 20px 6vw; border-bottom: 1px solid var(--line); }
.brand { font-weight: 700; letter-spacing: -0.01em; }
nav { display: flex; gap: 22px; align-items: center; color: var(--mute); }
.cta { background: var(--accent); color: #1b1305; padding: 8px 14px; border-radius: 8px; font-weight: 600; }
.cta.big { padding: 12px 20px; }
.ghost { padding: 12px 20px; border: 1px solid var(--line); border-radius: 8px; }
.hero { padding: 12vh 6vw 8vh; max-width: 860px; }
.eyebrow { color: var(--accent); text-transform: uppercase; font-size: 12px; letter-spacing: 0.12em; }
h1 { font-size: clamp(34px, 6vw, 58px); line-height: 1.05; letter-spacing: -0.02em; margin: 8px 0 16px; }
.lede { color: var(--mute); font-size: 18px; max-width: 560px; }
.row { display: flex; gap: 12px; margin-top: 28px; flex-wrap: wrap; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; padding: 0 6vw 8vh; }
.grid article { border: 1px solid var(--line); border-radius: 12px; padding: 20px; }
.grid p, .faint { color: var(--mute); }
.price { padding: 6vh 6vw; border-top: 1px solid var(--line); }
.amount { font-size: 44px; font-weight: 700; margin: 0; }
.contact { padding: 6vh 6vw 10vh; max-width: 560px; }
form { display: grid; gap: 14px; }
label { display: grid; gap: 6px; color: var(--mute); font-size: 14px; }
input, textarea { background: #171716; border: 1px solid var(--line); border-radius: 8px; color: var(--fg); padding: 10px 12px; font: inherit; }
button { justify-self: start; background: var(--accent); color: #1b1305; border: 0; padding: 10px 18px; border-radius: 8px; font: inherit; font-weight: 600; cursor: pointer; }
.thanks { color: var(--accent); }
footer { padding: 24px 6vw; color: var(--mute); border-top: 1px solid var(--line); font-size: 14px; }
@media (max-width: 600px) { nav a:not(.cta) { display: none; } }
`,
  'script.js': String.raw`// The contact form: shows a thank-you note. Hook it to a form service or your own server to really send it.
document.getElementById('contact-form').addEventListener('submit', (e) => {
  e.preventDefault();
  document.getElementById('thanks').hidden = false;
  e.target.reset();
});
`,
  'README.md': String.raw`# Lumen Studio

A one-page site: hero, three steps, a price and a contact form.

- Open index.html in a browser, or host the folder on any free static host.
- Change the words in index.html and the colours at the top of styles.css.
`,
};

const APP: Record<string, string> = {
  'index.html': String.raw`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Notes</title>
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <main class="shell">
    <section id="signin" class="card">
      <h1>Notes</h1>
      <p class="faint">Sign in to keep your notes.</p>
      <form id="signin-form">
        <label>Email <input name="email" type="email" required autocomplete="username"></label>
        <label>Password <input name="password" type="password" minlength="8" required autocomplete="current-password"></label>
        <div class="row"><button type="submit">Sign in</button><button type="button" id="signup" class="ghost">Make an account</button></div>
        <p id="signin-error" class="error" hidden></p>
      </form>
      <p id="mode" class="faint small"></p>
    </section>
    <section id="notes" class="card" hidden>
      <div class="head"><h1>Your notes</h1><button id="signout" class="ghost">Sign out</button></div>
      <form id="add-form" class="row"><input name="text" placeholder="Write a note" required><button type="submit">Add</button></form>
      <ul id="list"></ul>
    </section>
  </main>
  <script src="store.js"></script>
  <script src="app.js"></script>
</body>
</html>
`,
  'styles.css': String.raw`:root { --bg: #101012; --card: #17171a; --fg: #f1eee8; --mute: #9d9992; --line: #2b2a29; --accent: #e8a33d; font-family: system-ui, sans-serif; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); }
.shell { max-width: 520px; margin: 10vh auto; padding: 0 20px; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 28px; }
h1 { margin: 0 0 6px; font-size: 26px; letter-spacing: -0.01em; }
.faint { color: var(--mute); }
.small { font-size: 13px; margin-top: 18px; }
form { display: grid; gap: 14px; margin-top: 18px; }
label { display: grid; gap: 6px; font-size: 14px; color: var(--mute); }
input { background: #111113; border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; color: var(--fg); font: inherit; flex: 1; }
.row { display: flex; gap: 10px; }
button { background: var(--accent); color: #1b1305; border: 0; padding: 10px 16px; border-radius: 8px; font: inherit; font-weight: 600; cursor: pointer; }
button.ghost { background: transparent; color: var(--fg); border: 1px solid var(--line); }
.head { display: flex; justify-content: space-between; align-items: center; }
ul { list-style: none; padding: 0; margin: 18px 0 0; display: grid; gap: 8px; }
li { display: flex; justify-content: space-between; gap: 10px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; }
li button { padding: 4px 10px; font-size: 13px; }
.error { color: #f08c7a; margin: 0; }
`,
  'store.js': String.raw`// The data layer. With server.js running it uses the server's database; in the preview it keeps
// everything in memory, so you can try the app before it has a server.
const Store = (() => {
  const mem = { users: {}, notes: {}, me: null };
  let server = null;

  async function hash(text) {
    const data = new TextEncoder().encode(text);
    const buf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  async function api(path, body) {
    const res = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || 'Something went wrong.');
    return data;
  }
  async function detect() {
    if (server !== null) return server;
    try { await api('/api/health'); server = true; } catch { server = false; }
    return server;
  }
  return {
    async mode() { return (await detect()) ? 'server' : 'memory'; },
    async signUp(email, password) {
      if (await detect()) return api('/api/signup', { email, password });
      if (mem.users[email]) throw new Error('That email already has an account.');
      mem.users[email] = await hash(password);
      mem.notes[email] = [];
      mem.me = email;
    },
    async signIn(email, password) {
      if (await detect()) return api('/api/signin', { email, password });
      if (mem.users[email] !== (await hash(password))) throw new Error('Wrong email or password.');
      mem.me = email;
    },
    async signOut() { if (await detect()) return api('/api/signout', {}); mem.me = null; },
    async notes() { if (await detect()) return (await api('/api/notes')).notes; return mem.me ? mem.notes[mem.me] : []; },
    async add(text) {
      if (await detect()) return api('/api/notes', { text });
      mem.notes[mem.me].unshift({ id: Date.now(), text });
    },
    async remove(id) {
      if (await detect()) return api('/api/notes/delete', { id });
      mem.notes[mem.me] = mem.notes[mem.me].filter((n) => n.id !== id);
    },
  };
})();
if (typeof module !== 'undefined') module.exports = { Store };
`,
  'store.test.js': String.raw`// Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
globalThis.fetch = async () => { throw new Error('offline'); };
const { Store } = require('./store.js');

test('signs up, adds and removes a note in memory', async () => {
  await Store.signUp('a@example.com', 'password-123');
  await Store.add('Buy milk');
  const [note] = await Store.notes();
  assert.equal(note.text, 'Buy milk');
  await Store.remove(note.id);
  assert.deepEqual(await Store.notes(), []);
});

test('refuses a wrong password', async () => {
  await Store.signOut();
  await assert.rejects(Store.signIn('a@example.com', 'nope-nope-nope'), /Wrong email or password/);
});
`,
  'app.js': String.raw`const $ = (id) => document.getElementById(id);

async function show() {
  const list = await Store.notes().catch(() => null);
  $('signin').hidden = !!list;
  $('notes').hidden = !list;
  if (!list) return;
  $('list').replaceChildren(...list.map((n) => {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = n.text;
    const del = document.createElement('button');
    del.className = 'ghost';
    del.textContent = 'Delete';
    del.onclick = async () => { await Store.remove(n.id); show(); };
    li.append(span, del);
    return li;
  }));
}

async function enter(how) {
  const f = $('signin-form');
  $('signin-error').hidden = true;
  try {
    await Store[how](f.email.value.trim(), f.password.value);
    show();
  } catch (err) {
    $('signin-error').textContent = err.message;
    $('signin-error').hidden = false;
  }
}

$('signin-form').addEventListener('submit', (e) => { e.preventDefault(); enter('signIn'); });
$('signup').addEventListener('click', () => { if ($('signin-form').reportValidity()) enter('signUp'); });
$('signout').addEventListener('click', async () => { await Store.signOut(); show(); });
$('add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  await Store.add(e.target.text.value.trim());
  e.target.reset();
  show();
});
Store.mode().then((m) => {
  $('mode').textContent = m === 'server' ? 'Saved on your server.' : 'Preview: notes live in memory until you run server.js.';
});
show();
`,
  'server.js': String.raw`// A small server with sign-in and a JSON database. No packages needed: node server.js
// Run it on your computer (through Hive Bridge) or in your free cloud box, then open http://localhost:3000
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DB = path.join(__dirname, 'data.json');
const db = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB, 'utf8')) : { users: {}, notes: {} };
const sessions = new Map();
const save = () => fs.writeFileSync(DB, JSON.stringify(db, null, 2));
const hash = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');

function send(res, code, body, headers = {}) {
  res.writeHead(code, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}
function who(req) {
  const m = /sid=([a-f0-9]+)/.exec(req.headers.cookie || '');
  return m ? sessions.get(m[1]) : undefined;
}
function startSession(res, email) {
  const sid = crypto.randomBytes(24).toString('hex');
  sessions.set(sid, email);
  send(res, 200, { ok: true }, { 'Set-Cookie': 'sid=' + sid + '; HttpOnly; SameSite=Lax; Path=/' });
}
async function body(req) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
}

http.createServer(async (req, res) => {
  try {
    if (req.url === '/api/health') return send(res, 200, { ok: true });
    if (req.method === 'POST' && req.url === '/api/signup') {
      const { email, password } = await body(req);
      if (!email || !password || password.length < 8) return send(res, 400, { message: 'Use an email and a password of 8 or more.' });
      if (db.users[email]) return send(res, 409, { message: 'That email already has an account.' });
      const salt = crypto.randomBytes(16).toString('hex');
      db.users[email] = { salt, hash: hash(password, salt) };
      db.notes[email] = [];
      save();
      return startSession(res, email);
    }
    if (req.method === 'POST' && req.url === '/api/signin') {
      const { email, password } = await body(req);
      const u = db.users[email];
      if (!u || hash(password || '', u.salt) !== u.hash) return send(res, 401, { message: 'Wrong email or password.' });
      return startSession(res, email);
    }
    const me = who(req);
    if (req.url.startsWith('/api/')) {
      if (!me) return send(res, 401, { message: 'Sign in first.' });
      if (req.url === '/api/signout') { sessions.forEach((v, k) => v === me && sessions.delete(k)); return send(res, 200, { ok: true }); }
      if (req.method === 'GET' && req.url === '/api/notes') return send(res, 200, { notes: db.notes[me] });
      if (req.method === 'POST' && req.url === '/api/notes') { const { text } = await body(req); db.notes[me].unshift({ id: Date.now(), text: String(text).slice(0, 500) }); save(); return send(res, 200, { ok: true }); }
      if (req.method === 'POST' && req.url === '/api/notes/delete') { const { id } = await body(req); db.notes[me] = db.notes[me].filter((n) => n.id !== id); save(); return send(res, 200, { ok: true }); }
      return send(res, 404, { message: 'Not found.' });
    }
    const file = path.join(__dirname, req.url === '/' ? 'index.html' : path.normalize(req.url).replace(/^([.][.][/\\])+/, ''));
    if (!file.startsWith(__dirname) || !fs.existsSync(file) || file.endsWith('data.json')) { res.writeHead(404); return res.end('Not found'); }
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'text/plain' });
    fs.createReadStream(file).pipe(res);
  } catch (err) {
    send(res, 500, { message: 'Server error.' });
  }
}).listen(3000, () => console.log('Notes on http://localhost:3000'));
`,
  'README.md': String.raw`# Notes

A web app with sign-in and a database.

- **In Hive's preview** it runs without a server: notes live in memory.
- **For real:** run node server.js on your computer (through Hive Bridge) or in your free cloud box.
  Passwords are hashed with scrypt; data is kept in data.json.
- Tests: node --test
`,
};

const PWA: Record<string, string> = {
  'index.html': String.raw`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#111113">
  <title>Water</title>
  <link rel="manifest" href="manifest.webmanifest">
  <link rel="icon" href="icon.svg">
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <main>
    <p class="eyebrow">Today</p>
    <h1><span id="count">0</span> of 8 glasses</h1>
    <div class="ring" id="ring" role="img" aria-label="Progress"></div>
    <div class="row"><button id="add">Add a glass</button><button id="reset" class="ghost">Start over</button></div>
    <p class="faint" id="install-note">Add it to your home screen: it works offline.</p>
  </main>
  <script src="app.js"></script>
</body>
</html>
`,
  'styles.css': String.raw`:root { --bg: #111113; --fg: #f1eee8; --mute: #9d9992; --line: #2b2a29; --accent: #e8a33d; font-family: system-ui, sans-serif; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: var(--bg); color: var(--fg); text-align: center; }
.eyebrow { color: var(--accent); text-transform: uppercase; letter-spacing: 0.12em; font-size: 12px; }
h1 { font-size: 32px; margin: 6px 0 24px; }
.ring { width: 180px; height: 180px; margin: 0 auto 28px; border-radius: 50%; background: conic-gradient(var(--accent) var(--p, 0%), #222 0); mask: radial-gradient(circle, transparent 62%, #000 63%); }
.row { display: flex; gap: 10px; justify-content: center; }
button { background: var(--accent); color: #1b1305; border: 0; padding: 12px 18px; border-radius: 10px; font: inherit; font-weight: 600; cursor: pointer; }
button.ghost { background: transparent; color: var(--fg); border: 1px solid var(--line); }
.faint { color: var(--mute); font-size: 14px; margin-top: 24px; }
`,
  'app.js': String.raw`const KEY = 'water-' + new Date().toISOString().slice(0, 10);
let count = Number(localStorage.getItem(KEY) || 0);

function draw() {
  document.getElementById('count').textContent = count;
  document.getElementById('ring').style.setProperty('--p', Math.min(100, (count / 8) * 100) + '%');
  localStorage.setItem(KEY, String(count));
}
document.getElementById('add').onclick = () => { count++; draw(); };
document.getElementById('reset').onclick = () => { count = 0; draw(); };
draw();

// Works offline once installed. The preview can't install it, so this quietly does nothing there.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
`,
  'sw.js': String.raw`const CACHE = 'water-v1';
const FILES = ['./', 'index.html', 'styles.css', 'app.js', 'icon.svg', 'manifest.webmanifest'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))));
self.addEventListener('fetch', (e) => e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request))));
`,
  'manifest.webmanifest': String.raw`{
  "name": "Water",
  "short_name": "Water",
  "start_url": ".",
  "display": "standalone",
  "background_color": "#111113",
  "theme_color": "#111113",
  "icons": [{ "src": "icon.svg", "sizes": "any", "type": "image/svg+xml" }]
}
`,
  'icon.svg': String.raw`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#111113"/><path d="M32 12c8 11 14 18 14 26a14 14 0 0 1-28 0c0-8 6-15 14-26z" fill="#e8a33d"/></svg>
`,
  'README.md': String.raw`# Water

A small installable app (PWA) that counts glasses of water and works offline.

- Host the folder on any free static host with https, open it on your phone and add it to the home screen.
- sw.js keeps the files for offline use; manifest.webmanifest names the app and its icon.
`,
};

const PYTHON: Record<string, string> = {
  'main.py': String.raw`"""Reads sales.csv and prints a short report. Run: python main.py"""
from analysis import load, summary, by_month


def main() -> None:
    rows = load("sales.csv")
    s = summary(rows)
    print(f"Orders: {s['orders']}")
    print(f"Revenue: ₹{s['revenue']:,.0f}")
    print(f"Average order: ₹{s['average']:,.0f}")
    print("\nBy month:")
    for month, total in by_month(rows).items():
        bar = "█" * round(total / 2000)
        print(f"  {month}  ₹{total:>8,.0f}  {bar}")


if __name__ == "__main__":
    main()
`,
  'analysis.py': String.raw`import csv
from collections import OrderedDict
from statistics import mean


def load(path: str) -> list[dict]:
    with open(path, newline="", encoding="utf-8") as f:
        return [{"date": r["date"], "item": r["item"], "amount": float(r["amount"])} for r in csv.DictReader(f)]


def summary(rows: list[dict]) -> dict:
    amounts = [r["amount"] for r in rows]
    return {"orders": len(rows), "revenue": sum(amounts), "average": mean(amounts) if amounts else 0}


def by_month(rows: list[dict]) -> "OrderedDict[str, float]":
    out: "OrderedDict[str, float]" = OrderedDict()
    for r in sorted(rows, key=lambda r: r["date"]):
        key = r["date"][:7]
        out[key] = out.get(key, 0) + r["amount"]
    return out
`,
  'test_analysis.py': String.raw`"""Run with: python -m pytest"""
from analysis import by_month, summary

ROWS = [
    {"date": "2026-01-03", "item": "Cake", "amount": 900.0},
    {"date": "2026-01-20", "item": "Bread", "amount": 100.0},
    {"date": "2026-02-02", "item": "Cake", "amount": 1100.0},
]


def test_summary():
    assert summary(ROWS) == {"orders": 3, "revenue": 2100.0, "average": 700.0}


def test_by_month():
    assert dict(by_month(ROWS)) == {"2026-01": 1000.0, "2026-02": 1100.0}
`,
  'sales.csv': String.raw`date,item,amount
2026-01-04,Cake,1800
2026-01-09,Bread,240
2026-01-17,Cookies,620
2026-02-02,Cake,2100
2026-02-14,Cake,5400
2026-02-20,Bread,300
2026-03-03,Cookies,980
2026-03-11,Cake,2600
2026-03-28,Bread,420
`,
  'README.md': String.raw`# Sales report

A Python script that reads sales.csv and prints totals and a month-by-month chart.

- Needs Python 3.10 or newer, no packages.
- Run it on your computer (through Hive Bridge) or in your free cloud box: python main.py
- Tests: python -m pytest
`,
};

const BLANK: Record<string, string> = {
  'index.html': String.raw`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>New project</title>
  <style>body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: system-ui, sans-serif; background: #111113; color: #9d9992; }</style>
</head>
<body>
  <p>Describe what you want in the chat, and it appears here.</p>
</body>
</html>
`,
};

export const TEMPLATES: Template[] = [
  { kind: 'site', name: 'Website or landing page', blurb: 'One page with a hero, sections, prices and a contact form.', files: SITE },
  { kind: 'app', name: 'Web app with sign-in and a database', blurb: 'Accounts, a small database and a server you run on your computer or cloud box.', files: APP },
  { kind: 'pwa', name: 'Installable app (PWA)', blurb: 'Works offline and can be added to a phone’s home screen.', files: PWA },
  { kind: 'python', name: 'Python script or data analysis', blurb: 'Reads a CSV and prints a report, with tests.', files: PYTHON },
];
export const BLANK_FILES = BLANK;
export const template = (kind: string) => TEMPLATES.find((t) => t.kind === kind);
