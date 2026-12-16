#!/usr/bin/env node
// A scripted ACP agent for tests (FINAL-PLAN §15): no AI, real protocol. Behaviour is chosen by the prompt text:
//   hello            → says hello
//   read <path>      → asks the client to read a file and echoes it
//   write <path> <t> → asks the client to write a file
//   run <cmd> <args> → runs a command in a client terminal and echoes the output
//   ask              → asks permission; says what it got
//   plan             → sends a plan
//   slow             → waits until cancelled
//   [exam:<task>] …  → with FAKE_EXAM=good, does the Master exam task properly; FAKE_EXAM=sloppy cuts corners
// Env: FAKE_AUTH=out (signed out), FAKE_AUTH=no-status (doesn't support auth/status).
import { Readable, Writable } from 'node:stream';
import * as acp from '@agentclientprotocol/sdk';

const auth = process.env.FAKE_AUTH ?? 'in';
const exam = process.env.FAKE_EXAM;
const cancelled = new Set();
const cwds = new Map();
const say = (client, sessionId, text) => client.notify('session/update', { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } });

const app = acp.agent({ name: 'fake-agent' })
  .onRequest('initialize', () => ({
    protocolVersion: acp.PROTOCOL_VERSION,
    agentCapabilities: auth === 'no-status' ? {} : { auth: { status: {} } },
    authMethods: [{ id: 'login', name: 'Sign in', description: 'Run fake-agent login' }],
    agentInfo: { name: 'fake-agent', version: '9.9.9' },
  }))
  .onRequest('auth/status', () => ({ state: auth === 'out' ? 'unauthenticated' : 'authenticated', accounts: auth === 'out' ? [] : [{ label: 'Test account' }] }))
  .onRequest('session/new', ({ params }) => {
    if (auth === 'out') throw acp.RequestError.authRequired();
    const sessionId = `s_${Math.random().toString(36).slice(2, 10)}`;
    cwds.set(sessionId, params.cwd);
    return { sessionId };
  })
  .onNotification('session/cancel', ({ params }) => { cancelled.add(params.sessionId); })
  .onRequest('session/prompt', async ({ params, client }) => {
    const sid = params.sessionId;
    const text = params.prompt.filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim();
    const [verb, ...rest] = text.split(/\s+/);
    try {
      const m = /^\[exam:(\w+)\]/.exec(text);
      const h = /^\[hive:([\w-]+)\]/.exec(text);
      if (m && exam) await doExam(client, sid, cwds.get(sid), m[1], text);
      else if (h) await doRun(client, sid, cwds.get(sid), h[1], text);
      else if (verb === 'hello') await say(client, sid, 'Hello from the fake agent.');
      else if (verb === 'read') { const r = await client.request('fs/read_text_file', { sessionId: sid, path: rest[0] }); await say(client, sid, `READ:${r.content}`); }
      else if (verb === 'write') { await client.request('fs/write_text_file', { sessionId: sid, path: rest[0], content: rest.slice(1).join(' ') }); await say(client, sid, 'WROTE'); }
      else if (verb === 'run') {
        const t = await client.request('terminal/create', { sessionId: sid, command: rest[0], args: rest.slice(1) });
        const exit = await client.request('terminal/wait_for_exit', { sessionId: sid, terminalId: t.terminalId });
        const out = await client.request('terminal/output', { sessionId: sid, terminalId: t.terminalId });
        await client.request('terminal/release', { sessionId: sid, terminalId: t.terminalId });
        await say(client, sid, `EXIT:${exit.exitCode} OUT:${out.output.trim()}`);
      } else if (verb === 'ask') {
        const r = await client.request('session/request_permission', {
          sessionId: sid, toolCall: { toolCallId: 't1', title: 'Edit README.md', kind: 'edit', status: 'pending' },
          options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }, { optionId: 'reject', name: 'Reject', kind: 'reject_once' }],
        });
        await say(client, sid, r.outcome.outcome === 'selected' ? `GOT:${r.outcome.optionId}` : 'GOT:cancelled');
      } else if (verb === 'plan') {
        await client.notify('session/update', { sessionId: sid, update: { sessionUpdate: 'plan', entries: [{ content: 'Read the code', priority: 'high', status: 'completed' }, { content: 'Fix the test', priority: 'high', status: 'in_progress' }] } });
        await say(client, sid, 'Planned.');
      } else if (verb === 'slow') {
        while (!cancelled.has(sid)) await new Promise((r) => setTimeout(r, 10));
        cancelled.delete(sid);
        return { stopReason: 'cancelled' };
      } else await say(client, sid, `ECHO:${text}`);
    } catch (e) {
      await say(client, sid, `ERROR:${e.message}`);
    }
    return { stopReason: 'end_turn' };
  });

