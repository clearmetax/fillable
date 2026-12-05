import { createHash, createPrivateKey, createPublicKey, randomBytes, sign, verify } from 'node:crypto';

export function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  return `{${Object.entries(v as object).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(',')}}`;
}
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export function createSigner(seedHex: string) {
  const seed = /^[0-9a-f]{64}$/i.test(seedHex) ? Buffer.from(seedHex, 'hex') : randomBytes(32);
  const key = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]), format: 'der', type: 'pkcs8' });
  const pub = createPublicKey(key);
  const publicKey = pub.export({ format: 'der', type: 'spki' }).toString('base64');
  return {
    publicKey,
    ephemeral: !/^[0-9a-f]{64}$/i.test(seedHex),
    sign: <T>(data: T) => ({ data, signature: sign(null, Buffer.from(canonical(data)), key).toString('base64'), publicKey }),
    verify: (data: unknown, signature: string) => verify(null, Buffer.from(canonical(data)), pub, Buffer.from(signature, 'base64')),
  };
}
export type Signer = ReturnType<typeof createSigner>;
