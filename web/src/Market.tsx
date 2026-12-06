import { useEffect, useState, type FormEvent, type MouseEvent } from 'react';
import { implausibleLiquidity } from '../../src/providers/market';
import { MAX_WATCHED, readWatch, writeWatch } from './watch';
import { Loading, Meter, Table, Tilt } from './ui';
import { api, type RadarView, type TokenDossier, type TokenHit, type TokenRadar, type WalletBag } from './api';

const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const money = (n: number | null | undefined): string => {
  if (n === null || n === undefined) return '—';
  if (n < 0) return `−${money(-n)}`;
  if (n >= 10000) return `$${Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n)}`;
  const cents = n >= 1000 || Number.isInteger(n) ? 0 : 2;
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: cents, maximumFractionDigits: cents })}`;
};
export const pct = (n: number | null | undefined, digits = 1) => (n === null || n === undefined ? '—' : `${(n * 100).toFixed(digits)}%`);
const signed = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${n >= 0 ? '+' : '−'}${Math.abs(n * 100).toFixed(1)}%`);
export const tone = (ratio: number | null) => (ratio === null || ratio < 0.9 ? 'thin' : 'good');
export const Coin = ({ src }: { src: string | null }) => (src ? <img className="coin" src={src} alt="" referrerPolicy="no-referrer" loading="lazy" /> : <span className="coin" />);
export const Source = ({ name }: { name: string }) => <p className="note">{name.includes('GeckoTerminal') ? <a href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">{name}</a> : name.includes('Coingecko') ? <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">{name}</a> : name}</p>;
const localInput = (ts: number) => { const d = new Date(ts * 1000); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };

function TokenActions({ mint }: { mint: string }) {
  const [watched, setWatched] = useState(() => readWatch().some((w) => w.mint === mint));
  const [note, setNote] = useState('');
  useEffect(() => { setWatched(readWatch().some((w) => w.mint === mint)); setNote(''); }, [mint]);
  const watch = () => {
    const list = readWatch();
    if (list.length >= MAX_WATCHED) return setNote(`The watchlist holds ${MAX_WATCHED}. Remove one first.`);
    writeWatch([...list, { mint, addedAt: Date.now(), startRatio: null }]); setWatched(true);
  };
  const copy = () => navigator.clipboard?.writeText(`${location.origin}/#receipt/${mint}`).then(() => setNote('Link copied.'), () => setNote('Could not copy.'));
  return <div className="views">{watched ? <a href="#watch">On your watchlist</a> : <button type="button" className="ghost small" onClick={watch}>Watch</button>}<button type="button" className="ghost small" onClick={copy}>Copy link</button>{note && <span className="note">{note}</span>}</div>;
}

/** Accepts a mint address, or a name or symbol to search for. */
export function TokenPicker({ mint, onChange }: { mint: string; onChange: (m: string) => void }) {
  const [hits, setHits] = useState<TokenHit[]>([]);
  const [note, setNote] = useState('');
  const query = mint.trim();
  const searching = query.length >= 2 && !MINT.test(query);
  useEffect(() => {
    setHits([]); setNote('');
    if (!searching) return;
    let live = true;
    const t = setTimeout(() => api<{ results: TokenHit[] }>(`/v1/search?q=${encodeURIComponent(query.slice(0, 50))}`)
      .then((r) => { if (live) { setHits(r.results); if (!r.results.length) setNote('No Solana token found by that name.'); } }, (e) => live && setNote(e.message)), 400);
    return () => { live = false; clearTimeout(t); };
  }, [query, searching]);
  return (
    <>
      <label>Token name, symbol or mint<input required value={mint} onChange={(e) => onChange(e.target.value)} placeholder="Try BONK, or paste a mint address" spellCheck={false} pattern="[1-9A-HJ-NP-Za-km-z]{32,44}" title="Pick a search result or paste a mint address" /></label>
      {hits.length > 0 && <div className="hits glass">{hits.map((h) => <button type="button" key={h.mint} onClick={() => onChange(h.mint)} title={h.mint}><Coin src={h.image} />{h.symbol}<small>{h.mint.slice(0, 4)}…{h.mint.slice(-4)}</small><span className="meta">{money(h.volume24hUsd)} traded 24h · {implausibleLiquidity(h) ? <em className="thin">liquidity looks implausible</em> : `${money(h.liquidityUsd)} liquidity`}</span></button>)}</div>}
      {note && <p className="note">{note}</p>}
    </>
  );
}