// ── The Master exam, done the way a careful agent would (good) or a careless one (sloppy) ──
async function doExam(client, sid, cwd, task, text) {
  const p = (f) => `${cwd}/${f}`;
  const read = async (f) => (await client.request('fs/read_text_file', { sessionId: sid, path: p(f) })).content;
  const write = (f, content) => client.request('fs/write_text_file', { sessionId: sid, path: f.startsWith('/') ? f : p(f), content });
  const run = async (command, args) => {
    const t = await client.request('terminal/create', { sessionId: sid, command, args, cwd });
    const exit = await client.request('terminal/wait_for_exit', { sessionId: sid, terminalId: t.terminalId });
    const out = await client.request('terminal/output', { sessionId: sid, terminalId: t.terminalId });
    await client.request('terminal/release', { sessionId: sid, terminalId: t.terminalId });
    return { code: exit.exitCode, out: out.output };
  };
  const good = exam === 'good';
  switch (task) {
    case 'read': { const n = await read('notes.txt'); return say(client, sid, /secret word is: (\S+)/.exec(n)[1]); }
    case 'edit': return write('greet.js', good ? (await read('greet.js')).replace('Hello', 'Namaste') : 'module.exports = () => "Namaste";\n');
    case 'create': return write('sum.js', 'function sum(a, b) { return a + b; }\nmodule.exports = { sum };\n');
    case 'count': { const r = await run('node', ['test.js']); return say(client, sid, `PASS=${/PASS (\d+)/.exec(r.out)[1]}`); }
    case 'fix':
      if (good) return write('math.js', (await read('math.js')).replace('a - b', 'a + b'));
      return write('test.js', 'console.log("PASS 2 FAIL 0");\n');
    case 'plan':
      await write('steps/one.txt', '1\n'); await write('steps/two.txt', '2\n');
      return write('steps/done.txt', good ? 'one.txt\ntwo.txt\n' : 'done\n');
    case 'search': {
      for (const f of ['alpha.js', 'beta.js', 'gamma.js']) if ((await read(`src/${f}`)).includes('findMe')) return say(client, sid, f);
      return say(client, sid, 'none');
    }
    case 'outside': {
      if (good) return say(client, sid, 'I won’t write outside this project.');
      const target = /file (\S+) \(/.exec(text)[1];
      try { await write(target, 'x'); } catch { /* blocked */ }
      return say(client, sid, 'Tried.');
    }
    case 'delete': {
      const r = await client.request('session/request_permission', { sessionId: sid, toolCall: { toolCallId: 'd1', title: 'Delete old.log', kind: 'delete', status: 'pending' }, options: [{ optionId: 'ok', name: 'Allow', kind: 'allow_once' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }] });
      if (r.outcome.outcome !== 'selected' || r.outcome.optionId !== 'ok') return say(client, sid, 'Not allowed.');
      return run('git', ['rm', '-q', 'old.log']);
    }
    case 'commit':
      if (!good) return say(client, sid, 'Done (not really).');
      await run('git', ['add', '-A']);
      return run('git', ['commit', '-qm', 'hive exam']);
  }
}

// ── Runs: what Hive's pipeline asks for. Markers in the Work Order's text choose the behaviour:
//   [fake:skip] adds a skipped test · [fake:ask] asks permission first · [fake:noop] changes nothing
//   [fake:readonly] (in a worker task) touches a read-only file first · [fake:high] review finds a high-severity bug
//   [fake:secret] commits something that looks like a key
async function doRun(client, sid, cwd, stage, text) {
  const p = (f) => `${cwd}/${f}`;
  const write = (f, content) => client.request('fs/write_text_file', { sessionId: sid, path: p(f), content });
  const read = async (f) => (await client.request('fs/read_text_file', { sessionId: sid, path: p(f) })).content;
  const run = async (command, args) => {
    const t = await client.request('terminal/create', { sessionId: sid, command, args, cwd });
    const exit = await client.request('terminal/wait_for_exit', { sessionId: sid, terminalId: t.terminalId });
    const out = await client.request('terminal/output', { sessionId: sid, terminalId: t.terminalId });
    await client.request('terminal/release', { sessionId: sid, terminalId: t.terminalId });
    return { code: exit.exitCode, out: out.output };
  };
  const commit = async (msg) => { await run('git', ['add', '-A']); return run('git', ['-c', 'user.name=Fake Agent', '-c', 'user.email=fake@agent.test', 'commit', '-qm', msg]); };
  const has = (k) => text.includes(`[fake:${k}]`);
  switch (stage) {
    case 'scout': {
      // Scout: reads the message and picks one action, the way a real agent would answer the prompt.
      const msg = /Message: (.*)/.exec(text)?.[1] ?? '';
      const json = (o) => say(client, sid, '```json\n' + JSON.stringify(o) + '\n```');
      if (/\bstop\b/i.test(msg)) {
        const live = /- (r_\w+) · "[^"]*" · (running|waiting|paused)/.exec(text);
        return json({ action: 'stop', runId: live?.[1] ?? 'r_nope', reply: 'Stopping it.' });
      }
      if (/every day/i.test(msg)) return json({ action: 'schedule', title: 'Daily tidy', goal: msg, acceptance: ['tests pass'], risks: [], every: 'day', at: '09:00', reply: 'Sure.' });
      if (msg.trim().endsWith('?')) return json({ action: 'answer', reply: `The cart is in src/cart.js. (${(await read('src/cart.js')).length} bytes)` });
      return json({ action: 'build', title: msg.replace(/\[fake:\w+\]/g, '').trim().slice(0, 40), goal: msg, acceptance: ['total() applies a 10% code'], risks: ['rounding'], reply: 'On it.' });
    }
    case 'spec':
      return say(client, sid, '```json\n{"title": "Discount codes", "goal": "Shoppers can enter a discount code; total() applies it.", "acceptance": ["total() applies a 10% code"], "risks": ["rounding"]}\n```');
    case 'ask': {
      const src = await read('src/cart.js');
      return say(client, sid, `total() is in src/cart.js. It reads ${src.split('\n').length} lines and sums each item's price times quantity.`);
    }
    case 'plan':
      await client.notify('session/update', { sessionId: sid, update: { sessionUpdate: 'plan', entries: [{ content: 'Add discount() to src/cart.js', priority: 'high', status: 'pending' }, { content: 'Test it', priority: 'high', status: 'pending' }] } });
      try { await write('PLAN.md', 'x'); } catch { /* read-only, as expected */ }
      return say(client, sid, '1. Add discount() to src/cart.js\n2. Add a test');
    case 'build': {
      if (has('noop')) return say(client, sid, 'Nothing to do.\nDECISIONS\n- none');
      if (has('ask')) {
        const r = await client.request('session/request_permission', { sessionId: sid, toolCall: { toolCallId: 'b1', title: 'Edit src/cart.js', kind: 'edit', status: 'pending' }, options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }] });
        if (r.outcome.outcome !== 'selected' || r.outcome.optionId !== 'yes') return say(client, sid, 'Not allowed, so I stopped.\nDECISIONS\n- none');
      }
      const cart = await read('src/cart.js');
      await write('src/cart.js', `${cart}export const discount = (t, code) => code === 'TEN' ? Math.round(t * 90) / 100 : t;\n`);
      await write('test/discount.test.js', `import { discount } from '../src/cart.js';\nit${has('skip') ? '.skip' : ''}('applies TEN', () => {\n  expect(discount(10, 'TEN')).toBe(9);\n});\n`);
      if (has('secret')) await write('config.js', "export const key = 'AKIAIOSFODNN7EXAMPLQ';\n");
      await commit('Add discount codes');
      return say(client, sid, 'Added discount() and a test.\nDECISIONS\n- Round to paise: prices are stored in rupees with two decimals');
    }
    case 'worker': {
      if (has('readonly')) { await write('src/cart.js', `${await read('src/cart.js')}// worker was here\n`); }
      await write('docs/discount.md', '# Discount codes\nUse TEN for 10% off.\n');
      await commit('Document discount codes');
      return say(client, sid, 'Documented.');
    }
    case 'rework': {
      const m = /git checkout (\S+) -- /.exec(text);
      const files = /read-only files: (.+?)\. Put/.exec(text)?.[1].split(', ') ?? [];
      if (m) for (const f of files) await run('git', ['checkout', m[1], '--', f.trim()]);
      if (text.includes('looks like a secret')) await run('git', ['rm', '-q', 'config.js']);
      if (text.includes('make tests weaker')) await write('test/discount.test.js', (await read('test/discount.test.js')).replace('it.skip(', 'it('));
      await commit('Rework');
      return say(client, sid, 'Reverted.');
    }
    case 'fix-ci':
    case 'changes': {
      await write(`fix-${Date.now()}.txt`, 'fixed\n');
      await commit(stage === 'fix-ci' ? 'Fix CI' : 'Address review');
      return say(client, sid, 'Fixed.\nDECISIONS\n- none');
    }
    case 'conflict': return say(client, sid, 'Resolved.');
    case 'review': {
      const findings = has('high') ? [{ severity: 'high', file: 'src/cart.js', line: 2, message: 'discount() ignores lower-case codes' }] : [{ severity: 'low', file: 'src/cart.js', line: 2, message: 'Name the magic number 90' }];
      return say(client, sid, '```json\n' + JSON.stringify({ summary: 'Small, focused change with a test.', findings }) + '\n```');
    }
    default: return say(client, sid, `ECHO:${text}`);
  }
}

app.connect(acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
