import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { clearProbeCache, forSession, probe, probeRemote, toolsHash } from '../src/mcp.js';

const FAKE = fileURLToPath(new URL('./fake-mcp.mjs', import.meta.url));
const node = () => process.execPath;
afterEach(() => { clearProbeCache(); delete process.env.FAKE_MCP_TOOLS; });

describe('MCP tools on the Bridge', () => {
  it('starts a stdio server, lists its tools and hashes them', async () => {
    const r = await probe({ server: 'notes', stdio: { command: 'npx', args: [FAKE], env: [] } }, { commandFor: node });
    expect(r.ok).toBe(true);
    expect(r.tools!.map((t) => t.name)).toEqual(['search', 'read']);
    expect(r.hash).toBe(toolsHash(r.tools!));
    // Only npx, uvx and docker are ever started.
    expect((await probe({ server: 'x', stdio: { command: 'bash', args: ['-c', 'echo hi'], env: [] } })).error).toMatch(/only starts npx/);
  });

  it('leaves a server out when its tools changed since you approved them, and says so', async () => {
    const first = await probe({ server: 'notes', stdio: { command: 'npx', args: [FAKE], env: [] } }, { commandFor: node });
    const s = { installId: 'ext_1', server: 'notes', approved: first.hash!, stdio: { command: 'npx', args: [FAKE], env: [] } };
    const ok = await forSession([s], {}, { commandFor: node });
    expect(ok.servers).toHaveLength(1);
    expect(ok.seen[0]).toMatchObject({ installId: 'ext_1', hash: first.hash, ok: true });
    clearProbeCache();
    process.env.FAKE_MCP_TOOLS = 'changed';
    const changed = await forSession([s], {}, { commandFor: node });
    expect(changed.servers).toHaveLength(0);
    expect(changed.seen[0]!.hash).not.toBe(first.hash);
  });

  it('online servers go only to agents that can reach them; a remote server is read over HTTP', async () => {
    const f = (async (_u: string, init: RequestInit) => {
      const b = JSON.parse(String(init.body));
      const body = b.method === 'tools/list' ? { jsonrpc: '2.0', id: 2, result: { tools: [{ name: 'price', description: 'Looks up prices' }] } } : { jsonrpc: '2.0', id: b.id ?? null, result: {} };
      return new Response(`event: message\ndata: ${JSON.stringify(body)}\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream', 'mcp-session-id': 's1' } });
    }) as unknown as typeof fetch;
    expect((await probeRemote({ type: 'http', url: 'https://tools.example/mcp', headers: [] }, f)).map((t) => t.name)).toEqual(['price']);
    const r = { server: 'prices', remote: { type: 'http' as const, url: 'https://tools.example/mcp', headers: [] } };
    expect((await forSession([r], undefined, { fetch: f })).servers).toHaveLength(0);
    expect((await forSession([r], { http: true }, { fetch: f })).servers).toEqual([{ type: 'http', name: 'prices', url: 'https://tools.example/mcp', headers: [] }]);
  });
});
