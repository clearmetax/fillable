import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, type Config, type Receipt, type Scorecard } from './api';
import { BagCheck, Dossier, Radar, TokenPicker } from './Market';
import { Watch } from './Watch';
import { Stocks } from './Stocks';
import { ReceiptView } from './ReceiptView';
import type { Payer } from './wallet';
import { WalletButton } from './WalletButton';

declare global { interface Window { turnstile?: { render(el: HTMLElement, o: object): string; reset(id: string): void } } }
export interface Session { enabled: boolean; signedIn: boolean; label: string; login(): void; logout(): void; token(): Promise<string | null> }
type Signed = { data: Receipt; signature: string; publicKey: string };

function Turnstile({ siteKey, onToken, nonce }: { siteKey: string; onToken: (t: string) => void; nonce: number }) {
  const el = useRef<HTMLDivElement>(null);
  const id = useRef<string>(undefined);
  useEffect(() => {
    const mount = () => { if (el.current && window.turnstile && !id.current) id.current = window.turnstile.render(el.current, { sitekey: siteKey, theme: 'dark', callback: onToken }); };
    if (window.turnstile) mount();
    else { const s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.onload = mount; document.head.append(s); }
  }, [siteKey]);
  useEffect(() => { if (nonce && id.current) { onToken(''); window.turnstile?.reset(id.current); } }, [nonce]);
  return <div ref={el} />;
}

const EXAMPLES = [['TRUMP', '6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN'], ['ACT', 'GJAFwWjJ3vnTsrQVabjBVK2TYB1YtRCQXRDfDgUnpump']] as const;

function ReceiptPage({ cfg, session, mint, setMint }: { cfg: Config; session: Session; mint: string; setMint: (m: string) => void }) {
  const [position, setPosition] = useState('1000');
  const [call, setCall] = useState('');
  const [cohort, setCohort] = useState('100');
  const [size, setSize] = useState('100');
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<Signed>();
  const [human, setHuman] = useState('');
  const [nonce, setNonce] = useState(0);
  const [payer, setPayer] = useState<Payer>();

  async function run(tier: 'quick' | 'full') {
    setBusy(tier); setError(undefined);
    try {
      const headers: Record<string, string> = {};
      const token = await session.token();
      if (token) headers.authorization = `Bearer ${token}`;
      if (human) headers['cf-turnstile-response'] = human;
      const body = { mint: mint.trim(), positionUsd: Number(position), cohortSize: Number(cohort), sizeUsd: Number(size), ...(call ? { callTs: Math.floor(new Date(call).getTime() / 1000) } : {}) };
      const paying = payer ? await payer.fetchFor(cfg.prices[tier]) : undefined;
      setResult((await api<{ receipt: Signed }>(`/v1/receipt/${tier}`, body, headers, paying)).receipt);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(undefined); setNonce((n) => n + 1); }
  }
  const submit = (e: FormEvent) => { e.preventDefault(); void run('quick'); };
  const canFree = session.signedIn || cfg.anonFree;
  return (
    <div className="split">
      <div>
        <h1>How many real dollars<br />can get <em>out?</em></h1>
        <p className="lede">Paste a Solana token. Get five measurements of the exit, each with its own coverage. No blended score.</p>
        <form onSubmit={submit}>
          <TokenPicker mint={mint} onChange={setMint} />
          {cfg.source !== 'sample' && <div className="actions"><span className="note">Try:</span>{EXAMPLES.map(([s, m]) => <button type="button" className="ghost small" key={m} onClick={() => setMint(m)}>{s}</button>)}</div>}
          <div className="pair">
            <label>Your position, USD<input type="number" min={10} max={1000000} value={position} onChange={(e) => setPosition(e.target.value)} /></label>
            <label>Call time (optional)<input type="datetime-local" value={call} onChange={(e) => setCall(e.target.value)} /></label>
          </div>
          <div className="pair">
            <label>Followers in the call<input type="number" min={1} max={10000} value={cohort} onChange={(e) => setCohort(e.target.value)} /></label>
            <label>Dollars each<input type="number" min={1} max={100000} value={size} onChange={(e) => setSize(e.target.value)} /></label>
          </div>
          {cfg.anonFree && cfg.turnstileSiteKey && !session.signedIn && <Turnstile siteKey={cfg.turnstileSiteKey} onToken={setHuman} nonce={nonce} />}
          {cfg.source === 'geckoterminal' && <p className="note">Public preview: trade history covers only the latest 300 trades, so set a call time a few minutes ago. News and funder lines need API keys.</p>}
          <div className="actions">
            <button disabled={!!busy || !(canFree || payer)}>{busy === 'quick' ? 'Measuring…' : 'Quick receipt'}</button>
            <button type="button" className="ghost" disabled={!!busy || !(payer || (canFree && cfg.free.full > 0))} onClick={() => mint && void run('full')}>{busy === 'full' ? 'Measuring…' : 'Full receipt'}</button>
          </div>
          {!canFree && <p className="note">{session.enabled ? 'Sign in to use your free daily receipts.' : 'Free use is off on this server. Pay per call from the Agents tab.'}</p>}
          {canFree && <p className="note">Free per day: {cfg.free.quick} quick, {cfg.free.full} full. Paid price: ${cfg.prices.quick} and ${cfg.prices.full} USDC.</p>}
          {cfg.paidEnabled && <WalletButton network={cfg.network} payer={payer} onChange={setPayer} />}
          {error && <p className="error" role="alert">{error}</p>}
        </form>
        <Dossier mint={mint.trim()} call={call} onCall={setCall} />
      </div>
      <div aria-live="polite">
        {result ? <ReceiptView signed={result} /> : <div className="paper empty"><h2>No receipt yet</h2><p>Your five lines will print here.</p><ol><li>Leak Meter</li><li>Outside Money</li><li>Both Legs</li><li>Fillable High</li><li>Doorway</li></ol></div>}
      </div>
    </div>
  );
}

