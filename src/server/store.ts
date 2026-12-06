import pg from 'pg';
import type { Receipt } from '../engine/receipt.js';

export interface PaymentRow { fingerprint: string; status: 'working' | 'done' | 'settle_unknown'; response?: unknown; settlement?: string }
export interface Snapshot { id: string; mint: string; ts: number; priceUsd: number; exitRatio: number; flagged: boolean; outcome?: boolean; gradedPrice?: number }
export interface Watch { id: string; mint: string; positionUsd: number; webhookUrl: string; secret: string; expiresAt: number; lastRatio?: number }

export type SignedReceipt = { data: Receipt; signature: string; publicKey: string };
export const RECEIPTS_PER_ACCOUNT = 200;

export interface Store {
  /** Keeps a receipt under an account. Saving the same receipt twice is a no-op; only the newest per account are kept. */
  saveReceipt(owner: string, r: SignedReceipt): Promise<void>;
  /** Newest first. */
  receipts(owner: string, limit: number): Promise<SignedReceipt[]>;
  /** Atomically adds n to a counter; returns false (and adds nothing) if the limit would be passed. */
  take(key: string, n: number, limit: number): Promise<boolean>;
  claimPayment(id: string, fingerprint: string): Promise<{ claimed: true } | { claimed: false; row: PaymentRow }>;
  updatePayment(id: string, row: PaymentRow): Promise<void>;
  releasePayment(id: string): Promise<void>;
  cacheGet(key: string): Promise<Buffer | null>;
  cacheSet(key: string, value: Buffer, ttlSec: number): Promise<void>;
  cachePurge(all: boolean): Promise<number>;
  addSnapshot(s: Snapshot): Promise<void>;
  openSnapshots(from: number, to: number): Promise<Snapshot[]>;
  gradeSnapshot(id: string, outcome: boolean, price: number): Promise<void>;
  snapshots(limit: number): Promise<Snapshot[]>;
  scoreCounts(): Promise<{ graded: number; hits: number; flagged: number; flaggedHits: number; open: number }>;
  addWatch(w: Watch): Promise<void>;
  activeWatches(now: number): Promise<Watch[]>;
  setWatchRatio(id: string, ratio: number): Promise<void>;
  close(): Promise<void>;
}

export class MemoryStore implements Store {
  private counters = new Map<string, number>();
  private payments = new Map<string, PaymentRow>();
  private cache = new Map<string, { v: Buffer; exp: number }>();
  private snaps: Snapshot[] = [];
  private watches: Watch[] = [];
  private kept = new Map<string, SignedReceipt[]>();
  async saveReceipt(owner: string, r: SignedReceipt) {
    const list = this.kept.get(owner) ?? [];
    if (list.some((x) => x.data.id === r.data.id)) return;
    this.kept.set(owner, [r, ...list].sort((a, b) => b.data.issuedAt.localeCompare(a.data.issuedAt)).slice(0, RECEIPTS_PER_ACCOUNT));
  }
  async receipts(owner: string, limit: number) { return (this.kept.get(owner) ?? []).slice(0, limit); }
  async take(key: string, n: number, limit: number) {
    const cur = this.counters.get(key) ?? 0;
    if (cur + n > limit) return false;
    this.counters.set(key, cur + n);
    return true;
  }
  async claimPayment(id: string, fingerprint: string) {
    const row = this.payments.get(id);
    if (row) return { claimed: false as const, row };
    this.payments.set(id, { fingerprint, status: 'working' });
    return { claimed: true as const };
  }
  async updatePayment(id: string, row: PaymentRow) { this.payments.set(id, row); }
  async releasePayment(id: string) { this.payments.delete(id); }
  async cacheGet(key: string) { const e = this.cache.get(key); return e && e.exp > Date.now() ? e.v : null; }
  async cacheSet(key: string, v: Buffer, ttl: number) { this.cache.set(key, { v, exp: Date.now() + ttl * 1000 }); }
  async cachePurge(all: boolean) {
    let n = 0;
    for (const [k, e] of this.cache) if (all || e.exp <= Date.now()) { this.cache.delete(k); n++; }
    return n;
  }
  async addSnapshot(s: Snapshot) { this.snaps.push(s); }
  async openSnapshots(from: number, to: number) { return this.snaps.filter((s) => s.outcome === undefined && s.ts >= from && s.ts <= to); }
  async gradeSnapshot(id: string, outcome: boolean, price: number) { const s = this.snaps.find((x) => x.id === id); if (s) { s.outcome = outcome; s.gradedPrice = price; } }
  async snapshots(limit: number) { return [...this.snaps].sort((a, b) => b.ts - a.ts).slice(0, limit); }
  async scoreCounts() {
    const g = this.snaps.filter((s) => s.outcome !== undefined);
    return { graded: g.length, hits: g.filter((s) => s.outcome).length, flagged: g.filter((s) => s.flagged).length, flaggedHits: g.filter((s) => s.flagged && s.outcome).length, open: this.snaps.length - g.length };
  }
  async addWatch(w: Watch) { this.watches.push(w); }
  async activeWatches(now: number) { return this.watches.filter((w) => w.expiresAt > now); }
  async setWatchRatio(id: string, r: number) { const w = this.watches.find((x) => x.id === id); if (w) w.lastRatio = r; }
  async close() {}
}

