#!/usr/bin/env node
// Records the guide steps that happen on other companies' sites (GitHub, Claude, Groq, …) as real video, on YOUR
// computer, with your own accounts. Run it from the hive/ folder:
//
//   node apps/web/scripts/record-outside.mjs                 every outside step, dark theme
//   node apps/web/scripts/record-outside.mjs --list          show the steps and which are recorded already
//   node apps/web/scripts/record-outside.mjs --only=gh-authorize,key-groq --theme=light
//
// A Chrome window opens at the step's page. Get to where the step starts, press Enter in this terminal, do the step
// with your mouse, press Enter again. Before anything is recorded the page hides what is yours: the names and emails
// you type at the start (kept in memory only, never saved), avatars, email and password boxes, and anything that
// looks like a key or secret. Check each clip before you commit it; you can redo it on the spot.
//
// Sign-ins stay in a browser profile in your home folder (~/.hive-guide-profile) so you sign in once; delete that
// folder when you're done. Output: apps/web/public/guides/<step>-<theme>.mp4 and index.json. A step with no light
// recording shows the dark one, so one theme is enough.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { OUT, listClips, pointerScript, record } from './guide-rec.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

// Keep in step with src/guides/guides.ts (every step there with `outside`).
const KEYS = {
  groq: 'https://console.groq.com/keys', gemini: 'https://aistudio.google.com/apikey', cerebras: 'https://cloud.cerebras.ai',
  nvidia: 'https://build.nvidia.com', openrouter: 'https://openrouter.ai/settings/keys', tavily: 'https://app.tavily.com',
  brave: 'https://api-dashboard.search.brave.com', openai: 'https://platform.openai.com/api-keys',
  anthropic: 'https://console.anthropic.com/settings/keys', xai: 'https://console.x.ai',
};
const STEPS = [
  { id: 'gh-authorize', url: 'HIVE/keyring', how: 'In your Hive, Cloud box → “Connect GitHub”. Start recording on GitHub’s “Authorize” page, click Authorize, stop when you are back in Hive.' },
  { id: 'claude-signin', url: 'https://claude.ai/login', how: 'Sign in (your email box is blurred), and stop on the page that shows the code. Don’t record the code itself if you can avoid it: it is blurred if it looks like one, but check.' },
  { id: 'gh-oauth-new', url: 'https://github.com/settings/profile', how: 'From your GitHub settings: Developer settings → OAuth Apps → New OAuth App. Stop on the empty form.' },
  { id: 'gh-oauth-register', url: 'https://github.com/settings/applications/new', how: 'Fill in the name, homepage URL and callback URL from your Hive’s Control page, click “Register application”.' },
  { id: 'gh-oauth-secret', url: 'https://github.com/settings/developers', how: 'Open the app, click “Generate a new client secret”, then point at the Copy buttons. The secret is blurred.' },
  { id: 'gh-app-create', url: 'HIVE/control', how: 'In your Hive, Control → GitHub App → “Create on GitHub”. Record GitHub’s page and the click on “Create GitHub App”.' },
  { id: 'gh-app-install', url: 'https://github.com/settings/apps', how: 'Open your Hive app → Install App → Only select repositories → tick them → Install.' },
  ...Object.entries(KEYS).map(([id, url]) => ({ id: `key-${id}`, url, how: 'Sign in, create a key named “Hive” and point at Copy. The key is blurred; check that it is before you keep the clip.' })),
];

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const recorded = (id, t) => existsSync(join(OUT, `${id}-${t}.mp4`));
if ('list' in args) {
  for (const s of STEPS) console.log(`${recorded(s.id, 'dark') ? '✓' : '·'} ${s.id.padEnd(18)} ${s.how}`);
  process.exit(0);
}
const only = args.only?.split(',');
const themes = args.theme === 'both' ? ['dark', 'light'] : [args.theme ?? 'dark'];
const todo = STEPS.filter((s) => !only || only.includes(s.id));
if (!todo.length) { console.error(`No such step. Steps: ${STEPS.map((s) => s.id).join(', ')}`); process.exit(1); }

const rl = createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => rl.question(q);
console.log('\nWhat should never appear in the clips? Type your GitHub login, name and emails, separated by commas.');
console.log('(Kept in memory for this run only, never written anywhere.)');
const hide = (await ask('> ')).split(',').map((s) => s.trim()).filter((s) => s.length >= 2);
let hive = args.hive;
if (todo.some((s) => s.url.startsWith('HIVE/'))) hive ??= (await ask('Your Hive’s address (e.g. https://hive.example.com): ')).trim().replace(/\/$/, '');

