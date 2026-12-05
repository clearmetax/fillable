import { lookup } from 'node:dns';
import { request } from 'node:https';
import { createHmac } from 'node:crypto';
import { BlockList, isIP } from 'node:net';

const blocked = new BlockList();
for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]] as const) blocked.addSubnet(a, p, 'ipv4');
// Only global unicast IPv6 is allowed.
const global6 = new BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
const bad6 = new BlockList();
for (const [a, p] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16]] as const) bad6.addSubnet(a, p, 'ipv6');

export function isPublicAddress(ip: string): boolean {
  const fam = isIP(ip);
  if (fam === 4) return !blocked.check(ip, 'ipv4');
  if (fam === 6) return global6.check(ip, 'ipv6') && !bad6.check(ip, 'ipv6');
  return false;
}
export function parseWebhook(url: string): URL | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null;
    if (isIP(u.hostname.replace(/^\[|\]$/g, '')) || !u.hostname.includes('.') || /\.(local|internal|localhost)$/i.test(u.hostname)) return null;
    return u;
  } catch { return null; }
}
export function signWebhook(secret: string, timestamp: number, body: string) {
  return createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}
/** Posts without following redirects, and checks the address that is actually connected to. */
export function deliver(url: string, secret: string, payload: unknown): Promise<boolean> {
  const u = parseWebhook(url);
  if (!u) return Promise.resolve(false);
  const body = JSON.stringify(payload);
  const ts = Math.floor(Date.now() / 1000);
  return new Promise((resolve) => {
    const req = request(u, {
      method: 'POST', timeout: 8000,
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'x-fillable-timestamp': String(ts), 'x-fillable-signature': signWebhook(secret, ts, body) },
      lookup: ((host: string, opts: any, cb: any) => lookup(host, { all: true }, (err, list) => {
        if (err) return cb(err);
        if (!list.length || !list.every((x) => isPublicAddress(x.address))) return cb(new Error('blocked address'));
        if (opts?.all) cb(null, list); else cb(null, list[0]!.address, list[0]!.family);
      })) as any,
    }, (res) => { res.resume(); resolve((res.statusCode ?? 500) < 300); });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
    req.end(body);
  });
}
