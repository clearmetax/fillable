import { importSPKI, jwtVerify } from 'jose';
import type { Config } from './config.js';

export function createAuth(cfg: Config) {
  let key: Awaited<ReturnType<typeof importSPKI>> | undefined;
  return {
    /** Returns the Privy user id, or null for a missing or invalid token. */
    async user(header: string | undefined): Promise<string | null> {
      if (!header?.startsWith('Bearer ') || !cfg.privyAppId || !cfg.privyKey) return null;
      try {
        key ??= await importSPKI(cfg.privyKey, 'ES256');
        const { payload } = await jwtVerify(header.slice(7), key, { issuer: 'privy.io', audience: cfg.privyAppId, algorithms: ['ES256'] });
        return payload.sub ?? null;
      } catch { return null; }
    },
    async turnstile(token: string | undefined, ip: string): Promise<boolean> {
      if (!cfg.turnstileSecret) return true;
      if (!token) return false;
      const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST', body: new URLSearchParams({ secret: cfg.turnstileSecret, response: token, remoteip: ip }), signal: AbortSignal.timeout(8000),
      }).then((r) => r.json() as Promise<{ success?: boolean }>).catch(() => ({ success: false }));
      return !!res.success;
    },
  };
}
