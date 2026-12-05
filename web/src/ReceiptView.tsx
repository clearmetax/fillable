import type { ReactNode } from 'react';
import type { Receipt } from './api';

const usd = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: Math.abs(n) < 100 ? 2 : 0 })}`;
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const signed = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n * 100).toFixed(1)}%`;
const price = (n: number) => `$${n.toPrecision(4)}`;

interface L<T> { measured: boolean; reason?: string; value?: T; coverage?: string; confidence?: string; caveats: string[] }
function Row<T>({ name, ask, line, big, children }: { name: string; ask: string; line: L<T> | undefined; big: (v: T) => string; children: (v: T) => ReactNode }) {
  if (!line) return <section className="row off"><header><h3>{name}</h3><strong>—</strong></header><p>{ask}</p><p className="note">Included in the full receipt.</p></section>;
  return (
    <section className={`row${line.measured ? '' : ' off'}`}>
      <header><h3>{name}</h3><strong>{line.value !== undefined ? big(line.value) : 'not measured'}</strong></header>
      <p>{ask}</p>
      {line.value !== undefined ? <div className="detail">{children(line.value)}</div> : <p className="note">{line.reason}</p>}
      {line.measured && <p className="meta">{line.coverage} · {line.confidence} confidence</p>}
      {line.caveats.map((c) => <p className="note" key={c}>{c}</p>)}
    </section>
  );
}
const KV = ({ k, v }: { k: string; v: string }) => <div className="kv"><span>{k}</span><i /><b>{v}</b></div>;

export function ReceiptView({ signed: s }: { signed: { data: Receipt; signature: string; publicKey: string } }) {
  const r = s.data;
  const save = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(s, null, 2)], { type: 'application/json' }));
    a.download = `fillable-${r.symbol.replace(/\W/g, '')}-${r.id.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const l = r.lines;
  return (
    <article className="paper" aria-label={`Exit receipt for ${r.symbol}`}>
      <div className="top"><h2>{r.symbol}</h2><p>{r.mint}</p><p>{new Date(r.issuedAt).toLocaleString()} · {r.tier} receipt</p>
        {r.dataMode === 'synthetic' && <p className="stamp">SAMPLE DATA</p>}</div>
      <Row name="Leak Meter" ask="Was trading unusual before the headline?" line={l.leakMeter} big={(v) => v.verdict}>
        {(v) => <>{v.basis === 'volume' ? <><KV k="Volume, 2h before" v={usd(v.volumeUsd!)} /><KV k="Price over those 2h" v={signed(v.priceChange!)} /></> : <KV k="Net buying, 2h before" v={usd(v.netBuyUsd!)} />}<KV k="Typical for that window" v={usd(v.baselineMedianUsd)} /><KV k="Robust score" v={v.z.toFixed(1)} />
          {v.repeatEarlyWallets !== null && <KV k="Repeat early wallets (count)" v={String(v.repeatEarlyWallets)} />}
          <a href={v.headline.url} target="_blank" rel="noreferrer noopener">{v.headline.title}</a></>}
      </Row>
      <Row name="Outside Money" ask="How much buying comes from wallets new to this token?" line={l.outsideMoney} big={(v) => pct(v.outsideShare)}>
        {(v) => <><KV k="Already trading it" v={pct(v.returningShare)} /><KV k="Share a funder" v={v.linkedShare === null ? 'not checked' : pct(v.linkedShare)} /><KV k="Could not check" v={pct(v.unverifiedShare)} /></>}
      </Row>
      <Row name="Both Legs" ask="How much was the token, and how much the quote asset?" line={l.bothLegs} big={(v) => signed(v.returnUsd)}>
        {(v) => <><KV k={`Token against ${v.quoteSymbol}`} v={signed(v.tokenVsQuote)} /><KV k={`${v.quoteSymbol} in dollars`} v={signed(v.quoteUsd)} />
          {v.share !== undefined && <><KV k="Real share" v={signed(v.share)} /><KV k="On-chain premium" v={signed(v.premium!)} /></>}</>}
      </Row>
      <Row name="Fillable High" ask="How much actually sold near the top?" line={l.fillableHigh} big={(v) => `${v.fillableMultiple.toFixed(2)}×`}>
        {(v) => <><KV k="Chart peak" v={`${v.peakMultiple.toFixed(2)}×`} /><KV k="Sold at 80%+ of peak" v={usd(v.sellUsdNearPeak)} /><KV k="Cohort target filled" v={`${pct(v.filledFraction)} of ${usd(v.cohortUsd)}`} /><KV k="Entry → peak" v={`${price(v.entryPriceUsd)} → ${price(v.peakPriceUsd)}`} /></>}
      </Row>
      <Row name="Doorway" ask="What would your position fetch if sold now?" line={l.doorway} big={(v) => pct(v.quotes[v.quotes.length - 1]!.ratio)}>
        {(v) => <>{v.quotes.map((q) => <KV key={q.fraction} k={`Sell ${q.fraction * 100}% (marked ${usd(q.markUsd)})`} v={usd(q.outUsd)} />)}<KV k="Quoted by" v={v.route} /></>}
      </Row>
      <footer>
        <p>{r.disclaimer}</p>
        <p>{r.dataMode === 'live' ? <a href={r.attribution.includes('GeckoTerminal') ? 'https://www.geckoterminal.com' : 'https://www.coingecko.com/en/api'} target="_blank" rel="noreferrer">{r.attribution}</a> : r.attribution}</p>
        <button className="ghost" onClick={save}>Save signed receipt</button>
        <p className="sig">sig {s.signature.slice(0, 44)}…</p>
      </footer>
    </article>
  );
}