function ScorePage() {
  const [data, setData] = useState<Scorecard>();
  const [error, setError] = useState<string>();
  const load = () => { setError(undefined); api<Scorecard>('/v1/scorecard').then(setData, (e) => setError(e.message)); };
  useEffect(load, []);
  const rate = (n: number | null) => (n === null ? '—' : `${(n * 100).toFixed(0)}%`);
  if (error) return <p className="error">{error} <button className="ghost" onClick={load}>Retry</button></p>;
  if (!data) return <p className="note">Loading the record…</p>;
  return (
    <div>
      <h1>The public record,<br /><em>misses included.</em></h1>
      <p className="lede">{data.claim}</p>
      <div className="stats">
        <div><b>{rate(data.flaggedHitRate)}</b><span>flagged tokens that fell</span></div>
        <div><b>{rate(data.baselineRate)}</b><span>all tokens that fell</span></div>
        <div><b>{data.graded}</b><span>graded</span></div>
        <div><b>{data.open}</b><span>waiting</span></div>
      </div>
      {data.sampleWarning && <p className="note">{data.sampleWarning}</p>}
      {data.recent.length === 0 ? <p className="note">No claims yet. Set AGENT_WATCHLIST and the agent will start recording.</p> : (
        <div className="scroll"><table><thead><tr><th>Token</th><th>Claimed</th><th>$1k exit</th><th>Flag</th><th>24h outcome</th></tr></thead>
          <tbody>{data.recent.map((r, i) => <tr key={i}><td title={r.mint}>{r.mint.slice(0, 6)}…{r.mint.slice(-4)}</td><td>{new Date(r.at * 1000).toLocaleString()}</td><td>{(r.exitRatio * 100).toFixed(1)}%</td><td>{r.flagged ? 'thin' : ''}</td><td>{r.outcome}</td></tr>)}</tbody></table></div>
      )}
    </div>
  );
}

function Usage() {
  const [u, setU] = useState<{ since: number; endpoints: { endpoint: string; requests: number }[] }>();
  useEffect(() => { api<NonNullable<typeof u>>('/v1/usage').then(setU, () => undefined); }, []);
  if (!u) return null;
  return (
    <>
      <h3>CoinGecko requests since this server started</h3>
      {u.endpoints.length === 0 ? <p className="note">None yet. Open Radar or print a receipt.</p> : <div className="scroll"><table><thead><tr><th>Endpoint</th><th>Requests</th></tr></thead><tbody>{u.endpoints.map((e) => <tr key={e.endpoint}><td>{e.endpoint}</td><td>{e.requests}</td></tr>)}</tbody></table></div>}
      <p className="note">Cached answers are not counted. <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data by Coingecko API</a></p>
    </>
  );
}

