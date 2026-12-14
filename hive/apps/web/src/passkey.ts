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
