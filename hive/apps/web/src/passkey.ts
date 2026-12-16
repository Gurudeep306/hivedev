import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { post } from './api';

export const passkeysSupported = () => browserSupportsWebAuthn();

export async function addPasskey(name?: string) {
  const { challengeId, options } = await post('/api/passkeys/register/options');
  const response = await startRegistration({ optionsJSON: options });
  return post('/api/passkeys/register/verify', { challengeId, response, name });
}
export async function signInWithPasskey(autofill = false) {
  const { challengeId, options } = await post('/api/passkeys/login/options');
  const response = await startAuthentication({ optionsJSON: options, useBrowserAutofill: autofill });
  return post('/api/passkeys/login/verify', { challengeId, response });
}
export async function stepUpWithPasskey() {
  const { challengeId, options } = await post('/api/passkeys/stepup/options');
  const response = await startAuthentication({ optionsJSON: options });
  return post('/api/passkeys/stepup/verify', { challengeId, response });
}
/** Turns browser WebAuthn errors into plain words. */
export function passkeyError(e: unknown) {
  const n = (e as Error)?.name;
  if (n === 'NotAllowedError' || n === 'AbortError') return 'The passkey prompt was closed. Try again when ready.';
  if (n === 'InvalidStateError') return 'This device already has a passkey for your account.';
  if (n === 'SecurityError') return 'Passkeys only work on the real address of this Hive (https).';
  return (e as Error)?.message ?? 'The passkey didn’t work.';
}

// ── Passkey-locked keys (WebAuthn PRF) ──
/** true / false when the browser says, null when it can't tell (older browsers: we find out at the prompt). */
export async function prfSupported(): Promise<boolean | null> {
  const caps = (PublicKeyCredential as unknown as { getClientCapabilities?: () => Promise<Record<string, boolean>> }).getClientCapabilities;
  if (!caps) return null;
  try { const c = await caps.call(PublicKeyCredential); return 'extension:prf' in c ? !!c['extension:prf'] : null; } catch { return null; }
}
const b64u = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Runs a passkey prompt that asks for the PRF output. The output goes to Hive once, to open your lock key; it isn't kept. */
async function prfCeremony(path: 'enroll' | 'unlock') {
  const { challengeId, options } = await post(`/api/lock/${path}/options`);
  const byCred = options.extensions?.prf?.evalByCredential ?? {};
  options.extensions = { prf: { evalByCredential: Object.fromEntries(Object.entries(byCred).map(([id, v]) => [id, { first: fromB64u((v as { first: string }).first) }])) } };
  const response = await startAuthentication({ optionsJSON: options });
  const ext = response.clientExtensionResults as { prf?: { results?: { first?: ArrayBuffer } } };
  const first = ext.prf?.results?.first;
  const prf = first ? b64u(first) : undefined;
  response.clientExtensionResults = {};
  return post<{ ok: true; unlockedUntil: number | null }>(`/api/lock/${path}/verify`, { challengeId, response, prf });
}
export const enrollLock = () => prfCeremony('enroll');
export const unlockKeys = () => prfCeremony('unlock');
