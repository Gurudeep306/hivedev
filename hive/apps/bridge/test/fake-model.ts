// A fake OpenAI-compatible model that speaks Hive's tool protocol, step by step, like a careful coding model would.
// No real AI: each reply is scripted from the [hive:stage] tag and the tool results so far.
type Msg = { role: string; content: string };
export type ModelCall = { model: string; messages: Msg[]; auth: string | null };

export function fakeModel(host: string, key: string) {
  const calls: ModelCall[] = [];
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const say = (model: string, content: string) => json(200, { model, choices: [{ message: { content } }], usage: { prompt_tokens: 100, completion_tokens: 20 } });
  const act = (o: Record<string, unknown>) => JSON.stringify(o);

  function next(messages: Msg[]): string {
    const ask = messages.find((m) => m.role === 'user')!.content;
    const stage = /^\[hive:([\w-]+)\]/.exec(ask)?.[1] ?? '';
    const tools = messages.some((m) => m.role === 'system');
    const done = messages.filter((m) => m.role === 'assistant').length;
    const result = (what: string) => [...messages].reverse().find((m) => m.role === 'user' && m.content.startsWith(`Result of ${what}:`))?.content.split('\n').slice(1).join('\n') ?? '';
    if (stage === 'review' && !tools) {
      return '```json\n' + JSON.stringify({ summary: `Read the diff only (${ask.includes('src/cart.js') ? 'cart.js changed' : 'no cart change'}).`, findings: [{ severity: 'low', file: 'src/cart.js', line: 2, message: 'Name the magic number 90' }] }) + '\n```';
    }
    const steps: (() => string)[] = stage === 'plan' ? [
      () => act({ tool: 'list', path: '.' }),
      () => act({ tool: 'read', path: 'src/cart.js' }),
      () => act({ tool: 'write', path: 'PLAN.md', content: 'x' }), // read-only: the Bridge refuses
      () => act({ tool: 'done', text: '1. Add discount() to src/cart.js\n2. Add a test' }),
    ] : stage === 'build' ? [
      () => act({ tool: 'read', path: 'src/cart.js' }),
      () => act({ tool: 'write', path: 'src/cart.js', content: `${result('read src/cart.js')}export const discount = (t, code) => code === 'TEN' ? Math.round(t * 90) / 100 : t;\n` }),
      () => act({ tool: 'write', path: 'test/discount.test.js', content: "import { discount } from '../src/cart.js';\nit('applies TEN', () => {\n  expect(discount(10, 'TEN')).toBe(9);\n});\n" }),
      () => act({ tool: 'run', command: 'bash', args: ['-c', 'echo hi'] }), // not allowed: the Bridge refuses
      () => act({ tool: 'write', path: '../outside.txt', content: 'x' }), // outside the worktree: refused
      () => act({ tool: 'run', command: 'git', args: ['add', '-A'] }),
      () => act({ tool: 'run', command: 'git', args: ['-c', 'user.name=Kimi', '-c', 'user.email=kimi@model.test', 'commit', '-qm', 'Add discount codes'] }),
      () => 'Sure! Here is what I did.', // not JSON: Hive asks again
      () => act({ tool: 'done', text: 'Added discount() and a test.\nDECISIONS\n- Round to paise: prices have two decimals' }),
    ] : [
      () => act({ tool: 'write', path: `fix-${Date.now()}.txt`, content: 'fixed\n' }),
      () => act({ tool: 'run', command: 'git', args: ['add', '-A'] }),
      () => act({ tool: 'run', command: 'git', args: ['-c', 'user.name=Kimi', '-c', 'user.email=kimi@model.test', 'commit', '-qm', 'Fix'] }),
      () => act({ tool: 'done', text: 'Fixed.\nDECISIONS\n- none' }),
    ];
    // After a "not JSON" reply, Hive's reminder doesn't count as a new step.
    const reminders = messages.filter((m) => m.role === 'user' && m.content.startsWith('Reply with exactly one JSON object')).length;
    return (steps[done - reminders] ?? steps.at(-1)!)();
  }

  const fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.startsWith(`https://${host}/`)) return null;
    const authz = new Headers(init.headers).get('authorization');
    if (authz !== `Bearer ${key}`) return json(401, { error: { message: 'Invalid API key' } });
    if (url.endsWith('/models')) return json(200, { data: [{ id: 'kimi-k2' }, { id: 'kimi-k1.5' }] });
    if (url.endsWith('/chat/completions')) {
      const body = JSON.parse(String(init.body));
      calls.push({ model: body.model, messages: body.messages, auth: authz });
      return say(body.model, next(body.messages));
    }
    return json(404, { error: { message: 'not found' } });
  });
  return { fetch, calls };
}