const SCHEMA = `
create table if not exists counters(key text primary key, n integer not null, at timestamptz not null default now());
create table if not exists payments(id text primary key, fingerprint text not null, status text not null, response jsonb, settlement text, at timestamptz not null default now());
create table if not exists cache(key text primary key, value bytea not null, expires timestamptz not null);
create table if not exists snapshots(id text primary key, mint text not null, ts bigint not null, price double precision not null, exit_ratio double precision not null, flagged boolean not null, outcome boolean, graded_price double precision);
create table if not exists watches(id text primary key, mint text not null, position_usd double precision not null, webhook_url text not null, secret text not null, expires_at bigint not null, last_ratio double precision);
create table if not exists receipts(owner text not null, id text not null, issued_at timestamptz not null, signed jsonb not null, primary key(owner, id));
create index if not exists receipts_recent on receipts(owner, issued_at desc);
`;
const snap = (r: any): Snapshot => ({ id: r.id, mint: r.mint, ts: Number(r.ts), priceUsd: r.price, exitRatio: r.exit_ratio, flagged: r.flagged, outcome: r.outcome ?? undefined, gradedPrice: r.graded_price ?? undefined });

export class PgStore implements Store {
  private constructor(private db: pg.Pool) {}
  static async connect(url: string) {
    const db = new pg.Pool({ connectionString: url });
    for (let i = 0; ; i++) {
      try { await db.query(SCHEMA); break; } catch (e) { if (i >= 30) throw e; await new Promise((r) => setTimeout(r, 1000)); }
    }
    return new PgStore(db);
  }
  async take(key: string, n: number, limit: number) {
    if (n > limit) return false;
    const r = await this.db.query(
      `insert into counters(key,n) values($1,$2) on conflict(key) do update set n=counters.n+$2 where counters.n+$2<=$3 returning n`, [key, n, limit]);
    return r.rowCount === 1;
  }
  async claimPayment(id: string, fingerprint: string) {
    const r = await this.db.query(`insert into payments(id,fingerprint,status) values($1,$2,'working') on conflict do nothing`, [id, fingerprint]);
    if (r.rowCount === 1) return { claimed: true as const };
    const row = (await this.db.query(`select * from payments where id=$1`, [id])).rows[0];
    return { claimed: false as const, row: { fingerprint: row?.fingerprint ?? '', status: row?.status ?? 'working', response: row?.response ?? undefined, settlement: row?.settlement ?? undefined } };
  }
  async updatePayment(id: string, p: PaymentRow) {
    await this.db.query(`update payments set status=$2,response=$3,settlement=$4 where id=$1`, [id, p.status, p.response === undefined ? null : JSON.stringify(p.response), p.settlement ?? null]);
  }
  async releasePayment(id: string) { await this.db.query(`delete from payments where id=$1 and status='working'`, [id]); }
  async cacheGet(key: string) { return (await this.db.query(`select value from cache where key=$1 and expires>now()`, [key])).rows[0]?.value ?? null; }
  async cacheSet(key: string, v: Buffer, ttl: number) {
    await this.db.query(`insert into cache values($1,$2,now()+make_interval(secs=>$3)) on conflict(key) do update set value=$2, expires=excluded.expires`, [key, v, ttl]);
  }
  async cachePurge(all: boolean) { return (await this.db.query(all ? `delete from cache` : `delete from cache where expires<=now()`)).rowCount ?? 0; }
  async addSnapshot(s: Snapshot) { await this.db.query(`insert into snapshots(id,mint,ts,price,exit_ratio,flagged) values($1,$2,$3,$4,$5,$6)`, [s.id, s.mint, s.ts, s.priceUsd, s.exitRatio, s.flagged]); }
  async openSnapshots(a: number, b: number) { return (await this.db.query(`select * from snapshots where outcome is null and ts>=$1 and ts<=$2 order by ts limit 100`, [a, b])).rows.map(snap); }
  async gradeSnapshot(id: string, o: boolean, p: number) { await this.db.query(`update snapshots set outcome=$2,graded_price=$3 where id=$1 and outcome is null`, [id, o, p]); }
  async snapshots(limit: number) { return (await this.db.query(`select * from snapshots order by ts desc limit $1`, [limit])).rows.map(snap); }
  async scoreCounts() {
    const r = (await this.db.query(`select count(*) filter (where outcome is not null)::int graded, count(*) filter (where outcome)::int hits,
      count(*) filter (where outcome is not null and flagged)::int flagged, count(*) filter (where outcome and flagged)::int flagged_hits,
      count(*) filter (where outcome is null)::int open from snapshots`)).rows[0];
    return { graded: r.graded, hits: r.hits, flagged: r.flagged, flaggedHits: r.flagged_hits, open: r.open };
  }
  async addWatch(w: Watch) { await this.db.query(`insert into watches values($1,$2,$3,$4,$5,$6,$7)`, [w.id, w.mint, w.positionUsd, w.webhookUrl, w.secret, w.expiresAt, w.lastRatio ?? null]); }
  async activeWatches(now: number) {
    return (await this.db.query(`select * from watches where expires_at>$1`, [now])).rows.map((r): Watch => ({ id: r.id, mint: r.mint, positionUsd: r.position_usd, webhookUrl: r.webhook_url, secret: r.secret, expiresAt: Number(r.expires_at), lastRatio: r.last_ratio ?? undefined }));
  }
  async setWatchRatio(id: string, r: number) { await this.db.query(`update watches set last_ratio=$2 where id=$1`, [id, r]); }
  async saveReceipt(owner: string, r: SignedReceipt) {
    await this.db.query(`insert into receipts values($1,$2,$3,$4) on conflict do nothing`, [owner, r.data.id, r.data.issuedAt, JSON.stringify(r)]);
    await this.db.query(`delete from receipts where owner=$1 and id in (select id from receipts where owner=$1 order by issued_at desc offset $2)`, [owner, RECEIPTS_PER_ACCOUNT]);
  }
  async receipts(owner: string, limit: number) { return (await this.db.query(`select signed from receipts where owner=$1 order by issued_at desc limit $2`, [owner, limit])).rows.map((r) => r.signed as SignedReceipt); }
  async close() { await this.db.end(); }
}
