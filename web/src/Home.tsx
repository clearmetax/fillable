import { useState, type FormEvent } from 'react';
import { TokenPicker } from './Market';
import { Tilt } from './ui';

const LINES = [
  ['Leak Meter', 'Was trading unusual before the headline?'],
  ['Outside Money', 'How much buying comes from wallets new to this token?'],
  ['Both Legs', 'How much of the move was the token, and how much the quote asset?'],
  ['Fillable High', 'How much actually sold near the top?'],
  ['Doorway', 'What would your position fetch if sold now?'],
] as const;

const TOOLS = [
  ['radar', 'Radar', 'Solana tokens that are moving, ranked by how much of a $1,000 sale survives.'],
  ['stocks', 'Stocks', 'Compare the Solana versions of a tokenized stock, fund or metal by what you can sell.'],
  ['bag', 'Bag check', 'Paste a public wallet address and see what its largest holdings would fetch.'],
  ['watch', 'Watch', 'Keep up to ten tokens and see when an exit starts closing.'],
  ['scorecard', 'Scorecard', 'The public record of past thin-exit flags, misses included.'],
  ['agents', 'Agents', 'REST and MCP access, with pay-per-call receipts in USDC over x402.'],
] as const;

export function Home({ onPick }: { onPick: (mint: string) => void }) {
  const [mint, setMint] = useState('');
  const go = (e: FormEvent) => { e.preventDefault(); onPick(mint.trim()); };
  return (
    <div className="home">
      <section className="hero">
        <div>
          <h1>A price is not<br />an exit.</h1>
          <p className="lede big">Fillable shows how many real dollars you could get out of a Solana token. It reads market and trade data from CoinGecko, quotes the sale, and prints a signed receipt.</p>
          <form className="glass panel" onSubmit={go}>
            <TokenPicker mint={mint} onChange={setMint} />
            <div className="actions"><button>Check this token</button><a className="textlink" href="#radar">Or browse what is moving</a></div>
          </form>
        </div>
        <Tilt max={7}>
          <div className="glass lines">
            <h2>Five lines on every full receipt</h2>
            <dl>{LINES.map(([name, ask]) => <div key={name}><dt>{name}</dt><dd>{ask}</dd></div>)}</dl>
            <p className="note">Each line states its own coverage, or says it was not measured. There is no blended score.</p>
          </div>
        </Tilt>
      </section>
      <section className="toolgrid" aria-label="What you can do">
        {TOOLS.map(([hash, name, text]) => <Tilt key={hash} max={10}><a className="glass tool" href={`#${hash}`}><h3>{name}</h3><p>{text}</p></a></Tilt>)}
      </section>
      <p className="note">Measurements, not financial advice. A quote is a snapshot and the price can move before a sale lands. <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data by Coingecko API</a></p>
    </div>
  );
}
