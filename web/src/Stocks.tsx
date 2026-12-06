import { useEffect, useState } from 'react';
import { api, type AssetList, type StockExits } from './api';
import { Loading, Meter, Table } from './ui';
import { Coin, Source, money, pct, tone } from './Market';

const move = (n: number | null) => (n === null ? '—' : `${n >= 0 ? '+' : '−'}${Math.abs(n * 100).toFixed(1)}%`);

function Exits({ id, onPick }: { id: string; onPick: (mint: string) => void }) {
  const [data, setData] = useState<StockExits>();
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setData(undefined); setError('');
    api<StockExits>(`/v1/stocks/${id}`).then((d) => live && setData(d), (e) => live && setError(e.message));
    return () => { live = false; };
  }, [id]);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <Loading label="Finding every Solana version and quoting each…" />;
  if (!data.rows.length) return <p className="note">No Solana token was found among this asset’s listed markets.</p>;
  return (
    <section className="dossier glass" aria-live="polite">
      <header><Coin src={data.asset?.image ?? null} /><h2>{data.asset?.name ?? id}</h2><b>{money(data.asset?.priceUsd)}</b></header>
      <Table head={['Solana token', ...data.sizes.map((s) => `Sell ${money(s)}`), 'Price', 'vs. average', 'Liquidity', '24h volume']} rows={data.rows.map((r) => ({ key: r.mint, cells: [{ v: <button className="token" onClick={() => onPick(r.mint)}><Coin src={r.image} /><span>{r.symbol}<small>{r.issuer}</small></span></button> }, ...r.exits.map((e) => ({ v: <Meter ratio={e.ratio} text={e.status === 'quoted' ? pct(e.ratio) : e.status === 'no route' ? 'no route' : 'not checked'} />, className: tone(e.ratio), sort: e.ratio })), { v: money(r.priceUsd), sort: r.priceUsd }, { v: move(r.gap), sort: r.gap }, { v: money(r.liquidityUsd), sort: r.liquidityUsd }, { v: money(r.volume24hUsd), sort: r.volume24hUsd }] }))} />
      <p className="note">“Sell” is the USDC an immediate swap through {data.route} returns, as a share of the token’s own price. Issuers differ in share ratio, dividends and redemption, and some fill mainly by request-for-quote or during stock market hours, so a price gap is not by itself a mispricing and a poor swap quote is not the only way out.</p>
      <Source name={data.attribution} />
    </section>
  );
}

export function Stocks({ onPick }: { onPick: (mint: string) => void }) {
  const [list, setList] = useState<AssetList>();
  const [error, setError] = useState('');
  const [id, setId] = useState(() => location.hash.split('/')[1] ?? '');
  useEffect(() => { api<AssetList>('/v1/stocks').then(setList, (e) => setError(e.message)); }, []);
  const open = (next: string) => { setId(next); history.replaceState(null, '', `#stocks/${next}`); };
  return (
    <div>
      <h1>Same stock.<br />Different exits.</h1>
      <p className="lede">Tokenized stocks, funds and metals come in several versions on Solana. Pick one to see which of them you can actually sell, right now.</p>
      {error && <p className="error">{error}</p>}
      {!list && !error && <Loading label="Loading the list…" rows={8} />}
      <div className={id ? 'stockgrid open' : 'stockgrid'}>
      {id && <div><Exits key={id} id={id} onPick={onPick} /></div>}
      {list && <div><Table head={['Asset', 'Type', 'Onchain average', '24h', 'Tokenized 24h volume']} rows={list.assets.slice(0, 15).map((a) => ({ key: a.id, selected: a.id === id, cells: [{ v: <button className="token" onClick={() => open(a.id)}><Coin src={a.image} />{a.name}</button> }, { v: a.type }, { v: money(a.priceUsd), sort: a.priceUsd }, { v: move(a.change24h), sort: a.change24h }, { v: money(a.volume24hUsd), sort: a.volume24hUsd }] }))} /></div>}
      </div>
    </div>
  );
}
