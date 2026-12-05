import { doorway } from '../engine/doorway.js';
import type { RadarView } from '../providers/market.js';
import type { Provider, TokenInfo } from '../providers/types.js';

const SKIP = new Set(['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);
export const RADAR_SIZE = 10;
export const RADAR_POSITION = 1000;
export const CURVE = [100, 1000, 10000, 50000];

const quote = async (p: Provider, t: Pick<TokenInfo, 'mint' | 'decimals' | 'priceUsd'>, usd: number) =>
  p.sellQuote(t as TokenInfo, BigInt(Math.floor((usd / t.priceUsd) * 10 ** t.decimals)));
const attempt = async <T>(fn: () => Promise<T>): Promise<{ ok: boolean; value: T | null }> => { try { return { ok: true, value: await fn() }; } catch { return { ok: false, value: null }; } };
const optional = async <T>(fn: () => Promise<T>): Promise<T | null> => { try { return await fn(); } catch { return null; } };

/** Trending tokens, ranked by how much of a fixed position survives an immediate sale. */
export async function radar(p: Provider, view: RadarView = 'trending', now = Math.floor(Date.now() / 1000)) {
  const seen = new Set<string>();
  const list = (await p.trending(view)).filter((t) => !SKIP.has(t.mint) && !seen.has(t.mint) && !!seen.add(t.mint)).slice(0, RADAR_SIZE);
  const rows = [];
  for (const t of list) {
    const asked = await attempt(() => quote(p, t, RADAR_POSITION));
    const out = asked.value;
    const line = doorway(RADAR_POSITION, [{ fraction: 1, outUsd: out }], p.route);
    const traders = (t.buyers24h ?? 0) + (t.sellers24h ?? 0);
    rows.push({
      mint: t.mint, symbol: t.symbol, name: t.name, image: t.image, change24h: t.change24h,
      exitRatio: line.value?.quotes[0]?.ratio ?? null,
      checked: asked.ok,
      turnover: t.liquidityUsd && t.volume24hUsd !== null ? t.volume24hUsd / t.liquidityUsd : null,
      buyerShare: traders ? t.buyers24h! / traders : null,
      liquidityUsd: t.liquidityUsd,
    });
  }
  rows.sort((a, b) => (b.exitRatio ?? -1) - (a.exitRatio ?? -1));
  return { view, positionUsd: RADAR_POSITION, issuedAt: now, attribution: p.attribution, route: p.route, rows };
}

export const KEEP = 0.95;

/** The largest sale that still returns at least KEEP of its marked value, narrowed between curve points. */
export async function exitCeiling(p: Provider, token: Pick<TokenInfo, 'mint' | 'decimals' | 'priceUsd'>, curve: { positionUsd: number; ratio: number | null }[]) {
  const fails = curve.findIndex((c) => c.ratio === null || c.ratio < KEEP);
  if (fails === -1) return { keep: KEEP, usd: curve[curve.length - 1]!.positionUsd, bound: 'at least' as const };
  if (fails === 0) return { keep: KEEP, usd: curve[0]!.positionUsd, bound: 'under' as const };
  let lo = curve[fails - 1]!.positionUsd, hi = curve[fails]!.positionUsd;
  for (let i = 0; i < 4; i++) {
    const mid = Math.sqrt(lo * hi);
    const asked = await attempt(() => quote(p, token, mid));
    if (!asked.ok) break;
    if (asked.value !== null && asked.value / mid >= KEEP) lo = mid; else hi = mid;
  }
  return { keep: KEEP, usd: Math.floor(lo), bound: 'about' as const };
}

/** Exit quality now for a list of tokens someone is watching. */
export async function board(p: Provider, mints: string[], positionUsd: number, now = Math.floor(Date.now() / 1000)) {
  const found = new Map((await p.tokens(mints)).map((t) => [t.mint, t]));
  const rows = [];
  for (const mint of mints) {
    const t = found.get(mint);
    if (!t) { rows.push({ mint, symbol: null, image: null, priceUsd: null, liquidityUsd: null, volume24hUsd: null, exitRatio: null, status: 'unchecked' as const }); continue; }
    const asked = await attempt(() => quote(p, t, positionUsd));
    rows.push({
      mint, symbol: t.symbol, image: t.image, priceUsd: t.priceUsd, liquidityUsd: t.liquidityUsd, volume24hUsd: t.volume24hUsd,
      exitRatio: asked.value === null ? null : asked.value / positionUsd,
      status: !asked.ok ? 'unchecked' as const : asked.value === null ? 'no route' as const : 'quoted' as const,
    });
  }
  return { positionUsd, rows, issuedAt: now, attribution: p.attribution, route: p.route };
}
export type Board = Awaited<ReturnType<typeof board>>;

/** Everything useful to know before asking for a receipt. */
export async function dossier(p: Provider, mint: string, now = Math.floor(Date.now() / 1000)) {
  const token = await p.token(mint);
  const [context, venues, candles, headlines, liquidity] = await Promise.all([
    optional(() => p.context(token)),
    optional(() => p.venues(token)),
    optional(() => p.volumeCandles(token)),
    token.coinId ? optional(() => p.headlines(token.coinId!)) : Promise.resolve(null),
    optional(() => p.liquidity(token)),
  ]);
  const curve = [];
  let complete = true;
  for (const usd of CURVE) {
    const asked = await attempt(() => quote(p, token, usd));
    complete &&= asked.ok;
    curve.push({ positionUsd: usd, outUsd: asked.value, ratio: asked.value === null ? null : asked.value / usd });
  }
  const ceiling = complete ? await exitCeiling(p, token, curve) : null;
  const chart = (candles ?? []).filter((c) => c.ts >= now - 7 * 86400).sort((a, b) => a.ts - b.ts);
  return {
    mint, symbol: token.symbol, priceUsd: token.priceUsd, quoteSymbol: token.quoteSymbol, context, venues, liquidity, curve, ceiling, chart,
    headlines: (headlines ?? []).filter((h) => h.postedAt <= now).sort((a, b) => b.postedAt - a.postedAt).slice(0, 6),
    issuedAt: now, attribution: p.attribution, route: p.route,
  };
}
export type Radar = Awaited<ReturnType<typeof radar>>;
export type Dossier = Awaited<ReturnType<typeof dossier>>;

export const BAG_SIZE = 12;
const CASH = new Set(['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v']);

/** What a whole wallet is marked at, against what each holding would fetch if sold now. */
export async function bag(p: Provider, address: string, now = Math.floor(Date.now() / 1000)) {
  const [w, pnl] = await Promise.all([p.wallet(address), optional(() => p.pnl(address))]);
  const sorted = [...w.holdings].sort((a, b) => b.valueUsd - a.valueUsd);
  const rows = [];
  for (const h of sorted.slice(0, BAG_SIZE)) {
    const asked = CASH.has(h.mint) ? { ok: true, value: h.valueUsd } : await attempt(() => p.sellQuote(h, BigInt(h.raw)));
    const status = !asked.ok ? 'unchecked' as const : asked.value === null ? 'no route' as const : 'quoted' as const;
    const paperUsd = CASH.has(h.mint) ? null : pnl?.byMint[h.mint]?.unrealizedUsd ?? null;
    // Profit that survives the sale: reported unrealized profit, less what the exit gives up against the mark.
    const takeableUsd = paperUsd === null || status === 'unchecked' ? null : paperUsd - (h.valueUsd - (asked.value ?? 0));
    rows.push({ mint: h.mint, symbol: h.native ? 'SOL' : h.symbol, markedUsd: h.valueUsd, fetchUsd: asked.value, ratio: asked.value === null ? null : asked.value / h.valueUsd, status, paperUsd, takeableUsd });
  }
  const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
  const quoted = rows.filter((r) => r.status === 'quoted');
  const checkedMarked = sum(rows.filter((r) => r.status !== 'unchecked').map((r) => r.markedUsd));
  const fetchUsd = sum(quoted.map((r) => r.fetchUsd!));
  return {
    wallet: address, rows, totalMarkedUsd: w.totalValueUsd, checkedMarkedUsd: checkedMarked, fetchUsd,
    ratio: checkedMarked > 0 ? fetchUsd / checkedMarked : null,
    noRouteUsd: sum(rows.filter((r) => r.status === 'no route').map((r) => r.markedUsd)),
    unchecked: rows.filter((r) => r.status === 'unchecked').length,
    profit: (() => { const known = rows.filter((r) => r.takeableUsd !== null); return known.length ? { holdings: known.length, paperUsd: sum(known.map((r) => r.paperUsd!)), takeableUsd: sum(known.map((r) => r.takeableUsd!)), realizedUsd: pnl!.realizedUsd } : null; })(),
    omitted: Math.max(0, w.totalHoldings - rows.length),
    issuedAt: now, attribution: p.attribution, route: p.route,
  };
}
export type Bag = Awaited<ReturnType<typeof bag>>;

export const STOCK_SIZES = [1000, 25000];
const issuer = (coinId: string) => (/backpack/.test(coinId) ? 'Backpack Securities' : /ondo/.test(coinId) ? 'Ondo' : /bstocks/.test(coinId) ? 'bStocks' : /xstock/.test(coinId) ? 'xStocks' : coinId);

export async function assets(p: Provider, now = Math.floor(Date.now() / 1000)) {
  return { assets: await p.assets(), issuedAt: now, attribution: p.attribution };
}
export type Assets = Awaited<ReturnType<typeof assets>>;

/** One real-world asset, every Solana token for it, and what selling each would return right now. */
export async function stockExits(p: Provider, assetId: string, now = Math.floor(Date.now() / 1000)) {
  const asset = (await p.assets()).find((a) => a.id === assetId) ?? null;
  const wrappers = (await p.wrappers(assetId)).slice(0, 6);
  const market = new Map((wrappers.length ? await p.tokens(wrappers.map((w) => w.mint)) : []).map((t) => [t.mint, t]));
  const rows = [];
  for (const w of wrappers) {
    const t = market.get(w.mint);
    if (!t) continue;
    const exits = [];
    for (const usd of STOCK_SIZES) {
      const asked = await attempt(() => quote(p, t, usd));
      exits.push({ positionUsd: usd, ratio: asked.value === null ? null : asked.value / usd, status: !asked.ok ? 'unchecked' as const : asked.value === null ? 'no route' as const : 'quoted' as const });
    }
    rows.push({ mint: w.mint, symbol: t.symbol, image: t.image, issuer: issuer(w.coinId), priceUsd: t.priceUsd, gap: asset?.priceUsd ? t.priceUsd / asset.priceUsd - 1 : null, liquidityUsd: t.liquidityUsd, volume24hUsd: t.volume24hUsd, exits });
  }
  const last = (r: { exits: { ratio: number | null }[] }) => r.exits[r.exits.length - 1]!.ratio ?? -1;
  rows.sort((a, b) => last(b) - last(a));
  return { assetId, asset, rows, sizes: STOCK_SIZES, issuedAt: now, attribution: p.attribution, route: p.route };
}
export type StockExits = Awaited<ReturnType<typeof stockExits>>;

/** Share one computation between callers and keep it briefly. */
export function memo<T>(ttlMs: number, max = 200) {
  const m = new Map<string, { at: number; v: Promise<T> }>();
  return (key: string, make: () => Promise<T>) => {
    const hit = m.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.v;
    const v = make();
    m.set(key, { at: Date.now(), v });
    v.catch(() => m.delete(key));
    if (m.size > max) m.delete(m.keys().next().value!);
    return v;
  };
}
