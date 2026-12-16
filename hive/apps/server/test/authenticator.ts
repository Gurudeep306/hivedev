// A software passkey for tests: produces real WebAuthn registration and assertion responses (P-256, "none" attestation).
import { createHash, createHmac, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';

function cbor(v: unknown): Buffer {
  const head = (major: number, n: number) => n < 24 ? Buffer.from([(major << 5) | n]) : n < 256 ? Buffer.from([(major << 5) | 24, n]) : Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === 'string') { const b = Buffer.from(v); return Buffer.concat([head(3, b.length), b]); }
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  if (v instanceof Map) return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)])]);
  if (typeof v === 'object' && v) return cbor(new Map(Object.entries(v)));
  throw new Error('cbor: unsupported');
}
const b64u = (b: Buffer) => b.toString('base64url');

export class SoftPasskey {
  id = randomBytes(16);
  counter = 0;
  private key: KeyObject;
  private pub: KeyObject;
  userHandle?: string;
  /** Stands in for the authenticator's PRF (hmac-secret): the same salt always gives the same 32 bytes. */
  private prfSecret = randomBytes(32);
  prf(saltB64u: string) { return createHmac('sha256', this.prfSecret).update(Buffer.concat([Buffer.from('WebAuthn PRF\0'), Buffer.from(saltB64u, 'base64url')])).digest().toString('base64url'); }
  /** The PRF result for this passkey from options that ask for it by credential, as the web app sends it. */
  prfFor(options: { extensions?: { prf?: { evalByCredential?: Record<string, { first: string }> } } }) {
    const salt = options.extensions?.prf?.evalByCredential?.[b64u(this.id)]?.first;
    return salt ? this.prf(salt) : undefined;
  }
  constructor(public rpId: string, public origin: string) {
    const kp = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    this.key = kp.privateKey; this.pub = kp.publicKey;
  }
  private authData(flags: number, withCred: boolean) {
    const rpHash = createHash('sha256').update(this.rpId).digest();
    const cnt = Buffer.alloc(4); cnt.writeUInt32BE(++this.counter);
    if (!withCred) return Buffer.concat([rpHash, Buffer.from([flags]), cnt]);
    const jwk = this.pub.export({ format: 'jwk' });
    const cose = cbor(new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x!, 'base64url')], [-3, Buffer.from(jwk.y!, 'base64url')]]));
    const len = Buffer.alloc(2); len.writeUInt16BE(this.id.length);
    return Buffer.concat([rpHash, Buffer.from([flags | 0x40]), cnt, Buffer.alloc(16), len, this.id, cose]);
  }
  register(options: { challenge: string; user: { id: string } }) {
    this.userHandle = options.user.id;
    const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin: this.origin, crossOrigin: false }));
    const attestationObject = cbor(new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', this.authData(0x05, true)]]));
    return { id: b64u(this.id), rawId: b64u(this.id), type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64u(clientData), attestationObject: b64u(attestationObject), transports: ['internal'] } };
  }
  assert(options: { challenge: string }, origin = this.origin) {
    const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: options.challenge, origin, crossOrigin: false }));
    const auth = this.authData(0x05, false);
    const sig = sign('sha256', Buffer.concat([auth, createHash('sha256').update(clientData).digest()]), this.key);
    return { id: b64u(this.id), rawId: b64u(this.id), type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64u(clientData), authenticatorData: b64u(auth), signature: b64u(sig), userHandle: this.userHandle } };
  }
}