function AgentsPage({ cfg }: { cfg: Config }) {
  const origin = location.origin;
  const Code = ({ children }: { children: string }) => <pre><button className="copy" onClick={() => void navigator.clipboard?.writeText(children)}>copy</button><code>{children}</code></pre>;
  return (
    <div>
      <h1>A meter your agent<br />can <em>pay.</em></h1>
      <p className="lede">Paid calls use x402 in USDC on Solana ({cfg.network}). Nothing is charged unless the receipt measured enough. {cfg.paidEnabled ? '' : 'Paid calls are currently off on this server.'}</p>
      <div className="stats"><div><b>${cfg.prices.quick}</b><span>quick receipt</span></div><div><b>${cfg.prices.full}</b><span>full receipt</span></div><div><b>${cfg.prices.watch}</b><span>24h watch</span></div><div><b>free</b><span>scorecard</span></div></div>
      <h3>REST</h3>
      <Code>{`curl -X POST ${origin}/v1/receipt/quick -H "content-type: application/json" -d "{\\"mint\\":\\"<MINT>\\"}"`}</Code>
      <h3>MCP, paying from your own wallet with a daily cap</h3>
      <Code>{JSON.stringify({ mcpServers: { fillable: { command: 'cmd', args: ['/c', 'npm', '--prefix', 'D:\\fillable', 'run', '--silent', 'mcp'], env: { FILLABLE_URL: origin, FILLABLE_PAYER_SECRET: '<your own base58 key>', FILLABLE_DAILY_CAP_USD: '1', X402_NETWORK: cfg.network } } } }, null, 2)}</Code>
      <h3>Remote MCP (free tools)</h3>
      <Code>{`${origin}/mcp`}</Code>
      <p><a href="/openapi.json">OpenAPI description</a></p>
      <Usage />
    </div>
  );
}

const TABS = ['Receipt', 'Radar', 'Stocks', 'Watch', 'Bag', 'Scorecard', 'Agents'] as const;
export function App({ cfg, session, extra }: { cfg: Config; session: Session; extra?: ReactNode }) {
  const fromHash = () => TABS.find((t) => `#${t.toLowerCase()}` === location.hash.split('/')[0]) ?? 'Receipt';
  const linked = () => /^#receipt\/([1-9A-HJ-NP-Za-km-z]{32,44})$/.exec(location.hash)?.[1];
  const [tab, setTab] = useState(fromHash);
  const pick = (m: string) => { setMint(m); location.hash = `#receipt/${m}`; };
  const [mint, setMint] = useState(() => linked() ?? (cfg.dataMode === 'synthetic' ? 'So11111111111111111111111111111111111111112' : ''));
  useEffect(() => { const f = () => { setTab(fromHash()); const m = linked(); if (m) setMint(m); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return (
    <>
      <nav><a className="brand" href="#receipt">fillable</a>
        <div>{TABS.map((t) => <a key={t} href={`#${t.toLowerCase()}`} aria-current={tab === t ? 'page' : undefined}>{t}</a>)}</div>
        <div className="who">{cfg.source !== 'coingecko' && <span className="badge">{cfg.source === 'sample' ? 'sample data' : 'public preview data'}</span>}
          {session.enabled && <button className="ghost" onClick={session.signedIn ? session.logout : session.login}>{session.signedIn ? `Sign out ${session.label}` : 'Sign in'}</button>}{extra}</div>
      </nav>
      <main>{tab === 'Receipt' ? <ReceiptPage cfg={cfg} session={session} mint={mint} setMint={setMint} /> : tab === 'Radar' ? <Radar onPick={pick} /> : tab === 'Stocks' ? <Stocks onPick={pick} /> : tab === 'Watch' ? <Watch onPick={pick} /> : tab === 'Bag' ? <BagCheck onPick={pick} /> : tab === 'Scorecard' ? <ScorePage /> : <AgentsPage cfg={cfg} />}</main>
    </>
  );
}
