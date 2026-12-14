#!/usr/bin/env node
// A scripted ACP agent for tests (FINAL-PLAN §15): no AI, real protocol. Behaviour is chosen by the prompt text:
//   hello            → says hello
//   read <path>      → asks the client to read a file and echoes it
//   write <path> <t> → asks the client to write a file
//   run <cmd> <args> → runs a command in a client terminal and echoes the output
//   ask              → asks permission; says what it got
//   plan             → sends a plan
//   slow             → waits until cancelled
// Env: FAKE_AUTH=out (signed out), FAKE_AUTH=no-status (doesn't support auth/status).
import { Readable, Writable } from 'node:stream';
import * as acp from '@agentclientprotocol/sdk';

const auth = process.env.FAKE_AUTH ?? 'in';
const cancelled = new Set();
const say = (client, sessionId, text) => client.notify('session/update', { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } });

const app = acp.agent({ name: 'fake-agent' })
  .onRequest('initialize', () => ({
    protocolVersion: acp.PROTOCOL_VERSION,
    agentCapabilities: auth === 'no-status' ? {} : { auth: { status: {} } },
    authMethods: [{ id: 'login', name: 'Sign in', description: 'Run fake-agent login' }],
    agentInfo: { name: 'fake-agent', version: '9.9.9' },
  }))
  .onRequest('auth/status', () => ({ state: auth === 'out' ? 'unauthenticated' : 'authenticated', accounts: auth === 'out' ? [] : [{ label: 'Test account' }] }))
  .onRequest('session/new', () => {
    if (auth === 'out') throw acp.RequestError.authRequired();
    return { sessionId: `s_${Math.random().toString(36).slice(2, 10)}` };
  })
  .onNotification('session/cancel', ({ params }) => { cancelled.add(params.sessionId); })
  .onRequest('session/prompt', async ({ params, client }) => {
    const sid = params.sessionId;
    const text = params.prompt.filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim();
    const [verb, ...rest] = text.split(/\s+/);
    try {
      if (verb === 'hello') await say(client, sid, 'Hello from the fake agent.');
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

app.connect(acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
