import { createHash, randomBytes } from 'node:crypto';

/** Sortable-ish random id: time prefix + 10 random bytes, base32-ish lower case. */
export function newId(prefix = ''): string {
  const t = Date.now().toString(36).padStart(9, '0');
  return `${prefix}${t}${randomBytes(10).toString('base64url').toLowerCase().replace(/[-_]/g, 'x')}`;
}
export const token = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