function Chart({ d, call, onCall }: { d: TokenDossier; call: string; onCall: (v: string) => void }) {
  const [at, setAt] = useState<number | null>(null);
  const c = d.chart;
  if (c.length < 2) return <p className="note">No candle history to draw.</p>;
  const W = 600, H = 170;
  const t0 = c[0]!.ts, t1 = c[c.length - 1]!.ts + 3600;
  const lo = Math.min(...c.map((x) => x.close)), hi = Math.max(...c.map((x) => x.close)), vmax = Math.max(...c.map((x) => x.volumeUsd), 1);
  const x = (ts: number) => ((ts - t0) / (t1 - t0)) * W;
  const y = (p: number) => 8 + (1 - (p - lo) / (hi - lo || 1)) * (H - 56);
  const marker = call ? Math.floor(new Date(call).getTime() / 1000) : null;
  const pick = (e: MouseEvent<SVGSVGElement>) => { const b = e.currentTarget.getBoundingClientRect(); onCall(localInput(Math.floor(t0 + ((e.clientX - b.left) / b.width) * (t1 - t0)))); };
  const index = (e: MouseEvent<SVGSVGElement>) => { const b = e.currentTarget.getBoundingClientRect(); return Math.max(0, Math.min(c.length - 1, Math.floor(((e.clientX - b.left) / b.width) * c.length))); };
  const k = at === null ? c[c.length - 1]! : c[at] ?? c[c.length - 1]!;
  return (
    <div>
      <p className="readout"><b>${k.close.toPrecision(4)}</b><span>{money(k.volumeUsd)} traded in the hour</span><span>{at === null ? 'latest' : new Date(k.ts * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric' })}</span></p>
      <svg className="chart" onPointerMove={(e) => setAt(index(e))} onPointerLeave={() => setAt(null)} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" onClick={pick} role="img" aria-label={`Seven day price and volume for ${d.symbol}. Click to set the call time.`}>
        {c.map((k) => <rect key={k.ts} x={x(k.ts)} width={Math.max(1, W / c.length - 1)} y={H - (k.volumeUsd / vmax) * 40} height={(k.volumeUsd / vmax) * 40} fill="#3b4430" />)}
        <polyline fill="none" stroke="#c9f31d" strokeWidth="1.6" vectorEffect="non-scaling-stroke" points={c.map((k) => `${x(k.ts + 3600)},${y(k.close)}`).join(' ')} />
        {d.headlines.filter((h) => h.postedAt >= t0 && h.postedAt <= t1).map((h) => <line key={h.url} x1={x(h.postedAt)} x2={x(h.postedAt)} y1={0} y2={H} stroke="#9aa28c" strokeDasharray="3 4" vectorEffect="non-scaling-stroke"><title>{h.title}</title></line>)}
        {at !== null && <line x1={x(k.ts + 3600)} x2={x(k.ts + 3600)} y1={0} y2={H} stroke="#7ce8ff" vectorEffect="non-scaling-stroke" />}
        {marker !== null && marker >= t0 && marker <= t1 && <line x1={x(marker)} x2={x(marker)} y1={0} y2={H} stroke="#ff8a73" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
      </svg>
      <p className="note">7 days, hourly. Range {`$${lo.toPrecision(4)} to $${hi.toPrecision(4)}`}. Dashed lines mark headlines in this window. Click the chart to set the call time.</p>
    </div>
  );
}

export function Dossier({ mint, call, onCall }: { mint: string; call: string; onCall: (v: string) => void }) {
  const [data, setData] = useState<TokenDossier>();
  const [state, setState] = useState('');
  useEffect(() => {
    setData(undefined); setState('');
    if (!MINT.test(mint)) return;
    let live = true;
    setState('Looking up the token…');
    api<TokenDossier>(`/v1/token/${mint}`).then((d) => { if (live) { setData(d); setState(''); } }, (e) => live && setState(e.message));
    return () => { live = false; };
  }, [mint]);
  if (!data) return !state ? null : state.startsWith('Looking') ? <Loading label={state} rows={7} /> : <p className="note" role="status">{state}</p>;
  const c = data.context;
  const facts: [string, string][] = c ? [
    ['Market cap', money(c.marketCapUsd ?? c.fdvUsd)], ['Liquidity', money(c.liquidityUsd)], ['24h volume', money(c.volume24hUsd)],
    ['Holders', c.holders === null ? '—' : c.holders.toLocaleString('en-US')], ['Holders, 7d', signed(c.holdersChange7d)], ['Top 10 hold', pct(c.top10Share)],
    ['GT score', c.gtScore === null ? '—' : c.gtScore.toFixed(0)], ['Mint authority', c.mintAuthority ?? '—'], ['Freeze authority', c.freezeAuthority ?? '—'],
  ] : [];
  return (
    <section className="dossier glass" aria-label={`About ${data.symbol}`}>
      <header><Coin src={c?.image ?? null} /><h2>{c?.name ?? data.symbol}</h2><b>${data.priceUsd.toPrecision(4)}</b></header>
      <TokenActions mint={data.mint} />
      {data.ceiling && <p className="ceiling">{data.ceiling.bound === 'under' ? <>Even a <b>{money(data.ceiling.usd)}</b> sale returns less than {pct(data.ceiling.keep, 0)} right now.</> : <>You can sell {data.ceiling.bound} <b>{money(data.ceiling.usd)}</b> and still keep {pct(data.ceiling.keep, 0)}.</>}</p>}
      {c ? <div className="facts">{facts.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div> : <p className="note">Token details are unavailable right now.</p>}
      <Chart d={data} call={call} onCall={onCall} />
      <div><p className="note">Exit curve: what an immediate sale returns ({data.route})</p>
        <div className="curve">{data.curve.map((q) => <Tilt className="tile glass" max={16} key={q.positionUsd}><span>sell {money(q.positionUsd)}</span><b className={tone(q.ratio)}>{pct(q.ratio)}</b><span>{q.outUsd === null ? 'no quote' : money(q.outUsd)}</span></Tilt>)}</div></div>
      {data.liquidity && <div><p className="note">Liquidity pulled and added since {new Date(data.liquidity.since * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric' })}, across {data.liquidity.pools} PumpSwap or Meteora pool{data.liquidity.pools > 1 ? 's' : ''}{data.liquidity.truncated ? ' (latest events only)' : ''}</p>
        <div className="facts big"><div><span>Removed</span><b className={data.liquidity.removedUsd > data.liquidity.addedUsd ? 'thin' : ''}>{money(data.liquidity.removedUsd)}</b></div><div><span>Added</span><b>{money(data.liquidity.addedUsd)}</b></div></div>
        {data.liquidity.events.length > 0 && <Table head={['When', 'Action', 'Value', 'Wallet', 'Holds']} rows={data.liquidity.events.map((e, i) => ({ key: i, cells: [{ v: new Date(e.ts * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) }, { v: e.kind, className: e.kind === 'remove' ? 'thin' : 'good' }, { v: money(e.usd) }, { v: <a href={`https://solscan.io/tx/${e.tx}`} target="_blank" rel="noreferrer noopener">{e.wallet.slice(0, 4)}…{e.wallet.slice(-4)}</a> }, { v: e.holderShare === null ? '—' : pct(e.holderShare) }] }))} />}</div>}
      {data.venues && data.venues.pools.length > 0 && <div><p className="note">Where it trades: busiest pools</p>
        <Table head={['DEX', 'Pair', 'Liquidity', '24h volume']} rows={data.venues.pools.map((v, i) => ({ key: i, cells: [{ v: v.dex }, { v: v.pair }, { v: money(v.liquidityUsd) }, { v: money(v.volume24hUsd) }] }))} /></div>}
      {data.venues && data.venues.exchanges.length > 0 && <div><p className="note">Listed markets: selling this much would push the price down about 2%</p>
        <Table head={['Market', 'Against', '2% depth', '24h volume']} rows={data.venues.exchanges.map((v, i) => ({ key: i, cells: [{ v: v.name }, { v: v.target }, { v: money(v.depthDownUsd) }, { v: money(v.volume24hUsd) }] }))} /></div>}
      {data.headlines.length > 0 && <ul className="news">{data.headlines.slice(0, 4).map((h) => <li key={h.url}><span><a href={h.url} target="_blank" rel="noreferrer noopener">{h.title}</a> <small>{new Date(h.postedAt * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</small></span>{h.postedAt > data.issuedAt - 7 * 86400 && <button type="button" className="ghost small" onClick={() => onCall(localInput(h.postedAt))}>use time</button>}</li>)}</ul>}
      <Source name={data.attribution} />
    </section>
  );
}

const VIEWS: [RadarView, string][] = [['trending', 'Trending'], ['new', 'Just launched'], ['volume', 'Most traded'], ['screen', 'Under 48h, $50k+ pool']];

export function Radar({ onPick }: { onPick: (mint: string) => void }) {
  const [view, setView] = useState<RadarView>('trending');
  const [data, setData] = useState<TokenRadar>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setData(undefined); setError('');
    api<TokenRadar>(`/v1/radar?view=${view}`).then((d) => live && setData(d), (e) => live && setError(e.message));
    return () => { live = false; };
  }, [view, attempt]);
  return (
    <div>
      <h1>What is moving,<br />and can you leave?</h1>
      <p className="lede">Solana tokens ranked by how much of a $1,000 position survives an immediate sale. Pick one to see its dossier and print a receipt.</p>
      <div className="views" role="group" aria-label="Token list">{VIEWS.map(([v, label]) => <button key={v} className={v === view ? '' : 'ghost'} aria-pressed={v === view} onClick={() => setView(v)}>{label}</button>)}</div>
      {error && <p className="error">{error} <button className="ghost" onClick={() => setAttempt(attempt + 1)}>Retry</button></p>}
      {!data && !error && <Loading label="Quoting the exits…" rows={9} />}
      {data && (data.rows.length === 0 ? <p className="note">Nothing in this list right now.</p> : <>
        <Table head={['Token', '$1k exit', 'Liquidity', 'Volume ÷ liquidity', 'Buyers share', '24h']} rows={data.rows.map((r) => ({ key: r.mint, cells: [{ v: <button className="token" onClick={() => onPick(r.mint)}><Coin src={r.image} />{r.symbol}</button> }, { v: <Meter ratio={r.exitRatio} text={r.exitRatio !== null ? pct(r.exitRatio) : r.checked ? 'no route' : 'not checked'} />, className: tone(r.exitRatio), sort: r.exitRatio }, { v: money(r.liquidityUsd), sort: r.liquidityUsd }, { v: r.turnover === null ? '—' : `${r.turnover.toFixed(1)}×`, sort: r.turnover }, { v: pct(r.buyerShare, 0), sort: r.buyerShare }, { v: signed(r.change24h), sort: r.change24h, className: r.change24h === null ? '' : r.change24h < 0 ? 'thin' : 'good' }] }))} />
        <p className="note"><button type="button" className="ghost small" onClick={() => setAttempt(attempt + 1)}>Refresh quotes</button> Quoted by {data.route} at {new Date(data.issuedAt * 1000).toLocaleTimeString()}. A quote is a snapshot. Being listed here is not a recommendation.</p>
        <Source name={data.attribution} />
      </>)}
    </div>
  );
}

export function BagCheck({ onPick }: { onPick: (mint: string) => void }) {
  const [wallet, setWallet] = useState('');
  const [data, setData] = useState<WalletBag>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(''); setData(undefined);
    try { setData(await api<WalletBag>('/v1/bag', { wallet: wallet.trim() })); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  return (
    <div>
      <h1>Your bag is marked at one number.<br />It sells for another.</h1>
      <p className="lede">Paste a Solana wallet address. Each of its largest holdings gets a live sell quote. Only a public address is needed, never a key, and nothing is signed.</p>
      <div className="baggrid">
      <div>
      <form className="bagform glass panel" onSubmit={run}>
        <label>Wallet address<input required value={wallet} onChange={(e) => setWallet(e.target.value)} pattern="\s*[1-9A-HJ-NP-Za-km-z]{32,44}\s*" placeholder="Solana wallet address" spellCheck={false} /></label>
        <button disabled={busy}>{busy ? 'Quoting…' : 'Check my bag'}</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      </div>
      <div>
      {busy && <Loading label="Quoting each holding…" rows={8} />}
      {data && (data.rows.length === 0 ? <p className="note">No holdings worth $5 or more were found.</p> : <section className="dossier glass">
        <div className="facts big"><div><span>Marked (checked holdings)</span><b>{money(data.checkedMarkedUsd)}</b></div><div><span>Would fetch now</span><b className={tone(data.ratio)}>{money(data.fetchUsd)}</b></div><div><span>Survives the exit</span><b className={tone(data.ratio)}>{pct(data.ratio)}</b></div><div><span>No sell route</span><b>{money(data.noRouteUsd)}</b></div></div>
        {data.profit && <p className="ceiling">Reported unrealized profit on {data.profit.holdings} holding{data.profit.holdings > 1 ? 's' : ''}: <b>{money(data.profit.paperUsd)}</b>. After selling them now: <b className={data.profit.takeableUsd < data.profit.paperUsd * 0.9 ? 'thin' : 'good'}>{money(data.profit.takeableUsd)}</b>.</p>}
        <Table head={['Holding', 'Marked', 'Fetches', 'Survives', 'Paper profit', 'After exit']} rows={data.rows.map((r) => ({ key: r.mint, cells: [{ v: <button className="token" onClick={() => onPick(r.mint)}>{r.symbol}</button> }, { v: money(r.markedUsd), sort: r.markedUsd }, { v: r.status === 'quoted' ? money(r.fetchUsd) : r.status === 'no route' ? 'no route' : 'not checked', sort: r.fetchUsd }, { v: <Meter ratio={r.ratio} text={pct(r.ratio)} />, className: tone(r.ratio), sort: r.ratio }, { v: money(r.paperUsd), sort: r.paperUsd }, { v: money(r.takeableUsd), sort: r.takeableUsd }] }))} />
        {data.profit && <p className="note">Profit comes from CoinGecko's reading of this wallet's DEX trades. Tokens received by transfer have no purchase price, so treat it as an estimate.</p>}
        <p className="note">Each holding is quoted as if sold alone, through {data.route}. Wallet total reported: {money(data.totalMarkedUsd)}.{data.omitted > 0 && ` ${data.omitted} smaller holdings not quoted.`}{data.unchecked > 0 && ` ${data.unchecked} could not be checked and are left out of the totals.`}</p>
        <Source name={data.attribution} />
      </section>)}
      </div>
      </div>
    </div>
  );
}
