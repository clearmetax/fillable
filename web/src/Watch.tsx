import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, type WatchBoard } from './api';
import { Loading, Meter, Table } from './ui';
import { Coin, Source, TokenPicker, money, pct, tone } from './Market';
import { MAX_WATCHED, readWatch, writeWatch } from './watch';

/** A fall of this many points in the exit ratio is worth pointing at. */
const SLIP = 0.02;

export function Watch({ onPick }: { onPick: (mint: string) => void }) {
  const [list, setList] = useState(readWatch);
  const [data, setData] = useState<WatchBoard>();
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState('');
  const add = (e: FormEvent) => {
    e.preventDefault();
    const mint = draft.trim();
    if (list.some((w) => w.mint === mint)) return setNote('That token is already on the list.');
    if (list.length >= MAX_WATCHED) return setNote(`The watchlist holds ${MAX_WATCHED}. Remove one first.`);
    const next = [...list, { mint, addedAt: Date.now(), startRatio: null }]; writeWatch(next); setList(next); setDraft(''); setNote('');
  };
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
      <h1>Watch the door,<br />not just the price.</h1>
      <p className="lede">Up to 10 tokens, each re-quoted as a $1,000 sale. A token is marked when its exit has slipped two points or more since you added it. The list stays in this browser and refreshes every five minutes while this page is open.</p>
      <form className="addwatch glass panel" onSubmit={add}><TokenPicker mint={draft} onChange={setDraft} /><div className="actions"><button>Add to watchlist</button>{note && <span className="note" role="status">{note}</span>}</div></form>
      {list.length === 0 && <p className="note">Nothing watched yet. Add a token above, or open one from <a href="#radar">Radar</a> and press Watch.</p>}
      {error && <p className="error">{error}</p>}
      {list.length > 0 && !data && !error && <Loading label="Quoting the exits…" rows={4} />}
      {list.length > 0 && data && <>
        <button className="ghost small" onClick={load}>Refresh</button>
        <Table head={['Token', '$1k exit', 'Since added', 'Liquidity', '24h volume', '']} rows={list.map((w) => {
          const r = data.rows.find((x) => x.mint === w.mint);
          const change = r?.exitRatio != null && w.startRatio !== null ? r.exitRatio - w.startRatio : null;
          const slipped = (change !== null && change <= -SLIP) || (r?.status === 'no route' && w.startRatio !== null);
          return { key: w.mint, className: slipped ? 'slipped' : '', cells: [
            { v: <button className="token" onClick={() => onPick(w.mint)}><Coin src={r?.image ?? null} />{r?.symbol ?? `${w.mint.slice(0, 4)}…`}</button> },
            { v: <Meter ratio={r?.exitRatio ?? null} text={r?.exitRatio != null ? pct(r.exitRatio) : r?.status === 'no route' ? 'no route' : 'not checked'} />, className: tone(r?.exitRatio ?? null), sort: r?.exitRatio ?? null },
            { v: change === null ? (slipped ? 'door closed' : '—') : `${change >= 0 ? '+' : '−'}${Math.abs(change * 100).toFixed(1)} pts`, className: slipped ? 'thin' : '' },
            { v: money(r?.liquidityUsd), sort: r?.liquidityUsd ?? null }, { v: money(r?.volume24hUsd), sort: r?.volume24hUsd ?? null },
            { v: <button className="ghost small" onClick={() => remove(w.mint)} aria-label="Stop watching">remove</button> },
          ] };
        })} />
        <p className="note">Quoted by {data.route} at {new Date(data.issuedAt * 1000).toLocaleTimeString()}.</p>
        <Source name={data.attribution} />
      </>}
    </div>
  );
}
