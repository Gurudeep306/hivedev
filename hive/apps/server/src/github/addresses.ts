import type { Hive } from '../app.js';
import { getSetting, setSetting } from '../lib/settings.js';
import { appRecord, GitHub } from './client.js';

export type AddressCheck = { origin: string; checkedAt: number; webhook: 'ok' | 'fixed' | 'error'; was?: string; error?: string };

/** The addresses GitHub must know for this Hive. Only the webhook can be changed through the API. */
export const githubAddresses = (origin: string) => ({
  webhook: `${origin}/api/github/webhook`,
  setupUrl: `${origin}/api/github/callback`,
  callbackUrl: `${origin}/api/github/oauth`,
});

/**
 * When Hive moves to another address, GitHub keeps sending webhooks to the old one.
 * At start-up the app's webhook URL is checked and moved here if it's wrong.
 */
export async function syncWebhook(hive: Hive): Promise<AddressCheck | null> {
  if (!appRecord(hive)) return null;
  const want = githubAddresses(hive.config.origin).webhook;
  const done = (c: Omit<AddressCheck, 'origin' | 'checkedAt'>) => { const r = { origin: hive.config.origin, checkedAt: Date.now(), ...c }; setSetting(hive.db, 'github.addresses', r); return r; };
  try {
    const gh = new GitHub(hive, 0);
    const cfg = await gh.asApp('GET', '/app/hook/config') as { url?: string };
    if (cfg?.url === want) return done({ webhook: 'ok' });
    await gh.asApp('PATCH', '/app/hook/config', { url: want, content_type: 'json' });
    hive.bus.publish('github.webhook_moved', { from: cfg?.url ?? null, to: want }, 'admins');
    return done({ webhook: 'fixed', was: cfg?.url });
  } catch (e) {
    return done({ webhook: 'error', error: (e as Error).message.slice(0, 200) });
  }
}

export const lastAddressCheck = (hive: Hive) => getSetting<AddressCheck>(hive.db, 'github.addresses');
