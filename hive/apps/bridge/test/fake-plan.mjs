#!/usr/bin/env node
// A stand-in for the claude, codex and agy programs in tests. Never calls any AI.
// Which one it plays comes from the account folder variable it was started with.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const cli = process.env.CLAUDE_CONFIG_DIR ? 'claude' : process.env.CODEX_HOME ? 'codex' : 'antigravity';
const dir = process.env.CLAUDE_CONFIG_DIR ?? process.env.CODEX_HOME ?? process.env.HOME;
const marker = join(dir, '.fake-signed-in');
const args = process.argv.slice(2);
const out = (o) => process.stdout.write(`${typeof o === 'string' ? o : JSON.stringify(o)}\n`);
const stdin = () => new Promise((res) => { let s = ''; process.stdin.on('data', (d) => { s += d; }); process.stdin.on('end', () => res(s)); });
const signIn = () => { mkdirSync(dir, { recursive: true }); writeFileSync(marker, 'yes'); };

if (args[0] === '--version') { out(`${cli} 1.2.3`); process.exit(0); }

const isStatus = (cli === 'claude' && args.join(' ') === 'auth status') || (cli === 'codex' && args.join(' ') === 'login status') || (cli === 'antigravity' && args.join(' ') === 'login --status');
if (isStatus) {
  if (existsSync(marker)) { out(cli === 'claude' ? '{"loggedIn": true, "authMethod": "claude.ai"}' : 'Logged in using ChatGPT'); process.exit(0); }
  out(cli === 'claude' ? '{"loggedIn": false}' : 'Not logged in'); process.exit(1);
}

const isLogin = (cli === 'claude' && args.join(' ') === 'auth login') || (cli === 'codex' && args[0] === 'login') || (cli === 'antigravity' && args.join(' ') === 'login');
if (isLogin) {
  if (cli === 'codex') {
    out('\x1b[1mFollow these steps to sign in with ChatGPT using device code authorization:\x1b[0m');
    out('1. Open this link in your browser and sign in to your account');
    out('   https://auth.openai.com/codex/device');
    out('2. Enter this one-time code (expires in 15 minutes)');
    out('   ABCD-12345');
    setTimeout(() => { signIn(); out('Successfully logged in'); process.exit(0); }, 200);
  } else {
    out(`Browser didn't open? Use the url below to sign in:`);
    out(cli === 'claude' ? 'https://claude.ai/oauth/authorize?code=true&state=fake' : 'https://accounts.google.com/o/oauth2/auth?state=fake');
    process.stdout.write('Paste code here if prompted > \n');
    process.stdin.once('data', (d) => {
      if (String(d).trim() === 'GOOD-CODE') { signIn(); out('Login successful.'); process.exit(0); }
      out('OAuth error: Invalid code'); process.exit(1);
    });
  }
} else {
  // Asking: the prompt is on stdin (claude, codex) or the argument after -p (agy).
  const prompt = cli === 'antigravity' ? args[args.indexOf('-p') + 1] : await stdin();
  if (!existsSync(marker)) {
    if (cli === 'claude') out({ type: 'result', subtype: 'error', is_error: true, result: 'Not logged in · Please run /login' });
    else if (cli === 'codex') out({ type: 'error', message: 'Not signed in. Run codex login.' });
    else out({ type: 'error', message: 'Please sign in.' });
    process.exit(1);
  }
  // The demo (scripts/demo-seed.ts) sets a sample answer for its recordings; tests see the echo.
  const reply = process.env.HIVE_DEMO_PLAN_REPLY ?? `Fake ${cli} heard: ${String(prompt).trim().split('\n').at(-1)}`;
  // Limits, in each program's own shape (HIVE_FAKE_USED: fraction used; 1 or more means the limit is hit).
  const used = Number(process.env.HIVE_FAKE_USED ?? 0.42), resets = Math.floor(Date.now() / 1000) + 2 * 3600 + 14 * 60;
  if (cli === 'claude') out({ type: 'rate_limit_event', rate_limit_info: { status: used >= 1 ? 'rejected' : used >= 0.8 ? 'allowed_warning' : 'allowed', resetsAt: resets, rateLimitType: 'five_hour', utilization: used } });
  if (cli === 'codex') out({ type: 'token_count', rate_limits: { primary: { used_percent: used * 100, window_minutes: 300, resets_at: resets }, secondary: { used_percent: 18, window_minutes: 10080, resets_at: resets + 4 * 86400 } } });
  if (used >= 1) {
    if (cli === 'claude') out({ type: 'result', subtype: 'error', is_error: true, result: `Claude AI usage limit reached|${resets}` });
    else out({ type: 'error', message: 'You’ve hit your usage limit. Try again in 2 hours 14 minutes.' });
    process.exit(1);
  }
  if (cli === 'claude') {
    out({ type: 'system', subtype: 'init', session_id: 's1' });
    for (const w of reply.match(/\S+\s*/g)) out({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: w } } });
    out({ type: 'result', subtype: 'success', is_error: false, result: reply, session_id: 's1' });
  } else if (cli === 'codex') {
    out({ type: 'thread.started', thread_id: 't1' });
    out({ type: 'turn.started' });
    out({ type: 'item.completed', item: { id: 'i1', type: 'reasoning', text: 'thinking' } });
    out({ type: 'item.completed', item: { id: 'i2', type: 'agent_message', text: reply } });
    out({ type: 'turn.completed', usage: { input_tokens: 10, output_tokens: 5 } });
  } else {
    out({ type: 'text', text: reply });
    out({ type: 'result', result: reply });
  }
  process.exit(0);
}
