import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, makeApp } from './helpers.js';

let t: Awaited<ReturnType<typeof makeApp>>;
beforeAll(async () => { t = await makeApp(); });
afterAll(() => t.cleanup());

describe('health and security basics', () => {
  it('answers health', async () => {
    const r = await new Client(t.app).get('/api/health');
    expect(r.status).toBe(200);
    expect(r.json.ok).toBe(true);
    expect(r.res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(r.res.headers['cache-control']).toBe('no-store');
  });
  it('blocks state-changing calls without the CSRF header', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/api/auth/logout' });
    expect(r.statusCode).toBe(403);
    expect(r.json().error).toBe('csrf');
  });
  it('blocks calls from another origin', async () => {
    const r = await new Client(t.app).req('POST', '/api/auth/logout', {}, { origin: 'https://evil.example' });
    expect(r.status).toBe(403);
  });
});
