import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PlanInfo } from '../src/bridge/protocol.js';
import { FakeBridge, pair } from './fake-bridge.js';
import { makeApp, setupOwner } from './helpers.js';

let t: Awaited<ReturnType<typeof makeApp>>;
const events = (r: { res: { body: string } }) => r.res.body.trim().split('\n').map((l) => JSON.parse(l));
const WORK: PlanInfo = { id: 'claude-1a2b3c4d', cli: 'claude', label: 'Work', installed: true, signedIn: 'yes', version: '2.1.0', detail: null, limits: [], limitsAt: null };
const HOME: PlanInfo = { ...WORK, id: 'claude-5e6f7a8b', label: 'Home' };

beforeEach(async () => { t = await makeApp(); });
afterEach(async () => { await t?.cleanup(); });

describe('plan account limits', () => {
  it('keeps the limits a Bridge reports and, when a picked account runs out, offers others without switching', async () => {
    const { c } = await setupOwner(t);
    const code = (await c.post('/api/bridges/pair-code')).json.code as string;
    const p = await pair(t.app, code);
    const resets = Date.now() + 3 * 3600_000;
    const b = await new FakeBridge(t.app, p).connect({ plans: [WORK, HOME] });
    b.handlers['plan.ask'] = (cmd) => {
      const { askId, accountId } = cmd.args as { askId: string; accountId: string };
      if (accountId === HOME.id) {
        setTimeout(() => { b.send({ t: 'event', event: { kind: 'text', sessionId: askId, text: 'Hello from Home.' } }); b.send({ t: 'event', event: { kind: 'stop', sessionId: askId, stopReason: 'end_turn' } }); }, 10);
        return {};
      }
      setTimeout(() => {
        // As the real Bridge does: the new limits first, then the program's error.
        b.send({ t: 'plans', plans: [{ ...WORK, limits: [{ label: '5-hour limit', usedPct: 100, resetsAt: resets, status: 'hit' }], limitsAt: Date.now() }, HOME] });
        b.send({ t: 'event', event: { kind: 'error', sessionId: askId, message: 'Claude AI usage limit reached' } });
      }, 10);
      return {};
    };
    const plans = (await c.get('/api/plans')).json;
    expect(JSON.stringify(plans)).toContain('Work');

    const chat = (await c.post('/api/chats')).json.chat;
    const ev = events(await c.post(`/api/chats/${chat.id}/send`, { text: 'hi', source: `plan:${p.bridgeId}:${WORK.id}` }));
    const limit = ev.find((e) => e.t === 'limit');
    expect(limit).toMatchObject({ source: 'Claude · Work', label: '5-hour limit', resetsAt: resets });
    // The same company's other account comes first; nothing was switched for you.
    expect(limit.switchTo[0]).toEqual({ id: `plan:${p.bridgeId}:${HOME.id}`, name: 'Claude · Home' });
    expect(ev.some((e) => e.t === 'done')).toBe(false);

    // One click: the same message, asked of the account you chose.
    const again = events(await c.post(`/api/chats/${chat.id}/send`, { text: '', retry: true, source: limit.switchTo[0].id }));
    expect(again.find((e) => e.t === 'done')?.message.text).toBe('Hello from Home.');

    // The card shows what is used and when it resets.
    const after = JSON.stringify((await c.get('/api/plans')).json);
    expect(after).toContain('5-hour limit');
    b.close();
  });
});