/** Runs in every page before it loads: swaps your details for neutral text and blurs what could identify you. */
function privacy(words) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const mine = words.length ? new RegExp(words.map(esc).join('|'), 'gi') : null;
  // Keys and secrets: known prefixes, long hex (GitHub client secrets), JWT-ish strings, codes in boxes.
  const secret = /\b(?:gsk_|AIza|csk-|nvapi-|sk-|tvly-|BSA|xai-|ghp_|gho_|ghs_|github_pat_|tgp_v1_)[\w-]{6,}|\b[0-9a-f]{32,}\b|\b[\w-]{20,}\.[\w-]{20,}\.[\w-]{10,}\b/g;
  const clean = (t) => { let r = t.replace(secret, (m) => `${m.slice(0, 4)}••••••••`); if (mine) r = r.replace(mine, 'you'); return r; };
  const walk = (root) => {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) { const c = clean(n.nodeValue); if (c !== n.nodeValue) n.nodeValue = c; }
  };
  const fields = (root) => {
    for (const el of root.querySelectorAll?.('input, textarea') ?? []) {
      const v = el.value ?? '';
      const risky = /email|password/.test(el.type) || /email|user|login|secret|token|key/i.test(`${el.name} ${el.autocomplete} ${el.id}`);
      el.style.filter = risky || (v && (secret.test(v) || (mine && mine.test(v)))) ? 'blur(6px)' : '';
      secret.lastIndex = 0; if (mine) mine.lastIndex = 0;
    }
  };
  const css = 'img[src*="avatars"],img[alt^="@"],img.avatar,.avatar,[class*="Avatar"] img,[data-testid*="avatar" i],img[src*="googleusercontent"],img[src*="gravatar"]{filter:blur(10px)!important}';
  const start = () => {
    const st = document.createElement('style'); st.textContent = css; document.documentElement.appendChild(st);
    walk(document.documentElement); fields(document);
    new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.type === 'characterData') { const c = clean(m.target.nodeValue); if (c !== m.target.nodeValue) m.target.nodeValue = c; }
        for (const n of m.addedNodes) { if (n.nodeType === 3) { const c = clean(n.nodeValue); if (c !== n.nodeValue) n.nodeValue = c; } else if (n.nodeType === 1) { walk(n); fields(n); } }
      }
    }).observe(document.documentElement, { subtree: true, childList: true, characterData: true });
    addEventListener('input', (e) => fields(e.target.parentNode ?? document), true);
    addEventListener('change', (e) => fields(e.target.parentNode ?? document), true);
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start); else start();
}

const profile = join(homedir(), '.hive-guide-profile');
let ctx = null;
try {
  for (const theme of themes) {
    ctx = await chromium.launchPersistentContext(profile, { headless: false, viewport: { width: 1200, height: 750 }, deviceScaleFactor: 2, colorScheme: theme });
    await ctx.addInitScript(privacy, hide);
    await ctx.addInitScript(pointerScript);
    for (const s of todo) {
      for (;;) {
        const page = ctx.pages()[0] ?? await ctx.newPage();
        await page.goto(s.url.replace('HIVE', hive ?? '')).catch(() => undefined);
        console.log(`\n── ${s.id} (${theme}) ──\n${s.how}`);
        const go = (await ask('Get to where the step starts, then press Enter to record (s = skip): ')).trim();
        if (go === 's') break;
        const live = ctx.pages().at(-1);
        const rec = await record(live);
        await ask('Recording… do the step, then press Enter to stop. ');
        const out = await rec.stop(`${s.id}-${theme}`);
        console.log(`Saved ${out}`);
        try { execFileSync(process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open', [out], { stdio: 'ignore' }); } catch { /* no viewer: check it by hand */ }
        const keep = (await ask('Watch it. Anything of yours visible? Keep it? (Enter = keep, r = redo) ')).trim();
        if (keep !== 'r') break;
      }
    }
    await ctx.close(); ctx = null;
  }
} finally {
  await ctx?.close();
  rl.close();
  console.log(`\n${listClips().length} clips in ${OUT}. Check each one again before you commit it.`);
}
