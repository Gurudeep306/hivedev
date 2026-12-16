import { createCipheriv, createDecipheriv, randomBytes, scrypt as scryptCb, timingSafeEqual, hkdfSync } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;

/** AES-256-GCM. Sealed layout: version(1) | iv(12) | tag(16) | ciphertext. `aad` binds the data to its owner. */
export function seal(key: Buffer, plain: Buffer, aad: string): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([Buffer.from([1]), iv, c.getAuthTag(), ct]);
}
export function open(key: Buffer, sealed: Buffer, aad: string): Buffer {
  if (sealed[0] !== 1) throw new Error('Unknown sealed format');
  const d = createDecipheriv('aes-256-gcm', key, sealed.subarray(1, 13));
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(sealed.subarray(13, 29));
  return Buffer.concat([d.update(sealed.subarray(29)), d.final()]);
}

/** The instance key wraps every user's data key and encrypts backups. */
export function loadInstanceKey(dataDir: string, fromEnv?: string): Buffer {
  if (fromEnv) {
    const k = Buffer.from(fromEnv, 'base64');
    if (k.length !== 32) throw new Error('HIVE_INSTANCE_KEY must be 32 bytes, base64');
    return k;
  }
  const file = join(dataDir, 'instance.key');
  if (existsSync(file)) return Buffer.from(readFileSync(file, 'utf8').trim(), 'base64');
  const k = randomBytes(32);
  writeFileSync(file, k.toString('base64') + '\n', { mode: 0o600 });
  return k;
}
export const deriveKey = (root: Buffer, purpose: string) => Buffer.from(hkdfSync('sha256', root, Buffer.alloc(0), `hive:${purpose}`, 32));

// Passwords: scrypt N=2^15, r=8, p=1 (32 MB, about 60 ms). Format: scrypt$N$r$p$salt$hash
const N = 32768, R = 8, P = 1;
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const h = await scrypt(pw.normalize('NFKC'), salt, 32, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64url')}$${h.toString('base64url')}`;
}
export async function verifyPassword(pw: string, stored: string | null | undefined): Promise<boolean> {
  // Always do the work, so timing doesn't reveal whether the account has a password.
  const parts = (stored ?? `scrypt$${N}$${R}$${P}$${randomBytes(16).toString('base64url')}$${randomBytes(32).toString('base64url')}`).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, salt, hash] = parts as [string, string, string, string, string, string];
  const want = Buffer.from(hash, 'base64url');
  const got = await scrypt(pw.normalize('NFKC'), Buffer.from(salt, 'base64url'), want.length, { N: +n, r: +r, p: +p, maxmem: 64 * 1024 * 1024 });
  return stored != null && timingSafeEqual(want, got);
}
