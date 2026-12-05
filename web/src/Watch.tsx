import { useCallback, useEffect, useState } from 'react';
import { api, type WatchBoard } from './api';
import { Coin, Source, money, pct, tone } from './Market';
import { readWatch, writeWatch } from './watch';

/** A fall of this many points in the exit ratio is worth pointing at. */
const SLIP = 0.02;

export function Watch({ onPick }: { onPick: (mint: string) => void }) {
  const [list, setList] = useState(readWatch);
  const [data, setData] = useState<WatchBoard>();
  const [error, setError] = useState('');
  const key = list.map((w) => w.mint).join(',');
  const load = useCallback(() => {
    if (!key) return;
    setError('');
    api<WatchBoard>('/v1/board', { mints: key.split(',') }).then((d) => {
      setData(d);
      const next = readWatch().map((w) => (w.startRatio === null ? { ...w, startRatio: d.rows.find((r) => r.mint === w.mint)?.exitRatio ?? null } : w));
      writeWatch(next); setList(next);
    }, (e) => setError(e.message));
  }, [key]);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 5 * 60_000);
    return () => clearInterval(t);
  }, [load]);
  const remove = (mint: string) => { const next = list.filter((w) => w.mint !== mint); writeWatch(next); setList(next); };
  return (
    <div>
      <h1>Watch the door,<br />not just the <em>price.</em></h1>
      <p className="lede">Up to 10 tokens, each re-quoted as a $1,000 sale. A token is marked when its exit has slipped two points or more since you added it. The list stays in this browser and refreshes every five minutes while this page is open.</p>
      {list.length === 0 && <p className="note">Nothing watched yet. Open a token from <a href="#radar">Radar</a> and press Watch.</p>}
      {error && <p className="error">{error}</p>}
      {list.length > 0 && !data && !error && <p className="note">Quoting the exits…</p>}
      {list.length > 0 && data && <>
        <button className="ghost small" onClick={load}>Refresh</button>
        <div className="scroll"><table><thead><tr><th>Token</th><th>$1k exit</th><th>Since added</th><th>Liquidity</th><th>24h volume</th><th></th></tr></thead>
          <tbody>{list.map((w) => {
            const r = data.rows.find((x) => x.mint === w.mint);
            const change = r?.exitRatio != null && w.startRatio !== null ? r.exitRatio - w.startRatio : null;
            const slipped = (change !== null && change <= -SLIP) || (r?.status === 'no route' && w.startRatio !== null);
            return <tr key={w.mint} className={slipped ? 'slipped' : ''}><td><button className="token" onClick={() => onPick(w.mint)}><Coin src={r?.image ?? null} />{r?.symbol ?? `${w.mint.slice(0, 4)}…`}</button></td>
              <td className={tone(r?.exitRatio ?? null)}>{r?.exitRatio != null ? pct(r.exitRatio) : r?.status === 'no route' ? 'no route' : 'not checked'}</td>
              <td className={slipped ? 'thin' : ''}>{change === null ? (slipped ? 'door closed' : '—') : `${change >= 0 ? '+' : '−'}${Math.abs(change * 100).toFixed(1)} pts`}</td>
              <td>{money(r?.liquidityUsd)}</td><td>{money(r?.volume24hUsd)}</td><td><button className="ghost small" onClick={() => remove(w.mint)} aria-label="Stop watching">remove</button></td></tr>;
          })}</tbody></table></div>
        <p className="note">Quoted by {data.route} at {new Date(data.issuedAt * 1000).toLocaleTimeString()}.</p>
        <Source name={data.attribution} />
      </>}
    </div>
  );
}
