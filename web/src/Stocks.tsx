import { useEffect, useState } from 'react';
import { api, type AssetList, type StockExits } from './api';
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
  if (!data) return <p className="note">Finding every Solana version and quoting each…</p>;
  if (!data.rows.length) return <p className="note">No Solana token was found among this asset’s listed markets.</p>;
  return (
    <section className="dossier" aria-live="polite">
      <header><Coin src={data.asset?.image ?? null} /><h2>{data.asset?.name ?? id}</h2><b>{money(data.asset?.priceUsd)}</b></header>
      <div className="scroll"><table><thead><tr><th>Solana token</th><th>Issuer</th><th>Price</th><th>vs. average</th>{data.sizes.map((s) => <th key={s}>Sell {money(s)}</th>)}<th>Liquidity</th><th>24h volume</th></tr></thead>
        <tbody>{data.rows.map((r) => <tr key={r.mint}><td><button className="token" onClick={() => onPick(r.mint)}><Coin src={r.image} />{r.symbol}</button></td><td>{r.issuer}</td><td>{money(r.priceUsd)}</td><td>{move(r.gap)}</td>
          {r.exits.map((e) => <td key={e.positionUsd} className={tone(e.ratio)}>{e.status === 'quoted' ? pct(e.ratio) : e.status === 'no route' ? 'no route' : 'not checked'}</td>)}<td>{money(r.liquidityUsd)}</td><td>{money(r.volume24hUsd)}</td></tr>)}</tbody></table></div>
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
      <h1>Same stock.<br />Different <em>exits.</em></h1>
      <p className="lede">Tokenized stocks, funds and metals come in several versions on Solana. Pick one to see which of them you can actually sell, right now.</p>
      {error && <p className="error">{error}</p>}
      {!list && !error && <p className="note">Loading the list…</p>}
      {id && <Exits key={id} id={id} onPick={onPick} />}
      {list && <div className="scroll assets"><table><thead><tr><th>Asset</th><th>Type</th><th>Onchain average</th><th>24h</th><th>Tokenized 24h volume</th></tr></thead>
        <tbody>{list.assets.slice(0, 15).map((a) => <tr key={a.id} aria-selected={a.id === id}><td><button className="token" onClick={() => open(a.id)}><Coin src={a.image} />{a.name}</button></td><td>{a.type}</td><td>{money(a.priceUsd)}</td><td>{move(a.change24h)}</td><td>{money(a.volume24hUsd)}</td></tr>)}</tbody></table></div>}
    </div>
  );
}
